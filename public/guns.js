/**
 * As armas em 3D (cm). O cano aponta para -Z, o eixo do cano fica perto de y=0
 * e o cabo é sempre no mesmo lugar, para a mesma mão direita servir em todas.
 */
import * as THREE from "three";

/** Perfil 2D (x,y) extrudado ao longo de Z, com chanfro. */
export function extrude(points, z0, z1, bevel = 0.12) {
  const sh = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: Math.abs(z1 - z0) - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1,
  });
  g.translate(0, 0, Math.min(z0, z1) + bevel);
  return g;
}
/** Perfil lateral (z,y) extrudado na largura. */
export function side(points, w, bevel = 0.15, holes = []) {
  const sh = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
  for (const h of holes) sh.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(-z, y))));
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: w - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10,
  });
  g.translate(0, 0, -w / 2 + bevel);
  g.rotateY(Math.PI / 2);
  return g;
}

const std = (color, metalness, roughness, more = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...more });
const add = (parent, g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); parent.add(o); return o; };
/** Cilindro deitado no eixo do cano, de z0 até z1. */
function tube(parent, m, r, z0, z1, y = 0, x = 0, r1 = r, seg = 24) {
  const o = add(parent, new THREE.CylinderGeometry(r1, r, Math.abs(z1 - z0), seg), m, x, y, (z0 + z1) / 2);
  o.rotation.x = -Math.PI / 2;
  return o;
}
const box = (parent, m, w, h, d, x, y, z) => add(parent, new THREE.BoxGeometry(w, h, d), m, x, y, z);

const GRIP = [[0.2, -2.6], [-4.4, -3], [-5.2, -5], [-2.6, -13], [2.6, -13], [1.2, -6.2], [0.2, -4.2]];
const guard = (g, m) => add(g, side(
  [[-3, -3], [-10.4, -2.8], [-10.8, -5.4], [-9.8, -6.3], [-5, -6.2], [-3.4, -5.6]], 1.1, 0.12,
  [[[-4.6, -3.4], [-4.9, -5.2], [-9.4, -5.4], [-9.8, -3.3]]]), m);
const trigger = (g, m) => add(g, side([[-6, -3], [-7, -3], [-7.5, -5], [-6.9, -5.1]], 0.6, 0.08), m);

export function buildGuns() {
  const steel = std(0x4a4e58, 0.92, 0.3), black = std(0x26282e, 0.85, 0.38);
  const dark = std(0x101114, 0.6, 0.6), poly = std(0x1a1b1f, 0.1, 0.62);
  const bright = std(0xb9bcc4, 1, 0.22), brass = std(0xe0a94a, 1, 0.25);
  const glow = new THREE.MeshBasicMaterial({ color: 0x8dff5a });
  const base = () => { const g = new THREE.Group(), slide = new THREE.Group(); g.add(slide); return { g, slide }; };
  return { pistol: pistol(), smg: smg(), shotgun: shotgun(), sniper: sniper(), revolver: revolver() };

  function pistol() {
    const { g, slide } = base();
    const tan = std(0xd98d52, 0.15, 0.5);
    add(slide, extrude([[-1.18, -1.15], [1.18, -1.15], [1.18, 0.55], [0.82, 1.12], [-0.82, 1.12], [-1.18, 0.55]], -18.4, 0, 0.12), steel);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const b = box(slide, dark, 0.1, 1.5, 0.2, s * 1.31, -0.25, -0.9 - i * 0.5);
        b.rotation.x = -0.12;
        if (i < 4) { const f = b.clone(); f.position.z = -15 - i * 0.5; slide.add(f); }
      }
    }
    box(slide, bright, 1.3, 0.75, 3.2, 0.72, 0.86, -6.6).rotation.z = -0.5;
    add(slide, extrude([[-0.72, -0.8], [0.72, -0.8], [0.72, 0.62], [-0.72, 0.62]], 0.02, 0.24, 0.05), tan);
    tube(slide, dark, 0.17, 0.31, 0.21, -0.1);
    // miras
    add(slide, extrude([[-0.95, 1.1], [0.95, 1.1], [0.85, 1.95], [0.3, 1.95], [0.3, 1.45], [-0.3, 1.45], [-0.3, 1.95], [-0.85, 1.95]], -1.5, -0.5, 0.05), dark);
    add(slide, extrude([[-0.24, 1.1], [0.24, 1.1], [0.18, 1.95], [-0.18, 1.95]], -17.6, -16.7, 0.04), dark);
    for (const x of [-0.58, 0.58]) add(slide, new THREE.CircleGeometry(0.12, 14), glow, x, 1.7, -0.44);
    add(slide, new THREE.CircleGeometry(0.15, 14), tan, 0, 1.74, -16.63);
    const barrel = add(g, new THREE.CylinderGeometry(0.62, 0.62, 5, 20, 1, true), bright, 0, 0.12, -16.3);
    barrel.rotation.x = Math.PI / 2;
    // armação, guarda-mato, cabo e pente
    add(g, side([[-0.2, -1.2], [-17.6, -1.2], [-17.6, -2.7], [-10.6, -2.95], [-9.8, -3.2], [-3.2, -3.3], [0.3, -2.3], [0.5, -1.7]], 2.1, 0.15), poly);
    for (let i = 0; i < 3; i++) box(g, dark, 2.5, 0.35, 0.45, 0, -2.2, -12.4 - i * 1.4);
    guard(g, poly);
    add(g, side(GRIP, 2.9, 0.4), poly);
    const mag = new THREE.Group();
    add(mag, side([[-0.6, -4], [-3.8, -4], [-1.3, -13.2], [1.9, -13.2]], 1.9, 0.12), steel);
    add(mag, side([[-2.4, -13.05], [2.8, -13.05], [3, -13.9], [-2.4, -13.9]], 2.8, 0.2), poly);
    g.add(mag);
    return { g, slide, mag, held: mag.clone(), travel: 4.3, lock: true, hand: "pistol", at: [0, 0, 0], ins: [0, 0, 0], muzzle: [0, 0.4, -21], eject: [1.2, 1.2, -6], kick: 13, flash: 1, reload: "pistol" };
  }

  function smg() {
    const { g, slide } = base();
    const blue = std(0x2f45ff, 0.35, 0.36);
    add(g, extrude([[-1.35, -1.25], [1.35, -1.25], [1.35, 0.7], [0.8, 1.35], [-0.8, 1.35], [-1.35, 0.7]], -16.5, 2.4, 0.16), black);
    add(g, side([[0.4, -1.1], [-14.9, -1.1], [-15.2, -4.6], [-11, -4.8], [-10.4, -3.2], [-3.2, -3.3], [0.3, -2.4]], 2.3, 0.18), poly);
    // telha azul com respiros
    add(g, extrude([[-1.55, -1.5], [-0.9, -2.1], [0.9, -2.1], [1.55, -1.5], [1.55, 0.6], [0.95, 1.25], [-0.95, 1.25], [-1.55, 0.6]], -26, -16.2, 0.2), blue);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const v = box(g, dark, 0.12, 0.62, 1.5, s * 1.56, 0, -18 - i * 2.1);
      v.rotation.x = 0.35;
    }
    tube(g, dark, 0.85, -26, -31.5, 0);
    for (let i = 0; i < 3; i++) tube(g, black, 0.98, -27 - i * 1.5, -27.6 - i * 1.5, 0);
    tube(g, bright, 0.5, -31.5, -31.6, 0);
    // trilho e mira de ponto vermelho
    for (let i = 0; i < 14; i++) box(g, dark, 1.3, 0.42, 0.5, 0, 1.55, 1.2 - i * 1.05);
    add(g, side([[-3.4, 1.7], [-8.4, 1.7], [-8.4, 2.4], [-3.4, 2.4]], 1.7, 0.1), dark);
    for (const x of [-1.25, 1.25]) box(g, dark, 0.28, 2.7, 2.6, x, 3.6, -6.8);
    box(g, dark, 2.78, 0.3, 2.6, 0, 4.95, -6.8);
    add(g, new THREE.PlaneGeometry(2.2, 2.5), new THREE.MeshBasicMaterial({ color: 0x5e7bff, transparent: true, opacity: 0.16, depthWrite: false }), 0, 3.6, -7.4);
    add(g, new THREE.CircleGeometry(0.13, 16), new THREE.MeshBasicMaterial({ color: 0xff2f4e, toneMapped: false }), 0, 3.6, -7.3);
    // ferrolho lateral
    box(g, dark, 0.1, 0.95, 4.6, 1.36, -0.05, -8.6);
    box(slide, bright, 0.12, 0.8, 3, 1.4, -0.05, -8.9);
    box(slide, steel, 1.1, 0.5, 0.7, 1.8, 0.25, -10);
    guard(g, poly); trigger(g, blue);
    add(g, side(GRIP, 2.8, 0.4), poly);
    // tampa e coronha de haste
    add(g, extrude([[-0.95, -0.95], [0.95, -0.95], [0.95, 0.5], [0.55, 0.95], [-0.55, 0.95], [-0.95, 0.5]], 2.3, 2.75, 0.1), blue);
    for (const x of [-0.75, 0.75]) tube(g, steel, 0.26, 2.4, 7.4, -0.55, x);
    add(g, side([[7, 0.1], [7.9, 0.1], [8.3, -4.6], [7.4, -4.6]], 1.9, 0.25), dark);
    const mag = new THREE.Group();
    add(mag, side([[-11.6, -4], [-14.6, -4], [-14.9, -8], [-16.3, -14.6], [-13.4, -15.2], [-11.9, -8.6]], 1.6, 0.14), steel);
    for (let i = 0; i < 4; i++) box(mag, brass, 1.62, 0.32, 1.1, 0, -6.4 - i * 1.7, -13.3 - i * 0.28);
    add(mag, side([[-13.1, -15], [-16.6, -14.4], [-16.8, -15.2], [-13.2, -15.9]], 2, 0.12), blue);
    g.add(mag);
    return { g, slide, mag, held: mag.clone(), travel: 2.6, hand: "fore", at: [0, -0.7, -21], ins: [0, -10, -14.5], muzzle: [0, 0, -34], eject: [1.6, 0.4, -8], kick: 6, flash: 0.75, reload: "mag" };
  }

  function shotgun() {
    const { g, slide } = base();
    const wood = std(0x8a3f1d, 0.05, 0.42), red = std(0xe3223f, 0.1, 0.45);
    add(g, side([[1.6, -2.7], [1.8, 0], [-0.4, 1.5], [-13.6, 1.5], [-14.4, 0.9], [-14.4, -2.7], [-10.4, -3.2], [-3, -3.2]], 2.9, 0.3), steel);
    box(g, dark, 0.1, 1.1, 4.4, 1.46, 0.2, -8.2);
    for (let i = 0; i < 9; i++) box(g, dark, 0.8, 0.14, 0.4, 0, 1.55, -1.6 - i * 1.3);
    tube(g, black, 1.02, -14, -42, 0.45);
    tube(g, dark, 0.8, -42, -42.05, 0.45);
    box(g, black, 0.5, 0.25, 27, 0, 1.6, -28);
    tube(g, black, 0.88, -14, -38.5, -1.65);
    tube(g, steel, 1, -38.5, -39.5, -1.65);
    box(g, black, 1.2, 2.6, 0.9, 0, -0.6, -36.5);
    add(g, new THREE.SphereGeometry(0.24, 14, 10), brass, 0, 1.9, -41.2);
    // cartuchos de reserva na lateral
    for (let i = 0; i < 4; i++) {
      const c = add(g, new THREE.CylinderGeometry(0.55, 0.55, 2.7, 16), red, -1.95, -0.5, -3.2 - i * 1.5);
      add(c, new THREE.CylinderGeometry(0.58, 0.58, 0.6, 16), brass, 0, -1.2, 0);
    }
    box(g, dark, 0.5, 1.1, 6.6, -1.6, -0.7, -5.4);
    // telha que corre
    tube(slide, wood, 1.75, -20.5, -30, -1.5, 0, 1.65);
    for (let i = 0; i < 7; i++) tube(slide, dark, 1.79 - i * 0.005, -21.6 - i * 1.15, -21.85 - i * 1.15, -1.5);
    guard(g, steel); trigger(g, dark);
    add(g, side(GRIP, 2.8, 0.45), wood);
    add(g, side([[1.4, -0.1], [13, -1.3], [13.4, -6.6], [10, -6], [1.6, -2.7]], 2.5, 0.45), wood);
    add(g, side([[13, -1.2], [14.2, -1.2], [14.5, -6.8], [13.3, -6.7]], 2.6, 0.2), dark);
    const held = new THREE.Group();
    const c = tube(held, red, 0.85, 1.6, -1.6, 0);
    add(c, new THREE.CylinderGeometry(0.9, 0.9, 0.8, 16), brass, 0, -1.4, 0);
    held.position.set(0, -4.2, -9);
    return { g, slide, mag: null, held, travel: 6.5, cycle: [0.22, 0.62], pump: true, hand: "fore", at: [0, -1.2, -25], ins: [0, -4.6, -9], muzzle: [0, 0.5, -44.5], eject: [1.8, 0.4, -8], shell: "red", kick: 25, flash: 1.7, reload: "shells" };
  }

  function sniper() {
    const { g, slide } = base();
    const green = std(0x46573a, 0.08, 0.6);
    const glass = new THREE.MeshStandardMaterial({ color: 0x2a3a8c, metalness: 1, roughness: 0.12, emissive: 0x05081c });
    // coronha inteiriça
    add(g, side([[0.6, -0.9], [-28.5, -0.9], [-28.8, -2.6], [-15.6, -3.4], [-15.3, -4.4], [-10.8, -4.4], [-10.4, -3.2], [-3, -3.2], [0.4, -2.5]], 3, 0.35), green);
    add(g, side([[0.4, -0.7], [2.4, 0.5], [13.6, 0.7], [14, -6.4], [9.6, -5.4], [1.5, -2.8]], 2.7, 0.45), green);
    add(g, side([[13.6, 0.7], [14.8, 0.7], [15.2, -6.6], [14, -6.5]], 2.8, 0.2), dark);
    add(g, side(GRIP, 2.8, 0.45), green);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) box(g, dark, 0.12, 0.6, 2.2, s * 1.5, -1.9, -18.4 - i * 3);
    tube(g, black, 1.2, 1.4, -15.5, 0.35);
    tube(g, black, 0.95, -15.5, -46, 0.35, 0, 0.72);
    tube(g, dark, 1.1, -46, -50.5, 0.35);
    for (let i = 0; i < 3; i++) box(g, bright, 2.3, 0.7, 0.35, 0, 0.35, -47 - i * 1.2);
    guard(g, black); trigger(g, bright);
    // luneta
    for (const z of [-3, -11]) { box(g, dark, 1.2, 1.5, 1.4, 0, 2, z); tube(g, dark, 1.35, z + 0.7, z - 0.7, 3.7); }
    tube(g, black, 1.12, 1, -15, 3.7);
    tube(g, black, 1.12, -15, -17.5, 3.7, 0, 1.85);
    tube(g, black, 1.85, -17.5, -21, 3.7);
    tube(g, black, 1.45, 5, 1, 3.7, 0, 1.45);
    tube(g, dark, 1.52, 4.6, 3.4, 3.7);
    add(g, new THREE.CircleGeometry(1.22, 28), glass, 0, 3.7, 5.03);
    add(g, new THREE.CylinderGeometry(0.62, 0.62, 1.1, 18), dark, 0, 5.2, -7);
    const w = add(g, new THREE.CylinderGeometry(0.62, 0.62, 1.1, 18), dark, 1.5, 3.7, -7);
    w.rotation.z = Math.PI / 2;
    // ferrolho: gira para cima e corre para trás
    slide.position.y = 0.35;
    tube(slide, bright, 0.72, 2.6, -6, 0);
    const arm = add(slide, new THREE.CylinderGeometry(0.3, 0.3, 2.8, 12), bright, 2, -0.75, -1.2);
    arm.rotation.z = 1.15;
    add(slide, new THREE.SphereGeometry(0.68, 18, 14), dark, 3.4, -1.4, -1.2);
    const mag = new THREE.Group();
    add(mag, side([[-11.2, -3.6], [-15, -3.6], [-15.4, -8.4], [-11.6, -8.8]], 1.9, 0.16), black);
    g.add(mag);
    return { g, slide, mag, held: mag.clone(), travel: 5, lift: 0.95, cycle: [0.4, 1.0], hand: "fore", at: [0, -0.7, -23.5], ins: [0, -5.6, -13.3], muzzle: [0, 0.35, -53], eject: [1.4, 1, -5], shell: "long", kick: 24, flash: 1.4, reload: "mag" };
  }

  function revolver() {
    const { g, slide } = base();
    const nickel = std(0xd5d8e2, 0.78, 0.24), wood = std(0x6d2c17, 0.05, 0.36);
    add(g, side([[0.2, -2.6], [0.9, 0.2], [-0.8, 2], [-9.6, 2], [-9.6, -2.9], [-3, -3.2]], 1.7, 0.2,
      [[[-2.6, 1.45], [-8.3, 1.45], [-8.3, -2.35], [-2.6, -2.35]]]), nickel);
    tube(g, nickel, 0.98, -9.5, -23.5, 0.75);
    tube(g, dark, 0.56, -23.5, -23.56, 0.75);
    add(g, side([[-9.4, 0], [-22.9, 0], [-23.3, -0.9], [-22, -1.35], [-9.4, -1.5]], 1.25, 0.2), nickel);
    add(g, side([[-9.4, 1.5], [-23.2, 1.5], [-23.2, 2.15], [-9.4, 2.15]], 0.75, 0.08), nickel);
    for (let i = 0; i < 4; i++) box(g, dark, 0.8, 0.3, 1.6, 0, 1.72, -11.5 - i * 3);
    add(g, side([[-20.4, 2.1], [-22.9, 2.1], [-22.7, 3.2]], 0.35, 0.04), std(0xff5a2a, 0.1, 0.5));
    for (const x of [-0.42, 0.42]) box(g, dark, 0.3, 0.6, 0.7, x, 2.3, -1.2);
    const hammer = add(g, side([[0, -0.2], [0.8, -0.4], [2.1, 1.7], [1.5, 2.3], [0.5, 1.4]], 0.6, 0.06), dark, 0, 0.4, 0.2);
    guard(g, nickel); trigger(g, dark);
    add(g, side([[0.4, -2.5], [-3.4, -3.1], [-4.4, -5.2], [-2.4, -12.4], [3.2, -13], [1.6, -6.4], [0.8, -4]], 2.8, 0.5), wood);
    for (const x of [-1.42, 1.42]) { const m = tube(g, brass, 0.36, 0, 0.12, -7.5, x); m.rotation.set(0, 0, Math.PI / 2); m.position.z = -1.6; }
    // tambor num eixo que abre para a esquerda
    const crane = new THREE.Group(), drum = new THREE.Group();
    tube(drum, nickel, 1.95, -2.8, -8.1, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, b = a + Math.PI / 6;
      tube(drum, dark, 0.42, -4.4, -8.16, Math.cos(b) * 1.95, Math.sin(b) * 1.95);
      tube(drum, brass, 0.5, -2.72, -2.9, Math.cos(a) * 1.18, Math.sin(a) * 1.18);
      tube(drum, dark, 0.46, -8.1, -8.13, Math.cos(a) * 1.18, Math.sin(a) * 1.18);
    }
    crane.add(drum);
    crane.position.y = -0.45;
    g.add(crane);
    const held = new THREE.Group();
    tube(held, dark, 1.5, 1.6, 0.4, 0);
    for (let i = 0; i < 6; i++) tube(held, brass, 0.42, 0.4, -2, Math.cos((i / 6) * 6.283) * 1.1, Math.sin((i / 6) * 6.283) * 1.1);
    held.position.set(-3.2, -0.45, -0.8);
    return { g, slide, mag: null, crane, drum, hammer, held, travel: 0, hand: "pistol", at: [0, 0, 0], ins: [-0.5, 5.5, 5], muzzle: [0, 0.75, -26], eject: null, kick: 21, flash: 1.35, reload: "drum" };
  }
}
