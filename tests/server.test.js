import { afterAll, beforeAll, expect, it } from "vitest";
import WebSocket from "ws";
import { start } from "../server.js";

let app, base;
beforeAll(async () => { app = await start({ port: 0, host: "127.0.0.1" }); base = `127.0.0.1:${app.port}`; });
afterAll(() => app.stop());

const A = "a".repeat(20), B = "b".repeat(20), C = "c".repeat(20);
async function phone(room, id, name) {
  const ws = new WebSocket(`ws://${base}/ws/${room}`);
  const seen = [], waits = [];
  ws.on("message", (d) => {
    const s = d.toString(), m = s === "__pong" ? { type: "pong" } : JSON.parse(s);
    seen.push(m);
    for (const w of [...waits]) if (w.test(m)) { waits.splice(waits.indexOf(w), 1); w.ok(m); }
  });
  await new Promise((ok, fail) => ws.on("open", ok).on("error", fail));
  const p = {
    ws, send: (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m)),
    act: (action) => p.send({ type: "action", action }),
    until: (test) => new Promise((ok) => { const old = seen.find(test); old ? ok(old) : waits.push({ test, ok }); }),
  };
  if (id) p.send({ type: "join", id, name });
  return p;
}

it("serve a página, as regras e os modelos; nada fora de public", async () => {
  const get = (p) => fetch(`http://${base}${p}`);
  expect((await get("/?sala=ABCD")).headers.get("content-type")).toContain("text/html");
  expect((await get("/logic.js")).status).toBe(200);
  const horde = await get("/horde.js");
  expect(horde.status).toBe(200);
  expect(horde.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
  const model = await fetch(`http://${base}/models/depth.onnx`, { method: "HEAD" }); // já vem comprimido
  expect(model.headers.get("content-encoding")).toBeNull();
  expect((await get("/vendor/mp/vision_wasm_internal.wasm")).headers.get("content-type")).toBe("application/wasm");
  for (const p of ["/server.js", "/..%2fpackage.json", "/%2e%2e/package.json"]) expect((await get(p)).status).toBe(404);
});

it("dois celulares entram, a terceira pessoa não, e a contagem começa", async () => {
  const a = await phone("TESTE1", A, "Ana"), b = await phone("TESTE1", B, "Beto");
  await a.until((m) => m.view?.foe);
  const c = await phone("TESTE1", C, "Caio");
  await c.until((m) => m.type === "full");
  a.act({ k: "ready", on: true }); b.act({ k: "ready", on: true });
  await a.until((m) => m.view?.phase === "countdown");
  await b.until((m) => m.view?.phase === "countdown");
  b.ws.close();
  await a.until((m) => m.view?.paused);
  const again = await phone("TESTE1", B, "Beto");
  await again.until((m) => m.view?.foe);
});

it("aguenta lixo e responde ao ping", async () => {
  const p = await phone("TESTE2");
  p.send("{"); await p.until((m) => m.type === "error");
  p.send({ type: "action", action: { k: "shoot" } });
  p.send("__ping"); await p.until((m) => m.type === "pong");
  const closed = new Promise((ok) => p.ws.on("close", ok));
  for (let i = 0; i < 200; i++) p.send("__ping");
  expect(await closed).toBe(1008);
});

it("recusa nome de sala inválido", async () => {
  await expect(phone("x")).rejects.toThrow("404");
});
