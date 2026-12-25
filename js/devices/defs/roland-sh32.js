// Roland SH-32 synthesizer module: patches, rhythm sets, performances of four parts, arpeggio and rhythm styles, chord forms and system
// settings over SysEx, from the parameter tables of its own OS 1.06 (roland-sh32-fw.js). docs/devices/roland-sh32.md
//
// The unit gives its sounds no names: they are the places A11-B88 (user) and C11-D88 (preset). Patch mode plays one sound, a patch or a
// rhythm set; performance mode has four parts, and only part 4 may play a rhythm set. A request may cover many blocks: the unit answers
// block by block. User memories take a write at any time and keep it.

import { readParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import * as fw from './roland-sh32-fw.js';
import { sh32Translator } from './roland-sh32-translate.js';

const N = 'SH-32', MODEL = [0x00, 0x4a], ZERO = 32768;
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const split = (s) => s.split('|');
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const KEYS = range(88, (i) => 21 + i), PARTS = 4;
const signed = (v, dec = 0) => (v > 0 ? '+' : '') + v.toFixed(dec);

// ------------------------------------------------------------------ places
/** 0-63 -> "11"-"88", as the display counts. */
const place8 = (i) => `${(i >> 3) + 1}${(i & 7) + 1}`;
const PRESETS = split(fw.PRESETS);
const patchPlace = (preset, i) => `${(preset ? 'CD' : 'AB')[i >> 6]}${place8(i & 63)}`;
const patchName = (preset, i) => (preset ? `${patchPlace(1, i)} ${PRESETS[i]}` : patchPlace(0, i));
const kitName = (preset, i) => (preset ? ['r3P', 'r4P'] : ['r1U', 'r2U'])[i];
const perfName = (i) => `${(i >> 3) + 1}-${(i & 7) + 1}`;
const styleName = { arp: (i) => `${place8(i)}.a`, beat: (i) => `${place8(i)}.r`, chord: (i) => `${place8(i)}.c` };
const BANK = { user: 87 * 128, preset: 87 * 128 + 64, kitUser: 86 * 128, kitPreset: 86 * 128 + 64 };

// ------------------------------------------------------------------ address map
const SYSTEM = A('00 00 00 00'), PERF = A('10 00 00 00'), PATCH_MODE = A('14 00 00 00');
const RHYTHM_AT = A('00 10 00 00');
const partSound = (p) => A('11 00 00 00') + p * A('00 20 00 00');
const STYLE_TEMP = { arp: { perform: A('15 00 00 00'), patch: A('17 00 00 00') }, beat: { perform: A('16 00 00 00'), patch: A('17 00 00 00') }, chord: { perform: A('18 00 00 00'), patch: A('19 00 00 00') } };
/** User memories: first address, distance, how many. */
const USER = {
  performance: [A('20 00 00 00'), A('00 01 00 00'), 64], patch: [A('30 00 00 00'), A('00 01 00 00'), 128], rhythm: [A('40 00 00 00'), RHYTHM_AT, 2],
  arp: [A('50 00 00 00'), A('00 01 00 00'), 64], beat: [A('50 40 00 00'), A('00 01 00 00'), 64], chord: [A('60 00 00 00'), A('00 00 02 00'), 64],
};
const userAddress = (kind, i) => USER[kind][0] + i * USER[kind][1];
const LABEL = { system: 'System', patch: 'Patch', rhythm: 'Rhythm set', performance: 'Performance', arp: 'Arpeggio style', beat: 'Rhythm style', chord: 'Chord form' };

// What the pages edit: patch mode, or a part of the performance. auto: follow the mode the unit is in until the user chooses.
const target = { patch: 'patch', rhythm: 'patch', style: 'patch', auto: true };
const soundAt = (kind) => (target[kind] === 'patch' ? PATCH_MODE : partSound(Number(target[kind]))) + (kind === 'rhythm' ? RHYTHM_AT : 0);

// ------------------------------------------------------------------ parameters
/** What a control shows, from the texts of a row. */
function look(texts, min, max) {
  if (texts === 'pan') return { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') };
  if (texts === 'note') return { format: noteName };
  if (typeof texts === 'string' && texts.startsWith('ends:')) { const [, x, y] = /^ends:([A-Z])\d+:0([A-Z])/.exec(texts); return { format: (v) => `${x}${100 - v}:${v}${y}` }; }
  if (typeof texts === 'string') return { options: split(texts).map((s, i) => [min + i, s]) };
  const [first, step, dec, sign, unit] = texts;
  if (first === min && step === 1 && !unit) return {};
  return { format: (v) => { const x = first + (v - min) * step; return (sign ? signed(x, dec) : x.toFixed(dec)) + (unit ? ` ${unit}` : ''); } };
}
const GRID = ['1/4', '1/8', '1/8 light shuffle', '1/8 heavy shuffle', '1/8 triplet', '1/16', '1/16 light shuffle', '1/16 heavy shuffle', '1/16 triplet'];
const MOTIF = ['Up, lowest', 'Up, lowest and highest', 'Up', 'Down, lowest', 'Down, lowest and highest', 'Down', 'Up and down, lowest', 'Up and down, lowest and highest', 'Up and down', 'Random, lowest'];
const DURATION = ['30 %', '40 %', '50 %', '60 %', '70 %', '80 %', '90 %', '100 %', '120 %', 'Full', 'Filter 1', 'Filter 2'];
const FILTERS = ['Off', 'LPF', 'BPF', 'HPF', 'PKG'], LFO_WAVES = ['Triangle', 'Sine', 'Saw up', 'Square', 'Trapezoid', 'Sample and hold', 'Random'], FORMS = ['Saw', 'Square', 'Pulse', 'PWM', 'Triangle, sine', 'Spectrum', 'Noise'];
const listed = (names, from = 0) => ({ options: names.map((s, i) => [from + i, s]) });
const styles = (kind, from = 0) => ({ options: range(64, (i) => [from + i, styleName[kind](i)]), program: true, control: 'list' });
const PART_LIST = { ...listed(['1', '2', '3', '4']), control: 'list' };
const ARP_HELP = 'The unit\'s own words: UP.L, UP.H, UP._ and so on. "Lowest" plays the lowest key each time.';
/** [name in the OS (a pattern), card, label, more]: the first that fits. $1 is what the pattern caught. */
const LOOKS = {
  system: [
    ['Sound Mode', 'Mode', 'Sound mode', listed(['Performance', 'Patch'])], ['Master Tune', 'Tuning', 'Master tune', { help: 'In cents. 0 is A4 = 440 Hz.' }], ['Master Key Shift', 'Tuning', 'Key shift'],
    ['Patch Remain', 'Not in the manual', 'Patch remain', { help: 'The unit\'s OS has this name. Its manual lists the byte as unused.' }], ['Preview Velocity', 'Not in the manual', 'Preview velocity', { help: 'The unit\'s OS has this name. Its manual lists the byte as unused.' }],
    ['Performance Control Channel', 'MIDI', 'Performance control channel', { help: 'Program changes on this channel select performances.' }], ['Patch Receive Channel', 'MIDI', 'Patch mode channel', listed(range(16, (i) => String(i + 1)))],
    ['System Clock Source', 'MIDI', 'Clock', { ...listed(['Internal', 'MIDI']), help: 'MIDI: arpeggios and tempo LFOs wait for a clock from outside.' }],
    ['Foot Switch Assign', 'Foot switch', 'Function', listed(['Sound', 'Chord form', 'Arpeggio style', 'Rhythm style', 'Tap tempo', 'INS-FX', 'REV/DELAY', 'Chord memory', 'Arpeggio', 'Portamento', 'Solo'])],
  ],
  perform: [
    ['Master Level', 'Performance', 'Level'], ['Performance Tempo', 'Performance', 'Tempo'], [/^Voice Reserve (\d)/, 'Oscillator reserve', 'Part $1', { help: 'Oscillators kept free for the part.' }],
    ['INS-FX Switch', 'Effects', 'INS-FX'], ['REV/DELAY Switch', 'Effects', 'REV/DELAY'], ['INS-FX Source', 'Effects', 'INS-FX settings of', { ...listed(['Part 1', 'Part 2', 'Part 3', 'Part 4']), help: 'The effect of this part\'s sound is used.' }],
    ['REV/DELAY Source', 'Effects', 'REV/DELAY settings of', { ...listed(['Part 1', 'Part 2', 'Part 3', 'Part 4']), help: 'The effect of this part\'s sound is used.' }], ['REV/DELAY Serial/Parallel', 'Effects', 'Connection', listed(['Series', 'Parallel'])],
    ['Arpeggio Switch', 'Arpeggio', 'Arpeggiator'], ['Arpeggio Part', 'Arpeggio', 'Part', PART_LIST], ['Arpeggio Patch Switch', 'Arpeggio', 'Arpeggio'], ['Arpeggio Patch Style', 'Arpeggio', 'Arpeggio style', styles('arp')],
    ['Arpeggio Rhythm Switch', 'Arpeggio', 'Rhythm'], ['Arpeggio Rhythm Style', 'Arpeggio', 'Rhythm style', styles('beat', 64)], ['Arpeggio Grid', 'Arpeggio', 'Grid', listed(GRID)], ['Arpeggio Motif', 'Arpeggio', 'Motif', { ...listed(MOTIF), help: ARP_HELP }],
    ['Arpeggio Duration', 'Arpeggio', 'Duration', listed(DURATION)], ['Arpeggio Octave Range', 'Arpeggio', 'Octave range'], ['Chord Switch', 'Chord memory', 'Chord memory'], ['Chord Part', 'Chord memory', 'Part', PART_LIST], ['Chord Form', 'Chord memory', 'Chord form', styles('chord')],
  ],
  part: [
    ['Receive Channel', 'MIDI', 'Receive channel', listed(range(16, (i) => String(i + 1)))], ['Receive Switch', 'MIDI', 'Receive switch'], ['Layer Channel', 'MIDI', 'Layer channel', { ...listed(range(16, (i) => String(i + 1))), help: 'Parts with the same layer channel play together from the buttons of the unit.' }],
    ['Layer Switch', 'MIDI', 'Layer switch'], [/^Part Level/, 'Part', 'Level'], [/^Part Pan/, 'Part', 'Pan'], [/^Part Coarse/, 'Part', 'Coarse tune'], [/^Part Fine/, 'Part', 'Fine tune'], ['Mute Switch', 'Part', 'Mute', listed(['Off', 'Mute'])],
    ['Part INS-FX Switch', 'Effects', 'INS-FX'], ['Part REV/DELAY Switch', 'Effects', 'REV/DELAY'], [/^Part REV\/DELAY Send/, 'Effects', 'REV/DELAY send'],
  ],
  patch: [
    ['Patch Level', 'Patch', 'Level'], ['Patch Pan', 'Patch', 'Pan'], ['Analog Feel', 'Patch', 'Analog feel', { help: 'Small random changes of the pitch, as in old analog units.' }], ['Patch Tempo', 'Patch', 'Tempo'],
    ['Mono/Poly', 'Voices', 'Solo', { ...listed(['Solo', 'Poly']), help: 'Solo plays one note at a time.' }], ['Unison Switch', 'Voices', 'Unison'], ['Legato Switch', 'Voices', 'Legato', listed(['Off', 'On', 'Retrigger'])],
    ['Portamento Switch', 'Portamento', 'Portamento', listed(['Off', 'Legato only', 'Always'])], ['Portamento Type', 'Portamento', 'Type', listed(['Rate', 'Time'])], ['Portamento Time', 'Portamento', 'Time'],
    ['Patch INS-FX Switch', 'Effect switches', 'INS-FX'], ['Patch REV/DELAY Switch', 'Effect switches', 'REV/DELAY'], ['Patch REV/DELAY Send Level', 'Effect switches', 'REV/DELAY send'], ['Patch REV/DELAY Serial/Parallel', 'Effect switches', 'Connection', { ...listed(['Series', 'Parallel']), help: 'Series: the REV/DELAY also gets the sound of the INS-FX.' }],
    ['Oscillator Balance', 'Oscillators', 'Balance', { help: 'Low values: OSC 1. High values: OSC 2.' }], ['Oscillator Select', 'Oscillators', 'In use', listed(['OSC 1', 'OSC 2', 'Both'])], ['Oscillator Mode', 'Oscillators', 'Mode', { ...listed(['Normal', 'Ring', 'Sync']), help: 'Ring and Sync switch off PWM and the sub oscillator.' }],
    ['Pitch Bend Range Up', 'Bend and modulation', 'Bend range'], ['CC#1 Pitch Mod Sens', 'Bend and modulation', 'Modulation to LFO 1 pitch'], ['CC#1 Filter Cutoff Mod Sens', 'Bend and modulation', 'Modulation to LFO 1 filter'], ['CC#1 Amp Level Mod Sens', 'Bend and modulation', 'Modulation to LFO 1 amp'],
    ['CC#1 Filter Cutcoff Sens', 'Bend and modulation', 'Modulation to cutoff'], ['AFT Amp Level Sens', 'Bend and modulation', 'Aftertouch to level'], ['AFT Filter Cutoff Sens', 'Bend and modulation', 'Aftertouch to cutoff'],
    ['Arpeggio Switch', 'Arpeggio', 'Arpeggio'], ['Arpeggio Style', 'Arpeggio', 'Style', styles('arp')], ['Arpeggio Grid', 'Arpeggio', 'Grid', listed(GRID)], ['Arpeggio Motif', 'Arpeggio', 'Motif', { ...listed(MOTIF), help: ARP_HELP }], ['Arpeggio Duration', 'Arpeggio', 'Duration', listed(DURATION)], ['Arpeggio Octave Range', 'Arpeggio', 'Octave range'],
    ['Chord Switch', 'Chord memory', 'Chord memory'], ['Chord Form', 'Chord memory', 'Chord form', styles('chord')],
    [/^Pitch Env (Attack|Decay) Time/, 'Pitch envelope', '$1'],
    ['Filter Type', 'Filter', 'Type', { ...listed(FILTERS), help: 'PKG is a peak: it raises the sound at the cutoff frequency.' }], ['Filter Slope', 'Filter', 'Slope'], ['Filter Cutoff Frequency', 'Filter', 'Cutoff'], ['Filter Cutoff Keyfollow', 'Filter', 'Key follow'], ['Filter Cutoff Velocity Sens', 'Filter', 'Velocity to cutoff'], ['Filter Resonance', 'Filter', 'Resonance'],
    ['Filter Env Depth', 'Filter envelope', 'Depth'], ['Filter Env Attack Time Velocity Sens', 'Filter envelope', 'Velocity to attack'], [/^Filter Env (Attack|Decay|Sustain|Release) /, 'Filter envelope', '$1'],
    ['Amp Level Velocity Sens', 'Amp envelope', 'Velocity to level'], ['Amp Env Attack Time Velocity Sens', 'Amp envelope', 'Velocity to attack'], ['Amp Env Time Keyfollow', 'Amp envelope', 'Time key follow'], [/^Amp Env (Attack|Decay|Sustain|Release) /, 'Amp envelope', '$1'],
    [/^LFO(\d) Switch/, 'LFO $1', 'LFO $1'], [/^LFO(\d) Wave Form/, 'LFO $1', 'Waveform', listed(LFO_WAVES)], [/^LFO(\d) Rate/, 'LFO $1', 'Rate'], [/^LFO(\d) B/, 'LFO $1', 'Tempo sync'],
    [/^LFO(\d) Sync Beat/, 'LFO $1', 'Cycle', { ...listed(['1/8', '1/4', '1/2', '1 bar', '2 bars', '3 bars', '4 bars']), help: 'The length of one cycle with Tempo sync on.' }], [/^LFO(\d) Fade/, 'LFO $1', 'Fade time'], [/^LFO(\d) Key/, 'LFO $1', 'Key sync'],
    [/^LFO(\d) Oscillator1/, 'LFO $1', 'OSC 1 pitch depth'], [/^LFO(\d) Oscillator2/, 'LFO $1', 'OSC 2 pitch depth'], [/^LFO(\d) Filter/, 'LFO $1', 'Filter depth'], [/^LFO(\d) Amp/, 'LFO $1', 'Amp depth'], [/^LFO(\d) Pan/, 'LFO $1', 'Pan depth'],
  ],
  osc: [
    ['Oscillator Octave Shift', '', 'Octave'], ['Oscillator Coarse Tune', '', 'Coarse tune'], ['Oscillator Fine Tune', '', 'Fine tune'], ['Pitch Env Depth', '', 'Pitch envelope depth'], ['Oscillator Form', '', 'Waveform', listed(FORMS)],
    [/^(Saw|Square|Pluse|Triangle|Spectrum|Noise) Wave Number/, '', 'Variation'], ['PWM Depth', '', 'PWM depth', { help: 'How far LFO 2 moves the pulse width.' }], ['Sub Oscillator', '', 'Sub oscillator', listed(['Off', '1 octave down', 'Subsonic'])],
  ],
  rhythm: [
    ['Rhythm Level', 'Rhythm set', 'Level'], ['Rhythm Tempo', 'Rhythm set', 'Tempo'], ['Rhythm INS-FX Switch', 'Effect switches', 'INS-FX'], ['Rhythm REV/DELAY Switch', 'Effect switches', 'REV/DELAY'], ['Rhythm REV/DELAY Serial/Parallel', 'Effect switches', 'Connection', listed(['Series', 'Parallel'])],
    ['Arpeggio Switch', 'Rhythm style', 'Rhythm'], ['Arpeggio Style', 'Rhythm style', 'Style', styles('beat', 64)], ['Arpeggio Grid', 'Rhythm style', 'Grid', listed(GRID)],
  ],
  tone: [
    ['Wave Number', 'Wave', 'Wave', { options: ['OFF', ...split(fw.DRUMS)].map((s, i) => [i, i ? `${String(i).padStart(2, '0')} ${s}` : s]) }], ['Wave Level', 'Wave', 'Level'], ['Wave Pan', 'Wave', 'Pan'], ['Wave Coarse Tune', 'Wave', 'Coarse tune'], ['Wave Fine Tune', 'Wave', 'Fine tune'],
    ['Wave Pitch Bend Range', 'Wave', 'Bend range'], ['Assign Type', 'Key', 'Assign', { ...listed(['Multi', 'Single']), help: 'Single: the same key played again stops its earlier sound.' }], ['Mute Group', 'Key', 'Mute group', { help: 'Keys of one group cut each other off, such as open and closed hi-hats.' }],
    ['Wave INS-FX Switch', 'Effects', 'INS-FX'], ['Wave REV/DELAY Switch', 'Effects', 'REV/DELAY'], ['Wave REV/DELAY Send Level', 'Effects', 'REV/DELAY send'],
    [/^Pitch Env (Attack|Decay) Time/, 'Pitch envelope', '$1'], ['Pitch Env Depth', 'Pitch envelope', 'Depth'], ['Filter Type', 'Filter', 'Type', listed(FILTERS)], ['Filter Cutoff Frequency', 'Filter', 'Cutoff'], ['Filter Cutoff Velocity Sens', 'Filter', 'Velocity to cutoff'], ['Filter Resonance', 'Filter', 'Resonance'],
    ['Filter Env Depth', 'Filter envelope', 'Depth'], ['Filter Env Attack Time Velocity Sens', 'Filter envelope', 'Velocity to attack'], [/^Filter Env (Attack|Decay|Sustain|Release) /, 'Filter envelope', '$1'],
    ['Amp Level Velocity Sens', 'Amp envelope', 'Velocity to level'], ['Amp Env Attack Time Velocity Sens', 'Amp envelope', 'Velocity to attack'], [/^Amp Env (Attack|Decay|Sustain|Release) /, 'Amp envelope', '$1'],
  ],
  arp: [['End Step', 'Length', 'Steps']],
  arpNote: [['Original Note', '', 'Note', { format: (v) => (v > 127 ? 'OFF' : noteName(v)) }], [/^Step(\d+) Data/, '', 'Step $1', { format: (v) => (v > 127 ? 'TIE' : v ? String(v) : '-') }]],
};
const lookOf = (block, name) => {
  for (const [re, card, label, more] of LOOKS[block]) {
    const m = typeof re === 'string' ? (re === name ? [name] : null) : re.exec(name);
    if (m) return { group: card.replace('$1', m[1]), label: label.replace('$1', m[1]), ...more };
  }
  return null; // bank and program numbers: soundPicker
};

// ------------------------------------------------------------------ effects
const FX = {
  ins: { rows: fw.INS_FX, params: 4, size: 18, group: 'INS-FX', at: 'insFx', knobs: ['The INTENSITY knob', 'The COLOR setting', 'The RATE (DEPTH) setting', 'The LEVEL setting'] },
  rev: { rows: fw.REV_FX, params: 5, size: 22, group: 'REV/DELAY', at: 'revFx', knobs: [] },
};
// what INTENSITY is in each INS-FX type, from the owner's manual. Its chart has Time for the last two; its own page of them and the OS have Time as LEVEL
const INTENSITY = split('Peaking gain|Cutoff|Gain|Rate|Drive|Drive|Drive|Sustain|Threshold|Rate|Rate|Balance|Tremolo rate|Chorus rate|Rate|Step rate|Step rate (note)|Frequency|Cutoff|Disc noise level|Rate|Rate (note)|Rate|Rate (note)|Rate|Rate (note)|Pitch|Pitch|Delay time|Delay time (note)|Delay time|Delay time (note)|Delay time|Balance|Balance');
const FX_LABEL = { Freq: 'Peak frequency', Q: 'Q', 'EQ Gain': 'EQ gain', 'Post Filter Type': 'Filter type', 'Low Boost Sw': 'Low boost', 'Rot Type': 'Rotation', 'HI-LOW Balance': 'High / low balance', 'HF Damp': 'HF damp', 'Pre Delay AB': 'Pre delay', 'LR shift': 'L-R shift', 'LoFi Type': 'LoFi type' };
const fxLabel = (kind, t, k) => { const s = FX[kind].rows[t][1][k][0]; return kind === 'ins' && !k ? INTENSITY[t] : FX_LABEL[s] ?? s.charAt(0) + s.slice(1).toLowerCase(); };
/** The stored first values of a type. */
function fxFirst(kind, t) {
  return FX[kind].rows[t][1].flatMap((p) => { const v = ZERO + (p?.[1] ?? 0); return [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15]; });
}

// ------------------------------------------------------------------ building the objects
/** blocks: {row, key, address, section, group}. rebase: where the object lies now. */
function build(blocks, rebase = (a) => a) {
  const params = [], parts = [];
  let size = 0;
  for (const b of blocks) {
    const kind = b.fx, rows = fw.ROWS[b.row], base = size;
    const length = kind ? FX[kind].size : rows.at(-1)[1] + rows.at(-1)[2];
    const add = (p) => {
      const q = { section: b.section, ...p, key: `${b.key}_${p.at}`, offset: base + p.at, address: b.address + p.at, block: b.row };
      const n = q.nibbles || 1;
      q.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(rebase(q.address)), Array.from(d.slice(q.offset, q.offset + n)));
      params.push(q);
      return q;
    };
    for (const [os, at, n, min, max, def, texts] of rows) {
      const own = kind ? { group: FX[kind].group, label: at ? { ins: 'Send level', rev: 'Overall level' }[kind] : 'Type' } : lookOf(b.row, os);
      const p = { os, at, min, max, default: def, ...(n > 1 ? { nibbles: n } : {}), ...look(texts, min, max), ...(own ?? { group: 'Sound', label: os, hidden: true }) };
      if (b.group) p.group = b.group;
      if (kind && !at) {
        Object.assign(p, {
          format: undefined, options: FX[kind].rows.map(([s], i) => [i, s]), relayout: true, help: 'A new type starts with its own first values.',
          after: (d, v) => { d.set(fxFirst(kind, v), base + 2); return null; },
          send: (v, ctx, d, from) => dt1(MODEL, ctx.deviceId, intToAddr(rebase(b.address)), [v, d[base + 1], ...(from ? d.slice(base + 2, base + length) : fxFirst(kind, v))]),
        });
      }
      add(p);
    }
    if (kind) {
      for (let k = 0; k < FX[kind].params; k++) {
        const top = Math.max(...FX[kind].rows.map(([, l]) => l[k]?.[2] ?? 0));
        add({
          at: 2 + 4 * k, nibbles: 4, bias: ZERO, min: 0, max: top, default: FX[kind].rows[0][1][k]?.[1] ?? 0, group: FX[kind].group, label: `Parameter ${k + 1}`, fxParam: k,
          dynamic: (d) => {
            const t = Math.min(d[base], FX[kind].rows.length - 1), p = FX[kind].rows[t][1][k];
            if (!p) return { hidden: true };
            return { label: fxLabel(kind, t, k), min: 0, max: p[2], help: FX[kind].knobs[k] ? `${FX[kind].knobs[k]} on the unit.` : undefined, ...look(p[3], 0, p[2]) };
          },
        });
      }
    }
    parts.push({ row: b.row, key: b.key, address: b.address, offset: base, size: length, section: b.section });
    size += length;
  }
  return { size, params, parts, rebase };
}

const byOs = (built, part, os) => { const p = built.params.find((x) => x.offset >= part.offset && x.offset < part.offset + part.size && (typeof os === 'string' ? x.os === os : os.test(x.os))); if (!p) throw new Error(`${N}: no ${os}`); return p; };
/** Bank and number of a sound as two lists, in place of the three bytes MSB, LSB and program. kits: rhythm sets too. */
function soundPicker(built, part, first, labels, kits, extra = {}) {
  const [at, i] = [part.offset + first, built.params.findIndex((p) => p.offset === part.offset + first)];
  const base = built.params[i];
  const banks = [[BANK.user, 'A, B (user)'], [BANK.preset, 'C, D (preset)'], ...(kits ? [[BANK.kitUser, 'Rhythm (user)'], [BANK.kitPreset, 'Rhythm (preset)']] : [])];
  const bankOf = (d) => d[at] * 128 + d[at + 1], isKit = (b) => b >> 7 === 86, now = (list, v, label) => (list.some(([x]) => x === v) ? list : [...list, [v, label]]);
  const bytes = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(base.address)), Array.from(d.slice(at, at + 3)));
  const shared = { section: base.section, group: 'Sound', block: base.block, address: base.address, nibbles: undefined, send: bytes, ...extra };
  built.params.splice(i, 3,
    { ...shared, key: base.key, at: first, offset: at, size: 2, label: labels[0], min: 0, max: 16383, default: BANK.preset, relayout: true, get: bankOf, set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; if (isKit(v)) d[at + 2] = Math.min(1, d[at + 2]); }, options: banks, dynamic: (d) => ({ options: now(banks, bankOf(d), `Bank ${d[at]}/${d[at + 1]}`) }) },
    { ...shared, key: built.params[i + 2].key, at: first + 2, offset: at + 2, label: labels[1], min: 0, max: 127, default: 0, program: true, options: range(128, (n) => [n, String(n + 1)]), dynamic: (d) => {
      const b = bankOf(d), list = isKit(b) ? [0, 1].map((n) => [n, kitName(b & 64, n)]) : range(128, (n) => [n, patchName(b & 64, n)]);
      return { options: now(list, d[at + 2], String(d[at + 2] + 1)) };
    } });
}

const fxBlocks = (base) => [{ row: 'insFx', fx: 'ins', key: 'i', address: base + A('00 00 02 00'), section: 'fx' }, { row: 'revFx', fx: 'rev', key: 'r', address: base + A('00 00 04 00'), section: 'fx' }];
const patchBuilt = build([
  { row: 'patch', key: 'p', address: PATCH_MODE }, ...fxBlocks(PATCH_MODE),
  ...[1, 2].map((n) => ({ row: 'osc', key: `o${n}`, address: PATCH_MODE + (n === 1 ? A('00 00 10 00') : A('00 00 12 00')), section: 'osc', group: `OSC ${n}` })),
], (a) => a - PATCH_MODE + soundAt('patch'));
const PATCH_SECTION = { osc: ['Oscillators', 'Pitch envelope'], filter: ['Filter', 'Filter envelope', 'Amp envelope'], lfo: ['LFO 1', 'LFO 2'], play: ['Patch', 'Voices', 'Portamento', 'Bend and modulation', 'Arpeggio', 'Chord memory'], fx: ['Effect switches'] };
for (const p of patchBuilt.params) p.section ??= Object.keys(PATCH_SECTION).find((k) => PATCH_SECTION[k].includes(p.group));
{ // a setting that has no effect now is not shown
  const [common, , , ...oscs] = patchBuilt.parts;
  const val = (p) => (d) => readParam(d, p);
  for (const n of [1, 2]) {
    const sync = byOs(patchBuilt, common, `LFO${n} B.P.M. Sync`), on = val(sync);
    sync.relayout = true;
    byOs(patchBuilt, common, `LFO${n} Rate`).dynamic = (d) => ({ hidden: !!on(d) });
    byOs(patchBuilt, common, `LFO${n} Sync Beat/Cycle`).dynamic = (d) => ({ hidden: !on(d) });
  }
  for (const part of oscs) {
    const form = byOs(patchBuilt, part, 'Oscillator Form'), of = val(form);
    form.relayout = true;
    for (const [os, at, list] of [['Saw', 0, 'saw'], ['Square', 1, 'square'], ['Pluse', 2, 'pulse'], ['Triangle', 4, 'triangle'], ['Spectrum', 5, 'spectrum'], ['Noise', 6, 'noise']]) {
      Object.assign(byOs(patchBuilt, part, `${os} Wave Number`), { ...listed(split(fw.WAVES[list]).map((s, i) => `${i + 1} ${s}`)), format: undefined, wave: list, dynamic: (d) => ({ hidden: of(d) !== at }) });
    }
    byOs(patchBuilt, part, 'PWM Depth').dynamic = (d) => ({ hidden: of(d) !== 3 });
  }
}
const RB = PATCH_MODE + RHYTHM_AT;
const rhythmBuilt = build([
  { row: 'rhythm', key: 'c', address: RB, section: 'common' }, ...fxBlocks(RB),
  ...KEYS.map((k, i) => ({ row: 'tone', key: `k${k}`, address: RB + A('00 00 10 00') + i * A('00 00 02 00'), section: `k${k}` })),
], (a) => a - RB + soundAt('rhythm'));
const perfBuilt = build([
  { row: 'perform', key: 'f', address: PERF, section: 'common' },
  ...range(PARTS, (n) => ({ row: 'part', key: `p${n + 1}`, address: PERF + A('00 00 20 00') + n * 128, section: `p${n}` })),
]);
const PART = perfBuilt.parts.slice(1);
PART.forEach((part, n) => soundPicker(perfBuilt, part, 4, ['Bank', 'Patch'], n === 3));
const sysBuilt = build([{ row: 'system', key: 's', address: SYSTEM, section: 'system' }]);
{
  soundPicker(sysBuilt, sysBuilt.parts[0], 12, ['Bank', 'Patch'], true, { group: 'Mode', help: 'What patch mode plays.' });
  const i = sysBuilt.params.findIndex((p) => p.offset === 8), base = sysBuilt.params[i];
  const { address } = base;
  sysBuilt.params.splice(i, 3, {
    key: base.key, at: 8, offset: 10, block: 'system', section: 'system', group: 'Mode', label: 'Performance', min: 0, max: 63, default: 0, program: true, options: range(64, (n) => [n, perfName(n)]), help: 'What performance mode plays.',
    get: (d) => d[10], set: (d, v) => { d[8] = 85; d[9] = 0; d[10] = v; }, address, send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(address), Array.from(d.slice(8, 11))),
  });
}
const lines = (at) => [{ row: 'arp', key: 'a', address: at, section: 'notes' }, ...range(16, (n) => ({ row: 'arpNote', key: `n${n + 1}`, address: at + A('00 00 10 00') + n * 128, section: 'notes', group: `Note ${n + 1}` }))];
const styleRebase = (kind) => (a) => a - STYLE_TEMP[kind].patch + STYLE_TEMP[kind][target.style];
const arpBuilt = build(lines(STYLE_TEMP.arp.patch), styleRebase('arp')), beatBuilt = build(lines(STYLE_TEMP.beat.patch), styleRebase('beat'));
const chordBuilt = (() => {
  const address = STYLE_TEMP.chord.patch, rebase = styleRebase('chord');
  return {
    size: 128, rebase, parts: [{ row: 'chord', key: 'c', address, offset: 0, size: 128, section: 'notes' }],
    params: range(128, (n) => ({ key: `c_${n}`, at: n, offset: n, section: 'notes', group: `Octave ${Math.floor(n / 12) - 1}`, label: noteName(n), min: 0, max: 1, default: n === 60 ? 1 : 0, options: [[0, 'OFF'], [1, 'ON']], address: address + n, block: 'chord', send: (v, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(rebase(address + n)), [v]) })),
  };
})();
const BUILT = { system: sysBuilt, patch: patchBuilt, rhythm: rhythmBuilt, performance: perfBuilt, arp: arpBuilt, beat: beatBuilt, chord: chordBuilt };

/** A new object: the first values of the OS, and a sound that can be heard. */
const defaults = (built) => {
  const d = new Uint8Array(built.size);
  for (const p of built.params) {
    if (p.fxParam !== undefined) { const v = ZERO + p.default; for (let i = 0; i < 4; i++) d[p.offset + i] = (v >> (12 - 4 * i)) & 15; } else if (p.set) p.set(d, p.default); else for (let n = p.nibbles || 1, i = 0; i < n; i++) d[p.offset + i] = n > 1 ? (p.default >> (4 * (n - 1 - i))) & 15 : p.default;
  }
  for (const part of built.parts) for (const [kind, fx] of Object.entries(FX)) if (part.row === fx.at) d.set(fxFirst(kind, 0), part.offset + 2);
  if (built === patchBuilt || built === rhythmBuilt) d[0] = 100;
  if (built === perfBuilt) { d[0] = 100; PART.forEach((p, n) => { d[p.offset] = n === 3 ? 9 : n; if (n === 3) d.set([86, 64, 0], p.offset + 4); }); }
  if (built === arpBuilt || built === beatBuilt) d.set([1, 0], 0);
  return d;
};

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size);
const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
const soundIs = (msb) => (msb === 86 ? 'rhythm' : 'patch');
/** Follow the mode the unit is in, and see that the wanted kind of sound is there: the unit does not answer for the other kind. */
async function check(api, kind) {
  const s = await read(api, SYSTEM, 18), mode = s[0] ? 'patch' : 'perform';
  if (target.auto) { target.patch = s[0] ? 'patch' : '0'; target.rhythm = s[0] ? 'patch' : '3'; target.style = mode; }
  if (kind === 'style') { if (target.style !== mode) throw new Error(`The ${N} is in ${s[0] ? 'patch' : 'performance'} mode. Choose that mode under Edit.`); return; }
  const inPatch = target[kind] === 'patch';
  if (inPatch !== !!s[0]) throw new Error(`The ${N} is in ${s[0] ? 'patch' : 'performance'} mode. Choose ${s[0] ? 'Patch mode' : 'a part'} under Edit, or change the mode on the System page.`);
  const part = PART[Number(target[kind])];
  const msb = inPatch ? s[12] : (await read(api, part.address, part.size))[4];
  if (soundIs(msb) !== kind) throw new Error(`${inPatch ? `The ${N}` : `Part ${Number(target[kind]) + 1}`} plays ${kind === 'patch' ? 'a rhythm set' : 'a patch'} now. Load ${kind === 'patch' ? 'a patch' : 'a rhythm set'} from the list first.`);
}
async function fetchParts(api, built, base) {
  if (base === undefined) { if (built === patchBuilt) await check(api, 'patch'); else if (built === rhythmBuilt) await check(api, 'rhythm'); else if (built === arpBuilt || built === beatBuilt || built === chordBuilt) await check(api, 'style'); }
  const out = defaults(built), at = whereIs(built, base);
  for (const part of built.parts) out.set(await read(api, at(part), part.size), part.offset);
  return out;
}
/** Block by block: the unit takes a block from its start. */
const writeParts = (built, d, dev, base) => built.parts.map((part) => dt1(MODEL, dev, intToAddr(whereIs(built, base)(part)), Array.from(d.slice(part.offset, part.offset + part.size))));
/** Lay a DT1 over an object's data; base: where the object lies in a file. */
function lay(built, d, raw, base) {
  const p = parseDt1(raw, MODEL);
  if (!p?.ok) return false;
  const a = addrToInt(p.addr);
  let hit = false;
  for (const part of built.parts) {
    const k = a - whereIs(built, base)(part);
    for (let i = Math.max(0, -k); i < p.data.length && k + i < part.size; i++) { d[part.offset + k + i] = p.data[i]; hit = true; }
  }
  return hit;
}
/** The object an address belongs to and where that object starts. */
function place(a) {
  const [aa, bb] = [a >> 21, (a >> 14) & 127];
  if (a < 128) return { object: 'system', base: SYSTEM, key: 'system', label: 'System' };
  if (aa === 0x10 && !bb) return { object: 'performance', base: PERF, key: 'performance', label: 'Performance being played' };
  if (aa === 0x11 || aa === 0x14) {
    const kind = [16, 17].includes(bb & 31) ? 'rhythm' : bb & 31 ? null : 'patch';
    if (!kind || (aa === 0x14 && bb > 31)) return null;
    const base = (aa << 21) + ((bb >> 5) << 19) + (kind === 'rhythm' ? RHYTHM_AT : 0);
    return { object: kind, base, key: `${kind}${base}`, label: `${LABEL[kind]} of ${aa === 0x14 ? 'patch mode' : `part ${(bb >> 5) + 1}`}` };
  }
  if (aa >= 0x15 && aa <= 0x19 && !bb) { const kind = { 0x15: 'arp', 0x16: 'beat', 0x17: 'arp', 0x18: 'chord', 0x19: 'chord' }[aa]; return { object: kind, base: aa << 21, key: `temp${aa}`, label: `${LABEL[kind]} being played` }; }
  for (const [kind, [at, step, n]] of Object.entries(USER)) {
    const i = Math.floor((a - at) / step);
    if (i >= 0 && i < n) return { object: kind, base: at + i * step, key: `user ${kind} ${i}`, label: `${LABEL[kind]} ${slotName(kind, i)}` };
  }
  return null;
}
const slotName = (kind, i) => ({ patch: () => patchPlace(0, i), rhythm: () => kitName(0, i), performance: () => perfName(i) }[kind] ?? (() => styleName[kind](i)))();

const fromSyx = (kind) => (msgs) => {
  const d = defaults(BUILT[kind]);
  let base = null;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr));
    // patch mode has one address for both kinds of style
    const same = w && (w.object === kind || (kind === 'beat' && w.key === 'temp23'));
    if (same && (base === null || w.base === base) && lay(BUILT[kind], d, m, w.base)) base = w.base; // the first one of a dump
  }
  return base === null ? null : d;
};

// ------------------------------------------------------------------ selecting
const loaded = (ctx, key) => (ctx?.loaded?.has(key) ? ctx.data[key] : null);
const setMode = (ctx, patch) => { const s = loaded(ctx, 'system'); if (s) s[0] = patch ? 1 : 0; return dt1(MODEL, ctx.deviceId, intToAddr(SYSTEM), [patch ? 1 : 0]); };
/** Select a sound where the page edits it: patch mode, or a part of the performance. */
function selectMsgs(ctx, kind, msb, lsb, pc) {
  const inPatch = kind !== 'performance' && target[kind] === 'patch', bytes = [msb, lsb, pc];
  const part = kind === 'performance' || inPatch ? null : PART[Number(target[kind])];
  const [obj, at, address] = part ? ['performance', part.offset + 4, part.address + 4] : ['system', kind === 'performance' ? 8 : 12, SYSTEM + (kind === 'performance' ? 8 : 12)];
  loaded(ctx, obj)?.set(bytes, at);
  return [setMode(ctx, inPatch), dt1(MODEL, ctx.deviceId, intToAddr(address), bytes)];
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function play(api, msgs) { target.auto = false; api.send(msgs); await sleep(api.g?.demo ? 0 : 400); }

const slotsOf = (kind, { label, banks, count, name, msgs, note }) => ({
  label, banks: () => banks, count: () => count, slotLabel: (bank, i) => name(bank, i),
  recall: (bank, i, ctx) => { target.auto = false; return msgs(ctx, bank, i); },
  fetch: async (api, bank, i) => {
    if (banks[bank][2] === undefined) { await play(api, msgs(api.ctx, bank, i)); return fetchParts(api, BUILT[kind]); }
    return fetchParts(api, BUILT[kind], userAddress(kind, banks[bank][2] + i));
  },
  store: (bank, i, ctx, data) => writeParts(BUILT[kind], data, ctx.deviceId, userAddress(kind, banks[bank][2] + i)),
  scannable: () => false, // the unit has no names to read
  writable: (bank) => banks[bank][2] !== undefined,
  note: (bank) => `${note}${banks[bank][2] === undefined ? '' : ' Store writes the editor\'s version into this memory.'}`,
});
// [value, label, first user memory]
const PATCH_BANKS = [[0, 'A (user)', 0], [1, 'B (user)', 64], [2, 'C (preset)'], [3, 'D (preset)']];
const styleMsgs = (kind) => (ctx, _bank, i) => {
  const inPatch = target.style === 'patch', v = kind === 'beat' ? 64 + i : i;
  const [obj, os, address] = inPatch ? (kind === 'beat' ? ['rhythm', 8, RB + 8] : ['patch', kind === 'arp' ? 27 : 33, PATCH_MODE + (kind === 'arp' ? 27 : 33)]) : ['performance', { arp: 16, beat: 18, chord: 25 }[kind], PERF + { arp: 16, beat: 18, chord: 25 }[kind]];
  const d = (obj === 'performance' || target[obj] === 'patch') && loaded(ctx, obj);
  if (d) d[os] = v;
  return dt1(MODEL, ctx.deviceId, intToAddr(address), [v]);
};
const styleSlots = (kind, label) => slotsOf(kind, { label, banks: [[0, 'User', 0]], count: 64, name: (_b, i) => styleName[kind](i), msgs: styleMsgs(kind), note: 'Play selects it for the sound or performance that plays.' });
const pickTarget = (kind, options, title) => ({ label: 'Edit', title, options: () => options, value: () => target[kind], set: (v) => { target.auto = false; target[kind] = v; } });

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  const mem = new Map();
  const put = (kind, to, d) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(to + p.address - BUILT[kind].parts[0].address + i, d[p.offset + i]); };
  const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
  const copy = (kind, from, to) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) { const o = p.address - BUILT[kind].parts[0].address + i; mem.set(to + o, mem.get(from + o)); } };
  for (const kind of Object.keys(USER)) range(USER[kind][2], (i) => put(kind, userAddress(kind, i), D[kind]));
  put('system', SYSTEM, D.system); put('performance', PERF, D.performance);
  const holds = {}; // what each place plays: patch or rhythm
  const load = (where, at, [msb, lsb, pc]) => { const kind = soundIs(msb), to = at + (kind === 'rhythm' ? RHYTHM_AT : 0); holds[where] = kind; if (lsb || pc >= USER[kind][2]) put(kind, to, D[kind]); else copy(kind, userAddress(kind, pc), to); };
  const at3 = (a) => [mem.get(a), mem.get(a + 1), mem.get(a + 2)];
  const loadParts = () => PART.forEach((p, n) => load(n, partSound(n), at3(p.address + 4)));
  load('patch', PATCH_MODE, at3(SYSTEM + 12)); loadParts();
  for (const [kind, t] of Object.entries(STYLE_TEMP)) for (const a of Object.values(t)) put(kind, a, D[kind]);
  const answers = (a) => { const w = place(a), patch = mem.get(SYSTEM); if (!w) return true; if (a >> 21 === 0x14) return !!patch && w.object === holds.patch; if (a >> 21 === 0x11) return !patch && w.object === holds[(a >> 19) & 3]; return true; };
  const touches = (a, n, from) => a < from + 3 && a + n > from;
  return {
    mem,
    handle(d) {
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x4a, 0x01, 0, 0, 0, 0, 0, 0, 0xf7]];
      if (!isOurs(d)) return null;
      if (d[5] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        const [a, n] = [addrToInt(p.addr), p.data.length];
        p.data.forEach((b, i) => { if (mem.has(a + i) && answers(a + i)) mem.set(a + i, b); });
        if (touches(a, n, SYSTEM + 8)) { copy('performance', userAddress('performance', mem.get(SYSTEM + 10) & 63), PERF); loadParts(); }
        if (touches(a, n, SYSTEM + 12)) load('patch', PATCH_MODE, at3(SYSTEM + 12));
        PART.forEach((q, i) => { if (touches(a, n, q.address + 4)) load(i, partSound(i), at3(q.address + 4)); });
        return [];
      }
      if (d[5] === 0x11) {
        const [a, size, out] = [addrToInt(Array.from(d.slice(6, 10))), addrToInt(Array.from(d.slice(10, 14))), []];
        for (let i = 0; i < size;) { const run = []; while (i < size && mem.has(a + i) && answers(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
        return out;
      }
      return [];
    },
  };
}

const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1];
const hex4 = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
function describe(raw) {
  const p = parseDt1(raw, MODEL);
  if (p) { const w = place(addrToInt(p.addr)); return `${N} DT1 ${hex4(p.addr)} (${p.data.length} bytes)${w ? `: ${w.label}` : ''}${p.ok ? '' : ' checksum error'}`; }
  if (isOurs(raw) && raw[5] === 0x11) return `${N} RQ1 ${hex4(raw.slice(6, 10))} size ${addrToInt(Array.from(raw.slice(10, 14)))}`;
  return null;
}
/** A SysEx file split into the memories it holds (Branch Library). */
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = (p?.ok && place(addrToInt(p.addr))) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: w.key.startsWith('user ') ? w.label : '', msgs: [] });
    items.get(w.key).msgs.push(m);
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ the editor
const TR = sh32Translator({ patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt, defaults, byOs, PART, KEYS, waves: fw.WAVES, drums: split(fw.DRUMS), ins: fw.INS_FX, rev: fw.REV_FX, fxFirst });
const syx = (kind, sends = true) => ({
  init: () => defaults(BUILT[kind]), params: BUILT[kind].params, size: BUILT[kind].size,
  receive: (raw, data) => { const d = Uint8Array.from(data); return lay(BUILT[kind], d, raw) ? d : null; },
  ...(sends ? { sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts(BUILT[kind], d, ctx.deviceId) } } : {}),
  toSyx: (d, ctx) => writeParts(BUILT[kind], d, ctx.deviceId, BUILT[kind].parts[0].address).flat(),
  fromSyx: fromSyx(kind), fetch: (api) => fetchParts(api, BUILT[kind]),
});
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
const PLURAL = { patch: 'User patches', rhythm: 'User rhythm sets', performance: 'User performances', arp: 'Arpeggio styles', beat: 'Rhythm styles', chord: 'Chord forms' };
const dumpOf = (kind) => range(USER[kind][2], (i) => ({ label: `${LABEL[kind]} ${slotName(kind, i)}`, entry: PLURAL[kind], group: PLURAL[kind], bytes: ask(userAddress(kind, i), USER[kind][1]) }));
const STEPS = (what) => Object.fromEntries(range(16, (n) => [`Note ${n + 1}`, { steps: { lanes: { '': 'Velocity' }, end: (d) => d[0] * 16 + d[1] }, wide: true, note: `${what} A dash is a rest, TIE holds the step before. Steps after the length do not play.` }]));
const styleTarget = pickTarget('style', [['patch', 'Patch mode'], ['perform', 'Performance mode']], 'Each mode plays its own');
const KEEP = 'Another selection replaces it: Store keeps it in a user memory.';

const def = {
  unitSetup: [
    { name: 'Device ID', value: '17', where: 'switch the unit on while you hold [5], then [VALUE]', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true, more: 'It is 17 when the unit leaves the factory. Switch the unit off and on after a change.' },
    { name: 'REMOTE', value: 'Off', where: 'FX/SYSTEM knob to SYSTEM, then the button above REMOTE', need: 'notes on the channel of each part.', more: 'With REMOTE on, the unit plays every channel as its own buttons.' },
    { name: 'TxM', value: 'Mode 1', where: 'switch the unit on while you hold [4/D], then [VALUE]', need: 'this editor to follow the knobs and sliders of the unit.', more: 'In Mode 2 the unit sends controllers instead. Switch the unit off and on after a change.' },
    { name: 'MIDI THRU', value: 'Off', where: 'FX/SYSTEM knob to SYSTEM, then the button above MIDI THRU', need: 'clean answers from the unit.', more: 'With MIDI THRU on, the unit sends back what this editor sends.' },
  ],
  coverage: 'Edits patches, rhythm sets, performances of four parts, arpeggio and rhythm styles, chord forms and the system settings, in the unit\'s memories too. Checked with routines of its own OS 1.06 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 40,
  // the unit loads the sound it is told to select, and writes user memories
  gapAfter: (raw) => {
    const p = isOurs(raw) ? parseDt1(raw, MODEL) : null;
    if (!p?.ok) return 0;
    const [a, n] = [addrToInt(p.addr), p.data.length];
    return a < 15 || PART.some((q) => a < q.address + 7 && a + n > q.address + 4) ? 150 : 0;
  },
  speedTest: { target: { object: 'patch', label: 'Patch' } },
  describe, simulate, libraryItems,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x4a && raw[7] === 0x01,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: isOurs,
  isRequest: (raw) => isOurs(raw) && raw[5] === 0x11,
  fullDump: ['System', ...Object.keys(USER).flatMap(dumpOf), 'Performance being played', { request: 'Sound of patch mode', entry: 'Sounds being played' }, ...range(PARTS, (p) => ({ request: `Sound of part ${p + 1}`, entry: 'Sounds being played' }))],
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...syx('patch'), cols: 3,
      toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
      sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter and amp' }, { key: 'lfo', label: 'LFOs' }, { key: 'play', label: 'Playing' }, { key: 'fx', label: 'Effects' }],
      layout: ['OSC 1', 'OSC 2', 'Oscillators', 'Pitch envelope', 'Filter', 'Filter envelope', 'Amp envelope', 'LFO 1', 'LFO 2', 'Patch', 'Voices', 'Portamento', 'Bend and modulation', 'Arpeggio', 'Chord memory', 'Effect switches', 'INS-FX', 'REV/DELAY'].map((group) => ({ group })),
      generator: { exclude: ['Bend and modulation', 'Arpeggio', 'Chord memory'], parts: [{ key: 'osc', label: 'Oscillators', sections: ['osc'] }, { key: 'filter', label: 'Filter and amp', sections: ['filter'] }, { key: 'lfo', label: 'LFOs', sections: ['lfo'] }, { key: 'play', label: 'Playing', sections: ['play'] }, { key: 'fx', label: 'Effects', sections: ['fx'] }] },
      target: pickTarget('patch', [['patch', 'Patch mode'], ...range(PARTS, (p) => [String(p), `Performance part ${p + 1}`])], 'The patch of patch mode, or the one a performance part plays'),
      note: `Edits the patch being played, heard at once. ${KEEP}`,
      slots: slotsOf('patch', { label: 'Patches', banks: PATCH_BANKS, count: 64, name: (b, i) => patchName(b > 1, (b & 1) * 64 + i), msgs: (ctx, b, i) => selectMsgs(ctx, 'patch', 87, b > 1 ? 64 : 0, (b & 1) * 64 + i), note: 'Play selects it. The unit has no names for its own patches.' }),
    },
    {
      key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', autoLoad: true, ...syx('performance'), cols: 3,
      toCommon: (d) => TR.perfToCommon(d), fromCommon: (c, base) => TR.perfFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, ...range(PARTS, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))], sectionLabel: 'Part',
      multi: {
        page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [{ label: 'Receive', params: ['Receive switch'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Patch', params: ['Bank', 'Patch'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }],
        note: `The ${N} plays these parts in performance mode (System page: Sound mode). Only part 4 takes a rhythm set. Store the performance to keep the setup.`,
      },
      note: 'Edits the performance being played. To edit the sound of a part, choose the part under Edit on the Patch or Rhythm set page.',
      slots: slotsOf('performance', { label: 'Performances', banks: [[0, 'User', 0]], count: 64, name: (_b, i) => perfName(i), msgs: (ctx, _b, i) => selectMsgs(ctx, 'performance', 85, 0, i), note: 'Play selects it.' }),
    },
    {
      key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', ...syx('rhythm'), cols: 3,
      toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, { key: 'fx', label: 'Effects' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `Key ${k} ${noteName(k)}` }))], sectionLabel: 'Key',
      layout: ['Rhythm set', 'Effect switches', 'Rhythm style', 'INS-FX', 'REV/DELAY', 'Wave', 'Key', 'Effects', 'Pitch envelope', 'Filter', 'Filter envelope', 'Amp envelope'].map((group) => ({ group })),
      target: pickTarget('rhythm', [['patch', 'Patch mode'], ['3', 'Performance part 4']], 'The rhythm set of patch mode, or the one part 4 plays'),
      note: `Edits the rhythm set being played, one key at a time. ${KEEP}`,
      slots: slotsOf('rhythm', { label: 'Rhythm sets', banks: [[0, 'User', 0], [1, 'Preset']], count: 2, name: (b, i) => kitName(b, i), msgs: (ctx, b, i) => selectMsgs(ctx, 'rhythm', 86, b ? 64 : 0, i), note: 'Play selects it.' }),
    },
    {
      key: 'arp', page: 'Arpeggio style', icon: '⋰', label: 'Arpeggio style', mainlib: false, ...syx('arp'), cols: 3, sections: [{ key: 'notes', label: 'Notes' }], groupInfo: STEPS('How hard each step plays the note.'), target: styleTarget,
      note: 'Up to 16 notes and 32 steps. The notes give the order; the keys you hold give the pitches.', slots: styleSlots('arp', 'Arpeggio styles'),
    },
    {
      key: 'beat', page: 'Rhythm style', icon: '▥', label: 'Rhythm style', mainlib: false, ...syx('beat'), cols: 3, sections: [{ key: 'notes', label: 'Notes' }], groupInfo: STEPS('How hard each step plays the key.'), target: styleTarget,
      note: 'Up to 16 keys of the rhythm set and 32 steps. In patch mode it plays only with a rhythm set.', slots: styleSlots('beat', 'Rhythm styles'),
    },
    {
      key: 'chord', page: 'Chord form', icon: '♫', label: 'Chord form', mainlib: false, ...syx('chord'), sections: [{ key: 'notes', label: 'Notes' }], cols: 3, target: styleTarget,
      note: 'The notes one key plays with the chord memory on.', slots: styleSlots('chord', 'Chord forms'),
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...syx('system', false), cols: 3, sections: [{ key: 'system', label: 'System' }],
      note: 'The Mode card is what the unit plays now: changing it switches the unit. The unit saves these settings at once.',
    },
  ],
  requests: [
    { label: 'System', bytes: ask(SYSTEM, 18) }, { label: 'Performance being played', bytes: ask(PERF, A('00 01 00 00')) }, { label: 'Sound of patch mode', bytes: ask(PATCH_MODE, A('00 20 00 00')) },
    ...range(PARTS, (p) => ({ label: `Sound of part ${p + 1}`, bytes: ask(partSound(p), A('00 20 00 00')) })),
    ...Object.keys(USER).map((k) => ({ label: PLURAL[k], bytes: ask(USER[k][0], USER[k][2] * USER[k][1]) })),
  ],
  templates: [{ label: 'Patch mode', bytes: (ctx) => setMode(ctx, true) }, { label: 'Performance mode', bytes: (ctx) => setMode(ctx, false) }],
  _test: { MODEL, BUILT, USER, PART, KEYS, FX, LOOKS, defaults, place, target, userAddress, writeParts, fxFirst, fxLabel, selectMsgs, partSound, byOs, look, RHYTHM_AT, PATCH_MODE, PERF },
};

export default def;
