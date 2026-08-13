// morphogen.js
// Tab 02. A 1D morphogen gradient across a stand-in embryo: source clamped
// at the left rim, first-order decay everywhere, diffusion in between.
// The steady profile should be exponential with length scale
// lambda = sqrt(D / k). The receipt fits lambda out of the live profile and
// compares it against sqrt(D/k) computed from the set sliders. The French
// flag bands appear wherever the concentration crosses fixed thresholds.
import {
  fitDecayLength, crossingFromTheory, crossingFromProfile, pctOff, mulberry32,
} from './mathcore.js';
import { Plot, PAL } from './plot.js';
import { logLine, receiptHTML } from './log.js';

const M = 200;          // cells along the embryo
const T_HI = 0.20;      // head/thorax threshold
const T_LO = 0.04;      // thorax/tail threshold
const SIM_SPEED = 10;   // sim seconds per real second
const DUST = 340;       // cosmetic dust motes

export const morphogen = {
  id: 'morphogen',

  init() {
    this.dish = document.getElementById('dish-morphogen');
    this.ctx = this.dish.getContext('2d');
    this.plot = new Plot(document.getElementById('plot-profile'));
    this.readout = document.getElementById('morph-readout');
    this.params = { D: 48, k: 0.030 };
    this.rng = mulberry32(0xbeef);
    this.c = new Float64Array(M);
    this.cNext = new Float64Array(M);
    this.c[0] = 1; // the source is on from the start
    this.settled = false;
    this.simT = 0;
    this.dust = [];
    for (let i = 0; i < DUST; i++) {
      this.dust.push({ x: this.rng(), y: this.rng() });
    }

    const bind = (id, outId, key, fmt) => {
      const el = document.getElementById(id);
      const out = document.getElementById(outId);
      el.addEventListener('input', () => {
        out.textContent = fmt(+el.value);
        this.params[key] = +el.value;
        this.settled = false;
      });
      el.addEventListener('change', () => {
        logLine('MORPH', 'eosin', key === 'D'
          ? 'D set to ' + (+el.value).toFixed(0) + ' cell&#178;/s, relaxing to the new steady state'
          : 'k set to ' + (+el.value).toFixed(3) + ' /s, relaxing to the new steady state');
      });
    };
    bind('morph-d', 'out-morph-d', 'D', (v) => v.toFixed(0) + ' cell²/s');
    bind('morph-k', 'out-morph-k', 'k', (v) => v.toFixed(3) + ' /s');
    document.getElementById('morph-restart').addEventListener('click', () => {
      this.c.fill(0);
      this.c[0] = 1;
      this.simT = 0;
      this.settled = false;
      logLine('MORPH', 'eosin', 'rinsed. the source refills the embryo from the left rim');
    });

    this.resize();
  },

  lambdaPred() {
    return Math.sqrt(this.params.D / this.params.k);
  },

  enter() {
    this.resize();
    logLine('MORPH', 'eosin', 'source clamped at x = 0. lambda predicted sqrt(D/k) = '
      + this.lambdaPred().toFixed(1) + ' cells');
  },

  resize() {
    const w = this.dish.clientWidth;
    if (w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    this.dish.width = Math.round(w * dpr);
    this.dish.height = Math.round(w * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.size = w;
    this.plot.resize();
  },

  frame(dt) {
    const { D, k } = this.params;
    const T = Math.min(dt, 0.05) * SIM_SPEED;
    const dtMax = 0.35 / (D + k);       // explicit Euler comfort zone, dx = 1
    const steps = Math.min(400, Math.ceil(T / dtMax));
    const h = T / steps;
    let maxDelta = 0;

    for (let s = 0; s < steps; s++) {
      const c = this.c, cn = this.cNext;
      cn[0] = 1; // clamped source
      for (let i = 1; i < M; i++) {
        const right = i === M - 1 ? c[i - 1] : c[i + 1]; // no-flux far wall
        const lap = c[i - 1] - 2 * c[i] + right;
        cn[i] = c[i] + h * (D * lap - k * c[i]);
        const d = Math.abs(cn[i] - c[i]);
        if (d > maxDelta) maxDelta = d;
      }
      this.c = cn;
      this.cNext = c;
    }
    this.simT += T;

    const rate = maxDelta / (T / steps); // change per sim second
    if (!this.settled && this.simT > 1 && rate < 2e-4) {
      this.settled = true;
      this.stampReceipt();
    }

    this.jiggleDust(dt);
    this.drawDish();
    this.drawProfile();
  },

  // The receipt. lambda is fitted from the live profile on a window that
  // avoids the clamped source and the no-flux wall; the prediction comes
  // from the sliders alone. A second line checks the head/thorax boundary.
  stampReceipt() {
    let fit = fitDecayLength(this.c, 0.03, 0.5);
    if (fit.ok) {
      // second pass, staying 2.5 fitted lambdas away from the no-flux wall
      const second = fitDecayLength(this.c, 0.03, 0.5, (M - 1) - 2.5 * fit.lambda);
      if (second.ok) fit = second;
    }
    const lp = this.lambdaPred();
    if (!fit.ok) {
      this.readout.innerHTML = 'profile too shallow to fit; try smaller k or larger D';
      logLine('MORPH', 'eosin', 'steady, but fewer than 8 usable cells in the fit window. no stamp.');
      return;
    }
    const off = pctOff(fit.lambda, lp);
    this.readout.innerHTML = 'lambda measured <b>' + fit.lambda.toFixed(1) + '</b> cells'
      + ' &#183; sqrt(D/k) = ' + lp.toFixed(1)
      + ' &#183; off by ' + off.toFixed(1) + '%';
    logLine('MORPH', 'eosin', 'steady state. lambda = '
      + receiptHTML(fit.lambda.toFixed(1) + ' cells', lp.toFixed(1) + ' cells', off)
      + ' <span class="pred">(' + fit.points + ' cells in fit)</span>');

    const xMeas = crossingFromProfile(this.c, T_HI);
    const xPred = crossingFromTheory(lp, M - 1, T_HI);
    if (xMeas > 0) {
      logLine('MORPH', 'eosin', 'head/thorax boundary at x = '
        + receiptHTML(xMeas.toFixed(1), xPred.toFixed(1), pctOff(xMeas, xPred)));
    }
  },

  jiggleDust(dt) {
    // Cosmetic Brownian dust so the dish reads as liquid. Resampled from the
    // live profile now and then; it decorates the data, it is not the data.
    for (const d of this.dust) {
      d.x += (this.rng() - 0.5) * 0.6 * dt;
      d.y += (this.rng() - 0.5) * 0.6 * dt;
      d.x = Math.min(1, Math.max(0, d.x));
      d.y = Math.min(1, Math.max(0, d.y));
    }
    this.dustClock = (this.dustClock || 0) + dt;
    if (this.dustClock > 3) {
      this.dustClock = 0;
      for (const d of this.dust) {
        // rejection-sample x from the concentration profile
        for (let tries = 0; tries < 20; tries++) {
          const x = this.rng();
          if (this.rng() < this.c[Math.floor(x * (M - 1))]) { d.x = x; break; }
        }
      }
    }
  },

  bandColor(c) {
    if (c >= T_HI) return PAL.methylene;
    if (c >= T_LO) return PAL.glass;
    return PAL.eosin;
  },

  drawDish() {
    const ctx = this.ctx, w = this.size;
    ctx.fillStyle = PAL.glass;
    ctx.fillRect(0, 0, w, w);

    const capW = 0.80 * w, capH = 0.34 * w;
    const x0 = (w - capW) / 2, y0 = (w - capH) / 2, r = capH / 2;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.arcTo(x0 + capW, y0, x0 + capW, y0 + capH, r);
    ctx.arcTo(x0 + capW, y0 + capH, x0, y0 + capH, r);
    ctx.arcTo(x0, y0 + capH, x0, y0, r);
    ctx.arcTo(x0, y0, x0 + capW, y0, r);
    ctx.closePath();
    ctx.clip();

    // top half: the raw morphogen, white to methylene
    const cols = Math.ceil(capW);
    for (let px = 0; px < cols; px++) {
      const cell = Math.min(M - 1, Math.floor(px / capW * M));
      const v = Math.pow(this.c[cell], 0.55); // gamma so the tail stays visible
      ctx.fillStyle = PAL.methylene;
      ctx.globalAlpha = v;
      ctx.fillRect(x0 + px, y0, 1.5, capH / 2);
    }
    ctx.globalAlpha = 1;

    // bottom half: the French flag readout
    for (let px = 0; px < cols; px++) {
      const cell = Math.min(M - 1, Math.floor(px / capW * M));
      ctx.fillStyle = this.bandColor(this.c[cell]);
      ctx.fillRect(x0 + px, y0 + capH / 2, 1.5, capH / 2);
    }

    // divider and outline
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + capH / 2);
    ctx.lineTo(x0 + capW, y0 + capH / 2);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = PAL.ink;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.arcTo(x0 + capW, y0, x0 + capW, y0 + capH, r);
    ctx.arcTo(x0 + capW, y0 + capH, x0, y0 + capH, r);
    ctx.arcTo(x0, y0 + capH, x0, y0, r);
    ctx.arcTo(x0, y0, x0 + capW, y0, r);
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 1;

    // source marker at the west rim
    ctx.fillStyle = PAL.ink;
    ctx.font = '10px "Spline Sans Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('source', x0, y0 - 8);
    ctx.fillText('head', x0 + capW * 0.12, y0 + capH + 14);
    ctx.fillText('thorax', x0 + capW * 0.45, y0 + capH + 14);
    ctx.fillText('tail', x0 + capW * 0.85, y0 + capH + 14);

    // dust
    ctx.fillStyle = PAL.ink;
    ctx.globalAlpha = 0.14;
    for (const d of this.dust) {
      ctx.fillRect(x0 + d.x * capW, y0 + d.y * capH, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
  },

  drawProfile() {
    const p = this.plot;
    p.begin(0, M - 1, 0, 1.05);
    // thresholds ruled in pencil
    p.hline(T_HI, PAL.pencil, [3, 3]);
    p.hline(T_LO, PAL.pencil, [3, 3]);
    // prediction: the full steady solution for a clamped source with a
    // no-flux wall, using lambda from the sliders alone. dashed stain.
    const lp = this.lambdaPred();
    const pred = [];
    const denom = Math.cosh((M - 1) / lp);
    for (let i = 0; i < M; i += 2) {
      pred.push([i, Math.cosh((M - 1 - i) / lp) / denom]);
    }
    p.line(pred, PAL.eosin, { dash: [5, 4], width: 1.6 });
    // measurement: the live profile, solid ink
    const live = [];
    for (let i = 0; i < M; i += 1) live.push([i, this.c[i]]);
    p.line(live, PAL.ink, { width: 1.6 });
    p.note('T_hi', 4, T_HI + 0.03, PAL.pencil);
    p.note('T_lo', 4, T_LO + 0.03, PAL.pencil);
  },
};
