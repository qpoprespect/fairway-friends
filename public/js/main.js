// App bootstrap: renderer, menu/backdrop scene, mode flows (online lobby, offline), results podium.
import * as THREE from 'three';
import { World } from './world.js';
import { Game } from './game.js';
import { UI } from './ui.js';
import { Tutorial } from './tutorial.js';
import { AudioEngine } from './audio.js';
import { NetClient, LocalClient } from './net.js';
import { Character, setCharacterQuality } from './character.js';
import { MenuDrive } from './menudrive.js';
import { NIGHT_SKY } from './race.js';
const NIGHT_HEMI = NIGHT_SKY.hemiSky;
import { Post } from './post.js';
import { watchIcons } from './icons.js';
import { getField } from '/shared/field.js';
import { GOLF_COURSE_IDS, COURSE_MAP } from '/shared/courses.js';
import { ensureShop, awardMoney } from './shop.js';
import { ensureProgress, progress, rankForLevel } from './progress.js';
import { ensureSeason, seasonAdd, rememberPlayers } from './season.js';
import { loadProfile, loadSettings, saveSettings, saveProfile, awardMatch, PLAYER_COLORS, LIGHT_DEVICE } from './cosmetics.js';

const $ = (id) => document.getElementById(id);

class App {
  constructor() {
    this.profile = (() => { const p = ensureProgress(ensureShop(loadProfile())); ensureSeason(p); return p; })();
    progress.app = this;
    this.settings = loadSettings();
    this.audio = new AudioEngine(this.settings);
    const canvas = $('c');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !(LIGHT_DEVICE && this.settings.quality !== 'high'), powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 9000);
    this.world = new World(this.settings.quality);
    this.applyQuality(true);
    this.ui = new UI(this);
    this.tutorial = new Tutorial(this);
    this.online = new NetClient();
    this.net = null;
    this.game = null;
    this.lobby = null;
    this.clock = new THREE.Clock();
    this.menuT = 0;
    this._fps = { n: 0, t: 0 };
    this._perf = { n: 0, t: 0 };
    window.addEventListener('resize', () => this.resize());
    this.resize();
    // audio needs a user gesture
    const unlock = () => { this.audio.init(); if (!this.game) this.audio.playMusic('menu'); };
    window.addEventListener('pointerdown', unlock, { once: false });
    window.addEventListener('keydown', unlock, { once: false });
    this._wireOnline();
    this.buildMenuScene();
    this.ui.show('scr-title', false);
    $('fps').classList.toggle('hidden', !this.settings.showFps);
    $('loading').classList.add('done');
    // three.js only asks for the next frame AFTER this one returns: one error in a frame used to stop the
    // loop for good (the whole game froze). Now a bad frame is logged and the next one still comes.
    this.renderer.setAnimationLoop(() => {
      try { this.frame(); } catch (e) { this._frameError(e); }
    });
    // connect to the server in the background so the status indicator is live
    this.online.connect(this.profile).catch(() => {});
    // invite link ?join=CODE
    const join = new URLSearchParams(location.search).get('join');
    if (join) history.replaceState(null, '', location.pathname);
    const go = () => { if (join) setTimeout(() => this.joinLobby(join.toUpperCase()), 300); };
    // first time here: pick a name before anything else (an invite link waits for it too)
    if (this.profile.named === false) this.ui.nameGate(go);
    else go();
    window.__app = this;
    watchIcons(); // emoji -> the game's own icon set, everywhere in the UI
  }

  applyQuality(initial) {
    const q = this.settings.quality;
    setCharacterQuality(q);
    const pr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.25 : 1);
    this._basePR = pr;
    this._prScale = 1;
    this._applyPR();
    this.renderer.shadowMap.enabled = q !== 'low';
    this.renderer.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.world.setQuality(q);
    if (this._lite) this.world.sun.castShadow = false;
    // post-processing is made when first needed (night glow on high, or drunk effects); rebuilt on a quality change
    if (this.post) { this.post.dispose(); this.post = null; }
    this._postFailed = false;
    if (!initial) {
      this.renderer.shadowMap.needsUpdate = true;
      this.world.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => (m.needsUpdate = true)); } });
      this.resize();
      if (!this.game) this.buildMenuScene();
    }
  }

  // Dynamic resolution: if frames get slow (e.g. on a Chromebook), render fewer pixels until it's smooth again.
  _adaptResolution() {
    const now = performance.now(), p = this._perf;
    const dt = p.last ? (now - p.last) / 1000 : 0;
    p.last = now;
    if (navigator.webdriver || document.hidden || dt <= 0 || dt > 0.3) return; // (automated tests run in a slow software renderer) // ignore hitches from tab switches and loading
    p.n++; p.t += dt;
    if (p.t < 2) return;
    const fps = p.n / p.t;
    p.n = 0; p.t = 0;
    let s = this._prScale;
    // already at the lowest resolution and still choppy: turn the graphics quality down a notch
    if (fps < 30 && s <= 0.55 && this.settings.quality !== 'low') {
      if ((this._slowWindows = (this._slowWindows || 0) + 1) >= 2) {
        this._slowWindows = 0;
        this.settings.quality = this.settings.quality === 'high' ? 'medium' : 'low';
        saveSettings(this.settings);
        this.applyQuality();
        this.ui.toast(`Lowered graphics to ${this.settings.quality} to keep it smooth (change it in Settings)`, 'ok');
        return;
      }
    } else this._slowWindows = 0;
    if (fps < 45) s = Math.max(0.55, s - (fps < 30 ? 0.15 : 0.08));
    else if (fps > 57 && s < 1) s = Math.min(1, s + 0.05);
    if (s !== this._prScale) {
      this._prScale = s;
      this._applyPR();
      this.resize();
    }
  }

  /** Pixel ratio = quality's base × dynamic-resolution scale, capped at 1 behind the menus (they're just a backdrop). */
  _applyPR() {
    const pr = this._basePR * this._prScale;
    this.renderer.setPixelRatio(this._lite ? Math.min(pr, 1) : pr);
  }

  /** Menu/results backdrop runs in "lite" mode: 30 fps, ≤1x resolution, shadows refreshed only now and then. */
  _setLite(on) {
    if (on === this._lite) return;
    this._lite = on;
    // no shadow map behind menus at all (refreshing it every few frames caused a periodic stutter)
    this.world.sun.castShadow = !on && this.settings.quality !== 'low';
    this._applyPR();
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.post?.resize();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  fade(on) { $('fade').classList.toggle('on', on); }

  // ---------------------------------------------------------------- networking
  _wireOnline() {
    const n = this.online;
    n.on('status', (s) => { this.ui.setServerStatus(s); this.ui.renderLeaders(); });
    // 🍺 most beers in one round: our own best rides along every time we connect
    n.on('welcome', () => this._sendBeerBest());
    n.on('leaders', (m) => { this.leaders = Array.isArray(m.list) ? m.list : []; this.ui.renderLeaders(); });
    // Refreshed the page mid-lobby / mid-match: the server recognised our token and put us back in our room.
    // Adopt the online connection so the lobby or match snapshot it sends next takes us straight back in.
    n.on('welcome', (m) => {
      if (!m.resumed || this.net === this.online) return;
      if (this.game || this.net) return; // already busy with a solo game: don't yank the player out of it
      this.net = this.online;
      this.ui.toast('Reconnected, putting you back in your game…', 'ok');
    });
    n.on('error', (m) => this.ui.toast(m.message, 'error'));
    n.on('room', (m) => {
      if (this.net !== this.online) return;
      this.lobby = m.room;
      rememberPlayers(m.room?.players, this.profile.name);
      if (!this.game && this.ui.current !== 'scr-results' && this.ui.current !== 'scr-custom' && (m.room.state === 'lobby')) {
        if (this.ui.current !== 'scr-lobby') { $('lobby-chat-log').innerHTML = ''; this.ui.show('scr-lobby'); }
        this.ui.renderLobby(m.room);
      }
      if (this.ui.current === 'scr-lobby') this.ui.renderLobby(m.room);
    });
    n.on('left', () => { this.lobby = null; });
    n.on('chat', (m) => { if (!this.game) this.ui.lobbyChat(m); });
    n.on('match', (m) => {
      if (this.net !== this.online) return;
      if (!this.game && m.event && m.event.type !== 'matchEnd') this._enterGame(this.online, m);
    });
    setInterval(() => { if (this.lobby && this.ui.current === 'scr-lobby' && this.lobby.autoStartAt) this.ui.renderLobby(this.lobby); }, 500);
  }

  async ensureOnline() {
    try {
      await this.online.connect(this.profile);
      return true;
    } catch (e) {
      this.ui.modal('Server unavailable', `<p>Could not reach the multiplayer server.</p><p>Make sure the game was opened from the server address (run <code>npm start</code>, then open <code>http://localhost:3000</code> or the network address it prints).</p><p>Offline modes (Practice, solo Tournament and solo Mini Golf) still work.</p>`, [['OK', null, 'primary']]);
      return false;
    }
  }

  async createLobby(settings) {
    if (!(await this.ensureOnline())) return;
    this.net = this.online;
    this.online.send({ t: 'profile', name: this.profile.name, cosmetics: this.profile.cosmetics });
    this.online.send({ t: 'create', settings: { shotClock: 60, ...settings } });
  }
  async joinLobby(code) {
    if (!(await this.ensureOnline())) return;
    this.net = this.online;
    this.online.send({ t: 'profile', name: this.profile.name, cosmetics: this.profile.cosmetics });
    this.online.send({ t: 'join', code });
  }
  async quickMatch() {
    if (!(await this.ensureOnline())) return;
    this.net = this.online;
    this.online.send({ t: 'profile', name: this.profile.name, cosmetics: this.profile.cosmetics });
    this.online.send({ t: 'quick' });
  }
  leaveLobby() {
    this.online.send({ t: 'leave' });
    this.lobby = null;
    this.net = null;
    this.ui.hideAll();
    this.ui.show('scr-title', false);
  }

  startLocal(settings) {
    if (this.local) this.local.disconnect();
    const local = (this.local = new LocalClient(this.profile));
    this.net = local;
    this.lastLocalSettings = settings;
    local.on('match', (m) => { if (!this.game && m.event?.type === 'holeStart') this._enterGame(local, m); });
    local.send({ t: 'create', settings });
    local.send({ t: 'start' });
  }

  _enterGame(net, firstMsg) {
    this.ui.hideAll();
    this.audio.stopMusic();
    this.previewVictory(false);
    this._clearMenuActors();
    rememberPlayers(firstMsg?.match?.players, this.profile.name);
    this.game = new Game(this, net);
    this.game.queue.push(firstMsg);
    this.mode = 'game';
  }

  leaveMatch() {
    const net = this.net;
    this._endGame();
    if (net === this.online) { this.online.send({ t: 'leave' }); this.lobby = null; }
    else this.local?.disconnect();
    this.net = null;
    this.toMenu();
  }

  _endGame() {
    this.ui.closePause?.(); // never leave the pause menu / in-game settings hanging over the next screen
    if (this.game) { this.game.dispose(); this.game = null; }
  }

  showResults(standings, snap, myId, net) {
    const me = standings.find((r) => r.id === myId);
    let award = null;
    if (me) {
      const holes = snap.mode === 'race' ? [] : snap.schedule.map((e, i) => ({ par: COURSE_MAP[e.courseId].holes[e.hole].par, strokes: me.scores[i] }));
      award = awardMatch(this.profile, { holes, won: me.rank === 1 && !me.died, playerCount: standings.length, practice: snap.mode === 'practice' });
      // money for the Pro Shop: award.cash = { money, lines: [[label, $], ...] }
      award.cash = awardMoney(this.profile, { rank: me.died ? null : me.rank /* dying earns no placing */, playerCount: standings.length, beers: me.beers || snap.beers?.[myId] || 0, mode: snap.mode, crashed: !!me.crash || !!me.busted || (snap.mode === 'race' && me.time == null), died: !!me.died });
    }
    if (me) this._matchAchievements(me, standings, snap);
    this.resultsInfo = { standings, snap, myId };
    // keep the world (last hole) and build a podium around the pin
    this.ui.closePause?.(); // the round can end while you are in the pause menu or settings
    const game = this.game;
    this.game = null;
    game.dispose();
    this.mode = 'results';
    this._buildPodium(standings, snap, myId);
    this.ui.showResults(standings, snap, myId, award, net === this.online);
    this.audio.victory();
    if (award?.levelUp) setTimeout(() => { this.audio.levelUp(); this.ui.toast(`Level up! You are now level ${award.newLevel}`, 'ok'); }, 1500);
    setTimeout(() => this.audio.playMusic('results'), 2600);
  }

  /** Achievements, ranks and counters that are settled at the end of a match. */
  _matchAchievements(me, standings, snap) {
    const p = this.profile, race = snap.mode === 'race', vsFriends = standings.filter((r) => !r.cosmetics?.bot).length > 1; // (beating bots doesn't count)
    const won = vsFriends && me.rank === 1 && !me.died && !(race && me.time == null);
    if (won) { progress.unlock('first-win'); if (p.cosmetics.weight === 'light') progress.unlock('cheap-date'); }
    // season leaderboard: only games against friends count
    if (vsFriends && !race) {
      seasonAdd(p, 'matches');
      if (won) seasonAdd(p, 'wins');
      seasonAdd(p, 'beers', me.beers || 0);
      if ((snap.slapUsed || snap.slapped) === me.id) seasonAdd(p, 'slaps');
      saveProfile(p);
      this.onProfileChanged();
    }
    // personal record for the most beers in one round (any golf round, bots or not)
    if (!race && (me.beers | 0) > (p.bestBeers | 0)) {
      const first = !(p.bestBeers > 0);
      p.bestBeers = me.beers | 0;
      saveProfile(p);
      this._sendBeerBest();
      this.ui.renderLeaders();
      if (!first) setTimeout(() => this.ui.toast(`🍺 New personal record: ${p.bestBeers} beers in one round!`, 'ok'), 3400);
    }
    rememberPlayers(snap.players, p.name);
    progress.set('wins', p.stats.wins);
    progress.set('matches', p.stats.matches);
    if (!race && !me.died && (me.beers || 0) >= 50) progress.unlock('survive-50');
    if (race && me.time != null) { progress.unlock('home'); if (won) progress.unlock('home-first'); }
    progress.money();
    // rank up: the badge next to your name changes for everyone
    const rank = rankForLevel(p.level);
    if (rank.id !== p.cosmetics.rank) {
      p.cosmetics.rank = rank.id;
      saveProfile(p);
      this.onProfileChanged();
      setTimeout(() => this.ui.toast(`${rank.badge} New rank: ${rank.name}!`, 'ok'), 2600);
    }
  }

  backToLobby() {
    this._clearMenuActors();
    if (this.lobby) { this.ui.hideAll(); this.ui.show('scr-lobby', false); this.ui.renderLobby(this.lobby); this.buildMenuScene(); this.audio.playMusic('menu'); }
    else this.toMenu();
  }
  playAgain() {
    this._clearMenuActors();
    if (this.lastLocalSettings) this.startLocal(this.lastLocalSettings);
    else this.toMenu();
  }

  toMenu() {
    this._endGame();
    if (this.net === this.online && this.lobby) { this.online.send({ t: 'leave' }); this.lobby = null; }
    this.net = null;
    this.mode = 'menu';
    this._clearMenuActors();
    this.buildMenuScene();
    this.ui.hideAll();
    this.ui.show('scr-title', false);
    this.audio.playMusic('menu');
    this.ui.refreshProfile();
  }

  onProfileChanged() {
    if (this.previewChar) {
      this.previewChar.setCosmetics(this.profile.cosmetics);
    }
    if (this.online.status === 'online') { this.online.send({ t: 'profile', name: this.profile.name, cosmetics: this.profile.cosmetics }); this._sendBeerBest(); }
    this.ui.renderLeaders();
  }
  _sendBeerBest() {
    const n = this.profile.bestBeers | 0;
    if (n > 0 && this.online.status === 'online') this.online.send({ t: 'beerBest', n, uid: this.profile.uid });
  }

  // ---------------------------------------------------------------- menu backdrop
  buildMenuScene() {
    // the backdrop: your golfer drunk-driving the cart home at night (the Driving mode road), light on graphics
    this.menuField = null;
    this._clearMenuActors();
    this.audio.setAmbient?.('night');
    this.menuCart = new MenuDrive(this.world, this.profile.cosmetics, PLAYER_COLORS[0]);
    // the player's character on the sidewalk, for the Customize screen
    const ch = new Character(this.profile.cosmetics);
    const sp = this.menuCart.standSpot();
    ch.root.position.set(sp.x, 0.06, sp.z);
    ch.root.rotation.y = sp.yaw;
    ch.setClub('driver');
    this.world.scene.add(ch.root);
    this.previewChar = ch;
    this.menuActors = [ch, this.menuCart];
  }

  _clearMenuActors() {
    for (const a of this.menuActors || []) a.dispose();
    for (const o of this.podium || []) o.parent?.remove(o);
    this.menuActors = [];
    this.podium = [];
    this.previewChar = null;
    this.menuCart = null;
  }

  previewVictory(on) {
    if (!this.previewChar) return;
    this.previewChar.setState(on ? 'victory' : 'idle');
  }

  _buildPodium(standings, snap, myId) {
    this._clearMenuActors();
    const f = this.world.field;
    const base = new THREE.Vector3(f.pin.x, f.pin.y, f.pin.z);
    const dir = new THREE.Vector3(f.tee.x - f.pin.x, 0, f.tee.z - f.pin.z).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const center = base.clone().addScaledVector(dir, f.kind === 'mini' ? 1.5 : 4);
    // clear mini golf obstacles (windmills etc.) out of the podium shot
    for (const o of this.world.obstacleMeshes || []) o.visible = false;
    if (this.world.pinMarker) this.world.pinMarker.visible = false;
    const heights = [1.2, 0.8, 0.5];
    const offs = [0, 1.6, -1.6]; // 2nd on the viewer's left, 3rd on the right, like a real podium
    const tones = [['#e3a826', '#f7d76e'], ['#bcc4cf', '#e8ecf1'], ['#b06c33', '#dba066']];
    this.podium = [];
    standings.forEach((r, i) => {
      const p = snap.players.find((q) => q.id === r.id);
      const ch = new Character(p?.cosmetics || r.cosmetics || {});
      let pos;
      if (i < 3) {
        // painted podium step: body, a lighter top lip and the place number on the front (faces the camera, same way the golfers do)
        const h = heights[i], block = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, h, 1.5), new THREE.MeshStandardMaterial({ color: tones[i][0], metalness: 0.2, roughness: 0.55, emissive: tones[i][0], emissiveIntensity: 0.28 }));
        const lip = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.07, 1.62), new THREE.MeshStandardMaterial({ color: tones[i][1], metalness: 0.4, roughness: 0.35 }));
        lip.position.y = h / 2 - 0.035;
        const sz = Math.min(0.7, h * 0.66);
        const plaque = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), new THREE.MeshStandardMaterial({ map: podiumNumber(i + 1), transparent: true, roughness: 0.6 }));
        plaque.position.set(0, -0.04, 0.752);
        body.castShadow = body.receiveShadow = lip.castShadow = true;
        block.add(body, lip, plaque);
        block.rotation.y = Math.atan2(dir.x, dir.z);
        pos = center.clone().addScaledVector(side, offs[i]);
        const gy = f.height(pos.x, pos.z);
        block.position.set(pos.x, gy + heights[i] / 2, pos.z);
        this.world.scene.add(block);
        this.podium.push(block);
        pos.y = gy + heights[i];
        ch.setState('victory');
        ch.stateT = i * 0.3;
      } else {
        pos = center.clone().addScaledVector(dir, -2.2).addScaledVector(side, (i - 3 - (standings.length - 4) / 2) * 1.3);
        pos.y = f.height(pos.x, pos.z);
        ch.setState('idle');
      }
      ch.root.position.copy(pos);
      ch.root.rotation.y = Math.atan2(dir.x, dir.z);
      this.world.scene.add(ch.root);
      this.menuActors.push(ch);
    });
    this.podiumView = { center: center.clone().setY(f.height(center.x, center.z)), dir };
    this.world.setFocus(center.x, center.y, center.z);
    const c = PLAYER_COLORS; void c;
  }

  onScreen(id) {
    this.screenId = id;
  }

  // ---------------------------------------------------------------- main loop
  _frameError(e) {
    const now = performance.now();
    if (now - (this._lastFrameErr || 0) > 2000) { this._lastFrameErr = now; console.error('frame error (game keeps running):', e); }
    this._frameErrs = (this._frameErrs || 0) + 1;
  }

  frame() {
    // behind the menus: draw at 30 fps (every other frame) - the drunk golfer doesn't need 60
    this._setLite(!this.game);
    // slow devices only: draw the menu backdrop at 30 fps; everyone else gets it smooth
    if (this._lite && LIGHT_DEVICE) {
      this._liteAcc = (this._liteAcc || 0) + this.clock.getDelta();
      if (this._liteAcc < 1 / 32) return;
    } else this._liteAcc = 0;
    // (before drawing: changing the resolution resizes the canvas, which clears it - doing that after the
    // frame was drawn showed a black frame until the next one: the "screen flashes black" bug)
    if (!this._lite) this._adaptResolution(); else this._perf.last = 0; // (menu fps is capped on purpose - don't count it)
    const dt = Math.min(0.05, this._lite && LIGHT_DEVICE ? this._liteAcc : this.clock.getDelta());
    this._liteAcc = 0;
    let obsTime = Date.now() / 1000;
    if (this.game) {
      // (a glitch in the game update must not stop the world being drawn either)
      try { obsTime = this.game.update(dt) ?? obsTime; } catch (e) { this._frameError(e); }
    } else if (this.mode === 'results' && this.podiumView) {
      this.menuT += dt;
      const { center, dir } = this.podiumView;
      const a = Math.sin(this.menuT * 0.25) * 0.35;
      const d = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      this.camera.position.copy(center).addScaledVector(d, 8.5).add(new THREE.Vector3(0, 2.2, 0));
      this.camera.lookAt(center.clone().add(new THREE.Vector3(0, 0.2, 0)));
    } else if (this.menuCart && !this.game) {
      this.menuT += dt;
      const custom = this.screenId === 'scr-custom' && this.previewChar;
      // light the golfer up a bit while you're dressing them (it's night out there)
      const hemi = this.world.hemi;
      hemi.intensity = custom ? 1.7 : 0.45;
      hemi.color.set(custom ? '#fff1dc' : NIGHT_HEMI);
      if (this.debugCam) {
        this.camera.position.set(...this.debugCam.pos);
        this.camera.lookAt(...this.debugCam.look);
      } else if (custom) {
        const ch = this.previewChar.root.position;
        const a = this.previewChar.root.rotation.y + Math.sin(this.menuT * 0.35) * 0.75;
        const target = new THREE.Vector3(ch.x + Math.sin(a) * 4.2, ch.y + 1.6, ch.z + Math.cos(a) * 4.2);
        if (this.camera.position.distanceTo(target) > 25) this.camera.position.copy(target);
        else this.camera.position.lerp(target, 1 - Math.exp(-dt * 5));
        const look = ch.clone().add(new THREE.Vector3(0, 1.0, 0));
        const right = new THREE.Vector3().subVectors(look, this.camera.position).cross(new THREE.Vector3(0, 1, 0)).normalize();
        this.camera.lookAt(look.addScaledVector(right, -1.0));
      } else {
        const { pos, look } = this.menuCart.cam();
        if (this.camera.position.distanceTo(pos) > 30) this.camera.position.copy(pos);
        else this.camera.position.lerp(pos, 1 - Math.exp(-dt * 4));
        this._menuLook = this._menuLook && this._menuLook.distanceTo(look) < 30 ? this._menuLook.lerp(look, 1 - Math.exp(-dt * 4)) : look.clone();
        this.camera.lookAt(this._menuLook);
      }
      const fc = custom ? this.previewChar.root.position : this.menuCart.focus();
      this.world.setFocus(fc.x, fc.y, fc.z);
    } else if (this.menuField) {
      this.menuT += dt;
      const f = this.menuField;
      if (this.debugCam) {
        // test hook: fixed camera for close-up screenshots
        this.camera.position.set(...this.debugCam.pos);
        this.camera.lookAt(...this.debugCam.look);
      } else if (this.screenId === 'scr-custom' && this.previewChar) {
        const ch = this.previewChar.root.position;
        // sway gently in front of the golfer (never behind)
        const a = this.previewChar.root.rotation.y + Math.sin(this.menuT * 0.35) * 0.75;
        const target = new THREE.Vector3(ch.x + Math.sin(a) * 4.2, ch.y + 1.6, ch.z + Math.cos(a) * 4.2);
        if (this.camera.position.distanceTo(target) > 25) this.camera.position.copy(target);
        else this.camera.position.lerp(target, 1 - Math.exp(-dt * 5));
        const look = ch.clone().add(new THREE.Vector3(0, 1.0, 0));
        // shift the character to the right of the screen
        const right = new THREE.Vector3().subVectors(look, this.camera.position).cross(new THREE.Vector3(0, 1, 0)).normalize();
        this.camera.lookAt(look.addScaledVector(right, -1.0));
      } else if (this.menuCart) {
        // follow the cart from the side, with it on the right of the screen (the menu is on the left)
        const c = this.menuCart, fp = c.focus();
        const a = c.yaw + Math.PI * 0.5 + Math.sin(this.menuT * 0.12) * 0.3;
        const target = new THREE.Vector3(fp.x + Math.sin(a) * 10, fp.y + 3.8, fp.z + Math.cos(a) * 10);
        if (this.camera.position.distanceTo(target) > 40) this.camera.position.copy(target);
        else this.camera.position.lerp(target, 1 - Math.exp(-dt * 2.5));
        const right = new THREE.Vector3().subVectors(fp, this.camera.position).cross(new THREE.Vector3(0, 1, 0)).normalize();
        this.camera.lookAt(fp.clone().addScaledVector(right, -2.6));
      } else {
        const a = this.menuT * 0.04;
        const mid = f.pointAt(f.length * 0.55);
        const R = f.length * 0.55;
        const target = new THREE.Vector3(mid.x + Math.cos(a) * R, f.height(mid.x, mid.z) + 55 + Math.sin(a * 2) * 10, mid.z + Math.sin(a) * R);
        this.camera.position.lerp(target, this.menuT < 0.1 ? 1 : 0.02);
        this.camera.lookAt(mid.x, f.height(mid.x, mid.z), mid.z);
      }
      const fc = this.screenId !== 'scr-custom' && this.menuCart ? this.menuCart.focus() : this.previewChar ? this.previewChar.root.position : f.tee;
      this.world.setFocus(fc.x, fc.y, fc.z);
    }
    // the golfer on the tee is only on screen in Customize (the menu camera follows the cart)
    if (this.previewChar && this.menuCart) this.previewChar.root.visible = this.screenId === 'scr-custom' || this.mode === 'results';
    for (const a of this.menuActors || []) a.update(dt);
    this.world.update(dt, this.camera, obsTime);
    // glow pass only at night on high (lamps, headlights, neon); drunk blur/double vision whenever you're drunk.
    // Neither? Straight to the screen, no extra cost.
    const bloom = !this._lite && this.settings.quality === 'high' && !!this.world.course?.sky?.stars;
    const fx = this.game?.drunkFx || null;
    if ((bloom || fx) && !this.post && !this._postFailed) {
      try { this.post = new Post(this.renderer, this.world.scene, this.camera, { msaa: this.settings.quality !== 'low' }); } catch (e) { this._postFailed = true; console.warn('post fx off', e); }
    }
    if (this.post && (bloom || fx)) this.post.render(this.world.scene, this.camera, { bloom, fx });
    else this.renderer.render(this.world.scene, this.camera);
    // (the drawing can only be read right after it's made)
    if (this.game) {
      const cv = this.renderer.domElement;
      try { this.game.goggles?.(cv); } catch (e) { this._frameError(e); } // (works out the double vision for the next frame)
    }

    if (this.settings.showFps) {
      this._fps.n++; this._fps.t += dt;
      if (this._fps.t > 0.5) { $('fps').textContent = `${Math.round(this._fps.n / this._fps.t)} FPS`; this._fps.n = 0; this._fps.t = 0; }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    new App();
  } catch (e) {
    console.error(e);
    $('loading').innerHTML = `<div class="load-err">Failed to start: ${e.message}<br>Your browser needs WebGL support.</div>`;
  }
});

const _podNum = {};
/** The big place number painted on the front of a podium step. */
function podiumNumber(n) {
  if (_podNum[n]) return _podNum[n];
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(255,255,255,0.012)'; x.fillRect(0, 0, 128, 128);
  x.font = '400 112px "Alfa Slab One", Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = 'rgba(21,19,15,0.88)'; x.fillText(String(n), 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (_podNum[n] = t);
}
