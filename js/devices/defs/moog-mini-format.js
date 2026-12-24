// Moog Minitaur: the words of a preset and of the settings, and the controllers. Read from its firmware 2.1.1 and 2.2.1
// run in an emulator; names and value texts from Moog's manual with its firmware 2.1 addendum and the 2.2.1 release notes. The unit
// has no display. The two versions use one preset format, but three of its words differ in meaning: see `older`.
// Every word and where it comes from: docs/devices/moog-minitaur.md.

import { codebox, word, u16, put16, percent, curve, ms, readMs, hz, readHz, toControl, fromControl, rowsFrom, table, share, around, list, ONOFF, hex2, NAME_LEN, presetName, putName, DIVISIONS, TYPE, FULL } from './moog-codebox.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
export const PRESETS = 128, INPUTS = 4;
const WORDS = 116, GLOBALS = 50, VERSION = 2, FIRST = 17; // parameter n is word 17 + n
const BEAT_HZ = 113;
const at = (id) => FIRST + id;

/** What the unit does with a preset of an older system when it takes or loads it. */
function migrate(d, version) {
  if (version >= VERSION) return d;
  const o = Uint8Array.from(d);
  if (version < 1) { if (!u16(o, 0x15)) put16(o, 0x15, u16(o, 0x13)); if (!u16(o, 0x19)) put16(o, 0x19, u16(o, 0x17)); }
  for (const i of [0x2b, 0x4f, 0x4d]) put16(o, i, 0);
  put16(o, WORDS - 2, VERSION);
  return o;
}
export const box = codebox({ model: 0x08, words: WORDS, globals: GLOBALS, version: VERSION, versionAt: WORDS - 2, presets: PRESETS, sub: 1, gap: 16, inputs: INPUTS, migrate });
export const { kindOf, decodePreset } = box;
/** The settings of the editor end with a word of its own: the firmware (221 = 2.2.1), from the identity answer; 0 = not known. */
export const PSIZE = box.bytes, GSIZE = box.gbytes + 2;
const BUILD = GLOBALS;
export const M = { ...box.M, global: (g) => box.M.global(g.subarray(0, box.gbytes)) };
export function decodeGlobal(raw, build = 0) { const d = new Uint8Array(GSIZE); d.set(box.decodeGlobal(raw)); put16(d, BUILD, build); return d; }
const loaded = (ctx, key) => (ctx?.data?.[key] && ctx.loaded?.has?.(key) ? ctx.data[key] : null);
export const buildOf = (ctx) => { const g = loaded(ctx, 'global'); return g ? u16(g, BUILD) : 0; };
/** Known to be older than 2.2. A unit whose version was not read is shown as 2.2. */
export const older = (ctx) => { const b = buildOf(ctx); return b > 0 && b < 220; };
export const versionText = (b) => (b ? `${Math.floor(b / 100)}.${Math.floor(b / 10) % 10}.${b % 10}` : 'not read');
export { TYPE, NAME_LEN, presetName, putName, DIVISIONS };

/**
 * A message of several presets: a slot that was never stored has the number 0, so with all of them their places count. In a
 * shorter one (Moog's file of 100 presets) such a slot is left out, and of two presets with one number the first stays.
 */
export function decodeMany(raw) {
  const x = box.decodeMany(raw);
  if (x.presets.length === PRESETS) return { ...x, presets: x.presets.map(([, d], i) => [i, d]) };
  const seen = new Set();
  return { ...x, presets: x.presets.filter(([n], i) => (n || !i) && !seen.has(n) && seen.add(n)) };
}

// ------------------------------------------------------------------ preset parameters
export const G = { vco1: 'VCO 1', vco2: 'VCO 2', mixer: 'Mixer', pitch: 'Pitch and glide', mod: 'Modulation', filter: 'Filter', fenv: 'Filter envelope', aenv: 'Amplifier envelope', out: 'Output and keys', rest: 'Reserved' };
const { knob, pick, flag, hidden, setting } = rowsFrom(FIRST);
const val = (d, id) => u16(d, at(id));
const number = (t) => { const x = parseFloat(t); return Number.isFinite(x) ? x : null; };
const clip = (x) => Math.max(0, Math.min(FULL, Math.round(x)));
const RISE = 0.0005607605;
const attack = curve(1, Math.exp(FULL * RISE), ms, readMs);
const hold = { format: (v) => ms(Math.exp(v * RISE) - 0.925), parse: (t) => { const x = readMs(t); return x >= 0 ? clip(Math.log(Math.max(1, x + 0.925)) / RISE) : null; } };
const delay = { help: 'Before the attack', format: (v) => ms(v * 0.0077519), parse: (t) => { const x = readMs(t); return x >= 0 ? clip(x / 0.0077519) : null; } };
const fall = {
  format: (v) => { const x = v / FULL; return ms((500 * x) / (1.05 - x) + 1); },
  parse: (t) => { const y = readMs(t) - 1; return y >= -1 ? clip((1.05 * Math.max(0, y) * FULL) / (500 + Math.max(0, y))) : null; },
};
const rate = curve(0.01, Math.exp(FULL * 0.00056076), hz, readHz);
const beat = (d) => ({
  format: (v) => { const x = (v * 7) / 16384 - 3.5; return u16(d, BEAT_HZ) ? `${x > 0 ? '+' : ''}${x.toFixed(3)} Hz` : `${x > 0 ? '+' : ''}${((x * 0.8) / 7).toFixed(3)} st`; },
  parse: (t) => { const x = number(t); return x === null ? null : clip(((x + 3.5) * 16384) / 7); },
});
/** The unit works the clock division out from the rate when it loads a preset. */
const setRate = (d, v) => { put16(d, at(0x1b), v); put16(d, at(0x1c), Math.floor((v * 21) / 16384)); };
const semis = (n) => (n > 0 ? `+${n}` : String(n));
const BEND = [0, 2, 3, 4, 5, 7, 12, 24];
/** Velocity: 0-16383 since firmware 2.2, 0-127 before. `top`: the value that would be 100 %. */
const velocity = (id, cc, group, label, top) => [`p${hex2(id)}`, group, label, {
  ...word(at(id)), id, cc, via: 'velocity', control: 'knob', format: (v) => `${((v * 100) / top).toFixed(1)} %`, parse: (t) => { const x = number(t); return x === null ? null : clip((x * top) / 100); },
  dynamic: (d, ctx) => (older(ctx) ? { max: 127, format: (v) => String(v), parse: number } : {}),
}];
const OLD_TOP = 127;
const SHORT = 'Turned on the unit itself, the editor does not follow: press Read';

const WAVES = ['Triangle', 'Square', 'Saw', 'Ramp', 'S&H', 'Filter envelope'];
const env = (group, first, ccs, d, h) => [
  knob(first, ccs[0], group, 'Attack', attack), knob(first + 1, ccs[1], group, 'Decay', fall), knob(first + 2, ccs[2], group, 'Sustain'),
  knob(first + 3, ccs[3], group, 'Release', { ...fall, help: 'Heard with the release switch on, or in decay and release mode 2' }),
  knob(d[0], d[1], group, 'Delay', d[2]), knob(h[0], h[1], group, 'Hold', { ...hold, help: `Between attack and decay. ${SHORT}` }),
];

const ROWS = [
  pick(0x0b, 70, G.vco1, 'Wave', ['Saw', 'Square'], 64),
  pick(0x0c, 71, G.vco2, 'Wave', ['Saw', 'Square'], 64),
  knob(0x0d, 17, G.vco2, 'Frequency', { ...around(12.05, 'st', 2), dynamic: (d) => around(val(d, 0x0f) ? 36 : 12.05, 'st', 2) }),
  pick(0x0f, 80, G.vco2, 'Hard sync', ONOFF.map(([, n]) => n), 64, { since: 220, help: 'VCO 2 follows VCO 1, and its frequency reaches 36 semitones each way', dynamic: (d, ctx) => (older(ctx) ? { label: 'Frequency range', options: [[0, '1 octave'], [1, '3 octaves']], help: 'Not on the panel. Hard sync needs firmware 2.2' } : {}) }),
  knob(0x0e, 18, G.vco2, 'Beat frequency', { ...beat(new Uint8Array(PSIZE).fill(1)), dynamic: beat, set: (d, v) => { put16(d, at(0x0e), v); put16(d, BEAT_HZ, 1); }, help: 'A steady beat against VCO 1' }),
  flag(0x10, 81, G.vco2, 'Note sync', 'Both oscillators start their wave with each note'),
  knob(0x09, 15, G.mixer, 'VCO 1 level'), knob(0x0a, 16, G.mixer, 'VCO 2 level'), knob(0x3b, 27, G.mixer, 'External input', share),
  flag(0x26, 65, G.pitch, 'Glide'), knob(0x28, 5, G.pitch, 'Glide rate'), pick(0x29, 92, G.pitch, 'Glide type', ['LCR', 'LCT', 'EXP'], [0, 43, 86], { help: 'Constant rate, constant time or exponential' }),
  flag(0x27, 83, G.pitch, 'Legato glide', 'Only between overlapping notes'),
  pick(0x24, 107, G.pitch, 'Bend up', BEND.map((n, i) => [i, semis(n)]), 16, { help: 'Semitones' }), pick(0x25, 108, G.pitch, 'Bend down', BEND.map((n, i) => [i, semis(-n || 0)]), 16, { help: 'Semitones' }),
  knob(0x1b, 3, G.mod, 'LFO rate', { ...rate, set: setRate, help: 'Also picks the clock division' }),
  pick(0x1a, 85, G.mod, 'LFO wave', WAVES, [0, 22, 43, 64, 86, 107], { since: 220, help: 'Filter envelope: the envelope takes the place of the LFO', dynamic: (d, ctx) => (older(ctx) ? { options: list([...WAVES.slice(0, 5), 'Off']).options, help: 'Not on the panel. The filter envelope needs firmware 2.2' } : {}) }),
  flag(0x1d, 87, G.mod, 'MIDI sync', 'The LFO follows the MIDI clock at the clock division'), pick(0x1c, 86, G.mod, 'Clock division', DIVISIONS, range(21).map((i) => Math.ceil((i * 128) / 21)), { set: (d, v) => setRate(d, Math.ceil((v * 16384) / 21)), help: 'Used with MIDI sync. It moves the LFO rate: the unit keeps no division of its own' }),
  flag(0x1e, 82, G.mod, 'LFO key trigger', 'The LFO starts again with each note'),
  knob(0x23, 13, G.mod, 'VCO LFO amount'), pick(0x40, 112, G.mod, 'VCO LFO on VCO 2 only', ONOFF.map(([, n]) => n), 64, { since: 220, dynamic: (d, ctx) => (older(ctx) ? { hidden: true } : {}) }), knob(0x22, 12, G.mod, 'VCF LFO amount'), knob(0x41, 1, G.mod, 'Mod wheel', { ...percent, help: 'How much of the LFO is let through' }),
  knob(0x11, 19, G.filter, 'Cutoff', { ...curve(20, 1000, hz, readHz), help: 'By the panel scale, 20 Hz to 20 kHz' }), knob(0x12, 21, G.filter, 'Resonance'),
  knob(0x13, 22, G.filter, 'EG amount', { ...around(5, '', 2), help: 'The panel scale, -5 to +5' }), knob(0x14, 20, G.filter, 'KB amount', { ...share, help: 'The filter follows the keys' }),
  velocity(0x15, 89, G.filter, 'Velocity to filter', 17245),
  ...env(G.fenv, 0x05, [23, 24, 25, 26], [0x3e, 103, { ...hold, help: `Before the attack. ${SHORT}`, dynamic: (d, ctx) => (older(ctx) ? delay : {}) }], [0x3f, 105]),
  ...env(G.aenv, 0x01, [28, 29, 30, 31], [0x3c, 104, delay], [0x3d, 106]),
  flag(0x18, 72, G.aenv, 'Release', 'Off: the sound ends with the key'),
  knob(0x3a, 7, G.out, 'Volume', { ...percent, help: 'Before the panel\'s volume knob' }), velocity(0x16, 90, G.out, 'Velocity to volume', 18203),
  pick(0x17, 73, G.out, 'Trigger mode', ['Legato on', 'Legato off', 'EG reset'], [0, 43, 86], { help: 'What overlapping notes do to the envelopes' }),
  pick(0x19, 91, G.out, 'Key priority', ['Low', 'High', 'Last'], [0, 43, 86], { help: 'Used while the setting is Per preset' }),
  // kept by the unit itself, or read by no code of the firmware
  hidden('slot', G.rest, 'Preset number', 0),
  ...[0, 0x1f, 0x20, 0x21, ...range(16).map((i) => 0x2a + i), ...range(26).map((i) => 0x42 + i), 0x5c, 0x5d, 0x5e, 0x5f].map((id) => hidden(`p${hex2(id)}`, G.rest, `Parameter ${hex2(id).toUpperCase()}`, at(id))),
  hidden('beat', G.rest, 'Beat in Hz', BEAT_HZ), hidden('ver', G.rest, 'Preset format', WORDS - 2), hidden('sum', G.rest, 'Checksum', WORDS - 1),
];
const SECTION = { [G.vco1]: 'sound', [G.vco2]: 'sound', [G.mixer]: 'sound', [G.pitch]: 'sound', [G.mod]: 'mod', [G.filter]: 'filter', [G.fenv]: 'filter', [G.aenv]: 'amp', [G.out]: 'amp', [G.rest]: 'amp' };
export const presetParams = table(ROWS, SECTION);
const live = presetParams.filter((p) => p.id !== undefined);
const byId = new Map(live.map((p) => [p.id, p]));

/** A preset as a unit older than 2.2 takes it: its velocity amounts end at 127. */
export function fitted(d, ctx) {
  if (!older(ctx) || ![0x15, 0x16].some((id) => val(d, id) > OLD_TOP)) return d;
  const o = Uint8Array.from(d);
  for (const id of [0x15, 0x16]) if (val(d, id) > OLD_TOP) put16(o, at(id), Math.min(OLD_TOP, Math.round((val(d, id) * OLD_TOP) / FULL)));
  return o;
}
/** A preset made with 2.1 or older with its velocity amounts and filter delay as 2.2 counts them. */
export function upgraded(d) {
  const o = Uint8Array.from(d);
  for (const id of [0x15, 0x16]) if (val(d, id) <= OLD_TOP) put16(o, at(id), Math.round((val(d, id) * FULL) / OLD_TOP));
  put16(o, at(0x3e), hold.parse(delay.format(val(d, 0x3e))));
  return o;
}

/** The unit's own plain preset, "Init". */
export function initPreset() {
  const d = new Uint8Array(PSIZE);
  for (const [id, v] of [[0x03, FULL], [0x09, 0x2000], [0x0d, 0x2000], [0x0e, 0x2000], [0x11, FULL], [0x13, 0x2000], [0x14, 0x1000], [0x15, 64], [0x16, 64], [0x18, 1], [0x19, 2], [0x1c, 9], [0x1d, 1], [0x24, 2], [0x25, 2], [0x3a, FULL], [0x3b, 0x2000], [0x41, FULL], [0x60, 1], [0x61, VERSION]]) put16(d, at(id), v);
  return putName(d, 'Init');
}

// ------------------------------------------------------------------ the controller map: for each controller its parameter, 0 = none
export const MSIZE = 0x7c;
export const CV = 0x78; // four more: the CV inputs
/** 6, 32-64 and 96-101 have fixed uses, 120-127 are channel messages. */
const LOW = range(31).map((i) => i + 1).filter((n) => n !== 6), HIGH = [...range(31).map((i) => 65 + i), ...range(18).map((i) => 102 + i)];
/** The firmware keeps the 14 bits of a knob only below 32, and stores steps right only above 64. */
export const usable = (p, cc) => (p.via === 'knob' ? LOW : HIGH).includes(cc);
const LATE = [0x3c, 0x3d, 0x3e, 0x3f]; // delay and hold stand above 64 as delivered, where only 1/128 of their range arrives
const nameOf = (p) => (p.group === p.label ? p.label : `${p.group}: ${p.label}`);
const choices = (test) => [[0, 'None'], ...live.filter(test).map((p) => [p.id, nameOf(p)])];
const LOWS = choices((p) => p.via === 'knob'), HIGHS = choices((p) => p.via !== 'knob' || LATE.includes(p.id)), ANY = choices(() => true), SWITCHES = choices((p) => p.options?.length === 2);
export const MG = { low: 'Controllers 1-31 (fine)', high: 'Controllers 65-95', top: 'Controllers 102-119', cv: 'CV inputs', rest: 'Reserved' };
const first = (options, text) => options.map((o, i) => (i ? o : [0, text]));
/** A parameter has one controller: the unit takes it off the one it had. */
const own = (cc) => ({ get: (d) => d[cc], set: (d, v) => { if (v) for (let i = 0; i < CV; i++) if (d[i] === v) d[i] = 0; d[cc] = v; } });
export const mapParams = [
  ...LOW.map((cc) => ({ key: `c${cc}`, group: MG.low, label: String(cc), offset: cc, options: LOWS, control: 'list', ...own(cc) })),
  ...HIGH.map((cc) => ({ key: `c${cc}`, group: cc < 96 ? MG.high : MG.top, label: String(cc), offset: cc, options: HIGHS, control: 'list', ...own(cc) })),
  ...[['PITCH', ANY, 'Pitch'], ['VOLUME', ANY, 'Volume'], ['FILTER', ANY, 'Filter only'], ['GATE', SWITCHES, 'Gate']].map(([label, options, plain], i) => ({ key: `v${i}`, group: MG.cv, label, offset: CV + i, options: first(options, plain), control: 'list', ...(i === 2 ? { help: 'The input always moves the filter; a parameter selected here moves with it' } : {}) })),
  ...range(MSIZE).filter((cc) => cc < CV && !LOW.includes(cc) && !HIGH.includes(cc)).map((cc) => ({ key: `c${cc}`, group: MG.rest, label: `Controller ${cc}`, offset: cc, readOnly: true, hidden: true })),
];
/** Moog's numbers; a unit older than 2.2 has none for the three parameters that came with it. */
export function initMap(ctx) { const d = new Uint8Array(MSIZE); for (const p of live) if (p.cc && !(p.since && older(ctx))) d[p.cc] = p.id; d[64] = 0x47; return d; }
const mine = [...LOW, ...HIGH];
/** The map with what one answer says: the controllers or the CV inputs. */
export function withMap(d, raw) {
  const cv = kindOf(raw) === TYPE.inputs, o = Uint8Array.from(d);
  if (!cv) o.fill(0, 0, CV);
  for (const [cc, id] of box.decodeMap(raw)) if (cc < MSIZE && cc >= CV === cv) o[cc] = id;
  return o;
}
export const mapPairs = (d) => range(CV).filter((cc) => d[cc]).map((cc) => [cc, d[cc]]);
const cvPairs = (d) => range(INPUTS).map((i) => [CV + i, d[CV + i]]);
export const mapOne = (d, cc) => (cc >= CV ? M.inputs([[cc, d[cc]]]) : M.map([[cc, d[cc]]]));
export const mapAll = (d) => [M.map([...mine, 64].map((cc) => [cc, d[cc]])), M.inputs(cvPairs(d))];

// ------------------------------------------------------------------ live edits
/** The value a velocity amount takes from a controller, as 2.2 and as older ones count it. */
const fromVelocity = (v, old) => (old || !v ? v : v * 128 - 1);
/** The controller messages that bring parameter p to its value in d; null when only the whole panel can. */
export function controlOf(p, d, map, channel, ctx) {
  if (p.via === undefined || (!map && p.since && buildOf(ctx) < p.since)) return null;
  if (p.id === 0x1c) return controlOf(byId.get(0x1b), d, map, channel, ctx);
  const cc = map ? mine.find((n) => map[n] === p.id && usable(p, n)) : p.cc;
  if (cc === undefined || !usable(p, cc)) return null;
  if (p.via !== 'velocity') return toControl(p, p.get(d), cc, channel);
  const x = range(128).find((n) => fromVelocity(n, older(ctx)) === p.get(d));
  return !buildOf(ctx) || x === undefined ? null : [[0xb0 | channel, cc, x]];
}
/** The preset after a controller of the unit's; null when it moves nothing the editor can tell. */
export function withControl(d, map, cc, v, ctx) {
  const own = cc >= 32 && cc < 64 ? cc - 32 : cc;
  const p = byId.get(map ? map[own] : [...byId.values()].find((q) => q.cc === own)?.id);
  if (!p || !usable(p, own)) return null;
  // the unit sends Legato glide as 0 or 2, and before 2.2 a value of 128 steps one too high
  const x = p.via === 'velocity' ? (older(ctx) ? Math.max(0, v - 1) : v << 7) : p.id === 0x27 ? Number(v > 0) : fromControl(p, p.get(d), own, cc, v);
  if (x === null) return null;
  const o = Uint8Array.from(d);
  p.set(o, x);
  return o;
}

// ------------------------------------------------------------------ settings
const PORTS = ['Off', 'DIN', 'USB', 'DIN and USB'];
const CH = range(16).map((i) => String(i + 1));
const S = { midi: 'MIDI', keys: 'Keys', panel: 'Panel', load: 'Loading a preset', chain: 'Poly chain', unit: 'Unit' };
const G_ROWS = [
  setting('chin', 5, 0x02, S.midi, 'MIDI in channel', CH), setting('chout', 6, 0x03, S.midi, 'MIDI out channel', CH),
  setting('insel', 19, 0x0c, S.midi, 'MIDI input', PORTS, { help: 'Without the port the editor is on, notes and Play do nothing' }), setting('outsel', 20, 0x0d, S.midi, 'MIDI output', PORTS, { help: 'Where the unit\'s knobs go; dumps are always answered' }),
  setting('usbecho', 21, 0x0e, S.midi, 'Send USB input on to', PORTS), setting('dinecho', 22, 0x0f, S.midi, 'Send DIN input on to USB', ONOFF),
  setting('ccfilter', 9, 0x13, S.midi, 'Controller filter', ONOFF, { help: 'On: notes, pitch bend and mod wheel only' }), setting('bits14', 18, 0x0b, S.midi, '14-bit controllers', ONOFF, { help: 'The unit\'s knobs send their full resolution' }),
  setting('pcin', 10, 0x14, S.midi, 'Program change receive', ONOFF, { help: 'Off: Play does nothing' }), setting('pcout', 17, 0x0a, S.midi, 'Program change send', ONOFF),
  setting('dev', 14, 0x07, S.midi, 'Device ID', range(16).map(String), { help: 'For MIDI tuning messages only' }), setting('clocklight', 1, undefined, S.midi, 'MIDI light shows clock', ONOFF, { command: 0x1e }),
  setting('prio', 7, 0x04, S.keys, 'Key priority', ['Low', 'High', 'Last', 'Per preset']), setting('transpose', 8, 0x12, S.keys, 'Transpose', range(49).map((i) => semis(i - 24)), { help: 'Semitones, for notes from MIDI' }),
  setting('wrap', 34, 0x15, S.keys, 'Wrap top octave', ONOFF, { help: 'Notes above C5 play in the top octave. Off: they all play the highest C' }),
  setting('relmode', 2, 0x00, S.panel, 'Decay and release', ['Mode 1: linked', 'Mode 2: independent'], { help: 'Mode 1: one time for both, the release switch turns the release off' }),
  setting('knob', 3, 0x01, S.panel, 'Knob mode', ['Snap', 'Pass-thru', 'Relative'], { help: 'What a knob does when it stands elsewhere than the stored value' }),
  setting('lfophase', 15, 0x08, S.panel, 'LFO restarts with the clock', ONOFF, { help: 'With MIDI sync: in step with the clock division' }), setting('triplets', 16, 0x09, S.panel, 'Clock divisions', ['Without triplets', 'All 21'], { help: 'The clock division names on the Preset page are for All 21' }),
  setting('uvol', 11, 0x11, S.load, 'Use preset volume', ONOFF), setting('uwheel', 26, 0x10, S.load, 'Use preset mod wheel', ONOFF), setting('panel1', 35, 0x16, S.load, 'Preset 1 takes the panel', ONOFF, { help: 'On: preset 1 plays the knobs as they stand and cannot be read' }),
  setting('polyn', 13, 0x06, S.chain, 'Voice number', ['Off', ...range(15).map((i) => String(i + 1))], { help: 'This unit\'s place in a chain of Moog units' }), setting('polymax', 12, 0x05, S.chain, 'Voices in the chain', CH),
  setting('cvstart', 36, 0x18, S.keys, 'Pitch CV start note', range(128).map(String), { since: 220, help: 'The note number at 0 V', dynamic: (d) => (u16(d, BUILD) > 0 && u16(d, BUILD) < 220 ? { hidden: true } : {}) }),
  ['build', S.unit, 'Firmware', { ...word(BUILD, 999), readOnly: true, format: versionText, help: 'Read from the unit with its settings' }],
  // trimmed at the factory, or kept by the unit itself
  ...[[0, 'Settings mark'], [28, 'Tuning scale last stored'], [30, 'Trim, high word'], [31, 'Trim, low word'], [32, 'Release switch in mode 2'], [33, 'Pitch CV hardware'], ...[4, 23, 24, 25, 27, 29, ...range(13).map((i) => 37 + i)].map((i) => [i, `Word ${i}`])].map(([i, label]) => hidden(`g${i}`, G.rest, label, i)),
];
export const globalParams = table(G_ROWS);
/** The settings of a unit without any stored, with firmware `build`. */
export function initGlobal(build = 0) {
  const d = new Uint8Array(GSIZE);
  for (const [i, v] of [[0, 0xa528], [3, 2], [7, 3], [8, 24], [10, 1], [12, 2], [14, 1], [15, 1], [16, 1], [17, 1], [19, 3], [20, 3], [23, 2], [24, build && build < 220 ? 1 : 2], [25, 1], [30, 0xffff], [31, 0xffff], [33, build && build < 220 ? 0xffff : 0], [34, 1], [35, 1], [BUILD, build]]) put16(d, i, v);
  return d;
}
const settable = globalParams.filter((p) => !p.readOnly);
const missing = (p, d) => p.since && u16(d, BUILD) > 0 && u16(d, BUILD) < p.since;
/** One setting as the unit takes it at once and stores it. */
export const settingOf = (p, d) => (p.readOnly || missing(p, d) ? null : [p.command ? M.command(p.command, p.get(d)) : M.set(p.id, p.get(d))]);
/** All settings one by one: the unit's own trim values stay out of it. */
export const settingsOf = (d) => settable.flatMap((p) => settingOf(p, d) ?? []);
export const useTuning = (n, channel) => [[101, 0], [100, 3], [6, 0], [38, n]].map(([cc, v]) => [0xb0 | channel, cc, v]);
