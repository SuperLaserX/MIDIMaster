// GEM Equinox: a sound as the unit keeps it (class 4 in the unit's own banks, class 5 in the user banks), traced in the unit's own sound editor
// (loader 010D669A, clamps 010D1800, element routines 010DC502-010DFAB2) and checked against those routines running in
// tools/gem/mios_board.mjs (tests/gem-equinox-emu.test.js). Offsets and facts: docs/devices/gem-equinox.md.
//
// Object: u24 size, class, bank, program, name 10, signature, 0, then the content.
// Content: u16 size and the body; when the word after the size is FFFFh there are up to three bodies ("dynamic layers"), each found by the
// long at +8 / +0Ch of the first one. Body: 16h bytes of head, element 1, element 2 (at the word +4).
// Element: 214h bytes of settings, the wave's zone table (4 bytes a zone: u16, offset in the body), eight envelopes, then the wave's playback
// data, which the zones point into.
const u16 = (b, o) => (b[o] << 8) | b[o + 1];
const s16 = (b, o) => (u16(b, o) << 16) >> 16;
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const p16 = (b, o, v) => { b[o] = (v >> 8) & 255; b[o + 1] = v & 255; };
const p32 = (b, o, v) => { p16(b, o, v >>> 16); p16(b, o + 2, v & 0xffff); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

export const CLASS_SOUND = 5;
export const SIGN = { rom: 0xc2, kit: 0xc4, samples: 0xc5, user: 0xc6 };
export const NAME = 10;
export const HEAD = 0x16;
export const SETTINGS = 0x214;

/** The sound structures of the ALGORITHM page, with the byte the sound holds. Stereo is Dual1 with a flag in element 2. */
export const ALGORITHMS = [
  { name: 'Single', code: 2 }, { name: 'Dual1', code: 5 }, { name: 'Dual2', code: 0 }, { name: 'Dual3', code: 4 }, { name: 'Dual4', code: 3 },
  { name: 'Stereo', code: 5, stereo: true },
];
export const FILTERS = ['Off', 'Low Pass', 'High Pass', 'Band Pass', 'Par. boost', 'Param. cut'];
const FILTER_CODE = [0x28, 0x10, 0x08, 0x00, 0x20, 0x18];
export const LFO_WAVES = ['Sine', 'Triangle', 'Saw', 'Square', 'Random', 'Sample/Hold'];
export const LFO_SYNC = ['off', 'on', 'midi'];
export const VECTORS = ['Forward', 'Inverse', 'Altern. 1', 'Altern. 2'];
export const DYN_MODES = ['disable', 'switch', 'Floating'];

const word = (off, min, max, signed = min < 0) => ({ min, max, get: (b, e) => (signed ? s16(b, e + off) : u16(b, e + off)), set: (b, e, v) => p16(b, e + off, v) });
/** Kept as value x 128 (the unit cuts towards zero when it reads it back) or value x 256. */
const x128 = (off, max = 7) => ({ min: -max, max, get: (b, e) => Math.trunc(s16(b, e + off) / 128), set: (b, e, v) => p16(b, e + off, v * 128) });
const x256 = (off, max = 7) => ({ min: -max, max, get: (b, e) => s16(b, e + off) >> 8, set: (b, e, v) => p16(b, e + off, v * 256) });
const byte = (off, min, max) => ({ min, max, get: (b, e) => (min < 0 ? (b[e + off] << 24) >> 24 : b[e + off]), set: (b, e, v) => { b[e + off] = v & 255; } });
const bits = (off, shift, mask, list) => ({ min: 0, max: list ? list.length - 1 : mask, list, get: (b, e) => (b[e + off] >> shift) & mask, set: (b, e, v) => { b[e + off] = (b[e + off] & ~(mask << shift)) | ((v & mask) << shift); } });
/** 0 = none, 1-88 = a key (21-108), kept as key number + 14h. */
const key = (get, set) => ({ min: 0, max: 88, key: true, get, set });

/** Every setting of an element, by the name of the unit's page and field. `dual`: only where element 2 is mixed by a balance (Dual3, Dual4). */
export const FIELDS = {
  'wave.vector': { label: 'Vector', ...bits(0, 3, 3, VECTORS) },
  'wave.scale': { label: 'Scale', ...key((b, e) => (u16(b, e + 0x32) ? u16(b, e + 0x32) - 0x14 : 0), (b, e, v) => p16(b, e + 0x32, v ? v + 0x14 : 0)) },
  'wave.scaleMode': { label: 'Scale mode', min: 0, max: 2, get: (b, e) => ({ 0: 0, 1: 1, 3: 2 })[b[e] & 7] ?? 0, set: (b, e, v) => { b[e] = (b[e] & 0xf8) | [0, 1, 3][v]; } },
  'wave.transpose': { label: 'Transpose', min: -64, max: 64, get: (b, e) => Math.trunc(s16(b, e + 0x2c) / 64), set: (b, e, v) => p16(b, e + 0x2c, v * 64) },
  'wave.fine': { label: 'Fine pitch', ...word(0x2e, -64, 64) },
  'wave.pitchAT': { label: 'Pitch aftertouch', ...x256(0x44) },
  'wave.start': { label: 'Wave start', min: 0, max: 0xffff, get: (b, e) => u32(b, e + 0x16), set: (b, e, v) => p32(b, e + 0x16, v) },
  'wave.dynMode': { label: 'Dyn mode', list: DYN_MODES, min: 0, max: 2, get: (b, e) => (u16(b, e + 0x1a) + 1) & 0xff, set: (b, e, v) => p16(b, e + 0x1a, v - 1) },
  'wave.dynSens': { label: 'Dyn sens', min: -7, max: 127, get: (b, e) => (((u16(b, e + 0x1a) + 1) & 0xff) === 2 ? Math.trunc(s16(b, e + 0x1c) / 128) : s16(b, e + 0x1c)), set: (b, e, v) => p16(b, e + 0x1c, ((u16(b, e + 0x1a) + 1) & 0xff) === 2 ? clamp(v, -7, 7) * 128 : clamp(v, 0, 127)) },
  'wave.dyn2': { label: 'Dyn threshold', ...word(0x1e, 0, 100) },
  'wave.phaseLock': { label: 'Phase lock', ...bits(0x24, 0, 1, ['Off', 'On']) },
  'wave.off': { label: 'Turn wave off', ...bits(0x24, 1, 1, ['Off', 'On']) },
  'amp.volume': { label: 'Volume', ...word(0x30, 0, 127) },
  'amp.velocity': { label: 'Veloc.vol', ...x128(0x54) },
  'amp.aftertouch': { label: 'A/T vol', ...x128(0x56) },
  'amp.end': { label: 'Envel.end', ...key((b, e) => b[e + 1] - 0x14, (b, e, v) => { b[e + 1] = v + 0x14; }) },
  'amp.velAttack': { label: 'Vel. to atk', ...x128(0x28) },
  'amp.velRelease': { label: 'Vel. to rls', ...x128(0x2a) },
  'amp.slope': { label: 'Slope sens', ...byte(0x5c, -7, 7) },
  'amp.sustain': { label: 'Sustain', ...byte(0x5d, 0, 127) },
  'pitch.depth': { label: 'Env. depth', ...x256(0x42) },
  'pitch.velRate': { label: 'Vel. to rate', ...x128(0x4a) },
  'pitch.velEnv': { label: 'Vel. envelope', ...x128(0x4c) },
  'pitch.atEnv': { label: 'A/T envelope', ...x128(0x4e) },
  'filter.type': { label: 'Type', list: FILTERS, min: 0, max: 5, get: (b, e) => { if (!b[e + 0x25]) return 0; const i = FILTER_CODE.indexOf(b[e + 0x23] & 0x38); return i < 0 ? 0 : i; }, set: (b, e, v) => { b[e + 0x23] = (b[e + 0x23] & ~0x38) | FILTER_CODE[v]; b[e + 0x25] = v ? 1 : 0; } },
  'filter.cutoff': { label: 'Cut off', ...word(0x7a, 0, 191) },
  'filter.resonance': { label: 'Resonance', ...word(0x7c, 0, 127) },
  'filter.velCutoff': { label: 'Vel. cutoff', ...x256(0x80) },
  'filter.velReson': { label: 'Vel. reson.', ...x256(0x88) },
  'filter.atCutoff': { label: 'A/T cutoff', ...x256(0x7e) },
  'filter.atReson': { label: 'A/T reson', ...x256(0x8a) },
  'filter.depth': { label: 'Env. depth', ...x256(0x86, 10) },
  'filter.velEnv': { label: 'Vel envelope', ...x128(0x8c) },
  'filter.atEnv': { label: 'A/T envelope', ...x128(0x8e) },
  'pan.depth': { label: 'Env. depth', ...word(0x62, 0, 7) },
  'pan.velocity': { label: 'Velocity', ...x256(0x66) },
  'pan.aftertouch': { label: 'Aftertouch', ...x256(0x64) },
  'pan.velEnv': { label: 'Vel. envelope', ...x128(0x68) },
  'pan.atEnv': { label: 'A/T envelope', ...x128(0x6a) },
  'lfo.wave': { label: 'Wave', list: LFO_WAVES, min: 0, max: 5, get: (b, e) => s16(b, e + 0x34) >> 9, set: (b, e, v) => p16(b, e + 0x34, v << 9) },
  'lfo.rate': { label: 'Rate', ...word(0x36, 0, 200) },
  'lfo.delay': { label: 'Delay', min: 0, max: 64, get: (b, e) => Math.trunc(s16(b, e + 0x38) / 4), set: (b, e, v) => p16(b, e + 0x38, v * 4) },
  'lfo.sync': { label: 'Sync', list: LFO_SYNC, min: 0, max: 2, get: (b, e) => (u16(b, e + 0x3a) ? 2 : u16(b, e + 0x3c) ? 1 : 0), set: (b, e, v) => { p16(b, e + 0x3a, v === 2 ? 1 : 0); p16(b, e + 0x3c, v === 1 ? 1 : 0); } },
  'lfo.pitch': { label: 'Pitch', ...x256(0x46) },
  'lfo.pitchAT': { label: 'Pitch, aftertouch', ...x256(0x48) },
  'lfo.amp': { label: 'Amplitude', ...x256(0x58) },
  'lfo.ampAT': { label: 'Amplitude, aftertouch', ...x256(0x5a) },
  'lfo.filter': { label: 'Filter', ...x256(0x82) },
  'lfo.filterAT': { label: 'Filter, aftertouch', ...x256(0x84) },
  // Only element 2 of Dual3 and Dual4, in place of the loudness settings.
  'bal.balance': { label: 'Balance', ...word(0x30, -127, 127) },
  'bal.velocity': { label: 'Dyn.sens.', ...x128(0x54) },
  'bal.aftertouch': { label: 'Touch.sens', ...x128(0x56) },
  'bal.env': { label: 'Bal. env.', list: ['off', 'on'], ...word(0x6c, 0, 1) },
  'bal.envAmount': { label: 'Env. am. s.', ...word(0x6e, -7, 7) },
  'bal.envDyn': { label: 'Env. dyn. s.', ...x128(0x70) },
  'bal.keyOff': { label: 'Key off e. r. dyn', ...x128(0x2a) },
  'bal.lfo': { label: 'LFO', ...x256(0x74) },
  'bal.lfoAT': { label: 'LFO, aftertouch', ...x256(0x72) },
};

/** Envelopes in the order they are kept, with the word that holds their offset. Key on ones can loop. */
export const ENVELOPES = [
  { id: 'pitchOn', off: 0x3e, min: -50 }, { id: 'pitchOff', off: 0x40, min: -50, release: true },
  { id: 'filterOn', off: 0x76, min: -50 }, { id: 'filterOff', off: 0x78, min: -50, release: true },
  { id: 'panOn', off: 0x5e, min: -50 }, { id: 'panOff', off: 0x60, min: -50, release: true },
  { id: 'ampOn', off: 0x50, min: 0 }, { id: 'ampOff', off: 0x52, min: 0, release: true },
];
export const ENV_STEPS = 10;
/** Curves over the keyboard: where they are and what their points may hold. */
export const CURVES = {
  pitchEnv: { off: 0xe8, min: -63, max: 63 }, ampEnv: { off: 0x11a, min: -63, max: 63 }, volume: { off: 0x14c, min: -127, max: 0 },
  filterEnv: { off: 0x17e, min: -63, max: 63 }, cutoff: { off: 0x1b0, min: -63, max: 63 }, pan: { off: 0x1e2, min: -63, max: 63 },
};

// The loudness envelope's level (0-100) against the chip's: low levels are spread, and always in steps of two.
const ampToChip = (v) => (v * 2 < 9 ? v * 14 : v * 2 + 0x36);
const ampFromChip = (sum) => { const v = sum < 0x40 ? Math.trunc(sum / 7) : sum - 0x36; return (v < 0 ? v + 1 : v) >> 1; };
const linToChip = (v) => Math.trunc((v * 2 * 127) / 100);
/** Dual3 and Dual4: element 2's loudness envelope is the balance, kept on the straight scale. */
const straightAmp = (code, element) => element === 1 && (code === 3 || code === 4);

/** Factory envelopes are finer than the levels on the screen, so an envelope that was not edited goes back byte for byte. */
const shape = (steps, loop) => JSON.stringify([steps.map((x) => [x.time, x.level]), loop]);
function readEnvelope(b, o, def, straight) {
  const amp = def.min === 0 && !straight, steps = [], from = o; let level = amp && def.release ? 100 : 0;
  while (s16(b, o) >= 0 && o + 4 <= b.length) {
    const d = s16(b, o + 2) >> 7;
    level = amp ? ampFromChip(ampToChip(level) + d) : level + Math.trunc((d * 100) / 254);
    steps.push({ time: u16(b, o), level }); o += 4;
  }
  const end = u16(b, o); let loop = 0;
  if (end === 0xffff) { const v = u16(b, o + 2), w = v < 10 ? v - 7 : v - 10; loop = steps.length - (w >> 2) - 1; }
  const size = end === 0xffff ? steps.length * 4 + 4 : steps.length * 4 + 2;
  return { steps, loop, size, raw: b.slice(from, from + size), was: shape(steps, loop) };
}
function writeEnvelope(env, def, straight) {
  if (env.raw && env.was === shape(env.steps, env.loop)) return env.raw;
  const amp = def.min === 0 && !straight, out = []; let level = amp && def.release ? 100 : 0;
  const push = (v) => out.push((v >> 8) & 255, v & 255);
  for (const s of env.steps) {
    push(s.time); push((amp ? ampToChip(s.level) - ampToChip(level) : linToChip(s.level) - linToChip(level)) * 128); level = s.level;
  }
  if (def.release) push(amp ? 0xfffd : 0xfffe);
  else if (env.loop) { push(0xffff); push((env.steps.length - env.loop) * 4 + 6); } else push(amp ? (level === 0 ? 0xfffd : 0xfffe) : 0xfffe);
  return out;
}

/** A curve: 2, 4 or 7 points (key 1-44 in steps of two keys, value). */
function readCurve(b, o) {
  const s = (v) => (v << 24) >> 24, n = b[o], pts = [[1, s(b[o + 6])]];
  for (let i = 1; i <= n && i <= 5; i++) pts.push([b[o + i], s(b[o + 5 + b[o + i]])]);
  pts.push([44, s(b[o + 0x31])]);
  return pts;
}
function writeCurve(b, o, pts) {
  b[o] = pts.length - 2;
  for (let i = 1; i < pts.length - 1; i++) b[o + i] = pts[i][0];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], slope = (y1 - y0) / (x1 - x0);
    for (let k = x0; k < x1; k++) b[o + 5 + k] = (y0 + Math.trunc((k - x0) * slope)) & 255;
  }
  b[o + 0x31] = pts[pts.length - 1][1] & 255;
}

/** One element of one body, `b` the body and `e` where the element starts. */
function parseElement(b, e, end, code, index) {
  const zones = u16(b, e + 0x26), straight = straightAmp(code, index), envelopes = {};
  const first = u16(b, e + ENVELOPES[0].off);
  for (const d of ENVELOPES) envelopes[d.id] = readEnvelope(b, u16(b, e + d.off), d, straight && d.id.startsWith('amp'));
  const last = u16(b, e + ENVELOPES[7].off) + envelopes.ampOff.size;
  const zoneTable = []; for (let o = e + SETTINGS; o < first; o += 4) zoneTable.push([u16(b, o), u16(b, o + 2) - last]);
  if (zoneTable.length !== zones) throw new Error('Not an Equinox sound');
  return { settings: b.slice(e, e + SETTINGS), zones: zoneTable, envelopes, data: b.slice(last, end) };
}

/** The bytes of a sound object (from its size on) as layers of elements. Throws when it is not one. */
export function parseSound(obj) {
  const o = Array.from(obj), size = (o[0] << 16) | (o[1] << 8) | o[2];
  if (size > o.length || size < 0x40) throw new Error('Not an Equinox sound');
  const many = u16(o, 0x14) === 0xffff, base = many ? 0x16 : 0x12, starts = [base];
  if (many) for (const k of [8, 12]) { const v = u32(o, base + k); if (v) starts.push(base + v); }
  const layers = starts.map((s) => {
    const len = u16(o, s), b = o.slice(s, s + len), code = b[3], two = u16(b, 4);
    if (b.length !== len || len < HEAD + SETTINGS) throw new Error('Not an Equinox sound');
    const elements = [parseElement(b, HEAD, code === 2 ? len : two, code, 0)];
    if (code !== 2) elements.push(parseElement(b, two, len, code, 1));
    return { head: b.slice(0, HEAD), elements };
  });
  const last = starts[starts.length - 1];
  return { cls: o[3], bank: o[4], program: o[5], name: String.fromCharCode(...o.slice(6, 6 + NAME)).replace(/[\0 ]+$/, ''), sign: o[0x10], byte11: o[0x11], layers, end: o.slice(last + u16(o, last), size) };
}

/** Lays the sound out again: element 2, the zone table's offsets, the envelopes' offsets, the layers' and all sizes. */
export function buildSound(s) {
  const bodies = s.layers.map((l) => {
    const b = [...l.head];
    l.elements.forEach((el, i) => {
      const e = b.length, set = [...el.settings], straight = straightAmp(l.head[3], i), zones = [];
      if (i === 1) p16(b, 4, e);
      p16(set, 0x26, el.zones.length);
      let at = e + SETTINGS + el.zones.length * 4; const envs = [];
      for (const d of ENVELOPES) { p16(set, d.off, at); const x = writeEnvelope(el.envelopes[d.id], d, straight && d.id.startsWith('amp')); envs.push(...x); at += x.length; }
      el.zones.forEach(([v, rel], z) => { p16(zones, z * 4, v); p16(zones, z * 4 + 2, rel + at); });
      b.push(...set, ...zones, ...envs, ...el.data);
    });
    if (l.head[3] === 2) p16(b, 4, HEAD);
    p16(b, 0, b.length); return b;
  });
  const many = bodies.length > 1, content = [];
  if (many) { bodies.forEach((b, i) => { p32(b, 8, 0); p32(b, 12, 0); }); p32(bodies[0], 8, bodies[0].length); if (bodies[2]) p32(bodies[0], 12, bodies[0].length + bodies[1].length); }
  if (many) content.push(0, 0, 0xff, 0xff);
  for (const b of bodies) content.push(...b);
  if (many) p16(content, 0, content.length);
  const size = 0x12 + content.length + s.end.length;
  return [(size >> 16) & 255, (size >> 8) & 255, size & 255, s.cls, s.bank, s.program, ...[...s.name.padEnd(NAME).slice(0, NAME)].map((c) => c.charCodeAt(0) & 0x7f), s.sign, s.byte11, ...content, ...s.end];
}

/** The LFO is one for the whole layer (the unit writes it to both elements); only the amounts are per element. */
export const SHARED = ['lfo.wave', 'lfo.rate', 'lfo.delay', 'lfo.sync'];
/** In place, on any bytes: an envelope of the element at `e` of the body at `body`; a curve; and a curve written there. */
export function envelopeOf(b, body, e, id, balance = false) {
  const def = ENVELOPES.find((x) => x.id === id);
  return readEnvelope(b, body + u16(b, e + def.off), def, balance && id.startsWith('amp'));
}
export const curveAt = readCurve;
export function putCurve(b, e, id, pts, balance = false) { setCurve({ settings: b.subarray(e, e + SETTINGS) }, id, pts, balance); }
export const getField = (el, id) => FIELDS[id].get(el.settings, 0);
export function setField(el, id, v) { const f = FIELDS[id]; f.set(el.settings, 0, clamp(v, f.min, f.max)); }
export const waveName = (el) => String.fromCharCode(...el.settings.slice(2, 14)).replace(/\0.*$/s, '').trimEnd();
export const usesSample = (el) => !!(el.settings[0] & 0x20);
export const getCurve = (el, id) => readCurve(el.settings, CURVES[id].off);
/** `balance`: element 2 of Dual3 and Dual4, whose volume curve is the balance's (-63..63). */
export function setCurve(el, id, pts, balance = false) {
  const c = balance && id === 'volume' ? { ...CURVES.volume, min: -63, max: 63 } : CURVES[id]; if (![2, 4, 7].includes(pts.length)) throw new Error('A curve has 2, 4 or 7 points');
  writeCurve(el.settings, c.off, pts.map(([x, y], i) => [i === 0 ? 1 : i === pts.length - 1 ? 44 : x, clamp(y, c.min, c.max)]));
}
/** Gives an element the wave of another one: its name, key map, zones and playback data go together. */
export function copyWave(to, from) {
  for (const [a, n] of [[2, 12], [0x0e, 4], [0x90, 88]]) for (let i = 0; i < n; i++) to.settings[a + i] = from.settings[a + i];
  to.settings[0] = (to.settings[0] & 0x1f) | (from.settings[0] & 0xe0);
  to.zones = from.zones.map((z) => [...z]); to.data = from.data.slice();
}
export const algorithmOf = (l) => (l.head[3] === 5 && l.elements[1] && l.elements[1].settings[0x24] & 4 ? 5 : ALGORITHMS.findIndex((a) => a.code === l.head[3]));
/** Keys (21-108) and velocities (0-127) a layer plays: the ends of the keyboard are kept as 0 and 127. */
export const getRange = (l) => ({ keyLow: Math.max(l.head[0x10], 21), keyHigh: Math.min(l.head[0x11], 108), velLow: l.head[0x12], velHigh: l.head[0x13] });
export function setRange(l, r) {
  const v = { ...getRange(l), ...r };
  l.head[0x10] = v.keyLow <= 21 ? 0 : v.keyLow; l.head[0x11] = v.keyHigh >= 108 ? 127 : v.keyHigh; l.head[0x12] = v.velLow; l.head[0x13] = v.velHigh;
}
