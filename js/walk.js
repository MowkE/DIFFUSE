// walk.js
// Tab 01. N walkers take fixed-length steps in random directions from a
// point release. The code below never mentions Fick's laws; it only moves
// dots. The receipts compare what emerges against what theory says should:
//   measured D from the fitted MSD slope, versus D = L^2 r / 4 from the
//   step length L and step rate r alone.
import { linearFit, slopeToD, pctOff, mulberry32 } from './mathcore.js';
import { Plot, PAL } from './plot.js';
import { logLine, receiptHTML } from './log.js';

const TAU = Math.PI * 2;
const SAMPLE_DT = 0.25;      // sim seconds between MSD samples
const RECEIPT_EVERY = 7;     // real seconds between log stamps
const HIST_BINS = 43;

export const walk = {
  id: 'walk',

  init() {
    this.dish = document.getElementById('dish-walk');
    this.ctx = this.dish.getContext('2d');
    this.msdPlot = new Plot(document.getElementById('plot-msd'));
    this.histPlot = new Plot(document.getElementById('plot-hist'));
    this.readout = document.getElementById('walk-readout');
    this.rng = mulberry32(0x5eed);
    this.params = { n: 4000, step: 3, rate: 90 };
    this.sinceReceipt = 0;

    const bindSlider = (id, outId, key, fmt) => {
      const el = document.getElementById(id);
      const out = document.getElementById(outId);
      el.addEventListener('input', () => { out.textContent = fmt(+el.value); });
      el.addEventListener('change', () => {
        this.params[key] = +el.value;
        this.restart('parameters changed, fresh drop. D set is now '
          + this.setD().toFixed(1) + ' px&#178;/s');
      });
    };
    bindSlider('walk-step', 'out-walk-step', 'step', (v) => v.toFixed(1) + ' px');
    bindSlider('walk-rate', 'out-walk-rate', 'rate', (v) => v.toFixed(0) + ' /s');
    bindSlider('walk-n', 'out-walk-n', 'n', (v) => v.toFixed(0));
    document.getElementById('walk-restart').addEventListener('click', () => {
      this.restart('fresh drop released at the center');
    });

    this.resize();
    this.restart(null);
  },

  // D implied by the set parameters. In 2D each step adds L^2 to the MSD,
  // so MSD(t) = L^2 r t = 4 D t and D = L^2 r / 4. This value is only ever
  // used for prediction overlays, never inside the measurement.
  setD() {
    return this.params.step * this.params.step * this.params.rate / 4;
  },

  restart(reasonHTML) {
    const n = this.params.n;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.steps = 0;
    this.carry = 0;
    this.samples = [];
    this.sinceSample = 0;
    if (reasonHTML) logLine('WALK', 'methylene', reasonHTML);
  },

  simTime() {
    return this.steps / this.params.rate;
  },

  enter() {
    this.resize();
    logLine('WALK', 'methylene',
      'watching ' + this.params.n + ' walkers. D set = L&#178;r/4 = '
      + this.setD().toFixed(1) + ' px&#178;/s');
  },

  resize() {
    const w = this.dish.clientWidth;
    if (w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    this.dish.width = Math.round(w * dpr);
    this.dish.height = Math.round(w * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.size = w;
    this.msdPlot.resize();
    this.histPlot.resize();
  },

  frame(dt) {
    const { n, step, rate } = this.params;
    this.carry += rate * dt;
    let todo = Math.floor(this.carry);
    this.carry -= todo;
    if (todo > 12) todo = 12; // keep a laggy tab honest rather than jumpy

    for (let s = 0; s < todo; s++) {
      for (let i = 0; i < n; i++) {
        const a = this.rng() * TAU;
        this.x[i] += step * Math.cos(a);
        this.y[i] += step * Math.sin(a);
      }
      this.steps++;
      this.sinceSample += 1 / rate;
      if (this.sinceSample >= SAMPLE_DT) {
        this.sinceSample -= SAMPLE_DT;
        this.recordMSD();
      }
    }

    this.drawDish();
    this.drawMSD();
    this.drawHist();

    this.sinceReceipt += dt;
    if (this.sinceReceipt > RECEIPT_EVERY) {
      this.sinceReceipt = 0;
      this.stampReceipt(false);
    }

    // When the cloud reaches the dish wall the run is done: stamp the final
    // receipt and release a fresh drop so the histogram stays interesting.
    const last = this.samples[this.samples.length - 1];
    if (last && Math.sqrt(last[1]) > 0.62 * (this.size / 2)) {
      this.stampReceipt(true);
      this.restart('cloud reached the dish wall, run closed. fresh drop.');
    }
  },

  recordMSD() {
    const n = this.params.n;
    let s = 0;
    for (let i = 0; i < n; i++) s += this.x[i] * this.x[i] + this.y[i] * this.y[i];
    this.samples.push([this.simTime(), s / n]);
  },

  // The receipt. The slope comes from a plain least-squares fit of the
  // recorded MSD samples; theory never touches this path.
  measureD() {
    if (this.samples.length < 10) return null;
    const xs = this.samples.map((p) => p[0]);
    const ys = this.samples.map((p) => p[1]);
    const fit = linearFit(xs, ys);
    if (!fit.ok) return null;
    return { D: slopeToD(fit.slope, 2), fit };
  },

  stampReceipt(final) {
    const m = this.measureD();
    if (!m) return;
    const Dset = this.setD();
    const off = pctOff(m.D, Dset);
    this.readout.innerHTML = 'D measured <b>' + m.D.toFixed(1) + '</b> px&#178;/s'
      + ' &#183; D set L&#178;r/4 = ' + Dset.toFixed(1)
      + ' &#183; off by ' + off.toFixed(1) + '%';
    logLine('WALK', 'methylene', (final ? 'final stamp: ' : '')
      + 'D = ' + receiptHTML(m.D.toFixed(1) + ' px&#178;/s', Dset.toFixed(1) + ' px&#178;/s', off)
      + ' <span class="pred">(' + this.samples.length + ' MSD samples)</span>');
  },

  drawDish() {
    const c = this.ctx, w = this.size, half = w / 2;
    c.fillStyle = PAL.glass;
    c.fillRect(0, 0, w, w);

    // reticle: pencil rings every 60 px, like a stage micrometer
    c.strokeStyle = PAL.pencil;
    c.globalAlpha = 0.35;
    c.lineWidth = 1;
    for (let r = 60; r < half; r += 60) {
      c.beginPath();
      c.arc(half, half, r, 0, TAU);
      c.stroke();
    }
    c.globalAlpha = 1;

    // origin mark
    c.strokeStyle = PAL.ink;
    c.globalAlpha = 0.5;
    c.beginPath();
    c.moveTo(half - 6, half); c.lineTo(half + 6, half);
    c.moveTo(half, half - 6); c.lineTo(half, half + 6);
    c.stroke();
    c.globalAlpha = 1;

    // the walkers, methylene ink
    c.fillStyle = PAL.methylene;
    c.globalAlpha = 0.5;
    const n = this.params.n;
    for (let i = 0; i < n; i++) {
      c.fillRect(half + this.x[i] - 1, half + this.y[i] - 1, 2, 2);
    }
    c.globalAlpha = 1;
  },

  drawMSD() {
    const p = this.msdPlot;
    const t = Math.max(this.simTime(), 4);
    const last = this.samples[this.samples.length - 1];
    const yTop = Math.max(last ? last[1] * 1.25 : 1, 4 * this.setD() * t * 1.1, 100);
    p.begin(0, t, 0, yTop);
    // prediction: MSD = 4 D_set t, dashed stain
    p.line([[0, 0], [t, 4 * this.setD() * t]], PAL.methylene, { dash: [5, 4] });
    // measurement: sampled points and fitted line, solid ink
    if (this.samples.length > 1) {
      p.dots(this.samples, PAL.ink, 1.4, 0.5);
      const m = this.measureD();
      if (m) {
        p.line([[0, m.fit.intercept], [t, m.fit.intercept + 4 * m.D * t]],
          PAL.ink, { width: 1.6 });
      }
    }
    p.note('dashed: 4 D_set t', t * 0.03, yTop * 0.93, PAL.methylene);
  },

  drawHist() {
    const p = this.histPlot;
    const R = this.size / 2;
    const binW = 2 * R / HIST_BINS;
    const counts = new Float64Array(HIST_BINS);
    const n = this.params.n;
    for (let i = 0; i < n; i++) {
      const b = Math.floor((this.x[i] + R) / binW);
      if (b >= 0 && b < HIST_BINS) counts[b]++;
    }
    const t = Math.max(this.simTime(), 0.05);
    const D = this.setD();
    // predicted profile from Fick's second law for a point release:
    // n(x, t) = N binW exp(-x^2 / 4Dt) / sqrt(4 pi D t)
    const norm = n * binW / Math.sqrt(4 * Math.PI * D * t);
    const pred = [];
    for (let i = 0; i <= 80; i++) {
      const x = -R + (2 * R * i / 80);
      pred.push([x, norm * Math.exp(-x * x / (4 * D * t))]);
    }
    let yTop = norm * 1.2;
    for (let b = 0; b < HIST_BINS; b++) yTop = Math.max(yTop, counts[b] * 1.15);
    p.begin(-R, R, 0, Math.max(yTop, 10));
    const bars = [];
    for (let b = 0; b < HIST_BINS; b++) {
      bars.push([-R + (b + 0.5) * binW, counts[b]]);
    }
    p.bars(bars, binW, PAL.ink, 0.28);
    p.line(pred, PAL.methylene, { dash: [5, 4], width: 1.6 });
  },
};
