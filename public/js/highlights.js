// Best moments: when something big happens (a slap, a blackout, an ace, a cart tipped over, a crash on the way
// home...) the next few seconds of your screen are grabbed as a little flipbook. The best few play back on the
// results screen as a highlight reel. Everything stays in memory on this device only.

const W = 420; // flipbook frame width (px)
const KEEP = 5; // moments shown at the end
const MAX_LOOK = 14; // most moments looked at in one match (stops a beer-bong spammer filling memory)

export class Highlights {
  constructor() {
    this.list = [];
    this.cur = null;
    this.looked = 0;
    this._cv = null;
  }

  /** A new match: forget the last one. */
  reset() { this.list = []; this.cur = null; this.looked = 0; }

  /**
   * Something worth keeping happened. score: how good a moment it is (100 = ace / slap).
   * frames / every: how much to grab (default ~2.4 s), delay: wait before the first frame (ms).
   */
  moment(score, caption, { frames = 12, every = 200, delay = 0 } = {}) {
    if (this.cur) { if (score > this.cur.score + 15 && this.cur.frames.length < 3) this.cur = null; else return; }
    if (this.looked >= MAX_LOOK && score <= this._worst()) return;
    if (this.list.length >= KEEP && score <= this._worst()) return; // (wouldn't make the reel anyway)
    this.looked++;
    this.cur = { score, caption: String(caption).slice(0, 90), frames: [], want: frames, every, next: performance.now() + delay, at: Date.now() };
  }

  _worst() { return this.list.length < KEEP ? -1 : Math.min(...this.list.map((m) => m.score)); }

  /** Called right after every render (the drawing is only readable then). */
  afterRender(canvas) {
    const c = this.cur;
    if (!c || performance.now() < c.next || !canvas.width) return;
    c.next = performance.now() + c.every;
    try {
      const h = Math.round((W * canvas.height) / canvas.width);
      if (!this._cv) this._cv = document.createElement('canvas');
      const cv = this._cv;
      if (cv.width !== W || cv.height !== h) { cv.width = W; cv.height = h; }
      cv.getContext('2d').drawImage(canvas, 0, 0, W, h);
      c.frames.push(cv.toDataURL('image/jpeg', 0.62));
    } catch { this.cur = null; return; }
    if (c.frames.length >= c.want) this._done();
  }

  _done() {
    const c = this.cur;
    this.cur = null;
    if (!c || c.frames.length < 3) return;
    this.list.push(c);
    this.list.sort((a, b) => b.score - a.score || a.at - b.at);
    this.list.length = Math.min(this.list.length, KEEP);
  }

  /** The reel, in the order things happened. */
  reel() {
    if (this.cur && this.cur.frames.length >= 3) this._done();
    return this.list.slice().sort((a, b) => a.at - b.at);
  }
}

/** Plays a reel in an element: each moment's flipbook loops a couple of times, then the next one. */
export function playReel(el, reel) {
  clearInterval(el._reelT);
  if (!reel.length) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = `<div class="hl-title">🎬 Best Moments</div><div class="hl-stage"><img class="hl-img" alt=""><div class="hl-cap"></div></div><div class="hl-dots">${reel.map((_, i) => `<button class="hl-dot" data-i="${i}"></button>`).join('')}</div>`;
  const img = el.querySelector('.hl-img'), cap = el.querySelector('.hl-cap'), dots = [...el.querySelectorAll('.hl-dot')];
  let i = 0, f = 0, loops = 0;
  const show = (k) => { i = k; f = 0; loops = 0; cap.textContent = reel[i].caption; dots.forEach((d, j) => d.classList.toggle('on', j === i)); };
  dots.forEach((d) => (d.onclick = () => show(+d.dataset.i)));
  show(0);
  el._reelT = setInterval(() => {
    if (el.offsetParent === null) return; // (results screen not showing: don't bother)
    const m = reel[i];
    img.src = m.frames[f];
    f++;
    if (f >= m.frames.length) { f = 0; if (++loops >= 2) show((i + 1) % reel.length); }
  }, 170);
}
