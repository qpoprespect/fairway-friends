// The drive home: countdown, driving with an autopilot (no traffic unless TRAFFIC=1) all the way into the driveway and the
// garage (door closes, HOME), results. CRASH=1 drives into the yards instead.
const { chromium } = require('playwright');
(async () => {
  const out = process.env.OUT || '/tmp/claude-0/shots/race';
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  await page.addInitScript(() => { (localStorage.getItem('fairwayFriends.profile.v1') || localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester' + Math.floor(Math.random() * 1000) }))), localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'low', master: 0 })); });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2000);
  await page.evaluate((c) => window.__app.startLocal({ mode: 'solo', courseId: c, holes: 'front' }), process.env.COURSE || 'country');
  await page.waitForFunction(() => window.__app.game && window.__app.game.isMyTurn(), null, { timeout: 30000 });
  await page.evaluate(() => window.__app.net.room._startRace());
  await page.waitForFunction(() => window.__app.game.race, null, { timeout: 10000 });
  await page.evaluate(() => { const g = window.__app.game, f = g.flash.bind(g); window.__flashes = []; g.flash = (m, k) => { window.__flashes.push(m); return f(m, k); }; });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: out + '/1-countdown.png' });
  await page.waitForFunction(() => { const g = window.__app.game; return g.net.serverNow() > g.race.at; }, null, { timeout: 20000 });
  // autopilot: keep the gas down and steer toward the road centre (crashes if CRASH is set)
  const crash = !!process.env.CRASH;
  await page.evaluate(({ crash, traffic, full }) => {
    const g = window.__app.game;
    if (!traffic) { for (const c of g.race.traffic) c.mesh.visible = false; g.race.traffic = []; } // (TRAFFIC=1 keeps the cars on the road; this simple autopilot wrecks into them now)
    const roadX = (z) => 35 * Math.sin(z / 95) + 14 * Math.sin(z / 41 + 1.3);
    if (!traffic && !crash && !full) { // skip ahead (the headless browser runs slower than real time and the race clock is 80 s): the last 340 m are the interesting part
      const me = g.race.me, z = 380;
      me.z = me.rz = z; me.x = me.rx = roadX(z) - 2.5; me.yaw = Math.atan2(roadX(z + 1) - roadX(z - 1), 2); me.sp = 12;
    }
    g._auto = setInterval(() => {
      if (g.race?.house?.closed) window.__shut = true; // (the garage door came down)
      const me = g.race?.me; if (!me) return;
      // the last stretch: follow your lane at a crawl, then (a few metres short of the driveway) cut left across the oncoming lane,
      // through the mouth, and roll into the garage
      const house = g.race.house;
      let slow = false;
      if (!crash && house) {
        const D = house.drive, l = house.toLocal(me.x, me.z);
        if (l.x > D.x - 12 && l.x < D.x + 30) {
          let tx, tz;
          if (l.z > D.z1 - 4) { tx = D.x; tz = D.z1 - 5; } else { tx = D.x; tz = house.wing.gback; }
          if (l.x < D.x - 5 && l.z > D.z1 + 3) { tx = D.x - 2; tz = D.z1 - 2; } // start turning in
          const w = house.toWorld(tx, tz), want = Math.atan2(w.x - me.x, w.z - me.z), e = Math.atan2(Math.sin(want - me.yaw), Math.cos(want - me.yaw));
          g.keys.KeyA = e > 0.04; g.keys.KeyD = e < -0.04;
          g.keys.KeyW = me.sp < 7; g.keys.KeyS = me.sp > 8.5;
          return;
        }
        slow = l.x > D.x - 55 && l.x <= D.x - 12;
      }
      const lanes = [-2.5, 2.5];
      const clearOf = (lane) => {
        let clear = 99;
        for (const o of g.race.obstacles) {
          if (o.kind === 'tree' || o.hit) continue;
          const dz = o.z - me.z; if (dz < -3 || dz > 45) continue;
          if (Math.abs(o.x - roadX(o.z) - lane) < o.r + 1.4) clear = Math.min(clear, dz);
        }
        for (const c of g.race.traffic) {
          const dz = c.z - me.z; if (dz < -6 || dz > 80) continue;
          if (Math.abs(c.lat - lane) > 1) continue;
          const eff = c.v < 0 ? dz / 2.2 : dz;
          clear = Math.min(clear, eff);
        }
        return clear;
      };
      const cl = lanes.map(clearOf);
      if (g._lane == null) g._lane = 0;
      if (cl[1 - g._lane] > cl[g._lane] + 8) g._lane = 1 - g._lane;
      const best = lanes[g._lane];
      g.keys.KeyW = (cl[g._lane] > 24 && me.sp < (g.race.traffic.length ? 15 : 21)) || me.sp < 6; // (flat out when the road's empty: the headless browser runs slower than real time and the race clock is 80 s)
      g.keys.KeyS = cl[g._lane] < 16 && me.sp > 6;
      const tx = crash ? roadX(me.z + 12) + 30 : roadX(me.z + 10) + best;
      const want = Math.atan2(tx - me.x, crash ? 12 : 10);
      const err = Math.atan2(Math.sin(want - me.yaw), Math.cos(want - me.yaw));
      g.keys.KeyA = err > 0.03; g.keys.KeyD = err < -0.03;
      if (slow) { g.keys.KeyW = me.sp < 9; g.keys.KeyS = me.sp > 11; }
    }, 30);
  }, { crash, traffic: !!process.env.TRAFFIC, full: !!process.env.FULL });
  await page.evaluate(() => { const el = document.getElementById('race-results'); new MutationObserver(() => { if (!el.classList.contains('hidden')) window.__rrShown = true; }).observe(el, { attributes: true }); });
  for (let i = 2; i <= 5; i++) {
    await page.waitForTimeout(6000);
    await page.screenshot({ path: out + `/${i}-drive.png` });
    console.log(await page.evaluate(() => { const g = window.__app.game, me = g?.race?.me; if (!me) return 'over'; return { z: me.z.toFixed(0), sp: me.sp.toFixed(1), crash: !!me.crash, home: me.home }; }));
  }
  await page.waitForFunction(() => { const me = window.__app.game?.race?.me; return !me || me.home || me.crash || me.busted; }, null, { timeout: 300000 });
  const end = await page.evaluate(() => { const r = window.__app.game?.race, me = r?.me; return { ...(me ? { home: !!me.home, busted: !!me.busted, crash: !!me.crash, time: me.time, z: Math.round(me.z) } : { me: 'over' }), flashes: window.__flashes }; });
  console.log('END:', end);
  // (wait for the door rather than a fixed time: a slow headless browser can run at a handful of fps)
  await page.waitForFunction(() => window.__shut || !window.__app.game?.race, null, { timeout: 30000 }).catch(() => {});
  const shut = await page.evaluate(() => !!window.__shut);
  if (!crash && !(end.home && shut)) { console.log('FAIL: the autopilot should have parked in the garage and the door should have shut (home=' + end.home + ', shut=' + shut + ')'); process.exitCode = 1; }
  await page.screenshot({ path: out + '/6-end.png' });
  await page.waitForFunction(() => window.__rrShown, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: out + '/7-results.png' });
  await page.waitForFunction(() => document.querySelector('#scr-results.active, #scr-results:not(.hidden)'), null, { timeout: 30000 }).catch(() => console.log('no results screen?'));
  console.log('ERRORS:', errors.join('\n'));
  await browser.close();
})();
