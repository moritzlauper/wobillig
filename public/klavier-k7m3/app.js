// Start page, set-up, progress page, settings, and the round that strings the exercises together.
import { CIRCLE, MAJOR_NAMES, MINOR_NAMES, TYPES, noteName } from './theory.js';
import { CHORD_STAGES, UNLOCKS, LICKS, PATTERNS } from './content.js';
import * as P from './progress.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { Session, NAMES, STOP } from './play.js';
import { el, music, thousands, seconds, toast, Keyboard } from './ui.js';

const STORE = 'klavier.v1', app = document.getElementById('app');
const store = { get() { try { return localStorage.getItem(STORE); } catch { return null; } }, set(v) { try { localStorage.setItem(STORE, v); } catch { /* private mode */ } } };
let state = P.load(store.get()), session = null, leave = null;
const save = () => store.set(JSON.stringify(state));
const audio = new Audio(), input = new Input(audio);
const apply = () => { audio.sound = state.settings.sound; audio.playUser = state.settings.playUser; audio.setLevel(state.settings.level); };
apply();
navigator.storage?.persist?.().catch(() => {});

function view(name, ...nodes) {
  leave?.(); leave = null;
  document.body.className = name; app.replaceChildren(...nodes.flat().filter(Boolean)); scrollTo(0, 0);
}
const back = (text = 'Zurück') => el('button', { class: 'quiet', onclick: home }, text);


// ── start page: five white keys that fill up, three black ones for the rest ─
function home() {
  const next = P.nextUnlock(state), last = UNLOCKS.filter(u => u.at <= state.tones).at(-1), day = P.keyOfDay(state), weakest = P.keyTimes(state).filter(t => t !== null).length >= 6;
  const minutes = state.settings.minutes, title = P.unlocked(state, 'title').at(-1);
  save();
  view('home',
    el('header', { class: 'top' },
      el('div', { class: 'score' },
        el('p', { class: 'count' }, el('b', {}, thousands(state.tones)), el('span', {}, state.tones === 1 ? 'Ton' : 'Töne')),
        next && el('div', { class: 'bar', role: 'img', 'aria-label': `Noch ${thousands(next.at - state.tones)} Töne bis ${next.name}` }, el('i', { style: `width:${((state.tones - last.at) / (next.at - last.at)) * 100}%` })),
        el('p', { class: 'small' }, next ? `Noch ${thousands(next.at - state.tones)} bis ${next.name.startsWith('Titel') ? 'zum ' : ''}${next.name}` : 'Alles freigeschaltet', title ? `. Du bist ${title.name.replace('Titel ', '')}` : '')),
      el('div', { class: 'start' },
        el('button', { class: 'go big', onclick: () => round() }, 'Runde spielen'),
        el('div', { class: 'choice', role: 'group', 'aria-label': 'Dauer der Runde' }, [5, 12, 20].map(m => el('button', { 'aria-pressed': String(m === minutes), onclick: () => { state.settings.minutes = m; home(); } }, `${m} min`))),
        el('p', { class: 'small' }, music(`Tonart des Tages: ${MAJOR_NAMES[day]}. ${weakest ? 'Sie braucht Übung und zählt doppelt.' : 'Sie zählt doppelt.'}`)))),
    el('section', { class: 'piano', 'aria-label': 'Einzeln üben' },
      P.MODULES.map((m, i) => {
        const l = P.ladder(state, m), fill = ((l.level + l.share) / l.of) * 100;
        return el('button', { class: `white ${m}`, onclick: () => practise(m) },
          el('span', { class: 'air' }, el('span', { class: 'fill', style: `height:${fill}%` })),
          el('span', { class: 'label' }, el('small', {}, `Stufe ${Math.min(l.level + 1, l.of)}/${l.of}`), el('em', {}, music(l.title)), el('b', {}, NAMES[m]), el('span', { class: 'bar' }, el('i', { style: `width:${l.share * 100}%` }))));
      }),
      [['Stand', stats, 1], ['Eingang', setup, 2], ['Klang', settings, 4]].map(([text, go, at]) => el('button', { class: 'black', style: `left:${at * 20}%`, onclick: go }, el('span', {}, text)))));
}

// ── playing ─────────────────────────────────────────────────────────────────
async function ready() {
  await audio.start();
  const want = state.settings.input;
  if (!want) { setup(); return false; }
  if (want === 'audio' && !input.stream) {
    try { await input.connectAudio({ deviceId: state.settings.device, channel: state.settings.channel }); }
    catch { toast('Der Audio-Eingang ist nicht erreichbar.'); setup(); return false; }
  }
  if (want === 'midi') {
    try { if (!(await input.connectMidi()).length) toast('Kein MIDI-Gerät gefunden. Die Tasten auf dem Bildschirm gehen auch.'); } catch { toast('MIDI ist nicht freigegeben.'); }
  }
  return true;
}
function playView(blocks) {
  const stage = el('div', { class: 'stage' }), keyboard = new Keyboard(input), title = el('b', {}), total = el('b', {}), combo = el('span', { class: 'combo' });
  const path = el('div', { class: 'path', 'aria-hidden': 'true' }, blocks.map(m => el('i', { class: m })));
  const hud = { score(tones, c, won) {
    total.textContent = thousands(tones); combo.textContent = c > 1 ? `×${c.toFixed(c % 1 ? 2 : 0).replace(/0$/, '')}` : '';
    if (won) { total.classList.remove('up'); void total.offsetWidth; total.classList.add('up'); }
  } };
  const skip = el('button', { class: 'quiet', onclick: () => session?.skip() }, blocks.length > 1 ? 'Weiter' : 'Andere Aufgabe');
  view('play', el('header', { class: 'bartop' }, el('button', { class: 'quiet', onclick: () => session?.stop() }, 'Beenden'), title, path, el('span', { class: 'tones' }, combo, total), skip), stage, keyboard.node);
  hud.score(state.tones, 1, 0);
  let lock = null;
  navigator.wakeLock?.request('screen').then(l => (lock = l)).catch(() => {});
  const hide = () => { if (document.hidden) session?.stop(); };
  document.addEventListener('visibilitychange', hide);
  leave = () => { session?.stop(); session = null; keyboard.destroy(); lock?.release?.(); document.removeEventListener('visibilitychange', hide); };
  return { stage, keyboard, hud, show(i) { document.body.className = `play ${blocks[i]}`; title.textContent = NAMES[blocks[i]]; [...path.children].forEach((d, k) => d.classList.toggle('done', k < i)); path.children[i].classList.add('now'); } };
}
async function play(blocks, times) {
  if (!(await ready())) return;
  const before = structuredClone(state), v = playView(blocks), started = performance.now();
  const mine = session = new Session({ state, save, audio, input, keyboard: v.keyboard, stage: v.stage, hud: v.hud, day: P.keyOfDay(state) });
  try { for (let i = 0; i < blocks.length; i++) { v.show(i); do await mine.run(blocks[i], times || Infinity); while (!times && !mine.ended); } }
  catch (reason) { if (reason !== STOP) { console.error(reason); toast('Da ging etwas schief. Dein Stand ist gespeichert.'); } }
  const complete = !mine.ended; mine.stop(); session = null;
  if (complete) state.rounds++;
  save();
  if (mine.earned && performance.now() - started > 20000) summary(before, mine.earned, complete); else home();
}
const round = () => play(P.composeRound(state, state.settings.minutes), 80);
const practise = module => play([module], 0);

function summary(before, earned, complete) {
  const lines = [];
  for (const m of P.MODULES) {
    const a = P.ladder(before, m), b = P.ladder(state, m);
    if (b.level > a.level) lines.push([m, `Stufe ${b.level + 1}: ${b.title}`]);
    else if (b.share - a.share > 0.005) lines.push([m, `${b.title}: ${Math.round(a.share * 100)}% auf ${Math.round(b.share * 100)}%`]);
  }
  const faster = Object.entries(state.chords).map(([id, r]) => [id, before.chords[id]?.ms - r.ms]).filter(([, d]) => d > 400).sort((a, b) => b[1] - a[1])[0];
  if (faster) { const [stage, a, b] = faster[0].split('|'); if (stage !== 'stufen') lines.push(['chords', `${(TYPES[b].minor ? MINOR_NAMES : MAJOR_NAMES)[a]}${b === 'slash' ? ' Slash' : TYPES[b].sym} ist ${seconds(faster[1])} s schneller geworden`]); }
  const next = P.nextUnlock(state), again = el('button', { class: 'go', onclick: () => round() }, 'Noch eine Runde');
  view('summary', el('p', { class: 'count' }, el('b', {}, `+${thousands(earned)}`), el('span', {}, 'Töne')), el('h1', {}, complete ? 'Runde fertig' : 'Bis hierhin gespeichert'),
    el('ul', { class: 'gains' }, lines.length ? lines.map(([m, t]) => el('li', { class: m }, el('b', {}, NAMES[m]), el('span', {}, music(t)))) : el('li', {}, 'Diese Runde zählt als Festigung. Neue Stufen kamen keine dazu.')),
    next && el('p', { class: 'small' }, `Noch ${thousands(next.at - state.tones)} bis ${next.name}`), el('div', { class: 'row' }, again, back('Zur Übersicht')));
}

// ── input ───────────────────────────────────────────────────────────────────
async function setup() {
  const heard = el('p', { class: 'heard' }, 'Spiel einen Ton'), meters = el('div', { class: 'meters' }), panel = el('div', { class: 'panel' });
  const choose = kind => { state.settings.input = kind; save(); [...cards.children].forEach(c => c.setAttribute('aria-pressed', String(c.dataset.kind === kind))); };
  const card = (kind, name, text, go) => el('button', { class: 'card', 'data-kind': kind, 'aria-pressed': String(state.settings.input === kind), onclick: go }, el('b', {}, name), el('span', {}, text));
  const audioPanel = async () => {
    panel.replaceChildren(el('p', {}, 'Der Browser fragt jetzt nach dem Mikrofon. Das ist auch die richtige Freigabe für ein Interface.'));
    try { await input.connectAudio({ deviceId: state.settings.device, channel: state.settings.channel }); }
    catch (e) {
      if (state.settings.device) { state.settings.device = null; return audioPanel(); }
      panel.replaceChildren(el('p', {}, e.name === 'NotAllowedError' ? 'Die Freigabe fehlt. Erlaube das Mikrofon in den Einstellungen der Seite und versuch es nochmals.' : 'Es wurde kein Audio-Eingang gefunden.')); return;
    }
    choose('audio');
    const devices = await Input.audioDevices(), current = input.stream.getAudioTracks()[0]?.getSettings?.().deviceId;
    const device = el('select', { onchange: e => { state.settings.device = e.target.value; state.settings.channel = 'auto'; save(); audioPanel(); } }, devices.map((d, i) => el('option', { value: d.deviceId, selected: d.deviceId === current }, d.label || `Eingang ${i + 1}`)));
    const channel = el('select', { onchange: e => { state.settings.channel = e.target.value; input.setChannel(e.target.value); save(); } });
    let known = 0;
    const channels = n => { known = n; channel.replaceChildren(el('option', { value: 'auto' }, 'Automatisch (der lauteste)'), ...Array.from({ length: n }, (_, i) => el('option', { value: i, selected: String(state.settings.channel) === String(i) }, `Kanal ${i + 1}`))); meters.replaceChildren(...Array.from({ length: n }, () => el('i', {}, el('b')))); };
    input.onLevel = levels => { if (levels.length !== known) channels(levels.length); levels.forEach((v, i) => { const b = meters.children[i]?.firstChild; if (b) { const db = Math.max(0, 1 + Math.log10(v + 1e-6) / 2.6); b.style.width = `${Math.min(1, db) * 100}%`; b.className = v > 0.98 ? 'hot' : ''; } }); };
    panel.replaceChildren(el('label', {}, 'Gerät', device), el('label', {}, 'Kanal', channel), meters, heard,
      el('p', { class: 'small' }, 'Du hörst dein Klavier direkt über das Interface, die App spielt es nicht nochmals ab. Mit Kopfhörern hört die App nur dich und nicht ihre eigene Begleitung.'));
  };
  const midiPanel = async () => {
    try {
      const ports = await input.connectMidi(), text = p => (p.length ? `Verbunden: ${p.map(x => x.name).join(', ')}` : 'Noch kein Gerät gefunden. Steck das Kabel ein, es erscheint von selbst.');
      choose('midi'); const line = el('p', {}, text(ports)); input.onPorts = p => { line.textContent = text(p); };
      panel.replaceChildren(line, heard);
    } catch { panel.replaceChildren(el('p', {}, 'MIDI ist nicht freigegeben.')); }
  };
  const touchPanel = () => { input.disconnectAudio(); choose('touch'); input.src = 'touch'; panel.replaceChildren(el('p', {}, 'Tippe auf die Tasten auf dem Bildschirm oder nimm die Computertastatur: A S D F G H J K sind die weissen Tasten, darüber liegen die schwarzen. Mit den Pfeiltasten wechselst du die Oktave.'), heard, keys.node); };
  const cards = el('div', { class: 'cards' },
    card('audio', 'Audio-Eingang', 'Interface oder Mikrofon. Für jedes Klavier und jedes E-Piano.', () => audio.start().then(audioPanel)),
    card('midi', 'MIDI', Input.midiPossible ? 'USB-Kabel vom E-Piano. Am genauesten.' : 'Dieser Browser kann kein MIDI. Chrome oder Edge können es.', () => Input.midiPossible && audio.start().then(midiPanel)),
    card('touch', 'Bildschirm', 'Zum Ausprobieren, oder wenn kein Klavier da ist.', () => audio.start().then(touchPanel)));
  const keys = new Keyboard(input), off = input.on(e => { audio.user(e); if (e.on) heard.replaceChildren(music(noteName(e.midi)), el('small', {}, { audio: 'über den Audio-Eingang', midi: 'über MIDI', touch: 'über die Tasten' }[e.src])); });
  view('page', el('h1', {}, 'Wie hört dich die App?'), cards, panel, el('div', { class: 'row' }, el('button', { class: 'go', onclick: () => { if (!state.settings.input) choose('touch'); home(); } }, 'Fertig')));
  leave = () => { off(); input.onLevel = input.onPorts = null; keys.destroy(); };
  if (state.settings.input === 'touch') touchPanel();
  if (state.settings.input === 'audio' && audio.ctx) audioPanel();
  if (state.settings.input === 'midi' && audio.ctx) midiPanel();
}

// ── progress page ───────────────────────────────────────────────────────────
function stats() {
  const days = Object.values(state.days), sec = days.reduce((s, d) => s + (d.sec || 0), 0), practised = days.filter(d => d.sec > 30).length;
  const tile = (value, label) => el('div', { class: 'tile' }, el('b', {}, value), el('span', {}, label));
  const tip = el('div', { class: 'tooltip', hidden: true });
  const hover = (node, text) => { node.addEventListener('pointerenter', e => { tip.replaceChildren(music(text)); tip.hidden = false; const r = e.currentTarget.getBoundingClientRect(); tip.style.left = `${Math.max(90, Math.min(innerWidth - 90, r.left + r.width / 2))}px`; tip.style.top = `${r.top - 8}px`; }); node.addEventListener('pointerleave', () => { tip.hidden = true; }); return node; };
  const head = () => el('tr', {}, el('th', {}, ''), CIRCLE.map(k => el('th', { scope: 'col' }, music(MAJOR_NAMES[k]))));

  // time per chord type and key; the goal differs by stage, so the shade is relative to it
  const rows = {};
  for (const [id, r] of Object.entries(state.chords)) {
    const [stage, a, b] = id.split('|');
    if (stage === 'stufen') continue;
    const goal = CHORD_STAGES.find(s => s.id === stage)?.goal || 3000, cell = (rows[b] ||= {})[a];
    if (!cell || r.at > cell.at) rows[b][a] = { ...r, goal };
  }
  const shade = r => { const x = r.ms / r.goal; return x <= 0.7 ? 4 : x <= 1 ? 3 : x <= 1.8 ? 2 : 1; };
  const order = [...new Set(CHORD_STAGES.flatMap(c => c.types || []))];
  const chords = order.filter(t => rows[t]).map(t => el('tr', {}, el('th', { scope: 'row' }, music(TYPES[t].name)), CIRCLE.map(k => {
    const r = rows[t][k];
    return r ? hover(el('td', { class: `s${shade(r)}` }, seconds(r.ms)), `${MAJOR_NAMES[k]} ${TYPES[t].name}: ${seconds(r.ms)} s, Ziel ${seconds(r.goal)} s, ${Math.round(r.ok * 100)}% auf Anhieb`) : el('td', { class: 's0' }, '');
  })));
  const licks = LICKS.filter(l => state.licks[l.id]).map(l => el('tr', {}, el('th', { scope: 'row' }, l.name), CIRCLE.map(k => {
    const v = state.licks[l.id][k] || 0;
    return hover(el('td', { class: v === 2 ? 's4' : v === 1 ? 's2' : 's0' }, v === 2 ? '●' : v === 1 ? '○' : ''), `${l.name} in ${MAJOR_NAMES[k]}: ${v === 2 ? 'nach Gehör' : v === 1 ? 'mit Noten' : 'noch offen'}`);
  })));
  const patterns = Object.entries(PATTERNS).filter(([id, p]) => !p.both && (P.bestTempo(state, id, 'l') || P.bestTempo(state, id, 'r')));
  const tempo = patterns.map(([id, p]) => el('div', { class: 'pair' }, el('span', {}, p.name), el('div', {}, ['l', 'r'].map(h => { const v = P.bestTempo(state, id, h); return hover(el('p', {}, el('i', { class: h, style: `width:${v / 1.2}%` }), el('b', {}, v || '')), `${p.name}, ${h === 'l' ? 'links' : 'rechts'}: Tempo ${v || 'offen'}`); }))));

  const curve = Object.entries(state.days).filter(([, d]) => P.dayValue(d, 'ms')).sort().slice(-40).map(([k, d]) => [k, P.dayValue(d, 'ms')]);
  const trend = () => {
    const NS = 'http://www.w3.org/2000/svg', W = Math.min(640, innerWidth - 36), H = 180, top = Math.ceil(Math.max(...curve.map(c => c[1])) / 1000) * 1000, x = i => 34 + (i / Math.max(1, curve.length - 1)) * (W - 90), y = v => 14 + (1 - v / top) * (H - 40);
    const svg = document.createElementNS(NS, 'svg'), add = (tag, at, text) => { const n = document.createElementNS(NS, tag); for (const k in at) n.setAttribute(k, at[k]); if (text) n.textContent = text; svg.append(n); return n; };
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'trend'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Zeit pro Akkord nach Tagen');
    for (const v of [0, top / 2, top]) { add('line', { x1: 34, x2: W - 50, y1: y(v), y2: y(v), class: 'grid' }); add('text', { x: 28, y: y(v) + 4, class: 'axis end' }, seconds(v)); }
    add('path', { d: curve.map((c, i) => `${i ? 'L' : 'M'}${x(i)} ${y(c[1])}`).join(''), class: 'line' });
    curve.forEach((c, i) => { add('circle', { cx: x(i), cy: y(c[1]), r: 4, class: 'dot' }); const [yy, mm, dd] = c[0].split('-'); hover(add('circle', { cx: x(i), cy: y(c[1]), r: 14, class: 'hit' }), `${+dd}.${+mm}.${yy}: ${seconds(c[1])} s`); if (!i || i === curve.length - 1) add('text', { x: x(i), y: H - 6, class: `axis ${i ? 'mid' : ''}` }, `${+dd}.${+mm}.`); });
    add('text', { x: x(curve.length - 1) + 10, y: y(curve.at(-1)[1]) + 5, class: 'value' }, `${seconds(curve.at(-1)[1])} s`);
    return svg;
  };
  const section = (title, sub, body) => el('section', {}, el('h2', {}, title), el('p', { class: 'small' }, sub), body);
  const any = chords.length || licks.length || patterns.length;
  view('page stats', el('h1', {}, 'Stand'), el('div', { class: 'tiles' }, tile(thousands(state.tones), 'Töne'), tile(sec < 3600 ? `${Math.round(sec / 60)} min` : `${(sec / 3600).toFixed(1)} h`, 'geübt'), tile(practised, practised === 1 ? 'Tag' : 'Tage'), tile(state.rounds, state.rounds === 1 ? 'ganze Runde' : 'ganze Runden')),
    chords.length > 0 && section('Akkorde', 'Sekunden vom Namen bis zum Griff. Heller ist schneller.', el('div', { class: 'scroll' }, el('table', { class: 'map' }, el('thead', {}, head()), el('tbody', {}, chords)))),
    curve.length > 1 && section('Zeit pro Akkord', 'Durchschnitt pro Tag, in Sekunden.', trend()),
    licks.length > 0 && section('Licks', '● nach Gehör, ○ mit Noten. Eine volle Zeile heisst: Du kannst das Lick in jeder Tonart.', el('div', { class: 'scroll' }, el('table', { class: 'map' }, el('thead', {}, head()), el('tbody', {}, licks)))),
    patterns.length > 0 && section('Tempo der Hände', 'Schnellstes sauberes Tempo pro Muster.', el('div', { class: 'tempo' }, el('p', { class: 'legend' }, el('i', { class: 'l' }), 'links', el('i', { class: 'r' }), 'rechts'), tempo)),
    !any && el('p', { class: 'small' }, 'Nach der ersten Runde siehst du hier, welche Akkorde schnell sitzen, welche Licks du in welchen Tonarten kannst und wie sich die beiden Hände unterscheiden.'),
    tip, el('div', { class: 'row' }, back()));
}

// ── sounds and settings ─────────────────────────────────────────────────────
function settings() {
  const s = state.settings, set = (k, v) => { s[k] = v; apply(); save(); };
  const pick = (kind, key, extra = []) => el('div', { class: 'choice wrap', role: 'group' }, [...extra, ...UNLOCKS.filter(u => u.kind === kind)].map(u => {
    const open = u.at <= state.tones, name = u.name.replace(/^(Klang|Groove) /, '').replace(/[«»]/g, '');
    return el('button', { 'aria-pressed': String(s[key] === u.id), disabled: !open, onclick: async () => { set(key, u.id); settings(); if (kind === 'sound') { await audio.start(); [57, 60, 64, 67, 71].forEach((m, i) => audio.tone(u.id, m, audio.now + 0.03 + i * 0.03, 0.7, 1.2)); } } }, name, !open && el('small', {}, `ab ${thousands(u.at)}`));
  }));
  const toggle = (key, options) => el('div', { class: 'choice wrap', role: 'group' }, options.map(([v, t]) => el('button', { 'aria-pressed': String(s[key] === v), onclick: () => { set(key, v); settings(); } }, t)));
  const line = (title, text, body) => el('section', { class: 'line' }, el('div', {}, el('h2', {}, title), text && el('p', { class: 'small' }, text)), body);
  const file = el('input', { type: 'file', accept: 'application/json', hidden: true, onchange: async e => {
    const text = await e.target.files[0]?.text(); let raw = null;
    try { raw = JSON.parse(text); } catch { /* handled below */ }
    if (raw?.v !== 1) { toast('Diese Datei ist keine Sicherung aus dieser App.'); return; }
    if (state.tones > 0 && !confirm(`Den jetzigen Stand (${thousands(state.tones)} Töne) durch die Sicherung (${thousands(raw.tones || 0)} Töne) ersetzen?`)) return;
    state = P.load(text); apply(); save(); toast('Stand geladen'); home();
  } });
  view('page', el('h1', {}, 'Klang und Einstellungen'),
    line('Klang', 'Für die Licks der App und für dich, wenn du über MIDI oder den Bildschirm spielst.', pick('sound', 'sound')),
    line('Groove', 'Schlagzeug unter den Übungen.', pick('groove', 'groove', [{ id: 'auto', at: 0, name: 'Passend zum Stück' }])),
    line('Lautstärke', null, el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s.level, 'aria-label': 'Lautstärke', oninput: e => set('level', +e.target.value) })),
    line('Meine Töne', 'Bei MIDI: Aus, wenn dein Instrument selbst klingt.', toggle('playUser', [[true, 'Von der App'], [false, 'Aus']])),
    line('Hilfe auf den Tasten', 'Verblasst von selbst, sobald etwas sitzt.', toggle('help', [['auto', 'Verblasst'], ['an', 'Immer'], ['aus', 'Nie']])),
    line('Sicherung', 'Dein Stand liegt nur in diesem Browser.', el('div', { class: 'choice wrap' },
      el('button', { onclick: () => { const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' })), download: `klavier-${P.dayKey()}.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } }, 'Speichern'), el('button', { onclick: () => file.click() }, 'Laden'), file)),
    el('div', { class: 'row' }, back()));
}

addEventListener('keydown', e => { if (e.key === 'Escape') { if (session) session.stop(); else if (!document.body.classList.contains('home')) home(); } });
addEventListener('pagehide', save);
home();
// For the browser tests.
Object.assign(window, { klavier: { get state() { return state; }, get session() { return session; }, input, audio, P } });
