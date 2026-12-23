// Everything there is to practise. Licks, loops and patterns are written for this app; none is a transcription.

// ── Akkorde ─────────────────────────────────────────────────────────────────
// goal: milliseconds from seeing the name to holding the chord.
export const CHORD_STAGES = [
  { id: 'dreiklang', name: 'Dreiklänge', types: ['maj', 'min'], goal: 2500, hint: 'Beliebige Umkehrung. Nimm die, die unter der Hand liegt.' },
  { id: 'sieben', name: 'Septakkorde', types: ['maj7', 'm7'], goal: 3000, hint: 'Die Quinte darf fehlen. Terz und Septime machen die Farbe.' },
  { id: 'spannung', name: 'Dominanten', types: ['7', 'sus7'], goal: 3000, hint: 'Bei sus4 bleibt die Terz weg und die Quarte kommt dazu.' },
  { id: 'huelle', name: 'Griffe links', types: ['maj7', 'm7', '7'], voicing: 'shell', goal: 2800, hint: 'Nur drei Töne: Grundton unten, dazu Terz und Septime. Das ist der Griff, unter dem die rechte Hand frei bleibt.' },
  { id: 'neun', name: 'Neunen', types: ['add9', 'm9', 'maj9'], goal: 3600, hint: 'Die Neun ist der Ton einen Ganzton über dem Grundton.' },
  { id: 'slash', name: 'Slash und Sechs', types: ['slash', 'm6'], goal: 3600, hint: 'G♭/A♭ heisst: G♭-Dur über A♭ im Bass.' },
  { id: 'ohne', name: 'Ohne Grundton', types: ['m9', 'maj9'], voicing: 'rootless', goal: 3800, hint: 'Lass den Grundton weg. Es bleiben Terz, Septime und Neun, die Quinte ist freiwillig.' },
  { id: 'stufen', name: 'Stufen', degrees: true, goal: 3800, hint: 'Rechne die Stufe in der Tonart aus und greif den Akkord.' },
  { id: 'farben', name: 'Dunkle Farben', types: ['m7b5', 'alt', '13'], goal: 4500, hint: 'Alteriert heisst hier: Grundton, Terz, ♯5, Septime und ♯9.' },
  { id: 'blind', name: 'Alles schnell', types: ['maj7', 'm7', '7', 'm9', 'maj9', 'sus7', 'slash'], goal: 1800, hint: 'Alles gemischt. Nicht nachdenken, greifen.' },
];

// semis, letter steps, type, roman
export const DEGREES = [
  [0, 0, 'maj7', 'I'], [2, 1, 'm7', 'ii'], [4, 2, 'm7', 'iii'], [5, 3, 'maj7', 'IV'],
  [7, 4, '7', 'V'], [9, 5, 'm7', 'vi'], [10, 6, 'maj', '♭VII'], [5, 3, 'm6', 'iv'],
];

// ── Loops ───────────────────────────────────────────────────────────────────
// bars: [semitones above the key, letter steps, chord type, roman]
export const LOOPS = [
  { id: 'zwei', name: 'Zwei Farben', bpm: 72, groove: 'weich', bars: [[0, 0, 'maj7', 'I'], [5, 3, 'maj7', 'IV']], tip: 'Zwei Akkorde, zwei gemeinsame Töne. Lass liegen, was liegen kann.' },
  { id: 'heim', name: 'Nach Hause', bpm: 78, groove: 'gerade', bars: [[9, 5, 'm7', 'vi'], [5, 3, 'maj7', 'IV'], [0, 0, 'add9', 'I'], [7, 4, 'sus7', 'V']], tip: 'Such für jeden Akkord die Umkehrung, die am nächsten liegt.' },
  { id: 'moll', name: 'Blaue Stunde', bpm: 70, groove: 'weich', minor: true, bars: [[0, 0, 'm9', 'i'], [8, 5, 'maj7', '♭VI'], [3, 2, 'maj7', '♭III'], [10, 6, 'add9', '♭VII']], tip: 'Moll, aber nie traurig. Die Neun gehört nach oben.' },
  { id: 'flach', name: 'Kirche hinten links', bpm: 84, groove: 'schlepp', bars: [[10, 6, 'add9', '♭VII'], [0, 0, 'maj', 'I'], [5, 3, 'add9', 'IV'], [7, 4, 'maj', 'V']], tip: 'Einfache Dreiklänge mit viel Platz. Der Akkord auf ♭VII gibt die Wärme.' },
  { id: 'plagal', name: 'Moll-Schatten', bpm: 68, groove: 'weich', bars: [[5, 3, 'maj7', 'IV'], [5, 3, 'm6', 'iv'], [0, 0, 'maj9', 'I'], [9, 5, 'm7', 'vi']], tip: 'Von IV zu iv bewegt sich nur ein Ton: Die Terz fällt einen Halbton.' },
  { id: 'gospel', name: 'Weicher Fünfer', bpm: 76, groove: 'schlepp', bars: [[2, 1, 'm9', 'ii'], [7, 4, 'slash', 'IV/V'], [0, 0, 'maj9', 'I'], [9, 5, 'm7', 'vi']], tip: 'Der Slash-Akkord ersetzt die Dominante. Er zieht, ohne zu drängen.' },
  { id: 'zweifuenf', name: 'Zwei Fünf Eins', bpm: 80, groove: 'swing', bars: [[2, 1, 'm9', 'ii'], [7, 4, '13', 'V'], [0, 0, 'maj9', 'I'], [9, 5, 'alt', 'VI']], tip: 'Terz und Septime tauschen von Akkord zu Akkord die Rollen.' },
  { id: 'durchgang', name: 'Hintertür', bpm: 74, groove: 'gerade', bars: [[0, 0, 'maj7', 'I'], [4, 2, '7', 'III'], [9, 5, 'm9', 'vi'], [7, 4, 'm7', 'v']], tip: 'Die III als Septakkord öffnet die Tür zur vi.' },
  { id: 'halb', name: 'Halbton tiefer', bpm: 72, groove: 'schlepp', bars: [[2, 1, 'm9', 'ii'], [1, 1, 'maj7', '♭II'], [0, 0, 'maj9', 'I'], [0, 0, 'maj9', 'I']], tip: 'Der ganze Griff rutscht in Halbtönen nach unten.' },
];
// Rhythm of the chords in sixteenths. Each loop is played in these three ways.
export const TIERS = [
  { id: 'takt', name: 'Auf die Eins', hits: [0], text: 'Greif jeden Akkord auf Schlag 1.' },
  { id: 'groove', name: 'Mit Versatz', hits: [0, 6], text: 'Zwei Anschläge pro Takt: Auf die 1 und auf die «und» nach der 2.' },
  { id: 'karg', name: 'Karg', hits: [0, 6], max: 3, text: 'Gleicher Rhythmus, aber höchstens drei Töne pro Akkord. Den Bass hast du schon.' },
];
export const LOOP_KEYS = 4; // keys a tier has to work in

// ── Finger ──────────────────────────────────────────────────────────────────
// steps are semitones above the key's root, in sixteenths; `both` lists left and right hand by step.
export const PATTERNS = {
  box: { name: 'Fünf Töne', steps: [0, 3, 5, 7, 10, 7, 5, 3], minor: true, tip: 'Mollpentatonik. Jeder Ton gleich lang, Handgelenk locker.' },
  wurf: { name: 'Maj9-Wurf', steps: [0, 4, 7, 11, 14, 11, 7, 4], tip: 'Die Hand öffnet sich nach aussen. Nicht spreizen, sondern mitwandern.' },
  dreier: { name: 'Dreiergruppen', steps: [0, 3, 5, 3, 5, 7, 5, 7, 10, 7, 10, 12, 10, 7, 5, 3], minor: true, tip: 'Drei Töne vor, einer zurück. Das verschiebt sich gegen den Schlag.' },
  rutsch: { name: 'Rutscher', steps: [3, 4, 7, 9, 12, 9, 7, 4], tip: 'Von der kleinen in die grosse Terz rutschen. Wenn es passt mit demselben Finger.' },
  dorisch: { name: 'Dorisch', steps: [0, 2, 3, 5, 7, 9, 10, 12, 14, 12, 10, 9, 7, 5, 3, 2], minor: true, tip: 'Der Daumen geht früh unter die Hand, bevor du ihn brauchst.' },
  gegen: { name: 'Links Puls, rechts dagegen', minor: true, both: { l: { 0: 0, 4: 7, 8: 10, 12: 7 }, r: { 2: 10, 6: 12, 10: 15, 14: 12 } }, steps: new Array(16).fill(null), tip: 'Links die Schläge, rechts genau dazwischen.' },
  umzing: { name: 'Umzingeln', steps: [2, -1, 0, 3, 5, 2, 3, 7, 8, 6, 7, 10, 12, 9, 10, 7], minor: true, tip: 'Von oben, von unten, dann der Zielton. Das ist die Bewegung hinter jeder Jazzlinie.' },
  bogen: { name: 'Zwei Oktaven', steps: [0, 3, 7, 10, 12, 15, 19, 22, 24, 22, 19, 15, 12, 10, 7, 3], minor: true, tip: 'Der Arm trägt die Hand über die Tasten. Der Daumen setzt weich auf.' },
};
export const FINGER_STEPS = [
  ['box', 56], ['wurf', 56], ['dreier', 60], ['box', 72], ['rutsch', 64], ['gegen', 72], ['dorisch', 64], ['wurf', 72],
  ['dreier', 76], ['umzing', 60], ['rutsch', 80], ['bogen', 64], ['box', 90], ['dorisch', 80], ['gegen', 92], ['umzing', 76],
  ['wurf', 90], ['bogen', 80], ['dreier', 92], ['dorisch', 96], ['umzing', 90], ['bogen', 96],
].map(([p, bpm]) => ({ p, bpm }));
export const FINGER_KEYS = 3; // keys each hand has to manage at the goal tempo

// ── Echo ────────────────────────────────────────────────────────────────────
// notes: [semitones above the chord root, start, length] in sixteenths
export const LICKS = [
  { id: 'auf', name: 'Aufmachen', type: 'm7', notes: [[7, 0, 2], [10, 2, 2], [12, 4, 6]] },
  { id: 'zu', name: 'Zumachen', type: 'm7', notes: [[12, 0, 2], [10, 2, 2], [7, 4, 6]] },
  { id: 'seufzer', name: 'Seufzer', type: 'maj7', notes: [[11, 0, 3], [9, 3, 1], [7, 4, 6]] },
  { id: 'treppe', name: 'Treppe', type: 'm7', notes: [[3, 0, 2], [5, 2, 2], [7, 4, 2], [10, 6, 6]] },
  { id: 'rutscher', name: 'Rutscher', type: 'maj7', notes: [[3, 0, 1], [4, 1, 3], [7, 4, 2], [9, 6, 6]] },
  { id: 'neun', name: 'Von der Neun', type: 'm9', notes: [[14, 0, 2], [12, 2, 2], [10, 4, 2], [7, 6, 6]] },
  { id: 'zoegern', name: 'Zögern', type: 'm7', notes: [[7, 2, 2], [10, 6, 2], [12, 8, 2], [10, 10, 6]] },
  { id: 'bogenauf', name: 'Maj9-Bogen', type: 'maj9', notes: [[4, 0, 2], [7, 2, 2], [11, 4, 2], [14, 6, 6]] },
  { id: 'bogenab', name: 'm9-Bogen', type: 'm9', notes: [[14, 0, 2], [10, 2, 2], [7, 4, 2], [3, 6, 6]] },
  { id: 'umzdur', name: 'Terz umzingelt', type: 'maj7', notes: [[5, 0, 2], [3, 2, 2], [4, 4, 4], [7, 8, 4]] },
  { id: 'blau', name: 'Blauer Ton', type: 'm7', notes: [[7, 0, 2], [6, 2, 1], [5, 3, 3], [3, 6, 2], [0, 8, 6]] },
  { id: 'rolle', name: 'Rolle', type: 'm7', notes: [[0, 0, 1], [3, 1, 1], [5, 2, 1], [7, 3, 1], [10, 4, 6]] },
  { id: 'frage', name: 'Frage', type: 'maj7', notes: [[7, 0, 2], [9, 2, 2], [12, 4, 4], [14, 10, 6]] },
  { id: 'antwort', name: 'Antwort', type: 'maj7', notes: [[14, 2, 2], [12, 4, 2], [9, 6, 2], [7, 8, 2], [4, 10, 6]] },
  { id: 'umzmoll', name: 'Doppelt umzingelt', type: 'm7', notes: [[5, 0, 2], [4, 2, 2], [2, 4, 2], [3, 6, 4], [7, 10, 6]] },
  { id: 'kaskade', name: 'Kaskade', type: 'm7', notes: [[12, 0, 2], [10, 2, 2], [7, 4, 2], [10, 6, 2], [7, 8, 2], [5, 10, 2], [3, 12, 4]] },
  { id: 'bebop', name: 'Bebop-Schritt', type: '7', notes: [[12, 0, 2], [11, 2, 2], [10, 4, 2], [9, 6, 2], [7, 8, 2], [4, 10, 6]] },
  { id: 'schleife', name: 'Schleife', type: 'm9', notes: [[3, 0, 2], [7, 2, 2], [10, 4, 2], [14, 6, 2], [12, 8, 2], [11, 10, 2], [10, 12, 4]] },
];
export const LICK_KEYS = 4; // keys until the next lick arrives; the map on the progress page still counts to twelve

// ── Solo ────────────────────────────────────────────────────────────────────
export const MISSIONS = [
  { id: 'drei', name: 'Drei Töne', loop: 'zwei', text: 'Du hast nur drei Töne. Erfinde Rhythmus statt Melodie und lass Pausen.' },
  { id: 'akkord', name: 'Akkordtöne', loop: 'zwei', text: 'Auf den Schlägen nur Töne aus dem Akkord. Dazwischen ist alles erlaubt.' },
  { id: 'luft', name: 'Luft', loop: 'heim', text: 'Kurze Phrasen, danach mindestens zwei Schläge Stille.' },
  { id: 'terz', name: 'Ziel Terz', loop: 'zwei', text: 'Wenn der Akkord wechselt, landest du auf seiner Terz oder seiner Septime.' },
  { id: 'neben', name: 'Neben dem Schlag', loop: 'moll', text: 'Mindestens die Hälfte deiner Töne beginnt zwischen den Schlägen.' },
  { id: 'motiv', name: 'Ein Motiv', loop: 'heim', text: 'Spiel eine kurze Idee. Wiederhole sie und ändere jedes Mal nur etwas.' },
  { id: 'schleich', name: 'Anschleichen', loop: 'moll', text: 'Geh Akkordtöne einen Halbton von unten an.' },
  { id: 'lick', name: 'Lick einbauen', loop: 'moll', text: 'Bring mindestens zwei deiner gelernten Licks unter.' },
  { id: 'frage', name: 'Frage und Antwort', loop: 'flach', text: 'Die erste Phrase bleibt offen, die zweite endet auf Grundton oder Terz. So geht es immer weiter.' },
  { id: 'links', name: 'Links soliert', loop: 'moll', text: 'Die linke Hand spielt das Solo, unterhalb vom mittleren C. Das ist deine starke Seite.' },
  { id: 'umzing', name: 'Umzingeln', loop: 'gospel', text: 'Nimm einen Akkordton in die Zange: Einmal von oben, einmal von unten, dann treffen.' },
  { id: 'wechsel', name: 'Durch die Akkorde', loop: 'zweifuenf', text: 'Vier Akkorde, vier Ziele. Lande bei jedem Wechsel auf Terz oder Septime.', like: 'terz' },
  { id: 'frei', name: 'Frei', loop: 'plagal', text: 'Keine Vorgabe. Bewertet werden Ziele auf den Schlägen, Pausen und Abwechslung.' },
];
export const MISSION_KEYS = 3;

// ── Freischaltungen über gesammelte Töne ───────────────────────────────────
export const UNLOCKS = [
  { at: 0, kind: 'sound', id: 'epiano', name: 'E-Piano' },
  { at: 400, kind: 'groove', id: 'schlepp', name: 'Groove «Schlepper»' },
  { at: 1200, kind: 'sound', id: 'warm', name: 'Klang «Warmer Synth»' },
  { at: 2500, kind: 'groove', id: 'staub', name: 'Groove «Staub»' },
  { at: 4500, kind: 'sound', id: 'band', name: 'Klang «Tonband»' },
  { at: 7500, kind: 'groove', id: 'club', name: 'Groove «Baltimore»' },
  { at: 12000, kind: 'sound', id: 'glas', name: 'Klang «Glas»' },
  { at: 18000, kind: 'groove', id: 'bruch', name: 'Groove «Bruch»' },
  { at: 27000, kind: 'sound', id: 'orgel', name: 'Klang «Orgel»' },
  { at: 40000, kind: 'title', id: 'haende', name: 'Titel «Zwei linke Hände»' },
  { at: 60000, kind: 'title', id: 'nacht', name: 'Titel «Nachtschicht»' },
  { at: 100000, kind: 'title', id: 'hunderttausend', name: 'Titel «Hunderttausend»' },
];
export const GROOVES = {
  gerade: { swing: 0.5, k: [0, 7, 10], s: [4, 12], h: [0, 2, 4, 6, 8, 10, 12, 14] },
  weich: { swing: 0.54, k: [0, 10], r: [4, 12], h: [2, 6, 10, 14] },
  swing: { swing: 0.6, k: [0, 8], r: [4, 12], h: [0, 3, 4, 7, 8, 11, 12, 15] },
  schlepp: { swing: 0.58, late: 0.018, k: [0, 3, 10], s: [4, 12], h: [0, 2, 4, 6, 8, 10, 12, 14] },
  staub: { swing: 0.56, late: 0.012, k: [0, 6, 9], s: [4, 12, 15], h: [0, 2, 3, 6, 8, 10, 11, 14] },
  club: { swing: 0.5, k: [0, 4, 8, 11, 14], s: [4, 12], h: [2, 6, 10, 14] },
  bruch: { swing: 0.55, k: [0, 2, 10, 11], s: [4, 7, 12], h: [0, 2, 4, 5, 6, 8, 10, 12, 13, 14] },
};
