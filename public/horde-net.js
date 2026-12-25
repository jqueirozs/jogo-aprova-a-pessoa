/**
 * O modo sozinho, com a mesma cara de conexão que o duelo tem: as armas, a
 * recarga e o kit são as regras de `logic.js`; os monstros, as de `horde.js`.
 */
import * as logic from "./logic.js";
import { Horde } from "./horde.js";

const { WEAPONS, RULES } = logic;
const ENDLESS = 99; // a pistola nunca fica sem pente

export class HordeNet {
  /** @param on {state, link, error, horde(evento)} */
  constructor(name, load, on) {
    Object.assign(this, { on, local: true, solo: true, name, room: null, evn: 0 });
    this.load = load;
    this.fresh();
    this.loop = setInterval(() => this.tick(), 60);
    setTimeout(() => this.push(), 0);
  }
  /** Volta ao começo, sem perder o mapa do cômodo. */
  fresh() {
    const now = Date.now();
    let s = logic.create((Math.random() * 2 ** 32) >>> 0);
    s = logic.join(s, "me", this.name, now);
    s = logic.join(s, "bot", "Horda", now);
    s.players.me.load = this.load;
    s.opts = { goal: 1e9, time: 1e6, hide: 0, bet: "" };
    for (const id of s.order) s = logic.applyAction(s, id, { k: "ready" }, now);
    s = logic.tick(s, now + 1);
    // A numeração dos acontecimentos segue entre uma partida e outra.
    s.evn = this.evn = Math.max(this.evn, s.evn) + 1;
    s.ev = [];
    this.s = s;
    this.tidy();
    this.h = new Horde((Math.random() * 2 ** 32) >>> 0);
    this.h.phase = "scan";
    if (this.room) this.h.setRoom(this.room);
    this.drops = [];
  }
  get me() { return this.s.players.me; }
  setRoom(survey) { this.room = survey; this.h.setRoom(survey); }
  begin() { this.h.next(); this.flush(); this.push(); }

  view() {
    const v = logic.viewFor(this.s, "me"), h = this.h;
    v.me.reloadMs = this.reloadMs();
    v.horde = {
      wave: h.wave, phase: h.phase, score: h.score, left: h.left, offer: h.offer, perks: h.perks,
      kills: h.kills, heads: h.heads, bugs: h.bugs, best: h.best,
    };
    return v;
  }
  push() { this.evn = this.s.evn; this.on.link(true); this.on.state(this.view(), Date.now()); }
  reloadMs() { return WEAPONS[this.me.gun].reloadMs * 0.75 ** (this.h.perks.rapido ?? 0); }
  /** Aqui não há itens por sorteio, e a pistola tem munição sem fim. */
  tidy() {
    const p = this.me;
    p.nextPick = 0;
    if (p.guns.pistol) p.guns.pistol.mags = ENDLESS;
    this.s.players.bot.nextPick = 0;
  }

  send(a) {
    this.tick();
    const now = Date.now(), v = logic.validateAction(this.s, "me", a, now);
    if (!v.ok) { this.on.error(a.k, v.error); return false; }
    this.s = logic.applyAction(this.s, "me", a, now);
    if (a.k === "reload") this.me.reload = now + this.reloadMs();
    if (a.k === "load") {
      this.load = a.gun;
      // Enquanto o cômodo é medido ainda dá para mudar de ideia.
      if (this.h.phase === "scan") {
        this.me.guns = Object.fromEntries([...new Set([a.gun, "pistol"])].map((k) => [k, { ammo: WEAPONS[k].mag, mags: WEAPONS[k].mags }]));
        this.me.gun = a.gun;
      }
    }
    this.tidy();
    this.push();
    return true;
  }
  tick() {
    const s = logic.tick(this.s, Date.now());
    if (s === this.s) return;
    this.s = s;
    this.tidy();
    this.push();
  }

  /** Um quadro. Os monstros andam aqui, e não no relógio de 60 ms, para sair liso. */
  frame(dt, heading) {
    const s = this.s;
    if (s.phase !== "playing" || s.paused || this.h.phase === "scan") return;
    this.h.hp = this.me.hp;
    const left = this.h.left, score = this.h.score;
    this.h.step(dt, heading, !this.me.dead);
    const news = this.flush();
    if (!this.me.pick && this.drops.length) { this.drop(this.drops.shift()); this.push(); }
    else if (news || left !== this.h.left || score !== this.h.score) this.push();
  }
  /** O que a horda fez vira efeito no jogador e aviso para a tela. */
  flush() {
    const ev = this.h.drain();
    for (const e of ev) {
      if (e.t === "bite") this.hurt(e);
      if (e.t === "wave" && e.wave > 1) { this.supply(1); this.me.hp = Math.min(RULES.hp, this.me.hp + 25); }
      if (e.t === "kill") {
        const p = this.me, back = 3 * (this.h.perks.vampiro ?? 0);
        if (back) p.hp = Math.min(RULES.hp, p.hp + back);
        p.kills++;
        if (e.drop) this.drops.push(e);
      }
      this.on.horde(e);
    }
    return ev.length > 0;
  }
  supply(n) { const g = this.me.guns; for (const k in g) g[k].mags = Math.min(WEAPONS[k].maxMags, g[k].mags + n); this.tidy(); }
  drop({ drop: type, x, z }) {
    const others = logic.MAINS.filter((k) => !this.me.guns[k]);
    const gun = type === "gun" ? others[Math.floor(Math.random() * others.length)] : null;
    this.me.pick = { id: ++this.s.evn, type, ...(gun && { gun }), at: [x, z], until: Date.now() + 14000 };
    this.s.ev = [{ n: ++this.s.evn, t: "pick", by: "me", type, ...(gun && { gun }) }];
  }
  hurt(e) {
    const p = this.me;
    if (this.s.phase !== "playing" || p.hp <= 0) return;
    const soak = Math.min(p.armor, e.dmg);
    p.armor -= soak;
    p.hp = Math.max(0, p.hp - (e.dmg - soak));
    p.heal = 0;
    e.kill = p.hp === 0;
    if (e.kill) {
      Object.assign(this.s, { phase: "over", winner: null, draw: true });
      Object.assign(p, { reload: 0, pick: null });
      this.h.phase = "over";
    }
  }

  /**
   * O que um tiro pegou: [{id, zone, far, part}], com `part` a fração da carga
   * que chegou lá (os bagos da escopeta se espalham). Devolve o dano de cada um.
   */
  strike(n, list) {
    const p = this.me, shot = p.pend[n];
    if (!shot) return [];
    delete p.pend[n];
    if (!list.length) return [];
    p.hits++;
    const out = [];
    for (const { id, zone, far, part = 1 } of list) {
      let d = WEAPONS[shot.gun].dmg[zone];
      if (Array.isArray(d)) d = d[far];
      const r = this.h.hurt(id, d * part, zone);
      if (!r) continue;
      p.dmg += r.dmg;
      out.push(r);
    }
    if (out.some((r) => r.head)) p.heads++;
    this.flush();
    this.push();
    return out;
  }
  popGlob(id) { this.h.pop(id); this.push(); }
  choose(k) {
    if (!this.h.choose(k)) return false;
    const p = this.me;
    if (k === "kit") { p.hp = RULES.hp; p.kits = Math.min(RULES.maxKits, p.kits + 1); }
    if (k === "municao") this.supply(2);
    if (k === "colete") p.armor = 50;
    this.flush();
    this.push();
    return true;
  }
  close() { clearInterval(this.loop); }
}
