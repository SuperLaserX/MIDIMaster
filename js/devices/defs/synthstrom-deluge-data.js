// Synthstrom Deluge: the settings of its synth, kit and song files: where each stands, what the unit takes when it is missing, how its
// menus show it. Read from files that the unit's own program (community firmware c1.3.0) wrote and loaded in an emulator, tests/synthstrom-deluge-emu.test.js.
// Names are those of the unit's menus. docs/devices/synthstrom-deluge.md.
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const MIN = -0x80000000, MAX = 0x7fffffff, half = (n) => Math.trunc(n / 2);

// ---------------------------------------------------------------- how a stored number shows. from(stored) -> shown, to(shown) -> stored
const linear = (raw) => Number((BigInt(raw + 0x80000000) * 50n + 0x80000000n) >> 32n);
export const VIEW = {
  // 0-50 over the whole range
  u: { min: 0, max: 50, from: linear, to: (v) => (v >= 50 ? MAX : v <= 0 ? MIN : v * 85899345 + MIN) },
  // the same as a plain number without sign (arpeggios of MIDI and gate rows, the reverb)
  n: { min: 0, max: 50, from: (raw) => Number((BigInt(raw >>> 0) * 50n + 0x80000000n) >> 32n), to: (v) => (v >= 50 ? -1 : (v * 85899345) | 0) },
  r: { min: 0, max: 50, from: (raw) => Math.round(Math.max(raw, 0) / 0x80000000 * 50), to: (v) => Math.min(MAX, Math.round(v / 50 * 0x80000000)) },
  // upper half only (pulse width, compressor threshold)
  h: { min: 0, max: 50, from: (raw) => Number((BigInt(raw) * 100n + 0x80000000n) >> 32n), to: (v) => (v >= 50 ? MAX : v <= 0 ? 0 : half(v * 85899345)) },
  // -25 to 25
  p: { min: -25, max: 25, center: 0, from: (raw) => Number((BigInt(raw) * 50n + 0x80000000n) >> 32n), to: (v) => (v >= 25 ? MAX : v <= -25 ? MIN : v * 85899344), format: (v) => (v ? `${v > 0 ? '+' : ''}${v}` : '0') },
  // the steps of a gold knob, -64 to 64
  k: { min: -64, max: 64, center: 0, from: (raw) => Math.floor((raw + 0x1000000) / 0x2000000), to: (v) => (v >= 64 ? MAX : v * 0x2000000) },
  // 128 steps of a knob from 0 up (compressor)
  c: { min: 0, max: 127, from: (raw) => Math.max(0, raw >> 24), to: (v) => (v >= 127 ? MAX : v << 24) },
  i: { from: (raw) => raw, to: (v) => v },
};
const table = (list, times) => { const t = list.split(' ').map((x) => Number(x) * times); return { min: 0, max: 50, from: (raw) => { let b = 0; t.forEach((x, i) => { if (Math.abs(x - raw) < Math.abs(t[b] - raw)) b = i; }); return b; }, to: (v) => t[Math.max(0, Math.min(50, v))] }; };
VIEW.A = table('262144 221969 187951 159147 134757 114105 96618 81811 69273 58656 49667 42055 35610 30153 25532 21619 18306 15500 13125 11113 9410 7968 6747 5713 4837 4096 3468 2937 2487 2106 1783 1510 1278 1082 917 776 657 556 471 399 338 286 242 205 174 147 124 105 89 76 64', 4);
VIEW.R = table('32691 4604 2444 1648 1234 980 809 685 592 519 460 412 372 338 309 283 261 241 224 208 194 181 169 159 149 140 132 124 117 110 104 98 93 88 83 78 74 70 66 62 59 56 53 50 47 44 41 39 36 34 32', 8);
VIEW.g = { min: -1, max: 360, from: (raw) => (raw === -1 ? -1 : Math.floor((raw >>> 0) / 11930464)), to: (v) => (v < 0 ? -1 : (v * 11930464) | 0), format: (v) => (v < 0 ? 'Off' : `${v}°`) };

// ---------------------------------------------------------------- lists: what the file says, what the menu says
const L = (text) => text.split(',').map((t) => { const [a, b] = t.trim().split('='); return [a, b ?? a]; });
export const LISTS = {
  osc: L('square=Square,saw=Saw,analogSaw=Analog Saw,analogSquare=Analog Square,sine=Sine,triangle=Triangle,sample=Sample,wavetable=Wavetable,inLeft=Input (left),inRight=Input (right),inStereo=Input (stereo),dx7=DX7'),
  lfo: L('sine=Sine,triangle=Triangle,square=Square,saw=Saw,sah=S&H,rwalk=Random Walk,warbler=Warbler'),
  mode: L('subtractive=Subtractive,fm=FM,ringmod=Ringmod'),
  poly: L('auto=Auto,poly=Polyphonic,mono=Mono,legato=Legato,choke=Choke'),
  modfx: L('none=Off,flanger=Flanger,chorus=Chorus,phaser=Phaser,StereoChorus=Stereo Chorus,TapeWarble=Warble,dimension=Dimension,grainFX=Grain'),
  lpf: L('12dB=12dB Ladder,24dB=24dB Ladder,24dBDrive=Drive,SVF_Band=SVF Bandpass,SVF_Notch=SVF Notch,Off=Off'),
  hpf: L('HPLadder=HP Ladder,SVF_Band=SVF Bandpass,SVF_Notch=SVF Notch,Off=Off'),
  route: L('H2L=HPF > LPF,L2H=LPF > HPF,PARA=Parallel'),
  onoff: L('off=Off,arp=On'),
  notes: L('up=Up,down=Down,upDown=Up & Down,random=Random,walk1=Walk 1,walk2=Walk 2,walk3=Walk 3,asPlayed=As Played,pattern=Pattern'),
  octaves: L('up=Up,down=Down,upDown=Up & Down,alt=Alternate,random=Random'),
  mpe: L('off=Off,y=MPE Y,z=Aftertouch'),
};
const enumOf = (list) => list.map((t, i) => [i, t]);
export const OPTIONS = {
  B: [[0, 'Off'], [1, 'On']],
  sync: enumOf(['Off', '4-bar', '2-bar', '1-bar', '2nd', '4th', '8th', '16th', '32nd', '64th']),
  type: [[0, 'Even'], [10, 'Triplets'], [19, 'Dotted']],
  prio: enumOf(['Low', 'Medium', 'High']),
  loop: enumOf(['Cut', 'Once', 'Loop', 'Stretch']),
  chord: enumOf(['None', 'Fifth', 'Sus2', 'Minor', 'Major', 'Sus4', 'Minor 7', 'Dominant 7', 'Major 7']),
  delay: enumOf(['Digital', 'Analog']),
  engine: enumOf(['Auto', 'Modern', 'Vintage']),
  model: enumOf(['Freeverb', 'Mutable', 'Digital']),
  channel: [[255, 'Off'], ...range(16).map((n) => [n, `Ch ${n + 1}`])],
  cv: enumOf(range(4, 1).map((n) => `Gate ${n}`)),
  root: enumOf(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']),
};
// Which of 6 steps an arpeggio plays: X plays, - rests. The unit's own 51 rhythms
export const RHYTHMS = 'None X-- XX- X-X X-XX XX-- XXX- X--X XX-X X---- X-XXX XX--- XXXX- X---X XX-XX X-X-- XXX-X X--X- X--XX XXX-- XX--X X-XX- XX-X- X-X-X X----- X-XXXX XX---- XXXXX- X----X XX-XXX X-X--- XXXX-X X---X- XXX-XX X--XXX XXX--- XXXX-- X---XX XX--XX X-XX-- XXX--X X--XX- X-X-XX XX-X-- XXX-X- X--X-X X-XXX- XX---X XX--X- X-X--X XX-X-X'.split(' ');

export const SCALES = [['Major', 0xab5], ['Minor', 0x5ad], ['Dorian', 0x6ad], ['Phrygian', 0x5ab], ['Lydian', 0xad5], ['Mixolydian', 0x6b5], ['Locrian', 0x56b], ['Melodic minor', 0xaad], ['Harmonic minor', 0x9ad], ['Hungarian minor', 0x9cd], ['Marva (Indian)', 0xad3], ['Arabian', 0x575], ['Whole tone', 0x555], ['Blues', 0x4e9], ['Pentatonic minor', 0x4a9], ['Hirajoshi', 0x18d]];
OPTIONS.scale = SCALES.map(([t, v]) => [v, t]);

// ---------------------------------------------------------------- the settings. A line: key, where, kind (x: 8 hex digits, i: number, a list of
// LISTS), value when missing, view (of VIEW, of OPTIONS or low..high), section, group, label, help
const parse = (text) => text.trim().split('\n').filter((x) => x.trim() && !x.startsWith('//')).map((l) => {
  const [key, at, kind, dflt, view, section, group, label, help = ''] = l.split('|').map((x) => x.trim());
  const list = LISTS[kind], def = list ? list.findIndex(([x]) => x === dflt) : kind === 'x' ? parseInt(dflt, 16) | 0 : Number(dflt);
  return { key, at, kind: list ? 'e' : kind, list, def, view, section, group, label, help, optional: at.endsWith('?') };
}).map((s) => ({ ...s, at: s.at.replace('?', '') }));
const env = (n, a) => ['attack', 'decay', 'sustain', 'release'].map((k, i) => `env${n}${k} | defaultParams/envelope${n}/${k} | x | ${a[i]} | u | env | Envelope ${n} | ${k[0].toUpperCase()}${k.slice(1)}`).join('\n');
const lfo = (n, rate) => `lfo${n}type | lfo${n}/type | lfo | triangle | | lfo | LFO ${n} | Shape
lfo${n}rate | defaultParams/lfo${n}Rate | x | ${rate} | u | lfo | LFO ${n} | Rate
lfo${n}sync | lfo${n}/syncLevel | i | 0 | sync | lfo | LFO ${n} | Sync
lfo${n}st | lfo${n}/syncType | i | 0 | type | lfo | LFO ${n} | Sync Type`;
const PROB = [['noteProbability', 'Note Probability', '7FFFFFFF'], ['bassProbability', 'Bass Probability'], ['swapProbability', 'Swap Probability'], ['glideProbability', 'Glide Probability'], ['reverseProbability', 'Reverse Probability'], ['chordProbability', 'Chord Probability'], ['ratchetProbability', 'Ratchet Probability']];
const SPREAD = [['ratchetAmount', 'Ratchet Amount'], ['chordPolyphony', 'Chord Polyphony'], ['spreadVelocity', 'Velocity Spread'], ['spreadGate', 'Gate Spread'], ['spreadOctave', 'Octave Spread']];
/** The arpeggio's values stand in the parameters of a sound (x) or, for MIDI and gate rows, beside its switches (i). */
const arp = (kind, at, view, rate) => [`arpgate | ${at}${kind === 'x' ? 'arpeggiatorGate' : 'gate'} | ${kind} | 0 | ${kind === 'x' ? 'u' : 'u'} | arp | Arpeggiator | Gate`, `arprate | ${at}${rate} | ${kind} | 0 | u | arp | Arpeggiator | Rate`,
  `rhythm | ${at}rhythm | ${kind} | ${kind === 'x' ? '80000000' : 0} | ${view} | arp | Pattern | Rhythm`, `seqlen | ${at}sequenceLength | ${kind} | ${kind === 'x' ? '80000000' : 0} | ${view} | arp | Pattern | Sequence Length | 0: no end`,
  ...PROB.map(([k, l, d]) => `${k} | ${at}${k} | ${kind} | ${d ? (kind === 'x' ? d : -1) : kind === 'x' ? '80000000' : 0} | ${view} | arp | Randomizer | ${l}`),
  ...SPREAD.map(([k, l]) => `${k} | ${at}${k} | ${kind} | ${kind === 'x' ? '80000000' : 0} | ${view} | arp | Randomizer | ${l}`)].join('\n');
const ARP = `arpmode | arpeggiator/arpMode | onoff | off | | arp | Arpeggiator | Arpeggiator
arpsync | arpeggiator/syncLevel | i | 7 | sync | arp | Arpeggiator | Sync
arpst | arpeggiator/syncType | i | 0 | type | arp | Arpeggiator | Sync Type
arpnotes | arpeggiator/noteMode | notes | up | | arp | Pattern | Note Mode
arpoctmode | arpeggiator/octaveMode | octaves | up | | arp | Pattern | Octave Mode
arpoct | arpeggiator/numOctaves | i | 2 | 1..8 | arp | Pattern | Octaves
arprepeat | arpeggiator/stepRepeat | i | 1 | 1..8 | arp | Pattern | Step Repeat
arpchord | arpeggiator/chordType | i | 0 | chord | arp | Pattern | Chord Simulator
arplock | arpeggiator/randomizerLock | i | 0 | B | arp | Randomizer | Lock Randomizer | The same random choices each time
arpmpe | arpeggiator/mpeVelocity | mpe | off | | arp | Arpeggiator | Velocity From | MPE movement that sets the velocity
arpkit | arpeggiator/kitArp | i | 1 | B | arp | Arpeggiator | Include in Kit Arp`;
/** Delay, side chain, compressor and stutter: the same in sounds, kits and songs. */
const FX = (freq) => `delayping | delay/pingPong | i | 1 | B | fx | Delay | Pingpong
delaytype | delay/analog | i | 0 | delay | fx | Delay | Type
delaysync | delay/syncLevel | i | 7 | sync | fx | Delay | Sync
delayst | delay/syncType | i | 0 | type | fx | Delay | Sync Type
sideattack | sidechain/attack | i | 327244 | A | fx | Sidechain | Attack
siderelease | sidechain/release | i | 936 | R | fx | Sidechain | Release
sidesync | sidechain/syncLevel | i | 6 | sync | fx | Sidechain | Sync
sidest | sidechain/syncType | i | 0 | type | fx | Sidechain | Sync Type
compattack | audioCompressor/attack | i | 83886080 | c | fx | Compressor | Attack
comprelease | audioCompressor/release | i | 83886080 | c | fx | Compressor | Release
compratio | audioCompressor/ratio | i | 1073741824 | c | fx | Compressor | Ratio
comphpf | audioCompressor/compHPF | i | 0 | c | fx | Compressor | HPF | Low notes under it do not drive the compressor
compblend | audioCompressor/compBlend | i | 2147483647 | c | fx | Compressor | Blend
stquant | stutter/quantized | i | 1 | B | fx | Stutter | Quantize
streverse | stutter/reverse | i | 0 | B | fx | Stutter | Reverse
stping | stutter/pingPong | i | 0 | B | fx | Stutter | Pingpong
modfx | modFXType | modfx | none | | fx | Mod-FX | Type
lpfmode | lpfMode | lpf | 24dB | | filter | LPF | Mode
hpfmode | hpfMode | hpf | HPLadder | | filter | HPF | Mode
route | filterRoute | route | H2L | | filter | Routing | Filter Route
clip | clippingAmount? | i | 0 | 0..15 | fx | Distortion | Saturation`;
const DIST = (at) => `srr | ${at}/sampleRateReduction | x | 80000000 | u | fx | Distortion | Decimation
bitcrush | ${at}/bitCrush | x | 80000000 | u | fx | Distortion | Bitcrush
compthresh | ${at}/compressorThreshold | x | 0 | h | fx | Compressor | Threshold | 0: no compression
bass | ${at}/equalizer/bass | x | 0 | u | fx | EQ | Bass
treble | ${at}/equalizer/treble | x | 0 | u | fx | EQ | Treble
bassfreq | ${at}/equalizer/bassFrequency | x | 0 | u | fx | EQ | Bass Frequency
treblefreq | ${at}/equalizer/trebleFrequency | x | 0 | u | fx | EQ | Treble Frequency
stutter | ${at}/stutterRate | x | 0 | u | fx | Stutter | Rate`;
const osc = (n, ab, type) => `osc${n}type | osc${n}/type | osc | ${type} | | osc | Oscillator ${n} | Type
osc${n}level | defaultParams/osc${ab}Volume | x | 7FFFFFFF | u | osc | Oscillator ${n} | Level
osc${n}trans | osc${n}/transpose | i | 0 | -96..96 | osc | Oscillator ${n} | Transpose | Semitones
osc${n}cents | osc${n}/cents | i | 0 | -50..50 | osc | Oscillator ${n} | Cents
osc${n}pw | defaultParams/osc${ab}PulseWidth | x | 0 | h | osc | Oscillator ${n} | Pulse Width
osc${n}phase | osc${n}/retrigPhase | i | ${n === 1 ? -1 : 0} | g | osc | Oscillator ${n} | Retrigger Phase
osc${n}index | defaultParams/osc${ab}WavetablePosition | x | 0 | u | osc | Oscillator ${n} | Wave-index
osc${n}pitch | defaultParams/osc${ab}PitchAdjust? | x | 0 | k | osc | Oscillator ${n} | Knob Pitch | Pitch moved by a gold knob
osc${n}fb | defaultParams/carrier${n}Feedback | x | 80000000 | u | osc | Oscillator ${n} | Feedback
osc${n}loop | osc${n}/loopMode? | i | 0 | loop | osc | Oscillator ${n} | Repeat Mode
osc${n}rev | osc${n}/reversed? | i | 0 | B | osc | Oscillator ${n} | Reverse
osc${n}ts | osc${n}/timeStretchEnable? | i | 0 | B | osc | Oscillator ${n} | Speed Apart From Pitch | On: the speed stays when the pitch changes
osc${n}speed | osc${n}/timeStretchAmount? | i | 0 | -48..48 | osc | Oscillator ${n} | Speed
osc${n}lin | osc${n}/linearInterpolation? | i | 0 | B | osc | Oscillator ${n} | Linear Interpolation | Off: sinc, of better quality`;
const mod = (n) => `mod${n}amount | defaultParams/modulator${n}Amount | x | 80000000 | u | osc | FM Modulator ${n} | Level
mod${n}fb | defaultParams/modulator${n}Feedback | x | 80000000 | u | osc | FM Modulator ${n} | Feedback
mod${n}trans | modulator${n}/transpose? | i | 0 | -96..96 | osc | FM Modulator ${n} | Transpose | Semitones
mod${n}cents | modulator${n}/cents? | i | 0 | -50..50 | osc | FM Modulator ${n} | Cents
mod${n}phase | modulator${n}/retrigPhase? | i | 0 | g | osc | FM Modulator ${n} | Retrigger Phase
mod${n}pitch | defaultParams/mod${n}PitchAdjust? | x | 0 | k | osc | FM Modulator ${n} | Knob Pitch | Pitch moved by a gold knob`;

export const SOUND = parse(`
mode | mode | mode | subtractive | | main | Voice | Synth Mode
poly | polyphonic | poly | poly | | main | Voice | Polyphony
voices | maxVoices | i | 8 | 0..16 | main | Voice | Max Voices | 0: no limit of its own
priority | voicePriority | i | 1 | prio | main | Voice | Priority | When the unit runs out of voices, low ones end first
unison | unison/num | i | 1 | 1..8 | main | Unison | Number
detune | unison/detune | i | 8 | 0..50 | main | Unison | Detune
spread | unison/spread | i | 0 | 0..50 | main | Unison | Spread
porta | defaultParams/portamento | x | 80000000 | u | main | Voice | Portamento
volume | defaultParams/volume | x | 0 | u | main | Output | Master Level
pan | defaultParams/pan | x | 0 | p | main | Output | Pan
trans | transpose? | i | 0 | -96..96 | main | Pitch | Master Transpose | Semitones
cents | cents? | i | 0 | -50..50 | main | Pitch | Cents
pitch | defaultParams/pitchAdjust? | x | 0 | k | main | Pitch | Knob Pitch | Pitch moved by a gold knob
midich | midiOutput/channel | i | 255 | channel | main | MIDI Out | Channel | The sound plays an outside unit too
midinote | midiOutput/noteForDrum | i | 255 | note | main | MIDI Out | Note | For a kit row: the note it sends
${osc(1, 'A', 'square')}
${osc(2, 'B', 'square')}
oscsync | osc2/oscillatorSync? | i | 0 | B | osc | Oscillator 2 | Oscillator Sync | Oscillator 2 starts again with oscillator 1
noise | defaultParams/noiseVolume | x | 80000000 | u | osc | Noise | Level
dxengine | osc1/dx7enginemode? | i | 0 | engine | osc | Oscillator 1 | DX Engine
dxrandom | osc1/dx7randomdetune? | i | 0 | 0..99 | osc | Oscillator 1 | Random Detune
${mod(1)}
${mod(2)}
modto | modulator2/toModulator1? | i | 0 | B | osc | FM Modulator 2 | Modulates Modulator 1 | Off: it modulates the oscillators
wavefold | defaultParams/waveFold | x | 80000000 | u | fx | Distortion | Wavefold
lpffreq | defaultParams/lpfFrequency | x | 0 | u | filter | LPF | Frequency
lpfres | defaultParams/lpfResonance | x | 0 | u | filter | LPF | Resonance
lpfmorph | defaultParams/lpfMorph | x | 80000000 | u | filter | LPF | Morph | Drive in the ladder modes
hpffreq | defaultParams/hpfFrequency | x | 80000000 | u | filter | HPF | Frequency
hpfres | defaultParams/hpfResonance | x | 80000000 | u | filter | HPF | Resonance
hpfmorph | defaultParams/hpfMorph | x | 80000000 | u | filter | HPF | Morph | FM in the ladder mode
${env(1, [0, 0, 0, 0])}
${env(2, ['E6666654', 'E6666654', 'FFFFFFE9', 'E6666654'])}
${env(3, [0, 0, 0, 0])}
${env(4, [0, 0, 0, 0])}
${lfo(1, '1999997E')}
${lfo(2, 0)}
${lfo(3, '1999997E')}
${lfo(4, 0)}
${ARP}
${arp('x', 'defaultParams/', 'u', 'arpeggiatorRate')}
${FX()}
${DIST('defaultParams')}
modfxrate | defaultParams/modFXRate | x | 0 | u | fx | Mod-FX | Rate
modfxdepth | defaultParams/modFXDepth | x | 0 | u | fx | Mod-FX | Depth
modfxoffset | defaultParams/modFXOffset | x | 0 | u | fx | Mod-FX | Offset
modfxfb | defaultParams/modFXFeedback | x | 0 | u | fx | Mod-FX | Feedback
delayrate | defaultParams/delayRate | x | 0 | u | fx | Delay | Rate
delayfb | defaultParams/delayFeedback | x | 80000000 | u | fx | Delay | Amount
reverb | defaultParams/reverbAmount | x | 80000000 | u | fx | Reverb | Amount
sideshape | defaultParams/compressorShape | x | 7FFFFFFF | u | fx | Sidechain | Shape
sidesend | sideChainSend? | i | 0 | r | fx | Sidechain | Send to Sidechain | How hard this sound pushes the side chain
`);
/** A MIDI or gate row of a kit. */
export const DRUM = parse(`
drumch | channel | i | 0 | drum | main | Output | Channel
drumnote | note | i | 0 | note | main | Output | Note
${ARP.replace('| i | 7 | sync', '| i | 8 | sync').replace('| i | 2 | 1..8', '| i | 1 | 1..8')}
${arp('i', 'arpeggiator/', 'n', 'rate')}
`);
/** The effects of a whole kit or song. at: the element that holds their values. */
const whole = (at) => `volume | ${at}/volume | x | ${at === 'songParams' ? 0 : '35000000'} | u | main | Output | Volume
pan | ${at}/pan | x | 0 | p | main | Output | Pan
lpffreq | ${at}/lpf/frequency | x | 7FFFFFFF | u | filter | LPF | Frequency
lpfres | ${at}/lpf/resonance | x | 80000000 | u | filter | LPF | Resonance
lpfmorph | ${at}/lpfMorph | x | 80000000 | u | filter | LPF | Morph | Drive in the ladder modes
hpffreq | ${at}/hpf/frequency | x | 80000000 | u | filter | HPF | Frequency
hpfres | ${at}/hpf/resonance | x | 80000000 | u | filter | HPF | Resonance
hpfmorph | ${at}/hpfMorph | x | 80000000 | u | filter | HPF | Morph | FM in the ladder mode
${FX()}
${DIST(at)}
modfxrate | ${at}/modFXRate | x | E0000000 | u | fx | Mod-FX | Rate
modfxdepth | ${at}/modFXDepth | x | 0 | u | fx | Mod-FX | Depth
modfxoffset | ${at}/modFXOffset | x | 0 | u | fx | Mod-FX | Offset
modfxfb | ${at}/modFXFeedback | x | 80000000 | u | fx | Mod-FX | Feedback
delayrate | ${at}/delay/rate | x | 0 | u | fx | Delay | Rate
delayfb | ${at}/delay/feedback | x | 80000000 | u | fx | Delay | Amount
reverb | ${at}/reverbAmount | x | 80000000 | u | fx | Reverb | Amount
sideshape | ${at}/sidechainCompressorShape | x | DC28F5B2 | u | fx | Sidechain | Shape
sidevol | ${at}/sidechainCompressorVolume? | x | 0 | u | fx | Sidechain | Volume Ducking`;
export const KIT = parse(`${whole('defaultParams')}
pitch | defaultParams/pitchAdjust? | x | 0 | k | main | Output | Knob Pitch | Pitch moved by a gold knob`);
export const SONG = parse(`
ticktime | timePerTimerTick | i | 459 | | main | Song | Tempo
tickpart | timerTickFraction | i | 1610612736 | | main | Song |
magnitude | inputTickMagnitude | i | 1 | | main | Song |
temponow | songParams/tempo? | x | 0 | | main | Song |
swing | swingAmount | i | 0 | -49..49 | main | Song | Swing
swingstep | swingInterval | i | 7 | sync | main | Song | Swing Interval
root | rootNote | i | 0 | root | main | Song | Root Note
scale | modeNotes | m | 2741 | scale | main | Song | Scale | The notes stay as they are: only the pads follow the scale
${whole('songParams')}
rvmodel | reverb/model | i | 1 | model | reverb | Reverb | Model
rvroom | reverb/roomSize | i | 1288490112 | r | reverb | Reverb | Room Size
rvdamp | reverb/dampening | i | 1546188288 | r | reverb | Reverb | Damping
rvwidth | reverb/width | i | 2147483647 | r | reverb | Reverb | Width
rvhpf | reverb/hpf | i | 0 | r | reverb | Reverb | HPF
rvlpf | reverb/lpf | i | 2147483647 | r | reverb | Reverb | LPF
rvpan | reverb/pan | i | 0 | p | reverb | Reverb | Pan
rvattack | reverb/compressor/attack | i | 0 | A | reverb | Reverb sidechain | Attack
rvrelease | reverb/compressor/release | i | 0 | R | reverb | Reverb sidechain | Release
rvshape | reverb/compressor/shape | i | -601295438 | u | reverb | Reverb sidechain | Shape
rvsync | reverb/compressor/syncLevel | i | 4 | sync | reverb | Reverb sidechain | Sync
`);

// ---------------------------------------------------------------- modulation: sources and destinations as files name them
export const SOURCES = L('lfo1=LFO1,lfo2=LFO2,lfo3=LFO3,lfo4=LFO4,envelope1=Envelope 1,envelope2=Envelope 2,envelope3=Envelope 3,envelope4=Envelope 4,velocity=Velocity,note=Note,compressor=Sidechain,random=Random,aftertouch=Aftertouch,x=MPE X,y=MPE Y');
/** PATCHED: a cable can reach them; the others only a knob. */
export const PATCHED = L('volume=Level,oscAVolume=Osc1 level,oscBVolume=Osc2 level,noiseVolume=Noise level,pitch=Master pitch,oscAPitch=Osc1 pitch,oscBPitch=Osc2 pitch,oscAPhaseWidth=Osc1 pulse width,oscBPhaseWidth=Osc2 pulse width,oscAWavetablePosition=Osc1 wave position,oscBWavetablePosition=Osc2 wave position,carrier1Feedback=Osc1 feedback,carrier2Feedback=Osc2 feedback,modulator1Volume=FM mod1 level,modulator2Volume=FM mod2 level,modulator1Pitch=FM mod1 pitch,modulator2Pitch=FM mod2 pitch,modulator1Feedback=FM mod1 feedback,modulator2Feedback=FM mod2 feedback,waveFold=Wavefolder,pan=Master pan,lpfFrequency=LPF frequency,lpfResonance=LPF resonance,lpfMorph=LPF morph,hpfFrequency=HPF frequency,hpfResonance=HPF resonance,hpfMorph=HPF morph,'
  + [1, 2, 3, 4].map((n) => `env${n}Attack=Env${n} attack,env${n}Decay=Env${n} decay,env${n}Sustain=Env${n} sustain,env${n}Release=Env${n} release`).join(',') + ',lfo1Rate=LFO1 rate,lfo2Rate=LFO2 rate,lfo3Rate=LFO3 rate,lfo4Rate=LFO4 rate,volumePostFX=Master level,volumePostReverbSend=Sidechain level,delayRate=Delay rate,delayFeedback=Delay amount,reverbAmount=Reverb amount,modFXRate=Mod-FX rate,modFXDepth=Mod-FX depth,arpRate=Arp rate');
export const TARGETS = [...PATCHED, ...L('portamento=Portamento,stutterRate=Stutter rate,bass=Bass,treble=Treble,bassFreq=Bass frequency,trebleFreq=Treble frequency,sampleRateReduction=Decimation,bitcrushAmount=Bitcrush,modFXOffset=Mod-FX offset,modFXFeedback=Mod-FX feedback,compressorShape=Sidechain shape,compressorThreshold=Compressor threshold,arpGate=Arp gate,noteProbability=Note probability,bassProbability=Bass probability,swapProbability=Swap probability,glideProbability=Glide probability,reverseProbability=Reverse probability,chordProbability=Chord probability,ratchetProbability=Ratchet probability,ratchetAmount=Ratchet amount,sequenceLength=Sequence length,chordPolyphony=Chord polyphony,rhythm=Rhythm,spreadVelocity=Velocity spread,spreadGate=Gate spread,spreadOctave=Octave spread')];
/** Destinations of the whole sound: sources of a single voice cannot reach them. */
export const WHOLE = new Set(['volumePostFX', 'volumePostReverbSend', 'delayRate', 'delayFeedback', 'reverbAmount', 'modFXRate', 'modFXDepth', 'lfo1Rate', 'lfo3Rate', 'arpRate']);
export const FREE = new Set(['lfo1', 'lfo3', 'compressor']); // sources that are not of a single voice
export const CABLES = 32, KNOBS = 16, LEARNED = 24;
/** What the 16 gold knob places are in a new sound: [where, from]. */
export const KNOB_START = [['pan'], ['volumePostFX'], ['lpfResonance'], ['lpfFrequency'], ['env1Release'], ['env1Attack'], ['delayFeedback'], ['delayRate'], ['reverbAmount'], ['volumePostReverbSend', 'compressor'], ['pitch', 'lfo1'], ['lfo1Rate'], ['portamento'], ['stutterRate'], ['bitcrushAmount'], ['sampleRateReduction']];
export const KNOB_NAMES = ['Level / Pan', 'Cutoff / Res', 'Attack / Release', 'Delay', 'Sidechain / Reverb', 'Mod rate / Depth', 'Stutter / Custom 1', 'Custom 2 / 3'];
/** Cable amounts show as -50.00 to 50.00. */
export const amountFrom = (raw) => Number((BigInt(raw) * 5000n + 0x20000000n) >> 30n);
export const amountTo = (v) => Number((922337203685477n * BigInt(v)) >> 32n);

// ---------------------------------------------------------------- MIDI Follow: the controllers of the unit's own table (SETTINGS/MIDIFollow.XML)
export const FOLLOW = 'pitch=3 portamento=5 volumePostFX=7 pan=10 oscAPitch=12 oscBPitch=13 modulator1Pitch=14 modulator2Pitch=15 modFXRate=16 modFXFeedback=17 modFXOffset=18 waveFold=19 stutterRate=20 oscAVolume=21 oscAPhaseWidth=23 carrier1Feedback=24 oscAWavetablePosition=25 oscBVolume=26 compressorThreshold=27 oscBPhaseWidth=28 carrier2Feedback=29 oscBWavetablePosition=30 reverseProbability=36 spreadVelocity=37 spreadOctave=39 spreadGate=40 noiseVolume=41 rhythm=42 sequenceLength=43 chordPolyphony=44 ratchetAmount=45 noteProbability=46 bassProbability=47 chordProbability=48 ratchetProbability=49 arpGate=50 arpRate=51 delayFeedback=52 delayRate=53 modulator1Volume=54 modulator1Feedback=55 modulator2Volume=56 modulator2Feedback=57 lfo1Rate=58 lfo2Rate=59 compressorShape=60 sidechainCompressorVolume=61 bitcrushAmount=62 sampleRateReduction=63 lpfMorph=70 lpfResonance=71 env1Release=72 env1Attack=73 lpfFrequency=74 env1Decay=75 env1Sustain=76 env2Attack=77 env2Decay=78 env2Sustain=79 env2Release=80 hpfFrequency=81 hpfResonance=82 hpfMorph=83 bassFreq=84 trebleFreq=85 bass=86 treble=87 reverbAmount=91 modFXDepth=93 env3Attack=102 env3Decay=103 env3Sustain=104 env3Release=105 env4Attack=106 env4Decay=107 env4Sustain=108 env4Release=109 lfo3Rate=110 lfo4Rate=111 swapProbability=112 glideProbability=113'
  .split(' ').map((x) => x.split('=')).map(([k, v]) => [k, Number(v)]);
