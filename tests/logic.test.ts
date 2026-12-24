import { describe, expect, it } from "vitest";

import * as L from "../src/logic.js";

const A = "a".repeat(16);
const B = "b".repeat(16);
type S = any;

function act(s: S, id: string, a: unknown, now: number): S {
  s = L.tick(s, now);
  const v = L.validateAction(s, id, a, now) as any;
  if (!v.ok) throw new Error(v.error);
  return L.applyAction(s, id, a, now);
}
function started(opts = {}): S {
  let s: S = L.create(42);
  s = L.join(s, A, "Ana", 0);
  s = L.join(s, B, "Beto", 0);
  s = act(s, A, { k: "opts", hide: 5, ...opts }, 0);
  s = act(s, A, { k: "ready" }, 0);
  s = act(s, B, { k: "ready" }, 0);
  expect(s.phase).toBe("countdown");
  s = L.tick(s, 5000);
  // Os testes de base são com a pistola; as outras têm os seus, abaixo.
  for (const p of [A, B]) s = act(s, p, { k: "swap", to: "pistol" }, 5000);
  return s;
}
/** Como `started`, mas com `gun` na mão de A. */
function armed(gun: string, opts = {}): S {
  let s = started(opts);
  s.players[A].load = gun;
  s.players[A].guns = { [gun]: { ammo: (L.WEAPONS as any)[gun].mag, mags: 2 }, pistol: { ammo: 17, mags: 2 } };
  return act(s, A, { k: "swap", to: gun }, 5000);
}
let n = 0;
function shoot(s: S, id: string, zone: string, now: number, more = {}): S {
  n += 1;
  s = act(s, id, { k: "shoot", n }, now);
  return act(s, id, { k: "hit", n, zone, ...more }, now + 50);
}

describe("duelo", () => {
  it("quatro tiros no corpo eliminam e o alvo renasce protegido", () => {
    let s = started();
    for (let i = 0; i < 4; i++) s = shoot(s, A, "body", 6000 + i * 300);
    expect(s.players[B].hp).toBe(0);
    expect(s.players[A].kills).toBe(1);
    expect(s.phase).toBe("playing");
    expect(L.validateAction(s, B, { k: "shoot", n: 1 }, 7100).ok).toBe(false);
    s = L.tick(s, 13200);
    expect(s.players[B].hp).toBe(100);
    expect(s.players[B].gun).toBe("smg"); // renasce com a principal na mão
    s = shoot(s, A, "head", 13300);
    expect(s.players[B].hp).toBe(100);
    s = shoot(s, A, "head", 17000);
    expect(s.players[B].hp).toBe(50);
  });

  it("dois tiros na cabeça eliminam, e a meta encerra a partida", () => {
    let s = started({ goal: 1 });
    s = shoot(s, B, "head", 6000);
    s = shoot(s, B, "head", 6300);
    expect(s.phase).toBe("over");
    expect(s.winner).toBe(B);
    expect((L.viewFor(s, A) as any).winner).toBe("foe");
    expect(s.players[B].wins).toBe(1);
  });

  it("recusa acerto sem tiro, tiro repetido, rajada impossível e pente vazio", () => {
    let s = started();
    const bad = (a: unknown, t: number) => expect(L.validateAction(s, A, a, t).ok).toBe(false);
    bad({ k: "hit", n: 99, zone: "head" }, 6000);
    s = act(s, A, { k: "shoot", n: 500 }, 6000);
    bad({ k: "shoot", n: 501 }, 6050);
    bad({ k: "hit", n: 500, zone: "toString" }, 6050);
    bad({ k: "hit", n: 500, zone: "head" }, 9000);
    s = act(s, A, { k: "hit", n: 500, zone: "limb" }, 6100);
    bad({ k: "hit", n: 500, zone: "limb" }, 6150);
    for (let i = 0; i < 16; i++) s = act(s, A, { k: "shoot", n: 600 + i }, 6400 + i * 200);
    bad({ k: "shoot", n: 700 }, 12000);
    s = act(s, A, { k: "reload" }, 12000);
    s = L.tick(s, 13800);
    expect(s.players[A].guns.pistol).toEqual({ ammo: 17, mags: 1 });
  });

  it("curativo devolve vida e é interrompido por um tiro", () => {
    let s = started();
    s = shoot(s, A, "head", 6000);
    s = act(s, B, { k: "heal" }, 6500);
    s = shoot(s, A, "limb", 7000);
    s = L.tick(s, 9500);
    expect(s.players[B].hp).toBe(35);
    s = act(s, B, { k: "heal" }, 9600);
    s = L.tick(s, 12100);
    expect(s.players[B].hp).toBe(85);
    expect(s.players[B].kits).toBe(0);
  });

  it("a pausa congela os relógios", () => {
    let s = started({ time: 3 });
    const end = s.endsAt;
    s = act(s, B, { k: "pause" }, 10000);
    s = L.tick(s, 500000);
    expect(s.phase).toBe("playing");
    expect(L.validateAction(s, A, { k: "shoot", n: 1 }, 500000).ok).toBe(false);
    s = act(s, A, { k: "resume" }, 500000);
    s = L.tick(s, 503000);
    expect(s.paused).toBe(null);
    expect(s.endsAt).toBe(end + 493000);
  });

  it("queda de conexão pausa e a volta retoma sozinha", () => {
    let s = started();
    s = L.leave(s, B, 8000);
    expect(s.paused.why).toBe("conn");
    expect(L.validateAction(s, A, { k: "resume" }, 9000).ok).toBe(false);
    s = L.join(s, B, "", 20000);
    s = L.tick(s, 23000);
    expect(s.paused).toBe(null);
    expect(s.players[B].name).toBe("Beto");
  });

  it("quem volta pode segurar a contagem até a câmera abrir", () => {
    let s = started({ time: 3 });
    const end = s.endsAt;
    s = L.leave(s, B, 8000);
    s = L.join(s, B, "", 9000);
    s = act(s, B, { k: "pause" }, 9500);
    s = L.tick(s, 30000);
    expect(s.paused.by).toBe(B);
    s = act(s, B, { k: "resume" }, 40000);
    s = L.tick(s, 43000);
    expect(s.paused).toBe(null);
    expect(s.endsAt).toBe(end + 35000);
  });

  it("empate no tempo vira morte súbita", () => {
    let s = started({ time: 3 });
    for (let t = 6000; t <= 186000; t += 1000) s = L.tick(s, t);
    expect(s.sudden).toBe(true);
    s = shoot(s, A, "head", 190000);
    s = shoot(s, A, "head", 190300);
    expect(s.winner).toBe(A);
  });

  it("itens aparecem, são só de quem vê, e podem ser pegos", () => {
    let s = started();
    for (let t = 6000; !s.players[A].pick && t < 60000; t += 500) s = L.tick(s, t);
    const pick = s.players[A].pick;
    expect(Math.abs(pick.yaw)).toBeGreaterThanOrEqual(50);
    s = act(s, A, { k: "take", id: pick.id }, pick.until - 100);
    expect(s.players[A].pick).toBe(null);
    expect(JSON.stringify(L.viewFor(s, B))).not.toContain(A);
  });

  it("terceira pessoa não entra; cadeira vazia no lobby é reaproveitada", () => {
    let s: S = started();
    expect(L.join(s, "c".repeat(16), "Ciro", 0)).toBe(null);
    let t: S = L.join(L.join(L.create(1), A, "Ana", 0)!, B, "Beto", 0);
    t = L.leave(t, B, 0);
    t = L.join(t, "c".repeat(16), "Ciro", 0);
    expect(t.order).toEqual([A, "c".repeat(16)]);
  });
});

describe("armas", () => {
  it("cada uma derruba com o número certo de tiros no corpo", () => {
    const need: Record<string, number> = { smg: 8, shotgun: 2, sniper: 2, revolver: 3 };
    for (const [gun, k] of Object.entries(need)) {
      let s = armed(gun, { goal: 1 });
      const gap = (L.WEAPONS as any)[gun].fireMs;
      for (let i = 0; i < k; i++) {
        expect(s.phase, gun).toBe("playing");
        s = shoot(s, A, "body", 6000 + i * gap, { far: 0 });
      }
      expect(s.phase, gun).toBe("over");
    }
  });

  it("a escopeta perde força com a distância; as outras não", () => {
    const left = (gun: string, far: number) => shoot(armed(gun), A, "body", 6000, { far }).players[B].hp;
    expect([0, 1, 2].map((f) => left("shotgun", f))).toEqual([20, 55, 85]);
    expect([0, 1, 2].map((f) => left("revolver", f))).toEqual([55, 55, 55]);
    let s = act(armed("shotgun"), A, { k: "shoot", n: 9000 }, 6000);
    for (const far of [3, -1, "0", null]) expect(L.validateAction(s, A, { k: "hit", n: 9000, zone: "body", far }, 6050).ok).toBe(false);
  });

  it("a rajada tolera a rede juntar dois tiros, mas não acelerar a arma", () => {
    let s = armed("smg");
    s = act(s, A, { k: "shoot", n: 1 }, 6000);
    s = act(s, A, { k: "shoot", n: 2 }, 6005);
    expect(L.validateAction(s, A, { k: "shoot", n: 3 }, 6010).ok).toBe(false);
    s = armed("smg");
    for (let i = 0; i < 30; i++) s = act(s, A, { k: "shoot", n: 10 + i }, 6000 + i * 110);
    expect(s.players[A].guns.smg.ammo).toBe(0);
  });

  it("o tiro vale pela arma que o deu, mesmo trocando com a bala no ar", () => {
    let s = act(armed("sniper"), A, { k: "shoot", n: 8000 }, 6000);
    s = act(s, A, { k: "swap", to: "pistol" }, 6050);
    s = act(s, A, { k: "hit", n: 8000, zone: "body" }, 6100);
    expect(s.players[B].hp).toBe(25);
    expect(L.validateAction(s, A, { k: "shoot", n: 8001 }, 6100).ok).toBe(false);
    expect(L.validateAction(s, A, { k: "shoot", n: 8001 }, 6400).ok).toBe(true);
  });

  it("trocar cancela a recarga e cada arma guarda a sua munição", () => {
    let s = act(armed("revolver"), A, { k: "shoot", n: 7000 }, 6000);
    s = act(s, A, { k: "reload" }, 6500);
    s = act(s, A, { k: "swap", to: "pistol" }, 7000);
    s = L.tick(s, 12000);
    expect(s.players[A].guns.revolver).toEqual({ ammo: 5, mags: 2 });
    expect((L.viewFor(s, A) as any).me.ammo).toBe(17);
    for (const to of ["pistol", "smg", "toString", null]) expect(L.validateAction(s, A, { k: "swap", to }, 12500).ok).toBe(false);
  });

  it("a escolha na partida só vale na próxima vida", () => {
    let s = started();
    s = act(s, B, { k: "load", gun: "sniper" }, 5500);
    expect(Object.keys(s.players[B].guns)).toEqual(["smg", "pistol"]);
    s = shoot(s, A, "head", 6000);
    s = shoot(s, A, "head", 6300);
    s = L.tick(s, 13000);
    expect(s.players[B].gun).toBe("sniper");
    expect(Object.keys(s.players[B].guns)).toEqual(["sniper", "pistol"]);
    expect(L.validateAction(s, B, { k: "load", gun: "bazuca" }, 13000).ok).toBe(false);
  });

  it("arma achada pela casa substitui a principal até morrer", () => {
    let s = started();
    s.players[A].pick = { id: 77, type: "gun", gun: "shotgun", yaw: 60, pitch: 0, until: 20000 };
    s = act(s, A, { k: "take", id: 77 }, 6000);
    expect(s.players[A].gun).toBe("shotgun");
    expect(Object.keys(s.players[A].guns)).toEqual(["shotgun", "pistol"]);
    s = shoot(s, B, "head", 7000);
    s = shoot(s, B, "head", 7300);
    s = L.tick(s, 14000);
    expect(s.players[A].gun).toBe("smg");
  });

  it("o sorteio de itens chega a dar armas, nunca a que já se tem", () => {
    let s = started({ time: 10 });
    const seen = new Set<string>();
    for (let t = 6000; t < 600000; t += 1000) {
      s = L.tick(s, t);
      const p = s.players[A].pick;
      if (p) seen.add(p.type === "gun" ? p.gun : p.type);
    }
    expect(seen.has("smg")).toBe(false);
    expect(["shotgun", "sniper", "revolver"].some((g) => seen.has(g))).toBe(true);
  });
});
