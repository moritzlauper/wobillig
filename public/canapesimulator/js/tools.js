// Werkzeuge: Getränke, Hammer, Flambierbrenner und Partikel.
import * as THREE from 'three';
import * as T from './textures.js';

const M = (o) => new THREE.MeshStandardMaterial(o);
const rgb = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
function mesh(geo, mat, shadow = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = shadow; return m; }

export const GLAZE = { id: 'gelee', name: 'Gelee', c: [236, 196, 112], kind: 'cup' };
export const DRINKS = [
  { id: 'limo', name: 'Orangenlimo', c: [247, 132, 14], kind: 'pet', cap: [236, 92, 20], fizz: true, label: 'ORANGE' },
  { id: 'cola', name: 'Cola', c: [58, 24, 12], kind: 'pet', cap: [206, 30, 36], fizz: true, label: 'COLA' },
  { id: 'eistee', name: 'Eistee', c: [182, 100, 30], kind: 'pet', cap: [240, 196, 40], label: 'EISTEE' },
  { id: 'rotwein', name: 'Rotwein', c: [104, 14, 36], kind: 'wine', glass: [34, 58, 38], label: 'ROUGE' },
  { id: 'prosecco', name: 'Prosecco', c: [236, 218, 150], kind: 'wine', glass: [150, 170, 110], fizz: true, foil: [210, 180, 90], label: 'BRUT' },
  { id: 'milch', name: 'Milch', c: [246, 245, 240], kind: 'carton', label: 'MILCH' },
  { id: 'kafi', name: 'Kafi', c: [74, 42, 22], kind: 'cup' },
  { id: 'sirup', name: 'Himbeersirup', c: [212, 30, 84], kind: 'sirup', cap: [250, 250, 250], label: 'SIRUP' },
];

function labelTexture(text, bg, fg, stripe) {
  const c = T.canvas(256, 64), x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 256, 64);
  if (stripe) { x.fillStyle = stripe; x.fillRect(0, 6, 256, 6); x.fillRect(0, 52, 256, 6); }
  x.fillStyle = fg; x.font = 'italic 34px "Instrument Serif", Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 64, 34); x.fillText(text, 192, 34);
  return T.tex(c);
}

// Gefäss, aufrecht, Boden im Ursprung. mouth = Ausguss in lokalen Koordinaten
export function makeVessel(d) {
  const g = new THREE.Group();
  const lathe = (pts, mat) => mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 32), mat);
  let mouth;
  if (d.kind === 'pet' || d.kind === 'sirup') {
    const k = d.kind === 'sirup' ? 0.8 : 1;
    const prof = [[0, 0], [1.3, 0.05], [1.45, 0.5], [1.5, 3.2], [1.35, 3.7], [1.5, 4.3], [1.5, 5.6], [1.0, 6.8], [0.5, 7.7], [0.5, 8.1], [0, 8.1]].map(([r, y]) => [r * k, y * k]);
    const body = lathe(prof, new THREE.MeshPhysicalMaterial({ color: rgb(d.c), roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, transparent: true, opacity: 0.93 }));
    const lab = mesh(new THREE.CylinderGeometry(1.53 * k, 1.53 * k, 1.5 * k, 32, 1, true), M({ map: labelTexture(d.label, '#f6f1e4', '#2a2420', `rgb(${d.c.join(',')})`), roughness: 0.6 }));
    lab.position.y = 4.95 * k;
    const cap = mesh(new THREE.CylinderGeometry(0.58 * k, 0.58 * k, 0.6 * k, 20), M({ color: rgb(d.cap), roughness: 0.4 }));
    cap.position.y = 8.35 * k;
    g.add(body, lab, cap);
    mouth = new THREE.Vector3(0, 8.6 * k, 0);
  } else if (d.kind === 'wine') {
    const prof = [[0, 0], [1.45, 0.02], [1.5, 0.3], [1.5, 5.6], [1.35, 6.4], [0.62, 7.6], [0.5, 9.6], [0.56, 9.9], [0, 9.9]];
    const glass = new THREE.MeshPhysicalMaterial({ color: rgb(d.glass), roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.92 });
    const body = lathe(prof, glass);
    const lab = mesh(new THREE.CylinderGeometry(1.52, 1.52, 2.0, 32, 1, true, -1.2, 2.4), M({ map: labelTexture(d.label, '#efe6d0', '#3a2a20', '#9b7b3c'), roughness: 0.7 }));
    lab.position.y = 3.2;
    g.add(body, lab);
    if (d.foil) { const f = mesh(new THREE.CylinderGeometry(0.58, 0.66, 1.6, 20), M({ color: rgb(d.foil), metalness: 0.8, roughness: 0.3 })); f.position.y = 9.1; g.add(f); }
    mouth = new THREE.Vector3(0, 10, 0);
  } else if (d.kind === 'carton') {
    const mat = M({ map: labelTexture('MILCH', '#f4f6fa', '#1f4fa0', '#1f4fa0'), roughness: 0.55 });
    const box = mesh(new THREE.BoxGeometry(2.8, 5.2, 2.8), mat); box.position.y = 2.6;
    const roof = new THREE.Shape([new THREE.Vector2(-1.4, 0), new THREE.Vector2(1.4, 0), new THREE.Vector2(0, 1.2)]);
    const rg = new THREE.ExtrudeGeometry(roof, { depth: 2.8, bevelEnabled: false }); rg.translate(0, 5.2, -1.4);
    const rm = mesh(rg, M({ color: 0xf4f6fa, roughness: 0.55 }));
    const fin = mesh(new THREE.BoxGeometry(0.2, 0.5, 2.8), M({ color: 0xf4f6fa, roughness: 0.55 })); fin.position.y = 6.6;
    g.add(box, rm, fin);
    mouth = new THREE.Vector3(0, 6.6, 1.3);
  } else {
    const white = M({ color: 0xfbfaf6, roughness: 0.25 });
    const cup = mesh(new THREE.LatheGeometry([[0, 0], [1.1, 0], [1.2, 0.2], [1.7, 2.8], [1.75, 3.0], [1.62, 3.0], [1.08, 0.35], [0, 0.35]].map(([r, y]) => new THREE.Vector2(r, y)), 36), white);
    const coffee = mesh(new THREE.CircleGeometry(1.55, 32), M({ color: rgb(d.c), roughness: 0.15 })); coffee.rotation.x = -Math.PI / 2; coffee.position.y = 2.55;
    const handle = mesh(new THREE.TorusGeometry(0.7, 0.16, 10, 20, Math.PI * 1.3), white); handle.position.set(1.85, 1.6, 0); handle.rotation.z = -Math.PI * 0.65;
    g.add(cup, coffee, handle);
    mouth = new THREE.Vector3(-1.75, 3.0, 0);
  }
  return { obj: g, mouth };
}

// Haltepose zum Giessen: Ausguss im Ursprung, Flasche nach rechts oben gekippt
export function makePourRig(d) {
  const v = makeVessel(d);
  const tilt = new THREE.Group(), yaw = new THREE.Group();
  v.obj.position.copy(v.mouth).multiplyScalar(-1);
  tilt.add(v.obj); yaw.add(tilt);
  yaw.userData.tilt = tilt;
  return yaw;
}

export function makeStream() {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 1, 10, 1, true), M({ color: 0xffffff, roughness: 0.08, transparent: true, opacity: 0.88 }));
  m.geometry.translate(0, -0.5, 0);
  m.castShadow = true;
  m.visible = false;
  return m;
}

export function makeHammer() {
  const steel = M({ color: 0x9aa0a8, metalness: 1, roughness: 0.3 });
  const wood = M({ color: rgb([176, 120, 66]), roughness: 0.6 });
  const head = mesh(new THREE.CylinderGeometry(1.15, 1.15, 2.6, 28), steel);
  head.position.set(-14, 1.3, 0);
  const ring = mesh(new THREE.TorusGeometry(1.15, 0.12, 8, 28), steel); ring.rotation.x = Math.PI / 2; ring.position.set(-14, 0.12, 0);
  const handle = mesh(new THREE.CylinderGeometry(0.42, 0.5, 13.5, 16), wood);
  handle.rotation.z = Math.PI / 2; handle.position.set(-6.8, 1.3, 0);
  const swing = new THREE.Group(); swing.add(head, ring, handle);
  const pivot = new THREE.Group(); pivot.add(swing);
  pivot.userData.swing = swing;
  pivot.rotation.order = 'YXZ';
  return pivot;
}

export function makeTorch() {
  const g = new THREE.Group();
  const red = M({ color: rgb([196, 34, 30]), roughness: 0.35 });
  const black = M({ color: 0x1d1d1f, roughness: 0.5 });
  const steel = M({ color: 0xc8ccd2, metalness: 1, roughness: 0.25 });
  // Düse senkrecht nach unten, Körper schräg weg vom Canapé
  const nozzle = mesh(new THREE.CylinderGeometry(0.2, 0.28, 1.8, 16), steel); nozzle.position.y = 0.9;
  const elbow = mesh(new THREE.SphereGeometry(0.42, 16, 12), black); elbow.position.y = 1.9;
  const arm = new THREE.Group(); arm.position.y = 1.9; arm.rotation.z = -1.15;
  const neck = mesh(new THREE.CylinderGeometry(0.75, 0.42, 1.4, 20), black); neck.position.y = 0.7;
  const body = mesh(new THREE.CylinderGeometry(1.0, 1.0, 4.6, 24), red); body.position.y = 3.7;
  const cap = mesh(new THREE.CylinderGeometry(0.9, 1.0, 0.4, 24), black); cap.position.y = 6.2;
  arm.add(neck, body, cap);
  g.add(nozzle, elbow, arm);
  // Flamme: zwei Kegel, additiv
  const flame = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.2, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const core = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.3, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x6aa8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  outer.rotation.x = Math.PI; core.rotation.x = Math.PI;
  outer.position.y = -1.1; core.position.y = -0.65;
  flame.add(outer, core);
  flame.visible = false;
  g.add(flame);
  g.userData.flame = flame;
  return g;
}

// ---------- Partikel ----------
export class Particles {
  constructor(scene, max = 600) {
    this.max = max;
    const mat = M({ roughness: 0.25 });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), mat, max);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.mesh.setColorAt(0, new THREE.Color());
    scene.add(this.mesh);
    this.list = [];
    this.dummy = new THREE.Object3D(); this.col = new THREE.Color();
  }
  spawn(p) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ life: 0, max: 0.6, size: 0.06, gravity: -120, drag: 0.5, floor: -99, ...p, pos: p.pos.clone(), vel: p.vel.clone() });
  }
  update(dt) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i]; p.life += dt;
      if (p.life > p.max) { L.splice(i, 1); continue; }
      p.vel.y += p.gravity * dt;
      p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < p.floor) { p.pos.y = p.floor; p.vel.set(0, 0, 0); }
    }
    for (let i = 0; i < L.length; i++) {
      const p = L[i], k = p.shrink ? 1 - p.life / p.max : 1;
      this.dummy.position.copy(p.pos); this.dummy.scale.setScalar(p.size * Math.max(0.05, k));
      this.dummy.updateMatrix(); this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, p.color);
    }
    this.mesh.count = L.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// weiche Sprites für Rauch
const softTex = (() => {
  let t = null;
  return () => {
    if (t) return t;
    const c = T.canvas(64), x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    t = new THREE.CanvasTexture(c); return t;
  };
})();
export { softTex };
export class Smoke {
  constructor(scene, max = 40) {
    this.pool = [];
    for (let i = 0; i < max; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color: 0x8a8580, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; scene.add(s); this.pool.push({ s, life: 0, max: 1, v: new THREE.Vector3() });
    }
    this.i = 0;
  }
  spawn(pos, dark = 0) {
    const p = this.pool[this.i++ % this.pool.length];
    p.s.position.copy(pos); p.s.visible = true; p.life = 0; p.max = 1.4 + Math.random();
    p.v.set((Math.random() - 0.5) * 1.5, 4 + Math.random() * 2, (Math.random() - 0.5) * 1.5);
    p.s.material.color.setScalar(0.62 - dark * 0.4);
  }
  update(dt) {
    for (const p of this.pool) {
      if (!p.s.visible) continue;
      p.life += dt;
      if (p.life > p.max) { p.s.visible = false; continue; }
      const k = p.life / p.max;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(0.8 + k * 4);
      p.s.material.opacity = 0.35 * (1 - k) * Math.min(1, p.life * 6);
    }
  }
}

// Pfützen-Textur: unregelmässiger Fleck
// Vorschaubild fürs Gelee: glänzender, durchsichtiger Klecks
export function glazeSwatch(size = 160) {
  const c = T.canvas(size, size), x = c.getContext('2d');
  x.translate(size / 2, size / 2);
  x.beginPath();
  for (let i = 0; i <= 30; i++) { const a = (i / 30) * Math.PI * 2, r = size * (0.34 + Math.sin(a * 3) * 0.03 + Math.cos(a * 5) * 0.02); i ? x.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.8) : x.moveTo(Math.cos(a) * r, Math.sin(a) * r * 0.8); }
  x.closePath();
  x.save(); x.shadowColor = 'rgba(0,0,0,0.3)'; x.shadowBlur = 10; x.shadowOffsetY = 4;
  const g = x.createRadialGradient(-size * 0.1, -size * 0.1, 4, 0, 0, size * 0.4);
  g.addColorStop(0, 'rgba(255,236,180,0.95)'); g.addColorStop(0.6, 'rgba(232,180,90,0.85)'); g.addColorStop(1, 'rgba(196,130,50,0.9)');
  x.fillStyle = g; x.fill(); x.restore();
  x.fillStyle = 'rgba(255,255,255,0.75)';
  x.beginPath(); x.ellipse(-size * 0.12, -size * 0.12, size * 0.1, size * 0.04, -0.5, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.ellipse(size * 0.12, size * 0.06, size * 0.03, size * 0.015, -0.5, 0, Math.PI * 2); x.fill();
  return c;
}

export function puddleTexture(seed) {
  const c = T.paint(128, 128, (u, v, o) => {
    const dx = u - 0.5, dy = v - 0.5, a = Math.atan2(dy, dx);
    const r = Math.hypot(dx, dy) * 2 + (T.fbm(Math.cos(a) * 1.5 + seed, Math.sin(a) * 1.5, 3) - 0.5) * 0.5;
    const al = T.smooth(1.0, 0.86, r);
    o[0] = o[1] = o[2] = al * 255; o[3] = 255;
  });
  const t = new THREE.CanvasTexture(c);
  return t;
}
