// The Kawai K5's sounds byte by byte, as its program keeps them (field tables at 9671h of the K5 1.3 EPROM; see
// docs/devices/kawai-k5.md). A single holds 490 bytes: values of source 1 (S1) and source 2 (S2) alternate, S1 first.
// A multi holds 174: 15 sections of 11, the name, the volume.
//
// p.code: the number a parameter has in the unit's parameter message (function 10); p.src: 0 S1, 1 S2.
// p.page: what the DHG 1 page last showed: kept with the sound, not heard, stored with it.

import { programList } from '../generic/program-list.js';

export const SINGLE = 490, MULTI = 174, HARMONICS = 63, SECTIONS = 15;
const NAMES = { single: 0x000, multi: 0x0a5 };
export const OFF = { mode: 0x13, level: 0x3e, route: 0xbc, dhgOn: 0x10c, harm: 0x11a, dhgEnv: 0x11c };

const list = (texts, first = 0) => texts.map((t, i) => [i + first, t]);
const onOff = { options: [[0, '--'], [1, 'ON']], control: 'switch' };
const upTo = (max) => ({ min: 0, max });
const signed = (top) => ({ min: -top, max: top, signed: true, format: (v) => (v > 0 ? `+${v}` : String(v)) });
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as the K5 writes it: 0 is C -2, 127 G 8. */
export const keyName = (n) => `${KEYS[n % 12]} ${Math.floor(n / 12) - 2}`;
const NOTES = Array.from({ length: 128 }, (_, n) => [n, keyName(n)]);

// ------------------------------------------------------------------ the single
const nibbleAt = (h) => ({ at: OFF.route + ((h - 1) >> 1) * 2, shift: ((h - 1) & 1) * 4 });
/** A harmonic's envelope (bits 0-1, 0 = ENV 1) and MOD (bit 3). */
export const routeOf = (d, s, h) => { const { at, shift } = nibbleAt(h); return d[at + s] >> shift & 0x0b; };
export const setRoute = (d, s, h, v) => { const { at, shift } = nibbleAt(h); d[at + s] = (d[at + s] & ~(0x0b << shift)) | (v & 0x0b) << shift; };
export const levelOf = (d, s, h) => d[OFF.level + (h - 1) * 2 + s];
export const isFull = (d) => (d[OFF.mode] & 4) !== 0;
const ROUTES = [0, 8].flatMap((mod) => [0, 1, 2, 3].map((e) => [e | mod, `${e + 1}${mod ? 'Y' : 'N'}`]));
/** The MAX SEG of an envelope whose first level is at `offset`: 0 none, else the segment; its level counts as 31. */
const maxSegment = (offset, none = '--', count = 6) => ({
  options: [[0, none], ...list(Array.from({ length: count }, (_, i) => String(i + 1)), 1)],
  get: (d) => { for (let i = 0; i < count; i++) if (d[offset + i * 2] & 0x40) return i + 1; return 0; },
  set: (d, v) => { for (let i = 0; i < count; i++) d[offset + i * 2] = (d[offset + i * 2] & ~0x40) | (v === i + 1 ? 0x40 : 0); },
  relayout: true, help: 'This segment\'s level is always 31 (shown as *)',
});
const segLevel = (offset) => ({ ...upTo(31), bits: 5, control: 'fader', dynamic: (d) => (d[offset] & 0x40 ? { readOnly: true, format: () => '*', help: 'The MAX SEG: its level is always 31' } : {}) });

const ASSIGN = ['DFGLFO', 'DHG', 'CUTOFF', 'SLOPE', '--'];
const SHAPES = ['TRIANGLE', 'INV-TRI', 'SQUARE', 'INV-SQR', 'SAWTOOTH', 'INV-SAW'];
const BANDS = ['C-1', 'C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9'];
const NOT_HEARD = 'Not heard: what the K5\'s DHG 1 page last had. Kept with Store';

/** Cards with a picture of their own source: the source is in their name, so each finds its picture (groupInfo). */
const ENV_CARD = /^D[FDH][GFA] ENV/;
function sourceParams(s) {
  const S = `S${s + 1}`;
  const P = (code, key, group, label, offset, extra) => ({ key: `s${s + 1}${key}`, code, src: s, section: `s${s + 1}`, group: ENV_CARD.test(group) ? `S${s + 1} ${group}` : group, label, offset: offset + s, ...extra });
  const H = (code, key, group, label, offset, extra) => ({ ...P(code, key, group, label, offset, extra), section: `h${s + 1}` });
  const segs = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const rate = { ...upTo(31), control: 'fader' };
  const out = [
    P([0xd7, 0xda][s], 'delay', 'Basic', 'DELAY', 0x0a, { ...upTo(31), alone: true, help: 'Time before the source starts' }),
    P([0xd5, 0xd8][s], 'pedal', 'Basic', 'PEDAL', 0x10, { shift: 4, bits: 4, options: list(ASSIGN), alone: true, help: 'What the pedal moves' }),
    P([0xd6, 0xd9][s], 'pdep', 'Basic', 'P DEP', 0x0c, { ...signed(31), alone: true }),
    P([0xe6, 0xe7][s], 'wheel', 'Basic', 'WHEEL', 0x10, { bits: 4, options: list(ASSIGN), alone: true, help: 'What the modulation wheel moves' }),
    P([0xe8, 0xe9][s], 'wdep', 'Basic', 'W DEP', 0x0e, { ...signed(31), alone: true }),
    P(0x00, 'coarse', 'DFG', 'COARSE', 0x14, { ...signed(48), help: 'Semitones' }),
    P(0x01, 'fine', 'DFG', 'FINE', 0x16, signed(31)),
    P(0x02, 'key', 'DFG', 'KEY', 0x18, { shift: 7, bits: 1, options: list(['TRK', 'FIX']), help: 'FIX: every key plays FIXNO.' }),
    P(0x03, 'fixno', 'DFG', 'FIXNO.', 0x18, { bits: 7, options: NOTES }),
    P(0x04, 'penv', 'DFG', 'ENV', 0x1a, { ...upTo(24), help: 'Depth of the DFG envelope' }),
    P(0x05, 'pprs', 'DFG', 'PRS', 0x1c, { ...signed(31), help: 'Pressure to the pitch' }),
    P(0x08, 'penvvel', 'DFG', 'ENV-VEL', 0x20, { ...signed(31), help: 'Velocity to the envelope\'s depth' }),
    P(0x0a, 'plfo', 'DFG', 'LFO', 0x22, { ...upTo(31), help: 'Vibrato' }),
    P(0x0c, 'plfoprs', 'DFG', 'LFO-PRS', 0x24, { ...signed(31), help: 'Pressure to the vibrato' }),
    P(0x06, 'bend', 'DFG', 'BND', 0x1e, { ...upTo(24), help: 'Pitch bend range' }),
    P(0x1a, 'loop', 'DFG ENV', 'LOOP<3-4>', 0x26, { shift: 7, bits: 1, ...onOff, help: 'Segments 3 and 4 repeat while the key is held' }),
    ...segs(6, (i) => P(0x0e + i, `pr${i + 1}`, 'DFG ENV', `RATE ${i + 1}`, 0x26 + i * 2, { ...rate, bits: 7 })),
    ...segs(6, (i) => P(0x14 + i, `pl${i + 1}`, 'DFG ENV levels', `LEVEL ${i + 1}`, 0x32 + i * 2, { ...signed(31), control: 'fader' })),
    P(0x69, 'ddf', 'DDF', 'DDF', 0x190, { shift: 7, bits: 1, ...onOff, help: 'The filter and its envelope' }),
    P(0x6a, 'fmod', 'DDF', 'MOD', 0x190, { shift: 6, bits: 1, ...onOff, help: 'All modulation of the filter' }),
    P(0x6b, 'cutoff', 'DDF', 'CUTOFF', 0x17c, upTo(99)),
    P(0x6f, 'cutmod', 'DDF', 'CUTOFF-MOD', 0x17e, { ...upTo(31), help: 'How far the depths move the cutoff' }),
    P(0x6c, 'slope', 'DDF', 'SLOPE', 0x180, { ...upTo(31), help: 'Small values: more resonant' }),
    P(0x70, 'slopemod', 'DDF', 'SLOPE-MOD', 0x182, { ...upTo(31), help: 'How far the depths move the slope' }),
    P(0x6d, 'flat', 'DDF', 'FLAT.LV', 0x184, { ...upTo(31), help: 'Level below the cutoff' }),
    P(0x74, 'fenv', 'DDF', 'ENV', 0x18c, signed(31)),
    P(0x76, 'fenvvel', 'DDF', 'ENV-VEL', 0x18e, { ...signed(31), help: 'Velocity to the envelope\'s depth' }),
    P(0x71, 'fvel', 'DDF', 'VEL', 0x186, signed(31)),
    P(0x72, 'fprs', 'DDF', 'PRS', 0x188, signed(31)),
    P(0x73, 'fks', 'DDF', 'KS', 0x18a, { ...signed(31), help: 'Depth of the KS CURVE' }),
    P(0x75, 'flfo', 'DDF', 'LFO', 0x190, { ...upTo(31), bits: 6 }),
    P(0x83, 'fmax', 'DDF ENV', 'MAX SEG', 0x19e, maxSegment(0x19e + s)),
    ...segs(6, (i) => P(0x77 + i, `fr${i + 1}`, 'DDF ENV', `RATE ${i + 1}`, 0x192 + i * 2, rate)),
    ...segs(6, (i) => P(0x7d + i, `fl${i + 1}`, 'DDF ENV levels', `LEVEL ${i + 1}`, 0x19e + i * 2, segLevel(0x19e + i * 2 + s))),
    P(0x84, 'dda', 'DDA', 'DDA', 0x1b0, { shift: 7, bits: 1, ...onOff, help: 'The amplifier and its envelope' }),
    P(0x85, 'avel', 'DDA', 'AT.VEL', 0x1aa, { ...signed(31), help: 'Velocity to the level' }),
    P(0x86, 'aprs', 'DDA', 'PRS', 0x1ac, signed(31)),
    P(0x87, 'aks', 'DDA', 'KS', 0x1ae, { ...signed(31), help: 'Depth of the KS CURVE' }),
    P(0x88, 'alfo', 'DDA', 'LFO', 0x1b0, { ...upTo(31), bits: 7, help: 'Tremolo' }),
    P(0x89, 'rvel', 'DDA', 'RATE AT.VEL', 0x1b2, { ...signed(15), help: 'Velocity to the rates with RTMOD on' }),
    P(0x8a, 'rrel', 'DDA', 'RATE RL.VEL', 0x1b4, { ...signed(15), help: 'Release velocity to the rates with RTMOD on' }),
    P(0x8b, 'rks', 'DDA', 'RATE KS', 0x1b6, { ...signed(15), help: 'KS CURVE to the rates with RTMOD on' }),
    P(0xa1, 'amax', 'DDA ENV', 'MAX SEG', 0x1c6, maxSegment(0x1c6 + s)),
    ...segs(7, (i) => P(0x93 + i, `ar${i + 1}`, 'DDA ENV', `RATE ${i + 1}`, 0x1b8 + i * 2, { ...rate, bits: 6 })),
    ...segs(6, (i) => P(0x9a + i, `al${i + 1}`, 'DDA ENV levels', `LEVEL ${i + 1}`, 0x1c6 + i * 2, segLevel(0x1c6 + i * 2 + s))),
    ...segs(7, (i) => P(0x8c + i, `am${i + 1}`, 'DDA ENV RTMOD', `RTMOD ${i + 1}`, 0x1b8 + i * 2, { shift: 6, bits: 1, ...onOff })),
    P(0xb2, 'ksl', 'KS CURVE', 'LEFT', 0x1da, { ...signed(31), help: 'Level at the lowest key; the break point is 0' }),
    P(0xb3, 'ksb', 'KS CURVE', 'B.POINT', 0x1dc, { bits: 7, options: NOTES }),
    P(0xb4, 'ksr', 'KS CURVE', 'RIGHT', 0x1d8, { ...signed(31), help: 'Level at the highest key; the break point is 0' }),
    // the harmonics' own tab
    H(0x1b, 'hmod', 'DHG 1', 'MOD', OFF.dhgOn, { shift: 7, bits: 1, ...onOff, help: 'All modulation of the harmonics. The ones marked Y follow it' }),
    ...segs(HARMONICS, (i) => H(0x29, `h${i + 1}`, `${S} harmonics`, String(i + 1), OFF.level + i * 2, { ...upTo(99), harmonic: i + 1, control: 'fader', dynamic: (d) => (s && isFull(d) ? { label: String(i + 65) } : {}) })),
    ...segs(HARMONICS, (i) => H(0x2a, `e${i + 1}`, `${S} ENV and MOD`, String(i + 1), OFF.route + (i >> 1) * 2, {
      harmonic: i + 1, options: ROUTES, get: (d) => routeOf(d, s, i + 1), set: (d, v) => setRoute(d, s, i + 1, v), dynamic: (d) => (s && isFull(d) ? { label: String(i + 65) } : {}), help: 'The DHG envelope it belongs to, and MOD: Y or N',
    })),
    H(0x2c, 'hvel', 'DHG 2', 'VEL', 0xfc, signed(31)), H(0x2d, 'hprs', 'DHG 2', 'PRS', 0xfe, signed(31)), H(0x2e, 'hks', 'DHG 2', 'KS', 0x100, { ...signed(31), help: 'Depth of the KS CURVE' }), H(0x2f, 'hlfo', 'DHG 2', 'LFO', 0x102, upTo(31)),
  ];
  for (let e = 0; e < 4; e++) {
    const at = OFF.dhgEnv + e * 24, group = `DHG ENV ${e + 1}`;
    out.push(
      H(0x30 + e, `act${e + 1}`, group, 'ACT', 0x104 + e * 2, { shift: 7, bits: 1, ...onOff, help: 'Off: its harmonics are silent' }),
      H(0xbc + e, `eff${e + 1}`, group, 'EFF', 0x104 + e * 2, { ...upTo(31), bits: 7, help: 'A modulation of its own: 0 off, 1 slow to 31 fast' }),
      H(0x34 + e, `max${e + 1}`, group, 'MAX SEG', at, maxSegment(at + s, '-')),
      ...segs(6, (i) => H(0x39 + e * 12 + i, `hr${e + 1}${i + 1}`, group, `RATE ${i + 1}`, at + 12 + i * 2, { ...rate, env: e })),
      ...segs(6, (i) => H(0x3f + e * 12 + i, `hl${e + 1}${i + 1}`, `${group} levels`, `LEVEL ${i + 1}`, at + i * 2, { ...segLevel(at + i * 2 + s), env: e })),
    );
  }
  const page = { page: true, generator: false };
  const number = { ...page, min: 1, max: 63, help: NOT_HEARD, dynamic: (d) => (s && isFull(d) ? { format: (v) => String(v + 64) } : {}) };
  const who = (code, key, label, offset, shift) => H([code, code + 1], `g${key}`, 'K5 page memory', label, offset, { ...page, bits: 4, shift, options: ROUTES, help: NOT_HEARD, get: (d) => d[offset + s] >> shift & 0x0b, set: (d, v) => { d[offset + s] = (d[offset + s] & ~(0x0b << shift)) | (v & 0x0b) << shift; } });
  out.push(
    H(0x38, 'shadow', 'K5 page memory', 'SHADOW', OFF.dhgEnv, { shift: 7, bits: 1, ...onOff, generator: false, help: 'On the K5, a rate or level is copied to the envelopes after it. Here each is set alone' }),
    H(0x28, 'harm', 'K5 page memory', 'HARM', OFF.harm, number),
    H(0x1c, 'select', 'K5 page memory', 'SELECT', OFF.dhgOn, { ...page, bits: 2, options: list(['LIVE', 'DIE', 'ALL']), help: NOT_HEARD }),
    H(0x1d, 'from', 'K5 page memory', 'RANGE from', 0x10e, number),
    H(0x1e, 'to', 'K5 page memory', 'RANGE to', 0x110, number),
    H(0x27, 'angle', 'K5 page memory', 'ANGLE', 0x118, { ...page, bits: 2, options: list(['-', '0', '+']), help: NOT_HEARD }),
    who(0xba, 'all', 'ALL', 0x116, 4), who(0x1f, 'odd', 'ODD', 0x112, 4), who(0x21, 'evn', 'EVN', 0x112, 0), who(0x23, 'oct', 'OCT', 0x114, 4), who(0x25, 'fifth', '5TH', 0x114, 0),
  );
  return out;
}

export function singleParams() {
  const P = (code, key, group, label, offset, extra) => ({ key, code, src: 0, common: true, section: 'common', group, label, offset, ...extra });
  return [
    P(0xd0, 'mode', 'Basic', 'MODE', OFF.mode, { shift: 2, bits: 1, options: list(['TWIN', 'FULL']), relayout: true, help: 'TWIN: two sources of 63 harmonics. FULL: S2 carries harmonics 65 to 127' }),
    P(0xd2, 'vol', 'Basic', 'VOL', 0x08, upTo(63)),
    P(0xd3, 'bal', 'Basic', 'BAL', 0x09, { ...signed(31), help: 'Level of S1 against S2' }),
    P(0xea, 'por', 'Basic', 'POR', 0x12, { shift: 7, bits: 1, ...onOff, help: 'Portamento' }),
    P(0xeb, 'spd', 'Basic', 'SPD', 0x12, { ...upTo(63), bits: 7, help: 'Speed of the portamento' }),
    P(0xec, 'source', 'K5 page memory', 'Source shown', OFF.mode, { bits: 2, options: list(['S1', 'S2', 'BOTH']), page: true, generator: false, help: 'Not heard: the source the K5\'s own pages show. Kept with Store' }),
    P(0xae, 'shape', 'LFO', 'SHAPE', 0x1d4, { options: SHAPES.map((t, i) => [i + 1, `${i + 1} ${t}`]) }),
    P(0xaf, 'speed', 'LFO', 'SPEED', 0x1d5, upTo(99)),
    P(0xb0, 'ldelay', 'LFO', 'DELAY', 0x1d6, { ...upTo(31), help: 'Time before the LFO starts' }),
    P(0xb1, 'trend', 'LFO', 'TREND', 0x1d7, { ...upTo(31), bits: 6, help: 'Time it takes to reach its depth' }),
    P(0xa2, 'dft', 'DFT', 'DFT', 0x1de, { shift: 7, bits: 1, ...onOff, help: 'The formant filter: 11 fixed bands' }),
    ...BANDS.map((b, i) => P(0xa3 + i, `dft${i}`, 'DFT', b, 0x1de + i, { ...upTo(63), ...(i ? {} : { bits: 7 }), control: 'fader' })),
    ...sourceParams(0), ...sourceParams(1),
  ];
}

// ------------------------------------------------------------------ names
/** The characters the K5's name fields take. */
export const NAME_CHARS = ' !"#&()*+-./0123456789:=?ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const nameOf = (object) => (d) => { let s = ''; for (let i = 0; i < 8; i++) { const c = d[NAMES[object] + i]; s += c >= 32 && c < 127 ? String.fromCharCode(c) : ' '; } return s.trimEnd(); };
export const setName = (object) => (d, text) => {
  const s = String(text ?? '').toUpperCase().padEnd(8).slice(0, 8);
  for (let i = 0; i < 8; i++) d[NAMES[object] + i] = NAME_CHARS.includes(s[i]) ? s.charCodeAt(i) : 32;
  return d;
};

// ------------------------------------------------------------------ the multi
export const slotName = (i) => `${'ABCD'[Math.floor(i / 12)]}-${(i % 12) + 1}`;
const at = (n) => n * 11;
/** The notes the sections keep for themselves: the K5's panel lets them add up to 16 at most. */
export const fixedNotes = (d) => Array.from({ length: SECTIONS }, (_, n) => d[at(n) + 3]).reduce((a, v) => a + (v > 16 ? 0 : v), 0);
/**
 * A multi keeps its sections in the order of their POLY: fixed numbers, VR, 0, each by section number (byte 10, high
 * half). The editor has them by number (sections); arrange puts them back as the K5 keeps them.
 */
export function sections(d) {
  const out = Uint8Array.from(d), at10 = Array.from({ length: SECTIONS }, (_, i) => d[at(i) + 10] >> 4);
  if (new Set(at10).size === SECTIONS && !at10.includes(15)) at10.forEach((n, i) => out.set(d.subarray(at(i), at(i) + 11), at(n)));
  for (let n = 0; n < SECTIONS; n++) out[at(n) + 10] = (out[at(n) + 10] & 15) | n << 4;
  return out;
}
export function arrange(d) {
  const by = sections(d), out = Uint8Array.from(by);
  const kind = (n) => { const v = by[at(n) + 3]; return v === 0xff ? 1 : v === 0 ? 2 : 0; };
  Array.from({ length: SECTIONS }, (_, n) => n).sort((a, b) => kind(a) - kind(b) || a - b).forEach((n, i) => {
    const x = by.slice(at(n), at(n) + 11);
    if (x[1] > x[2]) [x[1], x[2]] = [x[2], x[1]]; // a zone that ends below its start stops the K5's program
    out.set(x, at(i));
  });
  return out;
}

const POLY = [...list(Array.from({ length: 17 }, (_, i) => String(i))), [0xff, 'VR']];
const singleAt = (d, n) => { const b = d[at(n)]; return Math.min(47, (b >> 4 & 3) * 12 + Math.max(0, Math.min(11, (b & 15) - 1))); };
export function multiParams(state) {
  const singles = programList({ object: 'single', count: 48, label: (v) => `${state.multiCard ? 'E' : 'I'}${slotName(v)}`, bankOf: () => state.multiCard });
  const out = [{ key: 'vol', section: 'common', group: 'Multi', label: 'VOLUME', offset: 0x0ad, ...upTo(63) }];
  for (let n = 0; n < SECTIONS; n++) {
    const M = (key, off, label, extra) => ({ key: `p${n + 1}${key}`, section: `p${n + 1}`, group: `Section ${n + 1}`, label, offset: at(n) + off, ...extra });
    const sw = (key, off, bit, label, help) => M(key, off, label, { shift: bit, bits: 1, ...onOff, ...(help ? { help } : {}) });
    const byte = (d, o) => d[at(n) + o];
    out.push(
      M('single', 0, 'SINGLE', { ...singles, get: (d) => singleAt(d, n), set: (d, v) => { d[at(n)] = (d[at(n)] & 0xc0) | Math.floor(v / 12) << 4 | ((v % 12) + 1); }, help: 'A single of the multi\'s own memory: internal, or the card\'s for a card multi' }),
      M('ch', 4, 'CH', { shift: 4, bits: 4, options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) }),
      M('mode', 4, 'MODE', { bits: 4, options: list(['MIX', 'MIDI', 'KYBD']), help: 'What plays the section: MIDI, the K5\'s keyboard (KYBD), or both (MIX). A K5m takes KYBD as MIX' }),
      M('poly', 3, 'POLY', { options: POLY, generator: false, dynamic: (d) => { const own = byte(d, 3), room = 16 - fixedNotes(d) + (own > 16 ? 0 : own); return { options: POLY.filter(([v]) => v === own || v === 0xff || v <= room) }; }, help: 'Notes kept for the section. 0: silent. VR: it shares what the others leave. The numbers add up to 16 at most, so the list holds what is left' }),
      M('lo', 1, 'ZONE low', { bits: 7, options: NOTES, generator: false, dynamic: (d) => ({ options: NOTES.filter(([v]) => v <= byte(d, 2) || v === byte(d, 1)) }) }),
      M('hi', 2, 'ZONE high', { bits: 7, options: NOTES, generator: false, dynamic: (d) => ({ options: NOTES.filter(([v]) => v >= byte(d, 1) || v === byte(d, 2)) }) }),
      M('vlo', 5, 'VELSW low', { bits: 4, ...upTo(7), control: 'number', help: 'Softest velocity that plays the section, in 8 steps' }),
      M('vhi', 5, 'VELSW high', { shift: 4, bits: 4, ...upTo(7), control: 'number', help: 'Hardest velocity that plays the section, in 8 steps' }),
      M('trns', 6, 'TRNS', { ...signed(48), help: 'Semitones' }),
      M('tune', 7, 'TUNE', signed(31)),
      M('lvl', 8, 'LVL', { ...upTo(63), bits: 6 }),
      M('out', 8, 'OUT', { shift: 6, bits: 2, options: list(['1', '2', '3', '4']) }),
      sw('ped', 9, 0, 'PED', 'Pedal'), sw('exp', 9, 1, 'EXP', 'Expression'), sw('prs', 9, 2, 'PRS', 'Pressure'), sw('bnd', 9, 3, 'BND', 'Pitch bend'), sw('mod', 9, 4, 'MOD', 'Modulation wheel'),
      sw('vol', 9, 5, 'VOL', 'Volume'), sw('hold', 9, 6, 'HOLD', 'Hold pedal'), sw('por', 9, 7, 'POR', 'Portamento'), sw('pgm', 10, 0, 'PGM', 'Program changes on its channel choose its single'), sw('vel', 10, 1, 'VEL', 'Velocity'),
    );
  }
  return out;
}
