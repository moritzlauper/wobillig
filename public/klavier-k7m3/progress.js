// What the player can do, what comes next, and what has been unlocked. Pure functions on one plain state object.
import { CIRCLE, mod, TYPES } from './theory.js';
import { CHORD_STAGES, DEGREES, LOOPS, TIERS, LOOP_KEYS, PATTERNS, FINGER_STEPS, FINGER_KEYS, LICKS, LICK_KEYS, MISSIONS, MISSION_KEYS, UNLOCKS } from './content.js';
import { median } from './judge.js';

export const MODULES = ['finger', 'chords', 'loop', 'echo', 'solo'];
export const fresh = () => ({
  v: 1, tones: 0, rounds: 0, chords: {}, stage: 0, loops: {}, finger: {}, licks: {}, solo: {}, days: {}, lag: {},
  settings: { sound: 'epiano', groove: 'auto', playUser: true, level: 0.8, minutes: 12, help: 'auto', input: null, device: null, channel: 'auto', leftHanded: true },
});
export function load(text) {
  const base = fresh();
  try {
    const s = JSON.parse(text);
    if (s?.v !== 1) return base;
    return { ...base, ...s, settings: { ...base.settings, ...s.settings } };
  } catch { return base; }
}
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function today(state, now = new Date()) { return state.days[dayKey(now)] ||= { sec: 0, tones: 0 }; }
// Daily averages for the curves on the progress page.
export function note(state, name, value, now) {
  const d = today(state, now), k = d[name] ||= [0, 0];
  d[name] = [(k[0] * k[1] + value) / (k[1] + 1), k[1] + 1];
}
export const dayValue = (day, name) => day?.[name]?.[0] ?? null;

// ── chords ──────────────────────────────────────────────────────────────────
const stageItems = CHORD_STAGES.map(s => {
  const list = s.degrees
    ? CIRCLE.flatMap(key => DEGREES.map((_, d) => ({ key, degree: d })))
    : CIRCLE.flatMap(root => s.types.map(type => ({ root, type })));
  return list.map(i => ({ ...i, stage: s.id, voicing: s.voicing, id: s.degrees ? `${s.id}|${i.key}|${i.degree}` : `${s.id}|${i.root}|${i.type}` }));
});
export const itemsOf = stage => stageItems[stage];
export const stageOf = item => CHORD_STAGES.find(s => s.id === item.stage);
export function resolve(item) {
  if (item.degree === undefined) return item;
  const [semis, letters, type] = DEGREES[item.degree];
  return { ...item, root: mod(item.key + semis), type, letters, semis };
}
export const sits = (rec, goal) => !!rec && rec.n >= 2 && rec.ok >= 0.7 && rec.ms <= goal;
export function chordResult(state, item, ms, clean, now = Date.now()) {
  const r = state.chords[item.id], capped = Math.min(ms, 12000);
  state.chords[item.id] = r
    ? { n: r.n + 1, ms: Math.round(r.ms * 0.55 + capped * 0.45), ok: +(r.ok * 0.6 + (clean ? 0.4 : 0)).toFixed(3), at: now }
    : { n: 1, ms: Math.round(capped), ok: clean ? 1 : 0.4, at: now };
}
export function stageShare(state, stage) {
  const items = stageItems[stage], goal = CHORD_STAGES[stage].goal;
  return items.filter(i => sits(state.chords[i.id], goal)).length / items.length;
}
export const STAGE_DONE = 0.85;
export function advanceStage(state) {
  if (state.stage < CHORD_STAGES.length - 1 && stageShare(state, state.stage) >= STAGE_DONE) { state.stage++; return CHORD_STAGES[state.stage]; }
  return null;
}
// Mostly the shaky chords, a few new ones at a time, and now and then one that has not been asked for long.
export function pickChord(state, { last = null, random = Math.random, now = Date.now() } = {}) {
  const goalOf = i => stageOf(i).goal;
  const pool = [...stageItems[state.stage]];
  if (state.stage > 0 && random() < 0.3) pool.splice(0, pool.length, ...stageItems.slice(0, state.stage).flat());
  const shaky = pool.filter(i => state.chords[i.id] && !sits(state.chords[i.id], goalOf(i)));
  const weigh = i => {
    if (last && (resolve(i).root === resolve(last).root || i.id === last.id)) return 0;
    const r = state.chords[i.id];
    if (!r) return shaky.length < 5 ? 2.2 : 0.15;
    if (!sits(r, goalOf(i))) return 2 + Math.min(3, r.ms / goalOf(i)) + (1 - r.ok) * 2;
    return Math.min(1.2, 0.08 + (now - r.at) / 864e5 / Math.max(1, r.n / 2) * 0.5);
  };
  const weights = pool.map(weigh), sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) return pool[Math.floor(random() * pool.length)];
  let x = random() * sum;
  for (let i = 0; i < pool.length; i++) { x -= weights[i]; if (x <= 0 && weights[i]) return pool[i]; }
  return pool.at(-1);
}
// Average time per root over everything asked so far, in milliseconds; null while a key is untouched.
export function keyTimes(state) {
  const sums = Array.from({ length: 12 }, () => []);
  for (const [id, r] of Object.entries(state.chords)) {
    const [stage, a, b] = id.split('|');
    const root = stage === 'stufen' ? mod(+a + DEGREES[+b][0]) : +a;
    sums[root].push(r.ms * (2 - r.ok));
  }
  return sums.map(l => l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null);
}
// The key of the day is the weakest one that has been measured, so that every module visits it.
export function keyOfDay(state, now = new Date()) {
  const d = today(state, now);
  if (d.key === undefined) {
    const times = keyTimes(state), known = times.map((ms, pc) => [ms, pc]).filter(([ms]) => ms !== null);
    const lately = Object.entries(state.days).filter(([k]) => k !== dayKey(now)).sort().slice(-3).map(([, v]) => v.key);
    const open = known.filter(([, pc]) => !lately.includes(pc)).sort((a, b) => b[0] - a[0]);
    const day = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
    d.key = known.length >= 6 && open.length ? open[0][1] : CIRCLE[day % 12];
  }
  return d.key;
}

// ── finger ──────────────────────────────────────────────────────────────────
const best = (state, p, hand, key) => state.finger[p]?.[hand]?.[key] || 0;
const handsOf = p => (PATTERNS[p].both ? ['b'] : ['l', 'r']);
export const handKeys = (state, { p, bpm }, hand) => CIRCLE.filter(k => best(state, p, hand, k) >= bpm).length;
export const fingerStepShare = (state, step) => {
  const hands = handsOf(step.p);
  return hands.reduce((s, h) => s + Math.min(1, handKeys(state, step, h) / FINGER_KEYS), 0) / hands.length;
};
// What to drill next: the first unfinished step, the hand that lags behind, and a key that hand has not done yet.
export function nextFinger(state, { oneLine = false, dayKeyPc = null, avoid = null } = {}) {
  const open = FINGER_STEPS.filter(s => fingerStepShare(state, s) < 1 && !(oneLine && PATTERNS[s.p].both));
  const step = (avoid && open.find(s => s.p !== avoid)) || open[0] || FINGER_STEPS.at(-1);
  const hands = handsOf(step.p);
  const hand = hands.length === 1 ? 'b' : handKeys(state, step, 'l') < handKeys(state, step, 'r') ? 'l' : 'r';
  const undone = CIRCLE.filter(k => best(state, step.p, hand, k) < step.bpm);
  const started = undone.find(k => state.finger[step.p]?.now?.[hand + k]);
  const key = started ?? (undone.includes(dayKeyPc) ? dayKeyPc : undone[0]) ?? 0;
  const bpm = state.finger[step.p]?.now?.[hand + key] || Math.max(44, Math.min(step.bpm, bestTempo(state, step.p, hand) || step.bpm - 8));
  return { step, hand, key, bpm };
}
export const bestTempo = (state, p, hand) => Math.max(0, ...Object.values(state.finger[p]?.[hand] || {}));
// The tempo stays fixed within a set and only moves between sets: up when clean, down when it falls apart.
export function fingerResult(state, { step, hand, key, bpm }, { acc, even }) {
  const f = state.finger[step.p] ||= {}, now = f.now ||= {}, id = hand + key;
  const clean = acc >= 0.94 && even;
  if (clean) { (f[hand] ||= {})[key] = Math.max(best(state, step.p, hand, key), bpm); }
  const next = clean ? (bpm >= step.bpm ? null : Math.min(step.bpm, bpm + 6)) : acc < 0.8 ? Math.max(40, bpm - 6) : bpm;
  if (next === null) delete now[id]; else now[id] = next;
  return { clean, next };
}

// ── loops ───────────────────────────────────────────────────────────────────
export const loopKeys = (state, id, tier) => state.loops[id]?.[tier] || [];
// All loops on the beat first, then the same loops with syncopation, then sparse: each comes back later, harder.
export function loopOrder() {
  const out = [];
  for (let wave = 0; wave < LOOPS.length + TIERS.length * 2; wave++) TIERS.forEach((t, i) => { const l = LOOPS[wave - i * 2]; if (l) out.push({ loop: l, tier: t }); });
  return out;
}
const ORDER = loopOrder();
export function nextLoop(state, dayKeyPc = null) {
  const at = ORDER.find(o => loopKeys(state, o.loop.id, o.tier.id).length < LOOP_KEYS) || ORDER[Math.floor(Math.random() * ORDER.length)];
  const done = loopKeys(state, at.loop.id, at.tier.id), open = CIRCLE.filter(k => !done.includes(k));
  return { ...at, key: open.includes(dayKeyPc) ? dayKeyPc : open[0] ?? 0 };
}
export function loopResult(state, { loop, tier, key }, passed) {
  if (!passed) return;
  const keys = (state.loops[loop.id] ||= {})[tier.id] ||= [];
  if (!keys.includes(key)) keys.push(key);
}

// ── echo ────────────────────────────────────────────────────────────────────
// 2 = by ear, 1 = with the notes shown
export const lickKeys = (state, id, level = 1) => CIRCLE.filter(k => (state.licks[id]?.[k] || 0) >= level);
export const learnedLicks = state => LICKS.filter(l => lickKeys(state, l.id).length >= 1);
export function nextLick(state, { dayKeyPc = null, avoid = null } = {}) {
  const active = LICKS.filter(l => lickKeys(state, l.id, 2).length < LICK_KEYS).slice(0, 2);
  const later = LICKS.filter(l => lickKeys(state, l.id, 2).length >= LICK_KEYS && lickKeys(state, l.id, 2).length < 12);
  const pool = later.length && Math.random() < 0.3 ? later : active.length ? active : later.length ? later : LICKS;
  const lick = pool.find(l => l.id !== avoid) || pool[0];
  const open = CIRCLE.filter(k => (state.licks[lick.id]?.[k] || 0) < 2);
  return { lick, key: open.includes(dayKeyPc) && lickKeys(state, lick.id).length ? dayKeyPc : open[0] ?? CIRCLE[Math.floor(Math.random() * 12)] };
}
export function lickResult(state, id, key, level) { const l = state.licks[id] ||= {}; l[key] = Math.max(l[key] || 0, level); }

// ── solo ────────────────────────────────────────────────────────────────────
export function nextMission(state, dayKeyPc = null) {
  const open = MISSIONS.filter(m => (state.solo[m.id]?.keys || []).length < MISSION_KEYS);
  // Without any lick in the fingers, the lick mission would be a dead end.
  const mission = open.find(m => m.id !== 'lick' || learnedLicks(state).length >= 2) || MISSIONS.at(-1);
  const done = state.solo[mission.id]?.keys || [], keys = CIRCLE.filter(k => !done.includes(k));
  return { mission, key: keys.includes(dayKeyPc) ? dayKeyPc : keys[0] ?? 0 };
}
export function soloResult(state, id, key, score, passed) {
  const s = state.solo[id] ||= { best: 0, keys: [] };
  s.best = Math.max(s.best, score);
  if (passed && !s.keys.includes(key)) s.keys.push(key);
}

// ── levels, shown on the five keys ──────────────────────────────────────────
export function ladder(state, module) {
  const count = (list, share) => { let level = 0; while (level < list.length && share(list[level]) >= 1) level++; return { level, share: level < list.length ? share(list[level]) : 1, of: list.length, item: list[Math.min(level, list.length - 1)] }; };
  if (module === 'chords') return { level: state.stage, share: Math.min(1, stageShare(state, state.stage) / STAGE_DONE), of: CHORD_STAGES.length, title: CHORD_STAGES[state.stage].name };
  if (module === 'finger') { const l = count(FINGER_STEPS, s => fingerStepShare(state, s)); return { ...l, title: `${PATTERNS[l.item.p].name} · ${l.item.bpm}` }; }
  if (module === 'loop') { const l = count(ORDER, o => loopKeys(state, o.loop.id, o.tier.id).length / LOOP_KEYS); return { ...l, title: `${l.item.loop.name}` }; }
  if (module === 'echo') { const l = count(LICKS, k => lickKeys(state, k.id, 2).length / LICK_KEYS); return { ...l, title: l.item.name }; }
  const l = count(MISSIONS, m => (state.solo[m.id]?.keys || []).length / MISSION_KEYS); return { ...l, title: l.item.name };
}

// ── tones and unlocks ───────────────────────────────────────────────────────
export function addTones(state, n, now) {
  const before = state.tones;
  state.tones += n; today(state, now).tones += n;
  return UNLOCKS.filter(u => u.at > before && u.at <= state.tones);
}
export const nextUnlock = state => UNLOCKS.find(u => u.at > state.tones) || null;
export const unlocked = (state, kind) => UNLOCKS.filter(u => u.kind === kind && u.at <= state.tones);

// ── a round ─────────────────────────────────────────────────────────────────
// Short, mixed blocks instead of one long drill, finger first and always a solo at the end.
const SECONDS = { finger: 75, chords: 80, loop: 85, echo: 80, solo: 80 };
export function composeRound(state, minutes) {
  const total = minutes * 60, plan = ['finger', 'chords', 'echo', 'loop'];
  const sum = list => list.reduce((s, m) => s + SECONDS[m], 0);
  const relative = m => { const l = ladder(state, m); return (l.level + l.share) / l.of; };
  while (sum(plan) + SECONDS.solo < total - 40) {
    const counts = m => plan.filter(x => x === m).length;
    const options = MODULES.filter(m => m !== plan.at(-1));
    // Solo and chords matter most here; after that, whatever lags behind.
    const cost = m => counts(m) * 1.0 + relative(m) * 1.5 - (m === 'solo' ? 0.75 : m === 'chords' ? 0.3 : 0);
    plan.push(options.sort((a, b) => cost(a) - cost(b))[0]);
  }
  if (plan.at(-1) !== 'solo') plan.push('solo');
  return plan;
}
export function streakDays(state, now = new Date()) {
  let n = 0;
  for (const d = new Date(now); ; d.setDate(d.getDate() - 1)) {
    if ((state.days[dayKey(d)]?.sec || 0) > 30) n++; else if (n || dayKey(d) !== dayKey(now)) return n;
  }
}
export { median, TYPES };
