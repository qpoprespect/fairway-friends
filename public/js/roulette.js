// The roulette wheel in the Pro Shop: red or black only, any amount, a straight 50/50. Win and you double it.
import { addMoney } from './shop.js';

/** Spin for `bet` dollars on 'red' or 'black'. Takes the bet, pays out, saves. Returns { ok, color, slot, win, msg }. */
export function spinRoulette(profile, bet, pick) {
  bet = Math.floor(+bet || 0);
  if (pick !== 'red' && pick !== 'black') return { ok: false, msg: 'Pick red or black' };
  if (bet < 1) return { ok: false, msg: 'Bet at least $1' };
  if ((profile.money || 0) < bet) return { ok: false, msg: `You only have $${profile.money || 0}` };
  const slot = Math.floor(Math.random() * 36); // 36 pockets, alternating red (even) and black (odd)
  const color = slot % 2 === 0 ? 'red' : 'black';
  const won = color === pick;
  addMoney(profile, won ? bet : -bet);
  return { ok: true, color, slot, win: won ? bet * 2 : 0, msg: won ? `🔥 ${color.toUpperCase()}! You doubled it: +$${bet}` : `${color.toUpperCase()}. You lost $${bet} 😈` };
}
