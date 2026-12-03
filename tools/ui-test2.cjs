const { chromium } = require('playwright');
(async () => {
  const out = '/tmp/claude-0/shots/ui';
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  await page.addInitScript(() => { localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'low', master: 0 })); localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester', level: 6, xp: 50, cosmetics: { character: 'cat', hat: 'beanie', pattern: 'hawaiian', shirt: '#ff5fa2' } })); });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2500);
  await page.click('#scr-title [data-goto="scr-custom"]'); await page.waitForTimeout(3500);
  await page.screenshot({ path: out + '/custom-front.png' });
  await page.click('#scr-custom [data-back]'); await page.waitForTimeout(300);
  // full practice (standard length), aim deliberately into water on mountain hole w/ pond
  await page.evaluate(() => window.__app.startLocal({ mode: 'practice', courseId: 'country', holes: 'front', startHole: 1 }));
  await page.waitForTimeout(7000);
  // find a shot that lands in water
  const w = await page.evaluate(async () => {
    const g = window.__app.game;
    const { simulateShot } = await import('/shared/physics.js');
    const f = g.field, pos = g._ballPhysPos(g.myId);
    for (const club of ['wedge', 'iron', 'driver']) for (let p = 0.3; p <= 1; p += 0.05) for (let dy = -0.5; dy <= 0.5; dy += 0.05) {
      const yaw = g.aim.yaw + dy;
      const r = simulateShot(f, { start: [pos.x, pos.y, pos.z], yaw, club, power: p, wind: g.snap.wind, seed: 5 });
      if (r.final.penalty === 'water') { g.aim.club = club; g.aim.yaw = yaw; g._shoot(p); return { club, p, dy }; }
    }
    return null;
  });
  console.log('water shot', JSON.stringify(w));
  await page.waitForTimeout(3000); await page.screenshot({ path: out + '/water.png' });
  await page.waitForFunction(() => window.__app.game.isMyTurn() && !window.__app.game.playback, null, { timeout: 60000 });
  console.log('after water:', await page.evaluate(() => JSON.stringify(window.__app.game.snap.balls[window.__app.game.myId])));
  await page.keyboard.press('Tab'); await page.waitForTimeout(500);
  await page.screenshot({ path: out + '/tabscore.png' });
  await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  await page.screenshot({ path: out + '/pause.png' });
  await page.click('#pause-score'); await page.waitForTimeout(400);
  await page.screenshot({ path: out + '/pause-score.png' });
  console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})();
