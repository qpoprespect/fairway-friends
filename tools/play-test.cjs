// Drives a practice round in a real browser and takes screenshots.
const { chromium } = require('playwright');
(async () => {
  const course = process.argv[2] || 'tropical';
  const out = '/tmp/claude-0/shots/' + course;
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: +(process.env.W || 1000), height: +(process.env.H || 600) } });
  await page.addInitScript(() => { (localStorage.getItem('fairwayFriends.profile.v1') || localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester' + Math.floor(Math.random() * 1000) }))), localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'low', showFps: true, master: 0 })); });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2500);
  await page.click('#scr-title [data-goto="scr-play"]');
  await page.waitForTimeout(600);
  await page.screenshot({ path: out + '/02-modes.png' });
  await page.click('#mode-beer'); await page.waitForTimeout(400); await page.click('#modal .modal-buttons button >> nth=1'); // Fun Golf → Play Solo (the old Practice button is gone)
  await page.waitForTimeout(600);
  await page.click(`.course-card[data-id="${course}"]`);
  await page.screenshot({ path: out + '/03-courses.png' });
  await page.click('#courses-go');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: out + '/04-intro.png' });
  await page.waitForTimeout(4500);
  await page.screenshot({ path: out + '/05-aim.png' });
  for (let shot = 0; shot < 6; shot++) {
    const state = await page.evaluate(() => { const g = window.__app.game; return g ? { mine: g.isMyTurn(), club: g.aim.club, d: document.getElementById('hud-topin').textContent, done: g.finished } : null; });
    console.log('shot', shot, JSON.stringify(state));
    if (!state || state.done) break;
    if (!state.mine) { await page.waitForTimeout(2000); continue; }
    // hold time ~ power: choose by distance
    const dist = parseFloat(state.d);
    let hold = 1100;
    if (state.club === 'putter') hold = Math.min(1100, 120 + dist * 28);
    else if (state.club === 'wedge') hold = Math.min(1100, 200 + dist * 9);
    await page.keyboard.down('Space');
    await page.waitForTimeout(hold * 0.6);
    if (shot === 0) await page.screenshot({ path: out + '/06-charging.png' });
    await page.waitForTimeout(hold * 0.4);
    await page.keyboard.up('Space');
    await page.waitForTimeout(1300);
    if (shot < 2) await page.screenshot({ path: out + `/07-flight${shot}.png` });
    for (let k = 0; k < 40; k++) { await page.waitForTimeout(1500); const ok = await page.evaluate(() => { const g = window.__app.game; return !g || g.isMyTurn() || g.finished; }); if (ok) break; }
    console.log('fps', await page.textContent('#fps'));
    if (shot < 3) await page.screenshot({ path: out + `/08-after${shot}.png` });
  }
  await page.keyboard.down('Tab'); await page.waitForTimeout(300);
  await page.screenshot({ path: out + '/09-scorecard.png' });
  await page.keyboard.up('Tab');
  console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})();
