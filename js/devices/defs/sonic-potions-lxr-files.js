// The files on the LXR's card: pattern sets (.pat), performances (.prf), everything (.all), settings (glo.cfg). No DOM.
// A pattern set is 8 patterns of 7 tracks; a track is 16 main steps of 8 substeps. In the editor it is a .pat file's bytes.
// Layout and evidence: docs/devices/sonic-potions-lxr.md.
import { NAME, COUNT, SIZE as KIT_SIZE, DEFAULT_NOTE, fromFile, nameOf, putName, initKit, TARGETS } from './sonic-potions-lxr-data.js';

export { nameOf, putName };
export const PATTERNS = 8, TRACKS = 7, STEPS = 128, MAIN = 16, SUB = STEPS / MAIN, STEP = 7;
const ROOM = PATTERNS * TRACKS;
const MAINS = NAME + ROOM * STEPS * STEP, INFO = MAINS + ROOM * 2;
export const SHUFFLE = INFO + PATTERNS * 2, LENGTHS = SHUFFLE + 1, SET_SIZE = LENGTHS + ROOM;
export const stepAt = (p, t, s) => NAME + ((t * PATTERNS + p) * STEPS + s) * STEP;
export const mainAt = (p, t) => MAINS + (p * TRACKS + t) * 2;
export const nextAt = (p) => INFO + p * 2, repeatAt = (p) => INFO + p * 2 + 1, lengthAt = (p, t) => LENGTHS + p * TRACKS + t;
export const NONE = 255; // no automation in a step
const [VOL, PROB, PITCH, NR1, VAL1, NR2, VAL2] = [0, 1, 2, 3, 4, 5, 6], ON = 0x80;
export const PLAIN = { pitch: DEFAULT_NOTE, prob: 127, nr1: NONE, val1: 0, nr2: NONE, val2: 0 };

/** An empty pattern set, as the unit makes one: no main step on, the first substep of each ready. */
export function initSet(name = 'Init') {
  const d = new Uint8Array(SET_SIZE);
  for (let p = 0; p < PATTERNS; p++) {
    for (let t = 0; t < TRACKS; t++) for (let s = 0; s < STEPS; s++) d.set([100 | (s % SUB ? 0 : ON), 127, DEFAULT_NOTE, NONE, 0, NONE, 0], stepAt(p, t, s));
    d[nextAt(p)] = p;
  }
  return putName(d, name);
}
const mainBits = (d, p, t) => d[mainAt(p, t)] | (d[mainAt(p, t) + 1] << 8);

/** The steps that play: [{ track, step, vel, prob, pitch, nr1, val1, nr2, val2 }]. */
export function hits(d, p) {
  const out = [];
  for (let t = 0; t < TRACKS; t++) {
    const bits = mainBits(d, p, t);
    for (let s = 0; s < STEPS; s++) {
      const a = stepAt(p, t, s);
      if (!((bits >> Math.floor(s / SUB)) & 1) || !(d[a] & ON)) continue;
      out.push({ track: t, step: s, vel: d[a + VOL] & 127, prob: d[a + PROB], pitch: d[a + PITCH], nr1: d[a + NR1], val1: d[a + VAL1], nr2: d[a + NR2], val2: d[a + VAL2] });
    }
  }
  return out;
}
/** Pattern p with these hits. A main step without hits is switched off and keeps its substeps, as on the unit. */
export function withHits(d, p, list) {
  const o = Uint8Array.from(d), at = new Map(list.map((h) => [h.track * STEPS + h.step, h]));
  for (let t = 0; t < TRACKS; t++) {
    let bits = 0;
    for (let m = 0; m < MAIN; m++) {
      const mine = Array.from({ length: SUB }, (_x, i) => at.get(t * STEPS + m * SUB + i));
      if (!mine.some(Boolean)) continue;
      bits |= 1 << m;
      mine.forEach((h, i) => {
        const a = stepAt(p, t, m * SUB + i);
        if (!h) { o[a] &= 127; return; }
        const x = { ...PLAIN, ...h };
        o.set([ON | x.vel, x.prob, x.pitch, x.nr1, x.val1, x.nr2, x.val2], a);
      });
    }
    o[mainAt(p, t)] = bits & 255; o[mainAt(p, t) + 1] = bits >> 8;
  }
  return o;
}
/** Pattern `from` of set a in the place `to` of set d: steps, lengths, repeat; one that repeated itself goes on doing so. */
export function putPattern(d, to, a, from) {
  const o = Uint8Array.from(d);
  for (let t = 0; t < TRACKS; t++) {
    o.set(a.subarray(stepAt(from, t, 0), stepAt(from, t, 0) + STEPS * STEP), stepAt(to, t, 0));
    o.set(a.subarray(mainAt(from, t), mainAt(from, t) + 2), mainAt(to, t));
    o[lengthAt(to, t)] = a[lengthAt(from, t)];
  }
  o[repeatAt(to)] = a[repeatAt(from)]; o[nextAt(to)] = a[nextAt(from)] === from ? to : a[nextAt(from)];
  return o;
}
export const samePattern = (a, b, p) => { const x = putPattern(b, p, a, p); return x.every((v, i) => v === b[i]); };

/** The number a step has for a kit setting (P), and back. A step cannot hold P 127, which no kit uses. */
export const numberOf = (P) => (P < 128 ? P + 1 : P);
export const settingOf = (nr) => (nr === NONE || !nr ? null : nr < 128 ? nr - 1 : nr);
/** The settings a step can move, as places in the kit's list of targets. */
export const STEP_TARGETS = TARGETS.map((P, place) => [place, P]).filter(([place]) => place);

// ---- settings: glo.cfg
export const GLOBAL = ['bpm', 'ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'fetch', 'follow', 'quant', 'ssv', 'mode', 'ch7', 'route', 'tx', 'rx', 'cin', 'co1', 'co2', 'gate', 'reset', 'global'];
export const GLOBAL_SIZE = GLOBAL.length, globalAt = (key) => GLOBAL.indexOf(key);
export function initGlobals() { const d = new Uint8Array(GLOBAL_SIZE); for (const [k, v] of Object.entries({ bpm: 120, ch1: 1, ch2: 1, ch3: 1, ch4: 1, ch5: 1, ch6: 1, ch7: 1, global: 1, tx: 15, rx: 15, cin: 1, co1: 1, co2: 1 })) d[globalAt(k)] = v; return d; }

// ---- whole files
const VERSION = 2, HEAD = 64, KIT_ROOM = 512, pad = (list, size) => { const o = new Uint8Array(size).fill(255); o.set(list); return o; };
const join = (...parts) => { const o = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of parts) { o.set(x, i); i += x.length; } return o; };
const text = (b) => b.subarray(0, NAME).every((c) => c === 0 || (c >= 32 && c < 127));
const set = (name, body) => { if (body.length < SET_SIZE - NAME - ROOM) return null; const d = new Uint8Array(SET_SIZE); d.set(name); d.set(body.subarray(0, SET_SIZE - NAME), NAME); return d; }; // (files before 0.33 end before the lengths)
export const extension = (name) => (/^(.*[\\/])?glo\.cfg$/i.test(name) ? 'cfg' : /\.(snd|pat|prf|all)$/i.exec(name)?.[1].toLowerCase() ?? null);

/** What a file of the card holds: { name, kit, set, globals, bpm, reset }, or null when it is none of them. */
export function readFile(file, bytes) {
  const kind = extension(file), b = Uint8Array.from(bytes ?? []);
  if (kind === 'cfg') { if (!b.length || b.length > HEAD) return null; const d = initGlobals(); d.set(b.subarray(0, GLOBAL_SIZE)); return { globals: d }; }
  if (!kind || b.length <= NAME || !text(b)) return null;
  const name = b.subarray(0, NAME), out = { name: nameOf(b) };
  if (kind === 'snd') return b.length <= KIT_SIZE ? { ...out, kit: fromFile(b) } : null;
  if (kind === 'pat') { const d = set(name, b.subarray(NAME)); return d && b.length <= SET_SIZE ? { ...out, set: d } : null; }
  const version = b[NAME];
  if (version > VERSION) return null;
  let i = NAME + 1;
  if (kind === 'all') { out.globals = b.slice(i, i + GLOBAL_SIZE); i += HEAD; } else { out.bpm = b[i]; if (version > 1) { out.reset = b[i + 1]; i += HEAD; } else i++; }
  if (b.length < i + KIT_ROOM) return null;
  out.kit = fromFile(join(name, b.subarray(i, i + COUNT)));
  out.set = set(name, b.subarray(i + KIT_ROOM));
  return out.set ? out : null;
}
/** A performance (kit, patterns, tempo) or everything (the settings too) as the unit writes it. */
export function writeWhole(kind, { name, kit, set: patterns, globals }) {
  const n = putName(initKit(), name).subarray(0, NAME);
  const head = kind === 'all' ? globals : [globals[globalAt('bpm')], globals[globalAt('reset')]];
  return join(n, [VERSION], pad(head, HEAD), pad(kit.subarray(NAME), KIT_ROOM), patterns.subarray(NAME));
}
export const cardName = (n, ext) => `p${String(n).padStart(3, '0')}.${ext}`;
export const numberIn = (file) => { const m = /(?:^|[\\/])p(\d{3})\./i.exec(file); return m && Number(m[1]) < 128 ? Number(m[1]) : null; };
