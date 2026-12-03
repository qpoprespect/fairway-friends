// Screenshots of the golfers: customize close-up, address, backswing, follow-through, victory.
const { chromium } = require('playwright');
(async () => {
  const out = process.env.OUT || '/tmp/claude-0/shots/human';
  require('fs').mkdirSync(out, { recursive: true });
  const q = process.env.Q || 'high';
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  await page.addInitScript((q) => {
    localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: q, master: 0 }));
    localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester', level: 12, xp: 0, cosmetics: { character: 'ace' } }));
  }, q);
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2500);
  await page.click('#scr-title [data-goto="scr-custom"]');
  for (const id of (process.env.CHARS || 'ace,bree,cole,maya,kenji,rosa,gus').split(',')) {
    await page.evaluate((id) => { const a = window.__app; a.profile.cosmetics.character = id; a.previewChar.setCosmetics(a.profile.cosmetics); }, id);
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${out}/custom-${id}.png` });
  }
  if (!process.env.SKIPGAME) {
    await page.click('#scr-custom [data-back]');
    await page.evaluate(() => window.__app.startLocal({ mode: 'practice', courseId: 'country', holes: 'front', startHole: 1 }));
    await page.waitForFunction(() => window.__app.game && window.__app.game.isMyTurn(), null, { timeout: 30000 });
    await page.waitForTimeout(5000);
    await page.screenshot({ path: `${out}/address.png` });
    await page.evaluate(() => { const g = window.__app.game; g.aim.charging = true; g.aim.stage = 'power'; g.aim.phase = 0.999; });
    await page.waitForTimeout(150);
    await page.evaluate(() => { const g = window.__app.game; g.aim.phase = 0.999; });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${out}/backswing.png` });
    await page.evaluate(() => { const g = window.__app.game; g.aim.charging = false; g.aim.stage = 'idle'; g.aim.power = 0; g._shoot(0.9, 0); });
    await page.waitForTimeout(1100);
    await page.screenshot({ path: `${out}/follow.png` });
  }
  console.log('ERRORS:', errors.join('\n'));
  await browser.close();
})();
