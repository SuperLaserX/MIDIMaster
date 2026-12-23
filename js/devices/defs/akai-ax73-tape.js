// The Akai AX73 / VX90 cassette format, from its OS (save 4E4C, load 4F75): the only way its programs get out of it.
//
//   256 us steps. A 0 is one long wave (512 + 512 us), a 1 two short ones (4 x 256 us). A byte is a 0, eight bits with the
//   lowest first, and seven 1s. A recording: a few seconds of 1s, AA, the programs as they are in the memory (100, or the
//   ten of one bank; nothing says which bank), then 30 bytes of 55. There is no checksum.
//
// Checked both ways against the OS: what it saves is read here, and what is made here it loads and verifies "GOOD".

const STEP = 256e-6;
const LEADER = 0xaa, TRAILER = 0x55, TRAILERS = 30;
export const SIZES = [5200, 520];

/** The recording of `data` (5200 bytes, or 520 for one bank) as samples from -1 to 1. */
export function encodeTape(data, { rate = 44100, level = 0.8, leader = 5 } = {}) {
  const steps = [];
  const bit = (b) => (b ? steps.push(1, 0, 1, 0) : steps.push(1, 1, 0, 0));
  const byte = (v) => { bit(0); for (let k = 0; k < 8; k++) bit((v >> k) & 1); for (let k = 0; k < 7; k++) bit(1); };
  for (let k = 0; k < leader / (4 * STEP); k++) bit(1);
  byte(LEADER);
  for (const v of data) byte(v);
  for (let k = 0; k < TRAILERS; k++) byte(TRAILER);
  for (let k = 0; k < 1 / (4 * STEP); k++) bit(1);
  const out = new Float32Array(Math.ceil(steps.length * STEP * rate));
  let y = 0;
  const soft = 1 - Math.exp(-1 / (rate * 40e-6)); // a little rounding: a recorder rings on a hard square wave
  for (let i = 0; i < out.length; i++) { const s = steps[Math.floor(i / rate / STEP)] ?? 0; y += ((s ? level : -level) - y) * soft; out[i] = y; }
  return out;
}

/** Times in seconds at which the wave crosses its own middle, small noise left out. */
function crossings(x, rate) {
  const out = [];
  const slow = 1 - Math.exp(-1 / (rate * 4e-3)), fall = Math.exp(-1 / (rate * 0.02));
  let mid = 0, peak = 0, side = 0;
  for (let i = 0; i < x.length; i++) {
    mid += (x[i] - mid) * slow;
    const v = x[i] - mid;
    peak = Math.max(Math.abs(v), peak * fall);
    const gate = Math.max(0.15 * peak, 0.004);
    if (side <= 0 && v > gate) { out.push([i / rate, 1]); side = 1; } else if (side >= 0 && v < -gate) { out.push([i / rate, -1]); side = -1; }
  }
  return out.map(([t]) => t);
}

/** Half waves as short (1) and long (2) ones; the tape's own speed is taken from the short waves around them. */
function halves(times) {
  const out = [];
  let unit = STEP;
  for (let i = 1; i < times.length; i++) {
    const d = times[i] - times[i - 1];
    const r = d / unit;
    const n = r < 0.4 ? 0 : r < 1.5 ? 1 : r < 2.7 ? 2 : 3; // 0, 3: not a wave of a recording
    if (n === 1 || n === 2) unit += (d / n - unit) * 0.02;
    unit = Math.min(STEP * 1.25, Math.max(STEP * 0.8, unit));
    out.push(n);
  }
  return out;
}

function bytesOf(w) {
  const runs = [];
  let run = null, i = 0;
  const end = () => { if (run?.length) runs.push(run); run = null; };
  while (i < w.length) {
    if (w[i] !== 2) { if (w[i] !== 1) end(); i++; continue; }
    if (w[i + 1] !== 2) { i++; continue; }
    let p = i + 2, v = 0, ok = true;
    for (let k = 0; k < 8 && ok; k++) {
      if (w[p] === 2 && w[p + 1] === 2) p += 2;
      else if (w[p] === 1 && w[p + 1] === 1 && w[p + 2] === 1 && w[p + 3] === 1) { v |= 1 << k; p += 4; } else ok = false;
    }
    for (let k = 0; k < 6 && ok; k++) if (w[p + k] !== 1) ok = false; // at least part of the seven 1s
    if (!ok) { run?.push(null); i += 2; continue; }
    (run ??= []).push(v);
    i = p;
  }
  end();
  return runs;
}

/**
 * The recordings in the samples: [{data, bad}], bad the bytes that could not be read (left at 0). An empty list: none
 * found. sizes: the lengths a recording can have, longest first (the AX60 writes the same waves: akai-ax60.js).
 */
export function decodeTape(samples, rate, sizes = SIZES) {
  const tries = [samples, Float32Array.from(samples, (v) => -v)].map((x) => {
    const out = [];
    for (const run of bytesOf(halves(crossings(x, rate)))) {
      const at = run.indexOf(LEADER);
      if (at < 0 || at > 3) continue;
      const body = run.slice(at + 1);
      const size = sizes.find((n) => body.length >= n) ?? sizes.at(-1);
      if (body.length < size) continue; // it ends too early
      const part = body.slice(0, size);
      out.push({ data: Uint8Array.from(part, (v) => v ?? 0), bad: part.filter((v) => v === null).length });
    }
    return out;
  });
  const score = (t) => t.reduce((s, r) => s + r.data.length - 20 * r.bad, 0);
  return score(tries[1]) > score(tries[0]) ? tries[1] : tries[0];
}
