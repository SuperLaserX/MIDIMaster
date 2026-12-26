// Boss ES-8 effects switching system: 800 patches with the loop structure, switches, MIDI messages and twelve assigns, the system settings
// and seven program maps, from its OS 2.05 (docs/devices/boss-es8.md). Patches travel whole; loops, mode and tempo are also heard live.

import { ccName } from '../../core/music.js';
import { byteName } from '../generic/namefield.js';
import { programChoices } from '../generic/program-list.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { ROWS } from './boss-es8-data.js';
import * as PATH from './boss-es8-path.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), U8 = (m) => Uint8Array.from(m), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const MODEL = [0, 0, 0, 0x14], ANY = 0x7f, SIZE = 250, HALF = 125, PATCHES = 800, MAPS = 7, FIRST = 0x10, LIVE = 0x3f80;
export const patchName = (n) => `${String(Math.floor(n / 8)).padStart(2, '0')}-${n % 8 + 1}`;

// ------------------------------------------------------------------ messages: two address bytes, 8 bits in 7
const sum = (b) => (128 - (b.reduce((a, x) => a + x, 0) & 127)) & 127;
export const message = (address, data, command = 0x12) => { const b = [address >> 7, address & 127, ...data]; return [0xf0, 0x41, ANY, ...MODEL, command, ...b, sum(b), 0xf7]; };
/** Asks for blocks from an address on: the size counts the ones after the first. */
export const request = (address, blocks = 2) => message(address, [(blocks - 1) >> 7, (blocks - 1) & 127], 0x11);
export const live = (at, v) => message(LIVE + at, [v >> 7, v & 127]);
export function pack(d) { const out = []; for (let i = 0; i < d.length; i += 7) { const g = Array.from(d.slice(i, i + 7)); out.push(g.reduce((a, x, k) => a | (x >> 7) << (6 - k), 0), ...g.map((x) => x & 127)); } return out; }
export function unpack(b) { const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | ((b[i] >> (6 - (k - 1))) & 1) << 7); return out; }
const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && MODEL.every((x, i) => b[3 + i] === x) && (b[7] === 0x11 || b[7] === 0x12) && b.length >= 13;
/** { address, data } of a message of the unit with a right sum. */
export function parse(b) { if (!isOwn(b) || b[7] !== 0x12) return null; const q = Array.from(b.slice(8, -2)); return sum(q) === b.at(-2) ? { address: q[0] * 128 + q[1], data: q.slice(2) } : null; }
/** Whose block it is: { object, i, half, bytes }. */
export function blockOf(b) {
  const p = parse(b); if (!p || p.address >= FIRST + 2 * PATCHES || p.data.length !== 143) return null;
  const sys = p.address < FIRST, n = sys ? p.address >> 1 : (p.address - FIRST) >> 1;
  return { object: !sys ? 'patch' : n ? 'maps' : 'system', i: sys ? (n ? n - 1 : 0) : n, half: p.address & 1, bytes: unpack(p.data), key: sys ? `s${n}` : `p${n}` };
}
const blocks = (address, d) => [message(address, pack(d.slice(0, HALF))), message(address + 1, pack(d.slice(HALF, SIZE)))];
const patchBlocks = (n, d) => blocks(FIRST + 2 * n, d), systemBlocks = (d) => blocks(0, d), mapBlocks = (d) => range(MAPS).flatMap((m) => blocks(2 * m + 2, d.slice(SIZE * m, SIZE * m + SIZE)));

// ------------------------------------------------------------------ settings: bit fields from the top
export const readBits = (d, at, n) => { let v = 0; for (let k = at; k < at + n; k++) v = v * 2 + ((d[k >> 3] >> (7 - (k & 7))) & 1); return v; };
export const writeBits = (d, at, n, v) => { for (let k = 0; k < n; k++) { const b = at + k, m = 128 >> (b & 7); if ((v >> (n - 1 - k)) & 1) d[b >> 3] |= m; else d[b >> 3] &= ~m; } return d; };
const place = (id, i = 0, base = 0) => { const r = ROWS[id]; return [8 * base + r[1] + i * r[2], r[2]]; };
export const get = (d, id, i = 0, base = 0) => readBits(d, ...place(id, i, base));
export const put = (d, id, v, i = 0, base = 0) => writeBits(d, ...place(id, i, base), v);
const ONOFF = [[0, 'Off'], [1, 'On']], list = (...names) => names.map((n, i) => [i, n]);
/** One setting. id: its row in the unit's table; i: which of several. */
function make(id, label, group, more = {}, i = 0, base = 0) {
  const r = ROWS[id], p = { key: `s${id.toString(16)}${r[3] > 1 || base ? `_${i}` : ''}${base ? `_${base}` : ''}`, label, group, offset: base + ((r[1] + i * r[2]) >> 3), min: r[4], max: r[5], default: r[6], ...more, get: (d) => get(d, id, i, base), set: more.set ?? ((d, v) => { put(d, id, v, i, base); }) };
  if (!p.options && !p.format && r[4] === 0 && r[5] === 1) { p.options = ONOFF; p.control = 'switch'; }
  return p;
}
const when = (test, more) => ({ dynamic: (d, ctx) => ({ ...(typeof more === 'function' ? more(d, ctx) : {}), ...(test(d) ? {} : { hidden: true }) }) });

// ------------------------------------------------------------------ what other pages hold (from the last system settings read or sent)
const known = { system: null };
const sys = (id, i = 0) => (known.system ? get(known.system, id, i) : ROWS[id][6]);
const stereo = () => ({ 7: !!sys(0x36), 8: !!sys(0x37) });

// ------------------------------------------------------------------ patch
const SWITCHES = ['MEMORY/MANUAL', 'MUTE', 'BANK DOWN', 'BANK UP', ...range(8).map((i) => `NUMBER ${i + 1}`), ...range(4).map((i) => `CTL IN ${i + 1}`)];
const FUNCTIONS = ['Off', 'Memory / manual', 'Mute', 'Bank down', 'Bank up', 'Memory up', 'Memory down', ...range(8).map((i) => `Number ${i + 1}`), ...range(6).map((i) => `CTL OUT ${i + 1}`), 'Tap tempo'];
const EXP_FUNCTIONS = ['Off', 'EXP OUT 1', 'EXP OUT 2', 'Tempo'], SOURCES = ['CTL IN 1', 'CTL IN 2', 'CTL IN 3', 'CTL IN 4', ...SWITCHES.slice(0, 12), 'Current number', 'EXP IN 1', 'EXP IN 2', 'Internal pedal', 'Wave pedal', 'Control change'];
const INTERNAL = 19, WAVE = 20, CC_SOURCE = 21;
const TRIGGERS = ['Patch change', 'EXP 1 low', 'EXP 1 middle', 'EXP 1 high', 'EXP 2 low', 'EXP 2 middle', 'EXP 2 high', ...range(4).map((i) => `CTL IN ${i + 1}`), ...SWITCHES.slice(0, 12), 'Current number', 'Control change'];
const NOTES = ['1/1', '1/2 dotted', '1/1 triplet', '1/2', '1/4 dotted', '1/2 triplet', '1/4', '1/8 dotted', '1/4 triplet', '1/8', '1/16 dotted', '1/8 triplet', '1/16'];
const NOTE_OPTIONS = NOTES.map((n, i) => [i + 1, n]);
/** Targets: [group, name, lowest, highest, names]. */
const T = [
  ...['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'V'].map((n) => ['Loops', `Loop ${n}`, 0, 1, ['Off', 'On']]), ...range(6).map((i) => ['CTL / EXP outputs', `CTL OUT ${i + 1}`, 0, 1, ['Off', 'On']]), ...range(2).map((i) => ['CTL / EXP outputs', `EXP OUT ${i + 1}`, 0, 127]),
  ['Input / output', 'Input', 0, 1, ['1', '2']], ['Input / output', 'Output', 0, 2, ['1', '2', '1 & 2']], ['Mode', 'Memory / manual', 0, 1, ['Memory', 'Manual']], ['Mode', 'Mute', 0, 1, ['Off', 'On']], ['Mode', 'Bypass', 0, 1, ['Off', 'On']],
  ['MIDI', 'Control change', 0, 127], ['Tempo', 'Master BPM', 20, 500], ['Tempo', 'Tap', 0, 1, ['Off', 'On']], ...['MEMORY/MANUAL', 'MUTE', 'Bypass', ...SWITCHES.slice(2, 12)].map((n) => ['Lights', n, 0, 1, ['Off', 'On']]), ...range(8).map((i) => ['MIDI messages', `Message ${i + 1}`, 0, 1, ['Off', 'On']]),
];
const T_GROUPS = [...new Set(T.map((t) => t[0]))], CC_TARGET = 22, NO_PEDAL = ['Loops', 'Input / output', 'Mode', 'Lights']; // not for the internal and wave pedal, as on the unit
const groupsFor = (d, i) => (get(d, 0x91, i) === INTERNAL || get(d, 0x91, i) === WAVE ? T_GROUPS.filter((g) => !NO_PEDAL.includes(g)) : T_GROUPS);
const setTarget = (d, i, t) => { put(d, 0x93, t, i); put(d, 0x96, T[t][2], i); put(d, 0x97, T[t][3], i); };
const pathOf = (d) => range(PATH.LEN).map((i) => get(d, 0x63, i)), setPath = (d, c) => c.forEach((v, i) => put(d, 0x63, v, i));
const carryOf = (d) => range(9).filter((i) => get(d, 0x67, i)).map((i) => (i === 8 ? 0 : i + 1)), slotOf = (loop) => (loop === 0 ? 8 : loop - 1);

/** The structure as one setting: a number for each structure made here, so that undo and compare treat it as any change. */
const paths = new Map(), tokenOf = (c) => { let x = 7; for (const v of c) x = (Math.imul(x, 31) + v + 1) & 0x7fffffff; paths.set(x, [...c]); return x; };
const pathParam = { key: 'path', label: 'Loop structure', group: 'Loops', section: 'path', offset: 1, min: 0, max: 0x7fffffff, hidden: true, generator: false, get: (d) => tokenOf(pathOf(d)), set: (d, t) => { const c = paths.get(t); if (c) setPath(d, c); } };
const chosen = { loop: 1 };
let pathEl = null;
const drawPath = ({ data, set }) => {
  const show = () => PATH.picture({ path: pathOf(data), carry: carryOf(data), stereo: stereo(), on: (l) => !!get(data, 0x62, slotOf(l)), chosen: chosen.loop, choose: (l) => { chosen.loop = l; const next = show(); pathEl.replaceChildren(...next.childNodes); }, change: (c) => set('path', tokenOf(c)) });
  return (pathEl = show());
};
const LOOPS = [...range(8).map((i) => `Loop ${i + 1}`), 'Loop V'];
const ctlOut = (i) => make(0x6d + i, `CTL OUT ${i + 1}`, 'CTL and EXP outputs', { format: undefined, options: ONOFF, control: 'list', dynamic: () => ({ options: [2, 3, 4].includes(sys(0x29 + i)) ? [[0, 'Off'], ...NOTE_OPTIONS.map(([v, n]) => [v, `Taps ${n}`]), ...range(481).map((k) => [k + 20, `Taps ${k + 20} BPM`])] : ONOFF }) });
const offBy = (names, min = 0) => ({ options: [[0, 'Off'], ...names.map((n, i) => [i + 1, n])], ...(min ? { min } : {}) });
const NUMBERS = range(128).map(String), CCS = range(128).map((n) => (ccName(n) === `CC ${n}` ? `CC ${n}` : `CC ${n} ${ccName(n)}`)), ccOptions = CCS.map((n, i) => [i, n]);
/** The settings of one switch, in a patch or in the system. */
const switchRows = (ids, base, i, group, section) => [
  { ...make(ids[0], 'Function', group, { options: FUNCTIONS.map((n, k) => [k, n]), relayout: true, default: SWITCH_START[i] }, i, base), section },
  ...[[ids[1], 'Off value'], [ids[2], 'On value'], [ids[3], 'Mode', { options: list('While held', 'On / off'), control: 'list' }]].map(([id, label, more]) => ({ ...make(id, label, group, { ...more, ...when((d) => { const f = get(d, ids[0], i, base); return f >= 15 && f <= 20; }) }, i, base), section })),
];
const SWITCH_START = [1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
const expRows = (ids, base, i, section) => [
  { ...make(ids[0], 'Function', `EXP IN ${i + 1}`, { options: EXP_FUNCTIONS.map((n, k) => [k, n]), relayout: true, default: i + 1 }, i, base), section },
  ...[[ids[1], 'Heel down'], [ids[2], 'Toe down']].map(([id, label]) => ({ ...make(id, label, `EXP IN ${i + 1}`, { unit: 'BPM', ...when((d) => get(d, ids[0], i, base) === 3) }, i, base), section })),
];
const message8 = (i) => { const g = `Message ${i + 1}`, on = (d) => get(d, 0x81, i) > 0; return [
  make(0x81, 'Channel', g, { ...offBy(range(16).map((n) => String(n + 1))), relayout: true }, i), make(0x83, 'Bank (CC 0)', g, { ...offBy(NUMBERS), control: 'list', ...when(on) }, i), make(0x82, 'Bank (CC 32)', g, { ...offBy(NUMBERS), control: 'list', ...when(on) }, i),
  make(0x84, 'Program', g, { ...offBy(range(128).map((n) => String(n + 1))), control: 'list', ...when(on) }, i), make(0x85, 'Controller 1', g, { ...offBy(CCS), control: 'list', relayout: true, ...when(on) }, i), make(0x86, 'Value 1', g, when((d) => on(d) && get(d, 0x85, i) > 0), i),
  make(0x87, 'Controller 2', g, { ...offBy(CCS), control: 'list', relayout: true, ...when(on) }, i), make(0x88, 'Value 2', g, when((d) => on(d) && get(d, 0x87, i) > 0), i), make(0xa1, 'Sent', g, { options: list('With the patch', 'By an assign'), control: 'list', help: 'By an assign: only when an assign with this message as its target switches it on', ...when(on) }, i),
].map((p) => ({ ...p, section: 'midi' })); };
function assign(i) {
  const g = `Assign ${i + 1}`, section = `assign${1 + (i >> 2)}`, src = (d) => get(d, 0x91, i), target = (d) => T[get(d, 0x93, i)] ?? T[0], first = (group) => T.findIndex((t) => t[0] === group), key = `as${i + 1}`;
  const end = (id, label) => make(id, label, g, { min: 0, max: 500, format: undefined, generator: false, dynamic: (d) => { const [, , min, max, names] = target(d); return { min, max, options: names ? names.map((n, k) => [k, n]) : undefined }; } }, i);
  return [
    make(0x90, 'On', g, {}, i),
    make(0x91, 'Source', g, { options: SOURCES.map((n, k) => [k, n]), relayout: true, set: (d, v) => { put(d, 0x91, v, i); if (!groupsFor(d, i).includes(target(d)[0])) setTarget(d, i, 9); }, get: src }, i),
    make(0x92, 'Mode', g, { options: list('While held', 'On / off'), control: 'list', ...when((d) => src(d) < 17) }, i),
    { key: `${key}_group`, label: 'Target group', group: g, offset: make(0x93, '', g, {}, i).offset, min: 0, max: T_GROUPS.length - 1, options: T_GROUPS.map((n, k) => [k, n]), relayout: true, generator: false, get: (d) => T_GROUPS.indexOf(target(d)[0]), set: (d, v) => { if (T_GROUPS.indexOf(target(d)[0]) !== v) setTarget(d, i, first(T_GROUPS[v])); }, dynamic: (d) => ({ options: groupsFor(d, i).map((n) => [T_GROUPS.indexOf(n), n]) }) },
    make(0x93, 'Target', g, { options: T.map((t, k) => [k, `${t[0]}: ${t[1]}`]), control: 'list', relayout: true, set: (d, v) => setTarget(d, i, v), dynamic: (d) => ({ options: T.flatMap((t, k) => (t[0] === target(d)[0] ? [[k, t[1]]] : [])) }) }, i),
    make(0x94, 'Send on channel', g, { options: range(16).map((n) => [n, String(n + 1)]), ...when((d) => get(d, 0x93, i) === CC_TARGET) }, i), make(0x95, 'Controller to send', g, { options: ccOptions, control: 'list', ...when((d) => get(d, 0x93, i) === CC_TARGET) }, i),
    end(0x96, 'Target min'), end(0x97, 'Target max'),
    make(0x9b, 'Controller received', g, { options: ccOptions, control: 'list', ...when((d) => src(d) === CC_SOURCE || (src(d) === INTERNAL && get(d, 0x9a, i) === 24)) }, i),
    make(0x98, 'Active from', g, { relayout: true, help: 'The part of the source\'s travel that moves the target', set: (d, v) => { put(d, 0x98, v, i); if (get(d, 0x99, i) <= v) put(d, 0x99, v + 1, i); } }, i), make(0x99, 'Active to', g, { dynamic: (d) => ({ min: get(d, 0x98, i) + 1 }) }, i),
    make(0x9a, 'Starts at', g, { options: TRIGGERS.map((n, k) => [k, n]), control: 'list', relayout: true, ...when((d) => src(d) === INTERNAL) }, i), make(0x9c, 'Rise time', g, when((d) => src(d) === INTERNAL), i), make(0x9d, 'Rise curve', g, { options: list('Linear', 'Slow start', 'Fast start'), control: 'list', ...when((d) => src(d) === INTERNAL) }, i),
    make(0x9e, 'Wave rate', g, { min: 1, max: 120, options: [...NOTE_OPTIONS, ...range(101).map((n) => [n + 20, String(n)])], control: 'list', ...when((d) => src(d) === WAVE) }, i), make(0x9f, 'Wave shape', g, { options: list('Saw', 'Triangle', 'Sine'), control: 'list', ...when((d) => src(d) === WAVE) }, i),
  ].map((p) => ({ ...p, section }));
}
const patchParams = [
  ...LOOPS.map((n, i) => ({ ...make(0x62, n, 'Loops', {}, i), section: 'path' })), pathParam,
  ...LOOPS.map((n, i) => ({ ...make(0x67, n, 'Carry over', { generator: false, set: (d, v) => { put(d, 0x67, v, i); if (v && PATH.mixers(pathOf(d), carryOf(d), stereo()) > 2) put(d, 0x67, 0, i); } }, i), section: 'path' })),
  ...[make(0x64, 'Mixer level', 'Mixers', { options: list('Automatic', 'Set here'), control: 'list', relayout: true }), ...[0, 1].map((k) => make(0x65 + k, `Mixer ${k + 1}`, 'Mixers', { options: list('-6 dB', '0 dB'), control: 'list', ...when((d) => get(d, 0x64) === 1) }))].map((p) => ({ ...p, section: 'path' })),
  ...[make(0x68, 'Input', 'Input and output', { options: list('1', '2'), control: 'list' }), make(0x69, 'Input buffer', 'Input and output'), make(0x6a, 'Output', 'Input and output', { options: list('1', '2', '1 & 2'), control: 'list' }), make(0x6b, 'Output buffer', 'Input and output'), make(0x6c, 'Gain', 'Input and output', { options: list('0 dB', '+2 dB', '+4 dB', '+6 dB'), control: 'list', help: 'The unit keeps this setting but has no page for it' }),
    ...range(6).map(ctlOut), ...[0, 1].map((i) => make(0x73 + i, `EXP OUT ${i + 1}`, 'CTL and EXP outputs', { options: [...NUMBERS.map((n, k) => [k, n]), [128, 'Pedal at EXP IN 1'], [129, 'Pedal at EXP IN 2']], control: 'list' })), make(0x75, 'Master BPM', 'Tempo'), make(0xa0, 'MIDI clock out', 'Tempo', { options: list('As the system', 'Off'), control: 'list' })].map((p) => ({ ...p, section: 'out' })),
  ...range(8).flatMap(message8), ...SWITCHES.flatMap((n, i) => switchRows([0x89, 0x8a, 0x8b, 0x8c], 0, i, n, 'switches')), ...[0, 1].flatMap((i) => expRows([0x8d, 0x8e, 0x8f], 0, i, 'switches')),
  ...[...range(8).map((i) => [0x77 + i, `NUMBER ${i + 1}`]), [0x7f, 'BANK DOWN'], [0x80, 'BANK UP']].map(([id, n]) => ({ ...make(id, n, 'Lights at the start'), section: 'switches' })),
  ...range(12).flatMap(assign),
];
const PATCH_SECTIONS = [['path', 'Loops'], ['out', 'Outputs and tempo'], ['midi', 'MIDI messages'], ['switches', 'Switches and pedals'], ['assign1', 'Assign 1-4'], ['assign2', 'Assign 5-8'], ['assign3', 'Assign 9-12']].map(([key, label]) => ({ key, label }));
const fill = (d, page, base = 0) => { for (const [id, r] of Object.entries(ROWS)) if (r[0] === page) for (let i = 0; i < r[3]; i++) put(d, Number(id), r[6], i, base); return d; };
const startSwitches = (d, a, b) => { SWITCH_START.forEach((v, i) => put(d, a, v, i)); put(d, b, 1, 0); put(d, b, 2, 1); };
const nameChars = byteName({ at: 0, length: 16 });
export const nameOf = (d) => String.fromCharCode(...range(16).map((i) => { const c = get(d, 0x76, i); return c >= 32 && c < 127 ? c : 32; })).trimEnd();
export function setName(d, text) { const b = nameChars.set(new Uint8Array(16), text); b.forEach((c, i) => put(d, 0x76, c >= 32 && c < 127 ? c : 32, i)); return d; }
function initPatch() { const d = fill(new Uint8Array(SIZE), 9); setPath(d, PATH.START); startSwitches(d, 0x89, 0x8d); for (let i = 0; i < 12; i++) put(d, 0x97, 1, i); return setName(d, 'INIT PATCH'); }

// ------------------------------------------------------------------ system, program maps
const patchChoices = (ctx) => programChoices(ctx, { object: 'patch', values: range(PATCHES), label: patchName, slot: (v) => [Math.floor(v / 80), v % 80] });
const patchList = { options: patchChoices(null), control: 'list', dynamic: (_d, ctx) => ({ options: patchChoices(ctx) }) };
const pick = (...n) => ({ options: list(...n), control: 'list' }), own = (id, i) => (d) => get(d, id, i) === 1;
const FROM = pick('Each patch', 'System'), CTL_MODES = pick('Latch', 'Pulse', 'Two taps', 'Three taps', 'Four taps', 'Latch, inverted'), MANUAL = pick('Automatic', ...range(8).map((i) => `Loop ${i + 1}`), 'Loop V');
const systemParams = [
  ...[make(0x25, 'Current patch', 'Playing', { ...patchList, help: 'The patch the ES-8 goes to when these settings arrive' }), make(0x27, 'Switches act', 'Playing', pick('When pressed', 'When released')), make(0x28, 'Bank change', 'Playing', { ...pick('Wait for a number', 'At once') }), make(0x31, 'Patch change time', 'Playing', { help: 'Mutes the change from one patch to the next: 0 is the shortest' }),
    make(0x59, 'Keep the tempo', 'Playing', { help: 'A new patch does not change the tempo' }), make(0x2f, 'Lowest bank', 'Playing'), make(0x30, 'Highest bank', 'Playing'), make(0x3e, 'Display contrast', 'Display', { format: (v) => String(v + 1), parse: (t) => { const v = parseInt(t, 10) - 1; return Number.isFinite(v) ? v : undefined; } }), make(0x26, 'Panel lock', 'Display'),
    make(0x5a, 'Link', 'Playing', { ...pick('Off', 'Leads', 'Follows'), help: 'Two ES-8 as one over MIDI' })].map((p) => ({ ...p, section: 'play' })),
  ...[make(0x39, 'MIDI OUT', 'MIDI', pick('Own messages', 'Also passes MIDI IN on')), make(0x3a, 'Receive channel', 'MIDI', { options: range(16).map((n) => [n, String(n + 1)]) }), make(0x3b, 'Device ID', 'MIDI', { options: range(32).map((n) => [n, String(n + 1)]), help: 'This editor reaches the ES-8 whatever the number is' }), make(0x3c, 'Tempo from', 'MIDI', pick('Own tempo', 'MIDI clock when it comes')), make(0x3d, 'Send MIDI clock', 'MIDI')].map((p) => ({ ...p, section: 'midi' })),
  ...[make(0x32, 'Input', 'Input and output', pick('Each patch', '1', '2')), make(0x33, 'Input buffer', 'Input and output', pick('Each patch', 'Off', 'On')), make(0x34, 'Output', 'Input and output', pick('Each patch', '1', '2', '1 & 2')), make(0x35, 'Output buffer', 'Input and output', pick('Each patch', 'Off', 'On')),
    make(0x36, 'Loop 7 return', 'Loops', pick('Mono', 'Stereo')), make(0x37, 'Loop 8 return', 'Loops', pick('Mono', 'Stereo')), make(0x38, 'Loop V ground', 'Loops', pick('Connected', 'Lifted')), ...range(6).map((i) => make(0x29 + i, `CTL OUT ${i + 1}`, 'CTL outputs', CTL_MODES)),
    ...range(2).map((i) => make(0x3f + i, `EXP IN ${i + 1}`, 'Pedal polarity', pick('Standard', 'Inverted'))), ...range(4).map((i) => make(0x41 + i, `CTL IN ${i + 1}`, 'Pedal polarity', pick('Standard', 'Inverted')))].map((p) => ({ ...p, section: 'io' })),
  ...range(8).map((i) => ({ ...make(0x51 + i, `NUMBER ${i + 1}`, 'In manual mode', MANUAL), section: 'manual' })),
  ...SWITCHES.flatMap((n, i) => [{ ...make(0x48, 'Set by', n, { ...FROM, relayout: true }, i), section: 'switches' }, ...switchRows([0x49, 0x4a, 0x4b, 0x4c], 0, i, n, 'switches').map((p) => onlyOwn(p, own(0x48, i)))]),
  ...[0, 1].flatMap((i) => [{ ...make(0x4d, 'Set by', `EXP IN ${i + 1}`, { ...FROM, relayout: true }, i), section: 'switches' }, ...expRows([0x4e, 0x4f, 0x50], 0, i, 'switches').map((p) => onlyOwn(p, own(0x4d, i)))]),
];
/** Shown only while the system, not the patch, says what a switch does. */
function onlyOwn(p, test) { const was = p.dynamic; return { ...p, dynamic: (d, ctx) => ({ ...was?.(d, ctx), ...(test(d) ? {} : { hidden: true }) }) }; }
const SYSTEM_SECTIONS = [['play', 'Playing'], ['midi', 'MIDI'], ['io', 'Inputs and outputs'], ['switches', 'Switches and pedals'], ['manual', 'Manual mode']].map(([key, label]) => ({ key, label }));
function initSystem() { const d = fill(new Uint8Array(SIZE), 1); startSwitches(d, 0x49, 0x4e); return d; }
const mapParams = range(MAPS).flatMap((m) => range(128).map((i) => ({ ...make(0x5b + m, `Program ${i + 1}`, `Map ${m}: ${(i >> 5) * 32 + 1}-${(i >> 5) * 32 + 32}`, patchList, i, SIZE * m), key: `map${m}_${i}`, section: `map${m}`, default: Math.min(128 * m + i, PATCHES - 1) })));
const MAP_SECTIONS = range(MAPS).map((m) => ({ key: `map${m}`, label: `Map ${m}` }));
const initMaps = () => { const d = new Uint8Array(SIZE * MAPS); for (const p of mapParams) p.set(d, p.default); return d; };

// ------------------------------------------------------------------ now: what is switched at this moment
const N = { PATCH: 0, MODE: 2, BYPASS: 3, LOOPS: 4, BPM: 13, CTL: 15, EXP: 19, SIZE: 21 }, NOW_KNOWN = 13;
const nowP = (at, code, label, group, more = {}) => ({ key: `now_${at}`, label, group, offset: at, min: 0, max: 127, ...more, send: (v) => live(code, v) });
const nowParams = [
  { ...nowP(N.PATCH, 1, 'Patch', 'Playing', { max: PATCHES - 1, ...patchList, after: () => 'Get from device shows the loops of the new patch.' }), get: (d) => d[0] * 128 + d[1], set: (d, v) => { d[0] = v >> 7; d[1] = v & 127; } },
  nowP(N.MODE, 4, 'Mode', 'Playing', { max: 2, ...pick('Memory', 'Manual', 'Mute') }), nowP(N.BYPASS, 5, 'Bypass', 'Playing', { max: 1, options: ONOFF, control: 'switch', after: (_d, v) => (v ? undefined : 'The loops are as before the bypass: Get from device shows them.') }),
  { ...nowP(N.BPM, 0x30, 'Master BPM', 'Playing', { min: 20, max: 500, help: 'The ES-8 does not report its tempo' }), get: (d) => d[N.BPM] * 128 + d[N.BPM + 1], set: (d, v) => { d[N.BPM] = v >> 7; d[N.BPM + 1] = v & 127; } },
  ...LOOPS.map((n, i) => nowP(N.LOOPS + i, 6 + i, n, 'Loops', { max: 1, options: ONOFF, control: 'switch' })),
  ...range(4).map((i) => nowP(N.CTL + i, 0x1b + i, `CTL IN ${i + 1}`, 'Pedals', { max: 1, options: [[0, 'Up'], [1, 'Down']], control: 'switch', help: 'As if the footswitch at this input moved' })), ...range(2).map((i) => nowP(N.EXP + i, 0x1f + i, `EXP IN ${i + 1}`, 'Pedals', { help: 'As if the pedal at this input moved' })),
];
const initNow = () => { const d = new Uint8Array(N.SIZE); d[N.BPM + 1] = 120; return d; };

// ------------------------------------------------------------------ the unit
const ask = async (api, m, take, done) => {
  const got = new Map();
  for (let n = 0; n < 3; n++) {
    try { await api.g.client.request(U8(m), { collect: (x, r) => { const v = take(r ?? x.raw); if (v) got.set(v.id, v); return !!v; }, complete: () => done(got), quiet: 500, resolveOnQuiet: true, timeout: 2000 }); } catch (e) { if (e?.cancelled) throw e; if (n === 2 && !got.size) throw new Error('No answer from the ES-8. Check the cables of its MIDI IN and MIDI OUT.'); }
    if (done(got)) return got;
  }
  throw new Error('The ES-8 sent its data incompletely. Read again.');
};
const takeBlock = (key) => (raw) => { const b = blockOf(raw); return b && (!key || b.key === key) ? { id: `${b.key}:${b.half}`, b } : null; };
const joined = (got, key) => U8([...got.get(`${key}:0`).b.bytes, ...got.get(`${key}:1`).b.bytes]);
const readPatch = async (api, n) => joined(await ask(api, request(FIRST + 2 * n), takeBlock(`p${n}`), (g) => g.size === 2), `p${n}`);
/** The unit always sends all sixteen system blocks. */
async function readSystem(api) { const g = await ask(api, request(0, 16), (raw) => { const v = takeBlock()(raw); return v?.b.key[0] === 's' ? v : null; }, (x) => x.size === 16); known.system = joined(g, 's0'); return { system: Uint8Array.from(known.system), maps: U8(range(MAPS).flatMap((m) => [...joined(g, `s${m + 1}`)])) }; }
const takeLive = (at) => (raw) => { const p = parse(raw); return p?.address === LIVE + at && p.data.length >= 2 ? { id: at, v: range(p.data.length >> 1).map((i) => p.data[2 * i] * 128 + p.data[2 * i + 1]) } : null; };
const readLive = async (api, at) => (await ask(api, request(LIVE + at), takeLive(at), (g) => g.size === 1)).get(at).v;
async function readNow(api) { const [n] = await readLive(api, 1), v = await readLive(api, 4), d = api.data?.length === N.SIZE ? Uint8Array.from(api.data) : initNow(); d[0] = n >> 7; d[1] = n & 127; for (let i = 0; i < 11; i++) d[N.MODE + i] = v[i] ?? 0; return d; }
/** Selects a patch. For two seconds after a store the unit takes no selection: asked again until it plays the patch. */
async function select(api, n) {
  for (let k = 0; k < 14; k++) { await api.g.client.send(U8(live(1, n))); await wait(60); if ((await readLive(api, 1))[0] === n) return; await wait(250); }
  throw new Error(`The ES-8 did not select ${patchName(n)}`);
}
async function readPlaying(api) { if (!known.system) await readSystem(api); const [n] = await readLive(api, 1), d = await readPatch(api, n); api.toast?.(`Patch ${patchName(n)} as it is stored`); return d; }

/** Turns an ES-8 patch into the shared form: it holds no sound of its own, the exact patch travels along. */
function toCommon(d) { const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects: {}, extra: { family: 'boss-es8', model: 'boss-es8', data, match: hashBytes(data) } }; }
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === 'boss-es8' && Array.isArray(x.data) && x.data.length === SIZE) { const d = U8(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); r.mapped.push('Patch (exact)'); return { data: d, report: tidy(r) }; }
  const d = initPatch(); if (c?.name) { setName(d, c.name); r.mapped.push('Name'); } for (const k of Object.keys(c?.effects ?? {})) r.dropped.push(`Effect ${k}`);
  r.dropped.push('Sound: the ES-8 switches other pedals'); return { data: d, report: tidy(r) };
}
/** The first object of a kind in messages. */
const collect = (msgs, want) => { const got = new Map(); for (const raw of msgs) { const b = blockOf(raw); if (b && want(b)) got.set(`${b.key}:${b.half}`, { b }); } return got; };
const patchFrom = (msgs) => { const g = collect(msgs, (b) => b.object === 'patch'), key = [...g.keys()].map((k) => k.slice(0, -2)).find((k) => g.has(`${k}:0`) && g.has(`${k}:1`)); return key ? joined(g, key) : null; };
const systemFrom = (msgs) => { const g = collect(msgs, (b) => b.key === 's0'); return g.size === 2 ? joined(g, 's0') : null; };
const mapsFrom = (msgs) => { const g = collect(msgs, (b) => b.object === 'maps'), d = initMaps(); let any = false; for (let m = 0; m < MAPS; m++) if (g.has(`s${m + 1}:0`) && g.has(`s${m + 1}:1`)) { d.set(joined(g, `s${m + 1}`), SIZE * m); any = true; } return any ? d : null; };
function libraryItems(msgs) {
  const items = new Map();
  for (const raw of msgs) {
    const b = blockOf(raw); if (!b && !isOwn(raw)) continue; const key = !b ? 'other' : b.object === 'maps' ? 'maps' : b.key;
    if (!items.has(key)) items.set(key, { key, label: !b ? 'Other messages' : b.object === 'patch' ? `Patch ${patchName(b.i)}` : b.object === 'maps' ? 'Program maps' : 'System settings', object: b?.object ?? null, name: '', msgs: [] });
    const x = items.get(key); x.msgs.push(raw); if (b?.object === 'patch' && !b.half) x.name = nameOf(U8([...b.bytes, ...range(HALF).map(() => 0)]));
  }
  return [...items.values()];
}
const NOW_TEXT = { 1: 'patch number', 4: 'mode and loops', 5: 'bypass', 0x30: 'tempo', 0x50: 'tap' };
function describe(raw) {
  if (!isOwn(raw)) return null; const a = raw[8] * 128 + raw[9], what = a >= LIVE ? NOW_TEXT[a - LIVE] ?? (a - LIVE >= 6 && a - LIVE < 15 ? `loop ${LOOPS[a - LIVE - 6].slice(5)}` : `direct control ${a - LIVE}`) : a < FIRST ? (a < 2 ? 'system settings' : `program map ${(a >> 1) - 1}`) : a < FIRST + 2 * PATCHES ? `patch ${patchName((a - FIRST) >> 1)}` : 'end of the dump';
  return raw[7] === 0x11 ? `ES-8 request ${what}` : parse(raw) ? `ES-8 ${what}` : 'ES-8 message with a wrong checksum';
}
const isBlock = (b) => b?.length === 155 && isOwn(U8(b)) && b[7] === 0x12;

// ------------------------------------------------------------------ demo unit
const DEMO = [['CLEAN', [], {}], ['LEAD', [1, 3, 7], { par: 7 }], ['RHYTHM', [2], {}], ['AMBIENT', [6, 7, 8], { par: 8 }], ['FUZZ', [4], {}], ['WAH', [5], {}], ['CHORUS', [6], {}], ['SOLO', [1, 0, 7], {}]];
function demoPatch(n) { const [name, on, more] = DEMO[n % 8], d = initPatch(); for (const l of on) put(d, 0x62, 1, slotOf(l)); if (more.par) { const r = PATH.step(PATH.START, more.par, 'parallel', [], { 7: true, 8: true }); if (r.path) setPath(d, r.path); } return setName(d, n < 8 ? `DEMO ${name}` : `DEMO ${name} ${n >> 3}`); }
function simulate() {
  const st = { patches: new Map(), system: initSystem(), maps: initMaps(), now: initNow(), half: null }, patch = (n) => { if (!st.patches.has(n)) st.patches.set(n, demoPatch(n)); return st.patches.get(n); };
  const load = (n) => { const d = patch(n); put(st.system, 0x25, n); st.now[0] = n >> 7; st.now[1] = n & 127; for (let i = 0; i < 9; i++) st.now[N.LOOPS + i] = get(d, 0x62, i); }; load(0);
  const all = (a) => (a < 2 ? st.system : a < FIRST ? st.maps.slice(SIZE * ((a >> 1) - 1), SIZE * (a >> 1)) : patch((a - FIRST) >> 1));
  return { state: { ...st, patch, load }, handle(b) {
    if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [U8([0xf0, 0x7e, 0, 6, 2, 0x41, 0x14, 3, 0, 0, 0x4d, 0, 0, 0, 0xf7])];
    if (!isOwn(b) || (b[2] !== 0 && b[2] !== ANY)) return []; const a = b[8] * 128 + b[9], reply = (m) => U8([...m.slice(0, 2), 0, ...m.slice(3)]);
    if (b[7] === 0x11) {
      if (a === LIVE + 1) return [reply(live(1, st.now[0] * 128 + st.now[1]))]; if (a > LIVE + 2 && a < LIVE + 15) return [reply(message(LIVE + 4, range(11).flatMap((i) => [0, st.now[N.MODE + i]])))];
      if (a & 1 || a >= FIRST + 2 * PATCHES) return []; const last = Math.min(FIRST + 2 * PATCHES - 1, a + b[10] * 128 + b[11] | 1), out = a < FIRST ? range(16) : []; for (let i = Math.max(FIRST, a); i <= last; i++) out.push(i);
      return out.map((x) => reply(message(x, pack(all(x).slice(x & 1 ? HALF : 0, x & 1 ? SIZE : HALF)))));
    }
    const k = blockOf(b);
    if (k) { if (!k.half) st.half = { a, bytes: k.bytes }; else if (st.half?.a === a - 1) { const d = U8([...st.half.bytes, ...k.bytes]); if (k.object === 'patch') st.patches.set(k.i, d); else if (k.object === 'maps') st.maps.set(d, SIZE * k.i); else st.system.set(d); st.half = null; load(Math.min(PATCHES - 1, get(st.system, 0x25))); } return []; }
    const p = parse(b); if (!p || p.address < LIVE || p.data.length !== 2) return []; const at = a - LIVE, v = p.data[0] * 128 + p.data[1];
    if (at === 1 && v < PATCHES) load(v); else if (at >= 4 && at < 15) st.now[N.MODE + at - 4] = Math.min(at === 4 ? 2 : 1, v); return [];
  } };
}

// ------------------------------------------------------------------ definition
const direct = (label, title, at, v) => ({ label, title, run: (api) => api.g.client.send(U8(live(at, v))) });
const step = (label, keys, bytes, more) => ({ label, bytes, accept: (raw) => { const b = blockOf(raw); return !!b && keys.includes(b.key); }, expect: (got) => new Set(got.map((m) => m[8] * 128 + m[9])).size >= 2 * keys.length, timeout: 3000, quiet: 800, ...more });
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: true, notLive: true, cols: 3, patchKinds: ['effect'], namesFrom: ['patch'],
  init: initPatch, params: patchParams, sections: PATCH_SECTIONS, name: nameOf, setName, category: () => 'none', toCommon, fromCommon,
  nameField: { length: 16, label: 'Name', help: 'Letters, digits and signs', get: nameOf, set: (d, t) => setName(d, t) },
  fetch: readPlaying, note: 'Changes reach the ES-8 when you store the patch. Get from device reads the patch being played.',
  layout: [...new Set(patchParams.map((p) => p.group))].map((group) => ({ group, ...(group === 'Loops' ? { wide: true } : {}) })),
  groupInfo: {
    Loops: { draw: drawPath, wide: true, note: 'The way from IN to OUT. Choose a loop, then move it.' }, 'Carry over': { note: 'The effect rings on after its loop goes off. It needs a free mixer: two with a stereo return.' },
    'Lights at the start': { note: 'Lit when the patch comes on; an assign can switch them.' }, 'CTL and EXP outputs': { note: 'With taps set on the System page, a CTL output taps a tempo into a pedal.' },
  },
  toSyx: (d) => patchBlocks(0, d).flat(), fromSyx: patchFrom,
  slots: {
    label: 'Patches', banks: range(10).map((b) => [b, `Banks ${b}0-${b}9`]), count: () => 80, slotLabel: (b, i) => patchName(80 * b + i), name: nameOf, note: () => 'Store writes the editor\'s patch into that memory. The ES-8 plays it two seconds later if it is the current one.',
    recall: (b, i) => live(1, 80 * b + i), play: (api, b, i) => select(api, 80 * b + i), fetch: (api, b, i) => readPatch(api, 80 * b + i), store: (b, i, _ctx, d) => patchBlocks(80 * b + i, d), writable: () => true,
  },
};
const def = {
  identity: { family: [0x14, 3], model: [0, 0] }, sysex: { manufacturer: [0x41], model: MODEL }, deviceId: false, keyboard: false, minGap: 20, gapAfter: (b) => (isBlock(b) ? 50 : 0), // the unit's own dump leaves 50 ms between blocks
  describe, libraryItems, simulate, isOwn, recognise: (raw) => !!blockOf(raw), isRequest: (raw) => isOwn(raw) && raw[7] === 0x11,
  coverage: 'Edits every setting the ES-8 (OS 2.05) stores: 800 patches with the loop structure, mixers, switches, MIDI messages and twelve assigns, the system settings and seven program maps; switches loops, mode and tempo directly. Checked with its own OS in an emulator, not on hardware.',
  fullDump: [step('System settings and program maps', range(8).map((i) => `s${i}`), request(0, 16), { entry: 'System settings', seconds: 1.8 }), ...range(100).map((b) => step(`Bank ${String(b).padStart(2, '0')}`, range(8).map((i) => `p${8 * b + i}`), request(FIRST + 16 * b, 16), { entry: `Banks ${Math.floor(b / 10)}0-${Math.floor(b / 10)}9`, seconds: 1.8 }))],
  objects: [
    patch,
    {
      key: 'now', page: 'Now', icon: '▶', label: 'Now', size: N.SIZE, autoLoad: true, cols: 3, namesFrom: ['patch'], mainlib: false, init: initNow, params: nowParams, fetch: readNow, note: 'What the ES-8 is switching at this moment. Changes work at once and are not stored.',
      receive: (raw, data) => { const d = U8(data), one = takeLive(1)(raw), many = takeLive(4)(raw); if (one) { d[0] = one.v[0] >> 7; d[1] = one.v[0] & 127; return d; } if (many?.v.length === 11) { many.v.forEach((v, i) => { d[N.MODE + i] = v; }); return d; } return null; },
      actions: [
        direct('Bank down', 'As the BANK DOWN switch: a number then chooses the patch', 0x18, 1), direct('Bank up', 'As the BANK UP switch: a number then chooses the patch', 0x17, 1), direct('Tap', 'One tap of the tempo', 0x50, 1),
        { label: 'Store as it is now', title: 'Writes the patch being played, with its loops as they are now, into its own memory', run: async (api) => { const [n] = await readLive(api, 1); if (api.confirm && !(await api.confirm('Store as it is now', `Replace patch ${patchName(n)} in the ES-8 with what it is playing?`, 'Store', true))) return; await api.g.client.send(U8(live(2, n))); api.toast?.(`Patch ${patchName(n)} stored`, 'good'); } },
      ],
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: SIZE, autoLoad: true, notLive: true, cols: 3, namesFrom: ['patch'], mainlib: false, init: initSystem, params: systemParams, sections: SYSTEM_SECTIONS, fetch: async (api) => (await readSystem(api)).system,
      note: 'Changes reach the ES-8 when you send them.', groupInfo: { 'In manual mode': { note: 'The loop each NUMBER switch turns on and off. Automatic follows the order of the loops.' } },
      sendAll: { label: 'Send to ES-8', question: () => 'Replace the system settings of the ES-8?', build: (d) => { known.system = Uint8Array.from(d); return systemBlocks(d); } }, toSyx: (d) => systemBlocks(d).flat(), fromSyx: systemFrom,
    },
    {
      key: 'maps', page: 'Program maps', icon: '▤', label: 'Program maps', size: SIZE * MAPS, autoLoad: true, notLive: true, cols: 4, namesFrom: ['patch'], mainlib: false, init: initMaps, params: mapParams, sections: MAP_SECTIONS, fetch: async (api) => (await readSystem(api)).maps,
      note: 'The patch each program change calls. Bank select CC 0 with value 0-6 chooses the map.',
      sendAll: { label: 'Send to ES-8', question: () => 'Replace the seven program maps of the ES-8?', build: (d) => mapBlocks(d) }, toSyx: (d) => mapBlocks(d).flat(), fromSyx: mapsFrom,
    },
  ],
  requests: [{ label: 'System settings', bytes: () => request(0, 16) }, { label: 'Patch 00-1', bytes: () => request(FIRST) }],
};
export default def;
export const _test = { ROWS, T, known, stereo, patchParams, systemParams, mapParams, nowParams, initPatch, initSystem, initMaps, initNow, pathOf, setPath, carryOf, patchBlocks, systemBlocks, mapBlocks, select, readPatch, NOW_KNOWN, N, SWITCHES };
