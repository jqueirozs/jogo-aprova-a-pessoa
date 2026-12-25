import { Scene, lookFrom, lookYawPitch } from "./scene.js";
import { Vision, ASSIST } from "./vision.js";
import { OnlineNet, LocalNet } from "./net.js";
import { RULES, OPTIONS, WEAPONS, MAINS, cleanName } from "./logic.js";
import { play, unlock, setMuted, buzz } from "./sound.js";
import { HordeNet } from "./horde-net.js";
import { HordeUI, pontos } from "./horde-ui.js";
import { art } from "./art.js";
import qrcode from "./vendor/qrcode.mjs";

const $ = (id) => document.getElementById(id);
const text = (id, t) => { const e = $(id); if (e.textContent !== String(t)) e.textContent = t; };
const on = (id, c) => $(id).classList.toggle("on", !!c);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ── lembranças deste aparelho ──
const store = {
  get(k) { try { return localStorage.getItem("duelo:" + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem("duelo:" + k, v); } catch { /* modo privado */ } },
};
const myId = (() => {
  let id = store.get("id");
  if (!/^[a-f0-9]{32}$/.test(id ?? "")) {
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    store.set("id", id);
  }
  return id;
})();

// ── estado ──
let net = null, room = null, view = null, offset = 0, linked = false;
let screen_ = "home", running = false, scene = null, horde = null;
const vision = new Vision($("cam"));
let assist = store.get("assist") in ASSIST ? store.get("assist") : "normal";
let muted = store.get("mudo") === "1";
let gun = MAINS.includes(store.get("arma")) ? store.get("arma") : MAINS[0];
setMuted(muted);

const G = { n: 0, sent: 0, ammo: 0, lastFire: 0, swapAt: 0, blockAt: -1e4, asked: "", holding: false, seen: 0, killAt: 0, overAt: 0, aimHold: 0, item: null, fps: 0 };
const now = () => Date.now() + offset;

function show(name) {
  screen_ = name;
  document.body.dataset.screen = name;
  $("stage").setAttribute("aria-hidden", name !== "game");
  if (name !== "game") window.scrollTo(0, 0);
}
let tipT;
function tip(t) {
  text("tip", t);
  on("tip", true);
  clearTimeout(tipT);
  tipT = setTimeout(() => on("tip", false), 3200);
}

// ── início ──
$("art").innerHTML = art;
$("name").value = store.get("nome") ?? "";
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => LETTERS[b % LETTERS.length]).join("");
const cleanCode = (c) => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
const invited = cleanCode(new URLSearchParams(location.search).get("sala"));
if (invited.length === 5) {
  $("code").value = invited;
  $("bCreate").textContent = "Entrar no duelo";
  $("fJoin").hidden = true;
}
$("fJoin").style.display = $("fJoin").hidden ? "none" : "";

function readName() {
  const n = cleanName($("name").value);
  if (!n) {
    text("homeNote", "Escreva seu nome primeiro.");
    $("name").focus();
    return null;
  }
  store.set("nome", n);
  text("homeNote", "");
  return n;
}
$("fHome").onsubmit = (e) => {
  e.preventDefault();
  const n = readName();
  if (n) enterRoom(invited.length === 5 ? invited : newCode(), n);
};
$("fJoin").onsubmit = (e) => {
  e.preventDefault();
  const c = cleanCode($("code").value);
  if (c.length !== 5) return text("homeNote", "O código tem 5 letras ou números.");
  const n = readName();
  if (n) enterRoom(c, n);
};
$("bHorde").onclick = async () => {
  store.set("nome", cleanName($("name").value) || store.get("nome") || "");
  unlock();
  retry = $("bHorde");
  if (!(await prepare(true))) return;
  G.seen = 0;
  G.asked = "";
  view = null;
  net = new HordeNet(cleanName($("name").value) || "Você", gun, { ...handlers, horde: (e) => horde.event(e) });
};
function drawBest() {
  let r = null;
  try { r = JSON.parse(store.get("horda")); } catch { /* sem recorde */ }
  text("best", r?.score ? `Seu recorde: horda ${r.wave}, ${pontos(r.score)} pontos` : "Sozinho. Seu cômodo vira o cenário.");
}
drawBest();
$("bTrain").onclick = async () => {
  store.set("nome", cleanName($("name").value) || store.get("nome") || "");
  unlock();
  retry = $("bTrain");
  if (!(await prepare())) return;
  G.seen = 0;
  G.asked = "";
  view = null;
  net = new LocalNet(cleanName($("name").value) || "Você", gun, handlers);
  net.on.aim = () => { play("charge"); scene.drone.aim = true; setTimeout(() => (scene.drone.aim = false), 950); };
  net.send({ k: "ready" });
};

const handlers = {
  state: onState,
  link(ok) {
    linked = ok;
    if (screen_ === "room") drawRoom();
    if (screen_ === "game") drawPause();
  },
  full() { goHome("Esta sala já tem duas pessoas."); },
  error(k) { if (k === "shoot" && view) G.sent = view.me.shots; },
};

function enterRoom(code, name) {
  unlock();
  G.asked = "";
  room = code;
  view = null;
  G.seen = 0;
  net?.close();
  net = new OnlineNet(code, myId, name, handlers);
  history.replaceState(null, "", `?sala=${code}`);
  text("roomCode", code);
  const q = qrcode(0, "M");
  q.addData(link());
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  $("qr").innerHTML = `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path d="${d}" fill="#0c0a2b"/></svg>`;
  show("room");
  drawRoom();
  // Adianta o download pesado enquanto as pessoas conversam no lobby.
  vision.load().catch(() => {});
}
const link = () => `${location.origin}/?sala=${room}`;

function goHome(note = "") {
  net?.close();
  net = null;
  view = null;
  room = null;
  stopGame();
  horde?.forget();
  vision.closeCamera();
  drawBest();
  history.replaceState(null, "", "/");
  $("bCreate").textContent = "Criar duelo";
  $("fJoin").style.display = "";
  show("home");
  text("homeNote", note);
}

// ── sala ──
$("bLeave").onclick = () => goHome();
$("bShare").onclick = async () => {
  const data = { title: "Duelo em Casa", text: `${view?.me.name ?? "Eu"} te desafiou para um duelo. Pega o celular!`, url: link() };
  try {
    if (navigator.share) return await navigator.share(data);
    await navigator.clipboard.writeText(link());
    tip("Link copiado");
  } catch (e) {
    if (e?.name !== "AbortError") tip(link());
  }
};
function drawSound() { $("bSound").querySelector("use").setAttribute("href", muted ? "#i-mute" : "#i-snd"); }
$("bSound").onclick = () => { muted = !muted; store.set("mudo", muted ? "1" : "0"); setMuted(muted); unlock(); drawSound(); if (!muted) play("take"); };
drawSound();

function seg(id, values, label, pick) {
  $(id).replaceChildren(...values.map((v) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label(v);
    b.dataset.v = v;
    b.onclick = () => { unlock(); play("tap"); pick(v); };
    return b;
  }));
}
const mark = (id, v) => { for (const b of $(id).children) b.setAttribute("aria-pressed", b.dataset.v === String(v)); };
seg("oGoal", OPTIONS.goal, (v) => `${v}`, (v) => net?.send({ k: "opts", goal: v }));
seg("oTime", OPTIONS.time, (v) => `${v} min`, (v) => net?.send({ k: "opts", time: v }));
seg("oHide", OPTIONS.hide, (v) => `${v} s`, (v) => net?.send({ k: "opts", hide: v }));
const AIM = { facil: ["Com ajuda", "O tiro que passa perto também conta."], normal: ["Normal", "Pequena folga em volta do corpo."], dificil: ["Exata", "Só conta se a mira estiver em cima."] };
seg("oAim", Object.keys(AIM), (v) => AIM[v][0], (v) => { assist = v; store.set("assist", v); setAssist(); drawAim(); });
function drawAim() { mark("oAim", assist); text("aimNote", AIM[assist][1] + " Só vale para você."); }
drawAim();
/** A folga da mira é a escolhida, vezes a da arma na mão. */
function setAssist() {
  const W = WEAPONS[view?.me.gun ?? "pistol"];
  vision.assist = ASSIST[assist] * (vision.zoom > 1 ? 1 : W.spread);
}
setAssist();
const useIcon = (href) => `<svg><use href="${href}"/></svg>`;
for (const id of ["oGun", "dGun", "sGun"]) {
  seg(id, MAINS, (k) => WEAPONS[k].name, (k) => { gun = k; store.set("arma", k); askGun(); drawGuns(); });
  for (const b of $(id).children) b.insertAdjacentHTML("afterbegin", useIcon(`#g-${b.dataset.v}`));
}
function drawGuns() {
  mark("oGun", gun); mark("dGun", gun); mark("sGun", gun);
  text("gunNote", `${WEAPONS[gun].note} A pistola vai sempre junto.`);
}
drawGuns();
/** Conta ao servidor a arma escolhida; ela vale a partir da próxima vida. */
function askGun() {
  if (!net || !view || G.asked === gun) return;
  G.asked = gun; // antes de enviar: no treino a resposta chega dentro do send
  if (!net.send({ k: "load", gun })) G.asked = "";
}
const BETS = ["lava a louça", "faz massagem de 15 min", "leva café na cama", "faz o jantar", "entrega o controle remoto"];
seg("oBet", BETS, (v) => v, (v) => net?.send({ k: "opts", bet: view?.opts.bet === v ? "" : v }));
$("bet").onchange = () => net?.send({ k: "opts", bet: $("bet").value });

function drawRoom() {
  const v = view;
  text("meName", v?.me.name ?? "");
  text("foeName", v?.foe?.name ?? "…");
  const state = (p) => (!p.on ? "desconectou" : p.ready ? "pronto" : "na sala");
  text("meState", !linked ? "conectando…" : v ? state(v.me) : "");
  text("foeState", v?.foe ? state(v.foe) : "ainda não entrou");
  document.querySelector(".p.me").classList.toggle("ok", !!v?.me.ready);
  document.querySelector(".p.foe").classList.toggle("ok", !!v?.foe?.ready);
  $("invite").classList.toggle("done", !!v?.foe?.on);
  text("score", v?.foe && v.me.wins + v.foe.wins ? `${v.me.wins}×${v.foe.wins}` : "vs");
  if (!v) return;
  mark("oGoal", v.opts.goal); mark("oTime", v.opts.time); mark("oHide", v.opts.hide); mark("oBet", v.opts.bet);
  if (document.activeElement !== $("bet")) $("bet").value = BETS.includes(v.opts.bet) ? "" : v.opts.bet;
  $("bReady").classList.toggle("on", v.me.ready);
  text("bReady", v.me.ready ? "Esperando… toque para cancelar" : "Estou pronto");
  $("bReady").style.fontSize = v.me.ready ? "22px" : "";
  text("roomNote", v.me.ready && !v.foe?.on ? "Falta o outro celular entrar na sala." : v.me.ready && !v.foe.ready ? `Falta ${v.foe.name} tocar em “Estou pronto”.` : "");
}
$("bReady").onclick = async () => {
  unlock();
  play("tap");
  if (view?.me.ready) return void net.send({ k: "ready", on: false });
  if (await prepare()) net?.send({ k: "ready" });
};

// ── preparo: movimento, câmera, modelos ──
let motionAsked = false;
let prepCancel = null;
let retry = $("bTrain"); // o que "Tentar de novo" repete fora de uma sala
/** @param solo na horda entra o medidor do cômodo no lugar do detector de pessoas */
async function prepare(solo = false) {
  // Estes dois exigem o toque da pessoa: precisam vir antes de qualquer espera.
  const motion = !motionAsked && typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission
    ? DeviceOrientationEvent.requestPermission().catch(() => "denied") : Promise.resolve("granted");
  if (document.documentElement.requestFullscreen && matchMedia("(pointer: coarse)").matches) {
    document.documentElement.requestFullscreen({ navigationUI: "hide" })
      .then(() => screen.orientation?.lock?.("landscape")).catch(() => {});
  }
  const $p = $("prep");
  $p.classList.remove("err");
  text("prT", solo ? "Acordando os mortos" : "Preparando a mira");
  text("prP", "Permita a câmera e o movimento quando o celular perguntar.");
  const bar = (p) => { $("prB").style.width = `${p * 100}%`; };
  bar(solo ? 0 : vision.progress);
  vision.onprogress = solo ? () => {} : bar;
  on("prep", true);
  let cancelled = false;
  const cancel = new Promise((r) => { prepCancel = () => { cancelled = true; r(false); }; });
  const job = (async () => {
    await motion;
    motionAsked = true;
    listenMotion();
    await vision.openCamera();
    text("prP", solo ? "Baixando os monstros e o medidor do cômodo. É só na primeira vez." : "Baixando o detector de pessoas. É só na primeira vez.");
    if (!scene) {
      scene = new Scene($("gl"));
      await scene.load();
    }
    // Os dois juntos não cabem na memória de muito celular.
    if (solo) {
      vision.unload();
      horde ??= new HordeUI({ scene, vision, store, call, toast, number, pulse, hasMotion, resize: layout, assist: () => assist, net: () => net, onDeath: (who) => die(who) });
      await horde.load(bar);
    } else {
      horde?.depth.unload();
      await vision.load();
    }
    return true;
  })();
  try {
    const ok = await Promise.race([job, cancel]);
    job.catch(() => {});
    if (ok) await wait(120);
    on("prep", false);
    return ok && !cancelled;
  } catch (e) {
    console.error(e);
    $p.classList.add("err");
    const [t, p] = explain(e);
    text("prT", t);
    text("prP", p);
    return false;
  }
}
function explain(e) {
  switch (e?.name) {
    case "NotAllowedError": case "SecurityError":
      return ["A câmera está bloqueada", "O jogo é a câmera. Libere o acesso para este site:\n\niPhone: toque no botão à esquerda do endereço, depois em Ajustes do Site, Câmera, Permitir.\n\nAndroid: toque no ícone ao lado do endereço, depois em Permissões, Câmera."];
    case "Unsupported":
      return ["Este navegador não abre a câmera", "Abra o link direto no Safari (iPhone) ou no Chrome (Android), e não dentro de outro aplicativo."];
    case "NotFoundError": case "OverconstrainedError":
      return ["Nenhuma câmera encontrada", "Abra o jogo em um celular com câmera traseira."];
    case "NotReadableError": case "AbortError":
      return ["A câmera está ocupada", "Feche outros aplicativos que usam a câmera e tente de novo."];
    default:
      return ["Não deu para preparar", `Confira a internet e tente de novo.\n\n(${String(e?.message ?? e).slice(0, 120)})`];
  }
}
$("prOk").onclick = () => { on("prep", false); if (net) $("bReady").click(); else retry.click(); };
$("prNo").onclick = () => { prepCancel?.(); on("prep", false); };

// ── para onde o celular aponta ──
const M = { on: false, at: 0, a: 0, b: 0, g: 0, yaw: 0, pitch: 0, bad: 0 };
let rot = 0;
function listenMotion() {
  if (M.on) return;
  M.on = true;
  window.addEventListener("deviceorientation", (e) => {
    if (e.alpha === null && e.beta === null) return;
    M.a = e.alpha ?? 0; M.b = e.beta ?? 0; M.g = e.gamma ?? 0;
    M.at = performance.now();
  });
}
const hasMotion = () => performance.now() - M.at < 1500 && M.at > 0;

function layout() {
  const W = innerWidth, H = innerHeight, tall = H > W * 1.05;
  rot = tall ? rot || 1 : 0;
  const s = $("stage");
  s.style.width = `${tall ? H : W}px`;
  s.style.height = `${tall ? W : H}px`;
  s.classList.toggle("rot", tall);
  s.classList.toggle("flip", rot === -1);
  s.style.transform = rot === 1 ? `translateX(${W}px) rotate(90deg)` : rot === -1 ? `translateY(${H}px) rotate(-90deg)` : "";
  vision.rot = rot;
  vision.size = [W, H];
  scene?.resize(tall ? H : W, tall ? W : H);
}
addEventListener("resize", layout);
addEventListener("orientationchange", () => setTimeout(layout, 250));

function updateLook(dt) {
  if (!hasMotion()) {
    lookYawPitch(scene.look, M.yaw, M.pitch);
    on("turn", false);
    return;
  }
  const ang = rot ? rot * 90 : (screen.orientation?.angle ?? window.orientation ?? 0);
  lookFrom(scene.look, M.a, M.b, M.g, ang);
  if (net?.solo) horde.steady(scene.look, performance.now());
  // Quanto do "para cima" da tela é mesmo para cima.
  const q = scene.look;
  const upY = 1 - 2 * (q.x * q.x + q.z * q.z), fwdY = -2 * (q.y * q.z - q.w * q.x);
  const roll = upY / Math.max(0.2, Math.sqrt(Math.max(0, 1 - fwdY * fwdY)));
  const flat = Math.abs(fwdY) > 0.8;
  M.bad = !flat && roll < 0.5 ? M.bad + dt : 0;
  if (M.bad > 0.35 && roll < -0.5 && rot) { rot = -rot; M.bad = 0; layout(); }
  on("turn", M.bad > 0.7 && roll > -0.5);
}

// ── estado que chega ──
function onState(v, serverNow) {
  const old = view;
  offset = serverNow - Date.now();
  view = v;
  if (v.me.shots === 0 && (!old || old.me.shots !== 0)) G.sent = 0;
  G.sent = Math.max(G.sent, v.me.shots);
  G.ammo = v.me.ammo - (G.sent - v.me.shots);
  if (!old && v.me.load === gun) G.asked = gun;
  askGun();

  const live = v.phase === "countdown" || v.phase === "playing";
  if (live && (!running || old?.phase === "over")) {
    // Recarregou a página no meio: precisa do toque para câmera e som.
    if (!scene || !vision.stream) {
      if (screen_ !== "room") show("room");
      drawRoom();
      text("bReady", "Voltar para a partida");
      $("bReady").onclick = resumeAfterReload;
      if (!v.paused || v.resumeAt) net.send({ k: "pause" });
      return;
    }
    startGame();
  }
  for (const e of v.ev) if (e.n > G.seen) { G.seen = e.n; onEvent(e); }
  if (screen_ === "game") drawHud(old);
  if (v.phase === "lobby" && screen_ === "game") toRoom();
  if (v.phase === "over" && screen_ === "game" && !G.overAt) { G.overAt = performance.now() + 2400; setTimeout(drawOver, 2400); }
  if (v.phase === "over" && $("over").classList.contains("on")) drawOver();
  if (screen_ === "room") drawRoom();
  else if (v.phase === "over" && !running) { show("room"); drawRoom(); }
}
const readyClick = $("bReady").onclick;
async function resumeAfterReload() {
  unlock();
  if (!(await prepare())) return;
  $("bReady").onclick = readyClick;
  if (view) onState({ ...view, ev: [] }, now());
  if (running && view.paused?.by === "me") net.send({ k: "resume" });
}

// ── acontecimentos ──
const NAME = { mag: "pente", kit: "kit médico", vest: "colete" };
const thing = (e) => (e.type === "gun" ? WEAPONS[e.gun].um : `um ${NAME[e.type]}`);
const ICON = { mag: "#i-mag", kit: "#i-heal", vest: "#i-vest" };
let toastT;
function toast(t, ms = 1600) {
  text("toast", t);
  on("toast", true);
  clearTimeout(toastT);
  toastT = setTimeout(() => on("toast", false), ms);
}
let callT;
function call(big, small = "", ms = 1200, word = true) {
  const c = $("call");
  c.children[0].textContent = big;
  c.children[1].textContent = small;
  c.classList.toggle("word", word);
  on("call", true);
  clearTimeout(callT);
  if (ms) callT = setTimeout(() => on("call", false), ms);
}
const reloadMs = () => view.me.reloadMs ?? WEAPONS[view.me.gun].reloadMs;
const pulse = (el, frames, ms) => el.animate(frames, { duration: ms, easing: "ease-out" });

function onEvent(e) {
  if (!scene) return;
  const mine = e.by === "me";
  switch (e.t) {
    case "go": call("Valendo!"); play("go"); scene.raise(); break;
    case "sudden": call("Morte súbita", "o próximo ponto vence", 2200); play("go"); break;
    case "resumed": if (view.phase === "playing" && !view.me.dead) scene.raise(); break;
    case "shot": if (!mine) play("far", e.gun); break;
    case "hit": mine ? iHit(e) : gotHit(e); break;
    case "block": if (mine && performance.now() - G.blockAt > 700) { G.blockAt = performance.now(); number("protegido", ""); }
      play("block");
      break;
    case "reload": if (mine) { const k = view.me.gun; syncGun(); setZoom(false); scene.reload(reloadMs() / 1000); play("reload", k); } break;
    case "heal": if (mine) { setZoom(false); scene.heal(RULES.healMs / 1000); play("heal"); } break;
    case "healed": toast("+50 de vida"); play("healed"); break;
    case "pick": play("item"); toast(`Tem ${thing(e)} por perto`); break;
    case "take": toast(e.type === "gun" ? `Você pegou ${thing(e)}` : `+1 ${NAME[e.type]}`); play("take"); buzz(25); break;
    case "spawn":
      if (mine) { on("dead", false); scene.raise(); play("spawn"); toast("Protegido por 3 segundos"); }
      else if (net.local) moveDrone(true);
      break;
    case "over": G.holding = false; vision.run(false); break;
  }
}
function number(t, cls) {
  const b = document.createElement("b");
  b.textContent = t;
  b.className = cls;
  $("nums").append(b);
  const x = 26 + Math.random() * 22;
  b.animate([
    { transform: `translate(${x}px,-30px) scale(1.7)`, opacity: 0 },
    { transform: `translate(${x}px,-44px) scale(1)`, opacity: 1, offset: 0.14 },
    { transform: `translate(${x + 8}px,-74px) scale(1)`, opacity: 1, offset: 0.7 },
    { transform: `translate(${x + 10}px,-92px) scale(.9)`, opacity: 0 }],
  { duration: 900, easing: "ease-out" }).onfinish = () => b.remove();
}
function iHit(e) {
  const head = e.zone === "head";
  number(e.dmg, head ? "head" : "");
  $("marker").className = head ? "head" : "";
  pulse($("marker"), [{ opacity: 1, transform: "scale(1.5)" }, { opacity: 1, transform: "scale(1)", offset: 0.3 }, { opacity: 0, transform: "scale(.95)" }], 340);
  play(head ? "head" : "hit");
  buzz(20);
  if (net.local) { scene.drone.hurt = 1; moveDrone(); }
  if (e.kill) {
    play("kill");
    toast(`${head ? "Na cabeça! " : ""}Você eliminou ${view.foe.name}`, 2300);
    if (net.local) scene.drone.visible = false;
  }
}
function gotHit(e) {
  play("hurt");
  buzz(e.kill ? [120, 60, 260] : 90);
  scene.hurt();
  if (scene.anim?.k === "heal") scene.cancel();
  pulse($("hurt"), [{ opacity: 1 }, { opacity: 0 }], 480);
  if (e.kill) { text("killGun", `com ${WEAPONS[e.gun].um}`); die(); }
}
/** @param who o monstro, na horda */
function die(who) {
  G.holding = false;
  setZoom(false);
  scene.hide();
  play("death");
  text("killer", who ?? view.foe.name);
  if (who) text("killGun", `na horda ${net.h.wave}`);
  const d = $("dead");
  d.classList.remove("fade");
  on("dead", true);
  setTimeout(() => d.classList.add("fade"), 650);
}

// ── HUD ──
/** A arma do servidor chegou diferente da que está na mão: troca o modelo e o HUD. */
function syncGun() {
  const m = view.me, k = m.gun;
  if (scene.gunKey !== k) {
    const quiet = !canAct();
    setZoom(false);
    scene.setGun(k, m.ammo === 0);
    if (!quiet) { play("swap"); G.swapAt = performance.now(); }
    G.lastFire = 0;
  }
  if ($("ticks").dataset.gun !== k) {
    $("ticks").dataset.gun = k;
    $("ticks").replaceChildren(...Array.from({ length: WEAPONS[k].mag }, () => document.createElement("u")));
    $("stage").classList.toggle("sniper", !!WEAPONS[k].zoom);
  }
  setAssist();
  const next = nextGun();
  $("bSwap").style.display = next ? "" : "none";
  if (next) { $("swapI").setAttribute("href", `#g-${next}`); text("swapN", m.guns[next].ammo); }
}
function nextGun() {
  const keys = Object.keys(view.me.guns);
  return keys.length > 1 ? keys[(keys.indexOf(view.me.gun) + 1) % keys.length] : null;
}
function setZoom(on_) {
  const z = on_ ? WEAPONS[view.me.gun].zoom ?? 1 : 1;
  if (vision.zoom === z) return;
  vision.zoom = z;
  vision.last = null;
  scene?.setZoom(z);
  $("cam").style.setProperty("--zoom", z);
  $("stage").classList.toggle("zoom", z > 1);
  setAssist();
}
function drawAmmo() {
  const a = Math.max(0, G.ammo), mag = WEAPONS[view.me.gun].mag;
  text("ammoN", a);
  [...$("ticks").children].forEach((u, i) => u.classList.toggle("no", i < mag - a));
  $("bReload").classList.toggle("now", a === 0 && view.me.mags > 0 && !view.me.reload);
}
function drawHud() {
  const v = view, m = v.me;
  const H = v.horde, idle = !!H && (H.phase === "scan" || H.phase === "choose");
  text("sMe", H ? pontos(H.score) : m.kills); text("sFoe", H ? H.left : v.foe?.kills ?? 0);
  if (H) text("clock", H.wave ? `Horda ${H.wave}` : "");
  text("hpN", m.hp);
  $("hpA").style.height = `${m.hp}%`;
  $("hpB").style.height = `${m.armor}%`;
  $("hp").classList.toggle("bad", m.hp <= 30);
  $("low").style.setProperty("--low", m.dead ? 0 : [0, 0.95, 0.6, 0.27, 0][Math.ceil(m.hp / 25)] ?? 0);
  syncGun();
  drawAmmo();
  text("mags", m.mags >= 99 ? "/ ∞" : `/ ${m.mags}`);
  $("bReload").classList.toggle("dim", !(m.mags > 0 && m.ammo < WEAPONS[m.gun].mag));
  text("kits", m.kits);
  $("bHeal").classList.toggle("dim", !(m.kits > 0 && m.hp < RULES.hp));
  $("bHeal").classList.toggle("now", m.kits > 0 && m.hp <= 50);
  if (!m.dead) on("dead", false);
  else if (!$("dead").classList.contains("on")) { text("killer", v.foe?.name ?? ""); $("dead").classList.add("on", "fade"); }
  if (m.pick?.id !== G.item?.id) {
    G.item = m.pick;
    G.aimHold = 0;
    if (m.pick) {
      const h = scene.heading();
      const base = hasMotion() ? h.yaw : M.yaw;
      scene.showItem(m.pick.gun ?? m.pick.type, base + (m.pick.yaw * Math.PI) / 180, (m.pick.pitch * Math.PI) / 180, m.pick.at && horde.itemAt(m.pick.at));
      $("ptrI").setAttribute("href", m.pick.gun ? `#g-${m.pick.gun}` : ICON[m.pick.type]);
    } else scene.hideItem();
  }
  $("stage").classList.toggle("off", v.phase !== "playing" || !!m.dead || idle);
  if (v.phase === "playing" && !idle && !m.dead && !v.paused && scene.lowerTo === 1) scene.raise();
  drawPause();
}
function drawPause() {
  const v = view;
  const p = v?.paused, cut = !linked && !!net && !net.local;
  const open = running && (p || cut) && v.phase !== "over";
  on("pause", open && !v.resumeAt);
  if (!open || v.resumeAt) return;
  G.holding = false;
  setZoom(false);
  scene.cancel();
  const conn = cut || p.why === "conn";
  text("pTitle", conn ? "Conexão perdida" : "Pausado");
  text("pText", cut ? "Este celular está sem internet. Reconectando…"
    : p.why === "conn" ? `${p.by === "foe" ? v.foe.name : "Você"} caiu. A partida volta sozinha quando reconectar.`
      : `${p.by === "me" ? "Você" : v.foe.name} pausou. Sem pressa: o tempo está parado.`);
  $("bResume").style.display = conn ? "none" : "";
}

// ── ações ──
const canAct = () => running && view?.phase === "playing" && !["scan", "choose"].includes(view.horde?.phase) && !view.paused && !view.me.dead && linked;
function fire() {
  const t = performance.now();
  if (!canAct() || $("turn").classList.contains("on")) return;
  const W = WEAPONS[view.me.gun];
  if (scene.anim || view.me.reload || view.me.heal || t - G.lastFire < W.fireMs || t - G.swapAt < RULES.swapMs) return;
  G.lastFire = t;
  if (G.ammo <= 0) {
    play("dry");
    G.holding = false;
    if (view.me.mags > 0) reload();
    else toast(net.solo ? "Sem munição: troque para a pistola" : "Sem munição: procure um pente");
    return;
  }
  const n = G.n++;
  if (!net.send({ k: "shoot", n })) return;
  // No treino o servidor é local e já respondeu dentro do send.
  G.sent = Math.max(G.sent, view.me.shots) + (net.local ? 0 : 1);
  G.ammo = view.me.ammo - (G.sent - view.me.shots);
  const spread = vision.zoom > 1 ? 1 : W.spread;
  const drone = net.local ? scene.droneHit(spread) : null;
  const at = scene.heading();
  scene.fire(G.ammo === 0);
  play("shot", view.me.gun);
  buzz(W.holdMs === 110 ? 15 : 35);
  $("cross").style.setProperty("--g", W.fireMs > 400 ? "18px" : "11px");
  setTimeout(() => $("cross").style.setProperty("--g", "0px"), 90);
  drawAmmo();
  if (net.solo) return horde.shoot(n, view.me.gun);
  // Perto, médio, longe: só a escopeta liga para isso.
  const far = (m) => (m == null ? 1 : m < 3 ? 0 : m < 5 ? 1 : 2);
  if (drone) return void net.send({ k: "hit", n, zone: drone, far: far(scene.drone.dist) });
  const to = net;
  vision.shoot().then((r) => {
    if (net !== to) return;
    if (r.zone) net.send({ k: "hit", n, zone: r.zone, far: far(r.m) });
    else if (running) for (let i = W.spread > 2 ? 7 : 1; i--;) scene.hole(at, W.spread > 2 ? 0.16 : 0.02);
  });
}
function reload() {
  if (!canAct() || scene.anim) return;
  if (view.me.mags < 1) return toast(net.solo ? "Sem pentes: troque de arma" : "Sem pentes: procure um pela casa");
  if (G.ammo >= WEAPONS[view.me.gun].mag) return;
  net.send({ k: "reload" });
}
function heal() {
  if (!canAct() || scene.anim) return;
  if (view.me.hp >= RULES.hp) return toast("A vida já está cheia");
  if (view.me.kits < 1) return toast("Sem kit médico");
  net.send({ k: "heal" });
}
function swap() {
  if (!canAct() || view.me.heal) return;
  const to = nextGun();
  if (!to || performance.now() - G.swapAt < RULES.swapMs || !net.send({ k: "swap", to })) return;
  G.swapAt = performance.now();
  G.holding = false;
}
function scope() {
  if (!canAct() || scene.anim || !WEAPONS[view.me.gun].zoom) return;
  setZoom(vision.zoom === 1);
  play("scope");
}
function take() { if (canAct() && G.item) net.send({ k: "take", id: G.item.id }); }

const press = (id, fn, up) => {
  const el = $(id);
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); unlock(); el.setPointerCapture?.(e.pointerId); fn(e); });
  if (up) for (const k of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(k, up);
};
const startFire = () => { G.holding = true; $("bFire").classList.add("hit"); fire(); };
const stopFire = () => { G.holding = false; $("bFire").classList.remove("hit"); };
press("bFire", startFire, stopFire);
press("fireZone", startFire, stopFire);
press("bReload", reload);
press("bHeal", heal);
press("bSwap", swap);
press("bScope", scope);
press("ptr", take);
press("bPause", () => net?.send({ k: "pause" }));
$("bResume").onclick = () => net?.send({ k: "resume" });
$("bQuit").onclick = () => {
  if (net?.local) return goHome();
  if (linked && view?.phase !== "over") net.send({ k: "quit" });
  else goHome();
};
$("bScanNo").onclick = () => goHome();
$("bAgain").onclick = () => {
  unlock();
  if (net.local) { G.overAt = 0; on("over", false); }
  if (net.solo) { net.fresh(); return net.push(); }
  net.send({ k: "ready", on: !view.me.ready });
};
$("bBack").onclick = () => {
  if (net.local) return goHome();
  if (view.phase === "over") net.send({ k: "lobby" });
  toRoom();
};
// Toque longo, menu e zoom não podem roubar o tiro.
for (const ev of ["contextmenu", "selectstart", "gesturestart", "dblclick"]) $("stage").addEventListener(ev, (e) => e.preventDefault());
document.addEventListener("touchmove", (e) => { if (screen_ === "game" && !e.target.closest("#over")) e.preventDefault(); }, { passive: false });
// Sem giroscópio (computador): arrastar olha em volta, e o teclado joga.
let drag = null;
$("hud").addEventListener("pointerdown", (e) => { if (e.target === $("hud")) drag = [e.clientX, e.clientY]; });
addEventListener("pointermove", (e) => {
  if (!drag || hasMotion()) return;
  M.yaw += (e.clientX - drag[0]) * 0.004;
  M.pitch = Math.max(-1.2, Math.min(1.2, M.pitch + (e.clientY - drag[1]) * 0.004));
  drag = [e.clientX, e.clientY];
});
addEventListener("pointerup", () => (drag = null));
const held = new Set();
addEventListener("keydown", (e) => {
  if (screen_ !== "game" || e.repeat) return;
  held.add(e.code);
  if (e.code === "Space") { e.preventDefault(); startFire(); }
  if (e.code === "KeyR") reload();
  if (e.code === "KeyH") heal();
  if (e.code === "KeyE") take();
  if (e.code === "KeyQ") swap();
  if (e.code === "KeyF") scope();
  if (e.code === "KeyP") net?.send({ k: view?.paused ? "resume" : "pause" });
});
addEventListener("keyup", (e) => { held.delete(e.code); if (e.code === "Space") stopFire(); });

// ── o drone do treino ──
function moveDrone(fresh = false) {
  const h = scene.heading();
  const yaw = h.yaw + (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * (fresh ? 0.9 : 0.5));
  scene.drone.dist = 2.2 + Math.random() * 3.6;
  scene.droneTo(yaw, 0.02 + Math.random() * 0.28, fresh);
  G.droneAt = performance.now() + 4200 + Math.random() * 2500;
}

// ── ciclo de vida da partida ──
let lock = null;
async function awake() {
  try { if (running && !document.hidden) lock = await navigator.wakeLock?.request("screen"); } catch { /* bateria fraca */ }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden && running && net?.solo && canAct()) net.send({ k: "pause" });
  if (document.hidden || !running) return;
  awake();
  const t = vision.stream?.getVideoTracks()[0];
  if (!t || t.readyState !== "live") vision.openCamera().catch((e) => tip(explain(e)[0]));
  else vision.video.play().catch(() => {});
});

let raf = 0, lastT = 0, lastSec = null, lastHeart = 0;
function startGame() {
  running = true;
  G.overAt = 0; G.item = null; lastSec = null; G.holding = false;
  G.sent = view.me.shots;
  for (const id of ["dead", "over", "pause", "call", "toast", "turn"]) on(id, false);
  $("dead").classList.remove("fade");
  $("over").classList.remove("lost");
  setZoom(false);
  scene.lower = scene.lowerTo = 1;
  scene.anim = null;
  scene.drone.visible = false;
  scene.hideItem();
  show("game");
  layout();
  if (net.solo) horde.enter();
  else vision.run(true);
  awake();
  lastT = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
}
function stopGame() {
  running = false;
  setZoom(false);
  cancelAnimationFrame(raf);
  vision.run(false);
  horde?.leave();
  lock?.release?.().catch(() => {});
  lock = null;
  on("over", false);
}
function toRoom() {
  stopGame();
  vision.closeCamera();
  show("room");
  drawRoom();
}

function frame(t) {
  if (!running) return;
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - lastT) / 1000);
  lastT = t;
  const v = view, T = now();
  for (const [k, x, y] of [["ArrowLeft", 1, 0], ["ArrowRight", -1, 0], ["ArrowUp", 0, 1], ["ArrowDown", 0, -1]]) {
    if (held.has(k)) { M.yaw += x * dt * 1.4; M.pitch += y * dt; }
  }
  updateLook(dt);
  if (vision.light) scene.ambient(...vision.light);
  if (net.solo) horde.frame(dt, t, !!v.paused);
  scene.render(dt);
  if (!running) return;

  // contagens
  let target = null, label = "";
  if (v.resumeAt) { target = v.resumeAt; label = "a partida vai voltar"; }
  else if (v.phase === "countdown" && !v.paused) { target = v.startsAt; label = net.local ? "o drone está chegando" : "Esconda-se!"; }
  if (target) {
    const s = Math.max(0, Math.ceil((target - T) / 1000));
    if (s > 0 && s !== lastSec) { lastSec = s; call(s, label, 0, false); if (s <= 3 || v.phase === "countdown") play("beep"); }
    if (s === 0 && lastSec !== null) { lastSec = null; on("call", false); }
  } else if (lastSec !== null) { lastSec = null; if (!$("call").classList.contains("word")) on("call", false); }

  if (v.phase === "playing") {
    const frozen = v.paused ? v.paused.at : T;
    const left = v.sudden ? 0 : Math.max(0, Math.ceil((v.endsAt - frozen) / 1000));
    if (!v.horde) text("clock", v.sudden ? "súbita" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`);
    $("clock").classList.toggle("hot", !v.horde && (v.sudden || left <= 30));
    if (v.me.dead) text("respawn", Math.max(1, Math.ceil((v.me.dead - frozen) / 1000)));
    if (v.me.hp <= 30 && !v.me.dead && !v.paused && t - lastHeart > 900) { lastHeart = t; play("heart"); }
    const auto = WEAPONS[v.me.gun].holdMs;
    if (G.holding && auto && t - G.lastFire >= auto) fire();
    aimAndItems(dt);
    if (net.local && !net.solo && !v.paused) {
      if (!scene.drone.visible && !v.foe.dead) moveDrone(true);
      else if (scene.drone.visible && t > G.droneAt) moveDrone();
    }
  } else if (v.phase === "over") scene.lowerTo = 1;
}
function aimAndItems(dt) {
  const v = view;
  const seen = vision.last && performance.now() - vision.last.at < 350 ? vision.last.zone : null;
  const locked = net.solo ? canAct() && horde.aimed() : !!seen || (net.local && !!scene.droneHit(vision.zoom > 1 ? 1 : WEAPONS[v.me.gun].spread));
  $("cross").classList.toggle("lock", locked);
  const ring = $("ring");
  const busy = v.me.reload || v.me.heal;
  const act = canAct();
  if (G.item && act) {
    const p = scene.project(scene.item);
    const near = p.ang < 0.12;
    G.aimHold = near ? G.aimHold + dt : Math.max(0, G.aimHold - dt * 2);
    if (G.aimHold > 0.55) { G.aimHold = 0; take(); }
    const off = !p.front || p.x < 0.06 || p.x > 0.94 || p.y < 0.1 || p.y > 0.9;
    const el = $("ptr");
    el.style.display = "grid";
    const w = $("stage").clientWidth, h = $("stage").clientHeight;
    if (off) {
      const a = Math.atan2(-p.up, Math.sin(p.side) || 0.001) * (p.front ? 1 : 0);
      const dir = p.side > 0 ? 1 : -1;
      const ang = p.front ? a : dir > 0 ? 0 : Math.PI;
      el.style.left = `${w / 2 + Math.cos(ang) * w * 0.3}px`;
      el.style.top = `${h / 2 + Math.sin(ang) * h * 0.3}px`;
      el.style.setProperty("--a", `${ang}rad`);
      el.style.opacity = 1;
    } else {
      // Na tela: o próprio item é o alvo; o botão fica invisível em cima dele.
      el.style.left = `${p.x * w}px`;
      el.style.top = `${p.y * h}px`;
      el.style.opacity = 0;
    }
  } else $("ptr").style.display = "none";
  let k = 0, green = false;
  if (busy && v.me.heal) { k = 1 - (v.me.heal - now()) / RULES.healMs; green = true; }
  else if (busy) k = 1 - (v.me.reload - now()) / reloadMs();
  else if (G.aimHold > 0) k = G.aimHold / 0.55;
  ring.style.opacity = k > 0 && !v.paused ? 1 : 0;
  ring.style.setProperty("--o", 276.5 * (1 - Math.min(1, Math.max(0, k))));
  ring.classList.toggle("heal", green);
}

// ── fim ──
function drawOver() {
  const v = view;
  if (!running || v?.phase !== "over" || !v.foe) return;
  const first = !$("over").classList.contains("on");
  $("over").classList.toggle("solo", !!v.horde);
  if (v.horde) return first && hordeOver(v);
  const won = v.winner === "me";
  if (first) {
    play(won ? "win" : "lose");
    buzz(won ? [60, 50, 60, 50, 200] : 300);
    on("dead", false);
    on("toast", false);
  }
  $("over").classList.toggle("lost", !won);
  on("over", true);
  text("oTitle", v.draw ? "Empate" : won ? "Vitória" : "Derrota");
  const total = v.me.wins + v.foe.wins;
  text("oSub", net.local ? "Treino contra o drone" : `Duelo até ${v.opts.goal}${total > 1 ? `. No placar geral, ${v.me.name} ${v.me.wins} × ${v.foe.wins} ${v.foe.name}` : ""}`);
  text("oMe", v.me.kills); text("oFoe", v.foe.kills);
  text("oMeN", v.me.name); text("oFoeN", v.foe.name);
  document.querySelector(".t.me").classList.toggle("win", won);
  document.querySelector(".t.foe").classList.toggle("win", v.winner === "foe");
  const pct = (p) => (p.shots ? `${Math.round((100 * p.hits) / p.shots)}%` : "–");
  $("oStats").replaceChildren(...[["Pontaria", pct], ["Na cabeça", (p) => p.heads], ["Dano causado", (p) => p.dmg]].map(([l, f]) => {
    const tr = document.createElement("tr");
    for (const [tag, val] of [["td", f(v.me)], ["th", l], ["td", f(v.foe)]]) {
      const c = document.createElement(tag);
      c.textContent = val;
      tr.append(c);
    }
    return tr;
  }));
  const loser = won ? v.foe.name : v.me.name;
  text("oBetTxt", v.opts.bet && !v.draw ? `${loser} ${v.opts.bet}` : "");
  text("bBack", net.local ? "Sair" : "Voltar à sala");
  text("bAgain", net.local ? "Treinar de novo" : v.me.ready ? `Esperando ${v.foe.name}` : v.foe.ready ? "Aceitar revanche" : "Revanche");
  $("bAgain").classList.toggle("on", v.me.ready);
  $("bAgain").style.fontSize = net.local || v.me.ready || v.foe.ready ? "23px" : "";
}

function hordeOver(v) {
  const H = v.horde, p = v.me, { beat, old } = horde.record(H);
  play(beat ? "win" : "lose");
  $("over").classList.add("lost");
  on("dead", false);
  on("over", true);
  text("oTitle", beat ? "Novo recorde" : "Te pegaram");
  text("oSub", beat && old.score ? `O anterior era ${pontos(old.score)}` : beat || !old.score ? "" : `Seu recorde: ${pontos(old.score)}, na horda ${old.wave}`);
  text("oMe", pontos(H.score)); text("oMeN", "pontos");
  text("oFoe", H.wave); text("oFoeN", "horda");
  document.querySelector(".t.me").classList.add("win");
  document.querySelector(".t.foe").classList.add("win");
  $("oStats").replaceChildren(...[["Eliminados", H.kills], ["Baratas esmagadas", H.bugs], ["Eliminados na cabeça", H.heads], ["Maior sequência", H.best],
    ["Pontaria", p.shots ? `${Math.round((100 * p.hits) / p.shots)}%` : "–"]].map(([l, n]) => {
    const tr = document.createElement("tr"), th = document.createElement("th"), td = document.createElement("td");
    th.textContent = l; td.textContent = n;
    tr.append(th, td);
    return tr;
  }));
  text("oBetTxt", "");
  text("bBack", "Sair"); text("bAgain", "Jogar de novo");
  $("bAgain").classList.remove("on");
  $("bAgain").style.fontSize = "23px";
}

layout();
if (["localhost", "127.0.0.1"].includes(location.hostname)) window.__duelo = { G, M, vision, get view() { return view; }, get scene() { return scene; }, get net() { return net; }, get horde() { return horde; } };
