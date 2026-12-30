// Clavia Nord Wave 2, OS 1.24. The unit has no System Exclusive for its sounds: every setting of a layer is a control change, both ways, and its
// menu "MIDI CC Dump" sends all of them. The numbers, the way they are calculated and the words come from its own program (docs/devices/clavia-nordwave2.md).
import { LAYER, PROGRAM, CLOCK, SHOW, division, valueOf, ccOf } from './clavia-nordwave2-data.js';
import { layerToCommon, layerFromCommon } from './clavia-nordwave2-translate.js';

const NAME = 'Nord Wave 2', chOf = (ctx) => (ctx?.channel ?? 0) & 15, range = (n) => Array.from({ length: n }, (_, i) => i);
const LIVE = 5, PROGRAMS = 400, MSB = { program: 0, osc: 2, live: 6 };
/** Programs as the display writes them: bank A to P, then page 1 to 5 and program 1 to 5. */
export const placeOf = (i) => `${String.fromCharCode(65 + Math.floor(i / 25))}:${Math.floor((i % 25) / 5) + 1}${(i % 5) + 1}`;

/** Data: one byte a setting (its value counted from its lowest), then the page's own places. */
const tableOf = (rows) => ({ rows, at: Object.fromEntries(rows.map((r, i) => [r.key, i])), byCc: new Map(rows.map((r, i) => [r.cc, i])) });
const L = tableOf(LAYER), P = tableOf(PROGRAM);
const TO = LAYER.length, CATEGORY = TO + 1, WAVEFORM = TO + 2, L_MSB = TO + 3, L_LSB = TO + 4, L_SIZE = TO + 5;
const PLACE = PROGRAM.length, P_MSB = PLACE + 2, P_LSB = PLACE + 3, WHEEL = PLACE + 4, P_SIZE = PLACE + 9;
const cc = (ch, n, v) => [0xb0 | ch, n, v], pick = (ch, msb, lsb, n) => [cc(ch, 0, msb), cc(ch, 32, lsb), [0xc0 | ch, n]];
const message = (t, i, d, ch) => cc(ch, t.rows[i].cc, ccOf(t.rows[i], d[i] + t.rows[i].lo));

const typed = (t) => { const m = /-?\d+(\.\d+)?/.exec(String(t).replace('−', '-').replace(',', '.')); return m ? Number(m[0]) : null; };
/** What the user types goes to the nearest value whose text it is: 440 Hz, 1.2 s, -3.5. */
function reader(texts) {
  const size = (t) => { const n = typed(t); return n === null ? null : /kHz/i.test(t) || /\d\s*s$/i.test(t) ? n * 1000 : n; }, sizes = texts.map(size);
  return (t) => { const same = texts.findIndex((x) => x.toLowerCase() === String(t).trim().toLowerCase()); if (same >= 0) return same; const n = size(t); if (n === null) return null; let best = 0; sizes.forEach((x, i) => { if (x !== null && Math.abs(x - n) < Math.abs((sizes[best] ?? Infinity) - n)) best = i; }); return best; };
}
/** The knob of a rate: a time or speed, or a part of a bar with the Master Clock. */
const shown = (r, v, d) => (r.clock && d?.[L.at[r.clock]] ? division(CLOCK[{ arpRate: 'arp', lfoRate: 'lfo', fxRate: 'fx', dlyRate: 'delay' }[r.key]], v) : SHOW[r.show](v + r.lo));

function paramOf(r, i, section) {
  const base = { key: r.key, label: r.label, group: r.group, section, offset: i, help: [r.help, `Control change ${r.cc}`].filter(Boolean).join('. '), ...(r.relayout ? { relayout: true } : {}) };
  if (r.options) return { ...base, options: r.options.map((t, v) => [v, t]), control: r.options.length === 2 && r.options[1] === 'On' ? 'switch' : 'list', ...(r.arpOnly ? { dynamic: (d) => ({ hidden: d[L.at.arpMode] === 2 }) } : {}) };
  const span = r.hi - r.lo, own = range(span + 1).map((v) => SHOW[r.show](v + r.lo)), texts = { format: (v) => own[v], parse: reader(own) };
  const p = { ...base, min: 0, max: span, control: r.show === 'signed' ? 'number' : 'knob', ...texts, ...(r.show === 'signed' ? { control: 'list', options: own.map((t, v) => [v, t]) } : {}) };
  if (r.clock) { const parts = range(128).map((v) => division(CLOCK[{ arpRate: 'arp', lfoRate: 'lfo', fxRate: 'fx', dlyRate: 'delay' }[r.key]], v)), clocked = { format: (v) => parts[v], parse: (t) => { const n = parts.findIndex((x) => x.toLowerCase() === String(t).trim().toLowerCase()); return n < 0 ? null : n; } }; p.dynamic = (d) => (d[L.at[r.clock]] ? clocked : texts); }
  if (r.eq !== undefined) p.dynamic = (d) => ({ hidden: d[L.at.eqType] !== r.eq });
  if (r.release) p.dynamic = (d) => ({ label: d[L.at.modAr] ? 'Release' : 'Decay' });
  if (r.key === 'arpRange') p.dynamic = (d) => (d[L.at.arpMode] === 2 ? { label: 'Gate Envelope', format: SHOW.ten, parse: reader(range(128).map(SHOW.ten)) } : { label: 'Range', ...texts });
  return p;
}
const SECTION = { Oscillator: 'osc', 'Osc Mod Envelope': 'osc', Voice: 'osc', Vibrato: 'osc', Filter: 'filter', 'Filter Envelope': 'filter', 'Amp Envelope': 'filter', LFO: 'mod', 'Arpeggiator / Gate': 'mod', Effects: 'fx', 'EQ / Drive': 'fx', Delay: 'fx', Reverb: 'fx' };
const groups = (rows, sectionOf) => [...new Set(rows.map((r) => r.group))].map((group) => ({ group, section: sectionOf(group) }));
const startOf = (rows, size) => { const d = new Uint8Array(size); rows.forEach((r, i) => { d[i] = r.start - r.lo; }); return d; };
const change = (d, sets) => { let o = null; for (const [at, v] of sets) if (d[at] !== v) { o ??= Uint8Array.from(d); o[at] = v; } return o; };

/** The channels a layer page listens to: the chosen one, and the layer's own. */
const target = (d, ctx) => (d[TO] ? d[TO] - 1 : chOf(ctx));
const layerInit = () => startOf(LAYER, L_SIZE);
const extra = { control: 'list', noRandom: true, generator: false };
const oscillator = (d, ctx) => (d[CATEGORY] && d[WAVEFORM] ? pick(target(d, ctx), MSB.osc, d[CATEGORY] - 1, d[WAVEFORM] - 1) : []);
const layer = {
  key: 'layer', page: 'Layer', icon: '◆', label: 'Layer', size: L_SIZE, cols: 4, needs: 'cc', init: layerInit, name: () => '', category: () => 'none',
  params: [
    { ...extra, key: 'to', label: 'Layer', group: 'Edits', section: 'osc', offset: TO, options: [[0, 'The layer in focus'], ...range(16).map((i) => [i + 1, `The layer on channel ${i + 1}`])], help: 'In focus: the changes go on the Global Channel. Or choose the MIDI Layer Channel that you gave to a layer on the unit' },
    ...LAYER.map((r, i) => paramOf(r, i, SECTION[r.group])),
    { ...extra, key: 'category', label: 'Category', group: 'Waveform', section: 'osc', offset: CATEGORY, options: [[0, '-'], ...range(100).map((i) => [i + 1, String(i + 1)])], send: (_v, ctx, d) => oscillator(d, ctx), help: 'By number: the unit does not send the names' },
    { ...extra, key: 'waveform', label: 'Number', group: 'Waveform', section: 'osc', offset: WAVEFORM, options: [[0, '-'], ...range(128).map((i) => [i + 1, String(i + 1)])], send: (_v, ctx, d) => oscillator(d, ctx), help: 'Place in the category' },
  ],
  layout: [{ group: 'Edits', section: 'osc' }, { group: 'Waveform', section: 'osc' }, ...groups(LAYER, (g) => SECTION[g])],
  sections: [{ key: 'osc', label: 'Oscillator' }, { key: 'filter', label: 'Filter, amp' }, { key: 'mod', label: 'LFO, arpeggiator' }, { key: 'fx', label: 'Effects' }],
  groupInfo: { Waveform: { note: 'Choose both. PC-SEL must be Extended.' } },
  note: 'To get a layer of the unit: SHIFT + MIDI (Program 3), MIDI CC Dump, choose the layer, Dump. Store on the unit.',
  sendParam: (p, _v, d, ctx) => (p.offset < TO ? [message(L, p.offset, d, target(d, ctx))] : []),
  receive: (raw, d, ctx) => {
    const s = raw[0] & 0xf0, ch = raw[0] & 15; if ((s !== 0xb0 && s !== 0xc0) || (ch !== chOf(ctx) && ch !== target(d, ctx))) return null;
    if (s === 0xc0) return d[L_MSB] === MSB.osc && d[L_LSB] < 100 ? change(d, [[CATEGORY, d[L_LSB] + 1], [WAVEFORM, raw[1] + 1]]) : null;
    if (raw[1] === 0) return change(d, [[L_MSB, raw[2]]]); if (raw[1] === 32) return change(d, [[L_LSB, raw[2]]]);
    const i = L.byCc.get(raw[1]); return i === undefined ? null : change(d, [[i, valueOf(LAYER[i], raw[2]) - LAYER[i].lo]]);
  },
  sendAll: { label: 'Send', title: 'All settings of this page to the layer. Nothing is stored', memory: false, build: (d, ctx) => LAYER.map((_r, i) => message(L, i, d, target(d, ctx))) }, toSyx: null,
  toCommon: (d) => layerToCommon(d, L.at), fromCommon: (c) => layerFromCommon(c, layerInit, L.at),
  actions: [{ label: 'Init', title: 'The start values of the unit. Nothing is sent before you change something or press Send', run: (api) => api.setData(layerInit()) }],
};

// ------------------------------------------------------------------ the whole program: which one, layer levels, pedals
const PEDALS = [[1, 'wheel', 'Modulation Wheel', 0], [11, 'pedal', 'Control Pedal', 127], [7, 'volume', 'Volume', 127], [10, 'pan', 'Pan', 64], [64, 'sustain', 'Sustain Pedal', 0]].map(([n, key, label, start], i) => ({ cc: n, key, label, start, at: WHEEL + i }));
const programInit = () => { const d = startOf(PROGRAM, P_SIZE); for (const p of PEDALS) d[p.at] = p.start; return d; };
const placeNumber = (d) => d[PLACE] | (d[PLACE + 1] << 8);
/** 1 to 400: programs; 401 to 405: Live 1 to 5; 0: none chosen here. */
const recall = (n, ch) => (n < 1 || n > PROGRAMS + LIVE ? [] : n > PROGRAMS ? pick(ch, MSB.live, 0, n - PROGRAMS - 1) : pick(ch, MSB.program, Math.floor((n - 1) / 125), (n - 1) % 125));
const program = {
  key: 'program', page: 'Program', icon: '♬', label: 'Program', size: P_SIZE, cols: 4, needs: 'cc', init: programInit, name: () => '', mainlib: false, generator: false,
  params: [
    { ...extra, key: 'program', label: 'Program', group: 'Program', section: 'program', offset: PLACE, bytes: 2, options: [[0, '-'], ...range(PROGRAMS).map((i) => [i + 1, placeOf(i)]), ...range(LIVE).map((i) => [PROGRAMS + i + 1, `Live ${i + 1}`])], get: placeNumber, set: (d, v) => { d[PLACE] = v & 255; d[PLACE + 1] = v >> 8; }, send: (_v, ctx, d) => recall(placeNumber(d), chOf(ctx)), help: 'What you changed on the unit and did not store is lost' },
    ...PROGRAM.map((r, i) => paramOf(r, i, 'program')),
    ...PEDALS.map((p) => ({ key: p.key, label: p.label, group: 'Pedals and wheel', section: 'program', offset: p.at, noRandom: true, help: `Control change ${p.cc}`, ...(p.cc === 64 ? { options: [[0, 'Off'], [127, 'On']], control: 'switch' } : { min: 0, max: 127, control: 'knob', ...(p.cc === 10 ? { format: (v) => (v === 64 ? 'Center' : v < 64 ? `L ${64 - v}` : `R ${v - 64}`), parse: (t) => { const n = typed(t); return n === null ? (/c/i.test(t) ? 64 : null) : Math.max(0, Math.min(127, 64 + (/^\s*l/i.test(t) ? -n : n))); } } : {}) }) })),
  ],
  layout: [{ group: 'Program' }, ...groups(PROGRAM, () => 'program'), { group: 'Pedals and wheel' }], sections: [{ key: 'program', label: 'Program' }],
  note: 'After a change of the program, these pages do not show it: use MIDI CC Dump on the unit.',
  sendParam: (p, _v, d, ctx) => (p.offset < PROGRAM.length ? [message(P, p.offset, d, chOf(ctx))] : p.offset >= WHEEL ? [cc(chOf(ctx), PEDALS[p.offset - WHEEL].cc, d[p.offset])] : []),
  receive: (raw, d, ctx) => {
    const s = raw[0] & 0xf0; if ((raw[0] & 15) !== chOf(ctx) || (s !== 0xb0 && s !== 0xc0)) return null;
    if (s === 0xc0) { const [m, l] = [d[P_MSB], d[P_LSB]], n = m === MSB.live && !l && raw[1] < LIVE ? PROGRAMS + 1 + raw[1] : m === MSB.program && raw[1] < 125 && l * 125 + raw[1] < PROGRAMS ? l * 125 + raw[1] + 1 : 0; return n ? change(d, [[PLACE, n & 255], [PLACE + 1, n >> 8]]) : null; }
    if (raw[1] === 0) return change(d, [[P_MSB, raw[2]]]); if (raw[1] === 32) return change(d, [[P_LSB, raw[2]]]);
    const own = PEDALS.find((p) => p.cc === raw[1]); if (own) return change(d, [[own.at, own.cc === 64 ? (raw[2] > 63 ? 127 : 0) : raw[2]]]);
    const i = P.byCc.get(raw[1]); return i === undefined ? null : change(d, [[i, valueOf(PROGRAM[i], raw[2]) - PROGRAM[i].lo]]);
  },
  toSyx: null, actions: [{ label: 'Notes off', title: 'Ends all notes', run: (api) => api.send([64, 123].map((n) => cc(chOf(api.ctx), n, 0))) }],
};

const objects = [layer, program], MENU = 'SHIFT + MIDI (Program 3)';
const words = new Map([...LAYER.map((r) => [r.cc, r]), ...PROGRAM.map((r) => [r.cc, r])]);
export default {
  id: 'clavia-nordwave2', name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch', 'pressure'], note: 'The unit takes and sends its settings as control changes on both connections.' }),
  linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
  objects,
  simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: Object.fromEntries(objects.map((x) => [x.key, x.init()])), sysex: 0 }; return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; for (const x of objects) state.data[x.key] = x.receive(b, state.data[x.key], ctx) ?? state.data[x.key]; return []; } }; },
  describe: (raw) => { const r = (raw?.[0] & 0xf0) === 0xb0 && words.get(raw[1]); if (!r) return null; const v = valueOf(r, raw[2]); return `${r.group} ${r.label}: ${r.options ? r.options[v] : SHOW[r.show](v)}`; },
  unitSetup: [
    { name: 'MIDI Global Channel', value: 'The channel chosen here', where: MENU, need: 'everything here.', required: true },
    { name: 'CC', value: 'Send & Receive', where: MENU, need: 'every setting, both ways.', required: true },
    { name: 'PC', value: 'Send & Receive', where: MENU, need: 'choosing programs.' }, { name: 'PC-SEL', value: 'Extended', where: MENU, need: 'Live programs and waveforms.' },
    { name: 'MIDI Layer A / B / C / D Channel', value: 'One channel each', where: MENU, need: 'editing a layer that is not in focus.' },
  ],
  coverage: 'Every setting of a layer and of the program that has a control change, live, both ways, with the words of the unit. Programs, Live programs and waveforms by number. Not by MIDI: names, storing, reading memories, morphs, splits, groups, arpeggiator patterns and menus.',
  midiNotes: [
    'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'MIDI CC Dump on the unit sends every setting of one layer: the Layer page takes it.',
    'Osc Mod Envelope: control change 46 is the AR mode and 47 is Velocity. The manual has them the other way round.', 'EQ Frequency and Gain are control changes 107 and 103. The manual does not list them.',
  ],
  _test: { layerInit, programInit, L, P, recall },
};
