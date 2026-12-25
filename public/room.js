/**
 * O cômodo de verdade, medido pela câmera. Funções puras: nada de tela aqui.
 *
 * O modelo de profundidade só diz "mais perto/mais longe" (inverso da distância,
 * com escala e zero desconhecidos). A régua vem do chão: o giroscópio diz para
 * onde cada pixel aponta, o celular está a ~1,45 m de altura, então sabemos a que
 * distância o chão *deveria* estar em cada pixel. Como nada fica abaixo do chão,
 * ele é o fundo da nuvem de pontos, e basta achar a escala que o encosta lá.
 * Quem não vê chão se acerta pelo que já foi mapeado ao lado.
 *
 * Tudo vira uma esfera em volta do jogador (guinada × inclinação) com o inverso
 * da distância até a primeira superfície. 0 é desconhecido.
 */
export const EYE = 1.45; // altura do celular, em metros
const DEG = Math.PI / 180, TAU = Math.PI * 2;
export const MAP = { w: 1440, h: 560, step: 0.25 * DEG, low: -80 * DEG };
export const GRID = { n: 72, cell: 0.14 }; // planta vista de cima, jogador no centro
export const BINS = 120; // setores de 3° para o alcance em cada direção
const FLOOR = 0.13; // abaixo disso é chão
const TALL = 1.5; // acima disso é parede

export const wrap = (a) => a - TAU * Math.round(a / TAU);
const mod = (a, n) => ((a % n) + n) % n;
export const col = (yaw) => mod(Math.floor(yaw / MAP.step), MAP.w);
export const row = (pitch) => Math.floor((pitch - MAP.low) / MAP.step);

function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export class RoomMap {
  constructor() { this.clear(); }
  clear() {
    this.inv = new Float32Array(MAP.w * MAP.h);
    this.seen = new Uint8Array(BINS); // setores já vistos
    this.views = 0;
  }
  /** Distância até a superfície naquela direção, ou 0. */
  at(yaw, pitch) {
    const r = row(pitch);
    if (r < 0 || r >= MAP.h) return 0;
    const v = this.inv[r * MAP.w + col(yaw)];
    return v > 0 ? 1 / v : 0;
  }

  /**
   * Soma uma imagem ao mapa.
   * @param v {disp, w, h, q:[x,y,z,w], tan} `tan` = tangente de meia abertura horizontal
   * @returns {ok, floor, overlap} quanto da imagem encaixou no chão e no que já se sabia
   */
  add({ disp, w, h, q, tan }) {
    const [x, y, z, k] = q;
    // Matriz da câmera para o mundo.
    const m = [1 - 2 * (y * y + z * z), 2 * (x * y - k * z), 2 * (x * z + k * y),
      2 * (x * y + k * z), 1 - 2 * (x * x + z * z), 2 * (y * z - k * x),
      2 * (x * z - k * y), 2 * (y * z + k * x), 1 - 2 * (x * x + y * y)];
    const fit = this.fit(disp, w, h, m, tan);
    if (!fit) return { ok: false };
    this.fuse(disp, w, h, m, tan, fit);
    this.views++;
    return { ok: true, ...fit };
  }

  fit(disp, w, h, m, tan) {
    const pts = [], floors = [], known = [];
    const step = Math.max(2, Math.round(w / 77));
    for (let j = step >> 1; j < h; j += step) for (let i = step >> 1; i < w; i += step) {
      const cx = ((i + 0.5) / w - 0.5) * 2 * tan, cy = -((j + 0.5) / h - 0.5) * 2 * tan * (h / w);
      const wx = m[0] * cx + m[1] * cy - m[2], wy = m[3] * cx + m[4] * cy - m[5], wz = m[6] * cx + m[7] * cy - m[8];
      const L = Math.hypot(wx, wy, wz);
      const r = row(Math.asin(wy / L)), c = col(Math.atan2(-wx, -wz));
      const old = r >= 0 && r < MAP.h ? this.inv[r * MAP.w + c] * L : 0;
      const p = { d: disp[j * w + i], f: wy < -0.03 ? -wy / EYE : 0, o: old, n: pts.length };
      pts.push(p);
      if (p.f > 0.16) floors.push([p, p.f]);
      if (old > 0) known.push([p, old]);
    }
    if (floors.length + known.length < 40) return null;
    const rand = rng(this.views * 7 + 5);
    const pick = (a) => a[Math.floor(rand() * a.length)];
    const mid = pts.map((p) => p.d).sort((a, b) => a - b)[pts.length >> 1];
    const score = (s, t, full) => {
      let floor = 0, over = 0, bad = 0, lo = 9, hi = 0;
      for (let i = 0; i < pts.length; i += full ? 1 : 2) {
        const p = pts[i], iz = s * p.d + t;
        if (p.f > 0 && iz < p.f * 0.88 - 0.012) bad += 3;
        else if (p.f > 0.16 && Math.abs(iz - p.f) < p.f * 0.06 + 0.01) { floor++; lo = Math.min(lo, p.f); hi = Math.max(hi, p.f); }
        if (iz < 0.03) bad += 0.5;
        if (iz > 1.5) bad += 0.5; // nada a menos de 65 cm da câmera
        else if (p.f > 0.16 && iz > p.f * 1.9) bad += 0.2;
        if (p.o > 0) Math.abs(iz - p.o) < p.o * 0.12 + 0.015 ? over++ : (bad += 0.12);
      }
      // Chão de verdade se estende: uma faixa fina que coincide não prova nada.
      if (hi - lo < 0.12) floor *= 0.2;
      // Para este modelo o zero é quase o infinito; fugir muito disso achata a sala.
      const off = Math.max(0, Math.abs(t) / (s * mid + 1e-6) - 0.35);
      bad += (pts.length / (full ? 1 : 2)) * Math.min(1, off) * 0.35;
      return { v: floor + over * 1.1 - bad, floor, over };
    };
    let best = null;
    for (let i = 0; i < 420; i++) {
      const src = () => (known.length && (rand() < 0.5 || !floors.length) ? pick(known) : pick(floors));
      const [a, ta] = src(), [b, tb] = src();
      if (Math.abs(a.d - b.d) < 1e-3 || Math.abs(ta - tb) < 0.02) continue;
      const s = (ta - tb) / (a.d - b.d), t = ta - s * a.d;
      if (!(s > 0) || !Number.isFinite(t)) continue;
      const r = score(s, t);
      if (!best || r.v > best.v) best = { s, t, ...r };
    }
    if (!best) return null;
    let { s, t } = best;
    for (let it = 0; it < 4; it++) {
      let n = 0, sd = 0, si = 0, dd = 0, di = 0;
      const use = (p, target) => {
        if (Math.abs(s * p.d + t - target) > target * 0.08 + 0.012) return;
        const k = 1 / (target + 0.1);
        n += k; sd += k * p.d; si += k * target; dd += k * p.d * p.d; di += k * p.d * target;
      };
      for (const [p, f] of floors) use(p, f);
      for (const [p, o] of known) use(p, o);
      const det = n * dd - sd * sd;
      if (n < 5 || Math.abs(det) < 1e-9) break;
      const s2 = (n * di - sd * si) / det;
      if (!(s2 > 0)) break;
      s = s2; t = (si - s * sd) / n;
    }
    let r = score(s, t, true);
    const b0 = score(best.s, best.t, true);
    if (b0.v > r.v) { r = b0; s = best.s; t = best.t; }
    const floor = r.floor / pts.length, overlap = known.length ? r.over / known.length : 0;
    if (r.v <= 0 || (floor < 0.04 && !(overlap > 0.45 && known.length > pts.length * 0.12))) return null;
    return { s, t, floor, overlap };
  }

  fuse(disp, w, h, m, tan, { s, t }) {
    // Para cada célula da esfera dentro da imagem, busca o pixel correspondente.
    const fx = -m[2], fy = -m[5], fz = -m[8];
    const yaw0 = Math.atan2(-fx, -fz), pitch0 = Math.asin(Math.max(-1, Math.min(1, fy)));
    const half = Math.atan(tan * Math.hypot(1, h / w));
    const r0 = Math.max(0, row(pitch0 - half)), r1 = Math.min(MAP.h - 1, row(pitch0 + half));
    const steep = Math.max(Math.abs(pitch0 - half), Math.abs(pitch0 + half));
    const span = steep > 80 * DEG ? Math.PI : Math.min(Math.PI, half / Math.cos(steep));
    const c0 = Math.floor((yaw0 - span) / MAP.step), c1 = Math.floor((yaw0 + span) / MAP.step);
    const ty = tan * (h / w);
    for (let r = r0; r <= r1; r++) {
      const p = MAP.low + (r + 0.5) * MAP.step, sp = Math.sin(p), cp = Math.cos(p);
      for (let c = c0; c < c1; c++) {
        const a = (c + 0.5) * MAP.step;
        const wx = -Math.sin(a) * cp, wz = -Math.cos(a) * cp;
        const cz = -(m[2] * wx + m[5] * sp + m[8] * wz);
        if (cz < 0.2) continue;
        const u = ((m[0] * wx + m[3] * sp + m[6] * wz) / cz / tan + 1) / 2 * w - 0.5;
        const v = (1 - (m[1] * wx + m[4] * sp + m[7] * wz) / cz / ty) / 2 * h - 0.5;
        if (u < 3 || v < 1 || u > w - 5 || v > h - 3) continue;
        const i = u | 0, j = v | 0, fu = u - i, fv = v - j, o = j * w + i;
        const d = (disp[o] * (1 - fu) + disp[o + 1] * fu) * (1 - fv) + (disp[o + w] * (1 - fu) + disp[o + w + 1] * fu) * fv;
        let inv = Math.max(0.04, s * d + t) * cz;
        const ground = -sp / EYE;
        if (sp / inv + EYE < FLOOR) inv = Math.max(inv, ground);
        const k = r * MAP.w + mod(c, MAP.w), old = this.inv[k];
        const mix = !old ? 1 : Math.abs(inv - old) > 0.25 * old ? 0.85 : 0.5;
        this.inv[k] = old + (inv - old) * mix;
      }
    }
    // Setor visto: conta só o miolo, onde a medida é boa.
    const reach = Math.atan(tan) * 0.75;
    for (let b = 0; b < BINS; b++) if (Math.abs(wrap((b + 0.5) * TAU / BINS - yaw0)) < reach) this.seen[b] = 1;
  }

  /**
   * O que o jogo precisa saber do lugar:
   *  grid   altura da mobília na planta (0 livre, -1 desconhecido, ≥1.5 parede)
   *  reach  até onde dá para ir em cada direção (m)
   *  hides  esconderijos: atrás de um móvel ou de uma quina, com espaço atrás
   *  walls  pontos de parede, de onde uma barata pode descer
   *  edges  o pé dos móveis, de onde algo pode sair rastejando
   */
  survey() {
    const { n, cell } = GRID, W = MAP.w;
    const count = new Uint16Array(n * n), top = new Float32Array(n * n), low = new Uint8Array(n * n);
    const reach = new Float32Array(BINS), hides = [], walls = [], edges = [];
    const per = W / BINS;
    const cosA = new Float32Array(W), sinA = new Float32Array(W);
    for (let c = 0; c < W; c++) { const a = (c + 0.5) * MAP.step; cosA[c] = -Math.cos(a); sinA[c] = -Math.sin(a); }
    for (let r = 0; r < MAP.h; r += 2) {
      const p = MAP.low + (r + 0.5) * MAP.step, sp = Math.sin(p), cp = Math.cos(p);
      for (let c = 0; c < W; c += 2) {
        const inv = this.inv[r * W + c];
        if (!inv) continue;
        const d = 1 / inv, y = EYE + sp * d, f = cp * d;
        if (y > 2.1 || f > n * cell * 0.5) continue;
        const gx = Math.floor((sinA[c] * f) / cell + n / 2), gz = Math.floor((cosA[c] * f) / cell + n / 2);
        if (gx < 0 || gz < 0 || gx >= n || gz >= n) continue;
        const k = gz * n + gx;
        if (y < FLOOR) low[k] = 1;
        else { count[k]++; if (y > top[k]) top[k] = y; }
      }
    }
    const grid = new Float32Array(n * n);
    for (let k = 0; k < grid.length; k++) grid[k] = count[k] >= 2 ? top[k] : low[k] ? 0 : -1;

    // Alcance: a superfície mais distante entre a canela e a cabeça, por setor.
    const colDist = new Float32Array(W);
    for (let c = 0; c < W; c++) {
      let far = 0;
      for (let p = -24; p <= 6; p += 1.5) {
        const inv = this.inv[row(p * DEG) * W + c];
        if (!inv) continue;
        const f = Math.cos(p * DEG) / inv;
        if (EYE + Math.tan(p * DEG) * f > FLOOR + 0.05) far = Math.max(far, f);
      }
      colDist[c] = far;
    }
    for (let b = 0; b < BINS; b++) {
      const v = [];
      for (let c = b * per; c < (b + 1) * per; c++) if (colDist[c]) v.push(colDist[c]);
      if (v.length > per / 3) reach[b] = v.sort((a, z) => a - z)[v.length >> 1];
    }

    for (let c = 0; c < W; c += 6) {
      const yaw = (c + 0.5) * MAP.step;
      // De baixo para cima: onde o chão acaba é o pé de alguma coisa.
      let prev = 0, foot = 0;
      for (let p = -58; p <= 14; p += 1) {
        const inv = this.inv[row(p * DEG) * W + c];
        if (!inv) { prev = 0; continue; }
        const f = Math.cos(p * DEG) / inv, y = EYE + Math.tan(p * DEG) * f;
        if (!foot && prev && y > FLOOR + 0.04 && f > 0.9) { foot = f; edges.push({ yaw, dist: f }); }
        if (prev && f > prev + 1.1) {
          const h = EYE + Math.tan((p - 1) * DEG) * prev;
          if (h > 0.4 && h < 1.25 && prev > 1.1 && prev < 5.5) hides.push({ yaw, dist: Math.min(prev + 0.75, f - 0.25), h, side: 0 });
        }
        prev = f;
      }
      const w = this.at(yaw, 5 * DEG) * Math.cos(5 * DEG);
      if (w > 1.3 && w < 6 && Math.abs(w - reach[Math.floor(c / per)]) < 0.4) walls.push({ yaw, dist: w });
      // Quinas e batentes: o fundo aparece de repente ao lado.
      const c2 = (c + 8) % W, a = colDist[c], z = colDist[c2];
      if (a > 1.1 && z > 1.1 && Math.abs(a - z) > 1.2) {
        const near = Math.min(a, z), s = a < z ? -1 : 1;
        if (near < 5) hides.push({ yaw: yaw + (a < z ? 0 : 8 * MAP.step) + s * 0.35 / near, dist: near + 0.7, h: 2, side: -s });
      }
    }
    return { grid, reach, hides, walls, edges, seen: this.seen.slice() };
  }
}

/**
 * Quanto a câmera abre, medido no próprio aparelho: a imagem anda na tela o
 * mesmo ângulo que o giroscópio girou. Compara dois quadros pequenos em cinza e
 * devolve a tangente de meia abertura que melhor alinha os dois, ou null.
 * `rel` leva um raio do quadro B para a câmera do quadro A (matriz 3×3).
 */
export function matchLens(a, b, w, h, rel) {
  let best = null, second = 0;
  const all = [];
  for (let deg = 48; deg <= 82; deg += 1) {
    const tan = Math.tan((deg / 2) * DEG), ty = (tan * h) / w;
    let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (let j = 2; j < h - 2; j += 1) for (let i = 2; i < w - 2; i += 2) {
      const cx = ((i + 0.5) / w - 0.5) * 2 * tan, cy = -((j + 0.5) / h - 0.5) * 2 * ty;
      const x = rel[0] * cx + rel[1] * cy - rel[2], y = rel[3] * cx + rel[4] * cy - rel[5], z = rel[6] * cx + rel[7] * cy - rel[8];
      if (z > -0.2) continue;
      const u = ((x / -z / tan + 1) / 2) * w - 0.5, v = ((1 - y / -z / ty) / 2) * h - 0.5;
      if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) continue;
      const iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv, o = iv * w + iu;
      const p = (a[o] * (1 - fu) + a[o + 1] * fu) * (1 - fv) + (a[o + w] * (1 - fu) + a[o + w + 1] * fu) * fv, q = b[j * w + i];
      n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q;
    }
    if (n < w * h * 0.12) continue;
    const va = aa / n - (sa / n) ** 2, vb = bb / n - (sb / n) ** 2;
    if (va < 40 || vb < 40) continue; // parede lisa não ensina nada
    all.push([deg, (ab / n - (sa / n) * (sb / n)) / Math.sqrt(va * vb)]);
  }
  for (const [deg, c] of all) if (!best || c > best[1]) best = [deg, c];
  if (!best) return null;
  for (const [deg, c] of all) if (Math.abs(deg - best[0]) >= 6) second = Math.max(second, c);
  // Pico claro e longe das pontas, senão é ruído.
  if (best[1] < 0.8 || best[1] - second < 0.02 || best[0] <= 49 || best[0] >= 81) return null;
  return Math.tan((best[0] / 2) * DEG);
}
