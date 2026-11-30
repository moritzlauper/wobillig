// Raum, Tisch, gedeckter Tisch und die wählbaren Platten. Die Oberseite jeder Platte liegt bei y = 0.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import * as T from './textures.js';
import { makeVessel, DRINKS, softTex } from './tools.js';

const M = (o) => new THREE.MeshStandardMaterial(o);
const P = (o) => new THREE.MeshPhysicalMaterial(o);
const rgb = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
function mesh(geo, mat, cast = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; }
const lathe = (pts, seg = 64) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const cache = new Map();
const once = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };

function roundedBox(w, d, h, r, mats) {
  const s = new THREE.Shape(), x = w / 2 - r, z = d / 2 - r;
  s.moveTo(-x, -d / 2); s.lineTo(x, -d / 2); s.absarc(x, -z, r, -Math.PI / 2, 0); s.lineTo(w / 2, z); s.absarc(x, z, r, 0, Math.PI / 2);
  s.lineTo(-x, d / 2); s.absarc(-x, z, r, Math.PI / 2, Math.PI); s.lineTo(-w / 2, -z); s.absarc(-x, -z, r, Math.PI, Math.PI * 1.5);
  const b = Math.min(0.25, h / 4);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 10 });
  g.rotateX(-Math.PI / 2); g.translate(0, -h + b, 0);
  // Deckel-UV auf 0..1 bringen, damit die Textur die ganze Fläche bedeckt
  const uv = g.attributes.uv, pos = g.attributes.position;
  for (let i = 0; i < uv.count; i++) if (Math.abs(pos.getY(i)) < 1e-3 || Math.abs(pos.getY(i) + h) < 1e-3) uv.setXY(i, pos.getX(i) / w + 0.5, -pos.getZ(i) / d + 0.5);
  return mesh(g, mats);
}

// Grosse Texturen liegen als Bilder unter tex/ (scripts/canape-assets.mjs). Fehlt eine Datei, wird sie wie früher berechnet.
function fileTex(name, fallback, { srgb = true, repeat = null } = {}) {
  return once('file:' + name, () => {
    const t = new THREE.Texture();
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 16;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    const img = new Image();
    img.onload = () => { t.image = img; t.needsUpdate = true; };
    img.onerror = () => { t.image = fallback(); t.needsUpdate = true; };
    img.src = 'tex/' + name;
    return t;
  });
}
export const TEX_FILES = {
  'eiche.jpg': () => T.woodGrain(1024, [224, 186, 132], [198, 156, 102], [150, 102, 58], { rings: 6, seed: 1 }).color,
  'eiche-relief.jpg': () => T.woodGrain(1024, [224, 186, 132], [198, 156, 102], [150, 102, 58], { rings: 6, seed: 1 }).bump,
  'nussbaum.jpg': () => T.woodGrain(1024, [118, 80, 52], [92, 60, 38], [56, 34, 20], { rings: 9, seed: 3 }).color,
  'nussbaum-relief.jpg': () => T.woodGrain(1024, [118, 80, 52], [92, 60, 38], [56, 34, 20], { rings: 9, seed: 3 }).bump,
  'marmor.jpg': () => T.marbleTexture(),
  'schiefer.jpg': () => T.paint(512, 512, (u, v, o) => { const n = T.fbm(u * 6, v * 24, 4), c = T.mix([42, 44, 47], [62, 64, 68], n); o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; }),
  'parkett.jpg': () => T.paint(512, 512, (u, v, o) => {
    const row = Math.floor(v * 6), off = (row * 0.37) % 1, uu = (u + off) % 1;
    const seam = (v * 6) % 1 < 0.02 || uu % 0.5 < 0.006;
    const g = Math.sin((v * 6 * 9 + T.fbm(uu * 4 + row, v * 6, 3) * 4) * Math.PI);
    const c = seam ? [70, 50, 34] : T.mix([150, 108, 70], [126, 88, 56], 0.5 + 0.5 * g);
    o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
  }),
  'verputz.jpg': () => T.paint(256, 256, (u, v, o) => { const n = T.fbm(u * 10, v * 10, 4), c = T.mix([232, 222, 206], [214, 202, 184], n); o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; }),
};
// ---------- Platten ----------
export const PLATTERS = [
  { id: 'marmor', name: 'Marmorplatte' },
  { id: 'brett', name: 'Holzbrett' },
  { id: 'teller', name: 'Teller' },
  { id: 'schiefer', name: 'Schieferplatte' },
];
const V = (x, y, z) => new CANNON.Vec3(x, y, z);
function porcelain() { return once('porzellan', () => P({ color: 0xfbfaf6, roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.1 })); }
function plateGeo(R) {
  const k = R / 9.6;
  return lathe([[0, -0.6], [6.6, -0.6], [7.1, -0.45], [9.2, 0.45], [9.6, 0.62], [9.45, 0.7], [7.3, 0.08], [6.9, 0], [0, 0]].map(([r, y]) => [r * k, y * Math.min(1, k + 0.2)]), 96);
}
export function buildPlatter(id) {
  const g = new THREE.Group();
  const shapes = [];
  let h = 1.2;
  if (id === 'brett') {
    h = 1.6;
    const wood = M({ map: fileTex('eiche.jpg', TEX_FILES['eiche.jpg']), bumpMap: fileTex('eiche-relief.jpg', TEX_FILES['eiche-relief.jpg'], { srgb: false }), bumpScale: 0.4, roughness: 0.55 });
    g.add(roundedBox(20, 12.5, h, 1.2, wood));
    // Griff minimal tiefer, sonst flimmern die übereinanderliegenden Oberseiten
    const handle = roundedBox(6, 3.6, h - 0.04, 1.2, wood); handle.position.set(12.4, -0.04, 0); g.add(handle);
    shapes.push({ s: new CANNON.Box(V(10, h / 2, 6.25)), o: V(0, -h / 2, 0) }, { s: new CANNON.Box(V(3, h / 2, 1.8)), o: V(12.4, -h / 2 - 0.02, 0) });
  } else if (id === 'teller') {
    h = 0.6;
    g.add(mesh(plateGeo(9.6), porcelain()));
    const rim = mesh(new THREE.TorusGeometry(9.42, 0.05, 6, 120), M({ color: rgb([200, 160, 80]), metalness: 1, roughness: 0.3 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.68; g.add(rim);
    shapes.push({ s: new CANNON.Cylinder(7.0, 7.0, 0.6, 24), o: V(0, -0.3, 0) });
    // Tellerrand aus schrägen Plättchen, damit Beläge am Rand liegen bleiben
    const n = 28, tilt = Math.atan2(0.6, 2.2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), tilt)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a));
      shapes.push({ s: new CANNON.Box(V(1.15, 0.12, 1.1)), o: V(Math.cos(a) * 8.3, 0.2, Math.sin(a) * 8.3), q: new CANNON.Quaternion(q.x, q.y, q.z, q.w) });
    }
  } else if (id === 'schiefer') {
    h = 0.8;
    g.add(roundedBox(19, 11.5, h, 0.5, M({ map: fileTex('schiefer.jpg', TEX_FILES['schiefer.jpg']), roughness: 0.85 })));
    shapes.push({ s: new CANNON.Box(V(9.5, h / 2, 5.75)), o: V(0, -h / 2, 0) });
  } else {
    h = 1.2;
    g.add(roundedBox(18, 13, h, 1.0, M({ map: fileTex('marmor.jpg', TEX_FILES['marmor.jpg']), roughness: 0.22 })));
    shapes.push({ s: new CANNON.Box(V(9, h / 2, 6.5)), o: V(0, -h / 2, 0) });
  }
  return { group: g, shapes, h };
}

// ---------- Raum und gedeckter Tisch ----------
export function buildRoom() {
  const room = new THREE.Group();
  // Tisch: Platte 160 × 100 cm, Oberseite bei y = 0 (die ganze Gruppe wird unter die Platte geschoben)
  const tmap = fileTex('nussbaum.jpg', TEX_FILES['nussbaum.jpg'], { repeat: [5, 3] }), tbump = fileTex('nussbaum-relief.jpg', TEX_FILES['nussbaum-relief.jpg'], { srgb: false, repeat: [5, 3] });
  const table = mesh(new THREE.BoxGeometry(160, 4, 100), P({ map: tmap, bumpMap: tbump, bumpScale: 0.4, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.25 }), false);
  table.position.y = -2; room.add(table);
  const legMat = M({ color: rgb([52, 34, 22]), roughness: 0.6 });
  for (const [x, z] of [[-74, -44], [74, -44], [-74, 44], [74, 44]]) { const l = mesh(new THREE.BoxGeometry(5, 72, 5), legMat, false); l.position.set(x, -40, z); room.add(l); }
  // Raum
  const wall = M({ map: fileTex('verputz.jpg', TEX_FILES['verputz.jpg'], { repeat: [6, 6] }), roughness: 0.95, side: THREE.BackSide });
  const floor = M({ map: fileTex('parkett.jpg', TEX_FILES['parkett.jpg'], { repeat: [4, 4] }), roughness: 0.7, side: THREE.BackSide });
  const ceil = M({ color: 0xf4efe6, roughness: 1, side: THREE.BackSide });
  const box = new THREE.Mesh(new THREE.BoxGeometry(520, 300, 440), [wall, wall, ceil, floor, wall, wall]);
  box.position.y = 300 / 2 - 76; box.receiveShadow = true;
  room.add(box);
  // Fenster in der Rückwand
  const win = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(130, 90), new THREE.MeshBasicMaterial({ map: T.tex(T.paint(128, 128, (u, v, o) => {
    const c = T.mix([214, 232, 246], [252, 246, 228], v); o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
  })), toneMapped: false }));
  const frameM = M({ color: 0xf2eee6, roughness: 0.6 });
  win.add(glass);
  for (const [w, h, x, y] of [[136, 4, 0, 47], [136, 4, 0, -47], [4, 98, -66, 0], [4, 98, 66, 0], [3, 90, 0, 0], [130, 3, 0, 8]]) { const f = mesh(new THREE.BoxGeometry(w, h, 3), frameM, false); f.position.set(x, y, 1); win.add(f); }
  const sill = mesh(new THREE.BoxGeometry(150, 3, 14), frameM, false); sill.position.set(0, -50, 6); win.add(sill);
  win.position.set(-30, 70, -219); room.add(win);
  // Bild an der Seitenwand
  const pic = new THREE.Group();
  const canv = T.canvas(256, 192), cx = canv.getContext('2d');
  const gr = cx.createLinearGradient(0, 0, 256, 192); gr.addColorStop(0, '#c9643a'); gr.addColorStop(0.5, '#e7b75c'); gr.addColorStop(1, '#3f6f6a');
  cx.fillStyle = gr; cx.fillRect(0, 0, 256, 192); cx.fillStyle = 'rgba(255,255,255,0.35)'; cx.beginPath(); cx.arc(170, 80, 40, 0, Math.PI * 2); cx.fill();
  pic.add(new THREE.Mesh(new THREE.PlaneGeometry(64, 48), M({ map: T.tex(canv), roughness: 0.8 })));
  const pf = mesh(new THREE.BoxGeometry(70, 54, 2), M({ color: rgb([40, 30, 24]), roughness: 0.5 }), false); pf.position.z = -1.2; pic.add(pf);
  pic.position.set(259, 60, -40); pic.rotation.y = -Math.PI / 2; room.add(pic);
  // Hängelampe über dem Tisch
  const shade = mesh(lathe([[0, 0], [3, 0], [16, -14], [16.4, -14.4], [3.4, -0.4], [0, -0.4]], 48), M({ color: rgb([30, 52, 44]), roughness: 0.45, side: THREE.DoubleSide }), false);
  shade.position.y = 110; room.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(3.5, 20, 14), new THREE.MeshBasicMaterial({ color: 0xfff1d0, toneMapped: false })); bulb.position.y = 98; room.add(bulb);
  const cord = mesh(new THREE.CylinderGeometry(0.25, 0.25, 120, 6), M({ color: 0x111111 }), false); cord.position.y = 170; room.add(cord);

  // Gedeckter Tisch
  const props = new THREE.Group();
  const linen = M({ color: rgb([226, 214, 190]), roughness: 0.95 });
  const steel = M({ color: 0xd4d7dc, metalness: 1, roughness: 0.25 });
  for (const [x, z, rot] of [[-30, 12, 0.15], [32, 14, -0.1]]) {
    const plate = mesh(plateGeo(11), porcelain()); plate.position.set(x, 0.6 * 1.0, z); props.add(plate);
    const nap = mesh(new THREE.BoxGeometry(9, 0.5, 9), linen); nap.position.set(x + (x < 0 ? 15 : -15), 0.25, z + 2); nap.rotation.y = rot + 0.3; props.add(nap);
    for (const s of [-1, 1]) {
      const c = mesh(new THREE.BoxGeometry(0.5, 0.25, 17), steel); c.position.set(x + s * 13.5, 0.15, z); c.rotation.y = rot; props.add(c);
    }
  }
  // Weinflasche, Glas Rotwein, Glas Limo
  const bottle = makeVessel(DRINKS[3]).obj; bottle.scale.setScalar(2.9); bottle.position.set(-20, 0, -26); props.add(bottle);
  const glassMat = P({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.22, clearcoat: 1 });
  const wineGlass = mesh(lathe([[0, 0], [3.6, 0], [3.6, 0.2], [0.4, 0.5], [0.3, 9], [2.4, 10.5], [3.6, 15], [3.3, 19.5], [3.2, 19.5], [3.4, 15], [2.2, 10.7], [0, 10.4]], 40), glassMat, false);
  wineGlass.position.set(-7, 0, -22); props.add(wineGlass);
  const wine = mesh(lathe([[0, 10.6], [2.2, 10.8], [3.2, 13.6], [0, 13.6]], 32), P({ color: rgb([96, 10, 30]), roughness: 0.1, transparent: true, opacity: 0.88 }), false);
  wine.position.copy(wineGlass.position); props.add(wine);
  const tumbler = mesh(lathe([[0, 0], [3.2, 0], [3.6, 9.5], [3.4, 9.5], [3.0, 0.5], [0, 0.5]], 40), glassMat, false); tumbler.position.set(12, 0, -24); props.add(tumbler);
  const limo = mesh(lathe([[0, 0.5], [3.0, 0.5], [3.35, 7], [0, 7]], 32), P({ color: rgb(DRINKS[0].c), roughness: 0.1, transparent: true, opacity: 0.85 }), false);
  limo.position.copy(tumbler.position); props.add(limo);
  // Olivenschale
  const bowl = mesh(lathe([[0, 0], [3, 0], [3.2, 0.3], [5.6, 3.4], [5.9, 3.6], [5.5, 3.6], [3.0, 0.8], [0, 0.8]], 48), P({ color: rgb([44, 84, 128]), roughness: 0.2, clearcoat: 1 }));
  bowl.position.set(24, 0, -6); props.add(bowl);
  const ol = new THREE.InstancedMesh(new THREE.SphereGeometry(0.9, 16, 12), P({ color: rgb([110, 124, 44]), roughness: 0.25, clearcoat: 1 }), 16);
  const dm = new THREE.Object3D(), r = T.makeRng(9);
  for (let i = 0; i < 16; i++) { const a = r() * 6.3, d = Math.sqrt(r()) * 3.2; dm.position.set(24 + Math.cos(a) * d, 1.6 + r() * 1.4, -6 + Math.sin(a) * d); dm.scale.set(1.25, 1, 1); dm.rotation.set(r() * 3, r() * 3, 0); dm.updateMatrix(); ol.setMatrixAt(i, dm.matrix); }
  ol.castShadow = true; props.add(ol);
  // Kerze
  const candle = mesh(new THREE.CylinderGeometry(1.8, 1.8, 9, 24), M({ color: 0xf6efe2, roughness: 0.7 })); candle.position.set(3, 4.5, -32); props.add(candle);
  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color: 0xffb24a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  flame.scale.set(1.6, 3, 1); flame.position.set(3, 10.6, -32); props.add(flame);
  const glow = new THREE.PointLight(0xffb060, 30, 60, 2); glow.position.set(3, 12, -32); props.add(glow);
  // Pfeffermühle
  const mill = mesh(lathe([[0, 0], [1.9, 0], [2.1, 1], [1.5, 6], [1.9, 9], [1.4, 11.5], [0.5, 12.4], [0, 12.4]], 32), M({ color: rgb([96, 58, 34]), roughness: 0.45 }));
  mill.position.set(-30, 0, -8); props.add(mill);
  room.add(props);
  return { group: room, props, table, candle: flame };
}
