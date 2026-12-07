// Copies the game's web files into desktop/www so the desktop app can run them without a server.
// Run automatically by `npm start` / `npm run dist:win` (or on its own: `node prepare.cjs`).
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'www');
const THREE = path.join(ROOT, 'node_modules/three');
if (!fs.existsSync(THREE)) { console.error('Run `npm install` in the main project folder first (three.js is missing).'); process.exit(1); }

fs.rmSync(OUT, { recursive: true, force: true });
const copy = (from, to) => fs.cpSync(path.join(from), path.join(OUT, to), { recursive: true });
copy(path.join(ROOT, 'public'), '.');
copy(path.join(ROOT, 'shared'), 'shared');
copy(path.join(THREE, 'build/three.module.js'), 'vendor/three/three.module.js');
for (const dir of ['postprocessing', 'shaders']) copy(path.join(THREE, 'examples/jsm', dir), 'vendor/three-addons/' + dir);
console.log('Game files copied to desktop/www');
