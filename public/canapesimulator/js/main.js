import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as T from './textures.js';
import { BASES, TOPPINGS, buildBase, toothpick, makeKnife, FRILLS, prismShape } from './items.js';
import { DRINKS, GLAZE, glazeSwatch, makeVessel, makePourRig, makeStream, makeHammer, makeTorch, Particles, Smoke, puddleTexture } from './tools.js';
import { SETTINGS } from './settings.js';
import { PLATTERS, buildPlatter, buildRoom } from './room.js';
import * as S from './sound.js';
import { encodeState, decodeState, loadCollection, saveToCollection, nextNumber, clearCollection, formatWhen } from './share.js';
import { Contest, ApiContest, mountContestUI, roundEnd, roundLabel } from './contest.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scene'), stage = $('#stage');
const tick = () => new Promise((r) => setTimeout(r, 16));
const loaderBar = $('#loaderBar');
const progress = (p) => { if (loaderBar) loaderBar.style.width = `${Math.round(p * 100)}%`; };
const col = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
const KRUEMEL = TOPPINGS.findIndex((t) => t.id === 'kruemel');
const SPIESS = TOPPINGS.findIndex((t) => t.special === 'spiess');
const MELTS = new Set(['kaese', 'brie', 'mozzarella', 'tupfer']);

// ---------- Renderer & Szene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color();
scene.fog = new THREE.Fog(0x131915, 400, 1000);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 500);
// Weiche Kontaktschatten (Ambient Occlusion). Fällt auf das normale Rendern zurück, falls etwas fehlt.
let composer = null;
try {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 1, 1);
  ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.6, thickness: 1.5, scale: 1.25, samples: 12 });
  ao.blendIntensity = 0.9;
  // Durchsichtige und ausgestanzte Flächen (Aufstrich-Ebene, Lachs, Gelee, Gläser) nicht in die Verdeckung rechnen,
  // sonst erscheinen ihre unsichtbaren Rechtecke als helle und dunkle Vierecke
  const hidesAO = (o) => (Array.isArray(o.material) ? o.material : [o.material]).some((m) => m && (m.transparent || m.alphaTest > 0));
  ao.overrideVisibility = function () {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => { cache.set(o, o.visible); if (o.isPoints || o.isLine || o.isSprite || (o.isMesh && hidesAO(o))) o.visible = false; });
  };
  composer.addPass(ao);
  composer.addPass(new OutputPass());
} catch (err) { console.warn('Ohne Ambient Occlusion', err); composer = null; }
const draw = () => (composer ? composer.render() : renderer.render(scene, camera));
const hemi = new THREE.HemisphereLight();
const sun = new THREE.DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 2, far: 70 });
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.015;
const fill = new THREE.DirectionalLight();
fill.position.set(9, 7, 10);
scene.add(hemi, sun, fill);
const DEFAULT_LOOK = { bg: [214, 202, 184], fog: [400, 1000], hemi: [0xfff4e6, 0x5a4636, 1.05], sun: [0xfff0dc, 2.6, [-7, 18, -6]], fill: [0xe2ebff, 0.5], exposure: 1.05, env: 0.45 };
function applyLook(cfg) {
  scene.background.copy(col(cfg.bg)); scene.fog.color.copy(scene.background);
  scene.fog.near = cfg.fog ? cfg.fog[0] : 70; scene.fog.far = cfg.fog ? cfg.fog[1] : 170;
  hemi.color.set(cfg.hemi[0]); hemi.groundColor.set(cfg.hemi[1]); hemi.intensity = cfg.hemi[2];
  sun.color.set(cfg.sun[0]); sun.intensity = cfg.sun[1]; sun.position.set(...cfg.sun[2]);
  fill.color.set(cfg.fill[0]); fill.intensity = cfg.fill[1];
  renderer.toneMappingExposure = cfg.exposure; scene.environmentIntensity = cfg.env;
}
applyLook(DEFAULT_LOOK);

// ---------- Physik ----------
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -320, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
world.solver.iterations = 20;
world.defaultContactMaterial.friction = 0.7;
world.defaultContactMaterial.restitution = 0.03;
const itemMat = new CANNON.Material('belag'), baseMat = new CANNON.Material('brot'), slickMat = new CANNON.Material('matsch');
world.addContactMaterial(new CANNON.ContactMaterial(itemMat, baseMat, { friction: 0.95, restitution: 0.01 }));
world.addContactMaterial(new CANNON.ContactMaterial(itemMat, slickMat, { friction: 0.04, restitution: 0 }));
world.addContactMaterial(new CANNON.ContactMaterial(itemMat, itemMat, { friction: 0.92, restitution: 0.01 }));
// Gestapelte dünne Teile zittern sonst endlos und halten sich gegenseitig wach.
// Langsame Restbewegung wird weggedämpft; wer frei fällt oder rutscht, ist schnell genug und bleibt unberührt.
world.addEventListener('postStep', () => {
  for (const b of world.bodies) {
    if (b.type !== CANNON.Body.DYNAMIC || b.sleepState === CANNON.Body.SLEEPING) continue;
    if (b.velocity.lengthSquared() < 25 && b.angularVelocity.lengthSquared() < 4) {
      b.velocity.scale(0.8, b.velocity);
      b.angularVelocity.scale(0.8, b.angularVelocity);
    }
    // Winzige Teile (Granatapfel, Kapern, Krümel) dürfen pro Schritt nicht weiter fallen, als sie dick sind.
    const it = b.item;
    if (it && it.rad < 0.35) {
      const v2 = b.velocity.lengthSquared();
      if (v2 > 900) b.velocity.scale(30 / Math.sqrt(v2), b.velocity);
    }
  }
});

let slabMesh, room, platter = null, platterBody = null, tableBody = null;
function buildTable() {
  room = buildRoom();
  scene.add(room.group);
  tableBody = new CANNON.Body({ mass: 0, material: baseMat });
  tableBody.addShape(new CANNON.Plane());
  tableBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(tableBody);
  setPlatter('brett');
}
function setPlatter(id) {
  if (platter && platter.id === id) return;
  if (platter) { scene.remove(platter.group); world.removeBody(platterBody); }
  const p = buildPlatter(id); p.id = id; platter = p;
  scene.add(p.group);
  platterBody = new CANNON.Body({ mass: 0, material: baseMat });
  for (const sh of p.shapes) platterBody.addShape(sh.s, sh.o, sh.q);
  world.addBody(platterBody);
  room.group.position.y = -p.h; tableBody.position.y = -p.h;
  slabMesh = p.group;
  wakeAll();
  if (typeof markCards === 'function') markCards();
}
// ---------- Zustand ----------
let base = null, baseBody = null;
const items = [], pins = [], puddles = [], fx = [];
const undoStack = [];
const mode = { kind: null, idx: -1 }; // null | 'spread' | 'drink' | 'hammer' | 'torch'
let viewMode = false, paused = false, photo = null;
let hold = null, painting = null, orbit = null, pinch = null, pour = null, torch = null, swing = null, glazing = null;
let shake = 0;
const pointers = new Map();
const stats = { count: 0, fallen: 0, height: 0, crumbs: 0 };

const knife = makeKnife(); knife.scale.setScalar(0.78); knife.visible = false; scene.add(knife);
const hammer = makeHammer(); hammer.scale.setScalar(0.72); hammer.visible = false; scene.add(hammer);
const torchObj = makeTorch(); torchObj.scale.setScalar(0.7); torchObj.visible = false; scene.add(torchObj);
const stream = makeStream(); scene.add(stream);
const rigs = DRINKS.map((d) => { const r = makePourRig(d); r.scale.setScalar(0.6); r.visible = false; scene.add(r); return r; });
const glazeRig = makePourRig(GLAZE); glazeRig.scale.setScalar(0.6); glazeRig.visible = false; scene.add(glazeRig);
const particles = new Particles(scene);
const smoke = new Smoke(scene);

function itemOf(o) { while (o) { if (o.userData.item) return o.userData.item; if (o.userData.pin) return o.userData.pin; o = o.parent; } return null; }
function wakeAll() { for (const it of items) if (it.body) it.body.wakeUp(); }

// ---------- Unterlage ----------
function setBase(id, record = false) {
  const def = BASES.find((b) => b.id === id) || BASES[0];
  if (base && base.def.id === def.id) return;
  if (record && base) pushUndo();
  const oldTop = base ? base.top : 0;
  let strokes = [];
  if (base) {
    const L = base.spread;
    strokes = L.strokes.map((st) => ({ s: st.s, p: st.p.map((v, i) => (i % 2 ? v / L.H : v / L.W)) }));
    while (pins.length) removePin(pins[0]);
    disposeBase();
  }
  base = buildBase(def);
  base.sag = 0; base.lastDrink = -1; base.glaze = 0; base.spreadH = 0;
  fx.length = 0;
  scene.add(base.mesh, base.spread.mesh);
  makeBaseBody();
  if (strokes.length) {
    const L = base.spread;
    L.replay(strokes.map((st) => ({ s: st.s, p: st.p.map((v, i) => (i % 2 ? v * L.H : v * L.W)) })));
    updateSpreadHeight(true);
  }
  const dy = base.top - oldTop;
  for (const it of items) if (it.body && it.body.position.y - it.h > oldTop * 0.5) it.body.position.y += Math.max(0, dy) + 0.05;
  wakeAll();
  markCards();
}
function disposeBase() {
  scene.remove(base.mesh, base.spread.mesh);
  if (base.jelly?.drips) scene.remove(base.jelly.drips);
  if (baseBody) world.removeBody(baseBody);
  baseBody = null;
  base.mesh.geometry.dispose();
  for (const m of base.mesh.material) { m.map?.dispose(); m.bumpMap?.dispose(); m.dispose(); }
  base.spread.dispose();
}
function makeBaseBody() {
  if (baseBody) world.removeBody(baseBody);
  const sy = (1 - base.crush) * (1 - (base.sag || 0));
  base.mesh.scale.y = sy;
  base.top = base.h0 * sy;
  base.spread.mesh.position.y = base.top + 0.012;
  baseBody = new CANNON.Body({ mass: 0, material: base.soak > 0.9 ? slickMat : baseMat });
  const top = base.top + (base.spreadH || 0);
  baseBody.addShape(prismShape(base.outer, top), new CANNON.Vec3(0, top / 2, 0));
  world.addBody(baseBody);
  wakeAll();
}
// Aufgehäufter Aufstrich hebt die Auflagefläche (gemittelt über die bestrichene Fläche)
function updateSpreadHeight(force = false) {
  const t = base.spread.thickness();
  const h = t.high * Math.min(1, t.cover * 1.6);
  if (force || Math.abs(h - (base.spreadH || 0)) > 0.04) { base.spreadH = h; makeBaseBody(); }
}
function updateBaseLook() {
  const c = new THREE.Color(1, 1, 1);
  if (base.lastDrink >= 0 && base.soak) c.lerp(col(DRINKS[base.lastDrink].c).multiplyScalar(0.8), Math.min(0.5, base.soak * 0.3));
  if (base.burn) c.lerp(new THREE.Color(0.08, 0.05, 0.03), Math.min(0.75, base.burn * 0.12));
  base.sideMat.color.copy(c);
  const g = base.glaze || 0;
  base.capMat.roughness = THREE.MathUtils.lerp(base.soak > 0.3 ? 0.5 : 0.9, 0.22, g);
  base.capMat.clearcoat = g;
  base.sideMat.roughness = THREE.MathUtils.lerp(0.85, 0.35, g);
  base.spread.mesh.material.clearcoat = g;
  base.spread.mesh.material.roughness = THREE.MathUtils.lerp(0.3, 0.08, g);
  if (g > 0.02) { coatBase(); jellyMat.opacity = jellyOpacity(g); base.jelly.topMat.opacity = jellyOpacity(g); }
  const sag = Math.min(0.28, base.soak * 0.14);
  if (Math.abs(sag - base.sag) > 0.025 || (base.soak > 0.9) !== (baseBody.material === slickMat)) { base.sag = sag; makeBaseBody(); }
}

// Spuren auf Brot und Aufstrich: 0 = Getränk, 1 = Brenner, 2 = Riss
function worldToPx(x, z) {
  const L = base.spread, m = L.mesh.position;
  return [((x - m.x) / L.w + 0.5) * L.W, ((z - m.z) / L.d + 0.5) * L.H, L.pxPerCm];
}
function drawFx(ctx, f, px, py, k, onSpread) {
  const [type, , , r, a, d] = f, R = Math.max(2, r * k);
  ctx.save();
  if (onSpread) ctx.globalCompositeOperation = 'source-atop';
  if (type === 0) {
    const c = DRINKS[d].c, m = c.map((v) => Math.round(v * 0.75 + 50));
    const g = ctx.createRadialGradient(px, py, 0, px, py, R);
    g.addColorStop(0, `rgba(${m.join(',')},${a})`); g.addColorStop(0.7, `rgba(${m.join(',')},${a * 0.6})`); g.addColorStop(1, `rgba(${m.join(',')},0)`);
    if (!onSpread) ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = g; ctx.fillRect(px - R, py - R, R * 2, R * 2);
    ctx.globalCompositeOperation = onSpread ? 'source-atop' : 'source-over';
    const g2 = ctx.createRadialGradient(px, py, 0, px, py, R * 0.8);
    g2.addColorStop(0, `rgba(${c.join(',')},${a * 0.35})`); g2.addColorStop(1, `rgba(${c.join(',')},0)`);
    ctx.fillStyle = g2; ctx.fillRect(px - R, py - R, R * 2, R * 2);
  } else if (type === 1) {
    if (!onSpread) ctx.globalCompositeOperation = 'multiply';
    const g = ctx.createRadialGradient(px, py, 0, px, py, R);
    g.addColorStop(0, `rgba(120,64,26,${a})`); g.addColorStop(1, 'rgba(120,64,26,0)');
    ctx.fillStyle = g; ctx.fillRect(px - R, py - R, R * 2, R * 2);
  } else if (type === 2) {
    // eingedrückte Stelle: verdichtete, etwas dunklere Krume mit weichem Rand, keine Risslinien
    const rnd = T.makeRng(d + 1), Rr = R * (0.85 + rnd() * 0.25);
    const g = ctx.createRadialGradient(px, py, Rr * 0.05, px, py, Rr);
    if (onSpread) {
      g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.7, 'rgba(0,0,0,0.05)'); g.addColorStop(0.86, 'rgba(0,0,0,0.09)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      g.addColorStop(0, 'rgba(176,146,104,0.30)'); g.addColorStop(0.6, 'rgba(176,146,104,0.18)'); g.addColorStop(0.82, 'rgba(120,92,60,0.14)'); g.addColorStop(1, 'rgba(120,92,60,0)');
    }
    ctx.fillStyle = g; ctx.fillRect(px - Rr, py - Rr, Rr * 2, Rr * 2);
  }
  ctx.restore();
}
// Hammer drückt den Aufstrich in der Mitte flach und schiebt ihn zu einem Wulst
function dentSpread(L, f, px, py, k) {
  if (f[0] !== 2) return;
  const R = Math.max(2, f[3] * k), t = L.ctctx;
  t.save(); t.globalCompositeOperation = 'destination-out';
  let g = t.createRadialGradient(px, py, 0, px, py, R * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  t.fillStyle = g; t.fillRect(px - R, py - R, R * 2, R * 2);
  t.globalCompositeOperation = 'source-atop';
  g = t.createRadialGradient(px, py, R * 0.6, px, py, R * 1.1);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  t.fillStyle = g; t.fillRect(px - R * 1.2, py - R * 1.2, R * 2.4, R * 2.4);
  t.restore();
}
function paintFx(f) {
  const [px, py, k] = worldToPx(f[1], f[2]);
  drawFx(base.topCtx, f, px, py, k, false);
  base.topMap.needsUpdate = true;
  const L = base.spread;
  drawFx(L.cctx, f, px, py, k, true);
  dentSpread(L, f, px, py, k);
  L.render();
}
// f[6] = Anzahl Striche beim Entstehen der Spur. Spätere Striche decken die Spur zu.
function addFx(f) { if (f[6] === undefined) f[6] = base.spread.strokes.length; fx.push(f); paintFx(f); }
function spreadFxHook(i, last) {
  const L = base.spread;
  for (const f of fx) {
    if (f[6] === i || (last && f[6] > i)) { const [px, py, k] = worldToPx(f[1], f[2]); drawFx(L.cctx, f, px, py, k, true); dentSpread(L, f, px, py, k); }
  }
}

// ---------- Beläge ----------
// Beläge etwas kleiner als in echt, damit auf dem Brot Platz für mehr ist
const ITEM_SCALE = 0.8;
function scaleShape(s, f) {
  if (s instanceof CANNON.Sphere) return new CANNON.Sphere(s.radius * f);
  if (s instanceof CANNON.Box) return new CANNON.Box(new CANNON.Vec3(s.halfExtents.x * f, s.halfExtents.y * f, s.halfExtents.z * f));
  if (s instanceof CANNON.Cylinder && s.radiusTop !== undefined) return new CANNON.Cylinder(s.radiusTop * f, s.radiusBottom * f, s.height * f, s.numSegments || 12);
  return new CANNON.ConvexPolyhedron({ vertices: s.vertices.map((v) => v.scale(f)), faces: s.faces.map((x) => x.slice()) });
}
function createItem(idx, seed) {
  const def = TOPPINGS[idx], b = def.build(seed), f = def.id === 'kruemel' ? 1 : ITEM_SCALE;
  b.obj.scale.multiplyScalar(f);
  const shapes = b.shapes.map((sh) => ({ s: scaleShape(sh.s, f), o: sh.o ? sh.o.scale(f) : undefined, q: sh.q }));
  const it = { idx, def, seed, obj: b.obj, shapes, mass: b.mass, h: b.h * f, base: f, round: !!b.round, body: null, pinned: 0, squash: 1, burn: 0, wet: 0, wd: -1, gl: 0 };
  b.obj.userData.item = it;
  it.rad = new THREE.Box3().setFromObject(b.obj).getBoundingSphere(new THREE.Sphere()).radius;
  return it;
}
function addBody(it, pos, quat) {
  const body = new CANNON.Body({ mass: it.mass, material: itemMat, linearDamping: it.round ? 0.3 : 0.12, angularDamping: it.round ? 0.6 : 0.35 });
  for (const sh of it.shapes) body.addShape(sh.s, sh.o, sh.q);
  body.position.set(pos.x, pos.y, pos.z);
  body.quaternion.set(quat.x, quat.y, quat.z, quat.w);
  body.sleepSpeedLimit = 3; body.sleepTimeLimit = 0.4;
  body.addEventListener('collide', onCollide);
  body.item = it;
  world.addBody(body);
  it.body = body;
  if (!items.includes(it)) items.push(it);
  if (!it.obj.parent) scene.add(it.obj);
  it.obj.position.copy(pos); it.obj.quaternion.copy(quat);
}
function detachBody(it) { if (it.body) { world.removeBody(it.body); it.body = null; } undrapeItem(it); }
function removeItem(it) {
  detachBody(it);
  scene.remove(it.obj);
  const i = items.indexOf(it); if (i >= 0) items.splice(i, 1);
}
function onCollide(e) {
  const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
  if (v < 18) return;
  const it = e.target.item;
  S.plop(Math.min(1, v / 160), it ? 1.35 - Math.min(0.6, it.mass) : 1);
}
// eigene Materialien, damit Nässe und Brand nur dieses Stück färben
function ownMaterials(it) {
  if (it.own) return;
  it.own = [];
  const conv = (m) => { const c = m.clone(); c.userData.c0 = m.color.clone(); c.userData.r0 = m.roughness; c.userData.cc0 = m.clearcoat || 0; c.userData.ccr0 = m.clearcoatRoughness ?? 0.3; it.own.push(c); return c; };
  it.obj.traverse((o) => { if (o.isMesh && !o.userData.jelly) o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material); });
}
// Gelee: durchsichtige, glänzende Bernstein-Schicht
const jellyMat = new THREE.MeshPhysicalMaterial({ color: col([244, 192, 100]), emissive: col([34, 17, 0]), roughness: 0.0, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.0, transparent: true, opacity: 0.4, depthWrite: false, specularIntensity: 1, ior: 1.45, envMapIntensity: 2.2 });
function jellyOpacity(g) { return 0.2 + 0.22 * Math.min(1, g); }
function coatItem(it) {
  if (it.coat || !(it.gl > 0.04)) return;
  const coat = new THREE.Group();
  it.obj.updateMatrixWorld(true);
  const inv = it.obj.matrixWorld.clone().invert();
  it.obj.traverse((m) => {
    if (!m.isMesh || m.isInstancedMesh || m.userData.jelly) return;
    // Lappen mit Alpha-Kante (Lachs, Schinken, Zwiebel, Gold) bekommen nur Glanz, keine Hülle
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.some((x) => x.alphaTest > 0)) return;
    const c = new THREE.Mesh(m.geometry, jellyMat);
    c.userData.jelly = true;
    // Lage relativ zum Belag selbst, sonst landet die Hülle doppelt verschoben
    c.matrixAutoUpdate = false;
    c.matrix.multiplyMatrices(inv, m.matrixWorld);
    coat.add(c);
  });
  coat.scale.setScalar(1.1);
  it.obj.add(coat);
  it.coat = coat;
}
function coatBase() {
  if (base.jelly || !(base.glaze > 0.02)) return;
  // Hülle um das Brot
  const shell = new THREE.Mesh(base.mesh.geometry, jellyMat);
  shell.scale.set(1 + 0.12 / base.radius, 1.04, 1 + 0.12 / base.radius);
  shell.position.set(base.center[0] * -0.12 / base.radius, 0, base.center[1] * -0.12 / base.radius);
  shell.renderOrder = 2; shell.userData.jelly = true;
  base.mesh.add(shell);
  // Schicht über Brot und Mousse, folgt dem aufgehäuften Aufstrich
  const L = base.spread, a = T.canvas(L.W, L.H), x = a.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, L.W, L.H); x.fillStyle = '#fff'; x.fill(L.clip);
  const topMat = jellyMat.clone();
  Object.assign(topMat, { displacementMap: L.thick, displacementScale: L.maxThick, displacementBias: 0.16, alphaMap: new THREE.CanvasTexture(a), alphaTest: 0.5 });
  const top = new THREE.Mesh(L.mesh.geometry, topMat);
  top.position.z = 0.01; top.renderOrder = 3; top.userData.jelly = true;
  L.mesh.add(top);
  // Tropfen, die über den Brotrand laufen
  const drips = new THREE.Group(), rnd = T.makeRng(base.def.id.length * 7 + 3), drop = new THREE.SphereGeometry(1, 16, 12);
  const ring = base.outer;
  for (let i = 0; i < 9; i++) {
    const p = ring[Math.floor(rnd() * ring.length)], c = base.center;
    const dx = p[0] - c[0], dz = p[1] - c[1], l = Math.hypot(dx, dz) || 1;
    const len = 0.25 + rnd() * 0.45;
    const m = new THREE.Mesh(drop, jellyMat);
    m.scale.set(0.13, len, 0.13);
    m.position.set(p[0] + (dx / l) * 0.06, base.h0 - len * 0.7, p[1] + (dz / l) * 0.06);
    m.userData.jelly = true; drips.add(m);
    const tip = new THREE.Mesh(drop, jellyMat); tip.scale.setScalar(0.16);
    tip.position.set(m.position.x, m.position.y - len * 0.9, m.position.z); tip.userData.jelly = true; drips.add(tip);
  }
  base.mesh.parent.add(drips);
  base.jelly = { shell, top, topMat, drips };
}
const BURNT = new THREE.Color(0.05, 0.03, 0.018);
const AMBER = new THREE.Color(1, 0.78, 0.4);
function itemLook(it) {
  if (!it.burn && !it.wet && !it.gl && !it.own) return;
  if (it.gl) coatItem(it);
  ownMaterials(it);
  const dc = it.wd >= 0 ? col(DRINKS[it.wd].c) : null;
  for (const m of it.own) {
    m.color.copy(m.userData.c0);
    if (dc && it.wet) m.color.lerp(dc, Math.min(0.45, it.wet * 0.3));
    if (it.burn) m.color.lerp(BURNT, Math.min(0.93, it.burn));
    m.roughness = it.wet ? Math.max(0.08, m.userData.r0 * (1 - Math.min(0.75, it.wet))) : m.userData.r0;
    if (it.gl) {
      m.color.lerp(AMBER, 0.05 * it.gl);
      m.roughness *= 1 - 0.6 * it.gl;
      if (m.isMeshPhysicalMaterial) { m.clearcoat = Math.max(m.userData.cc0, it.gl); m.clearcoatRoughness = THREE.MathUtils.lerp(m.userData.ccr0, 0.03, it.gl); }
    }
  }
}
function setSquash(it, s) {
  it.squash = s;
  const k = 1 + (1 - s) * 0.28, f = it.base || 1;
  it.obj.scale.set(k * f, s * f, k * f);
  const p = it.obj.position.clone(), q = it.obj.quaternion.clone();
  it.obj.position.set(0, 0, 0); it.obj.quaternion.identity(); it.obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(it.obj);
  it.obj.position.copy(p); it.obj.quaternion.copy(q); it.obj.updateMatrixWorld(true);
  const he = box.getSize(new THREE.Vector3()).multiplyScalar(0.5), c = box.getCenter(new THREE.Vector3());
  he.set(Math.max(0.06, he.x), Math.max(0.035, he.y), Math.max(0.06, he.z));
  it.shapes = [{ s: new CANNON.Box(new CANNON.Vec3(he.x, he.y, he.z)), o: new CANNON.Vec3(c.x, c.y, c.z) }];
  it.h = he.y;
  if (it.body) {
    while (it.body.shapes.length) it.body.removeShape(it.body.shapes[0]);
    for (const sh of it.shapes) it.body.addShape(sh.s, sh.o);
    if (it.body.type === CANNON.Body.DYNAMIC) it.body.updateMassProperties();
    it.body.wakeUp();
  }
}

// ---------- Weiche Lappen ----------
// Lachs und Schinken schmiegen sich an, sobald sie ruhen: Teile, die frei in der Luft hängen, sinken auf die
// Unterlage oder hängen über die Kante, statt wie ein Brett abzustehen.
const _dv = new THREE.Vector3(), _rf = new CANNON.Vec3(), _rt = new CANNON.Vec3();
// Höchster Punkt unter (x, z) laut Physik, ohne den Lappen selbst. Schnell, weil nur einfache Formen geprüft werden.
function physSurfaceY(x, z, own) {
  let best = -Infinity;
  _rf.set(x, 60, z); _rt.set(x, -30, z);
  world.raycastAll(_rf, _rt, { skipBackfaces: true }, (r) => { if (r.body !== own && r.hitPointWorld.y > best) best = r.hitPointWorld.y; });
  return best === -Infinity ? -3 : best;
}
function drapeItem(it) {
  const D = it.obj.userData.drape; if (!D) return;
  it.obj.updateMatrixWorld(true);
  const NX = 30, NZ = 18, W = NX + 1, sy = it.obj.scale.y || 1;
  let surf = new Float32Array(W * (NZ + 1));
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
    _dv.set((i / NX - 0.5) * D.w, 0, (j / NZ - 0.5) * D.d).applyMatrix4(it.obj.matrixWorld);
    surf[j * W + i] = Math.max(-5, (physSurfaceY(_dv.x, _dv.z, it.body) - _dv.y) / sy);
  }
  // Erst ausweiten (der Knick beginnt ausserhalb der Kante), dann glätten (weiche Falte)
  const at = (a, i, j) => a[Math.min(NZ, Math.max(0, j)) * W + Math.min(NX, Math.max(0, i))];
  let dil = new Float32Array(surf.length);
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { let m = -Infinity; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) m = Math.max(m, at(surf, i + a, j + b)); dil[j * W + i] = m; }
  for (let pass = 0; pass < 2; pass++) {
    const sm = new Float32Array(dil.length);
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { let t = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) t += at(dil, i + a, j + b); sm[j * W + i] = Math.max(t / 9, surf[j * W + i]); }
    dil = sm;
  }
  surf = dil;
  const bil = (arr, gx, gz, nx, nz) => {
    const x = Math.min(nx, Math.max(0, gx)), z = Math.min(nz, Math.max(0, gz));
    const i = Math.min(nx - 1, Math.floor(x)), j = Math.min(nz - 1, Math.floor(z)), fx = x - i, fz = z - j, w = nx + 1;
    return (arr[j * w + i] * (1 - fx) + arr[j * w + i + 1] * fx) * (1 - fz) + (arr[(j + 1) * w + i] * (1 - fx) + arr[(j + 1) * w + i + 1] * fx) * fz;
  };
  const bottom = D.base[1];
  const fold = (x, z) => {
    const gx = Math.min(64, Math.max(0, (x / D.w + 0.5) * 64)), gz = Math.min(44, Math.max(0, (z / D.d + 0.5) * 44));
    const i = Math.min(63, Math.floor(gx)), j = Math.min(43, Math.floor(gz)), fx = gx - i, fz = gz - j, y = (a, c) => bottom[(c * 65 + a) * 3 + 1];
    return (y(i, j) * (1 - fx) + y(i + 1, j) * fx) * (1 - fz) + (y(i, j + 1) * (1 - fx) + y(i + 1, j + 1) * fx) * fz;
  };
  const delta = (x, z) => {
    const s = bil(surf, (x / D.w + 0.5) * NX, (z / D.d + 0.5) * NZ, NX, NZ) + 0.02, yb = fold(x, z), gap = yb - s;
    return gap > 0.12 ? -(gap - 0.12) * 0.97 : gap < 0 ? -gap : 0;
  };
  // Nie ins Brot hinein: Punkte über der Brotfläche bleiben mindestens auf Höhe des Aufstrichs
  const M = it.obj.matrixWorld.elements, upY = Math.max(0.3, M[5]), floor = base.top + (base.spreadH || 0) + 0.04;
  const ring = base.outer, [ccx, ccz] = base.center;
  const overBread = (wx, wz) => {
    const dx = wx - ccx, dz = wz - ccz, l = Math.hypot(dx, dz) || 1, px = wx - (dx / l) * 0.12, pz = wz - (dz / l) * 0.12;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i], [xj, zj] = ring[j];
      if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  };
  D.geos.forEach((g, gi) => {
    const p = g.attributes.position, b = D.base[gi];
    for (let k = 0; k < p.count; k++) {
      const x = b[k * 3], z = b[k * 3 + 2];
      let y = b[k * 3 + 1] + delta(x, z);
      const wx = M[0] * x + M[4] * y + M[8] * z + M[12], wz = M[2] * x + M[6] * y + M[10] * z + M[14];
      if (overBread(wx, wz)) { const wy = M[1] * x + M[5] * y + M[9] * z + M[13]; if (wy < floor) y += (floor - wy) / upY; }
      p.setY(k, y);
    }
    p.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
  });
  it.draped = true;
}
function undrapeItem(it) {
  const D = it.obj.userData.drape; if (!D || !it.draped) return;
  D.geos.forEach((g, gi) => { g.attributes.position.array.set(D.base[gi]); g.attributes.position.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere(); });
  it.draped = false;
}

// ---------- Spiessli ----------
const downRay = new THREE.Raycaster();
function piercedAt(x, z) {
  downRay.set(new THREE.Vector3(x, 80, z), new THREE.Vector3(0, -1, 0));
  const objs = [base.mesh, ...items.filter((i) => i.body).map((i) => i.obj)];
  const hits = downRay.intersectObjects(objs, true);
  if (!hits.some((h) => h.object === base.mesh)) return null;
  const list = new Set();
  for (const h of hits) { if (h.object === base.mesh) break; const it = itemOf(h.object); if (it && it.def) list.add(it); }
  return { items: [...list], top: hits[0].point.y };
}
function pinItem(it) {
  it.pinned++;
  const b = it.body; if (!b) return;
  b.type = CANNON.Body.STATIC; b.mass = 0; b.updateMassProperties();
  b.velocity.setZero(); b.angularVelocity.setZero();
}
function unpinItem(it) {
  it.pinned = Math.max(0, it.pinned - 1);
  if (!it.pinned && it.body) { const b = it.body; b.type = CANNON.Body.DYNAMIC; b.mass = it.mass; b.updateMassProperties(); b.wakeUp(); }
}
function makePin(x, z, bottom, L, frill, its, animate = false) {
  const obj = toothpick(L, frill);
  obj.position.set(x, bottom + (animate ? 3 : 0), z);
  scene.add(obj);
  const body = new CANNON.Body({ mass: 0 });
  body.addShape(new CANNON.Cylinder(0.08, 0.08, L, 8));
  body.position.set(x, bottom + L / 2, z);
  world.addBody(body);
  its.forEach(pinItem);
  const pin = { x, z, bottom, L, frill, obj, body, items: its, anim: animate ? 0 : 1 };
  obj.userData.pin = pin;
  pins.push(pin);
  return pin;
}
function insertPick(x, z, frill) {
  const p = piercedAt(x, z);
  if (!p) return null;
  const bottom = Math.max(0.12, base.top - 0.7);
  const L = Math.max(2.6, p.top + 1.4 - bottom);
  const pin = makePin(x, z, bottom, L, frill, p.items, true);
  S.plop(0.6, 1.6);
  return pin;
}
function removePin(pin) {
  scene.remove(pin.obj);
  world.removeBody(pin.body);
  pin.items.forEach(unpinItem);
  const i = pins.indexOf(pin); if (i >= 0) pins.splice(i, 1);
  wakeAll();
}

// ---------- Pfützen ----------
function addPuddle(x, z, vol, d, seed = Math.floor(Math.random() * 1000), y = 0) {
  let p = puddles.find((q) => q.d === d && Math.abs(q.y - y) < 0.3 && Math.hypot(q.x - x, q.z - z) < q.r * 0.7 + 0.4);
  if (!p) {
    const dk = DRINKS[d];
    const mat = new THREE.MeshStandardMaterial({ color: col(dk.c), alphaMap: puddleTexture(seed), transparent: true, opacity: dk.kind === 'carton' ? 0.96 : 0.82, roughness: 0.04, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    m.rotation.x = -Math.PI / 2; m.rotation.z = (seed % 628) / 100;
    m.position.set(x, y + 0.012 + puddles.length * 0.0006, z);
    m.receiveShadow = true;
    scene.add(m);
    p = { x, z, y, d, vol: 0, r: 0.3, mesh: m, seed };
    puddles.push(p);
  }
  p.vol += vol;
  p.r = Math.min(7, Math.sqrt(p.vol) * 1.1 + 0.3);
  p.mesh.scale.setScalar(p.r);
  return p;
}
function clearPuddles() { for (const p of puddles) { scene.remove(p.mesh); p.mesh.material.alphaMap.dispose(); p.mesh.material.dispose(); } puddles.length = 0; }

// ---------- Kamera ----------
const cam = { az: 0, pol: 0.9, zoom: 1, cur: null };
const TOP_POL = 0.1, SIDE_POL = 0.9;
// Die Kamera folgt der Turmhöhe nur bei echten Änderungen, sonst zuckt sie bei jeder kleinen Bewegung mit
let camH = 1;
function camGoal() {
  const target = Math.max(stats.height, base ? base.top : 1);
  if (Math.abs(target - camH) > 0.5) camH = target;
  const R = base ? base.radius : 2.5, H = camH;
  const want = Math.max(R * 2 * 1.5, 7.5, H * (0.9 + cam.pol * 0.6) + 2.5, photo ? photo.span : 0);
  const vfov = (camera.fov * Math.PI) / 180;
  const span = camera.aspect < 1 ? want / camera.aspect : want;
  const dist = ((span / 2) / Math.tan(vfov / 2)) * cam.zoom + H * 0.6;
  const ty = Math.min(H * 0.5, H - 0.5) * (0.35 + cam.pol * 0.6);
  return { az: cam.az, pol: cam.pol, dist, ty };
}
function updateCamera(snap = false) {
  const g = camGoal();
  if (!cam.cur || snap) cam.cur = { ...g };
  const c = cam.cur, k = 0.14;
  c.az += (g.az - c.az) * k; c.pol += (g.pol - c.pol) * k; c.dist += (g.dist - c.dist) * k; c.ty += (g.ty - c.ty) * k;
  const tx = base ? base.center[0] : 0, tz = base ? base.center[1] : 0;
  camera.position.set(tx + c.dist * Math.sin(c.pol) * Math.sin(c.az), c.ty + c.dist * Math.cos(c.pol), tz + c.dist * Math.sin(c.pol) * Math.cos(c.az));
  camera.lookAt(tx, c.ty, tz);
  if (shake > 0.01) { camera.position.x += (Math.random() - 0.5) * shake * 0.6; camera.position.z += (Math.random() - 0.5) * shake * 0.6; shake *= 0.82; }
}
// Drehknöpfe: gedrückt halten dreht weiter, funktioniert mit jedem Werkzeug
const turning = { dir: null };
for (const b of document.querySelectorAll('.viewpad .vp')) {
  const start = (e) => { e.preventDefault(); turning.dir = b.dataset.turn; turning.t = 0; try { b.setPointerCapture(e.pointerId); } catch { /* egal */ } };
  const stop = () => { turning.dir = null; };
  b.addEventListener('pointerdown', start);
  b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('lostpointercapture', stop);
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turnStep(b.dataset.turn, 0.35); } });
}
function turnStep(dir, amount) {
  if (dir === 'left') cam.az += amount;
  else if (dir === 'right') cam.az -= amount;
  else if (dir === 'up') cam.pol = THREE.MathUtils.clamp(cam.pol - amount * 0.6, 0.02, 1.45);
  else if (dir === 'down') cam.pol = THREE.MathUtils.clamp(cam.pol + amount * 0.6, 0.02, 1.45);
}
$('#btn-view').addEventListener('click', () => {
  cam.pol = cam.pol < 0.5 ? SIDE_POL : TOP_POL;
  cam.zoom = 1;
  if (cam.pol === TOP_POL) cam.az = Math.round(cam.az / (Math.PI * 2)) * Math.PI * 2;
});
function resize() {
  const r = stage.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(r.width, r.height); }
  camera.aspect = r.width / Math.max(1, r.height);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

// ---------- Raycasting ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function setRay(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
}
function sceneTargets(exclude) {
  const list = [base.mesh];
  if (slabMesh.visible) list.push(slabMesh, room.table);
  for (const it of items) if (it.body && !exclude?.has(it)) list.push(it.obj);
  for (const p of pins) list.push(p.obj);
  return list;
}
function surfaceHit(x, z, exclude) {
  downRay.set(new THREE.Vector3(x, 80, z), new THREE.Vector3(0, -1, 0));
  const hit = downRay.intersectObjects(sceneTargets(exclude), true)[0];
  if (!hit) return { y: 0, kind: 'slab' };
  if (hit.object === base.mesh) return { y: hit.point.y + (base.spreadH || 0), kind: 'base' };
  const it = itemOf(hit.object);
  if (it && it.def) return { y: hit.point.y, kind: 'item', item: it };
  if (hit.object === base.mesh) return { y: hit.point.y + (base.spreadH || 0), kind: 'base' };
  return { y: hit.point.y, kind: it ? 'pin' : 'slab' };
}
const surfaceY = (x, z, ex) => surfaceHit(x, z, ex).y;
function pointerXZ(e, exclude) {
  setRay(e);
  const hit = ray.intersectObjects(sceneTargets(exclude), true)[0];
  if (hit) return { x: hit.point.x, z: hit.point.z, point: hit.point };
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return null;
  return { x: p.x, z: p.z, point: p };
}
function onCanape(x, z) { return Math.hypot(x - base.center[0], z - base.center[1]) < base.radius * 0.95; }
const overCanvas = (e) => document.elementFromPoint(e.clientX, e.clientY) === canvas;

// ---------- Rückgängig über Zwischenstände ----------
function pushUndo() {
  undoStack.push(snapshot(false));
  if (undoStack.length > 30) undoStack.shift();
}
function doUndo() {
  if (hold || painting || pour || torch || glazing || photo) return;
  const st = undoStack.pop();
  if (!st) { toast('Es gibt nichts mehr rückgängig zu machen.'); return; }
  exitView(true);
  restore(st, false);
}
$('#btn-undo').addEventListener('click', doUndo);

// ---------- Halten & Ablegen ----------
const ghost = $('#ghost');
function startHold(idx, e, opts = {}) {
  const def = TOPPINGS[idx];
  const h = { def, idx, list: [], pointerId: e.pointerId, prev: null, target: new THREE.Vector3(), cur: null, over: false, snap: opts.snap || null };
  if (def.special === 'spiess') {
    h.frill = opts.frill ?? Math.floor(Math.random() * FRILLS.length);
    h.pick = toothpick(2.8, h.frill); h.pick.visible = false; scene.add(h.pick);
  } else if (opts.item) {
    h.list.push({ it: opts.item, off: new THREE.Vector3(), quat: opts.item.obj.quaternion.clone() });
    h.prev = opts.prev;
  } else {
    const n = def.count || 1;
    for (let k = 0; k < n; k++) {
      const it = createItem(idx, Math.floor(Math.random() * 1e6));
      const a = Math.random() * Math.PI * 2, d = n > 1 ? Math.sqrt(Math.random()) * def.scatter : 0;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.random() * Math.PI * 2, 0));
      it.obj.quaternion.copy(q); it.obj.visible = false; scene.add(it.obj);
      h.list.push({ it, off: new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d), quat: q });
    }
  }
  h.thumb = opts.thumb;
  hold = h;
  document.body.classList.add('holding');
  if (opts.item) document.body.classList.add('holding-existing');
  updateHold(e);
}
function updateHold(e) {
  const h = hold; if (!h) return;
  h.over = overCanvas(e);
  for (const l of h.list) l.it.obj.visible = h.over;
  if (h.pick) h.pick.visible = h.over;
  if (h.thumb && !h.over) { ghost.src = h.thumb; ghost.hidden = false; ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -60%)`; }
  else ghost.hidden = true;
  document.body.classList.toggle('over-dock', !h.over && !!h.prev);
  if (!h.over) return;
  const exclude = new Set(h.list.map((l) => l.it));
  const p = pointerXZ(e, exclude); if (!p) return;
  let surf = h.pick ? surfaceY(p.x, p.z, exclude) : 0, maxH = 0;
  for (const l of h.list) { surf = Math.max(surf, surfaceY(p.x + l.off.x, p.z + l.off.z, exclude)); maxH = Math.max(maxH, l.it.h); }
  h.target.set(p.x, surf + maxH + 0.9, p.z);
  h.surf = surf;
  if (!h.cur) h.cur = h.target.clone();
}
function animateHold(t) {
  const h = hold; if (!h || !h.cur) return;
  h.cur.lerp(h.target, 0.4);
  const bob = Math.sin(t * 0.006) * 0.06;
  for (const l of h.list) { l.it.obj.position.set(h.cur.x + l.off.x, h.cur.y + bob, h.cur.z + l.off.z); l.it.obj.quaternion.copy(l.quat); }
  if (h.pick) h.pick.position.set(h.cur.x, h.surf + 0.9 + bob, h.cur.z);
}
function endHold(e, cancel = false) {
  const h = hold; if (!h) return;
  hold = null;
  ghost.hidden = true;
  document.body.classList.remove('holding', 'holding-existing', 'over-dock');
  const drop = !cancel && overCanvas(e) && h.cur;
  if (h.pick) {
    scene.remove(h.pick);
    if (drop) {
      exitView();
      const snap = h.snap || snapshot(false);
      if (insertPick(h.cur.x, h.cur.z, h.frill)) undoStack.push(snap);
      else toast('Das Spiessli muss ins Canapé.');
    } else if (h.snap) undoStack.push(h.snap);
    return;
  }
  if (h.prev) {
    const it = h.list[0].it;
    if (drop) { exitView(); addBody(it, it.obj.position.clone(), h.list[0].quat); undoStack.push(h.snap); }
    else if (cancel) addBody(it, h.prev.pos, h.prev.quat);
    else { exitView(); removeItem(it); undoStack.push(h.snap); toast(`${it.def.name} weggeworfen.`); }
  } else if (drop) {
    exitView(); pushUndo();
    for (const l of h.list) { l.it.obj.visible = true; addBody(l.it, l.it.obj.position.clone(), l.quat); }
    S.plop(0.25, 1.4);
  } else {
    for (const l of h.list) scene.remove(l.it.obj);
  }
  wakeAll();
}
function quickDrop(idx) {
  if (!base) return;
  exitView();
  const def = TOPPINGS[idx];
  const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * base.inner * 0.5;
  const x = base.center[0] + Math.cos(a) * d, z = base.center[1] + Math.sin(a) * d;
  pushUndo();
  if (def.special === 'spiess') {
    if (!insertPick(x, z, Math.floor(Math.random() * FRILLS.length))) undoStack.pop();
    return;
  }
  const n = def.count || 1;
  for (let k = 0; k < n; k++) {
    const it = createItem(idx, Math.floor(Math.random() * 1e6));
    const aa = Math.random() * Math.PI * 2, dd = n > 1 ? Math.sqrt(Math.random()) * def.scatter : 0;
    const px = x + Math.cos(aa) * dd, pz = z + Math.sin(aa) * dd;
    addBody(it, new THREE.Vector3(px, surfaceY(px, pz) + it.h + (n > 1 ? 1.0 : 2.2) + k * 0.12, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.random() * Math.PI * 2, 0)));
  }
}

// ---------- Werkzeuge ----------
function setMode(kind, idx = -1) {
  if (mode.kind === kind && mode.idx === idx) { kind = null; idx = -1; }
  mode.kind = kind; mode.idx = idx;
  knife.visible = false; if (!swing) hammer.visible = false; torchObj.visible = false; rigs.forEach((r) => (r.visible = false)); glazeRig.visible = false;
  if (kind === 'spread') {
    knife.userData.blob.color.setRGB(...T.SPREADS[idx].c.map((c) => c / 255), THREE.SRGBColorSpace);
    hint(`${T.SPREADS[idx].name}: mit dem Messer über das Canapé streichen.`);
  } else if (kind === 'drink') hint(`${DRINKS[idx].name}: gedrückt halten und drüberleeren.`);
  else if (kind === 'hammer') hint('Hammer: aufs Canapé tippen und draufhauen.');
  else if (kind === 'glaze') hint('Gelee: gedrückt halten und über das Canapé giessen. Alles bekommt einen glänzenden Überzug.');
  else if (kind === 'torch') hint('Brenner: gedrückt halten zum Flambieren. Käse schmilzt.');
  else hint('');
  markCards();
}
$('#btn-hammer').addEventListener('click', () => setMode('hammer'));
$('#btn-torch').addEventListener('click', () => setMode('torch'));

// Giessen
function startPour(e) {
  const p = pointerXZ(e); if (!p) return;
  exitView(); pushUndo();
  pour = { id: e.pointerId, d: mode.idx, x: p.x, z: p.z, acc: 0, lastRec: 0, tilt: 1.0, last: [p.x, p.z] };
  S.loopStart('pour');
}
function updatePour(dt, t) {
  const P = pour, rig = rigs[P.d];
  const hit = surfaceHit(P.x, P.z);
  const mouthY = hit.y + 3.6;
  rig.visible = true;
  rig.position.set(P.x, mouthY, P.z);
  rig.rotation.y = -Math.PI * 0.25 + cam.cur.az;
  P.tilt += (1.95 - P.tilt) * 0.2;
  rig.userData.tilt.rotation.z = P.tilt;
  const flowing = P.tilt > 1.7;
  stream.visible = flowing;
  if (!flowing) return;
  const dk = DRINKS[P.d];
  stream.material.color.copy(col(dk.c));
  stream.position.set(P.x, mouthY, P.z);
  stream.scale.set(1 + Math.sin(t * 0.03) * 0.15, mouthY - hit.y, 1 + Math.cos(t * 0.027) * 0.15);
  const pc = col(dk.c);
  for (let i = 0; i < 2; i++) {
    const a = Math.random() * Math.PI * 2, v = 6 + Math.random() * 10;
    particles.spawn({ pos: new THREE.Vector3(P.x, hit.y + 0.05, P.z), vel: new THREE.Vector3(Math.cos(a) * v, 10 + Math.random() * 14, Math.sin(a) * v), color: pc, size: 0.05 + Math.random() * 0.06, max: 0.45, floor: hit.y - 0.5, gravity: -160 });
  }
  if (dk.fizz && Math.random() < 0.6) {
    particles.spawn({ pos: new THREE.Vector3(P.x + (Math.random() - 0.5) * 1.6, hit.y + 0.05, P.z + (Math.random() - 0.5) * 1.6), vel: new THREE.Vector3(0, 2 + Math.random() * 2, 0), color: new THREE.Color(1, 1, 1), size: 0.04 + Math.random() * 0.04, max: 0.6, gravity: 2, drag: 0.2, shrink: true });
  }
  P.acc += dt;
  const moved = Math.hypot(P.x - P.last[0], P.z - P.last[1]);
  if (t - P.lastRec > 90 || moved > 0.45) {
    const a = Math.min(0.55, P.acc * 1.6);
    if (hit.kind === 'base' || (hit.kind === 'item' && onCanape(P.x, P.z))) {
      addFx([0, P.x, P.z, 0.75 + Math.random() * 0.45, a, P.d]);
      base.soak += P.acc * 0.35; base.lastDrink = P.d;
      if (hit.kind === 'item') { const it = hit.item; it.wet += P.acc * 0.9; it.wd = P.d; itemLook(it); }
      if (base.soak > 1.25) {
        const dx = P.x - base.center[0], dz = P.z - base.center[1], l = Math.hypot(dx, dz) || 1;
        addPuddle(base.center[0] + (dx / l) * (base.radius + 0.4), base.center[1] + (dz / l) * (base.radius + 0.4), P.acc * 0.9, P.d);
      }
      updateBaseLook();
    } else if (hit.kind === 'item') {
      const it = hit.item; it.wet += P.acc * 0.9; it.wd = P.d; itemLook(it);
      addPuddle(P.x, P.z, P.acc * 0.5, P.d, undefined, hit.kind === 'item' ? 0 : hit.y);
    } else {
      addPuddle(P.x, P.z, P.acc, P.d, undefined, hit.y);
    }
    P.acc = 0; P.lastRec = t; P.last = [P.x, P.z];
  }
}
function endPour() {
  if (!pour) return;
  const rig = rigs[pour.d];
  pour = null; stream.visible = false; rig.visible = false;
  S.loopStop('pour');
}

// Gelee: glänzender Überzug über Brot, Aufstrich und alles, was auf dem Canapé liegt
function startGlaze(e) {
  const p = pointerXZ(e); if (!p) return;
  exitView(); pushUndo();
  glazing = { id: e.pointerId, x: p.x, z: p.z, tilt: 1.0, acc: 0 };
  S.loopStart('pour');
}
function updateGlaze(dt, t) {
  const P = glazing, hit = surfaceHit(P.x, P.z), mouthY = hit.y + 3.6;
  glazeRig.visible = true;
  glazeRig.position.set(P.x, mouthY, P.z);
  glazeRig.rotation.y = -Math.PI * 0.25 + cam.cur.az;
  P.tilt += (1.95 - P.tilt) * 0.2;
  glazeRig.userData.tilt.rotation.z = P.tilt;
  const flowing = P.tilt > 1.7;
  stream.visible = flowing;
  if (!flowing) return;
  stream.material.color.copy(col(GLAZE.c));
  stream.position.set(P.x, mouthY, P.z);
  stream.scale.set(0.8 + Math.sin(t * 0.03) * 0.1, mouthY - hit.y, 0.8 + Math.cos(t * 0.027) * 0.1);
  if (!onCanape(P.x, P.z)) return;
  P.acc += dt;
  if (P.acc < 0.05) return;
  const k = P.acc * 0.55; P.acc = 0;
  base.glaze = Math.min(1, (base.glaze || 0) + k);
  for (const it of items) {
    if (!it.body || it.def.id === 'kruemel') continue;
    const p = it.body.position;
    if (p.y - it.h > base.top * 0.5 && onCanape(p.x, p.z)) { it.gl = Math.min(1, it.gl + k * 1.2); itemLook(it); }
  }
  updateBaseLook();
}
function endGlaze() {
  if (!glazing) return;
  glazing = null; stream.visible = false; glazeRig.visible = false;
  S.loopStop('pour');
}

// Brenner
function startTorch(e) {
  const p = pointerXZ(e); if (!p) return;
  exitView(); pushUndo();
  torch = { id: e.pointerId, x: p.x, z: p.z, lastRec: 0, acc: 0, meltT: 0 };
  torchObj.userData.flame.visible = true;
  S.loopStart('torch');
}
function updateTorch(dt, t) {
  const P = torch, hit = surfaceHit(P.x, P.z);
  torchObj.visible = true;
  torchObj.position.set(P.x, hit.y + 1.6, P.z);
  torchObj.rotation.y = -Math.PI * 0.25 + cam.cur.az;
  torchObj.userData.flame.scale.set(1, 0.9 + Math.random() * 0.25, 1);
  P.acc += dt; P.meltT += dt;
  const melt = P.meltT > 0.25;
  for (const it of items) {
    if (!it.body || it.def.id === 'kruemel') continue;
    const p = it.body.position, d = Math.hypot(p.x - P.x, p.z - P.z);
    if (d < 1.1 + it.rad * 0.6 && Math.abs(p.y + it.h - hit.y) < 1.6) {
      it.burn = Math.min(1, it.burn + dt * 0.32); itemLook(it);
      if (melt && MELTS.has(it.def.id) && it.squash > 0.38) setSquash(it, Math.max(0.38, it.squash - 0.05));
      if (it.burn > 0.45 && Math.random() < 0.25) smoke.spawn(new THREE.Vector3(p.x, p.y + it.h + 0.3, p.z), it.burn);
    }
  }
  if (melt) P.meltT = 0;
  if (Math.random() < 0.5) particles.spawn({ pos: new THREE.Vector3(P.x, hit.y + 0.1, P.z), vel: new THREE.Vector3((Math.random() - 0.5) * 6, 6 + Math.random() * 6, (Math.random() - 0.5) * 6), color: new THREE.Color(1, 0.55 + Math.random() * 0.3, 0.15), size: 0.03, max: 0.35, gravity: 20, shrink: true });
  if (t - P.lastRec > 90) {
    if (onCanape(P.x, P.z)) {
      addFx([1, P.x, P.z, 0.6, Math.min(0.5, P.acc * 1.4), 0]);
      base.burn += P.acc; updateBaseLook();
      if (base.burn > 2 && Math.random() < 0.5) smoke.spawn(new THREE.Vector3(P.x, hit.y + 0.4, P.z), 0.4);
    }
    P.acc = 0; P.lastRec = t;
  }
}
function endTorch() {
  if (!torch) return;
  torch = null; torchObj.userData.flame.visible = false;
  if (mode.kind !== 'torch') torchObj.visible = false;
  S.loopStop('torch');
}

// Hammer
function startSwing(e) {
  if (swing) return;
  const p = pointerXZ(e); if (!p) return;
  exitView();
  swing = { x: p.x, z: p.z, t: 0, hit: false };
}
function updateSwing(dt) {
  const s = swing;
  s.t += dt;
  const surf = surfaceY(s.x, s.z);
  const yaw = -Math.PI * 0.25 + cam.cur.az;
  hammer.visible = true;
  hammer.rotation.y = yaw;
  hammer.position.set(s.x + Math.cos(yaw) * 14 * 0.72, surf, s.z - Math.sin(yaw) * 14 * 0.72);
  const down = 0.11, up = 0.32;
  let ang;
  if (s.t < down) ang = -0.75 * (1 - (s.t / down) ** 2);
  else { if (!s.hit) { s.hit = true; impact(s.x, s.z); } ang = -0.75 * Math.min(1, (s.t - down) / up) ** 0.7; }
  hammer.userData.swing.rotation.z = ang;
  if (s.t > down + up) { swing = null; if (mode.kind !== 'hammer') hammer.visible = false; }
}
function impact(x, z) {
  pushUndo();
  const hit = surfaceHit(x, z);
  S.bonk(1); shake = 1;
  const R = 1.5;
  for (const it of items) {
    if (!it.body) continue;
    const p = it.body.position, dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz) || 0.001;
    if (d < R + it.rad * 0.5 && p.y - it.h < hit.y + 0.5) {
      if (it.def.id !== 'kruemel') setSquash(it, Math.max(0.15, it.squash * 0.55));
      if (it.body.type === CANNON.Body.DYNAMIC) it.body.velocity.set(dx / d * 4, -25, dz / d * 4);
    } else if (d < R * 3.2 && it.body.type === CANNON.Body.DYNAMIC) {
      const f = 1 - d / (R * 3.2);
      it.body.velocity.x += (dx / d) * 32 * f; it.body.velocity.z += (dz / d) * 32 * f; it.body.velocity.y += 38 * f;
      it.body.angularVelocity.set((Math.random() - 0.5) * 20 * f, (Math.random() - 0.5) * 20 * f, (Math.random() - 0.5) * 20 * f);
      it.body.wakeUp();
    }
  }
  if (onCanape(x, z)) {
    base.crush = Math.min(0.55, base.crush + 0.12);
    makeBaseBody();
    addFx([2, x, z, 1.5, 1, Math.floor(Math.random() * 9999)]);
    // Krümel nur als Effekt (keine Physik-Körper, die alles in Unruhe versetzen)
    const crumbCols = [col([238, 222, 186]), col([226, 204, 160]), col([196, 132, 66])];
    for (let k = 0; k < 22; k++) {
      const a = Math.random() * Math.PI * 2, v = 8 + Math.random() * 10, fly = 0.35;
      const lx = x + Math.cos(a) * (0.6 + v * fly), lz = z + Math.sin(a) * (0.6 + v * fly);
      // nur Krümel, die neben dem Canapé landen; auf der Mousse würden sie in der Beschichtung stecken
      if (onCanape(lx, lz)) continue;
      particles.spawn({ pos: new THREE.Vector3(x + Math.cos(a) * 0.6, base.top + 0.3, z + Math.sin(a) * 0.6), vel: new THREE.Vector3(Math.cos(a) * v, 12 + Math.random() * 12, Math.sin(a) * v),
        color: crumbCols[k % 3], size: 0.05 + Math.random() * 0.07, max: 20, gravity: -200, drag: 1.5, floor: surfaceY(lx, lz) + 0.04 });
    }
    if (base.soak > 0.3 && base.lastDrink >= 0) splash(x, base.top, z, DRINKS[base.lastDrink].c, 30);
  }
  for (const p of puddles) if (Math.hypot(p.x - x, p.z - z) < p.r + 1) { splash(x, 0, z, DRINKS[p.d].c, 40); p.vol *= 1.25; p.r = Math.min(8, Math.sqrt(p.vol) * 1.35 + 0.3); p.mesh.scale.setScalar(p.r); }
  wakeAll();
}
function splash(x, y, z, c, n) {
  const pc = col(c);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 10 + Math.random() * 25;
    particles.spawn({ pos: new THREE.Vector3(x, y + 0.1, z), vel: new THREE.Vector3(Math.cos(a) * v, 20 + Math.random() * 30, Math.sin(a) * v), color: pc, size: 0.06 + Math.random() * 0.08, max: 0.8, floor: 0.02, gravity: -200 });
  }
}

// ---------- Leinwand-Eingaben ----------
const topPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function spreadHit(e) {
  setRay(e);
  const L = base.spread, m = L.mesh.position;
  topPlane.constant = -m.y;
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(topPlane, p)) return null;
  const px = ((p.x - m.x) / L.w + 0.5) * L.W, py = ((p.z - m.z) / L.d + 0.5) * L.H;
  const near = Math.hypot(p.x - base.center[0], p.z - base.center[1]) < base.radius * 1.35;
  return { px, py, point: p, inside: L.inside(px, py), near };
}
let knifeLift = false;
function placeKnife(point, down) {
  knife.visible = true;
  knifeLift = !down;
  knife.position.set(point.x, base.top + (down ? 0.07 : 0.45), point.z);
  knife.rotation.y = Math.PI * 0.75 + cam.cur.az;
}
canvas.addEventListener('pointerdown', (e) => {
  S.unlock();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { canvas.setPointerCapture(e.pointerId); } catch { /* egal */ }
  if (pointers.size === 2) {
    if (painting) finishPaint();
    endPour(); endTorch(); endGlaze();
    orbit = null;
    if (hold) endHold({ clientX: -1, clientY: -1 }, true);
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: cam.zoom, ang: Math.atan2(b.y - a.y, b.x - a.x), my: (a.y + b.y) / 2, az: cam.az, pol: cam.pol };
    return;
  }
  if (hold || !base) return;
  const forceOrbit = e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || e.shiftKey);
  if (!photo && !forceOrbit) {
    if (mode.kind === 'spread') {
      const sh = spreadHit(e);
      if (sh && sh.near) {
        exitView(); pushUndo();
        painting = { id: e.pointerId, last: [e.clientX, e.clientY, performance.now()] };
        base.spread.begin(mode.idx, sh.px, sh.py);
        placeKnife(sh.point, true);
        S.scrapeStart();
        return;
      }
    } else if (mode.kind === 'drink') { startPour(e); if (pour) return; }
    else if (mode.kind === 'torch') { startTorch(e); if (torch) return; }
    else if (mode.kind === 'glaze') { startGlaze(e); if (glazing) return; }
    else if (mode.kind === 'hammer') { startSwing(e); return; }
    else {
      setRay(e);
      const hit = ray.intersectObjects(sceneTargets(), true)[0];
      const target = hit && itemOf(hit.object);
      if (target && target.def && target.body) {
        if (target.pinned) toast('Steckt am Spiessli fest. Zieh zuerst das Spiessli heraus.');
        else {
          exitView();
          const snap = snapshot(false);
          const prev = { pos: new THREE.Vector3().copy(target.body.position), quat: new THREE.Quaternion().copy(target.body.quaternion) };
          detachBody(target); wakeAll();
          startHold(target.idx, e, { item: target, prev, snap });
          return;
        }
      } else if (target && target.items) {
        exitView();
        const snap = snapshot(false);
        const frill = target.frill;
        removePin(target);
        startHold(SPIESS, e, { frill, snap });
        return;
      }
    }
  }
  orbit = { x: e.clientX, y: e.clientY, az: cam.az, pol: cam.pol, id: e.pointerId };
});
canvas.addEventListener('pointermove', (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    cam.zoom = THREE.MathUtils.clamp(pinch.zoom * (pinch.d / Math.max(10, Math.hypot(a.x - b.x, a.y - b.y))), 0.45, 2.6);
    let da = Math.atan2(b.y - a.y, b.x - a.x) - pinch.ang;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    cam.az = pinch.az - da;
    cam.pol = THREE.MathUtils.clamp(pinch.pol - ((a.y + b.y) / 2 - pinch.my) * 0.006, 0.02, 1.45);
    return;
  }
  if (painting && e.pointerId === painting.id) {
    const sh = spreadHit(e);
    if (sh) { base.spread.add(sh.px, sh.py); placeKnife(sh.point, true); }
    const now = performance.now(), [lx, ly, lt] = painting.last;
    S.scrapeSpeed(Math.hypot(e.clientX - lx, e.clientY - ly) / Math.max(1, now - lt) * 60);
    painting.last = [e.clientX, e.clientY, now];
    return;
  }
  if ((pour && e.pointerId === pour.id) || (torch && e.pointerId === torch.id) || (glazing && e.pointerId === glazing.id)) {
    const p = pointerXZ(e); if (p) { const P = pour || torch || glazing; P.x = p.x; P.z = p.z; }
    return;
  }
  if (orbit && e.pointerId === orbit.id) {
    cam.az = orbit.az - (e.clientX - orbit.x) * 0.008;
    cam.pol = THREE.MathUtils.clamp(orbit.pol - (e.clientY - orbit.y) * 0.006, 0.02, 1.45);
    return;
  }
  if (e.pointerType === 'mouse' && !hold && !photo) hover(e);
});
// Werkzeug folgt der Maus
function hover(e) {
  if (mode.kind === 'spread') { const sh = spreadHit(e); if (sh && sh.inside) placeKnife(sh.point, false); else knife.visible = false; return; }
  if (mode.kind === 'glaze' && !glazing) {
    const p = pointerXZ(e); if (!p) return;
    glazeRig.visible = true; glazeRig.position.set(p.x, surfaceY(p.x, p.z) + 3.6, p.z); glazeRig.rotation.y = -Math.PI * 0.25 + cam.cur.az; glazeRig.userData.tilt.rotation.z = 1.0;
    return;
  }
  if (mode.kind !== 'drink' && mode.kind !== 'torch' && mode.kind !== 'hammer') return;
  const p = pointerXZ(e); if (!p) return;
  const surf = surfaceY(p.x, p.z);
  const yaw = -Math.PI * 0.25 + cam.cur.az;
  if (mode.kind === 'drink' && !pour) {
    const rig = rigs[mode.idx]; rig.visible = true;
    rig.position.set(p.x, surf + 3.6, p.z); rig.rotation.y = yaw; rig.userData.tilt.rotation.z = 1.0;
  } else if (mode.kind === 'torch' && !torch) {
    torchObj.visible = true; torchObj.position.set(p.x, surf + 2.2, p.z); torchObj.rotation.y = yaw;
  } else if (mode.kind === 'hammer' && !swing) {
    hammer.visible = true; hammer.rotation.y = yaw; hammer.userData.swing.rotation.z = -0.28;
    hammer.position.set(p.x + Math.cos(yaw) * 14 * 0.72, surf, p.z - Math.sin(yaw) * 14 * 0.72);
  }
}
function finishPaint() {
  if (!painting) return;
  painting = null;
  if (!base.spread.end()) undoStack.pop();
  updateSpreadHeight();
  S.scrapeStop();
  knifeLift = true;
}
function endCanvasPointer(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (painting && e.pointerId === painting.id) finishPaint();
  if (pour && e.pointerId === pour.id) endPour();
  if (torch && e.pointerId === torch.id) endTorch();
  if (glazing && e.pointerId === glazing.id) endGlaze();
  if (orbit && e.pointerId === orbit.id) orbit = null;
  if (e.pointerType !== 'mouse') { knife.visible = false; if (!swing) hammer.visible = false; if (!torch) torchObj.visible = false; }
}
canvas.addEventListener('pointerup', endCanvasPointer);
canvas.addEventListener('pointercancel', endCanvasPointer);
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType !== 'mouse') return;
  if (!painting) knife.visible = false;
  if (!swing) hammer.visible = false;
  if (!torch) torchObj.visible = false;
  if (!pour) rigs.forEach((r) => (r.visible = false));
  if (!glazing) glazeRig.visible = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
function turnHeld(step) {
  if (!hold) return false;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), step);
  for (const l of hold.list) l.quat.premultiply(q);
  return true;
}
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (turnHeld(Math.sign(e.deltaY) * Math.PI / 12)) return;
  cam.zoom = THREE.MathUtils.clamp(cam.zoom * Math.exp(e.deltaY * 0.0012), 0.45, 2.6);
}, { passive: false });

// ---------- Leiste ----------
const carousel = $('#carousel');
let press = null;
const thumbs = { base: {}, spread: {}, top: {}, drink: {}, platter: {} };
function card(kind, id, name, src) {
  const b = document.createElement('button');
  b.className = 'card'; b.type = 'button';
  b.dataset.kind = kind; b.dataset.id = id;
  b.setAttribute('aria-label', name);
  if (kind !== 'top') b.setAttribute('aria-pressed', 'false');
  const img = document.createElement('img'); img.src = src; img.alt = ''; img.draggable = false;
  const span = document.createElement('span'); span.className = 'name'; span.textContent = name;
  b.append(img, span);
  return b;
}
function group(label, cards) {
  const g = document.createElement('div'); g.className = 'group';
  const l = document.createElement('span'); l.className = 'glabel'; l.textContent = label;
  const c = document.createElement('div'); c.className = 'cards'; c.append(...cards);
  g.append(l, c);
  return g;
}
function buildCarousel() {
  carousel.innerHTML = '';
  carousel.append(group('Unterlage', BASES.map((b) => card('base', b.id, b.name, thumbs.base[b.id]))));
  carousel.append(group('Platte', PLATTERS.map((p) => card('platter', p.id, p.name, thumbs.platter[p.id]))));
  carousel.append(group('Aufstrich', T.SPREADS.map((s, i) => card('spread', String(i), s.name, thumbs.spread[i]))));
  carousel.append(group('Überzug', [card('glaze', 'gelee', 'Gelee', thumbs.glaze)]));
  const visible = TOPPINGS.map((t, i) => [t, i]).filter(([t]) => !t.hidden);
  for (const c of [...new Set(visible.map(([t]) => t.cat))]) carousel.append(group(c, visible.filter(([t]) => t.cat === c).map(([t, i]) => card('top', String(i), t.name, thumbs.top[i]))));
  carousel.append(group('Drüberleeren', DRINKS.map((d, i) => card('drink', String(i), d.name, thumbs.drink[i]))));
  markCards();
}
function markCards() {
  carousel.querySelectorAll('.card[data-kind=base]').forEach((c) => c.setAttribute('aria-pressed', String(!!base && c.dataset.id === base.def.id)));
  carousel.querySelectorAll('.card[data-kind=platter]').forEach((c) => c.setAttribute('aria-pressed', String(!!platter && c.dataset.id === platter.id)));
  carousel.querySelectorAll('.card[data-kind=spread]').forEach((c) => c.setAttribute('aria-pressed', String(mode.kind === 'spread' && +c.dataset.id === mode.idx)));
  carousel.querySelectorAll('.card[data-kind=glaze]').forEach((c) => c.setAttribute('aria-pressed', String(mode.kind === 'glaze')));
  carousel.querySelectorAll('.card[data-kind=drink]').forEach((c) => c.setAttribute('aria-pressed', String(mode.kind === 'drink' && +c.dataset.id === mode.idx)));
  $('#btn-hammer').setAttribute('aria-pressed', String(mode.kind === 'hammer'));
  $('#btn-torch').setAttribute('aria-pressed', String(mode.kind === 'torch'));
  document.body.classList.toggle('spreading', mode.kind === 'spread');
  document.body.classList.toggle('tooling', !!mode.kind && mode.kind !== 'spread');
}
function tapCard(c) {
  const kind = c.dataset.kind;
  if (kind === 'base') { exitView(); setBase(c.dataset.id, true); }
  else if (kind === 'platter') { if (c.dataset.id !== platter.id) { exitView(); pushUndo(); setPlatter(c.dataset.id); } }
  else if (kind === 'spread') setMode('spread', +c.dataset.id);
  else if (kind === 'drink') setMode('drink', +c.dataset.id);
  else if (kind === 'glaze') setMode('glaze');
  else { if (mode.kind) setMode(null); quickDrop(+c.dataset.id); }
}
carousel.addEventListener('pointerdown', (e) => {
  const c = e.target.closest('.card'); if (!c || hold) return;
  S.unlock();
  press = { c, x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType, started: false };
});
window.addEventListener('pointermove', (e) => {
  if (press && !press.started && e.pointerId === press.id) {
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    const ok = press.type === 'mouse' ? Math.hypot(dx, dy) > 6 : dy < -12 && Math.abs(dy) > Math.abs(dx) * 1.1;
    if (ok && press.c.dataset.kind === 'top') {
      press.started = true;
      if (mode.kind) setMode(null);
      try { press.c.setPointerCapture(e.pointerId); } catch { /* egal */ }
      startHold(+press.c.dataset.id, e, { thumb: press.c.querySelector('img').src });
    }
  }
  if (hold && e.pointerId === hold.pointerId) updateHold(e);
});
window.addEventListener('pointerup', (e) => {
  if (press && e.pointerId === press.id) { if (!press.started) tapCard(press.c); press = null; }
  if (hold && e.pointerId === hold.pointerId) endHold(e);
});
window.addEventListener('pointercancel', (e) => {
  if (press && e.pointerId === press.id) press = null;
  if (hold && e.pointerId === hold.pointerId) endHold(e, true);
});
carousel.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.card')) { e.preventDefault(); tapCard(e.target.closest('.card')); }
});
carousel.addEventListener('click', (e) => { if (e.detail === 0 && e.target.closest('.card')) tapCard(e.target.closest('.card')); });
carousel.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { carousel.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });

// ---------- Vorschaubilder ----------
// Fertige Bilder unter thumbs/ (scripts/canape-assets.mjs). Passen sie nicht mehr zur Zutatenliste, wird gerendert.
function thumbSignature() {
  return [BASES.map((b) => b.id), PLATTERS.map((p) => p.id), T.SPREADS.map((s) => s.id), DRINKS.map((d) => d.id), TOPPINGS.filter((t) => !t.hidden).map((t) => t.id)].map((a) => a.join(',')).join('|');
}
async function loadThumbFiles() {
  if (/thumbs=render/.test(location.search)) return false;
  try {
    const r = await fetch('thumbs/index.json', { cache: 'no-cache' });
    if (!r.ok) return false;
    const m = await r.json();
    if (m.sig !== thumbSignature()) return false;
    const f = (k) => 'thumbs/' + m.files[k];
    for (const b of BASES) thumbs.base[b.id] = f('base:' + b.id);
    for (const p of PLATTERS) thumbs.platter[p.id] = f('platter:' + p.id);
    T.SPREADS.forEach((s, i) => { thumbs.spread[i] = f('spread:' + i); });
    DRINKS.forEach((d, i) => { thumbs.drink[i] = f('drink:' + i); });
    TOPPINGS.forEach((t, i) => { if (!t.hidden) thumbs.top[i] = f('top:' + i); });
    thumbs.glaze = f('glaze');
    return true;
  } catch { return false; }
}
async function renderThumbs() {
  const size = 176;
  const tr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  tr.setPixelRatio(1); tr.setSize(size, size, false);
  tr.toneMapping = THREE.ACESFilmicToneMapping; tr.toneMappingExposure = 1.1;
  const ts = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(tr);
  ts.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  ts.environmentIntensity = 0.5;
  ts.add(new THREE.HemisphereLight(0xfff8ee, 0x4a3c30, 1.3));
  const dl = new THREE.DirectionalLight(0xfff2e0, 2.4); dl.position.set(-4, 10, -3); ts.add(dl);
  const tc = new THREE.PerspectiveCamera(24, 1, 0.1, 300);
  const shot = (obj, tilt) => {
    ts.add(obj);
    const sph = new THREE.Box3().setFromObject(obj).getBoundingSphere(new THREE.Sphere());
    const d = sph.radius / Math.sin((12 * Math.PI) / 180);
    const p = (tilt * Math.PI) / 180;
    tc.position.set(sph.center.x, sph.center.y + Math.cos(p) * d, sph.center.z + Math.sin(p) * d);
    tc.lookAt(sph.center);
    tr.render(ts, tc);
    const url = tr.domElement.toDataURL('image/png');
    ts.remove(obj);
    return url;
  };
  const visible = TOPPINGS.filter((t) => !t.hidden).length;
  let done = 0; const total = BASES.length + visible + DRINKS.length;
  const step = async () => { progress(0.3 + (++done / total) * 0.62); if (done % 4 === 0) await tick(); };
  for (const b of BASES) {
    const built = buildBase(b), g = new THREE.Group(); g.add(built.mesh);
    thumbs.base[b.id] = shot(g, 32);
    built.mesh.geometry.dispose(); built.spread.dispose();
    await step();
  }
  for (const p of PLATTERS) thumbs.platter[p.id] = shot(buildPlatter(p.id).group, 48);
  T.SPREADS.forEach((s, i) => { thumbs.spread[i] = T.spreadSwatch(s).toDataURL('image/png'); });
  thumbs.glaze = glazeSwatch().toDataURL('image/png');
  for (let i = 0; i < DRINKS.length; i++) {
    const v = makeVessel(DRINKS[i]); v.obj.rotation.z = -0.25; v.obj.rotation.x = 0.15;
    const g = new THREE.Group(); g.add(v.obj);
    thumbs.drink[i] = shot(g, 62);
    await step();
  }
  for (let i = 0; i < TOPPINGS.length; i++) {
    const def = TOPPINGS[i]; if (def.hidden) continue;
    const g = new THREE.Group();
    if (def.special === 'spiess') { const p = toothpick(2.6, 0); p.rotation.z = 1.0; g.add(p); }
    else {
      const n = def.count || 1, r = T.makeRng(i * 11 + 3);
      for (let k = 0; k < n; k++) {
        const b = def.build(1000 + i * 17 + k);
        const a = r() * Math.PI * 2, d = n > 1 ? Math.sqrt(r()) * (def.scatter || 0) * 0.8 : 0;
        b.obj.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); b.obj.rotation.y = r() * Math.PI * 2;
        g.add(b.obj);
      }
    }
    thumbs.top[i] = shot(g, def.special ? 55 : 28);
    await step();
  }
  pm.dispose(); tr.dispose(); tr.forceContextLoss?.();
}

// ---------- Anzeige ----------
const statsEl = $('#stats');
function updateStats() {
  if (!base) return;
  let count = 0, fallen = 0, crumbs = 0, top = base.top;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]; if (!it.body) continue;
    const p = it.body.position;
    if (p.y < -40 || Math.abs(p.x) > 80 || Math.abs(p.z) > 80) { removeItem(it); continue; }
    if (it.def.id === 'kruemel') { crumbs++; continue; }
    if (p.y - it.h > base.top * 0.55) { count++; top = Math.max(top, p.y + it.h); } else fallen++;
  }
  Object.assign(stats, { count, fallen, height: top, crumbs });
  const cm = top.toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  let s = `${count} ${count === 1 ? 'Zutat' : 'Zutaten'} · ${cm} cm`;
  if (fallen) s += ` · ${fallen} daneben`;
  if (base.soak > 0.9) s += ' · durchgeweicht';
  statsEl.textContent = s;
}
let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
function hint(msg) { const h = $('#hint'); h.textContent = msg; h.hidden = !msg; }

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
  if ((e.key === 'r' || e.key === 'R') && hold) turnHeld(Math.PI / 8);
  if (e.key === 'Escape') { if (hold) endHold(e, true); else if (photo && !document.querySelector('dialog[open]')) exitPhoto(); else if (mode.kind) setMode(null); }
});

function clearAll() {
  endPour(); endTorch(); endGlaze();
  particles.list.length = 0;
  while (pins.length) removePin(pins[0]);
  for (const it of items.slice()) removeItem(it);
  clearPuddles();
  fx.length = 0;
  if (base) { const id = base.def.id; disposeBase(); base = null; setBase(id); }
}
function isEmpty() { return !items.length && !(base && base.spread.strokes.length) && !fx.length && !puddles.length; }

function confirmBox(text, ok) {
  const d = $('#confirm');
  $('#confirmText').textContent = text;
  $('#confirmOk').textContent = ok;
  d.showModal();
  return new Promise((res) => {
    const done = (v) => { d.close(); $('#confirmOk').onclick = $('#confirmCancel').onclick = null; res(v); };
    $('#confirmOk').onclick = () => done(true);
    $('#confirmCancel').onclick = () => done(false);
    d.oncancel = () => done(false);
  });
}
$('#btn-new').addEventListener('click', () => {
  if (photo) exitPhoto();
  const had = !isEmpty();
  exitView(true);
  if (had) pushUndo();
  clearAll();
  setMode(null);
  cam.zoom = 1;
  if (had) toast('Abgeräumt. Der Pfeil holt alles zurück.');
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* egal */ }
});

// ---------- Zustand speichern & laden ----------
const q = (v, f = 100) => Math.round(v * f);
function snapshot(withCam = true) {
  const L = base.spread;
  return {
    v: 2,
    b: base.def.id,
    bs: [q(base.soak), q(base.crush), q(base.burn), base.lastDrink, q(base.glaze || 0)],
    s: L.strokes.map((st) => [st.s, st.p.map((v, i) => Math.round((i % 2 ? v / L.H : v / L.W) * 4095))]),
    f: fx.map((f) => [f[0], q(f[1]), q(f[2]), q(f[3]), q(f[4]), f[5], f[6]]),
    w: puddles.map((p) => [q(p.x), q(p.z), q(p.vol), p.d, p.seed, q(p.y || 0)]),
    pl: platter.id,
    i: items.filter((it) => it.body).map((it) => {
      const p = it.body.position, r = it.body.quaternion;
      return [it.idx, it.seed, q(p.x), q(p.y), q(p.z), q(r.x, 1000), q(r.y, 1000), q(r.z, 1000), q(r.w, 1000), q(it.squash), q(it.burn), q(it.wet), it.wd, q(it.gl)];
    }),
    p: pins.map((p) => [q(p.x), q(p.z), q(p.bottom), q(p.L), p.frill]),
    c: withCam ? [q(cam.az), q(cam.pol), q(cam.zoom)] : null,
  };
}
function restore(st, withCam = true) {
  const keep = undoStack.slice();
  clearAll();
  undoStack.length = 0; undoStack.push(...keep);
  setPlatter(st.pl || 'brett');
  setBase(st.b);
  if (st.bs) {
    base.soak = st.bs[0] / 100; base.crush = st.bs[1] / 100; base.burn = st.bs[2] / 100; base.lastDrink = st.bs[3]; base.glaze = (st.bs[4] || 0) / 100;
    base.sag = Math.min(0.28, base.soak * 0.14);
    makeBaseBody();
  }
  const L = base.spread;
  for (const r of st.f || []) {
    const f = [r[0], r[1] / 100, r[2] / 100, r[3] / 100, r[4] / 100, r[5], r[6] ?? 1e9];
    fx.push(f);
    const [px, py, k] = worldToPx(f[1], f[2]);
    drawFx(base.topCtx, f, px, py, k, false);
  }
  base.topMap.needsUpdate = true;
  L.replay((st.s || []).map(([s, p]) => ({ s, p: p.map((v, i) => (v / 4095) * (i % 2 ? L.H : L.W)) })), spreadFxHook);
  updateSpreadHeight(true);
  for (const [x, z, vol, d, seed, y = 0] of st.w || []) addPuddle(x / 100, z / 100, vol / 100, d, seed, y / 100);
  for (const row of st.i || []) {
    const [idx, seed, x, y, z, qx, qy, qz, qw, sq = 100, burn = 0, wet = 0, wd = -1, gl = 0] = row;
    if (!TOPPINGS[idx] || TOPPINGS[idx].special) continue;
    const it = createItem(idx, seed);
    const quat = new THREE.Quaternion(qx / 1000, qy / 1000, qz / 1000, qw / 1000).normalize();
    addBody(it, new THREE.Vector3(x / 100, y / 100, z / 100), quat);
    if (sq < 100) setSquash(it, sq / 100);
    it.burn = burn / 100; it.wet = wet / 100; it.wd = wd; it.gl = gl / 100; itemLook(it);
    it.body.sleep();
  }
  if (base.soak || base.burn || base.glaze) updateBaseLook();
  scene.updateMatrixWorld(true);
  for (const [x, z, bottom, Lp, frill] of st.p || []) {
    const pr = piercedAt(x / 100, z / 100);
    makePin(x / 100, z / 100, bottom / 100, Lp / 100, frill, pr ? pr.items : []);
  }
  if (withCam && st.c) { cam.az = st.c[0] / 100; cam.pol = st.c[1] / 100; cam.zoom = st.c[2] / 100; }
  updateStats();
  updateCamera(withCam);
}
function enterView() { viewMode = true; paused = true; $('#viewBanner').hidden = false; }
function exitView(silent = false) {
  if (!viewMode) return;
  viewMode = false; paused = !!photo;
  $('#viewBanner').hidden = true;
  wakeAll();
  if (!silent) { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* egal */ } }
}
async function showCode(code) {
  const st = await decodeState(code);
  if (photo) exitPhoto();
  undoStack.length = 0;
  restore(st);
  enterView();
}
async function loadFromHash() {
  const h = location.hash;
  if (!h.startsWith('#c') || h.length < 6) return false;
  try { await showCode(h.slice(2)); return true; }
  catch (err) { console.warn(err); toast('Dieser Link lässt sich leider nicht öffnen.'); return false; }
}
$('#btn-remix').addEventListener('click', () => exitView());
window.addEventListener('hashchange', () => { loadFromHash(); });
function shareUrl(code) { return `${location.origin}${location.pathname}${location.search}#c${code}`; }
function openCode(code) {
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  showCode(code).catch(() => toast('Dieses Canapé lässt sich nicht öffnen.'));
}

// ---------- Kellner-Urteil ----------
function verdict(setting) {
  const ids = new Set(items.filter((i) => i.body).map((i) => i.def.id));
  const spreads = base.spread.used.size, n = stats.count, H = stats.height;
  const has = (...k) => k.every((x) => ids.has(x));
  const burnt = items.filter((i) => i.burn > 0.6).length;
  let v;
  if (base.soak > 1.4) v = 'Komplett durchgeweicht. Bitte mit Strohhalm servieren.';
  else if (base.crush > 0.3) v = 'Plattgeklopft wie ein Schnitzel.';
  else if (base.burn > 4 || burnt >= 3) v = 'Leicht angekohlt. Der Rauchmelder hat schon geklingelt.';
  else if (base.glaze > 0.5 && n >= 2) v = 'Mit Gelee überzogen und glänzend wie vom Traiteur.';
  else if (!n && !base.spread.strokes.length) v = 'Ein trockenes Stück Brot. Der Kellner schaut diskret weg.';
  else if (!n) v = 'Nur Aufstrich. Puristisch, fast schon mutig.';
  else if (H > 14) v = 'Das ist kein Canapé mehr, das ist ein Hochhaus.';
  else if (stats.fallen >= 6) v = 'Mehr auf dem Teller als auf dem Brot.';
  else if (puddles.length) v = 'Steht im eigenen Saft. Mutig.';
  else if (has('gold', 'kaviar')) v = 'Blattgold und Kaviar. Wer bezahlt das?';
  else if (has('lachs', 'dill')) v = 'Lachs mit Dill. Ein Klassiker, der nie enttäuscht.';
  else if (spreads >= 3) v = `${spreads} Aufstriche übereinander. Respekt.`;
  else if (base.spread.used.has(9) && (ids.has('traube') || ids.has('feige'))) v = 'Senf und Früchte? Gewagt, aber warum nicht.';
  else if (pins.length && H > 5) v = 'Zum Glück hält das Spiessli alles zusammen.';
  else if (n >= 16) v = 'Passt garantiert nicht in einen Mund.';
  else if (H > 6) v = 'Ein stattliches Häppchen.';
  else if (n <= 3) v = 'Schlicht und elegant.';
  else v = 'Bereit für den Apéro.';
  return setting && setting.line ? `${v} ${setting.line}` : v;
}

// ---------- Fotomodus mit Settings ----------
const builtSettings = {};
let currentSetting = 'marmor';
function applySetting(id) {
  const def = SETTINGS.find((s) => s.id === id) || SETTINGS[0];
  if (def.build && !builtSettings[id]) { builtSettings[id] = def.build(); scene.add(builtSettings[id].group); }
  for (const [k, s] of Object.entries(builtSettings)) s.group.visible = k === id;
  slabMesh.visible = room.group.visible = id === 'marmor';
  applyLook(id === 'marmor' ? DEFAULT_LOOK : builtSettings[id]);
  currentSetting = id;
  document.querySelectorAll('#settings .chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.id === id)));
  const cfg = id === 'marmor' ? { pol: 0.95, span: 24, line: '' } : builtSettings[id];
  if (photo) photo.span = cfg.span;
  return cfg;
}
function buildSettingChips() {
  const box = $('#settings');
  for (const s of SETTINGS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.id = s.id; b.textContent = s.name;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { const cfg = applySetting(s.id); cam.pol = cfg.pol; });
    box.append(b);
  }
}
function enterPhoto() {
  if (hold || painting || pour || torch || swing || glazing || !base) return;
  setMode(null);
  photo = { cam: { az: cam.az, pol: cam.pol, zoom: cam.zoom }, span: 13 };
  paused = true;
  document.body.classList.add('photo');
  const cfg = applySetting(currentSetting);
  cam.pol = cfg.pol; cam.zoom = 1;
  hint('Setting wählen, Ansicht ziehen, abdrücken.');
  pushBack();
}
function exitPhoto() {
  if (!photo) return;
  applySetting('marmor');
  Object.assign(cam, photo.cam);
  photo = null; paused = viewMode;
  document.body.classList.remove('photo');
  hint('');
  uiClosed();
}
$('#btn-back').addEventListener('click', exitPhoto);

let lastServe = null;
async function takePhoto() {
  S.unlock(); S.shutter();
  const fl = $('#flash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
  updateStats();
  hint('');
  draw();
  const src = renderer.domElement, side = Math.min(src.width, src.height);
  const sx = (src.width - side) / 2, sy = (src.height - side) / 2;
  const out = T.canvas(1080, 1080); out.getContext('2d').drawImage(src, sx, sy, side, side, 0, 0, 1080, 1080);
  const th = T.canvas(360, 360); th.getContext('2d').drawImage(out, 0, 0, 360, 360);
  const cp = T.canvas(420, 420); cp.getContext('2d').drawImage(out, 0, 0, 420, 420);
  const setting = SETTINGS.find((s) => s.id === currentSetting);
  const cfg = currentSetting === 'marmor' ? null : builtSettings[currentSetting];
  const code = await encodeState(snapshot());
  const entry = { nr: nextNumber(), ts: Date.now(), code, thumb: th.toDataURL('image/jpeg', 0.78), verdict: verdict(cfg), setting: setting.name };
  const saved = saveToCollection(entry);
  lastServe = { ...entry, photo: out.toDataURL('image/jpeg', 0.9), contestPhoto: cp.toDataURL('image/jpeg', 0.74) };
  $('#serveNr').textContent = `Canapé Nr. ${entry.nr.toLocaleString('de-CH')}`;
  $('#serveWhen').textContent = `${formatWhen(entry.ts)} · ${setting.name}`;
  $('#servePhoto').src = lastServe.photo;
  $('#serveVerdict').textContent = `«${entry.verdict}»`;
  $('#serveNote').textContent = saved ? '' : 'Die Sammlung ist voll. Dieses Canapé wurde nicht gespeichert.';
  $('#linkField').hidden = true;
  $('#btn-share').hidden = !navigator.share;
  syncSubmit();
  setTimeout(() => $('#serveDialog').showModal(), 380);
}
$('#btn-serve').addEventListener('click', () => { if (photo) takePhoto(); else enterPhoto(); });
$('#serveDialog').addEventListener('close', () => exitPhoto());
$('#btn-copy').addEventListener('click', async () => {
  if (!lastServe) return;
  const url = shareUrl(lastServe.code);
  try { await navigator.clipboard.writeText(url); $('#serveNote').textContent = 'Link kopiert.'; }
  catch {
    const f = $('#linkField'); f.value = url; f.hidden = false; f.focus(); f.select();
    $('#serveNote').textContent = 'Kopieren ging nicht automatisch. Der Link ist markiert.';
  }
});
$('#btn-save').addEventListener('click', () => {
  if (!lastServe) return;
  const a = document.createElement('a');
  a.href = lastServe.photo; a.download = `canape-${lastServe.nr}.jpg`;
  document.body.append(a); a.click(); a.remove();
});
$('#btn-share').addEventListener('click', async () => {
  if (!lastServe) return;
  try { await navigator.share({ title: `Canapé Nr. ${lastServe.nr}`, text: lastServe.verdict, url: shareUrl(lastServe.code) }); } catch { /* abgebrochen */ }
});
$('#btn-again').addEventListener('click', () => $('#serveDialog').close());
$('#btn-fresh').addEventListener('click', () => { $('#serveDialog').close(); exitView(true); pushUndo(); clearAll(); cam.zoom = 1; });

// ---------- Wettbewerb ----------
let contest = null;
const contestUI = mountContestUI($('#contestDialog'), { getContest: () => contest, openCode, toast });
function syncSubmit() {
  const btn = $('#btn-submit'), note = $('#submitNote'), name = $('#submitName');
  btn.hidden = !contest || contest.canWrite === false; note.textContent = '';
  $('#submitFields').hidden = btn.hidden;
  if (!name.value) { try { name.value = localStorage.getItem('canape.name') || ''; } catch { /* egal */ } }
  if (!contest) return;
  const mine = contest.mine();
  btn.disabled = !!mine;
  if (mine) $('#submitFields').hidden = true;
  if (mine) note.textContent = `Du hast in ${roundLabel(contest.round)} schon eingereicht. Die nächste Runde beginnt ${formatWhen(roundEnd(contest.round))}.`;
}
$('#btn-submit').addEventListener('click', async () => {
  if (!contest || !lastServe) return;
  const btn = $('#btn-submit'); btn.disabled = true;
  try {
    const name = $('#submitName').value.trim().slice(0, 24), title = $('#submitTitle').value.trim().slice(0, 40);
    try { localStorage.setItem('canape.name', name); } catch { /* egal */ }
    await contest.submit({ photo: lastServe.contestPhoto, code: lastServe.code, verdict: lastServe.verdict, setting: lastServe.setting, name, title });
    $('#submitFields').hidden = true; $('#submitTitle').value = '';
    $('#submitNote').textContent = `Eingereicht für ${roundLabel(contest.round)}. Jetzt sind die anderen am Wischen.`;
  } catch (e) {
    if (e.code === 'already') syncSubmit();
    else if (e.code === 'quota_exceeded') { $('#submitNote').textContent = 'Der Speicher ist voll. Das Einreichen ging nicht.'; btn.disabled = false; }
    else if (e.serverMessage) { $('#submitNote').textContent = e.serverMessage; btn.disabled = e.code === 'limit' || e.code === 'full'; }
    else { $('#submitNote').textContent = 'Das Einreichen hat nicht geklappt. Versuch es gleich nochmal.'; btn.disabled = false; }
  }
});
let contestTimer = 0;
$('#btn-contest').addEventListener('click', () => {
  contest?.refresh?.();
  contestUI.render();
  $('#contestDialog').showModal();
  clearInterval(contestTimer);
  contestTimer = setInterval(() => contestUI.render(), 30000);
});
$('#contestDialog').addEventListener('close', () => clearInterval(contestTimer));
$('#btn-contestback').addEventListener('click', () => $('#contestDialog').close());

// ---------- Sammlung ----------
function renderCollection() {
  const list = loadCollection();
  $('#collCount').textContent = list.length
    ? `${list.length.toLocaleString('de-CH')} ${list.length === 1 ? 'Canapé' : 'Canapés'}, gespeichert in diesem Browser.`
    : 'Noch keine Canapés serviert. Belege eines und drück auf den roten Knopf.';
  const grid = $('#collGrid'); grid.innerHTML = '';
  for (const e of list) {
    const a = document.createElement('button');
    a.className = 'tile'; a.type = 'button';
    const img = document.createElement('img'); img.src = e.thumb; img.alt = `Canapé Nr. ${e.nr}`; img.loading = 'lazy';
    const nr = document.createElement('span'); nr.className = 'nr'; nr.textContent = `Nr. ${e.nr.toLocaleString('de-CH')}`;
    const when = document.createElement('span'); when.className = 'when'; when.textContent = [formatWhen(e.ts), e.setting].filter(Boolean).join(' · ');
    a.append(img, nr, when);
    a.addEventListener('click', () => openCode(e.code));
    grid.append(a);
  }
  $('#btn-clear').hidden = !list.length;
}
$('#btn-coll').addEventListener('click', () => { renderCollection(); $('#collDialog').showModal(); });
$('#btn-collback').addEventListener('click', () => $('#collDialog').close());
$('#btn-clear').addEventListener('click', async () => {
  $('#collDialog').close();
  if (await confirmBox('Alle gespeicherten Canapés aus diesem Browser löschen?', 'Löschen')) clearCollection();
  renderCollection(); $('#collDialog').showModal();
});
$('#btn-help').addEventListener('click', () => $('#helpDialog').showModal());
$('#btn-helpclose').addEventListener('click', () => $('#helpDialog').close());
for (const d of document.querySelectorAll('dialog.sheet')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

const soundBtn = $('#btn-sound');
function syncSound() { soundBtn.classList.toggle('off', S.isMuted()); soundBtn.setAttribute('aria-label', S.isMuted() ? 'Ton einschalten' : 'Ton ausschalten'); }
soundBtn.addEventListener('click', () => { S.unlock(); S.setMuted(!S.isMuted()); syncSound(); });
syncSound();

// ---------- Zurück-Geste ----------
// Offene Fenster und der Fotomodus belegen je einen Eintrag im Verlauf. Die Zurück-Geste schliesst sie,
// statt die Seite zu verlassen.
let backStates = 0, ignorePops = 0, closingFromPop = false, suppressClose = 0;
function pushBack() { try { history.pushState({ canape: true }, ''); backStates++; } catch { /* egal */ } }
function uiClosed() { if (suppressClose > 0) { suppressClose--; return; } if (closingFromPop || backStates <= 0) return; backStates--; ignorePops++; try { history.back(); } catch { ignorePops--; } }
window.addEventListener('popstate', () => {
  if (ignorePops > 0) { ignorePops--; return; }
  if (backStates > 0) backStates--;
  closingFromPop = true;
  const open = [...document.querySelectorAll('dialog[open]')];
  if (open.length) { suppressClose++; open[open.length - 1].close(); }
  else if (photo) exitPhoto();
  closingFromPop = false;
});
for (const id of ['#serveDialog', '#collDialog', '#contestDialog', '#helpDialog']) {
  const d = $(id), show = d.showModal.bind(d);
  d.showModal = () => { show(); pushBack(); };
  d.addEventListener('close', uiClosed);
}

// ---------- Schleife ----------
let last = performance.now(), frame = 0;
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (!paused) world.step(1 / 120, dt, 8);
  for (const it of items) {
    if (!it.body) continue;
    it.obj.position.copy(it.body.position);
    it.obj.quaternion.copy(it.body.quaternion);
    if (it.obj.userData.drape) {
      const b = it.body, calm = b.velocity.lengthSquared() < 1.5 && b.angularVelocity.lengthSquared() < 0.6;
      it.restT = calm ? (it.restT || 0) + dt : 0;
      const resting = b.sleepState === CANNON.Body.SLEEPING || b.type === CANNON.Body.STATIC || paused || it.restT > 0.35;
      // Puffer: erst bei deutlicher Bewegung wieder steif, sonst springt die Form hin und her
      if (resting && !it.draped && !(it.undrapeT > 0)) drapeItem(it);
      else if (it.draped && b.velocity.lengthSquared() > 100) { undrapeItem(it); it.undrapeT = 0.6; }
      if (it.undrapeT > 0) it.undrapeT -= dt;
    }
  }
  for (const p of pins) if (p.anim < 1) { p.anim = Math.min(1, p.anim + dt * 4); const e = 1 - Math.pow(1 - p.anim, 3); p.obj.position.y = p.bottom + 3 * (1 - e); }
  animateHold(t);
  if (turning.dir) { turning.t += dt; turnStep(turning.dir, dt * (turning.t < 0.15 ? 6 : 1.8)); }
  if (pour) updatePour(dt, t);
  if (torch) updateTorch(dt, t);
  if (glazing) updateGlaze(dt, t);
  if (swing) updateSwing(dt);
  particles.update(dt); smoke.update(dt);
  if (knife.visible && knifeLift) knife.position.y += (base.top + 0.45 - knife.position.y) * 0.2;
  if (++frame % 10 === 0) updateStats();
  updateCamera();
  draw();
  requestAnimationFrame(loop);
}

// ---------- Start ----------
async function start() {
  progress(0.05); await tick();
  buildTable(); progress(0.15); await tick();
  setBase('toast'); progress(0.3); await tick();
  if (!(await loadThumbFiles())) await renderThumbs();
  buildCarousel();
  buildSettingChips();
  resize();
  const loaded = await loadFromHash();
  if (!loaded) updateCamera(true);
  progress(1);
  $('#loader').classList.add('done');
  setTimeout(() => $('#loader').remove(), 600);
  requestAnimationFrame(loop);
  window.__canape = {
    items, pins, puddles, fx, world, camera, scene, cam, stats, snapshot, restore, thumbs, thumbSignature,
    get base() { return base; }, get contest() { return contest; },
    setMode, setSetting: (id) => { const c = applySetting(id); cam.pol = c.pol; },
  };
  Contest.connect().then((k) => k || ApiContest.connect()).then((k) => {
    contest = k;
    if (k) k.on(() => { contestUI.render(); if ($('#serveDialog').open) syncSubmit(); });
    contestUI.render();
  }).catch(() => { contest = null; contestUI.render(); });
}
start();
