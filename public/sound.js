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

const rack = (t) => { noise(t, { f: 1100, to: 600, q: 1, peak: 0.3, d: 0.1 }); click(t + 0.08, 1000, 0.75); noise(t + 0.17, { f: 700, to: 1500, q: 1, peak: 0.3, d: 0.09 }); click(t + 0.26, 1500, 0.8); };
const bolt = (t) => { click(t, 2400, 0.4); noise(t + 0.08, { f: 1800, to: 900, q: 1.2, peak: 0.16, d: 0.12 }); click(t + 0.22, 1700, 0.45); noise(t + 0.3, { f: 900, to: 1900, q: 1.2, peak: 0.16, d: 0.1 }); click(t + 0.42, 1300, 0.6); };
const SHOTS = {
  pistol(t) {
    noise(t, { f: 5200, type: "highpass", q: 0.4, peak: 0.85, d: 0.05, rev: 0.5 });
    noise(t, { f: 1900, to: 260, q: 0.5, peak: 1.3, d: 0.2, rev: 0.7 });
    tone(t, { f: 190, to: 42, peak: 1.1, d: 0.17 });
    click(t + 0.075, 2600, 0.16);
  },
  smg(t) {
    noise(t, { f: 5800, type: "highpass", q: 0.4, peak: 0.55, d: 0.03, rev: 0.25 });
    noise(t, { f: 2300 + Math.random() * 300, to: 480, q: 0.6, peak: 0.95, d: 0.09, rev: 0.3 });
    tone(t, { f: 230, to: 70, peak: 0.75, d: 0.08 });
  },
  shotgun(t) {
    noise(t, { f: 3800, type: "highpass", q: 0.4, peak: 0.9, d: 0.08, rev: 0.6 });
    noise(t, { f: 1300, to: 120, type: "lowpass", q: 0.5, peak: 1.8, d: 0.42, rev: 0.9 });
    tone(t, { f: 130, to: 30, peak: 1.4, d: 0.34 });
    rack(t + 0.27);
  },
  sniper(t) {
    noise(t, { f: 7000, type: "highpass", q: 0.3, peak: 1.1, d: 0.045, rev: 1 });
    noise(t + 0.005, { f: 2600, to: 180, q: 0.4, peak: 1.6, d: 0.38, rev: 1.3 });
    tone(t, { f: 240, to: 34, peak: 1.3, d: 0.3 });
    bolt(t + 0.42);
  },
  revolver(t) {
    noise(t, { f: 4600, type: "highpass", q: 0.4, peak: 1, d: 0.06, rev: 0.7 });
    noise(t, { f: 1600, to: 170, q: 0.45, peak: 1.6, d: 0.32, rev: 0.95 });
    tone(t, { f: 165, to: 34, peak: 1.35, d: 0.27 });
  },
};
const S = {
  shot(t, gun) { SHOTS[gun](t); },
  far(t, gun) {
    const [f, d, p] = { pistol: [900, 0.28, 0.55], smg: [1100, 0.14, 0.4], shotgun: [600, 0.5, 0.8], sniper: [1300, 0.7, 0.75], revolver: [750, 0.4, 0.7] }[gun];
    noise(t, { f, to: 170, type: "lowpass", peak: p, d, rev: 1 });
    tone(t, { f: f / 7.5, to: 40, peak: p * 0.8, d: d * 0.7 });
  },
  swap(t) { noise(t, { f: 700, to: 1900, q: 0.8, peak: 0.14, d: 0.12 }); click(t + 0.14, 1500, 0.4); click(t + 0.24, 2300, 0.3); },
  scope(t) { noise(t, { f: 1800, to: 3200, q: 1.4, peak: 0.12, d: 0.07 }); click(t + 0.05, 3400, 0.16); },
  dry(t) { click(t, 3200, 0.4); },
  reload(t, gun) {
    if (gun === "shotgun") {
      for (const x of [0.55, 1.12, 1.7]) { noise(t + x, { f: 1500, to: 700, q: 1, peak: 0.16, d: 0.09 }); click(t + x + 0.1, 1300, 0.55); }
      return rack(t + 2.25);
    }
    if (gun === "revolver") {
      click(t + 0.2, 2100, 0.45);
      for (let i = 0; i < 6; i++) tone(t + 0.42 + i * 0.045, { f: 3300 + i * 170, type: "triangle", peak: 0.09, d: 0.1 });
      click(t + 1.42, 1300, 0.6); click(t + 1.76, 2000, 0.7);
      for (let i = 0; i < 5; i++) click(t + 1.86 + i * 0.05, 2800, 0.14);
      return;
    }
    if (gun !== "pistol") {
      click(t + 0.25, 1500, 0.45);
      noise(t + 1.3, { f: 2200, to: 800, q: 1, peak: 0.16, d: 0.12 });
      click(t + 1.42, 1100, 0.7);
      return gun === "sniper" ? bolt(t + 2) : (click(t + 1.75, 2200, 0.45), click(t + 1.88, 1700, 0.7));
    }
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
/** Voz de zumbi: duas serras passando por uma garganta (dois formantes). */
function voice(t, { f = 85, to = 60, d = 1.1, peak = 0.5, a = 0.12, f1 = 520, f2 = 1150, rough = 26 }) {
  const g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
  env(g, t, a, peak, d);
  lfo.frequency.value = rough; lfo.type = "square"; lg.gain.value = f * 0.12;
  lfo.connect(lg);
  for (const q of [1, 1.007]) {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(f * q, t);
    o.frequency.linearRampToValueAtTime(f * 1.25 * q, t + d * 0.35);
    o.frequency.exponentialRampToValueAtTime(to * q, t + a + d);
    lg.connect(o.frequency);
    for (const [ff, k] of [[f1, 1], [f2, 0.55], [2600, 0.12]]) {
      const b = ctx.createBiquadFilter(), bg = ctx.createGain();
      b.type = "bandpass"; b.Q.value = 5; bg.gain.value = k;
      b.frequency.setValueAtTime(ff * 0.8, t); b.frequency.linearRampToValueAtTime(ff * 1.2, t + d * 0.4); b.frequency.linearRampToValueAtTime(ff * 0.7, t + a + d);
      o.connect(b).connect(bg).connect(g);
    }
    o.start(t); o.stop(t + a + d + 0.1);
  }
  g.connect(out);
  lfo.start(t); lfo.stop(t + a + d + 0.1);
  noise(t, { f: 900, to: 500, q: 0.8, a, peak: peak * 0.22, d });
}
const rand = (a, b) => a + Math.random() * (b - a);
Object.assign(S, {
  groan(t) { voice(t, { f: rand(70, 100), to: rand(48, 62), d: rand(0.9, 1.6), peak: 0.9, f1: rand(420, 620), f2: rand(950, 1300) }); },
  growl(t) { voice(t, { f: rand(120, 160), to: 90, d: rand(0.45, 0.7), peak: 0.9, a: 0.04, f1: 700, f2: 1600, rough: 38 }); },
  roar(t) { voice(t, { f: 62, to: 34, d: 2.1, peak: 1.4, a: 0.2, f1: 380, f2: 820, rough: 19 }); tone(t, { f: 58, to: 30, peak: 0.7, a: 0.2, d: 1.8 }); },
  skitter(t) { let q = t; for (let i = 0; i < 13; i++) { q += rand(0.018, 0.045); noise(q, { f: rand(3200, 6500), q: 5, peak: rand(0.18, 0.42), d: 0.012 }); } },
  hiss(t) { noise(t, { f: 6500, to: 3800, type: "highpass", q: 0.6, a: 0.05, peak: 0.42, d: 0.4 }); let q = t; for (let i = 0; i < 9; i++) { q += 0.035; tone(q, { f: rand(1700, 2300), type: "square", peak: 0.05, d: 0.018 }); } },
  spit(t) { noise(t, { f: 700, to: 2600, q: 1.4, a: 0.02, peak: 0.7, d: 0.16 }); noise(t + 0.12, { f: 1800, to: 500, q: 1, peak: 0.4, d: 0.2 }); },
  splat(t) { noise(t, { f: 520, to: 130, type: "lowpass", q: 1, peak: 1.2, d: 0.16 }); for (let i = 0; i < 4; i++) noise(t + 0.03 + i * 0.035, { f: rand(500, 1500), q: 3, peak: 0.35, d: 0.03 }); },
  crunch(t) { for (let i = 0; i < 7; i++) noise(t + i * 0.016, { f: rand(1500, 4200), q: 2, peak: 0.6, d: 0.02 }); noise(t + 0.05, { f: 600, to: 180, type: "lowpass", peak: 0.8, d: 0.14 }); },
  pop(t) { tone(t, { f: 180, to: 60, peak: 0.8, d: 0.09 }); noise(t, { f: 1500, to: 300, type: "lowpass", peak: 1.5, d: 0.2 }); for (let i = 0; i < 6; i++) noise(t + 0.06 + i * 0.05, { f: rand(700, 2000), q: 3, peak: 0.25, d: 0.03 }); },
  bite(t) { noise(t, { f: 900, to: 260, q: 0.8, peak: 1.1, d: 0.1 }); click(t + 0.05, 1500, 0.7); },
  dig(t) { for (let i = 0; i < 6; i++) noise(t + i * rand(0.1, 0.17), { f: rand(260, 700), type: "lowpass", peak: 0.8, d: 0.12 }); },
  scan(t) { tone(t, { f: 1500, to: 2300, peak: 0.07, d: 0.09 }); },
  wave(t) { for (const [i, f] of [98, 104, 146].entries()) tone(t, { f, to: f * 0.985, type: "sawtooth", peak: 0.16, a: 0.12 + i * 0.03, d: 1.5, rev: 0.8 }); tone(t, { f: 49, peak: 0.6, a: 0.02, d: 0.9 }); },
  clear(t) { [392, 494, 587, 784].forEach((f, i) => tone(t + i * 0.09, { f, type: "triangle", peak: 0.26, d: 0.35, rev: 0.6 })); },
  perk(t) { [660, 990, 1320].forEach((f, i) => tone(t + i * 0.06, { f, type: "triangle", peak: 0.28, d: 0.22, rev: 0.4 })); },
});
/** Som vindo de um lugar: `side` é o ângulo à direita (rad), `dist` em metros. */
export function playAt(name, side, dist) {
  if (!ctx || muted || ctx.state !== "running") return;
  const g = ctx.createGain(), f = ctx.createBiquadFilter(), p = ctx.createStereoPanner?.(), main = out;
  g.gain.value = Math.min(1, 1.5 / Math.max(0.8, dist));
  f.type = "lowpass";
  f.frequency.value = Math.cos(side) < -0.2 ? 1500 : 9000; // o que está atrás soa abafado
  if (p) { p.pan.value = Math.sin(side) * 0.85; g.connect(f).connect(p).connect(main); } else g.connect(f).connect(main);
  out = g;
  try { S[name](ctx.currentTime + 0.001); } finally { out = main; }
  setTimeout(() => g.disconnect(), 4000);
}
export function play(name, gun) {
  if (!ctx || muted || ctx.state !== "running") return;
  S[name](ctx.currentTime + 0.001, gun);
}
