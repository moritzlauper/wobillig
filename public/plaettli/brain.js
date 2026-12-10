// The computer's word knowledge: loads a word list, builds the letter tree once and answers questions.
// Runs as a Web Worker (so the page never freezes), or in the page itself where workers can't load modules.
import { buildTrie, findMoves, summarize } from './solver.js';

const tries = {};
async function words(lang) {
  const res = await fetch(new URL(`dict/${lang}.txt.gz`, import.meta.url));
  if (!res.ok) throw new Error('dict');
  const buf = new Uint8Array(await res.arrayBuffer());
  const gz = buf[0] === 0x1f && buf[1] === 0x8b; // some hosts already unzip it
  const text = gz
    ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode(buf);
  return text.split('\n');
}
function trie(lang) {
  tries[lang] ||= words(lang).then((list) => buildTrie(list, lang));
  tries[lang].catch(() => { tries[lang] = null; });
  return tries[lang];
}

/** { op: 'warm' | 'has' | 'analyze', lang, words?, board?, rack? } -> result */
export async function handle({ op, lang, words: list, board, rack }) {
  const t = await trie(lang);
  if (op === 'has') return { words: Object.fromEntries(list.map((w) => [w, t.has(w)])), size: t.words };
  if (op === 'analyze') return summarize(findMoves(board, rack, t));
  return { size: t.words };
}

if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  globalThis.onmessage = async ({ data }) => {
    try {
      const result = await handle(data);
      globalThis.postMessage({ id: data.id, result }, result.scores ? [result.scores.buffer] : []);
    } catch {
      globalThis.postMessage({ id: data.id, error: 'dictLoading' });
    }
  };
}
