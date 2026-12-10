// Finds every legal move for a rack: used by the computer player and for the training feedback.
// Anchor-based search (Appel & Jacobson, 1988) over a letter tree built once from the word list.
import { SIZE, CENTER, RACK_SIZE, BINGO, TILESETS, alphabet, premiumAt, tilePoints } from './rules.js';

/**
 * Letter tree of all words, stored in flat arrays (first child / next sibling), about 10 bytes per
 * node: 1 million nodes for the German list. `words` must be iterable in sorted order (the lists are).
 */
export function buildTrie(words, lang) {
  const letters = alphabet(lang);
  const index = new Map(letters.map((l, i) => [l, i + 1]));
  let list = [];
  for (const w of words) if (w.length >= 2 && [...w].every((ch) => index.has(ch))) list.push(w);
  for (let i = 1; i < list.length; i++) if (list[i - 1] > list[i]) { list = [...new Set(list)].sort(); break; }

  const common = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
  let size = 1, prev = '';
  for (const w of list) { size += w.length - common(prev, w); prev = w; }
  const letter = new Uint8Array(size), term = new Uint8Array(size);
  const first = new Int32Array(size), next = new Int32Array(size);
  const path = new Int32Array(17); // node at each depth of the previous word (path[0] = root)
  let n = 1;
  prev = '';
  for (const w of list) {
    const p = common(prev, w);
    for (let i = p; i < w.length; i++) {
      const parent = path[i];
      letter[n] = index.get(w[i]);
      // Sorted input: a new child always comes after the previous word's child at this depth.
      if (i === p && i < prev.length) next[path[i + 1]] = n; else first[parent] = n;
      path[i + 1] = n++;
    }
    term[path[w.length]] = 1;
    prev = w;
  }
  const values = new Int32Array(letters.length + 1);
  letters.forEach((l, i) => { values[i + 1] = TILESETS[lang][l][1]; });
  const child = (node, li) => { for (let c = first[node]; c; c = next[c]) if (letter[c] === li) return c; return 0; };
  const has = (word) => {
    let node = 0;
    for (const ch of word) { const li = index.get(ch); if (!li || !(node = child(node, li))) return false; }
    return term[node] === 1;
  };
  return { lang, letters, index, values, letter, term, first, next, child, has, nodes: size, words: list.length };
}

/**
 * All legal moves for `rack` on `board`, best first: [{ tiles: [{ r, c, l, b }], words: [..], word, score }].
 * Scores follow analyzeMove (bonus squares only under new tiles, +BINGO for all 7 tiles).
 */
export function findMoves(board, rack, trie) {
  const { letters, index, values, letter, term, first, next, child, has } = trie;
  const K = letters.length;
  const counts = new Int8Array(K + 1);
  let blanks = 0;
  for (const t of rack) { if (t.b) blanks++; else if (index.has(t.l)) counts[index.get(t.l)]++; }
  const boardEmpty = board.every((row) => row.every((x) => !x));
  const moves = [];
  const singles = new Set();

  for (const across of [true, false]) {
    // line = row (across) or column (down), i = position along it
    const at = across ? (line, i) => board[line][i] : (line, i) => board[i][line];
    const rc = across ? (line, i) => [line, i] : (line, i) => [i, line];
    for (let line = 0; line < SIZE; line++) {
      // Which letters fit each empty square, given the tiles above and below it (cross words).
      const cross = new Int32Array(SIZE).fill(-1);
      const crossSum = new Int32Array(SIZE);
      const crossWord = Array(SIZE).fill(null);
      const anchor = new Uint8Array(SIZE);
      for (let i = 0; i < SIZE; i++) {
        if (at(line, i)) continue;
        let up = '', down = '', sum = 0;
        for (let k = line - 1; k >= 0 && at(k, i); k--) { up = at(k, i).l + up; sum += tilePoints(at(k, i)); }
        for (let k = line + 1; k < SIZE && at(k, i); k++) { down += at(k, i).l; sum += tilePoints(at(k, i)); }
        if (up || down) {
          let mask = 0;
          for (let li = 1; li <= K; li++) if (has(up + letters[li - 1] + down)) mask |= 1 << li;
          cross[i] = mask;
          crossSum[i] = sum;
          crossWord[i] = [up, down];
        }
        anchor[i] = boardEmpty
          ? Number(line === CENTER && i === CENTER)
          : Number(Boolean(up || down || (i > 0 && at(line, i - 1)) || (i < SIZE - 1 && at(line, i + 1))));
      }

      const placed = []; // [i, li, blank] of the tiles laid so far
      let anchorAt = 0;
      const record = (end, mainSum, mainMult, crossTotal, start) => {
        const tiles = placed.map(([i, li, b]) => { const [r, c] = rc(line, i); return { r, c, l: letters[li - 1], b }; });
        if (tiles.length === 1) {
          const key = `${tiles[0].r},${tiles[0].c},${tiles[0].l},${tiles[0].b}`;
          if (singles.has(key)) return;
          singles.add(key);
        }
        let word = '';
        for (let i = start; i < end; i++) word += at(line, i)?.l ?? letters[placed.find((p) => p[0] === i)[1] - 1];
        const words = [word];
        for (const [i, li] of placed) if (crossWord[i]) words.push(crossWord[i][0] + letters[li - 1] + crossWord[i][1]);
        const score = mainSum * mainMult + crossTotal + (placed.length === RACK_SIZE ? BINGO : 0);
        moves.push({ tiles, words, word, score });
      };
      const extend = (node, i, mainSum, mainMult, crossTotal, start) => {
        if (i < SIZE && at(line, i)) {
          const t = at(line, i);
          const c = child(node, index.get(t.l));
          if (c) extend(c, i + 1, mainSum + tilePoints(t), mainMult, crossTotal, start);
          return;
        }
        if (term[node] && i > anchorAt && placed.length && i - start >= 2) record(i, mainSum, mainMult, crossTotal, start);
        if (i >= SIZE) return;
        const mask = cross[i];
        const [r, c] = rc(line, i);
        const prem = premiumAt(r, c);
        const lm = prem === '2L' ? 2 : prem === '3L' ? 3 : 1;
        const wm = prem === '2W' ? 2 : prem === '3W' ? 3 : 1;
        for (let n = first[node]; n; n = next[n]) {
          const li = letter[n];
          if (!((mask >> li) & 1)) continue;
          for (const blank of [false, true]) {
            if (blank ? !blanks : !counts[li]) continue;
            if (blank) blanks--; else counts[li]--;
            const v = (blank ? 0 : values[li]) * lm;
            placed.push([i, li, blank]);
            extend(n, i + 1, mainSum + v, mainMult * wm, crossTotal + (crossWord[i] ? (crossSum[i] + v) * wm : 0), start);
            placed.pop();
            if (blank) blanks++; else counts[li]++;
          }
        }
      };
      // Left part from the rack on the free squares before the anchor (no cross words there).
      const left = (node, room, part) => {
        const start = anchorAt - part.length;
        let sum = 0, mult = 1;
        part.forEach(([li, blank], k) => {
          const [r, c] = rc(line, start + k);
          const prem = premiumAt(r, c);
          sum += (blank ? 0 : values[li]) * (prem === '2L' ? 2 : prem === '3L' ? 3 : 1);
          mult *= prem === '2W' ? 2 : prem === '3W' ? 3 : 1;
          placed.push([start + k, li, blank]);
        });
        extend(node, anchorAt, sum, mult, 0, start);
        placed.length -= part.length;
        if (!room) return;
        for (let n = first[node]; n; n = next[n]) {
          const li = letter[n];
          for (const blank of [false, true]) {
            if (blank ? !blanks : !counts[li]) continue;
            if (blank) blanks--; else counts[li]--;
            part.push([li, blank]);
            left(n, room - 1, part);
            part.pop();
            if (blank) blanks++; else counts[li]++;
          }
        }
      };

      for (let i = 0; i < SIZE; i++) {
        if (!anchor[i]) continue;
        anchorAt = i;
        if (i > 0 && at(line, i - 1)) { // the word starts with tiles already on the board
          let s = i - 1;
          while (s > 0 && at(line, s - 1)) s--;
          let node = 0, sum = 0;
          for (let k = s; k < i && node >= 0; k++) { node = child(node, index.get(at(line, k).l)) || -1; sum += tilePoints(at(line, k)); }
          if (node > 0) extend(node, i, sum, 1, 0, s);
        } else {
          let room = 0;
          for (let k = i - 1; k >= 0 && !at(line, k) && !anchor[k]; k--) room++;
          left(0, Math.min(room, RACK_SIZE - 1), []);
        }
      }
    }
  }
  return moves.sort((a, b) => b.score - a.score);
}

/** The rack tiles a move uses, as the engine's play action wants them: [{ id, r, c, l }]. */
export function moveToPlay(move, rack) {
  const free = [...rack];
  return move.tiles.map((x) => {
    const i = free.findIndex((t) => (x.b ? t.b : !t.b && t.l === x.l));
    const t = free.splice(i, 1)[0];
    return { id: t.id, r: x.r, c: x.c, l: x.l };
  });
}

/**
 * A compact picture of all moves (they can be 100 000 with two jokers): up to `perScore` moves for
 * every score that occurs, best first, plus all scores for ranking a move. Cheap to send between threads.
 */
export function summarize(moves, perScore = 3) {
  const out = [];
  let last = null, n = 0;
  for (const m of moves) {
    if (m.score !== last) { last = m.score; n = 0; }
    if (n++ < perScore) out.push(m);
  }
  return { count: moves.length, moves: out, scores: Int16Array.from(moves, (m) => m.score) };
}

/** Place of a score among all moves (1 = nothing scored more). `scores` is sorted high to low. */
export function rankOf(scores, score) {
  let lo = 0, hi = scores.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (scores[mid] > score) lo = mid + 1; else hi = mid; }
  return lo + 1;
}

/** How strong the computer plays: it aims at this share of the best score each turn. */
export const LEVELS = { easy: [0.25, 0.5], medium: [0.55, 0.85], hard: [1, 1] };

/** The computer's move for a level, from summarize().moves (best first), or null if there is none. */
export function pickMove(moves, level, rand = Math.random) {
  if (!moves.length) return null;
  const [lo, hi] = LEVELS[level] || LEVELS.medium;
  const best = moves[0].score;
  const target = best * (lo + rand() * (hi - lo));
  let near = Infinity;
  for (const m of moves) near = Math.min(near, Math.abs(m.score - target));
  const pool = moves.filter((m) => Math.abs(m.score - target) <= near + (lo < 1 ? 1 : 0));
  return pool[Math.floor(rand() * pool.length)];
}
