// The five exercises. Each one runs until its block time is over and always finishes the set it is in.
import { mod, TYPES, chordName, rootName, nameFrom, noteName, spell, chordPcs, guideTones, nearestVoicing, movement, MAJOR_NAMES } from './theory.js';
import { PATTERNS, GROOVES, LOOPS } from './content.js';
import { chordTask, loopTask, matchSequence, jitterLimit, echoScore, soloScore, median } from './judge.js';
import * as P from './progress.js';
import { Clock } from './audio.js';
import { el, music, contour, seconds, toast } from './ui.js';

export const NAMES = { finger: 'Finger', chords: 'Akkorde', loop: 'Loop', echo: 'Echo', solo: 'Solo' };
const HANDS = { l: 'linke Hand', r: 'rechte Hand', b: 'beide Hände' };
export const STOP = Symbol('stop'), SKIP = Symbol('skip');
const COUNT = 16; // sixteenths of count-in

export class Session {
  constructor({ state, save, audio, input, keyboard, stage, hud, day }) {
    Object.assign(this, { state, save, audio, input, keyboard, stage, hud, day });
    this.clock = new Clock(audio); this.waiting = new Set(); this.combo = 1; this.earned = 0; this.ended = false; this.asks = null; this.cleanups = new Set();
    this.off = input.on(e => audio.user(e));
  }

  // ── flow control: every wait can be cut short by leaving or skipping ──────
  wait(setup) {
    if (this.ended) return Promise.reject(STOP);
    return new Promise((resolve, reject) => {
      let undo = () => {};
      const entry = { reject: r => { done(); reject(r); } };
      const done = () => { this.waiting.delete(entry); undo(); };
      this.waiting.add(entry);
      undo = setup(v => { done(); resolve(v); }) || undo;
    });
  }
  sleep(ms) { return this.wait(ok => { const t = setTimeout(ok, Math.max(0, ms)); return () => clearTimeout(t); }); }
  until(perf) { return this.sleep(perf - performance.now()); }
  // Any note, the space bar or the button: so the hands can stay on the piano.
  ready(button) {
    return this.wait(ok => {
      const from = performance.now() + 250, key = e => { if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); ok(); } };
      const off = this.input.on(e => { if (e.on && e.t > from) ok(); });
      const click = () => ok(); button?.addEventListener('click', click); addEventListener('keydown', key);
      return () => { off(); button?.removeEventListener('click', click); removeEventListener('keydown', key); };
    });
  }
  break(reason) { for (const w of [...this.waiting]) w.reject(reason); }
  skip() { this.break(SKIP); }
  stop() { this.ended = true; this.quiet(); this.break(STOP); this.off(); }
  quiet() { this.asks = null; this.clock.stop(); this.input.unwatch(); for (const c of this.cleanups) c(); this.cleanups.clear(); this.audio.hush(); }
  listen(fn) { const off = this.input.on(fn), done = () => { off(); this.cleanups.delete(done); }; this.cleanups.add(done); return done; }

  // ── score ─────────────────────────────────────────────────────────────────
  earn(points, key = null) {
    const n = Math.round(points * this.combo * (key === this.day ? 2 : 1));
    if (n <= 0) return 0;
    this.earned += n;
    for (const u of P.addTones(this.state, n)) toast(`Freigeschaltet: ${u.name}`, 'unlock');
    this.hud.score(this.state.tones, this.combo, n);
    return n;
  }
  good() { this.combo = Math.min(5, this.combo + 0.25); }
  bad() { this.combo = Math.max(1, Math.round(this.combo * 2) / 4); this.hud.score(this.state.tones, this.combo, 0); }

  // How far this input trails behind the clock (audio path plus habit), learned from the sets themselves.
  get lag() { return this.state.lag[this.input.src] ?? (this.input.src === 'audio' ? 40 : 0); }
  learnLag(rest) {
    const src = this.input.src, known = this.state.lag[src] !== undefined;
    this.state.lag[src] = Math.max(-90, Math.min(400, Math.round(this.lag + rest * (known ? 0.35 : 1))));
  }

  async run(module, seconds = Infinity) {
    const started = performance.now(), end = started + seconds * 1000;
    this.over = () => performance.now() > end; this.keyboard.latch = false;
    try { while (!this.over()) await this[module](); }
    catch (reason) { if (reason !== SKIP) throw reason; }
    finally {
      this.quiet(); this.keyboard.mark(); this.keyboard.release(); this.keyboard.latch = false;
      P.today(this.state).sec += Math.round((performance.now() - started) / 1000); this.save();
    }
  }
  show(...nodes) { this.stage.replaceChildren(...nodes.flat().filter(Boolean)); }
  // Card before a set. Waits for the player only when something new comes up.
  async intro({ title, sub, tip, extra }) {
    const button = el('button', { class: 'go' }, 'Los');
    const start = this.input.src === 'midi' || this.input.src === 'audio' ? 'Spiel einen Ton, dann geht es los.' : 'Drück eine Taste oder «Los».';
    this.show(el('h2', { class: 'prompt small' }, music(title)), el('p', { class: 'sub' }, music(sub)), extra, tip && el('p', { class: 'tip' }, music(tip)),
      el('div', { class: 'row' }, button, el('span', { class: 'hint' }, start)));
    await this.ready(button);
  }
  // Verdict after a set, with a short rest before the next one.
  async verdict(title, lines, ms, ok) {
    const bar = el('i');
    bar.style.animationDuration = `${ms}ms`;
    this.show(el('h2', { class: `prompt small ${ok ? 'won' : ''}` }, music(title)), ...lines.filter(Boolean).map(l => el('p', { class: 'sub' }, music(l))), el('div', { class: 'rest' }, bar));
    this.save();
    await this.sleep(ms);
  }

  // ── backing ───────────────────────────────────────────────────────────────
  groove(name) {
    const pick = this.state.settings.groove;
    return GROOVES[pick !== 'auto' && P.unlocked(this.state, 'groove').some(u => u.id === pick) ? pick : name] || GROOVES.gerade;
  }
  drums(g, i, t) {
    const s = mod(i, 16), late = g.late || 0;
    if (g.k?.includes(s)) this.audio.drum('k', t, 0.9);
    if (g.s?.includes(s)) this.audio.drum('s', t + late, 0.7);
    if (g.r?.includes(s)) this.audio.drum('r', t + late, 0.8);
    if (g.h?.includes(s)) this.audio.drum('h', t, s % 4 ? 0.6 : 1);
  }
  countIn(i, t) { if (i % 4 === 0) this.audio.drum(i ? 'click' : 'clack', t, 1); }

  // ── Finger ────────────────────────────────────────────────────────────────
  async finger() {
    const { state, input, audio, clock } = this;
    const task = P.nextFinger(state, { dayKeyPc: this.day, avoid: this.lastPattern && Math.random() < 0.5 ? this.lastPattern : null });
    const { step, hand, key } = task, pat = PATTERNS[step.p], minor = !!pat.minor;
    this.lastPattern = step.p;
    const baseL = key > 7 ? 36 + key : 48 + key, baseR = 60 + key - (key > 7 ? 12 : 0), len = pat.steps.length;
    const notes = pat.both
      ? ['l', 'r'].flatMap(h => Object.entries(pat.both[h]).map(([at, s]) => ({ midi: (h === 'l' ? baseL : baseR) + s, at: +at, len: 2, hand: h }))).sort((a, b) => a.at - b.at)
      : pat.steps.map((s, at) => ({ midi: (hand === 'l' ? baseL : baseR) + s, at, len: 1, hand }));
    const midis = notes.map(n => n.midi), tonic = noteName(key, minor), named = m => nameFrom(tonic, m), name = `${tonic}-${minor ? 'Moll' : 'Dur'}`;
    let bpm = task.bpm;
    this.keyboard.range(Math.min(...midis), Math.max(...midis));
    const marks = () => this.keyboard.mark(notes.map(n => [n.midi, `on ${n.hand}`, named(n.midi)]));
    marks();
    const seen = state.finger[step.p]?.[hand] && Object.keys(state.finger[step.p][hand]).length;
    await this.intro({ title: `${pat.name} in ${name}`, sub: `${HANDS[hand]}, Tempo ${bpm}. Ziel ist ${step.bpm}.`, tip: seen ? null : pat.tip, extra: contour(notes, len, named).node });
    for (let set = 0; set < 4; set++) {
      const rounds = 32 / len, view = contour(notes, len, named), played = [], expected = [];
      marks();
      this.show(el('h2', { class: 'prompt small' }, music(name)), el('p', { class: 'sub' }, `${pat.name}, ${HANDS[hand]}, Tempo ${bpm}`), view.node);
      const g = { ...this.groove('gerade'), swing: 0.5 };
      const off = this.listen(e => { if (e.on) played.push({ midi: e.midi, t: e.t, vel: e.vel }); });
      clock.start(bpm, (i, t) => {
        if (i < COUNT) this.countIn(i, t);
        else if (i < COUNT + 32) this.drums(g, i, t);
        else if (i === COUNT + 32) { this.audio.drum('k', t); this.audio.drum('h', t); }
      });
      for (let r = 0; r < rounds; r++) for (const n of notes) expected.push({ midi: n.midi, t: clock.perf(COUNT + r * len + n.at) });
      this.asks = { expected };
      for (let i = COUNT; i < COUNT + 32; i++) { await this.until(clock.perf(i)); view.light((i - COUNT) % len); }
      await this.until(clock.perf(COUNT + 32) + Math.max(180, this.lag + 160));
      off(); clock.stop();
      const stepMs = 15000 / bpm, lag = this.lag, approx = input.approx;
      const from = expected[0].t - stepMs * 0.8;
      const m = matchSequence(expected, played.map(n => ({ ...n, t: n.t - lag })).filter(n => n.t > from), stepMs * 0.8, approx);
      if (m.hit > expected.length * 0.6) this.learnLag(m.offset);
      const spacing = pat.both ? stepMs * 2 : stepMs, limit = jitterLimit(spacing, approx), even = m.jitter <= limit;
      const result = P.fingerResult(state, { step, hand, key, bpm }, { acc: m.acc, even });
      if (m.hit) { this.earn(m.hit * (result.clean ? 1.5 : 0.7), key); P.note(state, 'acc', m.acc); if (m.jitter < 200) P.note(state, 'jit', m.jitter); }
      result.clean ? this.good() : this.bad();
      const lines = [`${m.hit} von ${m.total} Tönen${m.extras ? `, ${m.extras} zu viel` : ''}${m.jitter < 200 ? `. Schwankung ±${Math.round(m.jitter)} ms, erlaubt sind ${Math.round(limit)}` : ''}`];
      if (result.next === null) { await this.verdict(`${name} sitzt bei ${bpm}`, lines, 4200, true); return; }
      const why = result.clean ? 'Sauber' : m.acc < 0.8 ? 'Etwas langsamer' : m.acc < 0.94 ? 'Nochmals, auf die Töne achten' : 'Töne stimmen, jetzt gleichmässiger';
      bpm = result.next;
      await this.verdict(why, [...lines, `Weiter mit Tempo ${bpm}`], 5200, result.clean);
      if (this.over()) return;
    }
  }

  // ── Akkorde ───────────────────────────────────────────────────────────────
  async chords() {
    const { state, input } = this;
    this.keyboard.latch = true; this.keyboard.range(48, 83);
    if (this.stageShown !== state.stage) {
      this.stageShown = state.stage;
      const s = P.stageOf(P.itemsOf(state.stage)[0]);
      this.keyboard.mark();
      await this.intro({ title: s.name, sub: `Stufe ${state.stage + 1}. Der Name erscheint, du greifst den Akkord. Ziel: ${seconds(s.goal)} s.`, tip: s.hint });
    }
    for (let n = 0; n < 6; n++) {
      const item = P.pickChord(state, { last: this.lastChord }), stage = P.stageOf(item), { root, type, voicing } = P.resolve(item);
      this.lastChord = item;
      const task = chordTask(root, type, voicing), named = m => nameFrom(rootName(root, type), m);
      const voicingText = voicing === 'shell' ? 'Grundton unten, Terz, Septime' : voicing === 'rootless' ? 'ohne Grundton' : TYPES[type].name;
      const title = item.degree === undefined ? chordName(root, type) : this.degreeText(item);
      const foot = el('p', { class: 'sub' }, item.degree === undefined ? voicingText : `in ${MAJOR_NAMES[item.key]}-Dur`);
      const note = el('p', { class: 'tip' }, ''), prompt = el('h2', { class: 'prompt' }, music(title));
      const track = el('div', { class: 'rest slow' }, el('i')); track.firstChild.style.animationDuration = `${stage.goal}ms`;
      this.keyboard.mark(); this.show(prompt, foot, track, note);
      const t0 = performance.now();
      let clean = true, hinted = false;
      const hint = setTimeout(() => {
        hinted = true; clean = false;
        const pcs = task.all, v = nearestVoicing(pcs.filter(p => p !== task.bass), null, 60, 83);
        const list = task.bass === undefined ? v : [48 + task.bass, ...v];
        this.keyboard.mark(list.map(m => [m, 'on', named(m)]));
        note.replaceChildren(music(`${chordName(root, type)}: ${list.map(m => named(m)).join(' ')}`));
      }, Math.max(6000, stage.goal * 1.8));
      this.cleanups.add(() => clearTimeout(hint));
      const at = await this.wait(ok => {
        input.watch(task, r => {
          if (r.complete) { ok(r.t); return; }
          if (r.wrong.length) { clean = false; if (!hinted) note.replaceChildren(music(`${r.wrong.map(p => named(p)).join(' und ')} gehört nicht dazu`)); }
          else if (input.approx && r.missing.length && !hinted) note.replaceChildren(music(`Noch nicht zu hören: ${r.missing.map(p => named(p)).join(' ')}`));
          else if (!r.bassOk && !hinted) note.replaceChildren(music(`Unten gehört ${named(task.bass)}`));
        });
        return () => input.unwatch();
      }).finally(() => clearTimeout(hint));
      const ms = Math.max(200, at - t0 - (input.approx ? this.lag : 0)), quick = ms <= stage.goal;
      P.chordResult(state, item, ms, clean); P.note(state, 'ms', Math.min(ms, 12000));
      clean ? this.good() : this.bad();
      const won = this.earn(clean ? (quick ? 12 : 8) : 3, root);
      prompt.classList.add('won'); track.remove();
      note.replaceChildren(`${seconds(ms)} s${won ? `, +${won}` : ''}`);
      const up = P.advanceStage(state);
      if (up) { toast(`Neue Stufe: ${up.name}`, 'unlock'); }
      this.save();
      await this.sleep(clean ? 650 : 1100);
      this.keyboard.release();
      // The next question waits until the keys are free again.
      if (!input.approx && input.held.size) await this.wait(ok => {
        const t = setTimeout(ok, 1500), off = input.on(() => { if (!input.held.size) ok(); });
        return () => { clearTimeout(t); off(); };
      });
      if (up || this.over()) return;
    }
  }
  degreeText({ degree, key }) {
    const r = P.resolve({ degree, key }), roman = ['I', 'ii', 'iii', 'IV', 'V', 'vi', '♭VII', 'iv'][degree];
    return `${roman}${r.type === 'maj' ? '' : TYPES[r.type].sym.replace(/^m(?!aj)/, '')}`;
  }

  // ── Loop ──────────────────────────────────────────────────────────────────
  bars(loop, key) {
    return loop.bars.map(([semis, letters, type, roman]) => {
      const root = mod(key + semis), name = spell(key, letters, semis, loop.minor);
      const top = type === 'slash' ? `${spell(key, letters - 1, semis - 2, loop.minor)}/${name}` : name + TYPES[type].sym;
      return { root, type, roman, name: top, named: m => nameFrom(name, m) };
    });
  }
  // Bass, drums and, for solos, soft chords. chords: one entry per bar.
  backing(chords, g, { pad = false, bars, from = COUNT } = {}) {
    let prev = null;
    return (i, t, len) => {
      if (i < from) { this.countIn(i, t); return; }
      const n = i - from, bar = Math.floor(n / 16), s = n % 16;
      if (bar >= bars) return;
      this.drums(g, n, t);
      const c = chords[bar % chords.length], low = 36 + c.root - (c.root > 7 ? 12 : 0);
      if (s === 0) this.audio.tone('bass', low, t, 0.85, len * 5.5, this.audio.back);
      if (s === 10) this.audio.tone('bass', low + (bar % 2 ? 7 : 12), t, 0.6, len * 2, this.audio.back);
      if (pad && s === 0) {
        const g3 = guideTones(c.root, c.type), pcs = [...new Set([g3.third, g3.seventh, ...chordPcs(c.root, c.type).filter(p => p !== c.root)])].slice(0, 4);
        prev = nearestVoicing(pcs, prev, 52, 71);
        prev.forEach(m => this.audio.tone('pad', m, t, 0.4, len * 15, this.audio.back));
      }
    };
  }
  voicings(chords) {
    let prev = null;
    const go = () => chords.map(c => (prev = nearestVoicing(chordPcs(c.root, c.type).filter(p => c.type !== 'slash' || p !== c.root), prev, 55, 78)));
    go(); return go(); // the second pass has already closed the circle
  }
  async loop() {
    const { state, input, clock } = this;
    const { loop, tier, key } = P.nextLoop(state, this.day), chords = this.bars(loop, key), minor = !!loop.minor;
    const shapes = this.voicings(chords), name = `${noteName(key, minor)}-${minor ? 'Moll' : 'Dur'}`, done = P.loopKeys(state, loop.id, tier.id).length;
    this.keyboard.latch = true; this.keyboard.range(55, 78);
    const list = el('div', { class: 'chain' }, chords.map(c => el('span', {}, el('b', {}, music(c.name)), el('small', {}, music(c.roman)))));
    this.keyboard.mark(shapes[0].map(m => [m, 'on', chords[0].named(m)]));
    await this.intro({ title: `${loop.name} in ${name}`, sub: tier.text, tip: done ? null : loop.tip, extra: list });
    let help = done < 1 || state.settings.help === 'an';
    for (let set = 0; set < 3; set++) {
      const bars = 12, big = el('h2', { class: 'prompt' }, ''), next = el('p', { class: 'sub next' }, ''), dots = el('div', { class: 'dots' }, Array.from({ length: 8 }, (_, i) => el('i', { class: tier.hits.includes(i * 2) ? 'hit' : '' }))), g = this.groove(loop.groove);
      const attacks = [], scores = [], devs = [], shapesPlayed = [];
      this.show(big, next, dots);
      this.keyboard.latch = true;
      const off = this.listen(e => { if (e.on) attacks.push(e.t); }), offAttack = input.onAttack?.(t => attacks.push(t));
      clock.start(loop.bpm, this.backing(chords, g, { bars }), { swing: g.swing });
      for (let bar = 0; bar < bars; bar++) {
        const c = chords[bar % chords.length], n = chords[(bar + 1) % chords.length], shape = shapes[bar % chords.length], start = clock.perf(COUNT + bar * 16);
        const task = loopTask(c.root, c.type), stepMs = clock.len * 1000;
        const paint = () => {
          big.replaceChildren(music(c.name)); next.replaceChildren(bar + 1 < bars ? el('span', {}, 'danach ', music(n.name)) : 'letzter Takt');
          this.keyboard.mark(help ? shape.map(m => [m, 'on', c.named(m)]) : []);
        };
        // The next chord appears half a beat early, the way one reads ahead in a chart.
        if (bar) await this.until(start - stepMs * 3);
        paint();
        let got = null;
        input.watch(task, r => { if (r.complete && !got) { got = { t: r.t, notes: r.notes }; if (r.notes) shapesPlayed.push([...r.notes]); big.classList.add('won'); } });
        input.watching.since = start - 160 + this.lag;
        const beat = async () => {
          for (let e = 0; e < 8; e++) { await this.until(Math.min(clock.perf(COUNT + bar * 16 + e * 2), start + stepMs * 12.6)); [...dots.children].forEach((d, k) => d.classList.toggle('now', k === e)); }
        };
        beat().catch(() => {});
        // The last moment to judge this bar: before the next chord is shown.
        await this.until(start + stepMs * 12.6);
        input.unwatch(); big.classList.remove('won');
        const hits = tier.hits.map(h => {
          const want = clock.perf(COUNT + bar * 16 + h), near = attacks.map(t => t - this.lag - want).filter(d => Math.abs(d) < stepMs * 1.6).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
          if (near !== undefined) devs.push(near);
          return near === undefined ? 0 : Math.abs(near) < 55 ? 1 : Math.max(0, 1 - (Math.abs(near) - 55) / 110);
        });
        const many = tier.max && got?.notes && got.notes.length > tier.max;
        const score = (got ? (many ? 0.35 : 0.7) : 0) + 0.3 * hits.reduce((a, b) => a + b, 0) / hits.length;
        scores.push(score);
        if (got) this.earn(4 * score * tier.hits.length, key);
        got ? this.good() : this.bad();
        if (input.src === 'touch') this.keyboard.release();
      }
      off(); offAttack?.(); clock.stop();
      if (devs.length > 5) this.learnLag(median(devs));
      // The first bar is for finding the way in.
      const total = scores.slice(1).reduce((a, b) => a + b, 0) / (bars - 1), passed = total >= 0.8;
      P.loopResult(state, { loop, tier, key }, passed);
      const right = scores.filter(s => s >= 0.6).length, way = shapesPlayed.length > 3 ? shapesPlayed.slice(1).reduce((s, v, i) => s + movement(shapesPlayed[i], v), 0) / (shapesPlayed.length - 1) : null;
      const lines = [`${right} von ${bars} Akkorden getroffen, ${Math.round(total * 100)}% insgesamt`, way !== null && `Weg der Hand: ${way.toFixed(1)} Halbtöne pro Ton${way > 3 ? '. Such nähere Umkehrungen' : ''}`];
      if (passed) { this.earn(40, key); P.note(state, 'loop', total); await this.verdict(`${loop.name} sitzt in ${name}`, lines, 4800, true); return; }
      P.note(state, 'loop', total);
      help = help || total < 0.6;
      await this.verdict(total > 0.6 ? 'Fast. Gleich nochmals' : 'Nochmals, mit Hilfe', lines, 5600, false);
      if (this.over()) return;
    }
  }

  // ── Echo ──────────────────────────────────────────────────────────────────
  async echo() {
    const { state, input, audio } = this;
    const { lick, key } = P.nextLick(state, { dayKeyPc: this.day, avoid: this.lastLick }), type = lick.type, tonic = rootName(key, type), named = m => nameFrom(tonic, m);
    this.lastLick = Math.random() < 0.5 ? lick.id : null;
    const base = 60 + key - (key > 6 ? 12 : 0), notes = lick.notes.map(([s, at, len]) => ({ midi: base + s, at, len })), steps = 16;
    const name = chordName(key, type), bpm = 76, sixteenth = 15 / bpm;
    this.keyboard.latch = false; this.keyboard.range(Math.min(...notes.map(n => n.midi)), Math.max(...notes.map(n => n.midi)));
    if (!this.echoShown) {
      this.echoShown = true; this.keyboard.mark();
      await this.intro({ title: 'Hör zu, dann du', sub: 'Die App spielt ein Lick, du spielst es nach. Klappt es, geht es in die nächste Tonart.', tip: 'Sing den Bogen mit, bevor du spielst. Zeit hast du genug.' });
    }
    for (let round = 0, shown = false; round < 5; round++) {
      const view = contour(notes, steps, named), listen = el('p', { class: 'sub' }, 'Hör zu'), note = el('p', { class: 'tip' }, music(`${lick.name} über ${name}. Startton: ${named(notes[0].midi)}`));
      this.show(el('h2', { class: 'prompt small' }, music(name)), listen, shown && view.node, note);
      this.keyboard.mark(shown ? notes.map(n => [n.midi, 'on', named(n.midi)]) : [[notes[0].midi, 'on', named(notes[0].midi)]]);
      await audio.start();
      const t0 = audio.now + 0.35, chord = nearestVoicing(chordPcs(key, type), null, 48, 64);
      chord.forEach(m => audio.tone('pad', m, t0 - 0.05, 0.45, sixteenth * 15, audio.back));
      audio.tone('bass', 36 + key - (key > 7 ? 12 : 0), t0 - 0.05, 0.7, sixteenth * 12, audio.back);
      notes.forEach(n => audio.tone(state.settings.sound, n.midi, t0 + n.at * sixteenth, 0.85, n.len * sixteenth * 0.95));
      const p0 = audio.toPerf(t0), last = notes.at(-1);
      if (shown) for (const n of notes) { await this.until(p0 + n.at * sixteenth * 1000); view.light(n.at); }
      await this.until(p0 + (last.at + Math.min(last.len, 3)) * sixteenth * 1000);
      view.light(-1); listen.textContent = 'Du'; listen.classList.add('you');
      this.asks = { notes, sixteenth };
      const played = [], open = performance.now() + (input.approx ? 260 : 0);
      const off = this.listen(e => { if (e.on && e.t > open) { played.push({ midi: e.midi, t: e.t }); view.hit(played.length - 1, mod(e.midi - (notes[played.length - 1]?.midi ?? -1)) === 0); } });
      const limit = performance.now() + 9000 + notes.length * 900;
      while (performance.now() < limit) {
        await this.sleep(60);
        const quietFor = played.length ? performance.now() - played.at(-1).t : 0;
        if (played.length >= notes.length ? quietFor > 700 : played.length && quietFor > 2600) break;
      }
      off(); this.asks = null;
      // Late partials of a struck string are not extra notes.
      const heard = input.approx ? played.filter((n, i) => !i || n.t - played[i - 1].t > 70 || mod(n.midi - played[i - 1].midi) !== 0) : played;
      const r = echoScore(notes.map(n => ({ midi: n.midi, t: n.at * sixteenth })), heard.map(n => ({ midi: n.midi, t: n.t / 1000 })), input.approx);
      if (r.passed) {
        const before = P.lickKeys(state, lick.id, 2).length;
        P.lickResult(state, lick.id, key, shown ? 1 : 2);
        this.good(); const won = this.earn(shown ? 10 : 25, key), now = P.lickKeys(state, lick.id, 2).length;
        await this.verdict(shown ? `Mit Noten geschafft in ${tonic}` : `Nach Gehör in ${tonic}`, [`${now} von 12 Tonarten nach Gehör${won ? `, +${won}` : ''}`, now > before && now === 12 && `«${lick.name}» sitzt überall`], 1900, true);
        return;
      }
      this.bad(); if (heard.length) this.earn(2 * r.pitch, key);
      if (round >= 1 && state.settings.help !== 'aus') shown = true;
      const text = !heard.length ? 'Nichts gehört' : r.pitch === 1 ? 'Töne stimmen, der Rhythmus noch nicht' : `${Math.round(r.pitch * notes.length)} von ${notes.length} Tönen stimmen`;
      await this.verdict(text, [shown ? 'Nochmals, jetzt mit Noten' : 'Nochmals hören'], 1700, false);
      if (this.over() && round >= 1) return;
    }
  }

  // ── Solo ──────────────────────────────────────────────────────────────────
  async solo() {
    const { state, input, clock } = this;
    const { mission, key } = P.nextMission(state, this.day), loop = LOOPS.find(l => l.id === mission.loop), chords = this.bars(loop, key), minor = !!loop.minor;
    const tonic = noteName(key, minor), name = `${tonic}-${minor ? 'Moll' : 'Dur'}`, allowed = [7, 9, 0].map(s => mod(key + s)), low = mission.id === 'links';
    this.keyboard.latch = false; this.keyboard.range(low ? 48 : 60, low ? 71 : 83);
    if (mission.id === 'drei') this.keyboard.markPcs(allowed, 'on', m => nameFrom(tonic, m)); else this.keyboard.mark();
    const list = el('div', { class: 'chain' }, chords.map(c => el('span', {}, el('b', {}, music(c.name)), el('small', {}, music(c.roman)))));
    await this.intro({ title: `${mission.name} in ${name}`, sub: mission.text, extra: list, tip: input.approx ? 'Spiel nur eine Linie. Die Akkorde kommen von der App.' : null });
    const bars = 12, beats = bars * 4, g = this.groove(loop.groove), raw = [], open = new Map();
    const big = el('h2', { class: 'prompt' }, ''), next = el('p', { class: 'sub next' }, ''), count = el('p', { class: 'tip' }, '');
    this.show(el('p', { class: 'sub' }, mission.text), big, next, count); this.asks = { chords, bars };
    clock.start(loop.bpm, this.backing(chords, g, { bars, pad: true }), { swing: g.swing });
    const off = this.listen(e => {
      const beat = clock.beatOf(e.t - this.lag) - COUNT / 4;
      if (e.on) { const n = { midi: e.midi, beat, dur: 1 }; raw.push(n); open.set(e.midi, n); if (beat > 0) this.earn(0.6, key); }
      else if (open.has(e.midi)) { const n = open.get(e.midi); n.dur = Math.max(0.05, beat - n.beat); open.delete(e.midi); }
    });
    // Help fades: all chord tones first, then only third and seventh, then nothing.
    const passed = (state.solo[mission.id]?.keys || []).length, level = state.settings.help === 'an' ? 0 : state.settings.help === 'aus' ? 2 : Math.min(2, passed);
    for (let bar = 0; bar < bars; bar++) {
      const c = chords[bar % chords.length], n = chords[(bar + 1) % chords.length];
      if (bar) await this.until(clock.perf(COUNT + bar * 16) - clock.len * 1000 * 2);
      big.replaceChildren(music(c.name)); next.replaceChildren(bar + 1 < bars ? el('span', {}, 'danach ', music(n.name)) : 'letzter Takt'); count.textContent = `Takt ${bar + 1} von ${bars}`;
      if (mission.id === 'drei') this.keyboard.markPcs(allowed, 'on', m => nameFrom(tonic, m));
      else {
        const gt = guideTones(c.root, c.type), targets = [gt.third, gt.seventh], pcs = chordPcs(c.root, c.type);
        this.keyboard.mark([...this.keyboard.keys.keys()].filter(m => (level === 0 ? pcs : level === 1 ? targets : []).includes(mod(m))).map(m => [m, targets.includes(mod(m)) ? 'on goal' : 'on', c.named(m)]));
      }
    }
    await this.until(clock.perf(COUNT + bars * 16) + 150);
    off(); clock.stop();
    const notes = raw.filter(n => n.beat > -0.4 && n.beat < beats).sort((a, b) => a.beat - b.beat);
    const chordAt = b => chords[mod(Math.floor((b + 0.2) / 4), chords.length)], changes = Array.from({ length: bars }, (_, i) => i * 4);
    const r = soloScore(mission.like || mission.id, notes, { chordAt, beats, changes, allowed, licks: P.learnedLicks(state), approx: input.approx });
    P.soloResult(state, mission.id, key, r.score, r.passed); P.note(state, 'solo', r.score);
    if (notes.length) { r.passed ? this.good() : this.bad(); this.earn(r.score * 0.5, key); }
    const missing = P.nextMission(state).mission.id === mission.id ? 3 - (state.solo[mission.id]?.keys.length || 0) : 0;
    await this.verdict(r.passed ? `${r.score} Punkte, geschafft` : `${r.score} Punkte`, [...r.facts, r.passed ? (missing > 0 ? `Noch in ${missing} ${missing === 1 ? 'Tonart' : 'Tonarten'}, dann kommt die nächste Aufgabe` : 'Nächste Aufgabe freigeschaltet') : 'Ab 65 gilt die Tonart als geschafft'], 7000, r.passed);
  }
}
