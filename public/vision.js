/** A câmera e a conversa com o worker que enxerga pessoas. */

const FILES = [
  ["wasm", "vendor/mp/vision_wasm_internal.wasm", 9574032],
  ["det", "models/det.tflite", 4602795],
  ["pos", "models/pose.task", 5777746],
];
const TOTAL = FILES.reduce((s, f) => s + f[2], 0);

export const ASSIST = { facil: 0.075, normal: 0.035, dificil: 0.008 };

/** Plano B: um iframe invisível com a mesma conversa de um worker. */
function framePort() {
  return new Promise((ok, fail) => {
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
    f.src = "vision-frame.html";
    const port = {
      onmessage: null, onerror: null,
      postMessage: (m, t) => f.contentWindow.postMessage(m, location.origin, t),
    };
    addEventListener("message", (e) => {
      if (e.source !== f.contentWindow || e.origin !== location.origin) return;
      if (e.data.k === "loaded") ok(port);
      else port.onmessage?.(e);
    });
    setTimeout(() => fail(new Error("O detector não iniciou")), 20000);
    document.body.append(f);
  });
}

export class Vision {
  constructor(video) {
    this.video = video;
    this.progress = 0;
    this.onprogress = () => {};
    this.assist = ASSIST.normal;
    this.zoom = 1; // luneta: recorta só o miolo da imagem
    this.shooting = false;
    this.queued = null;
    this.waiting = new Map();
    this.shotN = 0;
    this.busy = false;
    this.last = null; // último olhar: {box, zone, at}
    this.rot = 0; // -1 | 0 | 1: celular deitado com a rotação da tela travada
    this.size = [1, 1];
    this.running = false;
    this.look = this.canvas(320);
    this.shotC = this.canvas(512);
    this.light = null;
  }
  canvas(n) {
    const c = document.createElement("canvas");
    c.width = c.height = n;
    return c.getContext("2d", { willReadFrequently: true });
  }

  /** Baixa e aquece os modelos. Pode ser chamado cedo; só roda uma vez. */
  load() {
    return (this.loading ??= this.start().catch((e) => {
      this.loading = null;
      throw e;
    }));
  }
  async start() {
    let got = 0;
    const get = async ([, url]) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Falha ao baixar ${url}`);
      const parts = [];
      const rd = res.body.getReader();
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        this.progress = Math.min(0.94, (got / TOTAL) * 0.94);
        this.onprogress(this.progress);
      }
      return new Blob(parts).arrayBuffer();
    };
    const bufs = await Promise.all(FILES.map(get));
    const boot = (port) => new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error("O detector demorou demais para iniciar")), 45000);
      port.onerror = (e) => fail(new Error(e.message || "O detector não iniciou"));
      port.onmessage = ({ data }) => {
        clearTimeout(timer);
        if (data.k === "ready") ok(port);
        else fail(new Error(data.message));
      };
      const m = { k: "init" };
      FILES.forEach(([k], i) => (m[k] = bufs[i].slice(0)));
      port.postMessage(m, FILES.map(([k]) => m[k]));
    });
    let w;
    try {
      w = await boot(new Worker("vision-worker.js"));
    } catch (e) {
      console.warn("Detector fora do worker:", e.message);
      w = await boot(await framePort());
    }
    this.worker = w;
    w.onmessage = ({ data }) => this.reply(data);
    this.progress = 1;
    this.onprogress(1);
  }

  async openCamera() {
    if (this.stream?.getVideoTracks()[0]?.readyState === "live") return;
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: "Unsupported" });
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
  }
  closeCamera() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  /**
   * Recorta o quadrado central do que está na tela, já em pé. O lado é a altura
   * visível, então a mira cai sempre no centro do recorte.
   */
  grab(ctx) {
    const v = this.video, n = ctx.canvas.width;
    const W = v.videoWidth, H = v.videoHeight, [sw, sh] = this.size;
    if (!W || v.readyState < 2) return null;
    const scale = Math.max(sw / W, sh / H);
    const side = (this.rot ? sw : sh) / scale / this.zoom;
    ctx.setTransform(1, 0, 0, 1, n / 2, n / 2);
    if (this.rot) ctx.rotate((-this.rot * Math.PI) / 2);
    ctx.drawImage(v, W / 2 - side / 2, H / 2 - side / 2, side, side, -n / 2, -n / 2, n, n);
    return ctx.getImageData(0, 0, n, n);
  }

  /**
   * A imagem inteira da câmera, em pé e deitada, para medir o cômodo. Vai de
   * ponta a ponta no lado comprido; em cima e embaixo sobra ou falta um pouco.
   */
  wide(ctx) {
    const v = this.video, { width: w, height: h } = ctx.canvas, W = v.videoWidth, H = v.videoHeight;
    if (!W || v.readyState < 2) return null;
    // Com a rotação travada, a imagem deitada chega em pé no quadro.
    const k = w / (this.rot ? H : W);
    ctx.setTransform(1, 0, 0, 1, w / 2, h / 2);
    if (this.rot) ctx.rotate((-this.rot * Math.PI) / 2);
    ctx.drawImage(v, (-W * k) / 2, (-H * k) / 2, W * k, H * k);
    return ctx.getImageData(0, 0, w, h);
  }
  /** Tangente de meia abertura vertical do que aparece na tela, dada a do lado comprido. */
  tanUp(tan) {
    const { videoWidth: W, videoHeight: H } = this.video, [sw, sh] = this.size;
    if (!W) return null;
    const scale = Math.max(sw / W, sh / H), up = (this.rot ? sw : sh) / scale;
    return (tan * up) / Math.max(W, H);
  }
  /** Devolve a memória do detector: a horda precisa dela para medir o cômodo. */
  unload() {
    if (!this.worker) return;
    this.worker.terminate?.();
    this.worker = this.loading = null;
    this.busy = this.shooting = false;
    this.queued = null;
    this.progress = 0;
  }

  run(on) {
    this.running = on;
    if (on) this.next();
  }
  next() {
    if (!this.running || this.busy || !this.worker) return;
    const img = this.grab(this.look);
    if (!img) return void setTimeout(() => this.next(), 100);
    if (!this.light || Math.random() < 0.2) this.light = this.average(img.data);
    this.busy = true;
    this.sent = performance.now();
    this.worker.postMessage({ k: "look", buf: img.data.buffer, size: 320, assist: this.assist, zoom: this.zoom }, [img.data.buffer]);
  }
  average(d) {
    let r = 0, g = 0, b = 0, c = 0;
    for (let i = 0; i < d.length; i += 4 * 397) { r += d[i]; g += d[i + 1]; b += d[i + 2]; c++; }
    return [r / c / 255, g / c / 255, b / c / 255];
  }

  /**
   * Avalia um tiro dado agora. Resolve com {zone, box, m} e nunca rejeita.
   * Na rajada, os tiros que saem enquanto um é analisado dividem a próxima
   * análise: a resposta nunca atrasa mais que duas, por mais rápida que seja a arma.
   */
  shoot() {
    if (this.queued) return this.queued.promise;
    const img = this.worker && this.grab(this.shotC);
    if (!img) return Promise.resolve({ zone: null });
    const job = { n: ++this.shotN, img, before: this.last, zoom: this.zoom, assist: this.assist };
    job.promise = new Promise((ok) => (job.ok = ok));
    if (this.shooting) this.queued = job;
    else this.send(job);
    return job.promise;
  }
  send(job) {
    this.shooting = true;
    const end = (r) => {
      clearTimeout(timer);
      if (!this.waiting.delete(job.n)) return;
      const { before } = job;
      // Borrão do movimento: vale o que a câmera viu um instante antes.
      if (!r.box && !r.late && before?.zone && performance.now() - before.at < 420) {
        r = { ...r, zone: before.zone === "head" ? "body" : before.zone, m: before.m };
      }
      job.ok(r);
      const next = this.queued;
      this.queued = null;
      this.shooting = false;
      if (next) this.send(next);
    };
    const timer = setTimeout(() => end({ zone: null, late: true }), 1100);
    this.waiting.set(job.n, end);
    const buf = job.img.data.buffer;
    this.worker.postMessage({ k: "shot", n: job.n, buf, size: 512, assist: job.assist, zoom: job.zoom }, [buf]);
  }

  reply(m) {
    if (m.k === "shot" || (m.k === "error" && m.for === "shot")) {
      this.waiting.get(m.n)?.({ zone: null, box: null, ...m });
      return;
    }
    this.busy = false;
    if (m.k === "look") {
      this.last = { box: m.box, zone: m.zone, m: m.m, at: performance.now() };
      this.ms = m.ms;
    }
    // Folga entre olhares: no máximo ~14 por segundo, e nunca a CPU toda.
    setTimeout(() => this.next(), Math.max(12, 70 - (m.ms || 0), (m.ms || 0) * 0.25));
  }
}
