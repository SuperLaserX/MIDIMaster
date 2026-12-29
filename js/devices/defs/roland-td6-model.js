// Roland TD-6 (2001): its addresses, settings and first values, from the MIDI implementation and parameter pages of its owner's manual.
// Messages: roland-td-early-model.js; docs/devices/roland-td-6.md. No DOM. The layout is a part of the TD-8's (roland-td8-model.js); what the manual calls dummy
// stays as the unit sent it.
//   00 00 pp xx  trigger input pp     00 06 07 09 0A  setup     01 kk pp xx  kit kk: 00 the kit, 01-0C the inputs (02 is unused)
import { INSTS, GROUPS } from './roland-td8-data.js';
import { SONGS } from './roland-td6-data.js';
import { tdModel, instruments, wideRuns, nameText, upTo, options, ONOFF, centre, from1, tenths, one, NOTES, CHANNELS, MASTER_TUNE, triggerRows, wide, putWide } from './roland-td-early-model.js';

export { SONGS, wide, putWide };
export const KITS = 99, OFF = 1023, NAME = 8, COMMON = 0x19, PAD = 0x2b, RIM = 0x13, TRIG = 0x11;
/** [name, number on the unit, its block in a kit, its block in the triggers, has a rim, notes from the factory: head, rim] */
const INPUTS = [['KICK', 1, 1, 0, 0, 36], ['SNARE', 2, 3, 2, 1, 38, 40], ['TOM 1', 4, 4, 3, 1, 48, 50], ['TOM 2', 5, 5, 4, 0, 45], ['TOM 3', 7, 6, 5, 0, 41], ['TOM 4', 8, 12, 11, 0, 31], ['HI-HAT', 3, 7, 6, 1, 46, 26], ['CRASH 1', 9, 8, 7, 1, 49, 55], ['CRASH 2', 10, 9, 8, 1, 57, 52], ['RIDE', 11, 10, 9, 1, 51, 53], ['AUX', 6, 11, 10, 0, 32]];
export const PADS = INPUTS.map(([t]) => t), hasRim = (p) => !!INPUTS[p][4], padAt = (p) => COMMON + p * PAD;
export const I = instruments(INSTS, GROUPS, OFF);

const LEVEL = { min: 0, max: 127 }, SW = { options: ONOFF }, GAIN = { ...centre(0, 24, 12), unit: 'dB' };
export const PAN = [...upTo(15).map((i) => `L${15 - i}`), 'CENTER', ...upTo(15).map((i) => `R${i + 1}`), 'RANDOM', 'ALTERNATE'].map((t, i) => [i, t]);
export const PATTERN_LIST = [[0, 'OFF'], ...upTo(250).map((i) => [i + 1, i < 150 ? `${i + 1} ${SONGS[i]}` : `${i + 1} User`])];
const k = (at, label, group, more = LEVEL) => one(`k${at}`, label, at, group, 'kit', more);
const SIDE = {
  4: ['Pitch', { nibbles: 4, ...centre(0, 960, 480), help: 'The tuning of the head on a V-DRUM instrument' }], 8: ['Decay', centre(0, 62, 31)],
  0x10: ['Level', LEVEL], 0x11: ['Ambience send', LEVEL], 0x0e: ['Note', { options: NOTES, help: 'The note it sends and is played by' }], 0x0d: ['Gate time', { ...tenths(1, 80, 's'), help: 'How long the note it sends lasts' }],
  9: ['Pad pattern', { nibbles: 4, control: 'list', options: PATTERN_LIST, help: 'A hit plays this song' }], 0x0f: ['Pattern velocity', { ...SW, help: 'ON: a harder hit plays the pad pattern louder' }], 0x12: ['Pitch control', { ...SW, help: 'ON: the hi-hat pedal bends the pitch, as far as the kit\'s Pedal pitch range' }],
};
export const sideGroup = (p, rim) => `${PADS[p]} ${rim ? 'rim' : hasRim(p) ? 'head' : 'sound'}`;
export const KIT_PARAMS = [
  k(0x15, 'Kit volume', 'Kit'), k(0x13, 'Pedal hi-hat volume', 'Kit', { min: 0, max: 15, help: 'The sound of the pedal alone' }), k(0x14, 'Pedal pitch range', 'Kit', { ...centre(0, 48, 24), help: 'How far the pedal bends the sounds that have Pitch control ON, in semitones' }),
  k(0x10, 'Ambience', 'Ambience', SW), k(0x08, 'Studio', 'Ambience', { options: options('LIVING|BATHROOM|STUDIO|GARAGE|LOCKER|THEATER|CAVE|GYM|STADIUM', 1) }), k(0x0b, 'Room size', 'Ambience', { options: options('SMALL|MEDIUM|LARGE', 1) }), k(0x0a, 'Wall type', 'Ambience', { options: options('WOOD|PLASTER|GLASS') }), k(0x09, 'Ambience level', 'Ambience'),
  k(0x11, 'Equalizer', 'Equalizer', SW), k(0x0d, 'Low gain', 'Equalizer', GAIN), k(0x0f, 'High gain', 'Equalizer', GAIN),
  ...PADS.flatMap((n, p) => [
    ...(hasRim(p) ? [0, 1] : [0]).flatMap((rim) => { const o = padAt(p) + (rim ? RIM : 0), key = `p${p}.${rim ? 'r' : 'h'}`, group = sideGroup(p, rim); return [...I.voice(key, o, group, `p${p}`), ...[4, 8, 0x10, 0x11, 0x0e, 0x0d, 9, 0x0f, 0x12].map((i) => one(`${key}.${i}`, SIDE[i][0], o + i, group, `p${p}`, SIDE[i][1]))]; }),
    one(`p${p}.38`, 'Pan', padAt(p) + 0x26, `${n} pad`, `p${p}`, { options: PAN, help: 'RANDOM: another place at each hit. ALTERNATE: left and right in turn' }),
  ]),
];
const KIT_KEYS = new Map(KIT_PARAMS.map((p) => [p.key, p]));
export const SOUNDS = PADS.flatMap((_, pad) => (hasRim(pad) ? [0, 1] : [0]).map((rim) => ({ pad, rim, at: padAt(pad) + (rim ? RIM : 0), label: `${PADS[pad]}${rim ? ' RIM' : ''}`, note: INPUTS[pad][5 + rim] })));
/** A setting of a sound by its byte ('group': its group); the pan, which both sides share, for the head. */
export const soundParam = (s, at) => { const x = SOUNDS[s]; return x ? KIT_KEYS.get(at === '38' ? (x.rim ? '' : `p${x.pad}.38`) : `p${x.pad}.${x.rim ? 'r' : 'h'}.${at}`) ?? null : null; };

// ---------------------------------------------------------------- triggers, setup
const ROWS = triggerRows('OFF|20|25|30|35|40|45|50|55|60|65|70|75|80');
export const TRIG_PARAMS = PADS.flatMap((name, p) => {
  const x = (i, label, more) => one(`t${p}.${i}`, label, p * TRIG + i, name, 't', more);
  return [x(0, 'Trigger type', { options: options('PD6|PD7/9|PD80/100|PD80R|PD120|KD7|KD Type|CY6|CY Type|Other 1|Other 2|AcDrTrig'), help: 'The pad connected here' }), ...ROWS.map(([label, more], i) => x(3 + i, label, more)), ...(name === 'SNARE' ? [x(1, 'Rim sensitivity', { options: options('OFF|1|2|3|4|5|6|7|8|9|10|11|12|13|14|15') })] : [])];
});
const SETUP = [[6, 16], [7, 0x71], [9, 12], [0x0a, 4]];
export const AT = Object.fromEntries(SETUP.map(([a], i) => [a, SETUP.slice(0, i).reduce((t, [, n]) => t + n, 0)]));
const s = (at, label, section, group, more) => one(`s${at}`, label, at, group, section, more), MIDI = AT[6], CTL = AT[9];
export const PARTS = ['Part 1', 'Part 2', 'Part 3', 'Part 4', 'Percussion', 'Drum kit'];
export const SETUP_PARAMS = [
  s(AT[0x0a], 'Master tune', 'play', 'Playing', MASTER_TUNE), s(CTL + 9, 'Percussion part level', 'play', 'Playing', LEVEL), s(CTL + 0x0a, 'Backing part level', 'play', 'Playing', LEVEL), s(CTL + 7, 'Preview velocity', 'play', 'Playing', { ...LEVEL, help: 'The force of the PREVIEW button' }),
  s(CTL + 0x0b, 'Part to mute', 'play', 'Playing', { options: options('Song drums|Song drums and percussion|User drum part|Part 1|Part 2|Part 3|Part 4|Part 1-4'), help: 'What the button PART MUTE silences' }),
  ...PARTS.map((t, i) => s(MIDI + i, `Channel ${t}`, 'midi', 'MIDI channels', { options: CHANNELS })),
  s(MIDI + 7, 'Local control', 'midi', 'MIDI', { ...SW, help: 'OFF: the pads only send MIDI' }), s(MIDI + 8, 'Soft thru', 'midi', 'MIDI', { ...SW, help: 'MIDI IN goes on to MIDI OUT' }), s(MIDI + 6, 'Note chase', 'midi', 'MIDI', { ...SW, help: 'The display follows the pad you hit' }),
  s(MIDI + 9, 'GM mode', 'midi', 'MIDI', { ...SW, help: 'Another device plays it as a General MIDI sound module' }), s(MIDI + 0x0a, 'Receive GM on', 'midi', 'MIDI', { ...SW, help: 'A GM System On message switches GM mode on' }), s(MIDI + 0x0b, 'Sync mode', 'midi', 'MIDI', { options: options('INT|EXT|REMOTE'), help: 'EXT: its sequencer follows MIDI clock' }),
  s(MIDI + 0x0c, 'Pedal data thin', 'midi', 'MIDI', { options: options('OFF|1|2'), help: 'Fewer messages from the hi-hat pedal' }), s(MIDI + 0x0f, 'CH10 priority', 'midi', 'MIDI', { options: options('KIT|PERC'), help: 'Which part plays a note both have, on one channel' }),
  s(AT[7], 'Receive program change', 'midi', 'Program change', SW), s(AT[7] + 1, 'Send program change', 'midi', 'Program change', SW),
];

// ---------------------------------------------------------------- objects
export const M = tdModel({
  name: 'TD-6', model: [0x00, 0x3f],
  bulk: (key, n) => ({ kit: [[0x41, n, 0, 0], [0, 0, 0, 0]], setupAll: [[0x40, 0, 0, 0], [0, 0, 0, 0]] })[key] ?? null,
  objects: {
    kit: { count: KITS, word: 'kit', runs: [[0, NAME], ...wideRuns(KIT_PARAMS)], blocks: (n) => [[[1, n, 0], COMMON], ...INPUTS.map(([, , b]) => [[1, n, b], PAD])] },
    trig: { count: 1, word: 'triggers', blocks: () => INPUTS.map(([, , , b]) => [[0, 0, b], TRIG]) },
    setup: { count: 1, word: 'setup', runs: wideRuns(SETUP_PARAMS), blocks: () => SETUP.map(([a, len]) => [[0, a, 0], len]) },
  },
});
export const name = nameText(0, NAME);

// ---------------------------------------------------------------- first values: our own, not the unit's
const FIRST = { KICK: ['V-KICK', 0], SNARE: ['V-SNARE', 0], 'TOM 1': ['V-TOM', 0], 'TOM 2': ['V-TOM', 1], 'TOM 3': ['V-TOM', 2], 'TOM 4': ['V-TOM', 3], 'HI-HAT': ['HI-HAT', 0], 'CRASH 1': ['CRASH', 0], 'CRASH 2': ['CRASH', 1], RIDE: ['RIDE', 0], AUX: ['PERC', 0] };
export function firstKit() {
  const d = name.put(new Uint8Array(M.objects.kit.size), 'New Kit');
  d.set([3, 60, 1, 2, 0, 12, 0, 12, 1, 0, 0, 8, 24, 110, 0, 0, 0], 8);
  PADS.forEach((_, p) => { for (const o of [padAt(p), padAt(p) + RIM]) { putWide(d, o, OFF); putWide(d, o + 4, 480); d[o + 8] = 31; d[o + 0x0d] = 1; } d[padAt(p) + 0x26] = 15; });
  for (const x of SOUNDS) { const [g, i] = FIRST[PADS[x.pad]]; putWide(d, x.at, I.first[g] + i); d[x.at + 0x0e] = x.note; d[x.at + 0x10] = 100; d[x.at + 0x11] = 40; }
  return d;
}
export function firstTrig() { const d = new Uint8Array(M.objects.trig.size); PADS.forEach((_, p) => d.set([p ? 1 : 5, 0, 0, 7, 3, 0, 10, 2, 2, 3], p * TRIG)); return d; }
export function firstSetup() {
  const d = new Uint8Array(M.objects.setup.size);
  d.set([0, 1, 2, 3, 9, 9, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0], MIDI); d.set([1, 1], AT[7]); d[CTL + 7] = 100; d[CTL + 9] = 110; d[CTL + 0x0a] = 110; putWide(d, AT[0x0a], 247);
  return d;
}
const GM = [[[35, 36], 'V-KICK'], [[37, 38, 39, 40], 'V-SNARE'], [[41, 43, 45, 47, 48, 50], 'V-TOM'], [[42, 44, 46], 'HI-HAT'], [[49, 52, 55, 57], 'CRASH'], [[51, 53, 59], 'RIDE']];
export const forNote = (note) => I.first[GM.find(([n]) => n.includes(note))?.[1] ?? 'PERC'];
