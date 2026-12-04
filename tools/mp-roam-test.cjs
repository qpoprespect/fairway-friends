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
  await A.waitForTimeout(400);
  await A.click('#modal .modal-buttons button >> nth=0');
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
  // Host jumps in their own cart and rams the Guest's cart
  const own = (p) => p.evaluate(() => { const g = window.__app.game; return g.roam.carts.find((c) => c.owner === g.myId).id; });
  const [cA, cB] = [await own(A), await own(B)];
  console.log('own carts', cA, cB);
  await B.evaluate((cB) => { const g = window.__app.game, c = g.roam.carts[cB], me = g.roam.pos[g.myId]; me.x = c.rx + 1.2; me.z = c.rz; g.roam.interact(); }, cB);
  await B.waitForTimeout(1200);
  await A.evaluate(([cA, cB]) => {
    const g = window.__app.game, c = g.roam.carts[cA], t = g.roam.carts[cB], me = g.roam.pos[g.myId];
    me.x = c.rx + 1.2; me.z = c.rz; g.roam.interact();
    // line up 5 m behind their cart, pointing at it, already moving
    const yaw = t.ryaw; c.x = c.rx = t.rx - Math.sin(yaw) * 5; c.z = c.rz = t.rz - Math.cos(yaw) * 5; c.yaw = c.ryaw = yaw; c.sp = 11;
    g.keys.KeyW = true;
  }, [cA, cB]);
  await A.waitForFunction((cB) => !!window.__app.game.roam.carts[cB].tip, cB, { timeout: 60000 });
  await A.evaluate(() => { window.__app.game.keys.KeyW = false; });
  await B.waitForFunction((cB) => !!window.__app.game.roam.carts[cB].tip, cB, { timeout: 30000 });
  await B.waitForTimeout(500);
  console.log('guest sees own cart tipped; guest in cart?', await B.evaluate(() => { const g = window.__app.game; return !!g.roam.cartOf(g.myId) + ' state ' + g.chars.get(g.myId).state; }));
  await B.screenshot({ path: out + '/guest-tipped.png' });
  await A.screenshot({ path: out + '/host-tipped.png' });
  // now run the guest over on foot
  await B.waitForTimeout(4000);
  await A.evaluate((gid) => {
    const g = window.__app.game, c = g.roam.cartOf(g.myId), p = g.roam.pos[gid];
    const yaw = c.ryaw; c.x = c.rx = p.rx - Math.sin(yaw) * 4; c.z = c.rz = p.rz - Math.cos(yaw) * 4; c.sp = 9; g.keys.KeyW = true;
  }, ids[1]);
  await B.waitForFunction(() => { const g = window.__app.game; return g.roam.isKnocked(g.myId); }, null, { timeout: 60000 });
  await A.evaluate(() => { window.__app.game.keys.KeyW = false; });
  await B.waitForTimeout(400);
  console.log('guest knocked over:', await B.evaluate(() => window.__app.game.chars.get(window.__app.game.myId).state));
  await A.screenshot({ path: out + '/host-knock.png' });
  // beer chart: guest slams one, host sees it
  await B.waitForTimeout(3500);
  await B.keyboard.press('KeyB');
  await A.waitForTimeout(1500);
  console.log('host beer chart', await A.evaluate(() => JSON.stringify(window.__app.game.snap.beers)), await A.textContent('#hud-board'));
  console.log('errors:', [...A.errors, ...B.errors].join('\n'));
  await browser.close();
})();
