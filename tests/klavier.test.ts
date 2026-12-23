import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ES modules without types
import * as T from '../public/klavier-k7m3/theory.js';
// @ts-expect-error see above
import * as J from '../public/klavier-k7m3/judge.js';
// @ts-expect-error see above
import * as P from '../public/klavier-k7m3/progress.js';
// @ts-expect-error see above
import * as C from '../public/klavier-k7m3/content.js';
// @ts-expect-error see above
import * as D from '../public/klavier-k7m3/detect.js';

const RATE = 44100;
// A plucked, slightly inharmonic tone with falling partials: not a piano, but the same kind of puzzle.
function strike(out: Float32Array, midi: number, at: number, seconds: number, gain = 0.2) {
  const f = D.midiHz(midi), from = Math.floor(at * RATE), len = Math.min(out.length - from, Math.floor(seconds * RATE));
  for (let h = 1; h <= 8 && f * h < 8000; h++) {
    const w = 2 * Math.PI * f * h * Math.sqrt(1 + 0.0003 * h * h) / RATE, a = gain / h ** 1.1, decay = (1.2 + h * 0.8) / RATE;
    for (let i = 0; i < len; i++) out[from + i] += a * Math.sin(w * i + h) * Math.exp(-i * decay) * Math.min(1, i / 60) * Math.min(1, (len - i) / 400);
  }
}

describe('theory', () => {
  it('names tones after the root they belong to', () => {
    const names = (root: number, type: string) => T.chordPcs(root, type).map((p: number) => T.nameFrom(T.rootName(root, type), p)).join(' ');
    expect(names(9, 'maj7')).toBe('A C♯ E G♯');
    expect(names(3, 'm9')).toBe('E♭ F G♭ B♭ D♭');
    expect(T.chordName(8, 'slash')).toBe('G♭/A♭');
    expect(T.spell(8, 6, 10)).toBe('G♭');
  });
  it('leads voices by short ways and stays in range', () => {
    for (const loop of C.LOOPS) for (const key of T.CIRCLE) {
      let prev: number[] | null = null;
      for (const [semis, , type] of loop.bars) {
        const pcs = T.chordPcs(key + semis, type), v: number[] = T.nearestVoicing(pcs, prev, 55, 78);
        expect(new Set(v.map(n => T.mod(n)))).toEqual(new Set(pcs));
        expect(Math.min(...v)).toBeGreaterThanOrEqual(55); expect(Math.max(...v)).toBeLessThanOrEqual(78);
        if (prev) expect(T.movement(prev, v)).toBeLessThan(4.5);
        prev = v;
      }
    }
  });
});

describe('judging', () => {
  it('accepts inversions and a missing fifth, but no foreign tone', () => {
    const task = J.chordTask(3, 'm7');
    expect(J.judgeChord([58, 61, 63, 66], task).complete).toBe(true);
    expect(J.judgeChord([51, 54, 61], task).complete).toBe(true);
    expect(J.judgeChord([51, 55, 61], task)).toMatchObject({ complete: false, wrong: [7] });
    expect(J.judgeChord([51, 54], task)).toMatchObject({ complete: false, missing: [1] });
  });
  it('asks for the bass where the bass matters', () => {
    expect(J.judgeChord([48, 52, 59], J.chordTask(0, 'maj7', 'shell')).complete).toBe(true);
    expect(J.judgeChord([52, 59, 60], J.chordTask(0, 'maj7', 'shell')).bassOk).toBe(false);
    expect(J.judgeChord([48, 52, 59, 62], J.chordTask(0, 'maj9', 'rootless')).complete).toBe(false);
  });
  it('measures evenness without punishing a constant delay', () => {
    const want = Array.from({ length: 16 }, (_, i) => ({ midi: 60 + (i % 8), t: 1000 + i * 200 }));
    const steady = J.matchSequence(want, want.map(n => ({ ...n, t: n.t + 70 })), 160);
    expect(steady).toMatchObject({ hit: 16, extras: 0, acc: 1 }); expect(steady.jitter).toBeLessThan(1); expect(steady.offset).toBe(70);
    const uneven = J.matchSequence(want, want.map((n, i) => ({ ...n, t: n.t + (i % 2 ? 45 : -45) })), 160);
    expect(uneven.hit).toBe(16); expect(uneven.jitter).toBeGreaterThan(J.jitterLimit(200));
    const gaps = J.matchSequence(want, want.filter((_, i) => i % 4), 160);
    expect(gaps.acc).toBeCloseTo(0.75);
  });
  it('lets a low string report its octave when listening to audio', () => {
    const want = Array.from({ length: 8 }, (_, i) => ({ midi: 45 + i, t: i * 250 }));
    const heard = want.map((n, i) => ({ midi: n.midi + (i % 2 ? 12 : 0), t: n.t })), doubled = want.flatMap(n => [n, { midi: n.midi + 12, t: n.t + 20 }]);
    expect(J.matchSequence(want, heard, 180, true)).toMatchObject({ hit: 8, extras: 0 });
    expect(J.matchSequence(want, doubled, 180, true)).toMatchObject({ hit: 8, extras: 0 });
    expect(J.matchSequence(want, heard, 180, false).hit).toBeLessThan(8);
  });
  it('scores an echo by pitch and rhythm, in any octave', () => {
    const lick = [{ midi: 67, t: 0 }, { midi: 70, t: 0.4 }, { midi: 72, t: 0.8 }];
    expect(J.echoScore(lick, lick.map(n => ({ midi: n.midi - 12, t: n.t * 1.3 + 4 }))).passed).toBe(true);
    expect(J.echoScore(lick, [lick[0], { midi: 71, t: 0.4 }, lick[2]]).passed).toBe(false);
    expect(J.echoScore(lick, []).passed).toBe(false);
  });
  it('rewards what a solo mission asks for', () => {
    const chordAt = (b: number) => (Math.floor((b + 0.2) / 4) % 2 ? { root: 5, type: 'maj7' } : { root: 0, type: 'maj7' });
    const ctx = { chordAt, beats: 48, changes: Array.from({ length: 12 }, (_, i) => i * 4), allowed: [7, 9, 0], licks: [] };
    const line = (pitch: (i: number) => number, beats: number[]) => beats.map((beat, i) => ({ midi: pitch(i), beat, dur: 0.4 }));
    const spots = Array.from({ length: 12 }, (_, bar) => [0, 0.75, 1.5].map(x => bar * 4 + x)).flat();
    expect(J.soloScore('drei', line(i => [67, 69, 72][i % 3], spots), ctx).passed).toBe(true);
    expect(J.soloScore('drei', line(i => [61, 63, 66][i % 3], spots), ctx).passed).toBe(false);
    const thirds = Array.from({ length: 12 }, (_, bar) => ({ midi: bar % 2 ? 69 : 64, beat: bar * 4, dur: 1 }));
    expect(J.soloScore('terz', thirds, ctx).score).toBe(100);
    expect(J.soloScore('terz', thirds.map(n => ({ ...n, midi: 61 })), ctx).passed).toBe(false);
    for (const m of C.MISSIONS) expect(J.soloScore(m.like || m.id, [], ctx).score).toBe(0);
  });
  it('hears a learned lick inside a solo', () => {
    const lick = C.LICKS.find((l: { id: string }) => l.id === 'treppe');
    const notes = lick.notes.map(([s, at]: number[]) => ({ midi: 58 + s, beat: 9 + at / 4, dur: 0.4 }));
    expect(J.findLicks([{ midi: 60, beat: 7, dur: 1 }, ...notes], C.LICKS).map((f: { id: string }) => f.id)).toContain('treppe');
  });
});

describe('progress', () => {
  it('moves on once most chords of a stage are quick and clean', () => {
    const s = P.fresh();
    for (let n = 0, last = null; n < 400 && s.stage === 0; n++) { const item = P.pickChord(s, { last }); last = item; P.chordResult(s, item, 1500, true); P.advanceStage(s); }
    expect(s.stage).toBe(1);
  });
  it('asks for weak chords more often and never twice the same root in a row', () => {
    const s = P.fresh(), items = P.itemsOf(0), count: Record<string, number> = {};
    items.forEach((i: { id: string }, n: number) => { for (let k = 0; k < 3; k++) P.chordResult(s, i, n === 5 ? 7000 : 1200, n !== 5); });
    for (let n = 0, last: { id: string; root: number } | null = null; n < 300; n++) { const i = P.pickChord(s, { last }); if (last) expect(i.root).not.toBe(last.root); last = i; count[i.id] = (count[i.id] || 0) + 1; }
    expect(count[items[5].id]).toBeGreaterThan(60);
  });
  it('keeps the tempo within a set and changes it between sets', () => {
    const s = P.fresh(), t = P.nextFinger(s);
    expect(P.fingerResult(s, t, { acc: 1, even: true }).next).toBe(t.bpm + 6);
    expect(P.fingerResult(s, t, { acc: 1, even: false }).next).toBe(t.bpm);
    expect(P.fingerResult(s, t, { acc: 0.5, even: false }).next).toBeLessThan(t.bpm);
    expect(P.fingerResult(s, { ...t, bpm: t.step.bpm }, { acc: 1, even: true }).next).toBe(null);
    expect(P.nextFinger(s).hand).toBe('l');
  });
  it('leads through every ladder to its end', () => {
    const s = P.fresh();
    for (let n = 0; n < 3000 && P.ladder(s, 'finger').level < C.FINGER_STEPS.length; n++) { const t = P.nextFinger(s); P.fingerResult(s, t, { acc: 1, even: true }); }
    for (let n = 0; n < 500 && P.ladder(s, 'loop').level < P.loopOrder().length; n++) P.loopResult(s, P.nextLoop(s), true);
    for (let n = 0; n < 2000 && P.ladder(s, 'echo').level < C.LICKS.length; n++) { const { lick, key } = P.nextLick(s); P.lickResult(s, lick.id, key, 2); }
    for (let n = 0; n < 200 && P.ladder(s, 'solo').level < C.MISSIONS.length; n++) { const { mission, key } = P.nextMission(s); P.soloResult(s, mission.id, key, 80, true); }
    for (const m of ['finger', 'loop', 'echo', 'solo']) { const l = P.ladder(s, m); expect([m, l.level]).toEqual([m, l.of]); }
    expect(P.loopOrder()).toHaveLength(C.LOOPS.length * C.TIERS.length);
  });
  it('unlocks by tones and keeps its state through a backup', () => {
    const s = P.fresh();
    expect(P.addTones(s, 399)).toHaveLength(0); expect(P.addTones(s, 1).map((u: { id: string }) => u.id)).toEqual(['schlepp']);
    expect(P.load(JSON.stringify(s)).tones).toBe(400); expect(P.load('kaputt').tones).toBe(0);
  });
  it('builds rounds of the wanted length that end with a solo', () => {
    for (const minutes of [5, 12, 20]) {
      const plan = P.composeRound(P.fresh(), minutes);
      expect(plan[0]).toBe('finger'); expect(plan.at(-1)).toBe('solo'); expect(new Set(plan).size).toBe(5);
      expect(Math.abs(plan.length * 80 - minutes * 60)).toBeLessThan(140);
      plan.slice(1).forEach((m: string, i: number) => expect(m).not.toBe(plan[i]));
    }
  });
});

describe('listening', () => {
  it('tells chords apart in audio', () => {
    const listen = (notes: number[], task: unknown) => { const x = new Float32Array(20000); notes.forEach((n, i) => strike(x, n, i * 0.006, 0.45)); return D.verifyChord(x, RATE, task); };
    for (const root of [0, 3, 8]) {
      const task = J.chordTask(root, 'm7'), v = T.nearestVoicing(T.chordPcs(root, 'm7'), null, 52, 76);
      expect(listen(v, task).complete).toBe(true);
      expect(listen(v.map((n: number) => (T.mod(n - root) === 3 ? n + 1 : n)), task).complete).toBe(false);
      expect(listen(v.filter((n: number) => T.mod(n - root) !== 10), task).complete).toBe(false);
    }
    expect(D.verifyChord(new Float32Array(20000), RATE, J.chordTask(0, 'maj')).sound).toBe(false);
  });
  it('follows a line note by note, with times to a few milliseconds', () => {
    const seq = [60, 63, 65, 67, 70, 67, 65, 63], x = new Float32Array(RATE * 2.4), step = 0.2;
    seq.forEach((m, i) => strike(x, m, 0.3 + i * step, step * 1.1));
    const heard: { on: boolean; midi: number; t: number }[] = [], tracker = new D.LineTracker(RATE, (e: { on: boolean; midi: number; t: number }) => heard.push(e));
    for (let i = 0; i < x.length; i += 1024) tracker.push(x.subarray(i, i + 1024));
    const on = heard.filter(e => e.on);
    expect(on.map(e => e.midi)).toEqual(seq);
    on.forEach((e, i) => expect(Math.abs(e.t - 0.3 - i * step)).toBeLessThan(0.03));
  });
});
