// main.js
// Boot, tab switching, and the animation loop. Only the active specimen
// gets frames; the others hold their state until you come back.
import { initPalette } from './plot.js';
import { initLog, logLine } from './log.js';
import { walk } from './walk.js';
import { morphogen } from './morphogen.js';
import { turing } from './turing.js';

const modules = { walk, morphogen, turing };
let active = 'walk';

initPalette();
initLog();
logLine('BENCH', 'ink',
  'bench powered up. solid ink is measured, dashed stain is predicted, '
  + 'and nothing in the measurement path knows the answer.');

for (const m of Object.values(modules)) m.init();

function setTab(id) {
  if (!(id in modules) || id === active) return;
  active = id;
  for (const key of Object.keys(modules)) {
    document.getElementById('specimen-' + key).hidden = key !== id;
    document.getElementById('panel-' + key).hidden = key !== id;
  }
  document.querySelectorAll('.tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === id);
  });
  modules[id].enter();
}

document.querySelectorAll('.tab').forEach((b) => {
  b.addEventListener('click', () => setTab(b.dataset.tab));
});

window.addEventListener('resize', () => {
  modules[active].resize();
});

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  modules[active].frame(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
