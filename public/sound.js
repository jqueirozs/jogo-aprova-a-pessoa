/** Todos os sons são sintetizados aqui: nenhum arquivo, nenhuma espera. */
let ctx, out, noiseBuf, wet;
let muted = false;

export function unlock() {
  if (!ctx) {
    // iPhone: toca mesmo com a chavinha no silencioso.
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* sem suporte */ }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC({ latencyHint: "interactive" });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.16;
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.9;
    out.connect(comp).connect(ctx.destination);
    const n = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // Eco curto de sala.
    const ir = ctx.createBuffer(2, ctx.sampleRate * 0.9, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const x = ir.getChannelData(c);
      for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 4.5);
    }
    wet = ctx.createConvolver();
    wet.buffer = ir;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    wet.connect(g).connect(out);
  }
  if (ctx.state !== "running") ctx.resume().catch(() => {});
}
export function setMuted(m) {
  muted = m;
  if (out) out.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.02);
}
export function buzz(p) {
  try { navigator.vibrate?.(p); } catch { /* iPhone não vibra pela web */ }
}

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function noise(t, { f = 1000, q = 0.7, type = "bandpass", to, a = 0.001, peak = 0.5, d = 0.1, rev = 0 }) {
  const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t);
  if (to) b.frequency.exponentialRampToValueAtTime(to, t + d);
  env(g, t, a, peak, d);
  s.connect(b).connect(g).connect(out);
  if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r).connect(wet); }
  s.start(t, Math.random()); s.stop(t + a + d + 0.05);
}
function tone(t, { f = 440, to, type = "sine", a = 0.002, peak = 0.3, d = 0.15, rev = 0 }) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
  env(g, t, a, peak, d);
  o.connect(g).connect(out);
  if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r).connect(wet); }
  o.start(t); o.stop(t + a + d + 0.05);
}
const click = (t, f, p) => { noise(t, { f, q: 2.5, peak: p, d: 0.035 }); tone(t, { f: f * 0.4, type: "square", peak: p * 0.16, d: 0.025 }); };

const S = {
  shot(t) {
    noise(t, { f: 5200, type: "highpass", q: 0.4, peak: 0.85, d: 0.05, rev: 0.5 });
    noise(t, { f: 1900, to: 260, q: 0.5, peak: 1.3, d: 0.2, rev: 0.7 });
    tone(t, { f: 190, to: 42, peak: 1.1, d: 0.17 });
    click(t + 0.075, 2600, 0.16);
  },
  far(t) {
    noise(t, { f: 900, to: 170, type: "lowpass", peak: 0.55, d: 0.28, rev: 1 });
    tone(t, { f: 120, to: 45, peak: 0.45, d: 0.2 });
  },
  dry(t) { click(t, 3200, 0.4); },
  reload(t) {
    click(t + 0.2, 1700, 0.45);
    noise(t + 0.24, { f: 900, to: 2200, q: 1, peak: 0.12, d: 0.14 });
    noise(t + 1.0, { f: 2400, to: 800, q: 1, peak: 0.16, d: 0.12 });
    click(t + 1.17, 1200, 0.7);
    click(t + 1.42, 2300, 0.45);
    click(t + 1.55, 1800, 0.7);
  },
  hit(t) { tone(t, { f: 1900, to: 1500, type: "triangle", peak: 0.4, d: 0.05 }); noise(t, { f: 4200, q: 3, peak: 0.35, d: 0.03 }); },
  head(t) { S.hit(t); tone(t + 0.02, { f: 2640, peak: 0.32, d: 0.35, rev: 0.5 }); tone(t + 0.02, { f: 3960, peak: 0.14, d: 0.25 }); },
  block(t) { tone(t, { f: 620, to: 900, type: "triangle", peak: 0.35, d: 0.14 }); },
  hurt(t) { tone(t, { f: 150, to: 50, peak: 1.1, d: 0.2 }); noise(t, { f: 480, q: 0.8, peak: 0.7, d: 0.11 }); },
  kill(t) { [660, 880, 1320].forEach((f, i) => tone(t + i * 0.075, { f, type: "triangle", peak: 0.35, d: 0.22, rev: 0.4 })); },
  death(t) { tone(t, { f: 320, to: 40, type: "sawtooth", peak: 0.4, d: 0.9, rev: 0.5 }); noise(t, { f: 700, to: 90, type: "lowpass", peak: 0.7, d: 0.8 }); },
  spawn(t) { tone(t, { f: 260, to: 780, type: "triangle", peak: 0.3, d: 0.4, rev: 0.4 }); },
  item(t) { tone(t, { f: 990, peak: 0.16, d: 0.2, rev: 0.6 }); tone(t + 0.12, { f: 1320, peak: 0.16, d: 0.3, rev: 0.6 }); },
  take(t) { tone(t, { f: 700, type: "triangle", peak: 0.3, d: 0.09 }); tone(t + 0.07, { f: 1400, type: "triangle", peak: 0.3, d: 0.2 }); },
  heal(t) { for (let i = 0; i < 4; i++) noise(t + 0.2 + i * 0.5, { f: 2600, to: 1500, q: 0.9, a: 0.05, peak: 0.13, d: 0.2 }); },
  healed(t) { [520, 660, 780].forEach((f, i) => tone(t + i * 0.09, { f, peak: 0.24, d: 0.25 })); },
  beep(t) { tone(t, { f: 740, type: "square", peak: 0.11, d: 0.09 }); },
  go(t) { tone(t, { f: 1110, type: "square", peak: 0.16, d: 0.45, rev: 0.4 }); tone(t, { f: 555, type: "square", peak: 0.12, d: 0.45 }); },
  heart(t) { tone(t, { f: 62, to: 38, peak: 0.85, d: 0.14 }); tone(t + 0.17, { f: 56, to: 36, peak: 0.6, d: 0.14 }); },
  charge(t) { tone(t, { f: 300, to: 1500, type: "sawtooth", peak: 0.1, a: 0.3, d: 0.55 }); },
  win(t) { [523, 659, 784, 1047].forEach((f, i) => { tone(t + i * 0.13, { f, type: "triangle", peak: 0.36, d: i === 3 ? 1 : 0.22, rev: 0.5 }); tone(t + i * 0.13, { f: f / 2, type: "square", peak: 0.06, d: 0.2 }); }); },
  lose(t) { [440, 415, 370, 277].forEach((f, i) => tone(t + i * 0.22, { f, type: "triangle", peak: 0.32, d: i === 3 ? 1.1 : 0.28, rev: 0.5 })); },
  tap(t) { click(t, 2000, 0.12); },
};
export function play(name) {
  if (!ctx || muted || ctx.state !== "running") return;
  S[name](ctx.currentTime + 0.001);
}
