/**
 * Os monstros em 3D: malha com esqueleto (gerada por scripts/bake-monsters.py),
 * cores por tipo e animação por código. Aqui não há regra de jogo: quem decide
 * onde cada um está e o que faz é `horde.js`; este arquivo só dá corpo.
 */
import * as THREE from "three";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;

function parse(buf) {
  const dv = new DataView(buf);
  const nv = dv.getUint32(0, true), ni = dv.getUint32(4, true), nb = dv.getUint32(8, true);
  let o = 12;
  const bones = [];
  for (let i = 0; i < nb; i++, o += 16) bones.push({ parent: dv.getInt32(o, true), at: [4, 8, 12].map((k) => dv.getFloat32(o + k, true)) });
  const take = (T, n) => { const a = new T(buf, o, n); o += Math.ceil(a.byteLength / 4) * 4; return a; };
  const pos = Float32Array.from(take(Int16Array, nv * 3), (v) => v / 8000);
  const nor = take(Int8Array, nv * 3), paint = take(Uint8Array, nv * 4), idx = take(Uint8Array, nv * 4), wei = take(Uint8Array, nv * 4);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(nor, (v) => v / 127), 3));
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(idx, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(wei, 4, true));
  geo.setIndex(new THREE.BufferAttribute(take(Uint32Array, ni), 1));
  return { geo, bones, paint, nv };
}

/** Cor de cada material: [cor, aspereza]. A ordem é a do script. */
//               pele               camisa           calça            sapato           osso            cabelo          olho            carne           dente
const Z = (skin, shirt, pants, hair, eye) => [[skin, 0.62], [shirt, 0.92], [pants, 0.95], [0x1d1916, 0.55], [0xcfc3a0, 0.5], [hair, 0.8], [eye, 0.15], [0x5c0d10, 0.25], [0xb8a878, 0.35]];
const R = (shell, wing, rim, leg) => [[shell, 0.3], [wing, 0.2], [rim, 0.18], [leg, 0.35], [0x050304, 0.08], [leg, 0.5]];
const LOOKS = {
  walker: [Z(0x84896f, 0x5f3a35, 0x343845, 0x1b1613, 0xfff2b0), Z(0x918973, 0x46525f, 0x443d31, 0x3f2a1b, 0xfff2b0), Z(0x78857c, 0x8c8676, 0x2a2d33, 0x7a7874, 0xfff2b0)],
  runner: [Z(0x97826f, 0x24272c, 0x565b61, 0x120f0e, 0xff6a2a), Z(0x8f7265, 0x742a28, 0x23262c, 0x2a1a10, 0xff6a2a)],
  crawler: [Z(0x7b8468, 0x7d745c, 0x35322d, 0x2a2420, 0xffe08a)],
  spitter: [Z(0x71853f, 0x4d5834, 0x34382a, 0x262c14, 0xb6ff3c)],
  brute: [Z(0x71747d, 0x4b3e34, 0x23262d, 0x0f0d0d, 0xff2a2a)],
  roach: [R(0x3a1a0b, 0x6a2c10, 0x4a1f0c, 0x4c230f), R(0x2b140a, 0x4f2210, 0x36180b, 0x3b1c0e)],
  queen: [R(0x1f0c0a, 0x4a0f12, 0x2a0d0b, 0x35120e)],
};
const RIM_LIGHT = 0xd9a45a, BLOOD = 0x4a0406;

function paintGeometry(src, look, bug) {
  const { geo, paint, nv } = src;
  const g = new THREE.BufferGeometry();
  for (const k of ["position", "normal", "skinIndex", "skinWeight"]) g.setAttribute(k, geo.getAttribute(k));
  g.setIndex(geo.index);
  const col = new Float32Array(nv * 3), aux = new Uint8Array(nv * 4);
  const cs = look.map(([c]) => new THREE.Color(c)), rim = new THREE.Color(RIM_LIGHT), blood = new THREE.Color(BLOOD), c = new THREE.Color();
  for (let i = 0; i < nv; i++) {
    const [m, shade, mix, glow] = paint.subarray(i * 4, i * 4 + 4);
    c.copy(cs[m]).multiplyScalar(shade / 200);
    // Na barata o terceiro canal é o desenho claro do escudo; no zumbi, sangue.
    c.lerp(bug ? rim : blood, (mix / 255) * (bug ? 0.8 : 0.92));
    col.set([c.r, c.g, c.b], i * 3);
    aux.set([clamp(look[m][1] * 255 - (bug ? 0 : mix * 0.45), 20, 255), glow, 0, 0], i * 4);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aux", new THREE.BufferAttribute(aux, 4, true));
  g.boundingSphere = new THREE.Sphere(V(0, 0.9, 0), 3);
  return g;
}

/** Pele com aspereza por vértice, manchas, olhos acesos, corte no chão e desmanche. */
function skin(eye) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.04, roughness: 1 });
  m.uniforms = { uHurt: { value: 0 }, uGone: { value: 0 }, uEye: { value: new THREE.Color(eye) }, uCut: { value: 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, m.uniforms);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aux; varying vec2 vAux; varying vec3 vRest; varying float vY;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvAux = aux.xy; vRest = position; vY = (modelMatrix * vec4(transformed, 1.)).y;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec2 vAux; varying vec3 vRest; varying float vY;
uniform float uHurt, uGone, uCut; uniform vec3 uEye;
float h3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
if (vY < uCut) discard;
float grain = n3(vRest * 95.);
if (uGone > 0. && n3(vRest * 26.) * .75 + grain * .25 < uGone) discard;
diffuseColor.rgb *= .72 + .56 * grain;`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(vAux.x + (grain - .5) * .3, .08, 1.);")
      .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance += uEye * vAux.y * 1.6 + vec3(.5, .06, .03) * uHurt;
if (uGone > 0.) totalEmissiveRadiance += vec3(.5, .9, .1) * smoothstep(.09, .0, n3(vRest * 26.) * .75 + grain * .25 - uGone);`);
  };
  m.customProgramCacheKey = () => "monstro";
  return m;
}

const NAMES = {
  z: ["hips", "spine", "chest", "neck", "head", "jaw", "armL", "foreL", "handL", "legL", "shinL", "footL", "armR", "foreR", "handR", "legR", "shinR", "footR"],
  r: ["body", "head", "fAL", "tAL", "fBL", "tBL", "fCL", "tCL", "antL", "fAR", "tAR", "fBR", "tBR", "fCR", "tCR", "antR"],
};
const BUG = new Set(["roach", "queen"]);
/** Tamanho e corpo de cada tipo. `girth` engorda ossos escolhidos. */
const BODY = {
  walker: { size: 1 }, runner: { size: 0.97, girth: { chest: 0.92, legL: 0.9, legR: 0.9 } },
  crawler: { size: 1 }, spitter: { size: 0.96 }, brute: { size: 1.18 },
  roach: { size: 0.62 }, queen: { size: 1.55 },
};

let shadowMap = null;
function shadow() {
  if (!shadowMap) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, "rgba(0,0,0,.72)"); g.addColorStop(0.55, "rgba(0,0,0,.36)"); g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    shadowMap = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

export class Bestiary {
  async load() {
    const get = async (u) => {
      const r = await fetch(u);
      if (!r.ok) throw new Error(`Falha ao baixar ${u}`);
      return parse(await r.arrayBuffer());
    };
    const [z, r] = await Promise.all(["models/zombie.bin", "models/roach.bin"].map(get));
    this.src = { z, r };
    this.geos = {};
    this.idle = {};
  }
  /** Um corpo do tipo pedido, reaproveitando os que já saíram de cena. */
  take(type, seed) {
    const free = (this.idle[type] ??= []);
    const m = free.pop() ?? this.make(type, seed);
    m.reset(seed);
    return m;
  }
  give(m) { m.root.removeFromParent(); this.idle[m.type].push(m); }
  make(type, seed) {
    const bug = BUG.has(type), looks = LOOKS[type], i = Math.floor(seed * looks.length);
    const geo = (this.geos[type + i] ??= paintGeometry(this.src[bug ? "r" : "z"], looks[i], bug));
    return new Monster(type, bug, geo, this.src[bug ? "r" : "z"].bones, looks[i][bug ? 4 : 6][0]);
  }
}

export class Monster {
  constructor(type, bug, geo, defs, eye) {
    this.type = type; this.bug = bug;
    this.size = BODY[type].size;
    const names = NAMES[bug ? "r" : "z"];
    const bones = defs.map(() => new THREE.Bone());
    this.b = {};
    this.rest = {};
    defs.forEach((d, i) => {
      const p = d.parent < 0 ? [0, 0, 0] : defs[d.parent].at;
      bones[i].position.set(d.at[0] - p[0], d.at[1] - p[1], d.at[2] - p[2]);
      if (d.parent >= 0) bones[d.parent].add(bones[i]);
      this.b[names[i]] = bones[i];
      this.rest[names[i]] = bones[i].position.clone();
    });
    this.mat = skin(eye);
    this.mesh = new THREE.SkinnedMesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.add(bones[0]);
    this.mesh.bind(new THREE.Skeleton(bones));
    // root: no chão. tilt: queda e salto. mesh: escala.
    this.root = new THREE.Group();
    this.tilt = new THREE.Group();
    this.tilt.add(this.mesh);
    this.shade = shadow();
    this.root.add(this.tilt, this.shade);
    this.mesh.scale.setScalar(this.size);
    if (type === "spitter") {
      const sac = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 18), new THREE.MeshStandardMaterial({ color: 0x9fd63a, emissive: 0x4f8a00, emissiveIntensity: 0.9, roughness: 0.18, transparent: true, opacity: 0.9 }));
      sac.scale.set(1.05, 1, 0.8);
      sac.position.set(0, 0.0, 0.055);
      this.b.spine.add(sac);
      this.sac = sac;
    }
  }
  reset(seed) {
    Object.assign(this, { seed, phase: seed * 6.28, flinch: 0, flinchV: 0, twist: 0, dead: 0, headless: false, fall: seed < 0.5 ? 1 : -1, hurt: 0 });
    this.mat.uniforms.uGone.value = 0;
    this.mat.uniforms.uCut.value = -9;
    this.root.visible = true;
    this.shade.visible = true;
    this.tilt.position.set(0, 0, 0);
    this.tilt.rotation.set(0, 0, 0);
    for (const k in this.b) { this.b[k].rotation.set(0, 0, 0); this.b[k].scale.setScalar(1); this.b[k].position.copy(this.rest[k]); }
    if (!this.bug) this.b.head.scale.setScalar(1.13);
    for (const [k, v] of Object.entries(BODY[this.type].girth ?? {})) this.b[k].scale.set(v, 1, v);
    if (this.type === "brute") {
      this.b.chest.scale.set(1.3, 1.08, 1.32);
      this.b.neck.scale.set(0.82, 0.85, 0.82);
      for (const s of "LR") { this.b["arm" + s].scale.set(1.12, 1.08, 1.12); this.b["leg" + s].scale.set(1.2, 1, 1.2); }
    }
    if (this.type === "crawler") for (const s of "LR") { this.b["shin" + s].scale.setScalar(0.001); this.b["leg" + s].scale.set(1, s === "L" ? 0.8 : 0.55, 1); }
  }
  /** Levou um tiro: `side` é para que lado o corpo torce. */
  hit(power, side) {
    this.flinchV += power * 9;
    this.twist += side * power * 0.6;
    this.hurt = 1;
  }
  behead() { this.headless = true; this.b.head.scale.setScalar(0.001); }

  /**
   * @param base altura do chão no mundo (a câmera fica na origem)
   * @param f estado vindo da horda: x, z, y, yaw, speed (m/s), act, k (0..1 do ato)
   */
  pose(f, dt, t, base = 0) {
    this.root.position.set(f.x, f.y + base, f.z);
    this.root.rotation.y = f.yaw;
    this.flinchV += (-this.flinch * 130 - this.flinchV * 13) * dt;
    this.flinch += this.flinchV * dt;
    this.twist *= Math.exp(-6 * dt);
    this.hurt = Math.max(0, this.hurt - dt * 7);
    this.mat.uniforms.uHurt.value = this.hurt * 0.5;
    this.mat.uniforms.uCut.value = f.act === "rise" ? (f.y0 ?? 0) + base : -99;
    this.phase += dt * (this.bug ? 26 * Math.max(f.speed, 0.12) / this.size : 5.4 * f.speed / this.size + 0.5);
    this.bug ? this.poseBug(f, dt, t) : this.poseZombie(f, dt, t);
    const s = this.shade, up = f.act === "leap" ? f.lift ?? 0 : 0;
    const w = (this.bug ? 1.05 : this.type === "crawler" ? 1.1 : 0.85) * this.size;
    s.scale.set(w, (this.bug ? 1.25 : 0.85) * this.size * (this.type === "crawler" ? 1.5 : 1), 1);
    s.position.y = 0.012;
    s.material.opacity = (f.act === "rise" ? f.k : 1) * (1 - up * 0.6) * (1 - this.mat.uniforms.uGone.value);
    s.visible = f.act !== "wall";
  }

  poseZombie(f, dt, t) {
    const b = this.b, p = this.phase, s = Math.sin(p), c = Math.cos(p), run = this.type === "runner";
    const walk = clamp(f.speed / 0.4, 0, 1), sd = this.seed;
    const idle = Math.sin(t * 1.3 + sd * 20), slow = Math.sin(t * 0.7 + sd * 9);
    const crawl = this.type === "crawler", brute = this.type === "brute";
    const A = (run ? 0.85 : 0.42) * walk;
    b.hips.position.copy(this.rest.hips);
    if (crawl) {
      b.hips.position.y = 0.17;
      b.hips.rotation.set(1.32, s * 0.12, s * 0.1);
      b.spine.rotation.set(-0.12 + this.flinch * 0.3, 0, s * 0.12);
      b.chest.rotation.set(-0.18, s * 0.18, 0);
      b.neck.rotation.set(-0.45, 0, 0);
      b.head.rotation.set(-0.5, slow * 0.2, idle * 0.2);
      for (const [S, k] of [["L", 1], ["R", -1]]) {
        const q = s * k;
        b["arm" + S].rotation.set(-2.25 - q * 0.55, 0, k * (0.15 + 0.2 * q));
        b["fore" + S].rotation.set(-0.55 + q * 0.5, 0, 0);
        b["hand" + S].rotation.set(0.75, 0, 0);
        b["leg" + S].rotation.set(0.1 + q * 0.06, 0, k * 0.12);
      }
    } else {
      // Uma perna arrasta: é o que separa zumbi de gente.
      const lame = run ? 1 : 0.55;
      b.legL.rotation.x = -s * A; b.legR.rotation.x = s * A * lame;
      b.shinL.rotation.x = Math.max(0, c) * A * 1.7 + 0.08; b.shinR.rotation.x = Math.max(0, -c) * A * 1.7 * lame + 0.12;
      b.footL.rotation.x = -0.08 + Math.max(0, s) * A * 0.4; b.footR.rotation.x = run ? 0 : 0.25 * walk;
      b.footR.rotation.y = run ? 0 : -0.5;
      b.hips.position.y += (Math.abs(c) - 1) * 0.045 * (walk + 0.2) - 0.01;
      b.hips.rotation.set(run ? 0.28 : 0.06, s * 0.14 * walk, c * 0.07 * walk + slow * 0.02);
      b.spine.rotation.set((run ? 0.22 : 0.14) + this.flinch * -0.35, -s * 0.12 * walk + this.twist * 0.6, -c * 0.08 * walk + slow * 0.04);
      b.chest.rotation.set((run ? 0.12 : 0.1 + idle * 0.02) - this.flinch * 0.35, -s * 0.12 * walk + this.twist, 0.05 * slow);
      b.neck.rotation.set(run ? -0.25 : -0.05, 0, 0.08 * slow);
      b.head.rotation.set((run ? -0.3 : -0.12) - this.flinch * 0.6, slow * 0.12, (sd - 0.5) * 0.7 + idle * 0.07);
      const reach = brute ? 0.35 : run ? 0.5 + s * 0.5 : 1.15 + idle * 0.08, other = brute ? 0.35 : run ? 0.5 - s * 0.5 : (sd > 0.35 ? 0.95 : 0.25) - idle * 0.1;
      b.armL.rotation.set(-reach - s * 0.1 * walk, 0.1, brute ? -0.05 : -0.36);
      b.armR.rotation.set(-other + s * 0.1 * walk, -0.1, brute ? 0.05 : 0.36);
      b.foreL.rotation.set(-0.35 - 0.1 * idle - (run ? 0.6 : 0), 0, 0); b.foreR.rotation.set(-0.45 + 0.1 * slow - (run ? 0.6 : 0), 0, 0);
      b.handL.rotation.set(0.35 + 0.15 * idle, 0, 0); b.handR.rotation.set(0.5 + 0.15 * slow, 0, 0);
    }
    b.jaw.rotation.x = 0.16 + 0.14 * Math.max(0, idle) + this.hurt * 0.3;

    const k = f.k ?? 0;
    if (f.act === "rise" && !crawl) {
      // Sai do chão puxando o corpo com os braços.
      const u = 1 - smooth(0.45, 1, k);
      for (const [S, q] of [["L", 1], ["R", -1]]) {
        b["arm" + S].rotation.x = lerp(b["arm" + S].rotation.x, -2.4 + Math.sin(k * 14 + q) * 0.35, u);
        b["fore" + S].rotation.x = lerp(b["fore" + S].rotation.x, -0.7, u);
      }
      b.head.rotation.x -= u * 0.35;
      this.tilt.position.y = -(1 - smooth(0, 0.92, k)) * 2.05 * this.size;
    } else if (f.act === "rise") this.tilt.position.y = -(1 - smooth(0, 0.9, k)) * 0.6;
    else this.tilt.position.y = 0;
    if (f.act === "climb") {
      const u = Math.sin(clamp(k, 0, 1) * Math.PI);
      b.spine.rotation.x += 0.55 * u; b.legL.rotation.x -= 0.95 * u; b.shinL.rotation.x += 1.2 * u;
      b.armL.rotation.x += 0.45 * u; b.armR.rotation.x += 0.4 * u;
    }
    if (f.act === "bite") {
      const up = smooth(0, 0.42, k) * (1 - smooth(0.42, 0.62, k)), down = smooth(0.4, 0.55, k) * (1 - smooth(0.7, 1, k));
      if (crawl) { b.spine.rotation.x -= 0.5 * (up + down); b.armL.rotation.x -= 0.4 * up - 0.9 * down; }
      else {
        b.armL.rotation.x += -1.35 * up + 0.35 * down; b.armR.rotation.x += -1.55 * up + 0.35 * down;
        b.foreL.rotation.x -= 0.5 * up; b.foreR.rotation.x -= 0.5 * up;
        b.spine.rotation.x += -0.25 * up + 0.42 * down; b.neck.rotation.x -= 0.3 * down;
      }
      b.jaw.rotation.x = 0.2 + 0.5 * (up + down);
    }
    if (f.act === "spit") {
      const u = smooth(0, 0.6, k) * (1 - smooth(0.6, 0.72, k)), d = smooth(0.6, 0.7, k) * (1 - smooth(0.8, 1, k));
      b.spine.rotation.x += -0.35 * u + 0.35 * d; b.neck.rotation.x += -0.45 * u + 0.35 * d; b.jaw.rotation.x = 0.2 + 0.6 * (u + d);
    }
    if (this.sac) this.sac.scale.setScalar(1 + 0.05 * Math.sin(t * 5 + sd * 9) + (f.act === "spit" ? 0.22 * smooth(0, 0.6, k) * (1 - smooth(0.6, 0.7, k)) : 0));
    if (f.act === "dead") this.die(f, dt, t);
  }
  die(f, dt) {
    const b = this.b, k = f.k, a = smooth(0, 0.62, k * 2.6), ko = Math.min(1, k * 4);
    const floor = this.type === "crawler" ? 0 : 1;
    if (floor) {
      this.tilt.rotation.x = -this.fall * a * a * 1.5;
      this.tilt.position.y = 0.11 * a * this.size;
      b.hips.position.y -= Math.sin(Math.min(1, k * 2.6) * Math.PI) * 0.18;
      for (const [S, q] of [["L", 1], ["R", -1]]) {
        b["arm" + S].rotation.x = lerp(b["arm" + S].rotation.x, this.fall > 0 ? -0.35 * q - 0.3 : 0.4 * q, ko);
        b["arm" + S].rotation.z = lerp(b["arm" + S].rotation.z, q * (0.5 + this.seed * 0.5), ko);
        b["leg" + S].rotation.x = lerp(b["leg" + S].rotation.x, q * 0.2, a); b["shin" + S].rotation.x = lerp(b["shin" + S].rotation.x, 0.35 + q * 0.2, a);
      }
      b.spine.rotation.x = lerp(b.spine.rotation.x, 0, a); b.head.rotation.set(0.2 * this.fall, this.seed - 0.5, 0.5);
    } else { b.chest.rotation.x = 0.1; b.neck.rotation.x = 0.3 * ko; b.head.rotation.x = 0.4 * ko; }
    b.jaw.rotation.x = 0.55;
    this.mat.uniforms.uGone.value = smooth(0.55, 1, k) * 1.02;
    if (this.sac) this.sac.scale.setScalar(Math.max(0.001, 1 - k * 6));
  }

  poseBug(f, dt, t) {
    const b = this.b, p = this.phase, k = f.k ?? 0;
    b.body.position.copy(this.rest.body);
    b.body.position.y += Math.sin(p * 2) * 0.008;
    b.body.rotation.set(-this.flinch * 0.12, Math.sin(p) * 0.05, Math.sin(p) * 0.035);
    b.head.rotation.set(0.1 * Math.sin(t * 7 + this.seed * 9), 0.15 * Math.sin(t * 3.1 + this.seed * 5), 0);
    const amp = f.act === "leap" ? 0.15 : 0.42 * clamp(f.speed / 0.5, 0.06, 1);
    // Trípode: três pernas no chão enquanto as outras três avançam.
    for (const [S, q] of [["L", 1], ["R", -1]]) ["A", "B", "C"].forEach((L, i) => {
      const w = p + (((i + (q > 0 ? 0 : 1)) % 2) * Math.PI), leg = b["f" + L + S], tib = b["t" + L + S];
      leg.rotation.set(0, Math.sin(w) * amp * q * -1, Math.max(0, Math.cos(w)) * amp * 0.7 * q);
      tib.rotation.set(0, 0, 0);
      if (f.act === "leap") { leg.rotation.z = q * 0.7; tib.rotation.z = q * -0.6; }
    });
    for (const [S, q] of [["L", 1], ["R", -1]]) b["ant" + S].rotation.set(0.25 * Math.sin(t * 5.3 + q + this.seed * 8), 0.3 * Math.sin(t * 3.7 + q * 2), 0);
    this.tilt.rotation.set(f.pitch ?? 0, 0, 0);
    this.tilt.position.set(0, 0, 0);
    if (f.act === "dead") {
      // De barriga para cima, com as pernas encolhendo.
      const u = smooth(0, 0.22, k);
      this.tilt.rotation.z = Math.PI * u * this.fall;
      this.tilt.position.y = (Math.sin(Math.min(1, k * 4.5) * Math.PI) * 0.35 + 0.27 * u) * this.size;
      for (const [S, q] of [["L", 1], ["R", -1]]) ["A", "B", "C"].forEach((L, i) => {
        const tw = Math.sin(t * 34 + i * 2 + q) * 0.2 * (1 - smooth(0.25, 0.5, k));
        b["f" + L + S].rotation.z = q * (0.5 * u + tw); b["t" + L + S].rotation.z = -q * 1.1 * u;
      });
      this.mat.uniforms.uGone.value = smooth(0.6, 1, k) * 1.02;
    }
  }

  /** Volumes de acerto no mundo: [zona, a, b, raio]. */
  volumes() {
    this.root.updateWorldMatrix(true, true);
    const at = (n, x = 0, y = 0, z = 0) => this.b[n].localToWorld(V(x, y, z)), S = this.size;
    if (this.bug) return [["head", at("head", 0, -0.02, 0.05), at("head", 0, -0.02, 0.05), 0.085 * S], ["body", at("body", 0, 0, -0.42), at("body", 0, 0, 0.2), 0.17 * S]];
    const v = [["body", at("hips"), at("chest", 0, 0.16, 0), 0.165 * S * (this.type === "brute" ? 1.25 : 1)]];
    if (!this.headless) v.unshift(["head", at("head", 0, 0.05, 0.01), at("head", 0, 0.12, 0.01), 0.105 * S]);
    for (const s of "LR") {
      v.push(["limb", at("arm" + s), at("fore" + s), 0.055 * S], ["limb", at("fore" + s), at("hand" + s, 0, -0.08, 0), 0.05 * S]);
      if (this.type !== "crawler") v.push(["limb", at("leg" + s), at("shin" + s), 0.085 * S], ["limb", at("shin" + s), at("foot" + s), 0.06 * S]);
    }
    return v;
  }
}

/** Reta (origem o, direção d unitária) contra cápsula a–b. Devolve t ou null. */
const W0 = V(), U = V();
export function rayCapsule(o, d, a, b, r) {
  U.subVectors(b, a); W0.subVectors(o, a);
  const uu = U.dot(U), ud = U.dot(d), wu = W0.dot(U), wd = W0.dot(d);
  const den = uu - ud * ud;
  let s = den > 1e-9 ? (wu - wd * ud) / den : 0;
  s = clamp(s, 0, 1);
  const t = s * ud - wd;
  if (t <= 0) return null;
  const px = W0.x + d.x * t - U.x * s, py = W0.y + d.y * t - U.y * s, pz = W0.z + d.z * t - U.z * s;
  return px * px + py * py + pz * pz < r * r ? t : null;
}
