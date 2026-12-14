// Little flat illustrations for the Customize / unlock cards: golfer portraits, hats, shirt patterns, clubs.
// (Drawn here as SVG so every card looks the same on every device, instead of whatever emoji the phone has.)
import { icon } from './icons.js';
import { BODY_TYPES } from './human.js';

const INK = '#15130f';
const svg = (inner, cls = '') => `<svg class="art ${cls}" viewBox="0 0 48 48" aria-hidden="true">${inner}</svg>`;
const st = `stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"`;

/** A golfer's face: skin, hair and eyes from the same table the 3D golfer is built from. */
export function portrait(id, shirt = '#3a7bff') {
  const t = BODY_TYPES[id] || BODY_TYPES.ace, s = t.skin, h = t.hairColor;
  const hair = {
    short: `<path d="M14 22c-1-9 5-13 10-13s11 3 10 13c-2-4-5-6-10-6s-8 2-10 6z" fill="${h}" ${st}/>`,
    buzz: `<path d="M15 21c0-7 4-11 9-11s9 4 9 11c-3-3-6-4-9-4s-6 1-9 4z" fill="${h}" opacity=".85"/>`,
    side: `<path d="M13 24c-2-10 4-15 11-15s12 4 11 12c-3-2-8-5-13-5-4 0-7 3-9 8z" fill="${h}" ${st}/>`,
    long: `<path d="M12 31c-3-14 3-22 12-22s15 8 12 22c-1-6-2-11-4-13-4 1-9 0-12-3-3 3-5 8-8 16z" fill="${h}" ${st}/>`,
    ponytail: `<path d="M14 22c-1-9 5-13 10-13s11 3 10 13c-2-4-5-6-10-6s-8 2-10 6z" fill="${h}" ${st}/><path d="M34 15c5 1 7 6 5 12-2-3-4-4-6-4z" fill="${h}" ${st}/>`,
    bun: `<path d="M14 22c-1-9 5-13 10-13s11 3 10 13c-2-4-5-6-10-6s-8 2-10 6z" fill="${h}" ${st}/><circle cx="24" cy="7" r="4.5" fill="${h}" ${st}/>`,
    bald: `<path d="M14 21c1-3 3-4 4-4M34 21c-1-3-3-4-4-4" stroke="${h}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  }[t.hair] || '';
  const beard = t.beard ? `<path d="M15 26c0 9 4 12 9 12s9-3 9-12c-2 4-5 5-9 5s-7-1-9-5z" fill="${h}" ${st}/>` : '';
  return svg(`
    <path d="M6 48c0-9 7-13 18-13s18 4 18 13z" fill="${shirt}" ${st}/>
    <rect x="20" y="30" width="8" height="8" fill="${s}" ${st}/>
    <ellipse cx="24" cy="23" rx="10" ry="12" fill="${s}" ${st}/>
    <ellipse cx="14" cy="24" rx="2" ry="3" fill="${s}" ${st}/><ellipse cx="34" cy="24" rx="2" ry="3" fill="${s}" ${st}/>
    ${hair}${beard}
    <circle cx="20" cy="24" r="1.5" fill="${t.eyes}"/><circle cx="28" cy="24" r="1.5" fill="${t.eyes}"/>
    <path d="M21 30c2 1.6 4 1.6 6 0" fill="none" ${st} stroke-width="1.3"/>`, 'portrait');
}

const HAT = {
  none: () => icon('ban', 'big'),
  cap: (c) => svg(`<path d="M10 31c0-10 6-16 15-16s13 6 13 16z" fill="${c}" ${st}/><path d="M30 31c3-1 9-1 14 1 0 3-5 3-9 2z" fill="${c}" ${st}/><circle cx="24" cy="15" r="1.6" fill="${INK}"/>`),
  visor: (c) => svg(`<path d="M8 20v10c0 3 5 5 12 5s12-2 12-5V20z" fill="${c}" ${st}/><ellipse cx="20" cy="20" rx="12" ry="4.5" fill="#1d2a22" ${st}/><path d="M8 29c4 2 8 2.6 12 2.6" fill="none" stroke="${INK}" stroke-width="1" opacity=".3"/><path d="M30 28c5-2.5 11-1.6 15 1.5-1 4-8 5.5-15 4z" fill="${c}" ${st}/>`),
  bucket: (c) => svg(`<path d="M13 32c0-9 3-15 11-15s11 6 11 15z" fill="${c}" ${st}/><path d="M6 33c2-3 10-3 18-3s16 0 18 3c-2 5-10 6-18 6S8 38 6 33z" fill="${c}" ${st}/>`),
  beanie: (c) => svg(`<path d="M11 34c0-10 5-16 13-16s13 6 13 16z" fill="${c}" ${st}/><path d="M24 18v-6M16 11h16" ${st} fill="none"/><path d="M24 11c-2-4 2-7 4-4" fill="none" ${st}/>`),
  cowboy: (c) => svg(`<path d="M16 28c-1-9 1-13 5-12 1 1 2 3 3 3s2-2 3-3c4-1 6 3 5 12z" fill="${c}" ${st}/><path d="M4 26c3 3 8 6 20 6s17-3 20-6c-1 7-9 11-20 11S5 33 4 26z" fill="${c}" ${st}/>`),
  party: () => svg(`<path d="M24 5l12 33H12z" fill="#e0583f" ${st}/><path d="M17 24l15-6M14 33l21-8" stroke="#efe3c4" stroke-width="2.4" fill="none"/><circle cx="24" cy="6" r="3" fill="#efb03a" ${st}/>`),
  tophat: () => svg(`<rect x="14" y="8" width="20" height="26" rx="1.5" fill="#2a2f3a" ${st}/><rect x="14" y="26" width="20" height="5" fill="#c4432f"/><path d="M6 34c0-2 5-3 18-3s18 1 18 3c0 3-6 4-18 4S6 37 6 34z" fill="#2a2f3a" ${st}/>`),
  viking: () => svg(`<path d="M11 33c0-10 5-16 13-16s13 6 13 16z" fill="#9aa1a8" ${st}/><path d="M22 33v-9" ${st} fill="none"/><path d="M11 26c-6 0-8-6-6-12 2 4 5 6 8 7zM37 26c6 0 8-6 6-12-2 4-5 6-8 7z" fill="#efe3c4" ${st}/>`),
  crown: () => svg(`<path d="M8 34l-2-20 11 10 7-14 7 14 11-10-2 20z" fill="#efb03a" ${st}/><circle cx="24" cy="29" r="2.4" fill="#e0583f" ${st}/><circle cx="14" cy="29" r="1.8" fill="#6fa8e8" ${st}/><circle cx="34" cy="29" r="1.8" fill="#6fa8e8" ${st}/>`),
  halo: () => svg(`<ellipse cx="24" cy="22" rx="14" ry="5" fill="none" stroke="${INK}" stroke-width="6.5"/><ellipse cx="24" cy="22" rx="14" ry="5" fill="none" stroke="#f3d56a" stroke-width="3.6"/>`),
};

export const PATTERN_FILL = {
  solid: (c) => `<rect width="48" height="48" fill="${c}"/>`,
  stripes: (c) => `<rect width="48" height="48" fill="${c}"/>${[0, 1, 2, 3].map((i) => `<rect y="${6 + i * 12}" width="48" height="5" fill="#fff" opacity=".85"/>`).join('')}`,
  argyle: (c) => `<rect width="48" height="48" fill="${c}"/>${[[24, 12], [12, 24], [36, 24], [24, 36]].map(([x, y]) => `<path d="M${x} ${y - 11}l11 11-11 11-11-11z" fill="#fff" opacity=".8"/>`).join('')}`,
  polka: (c) => `<rect width="48" height="48" fill="${c}"/>${[[10, 10], [30, 10], [20, 24], [40, 24], [10, 38], [30, 38]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="#fff" opacity=".9"/>`).join('')}`,
  plaid: (c) => `<rect width="48" height="48" fill="${c}"/>${[8, 28].map((x) => `<rect x="${x}" width="9" height="48" fill="#111" opacity=".45"/><rect y="${x}" width="48" height="9" fill="#111" opacity=".45"/>`).join('')}<rect x="22" width="2" height="48" fill="#fff" opacity=".7"/><rect y="22" width="48" height="2" fill="#fff" opacity=".7"/>`,
  hawaiian: (c) => `<rect width="48" height="48" fill="${c}"/>${[[12, 14], [34, 12], [22, 32], [40, 36], [8, 40]].map(([x, y]) => `<g transform="translate(${x} ${y})" fill="#fff" opacity=".9">${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-4.5" rx="2.6" ry="4.2" transform="rotate(${a})"/>`).join('')}<circle r="2" fill="#efb03a"/></g>`).join('')}`,
  tuxedo: () => `<rect width="48" height="48" fill="#17181c"/><path d="M24 0l8 14-8 34-8-34z" fill="#f4f1e6"/><path d="M19 15l5 4 5-4-5-3z" fill="#c4432f"/>`,
};
export const patternSwatch = (id, color = '#3a7bff') => svg(`<rect x="3" y="3" width="42" height="42" rx="3" fill="${INK}"/><svg x="5" y="5" width="38" height="38" viewBox="0 0 48 48" preserveAspectRatio="xMidYMid slice">${(PATTERN_FILL[id] || PATTERN_FILL.solid)(color)}</svg>`, 'swatch');

const CLUB = { classic: ['#c9d0d6', '#8a939c'], black: ['#2b2e33', '#101114'], wood: ['#b07a46', '#6e4624'], candy: ['#ffffff', '#e0583f'], neon: ['#56ff9b', '#18b865'], lava: ['#ff7a2e', '#8f1d0a'], gold: ['#f6d263', '#b9861b'] };
export const clubArt = (id) => {
  // grip at the top right, shaft running down to the head sitting on the ground at the bottom left (a driver/wood)
  const [a, b] = CLUB[id] || CLUB.classic;
  const grip = id === 'candy' ? '#e0583f' : id === 'gold' ? '#6b4716' : '#26282d';
  return svg(
    `<path d="M36 5L18 35" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M36 5L18 35" stroke="${a}" stroke-width="2.4" stroke-linecap="round"/>` +
    (id === 'candy' ? '<path d="M31 13.6l2.6 1.6M27 20.3l2.6 1.6M23 27l2.6 1.6" stroke="#e0583f" stroke-width="2.4"/>' : '') +
    `<path d="M36 5L31.4 12.7" stroke="${INK}" stroke-width="6.6" stroke-linecap="round"/><path d="M36 5L31.4 12.7" stroke="${grip}" stroke-width="4.2" stroke-linecap="round"/>` +
    // a wood: boxy head, flat sole, grooved face plate, black ferrule where the shaft goes in
    `<path d="M18.4 33.6c-5.6.2-10.7 2.8-11.1 7.4-.2 2.4 1.7 4.2 4.4 4.2h15.2c3.8 0 6.4-2.3 6.5-5.3.2-4.2-5-6.5-15-6.3z" fill="${b}" ${st}/>` +
    `<path d="M10.6 40c2.6-2.6 7.6-3.9 13.6-3.4" stroke="${a}" stroke-width="1.7" opacity=".9" fill="none" stroke-linecap="round"/>` +
    `<path d="M26.6 38.2l4.8 1.2c.4 1.8 0 3.3-1.2 4.2h-3.4z" fill="${a}" opacity=".95"/>` +
    `<path d="M27.4 40.4h3.4M27.2 42.2h3.1" stroke="${INK}" stroke-width=".7" opacity=".55"/>` +
    `<path d="M10.6 44.6h18.6" stroke="${INK}" stroke-width="1" opacity=".3"/>` +
    `<path d="M17.2 31.4l2.6 2.2" stroke="${INK}" stroke-width="4.6" stroke-linecap="round"/>`
  );
};

const VICTORY = { jump: 'party', dance: 'star', spin: 'ice', flex: 'bolt', twirl: 'wheel', backflip: 'flame' };

/** The picture for one Customize / unlock card. */
export function itemArt(cat, id, opts = {}) {
  if (cat === 'character') return portrait(id);
  if (cat === 'hat') return (HAT[id] || HAT.cap)(opts.hatColor || '#e9a92a');
  if (cat === 'pattern') return patternSwatch(id, opts.shirt);
  if (cat === 'club') return clubArt(id);
  if (cat === 'victory') return icon(VICTORY[id] || 'party', 'big');
  return icon('golf', 'big');
}

// ---- Pro Shop products: flat label-style drawings (beers, tins, carts) ----
const fillst = (f) => `fill="${f}" ${st}`;
const can = (body, label, band) => svg(`<rect x="14" y="8" width="20" height="33" rx="3.5" ${fillst(body)}/><rect x="14" y="17" width="20" height="14" fill="${label}" stroke="${INK}" stroke-width="1.6"/><path d="M14 11h20M14 38h20" stroke="${INK}" stroke-width="1.4" opacity=".55"/><circle cx="24" cy="24" r="3.2" fill="${band}"/>`);
const SHOP_ART = {
  'beer-basic': () => svg(`<path d="M13 14h17v24a3 3 0 0 1-3 3H16a3 3 0 0 1-3-3z" ${fillst('#e9a92a')}/><path d="M30 18h4a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-4" fill="none" stroke="${INK}" stroke-width="3.2"/><path d="M13 14c0-4 3-6 6-5 2-3 7-3 9 0 3-1 4 2 2 5z" fill="#f6f1de" ${st}/><path d="M18 20v14M24 20v14" stroke="#fff3c8" stroke-width="2" opacity=".6" stroke-linecap="round"/>`),
  'beer-ultra': () => can('#f1ead2', '#7fa6d6', '#fff'),
  'beer-ipa': () => svg(`<path d="M12 8h24l-3 31a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3z" ${fillst('#e48a2c')}/><path d="M13 8h22l-.5 6h-21z" fill="#f6f1de" ${st}/><circle cx="21" cy="27" r="1.3" fill="#fff" opacity=".7"/><circle cx="27" cy="22" r="1.1" fill="#fff" opacity=".7"/><circle cx="25" cy="33" r="1.4" fill="#fff" opacity=".7"/>`),
  'beer-champ': () => svg(`<path d="M21 4h6v4l2 6c1 3 3 6 3 10v15a3 3 0 0 1-3 3H19a3 3 0 0 1-3-3V24c0-4 2-7 3-10l2-6z" ${fillst('#2f6b3d')}/><rect x="20.5" y="4" width="7" height="6" fill="#efb03a" stroke="${INK}" stroke-width="1.4"/><rect x="16" y="26" width="16" height="10" fill="#f1e6cc" stroke="${INK}" stroke-width="1.4"/><circle cx="24" cy="31" r="2.2" fill="#c4432f"/>`),
  'pedialyte': () => svg(`<path d="M18 5h12v5l3 5v24a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3V15l3-5z" ${fillst('#e9eef3')}/><rect x="17" y="3" width="14" height="5" rx="1.5" fill="#d9533d" stroke="${INK}" stroke-width="1.4"/><rect x="15" y="20" width="18" height="12" fill="#3f8ed6" stroke="${INK}" stroke-width="1.4"/><path d="M24 22v8M20 26h8" stroke="#fff" stroke-width="2.4"/>`),
  'zyn': () => svg(`<ellipse cx="24" cy="33" rx="17" ry="7" ${fillst('#1d6b45')}/><path d="M7 33v-9c0 4 7 7 17 7s17-3 17-7v9" fill="#1d6b45" ${st}/><ellipse cx="24" cy="24" rx="17" ry="7" ${fillst('#2f9d63')}/><ellipse cx="24" cy="24" rx="9" ry="3.4" fill="#e8f7ee" stroke="${INK}" stroke-width="1.2"/>`),
  'zyn-max': () => svg(`<ellipse cx="24" cy="33" rx="17" ry="7" ${fillst('#2b6a96')}/><path d="M7 33v-9c0 4 7 7 17 7s17-3 17-7v9" fill="#2b6a96" ${st}/><ellipse cx="24" cy="24" rx="17" ry="7" ${fillst('#5fb4e6')}/><ellipse cx="24" cy="24" rx="9" ry="3.4" fill="#eaf6fd" stroke="${INK}" stroke-width="1.2"/><path d="M24 20v8M20 22l8 4M28 22l-8 4" stroke="${INK}" stroke-width="1" opacity=".6"/>`),
  // a red-capped toadstool: cream stem with a skirt, gilled underside, white spots, a few violet sparkles
  'shroom': () => svg(`<path d="M17.5 28c.2 6-1.6 10.4-4.4 13.6h21.8c-2.8-3.2-4.6-7.6-4.4-13.6z" ${fillst('#f1e6cc')}/><path d="M19 30c.2 4-.6 7-2.2 9.6M29 30c-.2 4 .6 7 2.2 9.6" stroke="#cdb98d" stroke-width="1.2" fill="none" stroke-linecap="round" opacity=".8"/><ellipse cx="24" cy="28.4" rx="15.6" ry="4" ${fillst('#e0cf9f')}/><path d="M8 28c0-12 7-21 16-21s16 9 16 21c0 1.8-5 3-16 3S8 29.8 8 28z" ${fillst('#d9382f')}/><path d="M12.6 20c1.6-6 6-10 11.4-10" stroke="#ff8a78" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".85"/><circle cx="16.4" cy="21" r="3.1" fill="#fff" stroke="${INK}" stroke-width="1.3"/><circle cx="26.6" cy="14.2" r="2.6" fill="#fff" stroke="${INK}" stroke-width="1.3"/><circle cx="33.4" cy="22.4" r="3.4" fill="#fff" stroke="${INK}" stroke-width="1.3"/><circle cx="24" cy="24.4" r="2" fill="#fff" stroke="${INK}" stroke-width="1.1"/><path d="M40 5l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" fill="#c9a5ff" stroke="${INK}" stroke-width=".9" stroke-linejoin="round"/><path d="M6.6 9l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="#8fe3ff" stroke="${INK}" stroke-width=".7" stroke-linejoin="round"/>`),
  'fireball': () => svg(`<path d="M13.6 17h20.8l-3 25.2a2.6 2.6 0 0 1-2.6 2.3H19.2a2.6 2.6 0 0 1-2.6-2.3z" ${fillst('#e3f2f4')}/><path d="M14.7 26h18.6l-1.4 16a2.6 2.6 0 0 1-2.6 2.5H18.7a2.6 2.6 0 0 1-2.6-2.5z" fill="#c23d17"/><path d="M14.7 26h18.6" stroke="#ff9a52" stroke-width="1.6"/><path d="M18.6 29l.8 11" stroke="#ffd1a0" stroke-width="1.8" stroke-linecap="round" opacity=".75"/><path d="M13.6 17h20.8l-3 25.2a2.6 2.6 0 0 1-2.6 2.3H19.2a2.6 2.6 0 0 1-2.6-2.3z" fill="none" ${st}/><path d="M14 17c-2.8-5 .2-8.6 2.6-11.8.5 3.2 2 4.2 3 5.2.2-4.4 2.4-8 5.4-10.4-.2 4.4 1.8 6.6 4 8.6 1.2-1.6 1.7-3.4 1.5-5.6 3.6 3.2 4.6 9.4 1.6 14.4z" ${fillst('#f2762a')}/><path d="M19.4 17c-1.2-3.2.2-5.4 1.8-7.6.6 2.2 1.6 3.2 2.4 4.2 1-1.2 1.6-2.8 1.5-4.4 2.4 2.2 3.2 5 1.8 7.8z" ${fillst('#ffd23f')}/>`),
  'angel': () => svg(`<g transform="translate(0 2)"><path d="M20 30c-2-9-9.5-14.5-17-12.8.6 5 2.6 8.4 5.6 10-2 1-3 2.8-3.2 4.6 3 1.2 6 .4 8-.8-.8 1.8-.6 3.6.6 4.8 3 0 5.2-1.8 6-4z" ${fillst('#ffffff')}/><path d="M5 20.6c4 1 8 4.4 10 9.2M4.6 25.6c3 .8 6 2.6 8 5.4" stroke="#c9d6e8" stroke-width="1.3" fill="none" stroke-linecap="round"/><g transform="matrix(-1 0 0 1 48 0)"><path d="M20 30c-2-9-9.5-14.5-17-12.8.6 5 2.6 8.4 5.6 10-2 1-3 2.8-3.2 4.6 3 1.2 6 .4 8-.8-.8 1.8-.6 3.6.6 4.8 3 0 5.2-1.8 6-4z" ${fillst('#ffffff')}/><path d="M5 20.6c4 1 8 4.4 10 9.2M4.6 25.6c3 .8 6 2.6 8 5.4" stroke="#c9d6e8" stroke-width="1.3" fill="none" stroke-linecap="round"/></g><circle cx="24" cy="27" r="7.4" ${fillst('#ffdcb5')}/><circle cx="21.2" cy="26.6" r="1.1" fill="${INK}"/><circle cx="26.8" cy="26.6" r="1.1" fill="${INK}"/><path d="M21.6 30.2c1.4 1.4 3.4 1.4 4.8 0" stroke="${INK}" stroke-width="1.2" fill="none" stroke-linecap="round"/><circle cx="19.6" cy="29.2" r="1.3" fill="#ff9d8d" opacity=".7"/><circle cx="28.4" cy="29.2" r="1.3" fill="#ff9d8d" opacity=".7"/><path d="M17.6 24c.8-4.2 3.6-6.4 6.4-6.4s5.6 2.2 6.4 6.4c-2.6-2.4-4-2.6-6.4-2.6s-3.8.2-6.4 2.6z" ${fillst('#e8b54a')}/><ellipse cx="24" cy="12.4" rx="8.6" ry="3.2" fill="none" stroke="${INK}" stroke-width="5"/><ellipse cx="24" cy="12.4" rx="8.6" ry="3.2" fill="none" stroke="#ffd84a" stroke-width="2.6"/><path d="M18.6 11.2c1.6-.8 3.4-1.2 5.4-1.2" stroke="#fff6bf" stroke-width="1" fill="none" stroke-linecap="round"/><path d="M40.4 7l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" fill="#fff3a0" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"/></g>`),
  'bong': () => svg(`<path d="M8 6h22l-8 12v8h-6v-8z" ${fillst('#c9d0d6')}/><path d="M19 26v7c0 5 4 8 9 8h8" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><path d="M19 26v7c0 5 4 8 9 8h8" fill="none" stroke="#efb03a" stroke-width="3.6" stroke-linecap="round"/><rect x="34" y="37" width="8" height="8" rx="2" ${fillst('#efe3c4')}/>`),
};
const cart = (body, roof, big, stripe) => svg(`<rect x="6" y="${big ? 7 : 9}" width="34" height="3.6" ${fillst(roof)}/><path d="M10 12v11M36 12v11" stroke="${INK}" stroke-width="2"/><path d="M4 24h38l-2 9H6z" ${fillst(body)}/>${stripe ? `<path d="M6 28h34" stroke="${stripe}" stroke-width="2.4"/>` : ''}<rect x="12" y="19" width="12" height="5" rx="1.4" fill="#efe3c4" stroke="${INK}" stroke-width="1.4"/><circle cx="12" cy="36" r="${big ? 6.4 : 4.6}" fill="#23262b" ${st}/><circle cx="35" cy="36" r="${big ? 6.4 : 4.6}" fill="#23262b" ${st}/><circle cx="12" cy="36" r="1.8" fill="#9aa1a8"/><circle cx="35" cy="36" r="1.8" fill="#9aa1a8"/>`);
SHOP_ART['cart-basic'] = () => cart('#a9392a', '#efe3c4');
SHOP_ART['cart-turbo'] = () => cart('#e9a92a', '#23262b', false, '#15130f');
SHOP_ART['cart-monster'] = () => cart('#2a2f3a', '#c4432f', true, '#efb03a');

/** The picture for a Pro Shop product (falls back to its icon). */
export const shopArt = (it) => (SHOP_ART[it.id] ? SHOP_ART[it.id]() : icon('shop', 'big'));
