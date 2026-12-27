// Roland JD-Xi: program (4 parts, effects, vocal effect, arpeggio), digital synth tone, analog synth tone, drum kit, system.
// Every byte comes from the unit's own OS 1.52 (roland-jdxi-fw.js); the OS was run in an emulator against this editor's messages.
// docs/devices/roland-jdxi.md
//
// What the OS showed and this file relies on:
//   - a DT1 into the temporary areas (18, 19), the setup (01) and the system (02) changes RAM only;
//   - a DT1 into the user memories (30 programs, 50 drum kits, 60 digital tones, 70 analog tones) makes the OS erase and rewrite its whole
//     user area in flash (34 sectors of 128 KB): only roland-jdxi-store.js sends them, after a question about the risk;
//   - a request (RQ1) that crosses 19 70 04 00 - 19 70 0F 7F with a size beyond one block overruns the OS's reply buffer and stops the
//     unit until it is switched off and on: every request here asks for whole blocks by their own addresses;
//   - the three bytes bank MSB, bank LSB, program of a part (and of the setup block for the program) load the sound when they arrive.

import { readText, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { snBlocks, withNow, NAME_HELP } from './roland-sn-blocks.js';
import * as FW from './roland-jdxi-fw.js';
import { jdxiTranslator } from './roland-jdxi-translate.js';
import { jdxiStore } from './roland-jdxi-store.js';

const N = 'JD-Xi';
export const MODEL = [0x00, 0x00, 0x00, 0x0e];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const two = (n) => String(n).padStart(2, '0');
const num3 = (n) => String(n).padStart(3, '0');
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const noteName = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;

// ------------------------------------------------------------------ addresses
const [SETUP, SYSTEM, PROGRAM, TEMP] = [A('01 00 00 00'), A('02 00 00 00'), A('18 00 00 00'), A('19 00 00 00')];
const PART_STEP = A('00 20 00 00');
const KIND_AT = { digital: A('00 01 00 00'), analog: A('00 02 00 00'), kit: A('00 10 00 00') };
const PARTS = [{ kind: 'digital', label: 'Digital Synth 1' }, { kind: 'digital', label: 'Digital Synth 2' }, { kind: 'analog', label: 'Analog Synth' }, { kind: 'kit', label: 'Drums' }];
const tempAt = (part) => TEMP + part * PART_STEP + KIND_AT[PARTS[part].kind];
const USER = { // the user memories: one program with its two digital tones, its analog tone and its drum kit
  program: { at: A('30 00 00 00'), step: A('00 01 00 00'), count: 256 }, kit: { at: A('50 00 00 00'), step: A('00 04 00 00'), count: 256 },
  digital: { at: A('60 00 00 00'), step: A('00 01 00 00'), count: 512 }, analog: { at: A('70 00 00 00'), step: A('00 01 00 00'), count: 256 },
};
const userAt = (kind, i) => USER[kind].at + i * USER[kind].step;
const FIRST_USER = USER.program.at;
const KEYS = range(88, (i) => 21 + i); // the OS holds a drum partial for each key from A0 to C8
// the names printed above the unit's keys for the drum partials (keys 36 to 61); not in the OS
const PADS = ['BD1', 'RIM', 'BD2', 'CLAP', 'BD3', 'SD1', 'CHH', 'SD2', 'PHH', 'SD3', 'OHH', 'SD4', 'TOM1', 'PRC1', 'TOM2', 'PRC2', 'TOM3', 'PRC3', 'CYM1', 'PRC4', 'CYM2', 'PRC5', 'CYM3', 'HIT', 'OTH1', 'OTH2'];
const keyLabel = (k) => `${PADS[k - 36] ? `${PADS[k - 36]} ` : ''}${noteName(k)} (${k})`;
const KIT_HOLE = [A('00 00 04 00'), A('00 00 10 00')]; // inside a drum kit: see the head of this file

// ------------------------------------------------------------------ banks (bank select MSB, LSB) as the OS answers
const MSB = { program: 85, digital: 95, analog: 94, kit: 86 };
const OWN = 127; // LSB of the sound the program itself holds
const progLabel = (letters) => (i) => `${letters[i >> 6]}${two((i & 63) + 1)}`;
const userTone = (per) => (lsb) => (i) => { const n = lsb * 128 + i; return per === 2 ? `${progLabel('EFGH')(n >> 1)} tone ${(n & 1) + 1}` : progLabel('EFGH')(n); };
const BANKS = {
  program: [
    { lsb: 64, label: 'Preset A01-B64', known: FW.NAMES.program[64], num: progLabel('AB') }, { lsb: 65, label: 'Preset C01-D64', known: FW.NAMES.program[65], num: progLabel('CD') },
    { lsb: 0, label: 'User E01-F64', user: 0, num: progLabel('EF') }, { lsb: 1, label: 'User G01-H64', user: 128, num: progLabel('GH') },
  ],
  digital: [
    { lsb: 64, label: 'Preset 001-128', known: FW.NAMES.digital[64], num: (i) => num3(i + 1) }, { lsb: 65, label: 'Preset 129-256', known: FW.NAMES.digital[65], num: (i) => num3(i + 129) },
    ...range(4, (l) => ({ lsb: l, label: `Tones of the user programs ${'EFGH'[l]}01-${'EFGH'[l]}64`, user: l * 128, num: userTone(2)(l) })),
  ],
  analog: [
    { lsb: 64, label: 'Preset 001-064', known: FW.NAMES.analog[64], num: (i) => num3(i + 1) },
    ...range(2, (l) => ({ lsb: l, label: `Tones of the user programs ${'EG'[l]}01-${'FH'[l]}64`, user: l * 128, num: userTone(1)(l) })),
  ],
  kit: [
    { lsb: 64, label: 'Preset 01-33', known: FW.NAMES.drum[64], num: (i) => two(i + 1) }, { lsb: 65, label: 'Preset, second bank 01-20', known: FW.NAMES.drum[65], num: (i) => two(i + 1) },
    ...range(2, (l) => ({ lsb: l, label: `Kits of the user programs ${'EG'[l]}01-${'FH'[l]}64`, user: l * 128, num: userTone(1)(l) })),
  ],
};
for (const [kind, list] of Object.entries(BANKS)) for (const b of list) Object.assign(b, { kind, msb: MSB[kind], count: b.known?.length ?? 128 });
const bankOf = (kind, msb, lsb) => (msb === MSB[kind] ? BANKS[kind].find((b) => b.lsb === lsb) : undefined);
const soundName = (b, i, ctx) => (b.known ? b.known[i] : ctx?.names?.[b.kind]?.get(`${BANKS[b.kind].indexOf(b)}:${i}`)) || '';
const pickerOf = (kind, own) => ({
  banks: () => [...(own ? [[MSB[kind] * 128 + OWN, 'In the program']] : []), ...BANKS[kind].map((b) => [b.msb * 128 + b.lsb, b.label])],
  programs: (msb, lsb, now, ctx) => {
    const b = bankOf(kind, msb, lsb);
    if (!b) return withNow(msb === MSB[kind] && lsb === OWN ? [[0, 'The program\'s own']] : [], now, (v) => num3(v + 1));
    return withNow(range(b.count, (i) => [i, `${b.num(i)} ${soundName(b, i, ctx)}`.trim()]), now, (v) => num3(v + 1));
  },
});

// ------------------------------------------------------------------ cards: the OS's names sorted on the page
const strip = (re) => (name) => name.replace(re, '');
const first = (rules) => (name, o) => { for (const [re, card, label] of rules) if (re.test(name)) return [typeof card === 'function' ? card(name, o) : card, label ? label(name) : name]; return undefined; };
const CARDS = {
  setup: first([
    [/^Side 1 Program/, 'Program', strip(/^Side 1 /)], [/^Side 1 |^Live Mode/, (_n, o) => (o < 0x0c ? 'Side 1' : 'Side 2'), strip(/^Side \d /)], [/^Side 2 /, 'Side 2', strip(/^Side 2 /)],
    [/ Switch$/, (n) => (/^(MFX|Delay|Reverb|Input)/.test(n) ? 'Effect switches' : /Chord/.test(n) ? 'Chord' : 'Arpeggio')], [/^(GM Map|Transpose|Octave|D Beam)/, 'Keyboard'],
    [/^Rhythm Pattern/, 'Rhythm pattern', strip(/^Rhythm Pattern /)], [/Chord/, 'Chord'], [/^Arp/, 'Arpeggio'],
  ]),
  system: first([[/^Master|^Scale Tune|^Tone Remain/, 'Master'], [/Tempo/, 'Tempo'], [/./, 'MIDI']]),
  program: first([[/^Program (Level|Tempo)$|^Current Part$/, 'Program'], [/^Vocal Effect|^Auto Note/, 'Vocal effect'], [/Chord/, 'Chord']]),
  vocal: first([[/^Auto Pitch/, 'Auto pitch', strip(/^Auto Pitch /)], [/^Vocoder/, 'Vocoder', strip(/^Vocoder /)], [/./, 'Vocal effect']]),
  efx: first([[/./, 'Effect', strip(/^MFX /)]]),
  delay: first([[/./, 'Delay', (n) => (n === 'Delay Type' ? n : n.replace(/^Delay /, ''))]]),
  reverb: first([[/./, 'Reverb', (n) => (n === 'Reverb Type' ? n : n.replace(/^Reverb /, ''))]]),
  lock: first([[/./, 'Part']]),
  part: first([
    [/^Receive (Channel)$/, 'Part'], [/^Receive /, 'Receive', strip(/^Receive /)], [/Scale Tune/, 'Scale tune', strip(/^Part Scale Tune (for )?/)],
    [/Offset$|Vibrato/, 'Offsets', strip(/^Part /)], [/^Velocity (Range|Fade)/, 'Velocity range', strip(/^Velocity /)], [/./, 'Part', strip(/^Part /)],
  ]),
  zone: first([[/./, 'Keyboard', strip(/^Zone /)]]),
  ctl: first([[/./, 'Arpeggio']]),
  dcommon: first([
    [/^Partial\d|^RING|^TFX/, 'Partials'], [/^Portamento|^Mono|^Legato|^Unison/, 'Voice'], [/^Phrase/, 'Phrase', strip(/^Phrase /)], [/./, 'Tone', strip(/^Tone (?=Level)/)],
  ]),
  modify: first([[/./, 'Modify']]),
  partial: first([
    [/^Modulation LFO/, 'Modulation LFO', strip(/^Modulation LFO /)], [/^LFO/, 'LFO', strip(/^LFO /)], [/^OSC|^Wave|^Super Saw/, 'Oscillator', strip(/^OSC /)],
    [/^FILTER|^HPF|^Cutoff/, 'Filter', strip(/^FILTER /)], [/^AMP|^Level After/, 'Amplifier', strip(/^AMP /)],
  ]),
  analog: first([
    [/^LFO/, 'LFO', strip(/^LFO /)], [/^OSC|^Sub Osc/, 'Oscillator', strip(/^OSC /)], [/^Filter/, 'Filter', strip(/^Filter /)], [/^AMP/, 'Amplifier', strip(/^AMP /)], [/./, 'Common'],
  ]),
  kit: first([[/./, 'Kit', () => 'Kit Level']]),
  drum: first([
    [/^WMT\d/, (n) => `Wave ${n[3]}`, strip(/^WMT\d (Wave )?/)], [/^Pitch Env/, 'Pitch envelope', strip(/^Pitch Env /)], [/^TVF/, 'Filter', strip(/^TVF /)], [/^TVA/, 'Amplifier', strip(/^TVA /)],
    [/./, 'Partial', strip(/^Partial /)],
  ]),
};
// the panel offers these types for Effect 1 and Effect 2; a type the unit holds from elsewhere still shows
const EFX_OFFER = { e1: [0, 1, 2, 3, 4], e2: [0, 5, 6, 7, 8] };
const { build, defaults: firstValues, soundPicker, writeParts, lay, nameFieldOf, cardOrder } = snBlocks({ sysex: MODEL, fw: FW, cards: CARDS, fxOffer: { efx: (b) => EFX_OFFER[b.key] } });

// ------------------------------------------------------------------ objects
const target = { digital: 0 }; // the digital part whose tone is edited
const programBuilt = build([
  { fw: 'program', key: 'c', address: PROGRAM, section: 'common' },
  { fw: 'vocal', key: 'v', address: PROGRAM + A('00 00 01 00'), section: 'vocal' },
  { fw: 'efx', key: 'e1', address: PROGRAM + A('00 00 02 00'), section: 'fx', group: 'Effect 1', fx: 'efx' },
  { fw: 'efx', key: 'e2', address: PROGRAM + A('00 00 04 00'), section: 'fx', group: 'Effect 2', fx: 'efx' },
  { fw: 'delay', key: 'dl', address: PROGRAM + A('00 00 06 00'), section: 'fx', fx: 'delay' },
  { fw: 'reverb', key: 'rv', address: PROGRAM + A('00 00 08 00'), section: 'fx', fx: 'reverb' },
  // the OS keeps 16 parts; the unit plays and shows the first four
  ...range(16, (n) => ({ fw: 'lock', key: `l${n}`, address: PROGRAM + A('00 00 10 00') + n * 128, section: `p${n}`, raw: n > 3 })),
  ...range(16, (n) => ({ fw: 'part', key: `p${n}`, address: PROGRAM + A('00 00 20 00') + n * 128, section: `p${n}`, raw: n > 3 })),
  ...range(16, (n) => ({ fw: 'zone', key: `z${n}`, address: PROGRAM + A('00 00 30 00') + n * 128, section: `p${n}`, raw: n > 3 })),
  { fw: 'ctl', key: 'a', address: PROGRAM + A('00 00 40 00'), section: 'arp' },
]);
const PART = programBuilt.parts.filter((p) => p.fw === 'part').slice(0, 4);
const partPick = PART.map((part, n) => soundPicker(programBuilt, part, 6, ['Tone Bank', 'Tone Number'], pickerOf(PARTS[n].kind, true)));
const digitalAt = () => tempAt(target.digital);
const D0 = tempAt(0);
const digitalBuilt = build([
  { fw: 'dcommon', key: 'c', address: D0, section: 'common' },
  { fw: 'efx', key: 'x', address: D0 + A('00 00 02 00'), section: 'common', raw: true }, // an effect block the OS keeps in each tone; the unit has no page for it
  ...range(3, (n) => ({ fw: 'partial', key: `t${n}`, address: D0 + A('00 00 20 00') + n * 128, section: `t${n}` })),
  { fw: 'modify', key: 'm', address: D0 + A('00 00 50 00'), section: 'common', named: FW.MODIFY },
], (a) => a - D0 + digitalAt());
const AN = tempAt(2);
const analogBuilt = build([{ fw: 'analog', key: 'a', address: AN, section: 'common' }, { fw: 'efx', key: 'x', address: AN + A('00 00 02 00'), section: 'common', raw: true }]);
const KIT = tempAt(3);
const kitBuilt = build([
  { fw: 'kit', key: 'c', address: KIT, section: 'common' }, { fw: 'efx', key: 'x', address: KIT + A('00 00 02 00'), section: 'common', raw: true },
  ...KEYS.map((k, i) => ({ fw: 'drum', key: `k${k}`, address: KIT + A('00 00 10 00') + i * 256, section: `k${k}` })),
]);
const systemBuilt = build([{ fw: 'setup', key: 's', address: SETUP, section: 'setup' }, { fw: 'system', key: 'y', address: SYSTEM, section: 'system' }]);
const programPick = soundPicker(systemBuilt, systemBuilt.parts[0], 4, ['Program Bank', 'Program Number'], pickerOf('program', false));
const BUILT = { program: programBuilt, digital: digitalBuilt, analog: analogBuilt, kit: kitBuilt, system: systemBuilt };

// what the fw rows cannot say by themselves
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const from1 = (v) => String(v + 1);
// where the OS prints the bare number, the display of Roland's MIDI implementation (true: as a list)
const DOC = [
  [/^part$/, /^Receive Channel$/, from1, true], [/^system$/, /^Program Control Channel$/, (v) => (v === 16 ? 'OFF' : String(v + 1)), true],
  [/^part$/, /^Part Pitch Bend Range$/, (v) => (v === 25 ? 'TONE' : String(v))], [/^part$/, /^Part Portamento Time$/, (v) => (v === 128 ? 'TONE' : String(v))],
  [/^program$/, /^Vocal Effect (Number|Part)$/, from1], [/^vocal$/, /^Auto Pitch Gender$/, (v) => plus(v - 10)], [/^vocal$/, /^Auto Pitch Octave$/, (v) => plus(v - 1)],
  [/^vocal$/, /^Auto Pitch Balance$/, (v) => `D${100 - v}:${v}W`], [/^(setup|ctl)$/, /^Arpeggio Style$/, from1], [/^(setup|ctl)$/, /^Arpeggio Accent Rate$/, (v) => `${v} %`], [/^(setup|ctl)$/, /^Arpeggio Velocity$/, (v) => (v ? String(v) : 'REAL')],
  [/^(partial|analog)$/, /Keyfollow$/, (v) => plus(v * 10)], [/^drum$/, /^Mute Group$/, (v) => (v ? String(v) : 'OFF')], [/^drum$/, /FXM Color$/, from1],
  [/^drum$/, /^Partial Alternate Pan Depth$/, (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `${v - 64}R`)], [/^drum$/, /Velocity Curve( Type)?$/, (v) => (v ? String(v) : 'FIXED')],
];
const waveOptions = (names) => [[0, 'OFF'], ...names.map((s, i) => [i + 1, `${num3(i + 1)} ${s}`])];
const [PCM, DRUM] = [waveOptions(FW.WAVES.pcm), waveOptions(FW.WAVES.drum)];
const CATEGORIES = FW.CATEGORIES.slice(0, 8).map((s, i) => [i, s]); // the last text is the vocoder's
for (const built of Object.values(BUILT)) for (const p of built.params) {
  if (p.plain === 'Tone Category') Object.assign(p, { options: CATEGORIES, format: undefined, dynamic: (d) => ({ options: withNow(CATEGORIES, p.read(d)) }) });
  if (p.block === 'partial' && p.plain === 'Wave Number') Object.assign(p, { max: FW.WAVES.pcm.length, format: undefined, dynamic: (d) => ({ options: withNow(PCM, p.read(d)) }), help: 'Plays when the oscillator wave is PCM.' });
  if (p.block === 'drum' && /Wave Number (L|R)/.test(p.plain)) Object.assign(p, { max: FW.WAVES.drum.length, format: undefined, dynamic: (d) => ({ options: withNow(DRUM, p.read(d)) }) });
  if (p.block === 'drum' && /Wave Group (Type|ID)$/.test(p.plain)) p.hidden = true; // one wave group only (INT)
  if (p.block === 'drum' && p.plain === 'Partial Coarse Tune') Object.assign(p, { format: noteName, help: 'The pitch the wave plays at: C4 is its own.' });
  if (p.block === 'program' && p.plain === 'Program Tempo') p.format = (v) => (v / 100).toFixed(2); // the OS's text is the bare number
  if (p.block === 'system' && p.plain === 'System Tempo') p.format = (v) => String(v);
  if (/^(setup|part)$/.test(p.block) && / BS (MSB|LSB)$| PC$/.test(p.label) && !p.picker && !p.program) p.input = 'number';
  if (/Keyboard Range (Lower|Upper)$/.test(p.plain)) p.format = noteName;
  if (p.block === 'zone' && p.plain === 'Keyboard Switch') p.hidden = true; // the OS clears it with every write to the program's common or arpeggio block; reserved in Roland's document
  const doc = DOC.find(([block, name]) => block.test(p.block) && name.test(p.plain));
  if (doc && !p.options) { if (doc[3]) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, doc[2](p.min + i)]), format: undefined }); else p.format = doc[2]; }
}
const named = (built, section, plain) => built.params.find((p) => p.section === section && p.plain === plain);
const put = (d, p, v) => writeParam(d, { nibbles: p.nibbles, offset: p.offset, bias: p.bias }, v);
// a scale tune type other than CUSTOM sets the twelve notes, in the editor as in the OS (which does it when the type or the key arrives)
const scaleNotes = (type, key) => {
  const base = FW.SCALES[type - 1], turned = base.map((_v, i) => base[(i + 12 - key) % 12]);
  return type === 8 ? turned : turned.map((v) => v - turned[9]); // ARABIC turns only; the others keep A where it is
};
for (let n = 0; n < 4; n++) {
  const [type, key] = ['Type', 'Key'].map((x) => named(programBuilt, `p${n}`, `Part Scale Tune ${x}`));
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((x) => named(programBuilt, `p${n}`, `Part Scale Tune for ${x}`));
  const after = (d) => { const t = type.read(d); if (t) scaleNotes(t, key.read(d)).forEach((v, i) => put(d, notes[i], v)); };
  for (const p of [type, key]) Object.assign(p, { after, relayout: true });
  type.help = 'A type other than CUSTOM sets the twelve notes.';
  for (const p of notes) Object.assign(p, { dynamic: (d) => (type.read(d) ? { readOnly: true } : {}), help: 'Set the type to CUSTOM to change the notes.' });
}
// a drum wave's velocity range: the OS moves the other end along when one end passes it
for (const k of KEYS) for (let w = 1; w <= 4; w++) {
  const [lower, upper] = ['Lower', 'Upper'].map((x) => named(kitBuilt, `k${k}`, `WMT${w} Velocity Range ${x}`));
  lower.after = (d) => { if (lower.read(d) > upper.read(d)) put(d, upper, lower.read(d)); };
  upper.after = (d) => { if (upper.read(d) < lower.read(d)) put(d, lower, upper.read(d)); };
}
// the number of a vocal effect loads it (type and settings): never part of a whole send, loaded by the page's own action
const VOCAL_NUMBER = named(programBuilt, 'common', 'Vocal Effect Number');
Object.assign(VOCAL_NUMBER, { readOnly: true, help: 'The vocal effect loaded last. "Load vocal effect" loads another.' });
const defaults = (built) => {
  const d = firstValues(built);
  if (built === programBuilt) PART.forEach((p, n) => { d[p.offset] = [0, 1, 2, 9][n]; d.set([MSB[PARTS[n].kind], OWN, 0], p.offset + 6); }); // the unit's channels: 1, 2, 3 and 10
  if (built === systemBuilt) d.set([MSB.program, 64, 0], programPick.at);
  return d;
};

// ------------------------------------------------------------------ envelopes
const env4 = (prefix, levels, extra) => (ps) => {
  const key = (label) => ps.find((p) => p.label === label)?.key;
  const times = [1, 2, 3, 4].map((i) => key(`${prefix}Time ${i}`)), lv = levels.map((i) => key(`${prefix}Level ${i}`));
  if ([...times, ...lv].some((k) => !k)) return false;
  return levels.length === 3 ? { times, levels: [...lv, 0], start: 0, sustain: 2, ...extra } : { times, levels: lv.slice(1), start: lv[0], sustain: 2, ...extra };
};
const adsrOf = (pre) => (ps) => {
  const k = ['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time'].map((l) => ps.find((p) => p.label === `${pre}${l}`)?.key);
  return k.some((x) => !x) ? false : { keys: { attack: k[0], decay: k[1], sustain: k[2], release: k[3] } };
};
const SYNTH_ENV = { Filter: { envelope: adsrOf('Env ') }, Amplifier: { envelope: adsrOf('Env ') } };
const DRUM_ENV = { 'Pitch envelope': { envelope: env4('', [0, 1, 2, 3, 4], { bipolar: true }) }, Filter: { envelope: env4('Env ', [0, 1, 2, 3, 4]) }, Amplifier: { envelope: env4('Env ', [1, 2, 3]) } };

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
/** Block by block, each by its own address and size: see the head of this file. */
async function fetchParts(api, built, base) {
  const out = defaults(built);
  for (const part of built.parts) out.set(await read(api, base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address, part.size), part.offset);
  return out;
}
const isUserAddress = (a) => a >= FIRST_USER;
/** The drum kit an address lies in (what plays now or a user kit): where it starts, or null. */
const kitBase = (a) => (a >= tempAt(3) && a < tempAt(3) + A('00 02 00 00') ? tempAt(3) : a >= USER.kit.at && a < userAt('kit', USER.kit.count) ? a - ((a - USER.kit.at) % USER.kit.step) : null);
const spansHole = (a, size) => { const base = kitBase(a); return base !== null && size > 145 && a - base < KIT_HOLE[1] && a - base + size > KIT_HOLE[0]; };
/** The object an address belongs to and where that object starts. */
function place(a) {
  const top = a >> 21;
  if (top === 1 || top === 2) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
  if (a >= PROGRAM && a < PROGRAM + A('00 01 00 00')) return { object: 'program', base: PROGRAM, key: 'program', label: 'Program' };
  for (let n = 0; n < 4; n++) if (a >= tempAt(n) && a < tempAt(n) + (PARTS[n].kind === 'kit' ? A('00 02 00 00') : A('00 01 00 00'))) return { object: PARTS[n].kind, base: tempAt(n), key: `part${n}`, label: `${PARTS[n].label}: ${PARTS[n].kind === 'kit' ? 'drum kit' : 'tone'}` };
  for (const [kind, u] of Object.entries(USER)) {
    const i = Math.floor((a - u.at) / u.step);
    if (a >= u.at && i < u.count) {
      const prog = progLabel('EFGH')(kind === 'digital' ? i >> 1 : i);
      return { object: kind, base: userAt(kind, i), key: `u${kind}${i}`, user: true, label: kind === 'program' ? `User program ${prog}` : kind === 'digital' ? `Digital tone ${(i & 1) + 1} of ${prog}` : `${kind === 'analog' ? 'Analog tone' : 'Drum kit'} of ${prog}` };
    }
  }
  return null;
}
const nameLength = (kind) => (kind === 'program' ? 16 : 12);
const nameOf = (kind) => (d) => readText(d, 0, nameLength(kind));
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
/** Why a message of a file must not go to the unit, or null. */
function skipOnSend(m) {
  const raw = Uint8Array.from(m);
  if (raw[0] !== 0xf0 || raw[1] !== 0x41) return null;
  if (isDamaged(raw, MODEL)) return DAMAGED;
  const a = addrToInt(Array.from(raw.slice(8, 12)));
  if (raw[7] === 0x12 && isUserAddress(a) && !STORE.fits(a, parseDt1(raw, MODEL)?.data.length ?? 0)) return 'a user memory address this editor does not know';
  if (raw[7] === 0x12 && !place(a)) return `an address this editor does not know`;
  if (raw[7] === 0x11 && spansHole(a, addrToInt(Array.from(raw.slice(12, 16))))) return `a request that stops the ${N}`;
  return null;
}

/**
 * A DT1 without the three bytes that make the unit load a sound (a whole part block reloads the part's tone and a whole setup block the
 * program, also with the same values) and without the number that loads a vocal effect: the pieces before and after them. The bytes of
 * one of the four parts go as a message of their own when they name a preset or user tone, and not at all when the tone is the program's own.
 */
const HELD = [
  { at: SETUP + 4, n: 3 }, ...range(16, (i) => ({ at: PROGRAM + A('00 00 20 00') + i * 128 + 6, n: 3, tone: i < 4 })),
  { at: PROGRAM + 0x1c, n: 1 }, // the number of a vocal effect loads it
];
function withoutSelects(raw) {
  const p = parseDt1(Uint8Array.from(raw), MODEL);
  if (!p?.ok) return [raw];
  const a = addrToInt(p.addr), data = Array.from(p.data), end = a + data.length;
  const h = HELD.find((x) => a < x.at + x.n && end > x.at);
  if (!h || (a === h.at && data.length === h.n)) return [raw];
  const s = h.at, out = [];
  if (a < s) out.push(dt1(MODEL, raw[2], intToAddr(a), data.slice(0, s - a)));
  if (h.tone && a <= s && end >= s + 3 && data[s - a + 1] !== OWN) out.push(dt1(MODEL, raw[2], intToAddr(s), data.slice(s - a, s - a + 3)));
  if (end > s + h.n) out.push(dt1(MODEL, raw[2], intToAddr(s + h.n), data.slice(s + h.n - a)));
  return out;
}

// ------------------------------------------------------------------ selecting a sound
const selectAt = (kind) => (kind === 'program' ? { at: programPick.at, address: programPick.address, object: 'system' } : (() => { const n = kind === 'digital' ? target.digital : kind === 'analog' ? 2 : 3; return { at: partPick[n].at, address: partPick[n].address, object: 'program' }; })());
function selectMsgs(ctx, kind, b, i) {
  const bytes = [b.msb, b.lsb, i], s = selectAt(kind);
  if (ctx?.loaded?.has(s.object)) ctx.data[s.object].set(bytes, s.at);
  return [dt1(MODEL, ctx.deviceId, intToAddr(s.address), bytes)];
}
const nowAt = (kind) => (kind === 'program' ? PROGRAM : kind === 'digital' ? digitalAt() : kind === 'analog' ? AN : KIT);
const readName = (api, kind, a, opts) => read(api, a, nameLength(kind), opts).then((d) => readText(d, 0, nameLength(kind)));
async function selectSound(api, kind, b, i) {
  const name = b.known ? b.known[i] : (await readName(api, kind, userAt(kind, b.user + i))).trimEnd();
  api.send(selectMsgs(api.ctx, kind, b, i));
  const t0 = Date.now();
  for (;;) { // the sound is there when it answers with its name
    await sleep(api.g?.demo ? 0 : 150);
    const n = await readName(api, kind, nowAt(kind), { timeout: 600, retries: 0 }).catch(() => null);
    if (n !== null && n.trimEnd() === name) return n;
    if (api.g?.demo || Date.now() - t0 > 3000) { if (n) return n; throw new Error(`The ${N} did not load ${b.label} ${b.num(i)}.`); }
  }
}
const KEEP = `To keep it, press WRITE on the ${N}.`;
/** What the program holds of its own counts when a whole set of sounds is stored together. */
const ownSounds = (d) => { PART.forEach((p, n) => d.set([MSB[PARTS[n].kind], OWN, 0], p.offset + 6)); return d; };
const userSlot = (kind, i) => { const at = BANKS[kind].findIndex((b) => !b.known && i >= b.user && i < b.user + b.count); return [at, i - BANKS[kind][at].user]; };
/** The places in a block where a value starts, so where a message may be cut. The effect block of a tone has no page: 17 bytes, then four for each value. */
function startsIn(kind, part) {
  const inside = new Set(BUILT[kind].params.flatMap((x) => range((x.nibbles || 1) - 1, (i) => x.offset + 1 + i - part.offset)));
  return new Set(range(part.size, (i) => i).filter((i) => !inside.has(i) && (part.fw !== 'efx' || i <= 17 || (i - 17) % 4 === 0)));
}
const blocksOf = Object.fromEntries(['program', 'digital', 'analog', 'kit'].map((kind) => [kind, BUILT[kind].parts.map((p) => ({
  at: p.address - BUILT[kind].parts[0].address, size: p.size, from: p.offset, starts: startsIn(kind, p),
}))]));
// storing into the user memories: the module's head says what the OS does with it
const STORE = jdxiStore({
  N, MODEL, isUser: isUserAddress, place, blocks: (kind) => blocksOf[kind], nameLength, nameOf: (kind, d) => nameOf(kind)(d),
  programs: (ctx) => range(USER.program.count, (i) => { const [b, k] = userSlot('program', i); return `${progLabel('EFGH')(i)} ${ctx?.names?.program?.get?.(`${b}:${k}`) ?? ''}`.trim(); }),
  now: async (api, i) => [
    { w: place(userAt('program', i)), d: ownSounds(await fetchParts(api, programBuilt)) },
    { w: place(userAt('digital', 2 * i)), d: await fetchParts(api, digitalBuilt, tempAt(0)) }, { w: place(userAt('digital', 2 * i + 1)), d: await fetchParts(api, digitalBuilt, tempAt(1)) },
    { w: place(userAt('analog', i)), d: await fetchParts(api, analogBuilt) }, { w: place(userAt('kit', i)), d: await fetchParts(api, kitBuilt) },
  ],
  stored: (api, i, d) => { const [b, k] = userSlot('program', i); api.g.setSlotName?.('program', b, k, nameOf('program')(d)); },
});
const slotsOf = (kind, label, built) => ({
  label,
  banks: () => BANKS[kind].map((b, i) => [i, b.label]),
  count: (bank) => BANKS[kind][bank].count,
  slotLabel: (bank, i) => BANKS[kind][bank].num(i),
  name: nameOf(kind),
  names: (bank) => BANKS[kind][bank].known ?? null,
  recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
  play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], i); return fetchParts(api, built); },
  fetchName: async (api, bank, i) => (BANKS[kind][bank].known ? BANKS[kind][bank].known[i] : readName(api, kind, userAt(kind, BANKS[kind][bank].user + i))),
  writable: (bank) => !BANKS[kind][bank].known,
  store: (bank, i, ctx, d) => STORE.slotMsgs(writeParts(built, d, ctx.deviceId, userAt(kind, BANKS[kind][bank].user + i))),
  storeQuestion: (bank, i) => `Store ${kind === 'program' ? 'the program' : 'the sound'} into ${BANKS[kind][bank].num(i)}? The next question tells the risk.${kind === 'program' ? ' The tones and the drum kit are not stored with it: use "Store all that plays now" for that.' : ''}`,
  autoNames: BANKS[kind].map((b, i) => (b.known ? -1 : i)).filter((i) => i >= 0),
  note: () => `Play selects it${kind === 'program' ? '' : ` on ${kind === 'digital' ? PARTS[target.digital].label : kind === 'analog' ? 'the Analog Synth part' : 'the Drums part'}`}; Edit also reads it. ${KEEP} Store writes the user memory from here: it asks first and tells the risk.`,
});

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  let rewrites = 0, lastWrite = -Infinity, stopped = false;
  const put = (built, to, d, name, length = 12) => {
    for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(to + p.address - built.parts[0].address + i, d[p.offset + i]);
    if (name !== undefined) for (let i = 0; i < length; i++) mem.set(to + i, name.charCodeAt(i) || 32);
  };
  const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
  // the user memories: our own start sounds, each byte worked out when it is asked for
  const empty = Object.fromEntries([['program', 'INIT PROGRAM', 16], ['digital', 'Init Tone', 12], ['analog', 'INIT TONE', 12], ['kit', 'INIT KIT', 12]].map(([kind, name, length]) => {
    const b = BUILT[kind], m = new Map();
    for (const p of b.parts) for (let i = 0; i < p.size; i++) m.set(p.address - b.parts[0].address + i, D[kind][p.offset + i]);
    for (let i = 0; i < length; i++) m.set(i, name.charCodeAt(i) || 32);
    return [kind, m];
  }));
  const userByte = (a) => { for (const [kind, u] of Object.entries(USER)) if (a >= u.at && a < u.at + u.count * u.step) return empty[kind].get((a - u.at) % u.step); return undefined; };
  const written = new Map();
  const mem = { has: (a) => written.has(a) || userByte(a) !== undefined, get: (a) => written.get(a) ?? userByte(a), set: (a, v) => { written.set(a, v); } };
  const copy = (kind, from, to) => { const b = BUILT[kind]; for (const p of b.parts) for (let i = 0; i < p.size; i++) { const o = p.address - b.parts[0].address + i; mem.set(to + o, mem.get(from + o)); } };
  put(systemBuilt, SETUP, D.system);
  const held = [null, null, null, null]; // the user program's own sounds: where they come from
  function loadTone(n) {
    const kind = PARTS[n].kind, [msb, lsb, pc] = range(3, (i) => mem.get(partPick[n].address + i));
    const b = bankOf(kind, msb, lsb);
    if (msb === MSB[kind] && lsb === OWN) { if (held[n] !== null) copy(kind, held[n], tempAt(n)); else put(BUILT[kind], tempAt(n), D[kind], `Own ${n + 1}`); return; }
    if (!b || pc >= b.count) { put(BUILT[kind], tempAt(n), D[kind], '<<No media>>'); return; }
    if (b.known) put(BUILT[kind], tempAt(n), D[kind], b.known[pc]); else copy(kind, userAt(kind, b.user + pc), tempAt(n));
  }
  function loadProgram() {
    const [msb, lsb, pc] = range(3, (i) => mem.get(programPick.address + i));
    const b = bankOf('program', msb, lsb);
    if (!b) { put(programBuilt, PROGRAM, D.program, '<<No media>>', 16); return; }
    if (b.known) { put(programBuilt, PROGRAM, D.program, b.known[pc], 16); held.fill(null); } else {
      const k = b.user + pc;
      copy('program', userAt('program', k), PROGRAM);
      [userAt('digital', 2 * k), userAt('digital', 2 * k + 1), userAt('analog', k), userAt('kit', k)].forEach((a, n) => { held[n] = a; });
    }
    PART.forEach((_p, n) => { [MSB[PARTS[n].kind], OWN, 0].forEach((v, i) => mem.set(partPick[n].address + i, v)); loadTone(n); });
  }
  loadProgram();
  const touches = (a, n, from, size) => a < from + size && a + n > from;
  return {
    mem, rewrites: () => rewrites, stopped: () => stopped,
    handle(d) {
      if (stopped) return [];
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 || (d[0] & 0xe0) === 0x80 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x0e, 0x03, 0x00, 0x00, 0x00, 0x03, 0x00, 0x01, 0xf7]];
      if (d[1] !== 0x41 || MODEL.some((m, i) => d[3 + i] !== m)) return null;
      if (d[7] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        const a = addrToInt(p.addr), n = p.data.length;
        let hit = false;
        p.data.forEach((b, i) => { if (mem.has(a + i)) { mem.set(a + i, b); hit = true; } });
        if (hit && isUserAddress(a)) { const t = performance.now(); if (t - lastWrite > 98) rewrites++; lastWrite = t; } // the OS rewrites its flash user area, once for messages that follow each other
        if (touches(a, n, programPick.address, 3)) loadProgram();
        PART.forEach((_q, i) => { if (touches(a, n, partPick[i].address, 3)) loadTone(i); });
        return [];
      }
      if (d[7] === 0x11) {
        const a = addrToInt(Array.from(d.slice(8, 12))), size = addrToInt(Array.from(d.slice(12, 16)));
        if (spansHole(a, size)) { stopped = true; return []; }
        const out = []; // block by block, gaps skipped; a block is never cut
        for (let i = 0; i < size;) { const run = []; while (i < size && mem.has(a + i) && (run.length === 0 || mem.has(a + i - 1)) && run.length < 256) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
        return out;
      }
      return [];
    },
  };
}

function describe(raw) {
  const p = parseDt1(raw, MODEL);
  if (p) { const a = addrToInt(p.addr); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${place(a) ? `: ${place(a).label}` : ''}${p.ok ? '' : ' checksum error'}`; }
  if (raw[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m) && raw[7] === 0x11) return `${N} RQ1 ${hex4(addrToInt(Array.from(raw.slice(8, 12))))} size ${addrToInt(Array.from(raw.slice(12, 16)))}`;
  return null;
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
    if (w.object && w.object !== 'system' && a === w.base && p.data.length >= nameLength(w.object)) it.name = readText(p.data, 0, nameLength(w.object));
  }
  return [...items.values()];
}

const TR = jdxiTranslator(BUILT, { PART, partPick, MSB, OWN });
// OS proof (docs/devices/roland-jdxi.md): a DT1 to 01, 02, 18 or 19 writes no flash; a whole send goes nowhere else
const syx = (built, kind) => ({
  init: () => defaults(built), params: built.params, size: built.size,
  receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
  sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts(built, d, ctx.deviceId).flatMap(withoutSelects) },
  toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(),
  fromSyx: fromSyx(built, kind), fetch: (api) => fetchParts(api, built),
});
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
// whole requests the OS answers block by block: never one that crosses the hole of a drum kit
const whole = { program: A('00 01 00 00'), digital: A('00 01 00 00'), analog: A('00 01 00 00') };
const kitAsks = (base) => [['common', base, 18], ['effect block', base + A('00 00 02 00'), 145], ['partials', base + A('00 00 10 00'), 88 * 256]];
const userBank = (i) => `User programs ${'EFGH'[i >> 6]}01-${'EFGH'[i >> 6]}64`;
const userDump = range(USER.program.count, (i) => {
  const [entry, p] = [userBank(i), progLabel('EFGH')(i)];
  return [
    { label: `Program ${p}`, bytes: ask(userAt('program', i), whole.program) },
    ...range(2, (t) => ({ label: `Digital tone ${t + 1} of ${p}`, bytes: ask(userAt('digital', 2 * i + t), whole.digital) })),
    { label: `Analog tone of ${p}`, bytes: ask(userAt('analog', i), whole.analog) },
    ...kitAsks(userAt('kit', i)).map(([what, a, size]) => ({ label: `Drum kit of ${p}: ${what}`, bytes: ask(a, size) })),
  ].map((s) => ({ ...s, entry, group: entry }));
}).flat();
const nowDump = [
  { label: 'Program', bytes: ask(PROGRAM, whole.program) }, ...range(2, (t) => ({ label: `Digital Synth ${t + 1} tone`, bytes: ask(tempAt(t), whole.digital) })),
  { label: 'Analog Synth tone', bytes: ask(AN, whole.analog) }, ...kitAsks(KIT).map(([what, a, size]) => ({ label: `Drum kit: ${what}`, bytes: ask(a, size) })),
];
const kitName = (k, i) => {
  const keys = kitBuilt.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
  return { ...byteName({ at: kitBuilt.parts[2 + i].offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Partial name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(kitBuilt, keys, d, ctx, before) };
};

const loadVocal = {
  label: 'Load vocal effect', title: 'One of the unit\'s 21 vocal effects: the unit sets the type and the settings, the editor reads them', needs: 'reply',
  run: async (api) => {
    const r = await api.form('Load vocal effect', [{ key: 'n', label: 'Vocal effect', type: 'select', value: String(VOCAL_NUMBER.read(api.data)), options: range(21, (i) => ({ value: String(i), label: String(i + 1) })) }], 'Load', 'The unit sets the vocal effect\'s type and settings.');
    if (!r) return;
    api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(VOCAL_NUMBER.address), [Number(r.n)]));
    await sleep(api.g?.demo ? 0 : 150);
    api.setData(await fetchParts(api, programBuilt));
  },
};

const def = {
  coverage: `Edits what the ${N} plays now: the program with its four parts, effects, vocal effect and arpeggio, the digital synth tones, the analog synth tone, the drum kit and the system settings. Reads the user programs for a backup. The WRITE button of the unit keeps a sound; the editor can also store into the user memory, with a question about the risk (not in the manual). Not covered: patterns and the sequencer. Checked with its own OS 1.52 in an emulator, not on hardware.`,
  unitSetup: [
    // Roland's Owner's Manual p. 14 gives these steps; the OS has the menu "System", the item "USB Drv" and the values VENDOR and GENERIC
    { name: 'USB Drv (USB Driver)', value: 'GENERIC', where: '[Menu/Write], SYSTEM, [Enter], USB Drv; [Exit] to the top screen, then power off and on', need: 'the USB port without Roland\'s driver.', more: 'VENDOR works with Roland\'s driver only. Disconnect the USB cable before you change it. The MIDI sockets need no setting.' },
  ],
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  deviceId: false, // the OS answers as device 17 (10h) only and has no setting for it
  minGap: 20, // the unit itself leaves 20 ms between the blocks it sends
  // the unit loads a sound when its three bytes arrive
  gapAfter: (raw) => {
    const p = raw[1] === 0x41 && raw[7] === 0x12 ? parseDt1(raw, MODEL) : null;
    const a = p?.ok ? addrToInt(p.addr) : null;
    if (a === null) return 0;
    if (a < programPick.address + 3 && a + p.data.length > programPick.address) return 300;
    return partPick.some((q) => a < q.address + 3 && a + p.data.length > q.address) || (a <= VOCAL_NUMBER.address && a + p.data.length > VOCAL_NUMBER.address) ? 100 : 0;
  },
  speedTest: { target: { object: 'program', label: 'Program' } },
  describe, simulate, libraryItems, skipOnSend, beforeWrite: STORE.beforeWrite, afterSend: STORE.afterSend,
  tidySend: (msgs) => msgs.filter((m) => !skipOnSend(m)).flatMap(withoutSelects),
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x0e && raw[7] === 0x03,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m),
  isRequest: (raw) => raw?.[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m) && raw[7] === 0x11,
  fullDump: ['Setup', 'System', ...nowDump.map((s) => ({ ...s, entry: 'What plays now', group: 'What plays now' })), ...userDump],
  objects: [
    {
      key: 'program', page: 'Program', icon: '▦', label: 'Program', autoLoad: true, ...syx(programBuilt, 'program'),
      setName: (d, name) => byteName({ at: 0, length: 16 }).set(d, name), toCommon: (d) => TR.programToCommon(d), fromCommon: (c, base) => TR.programFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, ...range(4, (n) => ({ key: `p${n}`, label: PARTS[n].label })), { key: 'fx', label: 'Effects' }, { key: 'vocal', label: 'Vocal effect' }, { key: 'arp', label: 'Arpeggio' }],
      cols: 3, name: nameOf('program'), nameField: nameFieldOf(programBuilt, 16),
      groupInfo: { 'Scale tune': { note: 'The notes are locked until the type is CUSTOM.' } },
      layout: cardOrder(programBuilt, ['Program', 'Part', 'Keyboard', 'Offsets', 'Effect 1', 'Effect 2', 'Delay', 'Reverb']),
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 4, section: (i) => `p${i}`, partLabel: (i) => PARTS[i].label,
        columns: [
          { label: 'Receive', params: ['Switch'], role: 'on' }, { label: 'Channel', params: ['Receive Channel'], role: 'channel' },
          { label: 'Tone', params: ['Tone Bank', 'Tone Number'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] },
          { label: 'Key range', params: ['Keyboard Range Lower', 'Keyboard Range Upper'] },
        ],
        note: `The ${N} plays its four parts at once: two digital synths, the analog synth and the drums. ${KEEP}`,
      },
      note: `The program that plays now: its parts, effects, vocal effect and arpeggio. The tones of the parts have their own pages. ${KEEP}`,
      slots: slotsOf('program', 'Programs', programBuilt), actions: [loadVocal, STORE.storeNow, STORE.putBack],
    },
    {
      key: 'digital', page: 'Digital synth', icon: '◆', label: 'Digital synth tone', autoLoad: true, ...syx(digitalBuilt, 'digital'),
      setName: (d, name) => byteName({ at: 0, length: 12 }).set(d, name), toCommon: (d) => TR.digitalToCommon(d), fromCommon: (c, base) => TR.digitalFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, ...range(3, (n) => ({ key: `t${n}`, label: `Partial ${n + 1}` }))],
      cols: 3, groupInfo: SYNTH_ENV, layout: cardOrder(digitalBuilt, ['Tone', 'Partials', 'Voice', 'Modify', 'Oscillator', 'Filter', 'Amplifier', 'LFO', 'Modulation LFO']),
      name: nameOf('digital'), nameField: nameFieldOf(digitalBuilt, 12),
      target: { label: 'Edit', title: 'The part whose tone you edit', options: () => range(2, (p) => [String(p), PARTS[p].label]), value: () => String(target.digital), set: (v) => { target.digital = Number(v); } },
      note: `Edits the tone a digital synth part plays, heard at once: three partials, each an oscillator, filter, amplifier and two LFOs. ${KEEP}`,
      slots: slotsOf('digital', 'Digital synth tones', digitalBuilt),
    },
    {
      key: 'analog', page: 'Analog synth', icon: '◇', label: 'Analog synth tone', ...syx(analogBuilt, 'analog'),
      setName: (d, name) => byteName({ at: 0, length: 12 }).set(d, name), toCommon: (d) => TR.analogToCommon(d), fromCommon: (c, base) => TR.analogFromCommon(c, base),
      sections: [{ key: 'common', label: 'Tone' }], cols: 3, groupInfo: SYNTH_ENV, layout: cardOrder(analogBuilt, ['Common', 'Oscillator', 'Filter', 'Amplifier', 'LFO']),
      name: nameOf('analog'), nameField: nameFieldOf(analogBuilt, 12),
      note: `Edits the tone of the analog synth part, heard at once. ${KEEP}`,
      slots: slotsOf('analog', 'Analog synth tones', analogBuilt),
    },
    {
      key: 'kit', page: 'Drum kit', icon: '▤', label: 'Drum kit', ...syx(kitBuilt, 'kit'),
      setName: (d, name) => byteName({ at: 0, length: 12 }).set(d, name), toCommon: (d) => TR.kitToCommon(d), fromCommon: (c, base) => TR.kitFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, ...KEYS.map((k) => ({ key: `k${k}`, label: keyLabel(k) }))], sectionLabel: 'Key',
      cols: 3, groupInfo: DRUM_ENV, layout: cardOrder(kitBuilt, ['Kit', 'Partial', 'Wave 1', 'Wave 2', 'Wave 3', 'Wave 4', 'Pitch envelope', 'Filter', 'Amplifier']),
      name: nameOf('kit'), nameField: [nameFieldOf(kitBuilt, 12), ...KEYS.map(kitName)],
      note: `Edits the drum kit of the Drums part, one key at a time, with up to four waves on each key. The keys from 36 to 61 are the ones named above the unit's keyboard. ${KEEP}`,
      slots: slotsOf('kit', 'Drum kits', kitBuilt),
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx(systemBuilt, 'system'), cols: 3,
      sections: [{ key: 'system', label: 'System' }, { key: 'setup', label: 'Setup' }],
      note: `Counts until the ${N} is switched off, unless you write the system on the unit. Program Number selects the program.`,
    },
  ],
  requests: [
    { label: 'Setup', bytes: ask(SETUP, 59) }, { label: 'System', bytes: ask(SYSTEM, 43) }, ...nowDump,
  ],
  templates: [],
};
TR.attach(def);

export default def;
export const _test = { BUILT, BANKS, PART, PARTS, USER, KEYS, MSB, OWN, defaults, place, target, tempAt, userAt, selectMsgs, writeParts, skipOnSend, spansHole, isUserAddress, programPick, partPick, KIT_HOLE, withoutSelects, kitBase, SETUP, SYSTEM, PROGRAM, scaleNotes, HELD, VOCAL_NUMBER, STORE, blocksOf };
