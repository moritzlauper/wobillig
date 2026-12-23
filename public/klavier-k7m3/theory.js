// Pitch classes, chord types, spelling and voicings. Pure functions, no DOM.
export const mod = (n, m = 12) => ((n % m) + m) % m;

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
export const MAJOR_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const MINOR_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
// Circle of fourths, the order a new lick or loop travels through the keys.
export const CIRCLE = [0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7];

// all: every tone that belongs; opt: tones that may be missing (the fifth, mostly).
export const TYPES = {
  maj: { sym: '', name: 'Dur', all: [0, 4, 7], opt: [] },
  min: { sym: 'm', name: 'Moll', all: [0, 3, 7], opt: [], minor: true },
  maj7: { sym: 'maj7', name: 'Major 7', all: [0, 4, 7, 11], opt: [7] },
  m7: { sym: 'm7', name: 'Moll 7', all: [0, 3, 7, 10], opt: [7], minor: true },
  7: { sym: '7', name: 'Dominant 7', all: [0, 4, 7, 10], opt: [7] },
  sus7: { sym: '7sus4', name: '7 sus4', all: [0, 5, 7, 10], opt: [7] },
  add9: { sym: 'add9', name: 'Add 9', all: [0, 2, 4, 7], opt: [7] },
  m9: { sym: 'm9', name: 'Moll 9', all: [0, 2, 3, 7, 10], opt: [7], minor: true },
  maj9: { sym: 'maj9', name: 'Major 9', all: [0, 2, 4, 7, 11], opt: [7] },
  13: { sym: '13', name: 'Dominant 13', all: [0, 2, 4, 7, 9, 10], opt: [2, 7] },
  m6: { sym: 'm6', name: 'Moll 6', all: [0, 3, 7, 9], opt: [7], minor: true },
  m7b5: { sym: 'm7♭5', name: 'Moll 7 ♭5', all: [0, 3, 6, 10], opt: [], minor: true },
  alt: { sym: '7♯5♯9', name: 'Alteriert', all: [0, 3, 4, 8, 10], opt: [] },
  // A major triad a whole step below its bass note: the soft gospel dominant.
  slash: { sym: '/', name: 'Slash', all: [0, 2, 5, 10], opt: [] },
};

export const rootName = (pc, type = 'maj') => (TYPES[type]?.minor ? MINOR_NAMES : MAJOR_NAMES)[mod(pc)];

export function chordName(pc, type) {
  if (type === 'slash') return `${MAJOR_NAMES[mod(pc - 2)]}/${MAJOR_NAMES[mod(pc)]}`;
  return rootName(pc, type) + TYPES[type].sym;
}

// Spell a degree inside a key, so that the ♭VII of A♭ reads G♭ and not F♯.
export function spell(keyPc, letterSteps, semis, minor = false) {
  const key = (minor ? MINOR_NAMES : MAJOR_NAMES)[mod(keyPc)];
  const letter = mod(LETTERS.indexOf(key[0]) + letterSteps, 7);
  const pc = mod(keyPc + semis);
  let acc = mod(pc - NATURAL[letter]);
  if (acc > 6) acc -= 12;
  const name = LETTERS[letter] + (acc > 0 ? '♯'.repeat(acc) : '♭'.repeat(-acc));
  // Nobody wants to read C♭ or a double flat at tempo.
  return Math.abs(acc) > 1 || ['C♭', 'F♭', 'E♯', 'B♯'].includes(name) ? MAJOR_NAMES[pc] : name;
}

// The same tone is C♯ over A and D♭ over B♭: names follow the root they belong to.
const DEGREE_LETTER = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];
export function nameFrom(root, midi) {
  const letter = LETTERS.indexOf(root[0]), pc = mod(NATURAL[letter] + (root[1] === '♯' ? 1 : root[1] === '♭' ? -1 : 0));
  const target = mod(letter + DEGREE_LETTER[mod(midi - pc)], 7);
  let acc = mod(midi - NATURAL[target]);
  if (acc > 6) acc -= 12;
  const name = LETTERS[target] + (acc > 0 ? '♯' : '♭').repeat(Math.abs(acc));
  return Math.abs(acc) > 1 || ['C♭', 'F♭', 'E♯', 'B♯'].includes(name) ? (root[1] === '♯' ? MINOR_NAMES : MAJOR_NAMES)[mod(midi)] : name;
}
export const noteName = (midi, minor = false) => (minor ? MINOR_NAMES : MAJOR_NAMES)[mod(midi)];
export const pcSet = notes => new Set([...notes].map(n => mod(n)));
export const chordPcs = (root, type) => TYPES[type].all.map(i => mod(root + i));
export const neededPcs = (root, type) => TYPES[type].all.filter(i => !TYPES[type].opt.includes(i)).map(i => mod(root + i));

// The third (or the fourth of a sus chord) and the seventh (or sixth, or fifth): the tones that carry the colour.
export function guideTones(root, type) {
  const all = TYPES[type].all;
  const third = [4, 3, 5].find(i => all.includes(i)) ?? 7;
  const seventh = [11, 10, 9, 7].find(i => all.includes(i)) ?? 7;
  return { third: mod(root + (type === 'alt' ? 4 : third)), seventh: mod(root + seventh) };
}

// Nearest closed voicing of these pitch classes to the previous one, inside a range.
export function nearestVoicing(pcs, prev, lo = 55, hi = 79) {
  const uniq = [...new Set(pcs.map(p => mod(p)))].sort((a, b) => a - b);
  const centre = prev?.length ? prev.reduce((a, b) => a + b, 0) / prev.length : (lo + hi) / 2;
  let best = null, bestCost = Infinity;
  for (let low = lo; low <= hi; low++) {
    const start = uniq.indexOf(mod(low));
    if (start < 0) continue;
    const notes = [low];
    for (let k = 1; k < uniq.length; k++) {
      const next = uniq[(start + k) % uniq.length];
      notes.push(notes[k - 1] + mod(next - notes[k - 1]));
    }
    if (notes.at(-1) > hi) continue;
    const cost = prev?.length === notes.length
      ? notes.reduce((sum, n, i) => sum + Math.abs(n - prev[i]), 0)
      : Math.abs(notes.reduce((a, b) => a + b, 0) / notes.length - centre) * notes.length;
    // A semitone on top of the chord sounds harsh, a semitone at the very bottom muddy.
    const rub = notes.at(-1) - notes.at(-2) === 1 ? 2 : 0;
    if (cost + rub < bestCost) { bestCost = cost + rub; best = notes; }
  }
  return best || uniq.map(p => lo + mod(p - lo));
}

// How far the hand travels between two chords, in semitones per note.
export function movement(a, b) {
  if (!a?.length || !b?.length) return 0;
  const x = [...a].sort((p, q) => p - q), y = [...b].sort((p, q) => p - q);
  const near = (n, list) => Math.min(...list.map(m => Math.abs(m - n)));
  return (y.reduce((s, n) => s + near(n, x), 0) / y.length + x.reduce((s, n) => s + near(n, y), 0) / x.length) / 2;
}
