/**
 * Tudo que é 3D por cima da câmera: a arma com as mãos (cm, presa à tela) e o
 * mundo (m, preso à direção para onde o celular aponta).
 */
import * as THREE from "three";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (t) => t * t * (3 - 2 * t);
/** Interpola quadros-chave [[t, v...], ...]. */
function keys(track, t) {
  if (t <= track[0][0]) return track[0].slice(1);
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i];
    if (t <= b[0]) {
      const k = ease((t - a[0]) / (b[0] - a[0]));
      return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k);
    }
  }
  return track[track.length - 1].slice(1);
}

function studio(renderer) {
  // Um estúdio escuro com painéis de luz: é o que dá o brilho no metal e no couro.
  const s = new THREE.Scene();
  const box = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x343a48, side: THREE.BackSide }));
  s.add(box);
  const panel = (x, y, z, w, h, c, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(0, 8, -1, 7, 5, 0xffffff, 9);
  panel(-8, 3, 1, 3, 6, 0xbcd0ff, 6);
  panel(8, 2, 3, 2, 6, 0xffe3c8, 5);
  panel(0, 1, 9, 8, 2, 0xffffff, 1.6);
  const g = new THREE.PMREMGenerator(renderer);
  const t = g.fromScene(s, 0.03).texture;
  g.dispose();
  return t;
}

/** Perfil 2D (x,y) extrudado ao longo de Z, com chanfro. */
function extrude(points, z0, z1, bevel = 0.12) {
  const sh = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: Math.abs(z1 - z0) - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1,
  });
  g.translate(0, 0, Math.min(z0, z1) + bevel);
  return g;
}
/** Perfil lateral (z,y) extrudado na largura. */
function side(points, w, bevel = 0.15, holes = []) {
  const sh = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
  for (const h of holes) sh.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(-z, y))));
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: w - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10,
  });
  g.translate(0, 0, -w / 2 + bevel);
  g.rotateY(Math.PI / 2);
  return g;
}

function radial(stops, size = 128) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d");
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}
function flashTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d");
  x.translate(128, 128);
  x.globalCompositeOperation = "lighter";
  for (let i = 0; i < 9; i++) {
    x.save();
    x.rotate((i / 9) * Math.PI * 2 + (i % 2) * 0.2);
    const L = i % 2 ? 80 : 124;
    const g = x.createLinearGradient(0, 0, L, 0);
    g.addColorStop(0, "rgba(255,244,210,.95)");
    g.addColorStop(0.5, "rgba(255,176,66,.5)");
    g.addColorStop(1, "rgba(255,110,20,0)");
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(0, -13); x.quadraticCurveTo(L * 0.5, -9, L, 0); x.quadraticCurveTo(L * 0.5, 9, 0, 13);
    x.fill();
    x.restore();
  }
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 60);
  g.addColorStop(0, "#fff"); g.addColorStop(0.4, "rgba(255,226,150,.8)"); g.addColorStop(1, "rgba(255,150,40,0)");
  x.fillStyle = g;
  x.fillRect(-128, -128, 256, 256);
  return new THREE.CanvasTexture(c);
}
function holeTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  x.translate(64, 64);
  const g = x.createRadialGradient(0, 0, 4, 0, 0, 40);
  g.addColorStop(0, "rgba(8,8,10,1)"); g.addColorStop(0.3, "rgba(20,20,24,.95)");
  g.addColorStop(0.42, "rgba(60,58,56,.55)"); g.addColorStop(1, "rgba(60,58,56,0)");
  x.fillStyle = g;
  x.fillRect(-64, -64, 128, 128);
  x.strokeStyle = "rgba(25,25,28,.7)";
  for (let i = 0; i < 9; i++) {
    let a = i * 0.7 + Math.sin(i * 5) * 0.3, r = 10;
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    for (let k = 0; k < 3; k++) { a += Math.sin(i * 9 + k * 4) * 0.22; r += 9 + (i % 3) * 3; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    x.stroke();
  }
  return new THREE.CanvasTexture(c);
}

/** Grão de couro: células com vinco escuro, repetível. */
function leatherTexture() {
  const n = 128, c = document.createElement("canvas");
  c.width = c.height = n;
  const x = c.getContext("2d"), im = x.createImageData(n, n), pts = [];
  for (let i = 0; i < 150; i++) pts.push([Math.random() * n, Math.random() * n]);
  for (let y = 0; y < n; y++) for (let i = 0; i < n; i++) {
    let a = 1e9, b = 1e9;
    for (const [px, py] of pts) {
      let dx = Math.abs(px - i), dy = Math.abs(py - y);
      dx = Math.min(dx, n - dx); dy = Math.min(dy, n - dy);
      const d = dx * dx + dy * dy;
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    const v = clamp((Math.sqrt(b) - Math.sqrt(a)) / 4, 0, 1) * 255, o = (y * n + i) * 4;
    im.data[o] = im.data[o + 1] = im.data[o + 2] = v;
    im.data[o + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export class Scene {
  constructor(canvas) {
    const r = (this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" }));
    r.setClearColor(0, 0);
    r.autoClear = false;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    this.world = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(48, 2, 0.05, 50);
    this.view = new THREE.Scene();
    this.vcam = new THREE.PerspectiveCamera(40, 2, 1, 200);
    this.env = studio(r);
    this.world.environment = this.view.environment = this.env;
    this.key = new THREE.DirectionalLight(0xffffff, 1.5);
    this.key.position.set(-6, 14, 8);
    this.view.add(this.key);
    const wk = new THREE.DirectionalLight(0xffffff, 1.6);
    wk.position.set(-2, 5, 3);
    this.world.add(wk);
    this.look = new THREE.Quaternion();
    this.prev = new THREE.Quaternion();
    this.sway = { x: 0, y: 0 };
    this.t = 0;
    this.kick = 0; this.kickV = 0; this.slideT = 9; this.flash = 0;
    this.anim = null;
    this.lower = 1; this.lowerTo = 1; this.empty = false;
    this.decals = []; this.shells = [];
    this.light = new THREE.Color(1, 1, 1);
    this.buildGun();
    this.buildItems();
    this.buildDrone();
  }

  async load() {
    const buf = await (await fetch("models/hands.bin")).arrayBuffer();
    const dv = new DataView(buf);
    let o = 0;
    const grain = leatherTexture();
    const glove = new THREE.MeshStandardMaterial({ color: 0x24262e, roughness: 0.43, metalness: 0.08, bumpMap: grain, bumpScale: 0.45 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x262f55, roughness: 0.95, bumpMap: grain, bumpScale: 0.9 });
    const parts = [];
    while (o < buf.byteLength) {
      const nv = dv.getUint32(o, true), ni = dv.getUint32(o + 4, true);
      o += 8;
      const p = new Int16Array(buf, o, nv * 3);
      o += Math.ceil((nv * 6) / 4) * 4;
      const n = new Int8Array(buf, o, nv * 3);
      o += Math.ceil((nv * 3) / 4) * 4;
      const ix = new Uint32Array(buf, o, ni);
      o += ni * 4;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(p, (v) => v / 500), 3));
      g.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(n, (v) => v / 127), 3));
      const uv = new Float32Array(nv * 2);
      for (let i = 0; i < nv; i++) {
        uv[i * 2] = (p[i * 3] / 500) * 0.8 + (p[i * 3 + 1] / 500) * 0.45;
        uv[i * 2 + 1] = (p[i * 3 + 2] / 500) * 0.8 + (p[i * 3 + 1] / 500) * 0.5;
      }
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setIndex(new THREE.BufferAttribute(ix, 1));
      parts.push(new THREE.Mesh(g, parts.length < 2 ? glove : cloth));
    }
    this.gun.add(parts[0], parts[2]);
    this.left.add(parts[1], parts[3]);
  }

  buildGun() {
    const steel = new THREE.MeshStandardMaterial({ color: 0x4a4e58, metalness: 0.92, roughness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x101114, metalness: 0.6, roughness: 0.6 });
    const poly = new THREE.MeshStandardMaterial({ color: 0x1a1b1f, metalness: 0.1, roughness: 0.62 });
    const tan = new THREE.MeshStandardMaterial({ color: 0xd98d52, metalness: 0.15, roughness: 0.5 });
    const bright = new THREE.MeshStandardMaterial({ color: 0xb9bcc4, metalness: 1, roughness: 0.22 });
    const glow = new THREE.MeshBasicMaterial({ color: 0x8dff5a });
    const rig = (this.rig = new THREE.Group());
    const gun = (this.gun = new THREE.Group());
    this.left = new THREE.Group();
    const slide = (this.slide = new THREE.Group());
    const M = (g, m, parent = gun) => { const o = new THREE.Mesh(g, m); parent.add(o); return o; };

    // ferrolho
    M(extrude([[-1.18, -1.15], [1.18, -1.15], [1.18, 0.55], [0.82, 1.12], [-0.82, 1.12], [-1.18, 0.55]], -18.4, 0, 0.12), steel, slide);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const b = M(new THREE.BoxGeometry(0.1, 1.5, 0.2), dark, slide);
        b.position.set(s * 1.31, -0.25, -0.9 - i * 0.5);
        b.rotation.x = -0.12;
        if (i < 4) { const f = b.clone(); f.position.z = -15 - i * 0.5; slide.add(f); }
      }
    }
    const port = M(new THREE.BoxGeometry(1.3, 0.75, 3.2), bright, slide);
    port.position.set(0.72, 0.86, -6.6);
    port.rotation.z = -0.5;
    const plate = M(extrude([[-0.72, -0.8], [0.72, -0.8], [0.72, 0.62], [-0.72, 0.62]], 0.02, 0.24, 0.05), tan, slide);
    plate.position.z = 0;
    const pin = M(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 14), dark, slide);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(0, -0.1, 0.26);
    // miras
    M(extrude([[-0.95, 1.1], [0.95, 1.1], [0.85, 1.95], [0.3, 1.95], [0.3, 1.45], [-0.3, 1.45], [-0.3, 1.95], [-0.85, 1.95]], -1.5, -0.5, 0.05), dark, slide);
    M(extrude([[-0.24, 1.1], [0.24, 1.1], [0.18, 1.95], [-0.18, 1.95]], -17.6, -16.7, 0.04), dark, slide);
    const dot = new THREE.CircleGeometry(0.12, 14);
    for (const x of [-0.58, 0.58]) M(dot, glow, slide).position.set(x, 1.7, -0.44);
    const fd = M(new THREE.CircleGeometry(0.15, 14), tan, slide);
    fd.position.set(0, 1.74, -16.63);
    // cano e boca
    const barrel = M(new THREE.CylinderGeometry(0.62, 0.62, 5, 20, 1, true), bright, gun);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.12, -16.3);

    // armação
    M(side([[-0.2, -1.2], [-17.6, -1.2], [-17.6, -2.7], [-10.6, -2.95], [-9.8, -3.2], [-3.2, -3.3], [0.3, -2.3], [0.5, -1.7]], 2.1, 0.15), poly);
    for (let i = 0; i < 3; i++) M(new THREE.BoxGeometry(2.5, 0.35, 0.45), dark).position.set(0, -2.2, -12.4 - i * 1.4);
    // guarda-mato
    M(side(
      [[-3, -3], [-10.4, -2.8], [-10.8, -5.4], [-9.8, -6.3], [-5, -6.2], [-3.4, -5.6]], 1.1, 0.12,
      [[[-4.6, -3.4], [-4.9, -5.2], [-9.4, -5.4], [-9.8, -3.3]]]), poly);
    // cabo
    M(side([[0.2, -2.6], [-4.4, -3], [-5.2, -5], [-2.6, -13], [2.6, -13], [1.2, -6.2], [0.2, -4.2]], 2.9, 0.4), poly);
    const mag = (this.mag = new THREE.Group());
    M(side([[-0.6, -4], [-3.8, -4], [-1.3, -13.2], [1.9, -13.2]], 1.9, 0.12), steel, mag);
    M(side([[-2.4, -13.05], [2.8, -13.05], [3, -13.9], [-2.4, -13.9]], 2.8, 0.2), poly, mag);
    gun.add(mag);
    this.left.magInHand = mag.clone();
    this.left.magInHand.visible = false;
    this.left.add(this.left.magInHand);
    gun.add(slide);
    rig.add(gun, this.left);
    this.view.add(rig);

    // clarão
    const tex = flashTexture();
    const fm = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.muzzle = new THREE.Sprite(fm);
    this.muzzle.position.set(0, 0.4, -21);
    gun.add(this.muzzle);
    this.muzzleLight = new THREE.PointLight(0xffb45c, 0, 60, 1.2);
    this.muzzleLight.position.set(0, 3, -19);
    gun.add(this.muzzleLight);
    this.smokeTex = radial([[0, "rgba(220,222,230,.5)"], [0.5, "rgba(200,204,214,.18)"], [1, "rgba(200,204,214,0)"]]);
    this.smoke = Array.from({ length: 5 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.life = 9;
      this.view.add(s);
      return s;
    });
    const brass = new THREE.MeshStandardMaterial({ color: 0xe0a94a, metalness: 1, roughness: 0.25 });
    const sg = new THREE.CylinderGeometry(0.45, 0.45, 1.9, 12);
    this.shells = Array.from({ length: 6 }, () => {
      const m = new THREE.Mesh(sg, brass);
      m.life = 9; m.visible = false; m.v = V(0, 0, 0);
      this.view.add(m);
      return m;
    });
    this.shellI = 0; this.smokeI = 0;
  }

  buildItems() {
    const steel = new THREE.MeshStandardMaterial({ color: 0x30343d, metalness: 0.85, roughness: 0.35 });
    const poly = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.6 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xe0a94a, metalness: 1, roughness: 0.25 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.5 });
    const red = new THREE.MeshStandardMaterial({ color: 0xff2f4e, roughness: 0.45, emissive: 0x55000c });
    const blue = new THREE.MeshStandardMaterial({ color: 0x2b3cff, roughness: 0.5, emissive: 0x0a0f55 });
    const B = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
    const mag = new THREE.Group();
    mag.add(B(0.1, 0.34, 0.16, steel), B(0.13, 0.035, 0.2, poly, 0, -0.18, 0));
    for (let i = 0; i < 4; i++) mag.add(B(0.104, 0.012, 0.09, brass, 0, 0.1 - i * 0.06, 0));
    const bullet = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.1, 4, 12), brass);
    bullet.rotation.x = Math.PI / 2;
    bullet.position.y = 0.2;
    mag.add(bullet);
    mag.rotation.x = 0.15;
    const kit = new THREE.Group();
    kit.add(B(0.38, 0.27, 0.16, white), B(0.18, 0.055, 0.17, red), B(0.055, 0.18, 0.17, red));
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.016, 8, 20, Math.PI), white);
    h.position.y = 0.135;
    kit.add(h);
    const vest = new THREE.Group();
    const sh = new THREE.Shape([[-0.17, 0.2], [-0.09, 0.2], [-0.05, 0.1], [0.05, 0.1], [0.09, 0.2], [0.17, 0.2], [0.21, 0.02], [0.19, -0.2], [-0.19, -0.2], [-0.21, 0.02]].map((p) => new THREE.Vector2(...p)));
    const vg = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3 });
    vg.translate(0, 0, -0.04);
    vest.add(new THREE.Mesh(vg, blue), B(0.24, 0.1, 0.03, poly, 0, -0.03, 0.07), B(0.24, 0.07, 0.03, poly, 0, -0.14, 0.07));
    this.items = { mag, kit, vest };
    this.item = new THREE.Group();
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radial([[0, "rgba(140,170,255,.75)"], [0.35, "rgba(70,90,255,.3)"], [1, "rgba(40,50,255,0)"]]),
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    this.halo.scale.setScalar(1.3);
    const ring = (this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.008, 8, 48), new THREE.MeshBasicMaterial({ color: 0xaab8ff, toneMapped: false })));
    this.item.add(this.halo, mag, kit, vest, ring);
    this.item.visible = false;
    this.world.add(this.item);
    this.holeTex = holeTexture();
  }

  buildDrone() {
    const shell = new THREE.MeshStandardMaterial({ color: 0xe9ecf5, metalness: 0.25, roughness: 0.32 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14161d, metalness: 0.6, roughness: 0.4 });
    const eye = (this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2f4e, toneMapped: false }));
    const d = (this.drone = new THREE.Group());
    d.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 20), shell));
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 12, 40), dark);
    d.add(band);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 28), dark);
    socket.rotation.x = Math.PI / 2;
    socket.position.z = 0.17;
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.066, 20, 14), eye);
    iris.position.z = 0.19;
    d.add(socket, iris);
    this.rotors = [];
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.26, 4, 8), dark);
      arm.position.set(x * 0.2, 0.08, z * 0.13);
      arm.rotation.set(0, Math.atan2(-z * 0.13, x * 0.2), Math.PI / 2 - 0.1);
      const guard = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.011, 8, 28), shell);
      guard.rotation.x = Math.PI / 2;
      guard.position.set(x * 0.34, 0.12, z * 0.2);
      const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.006, 0.022), dark);
      rotor.position.copy(guard.position);
      this.rotors.push(rotor);
      d.add(arm, guard, rotor);
    }
    d.visible = false;
    d.dir = { yaw: 0, pitch: 0 }; d.goal = { yaw: 0, pitch: 0 }; d.hurt = 0; d.dist = 3.2;
    this.world.add(d);
  }

  resize(w, h) {
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.r.setSize(w, h, false);
    for (const c of [this.cam, this.vcam]) { c.aspect = w / h; c.updateProjectionMatrix(); }
    this.aspect = w / h;
  }

  /** Cor média do ambiente (0..1): a arma escurece junto com a sala. */
  ambient(r, g, b) {
    const l = Math.max(0.02, (r + g + b) / 3);
    const k = clamp(0.35 + l * 1.5, 0.45, 1.35);
    this.light.lerp(new THREE.Color((k * (0.7 + (0.3 * r) / l)), (k * (0.7 + (0.3 * g) / l)), (k * (0.7 + (0.3 * b) / l))), 0.15);
  }

  fire(empty) {
    this.kickV += 13;
    this.slideT = 0;
    this.empty = empty;
    this.flash = 1;
    this.muzzle.material.rotation = Math.random() * 6.28;
    this.muzzle.scale.setScalar(10 + Math.random() * 5);
    const s = this.shells[this.shellI++ % this.shells.length];
    s.life = 0; s.visible = true;
    s.position.copy(this.slide.localToWorld(V(1.2, 1.2, -6)));
    s.v.set(16 + Math.random() * 10, 26 + Math.random() * 8, 14 + Math.random() * 8);
    s.rotation.set(1.2, 0, 1.5);
    const m = this.smoke[this.smokeI++ % this.smoke.length];
    m.life = 0;
    m.position.copy(this.gun.localToWorld(V(0, 0.6, -21)));
  }
  reload(sec) { this.anim = { k: "reload", t: 0, d: sec }; this.dropped = null; }
  heal(sec) { this.anim = { k: "heal", t: 0, d: sec }; }
  cancel() { this.anim = null; }
  raise() { this.lowerTo = 0; this.empty = false; }
  hide() { this.lowerTo = 1; this.anim = null; }
  hurt() { this.kickV -= 7; this.sway.x += 1.6; }

  dirOf(yaw, pitch, dist = 1) {
    const c = Math.cos(pitch);
    return V(-Math.sin(yaw) * c * dist, Math.sin(pitch) * dist, -Math.cos(yaw) * c * dist);
  }
  /** Para onde o celular aponta: guinada e inclinação, em radianos. */
  heading() {
    const f = V(0, 0, -1).applyQuaternion(this.look);
    return { yaw: Math.atan2(-f.x, -f.z), pitch: Math.asin(clamp(f.y, -1, 1)) };
  }
  /** Posição na tela (0..1) e ângulo até o centro, de um ponto do mundo. */
  project(obj) {
    const f = V(0, 0, -1).applyQuaternion(this.look);
    const ang = f.angleTo(obj.position);
    const local = obj.position.clone().applyQuaternion(this.look.clone().invert());
    const p = obj.position.clone().project(this.cam);
    return { x: (p.x + 1) / 2, y: (1 - p.y) / 2, ang, front: local.z < 0, side: Math.atan2(local.x, -local.z), up: local.y };
  }

  showItem(type, yaw, pitch) {
    for (const k in this.items) this.items[k].visible = k === type;
    this.item.position.copy(this.dirOf(yaw, pitch, 2.4));
    this.item.visible = true;
    this.item.born = this.t;
  }
  hideItem() { this.item.visible = false; }

  hole({ yaw, pitch }) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2),
      new THREE.MeshBasicMaterial({ map: this.holeTex, transparent: true, depthWrite: false, toneMapped: false }));
    m.position.copy(this.dirOf(yaw + (Math.random() - 0.5) * 0.02, pitch + (Math.random() - 0.5) * 0.02, 4));
    m.lookAt(0, 0, 0);
    m.life = 0;
    this.world.add(m);
    this.decals.push(m);
    if (this.decals.length > 14) this.kill(this.decals.shift());
  }
  kill(m) { this.world.remove(m); m.geometry.dispose(); m.material.dispose(); }

  droneTo(yaw, pitch, now = false) {
    this.drone.goal = { yaw, pitch };
    if (now) this.drone.dir = { yaw, pitch };
    this.drone.visible = true;
  }
  /** O centro da mira está sobre o drone? "head" é o olho. */
  droneHit() {
    if (!this.drone.visible) return null;
    const { ang } = this.project(this.drone);
    const a = Math.atan(0.055 / this.drone.dist), b = Math.atan(0.3 / this.drone.dist);
    return ang < a ? "head" : ang < b ? "body" : null;
  }

  render(dt) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const t = this.t;
    // ── arma: molas e quadros-chave ──
    const d = this.prev.clone().invert().multiply(this.look);
    this.prev.copy(this.look);
    const yawV = clamp(d.y * 2, -0.12, 0.12), pitV = clamp(d.x * 2, -0.12, 0.12);
    const damp = Math.exp(-9 * dt);
    this.sway.x = this.sway.x * damp + yawV * 9;
    this.sway.y = this.sway.y * damp + pitV * 9;
    this.sway.x = clamp(this.sway.x, -2.4, 2.4);
    this.sway.y = clamp(this.sway.y, -1.6, 1.6);
    this.kickV += (-this.kick * 210 - this.kickV * 19) * dt;
    this.kick += this.kickV * dt * 1.6;
    this.lower += (this.lowerTo - this.lower) * (1 - Math.exp(-9 * dt));
    this.slideT += dt;

    let rx = 0, rz = 0, ry = 0, gx = 0, gy = 0, gz = 0;
    let L = [0, 0, 0, 0], back = this.slideT < 0.11 ? Math.sin((this.slideT / 0.11) * Math.PI) : 0;
    if (this.empty && this.slideT > 0.05) back = 0.92;
    this.mag.position.set(0, 0, 0);
    this.mag.visible = true;
    this.left.magInHand.visible = false;
    if (this.anim) {
      const a = this.anim;
      a.t += dt;
      const k = a.t / a.d;
      if (a.k === "reload") {
        [rx, rz, gy, gz] = keys([[0, 0, 0, 0, 0], [0.14, 0.32, 0.5, 2.6, 1.5], [0.68, 0.34, 0.46, 2.8, 1.5], [0.72, 0.42, 0.46, 3.6, 1.5], [0.8, 0.1, -0.16, 1, 2], [0.9, 0.12, -0.2, 1, 2.6], [1, 0, 0, 0, 0]], k);
        L = keys([[0, 0, 0, 0, 0], [0.14, -5, -10, 6, 0], [0.32, -7, -24, 10, 0], [0.42, -7, -24, 10, 0], [0.63, -0.5, -6.5, 1.5, 0], [0.7, 0, -0.6, 0.4, 0], [0.76, 1, 1, 2, 0], [0.84, 2.6, 6.6, 1.5, 0], [0.91, 2.6, 6.6, 7, 0], [1, 0, 0, 0, 0]], k);
        const drop = clamp((k - 0.12) / 0.2, 0, 1);
        this.mag.position.set(0, -40 * drop * drop, 8 * drop * drop);
        this.mag.visible = k < 0.32 || k >= 0.69;
        if (k >= 0.69) this.mag.position.set(0, 0, 0);
        this.left.magInHand.visible = k > 0.36 && k < 0.69;
        if (k > 0.83 && k < 0.93) back = clamp((k - 0.83) / 0.07, 0, 1);
        if (k >= 0.92) this.empty = false;
        else if (this.empty && k < 0.83) back = 0.92;
      } else {
        [rx, rz, gy, gx, ry] = keys([[0, 0, 0, 0, 0, 0], [0.16, -0.5, 0.5, -9, 3, 0.35], [0.86, -0.5, 0.5, -9, 3, 0.35], [1, 0, 0, 0, 0, 0]], k);
        L = keys([[0, 0, 0, 0, 0], [0.16, -4, -16, 4, 0], [0.86, -4, -16, 4, 0], [1, 0, 0, 0, 0]], k);
      }
      if (k >= 1) this.anim = null;
    }
    this.left.position.set(L[0], L[1], L[2]);
    this.slide.position.z = back * 4.3;
    const bob = Math.sin(t * 1.7) * 0.12, bobx = Math.cos(t * 1.1) * 0.1;
    const wide = clamp((this.aspect || 2) / 2, 0.75, 1.15);
    this.rig.position.set(6.4 * wide + this.sway.x + bobx + gx, -6.3 + this.sway.y * -1 + bob + gy - this.lower * 26, -34 + this.kick * 2.6 + gz);
    this.rig.rotation.set(0.075 + this.kick * 0.2 + rx + this.sway.y * 0.03 - this.lower * 0.6, 0.16 + this.sway.x * -0.025 + ry, rz + this.sway.x * -0.05);
    this.flash = Math.max(0, this.flash - dt * 17);
    this.muzzle.material.opacity = this.flash;
    this.muzzle.visible = this.flash > 0;
    this.muzzleLight.intensity = this.flash * 900;
    for (const s of this.shells) {
      if (!s.visible) continue;
      s.life += dt;
      s.v.y -= 110 * dt;
      s.position.addScaledVector(s.v, dt);
      s.rotation.x += dt * 19; s.rotation.z += dt * 13;
      if (s.life > 0.9) s.visible = false;
    }
    for (const s of this.smoke) {
      s.life += dt;
      s.visible = s.life < 0.7;
      s.material.opacity = Math.max(0, 0.5 - s.life * 0.72);
      s.scale.setScalar(4 + s.life * 16);
      s.position.y += dt * 5;
    }
    this.key.color.copy(this.light);
    this.view.environmentIntensity = 0.75 * ((this.light.r + this.light.g + this.light.b) / 3);

    // ── mundo ──
    this.cam.quaternion.copy(this.look);
    if (this.item.visible) {
      const age = t - this.item.born;
      const pop = age < 0.4 ? 1 + Math.sin((age / 0.4) * Math.PI) * 0.25 - (1 - age / 0.4) : 1;
      this.item.scale.setScalar(Math.max(0.01, pop));
      for (const k in this.items) this.items[k].rotation.y = t * 1.6;
      this.ring.quaternion.copy(this.look);
      this.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.05);
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const m = this.decals[i];
      m.life += dt;
      m.material.opacity = clamp(7 - m.life, 0, 1);
      if (m.life > 7) { this.kill(m); this.decals.splice(i, 1); }
    }
    const q = this.drone;
    if (q.visible) {
      const k = 1 - Math.exp(-2.2 * dt);
      let dy = q.goal.yaw - q.dir.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      q.dir.yaw += dy * k;
      q.dir.pitch += (q.goal.pitch - q.dir.pitch) * k;
      q.position.copy(this.dirOf(q.dir.yaw + Math.sin(t * 0.9) * 0.03, q.dir.pitch + Math.sin(t * 2.1) * 0.02, q.dist));
      q.lookAt(0, 0, 0);
      q.rotateZ(clamp(dy, -0.5, 0.5) + Math.sin(t * 40) * q.hurt * 0.3);
      q.hurt = Math.max(0, q.hurt - dt * 4);
      this.eyeMat.color.setHex(q.hurt > 0 ? 0xffffff : q.aim ? 0xffc23d : 0xff2f4e);
      for (const r of this.rotors) r.rotation.y += dt * 45;
    }
    this.r.clear();
    this.r.render(this.world, this.cam);
    this.r.clearDepth();
    this.r.render(this.view, this.vcam);
  }
}

const EUL = new THREE.Euler();
const Q1 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const QS = new THREE.Quaternion();
const Z = V(0, 0, 1);
/** Converte deviceorientation (graus) na direção da câmera traseira. */
export function lookFrom(out, alpha, beta, gamma, screenAngle) {
  EUL.set(beta * DEG, alpha * DEG, -gamma * DEG, "YXZ");
  return out.setFromEuler(EUL).multiply(Q1).multiply(QS.setFromAxisAngle(Z, -screenAngle * DEG));
}
export function lookYawPitch(out, yaw, pitch) {
  EUL.set(pitch, yaw, 0, "YXZ");
  return out.setFromEuler(EUL);
}
