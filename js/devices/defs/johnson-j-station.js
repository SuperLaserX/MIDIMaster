// Johnson J-Station: from its user's guide (parameter numbers and values p. 12-14, controllers p. 30) and the messages that F. Laignel
// found on a unit and published (gstation-edit, jstation-controller). Facts only, no code of them is used. Documents only: fromDocs.
//
// F0 00 00 10 ch 54 <message> <version> <data> <xor of all bytes after F0> F7      ch 7E: any
// A byte goes as two: bit 7, then bits 0-6. A list has its length before it, as two such bytes, low one first.
//   60 (2) -> 61 (2) <list: changed?, 44 values, name, 0>     the program that plays, both ways
//   01 bank n -> 02 bank n <list: 44 values, name, 0>         a stored program, both ways; bank 1 user, 0 factory, n 0-29
//   11 -> 12 <list: 6 values>                                 the settings, both ways
//   7F message code                                          the answer: 0 done           22 n: a program was stored on the unit
// Controllers: value x 127 / its highest value. The guide gives 64 for the reverb decay, a unit uses 65: the editor sends the
// whole program for it and hears both. Program change 0-29 user, 30-59 factory.

import { readParam, writeParam, paramRange } from '../../core/model/memmap.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { storeKeeper } from './store-keeper.js';
import { chan } from './cc-live.js';

const ID = 'johnson-j-station', UNIT = 'J-Station', VALUES = 44, NAME = 20, HEAD = [0xf0, 0x00, 0x00, 0x10], ANY = 0x7e, COUNT = 30;
export const SIZE = VALUES + NAME;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const two = (v) => [v >> 7, v & 127], xor = (b) => b.reduce((a, x) => a ^ x, 0);
const msg = (kind, version, fixed = [], list = null) => { const m = [...HEAD, ANY, 0x54, kind, ...two(version), ...fixed.flatMap(two), ...(list ? [...two(list.length & 255), ...two(list.length >> 8), ...list.flatMap(two)] : [])]; return [...m, xor(m.slice(1)), 0xf7]; };
const nameBytes = (d) => { const t = Array.from(d.slice(VALUES, SIZE)), end = t.indexOf(0); return [...(end < 0 ? t : t.slice(0, end)), 0]; };
const listOf = (d) => [...d.slice(0, VALUES), ...nameBytes(d)];
export const M = { askNow: () => msg(0x60, 2), now: (d) => msg(0x61, 2, [], [1, ...listOf(d)]), ask: (bank, n) => msg(0x01, 1, [bank, n]), store: (n, d, bank = 1) => msg(0x02, 1, [bank, n], listOf(d)), askSettings: () => msg(0x11, 1), settings: (d) => msg(0x12, 1, [], Array.from(d)), askWho: () => msg(0x40, 1, [1]) };
const ours = (raw) => !!raw && raw.length > 10 && HEAD.every((x, i) => raw[i] === x) && raw[5] === 0x54 && raw.at(-1) === 0xf7;
function program(list) {
  if (list.length <= VALUES) return null;
  const d = new Uint8Array(SIZE); d.set(list.slice(0, VALUES));
  for (let i = 0; i < NAME && list[VALUES + i]; i++) d[VALUES + i] = list[VALUES + i];
  return d;
}
/** { kind, bank, n, data, code }, or null */
export function read(raw) {
  if (!ours(raw) || xor(Array.from(raw.slice(1, -2))) !== raw.at(-2)) return null;
  const kind = raw[6], b = raw.slice(9, -2), v = []; if (b.length % 2) return null;
  for (let i = 0; i < b.length; i += 2) v.push(((b[i] << 7) | b[i + 1]) & 255);
  const list = (at) => (v.length === at + 2 + (v[at] | (v[at + 1] << 8)) ? v.slice(at + 2) : null);
  if ([0x01, 0x02].includes(kind)) {
    const [bank, n] = v; if (bank > 1 || !(n < COUNT)) return null;
    if (kind === 0x01) return v.length === 2 ? { kind, bank, n } : null;
    const l = list(2), data = l && program(l); return data ? { kind, bank, n, data } : null;
  }
  if (kind === 0x61) { const l = list(0), data = l && program(l.slice(1)); return data ? { kind, data } : null; }
  if (kind === 0x12) { const l = list(0); return l?.length === 6 ? { kind, data: Uint8Array.from(l) } : null; }
  if (kind === 0x7f) return v.length === 2 ? { kind, n: v[0], code: v[1] } : null;
  return { kind, n: v[0] };
}
const is = (kind, bank, n) => (raw) => { const x = read(raw); return x?.kind === kind && (n === undefined || (x.bank === bank && x.n === n)); };

// ------------------------------------------------------------------ the parameters
export const MODELS = ['J Crunch', 'J Solo', 'J Clean', 'Boutique', 'Rectified', 'Brit Stack', 'Brit Class A', 'BlackFace', 'Boat Back', 'Flat Top', 'Hot Rod', 'Tweed', 'Blues', 'Fuzz', 'Modern (bass)', 'British (bass)', 'Rock (bass)', 'More A1: Hiwatt', 'More A2: Brit Master Vol', 'More A3: Brit 800', 'More A4: Band Master', 'More A5: Bass Man', 'More A6: Stella Bass', 'More A7: Concert', 'More A8: Direct'];
export const CABS = ['No cabinet', 'Brit 4x12', 'Johnson 4x12', 'Fane 4x12', 'Johnson 2x12', 'American 2x12', 'Jennings Blue 2x12', 'Tweed 1x12', 'Blonde 2x12', 'Bass 4x10 with tweeter', 'Folded Horn 1x18', 'Flexi Bass', 'Green Back 4x12', 'Mega 1516', 'Boutique 4x12', "'65 Tweed 1x12", 'Goliath 4x10', 'Ivy League 1x10', 'Bass Man 4x10'];
export const EFFECTS = ['Chorus', 'Flanger', 'Phaser', 'Tremolo', 'Rotary Speaker', 'Envelope Filter', 'Pitch/Detune'], DELAYS = ['Mono Delay', 'Analog Delay', 'Pong Delay', 'Analog Pong Delay'];
export const REVERBS = ['Club', 'Studio', 'Bathroom', 'Plate', 'Soundstage', 'Garage', 'Hall', 'Church', 'Arena', '2 Spring 7"', '2 Spring 14"', '3 Spring 14"', 'Rattle & Boing'];
const RATIOS = ['1.1:1', '1.2:1', '1.5:1', '2:1', '3:1', '4:1', '6:1', '8:1', '10:1', 'infinity:1'], FREQS = ['50 Hz', '63 Hz', '80 Hz', '100 Hz', '125 Hz', '160 Hz', '200 Hz', '250 Hz', '315 Hz', '400 Hz', '500 Hz', '630 Hz', '800 Hz', '1 kHz', '1.25 kHz', '1.6 kHz', '2 kHz', '2.5 kHz', '3.15 kHz', 'Full Range'];
const LINKS = ['No Link', 'Master Level', 'Volume Pedal', 'Gain', 'Treble', 'Mid', 'Bass', 'Amp Level', 'Effect Level', 'Effect Parameter 1', 'Effect Parameter 2', 'Effect Parameter 3', 'Delay Level', 'Delay Feedback', 'Reverb Level'];
const names = (a) => ({ options: a.map((x, i) => [i, x]), control: 'list' }), onoff = { options: [[0, 'Bypass'], [1, 'On']], control: 'switch' }, knob = (max, min = 0) => ({ min, max, control: 'knob' }), signed = (mid) => ({ format: (v) => (v > mid ? `+${v - mid}` : String(v - mid)), parse: (t) => (/^\s*[+-]?\d+/.test(t) ? Number.parseInt(t, 10) + mid : NaN) });
const isPitch = (d) => d[20] === 6, isWah = (d) => d[20] === 5;
const LATER = 'From a later OS than the guide. A unit with the first OS has models up to More A2';
const P = (offset, cc, group, label, x) => ({ key: `p${offset}`, offset, cc, group, label, ...x });
export const PARAMS = [
  P(0, 1, 'Compressor', 'On', onoff), P(1, 2, 'Compressor', 'Threshold (dB)', { ...knob(50), ...signed(50) }), P(2, 3, 'Compressor', 'Ratio', names(RATIOS)), P(3, 4, 'Compressor', 'Gain (dB)', knob(30)), P(4, 5, 'Compressor', 'Frequency', names(FREQS)),
  P(5, 8, 'Wah', 'On', onoff), P(7, 10, 'Wah', 'Heel', knob(127)), P(8, 11, 'Wah', 'Toe', knob(127)),
  P(9, 34, 'Amp', 'Model', { ...names(MODELS), help: LATER }), P(10, 35, 'Amp', 'Gain', knob(90)), P(11, 39, 'Amp', 'Treble', knob(90)), P(12, 38, 'Amp', 'Mid', knob(90)), P(13, 37, 'Amp', 'Bass', knob(90)), P(14, 36, 'Amp', 'Level', knob(90)), P(15, 66, 'Amp', 'Cabinet', names(CABS)),
  P(16, 41, 'Noise gate', 'On', onoff), P(17, 42, 'Noise gate', 'Attack', knob(10)), P(18, 43, 'Noise gate', 'Threshold', knob(99, 1)),
  P(19, 44, 'Effect', 'On', onoff), P(20, 45, 'Effect', 'Type', names(EFFECTS)), P(21, 46, 'Effect', 'Level', knob(99)),
  P(22, 47, 'Effect', 'Speed', { ...knob(99), dynamic: (d) => (isPitch(d) ? { label: 'Pitch', max: 48, ...signed(24) } : isWah(d) ? { label: 'Wah type', max: 2, control: 'number' } : {}) }),
  P(23, 48, 'Effect', 'Depth', { ...knob(99), dynamic: (d) => (isPitch(d) ? { label: 'Detune', max: 60, ...signed(30) } : {}) }),
  P(24, 49, 'Effect', 'Regeneration', { ...knob(99), dynamic: (d) => (d[20] === 0 ? { max: 40 } : d[20] > 2 ? { readOnly: true, help: 'Chorus, Flanger and Phaser only' } : {}) }), P(25, 50, 'Effect', 'Position', { options: [[0, 'Before the amp model'], [1, 'After the amp model']], control: 'list' }),
  P(26, 52, 'Delay', 'On', onoff), P(27, 53, 'Delay', 'Type', names(DELAYS)), P(28, 54, 'Delay', 'Level', knob(99)), P(29, 55, 'Delay', 'Time (100 ms)', { ...knob(30), control: 'number' }), P(30, 56, 'Delay', 'Time, fine (ms)', { ...knob(99), control: 'number' }), P(31, 57, 'Delay', 'Feedback', knob(99)),
  P(32, 59, 'Reverb', 'On', onoff), P(33, 60, 'Reverb', 'Type', names(REVERBS)), P(34, 61, 'Reverb', 'Level', knob(99)), P(35, 62, 'Reverb', 'Diffusion', knob(99)), P(36, 63, 'Reverb', 'Density', knob(99)), P(37, null, 'Reverb', 'Decay', knob(9)),
  P(38, 7, 'Volume', 'Master level', knob(127)), P(39, 68, 'Volume', 'Volume pedal', knob(127)),
  P(40, 70, 'Expression pedal', 'Moves', names(LINKS)), P(41, 71, 'Expression pedal', 'Pedal forward', knob(127)), P(42, 72, 'Expression pedal', 'Pedal back', knob(127)),
];
const HIDDEN = [[6, 'Wah type (not used)'], [43, 'Byte 43']].map(([offset, label]) => ({ key: `p${offset}`, offset, group: 'Reserved', label, min: 0, max: 255, readOnly: true, hidden: true, generator: false, send: () => null }));
const topOf = (p, d) => { const x = p.dynamic ? { ...p, ...p.dynamic(d) } : p; return paramRange(x).max; }, lowOf = (p) => paramRange(p).min;
const toCC = (p, d) => clamp(Math.round(((d[p.offset] - lowOf(p)) * 127) / (topOf(p, d) - lowOf(p))), 0, 127);
const BY_CC = new Map([...PARAMS.filter((p) => p.cc).map((p) => [p.cc, p]), ...[64, 65].map((c) => [c, PARAMS.find((p) => p.key === 'p37')])]);
/** One controller of the unit into a program, or null. */
function heard(d, cc, v) {
  const p = BY_CC.get(cc); if (!p) return null;
  const o = Uint8Array.from(d), low = lowOf(p);
  o[p.offset] = topOf(p, d) === 1 ? (v >= 64 ? 1 : 0) : low + Math.round((v * (topOf(p, d) - low)) / 127);
  return o;
}
const text = (d) => String.fromCharCode(...nameBytes(d).slice(0, -1)).trimEnd();
const putText = (d, t) => { const o = Uint8Array.from(d); o.fill(0, VALUES); [...String(t)].slice(0, NAME).forEach((c, i) => { const x = c.charCodeAt(0); o[VALUES + i] = x >= 32 && x < 127 ? x : 63; }); return o; };
export function initProgram() {
  const d = new Uint8Array(SIZE);
  for (const [at, v] of [[1, 30], [2, 3], [4, 19], [8, 127], [9, 2], [10, 30], [11, 45], [12, 45], [13, 45], [14, 60], [15, 4], [17, 3], [18, 20], [21, 50], [22, 30], [23, 50], [25, 1], [28, 30], [29, 4], [31, 30], [33, 6], [34, 30], [35, 50], [36, 50], [37, 4], [38, 127], [39, 127], [41, 127]]) d[at] = v;
  return putText(d, 'Init');
}

// ------------------------------------------------------------------ the pages
const whole = (d) => Object.assign([M.now(d)], { sendKey: 'program:all' }), slotName = (i) => `${Math.floor(i / 3)}${(i % 3) + 1}`;
const keeper = storeKeeper({ unit: `Johnson ${UNIT}`, what: 'program', keyOf: (m) => { const x = read(m); return x?.kind === 0x02 && x.bank === 1 ? x.n : null; }, ask: (n) => M.ask(1, n), answers: (n) => is(0x02, 1, n), label: (n) => `User ${slotName(n)}` });
const stored = (api, bank, i) => api.request(M.ask(bank, i), is(0x02, bank, i), (raw) => read(raw).data), bankOf = (b) => (Number(b) ? 0 : 1);
const change = (b, i, ctx) => [0xc0 | chan(ctx), COUNT * Number(b) + i];
const programPage = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, autoLoad: true, init: initProgram, cols: 3, name: text, needs: ['sysex', 'reply'],
  nameField: { length: NAME, get: text, set: putText, allow: (c) => c >= 32 && c < 127, help: 'Up to 20 letters, digits and signs. The unit shows only the number', send: (d) => whole(d) },
  params: [...PARAMS.map((p) => ({ ...p, section: 'all', ...(p.dynamic ? { dynamic: (d) => p.dynamic(d) } : {}), send: (_v, ctx, d) => (p.cc ? [[0xb0 | chan(ctx), p.cc, toCC(p, d)]] : whole(d)) })), ...HIDDEN.map((p) => ({ ...p, section: 'all' }))],
  sections: [{ key: 'all', label: 'Program' }],
  layout: ['Amp', 'Compressor', 'Wah', 'Noise gate', 'Effect', 'Delay', 'Reverb', 'Volume', 'Expression pedal', 'Reserved'].map((group) => ({ group })),
  note: 'What plays now: changes are heard at once, and the page follows the knobs of the unit. Store keeps them in a user program.',
  request: M.askNow, match: is(0x61), decode: (raw) => read(raw).data,
  sendAll: { label: `Send to the ${UNIT}`, title: 'The program that plays (heard at once, not stored)', memory: false, build: (d) => whole(d) },
  toSyx: (d) => M.now(d), fromSyx: (msgs) => { const m = msgs.find((x) => [0x61, 0x02].includes(read(x)?.kind)); return m ? read(m).data : null; },
  receive: (raw, d, ctx) => {
    if ((raw[0] & 0xf0) === 0xc0 && (raw[0] & 15) === chan(ctx)) { ctx?.loaded?.delete?.('program'); return null; } // another program was selected there
    if (raw[0] === 0xf0) return read(raw)?.kind === 0x61 ? read(raw).data : null;
    return (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === chan(ctx) && d ? heard(d, raw[1], raw[2]) : null;
  },
  actions: [
    { label: 'Init', title: 'A plain sound to start from (not sent until you change something or press Send)', run: (api) => api.setData(initProgram()) },
    { label: 'Undo all', title: 'The unit loads its stored program again', needs: ['sysex', 'reply'], run: async (api) => { await api.g.client.send(Uint8Array.from(msg(0x20, 1))); api.g.setObjectData?.('program', await api.request(M.askNow(), is(0x61), (raw) => read(raw).data), { fromUnit: true }); return false; } },
    keeper.putBack,
  ],
  slots: {
    label: 'Programs', banks: [[0, 'User 01 to 93'], [1, 'Factory 01 to 93']], count: () => COUNT, slotLabel: (_b, i) => slotName(i), name: text, needs: ['sysex', 'reply'], recallNeeds: 'pc', storeNeeds: ['sysex', 'reply'], writable: (b) => Number(b) === 0,
    recall: (b, i, ctx) => [change(b, i, ctx)],
    fetch: async (api, b, i) => { const d = await stored(api, bankOf(b), i); api.send([change(b, i, api.ctx)]); return d; },
    fetchName: (api, b, i) => stored(api, bankOf(b), i).then(text),
    store: (b, i, ctx, d) => (Number(b) ? [] : [M.store(i, d), change(0, i, ctx)]),
    stored: async (api, _b, i, d) => { const now = await stored(api, 1, i); return listOf(now).every((x, k) => x === listOf(d)[k]); },
  },
  toCommon, fromCommon,
};
const SETTINGS = [['Output', 'Stereo', { options: [[0, 'Mono'], [1, 'Stereo']], control: 'list' }], ['Output', 'Digital output without effects', { options: [[0, 'Off'], [1, 'On']], control: 'switch' }], ['Output', 'Digital output level', { min: 0, max: 24, control: 'number' }], ['Output', 'Cabinets', { options: [[0, 'Off in all programs'], [1, 'On']], control: 'list' }], ['MIDI', 'Loop back', { options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'On: what comes in at MIDI IN also goes out again' }], ['MIDI', 'Channel', { min: 0, max: 255, control: 'number', readOnly: true, format: (v) => (v < 16 ? String(v + 1) : 'All'), help: 'Set it on the unit: the connection depends on it' }]]
  .map(([group, label, x], i) => ({ key: `s${i}`, offset: i, group, label, ...x, send: (_v, _ctx, d) => (x.readOnly ? null : Object.assign([M.settings(d)], { sendKey: 'settings' })) }));
const settings = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: 6, autoLoad: true, mainlib: false, generator: false, init: () => Uint8Array.of(1, 0, 24, 1, 0, 0), cols: 2, name: () => '', needs: ['sysex', 'reply'], params: SETTINGS,
  layout: [{ group: 'Output' }, { group: 'MIDI' }], note: 'Changes work at once for all programs.',
  request: M.askSettings, match: is(0x12), decode: (raw) => read(raw).data,
  sendAll: { label: `Send to the ${UNIT}`, title: 'All settings', memory: true, build: (d) => [M.settings(d)] },
  toSyx: (d) => M.settings(d), fromSyx: (msgs) => { const m = msgs.find(is(0x12)); return m ? read(m).data : null; }, receive: (raw) => (read(raw)?.kind === 0x12 ? read(raw).data : null),
};

// ------------------------------------------------------------------ translator: effects of the shared model
const SECONDS = [0.05, 0.03, 0.04, 0.08, 0.08, 0.05, 0.12, 0.2, 0.25, 0.08, 0.1, 0.1, 0.1]; // of 25 s; our estimates
function toCommon(d) {
  const e = {}, u = (i, top) => d[i] / top;
  e.distortion = { type: MODELS[d[9]] ?? 'Amp', drive: u(10, 90), level: u(14, 90) };
  if (d[0]) e.compressor = { type: 'Compressor', threshold: u(1, 50), level: 1 };
  if (d[5]) e.wah = { type: 'Pedal wah', level: 1 }; else if (d[19] && d[20] === 5) e.wah = { type: 'Auto wah', level: u(21, 99) };
  if (d[19] && d[20] !== 5) e.modulation = { type: EFFECTS[d[20]] ?? 'Chorus', level: u(21, 99), ...(isPitch(d) ? {} : { rate: u(22, 99), depth: u(23, 99) }) };
  if (d[26]) e.delay = { type: DELAYS[d[27]] ?? DELAYS[0], time: Math.min(1, (100 * d[29] + d[30]) / 3099), feedback: u(31, 99), level: u(28, 99) };
  if (d[32]) e.reverb = { type: REVERBS[d[33]] ?? 'Hall', time: SECONDS[d[33]] ?? 0.1, level: u(34, 99) };
  return { model: 1, kind: 'effect', name: text(d), effects: e, extra: { family: ID, model: ID, data: Array.from(d), match: hashBytes(d) } };
}
const live = (e) => e && (e.level ?? 1) > 0, plain = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra, fx = c?.effects || {}, mod = [fx.modulation, fx.chorus].find(live);
  if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  let d = initProgram(); const up = (i, v, top) => { d[i] = clamp(Math.round((v ?? 0.5) * top), 0, top); };
  if (![fx.distortion, fx.compressor, fx.wah, fx.delay, fx.reverb, mod].some(live)) { r.dropped.push('No effect in the source sound: the program keeps its settings'); return { data: base ? Uint8Array.from(base) : d, report: tidy(r) }; }
  if (c.name) { d = putText(d, c.name); r.mapped.push('Name'); }
  if (live(fx.distortion)) {
    const t = fx.distortion.type, drive = fx.distortion.drive ?? 0.5, same = MODELS.findIndex((m) => plain(m) === plain(t));
    d[9] = same >= 0 ? same : /FUZZ/i.test(t || '') ? 13 : /METAL|HIGH|HEAVY/i.test(t || '') || drive > 0.75 ? 4 : drive > 0.35 ? 5 : 7; up(10, drive, 90); if (fx.distortion.level !== undefined) up(14, fx.distortion.level, 90); r.approximated.push(`Distortion → ${MODELS[d[9]]}`);
  }
  if (live(fx.compressor)) { d[0] = 1; up(1, fx.compressor.threshold, 50); r.mapped.push('Compressor'); }
  if (mod) {
    const t = String(mod.type || '').toUpperCase(), same = EFFECTS.findIndex((m) => plain(m) === plain(t)), k = same >= 0 ? same : /FLANG/.test(t) ? 1 : /PHAS|VIBE/.test(t) ? 2 : /TREM|PAN/.test(t) ? 3 : /ROT|LESL/.test(t) ? 4 : /PITCH|DETUNE|HARMON/.test(t) ? 6 : 0;
    d[19] = 1; d[20] = k; up(21, mod.level, 99); if (k === 6) { d[22] = 24; d[23] = 36; } else { up(22, mod.rate, 99); up(23, mod.depth, 99); } r.approximated.push(`Modulation → ${EFFECTS[k]}`);
  }
  if (live(fx.wah)) { if (/AUTO|ENV|TOUCH/i.test(fx.wah.type || '') && !mod) { d[19] = 1; d[20] = 5; d[22] = 1; } else d[5] = 1; r.approximated.push('Wah'); }
  if (live(fx.delay)) { const t = fx.delay.type || '', ms = clamp(Math.round((fx.delay.time ?? 0.1) * 3099), 1, 3099), an = /ANALOG|TAPE/i.test(t) ? 1 : 0; d[26] = 1; d[27] = (/PONG|PAN/i.test(t) ? 2 : 0) + an; d[29] = Math.floor(ms / 100); d[30] = Math.max(1, ms % 100); up(31, fx.delay.feedback ?? 0.3, 99); up(28, fx.delay.level, 99); r.mapped.push('Delay'); }
  if (live(fx.reverb)) { const t = plain(fx.reverb.type), same = REVERBS.findIndex((m) => plain(m) === t), s = fx.reverb.time ?? 0.12; d[32] = 1; d[33] = same >= 0 ? same : /SPRING/.test(t) ? 10 : /PLATE/.test(t) ? 3 : /ROOM/.test(t) ? 1 : [1, 0, 4, 6, 7, 8].reduce((b, i) => (Math.abs(SECONDS[i] - s) < Math.abs(SECONDS[b] - s) ? i : b)); up(34, fx.reverb.level, 99); r.mapped.push('Reverb'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the demo unit
function simulate() {
  const make = (i, t, n = i) => { const d = initProgram(); d[9] = i % 19; d[19] = i % 2; d[20] = i % 7; d[22] = i % 7 === 5 ? 1 : 24; d[23] = 30; d[26] = i % 3 === 0 ? 1 : 0; return putText(d, `${t} ${slotName(n)}`); };
  const st = { banks: [range(COUNT).map((i) => make(i, 'Factory')), range(COUNT).map((i) => make((i * 7) % COUNT, 'User', i))], bank: 1, n: 0, settings: Uint8Array.of(1, 0, 24, 1, 0, 0) };
  st.edit = Uint8Array.from(st.banks[1][0]);
  const load = () => { st.edit = Uint8Array.from(st.banks[st.bank][st.n]); }, done = (k) => [msg(0x7f, 1, [k, 0])];
  return { state: st, handle(raw) {
    const s = raw[0] & 0xf0;
    if (s === 0xc0 && raw[1] < 2 * COUNT) { st.bank = raw[1] < COUNT ? 1 : 0; st.n = raw[1] % COUNT; load(); return []; }
    if (s === 0xb0) { st.edit = heard(st.edit, raw[1], raw[2]) ?? st.edit; return []; }
    const m = read(raw); if (!m) return ours(raw) ? [msg(0x7f, 1, [raw[6], 3])] : [];
    switch (m.kind) {
      case 0x60: return [M.now(st.edit)];
      case 0x61: st.edit = m.data; return done(0x61);
      case 0x01: return [M.store(m.n, st.banks[m.bank][m.n], m.bank)];
      case 0x02: if (m.bank !== 1) return [msg(0x7f, 1, [2, 8])]; st.banks[1][m.n] = m.data; return done(0x02);
      case 0x11: return [M.settings(st.settings)];
      case 0x12: st.settings = m.data; return done(0x12);
      case 0x20: load(); return done(0x20);
      default: return [];
    }
  } };
}

// ------------------------------------------------------------------ the definition
const WORDS = { 0x60: 'question: the program that plays', 0x61: 'the program that plays', 0x11: 'question: settings', 0x12: 'settings', 0x7f: 'answer', 0x20: 'load the stored program again', 0x22: 'a program was stored', 0x23: 'a setting was changed', 0x24: 'question: all programs', 0x25: 'all programs follow', 0x26: 'end of all programs', 0x40: 'question: which unit', 0x41: 'which unit', 0x70: 'a program from the panel', 0x71: 'all programs from the panel' };
const label = (x) => (x.kind === 0x01 || x.kind === 0x02 ? `${x.kind === 1 ? 'question: ' : ''}${x.bank ? 'User' : 'Factory'} ${slotName(x.n)}` : WORDS[x.kind] ?? 'message');
const SENT = [0x01, 0x11, 0x12, 0x20, 0x24, 0x40, 0x60, 0x61];
export default {
  coverage: 'Edits every setting of a program, follows the knobs of the unit, stores the 30 user programs with their names, reads the factory programs and edits the settings of the unit. Built from the user\'s guide and from messages that an owner published, not checked by us on hardware.',
  fromDocs: true, deviceId: false, identity: false, sysex: { manufacturer: [0x00, 0x00, 0x10], model: 0x54 },
  credits: { text: 'François Laignel found and published the messages of the J-Station. Thanks.', link: 'jstation-controller', href: 'https://github.com/fengalin/jstation-controller' },
  unitSetup: [
    { name: 'J8/MIDI In switch', value: 'MIDI In', where: 'Rear panel', need: 'everything.', required: true, more: 'Set it before you connect the cable: the other position puts power for the foot controller on the socket and can damage MIDI equipment.' },
    { name: 'MIDI channel (Ch)', value: 'the channel on this page', where: 'Shift, Tuner/Utility, then Tap-It until Ch shows', need: 'changes of single settings in both directions.' },
    { name: 'MIDI Loop Back (Lb)', value: 'Off', where: 'Shift, Tuner/Utility, then Tap-It until Lb shows', need: 'reading without echoes.' },
  ],
  recognise: (raw) => read(raw) !== null, isOwn: ours, isRequest: (raw) => [0x01, 0x11, 0x24, 0x40, 0x60].includes(read(raw)?.kind),
  describe: (raw) => { const x = read(raw); return x ? `${UNIT} ${label(x)}` : null; },
  skipOnSend: (raw) => { if (!ours(raw)) return null; const x = read(raw); return x && (SENT.includes(x.kind) || (x.kind === 0x02 && x.bank === 1)) ? null : x?.kind === 0x02 ? 'factory programs cannot be replaced' : 'it is no program and no request'; },
  gapAfter: (b) => (b[0] === 0xf0 ? { 0x02: 250, 0x61: 100, 0x12: 150, 0x20: 100 }[b[6]] ?? 0 : (b[0] & 0xf0) === 0xc0 ? 100 : 0),
  beforeWrite: keeper.beforeWrite, simulate,
  libraryItems: (msgs) => msgs.map((m, i) => { const x = read(m); return !x?.data ? null : x.kind === 0x12 ? { key: String(i), label: 'Settings', msgs: [m], name: 'Settings', object: 'settings', data: x.data } : { key: String(i), label: label(x), msgs: [m], name: text(x.data), object: 'program', data: x.data }; }).filter(Boolean),
  objects: [programPage, settings],
  requests: [{ label: 'The program that plays', bytes: () => M.askNow() }, { label: 'Settings', bytes: () => M.askSettings() }],
  fullDump: [
    ...range(COUNT).map((n) => ({ label: `User ${slotName(n)}`, entry: 'User programs', group: 'User programs', bytes: () => M.ask(1, n), expect: 1, timeout: 2000, seconds: 0.2, accept: is(0x02, 1, n) })),
    { label: 'Settings', entry: 'Settings', group: 'Settings', bytes: () => M.askSettings(), expect: 1, timeout: 2000, seconds: 0.1, accept: is(0x12) },
  ],
  midiNotes: ['Program Change 0-29 selects a user program, 30-59 a factory program.', 'The controllers are listed in the user\'s guide, page 30.'],
  _test: { toCC, heard, listOf, msg },
};
