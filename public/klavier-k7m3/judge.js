// Turns what was played into a judgement. Pure functions: times in milliseconds or beats, notes as MIDI numbers.
import { mod, pcSet, TYPES, neededPcs, chordPcs, guideTones } from './theory.js';

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
export const median = list => {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const spread = list => {
  const m = mean(list);
  return Math.sqrt(mean(list.map(x => (x - m) ** 2)));
};

// ── chords ──────────────────────────────────────────────────────────────────
// Which pitch classes a task accepts and needs. voicing: undefined | 'shell' | 'rootless'.
export function chordTask(root, type, voicing) {
  const all = chordPcs(root, type), g = guideTones(root, type);
  if (voicing === 'shell') return { need: [mod(root), g.third, g.seventh], all: [mod(root), g.third, g.seventh], bass: mod(root) };
  if (voicing === 'rootless') return { need: neededPcs(root, type).filter(p => p !== mod(root)), all: all.filter(p => p !== mod(root)) };
  return { need: neededPcs(root, type), all, bass: type === 'slash' ? mod(root) : undefined };
}
// In a loop the bass is already playing: the two colour tones are enough, everything else is free.
export function loopTask(root, type) {
  const g = guideTones(root, type);
  const triad = TYPES[type].all.length === 3 || type === 'add9';
  const fifth = mod(root + 7);
  return { need: type === 'slash' ? [mod(root + 5), mod(root + 10)] : triad ? [g.third, ...(type === 'add9' ? [mod(root + 2)] : [fifth])] : [g.third, g.seventh], all: chordPcs(root, type) };
}
export function judgeChord(held, task) {
  const pcs = pcSet(held);
  const wrong = [...pcs].filter(p => !task.all.includes(p));
  const missing = task.need.filter(p => !pcs.has(p));
  const bassOk = task.bass === undefined || !held.length || mod(Math.min(...held)) === task.bass;
  return { complete: !wrong.length && !missing.length && bassOk, wrong, missing, bassOk };
}

// ── finger patterns ─────────────────────────────────────────────────────────
// expected: [{ midi, t }], played: [{ midi, t, vel }]. Any octave is fine, a constant offset is not held against anyone.
// loose: notes heard through a microphone may be an octave off and now and then badly timed, so tones are
// compared by name and the two worst timings per bar are left out of the evenness.
export function matchSequence(expected, played, win, loose = false) {
  const attempt = (shift, offset) => {
    const used = new Set(), pairs = [];
    for (const e of expected) {
      let best = -1, gap = win;
      played.forEach((p, i) => {
        const d = Math.abs(p.t - e.t - offset);
        if (!used.has(i) && (loose ? mod(p.midi - e.midi) === 0 : p.midi === e.midi + shift) && d <= gap) { gap = d; best = i; }
      });
      if (best >= 0) { used.add(best); pairs.push([e, played[best]]); }
    }
    // A low string often reports its octave as a second note; that is not a wrong key.
    const ghosts = loose ? played.filter((p, i) => !used.has(i) && pairs.some(([, q]) => Math.abs(q.t - p.t) < 70 && mod(p.midi - q.midi) === 0)).length : 0;
    return { pairs, extras: played.length - used.size - ghosts };
  };
  let best = { pairs: [], extras: played.length }, bestShift = 0;
  for (const shift of loose ? [0] : [0, 12, -12, 24, -24, 36, -36]) {
    const r = attempt(shift, 0);
    if (r.pairs.length > best.pairs.length) { best = r; bestShift = shift; }
  }
  const offset = median(best.pairs.map(([e, p]) => p.t - e.t));
  const again = attempt(bestShift, offset);
  if (again.pairs.length >= best.pairs.length) best = again;
  let devs = best.pairs.map(([e, p]) => p.t - e.t);
  if (loose) { const m = median(devs); devs = devs.sort((a, b) => Math.abs(a - m) - Math.abs(b - m)).slice(0, Math.ceil(devs.length * 0.875)); }
  const vels = best.pairs.map(([, p]) => p.vel ?? 0.7);
  return {
    hit: best.pairs.length, total: expected.length, extras: best.extras,
    acc: clamp((best.pairs.length - 0.5 * best.extras) / Math.max(1, expected.length)),
    offset, jitter: devs.length > 3 ? spread(devs) : 999, velSpread: spread(vels),
  };
}
// How uneven a run may be: an eighth of the note length, but between 14 and 32 ms.
export const jitterLimit = (stepMs, approx = false) => Math.min(32, Math.max(14, stepMs / 8)) * (approx ? 1.5 : 1);

// ── echo ────────────────────────────────────────────────────────────────────
function lcs(a, b) {
  const row = new Array(b.length + 1).fill(0);
  for (const x of a) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = x === b[j - 1] ? diag + 1 : Math.max(row[j], row[j - 1]);
      diag = keep;
    }
  }
  return row[b.length];
}
export function echoScore(expected, played, loose = false) {
  if (!played.length) return { pitch: 0, rhythm: 0, passed: false };
  const want = expected.map(n => n.midi);
  let pitch = 0;
  for (const shift of [0, 12, -12, 24, -24, 36, -36]) {
    const [a, b] = [want, played.map(n => n.midi + shift)].map(l => (loose ? l.map(n => mod(n)) : l));
    pitch = Math.max(pitch, lcs(a, b) / Math.max(want.length, played.length));
  }
  let rhythm = 0;
  if (played.length === expected.length && expected.length > 1) {
    const gaps = list => {
      const d = list.slice(1).map((n, i) => n.t - list[i].t), sum = d.reduce((a, b) => a + b, 0) || 1;
      return d.map(x => x / sum);
    };
    const a = gaps(expected), b = gaps(played);
    rhythm = clamp(1 - a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0));
  }
  return { pitch, rhythm, passed: pitch === 1 && rhythm >= 0.55 };
}

// ── solo ────────────────────────────────────────────────────────────────────
// notes: [{ midi, beat, dur }] sorted by beat. chordAt(beat) → { root, type }.
export function phrases(notes, gap = 1.5) {
  const out = [];
  for (const n of notes) {
    const last = out.at(-1), prev = last?.at(-1);
    if (prev && n.beat - prev.beat < gap) last.push(n); else out.push([n]);
  }
  return out;
}
export function findLicks(notes, licks) {
  const found = [];
  for (const lick of licks) {
    const want = lick.notes.slice(1).map((n, i) => n[0] - lick.notes[i][0]);
    for (let i = 0; i + want.length < notes.length; i++) {
      if (want.every((step, k) => notes[i + k + 1].midi - notes[i + k].midi === step && notes[i + k + 1].beat - notes[i + k].beat < 2)) {
        found.push({ id: lick.id, name: lick.name, beat: notes[i].beat });
        i += want.length;
      }
    }
  }
  return found;
}

const nearBeat = (beat, width = 0.2) => Math.abs(beat - Math.round(beat)) <= width;
export function soloScore(kind, notes, { chordAt, beats, changes, allowed, licks = [], approx = false }) {
  const isChord = n => chordPcs(chordAt(n.beat).root, chordAt(n.beat).type).includes(mod(n.midi));
  const onBeats = notes.filter(n => nearBeat(n.beat));
  const goals = onBeats.length ? onBeats.filter(isChord).length / onBeats.length : 0;
  const sounding = clamp(notes.reduce((s, n, i) => s + Math.min(n.dur, (notes[i + 1]?.beat ?? beats) - n.beat), 0) / beats);
  const silence = 1 - sounding;
  const air = silence < 0.3 ? silence / 0.3 : silence > 0.8 ? (1 - silence) / 0.2 : 1;
  const lengths = new Set(notes.slice(1).map((n, i) => Math.round((n.beat - notes[i].beat) * 4)));
  const variety = clamp((lengths.size - 1) / 4);
  const parts = phrases(notes);
  const facts = [];
  let score = 0;
  const targets = () => {
    let sum = 0, seen = 0;
    for (const c of changes) {
      const first = notes.filter(n => n.beat >= c - 0.3 && n.beat < c + 1.2)[0];
      if (!first) continue;
      const chord = chordAt(c + 0.01), g = guideTones(chord.root, chord.type), pc = mod(first.midi);
      seen++; sum += pc === g.third || pc === g.seventh ? 1 : chordPcs(chord.root, chord.type).includes(pc) ? 0.4 : 0;
    }
    return seen >= Math.max(2, changes.length * 0.4) ? { rate: sum / seen, seen } : { rate: (sum / Math.max(1, seen)) * 0.5, seen };
  };
  switch (kind) {
    case 'drei': {
      const inside = notes.filter(n => allowed.includes(mod(n.midi))).length / Math.max(1, notes.length);
      score = 60 * clamp((inside - 0.6) / 0.35) + 25 * air + 15 * variety;
      facts.push(`${Math.round(inside * 100)}% der Töne aus deinen dreien`, `${Math.round(silence * 100)}% Pause`);
      break;
    }
    case 'akkord':
      score = 80 * clamp((goals - 0.35) / 0.45) + 20 * air;
      facts.push(`${Math.round(goals * 100)}% Akkordtöne auf den Schlägen`);
      break;
    case 'terz': {
      const t = targets();
      score = 100 * clamp((t.rate - 0.1) / 0.6);
      facts.push(`${t.seen} von ${changes.length} Akkordwechseln angespielt`, `${Math.round(t.rate * 100)}% Zielgenauigkeit`);
      break;
    }
    case 'luft': {
      const rests = parts.slice(1).map((p, i) => p[0].beat - parts[i].at(-1).beat);
      const good = rests.filter(r => r >= 2).length;
      score = 60 * clamp(good / 4) + 40 * air;
      facts.push(`${parts.length} Phrasen`, `${good} Pausen von zwei Schlägen oder mehr`);
      break;
    }
    case 'neben': {
      const off = notes.filter(n => !nearBeat(n.beat, 0.15)).length / Math.max(1, notes.length);
      score = 70 * clamp((off - 0.1) / 0.4) + 30 * clamp((goals - 0.2) / 0.5);
      facts.push(`${Math.round(off * 100)}% der Töne neben dem Schlag`);
      break;
    }
    case 'motiv': {
      const shape = p => p.slice(1, 5).map((n, i) => Math.sign(n.midi - p[i].midi) + ':' + Math.round((n.beat - p[i].beat) * 2));
      const usable = parts.filter(p => p.length >= 3);
      const alike = usable.slice(1).map((p, i) => {
        const a = shape(usable[i]), b = shape(p), n = Math.min(a.length, b.length);
        return a.slice(0, n).filter((x, k) => x === b[k]).length / n;
      });
      const same = alike.filter(x => x >= 0.6).length;
      score = 80 * clamp(same / 3) + 20 * air;
      facts.push(`Motiv ${same} Mal wieder aufgenommen`);
      break;
    }
    case 'schleich': {
      const hits = notes.filter((n, i) => i && n.midi - notes[i - 1].midi === 1 && n.beat - notes[i - 1].beat <= 0.8 && isChord(n)).length;
      score = 100 * clamp(hits / (beats / 8));
      facts.push(`${hits} Mal von unten angeschlichen`);
      break;
    }
    case 'umzing': {
      let hits = 0;
      for (let i = 2; i < notes.length; i++) {
        const [a, b, c] = [notes[i - 2], notes[i - 1], notes[i]];
        const x = a.midi - c.midi, y = b.midi - c.midi;
        if (x * y < 0 && Math.abs(x) <= 3 && Math.abs(y) <= 3 && c.beat - a.beat <= 2 && isChord(c)) hits++;
      }
      score = 100 * clamp(hits / (beats / 12));
      facts.push(`${hits} Zieltöne umzingelt`);
      break;
    }
    case 'lick': {
      const found = findLicks(notes, licks);
      score = 100 * clamp(found.length / 2);
      facts.push(found.length ? `Gehört: ${[...new Set(found.map(f => f.name))].join(', ')}` : 'Kein bekanntes Lick gehört');
      break;
    }
    case 'frage': {
      let good = 0;
      parts.forEach((p, i) => {
        const end = p.at(-1), c = chordAt(end.beat), g = guideTones(c.root, c.type);
        const closed = [mod(c.root), g.third].includes(mod(end.midi));
        if (i % 2 ? closed : !closed) good++;
      });
      score = parts.length < 4 ? 20 * parts.length / 4 : 100 * clamp((good / parts.length - 0.3) / 0.5);
      facts.push(`${good} von ${parts.length} Phrasenenden passen`);
      break;
    }
    case 'links': {
      // Heard through a microphone, a low string can be taken for its octave: then only the tones count.
      const low = approx ? 1 : notes.filter(n => n.midi < 62).length / Math.max(1, notes.length);
      score = 50 * clamp((low - 0.5) / 0.45) + 50 * clamp((goals - 0.3) / 0.45);
      if (!approx) facts.push(`${Math.round(low * 100)}% unterhalb vom mittleren C`);
      facts.push(`${Math.round(goals * 100)}% Akkordtöne auf den Schlägen`);
      break;
    }
    default:
      score = 50 * clamp((goals - 0.3) / 0.45) + 25 * air + 25 * variety;
      facts.push(`${Math.round(goals * 100)}% Akkordtöne auf den Schlägen`, `${Math.round(silence * 100)}% Pause`);
  }
  // A handful of notes is not a solo, however well they are placed.
  const enough = clamp(notes.length / (beats / 4));
  if (enough < 1) facts.unshift('Zu wenig Töne, spiel mehr');
  return { score: Math.round(score * enough), facts, passed: score * enough >= 65 };
}
