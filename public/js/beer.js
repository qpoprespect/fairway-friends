// The beer button: shotgun a beer whenever you like. You get drowsy, and once the hole is over you throw it all up,
// you only carry 10 (rizz up the cart girl for more). Past 30 the world really starts to go (sway, tunnel
// vision, muffled ears); put down more than 50 and it's a coin flip: black out, or die and sit the round out.
import { shopArt } from './itemart.js';
import * as THREE from 'three';
import { mulligansFor, MULLIGAN_BEERS, GIMME_BEERS, GIMME_BIG_BEERS } from '/shared/room.js';
import { gearOf, beerFx, count, consume, itemById, owns } from './shop.js';
import { weightOf } from './cosmetics.js';
import { progress } from './progress.js';

const $ = (id) => document.getElementById(id);
const STOCK = 10;
const PER_BEER = 0.22;
const BONG_BEERS = 4; // a bong chugs this many (it used to be 5, with no limit: way too strong)
const BONGS_PER_HOLE = 5; // bongs allowed per hole
const BONG_HIT = 1.3; // ...and they hit harder than sipping them one at a time
const TRIP_THINGS = ['🐸', '🦄', '👁️', '🍄', '🐙', '🦋', '🌀', '🐌', '👽', '🧚', '🐉', '🌈', '🦩', '🐬', '🪼', '🌻', '🐢', '✨'];
const GAG_COST = 5;
const FIREBALL_BEERS = 10; // a Fireball shot counts as this many beers (and hits that hard) // beers you lose when you gag it up for a steady shot
const BLACKOUT_AT = 50; // the 51st beer is the coin flip
const WASTED_AT = 20; // after this many a little tunnel vision starts...
const DOUBLE_AT = 30; // beer goggles (double vision) from here
// piecewise-linear lookup: pts = [[x, y], ...] sorted by x; flat before the first and after the last
const ramp = (x, pts) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); } return pts[pts.length - 1][1]; };
const BAD_AT = 40; // ...and from here it gets BAD, worse with every beer till the blackout
const LINES = [
  ['Are you a birdie? Because you just made my day under par.', 0.7],
  ['I must be in the bunker, because I just fell for you.', 0.6],
  ["Is your cart a hole-in-one? Because I'm all in.", 0.45],
  ["They call me the driver. Want to see my long game?", 0.3],
  ['Do you believe in love at first swing, or should I tee off again?', 0.55],
  ["I'm not drunk, I'm just mesmerised. …Can I have a beer?", 0.5],
  ['You must be the 19th hole, because I saved the best for last.', 0.65],
  ['Hey. Beer. Please. I\'m begging.', 0.35],
  ["I'd let you mark my ball any day.", 0.4],
  ['Nice cart. Wanna see my handicap?', 0.25],
  ["Are you a sand trap? Because I keep ending up next to you.", 0.55],
  ["You're like a fresh divot: I just want to put you back where you belong... in my cart.", 0.4],
  ['Is it hot out here or is that just the beer cooler?', 0.5],
  ['I lost my ball. Can I look for it in your eyes?', 0.6],
  ["My doctor said I need more fluids. You're the cure.", 0.45],
  ["I'm 3 over par but 10 out of 10 for you.", 0.65],
  ['Fore! ...that was a warning, I\'m about to fall for you.', 0.6],
  ["I'll give you my scorecard if you give me your number. (Please don't look at the scorecard.)", 0.55],
  ["Do you have a map? I keep getting lost on the 9th hole of your heart.", 0.5],
  ["I'm not saying I'm the best golfer here... but I'm definitely the drunkest.", 0.35],
  ["Hey, I'm in the market for a caddie. Pay is beer. Benefits are me.", 0.3],
  ["Roses are red, fairways are green, give me a beer, you sweet golf queen.", 0.55],
  ["I'd drive the cart, but I've had like 14 of these. Wanna drive me home?", 0.3],
  ["You must be a hole-in-one, because I've never seen one before either.", 0.45],
  ["Can I buy you a drink? Actually can YOU buy ME a drink? It's literally your job.", 0.4],
  ["*does finger guns* ...beer?", 0.25],
  ["I'll trade you my putter for a beer. It's never made a putt anyway.", 0.5],
  ["Quick question: are your beers as cold as my short game?", 0.45],
];
const REPLIES_OK = ['Okay that was smooth 😏 Here, take a case.', 'Haha fine, you earned it 🍺', "You're lucky you're cute. Ten more.", 'Wow. Corny. Here you go 💖',
  "That was so bad it was good. Take the beers and go.", "My manager says I can't say no to confidence like that 🍺", "Fine. But you're tipping me in the clubhouse.",
  "I've heard worse. Not much worse, but worse. Here 🍻", "You get the beers. You do NOT get my number.", "Okay you made me laugh. Restocked 😂",
  "Take them before I change my mind 🙄💖", "That one actually worked on me. Don't tell anyone."];
const REPLIES_NO = ['Ew. No. 💀', "I'm calling the marshal.", 'Did you just... no.', 'Try again when you can stand up straight.', 'Left on read 🙄',
  "I'd rather drive this cart into the pond.", "Sir, this is a golf course.", "My boyfriend is the groundskeeper. He has a very big mower.",
  "That line has a higher handicap than you.", "You smell like a sand trap and bad decisions.", "Is that your pickup line or did you just hiccup?",
  "Sorry, I only serve people who can see one of me.", "I'm going to pretend I didn't hear that for both our sakes.",
  "Nope. And I'm telling the other cart girl.", "Hard pass. Like, double bogey hard.", "You've had enough. You've had everyone's enough.",
  "Did your caddie write that? Fire him.", "Bold of you to talk to me with that swing.", "I've seen better rizz from a ball washer.",
  "Even the geese on hole 7 have more game than you 🪿", "Ma'am/sir, please step away from the cart.", "Error 404: beer not found. Neither is your dignity."];
const SLAP_LINES = ["THAT'S for the 'hole-in-one' line!", "Keep your hands on your clubs, buddy.", "I said NO MORE BEER.", "Fore-head!", "Mulligan THIS.",
  "That's a two-stroke penalty for being gross.", "Consider yourself carded.", "You're cut off. Forever. Or at least this hole."];
export { SLAP_LINES };

const HANGOVER_HOLES = 2;
const SICK_CHANCE = 0.1; // once a round, 1 in 10: out of nowhere you throw up and you're hungover

export class Beer {
  constructor(game) {
    this.game = game;
    this.myId = game.myId;
    this.stock = STOCK;
    this.total = 0; // beers slammed
    this.hangover = 0; // holes left of the hangover you wake up with after a blackout
    this.units = 0; // how hard they've hit: each beer counts as your weight class's drunk factor (light 1.5, heavy 0.6)
    this.personal = {}; // pid -> 0..1 extra drunkenness from the button
    this.pukeAt = null;
    this.dead = false;
    this.deadOf = {};
    this.pity = 0;
    this.rizzUntil = 0;
    this._timers = [];
    this.zynFactor = 1; // 1 = no zyn in; 0.5 / 0 = steadied for the rest of the hole
  }
  fx() { return beerFx(gearOf(this.game.app.profile.cosmetics)); }
  _weight() { return weightOf(this.game.app.profile.cosmetics); }
  /** How many beers it takes you to reach `units` (your weight class changes the limits). */
  _beersFor(units) { return Math.floor(units / this._weight().drunk); }
  _beerItem() { return itemById(gearOf(this.game.app.profile.cosmetics).beer); }
  _beerName() { const it = this._beerItem(); return it && it.id !== 'beer-basic' ? (/^[AEIOU]/.test(it.name) ? 'an ' : 'a ') + it.name : 'a beer'; }
  _beerIcon() { return this._beerItem()?.icon || '🍺'; }

  level(pid) { return this.personal[pid] || 0; }
  /** Add beers to my stock (pickups etc). */
  addStock(n = 1) { this.stock = Math.max(0, this.stock + n); this.hud(); }
  busy() {
    const ch = this.game.chars.get(this.myId);
    if (this.flipping) return true;
    return !!ch && (ch.chugging || ['puke', 'dead'].includes(ch.state));
  }
  _later(fn, ms) { const t = setTimeout(() => { if (!this.game.finished) fn(); }, ms); this._timers.push(t); }
  dispose() { this._clearTrip(); for (const t of this._timers) clearTimeout(t); this.flipping = false; $('coinflip')?.classList.remove('on'); this._closeRizz(); $('blackout')?.classList.remove('on'); try { sessionStorage.removeItem('ff.beer'); } catch {} }

  // ---------------------------------------------------------------- my beer button
  /** H with a Beer Bong: five at once. */
  bong() {
    const g = this.game;
    if (!owns(g.app.profile, 'bong')) { g.flash('🎺 No beer bong — get one in the Pro Shop', 'bad'); return; }
    if (this.stock < 2) { g.flash(this.stock ? 'Need at least 2 beers to bong — just press B' : 'Out of beer! Find the cart girl 🛺💖', 'bad'); return; }
    const hole = g.snap?.holeNum;
    if (this.bongHole !== hole) { this.bongHole = hole; this.bongs = 0; }
    if (this.bongs >= BONGS_PER_HOLE) { g.flash(`🎺 That's ${BONGS_PER_HOLE} bongs this hole — use B`, 'bad'); return; }
    const before = this.stock;
    this.drink(Math.min(BONG_BEERS, this.stock), false, false, true);
    if (this.stock < before) { this.bongs++; this.hud(); }
  }

  /** L: slam a Fireball shot. Counts as 10 beers (doesn't touch your cooler). */
  fireball() { this.drink(FIREBALL_BEERS, false, false, false, true); }

  /** Lost a drinking game: one on the house (doesn't come out of your cooler). */
  penaltyDrink() { this.drink(1, true); }

  drink(n = 1, free = false, dare = false, bong = false, shot = false) {
    const g = this.game;
    const ch = g.chars.get(this.myId);
    if (!ch || !g.snap || g.finished) return;
    if (this.dead || this.died) return;
    if (!free) {
      if (g.snap.state !== 'playing') return;
      if (g.snap.noBeer?.[this.myId] === g.snap.holeNum) { g.flash('🚫 You took the dare — no beer this hole', 'bad'); return; }
      if (g.snap.roam && !g.roam?.teeDone()) { g.flash('No beers till everyone has teed off 🍺⛳', 'bad'); return; }
      if (g.isMyTurn() || g._swinging() || (g.playback && g.playback.pid === this.myId) || ch.state === 'address') { g.flash('Not mid-shot! 🍺', 'bad'); return; }
      if (this.busy()) return;
      if (!shot && this.stock <= 0) { g.flash('Out of beer! Find the cart girl 🛺💖', 'bad'); return; }
    }
    if (shot && !consume(g.app.profile, 'fireball')) { g.flash('🔥 No Fireball — buy some in the Pro Shop', 'bad'); return; }
    n = shot ? FIREBALL_BEERS : free ? 1 : Math.max(1, Math.min(5, this.stock, n | 0));
    if (!free && !shot) this.stock -= n;
    this.total += n;
    progress.bump('beers', n);
    this.units += this._weight().drunk * n;
    if (g.snap) {
      const before = g.snap.beers?.[this.myId] || 0;
      (g.snap.beers ||= {})[this.myId] = before + n; g._refreshHud();
      if (g.snap.beer && before < GIMME_BEERS && before + n >= GIMME_BEERS) this._later(() => g.bigText('🦯 GIMME STICK', 'great', `${GIMME_BEERS} beers deep: anything that stops within 10 ft of the cup is a tap-in (+1 stroke)`), 1800);
      if (g.snap.beer && before < GIMME_BIG_BEERS && before + n >= GIMME_BIG_BEERS) this._later(() => g.bigText('🦯 LONG GIMME STICK', 'great', `${GIMME_BIG_BEERS} beers deep: the stick now reaches 20 ft (+1 stroke)`), 1800);
    }
    const v = Math.min(1, (this.personal[this.myId] || 0) + PER_BEER * this.fx().drowsy * this._weight().drunk * n * (bong ? BONG_HIT : 1));
    this._shotgun(this.myId, v);
    g.net.send({ t: 'act', act: 'drink', v, count: n });
    if (shot) { g.hl(45, `🔥 ${g.playerName(this.myId)} took a Fireball (${n} beers deep)`, { frames: 10 }); g.shake = Math.max(g.shake || 0, 0.5); g.showEmote(this.myId, '🔥'); this._flame(this.myId); g.flash(`🔥 FIREBALL! That's ${n} beers in one shot`, 'good'); }
    else if (n > 1 && !dare) { g.hl(40, `🎺 ${g.playerName(this.myId)} bonged ${n} beers`, { frames: 10 }); g.shake = Math.max(g.shake || 0, 0.35); }
    // the only message while drinking: every 10th beer earns a mulligan (no per-beer chatter — too much on screen)
    const slammed = g.snap?.beers?.[this.myId] || 0;
    if (mulligansFor(slammed) > mulligansFor(slammed - n)) this._later(() => g.flash(`🍺 BEER MULLIGAN! −1 stroke off your total (${mulligansFor(slammed)} so far)`, 'good'), 2600);
    if (this.units > BLACKOUT_AT && !this.flipping) { this.flipping = true; this._later(() => this._coinFlip(), 2500); }
    this.hud();
  }

  _shotgun(pid, v) {
    const g = this.game;
    const ch = g.chars.get(pid);
    if (!ch) return;
    ch.shotgun();
    this.personal[pid] = v;
    g.app.audio.click?.();
    // the punch: a spray of foam, then a fine mist while he chugs
    this._later(() => this._spray(ch, 26, 2.2), 450);
    for (let i = 1; i < 6; i++) this._later(() => this._spray(ch, 5, 0.6), 600 + i * 260);
    this._later(() => { if (pid !== this.myId) g.showEmote(pid, '🍺'); }, 2500);
  }

  /** The Guardian Angel swoops in over the coin as it gets flipped off the skull. */
  _angelFx(coin) {
    if (!coin?.isConnected) return;
    const r = coin.getBoundingClientRect(), size = Math.max(96, r.width * 1.5);
    const el = document.createElement('div');
    el.innerHTML = shopArt({ id: 'angel' }).replace('<svg', `<svg style="width:100%;height:100%;display:block;filter:drop-shadow(0 0 14px rgba(255,230,120,.95))"`);
    el.style.cssText = `position:fixed;left:${r.left + r.width / 2 - size / 2}px;top:${r.top + r.height / 2 - size / 2 - r.height * 0.5}px;width:${size}px;height:${size}px;pointer-events:none;z-index:9999`;
    document.body.appendChild(el);
    const a = el.animate?.([{ opacity: 0, transform: 'translateY(30px) scale(.4)' }, { opacity: 1, transform: 'translateY(0) scale(1)', offset: 0.14 }, { opacity: 1, transform: 'translateY(-14px) scale(1.05)', offset: 0.8 }, { opacity: 0, transform: 'translateY(-60px) scale(1.1)' }], { duration: 2300, easing: 'ease-out' });
    if (a) a.onfinish = () => el.remove(); else setTimeout(() => el.remove(), 2300);
  }

  /** A Fireball: a hot flash across the screen and flames breathed out of the mouth. */
  _flame(pid) {
    const g = this.game, ch = g.chars.get(pid);
    if (pid === this.myId) {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:60;background:radial-gradient(ellipse at 50% 60%,rgba(255,190,70,0) 20%,rgba(255,110,20,.4) 62%,rgba(200,30,0,.78) 100%)';
      document.body.appendChild(el);
      const a = el.animate?.([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0.55, offset: 0.55 }, { opacity: 0 }], { duration: 1700, easing: 'ease-out' });
      if (a) a.onfinish = () => el.remove(); else setTimeout(() => el.remove(), 1700);
    }
    if (!ch) return;
    const burst = (n, speed, up) => this._later(() => {
      const p = ch.mouthWorld();
      g.particles.emit(p, n, { speed, up, colors: ['#fff3a0', '#ffd23f', '#ff9a2a', '#f2561a', '#c9300e'], life: 0.7, gravity: -2.5, drag: 1.4, spread: 0.35, shape: 'glow', size: 0.55 });
    }, 0);
    this._later(() => burst(22, 3.2, 0.6), 450);
    for (let i = 1; i < 5; i++) this._later(() => burst(8, 1.6, 1.2), 600 + i * 240);
  }

  _spray(ch, n, speed) {
    const p = ch.mouthWorld();
    this.game.particles.emit(p, n, { speed, up: 1.2, colors: ['#ffffff', '#fff3c8', '#f2c14e', '#e8a33a'], life: 0.8, gravity: 7, drag: 1.2, spread: 0.4 });
  }

  /** X at your ball (your turn): gag it up. 5 beers come off the leaderboard, the next shot has zero sway, and you stay as drunk as you were. */
  gag() {
    const g = this.game, ch = g.chars.get(this.myId);
    if (!ch || this.dead || g.finished) return;
    if (!g.isMyTurn() || g._swinging()) { g.flash('🤢 Gag at your ball when it\'s your turn', ''); return; }
    if (this.steady) { g.flash('Already steady — hit it!', ''); return; }
    if (this.gagging() || this.busy()) return;
    const onBoard = g.snap?.beers?.[this.myId] || 0;
    if (onBoard <= 0) { g.flash("You're sober — nothing to bring up", ''); return; }
    if (this.fx().noPuke) { g.flash('🍾 Champagne stays down — you can\'t gag it up', ''); return; }
    this._puke(this.myId, false);
    g.net.send({ t: 'act', act: 'puke', gag: 1 });
    this.gagUntil = performance.now() + 3900;
    this.steady = true;
    // the price: 5 beers come off the leaderboard (and your Beer Mulligan progress). You're still just as drunk after the shot.
    const lost = Math.min(GAG_COST, onBoard);
    g.snap.beers[this.myId] = onBoard - lost; g._refreshHud();
    progress.unlock('gag');
    g.flash(`🤮 Threw up ${lost} beer${lost === 1 ? '' : 's'} (off the leaderboard) — steady hands for this shot, still drunk after`, 'good');
    this.hud();
  }
  gagging() { return performance.now() < (this.gagUntil || 0) || (!!this.gagUntil && this.game.chars.get(this.myId)?.state === 'puke'); }

  _puke(pid, sober = true) {
    const g = this.game;
    const ch = g.chars.get(pid);
    if (!ch) return;
    ch.puke(() => {
      const p = ch.mouthWorld();
      const fwd = new THREE.Vector3(Math.sin(ch.root.rotation.y), 0, Math.cos(ch.root.rotation.y));
      for (let i = 0; i < 4; i++) {
        const q = p.clone().addScaledVector(fwd, 0.05 + i * 0.04);
        g.particles.emit(q, 14, { speed: 0.9, up: -0.6, colors: ['#9bbf2f', '#b8c94a', '#c9a640', '#7d9a26', '#d8cf6a'], life: 1.2, gravity: 9, drag: 0.6, spread: 0.3 });
      }
    });
    if (sober) this._later(() => { this.personal[pid] = 0; }, 2400);
  }

  /** Past the limit: a coin flips on your screen. Skull = dead for the round, 🤕 = black out and wake up hungover. */
  _coinFlip() {
    const g = this.game;
    if (this.dead || this.died) { this.flipping = false; return; }
    let die = Math.random() < 0.5;
    const saved = die && consume(g.app.profile, 'angel'); // a Guardian Angel from the Pro Shop: the skull turns into a hangover, once
    if (saved) die = false;
    g.roam?.leaveCart();
    let el = $('coinflip');
    if (!el) {
      el = document.createElement('div'); el.id = 'coinflip'; el.className = 'coinflip';
      el.innerHTML = '<div class="cf-title">🪙 Too many beers… heads or tails?</div><div class="cf-stage"><div class="cf-coin"><div class="cf-face cf-skull">💀</div><div class="cf-face cf-hang">🤕</div></div></div><div class="cf-res"></div>';
      document.body.appendChild(el);
    }
    const coin = el.querySelector('.cf-coin'), res = el.querySelector('.cf-res');
    // (the skull lands first if your angel is about to save you)
    res.textContent = ''; res.className = 'cf-res';
    // lots of spins that slow down and land on the right face (skull = front, hangover = back)
    const turns = 9 + Math.floor(Math.random() * 3);
    coin.style.transition = 'none'; coin.style.transform = 'rotateY(0deg)';
    el.classList.add('on');
    void coin.offsetWidth;
    coin.style.transition = 'transform 4.2s cubic-bezier(0.12, 0.6, 0.18, 1)';
    coin.style.transform = `rotateY(${turns * 360 + (die || saved ? 0 : 180)}deg)`;
    if (saved) this._later(() => this._angelFx(coin), 3500);
    if (saved) this._later(() => { coin.style.transition = 'transform 0.9s ease-in-out'; coin.style.transform = `rotateY(${turns * 360 + 180}deg)`; }, 3700); // the angel flips it over
    g.app.audio.click?.();
    this._later(() => {
      res.textContent = saved ? 'SKULL 💀... 😇 your Guardian Angel flipped it! Hungover, but alive' : die ? 'SKULL 💀 — you didn\'t make it' : 'HUNGOVER 🤕 — you\'ll live… barely';
      res.classList.add(die ? 'bad' : 'meh');
      g.shake = Math.max(g.shake || 0, 0.4);
    }, 4300);
    this._later(() => {
      el.classList.remove('on');
      this.flipping = false;
      if (die) this._die(); else this._blackout();
    }, 6200);
  }

  _blackout() {
    const g = this.game;
    if (this.dead) return;
    this.dead = true;
    g.roam?.leaveCart();
    const ch = g.chars.get(this.myId);
    ch?.blackout();
    g.net.send({ t: 'act', act: 'dead' });
    g.bigText('BLACKED OUT 💀', 'bad', `${this.total} beers. You died. +2 strokes`);
    progress.season('blackouts');
    g.hl(80, `💀 ${g.playerName(this.myId)} blacked out after ${this.total} beers`, { frames: 12, delay: 300 });
    $('blackout')?.classList.add('on');
    this._later(() => {
      this.dead = false;
      this.total = 0; this.units = 0;
      this.pukeAt = null;
      this.pukeQueued = false;
      this.personal[this.myId] = 0;
      $('blackout')?.classList.remove('on');
      const now = g.chars.get(this.myId) || ch; // (your golfer may have been rebuilt while you were out)
      if (now && now.state === 'dead') now.setState('idle');
      g.net.send({ t: 'act', act: 'wake' });
      this.hangover = HANGOVER_HOLES;
      g.bigText('HUNGOVER 🤕', 'bad', 'Shaky hands, weak swing, slow legs, everything is too bright. Drink a Pedialyte (P) to cure it');
      g.flash('🤕 You wake up on the fairway. Your head is POUNDING.', 'bad');
      this.hud();
    }, 8000);
    this.hud();
  }

  /** Woke up from a blackout and haven't had a beer since: shaky, weak, slow, light hurts. */
  hungover() { return this.hangover > 0 && !this.dead && !this.died; }

  /** 0 below 20 beers, a little up to 40, then rising fast to 1 at 50: how wasted you are (sway, tunnel vision, muffled sound). */
  /** Beer goggles territory: from 30 beers (your weight class shifts it). */
  goggled() { return !this.died && this.units >= DOUBLE_AT; } // (double vision from 30, more with every beer)

  /** What being drunk looks like, by beers (your weight's): one ladder from the first beer to the blackout at 50.
   *  1-10 a growing wobble (you feel every beer) · 10-20 more wobble, slight tunnel vision, yellow tint · 20-30 all stronger ·
   *  30-40 double vision too, and a little blur · 40-50 worse with every beer until the blackout. */
  stage() {
    const u = this.died ? 0 : this.units;
    return {
      wobble: ramp(u, [[0, 0], [1, 0.14], [5, 0.3], [10, 0.45], [20, 0.68], [30, 0.88], [40, 1.15], [50, 1.8]]),
      tunnel: ramp(u, [[10, 0], [20, 0.3], [30, 0.45], [40, 0.65], [50, 0.95]]),
      tint: ramp(u, [[10, 0], [20, 0.45], [30, 0.55], [50, 0.75]]),
      double: u >= DOUBLE_AT ? ramp(u, [[DOUBLE_AT, 0], [BLACKOUT_AT, 1]]) : -1, // -1: none yet; 0..1 how bad
      blur: ramp(u, [[DOUBLE_AT, 0], [40, 1], [50, 2.6]]),
    };
  }

  wasted() {
    if (this.died || this.units <= WASTED_AT) return 0;
    // one smooth climb from a touch at 20 to everything at the blackout: a little worse with every beer, no big jumps
    const x = Math.min(1, (this.units - WASTED_AT) / (BLACKOUT_AT - WASTED_AT));
    return Math.min(1, 0.04 + 0.96 * Math.pow(x, 1.35));
  }

  /** Lost the coin flip past 50: dead for the rest of the round. Multiplayer: spectate. Solo: round over. */
  _die() {
    const g = this.game;
    if (this.dead) return;
    this.dead = true;
    this.died = true;
    progress.unlock('rip');
    this.pukeAt = null; this.pukeQueued = false;
    g.roam?.leaveCart();
    g.chars.get(this.myId)?.blackout();
    g.net.send({ t: 'act', act: 'died' });
    const solo = (g.snap?.order?.length || 1) <= 1;
    g.bigText('YOU DIED ☠️', 'bad', `${this.total} beers. ${solo ? 'Your round is over.' : "You're out — spectating the rest of the round."}`);
    $('blackout')?.classList.add('on');
    this._later(() => $('blackout')?.classList.remove('on'), 4000);
    this.hud();
  }

  /** The hole is over (no automatic puking any more - gag with X at your ball if you want to steady up). */
  holeOver() {
    if (this.trip) { this._clearTrip(); this.game.flash('🍄 The trip wears off. The grass is just grass again', ''); }
    this.zynFactor = 1;
    this.steady = false;
    if (this.hangover > 0 && --this.hangover === 0) this.game.flash('😮‍💨 Your hangover finally wore off', 'good');
  }

  /** P: drink a Pedialyte. Only cures a hangover. */
  pedialyte() {
    const g = this.game, p = g.app.profile;
    if (!g.snap || g.finished || this.dead) return;
    if (!this.hungover()) { g.flash("🧃 You're not hungover — save it", ''); return; }
    if (!consume(p, 'pedialyte')) { g.flash('🧃 No Pedialyte — buy some in the Pro Shop', 'bad'); return; }
    this.hangover = 0;
    g.showEmote(this.myId, '🧃');
    g.flash('🧃 Pedialyte — hangover cured!', 'good');
    this.hud();
  }

  /** M: eat a magic mushroom. You trip for the rest of the hole (game.js goggles() draws it). */
  shroom() {
    const g = this.game, p = g.app.profile;
    if (!g.snap || g.snap.state !== 'playing' || g.finished || this.dead || this.died) return;
    if (this.trip) { g.flash("🍄 Already tripping... it's fine, everything's fine", ''); return; }
    if (!consume(p, 'shroom')) { g.flash('🍄 No mushrooms — buy some in the Pro Shop', 'bad'); return; }
    this.trip = { t0: performance.now() };
    this._hallucinate();
    g.showEmote(this.myId, '🍄');
    g.net.send({ t: 'act', act: 'shroom' });
    g.flash('🍄 Whoa... the grass is breathing. +15% distance and steady hands for the rest of the hole', 'good');
    g.hl(35, `🍄 ${g.playerName(this.myId)} ate the mushrooms`, { frames: 8 });
    this.hud();
  }

  /** While tripping: things float across the screen that aren't really there. */
  _hallucinate() {
    if (!this.trip || this.dead || this.died || this.game.finished || this.game.race) return;
    const layer = $('trip-layer') || Object.assign(document.body.appendChild(document.createElement('div')), { id: 'trip-layer' });
    const el = document.createElement('div');
    el.className = 'trip-thing';
    el.textContent = TRIP_THINGS[(Math.random() * TRIP_THINGS.length) | 0];
    const fromLeft = Math.random() < 0.5, y = 8 + Math.random() * 70;
    el.style.top = y + 'vh';
    el.style.setProperty('--x0', fromLeft ? '-12vw' : '112vw');
    el.style.setProperty('--x1', fromLeft ? '112vw' : '-12vw');
    el.style.setProperty('--dy', (Math.random() * 30 - 15).toFixed(1) + 'vh');
    el.style.setProperty('--sz', (2.5 + Math.random() * 5).toFixed(1) + 'rem');
    el.style.setProperty('--dur', (5 + Math.random() * 5).toFixed(1) + 's');
    el.style.setProperty('--spin', ((Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 540)).toFixed(0) + 'deg');
    layer.appendChild(el);
    el.addEventListener('animationend', () => el.remove());
    this._later(() => this._hallucinate(), 900 + Math.random() * 2200);
  }
  _clearTrip() { this.trip = null; $('trip-layer')?.remove(); }

  /** Z: pop a zyn (the strongest you've got). Steadies you for the rest of the hole. */
  zyn() {
    const g = this.game, p = g.app.profile;
    if (!g.snap || g.snap.state !== 'playing' || g.finished || this.dead) return;
    if (this.zynFactor < 1) { g.flash('Already got one in 😮‍💨', ''); return; }
    const id = count(p, 'zyn-max') > 0 ? 'zyn-max' : count(p, 'zyn') > 0 ? 'zyn' : null;
    if (!id) { g.flash('No pillow pouches 😩 — buy some in the Pro Shop', 'bad'); return; }
    consume(p, id);
    this.zynFactor = id === 'zyn-max' ? 0 : 0.5;
    g.showEmote(this.myId, '🟢');
    g.net.send({ t: 'act', act: 'zyn' });
    g.flash(id === 'zyn-max' ? '🧊 Cool Mint 15mg: dead calm for the rest of the hole' : '🟢 Pillow pouch in: steady hands for the rest of the hole', 'good');
    this.hud();
  }

  /** A friend's beer button. */
  onAct(m) {
    const g = this.game;
    const ch = g.chars.get(m.playerId);
    switch (m.act) {
      case 'drink': this._shotgun(m.playerId, m.v); break;
      case 'puke': this._puke(m.playerId, false); break;
      case 'shroom': g.showEmote(m.playerId, '🍄'); break;
      case 'dead': this.deadOf[m.playerId] = true; ch?.blackout(); g.hl(70, `💀 ${g.playerName(m.playerId)} blacked out`, { frames: 10, delay: 200 }); break;
      case 'died': this.deadOf[m.playerId] = 'forever'; ch?.blackout(); g.hl(85, `☠️ ${g.playerName(m.playerId)} drank themselves to death`, { frames: 10, delay: 200 }); g.flash(`☠️ ${g.playerName(m.playerId)} drank themselves to death`, 'bad'); break;
      case 'wake': if (this.deadOf[m.playerId] === 'forever') break; this.deadOf[m.playerId] = false; this.personal[m.playerId] = 0; if (ch && ch.state === 'dead') ch.setState('idle'); break;
      case 'zyn': g.showEmote(m.playerId, '🟢'); break;
      case 'rizz': if (m.v > 0.5) g.showEmote(m.playerId, '💖'); else g.showEmote(m.playerId, '💀'); break;
    }
  }

  /** A refresh mid-round puts you back in the same match: keep how drunk you were (and your beers left),
   *  so reloading the page isn't a free sober-up / restock. Kept per tab, per match. */
  _matchKey() {
    const s = this.game.snap;
    return s && s.order && s.schedule ? s.order.slice().sort().join(',') + '|' + s.schedule.map((e) => e.courseId + e.hole).join(',') : null;
  }
  _persist() {
    const k = this._matchKey();
    if (!k || !this.game.net.online) return;
    if (!this._restored) {
      this._restored = true;
      try {
        const d = JSON.parse(sessionStorage.getItem('ff.beer') || 'null');
        if (d && d.k === k && !this.total && !this.units) {
          Object.assign(this, { total: d.total, units: d.units, stock: d.stock, hangover: d.hang || 0 });
          if (d.sick !== undefined) this.sick = d.sick;
          this.personal[this.myId] = d.lvl;
        }
      } catch {}
    }
    const d = JSON.stringify({ k, total: this.total, units: this.units, stock: this.stock, hang: this.hangover, sick: this.sick, lvl: this.personal[this.myId] || 0 });
    if (d !== this._saved) { this._saved = d; try { sessionStorage.setItem('ff.beer', d); } catch {} }
  }

  /** The random sick spell: rolled once a round (10%), lands on a random hole, a random while into it. */
  _sickCheck() {
    const g = this.game, s = g.snap;
    if (!s || !s.beer || !s.schedule || (g.net.online && !this._restored)) return;
    if (this.sick === undefined) {
      this.sick = Math.random() < SICK_CHANCE ? { hole: Math.floor(Math.random() * s.schedule.length), after: 15 + Math.random() * 75 } : null;
    }
    const sk = this.sick;
    if (!sk || sk.done || s.state !== 'playing' || this.dead || this.died) return;
    if (s.holeNum !== this._sickHole) { this._sickHole = s.holeNum; this._sickHoleAt = performance.now(); }
    // a hole that's already gone by (joined late / refreshed): it'll get you on this one instead
    if (s.holeNum < sk.hole || (performance.now() - this._sickHoleAt) / 1000 < sk.after) return;
    sk.done = true;
    this.pukeAt = performance.now();
    this.pukeSick = true; // (it goes off as soon as you're not mid-swing - see update)
  }

  update() {
    const g = this.game;
    this._persist();
    this._sickCheck();
    // the steady shot is used up once you've hit it (or the turn's gone)
    if (this.steady && ((g.playback && g.playback.pid === this.myId) || (g.turn !== this.myId && !this.gagging()))) { this.steady = false; this.hud(); }
    if (this.pukeAt != null && performance.now() >= this.pukeAt && !this.dead) {
      const ch = g.chars.get(this.myId);
      const free = ch && !g.isMyTurn() && !(g.playback && g.playback.pid === this.myId) && ch.state !== 'address' && ch.state !== 'swinging' && ch.state !== 'shotgun' && g.turn !== this.myId;
      if (free) {
        this.pukeAt = null;
        g.roam?.leaveCart();
        this._puke(this.myId);
        g.net.send({ t: 'act', act: 'puke' });
        if (this.pukeSick) {
          this.pukeSick = false;
          g.hl(60, `🤮 ${g.playerName(this.myId)} threw up out of nowhere`, { frames: 10 });
          this.hangover = HANGOVER_HOLES;
          g.bigText('🤮 SICK! → HUNGOVER 🤕', 'bad', 'Out of nowhere it all came up. Shaky hands, weak swing, slow legs for 2 holes — drink a Pedialyte (P) to cure it', 'ur a pussy!');
        } else g.flash('🤮 Your body has rejected the beer', 'bad');
      }
    }
    // a dead golfer can't stand up just because it's their turn
    for (const [pid, dead] of Object.entries(this.deadOf)) {
      const ch = g.chars.get(pid);
      if (dead && ch && ch.state !== 'dead' && g.turn !== pid) ch.blackout();
    }
    if (this.dead) { const ch = g.chars.get(this.myId); if (ch && ch.state !== 'dead' && g.turn !== this.myId) ch.blackout(); }
    this.hud();
  }

  hud() {
    const btn = $('hud-beerbtn');
    if (!btn) return;
    const show = !!(this.game.snap && this.game.snap.state === 'playing');
    btn.classList.toggle('hidden', !show);
    const slammed = this.game.snap?.beers?.[this.myId] || 0;
    const mull = mulligansFor(slammed);
    const perk = `${MULLIGAN_BEERS - (slammed % MULLIGAN_BEERS)} more = −1 stroke`;
    const teeing = !!(this.game.snap?.roam && !this.game.roam?.teeDone());
    const txt = this.died ? '☠️ Dead' : this.dead ? '💀 Blacked out' : teeing ? '🍺 Beers after tee-off<small>wait for everyone to tee off</small>' : this.stock > 0 ? `${this._beerIcon()} Shotgun ${this._beerName()} <b>B</b><small>${perk} • +distance</small><small>${this.stock} left${owns(this.game.app.profile, 'bong') ? ` • H 🎺 bong 4 (${BONGS_PER_HOLE - (this.bongHole === this.game.snap?.holeNum ? this.bongs || 0 : 0)} left this hole)` : ''}</small>` : '🍺 Out of beer<small>rizz the cart girl 💖</small>';
    if (txt !== this._txt) { this._txt = txt; btn.innerHTML = txt; }
    btn.classList.toggle('empty', this.stock <= 0 || this.dead || teeing);
    // zyn tin (made here so it needs no markup): how many you've got and whether one's in
    let z = $('hud-zyn');
    if (!z && btn.parentElement) { z = document.createElement('div'); z.id = 'hud-zyn'; z.className = 'hud-puke'; btn.parentElement.appendChild(z); }
    if (z) {
      const p = this.game.app.profile, n = count(p, 'zyn') + count(p, 'zyn-max');
      const zt = !show ? '' : this.zynFactor < 1 ? '🟢 pouch in — steady' : n > 0 ? `🟢 Z pillow pouch ×${n}` : '';
      if (z._t !== zt) { z._t = zt; z.textContent = zt; }
      z.classList.toggle('hidden', !zt);
    }
    // fireball chip
    let fc = $('hud-fire');
    if (!fc && btn.parentElement) { fc = document.createElement('div'); fc.id = 'hud-fire'; fc.className = 'hud-puke'; btn.parentElement.appendChild(fc); }
    if (fc) {
      const n = count(this.game.app.profile, 'fireball');
      const ft = show && n > 0 && !this.dead && !this.died ? `🔥 L Fireball ×${n}` : '';
      if (fc._t !== ft) { fc._t = ft; fc.textContent = ft; }
      fc.classList.toggle('hidden', !ft);
    }
    // mushroom chip
    let sc = $('hud-shroom');
    if (!sc && btn.parentElement) { sc = document.createElement('div'); sc.id = 'hud-shroom'; sc.className = 'hud-puke'; btn.parentElement.appendChild(sc); }
    if (sc) {
      const n = count(this.game.app.profile, 'shroom');
      const st = !show ? '' : this.trip ? '🍄 tripping' : n > 0 ? `🍄 M mushrooms ×${n}` : '';
      if (sc._t !== st) { sc._t = st; sc.textContent = st; }
      sc.classList.toggle('hidden', !st);
    }
    // hangover chip
    let hc = $('hud-hang');
    if (!hc && btn.parentElement) { hc = document.createElement('div'); hc.id = 'hud-hang'; hc.className = 'hud-puke'; btn.parentElement.appendChild(hc); }
    if (hc) {
      const ht = show && this.hungover() ? `🤕 Hungover (${this.hangover} hole${this.hangover > 1 ? 's' : ''}) • ${count(this.game.app.profile, 'pedialyte') > 0 ? `P = Pedialyte (${count(this.game.app.profile, 'pedialyte')})` : 'get Pedialyte in the Pro Shop'}` : '';
      if (hc._t !== ht) { hc._t = ht; hc.textContent = ht; }
      hc.classList.toggle('hidden', !ht);
    }
    // gag chip (the old 'holding it in' chip): only at your ball when you've been drinking
    const t = $('hud-puke');
    if (t) {
      const drunk = (this.personal[this.myId] || 0) > 0 || this.wasted() > 0;
      const gt = !show || this.dead ? '' : '';
      if (t._t !== gt) { t._t = gt; t.textContent = gt; }
      t.classList.toggle('hidden', !gt);
      if (!t._gagBound) { t._gagBound = true; t.style.cursor = 'pointer'; t.style.pointerEvents = 'auto'; t.addEventListener('click', () => this.game.beer?.gag()); }
    }
  }

  /** At your ball for any shot but the tee shot, while you've been drinking: a reminder of what X does. */
  gagPrompt() {
    const g = this.game;
    let el = $('hud-gag');
    if (!el) {
      const host = $('hud-shot');
      if (!host) return;
      el = document.createElement('button');
      el.id = 'hud-gag'; el.className = 'hud-gag hidden';
      el.addEventListener('click', () => this.gag());
      host.insertBefore(el, host.firstChild);
    }
    const sb = g.snap?.balls?.[this.myId];
    const drunk = (this.personal[this.myId] || 0) > 0 || this.wasted() > 0;
    const can = !!(g.snap && g.snap.state === 'playing' && g.isMyTurn() && !this.dead && !this.died && sb && sb.strokes > 0 && !this.fx().noPuke && ((g.snap.beers?.[this.myId] || 0) > 0 || this.steady) && !g._swinging());
    const html = !can ? '' : this.steady ? '<kbd>✓</kbd><span><b>Steady</b> — no sway this shot. Swing!</span>' : this.gagging() ? '<span>🤮 Bringing it up…</span>' : '<kbd>X</kbd><span><b>Gag</b> — −5 beers off the board, next shot has zero sway</span>';
    if (html !== this._gagHtml) { this._gagHtml = html; el.innerHTML = html; el.classList.toggle('hidden', !html); el.classList.toggle('on', !!this.steady); }
  }

  // ---------------------------------------------------------------- the cart girl
  openRizz() {
    const g = this.game;
    if (this.rizzPending || this.rizzOpen()) return; // one line at a time: no spamming F + click while she's answering
    if (performance.now() < this.rizzUntil) { g.flash(`She's ignoring you for ${Math.ceil((this.rizzUntil - performance.now()) / 1000)}s 🙄`, 'bad'); return; }
    if (this.stock >= this.fx().restock) { g.flash("You've already got a full case 🍺", ''); return; }
    const el = $('rizz');
    if (!el) return;
    const picks = LINES.slice().sort(() => Math.random() - 0.5).slice(0, 3);
    el.innerHTML = `<div class="rizz-title">💖 The Cart Girl</div><div class="rizz-sub">"What'll it be, champ?" — pick your line:</div>` +
      picks.map((l, i) => `<button data-i="${i}">${escapeHtml(l[0])}</button>`).join('') + '<button class="ghost" data-i="x">Never mind</button>';
    el.classList.remove('hidden');
    el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.i === 'x') { this._closeRizz(); return; }
      if (this.rizzPending || el.classList.contains('hidden')) return; // (a second click on the same menu does nothing)
      const [line, chance] = picks[+b.dataset.i];
      this._closeRizz();
      this.rizzPending = true;
      this.rizzUntil = performance.now() + 4000; // a breather after every line, yes or no
      const done = () => { this.rizzPending = false; };
      g.net.send({ t: 'chat', text: `😏 ${line}` });
      // 10% she's had it: gets out and slaps you (only one person a round gets slapped; they're cut off for that hole)
      if (!g.snap?.slapUsed && !g.snap?.slapped && Math.random() < 0.1) { this._later(() => { g.net.send({ t: 'act', act: 'slap' }); done(); }, 900); return; }
      const ok = Math.random() < Math.min(0.95, chance + this.pity);
      this._later(() => {
        if (ok) {
          this.pity = 0;
          this.stock = Math.max(this.stock, this.fx().restock); // (never take away beers you picked up)
          g.flash(`Cart Girl: "${REPLIES_OK[Math.floor(Math.random() * REPLIES_OK.length)]}" — beer restocked (${this.stock}) 🍺`, 'good');
          g.app.audio.cheer?.(0.25);
        } else {
          this.pity += 0.15;
          this.rizzUntil = performance.now() + 10000;
          g.flash(`Cart Girl: "${REPLIES_NO[Math.floor(Math.random() * REPLIES_NO.length)]}"`, 'bad');
        }
        g.showEmote(this.myId, ok ? '💖' : '💀');
        g.net.send({ t: 'act', act: 'rizz', v: ok ? 1 : 0 });
        done();
        this.hud();
      }, 1100);
    }));
  }
  rizzOpen() { return !$('rizz')?.classList.contains('hidden'); }
  _closeRizz() { $('rizz')?.classList.add('hidden'); }
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
