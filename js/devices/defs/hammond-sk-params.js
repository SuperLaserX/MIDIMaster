// Hammond SK1 / SK2 and SKX: where each value of their memory lies, its live messages, and what these organs have (OS 1.625
// and 1.037, docs/devices/hammond-sk.md). The numbers of the values are those of the shared table (hammond-organ-params.js).
import { organParams, range, names, SW } from './hammond-organ-params.js';
import * as MEM from './hammond-sk-memory.js';

const of = (g, ...n) => n.flat().map((i) => `${g}.${i}`), skip = (k) => Array.from({ length: k }, () => null);
/** Values in the order of the memory, one byte each ("12.0", "10.12": two) -> places. */
const placesOf = (lists) => { const map = new Map(); for (const [start, ids] of lists) { let at = start; for (const id of ids) { if (id) map.set(id, at); at += id === '12.0' || id === '10.12' ? 2 : 1; } } return map; };
const EQ = [14, 15, 16, 17, 18, 19];
const ORGAN = of('00', range(0, 20)), VIB = of('08', 0, 2, 1, range(3, 17)), ZONES = ['04', '05', '06'].flatMap((g) => of(g, range(0, 15)));
const EFFECTS = [...of('09', range(0, 3)), ...of('19', range(0, 3)), ...of('09', range(4, 13)), ...of('19', range(4, 13)), ...of('09', EQ), '09.20', ...of('19', EQ)];
const SYSTEM = [...of('1F', range(0, 5))], MIDI = [...of('20', range(0, 9)), ...of('21', range(0, 7))];

/**
 * The NRPN of each value: [group, index, form]; form 1: the value; 0: value + 40h. The OS puts its data set messages (op 13) on
 * another table: directOf. Both proven message by message in the emulator; the manuals print one list for both.
 */
function nrpnOf(two) {
  const map = new Map(), live = (group, ids, index = range(0, ids.length - 1), signed = []) => ids.forEach((id, i) => map.set(id, [group, index[i], signed.includes(id) ? 0 : 1]));
  live(0x20, [...of('00', range(3, 11)), '00.0', '00.1', '00.2', '01.0', '01.1', '01.2', ...(two ? ['00.23', '01.12'] : []), '00.22'], undefined, ['00.0', '01.0']);
  live(0x22, [...of('02', range(3, 9)), '02.0', '02.1', '02.2'], [0, 1, 3, 4, 5, 6, 7, 8, 9, 10], ['02.0']);
  live(8, of('03', range(0, 12))); live(9, of('08', range(0, 17)), [0, 1, 7, 8, 2, 3, 4, 5, ...range(13, 22)]);
  live(0x50, of('EV', ...(two ? [0, 1, range(3, 10)] : [range(0, 10)])), two ? [0, 1, ...range(3, 10)] : undefined, ['EV.3']);
  if (two) live(0x51, of('X2', 0, 1, range(3, 9)), [0, 1, ...range(3, 9)], ['X2.3']);
  ['04', '05', '06'].forEach((g, k) => live(0x40 + k, of(g, range(0, 15)), undefined, [`${g}.8`]));
  live(7, two ? [...of('07', range(0, 10)), '07.14', '07.11', '07.15', '07.16', '07.17', '07.12', '07.13'] : of('07', range(0, 13)), undefined, of('07', 7, 8, 9, 12, 13));
  for (const [g, group] of [['09', 0x30], ['19', 0x31]]) live(group, [...of(g, range(0, 13)), ...of(g, 14, 17, 15, 18, 16, 19), ...(g === '09' ? ['09.20'] : []), ...(two ? [`${g}.21`] : [])], [...range(0, 19), ...(g === '09' ? [20] : []), ...(two ? [21] : [])]);
  live(10, of('0A', range(0, 5))); live(6, of('1E', range(0, 16)));
  live(0x60, of('0E', range(0, two ? 10 : 9))); live(2, of('0F', range(0, 3)), [0, 8, 9, 10]); live(4, ['0C.2']);
  live(3, [...of('10', range(0, 5)), 'DV.0', ...of('OB', 0, 1, 2), ...(two ? [...of('ME', range(0, 5)), 'DV.1'] : [])]);
  if (!two) live(2, ['ME.3', 'ME.5'], [15, 16]);
  return map;
}
/** The data set message of each value: [group, index, form, first address byte or 0]. What is missing here goes by NRPN only. */
function directOf(two) {
  const map = new Map([...nrpnOf(two)].filter(([id]) => !id.startsWith('1E') && !(two ? ['0E.2'] : ['00.22', '08.17', '0E.9']).includes(id)).map(([id, [group, index, form]]) => {
    const [g, i] = id.split('.').map((x, k) => (k ? Number(x) : x));
    if ((g === '09' || g === '19') && i >= 14 && i <= 19) return [id, [group, i, form]];
    return [id, [group, two && g === '0E' && i > 2 ? i - 1 : index, form]];
  }));
  [...range(12, 20).map((i) => [`00.${i}`, 1, i - 12]), ...range(3, 11).map((i) => [`01.${i}`, 2, i - 3]), ['02.10', 3, 0], ['02.11', 3, 1]].forEach(([id, group, i]) => map.set(id, [group, i, 1, 1]));
  return map;
}
const VXJ = ['Bright', 'Brass', 'Mellow', 'Flute'], CLAV = ['AC', 'AD', 'BC', 'BD'], RD = (n) => [`E. Piano Rd${n}`, ...['Pan', 'Phase', 'OD'].map((t) => `EP Rd${n} ${t}`)];
const KEYBOARD = ["Harpsi 8'", "Harpsi 8' 4'", "Harpsi 8' Lute", ...CLAV.map((t) => `Clav. ${t}`), ...CLAV.map((t) => `Clav. ${t} Wah`), ...CLAV.map((t) => `Clav. ${t} Cry`), 'Clavition', 'Lucy', 'Lucy Tremolo', 'Clavn.', "Don't Run", 'Telstar', 'Blue Star',
  ...['1/0/0', '1/1/0', '1/0/1', '1/1/1', '1/2/0', '1/2/1', '0/1/0', '0/2/0', '0/1/1', '0/2/1', '0/0/1', 'OD'].map((t) => `Accordion A120 ${t}`), ...['Mellow', 'Bright'].flatMap((t) => ['0/1/0', '0/2/0', 'MMM'].map((x) => `Acdn ${t} ${x}`)), 'Doob Real Love'];
const WIND = ['Trumpet Straight', 'Trumpet Vibrato', 'Trumpet Muted', 'Trombone Straight', 'Trombone Muted', 'Flute Vibrato', 'Al. Sax Straight', 'Al. Sax Vibrato', 'Tn. Sax Straight', 'Tn. Sax Vibrato', 'Ba. Sax Straight', 'Tp + Tb Straight', 'Tp + Tb Vibrato', 'Tp + Tb Muted', 'Flute Pcd', 'BigBand Sax Pcd', 'BigBand Pcd', 'BigBand FD Pcd', 'Quartet 1 Pcd', 'Quartet 2 Pcd', 'Jazz Brass Pcd', 'Jazz Brass FD Pcd', 'Mute Combo 1 Pcd', 'Mute Combo 2 Pcd', 'BigBand Gliss Up Pcd', 'Two Trumpets', 'Unison Brass', 'Synth Brass Afri', 'Synth Brass Rosa'];
const OTHER = (two) => ['Glockenspiel', 'Vibraphone', 'Solly Strings', 'Solly Strings o', 'Solly Strings Long', 'Solly Strings o Long', 'Syn. Strings 1', 'Syn. Strings 1 o', 'Syn. Strings 2', 'Syn. Strings 2 o', 'Syn. Strings 3', 'Sweep Pad', 'Slice Pad', 'H. Bell Pad', 'Glock. Pad', 'Square Lead', 'Square Mellow', 'Saw Lead', 'Saw Duo Pcd', ...(two ? ['Saw Block Pcd'] : []), 'P. O. Love', 'Funny Lead', 'Funny Duo Pcd', 'Syn. Harp', 'Noise Zap', ...(two ? ['Finger Bs Jz', 'Pick Bs Jz', 'Pick Lng Bs Jz', 'Slap Bs Jz'] : ['Jet'])];
const LIBRARY = ['Library 1: Tr. Organ VxJ', ['VxJ', 'VxJV', 'VxJS'].flatMap((t) => VXJ.map((x) => `${t} ${x}`))];
const GRANDS = ['Stereo Grand Pf.', 'Bright Stereo Grand Pf.', 'Mono Grand Pf.', 'Bright Mono Grand Pf.', 'Electric Grand Pf.', 'Electric Grand Pf. EQ'];
/** The sounds a unit comes with, as its manual lists them. */
const INSTRUMENTS = [
  ['A. Piano', [...GRANDS, 'Stereo Grand Pf. Pad', 'Electric Grand Pf. Pad', '3rd Harmonic GP', 'Stereo GP Oldtime Pcd', 'Stereo GP Pad 2', 'Electric GP Pad 2', 'Stereo GP Pad 3']], ['A. Piano 2', ['Upright Pf.', 'Mono Upright Pf.', 'Honky Tonk Pf.', 'Mono Honky Tonk Pf.']],
  ['E. Piano', [...RD(1), ...RD(2), 'E. Piano FM', 'EP FM Chorus', 'E. Piano Wur', 'EP Wur OD', 'EPiano Bass', 'EPiano Wur Mellow', 'EP FM Belly']], ['Keyboard', KEYBOARD], ['Wind', WIND], ['Other', OTHER(false)], LIBRARY,
];
const INSTRUMENTS_X = [
  ['A. Piano', GRANDS], ['E. Piano', [...RD(1), ...RD(2), 'E. Piano FM', 'EP FM Chorus', 'E. Piano Wur', 'EP Wur Trem', 'EP Wur OD', 'EPiano Bass', 'EPiano Wur Mellow', 'EP FM Belly']],
  ['Backing Str.', ['Synth Str. Fast Mellow', 'Synth Str. Slow Mellow', 'Synth Str. Fast Bright', 'Synth Str. Slow Bright', 'Synth Str. Octave', 'Warm Pad', 'Sweep and S/H', 'Pluck and Sweep', 'Out Of The']], ['Keyboard', KEYBOARD], ['Wind', WIND], ['Other', OTHER(true)], LIBRARY,
];
const V = [0, 127], knob = { control: 'knob' }, SOURCES = ['Manual', 'Expression pedal', 'LFO', 'Note'];
const FAVORITE_MODES = ['Associate', 'Overwrite', 'Locked to 1-10', 'Direct'], OCTAVE_BUTTONS = ['Octave', 'Leslie stop', 'Leslie fast', 'Vibrato upper', 'Vibrato lower', 'Glide', 'Spring shock', 'Delay time'];
const VOLUME = { control: 'knob' };

function build(M, two) {
  const globals = two
    ? [['0C.0', '0C.1', '0C.4', '0C.2'], of('0D', range(0, 99)), of('0E', 0, 1, 2, 5, 6, 4, 7, 8, 3, 9, 10), [null], of('0F', range(0, 3)), of('10', range(0, 5)), ['DV.0'], of('OB', 0, 1, 2), of('ME', range(0, 5)), ['10.12', '10.13', 'DV.1'], skip(116), of('11', range(0, 3)), ['12.0']]
    : [of('0C', range(0, 3)), of('0D', range(0, 9)), of('0E', 0, 1, 4, 5, 3, 6, 7, 2, 8, 9), of('0F', range(0, 3)), of('10', range(0, 5)), ['DV.0'], of('OB', 0, 1, 2), ['ME.3', 'ME.5', '10.12', '10.13', '10.14'], skip(58), of('11', range(0, 3)), ['12.0']];
  const patch = [ORGAN, two ? ['00.23', '00.22', '00.24'] : ['00.22'], of('01', range(0, two ? 13 : 11)), of('02', range(0, 11)), of('03', range(0, 13)), of('EV', range(0, 11)), two ? of('X2', range(0, 11)) : [], ZONES,
    two ? of('07', range(0, 10), 14, 11, 15, 16, 17, 12, 13) : of('07', range(0, 13)), VIB, EFFECTS, two ? ['09.21', '19.21', '09.22'] : ['09.22'], of('0A', range(0, 5))];
  const list = globals.flat(), at = placesOf([[0, patch.flat()], [10, of('1E', range(0, 17))], [0, list], [M.GLOBAL, [...SYSTEM, ...(two ? of('1F', range(6, 9)) : []), ...MIDI]]]);
  const offsetOf = (id) => { if (!at.has(id)) throw new Error(`no value ${id}`); return at.get(id); };
  const pipesAt = offsetOf('12.0') + 2, own = (id) => offsetOf(id);
  return organParams({
    offsetOf, LIVE: directOf(two), NRPN: nrpnOf(two), splitKeys: !two, ...(two ? { pedalDecay: (sound) => (sound < 4 ? 5 : 4) } : {}), family: 'SK', full: false, nameLive: true, size: M.PATCH, keys: V, pedalKeys: V, zoneKeys: V, fast: 27,
    hidden: ['03.13', '09.22', 'EV.11', ...(two ? ['07.5', '07.6', '07.12', '00.24', '01.13', 'EV.2', 'X2.2', 'X2.10', 'X2.11'] : [])],
    level: [...(two ? [['00.23', 'Upper on', SW], ['01.12', 'Lower on', SW]] : []), ['00.22', 'Volume', V, 'The organ alone, without the extra voices', knob]], odLevel: two,
    pedalSounds: ['Normal', 'Muted', 'Synth1', 'Synth2', ...(two ? ['Finger', 'Pick', 'Slap'] : [])], pedalModes: ['Mono, lowest', 'Poly', 'Mono, last'],
    sources: [names(SOURCES.slice(0, 3)), names(SOURCES)], lfo: 2, glideBack: two, groups: two ? 57 : 99, instruments: two ? INSTRUMENTS_X : INSTRUMENTS,
    voices: two
      ? [['EV', 'Extra voice 1', [[0, 'Upper on'], [1, 'Lower on']], ['Volume, both voices', V, '', VOLUME]], ['X2', 'Extra voice 2', [[0, 'Upper on'], [1, 'Lower on']], ['Balance', range(0, 127).map((v) => [v, v === 64 ? 'Even' : v < 64 ? `64:${v}` : `${127 - v}:63`]), 'Voice 1 against voice 2', VOLUME]]]
      : [['EV', 'Extra voice', [[0, 'Upper on'], [1, 'Lower on'], [2, 'Solo', 'Only the extra voice plays']], ['Volume', V, '', VOLUME]]],
    favorites: 200, patchTag: M.patchTag,
    settings: {
      pipesAt, transpose: false, masterEq: two ? of('ME', range(0, 5)) : [null, null, null, 'ME.3', null, 'ME.5'], foot: [['Music start', 'Manual bass'], ['ProChord close', 'ProChord open']], ring: 38,
      dampers: two ? [['DV.0', 'Damper holds extra voice 1'], ['DV.1', 'Damper holds extra voice 2']] : [['DV.0', 'Damper holds extra voice']],
      octaveButtons: [...OCTAVE_BUTTONS, ...(two ? ['Upper drawbars first', 'Lower drawbars first'] : [])],
      keyboard: two ? [['1F.8', 'New octave, organ', names(['At once', 'Next note']), 'When a new octave or transposition is heard'], ['1F.9', 'New octave, extra voices', names(['At once', 'Next note'])]] : [],
      display: two ? [['11.3', 'ON buttons', names(['Add', 'Take turns']), 'Take turns: the button of one section switches the other off'], ['1F.7', 'Auto off', names(['Never', '30 minutes'])]] : [],
      loads: two
        ? ['Upper drawbars', 'Lower drawbars', 'Pedal drawbars', 'Organ type and percussion', 'Extra voices', 'Split, manual bass and octaves', 'External zones', 'Organ effects', 'Extra voice effects', 'Reverb', 'Vibrato and Leslie'].map((t, i) => [`0E.${i}`, t])
        : ['Upper drawbars', 'Lower and pedal drawbars', 'Organ type and percussion', 'Extra voice', 'Split, manual bass and octaves', 'External zones', 'Organ effects', 'Extra voice effects', 'Reverb', 'Vibrato and Leslie'].map((t, i) => [`0E.${i}`, t]),
      favorites: { label: 'Buttons 1-10', modes: two ? FAVORITE_MODES : FAVORITE_MODES, list: two ? range(0, 9).map((b) => [`Favorites, bank ${b + 1}`, range(0, 9).map((i) => `0D.${10 * b + i}`)]) : [['Favorites', of('0D', range(0, 9))]] },
      midiIn: two ? ['Lower', 'Pedal', 'Lower + pedal', 'Sequence', 'Upper', 'Upper + pedal'] : ['Lower', 'Pedal', 'Lower + pedal', 'Sequence', 'Extra voice', 'Upper', 'Upper + pedal'],
      hidden: [...(two ? ['0C.0', '0C.1', '0C.4', '10.13', '1F.3', '1F.6'] : ['0C.0', '0C.1', '0C.3', '10.13', '10.14', '11.3', '1F.3']).map(own), own('10.12'), own('10.12') + 1, own('20.0'), own('20.9'),
        ...(two ? [own('OB.0') - 7 - 4 - 1] : []), ...range(own('11.0') - (two ? 116 : 58), own('11.0') - 1), ...range(pipesAt + 120, M.GLOBAL - 1)],
    },
  });
}
export const SK = build(MEM.SK, false);
export const SKX = build(MEM.SKX, true);
