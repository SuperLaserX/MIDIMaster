// Roland INTEGRA-7: studio set (16 parts, effects, Motional Surround), SuperNATURAL acoustic tone, SuperNATURAL synth tone,
// SuperNATURAL drum kit, PCM synth tone, PCM drum kit, system.
// Every byte comes from the unit's own OS 1.21 (roland-integra7-fw.js); the OS was run in an emulator against this editor's messages.
// docs/devices/roland-integra7.md
//
// What the OS showed and this file relies on:
//   - a part has a memory area for each kind of tone, and only the area of the kind it plays answers and takes messages. GM2 tones and
//     GM2 drum kits play without such an area: they cannot be edited;
//   - a part's three bytes bank MSB, bank LSB, program load the tone when they arrive, also with the same values and inside a whole
//     block: what was edited in the tone is lost. A changed setting of a part therefore goes out by itself, without them;
//   - the same three bytes of the setup block load a studio set, and a changed sound mode loads it again: held back from whole
//     sends and files, sent when chosen on the page only;
//   - the stored sounds answer requests. A DT1 there changes the OS's copy in RAM; 0F 00 10 10 with 1 then writes what changed to the
//     flash. Power off in that time can lose every stored sound: only STORE sends them, after its question; held back in files;
//   - a new effect type or a new instrument does not bring its first values: the editor sends them.

import { readText, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { snBlocks, withNow, lookOf, NAME_HELP, withVoiceReserve } from './roland-sn-blocks.js';
import { SRX_WAVES } from './roland-srx-waves.js';
import { GM2_PATCHES, GM2_RHYTHM } from './roland-xv-fw.js';
import * as FW from './roland-integra7-fw.js';
import { integraTranslator } from './roland-integra7-translate.js';
import { userStore } from './roland-user-store.js';

const N = 'INTEGRA-7';
export const MODEL = [0x00, 0x00, 0x64];
const CMD = 3 + MODEL.length, HEAD = CMD + 5, OVER = HEAD + 2; // where the command and the data of a message start; its bytes besides the data
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const hex4 = (a) => intToAddr(a).map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const num3 = (n) => String(n).padStart(3, '0');
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const noteName = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;

// ------------------------------------------------------------------ addresses
const [SETUP, SYSTEM, STUDIO, TONES] = [A('01 00 00 00'), A('02 00 00 00'), A('18 00 00 00'), A('19 00 00 00')];
const [BLOCK, AREA, PART_STEP] = [A('00 00 01 00'), A('00 01 00 00'), A('00 20 00 00')];
const KINDS = ['acoustic', 'synth', 'drums', 'pcm', 'pcmkit'];
const WORD = { acoustic: 'SN acoustic tone', synth: 'SN synth tone', drums: 'SN drum kit', pcm: 'PCM synth tone', pcmkit: 'PCM drum kit', studio: 'Studio set' };
const REL = { pcm: 0, synth: AREA, acoustic: 2 * AREA, drums: 3 * AREA, pcmkit: 16 * AREA }; // in a part's area
const LENGTH = { pcm: AREA, synth: AREA, acoustic: AREA, drums: AREA, pcmkit: 3 * AREA, studio: AREA };
const toneAt = (kind, n) => TONES + n * PART_STEP + REL[kind];
const partAt = (n) => STUDIO + A('00 00 20 00') + n * BLOCK;
const TONE_BYTES = 6; // a part's bank MSB, bank LSB and program
const STORED = {
  studio: { at: A('2F 00 00 00'), step: AREA, count: 64 }, pcm: { at: A('30 00 00 00'), step: AREA, count: 256 }, pcmkit: { at: A('40 00 00 00'), step: 16 * AREA, count: 32 },
  synth: { at: A('50 00 00 00'), step: AREA, count: 512 }, acoustic: { at: A('60 00 00 00'), step: AREA, count: 256 }, drums: { at: A('6E 00 00 00'), step: AREA, count: 64 },
};
const userAt = (kind, i) => STORED[kind].at + i * STORED[kind].step;
const storedKind = (a) => Object.keys(STORED).find((k) => a >= STORED[k].at && a < userAt(k, STORED[k].count)) ?? null;
const [LIST_SETS, LIST_TONES, SLOTS_AT] = [A('0F 00 03 02'), A('0F 00 04 02'), A('0F 00 00 10')]; // names of a bank, the loaded expansions (requests only)
const NAME_LENGTH = { studio: 16, acoustic: 16, drums: 16, synth: 12, pcm: 12, pcmkit: 12 };

// ------------------------------------------------------------------ banks
const EX = FW.EXPANSIONS;
const exNumber = (short) => EX.findIndex((x) => x[0] === short) + 1;
const split = (msb, lsb, count, extra) => range(Math.ceil(count / 128), (k) => {
  const n = Math.min(128, count - 128 * k), from = 128 * k;
  return { msb, lsb: lsb + k, count: n, from, ...extra, label: count > 128 ? `${extra.label} ${from + 1}-${from + n}` : extra.label, ...(extra.user !== undefined ? { user: from } : {}) };
});
const SRX_LSB = [0, 1, 2, 3, 4, 7, 11, 15, 19, 23, 24, 26], SRX_KIT_LSB = [0, null, 2, null, 4, 7, 11, 15, 19];
const srx = (msb, col, lsbs) => lsbs.flatMap((lsb, i) => (lsb === null || !EX[i][col] ? [] : split(msb, lsb, EX[i][col], { label: EX[i][0], ex: i + 1 })));
const gm = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((v) => {
  const pcs = range(128, (i) => i).filter((pc) => GM2_PATCHES[pc][v]);
  return { msb: 121, lsb: v, label: v ? `GM2 variation ${v}` : 'GM2', pcs, count: pcs.length, known: pcs.map((pc) => GM2_PATCHES[pc][v]), fixed: true };
});
const gmKits = Object.keys(GM2_RHYTHM).map(Number);
const BANKS = {
  studio: split(85, 0, 64, { label: 'User', user: 0 }),
  acoustic: [...split(89, 0, 256, { label: 'User', user: 0 }), ...split(89, 64, 256, { label: 'Preset' }), ...range(5, (i) => ({ msb: 89, lsb: 96 + i, count: EX[12 + i][6], from: 0, label: EX[12 + i][0], ex: 13 + i }))],
  synth: [...split(95, 0, 512, { label: 'User', user: 0 }), ...split(95, 64, 1109, { label: 'Preset' })],
  drums: [...split(88, 0, 64, { label: 'User', user: 0 }), ...split(88, 64, 26, { label: 'Preset' }), { msb: 88, lsb: 101, count: EX[17][7], from: 0, label: 'ExSN6', ex: 18 }],
  pcm: [...split(87, 0, 256, { label: 'User', user: 0 }), ...split(87, 64, 896, { label: 'Preset' }), ...srx(93, 4, SRX_LSB), ...gm, ...split(97, 0, 512, { label: 'ExPCM', ex: exNumber('ExPCM-A'), fixed: true })],
  pcmkit: [
    ...split(86, 0, 32, { label: 'User', user: 0 }), ...split(86, 64, 14, { label: 'Preset' }), ...srx(92, 5, SRX_KIT_LSB),
    { msb: 120, lsb: 0, label: 'GM2', pcs: gmKits, count: gmKits.length, known: gmKits.map((k) => GM2_RHYTHM[k]), fixed: true }, { msb: 96, lsb: 0, count: 19, from: 0, label: 'ExPCM', ex: exNumber('ExPCM-A'), fixed: true },
  ],
};
/** The tone kind, bank and place in it of three bytes: {kind, bank, b, i} or null. */
function soundOf(msb, lsb, pc) {
  for (const kind of KINDS) { const bank = BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb); if (bank >= 0) { const b = BANKS[kind][bank]; return { kind, bank, b, i: b.pcs ? b.pcs.indexOf(pc) : pc < b.count ? pc : -1 }; } }
  return null;
}
/** The kind of tone a part with these bytes lets edit, or null (GM2, ExPCM, nothing there). */
const editable = (bytes) => { const s = bytes && soundOf(...bytes); return s && !s.b.fixed ? s.kind : null; };
const pcOf = (b, i) => (b.pcs ? b.pcs[i] : i);
const slotNumber = (b, i) => (b.pcs ? num3(b.pcs[i] + 1) : num3((b.from ?? 0) + i + 1));
/** The numbers of the loaded expansions, as last read from the unit; null: not read yet. */
const loadedOf = (ctx) => ctx?.settings?.integra7Slots ?? null;
const offered = (b, ctx) => !b.ex || !!loadedOf(ctx)?.includes(b.ex);
const nameIn = (kind, bank, i, ctx) => BANKS[kind][bank].known?.[i] ?? ctx?.names?.[kind]?.get(`${bank}:${i}`) ?? '';
const SHORT = { acoustic: 'SN acoustic', synth: 'SN synth', drums: 'SN drum kit', pcm: 'PCM tone', pcmkit: 'PCM drum kit' };
const tonePicker = {
  banks: (ctx) => KINDS.flatMap((k) => BANKS[k].filter((b) => offered(b, ctx)).map((b) => [b.msb * 128 + b.lsb, `${SHORT[k]} ${b.label}`])),
  programs: (msb, lsb, now, ctx) => {
    const s = soundOf(msb, lsb, now);
    return withNow(s ? range(s.b.count, (i) => [pcOf(s.b, i), `${slotNumber(s.b, i)} ${nameIn(s.kind, s.bank, i, ctx)}`.trim()]) : [], now, (v) => num3(v + 1));
  },
};
const studioPicker = {
  banks: () => [[85 * 128, 'User']],
  programs: (_m, _l, now, ctx) => withNow(range(64, (i) => [i, `${num3(i + 1)} ${nameIn('studio', 0, i, ctx)}`.trim()]), now, (v) => num3(v + 1)),
};

// ------------------------------------------------------------------ cards: the OS's names sorted on the page
const strip = (re) => (name) => name.replace(re, '').replace(/  +/g, ' ');
const first = (rules) => (name, o) => { for (const [re, card, label] of rules) if (re.test(name)) return [typeof card === 'function' ? card(name, o) : card, label ? label(name) : name.replace(/  +/g, ' ')]; return undefined; };
const FURTHER = 'Further settings';
const EQ = strip(/^EQ\d? /);
const MATRIX = [/^Matrix Control (\d)/, (n) => `Matrix control ${n[15]}`, strip(/^Matrix Control \d /)];
const COMP = first([[/^Comp\d/, (n) => `Compressor ${n[4]}`, strip(/^Comp\d /)], [/./, (n) => `EQ ${n[2]}`, EQ]]);
const MFX = first([[/./, 'MFX', (n) => (n === 'MFX Type' ? n : n.replace(/^MFX /, ''))]]);
const VOICE = [/^Portamento|^Mono|^Legato|^Unison/, 'Voice'];
const PHRASE = [/^Phrase/, 'Phrase', strip(/^Phrase /)];
const TVX = [
  [/^Pitch Env/, 'Pitch', strip(/^Pitch /)], [/^Wave Pitch Keyfollow|Pitch Bend Range|(Coarse|Fine) Tune$|Random Pitch/, 'Pitch', strip(/^(Partial|Wave) /)], [/^TVF/, 'Filter', strip(/^TVF /)], [/^TVA|^Bias|^Partial Level$/, 'Amplifier', strip(/^(TVA|Partial) /)],
  [/ Pan /, 'Pan', strip(/^Partial /)], [/^Partial Pan$/, 'Pan', strip(/^Partial /)], [/Send Level$|Output Assign/, 'Output', strip(/^Partial /)], [/^Partial Receive/, 'Output', strip(/^Partial /)],
];
const SURROUND = (n) => ({ X: 'L-R', Y: 'F-B', R: 'Ambience Send Level' })[/^(X|Y)-Pos|^RevSend/.exec(n)?.[0][0]] ?? n;
const CARDS = {
  setup: first([[/Sound Mode$/, 'Mode', () => 'Sound Mode'], [/Studio Set/, 'Mode', strip(/^Side 1 /)], [/^(Chorus|Reverb) Switch/, 'Effects'], [/./, FURTHER]]),
  system: first([[/^Master|^Scale Tune Switch/, 'Master'], [/^Tempo Override$/, 'Tempo', () => 'Tempo Assign Source'], [/Tempo|Clock/, 'Tempo'], [/^System Control \d|^Control Source/, 'Control'], [/Speaker|Subwoofer|Output Mode|USB Audio/, 'Audio'], [/./, 'MIDI']]),
  studio: first([
    [/^MFX|^Expansion|^Audio Input Source/, FURTHER], [/^Tone Control \d Source$/, 'Tone control', strip(/^Tone /)], [/^Audio Input/, 'Ext part', strip(/^Audio Input /)], [/^Voice Reserve/, 'Voice reserve', (n) => `Part ${n.slice(14)}`],
    [/^Drum Comp\/EQ/, 'Drum comp + EQ', strip(/^Drum Comp\/EQ (?!\d)/)], [/./, 'Studio set', strip(/^Studio Set /)],
  ]),
  chorus: first([[/./, 'Chorus', (n) => (n === 'Chorus Type' ? n : n.replace(/^Chorus /, ''))]]),
  reverb: first([[/./, 'Reverb', (n) => (n === 'Reverb Type' ? n : n.replace(/^Reverb /, ''))]]),
  // the names of the MOTIONAL SURROUND pages (Parameter Guide p. 11): the OS calls the ambience Reverb and the depth Cross Talk Cancel
  surround: first([[/^Ext Input/, 'Ext part', (n) => SURROUND(n.replace(/^Ext Input /, ''))], [/^Cross Talk/, 'Motional Surround', () => 'Depth'], [/^Reverb Room Size/, 'Motional Surround', () => 'Room Size'], [/./, 'Motional Surround', (n) => n.replace(/^Motional Surround /, '').replace(/^Reverb/, 'Ambience')]]),
  mastereq: first([[/./, 'Master EQ', EQ]]),
  lock: first([[/./, 'Part']]),
  part: first([
    [/^Receive (Channel)$/, 'Part'], [/^Receive Src/, FURTHER], [/^Receive /, 'Receive', strip(/^Receive /)], [/Scale Tune/, 'Scale tune', strip(/^Part Scale Tune (for )?/)],
    [/Offset$|Vibrato/, 'Offsets', strip(/^Part /)], [/^Velocity (Range|Fade)/, 'Velocity range', strip(/^Velocity /)], [/^Keyboard/, 'Keyboard range', strip(/^Keyboard /)],
    [/^Motional Surround/, 'Motional Surround', (n) => SURROUND(n.replace(/^Motional Surround /, ''))], [/Send Level$|Output Assign/, 'Output', strip(/^Part /)], [/./, 'Part', strip(/^Part (?=.)/)],
  ]),
  parteq: first([[/./, 'Part EQ', EQ]]),
  pcommon: first([MATRIX, VOICE, [/Offset$/, 'Offsets'], [/./, 'Tone', strip(/^PCM Tone /)]]),
  pmt: first([[/^PMT\d/, (n) => `Partial ${n[3]}`, strip(/^PMT\d (Partial )?/)], [/./, 'Structure']]),
  pcommon2: first([PHRASE, [/^Tone Category/, 'Tone', () => 'Category'], [/./, FURTHER]]),
  ptone: first([
    [/^LFO Step/, 'LFO step'], [/^LFO(\d)/, (n) => `LFO ${n[3]}`, strip(/^LFO\d /)], [/^Partial Control/, 'Matrix control', strip(/^Partial /)], [/^Partial (Env Mode|Delay|Redamper)/, 'Partial', strip(/^Partial /)],
    ...TVX, [/^Wave/, 'Wave', strip(/^Wave (?=Gain|FXM|Tempo)/)],
  ]),
  kcommon: first([[/./, 'Kit', strip(/^Rhythm /)]]),
  kcomp: COMP, dcomp: COMP,
  kkey: first([[/^WMT\d/, (n) => `Wave ${n[3]}`, strip(/^WMT\d (Wave (?=Gain|FXM|Tempo|Coarse|Fine|Pan|Random|Alternate|Level|Switch))?/)], [/^Assign|^Mute|Env Mode$|^WMT Vel|^One Shot/, 'Key', strip(/^Partial /)], [/^Relative Level/, 'Amplifier'], ...TVX]),
  kcommon2: first([PHRASE, [/./, FURTHER]]),
  scommon: first([[/^Partial\d|^RING/, 'Partials'], VOICE, PHRASE, [/^TFX/, FURTHER], [/^Tone Category/, 'Tone', () => 'Category'], [/./, 'Tone', strip(/^Tone (?=Level)/)]]),
  modify: first([[/./, 'Modify']]),
  partial: first([
    [/^Modulation LFO/, 'Modulation LFO', strip(/^Modulation LFO /)], [/^LFO/, 'LFO', strip(/^LFO /)], [/^OSC|^Wave|^Super Saw/, 'Oscillator', strip(/^OSC /)],
    [/^FILTER|^HPF|^Cutoff/, 'Filter', strip(/^FILTER /)], [/^AMP|^Level After/, 'Amplifier', strip(/^AMP /)],
  ]),
  acommon: first([[/^Inst|^Modify/, 'Instrument'], PHRASE, [/^TFX/, FURTHER], [/Offset$|^Vibrato/, 'Offsets'], [/./, 'Tone', strip(/^Tone /)]]),
  dcommon: first([PHRASE, [/^TFX/, FURTHER], [/./, 'Kit', strip(/^Kit /)]]),
  dnote: first([[/./, 'Note']]),
  pmfx: MFX, kmfx: MFX, smfx: MFX, amfx: MFX, dmfx: MFX,
};
const { build, defaults: firstValues, soundPicker, writeParts, lay, nameFieldOf, cardOrder } = snBlocks({ sysex: MODEL, fw: withVoiceReserve(FW, { studio: [24, 16] }), cards: CARDS, screenNames: true });

// ------------------------------------------------------------------ objects
// the part whose tone each tone page edits. chosen: picked on the page; until then the first part that plays such a tone is taken
const target = Object.fromEntries(KINDS.map((k) => [k, { part: 0, chosen: false }]));
const playing = range(16, () => null); // the three tone bytes of each part, as last read or sent
const S = (s) => STUDIO + A(s);
const studioBuilt = build([
  { fw: 'studio', key: 'c', address: STUDIO, section: 'common' },
  { fw: 'chorus', key: 'ch', address: S('00 00 04 00'), section: 'fx', fx: 'chorus' }, { fw: 'reverb', key: 'rv', address: S('00 00 06 00'), section: 'fx', fx: 'reverb' },
  { fw: 'surround', key: 'su', address: S('00 00 08 00'), section: 'surround' }, { fw: 'mastereq', key: 'eq', address: S('00 00 09 00'), section: 'fx' },
  ...range(16, (n) => ({ fw: 'lock', key: `l${n}`, address: S('00 00 10 00') + n * BLOCK, section: `p${n}` })),
  ...range(16, (n) => ({ fw: 'part', key: `p${n}`, address: partAt(n), section: `p${n}` })),
  ...range(16, (n) => ({ fw: 'parteq', key: `q${n}`, address: S('00 00 50 00') + n * BLOCK, section: `p${n}` })),
]);
const buildTone = (kind, blocks) => { const at = toneAt(kind, 0); return build(blocks.map((b) => ({ ...b, address: at + A(b.at) })), (a) => a - at + toneAt(kind, target[kind].part)); };
const PCM_KEYS = range(88, (i) => 21 + i), SN_KEYS = range(62, (i) => 27 + i);
const BUILT = {
  studio: studioBuilt,
  acoustic: buildTone('acoustic', [{ fw: 'acommon', key: 'c', at: '00 00 00 00', section: 'common' }, { fw: 'amfx', key: 'x', at: '00 00 02 00', section: 'mfx', fx: 'mfx' }]),
  synth: buildTone('synth', [
    { fw: 'scommon', key: 'c', at: '00 00 00 00', section: 'common' }, { fw: 'smfx', key: 'x', at: '00 00 02 00', section: 'mfx', fx: 'mfx' },
    ...range(3, (n) => ({ fw: 'partial', key: `t${n}`, at: `00 00 2${n} 00`, section: `t${n}` })), { fw: 'modify', key: 'm', at: '00 00 50 00', section: 'common', named: FW.MODIFY },
  ]),
  drums: buildTone('drums', [
    { fw: 'dcommon', key: 'c', at: '00 00 00 00', section: 'common' }, { fw: 'dmfx', key: 'x', at: '00 00 02 00', section: 'mfx', fx: 'mfx' }, { fw: 'dcomp', key: 'q', at: '00 00 08 00', section: 'comp' },
    ...SN_KEYS.map((k, i) => ({ fw: 'dnote', key: `n${k}`, at: `00 00 ${(16 + i).toString(16)} 00`, section: 'notes', group: `Note ${k} ${noteName(k)}` })),
  ]),
  pcm: buildTone('pcm', [
    { fw: 'pcommon', key: 'c', at: '00 00 00 00', section: 'common' }, { fw: 'pmfx', key: 'x', at: '00 00 02 00', section: 'mfx', fx: 'mfx' }, { fw: 'pmt', key: 'm', at: '00 00 10 00', section: 'pmt' },
    ...range(4, (n) => ({ fw: 'ptone', key: `t${n}`, at: `00 00 ${20 + 2 * n} 00`, section: `t${n}` })), { fw: 'pcommon2', key: 'd', at: '00 00 30 00', section: 'common' },
  ]),
  pcmkit: buildTone('pcmkit', [
    { fw: 'kcommon', key: 'c', at: '00 00 00 00', section: 'common' }, { fw: 'kmfx', key: 'x', at: '00 00 02 00', section: 'mfx', fx: 'mfx' }, { fw: 'kcomp', key: 'q', at: '00 00 08 00', section: 'comp' },
    ...PCM_KEYS.map((k, i) => ({ fw: 'kkey', key: `k${k}`, at: `00 ${((16 + 2 * i) >> 7).toString(16)} ${((16 + 2 * i) & 127).toString(16)} 00`, section: `k${k}` })), { fw: 'kcommon2', key: 'd', at: '00 02 00 00', section: 'common' },
  ]),
  system: build([{ fw: 'setup', key: 's', address: SETUP, section: 'setup' }, { fw: 'system', key: 'y', address: SYSTEM, section: 'system' }]),
};
const PART = studioBuilt.parts.filter((p) => p.fw === 'part');
const named = (built, section, plain) => built.params.find((p) => p.section === section && p.plain === plain);
const put = (d, p, v) => writeParam(d, { nibbles: p.nibbles, offset: p.offset, bias: p.bias }, v);

// the tones of the parts, the studio set of the setup block
/** After a new sound was chosen: what a page read of the old one is read again when the page is shown. */
const forget = (ctx, keys) => { for (const k of keys) ctx?.loaded?.delete?.(k); };
PART.forEach((part, n) => {
  soundPicker(studioBuilt, part, TONE_BYTES, ['Tone Bank', 'Tone Number'], tonePicker);
  const at = part.offset + TONE_BYTES;
  const [bank, pc] = [studioBuilt.params.find((p) => p.offset === at && p.bank), studioBuilt.params.find((p) => p.offset === at + 2)];
  const set = bank.set;
  bank.set = (d, v) => { set(d, v); const s = soundOf(d[at], d[at + 1], d[at + 2]); if (s && s.i < 0) d[at + 2] = pcOf(s.b, 0); }; // a bank without this number: its first tone
  for (const p of [bank, pc]) p.after = (d, _v, ctx) => { playing[n] = Array.from(d.slice(at, at + 3)); forget(ctx, KINDS.filter((k) => target[k].part === n)); return null; };
  bank.help = 'A new tone starts from its stored settings: what was edited in the part\'s tone and not stored on the unit is lost.';
});
/** GM1, GM2 and GS put the master tune, key shift and level back, also when the unit has the mode already. */
const MASTERS = ['Master Tune', 'Master Key Shift', 'Master Level'].map((l) => named(BUILT.system, 'system', l)), SYSTEM_START = firstValues(BUILT.system), GM_MODE = 2;
const resetMasters = (d) => { if (d[0] >= GM_MODE) for (const p of MASTERS) d.set(SYSTEM_START.subarray(p.offset, p.offset + (p.nibbles || 1)), p.offset); };
const setPick = soundPicker(BUILT.system, BUILT.system.parts[0], 4, ['Studio Set Bank', 'Studio Set'], studioPicker);
{
  const s = BUILT.system, pc = s.params.find((p) => p.offset === setPick.at + 2), mode = named(s, 'setup', 'Side 1 Sound Mode');
  s.params.splice(s.params.findIndex((p) => p.offset === setPick.at && p.bank), 1); s.fixed.push([setPick.at, 1, 85], [setPick.at + 1, 1, 0]); // one bank
  for (const p of [pc, mode]) p.after = (d, _v, ctx) => { if (p === mode) resetMasters(d); playing.fill(null); forget(ctx, ['studio', ...KINDS]); return null; };
  mode.relayout = true;
  pc.help = 'Loads the studio set with its tones. Edits that are not stored on the unit are lost.';
  mode.help = 'Loads the studio set again, or the GM / GS set-up. Edits that are not stored on the unit are lost.';
}

// what the fw rows cannot say by themselves
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const from1 = (v) => (v === 16 ? 'OFF' : String(v + 1));
const lfoRate = (v) => (v < 128 ? String(v) : FW.TEXTS[70][v - 128]);
const cats = (v) => FW.CATEGORIES[v] ?? String(v);
const DOC = [ // [block, name, text of a value, as a list]
  [/^part$/, /^Part Pitch Bend Range$/, (v) => (v === 25 ? 'TONE' : String(v))], [/^part$/, /^Part Portamento Time$/, (v) => (v === 128 ? 'TONE' : String(v))],
  [/^(system|studio|surround)$/, /Control Channel$/, from1, true], // the OS's text counts from 0
  [/./, /Keyboard Range (Lower|Upper)$/, noteName], [/^ptone$/, /^Bias Position$/, noteName], [/^kkey$/, /^Partial Coarse Tune$/, noteName],
  [/^partial$/, /^FILTER Mode$/, (v) => ['BYPASS', 'LPF1', 'HPF', 'BPF', 'PKG', 'LPF2', 'LPF3', 'LPF4'][v], true], // the OS's parameter text says LPF_J, LPF_M, LPF_P
  [/^ptone$/, /^LFO\d Rate$|^Partial Delay Time$/, lfoRate],
  // the texts of the unit's screen where the parameter text is the bare number
  [/^ptone$/, /Keyfollow$|^Bias Level$/, (v) => plus(v * 10)], [/^(ptone|kkey)$/, /Curve( Type)?$/, (v) => (v ? String(v) : 'FIXED'), true],
  [/^part$/, /^Velocity Curve Type$/, (v) => (v ? String(v) : 'OFF'), true], [/^pmt$/, /^Structure Type/, (v) => String(v + 1), true],
  [/^(ptone|kkey)$/, /FXM Color$/, (v) => String(v + 1), true], [/^pcommon$/, /^Stretch Tune Depth$/, (v) => (v ? String(v) : 'OFF'), true],
  [/^dnote$/, /^Attack$/, (v) => `${v} %`], [/^kkey$/, /^Mute Group$/, (v) => (v ? String(v) : 'OFF')], [/^(ptone|kkey)$/, /^Partial Alternate Pan Depth$/, (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `${v - 64}R`)],
];
const AS_LIST = [[/^part$/, /^Receive Channel$/], [/^studio$/, /^(Solo Part|Drum Comp\/EQ Part)$/], [/^studio$/, /^(MFX Structure|Expansion Slot)/], [/./, /Source$|Output Assign$|^MFX Control \d Source/]];
const HIDDEN = [[/^setup$/, /Live |Side [234]/], [/^system$/, /^Live Set/], [/./, /^Keyword Flag|^Meta \d$/]]; // kept as they are: the OS holds them, the INTEGRA-7 has nothing that uses them
const NOT_CHECKED = 'Named by the unit\'s OS. What it does was not checked.';
for (const built of Object.values(BUILT)) {
  for (const p of [...built.params]) {
    if ((p.min === p.max && p.kind !== 'char' && p.fxSlot === undefined) || HIDDEN.some(([b, n]) => b.test(p.block) && n.test(p.plain))) {
      built.params.splice(built.params.indexOf(p), 1); built.fixed.push([p.offset, p.nibbles || 1, p.default + (p.bias || 0)]);
    }
  }
  for (const p of built.params) {
    if (p.group === FURTHER) p.help = NOT_CHECKED;
    if (p.block === 'system' && /^(Tempo Override|Control Source)/.test(p.plain)) Object.assign(p, { options: [[0, 'SYSTEM'], [1, 'STUDIO SET']], format: undefined, help: undefined });
    const cc = /^(Motional Surround|Ext Input) (X|Y|RevSend)/.exec(p.plain);
    if (cc) p.help = `Also CC ${{ X: 12, Y: 13, RevSend: 14 }[cc[2]] + (cc[1] === 'Ext Input' ? 16 : 0)} on the ${cc[1] === 'Ext Input' ? 'Ext part\'s control' : 'part\'s'} channel.`;
    if (/(^|Tone )Category$/.test(p.plain)) Object.assign(p, { options: FW.CATEGORIES.map((s, i) => [i, s]), format: undefined, dynamic: (d) => ({ options: withNow(FW.CATEGORIES.map((s, i) => [i, s]), p.read(d), cats) }) });
    if (p.plain === 'Phrase Number') { const list = (FW.PHRASES[{ acommon: 'acoustic', dcommon: 'snkit', kcommon2: 'pcmkit' }[p.block]] ?? FW.PHRASES.tone).map((s, i) => [i, i ? `${num3(i)} ${s}` : s]); Object.assign(p, { options: list, format: undefined, dynamic: (d) => ({ options: withNow(list, p.read(d)) }) }); }
    if (AS_LIST.some(([b, n]) => b.test(p.block) && n.test(p.plain)) && !p.options) Object.assign(p, { options: range(Math.min(p.max, 63) - p.min + 1, (i) => [p.min + i, p.format ? p.format(p.min + i) : String(p.min + i)]), format: undefined });
    if (/^Expansion Slot/.test(p.plain)) { const list = [[0, 'OFF'], ...EX.map((x, i) => [i + 1, `${x[0]} ${x[1]}`])]; Object.assign(p, { options: list, dynamic: (d) => ({ options: withNow(list, p.read(d)) }), help: 'Kept with the studio set. Changing it loads no expansion: load expansions on the unit.' }); }
    const doc = DOC.find(([b, n]) => b.test(p.block) && n.test(p.plain));
    if (doc) { if (doc[3]) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, doc[2](p.min + i)]), format: undefined }); else Object.assign(p, { format: doc[2], options: undefined }); }
  }
}

// ------------------------------------------------------------------ waves
const waveNames = new Map();
/** The waves of a group as a list: type 0 the unit's own, type 1 an SRX expansion. */
function waveOptions(type, id) {
  const key = type * 100 + id;
  if (!waveNames.has(key)) { const names = type === 0 && id === 1 ? FW.WAVES.pcm : type === 1 ? SRX_WAVES[id] : null; waveNames.set(key, names ? [[0, 'OFF'], ...names.map((s, i) => [i + 1, `${num3(i + 1)} ${s}`])] : null); }
  return waveNames.get(key);
}
const GROUPS = [[1, 'Internal'], ...EX.slice(0, 12).map((x, i) => [16384 + i + 1, `${x[0]} ${x[1]}`])]; // type x 16384 + ID
const nib4 = (d, o) => (d[o] << 12) | (d[o + 1] << 8) | (d[o + 2] << 4) | d[o + 3];
for (const built of [BUILT.pcm, BUILT.pcmkit]) for (const type of built.params.filter((p) => /Wave Group Type$/.test(p.plain))) {
  const pre = type.plain.replace(/Wave Group Type$/, ''), at = type.offset;
  const of = (l) => named(built, type.section, `${pre}Wave ${l}`);
  const id = of('Group ID'), waves = [of('Number L (Mono)'), of('Number R')];
  built.params.splice(built.params.indexOf(id), 1);
  Object.assign(type, {
    label: 'Wave Group', min: 0, max: 0xffff, default: 1, relayout: true, picker: true, help: 'The waves of an SRX expansion sound while the expansion is loaded.',
    get: (d) => (d[at] * 16384 + nib4(d, at + 1)) & 0xffff, set: (d, v) => { d[at] = v >> 14; d.set([(v >> 12) & 3, (v >> 8) & 15, (v >> 4) & 15, v & 15], at + 1); },
    options: undefined, format: undefined, dynamic: (d) => ({ options: withNow(GROUPS, type.get(d), (v) => `Group ${v >> 14} / ${v & 16383}`) }),
    send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(type.address)), Array.from(d.slice(at, at + 5))),
  });
  waves.forEach((p, i) => Object.assign(p, {
    label: i ? 'Wave Right' : 'Wave Left / Mono', max: 16383, options: undefined, format: undefined,
    dynamic: (d) => { const v = type.get(d), l = waveOptions(v >> 14, v & 16383), now = p.read(d); return l ? { max: l.length - 1, options: withNow(l, now) } : { options: [[now, `Wave ${now}`]] }; },
  }));
}
const SYNTH_PCM = [[0, 'OFF'], ...FW.WAVES.synth.map((s, i) => [i + 1, `${num3(i + 1)} ${s}`])];
for (const p of BUILT.synth.params) if (p.plain === 'Wave Number') Object.assign(p, { max: FW.WAVES.synth.length, format: undefined, dynamic: (d) => ({ options: withNow(SYNTH_PCM, p.read(d)) }), help: 'Plays when the oscillator wave is PCM.' });

// ------------------------------------------------------------------ SuperNATURAL instruments
const INST = new Map(FW.INSTRUMENTS.map((x) => [x[0] * 128 + x[1], x]));
const instLabel = (x) => (x[4] ? `${x[2]} (ExSN${x[4]})` : x[2]);
const SNAP_LABEL = ['String Resonance', 'Key Off Resonance', 'Hammer Noise', 'Stereo Width', 'Nuance', 'Tone Character']; // the unit's screen
const AC = BUILT.acoustic, INST_AT = AC.params.find((p) => p.plain === 'Inst Variation').offset;
const instOf = (d) => INST.get(d[INST_AT] * 128 + d[INST_AT + 1]);
/** What the k-th modify byte is for the instrument chosen now, or null. */
function modifyShape(x, k) {
  const row = x && FW.ACOUSTIC[x[3]].find((r) => r[0] === k);
  if (!row || row[1].startsWith('!') || (k !== 9 && (x[5][k] ?? 0) < 0)) return null; // number 9 is the Variation, -1 there: an instrument without variations
  if (x[3] !== 'STANDARD') return { label: x[3] === 'SNAP' ? SNAP_LABEL[k] : row[1], min: row[2], max: row[3], ...lookOf(FW.TEXTS, row[5], row[2]) };
  if (k === 9) return x[6].length ? { label: 'Variation', min: 0, max: x[6].length, options: [[0, 'OFF'], ...x[6].map((s, i) => [i + 1, s]).filter(([, s]) => s)] } : null;
  const use = x[5][k];
  if (!use) return null;
  const list = FW.CHOICES[use];
  return { label: FW.LABELS[use], min: row[2], max: list ? list.length - 1 : row[3], ...(list ? { options: list.map((s, i) => [i, s]) } : lookOf(FW.TEXTS, row[5], row[2])) };
}
const modifyFirst = (x) => { const out = new Array(32).fill(0); for (const r of (x && FW.ACOUSTIC[x[3]]) || []) out[r[0]] = r[4]; return out; };
{
  const [inst, number] = ['Inst Variation', 'Inst Number'].map((l) => named(AC, 'common', l));
  AC.params.splice(AC.params.indexOf(number), 1);
  const send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(AC.rebase(inst.address)), Array.from(d.slice(INST_AT, INST_AT + 34)));
  Object.assign(inst, {
    label: 'Instrument', min: 0, max: 0x3fff, default: 64 * 128, relayout: true, picker: true, format: undefined, help: 'A new instrument starts with its own first values.',
    get: (d) => d[INST_AT] * 128 + d[INST_AT + 1], set: (d, v) => { d[INST_AT] = v >> 7; d[INST_AT + 1] = v & 127; },
    dynamic: (d, ctx) => ({ options: withNow(FW.INSTRUMENTS.filter((x) => !x[4] || !loadedOf(ctx) || loadedOf(ctx).includes(12 + x[4])).map((x) => [x[0] * 128 + x[1], instLabel(x)]), inst.get(d), (v) => (INST.has(v) ? instLabel(INST.get(v)) : `Instrument ${v >> 7} / ${v & 127}`)) }),
    send: (v, ctx, d, from) => { if (!from) d.set(modifyFirst(instOf(d)), INST_AT + 2); return send(v, ctx, d); },
    after: (d) => { d.set(modifyFirst(instOf(d)), INST_AT + 2); return null; },
  });
  for (const p of AC.params.filter((x) => /^Modify Parameter/.test(x.plain))) {
    const k = p.offset - INST_AT - 2;
    p.dynamic = (d) => { const s = modifyShape(instOf(d), k); return s ? { ...s, ...(s.options ? { options: withNow(s.options, d[p.offset]) } : {}) } : { hidden: true }; };
  }
}
const DRUM_LIST = [[0, 'OFF'], ...FW.DRUMS.map((s, i) => [i + 1, `${num3(i + 1)} ${s}${i >= FW.DRUM_EXP ? ' (ExSN6)' : ''}`])];
const DRUMS = BUILT.drums;
for (const p of DRUMS.params) if (p.plain === 'Inst Number') Object.assign(p, { label: 'Instrument', max: DRUM_LIST.length - 1, options: DRUM_LIST, format: undefined, relayout: true, dynamic: (d) => ({ options: withNow(DRUM_LIST, p.read(d)) }) });

// ------------------------------------------------------------------ scale tune
// a scale tune type other than CUSTOM sets the twelve notes, in the editor as in the OS (which does it when the type or the key arrives)
const scaleNotes = (type, key) => {
  const base = FW.SCALES[type - 1], turned = base.map((_v, i) => base[(i + 12 - key) % 12]);
  return type === 8 ? turned : turned.map((v) => v - turned[9]); // ARABIC turns only; the others keep A where it is
};
for (let n = 0; n < 16; n++) {
  const [type, key] = ['Type', 'Key'].map((x) => named(studioBuilt, `p${n}`, `Part Scale Tune ${x}`));
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((x) => named(studioBuilt, `p${n}`, `Part Scale Tune for ${x}`));
  const after = (d) => { const t = type.read(d); if (t) scaleNotes(t, key.read(d)).forEach((v, i) => put(d, notes[i], v)); };
  for (const p of [type, key]) Object.assign(p, { after, relayout: true });
  type.help = 'A type other than CUSTOM sets the twelve notes.';
  for (const p of notes) Object.assign(p, { dynamic: (d) => (type.read(d) ? { readOnly: true } : {}), help: 'Set the type to CUSTOM to change the notes.' });
}

// the key and velocity ranges of a PCM tone's partials and a PCM kit's waves: a limit moved past the other one takes it along, in the OS too
const PAIRS = new Map([BUILT.pcm, BUILT.pcmkit].flatMap((built) => built.parts.map((part) => [part, built.params
  .filter((p) => p.offset >= part.offset && p.offset < part.offset + part.size && /^[PW]MT\d (Keyboard|Velocity) Range Lower$/.test(p.plain)).map((lo) => [lo, built.params.find((p) => p.address === lo.address + 1)])])));
for (const [lo, hi] of [...PAIRS.values()].flat()) {
  for (const p of [lo, hi]) p.get = (d) => d[p.offset];
  lo.set = (d, v) => { d[lo.offset] = v; d[hi.offset] = Math.max(d[hi.offset], v); };
  hi.set = (d, v) => { d[hi.offset] = v; d[lo.offset] = Math.min(d[lo.offset], v); };
}
const FIRST_ON = new Map([
  [BUILT.synth, ['Partial1 Switch', 'Partial1 Select'].map((l) => named(BUILT.synth, 'common', l))], [BUILT.pcm, [named(BUILT.pcm, 'pmt', 'PMT1 Partial Switch')]],
  [BUILT.pcmkit, BUILT.pcmkit.params.filter((p) => p.plain === 'WMT1 Wave Switch')],
]);
const presetOf = (kind) => { const b = BANKS[kind].find((x) => x.user === undefined); return [b.msb, b.lsb, 0]; };
const defaults = (built) => {
  const d = firstValues(built);
  if (built === studioBuilt) PART.forEach((p, n) => { d[p.offset] = n; d.set(presetOf('acoustic'), p.offset + TONE_BYTES); }); // the unit's channels: 1 to 16
  if (built === BUILT.system) d.set([85, 0, 0], setPick.at);
  if (built === AC) d.set([64, 0, ...modifyFirst(INST.get(64 * 128))], INST_AT);
  for (const p of FIRST_ON.get(built) ?? []) d[p.offset] = 1; // as in the unit's own INIT sounds: the first partial or wave sounds
  return d;
};

// ------------------------------------------------------------------ envelopes and steps
const adsrOf = (pre) => (ps) => {
  const k = ['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time'].map((l) => ps.find((p) => p.label === `${pre}${l}`)?.key);
  return k.some((x) => !x) ? false : { keys: { attack: k[0], decay: k[1], sustain: k[2], release: k[3] } };
};
const SYNTH_ENV = { Filter: { envelope: adsrOf('Env ') }, Amplifier: { envelope: adsrOf('Env ') } };
const stages = (levels, extra = {}) => (ps) => {
  const key = (l) => ps.find((p) => p.label === l)?.key;
  const times = [1, 2, 3, 4].map((i) => key(`Env Time ${i}`)), lv = levels.map((i) => key(`Env Level ${i}`));
  if ([...times, ...lv].some((k) => !k)) return false;
  return levels[0] ? { times, levels: [...lv, 0], start: 0, sustain: 2, ...extra } : { times, levels: lv.slice(1), start: lv[0], sustain: 2, ...extra };
};
const PCM_INFO = {
  Pitch: { envelope: stages([0, 1, 2, 3, 4], { bipolar: true }) }, Filter: { envelope: stages([0, 1, 2, 3, 4]) }, Amplifier: { envelope: stages([1, 2, 3]) },
  'LFO step': { wide: true, note: 'The level of each step when an LFO has the STEP waveform, from -36 to +36.', steps: { lanes: { LFO: 'Level' }, zero: { LFO: 64 } } },
};

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
/** Block by block, each by its own address and size. */
async function fetchParts(api, built, base) {
  const out = defaults(built);
  for (const part of built.parts) out.set(await read(api, base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address, part.size), part.offset);
  return out;
}
const isUserAddress = (a) => storedKind(a) !== null;
/** The object an address belongs to and where that object starts. */
function place(a) {
  const top = a >> 21;
  if (top === 1 || top === 2) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
  if (a >= STUDIO && a < STUDIO + AREA) return { object: 'studio', base: STUDIO, key: 'studio', label: 'Studio set' };
  if (a >= TONES && a < TONES + 16 * PART_STEP) {
    const n = Math.floor((a - TONES) / PART_STEP), rel = (a - TONES) % PART_STEP;
    const kind = KINDS.find((k) => rel >= REL[k] && rel < REL[k] + LENGTH[k]);
    return kind ? { object: kind, base: toneAt(kind, n), key: `t${n}${kind}`, part: n, label: `Part ${n + 1}: ${WORD[kind]}` } : null;
  }
  const k = storedKind(a);
  if (!k) return null;
  const i = Math.floor((a - STORED[k].at) / STORED[k].step);
  return (a - STORED[k].at) % STORED[k].step < LENGTH[k] ? { object: k, base: userAt(k, i), key: `u${k}${i}`, user: true, label: `Stored ${WORD[k]} ${num3(i + 1)}` } : null;
}
const nameOf = (kind) => (d) => readText(d, 0, NAME_LENGTH[kind]);
const fromSyx = (built, kind) => (msgs) => {
  const d = defaults(built);
  let base = null;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    const w = p?.ok && place(addrToInt(p.addr));
    if (w && w.object === kind && (base === null || w.base === base) && lay(built, d, m, w.base)) base = w.base; // the first one of a whole dump
  }
  return base === null ? null : d;
};
// the sound mode, the live set and the studio set of the setup block: they load something when they arrive. Alone only
const HELD = { at: SETUP, n: 7 };
const isMine = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && MODEL.every((x, i) => m[3 + i] === x);
const addressOf = (m) => addrToInt(Array.from(m.slice(CMD + 1, CMD + 5)));
/** Why a message of a file must not go to the unit, or null. */
function skipOnSend(m) {
  const raw = Uint8Array.from(m);
  if (!isMine(raw)) return null;
  if (isDamaged(raw, MODEL)) return DAMAGED;
  const a = addressOf(raw);
  if (raw[CMD] === 0x12) {
    if (a === SAVE_AT) return `a command that makes the ${N} write its user memory`;
    if (isUserAddress(a) && !STORE.fits(a, parseDt1(raw, MODEL).data.length)) return 'a stored sound address this editor does not know';
    if (!place(a)) return `an address this editor does not write to`;
  }
  if (raw[CMD] === 0x11 && !place(a) && ![LIST_SETS, LIST_TONES, SLOTS_AT].includes(a)) return `a request outside the memory this editor knows`;
  return null;
}
/** A DT1 without the bytes that load a studio set, unless it holds nothing else. */
function withoutSelects(raw) {
  const p = isMine(raw) && raw[CMD] === 0x12 ? parseDt1(Uint8Array.from(raw), MODEL) : null;
  if (!p?.ok) return [raw];
  const a = addrToInt(p.addr), data = Array.from(p.data), from = HELD.at + HELD.n;
  if (a >= from || a < HELD.at || a + data.length <= from) return [raw];
  return [dt1(MODEL, raw[2], intToAddr(from), data.slice(from - a))];
}

// ------------------------------------------------------------------ names and expansions, asked by special requests
/** An RQ1 whose size bytes say which bank and how many. */
const listRequest = (dev, a, bytes) => { const d = [...intToAddr(a), ...bytes]; return [0xf0, 0x41, dev, ...MODEL, 0x11, ...d, (128 - (d.reduce((x, y) => x + y, 0) & 127)) & 127, 0xf7]; };
/** The names of a bank from number i on: [[i, name]], at most 64. */
async function askNames(api, kind, b, i, count = 64) {
  const at = kind === 'studio' ? LIST_SETS : LIST_TONES, out = [];
  let end = false;
  const take = (raw) => {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok || addrToInt(p.addr) !== at) return false;
    if (p.data.length < 21 || p.data.every((x) => x === 0)) { end = true; return true; }
    if (p.data[0] === b.msb && p.data[1] === b.lsb) out.push([p.data[2], String.fromCharCode(...p.data.slice(5, 21)).trimEnd()]);
    return true;
  };
  await api.g.client.request(Uint8Array.from(listRequest(api.ctx.deviceId, at, [b.msb, b.lsb, i, Math.min(count, b.count - i)])), { collect: (m, r) => take(r ?? m.raw), complete: () => end, quiet: 800, resolveOnQuiet: true, timeout: 2500 });
  return out;
}
async function scanNames(api, kind, bank, onName, stop) {
  const b = BANKS[kind][bank];
  if (b.known) { b.known.forEach((n, i) => onName(i, n)); return; }
  for (let i = 0; i < b.count && !stop?.(); i += 64) for (const [k, name] of await askNames(api, kind, b, i)) onName(k, name);
}
/** Which expansions the four slots hold; kept with the device, so the lists offer their sounds. */
async function readExpansions(api) {
  let slots = null;
  await api.g.client.request(Uint8Array.from(listRequest(api.ctx.deviceId, SLOTS_AT, [0, 0, 0, 0])), {
    collect: (m, r) => { const p = parseDt1(r ?? m.raw, MODEL); if (!p?.ok || addrToInt(p.addr) !== SLOTS_AT) return false; slots = Array.from(p.data.slice(0, 4)).filter((v) => v > 0); return true; },
    complete: () => slots !== null, quiet: 800, resolveOnQuiet: true, timeout: 2500,
  });
  if (slots) api.g.host?.device?.update?.({ integra7Slots: slots });
  return slots;
}
const unread = (ctx) => KINDS.flatMap((kind) => BANKS[kind].map((b, bank) => [kind, bank, b]).filter(([, bank, b]) => b.user === undefined && !b.known && offered(b, ctx) && !ctx.names?.[kind]?.has(`${bank}:${b.count - 1}`)));

// ------------------------------------------------------------------ selecting
const bytesOf = (b, i) => [b.msb, b.lsb, pcOf(b, i)];
function selectMsgs(ctx, kind, b, i) {
  const bytes = bytesOf(b, i);
  if (kind === 'studio') { if (ctx?.loaded?.has('system')) ctx.data.system.set(bytes, setPick.at); playing.fill(null); return [dt1(MODEL, ctx.deviceId, intToAddr(setPick.address), bytes)]; }
  const n = target[kind].part;
  if (ctx?.loaded?.has('studio')) ctx.data.studio.set(bytes, PART[n].offset + TONE_BYTES);
  playing[n] = bytes;
  return [dt1(MODEL, ctx.deviceId, intToAddr(partAt(n) + TONE_BYTES), bytes)];
}
async function selectSound(api, kind, b, i) {
  if (!offered(b, api.ctx)) throw new Error(`${b.label} is not loaded on the ${N}. Load the expansion on the unit first.`);
  api.send(selectMsgs(api.ctx, kind, b, i));
  forget(api.ctx, kind === 'studio' ? ['studio', ...KINDS] : KINDS.filter((k) => k !== kind && target[k].part === target[kind].part));
  if (b.fixed) return null;
  const length = NAME_LENGTH[kind], name = b.user === undefined ? (await askNames(api, kind, b, i, 1))[0]?.[1] : readText(await read(api, userAt(kind, b.user + i), length), 0, length);
  const t0 = Date.now(), at = kind === 'studio' ? STUDIO : toneAt(kind, target[kind].part);
  for (;;) { // the sound is there when it answers with its name
    await sleep(api.g?.demo ? 0 : 150);
    const n = await read(api, at, length, { timeout: 600, retries: 0 }).then((d) => readText(d, 0, length)).catch(() => null);
    if (n !== null && (name === undefined || n.trimEnd() === name.slice(0, length).trimEnd())) return n;
    if (api.g?.demo || Date.now() - t0 > 4000) { if (n) return n; throw new Error(`The ${N} did not load ${WORD[kind]} ${b.label} ${slotNumber(b, i)}.`); }
  }
}
/** The part whose tone the page edits plays a tone of this kind; until a part is chosen on the page, the first one that does is taken. */
async function findPart(api, kind) {
  const t = target[kind];
  const order = [t.part, ...(t.chosen ? [] : range(16, (n) => n).filter((n) => n !== t.part))];
  for (const n of order) { playing[n] = Array.from(await read(api, partAt(n) + TONE_BYTES, 3)); if (editable(playing[n]) === kind) { t.part = n; return; } }
  const now = soundOf(...playing[t.part]);
  throw new Error(t.chosen
    ? `Part ${t.part + 1} plays ${now ? `a ${now.b.fixed ? `${now.b.label.replace(/ .*/, '')} sound, which cannot be edited` : WORD[now.kind]}` : 'nothing'}. Choose another part, or an ${WORD[kind]} in the list of sounds.`.replace(/an (PCM|SN d)/, 'a $1').replace(/a (SN)/, 'an $1')
    : `No part of the studio set plays an ${WORD[kind]}. Choose one for a part on the MIDI channels page, or in the list of sounds.`.replace('an PCM', 'a PCM'));
}
const KEEP = `To keep it, store it on the ${N}, or use Store in the list of stored sounds: it asks first and tells the risk.`;
/** The blocks of a stored sound; starts: where a message may be cut, not inside a value. */
const blocksOf = Object.fromEntries(['studio', ...KINDS].map((kind) => [kind, BUILT[kind].parts.map((p) => {
  const inside = new Set(FW.BLOCKS[p.fw].flatMap(([o, n]) => range(Math.max(0, n - 1), (i) => o + 1 + i)));
  return { at: p.address - BUILT[kind].parts[0].address, size: p.size, from: p.offset, starts: new Set(range(p.size, (i) => i).filter((i) => !inside.has(i))) };
})]));
// The save: a DT1 to a stored sound changes the OS's copy in RAM; this command makes the OS write the parts of its user memory that changed (128 KB each) in place.
// Longest time (S29GL128N): 16 parts and one of the system x 3.5 s to clear them, 1,002,480 words x 1.024 ms = 1087 s. The OS starts 40 ms after the command and answers nothing until it is over
const SAVE_AT = A('0F 00 10 10');
const STORE = userStore({
  N, MODEL, isUser: isUserAddress, place, blocks: (kind) => blocksOf[kind], nameLength: (kind) => NAME_LENGTH[kind], nameOf: (kind, d) => nameOf(kind)(d), writeS: 1140, calmS: 30, startMs: 1000,
  more: `The manual does not name this function. It was read from the unit's own OS 1.21 and checked in an emulator, not on a real ${N}. The time was not measured on a unit: it is the longest one from the data sheets of such flash memories, and one sound takes a small part of it. The editor can read only the working memory of the unit, so only a restart proves that the sound is kept.`,
  risk: `The ${N} then writes the changed parts of its user memory again. This can take up to 19 minutes. If the power fails in that time, all stored studio sets, tones and drum kits can be lost.`,
  safe: `The safe way: send the sound to what plays now, then store it on the ${N}.`,
  backup: '"Back up all" reads all stored studio sets, tones and drum kits into the Branch Library first: 10 minutes or more over a MIDI cable.',
  isBackup: (s) => /^Stored /.test(s.entry),
  note: (all) => (all.some((w) => w.object === 'studio') && all.every((w) => w.object === 'studio') ? 'Only the studio set itself is stored. Edited tones of its parts need their own places.' : ''),
  mode: { save: (ctx) => dt1(MODEL, ctx.deviceId, intToAddr(SAVE_AT), [1]) },
});
const slotsOf = (kind, label) => ({
  label,
  banks: (ctx) => BANKS[kind].map((b, i) => [i, b.label]).filter(([i]) => offered(BANKS[kind][i], ctx)),
  count: (bank) => BANKS[kind][bank].count,
  slotLabel: (bank, i) => slotNumber(BANKS[kind][bank], i),
  name: nameOf(kind),
  names: (bank) => BANKS[kind][bank].known ?? null,
  recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
  play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => {
    const b = BANKS[kind][bank];
    if (b.fixed) throw new Error(`${b.label.replace(/ .*/, '')} sounds play only: the ${N} does not let you edit them.`);
    await selectSound(api, kind, b, i);
    return fetchParts(api, BUILT[kind]);
  },
  scanBank: (api, bank, onName, stop) => scanNames(api, kind, bank, onName, stop),
  writable: (bank) => BANKS[kind][bank]?.user !== undefined,
  store: (bank, i, ctx, d) => STORE.slotMsgs(writeParts(BUILT[kind], d, ctx.deviceId, userAt(kind, BANKS[kind][bank].user + i))),
  storeQuestion: (bank, i) => `Store in ${WORD[kind]} ${slotNumber(BANKS[kind][bank], i)}? The next question tells the risk.`,
  autoNames: BANKS[kind].map((b, i) => [b, i]).filter(([b]) => b.user !== undefined).map(([, i]) => i),
  note: (bank) => (BANKS[kind][bank]?.fixed ? 'Play selects the sound. These sounds cannot be edited.'
    : `Play selects the ${kind === 'studio' ? 'studio set' : 'sound for the part chosen above'}; Edit also reads it. ${KEEP}`),
});

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  let userWrites = 0, saves = 0;
  const rowsOf = Object.fromEntries(Object.entries(FW.BLOCKS).map(([k, rows]) => [k, rows.filter((r) => r[1] > 1)]));
  const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
  const withName = (d, kind, name) => { for (let i = 0; i < NAME_LENGTH[kind]; i++) d[i] = name.charCodeAt(i) || 32; return d; };
  const fresh = (kind, name) => withName(Uint8Array.from(D[kind]), kind, name);
  const slots = [exNumber('SRX05'), 0, 0, 0]; // our own set-up: one expansion loaded
  const has = (b) => !b.ex || slots.includes(b.ex);
  const stored = new Map();
  const storedData = (kind, i) => { const k = `${kind}${i}`; if (!stored.has(k)) stored.set(k, fresh(kind, kind === 'studio' ? 'INIT STUDIO' : /drums|kit/.test(kind) ? 'INIT KIT' : 'INIT TONE')); return stored.get(k); };
  const system = Uint8Array.from(D.system);
  let studio, tones = [];
  { // the first studio set shows each kind of tone
    const d = withName(storedData('studio', 0), 'studio', 'Demo Studio Set');
    [[1, 'synth'], [2, 'pcm'], [9, 'drums'], [10, 'pcmkit']].forEach(([n, kind]) => d.set(presetOf(kind), PART[n].offset + TONE_BYTES));
  }
  const toneName = (kind, bank, i) => { const b = BANKS[kind][bank]; return b.user !== undefined ? readText(storedData(kind, b.user + i), 0, NAME_LENGTH[kind]).trimEnd() : b.known?.[i] ?? `${{ acoustic: 'Acoustic', synth: 'Synth', drums: 'Kit', pcm: 'Tone', pcmkit: 'Drums' }[kind]} ${slotNumber(b, i)}`; };
  function loadTone(n) {
    const s = soundOf(...studio.slice(PART[n].offset + TONE_BYTES, PART[n].offset + TONE_BYTES + 3));
    if (!s || s.b.fixed) { tones[n] = null; return; } // nothing to edit
    const there = s.i >= 0 && has(s.b);
    tones[n] = { kind: s.kind, d: there && s.b.user !== undefined ? Uint8Array.from(storedData(s.kind, s.b.user + s.i)) : fresh(s.kind, there ? toneName(s.kind, s.bank, s.i) : '<<No media>>') };
  }
  const loadStudio = () => { studio = Uint8Array.from(storedData('studio', system[setPick.at + 2] & 63)); tones = []; for (let n = 0; n < 16; n++) loadTone(n); };
  loadStudio();
  /** Every block that starts below `to` and ends after `from`: [address, part, data, stored]. */
  function blocks(from, to) {
    const out = [];
    const add = (built, base, d, user) => { const zero = built.parts[0].address; for (const p of built.parts) { const a = base + p.address - zero; if (a < to && a + p.size > from) out.push([a, p, d(), user]); } };
    if (from < TONES) { add(BUILT.system, SETUP, () => system); add(studioBuilt, STUDIO, () => studio); }
    if (from < STORED.studio.at) tones.forEach((t, n) => { if (t) add(BUILT[t.kind], toneAt(t.kind, n), () => t.d); });
    for (const [kind, s] of Object.entries(STORED)) for (let i = Math.max(0, Math.floor((from - s.at) / s.step)); i < s.count && userAt(kind, i) < to; i++) add(BUILT[kind], userAt(kind, i), () => storedData(kind, i), true);
    return out.sort((x, y) => x[0] - y[0]);
  }
  /** Where the values of several bytes that a stretch cuts lie: [start, length] in the block. */
  const cut = (p, from, to) => rowsOf[p.fw].filter(([o, n]) => (o < from && o + n > from) || (o < to && o + n > to));
  const listed = (at, bytes) => {
    const out = [], [msb, lsb, pc0, count] = bytes;
    const reply = (d) => dt1(MODEL, 0x10, intToAddr(at), d);
    const row = (kind, b, bank, i) => out.push(reply([b.msb, b.lsb, pcOf(b, i), kind === 'studio' ? 0 : 1, 0, ...range(16, (k) => toneName(kind, bank, i).charCodeAt(k) || 32)]));
    if (at === LIST_SETS) { if (msb === 85 && lsb === 0) for (let i = pc0; i < Math.min(64, pc0 + count); i++) row('studio', BANKS.studio[0], 0, i); } else {
      const s = soundOf(msb, lsb, 0);
      if (s && !s.b.fixed && has(s.b)) for (let i = pc0; i < Math.min(s.b.count, pc0 + count); i++) row(s.kind, s.b, s.bank, i);
    }
    out.push(reply(new Array(21).fill(0)));
    return out;
  };
  function write(a, data) {
    const mode = system[0];
    if (a === SAVE_AT && data[0] === 1) { saves++; return; }
    const hits = [];
    for (const [at, p, d, user] of blocks(a, a + data.length)) {
      const from = Math.max(0, a - at), to = Math.min(p.size, a + data.length - at), whole = cut(p, from, to);
      for (let i = from; i < to; i++) if (!whole.some(([o, n]) => i >= o && i < o + n)) d[p.offset + i] = data[at + i - a]; // a value is taken whole or not at all
      if (user) userWrites++;
      hits.push([p, d, (o, n = 1) => from < o + n && to > o]);
    }
    for (const [p, d, got] of hits) {
      for (const [{ offset: lo }, { offset: hi }] of PAIRS.get(p) ?? []) if (d[lo] > d[hi]) { if (got(lo - p.offset)) d[hi] = d[lo]; else d[lo] = d[hi]; }
      if (d === system && p.fw === 'setup' && got(0)) resetMasters(system);
      if (d === system && p.fw === 'setup' && (system[0] !== mode || got(4, 3))) loadStudio();
      if (d !== studio || p.fw !== 'part') continue;
      const at = p.offset + 0x2b; // scale tune: type, key, twelve notes
      if (got(0x2b, 2)) { if (d[at]) scaleNotes(d[at], d[at + 1]).forEach((v, i) => { d[at + 2 + i] = v + 64; }); } else if (got(0x2d, 12)) d[at] = 0;
      if (got(TONE_BYTES, 3)) loadTone(PART.indexOf(p));
    }
  }
  return {
    userWrites: () => userWrites, saves: () => saves, kind: (n) => tones[n]?.kind ?? null, load: (...x) => { slots.splice(0, 4, ...x, ...range(4 - x.length, () => 0)); },
    handle(raw) {
      const d = Array.from(raw);
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 || (d[0] & 0xe0) === 0x80 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return d[2] === 0x10 || d[2] === 0x7f ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x64, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xf7]] : [];
      if (!isMine(d)) return null;
      if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
      if (d[CMD] === 0x12) { const p = parseDt1(Uint8Array.from(d), MODEL); if (p?.ok) write(addrToInt(p.addr), Array.from(p.data)); return []; }
      if (d[CMD] !== 0x11) return [];
      const a = addressOf(d), sizeBytes = d.slice(HEAD, HEAD + 4);
      if (a === LIST_SETS || a === LIST_TONES) return listed(a, sizeBytes);
      if (a === SLOTS_AT) return [dt1(MODEL, 0x10, intToAddr(a), slots)];
      const to = a + addrToInt(sizeBytes), out = [];
      for (const [at, p, data] of blocks(a, to)) {
        let from = Math.max(0, a - at);
        for (const [o, n] of rowsOf[p.fw]) if (o < from && o + n > from) from = o + n;
        let end = Math.min(p.size, to - at);
        for (const [o, n] of rowsOf[p.fw]) if (o < end && o + n > end) end = o; // a value of several bytes is sent whole or not at all
        if (end > from) out.push(dt1(MODEL, 0x10, intToAddr(at + from), Array.from(data.slice(p.offset + from, p.offset + end))));
      }
      return out;
    },
  };
}

function describe(raw) {
  if (!isMine(raw)) return null;
  const a = addressOf(raw);
  if (raw[CMD] === 0x11) {
    if (a === LIST_SETS || a === LIST_TONES) return `${N} request for the names of bank ${raw[HEAD]} / ${raw[HEAD + 1]}`;
    return `${N} RQ1 ${hex4(a)} size ${addrToInt(Array.from(raw.slice(HEAD, HEAD + 4)))}`;
  }
  const p = parseDt1(raw, MODEL);
  if (!p) return null;
  const what = a === LIST_SETS || a === LIST_TONES ? 'a name of a bank' : a === SLOTS_AT ? 'loaded expansions' : place(a)?.label;
  return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${what ? `: ${what}` : ''}${p.ok ? '' : ' checksum error'}`;
}
/** A SysEx file split into the memories it holds (Branch Library). */
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    const a = p?.ok ? addrToInt(p.addr) : null;
    const w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const it = items.get(w.key);
    it.msgs.push(m);
    if (w.object && w.object !== 'system' && a === w.base && p.data.length >= NAME_LENGTH[w.object]) it.name = readText(p.data, 0, NAME_LENGTH[w.object]);
  }
  return [...items.values()];
}

const TR = integraTranslator(BUILT, { PART, INST_AT, INST, modifyFirst, KEYS: PCM_KEYS, SN_KEYS });
/**
 * The messages of a whole object. A tone goes to a part that plays its kind: a part that plays another kind, or whose tone is not
 * known, first gets the first preset of the kind, whose blocks are then written over.
 */
function sendWhole(kind, d, ctx) {
  const out = writeParts(BUILT[kind], d, ctx.deviceId);
  if (!KINDS.includes(kind)) return out.flatMap(withoutSelects);
  const n = target[kind].part;
  return editable(playing[n]) === kind ? out : [dt1(MODEL, ctx.deviceId, intToAddr(partAt(n) + TONE_BYTES), presetOf(kind)), ...out];
}
const syx = (kind) => {
  const built = BUILT[kind];
  return {
    init: () => defaults(built), params: built.params, size: built.size,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
    sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => sendWhole(kind, d, ctx) },
    toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(), fromSyx: fromSyx(built, kind),
    fetch: async (api) => { if (KINDS.includes(kind)) await findPart(api, kind); return fetchParts(api, built); },
  };
};
const tone = (kind, translate) => ({
  ...syx(kind), setName: (d, name) => byteName({ at: 0, length: NAME_LENGTH[kind] }).set(d, name), name: nameOf(kind), cols: 3,
  toCommon: (d) => TR[`${translate}ToCommon`](d), fromCommon: (c, base) => TR[`${translate}FromCommon`](c, base),
  ...(kind === 'studio' ? {} : {
    target: {
      label: 'Edit', title: `The part whose ${WORD[kind]} you edit`, value: () => String(target[kind].part), set: (v) => { target[kind] = { part: Number(v), chosen: true }; },
      options: () => range(16, (n) => { const k = playing[n] && soundOf(...playing[n]); return [String(n), `Part ${n + 1}${k ? ` (${SHORT[k.kind]})` : ''}`]; }),
    },
  }),
});

// ------------------------------------------------------------------ dumps
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
// whole requests: the OS answers block by block
const nowDump = [
  { label: 'Setup', bytes: ask(SETUP, 56) }, { label: 'System', bytes: ask(SYSTEM, 47) }, { label: 'Studio set', bytes: ask(STUDIO, AREA) },
  ...range(16, (n) => ({ label: `Part ${n + 1}: tone`, bytes: ask(TONES + n * PART_STEP, PART_STEP) })),
];
const userDump = ['studio', ...KINDS].flatMap((kind) => range(STORED[kind].count, (i) => {
  const bank = i & ~127, last = Math.min(bank + 128, STORED[kind].count), entry = `Stored ${WORD[kind]}s ${bank + 1}-${last}`;
  return { label: `Stored ${WORD[kind]} ${num3(i + 1)}`, entry, group: entry, bytes: ask(userAt(kind, i), LENGTH[kind]) };
}));

const PCM_CARDS = ['Tone', 'Kit', 'Key', 'Structure', 'Partial', 'Wave', 'Wave 1', 'Wave 2', 'Wave 3', 'Wave 4', 'Pitch', 'Filter', 'Amplifier', 'LFO 1', 'LFO 2', 'LFO step', 'Pan', 'Output', 'Voice', 'Offsets', 'Phrase'];
const last = (cards) => [...cards.filter((c) => c.group !== FURTHER), ...cards.filter((c) => c.group === FURTHER)];
const DRUM_COLUMNS = [['Inst Number', 'Instrument'], ['Level'], ['Pan'], ['Tune'], ['Attack'], ['Decay'], ['Brilliance'], ['Variation'], ['Dynamic Range'], ['Stereo Width'], ['Chorus Send Level', 'Chorus'], ['Reverb Send Level', 'Reverb'], ['Output Assign', 'Output']];
const drumParams = new Map(DRUMS.params.filter((p) => p.block === 'dnote').map((p) => [`${p.key.split('_')[0]}|${p.plain}`, p]));
const drumOf = (d, k) => { const v = drumParams.get(`n${k}|Inst Number`).read(d); return v ? FW.DRUMS[v - 1] ?? `Instrument ${v}` : 'OFF'; };

const def = {
  coverage: `Edits what the ${N} plays now: the studio set with its 16 parts, chorus, reverb, Motional Surround and EQ, the tone of each part (SuperNATURAL acoustic, SuperNATURAL synth, SuperNATURAL drum kit, PCM synth, PCM drum kit) and the system settings. Reads all stored sounds for a backup. Stores a studio set, tone or drum kit in the user memory, with a warning: the unit rewrites the changed parts of its user memory for it. GM2 sounds play only: the unit does not let you edit them. Checked with its own OS 1.21 in an emulator, not on hardware.`,
  unitSetup: [
    // names and values from the OS (its system settings); the places from the Owner's Manual p. 44, 48, 49
    { name: 'Device ID', value: '17', where: 'MENU: SYSTEM, MIDI tab', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Rx Exclusive', value: 'ON', where: 'MENU: SYSTEM, MIDI tab', need: 'reading and sending sounds.', required: true, more: 'SHIFT + EDIT on the SYSTEM screen keeps it after power off.' },
    { name: 'USB Driver', value: 'GENERIC (MIDI only)', where: 'MENU: SYSTEM, SETUP tab; choose WRITE, then switch the unit off and on', need: 'the USB port without Roland\'s driver.', more: 'The other value, VENDER, works with Roland\'s driver only. The MIDI sockets need no setting.' },
  ],
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  // the unit loads a tone or a studio set when their bytes arrive
  gapAfter: (raw) => {
    const p = isMine(raw) && raw[CMD] === 0x12 ? parseDt1(Uint8Array.from(raw), MODEL) : null;
    if (!p?.ok) return 0;
    const a = addrToInt(p.addr), end = a + p.data.length;
    if (a < HELD.at + HELD.n && end > HELD.at) return 500;
    return PART.some((x) => a < x.address + TONE_BYTES + 3 && end > x.address + TONE_BYTES) ? 200 : 0;
  },
  speedTest: { target: { object: 'studio', label: 'Studio set' } },
  describe, simulate, libraryItems, skipOnSend, beforeWrite: STORE.beforeWrite, afterSend: STORE.afterSend,
  tidySend: (msgs) => msgs.filter((m) => !skipOnSend(m)).flatMap(withoutSelects),
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x64 && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: isMine,
  isRequest: (raw) => isMine(raw) && raw[CMD] === 0x11,
  connectTasks: [
    { label: 'Reading the loaded expansions', run: readExpansions },
    // the names of the presets and the expansions: once, they do not change
    { label: 'Reading preset names', enabled: (ctx) => unread(ctx).length > 0, run: async (api) => { for (const [kind, bank] of unread(api.ctx)) { if (!api.g.connected) return; await scanNames(api, kind, bank, (i, name) => api.g.setSlotName(kind, bank, i, name), () => !api.g.connected); } } },
  ],
  fullDump: [...nowDump.map((s) => ({ ...s, entry: 'What plays now', group: 'What plays now' })), ...userDump],
  objects: [
    {
      key: 'studio', page: 'Studio set', icon: '◫', label: 'Studio set', autoLoad: true, ...tone('studio', 'studio'), namesFrom: KINDS,
      sections: [{ key: 'common', label: 'Common' }, { key: 'fx', label: 'Effects' }, { key: 'surround', label: 'Motional Surround' }, ...range(16, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
      nameField: nameFieldOf(studioBuilt, 16), layout: last(cardOrder(studioBuilt, ['Studio set', 'Part', 'Output', 'Part EQ', 'Keyboard range', 'Velocity range', 'Offsets', 'Motional Surround', 'Chorus', 'Reverb', 'Master EQ'])),
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [
          { label: 'On', params: ['Switch'], role: 'on' }, { label: 'Channel', params: ['Receive Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone Bank', 'Tone Number'], role: 'patch' },
          { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Key range', params: ['Range Lower', 'Range Upper'] },
        ],
        note: `The 16 parts of the studio set. The bank gives a part its kind of tone. ${KEEP}`,
      },
      note: `The studio set that plays now: its parts and effects. The tones of the parts have their own pages. Sending the whole studio set loads each part's tone again: tone edits that are not stored are lost. ${KEEP}`,
      slots: slotsOf('studio', 'Studio sets'), actions: [STORE.putBack],
    },
    {
      key: 'acoustic', page: 'SN acoustic', icon: '♫', label: 'SN acoustic tone', ...tone('acoustic', 'acoustic'), sections: [{ key: 'common', label: 'Tone' }, { key: 'mfx', label: 'MFX' }],
      nameField: nameFieldOf(AC, 16), layout: last(cardOrder(AC, ['Tone', 'Instrument', 'Offsets', 'Phrase'])),
      note: `Edits the SuperNATURAL acoustic tone of a part, heard at once: an instrument with its own settings, and an effect. ${KEEP}`,
      slots: slotsOf('acoustic', 'SN acoustic tones'), actions: [STORE.putBack],
    },
    {
      key: 'synth', page: 'SN synth', icon: '◆', label: 'SN synth tone', ...tone('synth', 'synth'),
      sections: [{ key: 'common', label: 'Common' }, ...range(3, (n) => ({ key: `t${n}`, label: `Partial ${n + 1}` })), { key: 'mfx', label: 'MFX' }],
      nameField: nameFieldOf(BUILT.synth, 12), groupInfo: SYNTH_ENV, layout: last(cardOrder(BUILT.synth, ['Tone', 'Partials', 'Voice', 'Modify', 'Oscillator', 'Filter', 'Amplifier', 'LFO', 'Modulation LFO'])),
      note: `Edits the SuperNATURAL synth tone of a part, heard at once: three partials, each an oscillator, filter, amplifier and two LFOs, and an effect. ${KEEP}`,
      slots: slotsOf('synth', 'SN synth tones'), actions: [STORE.putBack],
    },
    {
      key: 'drums', page: 'SN drum kit', icon: '◎', label: 'SN drum kit', ...tone('drums', 'drums'),
      sections: [{ key: 'notes', label: 'Notes' }, { key: 'common', label: 'Kit' }, { key: 'comp', label: 'Comp + EQ' }, { key: 'mfx', label: 'MFX' }],
      nameField: nameFieldOf(DRUMS, 16), layout: last(cardOrder(DRUMS, ['Kit', 'Phrase'])),
      kit: {
        label: 'SN drum kit', section: 'notes', playTitle: 'Click the name of an instrument to play its note on the part\'s channel',
        maps: (d) => [{ key: 'kit', label: '', kit: { label: nameOf('drums')(d).trim(), notes: SN_KEYS.map((note) => ({ note, label: drumOf(d, note) })) } }],
        columns: DRUM_COLUMNS.map(([key, label]) => ({ key, label: label ?? key, ...(key === 'Inst Number' ? { dims: true } : {}) })),
        param: (_map, col, note) => drumParams.get(`n${note}|${col}`) ?? null,
        channel: (_map, g) => { const s = g?.ctx?.data?.studio, n = target.drums.part; return s && g.ctx.loaded?.has('studio') ? s[PART[n].offset] : n; },
      },
      note: `Edits the SuperNATURAL drum kit of a part, heard at once: an instrument on each note from 27 to 88, six compressors and EQs, and an effect. ${KEEP}`,
      slots: slotsOf('drums', 'SN drum kits'), actions: [STORE.putBack],
    },
    {
      key: 'pcm', page: 'PCM synth', icon: '◇', label: 'PCM synth tone', ...tone('pcm', 'pcm'),
      sections: [{ key: 'common', label: 'Common' }, { key: 'pmt', label: 'Partial mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Partial ${n + 1}` })), { key: 'mfx', label: 'MFX' }],
      nameField: nameFieldOf(BUILT.pcm, 12), groupInfo: PCM_INFO, layout: last(cardOrder(BUILT.pcm, PCM_CARDS)),
      note: `Edits the PCM synth tone of a part, heard at once: four partials, each with its waves, pitch, filter, amplifier and two LFOs, and an effect. ${KEEP}`,
      slots: slotsOf('pcm', 'PCM synth tones'), actions: [STORE.putBack],
    },
    {
      key: 'pcmkit', page: 'PCM drum kit', icon: '▤', label: 'PCM drum kit', ...tone('pcmkit', 'pcmkit'),
      sections: [{ key: 'common', label: 'Kit' }, { key: 'comp', label: 'Comp + EQ' }, { key: 'mfx', label: 'MFX' }, ...PCM_KEYS.map((k) => ({ key: `k${k}`, label: `${k} ${noteName(k)}` }))],
      sectionLabel: 'Key', groupInfo: PCM_INFO, layout: last(cardOrder(BUILT.pcmkit, PCM_CARDS)),
      nameField: [nameFieldOf(BUILT.pcmkit, 12), ...PCM_KEYS.map((k) => {
        const part = BUILT.pcmkit.parts.find((p) => p.key === `k${k}`), keys = BUILT.pcmkit.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
        return { ...byteName({ at: part.offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Key name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(BUILT.pcmkit, keys, d, ctx, before) };
      })],
      note: `Edits the PCM drum kit of a part, heard at once, one key at a time, with up to four waves on each key from 21 to 108. ${KEEP}`,
      slots: slotsOf('pcmkit', 'PCM drum kits'), actions: [STORE.putBack],
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx('system'), cols: 3, namesFrom: ['studio'],
      sections: [{ key: 'system', label: 'System' }, { key: 'setup', label: 'Setup' }], layout: last(cardOrder(BUILT.system, ['Master', 'MIDI', 'Mode', 'Effects'])),
      note: `Counts until the ${N} is switched off, unless you save the system settings on the unit. Studio Set, on the Setup tab, selects the studio set.`,
    },
  ],
  requests: nowDump,
  templates: [],
};

export default def;
export const _test = {
  BUILT, BANKS, KINDS, PART, STORED, REL, LENGTH, HELD, TONE_BYTES, SETUP, SYSTEM, STUDIO, TONES, INST, INST_AT, DRUM_LIST, defaults, place, target, playing, toneAt, partAt, userAt, soundOf, editable, presetOf,
  STORE, SAVE_AT, blocksOf, selectMsgs, skipOnSend, withoutSelects, isUserAddress, setPick, scaleNotes, modifyFirst, modifyShape, listRequest, askNames, readExpansions, unread, addressOf, OVER, CMD,
  reset: () => { for (const k of KINDS) target[k] = { part: 0, chosen: false }; playing.fill(null); },
};
