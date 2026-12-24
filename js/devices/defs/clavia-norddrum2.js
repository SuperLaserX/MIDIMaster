// The Nord Drum 2 (2012): 400 programs of six drum channels, and what is played now. The bits of a program come from the maker's
// factory banks, the messages from its bank manager, the names, ranges and controllers from the manual of OS 3.0x; the OS
// itself is scrambled and was left alone. Evidence, assumptions and hand-over: docs/devices/clavia-norddrum2.md.
import { drum, drumObject, drumDef, drumSimulator, range } from './clavia-norddrum-common.js';
import { named, lamp, around, PITCH, kinds, channelParams, SECTIONS } from './clavia-norddrum-params.js';
import { kitTranslator } from './clavia-norddrum-translate.js';

export const D = drum({
  format: 3, version: 3, banks: 8, places: 50, head: '-:40', from: { bpm: 30 },
  channel: `-:2 ftype:3,6,1,15 ffreq:6,50,25,14 fres:5,20,0,17 -:6 atk:6,50,0,18 -:2 mode:4,12,0,19 ndt:2,2,0,20 ndec:6,50,10,21 nlo:6,51,0,22
    dist:6,50,0,23 -:3 dty:2,2,0,24 gain:6,48,24,26 eqf:6,50,25,25 bpm:10,1000,90,29/61 fb:5,29,0,27 echo:5,20,0,28 level:6,50,50,7 -:5
    wave:6,37,0,46 spec:7,99,50,30 tenv:6,50,25,53 timb:6,50,25,52 tdec:6,50,25,47 -:3 punch:3,5,0,48 tdt:2,1,0,49 dec:6,50,17,50 lo:6,51,0,51
    pitch:8,255,120,31/63 bend:7,100,50,54 btime:6,50,25,55 click:6,50,0,56 cty:6,35,0,57 mix:6,40,40,58 mute:1,1,0,59 nenv:7,100,50,16 pan:6,40,20,10 -:18`,
});
export const WAVES = kinds(['A', 6], ['r', 2], ['t', 1], ['F', 6], ['H', 7], ['P', 4], ['d', 9], ['C', 3]);
const ABOUT = { A: ['sine', 'triangle', 'saw', 'square', 'highpass square', 'pulse'], r: 'ring mod', t: 'T-bridge', F: 'FM', H: 'harmonic', P: 'tuned percussion', d: 'drum head', C: 'cymbal' };
export const waveText = (w) => { const a = ABOUT[w[0]]; return `${w} ${Array.isArray(a) ? a[w[1] - 1] : a}`; };
const LOW = { options: [[0, 'Off'], ...range(51).map((v) => [v + 1, String(v)])], control: 'list' };
const pair = (v) => `${Math.min(20, v)}-${Math.min(20, 40 - v)}`;
export const G = { noise: 'Noise', tone: 'Tone', pitch: 'Pitch', click: 'Click', mix: 'Channel', dist: 'Distortion and EQ', echo: 'Echo' };

const params = channelParams(D, (a, _c, get) => {
  const sine = (d) => (get(d, 'wave') === 0 ? { hidden: true } : {}), sineOnly = (more = {}) => ({ ...more, dynamic: sine });
  a('ftype', 'Filt Type', G.noise, { options: named(['LP12', 'LP24', 'bP6', 'BP12', 'HP12', 'HP24', 'HPhc']), help: 'Low pass, band pass or high pass and its slope in dB per octave; HPhc also dampens the high end' });
  a('ffreq', 'Filt Freq', G.noise); a('fres', 'Filt Res', G.noise);
  a('nenv', 'Filt Env', G.noise, { ...around(50), help: 'How far the noise envelope moves the filter' });
  a('mode', 'Atk Mode', G.noise, { options: named(['Ad', ...kinds(['LFO', 3], ['CLP', 9])]), relayout: true, help: 'Ad: one attack and decay. LFO: repeats while it decays. CLP: a clap with a tail' });
  a('atk', 'Attack', G.noise, { dynamic: (d) => (get(d, 'mode') ? { label: 'Rate' } : {}) });
  a('ndec', 'Decay', G.noise); a('ndt', 'Decay Type', G.noise, { options: [[0, 'E exponential'], [1, 'L linear'], [2, 'G gate']] });
  a('nlo', 'Dec Lo', G.noise, { ...LOW, help: 'The decay of soft strikes; Off: the same as Decay' });
  a('wave', 'Wave', G.tone, { options: named(WAVES.map(waveText)), relayout: true });
  a('spec', 'Spectra', G.tone, sineOnly({ help: 'Tunes the overtones, the second oscillator or the drum head' }));
  a('timb', 'Timbre', G.tone, sineOnly({ help: 'How bright the tone is' }));
  a('tenv', 'Timb Env', G.tone, sineOnly({ help: 'How far velocity and envelope open the timbre' }));
  a('tdec', 'Timb Dec', G.tone, sineOnly());
  a('punch', 'Punch', G.tone, { options: named(['Off', 'L1', 'L2', 'L3', 'PUP', 'Pdn']), help: 'A short attack in three strengths, or a first cycle one octave up (PUP) or down (Pdn)' });
  a('dec', 'Decay', G.tone); a('tdt', 'Decay Type', G.tone, { options: named(['e exponential', 'L linear']) });
  a('lo', 'Dec Lo', G.tone, { ...LOW, help: 'The decay of soft strikes; Off: the same as Decay' });
  a('pitch', 'Pitch', G.pitch, { ...PITCH, relayout: false });
  a('bend', 'Bend', G.pitch, { ...around(50), help: 'Above 0 the pitch falls to the tone\'s pitch, below 0 it rises to it' }); a('btime', 'Bend Time', G.pitch);
  a('click', 'Click Level', G.click); a('cty', 'Click Type', G.click, { options: named(kinds(['n', 9], ['P', 9], ['PH', 9], ['C', 9])), help: 'n: noise, P: pulse, PH: high-passed pulse, C: chirp' });
  a('level', 'Level', G.mix, { control: 'fader' }); a('pan', 'Pan', G.mix, { format: (v) => (v === 20 ? 'C' : `${v < 20 ? 'L' : 'R'}${Math.abs(v - 20)}`) });
  a('mix', 'Mix', G.mix, { format: pair, help: 'Tone - noise: 20-20 is both in full' });
  a('mute', 'Mute Group', G.mix, { ...lamp, help: 'A strike on a channel of the group silences the others in it' });
  a('dist', 'Distort', G.dist); a('dty', 'Dist Type', G.dist, { options: named(['driv', 'Srr', 'rin']), help: 'Overdrive, sample rate reduction or ring modulation' });
  a('eqf', 'EQ Freq', G.dist, { help: '0 is 50 Hz, 50 is 12.0 kHz' }); a('gain', 'EQ Gain', G.dist, around(24, ' dB'));
  a('echo', 'Amount', G.echo); a('fb', 'Repeat', G.echo, { options: range(30).map((v) => [v, v < 21 ? String(v) : `rEP${v - 20}`]), control: 'list', help: '0 to 20: feedback; rEP: a fixed number of repeats' });
  a('bpm', 'Echo BPM', G.echo, { min: 30, max: 1000, control: 'number', input: 'number' });
});

const translate = kitTranslator('clavia-norddrum2', D, {
  waves: WAVES, wave: (w) => ({ A1: 'sine', A2: 'triangle', A3: 'saw', A4: 'square', A5: 'square', A6: 'square' }[w] ?? `rom:Drum ${w}`),
  back: { sine: 'A1', triangle: 'A2', saw: 'A3', square: 'A4', supersaw: 'A3', feedback: 'F1' }, percussion: 'd1',
  noiseLevel: (g) => Math.min(20, 40 - g('mix')) / 20, toneLevel: (g) => Math.min(20, g('mix')) / 20,
  setMix: (w, tone, noise) => w('mix', tone >= noise ? 40 - 20 * (tone ? noise / tone : 0) : 20 * (tone / noise)),
  tempo: true,
});

/** Demo programs: plain variations of the neutral values, not the maker's sounds. */
function demo(n) {
  const d = D.init(), w = (id, c, v) => D.write(d, id + (c + 1), v), k = n % 7;
  [['wave', 0, k % 3], ['pitch', 0, 66 + 2 * k], ['bend', 0, 70], ['btime', 0, 12], ['dec', 0, 18 + k], ['punch', 0, 4]].forEach((x) => w(...x));
  [['wave', 1, 26 + k], ['mix', 1, 22], ['pitch', 1, 110], ['ffreq', 1, 34], ['ndec', 1, 12], ['dec', 1, 8]].forEach((x) => w(...x));
  [['mix', 2, 0], ['ftype', 2, 5], ['ffreq', 2, 40], ['ndec', 2, 2 + (k % 4)], ['mute', 2, 1]].forEach((x) => w(...x));
  [['mix', 3, 0], ['ftype', 3, 5], ['ffreq', 3, 40], ['ndec', 3, 24], ['mute', 3, 1]].forEach((x) => w(...x));
  [['wave', 4, 22 + (k % 4)], ['pitch', 4, 130 + k], ['dec', 4, 22], ['pan', 4, 14], ['echo', 4, 10], ['fb', 4, 23]].forEach((x) => w(...x));
  [['wave', 5, 35 + (k % 3)], ['mix', 5, 30], ['dec', 5, 30], ['pan', 5, 26], ['level', 5, 42]].forEach((x) => w(...x));
  return d;
}

const texts = {
  model: 'Nord Drum 2', word: 'Program', bank: (b) => `P${b + 1}`, params, sections: SECTIONS, layout: Object.values(G).map((group) => ({ group })), groupInfo: {},
  columns: [{ label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Mix', params: ['Mix'] }, { label: 'Wave', params: ['Wave'] }, { label: 'Pitch', params: ['Pitch'] }, { label: 'Mute Group', params: ['Mute Group'], role: 'mute' }],
  multiNote: 'From the factory the channels play on notes 60, 62, 64, 65, 67 and 69.', ...translate,
};
export const program = drumObject(D, texts);
export default {
  simulate: drumSimulator(D, demo),
  ...drumDef(D, program, texts),
  usage: 'Connect both MIDI sockets: MIDI Out carries the programs.',
  coverage: 'Reads and stores all 400 programs of the Nord Drum 2 and edits the six channels live, for OS 3.0x. Its OS is scrambled, so nothing could be checked against the unit\'s own code: the program layout comes from the maker\'s factory banks and its bank manager, names and controllers from the manual. How the unit scales controller values is assumed. System settings and Edit Group are not reachable. Not checked on hardware.',
};
