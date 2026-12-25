/**
 * Mede o cômodo fora da linha principal: recebe uma imagem da câmera e para onde
 * ela apontava, estima a profundidade e soma ao mapa de `room.js`.
 * Nenhuma imagem sai daqui: volta só o mapa.
 *
 *   entra: {k:"init"} | {k:"view", id, buf, w, h, q, tan, scan} | {k:"reset"} | {k:"settle"}
 *   sai:   {k:"progress", p} | {k:"ready", w, h, ms} | {k:"map", ...} | {k:"error", message}
 */
import * as ort from "./vendor/ort/ort.wasm.min.mjs";
import { RoomMap, matchLens } from "./room.js";

const MODEL = "/models/depth.onnx";
const SIZES = [[308, 168], [252, 140]];
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
let session, size = SIZES[0], map = new RoomMap();
let shots = [], lens = [], tan = 0;

async function init() {
  // Várias linhas só com a página isolada (cabeçalhos COOP/COEP do servidor).
  const cores = navigator.hardwareConcurrency || 4;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, cores - 1)) : 1;
  ort.env.wasm.wasmPaths = "/vendor/ort/";
  ort.env.logLevel = "error";
  const res = await fetch(MODEL);
  if (!res.ok) throw new Error("Falha ao baixar o medidor de profundidade");
  const total = Number(res.headers.get("content-length")) || 27e6;
  const buf = new Uint8Array(total + 16), rd = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    buf.set(value, got);
    got += value.length;
    postMessage({ k: "progress", p: Math.min(0.9, (got / total) * 0.9) });
  }
  session = await ort.InferenceSession.create(buf.subarray(0, got), { graphOptimizationLevel: "all" });
  const time = async ([w, h]) => { const t = performance.now(); await infer(new Uint8ClampedArray(w * h * 4).fill(90), w, h); return performance.now() - t; };
  await time(SIZES[1]);
  const ms = await time(SIZES[0]);
  if (ms > 900) size = SIZES[1];
  postMessage({ k: "ready", w: size[0], h: size[1], ms });
}

async function infer(px, w, h) {
  const n = w * h, x = new Float32Array(n * 3);
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) x[c * n + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  const input = new ort.Tensor("float32", x, [1, 3, h, w]);
  const out = await session.run({ [session.inputNames[0]]: input });
  const t = out[session.outputNames[0]], d = Float32Array.from(t.data);
  t.dispose?.();
  return d;
}

/* ---------- a abertura da lente ---------- */

const GW = 96;
function gray(px, w, h) {
  const gh = Math.round((GW * h) / w), g = new Float32Array(GW * gh), sx = w / GW, sy = h / gh;
  for (let j = 0; j < gh; j++) for (let i = 0; i < GW; i++) {
    let s = 0, n = 0;
    for (let y = Math.floor(j * sy); y < (j + 1) * sy - 0.01; y++) for (let x = Math.floor(i * sx); x < (i + 1) * sx - 0.01; x++) {
      const o = (y * w + x) * 4;
      s += px[o] * 0.3 + px[o + 1] * 0.59 + px[o + 2] * 0.11; n++;
    }
    g[j * GW + i] = s / n;
  }
  return { g, gh };
}
const mat = ([x, y, z, k]) => [1 - 2 * (y * y + z * z), 2 * (x * y - k * z), 2 * (x * z + k * y),
  2 * (x * y + k * z), 1 - 2 * (x * x + z * z), 2 * (y * z - k * x),
  2 * (x * z - k * y), 2 * (y * z + k * x), 1 - 2 * (x * x + y * y)];
/** Compara com as vistas vizinhas. Devolve true se a lente mudou o bastante para refazer tudo. */
function calibrate(s) {
  if (lens.length >= 9) return false;
  const B = mat(s.q);
  for (const o of shots.slice(-6)) {
    const A = mat(o.q), rel = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) rel.push(A[r] * B[c] + A[3 + r] * B[3 + c] + A[6 + r] * B[6 + c]);
    const turn = Math.acos(Math.max(-1, Math.min(1, rel[8])));
    if (turn < 0.16 || turn > 0.55) continue;
    const got = matchLens(o.gray.g, s.gray.g, GW, s.gray.gh, rel);
    if (got) lens.push(got);
  }
  if (lens.length < 3) return false;
  const m = [...lens].sort((a, b) => a - b)[lens.length >> 1];
  if (Math.abs(m / tan - 1) < 0.025) return false;
  tan = m;
  return true;
}
function rebuild() {
  map.clear();
  for (const s of shots) s.ok = false;
  for (let k = 0; k < 2; k++) for (const s of shots) if (!s.ok) s.ok = map.add({ ...s, tan }).ok;
}

/** Meia precisão: é o que a placa de vídeo do celular sabe suavizar. */
function halves(inv) {
  const bits = new Uint32Array(inv.buffer, inv.byteOffset, inv.length), out = new Uint16Array(inv.length);
  for (let i = 0; i < out.length; i++) out[i] = inv[i] > 1e-4 ? (bits[i] >>> 13) - 114688 : 0;
  return out;
}

async function view(m) {
  const t0 = performance.now(), px = new Uint8ClampedArray(m.buf);
  tan ||= m.tan;
  const disp = await infer(px, m.w, m.h);
  const s = { disp, w: m.w, h: m.h, q: m.q };
  let r;
  if (m.scan) {
    s.gray = gray(px, m.w, m.h);
    const redo = calibrate(s);
    shots.push(s);
    if (redo) { rebuild(); r = { ok: s.ok }; }
    else {
      r = map.add({ ...s, tan });
      s.ok = r.ok;
      // Quem não achou o chão sozinho tenta de novo agora que há vizinhos.
      if (r.ok) for (const o of shots.filter((q) => !q.ok).slice(0, 2)) o.ok = map.add({ ...o, tan }).ok;
    }
  } else r = map.add({ ...s, tan });
  const inv = map.inv.slice(), half = halves(inv), room = map.survey();
  postMessage({ k: "map", id: m.id, ok: r.ok, views: map.views, tan, lens: lens.length, inv, half, room, ms: performance.now() - t0 }, [inv.buffer, half.buffer]);
}

let line = Promise.resolve();
onmessage = ({ data }) => {
  line = line.then(async () => {
    try {
      if (data.k === "init") await init();
      if (data.k === "view") await view(data);
      if (data.k === "reset") { map.clear(); shots = []; }
      if (data.k === "settle") shots = [];
    } catch (e) {
      postMessage({ k: "error", for: data.k, message: String(e?.message ?? e) });
    }
  });
};
