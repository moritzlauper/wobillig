// Three ways in: the audio input (microphone or interface), a MIDI keyboard, and the keys on screen or computer keyboard.
// All of them end up as the same events: { on, midi, vel, t, src } with t in performance.now() milliseconds.
import { LineTracker, verifyChord } from './detect.js';
import { judgeChord } from './judge.js';

const COMPUTER = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, z: 8, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, 'ö': 16, ';': 16, 'ä': 17 };
const FRAME_MS = 85;

export class Input {
  constructor(audio) {
    this.audio = audio; this.listeners = new Set(); this.held = new Map(); this.src = 'touch';
    this.octave = 60; this.midiPorts = []; this.watching = null; this.level = []; this.channels = 0; this.onLevel = null; this.onPorts = null;
    this.down = new Map(); this.attackFns = new Set();
    addEventListener('keydown', e => this.computerKey(e, true));
    addEventListener('keyup', e => this.computerKey(e, false));
    addEventListener('blur', () => this.releaseAll());
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  // Every struck chord or note in the audio signal, also those the note tracker cannot name.
  onAttack(fn) { this.attackFns.add(fn); return () => this.attackFns.delete(fn); }
  // Timing from an audio signal is good to a few milliseconds, but octaves and quiet inner notes are not certain.
  get approx() { return this.src === 'audio'; }

  emit(e) {
    if (e.on) this.held.set(e.midi, e.t); else this.held.delete(e.midi);
    this.src = e.src;
    for (const fn of [...this.listeners]) fn(e);
    if (e.on && this.watching && e.src !== 'audio' && e.t >= this.watching.since - 5) {
      const notes = [...this.held.keys()];
      this.watching.fn({ t: e.t, notes, ...judgeChord(notes, this.watching.task) });
    }
  }
  releaseAll() { for (const midi of [...this.held.keys()]) this.emit({ on: false, midi, vel: 0, t: performance.now(), src: this.src }); this.down.clear(); }

  // Reports every attempt at a chord: fn({ t, complete, wrong, missing, notes | pcs }).
  watch(task, fn) { this.watching = { task, fn, since: performance.now(), streak: 0, done: false }; }
  unwatch() { this.watching = null; }

  // ── screen and computer keyboard ──────────────────────────────────────────
  press(midi, on, vel = 0.75) { if (on !== this.held.has(midi)) this.emit({ on, midi, vel, t: performance.now(), src: 'touch' }); }
  computerKey(e, on) {
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName)) return;
    const key = e.key.toLowerCase();
    if (on && !e.repeat && (key === 'arrowleft' || key === 'arrowright')) { this.octave = Math.max(36, Math.min(72, this.octave + (key === 'arrowleft' ? -12 : 12))); return; }
    if (!(key in COMPUTER) || e.repeat) return;
    if (on) { const midi = this.octave + COMPUTER[key]; this.down.set(key, midi); this.press(midi, true); }
    else if (this.down.has(key)) { this.press(this.down.get(key), false); this.down.delete(key); }
  }

  // ── MIDI ──────────────────────────────────────────────────────────────────
  static get midiPossible() { return 'requestMIDIAccess' in navigator; }
  async connectMidi() {
    this.access ||= await navigator.requestMIDIAccess();
    const bind = () => {
      this.midiPorts = [...this.access.inputs.values()].filter(p => p.state === 'connected');
      for (const port of this.midiPorts) port.onmidimessage = m => this.midiMessage(m);
      this.onPorts?.(this.midiPorts);
    };
    this.access.onstatechange = bind; bind();
    return this.midiPorts;
  }
  midiMessage({ data: [status, midi, vel], timeStamp }) {
    const kind = status & 0xf0;
    if (kind === 0x90 && vel) this.emit({ on: true, midi, vel: vel / 127, t: timeStamp || performance.now(), src: 'midi' });
    else if (kind === 0x80 || (kind === 0x90 && !vel)) this.emit({ on: false, midi, vel: 0, t: timeStamp || performance.now(), src: 'midi' });
  }

  // ── audio input ───────────────────────────────────────────────────────────
  static async audioDevices() {
    const list = await navigator.mediaDevices?.enumerateDevices?.() || [];
    return list.filter(d => d.kind === 'audioinput');
  }
  async connectAudio({ deviceId, channel = 'auto' } = {}) {
    this.disconnectAudio();
    const ctx = await this.audio.start();
    // The browser's voice filters would eat a piano, so all of them are off.
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}), channelCount: { ideal: 8 },
      echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    await (this.worklet ||= ctx.audioWorklet.addModule(new URL('tap.js', import.meta.url)));
    this.source = ctx.createMediaStreamSource(this.stream);
    this.tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 0, channelCountMode: 'max', channelInterpretation: 'discrete' });
    this.source.connect(this.tap);
    this.setChannel(channel);
    this.rate = ctx.sampleRate > 50000 ? ctx.sampleRate / 2 : ctx.sampleRate;
    this.ring = new Float32Array(16384); this.base = null; this.src = 'audio';
    this.tracker = new LineTracker(this.rate, e => this.fromTracker(e), t => { this.attack = this.streamToPerf(t); for (const fn of [...this.attackFns]) fn(this.attack); });
    this.attack = 0; this.lastFrame = 0;
    this.tap.port.onmessage = ({ data }) => this.block(data);
    return this.stream.getAudioTracks()[0]?.label || 'Audio-Eingang';
  }
  setChannel(channel) { this.tap?.port.postMessage(channel === 'auto' ? 'auto' : +channel); }
  disconnectAudio() {
    this.stream?.getTracks().forEach(t => t.stop()); this.source?.disconnect(); this.tap?.disconnect();
    if (this.tap) this.tap.port.onmessage = null;
    this.stream = this.tap = this.source = this.tracker = null; this.level = [];
    if (this.src === 'audio') this.src = 'touch';
  }
  streamToPerf(t) { return this.audio.toPerf(this.base + t, false); }
  block({ block, at, levels }) {
    if (!this.tracker) return;
    this.level = levels; this.channels = levels.length; this.onLevel?.(levels);
    this.base ??= at - (this.tracker.count + block.length) / this.rate;
    this.ring.copyWithin(0, block.length); this.ring.set(block, this.ring.length - block.length);
    this.audio.sync();
    this.tracker.push(block);
    const now = performance.now();
    if (this.watching && now - this.lastFrame > FRAME_MS) { this.lastFrame = now; this.chordFrame(now); }
  }
  fromTracker(e) { this.emit({ ...e, t: this.streamToPerf(e.t), src: 'audio' }); }
  // After an attack the long window needs a moment until the previous chord has left it.
  chordFrame(now) {
    const w = this.watching;
    if (this.attack < w.since - 40 || now - this.attack < 170) return;
    const r = verifyChord(this.ring, this.rate, w.task);
    if (!r.sound) return;
    const fresh = w.attack !== this.attack;
    if (fresh) { w.attack = this.attack; w.streak = 0; w.wrongRun = 0; w.done = false; }
    if (w.done) return;
    w.streak = r.complete ? w.streak + 1 : 0;
    w.wrongRun = r.wrong.length ? w.wrongRun + 1 : 0;
    if (w.streak >= 2) { w.done = true; w.fn({ ...r, t: this.attack }); }
    else if (now - this.attack > 420) w.fn({ ...r, complete: false, wrong: w.wrongRun >= 3 ? r.wrong : [], t: this.attack });
  }
}
