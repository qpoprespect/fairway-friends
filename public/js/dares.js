// 😈 Dares (multiplayer beer golf): J opens a panel — pick a friend and a dare; they get a popup to accept or chicken
// out (+1 stroke, also after 15 s). Right-now dares (beers, gag) happen as soon as they can; shot dares (eyes closed,
// putter) lock in for their next swing. The server keeps the book; when it's done the dare-er pays the target —
// each screen moves its own money.
import { addMoney } from './shop.js';

const $ = (id) => document.getElementById(id);
export const DARE_LIST = [
  ['gag', '🤮', 'Gag it up', 300],
  ['nobeer', '🚫', 'No beer next hole', 500],
  ['blackout', '💀', 'Black out right now', 1000],
  ['eyes', '😑', 'Hit your next shot with your eyes closed', 750],
  ['putter', '🏒', 'Hit your next shot with the putter', 600],
];
const BY = Object.fromEntries(DARE_LIST.map(([k, icon, label, amt]) => [k, { icon, label, amt, shot: k === 'eyes' || k === 'putter' }]));
const DID_KEY = 'ff.daresDid';

export class Dares {
  constructor(game) {
    this.game = game;
    this.book = {}; // target id -> open dare {id, from, to, kind, amt, accepted}
    this.sent = {}; // who's used their dare this hole
    this.deadline = 0; // my popup's countdown end (performance.now)
    this.to = null; this.kind = null;
    this.panel = $('dare-panel'); this.pop = $('dare-pop'); this.btn = $('hud-darebtn'); this.eyes = $('dare-eyes'); this.note = $('hud-dare-note');
    this.unsubs = [
      game.net.on('match', (m) => { const s = m.match; if (!s) return; this.book = { ...(s.dares || {}) }; this.sent = { ...(s.daresSent || {}) }; this.live = s; this._syncPop(); this._render(); }),
      game.net.on('dare', (d) => this._onDare(d)),
    ];
    this.onBtn = () => this.toggle();
    this.onPanel = (e) => this._click(e);
    this.onPop = (e) => { const b = e.target.closest('button'); if (b?.dataset.ans) this.answer(b.dataset.ans === 'yes'); };
    this.btn?.addEventListener('click', this.onBtn);
    this.panel?.addEventListener('click', this.onPanel);
    this.pop?.addEventListener('click', this.onPop);
  }

  get me() { return this.game.myId; }
  snap() { return this.live || this.game.snap; }
  money() { return Math.max(0, Math.round(this.game.app.profile.money || 0)); }
  /** Dares are on in multiplayer beer golf while the hole is being played. */
  on() { const s = this.snap(); return !!(s && s.beer && s.state === 'playing' && s.mode !== 'race' && (s.order || []).length > 1 && !s.dead?.[this.me]); }
  canSend() { return this.on() && !this.sent[this.me]; }
  mine() { return this.book[this.me] || null; }
  /** An accepted shot dare waiting for my next swing ('eyes' / 'putter'), or null. */
  lock() { const d = this.mine(); return d?.accepted && BY[d.kind]?.shot ? d.kind : null; }
  clubLocked(c) { return this.lock() === 'putter' && c !== 'putter'; }

  /** Why `pid` can't be dared right now ('' = they can). */
  _why(pid, kind) {
    const s = this.snap();
    if (s.dead?.[pid] || s.out?.[pid] || this.game.beer?.deadOf?.[pid]) return 'out cold';
    if (this.book[pid]) return 'already dared';
    if (s.turn === pid && (s.shotInProgress || (this.game.playback && this.game.playback.pid === pid))) return 'mid-swing';
    if (kind && BY[kind].shot && s.balls?.[pid]?.done) return 'done this hole';
    if (kind === 'nobeer' && s.schedule && s.holeNum + 1 >= s.schedule.length) return 'on the last hole';
    return '';
  }

  toggle(show) {
    if (!this.panel) return;
    const want = show ?? this.panel.classList.contains('hidden');
    if (want) {
      if (!this.on()) { this.game.flash('😈 Dares are for multiplayer beer golf, mid-hole', ''); return; }
      if (this.sent[this.me]) { this.game.flash('😈 You\'ve used your dare this hole', ''); return; }
    }
    this.panel.classList.toggle('hidden', !want);
    this._html = null;
    this._render();
  }

  _click(e) {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.pid) this.to = t.dataset.pid;
    if (t.dataset.kind) this.kind = t.dataset.kind;
    if (t.dataset.act === 'close') { this.toggle(false); return; }
    if (t.dataset.act === 'send') {
      const d = BY[this.kind];
      if (!this.canSend()) { this.game.flash('😈 Can\'t dare right now', 'bad'); this.toggle(false); return; }
      if (!this.to || !d) { this.game.flash('Pick a friend and a dare', 'bad'); return; }
      if (d.amt > this.money()) { this.game.flash(`💸 You only have $${this.money()} — can't back that dare`, 'bad'); return; }
      const why = this._why(this.to, this.kind);
      if (why) { this.game.flash(`😈 ${this.game.playerName(this.to)} is ${why}`, 'bad'); return; }
      this.game.net.send({ t: 'dare', to: this.to, kind: this.kind });
      this.game.app.audio.click?.();
      this.toggle(false);
      return;
    }
    this._html = null;
    this._render();
  }

  answer(yes) {
    const d = this.mine();
    if (!d || d.accepted) return;
    this.game.net.send({ t: 'dareAnswer', accept: !!yes });
    this.pop?.classList.add('hidden');
    this.deadline = 0;
  }

  _onDare(d) {
    const g = this.game, me = this.me;
    if (d.ev === 'new') { this.book[d.to] = d; this.sent[d.from] = true; }
    else if (d.ev === 'accepted') this.book[d.to] = d;
    else delete this.book[d.to];
    if (d.ev === 'new' && d.from === me) g.flash(`😈 Dare sent to ${g.playerName(d.to)}`, '');
    if (d.ev === 'accepted' && d.to === me) {
      const k = BY[d.kind];
      if (d.kind === 'eyes') g.flash('😑 Locked in: your next shot is blind', '');
      else if (d.kind === 'putter') g.flash('🏒 Locked in: putter only for your next shot', '');
      else g.flash(`${k.icon} Dare on! ${k.label}${this._canAct() ? '' : ' — as soon as you\'re free'}`, '');
    }
    if (d.ev === 'accepted' && d.from === me) g.flash(`😈 ${g.playerName(d.to)} took your dare`, '');
    if (d.ev === 'done') {
      if (d.to === me) { g.hl?.(50, `😈 ${g.playerName(me)} took the dare: ${BY[d.kind]?.label || 'dare'}`, { frames: 10 }); addMoney(g.app.profile, d.amt); g.flash(`😈 Dare done: +$${d.amt} from ${g.playerName(d.from)}!`, 'good'); g.app.audio.cheer?.(0.3); }
      if (d.from === me) { addMoney(g.app.profile, -d.amt); g.flash(`😈 ${g.playerName(d.to)} did it — you paid $${d.amt}`, 'bad'); }
    }
    if (d.ev === 'chicken') {
      g.showEmote?.(d.to, '🐔');
      if (d.to === me) g.flash('🐔 Chickened out: +1 stroke', 'bad');
      if (d.from === me || d.to === me) g.hl?.(35, `🐔 ${g.playerName(d.to)} chickened out of a dare`, { frames: 8 });
      if (d.from === me) g.flash(`🐔 ${g.playerName(d.to)} chickened out — you keep your $${d.amt}`, 'good');
    }
    if (d.ev === 'new' && d.to === me) this.deadline = performance.now() + (d.left || 15000);
    this._syncPop();
    this._render();
  }

  /** My popup: show while a dare to me is waiting for an answer. */
  _syncPop() {
    const d = this.mine();
    if (!this.pop) return;
    if (!d || d.accepted) { this.pop.classList.add('hidden'); this.deadline = 0; return; }
    if (!this.deadline) this.deadline = performance.now() + (d.left ?? 15000);
    const k = BY[d.kind], g = this.game;
    this.pop.innerHTML = `<div class="dare-title">😈 ${esc(g.playerName(d.from))} dares you:</div>
      <div class="dare-what">${k.icon} ${esc(k.label)}</div>
      <div class="dare-go"><button class="primary" data-ans="yes">Accept (+$${d.amt})</button><button class="ghost" data-ans="no">🐔 Chicken out (+1 stroke)</button></div>
      <div class="dare-timer"><i></i></div>`;
    this.pop.classList.remove('hidden');
    if (this._popId !== d.id) { this._popId = d.id; g.app.audio.click?.(); }
  }

  _render() {
    const g = this.game, s = this.snap();
    if (!s) return;
    if (this.btn) {
      const show = this.canSend();
      this.btn.classList.toggle('hidden', !show);
    }
    if (this.note) {
      const l = this.lock();
      const txt = l === 'eyes' ? '😑 Dare: next shot eyes closed' : l === 'putter' ? '🏒 Dare: next shot with the putter' : '';
      if (this.note._t !== txt) { this.note._t = txt; this.note.textContent = txt; }
      this.note.classList.toggle('hidden', !txt);
    }
    if (!this.panel || this.panel.classList.contains('hidden')) return;
    if (!this.canSend()) { this.panel.classList.add('hidden'); return; }
    const money = this.money();
    const friends = (s.order || []).filter((pid) => pid !== this.me);
    const html = `<div class="bet-title">😈 Dare a friend</div>
      <div class="bet-sub">If they do it, you pay them. If they chicken out, they take +1 stroke. One dare per hole — you have <b>$${money}</b>.</div>
      <div class="bet-players">${friends.map((pid) => { const why = this._why(pid); return `<button data-pid="${esc(pid)}" class="${this.to === pid ? 'on' : ''}" ${why ? 'disabled title="' + why + '"' : ''}><span class="dot" style="background:${g.playerColor(pid)}"></span>${esc(g.playerName(pid))}${why ? ` <small>(${why})</small>` : ''}</button>`; }).join('')}</div>
      <div class="dare-list">${DARE_LIST.map(([k, icon, label, amt]) => { const no = amt > money || (this.to && this._why(this.to, k)); return `<button data-kind="${k}" class="${this.kind === k ? 'on' : ''}" ${no ? 'disabled' : ''}>${icon} ${label} <b>$${amt}</b></button>`; }).join('')}</div>
      <div class="bet-go"><button class="primary" data-act="send" ${!this.to || !this.kind || BY[this.kind].amt > money || this._why(this.to, this.kind) ? 'disabled' : ''}>😈 Send dare</button><button class="ghost" data-act="close">Close</button></div>`;
    if (html !== this._html) { this._html = html; this.panel.innerHTML = html; }
  }

  /** Right-now dares wait until you're free (not at your ball / mid-swing / mid-chug), then happen. */
  _canAct() {
    const g = this.game, b = g.beer, ch = g.chars.get(this.me);
    if (!b || !ch || g.finished || b.dead || !g.snap || g.snap.state !== 'playing') return false;
    if (g.snap.roam && !g.roam?.teeDone()) return false;
    if (g.isMyTurn() || g._swinging() || (g.playback && g.playback.pid === this.me) || ch.state === 'address' || g.shotSent) return false;
    return !b.busy();
  }

  update() {
    const g = this.game;
    // popup countdown
    if (this.deadline && this.pop && !this.pop.classList.contains('hidden')) {
      const left = Math.max(0, this.deadline - performance.now());
      const bar = this.pop.querySelector('.dare-timer i');
      if (bar) bar.style.width = (left / 150) + '%';
      if (!left) { this.pop.classList.add('hidden'); this.deadline = 0; }
    }
    // an accepted right-now dare: do it as soon as we can (once, even across a refresh)
    const d = this.mine();
    if (d?.accepted && !BY[d.kind].shot && this._canAct()) {
      const did = loadDid();
      if (!did.includes(d.id)) {
        did.push(d.id); saveDid(did);
        const b = g.beer;
        if (d.kind === 'gag') { b._puke(this.me, false); g.net.send({ t: 'act', act: 'puke' }); g.flash('🤮 Gagged it up for the dare', ''); }
        else if (d.kind === 'blackout') { b._blackout(); g.flash('💀 Lights out for the dare', 'bad'); }
        else if (d.kind === 'nobeer') g.bigText?.('🚫 NO BEER NEXT HOLE', 'bad', 'dare accepted — stay dry for a whole hole');
      }
      if (!this._doneSent || this._doneSent !== d.id) { this._doneSent = d.id; setTimeout(() => g.net.send({ t: 'dareDone' }), d.kind === 'nobeer' ? 600 : 1500); }
    }
    // putter dare: the putter's in your hands for that shot
    if (this.lock() === 'putter' && g.isMyTurn() && g.aim.club !== 'putter' && !g._swinging()) { g.aim.club = 'putter'; g.chars.get(this.me)?.setClub('putter'); g._refreshHud(); }
    // eyes-closed dare: black from the start of the swing until your ball stops
    const myPb = !!(g.playback && g.playback.pid === this.me);
    if (this.lock() === 'eyes' && (g._swinging() || myPb)) { if (!this.blind) this.blindAt = performance.now(); this.blind = true; this.blindPb = myPb; }
    if (this.blind && myPb) this.blindPb = true;
    if (this.blind && !g._swinging() && !myPb && (this.blindPb || !g.shotSent)) this.blind = false; // ball stopped (or swing cancelled)
    if (this.blind && !g._swinging() && !myPb && performance.now() - (this.blindAt || 0) > 15000) this.blind = false; // (safety: the shot got lost)
    if (this.eyes) this.eyes.classList.toggle('on', !!this.blind);
    if (this.panel && !this.panel.classList.contains('hidden') && !this.canSend()) this.panel.classList.add('hidden');
    if (this.btn && this.canSend() === this.btn.classList.contains('hidden')) this._render();
  }

  dispose() {
    for (const u of this.unsubs) u();
    this.btn?.removeEventListener('click', this.onBtn);
    this.panel?.removeEventListener('click', this.onPanel);
    this.pop?.removeEventListener('click', this.onPop);
    for (const el of [this.panel, this.pop, this.btn, this.note]) el?.classList.add('hidden');
    this.eyes?.classList.remove('on');
  }
}

function loadDid() { try { const a = JSON.parse(sessionStorage.getItem(DID_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function saveDid(a) { try { sessionStorage.setItem(DID_KEY, JSON.stringify(a.slice(-30))); } catch {} }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
