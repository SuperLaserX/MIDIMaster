// Mutable Instruments Ambika: the bytes of a program (patch and part), a multi and the settings with the texts of the display.
// From the system itself (controller 1.0), run in an emulator (tools/mutable/ambika.mjs). Notes: docs/devices/mutable-instruments-ambika.md.
// A text is 'words=what the display shows', or only what the display shows.

export const PATCH = 112, PART = 84, NAME = 16, PSIZE = PATCH + PART + NAME, MSIZE = 56, GSIZE = 16, STEPS = 16, PARTS = 6;
/** Where the parts of a program are in the editor's bytes. */
export const SEQ_AT = PATCH + 16, PAT_AT = SEQ_AT + 32, NAME_AT = PATCH + PART;
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const plain = (t) => t.toLowerCase().replace(/[\s,.]/g, '');
const text = (t) => { const k = t.indexOf('='), lcd = t.slice(k + 1); return { lcd, label: k < 0 ? lcd : plain(t.slice(0, k)) === plain(lcd) ? t.slice(0, k) : `${t.slice(0, k)} (${lcd.trim()})` }; };
const texts = (s) => s.split('|').map(text);

export const LISTS = {
  wave: texts('None=none|Saw=saw|Square=square|Triangle=triangle|Sine=sine|CZ saw=zsaw|CZ saw, low pass=lpzsaw|CZ saw, peak=pkzsaw|CZ saw, band pass=bpzsaw|CZ saw, high pass=hpzsaw|CZ pulse, low pass=lpzpulse|CZ pulse, peak=pkzpulse|CZ pulse, band pass=bpzpulse|CZ pulse, high pass=hpzpulse|CZ triangle=ztriangle|Four saws=pad|FM=fm|8 bit land=8bits|Dirty PWM=pwm|Filtered noise=noise|Vowel=vowel|Male voice=male|Female voice=female|Choir=choir|Tampura=tampura|Bowed=bowed|Cello=cello|Vibes=vibes|Slap=slap|Electric piano=epiano|Organ=organ|Waves=waves|Digital=digital|Drone 1=drone 1|Drone 2=drone 2|Metallic=metallic|Bell=bell|Wave sequence=wavquence'),
  operator: texts('Mix only=off|Sync=sync|Ring modulation=ringmod|Exclusive or=xor|Fold=fold|Bits=bits'),
  sub: texts('Square, 1 octave down=squ1|Triangle, 1 octave down=tri1|Pulse, 1 octave down=pul1|Square, 2 octaves down=squ2|Triangle, 2 octaves down=tri2|Pulse, 2 octaves down=pul2|Click at the start=click|Glitch at the start=glitch|Blow at the start=blow|Metal at the start=metal|Pop at the start=pop'),
  filter: texts('Low pass=lp|Band pass=bp|High pass=hp'),
  sync: texts('Free=free|Started by the envelope=env~lfo|Starts the envelope=lfo~env'),
  division: '1/1|3/4|2/3|1/2|3/8|1/3|1/4|1/6|1/8|1/12|1/16|1/24|1/32|1/48|1/96'.split('|').map((lcd) => ({ lcd, label: lcd })),
  lfo: [...texts('Triangle=tri|Square=sqr|Sample and hold=s&h|Ramp=ramp|Sine=sine|Harmonic 2=hrm2|Harmonic 3=hrm3|Harmonic 5=hrm5'), ...'grg1|grg2|bat1|bat2|spk1|spk2|lsaw|lsqr|rsaw|rsqr'.split('|').map((lcd, i) => ({ lcd, label: `Wave ${i + 1} (${lcd})` })), ...texts('Steps 1=stp1|Steps 2=stp2')],
  source: texts('Envelope 1=env1|Envelope 2=env2|Envelope 3=env3|LFO 1=lfo1|LFO 2=lfo2|LFO 3=lfo3|LFO 4=lfo4|Modifier 1=mod1|Modifier 2=mod2|Modifier 3=mod3|Modifier 4=mod4|Step sequence 1=seq1|Step sequence 2=seq2|Arpeggio gate=arp|Velocity=velo|Aftertouch=aftr|Pitch bend=bend|Modulation wheel=mwhl|Breath, CC 2=whl2|Pedal, CC 4=pdal|Note=note|Gate=gate|Noise=nois|Random=rand|Constant 256==256|Constant 128==128|Constant 64==64|Constant 32==32|Constant 16==16|Constant 8==8|Constant 4==4'),
  dest: texts('Osc 1 parameter=prm1|Osc 2 parameter=prm2|Osc 1 pitch=osc1|Osc 2 pitch=osc2|Osc 1 and 2 pitch=1+2|Vibrato=vibr|Mix=mix|Operator amount=xmod|Noise=nois|Sub osc=sub|Fuzz=fuzz|Crush=crsh|Cutoff=freq|Resonance=reso|Attack=attk|Decay=deca|Release=rele|LFO 4 rate=lfo4|Volume=vca'),
  op: texts('Off=off|Add=add|Multiply=prod|Attenuate=attn|Highest=max|Lowest=min|Exclusive or=xor|1 at least 2=>=|1 at most 2=<=|Quantize=qtz|Lag=lag'),
  raga: texts("Equal=equal|Just=just|Pythagorean=pythagorean|Quarter tones, E and B=1/4 eb|Quarter tone, E=1/4 e|Quarter tones, E and A=1/4 ea|Bhairav=bhairav|Gunakri=gunakri|Marwa=marwa|Shree=shree|Purvi=purvi|Bilawal=bilawal|Yaman=yaman|Kafi=kafi|Bhimpalasree=bhimpalasree|Darbari=darbari|Bageshree=bageshree|Rageshree=rageshree|Khamaj=khamaj|Mian ki Malhar=mi'mal|Parameshwari=parameshwari|Rangeshwari=rangeshwari|Gangeshwari=gangeshwari|Kameshwari=kameshwari|Palas Kafi=pa. kafi|Natbhairav=natbhairav|Malkauns=m.kauns|Bairagi=bairagi|Bilaskhani Todi=b.todi|Chandradeep=chandradeep|Kaushik Todi=kaushik todi|Jogeshwari=jogeshwari"),
  mode: texts('Step sequences only=step seq|Arpeggio=arpeggio|Note pattern=pattern'),
  direction: texts('Up=up|Down=down|Up and down=up&down|As played=played|Random=random|Chord=chord'),
  polyphony: texts('Mono=mono|Poly=poly|Unison, 2 voices=2x unison|Cyclic=cyclic|Chain of two units=chain'),
  groove: texts('Swing=swing|Shuffle=shuffle|Push=push|Lag=lag|Human=human|Monkey=monkey'),
  out: texts('All that comes in=thru|Sequencer notes and clock=sequencer|Panel changes=controllr|Chain: all but notes, and panel changes=chain|All that comes in and panel changes=full'),
};
const o = (list, n = 99) => ({ options: LISTS[list].slice(0, n).map((t, i) => [i, t.label]), control: 'list' });
const r = (min, max, more) => ({ min, max, ...more });
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const s8 = (min, max, unit = '') => ({ min, max, signed: true, format: (v) => `${signed(v)}${unit}` });
export const SYNCED = 15;
const RATE = r(0, SYNCED + 127, { format: (v) => (v < SYNCED ? LISTS.division[v].label : String(v - SYNCED)), parse: (t) => { const i = LISTS.division.findIndex((x) => x.label === t.trim()); if (i >= 0) return i; const n = parseInt(t, 10); return Number.isNaN(n) ? null : n + SYNCED; } });
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${NOTE_NAMES[v % 12]}${Math.floor(v / 12) - 1}`;
export const noteOf = (t) => { const m = /^\s*([a-g])([#b]?)\s*(-?\d+)\s*$/i.exec(t); if (!m) { const n = parseInt(t, 10); return Number.isNaN(n) ? null : n; } return (Number(m[3]) + 1) * 12 + { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0); };
const NOTE = r(0, 127, { format: noteText, parse: noteOf });
const TEMPO = r(39, 240, { format: (v) => (v < 40 ? 'External' : `${v} BPM`), parse: (t) => (/^e/i.test(t.trim()) ? 39 : Number.isNaN(parseInt(t, 10)) ? null : Math.max(39, parseInt(t, 10))) });
export const OFF_ON = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };

// ------------------------------------------------------------------ a program: [offset, section, group, label, type, help, slot]. The offset is also the NRPN number
const osc = (n, at) => [
  [at, 'osc', `Oscillator ${n}`, 'Wave', o('wave')],
  [at + 1, 'osc', `Oscillator ${n}`, 'Parameter', r(0, 127), 'Pulse width, shape, amount of FM or place in the wavetable: it depends on the wave'],
  [at + 2, 'osc', `Oscillator ${n}`, 'Range', s8(-24, 24, ' st')],
  [at + 3, 'osc', `Oscillator ${n}`, 'Detune', s8(-64, 64), '128 steps for a semitone'],
];
const envLfo = (n, at) => [
  ...['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => [at + i, 'env', `Envelope ${n}`, l, r(0, 127)]),
  [at + 4, 'env', `LFO ${n}`, 'Wave', o('lfo')], [at + 5, 'env', `LFO ${n}`, 'Rate', RATE, 'The first 15 values follow the tempo: 1/1 to 1/96'],
  [at + 7, 'env', `LFO ${n}`, 'Start', o('sync'), 'What starts the LFO or the envelope with this number again'],
];
export const MATRIX_GROUP = 'Modulation matrix', OP_GROUP = 'Modifiers', FILTER2 = 'Second filter';
export const PATCH_ROWS = [
  ...osc(1, 0), ...osc(2, 4),
  [8, 'osc', 'Mixer', 'Mix', r(0, 63), '0: oscillator 1 only. 63: oscillator 2 only'], [9, 'osc', 'Mixer', 'Operator', o('operator'), 'How the two oscillators are combined'], [10, 'osc', 'Mixer', 'Operator amount', r(0, 63)],
  [12, 'osc', 'Mixer', 'Sub osc', r(0, 63)], [11, 'osc', 'Mixer', 'Sub osc wave', o('sub')], [13, 'osc', 'Mixer', 'Noise', r(0, 63)], [14, 'osc', 'Mixer', 'Fuzz', r(0, 63)], [15, 'osc', 'Mixer', 'Crush', r(0, 31)],
  [16, 'filter', 'Filter', 'Cutoff', r(0, 127)], [17, 'filter', 'Filter', 'Resonance', r(0, 63)], [18, 'filter', 'Filter', 'Mode', o('filter'), 'For voicecards with a filter of more than one mode'],
  [22, 'filter', 'Filter', 'Envelope 2', r(0, 63), 'Envelope 2 to the cutoff'], [23, 'filter', 'Filter', 'LFO 2', r(0, 63), 'LFO 2 to the cutoff'],
  [19, 'filter', FILTER2, 'Cutoff 2', r(0, 127)], [20, 'filter', FILTER2, 'Resonance 2', r(0, 63)], [21, 'filter', FILTER2, 'Mode 2', o('filter')],
  ...envLfo(1, 24), ...envLfo(2, 32), ...envLfo(3, 40),
  [48, 'env', 'LFO 4, one for each voice', 'Wave', o('lfo', 4)], [49, 'env', 'LFO 4, one for each voice', 'Rate', r(0, 127)],
  ...range(14).flatMap((i) => [
    [50 + 3 * i, 'mod', MATRIX_GROUP, 'Source', o('source', 25), null, i + 1], [51 + 3 * i, 'mod', MATRIX_GROUP, 'Destination', o('dest'), null, i + 1], [52 + 3 * i, 'mod', MATRIX_GROUP, 'Amount', s8(-63, 63), null, i + 1],
  ]),
  ...range(4).flatMap((i) => [
    [92 + 3 * i, 'mod', OP_GROUP, 'Input 1', o('source'), null, i + 1], [93 + 3 * i, 'mod', OP_GROUP, 'Input 2', o('source'), null, i + 1], [94 + 3 * i, 'mod', OP_GROUP, 'Operation', o('op'), null, i + 1],
  ]),
];
export const SEQ_GROUP = 'Sequencer and arpeggio';
export const PART_ROWS = [
  [112, 'part', 'Part', 'Volume', r(0, 127)], [127, 'part', 'Part', 'Voices', o('polyphony'), 'How the part uses its voicecards. Mono: all of them play one note'], [117, 'part', 'Part', 'Legato', OFF_ON], [118, 'part', 'Part', 'Portamento', r(0, 63)],
  [113, 'part', 'Tuning', 'Octave', s8(-2, 2)], [114, 'part', 'Tuning', 'Tune', s8(-127, 127), '128 steps for a semitone'], [115, 'part', 'Tuning', 'Spread', r(0, 40), 'Detune between the voicecards of the part'], [116, 'part', 'Tuning', 'Scale', o('raga')],
  [119, 'part', SEQ_GROUP, 'Mode', o('mode'), 'Step sequences only: the keys play and the two step sequences move the sound. Arpeggio: the keys you hold are repeated. Note pattern: the notes of the pattern play from the key you hold'],
  [120, 'part', SEQ_GROUP, 'Arpeggio direction', o('direction')], [121, 'part', SEQ_GROUP, 'Arpeggio octaves', r(1, 4)], [122, 'part', SEQ_GROUP, 'Arpeggio pattern', { options: range(22).map((v) => [v, `Pattern ${v + 1}`]), control: 'list' }],
  [123, 'part', SEQ_GROUP, 'Division', o('division'), 'The length of a step'],
  [124, 'part', SEQ_GROUP, 'Length, step sequence 1', r(1, 32), 'From 17: it goes on with the steps of sequence 2'], [125, 'part', SEQ_GROUP, 'Length, step sequence 2', r(1, 32), 'From 17: it goes on with the steps of sequence 1'],
  [126, 'part', SEQ_GROUP, 'Length, note pattern', r(1, 32), 'From 17: it goes on with the values of the two step sequences, read as notes'],
];
export const RESERVED = [30, 38, 46, ...range(8, 104), ...range(4, 192)];

// ------------------------------------------------------------------ a multi
/** What a knob of the performance page can change: [parameter number of the system, copies, offset, step]. */
const byOffset = new Map([...PATCH_ROWS, ...PART_ROWS].map((x) => [x[0], `${x[2]}${x[6] ? ` ${x[6]}` : ''}: ${x[3]}`]));
export const KNOB_TARGETS = [
  ...range(24).map((i) => [i, 1, i, 0]), ...[24, 25, 26, 27, 31, 29, 28].map((at, i) => [25 + i, 3, at, 8]), [32, 1, 49, 0], [33, 1, 48, 0],
  ...range(3).map((i) => [35 + i, 14, 50 + i, 3]), ...range(3).map((i) => [39 + i, 4, 92 + i, 3]), ...range(16).map((i) => [42 + i, 1, 112 + i, 0]),
];
const knobOptions = KNOB_TARGETS.flatMap(([id, n, at, step]) => range(n).map((i) => [id * 16 + i, byOffset.get(at + i * step)]));
export const partOptions = range(PARTS).map((i) => [i, `Part ${i + 1}`]);
export const CLOCK_ROWS = [
  [24, 'Clock', 'Tempo', TEMPO], [25, 'Clock', 'Groove', o('groove')], [26, 'Clock', 'Groove amount', r(0, 127)], [27, 'Clock', 'Latch', r(0, 8), 'Quarter notes that the sequencers run on after the last key'],
];
export const CHANNELS = { options: [[0, 'All channels'], ...range(16, 1).map((c) => [c, `Channel ${c}`])], control: 'list' };
export { NOTE, knobOptions };

// ------------------------------------------------------------------ the settings: [byte, group, label, type, help]
export const SETTING_ROWS = [
  [1, 'MIDI', 'MIDI out', o('out'), 'What the unit sends. Panel changes: the editor follows the knobs of the unit'],
  [2, 'Display', 'Help', OFF_ON, 'The display shows the full name of a control while you move it'], [3, 'Display', 'Snap', OFF_ON, 'On: a knob takes hold when it passes the value of the sound'],
  [4, 'Card', 'Auto backup', OFF_ON, 'A save on the card keeps the file before it'], [5, 'Lamps', 'Voicecard lamps', OFF_ON], [6, 'Lamps', 'Swap colours', OFF_ON],
];
/** Input filter: a bit that is set stops the messages. */
export const INPUT_BITS = [[1, 'SysEx'], [2, 'Program change'], [4, 'NRPN'], [8, 'Controllers']];
