// Training against the computer, entirely on this device: same engine and screens as a real game,
// plus feedback after each of your moves (what the best move would have scored).
import { actions, viewFor, newRoom, newPlayer, fail } from './engine.js';
import { LANGS, BAG_OPTIONS } from './rules.js';
import { LEVELS, pickMove, rankOf, moveToPlay } from './solver.js';

export const SOLO = 'SOLO'; // never a real game code: those have no O
export const LEVEL_NAMES = Object.keys(LEVELS);
const KEY = 'plaettli:solo';
const ME = 'me', CPU = 'cpu';

/** Share of the possible points you scored over the game, from the move feedback. */
export function efficiency(coach) {
  const best = coach.reduce((s, c) => s + c.best, 0);
  return best ? Math.min(1, coach.reduce((s, c) => s + Math.min(c.yours, c.best), 0) / best) : null;
}

/**
 * brain: { analyze(lang, board, rack), has(lang, words), warm(lang) } (see brain.js)
 * store: { get(k), set(k, v), del(k) }, delay: ms the computer takes at least for a move.
 */
export function soloTransport({ brain, store, delay = 800, rand = Math.random }) {
  let room = null, meta = null, h = null, gen = 0, timer = null;
  let analysis = null; // { key, promise } for the position on your turn
  const randInt = (n) => Math.floor(rand() * n);
  const ctx = (dict) => ({ randInt, dict: () => dict, online: () => true, now: Date.now });

  const load = () => { try { const s = JSON.parse(store.get(KEY) || 'null'); return s?.room && s?.meta ? s : null; } catch { return null; } };
  const save = () => store.set(KEY, JSON.stringify({ room, meta }));
  const turnKey = () => `${room.log.length}:${room.bag.length}:${room.players[room.turn]?.id}`;
  const me = () => room.players.find((p) => p.id === ME);
  const cpu = () => room.players.find((p) => p.id === CPU);

  function emit() {
    if (!h) return;
    const view = viewFor(room, ME, () => true);
    view.solo = { level: meta.level, coach: meta.coach.slice(-40), hints: meta.hints, thinking: meta.thinking, hinted: meta.hinted };
    h.onState(view);
  }
  function analyzeMine() {
    if (room.status !== 'playing' || room.players[room.turn].id !== ME) return null;
    const key = turnKey();
    if (analysis?.key !== key) {
      const promise = brain.analyze(room.lang, room.board, me().rack);
      promise.catch(() => { if (analysis?.promise === promise) analysis = null; });
      analysis = { key, promise };
    }
    return analysis.promise;
  }
  // Feedback for the move you just made, compared with the best one from the same position.
  function coach(promise, entry) {
    const g = gen;
    promise.then((a) => {
      if (g !== gen) return;
      const best = a.moves[0];
      meta.coach.push({
        ...entry, best: best?.score ?? 0, bestWords: best?.words ?? [], bestTiles: best?.tiles ?? [],
        rank: entry.kind === 'play' ? rankOf(a.scores, entry.yours) : null, count: a.count,
      });
      save();
      emit();
    }).catch(() => {});
  }
  function next() {
    clearTimeout(timer);
    if (room.status !== 'playing') return;
    if (room.players[room.turn].id === CPU) timer = setTimeout(cpuTurn, 50);
    else analyzeMine();
  }
  async function cpuTurn() {
    const g = gen;
    meta.thinking = true;
    emit();
    let a = null;
    try { [a] = await Promise.all([brain.analyze(room.lang, room.board, cpu().rack), new Promise((r) => setTimeout(r, delay))]); } catch { /* list missing */ }
    if (g !== gen || room.status !== 'playing' || room.players[room.turn].id !== CPU) return;
    meta.thinking = false;
    if (!a) { emit(); timer = setTimeout(cpuTurn, 3000); return; } // try again (offline?)
    const move = pickMove(a.moves, meta.level, rand);
    const p = cpu();
    try {
      if (move) actions.play(room, p, { tiles: moveToPlay(move, p.rack) }, ctx({ has: () => true }));
      else if (room.bag.length >= 7) actions.swap(room, p, { ids: p.rack.filter((t) => !t.b).map((t) => t.id) }, ctx(null));
      else actions.pass(room, p, {}, ctx(null));
    } catch {
      actions.pass(room, p, {}, ctx(null));
    }
    room.log = room.log.slice(-30);
    save();
    next();
    emit();
  }

  function newGame(name, lang, level, bagSize = 100) {
    room = newRoom(SOLO, lang);
    Object.assign(room, { time: 0, gameTime: 0, public: false, check: true, bagSize: BAG_OPTIONS.includes(bagSize) ? bagSize : 100 });
    room.players = [newPlayer(ME, name), newPlayer(CPU, 'Computer')];
    meta = { level: LEVELS[level] ? level : 'medium', coach: [], hints: 0, hinted: false, thinking: false };
    actions.start(room, me(), {}, ctx(null));
    save();
  }

  return {
    kind: 'solo',
    link: () => '',
    /** Saved training game (to offer «continue»), or null. */
    saved() { const s = load(); return s && { status: s.room.status, lang: s.room.lang, level: s.meta.level }; },
    async create(name, lang, level) {
      gen++;
      clearTimeout(timer);
      newGame(name, lang, level);
      brain.warm(room.lang);
      return { code: SOLO, me: ME };
    },
    async join() { fail('noRoom'); },
    open(code, id, handlers) {
      gen++;
      const s = load();
      h = handlers;
      if (!s) { h.onGone({ code: 'noRoom' }); return; }
      ({ room, meta } = s);
      meta.thinking = false;
      analysis = null;
      brain.warm(room.lang);
      h.onConn(true);
      emit();
      next();
    },
    close() { gen++; clearTimeout(timer); h = null; analysis = null; },
    resume() {},
    preload(lang) { brain.warm(lang); },
    lookup: (lang, words) => brain.has(lang, words),

    async act(name, body = {}) {
      if (!room) fail('noRoom');
      const player = me();
      let res = {};
      if (name === 'settings') {
        if (room.status === 'playing') fail('started');
        if (LANGS.includes(body.lang)) room.lang = body.lang;
        if (LEVELS[body.level]) meta.level = body.level;
        if (BAG_OPTIONS.includes(body.bagSize)) room.bagSize = body.bagSize;
        brain.warm(room.lang);
      } else if (name === 'start') {
        gen++;
        analysis = null;
        newGame(player.name, room.lang, meta.level, room.bagSize);
      } else if (name === 'hint') {
        // The best move, as tiles from your rack: the screen puts them on the board for you to play.
        if (room.status !== 'playing' || room.players[room.turn].id !== ME) fail('notYourTurn');
        const a = await (analyzeMine() || fail('notYourTurn'));
        if (!a.moves.length) return { tiles: [] };
        if (!meta.hinted) { meta.hinted = true; meta.hints++; }
        save();
        emit();
        return { tiles: moveToPlay(a.moves[0], player.rack) };
      } else if (name === 'play' || name === 'swap' || name === 'pass') {
        if (room.status !== 'playing') fail('notPlaying');
        if (room.players[room.turn].id !== ME) fail('notYourTurn');
        const promise = analyzeMine();
        let dict = null;
        if (name === 'play') {
          // A dry run finds the words (and any placement error); then only those are looked up.
          const asked = new Set();
          const copy = structuredClone(room);
          actions.play(copy, copy.players.find((p) => p.id === ME), body, ctx({ has: (w) => (asked.add(w), true) }));
          const known = (await brain.has(room.lang, [...asked])).words;
          dict = { has: (w) => known[w] === true };
        }
        res = actions[name](room, player, body, ctx(dict)) || {};
        const entry = name === 'play'
          ? { kind: 'play', yours: res.score, words: room.last.words, hinted: meta.hinted }
          : { kind: name, yours: 0, words: [], hinted: meta.hinted };
        meta.hinted = false;
        if (promise) coach(promise, entry);
      } else if (name === 'leave') {
        store.del(KEY);
        room = null;
        return {};
      } else fail('notPlaying');
      room.log = room.log.slice(-30);
      save();
      next();
      emit();
      return res;
    },
  };
}

/** The browser's brain: brain.js in a Web Worker, or on the page if module workers aren't supported. */
export function createBrain() {
  const url = new URL('brain.js', import.meta.url);
  let worker = null, inline = null, seq = 0;
  const waiting = new Map();
  const local = () => (inline ||= import('./brain.js'));
  const fallBack = () => {
    worker = null;
    for (const [id, w] of waiting) { waiting.delete(id); local().then((b) => b.handle(w.msg)).then(w.resolve, w.reject); }
  };
  try {
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (!w) return;
      waiting.delete(data.id);
      if (data.error) w.reject(Object.assign(new Error(data.error), { code: data.error })); else w.resolve(data.result);
    };
    worker.onerror = (e) => { e.preventDefault?.(); fallBack(); };
  } catch { worker = null; }
  const ask = (msg) => new Promise((resolve, reject) => {
    if (!worker) { local().then((b) => b.handle(msg)).then(resolve, () => reject(Object.assign(new Error('dictLoading'), { code: 'dictLoading' }))); return; }
    const id = ++seq;
    waiting.set(id, { msg: { ...msg, id }, resolve, reject });
    worker.postMessage({ ...msg, id });
  });
  return {
    warm: (lang) => { ask({ op: 'warm', lang }).catch(() => {}); },
    has: (lang, words) => ask({ op: 'has', lang, words }),
    analyze: (lang, board, rack) => ask({ op: 'analyze', lang, board, rack }),
  };
}
