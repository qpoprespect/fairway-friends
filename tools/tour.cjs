const { chromium } = require('playwright');
(async () => {
  const out = '/tmp/claude-0/shots/tour';
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  await page.addInitScript(() => { (localStorage.getItem('fairwayFriends.profile.v1') || localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester' + Math.floor(Math.random() * 1000) }))), localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'medium', master: 0 })); });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + e.stack));
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2500);
  const list = (process.argv[2] || 'mountain:0,desert:1,country:3,night:0,mini:2,mini:5,mini:6').split(',');
  for (const item of list) {
    const [c, h] = item.split(':');
    await page.evaluate(([c, h]) => { const a = window.__app; if (a.game) { a._endGame(); } a.startLocal({ mode: 'practice', courseId: c, holes: 'short', startHole: +h }); }, [c, h]);
    await page.waitForTimeout(9000);
    await page.screenshot({ path: `${out}/${c}${h}-aim.png` });
    await page.keyboard.press('KeyV');
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${c}${h}-over.png` });
    await page.keyboard.press('KeyV');
  }
  console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})();
