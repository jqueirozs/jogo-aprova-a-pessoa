/** Conversa com o `depth-worker.js`, que mede o cômodo pela câmera. */
export class Depth {
  constructor() { this.reset(); }
  reset() { Object.assign(this, { worker: null, loading: null, ready: false, busy: false, dead: false, ms: 0, onmap: () => {} }); }
  /** Nunca falha: num celular que não consegue medir, a horda vem pelo chão. */
  load(progress = () => {}) {
    return (this.loading ??= new Promise((ok) => {
      const give = (why) => { console.warn("Sem medida do cômodo:", why); this.dead = true; this.worker?.terminate(); this.worker = null; ok(false); };
      const slow = setTimeout(() => give("demorou demais"), 120000);
      try { this.worker = new Worker("depth-worker.js", { type: "module" }); } catch (e) { return void give(e.message); }
      this.worker.onerror = (e) => { clearTimeout(slow); give(e.message || "o medidor não abriu"); };
      this.worker.onmessage = ({ data: m }) => {
        if (m.k === "progress") this.progress(m.p);
        if (m.k === "ready") {
          clearTimeout(slow);
          const c = document.createElement("canvas");
          c.width = m.w; c.height = m.h;
          this.ctx = c.getContext("2d", { willReadFrequently: true });
          Object.assign(this, { ready: true, ms: m.ms });
          this.progress(1);
          ok(true);
        }
        if (m.k === "map") { this.busy = false; this.ms = m.ms; this.onmap(m); }
        if (m.k === "error") {
          this.busy = false;
          if (m.for === "init") { clearTimeout(slow); give(m.message); } else console.warn("Medidor:", m.message);
        }
      };
      this.progress = progress;
      this.worker.postMessage({ k: "init" });
    }));
  }
  view(img, q, tan, scan) {
    this.busy = true;
    this.worker.postMessage({ k: "view", buf: img.data.buffer, w: img.width, h: img.height, q: [q.x, q.y, q.z, q.w], tan, scan }, [img.data.buffer]);
  }
  tell(k) { this.worker?.postMessage({ k }); }
  unload() { this.worker?.terminate(); this.reset(); }
}
