// Free roam after the tee shot: walk, drive a cart, shotgun a beer, throw up, rizz the cart girl, black out.
const { chromium } = require('playwright');
(async () => {
  const out = process.env.OUT || '/tmp/claude-0/shots/roam';
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  await page.addInitScript(() => { (localStorage.getItem('fairwayFriends.profile.v1') || localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester' + Math.floor(Math.random() * 1000) }))), localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'low', master: 0 })); });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2000);
  await page.evaluate(() => window.__app.startLocal({ mode: 'solo', courseId: 'country', holes: 'front' }));
  await page.waitForFunction(() => window.__app.game && window.__app.game.isMyTurn(), null, { timeout: 30000 });
  const shot = async () => {
    await page.keyboard.down('Space');
    await page.waitForFunction(() => window.__app.game.aim.power > 0.85, null, { timeout: 10000 });
    await page.keyboard.up('Space');
    await page.waitForFunction(() => window.__app.game.playback, null, { timeout: 10000 });
    await page.waitForFunction(() => !window.__app.game.playback, null, { timeout: 90000 });
  };
  await shot();
  await page.waitForFunction(() => { const g = window.__app.game; return g.roam.meRoaming(); }, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const st = () => page.evaluate(() => { const g = window.__app.game, me = g.roam.pos[g.myId]; const ch = g.chars.get(g.myId); return { me: [me.x.toFixed(1), me.z.toFixed(1)], state: ch.state, turn: g.snap.turn, ready: g.snap.ready, ball: g.snap.balls[g.myId].pos?.map((v) => v.toFixed(1)), carts: g.roam.carts.map((c) => [c.driver, c.x.toFixed(1), c.z.toFixed(1)]), stock: g.beer.stock, lvl: g.beerLevel().toFixed(2) }; });
  console.log('roaming', await st());
  await page.screenshot({ path: out + '/1-roam.png' });
  // shotgun
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: out + '/2-shotgun.png' });
  await page.waitForFunction(() => window.__app.game.chars.get(window.__app.game.myId).state !== 'shotgun', null, { timeout: 30000 });
  console.log('after beer', await st());
  // walk
  await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: out + '/3-walk.png' });
  await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  console.log('walked', await st());
  // into the cart
  await page.evaluate(() => { const g = window.__app.game, c = g.roam.carts[0], me = g.roam.pos[g.myId]; me.x = c.rx + 1.5; me.z = c.rz; });
  await page.waitForTimeout(300);
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(500);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: out + '/4-cart.png' });
  await page.keyboard.up('KeyW');
  console.log('drove', await st());
  // puke
  await page.keyboard.press('KeyF');
  await page.evaluate(() => { window.__app.game.beer.pukeAt = performance.now(); });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: out + '/5-puke.png' });
  await page.waitForFunction(() => window.__app.game.chars.get(window.__app.game.myId).state !== 'puke', null, { timeout: 30000 });
  // cart girl
  await page.evaluate(() => { const g = window.__app.game; g.beer.stock = 0; const gl = g.roam.girl, me = g.roam.pos[g.myId]; me.x = gl.x + 2.5; me.z = gl.z + 1; me.yaw = Math.atan2(gl.x - me.x, gl.z - me.z); });
  await page.waitForTimeout(700);
  await page.screenshot({ path: out + '/6-girl.png' });
  await page.evaluate(() => { const g = window.__app.game; const gl = g.roam.girl, me = g.roam.pos[g.myId]; me.x = gl.x + 2.5; me.z = gl.z + 1; g.roam.interact(); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: out + '/7-rizz.png' });
  await page.evaluate(() => { Math.random = (() => { const r = Math.random; return () => 0.01; })(); });
  await page.click('#rizz button[data-i="0"]');
  await page.waitForTimeout(1800);
  console.log('rizzed', await st(), await page.evaluate(() => document.getElementById('hud-flash').innerText));
  // blackout
  await page.evaluate(() => { window.__app.game.beer.total = 20; });
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(6000);
  await page.screenshot({ path: out + '/8-dead.png' });
  console.log('dead', await st(), await page.evaluate(() => window.__app.game.snap.balls[window.__app.game.myId].strokes));
  await page.waitForTimeout(5000);
  // walk to the ball: teleport key
  await page.keyboard.press('KeyT');
  await page.waitForFunction(() => window.__app.game.isMyTurn(), null, { timeout: 20000 });
  console.log('my turn again', await st());
  await page.waitForTimeout(800);
  await page.screenshot({ path: out + '/9-turn.png' });
  console.log('ERRORS:', errors.join('\n'));
  await browser.close();
})();
