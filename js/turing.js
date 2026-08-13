// turing.js
// Tab 03. Gray-Scott reaction-diffusion. The heavy lifting runs in a WebGL2
// fragment shader, ping-ponging between two float textures; if float render
// targets are missing we fall back to the same math on CPU typed arrays.
// The receipt: a radial FFT of the live field finds the dominant pattern
// wavelength, and the log compares it with the fastest-growing mode of the
// linearized system, computed numerically from the Jacobian. The expected
// answer appears nowhere in the measurement path.
import {
  gsTuringPrediction, gsStep, radialPowerSpectrum, spectrumPeak, pctOff, mulberry32,
} from './mathcore.js';
import { GS, PRESETS } from './presets.js';
import { Plot, PAL } from './plot.js';
import { logLine, receiptHTML } from './log.js';

const N = GS.n;
const MEASURE_EVERY = 5;     // real seconds between receipts
const STEPS_GPU = 14;        // sim steps per frame on the GPU
const STEPS_CPU = 5;         // sim steps per frame on typed arrays
const BRUSH_R = 7;           // brush radius in grid cells
const BRUSH_U = 0.5, BRUSH_V = 0.25;

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const STEP_FRAG = `#version 300 es
precision highp float;
uniform sampler2D S;
uniform float F, K, Du, Dv, dt;
uniform vec4 brush;   // x, y in cells; z radius (0 = off)
out vec4 outc;
void main() {
  ivec2 n = textureSize(S, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 c = texelFetch(S, p, 0).rg;
  vec2 l = texelFetch(S, ivec2((p.x + n.x - 1) % n.x, p.y), 0).rg;
  vec2 r = texelFetch(S, ivec2((p.x + 1) % n.x, p.y), 0).rg;
  vec2 b = texelFetch(S, ivec2(p.x, (p.y + n.y - 1) % n.y), 0).rg;
  vec2 t = texelFetch(S, ivec2(p.x, (p.y + 1) % n.y), 0).rg;
  vec2 lap = l + r + t + b - 4.0 * c;
  float uvv = c.r * c.g * c.g;
  vec2 nx = c + dt * vec2(Du * lap.r - uvv + F * (1.0 - c.r),
                          Dv * lap.g + uvv - (F + K) * c.g);
  if (brush.z > 0.0) {
    vec2 d = abs(vec2(p) + 0.5 - brush.xy);
    d = min(d, vec2(n) - d);
    if (dot(d, d) < brush.z * brush.z) nx = vec2(${BRUSH_U}, ${BRUSH_V});
  }
  outc = vec4(clamp(nx, 0.0, 1.5), 0.0, 1.0);
}`;

const SHOW_FRAG = `#version 300 es
precision highp float;
uniform sampler2D S;
uniform vec2 res;
uniform vec3 cLow, cMid, cHigh;
out vec4 outc;
float fetchV(ivec2 p, ivec2 n) {
  return texelFetch(S, ivec2((p.x + n.x) % n.x, (p.y + n.y) % n.y), 0).g;
}
void main() {
  ivec2 n = textureSize(S, 0);
  vec2 pos = gl_FragCoord.xy / res * vec2(n) - 0.5;
  ivec2 i0 = ivec2(floor(pos));
  vec2 f = fract(pos);
  float v00 = fetchV(i0, n);
  float v10 = fetchV(i0 + ivec2(1, 0), n);
  float v01 = fetchV(i0 + ivec2(0, 1), n);
  float v11 = fetchV(i0 + ivec2(1, 1), n);
  float v = mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
  float t = clamp((v - 0.02) / 0.42, 0.0, 1.0);
  vec3 col = mix(cLow, cMid, smoothstep(0.06, 0.55, t));
  col = mix(col, cHigh, smoothstep(0.55, 0.95, t));
  outc = vec4(col, 1.0);
}`;

function hexToRGB(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

export const turing = {
  id: 'turing',

  init() {
    this.dish = document.getElementById('dish-turing');
    this.plot = new Plot(document.getElementById('plot-spec'));
    this.readout = document.getElementById('turing-readout');
    this.bioEl = document.getElementById('turing-bio');
    this.modeEl = document.getElementById('turing-mode');
    this.rng = mulberry32(0xd15c);
    this.sinceMeasure = 0;
    this.lastPower = null;
    this.lastPeak = null;
    this.brush = null;
    this.paintedOnce = false;

    this.gpu = this.initGL();
    if (!this.gpu) this.initCPU();
    this.modeEl.textContent = this.gpu
      ? 'engine: WebGL2 float textures'
      : 'engine: CPU typed arrays';

    const chips = document.getElementById('turing-chips');
    for (const p of PRESETS) {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = p.name;
      b.dataset.preset = p.id;
      b.addEventListener('click', () => this.setPreset(p));
      chips.appendChild(b);
    }
    document.getElementById('turing-reseed').addEventListener('click', () => {
      this.seed();
      logLine('TURING', 'malachite', 'dish cleared and reseeded');
    });

    this.bindPainting();
    this.resize();
    this.setPreset(PRESETS[0]);
  },

  // ---------------------------------------------------------- painting ---
  bindPainting() {
    const toCell = (e) => {
      const r = this.dish.getBoundingClientRect();
      return [
        (e.clientX - r.left) / r.width * N,
        (1 - (e.clientY - r.top) / r.height) * N,
      ];
    };
    this.dish.addEventListener('pointerdown', (e) => {
      this.dish.setPointerCapture(e.pointerId);
      this.brush = toCell(e);
      if (!this.paintedOnce) {
        this.paintedOnce = true;
        logLine('TURING', 'malachite',
          'disturbance painted. watch it get digested back to the house wavelength');
      }
    });
    this.dish.addEventListener('pointermove', (e) => {
      if (this.brush) this.brush = toCell(e);
    });
    const up = () => { this.brush = null; };
    this.dish.addEventListener('pointerup', up);
    this.dish.addEventListener('pointercancel', up);
  },

  // ------------------------------------------------------------ engines ---
  initGL() {
    const gl = this.dish.getContext('webgl2', { antialias: false });
    if (!gl) return null;
    if (!gl.getExtension('EXT_color_buffer_float')) return null;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const program = (fs) => {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
      return p;
    };
    const stepProg = program(STEP_FRAG);
    const showProg = program(SHOW_FRAG);
    if (!stepProg || !showProg) return null;

    const mkTex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, N, N, 0, gl.RGBA, gl.FLOAT, null);
      return t;
    };
    const texA = mkTex(), texB = mkTex();
    const fboA = gl.createFramebuffer(), fboB = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texA, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texB, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    return {
      gl, stepProg, showProg,
      ping: { tex: texA, fbo: fboA },
      pong: { tex: texB, fbo: fboB },
      u: {
        step: {
          S: gl.getUniformLocation(stepProg, 'S'),
          F: gl.getUniformLocation(stepProg, 'F'),
          K: gl.getUniformLocation(stepProg, 'K'),
          Du: gl.getUniformLocation(stepProg, 'Du'),
          Dv: gl.getUniformLocation(stepProg, 'Dv'),
          dt: gl.getUniformLocation(stepProg, 'dt'),
          brush: gl.getUniformLocation(stepProg, 'brush'),
        },
        show: {
          S: gl.getUniformLocation(showProg, 'S'),
          res: gl.getUniformLocation(showProg, 'res'),
          cLow: gl.getUniformLocation(showProg, 'cLow'),
          cMid: gl.getUniformLocation(showProg, 'cMid'),
          cHigh: gl.getUniformLocation(showProg, 'cHigh'),
        },
      },
      readBuf: new Float32Array(N * N * 4),
    };
  },

  initCPU() {
    const size = N * N;
    this.cu = new Float32Array(size);
    this.cv = new Float32Array(size);
    this.cun = new Float32Array(size);
    this.cvn = new Float32Array(size);
    this.shade = document.createElement('canvas');
    this.shade.width = N;
    this.shade.height = N;
    this.shadeCtx = this.shade.getContext('2d');
    this.img = this.shadeCtx.createImageData(N, N);
    this.dishCtx = this.dish.getContext('2d');
  },

  // -------------------------------------------------------------- seeds ---
  makeSeedField() {
    const size = N * N;
    const u = new Float32Array(size);
    const v = new Float32Array(size);
    const p = this.preset;
    if (p.seed === 'noise' && this.pred.ok) {
      // start on the patterned homogeneous state plus small noise, so the
      // linear analysis is describing exactly what the sim experiences
      for (let i = 0; i < size; i++) {
        u[i] = this.pred.u + (this.rng() - 0.5) * 0.04;
        v[i] = this.pred.v + (this.rng() - 0.5) * 0.04;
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
            u[i] = BRUSH_U;
            v[i] = BRUSH_V;
          }
        }
      }
    }
    return { u, v };
  },

  seed() {
    const { u, v } = this.makeSeedField();
    if (this.gpu) {
      const { gl } = this.gpu;
      const rgba = new Float32Array(N * N * 4);
      for (let i = 0; i < N * N; i++) {
        rgba[i * 4] = u[i];
        rgba[i * 4 + 1] = v[i];
        rgba[i * 4 + 3] = 1;
      }
      for (const side of [this.gpu.ping, this.gpu.pong]) {
        gl.bindTexture(gl.TEXTURE_2D, side.tex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RGBA, gl.FLOAT, rgba);
      }
    } else {
      this.cu.set(u);
      this.cv.set(v);
    }
    this.sinceMeasure = 0;
    this.lastPeak = null;
  },

  setPreset(p) {
    this.preset = p;
    // the prediction side of the receipt: numeric linear stability analysis
    this.pred = gsTuringPrediction(p.F, p.k, GS.Du, p.Dv);
    document.querySelectorAll('#turing-chips .chip').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === p.id);
    });
    this.bioEl.textContent = p.note;
    this.seed();
    this.readout.innerHTML = 'pattern forming, first receipt in a few seconds';
    const head = p.name + ': F = ' + p.F + ', k = ' + p.k
      + ', Du/Dv = ' + (GS.Du / p.Dv).toFixed(0);
    if (this.pred.ok) {
      logLine('TURING', 'malachite', head
        + '. linear stability says the fastest mode is q* = ' + this.pred.q.toFixed(3)
        + ' rad/cell, wavelength <span class="pred">' + this.pred.lambda.toFixed(1)
        + ' cells</span>');
    } else {
      logLine('TURING', 'malachite', head + '. ' + this.pred.reason);
    }
  },

  enter() {
    this.resize();
  },

  resize() {
    const w = this.dish.clientWidth;
    if (w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    this.dish.width = Math.round(w * dpr);
    this.dish.height = Math.round(w * dpr);
    if (!this.gpu && this.dishCtx) {
      this.dishCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.plot.resize();
  },

  frame(dt) {
    const p = this.preset;
    if (this.gpu) {
      const g = this.gpu, gl = g.gl;
      gl.useProgram(g.stepProg);
      gl.viewport(0, 0, N, N);
      gl.uniform1f(g.u.step.F, p.F);
      gl.uniform1f(g.u.step.K, p.k);
      gl.uniform1f(g.u.step.Du, GS.Du);
      gl.uniform1f(g.u.step.Dv, p.Dv);
      gl.uniform1f(g.u.step.dt, GS.dt);
      for (let s = 0; s < STEPS_GPU; s++) {
        const br = this.brush && s === 0 ? this.brush : null;
        gl.uniform4f(g.u.step.brush, br ? br[0] : 0, br ? br[1] : 0, br ? BRUSH_R : 0, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, g.pong.fbo);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, g.ping.tex);
        gl.uniform1i(g.u.step.S, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const t = g.ping; g.ping = g.pong; g.pong = t;
      }
      // display pass
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.dish.width, this.dish.height);
      gl.useProgram(g.showProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, g.ping.tex);
      gl.uniform1i(g.u.show.S, 0);
      gl.uniform2f(g.u.show.res, this.dish.width, this.dish.height);
      gl.uniform3fv(g.u.show.cLow, hexToRGB(PAL.glass));
      gl.uniform3fv(g.u.show.cMid, hexToRGB(PAL.malachite));
      gl.uniform3fv(g.u.show.cHigh, hexToRGB('#16241c'));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      if (this.brush) this.stampBrushCPU();
      for (let s = 0; s < STEPS_CPU; s++) {
        gsStep(this.cu, this.cv, this.cun, this.cvn, N, p.F, p.k, GS.Du, p.Dv, GS.dt);
        let t = this.cu; this.cu = this.cun; this.cun = t;
        t = this.cv; this.cv = this.cvn; this.cvn = t;
      }
      this.renderCPU();
    }

    this.sinceMeasure += dt;
    if (this.sinceMeasure > MEASURE_EVERY) {
      this.sinceMeasure = 0;
      this.measure();
    }
    this.drawSpectrum();
  },

  stampBrushCPU() {
    // brush coords are GL-style bottom-origin; the CPU canvas renders row 0
    // at the top, so flip y here
    const [bx, by] = this.brush;
    const cx = Math.round(bx), cy = Math.round(N - by);
    for (let y = cy - BRUSH_R; y <= cy + BRUSH_R; y++) {
      for (let x = cx - BRUSH_R; x <= cx + BRUSH_R; x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 > BRUSH_R * BRUSH_R) continue;
        const i = ((y + N) % N) * N + ((x + N) % N);
        this.cu[i] = BRUSH_U;
        this.cv[i] = BRUSH_V;
      }
    }
  },

  renderCPU() {
    const lo = hexToRGB(PAL.glass), mid = hexToRGB(PAL.malachite), hi = hexToRGB('#16241c');
    const d = this.img.data;
    const smooth = (a, b, x) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    for (let i = 0; i < N * N; i++) {
      const t = Math.min(1, Math.max(0, (this.cv[i] - 0.02) / 0.42));
      const m1 = smooth(0.06, 0.55, t), m2 = smooth(0.55, 0.95, t);
      for (let ch = 0; ch < 3; ch++) {
        const c = (lo[ch] + (mid[ch] - lo[ch]) * m1) * (1 - m2) + hi[ch] * m2;
        d[i * 4 + ch] = Math.round(c * 255);
      }
      d[i * 4 + 3] = 255;
    }
    this.shadeCtx.putImageData(this.img, 0, 0);
    const w = this.dish.clientWidth;
    this.dishCtx.imageSmoothingEnabled = true;
    this.dishCtx.drawImage(this.shade, 0, 0, w, w);
  },

  readV() {
    if (this.gpu) {
      const g = this.gpu, gl = g.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, g.ping.fbo);
      gl.readPixels(0, 0, N, N, gl.RGBA, gl.FLOAT, g.readBuf);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const v = new Float32Array(N * N);
      for (let i = 0; i < N * N; i++) v[i] = g.readBuf[i * 4 + 1];
      return v;
    }
    return this.cv;
  },

  // The measurement side of the receipt: radial FFT of the live field.
  measure() {
    const v = this.readV();
    const power = radialPowerSpectrum(v, N);
    const pk = spectrumPeak(power, 4, 85);
    this.lastPower = power;
    this.lastPeak = pk.ok ? pk : null;
    if (!pk.ok) return;
    const lam = N / pk.mode;
    if (pk.prominence < 8) {
      this.readout.innerHTML = 'spectral peak still weak, pattern maturing';
      return;
    }
    if (this.pred.ok) {
      const off = pctOff(lam, this.pred.lambda);
      this.readout.innerHTML = 'wavelength measured <b>' + lam.toFixed(1) + '</b> cells'
        + ' &#183; linear theory ' + this.pred.lambda.toFixed(1)
        + ' &#183; off by ' + off.toFixed(1) + '%';
      logLine('TURING', 'malachite', this.preset.name + ' wavelength = '
        + receiptHTML(lam.toFixed(1) + ' cells', this.pred.lambda.toFixed(1) + ' cells', off));
    } else {
      this.readout.innerHTML = 'wavelength measured <b>' + lam.toFixed(1)
        + '</b> cells &#183; no linear prediction at these parameters';
      logLine('TURING', 'malachite', this.preset.name + ' wavelength measured <b>'
        + lam.toFixed(1) + ' cells</b>. ' + this.pred.reason);
    }
  },

  drawSpectrum() {
    const p = this.plot;
    const mMax = 64;
    let top = 1e-30;
    if (this.lastPower) {
      for (let m = 4; m <= mMax; m++) top = Math.max(top, this.lastPower[m]);
    }
    p.begin(0, mMax, 0, 1.08);
    if (this.pred.ok) {
      p.vline(N / this.pred.lambda, PAL.malachite, [5, 4]);
    }
    if (this.lastPower) {
      const pts = [];
      for (let m = 1; m <= mMax; m++) pts.push([m, this.lastPower[m] / top]);
      p.line(pts, PAL.ink, { width: 1.5 });
    }
    if (this.lastPeak) {
      p.vline(this.lastPeak.mode, PAL.ink);
      p.note('measured', Math.min(this.lastPeak.mode + 1.2, mMax - 12), 0.98, PAL.ink);
    }
    if (this.pred.ok) {
      p.note('predicted', Math.min(N / this.pred.lambda + 1.2, mMax - 8), 0.88, PAL.malachite);
    }
  },
};
