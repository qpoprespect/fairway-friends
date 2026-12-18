// Menu screens, lobby, customization, settings, pause & results UI.
import { COURSES, COURSE_MAP } from '/shared/courses.js';
import { itemArt, portrait, shopArt } from './itemart.js';
import { exportSave, importSave } from './save.js';
import { BODY_TYPES } from './human.js';
import { CATALOG, SHIRT_COLORS, PANTS_COLORS, HAT_COLORS, PLAYER_COLORS, isUnlocked, saveProfile, saveSettings, xpForLevel, fmtToPar, WEIGHTS, weightOf, randomName } from './cosmetics.js';
import { escapeHtml, renderScorecard } from './game.js';
import { SHOP_ITEMS, buy, equip, owns, equipped, count } from './shop.js';
import { spin, BETS, randomSymbol } from './slots.js';
import { spinRoulette } from './roulette.js';
import { badgeOf, rankForLevel, nextRank, RANKS, ACHIEVEMENTS, achProgress, progress, rankById } from './progress.js';
import { seasonRows, seasonName, STATS } from './season.js';

const $ = (id) => document.getElementById(id);
const COURSE_ART = {
  tropical: 'linear-gradient(160deg,#2b86e3 0%,#7fd7ff 45%,#3fd6d0 62%,#f4e7c0 75%,#5cbf3a 100%)',
  mountain: 'linear-gradient(170deg,#3c78c9 0%,#dbe8f2 40%,#7d7a76 55%,#3d7f2a 75%,#5aae3c 100%)',
  desert: 'linear-gradient(170deg,#2f7fd6 0%,#f6dcb8 42%,#d48a52 58%,#ddb27a 75%,#7cbf45 100%)',
  country: 'linear-gradient(170deg,#4a8fe0 0%,#dceefa 42%,#3e8a2b 60%,#5fba3e 80%,#73d050 100%)',
  night: 'linear-gradient(170deg,#050a1f 0%,#1b2a52 45%,#22561f 70%,#3f9a3a 100%)',
  mini: 'linear-gradient(160deg,#ff4f81 0%,#ffb020 35%,#3fa9ff 65%,#2fb85a 100%)',
};
const COURSE_ICON = { tropical: '🏝️', mountain: '🏔️', desert: '🏜️', country: '🌳', night: '🌙', mini: '🎡' };
const MODE_NAMES = { friends: 'Standard', quick: 'Quick Match', tournament: 'Tournament', practice: 'Practice', mini: 'Mini Golf' };
const HOLES_NAMES = { short: 'Quick (3 holes)', front: 'Standard', full: 'Full course' };

export class UI {
  constructor(app) {
    this.app = app;
    this.stack = [];
    this.current = null;
    this._bindStatic();
    this._renderProfileChip();
    document.addEventListener('click', (e) => {
      const b = e.target.closest('button, .card, .item');
      if (b && !b.disabled) app.audio.click();
    }, true);
    document.addEventListener('pointerover', (e) => { if (e.target.closest?.('button:not(:disabled), .card')) app.audio.hover(); });
  }

  show(id, push = true) {
    if (this.current && push) this.stack.push(this.current);
    for (const el of document.querySelectorAll('.screen')) el.classList.toggle('active', el.id === id);
    this.current = id;
    this.app.onScreen(id);
    if (id === 'scr-lobby' && this.app.lobby) this.renderLobby(this.app.lobby); // catch up on anything that changed while away
  }
  back() {
    // Settings opened from the in-game menu: back goes to that menu (it used to drop you on the main menu, mid-match)
    if (this.current === 'scr-settings' && this.settingsInGame && this.app.game) {
      this.settingsInGame = false;
      $('scr-settings').classList.remove('active');
      this.current = null;
      this.app.audio.back();
      this.openPause();
      return;
    }
    const prev = this.stack.pop() || 'scr-title';
    this.app.audio.back();
    this.show(prev, false);
  }
  hideAll() {
    for (const el of document.querySelectorAll('.screen')) el.classList.remove('active');
    this.current = null;
    this.stack = [];
  }

  toast(msg, kind = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = msg;
    $('toasts').appendChild(d);
    if (kind === 'error') this.app.audio.error();
    setTimeout(() => d.classList.add('out'), 3200);
    setTimeout(() => d.remove(), 3800);
  }

  modal(title, body, buttons) {
    const m = $('modal');
    m.querySelector('.modal-title').textContent = title;
    m.querySelector('.modal-body').innerHTML = body;
    const bb = m.querySelector('.modal-buttons');
    bb.innerHTML = '';
    for (const [label, fn, cls] of buttons) {
      const b = document.createElement('button');
      b.className = 'btn ' + (cls || '');
      b.textContent = label;
      b.onclick = () => { m.classList.add('hidden'); fn && fn(); };
      bb.appendChild(b);
    }
    m.classList.remove('hidden');
  }

  _bindStatic() {
    const app = this.app;
    document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => this.back()));
    document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.goto;
      if (id === 'scr-custom') this.openCustomize();
      else if (id === 'scr-settings') this.openSettings();
      else if (id === 'scr-shop') this.openShop();
      else if (id === 'scr-club') this.openClub();
      else if (id === 'scr-play' || id === 'scr-friends') app.tutorial ? app.tutorial.maybeFirst(() => this.show(id)) : this.show(id);
      else this.show(id);
    }));
    // play modes
    $('mode-beer').onclick = () => this.modal('🍺 Fun Golf', '<p>Real courses, golf carts and a cooler of beer. Press B to slam one any time — you hit further, but your aim drifts and you stumble around. Lowest score still wins!</p>', [
      ['Host for Friends', () => app.createLobby({ mode: 'friends', courseId: 'country', holes: 'front', beer: true }), 'primary'],
      ['Play Solo', () => this.pickCourse({ title: 'Fun Golf', subtitle: 'Pick a course. Press B to slam a beer any time after tee-off.', mini: false, cta: 'Start', bots: true, onPick: (courseId, holes, _h, bots) => app.startLocal({ mode: 'friends', courseId, holes, beer: true, bots }) })],
      ['Cancel', null, 'ghost'],
    ]);
    $('mode-race').onclick = () => this.modal('🚗 Driving', '<p>No golf, just the race home. Everyone starts drunk, the roads are dark and full of traffic. First one home wins — crash and you die.</p>', [
      ['Play Solo', () => app.startLocal({ mode: 'race', courseId: 'country', holes: 'short' }), 'primary'],
      ['Host for Friends', () => app.createLobby({ mode: 'race', courseId: 'country', holes: 'short' })],
      ['Cancel', null, 'ghost'],
    ]);
    $('mode-mini').onclick = () => this.modal('Mini Golf', '<p>Crazy Putt Park: 9 holes of windmills, spinners, bumpers and portals.</p>', [
      ['Play Solo', () => app.startLocal({ mode: 'mini', courseId: 'mini', holes: 'front' }), 'primary'],
      ['Host for Friends', () => app.createLobby({ mode: 'mini', courseId: 'mini', holes: 'front' })],
      ['Cancel', null, 'ghost'],
    ]);
    // friends
    $('btn-create').onclick = () => this.modal('Host a Lobby', '<p>What are we playing?</p>', [
      ['🍺 Fun Golf', () => app.createLobby({ mode: 'friends', courseId: 'country', holes: 'front', beer: true }), 'primary'],
      ['🎡 Mini Golf', () => app.createLobby({ mode: 'mini', courseId: 'mini', holes: 'front' })],
      ['🚗 Driving', () => app.createLobby({ mode: 'race', courseId: 'country', holes: 'short' })],
      ['Cancel', null, 'ghost'],
    ]);
    const joinInput = $('join-code');
    joinInput.addEventListener('input', () => { joinInput.value = joinInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
    joinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
    $('btn-join').onclick = () => {
      const code = joinInput.value.trim();
      if (code.length < 4) { this.toast('Enter the 5-letter room code from your friend', 'error'); return; }
      app.joinLobby(code);
    };
    // desktop (Steam) build only: Quit button and a full-screen toggle
    const desk = window.bbDesktop;
    if (desk) {
      $('menu-quit').classList.remove('hidden');
      $('menu-quit').onclick = () => desk.quit();
      $('set-fs-row').classList.remove('hidden');
      const fs = $('set-fs');
      const sync = () => desk.isFullscreen().then((on) => { fs.checked = on; }).catch(() => {});
      fs.onchange = () => desk.setFullscreen(fs.checked);
      window.addEventListener('resize', sync); sync();
    }
    // lobby
    $('lobby-copy').onclick = () => this._copy(app.lobby?.code || '');
    $('lobby-link').onclick = () => this._copy(`${window.bbDesktop?.web || location.origin}/?join=${app.lobby?.code || ''}`);
    $('lobby-start').onclick = () => app.net?.send({ t: 'start' });
    $('lobby-leave').onclick = () => app.leaveLobby();
    $('lobby-course').onclick = () => {
      if (!this.isHost()) return;
      this.pickCourse({ title: 'Choose a Course', mini: true, cta: 'Select', holesValue: app.lobby.settings.holes, onPick: (courseId, holes) => { app.net.send({ t: 'settings', settings: { courseId, holes, mode: courseId === 'mini' ? 'mini' : app.lobby.settings.mode === 'mini' ? 'friends' : app.lobby.settings.mode } }); this.show('scr-lobby', false); this.stack.pop(); } });
    };
    for (const id of ['lobby-mode', 'lobby-holes', 'lobby-clock', 'lobby-games']) {
      $(id).onchange = () => {
        const s = { mode: $('lobby-mode').value, holes: $('lobby-holes').value, shotClock: +$('lobby-clock').value, drinkGames: $('lobby-games').value === 'on' };
        if (s.mode === 'mini') s.courseId = 'mini';
        else if (app.lobby?.settings?.courseId === 'mini') s.courseId = 'country';
        else if (app.lobby.settings.courseId === 'mini') s.courseId = 'country';
        app.net.send({ t: 'settings', settings: s });
      };
    }
    const lchat = $('lobby-chat-input');
    lchat.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && lchat.value.trim()) { app.net.send({ t: 'chat', text: lchat.value.trim() }); lchat.value = ''; }
    });
    // pause
    $('pause-resume').onclick = () => this.closePause();
    $('pause-unstuck').onclick = () => { this.closePause(); app.game?.unstuck(); };
    $('pause-score').onclick = () => { if (app.game) { $('pause-scorecard').innerHTML = renderScorecard(app.game.snap, app.game.myId, (p) => app.game.playerColor(p)); $('pause-scorecard').classList.toggle('hidden'); } };
    // Esc in Settings opened mid-match: back to the in-game menu (even with a slider or dropdown focused)
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || !(this.settingsInGame && this.current === 'scr-settings' && this.app.game)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      document.activeElement?.blur?.();
      this.back();
    }, true);
    $('pause-settings').onclick = () => { $('scr-pause').classList.remove('active'); this.openSettings(true); }; // (game stays paused underneath)
    $('pause-help').onclick = () => app.tutorial?.open();
    $('menu-howto').onclick = () => app.tutorial?.open();
    $('pause-leave').onclick = () => this.modal('Leave match?', '<p>You will leave the match. Your friends can keep playing.</p>', [['Leave', () => { this.closePause(); app.leaveMatch(); }, 'danger'], ['Stay', null, 'ghost']]);
    // results
    $('res-lobby').onclick = () => app.backToLobby();
    $('res-again').onclick = () => app.playAgain();
    $('res-menu').onclick = () => app.toMenu();
    $('res-season').onclick = () => this.openClub('season');
    // title name
    $('profile-chip').onclick = () => this.openCustomize();
  }

  _copy(text) {
    navigator.clipboard?.writeText(text).then(() => this.toast('Copied to clipboard!', 'ok'), () => this.toast(text));
  }

  // ---------------------------------------------------------------- Pro Shop
  openShop() {
    this.show('scr-shop');
    this._renderShop();
    if (!this._slotsBound) this._bindSlots();
  }

  _renderShop() {
    const p = this.app.profile;
    $('shop-money').textContent = `$${p.money}`;
    this._renderProfileChip();
    const sections = [['beer', '🍺 Beer', 'What your B button shotguns'], ['zyn', '🟢 Pillow Pouches', 'Press Z mid-round to pop one'], ['recovery', '🧃 Recovery', 'Press P mid-round to cure a hangover'], ['shots', '🔥 Shots', 'Press L mid-round to take one'], ['life', '😇 Lifesavers', 'Saves you from dying on the coin flip (once each)'], ['trip', '🍄 Mushrooms', 'Press M mid-round to trip'], ['cart', '🛺 Golf Carts', 'Your ride between shots'], ['party', '🎉 Party Gear', 'Buy once, keep forever']];
    $('shop-items').innerHTML = sections.map(([cat, title, sub]) => `<div class="shop-sec"><div class="shop-sec-head"><b>${title}</b><small>${sub}</small></div><div class="shop-grid">` +
      SHOP_ITEMS.filter((i) => i.cat === cat).map((it) => {
        const own = it.kind === 'equip' && owns(p, it.id), on = own && equipped(p, it.cat) === it.id;
        let btn;
        if (it.kind === 'tool' && owns(p, it.id)) btn = '<button class="btn small" disabled>Owned ✓</button>';
        else if (on) btn = '<button class="btn small" disabled>Equipped ✓</button>';
        else if (own) btn = `<button class="btn small" data-equip="${it.id}">Equip</button>`;
        else btn = `<button class="btn small primary" data-buy="${it.id}" ${p.money < it.price ? 'disabled' : ''}>${p.money < it.price ? `Need $${it.price - p.money} more` : `Buy $${it.price}`}</button>`;
        const have = it.kind === 'consumable' ? `<small class="have">You have ${count(p, it.id)}</small>` : '';
        return `<div class="shop-card ${on ? 'on' : ''}"><div class="shop-ico">${shopArt(it)}</div><div class="shop-info"><b>${escapeHtml(it.name)}</b><small>${escapeHtml(it.desc)}</small>${have}</div><div class="shop-act">${it.price ? `<span class="price">$${it.price}</span>` : '<span class="price">free</span>'}${btn}</div></div>`;
      }).join('') + '</div></div>').join('');
    $('shop-items').querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => {
      const r = buy(p, b.dataset.buy);
      this.toast(r.msg, r.ok ? 'ok' : 'error');
      if (r.ok) { this.app.audio.click?.(); this._syncGear(); }
      this._renderShop();
    }));
    $('shop-items').querySelectorAll('[data-equip]').forEach((b) => b.addEventListener('click', () => {
      if (equip(p, b.dataset.equip)) this._syncGear();
      this._renderShop();
    }));
    this._renderBets();
  }

  /** Friends' games see your gear (e.g. your Monster Cart). */
  _syncGear() {
    const app = this.app;
    if (app.online?.status === 'online') app.online.send({ t: 'profile', name: app.profile.name, cosmetics: app.profile.cosmetics });
  }

  _renderBets() {
    const p = this.app.profile;
    if (!BETS.includes(this._bet)) this._bet = BETS[0];
    $('slots-bets').innerHTML = BETS.map((b) => `<button class="btn small ${b === this._bet ? 'primary' : ''}" data-bet="${b}" ${p.money < b ? 'disabled' : ''}>$${b}</button>`).join('');
    $('slots-bets').querySelectorAll('[data-bet]').forEach((b) => b.addEventListener('click', () => { this._bet = +b.dataset.bet; this._renderBets(); }));
    $('slots-spin').disabled = !!this._spinning || p.money < this._bet;
    this._renderRoulette();
  }

  _bindRoulette() {
    const p = () => this.app.profile;
    const input = $('rl-bet');
    const clamp = () => { const v = Math.max(1, Math.min(p().money || 0, Math.floor(+input.value || 0))); input.value = v || 1; return v; };
    $('rl-half').addEventListener('click', () => { input.value = Math.max(1, Math.floor((p().money || 0) / 2)); });
    $('rl-all').addEventListener('click', () => { input.value = Math.max(1, p().money || 0); });
    input.addEventListener('change', clamp);
    this._rlTurn = 0;
    const go = (pick) => {
      if (this._rlSpinning) return;
      const bet = Math.floor(+input.value || 0);
      const r = spinRoulette(p(), bet, pick);
      if (!r.ok) { this.toast(r.msg, 'error'); return; }
      this._rlSpinning = true;
      this._renderRoulette();
      $('rl-msg').textContent = `${pick === 'red' ? '🔴' : '⚫'} $${bet} on ${pick}… spinning`;
      $('rl-msg').className = 'slots-msg';
      $('shop-money').textContent = `$${p().money - (r.win ? bet : -bet)}`; // (the result shows once the ball lands)
      // land pocket r.slot (10° each, starting at the top) under the pointer, after a few full turns
      const base = Math.ceil(this._rlTurn / 360) * 360 + 360 * 5;
      this._rlTurn = base - (r.slot * 10 + 5) + (Math.random() * 6 - 3);
      $('rl-wheel').style.transform = `rotate(${this._rlTurn}deg)`;
      this.app.audio.click?.();
      setTimeout(() => {
        this._rlSpinning = false;
        $('rl-msg').textContent = r.msg;
        $('rl-msg').className = 'slots-msg ' + (r.win ? 'big' : 'lose');
        if (r.win) this.app.audio.cheer?.(0.4);
        this._renderShop();
      }, 4100);
    };
    $('rl-red').addEventListener('click', () => go('red'));
    $('rl-black').addEventListener('click', () => go('black'));
  }

  _renderRoulette() {
    const money = this.app.profile.money || 0;
    const off = !!this._rlSpinning || money < 1;
    for (const id of ['rl-red', 'rl-black', 'rl-half', 'rl-all']) $(id).disabled = off;
    const input = $('rl-bet');
    if (+input.value > money && money > 0) input.value = money;
  }

  _bindSlots() {
    this._slotsBound = true;
    this._bindRoulette();
    $('slots-spin').addEventListener('click', () => {
      if (this._spinning) return;
      const p = this.app.profile;
      const r = spin(p, this._bet);
      if (!r.ok) { this.toast(r.msg, 'error'); return; }
      this._spinning = true;
      $('slots-spin').disabled = true;
      $('slots-msg').textContent = 'Spinning…';
      $('slots-msg').className = 'slots-msg';
      $('shop-money').textContent = `$${p.money - (r.win - this._bet)}`; // show the bet leaving until the reels stop
      const reels = [...document.querySelectorAll('#slots .reel')];
      reels.forEach((el, i) => {
        el.classList.add('spin');
        const tick = setInterval(() => { el.textContent = randomSymbol(); }, 70);
        setTimeout(() => {
          clearInterval(tick);
          el.textContent = r.reels[i];
          el.classList.remove('spin');
          this.app.audio.click?.();
          if (i === reels.length - 1) {
            this._spinning = false;
            $('slots-msg').textContent = r.msg;
            $('slots-msg').className = 'slots-msg ' + (r.mult >= 6 ? 'big' : r.mult > 0 ? 'win' : 'lose');
            if (r.mult >= 6) this.app.audio.cheer?.(0.4);
            this._renderShop();
          }
        }, 700 + i * 450);
      });
    });
  }

  _renderProfileChip() {
    const p = this.app.profile;
    if ($('menu-money')) $('menu-money').textContent = `$${p.money ?? 0}`;
    progress.money();
    const rk = rankForLevel(p.level);
    $('pc-name').textContent = `${rk.badge} ${p.name}`;
    $('pc-name').title = rk.name;
    $('pc-level').textContent = p.level;
    $('pc-xp').style.width = `${Math.min(100, (p.xp / xpForLevel(p.level)) * 100)}%`;
    $('pc-xptext').textContent = `${p.xp} / ${xpForLevel(p.level)} XP`;
  }
  refreshProfile() { this._renderProfileChip(); }

  /** 🍺 Main menu board: the most beers anyone has slammed in one round. */
  renderLeaders() {
    const app = this.app, mine = app.profile.bestBeers | 0, online = app.online.status === 'online';
    const list = (online && app.leaders) || [];
    const myName = app.profile.name.toLowerCase();
    const medal = ['🥇', '🥈', '🥉'];
    $('beer-board-list').innerHTML = list.length
      ? list.map((e, i) => `<li class="${String(e.name).toLowerCase() === myName ? 'me' : ''}"><span class="rk">${medal[i] || i + 1}</span><span class="nm">${escapeHtml(String(e.name))}</span><b>${e.n | 0}</b></li>`).join('')
      : `<li class="empty">${online ? 'Nobody yet. Go set the record!' : 'Connect online to see the board.'}</li>`;
    const rank = list.findIndex((e) => String(e.name).toLowerCase() === myName);
    $('beer-board-me').innerHTML = mine > 0
      ? `Your best: <b>${mine} beers</b>${online && rank < 0 && list.length >= 10 ? ' · not top 10 yet' : ''}`
      : 'Your best: none yet. Slam a few!';
  }

  /** First launch: the player names themselves before anything else. */
  nameGate(done) {
    const gate = $('name-gate'), input = $('gate-name'), go = $('gate-go'), p = this.app.profile;
    const clean = (v) => v.replace(/[<>&"'`]/g, '').trim().slice(0, 16);
    input.value = '';
    input.placeholder = p.name;
    const sync = () => { go.disabled = !clean(input.value); };
    input.oninput = sync;
    $('gate-dice').onclick = () => { input.value = randomName(); sync(); input.focus(); };
    $('gate-load').onclick = () => this.openImport();
    $('gate-form').onsubmit = (e) => {
      e.preventDefault();
      const n = clean(input.value);
      if (!n) return;
      p.name = n; p.named = true;
      saveProfile(p);
      this.app.onProfileChanged();
      this._renderProfileChip();
      gate.classList.add('hidden');
      this.app.audio.click?.();
      done?.();
    };
    sync();
    gate.classList.remove('hidden');
    setTimeout(() => input.focus(), 350);
  }

  setServerStatus(s) {
    const el = $('server-status');
    el.className = 'server-status ' + s;
    el.textContent = s === 'online' ? 'Online servers connected' : s === 'connecting' ? 'Connecting…' : 'Offline – online modes unavailable';
  }

  // ---------------------------------------------------------------- course picker
  pickCourse({ title, subtitle = '', startHole = false, mini = true, cta = 'Play', onPick, holesValue = 'front', bots = false }) {
    $('courses-title').textContent = title;
    $('courses-sub').textContent = subtitle;
    const grid = $('course-grid');
    let selected = this._lastCourse || 'country';
    if (!mini && selected === 'mini') selected = 'country';
    const list = COURSES.filter((c) => mini || c.kind !== 'mini');
    grid.innerHTML = list.map((c) => `
      <div class="card course-card ${c.id === selected ? 'selected' : ''}" data-id="${c.id}">
        <div class="course-art" style="background:${COURSE_ART[c.id]}"><span class="course-icon">${COURSE_ICON[c.id]}</span><span class="course-holes">${c.holes.length} holes • Par ${c.holes.reduce((a, h) => a + h.par, 0)}</span></div>
        <div class="course-info"><div class="course-name">${c.name}</div><div class="course-subtitle">${c.subtitle}</div><div class="course-desc">${c.desc}</div></div>
      </div>`).join('');
    const holesSel = $('courses-holes');
    holesSel.value = holesValue;
    const shWrap = $('courses-starthole-wrap');
    shWrap.classList.toggle('hidden', !startHole);
    $('courses-bots-wrap').classList.toggle('hidden', !bots);
    const fillHoles = () => {
      const c = COURSE_MAP[selected];
      $('courses-starthole').innerHTML = c.holes.map((h, i) => `<option value="${i}">Hole ${i + 1} – ${escapeHtml(h.name)} (Par ${h.par})</option>`).join('');
    };
    fillHoles();
    grid.querySelectorAll('.course-card').forEach((el) => {
      el.onclick = () => {
        selected = el.dataset.id;
        grid.querySelectorAll('.course-card').forEach((x) => x.classList.toggle('selected', x === el));
        fillHoles();
      };
      el.ondblclick = () => $('courses-go').click();
    });
    $('courses-go').textContent = cta;
    $('courses-go').onclick = () => {
      this._lastCourse = selected;
      onPick(selected, holesSel.value, startHole ? +$('courses-starthole').value : undefined, bots ? +$('courses-bots').value : 0);
    };
    this.show('scr-courses');
  }

  // ---------------------------------------------------------------- lobby
  isHost() { return this.app.lobby && this.app.net && this.app.lobby.hostId === this.app.net.playerId; }

  renderLobby(room) {
    const app = this.app;
    const host = room.hostId === app.net.playerId;
    $('lobby-code').textContent = room.code;
    $('lobby-title').textContent = room.settings.mode === 'mini' ? 'Mini Golf Lobby' : room.settings.mode === 'race' ? 'Driving Lobby' : 'Fun Golf Lobby';
    $('lobby-sub').textContent = room.isPublic ? 'Matching you with other golfers… the match starts automatically once 2+ players are in.' : 'Share the room code with friends so they can join from the main menu, or send the invite link.';
    const slots = [];
    for (let i = 0; i < room.maxPlayers; i++) {
      const p = room.players[i];
      if (p) {
        const char = CATALOG.character.find((c) => c.id === p.cosmetics?.character)?.name || 'Golfer';
        slots.push(`<div class="pslot filled ${p.id === app.net.playerId ? 'me' : ''}" style="--pc:${PLAYER_COLORS[i % 8]}">
          <div class="pavatar" style="background:${p.cosmetics?.shirt || '#3a7bff'}">${avatarEmoji(p.cosmetics?.character, p.cosmetics?.shirt)}</div>
          <div class="pname"><span class="rank-badge">${badgeOf(p.cosmetics)}</span>${escapeHtml(p.name)}${p.id === room.hostId ? ' <span class="crown" title="Host">👑</span>' : ''}</div>
          <div class="pmeta">${p.bot ? '🤖 Bot' : char}${p.id === app.net.playerId ? ' • You' : ''}${p.connected ? '' : ' • reconnecting'}</div>${p.bot && host ? `<button class="pkick" data-kick="${escapeHtml(p.id)}" title="Remove bot">✕</button>` : ''}</div>`);
      } else if (host && !room.isPublic && room.settings.mode !== 'race' && i === room.players.length) slots.push(`<div class="pslot empty addbot" data-addbot="1" title="Add a computer player"><div class="pavatar">🤖</div><div class="pname">Add bot</div><div class="pmeta">click to add</div></div>`);
      else slots.push(`<div class="pslot empty"><div class="pavatar">+</div><div class="pname">Waiting…</div></div>`);
    }
    $('lobby-players').innerHTML = slots.join('');
    $('lobby-players').onclick = (e) => {
      const k = e.target.closest('[data-kick]'), a = e.target.closest('[data-addbot]');
      if (k) app.net.send({ t: 'kickBot', id: k.dataset.kick });
      else if (a) app.net.send({ t: 'addBot' });
    };
    $('lobby-count').textContent = `${room.players.length}/${room.maxPlayers} players`;
    const s = room.settings;
    const c = COURSE_MAP[s.courseId];
    $('lobby-course').innerHTML = s.mode === 'tournament'
      ? `<div class="course-art mini" style="background:linear-gradient(90deg,#2b86e3,#3c78c9,#f6dcb8,#5fba3e,#050a1f)"><span class="course-icon">🏆</span></div><div><b>Tour Championship</b><br><small>All 5 golf courses</small></div>`
      : `<div class="course-art mini" style="background:${COURSE_ART[c.id]}"><span class="course-icon">${COURSE_ICON[c.id]}</span></div><div><b>${c.name}</b><br><small>${c.subtitle}${host ? ' • click to change' : ''}</small></div>`;
    $('lobby-course').classList.toggle('clickable', host && s.mode !== 'tournament');
    $('lobby-mode').value = s.mode === 'mini' ? 'mini' : s.mode === 'race' ? 'race' : 'friends';
    $('lobby-holes').value = s.holes;
    $('lobby-clock').value = String(s.shotClock);
    $('lobby-games').value = s.drinkGames ? 'on' : 'off';
    $('lobby-games-row').classList.toggle('hidden', s.mode !== 'friends');
    for (const id of ['lobby-mode', 'lobby-holes', 'lobby-clock', 'lobby-games']) $(id).disabled = !host;
    $('lobby-holes-label').textContent = s.mode === 'tournament' ? 'Holes per course' : 'Length';
    $('lobby-holes').querySelectorAll('option').forEach((o) => {
      o.textContent = s.mode === 'tournament' ? { short: '1 per course (5)', front: '2 per course (10)', full: '3 per course (15)' }[o.value] : { short: 'Quick – 3 holes', front: `Standard – ${c.kind === 'mini' ? 9 : 6} holes`, full: `Full – ${c.holes.length} holes` }[o.value];
    });
    const start = $('lobby-start');
    start.classList.toggle('hidden', !host);
    start.disabled = room.state !== 'lobby';
    start.textContent = room.players.length < 2 ? 'Start (solo)' : `Start Match (${room.players.length} players)`;
    $('lobby-wait').classList.toggle('hidden', host);
    $('lobby-wait').textContent = room.state === 'lobby' ? 'Waiting for the host to start the match…' : 'Match in progress…';
    if (room.autoStartAt) {
      const left = Math.max(0, Math.ceil((room.autoStartAt - app.net.serverNow()) / 1000));
      $('lobby-auto').textContent = `Auto-starting in ${left}s`;
      $('lobby-auto').classList.remove('hidden');
    } else $('lobby-auto').classList.add('hidden');
  }

  lobbyChat(m) {
    const log = $('lobby-chat-log');
    const d = document.createElement('div');
    d.className = 'chat-line' + (m.system ? ' sys' : '');
    if (m.system) d.textContent = m.text;
    else d.innerHTML = `<b>${escapeHtml(m.name)}</b> ${escapeHtml(m.text)}`;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
  }

  // ---------------------------------------------------------------- customization
  openCustomize() {
    this.custTab = this.custTab || 'character';
    this.show('scr-custom');
    this.renderCustomize();
  }

  renderCustomize() {
    const app = this.app, p = app.profile, c = p.cosmetics;
    const tabs = [['character', 'Character'], ['weight', 'Weight'], ['outfit', 'Outfit'], ['hat', 'Hats'], ['club', 'Clubs'], ['ball', 'Balls'], ['victory', 'Victory']];
    $('cust-tabs').innerHTML = tabs.map(([id, n]) => `<button class="tab ${this.custTab === id ? 'active' : ''}" data-tab="${id}">${n}</button>`).join('');
    $('cust-tabs').querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { this.custTab = b.dataset.tab; this.renderCustomize(); }));
    const grid = $('cust-grid');
    const items = (cat, key) => CATALOG[cat].map((it) => {
      const unlocked = isUnlocked(p, cat, it.id);
      const sel = c[key] === it.id;
      const sw = cat === 'ball' ? `<span class="ball-sw" style="background:${it.color};box-shadow:0 0 ${it.glow ? 12 : 0}px ${it.color}"></span>` : `<span class="item-ico">${itemIcon(cat, it.id, c)}</span>`;
      return `<div class="item ${sel ? 'selected' : ''} ${unlocked ? '' : 'locked'}" data-cat="${cat}" data-key="${key}" data-id="${it.id}">${sw}<div class="item-name">${it.name}</div>${unlocked ? (it.desc ? `<div class="item-desc">${it.desc}</div>` : '') : `<div class="item-lock">🔒 Level ${it.unlock}</div>`}</div>`;
    }).join('');
    const swatches = (label, key, list) => `<div class="sw-label">${label}</div><div class="swatches">${list.map((col) => `<button class="swatch ${c[key] === col ? 'selected' : ''}" data-key="${key}" data-col="${col}" style="background:${col}"></button>`).join('')}</div>`;
    let html = '';
    switch (this.custTab) {
      case 'character': html = `<div class="items">${items('character', 'character')}</div>`; break;
      case 'weight': html = `<p class="hint">How hard the beers hit you. Lightweights get hammered fast but earn more; heavyweights can drink all day but earn less.</p><div class="items">${WEIGHTS.map((w) => `<div class="item ${weightOf(c).id === w.id ? 'selected' : ''}" data-weight="${w.id}"><span class="item-ico">${w.icon}</span><div class="item-name">${w.name}</div><div class="item-desc">${w.desc}</div></div>`).join('')}</div>`; break;
      case 'outfit': html = swatches('Shirt color', 'shirt', SHIRT_COLORS) + `<div class="sw-label">Shirt style</div><div class="items">${items('pattern', 'pattern')}</div>` + swatches('Pants color', 'pants', PANTS_COLORS); break;
      case 'hat': html = `<div class="items">${items('hat', 'hat')}</div>` + swatches('Hat color', 'hatColor', HAT_COLORS); break;
      case 'club': html = `<div class="items">${items('club', 'club')}</div>`; break;
      case 'ball': html = `<div class="items">${items('ball', 'ball')}</div>`; break;
      case 'victory': html = `<p class="hint">Your victory animation plays on the podium when you finish in the top 3.</p><div class="items">${items('victory', 'victory')}</div>`; break;
    }
    grid.innerHTML = html;
    grid.querySelectorAll('.item').forEach((el) => (el.onclick = () => {
      if (el.dataset.weight) { c.weight = el.dataset.weight; this._saveCosmetics(); return; }
      if (el.classList.contains('locked')) { this.toast(`Reach level ${CATALOG[el.dataset.cat].find((i) => i.id === el.dataset.id).unlock} to unlock`, 'error'); return; }
      c[el.dataset.key] = el.dataset.id;
      this._saveCosmetics();
    }));
    grid.querySelectorAll('.swatch').forEach((el) => (el.onclick = () => { c[el.dataset.key] = el.dataset.col; this._saveCosmetics(); }));
    $('cust-name').value = p.name;
    $('cust-name').onchange = () => {
      p.name = $('cust-name').value.replace(/[<>&"'`]/g, '').trim().slice(0, 16) || p.name;
      $('cust-name').value = p.name;
      this._saveCosmetics();
    };
    $('cust-level').innerHTML = `Level <b>${p.level}</b> • ${p.xp}/${xpForLevel(p.level)} XP • ${p.stats.wins} wins • ${p.stats.holeInOnes} aces`;
    const unlockedCount = Object.entries(CATALOG).reduce((a, [cat, l]) => a + l.filter((i) => i.unlock <= p.level).length, 0);
    const total = Object.values(CATALOG).reduce((a, l) => a + l.length, 0);
    $('cust-unlocks').textContent = `${unlockedCount}/${total} items unlocked — play matches to earn XP and unlock more!`;
    if (this.custTab === 'victory') app.previewVictory(true); else app.previewVictory(false);
  }

  _saveCosmetics() {
    const app = this.app;
    saveProfile(app.profile);
    app.onProfileChanged();
    this.renderCustomize();
    this._renderProfileChip();
  }

  // ---------------------------------------------------------------- achievements & ranks
  openClub(tab) {
    this.clubTab = tab || this.clubTab || 'ach';
    this.show('scr-club');
    this.renderClub();
  }

  renderClub() {
    const p = this.app.profile;
    const tabs = [['ach', `🏆 Achievements (${Object.keys(p.ach.done).length}/${ACHIEVEMENTS.length})`], ['ranks', '🎖️ Ranks'], ['season', `📅 Season`]];
    $('club-tabs').innerHTML = tabs.map(([id, n]) => `<button class="tab ${this.clubTab === id ? 'active' : ''}" data-tab="${id}">${n}</button>`).join('');
    $('club-tabs').querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { this.clubTab = b.dataset.tab; this.renderClub(); }));
    $('club-money').textContent = `$${p.money}`;
    const body = $('club-body');
    const rk = rankForLevel(p.level), nx = nextRank(p.level);
    if (this.clubTab === 'season') {
      const rows = seasonRows(p);
      body.innerHTML = `<p class="hint"><b>${seasonName()} season.</b> Games against friends count: wins, beers, blackouts, slaps, aces and crashes. Everyone you've played with this month shows up here. A new season starts every month.</p>
        <div class="season-wrap"><table class="season-table"><tr><th>#</th><th style="text-align:left">Player</th>${STATS.map(([, , ico, n]) => `<th title="${n}">${ico}<br>${n}</th>`).join('')}<th>Win %</th></tr>
        ${rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i === 0 && r.w > 0 ? '👑' : i + 1}</td><td class="nm">${rankById(r.rank)?.badge || ''} ${escapeHtml(r.name)}${r.me ? ' <small>(you)</small>' : ''}</td>${STATS.map(([, short]) => `<td>${r[short] | 0}</td>`).join('')}<td>${r.p ? Math.round((100 * r.w) / r.p) + '%' : '–'}</td></tr>`).join('')}
        </table></div>${rows.length < 2 ? '<p class="hint">Play a match with friends to get them on the board.</p>' : ''}`;
    } else if (this.clubTab === 'ranks') {
      body.innerHTML = `<p class="hint">Level up to climb the ranks. Your badge shows next to your name for everyone.${nx ? ` Next: <b>${nx.badge} ${nx.name}</b> at level ${nx.level}.` : " You're at the top!"}</p>
        <div class="rank-ladder">${RANKS.map((r) => `<div class="rank ${r.id === rk.id ? 'me' : p.level >= r.level ? 'done' : ''}"><span class="ico">${r.badge}</span><b>${r.name}</b><small>Level ${r.level}+</small>${r.id === rk.id ? '<span class="you">YOU</span>' : ''}</div>`).join('')}</div>`;
    } else {
      body.innerHTML = `<div class="ach-grid">${ACHIEVEMENTS.map((a) => {
        const done = !!p.ach.done[a.id], prog = achProgress(p, a);
        return `<div class="ach ${done ? 'done' : ''}"><span class="ico">${a.icon}${done ? '' : '🔒'}</span><div><b>${a.name}</b><small>${a.desc}</small>
          ${prog != null && !done ? `<div class="ach-bar"><div style="width:${(prog / a.goal[1]) * 100}%"></div></div><small>${prog}/${a.goal[1]}</small>` : ''}
          ${a.cash ? `<span class="ach-cash">${done ? '✓ ' : ''}$${a.cash}</span>` : ''}</div></div>`;
      }).join('')}</div>`;
    }
  }

  // ---------------------------------------------------------------- settings
  openSettings(inGame = false) {
    const s = this.app.settings;
    this.settingsInGame = inGame;
    const set = (id, v) => { $(id).value = v; };
    set('set-master', s.master); set('set-music', s.music); set('set-sfx', s.sfx);
    set('set-quality', s.quality); set('set-sens', s.sensitivity);
    $('set-guide').checked = s.aimGuide; $('set-shake').checked = s.cameraShake; $('set-fps').checked = s.showFps;
    $('set-name').value = this.app.profile.name;
    const apply = () => {
      s.master = +$('set-master').value; s.music = +$('set-music').value; s.sfx = +$('set-sfx').value;
      s.sensitivity = +$('set-sens').value; s.aimGuide = $('set-guide').checked; s.cameraShake = $('set-shake').checked; s.showFps = $('set-fps').checked;
      const q = $('set-quality').value;
      if (q !== s.quality) { s.quality = q; this.app.applyQuality(); }
      saveSettings(s);
      this.app.audio.applyVolumes();
      $('fps').classList.toggle('hidden', !s.showFps);
    };
    document.querySelectorAll('#scr-settings input, #scr-settings select').forEach((el) => (el.oninput = el.onchange = apply));
    $('set-name').onchange = () => {
      const n = $('set-name').value.replace(/[<>&"'`]/g, '').trim().slice(0, 16);
      if (n) { this.app.profile.name = n; saveProfile(this.app.profile); this.app.onProfileChanged(); this._renderProfileChip(); }
    };
    $('set-export').onclick = async () => {
      let code;
      try { code = await exportSave(); } catch { this.toast("Couldn't make a save code", 'error'); return; }
      this.modal('Your save code', `<p>Copy this whole code and keep it somewhere safe (notes app, a message to yourself). On the new link, go to <b>Settings → Load a save code</b> and paste it.</p><textarea id="save-code-out" class="save-code" readonly rows="5">${code}</textarea>`,
        [['Copy', () => { navigator.clipboard?.writeText(code).then(() => this.toast('Save code copied 📋', 'ok'), () => this.toast('Select the code and copy it yourself', 'error')); }, 'primary'], ['Close', null, 'ghost']]);
      setTimeout(() => { const t = $('save-code-out'); t?.focus(); t?.select(); }, 50);
    };
    $('set-import').onclick = () => this.openImport();
    $('set-reset').onclick = () => this.modal('Reset progress?', '<p>This resets your level, XP, stats, money and everything you bought in the Pro Shop. This cannot be undone.</p>', [['Reset', () => { localStorage.removeItem('fairwayFriends.profile.v1'); location.reload(); }, 'danger'], ['Cancel', null, 'ghost']]);
    this.show('scr-settings');
  }

  /** Paste a save code from another link / computer: replaces this browser's progress, then reloads. */
  openImport() {
    this.modal('Load a save code', '<p>Paste the code you copied from the old link (<b>Settings → Copy my save code</b> there). <b>This replaces the progress on this one.</b></p><textarea id="save-code-in" class="save-code" rows="5" placeholder="BB1-..."></textarea>',
      [['Load', async () => {
        const r = await importSave($('save-code-in')?.value);
        if (!r.ok) { this.toast(r.msg, 'error'); return; }
        this.toast(`Welcome back, ${r.name}! (level ${r.level})`, 'ok');
        setTimeout(() => location.reload(), 900);
      }, 'primary'], ['Cancel', null, 'ghost']]);
    setTimeout(() => $('save-code-in')?.focus(), 50);
  }

  // ---------------------------------------------------------------- pause
  openPause() {
    if (!this.app.game) return;
    this.app.game.paused = true;
    $('pause-scorecard').classList.add('hidden');
    $('pause-controls').classList.add('hidden');
    $('scr-pause').classList.add('active');
  }
  closePause() {
    $('scr-pause').classList.remove('active');
    if (this.settingsInGame && this.current === 'scr-settings') { $('scr-settings').classList.remove('active'); this.current = null; this.settingsInGame = false; }
    if (this.app.game) this.app.game.paused = false;
  }

  // ---------------------------------------------------------------- results
  showResults(standings, snap, myId, award, isOnline) {
    const me = standings.find((r) => r.id === myId);
    const medals = ['🥇', '🥈', '🥉'];
    $('res-title').textContent = me && me.rank === 1 && standings.length > 1 ? 'Victory!' : standings.length > 1 ? 'Match Complete' : 'Round Complete';
    const race = snap.mode === 'race';
    if (me?.died && !race) $('res-title').textContent = 'You Died ☠️';
    if (race) $('res-title').textContent = me?.busted ? 'Busted 🚔' : me?.crash ? 'Wrecked 💀' : me?.rank === 1 && standings.length > 1 ? 'First One Home!' : me?.time != null ? 'Made It Home 🏠' : "Didn't Make It";
    $('res-sub').textContent = race ? '🚗 Driving' : `${[...new Set(snap.schedule.map((e) => COURSE_MAP[e.courseId].name))].join(' • ')} • ${snap.schedule.length} holes`;
    $('res-table').innerHTML = standings.map((r, i) => `<div class="res-row ${r.id === myId ? 'me' : ''}" style="animation-delay:${0.15 * i + 0.4}s">
      <span class="rk">${race && r.time == null ? (r.busted ? '🚔' : r.crash ? '💀' : '🚧') : medals[r.rank - 1] || r.rank}</span><span class="dot" style="background:${PLAYER_COLORS[snap.players.findIndex((p) => p.id === r.id) % 8] || '#888'}"></span>
      <span class="nm"><span class="rank-badge">${badgeOf(r.cosmetics)}</span>${escapeHtml(r.name)}${r.beers ? ` <small class="res-beers">🍺${r.beers}${r.mulligans ? ` (−${r.mulligans})` : ''}</small>` : ''}</span>${race ? `<span class="tot">${r.time != null ? r.time.toFixed(1) + 's' : r.busted ? '🚔' : r.crash ? '💀' : 'DNF'}</span><span class="tp">${r.time != null ? '🏠' : r.busted ? 'busted' : r.crash ? 'crashed' : ''}</span>` : `<span class="tot">${r.total}</span><span class="tp ${r.toPar < 0 ? 'neg' : r.toPar > 0 ? 'pos' : ''}">${fmtToPar(r.toPar)}</span>`}</div>`).join('');
    const p = this.app.profile;
    $('res-xp').innerHTML = award ? `
      <div class="xp-lines">${award.lines.map(([l, v]) => `<div><span>${l}</span><b>${v < 0 ? '−' + -v : '+' + v}</b></div>`).join('')}</div>
      <div class="xp-total">+${award.xp} XP</div>
      ${award.cash ? `<div class="cash-total" title="${award.cash.lines.map(([l, v]) => `${l}: ${v < 0 ? '−$' + -v : '$' + v}`).join(' • ')}">💵 ${award.cash.money ? '+$' + award.cash.money : 'No cash'} <small>${award.cash.lines.map(([l, v]) => `${escapeHtml(l)} ${v < 0 ? '−$' + -v : '$' + v}`).join(' • ')}</small><small>Balance $${this.app.profile.money} — spend it in the 🛒 Pro Shop</small></div>` : ''}
      <div class="lvl">Level ${p.level}${award.levelUp ? ' <span class="lvlup">LEVEL UP!</span>' : ''}</div>
      <div class="xpbar"><div style="width:${(p.xp / xpForLevel(p.level)) * 100}%"></div></div>
      ${award.unlocked.length ? `<div class="unlocks"><div class="sw-label">New unlocks</div>${award.unlocked.map((u) => `<span class="unlock">${itemIcon(u.cat, u.id)} ${u.name}</span>`).join('')}</div>` : ''}` : '';
    $('res-lobby').classList.toggle('hidden', !isOnline);
    $('res-again').classList.toggle('hidden', !!isOnline);
    $('res-card').innerHTML = race ? '' : renderScorecard(snap, myId, (pid) => PLAYER_COLORS[snap.players.findIndex((p) => p.id === pid) % 8]);
    this.hideAll();
    this.show('scr-results', false);
    this._renderProfileChip();
  }
}

function avatarEmoji(ch, shirt) {
  return BODY_TYPES[ch] ? portrait(ch, shirt) : ch === 'robot' ? '🤖' : portrait('ace', shirt);
}

function itemIcon(cat, id, c = {}) {
  return itemArt(cat, id, { hatColor: c.hatColor, shirt: c.shirt });
}
