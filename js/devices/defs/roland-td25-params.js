// Roland TD-25: every value of a kit, a trigger bank and the setup, with the texts of the display (roland-td25-data.js, run from the unit's own program). The values of the
// TD-30 that this unit keeps without a page for them are named in notes, or stand in groups of their own.
import * as D from './roland-td25-data.js';
import * as F from './roland-td25-files.js';
import { tdParams, HIDDEN } from './roland-td3x-params.js';

const { upTo } = F, off = (key, label, help) => [key, label, HIDDEN, help], kitOff = (label, help) => [label, HIDDEN, 'kit', help], hihat = (label) => [label, HIDDEN];
const LINKED = 'Both sides of the pad change together, as on the unit';
/** The sound of a pad with its tuning and dampening, for the tab Pad and (the sound alone) for the table. */
function sound(s, prefix, section, group, table) {
  if (table && ![0, 2, 4, 6, 8, 12, 14, 16, 18, 22].includes(s())) return [];
  const names = (d) => F.listOf(F.padOf(s(d))).names, one = (d) => [...names(d).map((t, i) => [i, `${i + 1} ${t}`]), ...(F.soundOf(d, s(d)) < names(d).length ? [] : [[F.soundOf(d, s(d)), 'Not in the list']])], mine = { section, group: group('Sound'), offset: 0 };
  const list = { key: `${prefix}sound`, label: 'Sound', ...mine, options: F.listOf(11).names.map((t, i) => [i, `${i + 1} ${t}`]), control: 'list', relayout: true, help: `The sound of the page INSTRUMENT. ${LINKED}, with volume limits, compressor, equalizer and V-Edit`, get: (d) => F.soundOf(d, s(d)), set: (d, v) => { if (v !== F.soundOf(d, s(d)) && v < names(d).length) F.setSound(d, s(d), v); }, dynamic: (d) => ({ options: one(d) }) };
  if (table) return [{ ...list, options: names().map((t, i) => [i, `${i + 1} ${t}`]) }];
  const page = (d) => ({ kick: 'kick', snare: 'snare', tom: 'tom' })[F.pageOf(d, F.headOf(s(d)))], muffling = { kick: 'PadKickMuffl', snare: 'PadSnrMuffl', tom: 'PadTomMuffl' };
  return [
    list,
    { key: `${prefix}tuning`, label: 'Tuning', ...mine, min: -240, max: 240, format: plus, help: `From the sound's own pitch. ${LINKED}`, get: (d) => F.tuningOf(d, s(d)), set: (d, v) => F.setTuning(d, s(d), v), dynamic: (d) => ({ hidden: F.isSized(d, s(d)) }) },
    { key: `${prefix}size`, label: 'Size', ...mine, min: 1, max: 40, format: (v) => `${v}"`, parse: (t) => parseInt(t, 10), help: `In inches. ${LINKED}`, get: (d) => F.sizeOf(d, s(d)), set: (d, v) => { if (v !== F.sizeOf(d, s(d))) F.setSize(d, s(d), v); }, dynamic: (d) => ({ hidden: !F.isSized(d, s(d)) }) },
    { key: `${prefix}decay`, label: 'Decay', ...mine, min: -31, max: 31, format: plus, help: `From the sound's own decay. ${LINKED}`, get: (d) => F.decayOf(d, s(d)), set: (d, v) => F.setDecay(d, s(d), v), dynamic: (d) => ({ hidden: F.isMuffled(d, s(d)) }) },
    ...Object.entries(muffling).map(([k, name]) => { const row = rowOf(D.VEDIT[k], name), p = plain(row, `${prefix}muffling.${k}`, 'Muffling', mine.group, section, () => 0, help(LINKED)); return { ...p, get: (d) => d[F.sideAt(F.headOf(s(d))) + row[1]], set: (d, v) => { for (const x of F.sidesOf(s(d))) d[F.sideAt(x) + row[1]] = v; }, dynamic: (d) => ({ hidden: page(d) !== k || !F.isMuffled(d, s(d)) }) }; }),
  ];
}
const U = {
  sides: F.ACTIVE, sound, inputs: [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11].map((i) => [i, i === 9 ? 'RIDE bow' : F.PADS[i]]),
  columns: [['sound', 'Sound', 'Of the whole pad, as on the page INSTRUMENT'], ['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument', 'Of this side alone: the unit has no page for it'], ['level', 'Volume'], ['room', 'Room', 'Set by the reverb type'], ['reverb', 'Reverb', 'Set by the reverb type'], ['fx', 'Effect']],
  padRows: {
    PadMidiCh: off('channel', 'MIDI channel', 'GLOBAL: the channel of the setup'), PadMidiGateTime: off('gate', 'Gate time', 'In seconds'), PadPtnNum: off('ptn', 'Pattern', 'The unit has no patterns to play'), PadPtnVelo: off('ptn.vel', 'Pattern velocity'), PadPtnMuteGrp: off('ptn.mute', 'Pattern mute group'),
    PadPdlBendRange: off('bend', 'Pedal bend range', 'How far the hi-hat pedal bends the pitch, in semitones'), PadPosCtrlSw: off('pos', 'Position control', 'On: where the head is hit changes the sound'),
  },
  kitRows: {
    TempoSw: kitOff('Use kit tempo'), Tempo: kitOff('Tempo'), KitPadPtnSw: kitOff('Pad patterns'), Unused183: kitOff('Switch 183', 'Every reverb type turns it on. What it does is not known'),
    BrushSw: ['Brushes', 'Snare', 'kit', 'The snare sound Brush turns it on'], Xstick: ['Cross stick', 'Snare', 'kit', 'The snare sounds with x and XStick turn it on'],
    PedalHHGateTime: kitOff('Pedal gate time', 'In seconds'), CloseHHGateTime: kitOff('Closed gate time', 'In seconds'), CloseHHRimGateTime: kitOff('Closed edge gate time', 'In seconds'),
  },
  bankRows: { HiHatCtrlType: hihat('Hi-hat'), HiHatMaxCC: hihat('Largest pedal CC'), VH13Calib: hihat('VH-13 offset'), VH13NoiseCancel: hihat('VH-13 noise cancel'), VH13FootSplashSens: hihat('VH-13 foot splash'), VH12Calib: hihat('VH-12 offset'), VH12NoiseCancel: hihat('VH-12 noise cancel'), VH12FootSplashSens: hihat('VH-12 foot splash') },
  fxType: { options: [[F.FX_NONE, 'OFF'], ...D.EFFECTS.map(([n, hidden], i) => [i, hidden ? `${n} (not in the unit's list)` : n]).sort((a, b) => D.EFFECTS[a[0]][1] - D.EFFECTS[b[0]][1])] },
};
const T = tdParams(D, F, U), { plain, note, rowOf, help, plus, three, masterParams } = T;
export const { COLUMNS, sideOf, inputOf, trigParams } = T;
export { HIDDEN };
/** A kit: with the reverb type of its page KIT EDIT, which sets the whole ambience. */
export const kitParams = () => [
  { key: 'reverb.type', label: 'Reverb type', group: 'Kit', section: 'kit', offset: F.REVERB, options: D.REVERBS.map(([t], i) => [i, t]), control: 'list', relayout: true, help: 'Sets the values of the tab Ambience and the room and reverb sends of all pads', get: (d) => Math.min(d[F.REVERB], D.REVERBS.length - 1), set: (d, v) => { if (v !== d[F.REVERB]) F.setReverb(d, v); } },
  { key: 'reverb.level', label: 'Reverb level', group: 'Kit', section: 'kit', offset: F.REVERB + 1, min: 0, max: 127 },
  ...T.kitParams(),
];

// ---------------------------------------------------------------- names from the backup in use
let source = () => null;
/** fn(ctx) -> { kits }: the kit names of the backup in use, or null. */
export const namesFrom = (fn) => { source = fn; };
const kitTexts = (ctx) => { const n = source(ctx)?.kits; return upTo(F.M.kits).map((i) => `${three(i)} ${n?.[i] ?? ''}`.trimEnd()); };

// ---------------------------------------------------------------- the setup
const PATTERN_TEXT = ['1/2', '1/4', '1/8', '1/8 triplets', '1/16'], CHANGE_UP = ['1/16', '1/16, sextuplets', '1/16, quintuplets, sextuplets']; // the display has pictures of the notes
const o = (label, section, h) => [label, HIDDEN, section, h];
const SETUP_ROWS = { // name -> [label, group, section, help]
  KitNum: ['Kit', 'Now playing', 'play'], TrigBank: ['Trigger bank', 'Now playing', 'play'], Tempo: ['Tempo', 'Now playing', 'play'], LcdContrast: ['Contrast', 'Module', 'play'], LCDBrightness: ['Brightness', 'Module', 'play'], AutoOff: ['Auto off', 'Module', 'play', 'Turns itself off when nothing is played'], UsbDriverMode: ['USB driver', 'Module', 'play', 'Read at power on'],
  ClickBeat: ['Beat', 'Click', 'click'], ClickPattern: ['Pattern', 'Click', 'click'], ClickInst: ['Sound', 'Click', 'click'], ClickLvl: ['Volume', 'Click', 'click'], ClickPan: ['Pan', 'Click', 'click'],
  Score: ['Score', 'Time check', 'coach'], Grade: ['Grade', 'Time check', 'coach'], 'Display 1': ['Display 1', 'Time check', 'coach', 'The pad its first line looks at'], 'Display 2': ['Display 2', 'Time check', 'coach', 'The pad its second line looks at'], Gauge: ['Gauge', 'Time check', 'coach'],
  QuietCountMeasures: ['Measures', 'Quiet count', 'coach'], QuietCountQuiet: ['Quiet', 'Quiet count', 'coach', 'How many of them have no click'], WarmUpsDuration: ['Duration', 'Warm ups', 'coach'], WarmUpsGrade: ['Grade', 'Warm ups', 'coach'], WarmUpsChangeUp: ['Change-up', 'Warm ups', 'coach', 'The notes it goes up to'], WarmUpsMaxTempo: ['Max tempo', 'Warm ups', 'coach'],
  MixInGain: ['Audio in gain (dB)', 'Audio', 'out'], USBAudioInGain: ['USB input gain (dB)', 'Audio', 'out'], USBAudioOutGain: ['USB output gain (dB)', 'Audio', 'out'], RecClickSw: ['Record the click', 'Audio', 'out', 'Only while the backing is recorded'], RecBackingSw: ['Record the backing', 'Audio', 'out', 'The song that plays along'],
  MasterCompEqMode: ['Master comp and EQ', 'Audio', 'out', 'GLOBAL: the ones on the Master tab, with the knobs BASS and TREBLE. EACH KIT: each kit has its own'], MasterCompEqSw: ['Master comp and EQ on', 'Audio', 'out'],
  MidiTxPcSw: ['Send program changes', 'MIDI', 'midi'], MidiRxPcSw: ['Receive program changes', 'MIDI', 'midi', 'They select the kits'], MidiLocalCtrl: ['Local control', 'MIDI', 'midi', 'Off: the pads play only what is connected to MIDI OUT'],
  MidiPedalPosCC: ['Hi-hat pedal', 'Control changes of the pads', 'midi'], MidiSnrPosCC: ['Snare position', 'Control changes of the pads', 'midi'], MidiRidePosCC: ['Ride position', 'Control changes of the pads', 'midi'], MidiTomsPosCC: ['AUX position', 'Control changes of the pads', 'midi'], MidiHHNoteBorder: ['Hi-hat note border', 'Control changes of the pads', 'midi', 'Closed hi-hat notes from this pedal position on'],
  FaderPos: o('Faders', 'play'), TrigIndi: o('Trigger indicator', 'play'), SysProtect: o('System protect', 'play'), MasterTune: o('Master tune', 'play', 'The pitch of A4'),
  ClickPlaySw: o('During play', 'click'), ClickRecSw: o('During recording', 'click'), ClickPlayCntIn: o('Count-in to play', 'click'), ClickRecCntIn: o('Count-in to record', 'click'), ClickRevSend: o('Reverb send', 'click'),
  OutAsgnBackingOut: o('Backing parts out', 'out'), OutAsgnPercOut: o('Percussion out', 'out'), OutAsgnUsbSongOut: o('USB song out', 'out'), OutAsgnClickOut: o('Click out', 'out'), OutAsgnMixInOut: o('Audio in out', 'out'), OutAsgnAmbOut: o('Ambience out', 'out'), OutAsgnMfxOut: o('Multi-effect out', 'out'), DigitalOutGain: o('Digital out gain (dB)', 'out'), MixInput: o('Audio in jacks', 'out'), MixInMode: o('Audio in mode', 'out'), OutMonSel: o('Level meter source', 'out'), OutMonDispSw: o('Level meter', 'out'),
  MidiDevID: o('Device ID', 'midi'), MidiSyncMode: o('Sync mode', 'midi'), MidiSyncClockSrc: o('Clock from', 'midi'), MidiSoftThruMidi: o('Thru from MIDI IN', 'midi'), MidiSoftThruUsb: o('Thru from USB', 'midi'), MidiDrumPartVolumeCCRx: o('Drum part volume CC', 'midi'), MidiVisualControlMode: o('Visual control', 'midi'), MidiMvcCh: o('Visual control channel', 'midi'), MidiMvcDevID: o('Visual control device ID', 'midi'), MidiBrashCC: o('Brush CC', 'midi'),
  TapSw: o('Tap tempo pad on', 'pads'), TapPad: o('Tap tempo pad', 'pads'), PrevMode: o('PREVIEW mode', 'pads'), PrevDynamics: o('PREVIEW dynamics', 'pads'), PrevVelocity: o('PREVIEW velocity', 'pads'), PrevPtn: o('PREVIEW pattern', 'pads'), FootSwFunc: o('Foot switches', 'pads'), FootSwSw1Asgn: o('Foot switch 1', 'pads'), FootSwSw2Asgn: o('Foot switch 2', 'pads'),
  PadSwFunc: o('Pads as switches', 'pads'), PadSwSw1HeadAsgn: o('Pad 1 head', 'pads'), PadSwSw1RimAsgn: o('Pad 1 rim', 'pads'), PadSwSw2HeadAsgn: o('Pad 2 head', 'pads'), PadSwSw2RimAsgn: o('Pad 2 rim', 'pads'),
};
const NOTE_ROWS = { BrushNote: 'SNARE brush', XStickNote: 'SNARE cross stick', PedalHHNote: 'HI-HAT pedal', CloseHHNote: 'HI-HAT closed bow', CloseHHRimNote: 'HI-HAT closed edge' };
export const PARTS = ['MELODY', 'BASS', 'BACK 1', 'BACK 2', 'PERC', 'DRUM'];
export function setupParams() {
  const out = [];
  for (const [name, [label, group, section, h]] of Object.entries(SETUP_ROWS)) {
    const row = rowOf(D.SETUP, name), p = plain(name === 'AutoOff' ? [...row.slice(0, 4), 240, 0] : row, name.toLowerCase().replace(' ', ''), label, group, section, undefined, help(h)), list = (l) => Object.assign(p, { min: undefined, max: undefined, format: undefined, control: 'list', options: l.map((t, i) => [i, t]) });
    if (name === 'KitNum') Object.assign(list(kitTexts()), { dynamic: (_d, ctx) => ({ options: kitTexts(ctx).map((t, i) => [i, t]) }) });
    if (name === 'ClickPattern') list(PATTERN_TEXT); if (name === 'WarmUpsChangeUp') list(CHANGE_UP);
    if (name === 'MasterTune') p.format = (v) => `${((4153 + v) / 10).toFixed(1)} Hz`; if (name === 'AutoOff') p.format = (v) => (v ? `${v} min` : 'Off');
    out.push(p);
  }
  // pan and note of each pad: for all kits
  for (const s of F.ACTIVE.filter((x) => x === F.headOf(x))) { const p = plain(['Pan', 0, 1, -15, 15, 'pan'], `pan${s}`, s === 18 ? 'RIDE' : F.PADS[s >> 1], 'Pan of each pad', 'notes', () => F.PAN_AT + s, help(LINKED)); out.push({ ...p, set: (d, v) => { for (const x of F.sidesOf(s)) F.put(d, F.PAN_AT + x, v & 255); } }); }
  const noteRow = (at) => ['Note', at, 1, 0, 128, 'note'];
  for (const s of F.ACTIVE) out.push(plain(noteRow(F.NOTE_AT + s), `note${s}`, F.SOUNDS[s].replace(/^(HI-HAT)/, '$1 open'), 'MIDI note of each pad', 'notes', undefined, help('Sent by the pad, and it plays the pad')));
  for (const [name, label] of Object.entries(NOTE_ROWS)) out.push(plain(rowOf(D.SETUP, name), name.toLowerCase(), label, 'MIDI note of each pad', 'notes'));
  PARTS.forEach((t, n) => { const group = n === 5 ? 'MIDI' : HIDDEN; out.push({ key: `part${n}.sw`, label: n === 5 ? 'Receive' : `${t} receive`, group, section: 'midi', offset: 0x314 + n, options: [[0, 'Off'], [1, 'On']], control: 'switch' }, { key: `part${n}.ch`, label: n === 5 ? 'MIDI channel' : `${t} channel`, group, section: 'midi', offset: 0x31a + n, options: upTo(16).map((c) => [c, String(c + 1)]), control: 'list' }); });
  upTo(F.M.kits).forEach((i) => out.push({ key: `pc${i}`, label: `Kit ${i + 1}`, group: 'Program change of each kit', section: 'pc', offset: F.MAP.kits + i, options: upTo(128).map((v) => [v, String(v + 1)]), control: 'list', dynamic: (_d, ctx) => ({ label: `Kit ${kitTexts(ctx)[i]}` }) }));
  out.push(...masterParams('Master', D.SETUP));
  return out;
}
export const noteText = note;
