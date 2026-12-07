// Steps a golfer through every animation at 60 fps and reports the largest frame-to-frame
// rotation jump of each bone, the hands and the club. Big jumps = visible glitches.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  await page.addInitScript(() => { (localStorage.getItem('fairwayFriends.profile.v1') || localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester' + Math.floor(Math.random() * 1000) }))), localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'medium', master: 0 })); });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2500);
  await page.click('#scr-title [data-goto="scr-custom"]');
  await page.waitForTimeout(1500);
  const res = await page.evaluate(async () => {
    const ch = window.__app.previewChar;
    const THREE = await import('three');
    const out = {};
    const snap = () => {
      const m = {};
      ch.root.updateMatrixWorld(true);
      for (const [n, b] of Object.entries(ch.bones)) m[n] = b.getWorldQuaternion(new THREE.Quaternion());
      m.club = ch.club.getWorldQuaternion(new THREE.Quaternion());
      return m;
    };
    const run = (label, steps, setup, each) => {
      setup();
      let prev = null; const worst = {}, first = {};
      for (let i = 0; i < steps; i++) {
        if (each) each(i);
        ch.update(1 / 60);
        const s = snap();
        if (prev) for (const k in s) { const a = s[k].angleTo(prev[k]) * 180 / Math.PI; const W = i < 15 ? first : worst; if (!(W[k] > a)) W[k] = a; }
        prev = s;
      }
      const top = Object.entries(worst).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}:${v.toFixed(1)}`);
      const f = Object.entries(first).sort((a, b) => b[1] - a[1])[0];
      out[label] = 'start ' + (f ? `${f[0]}:${f[1].toFixed(0)}` : '-').padEnd(16) + ' steady ' + top.join('  ');
    };
    for (const club of ['driver', 'iron', 'putter']) {
      run('idle-' + club, 600, () => { ch.setClub(club, true); ch.setState('idle'); });
      run('address-' + club, 200, () => { ch.setState('address'); ch.setBackswing(0); }, (i) => ch.setBackswing(Math.min(1, i / 150)));
      run('swing-' + club, 120, () => { ch.playSwing(1, () => {}); });
      run('idle-after-' + club, 30, () => ch.setState('idle'));
    }
    run('walk', 200, () => ch.setState('walk'));
    run('celebrate', 200, () => ch.setState('celebrate'));
    run('sad', 120, () => ch.setState('sad'));
    for (const v of ['jump', 'dance', 'spin', 'flex', 'twirl', 'backflip']) run('victory-' + v, 300, () => { ch.cosmetics.victory = v; ch.setState('victory'); });
    return out;
  });
  for (const [k, v] of Object.entries(res)) console.log(k.padEnd(18), v);
  console.log('ERRORS:', errors.join('\n'));
  await browser.close();
})();
