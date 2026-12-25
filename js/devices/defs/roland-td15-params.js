// Roland TD-15 and TD-11: every value of a kit and of the setup with the texts of the display (roland-td15-data.js, run from the unit's own program).
import { rowsOf } from './roland-td-rows.js';
import * as D from './roland-td15-data.js';
import * as F from './roland-td15-files.js';

const { get, put, upTo } = F, { plain } = rowsOf(D.LISTS, F);
const help = (t) => ({ param: { help: t } });

// ---------------------------------------------------------------- a kit
const KIT_ROWS = { // name -> [label, group, section, help]
  KitVolume: ['Volume', 'Kit', 'kit'], HihatPedalVolume: ['Hi-hat pedal volume', 'Kit', 'kit'], XstickVolume: ['Cross stick volume', 'Kit', 'kit'], XstickSwitch: ['Cross stick', 'Kit', 'kit', 'On: a cross stick on the snare has its own sound'],
  AmbType: ['Type', 'Ambience', 'room', 'The room the drums stand in'], AmbOutLevel: ['Level', 'Ambience', 'room'], AmbCharacter: ['Character', 'Ambience', 'room'], AmbRoomSize: ['Room size', 'Ambience', 'room'], AmbWallType: ['Wall', 'Ambience', 'room'], AmbRoomShape: ['Room shape', 'Ambience', 'room'],
  EqLoFreq: ['Low freq', 'Equalizer', 'room'], EqLoGain: ['Low gain', 'Equalizer', 'room'], EqMid1Freq: ['Mid 1 freq', 'Equalizer', 'room'], EqMid1Q: ['Mid 1 Q', 'Equalizer', 'room'], EqMid1Gain: ['Mid 1 gain', 'Equalizer', 'room'], EqMid2Freq: ['Mid 2 freq', 'Equalizer', 'room'], EqMid2Q: ['Mid 2 Q', 'Equalizer', 'room'], EqMid2Gain: ['Mid 2 gain', 'Equalizer', 'room'], EqHiFreq: ['High freq', 'Equalizer', 'room'], EqHiGain: ['High gain', 'Equalizer', 'room'],
  MidiHihatCloseBow: ['Closed bow', 'Hi-hat and cross stick notes', 'kit'], MidiHihatCloseEdge: ['Closed edge', 'Hi-hat and cross stick notes', 'kit'], MidiHihatFoot: ['Foot', 'Hi-hat and cross stick notes', 'kit'], MidiXstick: ['Cross stick', 'Hi-hat and cross stick notes', 'kit'],
};
const PAD_ROWS = { // name -> [column, label, group, help]
  PadVolume: ['level', 'Volume', 'Sound'], PadPan: ['pan', 'Pan', 'Sound'], PadPitch: ['pitch', 'Pitch', 'Sound', 'Tuning of the drum'], PadDecay: ['decay', 'Decay', 'Sound'], PadToneColor: ['tone', 'Tone color', 'Sound', 'Minus: softer. Plus: brighter'],
  PadMuffling: ['muffling', 'Muffling', 'Drum'], PadSnareBuzz: ['buzz', 'Snare buzz', 'Drum', 'How much the snare wires sound with this drum'], PadStrainer: ['strainer', 'Strainer', 'Drum', 'Tension of the snare wires'], PadHihatMount: ['mount', 'Hi-hat', 'Drum', 'NORMAL: follows the pedal. FIXED: stays at one opening'],
  PadAmbSend: ['amb', 'Ambience send', 'Output'], PadMfxSwitch: ['fx', 'Effect', 'Output', 'On: the sound goes through the multi-effect'], PadMidiNoteNum: ['note', 'MIDI note', 'Output', 'The note the pad sends and is played by'],
};
export const COLUMNS = [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['amb', 'Ambience send'], ['fx', 'Effect', 'Through the multi-effect'], ['note', 'Note', 'The note the pad sends and is played by']];
const TABLE = new Set(COLUMNS.map(([k]) => k)), rowOf = (rows, name) => rows.find(([n]) => n === name);
export const padOf = (d) => (d[F.KIT - 1] < F.PADS ? d[F.KIT - 1] : 0);
export const groupOf = (m, k) => Math.max(0, m.inst.groups.findIndex(([, a, n]) => k >= a && k < a + n));
/** Labels of the effect values: the program's names, NIU = not in use on the display. */
const FX_LABEL = { gain: 'Gain', sync: 'Sync', note: 'Note', attack: 'Attack', limiter: 'Limiter', fdbk: 'Feedback', invsw: 'Invert', ssync: 'Step sync', snote: 'Step note' };
const fxLabel = (t) => { const n = t.replace(/^NIU_/, ''); return n === t ? t.replace(/([a-z&]) ([A-Z])(?=[a-z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`) : FX_LABEL[n.toLowerCase()] ?? n; };

export function kitParams(m) {
  const out = [], names = F.instNames(m), groups = m.inst.groups, C = { kit: (n) => rowOf(D.KIT, n) };
  const cells = (p, prefix, section, group) => {
    const at = (d) => F.padAt(p(d)), now = (d) => F.instOf(d, p(d)), list = (k) => { const [, a, n] = groups[groupOf(m, k)]; return upTo(n).map((i) => [a + i, names[a + i]]); };
    const table = prefix !== 'pad.';
    return [
      { key: `${prefix}group`, label: 'Group', group: group('Instrument'), section, offset: 0, options: groups.map(([n], i) => [i, n]), control: 'list', relayout: true, help: 'Another group takes its first instrument', get: (d) => groupOf(m, now(d)), set: (d, v) => { if (v !== groupOf(m, now(d))) F.setInst(d, p(d), m, groups[v][1]); } },
      { key: `${prefix}inst`, label: 'Instrument', group: group('Instrument'), section, offset: 0, options: names.map((n, i) => [i, n]), control: 'list', relayout: true, get: now, set: (d, v) => F.setInst(d, p(d), m, Math.min(v, names.length - 1)), dynamic: (d) => ({ options: list(now(d)) }) },
      ...Object.entries(PAD_ROWS).filter(([, [key]]) => !table || TABLE.has(key)).map(([name, [key, label, g, h]]) => plain(rowOf(D.PAD, name), prefix + key, label, group(g), section, at, h ? help(h) : {})),
    ];
  };
  out.push({ key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: F.KIT - 1, options: F.PLACES.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The pad this tab shows', get: padOf, set: (d, v) => { d[F.KIT - 1] = v; } });
  out.push(...cells(padOf, 'pad.', 'pad', (g) => g));
  for (const [name, [label, group, section, h]] of Object.entries(KIT_ROWS)) out.push(plain(C.kit(name), name.toLowerCase(), label, group, section, undefined, h ? help(h) : {}));
  out.push({ ...plain(C.kit('MfxType'), 'fx.type', 'Type', 'Multi-effect', 'fx'), relayout: true, help: `Another type starts with the ${m.name}'s own first values`, set: (d, v) => { if (d[F.FX_TYPE] !== v) F.setFxType(d, v); } });
  out.push(plain(C.kit('MfxToAmbiSend'), 'fx.amb', 'Ambience send', 'Multi-effect', 'fx', undefined, help('How much of the effect sound goes to the ambience')));
  D.EFFECTS.forEach(([, rows], t) => rows.forEach(([name, min, max, , texts, hidden], i) => out.push({
    ...plain([name, F.FX + 2 * i, 2, min, max, texts], `fx.${t}.${i}`, fxLabel(name), hidden ? 'Not on the display' : 'Multi-effect', 'fx', undefined, { list: /Freq|HPF/i.test(name) }), dynamic: (d) => ({ hidden: d[F.FX_TYPE] !== t }),
    ...(hidden ? { help: `The ${m.name} uses this value but does not show it; it is not in the manual` } : {}),
  })));
  F.PLACES.forEach((name, p) => out.push(...cells(() => p, `p${p}.`, 'pads', () => name)));
  return out;
}

// ---------------------------------------------------------------- the setup
const SETUP_ROWS = {
  Contrast: ['Contrast', 'Display', 'unit'], Brightness: ['Brightness', 'Display', 'unit'], IllumiRing: ['Ring', 'Display', 'unit', 'What the ring of light around the dial follows'], IllumiKitBtn: ['Kit buttons', 'Display', 'unit'], AutoOff: ['Auto off', 'Unit', 'unit', 'Turns itself off when nothing is played'], WriteProtect: ['Write protect', 'Unit', 'unit'],
  UsbAudioVolume: ['USB audio volume', 'Unit', 'unit'], WirelessAudioVolume: ['Wireless audio volume', 'Unit', 'unit', 'Sound from an iPhone through a wireless USB adapter'],
  MetroBeat: ['Beat', 'Metronome', 'unit'], MetroType: ['Rhythm type', 'Metronome', 'unit'], MetroTempo: [], MetroSound: ['Sound', 'Metronome', 'unit'], MetroVolume: ['Volume', 'Metronome', 'unit'], MetroPan: ['Pan', 'Metronome', 'unit'], MetroOutput: ['Output', 'Metronome', 'unit'], MetroMidiCh: ['MIDI channel', 'Metronome', 'midi'], MetroNoteAccent: ['Accent note#', 'Metronome', 'midi'], MetroNoteNormal: ['Normal note#', 'Metronome', 'midi'],
  PadCtrlAuxHeadFunc: ['AUX head', 'Pad as a switch', 'inputs', 'A hit does this instead of a sound'], PadCtrlAuxRimFunc: ['AUX rim', 'Pad as a switch', 'inputs', 'A hit does this instead of a sound'],
  MidiSetupStdMidiSetupLock: ['Std MIDI setup lock', 'MIDI', 'midi', 'On: channel 10 and the standard hi-hat values, whatever is set below'], MidiSetupDrumCh: ['Channel', 'MIDI', 'midi'], MidiSetupLocal: ['Local control', 'MIDI', 'midi', 'Off: the pads do not play the unit\'s own sounds'], MidiSetupNotechase: ['Note chase', 'MIDI', 'midi', 'The display follows the pad that is hit'],
  MidiSetupPcTxSW: ['Prog change Tx', 'MIDI', 'midi'], MidiSetupPcRxSW: ['Prog change Rx', 'MIDI', 'midi', 'They select the kits'], MidiSetupHHPedalCc: ['Hi-hat pedal CC', 'MIDI', 'midi'], MidiSetupHHCompat: ['Hi-hat values', 'MIDI', 'midi', 'V-DRUMS: as other V-Drums send them'],
  MidiVisualCtrlMode: ['Control mode', 'Visual control', 'midi', 'For video units'], MidiVisualCtrlChannel: ['Channel', 'Visual control', 'midi'],
  TimeCheckScore: ['Score', 'Time check', 'coach'], TimeCheckGrade: ['Grade', 'Time check', 'coach'], TimeCheckDisplay1: ['Display 1', 'Time check', 'coach'], TimeCheckDisplay2: ['Display 2', 'Time check', 'coach'], TimeCheckGauge: ['Gauge', 'Time check', 'coach'],
  QuietCountMeasures: ['Measures', 'Quiet count', 'coach'], QuietCountQuiet: ['Quiet', 'Quiet count', 'coach', 'How many of the measures are silent'], WarmUpsDuration: ['Duration', 'Warm ups', 'coach'], WarmUpsGrade: ['Grade', 'Warm ups', 'coach'], WarmUpsChangeUp: ['Change-up', 'Warm ups', 'coach', 'The first, second and third row of notes on the display'], WarmUpsMaxTempo: ['Max tempo', 'Warm ups', 'coach'],
};
const TEXTS = { MetroType: ['Half notes', 'Quarter notes', '8th notes', '8th triplets', '16th notes'], WarmUpsChangeUp: ['Pattern 1', 'Pattern 2', 'Pattern 3'] };
const TRIG_ROWS = { // [label, group, help]
  Sensitivity: ['Sensitivity', 'Basic'], Threshold: ['Threshold', 'Basic', 'Softer hits than this do not sound'], Curve: ['Curve', 'Basic', 'How the volume follows the force'], XTalkCancel: ['Crosstalk cancel', 'Basic', 'Against hits on other pads'],
  RimGain: ['Rim gain', 'Rim'], RimAdjust: ['Rim adjust', 'Rim', 'For pads with a rim sensor'], XstickAdjust: ['Cross stick adjust', 'Rim', 'For snare pads that know cross sticks'],
  ScanTime: ['Scan time', 'Advanced', 'In milliseconds'], MaskTime: ['Mask time', 'Advanced', 'In milliseconds: a second hit within it is left out'], RetrigCancel: ['Retrigger cancel', 'Advanced'], HHPedalSens: ['Pedal sensitivity', 'Hi-hat pedal'],
};
/** Stored finer than the display shows: a step of the display is `by` stored units (its own functions divide and multiply). */
const STEPS = { ScanTime: [10, 4, (v) => (v ? (v * 0.4).toFixed(1) : '0')], XTalkCancel: [16, 5, (v) => String(5 * v)] };
const stepped = (p, by) => (by ? { ...p, min: 0, max: by[0], format: by[2], get: (d) => Math.floor(p.get(d) / by[1]), set: (d, v) => p.set(d, v * by[1]) } : p);
const INPUT_VIEW = F.SETUP_FILE, SONG_VIEW = F.SETUP_FILE + 1, SONGS = 0x36c, SONG_SIZE = 36;
export const inputOf = (d) => (d[INPUT_VIEW] < F.INPUTS.length ? d[INPUT_VIEW] : 0);
const songOf = (d) => (d[SONG_VIEW] < F.STORED ? d[SONG_VIEW] : 0);
const TRIG_AT = 0x140, TRIG_SIZE = 0x30;
export function setupParams(m) {
  const at = (d) => TRIG_AT + TRIG_SIZE * inputOf(d), texts = (n) => ({ param: { options: TEXTS[n].map((t, i) => [i, t]), control: 'list', min: undefined, max: undefined } });
  const S = Object.entries(SETUP_ROWS).filter(([, r]) => r.length).map(([name, [label, group, section, h]]) => { const row = rowOf(D.SETUP, name), p = plain(row, name.toLowerCase(), label, group, section, undefined, TEXTS[name] ? texts(name) : {}); return h ? { ...p, help: h } : p; });
  const types = D.TRIG_TYPES.slice(0, m.id === 'roland-td11' ? 27 : 26).map((t, i) => [i, i === 26 ? 'KT-9 (from OS 1.15)' : t]);
  return [...S,
    plain(['MetroTempo', 0xb2, 2, 20, 260, 0], 'metrotempo', 'Tempo', 'Metronome', 'unit'),
    { key: 'song', label: 'Song', group: 'Songs', section: 'songs', offset: SONG_VIEW, options: upTo(F.STORED).map((i) => [i, `Song ${i + 1}`]), control: 'list', relayout: true, help: 'The song whose values this card shows', get: songOf, set: (d, v) => { d[SONG_VIEW] = v; } },
    plain(['Loop', SONGS, 1, 0, 1, D.LISTS.indexOf('OFF|ON') + 1], 'song.loop', 'Loop', 'Songs', 'songs', (d) => SONG_SIZE * songOf(d)), plain(['Volume', SONGS + 1, 1, 0, 100, 0], 'song.level', 'Volume', 'Songs', 'songs', (d) => SONG_SIZE * songOf(d)),
    { key: 'hhtype', label: 'Pedal type', group: 'Hi-hat pedal', section: 'inputs', offset: 0x11c, options: [[0, 'FD-8'], [1, 'VH-11']], control: 'list', help: 'What is connected as the hi-hat control' },
    { key: 'input', label: 'Input', group: 'Input', section: 'inputs', offset: INPUT_VIEW, options: F.INPUTS.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The trigger input this tab shows', get: inputOf, set: (d, v) => { d[INPUT_VIEW] = v; } },
    { key: 'trig.type', label: 'Pad', group: 'Input', section: 'inputs', offset: 0, options: types, control: 'list', help: 'The pad connected to this input', get: (d) => d[at(d)], set: (d, v) => { d[at(d)] = v; } },
    ...Object.entries(TRIG_ROWS).map(([name, [label, group, h]]) => stepped(plain(rowOf(D.TRIG, name), `trig.${name.toLowerCase()}`, label, group, 'inputs', at, h ? help(h) : {}), STEPS[name])),
  ];
}
