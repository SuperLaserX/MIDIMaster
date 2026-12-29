// Schmidt Eightvoice: every setting of a single preset is an NRPN that the panel sends and takes. The unit answers no request, and the
// layout of the bank dumps that its panel starts is not published. Built from documents: fromDocs. See docs/devices/schmidt-eightvoice.md.
//
// CC 99, CC 98: the number. Then the value in two parts, high part first. The manual prints CC 38, CC 6 for them in its text and 6 / 38 in its
// table. The high part is never above 3, so a larger value in one of the two shows which one is the low part: the editor follows the unit.

import { liveTable, chan } from './cc-live.js';
import { ROWS, SECTIONS, FIXED } from './schmidt-eightvoice-data.js';
import { eightvoiceTranslator } from './schmidt-eightvoice-translate.js';

const ID = 'schmidt-eightvoice', ORDER = 'eightvoiceOrder';
const numbers = [...new Set(ROWS.map((r) => r.n))], place = new Map(numbers.map((n, i) => [n, 2 * i])), SIZE = 2 * numbers.length;
const topOf = (n) => (n < 9 ? 511 : 255);
const get = (d, n) => (d[place.get(n)] << 8) | d[place.get(n) + 1];
const put = (d, n, v) => { const x = Math.max(0, Math.min(topOf(n), v)), at = place.get(n); d[at] = x >> 8; d[at + 1] = x & 255; return d; };

// ---- messages
const heard = { low: null };
/** The controller of the low part: 6 as the text of the manual says, 38 as its table says. */
const lowOf = (ctx) => { const s = ctx?.settings?.[ORDER]; return s === '6' || s === '38' ? Number(s) : heard.low ?? 6; };
export function message(n, v, ctx) { const st = 0xb0 | chan(ctx), low = lowOf(ctx); return [[st, 99, n >> 7], [st, 98, n & 127], [st, 44 - low, v >> 7], [st, low, v & 127]]; }
function receiver() {
  const s = { hi: null, lo: null, parts: {} };
  return (raw, d, ctx) => {
    if (raw[0] !== (0xb0 | chan(ctx))) return null;
    const [, c, v] = raw;
    if (c === 99 || c === 98) { s[c === 99 ? 'hi' : 'lo'] = v; s.parts = {}; return null; }
    if ((c !== 6 && c !== 38) || s.hi === null || s.lo === null) return null;
    const n = s.hi * 128 + s.lo; if (!place.has(n)) return null;
    if (v > 3) heard.low = c;
    s.parts[c] = v; const low = lowOf(ctx), high = 44 - low;
    if (s.parts[low] === undefined || s.parts[high] === undefined) return null;
    const x = s.parts[high] * 128 + s.parts[low]; s.parts = {};
    if (x > topOf(n)) return null;
    return put(Uint8Array.from(d), n, x);
  };
}

// ---- parameters
const DETUNE = (fine) => { const top = fine ? 15 : 75; return { format: (v) => { const x = v >= 128 ? ((v - 128) / 127) * top : ((v - 128) / 128) * top; return `${x > 0 ? '+' : ''}${x.toFixed(1).replace(/^-0\.0$/, '0.0')} cents`; }, parse: (t) => { const m = /([+-]?\d+(?:[.,]\d+)?)/.exec(t); if (!m) return null; const x = Number(m[1].replace(',', '.')); return 128 + Math.round((x / top) * (x < 0 ? 128 : 127)); } }; };
const inRange = (ranges, v) => ranges.reduce((b, r) => (r[0] <= v ? r : b), ranges[0]);
const byKey = new Map(ROWS.map((r) => [r.key, r]));
const maskOf = (r) => r.mask ?? (r.bits ? (2 ** r.bits - 1) << r.shift : 0xffff);
/** The value of a setting as the unit counts it (bits moved down, or in place for split fields). */
const value = (d, key) => { const r = byKey.get(key), v = get(d, r.n); return r.mask ? v & r.mask : r.bits ? (v >> r.shift) & (2 ** r.bits - 1) : v; };
const setValue = (d, key, v) => { const r = byKey.get(key), whole = get(d, r.n); return put(d, r.n, r.mask || r.bits ? (whole & ~maskOf(r)) | (r.bits ? v << r.shift : v) : v); };
const isRamp = (d, r) => ((get(d, r.ramp.n) >> r.ramp.bit) & 1) === 1;

const params = ROWS.map((r) => {
  const { n, mask, shift, bits, ranges, detune, ramp, asRamp, def, ...rest } = r;
  const p = { ...rest, offset: place.get(n), size: 2, sendKey: `n${n}`, send: (_v, ctx, d) => message(n, get(d, n), ctx) };
  if (bits) Object.assign(p, { shift, bits });
  if (p.options || bits) delete p.max; else p.min = 0;
  if (bits && !p.options) p.max = r.max;
  if (mask) Object.assign(p, { get: (d) => get(d, n) & mask, set: (d, v) => put(d, n, (get(d, n) & ~mask) | (v & mask)) });
  if (ranges) Object.assign(p, { options: ranges.map((x) => [x[1], x[2]]), control: 'list', get: (d) => inRange(ranges, get(d, n))[1], set: (d, v) => (inRange(ranges, get(d, n))[1] === v ? d : put(d, n, v)) });
  if (detune) p.dynamic = (d) => DETUNE(!((get(d, detune) >> 5) & 1));
  if (ramp) p.dynamic = (d) => {
    if (!isRamp(d, r)) return asRamp ? {} : { readOnly: true };
    if (!asRamp) return {};
    if (!asRamp.ranges) return { label: asRamp.label, help: asRamp.help };
    return { label: asRamp.label, help: '', format: (v) => inRange(asRamp.ranges, v)[2], parse: (t) => asRamp.ranges.find((x) => x[2].toLowerCase() === String(t).trim().toLowerCase())?.[1] ?? null };
  };
  return p;
});
function init() {
  const d = new Uint8Array(SIZE);
  for (const [n, v] of Object.entries(FIXED)) put(d, Number(n), v);
  for (const r of ROWS) setValue(d, r.key, r.def ?? r.options?.[0][0] ?? 0);
  return d;
}
const everything = (d, ctx) => numbers.flatMap((n) => message(n, get(d, n), ctx));

/** Bank 0-7 and preset 0-31. */
export const select = (ctx, bank, n) => { const ch = chan(ctx); return [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, bank], [0xc0 | ch, n]]; };
const choices = (count) => Array.from({ length: count }, (_, i) => ({ value: String(i), label: String(i + 1) }));
const chooser = { label: 'Select a preset...', title: 'Selects a stored preset. The page does not follow', run: async (api) => {
  const f = await api.form('Select a preset', [{ key: 'bank', label: 'Bank', type: 'select', value: '0', options: choices(8) }, { key: 'n', label: 'Preset', type: 'select', value: '0', options: choices(32) }], 'Select', 'The unit needs RCV Prg / Bnk on. Changes that you have not written on the unit are lost.');
  if (f) for (const m of select(api.ctx, Math.max(0, Math.min(7, Number(f.bank) || 0)), Math.max(0, Math.min(31, Number(f.n) || 0)))) api.send(m);
} };
const order = { label: 'Value order...', title: 'Only if the unit takes wrong values', run: async (api) => {
  const f = await api.form('Value order', [{ key: 'low', label: 'Low part of a value', type: 'select', value: String(api.ctx.settings?.[ORDER] ?? ''), options: [{ value: '', label: 'As the unit sends it' }, { value: '6', label: 'Controller 6' }, { value: '38', label: 'Controller 38' }] }], 'Use', 'The manual gives two orders. The editor learns the right one when you turn a control of the unit up. Until then it uses controller 6.');
  if (f) api.g.host.device.update({ [ORDER]: f.low });
} };

const LEVEL = { max: 127 }, PLAY = [['ctl.volume', 'Volume', 7], ['ctl.mod', 'Modulation wheel', 1], ['ctl.x', 'Joystick X', 102, 64], ['ctl.y', 'Joystick Y', 103, 64], ['ctl.e1', 'Pedal Ext1', 104], ['ctl.e2', 'Pedal Ext2', 105], ['ctl.e3', 'Pedal Ext3', 106]];
const controls = liveTable([
  ...PLAY.map(([key, label, cc, def]) => ({ key, section: 'ctl', group: 'Controls', label, cc, ...LEVEL, def: def ?? (cc === 7 ? 100 : 0) })),
  ...[['ctl.led', 'LEDs', 107], ['ctl.lcd', 'Display', 108]].map(([key, label, cc]) => ({ key, section: 'ctl', group: 'Colour', label, cc, max: 63, control: 'number', help: 'A number from 0 to 63. The unit does not report it' })),
]);

const MENU = 'System menu > Single-Global-MIDI';
export default {
  coverage: 'Every setting of a single preset that has a MIDI number. Built from the manual and a public controller list, not checked with the unit\'s own program or on hardware. The editor cannot read presets: the layout of the bank dumps is not published. Multi presets and the names of presets stay on the unit.',
  fromDocs: true, deviceId: false, identity: false,
  credits: { text: 'The MIDI table of the manual is cut in places. The controller list of the midi.guide project gives the missing numbers. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' },
  unitSetup: [
    { name: 'RCV Pr. Param', value: 'On (Off at first)', where: `${MENU} 3`, need: 'every setting that this editor sends.', required: true },
    { name: 'SND Pr. Param', value: 'On (as at first)', where: `${MENU} 3`, need: 'pages that follow the panel.' },
    { name: 'RCV Channel', value: 'the channel on this page (1 at first)', where: MENU, need: 'everything.', required: true },
    { name: 'RCV Prg / Bnk', value: 'On', where: MENU, need: 'Select a preset.' },
    { name: 'RCV Prg Dump', value: 'On (as at first)', where: MENU, need: 'bank dumps that you send back.' },
  ],
  minGap: 2, recognise: () => false, isOwn: () => false, requests: [],
  panelDump: { text: 'Utility menu, Send Midi-Dump: choose the bank with Bank up / down, then press Enter. One bank of 32 presets per recording', quiet: 4000, expect: 1 },
  simulate: () => {
    const rx = receiver(), play = controls.simulate(), state = { data: init(), controls: play.state };
    return { state, handle(m) { state.data = rx(m, state.data, { channel: 0 }) ?? state.data; return play.handle(m); } };
  },
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init, params, cols: 3, name: () => '', autoLoad: false, fetchOnOpen: false,
      sections: SECTIONS, layout: [...new Set(ROWS.map((r) => r.group))].map((group) => ({ group })), receive: receiver(),
      note: 'The editor cannot read a preset. Press Send first, so that the page and the unit agree. After that the page follows the panel. Many switches share one MIDI number, so without this a change can also set other switches. Press Write on the unit to keep the sound, or save it in the Head Library.',
      sendAll: { label: 'Send to the Eightvoice', title: 'Sends every setting (heard at once, not saved on the unit)', memory: false, build: everything },
      actions: [{ label: 'Init', title: 'Start from a plain sound (not sent until you change something or press Send)', run: (api) => api.setData(init()) }, chooser, order],
      generator: true, ...eightvoiceTranslator({ id: ID, init, value, setValue }),
    },
    controls.object({ key: 'controls', page: 'Controls', icon: '▤', label: 'Controls', mainlib: false, note: 'The controls left of the keyboard. The editor cannot read them: a value is right after you or the unit moved it.' }),
  ],
  midiNotes: ['Bank Select 0-7 (banks 1-8), then Program Change 0-31, selects a preset, in Single and in Multi mode.', 'Start firmware updates only as the manual describes. This editor does not send them.'],
  _test: { numbers, get, put, value, setValue, heard, ORDER, everything, receiver, SIZE },
};
