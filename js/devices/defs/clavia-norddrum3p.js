// The Nord Drum 3P (2016): 200 kits of six drum channels with a reverb and a delay, and what is played now. The bits of a kit come
// from the maker's factory banks (its converted Nord Drum 2 kits gave most of them their meaning), the messages from its
// bank manager, the names, ranges and controllers from the manual of OS 1.x; the OS itself is scrambled and was left alone.
// Evidence, assumptions and hand-over: docs/devices/clavia-norddrum3p.md.
import { drum, drumObject, drumDef, drumSimulator, range } from './clavia-norddrum-common.js';
import { named, lamp, around, PITCH, kinds, channelParams, SECTIONS } from './clavia-norddrum-params.js';
import { WAVES as WAVES2, waveText } from './clavia-norddrum2.js';
import { kitTranslator } from './clavia-norddrum-translate.js';

export const D = drum({
  // the common delay setting of the maker's kits stands where the delay's rate is kept
  format: 1, version: 5, banks: 4, places: 50, letters: true, pad: true, base: [[8, 0xc0], [9, 0x5f], [10, 0x40]], from: { rtype: 1 }, top: { fb: 20 },
  head: '-:83 fb:5,21,1,45 -:8 rtype:4,9,1,12 rcol:6,18,9,13 -:174',
  channel: `-:3 ftype:3,6,1,15 fres:5,20,0,17 ffreq:6,50,25,14 -:2 nenv:5,18,9,16 -:12 ndec:6,50,19,21 -:2 nmode:6,55,0,20 -:10
    wave:6,40,0 spec:7,99,50,30 freq:6,50,25,52 -:2 fdyn:4,9,0,53 -:6 pitch:8,255,120,31/63 -:1 bend:6,59,9,54 btime:6,50,25,55 dec:6,50,26,50 -:3 tmode:6,55,0,49
    click:6,50,0,56 cty:6,11,0,57 nlev:6,50,0,18 tlev:6,50,50,19 -:1 gain:5,18,9,26 eqf:6,50,25,25 level:6,50,50,7 -:1 pan:5,18,9,10
    dist:6,50,0,23 -:3 dty:2,2,0,24 delay:6,50,0,47 rev:6,50,0,48 mute:1,1,0,59 -:81`,
});
/** By number: 0 to 37 are the Nord Drum 2's waves, but the unit names them anew. */
const GONE = [5, 14, 19, 20, 31, 32];
const waveLabel = (v) => `${v} ${GONE.includes(v) ? '(not used by the maker)' : v < WAVES2.length ? waveText(WAVES2[v]).replace(/^\S+ /, '') : '(new on this unit)'}`;
const mode = (list, what) => ({ options: [...named(list), ...range(51).map((v) => [v + 5, `${v} for soft strikes`])], control: 'list', help: `${what}. A number: exponential, and the decay of the softest strikes` });
export const G = { rev: 'Reverb', del: 'Delay', noise: 'Noise', tone: 'Tone', pitch: 'Pitch', click: 'Click', mix: 'Mix', dist: 'Distortion and EQ', send: 'Effects', chan: 'Channel' };

const kit = [];
const k = (id, label, group, more) => kit.push({ key: id, id, label, group, section: 'kit', offset: D.FIELDS[id].at >> 3, ...(more.options ? {} : { min: 0, max: D.FIELDS[id].max }), get: (d) => D.read(d, id), set: (d, v) => D.write(d, id, v), ...more });
k('rtype', 'Reverb Type', G.rev, { options: ['ti Tiled Room', 'r1 Room 1', 'r2 Room 2', 'p1 Plate 1', 'p2 Plate 2', 'p3 Plate 3', 'p4 Plate 4', 'st Stage', 'ha Hall'].map((l, i) => [i + 1, l]) });
k('rcol', 'Reverb Color', G.rev, { ...around(9), help: 'Below 0 less treble, above 0 less bass in the reverb' });
k('fb', 'Delay Feedback', G.del, { max: 21, help: 'The unit\'s dial goes to 20' });
const params = [...kit, ...channelParams(D, (a, _c, get) => {
  const sineOnly = (more = {}) => ({ ...more, dynamic: (d) => (get(d, 'wave') === 0 ? { hidden: true } : {}) });
  a('ftype', 'Filt Type', G.noise, { options: named(['L1 low pass 12 dB', 'L2 low pass 24 dB', 'B1 band pass 6 dB', 'B2 band pass 12 dB', 'H1 high pass 12 dB', 'H2 high pass 24 dB', 'H3 high pass high cut']) });
  a('ffreq', 'Filt Freq', G.noise); a('fres', 'Resonance', G.noise); a('nenv', 'Noise Dyn Filter', G.noise, { ...around(9), help: 'How far velocity and envelope move the filter' });
  a('ndec', 'Noise Decay', G.noise); a('nmode', 'Noise Mode', G.noise, mode(['E', 'E2', 'E3', 'L', 'G'], 'E, E2, E3 exponential, L linear, G gate'));
  a('wave', 'Wave', G.tone, { options: range(41).map((v) => [v, waveLabel(v)]), control: 'list', relayout: true, help: 'By the number in the kit, with the kind of sound: the unit\'s display uses names of its own. Heard after Store' });
  a('spec', 'Spectra', G.tone, { help: 'Tunes the overtones, the second oscillator or the drum head' }); a('freq', 'Freq', G.tone, sineOnly({ help: 'How bright the tone is' })); a('fdyn', 'Dyn Filter', G.tone, sineOnly({ help: 'How far velocity and envelope open Freq' }));
  a('dec', 'Decay', G.tone); a('tmode', 'Mode', G.tone, mode(['E', 'E2', 'E3', 'L', 'P'], 'E, E2, E3 exponential, L linear, P punch'));
  a('pitch', 'Pitch', G.pitch, PITCH); a('bend', 'Bend', G.pitch, { ...around(9), help: 'Above 0 the pitch falls to the tone\'s pitch, below 0 it rises to it' }); a('btime', 'Bend Time', G.pitch);
  a('click', 'Click Level', G.click); a('cty', 'Click Type', G.click, { options: named(kinds(['n', 3], ['P', 3], ['H', 3], ['C', 3])), help: 'n: noise, P: pulse, H: high-passed pulse, C: chirp' });
  a('nlev', 'Noise Lvl', G.mix, { control: 'fader' }); a('tlev', 'Tone Lvl', G.mix, { control: 'fader' });
  a('dist', 'Dist', G.dist); a('dty', 'Dist Type', G.dist, { options: named(['dr overdrive', 'SA sample rate', 'rn ring mod']) }); a('eqf', 'EQ Freq', G.dist); a('gain', 'EQ Gain', G.dist, { ...around(9), help: '-9 to 9 is -24 to 24 dB' });
  a('rev', 'Rvb Amt', G.send, { help: '25: dry and wet are equal; 50: only the reverb' }); a('delay', 'Dly Amt', G.send);
  a('level', 'Ch Level', G.chan, { control: 'fader' }); a('pan', 'Pan', G.chan, { format: (v) => (v === 9 ? 'C' : `${v < 9 ? 'L' : 'R'}${Math.abs(v - 9)}`) });
  a('mute', 'Mono Group', G.chan, { ...lamp, help: 'A strike on a channel of the group silences the others in it' });
})];

const translate = kitTranslator('clavia-norddrum3p', D, {
  waves: [...WAVES2, 'N38', 'N39', 'N40'], wave: (w) => ({ A1: 'sine', A2: 'triangle', A3: 'saw', A4: 'square', A5: 'square' }[w] ?? `rom:Drum ${w}`),
  back: { sine: 'A1', triangle: 'A2', saw: 'A3', square: 'A4', supersaw: 'A3', feedback: 'F1' }, percussion: 'd1',
  noiseLevel: (g) => g('nlev') / 50, toneLevel: (g) => g('tlev') / 50, setMix: (w, tone, noise) => { w('tlev', tone * 50); w('nlev', noise * 50); },
  bend: { read: (g) => { const v = g('bend') - 9; return v / (v < 0 ? 9 : 50); }, write: (w, v) => w('bend', 9 + v * (v < 0 ? 9 : 50)) },
});

/** Demo kits: plain variations of the neutral values, not the maker's sounds. */
function demo(n) {
  const d = D.init(), w = (id, c, v) => D.write(d, id + (c + 1), v), x = n % 7;
  D.write(d, 'rtype', 1 + (n % 9)); D.write(d, 'fb', 12);
  [['wave', 0, x % 3], ['pitch', 0, 66 + 2 * x], ['bend', 0, 30], ['btime', 0, 12], ['dec', 0, 26 + x], ['tmode', 0, 4]].forEach((a) => w(...a));
  [['wave', 1, 26 + (x % 5)], ['nlev', 1, 45], ['tlev', 1, 40], ['pitch', 1, 110], ['ffreq', 1, 34], ['ndec', 1, 20], ['dec', 1, 18], ['rev', 1, 12]].forEach((a) => w(...a));
  [['nlev', 2, 50], ['tlev', 2, 0], ['ftype', 2, 5], ['ffreq', 2, 40], ['ndec', 2, 8 + x], ['mute', 2, 1]].forEach((a) => w(...a));
  [['nlev', 3, 50], ['tlev', 3, 0], ['ftype', 3, 5], ['ffreq', 3, 40], ['ndec', 3, 30], ['mute', 3, 1]].forEach((a) => w(...a));
  [['wave', 4, 22 + (x % 4)], ['pitch', 4, 130 + x], ['dec', 4, 30], ['pan', 4, 6], ['delay', 4, 20]].forEach((a) => w(...a));
  [['wave', 5, 35 + (x % 3)], ['nlev', 5, 20], ['dec', 5, 36], ['pan', 5, 12], ['level', 5, 42]].forEach((a) => w(...a));
  return d;
}

const texts = {
  model: 'Nord Drum 3P', word: 'Kit', bank: (b) => `Bank ${'ABCD'[b]}`, params, sections: [SECTIONS[0], { key: 'kit', label: 'Kit' }, ...SECTIONS.slice(1)], layout: Object.values(G).map((group) => ({ group })),
  groupInfo: { [G.del]: { note: 'Set the delay\'s rate on the unit: where a kit keeps it is not known.' } }, notLive: 'Wave',
  columns: [{ label: 'Ch Level', params: ['Ch Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Tone Lvl', params: ['Tone Lvl'] }, { label: 'Noise Lvl', params: ['Noise Lvl'] }, { label: 'Wave', params: ['Wave'] }, { label: 'Pitch', params: ['Pitch'] }, { label: 'Rvb Amt', params: ['Rvb Amt'], role: 'send' }, { label: 'Mono Group', params: ['Mono Group'], role: 'mute' }],
  multiNote: 'From the factory the channels play on notes 60, 62, 64, 65, 67 and 69.', ...translate,
};
export const program = drumObject(D, texts);
export default {
  simulate: drumSimulator(D, demo),
  ...drumDef(D, program, texts),
  usage: 'Connect both MIDI sockets: MIDI Out carries the kits.',
  coverage: 'Reads and stores all 200 kits of the Nord Drum 3P and edits them live, for OS 1.x. Its OS is scrambled, so nothing could be checked against the unit\'s own code: the kit layout comes from the maker\'s factory banks and its bank manager, names and controllers from the manual. How the unit scales controller values is assumed. The delay\'s rate, the names of the waves, single drums and the system settings are missing. Not checked on hardware.',
};
