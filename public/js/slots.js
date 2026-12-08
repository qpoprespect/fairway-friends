// The gamble machine in the Pro Shop: 3 reels, ~93% payback (you hit something about half the time).
import { addMoney } from './shop.js';

export const SYMBOLS = [['🍺', 5], ['⛳', 5], ['🏌️', 4], ['🟢', 3], ['💰', 2], ['7️⃣', 1]];
export const BETS = [10, 25, 50, 100, 500, 1000];
const TOTAL = SYMBOLS.reduce((s, [, w]) => s + w, 0);

export function randomSymbol() {
  let r = Math.random() * TOTAL;
  for (const [s, w] of SYMBOLS) { if ((r -= w) < 0) return s; }
  return SYMBOLS[0][0];
}

/** Multiplier for a result: 7️⃣7️⃣7️⃣ 25x, 💰💰💰 12x, any other three 6x, any pair 1.4x. */
export function payoutFor([a, b, c]) {
  if (a === b && b === c) return a === '7️⃣' ? 25 : a === '💰' ? 12 : 6;
  if (a === b || b === c || a === c) return 1.4;
  return 0;
}

/** Spin for `bet` dollars. Takes the bet, pays out, saves. Returns { ok, reels, mult, win, msg }. */
export function spin(profile, bet) {
  if (!BETS.includes(bet)) return { ok: false, msg: 'Pick a bet' };
  if (profile.money < bet) return { ok: false, msg: `You need $${bet} to bet $${bet}` };
  const reels = [randomSymbol(), randomSymbol(), randomSymbol()];
  const mult = payoutFor(reels);
  const win = Math.round(bet * mult);
  addMoney(profile, win - bet);
  const msg = mult >= 25 ? `💥 JACKPOT!!! +$${win}` : mult >= 12 ? `💰 BIG WIN! +$${win}` : mult >= 6 ? `🔥 Three of a kind! +$${win}` : mult > 0 ? `Pair — +$${win}` : 'Nothing. The house always wins 😈';
  return { ok: true, reels, mult, win, msg };
}
