// Boss VE-500 vocal performer: patches and system settings, from its OS 1.10 (docs/devices/boss-ve500.md).
// Harmony or vocoder, pitch correction, enhancer, four effects, two reverbs and a looper. 99 user patches, 50 presets.

import { dt1, intToAddr } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { programChoices } from '../generic/program-list.js';
import { A, lay, range, settings, unit, nameOf, setName } from './boss-500-kit.js';
import { ve500Translator } from './boss-500-translate.js';
import * as D from './boss-ve500-data.js';

const MODEL = [0, 0, 0, 0x55], USER = 99, PRESET = 50, COUNT = USER + PRESET, STEP = A(0, 0x10), TEMP = A(0x20), SYS0 = 42;
const S = settings({ MODEL, LISTS: D.LISTS, FMTS: D.FMTS });
const PATCH = lay(D.PATCH_BLOCKS.map(([a, n]) => [TEMP + 128 * a, n])), SYSTEM = lay(D.SYSTEM_BLOCKS.map(([a, n]) => [A(0x10) + 128 * a, n])), PLAY = lay([[0, 2], [A(0x30), 8]]);
const at = (b, o) => (b < SYS0 ? PATCH.parts[b] : SYSTEM.parts[b - SYS0]).offset + o;
export const patchName = (n) => (n < USER ? `U${String(n + 1).padStart(2, '0')}` : `P${String(n - USER + 1).padStart(2, '0')}`);
const slotOf = (n) => (n < USER ? [0, n] : [1, n - USER]), numberOf = (bank, i) => bank * USER + i;
const patchChoices = (ctx) => programChoices(ctx, { object: 'patch', values: range(COUNT), label: patchName, slot: slotOf });
const patchList = { format: undefined, parse: undefined, options: patchChoices(null), dynamic: (_d, ctx) => ({ options: patchChoices(ctx) }) };

// ------------------------------------------------------------------ blocks
/** Which table a block has: patch 0-41, system 42-70. */
const TABLES = { 1: 'BEND', 2: 'ENHANCE', 3: 'PITCH', 4: 'ZONE', 5: 'LEAD', 6: 'HARMONY', 7: 'VOICE', 8: 'ZONE', 9: 'VOICE', 10: 'ZONE', 11: 'VOICE', 12: 'ZONE', 13: 'VOCODER', ...Object.fromEntries([14, 15, 16, 17].map((b) => [b, 'INTERVAL'])), ...Object.fromEntries([18, 19, 20, 21].map((b) => [b, 'FX'])), 22: 'REVERB', 23: 'REVERB', 24: 'LOOP', 25: 'KEY', 26: 'ZONE', 27: 'MASTER', 28: 'STRUCTURE', 29: 'STRUCTURE', 30: 'REVERBS', 31: 'BPM', 32: 'CONTROLS', 33: 'SENS', ...Object.fromEntries(range(8).map((i) => [34 + i, 'ASSIGN'])),
  42: 'S_PANEL', 43: 'S_MIDI', 44: 'S_USB', 45: 'S_TUNER', 46: 'S_PREFER', 47: 'S_INPUT', ...Object.fromEntries([48, 49, 50, 51, 52, 54, 55, 56, 57, 58].map((b) => [b, 'S_EQ'])), 53: 'S_OUTPUT', 59: 'ENHANCE', 60: 'REVERB', 61: 'REVERB', 62: 'KEY', 63: 'REVERBS', 64: 'BPM', 65: 'CONTROLS', 66: 'ZONE', 67: 'ZONE', 68: 'ZONE', 69: 'ZONE', 70: 'ZONE' };
const rowsOf = (b) => { const own = new Map(D.DEFAULTS[b] ?? []); return D[TABLES[b]].map((r) => (own.has(r[0]) ? r.with(4, own.get(r[0])) : r)); };
/** The settings of a block on a page and card; more(row) -> extra fields. */
const block = (b, section, group, more) => { const L = b < SYS0 ? PATCH : SYSTEM; return S.table(L, at(b, 0), rowsOf(b), `b${b}`, section, group, more); };
const hideWhen = (test) => ({ dynamic: (d) => (test(d) ? { hidden: true } : {}) });
const enhance = (b, section) => block(b, section, 'Enhance', (r) => ({ group: r[0] >= 4 ? 'Enhance EQ' : 'Enhance' }));
const eqGraph = (b, o) => { const k = (x) => `b${b}_${o[x]}`; return { eq: { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: k(0), label: 'Low' }, { type: 'peak', freq: k(2), q: k(3), gain: k(1), label: 'Low-mid' }, { type: 'peak', freq: k(5), q: k(6), gain: k(4), label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: k(7), label: 'High' }] } }; };
const ENH_EQ = [4, 7, 8, 9, 10, 11, 12, 5], SYS_EQ = [0, 3, 4, 5, 6, 7, 8, 1];
const zone = (b, section, group) => { const ps = block(b, section, group); S.pair(b < SYS0 ? PATCH : SYSTEM, ps[1], ps[2]); return ps; };
const reverbs = (first, section, both) => [...block(first, section, 'Reverb 1'), ...block(first + 1, section, 'Reverb 2'), ...block(both, section, 'Both reverbs')];
const key = (b, section) => block(b, section, 'Key', (r) => (r[5] === 'Key' ? { help: 'Used while key detection finds no key, and always when it is off' } : {}));
const PEDALS = ['DOWN', 'UP', 'HARMONY', 'FX1', 'FX2'], SWITCHES = ['CTL1', 'CTL2', 'MEM/MAN', 'BYPASS'];
/** Five footswitches with a light, the EXP pedal, four switches. */
const controls = (b, section, onlySystem) => block(b, section, undefined, (r) => {
  const o = r[0], group = o < 25 ? PEDALS[Math.floor(o / 5)] : o < 30 ? 'EXP' : SWITCHES[Math.floor((o - 30) / 3)];
  return { group, ...(group === 'MEM/MAN' || group === 'BYPASS' ? (onlySystem ? {} : { hidden: true }) : {}), ...(r[5] === 'Action' ? { help: 'What the press does while the mode is MOMENT' } : {}) };
});

// ------------------------------------------------------------------ assigns
const ROW = {}; for (const b of Object.keys(TABLES)) if (TABLES[b] !== 'ASSIGN') ROW[b] = new Map(rowsOf(Number(b)).map((r) => [r[0], r]));
const T = { cc: 740, categories: D.TARGETS.map(([c]) => c), list: D.TARGETS.flatMap(([category, , list]) => list.map(([label, b, o, lo, hi]) => ({ category, label, row: b < 0 ? (category === 'MIDI' ? [0, 1, 0, 127, 0, '', null] : undefined) : ROW[b].get(o), start: lo === undefined ? null : [Math.max(lo, ROW[b]?.get(o)[2] ?? 0), hi] }))) };
const FIELDS = ['on', 'src', 'mode', 'target', 'cc', 'min', 'max', 'lo', 'hi', 'rate', 'form', 'wtrig', 'itrig', 'itime', 'icurve'];

// ------------------------------------------------------------------ one patch
const LEAD_VOCODER = (d) => d[at(5, 0)] === 1, FADES = { linear: [6, 7], loop: [8, 9] }, ONE_SHOT = at(24, 0), FADE_MODE = at(24, 5);
const linear = (d) => !!d[ONE_SHOT] || d[FADE_MODE] === 1;
const loopMore = (r) => {
  if (r[0] === 0 || r[0] === 5) return { relayout: true, ...(r[0] === 5 ? hideWhen((d) => !!d[ONE_SHOT]) : {}) };
  if (FADES.linear.includes(r[0])) return hideWhen((d) => !linear(d));
  if (FADES.loop.includes(r[0])) return hideWhen(linear);
  if (r[0] === 11 || r[0] === 3) return hideWhen((d) => !!d[ONE_SHOT]);
  return {};
};
/** The voice by detected key and by the key that is set: the unit keeps the two in step, by names. */
const TO_SET = [0, 1, 2, 4, 6, 7, 9, 11, 12, 13, 14, 15], TO_DETECTED = [0, 1, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 8, 9, 10, 11];
const voicePart = (b, o) => { const a = at(b, 0); return { control: 'list', relayout: true, get: (d) => d[a + o], set: (d, v) => { d[a + o] = v; d[a + 1 - o] = (o ? TO_DETECTED : TO_SET)[v]; }, send: S.sender(PATCH, [[a, 2]]) }; };
const patchParams = [
  ...S.name(PATCH, 'INIT PATCH'),
  ...enhance(2, 'voice'), ...block(3, 'voice', 'Pitch correct', (r) => (r[5] === 'Shift' ? { control: 'list' } : {})), ...zone(4, 'voice', 'Pitch correct from MIDI'),
  ...key(25, 'voice'), ...zone(26, 'voice', 'Chords from MIDI'), ...block(1, 'voice', 'Patch'), ...block(31, 'voice', 'Patch'), ...block(27, 'voice', 'Patch'),
  ...block(5, 'harmony', 'Lead effect', (r) => (r[0] ? {} : { relayout: true, help: 'Harmony and vocoder share one place: only the chosen one is heard.' })), ...block(6, 'harmony', 'Harmony'),
  ...range(3).flatMap((i) => [...block(7 + 2 * i, 'harmony', `Voice ${i + 1}`, (r) => (r[5].startsWith('Voice (') ? voicePart(7 + 2 * i, r[0]) : r[5] === 'Method' ? { help: 'How the voice follows a detected key or chord' } : {})), ...zone(8 + 2 * i, 'harmony', `Voice ${i + 1} from MIDI`)]),
  ...range(4).flatMap((i) => block(14 + i, 'interval', `User interval ${i + 1}`)),
  ...block(13, 'vocoder', 'Vocoder'),
  ...range(4).flatMap((i) => block(18 + i, `fx${i + 1}`)),
  ...block(28, 'fx1', 'Order of the effects', () => hideWhen(LEAD_VOCODER)), ...block(29, 'fx1', 'Order of the effects', () => hideWhen((d) => !LEAD_VOCODER(d))),
  ...reverbs(22, 'reverb', 30), ...block(24, 'loop', 'Loop', loopMore),
  ...controls(32, 'control', false), ...block(33, 'assign1', 'Input levels as a source'),
  ...range(8).flatMap((k) => S.assign(PATCH, at(34 + k, 0), rowsOf(34 + k), `as${k + 1}`, k < 4 ? 'assign1' : 'assign2', `Assign ${k + 1}`, { fields: FIELDS, T, internal: 8, wave: 9 })),
];
const LABELS = { 'Time2': 'Time 2', 'Feedback2': 'Feedback 2', 'Low cut2': 'Low cut 2', 'High cut2': 'High cut 2', 'Pre-delay1': 'Pre-delay', 'Pre-delay2': 'Pre-delay 2' };
for (const p of patchParams) p.label = LABELS[p.label] ?? p.label;
const SECTIONS = [['voice', 'Voice'], ['harmony', 'Harmony'], ['interval', 'User intervals'], ['vocoder', 'Vocoder'], ['fx1', 'FX1'], ['fx2', 'FX2'], ['fx3', 'FX3'], ['fx4', 'FX4'], ['reverb', 'Reverb'], ['loop', 'Loop'], ['control', 'Pedals'], ['assign1', 'Assign 1-4'], ['assign2', 'Assign 5-8']].map(([k, label]) => ({ key: k, label }));
const initPatch = () => S.initial(PATCH, patchParams);

// ------------------------------------------------------------------ system, play
const WHERE = { 14: 'Chords from MIDI', 15: 'Pitch correct from MIDI', 16: 'Voice 1 from MIDI', 17: 'Voice 2 from MIDI', 18: 'Voice 3 from MIDI', 2: 'HARMONY', 7: 'CTL1', 8: 'CTL2', 9: 'EXP', 0: 'DOWN', 1: 'UP' };
const eqSets = (first, set, name, section) => range(5).flatMap((i) => block(first + i, section, `${name} EQ ${i || 'off'}`, () => (i ? hideWhen((d) => d[at(...set)] !== i) : { hidden: true })));
const eqSet = (r) => (r[5] === 'EQ set' || r[5] === 'Eq set' ? { label: 'EQ', relayout: true } : {});
const systemParams = [
  ...block(42, 'unit', 'Panel', (r) => (/patch$/.test(r[5]) ? patchList : /^Knob\d/.test(r[5]) ? { label: r[5].replace('Knob', 'Knob '), control: 'list' } : r[5] === 'Top page' ? { format: (v) => String(v + 1), parse: (t) => Number(t) - 1 } : {})),
  ...block(45, 'unit', 'Tuner'), ...block(43, 'midi', 'MIDI'), ...block(44, 'midi', 'USB audio'),
  ...block(46, 'where', 'Taken from the patch or the system', (r) => (r[2] === r[3] ? { hidden: true } : { label: WHERE[r[0]] ?? r[5], ...(r[5] === 'BPM' ? S.values([0, 1, 0, 1, 0, '', D.S_PREFER[0][6]]) : {}) })),
  ...block(47, 'input', 'Input', eqSet), ...eqSets(48, [47, 3], 'Input', 'input'), ...block(53, 'output', 'Output', eqSet), ...eqSets(54, [53, 7], 'Output', 'output'),
  ...enhance(59, 'effects'), ...reverbs(60, 'effects', 63), ...key(62, 'effects'), ...block(64, 'effects', 'Tempo'),
  ...range(3).flatMap((i) => zone(66 + i, 'zones', `Voice ${i + 1} from MIDI`)), ...zone(69, 'zones', 'Pitch correct from MIDI'), ...zone(70, 'zones', 'Chords from MIDI'),
  ...controls(65, 'control', true),
];
{ const [a, b] = ['First patch', 'Last patch'].map((l) => systemParams.find((p) => p.label === l)); S.pair(SYSTEM, a, b); }
for (const p of systemParams) p.label = LABELS[p.label] ?? p.label;
const SYSTEM_SECTIONS = [['unit', 'Unit'], ['midi', 'MIDI and USB'], ['input', 'Input'], ['output', 'Output'], ['where', 'Patch or system'], ['effects', 'Effects'], ['zones', 'Notes from MIDI'], ['control', 'Pedals']].map(([k, label]) => ({ key: k, label }));
const CHANNEL = ['Chords', 'Key', 'Vocoder', 'Harmony voice 1', 'Harmony voice 2', 'Harmony voice 3', 'Vocoder (receive)', 'Chord notes added'];
const playParams = [{ ...S.make(PLAY, 0, [0, 2, 0, COUNT - 1, 0, 'Patch', null], 'play', undefined, 'Playing'), ...patchList, after: () => 'Get the new patch on the Patch page.' }, ...S.table(PLAY, 2, D.CHANNELS, 'ch', undefined, 'MIDI channels now', (r) => ({ label: CHANNEL[r[0]] }))];
const init = { patch: initPatch, system: () => S.initial(SYSTEM, systemParams), play: () => S.initial(PLAY, playParams) };

// ------------------------------------------------------------------ the unit
const spaces = [
  { key: 'patch', object: 'patch', L: PATCH, step: STEP, count: USER + 1, name: true, memory: (i) => i > 0, label: (i) => (i ? `Patch ${patchName(i - 1)}` : 'Patch being played') },
  { key: 'system', object: 'system', L: SYSTEM, count: 1, label: () => 'System settings' },
  { key: 'play', object: 'play', L: PLAY, count: 1, label: () => 'Patch number and channels' },
];
const TYPES = D.LISTS[D.FX[1][6]].split('|');
function demo(s, i) { if (s.object !== 'patch') return init[s.object](); const d = initPatch(), t = Math.max(0, i - 1) % TYPES.length; d[at(18, 0)] = 1; d[at(18, 1)] = t; d[at(6, 0)] = i % 2; return setName(d, `DEMO ${TYPES[t]}`); }
const U = unit({ id: 've500', name: 'VE-500', MODEL, family: [0x55, 0x03], spaces, number: { address: 0, digits: 2 }, demo, selected: (st, n) => { if (n < COUNT) st.mem.set('patch:0', n < USER ? Uint8Array.from(st.at(spaces[0], n + 1)) : setName(demo(spaces[0], n - USER + 1), `PRESET ${n - USER + 1}`)); } });
const pick = (api, bank, i) => U.select(api, numberOf(bank, i), patchName(numberOf(bank, i)));
const TR = ve500Translator({ detected: TO_DETECTED, params: patchParams, init: initPatch, size: PATCH.size, textOf: S.textOf, at });
const patchStep = (n, entry) => U.step(n ? `Patch ${patchName(n - 1)}` : 'Patch being played', `patch:${n}`, PATCH, 0, { entry, bytes: U.requests(PATCH, n * STEP), seconds: 0.7 });
const FULL = [U.step('System settings', 'system:0', SYSTEM, 0, { entry: 'System settings', bytes: U.requests(SYSTEM), seconds: 0.5 }), patchStep(0, 'Patch being played'), ...range(USER).map((i) => patchStep(i + 1, 'User patches U01-U99'))];
const NOTE_INTERVAL = 'For each note of the key C to B: the semitones the voice sings above or below it.';

const def = {
  ...U.def, keyboard: true,
  unitSetup: [{ name: 'DEVICE ID', value: '17', where: 'MIDI menu > DEVICE ID', need: 'every message of this editor.', required: true, more: '17 from the factory: device ID 10 (hex) on this page. For another number set the device ID on this page to match.' }],
  coverage: 'Edits every setting the VE-500 (OS 1.10) stores: patches with harmony, vocoder, pitch correction, enhancer, all twenty types of FX1-FX4, reverbs, looper, pedals and eight assigns, and the system settings. Presets are read by selecting them. Checked with its own OS in an emulator, not on hardware.',
  speedTest: { target: { object: 'patch', label: 'Patch being played' } }, fullDump: FULL,
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH.size, autoLoad: true, cols: 3, patchKinds: ['effect'], namesFrom: ['patch'],
      init: initPatch, params: patchParams, sections: SECTIONS, name: nameOf, setName, category: () => 'none', toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      nameField: { ...byteName({ at: 0, length: 16 }), group: 'Name', help: 'Letters, digits and signs', send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(TEMP), Array.from(d.slice(0, 16))) },
      fetch: (api) => U.read(api, PATCH), receive: U.receive(PATCH), actions: U.actions, note: 'Edits the patch being played. Store keeps it in a user patch.',
      groupInfo: {
        'Enhance EQ': eqGraph(2, ENH_EQ), Key: { note: 'The System page can put its own key in place of this one, and the same for the tempo, the pedals, the enhancer, the reverbs and the notes from MIDI.' },
        'Input levels as a source': { note: 'For assigns that follow the microphone or the instrument.' }, 'Order of the effects': { note: 'Harmony and vocoder each keep their own order.' },
        ...Object.fromEntries(range(4).map((i) => [`User interval ${i + 1}`, { note: NOTE_INTERVAL }])),
      },
      sendAll: { label: 'Send to VE-500', title: 'Replaces the patch being played, not a memory', memory: false, build: (d, ctx) => U.messages(PATCH, d, ctx.deviceId) },
      toSyx: U.toSyx(PATCH), fromSyx: U.fromSyx('patch', initPatch),
      slots: {
        label: 'Patches', banks: [[0, 'User U01-U99'], [1, 'Presets P01-P50']], count: (bank) => (bank ? PRESET : USER), slotLabel: (bank, i) => patchName(numberOf(bank, i)), name: nameOf,
        note: (bank) => (bank ? 'Reading a preset or its name selects it on the VE-500.' : 'Store writes the editor\'s patch into that memory.'),
        play: pick, recall: (bank, i, ctx) => U.choose(ctx.deviceId, numberOf(bank, i)),
        fetch: async (api, bank, i) => { if (!bank) return U.read(api, PATCH, (i + 1) * STEP); await pick(api, bank, i); return U.read(api, PATCH); },
        fetchName: async (api, bank, i) => { if (bank) await pick(api, bank, i); return nameOf(await U.read(api, lay([[TEMP, 16]]), bank ? 0 : (i + 1) * STEP)); },
        store: (bank, i, ctx, d) => U.messages(PATCH, d, ctx.deviceId, (i + 1) * STEP), writable: (bank) => bank === 0,
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: SYSTEM.size, autoLoad: true, cols: 3, namesFrom: ['patch'], mainlib: false, init: init.system, params: systemParams, sections: SYSTEM_SECTIONS, fetch: (api) => U.read(api, SYSTEM), receive: U.receive(SYSTEM),
      note: 'Changes go to the VE-500 as you make them.',
      groupInfo: { 'Enhance EQ': eqGraph(59, ENH_EQ), ...Object.fromEntries(range(4).flatMap((i) => [[`Input EQ ${i + 1}`, eqGraph(49 + i, SYS_EQ)], [`Output EQ ${i + 1}`, eqGraph(55 + i, SYS_EQ)]])), 'Taken from the patch or the system': { note: 'SYSTEM: the settings of this page work in every patch.' } },
      sendAll: { label: 'Send to VE-500', question: () => 'Replace all system settings of the VE-500?', build: (d, ctx) => U.messages(SYSTEM, d, ctx.deviceId) }, toSyx: U.toSyx(SYSTEM), fromSyx: U.fromSyx('system', init.system),
    },
    { key: 'play', page: 'Play', icon: '▶', label: 'Play', size: PLAY.size, cols: 3, namesFrom: ['patch'], mainlib: false, init: init.play, params: playParams, fetch: (api) => U.read(api, PLAY), receive: U.receive(PLAY), note: 'What the VE-500 is doing now; not stored.' },
  ],
  requests: [{ label: 'Patch being played', bytes: U.requests(PATCH) }, { label: 'System settings', bytes: U.requests(SYSTEM) }],
};
export default def;
export const _test = { S, U, PATCH, SYSTEM, PLAY, T, at, TABLES, patchParams, systemParams, playParams, D, STEP };
