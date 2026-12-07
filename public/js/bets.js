// 💰 Bets on the hole: from the start of each hole until the first tee shot, anyone can put $50-$500 on who
// wins it (themselves included). The server keeps the book and settles it pari-mutuel at the end of the hole;
// money lives in your own profile, so this screen applies your win / loss once (remembered across refreshes).
import { addMoney } from './shop.js';

const $ = (id) => document.getElementById(id);
const AMOUNTS = [50, 100, 250, 500];
const PAID_KEY = 'ff.betsPaid';

export class Bets {
  constructor(game) {
    this.game = game;
    this.live = null; // newest match snapshot straight off the wire (betting is short: don't wait behind replays)
    this.pick = null;
    this.amt = 100;
    this.unsub = game.net.on('match', (m) => { if (m.match) { this.live = m.match; this._render(); } });
    this.panel = $('bet-panel');
    this.btn = $('hud-betbtn');
    this.onBtn = () => this.toggle();
    this.btn?.addEventListener('click', this.onBtn);
    this.onPanel = (e) => this._click(e);
    this.panel?.addEventListener('click', this.onPanel);
  }

  money() { return Math.max(0, Math.round(this.game.app.profile.money || 0)); }
  open() { const s = this.live || this.game.snap; return !!(s && s.betsOpen && s.state === 'playing'); } // (solo with bots too)
  mine() { return (this.live || this.game.snap)?.bets?.[this.game.myId] || null; }

  toggle(show) {
    if (!this.panel) return;
    const want = show ?? this.panel.classList.contains('hidden');
    if (want && !this.open()) { this.game.flash('💰 Betting is only open before the first tee shot of a hole (2+ players)', ''); this.panel.classList.add('hidden'); return; }
    if (want) {
      const b = this.mine();
      this.pick = b?.on || this.pick;
      if (b) this.amt = b.amt;
      if (this.amt > this.money()) this.amt = AMOUNTS.filter((a) => a <= this.money()).pop() || 50;
    }
    this.panel.classList.toggle('hidden', !want);
    this._html = null;
    this._render();
  }

  _click(e) {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.pid) this.pick = t.dataset.pid;
    if (t.dataset.amt) this.amt = +t.dataset.amt;
    if (t.dataset.act === 'close') { this.toggle(false); return; }
    if (t.dataset.act === 'place') {
      if (!this.open()) { this.game.flash('💰 Too late — bets are closed', 'bad'); this.toggle(false); return; }
      if (!this.pick) { this.game.flash('Pick who you think wins the hole', 'bad'); return; }
      if (this.amt > this.money()) { this.game.flash(`💸 You only have $${this.money()}`, 'bad'); return; }
      this.game.net.send({ t: 'bet', on: this.pick, amt: this.amt });
      this.game.app.audio.click?.();
      this.toggle(false);
      return;
    }
    this._html = null;
    this._render();
  }

  /** The panel (when open), the HUD button and the little list of this hole's bets. */
  _render() {
    const g = this.game, s = this.live || g.snap;
    if (!s) return;
    const isOpen = this.open();
    if (this.btn) {
      const b = this.mine();
      const txt = b ? `💰 $${b.amt} on ${b.on === g.myId ? 'you' : esc(g.playerName(b.on))} <b>K</b>` : '💰 Bet <b>K</b>';
      if (this.btn._t !== txt) { this.btn._t = txt; this.btn.innerHTML = txt; }
      this.btn.classList.toggle('hidden', !isOpen);
    }
    const list = $('hud-bets');
    if (list) {
      const bets = Object.entries(s.bets || {});
      const html = bets.length && s.state === 'playing' ? `<div class="bets-head">💰 Bets${isOpen ? '' : ' (closed)'}</div>` + bets.map(([pid, b]) => `<div>${esc(g.playerName(pid))} → ${b.on === pid ? 'self' : esc(g.playerName(b.on))} <b>$${b.amt}</b></div>`).join('') : '';
      if (list._t !== html) { list._t = html; list.innerHTML = html; }
      list.classList.toggle('hidden', !html);
    }
    if (!this.panel || this.panel.classList.contains('hidden')) return;
    if (!isOpen) { this.panel.classList.add('hidden'); return; }
    const money = this.money(), dead = s.dead || {};
    const players = (s.order || []).filter((pid) => !dead[pid]);
    const html = `<div class="bet-title">💰 Who wins this hole?</div>
      <div class="bet-sub">Lowest score takes it (ties split). Everyone's stakes go in one pot, shared by whoever picked right. You have <b>$${money}</b>.</div>
      <div class="bet-players">${players.map((pid) => `<button data-pid="${esc(pid)}" class="${this.pick === pid ? 'on' : ''}"><span class="dot" style="background:${g.playerColor(pid)}"></span>${pid === g.myId ? 'Me' : esc(g.playerName(pid))}</button>`).join('')}</div>
      <div class="bet-amts">${AMOUNTS.map((a) => `<button data-amt="${a}" class="${this.amt === a ? 'on' : ''}" ${a > money ? 'disabled' : ''}>$${a}</button>`).join('')}</div>
      <div class="bet-go"><button class="primary" data-act="place" ${!this.pick || this.amt > money ? 'disabled' : ''}>${this.mine() ? 'Change bet' : 'Place bet'}</button><button class="ghost" data-act="close">Close</button></div>`;
    if (html !== this._html) { this._html = html; this.panel.innerHTML = html; }
  }

  update() {
    // pay out finished holes once this screen has caught up to them (and only once, even after a refresh)
    const s = this.game.snap;
    if (s?.betResults && s.id) {
      for (const [h, r] of Object.entries(s.betResults)) {
        const d = r.deltas?.[this.game.myId];
        if (d === undefined) continue;
        const key = s.id + ':' + h;
        if (this._done?.has(key)) continue;
        (this._done ||= new Set()).add(key);
        const paid = loadPaid();
        if (paid.includes(key)) continue;
        paid.push(key); savePaid(paid);
        if (d) addMoney(this.game.app.profile, d);
        const who = r.winners?.map((pid) => (pid === this.game.myId ? 'you' : this.game.playerName(pid))).join(' & ');
        if (r.refund) this.game.flash(`💰 Nobody picked the winner — your bet's refunded`, '');
        else if (d > 0) { this.game.flash(`💰 Won $${d} on ${who}!`, 'good'); this.game.app.audio.cheer?.(0.3); }
        else if (!d) this.game.flash(`💰 Everyone backed ${who} — you get your $ back`, '');
        else this.game.flash(`💸 Lost $${-d} — ${who} won the hole`, 'bad');
      }
    }
    if (!this.open() && this.panel && !this.panel.classList.contains('hidden')) this.panel.classList.add('hidden');
    if (this.btn && !this.open() !== this.btn.classList.contains('hidden')) this._render();
  }

  dispose() {
    this.unsub?.();
    this.btn?.removeEventListener('click', this.onBtn);
    this.panel?.removeEventListener('click', this.onPanel);
    this.panel?.classList.add('hidden');
    if (this.panel) this.panel.innerHTML = '';
    this.btn?.classList.add('hidden');
    $('hud-bets')?.classList.add('hidden');
  }
}

function loadPaid() { try { const a = JSON.parse(localStorage.getItem(PAID_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function savePaid(a) { try { localStorage.setItem(PAID_KEY, JSON.stringify(a.slice(-60))); } catch {} }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
