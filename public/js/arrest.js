// "You're under arrest": the screen you get when the cops catch you on the drive home (you stopped, or somebody
// else got home first and called them). Your own is a full-screen booking photo with the lights going; a friend's
// being arrested is a smaller mugshot card that slides in at the top.
import { portrait } from './itemart.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const bookingNo = (pid) => { let h = 7; for (const ch of String(pid)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return String(1000 + (h % 9000)); };

function card(game, pid, name) {
  const mine = pid === game.myId;
  const cos = (mine ? game.app?.profile?.cosmetics : game.snap?.players?.find((p) => p.id === pid)?.cosmetics) || {};
  const face = portrait(cos.character, cos.shirt || game.playerColor?.(pid) || '#3a7bff');
  return `<div class="arrest-card">
      <div class="mug"><div class="chart"></div><div class="face">${face}</div><div class="arrest-stamp">ARRESTED</div></div>
      <div class="slate">
        <div class="pd">Bogeys &amp; Brews P.D.</div>
        <div class="nm">${esc(name)}</div>
        <div class="row"><span>Booking</span><b>#${bookingNo(pid)}</b></div>
        <div class="row"><span>Charge</span><b>Drunk driving (golf cart)</b></div>
      </div>
    </div>`;
}

/** @param opts {pid, by (who got home first), why, self (full screen) } */
export function showArrested(game, { pid, by = null, why = '', self = true } = {}) {
  const name = pid === game.myId ? game.playerName?.(pid) || 'You' : game.playerName?.(pid) || 'Someone';
  const reason = by ? `${esc(by)} got home first and called the cops` : esc(why ? `You ${why}` : 'Caught driving drunk');
  if (!self) { // a friend, smaller, stacked at the top
    let box = document.getElementById('arrest-toasts');
    if (!box) { box = document.createElement('div'); box.id = 'arrest-toasts'; document.body.appendChild(box); }
    while (box.children.length >= 3) box.firstChild.remove();
    const el = document.createElement('div'); el.className = 'arrest-mini';
    el.innerHTML = card(game, pid, name) + `<div class="arrest-why">${by ? `${esc(by)} got home first` : esc(why || 'Got caught')}</div>`;
    box.appendChild(el);
    setTimeout(() => el.classList.add('out'), 3400); setTimeout(() => el.remove(), 3900);
    return el;
  }
  document.getElementById('arrest')?.remove();
  const el = document.createElement('div'); el.id = 'arrest'; el.className = 'arrest';
  el.innerHTML = `<div class="arrest-strobe"></div><div class="arrest-vig"></div><div class="arrest-flash"></div>
    ${card(game, pid, name)}
    <div class="arrest-head">You're under arrest</div>
    <div class="arrest-why">${reason}</div>
    <div class="arrest-sub">You have the right to remain wasted</div>`;
  document.body.appendChild(el);
  game.app?.audio?.wall?.(0.7);
  let gone = false;
  const close = () => { if (gone) return; gone = true; el.classList.add('out'); setTimeout(() => el.remove(), 600); window.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') close(); };
  setTimeout(() => { el.addEventListener('click', close); window.addEventListener('keydown', onKey); }, 900);
  setTimeout(close, 5600);
  return el;
}
