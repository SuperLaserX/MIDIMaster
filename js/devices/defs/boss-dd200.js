// Boss DD-200 digital delay pedal, from its OS 1.14 (docs/devices/boss-dd200.md). Over MIDI it takes Program Change (its
// memories, through its program map) and Control Change (knobs, switches, pedal; numbers chosen on the unit), and sends the
// same. Its memories and settings cannot be read or written, so named delays, the program map and the numbers live here.

import { programChoices } from '../generic/program-list.js';
import { byteName } from '../generic/namefield.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { fromCc } from './boss-sy200.js';

const ID = 'boss-dd200';
// ------------------------------------------------------------------ the modes
const HEADS3 = ['1', '2', '3', '1.2', '1.3', '2.3', '1.2.3'], HEADS4 = ['1', '2', '3', '4', '1.2', '2.3', '3.4', '1.3', '2.4', '1.2.3', '2.3.4', 'All'];
const dotted = (l) => [...l, ...l.map((t) => `${t}.`)].map((t, i) => [i, t]);
/** In the order of the unit: name, time in ms, what the PARAM knob sets (20001400h and the settings table of the OS). */
export const MODES = [
  { name: 'Standard', time: [1, 5000], param: { help: 'Attack of the delay sound.', max: 10 } },
  { name: 'Analog', time: [20, 3000], param: { help: 'Character of the delay sound and its distortion.', max: 100 } },
  { name: 'Tape', time: [1, 5000], param: { help: 'Which of the three playback heads sound. With a dot: distortion added.', max: 13, label: 'PARAM: heads', options: dotted(HEADS3) } },
  { name: 'Drum', time: [1, 5000], param: { help: 'Which of the four playback heads sound. With a dot: distortion added.', max: 23, label: 'PARAM: heads', options: dotted(HEADS4) } },
  { name: 'Shimmer', time: [1, 2500], param: { help: 'Brilliance of the delay sound.', max: 100 } },
  { name: 'Tera Echo', time: [1, 700], param: { help: 'Amount of its own character.', max: 100 } },
  { name: 'Pad Echo', time: [1, 5000], param: { help: 'Attack of the effect sound.', max: 100 } },
  { name: 'Pattern', time: [1, 5000], param: { help: 'Pattern of the 16 delays.', max: 9, label: 'PARAM: pattern', options: Array.from({ length: 10 }, (_, i) => [i, `P${String(i + 1).padStart(2, '0')}`]) } },
  { name: 'Lo-Fi', time: [1, 5000], param: { help: 'Distortion of the effect sound.', max: 100 } },
  { name: 'Dual', time: [1, 2500], param: { help: 'The second time, in percent of the first.', min: 1, max: 100, label: 'PARAM: 2nd time', unit: '%' } },
  { name: 'Ducking', time: [1, 5000], param: { help: 'Sensitivity. Higher: it reacts to softer playing.', max: 100 } },
  { name: 'Reverse', time: [1, 2500], param: { help: 'Attack of the delay sound.', max: 10 } },
];
const START = [0, 0, 0, 0, 0, 0, 0, 0, 0, 75, 0, 0]; // the PARAM value of a new memory in each mode

// ------------------------------------------------------------------ values <-> controllers, as the OS turns them
const spread = (v, a, b, c, d) => c + Math.trunc(((v - a) * (d - c) + Math.trunc((b - a) / 2)) / (b - a)); // 01012928
const LO14 = 0x80, HI14 = 0x3f7f;
/** The lowest CC that sets a value of a knob. */
export const ccFor = (v, lo, hi) => { for (let c = 0; c < 128; c++) if (fromCc(c, lo, hi) >= v) return c; return 127; };
/** A time in ms to 14 bits (number n: the high half, n + 32: the low half), and back. */
export const timeTo14 = (v, [lo, hi]) => (v <= lo ? 0 : v >= hi ? 0x3fff : spread(v, lo + 1, hi - 1, LO14, HI14));
export const timeFrom14 = (c, [lo, hi]) => (c < LO14 ? lo : c > HI14 ? hi : spread(c, LO14, HI14, lo + 1, hi - 1));
/** On a number from 64 up there is one controller of 7 bits. */
export const timeTo7 = (v, [lo, hi]) => spread(v, lo, hi, 0, 127);
export const timeFrom7 = (c, [lo, hi]) => spread(c, 0, 127, lo, hi);

// ------------------------------------------------------------------ the controller numbers and the program map
// [control, name on the unit, what it is, factory number]
export const CONTROLS = [
  ['time', 'TMC', 'TIME', 17], ['feedback', 'FBC', 'FEEDBACK', 18], ['level', 'ELC', 'E.LEVEL', 19], ['param', 'PRC', 'PARAM', 22], ['tone', 'TNC', 'TONE', 20], ['mod', 'MDC', 'MOD DEPTH', 21],
  ['sw', 'SWC', 'ON/OFF switch', 28], ['memsw', 'MEC', 'MEMORY/TAP switch', 82], ['ctl1', 'C1C', 'CTL 1', 80], ['ctl2', 'C2C', 'CTL 2', 81], ['exp', 'EPC', 'EXP pedal', 16], ['on', 'EFC', 'Effect on / off', 27],
];
const NUMBERS = [[0, 'OFF'], ...[...Array(31).keys()].map((i) => [i + 1, `#${i + 1}`]), ...[...Array(32).keys()].map((i) => [i + 64, `#${i + 64}`])];
const VALID = new Set(NUMBERS.map(([n]) => n));
const factoryNumbers = () => Uint8Array.from(CONTROLS, (c) => c[3]);
const factoryMap = () => Uint8Array.from({ length: 128 }, (_, i) => i + 1); // 0 OFF, 1 MANUAL, 2-128 memory 1-127
/** What is set on a page and kept in this browser: the unit cannot tell it. */
function kept(what, start, ok) {
  try { const a = JSON.parse(globalThis.localStorage?.getItem(`midimaster:${ID}:${what}`) ?? 'null'); if (a?.length === start().length && a.every(ok)) return Uint8Array.from(a); } catch { /* none kept */ }
  return start();
}
const keep = (what) => (d) => { try { globalThis.localStorage?.setItem(`midimaster:${ID}:${what}`, JSON.stringify(Array.from(d))); } catch { /* not kept */ } };
const numbers = () => kept('cc', factoryNumbers, (n) => VALID.has(n));
const programMap = () => kept('map', factoryMap, (n) => Number.isInteger(n) && n >= 0 && n <= 128);
const numberOf = (ctx, key) => (ctx?.data?.setup ?? numbers())[CONTROLS.findIndex((c) => c[0] === key)];
const mapOf = (ctx) => ctx?.data?.map ?? programMap();
const chan = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ the pages' bytes
const NAME = 16;
const S = { mode: 16, time: 17, feedback: 19, level: 20, tone: 21, mod: 22, param: 23 }, SOUND = 24; // a delay; time in two bytes
const U = { memory: 0, on: 1, sw: 2, memsw: 3, ctl1: 4, ctl2: 5, exp: 6 }, PLAY = 7;
const modeOf = (d) => MODES[d[S.mode]] ?? MODES[0];
const timeOf = (d) => (d[S.time] << 8) | d[S.time + 1];
const putTime = (d, v) => { d[S.time] = v >> 8; d[S.time + 1] = v & 255; };
const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const RANGE = { feedback: () => [0, 100], level: () => [0, 120], tone: () => [0, 100], mod: () => [0, 100], param: (d) => [modeOf(d).param.min ?? 0, modeOf(d).param.max] };
/** Keeps the time and PARAM in what the mode takes. */
function fit(d) { const [lo, hi] = modeOf(d).time, [a, b] = RANGE.param(d); putTime(d, lim(timeOf(d), lo, hi)); d[S.param] = lim(d[S.param], a, b); return d; }
const name = byteName({ at: 0, length: NAME });
/** The sound of a new memory: 400 ms, feedback 50, level 60, tone 50. */
export function initSound() { const d = new Uint8Array(SOUND); name.set(d, 'New delay'); putTime(d, 400); d.set([50, 60, 50, 0, 0], S.feedback); return d; }
const initPlay = () => { const d = new Uint8Array(PLAY); d[U.on] = 1; return d; };

// ------------------------------------------------------------------ messages
const KNOBS = ['time', 'feedback', 'level', 'param', 'tone', 'mod'];
/** The messages that set a knob to its value on the page; none when its number is OFF. */
export function knobMsgs(key, d, ctx) {
  const n = numberOf(ctx, key), s = 0xb0 | chan(ctx);
  if (!n) return [];
  if (key !== 'time') return [[s, n, ccFor(d[S[key]], ...RANGE[key](d))]];
  const range = modeOf(d).time, v = lim(timeOf(d), ...range);
  if (n >= 64) return [[s, n, timeTo7(v, range)]];
  const c = timeTo14(v, range);
  return [[s, n, c >> 7], [s, n + 32, c & 127]];
}
const switchMsgs = (key, d, ctx) => { const n = numberOf(ctx, key); return n ? [[0xb0 | chan(ctx), n, key === 'exp' ? d[U.exp] & 127 : d[U[key]] ? 127 : 0]] : []; };
/** The Program Change that selects a memory (0 = MANUAL) through the program map; none when no program does. */
export function memoryMsgs(memory, ctx) { const p = mapOf(ctx).indexOf(memory + 1); return p < 0 ? [] : [[0xc0 | chan(ctx), p]]; }

/**
 * Follows what the DD-200 sends as it is played: { sound } or { play } with the new page, or null. A knob is sent as its own
 * position, so the value is the one the unit makes of it. `st` holds the two halves of the time; `memoryOf` turns a program
 * number into a memory: the unit sends the memory itself (01015A76h), but takes one through its map (the simulator).
 */
export function follow(raw, data, ctx, st = {}, memoryOf = (p) => p) {
  if (!raw || (raw[0] & 15) !== chan(ctx)) return null;
  const kind = raw[0] & 0xf0, play = () => Uint8Array.from(data.play ?? initPlay());
  if (kind === 0xc0) { const p = play(), m = memoryOf(raw[1] & 127); if (m < 0) p[U.on] = 0; else { p[U.memory] = m; p[U.on] = 1; } return { play: p }; }
  if (kind !== 0xb0) return null;
  const [, n, v] = raw, out = {}, sound = () => (out.sound ??= Uint8Array.from(data.sound ?? initSound()));
  for (const [key] of CONTROLS) {
    const own = numberOf(ctx, key), low = key === 'time' && own && own < 32 && n === own + 32;
    if (!own || (own !== n && !low)) continue;
    if (key === 'time') {
      const d = sound(), range = modeOf(d).time;
      if (own >= 64) { putTime(d, timeFrom7(v, range)); continue; }
      if (low) st.lsb = v; else st.msb = v;
      putTime(d, timeFrom14(((st.msb ?? 0) << 7) | (st.lsb ?? 0), range));
    } else if (KNOBS.includes(key)) { const d = sound(); d[S[key]] = fromCc(v, ...RANGE[key](d)); }
    else (out.play ??= play())[U[key]] = key === 'exp' ? v : Number(v >= 64);
  }
  return out.sound || out.play ? out : null;
}

// ------------------------------------------------------------------ parameters
/** A control goes grey when its number is OFF. */
const wired = (key, more) => (d, ctx) => ({ ...more?.(d), ...(numberOf(ctx, key) ? {} : { readOnly: true, help: 'Its controller number is OFF on the CC numbers page.' }) });
const knob = (key, label, max, help, extra = {}) => ({ key, label, group: 'Knobs', offset: S[key], size: 1, min: 0, max, help, send: (_v, ctx, d) => knobMsgs(key, d, ctx), dynamic: wired(key), ...extra });
const nothing = () => null;
export const SOUND_PARAMS = [
  { key: 'mode', label: 'Mode', group: 'Mode', offset: S.mode, size: 1, min: 0, max: 11, options: MODES.map((m, i) => [i, m.name]), help: 'Set it to match the MODE knob: MIDI cannot turn that knob.', send: nothing, after: (d) => { d[S.param] = START[d[S.mode]] ?? 0; fit(d); }, relayout: true },
  knob('time', 'TIME', 5000, 'The longest time depends on the mode.', { size: 2, min: 1, unit: 'ms', dynamic: wired('time', (d) => ({ min: modeOf(d).time[0], max: modeOf(d).time[1] })) }),
  knob('feedback', 'FEEDBACK', 100, 'How much of the delay comes back.'),
  knob('level', 'E.LEVEL', 120, 'Level of the delay.', { dynamic: wired('level', (d) => (d[S.mode] === 11 ? { help: 'Level of the delay. The highest value cuts the direct sound.' } : {})) }),
  knob('param', 'PARAM', 100, 'What it does depends on the mode.', { dynamic: wired('param', (d) => ({ min: 0, ...modeOf(d).param })) }),
  knob('tone', 'TONE', 100, 'Tone of the delay. 50 is flat, more is brighter.'),
  knob('mod', 'MOD DEPTH', 100, 'Depth of the modulation.'),
];
const press = (key, label, help) => ({ key, label, group: 'Switches and pedal', offset: U[key], size: 1, min: 0, max: 1, options: [[0, 'Released'], [1, 'Pressed']], control: 'switch', help, send: (_v, ctx, d) => switchMsgs(key, d, ctx), dynamic: wired(key) });
const memoryLabel = (n) => (n ? `Memory ${n}` : 'MANUAL');
/** The memories a program selects; the one shown stays in the list. */
const reachable = (d, ctx) => { const map = mapOf(ctx); return programChoices(ctx, { object: 'play', values: [...Array(128).keys()].filter((m) => m === d[U.memory] || map.includes(m + 1)), label: memoryLabel }); };
export const PLAY_PARAMS = [
  { key: 'memory', label: 'Memory', group: 'Memory', offset: U.memory, size: 1, min: 0, max: 127, options: programChoices(null, { count: 128, label: memoryLabel }), dynamic: (d, ctx) => ({ options: reachable(d, ctx) }), help: 'Selects a memory with the program that points to it on the Program map page.', send: (v, ctx) => memoryMsgs(v, ctx) },
  { ...press('on', 'Effect', 'The delay on or off.'), group: 'Memory', options: [[0, 'Off'], [1, 'On']] },
  press('sw', 'ON/OFF switch', 'Acts as the [ON/OFF] switch, with its function SWF of the menu.'),
  press('memsw', 'MEMORY/TAP switch', 'Acts as the [MEMORY/TAP] switch, with its function MFC of the menu. From the factory: the next memory when released.'),
  press('ctl1', 'CTL 1', 'Acts as a footswitch on CTL 1, with its function C1F of the menu.'),
  press('ctl2', 'CTL 2', 'Acts as a footswitch on CTL 2, with its function C2F of the menu.'),
  { key: 'exp', label: 'EXP pedal', group: 'Switches and pedal', offset: U.exp, size: 1, min: 0, max: 127, help: 'Acts as the expression pedal, with its function EPF of the menu.', send: (_v, ctx, d) => switchMsgs('exp', d, ctx), dynamic: wired('exp') },
];
const TARGETS = [[0, 'OFF (effect off)'], ...[...Array(128).keys()].map((m) => [m + 1, memoryLabel(m)])];
const MAP_PARAMS = Array.from({ length: 128 }, (_, i) => ({ key: `p${i + 1}`, label: `P${i + 1}`, group: `Programs ${(i >> 5) * 32 + 1}-${(i >> 5) * 32 + 32}`, offset: i, size: 1, min: 0, max: 128, options: TARGETS, control: 'list', help: `${memoryLabel(i)} from the factory.`, send: nothing, after: keep('map') }));
const SETUP_PARAMS = CONTROLS.map(([key, short, label, n], i) => ({ key: `cc_${key}`, label: `${short} (${label})`, group: 'Controller numbers', offset: i, size: 1, min: 0, max: 95, options: NUMBERS, control: 'list', help: `#${n} from the factory.`, send: nothing, after: keep('cc') }));

// ------------------------------------------------------------------ Head Library: the delay as the shared model's effects
const num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v));
export function toCommon(d) {
  const mode = modeOf(d).name, data = Array.from(d), effects = { delay: { type: d[S.mode] ? `Delay, ${mode.toLowerCase()}` : 'Delay', ms: timeOf(d), feedback: d[S.feedback] / 100, level: d[S.level] / 120 } };
  if (d[S.mod]) effects.modulation = { type: 'Chorus', depth: d[S.mod] / 100, level: 1 };
  return { model: COMMON_MODEL, kind: 'effect', name: name.get(d), effects, extra: { family: ID, model: ID, data, match: hashBytes(data) } };
}
const KINDS = [[/revers/i, 11], [/tera/i, 5], [/shimmer/i, 4], [/drum/i, 3], [/tape/i, 2], [/analog|bbd|vintage/i, 1], [/pattern|multi/i, 7], [/lo.?fi/i, 8], [/dual/i, 9], [/duck/i, 10], [/pad/i, 6]];
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra, d = initSound(), fx = c?.effects ?? {};
  if (x?.family === ID && Array.isArray(x.data) && x.data.length === SOUND) { d.set(x.data); d[S.mode] = Math.min(11, d[S.mode]); if (c.name) name.set(d, c.name); r.mapped.push('Delay (exact)'); return { data: fit(d), report: r }; }
  if (c?.name) name.set(d, c.name);
  const delay = fx.delay && (fx.delay.level ?? 1) > 0 ? fx.delay : null, mod = fx.modulation ?? fx.chorus;
  if (delay) {
    d[S.mode] = KINDS.find(([re]) => re.test(String(delay.type ?? '')))?.[1] ?? 0; d[S.param] = START[d[S.mode]];
    const ms = num(delay.ms) ? delay.ms : num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN, [lo, hi] = modeOf(d).time;
    if (num(ms)) { putTime(d, lim(ms, lo, hi)); if (ms < lo || ms > hi) r.approximated.push(`Delay time: ${modeOf(d).name} takes ${lo} to ${hi} ms`); }
    if (num(delay.feedback)) d[S.feedback] = Math.round(100 * part(delay.feedback));
    if (num(delay.level)) d[S.level] = Math.round(120 * part(delay.level));
    r.mapped.push('Delay');
    if (mod && (mod.level ?? 1) > 0 && num(mod.depth)) { d[S.mod] = Math.round(100 * part(mod.depth)); r.approximated.push('Modulation: depth only'); } else if (mod) r.dropped.push('Effect modulation');
  } else { d[S.level] = 0; r.dropped.push('No delay in this sound: the level is 0'); }
  for (const [k, v] of Object.entries(fx)) if (v && !['delay', 'modulation', 'chorus'].includes(k)) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidy(r) };
}

// ------------------------------------------------------------------ following the unit
const following = new WeakMap();
function startFollowing(api) {
  const { g } = api, st = {};
  following.get(g)?.();
  const off = g.transport?.on?.('midi', (raw) => {
    for (const [key, d] of Object.entries(follow(raw, g.objectData, g.ctx, st) ?? {})) { g.objectData[key] = d; g.emit?.('object', key); }
  });
  if (typeof off === 'function') following.set(g, off);
}

// ------------------------------------------------------------------ demo mode
export function simulate() {
  const st = { sound: initSound(), play: initPlay(), half: {} }, ctx = { channel: 0, data: { setup: factoryNumbers(), map: factoryMap() } };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x60, 3, 0, 0, 0, 0, 0, 0, 0xf7])] : [];
      Object.assign(st, follow(b, st, ctx, st.half, (p) => ctx.data.map[p] - 1));
      return [];
    },
  };
}

const MENU = 'Press [TAP DIVISION] and [MEMORY] together, turn and press [TIME]';
const def = {
  simulate,
  keyboard: false, deviceId: false, // Program Change and Control Change only (OS 1.14)
  unitSetup: [
    { name: 'CCI (CC IN)', value: 'ON', where: MENU, need: 'every knob and switch of this editor.', required: true, more: 'OFF from the factory.' },
    { name: 'RCH (receive channel)', value: '1', where: MENU, need: 'everything this editor sends.', required: true, more: '1 from the factory. For another channel set the MIDI channel here to match.' },
    { name: 'CCO (CC OUT)', value: 'ON', where: MENU, need: 'the editor to follow the unit\'s knobs.', more: 'OFF from the factory. TCH stays at its factory setting, the receive channel.' },
    { name: 'PIN (PC IN)', value: 'ON', where: MENU, need: 'the choice of a memory.', more: 'ON from the factory.' },
  ],
  coverage: 'Sets everything the DD-200 (OS 1.14) takes over MIDI: the six knobs, the memories through its program map, the switches and the expression pedal, both ways. Named delays are kept in the library here. Not covered, as it has no message for them: reading or storing a memory, the mode, the menu settings. Checked with its own OS in an emulator, not on hardware.',
  identity: { family: [0x60, 0x03], model: [0x00, 0x00] },
  minGap: 5,
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI ("${output}")`, short: 'MIDI', can: ['cc', 'pc', 'reply'], note: 'The USB port is only for updates: use the MIDI jacks (TRS).' }),
  linkNeeds: { sysex: 'SysEx, which the DD-200 does not take', notes: 'notes, which the DD-200 does not take' },
  describe(raw) {
    if ((raw?.[0] & 0xf0) !== 0xb0 || !raw[1]) return null;
    const own = numbers(), i = own.indexOf(raw[1]);
    if (i >= 0) return `DD-200 ${CONTROLS[i][2]} ${raw[2]}`;
    return own[0] && own[0] < 32 && raw[1] === own[0] + 32 ? `DD-200 TIME, low half ${raw[2]}` : null;
  },
  connectTasks: [{ label: 'Following the DD-200', run: async (api) => startFollowing(api) }],
  objects: [
    {
      key: 'sound', page: 'Delay', icon: '◆', label: 'Delay', size: SOUND, cols: 3, needs: 'cc',
      init: initSound, params: SOUND_PARAMS, name: (d) => name.get(d),
      nameField: { ...name, help: 'Kept here and in the library: the DD-200 has no names' },
      layout: [{ group: 'Mode' }, { group: 'Knobs' }],
      groupInfo: { Mode: { note: 'Turn the MODE knob of the DD-200 to the same mode.' } },
      note: 'Sets the knobs of the DD-200 and follows them. To keep a sound in the unit, write it there.',
      sendAll: { label: 'Send the knobs', title: 'Sets the six knobs of the DD-200 to the values shown (not stored)', memory: false, build: (d, ctx) => KNOBS.flatMap((k) => knobMsgs(k, d, ctx)) },
      toCommon, fromCommon,
    },
    {
      key: 'play', mainlib: false, page: 'Play', icon: '▶', label: 'Play', size: PLAY, cols: 3, needs: 'cc',
      init: initPlay, params: PLAY_PARAMS, name: () => '', layout: [{ group: 'Memory' }, { group: 'Switches and pedal' }],
      note: 'The DD-200 cannot tell what a memory holds: the Delay page keeps its values when you choose one.',
    },
    {
      key: 'map', mainlib: false, page: 'Program map', icon: '▤', label: 'Program map', size: 128, notLive: true, cols: 4,
      init: programMap, params: MAP_PARAMS, name: () => '',
      note: 'Set these as they are in the DD-200 (P1 to P128 in its menu). They are kept in this browser; nothing is sent.',
      actions: [{ label: 'Factory map', title: 'The map the DD-200 ships with', run: (api) => { const d = factoryMap(); keep('map')(d); api.setData(d); } }],
    },
    {
      key: 'setup', mainlib: false, page: 'CC numbers', icon: '⚙', label: 'CC numbers', size: CONTROLS.length, notLive: true, cols: 3,
      init: numbers, params: SETUP_PARAMS, name: () => '',
      note: 'Set these as they are in the MIDI settings of the DD-200. They are kept in this browser; nothing is sent.',
      actions: [{ label: 'Factory numbers', title: 'The numbers the DD-200 ships with', run: (api) => { const d = factoryNumbers(); keep('cc')(d); api.setData(d); } }],
    },
  ],
};
export default def;

export const _test = { S, U, factoryNumbers, factoryMap, startFollowing, timeOf, putTime, fit };
