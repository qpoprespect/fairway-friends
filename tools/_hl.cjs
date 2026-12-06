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

  const t0 = Date.now(); let did = {}, shots = 0;
  while (Date.now() - t0 < 840000) {
    await A.waitForTimeout(300);
    const done = await Promise.all([A, B].map((p) => p.evaluate(() => window.__app.ui.current === 'scr-results')));
    if (done.every(Boolean)) break;
    for (const p of [A, B]) {
      try {
        if (await BOT(p)) { shots++; continue; }
        await p.evaluate(() => { const g = window.__app.game; if (!g?.roam?.meRoaming?.() || g.isMyTurn()) return; const b = g.snap.balls[g.myId]; if (b?.pos && !b.done && !(g.snap.ready || []).includes(g.myId)) { const me = g.roam.pos[g.myId]; if (Math.hypot(me.x - b.pos[0], me.z - b.pos[2]) > 3) g.roam.unstuck(); } });
      } catch (e) {}
    }
    const roaming = await A.evaluate(() => !!window.__app.game?.roam?.meRoaming?.() && window.__app.game.snap.turn == null);
    if (roaming && !did.slap) {
      did.slap = 1;
      await B.evaluate(() => { const g = window.__app.game, gl = g.roam.girl, me = g.roam.pos[g.myId]; me.x = me.rx = gl.x + 2; me.z = me.rz = gl.z; g.roam._sendMove(true); g.net.send({ t: 'act', act: 'slap' }); });
      await A.evaluate(() => { const g = window.__app.game, gl = g.roam.girl, me = g.roam.pos[g.myId]; me.x = me.rx = gl.x - 3; me.z = me.rz = gl.z - 3; me.yaw = Math.atan2(gl.x - me.x, gl.z - me.z); g.roam._sendMove(true); });
      await A.waitForTimeout(4000);
      // host gets goggles-drunk
      await A.evaluate(() => { const b = window.__app.game.beer; b.units = 46; b.total = 46; b.personal[b.myId] = 0.9; });
      await A.waitForFunction(() => +document.getElementById('goggles-fx').style.opacity > 0.4, null, { timeout: 30000 }).catch(() => console.log('goggles never showed'));
      await A.screenshot({ path: '/tmp/claude-0/-home-user/6fce18aa-3a61-5ef0-91fa-e78cef7ad658/scratchpad/goggles.png' });
      console.log('goggles opacity', await A.evaluate(() => document.getElementById('goggles-fx').style.opacity));
      await A.evaluate(() => { const b = window.__app.game.beer; b.units = 10; b.total = 10; });
    }
  }
  console.log('shots', shots, 'time', Math.round((Date.now() - t0) / 1000));
  await A.waitForTimeout(3000);
  console.log('reel A', await A.evaluate(() => JSON.stringify(window.__app.highlights.list.map((m) => [m.caption, m.frames.length]))));
  console.log('reel B', await B.evaluate(() => JSON.stringify(window.__app.highlights.list.map((m) => [m.caption, m.frames.length]))));
  await A.screenshot({ path: '/tmp/claude-0/-home-user/6fce18aa-3a61-5ef0-91fa-e78cef7ad658/scratchpad/results-reel.png' });
  await A.click('#res-season'); await A.waitForTimeout(800);
  await A.screenshot({ path: '/tmp/claude-0/-home-user/6fce18aa-3a61-5ef0-91fa-e78cef7ad658/scratchpad/season.png' });
  console.log('season A', await A.evaluate(() => JSON.stringify(window.__app.profile.season)));
  console.log('errors:', [...A.errors, ...B.errors].join('\n'));
  await browser.close();
})();
