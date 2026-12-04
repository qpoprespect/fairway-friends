// Two real browsers: host creates lobby via UI, guest joins with the code, both play to the results screen.
const { chromium } = require('playwright');
const out = '/tmp/claude-0/shots/mproam';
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
  await A.waitForTimeout(1500);
  const code = (await A.textContent('#lobby-code')).trim();
  await B.click('#scr-title [data-goto="scr-friends"]');
  await B.waitForTimeout(500);
  await B.fill('#join-code', code);
  await B.click('#btn-join');
  await B.waitForTimeout(1500);
  await A.selectOption('#lobby-holes', 'short');
  await A.waitForTimeout(800);
  await A.click('#lobby-start');
  // both tee off
  let teed = 0;
  const t0 = Date.now();
  while (teed < 2 && Date.now() - t0 < 120000) {
    await A.waitForTimeout(500);
    for (const p of [A, B]) if (await BOT(p)) teed++;
  }
  console.log('teed', teed);
  await A.waitForFunction(() => { const g = window.__app.game; return g.snap.turn == null && !g.playback && g.roam.meRoaming(); }, null, { timeout: 400000 });
  await B.waitForFunction(() => { const g = window.__app.game; return g.snap.turn == null && !g.playback && g.roam.meRoaming(); }, null, { timeout: 400000 });
  const ids = await Promise.all([A, B].map((p) => p.evaluate(() => window.__app.game.myId)));
  // Host drives cart 0, Guest rides shotgun
  await A.evaluate(() => { const g = window.__app.game, c = g.roam.carts[0], me = g.roam.pos[g.myId]; me.x = c.rx + 1.2; me.z = c.rz; g.roam.interact(); });
  await A.waitForTimeout(800);
  await B.evaluate(() => { const g = window.__app.game, c = g.roam.carts[0], me = g.roam.pos[g.myId]; me.x = c.rx - 1.2; me.z = c.rz; g.roam.interact(); });
  await B.waitForTimeout(800);
  console.log('cart seats seen by guest', await B.evaluate(() => { const c = window.__app.game.roam.carts[0]; return [c.driver, c.pass]; }), ids);
  await A.keyboard.down('KeyW');
  await A.waitForTimeout(4000);
  await A.keyboard.up('KeyW');
  await A.waitForTimeout(800);
  const cartA = await A.evaluate(() => { const c = window.__app.game.roam.carts[0]; return [c.rx.toFixed(1), c.rz.toFixed(1)]; });
  const cartB = await B.evaluate(() => { const c = window.__app.game.roam.carts[0]; return [c.rx.toFixed(1), c.rz.toFixed(1)]; });
  const guestPos = await B.evaluate(() => { const g = window.__app.game, ch = g.chars.get(g.myId); return [ch.root.position.x.toFixed(1), ch.root.position.z.toFixed(1), ch.state]; });
  console.log('cart on host', cartA, 'cart on guest', cartB, 'guest char', guestPos);
  await B.screenshot({ path: out + '/guest-riding.png' });
  // Host hops out, shotguns: guest should see it
  await A.keyboard.press('KeyF');
  await A.waitForTimeout(400);
  await A.keyboard.press('KeyB');
  await B.waitForTimeout(1200);
  console.log('guest sees host state', await B.evaluate((id) => window.__app.game.chars.get(id).state, ids[0]));
  await B.screenshot({ path: out + '/guest-sees-shotgun.png' });
  // Guest walks to its ball (teleport the walk), gets the turn
  await B.keyboard.press('KeyF');
  await B.waitForTimeout(400);
  await B.evaluate(() => { const g = window.__app.game, sb = g.snap.balls[g.myId], me = g.roam.pos[g.myId]; me.x = sb.pos[0] + 1; me.z = sb.pos[2] + 1; });
  await B.waitForFunction(() => window.__app.game.isMyTurn(), null, { timeout: 30000 });
  console.log('guest got to the ball first and is up. host sees turn =', await A.evaluate(() => window.__app.game.snap.turn), 'guest id', ids[1]);
  const hostView = await A.evaluate((id) => { const g = window.__app.game, p = g.roam.pos[id]; return p ? [p.rx.toFixed(1), p.rz.toFixed(1)] : null; }, ids[1]);
  console.log('host sees guest walking pos', hostView);
  await A.screenshot({ path: out + '/host.png' });
  console.log('errors:', [...A.errors, ...B.errors].join('\n'));
  await browser.close();
})();
