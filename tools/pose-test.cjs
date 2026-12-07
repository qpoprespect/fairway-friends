// Close-up screenshots of a golfer in each pose, from fixed cameras (uses the app's debugCam hook).
const { chromium } = require('playwright');
(async () => {
  const out = process.env.OUT || '/tmp/claude-0/shots/pose';
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await page.addInitScript(() => { (localStorage.getItem('fairwayFriends.profile.v1') || localStorage.setItem('fairwayFriends.profile.v1', JSON.stringify({ name: 'Tester' + Math.floor(Math.random() * 1000) }))), localStorage.setItem('fairwayFriends.settings.v1', JSON.stringify({ quality: 'high', master: 0 })); });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(2500);
  await page.evaluate(() => { document.querySelectorAll('.screen').forEach((e) => (e.style.display = 'none')); });
  const char = process.env.C || 'ace';
  const poses = (process.env.POSES || 'idle,address,top,impact,follow,face').split(',');
  for (const pose of poses) {
    await page.evaluate(([pose, char, useSide, drunk]) => {
      const a = window.__app, ch = a.previewChar;
      if (ch.cosmetics.character !== char) ch.setCosmetics({ ...a.profile.cosmetics, character: char, hat: pose === 'face' ? 'none' : a.profile.cosmetics.hat });
      ch.root.rotation.y = 0;
      const p = ch.root.position;
      ch.setClub(pose === 'idle' ? 'driver' : 'iron');
      if (pose === 'idle' || pose === 'face') ch.setState('idle');
      ch.setDrunk(drunk, drunk > 0);
      if (pose === 'drink') { ch.setClub('driver'); ch.drink(); }
      if (['shotgun', 'puke', 'dead', 'sit'].includes(pose)) { ch.setClub('driver'); ch.setState(pose); }
      if (pose === 'address') { ch.setState('address'); ch.backswing = 0; ch.swing = 0; }
      if (pose === 'top') { ch.setState('address'); ch.backswing = 1; ch.swing = -2.5; }
      if (pose === 'impact' || pose === 'follow') { ch.setState('address'); ch.swing = 0; ch.playSwing(1, null, 0.01); }
      const front = [p.x, p.y + 1.05, p.z + 3.0], side = [p.x + 3.2, p.y + 1.0, p.z + 0.2];
      a.debugCam = pose === 'face' ? { pos: [p.x + 0.12, p.y + 1.68, p.z + 0.55], look: [p.x, p.y + 1.62, p.z] } : { pos: useSide ? side : front, look: [p.x, p.y + 0.95, p.z] };
      a.world.setFocus(p.x, p.y, p.z);
    }, [pose, char, !!process.env.SIDE, +(process.env.DRUNK || 0)]);
    await page.waitForTimeout(pose === 'follow' ? 900 : pose === 'impact' ? 380 : pose === 'drink' ? 1500 : +(process.env.W || 900));
    if (pose === 'impact' || pose === 'follow') await page.evaluate(() => { const ch = window.__app.previewChar; ch.update = () => {}; });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${out}/${char}-${pose}${process.env.SIDE ? '-side' : ''}.png` });
    await page.evaluate(() => { const ch = window.__app.previewChar; delete ch.update; });
  }
  console.log('ERRORS:', errors.join('\n'));
  await browser.close();
})();
