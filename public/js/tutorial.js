// How to play: a short flip-through guide. Shown the first time you hit Play, and any time from the
// main menu ("How to play") or the in-game menu. Replaces the wall of key hints along the bottom of the screen.
import { saveProfile } from './cosmetics.js';

const k = (...keys) => keys.map((x) => `<kbd>${x}</kbd>`).join('');

const PAGES = [
  {
    tag: 'The basics',
    title: 'Hit the ball',
    art: 'swing',
    intro: 'Lowest score wins. Every hole: aim, pick a club, swing.',
    rows: [
      [k('Space') + ' or ' + k('Click'), '<b>Hold</b> to wind up, <b>let go</b> to hit. Hold longer for more power — the meter shows how far it goes.'],
      [k('A') + k('D'), 'Aim left / right. Hold ' + k('Shift') + ' to aim slowly.'],
      [k('Q') + k('E') + ' or ' + k('1') + '–' + k('4'), 'Change club: Driver (far), Iron, Wedge (short and high), Putter (on the green).'],
      [k('W') + k('S'), 'Add backspin or topspin.'],
    ],
  },
  {
    tag: 'Reading the course',
    title: 'Look before you swing',
    art: 'map',
    intro: 'The map in the corner shows where your shot will land and how far the pin is.',
    rows: [
      [k('V'), 'Fly the camera up for a look at the whole hole.'],
      [k('G'), 'On the green: read the slope so you know which way the putt breaks.'],
      [k('Wheel'), 'Zoom the camera in and out.'],
      [k('Tab'), 'Scorecard: everyone’s strokes and beers, hole by hole.'],
    ],
  },
  {
    tag: 'Between shots',
    title: 'Walk to your ball',
    art: 'walk',
    intro: "After you hit, you've got to get to your ball. When you reach it, you're up next.",
    rows: [
      [k('W') + k('A') + k('S') + k('D'), 'Walk. Hold ' + k('Shift') + ' to run.'],
      [k('F'), 'Hop in or out of a golf cart. Also how you talk to the cart girl.'],
      ['Water', "You can't walk or drive into ponds — use the bridges."],
      [k('U'), 'Stuck? Puts you back by your ball.'],
    ],
  },
  {
    tag: 'The drinking',
    title: 'Beers change everything',
    art: 'beer',
    intro: 'Beers make you hit further, but your aim drifts, the screen sways and you stumble when you walk.',
    rows: [
      [k('B'), 'Shotgun a beer. You carry 10 — the cart girl has more.'],
      [k('X'), 'At your ball: throw up 5 beers for one perfectly steady shot.'],
      [k('H') + ' ' + k('Z') + ' ' + k('P') + ' ' + k('M'), 'Beer bong (4 beers, 5 times a hole), Pillow Pouch (steady hands), Pedialyte (cures a hangover), Magic Mushrooms (trip for the hole). Buy them in the Pro Shop.'],
      [k('L'), 'Fireball shot: counts as 10 beers in one go (Pro Shop). A Guardian Angel from the shop saves you once if the blackout coin lands on the skull.'],
      ['Too many', 'Past 20 you start seeing double. Past 50 it\'s a coin flip — black out, or die and sit the round out.'],
    ],
  },
  {
    tag: 'With the boys',
    title: 'Bets, dares and trash talk',
    art: 'cash',
    intro: 'You win cash from rounds, bets and dares. Spend it in the Pro Shop.',
    rows: [
      [k('K'), 'Bet on who wins the hole.'],
      [k('J'), 'Dare someone: no beer next hole, instant blackout, eyes closed and more. They get paid if they do it.'],
      [k('Enter') + '  ' + k('5') + '–' + k('9'), 'Chat and emotes.'],
      [k('Tab') + '  ' + k('Esc'), 'Scorecard, and the menu (settings, this guide, leave).'],
    ],
  },
];

const ART = {
  swing: `<svg viewBox="0 0 220 120"><path d="M10 104 H210" stroke="currentColor" stroke-width="3"/><circle cx="150" cy="98" r="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2"/><path d="M60 104 L72 40 M72 40 L58 26" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="74" cy="30" r="9" fill="currentColor"/><path d="M84 26 Q130 20 142 92" stroke="var(--mustard)" stroke-width="4" fill="none" stroke-linecap="round" stroke-dasharray="2 9"/><path d="M160 70 q30 -40 50 -6" stroke="var(--brick)" stroke-width="3" fill="none"/><path d="M204 58 l7 7 l-10 2" fill="none" stroke="var(--brick)" stroke-width="3"/></svg>`,
  map: `<svg viewBox="0 0 220 120"><rect x="70" y="6" width="80" height="108" rx="30" fill="var(--felt-3)" stroke="currentColor" stroke-width="3"/><rect x="96" y="20" width="28" height="84" rx="14" fill="var(--felt-2)"/><circle cx="110" cy="96" r="5" fill="var(--brick)"/><path d="M110 92 L118 44" stroke="var(--mustard)" stroke-width="3"/><circle cx="118" cy="40" r="9" fill="none" stroke="var(--mustard)" stroke-width="3"/><path d="M110 16 v14" stroke="currentColor" stroke-width="2"/><path d="M110 16 l10 4 l-10 4" fill="var(--brick)"/></svg>`,
  walk: `<svg viewBox="0 0 220 120"><path d="M10 104 H210" stroke="currentColor" stroke-width="3"/><circle cx="60" cy="30" r="9" fill="currentColor"/><path d="M60 40 L56 70 L44 102 M56 70 L70 102 M58 48 L42 64 M58 48 L76 60" stroke="currentColor" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M90 96 C120 70 140 110 176 92" stroke="var(--mustard)" stroke-width="3" fill="none" stroke-dasharray="3 8" stroke-linecap="round"/><circle cx="186" cy="98" r="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2"/></svg>`,
  beer: `<svg viewBox="0 0 220 120"><path d="M80 24 h52 l-6 86 h-40 z" fill="var(--mustard)" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><path d="M76 24 q6 -14 18 -8 q8 -12 20 -2 q14 -8 22 8 z" fill="var(--paper)" stroke="currentColor" stroke-width="3"/><path d="M132 40 h14 q10 0 10 12 v18 q0 12 -12 12 h-14" fill="none" stroke="currentColor" stroke-width="5"/><path d="M96 50 v40 M114 50 v40" stroke="rgba(255,255,255,.45)" stroke-width="4"/></svg>`,
  cash: `<svg viewBox="0 0 220 120"><g transform="rotate(-8 110 60)"><rect x="40" y="30" width="140" height="64" fill="var(--felt-3)" stroke="currentColor" stroke-width="3"/><rect x="48" y="38" width="124" height="48" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="110" cy="62" r="17" fill="none" stroke="var(--mustard)" stroke-width="3"/><text x="110" y="71" text-anchor="middle" font-family="Alfa Slab One" font-size="26" fill="var(--mustard)">$</text></g></svg>`,
};

export class Tutorial {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('tutorial');
    this.i = 0;
    this.el.querySelector('[data-tut="next"]').onclick = () => this.go(1);
    this.el.querySelector('[data-tut="prev"]').onclick = () => this.go(-1);
    this.el.querySelector('[data-tut="skip"]').onclick = () => this.close();
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen()) return;
      if (e.code === 'ArrowRight' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); this.go(1); }
      else if (e.code === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); this.go(-1); }
      else if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); }
    }, true);
  }

  isOpen() { return !this.el.classList.contains('hidden'); }

  /** First time only: show the guide before going on. */
  maybeFirst(then) {
    const p = this.app.profile;
    if (p && !p.tutorialDone && !(navigator.webdriver && !window.__tutTest)) this.open(then); // (automated tests skip the first-time popup)
    else then && then();
  }

  open(onDone) {
    this.onDone = onDone || null;
    this.i = 0;
    this.el.classList.remove('hidden');
    this._render();
  }

  close() {
    this.el.classList.add('hidden');
    const p = this.app.profile;
    if (p && !p.tutorialDone) { p.tutorialDone = true; saveProfile(p); }
    const fn = this.onDone; this.onDone = null;
    fn && fn();
  }

  go(d) {
    const n = this.i + d;
    if (n < 0) return;
    if (n >= PAGES.length) { this.close(); return; }
    this.i = n;
    this.app.audio?.click?.();
    this._render();
  }

  _render() {
    const pg = PAGES[this.i];
    const el = this.el;
    el.querySelector('.tut-tag').textContent = `${String(this.i + 1).padStart(2, '0')} / ${String(PAGES.length).padStart(2, '0')} · ${pg.tag}`;
    el.querySelector('.tut-title').textContent = pg.title;
    el.querySelector('.tut-intro').textContent = pg.intro;
    el.querySelector('.tut-art').innerHTML = ART[pg.art] || '';
    el.querySelector('.tut-rows').innerHTML = pg.rows.map(([a, b]) => `<div class="tut-key">${a}</div><div class="tut-what">${b}</div>`).join('');
    el.querySelector('.tut-dots').innerHTML = PAGES.map((_, j) => `<i class="${j === this.i ? 'on' : ''}"></i>`).join('');
    el.querySelector('[data-tut="prev"]').disabled = this.i === 0;
    el.querySelector('[data-tut="next"]').textContent = this.i === PAGES.length - 1 ? "Let's play" : 'Next';
    const card = el.querySelector('.tut-card');
    card.classList.remove('flip'); void card.offsetWidth; card.classList.add('flip');
  }
}
