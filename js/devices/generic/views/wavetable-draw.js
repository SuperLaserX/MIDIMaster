// The wavetable displays, drawn on a canvas (generic/views/wavetable-page.js uses them):
//
//   Fairlight  a table as a surface, as on the Fairlight CMI's waveform page (page D), ported from fairwave's Wave View
//              (D:\midi\myTiliqua ... top/fairwave, cpu/src/wave.rs and fw/src/screen.rs): frames stacked and skewed
//              into a rhombus, the first at the front and the table going back up to the right, up to 64 traces of 128
//              segments read (not averaged) evenly through it, see-through (no hidden lines), the front ones brighter,
//              scaled so the table's peak stands the same height whatever its level, green phosphor on black with the
//              read line in white.
//   Waterfall  WaveEdit's Waterfall View (Synthesis Technology's E352 / E370 editor, from its manual): every frame as a
//              line in 3D, Scale (height) and Angle (turn) set by sliders, the frame at the position drawn thicker.
//   Grid       WaveEdit's Grid XY View: the frames as cells, eight a row.
//   Wave       WaveEdit's waveform display: the samples as dots and the band-limited line through them.
//   Harmonics  WaveEdit's harmonic display: one bar per harmonic (bar 0 is the offset).
// Written from the descriptions and pictures; no code or artwork of either is used.

import { harmonics } from '../../../core/wavetable/fft.js';

// ------------------------------------------------------------------ colours
/** fairwave's palette (fw/src/theme.rs): a hue at a 0-15 intensity, through its brightness ramp. */
const PHOSPHOR = [46, 232, 158], WHITE = [226, 255, 240], AMBER = [255, 176, 40];
const ramp = (i) => (800 * i * i) / 225 + (200 * i) / 15; // thousandths
const hi8 = (hue, i) => `rgb(${hue.map((c) => Math.min(255, Math.round((c * ramp(i)) / 1000))).join(',')})`;
export const FAIRLIGHT = { bg: '#000', text: hi8(PHOSPHOR, 12), dim: hi8(PHOSPHOR, 8), rim: hi8(PHOSPHOR, 5), line: hi8(WHITE, 15), warn: hi8(AMBER, 15), trace: (i) => hi8(PHOSPHOR, i) };
/** WaveEdit's light look: grey panels, blue lines. */
export const WAVEEDIT = { bg: '#e4e4e4', panel: '#d6d6d6', cell: '#d0d0d0', cellSel: '#f4f4f4', grid: '#c4c4c4', text: '#9a9a9a', wave: '#4a4a4a', line: '#3f8fd2', strong: '#1f6fb5', dot: '#2a2a2a', bar: '#3f8fd2', barSel: '#e3a51b', ghost: 'rgba(63,143,210,0.35)' };

/** The canvas sized to its box in device pixels; returns {ctx, w, h} in CSS pixels. */
export function fitCanvas(canvas, cssW = canvas.clientWidth || canvas.width, cssH = canvas.clientHeight || canvas.height) {
  const dpr = globalThis.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(cssW * dpr)), H = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: cssW, h: cssH };
}

const peak = (frames) => { let p = 0; for (const f of frames) for (let i = 0; i < f.length; i++) p = Math.max(p, Math.abs(f[i])); return p; };

// ------------------------------------------------------------------ Fairlight (fairwave's Wave View)
// fairwave's geometry (cpu/src/wave.rs), in its screen pixels: a cycle's 128 segments run along TIME, the table along
// DEPTH; a sample at the table's peak stands HEIGHT off the floor.
const POINTS = 128, STEP_X = 2, TIME_X = STEP_X * POINTS, TIME_Y = 64, DEPTH_X = 300, DEPTH_Y = -212, HEIGHT = 56;
const ORIGIN_X = -(TIME_X + DEPTH_X) / 2, ORIGIN_Y = -(TIME_Y + DEPTH_Y) / 2;
/** fairwave's choices of how many traces to draw. */
export const TRACE_CHOICES = [8, 16, 32, 64];

/** Which frame trace i of `traces` shows (evenly from the first to the last). */
export const traceFrame = (i, traces, frames) => (traces <= 1 ? 0 : Math.floor((i * (frames - 1)) / (traces - 1)));
/** A trace's brightness, the front ones brighter (fairwave: 12 at the front down to 6 at the back). */
export const traceShade = (i, traces) => (traces <= 1 ? 12 : 12 - Math.floor((i * 6) / (traces - 1)));
const floorAt = (depth, k) => [ORIGIN_X + depth * DEPTH_X + k * STEP_X, ORIGIN_Y + depth * DEPTH_Y + (k * TIME_Y) / POINTS];

/**
 * The Fairlight view. opts: {traces (8-64), position (0..1: the read line), title, info: [text...], playing}.
 * Returns {hit(x, y) -> position 0..1}: where a point on the canvas is in the table (for dragging the read line).
 */
export function drawFairlight(canvas, table, opts = {}) {
  const { ctx, w, h } = fitCanvas(canvas);
  const C = FAIRLIGHT;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);
  const frames = table.frames, n = frames.length, L = table.frameLength;
  const traces = Math.max(1, Math.min(opts.traces || 32, n, 64));
  // fit the surface (and its height) between the text lines
  const top = 34, bottom = 40;
  const spanX = TIME_X + DEPTH_X, spanY = -DEPTH_Y + TIME_Y + HEIGHT * 2;
  const s = Math.min((w - 24) / spanX, (h - top - bottom) / spanY);
  const cx = w / 2, cy = top + (h - top - bottom) / 2; // the surface spans -spanY/2..spanY/2 about its centre
  const P = (x, y) => [cx + x * s, cy + y * s];
  const pk = peak(frames) || 1;
  const lift = (v) => (Math.max(-pk, Math.min(pk, v)) * HEIGHT) / pk;
  const index = (k) => Math.floor((k * L) / POINTS) % L;
  const depthOf = (f) => (n <= 1 ? 0.5 : f / (n - 1));
  ctx.lineWidth = Math.max(1, s * 0.9);
  ctx.lineJoin = 'round';
  // from the back, so nearer traces cross over further ones (no hidden-line removal: see-through, as the CMI)
  for (let i = traces - 1; i >= 0; i--) {
    const f = traceFrame(i, traces, n), d = depthOf(f), fr = frames[f];
    ctx.strokeStyle = C.trace(traceShade(i, traces));
    ctx.beginPath();
    for (let k = 0; k <= POINTS; k++) {
      const [x, y] = floorAt(d, k);
      const [X, Y] = P(x, y - lift(fr[index(k)]));
      if (k) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.stroke();
  }
  // the read line: what is played at the position, frames blended
  if (opts.position != null && n) {
    const pos = Math.max(0, Math.min(1, opts.position)) * (n - 1);
    const a = Math.floor(pos), b = Math.min(n - 1, a + 1), u = pos - a;
    ctx.strokeStyle = C.line;
    ctx.lineWidth = Math.max(1.5, s * 1.4);
    ctx.beginPath();
    for (let k = 0; k <= POINTS; k++) {
      const v = frames[a][index(k)] + (frames[b][index(k)] - frames[a][index(k)]) * u;
      const [x, y] = floorAt(n <= 1 ? 0.5 : pos / (n - 1), k);
      const [X, Y] = P(x, y - lift(v));
      if (k) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.stroke();
  }
  // the CMI's screen texts: the page above, the settings below
  ctx.font = `${Math.max(11, Math.round(13 * Math.min(1.2, w / 700)))}px ui-monospace, Consolas, monospace`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = C.text;
  ctx.fillText((opts.title || 'WAVE VIEW').toUpperCase(), 12, 10);
  ctx.fillStyle = C.dim;
  ctx.textAlign = 'right';
  ctx.fillText(`${n} FRAMES X ${L}`, w - 12, 10);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  const info = opts.info || [`POS ${Math.round((opts.position ?? 0) * 100)}%`, `TRACES ${traces}`];
  ctx.fillStyle = C.text;
  ctx.fillText(info.join('    ').toUpperCase(), 12, h - 10);
  return {
    // the depth under a point: its place along the table's floor diagonal, as fairwave's line would stand there
    hit(x, y) {
      const fx = (x - cx) / s, fy = (y - cy) / s;
      // solve floor(d, k) = (fx, fy) for d (and k)
      const det = DEPTH_X * (TIME_Y / POINTS) - DEPTH_Y * STEP_X;
      const d = ((fx - ORIGIN_X) * (TIME_Y / POINTS) - (fy - ORIGIN_Y) * STEP_X) / det;
      return Math.max(0, Math.min(1, d));
    },
  };
}

// ------------------------------------------------------------------ WaveEdit's waterfall
/**
 * The waterfall. opts: {scale (0..1: the height), angle (0..1: the turn), position (0..1), selected: Set | null}.
 * Returns {hit(x, y) -> position 0..1} (the nearest frame's place).
 */
export function drawWaterfall(canvas, table, opts = {}) {
  const { ctx, w, h } = fitCanvas(canvas);
  const C = WAVEEDIT;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);
  const frames = table.frames, n = frames.length, L = table.frameLength;
  const scale = 0.02 + (opts.scale ?? 0.35) * 0.5, theta = ((opts.angle ?? 0.6) - 0.5) * Math.PI * 0.6, tilt = 0.8;
  const pts = Math.min(L, 256);
  const pk = peak(frames) || 1;
  const project = (x, y, z) => {
    // x along the cycle, z back through the table, y up; turned about y, seen from above at `tilt`
    const X = x * Math.cos(theta) - z * Math.sin(theta), Z = x * Math.sin(theta) + z * Math.cos(theta);
    return [X, -y * Math.cos(tilt) + Z * Math.sin(tilt)];
  };
  // fit
  const corners = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].flatMap((z) => [-scale, scale].map((y) => project(x, y, z))));
  const minX = Math.min(...corners.map((c) => c[0])), maxX = Math.max(...corners.map((c) => c[0]));
  const minY = Math.min(...corners.map((c) => c[1])), maxY = Math.max(...corners.map((c) => c[1]));
  const k = Math.min((w - 30) / (maxX - minX), (h - 30) / (maxY - minY));
  const ox = w / 2 - ((minX + maxX) / 2) * k, oy = h / 2 - ((minY + maxY) / 2) * k;
  const zOf = (f) => (n <= 1 ? 0 : 0.5 - f / (n - 1)); // the first frame at the front
  const lineOf = (fr, z) => {
    const out = [];
    for (let i = 0; i <= pts; i++) {
      const v = fr[Math.floor((i * L) / pts) % L] / pk;
      const [X, Y] = project(i / pts - 0.5, v * scale, z);
      out.push([ox + X * k, oy + Y * k]);
    }
    return out;
  };
  const posFrame = opts.position == null ? -1 : Math.round(Math.max(0, Math.min(1, opts.position)) * (n - 1));
  const order = [...Array(n).keys()].sort((a, b) => zOf(a) - zOf(b)); // far to near
  ctx.lineJoin = 'round';
  for (const f of order) {
    const line = lineOf(frames[f], zOf(f));
    const strong = f === posFrame;
    ctx.strokeStyle = strong ? C.strong : opts.selected?.has(f) ? C.strong : C.line;
    ctx.globalAlpha = strong ? 1 : opts.selected?.has(f) ? 0.9 : 0.75;
    ctx.lineWidth = strong ? 2.5 : 1;
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // where each frame's line starts, for picking
  const starts = [...Array(n).keys()].map((f) => { const [X, Y] = project(-0.5, 0, zOf(f)); return [ox + X * k, oy + Y * k]; });
  const ends = [...Array(n).keys()].map((f) => { const [X, Y] = project(0.5, 0, zOf(f)); return [ox + X * k, oy + Y * k]; });
  return {
    hit(x, y) {
      // the frame whose floor line passes nearest the point
      let best = 0, bd = Infinity;
      for (let f = 0; f < n; f++) {
        const [ax, ay] = starts[f], [bx, by] = ends[f];
        const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
        if (d < bd) { bd = d; best = f; }
      }
      return n <= 1 ? 0 : best / (n - 1);
    },
  };
}

// ------------------------------------------------------------------ WaveEdit's grid
/** The grid of frames, `cols` a row. opts: {selected: Set, current, position}. Returns {hit(x, y) -> frame | -1, height}. */
export function drawGrid(canvas, table, opts = {}) {
  const frames = table.frames, n = frames.length, L = table.frameLength;
  const cols = opts.cols || 8;
  const cssW = canvas.clientWidth || canvas.width;
  const cw = cssW / cols, ch = Math.round(cw * 0.62), rows = Math.ceil(n / cols);
  const { ctx, w, h } = fitCanvas(canvas, cssW, Math.max(ch, rows * ch));
  const C = WAVEEDIT;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);
  const pk = peak(frames) || 1;
  const pts = Math.min(L, 128);
  ctx.font = '10px ui-monospace, Consolas, monospace';
  ctx.textBaseline = 'top';
  for (let f = 0; f < n; f++) {
    const x = (f % cols) * cw, y = Math.floor(f / cols) * ch;
    ctx.fillStyle = f === opts.current ? C.cellSel : opts.selected?.has(f) ? '#e6eef6' : C.cell;
    ctx.fillRect(x + 1, y + 1, cw - 2, ch - 2);
    ctx.fillStyle = C.text;
    ctx.fillText(String(f + 1), x + 4, y + 3);
    ctx.strokeStyle = f === opts.current ? C.strong : C.wave;
    ctx.lineWidth = f === opts.current ? 1.5 : 1;
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const v = frames[f][Math.floor((i * L) / pts) % L] / pk;
      const X = x + 4 + (i / pts) * (cw - 8), Y = y + ch / 2 - v * (ch / 2 - 6);
      if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.stroke();
  }
  return { hit: (x, y) => { const f = Math.floor(y / ch) * cols + Math.floor(x / cw); return f >= 0 && f < n && x >= 0 && x < w ? f : -1; }, height: h };
}

// ------------------------------------------------------------------ WaveEdit's waveform and harmonics
/**
 * One frame: the samples as dots (when few enough to see) and the line through them; `ghost` another frame drawn faint
 * behind (the frame before an effect). opts.fairlight: the green-on-black look. Returns {at(x, y) -> {i, v}}.
 */
export function drawWave(canvas, frame, opts = {}) {
  const { ctx, w, h } = fitCanvas(canvas);
  const C = opts.fairlight ? { bg: '#000', grid: FAIRLIGHT.rim, text: FAIRLIGHT.dim, line: FAIRLIGHT.text, dot: FAIRLIGHT.line, ghost: FAIRLIGHT.rim } : WAVEEDIT;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);
  const L = frame.length, pad = 6;
  const X = (i) => pad + (i / L) * (w - 2 * pad), Y = (v) => h / 2 - v * (h / 2 - pad);
  // the grid: eighths of the cycle, with their sample numbers (as WaveEdit's numbers along the top)
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.font = '10px ui-monospace, Consolas, monospace';
  ctx.textBaseline = 'top';
  for (let k = 0; k <= 16; k++) {
    const x = X((k * L) / 16);
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    if (k < 16) { ctx.fillStyle = C.text; ctx.fillText(String((k * L) / 16), x + 2, 2); }
  }
  ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
  const line = (f, colour, width) => {
    ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.beginPath();
    const step = Math.max(1, Math.floor(L / (w * 2)));
    for (let i = 0; i <= L; i += step) { const x = X(i), y = Y(f[i % L]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
  };
  if (opts.ghost) line(opts.ghost, C.ghost, 1);
  line(frame, C.line, 1.5);
  if (L <= w / 4) { ctx.fillStyle = C.dot; for (let i = 0; i < L; i++) { ctx.beginPath(); ctx.arc(X(i), Y(frame[i]), 2, 0, 2 * Math.PI); ctx.fill(); } }
  return { at: (x, y) => ({ i: Math.max(0, Math.min(L - 1, Math.round(((x - pad) / (w - 2 * pad)) * L))), v: Math.max(-1, Math.min(1, (h / 2 - y) / (h / 2 - pad))) }) };
}

/** Bars for harmonics 0..count-1 (0: the offset), scaled to the largest; ghost: another frame's, faint. Returns {at(x, y) -> {k, m}}. */
export function drawHarmonics(canvas, frame, opts = {}) {
  const { ctx, w, h } = fitCanvas(canvas);
  const count = Math.min(opts.count || 128, Math.floor(frame.length / 2));
  const C = opts.fairlight ? { bg: '#000', grid: FAIRLIGHT.rim, text: FAIRLIGHT.dim, bar: FAIRLIGHT.text, ghost: FAIRLIGHT.rim } : WAVEEDIT;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);
  const { mag } = harmonics(frame, count);
  const top = opts.top || Math.max(1e-6, ...mag);
  const bw = w / count;
  ctx.font = '10px ui-monospace, Consolas, monospace';
  ctx.textBaseline = 'top';
  for (let k = 0; k < count; k += Math.max(4, 2 ** Math.ceil(Math.log2(count / 16)))) { ctx.fillStyle = C.text; ctx.fillText(String(k), k * bw + 1, 2); ctx.fillStyle = C.grid; ctx.fillRect(k * bw, 0, 1, h); }
  const bars = (m, colour) => { ctx.fillStyle = colour; for (let k = 0; k < count; k++) { const bh = Math.min(1, m[k] / top) * (h - 16); if (bh > 0.3) ctx.fillRect(k * bw + 0.5, h - bh, Math.max(1, bw - 1), bh); } };
  if (opts.ghost) bars(harmonics(opts.ghost, count).mag, C.ghost);
  bars(mag, C.bar);
  return { at: (x, y) => ({ k: Math.max(0, Math.min(count - 1, Math.floor(x / bw))), m: Math.max(0, Math.min(1, (h - y) / (h - 16))) * top }), top, count };
}

/** A small picture of one frame (the frame strip and dialogs). */
export function drawThumb(canvas, frame, opts = {}) {
  const { ctx, w, h } = fitCanvas(canvas);
  const C = opts.fairlight ? { bg: '#000', line: FAIRLIGHT.text, sel: '#103a2a' } : { bg: WAVEEDIT.cell, line: WAVEEDIT.wave, sel: '#f4f4f4' };
  ctx.fillStyle = opts.selected ? C.sel : C.bg;
  ctx.fillRect(0, 0, w, h);
  const L = frame.length, pts = Math.min(L, 64), pk = opts.peak || 1;
  ctx.strokeStyle = opts.current ? (opts.fairlight ? FAIRLIGHT.line : WAVEEDIT.strong) : C.line;
  ctx.lineWidth = opts.current ? 1.5 : 1;
  ctx.beginPath();
  for (let i = 0; i <= pts; i++) { const x = 2 + (i / pts) * (w - 4), y = h / 2 - (frame[Math.floor((i * L) / pts) % L] / pk) * (h / 2 - 3); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
  ctx.stroke();
}
