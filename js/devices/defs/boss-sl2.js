// Boss SL-2 Slicer: the pattern being played, its 88 stored patterns and the system settings, over USB. Built from the page scripts of BOSS
// TONE STUDIO for SL-2 1.0.0 (read, not run) and the owner's manual; no unit was tried (docs/devices/boss-sl2.md).

import { dt1, intToAddr, parseDt1 } from '../../core/midi/roland.js';
import { readParam } from '../../core/model/memmap.js';
import { downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { byteName } from '../generic/namefield.js';
import { A, lay, range, settings, unit, nameOf, setName } from './boss-500-kit.js';
import { sl2Translator } from './boss-sl2-translate.js';
import * as D from './boss-sl2-data.js';

const MODEL = [0, 0, 0, 0, 0x1d], COUNT = 88, VARIATIONS = 11, LIVE = A(0x20), STEP = A(0, 0x10), SELECT = A(0x7f, 0, 1, 0), U8 = (l) => Uint8Array.from(l);
const S = settings({ MODEL, LISTS: D.LISTS, FMTS: D.FMTS });
const PATTERN = lay(D.PATTERN_BLOCKS.map(([, at, size]) => [LIVE + A(0, ...at), size])), SYSTEM = lay([[A(0x10), D.SYSTEM_SIZE]]), NUMBER = lay([[0, 2]]);
/** The number of a pattern as the knobs show it: type and variation. */
export const patternNumber = (n) => `${Math.floor(n / VARIATIONS) + 1}-${(n % VARIATIONS) + 1}`;
const slotOf = (bank, i) => bank * VARIATIONS + i, moveOf = (n) => (n + 1) * STEP;

// ------------------------------------------------------------------ a pattern
const ONLY_NUMBERS = 'Boss\'s program gives only the numbers.';
/** Lists with the texts of another Boss unit, by the list and not by the setting, so no list is left out: [unit, its list's name in D.L]. */
const LIKE = new Map([...['PATTERN', 'FXTYPE', 'STEPS', 'BAND'].map((l) => [D.L[l], 'MD-500']), ...['RATIO', 'CUTOFF', 'OUTMODE', 'MIXMODE', 'FREQ', 'Q', 'LOWCUT', 'HIGHCUT'].map((l) => [D.L[l], 'GT-1000']), ...['PHASER', 'RATE', 'STEPRATE', 'LOCUT'].map((l) => [D.L[l], 'GT series'])]);
const likeText = (list) => (LIKE.has(list) ? `Names as on the ${LIKE.get(list)}: Boss's SL-2 program gives only numbers.` : '');
const HELP = { 'Start phase': ONLY_NUMBERS, 'Divider|Mode': ONLY_NUMBERS, 'Beat|Beat': ONLY_NUMBERS, 'Step rate': 'Moves in steps at this rate.', Pattern: 'USER: the steps below.', 'Number of steps': 'Steps in one measure.' };
const patternParams = [
  ...S.name(PATTERN, 'INIT PATTERN'),
  ...D.PATTERN_BLOCKS.flatMap(([id, , , section, rows], k) => S.table(PATTERN, PATTERN.parts[k].offset, rows, id.toLowerCase().replace(/\W/g, ''), section, undefined, (r) => {
    const help = [HELP[`${r[7]}|${r[5]}`] ?? HELP[r[5]], likeText(r[6])].filter(Boolean).join(' '); return { ...(help ? { help } : {}), ...(r[5] === 'Number of steps' ? { relayout: true } : {}), ...(r[5] === 'Pattern' ? { options: S.lists[r[6]].map((t, i) => [i, t]), format: undefined, parse: undefined, control: 'list' } : {}) };
  })),
];
const initPattern = () => S.initial(PATTERN, patternParams), SECTIONS = [['slicer1', 'Slicer 1'], ['slicer2', 'Slicer 2'], ['tone', 'Comp, EQ, NS'], ['mod', 'Phaser, flanger'], ['trem', 'Tremolo, overtone'], ['mixer', 'Mixer']].map(([key, label]) => ({ key, label }));
const keyOf = (group, label) => patternParams.find((p) => p.group === group && p.label === label).key, stepsIn = (key) => { const p = patternParams.find((x) => x.key === key); return (d) => [8, 12, 16, 24][readParam(d, p)]; };
const STEP_NOTE = 'Length: how much of the step sounds (0 none, 100 joined to the next). Level: its volume. Band: lets a higher range through the smaller the number. Effect: how much of the effect. Pitch: semitones, for the effect PITCH. The band names are those of the MD-500.';
const stepInfo = (n) => ({ note: STEP_NOTE, steps: { lanes: { length: 'Length', level: 'Level', band: 'Band', effect: 'Effect', pitch: 'Pitch' }, zero: { pitch: 12 }, short: { band: ['–', '1', '2', '3', '4', '5', '6'] }, end: stepsIn(keyOf(`Slicer ${n}`, 'Number of steps')) } });
const k = (l) => keyOf('EQ', l);
const eq = { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: k('Low gain'), label: 'Low' }, { type: 'peak', freq: k('Low-mid frequency'), q: k('Low-mid Q'), gain: k('Low-mid gain'), label: 'Low-mid' }, { type: 'peak', freq: k('High-mid frequency'), q: k('High-mid Q'), gain: k('High-mid gain'), label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: k('High gain'), label: 'High' }] };

// ------------------------------------------------------------------ files of BOSS TONE STUDIO (.tsl, a liveset)
const hex2 = (b) => b.toString(16).toUpperCase().padStart(2, '0');
/** The patterns of a .tsl file: [{ name, data }], or null for a file of another kind or unit. */
export function readTsl(bytes) {
  let j; try { j = JSON.parse(new TextDecoder().decode(U8(bytes))); } catch { return null; }
  if (j?.device !== 'SL-2' || !Array.isArray(j.data)) return null;
  const out = [];
  for (const cell of j.data.flat()) {
    if (!cell?.paramSet) continue; const d = initPattern();
    D.PATTERN_BLOCKS.forEach(([id, , size], i) => { const l = cell.paramSet[`PATCH%${id}`]; if (Array.isArray(l)) l.slice(0, size).forEach((t, b) => { const v = Number.parseInt(t, 16); if (v >= 0 && v < 128) d[PATTERN.parts[i].offset + b] = v; }); });
    out.push({ name: nameOf(d), data: d });
  }
  return out.length ? { name: String(j.name ?? 'SL-2 liveset'), patterns: out } : null;
}
export const writeTsl = (data, name = nameOf(data)) => JSON.stringify({ name, formatRev: '0001', device: 'SL-2', data: [[{ memo: { memo: '', isToneCentralPatch: false }, paramSet: Object.fromEntries(D.PATTERN_BLOCKS.map(([id, , size], i) => [`PATCH%${id}`, Array.from(data.slice(PATTERN.parts[i].offset, PATTERN.parts[i].offset + size), hex2)])) }]] });
const tslKind = {
  kind: 'boss-sl2-tsl', label: 'SL-2 liveset', accept: '.tsl', ext: '.tsl', actions: [],
  identify: (bytes) => { const f = readTsl(bytes); return f && { name: f.name, notes: `${f.patterns.length} pattern${f.patterns.length > 1 ? 's' : ''}, a file of BOSS TONE STUDIO` }; },
  patches: (bytes) => (readTsl(bytes)?.patterns ?? []).map((p) => ({ object: 'pattern', name: p.name, data: p.data })),
};
const saveTsl = { label: 'Save as .tsl', title: 'A liveset with this pattern, for BOSS TONE STUDIO', run: (api) => downloadBlob(new TextEncoder().encode(writeTsl(U8(api.data))), `${safeFileName(nameOf(U8(api.data)) || 'pattern')}.tsl`, 'application/json') };

// ------------------------------------------------------------------ system settings, controllers
const systemParams = S.table(SYSTEM, 0, D.SYSTEM, 'sys', undefined, undefined, (r) => ({
  'Output mode': { help: 'FIXED: the same on both outputs. EFX/DIR: effect on A, direct sound on B. The others move the sound between A and B.' }, 'MIDI receive channel': { help: 'For control changes at the MIDI IN jack' },
  'Footswitch does': { help: 'MOMENTARY: the effect is on while you hold it' }, 'Output level': { help: 'The level of the effect sound' },
})[r[5]] ?? {});
const initSystem = () => S.initial(SYSTEM, systemParams);
const cc = (ctx, n, v) => [0xb0 | ((ctx?.channel ?? 0) & 15), n, v];
const LIVE_PARAMS = [
  { key: 'on', label: 'Effect', group: 'Controllers', offset: 0, min: 0, max: 1, default: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'CC 80', send: (v, ctx) => cc(ctx, 80, v ? 127 : 0) },
  { key: 'exp', label: 'Pedal', group: 'Controllers', offset: 1, min: 0, max: 127, default: 127, control: 'fader', help: 'CC 16: the same as a pedal at the CTL/EXP jack', send: (v, ctx) => cc(ctx, 16, v) },
];

// ------------------------------------------------------------------ the unit
const spaces = [
  { key: 'live', object: 'pattern', L: PATTERN, count: 1, name: true, label: () => 'Pattern being played' },
  { key: 'user', object: 'pattern', L: PATTERN, shift: STEP, step: STEP, count: COUNT, name: true, memory: () => true, label: (i) => `Pattern ${patternNumber(i)}` },
  { key: 'system', object: 'system', L: SYSTEM, count: 1, label: () => 'System settings' },
  { key: 'number', object: null, L: NUMBER, count: 1, label: () => 'Number of the pattern' },
];
/** Patterns of the demo unit: our own, a slice pattern and one effect each. */
function demo(s, i) {
  if (s.object === 'system') return initSystem(); if (!s.object) return new Uint8Array(NUMBER.size);
  const d = initPattern(), n = s.key === 'live' ? 0 : i, type = Math.floor(n / VARIATIONS), at = PATTERN.parts[1].offset, gap = 2 + (n % VARIATIONS);
  for (let x = 0; x < 24; x++) { d[at + 4 + x] = x % gap === gap - 1 ? 0 : 40 + ((x * 7 + n) % 50); d[at + 28 + x] = x % 4 ? 70 : 100; }
  if (type === 2 || type === 3) { const b = PATTERN.parts[2].offset; for (let x = 0; x < 24; x++) d[b + 4 + x] = x % gap ? 0 : 60; d[PATTERN.parts[13].offset + 3] = 1; }
  if (type === 4) { d[at + 1] = 0; d[PATTERN.parts[9].offset] = 1; } if (type === 5) { d[at + 2] = 1; for (let x = 0; x < 24; x++) d[at + 100 + x] = 12 + (x % 3) * 4 - 4; } if (type > 5) d[PATTERN.parts[type === 6 ? 5 : 7].offset] = 1;
  return setName(d, `DEMO ${patternNumber(n)}`);
}
const load = (st, n) => { if (n < COUNT) st.mem.set('live:0', U8(st.at(spaces[1], n))); };
const U = unit({
  id: 'sl2', name: 'SL-2', MODEL, family: [0x1d, 0x04], spaces, demo, byBlock: true, selected: load,
  number: { address: 0, digits: 2, select: (n) => [SELECT, [0, n]] },
  command(st, at, [, n]) { if (at !== SELECT || !(n < COUNT)) return []; st.mem.set('number:0', U8([n >> 4, n & 15])); load(st, n); return [dt1(MODEL, 0x10, intToAddr(0), [n >> 4, n & 15])]; },
});
const same = (a, b) => a.every((x, i) => x === b[i]);
const TR = sl2Translator({ params: patternParams, init: initPattern, size: PATTERN.size, textOf: S.textOf, at: (i, o) => PATTERN.parts[i].offset + o });
const FULL = [
  U.step('System settings', 'system:0', SYSTEM, 0, { entry: 'System settings', bytes: U.requests(SYSTEM), seconds: 0.2 }), U.step('Pattern being played', 'live:0', PATTERN, 0, { entry: 'Pattern being played', bytes: U.requests(PATTERN), seconds: 0.6 }),
  ...range(COUNT).map((n) => U.step(`Pattern ${patternNumber(n)}`, `user:${n}`, PATTERN, moveOf(n), { entry: 'Patterns', bytes: U.requests(PATTERN, moveOf(n)), seconds: 0.6 })),
];
const nameOnly = lay([[LIVE, 16]]);

const pattern = {
  key: 'pattern', page: 'Pattern', navGroup: 'sounds', icon: '◆', label: 'Pattern', size: PATTERN.size, autoLoad: true, cols: 3, patchKinds: ['effect'], namesFrom: ['pattern'],
  init: initPattern, params: patternParams, sections: SECTIONS, name: nameOf, setName, category: () => 'none', toCommon: TR.toCommon, fromCommon: TR.fromCommon,
  nameField: { ...byteName({ at: 0, length: 16 }), group: 'Name', help: 'Sixteen letters, digits and signs', send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(LIVE), Array.from(d.slice(0, 16))) },
  fetch: (api) => U.read(api, PATTERN), receive: U.receive(PATTERN), actions: [...U.actions, saveTsl],
  note: 'Edits the pattern being played. Store keeps it under a type and a variation.',
  groupInfo: { EQ: { eq }, 'Slicer 1 steps': stepInfo(1), 'Slicer 2 steps': stepInfo(2) },
  sendAll: { label: 'Send to SL-2', title: 'Replaces the pattern being played, not a stored one', memory: false, build: (d, ctx) => U.messages(PATTERN, d, ctx.deviceId) },
  toSyx: U.toSyx(PATTERN), fromSyx: U.fromSyx('pattern', initPattern),
  slots: {
    label: 'Patterns', banks: D.TYPES.map((t, i) => [i, `${i + 1} ${t}`]), count: () => VARIATIONS, slotLabel: (b, i) => patternNumber(slotOf(b, i)), name: nameOf,
    note: () => 'The type and the variation as on the knobs. Store writes the editor\'s pattern there.',
    play: (api, b, i) => U.select(api, slotOf(b, i), patternNumber(slotOf(b, i))), recall: (b, i, ctx) => U.choose(ctx.deviceId, slotOf(b, i)), fetch: (api, b, i) => U.read(api, PATTERN, moveOf(slotOf(b, i))),
    fetchName: async (api, b, i) => nameOf(await U.read(api, nameOnly, moveOf(slotOf(b, i)))), store: (b, i, ctx, d) => U.messages(PATTERN, d, ctx.deviceId, moveOf(slotOf(b, i))), writable: () => true,
    stored: async (api, b, i, d) => { const ok = same(await U.read(api, PATTERN, moveOf(slotOf(b, i))), U8(d)); if (!ok) api.toast?.('Not stored: the SL-2 did not confirm it', 'warn', 8000); return ok; },
  },
};
const def = {
  ...U.def,
  link: ({ output = '', input = '' } = {}) => (/\bSL-?2\b/i.test(`${output} ${input}`)
    ? { key: 'usb', label: 'USB (SL-2)', short: 'USB', can: ['sysex', 'reply'], note: 'USB: patterns and settings both ways. Control changes go to the MIDI IN jack.' }
    : { key: 'din', label: `MIDI ("${output}")`, short: 'MIDI', can: ['cc'], note: 'MIDI IN jack (TRS): control changes and clock only. For patterns use the USB port.' }),
  linkNeeds: { sysex: 'the USB port of the SL-2', reply: 'the USB port of the SL-2', cc: 'the MIDI IN jack of the SL-2' },
  coverage: 'Edits what the address map of Boss\'s own program has for the SL-2: patterns with both slicers and all effects, the 88 stored patterns and the system settings. Not checked on hardware.',
  /** Why a message of a file does not go to the unit, or null. */
  skipOnSend(msg) {
    const raw = U8(msg); if (!U.def.isOwn(raw)) return null; const p = parseDt1(raw, MODEL);
    if (p && !p.ok) return 'a damaged message (checksum)';
    const at = p ? U.own(raw)?.at : U.place(raw.slice(9, 13).reduce((a, b) => a * 128 + b, 0));
    return !at ? 'an address this editor does not know' : p && at.key === 'number:0' ? 'the number of the pattern: choose it on the unit or in the list' : p && p.data.length > at.left ? 'data past the end of its block' : null;
  },
  speedTest: { target: { object: 'pattern', label: 'Pattern being played' } }, fullDump: FULL, files: [tslKind],
  objects: [
    pattern,
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: SYSTEM.size, autoLoad: true, cols: 3, mainlib: false, init: initSystem, params: systemParams, fetch: (api) => U.read(api, SYSTEM), receive: U.receive(SYSTEM),
      note: 'Changes go to the SL-2 as you make them.',
      sendAll: { label: 'Send to SL-2', question: () => 'Replace all system settings of the SL-2?', memory: true, build: (d, ctx) => U.messages(SYSTEM, d, ctx.deviceId) }, toSyx: U.toSyx(SYSTEM), fromSyx: U.fromSyx('system', initSystem),
    },
    {
      key: 'live', page: 'Play', icon: '▶', label: 'Play', size: 2, cols: 3, mainlib: false, needs: 'cc', init: () => Uint8Array.of(1, 127), params: LIVE_PARAMS, name: () => '', note: 'Control changes for the MIDI IN jack.',
      actions: [{ label: 'Tap tempo', title: 'CC 81: press it in time', needs: 'cc', run: (api) => { api.send(cc(api.ctx, 81, 127)); } }],
      sendAll: { label: 'Send', title: 'Sends both controllers', needs: 'cc', memory: false, build: (d, ctx) => [cc(ctx, 80, d[0] ? 127 : 0), cc(ctx, 16, d[1])] },
    },
  ],
  requests: [{ label: 'Pattern being played', bytes: U.requests(PATTERN) }, { label: 'System settings', bytes: U.requests(SYSTEM) }],
};
export default def;
export const _test = { U, S, D, PATTERN, SYSTEM, COUNT, moveOf, patternParams, systemParams, initPattern, SELECT, MODEL, spaces };
