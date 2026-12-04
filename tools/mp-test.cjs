// Two real browsers: host creates lobby via UI, guest joins with the code, both play to the results screen.
const { chromium } = require('playwright');
const out = '/tmp/claude-0/shots/mp';
require('fs').mkdirSync(out, { recursive: true });
const BOT = async (page) => page.evaluate(async () => {
  const g = window.__app.game;
  if (!g || !g.isMyTurn()) return false;
  const { simulateShot } = await import('/shared/physics.js');
  const f = g.field;
  const pos = g._ballPhysPos(g.myId);
  const t = f.aimTarget(pos.x, pos.z, 230);
  const base = Math.atan2(t.x - pos.x, t.z - pos.z);
  let best = null;
  for (let p = 0.1; p <= 1; p += 0.06) for (const dy of [0, -0.05, 0.05, -0.1, 0.1]) {
    const r = simulateShot(f, { start: [pos.x, pos.y, pos.z], yaw: base + dy, club: g.aim.club, power: p, wind: g.snap.wind, t0: g.net.serverNow() / 1000 + 0.38, seed: 3 });
    const sc = r.final.holed ? -1 : Math.hypot(r.final.pos[0] - f.pin.x, r.final.pos[2] - f.pin.z) + (r.final.penalty ? 99 : 0);
    if (!best || sc < best.sc) best = { sc, p, y: base + dy };
  }
  g.aim.yaw = best.y;
  g._shoot(best.p * (0.95 + Math.random() * 0.1));
  return true;
});
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const mk = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 650 } });
    const page = await ctx.newPage();
    await page.addInitScript((n) => {
      localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'low', master: 0 }));
      localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: n, level: 5, xp: 10, cosmetics: { character: n === 'Host' ? 'bear' : 'robot', hat: n === 'Host' ? 'cowboy' : 'tophat', shirt: n === 'Host' ? '#e94b4b' : '#3ccf6e' } }));
    }, name);
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(name + ' pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(name + ': ' + m.text()); });
    await page.goto('http://localhost:3000/');
    await page.waitForTimeout(2500);
    return page;
  };
  const A = await mk('Host'), B = await mk('Guest');
  await A.click('#scr-title [data-goto="scr-friends"]');
  await A.waitForTimeout(500);
  await A.click('#btn-create');
  await A.waitForTimeout(400);
  await A.click('#modal .modal-buttons button >> nth=0');
  await A.waitForTimeout(1500);
  const code = (await A.textContent('#lobby-code')).trim();
  console.log('room code', code);
  await B.click('#scr-title [data-goto="scr-friends"]');
  await B.waitForTimeout(500);
  await B.fill('#join-code', code);
  await B.click('#btn-join');
  await B.waitForTimeout(1500);
  await A.selectOption('#lobby-mode', 'mini');
  await A.waitForTimeout(500);
  await A.selectOption('#lobby-holes', 'short');
  await A.fill('#lobby-chat-input', 'gl hf!'); await A.press('#lobby-chat-input', 'Enter');
  await A.waitForTimeout(1200);
  await A.screenshot({ path: out + '/lobby-host.png' });
  await B.screenshot({ path: out + '/lobby-guest.png' });
  console.log('guest sees players:', await B.$$eval('.pslot.filled', (e) => e.length), 'course:', await B.textContent('#lobby-course'));
  await A.click('#lobby-start');
  let shots = 0, snapIdx = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 8 * 60 * 1000) {
    await A.waitForTimeout(700);
    const fin = await Promise.all([A, B].map((p) => p.evaluate(() => document.getElementById('scr-results').classList.contains('active'))));
    if (fin[0] && fin[1]) break;
    for (const [p, n] of [[A, 'A'], [B, 'B']]) {
      if (await BOT(p)) {
        shots++;
        console.log('shot by', n);
        if (snapIdx < 3) {
          const other = p === A ? B : A;
          await other.waitForTimeout(1500);
          await other.screenshot({ path: `${out}/spectate${snapIdx}.png` });
          snapIdx++;
        }
      }
    }
  }
  await A.waitForTimeout(2500);
  await A.screenshot({ path: out + '/results-host.png' });
  await B.screenshot({ path: out + '/results-guest.png' });
  console.log('results host:', (await A.textContent('#res-table')).replace(/\s+/g, ' '));
  console.log('results guest:', (await B.textContent('#res-table')).replace(/\s+/g, ' '));
  console.log('shots', shots, 'errors:', [...A.errors, ...B.errors].join('\n'));
  // back to lobby
  await A.click('#res-lobby'); await A.waitForTimeout(800);
  console.log('host back in lobby:', await A.evaluate(() => document.getElementById('scr-lobby').classList.contains('active')));
  await browser.close();
})();
