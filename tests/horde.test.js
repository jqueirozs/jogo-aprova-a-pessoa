import { describe, expect, it } from "vitest";
import { BINS, EYE, GRID, MAP, RoomMap, matchLens } from "../public/room.js";
import { compose, crowd, FOES, Horde, Nav, offer, PERKS } from "../src/horde.js";

const DEG = Math.PI / 180;
const quat = (yaw, pitch) => {
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
  return [cy * sp, sy * cp, -sy * sp, cy * cp];
};
const rot = ([x, y, z, k]) => [1 - 2 * (y * y + z * z), 2 * (x * y - k * z), 2 * (x * z + k * y),
  2 * (x * y + k * z), 1 - 2 * (x * x + z * z), 2 * (y * z - k * x), 2 * (x * z - k * y), 2 * (y * z + k * x), 1 - 2 * (x * x + y * y)];

/** Sala de 6×5 m com um sofá (1 m de altura) a 2,2 m, na direção -Z. */
const SOFA = { x0: -1, x1: 1, y1: 0.95, z0: -3, z1: -2.2 };
function trace(d) {
  let t = d[1] < 0 ? -EYE / d[1] : (2.6 - EYE) / Math.max(1e-6, d[1]);
  for (const [a, lim] of [[0, 3], [2, d[2] < 0 ? 4.5 : 2.5]]) if (d[a]) t = Math.min(t, lim / Math.abs(d[a]));
  let lo = 0, hi = t;
  for (const [a, b, o, v] of [[SOFA.x0, SOFA.x1, 0, d[0]], [-EYE, SOFA.y1 - EYE, 0, d[1]], [SOFA.z0, SOFA.z1, 0, d[2]]]) {
    const p = (a - o) / v, q = (b - o) / v;
    lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q));
  }
  return lo < hi ? lo : t;
}
const W = 154, H = 84, tan = Math.tan(32.5 * DEG);
function view(yaw, pitch, scale = 7, off = 0.3) {
  const q = quat(yaw, pitch), m = rot(q), disp = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const cx = ((i + 0.5) / W - 0.5) * 2 * tan, cy = -((j + 0.5) / H - 0.5) * 2 * tan * (H / W);
    const d = [m[0] * cx + m[1] * cy - m[2], m[3] * cx + m[4] * cy - m[5], m[6] * cx + m[7] * cy - m[8]];
    disp[j * W + i] = scale / trace(d) - off; // profundidade planar, com escala e zero arbitrários
  }
  return { disp, w: W, h: H, q, tan };
}
function scanned() {
  const M = new RoomMap();
  for (let i = 0; i < 14; i++) expect(M.add(view((i * Math.PI) / 6, i % 2 ? -0.15 : -0.4, 3 + i, i * 0.05)).ok).toBe(true);
  return M;
}

describe("mapa do cômodo", () => {
  const M = scanned(), s = M.survey();
  it("descobre a escala pelo chão, seja qual for a do modelo", () => {
    for (const [yaw, pitch] of [[0, -20], [0, 0], [90, -10], [180, -5], [200, -30], [270, 2]]) {
      const y = yaw * DEG, p = pitch * DEG;
      const real = trace([-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)]);
      expect(Math.abs(M.at(y, p) / real - 1), `${yaw}/${pitch}`).toBeLessThan(0.1);
    }
  });
  it("acha o sofá, o esconderijo atrás dele e as paredes", () => {
    const k = (x, z) => s.grid[Math.floor(z / GRID.cell + GRID.n / 2) * GRID.n + Math.floor(x / GRID.cell + GRID.n / 2)];
    expect(k(0.3, -2.3)).toBeGreaterThan(0.7);
    expect(k(2, -2)).toBe(0);
    expect(s.hides.some((h) => !h.side && Math.abs(h.yaw) < 0.3 && h.dist > 2.8 && h.dist < 4.4)).toBe(true);
    expect(s.walls.length).toBeGreaterThan(20);
    expect(s.seen.every(Boolean)).toBe(true);
  });
  it("recusa imagem que não dá para medir", () => {
    const M2 = new RoomMap();
    const flat = { ...view(0, 0.5), disp: new Float32Array(W * H).fill(2) };
    expect(M2.add(flat).ok).toBe(false);
  });
  it("mede a abertura da lente comparando giro e imagem", () => {
    const w = 96, h = 54, real = Math.tan(31 * DEG);
    const shot = (yaw) => {
      const m = rot(quat(yaw, -0.1)), g = new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const cx = ((i + 0.5) / w - 0.5) * 2 * real, cy = -((j + 0.5) / h - 0.5) * 2 * real * (h / w);
        const x = m[0] * cx + m[1] * cy - m[2], y = m[3] * cx + m[4] * cy - m[5], z = m[6] * cx + m[7] * cy - m[8];
        const a = Math.atan2(x, -z), b = y / Math.hypot(x, z);
        g[j * w + i] = 128 + 50 * Math.sin(a * 17 + 3 * Math.sin(a * 5)) + 40 * Math.sin(b * 13 + a * 4);
      }
      return g;
    };
    const A = rot(quat(0, -0.1)), B = rot(quat(0.3, -0.1)), rel = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) rel.push(A[r] * B[c] + A[3 + r] * B[3 + c] + A[6 + r] * B[6 + c]);
    const got = matchLens(shot(0), shot(0.3), w, h, rel);
    expect(Math.abs((2 * Math.atan(got)) / DEG - 62)).toBeLessThan(2.5);
  });
});

describe("caminhos", () => {
  const s = scanned().survey(), nav = new Nav(s);
  it("quem sai de trás do sofá chega ao jogador", () => {
    let x = 0.1, z = -3.6, top = 0;
    for (let i = 0; i < 900 && Math.hypot(x, z) > 0.9; i++) {
      const [dx, dz] = nav.toward(x, z);
      x += dx * 0.02; z += dz * 0.02; top = Math.max(top, nav.height(x, z));
    }
    expect(Math.hypot(x, z)).toBeLessThan(0.95);
    expect(top).toBeLessThan(1.2);
  });
  it("nada nasce dentro da parede nem num setor nunca visto", () => {
    const half = { ...s, seen: s.seen.map((_, b) => (b < BINS / 4 ? 1 : 0)) }, n2 = new Nav(half), h = new Horde(3);
    for (let i = 0; i < 300; i++) {
      const kind = ["walker", "roach", "crawler", "brute"][i % 4], p = n2.spawn(kind, h.rnd, 0.7, null, 9);
      expect(Math.abs(p.x)).toBeLessThan(3.7); expect(p.z).toBeGreaterThan(-5.1);
      const yaw = Math.atan2(-p.x, -p.z);
      expect(yaw).toBeGreaterThan(-0.15); expect(yaw).toBeLessThan(Math.PI / 2 + 0.4);
    }
  });
});

describe("hordas", () => {
  /** Joga sozinho: a cada `every` s acerta o mais próximo. */
  function run(h, sec, every, dmg = 40) {
    let hurt = 0, acc = 0;
    const log = [];
    for (let t = 0; t < sec; t += 0.05) {
      h.step(0.05, 0, true);
      acc += 0.05;
      if (acc >= every) { acc = 0; const f = h.foes.filter((o) => o.act !== "dead").sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]; if (f) h.hurt(f.id, dmg, "body"); }
      for (const e of h.drain()) { log.push(e); if (e.t === "bite") hurt += e.dmg; if (e.t === "choose") h.choose(e.offer[0]); }
      for (const f of h.foes) expect(Number.isFinite(f.x + f.y + f.z + f.yaw)).toBe(true);
    }
    return { hurt, log };
  }
  it("passa de horda em horda, com melhoria no meio e chefe a cada cinco", () => {
    const h = new Horde(11);
    h.setRoom(scanned().survey());
    h.next();
    const { log } = run(h, 420, 0.25, 60);
    expect(h.wave).toBeGreaterThanOrEqual(6);
    expect(log.some((e) => e.t === "spawn" && e.kind === "brute")).toBe(true);
    expect(new Set(log.filter((e) => e.t === "spawn").map((e) => e.how)).size).toBeGreaterThanOrEqual(4);
    expect(h.kills).toBeGreaterThan(30);
  });
  it("quem não atira apanha de todos os tipos", () => {
    for (const kind of Object.keys(FOES)) {
      const h = new Horde(5);
      h.wave = 1; h.phase = "fight"; h.queue = [kind]; h.timer = 0;
      const { hurt } = run(h, 22, 99);
      expect(hurt, kind).toBeGreaterThan(5);
    }
  });
  it("respeita o limite em cena e o morto não volta", () => {
    const h = new Horde(8);
    h.wave = 3; h.next();
    for (let t = 0; t < 40; t += 0.05) { h.step(0.05, 0, false); expect(h.foes.length).toBeLessThanOrEqual(crowd(4)); }
    const id = h.foes[0].id;
    expect(h.hurt(id, 9999, "head")).toMatchObject({ kill: true, head: true });
    expect(h.hurt(id, 9999, "head")).toBeNull();
  });
  it("cada tipo estreia na sua horda", () => {
    const h = new Horde(2);
    for (const [k, F] of Object.entries(FOES)) expect(compose(F.from, h.rnd), k).toContain(k);
    for (let w = 3; w < 30; w++) for (const k of compose(w, h.rnd)) expect(FOES[k].from).toBeLessThanOrEqual(w);
  });
  it("as melhorias valem e respeitam o máximo", () => {
    const h = new Horde(4);
    h.add("walker", { x: 0, z: -3, how: "side" }); h.perks = { dano: 1 };
    expect(h.hurt(1, 50, "body").dmg).toBe(60);
    const full = Object.fromEntries(Object.entries(PERKS).filter(([, p]) => p.max < 99).map(([k, p]) => [k, p.max]));
    for (let i = 0; i < 50; i++) for (const k of offer(full, h.rnd, 40)) expect(PERKS[k].max).toBe(99);
    expect(new Set(offer({}, h.rnd, 40)).size).toBe(3);
  });
});
