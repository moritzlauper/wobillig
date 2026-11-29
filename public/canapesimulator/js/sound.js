// Kleine synthetische Geräusche, keine Audiodateien.
let ctx = null, muted = false, noiseBuf = null, scrapeNode = null, scrapeGain = null, lastPlop = 0;

try { muted = localStorage.getItem('canape.ton') === 'aus'; } catch { /* kein Speicher */ }

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('canape.ton', m ? 'aus' : 'an'); } catch { /* egal */ }
  if (m) { scrapeStop(); for (const k of Object.keys(loops)) loopStop(k); }
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

// weiches "Plopp", wenn etwas landet
export function plop(strength = 0.5, pitch = 1) {
  if (muted || !ctx) return;
  const now = ctx.currentTime;
  if (now - lastPlop < 0.035) return;
  lastPlop = now;
  const g = ctx.createGain(), o = ctx.createOscillator();
  const v = Math.min(0.22, 0.04 + strength * 0.18);
  o.type = 'sine';
  o.frequency.setValueAtTime(260 * pitch, now);
  o.frequency.exponentialRampToValueAtTime(90 * pitch, now + 0.09);
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(v, now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
  o.connect(g).connect(ctx.destination);
  o.start(now); o.stop(now + 0.16);
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
  n.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 1800 * pitch; f.Q.value = 1.2;
  ng.gain.setValueAtTime(v * 0.5, now); ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.04);
  n.connect(f).connect(ng).connect(ctx.destination);
  n.start(now, Math.random() * 0.5, 0.05);
}

// Messer auf Brot
export function scrapeStart() {
  if (muted || !ctx || scrapeNode) return;
  scrapeNode = ctx.createBufferSource(); scrapeNode.buffer = noiseBuf; scrapeNode.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.8;
  scrapeGain = ctx.createGain(); scrapeGain.gain.value = 0;
  scrapeNode.connect(f).connect(scrapeGain).connect(ctx.destination);
  scrapeNode.start();
}
export function scrapeSpeed(v) {
  if (!scrapeGain) return;
  scrapeGain.gain.setTargetAtTime(Math.min(0.07, v * 0.0025), ctx.currentTime, 0.03);
}
export function scrapeStop() {
  if (!scrapeNode) return;
  const n = scrapeNode, g = scrapeGain;
  g.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
  setTimeout(() => { try { n.stop(); } catch { /* schon gestoppt */ } }, 200);
  scrapeNode = null; scrapeGain = null;
}

// Kameraverschluss
export function shutter() {
  if (muted || !ctx) return;
  const now = ctx.currentTime;
  for (const [t, f, v] of [[0, 3200, 0.25], [0.07, 1800, 0.18]]) {
    const n = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = noiseBuf; fl.type = 'bandpass'; fl.frequency.value = f; fl.Q.value = 2;
    g.gain.setValueAtTime(v, now + t); g.gain.exponentialRampToValueAtTime(0.0005, now + t + 0.05);
    n.connect(fl).connect(g).connect(ctx.destination);
    n.start(now + t, Math.random() * 0.5, 0.06);
  }
}

// Hammerschlag
export function bonk(strength = 1) {
  if (muted || !ctx) return;
  const now = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(150, now); o.frequency.exponentialRampToValueAtTime(42, now + 0.18);
  g.gain.setValueAtTime(0.45 * strength, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
  o.connect(g).connect(ctx.destination); o.start(now); o.stop(now + 0.32);
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
  n.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = 1400;
  ng.gain.setValueAtTime(0.5 * strength, now); ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
  n.connect(f).connect(ng).connect(ctx.destination); n.start(now, Math.random() * 0.5, 0.14);
}

// Dauergeräusche: Giessen (gluckern) und Brenner (zischen)
const loops = {};
export function loopStart(kind) {
  if (muted || !ctx || loops[kind]) return;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(), g = ctx.createGain(); g.gain.value = 0;
  if (kind === 'pour') { f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 3; }
  else { f.type = 'highpass'; f.frequency.value = 1800; }
  src.connect(f).connect(g).connect(ctx.destination);
  src.start();
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  if (kind === 'pour') { lfo.frequency.value = 7; lg.gain.value = 350; lfo.connect(lg).connect(f.frequency); lfo.start(); }
  g.gain.setTargetAtTime(kind === 'pour' ? 0.16 : 0.07, ctx.currentTime, 0.05);
  loops[kind] = { src, g, lfo: kind === 'pour' ? lfo : null };
}
export function loopStop(kind) {
  const l = loops[kind]; if (!l) return;
  l.g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  setTimeout(() => { try { l.src.stop(); l.lfo?.stop(); } catch { /* egal */ } }, 250);
  delete loops[kind];
}
