// The patches and settings of the Roland SYSTEM-1 and SYSTEM-1m: every value, its place, range and texts, from the operating
// system the two share (1.30). docs/devices/roland-system1.md says where each comes from. The words on the cards are the panel's.
//
// A patch is 640 nibbles at 03 00 00 00: 64 values of two nibbles, the name (32 of its 128 nibbles are used), 48 values of eight.

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const names = (...list) => ({ options: list.map((t, v) => [v, t]) });
const ONOFF = names('OFF', 'ON'), centre = (v) => (v > 128 ? `+${v - 128}` : String(v - 128)), plus = (v) => (v > 0 ? `+${v}` : String(v));

/** The blocks of a patch as they are read and written: [address in the patch, nibbles]. An answer carries 120 nibbles without a
 *  loss (docs: at 128 the unit leaves a value out), and a block starts at the address of a value. */
export const BLOCKS = [[0x00, 96], [0x60, 32], [0x80, 32], [0x100, 120], [0x178, 120], [0x1f0, 120], [0x268, 24]];
export const PATCH_SIZE = BLOCKS.reduce((n, [, size]) => n + size, 0);
export const PATCH_END = 0x280, NAME = 0x80, NAME_LENGTH = 16;
/** Where the nibble at an address of a patch is in the data of the editor; -1: not in it. */
export const placeOf = (address) => { let at = 0; for (const [a, n] of BLOCKS) { if (address >= a && address < a + n) return at + address - a; at += n; } return -1; };

export const G = {
  lfo: 'LFO', osc1: 'OSC 1', osc2: 'OSC 2', mixer: 'MIXER', pitch: 'PITCH', filter: 'FILTER', amp: 'AMP', effects: 'EFFECTS', play: 'Playing', level: 'Patch volume',
  arp: 'ARPEGGIO', scatter: 'SCATTER', keys: 'Keyboard', raw: 'Values for a PLUG-OUT',
};
const WAVES = [['SAW', 'SQR', 'TRI', 'SAW 2', 'SQR 2', 'TRI 2'], ['NOISE SAW', 'LOGICAL OPERATION', 'FM', 'FM SYNC', 'VOWEL', 'CB']];
export const waveName = (extend, wave) => WAVES[extend ? 1 : 0][wave];
const MOD = names('MAN', 'LFO', 'P.ENV', 'F.ENV', 'A.ENV', 'S.OSC'), FEET = names("64'", "32'", "16'", "8'", "4'", "2'");

/** With TEMPO SYNC on, RATE and TIME are lengths of notes: [text, steps]. D: dotted, T: triplet. */
const RATES = ['2/1', '1/1D', '2/1T', '1/1', '1/2D', '1/1T', '1/2', '1/4D', '1/2T', '1/4', '1/8D', '1/4T', '1/8', '1/16D', '1/8T', '1/16', '1/32D', '1/16T', '1/32', '1/64D', '1/32T', '1/64', '1/128D', '1/64T', '1/128'].flatMap((t, i) => Array(i && i % 4 === 0 ? 11 : 10).fill(t));
const TIMES = ['1/32', ...['1/16T', '1/32D', '1/16', '1/8T', '1/16D', '1/8', '1/4T', '1/8D', '1/4', '1/2T', '1/4D', '1/2', '1/1T', '1/2D', '1/1'].flatMap((t) => Array(17).fill(t))];
export const rateText = (v) => RATES[v], timeText = (v) => TIMES[v];

const FADER = { control: 'fader' }, KNOB = { control: 'knob' }, BI = { control: 'knob', format: centre };
/** [name in the unit's backup files, key, label, group, highest value or texts, first value, help, more]. In the unit's order, ids 160h on. */
const adsr = (file, k, group, what, decay = 0) => [[`${file}_ATK`, `${k}a`, 'A', group, 255, 0, 'Attack time.', FADER], [`${file}_DCY`, `${k}d`, 'D', group, 255, decay, 'Decay time.', FADER],
  ...(what ? [[`${file}_SUS`, `${k}s`, 'S', group, 255, 255, 'Sustain level.', FADER], [`${file}_REL`, `${k}r`, 'R', group, 255, 0, 'Release time.', FADER]] : [])];
const osc = (n, g) => [
  [`OSC${n}_WAVE`, `wave${n}`, 'WAVE', g, names(...WAVES[0]), 0, 'EXTEND A or B selects which six waves the list has.', { wave: n }],
  [`OSC${n}_COLOR`, `color${n}`, 'COLOR', g, 255, 0, 'Changes the shape of the wave. The result depends on the wave.', KNOB],
  [`OSC${n}_MOD`, `mod${n}`, 'MOD', g, MOD, 0, 'What moves COLOR. MAN: only the knob. LFO, an envelope (PITCH, FILTER, AMP) or the sub oscillator (S.OSC).'],
  [`OSC${n}_RANGE`, `range${n}`, 'RANGE', g, FEET, 0, 'The octave of the oscillator.'],
];
const RAW = { control: 'number', input: 'number', raw: true };
export const VALUES = [
  ['LFO_WAVE', 'lfoWave', 'WAVE', G.lfo, names('SIN', 'TRI', 'SAW', 'SQR', 'S&H', 'RANDOM'), 0, 'The wave of the LFO.'],
  ['LFO_FADE', 'lfoFade', 'FADE TIME', G.lfo, 255, 0, 'How long after a note the LFO reaches its full depth.', KNOB], ['LFO_RATE', 'lfoRate', 'RATE', G.lfo, 255, 0, 'Speed of the LFO. With TEMPO SYNC on, a note length.', { ...KNOB, sync: rateText }],
  ['LFO_PITCH', 'lfoPitch', 'PITCH', G.lfo, 255, 128, 'How far the LFO moves the pitch.', BI], ['LFO_FLT', 'lfoFilter', 'FILTER', G.lfo, 255, 128, 'How far the LFO moves the filter cutoff.', BI], ['LFO_AMP', 'lfoAmp', 'AMP', G.lfo, 255, 128, 'How far the LFO moves the volume.', BI],
  ['LFO_TRIG', 'lfoKey', 'KEY TRIG', G.lfo, ONOFF, 0, 'ON: the LFO starts its wave again with each key.'],
  ...osc(1, G.osc1), ['OSC1_CRS_MOD', 'xmod', 'CROSS MOD', G.osc1, 255, 0, 'OSC 2 modulates the frequency of OSC 1.', KNOB],
  ...osc(2, G.osc2), ['OSC2_TUNE', 'fine2', 'FINE TUNE', G.osc2, 255, 128, 'Fine tuning of OSC 2.', BI], ['OSC2_RING', 'ring', 'RING', G.osc2, ONOFF, 0, 'Ring modulation: OSC 1 times OSC 2.'],
  ['OSC2_SYNC', 'sync', 'SYNC', G.osc2, ONOFF, 0, 'OSC 2 starts its wave again with each one of OSC 1.'], ['OSC2_COARSE', 'coarse2', 'COARSE TUNE', G.osc2, 11, 0, 'Pitch of OSC 2 in semitones.', { ...KNOB, min: -11, bias: 11, format: plus }],
  ['MIX_OSC1', 'mix1', 'OSC 1', G.mixer, 255, 0, 'Volume of OSC 1.', KNOB], ['MIX_OSC2', 'mix2', 'OSC 2', G.mixer, 255, 0, 'Volume of OSC 2.', KNOB], ['MIX_SUB_OSC', 'sub', 'SUB OSC', G.mixer, 255, 0, 'Volume of the sub oscillator.', KNOB], ['MIX_NOISE', 'noise', 'NOISE', G.mixer, 255, 0, 'Volume of the noise.', KNOB],
  ['MIX_OSC_TYPE', 'subType', 'OSC TYPE', G.mixer, names('-2OCT', '-1OCT'), 1, 'How far below OSC 1 the sub oscillator plays.'], ['MIX_NOISE_TYPE', 'noiseType', 'NOISE TYPE', G.mixer, names('PINK', 'WHITE'), 1, 'WHITE has more highs than PINK.'],
  ['PIT_ENV', 'pitchEnv', 'ENV', G.pitch, 255, 128, 'How far, and which way, the envelope moves the pitch.', BI], ...adsr('PIT', 'p', G.pitch, false),
  ['FLT_LPF', 'cutoff', 'LPF CUTOFF', G.filter, 255, 255, 'Cutoff frequency of the low-pass filter.', KNOB], ['FLT_TYPE', 'slope', 'LPF TYPE', G.filter, names('-24dB', '-12dB'), 1, 'How steeply the low-pass filter cuts, for each octave.'],
  ['FLT_RESO', 'reso', 'RESO', G.filter, 255, 0, 'Resonance.', KNOB], ['FLT_HPF', 'hpf', 'HPF CUTOFF', G.filter, 255, 0, 'High-pass filter: takes away the lows.', KNOB], ['FLT_ENV', 'filterEnv', 'ENV', G.filter, 255, 128, 'How far, and which way, the envelope moves the cutoff.', BI],
  ...adsr('FLT', 'f', G.filter, true, 255), ['FLT_KEY', 'filterKey', 'KEY', G.filter, 255, 0, 'Above 0, higher notes open the filter. Below 0, they close it.', BI],
  ...adsr('AMP', 'a', G.amp, true), ['AMP_TONE', 'tone', 'TONE', G.amp, 255, 128, 'Brightness of the sound.', BI], ['CRUSHER', 'crusher', 'CRUSHER', G.amp, 255, 0, 'Distorts the sound. CRUSHER TYPE on the System page selects how.', KNOB],
  ['REVERB', 'reverb', 'REVERB', G.effects, 255, 0, 'Loudness of the reverb.', KNOB], ['DELAY', 'delay', 'DELAY', G.effects, 255, 0, 'Loudness of the delay.', KNOB], ['DELAY_TM', 'delayTime', 'TIME', G.effects, 255, 0, 'Time of the delay. With TEMPO SYNC on, a note length.', { ...KNOB, sync: timeText }],
  ['PORTAMENTO', 'porta', 'PORTAMENTO', G.play, 255, 0, 'Time of the glide from note to note.', { ...KNOB, format: (v) => (v ? String(v) : 'OFF') }], ['LEGATO', 'legato', 'LEGATO', G.play, names('ALWAYS', 'LEGATO'), 0, 'LEGATO: glides only while the last key is still held.'],
  ['MONO', 'mono', 'KEY ASSIGN', G.play, names('POLY', 'MONO', 'UNISON'), 1, 'POLY: four notes. MONO: one note. UNISON: all voices on one note.'], ['BEND_RANGE', 'bend', 'BEND RANGE', G.play, 23, 1, 'Pitch bend in semitones.', { ...KNOB, format: (v) => String(v + 1) }],
  ['MOD_ASGN', 'modAssign', 'MOD ASIGN', G.raw, 127, 0, '', RAW], ['TEMPO_SYNC', 'tempoSync', 'TEMPO SYNC', G.play, ONOFF, 0, 'LFO RATE and delay TIME follow the tempo as note lengths.'],
  ...[1, 2, 3].map((n) => [`MOD_ID${n}`, `modId${n}`, `MOD ID ${n}`, G.raw, 255, 0, '', RAW]), ...[1, 2, 3].map((n) => [`MOD_PRM${n}`, `modPrm${n}`, `MOD PRM ${n}`, G.raw, 255, 0, '', RAW]),
  ['PAT_LEV', 'level', 'PATCH LEVEL', G.level, 255, 128, 'Loudness of this patch against the others.', BI], ['PAT_LEV_SW', 'levelOn', 'PATCH LEVEL SW', G.level, names('DISABLE', 'ENABLE'), 1, 'DISABLE: PATCH LEVEL has no effect.'],
  ['OSC1_EX', 'extend1', 'EXTEND', G.osc1, names('A', 'B'), 0, 'The two halves of the WAVE knob.'], ['OSC2_EX', 'extend2', 'EXTEND', G.osc2, names('A', 'B'), 0, 'The two halves of the WAVE knob.'],
];
/** The values of eight nibbles, from 03 00 02 00 (id 1B0h) on. */
export const WORDS = [
  ['INPUT_JACK_SW', 'jacks', 'INPUT JACK USING', G.raw, 65535, 0, '', RAW],
  ['ARP_SW', 'arp', 'ARPEGGIO', G.arp, ONOFF, 0, 'Plays held chords as an arpeggio.'], ['ARP_TYPE', 'arpType', 'ARP TYPE', G.arp, names('1OCT UP', '1OCT UP+DOWN', '1OCT DOWN', '2OCT DOWN', '2OCT UP+DOWN', '2OCT UP'), 0, 'The way and the range of the arpeggio.'],
  ['ARP_STEP', 'arpStep', 'ARP STEP', G.arp, names('1/4', '1/8', '1/16', '1/4T', '1/8T', '1/16T'), 0, 'Length of one step. T: triplet.'],
  ['SCAT_TYPE', 'scatter', 'TYPE', G.scatter, { options: upTo(10).map((v) => [v, String(v + 1)]) }, 0, 'How SCATTER changes the arpeggio.'], ['SCAT_DEP', 'scatterDepth', 'DEPTH', G.scatter, 5, 0, 'How much. 0: SCATTER is off. It works only while ARPEGGIO is ON.', { ...KNOB, min: -5, format: plus }],
  ['CTRL_OCT', 'octave', 'OCTAVE', G.keys, 3, 0, 'Moves the keyboard by octaves.', { ...KNOB, min: -3, format: plus }], ['CTRL_HOLD', 'hold', 'KEY HOLD', G.keys, ONOFF, 0, 'Notes go on after you release the keys.'],
  ...upTo(40).map((i) => [`PLUGOUT_EXTEND${String(i + 1).padStart(2, '0')}`, `ext${i + 1}`, `EXTEND PRM${String(i + 1).padStart(2, '0')}`, G.raw, 4294967295, 0, '', RAW]),
];

/** A patch to start from: OSC 1 alone, a filter that moves a little. */
export const BASE = { wave1: 0, range1: 3, wave2: 0, range2: 3, mix1: 200, cutoff: 170, filterEnv: 160, slope: 0, filterKey: 128, mono: 0, fd: 110, fs: 120, fr: 60, ad: 110, as: 210, ar: 50, lfoWave: 1, lfoRate: 130 };

const rows = (group, ...lists) => ({ group, rows: lists.map((keys) => ({ label: '', keys })) });
const ADSR = (k) => ['a', 'd', 's', 'r'].map((x) => k + x), ENVELOPE = (k) => ({ envelope: { keys: { attack: `${k}a`, decay: `${k}d`, sustain: `${k}s`, release: `${k}r` } } });
export const SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'play', label: 'Playing' }, { key: 'plugout', label: 'PLUG-OUT' }];
export const sectionOf = (group) => (group === G.raw ? 'plugout' : [G.play, G.level, G.arp, G.scatter, G.keys].includes(group) ? 'play' : 'sound');
export const LAYOUT = [
  rows(G.osc1, ['extend1', 'wave1', 'mod1', 'range1'], ['color1', 'xmod']), rows(G.osc2, ['extend2', 'wave2', 'mod2', 'range2'], ['color2', 'coarse2', 'fine2'], ['ring', 'sync']),
  rows(G.mixer, ['mix1', 'mix2', 'sub', 'noise'], ['subType', 'noiseType']), rows(G.lfo, ['lfoWave', 'lfoKey'], ['lfoFade', 'lfoRate'], ['lfoPitch', 'lfoFilter', 'lfoAmp']), rows(G.pitch, ['pitchEnv', 'pa', 'pd']),
  rows(G.filter, ['slope'], ['cutoff', 'reso', 'hpf', 'filterEnv', 'filterKey'], ADSR('f')), rows(G.amp, ['tone', 'crusher'], ADSR('a')), rows(G.effects, ['reverb', 'delay', 'delayTime']),
  rows(G.play, ['mono', 'legato', 'tempoSync'], ['porta', 'bend']), rows(G.level, ['level', 'levelOn']), rows(G.arp, ['arp', 'arpType', 'arpStep']), rows(G.scatter, ['scatter', 'scatterDepth']), rows(G.keys, ['octave', 'hold']), { group: G.raw },
];
export const INFO = {
  [G.filter]: ENVELOPE('f'), [G.amp]: ENVELOPE('a'), [G.pitch]: { envelope: { keys: { attack: 'pa', decay: 'pd' } } },
  [G.raw]: { table: true, note: 'The sound of the SYSTEM-1 does not use these values. A PLUG-OUT can. The unit gives them no other names.' },
};

/** The banks of the memory: eight patches each. PLUG-OUT patches have their own 64. */
export const BANKS = [...upTo(8).map((b) => [b, `SYSTEM-1 bank ${b + 1}`]), ...upTo(8).map((b) => [8 + b, `PLUG-OUT bank ${b + 1}`])];

// ------------------------------------------------------------------ the settings outside a patch
/** [address, nibbles, key, label, group, highest value or texts, first value, help, more]; a list per page. */
const hz = (low, high, last) => (v) => (v === 0 ? low : v === last ? high : String(v));
const OFFSET = (t) => `Moves ${t} away from the patch, in percent. SCATTER uses it too. It is not stored.`;
const offset = (i, key, label, what) => [`01 30 00 ${(2 + 2 * i).toString(16).padStart(2, '0')}`, 2, key, label, 'Offsets', 100, 0, OFFSET(what), { ...KNOB, min: -100, bias: 100, format: plus }];
const LAST = VALUES.concat(WORDS), like = (key) => { const [, , label, , what, def, help, more = {}] = LAST.find((x) => x[1] === key); return [label, what, def, help, more]; };
const same = (address, key, group, more) => { const [label, what, def, help, had] = like(key); return [address, 1, key, label, group, what, def, help, { ...had, ...more }]; };
export const PANEL = [
  ['01 00 00 01', 1, 'model', 'MODEL', 'Patch', names('SYSTEM-1', 'PLUG-OUT'), 0, 'PLUG-OUT works only with a PLUG-OUT in the unit.', { select: true }],
  ['01 00 00 02', 1, 'bank', 'BANK', 'Patch', { options: upTo(8).map((v) => [v, String(v + 1)]) }, 0, 'The bank of the MEMORY buttons.', { select: true }],
  ['01 00 00 00', 1, 'memory', 'MEMORY', 'Patch', names('MANUAL', ...upTo(8).map((v) => String(v + 1))), 0, 'As the buttons of the unit. MANUAL: the sound of the knobs and sliders as they stand.', { select: true }],
  ['01 10 00 02', 3, 'tempo', 'TEMPO', 'Tempo', 3000, 1200, 'The tempo of the arpeggio, and of LFO and delay with TEMPO SYNC on.', { ...KNOB, min: 400, format: (v) => (v / 10).toFixed(1), twin: '02 00 00 03' }],
  same('01 20 00 00', 'arp', G.arp), same('01 20 00 01', 'arpType', G.arp), same('01 20 00 02', 'arpStep', G.arp),
  same('01 30 00 00', 'scatter', G.scatter), same('01 30 00 01', 'scatterDepth', G.scatter, { bias: 7 }),
  same('01 10 00 00', 'octave', G.keys, { bias: 3 }), same('01 10 00 01', 'hold', G.keys),
  ['02 00 00 02', 1, 'keyTranspose', 'KEY TRANSPOSE', G.keys, 11, 0, 'Moves the notes up by semitones. On the unit: hold both OCTAVE buttons and turn the SCATTER [TYPE] dial. It is not kept with a patch.', { ...KNOB, format: plus }],
  ['02 00 00 00', 2, 'volume', 'MASTER VOLUME', 'Volume', 255, 0, 'As the VOLUME knob, until you turn that knob.', KNOB],
  offset(0, 'offCutoff', 'LPF CUTOFF', 'the low-pass filter'), offset(1, 'offHpf', 'HPF CUTOFF', 'the high-pass filter'), offset(2, 'offReso', 'RESO', 'the resonance'), offset(3, 'offColor', 'COLOR', 'COLOR of the two oscillators'),
  offset(4, 'offPorta', 'PORTAMENTO', 'the glide'), offset(5, 'offCrusher', 'CRUSHER', 'the crusher'), offset(6, 'offXmod', 'CROSS MOD', 'cross modulation'),
];
export const PANEL_LAYOUT = [rows('Patch', ['model', 'bank', 'memory']), rows('Volume', ['volume']), rows('Tempo', ['tempo']), rows(G.arp, ['arp', 'arpType', 'arpStep']), rows(G.scatter, ['scatter', 'scatterDepth']), rows(G.keys, ['octave', 'keyTranspose', 'hold']), rows('Offsets', ['offCutoff', 'offHpf', 'offReso', 'offColor'], ['offPorta', 'offCrusher', 'offXmod'])];
const D = 'DELAY', R = 'REVERB';
export const SYSTEM = [
  ['00 00 00 01', 1, 'tune', 'MASTER TUNE', 'System', 20, 10, 'The pitch of the note A4.', { ...KNOB, format: (v) => `${430 + v} Hz` }],
  ['00 00 00 00', 1, 'local', 'LOCAL', 'System', names('OFF', 'ON', 'SURFACE'), 1, 'OFF: the keyboard and the knobs only send MIDI. SURFACE: MIDI controller mode, the unit makes no sound of its own.', { keyboard: true }],
  ['00 30 00 00', 1, 'delayType', 'TYPE', D, names('SINGLE', 'PAN', 'STEREO'), 0, 'SINGLE: one line. PAN: left and right by turns. STEREO: both sides.'], ['00 30 00 01', 1, 'delayTap', 'TAP TIME', D, 100, 50, 'Where between two repeats the second side sounds, in percent.', { ...KNOB, format: (v) => `${v} %` }],
  ['00 30 00 02', 1, 'delayFeedback', 'FEEDBACK', D, 100, 60, 'How often the delay repeats.', KNOB], ['00 30 00 03', 1, 'delayLpf', 'LPF', D, 14, 7, 'Takes highs away from the repeats. Lower values take away more.', KNOB],
  ['00 30 01 00', 1, 'reverbType', 'TYPE', R, names('Ambience', 'Room', 'Hall1', 'Hall2', 'Plate'), 4, 'The room of the reverb.'], ['00 30 01 01', 1, 'reverbTime', 'TIME', R, 99, 30, 'How long the reverb lasts.', { ...KNOB, format: (v) => `${((v + 1) / 10).toFixed(1)} s` }],
  ['00 30 01 02', 1, 'reverbDelay', 'PRE DELAY', R, 100, 20, 'Time before the reverb starts.', { ...KNOB, format: (v) => `${v} ms` }], ['00 30 01 03', 1, 'reverbHpf', 'HPF', R, 17, 3, 'Takes lows away from the reverb: Flat at 0, 800 Hz at the end.', { ...KNOB, format: hz('Flat', '800 Hz', 17) }],
  ['00 30 01 04', 1, 'reverbLpf', 'LPF', R, 14, 13, 'Takes highs away from the reverb: 700 Hz at 0, Flat at the end.', { ...KNOB, format: hz('700 Hz', 'Flat', 14) }], ['00 30 01 05', 1, 'reverbDensity', 'DENSITY', R, 10, 10, 'How close together the echoes are.', KNOB],
  ['00 30 02 00', 1, 'crusherType', 'CRUSHER TYPE', 'CRUSHER', 127, 1, 'How CRUSHER changes the sound. 3 and all higher numbers sound the same.', KNOB],
];
export const SYSTEM_LAYOUT = [rows('System', ['tune', 'local']), rows(D, ['delayType'], ['delayTap', 'delayFeedback', 'delayLpf']), rows(R, ['reverbType'], ['reverbTime', 'reverbDelay', 'reverbDensity'], ['reverbHpf', 'reverbLpf']), rows('CRUSHER', ['crusherType'])];
