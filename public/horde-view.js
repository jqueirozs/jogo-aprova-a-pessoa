/**
 * O que a horda põe na tela por cima da câmera: monstros atrás dos móveis de
 * verdade, marcas nas paredes de verdade, sangue no chão de verdade e o radar
 * com a planta do cômodo. Tudo parte do mapa medido por `depth-worker.js`.
 */
import * as THREE from "three";
import { Bestiary, rayCapsule } from "./monsters.js";
import { EYE, GRID, MAP, RoomMap } from "./room.js";
import { FOES } from "./horde.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const TAU = Math.PI * 2;

const RAY = /* glsl */ `
varying vec3 vRay;
uniform mat4 uUnproject; uniform mat3 uLook;
void main(){ vec4 p = uUnproject * vec4(position.xy, 1., 1.); vRay = uLook * (p.xyz / p.w); gl_Position = vec4(position.xy, 0., 1.); }`;
const LOOKUP = /* glsl */ `
precision highp float; precision highp sampler2D;
varying vec3 vRay; uniform sampler2D uMap; uniform vec3 uFwd;
float near1(vec3 d){
  float yaw = atan(-d.x, -d.z), pitch = asin(clamp(d.y, -1., 1.));
  vec2 uv = vec2(yaw / 6.2831853, (pitch - ${MAP.low.toFixed(6)}) / ${(MAP.h * MAP.step).toFixed(6)});
  if (uv.y < 0. || uv.y > 1.) return 0.;
  return texture2D(uMap, uv).r;
}`;

function canvas(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  return new THREE.CanvasTexture(c);
}
/** Respingo: uma poça com gotas em volta. */
const splat = (seed) => canvas(128, 128, (x) => {
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  x.fillStyle = "#fff";
  x.translate(64, 64);
  for (let i = 0; i < 46; i++) {
    const a = r() * TAU, d = r() ** 1.6 * 56, q = (1 - d / 62) * 17 * r() + 1.4;
    x.beginPath(); x.ellipse(Math.cos(a) * d, Math.sin(a) * d, q * (1 + r()), q, a, 0, TAU); x.fill();
  }
});
const crack = () => canvas(256, 256, (x) => {
  x.translate(128, 128);
  const g = x.createRadialGradient(0, 0, 10, 0, 0, 70);
  g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.7, "rgba(6,3,2,.95)"); g.addColorStop(1, "rgba(10,6,4,0)");
  x.fillStyle = g; x.beginPath();
  for (let i = 0; i <= 26; i++) { const a = (i / 26) * TAU, q = 58 + 14 * Math.sin(i * 2.7) + 8 * Math.sin(i * 5.1); x.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
  x.fill();
  x.strokeStyle = "rgba(4,2,2,.9)";
  for (let i = 0; i < 13; i++) {
    let a = i * 0.48, q = 50;
    for (let k = 0; k < 5; k++) { x.lineWidth = 5 - k; x.beginPath(); x.moveTo(Math.cos(a) * q, Math.sin(a) * q); a += Math.sin(i * 9 + k * 4) * 0.2; q += 8 + (i % 4) * 3; x.lineTo(Math.cos(a) * q, Math.sin(a) * q); x.stroke(); }
  }
});

const GORE = { walker: 0x5e0508, runner: 0x6e060a, crawler: 0x4d0607, spitter: 0x6d9a12, brute: 0x4a0408, roach: 0xc9b46a, queen: 0xb59a3c };

export class HordeView {
  constructor(scene) {
    this.scene = scene;
    this.map = new RoomMap();
    this.known = false; // já há mapa?
    this.beasts = new Bestiary();
    this.live = new Map();
    this.t = 0;
    this.g = new THREE.Group();
    scene.world.add(this.g);
    this.buildRoom();
    this.buildGore();
  }
  async load() { if (!this.beasts.src) await this.beasts.load(); }

  /* ---------- o cômodo ---------- */

  buildRoom() {
    this.data = new Uint16Array(MAP.w * MAP.h);
    const t = (this.tex = new THREE.DataTexture(this.data, MAP.w, MAP.h, THREE.RedFormat, THREE.HalfFloatType));
    t.wrapS = THREE.RepeatWrapping;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    const uniforms = { uMap: { value: t }, uUnproject: { value: new THREE.Matrix4() }, uLook: { value: new THREE.Matrix3() }, uFwd: { value: V(0, 0, -1) },
      uDepth: { value: new THREE.Vector2() }, uScan: { value: 0 }, uPulse: { value: -1 }, uTime: { value: 0 }, uTint: { value: new THREE.Color(0xb6ff3c) } };
    this.u = uniforms;
    const quad = new THREE.BufferGeometry();
    quad.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    // 1. A profundidade do cômodo, invisível: o que é real esconde o que é desenhado.
    const hide = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms, vertexShader: RAY, colorWrite: false, depthFunc: THREE.AlwaysDepth,
      fragmentShader: `${LOOKUP} uniform vec2 uDepth;
void main(){
  vec3 d = normalize(vRay); float inv = near1(d), z = 60.;
  if (inv > .01) {
    float r = 1. / inv;
    // O chão não esconde ninguém, e a medida tem erro: sobra uma folga.
    if (d.y * r + ${EYE.toFixed(3)} > .13) z = (r * 1.05 + .06) * dot(d, uFwd);
  }
  float n = uDepth.x, f = uDepth.y; z = clamp(z, n * 1.01, f * .999);
  gl_FragDepth = (f * (z - n)) / (z * (f - n));
  gl_FragColor = vec4(0.);
}` }));
    // 2. A malha que aparece ao medir e corre pelo cômodo a cada horda.
    const grid = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms, vertexShader: RAY, transparent: true, depthTest: false, depthWrite: false,
      fragmentShader: `${LOOKUP} uniform float uScan, uPulse, uTime; uniform vec3 uTint;
float line(float v, float s, float w){ float q = abs(fract(v / s - .5) - .5) * s; float a = max(fwidth(v), .002); return (1. - smoothstep(w, w + a * 1.4, q)) * clamp(s * .22 / a, 0., 1.); }
void main(){
  vec3 d = normalize(vRay); float inv = near1(d);
  if (inv < .01) { if (uScan < .01) discard; gl_FragColor = vec4(0., 0., 0., .5 * uScan); return; }
  float r = 1. / inv; vec3 p = d * r; float y = p.y + ${EYE.toFixed(3)};
  float up = smoothstep(.1, .2, y);
  float g = mix(max(line(p.x, .25, .003), line(p.z, .25, .003)), max(line(y, .25, .003), line(atan(-d.x, -d.z), .1309, .0006) * .7), up);
  // Degrau de distância: a silhueta dos móveis.
  float e = smoothstep(.12, .5, fwidth(r) / r * 3.);
  vec3 c = mix(uTint, mix(vec3(1., .82, .28), vec3(1., .3, .25), smoothstep(.5, 1.8, y)), up);
  float w = uPulse < 0. ? 0. : smoothstep(.9, 0., abs(length(p.xz) - uPulse)) * step(length(p.xz), uPulse + .05);
  float a = uScan * (g * .75 + e * .8 + .06) + w * (g * .9 + e * .7 + .12);
  if (a < .01) discard;
  gl_FragColor = vec4(c, min(a, .95));
}` }));
    hide.renderOrder = -20; grid.renderOrder = -10;
    hide.frustumCulled = grid.frustumCulled = false;
    this.hide = hide; this.grid = grid;
    this.g.add(hide, grid);
  }
  /** Chegou mapa novo do medidor. */
  setMap(half, inv, room) {
    this.data.set(half);
    this.tex.needsUpdate = true;
    this.map.inv = inv;
    this.known = true;
    this.plan(room);
  }
  pulse() { this.u.uPulse.value = 0.4; }
  /** Superfície real naquela direção: ponto, normal e distância. */
  surface(dir) {
    const yaw = Math.atan2(-dir.x, -dir.z), pitch = Math.asin(clamp(dir.y, -1, 1));
    const P = (a, b) => { const r = this.map.at(a, b), c = Math.cos(b); return r ? V(-Math.sin(a) * c * r, Math.sin(b) * r, -Math.cos(a) * c * r) : null; };
    const p = P(yaw, pitch);
    if (!p) {
      // Sem medida: vale o chão, ou uma parede imaginária.
      const r = dir.y < -0.1 ? Math.min(6, -EYE / dir.y) : 4;
      return { p: dir.clone().multiplyScalar(r), n: dir.y < -0.1 && r < 6 ? V(0, 1, 0) : dir.clone().negate(), r, floor: dir.y < -0.1 && r < 6 };
    }
    const e = 0.02, a = P(yaw + e, pitch), b = P(yaw - e, pitch), c = P(yaw, pitch + e), d = P(yaw, pitch - e);
    let n = dir.clone().negate();
    const flat = (u, v) => u && v && u.distanceTo(v) < 0.35 * p.length();
    if (flat(a, b) && flat(c, d)) { const q = b.sub(a).cross(c.sub(d)).normalize(); if (q.dot(n) < 0) q.negate(); if (q.dot(n) > 0.12) n = q; }
    const floor = p.y + EYE < 0.13;
    return { p, n: floor ? V(0, 1, 0) : n, r: p.length(), floor };
  }

  /* ---------- sangue, cacos e marcas ---------- */

  buildGore() {
    const N = (this.N = 420), g = new THREE.BufferGeometry();
    this.pp = new Float32Array(N * 3).fill(-99); this.pc = new Float32Array(N * 3); this.ps = new Float32Array(N); this.pi = 0;
    this.pv = Array.from({ length: N }, () => ({ v: V(0, 0, 0), life: 0, floor: 0, stain: null }));
    g.setAttribute("position", new THREE.BufferAttribute(this.pp, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("tint", new THREE.BufferAttribute(this.pc, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("size", new THREE.BufferAttribute(this.ps, 1).setUsage(THREE.DynamicDrawUsage));
    this.dots = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uPx: { value: 1 }, uLight: { value: 1 } }, transparent: true, depthWrite: false,
      vertexShader: "attribute vec3 tint; attribute float size; uniform float uPx; varying vec3 vC; void main(){ vC = tint; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = size * uPx / max(.2, -p.z); }",
      fragmentShader: "varying vec3 vC; uniform float uLight; void main(){ vec2 q = gl_PointCoord - .5; float r = length(q); if (r > .5) discard; vec3 c = vC * uLight * (1. + .7 * smoothstep(.3, 0., length(q + vec2(.14)))); gl_FragColor = vec4(c, smoothstep(.5, .36, r)); }",
    }));
    this.dots.frustumCulled = false;
    this.g.add(this.dots);
    this.splats = [7, 77, 777].map(splat);
    this.crackTex = crack();
    this.stains = Array.from({ length: 34 }, () => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.visible = false; m.renderOrder = -5; m.life = 0;
      this.g.add(m);
      return m;
    });
    this.si = 0;
    this.globs = new Map();
    this.globGeo = new THREE.IcosahedronGeometry(0.085, 2);
    this.globMat = new THREE.MeshStandardMaterial({ color: 0xaaf03a, emissive: 0x5da300, emissiveIntensity: 1.1, roughness: 0.15 });
  }
  burst(at, dir, color, n, { speed = 2.4, size = 0.035, up = 1.2, life = 0.9, stain = null } = {}) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const k = this.pi++ % this.N, q = this.pv[k], r = Math.random;
      this.pp.set([at.x, at.y, at.z], k * 3);
      const m = 0.55 + r() * 0.75;
      this.pc.set([c.r * m, c.g * m, c.b * m], k * 3);
      q.size = size * (0.35 + r() * r() * 1.5);
      q.v.set(r() - 0.5, r() - 0.35, r() - 0.5).multiplyScalar(speed * 1.1).addScaledVector(dir, speed * r());
      q.v.y += up * r();
      q.life = life * (0.6 + r() * 0.7);
      q.stain = i % 9 === 0 ? stain : null;
    }
  }
  /** Uma marca colada numa superfície. */
  mark(p, n, { tex, color = 0xffffff, size = 0.3, life = 14, opacity = 0.9 }) {
    const m = this.stains[this.si++ % this.stains.length];
    m.material.map = tex; m.material.color.set(color); m.material.needsUpdate = true;
    m.position.copy(p).addScaledVector(n, 0.012);
    m.lookAt(m.position.clone().add(n));
    m.rotateZ(Math.random() * TAU);
    m.scale.setScalar(size);
    Object.assign(m, { visible: true, life, full: opacity, age: 0 });
    return m;
  }
  /** Tiro que pegou na casa: furo na superfície medida, com o ângulo dela. */
  hole(dir) {
    const s = this.surface(dir);
    if (s.r > 8) return;
    this.mark(s.p, s.n, { tex: this.scene.holeTex, size: 0.1 + s.r * 0.012, life: 9, opacity: 1 });
    this.burst(s.p, s.n, 0xb9b2a6, 7, { speed: 1.1, size: 0.02, up: 0.5, life: 0.45 });
  }

  /* ---------- tiros ---------- */

  /** Primeira coisa viva numa direção. `pad` é a folga da mira em metros. */
  cast(dir, pad, all = false) {
    const wall = this.known ? this.surface(dir) : null, out = [];
    const stop = wall && !wall.floor ? wall.r * 1.05 + 0.08 : 60, o = V(0, 0, 0);
    for (const [id, m] of this.live) {
      if (m.gone) continue;
      let best = null, soft = null;
      // Longe da linha de tiro nem vale medir osso por osso.
      const c = m.root.position, near = c.x * dir.x + (c.y + 0.9) * dir.y + c.z * dir.z;
      if (near < -1) continue;
      for (const [zone, a, b, r] of m.volumes()) {
        const t = rayCapsule(o, dir, a, b, r);
        if (t !== null && t < stop && (!best || (zone === "head" && best.zone !== "head") || (zone === best.zone && t < best.t))) best = { id, zone, t };
        else if (t === null && !best) { const q = rayCapsule(o, dir, a, b, r + pad); if (q !== null && q < stop && (!soft || q < soft.t)) soft = { id, zone: zone === "head" ? "body" : zone, t: q }; }
      }
      const hit = best ?? soft;
      if (hit) out.push(hit);
    }
    for (const [id, m] of this.globs) { const t = rayCapsule(o, dir, m.position, m.position, 0.11 + pad); if (t !== null) out.push({ id, glob: true, t }); }
    out.sort((a, b) => a.t - b.t);
    return all ? out : out.slice(0, 1);
  }
  /**
   * Um disparo. `spread` em radianos, `pellets` bagos; `pierce` atravessa.
   * Devolve {foes:[{id, zone, far, part, at}], globs:[id], miss:[direções]}.
   */
  shoot({ pellets = 1, spread = 0, pierce = 1, pad = 0.04 }) {
    const look = this.scene.cam.quaternion, foes = new Map(), globs = new Set(), miss = [];
    for (let i = 0; i < pellets; i++) {
      const a = i * 2.39996, r = spread * Math.sqrt((i + 0.3) / pellets);
      const dir = V(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().applyQuaternion(look);
      const hits = this.cast(dir, pad, pierce > 1).slice(0, pierce);
      if (!hits.length) { miss.push(dir); continue; }
      for (const h of hits) {
        if (h.glob) { globs.add(h.id); continue; }
        const f = foes.get(h.id) ?? { id: h.id, zones: {}, n: 0, t: h.t, at: dir.clone().multiplyScalar(h.t), dir };
        f.zones[h.zone] = (f.zones[h.zone] ?? 0) + 1; f.n++;
        foes.set(h.id, f);
      }
      if (pierce > 1) miss.push(dir);
    }
    return {
      globs: [...globs], miss,
      foes: [...foes.values()].map((f) => {
        const zone = (f.zones.head ?? 0) >= Math.max(1, pellets * 0.25) ? "head" : f.zones.body || f.zones.head ? "body" : "limb";
        return { id: f.id, zone, far: f.t < 3 ? 0 : f.t < 5 ? 1 : 2, part: f.n / pellets, at: f.at, dir: f.dir };
      }),
    };
  }
  /** Reação visual a um acerto: `res` vem de HordeNet.strike. */
  wound(hit, res) {
    const m = this.live.get(hit.id), k = res.foe.kind, c = GORE[k], big = res.kill || res.dmg > 45;
    m?.hit(clamp(res.dmg / 45, 0.3, 1.6), Math.random() < 0.5 ? 1 : -1);
    const tex = this.splats[Math.floor(Math.random() * 3)];
    const stain = { tex, color: c, size: 0.16 + Math.random() * 0.2 };
    this.burst(hit.at, hit.dir, c, big ? 34 : 13, { speed: big ? 3 : 1.9, stain });
    this.burst(hit.at, hit.dir.clone().negate(), c, 6, { speed: 1.2, size: 0.028 });
    if (res.head && res.kill && m && !m.bug) {
      m.behead();
      const at = m.b.neck.localToWorld(V(0, 0.12, 0));
      this.burst(at, V(0, 1, 0), c, 46, { speed: 2.6, up: 2.4, size: 0.05, life: 1.2, stain });
      this.burst(at, V(0, 1, 0), 0xcfc3a0, 9, { speed: 2.6, up: 2, size: 0.04, life: 1 });
    }
    if (res.kill && m) {
      const p = m.root.position.clone();
      setTimeout(() => this.mark(V(p.x, p.y + 0.004, p.z), V(0, 1, 0), { tex, color: c, size: (m.bug ? 0.7 : 1.15) * m.size, life: 16 }), 420);
    }
    // O que passou direto suja a parede de trás.
    if (big) { const s = this.surface(hit.dir); if (s.r < hit.at.length() + 1.8 && s.r > hit.at.length()) this.mark(s.p, s.n, { tex, color: c, size: 0.35 + Math.random() * 0.35, life: 14 }); }
  }

  /* ---------- quadro ---------- */

  spawned(f) {
    if (f.act !== "rise") return;
    const y = f.y - EYE, wide = FOES[f.kind].boss ? 2.1 : FOES[f.kind].bug ? 0.7 : 1.35;
    this.mark(V(f.x, y, f.z), V(0, 1, 0), { tex: this.crackTex, size: wide, life: 7, opacity: 1 });
    this.burst(V(f.x, y + 0.05, f.z), V(0, 1, 0), 0x6b5d50, 34, { speed: 1.7, up: 2.4, size: 0.05, life: 1 });
  }
  clear() {
    for (const [, m] of this.live) this.beasts.give(m);
    this.live.clear();
    for (const [, m] of this.globs) m.removeFromParent();
    this.globs.clear();
    for (const m of this.stains) m.visible = false;
    for (const q of this.pv) q.life = 0;
  }
  show(on) { this.g.visible = on; }

  frame(dt, h, scan, px) {
    this.t += dt;
    const cam = this.scene.cam, u = this.u;
    cam.updateMatrixWorld();
    u.uUnproject.value.copy(cam.projectionMatrixInverse);
    u.uLook.value.setFromMatrix4(cam.matrixWorld);
    u.uFwd.value.set(0, 0, -1).applyQuaternion(cam.quaternion);
    u.uDepth.value.set(cam.near, cam.far);
    u.uTime.value = this.t;
    u.uScan.value += ((scan ? 1 : 0) - u.uScan.value) * Math.min(1, dt * 4);
    if (u.uPulse.value >= 0) { u.uPulse.value += dt * 5.5; if (u.uPulse.value > 11) u.uPulse.value = -1; }
    this.grid.visible = this.known && (u.uScan.value > 0.01 || u.uPulse.value >= 0);
    this.hide.visible = this.known;

    const seen = new Set();
    for (const f of h.foes) {
      seen.add(f.id);
      let m = this.live.get(f.id);
      if (!m) { m = this.beasts.take(f.kind, f.seed); this.live.set(f.id, m); this.g.add(m.root); this.spawned(f); }
      m.gone = f.act === "dead";
      m.pose(f, dt, this.t, -EYE);
      if (f.act === "rise" && f.k < 0.7 && Math.random() < dt * 14) this.burst(V(f.x, f.y - EYE + 0.05, f.z), V(0, 1, 0), 0x6b5d50, 3, { speed: 0.9, up: 1.6, size: 0.04, life: 0.7 });
    }
    for (const [id, m] of this.live) if (!seen.has(id)) { this.beasts.give(m); this.live.delete(id); }

    const fly = new Set();
    for (const g of h.globs) {
      fly.add(g.id);
      let m = this.globs.get(g.id);
      if (!m) { m = new THREE.Mesh(this.globGeo, this.globMat); this.globs.set(g.id, m); this.g.add(m); }
      m.position.set(g.x, g.y - EYE, g.z);
      m.scale.set(1 + 0.2 * Math.sin(this.t * 30), 1 + 0.2 * Math.cos(this.t * 27), 1);
      if (Math.random() < dt * 40) this.burst(m.position, V(0, 0, 0), 0x9be02c, 1, { speed: 0.3, up: 0, size: 0.04, life: 0.5 });
    }
    for (const [id, m] of this.globs) if (!fly.has(id)) { this.burst(m.position, V(0, 0, 0), 0x9be02c, 22, { speed: 2, size: 0.05 }); m.removeFromParent(); this.globs.delete(id); }

    for (let k = 0; k < this.N; k++) {
      const q = this.pv[k];
      if (q.life <= 0) { this.ps[k] = 0; continue; }
      q.life -= dt;
      q.v.y -= 9 * dt;
      const o = k * 3;
      this.pp[o] += q.v.x * dt; this.pp[o + 1] += q.v.y * dt; this.pp[o + 2] += q.v.z * dt;
      this.ps[k] = q.size * Math.min(1, q.life * 5);
      if (this.pp[o + 1] < -EYE + 0.01) {
        if (q.stain) this.mark(V(this.pp[o], -EYE, this.pp[o + 2]), V(0, 1, 0), q.stain);
        q.life = 0;
      }
    }
    for (const a of ["position", "tint", "size"]) this.dots.geometry.attributes[a].needsUpdate = true;
    this.dots.material.uniforms.uPx.value = px / (2 * Math.tan((cam.fov * Math.PI) / 360));
    for (const m of this.stains) {
      if (!m.visible) continue;
      m.age += dt; m.life -= dt;
      m.material.opacity = m.full * Math.min(1, m.age * 9, m.life * 0.7);
      if (m.life <= 0) m.visible = false;
    }
  }

  /* ---------- radar ---------- */

  /** A planta do cômodo vista de cima, em pontos: uma vez por mapa. */
  plan(room) {
    const { n } = GRID, c = (this.planC ??= document.createElement("canvas"));
    c.width = c.height = n;
    const x = c.getContext("2d"), im = x.createImageData(n, n);
    for (let k = 0; k < n * n; k++) {
      const h = room.grid[k];
      im.data.set(h < 0 ? [0, 0, 0, 0] : h === 0 ? [182, 255, 60, 46] : h >= 1.5 ? [255, 255, 255, 235] : [255, 210, 74, 190], k * 4);
    }
    x.putImageData(im, 0, 0);
    this.room = room;
  }
  radar(x, size, h, yaw, item) {
    const R = size / 2, m = R / 4.2; // 4,2 m de raio
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, size, size);
    x.save();
    x.translate(R, R);
    x.beginPath(); x.arc(0, 0, R - 1, 0, TAU); x.clip();
    x.fillStyle = "rgba(6,10,6,.62)"; x.fillRect(-R, -R, size, size);
    x.rotate(yaw);
    if (this.planC) { const w = GRID.n * GRID.cell * m; x.imageSmoothingEnabled = true; x.drawImage(this.planC, -w / 2, -w / 2, w, w); }
    for (const f of h.foes) {
      if (f.act === "dead") continue;
      const d = Math.hypot(f.x, f.z), k = Math.min(1, 4 / d), F = FOES[f.kind];
      x.fillStyle = F.bug ? "#ff9a3c" : "#ff2f4e";
      x.beginPath(); x.arc(f.x * k * m, f.z * k * m, R * (F.boss ? 0.13 : F.bug ? 0.055 : 0.08), 0, TAU); x.fill();
    }
    if (item) { x.fillStyle = "#7d95ff"; x.beginPath(); x.arc(item.x * m, item.z * m, R * 0.07, 0, TAU); x.fill(); }
    x.rotate(-yaw);
    const half = Math.atan(Math.tan((this.scene.cam.fov * Math.PI) / 360) * this.scene.cam.aspect);
    x.fillStyle = "rgba(255,255,255,.13)";
    x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R, -Math.PI / 2 - half, -Math.PI / 2 + half); x.fill();
    x.fillStyle = "#fff"; x.beginPath(); x.moveTo(0, -R * 0.11); x.lineTo(R * 0.08, R * 0.08); x.lineTo(-R * 0.08, R * 0.08); x.fill();
    x.restore();
    x.strokeStyle = "rgba(255,255,255,.7)"; x.lineWidth = size / 60;
    x.beginPath(); x.arc(R, R, R - x.lineWidth, 0, TAU); x.stroke();
  }
}
