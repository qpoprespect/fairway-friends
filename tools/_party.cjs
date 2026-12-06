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
  await A.waitForTimeout(500);
  await A.selectOption('#lobby-games', 'on');
  await A.waitForTimeout(800);
  console.log('guest sees games option:', await B.inputValue('#lobby-games'));
  await A.waitForTimeout(800);
  await A.click('#lobby-start');

  for (const R of [1, 2]) { const HN = R;
  const t0 = Date.now(); let shots = 0;
  while (Date.now() - t0 < 600000) {
    await A.waitForTimeout(300);
    const st = await A.evaluate(() => window.__app.game?.snap?.state);
    if (st === 'party' && !(await A.evaluate(() => window.__app.game.party?.ended))) break;
    for (const p of [A, B]) {
      try {
        if (await BOT(p)) { shots++; continue; }
        await p.evaluate(() => { const g = window.__app.game; if (!g?.roam?.meRoaming?.() || g.isMyTurn()) return; const b = g.snap.balls[g.myId]; if (b?.pos && !b.done && !(g.snap.ready || []).includes(g.myId)) { const me = g.roam.pos[g.myId]; if (Math.hypot(me.x - b.pos[0], me.z - b.pos[2]) > 3) g.roam.unstuck(); } });
      } catch (e) {}
    }
  }
  console.log('party after', Math.round((Date.now() - t0) / 1000), 's, shots', shots);
  const game = await A.evaluate(() => window.__app.game.snap.party.game);
  console.log('game:', game);
  await A.waitForTimeout(1500);
  await A.screenshot({ path: '/tmp/claude-0/-home-user/6fce18aa-3a61-5ef0-91fa-e78cef7ad658/scratchpad/party' + R + '-intro.png' });
  await A.waitForFunction(() => window.__app.net.serverNow() > window.__app.game.snap.party.at, null, { timeout: 20000 });
  // host plays well, guest plays badly
  const play = async (p, good) => {
    const end = Date.now() + 14000;
    while (Date.now() < end) {
      const r = await p.evaluate((good) => {
        const g = window.__app.game, pa = g.party; if (!pa || pa.score != null || pa.ended) return 'done';
        const s = pa.s, st = pa.st;
        if (s.game === 'chug') { if (good || Math.random() < 0.3) pa.press(); return 'c'; }
        if (s.game === 'flip') { if (good ? Math.abs(pa._needle() - st.zone) < pa._flipZoneW() / 3 : Math.random() < 0.1) pa.press(); return 'f'; }
        const want = st.phase === 'aim' ? 0.5 : st.pzone;
        if (good ? Math.abs(pa._needle() - want) < pa._pongTol() / 2 : Math.random() < 0.15) pa.press();
        return 'p';
      }, good);
      if (r === 'done') break;
      await p.waitForTimeout(good ? 25 : 120);
    }
  };
  const shot = setTimeout(() => A.screenshot({ path: '/tmp/claude-0/-home-user/6fce18aa-3a61-5ef0-91fa-e78cef7ad658/scratchpad/party' + R + '-play.png' }), 3500);
  await Promise.all([play(A, true), play(B, false)]);
  await A.waitForFunction(() => window.__app.game?.party?.ended, null, { timeout: 25000 }).catch(() => console.log('never ended'));
  await A.waitForTimeout(1200);
  await A.screenshot({ path: '/tmp/claude-0/-home-user/6fce18aa-3a61-5ef0-91fa-e78cef7ad658/scratchpad/party' + R + '-end.png' });
  console.log('result', await A.evaluate(() => JSON.stringify(window.__app.game.snap.party.result)), 'scores', await A.evaluate(() => JSON.stringify(window.__app.game.snap.party.scores)));
  console.log('money A', await A.evaluate(() => window.__app.profile.money), 'beers B', await B.evaluate(() => window.__app.game.beer.total));
  await A.waitForFunction(() => window.__app.game?.snap?.state === 'playing' && window.__app.game.snap.holeNum === HN, null, { timeout: 20000 }).then(() => console.log('next hole started OK')).catch(() => console.log('NEXT HOLE DID NOT START'));
  console.log('party ui hidden after:', await A.evaluate(() => document.getElementById('party-ui')?.classList.contains('hidden')));
  }
  console.log('errors:', [...A.errors, ...B.errors].join('\n'));
  await browser.close();
})();
