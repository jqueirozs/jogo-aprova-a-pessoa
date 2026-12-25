/**
 * O modo sozinho: hordas de monstros dentro do cômodo de verdade.
 *
 * Aqui só há regra: ondas, caminhos, ataques e recompensas, em metros e
 * segundos, com o jogador parado na origem. Quem mede o cômodo é `room.js`
 * (`survey()`); quem desenha é `monsters.js`. A vida e as armas do jogador
 * continuam sendo as de `logic.js`.
 */
const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/**
 * hp, speed (m/s), dmg por ataque, range (m) em que ataca, wind: duração do
 * ataque, cost: quanto pesa na onda, from: a partir de que onda aparece.
 */
export const FOES = {
  walker: { name: "Andarilho", hp: 90, speed: 0.42, dmg: 10, range: 1.0, wind: 1.35, cost: 2, from: 1, score: 100 },
  roach: { name: "Barata gigante", hp: 34, speed: 1.05, dmg: 5, range: 1.8, wind: 0.7, cost: 1, from: 2, score: 60, bug: true },
  runner: { name: "Corredor", hp: 60, speed: 1.1, dmg: 8, range: 1.0, wind: 0.95, cost: 3, from: 3, score: 150 },
  crawler: { name: "Rastejante", hp: 65, speed: 0.55, dmg: 9, range: 0.95, wind: 1.15, cost: 2, from: 4, score: 130 },
  spitter: { name: "Cuspidor", hp: 80, speed: 0.4, dmg: 10, range: 4.2, wind: 1.5, cost: 4, from: 6, score: 200 },
  brute: { name: "Brutamontes", hp: 340, speed: 0.36, dmg: 18, range: 1.25, wind: 1.6, cost: 14, from: 5, score: 900, boss: true },
  queen: { name: "Barata-mãe", hp: 330, speed: 0.6, dmg: 14, range: 1.7, wind: 1.2, cost: 14, from: 10, score: 1200, boss: true, bug: true },
};
export const REST = 3.5; // respiro antes de cada horda (s)

/** Quem vem em cada horda. A cada 5, um chefe: brutamontes e barata-mãe se revezam. */
export function compose(wave, rnd) {
  if (wave === 1) return ["walker", "walker", "walker", "walker", "walker"];
  if (wave === 2) return ["roach", "roach", "walker", "roach", "roach", "walker", "roach", "walker"];
  const out = [];
  let budget = 7 + wave * 2.6;
  if (wave % 5 === 0) {
    const boss = wave % 10 === 0 ? "queen" : "brute";
    for (let i = 0; i < 1 + Math.floor(wave / 15); i++) { out.push(boss); budget -= FOES[boss].cost * 0.8; }
  }
  const kinds = Object.keys(FOES).filter((k) => !FOES[k].boss && FOES[k].from <= wave);
  // O tipo que estreia nesta horda aparece com certeza.
  const fresh = kinds.filter((k) => FOES[k].from === wave);
  for (const k of fresh) for (let i = 0; i < 3; i++) { out.push(k); budget -= FOES[k].cost; }
  while (budget > 0) {
    const k = kinds[Math.floor(rnd() * kinds.length)];
    // Baratas andam em bando.
    const n = k === "roach" ? 3 : 1;
    for (let i = 0; i < n; i++) out.push(k);
    budget -= FOES[k].cost * n;
  }
  // Embaralha, com o chefe no meio da horda.
  const boss = out.filter((k) => FOES[k].boss), rest = out.filter((k) => !FOES[k].boss);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  rest.splice(rest.length >> 1, 0, ...boss);
  return rest;
}
export const crowd = (wave) => Math.min(8, 2 + Math.floor(wave * 0.5));
/** Quantos atacam ao mesmo tempo: o resto cerca e espera a vez. */
export const turns = (wave) => Math.min(3, 1 + Math.floor(wave / 5));
export const tough = (wave) => 1 + Math.max(0, wave - 3) * 0.055;

/** Melhorias entre hordas: três sorteadas, uma escolhida. */
export const PERKS = {
  dano: { name: "Balas pesadas", desc: "+20% de dano", max: 5 },
  rapido: { name: "Mãos rápidas", desc: "Recarrega 25% mais rápido", max: 3 },
  cabeca: { name: "Olho clínico", desc: "+35% de dano na cabeça", max: 3 },
  vampiro: { name: "Sangue frio", desc: "Cada eliminação devolve 3 de vida", max: 3 },
  couro: { name: "Couro grosso", desc: "Leva 15% menos dano", max: 3 },
  inseticida: { name: "Inseticida", desc: "+60% de dano em baratas", max: 2 },
  choque: { name: "Impacto", desc: "Os tiros atrasam mais quem levam", max: 2 },
  sorte: { name: "Faro de sucata", desc: "Mais itens caem no chão", max: 2 },
  kit: { name: "Primeiros socorros", desc: "Vida cheia e mais um kit", max: 99 },
  municao: { name: "Caixa de munição", desc: "+2 pentes em cada arma", max: 99 },
  colete: { name: "Colete novo", desc: "Armadura completa", max: 99 },
};
export function offer(perks, rnd, hp) {
  const pool = Object.keys(PERKS).filter((k) => (perks[k] ?? 0) < PERKS[k].max && !(k === "kit" && hp >= 100));
  const out = [];
  while (out.length < 3) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return out;
}

/* ---------- o cômodo como terreno ---------- */

const WALL = 1.5;
export class Nav {
  /** @param s resultado de RoomMap.survey(), ou null se não deu para medir. */
  constructor(s, { n, cell } = { n: 72, cell: 0.14 }) {
    this.n = n; this.cell = cell; this.s = s;
    this.grid = s?.grid ?? new Float32Array(n * n);
    this.build();
  }
  index(x, z) {
    const i = Math.floor(x / this.cell + this.n / 2), j = Math.floor(z / this.cell + this.n / 2);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i;
  }
  /** Custo de chegar ao jogador a partir de cada casa: contorna móveis altos, sobe nos baixos. */
  build() {
    const { n, grid, cell } = this, N = n * n;
    const dist = (this.dist = new Float32Array(N).fill(Infinity)), done = new Uint8Array(N);
    const cost = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      const h = grid[k], x = (k % n) - n / 2 + 0.5, z = Math.floor(k / n) - n / 2 + 0.5;
      const near = Math.hypot(x, z) * cell < 0.9;
      cost[k] = near ? 1 : h >= WALL ? Infinity : h < 0 ? 1.8 : h === 0 ? 1 : 1.6 + h * 5;
    }
    // Fila de prioridade em baldes: os custos são pequenos e a grade também.
    const buckets = [[(n >> 1) * n + (n >> 1)]];
    dist[buckets[0][0]] = 0;
    for (let b = 0; b < buckets.length; b++) {
      const q = buckets[b];
      if (!q) continue;
      for (let a = 0; a < q.length; a++) {
        const k = q[a];
        if (done[k]) continue;
        done[k] = 1;
        const x = k % n, z = (k / n) | 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dz) || x + dx < 0 || z + dz < 0 || x + dx >= n || z + dz >= n) continue;
          const m = k + dz * n + dx;
          if (done[m] || cost[m] === Infinity) continue;
          const d = dist[k] + cost[m] * (dx && dz ? 1.414 : 1);
          if (d < dist[m]) { dist[m] = d; (buckets[Math.max(b, Math.floor(d))] ??= []).push(m); }
        }
      }
    }
  }
  /** Para onde andar a partir de (x, z), como vetor unitário. */
  toward(x, z) {
    const { n, cell, dist } = this, d0 = Math.hypot(x, z) || 1, k = this.index(x, z);
    if (k < 0 || d0 < 1.1) return [-x / d0, -z / d0];
    const i = k % n, j = (k / n) | 0;
    let best = null, low = Infinity;
    // Olha duas casas adiante: o caminho sai liso, sem dentes de serra.
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== 2 || i + dx < 0 || j + dz < 0 || i + dx >= n || j + dz >= n) continue;
      const m = k + dz * n + dx, mid = k + Math.trunc(dz / 2) * n + Math.trunc(dx / 2);
      if (this.grid[mid] >= WALL) continue;
      const px = (i + dx - n / 2 + 0.5) * cell, pz = (j + dz - n / 2 + 0.5) * cell;
      const v = dist[m] + (Math.hypot(px - x, pz - z) / cell) * 1.02 + Math.hypot(px, pz) * 0.05;
      if (v < low) { low = v; best = [px - x, pz - z]; }
    }
    if (!best) return [-x / d0, -z / d0];
    const L = Math.hypot(...best) || 1;
    return [best[0] / L, best[1] / L];
  }
  /** Altura do que há embaixo (0 no chão), suavizada. */
  height(x, z) {
    if (!this.s || Math.hypot(x, z) < 0.9) return 0;
    const { n, cell, grid } = this, fx = x / cell + n / 2 - 0.5, fz = z / cell + n / 2 - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 1 || j < 1 || i >= n - 2 || j >= n - 2) return 0;
    const h = (a, b) => { const v = grid[(j + b) * n + i + a]; return v < 0 || v >= 1.2 ? 0 : v; };
    const u = fx - i, v = fz - j;
    return (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v;
  }
  seen(yaw) {
    if (!this.s) return true;
    const B = this.s.seen.length;
    return !!this.s.seen[Math.floor((((yaw / TAU) % 1) + 1) % 1 * B) % B];
  }
  reach(yaw) {
    if (!this.s) return 6;
    const B = this.s.reach.length;
    return this.s.reach[Math.floor((((yaw / TAU) % 1) + 1) % 1 * B) % B] || 0;
  }

  /**
   * De onde um monstro aparece. `heading` é para onde o jogador olha e `avoid`
   * a direção do anterior, para não saírem todos do mesmo lugar.
   *   rise   brota do chão · behind atrás de um móvel · side de trás de uma quina
   *   under  debaixo de um móvel (barata) · wall descendo a parede (barata)
   */
  spawn(kind, rnd, heading, avoid, wave) {
    const s = this.s, bug = FOES[kind].bug, big = FOES[kind].boss, out = [];
    const front = wave <= 2 ? 1.1 : wave <= 4 ? 2 : Math.PI;
    const ok = (yaw) => this.seen(yaw) && Math.abs(wrap(yaw - heading)) < front && (avoid == null || Math.abs(wrap(yaw - avoid)) > 0.35);
    const at = (yaw, d, how, more) => ({ x: -Math.sin(yaw) * d, z: -Math.cos(yaw) * d, yaw, how, ...more });
    if (s && !big) {
      const any = (a) => (a.length ? a[Math.floor(rnd() * a.length)] : null);
      if (bug) {
        const w = s.walls.filter((h) => ok(h.yaw)), e = s.edges.filter((h) => ok(h.yaw) && h.dist > 1.4 && h.dist < 5);
        const a = any(w), b = any(e);
        if (a) out.push(at(a.yaw, a.dist, "wall", { h: 1.5 + rnd() * 0.6 }));
        if (b) out.push(at(b.yaw, b.dist + 0.25, "under"), at(b.yaw, b.dist + 0.25, "under"));
      } else {
        const side = any(s.hides.filter((h) => h.side && ok(h.yaw))), back = any(s.hides.filter((h) => !h.side && ok(h.yaw)));
        if (side && kind !== "crawler") out.push(at(side.yaw, side.dist, "side"), at(side.yaw, side.dist, "side"));
        if (back) out.push(at(back.yaw, back.dist, kind === "crawler" ? "side" : "behind"), at(back.yaw, back.dist, kind === "crawler" ? "side" : "behind"));
      }
    }
    // No chão livre, sempre há uma saída.
    for (let i = 0; i < 60 && out.length < 3; i++) {
      const yaw = heading + (rnd() - 0.5) * 2 * Math.min(front, Math.PI), top = this.reach(yaw);
      if (!ok(yaw)) continue;
      const d = 2 + rnd() * Math.max(0, Math.min(5, top - 0.5) - 2);
      const p = at(yaw, d, "rise"), h = s ? this.grid[this.index(p.x, p.z)] : 0;
      if (top > 2.2 && h === 0) out.push(p);
    }
    if (!out.length) {
      // Cômodo apertado ou direção nunca vista: na frente, no limite do que cabe.
      const yaw = heading + (rnd() - 0.5) * 0.7;
      out.push(at(yaw, clamp(this.reach(yaw) - 0.4, 1.5, 3.2), "rise"));
    }
    return out[Math.floor(rnd() * out.length)];
  }
}

/* ---------- a horda ---------- */

const RISE = { rise: 2.2, behind: 1.5, side: 0, under: 0, wall: 0 };
const DEAD = 3.2; // quanto o corpo fica em cena (s)

export class Horde {
  constructor(seed = 1) {
    let s = seed >>> 0;
    this.rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    this.nav = new Nav(null);
    Object.assign(this, { wave: 0, phase: "idle", timer: 0, queue: [], foes: [], globs: [], ids: 0, perks: {}, offer: null, last: null, t: 0,
      score: 0, kills: 0, heads: 0, bugs: 0, combo: 0, comboT: 0, best: 0, ev: [] });
  }
  setRoom(survey) { this.nav = new Nav(survey); }
  emit(t, e = {}) { this.ev.push({ t, ...e }); }
  drain() { const e = this.ev; this.ev = []; return e; }
  get left() { return this.queue.length + this.foes.filter((f) => f.act !== "dead").length; }

  next() {
    this.wave++;
    this.queue = compose(this.wave, this.rnd);
    this.total = this.queue.length;
    this.phase = "rest";
    this.timer = REST;
    this.offer = null;
    this.emit("wave", { wave: this.wave, boss: this.wave % 5 === 0, fresh: Object.keys(FOES).filter((k) => FOES[k].from === this.wave) });
  }
  choose(k) {
    if (this.phase !== "choose" || !this.offer.includes(k)) return false;
    this.perks[k] = (this.perks[k] ?? 0) + 1;
    this.next();
    return true;
  }
  add(kind, p) {
    const F = FOES[kind], f = {
      id: ++this.ids, kind, x: p.x, z: p.z, y: 0, yaw: Math.atan2(-p.x, -p.z), speed: 0, seed: this.rnd(),
      hp: Math.round(F.hp * tough(this.wave)), act: "walk", k: 0, cool: 0.4 + this.rnd() * 0.8, slow: 0, wig: this.rnd() * 9, how: p.how,
      dist: Math.hypot(p.x, p.z),
    };
    f.max = f.hp;
    if (RISE[p.how]) Object.assign(f, { act: "rise", len: F.bug ? 0.9 : RISE[p.how], y0: 0 });
    if (p.how === "wall") Object.assign(f, { act: "wall", y: p.h, len: p.h / 0.9, h0: p.h });
    this.foes.push(f);
    this.emit("spawn", { id: f.id, kind, how: p.how });
    return f;
  }

  /** @param heading para onde o jogador olha; alive: se ainda dá para mordê-lo */
  step(dt, heading, alive = true) {
    this.t += dt;
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo = 0;
    if (this.phase === "rest" && (this.timer -= dt) <= 0) { this.phase = "fight"; this.timer = 0; this.emit("fight"); }
    if (this.phase === "fight") {
      const live = this.foes.filter((f) => f.act !== "dead").length;
      this.timer -= dt;
      if (this.queue.length && live < crowd(this.wave) && this.timer <= 0) {
        const kind = this.queue.shift();
        const p = this.nav.spawn(kind, this.rnd, heading, this.last, this.wave);
        // As baratas do bando saem do mesmo canto.
        this.last = this.queue[0] === "roach" && kind === "roach" ? null : p.yaw;
        this.add(kind, p);
        this.timer = kind === "roach" ? 0.8 : Math.max(1, 3.2 - this.wave * 0.14) * (0.7 + this.rnd() * 0.6);
      }
      if (!this.queue.length && !live) {
        this.phase = "clear";
        this.timer = 1.6;
        this.score += 250 * this.wave;
        this.emit("clear", { wave: this.wave, bonus: 250 * this.wave });
      }
    } else if (this.phase === "clear" && (this.timer -= dt) <= 0) {
      this.phase = "choose";
      this.offer = offer(this.perks, this.rnd, this.hp ?? 50);
      this.emit("choose", { offer: this.offer });
    }
    for (const f of this.foes) this.move(f, dt, alive);
    this.foes = this.foes.filter((f) => !(f.act === "dead" && f.k >= 1));
    this.fly(dt, alive);
  }

  move(f, dt, alive) {
    const F = FOES[f.kind], d = Math.hypot(f.x, f.z) || 1e-3;
    f.dist = d;
    f.slow = Math.max(0, f.slow - dt);
    if (f.len) f.k = Math.min(1, f.k + dt / f.len);
    if (f.act === "dead") { f.speed = 0; return; }
    if (f.act === "rise") { f.speed = 0; if (f.k >= 1) this.go(f, "walk"); return; }
    if (f.act === "wall") {
      f.y = f.h0 * (1 - f.k);
      f.speed = 0.9;
      f.pitch = f.k < 0.94 ? Math.PI / 2 : (Math.PI / 2) * (1 - (f.k - 0.94) / 0.06);
      if (f.k >= 1) { f.pitch = 0; this.go(f, "walk"); }
      return;
    }
    if (f.act === "leap") return this.leap(f, F, alive);
    if (f.act === "bite" || f.act === "spit") {
      f.speed = 0;
      f.yaw += wrap(Math.atan2(-f.x, -f.z) - f.yaw) * Math.min(1, dt * 6);
      const at = f.act === "bite" ? 0.52 : 0.66;
      if (!f.done && f.k >= at) {
        f.done = true;
        if (f.act === "spit") this.spit(f, F);
        else if (alive && d < F.range + 0.45) this.emit("bite", { id: f.id, kind: f.kind, dmg: this.power(F.dmg), yaw: Math.atan2(-f.x, -f.z) });
      }
      if (f.k >= 1) { this.go(f, "walk"); f.cool = f.kind === "spitter" ? 3 + this.rnd() * 2 : 1 + this.rnd() * 0.9; }
      return;
    }

    // ── andando ──
    f.cool -= dt;
    let [dx, dz] = this.nav.toward(f.x, f.z);
    if (F.bug && d > 1.2) {
      // Barata nunca corre reto.
      const w = Math.sin(this.t * 5.5 + f.wig) * 0.75 + Math.sin(this.t * 2.1 + f.wig * 3) * 0.45, c = Math.cos(w), s = Math.sin(w);
      [dx, dz] = [dx * c - dz * s, dx * s + dz * c];
    }
    // Ninguém atravessa ninguém.
    for (const o of this.foes) {
      if (o === f || o.act === "dead") continue;
      const ox = f.x - o.x, oz = f.z - o.z, q = Math.hypot(ox, oz) || 0.01, r = F.bug || FOES[o.kind].bug ? 0.42 : 0.62;
      if (q < r) { dx += (ox / q) * (r - q) * 3.2; dz += (oz / q) * (r - q) * 3.2; }
    }
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    const hold = f.kind === "spitter" ? 3 : F.range * 0.86;
    let v = F.speed * (0.85 + f.seed * 0.3) * (1 + Math.min(0.35, this.wave * 0.015));
    if (f.slow > 0) v *= 0.3;
    if (F.bug) v *= Math.sin(this.t * 1.7 + f.wig) > -0.75 ? 1 : 0.08; // para e escuta
    if (d < hold) v = d < hold * 0.75 ? 0.12 : 0;
    const back = d < hold * 0.75 ? -1 : 1;
    const h1 = this.nav.height(f.x + dx * 0.22, f.z + dz * 0.22), climb = h1 - f.y;
    if (Math.abs(climb) > 0.12) v *= F.bug ? 0.75 : 0.42;
    const nx = f.x + (back > 0 ? dx : f.x / d) * v * dt, nz = f.z + (back > 0 ? dz : f.z / d) * v * dt;
    f.x = nx; f.z = nz;
    f.speed += (v - f.speed) * Math.min(1, dt * 8);
    f.y += clamp(this.nav.height(f.x, f.z) - f.y, -dt * 1.9, dt * (F.bug ? 1.7 : 0.95));
    f.up = (f.up ?? 0) + (clamp(climb * 2.4, -1, 1) - (f.up ?? 0)) * Math.min(1, dt * 7);
    if (F.bug) f.pitch = -(f.up ?? 0) * 0.8;
    const want = d < F.range * 1.6 && !F.bug ? Math.atan2(-f.x, -f.z) : Math.atan2(dx, dz);
    f.yaw += wrap(want - f.yaw) * Math.min(1, dt * (F.bug ? 9 : 4));
    if (f.cool <= 0 && alive && this.foes.filter((o) => o.act === "bite" || o.act === "leap" || o.act === "spit").length < turns(this.wave)) {
      if (f.kind === "spitter" && d < F.range && d > 1.2) this.go(f, "spit", F.wind);
      else if (f.kind === "roach" && d < F.range) { this.go(f, "leap", F.wind); f.from = [f.x, f.y, f.z]; }
      else if (f.kind !== "roach" && d < (f.kind === "spitter" ? 1.2 : F.range)) {
        this.go(f, "bite", F.wind);
        if (f.kind === "queen" && this.foes.length < 9) for (let i = 0; i < 2; i++) this.brood(f);
      }
    }
  }
  go(f, act, len = 0) { f.act = act; f.k = 0; f.len = len; f.done = false; }
  power(d) { return Math.max(1, Math.round(d * (0.62 + this.wave * 0.035) * (1 - 0.15 * (this.perks.couro ?? 0)))); }

  /** O salto da barata: sobe até o rosto, bate e cai de volta. */
  leap(f, F, alive) {
    const [x0, y0, z0] = f.from, k = f.k, L = Math.hypot(x0, z0) || 1;
    const u = k < 0.6 ? k / 0.6 : 1 - ((k - 0.6) / 0.4) * 0.75, near = 0.42 / L;
    const s = 1 - u * (1 - near);
    f.x = x0 * s; f.z = z0 * s;
    f.y = k < 0.6 ? y0 + (1.18 - y0) * Math.sin((u * Math.PI) / 2) : 1.18 * (1 - ((k - 0.6) / 0.4) ** 2);
    f.lift = clamp(f.y / 1.2, 0, 1);
    f.pitch = k < 0.6 ? -0.7 * (1 - u * 0.4) : 0.5;
    f.speed = 1;
    f.yaw = Math.atan2(-f.x, -f.z);
    if (!f.done && k >= 0.58) { f.done = true; if (alive) this.emit("bite", { id: f.id, kind: f.kind, dmg: this.power(F.dmg), yaw: f.yaw }); }
    if (k >= 1) { f.pitch = 0; f.y = 0; this.go(f, "walk"); f.cool = 2 + this.rnd() * 1.6; }
  }
  brood(q) {
    const a = this.rnd() * TAU, f = this.add("roach", { x: q.x + Math.cos(a) * 0.5, z: q.z + Math.sin(a) * 0.5, how: "under" });
    f.y = q.y; f.cool = 1.2;
    this.total++;
  }
  spit(f) {
    const T = 0.95, x = f.x * 0.86, y = f.y + 1.45, z = f.z * 0.86;
    this.globs.push({ id: ++this.ids, x, y, z, vx: -x / T, vy: (1.3 - y) / T + 2.4 * T, vz: -z / T, t: 0, T, dmg: FOES.spitter.dmg });
    this.emit("spit", { id: f.id });
  }
  fly(dt, alive) {
    for (const g of this.globs) {
      g.t += dt; g.vy -= 4.8 * dt;
      g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt;
      if (g.t >= g.T * 0.9 && !g.gone) { g.gone = true; if (alive) this.emit("bite", { kind: "glob", dmg: this.power(g.dmg), yaw: Math.atan2(g.vx, g.vz) }); }
    }
    this.globs = this.globs.filter((g) => !g.gone);
  }
  pop(id) {
    const g = this.globs.find((o) => o.id === id);
    if (!g) return false;
    g.gone = true;
    this.score += 40;
    return true;
  }

  /** Dano de um tiro já com as melhorias. Devolve {dmg, kill, head} ou null. */
  hurt(id, dmg, zone) {
    const f = this.foes.find((o) => o.id === id);
    if (!f || f.act === "dead") return null;
    const F = FOES[f.kind], p = this.perks, head = zone === "head";
    let d = dmg * (1 + 0.2 * (p.dano ?? 0)) * (head ? 1 + 0.35 * (p.cabeca ?? 0) : 1) * (F.bug ? 1 + 0.6 * (p.inseticida ?? 0) : 1);
    d = Math.max(1, Math.round(d));
    f.hp -= d;
    const weight = F.boss ? 0.25 : 1;
    f.slow = Math.max(f.slow, Math.min(0.7, d / 90) * weight * (1 + 0.8 * (p.choque ?? 0)));
    // O tiro empurra: uma rajada segura o andarilho no lugar.
    const q = Math.hypot(f.x, f.z) || 1, push = Math.min(0.16, d * 0.0022) * weight;
    if ((f.act === "walk" || f.act === "bite") && q < 5) {
      const nx = f.x * (1 + push / q), nz = f.z * (1 + push / q), k = this.nav.index(nx, nz);
      if (k >= 0 && this.nav.grid[k] < WALL) { f.x = nx; f.z = nz; }
    }
    // Um tiro forte interrompe o bote.
    if (!F.boss && d >= 40 && (f.act === "bite" || f.act === "spit") && f.k < 0.45) { this.go(f, "walk"); f.cool = 0.9; }
    if (f.hp > 0) return { dmg: d, kill: false, head, foe: f };
    if (f.act === "wall" || f.act === "leap") f.y = 0;
    this.go(f, "dead", DEAD);
    f.pitch = 0;
    f.hp = 0;
    this.kills++;
    if (head) this.heads++;
    if (F.bug) this.bugs++;
    this.combo++; this.comboT = 3.2; this.best = Math.max(this.best, this.combo);
    const gain = Math.round(F.score * (head ? 1.5 : 1) * (1 + Math.min(9, this.combo - 1) * 0.1));
    this.score += gain;
    if (f.kind === "queen") for (let i = 0; i < 4; i++) this.brood(f);
    const drop = this.loot(f, F);
    this.emit("kill", { id, kind: f.kind, head, gain, combo: this.combo, x: f.x, z: f.z, drop });
    return { dmg: d, kill: true, head, foe: f };
  }
  loot(f, F) {
    const luck = 0.2 + 0.08 * (this.perks.sorte ?? 0);
    if (!F.boss && this.rnd() > (F.bug ? luck * 0.5 : luck)) return null;
    const r = this.rnd();
    if (F.boss) return "gun";
    return r < 0.52 ? "mag" : r < 0.74 ? "kit" : r < 0.88 ? "vest" : "gun";
  }
}
