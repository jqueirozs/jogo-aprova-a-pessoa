/** De onde vem a verdade: o servidor (duelo) ou este aparelho (treino). */
import * as logic from "./logic.js";

const PING = "__ping";

export class OnlineNet {
  /** @param on {state(view, now), link(ok), full(), error(k)} */
  constructor(room, id, name, on) {
    Object.assign(this, { room, id, name, on, retry: 0, dead: false });
    this.open();
    this.ping = setInterval(() => this.beat(), 4000);
    this.wake = () => { if (!document.hidden) this.beat(true); };
    document.addEventListener("visibilitychange", this.wake);
    window.addEventListener("online", this.wake);
  }
  open() {
    if (this.dead) return;
    clearTimeout(this.timer);
    const ws = (this.ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/${this.room}`));
    this.heard = performance.now();
    ws.onopen = () => {
      this.retry = 0;
      ws.send(JSON.stringify({ type: "join", id: this.id, name: this.name }));
    };
    ws.onmessage = ({ data }) => {
      if (ws !== this.ws) return;
      this.heard = performance.now();
      if (data === "__pong") return;
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (m.type === "state") { this.on.link(true); this.on.state(m.view, m.now); }
      else if (m.type === "full") { this.close(); this.on.full(); }
      else if (m.type === "error") this.on.error(m.k, m.error);
    };
    ws.onclose = () => {
      if (ws !== this.ws || this.dead) return;
      this.on.link(false);
      this.timer = setTimeout(() => this.open(), Math.min(4000, 300 * 2 ** this.retry++));
    };
  }
  /** Celular que dormiu volta com um socket morto que ainda se diz aberto. */
  beat(woke) {
    const quiet = performance.now() - this.heard;
    if (this.ws.readyState === 1) {
      if (quiet > 9500) { const w = this.ws; this.ws = {}; w.close(); this.on.link(false); this.open(); }
      else this.ws.send(PING);
    } else if (woke && this.ws.readyState === 3) this.open();
  }
  send(action) {
    if (this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify({ type: "action", action }));
    return true;
  }
  close() {
    this.dead = true;
    clearInterval(this.ping);
    clearTimeout(this.timer);
    document.removeEventListener("visibilitychange", this.wake);
    window.removeEventListener("online", this.wake);
    this.ws.close?.();
  }
}

/** Treino: as mesmas regras, contra um drone que flutua pela sala. */
export class LocalNet {
  constructor(name, load, on) {
    this.on = on;
    this.local = true;
    this.s = logic.create((Math.random() * 2 ** 32) >>> 0);
    this.s = logic.join(this.s, "me", name, Date.now());
    this.s = logic.join(this.s, "bot", "Drone", Date.now());
    Object.assign(this.s.players.me, { all: true, load }); // o treino é também o arsenal
    this.s.players.bot.load = "pistol";
    this.s.opts = { goal: 5, time: 5, hide: 5, bet: "" };
    this.next = 0;
    this.n = 0;
    this.loop = setInterval(() => this.step(), 60);
    setTimeout(() => this.push(), 0);
  }
  push() { this.on.link(true); this.on.state(logic.viewFor(this.s, "me"), Date.now()); }
  act(id, a) {
    const now = Date.now();
    this.step();
    const v = logic.validateAction(this.s, id, a, now);
    if (!v.ok) { if (id === "me") this.on.error(a.k, v.error); return false; }
    this.s = logic.applyAction(this.s, id, a, now);
    this.push();
    return true;
  }
  send(a) {
    if (a.k === "ready" && a.on !== false) this.act("bot", { k: "ready" });
    return this.act("me", a);
  }
  step() {
    const now = Date.now();
    const s = logic.tick(this.s, now);
    if (s !== this.s) { this.s = s; this.push(); }
    const b = this.s.players.bot;
    const free = this.s.phase === "playing" && !this.s.paused && !b.dead && !this.s.players.me.dead;
    if (!free) { this.next = now + 3500; this.aiming = false; return; }
    if (!this.next) this.next = now + 3500;
    if (!this.aiming && now > this.next - 950) { this.aiming = true; this.on.aim?.(); }
    if (now < this.next) return;
    this.next = now + 2600 + Math.random() * 2600;
    this.aiming = false;
    b.guns.pistol.ammo = 17;
    const n = this.n++;
    this.act("bot", { k: "shoot", n });
    if (Math.random() < 0.5) this.act("bot", { k: "hit", n, zone: Math.random() < 0.6 ? "limb" : "body" });
  }
  close() { clearInterval(this.loop); }
}
