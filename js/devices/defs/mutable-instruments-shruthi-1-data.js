// Mutable Instruments Shruthi-1: the bytes of a patch, a sequence and the settings with the texts of the display.
// From the system itself (1.02), run in an emulator (tools/mutable/shruthi.mjs). Notes: docs/devices/mutable-instruments-shruthi-1.md.
// A text is 'words=what the display shows', or only what the display shows.

export const PSIZE = 92, SEQ_SIZE = 34, GSIZE = 15, STEPS = 16;
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const plain = (t) => t.toLowerCase().replace(/[\s,.]/g, '');
const text = (t) => { const k = t.indexOf('='), lcd = t.slice(k + 1); return { lcd, label: k < 0 ? lcd : plain(t.slice(0, k)) === plain(lcd) ? t.slice(0, k) : `${t.slice(0, k)} (${lcd.trim()})` }; };
const texts = (s) => s.split('|').map(text);

export const LISTS = {
  wave: texts('None=none|Saw=saw|Square=square|Triangle=triang|CZ saw=zsaw|CZ resonance=zreso|CZ triangle=ztri|CZ pulse=zpulse|CZ sync=zsync|Four saws=pad|FM=fm|Wavetable=waves|Tampura=tampur|Digital=digitl|Metallic=metall|Bowed=bowed|Slap=slap|Organ=organ|Male voice=male|User wave=user|8 bit land=8bits|Crushed sine=crush|Dirty PWM=pwm|Filtered noise=noise|Vowel=vowel|Bells=belish|Polated=polatd|Cello=cello|Clipped sweep=clpswp|Female voice=female|Formant voice=fmtvoc|Formant 2=frmnt2|Resonance 3, high pass=res3hp|Electric piano=electp|Vibes=vibes'),
  sub: texts('Square, 1 octave down=sq1|Triangle, 1 octave down=tr1|Pulse, 1 octave down=pl1|Square, 2 octaves down=sq2|Triangle, 2 octaves down=tr2|Pulse, 2 octaves down=pl2|Click at the start=click|Glitch at the start=glitch|Blow at the start=blow|Metal at the start=metal|Pop at the start=pop'),
  operator: texts('Mix=sum|Sync=sync|Ring modulation=ring|Exclusive or=xor|Fuzz=fuzz|Crushed, 4 bits=>>4|Crushed, 8 bits=>>8|Fold=fold|Bits=bits|Duophonic=duo|Alternate every 2 steps=2steps|Alternate every 4 steps=4steps|Alternate every 8 steps=8steps|Alternate as in the sequence=seqmix'),
  lfo: [...texts('Triangle=tri|Square=sqr|Sample and hold=s&h|Ramp=ramp|Step sequence=step'), ...range(16, 1).map((n) => ({ lcd: `~${n}`, label: `Wave ${n}` }))],
  retrigger: texts('Free=free|Started by the envelope=slave|Starts the envelope=master|One shot=1shot'),
  source: texts('LFO 1=lfo 1|LFO 2=lfo 2|Step controller=stpseq|Step controller, steps 1 to 8=stpsq1|Step controller, steps 9 to 16=stpsq2|Arpeggio gate=arp|Modulation wheel=mwheel|Aftertouch=afttch|Pitch bend=bender|Constant=offset|CV 1=cv 1|CV 2=cv 2|CV 3=cv 3|CV 4=cv 4|Controller A=cc A|Controller B=cc B|Breath=breath|Pedal=pedal|Noise=noise|Envelope 1=env 1|Envelope 2=env 2|Velocity=velo|Random=random|Note=note|Gate=gate|Audio=audio|Operator 1=op. 1|Operator 2=op. 2|Constant 4== 4|Constant 8== 8|Constant 16== 16|Constant 32== 32'),
  // in the order of the bytes; the display lists them in another order (DEST_ORDER)
  dest: texts('Cutoff=cutoff|Volume=vca|Osc 1 parameter=pwm1|Osc 2 parameter=pwm2|Osc 1 pitch=osc1|Osc 2 pitch=osc2|Osc 1 and 2 pitch=osc1+2|Osc 1 and 2 fine pitch=fine|Mix=mix|Noise=noise|Sub osc=subosc|Resonance=reso|CV out 1=cv 1|CV out 2=cv 2|Attack of both envelopes=atk1+2|LFO 1 rate=lfo 1|LFO 2 rate=lfo 2|Trigger envelope 1=trg e1|Trigger envelope 2=trg e2|Attack 1=atk. 1|Decay 1=dec. 1|Sustain 1=sus. 1|Release 1=rel. 1|Attack 2=atk. 2|Decay 2=dec. 2|Sustain 2=sus. 2|Release 2=rel. 2'),
  op: texts('Off=off|Add=add|Multiply=prd|Highest=max|Lowest=min|Exclusive or=xor|A at least B=>=|A at most B=<=|Quantize=qtz|Lag=lag'),
  mode: texts('Step=stp|Arpeggio=arp|Sequence=seq'),
  groove: texts('Swing=swing|Shuffle=shuffle|Push=push|Lag=lag|Human=human|Monkey=monkey'),
  direction: texts('Up|Down|Up and down|Random|As played'), // arrows and a question mark on the display
  division: ['1/1', '1/2', '1/3', '1/4', '1/6', '1/8', '/12', '/16', '/24', '/32', '/48', '/96'].map((lcd) => ({ lcd, label: `1/${lcd.split('/')[1]}` })),
  raga: texts('Equal=equal|Just=just|Pythagorean=pythag|Quarter tones, E and B=1/4 eb|Quarter tone, E=1/4 e|Quarter tones, E and A=1/4 ea|Bhairav=bhaira|Gunakri=gunakr|Marwa=marwa|Shree=shree|Purvi=purvi|Bilawal=bilawa|Yaman=yaman|Kafi=kafi|Bhimpalasree=bhimpa|Darbari=darbar|Bageshree=bagesh|Rageshree=ragesh|Khamaj=khamaj|Mian ki Malhar=mi\'mal|Parameshwari=parame|Rangeshwari=ranges|Gangeshwari=ganges|Kameshwari=kamesh|Palas Kafi=palas|Natbhairav=natbha|Malkauns=m.kaun|Bairagi=bairag|Bilaskhani Todi=b.todi|Chandrakauns=chandr|Kaushi=kaushi|Jogeshwari=jogesh|Rasia=rasia'),
  out: [...texts('Off=off|All that comes in=thru|Sequencer notes=seq|Panel changes=ctrl|All that comes in and panel changes=full'), text('Chain of units: the last one=1~|'), ...range(7, 2).map((n) => text(`Chain of units: ${n} from here=${n}~${n - 1}`))],
  start: texts('Start picture=splash|Filter page=filter|Last patch=preset'),
  board: texts('Standard low pass=lpf|SSM=ssm|State variable=svf|Digital effects=dsp|Polivoks=pvk|4 pole=4pm|Delay=dly|MS-20 style=sp'),
  svf1: texts('Low pass=lpf|Band pass=bpf|High pass=hpf|Low pass, coupled=lp<|Band pass, coupled=bp<|High pass, coupled=hp<'),
  svf2: texts('Parallel low pass=+lp|Parallel band pass=+bp|Parallel high pass=+hp|After filter 1, low pass=>lp|After filter 1, band pass=>bp|After filter 1, high pass=>hp'),
  fx: texts('Distortion=distrt|Crusher=crushr|Comb filter +=+cmbfl|Comb filter -=-cmbfl|Ring modulator=ringmd|Delay=delay|Delay with feedback=fb dly|Dub delay=dubdly|Delay with feedback, inverted=!fbdly|Dub delay, inverted=!dbdly|Synced delay 1/16=/16 dl|Synced delay 1/12=/12 dl|Synced delay 1/8=/8 dly|Synced delay 3/16=3/16dl|Looper=looper|Pitch shifter=pitch'),
  route: texts('Low pass, then effect=l>f|High pass, then effect=h>f|Effect, then low pass=f>l|Effect, then high pass=f>h|Effect only=>fx'),
  pole: texts('Low pass 4=lp4|Low pass 3=lp3|Low pass 2=lp2|Low pass 1=lp1|High pass 1=hp1|High pass 2=hp2|High pass 3=hp3|Band pass 2=bp2|Band pass 4=bp4|Notch=notch|Phaser=phaser|High pass 2 and low pass=h2lp|High pass 3 and low pass=h3lp|Notch and low pass=n+lp|Phaser and low pass=p+lp'),
  flavour: texts('Liquid=liquid|MS=ms|Wobbly=wobbly|Whacky=whacky'),
  sp: texts('Low pass=lp|Band pass=bp|High pass=hp|All pass=ap'),
};
/** The order of the destinations on the display. */
export const DEST_ORDER = [2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 11, 1, 12, 13, 17, 19, 20, 21, 22, 18, 23, 24, 25, 26, 14, 15, 16];
const o = (list, n = 99) => ({ options: LISTS[list].slice(0, n).map((t, i) => [i, t.label]), control: 'list' });
const r = (min, max, more) => ({ min, max, ...more });
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const s8 = (min, max, unit = '') => ({ min, max, signed: true, format: (v) => `${signed(v)}${unit}` });
const RATE = r(0, 143, { format: (v) => (v < 16 ? `${v + 1} step${v ? 's' : ''}` : String(v - 16)), parse: (t) => { const n = parseInt(t, 10); return Number.isNaN(n) ? null : /st/i.test(t) ? n - 1 : n + 16; } });
export const TEMPO = r(39, 240, { format: (v) => (v < 40 ? 'External' : `${v} BPM`), parse: (t) => (/^e/i.test(t.trim()) ? 39 : Number.isNaN(parseInt(t, 10)) ? null : Math.max(39, parseInt(t, 10))) });
const OFF_ON = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };

// [NRPN number, offset, bits [shift, width] or null, section, group, label, type, help]
const osc = (n, at) => [
  [at, at, null, 'osc', `Oscillator ${n}`, 'Wave', o('wave')],
  [at + 1, at + 1, null, 'osc', `Oscillator ${n}`, 'Parameter', r(0, 127), 'Pulse width, shape, amount of FM or place in the wavetable: it depends on the wave'],
  [at + 2, at + 2, null, 'osc', `Oscillator ${n}`, 'Range', s8(-24, 24, ' st')],
];
const env = (n, at) => ['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => [at + i, at + i, null, 'env', `Envelope ${n}`, l, r(0, 127)]);
const lfo = (n, at) => [
  [at, at, null, 'env', `LFO ${n}`, 'Wave', o('lfo')],
  [at + 1, at + 1, null, 'env', `LFO ${n}`, 'Rate', RATE, 'The lowest 16 values follow the tempo: one turn in 1 to 16 steps'],
  [at + 2, at + 2, null, 'env', `LFO ${n}`, 'Attack', r(0, 127), 'Time until the LFO has its full depth'],
  [at + 3, at + 3, null, 'env', `LFO ${n}`, 'Start', o('retrigger'), 'What starts the LFO again'],
];
export const PATCH_ROWS = [
  ...osc(1, 0), ...osc(2, 4), [7, 7, null, 'osc', 'Oscillator 2', 'Detune', r(0, 127)],
  [8, 8, null, 'osc', 'Mixer', 'Mix', r(0, 63), '0: oscillator 1 only. 63: oscillator 2 only'],
  [3, 3, null, 'osc', 'Mixer', 'Operator', o('operator'), 'How the two oscillators are combined'],
  [9, 9, null, 'osc', 'Mixer', 'Sub osc', r(0, 63)], [11, 11, null, 'osc', 'Mixer', 'Sub osc wave', o('sub')], [10, 10, null, 'osc', 'Mixer', 'Noise', r(0, 63)],
  [12, 12, null, 'filter', 'Filter', 'Cutoff', r(0, 127)], [13, 13, null, 'filter', 'Filter', 'Resonance', r(0, 63)],
  [14, 14, null, 'filter', 'Filter', 'Envelope 1', r(0, 63), 'Envelope 1 to the cutoff'], [15, 15, null, 'filter', 'Filter', 'LFO 2', r(0, 63), 'LFO 2 to the cutoff'],
  ...env(1, 16), ...env(2, 20), ...lfo(1, 24), ...lfo(2, 28),
];
export const BOARD_GROUP = 'Filter board';
/** The four places a filter board can use; what they are depends on the board (a setting of the unit). */
export const BOARD_CELLS = [{ key: 'm1', nrpn: 92, offset: 86, shift: 4, max: 15 }, { key: 'm2', nrpn: 93, offset: 86, shift: 0, max: 15 }, { key: 'b84', nrpn: 84, offset: 84, max: 127 }, { key: 'b85', nrpn: 85, offset: 85, max: 63 }];
/** Per board (lpf ssm svf dsp pvk 4pm dly sp): what each place is. */
export const BOARDS = [
  {},
  { b84: ['High pass cutoff', r(0, 127)] },
  { m1: ['Mode 1', o('svf1')], m2: ['Mode 2', o('svf2')], b84: ['Cutoff 2', r(0, 127)], b85: ['Resonance 2', r(0, 63)] },
  { m1: ['Order', o('route')], m2: ['Effect', o('fx')], b84: ['Parameter 1', r(0, 127)], b85: ['Parameter 2', r(0, 63)] },
  { m1: ['Mode', o('svf1', 2)], b84: ['Overdrive', OFF_ON], b85: ['FM', OFF_ON] },
  { m1: ['Mode', o('pole')], m2: ['Flavour', o('flavour')] },
  { m1: ['Feedback', r(0, 15)], m2: ['Feedback EQ', r(0, 15)], b84: ['Time', r(0, 127)], b85: ['Level', r(0, 63)] },
  { m1: ['Mode', o('sp')], b84: ['Feedback', r(0, 127)] },
];
export const MATRIX_GROUP = 'Modulation matrix', OP_GROUP = 'Operators';
export const MATRIX_ROWS = range(12).flatMap((i) => [
  [32 + 3 * i, 32 + 3 * i, null, 'mod', MATRIX_GROUP, 'Source', o('source', 28)],
  [33 + 3 * i, 33 + 3 * i, null, 'mod', MATRIX_GROUP, 'Destination', { options: DEST_ORDER.map((v) => [v, LISTS.dest[v].label]), control: 'list' }],
  [34 + 3 * i, 34 + 3 * i, null, 'mod', MATRIX_GROUP, 'Amount', s8(-63, 63)],
].map((x) => ({ row: x, slot: i + 1 })));
/** Two operators of 6 + 6 + 4 bits in two bytes each. */
export const OPERATORS = [0, 1].flatMap((i) => {
  const at = 87 + 2 * i;
  return [
    { key: `op${i}a`, nrpn: 94 + 3 * i, offset: at, label: 'Input A', type: o('source'), get: (d) => d[at] & 0x3f, set: (d, v) => { d[at] = (d[at] & 0xc0) | (v & 0x3f); } },
    { key: `op${i}b`, nrpn: 95 + 3 * i, offset: at, label: 'Input B', type: o('source'), get: (d) => (d[at + 1] >> 3) | ((d[at] & 0x40) >> 1), set: (d, v) => { d[at] = (d[at] & 0xbf) | ((v & 0x20) << 1); d[at + 1] = (d[at + 1] & 7) | ((v & 0x1f) << 3); } },
    { key: `op${i}o`, nrpn: 96 + 3 * i, offset: at + 1, label: 'Operation', type: o('op'), get: (d) => (d[at + 1] & 7) | ((d[at] & 0x80) >> 4), set: (d, v) => { d[at] = (d[at] & 0x7f) | ((v & 8) << 4); d[at + 1] = (d[at + 1] & 0xf8) | (v & 7); } },
  ].map((x) => ({ ...x, slot: i + 1 }));
});
export const PLAY_ROWS = [
  [144, 76, [0, 6], 'seq', 'Voice', 'Portamento', r(0, 63)], [145, 76, [6, 1], 'seq', 'Voice', 'Legato', OFF_ON],
  [100, 77, null, 'seq', 'Sequencer and arpeggiator', 'Mode', o('mode'), 'Step: the notes play and the sequence gives only its controller values. Arpeggio: held notes are repeated. Sequence: the notes of the sequence play'],
  [101, 78, null, 'seq', 'Sequencer and arpeggiator', 'Tempo', TEMPO], [102, 79, null, 'seq', 'Sequencer and arpeggiator', 'Groove', o('groove')], [103, 80, null, 'seq', 'Sequencer and arpeggiator', 'Groove amount', r(0, 127)],
  [104, 81, [4, 4], 'seq', 'Sequencer and arpeggiator', 'Arpeggio direction', o('direction')], [105, 81, [0, 4], 'seq', 'Sequencer and arpeggiator', 'Arpeggio octaves', r(1, 4)],
  [106, 82, null, 'seq', 'Sequencer and arpeggiator', 'Arpeggio pattern', { options: range(16).map((v) => [v, v === 15 ? 'Sequence' : `Pattern ${v + 1}`]), control: 'list' }, 'Sequence: the arpeggio takes the rhythm of the sequence'],
  [107, 83, null, 'seq', 'Sequencer and arpeggiator', 'Division', o('division')],
];
export const pause = (v) => `${v & 15 ? `${100 + 128 * (v & 15)} ms` : 'Off'}${v & 16 ? ', screen saver on' : ''}`;
// settings: [NRPN number that sounds at once or null, offset, group, label, type, help]
export const SETTING_ROWS = [
  [142, 0, 'Pitch', 'Octave', s8(-2, 2)], [143, 1, 'Pitch', 'Scale', o('raga')], [146, 4, 'Pitch', 'Tuning', s8(-127, 127), '128 steps for a semitone'],
  [null, 5, 'MIDI', 'MIDI channel', { options: [[0, 'All channels'], ...range(16, 1).map((c) => [c, `Channel ${c}`])], control: 'list' }],
  [null, 6, 'MIDI', 'MIDI out', o('out'), 'What the unit sends. Panel changes: the editor follows the knobs of the unit'],
  [null, 9, 'Hardware', 'Filter board', o('board'), 'The filter board that is built in. The Filter page of a patch shows the settings of this board'],
  [null, 10, 'Hardware', 'Programmer', { options: [[0, 'None'], [1, 'Programmer board'], [2, 'Shruthi XT']], control: 'list' }],
  [null, 7, 'Display', 'Start page', o('start')], [null, 8, 'Display', 'Name of a changed value', { options: range(32).map((v) => [v, pause(v)]), control: 'list' }, 'How long the display shows the full name and the value after a change'],
  [null, 11, 'Display', 'Snap', OFF_ON, 'On: a knob takes hold when it passes the value of the patch'],
];
// controllers the unit takes and sends for a parameter (it sends 96, but takes it as "one step up" for the last NRPN): controller -> NRPN number, how a value of 0-127 becomes a value of the parameter
const C = (cc, nrpn, min, max, raw) => [cc, { nrpn, min, max, raw: !!raw }];
export const CONTROLS = new Map([
  C(20, 0, 0, 34), C(21, 1, 0, 127, 1), C(22, 2, -24, 24), C(23, 11, 0, 10), C(24, 4, 0, 34), C(25, 5, 0, 127, 1), C(26, 6, -24, 24), C(27, 7, 0, 127, 1),
  C(29, 8, 0, 63), C(30, 9, 0, 63), C(31, 10, 0, 63), C(28, 3, 0, 13), C(14, 12, 0, 127, 1), C(74, 12, 0, 127, 1), C(15, 13, 0, 63), C(71, 13, 0, 63), C(102, 14, 0, 63), C(103, 15, 0, 63),
  ...range(8).map((i) => C(104 + i, 16 + i, 0, 127, 1)), C(73, 20, 0, 127, 1), C(72, 23, 0, 127, 1),
  ...[0, 4].flatMap((k) => [C(112 + k, 24 + k, 0, 20), C(113 + k, 25 + k, 0, 143), C(114 + k, 26 + k, 0, 127, 1), C(115 + k, 27 + k, 0, 3)]),
  C(75, 100, 0, 2), C(76, 102, 0, 5), C(77, 103, 0, 127, 1), C(78, 104, 0, 4), C(79, 105, 1, 4), C(80, 106, 0, 15), C(81, 107, 0, 11),
  C(82, 142, -2, 2), C(83, 143, 0, 32), C(84, 144, 0, 63), C(5, 144, 0, 63), C(68, 145, 0, 1),
  C(12, 84, 0, 127, 1), C(13, 85, 0, 63), C(85, 92, 0, 5), C(86, 93, 0, 5), C(87, 92, 0, 4), C(88, 93, 0, 15), C(89, 92, 0, 1), C(90, 84, 0, 1), C(91, 85, 0, 1), C(92, 92, 0, 14), C(93, 93, 0, 3), C(94, 92, 0, 15), C(95, 93, 0, 15), C(96, 92, 0, 3),
]);
/** A controller value as the unit reads it. */
export const scaled = ({ min, max, raw }, v) => (raw ? v : min + (((max - min + 1) * (v << 1)) >> 8));
