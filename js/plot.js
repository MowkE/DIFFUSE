// plot.js
// A tiny hand-rolled plot helper. Axes, ticks, lines, dots. Nothing more.
// Convention across the whole bench: measured curves are solid ink,
// predicted curves are dashed stain.

export const PAL = {};

export function initPalette() {
  const cs = getComputedStyle(document.documentElement);
  for (const name of ['agar', 'glass', 'ink', 'methylene', 'eosin', 'malachite', 'pencil']) {
    PAL[name] = cs.getPropertyValue('--' + name).trim();
  }
}

function fmtTick(v) {
  const a = Math.abs(v);
  if (a >= 100000) return (v / 1000).toFixed(0) + 'k';
  if (a >= 10000) return (v / 1000).toFixed(0) + 'k';
  if (a >= 1000) return (v / 1000).toFixed(1) + 'k';
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(0);
  if (a >= 1) return v.toFixed(1);
  if (a === 0) return '0';
  return v.toPrecision(2);
}

export class Plot {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.m = { l: 40, r: 8, t: 8, b: 20 };
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
  }

  // Set data ranges, clear, draw the frame and ticks.
  begin(x0, x1, y0, y1) {
    if (!this.w) this.resize();
    this.x0 = x0; this.x1 = x1; this.y0 = y0; this.y1 = y1;
    const c = this.ctx, m = this.m;
    c.clearRect(0, 0, this.w, this.h);
    c.fillStyle = PAL.glass;
    c.fillRect(0, 0, this.w, this.h);
    c.strokeStyle = PAL.pencil;
    c.lineWidth = 1;
    c.strokeRect(m.l + 0.5, m.t + 0.5, this.w - m.l - m.r - 1, this.h - m.t - m.b - 1);
    c.fillStyle = PAL.pencil;
    c.font = '9px "Spline Sans Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'top';
    for (let i = 0; i <= 4; i++) {
      const x = x0 + (x1 - x0) * i / 4;
      c.fillText(fmtTick(x), this.sx(x), this.h - m.b + 4);
    }
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    for (let i = 0; i <= 3; i++) {
      const y = y0 + (y1 - y0) * i / 3;
      c.fillText(fmtTick(y), m.l - 4, this.sy(y));
    }
  }

  sx(x) {
    return this.m.l + (x - this.x0) / (this.x1 - this.x0) * (this.w - this.m.l - this.m.r);
  }

  sy(y) {
    return this.h - this.m.b - (y - this.y0) / (this.y1 - this.y0) * (this.h - this.m.t - this.m.b);
  }

  clipPlot() {
    const c = this.ctx, m = this.m;
    c.save();
    c.beginPath();
    c.rect(m.l, m.t, this.w - m.l - m.r, this.h - m.t - m.b);
    c.clip();
  }

  line(pts, color, { dash = null, width = 1.4 } = {}) {
    if (pts.length < 2) return;
    const c = this.ctx;
    this.clipPlot();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(dash || []);
    c.beginPath();
    c.moveTo(this.sx(pts[0][0]), this.sy(pts[0][1]));
    for (let i = 1; i < pts.length; i++) c.lineTo(this.sx(pts[i][0]), this.sy(pts[i][1]));
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  dots(pts, color, r = 1.6, alpha = 1) {
    const c = this.ctx;
    this.clipPlot();
    c.globalAlpha = alpha;
    c.fillStyle = color;
    for (const [x, y] of pts) {
      c.beginPath();
      c.arc(this.sx(x), this.sy(y), r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    c.restore();
  }

  bars(pts, binW, color, alpha = 0.25) {
    const c = this.ctx;
    this.clipPlot();
    c.globalAlpha = alpha;
    c.fillStyle = color;
    const y0px = this.sy(Math.max(this.y0, 0));
    for (const [x, y] of pts) {
      const xl = this.sx(x - binW / 2), xr = this.sx(x + binW / 2);
      const yt = this.sy(y);
      c.fillRect(xl, yt, Math.max(1, xr - xl - 0.5), y0px - yt);
    }
    c.globalAlpha = 1;
    c.restore();
  }

  vline(x, color, dash = null) {
    const c = this.ctx;
    this.clipPlot();
    c.strokeStyle = color;
    c.lineWidth = 1.2;
    c.setLineDash(dash || []);
    c.beginPath();
    c.moveTo(this.sx(x), this.m.t);
    c.lineTo(this.sx(x), this.h - this.m.b);
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  hline(y, color, dash = null) {
    const c = this.ctx;
    this.clipPlot();
    c.strokeStyle = color;
    c.lineWidth = 1;
    c.setLineDash(dash || []);
    c.beginPath();
    c.moveTo(this.m.l, this.sy(y));
    c.lineTo(this.w - this.m.r, this.sy(y));
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  note(text, x, y, color, align = 'left') {
    const c = this.ctx;
    c.fillStyle = color;
    c.font = '9px "Spline Sans Mono", monospace';
    c.textAlign = align;
    c.textBaseline = 'alphabetic';
    c.fillText(text, this.sx(x), this.sy(y));
  }
}
