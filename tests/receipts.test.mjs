// receipts.test.mjs
// Runs the same measurement code the site uses, headless under node, and
// prints measured vs predicted for every receipt. If these numbers agree,
// the site's receipts are honest; the expected answers never enter the
// measurement path. Run with: node tests/receipts.test.mjs
import {
  linearFit, slopeToD, fitDecayLength, crossingFromTheory, crossingFromProfile,
  gsTuringPrediction, gsStep, radialPowerSpectrum, spectrumPeak,
  mulberry32, pctOff,
} from '../js/mathcore.js';
import { GS, PRESETS } from '../js/presets.js';

let failures = 0;
function check(name, measured, predicted, unit, tolPct) {
  const off = pctOff(measured, predicted);
  const verdict = off <= tolPct ? 'ok  ' : 'FAIL';
  if (off > tolPct) failures++;
  console.log(`  ${verdict} ${name}: measured ${measured.toFixed(2)} ${unit}, `
    + `predicted ${predicted.toFixed(2)} ${unit}, off by ${off.toFixed(1)}% `
    + `(tolerance ${tolPct}%)`);
}

// ------------------------------------------------------------ tab 01 WALK
console.log('WALK: 4000 walkers, step L = 3 px at r = 90 steps/s, 24 sim seconds');
{
  const rng = mulberry32(0x5eed);
  const n = 4000, L = 3, rate = 90, seconds = 24;
  const x = new Float64Array(n), y = new Float64Array(n);
  const ts = [], msds = [];
  const totalSteps = seconds * rate;
  const sampleEvery = Math.round(0.25 * rate);
  for (let s = 1; s <= totalSteps; s++) {
    for (let i = 0; i < n; i++) {
      const a = rng() * 2 * Math.PI;
      x[i] += L * Math.cos(a);
      y[i] += L * Math.sin(a);
    }
    if (s % sampleEvery === 0) {
      let acc = 0;
      for (let i = 0; i < n; i++) acc += x[i] * x[i] + y[i] * y[i];
      ts.push(s / rate);
      msds.push(acc / n);
    }
  }
  const fit = linearFit(ts, msds);
  const Dmeas = slopeToD(fit.slope, 2);
  const Dset = L * L * rate / 4;
  check('D from MSD slope', Dmeas, Dset, 'px^2/s', 5);
}

// ------------------------------------------------------- tab 02 MORPHOGEN
console.log('MORPHOGEN: 200 cells, D = 48 cell^2/s, k = 0.030 /s, run to steady state');
{
  const M = 200, D = 48, k = 0.030;
  let c = new Float64Array(M), cn = new Float64Array(M);
  c[0] = 1; // the source is on from the start
  const h = 0.35 / (D + k);
  let t = 0, rate = Infinity;
  while (t < 2000 && rate > 1e-9) {
    let maxDelta = 0;
    cn[0] = 1;
    for (let i = 1; i < M; i++) {
      const right = i === M - 1 ? c[i - 1] : c[i + 1];
      const lap = c[i - 1] - 2 * c[i] + right;
      cn[i] = c[i] + h * (D * lap - k * c[i]);
      const d = Math.abs(cn[i] - c[i]);
      if (d > maxDelta) maxDelta = d;
    }
    const tmp = c; c = cn; cn = tmp;
    rate = maxDelta / h;
    t += h;
  }
  let fit = fitDecayLength(c, 0.03, 0.5);
  if (fit.ok) {
    const second = fitDecayLength(c, 0.03, 0.5, (M - 1) - 2.5 * fit.lambda);
    if (second.ok) fit = second;
  }
  const lambdaPred = Math.sqrt(D / k);
  check('lambda from profile fit', fit.lambda, lambdaPred, 'cells', 5);
  const xMeas = crossingFromProfile(c, 0.20);
  const xPred = crossingFromTheory(lambdaPred, M - 1, 0.20);
  check('head/thorax boundary', xMeas, xPred, 'cells', 5);
}

// ---------------------------------------------------------- tab 03 TURING
console.log('TURING: Gray-Scott 256x256, 12000 steps per preset, radial FFT vs dispersion');
for (const p of PRESETS) {
  const pred = gsTuringPrediction(p.F, p.k, GS.Du, p.Dv);
  if (!pred.ok) {
    console.log(`  FAIL ${p.name}: no linear prediction (${pred.reason})`);
    failures++;
    continue;
  }
  const N = GS.n, size = N * N;
  const rng = mulberry32(0xd15c);
  let u = new Float32Array(size), v = new Float32Array(size);
  let un = new Float32Array(size), vn = new Float32Array(size);
  if (p.seed === 'noise') {
    for (let i = 0; i < size; i++) {
      u[i] = pred.u + (rng() - 0.5) * 0.04;
      v[i] = pred.v + (rng() - 0.5) * 0.04;
    }
  } else {
    u.fill(1);
    const spots = [[0.32, 0.3], [0.68, 0.44], [0.46, 0.7]];
    for (const [sx, sy] of spots) {
      const cx = Math.round(sx * N), cy = Math.round(sy * N), r = 5;
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
          const i = ((y + N) % N) * N + ((x + N) % N);
          u[i] = 0.5;
          v[i] = 0.25;
        }
      }
    }
  }
  for (let s = 0; s < 12000; s++) {
    gsStep(u, v, un, vn, N, p.F, p.k, GS.Du, p.Dv, GS.dt);
    let tmp = u; u = un; un = tmp;
    tmp = v; v = vn; vn = tmp;
  }
  const power = radialPowerSpectrum(v, N);
  const pk = spectrumPeak(power, 4, 85);
  const lambdaMeas = N / pk.mode;
  // Nonlinear selection can shift the emergent wavelength off the linear
  // fastest mode by 10 to 20 percent in spot regimes; the tolerance below
  // is generous for that reason, and the exact numbers are printed anyway.
  check(`${p.name} wavelength`, lambdaMeas, pred.lambda, 'cells', 20);
}

console.log(failures === 0 ? 'all receipts stamped.' : failures + ' receipt(s) FAILED');
process.exit(failures === 0 ? 0 : 1);
