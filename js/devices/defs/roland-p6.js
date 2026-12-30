// Roland P-6 (AIRA Compact): the granular sampler, delay and reverb as controllers, the sample pads and the choice of patterns.
// Nothing of it can be read from the unit. docs/devices/roland-p6.md.
import { soundPage, patternPage, def08, SWITCH, MIDDLE } from './roland-air-08.js';
import { table, list, limit, upTo, wholeTranslator } from './roland-air-control.js';
import { patternText, compactSetup } from './roland-s1.js';
import { readParam } from '../../core/model/memmap.js';
import { filePages, files, _test as FILES } from './roland-p6-files.js';

const UNIT = 'P-6', G = { sample: 'Sample', pitch: 'Pitch', grain: 'Grains', filter: 'FILTER', env: 'T.Env', mix: 'MIXER', lofi: 'Lo-Fi', fx: 'DELAY / REVERB' };
export const PADS = [...'ABCDEFGH'].flatMap((b) => upTo(6).map((i) => `${b}-${i + 1}`));
/** The 48 samples over a controller, as the list of the MIDI guide has them: three or two numbers each, the last one more. */
const first = upTo(49).map((n) => Math.ceil(n * 128 / 49));
const SAMPLE = { to: (v) => first[v], from: (c) => limit(first.findLastIndex((x) => x <= c), 0, 47) };
const HALF = '0 to 255 on the unit.', HUNDRED = '0 to 100 on the unit.';
const value = (key, label, group, cc, start, help, more) => [key, label, group, 127, start, help, { cc, ...more }], fader = (...a) => value(...a, { control: 'fader' });
const ROWS = [
  ['sample', 'Sample', G.sample, list(...PADS), 0, 'The sample of the pad the grains come from. Of a stereo sample, only the left side.', { cc: 88, way: SAMPLE, control: 'list' }], ['start', 'Start Mode', G.sample, list('Cold', 'Hot'), 0, 'Cold: the grains start one after the other. Hot: all at once.', { cc: 79 }],
  fader('head', 'Head Position', G.sample, 19, 0, 'Where in the sample the grains start. On the unit, in seconds.'), value('speed', 'Head Speed', G.sample, 20, MIDDLE, 'How fast the place moves on. -4 to 4 on the unit. 64 is the middle here.'),
  value('coarse', 'Coarse Tune', G.pitch, 76, MIDDLE, 'In semitones. -24 to 24 on the unit. 64 is the middle here.'), value('fine', 'Fine Tune', G.pitch, 18, MIDDLE, 'In cents. -100 to 100 on the unit. 64 is the middle here.'), value('detune', 'Detune', G.pitch, 13, 0, `Another pitch for each grain. ${HUNDRED}`),
  fader('grains', 'Grains', G.grain, 21, 64, 'How many grains sound at a time. 0.5 to 8 on the unit.'), fader('size', 'Grain Size', G.grain, 23, 64, 'How long a grain is. On the unit, in seconds.'), fader('shape', 'Grain Shape', G.grain, 15, 64, 'Below the middle the grains fade out, above it they fade in. At 0 they do neither.'), fader('spread2', 'Spread', G.grain, 25, 0, `Takes the grains from places further away. ${HUNDRED}`),
  value('reverse', 'Reverse Probability', G.grain, 3, 0, `How many grains play backwards. ${HUNDRED}`), value('jitter', 'Timing Jitter', G.grain, 68, 0, `Grains at uneven times. ${HUNDRED}`), value('timeKey', 'Time Key Follow', G.grain, 16, 0, `At 0, grains have the same time on every key. ${HALF}`),
  ['filterType', 'Filter Type', G.filter, list('OFF', 'LPF', 'BPF', 'HPF', 'PKG'), 0, 'The kind of filter. PKG: raises the range around the cutoff.', { cc: 12 }], fader('cutoff', 'Cutoff', G.filter, 74, 127, `The frequency of the filter. ${HALF}`), fader('reso', 'RESO', G.filter, 71, 0, `The peak at the cutoff. ${HALF}`),
  fader('filterEnv', 'Env Depth', G.filter, 24, 0, `How far the envelope moves the cutoff. ${HALF}`), fader('filterKey', 'Key Follow', G.filter, 26, 0, `How far the cutoff follows the keys. ${HALF}`), fader('filterVel', 'Vel Sens', G.filter, 78, 0, `How far the velocity moves the cutoff. ${HALF}`),
  ['amp', 'Amp Switch', G.env, SWITCH, 0, 'ON: the envelope also controls the volume.', { cc: 28 }], ['envMode', 'T.Env Mode', G.env, list('ADSR', 'ADR', 'Cyclic'), 0, 'ADR: goes on without waiting for the end of the key. Cyclic: repeats while you hold the key.', { cc: 29 }],
  ...[['attack', 'Attack', 73, 0, 'The time to the full level. 0 to 10 seconds on the unit.'], ['decay', 'Decay', 75, 64, 'The time from there to the sustain level. 0 to 10 seconds on the unit.'], ['sustain', 'Sustain', 30, 127, 'The level while you hold the key.'], ['release', 'Release', 72, 20, 'The time to silence after you let go. 0 to 10 seconds on the unit.']].map(([k, l, cc, v, h]) => fader(k, l, G.env, cc, v, h)),
  value('envKey', 'Time Key Follow', G.env, 77, 0, `Higher keys have shorter times. ${HALF}`),
  ['bus', 'Output Bus', G.mix, list('BUS A', 'BUS B', 'BUS EFFECT'), 0, 'Where the sound goes.', { cc: 84 }], ['autoPan', 'Auto Pan', G.mix, list('OFF', 'Alternate', 'Swing', 'Random'), 0, 'Another place between left and right for each grain.', { cc: 9 }],
  fader('level', 'Level', G.mix, 7, 100, '100 is 0 dB, 127 is +12 dB.'), fader('sendDelay', 'Send Delay', G.mix, 85, 0, HALF), fader('sendReverb', 'Send Reverb', G.mix, 86, 0, HALF), value('pan', 'Pan', G.mix, 10, MIDDLE, '64 is the middle. It works with Auto Pan off.'), value('levelJitter', 'Level Jitter', G.mix, 14, 0, `Another volume for each grain. ${HUNDRED}`),
  ['lofi', 'Lo-Fi', G.lofi, SWITCH, 0, 'A lower quality of the sample.', { cc: 87 }], value('lofiDepth', 'Intensity', G.lofi, 17, 64, 'How much the quality falls.'),
  fader('delay', 'Delay Level', G.fx, 92, 64, HALF), fader('delayTime', 'Delay Time', G.fx, 90, 64, '1 to 740 ms on the unit. With Delay Sync, a note value.'), fader('reverb', 'Reverb Level', G.fx, 91, 64, HALF), fader('reverbTime', 'Reverb Time', G.fx, 89, 64, HALF),
];
const rows = (group, ...keys) => ({ group, rows: keys.map((k) => ({ label: '', keys: k })) }), CARDS = Object.values(G);
const granular = soundPage(UNIT, ROWS, {
  key: 'granular', page: 'Granular', icon: '◆', label: 'Granular sound', lists: 'known',
  layout: [
    rows(G.sample, ['sample', 'start'], ['head', 'speed']), rows(G.pitch, ['coarse', 'fine', 'detune']), rows(G.grain, ['grains', 'size', 'shape', 'spread2'], ['reverse', 'jitter', 'timeKey']), rows(G.filter, ['filterType'], ['cutoff', 'reso', 'filterEnv'], ['filterKey', 'filterVel']),
    rows(G.env, ['envMode', 'amp'], ['attack', 'decay', 'sustain', 'release'], ['envKey']), rows(G.mix, ['bus', 'autoPan'], ['level', 'sendDelay', 'sendReverb'], ['pan', 'levelJitter']), rows(G.lofi, ['lofi', 'lofiDepth']), rows(G.fx, ['delay', 'delayTime', 'reverb', 'reverbTime']),
  ],
  groupInfo: { [G.env]: { envelope: { keys: { attack: 'attack', decay: 'decay', sustain: 'sustain', release: 'release' } } }, [G.fx]: { note: 'For the whole unit, not for the grains alone.' } },
  generator: { exclude: [G.fx], parts: CARDS.filter((g) => g !== G.fx).map((g) => ({ key: g, label: g, groups: [g] })) },
  note: `The ${UNIT} moves this page too, but it cannot send a stored sound. Values are those of the controllers, 0 to 127. The settings are part of a pattern: save them there on the unit.`,
});
Object.assign(granular.page, wholeTranslator('roland-p6-granular', 'patch', () => granular.init(), 'P-6 granular sound'));

// ------------------------------------------------------------------ the pads
const PAD_KEY = 48, P = table([
  ['channel', 'Sampler channel', 'Pads', { options: upTo(16).map((i) => [i, String(i + 1)]) }, 10, `The channel "S.CH" in the settings of the ${UNIT}. It must not be the one of the granular sound.`, { control: 'list' }],
  ['pad', 'Pad', 'Pads', list(...PADS), 0, 'The pad for the Play pad button. A pad you play on the unit shows here.', { control: 'list' }], ['velocity', 'Velocity', 'Pads', 127, 100, 'How hard the button plays.', { min: 1 }],
]);
const at = (d, k) => readParam(d, P.by.get(k));
const pads = {
  key: 'pads', page: 'Pads', icon: '▤', label: 'Pads', cols: 2, size: P.size, params: P.params, init: () => P.init(), name: () => '', layout: [{ group: 'Pads' }], generator: false, mainlib: false, sendParam: () => [],
  actions: [{ label: 'Play pad', title: 'Plays the sample of the pad', sends: true, run: async (api) => { const ch = at(api.data, 'channel'), key = PAD_KEY + at(api.data, 'pad'); await api.send([0x90 | ch, key, at(api.data, 'velocity')]); await api.send([0x80 | ch, key, 64]); return true; } }],
  receive(raw, d) { if (raw[0] !== (0x90 | at(d, 'channel')) || !raw[2]) return null; const pad = raw[1] - PAD_KEY; if (pad < 0 || pad > 47 || pad === at(d, 'pad')) return null; const out = Uint8Array.from(d); out[P.by.get('pad').offset] = pad; return out; },
  note: `The 48 pads, notes 48 to 95. Their settings have no controller. Samples travel as WAV files on the USB drive of the ${UNIT}, not over MIDI.`,
};

const MENU = 'hold SHIFT, press OCT+ (MENU)';
export default def08({
  unit: UNIT, port: /(^|[^A-Z0-9])P-6(?![0-9])/i, defaultChannel: 3, pages: [granular.page, pads, patternPage(UNIT, { count: 64, label: patternText, channel: ['Program channel', '"Pc.Ch"'] }), ...filePages], files,
  credits: { text: 'The controllers were compared with the list of the midi.guide project. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' },
  coverage: 'Plays every controller: the granular sound, delay and reverb. Plays the sample pads and selects patterns. Keeps granular sounds in this app. Opens and saves the pad and pattern files of its backup. Built from the manual, the MIDI chart and files of the unit, not checked on hardware. The unit has no message for samples or stored sounds.',
  unitSetup: [
    { name: 'G.CH', value: 'the channel chosen here', where: `${MENU}, "G.CH"`, need: 'the Granular page.', required: true, more: 'The unit starts with channel 4. OS 1.01 takes controllers only on "A.CH", which starts with 15.' },
    { name: 'S.CH', value: 'the channel of the Pads page', where: `${MENU}, "S.CH"`, need: 'playing the pads from here.', more: 'The unit starts with channel 11.' }, ...compactSetup(MENU),
  ],
  midiNotes: [
    'Program change 0-63 selects a pattern, 1-01 to 4-16, on its own channel.', 'Notes on the granular channel play the granular sound in pitch. Notes 48-95 on the sampler channel play the pads A-1 to H-6.',
    'Pad settings, effects, delay and reverb details and Chop have no controller. Set them on the unit, or in its backup files (pages Pad file and Pattern file).',
  ],
  sds: false, _test: { granular, SAMPLE, PADS, FILES },
});
