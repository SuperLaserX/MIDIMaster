// Roland Aerophone AE-10: studio set (parts, effects, breath, bite and thumb control), SuperNATURAL acoustic tone, PCM synth tone,
// PCM drum kit, system. Every byte comes from the unit's own OS 3.12 (roland-ae10-fw.js), which was run in an emulator against this editor's
// messages; Roland's MIDI Implementation names the studio set and four parts only. docs/devices/roland-ae10.md
//
// What the OS showed and this file relies on (the family of the INTEGRA-7, roland-integra7.js):
//   - four parts play. The OS keeps settings for parts 5 to 16 too (a rest of that family), but they load no tone and sound no note:
//     this editor leaves them alone;
//   - a part has a memory area for each kind of tone, and only the area of the kind it plays answers;
//   - a part's three bytes bank MSB, bank LSB, program load the tone when they arrive, also with the same values and inside a whole
//     block: what was edited in the tone is lost. A changed setting of a part therefore goes out by itself, without them;
//   - the same three bytes of the setup block load a studio set: held back from whole sends and files, sent when chosen on the page only;
//   - a DT1 to a stored studio set or tone changes the OS's copy in RAM; 0F 00 10 01 with 1 then writes what changed to the flash. Power
//     off in that time can lose every stored sound: only STORE sends them, after its question; the command is held back in files;
//   - after any change of the studio set's common block it sets Mono/Poly of all parts: POLY when a control plays harmonics, else MONO;
//   - a new effect type or a new instrument does not bring its first values: the editor sends them.

import { readText, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { snBlocks, withNow, lookOf, NAME_HELP } from './roland-sn-blocks.js';
import { ACOUSTIC, LABELS, CHOICES, INSTRUMENTS as USES } from './roland-integra7-fw.js';
import * as FW from './roland-ae10-fw.js';
import { integraTranslator } from './roland-integra7-translate.js';
import { userStore } from './roland-user-store.js';

const N = 'AE-10';
export const MODEL = [0x00, 0x00, 0x00, 0x2f];
const CMD = 3 + MODEL.length;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const hex4 = (a) => intToAddr(a).map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const num3 = (n) => String(n).padStart(3, '0');
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const noteName = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;
const plus = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ addresses
const [SETUP, SYSTEM, STUDIO, TONES] = [A('01 00 00 00'), A('02 00 00 00'), A('18 00 00 00'), A('19 00 00 00')];
const [BLOCK, AREA, PART_STEP] = [A('00 00 01 00'), A('00 01 00 00'), A('00 20 00 00')];
const KINDS = ['acoustic', 'pcm', 'kit'];
const WORD = { acoustic: 'SN acoustic tone', pcm: 'PCM synth tone', kit: 'PCM drum kit', studio: 'Studio set' };
const REL = { pcm: 0, acoustic: AREA, kit: 15 * AREA }; // in a part's area
const LENGTH = { pcm: AREA, acoustic: AREA, kit: 3 * AREA, studio: AREA };
const toneAt = (kind, n) => TONES + n * PART_STEP + REL[kind];
const partAt = (n) => STUDIO + A('00 00 20 00') + n * BLOCK;
export const PARTS = 4;
const TONE_BYTES = 6; // a part's bank MSB, bank LSB and program
const STORED = {
  studio: { at: A('2F 00 00 00'), step: AREA, count: 100 }, pcm: { at: A('30 00 00 00'), step: AREA, count: 256 },
  kit: { at: A('40 00 00 00'), step: 16 * AREA, count: 16 }, acoustic: { at: A('50 00 00 00'), step: AREA, count: 128 },
};
const userAt = (kind, i) => STORED[kind].at + i * STORED[kind].step;
const storedKind = (a) => Object.keys(STORED).find((k) => a >= STORED[k].at && a < userAt(k, STORED[k].count)) ?? null;
const NAME_LENGTH = { studio: 16, acoustic: 16, pcm: 12, kit: 12 };

// ------------------------------------------------------------------ sounds
const MSB = { acoustic: 89, pcm: 87, kit: 86 };
const listed = (kind) => FW.TONES.filter((t) => t[0] === MSB[kind]);
const user = (kind) => range(STORED[kind].count, (i) => [MSB[kind] ?? 85, i >> 7, i & 127]);
/** The banks of each kind: {label, sounds: [[MSB, LSB, program, name if known]], user: the stored sounds}. */
const BANKS = {
  studio: [{ label: 'User', sounds: user('studio'), user: true }, { label: 'Preset', sounds: FW.PRESETS.map((n, i) => [85, 64, i, n]) }],
  acoustic: [{ label: 'Preset', sounds: listed('acoustic') }, { label: 'User memory', sounds: user('acoustic'), user: true }],
  pcm: [{ label: 'Preset', sounds: listed('pcm') }, { label: 'User memory', sounds: user('pcm'), user: true }],
  kit: [{ label: 'Preset', sounds: FW.KITS.map((n, i) => [86, 64, i, n]) }, { label: 'User memory', sounds: user('kit'), user: true }],
};
const same3 = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
/** The kind of tone the three bytes of a part choose, or null. */
const kindOf = (bytes) => (bytes && KINDS.find((k) => MSB[k] === bytes[0])) || null;
/** Where a sound stands: {kind, bank, i} or null. */
function soundOf(bytes, kinds = KINDS) {
  for (const kind of kinds) for (const [bank, b] of BANKS[kind].entries()) { const i = b.sounds.findIndex((s) => same3(s, bytes)); if (i >= 0) return { kind, bank, i }; }
  return null;
}
const nameIn = (kind, bank, i, ctx) => BANKS[kind][bank].sounds[i][3] ?? ctx?.names?.[kind]?.get(`${bank}:${i}`) ?? '';
const join3 = (b) => (b[0] << 14) | (b[1] << 7) | b[2];
const split3 = (v) => [(v >> 14) & 127, (v >> 7) & 127, v & 127];
const SHORT = { acoustic: 'SN acoustic', pcm: 'PCM', kit: 'PCM kit' };
const toneText = (v, ctx) => { const b = split3(v), s = soundOf(b); return s ? `${SHORT[s.kind]}: ${BANKS[s.kind][s.bank].user ? 'User ' : ''}${nameIn(s.kind, s.bank, s.i, ctx) || num3(s.i + 1)}` : `Bank ${b[0]}/${b[1]} program ${b[2] + 1}`; };
const toneOptions = (ctx) => KINDS.flatMap((k) => BANKS[k][0].sounds.map((s) => [join3(s), toneText(join3(s), ctx)]));
const setText = (v, ctx) => { const s = soundOf(split3(v), ['studio']); return s ? `${BANKS.studio[s.bank].label} ${num3(s.i + 1)} ${nameIn('studio', s.bank, s.i, ctx)}`.trim() : `Bank ${(v >> 14) & 127}/${(v >> 7) & 127} program ${(v & 127) + 1}`; };

// ------------------------------------------------------------------ cards: the OS's names sorted on the page
const strip = (re) => (name) => name.replace(re, '').replace(/  +/g, ' ');
const first = (rules) => (name, o) => { for (const [re, card, label] of rules) if (re.test(name)) return [typeof card === 'function' ? card(name, o) : card, label ? label(name, o) : name.replace(/  +/g, ' ')]; return undefined; };
const FURTHER = 'Further settings';
const MATRIX = [/^Matrix Control (\d)/, (n) => `Matrix control ${n[15]}`, strip(/^Matrix Control \d /)];
const MFX = first([[/./, 'MFX', (n) => (n === 'MFX Type' ? n : n.replace(/^MFX /, ''))]]);
const VOICE = [/^Portamento|^Mono|^Legato/, 'Voice'];
const TVX = [
  [/^Pitch Env/, 'Pitch', strip(/^Pitch /)], [/^Wave Pitch Keyfollow|Pitch Bend Range|(Coarse|Fine) Tune$|Random Pitch/, 'Pitch', strip(/^(Partial|Wave) ?/)], [/^TVF/, 'Filter', strip(/^TVF /)], [/^TVA|^Bias|^Partial Level$/, 'Amplifier', strip(/^(TVA|Partial) /)],
  [/ Pan /, 'Pan', strip(/^Partial /)], [/^Partial Pan$/, 'Pan', strip(/^Partial /)], [/Send Level$|Output Assign/, 'Output', strip(/^Partial /)], [/^Partial Receive/, 'Output', strip(/^Partial /)],
];
// the OS calls both ends of some control ranges "Min Value": the first is the one, the second the other
const CONTROL = /^(Breath|Bite|Up|Down|Left|Right|Rignt)([12]) Control (.*)$/;
const controlLabel = (n, o) => { const what = CONTROL.exec(n)[3]; return /Value$/.test(what) ? ((o - 0x55) % 4 === 1 ? 'Min' : 'Max') : what; };
const CARDS = {
  setup: first([[/Studio Set/, 'Studio set', strip(/^Side 1 /)], [/./, FURTHER]]),
  system: first([[/^Master|^Scale Tune Switch|^Tone Remain/, 'Master'], [/Tempo|Clock/, 'Tempo'], [/^System Control \d|^Control Source/, 'Control'], [/./, 'MIDI']]),
  studio: first([
    [CONTROL, (n) => { const m = CONTROL.exec(n); return `${m[1].replace('Rignt', 'Right')} ${m[2]}`; }, controlLabel], [/^(Octave Key|Hold Switch|Vibrato|Velocity|Stream)/, 'Playing', strip(/ Value$/)],
    [/^Tone Control \d Source$/, 'Tone control', strip(/^Tone /)], [/^MFX\d Control (Parameter|Min|Max)/, FURTHER], [/Switch$|Source$|^MFX/, 'Effect switches'], [/./, 'Studio set', (n) => (n === 'STUDIO SET LEVEL' ? 'Level' : n.replace(/^Studio Set /, ''))],
  ]),
  mfx: MFX,
  chorus: first([[/./, 'Chorus', (n) => (n === 'Chorus Type' ? n : n.replace(/^Chorus /, ''))]]),
  reverb: first([[/./, 'Reverb', (n) => (n === 'Reverb Type' ? n : n.replace(/^Reverb /, ''))]]),
  lock: first([[/./, 'Part']]),
  part: first([
    [/^Receive (Channel)$/, 'Part'], [/^Receive Src/, FURTHER], [/^Receive /, 'Receive', strip(/^Receive /)], [/Scale Tune/, 'Scale tune', strip(/^Part Scale Tune (for )?/)],
    [/Offset$|Vibrato/, 'Offsets', strip(/^Part /)], [/^Velocity (Range|Fade)/, 'Velocity range', strip(/^Velocity /)], [/^Keyboard/, 'Note range', strip(/^Keyboard /)],
    [/Send Level$|Output/, 'Output', strip(/^Part /)], [/./, 'Part', strip(/^Part (?=.)/)],
  ]),
  pcommon: first([MATRIX, VOICE, [/Offset$/, 'Offsets'], [/./, 'Tone', strip(/^PCM Tone ?/)]]),
  pmt: first([[/^PMT\d/, (n) => `Partial ${n[3]}`, strip(/^PMT\d (Partial )?/)], [/./, 'Structure']]),
  pcommon2: first([[/./, FURTHER]]), kcommon2: first([[/./, FURTHER]]),
  ptone: first([
    [/^LFO Step/, 'LFO step'], [/^LFO(\d)/, (n) => `LFO ${n[3]}`, strip(/^LFO\d /)], [/^Partial Control/, 'Matrix control', strip(/^Partial /)], [/^Partial ?(Env Mode|Delay|Redamper)/, 'Partial', strip(/^Partial ?/)],
    ...TVX, [/^Wave/, 'Wave', strip(/^Wave (?=Gain|FXM|Tempo)/)],
  ]),
  kcommon: first([[/./, 'Kit', strip(/^Rhythm /)]]),
  kkey: first([[/^WMT\d/, (n) => `Wave ${n[3]}`, strip(/^WMT\d (Wave (?=Gain|FXM|Tempo|Coarse|Fine|Pan|Random|Alternate|Level|Switch))?/)], [/^Assign|^Mute|Env Mode$|^WMT Vel|^One Shot/, 'Key', strip(/^Partial /)], [/^Relative Level/, 'Amplifier'], ...TVX]),
  acommon: first([[/^Inst|^Modify/, 'Instrument'], [/^Phrase|^TFX|^Category/, FURTHER], [/Offset$|^Vibrato/, 'Offsets'], [/./, 'Tone', strip(/^Tone /)]]),
  pmfx: MFX, kmfx: MFX, amfx: MFX,
};
const { build, defaults: firstValues, soundPicker, writeParts, lay, nameFieldOf, cardOrder } = snBlocks({ sysex: MODEL, fw: FW, cards: CARDS });

// ------------------------------------------------------------------ objects
// the part whose tone each tone page edits. chosen: picked on the page; until then the first part that plays such a tone is taken
const target = Object.fromEntries(KINDS.map((k) => [k, { part: 0, chosen: false }]));
const playing = range(PARTS, () => null); // the three tone bytes of each part, as last read or sent
const S = (s) => STUDIO + A(s);
const studioBuilt = build([
  { fw: 'studio', key: 'c', address: STUDIO, section: 'common' },
  { fw: 'mfx', key: 'm1', address: S('00 00 02 00'), section: 'fx', fx: 'mfx', group: 'MFX1' }, { fw: 'chorus', key: 'ch', address: S('00 00 04 00'), section: 'fx', fx: 'chorus' },
  { fw: 'reverb', key: 'rv', address: S('00 00 06 00'), section: 'fx', fx: 'reverb' }, { fw: 'mfx', key: 'm2', address: S('00 00 08 00'), section: 'fx', fx: 'mfx', group: 'MFX2' },
  ...range(PARTS, (n) => ({ fw: 'lock', key: `l${n}`, address: S('00 00 10 00') + n * BLOCK, section: `p${n}` })),
  ...range(PARTS, (n) => ({ fw: 'part', key: `p${n}`, address: partAt(n), section: `p${n}` })),
]);
for (const p of studioBuilt.params) if (p.block === 'studio' && CONTROL.test(p.plain)) p.section = 'control';
const buildTone = (kind, blocks) => { const at = toneAt(kind, 0); return build(blocks.map((b) => ({ ...b, address: at + A(b.at) })), (a) => a - at + toneAt(kind, target[kind].part)); };
const KEYS = range(88, (i) => 21 + i);
const BUILT = {
  studio: studioBuilt,
  acoustic: buildTone('acoustic', [{ fw: 'acommon', key: 'c', at: '00 00 00 00', section: 'common' }, { fw: 'amfx', key: 'x', at: '00 00 02 00', section: 'mfx', fx: 'mfx' }]),
  pcm: buildTone('pcm', [
    { fw: 'pcommon', key: 'c', at: '00 00 00 00', section: 'common' }, { fw: 'pmfx', key: 'x', at: '00 00 02 00', section: 'mfx', fx: 'mfx' }, { fw: 'pmt', key: 'm', at: '00 00 10 00', section: 'pmt' },
    ...range(4, (n) => ({ fw: 'ptone', key: `t${n}`, at: `00 00 ${20 + 2 * n} 00`, section: `t${n}` })), { fw: 'pcommon2', key: 'd', at: '00 00 30 00', section: 'common' },
  ]),
  kit: buildTone('kit', [
    { fw: 'kcommon', key: 'c', at: '00 00 00 00', section: 'common' }, { fw: 'kmfx', key: 'x', at: '00 00 02 00', section: 'mfx', fx: 'mfx' },
    ...KEYS.map((k, i) => ({ fw: 'kkey', key: `k${k}`, at: `00 ${((16 + 2 * i) >> 7).toString(16)} ${((16 + 2 * i) & 127).toString(16)} 00`, section: `k${k}` })), { fw: 'kcommon2', key: 'd', at: '00 02 00 00', section: 'common' },
  ]),
  system: build([{ fw: 'setup', key: 's', address: SETUP, section: 'setup' }, { fw: 'system', key: 'y', address: SYSTEM, section: 'system' }]),
};
const PART = studioBuilt.parts.filter((p) => p.fw === 'part');
const named = (built, section, plain) => built.params.find((p) => p.section === section && p.plain === plain);
const put = (d, p, v) => writeParam(d, { nibbles: p.nibbles, offset: p.offset, bias: p.bias }, v);
/** After a new sound was chosen: what a page read of the old one is read again when the page is shown. */
const forget = (ctx, keys) => { for (const k of keys) ctx?.loaded?.delete?.(k); };

/** Three bytes MSB, LSB, program as one list. */
function picker(built, part, at, label, options, text) {
  const set = soundPicker(built, part, at, [label, label], { banks: () => [], programs: () => [] });
  const p = built.params.find((x) => x.offset === set.at && x.bank), pc = built.params.find((x) => x.offset === set.at + 2);
  built.params.splice(built.params.indexOf(pc), 1);
  Object.assign(p, {
    bank: undefined, program: true, control: 'list', min: 0, max: 0x1fffff, default: 0,
    get: (d) => join3(d.slice(set.at, set.at + 3)), set: (d, v) => d.set(split3(v), set.at),
    dynamic: (d, ctx) => ({ options: withNow(options(ctx), join3(d.slice(set.at, set.at + 3)), (v) => text(v, ctx)) }),
  });
  return { ...set, p };
}
PART.forEach((part, n) => {
  const { p, at } = picker(studioBuilt, part, TONE_BYTES, 'Tone', toneOptions, toneText);
  p.after = (d, _v, ctx) => { playing[n] = Array.from(d.slice(at, at + 3)); forget(ctx, KINDS.filter((k) => target[k].part === n)); return null; };
  p.help = 'A new tone starts from its stored settings: what was edited in the part\'s tone is lost.';
});
const setPick = picker(BUILT.system, BUILT.system.parts[0], 4, 'Studio Set', (ctx) => BANKS.studio.flatMap((b) => b.sounds.map((s) => [join3(s), setText(join3(s), ctx)])), setText);
setPick.p.after = (_d, _v, ctx) => { playing.fill(null); forget(ctx, ['studio', ...KINDS]); return null; };
setPick.p.help = 'Loads the studio set with its tones. Edits that are not stored on the unit are lost.';

// what the fw rows cannot say by themselves
const from1 = (v) => (v === 16 ? 'OFF' : String(v + 1));
const HARMONICS = ['H.-8', 'H.-7', 'H.-7-', 'H.-6', 'H.-6-', 'H.-5', 'H.-4+', 'H.-4', 'H.-3', 'H.-3-', 'H.-2', 'H.-2-', 'H.1', 'H.2-', 'H.2', 'H.3-', 'H.3', 'H.4', 'H.4+', 'H.5', 'H.6-', 'H.6', 'H.7-', 'H.7', 'H.8']; // the display's own texts, from value 98
const ASSIGN = [[0, 'OFF'], ...range(95, (i) => i + 1).filter((v) => v !== 32).map((v) => [v, `CC${String(v).padStart(2, '0')}`]), [96, 'BEND'], [97, 'AFT'], ...HARMONICS.map((s, i) => [98 + i, s]), [123, 'TONE'], [124, 'BND.E']];
const lfoRate = (v) => (v < 128 ? String(v) : FW.TEXTS.find((t) => t.length === 22)?.[v - 128] ?? String(v));
const DOC = [ // [block, name, text of a value, as a list]
  [/^part$/, /^Part Pitch Bend Range$/, (v) => (v === 25 ? 'TONE' : String(v))], [/^part$/, /^Part Portamento Time$/, (v) => (v === 128 ? 'TONE' : String(v))],
  [/^(system|studio)$/, /Control Channel$/, from1, true], [/^part$/, /^Receive Channel$/, from1, true], [/^studio$/, /^(MFX\d|Chorus|Reverb) Source$/, (v) => (v ? `Part ${v}` : 'STUDIO SET'), true],
  [/./, /Keyboard Range (Lower|Upper)$/, noteName], [/^ptone$/, /^Bias Position$/, noteName], [/^kkey$/, /^Partial Coarse Tune$/, noteName],
  [/^ptone$/, /^LFO\d Rate$|^PartialDelay Time$/, lfoRate], [/^ptone$/, /Keyfollow$|^Bias Level$/, (v) => plus(v * 10)], [/^(ptone|kkey)$/, /Curve( Type)?$/, (v) => (v ? String(v) : 'FIXED'), true],
  [/^part$/, /^Velocity Curve Type$/, (v) => (v ? String(v) : 'OFF'), true], [/^pmt$/, /^Structure Type/, (v) => String(v + 1), true], [/^(ptone|kkey)$/, /FXM Color$/, (v) => String(v + 1), true],
  [/^pcommon$/, /^Stretch Tune Depth$/, (v) => (v ? String(v) : 'OFF'), true], [/^kkey$/, /^Mute Group$/, (v) => (v ? String(v) : 'OFF')], [/^(ptone|kkey)$/, /^Partial Alternate Pan Depth$/, (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `${v - 64}R`)],
];
// kept as they are: the OS holds them for the other instruments of its family, the AE-10 has nothing that uses them
const HIDDEN = [[/^setup$/, /Side [1234] (Sound|Live|Studio)|Live Mode|D Beam|Arp|Rhythm Pattern|Chord|GM Map|Input Effect/], [/./, /^Keyword Flag|^Meta \d$|^Phrase|Category$/], [/^studio$/, /^Solo Part$|^MFX Structure$/]];
const NOT_CHECKED = 'Named by the unit\'s OS. What it does was not checked.';
for (const built of Object.values(BUILT)) {
  for (const p of [...built.params]) if (!p.picker && ((p.min === p.max && p.kind !== 'char' && p.fxSlot === undefined) || HIDDEN.some(([b, n]) => b.test(p.block) && n.test(p.plain)))) {
    built.params.splice(built.params.indexOf(p), 1); built.fixed.push([p.offset, p.nibbles || 1, p.default + (p.bias || 0)]);
  }
  for (const p of built.params) {
    if (p.group === FURTHER) p.help = NOT_CHECKED;
    if (/ Control Assign$/.test(p.plain)) Object.assign(p, { label: 'Assign', control: 'list', format: undefined, options: ASSIGN, dynamic: (d) => ({ options: withNow(ASSIGN, p.read(d)) }) });
    if (/ Source$/.test(p.plain) && p.format) { // a controller: each once (32 is OFF again), without the numbers the OS has no text for
      const list = range(p.max - p.min + 1, (i) => [p.min + i, p.format(p.min + i)]).filter(([v, s]) => v !== 32 && s !== '---'), was = p.dynamic;
      Object.assign(p, { control: 'list', format: undefined, options: list, dynamic: (d) => { const x = was?.(d) ?? {}; return x.hidden ? x : { ...x, options: withNow(list, p.read(d)) }; } });
    }
    const doc = DOC.find(([b, n]) => b.test(p.block) && n.test(p.plain));
    if (doc) { if (doc[3]) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, doc[2](p.min + i)]), format: undefined }); else Object.assign(p, { format: doc[2], options: undefined }); }
  }
}

// after every write to the common block the OS sets Mono/Poly of the four parts: POLY when a control is assigned to a harmonic (98 to 122)
const ASSIGNS = studioBuilt.params.filter((p) => / Control Assign$/.test(p.plain)).map((p) => p.offset), MONO_POLY = PART.map((_p, n) => named(studioBuilt, `p${n}`, 'Part Mono/Poly'));
const setMonoPoly = (d) => { const v = ASSIGNS.some((o) => d[o] >= 98 && d[o] <= 122) ? 1 : 0; for (const p of MONO_POLY) d[p.offset] = v; return null; };
for (const p of studioBuilt.params) if (p.block === 'studio') p.after = setMonoPoly;
for (const p of MONO_POLY) p.help = 'The unit sets it again after a change on the common and breath pages: POLY when a control plays a harmonic, else MONO.';

// ------------------------------------------------------------------ waves
const INTERNAL = [[0, 'OFF'], ...FW.WAVES.map((s, i) => [i + 1, `${num3(i + 1)} ${s}`])];
const GROUPS = [[16384 + 83, 'Preset tones (no names)'], [1, 'Internal']]; // type x 16384 + ID
const nib4 = (d, o) => (d[o] << 12) | (d[o + 1] << 8) | (d[o + 2] << 4) | d[o + 3];
for (const built of [BUILT.pcm, BUILT.kit]) for (const type of built.params.filter((p) => /Wave Group Type$/.test(p.plain))) {
  const pre = type.plain.replace(/Wave Group Type$/, ''), at = type.offset, of = (l) => named(built, type.section, `${pre}Wave ${l}`);
  const id = of('Group ID'), waves = [of('Number L (Mono)'), of('Number R')];
  built.params.splice(built.params.indexOf(id), 1);
  Object.assign(type, {
    label: 'Wave Group', min: 0, max: 0xffff, default: 1, relayout: true, picker: true, help: 'The OS has names for the internal waves only. The waves of the preset tones have numbers.',
    get: (d) => (d[at] * 16384 + nib4(d, at + 1)) & 0xffff, set: (d, v) => { d[at] = v >> 14; d.set([(v >> 12) & 3, (v >> 8) & 15, (v >> 4) & 15, v & 15], at + 1); },
    options: undefined, format: undefined, dynamic: (d) => ({ options: withNow(GROUPS, type.get(d), (v) => `Group ${v >> 14} / ${v & 16383}`) }),
    send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(type.address)), Array.from(d.slice(at, at + 5))),
  });
  waves.forEach((p, i) => Object.assign(p, {
    label: i ? 'Wave Right' : 'Wave Left / Mono', max: 16383, options: undefined, format: undefined, control: 'list',
    dynamic: (d) => (type.get(d) === 1 ? { options: withNow(INTERNAL, p.read(d)) } : { options: withNow([[0, 'OFF'], ...range(196, (k) => [k + 1, `Wave ${k + 1}`])], p.read(d), (v) => `Wave ${v}`) }),
  }));
}

// ------------------------------------------------------------------ SuperNATURAL instruments
// the instruments are those of the INTEGRA-7 (the OS names the same 127); what their settings are called is known from there
const INST = new Map(USES.map((x) => [x[0] * 128 + x[1], x]));
const SNAP_LABEL = ['String Resonance', 'Key Off Resonance', 'Hammer Noise', 'Stereo Width', 'Nuance', 'Tone Character'];
const AC = BUILT.acoustic, INST_AT = AC.params.find((p) => p.plain === 'Inst Variation').offset;
const instOf = (d) => INST.get(d[INST_AT] * 128 + d[INST_AT + 1]);
/** What the k-th modify byte is for the instrument chosen now, or null. */
function modifyShape(x, k) {
  const row = x && ACOUSTIC[x[3]].find((r) => r[0] === k);
  if (!row || row[1].startsWith('!') || (k !== 9 && (x[5][k] ?? 0) < 0)) return null; // number 9 is the Variation
  const look = (r) => (Array.isArray(r[5]) || typeof r[5] === 'string' ? lookOf([], r[5], r[2]) : {});
  if (x[3] !== 'STANDARD') return { label: x[3] === 'SNAP' ? SNAP_LABEL[k] : row[1], min: row[2], max: row[3], ...look(row) };
  if (k === 9) return x[6].length ? { label: 'Variation', min: 0, max: x[6].length, options: [[0, 'OFF'], ...x[6].map((s, i) => [i + 1, s]).filter(([, s]) => s)] } : null;
  const use = x[5][k];
  if (!use) return null;
  const list = CHOICES[use];
  return { label: LABELS[use], min: row[2], max: list ? list.length - 1 : row[3], ...(list ? { options: list.map((s, i) => [i, s]) } : look(row)) };
}
const modifyFirst = (x) => { const out = new Array(32).fill(0); for (const r of (x && ACOUSTIC[x[3]]) || []) out[r[0]] = r[4]; return out; };
{
  const [inst, number] = ['Inst Variation', 'Inst Number'].map((l) => named(AC, 'common', l));
  AC.params.splice(AC.params.indexOf(number), 1);
  const send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(AC.rebase(inst.address)), Array.from(d.slice(INST_AT, INST_AT + 34)));
  const all = FW.INSTRUMENTS.map((x) => [x[0] * 128 + x[1], x[2]]);
  Object.assign(inst, {
    label: 'Instrument', min: 0, max: 0x3fff, default: 64 * 128, relayout: true, picker: true, control: 'list', format: undefined, help: 'A new instrument starts with its own first values.',
    get: (d) => d[INST_AT] * 128 + d[INST_AT + 1], set: (d, v) => { d[INST_AT] = v >> 7; d[INST_AT + 1] = v & 127; },
    dynamic: (d) => ({ options: withNow(all, inst.get(d), (v) => `Instrument ${v >> 7} / ${v & 127}`) }),
    send: (v, ctx, d, from) => { if (!from) d.set(modifyFirst(instOf(d)), INST_AT + 2); return send(v, ctx, d); },
    after: (d) => { d.set(modifyFirst(instOf(d)), INST_AT + 2); return null; },
  });
  for (const p of AC.params.filter((x) => /^Modify Parameter/.test(x.plain))) {
    const k = p.offset - INST_AT - 2;
    p.dynamic = (d) => { const s = modifyShape(instOf(d), k); return s ? { ...s, ...(s.options ? { options: withNow(s.options, d[p.offset]) } : {}) } : { hidden: true }; };
  }
}

// ------------------------------------------------------------------ scale tune
// a scale tune type other than CUSTOM sets the twelve notes, in the editor as in the OS (which does it when the type or the key arrives)
const scaleNotes = (type, key) => {
  const base = FW.SCALES[type - 1], turned = base.map((_v, i) => base[(i + 12 - key) % 12]);
  return type === 8 ? turned : turned.map((v) => v - turned[9]); // ARABIC turns only; the others keep A where it is
};
for (let n = 0; n < PARTS; n++) {
  const [type, key] = ['Type', 'Key'].map((x) => named(studioBuilt, `p${n}`, `Part Scale Tune ${x}`));
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((x) => named(studioBuilt, `p${n}`, `Part Scale Tune for ${x}`));
  const after = (d) => { const t = type.read(d); if (t) scaleNotes(t, key.read(d)).forEach((v, i) => put(d, notes[i], v)); };
  for (const p of [type, key]) Object.assign(p, { after, relayout: true });
  type.help = 'A type other than CUSTOM sets the twelve notes.';
  for (const p of notes) Object.assign(p, { dynamic: (d) => (type.read(d) ? { readOnly: true } : {}), help: 'Set the type to CUSTOM to change the notes.' });
}

// the key and velocity ranges of a PCM tone's partials and a PCM kit's waves: a limit moved past the other one takes it along, in the OS too
const PAIRS = new Map([BUILT.pcm, BUILT.kit].flatMap((built) => built.parts.map((part) => [part, built.params
  .filter((p) => p.offset >= part.offset && p.offset < part.offset + part.size && /^[PW]MT\d (Keyboard|Velocity) Range Lower$/.test(p.plain)).map((lo) => [lo, built.params.find((p) => p.address === lo.address + 1)])])));
for (const [lo, hi] of [...PAIRS.values()].flat()) {
  for (const p of [lo, hi]) p.get = (d) => d[p.offset];
  lo.set = (d, v) => { d[lo.offset] = v; d[hi.offset] = Math.max(d[hi.offset], v); };
  hi.set = (d, v) => { d[hi.offset] = v; d[lo.offset] = Math.min(d[lo.offset], v); };
}
const FIRST_ON = new Map([[BUILT.pcm, [named(BUILT.pcm, 'pmt', 'PMT1 Partial Switch')]], [BUILT.kit, BUILT.kit.params.filter((p) => p.plain === 'WMT1 Wave Switch')]]);
const presetOf = (kind) => BANKS[kind][0].sounds[0].slice(0, 3);
const defaults = (built) => {
  const d = firstValues(built);
  if (built === studioBuilt) PART.forEach((p, n) => { d[p.offset] = 0; d[p.offset + 1] = n ? 0 : 1; d.set(presetOf('acoustic'), p.offset + TONE_BYTES); }); // as the unit's own: all on channel 1, part 1 plays
  if (built === BUILT.system) d.set([85, 0, 0], setPick.at);
  if (built === AC) d.set([64, 0, ...modifyFirst(INST.get(64 * 128))], INST_AT);
  for (const p of FIRST_ON.get(built) ?? []) d[p.offset] = 1; // the first partial or wave sounds
  return d;
};

// ------------------------------------------------------------------ envelopes and steps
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
  if (a >= STUDIO && a < STUDIO + AREA) return studioBuilt.parts.some((p) => a >= p.address && a < p.address + p.size) ? { object: 'studio', base: STUDIO, key: 'studio', label: 'Studio set' } : null;
  if (a >= TONES && a < TONES + PARTS * PART_STEP) {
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
// the mode and the studio set of the setup block: they load something when they arrive. Alone only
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
    if (!place(a)) return 'an address this editor does not write to';
  }
  if (raw[CMD] === 0x11 && !place(a)) return 'a request outside the memory this editor knows';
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

// ------------------------------------------------------------------ selecting
/** The names of a bank: the presets are known, the stored ones are read. */
async function scanNames(api, kind, bank, onName, stop) {
  const b = BANKS[kind][bank], length = NAME_LENGTH[kind];
  for (let i = 0; i < b.sounds.length && !stop?.(); i++) onName(i, b.user ? readText(await read(api, userAt(kind, i), length), 0, length) : b.sounds[i][3]);
}
function selectMsgs(ctx, kind, bank, i) {
  const bytes = BANKS[kind][bank].sounds[i].slice(0, 3);
  if (kind === 'studio') { if (ctx?.loaded?.has('system')) ctx.data.system.set(bytes, setPick.at); playing.fill(null); return [dt1(MODEL, ctx.deviceId, intToAddr(setPick.address), bytes)]; }
  const n = target[kind].part;
  if (ctx?.loaded?.has('studio')) ctx.data.studio.set(bytes, PART[n].offset + TONE_BYTES);
  playing[n] = bytes;
  return [dt1(MODEL, ctx.deviceId, intToAddr(partAt(n) + TONE_BYTES), bytes)];
}
async function selectSound(api, kind, bank, i) {
  const b = BANKS[kind][bank], length = NAME_LENGTH[kind];
  api.send(selectMsgs(api.ctx, kind, bank, i));
  forget(api.ctx, kind === 'studio' ? ['studio', ...KINDS] : KINDS.filter((k) => k !== kind && target[k].part === target[kind].part));
  const name = b.user ? readText(await read(api, userAt(kind, i), length), 0, length) : null; // a preset's own name can differ from the name in the list
  const t0 = Date.now(), at = kind === 'studio' ? STUDIO : toneAt(kind, target[kind].part);
  await sleep(api.g?.demo ? 0 : 300);
  for (;;) { // the sound is there when it answers with its name
    const n = await read(api, at, length, { timeout: 600, retries: 0 }).then((d) => readText(d, 0, length)).catch(() => null);
    if (n !== null && (name === null || n.trimEnd() === name.trimEnd())) return n;
    if (api.g?.demo || Date.now() - t0 > 4000) { if (n) return n; throw new Error(`The ${N} did not load ${WORD[kind]} ${b.label} ${num3(i + 1)}.`); }
    await sleep(150);
  }
}
/** The part whose tone the page edits plays a tone of this kind; until a part is chosen on the page, the first one that does is taken. */
async function findPart(api, kind) {
  const t = target[kind];
  const order = [t.part, ...(t.chosen ? [] : range(PARTS, (n) => n).filter((n) => n !== t.part))];
  for (const n of order) { playing[n] = Array.from(await read(api, partAt(n) + TONE_BYTES, 3)); if (kindOf(playing[n]) === kind) { t.part = n; return; } }
  const now = kindOf(playing[t.part]), an = (k) => `${k === 'acoustic' ? 'an' : 'a'} ${WORD[k]}`;
  throw new Error(t.chosen ? `Part ${t.part + 1} plays ${now ? an(now) : 'nothing'}. Choose another part, or ${an(kind)} in the list of sounds.`
    : `No part of the studio set plays ${an(kind)}. Choose one for a part on the MIDI channels page, or in the list of sounds.`);
}
const KEEP = `To keep it, store it on the ${N}, or use Store in the list of stored sounds: it asks first and tells the risk.`;
/** The blocks of a stored sound; starts: where a message may be cut, not inside a value. */
const blocksOf = Object.fromEntries(['studio', ...KINDS].map((kind) => [kind, BUILT[kind].parts.map((p) => {
  const inside = new Set(FW.BLOCKS[p.fw].flatMap(([o, n]) => range(Math.max(0, n - 1), (i) => o + 1 + i)));
  return { at: p.address - BUILT[kind].parts[0].address, size: p.size, from: p.offset, starts: new Set(range(p.size, (i) => i).filter((i) => !inside.has(i))) };
})]));
// The save: a DT1 to a stored sound changes the OS's copy in RAM; this command makes the OS write the parts of its user memory that changed (128 KB each) in place.
// Longest time (S29GL128N): 4 parts x 3.5 s to clear them, 255,776 words x 1.024 ms = 276 s. The OS starts within 15 ms of the command and answers nothing until it is over
const SAVE_AT = A('0F 00 10 01');
const STORE = userStore({
  N, MODEL, isUser: isUserAddress, place, blocks: (kind) => blocksOf[kind], nameLength: (kind) => NAME_LENGTH[kind], nameOf: (kind, d) => nameOf(kind)(d), writeS: 300, calmS: 30, startMs: 1000,
  more: `The manual does not name this function. It was read from the unit's own OS 3.12 and checked in an emulator, not on a real ${N}. The time was not measured on a unit: it is the longest one from the data sheets of such flash memories, and one sound takes a small part of it. The editor can read only the working memory of the unit, so only a restart proves that the sound is kept.`,
  risk: `The ${N} then writes the changed parts of its user memory again. This can take up to 5 minutes. If the power fails in that time, all stored studio sets, tones and drum kits can be lost.`,
  safe: `The safe way: send the sound to what plays now, then store it on the ${N}.`,
  backup: '"Back up all" reads all stored studio sets, tones and drum kits into the Branch Library first: 5 minutes or more over a MIDI cable.',
  isBackup: (s) => /^Stored /.test(s.entry),
  note: (all) => (all.some((w) => w.object === 'studio') && all.every((w) => w.object === 'studio') ? 'Only the studio set itself is stored. Edited tones of its parts need their own places.' : ''),
  mode: { save: (ctx) => dt1(MODEL, ctx.deviceId, intToAddr(SAVE_AT), [1]) },
});
const slotsOf = (kind, label) => ({
  label,
  banks: () => BANKS[kind].map((b, i) => [i, b.label]),
  count: (bank) => BANKS[kind][bank].sounds.length,
  slotLabel: (_bank, i) => num3(i + 1),
  name: nameOf(kind),
  names: (bank) => (BANKS[kind][bank].user ? null : BANKS[kind][bank].sounds.map((s) => s[3])),
  recall: (bank, i, ctx) => selectMsgs(ctx, kind, bank, i),
  play: async (api, bank, i) => { try { await selectSound(api, kind, bank, i); } catch (e) { api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => { await selectSound(api, kind, bank, i); return fetchParts(api, BUILT[kind]); },
  scanBank: (api, bank, onName, stop) => scanNames(api, kind, bank, onName, stop),
  writable: (bank) => !!BANKS[kind][bank]?.user,
  store: (_bank, i, ctx, d) => STORE.slotMsgs(writeParts(BUILT[kind], d, ctx.deviceId, userAt(kind, i))),
  storeQuestion: (_bank, i) => `Store in ${WORD[kind]} ${num3(i + 1)}? The next question tells the risk.`,
  ...(kind === 'studio' ? { autoNames: [0] } : {}),
  note: `Play selects the ${kind === 'studio' ? 'studio set' : 'sound for the part chosen above'}; Edit also reads it. ${KEEP}`,
});

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  let userWrites = 0, saves = 0;
  const rowsOf = Object.fromEntries(Object.entries(FW.BLOCKS).map(([k, rows]) => [k, rows.filter((r) => r[1] > 1)]));
  const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
  const fresh = (kind, name) => { const d = Uint8Array.from(D[kind]); for (let i = 0; i < NAME_LENGTH[kind]; i++) d[i] = name.charCodeAt(i) || 32; return d; };
  const stored = new Map();
  const storedData = (kind, i) => { const k = `${kind}${i}`; if (!stored.has(k)) stored.set(k, fresh(kind, { studio: 'INIT STUDIO', kit: 'INIT KIT' }[kind] ?? 'INIT TONE')); return stored.get(k); };
  const system = Uint8Array.from(D.system);
  let studio, tones = [];
  { // the first studio set shows each kind of tone
    const d = fresh('studio', 'Demo Studio Set');
    [[1, 'pcm'], [2, 'kit']].forEach(([n, kind]) => d.set(presetOf(kind), PART[n].offset + TONE_BYTES));
    stored.set('studio0', d);
  }
  function loadTone(n) {
    const at = PART[n].offset + TONE_BYTES, s = soundOf(studio.slice(at, at + 3));
    const kind = s?.kind ?? kindOf(studio.slice(at, at + 3));
    tones[n] = kind ? { kind, d: s && BANKS[kind][s.bank].user ? Uint8Array.from(storedData(kind, s.i)) : fresh(kind, s ? BANKS[kind][s.bank].sounds[s.i][3] : '<<No media>>') } : null;
  }
  const loadStudio = () => {
    const s = soundOf(system.slice(setPick.at, setPick.at + 3), ['studio']);
    studio = s && !s.bank ? Uint8Array.from(storedData('studio', s.i)) : fresh('studio', s ? BANKS.studio[1].sounds[s.i][3] : '<<No media>>');
    tones = []; for (let n = 0; n < PARTS; n++) loadTone(n);
  };
  loadStudio();
  /** Every block that starts below `to` and ends after `from`: [address, part, data, stored]. */
  function blocks(from, to) {
    const out = [];
    const add = (built, base, d, user) => { const zero = built.parts[0].address; for (const p of built.parts) { const a = base + p.address - zero; if (a < to && a + p.size > from) out.push([a, p, d(), user]); } };
    if (from < TONES) { add(BUILT.system, SETUP, () => system); add(studioBuilt, STUDIO, () => studio); }
    if (from < STORED.studio.at) tones.forEach((t, n) => { if (t) { const base = toneAt(t.kind, n), zero = BUILT[t.kind].parts[0].address; for (const p of BUILT[t.kind].parts) { const a = base + p.address - zero; if (a < to && a + p.size > from) out.push([a, p, t.d]); } } });
    for (const [kind, s] of Object.entries(STORED)) for (let i = Math.max(0, Math.floor((from - s.at) / s.step)); i < s.count && userAt(kind, i) < to; i++) add(BUILT[kind], userAt(kind, i), () => storedData(kind, i), true);
    return out.sort((x, y) => x[0] - y[0]);
  }
  /** Where the values of several bytes that a stretch cuts lie: [start, length] in the block. */
  const cut = (p, from, to) => rowsOf[p.fw].filter(([o, n]) => (o < from && o + n > from) || (o < to && o + n > to));
  function write(a, data) {
    if (a === SAVE_AT && data[0] === 1) { saves++; return; }
    const hits = [];
    for (const [at, p, d, isUser] of blocks(a, a + data.length)) {
      const from = Math.max(0, a - at), to = Math.min(p.size, a + data.length - at), whole = cut(p, from, to);
      for (let i = from; i < to; i++) if (!whole.some(([o, n]) => i >= o && i < o + n)) d[p.offset + i] = data[at + i - a]; // a value is taken whole or not at all
      if (isUser) userWrites++;
      hits.push([p, d, (o, n = 1) => from < o + n && to > o]);
    }
    for (const [p, d, got] of hits) {
      for (const [{ offset: lo }, { offset: hi }] of PAIRS.get(p) ?? []) if (d[lo] > d[hi]) { if (got(lo - p.offset)) d[hi] = d[lo]; else d[lo] = d[hi]; }
      if (d === system && p.fw === 'setup' && got(4, 3)) loadStudio();
      if (d === studio && p.fw === 'studio') setMonoPoly(d);
      if (d !== studio || p.fw !== 'part') continue;
      const at = p.offset + 0x2b; // scale tune: type, key, twelve notes
      if (got(0x2b, 2)) { if (d[at]) scaleNotes(d[at], d[at + 1]).forEach((v, i) => { d[at + 2 + i] = v + 64; }); } else if (got(0x2d, 12)) d[at] = 0;
      if (got(TONE_BYTES, 3)) loadTone(PART.indexOf(p));
    }
  }
  return {
    userWrites: () => userWrites, saves: () => saves, kind: (n) => tones[n]?.kind ?? null,
    handle(raw) {
      const d = Array.from(raw);
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 || (d[0] & 0xe0) === 0x80 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return d[2] === 0x10 || d[2] === 0x7f ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x2f, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0xf7]] : [];
      if (!isMine(d)) return null;
      if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
      if (d[CMD] === 0x12) { const p = parseDt1(Uint8Array.from(d), MODEL); if (p?.ok) write(addrToInt(p.addr), Array.from(p.data)); return []; }
      if (d[CMD] !== 0x11) return [];
      const a = addressOf(d), to = a + addrToInt(d.slice(CMD + 5, CMD + 9)), out = [];
      for (const [at, p, data] of blocks(a, to)) {
        let from = Math.max(0, a - at), end = Math.min(p.size, to - at);
        for (const [o, n] of rowsOf[p.fw]) if (o < from && o + n > from) from = o + n;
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
  if (raw[CMD] === 0x11) return `${N} RQ1 ${hex4(a)} size ${addrToInt(Array.from(raw.slice(CMD + 5, CMD + 9)))}`;
  const p = parseDt1(raw, MODEL);
  if (!p) return null;
  const what = place(a)?.label;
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

const studioName = nameFieldOf(studioBuilt, 16);
const TONE_KEY = PART[0] && studioBuilt.params.find((p) => p.section === 'p0' && p.program).plain;
const TR = integraTranslator({ studio: studioBuilt, acoustic: AC, pcm: BUILT.pcm, pcmkit: BUILT.kit }, {
  PART, INST_AT, INST, modifyFirst, KEYS, dev: 'roland-ae10', model: N, waves: FW.WAVES, instruments: FW.INSTRUMENTS, expansions: {},
  toneOf: (g, d) => { const [m, l, pc] = split3(g.get(d, TONE_KEY)); return { program: { bank: m * 128 + l, number: pc }, rhythm: m === MSB.kit }; },
  setKit: (g, d) => { g.set(d, TONE_KEY, join3(presetOf('kit'))); return 'the first PCM drum kit'; },
});
/**
 * The messages of a whole object. A tone goes to a part that plays its kind: a part that plays another kind, or whose tone is not
 * known, first gets the first preset of the kind, whose blocks are then written over.
 */
function sendWhole(kind, d, ctx) {
  const out = writeParts(BUILT[kind], d, ctx.deviceId);
  if (!KINDS.includes(kind)) return out.flatMap(withoutSelects);
  const n = target[kind].part;
  return kindOf(playing[n]) === kind ? out : [dt1(MODEL, ctx.deviceId, intToAddr(partAt(n) + TONE_BYTES), presetOf(kind)), ...out];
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
const tone = (kind, translate = kind) => ({
  ...syx(kind), setName: (d, name) => byteName({ at: 0, length: NAME_LENGTH[kind] }).set(d, name), name: nameOf(kind), cols: 3,
  toCommon: (d) => TR[`${translate}ToCommon`](d), fromCommon: (c, base) => TR[`${translate}FromCommon`](c, base),
  ...(kind === 'studio' ? {} : {
    target: {
      label: 'Edit', title: `The part whose ${WORD[kind]} you edit`, value: () => String(target[kind].part), set: (v) => { target[kind] = { part: Number(v), chosen: true }; },
      options: () => range(PARTS, (n) => { const k = kindOf(playing[n]); return [String(n), `Part ${n + 1}${k ? ` (${SHORT[k]})` : ''}`]; }),
    },
  }),
});

// ------------------------------------------------------------------ dumps
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
// whole requests: the OS answers block by block
const nowDump = [
  { label: 'Setup', bytes: ask(SETUP, 83) }, { label: 'System', bytes: ask(SYSTEM, 43) }, { label: 'Studio set', bytes: ask(STUDIO, partAt(PARTS) - STUDIO) },
  ...range(PARTS, (n) => ({ label: `Part ${n + 1}: tone`, bytes: ask(TONES + n * PART_STEP, PART_STEP) })),
];
const userDump = ['studio', ...KINDS].flatMap((kind) => range(STORED[kind].count, (i) => {
  const bank = i & ~127, last = Math.min(bank + 128, STORED[kind].count), entry = `Stored ${WORD[kind]}s ${bank + 1}-${last}`;
  return { label: `Stored ${WORD[kind]} ${num3(i + 1)}`, entry, group: entry, bytes: ask(userAt(kind, i), LENGTH[kind]) };
}));

const PCM_CARDS = ['Tone', 'Kit', 'Key', 'Structure', 'Partial', 'Wave', 'Wave 1', 'Wave 2', 'Wave 3', 'Wave 4', 'Pitch', 'Filter', 'Amplifier', 'LFO 1', 'LFO 2', 'LFO step', 'Pan', 'Output', 'Voice', 'Offsets'];
const last = (cards) => [...cards.filter((c) => c.group !== FURTHER), ...cards.filter((c) => c.group === FURTHER)];

const def = {
  coverage: `Edits what the ${N} plays now: the studio set with its four parts, breath, bite and thumb control and effects, the tone of each part and the system settings. Reads stored sounds for a backup. Stores a studio set, tone or drum kit in the user memory, with a warning: the unit rewrites the changed parts of its user memory for it. Checked with its own OS in an emulator, not on hardware.`,
  deviceId: false,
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
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x2f && raw[7] === 0x03,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: isMine,
  isRequest: (raw) => isMine(raw) && raw[CMD] === 0x11,
  fullDump: [...nowDump.map((s) => ({ ...s, entry: 'What plays now', group: 'What plays now' })), ...userDump],
  objects: [
    {
      key: 'studio', page: 'Studio set', icon: '◫', label: 'Studio set', autoLoad: true, ...tone('studio'), namesFrom: KINDS,
      sections: [{ key: 'common', label: 'Common' }, { key: 'control', label: 'Breath, bite, thumb' }, { key: 'fx', label: 'Effects' }, ...range(PARTS, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
      nameField: { ...studioName, set: (d, name) => { const out = studioName.set(d, name); setMonoPoly(out); return out; } }, layout: last(cardOrder(studioBuilt, ['Studio set', 'Playing', 'Breath 1', 'Breath 2', 'Bite 1', 'Bite 2', 'Up 1', 'Up 2', 'Down 1', 'Down 2', 'Left 1', 'Left 2', 'Right 1', 'Right 2', 'Part', 'Output', 'Note range', 'Velocity range', 'Offsets', 'MFX1', 'MFX2', 'Chorus', 'Reverb'])),
      multi: {
        page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [
          { label: 'On', params: ['Switch'], role: 'on' }, { label: 'Channel', params: ['Receive Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone'], role: 'patch' },
          { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Key range', params: ['Range Lower', 'Range Upper'] },
        ],
        note: `The four parts of the studio set. ${KEEP}`,
      },
      note: `The studio set that plays now. The tones of the parts have their own pages. Sending the whole studio set loads each part's tone again: tone edits that are not stored are lost. ${KEEP}`,
      slots: slotsOf('studio', 'Studio sets'), actions: [STORE.putBack],
    },
    {
      key: 'acoustic', page: 'SN acoustic', icon: '♫', label: 'SN acoustic tone', ...tone('acoustic'), sections: [{ key: 'common', label: 'Tone' }, { key: 'mfx', label: 'MFX' }],
      nameField: nameFieldOf(AC, 16), layout: last(cardOrder(AC, ['Tone', 'Instrument', 'Offsets'])),
      note: `Edits the SuperNATURAL acoustic tone of a part, heard at once: an instrument with its own settings, and an effect. ${KEEP}`,
      slots: slotsOf('acoustic', 'SN acoustic tones'), actions: [STORE.putBack],
    },
    {
      key: 'pcm', page: 'PCM synth', icon: '◇', label: 'PCM synth tone', ...tone('pcm'),
      sections: [{ key: 'common', label: 'Common' }, { key: 'pmt', label: 'Partial mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Partial ${n + 1}` })), { key: 'mfx', label: 'MFX' }],
      nameField: nameFieldOf(BUILT.pcm, 12), groupInfo: PCM_INFO, layout: last(cardOrder(BUILT.pcm, PCM_CARDS)),
      note: `Edits the PCM synth tone of a part, heard at once: four partials, each with its waves, pitch, filter, amplifier and two LFOs, and an effect. ${KEEP}`,
      slots: slotsOf('pcm', 'PCM synth tones'), actions: [STORE.putBack],
    },
    {
      key: 'kit', page: 'PCM drum kit', icon: '▤', label: 'PCM drum kit', ...tone('kit', 'pcmkit'),
      sections: [{ key: 'common', label: 'Kit' }, { key: 'mfx', label: 'MFX' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `${k} ${noteName(k)}` }))],
      sectionLabel: 'Key', groupInfo: PCM_INFO, layout: last(cardOrder(BUILT.kit, PCM_CARDS)),
      nameField: [nameFieldOf(BUILT.kit, 12), ...KEYS.map((k) => {
        const part = BUILT.kit.parts.find((p) => p.key === `k${k}`), keys = BUILT.kit.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
        return { ...byteName({ at: part.offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Key name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(BUILT.kit, keys, d, ctx, before) };
      })],
      note: `Edits the PCM drum kit of a part, heard at once, one key at a time. The unit's own tone list and Roland's document do not name these kits; its OS plays them. ${KEEP}`,
      slots: slotsOf('kit', 'PCM drum kits'), actions: [STORE.putBack],
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx('system'), cols: 3, namesFrom: ['studio'],
      sections: [{ key: 'system', label: 'System' }, { key: 'setup', label: 'Setup' }], layout: last(cardOrder(BUILT.system, ['Master', 'MIDI', 'Tempo', 'Control', 'Studio set'])),
      note: `Counts until the ${N} is switched off, unless you save the system settings on the unit. Studio Set, on the Setup tab, selects the studio set.`,
    },
  ],
  requests: nowDump,
  templates: [],
};

export default def;
export const _test = {
  BUILT, BANKS, KINDS, PART, PARTS, STORED, REL, LENGTH, HELD, TONE_BYTES, SETUP, SYSTEM, STUDIO, TONES, INST, INST_AT, ASSIGN, defaults, place, target, playing, toneAt, partAt, userAt, soundOf, kindOf, presetOf, join3, split3,
  STORE, SAVE_AT, blocksOf, selectMsgs, skipOnSend, withoutSelects, storedKind, isUserAddress, setPick, scaleNotes, modifyFirst, modifyShape, addressOf, CMD, toneText,
  reset: () => { for (const k of KINDS) target[k] = { part: 0, chosen: false }; playing.fill(null); },
};
