/**
 * Duelo em Casa: as regras do jogo, e só elas.
 *
 * Funções puras sobre um estado JSON. O relógio entra sempre pelo parâmetro
 * `now` (ms); quem chama é `room.ts` no servidor e `net.js` no modo treino,
 * então os dois modos jogam exatamente com as mesmas regras.
 */

export const meta = { game: "Duelo em Casa", minPlayers: 2, maxPlayers: 2 };

export const RULES = {
  hp: 100,
  kits: 1,
  maxKits: 2,
  pendMs: 1500,
  swapMs: 450,
  healMs: 2400,
  heal: 50,
  respawnMs: 6000,
  shieldMs: 3000,
  pickMs: 16000,
  resumeMs: 3000,
};

/**
 * As armas. `fireMs` é o intervalo mínimo entre tiros; `holdMs`, o ritmo com o
 * dedo no gatilho (0: um tiro por toque). `spread` multiplica a folga da mira.
 * Dano em lista depende da distância até o alvo: [perto, médio, longe].
 */
export const WEAPONS = {
  pistol: {
    name: "Pistola", um: "uma pistola", mag: 17, mags: 2, maxMags: 5,
    fireMs: 205, holdMs: 260, reloadMs: 1700, spread: 1,
    dmg: { head: 50, body: 25, limb: 15 },
  },
  smg: {
    name: "Submetralhadora", um: "uma submetralhadora", mag: 30, mags: 2, maxMags: 4,
    fireMs: 110, holdMs: 110, reloadMs: 2000, spread: 1,
    dmg: { head: 22, body: 13, limb: 8 },
    note: "Segure para soltar a rajada. Fraca por tiro, 30 no pente.",
  },
  shotgun: {
    name: "Escopeta", um: "uma escopeta", mag: 6, mags: 2, maxMags: 4,
    fireMs: 900, holdMs: 950, reloadMs: 2600, spread: 2.2,
    dmg: { head: [100, 60, 20], body: [80, 45, 15], limb: [50, 28, 10] },
    note: "Devasta até uns 3 metros e perdoa a pontaria. De longe, só faz cócegas.",
  },
  sniper: {
    name: "Rifle", um: "um rifle", mag: 5, mags: 2, maxMags: 4,
    fireMs: 1400, holdMs: 0, reloadMs: 2400, spread: 0.6, zoom: 2.5,
    dmg: { head: 100, body: 75, limb: 45 },
    note: "Luneta que aproxima a câmera. Na cabeça elimina de uma vez, mas é lento.",
  },
  revolver: {
    name: "Revólver", um: "um revólver", mag: 6, mags: 3, maxMags: 5,
    fireMs: 430, holdMs: 0, reloadMs: 2200, spread: 1,
    dmg: { head: 90, body: 45, limb: 28 },
    note: "Seis tiros pesados: três no corpo eliminam. Cada um conta.",
  },
};
/** As que se escolhem na sala; a pistola vai sempre junto. */
export const MAINS = Object.keys(WEAPONS).filter((k) => k !== "pistol");
const isGun = (k) => typeof k === "string" && Object.hasOwn(WEAPONS, k);
const FIRE_SLACK = 120; // a rede junta tiros que saíram separados

export const OPTIONS = {
  goal: [1, 3, 5, 10],
  time: [3, 5, 10],
  hide: [5, 10, 20],
};

const clone = (s) => JSON.parse(JSON.stringify(s));
const other = (s, id) => s.order.find((p) => p !== id) ?? null;

/** Sorteio determinístico, com a semente guardada no estado. */
function rnd(s) {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0;
  return s.seed / 4294967296;
}

function emit(s, e) {
  s.evn += 1;
  s.ev.push({ n: s.evn, ...e });
}

const fullGun = (k, mags = 0) => ({ ammo: WEAPONS[k].mag, mags: Math.max(mags, WEAPONS[k].mags) });

/** Zera o que vale para uma vida (nascer ou renascer). */
function freshLife(p) {
  Object.assign(p, { hp: RULES.hp, armor: 0, dead: 0, shield: 0, heal: 0, reload: 0, last: 0, swapAt: 0 });
  const keys = p.all ? [...MAINS, "pistol"] : [...new Set([p.load, "pistol"])];
  p.guns = Object.fromEntries(keys.map((k) => [k, fullGun(k, p.guns?.[k]?.mags)]));
  p.gun = p.load;
  p.kits = Math.max(p.kits ?? 0, RULES.kits);
}

function freshMatch(p) {
  p.guns = {};
  p.kits = 0;
  freshLife(p);
  Object.assign(p, {
    kills: 0, deaths: 0, shots: 0, hits: 0, heads: 0, dmg: 0,
    pend: {}, pick: null, nextPick: 0,
  });
}

export function create(seed) {
  return {
    v: 1, phase: "lobby", order: [], players: {},
    opts: { goal: 3, time: 5, hide: 10, bet: "" },
    startsAt: 0, endsAt: 0, sudden: false, paused: null, resumeAt: 0,
    winner: null, draw: false, seed: seed >>> 0, ev: [], evn: 0,
  };
}

export const cleanName = (n) =>
  String(n ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, "").trim().slice(0, 14);

/** Entrar na sala. Devolve o novo estado, ou null se ela já está cheia. */
export function join(state, id, name, now) {
  const s = clone(state);
  s.ev = [];
  if (!s.players[id]) {
    if (s.order.length >= meta.maxPlayers) {
      // Uma cadeira só troca de dono fora da partida e se o dono saiu.
      const gone = s.order.find((p) => !s.players[p].on);
      if (!gone || (s.phase !== "lobby" && s.phase !== "over")) return null;
      s.order = s.order.filter((p) => p !== gone);
      delete s.players[gone];
      if (s.phase === "over") s.phase = "lobby";
    }
    s.order.push(id);
    s.players[id] = { name: "", ready: false, on: true, wins: 0, load: "smg", all: false };
    freshMatch(s.players[id]);
  }
  const p = s.players[id];
  p.on = true;
  p.name = cleanName(name) || p.name || `Jogador ${s.order.indexOf(id) + 1}`;
  if (s.paused?.why === "conn" && !s.resumeAt && s.order.every((q) => s.players[q].on)) {
    s.resumeAt = now + RULES.resumeMs;
  }
  return s;
}

/** A conexão caiu. No meio da partida o jogo pausa em vez de punir. */
export function leave(state, id, now) {
  const s = clone(state);
  s.ev = [];
  const p = s.players[id];
  if (!p) return s;
  p.on = false;
  p.ready = false;
  if (s.phase === "countdown" || s.phase === "playing") {
    if (!s.paused) s.paused = { by: id, at: now, why: "conn" };
    else s.paused.why = "conn";
    s.resumeAt = 0;
  }
  return s;
}

const isInt = (x) => Number.isInteger(x);
const no = (error) => ({ ok: false, error });
const OK = { ok: true };

export function validateAction(s, id, a, now = 0) {
  const p = s?.players?.[id];
  if (!p) return no("fora da sala");
  if (!a || typeof a !== "object") return no("ação inválida");
  const live = s.phase === "playing" && !s.paused;
  const alive = live && !p.dead;
  const W = WEAPONS[p.gun], g = p.guns[p.gun];
  switch (a.k) {
    case "name":
      return cleanName(a.name) ? OK : no("nome vazio");
    case "opts": {
      if (s.phase !== "lobby" && s.phase !== "over") return no("partida em andamento");
      for (const k of ["goal", "time", "hide"]) {
        if (k in a && !OPTIONS[k].includes(a[k])) return no("opção inválida");
      }
      if ("bet" in a && typeof a.bet !== "string") return no("aposta inválida");
      return OK;
    }
    case "ready":
      return s.phase === "lobby" || s.phase === "over" ? OK : no("partida em andamento");
    case "lobby":
      return s.phase === "over" ? OK : no("a partida não terminou");
    case "shoot":
      if (!alive) return no("agora não");
      if (!isInt(a.n) || a.n < 0) return no("tiro inválido");
      if (p.reload || p.heal) return no("mãos ocupadas");
      if (g.ammo < 1) return no("sem munição");
      if (p.last - now > FIRE_SLACK || now - p.swapAt < RULES.swapMs * 0.6) return no("rápido demais");
      return a.n in p.pend ? no("tiro repetido") : OK;
    case "hit": {
      // Quem morreu com a bala no ar ainda acerta.
      if (!live) return no("agora não");
      if (!Object.hasOwn(WEAPONS.pistol.dmg, a.zone)) return no("zona inválida");
      if ("far" in a && ![0, 1, 2].includes(a.far)) return no("distância inválida");
      if (!isInt(a.n) || !Object.hasOwn(p.pend, a.n)) return no("tiro desconhecido");
      if (now - p.pend[a.n].at > RULES.pendMs) return no("tiro velho");
      return other(s, id) ? OK : no("sem adversário");
    }
    case "reload":
      if (!alive || p.reload || p.heal) return no("agora não");
      return g.mags > 0 && g.ammo < W.mag ? OK : no("sem pente");
    case "swap":
      if (!alive || p.heal) return no("agora não");
      return isGun(a.to) && a.to !== p.gun && Object.hasOwn(p.guns, a.to) ? OK : no("você não tem essa arma");
    case "load":
      return isGun(a.gun) ? OK : no("arma desconhecida");
    case "heal":
      if (!alive || p.reload || p.heal) return no("agora não");
      return p.kits > 0 && p.hp < RULES.hp ? OK : no("sem kit");
    case "take":
      return alive && p.pick && p.pick.id === a.id ? OK : no("item sumiu");
    case "pause":
      return (s.phase === "playing" || s.phase === "countdown") && (!s.paused || s.resumeAt) ? OK : no("agora não");
    case "resume":
      if (!s.paused || s.resumeAt) return no("não está pausado");
      return s.order.every((q) => s.players[q].on) ? OK : no("o outro celular está desconectado");
    case "quit":
      return s.phase === "playing" || s.phase === "countdown" ? OK : no("agora não");
    default:
      return no("ação desconhecida");
  }
}

function finish(s, winner) {
  s.phase = "over";
  s.winner = winner;
  s.draw = !winner;
  s.paused = null;
  s.resumeAt = 0;
  if (winner) s.players[winner].wins += 1;
  for (const id of s.order) {
    const p = s.players[id];
    Object.assign(p, { ready: false, pend: {}, pick: null, nextPick: 0, heal: 0, reload: 0 });
  }
  emit(s, { t: "over", by: winner });
}

function damage(s, by, to, zone, gun, far, now) {
  const p = s.players[by];
  const q = s.players[to];
  if (q.dead) return;
  if (q.shield > now) {
    emit(s, { t: "block", by, to });
    return;
  }
  let d = WEAPONS[gun].dmg[zone];
  if (Array.isArray(d)) d = d[far];
  p.hits += 1;
  if (zone === "head") p.heads += 1;
  p.dmg += Math.min(d, q.hp + q.armor);
  const shown = d;
  const soak = Math.min(q.armor, d);
  q.armor -= soak;
  d -= soak;
  q.hp = Math.max(0, q.hp - d);
  q.heal = 0; // levar tiro interrompe o curativo
  emit(s, { t: "hit", by, to, zone, gun, dmg: shown, kill: q.hp === 0 });
  if (q.hp > 0) return;
  p.kills += 1;
  q.deaths += 1;
  Object.assign(q, { dead: now + RULES.respawnMs, reload: 0, heal: 0, pick: null });
  if (p.kills >= s.opts.goal || s.sudden) finish(s, by);
}

export function applyAction(state, id, a, now = 0) {
  const s = clone(state);
  s.ev = [];
  const p = s.players[id];
  switch (a.k) {
    case "name":
      p.name = cleanName(a.name);
      break;
    case "opts":
      for (const k of ["goal", "time", "hide"]) if (k in a) s.opts[k] = a[k];
      if ("bet" in a) s.opts.bet = a.bet.replace(/\s+/g, " ").trim().slice(0, 60);
      break;
    case "ready": {
      p.ready = a.on !== false;
      const all = s.order.length === 2 && s.order.every((q) => s.players[q].ready && s.players[q].on);
      if (all) {
        for (const q of s.order) freshMatch(s.players[q]);
        Object.assign(s, {
          phase: "countdown", startsAt: now + s.opts.hide * 1000, endsAt: 0,
          sudden: false, winner: null, draw: false, paused: null, resumeAt: 0,
        });
        emit(s, { t: "countdown" });
      }
      break;
    }
    case "lobby":
      s.phase = "lobby";
      break;
    case "shoot":
      p.guns[p.gun].ammo -= 1;
      p.shots += 1;
      p.last = Math.max(p.last, now) + WEAPONS[p.gun].fireMs * 0.85;
      for (const n of Object.keys(p.pend)) if (now - p.pend[n].at > RULES.pendMs) delete p.pend[n];
      p.pend[a.n] = { at: now, gun: p.gun };
      emit(s, { t: "shot", by: id, gun: p.gun });
      break;
    case "hit": {
      const { gun } = p.pend[a.n];
      delete p.pend[a.n];
      damage(s, id, other(s, id), a.zone, gun, a.far ?? 1, now);
      break;
    }
    case "swap":
      Object.assign(p, { gun: a.to, reload: 0, swapAt: now, last: 0 });
      break;
    case "load":
      p.load = a.gun;
      // Antes da partida já aparece na mão; no meio dela, só na próxima vida.
      if (s.phase === "lobby" || s.phase === "over") freshLife(p);
      break;
    case "reload":
      p.reload = now + WEAPONS[p.gun].reloadMs;
      emit(s, { t: "reload", by: id });
      break;
    case "heal":
      p.heal = now + RULES.healMs;
      emit(s, { t: "heal", by: id });
      break;
    case "take": {
      const { type: kind, gun } = p.pick;
      if (kind === "mag") for (const k in p.guns) p.guns[k].mags = Math.min(WEAPONS[k].maxMags, p.guns[k].mags + 1);
      if (kind === "gun") {
        // A achada toma o lugar da principal até o fim desta vida.
        p.guns = { [gun]: fullGun(gun), pistol: p.guns.pistol };
        Object.assign(p, { gun, reload: 0, swapAt: now, last: 0 });
      }
      if (kind === "kit") p.kits = Math.min(RULES.maxKits, p.kits + 1);
      if (kind === "vest") p.armor = 50;
      p.pick = null;
      p.nextPick = now + 9000 + rnd(s) * 9000;
      emit(s, { t: "take", by: id, type: kind, ...(gun && { gun }) });
      break;
    }
    case "pause":
      // Também segura uma volta já em contagem, sem perder o início da pausa.
      s.paused = { by: id, at: s.paused?.at ?? now, why: "user" };
      s.resumeAt = 0;
      break;
    case "resume":
      s.resumeAt = now + RULES.resumeMs;
      break;
    case "quit":
      finish(s, other(s, id));
      s.ev[s.ev.length - 1].quit = id;
      break;
  }
  return s;
}

/** Depois de uma pausa, todo relógio anda para a frente o tempo pausado. */
function shift(s, by) {
  for (const k of ["startsAt", "endsAt"]) if (s[k]) s[k] += by;
  for (const id of s.order) {
    const p = s.players[id];
    for (const k of ["dead", "shield", "heal", "reload", "nextPick"]) if (p[k]) p[k] += by;
    if (p.pick) p.pick.until += by;
  }
}

/** Faz o tempo passar até `now`. Devolve o mesmo objeto se nada venceu. */
export function tick(state, now) {
  const due = nextWake(state);
  if (due === null || due > now) return state;
  const s = clone(state);
  s.ev = [];
  if (s.paused) {
    if (!s.resumeAt || s.resumeAt > now) return s;
    shift(s, now - s.paused.at);
    s.paused = null;
    s.resumeAt = 0;
    emit(s, { t: "resumed" });
    return s;
  }
  if (s.phase === "countdown" && s.startsAt <= now) {
    s.phase = "playing";
    s.endsAt = now + s.opts.time * 60000;
    for (const id of s.order) s.players[id].nextPick = now + 7000 + rnd(s) * 6000;
    emit(s, { t: "go" });
  }
  if (s.phase !== "playing") return s;
  for (const id of s.order) {
    const p = s.players[id];
    if (p.reload && p.reload <= now) {
      p.reload = 0;
      p.guns[p.gun].mags -= 1;
      p.guns[p.gun].ammo = WEAPONS[p.gun].mag;
      emit(s, { t: "reloaded", by: id });
    }
    if (p.heal && p.heal <= now) {
      p.heal = 0;
      p.kits -= 1;
      p.hp = Math.min(RULES.hp, p.hp + RULES.heal);
      emit(s, { t: "healed", by: id });
    }
    if (p.dead && p.dead <= now) {
      freshLife(p);
      p.shield = now + RULES.shieldMs;
      p.nextPick = now + 8000;
      emit(s, { t: "spawn", by: id });
    }
    if (p.shield && p.shield <= now) p.shield = 0;
    if (p.pick && p.pick.until <= now) {
      p.pick = null;
      p.nextPick = now + 5000 + rnd(s) * 6000;
    }
    if (p.nextPick && p.nextPick <= now && !p.pick && !p.dead) {
      const r = rnd(s);
      const dry = !Object.values(p.guns).some((g) => g.mags > 0);
      const type = dry || r < 0.35 ? "mag" : r < 0.6 ? "kit" : r < 0.75 || p.all ? "vest" : "gun";
      const others = MAINS.filter((k) => !p.guns[k]);
      const gun = type === "gun" ? others[Math.floor(rnd(s) * others.length)] : null;
      const side = rnd(s) < 0.5 ? -1 : 1;
      p.pick = {
        id: s.evn + 1, type, ...(gun && { gun }),
        yaw: side * (50 + rnd(s) * 110), pitch: -18 + rnd(s) * 14,
        until: now + RULES.pickMs,
      };
      p.nextPick = 0;
      emit(s, { t: "pick", by: id, type, ...(gun && { gun }) });
    }
  }
  if (!s.sudden && s.endsAt <= now) {
    const [a, b] = s.order;
    const d = s.players[a].kills - s.players[b].kills;
    if (d) finish(s, d > 0 ? a : b);
    else {
      s.sudden = true;
      s.endsAt = 0;
      emit(s, { t: "sudden" });
    }
  }
  return s;
}

/** Quando o próximo relógio vence (ms), ou null se nada está correndo. */
export function nextWake(s) {
  if (s.paused) return s.resumeAt || null;
  if (s.phase === "countdown") return s.startsAt;
  if (s.phase !== "playing") return null;
  const t = [s.endsAt];
  for (const id of s.order) {
    const p = s.players[id];
    t.push(p.reload, p.heal, p.dead, p.shield, p.pick?.until ?? 0);
    if (!p.dead && !p.pick) t.push(p.nextPick);
  }
  const live = t.filter((x) => x > 0);
  return live.length ? Math.min(...live) : null;
}

/** O que `id` pode ver. O id do outro nunca sai daqui: ele é a chave da cadeira. */
export function viewFor(s, id) {
  const me = s.players[id];
  const foeId = other(s, id);
  const foe = foeId ? s.players[foeId] : null;
  const who = (x) => (x == null ? null : x === id ? "me" : "foe");
  const over = s.phase === "over";
  const stats = (p) => ({
    kills: p.kills, deaths: p.deaths, shots: p.shots, hits: p.hits, heads: p.heads, dmg: p.dmg,
  });
  const { pend: _pend, last: _last, nextPick: _next, swapAt: _swap, ...mine } = me;
  return {
    phase: s.phase, opts: s.opts, startsAt: s.startsAt, endsAt: s.endsAt, sudden: s.sudden,
    paused: s.paused ? { by: who(s.paused.by), why: s.paused.why, at: s.paused.at } : null,
    resumeAt: s.resumeAt, winner: who(s.winner), draw: s.draw, host: s.order[0] === id,
    me: { ...mine, ...me.guns[me.gun], ...stats(me) },
    foe: foe && {
      name: foe.name, ready: foe.ready, on: foe.on, wins: foe.wins, kills: foe.kills,
      dead: foe.dead, shield: foe.shield, ...(over ? stats(foe) : {}),
    },
    ev: s.ev
      .filter((e) => !((e.t === "pick" || e.t === "take" || e.t === "healed") && e.by !== id))
      .map((e) => ({
        ...e,
        ...("by" in e ? { by: who(e.by) } : {}),
        ...("to" in e ? { to: who(e.to) } : {}),
        ...("quit" in e ? { quit: who(e.quit) } : {}),
      })),
  };
}

export function setup(players, now = 0) {
  let s = create(players.length * 7919 + 17);
  for (const id of players) s = join(s, id, "", now) ?? s;
  return s;
}

export function isGameOver(s) {
  return s.phase === "over" ? { over: true, winner: s.winner } : { over: false };
}
