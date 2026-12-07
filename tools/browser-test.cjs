// Browser smoke test: loads the client, captures console errors and screenshots.
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2] || '/tmp/claude-0/shots';
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 820 } });
  await page.addInitScript(() => { if (!localStorage.getItem('fairwayFriends.profile.v1')) localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester' })); });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(4000);
  await page.screenshot({ path: out + '/01-title.png' });
  console.log(errors.join('\n'));
  await browser.close();
})();
