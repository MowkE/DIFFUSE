// mathcore.js
// Pure math shared by the live site and the node receipt tests.
// Nothing in here touches canvas, WebGL, or the DOM, so the exact code that
// stamps receipts in the browser can be interrogated under node. That is the
// whole point: the measurement path never contains the expected answer.

// ---------------------------------------------------------------- fitting --

// Ordinary least squares through (xs, ys). Returns slope and intercept.
export function linearFit(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
    sxx += xs[i] * xs[i];
    sxy += xs[i] * ys[i];
  }
  const denom = n * sxx - sx * sx;
  if (n < 2 || denom === 0) return { ok: false, slope: 0, intercept: 0, n };
  const slope = (n * sxy - sx * sy) / denom;
  return { ok: true, slope, intercept: (sy - slope * sx) / n, n };
}

// MSD(t) = 2 d D t for an unbiased random walk in d dimensions, so the
// diffusion coefficient falls out of the fitted slope.
export function slopeToD(slope, dim = 2) {
  return slope / (2 * dim);
}

// Fit c(x) ~ A exp(-x / lambda) on the cells where cLo < c[i] < cHi and
// i <= xMax. The window keeps us away from the clamped source and from the
// far wall, where the true steady profile flattens into a cosh. Callers can
// run this twice: once to get a rough lambda, then again with xMax pulled
// a few lambdas off the wall. Both passes use only measured data.
export function fitDecayLength(c, cLo, cHi, xMax = Infinity) {
  const xs = [], ys = [];
  for (let i = 0; i < c.length; i++) {
    if (i > xMax) break;
    if (c[i] > cLo && c[i] < cHi) {
      xs.push(i);
      ys.push(Math.log(c[i]));
    }
  }
  if (xs.length < 8) return { ok: false };
  const f = linearFit(xs, ys);
  if (!f.ok || f.slope >= 0) return { ok: false };
  return { ok: true, lambda: -1 / f.slope, points: xs.length };
}

// Steady state of dc/dt = D c'' - k c with c(0) = 1 clamped and a no-flux
// wall at x = L is c(x) = cosh((L - x) / lambda) / cosh(L / lambda) with
// lambda = sqrt(D / k). Solve c(x) = T for x by bisection. This is the
// prediction side of the band-boundary receipt; it uses only set parameters.
export function crossingFromTheory(lambda, L, T) {
  const prof = (x) => Math.cosh((L - x) / lambda) / Math.cosh(L / lambda);
  if (prof(L) >= T) return L;
  let lo = 0, hi = L;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (prof(mid) > T) lo = mid; else hi = mid;
  }
  return 0.5 * (lo + hi);
}

// Measurement side of the same receipt: find where the sampled profile
// actually crosses T, with linear interpolation between cells.
export function crossingFromProfile(c, T) {
  for (let i = 1; i < c.length; i++) {
    if (c[i - 1] >= T && c[i] < T) {
      const f = (c[i - 1] - T) / (c[i - 1] - c[i]);
      return i - 1 + f;
    }
  }
  return -1;
}

// ------------------------------------------- Gray-Scott linear stability --

// Nontrivial homogeneous steady states of the Gray-Scott reactions.
// They exist only when F >= 4 (F + k)^2, which requires k < 1/16.
export function gsSteadyStates(F, k) {
  const s = F + k;
  const disc = 1 - 4 * s * s / F;
  if (disc < 0) return [];
  const r = Math.sqrt(disc);
  return [(1 - r) / 2, (1 + r) / 2].map((u) => ({ u, v: F * (1 - u) / s }));
}

// Largest real part among eigenvalues of the Jacobian of the reaction terms
// linearized about (u, v), with diffusion damping -D q^2 on the diagonal.
// This is the dispersion relation sigma(q) evaluated numerically.
export function gsGrowthRate(F, k, Du, Dv, u, v, q) {
  const q2 = q * q;
  const fu = -v * v - F - Du * q2;
  const fv = -2 * u * v;
  const gu = v * v;
  const gv = 2 * u * v - (F + k) - Dv * q2;
  const tr = fu + gv;
  const det = fu * gv - fv * gu;
  const disc = tr * tr / 4 - det;
  return disc >= 0 ? tr / 2 + Math.sqrt(disc) : tr / 2;
}

// Scan the dispersion relation for the fastest growing wavenumber q*.
// A Turing base state must be stable to uniform perturbations (sigma(0) < 0)
// yet unstable at some finite q. Nothing here knows the answer in advance;
// it is found by walking sigma(q) on a grid and refining the peak.
export function gsTuringPrediction(F, k, Du, Dv) {
  const states = gsSteadyStates(F, k);
  if (states.length === 0) {
    return { ok: false, reason: 'no patterned homogeneous state exists at these F, k' };
  }
  let best = null;
  for (const s of states) {
    if (gsGrowthRate(F, k, Du, Dv, s.u, s.v, 0) >= 0) continue;
    let qBest = 0, sBest = -Infinity;
    for (let q = 0.004; q <= 1.5; q += 0.002) {
      const g = gsGrowthRate(F, k, Du, Dv, s.u, s.v, q);
      if (g > sBest) { sBest = g; qBest = q; }
    }
    if (sBest <= 0) continue;
    const h = 0.002;
    const g0 = gsGrowthRate(F, k, Du, Dv, s.u, s.v, qBest - h);
    const g2 = gsGrowthRate(F, k, Du, Dv, s.u, s.v, qBest + h);
    const d = g0 - 2 * sBest + g2;
    const q = d < 0 ? qBest + 0.5 * h * (g0 - g2) / d : qBest;
    if (!best || sBest > best.sigma) {
      best = { ok: true, q, lambda: 2 * Math.PI / q, sigma: sBest, u: s.u, v: s.v };
    }
  }
  if (!best) {
    return { ok: false, reason: 'homogeneous states here are not Turing-unstable' };
  }
  return best;
}

// ---------------------------------------------------------------- spectra --

// In-place iterative radix-2 FFT. Lengths must be powers of two.
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < half; j++) {
        const a = i + j, b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

// Radially averaged power spectrum of an n by n field (n a power of two).
// The mean is removed first so the DC term does not swamp the pattern.
// power[m] is the mean power at radial mode m, m = 1 .. n/2.
export function radialPowerSpectrum(field, n) {
  const size = n * n;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let mean = 0;
  for (let i = 0; i < size; i++) mean += field[i];
  mean /= size;
  for (let i = 0; i < size; i++) re[i] = field[i] - mean;

  const tr = new Float64Array(n), ti = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    const row = y * n;
    for (let x = 0; x < n; x++) { tr[x] = re[row + x]; ti[x] = im[row + x]; }
    fft(tr, ti);
    for (let x = 0; x < n; x++) { re[row + x] = tr[x]; im[row + x] = ti[x]; }
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { tr[y] = re[y * n + x]; ti[y] = im[y * n + x]; }
    fft(tr, ti);
    for (let y = 0; y < n; y++) { re[y * n + x] = tr[y]; im[y * n + x] = ti[y]; }
  }

  const half = n >> 1;
  const power = new Float64Array(half + 1);
  const count = new Uint32Array(half + 1);
  for (let y = 0; y < n; y++) {
    const fy = y <= half ? y : y - n;
    for (let x = 0; x < n; x++) {
      const fx = x <= half ? x : x - n;
      const m = Math.round(Math.sqrt(fx * fx + fy * fy));
      if (m < 1 || m > half) continue;
      const i = y * n + x;
      power[m] += re[i] * re[i] + im[i] * im[i];
      count[m]++;
    }
  }
  for (let m = 1; m <= half; m++) if (count[m]) power[m] /= count[m];
  return power;
}

// Find the dominant radial mode in [mMin, mMax], refined by fitting a
// parabola to log power at the three points around the peak. The measured
// wavelength is then n / mode grid cells. Prominence (peak over median in
// the band) tells us whether a pattern has actually formed yet.
export function spectrumPeak(power, mMin, mMax) {
  let best = -1, bp = -Infinity;
  for (let m = mMin; m <= mMax; m++) {
    if (power[m] > bp) { bp = power[m]; best = m; }
  }
  if (best < 0 || bp <= 0) return { ok: false };
  let mode = best;
  if (best > mMin && best < mMax) {
    const l0 = Math.log(power[best - 1] + 1e-30);
    const l1 = Math.log(power[best] + 1e-30);
    const l2 = Math.log(power[best + 1] + 1e-30);
    const d = l0 - 2 * l1 + l2;
    if (d < 0) mode = best + 0.5 * (l0 - l2) / d;
  }
  const vals = [];
  for (let m = mMin; m <= mMax; m++) vals.push(power[m]);
  vals.sort((a, b) => a - b);
  const median = vals[vals.length >> 1] || 1e-30;
  return { ok: true, mode, power: bp, prominence: bp / (median + 1e-30) };
}

// -------------------------------------------------- Gray-Scott CPU stepper --

// One forward Euler step of Gray-Scott on an n by n periodic grid, dx = 1.
// Used by the CPU fallback in the browser and by the node receipt tests.
export function gsStep(u, v, un, vn, n, F, k, Du, Dv, dt) {
  const sumFk = F + k;
  for (let y = 0; y < n; y++) {
    const y0 = y * n;
    const ym = ((y + n - 1) % n) * n;
    const yp = ((y + 1) % n) * n;
    for (let x = 0; x < n; x++) {
      const xm = (x + n - 1) % n;
      const xp = (x + 1) % n;
      const i = y0 + x;
      const uc = u[i], vc = v[i];
      const lapU = u[y0 + xm] + u[y0 + xp] + u[ym + x] + u[yp + x] - 4 * uc;
      const lapV = v[y0 + xm] + v[y0 + xp] + v[ym + x] + v[yp + x] - 4 * vc;
      const uvv = uc * vc * vc;
      un[i] = uc + dt * (Du * lapU - uvv + F * (1 - uc));
      vn[i] = vc + dt * (Dv * lapV + uvv - sumFk * vc);
    }
  }
}

// ------------------------------------------------------------------- misc --

// Small deterministic PRNG so node tests are reproducible.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pctOff(measured, predicted) {
  return Math.abs(measured / predicted - 1) * 100;
}
