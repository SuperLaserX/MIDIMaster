// Roland JV-880, JV-80, JV-90 and JV-1000: one editor for the family (Roland DT1 / RQ1, model 46H, the same addresses).
//
// The four differ in block sizes, waves, preset memories and in what the keyboards add (zones, pedals, C1 slider, transmit
// switches). A definition gives those as `cfg` (roland-jv880.js, roland-jv80.js, roland-jv90.js, roland-jv1000.js):
//   name, blocks (roland-jv880-fw.js, or changed by roland-jv80-docs.js), waves, numbers8 (patches numbered 11-88)
//   keyboard: the zone, pedal and transmit settings do something here (the JV-880 only keeps them)
//   banks: [{letter, label, msb, lsb, from, media, first, mem, patches, performances, rhythm, exp}]
//     bank select msb / lsb and program number `from` on select it; `first`: its number in a part (0-255) with patch group
//     `media`; mem: 0 internal, 1 data card; patches / performances: preset names; false: the bank has none
//   setup2: more rhythm keys 28-35 and 97-103 (JV-90); printed: names come from the manual, so they are compared loosely
//   extras: patch groups, sequencer switch, redamper switch; masterVolume; boardPatches: a board's patches can be selected
//   noOutputs, noScale: no output selects / scale tunes; lfoPitch: how the LFO pitch depth reads
//   protect: line for the store notes; unitSetup, coverage, fromDocs, modelId

import { named, readText, readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, dt1Chunks, rq1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { h, dialog } from '../../core/ui/dom.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { dt1Blocks, A } from './roland-dt1-blocks.js';
import { jv880Translator } from './roland-jv880-translate.js';

const MODEL = [0x46];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ values as the LCD shows them
const NOTE = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const sign = (v) => (v > 0 ? `+${v}` : String(v));
const two = (i) => String(i + 1).padStart(2, '0');
const PAN = (v) => (v === 128 ? 'RND' : v < 64 ? `L${64 - v}` : v === 64 ? '0' : `${v - 64}R`);
const opt = (...names) => ({ options: named(names) });
const ONOFF = opt('OFF', 'ON');
const S64 = { format: (v) => sign(v - 64) }; // 1-127 = -63..+63, and the -48..+48, -50..+50, -12..+12 ones
const KF16 = opt('-100', '-70', '-50', '-30', '-10', '0', '+10', '+20', '+30', '+40', '+50', '+70', '+100', '+120', '+150', '+200');
const KF15 = opt('-100', '-70', '-50', '-40', '-30', '-20', '-10', '0', '+10', '+20', '+30', '+40', '+50', '+70', '+100');
const KEYOFF = { format: (v) => (v === 128 ? 'KEY-OFF' : String(v)) };
const CURVE = opt('1', '2', '3', '4', '5', '6', '7');
const CH = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const REVERB = opt('ROOM1', 'ROOM2', 'STAGE1', 'STAGE2', 'HALL1', 'HALL2', 'DELAY', 'PAN-DLY');
const DEST = opt('OFF', 'PITCH', 'CUTOFF', 'RESONANCE', 'LEVEL', 'PITCH LFO1', 'PITCH LFO2', 'TVF LFO1', 'TVF LFO2', 'TVA LFO1', 'TVA LFO2', 'LFO1 RATE', 'LFO2 RATE');
const RANDOM = opt('0', '5', '10', '20', '30', '40', '50', '70', '100', '200', '300', '400', '500', '600', '800', '1200');
const NUM = { input: 'number' };

// ------------------------------------------------------------------ waves and patch numbers
// The expansion board in the unit cannot be read by SysEx: the user picks it (Expansion board on the Patch page).
const BOARDS = Object.entries(SRJV80_BOARDS).map(([id, b]) => [Number(id), b]);
const BOARD_NAMES = { 1: 'Pop', 2: 'Orchestral', 3: 'Piano', 4: 'Vintage Synth', 5: 'World', 6: 'Dance', 7: 'Super Sound Set', 8: 'Keyboards of the 60s & 70s', 9: 'Session', 10: 'Bass & Drum', 11: 'Techno', 12: 'Hip Hop', 13: 'Vocal', 14: 'Asia', 15: 'Special FX', 16: 'Orchestral II', 17: 'Country', 18: 'Latin', 19: 'House' };
const boardName = (id) => `SR-JV80-${String(id).padStart(2, '0')}${BOARD_NAMES[id] ? ` ${BOARD_NAMES[id]}` : ''}`;
const boardOf = (ctx) => ctx?.settings?.jv880Board || 0;

const LAYERED = named(['LAYER', 'ZONE', 'SINGLE']);
const PROGRAMS = { options: [...Array.from({ length: 128 }, (_, i) => [i, `${String(i + 1).padStart(3, '0')} (${i < 64 ? 'A' : 'B'}${((i & 63) >> 3) + 1}${(i & 7) + 1})`]), [128, 'OFF']] };
const OR_OFF = { format: (v) => (v === 128 ? 'OFF' : String(v)) };
const ASSIGN = { options: [...Array.from({ length: 96 }, (_, i) => [i, `CC ${i}`]), [96, 'AFTERTOUCH'], [97, 'BEND-UP'], [98, 'BEND-DOWN'], [99, 'PROG-UP'], [100, 'PROG-DOWN']] };
const POLARITY = opt('STANDARD', 'REVERSE');
const PEDAL_MODE = { ...opt('OFF', 'INT', 'MIDI', 'I+M'), help: 'INT: this unit, MIDI: MIDI OUT, I+M: both.' };
const letters = (i) => `${((i & 63) >> 3) + 1}${(i & 7) + 1}`;

// ------------------------------------------------------------------ parameters: [offset, label, card, display]
const NAME = Array.from({ length: 12 }, (_, i) => [i, `Name ${i + 1}`, 'Name', { hidden: true }]);
const effects = (at, output) => [ // reverb (4 bytes) and chorus (6)
  [at, 'Reverb type', 'Reverb', REVERB], [at + 1, 'Reverb level', 'Reverb'], [at + 2, 'Reverb time', 'Reverb'],
  [at + 3, 'Reverb feedback', 'Reverb', { help: 'With reverb type DELAY or PAN-DLY.' }],
  [at + 4, 'Chorus type', 'Chorus', opt('CHORUS1', 'CHORUS2', 'CHORUS3')], [at + 5, 'Chorus level', 'Chorus'], [at + 6, 'Chorus depth', 'Chorus'],
  [at + 7, 'Chorus rate', 'Chorus'], [at + 8, 'Chorus feedback', 'Chorus'], [output, 'Chorus output', 'Chorus', opt('MIX', 'REVERB')],
];

// The unit refuses a low end above the high one (velocity and key ranges)
const notAbove = { dynamic: (d, _c, p) => ({ max: d[p.offset + 1] }) };
const notBelow = { dynamic: (d, _c, p) => ({ min: d[p.offset - 1] }) };
/** The JV-80 counts the LFO pitch depth in cents. */
export const PITCH_CENTS = { format: (v) => sign((v - 64) * 10) };
const lfo = (n, at, pitch = S64) => [
  [at, `LFO${n} waveform`, `LFO ${n}`, opt('TRI', 'SIN', 'SAW', 'SQR', 'RND1', 'RND2')], [at + 1, `LFO${n} offset`, `LFO ${n}`, opt('-100', '-50', '0', '+50', '+100')],
  [at + 2, `LFO${n} synchro`, `LFO ${n}`, ONOFF], [at + 3, `LFO${n} rate`, `LFO ${n}`], [at + 4, `LFO${n} delay`, `LFO ${n}`, KEYOFF],
  [at + 6, `LFO${n} fade`, `LFO ${n}`, opt('IN', 'OUT')], [at + 7, `LFO${n} fade time`, `LFO ${n}`],
  [at + 8, `LFO${n} pitch depth`, `LFO ${n}`, pitch], [at + 9, `LFO${n} TVF depth`, `LFO ${n}`, S64], [at + 10, `LFO${n} TVA depth`, `LFO ${n}`, S64],
];
const env = (k, card, at, signed) => [1, 2, 3, 4].flatMap((i) => [[at + (i - 1) * 2, `${k}-ENV T${i}`, card], ...(k === 'A' && i === 4 ? [] : [[at + (i - 1) * 2 + 1, `${k}-ENV L${i}`, card, signed ? S64 : {}]])]);
// The eight reserves share 28 voices; the unit ignores a value that would pass that
const reserve = { dynamic: (d, _c, p) => { let used = 0; for (let i = 0; i < 8; i++) if (0x17 + i !== p.offset) used += d[0x17 + i]; return { max: Math.max(d[p.offset], 28 - used) }; } };
const ONSTART = { help: 'ON again each time the unit is switched on.' };
const SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const PATCH_BASE = A('00 08 20 00');
const partBase = (p) => A('00 00 20 00') + p * A('00 01 00 00');
const PERF_BASE = A('00 00 10 00');
const RHY_BASE = A('00 07 40 00');
const SETUP2 = A('00 20 00 00'); // the JV-90's keys 28-35 (+38 00) and 97-103 (+40 00)
const SETUP2_END = A('00 21 00 00');
// ------------------------------------------------------------------ envelopes, sections
function envelope(k, extra = {}) {
  return (ps) => {
    const key = (l) => ps.find((p) => p.label === l)?.key;
    const times = [1, 2, 3, 4].map((i) => key(`${k}-ENV T${i}`));
    const levels = [1, 2, 3, 4].map((i) => (k === 'A' && i === 4 ? 0 : key(`${k}-ENV L${i}`)));
    if ([...times, ...levels].some((x) => x === undefined)) return false;
    return { times, levels, start: 0, sustain: 2, ...extra };
  };
}
const ENVELOPES = { Pitch: { envelope: envelope('P', { bipolar: true }) }, Filter: { envelope: envelope('F') }, Amplifier: { envelope: envelope('A') } };
const PATCH_TARGETS = [['patch', 'Patch mode'], ...Array.from({ length: 7 }, (_, p) => [`p${p}`, `Performance part ${p + 1}`])];

const hex = (l) => Array.from(l, (b) => b.toString(16).padStart(2, '0')).join(' ');
const readName = async (api, a) => readText(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), 12), 0, 12);

/** The definition of one unit of the family, and what its tests use. */
export function jv80Family(cfg) {
  const { name: UNIT, blocks: FW, waves: WAVES, banks: BANKS, keyboard = false, extras = false, setup2 = false } = cfg;
  const R = dt1Blocks({ model: MODEL, blocks: FW });
  const slotNo = cfg.numbers8 ? (i) => letters(i) : two;

  // Wave names of a group (0 INT, 1 EXP, 2 PCM), or null when they are not known
  const waveNames = (group, ctx) => (group === 0 ? WAVES : group === 1 ? SRJV80_BOARDS[boardOf(ctx)]?.waves || null : null);
  function waveOptions(group, current, ctx) {
    const names = waveNames(group, ctx);
    const list = Array.from({ length: names ? names.length : 255 }, (_, i) => [i, `${two(i)}${names ? ` ${names[i]}` : ''}`]);
    if (current >= list.length) list.push([current, `${two(current)} (no such wave)`]);
    return list;
  }
  const waveNumber = { dynamic: (d, ctx, p) => { const options = waveOptions(d[p.offset - 1], (d[p.offset] << 4) | d[p.offset + 1], ctx); return { options, format: (v) => options.find(([x]) => x === v)?.[1] ?? two(v) }; } };
  const waveGroup = { ...opt('INT', 'EXP', 'PCM'), relayout: true, help: 'INT: internal, EXP: expansion board (SR-JV80), PCM: PCM card (SO-PCM1).' };

  // Patch numbers of a part: 0-255 within a patch group (the JV-880 and JV-80 have one group)
  const MEDIA = 0x23 - 0x17; // patch group, from the patch number
  const mediaOf = (d, at) => (extras && d ? d[at + MEDIA] : 0);
  const bankOf = (media, n) => BANKS.findIndex((b) => b.media === media && n >= b.first && n < b.first + 64);
  const boardPatches = (ctx) => SRJV80_BOARDS[boardOf(ctx)]?.patches || null;
  /** Patch names of a bank known without the unit, or null. */
  const patchNames = (b, ctx) => (b.exp ? boardPatches(ctx)?.slice(b.first, b.first + 64) : null) || b.patches || null;
  function patchLabel(media, n, ctx) {
    const k = bankOf(media, n); const b = BANKS[k]; const i = n - b.first;
    return `${b.letter}${slotNo(i)} ${patchNames(b, ctx)?.[i] || ctx?.names?.patch?.get(`${k}:${i}`) || ''}`.trim();
  }
  const RHYTHM_SETS = BANKS.map((b, bank) => ({ ...b, bank })).filter((b) => b.rhythm);
  const patchNumber = { dynamic: (d, ctx, p) => {
    const media = mediaOf(d, p.offset);
    if (p.section === 'p7') {
      const sets = BANKS.filter((b) => b.media === media).map((b) => [b.first, b.rhythm || `${b.label} set`]);
      return { options: sets, format: (v) => sets[v >> 6]?.[1] ?? String(v), label: 'Rhythm set' };
    }
    const count = BANKS.filter((b) => b.media === media).length * 64;
    return { options: Array.from({ length: count }, (_, n) => [n, patchLabel(media, n, ctx)]), format: (v) => (v < count ? patchLabel(media, v, ctx) : `${v + 1} (no such patch)`) };
  } };
  const invalid = { hidden: true }; // "for JV-880 and invalid with" the JV-90 and JV-1000, says their manual: kept, not shown

  // The JV-880 keeps the keyboards' settings without using them: one card, raw numbers
  const JV80 = 'JV-80 settings';
  const JV80_NOTE = 'Settings of the JV-80 keyboard. The JV-880 keeps them but does not use them.';
  const kb = (group, real, raw = NUM) => (keyboard ? [group, real] : [JV80, raw]);

  const PATCH_COMMON = [
    ...NAME,
    [0x18, 'Level', 'Common'], [0x19, 'Pan', 'Common', { format: PAN }], [0x17, 'Analog feel depth', 'Common'], [0x0c, 'Velocity switch', 'Common', { ...ONOFF, help: 'ON: the tones play in their velocity ranges.' }],
    [0x1c, 'Key assign', 'Keys', opt('POLY', 'SOLO')], [0x1d, 'Legato', 'Keys', ONOFF], [0x1a, 'Bend range down', 'Keys', S64], [0x1b, 'Bend range up', 'Keys', { format: sign }],
    [0x1e, 'Porta switch', 'Portamento', ONOFF], [0x1f, 'Porta mode', 'Portamento', opt('LEGATO', 'NORMAL')], [0x20, 'Porta type', 'Portamento', opt('TIME', 'RATE')], [0x21, 'Porta time', 'Portamento'],
    ...effects(0x0d, 0x16),
  ];

  const TONE = [
    [0x03, 'Tone switch', 'Wave and ranges', ONOFF], [0x00, 'Wave group', 'Wave and ranges', waveGroup], [0x01, 'Wave', 'Wave and ranges', waveNumber],
    [0x04, 'FXM switch', 'Wave and ranges', ONOFF], [0x05, 'FXM depth', 'Wave and ranges', { format: (v) => String(v + 1) }],
    [0x06, 'Velocity range low', 'Wave and ranges', notAbove], [0x07, 'Velocity range high', 'Wave and ranges', notBelow], [0x08, 'Volume switch', 'Wave and ranges', ONOFF], [0x09, 'Hold-1 switch', 'Wave and ranges', ONOFF],
    [0x61, 'Delay mode', 'Wave and ranges', opt('NORMAL', 'HOLD', 'PLAYMATE')], [0x62, 'Delay time', 'Wave and ranges', KEYOFF],
    [0x38, 'Pitch coarse', 'Pitch', S64], [0x39, 'Pitch fine', 'Pitch', S64], [0x3a, 'Random pitch', 'Pitch', RANDOM], [0x3b, 'Pitch keyfollow', 'Pitch', KF16],
    [0x40, 'P-ENV depth', 'Pitch', S64], [0x3c, 'P-ENV velocity', 'Pitch', S64], [0x3d, 'P-ENV T1 velocity', 'Pitch', KF15], [0x3e, 'P-ENV T4 velocity', 'Pitch', KF15], [0x3f, 'P-ENV time keyfollow', 'Pitch', KF15],
    ...env('P', 'Pitch', 0x41, true),
    [0x49, 'TVF type', 'Filter', opt('OFF', 'LPF', 'HPF')], [0x4a, 'TVF cutoff freq', 'Filter'], [0x4b, 'TVF resonance', 'Filter'], [0x4c, 'TVF reso mode', 'Filter', opt('SOFT', 'HARD')], [0x4d, 'TVF keyfollow', 'Filter', KF16],
    [0x53, 'F-ENV depth', 'Filter', S64], [0x4e, 'F-ENV velocity curve', 'Filter', CURVE], [0x4f, 'F-ENV velocity', 'Filter', S64], [0x50, 'F-ENV T1 velocity', 'Filter', KF15], [0x51, 'F-ENV T4 velocity', 'Filter', KF15], [0x52, 'F-ENV time keyfollow', 'Filter', KF15],
    ...env('F', 'Filter', 0x54, false),
    [0x5c, 'TVA level', 'Amplifier'], [0x5d, 'TVA keyfollow', 'Amplifier', KF15], [0x5e, 'TVA pan', 'Amplifier', { format: PAN }], [0x60, 'TVA panning keyfollow', 'Amplifier', KF15],
    [0x64, 'A-ENV velocity curve', 'Amplifier', CURVE], [0x65, 'A-ENV velocity', 'Amplifier', S64], [0x66, 'A-ENV T1 velocity', 'Amplifier', KF15], [0x67, 'A-ENV T4 velocity', 'Amplifier', KF15], [0x68, 'A-ENV time keyfollow', 'Amplifier', KF15],
    ...env('A', 'Amplifier', 0x69, false),
    ...lfo(1, 0x22, cfg.lfoPitch), ...lfo(2, 0x2d, cfg.lfoPitch),
    ...[['Mod', 'Modulation', 0x0a], ['After', 'Aftertouch', 0x12], ['Exp', 'Expression', 0x1a]].flatMap(([k, card, at]) => [1, 2, 3, 4].flatMap((n) => [
      [at + (n - 1) * 2, `${k}${n} destination`, card, DEST], [at + (n - 1) * 2 + 1, `${k}${n} depth`, card, S64]])),
    [0x70, 'Output dry level', 'Output'], [0x71, 'Output reverb send', 'Output'], [0x72, 'Output chorus send', 'Output'],
    ...(cfg.noOutputs ? [] : [[0x73, 'Output select', 'Output', extras ? invalid : { ...opt('MAIN', 'SUB'), help: 'Heard with Output mode 4OUT (System page).' }]]),
    ...(extras ? [[0x74, 'Redamper switch', 'Wave and ranges', { ...ONOFF, help: 'ON: pressing the hold pedal while a released note still sounds holds it.' }]] : []),
  ];

  const RHYTHM_NOTE = [
    [0x03, 'Tone switch', 'Wave and ranges', ONOFF], [0x00, 'Wave group', 'Wave and ranges', waveGroup], [0x01, 'Wave', 'Wave and ranges', waveNumber], [0x05, 'Mute group', 'Wave and ranges', { options: Array.from({ length: 32 }, (_, i) => [i, i ? String(i) : 'OFF']) }],
    [0x06, 'ENV mode', 'Wave and ranges', opt('NO-SUSTAIN', 'SUSTAIN')], [0x09, 'Bender range', 'Wave and ranges'],
    [0x04, 'Pitch coarse', 'Pitch', { format: NOTE }], [0x07, 'Pitch fine', 'Pitch', S64], [0x08, 'Random pitch', 'Pitch', RANDOM],
    [0x0c, 'P-ENV depth', 'Pitch', S64], [0x0a, 'P-ENV velocity', 'Pitch', S64], [0x0b, 'P-ENV time velocity', 'Pitch', KF15], ...env('P', 'Pitch', 0x0d, true),
    [0x15, 'TVF type', 'Filter', opt('OFF', 'LPF', 'HPF')], [0x16, 'TVF cutoff freq', 'Filter'], [0x17, 'TVF resonance', 'Filter'], [0x18, 'TVF reso mode', 'Filter', opt('SOFT', 'HARD')],
    [0x1b, 'F-ENV depth', 'Filter', S64], [0x19, 'F-ENV velocity', 'Filter', S64], [0x1a, 'F-ENV time velocity', 'Filter', KF15], ...env('F', 'Filter', 0x1c, false),
    [0x24, 'TVA level', 'Amplifier'], [0x25, 'TVA pan', 'Amplifier', { format: PAN }], [0x27, 'A-ENV velocity', 'Amplifier', S64], [0x28, 'A-ENV time velocity', 'Amplifier', KF15], ...env('A', 'Amplifier', 0x29, false),
    [0x30, 'Output dry level', 'Output'], [0x31, 'Output reverb send', 'Output'], [0x32, 'Output chorus send', 'Output'], ...(cfg.noOutputs ? [] : [[0x33, 'Output select', 'Output', extras ? invalid : { ...opt('MAIN', 'SUB'), help: 'Heard with Output mode 4OUT (System page).' }]]),
  ];

  const PERF_COMMON = [
    ...NAME, ...effects(0x0d, 0x16),
    ...Array.from({ length: 8 }, (_, i) => [0x17 + i, `Voice reserve part ${i + 1}`, 'Voice reserve', reserve]),
    [0x0c, 'Key mode', ...kb('Keyboard', { options: LAYERED, help: 'LAYER: all parts, ZONE: parts in their key ranges, SINGLE: only the part chosen on the unit.' })],
  ];
  const range = (at, k) => { const card = keyboard ? `${k} zone` : JV80; return [[at, `${k} key range low`, card, { ...NUM, ...notAbove, format: NOTE }], [at + 1, `${k} key range high`, card, { ...NUM, ...notBelow, format: NOTE }], [at + 2, `${k} transpose`, card, keyboard ? S64 : { ...NUM, ...S64 }],
    [at + 3, `${k} velocity sense`, card, keyboard ? S64 : NUM], [at + 4, `${k} velocity max`, card, keyboard ? {} : NUM], [at + 5, `${k} velocity curve`, card, CURVE]]; };
  const PART = [
    ...(extras ? [[0x23, 'Patch group', 'Part', { ...opt('BASIC', 'PRESET', 'EXP', 'PCM'), relayout: true, help: 'BASIC: internal, data card and JV-80 presets. PRESET: A to D. EXP: expansion board. PCM: PCM card.' }]] : []),
    [0x17, 'Patch', 'Part', patchNumber], [0x19, 'Level', 'Part'], [0x1a, 'Pan', 'Part', { format: PAN }], [0x1b, 'Tune coarse', 'Part', S64], [0x1c, 'Tune fine', 'Part', S64],
    [0x1d, 'Reverb', 'Part', ONOFF], [0x1e, 'Chorus', 'Part', ONOFF],
    ...(cfg.noOutputs ? [] : [[0x22, 'Output', 'Part', extras ? invalid : { ...opt('MAIN', 'SUB', 'PATCH'), help: 'With Output mode 4OUT (System page). The unit shows MN, SB, PAT.' }]]),
    ...(extras ? [[0x24, 'Sequencer switch', 'Receive', opt('ON', 'OFF')]] : []),
    [0x15, 'Rx switch', 'Receive', ONOFF], [0x16, 'Rx channel', 'Receive', { options: CH }], [0x1f, 'Rx program change', 'Receive', ONOFF], [0x20, 'Rx volume', 'Receive', ONOFF], [0x21, 'Rx hold', 'Receive', ONOFF],
    [0x00, 'Transmit switch', ...kb('Transmit zone', ONOFF, ONOFF)], [0x01, 'Transmit channel', ...kb('Transmit zone', { options: CH }, { options: CH })], [0x02, 'Transmit program change', ...kb('Transmit zone', PROGRAMS)], [0x04, 'Transmit volume', ...kb('Transmit zone', OR_OFF)], [0x06, 'Transmit pan', ...kb('Transmit zone', OR_OFF)],
    ...range(0x08, 'Transmit'), [0x0e, 'Internal switch', ...kb('Internal zone', { ...ONOFF, help: 'The keyboard plays this part.' }, ONOFF)], ...range(0x0f, 'Internal'),
  ];

  const PEDALS = 'Pedals and C1 slider';
  const SYSTEM = [
    [0x00, 'Panel mode', 'System', { ...opt('PERFORMANCE', 'PATCH'), help: 'What the unit plays: a performance (8 parts) or one patch.' }],
    [0x01, 'Master tune', 'System', { format: (v) => `${(427.2 + v * 0.2).toFixed(1)}Hz` }], ...(cfg.noOutputs ? [] : [[0x21, 'Output mode', 'System', extras ? invalid : opt('2OUT', '4OUT')]]), [0x04, 'Reverb switch', 'System', { ...ONOFF, ...ONSTART }], [0x05, 'Chorus switch', 'System', { ...ONOFF, ...ONSTART }],
    ...(cfg.noOutputs ? [] : [[0x22, 'Rhythm edit key', 'System', extras ? invalid : opt('INT&MIDI', 'INT')]]),
    ...(cfg.masterVolume ? [[0x90, 'Dummy', 'System', invalid], [0x91, 'Master volume', 'System', { help: 'JV Level on the unit.' }]] : []),
    [0x1e, 'Patch receive channel', 'MIDI', { options: CH }], [0x20, 'Control channel', 'MIDI', { options: [...CH, [16, 'OFF']], help: 'Program changes on it select performances.' }],
    [0x15, 'Rx program change', 'MIDI', ONOFF], [0x16, 'Rx program bank select', 'MIDI', ONOFF], [0x11, 'Rx control change', 'MIDI', ONOFF], [0x10, 'Rx volume', 'MIDI', ONOFF], [0x13, 'Rx modulation', 'MIDI', ONOFF], [0x14, 'Rx pitch bend', 'MIDI', ONOFF], [0x12, 'Rx aftertouch', 'MIDI', ONOFF],
    [0x02, 'Key transpose', ...kb('Keyboard', S64, { ...NUM, ...S64 })], [0x03, 'Transpose switch', ...kb('Keyboard', ONOFF, ONOFF)],
    [0x06, 'Hold polarity', ...kb(PEDALS, POLARITY)], [0x07, 'Pedal 1 polarity', ...kb(PEDALS, POLARITY)], [0x08, 'Pedal 1 mode', ...kb(PEDALS, PEDAL_MODE)], [0x09, 'Pedal 1 assign', ...kb(PEDALS, ASSIGN)],
    [0x0a, 'Pedal 2 polarity', ...kb(PEDALS, POLARITY)], [0x0b, 'Pedal 2 mode', ...kb(PEDALS, PEDAL_MODE)], [0x0c, 'Pedal 2 assign', ...kb(PEDALS, ASSIGN)], [0x0d, 'C1 mode', ...kb(PEDALS, PEDAL_MODE)], [0x0e, 'C1 assign', ...kb(PEDALS, ASSIGN)], [0x0f, 'Aftertouch threshold', ...kb('Keyboard', {})],
    ...['volume', 'control change', 'aftertouch', 'modulation', 'bender', 'program change', 'bank select'].map((n, i) => [0x17 + i, `Transmit ${n}`, ...kb('MIDI transmit', ONOFF, ONOFF)]), [0x1f, 'Patch transmit channel', ...kb('MIDI transmit', { options: [...CH, [16, 'Rx-Ch'], [17, 'OFF']], help: 'Rx-Ch: the patch receive channel.' })],
  ];
  const SCALES = [[0x23, 'Scale tune switch', 'Scale tune', ONOFF],
    ...['Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part 5', 'Part 6', 'Part 7', 'Part 8', 'Patch mode'].flatMap((who, k) => SCALE.map((n, i) => [0x24 + k * 12 + i, `${who} ${n}`, who, S64]))];

  // ------------------------------------------------------------------ the objects
  const patchTarget = { key: 'patch', base: PATCH_BASE };
  const patchBuilt = R.build([
    { key: 'c', block: 'patchCommon', spec: PATCH_COMMON, address: PATCH_BASE, section: 'common' },
    ...[0, 1, 2, 3].map((n) => ({ key: `t${n}`, block: 'tone', spec: TONE, address: PATCH_BASE + A('00 00 08 00') + n * 128, section: `t${n}` })),
  ], (a) => a - PATCH_BASE + patchTarget.base);
  const perfBuilt = R.build([
    { key: 'c', block: 'perfCommon', spec: PERF_COMMON, address: PERF_BASE, section: 'common' },
    ...Array.from({ length: 8 }, (_, n) => ({ key: `p${n}`, block: 'part', spec: PART, address: PERF_BASE + A('00 00 08 00') + n * 128, section: `p${n}` })),
  ]);
  // The JV-90's 15 extra keys stand last, so that the first 61 are the other units' rhythm set
  const span = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const KEYS = [...span(36, 96), ...(setup2 ? [...span(28, 35), ...span(97, 103)] : [])];
  const keyAddress = (k) => (k < 36 ? SETUP2 + A('00 00 38 00') + (k - 28) * 128 : k > 96 ? SETUP2 + A('00 00 40 00') + (k - 97) * 128 : RHY_BASE + (k - 36) * 128);
  /** The rhythm set in a memory, as a map from the addresses of the temporary one (keys 28-35 and 97-103 lie apart). */
  const rhythmAt = (bank) => (a) => (a >= SETUP2 && a < SETUP2_END ? a + (bank + 1) * A('01 00 00 00') : a - RHY_BASE + memRhythm(bank));
  const rhythmTarget = { key: 'temp' };
  const rhythmBuilt = R.build(KEYS.map((k) => ({ key: `k${k}`, block: 'note', spec: RHYTHM_NOTE, address: keyAddress(k), section: `k${k}` })), (a) => (rhythmTarget.key === 'temp' ? a : rhythmAt(0)(a)));
  const sysBuilt = R.build([{ key: 's', block: 'system', spec: [...SYSTEM, ...(cfg.noScale ? [] : SCALES)], address: 0, section: 'common' }]);
  for (const p of sysBuilt.params) if (p.offset >= 0x23 && p.offset < 0x90) p.section = 'scale';

  /** Values that differ by part / tone / key: parts keep their own channel and patch in a new performance. */
  function initPerformance() {
    const d = R.defaults(perfBuilt);
    for (let n = 0; n < 8; n++) {
      const at = perfBuilt.parts[n + 1].offset;
      d[at] = n ? 0 : 1; d[at + 1] = n; d[at + 0x0e] = n ? 0 : 1; d[at + 0x16] = n === 7 ? 9 : n; d[at + 0x18] = n === 7 ? 0 : n;
    }
    return d;
  }
  function initPatch() {
    const d = R.defaults(patchBuilt);
    for (let n = 1; n < 4; n++) d[patchBuilt.parts[n + 1].offset + 3] = 0; // tone 1 alone, as UTILITY: Patch initialize
    return d;
  }

  // Memories: internal (01) and data card (02); the presets have no address of their own
  const memPatch = (bank, i) => A(bank ? '02 40 20 00' : '01 40 20 00') + i * A('00 01 00 00');
  const memPerf = (bank, i) => A(bank ? '02 00 10 00' : '01 00 10 00') + i * A('00 01 00 00');
  const memRhythm = (bank) => A(bank ? '02 7f 40 00' : '01 7f 40 00');

  // Slots: patches in every bank; performances and rhythm sets stand in the first ones
  const labelsOf = (list) => list.map(({ label }, i) => [i, label]);
  const PERF_BANKS = BANKS.filter((b) => b.performances !== false);
  const presetsOf = (b, kind) => (kind === 'patch' ? b.patches : b.performances) || null;
  const select = (ch, bank, i) => { const b = BANKS[bank]; return [[0xb0 | ch, 0, b.msb], ...(b.lsb === undefined ? [] : [[0xb0 | ch, 32, b.lsb]]), [0xc0 | ch, i + b.from]]; };

  const sysData = (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system : null);
  const patchChannel = (ctx) => sysData(ctx)?.[0x1e] ?? ctx.channel;
  const controlChannel = (ctx) => { const c = sysData(ctx)?.[0x20]; return c === undefined ? ctx.channel : c; };
  const panelMode = (ctx, mode) => { const s = sysData(ctx); if (s) s[0] = mode; return dt1(MODEL, ctx.deviceId, [0, 0, 0, 0], [mode]); };
  /** The name in a memory; a card slot without a card never answers. */
  const memName = async (api, bank, a) => {
    try { return await readName(api, a); } catch (e) { throw bank ? new Error('No answer from the data card: is one in the DATA CARD slot?') : e; }
  };

  /** Switch the panel mode when it differs, and wait until the unit reports it. */
  async function ensureMode(api, mode) {
    const read = async () => (await readBlock(api.g.client, MODEL, api.ctx.deviceId, [0, 0, 0, 0], 1))[0];
    if (await read() === mode) return;
    api.send(panelMode(api.ctx, mode));
    for (let i = 0; i < 10; i++) { if (await read() === mode) return; await sleep(api.g?.demo ? 0 : 300); }
    throw new Error(`The ${UNIT} did not switch to ${mode ? 'patch' : 'performance'} mode.`);
  }
  /** The name of a patch that has no address: it is selected and its name read (card and board patches). */
  const selectedName = async (api, kind, bank, i) => { await selectAndCheck(api, kind, bank, i); return readName(api, PATCH_BASE); };
  const CHECK = 'Check Rx program change, Rx program bank select and the channels on the System page.';
  const plain = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
  /** Select a memory and make sure the temporary area holds it (its name is compared with the memory's). */
  async function selectAndCheck(api, kind, bank, i) {
    const patch = kind === 'patch'; const b = BANKS[bank];
    const area = patch ? PATCH_BASE : PERF_BASE;
    const want = b.mem === undefined ? presetsOf(b, kind)?.[i] : (await memName(api, b.mem, patch ? memPatch(b.mem, i) : memPerf(b.mem, i))).trim();
    const ch = patch ? patchChannel(api.ctx) : controlChannel(api.ctx);
    if (ch > 15) throw new Error('The control channel is OFF (System page), so performances cannot be selected over MIDI.');
    await ensureMode(api, patch ? 1 : 0);
    const go = async (k, n) => { api.send(select(ch, k, n)); await sleep(api.g?.demo ? 0 : 150); return (await readName(api, area)).trim(); };
    const got = await go(bank, i);
    if (got === want) return;
    if (cfg.printed && b.mem === undefined) { // the manual's spelling, or no name known
      if (want !== undefined && plain(got) === plain(want)) return;
      const other = await go(0, 0); // so that a program change the unit ignores shows
      if (await go(bank, i) !== other) return;
    }
    if (b.exp || b.media === 3) throw new Error(`The ${UNIT} did not select ${b.letter}${slotNo(i)}: is the ${b.exp ? 'expansion board' : 'PCM card'} in, and does it have this patch?`);
    throw new Error(`The ${UNIT} did not select ${b.letter}${patch ? slotNo(i) : two(i)}. ${CHECK}`);
  }
  async function selectRhythm(api, bank) {
    if (BANKS[bank].mem === 1) await memReadable(api);
    await ensureMode(api, 0);
    api.send(rhythmSelect(api.ctx, bank));
    const perf = api.ctx?.loaded?.has('performance') ? api.ctx.data.performance : null;
    if (perf) { const at = perfBuilt.parts[8].offset + 0x17; perf.set([BANKS[bank].first >> 4, 0], at); if (extras) perf[at + MEDIA] = BANKS[bank].media; }
    await sleep(api.g?.demo ? 0 : 150);
    rhythmTarget.key = 'temp';
  }
  const memReadable = async (api) => { try { await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(memRhythm(1)), 4); } catch { throw new Error('No answer from the data card: is one in the DATA CARD slot?'); } };
  /** Part 8's patch number chooses the rhythm set (0 INT, 64 CARD, 128 preset A, 192 preset B). */
  const rhythmSelect = (ctx, bank) => {
    const at = PERF_BASE + A('00 00 0f 17'); const b = BANKS[bank];
    const number = dt1(MODEL, ctx.deviceId, intToAddr(at), [b.first >> 4, 0]);
    return extras ? [dt1(MODEL, ctx.deviceId, intToAddr(at + MEDIA), [b.media]), number] : number;
  };

  /** Choose the SR-JV80 board in the unit: its wave names then show for EXP waves. */
  async function chooseBoard(api) {
    const sel = h('select', [[0, 'None / not listed'], ...BOARDS.filter(([, b]) => b.waves).map(([id]) => [id, boardName(id)])].map(([v, l]) => h('option', { value: v, selected: v === boardOf(api.ctx) }, l)));
    const ok = await dialog('Expansion board', h('div.col', h('label.field', `Board in the ${UNIT}`, sel), h('p.small', `Shows the ${cfg.boardPatches ? 'wave and patch' : 'wave'} names of the board${cfg.boardPatches ? '' : ' for waves of group EXP'}. The ${UNIT} cannot report which board it has.`)), [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }]);
    if (!ok) return;
    api.g.host.device.update({ jv880Board: Number(sel.value) });
    api.refresh();
  }

  // ------------------------------------------------------------------ simulator (demo mode, tests)
  function simulate() {
    const mem = new Map();
    const card = false; // no data card: its addresses do not answer
    const at = (built, base, p) => (typeof base === 'function' ? base(p.address) : base + p.address - built.parts[0].address);
    const put = (built, base, d) => { for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(at(built, base, p) + i, d[p.offset + i]); };
    const take = (built, base) => { const d = new Uint8Array(built.size); for (const p of built.parts) for (let i = 0; i < p.size; i++) d[p.offset + i] = mem.get(at(built, base, p) + i) ?? 0; return d; };
    const withName = (d, s) => { for (let i = 0; i < 12; i++) d[i] = s.charCodeAt(i) || 32; return d; };
    const rhythm0 = R.defaults(rhythmBuilt);
    put(sysBuilt, 0, R.defaults(sysBuilt)); mem.set(0x20, 15);
    const same = (a) => a;
    for (let i = 0; i < 64; i++) put(patchBuilt, memPatch(0, i), withName(initPatch(), cfg.demo?.patches[i] ?? `Demo ${slotNo(i)}`));
    for (let i = 0; i < 16; i++) put(perfBuilt, memPerf(0, i), withName(initPerformance(), cfg.demo?.performances[i] ?? `Demo ${two(i)}`));
    put(rhythmBuilt, rhythmAt(0), rhythm0);
    // A patch by bank and place; null for a card or board that is not there
    const patchData = (bank, i) => { const b = BANKS[bank]; return !b || i < 0 ? null : b.mem === 0 ? take(patchBuilt, memPatch(0, i)) : b.patches ? withName(initPatch(), b.patches[i]) : null; };
    const places = (msb, lsb, pc) => { const k = BANKS.findIndex((b) => b.msb === msb && (b.lsb === undefined || b.lsb === lsb) && pc >= b.from && pc < b.from + 64); return [k, k < 0 ? -1 : pc - BANKS[k].from]; };
    const loadPart = (p) => {
      const a = PERF_BASE + A('00 00 08 17') + p * 128;
      const n = (mem.get(a) << 4) | mem.get(a + 1);
      const bank = bankOf(extras ? mem.get(a + MEDIA) : 0, n); const b = BANKS[bank];
      if (p < 7) { const d = b && patchData(bank, n - b.first); if (d) put(patchBuilt, partBase(p), d); return; }
      mem.set(a, (n >> 6) * 4); mem.set(a + 1, 0);
      if (b?.rhythm && b.mem !== 1) put(rhythmBuilt, same, b.mem === 0 ? take(rhythmBuilt, rhythmAt(0)) : rhythm0);
    };
    const loadPerf = (d) => { put(perfBuilt, PERF_BASE, d); for (let p = 0; p < 8; p++) loadPart(p); };
    put(patchBuilt, PATCH_BASE, patchData(0, 0)); loadPerf(take(perfBuilt, memPerf(0, 0)));
    const bank = Array.from({ length: 16 }, () => [80, 0]);
    function program(ch, pc) {
      if (!mem.get(0x15)) return;
      const [k, i] = places(...bank[ch], pc); const b = BANKS[k];
      if (!b) return;
      if (mem.get(0) === 1) { if (ch === mem.get(0x1e)) { const d = patchData(k, i); if (d) put(patchBuilt, PATCH_BASE, d); } return; }
      if (ch === mem.get(0x20)) {
        if (b.mem === 0) loadPerf(take(perfBuilt, memPerf(0, i & 15))); else if (b.performances) loadPerf(withName(initPerformance(), b.performances[i & 15]));
        return;
      }
      for (let p = 0; p < 8; p++) {
        const a = PERF_BASE + A('00 00 08 00') + p * 128; const n = b.first + i;
        if (mem.get(a + 0x15) && mem.get(a + 0x1f) && mem.get(a + 0x16) === ch) { mem.set(a + 0x17, n >> 4); mem.set(a + 0x18, n & 15); if (extras) mem.set(a + 0x23, b.media); loadPart(p); }
      }
    }
    return {
      mem,
      handle(d) {
        const st = d[0] & 0xf0;
        if (st === 0xb0 && (d[1] === 0 || d[1] === 32)) { if (mem.get(0x16) && (d[1] || BANKS.some((b) => b.msb === d[2]))) bank[d[0] & 15][d[1] ? 1 : 0] = d[2]; return []; }
        if (st === 0xc0) { program(d[0] & 15, d[1]); return []; }
        if (d[0] === 0xf0 && d[1] === 0x7e) return []; // the unit has no identity reply
        if (d[0] !== 0xf0 || d[1] !== 0x41 || d[3] !== MODEL[0]) return null;
        if (d[4] === 0x12) {
          const p = parseDt1(d, MODEL);
          if (!p?.ok) return [];
          const a = addrToInt(p.addr);
          if (a >> 21 === 2 && !card) return [];
          p.data.forEach((b, i) => mem.set(a + i, b));
          for (let k = 0; k < 8; k++) { const n = PERF_BASE + A('00 00 08 17') + k * 128; if (a <= n + 1 && a + p.data.length > n) loadPart(k); }
          return [];
        }
        if (d[4] === 0x11) {
          const a = addrToInt(Array.from(d.slice(5, 9)));
          const size = addrToInt(Array.from(d.slice(9, 13)));
          const out = [];
          for (let i = 0; i < size; i++) { // one DT1 per block, as the unit answers
            if (!mem.has(a + i)) continue;
            let n = 1; while (i + n < size && mem.has(a + i + n) && (a + i + n) % 128 && n < 256) n++;
            if (a + i < 128 && a + i + n === 128) while (i + n < size && a + i + n < sysBuilt.size) n++; // the system block is longer than 128
            out.push(...dt1Chunks(MODEL, d[2], intToAddr(a + i), Array.from({ length: n }, (_, k) => mem.get(a + i + k)), 256));
            i += n - 1;
          }
          return out;
        }
        return [];
      },
    };
  }

  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    if (p) return `${UNIT} DT1 ${hex(p.addr)} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
    if (raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11) return `${UNIT} RQ1 ${hex(raw.slice(5, 9))} size ${addrToInt(Array.from(raw.slice(9, 13)))}`;
    return null;
  }

  /** What an address holds: {object, base, key, label}. */
  function place(a) {
    const [aa, bb, cc] = [a >> 21, (a >> 14) & 127, (a >> 7) & 127];
    const top = a - (a % (1 << 14));
    const where = aa === 1 ? 'Internal' : 'Card';
    const letter = aa === 1 ? 'I' : 'C';
    if (aa === 0) {
      if (cc < 0x10) return bb === 0 && a < sysBuilt.size ? { object: 'system', base: 0, key: 'sys', label: 'System' } : null;
      if (bb === 0 && cc < 0x20) return { object: 'performance', base: PERF_BASE, key: 'tf', label: 'Temporary performance' };
      if (bb === 7 && cc >= 0x40) return { object: 'rhythm', base: (x) => x, key: 'tr', label: 'Temporary rhythm set' };
      if (setup2 && bb === 0x20) return { object: 'rhythm', base: (x) => x, key: 'tr', label: 'Temporary rhythm set' };
      if (bb === 8) return { object: 'patch', base: PATCH_BASE, key: 'tp', label: 'Temporary patch (patch mode)' };
      if (bb < 7 && cc >= 0x20 && cc < 0x40) return { object: 'patch', base: partBase(bb), key: `pp${bb}`, label: `Patch of performance part ${bb + 1}` };
      return null;
    }
    if (aa > 2) return null;
    if (bb < 16) return { object: 'performance', base: top + A('10 00'), key: `f${aa}${bb}`, label: `${where} performance ${letter}${two(bb)}` };
    if ((bb === 0x7f && cc >= 0x40) || (setup2 && bb === 0x20)) return { object: 'rhythm', base: rhythmAt(aa - 1), key: `r${aa}`, label: `${where} rhythm set` };
    if (bb >= 0x40) return { object: 'patch', base: top + A('20 00'), key: `u${aa}${bb}`, label: `${where} patch ${letter}${slotNo(bb - 0x40)}` };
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
      if ((w.object === 'patch' || w.object === 'performance') && a === w.base && p.data.length >= 12) item.name = readText(p.data, 0, 12);
    }
    return [...items.values()];
  }

  /** How well whole blocks fit this unit, 0-1: the four share a model ID, but their tones, parts and rhythm keys differ in length. */
  function fits(msgs) {
    let [good, all] = [0, 0];
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      if (!p?.ok || p.data.length < 30 || p.addr[3]) continue;
      const w = place(addrToInt(p.addr)); const cc = p.addr[2];
      const size = w?.object === 'system' ? FW.system.length : w?.object === 'rhythm' ? FW.note.length : w?.object === 'patch' && cc >= 0x28 ? FW.tone.length : w?.object === 'performance' && cc >= 0x18 ? FW.part.length : 0;
      if (w && !size) continue; // the same length in all four
      all++; if (p.data.length === size) good++;
    }
    return all ? good / all : 0.5;
  }

  const TR = jv880Translator({ patch: patchBuilt.params, perf: perfBuilt.params, rhythm: rhythmBuilt.params, waves: WAVES, modelId: cfg.modelId, unit: UNIT, keys: KEYS });
  const send = (built, base) => ({ label: `Send to ${UNIT}`, title: `Replaces what the ${UNIT} is playing now, not a memory`, build: (data, ctx) => R.writeParts(built, data, ctx.deviceId, base) });
  const storeNote = (bank) => { const { mem } = BANKS[bank]; return (mem === 0 ? ' Store writes the editor\'s data into that memory.' : mem === 1 ? ' Needs a data card (M-256E) in the unit; Store writes to it.' : '') + (mem === undefined ? '' : cfg.protect || ''); };

  const def = {
    unitSetup: cfg.unitSetup,
    coverage: cfg.coverage,
    ...(cfg.deviceIds ? { deviceIds: cfg.deviceIds } : {}),
    ...(cfg.fromDocs ? { fromDocs: true } : {}),
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 20,
    // Writing the panel mode (also in a whole system block) stops the unit for up to 1.3 s when it has just sent or received
    // bulk data; a long message sent in that time is lost
    gapAfter: (b) => (b[0] === 0xf0 && b[1] === 0x41 && b[3] === MODEL[0] && b[4] === 0x12 && !(b[5] | b[6] | b[7] | b[8]) ? 2000 : 0),
    speedTest: { target: { object: 'patch', label: 'Temporary patch' } },
    describe,
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
    prefer: (msgs) => fits(msgs),
    isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0],
    isRequest: (raw) => raw?.[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11,
    simulate,
    libraryItems,
    fullDump: ['System', 'Temporary patch (patch mode)', 'Temporary performance', 'Internal patches', 'Internal performances', 'Internal rhythm set'],
    objects: [
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', size: sysBuilt.size, autoLoad: true,
        init: () => R.defaults(sysBuilt), fetch: (api) => R.fetchParts(api, sysBuilt), params: sysBuilt.params, receive: R.receiver(sysBuilt),
        sections: [{ key: 'common', label: 'System' }, ...(cfg.noScale ? [] : [{ key: 'scale', label: 'Scale tune' }])], cols: 3,
        groupInfo: keyboard ? { [PEDALS]: { wide: true } } : { [JV80]: { note: `${JV80_NOTE} It sends no program changes or controllers itself.`, wide: true } },
        note: cfg.systemNote,
        sendAll: { label: `Send to ${UNIT}`, build: (data, ctx) => R.writeParts(sysBuilt, data, ctx.deviceId) },
        toSyx: (data, ctx) => R.writeParts(sysBuilt, data, ctx.deviceId).flat(), fromSyx: R.fromSyx(sysBuilt, baseFor('system')),
      },
      {
        key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: patchBuilt.size, autoLoad: true,
        setName: TR.setName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
        init: initPatch, fetch: (api) => R.fetchParts(api, patchBuilt), params: patchBuilt.params, receive: R.receiver(patchBuilt),
        sections: [{ key: 'common', label: 'Common' }, ...[0, 1, 2, 3].map((n) => ({ key: `t${n}`, label: `Tone ${n + 1}` }))], cols: 3,
        groupInfo: ENVELOPES, name: R.nameOf, nameField: R.nameField(patchBuilt),
        target: {
          label: 'Edit', title: 'The patch of patch mode, or the patch a performance part plays', options: () => PATCH_TARGETS, value: () => patchTarget.key,
          set: (v) => { patchTarget.key = v; patchTarget.base = v === 'patch' ? PATCH_BASE : partBase(Number(v.slice(1))); },
        },
        note: () => (patchTarget.key === 'patch' ? 'Edits the patch being played. Store keeps it in a memory.' : 'Edits the patch this part plays now. Store it as a patch: a performance keeps only the patch number.'),
        actions: [{ label: 'Expansion board', title: `Select the SR-JV80 board in the unit, for its ${cfg.boardPatches ? 'wave and patch' : 'wave'} names`, run: chooseBoard }],
        sendAll: { ...send(patchBuilt), ...(cfg.fromDocs ? { memory: false } : {}) }, toSyx: (data, ctx) => R.writeParts(patchBuilt, data, ctx.deviceId, PATCH_BASE).flat(), fromSyx: R.fromSyx(patchBuilt, baseFor('patch')),
        slots: {
          label: 'Patches', banks: labelsOf(BANKS), count: 64, slotLabel: (bank, i) => `${BANKS[bank].letter}${slotNo(i)}`, name: R.nameOf,
          names: (bank, ctx) => patchNames(BANKS[bank], ctx), namesOnOpen: (bank) => BANKS[bank].mem !== undefined, // the others are read by selecting
          recall: (bank, i, ctx) => [...(sysData(ctx)?.[0] === 1 ? [] : [panelMode(ctx, 1)]), ...select(patchChannel(ctx), bank, i)],
          play: (api, bank, i) => selectAndCheck(api, 'patch', bank, i),
          fetch: async (api, bank, i) => { await selectAndCheck(api, 'patch', bank, i); patchTarget.key = 'patch'; patchTarget.base = PATCH_BASE; return R.fetchParts(api, patchBuilt, PATCH_BASE); },
          namesSwitch: (bank) => BANKS[bank].mem === undefined,
          fetchName: (api, bank, i) => (BANKS[bank].mem === undefined ? selectedName(api, 'patch', bank, i) : memName(api, BANKS[bank].mem, memPatch(BANKS[bank].mem, i))),
          store: (bank, i, ctx, data) => R.writeParts(patchBuilt, data, ctx.deviceId, memPatch(BANKS[bank].mem, i)),
          writable: (bank) => BANKS[bank].mem !== undefined, autoNames: [0],
          note: (bank, ctx) => `Play selects the patch on the patch receive channel (${patchChannel(ctx) + 1}).${storeNote(bank)}`,
        },
      },
      {
        key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: perfBuilt.size, autoLoad: true,
        setName: TR.setName, toCommon: (d) => TR.perfToCommon(d), fromCommon: (c, base) => TR.perfFromCommon(c, base),
        init: initPerformance, fetch: (api) => R.fetchParts(api, perfBuilt), params: perfBuilt.params, receive: R.receiver(perfBuilt),
        sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: 8 }, (_, n) => ({ key: `p${n}`, label: n === 7 ? 'Part 8 (rhythm)' : `Part ${n + 1}` }))], sectionLabel: 'Part', cols: 3,
        multi: {
          page: 'MIDI channels', label: 'Parts', count: 8, section: (i) => `p${i}`, partLabel: (i) => (i === 7 ? 'Part 8 (rhythm)' : `Part ${i + 1}`),
          columns: [
            { label: 'Receive', params: ['Rx switch'], role: 'on' }, { label: 'Channel', params: ['Rx channel'], role: 'channel' }, ...(extras ? [{ label: 'Group', params: ['Patch group'] }] : []), { label: 'Patch', params: ['Patch'], role: 'patch' },
            { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb'] }, { label: 'Chorus', params: ['Chorus'] },
          ],
          note: 'The parts play in performance mode (System page: Panel mode). Store the performance to keep changes.',
          drumPart: (i) => i === 7, drumLabel: 'Rhythm set',
          drumKits: () => RHYTHM_SETS.map((b) => ({ label: b.rhythm, group: 'Rhythm sets', values: { Patch: b.first, ...(extras ? { 'Patch group': b.media } : {}) } })),
          setDrumKit: (i, kit, d, ctx) => {
            for (const [label, v] of Object.entries(kit.values)) writeParam(d, perfBuilt.params.find((p) => p.section === `p${i}` && p.label === label), v);
            return rhythmSelect(ctx, RHYTHM_SETS.find((b) => b.rhythm === kit.label).bank);
          },
        },
        groupInfo: { ...(keyboard ? { Keyboard: {}, 'Transmit zone': { note: 'What the keyboard sends to MIDI OUT.' }, 'Internal zone': { note: 'What the keyboard plays on this part.' } } : { [JV80]: { note: JV80_NOTE, wide: true } }), 'Voice reserve': { note: 'The eight parts share 28 voices.' } },
        name: R.nameOf, nameField: R.nameField(perfBuilt),
        note: 'Edits the performance being played. To edit the patch of a part, select the part under Edit on the Patch page.',
        sendAll: { ...send(perfBuilt), ...(cfg.fromDocs ? { memory: false } : {}) }, toSyx: (data, ctx) => R.writeParts(perfBuilt, data, ctx.deviceId).flat(), fromSyx: R.fromSyx(perfBuilt, baseFor('performance')),
        slots: {
          label: 'Performances', banks: labelsOf(PERF_BANKS), count: 16, slotLabel: (bank, i) => `${BANKS[bank].letter}-${two(i)}`, name: R.nameOf,
          names: (bank) => BANKS[bank].performances || null,
          recall: (bank, i, ctx) => (controlChannel(ctx) > 15 ? null : [...(sysData(ctx)?.[0] === 0 ? [] : [panelMode(ctx, 0)]), ...select(controlChannel(ctx), bank, i)]),
          play: (api, bank, i) => selectAndCheck(api, 'performance', bank, i),
          fetch: async (api, bank, i) => { await selectAndCheck(api, 'performance', bank, i); return R.fetchParts(api, perfBuilt); },
          fetchName: (api, bank, i) => memName(api, BANKS[bank].mem, memPerf(BANKS[bank].mem, i)),
          store: (bank, i, ctx, data) => R.writeParts(perfBuilt, data, ctx.deviceId, memPerf(BANKS[bank].mem, i)),
          writable: (bank) => BANKS[bank].mem !== undefined, autoNames: [0],
          note: (bank, ctx) => (controlChannel(ctx) > 15 ? 'The control channel is OFF (System page): performances cannot be selected over MIDI.' : `Play selects the performance on the control channel (${controlChannel(ctx) + 1}).${storeNote(bank)}`),
        },
      },
      {
        key: 'rhythm', page: 'Rhythm set', beyond: () => 'Keys 28-35 and 97-103 (the rhythm set has keys 36-96)', icon: '▤', label: 'Rhythm set', size: rhythmBuilt.size,
        toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
        init: () => R.defaults(rhythmBuilt), fetch: (api) => R.fetchParts(api, rhythmBuilt), params: rhythmBuilt.params, receive: R.receiver(rhythmBuilt),
        sections: [...KEYS].sort((a, b) => a - b).map((k) => ({ key: `k${k}`, label: `${NOTE(k)} (${k})` })), sectionLabel: 'Key', cols: 3, groupInfo: ENVELOPES,
        target: {
          label: 'Edit', title: 'The rhythm set part 8 plays, or the one in the internal memory', options: () => [['temp', 'Performance part 8'], ['int', 'Internal rhythm set (memory)']], value: () => rhythmTarget.key,
          set: (v) => { rhythmTarget.key = v; },
        },
        note: () => (rhythmTarget.key === 'temp' ? 'Edits the rhythm set part 8 of the performance plays. Store keeps it in the memory.' : 'Edits the internal rhythm set in the memory: every change is stored at once.'),
        sendAll: { ...send(rhythmBuilt), ...(cfg.fromDocs ? { question: () => (rhythmTarget.key === 'int' ? `This replaces the internal rhythm set in the ${UNIT}'s memory.` : null) } : {}) }, toSyx: (data, ctx) => R.writeParts(rhythmBuilt, data, ctx.deviceId, (a) => a).flat(), fromSyx: R.fromSyx(rhythmBuilt, baseFor('rhythm')),
        slots: {
          label: 'Rhythm sets', banks: RHYTHM_SETS.map((b) => [b.bank, b.label]), count: 1, slotLabel: (bank) => BANKS[bank].label, names: () => [''], scannable: () => false,
          recall: (bank, _i, ctx) => [...(sysData(ctx)?.[0] === 0 ? [] : [panelMode(ctx, 0)]), rhythmSelect(ctx, bank)],
          play: (api, bank) => selectRhythm(api, bank),
          fetch: async (api, bank) => { await selectRhythm(api, bank); return R.fetchParts(api, rhythmBuilt, (a) => a); },
          store: (bank, _i, ctx, data) => R.writeParts(rhythmBuilt, data, ctx.deviceId, rhythmAt(BANKS[bank].mem)), writable: (bank) => BANKS[bank].mem !== undefined,
          note: (bank) => `Play puts the set on part 8 of the performance being played. Rhythm sets have no name.${storeNote(bank)}`,
        },
      },
    ],
    requests: [
      { label: 'System', bytes: (ctx) => rq1(MODEL, ctx.deviceId, [0, 0, 0, 0], sysBuilt.size) },
      { label: 'Temporary patch (patch mode)', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(PATCH_BASE), A('00 00 0c 00')) },
      { label: 'Temporary performance', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(PERF_BASE), A('00 00 10 00')) },
      { label: 'Temporary rhythm set', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(RHY_BASE), A('00 00 3d 00')) },
      ...(setup2 ? [{ label: 'Temporary rhythm set, keys 28-35 and 97-103', bytes: (ctx) => rq1(MODEL, ctx.deviceId, [0, 0x20, 0x38, 0], A('00 00 0f 00')) }] : []),
      { label: 'Internal patches', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(memPatch(0, 0)), A('00 3f 0c 00')) },
      { label: 'Internal performances', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(memPerf(0, 0)), A('00 0f 10 00')) },
      { label: 'Internal rhythm set', bytes: (ctx) => [rq1(MODEL, ctx.deviceId, intToAddr(memRhythm(0)), A('00 00 3d 00')), ...(setup2 ? [rq1(MODEL, ctx.deviceId, [1, 0x20, 0x38, 0], A('00 00 0f 00'))] : [])].flat() },
    ],
    templates: [
      { label: 'Panel mode: patch', bytes: (ctx) => panelMode(ctx, 1) },
      { label: 'Panel mode: performance', bytes: (ctx) => panelMode(ctx, 0) },
    ],
  };

  return { def, _test: { R, patchBuilt, perfBuilt, sysBuilt, rhythmBuilt, initPatch, initPerformance, memPatch, memPerf, memRhythm, partBase, PATCH_BASE, PERF_BASE, RHY_BASE, MODEL, patchTarget, rhythmTarget, select, readParam, place, BANKS } };
}
