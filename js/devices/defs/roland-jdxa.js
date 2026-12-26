// Roland JD-XA: program (16 parts, effects, vocoder, arpeggio, controllers, triggers), analog synth tone, digital synth tone, system.
// Every byte comes from the unit's own OS 1.55 (roland-jdxa-fw.js); the OS was run in an emulator against this editor's messages.
// docs/devices/roland-jdxa.md
//
// What the OS showed and this file relies on:
//   - a DT1 into the temporary program (18), the temporary tones (19, 1A), the setup (01) and the system (02) changes RAM only;
//   - the stored programs (30, 31) and their tones (60 - 67 digital, 70 - 77 analog: four of each to a program) answer requests.
//     A DT1 there changes the OS's copy and no flash write follows: nothing shows that the unit keeps it, so this editor never
//     sends one and leaves them out of files it sends;
//   - a request or a write at 40 00 00 00 - 41 7F 7F 7F ends in an endless loop of the OS (0C1BE5D8): never built, held back in files;
//   - a request (RQ1) for more than 256 bytes at 17 00 00 00 or 20 00 00 00 - 27 00 00 00 (areas outside Roland's document) gets one
//     oversized answer, and after it the OS answers no request: the editor asks only at the addresses of its own blocks;
//   - the three bytes bank MSB, bank LSB, program of the setup block load a program when they arrive. A part has three such bytes too
//     (reserved in Roland's document): the OS loads a tone when they arrive, also with the same values, and what was edited is lost.
//     No message of this editor carries a part's three bytes.

import { readText, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { snBlocks, withNow } from './roland-sn-blocks.js';
import * as FW from './roland-jdxa-fw.js';
import { jdxaTranslator } from './roland-jdxa-translate.js';

const N = 'JD-XA';
export const MODEL = [0x00, 0x00, 0x00, 0x0f];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const two = (n) => String(n).padStart(2, '0');
const num3 = (n) => String(n).padStart(3, '0');
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const noteName = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;

// ------------------------------------------------------------------ addresses
const [SETUP, SYSTEM, PROGRAM] = [A('01 00 00 00'), A('02 00 00 00'), A('18 00 00 00')];
const PART_STEP = A('00 20 00 00'), BLOCK = A('00 00 01 00'), AREA = A('00 01 00 00');
const TONE_AT = { analog: A('19 00 00 00') + A('00 02 00 00'), digital: A('1A 00 00 00') + A('00 01 00 00') };
const toneAt = (kind, n) => TONE_AT[kind] + n * PART_STEP;
const PARTS = [
  ...range(4, (i) => ({ kind: 'analog', label: `Analog Part ${i + 1}` })), ...range(4, (i) => ({ kind: 'digital', label: `Digital Part ${i + 1}` })),
  ...range(8, (i) => ({ kind: 'ctrl', label: `MIDI Control Part ${i + 1}` })),
];
const USER = { at: A('30 00 00 00'), step: AREA, count: 256 }; // the stored programs INT:A01 - P16
const userAt = (i) => USER.at + i * USER.step;
// the tones of the stored programs: program i holds the tones 4i to 4i + 3 of each kind, in the order of its parts
const STORED = { analog: { at: A('70 00 00 00'), step: AREA, count: 1024 }, digital: { at: A('60 00 00 00'), step: AREA, count: 1024 } };
const storedTone = (kind, i, n = 0) => STORED[kind].at + (4 * i + n) * STORED[kind].step;
const storedKind = (a) => Object.keys(STORED).find((k) => a >= STORED[k].at && a < STORED[k].at + STORED[k].count * STORED[k].step) ?? null;
// 40 00 00 00 - 41 7F 7F 7F: a request or a write there ends in an endless loop of the OS (0C1BE5D8); the unit is dead until it is switched off
const isHaltArea = (a) => { const top = a >> 21; return top === 0x40 || top === 0x41; };
// outside Roland's document; a request of more than 256 bytes there stops the OS's answers
const isUnsafeArea = (a) => { const top = a >> 21; return top === 0x17 || (top >= 0x20 && top <= 0x27); };

// ------------------------------------------------------------------ programs (bank select MSB 85) as Roland's document lists them
const MSB = 85;
const progLabel = (i) => `${'ABCDEFGHIJKLMNOP'[(i >> 4) & 15]}${two((i & 15) + 1)}`;
const BANKS = [
  { lsb: 0, label: 'Internal A01-H16', user: 0 }, { lsb: 1, label: 'Internal I01-P16', user: 128 },
  { lsb: 32, label: 'USB memory A01-H16', usb: 0 }, { lsb: 33, label: 'USB memory I01-P16', usb: 128 },
].map((b) => ({ ...b, kind: 'program', msb: MSB, count: 128, num: (i) => progLabel((b.user ?? b.usb) + i) }));
const INTERNAL = BANKS.filter((b) => b.user !== undefined);
const bankOf = (msb, lsb) => (msb === MSB ? BANKS.find((b) => b.lsb === lsb) : undefined);
const soundName = (b, i, ctx) => ctx?.names?.program?.get(`${BANKS.indexOf(b)}:${i}`) || '';
const programPicker = {
  banks: () => BANKS.map((b) => [b.msb * 128 + b.lsb, b.label]),
  programs: (msb, lsb, now, ctx) => {
    const b = bankOf(msb, lsb);
    return withNow(b ? range(b.count, (i) => [i, `${b.num(i)} ${soundName(b, i, ctx)}`.trim()]) : [], now, (v) => num3(v + 1));
  },
};

// ------------------------------------------------------------------ cards: the OS's names sorted on the page
const strip = (re) => (name) => name.replace(re, '');
const first = (rules) => (name, o) => { for (const [re, card, label] of rules) if (re.test(name)) return [typeof card === 'function' ? card(name, o) : card, label ? label(name) : name]; return undefined; };
const CARDS = {
  setup: first([[/^Program /, 'Program'], [/./, 'Keyboard']]),
  system: first([[/^Master|^Tone Remain/, 'Master'], [/^CV/, (n) => `CV/Gate ${/ (\d) /.exec(n)[1]}`, strip(/^CV(\/Gate)? \d /)], [/Source$/, 'Control'], [/./, 'MIDI']]),
  mastereq: first([[/./, 'Master EQ', strip(/^EQ /)]]),
  micfx: first([[/^Reverb/, 'Mic reverb', strip(/^Reverb /)], [/./, 'Mic noise suppressor', strip(/^NS /)]]),
  sysctl: first([[/^Transmit/, 'MIDI'], [/^Keyboard|^Aftertouch|^Knob/, 'Keyboard and knobs'], [/^(Pedal|Wheel) \d|Hold Pedal/, (n) => (/^Wheel/.test(n) ? 'Wheels' : 'Pedals')]]),
  program: first([
    [/^Voice Reserve/, 'Voice reserve', (n) => n.replace(/^Voice Reserve /, 'Part ')],
    [/^Tone Control \d Source$/, 'Tone control', strip(/^Tone /)], [/^Mic /, 'Mic', strip(/^Mic /)], [/^Poly Stack/, 'Poly stack', strip(/^Poly Stack /)], [/^CV\/Gate/, 'CV/Gate'], [/./, 'Program'],
  ]),
  reverb: first([[/./, 'Reverb', (n) => (n === 'Reverb Type' ? n : n.replace(/^Reverb /, ''))]]),
  delay: first([[/./, 'Delay', strip(/^Delay (?!Level)/)]]), // "Delay Level" stays: the delay itself has a Level too
  vocoder: first([[/./, 'Vocoder', strip(/^Vocoder /)]]),
  tfx: first([[/./, 'TFX', (n) => (n === 'TFX Type' ? n : n.replace(/^TFX /, ''))]]),
  lock: first([[/./, 'Part']]),
  part: first([
    [/^Receive (Channel)$/, 'Part'], [/^Receive /, 'Receive', strip(/^Receive /)], [/Scale Tune/, 'Scale tune', strip(/^Part Scale Tune (for )?/)],
    [/Offset$|Vibrato/, 'Offsets', strip(/^Part /)], [/^Velocity (Range|Fade)/, 'Velocity range', strip(/^Velocity /)], [/./, 'Part', strip(/^Part /)],
  ]),
  parteq: first([[/./, 'Part EQ', strip(/^EQ /)]]),
  zone: first([[/./, 'Keyboard']]),
  ctl: first([[/^(Pedal|Wheel) \d/, 'Pedals and wheels'], [/./, 'Switches']]),
  arp: first([[/./, 'Arpeggio', strip(/^Arpeggio /)]]),
  arpnote: first([[/./, 'Note']]),
  midictl: first([[/./, 'MIDI CTRL assigns']]),
  trigger: first([[/./, 'Trigger']]),
  acommon: first([[/^Matrix Control (\d)/, (n) => `Matrix control ${n[15]}`, strip(/^Matrix Control \d /)], [/^Portamento|^Unison|^Legato/, 'Voice'], [/./, 'Tone', strip(/^Tone (?=MFX)/)]]),
  apartial: first([
    [/^LFO3/, 'Mod LFO', strip(/^LFO3 /)], [/^LFO(\d)/, (n) => `LFO ${n[3]}`, strip(/^LFO\d /)], [/^LFO Select/, 'Oscillators'], [/^OSC(\d) /, (n) => `Oscillator ${n[3]}`, strip(/^OSC\d /)],
    [/^OSC /, 'Oscillators', strip(/^OSC /)], [/^AUX/, 'AUX', strip(/^AUX /)], [/^Filter/, 'Filter', strip(/^Filter /)], [/^AMP/, 'Amplifier', strip(/^AMP /)],
  ]),
  amfx: first([[/./, 'MFX', (n) => (n === 'MFX Type' ? n : n.replace(/^MFX /, ''))]]),
  dcommon: first([
    [/^Partial\d|^RING/, 'Partials'], [/^Portamento|^Mono|^Legato|^Unison/, 'Voice'], [/^Phrase/, 'Phrase', strip(/^Phrase /)], [/./, 'Tone', strip(/^Tone (?=Level|MFX)/)],
  ]),
  modify: first([[/./, 'Modify']]),
  partial: first([
    [/^Modulation LFO/, 'Modulation LFO', strip(/^Modulation LFO /)], [/^LFO/, 'LFO', strip(/^LFO /)], [/^OSC|^Wave|^Super Saw/, 'Oscillator', strip(/^OSC /)],
    [/^FILTER|^HPF|^Cutoff/, 'Filter', strip(/^FILTER /)], [/^AMP|^Level After/, 'Amplifier', strip(/^AMP /)],
  ]),
};
CARDS.dmfx = CARDS.amfx;
const { build, defaults: firstValues, soundPicker, writeParts, lay, nameFieldOf, cardOrder } = snBlocks({ sysex: MODEL, fw: FW, cards: CARDS });

// ------------------------------------------------------------------ objects
const target = { analog: 0, digital: 0 }; // the part whose tone is edited
const P = (s) => PROGRAM + A(s);
const programBuilt = build([
  { fw: 'program', key: 'c', address: PROGRAM, section: 'common' },
  { fw: 'prog2', key: 'c2', address: P('00 00 01 00'), section: 'common', raw: true }, // a block the OS keeps and names nowhere
  { fw: 'reverb', key: 'rv', address: P('00 00 02 00'), section: 'fx', fx: 'reverb' },
  { fw: 'delay', key: 'dl', address: P('00 00 03 00'), section: 'fx', named: FW.FX.delay[0].p },
  { fw: 'vocoder', key: 'vc', address: P('00 00 04 00'), section: 'fx', named: FW.FX.vocoder[0].p },
  ...range(2, (n) => ({ fw: 'tfx', key: `x${n}`, address: P('00 00 05 00') + n * BLOCK, section: 'fx', group: `TFX ${n + 1}`, fx: 'tfx' })),
  // 16 parts: 4 analog, 4 digital, 8 that play other instruments (MIDI control). Phase Lock and the EQ belong to the first eight.
  ...range(16, (n) => ({ fw: 'lock', key: `l${n}`, address: P('00 00 10 00') + n * BLOCK, section: `p${n}`, raw: n > 7 })),
  ...range(16, (n) => ({ fw: 'part', key: `p${n}`, address: P('00 00 20 00') + n * BLOCK, section: `p${n}` })),
  ...range(16, (n) => ({ fw: 'parteq', key: `q${n}`, address: P('00 00 30 00') + n * BLOCK, section: `p${n}`, raw: n > 7 })),
  ...range(16, (n) => ({ fw: 'zone', key: `z${n}`, address: P('00 00 40 00') + n * BLOCK, section: `p${n}` })),
  { fw: 'ctl', key: 'k', address: P('00 00 50 00'), section: 'ctl' },
  { fw: 'arp', key: 'a', address: P('00 00 60 00'), section: 'arp' },
  ...range(16, (n) => ({ fw: 'arpnote', key: `n${n}`, address: P('00 00 61 00') + n * BLOCK, section: 'arp', group: `Note ${n + 1}` })),
  ...range(50, (n) => ({ fw: 'midictl', key: `m${n}`, address: P('00 00 71 00') + n * 16, section: 'ctl', label: () => `Controller ${n + 1}` })),
  ...range(16, (n) => ({ fw: 'trigger', key: `g${n}`, address: P('00 00 78 00') + n * 16, section: 'trig', group: `Trigger ${n + 1}` })),
]);
const PART = programBuilt.parts.filter((p) => p.fw === 'part');
const TONE_BYTES = 6; // a part's bank MSB, bank LSB and program: see the head of this file
const A0 = toneAt('analog', 0), D0 = toneAt('digital', 0);
const analogBuilt = build([
  { fw: 'acommon', key: 'c', address: A0, section: 'common' }, { fw: 'apartial', key: 's', address: A0 + BLOCK, section: 'synth' },
  { fw: 'amfx', key: 'x', address: A0 + 2 * BLOCK, section: 'mfx', fx: 'mfx' },
], (a) => a - A0 + toneAt('analog', target.analog));
const digitalBuilt = build([
  { fw: 'dcommon', key: 'c', address: D0, section: 'common' }, { fw: 'dmfx', key: 'x', address: D0 + 2 * BLOCK, section: 'mfx', fx: 'mfx' },
  ...range(3, (n) => ({ fw: 'partial', key: `t${n}`, address: D0 + A('00 00 20 00') + n * BLOCK, section: `t${n}` })),
  { fw: 'modify', key: 'm', address: D0 + A('00 00 50 00'), section: 'common', named: FW.MODIFY },
], (a) => a - D0 + toneAt('digital', target.digital));
const systemBuilt = build([
  { fw: 'setup', key: 's', address: SETUP, section: 'setup' }, { fw: 'system', key: 'y', address: SYSTEM, section: 'system' },
  { fw: 'mastereq', key: 'q', address: SYSTEM + BLOCK, section: 'eq' }, { fw: 'micfx', key: 'f', address: SYSTEM + 2 * BLOCK, section: 'eq' },
  { fw: 'sysctl', key: 'k', address: SYSTEM + 3 * BLOCK, section: 'ctl' },
]);
const programPick = soundPicker(systemBuilt, systemBuilt.parts[0], 4, ['Program Bank', 'Program Number'], programPicker);
const BUILT = { program: programBuilt, analog: analogBuilt, digital: digitalBuilt, system: systemBuilt };

// what the fw rows cannot say by themselves
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const from1 = (v) => String(v + 1);
const cc = (v) => `CC${two(v)}`;
// where the OS prints the bare number, the display of Roland's documents (true: as a list)
const DOC = [
  [/^part$/, /^Part Pitch Bend Range$/, (v) => (v === 25 ? 'TONE' : String(v))], [/^part$/, /^Part Portamento Time$/, (v) => (v === 128 ? 'TONE' : String(v))],
  [/^part$/, /^Velocity Curve Type$/, (v) => (v ? String(v) : 'OFF'), true], [/^program$/, /^Poly Stack Part$/, from1, true], [/^(sysctl)$/, /^Keyboard Velocity$/, (v) => (v ? String(v) : 'REAL')], [/^arp$/, /^Arpeggio Velocity$/, (v) => (v ? String(v) : 'REAL')],
  [/^arpnote$/, /^Step\d+ Data$/, (v) => (v === 0 ? 'OFF' : v === 128 ? 'TIE' : String(v))], [/^arpnote$/, /^Original Note$/, (v) => (v === 128 ? '---' : noteName(v))],
  [/^trigger$/, /^Bank Select MSB$/, (v) => (v === 128 ? 'OFF' : String(v))], [/^trigger$/, /^Program Number$/, (v) => String(v), true], // a program change for other gear: a list, as every program choice
  [/^trigger$/, /^CC Number$/, (v) => cc(v < 31 ? v + 1 : v + 2), true], [/^trigger$/, /^Note Number$/, noteName],
  [/^(system|program)$/, /^CV\/Gate \d Control Channel$/, (v) => (v === 16 ? 'OFF' : String(v + 1)), true], // the OS's text counts from 0
  [/^midictl$/, /^Knob Assign$/, cc, true], [/^zone$/, /^Keyboard Range (Lower|Upper)$/, noteName],
  // the unit's screen names these LPF2 to LPF4, as Roland's document does; the OS's parameter text says LPF_J, LPF_M, LPF_P
  [/^partial$/, /^FILTER Mode$/, (v) => ['BYPASS', 'LPF1', 'HPF', 'BPF', 'PKG', 'LPF2', 'LPF3', 'LPF4'][v], true],
];
// channels and parts: a list, with the OS's own texts
const AS_LIST = [[/^part$/, /^Receive Channel$/], [/^system$/, /^Program Control Channel$/], [/^program$/, /^(Solo|Current) Part$/]];
const PCM = [[0, 'OFF'], ...FW.WAVES.pcm.map((s, i) => [i + 1, `${num3(i + 1)} ${s}`])];
for (const built of Object.values(BUILT)) {
  for (const p of [...built.params]) {
    // a part's three tone bytes and the values the OS gives one setting only: kept as they are, no control
    const rel = p.block === 'part' ? p.offset - PART.find((x) => x.key === p.key.split('_')[0]).offset : -1;
    if ((rel >= TONE_BYTES && rel < TONE_BYTES + 3) || (p.min === p.max && p.kind !== 'char' && p.fxSlot === undefined)) { built.params.splice(built.params.indexOf(p), 1); built.fixed.push([p.offset, p.nibbles || 1, p.default + (p.bias || 0)]); }
  }
  for (const p of built.params) {
    if (p.block === 'partial' && p.plain === 'Wave Number') Object.assign(p, { max: FW.WAVES.pcm.length, format: undefined, dynamic: (d) => ({ options: withNow(PCM, p.read(d)) }), help: 'Plays when the oscillator wave is PCM.' });
    if (p.block === 'program' && p.plain === 'Program Tempo') p.format = (v) => (v / 100).toFixed(2); // the OS's text is the bare number
    if (p.block === 'tfx' && p.fxSlot !== undefined) { const dyn = p.dynamic; p.dynamic = (d, c) => { const x = dyn(d, c); return x.label === 'Resonancee' ? { ...x, label: 'Resonance' } : x; }; } // the OS's spelling
    if (p.block === 'part' && p.plain === 'Part Switch') p.help = 'Reserved in Roland\'s MIDI document; the unit\'s OS names and keeps it.';
    if (p.block === 'part' && /^Receive Src\d$/.test(p.plain)) p.help = 'Reserved in Roland\'s MIDI document; the unit\'s OS names and keeps it.';
    if (p.plain === 'Tone Category') { const list = FW.CATEGORIES.map((s, i) => [i, s]); Object.assign(p, { options: list, format: undefined, dynamic: (d) => ({ options: withNow(list, p.read(d)) }) }); }
    if (p.block === 'lock') p.help = 'Not in Roland\'s MIDI document; the unit\'s OS names and keeps it.';
    if (p.block === 'midictl') p.help = 'A controller number the panel sends with MIDI CTRL on.';
    if (p.block === 'trigger') p.help = undefined; // what a trigger button sends, not what the part receives
    if (AS_LIST.some(([block, name]) => block.test(p.block) && name.test(p.plain))) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, p.format(p.min + i)]), format: undefined });
    const doc = DOC.find(([block, name]) => block.test(p.block) && name.test(p.plain));
    if (doc) { if (doc[3]) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, doc[2](p.min + i)]), format: undefined }); else Object.assign(p, { format: doc[2], options: undefined }); }
  }
}
const named = (built, section, plain) => built.params.find((p) => p.section === section && p.plain === plain);
const put = (d, p, v) => writeParam(d, { nibbles: p.nibbles, offset: p.offset, bias: p.bias }, v);
// a scale tune type other than CUSTOM sets the twelve notes, in the editor as in the OS (which does it when the type or the key arrives)
const scaleNotes = (type, key) => {
  const base = FW.SCALES[type - 1], turned = base.map((_v, i) => base[(i + 12 - key) % 12]);
  return type === 8 ? turned : turned.map((v) => v - turned[9]); // ARABIC turns only; the others keep A where it is
};
for (let n = 0; n < 16; n++) {
  const [type, key] = ['Type', 'Key'].map((x) => named(programBuilt, `p${n}`, `Part Scale Tune ${x}`));
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((x) => named(programBuilt, `p${n}`, `Part Scale Tune for ${x}`));
  const after = (d) => { const t = type.read(d); if (t) scaleNotes(t, key.read(d)).forEach((v, i) => put(d, notes[i], v)); };
  for (const p of [type, key]) Object.assign(p, { after, relayout: true });
  type.help = 'A type other than CUSTOM sets the twelve notes.';
  for (const p of notes) Object.assign(p, { dynamic: (d) => (type.read(d) ? { readOnly: true } : {}), help: 'Set the type to CUSTOM to change the notes.' });
}
const END_STEP = named(programBuilt, 'arp', 'End Step');
const defaults = (built) => {
  const d = firstValues(built);
  if (built === programBuilt) PART.forEach((p, n) => { d[p.offset] = n; d.set([PARTS[n].kind === 'analog' ? 94 : 95, 127, 0], p.offset + TONE_BYTES); }); // the unit's channels: 1 to 16
  if (built === systemBuilt) d.set([MSB, 0, 0], programPick.at);
  return d;
};

// ------------------------------------------------------------------ envelopes and steps
const adsrOf = (pre) => (ps) => {
  const k = ['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time'].map((l) => ps.find((p) => p.label === `${pre}${l}`)?.key);
  return k.some((x) => !x) ? false : { keys: { attack: k[0], decay: k[1], sustain: k[2], release: k[3] } };
};
const SYNTH_ENV = { Filter: { envelope: adsrOf('Env ') }, Amplifier: { envelope: adsrOf('Env ') } };
const ARP_NOTE = { note: 'One of the arpeggio\'s 16 notes. Each step: OFF, a velocity (1 to 127) or TIE, which holds the note before.', steps: { lanes: { Data: 'Velocity' }, end: (d) => END_STEP.read(d) } };
const PROGRAM_INFO = Object.fromEntries(range(16, (n) => [`Note ${n + 1}`, ARP_NOTE]));

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
/** Block by block, each by its own address and size. */
async function fetchParts(api, built, base) {
  const out = defaults(built);
  for (const part of built.parts) out.set(await read(api, base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address, part.size), part.offset);
  return out;
}
const isStoredProgram = (a) => a >= USER.at && a < userAt(USER.count);
const isUserAddress = (a) => isStoredProgram(a) || storedKind(a) !== null;
/** Where a stored address lies in what plays now: a stored program in the program, a stored tone in the tone of the first part of its kind. */
const home = (a) => { if (isStoredProgram(a)) return PROGRAM + ((a - USER.at) % USER.step); const k = storedKind(a); return k ? toneAt(k, 0) + ((a - STORED[k].at) % STORED[k].step) : null; };
/** The object an address belongs to and where that object starts. */
function place(a) {
  const top = a >> 21;
  if (top === 1 || top === 2) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
  if (a >= PROGRAM && a < PROGRAM + AREA) return { object: 'program', base: PROGRAM, key: 'program', label: 'Program' };
  for (const kind of ['analog', 'digital']) for (let n = 0; n < 4; n++) if (a >= toneAt(kind, n) && a < toneAt(kind, n) + AREA) return { object: kind, base: toneAt(kind, n), key: `${kind}${n}`, label: `${PARTS[kind === 'analog' ? n : 4 + n].label}: tone` };
  if (isStoredProgram(a)) { const i = Math.floor((a - USER.at) / USER.step); return { object: 'program', base: userAt(i), key: `u${i}`, user: true, label: `Stored program ${progLabel(i)}` }; }
  const k = storedKind(a);
  if (k) { const i = Math.floor((a - STORED[k].at) / STORED[k].step); return { object: k, base: STORED[k].at + i * STORED[k].step, key: `u${k}${i}`, user: true, label: `Stored program ${progLabel(i >> 2)}: ${PARTS[(k === 'analog' ? 0 : 4) + (i & 3)].label} tone` }; }
  return null;
}
const nameOf = (d) => readText(d, 0, 12);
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
// the bytes that load something when they arrive: the program of the setup block, the tone of each part
const HELD = [{ at: SETUP + 4, n: 3 }, ...PART.map((p) => ({ at: p.address + TONE_BYTES, n: 3, part: true }))];
const heldBy = (a, n) => HELD.find((x) => a < x.at + x.n && a + n > x.at);
/** Why a message of a file must not go to the unit, or null. */
function skipOnSend(m) {
  const raw = Uint8Array.from(m);
  if (raw[0] !== 0xf0 || raw[1] !== 0x41 || MODEL.some((x, i) => raw[3 + i] !== x)) return null;
  if (isDamaged(raw, MODEL)) return DAMAGED;
  const a = addrToInt(Array.from(raw.slice(8, 12)));
  if (isHaltArea(a)) return `an address that stops the ${N} until it is switched off and on`;
  if (raw[7] === 0x12 && isUserAddress(a)) return `a stored program or one of its tones: the editor writes to what plays now only. Load it into the editor, send it and press WRITE on the ${N}`;
  if (raw[7] === 0x12 && !place(a)) return 'an address this editor does not know';
  const h = raw[7] === 0x12 ? heldBy(a, raw.length - 14) : null; // (a longer message goes without them: withoutSelects)
  if (h?.part && a >= h.at && a + raw.length - 14 <= h.at + h.n) return `a part's tone bytes: the ${N} loads a tone when they arrive`;
  if (raw[7] === 0x11 && (isUnsafeArea(a) || !place(a))) return `a request outside the ${N}'s documented memory`;
  return null;
}
/** A DT1 without the bytes that load something: the pieces before and after them. The three bytes of the setup's program go alone only. */
function withoutSelects(raw) {
  const p = parseDt1(Uint8Array.from(raw), MODEL);
  if (!p?.ok) return [raw];
  const a = addrToInt(p.addr), data = Array.from(p.data), end = a + data.length;
  const h = heldBy(a, data.length);
  if (!h || (!h.part && a === h.at && data.length === h.n)) return [raw];
  const out = [];
  if (a < h.at) out.push(dt1(MODEL, raw[2], intToAddr(a), data.slice(0, h.at - a)));
  if (end > h.at + h.n) out.push(dt1(MODEL, raw[2], intToAddr(h.at + h.n), data.slice(h.at + h.n - a)));
  return out;
}

// ------------------------------------------------------------------ selecting a program
function selectMsgs(ctx, b, i) {
  const bytes = [b.msb, b.lsb, i];
  if (ctx?.loaded?.has('system')) ctx.data.system.set(bytes, programPick.at);
  return [dt1(MODEL, ctx.deviceId, intToAddr(programPick.address), bytes)];
}
const readName = (api, a, opts) => read(api, a, 12, opts).then(nameOf);
async function selectSound(api, b, i) {
  const name = (await readName(api, userAt(b.user + i))).trimEnd();
  api.send(selectMsgs(api.ctx, b, i));
  const t0 = Date.now();
  for (;;) { // the program is there when it answers with its name
    await sleep(api.g?.demo ? 0 : 150);
    const n = await readName(api, PROGRAM, { timeout: 600, retries: 0 }).catch(() => null);
    if (n !== null && n.trimEnd() === name) return n;
    if (api.g?.demo || Date.now() - t0 > 4000) { if (n) return n; throw new Error(`The ${N} did not load ${b.label} ${b.num(i)}.`); }
  }
}
const KEEP = `To keep it, press WRITE on the ${N}: the editor writes to what plays now, never into the unit's memory.`;
const slots = {
  label: 'Programs',
  banks: () => INTERNAL.map((b, i) => [i, b.label]),
  count: () => 128,
  slotLabel: (bank, i) => INTERNAL[bank].num(i),
  name: nameOf,
  names: () => null,
  recall: (bank, i, ctx) => selectMsgs(ctx, INTERNAL[bank], i),
  play: async (api, bank, i) => { try { await selectSound(api, INTERNAL[bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => { await selectSound(api, INTERNAL[bank], i); return fetchParts(api, programBuilt); },
  fetchName: async (api, bank, i) => readName(api, userAt(INTERNAL[bank].user + i)),
  writable: () => false,
  autoNames: INTERNAL.map((_b, i) => i),
  note: () => `Play selects the program on the unit; Edit also reads it. Its eight tones are on the tone pages. ${KEEP}`,
};

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  let userWrites = 0, stopped = false, halted = false, playing = null;
  const starts = new Set(); // where the blocks start: an answer never runs from one block into the next
  const wide = new Map(); // each byte of a value of several bytes -> where the value starts
  const mem = new Map();
  const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
  const put = (built, to, d, name) => {
    for (const p of built.parts) {
      const at = to + p.address - built.parts[0].address; starts.add(at);
      for (let i = 0; i < p.size; i++) mem.set(at + i, d[p.offset + i]);
      for (const [o, n] of FW.BLOCKS[p.fw]) for (let i = 0; i < n && n > 1; i++) wide.set(at + o + i, at + o);
    }
    if (name !== undefined) for (let i = 0; i < 12; i++) mem.set(to + i, name.charCodeAt(i) || 32);
  };
  // our own start sounds; a stored program is worked out when it is asked for
  const stored = new Map();
  const empty = new Map(); // by the address in what plays now (home)
  for (const [built, at, d, name] of [[programBuilt, PROGRAM, D.program, 'INIT PROGRAM'], [analogBuilt, toneAt('analog', 0), D.analog, 'INIT TONE'], [digitalBuilt, toneAt('digital', 0), D.digital, 'INIT TONE']]) {
    for (const p of built.parts) for (let i = 0; i < p.size; i++) empty.set(at + p.address - built.parts[0].address + i, d[p.offset + i]);
    for (let i = 0; i < 12; i++) empty.set(at + i, name.charCodeAt(i) || 32);
  }
  const userByte = (a) => { const h = home(a); return h === null ? undefined : stored.get(a) ?? empty.get(h); };
  const has = (a) => mem.has(a) || userByte(a) !== undefined;
  const get = (a) => mem.get(a) ?? userByte(a);
  const isStart = (a) => starts.has(a) || starts.has(home(a));
  const valueAt = (a) => { const back = home(a) === null ? 0 : a - home(a), s = wide.get(a - back); return s === undefined ? a : s + back; };
  put(systemBuilt, SETUP, D.system);
  function loadTones() { // the four tones of each kind: the stored program's own, or our start tones
    for (const [kind, built] of [['analog', analogBuilt], ['digital', digitalBuilt]]) for (let n = 0; n < 4; n++) {
      put(built, toneAt(kind, n), D[kind], 'INIT TONE');
      if (playing !== null) for (const p of built.parts) for (let i = 0; i < p.size; i++) { const rel = p.address - built.parts[0].address + i; mem.set(toneAt(kind, n) + rel, userByte(storedTone(kind, playing, n) + rel)); }
    }
  }
  function loadProgram() {
    const [msb, lsb, pc] = range(3, (i) => mem.get(programPick.address + i));
    const b = bankOf(msb, lsb);
    put(programBuilt, PROGRAM, D.program, 'INIT PROGRAM');
    playing = b?.user !== undefined ? b.user + pc : null;
    if (playing !== null) for (const p of programBuilt.parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, userByte(userAt(playing) + p.address - PROGRAM + i));
    loadTones();
  }
  loadProgram();
  const touches = (a, n, from, size) => a < from + size && a + n > from;
  return {
    mem: { has, get }, userWrites: () => userWrites, stopped: () => stopped, halted: () => halted,
    handle(d) {
      if (halted) return [];
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 || (d[0] & 0xe0) === 0x80 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return d[2] === 0x10 || d[2] === 0x7f ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x0f, 0x03, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0xf7]] : [];
      if (d[1] !== 0x41 || MODEL.some((m, i) => d[3 + i] !== m)) return null;
      if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
      if ((d[7] === 0x11 || d[7] === 0x12) && isHaltArea(addrToInt(Array.from(d.slice(8, 12))))) { halted = true; return []; }
      if (d[7] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        const a = addrToInt(p.addr), n = p.data.length;
        let hit = false;
        p.data.forEach((b, i) => { if (!has(a + i)) return; hit = true; if (isUserAddress(a + i)) stored.set(a + i, b); else mem.set(a + i, b); });
        if (hit && isUserAddress(a)) userWrites++;
        if (touches(a, n, programPick.address, 3)) loadProgram();
        if (HELD.some((h) => h.part && touches(a, n, h.at, 3))) loadTones(); // the OS loads the part's tone: what was edited is lost
        return [];
      }
      if (d[7] === 0x11) {
        if (stopped) return [];
        const a = addrToInt(Array.from(d.slice(8, 12))), size = addrToInt(Array.from(d.slice(12, 16)));
        if (isUnsafeArea(a)) { if (size > 256) stopped = true; return []; }
        const out = []; // block by block, gaps skipped
        for (let i = 0; i < size;) {
          const from = a + i, run = [];
          while (i < size && has(a + i) && (run.length === 0 || !isStart(a + i)) && run.length < 512) run.push(get(a + i++));
          if (!run.length) { i++; continue; }
          if (i >= size && has(a + i) && valueAt(a + i) < a + i) run.length = Math.max(0, valueAt(a + i) - from); // a value of several bytes is sent whole or not at all
          if (run.length) out.push(dt1(MODEL, 0x10, intToAddr(from), run));
        }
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
    if (w.object && w.object !== 'system' && a === w.base && p.data.length >= 12) it.name = readText(p.data, 0, 12);
  }
  return [...items.values()];
}

const TR = jdxaTranslator(BUILT, { PART });
// OS proof (docs/devices/roland-jdxa.md, "Memory"): a DT1 to 01, 02, 18, 19 or 1A writes no flash; the editor sends nothing else
const syx = (built, kind) => ({
  init: () => defaults(built), params: built.params, size: built.size,
  receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
  sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts(built, d, ctx.deviceId).flatMap(withoutSelects) },
  toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(),
  fromSyx: fromSyx(built, kind), fetch: (api) => fetchParts(api, built),
});
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
// whole requests: the OS answers block by block
const WHOLE = { program: AREA, analog: 4 * BLOCK, digital: A('00 00 51 00'), system: 4 * BLOCK }; // the last block of a tone is longer than 128 bytes
const bankEntry = (i) => `Stored programs ${progLabel(i & ~15)}-${progLabel(i | 15)}`;
const userDump = range(USER.count, (i) => [
  { label: `Stored program ${progLabel(i)}`, bytes: ask(userAt(i), WHOLE.program) },
  ...range(4, (n) => ({ label: `Stored program ${progLabel(i)}: ${PARTS[n].label} tone`, bytes: ask(storedTone('analog', i, n), WHOLE.analog) })),
  ...range(4, (n) => ({ label: `Stored program ${progLabel(i)}: ${PARTS[4 + n].label} tone`, bytes: ask(storedTone('digital', i, n), WHOLE.digital) })),
].map((s) => ({ ...s, entry: bankEntry(i), group: bankEntry(i) }))).flat();
const nowDump = [
  { label: 'Program', bytes: ask(PROGRAM, WHOLE.program) },
  ...range(4, (n) => ({ label: `${PARTS[n].label}: tone`, bytes: ask(toneAt('analog', n), WHOLE.analog) })),
  ...range(4, (n) => ({ label: `${PARTS[4 + n].label}: tone`, bytes: ask(toneAt('digital', n), WHOLE.digital) })),
];
const targetOf = (kind) => ({
  label: 'Edit', title: 'The part whose tone you edit', options: () => range(4, (p) => [String(p), PARTS[kind === 'analog' ? p : 4 + p].label]),
  value: () => String(target[kind]), set: (v) => { target[kind] = Number(v); },
});

const def = {
  coverage: `Edits what the ${N} plays now: the program with its 16 parts, effects, vocoder, arpeggio, controller and trigger settings, the four analog and the four digital synth tones, and the system settings. Reads the stored programs with their tones for a backup. Keeping a sound is the WRITE button of the unit. Not covered: patterns and the sequencer. Checked with its own OS 1.55 in an emulator, not on hardware.`,
  unitSetup: [
    // Roland's Owner's Manual ("Connecting a Computer via USB") gives these steps; the OS has the item "USB Drv" and the values VENDOR and GENERIC
    { name: 'USB Drv (USB driver)', value: 'GENERIC', where: '[Menu], SYSTEM, [Enter], USB Drv (GENERAL); save the system, then power off and on', need: 'the USB port without Roland\'s driver.', more: 'VENDOR works with Roland\'s driver only. The MIDI sockets need no setting.' },
    // Owner's Manual, system parameters, MIDI: "Device ID 17-32"
    { name: 'Device ID', value: '17', where: '[Menu], SYSTEM, [Enter], Device ID (MIDI)', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
  ],
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  // the unit loads a program when the setup's three bytes arrive
  gapAfter: (raw) => {
    const p = raw[1] === 0x41 && raw[7] === 0x12 ? parseDt1(raw, MODEL) : null;
    const a = p?.ok ? addrToInt(p.addr) : null;
    return a !== null && a < programPick.address + 3 && a + p.data.length > programPick.address ? 500 : 0;
  },
  speedTest: { target: { object: 'analog', label: 'Analog synth tone' } },
  describe, simulate, libraryItems, skipOnSend,
  tidySend: (msgs) => msgs.filter((m) => !skipOnSend(m)).flatMap(withoutSelects),
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x0f && raw[7] === 0x03,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m),
  isRequest: (raw) => raw?.[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m) && raw[7] === 0x11,
  fullDump: ['Setup', 'System', ...nowDump.map((s) => ({ ...s, entry: 'What plays now', group: 'What plays now' })), ...userDump],
  objects: [
    {
      key: 'program', page: 'Program', icon: '▦', label: 'Program', autoLoad: true, ...syx(programBuilt, 'program'),
      setName: (d, name) => byteName({ at: 0, length: 12 }).set(d, name), toCommon: (d) => TR.programToCommon(d), fromCommon: (c, base) => TR.programFromCommon(c, base),
      sections: [
        { key: 'common', label: 'Common' }, ...range(16, (n) => ({ key: `p${n}`, label: PARTS[n].label })), { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggio' },
        { key: 'ctl', label: 'Controllers' }, { key: 'trig', label: 'Triggers' },
      ],
      cols: 3, name: nameOf, nameField: nameFieldOf(programBuilt, 12), groupInfo: PROGRAM_INFO,
      layout: cardOrder(programBuilt, ['Program', 'Part', 'Keyboard', 'Part EQ', 'Offsets', 'Reverb', 'Delay', 'TFX 1', 'TFX 2', 'Vocoder', 'Arpeggio']),
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => PARTS[i].label,
        columns: [
          { label: 'On', params: ['Switch'], role: 'on' }, { label: 'Channel', params: ['Receive Channel'], role: 'channel' },
          { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Key range', params: ['Keyboard Range Lower', 'Keyboard Range Upper'] },
        ],
        note: `The ${N} has 16 parts: four analog, four digital, and eight that play other instruments. ${KEEP}`,
      },
      note: `The program that plays now: its parts, effects, vocoder, arpeggio, controllers and triggers. The tones of the parts have their own pages. ${KEEP}`,
      slots,
    },
    {
      key: 'analog', page: 'Analog synth', icon: '◇', label: 'Analog synth tone', autoLoad: true, ...syx(analogBuilt, 'analog'),
      setName: (d, name) => byteName({ at: 0, length: 12 }).set(d, name), toCommon: (d) => TR.analogToCommon(d), fromCommon: (c, base) => TR.analogFromCommon(c, base),
      sections: [{ key: 'common', label: 'Tone' }, { key: 'synth', label: 'Synth' }, { key: 'mfx', label: 'MFX' }], cols: 3, groupInfo: SYNTH_ENV,
      layout: cardOrder(analogBuilt, ['Tone', 'Voice', 'Oscillators', 'Oscillator 1', 'Oscillator 2', 'AUX', 'Filter', 'Amplifier', 'LFO 1', 'LFO 2', 'Mod LFO']),
      name: nameOf, nameField: nameFieldOf(analogBuilt, 12), target: targetOf('analog'),
      note: `Edits the tone an analog part plays, heard at once: two oscillators, filter, amplifier, three LFOs and an effect. ${KEEP}`,
    },
    {
      key: 'digital', page: 'Digital synth', icon: '◆', label: 'Digital synth tone', ...syx(digitalBuilt, 'digital'),
      setName: (d, name) => byteName({ at: 0, length: 12 }).set(d, name), toCommon: (d) => TR.digitalToCommon(d), fromCommon: (c, base) => TR.digitalFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, ...range(3, (n) => ({ key: `t${n}`, label: `Partial ${n + 1}` })), { key: 'mfx', label: 'MFX' }],
      cols: 3, groupInfo: SYNTH_ENV, layout: cardOrder(digitalBuilt, ['Tone', 'Partials', 'Voice', 'Modify', 'Oscillator', 'Filter', 'Amplifier', 'LFO', 'Modulation LFO']),
      name: nameOf, nameField: nameFieldOf(digitalBuilt, 12), target: targetOf('digital'),
      note: `Edits the tone a digital part plays, heard at once: three partials, each an oscillator, filter, amplifier and two LFOs, and an effect. ${KEEP}`,
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx(systemBuilt, 'system'), cols: 3,
      sections: [{ key: 'system', label: 'System' }, { key: 'eq', label: 'EQ and mic' }, { key: 'ctl', label: 'Controllers' }, { key: 'setup', label: 'Setup' }],
      note: `Counts until the ${N} is switched off, unless you save the system settings on the unit. Program Number selects the program.`,
    },
  ],
  requests: [{ label: 'Setup', bytes: ask(SETUP, 15) }, { label: 'System', bytes: ask(SYSTEM, WHOLE.system) }, ...nowDump],
  templates: [],
};
TR.attach(def);

export default def;
export const _test = { BUILT, BANKS, INTERNAL, PART, PARTS, USER, STORED, storedTone, isHaltArea, MSB, defaults, place, target, toneAt, userAt, selectMsgs, writeParts, skipOnSend, isUserAddress, isUnsafeArea, programPick, withoutSelects, SETUP, SYSTEM, PROGRAM, scaleNotes, HELD, TONE_BYTES, progLabel };
