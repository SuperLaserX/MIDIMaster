// Roland JS-30 (1994): messages, settings and first values. From its "MIDI implementation" (May 1994) and its owner's manual alone (docs/devices/roland-js-30.md). No DOM.
//
//   F0 41 <device> 5F <11 request | 12 data> <address, 4 bytes> <size, 4 bytes | data> <sum> F7
//
// Every value takes two bytes (or 4 or 8), each with 4 of its bits, high ones first. The areas follow each other without gaps, so an address is a plain number
// with 7 bits in each byte: 72 zones of 48 bytes, 72 samples of 56, the song, and 28 bytes for the whole unit. This model has the form that
// roland-td-early.js asks for (its own, tdModel, is for areas that begin at a multiple of 128).
import { upTo, options, one, noteText } from './roland-td-early-model.js';

export const ZONE = 48, SAMPLE = 56, SETUP = 28, SONG = 32768, EACH = 36, COUNT = 72; // EACH: 36 of the factory, then 36 of the user
const HEAD = 4, NAME = 'JS-30', MODEL = [0x5f];
const AT = { zone: [0, ZONE, COUNT, 'zone'], sample: [0x20 << 7, SAMPLE, COUNT, 'sample'], song: [1 << 14, SONG, 1, 'song'], setup: [3 << 14, SETUP, 1, 'setup'] };
const to4 = (v) => [(v >> 21) & 127, (v >> 14) & 127, (v >> 7) & 127, v & 127], from4 = (b, i = 0) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
const sum = (body) => (128 - (body.reduce((a, v) => a + v, 0) & 127)) & 127;
const message = (dev, cmd, body) => Uint8Array.from([0xf0, 0x41, dev, ...MODEL, cmd, ...body, sum(body), 0xf7]);
const whereIs = (key, n) => AT[key][0] + n * AT[key][1];

const objects = Object.fromEntries(Object.entries(AT).map(([key, [, size, count, word]]) => [key, { count, word, size, blocks: (n) => [[to4(whereIs(key, n)), 0, size]] }]));
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw.length > 6 && raw[3] === MODEL[0] && (raw[4] === 0x11 || raw[4] === 0x12);
const isRequest = (raw) => isOwn(raw) && raw[4] === 0x11;
function bodyOf(raw) {
  if (!isOwn(raw) || raw[4] !== 0x12 || raw.length < 12 || raw[raw.length - 1] !== 0xf7) return null;
  const body = Uint8Array.from(raw).subarray(5, raw.length - 2);
  return body.every((v) => v < 128) && sum(body) === raw[raw.length - 2] ? body : null;
}
/** What a data message holds: { key, n, at, data }; null: another message, a damaged one, or one over two objects. */
function parse(raw) {
  const b = bodyOf(raw); if (!b) return null;
  const a = from4(b), len = b.length - 4, key = Object.keys(AT).findLast((k) => a >= AT[k][0]), [first, size, count] = AT[key], n = Math.floor((a - first) / size), at = (a - first) % size;
  return n < count && at + len <= size ? { key, n, at, data: b.slice(4) } : null;
}
const ask = (dev, address, n) => message(dev, 0x11, [...address, ...to4(n)]);
const bulkRequest = (dev, key, n) => ask(dev, to4(whereIs(key, n)), objects[key].size);
const requests = (dev, key, n, only = null) => (!only || only.has(0) ? [bulkRequest(dev, key, n)] : []);
const messages = (key, n, d, dev) => [message(dev, 0x12, [...to4(whereIs(key, n)), ...d])];
/** From the first to the last value that differs, each whole. */
function changes(key, n, was, d, dev) {
  const diff = upTo(objects[key].size).filter((i) => was[i] !== d[i]); if (!diff.length) return [];
  const [lo] = runOf(key, diff[0]), [z, w] = runOf(key, diff.at(-1));
  return [message(dev, 0x12, [...to4(whereIs(key, n) + lo), ...d.subarray(lo, z + w)])];
}
function gather(msgs) {
  const out = new Map();
  for (const m of msgs ?? []) {
    const p = parse(Uint8Array.from(m.raw ?? m)); if (!p) continue;
    const id = `${p.key} ${p.n}`, o = out.get(id) ?? { key: p.key, n: p.n, data: new Uint8Array(objects[p.key].size), has: new Set() };
    o.data.set(p.data, p.at); p.data.forEach((_, i) => o.has.add(p.at + i)); o.whole = o.has.size === objects[p.key].size; out.set(id, o);
  }
  return out;
}
const missing = (_key, _n, o) => new Set(o?.whole ? [] : [0]);
export const M = { name: NAME, model: MODEL, HEAD, objects, message, ask, requests, bulkRequest, messages, changes, isOwn, isRequest, bodyOf, parse, gather, missing };

// ---------------------------------------------------------------- values of 4 bits in each byte
export const nib = (d, at, n = 2) => { let v = 0; for (let i = 0; i < n; i++) v = v * 16 + (d[at + i] & 15); return v; };
export const putNib = (d, at, v, n = 2) => { for (let i = n - 1, x = v < 0 ? v + 16 ** n : v; i >= 0; i--) { d[at + i] = x % 16; x = Math.floor(x / 16); } return d; };
const value = (more = {}) => ({ nibbles: 2, ...more });
const plusMinus = (max, more) => ({ size: 2, min: -max, max, format: (v) => (v > 0 ? `+${v}` : String(v)), get: (d, p) => { const v = nib(d, p.offset); return v > 127 ? v - 256 : v; }, set: (d, v, p) => putNib(d, p.offset, v), ...more });
/** get and set with the place of the setting itself. */
const own = (key, label, offset, group, section, more) => { const p = one(key, label, offset, group, section, more); return more.get?.length === 2 ? { ...p, get: (d) => more.get(d, p), set: (d, v) => more.set(d, v, p) } : p; };
const KEYS = upTo(109).map((i) => [12 + i, noteText(12 + i)]), ONOFF = options('OFF|ON'), BPM = { min: 50, max: 200, input: 'number' };
const CHANNEL = upTo(16).map((i) => [i, String(i + 1)]), NONE = 255; // -1 as the unit stores it
export const zoneNo = (n) => `${n < EACH ? 'F' : 'U'}${(n % EACH) + 1}`, sampleNo = (n) => (n === NONE ? 'OFF' : `${n < EACH ? 'P' : 'r'}${String((n % EACH) + 1).padStart(2, '0')}`);
export const FACTORY = ('Tekno Groove 1|Tekno Fill|Tekno Groove 2|Go!!|Space Gun|Power Chords|Ahoo!|Bip-Bip|Clavichord|Scratch|Funky Groove 1|Funky Groove 2|Brass riff|Tekno Hit 1|Wha-Wha Guitar|Space Ship Landing|'
  + 'Square Bass|Tekno Hit 2|Pwm Bass|Double Tekno Bass|Seq. Bass|Organ Bass|Rubber Bass|Tekno Pad|Tekno Bass Drum 1|Tekno Bass Drum 2|909 Snare|909 Rim|909 Claps|Tekno Perc1|909 Closed Hi-Hat|Big Conga|Tamburine|Tekno Snare|909 Open Hi-Hat|Warm Bass').split('|');
const SAMPLES = upTo(COUNT).map((n) => [n, sampleNo(n)]), WITH_OFF = [...SAMPLES, [NONE, 'OFF']];

// ---------------------------------------------------------------- a zone: which sample plays, where and how
const z = (key, label, offset, group, more) => own(key, label, offset, group, 'zone', more);
export const ZONE_PARAMS = [
  z('sample', 'Sample', 0, 'Sample', value({ options: SAMPLES, control: 'list', help: 'P: a sound of the factory. r: one of the memory', dynamic: (d) => (nib(d, 0) === NONE ? { options: WITH_OFF } : {}) })),
  z('mode', 'Mode', 12, 'Sample', value({ options: options('LooP|1SHt|rEV'), help: 'LooP: from Start to End, then from Loop to End again and again. 1SHt: once to the end. rEV: backwards' })),
  z('level', 'Level', 2, 'Sample', value({ min: 0, max: 127 })),
  z('low', 'Lower limit', 8, 'Pads and keys', value({ options: KEYS, control: 'list', help: 'The lowest note that plays the zone. The pads send 24 to 83' })),
  z('high', 'Upper limit', 10, 'Pads and keys', value({ options: KEYS, control: 'list', help: 'The highest note that plays the zone' })),
  z('shift', 'Shift', 4, 'Pitch', plusMinus(99, { help: 'In semitones' })),
  z('pitch', 'Pitch', 6, 'Pitch', plusMinus(125, { help: 'The unit shows it in per cent, or in BPM when the sample has a tempo' })),
  z('l1', 'Level 1', 18, 'Envelope', value({ min: 0, max: 127, help: 'Reached after the attack' })), z('l2', 'Level 2', 20, 'Envelope', value({ min: 0, max: 127, help: 'Reached after the decay' })),
  z('l3', 'Level 3', 22, 'Envelope', value({ min: 0, max: 127, help: 'Reached after the sustain time, held until the pad is let go' })), z('l0', 'Level 0 and 4', 16, 'Envelope', value({ min: 0, max: 127, help: 'Where the sound starts and ends' })),
  z('t1', 'Attack', 24, 'Envelope', value({ min: 0, max: 127, help: 'TVA time 1' })), z('t2', 'Decay', 26, 'Envelope', value({ min: 0, max: 127, help: 'TVA time 2' })),
  z('t3', 'Sustain time', 28, 'Envelope', value({ min: 0, max: 127, help: 'TVA time 3' })), z('t4', 'Release', 30, 'Envelope', value({ min: 0, max: 127, help: 'TVA time 4' })),
  z('channel', 'RX MIDI CH', 32, 'MIDI', value({ options: [...CHANNEL, [16, 'bSC'], [NONE, 'OFF']], control: 'list', help: 'bSC: the basic channel of the unit' })),
  z('bender', 'RX BENDER', 34, 'MIDI', value({ options: [[0, 'OFF'], ...upTo(24).map((i) => [i + 1, `${i + 1} semitone${i ? 's' : ''}`]), [25, 'Volume'], [26, 'Volume, inverted']], control: 'list', help: 'What the pitch wheel does to the zone' })),
  z('hold', 'RX HOLD', 36, 'MIDI', value({ options: ONOFF, help: 'Follow the sustain pedal' })),
];
export function firstZone(n = EACH) {
  const d = new Uint8Array(ZONE), set = (key, v) => { const p = ZONE_PARAMS.find((x) => x.key === key); putNib(d, p.offset, v); };
  for (const [key, v] of [['sample', n], ['level', 127], ['low', 24 + n % 60], ['high', 24 + n % 60], ['mode', 1], ['l1', 127], ['l2', 127], ['l3', 127], ['channel', 16], ['bender', 2], ['hold', 1]]) set(key, v);
  return d;
}

// ---------------------------------------------------------------- the settings of a sample. A point: bit 31 the memory (1: RAM), 23 bits the word, 8 bits 0
export const RATES = [48000, 44100, 24000, 22050, 30000, 15000];
export const segments = (d) => nib(d, 0x1c, 4), inRam = (d) => (d[0] & 8) !== 0 || segments(d) > 0 && (d[0x24] & 8) !== 0, isEmpty = (d) => segments(d) === 0;
export const pointAt = (d, at) => ((nib(d, at, 8) % 0x80000000) / 256) | 0;
export const putPoint = (d, at, word) => putNib(d, at, (d[at] & 8 ? 0x80000000 : 0) + word * 256, 8);
export const rateOf = (d) => RATES[nib(d, 0x20)] ?? RATES[1];
const START = 0, LOOP = 8, END = 16, REAL = 0x24;
const s = (key, label, offset, group, more) => own(key, label, offset, group, 'sample', more);
/** Only a sample of the memory can be changed. */
const unlocked = (more = () => ({})) => (d) => (inRam(d) && !isEmpty(d) ? more(d) : { readOnly: true });
const point = (key, label, offset, help, range) => s(key, label, offset, 'Points', { size: 8, min: 0, max: 0x7fffff, control: 'number', input: 'number', generator: false, help, get: (d) => pointAt(d, offset), set: (d, v) => putPoint(d, offset, v), dynamic: unlocked((d) => { const [min, max] = range(d); return { min, max: Math.max(min, max) }; }) });
const fact = (key, label, offset, group, help, text) => s(key, label, offset, group, { size: 1, readOnly: true, generator: false, help, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(text(d))]] }) });
export const SAMPLE_PARAMS = [
  point('start', 'Start', START, 'The word the sample starts at', (d) => [0, Math.min(pointAt(d, LOOP), pointAt(d, END))]),
  point('loop', 'Loop', LOOP, 'With LooP on, the zone goes back to this word', (d) => [pointAt(d, START), pointAt(d, END)]),
  point('end', 'End', END, 'The last word that plays', (d) => [Math.max(pointAt(d, START), pointAt(d, LOOP)), pointAt(d, REAL)]),
  fact('real', 'End of the sound', REAL, 'Points', 'End can not go past it', (d) => (isEmpty(d) ? '-' : pointAt(d, REAL))),
  s('key', 'Original key', 0x22, 'Pitch and tempo', value({ options: KEYS, control: 'list', help: 'The note that plays the sample as it was recorded', dynamic: unlocked() })),
  s('bpmOn', 'BPM SET', 0x2e, 'Pitch and tempo', value({ options: ONOFF, help: 'On: the sample follows MASTER BPM', dynamic: unlocked() })),
  s('bpm', 'Tempo', 0x2c, 'Pitch and tempo', value({ ...BPM, help: 'The tempo of the recording, in BPM', dynamic: unlocked() })),
  fact('where', 'Memory', 0, 'Sample', 'Where the sound is', (d) => (isEmpty(d) ? 'Empty' : inRam(d) ? 'RAM (lost at power off)' : 'ROM (fixed)')),
  fact('rate', 'Sampling frequency', 0x20, 'Sample', 'How it was recorded', (d) => (isEmpty(d) ? '-' : `${rateOf(d) / 1000} kHz`)),
  fact('segs', 'Memory blocks', 0x1c, 'Sample', 'What it takes of the memory. The unit counts 452', (d) => segments(d)),
];
/** ram: a sample of the memory. words: its length; seg: its first block. */
export function sampleOf({ words = 0, seg = 0, segs = 0, rate = 44100, ram = true, loop = 0, key = 60 } = {}) {
  const d = new Uint8Array(SAMPLE); if (!segs) return d;
  for (const at of [START, LOOP, END, REAL]) d[at] = ram ? 8 : 0;
  putPoint(d, LOOP, loop); putPoint(d, END, words - 1); putPoint(d, REAL, words - 1); putNib(d, 0x18, seg, 4); putNib(d, 0x1c, segs, 4); putNib(d, 0x20, Math.max(0, RATES.indexOf(rate))); putNib(d, 0x22, key); putNib(d, 0x2c, 120);
  return d;
}

// ---------------------------------------------------------------- the whole unit
const g = (key, label, offset, group, more) => own(key, label, offset, group, 'main', more);
const TRACK = { options: [...CHANNEL, [16, 'bSC']], control: 'list', help: 'The channel of what the track plays. bSC: the basic channel' };
export const SETUP_PARAMS = [
  g('channel', 'Basic MIDI channel', 0, 'MIDI', value({ options: [...CHANNEL, [NONE, 'OFF']], control: 'list', help: 'The device ID is this channel too. After a change, set it on the Connect page, counted from 0 (channel 2 is 1)' })),
  g('velocity', 'TX velocity', 2, 'MIDI', value({ min: 1, max: 127, help: 'The velocity the pads send' })),
  g('bpmOn', 'MASTER BPM', 24, 'Tempo', value({ options: ONOFF, help: 'On: all samples with a tempo of their own play at this one' })), g('bpm', 'Tempo', 22, 'Tempo', value({ ...BPM, help: 'In BPM' })),
  g('scratchZone', 'Scratch zone', 8, 'Scratch', value({ options: [[NONE, 'OFF'], ...upTo(COUNT).map((n) => [n, zoneNo(n)])], control: 'list', help: 'The zone that controllers 16, 17, 48 and 49 play' })),
  g('scratchKey', 'Scratch key', 10, 'Scratch', value({ options: upTo(72).map((i) => [36 + i, noteText(36 + i)]), control: 'list' })),
  g('scratch', 'Scratch sensitivity', 4, 'Scratch', { nibbles: 4, min: 0, max: 100 }),
  ...upTo(4).map((i) => g(`track${i + 1}`, `Track ${i + 1}`, 12 + 2 * i, 'Sequencer channels', value(TRACK))),
];
export function firstSetup() {
  const d = new Uint8Array(SETUP); for (const [at, v] of [[2, 100], [8, NONE], [10, 60], [12, 16], [14, 16], [16, 16], [18, 16], [22, 120]]) putNib(d, at, v); putNib(d, 4, 50, 4);
  return d;
}

/** The bytes of a value, from any one of them. */
const RUNS = { zone: ZONE_PARAMS, sample: SAMPLE_PARAMS.filter((p) => !p.readOnly), setup: SETUP_PARAMS, song: [] };
const runOf = (key, at) => { const p = RUNS[key].find((x) => at >= x.offset && at < x.offset + (x.nibbles ?? x.size)); return p ? [p.offset, p.nibbles ?? p.size] : [at & ~1, 2]; };
/** Settings of a sample that a dump must not bring back: they say where its sound is in the memory. */
export const isPlaces = (raw) => { const p = parse(raw); return p?.key === 'sample' && p.at < 0x22 && p.at + p.data.length > 0x18; };
