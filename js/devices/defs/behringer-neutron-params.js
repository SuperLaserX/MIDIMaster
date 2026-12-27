// Behringer Neutron: its settings, the messages for them and a demo unit. The places and limits are those of its own program
// 2.0.3 (run in tools/behringer/neutron_emu.py); the names are those of Behringer's Neutron app 1.0.1.
//
// The unit tells all its settings in one message (20 bytes of packed bits) but takes them one by one. The page holds one byte
// for each, the value as it is sent.
import { noteName } from '../../core/ui/stepgrid.js';

const upTo = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const HEAD = [0xf0, 0x00, 0x20, 0x32, 0x28];
export const CMD = { ASK: 0x05, SETTINGS: 0x06, SET: 0x0a, DEFAULTS: 0x0b, CALIBRATE: 0x10, SAID: 0x5a, TUNER: 0x72, ASK_VERSION: 0x73, VERSION: 0x74, ERASE: 0x77 };
export const isOwn = (b) => b[0] === 0xf0 && HEAD.every((v, i) => b[i] === v);
export const parse = (b) => (isOwn(b) && b.length > 7 && b[b.length - 1] === 0xf7 ? { id: b[5], cmd: b[6], data: Array.from(b).slice(7, -1) } : null);
/** Any Neutron takes 127; it answers with its own number. */
export const idOf = (ctx) => { const n = ctx?.deviceId ?? 127; return n < 16 ? n : 127; };
export const message = (id, ...rest) => [...HEAD, id, ...rest, 0xf7];

/** Seven bytes become eight: their low bits, then the high ones (bit 0: the first). */
export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) {
    const seven = upTo(7).map((k) => d[i + k] ?? 0);
    out.push(...seven.map((v) => v & 127), seven.reduce((s, v, k) => s | (v >> 7) << k, 0));
  }
  return out;
}
export function unpack(p) {
  const out = [];
  for (let i = 0; i + 8 <= p.length; i += 8) for (let k = 0; k < 7; k++) out.push(p[i + k] | ((p[i + 7] >> k) & 1) << 7);
  return out;
}

// ------------------------------------------------------------------ the settings
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
const OFF_ON = list(['off', 'on']);
/** Middle C (60) is C4 as everywhere here; the Neutron shows no notes, Behringer's app calls it C3. */
export const note = (n) => noteName(n);
const notes = (from, to, off) => [...(off ? [[0, off]] : []), ...upTo(to - from + 1, from).map((n) => [n, note(n)])];
const pct = (v) => `${Math.round((v * 100) / 63)}%`;
const SHAPES = ['Sine', 'Triangle', 'Reverse sawtooth', 'Square', 'Sawtooth'];
const PHASES = upTo(8).map((i) => [i, `${i * 45}\u00b0`]);
const RANGES = ['32\'', '16\'', '8\'', '\u00b110 octaves'];
const GLIDES = upTo(25).map((i) => [i, i === 12 ? 'off' : `${i > 12 ? '+' : ''}${i - 12} semitones`]);
const FILTERS = ['High pass / band pass', 'Band pass / low pass', 'Low pass / high pass'];

// [key, address, word and lowest bit in the unit's block, bits, start value, the rest of the parameter]; index: one of five at the address
const rows = [];
const add = (section, group, key, label, address, [word, low, width], start, help, more = {}) => rows.push({ key, label, section, group, address, word, low, width, start, help, offset: rows.length, ...more });
const sw = (section, group, key, label, address, at, help, options = OFF_ON, more = {}) => add(section, group, key, label, address, [...at, 1], 0, help, options === OFF_ON ? { options, control: 'switch', ...more } : { options, control: 'list', ...more });
const BLEND = list(['Blend', 'Switch']);
for (const [n, i] of [[1, 0], [2, 1]]) {
  const g = `Oscillator ${n}`;
  add('osc', g, `range${n}`, 'Range', 0x26 + i, [0, 2 * i, 2], 0, 'The octave of the oscillator, as its RANGE button. \u00b110 octaves goes from 0.7 Hz to over 50 kHz', { options: list(RANGES), control: 'list', dynamic: (d) => (d[OFFSET[`bypass${n}`]] ? { options: list(RANGES.slice(0, 3)) } : {}) });
  sw('osc', g, `blend${n}`, 'Shape knob', 0x20 + i, [0, 13 + i], 'Blend: one wave fades into the next. Switch: it jumps from wave to wave', BLEND);
  sw('osc', g, `bypass${n}`, 'Tune knob', 0x22 + i, [1, 1 + i], 'Bypassed: the knob does nothing and the Neutron tunes the oscillator itself', list(['in use', 'bypassed']), { dynamic: (d) => (d[OFFSET[`range${n}`]] === 3 ? { readOnly: true, help: 'The Neutron refuses this while Range is \u00b110 octaves' } : {}) });
  add('osc', g, `glide${n}`, 'Autoglide', 0x24 + i, [2, 5 + 5 * i, 5], 12, 'Where a note starts: + above it and glides down, - below it and glides up', { options: GLIDES, control: 'list' });
}
sw('osc', 'Both oscillators', 'sync', 'Sync', 0x0e, [0, 4], 'Oscillator 1 restarts the wave of oscillator 2, as the SYNC button');
sw('osc', 'Both oscillators', 'para', 'Paraphonic', 0x0f, [0, 7], 'Two notes held: each oscillator plays its own, as the PARAPHONIC button', OFF_ON);
add('osc', 'Both oscillators', 'split', 'Key split', 0x28, [4, 10, 6], 0, 'Notes below it play oscillator 1, the others oscillator 2', { options: notes(24, 86, 'off'), control: 'list', stored: (v) => (v ? v - 23 : 0), told: (v) => (v ? v + 23 : 0) });
sw('osc', 'Both oscillators', 'hold2', 'Oscillator 2 follows', 0x2a, [2, 15], 'Hold: it stays on the last note, as a drone', list(['the notes', 'hold']));

add('vcf', 'Filter', 'mode', 'Mode', 0x10, [0, 8, 2], 1, 'What comes out: VCF 1 / VCF 2 (the second socket of the patch bay), as the MODE button', { options: list(FILTERS), control: 'list' });
sw('vcf', 'Filter', 'track', 'Key tracking', 0x11, [0, 6], 'The cutoff follows the notes, as the KEY TRK button');
add('vcf', 'Filter', 'source', 'Modulation source', 0x12, [6, 12, 2], 0, 'What MIDI moves the filter with', { options: list(['off', 'aftertouch', 'modulation wheel', 'velocity']), control: 'list' });
add('vcf', 'Filter', 'vcfDepth', 'Modulation depth', 0x14, [7, 0, 6], 63, 'How far the source moves the filter', { min: 0, max: 63, format: pct });

sw('lfo', 'LFO', 'lfoBlend', 'Shape knob', 0x30, [0, 15], 'Blend: one shape fades into the next. Switch: it jumps from shape to shape', BLEND);
sw('lfo', 'LFO', 'keySync', 'Key sync', 0x37, [0, 5], 'A note starts the LFO again, as the KEY SYNC button');
sw('lfo', 'LFO', 'oneShot', 'One shot', 0x31, [6, 14], 'A note plays one cycle only. It needs Key sync');
sw('lfo', 'LFO', 'retrig', 'Retrigger', 0x3b, [6, 15], 'A new note starts the LFO again while another is still held');
sw('lfo', 'LFO', 'midiSync', 'MIDI sync', 0x35, [3, 15], 'It follows the MIDI clock. The RATE knob then picks the division');
add('lfo', 'LFO', 'lfoTrack', 'Key tracking', 0x32, [4, 0, 7], 0, 'The LFO speed follows the notes. At the note picked it is what the RATE knob says', { options: notes(12, 108, 'off'), control: 'list' });
add('lfo', 'LFO', 'lfoDepth', 'Depth', 0x34, [7, 6, 6], 63, 'The largest depth of the LFO', { min: 0, max: 63, format: pct });
for (const i of upTo(5)) add('lfo', 'Shapes on the SHAPE knob', `shape${i}`, `Position ${i + 1}`, 0x38, [3, 3 * i, 3], i, 'The shape at this place of the knob, counted clockwise', { index: i, options: list(SHAPES), control: 'list' });
for (const i of upTo(5)) add('lfo', 'Start of the shape', `phase${i}`, `Position ${i + 1}`, 0x3a, [5, 3 * i, 3], 0, 'Where in its cycle this shape starts when a note starts the LFO', { index: i, options: PHASES, control: 'list' });

add('midi', 'MIDI', 'channel', 'Channel', 0x00, [1, 9, 4], 0, 'A change here also sets Channel from to this setting', { options: list(upTo(16, 1).map(String)), control: 'list', set: (d, v) => { d[OFFSET.channel] = v; d[OFFSET.dips] = 1; }, get: (d) => d[OFFSET.channel], relayout: true });
sw('midi', 'MIDI', 'dips', 'Channel from', 0x0a, [1, 13], 'The four switches on the back, or Channel here', list(['the switches on the back', 'this setting']));
add('midi', 'MIDI', 'id', 'Device ID', 0x09, [1, 5, 4], 0, 'Its number in SysEx, for more than one Neutron. With 127 on the Connect page the editor reaches it whatever it is', { options: list(upTo(16).map(String)), control: 'list' });
add('midi', 'MIDI', 'poly', 'Polychain', 0x08, [1, 3, 2], 0, 'Several Neutrons in a chain share the notes of a chord', { options: OFF_ON, control: 'switch' });
add('midi', 'Notes', 'prio', 'Note priority', 0x01, [1, 14, 2], 2, 'Which note plays when several are held', { options: list(['low', 'high', 'last']), control: 'list', dynamic: (d) => ({ hidden: !!d[OFFSET.para] }) });
add('midi', 'Notes', 'paraPrio', 'Note priority', 0x01, [7, 12, 2], 2, 'Which notes play when more than two are held (paraphonic)', { options: list(['low', 'high', 'last', 'high and low']), control: 'list', dynamic: (d) => ({ hidden: !d[OFFSET.para] }) });
add('midi', 'Notes', 'bend', 'Pitch bend range', 0x03, [2, 0, 5], 2, 'Semitones up and down', { min: 0, max: 24, control: 'number' });
sw('midi', 'Notes', 'legato', 'Envelopes', 0x05, [1, 0], 'Staccato: every note starts them again. Legato: not while another note is held', list(['staccato', 'legato']));
add('midi', 'Notes', 'assign', 'ASSIGN socket', 0x04, [0, 10, 3], 0, 'What the ASSIGN output of the patch bay gives', { options: list(['oscillator 1 CV', 'oscillator 2 CV', 'velocity', 'modulation wheel', 'aftertouch']), control: 'list' });
sw('midi', 'Key range', 'mute', 'Mute outside', 0x0b, [5, 15], 'Notes outside the range do not play');
add('midi', 'Key range', 'low', 'Lowest note', 0x0c, [6, 0, 6], 24, 'The first note it plays', { options: notes(24, 87), control: 'list', stored: (v) => v - 24, told: (v) => v + 24 });
add('midi', 'Key range', 'high', 'Highest note', 0x0d, [6, 6, 6], 96, 'The last note it plays', { options: notes(33, 96), control: 'list', stored: (v) => 96 - v, told: (v) => 96 - v });

export const PARAMS = rows;
export const OFFSET = Object.fromEntries(rows.map((p) => [p.key, p.offset]));
export const SIZE = rows.length;
const BY_KEY = new Map(rows.map((p) => [p.key, p]));
export const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'vcf', label: 'Filter' }, { key: 'lfo', label: 'LFO' }, { key: 'midi', label: 'MIDI and notes' }];
export const LAYOUT = [...new Set(rows.map((p) => p.group))].map((group) => ({ group }));
export const INFO = {
  'Shapes on the SHAPE knob': { note: 'Any shape at any place, one more than once too.' },
  'Start of the shape': { note: 'Used with Key sync on.' },
};
export const init = () => Uint8Array.from(rows, (p) => p.start);

// ------------------------------------------------------------------ its block of packed bits
const BLOCK = 20;
export function fromBlock(b) {
  const word = (i) => b[2 * i] | b[2 * i + 1] << 8;
  return Uint8Array.from(rows, (p) => { const v = (word(p.word) >> p.low) & ((1 << p.width) - 1); return p.told ? p.told(v) : v; });
}
export function toBlock(d) {
  const w = Array(BLOCK / 2).fill(0);
  for (const p of rows) w[p.word] |= ((p.stored ? p.stored(d[p.offset]) : d[p.offset]) & ((1 << p.width) - 1)) << p.low;
  return w.flatMap((v) => [v & 255, v >> 8]);
}
/** The settings message as the unit sends it, and back. */
export const dump = (id, d) => message(id, CMD.SETTINGS, 1, ...pack(toBlock(d)));
export function dumpOf(b) { const m = parse(b); return m?.cmd === CMD.SETTINGS && m.data.length === 25 ? fromBlock(unpack(m.data.slice(1))) : null; }

export const setOne = (id, p, v) => message(id, CMD.SET, p.address, ...(p.index === undefined ? [] : [p.index]), v);
/** Every setting, in an order the unit takes: it refuses the bypass at range +-10 octaves and the other way round, the note
 *  priority goes to the mode in use, and the channel switches "Channel from". */
export function setAll(id, d) {
  const one = (key, v = d[OFFSET[key]]) => setOne(id, BY_KEY.get(key), v), out = [one('para', 0), one('prio'), one('para', 1), one('paraPrio'), one('para'), one('channel'), one('dips')];
  for (const n of [1, 2]) out.push(one(`bypass${n}`, 0), one(`range${n}`), one(`bypass${n}`));
  const done = /^(para|prio|paraPrio|channel|dips|id|bypass\d|range\d)$/;
  return [...out, ...rows.filter((p) => !done.test(p.key)).map((p) => one(p.key)), one('id')];
}
/** A change the unit tells of: the new page data, or null. The start of a shape comes without its place. */
export function said(b, d) {
  const m = parse(b);
  if (m?.cmd !== CMD.SAID || m.data.length !== 3) return null;
  const [, address, v] = m.data, p = address === 0x01 ? BY_KEY.get(d[OFFSET.para] ? 'paraPrio' : 'prio') : rows.find((x) => x.address === address && x.index === undefined);
  if (!p || d[p.offset] === v || !allows(p, v)) return null;
  const out = Uint8Array.from(d); out[p.offset] = v;
  return out;
}
export const allows = (p, v) => (p.options ? p.options.some(([o]) => o === v) : v >= p.min && v <= p.max);

/** The tuner message: the note played, and of each oscillator the length of a cycle in microseconds. */
export function tunerOf(b) {
  const m = parse(b);
  if (m?.cmd !== CMD.TUNER || m.data.length !== 17) return null;
  const d = unpack(m.data.slice(1)), us = (i) => d[i] + d[i + 1] * 256 + d[i + 2] * 65536 + d[i + 3] * 16777216;
  return { note: d[4], cycles: [us(0), us(7)] };
}
export function pitchText(us) {
  if (!us) return 'no signal';
  const hz = 1e6 / us, n = 69 + 12 * Math.log2(hz / 440), near = Math.round(n), cents = Math.round((n - near) * 100);
  return `${hz.toFixed(hz < 100 ? 2 : 1)} Hz${near >= 0 && near < 128 ? ` (${note(near)} ${cents < 0 ? '-' : '+'}${Math.abs(cents)} cents)` : ''}`;
}

// ------------------------------------------------------------------ the demo unit: takes and answers as the program does
export function simulate() {
  const st = { d: init(), telling: false };
  const at = (k) => st.d[OFFSET[k]], id = () => at('id');
  function take(data) {
    const [address, a, b] = data;
    let p = rows.find((x) => x.address === address), v = a;
    if (!p) return null;
    if (p.index !== undefined) { if (data.length !== 3) return null; p = rows.find((x) => x.address === address && x.index === a); v = b; } else if (data.length !== 2) return null;
    if (address === 0x01) p = BY_KEY.get(at('para') ? 'paraPrio' : 'prio');
    if (address === 0x0b) v = v ? 1 : 0;
    if (v === 0 && /^(low|high)$/.test(p?.key)) v = p.start; // 0: the end of the keyboard
    if (!p || !allows(p, v)) return null;
    const n = p.key.at(-1);
    if (/^bypass/.test(p.key) && at(`range${n}`) === 3 && v) return null;
    if (/^range/.test(p.key) && at(`bypass${n}`) && v === 3) return null;
    if (p.key === 'channel') st.d[OFFSET.dips] = 1;
    st.d[p.offset] = v;
    return p;
  }
  return {
    state: st,
    handle(raw) {
      const m = parse(raw);
      if (!m || (m.id !== 127 && m.id !== id())) return [];
      if (m.cmd === CMD.ASK) return [dump(id(), st.d), message(id(), CMD.TUNER, 1, ...pack([0x91, 0x23, 0, 0, 57, 0, 0, 0x7c, 0x23, 0, 0, 57, 0, 0]))];
      if (m.cmd === CMD.ASK_VERSION) return [message(id(), CMD.VERSION, 1, ...'2.0.2'.split('').map((c) => c.charCodeAt(0)))];
      if (m.cmd === CMD.SET) take(m.data);
      return [];
    },
  };
}
