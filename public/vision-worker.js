/**
 * Encontra pessoas fora da linha principal, para a tela nunca engasgar.
 * Nada sai do aparelho: os modelos rodam aqui, e as imagens morrem aqui.
 *
 * "look": imagem pequena, contínua. Decide se a mira fica vermelha.
 * "shot": imagem maior, no instante do tiro. Acha a pessoa e depois os pontos
 *         do corpo dentro da caixa dela, para saber se foi cabeça ou tronco.
 */
self.exports ??= {};
const IN_WORKER = typeof importScripts === "function";
if (IN_WORKER) importScripts("vendor/mp/vision.js", "hit.js");
const MP = IN_WORKER ? self.exports : self.MPX;
// Em navegadores antigos este mesmo arquivo roda dentro de vision-frame.html.
const reply = (m) => (IN_WORKER ? self.postMessage(m) : self.parent.postMessage(m, self.location.origin));

let detector, pose;
let poseMs = 0; // média do custo da pose neste aparelho

async function init({ det, pos, wasm }) {
  const files = {
    wasmLoaderPath: new URL("vendor/mp/vision_wasm_internal.js", self.location.href).href,
    wasmBinaryPath: URL.createObjectURL(new Blob([wasm], { type: "application/wasm" })),
  };
  detector = await MP.ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: new Uint8Array(det), delegate: "CPU" },
    runningMode: "IMAGE", categoryAllowlist: ["person"], scoreThreshold: 0.3, maxResults: 4,
  });
  pose = await MP.PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: new Uint8Array(pos), delegate: "CPU" },
    runningMode: "IMAGE", numPoses: 1, minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4,
  });
  // Primeira inferência é lenta; que seja agora e não no primeiro tiro.
  const blank = new ImageData(320, 320);
  detector.detect(blank);
  pose.detect(blank);
}

function crop(img, x, y, s) {
  x = Math.round(x); y = Math.round(y); s = Math.round(s);
  const out = new ImageData(s, s);
  const src = new Uint32Array(img.data.buffer), dst = new Uint32Array(out.data.buffer);
  dst.fill(0xff808080);
  for (let j = Math.max(0, -y); j < s && y + j < img.height; j++) {
    const x0 = Math.max(0, x), x1 = Math.min(img.width, x + s);
    if (x1 > x0) dst.set(src.subarray((y + j) * img.width + x0, (y + j) * img.width + x1), j * s + x0 - x);
  }
  return out;
}

function people(img) {
  return detector.detect(img).detections.map((d) => ({
    x: d.boundingBox.originX, y: d.boundingBox.originY,
    w: d.boundingBox.width, h: d.boundingBox.height, score: d.categories[0].score,
  }));
}

function analyse(img, assist, deep, zoom) {
  const n = img.width, aim = { x: n / 2, y: n / 2 };
  const found = people(img).sort((a, b) => Hit.toBox(a, aim) - Hit.toBox(b, aim) || b.score - a.score);
  const box = found[0];
  if (!box) return { box: null, zone: null };
  const norm = { x: box.x / n, y: box.y / n, w: box.w / n, h: box.h / n, score: box.score };
  if (Hit.toBox(box, aim) > assist * box.h * 1.2) return { box: norm, zone: null };
  // A mira usa a mesma análise do tiro, para vermelho querer dizer "acerta".
  // Só em aparelho lento ela se contenta com a caixa, reavaliando de vez em quando.
  if (!deep && poseMs > 110 && Math.random() > 0.1) return { box: norm, m: Hit.metres(box, null, n, zoom), zone: Hit.zoneFromBox(box, aim, assist, 0.2) };
  const s = Math.max(48, Math.max(box.w, box.h) * 1.25);
  const ox = Math.round(box.x + box.w / 2 - s / 2), oy = Math.round(box.y + box.h / 2 - s / 2);
  const t = performance.now();
  const r = pose.detect(crop(img, ox, oy, s));
  poseMs = poseMs ? poseMs * 0.8 + (performance.now() - t) * 0.2 : performance.now() - t;
  const p = r.landmarks[0];
  if (!p) return { box: norm, m: Hit.metres(box, null, n, zoom), zone: box.score > 0.38 ? Hit.zoneFromBox(box, aim, assist * 0.5) : null, how: "box" };
  const S = Math.round(s);
  const lm = p.map((q) => ({ x: q.x * S + ox, y: q.y * S + oy }));
  return { box: norm, m: Hit.metres(box, lm, n, zoom), zone: Hit.zoneFromPose(lm, aim, box, assist), how: "pose", lm: lm.map((q) => [q.x / n, q.y / n]) };
}

self.addEventListener("message", async ({ data: m, origin }) => {
  if (!IN_WORKER && origin !== self.location.origin) return;
  try {
    if (m.k === "init") {
      await init(m);
      reply({ k: "ready" });
      return;
    }
    const t = performance.now();
    const img = new ImageData(new Uint8ClampedArray(m.buf), m.size, m.size);
    const r = analyse(img, m.assist, m.k === "shot", m.zoom);
    reply({ k: m.k, n: m.n, ms: performance.now() - t, ...r });
  } catch (e) {
    reply({ k: "error", for: m.k, n: m.n, message: String(e?.message ?? e) });
  }
});
if (!IN_WORKER) reply({ k: "loaded" });
