// Yamaha PTX8 (1987): 64 voices, 32 memories of eight pads, 10 chains. Made from its OS 1.10, which answers the editor in an emulator
// (tools/yamaha/ptx8_emu.mjs, tests/yamaha-ptx8-emu.test.js); docs/devices/yamaha-ptx8.md.
//
// It has one dump: the whole memory, both ways. No message changes a single setting.
import { wholeMemory, lmSimulator, lmItems, fact, YAMAHA } from './yamaha-lm.js';
import * as P from './yamaha-ptx8-data.js';
import * as TR from './yamaha-ptx8-translate.js';

const NAME = 'PTX8', { each, BULK, WAVES, signed } = P, note = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 2}`;
const plus = (v) => (v > 0 ? `+${v}` : String(v)), cents = (v) => `${plus(10 * v)} cent`, fromCents = (t) => { const v = Math.round(parseFloat(t) / 10); return Number.isFinite(v) ? v : null; };
export const E = wholeMemory({
  name: NAME, bulk: BULK, empty: P.emptyImage, timeout: 12000,
  windows: {
    program: { at: P.MEMORY_AT, size: 96, count: P.MEMORIES, label: (n) => `INT ${n + 1}` },
    voice: { at: P.VOICE_AT, size: 16, count: P.VOICES, label: (n, ctx) => `Voice ${n + 1}${ctx ? ` ${P.waveName(E.part(E.image(E.stateOf(ctx)), 'voice', n))}` : ''}`, detail: P.waveName },
    chains: { at: 0, size: P.CHAINS * P.STEPS, label: () => 'Chains' },
  },
  before: 'Its memory protection has to be off.', after: `Press the Memory key of the ${NAME}: it then plays the new settings.`,
  noAnswer: 'Check its Device# (MIDI pages) and that MIDI goes both ways.', notTaken: 'Switch its memory protection off (Memory Protect key, INT=off) and send again.',
});
const imageOf = (ctx) => (ctx ? (E.sync(ctx), E.image(E.stateOf(ctx))) : null);
const voiceAt = (ctx, n) => { const b = imageOf(ctx); return b ? E.part(b, 'voice', n) : P.plainVoice(n); };

// ------------------------------------------------------------------ voices
const num = (key, label, group, offset, min, max, more) => ({ key, label, group, offset, min, max, ...more });
const VOICE_PARAMS = [
  { key: 'wave', label: 'Wave', group: 'Voice', offset: 15, covers: [2, 13, 14, 15], options: WAVES.map((w, i) => [i, w]), dynamic: (d) => (P.isCard(d) ? { options: [...WAVES.map((w, i) => [i, w]), [P.waveOf(d), P.waveName(d)]] } : {}), get: P.waveOf, set: P.setWave, help: 'BD, SD, Rim, Tom: drum samples. E.: electronic drums. The waves of a cartridge are kept, but chosen on the unit' },
  num('level', 'Inst Level', 'Voice', 12, 0, 31),
  num('pitch', 'Pitch', 'Voice', 0, P.PITCH_LOW, P.PITCH_HIGH, { covers: [0, 1], format: cents, parse: fromCents, get: P.voicePitch, set: (d, v) => { d[0] = Math.floor((v + 360) / 120); d[1] = (v + 360) % 120; }, help: 'In steps of 10 cents' }),
  { key: 'loop', label: 'Sound Loop', group: 'Voice', offset: 2, options: [[0, 'off'], [1, 'on']], get: (d) => (d[2] & 0x40 ? 0 : 1), set: (d, v) => { d[2] = (d[2] & ~0x40) | (v ? 0 : 0x40); }, help: 'on: the end of the wave goes round until the envelope or the gate time ends it' },
  num('gate', 'Gate Time', 'Voice', 8, 1, 92, { format: (v) => `${P.gateMs(v)} ms`, parse: (t) => { const ms = parseFloat(t); return Number.isFinite(ms) ? each(92, (i) => i + 1).reduce((a, b) => (Math.abs(P.gateMs(b) - ms) < Math.abs(P.gateMs(a) - ms) ? b : a)) : null; }, help: 'How long the voice sounds before its release' }),
  num('attack', 'Attack Rate', 'Envelope', 3, 1, 99), num('decay1', 'Decay1 Rate', 'Envelope', 4, 1, 99), num('decay1Level', 'Decay1 Level', 'Envelope', 7, 1, 60), num('decay2', 'Decay2 Rate', 'Envelope', 6, 1, 99), num('release', 'Release Rate', 'Envelope', 5, 1, 99),
  num('bendRate', 'Bend Rate', 'Bend', 9, 0, 60, { help: 'How fast the pitch moves' }),
  num('bendRange', 'Bend Range', 'Bend', 10, -60, 60, { format: plus, get: (d) => (d[10] & 0x80 ? -(d[10] & 0x7f) || 0 : d[10]), set: (d, v) => { d[10] = v < 0 ? 0x80 | -v : v; }, help: 'How far the pitch moves during the hit' }),
];
const VOICE = E.page('voice', {
  page: 'Voice', icon: '♪', label: 'Voice', cols: 3, params: VOICE_PARAMS, layout: [{ group: 'Voice' }, { group: 'Envelope' }, { group: 'Bend' }],
  name: P.waveName, groupInfo: { Envelope: { note: 'Rates: a higher number is faster.' } },
  toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
});

// ------------------------------------------------------------------ memories: eight pads
const voiceOptions = { options: each(P.VOICES, (n) => [n, `${n + 1}`]), dynamic: (_d, ctx) => ({ options: each(P.VOICES, (n) => [n, `${n + 1} ${P.waveName(voiceAt(ctx, n))}`]) }) };
const signedAt = (offset, lim) => ({ offset, min: -lim, max: lim, format: plus, get: (d) => signed(d[offset]), set: (d, v) => { d[offset] = v & 0xff; } });
const COLUMNS = [
  ['voice', 'Voice', 'What the pad plays', (p) => ({ offset: p, ...voiceOptions })],
  ['level', 'Level', 'Added to the level of the voice', (p) => signedAt(8 + p, 31)],
  ['pitch', 'Pitch, cents', 'Added to the pitch of the voice, in steps of 10 cents; both together stay from -3600 to +2400', (p) => ({ offset: 0x10 + 2 * p, covers: [0x10 + 2 * p, 0x11 + 2 * p], min: -6000, max: 6000, control: 'number', format: plus, get: (d) => 10 * P.padPitch(d, p), set: (d, v) => P.setPadPitch(d, p, Math.round(v / 10)),
    dynamic: (d, ctx) => { const v = P.voicePitch(voiceAt(ctx, d[p] & 63)); return { min: 10 * (P.PITCH_LOW - v), max: 10 * (P.PITCH_HIGH - v) }; } })],
  ['tPitch', 'Touch Pitch', 'What a harder hit does to the pitch', (p) => signedAt(0x30 + p, 60)],
  ['tAttack', 'Touch Attack', 'What a harder hit does to the attack', (p) => signedAt(0x38 + p, 99)],
  ['tDecay', 'Touch Decay', 'What a harder hit does to the decay', (p) => signedAt(0x20 + p, 99)],
  ['tRev', 'Touch Rev', 'Plays the wave backwards. +1 to +15: for hits harder than that part of the range. -1 to -15: for softer hits', (p) => signedAt(0x28 + p, 15)],
  ['channel', 'MIDI Tr Ch', 'The channel the pad sends on', (p) => ({ offset: 0x40 + p, options: each(16, (i) => [i, String(i + 1)]) })],
  ['note', 'Note', 'The note the pad sends, and the one that plays it when its Key on is on', (p) => ({ offset: 0x48 + p, options: each(128, (n) => [n, `${note(n)} (${n})`]) })],
  ['program', 'MIDI P.C.', 'The program change the pad sends when the memory is selected', (p) => ({ offset: 0x50 + p, options: [[0, 'off'], ...each(128, (n) => [n + 1, String(n + 1)])] })],
  ['gate', 'MIDI G.T.', 'How long the note it sends lasts', (p) => ({ offset: 0x58 + p, min: 1, max: 255, get: (d) => d[0x58 + p] + 1, set: (d, v) => { d[0x58 + p] = v - 1; } })],
];
const PAD_PARAMS = each(8, (p) => COLUMNS.map(([key, label, help, f]) => ({ key: `p${p + 1}.${key}`, label: `Pad${p + 1} ${label}`, group: `Pad${p + 1}`, help, ...f(p) }))).flat(), padParam = new Map(PAD_PARAMS.map((p) => [p.key, p]));
const ON_UNIT = `Set on the ${NAME} itself, not here: Receive Ch, Key on, Prog Change, Ch Message, Device#, Sens, Att, Sens Curve and Memory Protect. They are not in the memory it sends.`;
const MEMORY = E.page('program', {
  page: 'Memory', icon: '▦', label: 'Memory', params: PAD_PARAMS,
  note: `${E.waits} ${ON_UNIT} Touch settings: in the emulator they followed how hard the hit before was, not the hit itself. This is not checked on a real ${NAME}.`,
  kit: {
    label: 'Pads', places: true, keepOrder: true, columns: COLUMNS.map(([key, label, help]) => ({ key, label, help })), channel: () => null,
    maps: () => [{ key: 'm', label: 'Pads', kit: { label: '', notes: each(8, (p) => ({ note: p, label: `Pad${p + 1}` })) } }], param: (_m, c, p) => padParam.get(`p${p + 1}.${c}`),
  },
  toCommon: TR.programToCommon, fromCommon: TR.programFromCommon,
});

// ------------------------------------------------------------------ chains
const CHAIN_PARAMS = each(P.CHAINS, (c) => [
  ...each(P.STEPS, (s) => ({ key: `c${c}.${s}`, label: `Step ${s + 1}`, group: `Chain ${c + 1}`, section: `c${c}`, offset: P.STEPS * c + s, options: each(P.MEMORIES, (i) => [i + 1, `INT ${i + 1}`]), get: (d) => (d[P.STEPS * c + s] & 31) + 1, set: (d, v) => { const i = P.STEPS * c + s; d[i] = (d[i] & 0xe0) | (v - 1); } })),
  { key: `c${c}.last`, label: 'Length', group: `Chain ${c + 1}`, section: `c${c}`, offset: P.STEPS * c, covers: each(P.STEPS, (s) => P.STEPS * c + s), min: 1, max: 32, control: 'number', get: (d) => P.lastStep(d, c), set: (d, v) => P.setLastStep(d, c, v), help: 'The chain starts again after this step' },
]).flat();
const CHAIN = E.page('chains', {
  page: 'Chains', icon: '⇄', label: 'Chains', params: CHAIN_PARAMS, sections: each(P.CHAINS, (c) => ({ key: `c${c}`, label: String(c + 1) })), sectionLabel: 'Chain', layout: each(P.CHAINS, (c) => ({ group: `Chain ${c + 1}`, wide: true })),
  groupInfo: Object.fromEntries(each(P.CHAINS, (c) => [`Chain ${c + 1}`, { note: 'A step is the memory it selects. The steps after the length are kept, but not used.' }])),
  toCommon: TR.keepToCommon('chains', () => 'PTX8 chains'), fromCommon: TR.keepFromCommon('chains'),
});

// ------------------------------------------------------------------ the whole memory
const title = (d) => { const s = new Set(each(P.MEMORIES, (m) => Array.from(E.part(d, 'program', m)).join())); return `${s.size} different memories`; };
const WHOLE = E.memoryPage({
  key: 'memory', params: [
    fact('waves', 'Voices with cartridge waves', (d) => each(P.VOICES, (n) => E.part(d, 'voice', n)).filter(P.isCard).length, 'They sound only with that cartridge in the slot'),
    fact('chains', 'Chains in use', (d) => each(P.CHAINS, (c) => P.lastStep(d, c)).filter((n) => n > 1 && n < 33).length, 'Chains with more than one step'),
  ],
  note: `All voices, memories and chains, as read. ${ON_UNIT}`,
  toCommon: TR.keepToCommon('memory', title), fromCommon: TR.keepFromCommon('memory'),
});
function describe(raw) { return BULK.isAsk(raw) ? `${NAME} request: whole memory` : BULK.isDump(raw) ? `${NAME} whole memory${BULK.bytesOf(raw) ? '' : ' (damaged or cut short)'}` : null; }

const def = {
  coverage: `Edits the ${NAME}'s 64 voices, 32 memories and 10 chains through its whole memory. Nothing is live: it has no messages for single settings. Checked with its own OS 1.10 in an emulator, not on hardware.`,
  sysex: { manufacturer: [YAMAHA], deviceIdDefault: 0 }, identity: false, sds: false,
  unitSetup: [
    { name: 'Memory Protect', value: 'INT=off', where: 'Memory Protect key', need: 'taking what the editor sends.', required: true, more: 'It is on after every power up. "Memory protected" in the display: nothing was taken.' },
    { name: 'Device#', value: 'this editor\'s device number', where: 'MIDI key, Device# page', need: 'reading and sending.', required: true, more: 'Number 1 is SysEx device ID 0 here. off: it neither sends nor takes its memory.' },
    { name: 'Ch Message', value: 'on', where: 'MIDI key, Ch Message page', need: 'playing it over MIDI.', more: 'Then set Receive Ch, Key on for each pad and Prog Change in the pages after it.' },
  ],
  describe, recognise: (raw) => !!BULK.bytesOf(raw), isOwn: BULK.isDump, isRequest: BULK.isAsk,
  simulate: () => lmSimulator(BULK, P.emptyImage()),
  libraryItems: (msgs) => lmItems(msgs, BULK, (d) => [
    ...each(P.MEMORIES, (n) => ({ key: `m${n}`, label: `Memory INT ${n + 1}`, name: `INT ${n + 1}`, object: 'program', data: E.part(d, 'program', n) })),
    ...each(P.VOICES, (n) => { const v = E.part(d, 'voice', n); return { key: `v${n}`, label: `Voice ${n + 1}`, name: P.waveName(v), object: 'voice', data: v }; }),
  ], describe, title),
  objects: [MEMORY, VOICE, CHAIN, WHOLE],
  requests: [{ label: 'Whole memory', bytes: BULK.ask, needs: 'reply' }],
  fullDump: [{ label: 'Whole memory', entry: 'Whole memory', bytes: BULK.ask, accept: BULK.isDump, expect: 1, timeout: 12000, retry: 1, seconds: 4 }],
  midiNotes: [
    'With Ch Message on, a note on the Receive Ch plays every pad whose Key on is on and whose Note it is; the velocity counts.',
    'With Prog Change on, programs 1-32 select the memories INT 1-32.',
    'Each pad sends its own note, channel, gate time and program change (Memory page).',
  ],
};
export default def;
export const _test = { E };
