// Editing sampled sound (no DOM). A sound is a list of channels (Float32Array, one length); every function leaves its
// input as it is and returns new channels, so an undo step is only a reference. Places are sample frames.

const GAIN = (db) => 10 ** (db / 20);
const map = (channels, fn) => channels.map((x) => { const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = fn(x[i], i); return y; });
/** fn applied to the frames from..to only; the rest is copied. */
const part = (channels, from, to, fn) => channels.map((x) => { const y = x.slice(); for (let i = from; i < to; i++) y[i] = fn(x[i], i - from); return y; });

export const peak = (channels, from = 0, to = channels[0].length) => { let m = 0; for (const x of channels) for (let i = from; i < to; i++) { const a = Math.abs(x[i]); if (a > m) m = a; } return m; };
export const toDb = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);

export const crop = (channels, from, to) => channels.map((x) => x.slice(from, to));
export const cut = (channels, from, to) => channels.map((x) => { const y = new Float32Array(x.length - (to - from)); y.set(x.subarray(0, from)); y.set(x.subarray(to), from); return y; });
export const gain = (channels, db, from = 0, to = channels[0].length) => { const g = GAIN(db); return part(channels, from, to, (v) => v * g); };
/** The loudest sample of the range brought to `db`; all channels by the same amount. Silence stays as it is. */
export const normalize = (channels, db = 0, from = 0, to = channels[0].length) => { const p = peak(channels, from, to); return p ? gain(channels, db - toDb(p), from, to) : channels; };
export const reverse = (channels, from = 0, to = channels[0].length) => part(channels, from, to, () => 0).map((y, c) => { for (let i = from; i < to; i++) y[i] = channels[c][to - 1 - (i - from)]; return y; });
/** A fade over `frames`, from silence at the start ('in') or to silence at the end ('out'). curve: 'linear' or 'smooth' (a quarter sine). */
export function fade(channels, frames, way = 'in', curve = 'linear') {
  const n = channels[0].length; const f = Math.min(frames, n);
  const at = (k) => { const t = f > 1 ? k / (f - 1) : 0; return curve === 'smooth' ? Math.sin((t * Math.PI) / 2) : t; };
  return way === 'in' ? part(channels, 0, f, (v, k) => v * at(k)) : part(channels, n - f, n, (v, k) => v * at(f - 1 - k));
}
/** One channel: 'mix' (the mean), 'left' or 'right'. */
export function mono(channels, how = 'mix') {
  if (channels.length === 1) return channels;
  if (how === 'left' || how === 'right') return [channels[how === 'left' ? 0 : 1].slice()];
  const y = new Float32Array(channels[0].length);
  for (const x of channels) for (let i = 0; i < y.length; i++) y[i] += x[i] / channels.length;
  return [y];
}
/** The range that is louder than `db` anywhere: [from, to]. The whole sound when nothing is. */
export function soundRange(channels, db = -60) {
  const t = GAIN(db); const n = channels[0].length; const loud = (i) => channels.some((x) => Math.abs(x[i]) > t);
  let a = 0; while (a < n && !loud(a)) a++;
  if (a === n) return [0, n];
  let b = n; while (b > a && !loud(b - 1)) b--;
  return [a, b];
}

/**
 * The zero crossing nearest to `frame` (dir 0), or the next one before (-1) or after it (1), within `reach` frames: the frame
 * of the pair that lies closer to zero. The channels are added up. Without one: `frame` itself.
 */
export function zeroCrossing(channels, frame, dir = 0, reach = 4410) {
  const n = channels[0].length; const at = (i) => { let s = 0; for (const x of channels) s += x[i]; return s; };
  const hit = (i) => { if (i < 1 || i >= n) return -1; const a = at(i - 1); const b = at(i); if ((a < 0) === (b < 0) && a !== 0 && b !== 0) return -1; return Math.abs(a) < Math.abs(b) ? i - 1 : i; };
  if (frame <= 0 && dir <= 0) return 0;
  if (frame >= n && dir >= 0) return n;
  for (let d = 0; d <= reach; d++) {
    if (dir >= 0) { const z = hit(frame + d); if (z >= 0 && (dir === 0 || z > frame)) return z; }
    if (dir <= 0) { const z = hit(frame - d); if (z >= 0 && (dir === 0 || z < frame)) return z; }
  }
  return dir < 0 && frame <= reach ? 0 : dir > 0 && n - frame <= reach ? n : frame;
}

// ------------------------------------------------------------ slices: borders [0, ..., n]
export const equalParts = (n, parts) => Array.from({ length: parts + 1 }, (_, i) => Math.round((i * n) / parts));
/**
 * Borders at the hits: places where the level rises quickly. sensitivity 1 (only the strongest) - 100 (every small one); gap:
 * the shortest slice in seconds; at most `max` slices (the strongest hits win).
 */
export function hits(channels, rate, { sensitivity = 50, gap = 0.06, max = 128 } = {}) {
  const n = channels[0].length; const hop = Math.max(16, Math.round(rate / 500)); const m = Math.floor(n / hop);
  if (m < 4) return [0, n];
  // the level of the sound and of its high part (the difference of neighbours), in dB, every 2 ms
  const env = new Float32Array(m); let top = -120;
  for (let k = 0; k < m; k++) {
    let e = 0; for (const x of channels) for (let i = k * hop; i < (k + 1) * hop; i++) { const d = i ? x[i] - x[i - 1] : x[i]; e += x[i] * x[i] + 4 * d * d; }
    env[k] = 10 * Math.log10(e / (hop * channels.length) + 1e-9); if (env[k] > top) top = env[k];
  }
  const need = 24 - 0.21 * Math.max(1, Math.min(100, sensitivity)); // dB of rise: 24 ... 3
  const rise = new Float32Array(m); const back = 8;
  for (let k = 1; k < m; k++) { let s = 0; let c = 0; for (let j = Math.max(0, k - back); j < k; j++) { s += env[j]; c++; } rise[k] = env[k] - s / c; }
  const found = [];
  for (let k = 1; k < m; k++) {
    if (rise[k] < need || env[k] < top - 48) continue;
    if (rise[k] < rise[k - 1] || (k + 1 < m && rise[k] <= rise[k + 1])) continue;
    let j = k; while (j > 1 && k - j < back && rise[j - 1] > need * 0.4 && env[j - 1] < env[j]) j--; // back to where the rise begins
    found.push({ at: j * hop, s: rise[k] });
  }
  const min = Math.max(1, Math.round(gap * rate)); const kept = [];
  for (const f of found.sort((a, b) => b.s - a.s)) if (kept.length < max - 1 && f.at >= min && n - f.at >= min / 2 && kept.every((x) => Math.abs(x - f.at) >= min)) kept.push(f.at);
  return [0, ...kept.sort((a, b) => a - b).map((x) => zeroCrossing(channels, x, 0, hop)), n];
}

// ------------------------------------------------------------ tempo
/** The tempo at which `frames` last `beats`. */
export const tempoOf = (frames, rate, beats) => (beats * 60 * rate) / frames;
export const framesOf = (beats, bpm, rate) => Math.round((beats * 60 * rate) / bpm);

// ------------------------------------------------------------ sample rate
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function bessel(x) { let s = 1; let t = 1; for (let k = 1; k < 40; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-12 * s) break; } return s; }
/** A band-limited converter (windowed sinc): { length, run(x, out, a, b) } for the output frames a..b of one channel. */
function converter(n, from, to) {
  const g = gcd(from, to); const M = from / g; const L = to / g;
  const down = Math.min(1, to / from); const half = Math.ceil(32 / down); const taps = 2 * half;
  const phases = Math.min(L, 2048); const fc = 0.5 * down * 0.955; const beta = 9; const i0 = bessel(beta);
  const table = new Float32Array(phases * taps);
  for (let p = 0; p < phases; p++) {
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const t = k - half + 1 - p / phases; const r = t / half;
      const v = Math.abs(r) >= 1 ? 0 : (t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t)) * (bessel(beta * Math.sqrt(1 - r * r)) / i0);
      table[p * taps + k] = v; sum += v;
    }
    for (let k = 0; k < taps; k++) table[p * taps + k] /= sum;
  }
  const length = Math.max(1, Math.round((n * to) / from));
  return { length, run(x, out, a, b) {
    for (let i = a; i < b; i++) {
      const pos = i * M; let k0 = Math.floor(pos / L); let p = Math.round(((pos % L) * phases) / L);
      if (p === phases) { p = 0; k0++; }
      const first = k0 - half + 1; const row = p * taps; let s = 0;
      const lo = Math.max(0, -first); const hi = Math.min(taps, x.length - first);
      for (let k = lo; k < hi; k++) s += table[row + k] * x[first + k];
      out[i] = s;
    }
  } };
}
/** Another sample rate (async: the page stays usable; say(0..1) may return false to stop, then null). */
export async function resample(channels, from, to, say = () => true) {
  if (from === to) return channels;
  const c = converter(channels[0].length, from, to); const out = channels.map(() => new Float32Array(c.length)); const step = 100000;
  for (const [k, x] of channels.entries()) {
    for (let a = 0; a < c.length; a += step) {
      c.run(x, out[k], a, Math.min(c.length, a + step));
      if (say((k + Math.min(1, (a + step) / c.length)) / channels.length) === false) return null;
      await new Promise((r) => { setTimeout(r, 0); });
    }
  }
  return out;
}

// ------------------------------------------------------------ drawing
/** Lowest and highest value of each of `width` columns over the frames from..to: { min, max }. */
export function columns(x, from, to, width) {
  const min = new Float32Array(width); const max = new Float32Array(width); const per = (to - from) / width; const skip = Math.max(1, Math.floor(per / 400));
  for (let c = 0; c < width; c++) {
    const a = Math.floor(from + c * per); const b = Math.max(a + 1, Math.floor(from + (c + 1) * per)); let lo = Infinity; let hi = -Infinity;
    for (let i = a; i < b && i < x.length; i += skip) { const v = x[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    min[c] = lo === Infinity ? 0 : lo; max[c] = hi === -Infinity ? 0 : hi;
  }
  return { min, max };
}
