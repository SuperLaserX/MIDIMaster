// The Cheetah MD16's settings with the words its display has for them, from its OS 2.06: every value was set in the memory
// of the running OS and read off its display (tests/cheetah-md16-emu.test.js does it again). No DOM.
import * as M from './cheetah-md16-memory.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const OFF_ON = [[0, 'OFF'], [1, 'ON']];
const texts = (list) => list.map((t, i) => [i, t]);
const range = (lo, hi) => [lo, hi];
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
export const NOTES = upTo(128).map((n) => [n, `${n} ${noteText(n)}`]);

// ------------------------------------------------------------------ samples: the names are in the sample ROM, not in the OS
/** The two names its manual gives with their numbers; 1-41 are built in, the numbers after them come with cartridges. */
export const SAMPLE_NAMES = { 0: 'GATED KICK', 26: 'SIDE STICK' };
export const BUILT_IN = 41;
export const sampleText = (v) => (v >= M.NO_SAMPLE ? 'OFF' : `${v + 1}${SAMPLE_NAMES[v] ? ` ${SAMPLE_NAMES[v]}` : v >= BUILT_IN ? ' (cartridge)' : ''}`);
export const SAMPLES = [[M.NO_SAMPLE, 'OFF'], ...upTo(M.NO_SAMPLE).map((v) => [v, sampleText(v)])];

// ------------------------------------------------------------------ a pad: six bytes; bytes 1-5 are also a pattern's sound
const from1 = (n) => upTo(n).map((v) => [v, String(v + 1)]);
export const PAN = upTo(16).map((v) => [v, v === 0 ? '0 by voice' : v === 1 ? '1 left' : v === 8 ? '8 centre' : v === 15 ? '15 right' : String(v)]);
/** [key, label, byte, shift, bits, options | [lo, hi], help, short] in the order of the VOICE menu (its numbers in the help). */
export const SOUND_FIELDS = [
  ['sample', 'Sample', 1, 0, 8, SAMPLES, 'VOICE 1. 1-41 are built in, higher numbers are cartridges', 'Sample'],
  ['tuning', 'Tuning', 2, 0, 7, range(1, 127), 'VOICE 3. 64 is normal, 127 one octave up, 1 six octaves down', 'Tuning'],
  ['reverse', 'Reverse', 2, 7, 1, OFF_ON, 'VOICE 4. Plays backwards', 'Rev.'],
  ['pan', 'Pan position', 3, 4, 4, PAN, 'VOICE 5. 0: the pan follows the number of the voice that plays', 'Pan'],
  ['envelope', 'Envelope', 3, 1, 3, from1(8), 'VOICE 6. Eight volume curves: 1 flat, 2 fades at the end, 3 falls, 4 falls in two steps, 5 rises and falls, 6 rises, 7 rises slowly, 8 rises in two steps', 'Env.'],
  ['setups', 'Use setups', 5, 0, 1, texts(['A', 'B']), 'VOICE 7. Which envelope length, auto pan, roll pan, auto pitch and echo it uses (Setup page: A and B)', 'A/B'],
  ['output', 'Voice output', 5, 5, 3, from1(8), 'VOICE 11. The first voice it plays on', 'Voice'],
  ['voices', 'No. of voices', 5, 2, 3, from1(8), 'VOICE 12. How many voices it may use, from Voice output on', 'Voices'],
  ['randStart', 'Rand. start', 4, 5, 1, OFF_ON, 'VOICE 13. Human level moves the start of the sample', 'R.start'],
  ['randPitch', 'Rand. pitch', 4, 7, 1, OFF_ON, 'VOICE 14. Human level moves the pitch', 'R.pitch'],
  ['human', 'Human level', 4, 0, 4, upTo(16).map((v) => [v, String(v)]), 'VOICE 15. 1-5 change with the volume, 6-10 at random, 11-15 at random with the volume kept', 'Human'],
  ['rollPan', 'Roll pan', 4, 4, 1, OFF_ON, 'VOICE 17. Moves the pan during a roll', 'Roll'],
  ['autoPan', 'Auto pan', 3, 0, 1, OFF_ON, 'VOICE 18. Moves the pan while it sounds', 'A.pan'],
  ['autoPitch', 'Auto pitch', 4, 6, 1, OFF_ON, 'VOICE 19. Moves the pitch while it sounds', 'A.pitch'],
  ['autoReverse', 'Auto reverse', 5, 1, 1, OFF_ON, 'VOICE 20. Every second hit plays backwards', 'A.rev.'],
];
/** Byte 0 is the pad's own: fixed volume (7), echo (6), opposite pan (5), then the volume 1-32 or the response 1-8. */
export const PAD_FIELDS = [
  ['fixed', 'Fixed volume', 0, 7, 1, OFF_ON, 'VOICE 8. On: always as loud as Volume says. Off: as loud as it is hit', 'Fixed'],
  ['volume', 'Volume level', 0, 0, 5, from1(32), 'VOICE 9, with Fixed volume on', 'Volume'],
  ['response', 'Pad response', 0, 0, 3, from1(8), 'VOICE 10, with Fixed volume off: how the pad answers to touch', 'Resp.'],
  ['opposite', 'Opposite pan', 0, 5, 1, OFF_ON, 'VOICE 16. Pans to the other side', 'Opp.'],
  ['echo', 'Pad echo', 0, 6, 1, OFF_ON, 'VOICE 21. Echo set A or B (Setup page)', 'Echo'],
];
export const read = (d, f, at = 0) => (d[at + f[2]] >> f[3]) & ((1 << f[4]) - 1);
export const write = (d, f, v, at = 0) => { const m = ((1 << f[4]) - 1) << f[3]; d[at + f[2]] = (d[at + f[2]] & ~m & 255) | ((v << f[3]) & m); return d; };
/** The text of a value of a field, as in the editor. */
export const fieldText = (f, v) => (Array.isArray(f[5][0]) ? f[5].find(([x]) => x === v)?.[1] ?? `? ${v}` : String(v));

/** A pattern's hit: the volume 1-32 and three switches (step edit, VOICE 8, 9, 16, 21). */
export const HIT = { VOLUME: 31, OPPOSITE: 32, POSTQ: 64, RANDOM: 128 };

// ------------------------------------------------------------------ the settings: [address, shift, bits, key, label, group, options | [lo, hi], help, text(v)]
const signed = (lo) => (v) => String(v + lo);
const list = (n, text) => upTo(n).map((v) => [v, text(v)]);
/** Sixteen values from -8 to +8 that leave out 0: 0-7 are -8 to -1, 8-15 are 1 to 8. */
export const STEP_TEXT = (v) => String(v < 8 ? v - 8 : v - 7);
const steps = list(16, STEP_TEXT);
export const QUANTISE = ['OFF', '1/192', '1/128', '1/96', '1/64', '1/48', '1/32', '1/24', '1/16', '1/12', '1/8', '1/6', '1/4'];
export const RANDOMISE = ['OFF', '±1/384', '±1/192', '±1/128', '±1/96', '±1/64', '±1/48', '±1/32', '±1/24', '±1/16'];
const FOOT = ['1 Start/Stop', '2 Accent', '3 Shift', '4 Swap all pads', '5 Rotate pads', '6 Next pattern at once', '7 Next pattern in turn'];
export const TEMPO = [20, 240];
const G = { play: 'Playing', tempo: 'Timing', click: 'Click', rec: 'Recording', midi: 'MIDI', a: 'Setups A', b: 'Setups B', echo: 'Pads and echo', trig: 'Pads start patterns', foot: 'Footswitches', mix: 'Mix', chain: 'Song chain' };
export const GROUPS = G;
const on = (a, bit, key, label, group, help) => [a, bit, 1, key, label, group, OFF_ON, help];
export const SETTINGS = [
  [0x1c7, 0, 8, 'tempo', 'Tempo', G.tempo, TEMPO, 'TEMPO 1'],
  [0x1c3, 0, 4, 'beats', 'Beats per bar', G.tempo, from1(16), 'TEMPO 2. New patterns get it; a pattern brings its own when it plays'],
  [0xcc, 0, 4, 'quantise', 'Quantise', G.tempo, texts(QUANTISE), 'TEMPO 3'],
  [0xcc, 4, 4, 'randomise', 'Randomise', G.tempo, texts(RANDOMISE), 'TEMPO 4. How far hits with timing randomise move'],
  on(0xcb, 7, 'cyclic', 'Cyclic rand.', G.tempo, 'TEMPO 5'),
  [0x1c5, 4, 4, 'cyclicTime', 'Cyclic time', G.tempo, steps, 'TEMPO 6'],
  on(0xcb, 4, 'swing', 'Swing', G.tempo, 'TEMPO 7'),
  [0x1c5, 0, 4, 'swingDepth', 'Swing depth', G.tempo, steps, 'TEMPO 8'],
  on(0xc8, 4, 'recordClik', 'Record clik', G.click, 'TEMPO 9'),
  on(0xc8, 7, 'playClik', 'Play clik', G.click, 'TEMPO 10'),
  on(0xc8, 6, 'quantClik', 'Quant. clik', G.click, 'TEMPO 11. A click on every quantise step'),
  on(0xc9, 3, 'countIn', 'Count-in', G.click, 'TEMPO 12'),
  on(0xc8, 5, 'clikTape', 'Clik > tape', G.click, 'TEMPO 13. The click also goes to Tape Out'),
  [0x1c4, 0, 8, 'clikSample', 'Clik sample', G.click, SAMPLES, 'TEMPO 14'],
  [0x1c2, 0, 7, 'clikTuning', 'Clik tuning', G.click, [1, 127], 'TEMPO 15. 64 is normal'],
  on(0x1c2, 7, 'clikReverse', 'Clik reverse', G.click, 'TEMPO 16'),
  [0xc8, 0, 3, 'clikVoice', 'Clik voice No.', G.click, from1(8), 'TEMPO 17'],
  [0x1c3, 4, 4, 'clikPan', 'Clik pan', G.click, PAN, 'TEMPO 18'],
  [0xcb, 6, 1, 'recMode', 'Rec. mode', G.rec, texts(['CYCLE', 'TAPE']), 'RECORD 2. TAPE: the pattern gets as long as you play'],
  [0xcb, 5, 1, 'cycle', 'Cycle', G.rec, texts(['MIX', 'OVERWRITE']), 'RECORD 3'],
  on(0xc9, 4, 'postQuant', 'Post-quant.', G.rec, 'RECORD 4. Recorded hits keep their time and move to the grid as they play'),
  on(0xc9, 0, 'testTuning', 'Test tuning', G.rec, 'UTILS 14. Deleting hits with a pad compares the tuning too'),
  [0xcd, 6, 2, 'sync', 'Sync clock', G.midi, texts(['INT', 'MIDI', 'TAPE']), 'MIDI 1'],
  [0xc9, 1, 2, 'syncDelay', 'Sync delay', G.midi, null, 'MIDI 2. Three delays; the display shows ON for each'],
  on(0xc9, 6, 'clockDelay', 'Clock delay', G.midi, 'MIDI 3'),
  [0xce, 0, 5, 'rxChannel', 'Rx channel', G.midi, [...from1(16), [16, 'OMNI']], 'MIDI 4'],
  on(0xca, 3, 'merge', 'MIDI merge', G.midi, 'MIDI 5. What comes in also goes out'),
  on(0xca, 2, 'rxNotes', 'Rx notes', G.midi, 'MIDI 6. Notes play the pads'),
  on(0xca, 4, 'rxPatt', 'Rx patt/song', G.midi, 'MIDI 7. Program change and song select'),
  on(0xca, 5, 'rxStart', 'Rx start/stop', G.midi, 'MIDI 8'),
  on(0xca, 1, 'rxPosition', 'Rx song PP', G.midi, 'MIDI 9. Song position'),
  on(0xca, 7, 'rxSamples', 'Rx sample No.', G.midi, 'MIDI 10. Notes play samples by their number, not pads'),
  on(0xce, 5, 'rxToTx', 'Rx > Tx channel', G.midi, 'MIDI 11. On: it sends on the Rx channel, and Tx channel shows RX'),
  [0xcd, 0, 4, 'txChannel', 'Tx channel', G.midi, from1(16), 'MIDI 12'],
  on(0xca, 6, 'txNotes', 'Tx notes', G.midi, 'MIDI 13'),
  on(0xce, 6, 'txClocks', 'Tx clocks', G.midi, 'MIDI 14'),
  on(0x1e3, 6, 'txPatt', 'Tx patt/song', G.midi, 'MIDI 15'),
  on(0xca, 0, 'txStart', 'Tx start/stop', G.midi, 'MIDI 16'),
  ...[['a', 0, 'A', 1], ['b', 4, 'B', 2]].flatMap(([k, sh, name, n]) => [
    [0x1e2, sh, 4, `envLength${name}`, `Env. length ${name}`, G[k], from1(16), `UTILS ${n}. How long the envelopes take`],
    [0x1df, sh, 4, `autoPan${name}`, `Auto pan ${name}`, G[k], steps, `UTILS ${n + 2}`],
    [0x1e0, sh, 4, `rollPan${name}`, `Roll pan ${name}`, G[k], steps, `UTILS ${n + 4}`],
    [0x1e1, sh, 4, `autoPitch${name}`, `Auto pitch ${name}`, G[k], steps, `UTILS ${n + 6}`],
    [name === 'A' ? 0x1f5 : 0x1f6, 3, 5, `fxRate${name}`, `FX rate ${name}`, G[k], from1(32), `FUNC ${name === 'A' ? 5 : 8}. Pad echo: the time between repeats`],
    [name === 'A' ? 0x1f7 : 0x1f8, 0, 4, `fxRepeats${name}`, `FX repeats ${name}`, G[k], from1(16), `FUNC ${name === 'A' ? 6 : 9}`],
    [name === 'A' ? 0x1f7 : 0x1f8, 4, 4, `fxFade${name}`, `FX fade ${name}`, G[k], steps, `FUNC ${name === 'A' ? 7 : 10}. How each repeat gets softer or louder`],
  ]),
  on(0xcb, 1, 'autoVoice', 'Auto voice', G.play, 'UTILS 9. Finds a free voice by itself'),
  [0xcf, 3, 4, 'accent', 'Accent level', G.play, steps, 'UTILS 10'],
  on(0xcb, 0, 'chromTune', 'Chrom. tune', G.play, 'UTILS 13. The panel shows and steps tunings in semitones'),
  on(0xce, 7, 'rollOver', 'Roll over', G.play, 'UTILS 15. UP and DOWN go on at the other end of a range'),
  on(0xcb, 2, 'padFill', 'Pad fill', G.echo, 'FUNC 1. A pad held down repeats on the quantise grid'),
  [0x1e3, 0, 6, 'chromPad', 'Chrom. pad No.', G.echo, from1(64), 'FUNC 2. The pad whose sound the chromatic pads play'],
  on(0x1e3, 7, 'chromPads', 'Chrom. pads', G.echo, 'FUNC 3. The pads play one sound in semitones'),
  [0x1e4, 0, 5, 'fineTuning', 'Fine tuning', G.echo, list(20, signed(-9)), 'FUNC 4. Of the chromatic pads'],
  on(0xcf, 7, 'reTrig', 'Re-trig mode', G.trig, 'FUNC 27. On: the pattern starts at once. Off: after the one that plays'),
  on(0x1ca, 6, 'contTrigger', 'Cont. trigger', G.trig, 'FUNC 28'),
  [0x1e4, 5, 3, 'reTrigRepeats', 'Re-trig repeats', G.trig, from1(8), 'FUNC 29'],
  [0x1f9, 6, 2, 'threshold', 'Threshold', G.echo, from1(4), 'FUNC 30. How hard a pad must be hit'],
  ...upTo(16).map((i) => [0x1e5 + i, 0, 8, `trig${i}`, `Pad ${33 + i}`, G.trig, 'pattern', `FUNC ${11 + i}. The pattern this pad starts`]),
  [0x1f9, 0, 3, 'foot1', 'Footswitch 1', G.foot, texts(FOOT), 'UTILS 11'],
  [0x1f9, 3, 3, 'foot2', 'Footswitch 2', G.foot, texts(FOOT), 'UTILS 12. Only the rack MD16R has the socket'],
  [0xcd, 4, 2, 'master', 'Master vol.', G.mix, from1(4), 'SHIFT VOICE 1. Controller 7 sets it too'],
  on(0x1ca, 7, 'mono', 'Mono mix', G.mix, 'SHIFT VOICE 2'),
  ...upTo(8).map((i) => on(0x1c6, 7 - i, `mix${i}`, `Stereo mix ${i + 1}`, G.mix, `SHIFT VOICE ${3 + i}. Voice ${i + 1} is in the stereo output`)),
  [0x1c8, 0, 8, 'pattern', 'Pattern', G.play, 'patternAt', 'PATT 1. The one selected now'],
  [0x1c9, 0, 8, 'song', 'Song', G.play, 'songAt', 'SHIFT PATT 1. The one selected now'],
  [0xc9, 7, 1, 'mode', 'Plays', G.play, texts(['Patterns', 'Songs']), 'What START plays: the PATT and SHIFT PATT keys choose it'],
  [0x1ca, 0, 6, 'chainDelay', 'Chain delay', G.chain, list(64, (v) => (v ? `${2 * v} beats` : '0 wait for START')), 'SHIFT PLAY 1. The pause between the songs of the chain'],
  ...upTo(20).map((i) => [0x1cb + i, 0, 8, `chain${i}`, `Place ${i + 1}`, G.chain, 'song', 'SHIFT PLAY, then SHIFT RECORD. The chain ends at the first END']),
];
SETTINGS.find((s) => s[3] === 'syncDelay')[6] = texts(['OFF', 'ON 1', 'ON 2', 'ON 3']);
/** Two words, low byte first: how long a new pattern is, in 96ths of a beat, and where PLAY starts, in quarters of a beat. */
export const NEW_LENGTH = M.at(0x1c0), CUE = M.at(0x1be);
/** Which bits of the head are settings the editor changes. Not among them: the places of the memory (01BA-01BD), the
 *  auxiliary pads' bit, how often the pads were rotated, and what the OS never uses (01FA-01FF and some single bits). */
export const MASK = (() => {
  const m = new Uint8Array(M.HEAD);
  for (const [a, sh, bits] of SETTINGS) m[M.at(a)] |= ((1 << bits) - 1) << sh;
  for (const a of [NEW_LENGTH, NEW_LENGTH + 1, CUE, CUE + 1]) m[a] = 255;
  return m;
})();
