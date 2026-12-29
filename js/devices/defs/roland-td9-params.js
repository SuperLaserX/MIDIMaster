// Roland TD-9: every value of a kit, of the setup and of a recording's settings with the texts of the display (roland-td9-data.js, run from the unit's own program).
import { rowsOf } from './roland-td-rows.js';
import { noteName } from '../../core/music.js';
import * as D from './roland-td9-data.js';
import * as F from './roland-td9-files.js';

const { upTo, N, AT } = F, noteOrOff = [...upTo(128).map((n) => [n, `${n} ${noteName(n)}`]), [128, 'Off']];
const { plain: row } = rowsOf(D.LISTS, F), help = (t) => (t ? { help: t } : {});
/** A row of the data as a parameter; a note has Off as its last value. */
const plain = (r, key, label, group, section, base, more = {}) => ({ ...row(r, key, label, group, section, base), ...(r[5] === 'note' ? { options: noteOrOff } : {}), ...more });
export const HIDDEN = 'Not on the display';

// ---------------------------------------------------------------- a kit
const KIT_ROWS = { // name -> [label, group, section, help]
  KitVolume: ['Volume', 'Kit', 'kit'], HihatPedalVolume: ['Pedal hi-hat volume', 'Kit', 'kit'], XStickVolume: ['Cross stick volume', 'Kit', 'kit'], XStickThreshold: ['Cross stick threshold', 'Kit', 'kit', 'A rim hit softer than this is a cross stick'], XStickSwitch: ['Cross stick', 'Kit', 'kit', 'XSTICK on the DRUM KIT screen. It works with the snare rims Custom SR to Reggae SR, TR808 SR and TR909 SR'],
  AmbType: ['Type', 'Ambience', 'room', 'The room the drums stand in'], AmbRoomSize: ['Size', 'Ambience', 'room'], AmbWallType: ['Wall', 'Ambience', 'room'], AmbMicPosition: ['Mic', 'Ambience', 'room', 'How high the microphone stands'], AmbRoomShape: ['Shape', 'Ambience', 'room'], AmbOutLevel: ['Level', 'Ambience', 'room'],
  AmbEqSw: ['Kit EQ', 'Equalizer', 'room'], AmbLoFreq: ['Low freq', 'Equalizer', 'room'], AmbLoGain: ['Low gain', 'Equalizer', 'room'], AmbHiFreq: ['High freq', 'Equalizer', 'room'], AmbHiGain: ['High gain', 'Equalizer', 'room'],
  MidiHihatCloseBow: ['Closed bow', 'Hi-hat and cross stick notes', 'kit'], MidiHihatCloseEdge: ['Closed edge', 'Hi-hat and cross stick notes', 'kit'], MidiHihatFoot: ['Pedal', 'Hi-hat and cross stick notes', 'kit'], MidiXstick: ['Cross stick', 'Hi-hat and cross stick notes', 'kit'],
};
const DRUM = (g) => F.MUFFLED.includes(g), HAT = (g) => g === F.HIHAT, CYM = (g) => F.SIZED.includes(g), OTHER = (g) => !DRUM(g) && !CYM(g);
const PAD_ROWS = [ // [name, column, label, group, for which groups, help]
  ['PadVolume', 'level', 'Volume', 'Sound'], ['Pan', 'pan', 'Pan', 'Sound'],
  ['Pitch', 'tuning', 'Head tuning', 'Sound', DRUM], ['Muffling', 'muffling', 'Muffling', 'Sound', DRUM], ['CymbalSize', 'size', 'Cymbal size', 'Sound', CYM], ['HihatMount', 'mount', 'Fixed hi-hat', 'Sound', HAT, 'NORMAL: follows the pedal. FIXED: stays at one opening'],
  ['Decay', 'sustain', 'Sustain', 'Sound', (g) => CYM(g) && !HAT(g)], ['Pitch', 'pitch', 'Pitch', 'Sound', OTHER], ['Decay', 'decay', 'Decay', 'Sound', OTHER],
  ['AmbSend', 'amb', 'Ambience send', 'Output'], ['MidiNoteNum', 'note', 'MIDI note', 'Output', null, 'The note the pad sends and is played by'],
];
export const COLUMNS = [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['amb', 'Ambience send'], ['note', 'Note', 'The note the pad sends and is played by']];
const TABLE = new Set(COLUMNS.map(([k]) => k)), rowOf = (rows, name) => rows.find(([n]) => n === name);
export const padOf = (d) => (d[F.KIT - 1] < F.PADS ? d[F.KIT - 1] : 0);
const GROUPS = D.GROUPS.map(([n], i) => [i, n]), ALL = F.NAMES.map((n, i) => [i, n]), listOf = (k) => { const [, a, n] = D.GROUPS[F.groupOf(k)]; return ALL.slice(a, a + n); };

export function kitParams() {
  const out = [];
  const cells = (p, prefix, section, group) => {
    const at = (d) => F.padAt(p(d)), now = (d) => F.instOf(d, p(d)), kind = (d) => F.groupOf(now(d)), table = prefix !== 'pad.';
    return [
      { key: `${prefix}group`, label: 'Group', group: group('Instrument'), section, offset: 0, options: GROUPS, control: 'list', relayout: true, help: 'Another group takes its first instrument', get: kind, set: (d, v) => { if (v !== kind(d)) F.setInst(d, p(d), F.firstOf(v)); } },
      { key: `${prefix}inst`, label: 'Instrument', group: group('Instrument'), section, offset: 0, options: ALL, control: 'list', relayout: true, get: now, set: (d, v) => F.setInst(d, p(d), Math.min(v, F.OFF)), dynamic: (d) => ({ options: listOf(now(d)) }) },
      ...PAD_ROWS.filter(([, col]) => !table || TABLE.has(col)).map(([name, col, label, g, on, h]) => plain(rowOf(D.PAD, name), prefix + col, label, group(g), section, at, { ...help(h), ...(on ? { dynamic: (d) => ({ hidden: !on(kind(d)), ...(name === 'Muffling' && on(kind(d)) ? { options: D.LISTS[D.GROUPS[kind(d)][3] - 1].split('|').map((t, i) => [i, t]) } : {}) }) } : {}), ...(name === 'Muffling' ? { options: upTo(5).map((i) => [i, i ? `Type ${i}` : 'OFF']), control: 'list', min: undefined, max: undefined } : {}) })),
    ];
  };
  out.push({ key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: F.KIT - 1, options: F.PLACES.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The pad this tab shows', get: padOf, set: (d, v) => { d[F.KIT - 1] = v; } });
  out.push(...cells(padOf, 'pad.', 'pad', (g) => g));
  for (const [name, [label, group, section, h]] of Object.entries(KIT_ROWS)) out.push(plain(rowOf(D.KIT, name), name.toLowerCase(), label, group, section, undefined, help(h)));
  F.PLACES.forEach((name, p) => out.push(...cells(() => p, `p${p}.`, 'pads', () => name)));
  return out;
}

// ---------------------------------------------------------------- the setup
const SETUP_ROWS = {
  Contrast: ['Contrast', 'Unit', 'unit'], PreviewVelocity: ['Preview velocity', 'Unit', 'unit', 'How hard the PREVIEW button plays'], PadSwAuxHead: ['AUX head', 'Pad as a switch', 'inputs', 'A hit does this too'], PadSwAuxRim: ['AUX rim', 'Pad as a switch', 'inputs', 'A hit does this too'], HHCtrlType: ['Pedal type', 'Hi-hat pedal', 'inputs', 'What is connected as the hi-hat control'],
  drumCh: ['Channel', 'MIDI', 'midi', 'Sends and receives on it. On 11 the percussion set is silent'], pedalCc: ['Hi-hat pedal CC', 'MIDI', 'midi'], thru: ['Soft thru', 'MIDI', 'midi'], local: ['Local control', 'MIDI', 'midi', 'Off: the pads do not play the unit\'s own sounds'], noteChase: ['Note chase', 'MIDI', 'midi', 'The display follows the pad that is hit'], pcTxSw: ['Tx PC', 'MIDI', 'midi', 'Send program changes when a kit is selected'], pcRxSw: ['Rx PC', 'MIDI', 'midi', 'Receive program changes: they select the kits'],
  hhBorder: ['HH compatibility', 'Hi-hat over MIDI', 'midi', 'EXTERNAL: for the hi-hat of another sound module'], hhBorderCc: ['HH note# border', 'Hi-hat over MIDI', 'midi', 'From this pedal value on, the closed hi-hat notes are sent'],
  Interval: ['Interval', 'Metronome', 'unit', 'The notes it plays'], Level: ['Volume', 'Metronome', 'unit'], Pan: ['Pan', 'Metronome', 'unit'], CountIn: ['Count-in', 'Metronome', 'unit', 'Before a song plays'], Inst: ['Sound', 'Metronome', 'unit'], QRecClick: ['Quick Rec click', 'Metronome', 'unit', 'The click sounds while Quick Rec records'],
};
const TRIG_ROWS = { // [label, group, help]
  Sensitivity: ['Sensitivity', 'Basic'], Threshold: ['Threshold', 'Basic', 'Softer hits than this do not sound'], Curve: ['Curve', 'Basic', 'How the volume follows the force'], XTalkCancel: ['Crosstalk cancel', 'Basic', 'Against hits on other pads'],
  ScanTime: ['Scan time', 'Advanced', 'In milliseconds'], RetrigCancel: ['Retrigger cancel', 'Advanced'], MaskTime: ['Mask time', 'Advanced', 'In milliseconds: a second hit within it is left out'], RimGain: ['Rim gain', 'Rim'], RimAdjust: ['Rim shot adjust', 'Rim'], MountType: ['Mount type', HIDDEN, 'Comes with the pad type'],
};
const VIEW = { input: F.SETUP_SIZE, song: F.SETUP_SIZE + 1, note: F.SETUP_SIZE + 2 }, viewOf = (d, k, n) => (d[VIEW[k]] < n ? d[VIEW[k]] : 0);
export const inputOf = (d) => viewOf(d, 'input', 10);
const TYPE = new Map(D.TRIG_TYPES.map(([, code], i) => [code, i])), SONGS = D.SONGS.split('|');
export const songName = (i) => (i < SONGS.length ? SONGS[i] : `Song ${i + 1}`);
export const kitNames = { of: null }; // names of the kits in the backup of the setup, set by the drive
export const PERC_COLUMNS = [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['pitch', 'Pitch'], ['decay', 'Decay'], ['amb', 'Ambience send'], ['pedal', 'Hi-hat pedal', 'For a hi-hat sound: how far the pedal is down, 127 = closed']];
export const percInst = (d, n) => F.indexOf(F.get(d, AT.perc + F.SLOT * n, 2));

export function setupParams() {
  const S = { ...Object.fromEntries(D.SETUP.map((r) => [r[0], [r[0], r[1] + 12, ...r.slice(2)]])) };
  const at = (d) => AT.trig + F.SLOT * inputOf(d), type = (d) => TYPE.get(d[at(d)]) ?? 0, songAt = (d) => 36 * viewOf(d, 'song', F.SONGS);
  const pick = (key, label, group, section, options, h) => ({ key, label, group, section, offset: VIEW[key], options, control: 'list', relayout: true, help: h, get: (d) => viewOf(d, key, options.length), set: (d, v) => { d[VIEW[key]] = v; } });
  const perc = (n) => {
    const o = AT.perc + F.SLOT * n, g = `Note ${n}`, now = (d) => percInst(d, n), set = (d, k) => { if (k !== now(d)) F.put(d, o, F.idOf(k), 2); }, R = (name, col, label, h) => plain(rowOf(D.PERC, name), `n${n}.${col}`, label, g, 'perc', () => o, help(h));
    return [{ key: `n${n}.group`, label: 'Group', group: g, section: 'perc', offset: 0, options: GROUPS, control: 'list', relayout: true, get: (d) => F.groupOf(now(d)), set: (d, v) => { if (v !== F.groupOf(now(d))) set(d, F.firstOf(v)); } },
      { key: `n${n}.inst`, label: 'Instrument', group: g, section: 'perc', offset: 0, options: ALL, control: 'list', get: now, set: (d, v) => set(d, Math.min(v, F.OFF)), dynamic: (d) => ({ options: listOf(now(d)) }) },
      R('level', 'level', 'Volume'), R('pan', 'pan', 'Pan'), R('pitch', 'pitch', 'Pitch'), R('decay', 'decay', 'Decay'), R('ambSend', 'amb', 'Ambience send'), R('hhType', 'pedal', 'Hi-hat pedal')];
  };
  return [
    ...Object.entries(SETUP_ROWS).map(([name, [label, group, section, h]]) => plain(S[name], name.toLowerCase(), label, group, section, undefined, help(h))),
    { key: 'kitno', label: 'Kit', group: 'Unit', section: 'unit', offset: AT.kit, options: upTo(F.M.kits).map((k) => [k, F.kitNo(k)]), control: 'list', help: 'The kit in use when the backup was saved', dynamic: () => { const n = kitNames.of?.(); return n ? { options: n.map((t, k) => [k, `${F.kitNo(k)} ${t}`]) } : {}; } },
    pick('song', 'Song', 'Songs', 'unit', upTo(F.SONGS).map((i) => [i, `${i + 1} ${songName(i)}`]), 'The song whose values this card shows. The TD-9 has names for 1 to 50 only'),
    plain(S.Type, 'song.type', 'Type', 'Songs', 'unit', songAt, help('LOOP: plays again from the start')), plain(S.Vol, 'song.level', 'Volume', 'Songs', 'unit', songAt),
    pick('input', 'Input', 'Input', 'inputs', F.INPUTS.map((t, i) => [i, t]), 'The trigger input this tab shows'),
    { key: 'trig.type', label: 'Pad type', group: 'Input', section: 'inputs', offset: 0, options: D.TRIG_TYPES.map(([t], i) => [i, t]), control: 'list', relayout: true, help: 'The pad connected to this input. It sets the values below, all but the crosstalk cancel', get: type, set: (d, v) => { if (v !== type(d)) F.setTrigType(d, inputOf(d), v); } },
    ...Object.entries(TRIG_ROWS).map(([name, [label, group, h]]) => plain(rowOf(D.TRIG, name), `trig.${name.toLowerCase()}`, label, group, 'inputs', at, { ...help(h), ...(group === 'Rim' ? { dynamic: (d) => ({ hidden: !D.TRIG_TYPES[type(d)][name === 'RimGain' ? 3 : 4] }) } : {}) })),
    ...upTo(128).flatMap(perc),
  ];
}

// ---------------------------------------------------------------- the settings of a recording
const H = N.NAME;
export const recParams = () => [
  { key: 'tempo', label: 'Tempo', group: 'Recording', offset: 0, min: 20, max: 300, get: (d) => F.get(d, H + 8, 2), set: (d, v) => F.put(d, H + 8, v, 2) },
  { key: 'beats', label: 'Beats', group: 'Recording', offset: H + 10, options: upTo(16).map((i) => [i, i ? String(i) : '0 (no measures)']), control: 'list', help: 'In a measure' },
  { key: 'unit', label: 'Beat unit', group: 'Recording', offset: H + 11, options: [2, 4, 8, 16].map((n, i) => [i + 1, `1/${n}`]), control: 'list' },
];
