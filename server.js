/**
 * O servidor inteiro: arquivos estáticos, salas em memória e WebSocket.
 * Toda decisão de jogo é de `src/logic.js`; aqui só há conexão e relógio.
 *
 *   entra: {type:"join", id, name} | {type:"action", action} | "__ping"
 *   sai:   {type:"state", now, view} | {type:"full"} | {type:"error", error, k}
 *
 * PORT        porta HTTP (padrão 3000)
 * HOST        interface (padrão 0.0.0.0)
 * PUBLIC_URL  endereço público, só para a prévia do link (https://jogo.exemplo.com)
 */
import { randomInt } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { WebSocketServer } from "ws";
import * as logic from "./src/logic.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_URL = (process.env.PUBLIC_URL ?? "").replace(/\/+$/, "");
const IDLE_MS = 2 * 3600 * 1000;
const MAX_ROOMS = 500;
const MAX_SOCKETS = 8; // por sala: dois jogadores, recargas e curiosos
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

/* ---------- arquivos ---------- */

// Tudo cabe na memória e só o que está neste mapa é servido.
async function loadFiles() {
  const files = new Map();
  const add = async (url, path) => {
    let body = await readFile(path);
    if (url === "/index.html") body = Buffer.from(body.toString().replaceAll("__PUBLIC_URL__", PUBLIC_URL));
    const ext = extname(path);
    const zip = [".jpg", ".woff2", ".onnx"].includes(ext) ? null : await promisify(gzip)(body);
    const fixed = /^\/(vendor|models|fonts)\//.test(url);
    files.set(url, { body, zip, type: TYPES[ext] ?? "application/octet-stream", cache: fixed ? "public, max-age=2592000" : "no-cache" });
  };
  const dir = join(root, "public");
  const list = await readdir(dir, { recursive: true, withFileTypes: true });
  await Promise.all(list.filter((e) => e.isFile()).map((e) => {
    const path = join(e.parentPath, e.name);
    return add("/" + path.slice(dir.length + 1).split(sep).join("/"), path);
  }));
  // As mesmas regras rodam no celular quando se joga sozinho.
  for (const f of ["logic", "horde"]) await add(`/${f}.js`, join(root, `src/${f}.js`));
  files.set("/", files.get("/index.html"));
  return files;
}

function serve(files, req, res) {
  const path = req.url.split("?")[0];
  if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();
  if (path === "/healthz") return void res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
  const f = files.get(path);
  if (!f) return void res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
  const zip = f.zip && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  const body = zip ? f.zip : f.body;
  res.writeHead(200, {
    "Content-Type": f.type, "Content-Length": body.length, "Cache-Control": f.cache,
    "X-Content-Type-Options": "nosniff", "Permissions-Policy": "camera=(self), microphone=()",
    // Página isolada: é o que libera várias linhas de execução para medir o cômodo.
    "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp",
    Vary: "Accept-Encoding", ...(zip && { "Content-Encoding": "gzip" }),
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

/* ---------- salas ---------- */

function parse(raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  if (typeof m !== "object" || m === null) return null;
  if (m.type === "join" && typeof m.id === "string" && /^[A-Za-z0-9-]{16,64}$/.test(m.id)) {
    return { type: "join", id: m.id, name: typeof m.name === "string" ? m.name : "" };
  }
  if (m.type === "action" && typeof m.action === "object" && m.action !== null && !Array.isArray(m.action)) {
    return { type: "action", action: m.action };
  }
  return null;
}

class Room {
  constructor(onEmpty) {
    this.state = logic.create(randomInt(2 ** 32));
    this.sockets = new Map(); // ws -> id do jogador, ou null antes de entrar
    this.onEmpty = onEmpty;
    this.schedule();
  }
  write(ws, data) { if (ws.readyState === 1) ws.send(JSON.stringify(data)); }
  commit(state) {
    this.state = { ...state, ev: [] };
    const now = Date.now();
    for (const [ws, id] of this.sockets) {
      if (id && state.players[id]) this.write(ws, { type: "state", now, view: logic.viewFor(state, id) });
    }
    this.schedule();
  }
  schedule() {
    clearTimeout(this.timer);
    const wake = logic.nextWake(this.state);
    const wait = wake === null ? IDLE_MS : Math.max(5, wake - Date.now());
    this.timer = setTimeout(() => {
      this.tick();
      if (logic.nextWake(this.state) === null && !this.sockets.size) this.onEmpty();
      else this.schedule();
    }, wait);
    this.timer.unref();
  }
  tick() {
    const next = logic.tick(this.state, Date.now());
    if (next !== this.state) this.commit(next);
  }
  message(ws, raw) {
    const msg = parse(raw);
    if (!msg) return this.write(ws, { type: "error", error: "mensagem inválida" });
    this.tick(); // o que já venceu acontece antes da ação que chegou agora
    const now = Date.now();
    if (msg.type === "join") {
      const next = logic.join(this.state, msg.id, msg.name, now);
      if (!next) return this.write(ws, { type: "full" });
      this.sockets.set(ws, msg.id);
      return this.commit(next);
    }
    const id = this.sockets.get(ws);
    if (!id) return this.write(ws, { type: "error", error: "entre na sala primeiro" });
    const verdict = logic.validateAction(this.state, id, msg.action, now);
    if (verdict.ok) return this.commit(logic.applyAction(this.state, id, msg.action, now));
    this.write(ws, { type: "error", error: verdict.error, k: String(msg.action.k ?? "") });
    // Reenvia a verdade: a previsão do celular estava errada.
    if (this.state.players[id]) this.write(ws, { type: "state", now, view: logic.viewFor(this.state, id) });
  }
  close(ws) {
    const id = this.sockets.get(ws);
    this.sockets.delete(ws);
    // Recarregar a página abre o socket novo antes de o velho cair.
    if (id && ![...this.sockets.values()].includes(id)) this.commit(logic.leave(this.state, id, Date.now()));
  }
}

export async function start({ port = 3000, host = "0.0.0.0" } = {}) {
  const files = await loadFiles();
  const rooms = new Map();
  const http = createServer((req, res) => serve(files, req, res));
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });

  http.on("upgrade", (req, socket, head) => {
    const refuse = (why) => socket.end(`HTTP/1.1 ${why}\r\nConnection: close\r\n\r\n`);
    socket.on("error", () => {});
    const name = /^\/ws\/([A-Z0-9]{4,8})$/.exec(req.url.split("?")[0])?.[1];
    if (!name) return refuse("404 Not Found");
    let room = rooms.get(name);
    if (!room) {
      if (rooms.size >= MAX_ROOMS) {
        const idle = [...rooms].find(([, r]) => !r.sockets.size);
        if (!idle) return refuse("503 Service Unavailable");
        clearTimeout(idle[1].timer);
        rooms.delete(idle[0]);
      }
      rooms.set(name, (room = new Room(() => rooms.delete(name))));
    }
    if (room.sockets.size >= MAX_SOCKETS) return refuse("503 Service Unavailable");
    wss.handleUpgrade(req, socket, head, (ws) => {
      room.sockets.set(ws, null);
      let budget = 60, at = Date.now();
      ws.alive = true;
      ws.on("pong", () => { ws.alive = true; });
      ws.on("error", () => {});
      ws.on("close", () => room.close(ws));
      ws.on("message", (data, binary) => {
        ws.alive = true;
        const now = Date.now();
        budget = Math.min(60, budget + (now - at) * 0.03); // ~30 por segundo
        at = now;
        if (--budget < 0) return ws.close(1008);
        const raw = data.toString();
        if (raw === "__ping") return ws.send("__pong");
        if (binary) return;
        try { room.message(ws, raw); } catch (e) { console.error("sala", name, e); }
      });
    });
  });

  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 15000);
  await new Promise((ok, fail) => http.once("error", fail).listen(port, host, ok));
  return {
    port: http.address().port,
    stop: () => new Promise((ok) => {
      clearInterval(beat);
      for (const ws of wss.clients) ws.terminate();
      http.close(ok);
      http.closeAllConnections();
    }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = await start({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST });
  console.log(`Duelo em Casa na porta ${app.port}`);
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => app.stop().then(() => process.exit(0)));
}
