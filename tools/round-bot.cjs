// Usage: node tools/round-bot.cjs mode,courseId,holes,quality  (e.g. friends,country,short,low)
// Bot plays a whole solo round (or mini round) and reports any page errors / stuck states.
const { chromium } = require('playwright');
(async () => {
  const [mode, courseId, holes, quality] = (process.argv[2] || 'friends,country,short,low').split(',');
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  await page.addInitScript((q) => { (localStorage.getItem('fairwayFriends.profile.v1') || localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester' + Math.floor(Math.random() * 1000) }))), localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: q, master: 0 })); }, quality);
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack.split('\n').slice(0, 4).join('\n')));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' && /three|THREE/.test(m.text())) errors.push(m.type() + ': ' + m.text()); });
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(1500);
  await page.evaluate((s) => window.__app.startLocal(s), { mode, courseId, holes, beer: true });
  const t0 = Date.now();
  let shots = 0, lastSig = '', stuck = 0;
  while (Date.now() - t0 < 420000) {
    const s = await page.evaluate(() => {
      const a = window.__app, g = a.game;
      if (a.ui.current === 'scr-results' || a.mode === 'results') return { done: true };
      if (!g || !g.snap) return { wait: true };
      const b = g.snap.balls[g.myId];
      return { phase: g.snap.phase, hole: g.snap.holeIndex, turn: g.snap.turn === g.myId, my: g.isMyTurn(), pb: !!g.playback, stage: g.aim?.stage, roam: g.roam?.meRoaming?.(), strokes: b?.strokes, holed: b?.holed, pos: b?.pos?.map((v) => v.toFixed(0)).join(',') };
    });
    if (s.done) { console.log('RESULTS reached, shots', shots); break; }
    const sig = JSON.stringify(s);
    if (sig === lastSig) { if (++stuck > 40) { console.log('STUCK', sig); break; } } else stuck = 0;
    lastSig = sig;
    if (s.my && !s.pb) {
      await page.evaluate(() => { const g = window.__app.game; const pin = g.field?.pin, me = g.snap.balls[g.myId]; });
      await page.keyboard.down('Space');
      await page.waitForFunction(() => window.__app.game?.aim?.power > 0.55, null, { timeout: 10000 }).catch(() => {});
      await page.keyboard.up('Space');
      shots++;
      await page.waitForTimeout(1500);
    } else if (s.roam && !s.turn) {
      await page.keyboard.press('KeyT');
      await page.waitForTimeout(1000);
    } else await page.waitForTimeout(1000);
  }
  console.log('time', Math.round((Date.now() - t0) / 1000), 's');
  console.log('ERRORS:\n' + [...new Set(errors)].join('\n'));
  await browser.close();
})();
