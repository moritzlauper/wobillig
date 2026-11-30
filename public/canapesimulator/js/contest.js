// Wettbewerb: alle 3 Tage eine Runde. Jede Person reicht ein Canapé ein, alle anderen wischen.
// Gemeinsamer Speicher über window.claude (geteiltes Claude-Artefakt). Ohne ihn bleibt der Wettbewerb aus.
import { formatWhen } from './share.js';

export const ROUND_MS = 3 * 24 * 3600 * 1000;
export const EPOCH = Date.UTC(2026, 10, 27, 23, 0, 0); // Samstag, 28. November 2026, 00:00 in Zürich
export const roundOf = (t = Date.now()) => Math.floor((t - EPOCH) / ROUND_MS);
export const roundEnd = (r) => EPOCH + (r + 1) * ROUND_MS;
export const roundLabel = (r) => `Runde ${r + 1}`;

export function untilText(ms) {
  const m = Math.max(0, Math.round(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d) return `${d} ${d === 1 ? 'Tag' : 'Tagen'} ${h} Std.`;
  if (h) return `${h} Std. ${mm} Min.`;
  return `${mm} Min.`;
}

export class Contest {
  constructor(db, user, me, canWrite) {
    Object.assign(this, { db, user, me, canWrite });
    this.subs = new Map(); this.votes = new Map(); this.hall = [];
    this.listeners = new Set(); this.queue = Promise.resolve(); this.ready = { subs: false, votes: false, hall: false };
    this.names = {};
  }
  static async connect() {
    const c = window.claude;
    if (!c || typeof c.use !== 'function') return null;
    const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
    if (!db || !user) return null;
    const me = await user.id();
    if (!me) return null;
    let canWrite = null;
    try { canWrite = await user.can('data.write'); } catch { canWrite = null; }
    const k = new Contest(db, user, me, canWrite);
    k.listen();
    return k;
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const f of this.listeners) f(this); }
  listen() {
    const fail = (what) => (e) => { console.warn('Wettbewerb', what, e); this.error = e; this.emit(); };
    this.db.collection('subs').onSnapshot((s) => { this.subs = new Map(s.docs.map((d) => [d.id, d.data()])); this.ready.subs = true; this.ownNames(); this.refreshNames(); this.emit(); this.settle(); }, fail('subs'));
    this.db.collection('votes').onSnapshot((s) => { this.votes = new Map(s.docs.map((d) => [d.id, d.data()])); this.ready.votes = true; this.emit(); this.settle(); }, fail('votes'));
    this.db.collection('hall').orderBy('round', 'desc').limit(30).onSnapshot((s) => { this.hall = s.docs.map((d) => d.data()).filter((h) => !h.empty); this.hallIds = new Set(s.docs.map((d) => d.id)); this.ready.hall = true; this.refreshNames(); this.emit(); this.settle(); }, fail('hall'));
  }
  async refreshNames() {
    const ids = new Set([...this.subs.keys(), ...this.hall.map((h) => h.author)]);
    try {
      const ps = await this.user.profiles([...ids]);
      for (const id of ids) this.names[id] = (ps && ps[id] && ps[id].name) || '';
      this.ownNames();
      this.emit();
    } catch { /* Namen sind optional */ }
  }
  // selbst angegebene Namen gehen dem Profilnamen vor
  ownNames() { for (const [id, d] of this.subs) if (d.name) this.names[id] = d.name; for (const h of this.hall) if (h.name) this.names[h.author] = h.name; }
  name(id) { return id === this.me ? 'Du' : (this.names[id] || 'Jemand'); }
  get round() { return roundOf(); }
  entries(r = this.round) {
    return [...this.subs.entries()].filter(([, d]) => d.round === r).map(([id, d]) => ({ author: id, ...d })).sort((a, b) => a.ts - b.ts);
  }
  myVotes(r = this.round) { return (this.votes.get(this.me) || {})[String(r)] || {}; }
  tally(r = this.round) {
    const t = {};
    for (const [voter, all] of this.votes) {
      const v = all[String(r)]; if (!v) continue;
      for (const [author, val] of Object.entries(v)) {
        if (author === voter) continue;
        t[author] = t[author] || { likes: 0, nopes: 0 };
        if (val > 0) t[author].likes++; else t[author].nopes++;
      }
    }
    return t;
  }
  ranking(r = this.round) {
    const t = this.tally(r);
    return this.entries(r).map((e) => ({ ...e, likes: t[e.author]?.likes || 0, nopes: t[e.author]?.nopes || 0 }))
      .map((e) => ({ ...e, score: e.likes - e.nopes }))
      .sort((a, b) => b.score - a.score || b.likes - a.likes || a.ts - b.ts);
  }
  deck() {
    const mine = this.myVotes();
    return this.entries().filter((e) => e.author !== this.me && mine[e.author] === undefined);
  }
  mine() { const d = this.subs.get(this.me); return d && d.round === this.round ? d : null; }
  write(fn) { this.queue = this.queue.then(fn, fn); return this.queue; }
  submit(entry) {
    return this.write(async () => {
      const prev = this.subs.get(this.me), r = this.round;
      if (prev && prev.round === r) throw Object.assign(new Error('schon eingereicht'), { code: 'already' });
      if (prev && prev.round < r) await this.db.doc(`subs/${this.me}/r/${prev.round}`).set(prev);
      await this.db.doc(`subs/${this.me}`).set({ ...entry, round: r, ts: Date.now() });
    });
  }
  vote(author, val) {
    return this.write(async () => {
      const r = this.round, all = { ...(this.votes.get(this.me) || {}) };
      for (const k of Object.keys(all)) if (+k < r - 3) delete all[k];
      all[String(r)] = { ...(all[String(r)] || {}), [author]: val };
      this.votes.set(this.me, all);
      this.emit();
      await this.db.doc(`votes/${this.me}`).set(all);
    });
  }
  // Abgelaufene Runde auswerten und den Sieger in die Ruhmeshalle schreiben (macht, wer zuerst vorbeischaut)
  async settle() {
    if (!this.ready.subs || !this.ready.votes || !this.ready.hall || this.settling || this.canWrite === false) return;
    const r = this.round - 1;
    if (r < 0 || this.hallIds.has(String(r))) return;
    this.settling = true;
    try {
      const entries = [];
      for (const [id, d] of this.subs) {
        if (d.round === r) entries.push({ author: id, ...d });
        else if (d.round > r) { const s = await this.db.doc(`subs/${id}/r/${r}`).get(); if (s.exists) entries.push({ author: id, ...s.data() }); }
      }
      const t = this.tally(r);
      const ranked = entries.map((e) => ({ ...e, likes: t[e.author]?.likes || 0, nopes: t[e.author]?.nopes || 0 }))
        .map((e) => ({ ...e, score: e.likes - e.nopes }))
        .sort((a, b) => b.score - a.score || b.likes - a.likes || a.ts - b.ts);
      const w = ranked[0];
      await this.db.doc(`hall/${r}`).set(w ? { round: r, author: w.author, score: w.score, likes: w.likes, nopes: w.nopes, photo: w.photo, code: w.code, name: w.name || '', title: w.title || '', setting: w.setting || '', verdict: w.verdict || '', ts: w.ts, count: ranked.length } : { round: r, empty: true });
    } catch (e) { console.warn('Auswertung', e); }
    finally { this.settling = false; }
  }
}

// Wettbewerb über die eigene API-Route von wobillig.ch (/api/canape). Die Person erkennt der Server am Browser-Cookie.
export class ApiContest {
  constructor(data) {
    this.listeners = new Set(); this.needsName = true; this.needsTitle = true; this.canWrite = true; this.me = 'ich';
    this.apply(data);
  }
  static async connect() {
    try {
      const r = await fetch('/api/canape', { credentials: 'same-origin', headers: { accept: 'application/json' } });
      if (!r.ok) return null;
      const d = await r.json();
      if (!d || !d.enabled) return null;
      const k = new ApiContest(d);
      setInterval(() => { if (document.visibilityState === 'visible') k.refresh(); }, 30000);
      return k;
    } catch { return null; }
  }
  apply(d) {
    this.serverRound = d.round;
    this.list = d.entries || [];
    this.hall = (d.hall || []).map((h) => ({ ...h, author: 'ruhm-' + h.round }));
    this.names = {};
    for (const e of this.list) this.names[e.id] = e.name;
    for (const h of this.hall) this.names[h.author] = h.name;
  }
  async refresh() {
    try { const r = await fetch('/api/canape', { credentials: 'same-origin' }); if (r.ok) { this.apply(await r.json()); this.emit(); } } catch { /* später nochmals */ }
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const f of this.listeners) f(this); }
  get round() { return this.serverRound; }
  name(id) { const e = this.list.find((x) => x.id === id); return e?.mine ? 'Du' : (this.names[id] || 'Anonym'); }
  entries() { return this.list.map((e) => ({ ...e, author: e.id })).sort((a, b) => a.ts - b.ts); }
  ranking() { return this.entries().sort((a, b) => b.score - a.score || b.likes - a.likes || a.ts - b.ts); }
  deck() { return this.entries().filter((e) => !e.mine && e.myVote == null); }
  mine() { return this.list.find((e) => e.mine) || null; }
  async post(body) {
    const r = await fetch('/api/canape', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Fehler'), { code: d.code || String(r.status), serverMessage: d.error });
    this.apply(d); this.emit();
    return d;
  }
  vote(author, val) {
    const e = this.list.find((x) => x.id === author);
    if (e) e.myVote = val;
    this.emit();
    return this.post({ action: 'vote', entry: author, value: val });
  }
  submit(entry) { return this.post({ action: 'submit', ...entry }); }
}

// ---------- Oberfläche ----------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export function mountContestUI(root, { getContest, openCode, toast }) {
  const head = root.querySelector('#contestRound');
  const status = root.querySelector('#contestStatus');
  const deckEl = root.querySelector('#deck');
  const deckEmpty = root.querySelector('#deckEmpty');
  const btnNo = root.querySelector('#btn-nope');
  const btnYes = root.querySelector('#btn-yum');
  const rankEl = root.querySelector('#ranking');
  const hallEl = root.querySelector('#hall');
  const offline = root.querySelector('#contestOffline');
  const online = root.querySelector('#contestOnline');
  let topCard = null, drag = null, busy = false;

  function render() {
    const k = getContest();
    offline.hidden = !!k; online.hidden = !k;
    if (!k) return;
    const r = k.round;
    head.textContent = `${roundLabel(r)} · endet in ${untilText(roundEnd(r) - Date.now())}`;
    const mine = k.mine(), rank = k.ranking();
    if (k.canWrite === false) status.textContent = 'Du kannst zuschauen. Abstimmen und Einreichen dürfen nur Personen mit Bearbeitungsrechten.';
    else if (mine) { const me = rank.find((e) => e.author === k.me || e.mine); status.textContent = `Dein Canapé ist dabei: ${me?.likes || 0}-mal lecker, ${me?.nopes || 0}-mal nein.`; }
    else status.textContent = 'Du hast in dieser Runde noch nichts eingereicht. Belege ein Canapé, drück auf den roten Knopf und reiche das Foto ein.';
    renderDeck(k);
    rankEl.innerHTML = '';
    if (!rank.length) rankEl.append(el('p', 'note', 'Noch keine Einreichungen in dieser Runde.'));
    rank.forEach((e, i) => {
      const row = el('button', 'rank-row'); row.type = 'button';
      const img = el('img'); img.src = e.photo; img.alt = '';
      const info = el('span', 'rank-info');
      info.append(el('span', 'rank-name', `${i + 1}. ${e.title || 'Ohne Namen'}`), el('span', 'rank-meta', `von ${k.name(e.author)} · ${e.likes} lecker · ${e.nopes} nein`));
      const sc = el('span', 'rank-score', (e.score > 0 ? '+' : '') + e.score);
      row.append(img, info, sc);
      row.addEventListener('click', () => openCode(e.code));
      rankEl.append(row);
    });
    hallEl.innerHTML = '';
    if (!k.hall.length) hallEl.append(el('p', 'note', 'Noch keine abgeschlossene Runde. Die erste Siegerin oder der erste Sieger steht nach Ablauf dieser Runde hier.'));
    for (const h of k.hall) {
      const a = el('button', 'tile'); a.type = 'button';
      const img = el('img'); img.src = h.photo; img.alt = `Sieger ${roundLabel(h.round)}`;
      a.append(img, el('span', 'nr', roundLabel(h.round)), el('span', 'when', `${h.title ? `«${h.title}» · ` : ''}${k.name(h.author)} · ${h.score > 0 ? '+' : ''}${h.score} · ${h.count} dabei`));
      a.addEventListener('click', () => openCode(h.code));
      hallEl.append(a);
    }
  }

  function renderDeck(k) {
    const deck = k.deck();
    const ids = deck.slice(0, 3).map((e) => e.author).join('|');
    const writable = k.canWrite !== false;
    btnNo.disabled = btnYes.disabled = !deck.length || !writable;
    deckEmpty.hidden = !!deck.length;
    deckEmpty.textContent = k.entries().filter((e) => e.author !== k.me).length
      ? 'Du hast alles bewertet. Schau später wieder rein.'
      : 'Noch nichts zum Bewerten da. Sobald andere einreichen, landen ihre Canapés hier.';
    if (deckEl.dataset.ids === ids) return;
    deckEl.dataset.ids = ids;
    deckEl.querySelectorAll('.swipe').forEach((c) => c.remove());
    deck.slice(0, 3).reverse().forEach((e, i, arr) => {
      const c = el('div', 'swipe');
      c.dataset.author = e.author;
      const img = el('img'); img.src = e.photo; img.alt = 'Canapé zum Bewerten'; img.draggable = false;
      const cap = el('div', 'swipe-cap');
      cap.append(el('span', 'swipe-name', e.title || 'Ohne Namen'), el('span', 'swipe-meta', [`von ${k.name(e.author)}`, e.setting, formatWhen(e.ts)].filter(Boolean).join(' · ')));
      if (e.verdict) cap.append(el('span', 'swipe-verdict', `«${e.verdict}»`));
      const yes = el('span', 'stamp yes', 'LECKER'), no = el('span', 'stamp no', 'NEIN');
      c.append(img, cap, yes, no);
      c.style.setProperty('--depth', String(arr.length - 1 - i));
      deckEl.append(c);
    });
    topCard = deckEl.querySelector('.swipe:last-of-type');
    if (topCard && writable) attach(topCard);
  }

  function attach(c) {
    c.addEventListener('pointerdown', (e) => {
      if (busy) return;
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0 };
      c.setPointerCapture(e.pointerId); c.classList.add('dragging');
    });
    c.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.dx = e.clientX - drag.x; const dy = (e.clientY - drag.y) * 0.3;
      c.style.transform = `translate(${drag.dx}px, ${dy}px) rotate(${drag.dx * 0.06}deg)`;
      c.style.setProperty('--yes', String(Math.max(0, Math.min(1, drag.dx / 90))));
      c.style.setProperty('--no', String(Math.max(0, Math.min(1, -drag.dx / 90))));
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = drag.dx; drag = null; c.classList.remove('dragging');
      if (Math.abs(dx) > 90) decide(dx > 0 ? 1 : -1);
      else { c.style.transform = ''; c.style.setProperty('--yes', '0'); c.style.setProperty('--no', '0'); }
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  }

  async function decide(val) {
    const k = getContest(); if (!k || !topCard || busy) return;
    busy = true;
    const c = topCard, author = c.dataset.author;
    c.classList.add('fly');
    c.style.setProperty(val > 0 ? '--yes' : '--no', '1');
    c.style.transform = `translate(${val * window.innerWidth}px, -40px) rotate(${val * 30}deg)`;
    await new Promise((res) => setTimeout(res, 260));
    busy = false;
    try { await k.vote(author, val); }
    catch (e) { console.warn(e); toast('Die Bewertung wurde nicht gespeichert.'); }
  }
  btnNo.addEventListener('click', () => decide(-1));
  btnYes.addEventListener('click', () => decide(1));
  root.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); decide(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); decide(1); }
  });
  return { render };
}
