/** A tela da horda: medir o cômodo, o quadro a quadro, avisos, melhorias e resultado. */
import * as THREE from "three";
import { HordeView } from "./horde-view.js";
import { Depth } from "./depth.js";
import { FOES, PERKS } from "./horde.js";
import { play, playAt, buzz } from "./sound.js";
import { ASSIST } from "./vision.js";
import { EYE, wrap } from "./room.js";

const $ = (id) => document.getElementById(id);
const on = (id, c) => $(id).classList.toggle("on", !!c);
const text = (id, t) => { const e = $(id); if (e.textContent !== String(t)) e.textContent = t; };
export const pontos = (n) => n.toLocaleString("pt-BR");
const ENOUGH = 0.28; // quanto do giro basta para começar
const DELAY = 50; // a imagem da câmera chega atrasada em relação ao giroscópio (ms)
const VOICE = { walker: "groan", runner: "growl", crawler: "groan", spitter: "groan", brute: "roar", roach: "skitter", queen: "hiss" };

export class HordeUI {
  /** @param o {scene, vision, store, call, toast, number, pulse, hasMotion, assist(), net()} */
  constructor(o) {
    Object.assign(this, o);
    this.depth = new Depth();
    this.world = new HordeView(o.scene);
    this.world.show(false);
    this.past = [];
    this.out = new THREE.Quaternion();
    this.lastQ = new THREE.Quaternion();
    this.radarX = $("radar").getContext("2d");
    this.scanX = $("scanMap").getContext("2d");
    this.tan = Number(this.store.get("lente")) || Math.tan((32.5 * Math.PI) / 180);
    $("bScanGo").onclick = () => this.begin();
  }
  async load(progress) {
    let a = 0, b = 0;
    const tell = () => progress(a * 0.94 + b * 0.06);
    await Promise.all([this.world.load().then(() => { b = 1; tell(); }), this.depth.load((p) => { a = p; tell(); })]);
  }

  /* ---------- começo e fim ---------- */

  /** Entrou no palco. Se o cômodo já foi medido nesta rodada, vai direto à luta. */
  enter() {
    this.active = true;
    this.world.clear();
    this.world.show(true);
    this.scene.maxRatio = this.ratio ?? 2;
    this.fps = 60; this.slowT = 0; this.voiceT = 0; this.speed = 0; this.lastCap = null; this.lastCapT = -1e9; this.fails = 0;
    document.body.classList.add("horde");
    for (const id of ["perks", "boss"]) on(id, false);
    if (this.mapped) { this.scan = false; on("scan", false); setTimeout(() => this.active && this.net()?.begin(), 700); return; }
    this.scan = true;
    this.share = 0;
    this.world.known = false;
    this.depth.onmap = (m) => this.onMap(m);
    this.depth.tell("reset");
    on("scan", true);
    $("bScanGo").disabled = !this.depth.dead;
    $("scan").classList.toggle("blind", this.depth.dead);
    text("scanT", this.depth.dead ? "Fique no meio do cômodo" : "Gire devagar, sem sair do lugar");
    text("scanP", this.depth.dead ? "Este celular não conseguiu medir o cômodo. Eles vão brotar do chão." : "Aponte um pouco para baixo, para eu achar o chão.");
  }
  leave() {
    if (!this.active) return;
    this.active = false;
    this.world.clear();
    this.world.show(false);
    this.scene.setLens();
    this.scene.maxRatio = 2;
    document.body.classList.remove("horde");
    for (const id of ["scan", "perks", "boss"]) on(id, false);
  }
  /** Saiu do modo: na próxima vez a pessoa pode estar em outro cômodo. */
  forget() { this.leave(); this.mapped = false; this.depth.busy = false; }

  begin() {
    if (!this.scan) return;
    this.scan = false;
    this.mapped = this.world.known;
    this.depth.tell("settle");
    on("scan", false);
    this.store.set("lente", this.tan);
    play("tap");
    this.net().begin();
  }
  onMap(m) {
    if (!this.active) return;
    if (m.views) this.world.setMap(m.half, m.inv, m.room);
    if (m.lens >= 3 || this.scan) this.tan = m.tan / this.frac;
    this.fails = m.ok ? 0 : this.fails + 1;
    if (m.views) this.net()?.setRoom(m.room);
    if (!this.scan) return;
    this.share = m.room.seen.reduce((a, b) => a + b, 0) / m.room.seen.length;
    if (m.ok) play("scan");
    $("bScanGo").disabled = this.share < ENOUGH && !(this.fails > 6);
    $("bScanGo").classList.toggle("ripe", this.share > 0.95);
  }

  /* ---------- quadro ---------- */

  /** Atrasa a mira virtual o tanto que a imagem atrasa: o monstro fica preso ao chão. */
  steady(q, t) {
    this.past.push([t, q.clone()]);
    while (this.past.length > 2 && this.past[1][0] <= t - DELAY) this.past.shift();
    const [[t0, a], next] = this.past;
    if (next) q.copy(a).slerp(next[1], Math.min(1, Math.max(0, (t - DELAY - t0) / Math.max(1, next[0] - t0))));
  }
  capture(t) {
    const d = this.depth;
    if (!d.ready || d.busy || this.vision.zoom > 1) return;
    if (this.speed > (this.scan ? 0.9 : 0.35)) return;
    const q = this.scene.look, turn = this.lastCap ? this.lastCap.angleTo(q) : 9;
    if (this.scan ? turn < 0.17 && t - this.lastCapT < 1500 : t - this.lastCapT < (turn > 0.4 ? Math.max(500, d.ms * 2.5) : Math.max(1500, d.ms * 6))) return;
    const img = this.vision.wide(d.ctx);
    if (!img) return;
    this.vision.light = this.vision.average(img.data);
    const { videoWidth: W, videoHeight: H } = this.vision.video;
    this.frac = (this.vision.rot ? H : W) / Math.max(W, H);
    this.lastCap = q.clone(); this.lastCapT = t;
    d.view(img, q, this.tan * this.frac, this.scan);
  }
  frame(dt, t, frozen) {
    const net = this.net(), h = net.h, sc = this.scene;
    const turned = this.lastQ.angleTo(sc.look);
    this.lastQ.copy(sc.look);
    this.speed += (turned / Math.max(dt, 0.004) - this.speed) * Math.min(1, dt * 14);
    const up = this.vision.tanUp(this.tan);
    if (up) sc.setLens((2 * Math.atan(up) * 180) / Math.PI);
    if (!frozen) this.capture(t);
    const at = sc.heading();
    this.yaw = at.yaw;
    if (!frozen) net.frame(dt, at.yaw);
    sc.cam.quaternion.copy(sc.look);
    this.world.frame(frozen ? 0 : dt, h, this.scan, sc.r.domElement.height);
    const l = (sc.light.r + sc.light.g + sc.light.b) / 3;
    sc.wk.intensity = 1.9 * l; sc.wk.color.copy(sc.light);
    sc.world.environmentIntensity = 0.75 * l;
    this.world.dots.material.uniforms.uLight.value = 0.55 + 0.45 * l;
    if (this.scan) return this.drawScan(at);
    if (frozen) return;
    this.threats(h, sc);
    this.voices(h, dt);
    this.drawRadar(h, at);
    // Celular suando: troca nitidez por fluidez, uma vez só.
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * Math.min(1, dt);
    this.slowT = this.fps < 33 ? this.slowT + dt : 0;
    if (this.slowT > 3 && sc.maxRatio > 1.25) { this.slowT = -5; this.ratio = sc.maxRatio = sc.maxRatio > 1.6 ? 1.5 : 1.25; this.resize(); }
    const boss = h.foes.find((f) => FOES[f.kind].boss && f.act !== "dead");
    on("boss", boss);
    if (boss) { text("bossN", FOES[boss.kind].name); $("bossB").style.width = `${(100 * boss.hp) / boss.max}%`; }
  }
  drawScan(at) {
    const c = this.scanX, S = c.canvas.width, R = S / 2, room = this.world.room;
    const inner = Math.round(S * 0.84), o = (S - inner) / 2;
    this.mini ??= document.createElement("canvas").getContext("2d");
    if (this.mini.canvas.width !== inner) this.mini.canvas.width = this.mini.canvas.height = inner;
    this.world.radar(this.mini, inner, { foes: [] }, at.yaw);
    c.clearRect(0, 0, S, S);
    c.drawImage(this.mini.canvas, o, o);
    c.lineWidth = S * 0.05;
    const n = room ? room.seen.length : 120;
    for (let b = 0; b < n; b++) {
      const a = -Math.PI / 2 + at.yaw - ((b + 0.5) / n) * Math.PI * 2, w = (Math.PI / n) * 0.8;
      c.strokeStyle = this.world.known && room.seen[b] ? "#b6ff3c" : "#ffffff3d";
      c.beginPath(); c.arc(R, R, R - S * 0.035, a - w, a + w); c.stroke();
    }
    text("scanN", `${Math.round(this.share * 100)}%`);
    if (this.depth.dead) return;
    text("scanP", this.speed > 1.1 ? "Mais devagar."
      : this.fails > 1 || (!this.world.known && at.pitch > -0.12) ? "Aponte um pouco para baixo, para eu achar o chão."
        : this.share > 0.95 ? "Cômodo inteiro medido. Eles podem vir de qualquer lado."
          : this.share >= ENOUGH ? "Já dá para começar. Eles só vêm de onde você já mostrou." : "Os móveis viram esconderijo, barreira e escada para eles.");
  }
  drawRadar(h, at) {
    const item = this.net().me.pick?.at;
    this.world.radar(this.radarX, $("radar").width, h, at.yaw, item && { x: item[0], z: item[1] });
  }
  side(x, z) { return wrap(this.yaw - Math.atan2(-x, -z)); }
  /** Setas para quem está perto e fora da tela. */
  threats(h, sc) {
    const half = Math.atan(Math.tan((sc.cam.fov * Math.PI) / 360) * sc.cam.aspect) * 0.92;
    const near = h.foes.filter((f) => f.act !== "dead" && f.act !== "rise" && f.dist < 3 && Math.abs(this.side(f.x, f.z)) > half).sort((a, b) => a.dist - b.dist);
    [...$("threat").children].forEach((e, i) => {
      const f = near[i];
      e.style.opacity = f ? Math.min(1, 1.6 - f.dist * 0.4) : 0;
      if (!f) return;
      const a = this.side(f.x, f.z);
      e.style.left = `${50 + Math.sin(a) * 33}%`; e.style.top = `${50 - Math.cos(a) * 34}%`;
      e.style.transform = `rotate(${a}rad) scale(${1.35 - f.dist * 0.18})`;
    });
  }
  voices(h, dt) {
    if ((this.voiceT -= dt) > 0) return;
    const f = h.foes.filter((q) => q.act !== "dead");
    if (!f.length) return;
    // Fala mais quem está mais perto.
    f.sort((a, b) => a.dist * (0.5 + Math.random()) - b.dist * (0.5 + Math.random()));
    playAt(VOICE[f[0].kind], this.side(f[0].x, f[0].z), f[0].dist);
    this.voiceT = 0.5 + Math.random() * (2.4 / Math.sqrt(f.length));
  }

  /* ---------- tiros ---------- */

  pad() { return ASSIST[this.assist()] * 1.25; }
  aimed() {
    const [hit] = this.world.cast(new THREE.Vector3(0, 0, -1).applyQuaternion(this.scene.look), this.pad());
    return !!hit;
  }
  shoot(n, gun) {
    const net = this.net(), wide = gun === "shotgun";
    this.scene.cam.quaternion.copy(this.scene.look);
    const r = this.world.shoot({ pellets: wide ? 10 : 1, spread: wide ? 0.085 : 0, pierce: gun === "sniper" ? 3 : 1, pad: this.pad() });
    const flash = $("gloom");
    flash.classList.add("lit");
    clearTimeout(this.litT);
    this.litT = setTimeout(() => flash.classList.remove("lit"), 60);
    for (const d of r.miss.slice(0, 8)) this.world.hole(d);
    for (const id of r.globs) { net.popGlob(id); play("splat"); }
    const res = net.strike(n, r.foes);
    if (!res.length) return;
    res.forEach((q) => { const hit = r.foes.find((f) => f.id === q.foe.id); this.world.wound(hit, q); });
    const top = res.reduce((a, b) => (b.dmg > a.dmg ? b : a)), kill = res.some((q) => q.kill), head = res.some((q) => q.head);
    this.number(top.dmg, head ? "head" : "");
    $("marker").className = head ? "head" : "";
    this.pulse($("marker"), [{ opacity: 1, transform: `scale(${kill ? 2 : 1.5})` }, { opacity: 1, transform: "scale(1)", offset: 0.3 }, { opacity: 0, transform: "scale(.95)" }], kill ? 440 : 320);
    const bug = FOES[top.foe.kind].bug;
    play(bug ? "crunch" : kill && head ? "pop" : "splat");
    play(head ? "head" : "hit");
    buzz(kill ? 35 : 18);
  }

  /* ---------- acontecimentos ---------- */

  event(e) {
    switch (e.t) {
      case "wave": {
        play("wave");
        this.world.pulse();
        const news = e.wave === 1 ? [] : e.fresh.map((k) => FOES[k].name.toLowerCase());
        this.call(`Horda ${e.wave}`, news.length ? `novidade: ${news.join(" e ")}` : e.boss ? "vem coisa grande" : e.wave === 1 ? "eles estão vindo" : "", 2600);
        break;
      }
      case "spawn": {
        const f = this.net().h.foes.find((q) => q.id === e.id), s = f && [this.side(f.x, f.z), Math.hypot(f.x, f.z)];
        if (!f) break;
        if (e.how === "rise") playAt("dig", ...s);
        if (FOES[e.kind].boss) playAt("roar", ...s); else if (FOES[e.kind].bug) playAt("skitter", ...s);
        break;
      }
      case "spit": { const f = this.net().h.foes.find((q) => q.id === e.id); if (f) playAt("spit", this.side(f.x, f.z), f.dist); break; }
      case "bite": this.bitten(e); break;
      case "kill": if (e.combo > 1) this.combo(e.combo); break;
      case "clear": play("clear"); this.toast(`Horda ${e.wave} vencida: +${pontos(e.bonus)}`, 1800); break;
      case "choose": this.choices(e.offer); break;
    }
  }
  bitten(e) {
    const side = wrap(this.yaw - e.yaw);
    playAt(e.kind === "glob" ? "splat" : FOES[e.kind]?.bug ? "crunch" : "bite", side, 1);
    play("hurt");
    buzz(e.kill ? [120, 60, 260] : 90);
    this.scene.hurt();
    if (this.scene.anim?.k === "heal") this.scene.cancel();
    this.pulse($("hurt"), [{ opacity: 0.5 }, { opacity: 0 }], 420);
    $("from").style.transform = `rotate(${side}rad)`;
    this.pulse($("from"), [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], 900);
    const m = $(e.kind === "glob" ? "goo" : "claw");
    m.style.transform = `rotate(${(Math.random() - 0.5) * 50 + (Math.random() < 0.5 ? 0 : 180)}deg) scale(${0.85 + Math.random() * 0.3})`;
    this.pulse(m, [{ opacity: 0.85 }, { opacity: 0.7, offset: 0.3 }, { opacity: 0 }], e.kind === "glob" ? 1900 : 750);
    if (e.kill) this.onDeath(e.kind === "glob" ? FOES.spitter.name : FOES[e.kind].name);
  }
  combo(n) {
    const c = $("combo");
    c.textContent = `${n} seguidos`;
    this.pulse(c, [{ opacity: 1, transform: "scale(1.35)" }, { opacity: 1, transform: "scale(1)", offset: 0.12 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], 1900);
  }
  choices(offer) {
    const has = this.net().h.perks;
    $("perkL").replaceChildren(...offer.map((k) => {
      const b = document.createElement("button"), P = PERKS[k], t = document.createElement("b"), d = document.createElement("span");
      b.type = "button";
      t.textContent = P.name; d.textContent = P.desc;
      b.append(t, d);
      if (P.max < 99) { const i = document.createElement("i"); for (let q = 0; q < P.max; q++) { const s = document.createElement("s"); if (q < (has[k] ?? 0)) s.className = "has"; i.append(s); } b.append(i); }
      b.onclick = () => { if (this.net().choose(k)) { on("perks", false); play("perk"); } };
      return b;
    }));
    // Quem ainda está com o dedo no gatilho não escolhe sem querer.
    const L = $("perkL");
    L.style.pointerEvents = "none";
    setTimeout(() => (L.style.pointerEvents = ""), 450);
    on("perks", true);
  }

  /** Recorde deste aparelho. Devolve true se acabou de ser batido. */
  record(v) {
    let old = {};
    try { old = JSON.parse(this.store.get("horda") ?? "{}"); } catch { /* estragado: começa de novo */ }
    const beat = v.score > (old.score ?? 0);
    if (beat) this.store.set("horda", JSON.stringify({ score: v.score, wave: v.wave }));
    return { beat, old };
  }
  /** Onde um item cai: na linha do monstro, mas nunca atrás de um móvel. */
  itemAt([x, z]) {
    const p = new THREE.Vector3(x, 0.55 - EYE, z), L = p.length();
    if (L < 1.4) p.multiplyScalar(1.4 / Math.max(L, 0.2));
    if (!this.world.known) return p;
    const s = this.world.surface(p.clone().normalize());
    if (!s.floor && s.r < p.length() + 0.25) p.setLength(Math.max(0.9, s.r - 0.3));
    return p;
  }
}
