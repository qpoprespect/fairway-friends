// Drives the real two-step swing with the keyboard and screenshots the meter.
const { chromium } = require('playwright');
(async () => {
  const out = process.env.OUT || '/tmp/claude-0/shots/swing';
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  await page.addInitScript(() => localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'low', master: 0 })));
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2000);
  await page.evaluate(() => window.__app.startLocal({ mode: 'practice', courseId: 'tropical', holes: 'front', startHole: 2 }));
  await page.waitForFunction(() => window.__app.game && window.__app.game.isMyTurn(), null, { timeout: 30000 });
  await page.waitForTimeout(5000);
  await page.screenshot({ path: out + '/idle.png' });
  console.log('club labels:', await page.evaluate(() => [...document.querySelectorAll('[data-dist]')].map((e) => e.dataset.dist + '=' + e.textContent).join(' ')));
  console.log('scale:', await page.evaluate(() => document.getElementById('pw-scale').textContent));
  const results = [];
  for (const wait of ['early', 'perfect', 'late']) {
    await page.waitForFunction(() => window.__app.game.isMyTurn() && !window.__app.game.playback && window.__app.game.aim.stage === 'idle', null, { timeout: 60000 });
    await page.evaluate(() => { const g = window.__app.game; g._setClub('iron'); });
    await page.keyboard.down('Space');
    await page.waitForFunction(() => window.__app.game.aim.power > 0.8, null, { timeout: 10000 });
    await page.keyboard.up('Space');
    // wait until the needle is where we want it
    const target = { early: 0.3, perfect: 0.075, late: -0.5 }[wait];
    if (wait === 'perfect') {
      await page.waitForFunction(() => window.__app.game.aim.needle < 0.45, null, { timeout: 10000 });
      await page.screenshot({ path: out + '/accuracy.png' });
      // set the needle exactly (headless frame rate is too coarse to time a key press)
      await page.evaluate(() => { const a = window.__app.game.aim; a.needleStart = 0.07; a.accT = performance.now(); });
      await page.keyboard.press('Space');
    } else if (wait === 'early') {
      await page.waitForFunction((t) => window.__app.game.aim.needle < t, target, { timeout: 10000 });
      await page.keyboard.press('Space');
    } else {
      // never press: the swing fires on its own as a full slice
    }
    await page.waitForFunction(() => window.__app.game.playback, null, { timeout: 10000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: out + `/flash-${wait}.png` });
    const flash = await page.evaluate(() => document.getElementById('hud-flash').innerText);
    const fin = await page.evaluate(() => { const g = window.__app.game; const sh = g.playback.shot; const st = g.playback.start; const p = sh.final.pos; const dx = p[0] - st.x, dz = p[2] - st.z; const fwd = [Math.sin(sh.yaw), Math.cos(sh.yaw)]; return { along: Math.round(dx * fwd[0] + dz * fwd[1]), right: Math.round(-(dx * fwd[1] - dz * fwd[0])), surface: sh.final.surface, penalty: sh.final.penalty }; });
    await page.waitForFunction(() => !window.__app.game.playback, null, { timeout: 60000 });
    results.push({ wait, flash: flash.split('\n').pop(), ...fin });
    // back to the tee for a comparable next shot
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(1500);
  }
  console.log(JSON.stringify(results, null, 1));
  console.log('ERRORS:', errors.join('\n'));
  await browser.close();
})();
