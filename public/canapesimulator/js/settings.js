// Settings fürs Präsentationsfoto. Jede Kulisse hat bei y = 0 eine Fläche, auf der das Canapé steht.
import * as THREE from 'three';
import * as T from './textures.js';
import { softTex } from './tools.js';

const M = (o) => new THREE.MeshStandardMaterial(o);
const rgb = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
function mesh(geo, mat, cast = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; }
function plane(w, d, mat, y) { const m = mesh(new THREE.PlaneGeometry(w, d), mat, false); m.rotation.x = -Math.PI / 2; m.position.y = y; return m; }
function roundedBox(w, d, h, r, mat) {
  const s = new THREE.Shape(), x = w / 2 - r, z = d / 2 - r;
  s.moveTo(-x, -d / 2); s.lineTo(x, -d / 2); s.absarc(x, -z, r, -Math.PI / 2, 0); s.lineTo(w / 2, z); s.absarc(x, z, r, 0, Math.PI / 2);
  s.lineTo(-x, d / 2); s.absarc(-x, z, r, Math.PI / 2, Math.PI); s.lineTo(-w / 2, -z); s.absarc(-x, -z, r, Math.PI, Math.PI * 1.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.15, bevelSegments: 3 });
  g.rotateX(-Math.PI / 2); g.translate(0, -h - 0.15, 0);
  return mesh(g, mat);
}
function cardTexture(lines, { w = 512, h = 320, bg = '#fbfaf6', fg = '#2b2a28', font = 'Georgia, serif', size = 54 } = {}) {
  const c = T.canvas(w, h), x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  lines.forEach((l, i) => { x.font = `${i === 0 ? 'italic ' : ''}${i === 0 ? size : size * 0.62}px ${font}`; x.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.05); });
  return T.tex(c);
}
const tile = (f, repeat) => T.tex(T.paint(256, 256, f), { repeat });

const linen = (c1, c2) => tile((u, v, o) => {
  const n = T.fbm(u * 40, v * 40, 2) * 0.5 + 0.5 * (0.5 + 0.25 * Math.sin(u * Math.PI * 128) + 0.25 * Math.sin(v * Math.PI * 128));
  const c = T.mix(c1, c2, n); o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
}, 10);

// ---------- einzelne Kulissen ----------
function spital() {
  const g = new THREE.Group();
  const tray = roundedBox(30, 22, 1.0, 2.2, M({ color: rgb([214, 205, 184]), roughness: 0.45 }));
  g.add(tray);
  const rimMat = M({ color: rgb([204, 194, 172]), roughness: 0.45 });
  for (const [w, d, x, z] of [[30, 0.8, 0, -10.6], [30, 0.8, 0, 10.6], [0.8, 22, -14.6, 0], [0.8, 22, 14.6, 0]]) {
    const r = mesh(new THREE.BoxGeometry(w, 0.7, d), rimMat); r.position.set(x, 0.3, z); g.add(r);
  }
  g.add(plane(300, 300, M({ color: rgb([196, 200, 204]), roughness: 0.6 }), -1.3));
  const wall = mesh(new THREE.PlaneGeometry(300, 120), M({ color: rgb([188, 218, 206]), roughness: 0.9 }), false); wall.position.set(0, 40, -40); g.add(wall);
  // Pillenbecher mit Tabletten
  const cup = mesh(new THREE.CylinderGeometry(1.6, 1.15, 2.2, 24, 1, true), M({ color: 0xfdfdfb, roughness: 0.8, side: THREE.DoubleSide }));
  cup.position.set(9.5, 1.1, -5.5); g.add(cup);
  const pill1 = mesh(new THREE.CapsuleGeometry(0.28, 0.7, 6, 12), M({ color: rgb([214, 52, 48]), roughness: 0.35 })); pill1.rotation.z = Math.PI / 2; pill1.position.set(9.2, 0.6, -5.5); g.add(pill1);
  const pill2 = mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.25, 20), M({ color: 0xf6f6f2, roughness: 0.5 })); pill2.position.set(9.9, 0.5, -5.2); g.add(pill2);
  // Tee im Plastikbecher
  const tea = mesh(new THREE.CylinderGeometry(2, 1.7, 5.5, 28), new THREE.MeshPhysicalMaterial({ color: rgb([226, 220, 200]), roughness: 0.3, transparent: true, opacity: 0.6 }));
  tea.position.set(-9.5, 2.75, -5.5); g.add(tea);
  const lid = mesh(new THREE.CylinderGeometry(2.1, 2.1, 0.3, 28), M({ color: rgb([240, 240, 236]), roughness: 0.5 })); lid.position.set(-9.5, 5.6, -5.5); g.add(lid);
  // Plastikbesteck
  const cut = mesh(new THREE.BoxGeometry(12, 0.5, 2.2), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.2, transparent: true, opacity: 0.75 })); cut.position.set(-6, 0.25, 7.5); cut.rotation.y = 0.12; g.add(cut);
  // Essenskarte
  const card = mesh(new THREE.PlaneGeometry(8, 5), M({ map: cardTexture(['Zimmer 214', 'Schonkost · ohne Salz', 'Bett am Fenster'], { font: 'Arial, sans-serif', size: 50 }), roughness: 0.8 }), false);
  card.rotation.x = -Math.PI / 2; card.rotation.z = -0.15; card.position.set(8.5, 0.02, 6); g.add(card);
  return { group: g, bg: [192, 216, 206], hemi: [0xeef6ff, 0x9aa7a0, 1.25], sun: [0xf2f8ff, 1.9, [-3, 20, 4]], fill: [0xdfffee, 0.4], exposure: 1.12, env: 0.5, pol: 0.85, span: 24, line: 'Schonkost sieht anders aus.' };
}

function hochzeit() {
  const g = new THREE.Group();
  g.add(plane(300, 300, M({ map: linen([250, 248, 242], [236, 232, 224]), roughness: 0.9 }), -1.0));
  const gold = M({ color: rgb([214, 172, 86]), metalness: 1, roughness: 0.28 });
  const charger = mesh(new THREE.CylinderGeometry(10, 10, 0.3, 64), gold); charger.position.y = -0.82; g.add(charger);
  const plate = mesh(new THREE.LatheGeometry([[0, -0.66], [7.6, -0.66], [8.6, -0.1], [8.7, 0.05], [8.4, 0.05], [6.8, 0], [0, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 64), M({ color: 0xfdfcf8, roughness: 0.18 }));
  g.add(plate);
  const rim = mesh(new THREE.TorusGeometry(8.2, 0.08, 8, 96), gold); rim.rotation.x = Math.PI / 2; rim.position.y = 0.0; g.add(rim);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.22, clearcoat: 1 });
  const fizz = new THREE.MeshPhysicalMaterial({ color: rgb([240, 214, 140]), roughness: 0.1, transparent: true, opacity: 0.75 });
  for (const [x, z] of [[-11, -9], [-6.5, -12]]) {
    const flute = mesh(new THREE.LatheGeometry([[0, 0], [2.2, 0], [2.2, 0.15], [0.25, 0.4], [0.18, 6], [1.1, 7.5], [1.5, 13], [1.42, 13], [1.05, 7.6], [0, 7.4]].map(([r, y]) => new THREE.Vector2(r, y)), 32), glassMat);
    flute.position.set(x, -1, z); g.add(flute);
    const wine = mesh(new THREE.LatheGeometry([[0, 7.5], [1.0, 7.7], [1.4, 11.5], [0, 11.5]].map(([r, y]) => new THREE.Vector2(r, y)), 24), fizz);
    wine.position.set(x, -1, z); g.add(wine);
  }
  const petal = M({ color: rgb([176, 22, 44]), roughness: 0.5, side: THREE.DoubleSide });
  const r = T.makeRng(7);
  for (let i = 0; i < 16; i++) {
    const p = new THREE.CircleGeometry(0.7, 12); p.scale(1, 0.7, 1);
    const pm = mesh(p, petal); pm.rotation.x = -Math.PI / 2 + (r() - 0.5) * 0.4; pm.rotation.z = r() * 6;
    const a = r() * Math.PI * 2, d = 11 + r() * 8; pm.position.set(Math.cos(a) * d, -0.95, Math.sin(a) * d); g.add(pm);
  }
  const card = mesh(new THREE.PlaneGeometry(6.5, 3.6), M({ map: cardTexture(['Ja, ich will.', 'Tisch 7'], { bg: '#fbf7ee', fg: '#6d5426' }), roughness: 0.8 }), false);
  card.rotation.x = -Math.PI / 2 + 0.05; card.position.set(10, -0.9, 7); card.rotation.z = 0.2; g.add(card);
  // Lichterkette im Hintergrund als Bokeh
  for (let i = 0; i < 40; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color: new THREE.Color().setHSL(0.09 + r() * 0.04, 0.9, 0.6 + r() * 0.2), transparent: true, opacity: 0.55 + r() * 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set((r() - 0.5) * 140, 6 + r() * 40, -50 - r() * 30); s.scale.setScalar(3 + r() * 5); g.add(s);
  }
  return { group: g, bg: [36, 26, 22], hemi: [0xffe6c8, 0x4a3426, 0.65], sun: [0xffd9a8, 2.4, [-8, 16, 6]], fill: [0xffc890, 0.5], exposure: 1.05, env: 0.55, pol: 0.98, span: 22, line: 'Der Hochzeitsfotograf hat schon abgedrückt.' };
}

function sternekueche() {
  const g = new THREE.Group();
  const slateTex = T.tex(T.paint(512, 512, (u, v, o) => {
    const n = T.fbm(u * 8, v * 30, 4), c = T.mix([40, 42, 44], [58, 60, 62], n); o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
  }));
  const slate = roundedBox(30, 18, 0.9, 0.4, M({ map: slateTex, roughness: 0.85 }));
  g.add(slate);
  g.add(plane(300, 300, M({ color: rgb([22, 18, 16]), roughness: 0.8 }), -1.05));
  // Saucenstrich
  const sc = T.canvas(512, 128), x = sc.getContext('2d');
  x.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    x.strokeStyle = `rgba(${86 + i},${18 + i / 2},${22},${0.07 + (i / 26) * 0.05})`; x.lineWidth = 60 - i * 2;
    x.beginPath(); x.moveTo(40 + i * 3, 70); x.bezierCurveTo(180, 20 + i, 330, 110 - i, 480 - i * 2, 60); x.stroke();
  }
  const sauce = mesh(new THREE.PlaneGeometry(16, 4), M({ map: T.tex(sc), transparent: true, roughness: 0.15 }), false);
  sauce.rotation.x = -Math.PI / 2; sauce.position.set(3, 0.01, 5); sauce.rotation.z = 0.12; g.add(sauce);
  const oil = M({ color: rgb([96, 150, 40]), roughness: 0.1 });
  [0.7, 0.55, 0.42, 0.3, 0.2].forEach((s, i) => { const d = mesh(new THREE.SphereGeometry(s, 16, 8), oil); d.scale.y = 0.3; d.position.set(-9 + i * 1.8, 0.04, -4 - i * 0.3); g.add(d); });
  // Pinzette
  const steel = M({ color: 0xd0d4da, metalness: 1, roughness: 0.2 });
  for (const s of [-1, 1]) { const arm = mesh(new THREE.BoxGeometry(11, 0.12, 0.45), steel); arm.position.set(9, 0.4, -6.5 + s * 0.35); arm.rotation.y = -0.4 + s * 0.04; arm.rotation.z = 0.04; g.add(arm); }
  const spot = new THREE.SpotLight(0xfff4e2, 2600, 90, 0.42, 0.6, 2);
  spot.position.set(-6, 32, 8); spot.target.position.set(0, 0, 0); spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024);
  g.add(spot, spot.target);
  return { group: g, bg: [8, 8, 9], hemi: [0x504840, 0x080808, 0.25], sun: [0xffffff, 0.35, [-7, 18, -6]], fill: [0x6070a0, 0.12], exposure: 1.0, env: 0.25, pol: 0.82, span: 22, line: 'Der Inspektor zückt schon den Stern.' };
}

function kantine() {
  const g = new THREE.Group();
  const steelTex = T.tex(T.paint(256, 256, (u, v, o) => { const n = T.fbm(u * 2, v * 120, 2); const c = T.mix([168, 172, 178], [198, 202, 208], n); o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; }), { repeat: 2 });
  const steel = M({ map: steelTex, metalness: 0.9, roughness: 0.38 });
  g.add(roundedBox(34, 24, 0.6, 1.8, steel));
  const wall = M({ map: steelTex, metalness: 0.9, roughness: 0.38 });
  for (const [w, d, x, z] of [[34, 0.4, 0, -11.8], [34, 0.4, 0, 11.8], [0.4, 24, -16.8, 0], [0.4, 24, 16.8, 0], [0.4, 23.6, 6.5, 0], [10, 0.4, 11.6, 0]]) {
    const b = mesh(new THREE.BoxGeometry(w, 2.4, d), wall); b.position.set(x, 1.1, z); g.add(b);
  }
  // Kartoffelstock und Erbsen in den Nebenfächern
  const mash = mesh(new THREE.SphereGeometry(3.4, 32, 16), M({ color: rgb([238, 222, 168]), roughness: 0.85 })); mash.scale.set(1, 0.45, 1); mash.position.set(11.6, 0.6, -6); g.add(mash);
  const gravy = mesh(new THREE.SphereGeometry(1.8, 24, 12), M({ color: rgb([110, 70, 36]), roughness: 0.2 })); gravy.scale.set(1, 0.18, 1.1); gravy.position.set(11.4, 1.95, -6.2); g.add(gravy);
  const peaGeo = new THREE.SphereGeometry(0.42, 12, 8), peaMat = M({ color: rgb([110, 170, 52]), roughness: 0.45 });
  const peas = new THREE.InstancedMesh(peaGeo, peaMat, 70), dm = new THREE.Object3D(), r = T.makeRng(3);
  for (let i = 0; i < 70; i++) { dm.position.set(11.6 + (r() - 0.5) * 7, 0.42 + r() * 0.6, 6 + (r() - 0.5) * 6); dm.updateMatrix(); peas.setMatrixAt(i, dm.matrix); }
  peas.castShadow = true; g.add(peas);
  g.add(plane(300, 300, M({ map: T.tex(T.paint(256, 256, (u, v, o) => { const s = ((u * 8) % 1 < 0.04 || (v * 8) % 1 < 0.04); const c = s ? [150, 146, 136] : T.mix([218, 210, 190], [206, 198, 178], T.fbm(u * 8, v * 8, 2)); o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; }), { repeat: 12 }), roughness: 0.7 }), -0.8));
  const nap = mesh(new THREE.PlaneGeometry(9, 9), M({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }), false); nap.rotation.x = -Math.PI / 2; nap.rotation.z = 0.5; nap.position.set(-21, -0.78, 4); g.add(nap);
  return { group: g, bg: [214, 206, 186], hemi: [0xf4f8ff, 0x8e8a80, 1.2], sun: [0xf8fbff, 1.6, [2, 20, -2]], fill: [0xe8ffe8, 0.35], exposure: 1.08, env: 0.6, pol: 0.78, span: 28, line: 'Menü 2, wie jeden Dienstag.' };
}

function hundenapf() {
  const g = new THREE.Group();
  const prof = [[0, -0.3], [7.2, -0.3], [7.4, 0], [0, 0], [7.2, 0.0], [9.6, 3.6], [10.2, 4.1], [10.6, 4.0], [10.5, 3.6], [8.2, -0.25], [7.6, -0.35], [0, -0.35]];
  const bowl = mesh(new THREE.LatheGeometry([[0, 0], [7.2, 0], [9.6, 3.6], [10.2, 4.1], [10.7, 3.9], [8.4, -0.3], [0, -0.3]].map(([r, y]) => new THREE.Vector2(r, y)), 72), M({ color: 0xd9dde2, metalness: 1, roughness: 0.22, side: THREE.DoubleSide }));
  void prof;
  g.add(bowl);
  const tiles = T.tex(T.paint(256, 256, (u, v, o) => { const a = Math.floor(u * 4) + Math.floor(v * 4); const grout = (u * 4) % 1 < 0.03 || (v * 4) % 1 < 0.03; const c = grout ? [120, 112, 100] : (a % 2 ? [226, 214, 190] : [196, 120, 80]); o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; }), { repeat: 10 });
  g.add(plane(300, 300, M({ map: tiles, roughness: 0.4 }), -0.3));
  const bone = new THREE.Group(), bm = M({ color: rgb([236, 222, 196]), roughness: 0.6 });
  const shaft = mesh(new THREE.CylinderGeometry(0.6, 0.6, 6, 16), bm); shaft.rotation.z = Math.PI / 2; bone.add(shaft);
  for (const x of [-3, 3]) for (const z of [-0.6, 0.6]) { const k = mesh(new THREE.SphereGeometry(0.85, 16, 12), bm); k.position.set(x, 0, z); bone.add(k); }
  bone.position.set(15, 0.55, 6); bone.rotation.y = 0.6; g.add(bone);
  const name = mesh(new THREE.PlaneGeometry(6, 1.6), M({ map: cardTexture(['BELLO'], { w: 384, h: 96, bg: '#2f6fd1', fg: '#ffffff', font: 'Arial Black, Arial, sans-serif', size: 64 }), roughness: 0.5 }), false);
  name.rotation.x = -Math.PI / 2; name.position.set(0, -0.28, 13); g.add(name);
  return { group: g, bg: [150, 120, 90], hemi: [0xfff6e8, 0x6a5240, 1.0], sun: [0xfff2dc, 2.2, [-6, 18, 8]], fill: [0xe8f0ff, 0.35], exposure: 1.05, env: 0.55, pol: 0.82, span: 26, line: 'Bello freut sich.' };
}

export const SETTINGS = [
  { id: 'marmor', name: 'Marmor', build: null },
  { id: 'spital', name: 'Spital', build: spital },
  { id: 'hochzeit', name: 'Hochzeit', build: hochzeit },
  { id: 'sterne', name: 'Sterneküche', build: sternekueche },
  { id: 'kantine', name: 'Kantine', build: kantine },
  { id: 'napf', name: 'Hundenapf', build: hundenapf },
];
