const { chromium } = require('playwright');
(async () => {
  const out = '/tmp/claude-0/shots/ui';
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  await page.addInitScript(() => { localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'low', master: 0 })); localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester', level: 6, xp: 50, cosmetics: { character: 'cat', hat: 'beanie', pattern: 'hawaiian', shirt: '#ff5fa2' } })); });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2500);
  await page.click('#scr-title [data-goto="scr-play"]'); await page.waitForTimeout(700);
  await page.screenshot({ path: out + '/modes.png' });
  await page.click('#mode-beer'); await page.waitForTimeout(400); await page.click('#modal .modal-buttons button >> nth=1'); await page.waitForTimeout(700); // Fun Golf → Play Solo (the old Practice button is gone)
  await page.screenshot({ path: out + '/courses.png' });
  await page.click('#scr-courses [data-back]'); await page.waitForTimeout(300);
  await page.click('#scr-play [data-back]'); await page.waitForTimeout(300);
  await page.click('#scr-title [data-goto="scr-custom"]'); await page.waitForTimeout(2500);
  await page.screenshot({ path: out + '/custom-char.png' });
  await page.click('[data-tab="hat"]'); await page.waitForTimeout(800);
  await page.screenshot({ path: out + '/custom-hat.png' });
  await page.click('[data-tab="victory"]'); await page.waitForTimeout(1500);
  await page.screenshot({ path: out + '/custom-victory.png' });
  await page.click('#scr-custom [data-back]'); await page.waitForTimeout(300);
  await page.click('#scr-title [data-goto="scr-settings"]'); await page.waitForTimeout(600);
  await page.screenshot({ path: out + '/settings.png' });
  // gameplay edge cases: water on mountain hole 2 (Summit Shot: creek in front)
  await page.evaluate(() => window.__app.startLocal({ mode: 'practice', courseId: 'country', holes: 'short', startHole: 1 }));
  await page.waitForTimeout(7000);
  // aim into the pond with weak wedge
  const r1 = await page.evaluate(() => { const g = window.__app.game; g._setClub('wedge'); g._shoot(0.85); return g.playback.shot.final; });
  console.log('shot1 final', JSON.stringify(r1));
  await page.waitForTimeout(2500); await page.screenshot({ path: out + '/water.png' });
  await page.waitForFunction(() => { const g = window.__app.game; if (g.roam?.meRoaming() && !g.playback && !g.isMyTurn()) g.roam.teleport(); return g.isMyTurn() && !g.playback; }, null, { timeout: 60000, polling: 500 });
  console.log('after water: strokes', await page.evaluate(() => JSON.stringify(window.__app.game.snap.balls[window.__app.game.myId])));
  // putt it in from the green: teleport via practice? find a holing shot by search
  for (let i = 0; i < 6; i++) {
    const res = await page.evaluate(async () => {
      const g = window.__app.game; if (!g || !g.isMyTurn()) return 'wait';
      const { simulateShot } = await import('/shared/physics.js');
      const f = g.field, pos = g._ballPhysPos(g.myId);
      const base = Math.atan2(f.pin.x - pos.x, f.pin.z - pos.z);
      let best = null;
      for (const club of ['iron', 'wedge', 'putter']) for (let p = 0.05; p <= 1; p += 0.03) for (const dy of [0, -0.02, 0.02]) {
        const r = simulateShot(f, { start: [pos.x, pos.y, pos.z], yaw: base + dy, club, power: p, wind: g.snap.wind, seed: 5 });
        const sc = r.final.holed ? -1 : Math.hypot(r.final.pos[0] - f.pin.x, r.final.pos[2] - f.pin.z) + (r.final.penalty ? 99 : 0);
        if (!best || sc < best.sc) best = { sc, p, y: base + dy, club };
      }
      g.aim.club = best.club; g.aim.yaw = best.y; g._shoot(best.p);
      return best;
    });
    console.log('shot', JSON.stringify(res));
    if (res === 'wait') { await page.waitForTimeout(2000); continue; }
    if (res.sc === -1) {
      await page.waitForFunction(() => document.getElementById('hud-big').classList.contains('show'), null, { timeout: 60000 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: out + '/holed.png' });
      break;
    }
    await page.waitForFunction(() => { const g = window.__app.game; if (g.roam?.meRoaming() && !g.playback && !g.isMyTurn()) g.roam.teleport(); return g.isMyTurn() && !g.playback; }, null, { timeout: 60000, polling: 500 }).catch(() => {});
  }
  await page.waitForTimeout(5000);
  await page.screenshot({ path: out + '/holesummary.png' });
  if (!(await page.evaluate(() => document.getElementById('scr-results').classList.contains('active')))) { // a 1-hole round may already be over
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    if (await page.evaluate(() => document.getElementById('scr-results').classList.contains('active'))) console.log('round ended while paused; pause menu open:', await page.evaluate(() => document.getElementById('scr-pause').classList.contains('active')));
    else {
      try { await page.click('#pause-score', { timeout: 8000 }); }
      catch (e) {
        // the round can still end right after the check above (results then cover the pause menu)
        if (!(await page.evaluate(() => document.getElementById('scr-results').classList.contains('active')))) throw e;
        console.log('round ended while paused; pause menu open:', await page.evaluate(() => document.getElementById('scr-pause').classList.contains('active')));
      }
      await page.waitForTimeout(400); await page.screenshot({ path: out + '/pause.png' });
    }
  }
  console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})();
