// Grey Matter Response E! (1987, a board inside the first DX7): from its MIDI implementation (the maker's text, 1998 mail) and its
// owner's manual (docs/devices/yamaha-dx7-response-e.md). A switch of the DX7's Connect page (def.connectOptions, `reopen`) opens
// the DX7 with these pages added (def.variant). Without it the DX7 editor is as it was.
//   F0 12 0n 00 <module> <bank> <format> <data> [checksum] F7   (checksum: bulk data only, counted as Yamaha does)
//   bulk     00 one voice (256)  01 32 voices with function data (8192)  02 one scale (512)  03 16 scales (8192)  04 patch map and keyboard presets (512)
//   request  10 to 14, the same numbers + 10H, no data
//   setting  40 function  41 MIDI and keyboard  42 one note of the scale  43 load a keyboard preset
// The maker calls the voice data "cryptic" and does not describe it: banks are copied whole. It gives no names to the numbers of
// the velocity curves, the key modes and the bits of the filters, so the pages show the numbers.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { storeKeeper } from './store-keeper.js';
import { waitForMessage, BANK_KEY } from './yamaha-dx.js';
import { parseBulk as yamahaBulk } from './yamaha-dx-sysex.js';

export const RESPONSE = 'responseE';
export const OPTION = {
  key: RESPONSE, label: 'Response E! installed', default: false, reopen: true,
  line: 'For a DX7 with the Grey Matter Response E! board.',
  more: 'Adds pages for its function settings, patch map, keyboard presets, scales and ten voice banks. Built from its documents, not checked on a DX7.',
};
const range = (n) => Array.from({ length: n }, (_, i) => i), ch = (ctx) => (ctx?.channel ?? 0) & 15, two = (n) => String(n).padStart(2, '0');
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 2}`; // as the DX7 counts: 60 = C3
const BLOCK = { 0: 256, 1: 8192, 2: 512, 3: 8192, 4: 512 }, WHAT = ['one voice', '32 voices', 'one scale', '16 scales', 'the patch map and keyboard presets'];
export const BANK_NAMES = [...range(8).map((i) => `Preset library ${i + 1}`), 'Cartridge', ...range(10).map((i) => `Internal ${i}`)], INTERNAL = 9;

// ------------------------------------------------------------------ messages
const MODULE = 0, head = (ctx, format, bank = 0) => [0xf0, 0x12, ch(ctx), 0, MODULE, bank, format];
const checksum = (d) => (128 - (d.reduce((a, x) => a + x, 0) & 127)) & 127;
export const bulk = (ctx, format, data, bank = 0) => { const d = Array.from(data); return [...head(ctx, format, bank), ...d, checksum(d), 0xf7]; };
export const request = (ctx, format, bank = 0) => [...head(ctx, 0x10 + format, bank), 0xf7];
const setting = (ctx, format, data) => [...head(ctx, format), ...data, 0xf7];
/** {format, bank, data, ok} of a message of the board, or null. kind: 'bulk', 'request' or 'setting'. */
export function parse(m) {
  if (m?.[0] !== 0xf0 || m[1] !== 0x12 || m[3] !== 0 || m.at(-1) !== 0xf7 || m.length < 8) return null;
  const format = m[6], base = { channel: m[2], module: m[4], bank: m[5], format };
  if (format in BLOCK) { const data = Uint8Array.from(m.slice(7, -2)); return data.length === BLOCK[format] ? { ...base, kind: 'bulk', data, ok: checksum(Array.from(data)) === m.at(-2) } : null; }
  if (format >= 0x10 && format <= 0x14) return m.length === 8 ? { ...base, kind: 'request', format: format - 16 } : null;
  return format >= 0x40 && format <= 0x43 ? { ...base, kind: 'setting', data: Uint8Array.from(m.slice(7, -1)) } : null;
}
const isBlock = (format, bank = null) => (raw) => { const p = parse(raw); return p?.kind === 'bulk' && p.format === format && (bank === null || p.bank === bank); };
const good = (raw) => { const p = parse(raw); if (!p.ok) throw new Error('The data came damaged (wrong checksum). Read it again.'); return p.data; };
const ask = (api, format, bank = null) => api.request(request(api.ctx, format, bank ?? 0), isBlock(format, bank), good);

// ------------------------------------------------------------------ function settings (format 40): six groups, each sent whole
const num = (label, max, x = {}) => ({ label, max, ...x }), key7 = { control: 'list', options: range(128).map((n) => [n, `${noteName(n)} (${n})`]) }, list = (n, f = (i) => String(i)) => ({ control: 'list', options: range(n).map((i) => [i, f(i)]) });
const CURVE = { ...list(8), help: 'By number. The DX7 shows the name: LIN1, LIN2, EXP1 to EXP4. LIN1 is the original curve' }, SHIFT = { help: 'By number. The DX7 shows plus (towards the high limit) or minus (towards the low limit)' };
const FUNCTION = [
  ['Volume', [num('DX volume', 7), num('MIDI volume', 7)]],
  ['Patch output', [num('Main patch', 127), num('Aux patch', 127)]],
  ['Velocity', [num('DX curve', 7, CURVE), num('MIDI curve', 7, CURVE), num('DX low limit', 127), num('DX high limit', 127, { def: 127 }), num('MIDI low limit', 127), num('MIDI high limit', 127, { def: 127 }), num('DX shift', 31, SHIFT), num('MIDI shift', 31, SHIFT)]],
  ['Keys', [num('Key assign mode', 4, { ...list(5), help: 'By number. The DX7 shows the name: NORMAL, ROLLING, FLOT HI, TRK HI, LCL OFF' }), num('MIDI out channel', 15, list(16, (i) => String(i + 1)))]],
  ['Pitch and timbre', [num('MIDI transpose', 63, { help: 'By number. The DX7 shows the interval' }), num('Timbre', 63, { def: 63, help: 'Level of the modulators: 63 is the full sound of the voice' })]],
  ['Key limits', [num('DX lowest key', 127, key7), num('DX highest key', 127, { ...key7, def: 127 }), num('MIDI lowest key', 127, key7), num('MIDI highest key', 127, { ...key7, def: 127 })]],
];
let next = 0; const GROUPS = FUNCTION.map(([group, rows], g) => { const from = next; next += rows.length; return { g, group, from, rows }; }), F_SIZE = next;
const groupMsg = (r, d, ctx) => setting(ctx, 0x40, [0, r.g, ...d.slice(r.from, r.from + r.rows.length)]);
const functions = {
  key: 'efunction', page: 'E! Function', icon: '⚙', label: 'E! Function', size: F_SIZE, cols: 3, mainlib: false, generator: false, autoLoad: false, fetchOnOpen: false, name: () => '',
  init: () => Uint8Array.from(GROUPS.flatMap((r) => r.rows.map((x) => x.def ?? 0))),
  params: GROUPS.flatMap((r) => r.rows.map(({ def: _d, ...x }, i) => ({ key: `e${r.g}_${i}`, offset: r.from + i, group: r.group, min: 0, ...x, send: (_v, ctx, d) => Object.assign([groupMsg(r, d ?? ctx.data.efunction, ctx)], { sendKey: `e${r.g}` }) }))),
  layout: GROUPS.map((r) => ({ group: r.group })),
  groupInfo: { Volume: { note: 'With OUT Data on (Keyboard Page, button 5), the MIDI values go out when a voice is selected.' }, Velocity: { note: 'Works while Velocity Data is on (Keyboard Page, button 5).' } },
  note: 'Changes are heard at once. This page cannot read the DX7, and each change sends its whole card. STORE on the DX7 keeps the settings with the voice.',
  receive: (raw, d) => { const p = parse(raw), r = p?.format === 0x40 && p.data[0] === 0 && GROUPS[p.data[1]]; if (!r || p.data.length !== r.rows.length + 2) return null; const x = Uint8Array.from(d); x.set(p.data.slice(2), r.from); return x; },
  sendAll: { label: 'Send all', title: 'Sends all settings of this page (heard, not stored)', memory: false, build: (d, ctx) => GROUPS.map((r) => groupMsg(r, d, ctx)) },
};

// ------------------------------------------------------------------ patch map and keyboard presets (format 04; one entry 41 00 03)
const entry = (ctx, d, n) => setting(ctx, 0x41, [0, 3, n, d[2 * n], d[2 * n + 1]]), mapInit = () => Uint8Array.from(range(128).flatMap((n) => [INTERNAL + (n >> 5), n & 31]));
const fixMap = (d) => Uint8Array.from(d.slice(0, 256), (v, i) => (i & 1 ? v & 31 : Math.min(v, 18)));
const keepBlock = (ctx, data) => { ctx.data.eblock = Uint8Array.from(data); return data; };
const patchMap = {
  key: 'emap', page: 'Patch map', icon: '▦', label: 'Patch map', size: 256, cols: 2, init: mapInit, mainlib: false, generator: false, autoLoad: false, fetchOnOpen: false, name: () => '', needs: ['sysex'],
  sections: range(4).map((s) => ({ key: `p${s}`, label: `Program ${s * 32} to ${s * 32 + 31}` })), sectionLabel: 'Programs',
  params: range(128).flatMap((n) => [
    { key: `b${n}`, offset: 2 * n, label: `${n} bank`, control: 'list', options: BANK_NAMES.map((t, i) => [i, t]) },
    { key: `v${n}`, offset: 2 * n + 1, label: `${n} voice`, control: 'list', options: range(32).map((i) => [i, String(i + 1)]) },
  ].map((p) => ({ ...p, section: `p${n >> 5}`, group: `${8 * (n >> 3)} to ${8 * (n >> 3) + 7}`, send: (_v, ctx, d) => Object.assign([entry(ctx, d ?? ctx.data.emap, n)], { sendKey: `m${n}` }) }))),
  note: 'The voice that each incoming program change selects. It works while Patch Map is on (MIDI Page, button 7).',
  fetch: async (api) => fixMap(keepBlock(api.ctx, await ask(api, 4))),
  receive: (raw, d, ctx) => { const p = parse(raw); if (p?.kind === 'bulk' && p.format === 4 && p.ok) return fixMap(keepBlock(ctx, p.data)); if (p?.format !== 0x41 || p.data.length !== 5 || p.data[1] !== 3) return null; const x = Uint8Array.from(d); x[2 * p.data[2]] = Math.min(p.data[3], 18); x[2 * p.data[2] + 1] = p.data[4] & 31; return x; },
  sendAll: { label: 'Send all', title: 'Sends all 128 entries', memory: true, question: () => 'This replaces all 128 entries of the patch map in the DX7 with the ones on this page. Go on?', build: (d, ctx) => range(128).map((n) => entry(ctx, d, n)) },
};
const FILTER = 'One bit each, in an order the maker does not give: ', KEYBOARD = [
  ['MIDI in filter', `${FILTER}system exclusive, sustain pedal, aftertouch, mod wheel, breath, foot, pitch bend, program change`], ['MIDI out filter', `${FILTER}the same eight as MIDI in`],
  ['Local control filter', `${FILTER}keys, sustain pedal, aftertouch, mod wheel, breath, foot, pitch bend, program change`], ['Voice enables', `${FILTER}MIDI Omni, MIDI Double, DX Stack, OUT Data, OUT Channel, Velocity Data, Function Data`],
  ['Wheel mode and velocity shift', 'Two values of 4 bits in one'], ['Breath mode and foot mode', 'Two values of 4 bits in one'], ['Slider mode', 'What the data entry slider does'], ['Split interval', 'For the key mode FLOT HI'],
];
/** The eight values of preset i in the block: two nibbles each, the low one first. */
export const presetOf = (block, i) => Uint8Array.from(range(8), (k) => (block[256 + 16 * i + 2 * k] & 15) | ((block[257 + 16 * i + 2 * k] & 15) << 4));
/** The block with preset i replaced, and the patch map as it is on its page. */
export function withPreset(ctx, i, d) { const x = Uint8Array.from(ctx.data.eblock); if (ctx.loaded?.has?.('emap')) x.set(ctx.data.emap); range(8).forEach((k) => { x[256 + 16 * i + 2 * k] = d[k] & 15; x[257 + 16 * i + 2 * k] = d[k] >> 4; }); return x; }
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const keyboard = {
  key: 'ekeys', page: 'Keyboard presets', icon: '▤', label: 'Keyboard preset', size: 8, cols: 3, init: () => new Uint8Array(8), mainlib: false, generator: false, notLive: true, name: () => '',
  params: KEYBOARD.map(([label, help], i) => ({ key: `k${i}`, offset: i, label, help, group: 'Values', min: 0, max: 255, input: 'number' })), layout: [{ group: 'Values', wide: true }],
  note: 'The maker names these values, but not their numbers. Set a preset on the DX7, then copy it here to another place. Play makes a preset the current one.',
  slots: {
    label: 'Keyboard presets', banks: [[0, 'Presets 1 to 16']], scannable: () => false, count: 16, slotLabel: (_b, i) => String(i + 1), recall: (_b, i, ctx) => [setting(ctx, 0x43, [i])],
    note: (_b, ctx) => (ctx?.data?.eblock ? 'Store sends all 16 presets and the patch map together.' : 'Edit one preset first: Store then becomes free.'),
    fetch: async (api, _b, i) => presetOf(keepBlock(api.ctx, await ask(api, 4)), i), writable: (_b, ctx) => !!ctx?.data?.eblock,
    storeQuestion: (_b, i) => `This replaces keyboard preset ${i + 1}. The DX7 takes all 16 presets and the patch map only together, so the editor sends all of them, as last read. Go on?`,
    store: (_b, i, ctx, d) => [bulk(ctx, 4, keepBlock(ctx, withPreset(ctx, i, d)))],
    stored: async (api, _b, i, d) => same(presetOf(await ask(api, 4), i), d),
  },
};

// ------------------------------------------------------------------ scales (formats 02, 03; one note 42): octave and 4096 points in it
const pitchOf = (d, n) => (d[2 * n] << 8) | d[2 * n + 1], setPitch = (d, n, v) => { const x = Math.max(0, Math.min(65535, Math.round(v))); d[2 * n] = x >> 8; d[2 * n + 1] = x & 255; };
const scaleOf = (cents) => { const d = new Uint8Array(256); for (const n of range(128)) setPitch(d, n, (cents(n) / 1200) * 4096); return d; }, equal = () => scaleOf((n) => 100 * n);
const nibbles = (d) => Array.from(d).flatMap((x) => [x >> 4, x & 15]), joined = (t) => Uint8Array.from({ length: t.length / 2 }, (_, i) => ((t[2 * i] & 15) << 4) | (t[2 * i + 1] & 15));
const noteMsg = (ctx, d, n) => setting(ctx, 0x42, [n, ...nibbles(d.slice(2 * n, 2 * n + 2))]);
/** The display of the unit: octave, point, 0 to 4095 points. */
const pitchText = (v) => `${two(v >> 12)}.${String(v & 4095).padStart(4, '0')}`, pitchValue = (t) => { const m = /^\s*(\d{1,2})\.(\d{1,4})\s*$/.exec(t); return m && Number(m[1]) < 16 && Number(m[2]) < 4096 ? Number(m[1]) * 4096 + Number(m[2]) : null; };
const scaleToCommon = (d) => ({ model: 1, kind: 'tuning', name: '', cents: range(128).map((n) => Math.round((pitchOf(d, n) / 4096) * 120000) / 100), extra: { family: 'response-e', model: 'response-e', data: Array.from(d), match: hashBytes(d) } });
function scaleFromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === 'response-e' && x.data?.length === 256) { r.mapped.push('the whole scale'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  if (!c?.cents?.length) { r.dropped.push('No scale in the source'); return { data: equal(), report: tidy(r) }; }
  r.mapped.push('Pitch of each key'); return { data: scaleOf((n) => (Number.isFinite(c.cents[n]) ? c.cents[n] : 100 * n)), report: tidy(r) };
}
const keepScales = (ctx, t) => { ctx.data.escales = joined(t); return ctx.data.escales; };
/** All 16 scales. In Voice mode the board has none and sends the current scale instead. */
const readScales = async (api) => { const raw = await api.request(request(api.ctx, 3), (m) => isBlock(3)(m) || isBlock(2)(m), (m) => m); if (parse(raw).format === 2) throw new Error('The DX7 holds no scales: RAM Format is Voice Mode (Memory Page, button 20).'); return keepScales(api.ctx, good(raw)); };
const OFFSETS = NOTE.map((n, i) => ({ key: `o${i}`, label: n, type: 'number', value: '0' }));
const scale = {
  key: 'escale', page: 'Scale', icon: '♯', label: 'Scale', size: 256, cols: 4, init: equal, mainlib: false, generator: false, autoLoad: false, fetchOnOpen: false, name: () => '', patchKinds: ['tuning', 'microtuning', 'temperament'],
  params: range(128).map((n) => ({ key: `n${n}`, offset: 2 * n, size: 2, min: 0, max: 65535, input: 'number', label: noteName(n), group: `Notes ${n - (n % 12)} to ${Math.min(127, n - (n % 12) + 11)}`, get: (d) => pitchOf(d, n), set: (d, v) => setPitch(d, n, v), format: pitchText, parse: pitchValue, send: (_v, ctx, d) => Object.assign([noteMsg(ctx, d ?? ctx.data.escale, n)], { sendKey: `n${n}` }) })),
  note: 'The scale that plays. Each value is an octave and the points in it, with 4096 points to an octave. 341 points are about a semitone.',
  fetch: async (api) => joined(await ask(api, 2)),
  receive: (raw, d) => { const p = parse(raw); if (p?.kind === 'bulk' && p.format === 2 && p.ok) return joined(p.data); if (p?.format !== 0x42 || p.data.length !== 5) return null; const x = Uint8Array.from(d); x.set(joined(p.data.slice(1)), 2 * p.data[0]); return x; },
  sendAll: { label: 'Send', title: 'Sends the whole scale (heard, not stored)', memory: false, build: (d, ctx) => bulk(ctx, 2, nibbles(d)) }, toSyx: (d, ctx) => bulk(ctx, 2, nibbles(d)), fromSyx: (msgs) => { const m = msgs.find(isBlock(2)); return m ? joined(good(m)) : null; },
  toCommon: scaleToCommon, fromCommon: scaleFromCommon,
  actions: [
    { label: 'Original scale', title: 'Twelve equal steps (not sent until you press Send)', run: (api) => api.setData(equal()) },
    { label: 'Offsets...', title: 'Moves each of the twelve notes in every octave (not sent until you press Send)', run: async (api) => { const r = await api.form('Offsets from the original scale, in cents', OFFSETS); if (r) api.setData(scaleOf((n) => 100 * n + (Number(r[`o${n % 12}`]) || 0))); } },
    { label: 'Equal steps...', title: 'An equal scale with 1 to 99 notes in an octave (not sent until you press Send)', run: async (api) => { const r = await api.form('Equal steps', [{ key: 'steps', label: 'Notes in an octave', type: 'number', value: '19' }, { key: 'base', label: 'Note that keeps its pitch', type: 'select', value: '60', options: range(128).map((n) => [String(n), noteName(n)]) }]); if (!r) return; const s = Math.max(1, Math.min(99, Math.round(Number(r.steps) || 12))), b = Number(r.base); api.setData(scaleOf((n) => 100 * b + ((n - b) * 1200) / s)); } },
  ],
  slots: {
    label: 'Scales', banks: [[0, 'Scales 1 to 16']], scannable: () => false, count: 16, slotLabel: (_b, i) => String(i + 1), note: (_b, ctx) => (ctx?.data?.escales ? 'Store sends all 16 scales together.' : 'Only in Scale Mode (RAM Format, Memory Page, button 20). Edit one scale first: Store then becomes free.'),
    fetch: async (api, _b, i) => (await readScales(api)).slice(256 * i, 256 * i + 256), writable: (_b, ctx) => !!ctx?.data?.escales,
    storeQuestion: (_b, i) => `This replaces scale ${i + 1}. The DX7 takes all 16 scales only together, so the editor sends all of them, as last read. Do this only in Scale Mode. Go on?`,
    store: (_b, i, ctx, d) => { const x = Uint8Array.from(ctx.data.escales); x.set(d, 256 * i); ctx.data.escales = x; return [bulk(ctx, 3, nibbles(x))]; },
    stored: async (api, _b, i, d) => same((await readScales(api)).slice(256 * i, 256 * i + 256), d),
  },
};

// ------------------------------------------------------------------ voice banks, whole (format 01). Byte 0: bank + 1, or 0 for none
const B_SIZE = 8193, bankData = (raw) => Uint8Array.from([parse(raw).bank + 1, ...good(raw)]), holds = (d) => (d?.[0] ? BANK_NAMES[d[0] - 1] ?? 'A bank' : '');
const MUST = 'Bank Enable must be on (MIDI Page, button 7). If it is off, the data goes into the bank that plays.';
const banks = {
  key: 'ebank', page: 'Voice banks', icon: '▥', label: 'Voice bank', size: B_SIZE, cols: 1, init: () => new Uint8Array(B_SIZE), mainlib: false, generator: false, notLive: true, name: holds,
  params: [{ key: 'state', offset: 0, group: 'Bank', label: 'Contents', control: 'text', readOnly: true, min: 0, max: 255, get: (d) => (d[0] ? `${holds(d)}: 32 voices with their function settings` : 'Nothing read yet'), set: () => {} }], layout: [{ group: 'Bank', wide: true }],
  note: 'Copies whole banks: 32 voices with their function settings. The maker does not describe this data, so the voices are not shown here. Edit them on the Voice page.',
  toSyx: (d, ctx) => (d[0] ? bulk(ctx, 1, d.slice(1), d[0] - 1) : []), fromSyx: (msgs) => { const m = msgs.find(isBlock(1)); return m ? bankData(m) : null; }, receive: (raw) => (isBlock(1)(raw) && parse(raw).ok ? bankData(raw) : null),
  slots: {
    label: 'Banks', banks: [[0, 'Internal'], [1, 'Cartridge and preset library']], count: (b) => (Number(b) ? 9 : 10), scannable: () => false, slotLabel: (b, i) => BANK_NAMES[Number(b) ? (i ? i - 1 : 8) : INTERNAL + i],
    writable: (b) => !Number(b), fetch: (api, b, i) => { const n = Number(b) ? (i ? i - 1 : 8) : INTERNAL + i; return ask(api, 1, n).then((d) => Uint8Array.from([n + 1, ...d])); },
    note: (b) => (Number(b) ? 'The preset library is an option of the board.' : 'In Scale Mode, banks 8 and 9 hold the scales.'),
    storeQuestion: (_b, i, _ctx, d) => (d[0] ? `This replaces all 32 voices of Internal ${i} with ${holds(d)}. ${MUST} Go on?` : 'This page holds no bank yet, so nothing will be sent. Read a bank first.'),
    store: (_b, i, ctx, d) => (d[0] ? [bulk(ctx, 1, d.slice(1), INTERNAL + i)] : []), stored: async (api, _b, i, d) => !d[0] || same(await ask(api, 1, INTERNAL + i), d.slice(1)),
  },
};

// ------------------------------------------------------------------ the DX7 with the board
const keyOf = (m) => { const p = parse(m); return p?.kind !== 'bulk' ? null : p.format === 1 ? `1:${p.bank}` : p.format > 2 ? String(p.format) : null; }, partsOf = (k) => k.split(':').map(Number);
const keeper = storeKeeper({ unit: 'Yamaha DX7 with Response E!', what: 'block', keyOf, ask: (k, ctx) => request(ctx, ...partsOf(k)), answers: (k) => { const [f, b = null] = partsOf(k); return isBlock(f, b); }, label: (k) => { const [f, b] = partsOf(k); return f === 1 ? BANK_NAMES[b] ?? 'a voice bank' : WHAT[f]; } });
const isYamahaBank = (raw) => { const b = yamahaBulk(raw); return !!(b?.ok && b.format === 9 && b.data.length === 4096); };

function simulate(base) {
  const dx = base.simulate(), st = { banks: {}, scale: nibbles(equal()), scales: range(16).flatMap(() => nibbles(equal())), status: [...mapInit(), ...new Array(256).fill(0)], fn: functions.init(), preset: null, scaleMode: true };
  const bankOf = (b) => (st.banks[b] ??= Uint8Array.from({ length: 8192 }, (_, i) => (i * 7 + b) & 127));
  return { ...dx, state: st, handle(raw) {
    const p = parse(raw), ctx = { channel: raw[2] & 15 }; if (!p) return dx.handle(raw);
    if (p.kind === 'request') return p.format === 1 ? [bulk(ctx, 1, bankOf(p.bank), p.bank)] : p.format === 2 ? [bulk(ctx, 2, st.scale)] : p.format === 3 ? [st.scaleMode ? bulk(ctx, 3, st.scales) : bulk(ctx, 2, st.scale)] : p.format === 4 ? [bulk(ctx, 4, st.status)] : [bulk(ctx, 0, new Uint8Array(256))];
    if (p.kind === 'bulk') { if (p.format === 1) st.banks[p.bank] = p.data; if (p.format === 2) st.scale = Array.from(p.data); if (p.format === 3) st.scales = Array.from(p.data); if (p.format === 4) st.status = Array.from(p.data); return []; }
    if (p.format === 0x40) st.fn = functions.receive(raw, st.fn) ?? st.fn; if (p.format === 0x41 && p.data[1] === 3) st.status.splice(2 * p.data[2], 2, ...p.data.slice(3)); if (p.format === 0x42) st.scale.splice(4 * p.data[0], 4, ...p.data.slice(1)); if (p.format === 0x43) st.preset = p.data[0];
    return [];
  } };
}
const SETTING = { 0x40: 'function settings', 0x41: 'MIDI and keyboard settings', 0x42: 'one note of the scale', 0x43: 'load a keyboard preset' };
const PAGE = 'FUNCTION, then OPERATOR SELECT';
export function responseDef(def) {
  const voice = def.objects.find((o) => o.key === 'voice'), system = def.objects.find((o) => o.key === 'system'), wait = (raw) => (parse(raw)?.kind === 'bulk' ? 300 : 0);
  const step = (label, format, bank, x = {}) => ({ label, bytes: (ctx) => request(ctx, format, bank ?? 0), accept: isBlock(format, bank ?? null), expect: 1, timeout: 6000, ...x });
  return {
    ...def, variant: undefined, fullDump: undefined,
    coverage: 'Edits the DX7\'s voices, bank and function settings. Its Response E! pages edit function settings, patch map, keyboard presets and scales, and copy whole banks. Those pages are built from the board\'s documents and are not checked on a DX7.',
    unitSetup: [
      { name: 'MIDI IN Enables, System excl.', value: 'ON', where: `${PAGE} four times, button 2`, need: 'everything this editor sends.', required: true },
      { name: 'MIDI OUT Enables, System excl.', value: 'ON', where: `${PAGE} four times, button 3`, need: 'seeing here the voice that you select.' },
      { name: 'Memory Protect, Internal', value: 'OFF', where: `${PAGE} twice, button 31`, need: 'storing voices, the patch map, presets and scales.' },
      { name: 'MIDI IN parameters, Bank Enable', value: 'ON', where: `${PAGE} once, button 7`, need: 'copying banks to their own places.' },
      { name: 'MIDI IN parameters, Module Enable', value: 'OFF', where: `${PAGE} once, button 7`, need: 'the pages of the Response E!.', more: 'On also works when Module Number is 0 (Keyboard Page, button 16).' },
    ],
    connectOptions: def.connectOptions,
    objects: [
      { ...voice, note: 'Each change is sent to the DX7 as you make it. Selecting a voice on the DX7 sends it here. Whole voices need Memory Protect off.',
        actions: voice.actions.map((a) => (a.label !== 'Get 32 voices' ? a : { ...a, title: 'Waits for the DX7 to send the bank that plays (Memory Page, button 1, Transmit Voice Bank)', run: async (api) => {
          const g = api.g; let raw;
          try { g.setBusy?.(1, 'Waiting for the voice bank'); api.toast('On the DX7: FUNCTION, OPERATOR SELECT twice, button 1 until it shows the voice bank, then YES.', 'info', 12000); raw = await waitForMessage(g, isYamahaBank, 90000); } finally { g.setBusy?.(0); }
          g.objectData[BANK_KEY] = Uint8Array.from(yamahaBulk(raw).data); g.loadedKeys?.add(BANK_KEY); api.toast('32 voices received from the DX7', 'good', 2000); api.setData(Uint8Array.from(api.data));
        } })) },
      { ...system, params: system.params.map((p) => ([70, 72, 74, 76].includes(p.num) ? { ...p, max: 15, help: 'With Response E!, 0 to 15: 15 is as strong as 99 on a DX7 without it' } : p)) },
      functions, patchMap, { ...keyboard, actions: [keeper.putBack] }, { ...scale, actions: [...scale.actions, keeper.putBack] }, { ...banks, actions: [keeper.putBack] },
    ],
    beforeWrite: keeper.beforeWrite,
    recognise: (raw) => def.recognise(raw) || parse(raw)?.kind === 'bulk', isOwn: (raw) => def.isOwn(raw) || !!parse(raw), isRequest: (raw) => def.isRequest(raw) || parse(raw)?.kind === 'request',
    describe: (raw) => { const p = parse(raw); return !p ? def.describe(raw) : `Response E!: ${p.kind === 'setting' ? SETTING[p.format] : `${p.kind === 'request' ? 'request for ' : ''}${WHAT[p.format]}`}${p.kind !== 'setting' && p.format === 1 ? `, ${BANK_NAMES[p.bank] ?? `bank ${p.bank}`}` : ''}`; },
    gapAfter: (raw, ctx) => Math.max(def.gapAfter?.(raw, ctx) ?? 0, wait(raw)),
    sendQuestion: (msgs) => { const f = new Set(msgs.map(parse).filter((p) => p?.kind === 'bulk').map((p) => p.format)), t = [f.has(1) && 'voice banks', f.has(3) && 'all 16 scales', f.has(4) && 'the patch map and the keyboard presets'].filter(Boolean); return t.length ? { title: 'Send', text: `This replaces ${t.join(' and ')} in the DX7.${f.has(1) ? ` ${MUST}` : ''}${f.has(3) ? ' Scales need Scale Mode (Memory Page, button 20).' : ''}`, ok: 'Send' } : null; },
    simulate: () => simulate(def),
    libraryItems: (msgs) => { const own = msgs.filter((m) => parse(m)?.kind === 'bulk'); return [...def.libraryItems(msgs.filter((m) => !own.includes(m))), ...own.map((m, i) => { const p = parse(m), o = { 1: ['ebank', bankData], 2: ['escale', (x) => joined(good(x))], 4: ['emap', (x) => fixMap(good(x))] }[p.format]; return { key: `e${i}`, label: p.format === 1 ? BANK_NAMES[p.bank] ?? `Bank ${p.bank}` : WHAT[p.format].replace(/^./, (c) => c.toUpperCase()), name: '', msgs: [m], ...(o && p.ok ? { object: o[0], data: o[1](m) } : {}) }; })]; },
    requests: [
      ...range(10).map((i) => step(BANK_NAMES[INTERNAL + i], 1, INTERNAL + i, i > 7 ? { silentOk: true } : {})), step('Patch map and keyboard presets', 4),
      { ...step('Scales', 3), accept: (raw) => isBlock(3)(raw) || isBlock(2)(raw) }, step('The voice that plays', 0),
    ],
    midiNotes: [...def.midiNotes.filter((t) => !/SYS INFO/.test(t)), 'Response E!: program changes 0-127 go through the patch map.', 'Response E! also takes Yamaha\'s messages for a DX7.'],
    _test: { functions, patchMap, keyboard, scale, banks, equal, pitchText, pitchValue, nibbles, joined },
  };
}
/** The DX7 with the switch on its Connect page. */
export function withResponse(def) {
  let own = null;
  def.connectOptions = [...(def.connectOptions ?? []), OPTION];
  def.variant = (settings) => (settings?.[RESPONSE] ? (own ??= responseDef(def)) : null);
  return def;
}
