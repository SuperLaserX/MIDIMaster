// Roland JV-1080: patches, performances, rhythm sets and the system settings by SysEx (Roland DT1 / RQ1, model 6AH).
//
// Addresses, ranges and value texts come from the program ROM v1.02 (tools/roland/jv1080/): ranges are the values its own
// receiver keeps, texts what its display routines print. The data is laid out like the JV-2080's with fewer bytes
// (docs/devices/roland-jv1080.md). Names and bank selection: roland-jv-family.js.

import { named, readText, readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, dt1Chunks, rq1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { JV1080_BLOCKS as FW, JV1080_TEXTS, JV1080_EFX, JV1080_NAMES as NAMES } from './roland-jv1080-fw.js';
import { look, efxLabel, efxLook, efxFirst, efxChange } from './roland-jv-efx.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { dt1Blocks, A } from './roland-dt1-blocks.js';
import { jvFamily, preferBySize } from './roland-jv-family.js';
import { jvTranslator, setJvName } from './roland-jv2080-translate.js';

const MODEL = [0x6a];
const NAME = 'JV-1080';
const R = dt1Blocks({ model: MODEL, blocks: FW });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ values as the LCD shows them
const NOTE = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const opt = (...names) => ({ options: named(names) });
const ONOFF = opt('OFF', 'ON');
/** [offset, label, card, extra] rows of a block; the display comes from the unit unless `extra` has one. */
const rows = (block, list) => list.map(([at, label, card, extra = {}]) => [at, label, card, { ...(FW[block][at] ? look(FW[block][at][3], FW[block][at][1]) : {}), ...extra }]);
/** Consecutive offsets from `at` in one card; null skips a byte. */
const run = (at, card, list) => list.map((x, i) => (x === null ? null : Array.isArray(x) ? [at + i, x[0], card, x[1]] : [at + i, x, card])).filter(Boolean);

// ------------------------------------------------------------------ groups of patches and waves
const INT_GROUPS = { 1: 'USER', 2: 'CARD', 3: 'PR-A', 4: 'PR-B', 5: 'PR-C', 6: 'PR-D' };
const SLOTS = 'ABCD';
const PATCH_BANKS = [
  { label: 'USER', msb: 80, lsb: 0, group: 1, user: true },
  ...['PR-A', 'PR-B', 'PR-C', 'PR-D'].map((k, i) => ({ label: k, msb: 81, lsb: i, group: 3 + i, preset: k })),
  { label: 'CARD', msb: 82, lsb: 0, group: 2, card: true },
  ...Array.from({ length: 8 }, (_, j) => ({ label: `EXP-${SLOTS[j >> 1]} ${j & 1 ? '129-256' : '1-128'}`, msb: 84, lsb: j, slot: j >> 1 })),
];
const PERF_BANKS = [
  { label: 'USER', msb: 80, lsb: 0, user: true }, { label: 'PR-A', msb: 81, lsb: 0, preset: 'PR-A' }, { label: 'PR-B', msb: 81, lsb: 1, preset: 'PR-B' }, { label: 'CARD', msb: 82, lsb: 0, card: true },
];
const RHYTHM_BANKS = [
  { label: 'USER', type: 0, group: 1, user: true }, ...['PR-A', 'PR-B', 'PR-C', 'PR-D'].map((k, i) => ({ label: k, type: 0, group: 3 + i, preset: k })),
  { label: 'CARD', type: 0, group: 2, card: true }, ...[0, 1, 2, 3].map((slot) => ({ label: `EXP-${SLOTS[slot]}`, type: 2, slot })),
];
const PATCH_BASE = A('03 00 00 00');
const PERF_BASE = A('01 00 00 00');
const RHY_BASE = A('02 09 00 00');
const STEP = A('00 01 00 00');
const partPatch = (p) => A('02 00 00 00') + p * STEP;
const memPatch = (bank, i) => A(bank ? '21 00 00 00' : '11 00 00 00') + i * STEP;
const memPerf = (bank, i) => A(bank ? '20 00 00 00' : '10 00 00 00') + i * STEP;
const memRhythm = (bank, i) => A(bank ? '20 40 00 00' : '10 40 00 00') + i * STEP;
const patchTarget = { key: 'patch', base: PATCH_BASE };
const rhythmTarget = { key: 'temp', base: RHY_BASE };
let patchBuilt = null;
const F = jvFamily({
  name: NAME, model: MODEL, R, slots: 4, letter: 'EXP-', intGroups: INT_GROUPS, presets: NAMES.patches, performances: NAMES.performances, rhythms: NAMES.rhythms,
  patchBanks: PATCH_BANKS, perfBanks: PERF_BANKS, patchBase: PATCH_BASE, patchTarget, patch: () => patchBuilt,
});

/**
 * Group type, group ID and number (4 bytes at `at`) belong together: a new type or ID brings the first ID and number that exist
 * in it, and the four bytes go to the unit as one message.
 */
function trio(at, card, what, groups, numbers) {
  const byte = (p) => p.offset - (p.blockAt - at);
  function settle(d, p, ctx) {
    const o = byte(p);
    const ids = groups(d[o], ctx, undefined, p).map(([v]) => v);
    if (p.blockAt === at && !ids.includes(d[o + 1])) d[o + 1] = ids[0] ?? 1;
    const n = (d[o + 2] << 4) | d[o + 3];
    if (!numbers(d[o], d[o + 1], ctx, p).some(([v]) => v === n)) { d[o + 2] = 0; d[o + 3] = 0; }
    return Array.from(d.slice(o, o + 4));
  }
  const whole = (p) => ({
    relayout: true, trio: { at, settle },
    after: (d, _v, ctx) => { settle(d, p, ctx); return null; },
  });
  return [
    [at, `${what} group type`, card, { ...opt('INT', 'PCM', 'EXP'), help: 'INT: internal, PCM: PCM card (SO-PCM1), EXP: expansion board (SR-JV80).', whole }],
    [at + 1, `${what} group ID`, card, { whole, dynamic: (d, ctx, p) => { const options = groups(d[byte(p)], ctx, d[p.offset], p); return { options, format: (v) => options.find(([x]) => x === v)?.[1] ?? String(v) }; } }],
    [at + 2, `${what} number`, card, { dynamic: (d, ctx, p) => { const o = byte(p); const options = numbers(d[o], d[o + 1], ctx, p); return { options, format: (v) => options.find(([x]) => x === v)?.[1] ?? String(v + 1).padStart(3, '0') }; } }],
  ];
}
const isRhythmPart = (p) => p.section === 'p9';
// The receiver (ROM 154C0, 15546) refuses wave group ID 3 in the temporary patches and rhythm set, whatever the group type;
// the memories take it. So waves of SR-JV80-03 reach the unit with Store only.
const STORE_ONLY = 3;
const waveGroups = (type, ctx, cur) => F.waveGroups(type, ctx, cur).map(([v, l]) => [v, v === STORE_ONLY && type ? `${l}: Store only` : l]);
const storeOnlyNote = (built, d) => (d && built.params.some((p) => p.label === 'Wave group ID' && d[p.offset] === STORE_ONLY)
  ? 'This sound uses waves with group ID 3 (SR-JV80-03). The unit takes them into a memory only: Store it, then play that memory. ' : '');
const wave = (card) => trio(1, card, 'Wave', waveGroups, (type, id) => F.waves(type, id));
const patchOf = (card, what) => trio(2, card, what, (type, ctx, cur, p) => F.patchGroups(type, ctx, cur, isRhythmPart(p)), (type, id, ctx, p) => (isRhythmPart(p) ? F.rhythmNumbers(type, id, ctx) : F.patchNumbers(type, id, ctx)));

// ------------------------------------------------------------------ parameters
const NAME12 = Array.from({ length: 12 }, (_, i) => [i, `Name ${i + 1}`, 'Name', { hidden: true }]);
// The unit refuses a low end above the high one (velocity and key ranges)
const notAbove = { dynamic: (d, _c, p) => ({ max: d[p.offset + 1] }) };
const notBelow = { dynamic: (d, _c, p) => ({ min: d[p.offset - 1] }) };

const EFX_NAMES = JV1080_EFX.map(([n]) => n.replace(/^\d+:/, ''));
/** EFX parameter n of the block whose EFX type is at `typeAt`: label, range and texts follow the type. */
const efxParam = (typeAt, slot) => ({ dynamic: (d, _c, p) => {
  const type = d[p.offset - (p.blockAt - typeAt)];
  return efxLook(type, slot);
} });
const effects = (at) => [
  [at, 'EFX type', 'EFX', { options: named(EFX_NAMES), relayout: true, efxType: true, help: 'A new type starts with its own first values, on the unit too.' }],
  ...Array.from({ length: 12 }, (_, i) => [at + 1 + i, `EFX parameter ${i + 1}`, 'EFX', efxParam(at, i)]),
  ...run(at + 13, 'EFX', ['EFX output assign', 'EFX mix out send', 'EFX chorus send', 'EFX reverb send']),
  ...[0, 1].flatMap((k) => [[at + 17 + k * 2, `EFX control source ${k + 1}`, 'EFX'],
    [at + 18 + k * 2, `EFX control depth ${k + 1}`, 'EFX', { dynamic: (d, _c, p) => ({ help: `Moves: ${JV1080_EFX[d[p.offset - (p.blockAt - at)]]?.[1][k] ?? ''}` }) }]]),
  ...run(at + 21, 'Chorus', ['Chorus level', 'Chorus rate', 'Chorus depth', 'Chorus pre-delay', 'Chorus feedback', 'Chorus output']),
  ...run(at + 27, 'Reverb', ['Reverb type', 'Reverb level', 'Reverb time', 'Reverb HF damp', ['Delay feedback', { help: 'With reverb type DELAY or PAN-DLY.' }]]),
  [at + 32, 'Tempo', 'EFX', { input: 'number', help: 'For delay and LFO times set to a note value or CLOCK.' }],
];
// The ten structures as the LCD draws them (W wave, F filter, A amplifier, B booster, R ring modulator)
const STRUCTURES = ['W1 F1 A1 / W2 F2 A2', 'W1 A1 + W2, F1 F2 A2', 'W1 A1 B + W2, F1 F2 A2', 'W1 A1 + W2, F1 B F2 A2', 'W1 A1 R W2, F1 F2 A2', 'W1 A1 R W2 + W2, F1 F2 A2', 'W1 F1 A1 R W2, F2 A2', 'W1 F1 A1 R W2 + W2, F2 A2', 'W1 F1 A1 R (W2 F2), A2', 'W1 F1 A1 R (W2 F2) + W2 F2, A2'];
const structure = { options: STRUCTURES.map((s, i) => [i, `${i + 1}: ${s}`]), help: 'How the two tones run: W wave, F filter, A amplifier, B booster, R ring modulator.' };
const PATCH_COMMON = rows('patchCommon', [
  ...NAME12, ...effects(0x0c),
  ...run(0x2e, 'Common', ['Patch level', 'Patch pan', 'Analog feel']),
  ...run(0x31, 'Keys', ['Bend range up', 'Bend range down', 'Key assign mode', 'Solo legato']),
  ...run(0x35, 'Portamento', ['Portamento switch', 'Portamento mode', 'Portamento type', 'Portamento start', 'Portamento time']),
  ...run(0x3a, 'Controls', ['Patch control source 2', 'Patch control source 3', 'EFX control hold/peak', 'Ctrl 1 hold/peak', 'Ctrl 2 hold/peak', 'Ctrl 3 hold/peak']),
  ...run(0x40, 'Common', [['Velocity range switch', { help: 'ON: the tones play in their velocity ranges.' }]]),
  ...run(0x41, 'Keys', ['Octave shift', 'Stretch tune depth', 'Voice priority']),
  ...run(0x44, 'Structure', [['Structure type 1&2', structure], 'Booster 1&2', ['Structure type 3&4', structure], 'Booster 3&4']),
]);

const envelopeRows = (at, k, card, levels) => [...run(at, card, [1, 2, 3, 4].map((i) => `${k}-env time ${i}`)), ...run(at + 4, card, Array.from({ length: levels }, (_, i) => `${k}-env level ${i + 1}`))];
const TONE = rows('tone', [
  [0, 'Tone switch', 'Wave and ranges'], ...wave('Wave and ranges'),
  ...run(5, 'Wave and ranges', ['Wave gain', 'FXM switch', 'FXM color', 'FXM depth', 'Delay mode', 'Delay time', 'Velocity cross fade',
    ['Velocity range lower', notAbove], ['Velocity range upper', notBelow], ['Key range lower', notAbove], ['Key range upper', notBelow],
    'Redamper control', 'Volume control', 'Hold-1 control', 'Pitch bend control', 'Pan control']),
  ...[1, 2, 3].flatMap((c) => run(21 + (c - 1) * 8, `Control ${c}`, [1, 2, 3, 4].flatMap((n) => [`Ctrl ${c} dest ${n}`, `Ctrl ${c} depth ${n}`]))),
  ...[1, 2].flatMap((n) => run(45 + (n - 1) * 8, `LFO ${n}`, ['waveform', 'key sync', 'rate', 'offset', 'delay time', 'fade mode', 'fade time', 'external sync'].map((x) => `LFO${n} ${x}`))),
  ...run(61, 'Pitch', ['Coarse tune', 'Fine tune', 'Random pitch depth', 'Pitch keyfollow', 'P-env depth', 'P-env velocity sens', 'P-env velocity time 1', 'P-env velocity time 4', 'P-env time keyfollow']),
  ...envelopeRows(70, 'P', 'Pitch', 4), ...run(78, 'Pitch', ['LFO1 pitch depth', 'LFO2 pitch depth']),
  ...run(80, 'Filter', ['Filter type', 'Cutoff frequency', 'Cutoff keyfollow', 'Resonance', 'Resonance velocity sens', 'F-env depth', 'F-env velocity curve', 'F-env velocity sens', 'F-env velocity time 1', 'F-env velocity time 4', 'F-env time keyfollow']),
  ...envelopeRows(91, 'F', 'Filter', 4), ...run(99, 'Filter', ['LFO1 filter depth', 'LFO2 filter depth']),
  ...run(101, 'Amplifier', ['Tone level', 'Bias direction', 'Bias position', 'Bias level', 'A-env velocity curve', 'A-env velocity sens', 'A-env velocity time 1', 'A-env velocity time 4', 'A-env time keyfollow']),
  ...envelopeRows(110, 'A', 'Amplifier', 3), ...run(117, 'Amplifier', ['LFO1 level depth', 'LFO2 level depth']),
  ...run(119, 'Pan and output', ['Tone pan', 'Pan keyfollow', 'Random pan depth', 'Alternate pan depth', 'LFO1 pan depth', 'LFO2 pan depth', 'Output assign', 'Mix/EFX send level', 'Chorus send level', 'Reverb send level']),
]);

// The sixteen reserves share 64 voices; the unit refuses a value that would pass that
const reserve = { dynamic: (d, _c, p) => { let used = 0; for (let i = 0; i < 16; i++) if (0x30 + i !== p.blockAt) used += d[0x30 + i]; return { max: Math.max(d[p.offset], 64 - used) }; } };
const PERF_COMMON = rows('perfCommon', [
  ...NAME12, [0x0c, 'EFX source', 'EFX', { help: 'PERFORM: the EFX of this performance, a number: the EFX of the patch on that part.' }], ...effects(0x0d),
  [0x2f, 'Key range switch', 'Key range'], ...run(0x30, 'Voice reserve', Array.from({ length: 16 }, (_, i) => [`Voice reserve part ${i + 1}`, reserve])),
]);
const channels = { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) };
const PART = rows('part', [
  ...run(0, 'Receive', ['Receive switch', ['Receive channel', channels]]), ...patchOf('Patch', 'Patch'),
  ...run(6, 'Level and output', ['Part level', 'Part pan', 'Coarse tune', 'Fine tune', 'Output assign', 'Mix/EFX send level', 'Chorus send level', 'Reverb send level']),
  ...run(14, 'Receive', ['Rx program change', 'Rx volume', 'Rx hold-1', ['Key range lower', notAbove], ['Key range upper', notBelow]]),
]);
const SYSTEM = rows('system', [
  [0, 'Panel mode', 'Current mode and selection', { ...opt('PERFORM', 'PATCH', 'GM'), help: 'What the unit plays. In GM mode it ignores this editor until you leave GM mode on the unit.' }],
  [1, 'Current performance', 'Current mode and selection', { help: 'The unit takes it in performance mode only.', dynamic: (_d, ctx) => ({ options: F.performanceOptions(ctx) }) }], ...patchOf('Current mode and selection', 'Current patch'),
  ...run(6, 'Tuning and effects', [['Master tune', { format: (v) => `${JV1080_TEXTS[FW.system[6][3]][v]} Hz` }], 'Scale tune switch', ['EFX switch', ONOFF], ['Chorus switch', ONOFF], ['Reverb switch', ONOFF], 'Patch remain']),
  ...run(12, 'Clock and controls', ['Clock source', 'Tap control', 'Hold control', 'Peak control', 'Volume control', 'Aftertouch control', 'System control 1 source', 'System control 2 source']),
  ...run(20, 'MIDI', ['Rx program change', 'Rx bank select', 'Rx control change', 'Rx modulation', 'Rx volume', 'Rx hold-1', 'Rx pitch bend', 'Rx aftertouch', ['Control channel', { help: 'Program changes on it select performances.' }], ['Patch receive channel', channels]]),
  ...run(30, 'Preview', ['Rhythm edit source', 'Preview mode', ...[1, 2, 3, 4].flatMap((n) => [`Preview key ${n}`, `Preview velocity ${n}`])]),
]);
const SCALE_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const scale = (block, card) => rows(block, SCALE_NOTES.map((n, i) => [i, `${card} ${n}`, card]));
const RHYTHM_NOTE = rows('note', [
  [0, 'Tone switch', 'Wave and controls'], ...wave('Wave and controls'),
  ...run(5, 'Wave and controls', ['Wave gain', 'Bend range', 'Mute group', 'Envelope mode', 'Volume control', 'Hold-1 control', 'Pan control']),
  ...run(12, 'Pitch', ['Source key', 'Fine tune', 'Random pitch depth', 'P-env depth', 'P-env velocity sens', 'P-env velocity time']), ...envelopeRows(18, 'P', 'Pitch', 4),
  ...run(26, 'Filter', ['Filter type', 'Cutoff frequency', 'Resonance', 'Resonance velocity sens', 'F-env depth', 'F-env velocity sens', 'F-env velocity time']), ...envelopeRows(33, 'F', 'Filter', 4),
  ...run(41, 'Amplifier', ['Tone level', 'A-env velocity sens', 'A-env velocity time']), ...envelopeRows(44, 'A', 'Amplifier', 3),
  ...run(51, 'Pan and output', ['Tone pan', 'Random pan depth', 'Alternate pan depth', 'Output assign', 'Mix/EFX send level', 'Chorus send level', 'Reverb send level']),
]);

// ------------------------------------------------------------------ the objects
/** Finish what spans several bytes: groups of waves and patches, a new EFX type with its first values. */
function finish(built) {
  for (const p of built.params) {
    p.blockAt = p.offset - p.blockOffset;
    const many = (data, ctx, at, bytes) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(p.address - p.blockAt + at)), bytes);
    if (p.whole) {
      const { trio: t, relayout, after } = p.whole(p);
      delete p.whole;
      Object.assign(p, { relayout, after, send: (_v, ctx, data) => many(data, ctx, t.at, t.settle(Uint8Array.from(data), p, ctx)) });
    }
    if (p.efxType) {
      delete p.efxType;
      p.after = (d, v) => { d.set(efxFirst(v), p.offset + 1); return null; };
      p.send = (v, ctx, data, from) => many(data, ctx, p.blockAt, efxChange(v, data, p.offset, from));
    }
  }
  return built;
}
patchBuilt = finish(R.build([
  { key: 'c', block: 'patchCommon', spec: PATCH_COMMON, address: PATCH_BASE, section: 'common' },
  ...[0, 1, 2, 3].map((n) => ({ key: `t${n}`, block: 'tone', spec: TONE, address: PATCH_BASE + A('00 00 10 00') + n * 256, section: `t${n}` })),
], (a) => a - PATCH_BASE + patchTarget.base));
const perfBuilt = finish(R.build([
  { key: 'c', block: 'perfCommon', spec: PERF_COMMON, address: PERF_BASE, section: 'common' },
  ...Array.from({ length: 16 }, (_, n) => ({ key: `p${n}`, block: 'part', spec: PART, address: PERF_BASE + A('00 00 10 00') + n * 128, section: `p${n}` })),
]));
const KEYS = Array.from({ length: 64 }, (_, i) => 35 + i);
const rhythmBuilt = finish(R.build([
  { key: 'rc', block: 'rhythmCommon', spec: rows('rhythmCommon', NAME12), address: RHY_BASE, section: 'common' },
  ...KEYS.map((k) => ({ key: `k${k}`, block: 'note', spec: RHYTHM_NOTE, address: RHY_BASE + k * 128, section: `k${k}` })),
], (a) => a - RHY_BASE + rhythmTarget.base));
const sysBuilt = finish(R.build([
  { key: 's', block: 'system', spec: SYSTEM, address: 0, section: 'common' },
  { key: 'sp', block: 'scalePatch', spec: scale('scalePatch', 'Patch mode'), address: A('00 00 20 00'), section: 'scale' },
  ...Array.from({ length: 16 }, (_, n) => ({ key: `sc${n}`, block: 'scalePart', spec: scale('scalePart', `Part ${n + 1}`), address: A('00 00 10 00') + n * 128, section: 'scale' })),
]));

function initPatch() {
  const d = R.defaults(patchBuilt);
  d[patchBuilt.parts[1].offset] = 1; // tone 1 alone plays
  d.set(efxFirst(d[0x0c]), 0x0d);
  setJvName(d, 'INIT PATCH');
  return d;
}
function initPerformance() {
  const d = R.defaults(perfBuilt);
  d.set(efxFirst(d[0x0d]), 0x0e);
  for (let n = 0; n < 16; n++) d[perfBuilt.parts[n + 1].offset + 1] = n;
  setJvName(d, 'INIT PERFORM');
  return d;
}
function initRhythm() {
  const d = R.defaults(rhythmBuilt);
  setJvName(d, 'INIT RHYTHM');
  return d;
}

// ------------------------------------------------------------------ selecting
const readName = async (api, a) => readText(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), 12), 0, 12);
/** The name in a memory; without a card its addresses never answer. */
const memName = async (api, b, a) => { try { return await readName(api, a); } catch (e) { throw b.card ? new Error('No answer from the data card: is one in the DATA CARD slot?') : e; } };
const PART10 = PERF_BASE + A('00 00 10 00') + 9 * 128;
const rhythmGroup = (b, ctx) => (b.slot === undefined ? b.group : F.bankBoard(b, ctx) || 0);
const rhythmSelect = (ctx, type, id, n) => dt1(MODEL, ctx.deviceId, intToAddr(PART10 + 2), [type, id, n >> 4, n & 15]);
const rhythmCount = (bank, ctx) => { const b = RHYTHM_BANKS[bank]; return b.slot === undefined ? 2 : F.boardSets(rhythmGroup(b, ctx)).length; };
/** Put a rhythm set on part 10 of the performance being played, as the PART page does. */
async function selectRhythm(api, bank, i) {
  const b = RHYTHM_BANKS[bank];
  const id = rhythmGroup(b, api.ctx);
  if (!id) throw new Error(`No expansion board with rhythm sets was found in ${b.label} (Find boards on the Patch page).`);
  if (b.card) await memName(api, b, memRhythm(1, i));
  await F.ensureMode(api, 0);
  api.send(rhythmSelect(api.ctx, b.type, id, i));
  const perf = api.ctx?.loaded?.has('performance') ? api.ctx.data.performance : null;
  if (perf) perf.set([b.type, id, i >> 4, i & 15], perfBuilt.parts[10].offset + 2);
  await sleep(api.g?.demo ? 0 : 200);
  rhythmTarget.key = 'temp'; rhythmTarget.base = RHY_BASE;
}
const rhythmKits = (ctx) => RHYTHM_BANKS.flatMap((b) => {
  const id = rhythmGroup(b, ctx);
  return id ? F.rhythmNames(b.type, id, ctx).map((n, i) => ({ label: `${b.label} ${i + 1}${n ? ` ${n}` : ''}`, group: b.label, values: { 'Patch group type': b.type, 'Patch group ID': id, 'Patch number': i } })) : [];
});

// ------------------------------------------------------------------ envelopes
function envelope(k, levels, extra = {}) {
  return (ps) => {
    const key = (l) => ps.find((p) => p.label === l)?.key;
    const times = [1, 2, 3, 4].map((i) => key(`${k}-env time ${i}`));
    const lv = Array.from({ length: levels }, (_, i) => key(`${k}-env level ${i + 1}`));
    return [...times, ...lv].some((x) => !x) ? false : { times, levels: levels === 4 ? lv : [...lv, 0], start: 0, sustain: 2, ...extra };
  };
}
const ENVELOPES = { Pitch: { envelope: envelope('P', 4, { bipolar: true }) }, Filter: { envelope: envelope('F', 4) }, Amplifier: { envelope: envelope('A', 3) } };
const PATCH_TARGETS = [['patch', 'Patch mode'], ...Array.from({ length: 16 }, (_, p) => p).filter((p) => p !== 9).map((p) => [`p${p}`, `Performance part ${p + 1}`])];

// ------------------------------------------------------------------ simulator (demo mode, tests)
const SIM_BOARDS = [5, 19, 0, 0]; // World and House
function simulate() {
  const boards = [...SIM_BOARDS];
  const held = {}; // {[board]: names}: a board that holds other patches than its list (tests)
  const mem = new Map();
  const put = (built, base, d) => { for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(base + p.address - built.parts[0].address + i, d[p.offset + i]); };
  const take = (built, base) => { const d = new Uint8Array(built.size); for (const p of built.parts) for (let i = 0; i < p.size; i++) d[p.offset + i] = mem.get(base + p.address - built.parts[0].address + i) ?? 0; return d; };
  const called = (d, n) => { setJvName(d, n); return d; };
  put(sysBuilt, 0, R.defaults(sysBuilt));
  for (let i = 0; i < 128; i++) put(patchBuilt, memPatch(0, i), called(initPatch(), `User ${String(i + 1).padStart(3, '0')}`));
  for (let i = 0; i < 32; i++) put(perfBuilt, memPerf(0, i), called(initPerformance(), `UserPerf ${String(i + 1).padStart(2, '0')}`));
  for (let i = 0; i < 2; i++) put(rhythmBuilt, memRhythm(0, i), called(initRhythm(), `UserDrums ${i + 1}`));
  /** Patch or rhythm set n of a group; null: no such one (no card, no board in the slots). */
  function sound(type, id, n, drums) {
    if (type === 0 && id <= 1) return drums ? (n < 2 ? take(rhythmBuilt, memRhythm(0, n)) : null) : take(patchBuilt, memPatch(0, n));
    const name = type === 0 ? (drums ? NAMES.rhythms : NAMES.patches)[INT_GROUPS[id]]?.[n] : type === 2 && id && boards.includes(id) ? (drums ? F.boardSets(id) : held[id] || SRJV80_BOARDS[id].patches)[n] : undefined;
    return name === undefined ? null : called(drums ? initRhythm() : initPatch(), name);
  }
  const loadPart = (p) => {
    const [t, id, h, l] = [2, 3, 4, 5].map((i) => mem.get(PERF_BASE + A('00 00 10 00') + p * 128 + i));
    const d = sound(t, id, (h << 4) | l, p === 9);
    if (d) put(p === 9 ? rhythmBuilt : patchBuilt, partPatch(p), d);
  };
  const loadPerf = (d) => { put(perfBuilt, PERF_BASE, d); for (let p = 0; p < 16; p++) loadPart(p); };
  const loadPatch = () => { const d = sound(mem.get(2), mem.get(3), (mem.get(4) << 4) | mem.get(5), false); if (d) put(patchBuilt, PATCH_BASE, d); };
  loadPatch(); loadPerf(take(perfBuilt, memPerf(0, 0)));
  const bank = Array.from({ length: 16 }, () => [80, 0]);
  function program(ch, pc) {
    if (!mem.get(0x14)) return;
    const [msb, lsb] = bank[ch];
    const b = PATCH_BANKS.find((x) => x.msb === msb && x.lsb === lsb);
    if (mem.get(0) !== 1 && ch === mem.get(0x1c)) {
      const f = PERF_BANKS.find((x) => x.msb === msb && x.lsb === lsb);
      if (!f || f.card || pc > 31) return;
      mem.set(1, F.perfNumber(f, pc));
      loadPerf(f.user ? take(perfBuilt, memPerf(0, pc)) : called(initPerformance(), NAMES.performances[f.preset][pc]));
      return;
    }
    if (!b) return;
    const [type, id, n] = b.slot === undefined ? [0, b.group, pc] : [2, boards[b.slot], pc + (b.lsb & 1 ? 128 : 0)];
    const at = (a, drums) => { if (!sound(type, id, n, drums)) return false; [type, id, n >> 4, n & 15].forEach((x, i) => mem.set(a + 2 + i, x)); return true; };
    if (mem.get(0) === 1) { if (ch === mem.get(0x1d) && at(0, false)) loadPatch(); return; }
    for (let p = 0; p < 16; p++) {
      const a = PERF_BASE + A('00 00 10 00') + p * 128;
      if (mem.get(a) && mem.get(a + 14) && mem.get(a + 1) === ch && at(a, p === 9)) loadPart(p);
    }
  }
  return {
    mem, boards, held,
    handle(d) {
      const st = d[0] & 0xf0;
      if (st === 0xb0) { if (mem.get(0x15) && (d[1] === 0 || d[1] === 32)) bank[d[0] & 15][d[1] ? 1 : 0] = d[2]; return []; }
      if (st === 0xc0) { program(d[0] & 15, d[1]); return []; }
      if (d[0] === 0xf0 && d[1] === 0x7e) return []; // no identity reply
      if (d[0] !== 0xf0 || d[1] !== 0x41 || d[3] !== MODEL[0]) return null;
      if (mem.get(0) === 2) return []; // GM mode
      const a = addrToInt(Array.from(d.slice(5, 9)));
      if (d[4] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        p.data.forEach((b, i) => { if (mem.has(a + i)) mem.set(a + i, b); });
        const end = a + p.data.length;
        for (const t of [PATCH_BASE + 0x0c, PERF_BASE + 0x0d]) if (a <= t && end > t) efxFirst(mem.get(t)).forEach((v, i) => { if (t + 1 + i >= end) mem.set(t + 1 + i, v); });
        if (a < 6 && end > 2) loadPatch();
        for (let k = 0; k < 16; k++) { const at = PERF_BASE + A('00 00 10 02') + k * 128; if (a <= at + 3 && end > at) loadPart(k); }
        return [];
      }
      if (d[4] !== 0x11) return [];
      const size = addrToInt(Array.from(d.slice(9, 13)));
      const out = [];
      for (let i = 0; i < size; i++) { // one DT1 per block, as the unit answers
        if (!mem.has(a + i)) { i += 127 - ((a + i) % 128); continue; }
        let n = 1;
        while (i + n < size && mem.has(a + i + n) && n < 129 && ((a + i + n) % 128 || n === 128)) n++;
        out.push(...dt1Chunks(MODEL, d[2], intToAddr(a + i), Array.from({ length: n }, (_, k) => mem.get(a + i + k)), 256));
        i += n - 1;
      }
      return out;
    },
  };
}

const hex = (l) => Array.from(l, (b) => b.toString(16).padStart(2, '0')).join(' ');
function describe(raw) {
  const p = parseDt1(raw, MODEL);
  if (p) return `JV-1080 DT1 ${hex(p.addr)} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
  if (raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11) return `JV-1080 RQ1 ${hex(raw.slice(5, 9))} size ${addrToInt(Array.from(raw.slice(9, 13)))}`;
  return null;
}

/** What an address holds: {object, base, key, label}. */
function place(a) {
  const [aa, bb] = [a >> 21, (a >> 14) & 127];
  const base = a - (a % STEP);
  if (aa === 0) return bb ? null : { object: 'system', base: 0, key: 'sys', label: 'System' };
  if (aa === 1) return bb ? null : { object: 'performance', base, key: 'tf', label: 'Temporary performance' };
  if (aa === 2) return bb > 15 ? null : bb === 9 ? { object: 'rhythm', base, key: 'tr', label: 'Temporary rhythm set (part 10)' } : { object: 'patch', base, key: `pp${bb}`, label: `Patch of performance part ${bb + 1}` };
  if (aa === 3) return bb ? null : { object: 'patch', base, key: 'tp', label: 'Temporary patch (patch mode)' };
  const where = aa === 0x10 || aa === 0x11 ? 'User' : aa === 0x20 || aa === 0x21 ? 'Card' : null;
  if (!where) return null;
  if (aa & 1) return { object: 'patch', base, key: `u${aa}${bb}`, label: `${where} patch ${String(bb + 1).padStart(3, '0')}` };
  if (bb < 32) return { object: 'performance', base, key: `f${aa}${bb}`, label: `${where} performance ${String(bb + 1).padStart(2, '0')}` };
  if (bb === 0x40 || bb === 0x41) return { object: 'rhythm', base, key: `r${aa}${bb}`, label: `${where} rhythm set ${bb - 0x3f}` };
  return null;
}
const baseFor = (object) => (a) => { const w = place(a); return w?.object === object ? w.base : null; };

/** Split a SysEx dump into the objects it holds (Branch Library). */
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    const a = p?.ok ? addrToInt(p.addr) : 0;
    const w = (p?.ok && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const item = items.get(w.key);
    item.msgs.push(m);
    if (w.object && w.object !== 'system' && a === w.base && p.data.length >= 12) item.name = readText(p.data, 0, 12);
  }
  return [...items.values()];
}

const TR = jvTranslator({ patch: patchBuilt.params, perf: perfBuilt.params, rhythm: rhythmBuilt.params }, { id: 'roland-jv1080', name: NAME, efxFirst });
/** mode(): the panel mode the object is played in; the unit is switched to it first (outside performance mode it ignores the patches of parts). */
const send = (built, mode) => ({ label: 'Send to JV-1080', title: 'Replaces what the JV-1080 is playing now, not a memory', build: (data, ctx) => {
  const [now, want] = [F.sysData(ctx)?.[0], mode?.() ?? null];
  return [...(now !== undefined && want !== null && now !== want ? [F.panelMode(ctx, want)] : []), ...R.writeParts(built, data, ctx.deviceId)];
} });
const memory = (b) => (b.user || b.card ? ' Store writes the editor\'s data into that memory.' : '');
const cardBank = (b) => (b.card ? 1 : 0);

export default {
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM, MIDI page', need: 'everything this editor reads and sends.', required: true },
    { name: 'Unit number', value: '17', where: 'SYSTEM, MIDI page', need: 'every SysEx message: it must match the device ID on this page.', required: true, more: 'Unit number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Protect: Exclusive', value: 'OFF', where: 'UTILITY, PROTECT', need: 'Store.' },
  ],
  coverage: 'Edits the JV-1080\'s patches, performances, rhythm sets and system settings (OS v1.02). Reads and writes the user memory and a data card; the presets and expansion boards load into the editor. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 25,
  // A write of the panel mode (also in a whole system block) reloads the sounds
  gapAfter: (b) => (b[0] === 0xf0 && b[1] === 0x41 && b[3] === MODEL[0] && b[4] === 0x12 && !(b[5] | b[6] | b[7] | b[8]) ? 600 : 0),
  speedTest: { target: { object: 'patch', label: 'Temporary patch' } },
  describe,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  // The JV-2080 answers with the same model ID; what fits both stays the JV-2080's unless the user chose this unit
  prefer: preferBySize(MODEL, place, { system: sysBuilt, patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt }),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0],
  isRequest: (raw) => raw?.[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11,
  simulate,
  ...F.connect,
  libraryItems,
  fullDump: ['System', 'Temporary patch (patch mode)', 'Temporary performance', 'User patches', 'User performances', 'User rhythm sets'],
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: sysBuilt.size, autoLoad: true,
      init: () => R.defaults(sysBuilt), fetch: (api) => R.fetchParts(api, sysBuilt), params: sysBuilt.params, receive: R.receiver(sysBuilt),
      sections: [{ key: 'common', label: 'System' }, { key: 'scale', label: 'Scale tune' }], cols: 3,
      note: 'Unit number, Rx Exclusive, LCD contrast and power-up settings are only on the unit (SYSTEM).',
      sendAll: { label: 'Send to JV-1080', build: (data, ctx) => R.writeParts(sysBuilt, data, ctx.deviceId) },
      toSyx: (data, ctx) => R.writeParts(sysBuilt, data, ctx.deviceId).flat(), fromSyx: R.fromSyx(sysBuilt, baseFor('system')),
    },
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: patchBuilt.size, autoLoad: true,
      setName: setJvName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
      init: initPatch, fetch: (api) => R.fetchParts(api, patchBuilt), params: patchBuilt.params, receive: R.receiver(patchBuilt),
      sections: [{ key: 'common', label: 'Common' }, ...[0, 1, 2, 3].map((n) => ({ key: `t${n}`, label: `Tone ${n + 1}` }))], cols: 3,
      groupInfo: ENVELOPES, name: R.nameOf, nameField: R.nameField(patchBuilt),
      target: {
        label: 'Edit', title: 'The patch of patch mode, or the patch a performance part plays', options: () => PATCH_TARGETS, value: () => patchTarget.key,
        set: (v) => { patchTarget.key = v; patchTarget.base = v === 'patch' ? PATCH_BASE : partPatch(Number(v.slice(1))); },
      },
      note: (ctx) => storeOnlyNote(patchBuilt, ctx?.data?.patch) + (patchTarget.key === 'patch' ? 'Edits the patch being played. Store keeps it in a memory.' : 'Edits the patch this part plays now. Store it as a patch: a performance keeps only the patch number.'),
      actions: [{ label: 'Find boards', title: 'Find the expansion boards in slots A-D', run: F.detectBoards }],
      sendAll: send(patchBuilt, () => (patchTarget.key === 'patch' ? 1 : 0)), toSyx: (data, ctx) => R.writeParts(patchBuilt, data, ctx.deviceId, PATCH_BASE).flat(), fromSyx: R.fromSyx(patchBuilt, baseFor('patch')),
      slots: {
        label: 'Patches', banks: (ctx) => PATCH_BANKS.map((b, i) => [i, F.bankLabel(b, ctx)]), count: (bank, ctx) => F.bankCount(PATCH_BANKS[bank], ctx),
        slotLabel: (bank, i) => { const b = PATCH_BANKS[bank]; return `${b.label.split(' ')[0]} ${String(i + 1 + (b.slot !== undefined && b.lsb & 1 ? 128 : 0)).padStart(3, '0')}`; }, name: R.nameOf,
        names: (bank, ctx) => F.bankNames(PATCH_BANKS[bank], ctx),
        recall: (bank, i, ctx) => [...(F.sysData(ctx)?.[0] === 1 ? [] : [F.panelMode(ctx, 1)]), ...F.select(F.patchChannel(ctx), PATCH_BANKS[bank], i)],
        play: (api, bank, i) => F.needPatch(api, PATCH_BANKS[bank], i),
        fetch: async (api, bank, i) => { await F.needPatch(api, PATCH_BANKS[bank], i); F.showPatchMode(); const d = await R.fetchParts(api, patchBuilt, PATCH_BASE); F.seen(api, PATCH_BANKS[bank], i, R.nameOf(d)); return d; },
        fetchName: (api, bank, i) => memName(api, PATCH_BANKS[bank], memPatch(cardBank(PATCH_BANKS[bank]), i)),
        scanBank: (api, bank, onName, stop) => { const b = PATCH_BANKS[bank]; return b.slot !== undefined ? F.scanBank(api, b, onName, stop) : (async () => { for (let i = 0; i < 128 && !stop?.(); i++) onName(i, await memName(api, b, memPatch(cardBank(b), i))); })(); },
        scanNote: (bank) => (PATCH_BANKS[bank].slot === undefined ? null : 'The names of a board can only be read by selecting each patch. The current patch and its edits are put back.'),
        store: (bank, i, ctx, data) => R.writeParts(patchBuilt, data, ctx.deviceId, memPatch(cardBank(PATCH_BANKS[bank]), i)),
        writable: (bank) => !!(PATCH_BANKS[bank].user || PATCH_BANKS[bank].card), autoNames: [0],
        note: (bank, ctx) => `${F.boardNote(PATCH_BANKS[bank], ctx)}Play selects the patch on the patch receive channel (${F.patchChannel(ctx) + 1}).${memory(PATCH_BANKS[bank])}${F.bankNote(PATCH_BANKS[bank], ctx)}`,
      },
    },
    {
      key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: perfBuilt.size, autoLoad: true,
      setName: setJvName, toCommon: (d) => TR.perfToCommon(d), fromCommon: (c, base) => TR.perfFromCommon(c, base),
      init: initPerformance, fetch: (api) => R.fetchParts(api, perfBuilt), params: perfBuilt.params, receive: R.receiver(perfBuilt),
      sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: 16 }, (_, n) => ({ key: `p${n}`, label: `Part ${n + 1}${n === 9 ? ' (rhythm)' : ''}` }))], sectionLabel: 'Part', cols: 3,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}${i === 9 ? ' (rhythm)' : ''}`,
        columns: [
          { label: 'Receive', params: ['Receive switch'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' },
          { label: 'Patch', params: ['Patch group type', 'Patch group ID', 'Patch number'], role: 'patch' },
          { label: 'Level', params: ['Part level'] }, { label: 'Pan', params: ['Part pan'] }, { label: 'Key range', params: ['Key range lower', 'Key range upper'] },
        ],
        note: 'The parts play in performance mode (System page: Panel mode). Store the performance to keep changes.',
        drumPart: (i) => i === 9, drumLabel: 'Rhythm set', drumKits: rhythmKits,
        setDrumKit: (i, kit, d, ctx) => {
          for (const [label, v] of Object.entries(kit.values)) writeParam(d, perfBuilt.params.find((p) => p.section === `p${i}` && p.label === label), v);
          return rhythmSelect(ctx, kit.values['Patch group type'], kit.values['Patch group ID'], kit.values['Patch number']);
        },
      },
      groupInfo: { 'Voice reserve': { note: 'The sixteen parts share 64 voices.' } },
      name: R.nameOf, nameField: R.nameField(perfBuilt),
      note: (ctx) => (F.sysData(ctx)?.[0] === 1 ? 'The unit is in patch mode and does not take the patches of parts: use Send or play a performance first. ' : '') + 'Edits the performance being played. To edit the patch of a part, select the part under Edit on the Patch page.',
      sendAll: send(perfBuilt, () => 0), toSyx: (data, ctx) => R.writeParts(perfBuilt, data, ctx.deviceId).flat(), fromSyx: R.fromSyx(perfBuilt, baseFor('performance')),
      slots: {
        label: 'Performances', banks: PERF_BANKS.map((b, i) => [i, b.label]), count: 32, slotLabel: (bank, i) => `${PERF_BANKS[bank].label} ${String(i + 1).padStart(2, '0')}`, name: R.nameOf,
        names: (bank) => (PERF_BANKS[bank].preset ? NAMES.performances[PERF_BANKS[bank].preset] : null),
        recall: (bank, i, ctx) => (F.controlChannel(ctx) > 15 ? null : [...(F.sysData(ctx)?.[0] === 0 ? [] : [F.panelMode(ctx, 0)]), ...F.select(F.controlChannel(ctx), PERF_BANKS[bank], i)]),
        play: (api, bank, i) => F.selectPerformance(api, PERF_BANKS[bank], i),
        fetch: async (api, bank, i) => { await F.selectPerformance(api, PERF_BANKS[bank], i); return R.fetchParts(api, perfBuilt); },
        fetchName: (api, bank, i) => memName(api, PERF_BANKS[bank], memPerf(cardBank(PERF_BANKS[bank]), i)),
        store: (bank, i, ctx, data) => R.writeParts(perfBuilt, data, ctx.deviceId, memPerf(cardBank(PERF_BANKS[bank]), i)),
        writable: (bank) => !!(PERF_BANKS[bank].user || PERF_BANKS[bank].card), autoNames: [0],
        note: (bank, ctx) => (F.controlChannel(ctx) > 15 ? 'The control channel is OFF (System page): performances cannot be selected over MIDI.' : `Play selects the performance on the control channel (${F.controlChannel(ctx) + 1}).${memory(PERF_BANKS[bank])}${F.bankNote(PERF_BANKS[bank], ctx)}`),
      },
    },
    {
      key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', size: rhythmBuilt.size,
      setName: setJvName, toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
      init: initRhythm, fetch: (api) => R.fetchParts(api, rhythmBuilt), params: rhythmBuilt.params, receive: R.receiver(rhythmBuilt),
      sections: KEYS.map((k) => ({ key: `k${k}`, label: `${NOTE(k)} (${k})` })), sectionLabel: 'Key', cols: 3, groupInfo: ENVELOPES, name: R.nameOf, nameField: R.nameField(rhythmBuilt),
      target: {
        label: 'Edit', title: 'The rhythm set part 10 plays, or a user rhythm set in memory', options: () => [['temp', 'Performance part 10'], ['u0', 'User rhythm set 1 (memory)'], ['u1', 'User rhythm set 2 (memory)']], value: () => rhythmTarget.key,
        set: (v) => { rhythmTarget.key = v; rhythmTarget.base = v === 'temp' ? RHY_BASE : memRhythm(0, Number(v.slice(1))); },
      },
      note: (ctx) => (rhythmTarget.key === 'temp' ? storeOnlyNote(rhythmBuilt, ctx?.data?.rhythm) + 'Edits the rhythm set part 10 of the performance plays. Store keeps it in a memory.' : 'Edits a user rhythm set in the memory: every change is stored at once.'),
      sendAll: send(rhythmBuilt, () => (rhythmTarget.key === 'temp' ? 0 : null)), toSyx: (data, ctx) => R.writeParts(rhythmBuilt, data, ctx.deviceId, RHY_BASE).flat(), fromSyx: R.fromSyx(rhythmBuilt, baseFor('rhythm')),
      slots: {
        label: 'Rhythm sets', banks: (ctx) => RHYTHM_BANKS.map((b, i) => [i, F.bankLabel(b, ctx)]), count: rhythmCount, slotLabel: (bank, i) => `${RHYTHM_BANKS[bank].label} ${i + 1}`, name: R.nameOf,
        names: (bank, ctx) => { const b = RHYTHM_BANKS[bank]; return b.user || b.card ? null : F.rhythmNames(b.type, rhythmGroup(b, ctx), ctx); },
        fetchName: (api, bank, i) => memName(api, RHYTHM_BANKS[bank], memRhythm(cardBank(RHYTHM_BANKS[bank]), i)),
        scannable: (bank) => !!(RHYTHM_BANKS[bank].user || RHYTHM_BANKS[bank].card), autoNames: [0],
        recall: (bank, i, ctx) => { const b = RHYTHM_BANKS[bank]; const id = rhythmGroup(b, ctx); return id ? [...(F.sysData(ctx)?.[0] === 0 ? [] : [F.panelMode(ctx, 0)]), rhythmSelect(ctx, b.type, id, i)] : null; },
        play: selectRhythm, fetch: async (api, bank, i) => { await selectRhythm(api, bank, i); return R.fetchParts(api, rhythmBuilt, RHY_BASE); },
        store: (bank, i, ctx, data) => R.writeParts(rhythmBuilt, data, ctx.deviceId, memRhythm(cardBank(RHYTHM_BANKS[bank]), i)),
        writable: (bank) => !!(RHYTHM_BANKS[bank].user || RHYTHM_BANKS[bank].card),
        note: (bank, ctx) => `Play puts the set on part 10 of the performance being played.${memory(RHYTHM_BANKS[bank])}${F.bankNote(RHYTHM_BANKS[bank], ctx)}`,
      },
    },
  ],
  requests: [
    { label: 'System', bytes: (ctx) => rq1(MODEL, ctx.deviceId, [0, 0, 0, 0], A('00 00 21 00')) },
    { label: 'Temporary patch (patch mode)', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(PATCH_BASE), A('00 00 18 00')) },
    { label: 'Temporary performance', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(PERF_BASE), A('00 00 20 00')) },
    { label: 'Temporary rhythm set', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(RHY_BASE), A('00 00 63 00')) },
    { label: 'User patches', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(memPatch(0, 0)), A('00 7f 18 00')) },
    { label: 'User performances', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(memPerf(0, 0)), A('00 1f 20 00')) },
    { label: 'User rhythm sets', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(memRhythm(0, 0)), A('00 01 63 00')) },
  ],
  templates: [
    { label: 'Panel mode: patch', bytes: (ctx) => F.panelMode(ctx, 1) },
    { label: 'Panel mode: performance', bytes: (ctx) => F.panelMode(ctx, 0) },
  ],
};

export const _test = { F, STORE_ONLY, R, FW, patchBuilt, perfBuilt, sysBuilt, rhythmBuilt, initPatch, initPerformance, initRhythm, memPatch, memPerf, memRhythm, partPatch, PATCH_BASE, PERF_BASE, RHY_BASE, PATCH_BANKS, PERF_BANKS, RHYTHM_BANKS, MODEL, patchTarget, rhythmTarget, efxFirst, efxLabel, look, place, readParam };
