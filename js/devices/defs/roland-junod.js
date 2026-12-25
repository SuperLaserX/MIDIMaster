// Roland JUNO-D (2004): patches of two tones, rhythm sets, performances of sixteen parts, arpeggio templates, chord sets, the mode and the
// system settings over SysEx, from the parameter tables of its own OS 1.04 (roland-junod-fw.js). docs/devices/roland-junod.md
//
// Patch mode plays one sound, a patch or a rhythm set; performance mode has sixteen parts, each with either. The unit answers only for the
// kind of sound that a place holds. A request may cover many blocks: the unit answers block by block. User memories take a write at any
// time, as when the unit's own "XFER to MIDI" is played back into it.

import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { byteName, charRange } from '../generic/namefield.js';
import * as fw from './roland-junod-fw.js';
import { junodTranslator } from './roland-junod-translate.js';

const N = 'JUNO-D', MODEL = [0x00, 0x64], ZERO = 32768, NAME = 12;
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const split = (s) => s.split('|');
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const KEYS = range(88, (i) => 21 + i), PARTS = 16;
const signed = (v, dec = 0) => (v > 0 ? '+' : '') + v.toFixed(dec);
const num3 = (n) => String(n).padStart(3, '0');

// ------------------------------------------------------------------ sounds and their banks
const PATCHES = fw.PATCHES.map(split), KITS = split(fw.KITS), PERFORMANCES = split(fw.PERFORMANCES), TONES = split(fw.TONES), CATEGORIES = split(fw.CATEGORIES);
const CATEGORY_OF = fw.PATCH_CATEGORIES.map((s) => s.split(' ').map(Number)), KIT_KEYS = fw.KIT_KEYS.map((s) => s.split(' ').map(Number));
const PHRASES = fw.PHRASES.map(split), CHORDS = split(fw.CHORDS), STYLES = split(fw.STYLES).map((s) => { const [name, n] = s.split(':'); return [name, Number(n)]; });
/** The GM2 sounds again as banks 121/0-9: how many variations each program has (a: 10). The unit's preset banks 4 and 5 hold them in this order. */
const GM2_COUNT = '32224542111221314313221144234232121111542111112131212224231222431111111111111111351121121212111111211131211211111112223132646a64';
const GM2 = (() => { const all = [...PATCHES[3], ...PATCHES[4]]; let at = 0; return [...GM2_COUNT].map((c) => { const n = parseInt(c, 16); at += n; return all.slice(at - n, at); }); })();
const GM2_KITS = { 0: 11, 8: 12, 16: 13, 24: 14, 25: 15, 32: 16, 40: 17, 48: 18, 56: 19 };
/** Banks by kind: bank select numbers, the list label, how many, the user memory it starts at or the names. */
const BANKS = {
  patch: [{ msb: 87, lsb: 0, label: 'User', count: 128, user: true }, ...range(5, (b) => ({ msb: 87, lsb: 64 + b, label: `Preset ${b + 1}${b > 2 ? ' (GM2)' : ''}`, count: 128, known: PATCHES[b] }))],
  rhythm: [{ msb: 86, lsb: 0, label: 'User', count: 2, user: true }, { msb: 86, lsb: 64, label: 'Preset', count: 20, known: KITS }],
  performance: [{ msb: 85, lsb: 0, label: 'User', count: 8, user: true }, { msb: 85, lsb: 64, label: 'Preset', count: 32, known: PERFORMANCES }],
};
const bankAt = (kind, msb, lsb) => BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb);
const soundIs = (msb) => (msb === 86 || msb === 120 ? 'rhythm' : 'patch');
const soundName = (kind, b, i, ctx) => (b.user ? ctx?.names?.[kind]?.get(`0:${i}`) : b.known?.[i]) ?? '';
/** The bank and program of a sound as a list of the numbers and names in that bank. */
function programs(kind, msb, lsb, ctx) {
  const b = BANKS[kind][bankAt(kind, msb, lsb)];
  if (b) return range(b.count, (i) => [i, `${num3(i + 1)} ${soundName(kind, b, i, ctx)}`.trim()]);
  if (msb === 120) return Object.entries(GM2_KITS).map(([pc, k]) => [Number(pc), `${num3(Number(pc) + 1)} ${KITS[k]}`]);
  if (msb === 121) return range(128, (i) => [i, `${num3(i + 1)} ${GM2[i][lsb] ?? ''}`.trim()]);
  return range(128, (i) => [i, num3(i + 1)]);
}
const bankLabel = (msb, lsb) => (msb === 120 ? 'GM2 rhythm sets' : msb === 121 ? `GM2 variation ${lsb + 1}` : `Bank ${msb}/${lsb}`);

// ------------------------------------------------------------------ address map
const SETUP = 0, SYSTEM = A('01 00 00 00'), PERF = A('10 00 00 00'), PATCH_MODE = A('18 00 00 00'), RHYTHM_AT = A('00 01 00 00'), NAME_AT = A('00 00 10 00');
const PART_STEP = A('00 02 00 00'), partSound = (p) => A('11 00 00 00') + p * PART_STEP;
const ARP = A('1A 00 00 00'), CHORD = A('1C 00 00 00'), STEP = A('00 01 00 00');
/** User memories: first address, how many. They lie STEP apart. */
const USER = { performance: [A('20 00 00 00'), 8], patch: [A('30 00 00 00'), 128], rhythm: [A('40 00 00 00'), 2], arp: [A('50 00 00 00'), 8], chord: [A('60 00 00 00'), 8] };
const userAddress = (kind, i) => USER[kind][0] + i * STEP;
const LABEL = { setup: 'Mode', system: 'System', patch: 'Patch', rhythm: 'Rhythm set', performance: 'Performance', arp: 'Arpeggio', chord: 'Chord set' };
const MODES = ['Performance', 'Patch', 'GM1', 'GM2', 'GS'];

// What the pages edit: patch mode, or a part of the performance. auto: follow the mode the unit is in until the user chooses.
const target = { patch: 'patch', rhythm: 'patch', auto: true };
const soundAt = (kind) => (target[kind] === 'patch' ? PATCH_MODE : partSound(Number(target[kind]))) + (kind === 'rhythm' ? RHYTHM_AT : 0);

// ------------------------------------------------------------------ parameters
const KEEP_CASE = /^(MFX|LFO|OD|GM\d|GS|EQ|EP|LPF|BPF|HPF|HF|RxCH|MIDI|INT|D|A|B|Q)$/;
/** The OS's words in sentence case. */
const nice = (s) => { const t = s.split(' ').map((w) => (KEEP_CASE.test(w) ? w : w.toLowerCase())).join(' '); return t.charAt(0).toUpperCase() + t.slice(1); };
/** What a control shows, from the texts of a row. */
function look(texts, min, max) {
  if (texts === 'pan') return { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') };
  if (texts === 'note') return { format: noteName };
  const s = typeof texts === 'number' ? fw.LISTS[texts] : texts;
  if (typeof s === 'string') {
    if (s.startsWith('RANDOM|')) return { format: (v) => (!v ? 'Random' : v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') };
    if (s.startsWith('REAL|')) return { format: (v) => (v ? String(v) : 'As played') };
    const ends = /^([A-Z])100:0([A-Z])\|/.exec(s);
    if (ends) return { format: (v) => `${ends[1]}${100 - v}:${v}${ends[2]}` };
    const list = split(s);
    if (list[0] === 'OFF' && list[1] === 'note21') return { format: (v) => (v > min ? noteName(v) : 'Off') };
    if (list.length > 40) return { format: (v) => list[v - min] ?? String(v) };
    return { options: list.map((x, i) => [min + i, /\d/.test(x) && !/^(PART|MFX)/.test(x) ? x : nice(x)]) };
  }
  const [first, step, dec, sign, unit, tail] = s, words = tail ? split(tail) : [], end = max - words.length;
  if (first === min && step === 1 && !unit) return {};
  return { format: (v) => { if (v > end) return words[v - end - 1]; const x = first + (v - min) * step; return (sign ? signed(x, dec) : x.toFixed(dec)) + (unit ? ` ${unit}` : ''); } };
}
const listed = (names, from = 0) => ({ options: names.map((s, i) => [from + i, s]) });
const CHANNELS = range(16, (i) => String(i + 1)), BOTH = listed(['Upper tone', 'Lower tone', 'Both']);
const CONTROLS = listed(['Modulation', 'Portamento time', 'Volume', 'Balance', 'Pan', 'Expression', 'Portamento', 'Sostenuto', 'Soft', 'Resonance', 'Release time', 'Attack time', 'Cutoff', 'Decay time', 'LFO rate', 'LFO depth', 'LFO delay', 'Chorus send', 'Reverb send', 'MFX control 1', 'MFX control 2', 'Aftertouch']);
const more = (...x) => ({ options: [...CONTROLS.options, ...x.map((s, i) => [22 + i, s])] });
const KNOB = { ...more('Edits the patch'), help: 'What the knob sends. "Edits the patch": it changes the setting printed beside it.' };
const TEMPERAMENT = listed(['Equal', 'Just, major in C', 'Just, minor in C', 'Arabic']);
const chorusCard = [
  ['Type', 'Chorus', 'Type', listed(['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback chorus', 'Flanger', 'Short delay', 'Short delay (feedback)'])], ['Pre-LPF', 'Chorus', 'Pre-LPF', { help: 'Higher values make the sound that goes into the chorus darker.' }],
  ['Send Lvl to Rev', 'Chorus', 'Send to reverb'], [/^(Level|Feedback|Delay|Rate|Depth)$/, 'Chorus', '$1'],
];
const reverbCard = [
  ['Type', 'Reverb', 'Type', listed(['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning delay'])], ['Character', 'Reverb', 'Character', { options: range(8, (i) => [i, String(i)]) }],
  ['Pre-LPF', 'Reverb', 'Pre-LPF', { help: 'Higher values make the sound that goes into the reverb darker.' }], ['Delay Feedback', 'Reverb', 'Delay feedback', { help: 'For the types Delay and Panning delay.' }], [/^(Level|Time)$/, 'Reverb', '$1'],
];
/** [name in the OS (a pattern), card, label, more]: the first that fits. $1 is what the pattern caught. */
const LOOKS = {
  setup: [
    ['Mode Select', 'Mode', 'Mode', { ...listed(MODES), help: 'GM1, GM2 and GS are for songs made for those sounds.' }], ['MFX Switch', 'Effects', 'Multi-effects', listed(['Off', 'On'])], ['Chorus Switch', 'Effects', 'Chorus'], ['Reverb Switch', 'Effects', 'Reverb'],
    ['Arpeggio Switch', 'Phrase and arpeggio', 'Phrase / arpeggio'], ['Arpeggio Group', 'Phrase and arpeggio', 'Group'], ['Arpeggio Number', 'Phrase and arpeggio', 'Template'], ['Chord Switch', 'Chord memory', 'Chord memory'], ['Chord Group', 'Chord memory', 'Group'], ['Chord Number', 'Chord memory', 'Chord set'],
    ['D Beam Assign', 'D Beam', 'Function', more('Bend up', 'Bend down', 'Sequencer start / stop', 'Solo synth', 'Active expression')], ['Sens', 'D Beam', 'Sensitivity'], ['Polarity', 'D Beam', 'Polarity'],
  ],
  system: [
    ['Master Tune', 'Tuning', 'Master tune', { help: 'In cents. 0 is A4 = 440 Hz.' }], ['Master Key Sft', 'Tuning', 'Key shift'], ['Master Level', 'Tuning', 'Master level'], ['Hold Pedal', 'Pedals and lever', 'Hold pedal polarity'],
    ['Pedal', 'Pedals and lever', 'Control pedal', more('Sequencer start / stop', 'Tap tempo')], ['Mod', 'Pedals and lever', 'Modulation lever', CONTROLS], [/^C([123])$/, 'Control knobs', 'Knob $1', KNOB],
    ['Type', 'Patch mode scale', 'Type', TEMPERAMENT], [/^Tune (.*)$/, 'Patch mode scale', '$1', { help: 'In cents.' }],
    ['Rx Prog Chg', 'MIDI receive', 'Program changes'], ['Rx Bank Sel', 'MIDI receive', 'Bank select'], ['Patch Rx Ch', 'MIDI receive', 'Patch mode channel', listed(CHANNELS)], ['Perform Ctrl Ch', 'MIDI receive', 'Performance control channel', { ...listed([...CHANNELS, 'Off']), help: 'Program changes on this channel select performances.' }],
    ['Clock Source', 'MIDI receive', 'Clock', { ...listed(['Internal', 'MIDI']), help: 'MIDI: arpeggios and effects in note lengths wait for a clock from outside.' }], ['System Tempo', 'MIDI receive', 'Tempo'],
    ['Tx Prog Chg', 'MIDI send', 'Program changes'], ['Tx Bank Sel', 'MIDI send', 'Bank select'], ['Patch Tx Ch', 'MIDI send', 'Patch mode channel', listed([...CHANNELS, 'As received', 'Off'])],
  ],
  perform: [
    [/^Voice Rsv (\d+)/, 'Voice reserve', 'Part $1', { help: 'Voices kept free for the part. The unit has 64.' }], ['Level', 'Performance', 'Level'],
    ['MFX Source', 'Performance', 'Multi-effects from', { ...listed(['The performance', ...range(16, (i) => `Part ${i + 1}`)]), help: 'A part: the multi-effects of its sound are used.' }],
  ],
  part: [
    ['Level', 'Part', 'Level'], ['Pan', 'Part', 'Pan'], ['MFX Switch', 'Part', 'Multi-effects', listed(['Off', 'On'])], ['Chorus Send Lvl', 'Part', 'Chorus send'], ['Reverb Send Lvl', 'Part', 'Reverb send'],
    ['Receive Ch', 'MIDI', 'Channel', listed(CHANNELS)], ['Receive Sw', 'MIDI', 'Receive'], ['Receive Prg Chg', 'MIDI', 'Program changes'], ['Receive Bank Sel', 'MIDI', 'Bank select'],
    ['Type', 'Scale', 'Type', TEMPERAMENT], [/^Tune (.*)$/, 'Scale', '$1', { help: 'In cents.' }],
  ],
  patch: [
    ['Category', 'Patch', 'Category', { options: CATEGORIES.map((s, i) => [i, s]) }], ['Patch Level', 'Patch', 'Level'], ['Active Exp Sw', 'Patch', 'Active expression', { help: 'Expression brings in the second tone as well as the volume.' }],
    ['Key Mode', 'Keys', 'Key mode', { ...listed(['Single', 'Split', 'Dual']), relayout: true, help: 'Single plays the upper tone. Split plays the lower tone below the split point. Dual plays both.' }], ['Tone Balance', 'Keys', 'Tone balance', { help: 'Below 0: more of the lower tone. Above 0: more of the upper tone.' }],
    ['Split Point', 'Keys', 'Split point'], ['Split Arp', 'Keys', 'Arpeggio plays', { ...BOTH, help: 'With the key mode Split.' }], ['Solo Switch', 'Keys', 'Solo', { ...listed(['Off', 'On', 'Upper tone', 'Lower tone']), help: 'Solo plays one note at a time.' }],
    ['ModulationDst', 'Destinations', 'Modulation', BOTH], ['PitchBend Dst', 'Destinations', 'Pitch bend', BOTH], ['Modify Dest', 'Destinations', 'Panel knobs', BOTH], ['ExpressionDst', 'Destinations', 'Expression', BOTH],
  ],
  tone: [
    ['No.', 'Tone', 'Tone'], ['Tone Pan', 'Tone', 'Pan'], ['MFX Switch', 'Tone', 'Multi-effects', listed(['Off', 'On'])], ['Chorus Send Lvl', 'Tone', 'Chorus send'], ['Reverb Send Lvl', 'Tone', 'Reverb send'],
    ['Coarse Tune', 'Pitch', 'Coarse tune'], ['Fine Tune', 'Pitch', 'Fine tune', { help: 'In cents.' }], ['Pitch Bend Range', 'Pitch', 'Bend range'], ['Portamento Sw', 'Pitch', 'Portamento'], ['Portamento Time', 'Pitch', 'Portamento time'],
    ['LFO Rate', 'LFO', 'Rate'], ['LFO Depth', 'LFO', 'Depth'], ['LFO Delay', 'LFO', 'Delay'], ['Filter LFO', 'LFO', 'Goes to', listed(['Pitch', 'Filter'])],
    ['Cutoff Freq', 'Filter', 'Cutoff'], ['Resonance', 'Filter', 'Resonance'], [/^(Attack|Decay|Release) Time/, 'Envelope', '$1 time'], ['Velo Sens Depth', 'Velocity', 'Depth', { help: 'How much the velocity changes the loudness.' }], ['Velo Sens Ofs', 'Velocity', 'Offset', { help: 'Added to every velocity.' }],
  ],
  rhythm: [['Original Rhythm Number', 'Rhythm set', 'Sounds of', { options: KITS.map((k, i) => [i, `${i + 1} ${k}`]), dynamic: (d) => (d[12] < KITS.length ? {} : { options: [...KITS.map((k, i) => [i, `${i + 1} ${k}`]), [d[12], String(d[12] + 1)]] }), relayout: true, control: 'list', help: 'The preset rhythm set that gives each key its sound.' }]],
  drum: [['Pitch', 'Keys', 'Pitch'], ['Level', 'Keys', 'Level'], ['Pan', 'Keys', 'Pan'], ['Reverb Send Lvl', 'Keys', 'Reverb send'], ['Chorus Send Lvl', 'Keys', 'Chorus send']],
  arp: [
    ['Arpeggio Style Group', 'Style', 'Group', { relayout: true }], ['Style', 'Style', 'Style'], ['Variation', 'Style', 'Variation'],
    ['Motif', 'Style', 'Motif', { ...listed(['Up', 'Down', 'Up and down', 'Random', 'Note order', 'Glissando', 'Chord', 'Auto 1', 'Auto 2', 'Phrase']), help: 'The order of the notes. Phrase: one key plays a whole phrase.' }], ['Octave Range', 'Style', 'Octave range'],
    ['Accent Rate', 'Feel', 'Accent rate', { help: 'In percent. 100 gives the strongest groove.' }], ['Shuf Rate', 'Feel', 'Shuffle rate', { help: 'In percent. 50 is even time.' }], ['Shuf Resolution', 'Feel', 'Shuffle on', listed(['16th notes', '8th notes'])],
    ['Hold', 'Playing', 'Hold'], ['Kbd Velocity', 'Playing', 'Velocity', { help: '"As played" follows how hard you play.' }], ['Key Trigger', 'Playing', 'Key trigger', { help: 'On: it starts when you press the key. Off: it waits for the beat.' }],
  ],
  chord: [[/^Chord Pattern Assign (\d)/, '', 'Note $1']],
  perfCho: chorusCard, patchCho: chorusCard, rhythmCho: chorusCard, perfRev: reverbCard, patchRev: reverbCard, rhythmRev: reverbCard,
};
const lookOf = (block, name) => {
  for (const [re, card, label, extra] of LOOKS[block]) {
    const m = typeof re === 'string' ? (re === name ? [name] : null) : re.exec(name);
    if (m) return { group: card.replace('$1', m[1]), label: label.replace('$1', m[1]), ...extra };
  }
  return null; // bank and program numbers: soundPicker
};

// ------------------------------------------------------------------ multi-effects
const FX = { rows: fw.MFX, params: 20, at: 5, size: 85 };
const FX_NAMES = split('Off|Stereo EQ|Overdrive|Distortion|Phaser|Spectrum|Enhancer|Auto wah|Rotary|Compressor|Limiter|Hexa-chorus|Tremolo chorus|Space-D|Stereo chorus|Stereo flanger|Step flanger|Stereo delay|Long delay|Modulation delay|3 tap delay|4 tap delay|Time control delay|2 voice pitch shifter|Feedback pitch shifter|Reverb|Gated reverb|Overdrive > chorus|Overdrive > flanger|Overdrive > delay|Distortion > chorus|Distortion > flanger|Distortion > delay|Enhancer > chorus|Enhancer > flanger|Enhancer > delay|Chorus > delay|Flanger > delay|Chorus > flanger|Chorus / delay|Flanger / delay|Chorus / flanger|Lo-fi|Slicer|Tremolo|Auto pan|Tumbling delay|Feedback ripper');
const WORDS = { Cho: 'Chorus', Flg: 'Flanger', FLNG: 'Flanger', CHO: 'Chorus', Dly: 'Delay', DLY: 'Delay', Treml: 'Tremolo', Freq: 'Frequency', Dev: 'Deviation', Bal: 'Balance', Dist: 'Distortion', DIST: 'Distortion', LVL: 'Level', 'S-RateDown': 'Sample rate down', Mod: 'Modulation', Mid1: 'Mid 1', Mid2: 'Mid 2', Accel: 'Acceleration', SENS: 'Sensitivity', Sens: 'Sensitivity' };
const fxLabel = (s) => nice(s.replace(/^Band(\d)$/, 'Band $1').split(' ').map((w) => WORDS[w] ?? w).join(' '));
/** The first values of a type: control 1 and 2, then the twenty parameters. */
const fxFirst = (t) => [...fw.MFX[t][1].slice(0, 2), ...range(FX.params, (k) => ZERO + (fw.MFX[t][2][k]?.[1] ?? 0)).flatMap((v) => [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15])];
const FX_ROW = [['Type', 0, 1, 0, fw.MFX.length - 1, 0], ['Chorus send', 1, 1, 0, 127, 0, [0, 1, 0, 0, '']], ['Reverb send', 2, 1, 0, 127, 0, [0, 1, 0, 0, '']], ['Control 1', 3, 1, 0, 2, 0], ['Control 2', 4, 1, 0, 2, 0]];

// ------------------------------------------------------------------ building the objects
const NAMED = ['perform', 'patch', 'rhythm', 'name'];
/** blocks: {row, key, address, section, group}. rebase: where the object lies now. */
function build(blocks, rebase = (a) => a) {
  const params = [], parts = [];
  let size = 0;
  for (const b of blocks) {
    const rows = b.fx ? FX_ROW : b.row === 'name' ? [] : fw.ROWS[b.row], base = size, length = b.fx ? FX.size : b.row === 'name' ? NAME : rows.at(-1)[1] + rows.at(-1)[2];
    const add = (p) => {
      const q = { section: b.section, ...p, key: `${b.key}_${p.at}`, offset: base + p.at, address: b.address + p.at, block: b.row };
      const n = q.nibbles || 1;
      q.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(rebase(q.address)), Array.from(d.slice(q.offset, q.offset + n)));
      params.push(q);
    };
    if (NAMED.includes(b.row)) for (let i = 0; i < NAME; i++) add({ os: `Name ${i + 1}`, at: i, min: 32, max: 127, default: 32, group: 'Name', label: `Name ${i + 1}`, hidden: true });
    for (const [os, at, n, min, max, def, texts] of rows) {
      const own = b.fx ? { group: 'Multi-effects', label: os } : lookOf(b.row, os);
      const p = { os, at, min, max, default: def, ...(n > 1 ? { nibbles: n } : {}), ...(texts === undefined ? {} : look(texts, min, max)), ...(own ?? { group: 'Sound', label: os, hidden: true }) };
      if (p.options) delete p.format;
      if (b.group) p.group = b.group;
      if (b.fx && !at) {
        Object.assign(p, {
          options: FX_NAMES.map((s, i) => [i, `${String(i).padStart(2, '0')} ${s}`]), relayout: true, help: 'A new type starts with its own first values.',
          after: (d, v) => { d.set(fxFirst(v), base + 3); return null; },
          send: (v, ctx, d, from) => dt1(MODEL, ctx.deviceId, intToAddr(rebase(b.address)), [v, d[base + 1], d[base + 2], ...(from ? d.slice(base + 3, base + length) : fxFirst(v))]),
        });
      }
      if (b.fx && at > 2) Object.assign(p, { help: `What MFX control ${at - 2} changes, for a knob, a pedal or the D Beam set to it.`, options: range(3, (i) => [i, String(i)]), dynamic: (d) => { const l = split(fw.MFX[Math.min(d[base], fw.MFX.length - 1)][1][2]); return { hidden: l.length < 2, max: l.length - 1, options: l.map((s, i) => [i, fxLabel(s)]) }; } });
      add(p);
    }
    if (b.fx) {
      for (let k = 0; k < FX.params; k++) {
        add({
          at: FX.at + 4 * k, nibbles: 4, bias: ZERO, min: 0, max: Math.max(...fw.MFX.map(([, , l]) => l[k]?.[3] ?? 0)), default: 0, group: 'Multi-effects', label: `Parameter ${k + 1}`, fxParam: k,
          dynamic: (d) => { const p = fw.MFX[Math.min(d[base], fw.MFX.length - 1)][2][k]; return p ? { label: fxLabel(p[0]), min: p[2], max: p[3], ...look(p[4], p[2], p[3]) } : { hidden: true }; },
        });
      }
    }
    parts.push({ row: b.row, fx: !!b.fx, key: b.key, address: b.address, offset: base, size: length, section: b.section });
    size += length;
  }
  return { size, params, parts, rebase };
}
const byOs = (built, part, os) => { const p = built.params.find((x) => x.offset >= part.offset && x.offset < part.offset + part.size && (typeof os === 'string' ? x.os === os : os.test(x.os))); if (!p) throw new Error(`${N}: no ${os}`); return p; };

/** Bank and number of a sound as two lists, in place of the three bytes MSB, LSB and program. */
function soundPicker(built, part, first, kinds, labels, extra = {}) {
  const [at, i] = [part.offset + first, built.params.findIndex((p) => p.offset === part.offset + first)];
  const base = built.params[i], several = kinds.length > 1;
  const banks = kinds.flatMap((k) => BANKS[k].map((b) => [b.msb * 128 + b.lsb, `${several && k === 'rhythm' ? 'Rhythm: ' : ''}${several && k === 'rhythm' ? b.label.toLowerCase() : b.label}`]));
  const bankOf = (d) => d[at] * 128 + d[at + 1], now = (list, v, label) => (list.some(([x]) => x === v) ? list : [...list, [v, label]]);
  const bytes = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(base.address)), Array.from(d.slice(at, at + 3)));
  const kindOf = (d) => (several ? soundIs(d[at]) : kinds[0]);
  const shared = { section: base.section, group: 'Sound', block: base.block, address: base.address, nibbles: undefined, send: bytes, ...extra };
  built.params.splice(i, 3,
    { ...shared, key: base.key, at: first, offset: at, size: 2, label: labels[0], min: 0, max: 16383, default: base.default * 128 + 64, relayout: true, get: bankOf, set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; const l = programs(kindOf(d), d[at], d[at + 1]); if (!l.some(([x]) => x === d[at + 2])) d[at + 2] = l[0][0]; }, options: banks, dynamic: (d) => ({ options: now(banks, bankOf(d), bankLabel(d[at], d[at + 1])) }) },
    { ...shared, key: built.params[i + 2].key, at: first + 2, offset: at + 2, label: labels[1], min: 0, max: 127, default: 0, program: true, options: range(128, (n) => [n, num3(n + 1)]), dynamic: (d, ctx) => ({ options: now(programs(kindOf(d), d[at], d[at + 1], ctx), d[at + 2], num3(d[at + 2] + 1)) }) });
}

const fxBlocks = (kind, base) => [
  { row: 'mfx', fx: true, key: 'm', address: base + A('00 00 02 00'), section: 'fx' }, { row: `${kind}Cho`, key: 'c', address: base + A('00 00 04 00'), section: 'fx' }, { row: `${kind}Rev`, key: 'r', address: base + A('00 00 06 00'), section: 'fx' },
];
const patchBuilt = build([
  { row: 'patch', key: 'p', address: PATCH_MODE, section: 'common' }, ...fxBlocks('patch', PATCH_MODE),
  ...['upper', 'lower'].map((section, i) => ({ row: 'tone', key: `t${i + 1}`, address: PATCH_MODE + NAME_AT + 128 * i, section })),
], (a) => a - PATCH_MODE + soundAt('patch'));
{
  const toneList = range(640, (i) => [i, `${num3(i + 1)} ${TONES[i]}`]);
  const [common, , , , ...tones] = patchBuilt.parts, mode = common.offset + 13;
  for (const t of tones) Object.assign(byOs(patchBuilt, t, 'No.'), { options: toneList, control: 'list', dynamic: (d) => { const v = d[t.offset] * 256 + d[t.offset + 1] * 16 + d[t.offset + 2]; return v < 640 ? {} : { options: [...toneList, [v, `${v + 1} ${TONES[v] ?? ''}`.trim()]] }; } });
  for (const os of ['Split Point', 'Split Arp']) byOs(patchBuilt, common, os).dynamic = (d) => ({ hidden: d[mode] !== 1 });
}
const RB = PATCH_MODE + RHYTHM_AT;
const rhythmBuilt = build([
  { row: 'rhythm', key: 's', address: RB, section: 'common' }, ...fxBlocks('rhythm', RB),
  ...KEYS.map((k, i) => ({ row: 'drum', key: `k${k}`, address: RB + NAME_AT + 128 * i, section: 'keys' })),
], (a) => a - RB + soundAt('rhythm'));
const TONE_OF = new Map(KEYS.map((k, i) => [k, rhythmBuilt.parts[4 + i]]));
for (const [k, part] of TONE_OF) for (const p of rhythmBuilt.params) if (p.offset >= part.offset && p.offset < part.offset + 5) { p.note = k; p.label = `Key ${k} ${p.label.toLowerCase()}`; }
/** The sound of a key: the rhythm set never says it, the tables of the OS do. */
const keyTone = (d, k) => { const t = KIT_KEYS[d[12]]?.[k - 21]; return t === undefined ? null : t < 0 ? '' : TONES[t]; };
const perfBuilt = build([
  { row: 'perform', key: 'f', address: PERF, section: 'common' }, ...fxBlocks('perf', PERF),
  ...range(PARTS, (n) => ({ row: 'part', key: `p${n + 1}`, address: PERF + NAME_AT + 128 * n, section: `p${n}` })),
]);
const PART = perfBuilt.parts.slice(4);
PART.forEach((part) => soundPicker(perfBuilt, part, 0, ['patch', 'rhythm'], ['Bank', 'Sound']));
const setupBuilt = build([{ row: 'setup', key: 'u', address: SETUP, section: 'setup' }]), sysBuilt = build([{ row: 'system', key: 'y', address: SYSTEM, section: 'system' }]);
{
  const [part] = setupBuilt.parts, p = (os) => byOs(setupBuilt, part, os);
  soundPicker(setupBuilt, part, 1, ['performance'], ['Performance bank', 'Performance'], { group: 'Mode' });
  soundPicker(setupBuilt, part, 4, ['patch', 'rhythm'], ['Patch bank', 'Patch'], { group: 'Mode', help: 'What patch mode plays.' });
  p('Arpeggio Group').relayout = true; p('Chord Group').relayout = true;
  const user = (kind, i, ctx) => `${i + 1} ${ctx?.names?.[kind]?.get(`0:${i}`) ?? ''}`.trim();
  Object.assign(p('Arpeggio Number'), {
    format: undefined, program: true, options: range(9, (i) => [i, String(i + 1)]), help: 'The nine presets belong to the category of the patch that plays.',
    dynamic: (d, ctx) => { if (!d[11]) return { options: range(8, (i) => [i, user('arp', i, ctx)]) }; const c = d[0] === 1 && d[4] === 87 && d[5] >= 64 ? CATEGORY_OF[d[5] - 64]?.[d[6]] : null; return { options: range(9, (i) => [i, `${i + 1} ${PHRASES[c]?.[i] ?? ''}`.trim()]) }; },
  });
  Object.assign(p('Chord Number'), { format: undefined, program: true, options: CHORDS.map((s, i) => [i, `${i + 1} ${s}`]), dynamic: (d, ctx) => (d[14] ? {} : { options: range(8, (i) => [i, user('chord', i, ctx)]) }) });
}
const arpBuilt = build([{ row: 'arp', key: 'a', address: ARP, section: 'arp' }, { row: 'name', key: 'n', address: ARP + NAME_AT, section: 'arp' }]);
{
  const [part] = arpBuilt.parts, p = (os) => byOs(arpBuilt, part, os), count = (d) => (d[1] ? STYLES[d[2]]?.[1] ?? 128 : 128);
  Object.assign(p('Style'), { format: undefined, relayout: true, program: true, options: range(128, (i) => [i, String(i + 1)]), dynamic: (d) => ({ options: d[1] ? [...STYLES.map(([s], i) => [i, `${i + 1} ${s}`]), ...(d[2] >= STYLES.length ? [[d[2], String(d[2] + 1)]] : [])] : range(128, (i) => [i, String(i + 1)]) }) });
  Object.assign(p('Variation'), { help: 'The number of variations is different for each style.', dynamic: (d) => ({ max: Math.max(count(d) - 1, d[3]) }) });
}
const chordBuilt = build([...NOTE.map((s, k) => ({ row: 'chord', key: `c${k + 1}`, address: CHORD + 128 * k, section: 'chord', group: `Key ${s}` })), { row: 'name', key: 'n', address: CHORD + NAME_AT, section: 'chord' }]);
const BUILT = { setup: setupBuilt, system: sysBuilt, patch: patchBuilt, rhythm: rhythmBuilt, performance: perfBuilt, arp: arpBuilt, chord: chordBuilt };
/** Where the name of an object lies in its data, and in the unit from its start. */
const NAME_OF = { patch: [0, 0], rhythm: [0, 0], performance: [0, 0], arp: [11, NAME_AT], chord: [96, NAME_AT] };
const readText = (d, at = 0) => String.fromCharCode(...Array.from(d.slice(at, at + NAME), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
const setText = (d, at, s) => { for (let i = 0; i < NAME; i++) d[at + i] = Math.max(32, Math.min(126, String(s ?? '').charCodeAt(i) || 32)); return d; };

/** A new object: the first values of the OS, and a sound that can be heard. */
const defaults = (built) => {
  const d = new Uint8Array(built.size);
  for (const p of built.params) {
    if (p.fxParam !== undefined) continue;
    if (p.set) p.set(d, p.default); else for (let n = p.nibbles || 1, i = 0; i < n; i++) d[p.offset + i] = n > 1 ? (p.default >> (4 * (n - 1 - i))) & 15 : p.default;
  }
  for (const part of built.parts) if (part.fx) d.set(fxFirst(0), part.offset + 3);
  const kind = Object.keys(BUILT).find((k) => BUILT[k] === built);
  if (NAME_OF[kind]) setText(d, NAME_OF[kind][0], `INIT ${{ patch: 'PATCH', rhythm: 'RHYTHM', performance: 'PERF', arp: 'ARP', chord: 'CHORD' }[kind]}`);
  if (kind === 'performance') PART.forEach((p, n) => { d[p.offset + 8] = n; d[p.offset + 9] = 1; if (n === 9) d.set([86, 64, 0], p.offset); });
  if (kind === 'chord') for (let k = 0; k < 12; k++) d[8 * k] = 60 + k;
  return d;
};

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size);
const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
/** Follow the mode the unit is in, and see that the wanted kind of sound is there: the unit does not answer for the other kind. */
async function check(api, kind) {
  const s = await read(api, SETUP, 19), mode = s[0];
  if (mode > 1) throw new Error(`The ${N} is in ${MODES[mode] ?? 'another'} mode. Choose Performance or Patch on the Mode page.`);
  if (target.auto) { target.patch = mode ? 'patch' : '0'; target.rhythm = mode ? 'patch' : '9'; }
  const inPatch = target[kind] === 'patch';
  if (inPatch !== (mode === 1)) throw new Error(`The ${N} is in ${mode ? 'patch' : 'performance'} mode. Choose ${mode ? 'Patch mode' : 'a part'} under Edit, or change the mode on the Mode page.`);
  const part = PART[Number(target[kind])], msb = inPatch ? s[4] : (await read(api, part.address, part.size))[0];
  if (soundIs(msb) !== kind) throw new Error(`${inPatch ? `The ${N}` : `Part ${Number(target[kind]) + 1}`} plays ${kind === 'patch' ? 'a rhythm set' : 'a patch'} now. Load ${kind === 'patch' ? 'a patch' : 'a rhythm set'} from the list first.`);
}
async function fetchParts(api, built, base) {
  if (base === undefined) { if (built === patchBuilt) await check(api, 'patch'); else if (built === rhythmBuilt) await check(api, 'rhythm'); }
  const out = defaults(built), at = whereIs(built, base);
  for (const part of built.parts) out.set(await read(api, at(part), part.size), part.offset);
  return out;
}
/** Block by block, as the unit sends them. */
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
const slotName = (kind, i) => `${kind === 'patch' ? num3(i + 1) : i + 1}`;
/** The object an address belongs to and where that object starts. */
function place(a) {
  const aa = a >> 21, off = a & (A('01 00 00 00') - 1);
  if (a < 128) return { object: 'setup', base: SETUP, key: 'setup', label: 'Mode' };
  if (aa === 1 && off < 128) return { object: 'system', base: SYSTEM, key: 'system', label: 'System' };
  if (aa === 0x10 && off < STEP) return { object: 'performance', base: PERF, key: 'performance', label: 'Performance being played' };
  if (aa === 0x11 || aa === 0x18) {
    const n = Math.floor(off / PART_STEP), kind = off % PART_STEP >= RHYTHM_AT ? 'rhythm' : 'patch';
    if (n >= (aa === 0x18 ? 1 : PARTS)) return null;
    const base = (aa << 21) + n * PART_STEP + (kind === 'rhythm' ? RHYTHM_AT : 0);
    return { object: kind, base, key: `${kind}${base}`, label: `${LABEL[kind]} of ${aa === 0x18 ? 'patch mode' : `part ${n + 1}`}` };
  }
  for (const [kind, at] of [['arp', ARP], ['chord', CHORD]]) if (a >= at && a < at + STEP) return { object: kind, base: at, key: kind, label: `${LABEL[kind]} being played` };
  for (const [kind, [at, n]] of Object.entries(USER)) {
    const i = Math.floor((a - at) / STEP);
    if (i >= 0 && i < n) return { object: kind, base: at + i * STEP, key: `user ${kind} ${i}`, label: `${LABEL[kind]} ${slotName(kind, i)}` };
  }
  return null;
}
const fromSyx = (kind) => (msgs) => {
  const d = defaults(BUILT[kind]);
  let base = null;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr));
    if (w && w.object === kind && (base === null || w.base === base) && lay(BUILT[kind], d, m, w.base)) base = w.base; // the first one of a dump
  }
  return base === null ? null : d;
};

// ------------------------------------------------------------------ selecting
const loaded = (ctx, key) => (ctx?.loaded?.has(key) ? ctx.data[key] : null);
const put = (ctx, at, bytes) => { loaded(ctx, 'setup')?.set(bytes, at); return dt1(MODEL, ctx.deviceId, intToAddr(SETUP + at), bytes); };
const setMode = (ctx, patch) => put(ctx, 0, [patch ? 1 : 0]);
/** Select a sound where the page edits it: patch mode, or a part of the performance. */
function selectMsgs(ctx, kind, b, pc) {
  const bytes = [b.msb, b.lsb, pc];
  if (kind === 'performance') return [setMode(ctx, false), put(ctx, 1, bytes)];
  if (target[kind] === 'patch') return [setMode(ctx, true), put(ctx, 4, bytes)];
  const part = PART[Number(target[kind])];
  loaded(ctx, 'performance')?.set(bytes, part.offset);
  return [setMode(ctx, false), dt1(MODEL, ctx.deviceId, intToAddr(part.address), bytes)];
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function play(api, msgs) { target.auto = false; api.send(msgs); await sleep(api.g?.demo ? 0 : 400); }
const slotsOf = (kind, { label, banks, msgs, note, digits = 3 }) => ({
  label, banks: () => banks.map((b, i) => [i, b.label]), count: (bank) => banks[bank].count, slotLabel: (_bank, i) => String(i + 1).padStart(digits, '0'),
  name: (d) => readText(d, NAME_OF[kind][0]), names: (bank) => banks[bank].known ?? null,
  fetchName: async (api, bank, i) => (banks[bank].user ? readText(await read(api, userAddress(kind, i) + NAME_OF[kind][1], NAME)) : banks[bank].known[i]),
  namesOnOpen: (bank) => !!banks[bank].user, autoNames: [0],
  recall: (bank, i, ctx) => { target.auto = false; return msgs(ctx, banks[bank], i); },
  fetch: async (api, bank, i) => {
    if (banks[bank].user) return fetchParts(api, BUILT[kind], userAddress(kind, i));
    await play(api, msgs(api.ctx, banks[bank], i));
    return fetchParts(api, BUILT[kind]);
  },
  store: (_bank, i, ctx, data) => writeParts(BUILT[kind], data, ctx.deviceId, userAddress(kind, i)),
  writable: (bank) => !!banks[bank].user,
  note: (bank) => `${note}${banks[bank].user ? ' Store writes the editor\'s version into this memory.' : ''}`,
});
const CHORD_BANKS = [{ label: 'User', count: 8, user: true }, { label: 'Preset', count: 16, known: CHORDS }];
const ARP_BANKS = [{ label: 'User', count: 8, user: true }, { label: 'Preset, by category', count: 9, known: range(9, () => 'By the patch') }];
const templateMsgs = (at) => (ctx, b, i) => put(ctx, at, [1, b.user ? 0 : 1, i]);
const pickTarget = (kind, title) => ({ label: 'Edit', title, options: () => [['patch', 'Patch mode'], ...range(PARTS, (p) => [String(p), `Performance part ${p + 1}`])], value: () => target[kind], set: (v) => { target.auto = false; target[kind] = v; } });

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  const mem = new Map();
  const lie = (kind, to, d) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(to + p.address - BUILT[kind].parts[0].address + i, d[p.offset + i]); };
  const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
  const named = (kind, s) => setText(Uint8Array.from(D[kind]), NAME_OF[kind][0], s);
  const copy = (kind, from, to) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) { const o = p.address - BUILT[kind].parts[0].address + i; mem.set(to + o, mem.get(from + o)); } };
  for (const kind of Object.keys(USER)) range(USER[kind][1], (i) => lie(kind, userAddress(kind, i), D[kind]));
  lie('setup', SETUP, D.setup); lie('system', SYSTEM, D.system);
  const holds = {}; // what each place plays: patch or rhythm
  const at3 = (a) => [mem.get(a), mem.get(a + 1), mem.get(a + 2)];
  const load = (where, at, [msb, lsb, pc]) => {
    const kind = where === 'performance' ? where : soundIs(msb), to = at + (kind === 'rhythm' ? RHYTHM_AT : 0), b = BANKS[kind][bankAt(kind, msb, lsb)];
    holds[where] = kind;
    if (b?.user && pc < b.count) copy(kind, userAddress(kind, pc), to);
    else { const d = named(kind, programs(kind, msb, lsb).find(([v]) => v === pc)?.[1].slice(4) ?? ''); if (kind === 'rhythm') d[12] = msb === 120 ? GM2_KITS[pc] ?? 11 : Math.min(pc, 19); lie(kind, to, d); }
  };
  const loadParts = () => PART.forEach((p, n) => load(n, partSound(n), at3(p.address)));
  load('patch', PATCH_MODE, at3(4)); load('performance', PERF, at3(1)); loadParts();
  lie('arp', ARP, named('arp', 'Piano Phr 1')); lie('chord', CHORD, named('chord', CHORDS[0]));
  const answers = (a) => { const aa = a >> 21, w = place(a); if (!w) return true; if (aa === 0x18) return w.object === holds.patch; if (aa === 0x11) return w.object === holds[Math.floor((a - partSound(0)) / PART_STEP)]; return true; };
  const touches = (a, n, from, size = 3) => a < from + size && a + n > from;
  return {
    mem,
    handle(d) {
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x64, 0x01, 0x01, 0, 0, 1, 0, 1, 0xf7]];
      if (!isOurs(d)) return null;
      if (d[5] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        const [a, n] = [addrToInt(p.addr), p.data.length];
        p.data.forEach((b, i) => { if (mem.has(a + i) && answers(a + i)) mem.set(a + i, b); });
        if (touches(a, n, 1)) { load('performance', PERF, at3(1)); loadParts(); }
        if (touches(a, n, 4)) load('patch', PATCH_MODE, at3(4));
        for (const [kind, at, to, list] of [['arp', 10, ARP, PHRASES[1]], ['chord', 13, CHORD, CHORDS]]) if (touches(a, n, at)) { const [, preset, i] = at3(at); if (preset) lie(kind, to, named(kind, list[i] ?? '')); else copy(kind, userAddress(kind, i & 7), to); }
        PART.forEach((q, i) => { if (touches(a, n, q.address)) load(i, partSound(i), at3(q.address)); });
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
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : -1, w = (p?.ok && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const it = items.get(w.key);
    if (w.object && NAME_OF[w.object] && a === w.base + NAME_OF[w.object][1] && p.data.length >= NAME) it.name = readText(p.data);
    it.msgs.push(m);
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ the editor
const TR = junodTranslator({ patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt, defaults, byOs, PART, KEYS, TONE_OF, KIT_KEYS, KITS, TONES, mfx: fw.MFX, fxFirst, readText, setText });
const NAME_HELP = 'Up to 12 letters, digits and signs.';
const syx = (kind, sends = true) => {
  const built = BUILT[kind], n = NAME_OF[kind];
  return {
    init: () => defaults(built), params: built.params, size: built.size,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
    ...(sends ? { sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts(built, d, ctx.deviceId) } } : {}),
    toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(),
    fromSyx: fromSyx(kind), fetch: (api) => fetchParts(api, built),
    ...(n ? {
      name: (d) => readText(d, n[0]), setName: (d, s) => { setText(d, n[0], s); },
      nameField: { ...byteName({ at: n[0], length: NAME }), chars: charRange(32, 126), group: 'Name', help: NAME_HELP, send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(built.parts[0].address) + n[1]), Array.from(d.slice(n[0], n[0] + NAME))) },
    } : {}),
  };
};
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
const PLURAL = { patch: 'User patches', rhythm: 'User rhythm sets', performance: 'User performances', arp: 'User arpeggios', chord: 'User chord sets' };
const dumpOf = (kind) => range(USER[kind][1], (i) => ({ label: `${LABEL[kind]} ${slotName(kind, i)}`, entry: PLURAL[kind], group: PLURAL[kind], bytes: ask(userAddress(kind, i), STEP) }));
const KEEP = 'Another selection replaces it: Store keeps it in a user memory.', FXCARDS = ['Multi-effects', 'Chorus', 'Reverb'];
const COLUMN = [['Pitch', 'Pitch', 'In semitones.'], ['Level', 'Level'], ['Pan', 'Pan'], ['Reverb Send Lvl', 'Reverb'], ['Chorus Send Lvl', 'Chorus']];

const def = {
  unitSetup: [
    { name: 'Rx Sys Exc', value: 'ON', where: '[SYSTEM], [SHIFT]+PAGE/CURSOR to SYSTEM|MIDI, then VALUE [+]', need: 'answers, and every change from this editor.', required: true, more: 'It is ON when the unit leaves the factory. Press [WRITE], then [ENTER], to keep a change.' },
    { name: 'Device ID', value: '17', where: '[SYSTEM], SYSTEM|MIDI screens, Device ID', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Tx Edit Data', value: 'ON', where: '[SYSTEM], SYSTEM|MIDI screens, Tx Edit Data', need: 'this editor to follow the edits made on the unit.' },
    { name: 'Soft Thru', value: 'OFF', where: '[SYSTEM], SYSTEM|MIDI screens, Soft Thru', need: 'clean answers from the unit.', more: 'When it is ON, the unit sends back what this editor sends.' },
  ],
  coverage: 'Edits patches, rhythm sets, performances of 16 parts, arpeggios, chord sets, the mode and the system settings, in the unit\'s memories too. Checked with routines of its own OS 1.04 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 40,
  // the unit loads the sound it is told to select
  gapAfter: (raw) => {
    const p = isOurs(raw) ? parseDt1(raw, MODEL) : null;
    if (!p?.ok) return 0;
    const [a, n] = [addrToInt(p.addr), p.data.length];
    return a < 16 || PART.some((q) => a < q.address + 3 && a + n > q.address) ? 150 : 0;
  },
  speedTest: { target: { object: 'patch', label: 'Patch' } },
  describe, simulate, libraryItems,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x64 && raw[7] === 0x01,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: isOurs,
  isRequest: (raw) => isOurs(raw) && raw[5] === 0x11,
  fullDump: ['Mode', 'System', ...Object.keys(USER).flatMap(dumpOf), 'Performance being played', { request: 'Sound of patch mode', entry: 'Sounds being played' }, ...range(PARTS, (p) => ({ request: `Sound of part ${p + 1}`, entry: 'Sounds being played' }))],
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...syx('patch'), cols: 3,
      toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
      sections: [{ key: 'common', label: 'Patch' }, { key: 'upper', label: 'Upper tone' }, { key: 'lower', label: 'Lower tone' }, { key: 'fx', label: 'Effects' }],
      layout: ['Name', 'Patch', 'Keys', 'Destinations', 'Tone', 'Pitch', 'LFO', 'Filter', 'Envelope', 'Velocity', ...FXCARDS].map((group) => ({ group })),
      generator: { exclude: ['Destinations'], parts: [{ key: 'common', label: 'Patch', sections: ['common'] }, { key: 'upper', label: 'Upper tone', sections: ['upper'] }, { key: 'lower', label: 'Lower tone', sections: ['lower'] }, { key: 'fx', label: 'Effects', sections: ['fx'] }] },
      target: pickTarget('patch', 'The patch of patch mode, or the one a performance part plays'),
      note: `Edits the patch being played, heard at once. ${KEEP} LFO, filter, envelope and velocity settings add to the values of the tone.`,
      slots: slotsOf('patch', { label: 'Patches', banks: BANKS.patch, msgs: (ctx, b, i) => selectMsgs(ctx, 'patch', b, i), note: 'Play selects it.' }),
    },
    {
      key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', autoLoad: true, namesFrom: ['patch', 'rhythm'], ...syx('performance'), cols: 3,
      toCommon: (d) => TR.perfToCommon(d), fromCommon: (c, base) => TR.perfFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, ...range(PARTS, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` })), { key: 'fx', label: 'Effects' }], sectionLabel: 'Part',
      multi: {
        page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [{ label: 'Receive', params: ['Receive'], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Sound', params: ['Bank', 'Sound'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }],
        note: `The ${N} plays these parts in performance mode (Mode page). Store the performance to keep the setup.`,
      },
      note: 'Edits the performance being played. To edit the sound of a part, choose the part under Edit on the Patch or Rhythm set page.',
      slots: slotsOf('performance', { label: 'Performances', banks: BANKS.performance, digits: 2, msgs: (ctx, b, i) => selectMsgs(ctx, 'performance', b, i), note: 'Play selects it.' }),
    },
    {
      key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', ...syx('rhythm'), cols: 3,
      toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
      sections: [{ key: 'common', label: 'Rhythm set' }, { key: 'keys', label: 'Keys' }, { key: 'fx', label: 'Effects' }],
      layout: ['Name', 'Rhythm set', 'Keys', ...FXCARDS].map((group) => ({ group })),
      kit: {
        label: 'Keys', section: 'keys',
        maps: (d) => [{ key: 'keys', label: 'Keys', kit: { label: readText(d), title: 'The rhythm set being edited', notes: KEYS.filter((k) => keyTone(d, k) !== '').map((note) => ({ note, label: keyTone(d, note) ?? '' })) } }],
        columns: COLUMN.map(([key, label, help]) => ({ key, label, help })),
        param: (_m, col, note) => (TONE_OF.has(note) ? byOs(rhythmBuilt, TONE_OF.get(note), col) : null),
        channel: (_m, g) => (target.rhythm === 'patch' ? (g?.loadedKeys?.has?.('system') ? g.objectData.system[29] & 15 : 0) : g?.loadedKeys?.has?.('performance') ? g.objectData.performance[PART[Number(target.rhythm)].offset + 8] & 15 : 9),
        playTitle: 'Click the name of a key to play it on the unit',
        note: 'The sounds come from the preset rhythm set chosen on the Rhythm set tab.',
      },
      target: pickTarget('rhythm', 'The rhythm set of patch mode, or the one a performance part plays'),
      note: `Edits the rhythm set being played. ${KEEP}`,
      slots: slotsOf('rhythm', { label: 'Rhythm sets', banks: BANKS.rhythm, digits: 2, msgs: (ctx, b, i) => selectMsgs(ctx, 'rhythm', b, i), note: 'Play selects it.' }),
    },
    {
      key: 'arp', page: 'Arpeggio', icon: '⋰', label: 'Arpeggio', mainlib: false, ...syx('arp'), cols: 3, sections: [{ key: 'arp', label: 'Arpeggio' }], layout: ['Name', 'Style', 'Feel', 'Playing'].map((group) => ({ group })),
      note: 'Edits the arpeggio or phrase in use.', slots: slotsOf('arp', { label: 'Arpeggios', banks: ARP_BANKS, digits: 1, msgs: templateMsgs(10), note: 'Play selects it and turns the arpeggio on. The presets belong to the category of the patch.' }),
    },
    {
      key: 'chord', page: 'Chord set', icon: '♫', label: 'Chord set', mainlib: false, ...syx('chord'), sections: [{ key: 'chord', label: 'Keys' }], cols: 3,
      note: 'The notes that each key plays with the chord memory on, up to eight.', slots: slotsOf('chord', { label: 'Chord sets', banks: CHORD_BANKS, digits: 2, msgs: templateMsgs(13), note: 'Play selects it and turns the chord memory on.' }),
    },
    {
      key: 'setup', page: 'Mode', icon: '▣', label: 'Mode', mainlib: false, autoLoad: true, namesFrom: ['patch', 'rhythm', 'performance', 'arp', 'chord'], ...syx('setup', false), cols: 3, sections: [{ key: 'setup', label: 'Mode' }],
      note: 'What the unit plays now. A change here takes effect at once.',
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...syx('system', false), cols: 3, sections: [{ key: 'system', label: 'System' }],
      note: 'Heard at once. To keep the settings, press [WRITE] on the SYSTEM screens of the unit.',
    },
  ],
  requests: [
    { label: 'Mode', bytes: ask(SETUP, 19) }, { label: 'System', bytes: ask(SYSTEM, 36) }, { label: 'Performance being played', bytes: ask(PERF, STEP) }, { label: 'Sound of patch mode', bytes: ask(PATCH_MODE, PART_STEP) },
    ...range(PARTS, (p) => ({ label: `Sound of part ${p + 1}`, bytes: ask(partSound(p), PART_STEP) })),
    { label: 'Arpeggio being played', bytes: ask(ARP, STEP) }, { label: 'Chord set being played', bytes: ask(CHORD, STEP) },
    ...Object.keys(USER).map((k) => ({ label: PLURAL[k], bytes: ask(USER[k][0], USER[k][1] * STEP) })),
  ],
  templates: [{ label: 'Patch mode', bytes: (ctx) => setMode(ctx, true) }, { label: 'Performance mode', bytes: (ctx) => setMode(ctx, false) }],
  _test: { MODEL, BUILT, USER, PART, KEYS, FX, BANKS, LOOKS, GM2, defaults, place, target, userAddress, writeParts, fxFirst, fxLabel, selectMsgs, partSound, byOs, look, keyTone, readText, RHYTHM_AT, PATCH_MODE, PERF, ARP, CHORD, SYSTEM },
};

export default def;
