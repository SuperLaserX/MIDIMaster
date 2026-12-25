// Roland HPD-20: every value of a kit and of the setup with the texts of the display (roland-hpd20-data.js, run from the unit's own program).
import { noteName } from '../../core/music.js';
import { rowsOf } from './roland-td-rows.js';
import * as D from './roland-hpd20-data.js';
import * as F from './roland-hpd20-files.js';

const { get, put, upTo } = F, { plain } = rowsOf(D.LISTS, F), HIDDEN = 'Not on the display', three = (n) => String(n + 1).padStart(3, '0');
const rowOf = (rows, name) => rows.find(([n]) => n === name), help = (t) => (t ? { param: { help: t } } : {});
const cents = { format: (v) => (v > 0 ? `+${v}` : String(v)) };

// ---------------------------------------------------------------- names from the open backup: its user instruments and its kits
let users = [], kits = [];
/** names: Map(number -> name) of the user instruments of the backup in use, or null. */
export function setUsers(names) { users = upTo(F.USERS).map((n) => `${three(n)} ${names?.get(n) ?? ''}`.trimEnd()); }
export function setKits(names) { kits = upTo(F.M.kits).map((k) => `${three(k)} ${names?.[k] ?? ''}`.trimEnd()); }
setUsers(null); setKits(null);
export const instName = (k) => (k < F.USER ? F.INST.names[k] : `User ${users[k - F.USER]}`);

// ---------------------------------------------------------------- a kit
const KIT_ROWS = { // name -> [label, group, section, help]
  KitVolume: ['Volume', 'Kit', 'kit'], HihatPedalVolume: ['Pedal hi-hat volume', 'Kit', 'kit'], PadSensType: ['Pad sensitivity', 'Kit', 'kit', 'One of eight curves from force to volume'],
  RtmPitchDefault: ['Pitch default', 'Realtime modify', 'kit', 'In cents. Where the PITCH knob starts when the kit is selected'], RtmEffectSelect: ['Effect select', 'Realtime modify', 'kit', 'The effect that the EFFECT knob changes'],
  AmbType: ['Type', 'Ambience', 'room', 'The room the instruments stand in'], AmbOutLevel: ['Level', 'Ambience', 'room'], AmbCharacter: ['Character', 'Ambience', 'room'], AmbRoomSize: ['Size', 'Ambience', 'room'], AmbWallType: ['Wall type', 'Ambience', 'room'], AmbRoomShape: ['Shape', 'Ambience', 'room'],
  EqSwitch: ['Equalizer', 'Equalizer', 'room'], EqLoFreq: ['Low freq', 'Equalizer', 'room', 'In Hz'], EqLoGain: ['Low gain', 'Equalizer', 'room', 'In dB'], EqMid1Freq: ['Mid freq', 'Equalizer', 'room', 'In Hz'], EqMid1Q: ['Mid Q', 'Equalizer', 'room'], EqMid1Gain: ['Mid gain', 'Equalizer', 'room', 'In dB'], EqHiFreq: ['High freq', 'Equalizer', 'room', 'In Hz'], EqHiGain: ['High gain', 'Equalizer', 'room', 'In dB'],
  EqMid2Freq: ['EQ mid 2 freq', HIDDEN, 'more'], EqMid2Q: ['EQ mid 2 Q', HIDDEN, 'more'], EqMid2Gain: ['EQ mid 2 gain', HIDDEN, 'more'], XstickVolume: ['Cross stick volume', HIDDEN, 'more'],
  RtmPitchControl: ['Modify pitch control', HIDDEN, 'more'], RtmPitchDepth: ['Modify pitch depth', HIDDEN, 'more'], RtmEffectDepth: ['Modify effect depth', HIDDEN, 'more'],
  MidiHihatCloseBow: ['Closed bow note', HIDDEN, 'more'], MidiHihatCloseEdge: ['Closed edge note', HIDDEN, 'more'], MidiHihatFoot: ['Foot hi-hat note', HIDDEN, 'more'], MidiXstick: ['Cross stick note', HIDDEN, 'more'],
};
const LAYER_ROWS = { // name without A or B -> [column, label, help]
  PadVolume: ['level', 'Volume'], PadPan: ['pan', 'Pan'], PadPitch: ['pitch', 'Tuning', 'In cents: 100 is a semitone', cents], PadSweep: ['sweep', 'Sweep', 'The pitch falls (minus) or rises (plus) after the hit'], PadMuffling: ['muffling', 'Muffling'], PadToneColor: ['tone', 'Color', 'Minus: softer. Plus: brighter'],
  PadAmbSend: ['amb', 'Ambience send'], PadMfxAssign: ['fx', 'Effect', 'The effect this layer goes through'],
};
const PAD_ROWS = { // name -> [column, label, group, help]
  PadLayerMode: ['layers', 'Layer', 'Pad setup', 'How layer A and layer B sound together'], PadFadePosition: ['fade', 'Fade point', 'Pad setup', 'The force from which layer B sounds (VELO modes)'], PadTriggerMode: ['trigger', 'Trigger mode', 'Pad setup', 'GATE: sounds for the gate time. ALT: a hit starts, the next one stops'],
  PadFixedVelocity: ['fixed', 'Fixed velocity', 'Pad setup', 'Each hit sounds as this force'], PadMuteGroup: ['mutegroup', 'Mute group', 'Pad setup', 'A pad stops the others of its group'], PadMonoPoly: ['poly', 'Mono/Poly', 'Pad setup'],
  PadSendToPad: ['topad', 'Send to all pads', 'Pad control', 'Pressure on this pad (or the hand over the D-BEAM) changes the pitch of the pads that receive it'], PadSendToKit: ['tokit', 'Send to kit', 'Pad control', 'What pressure on this pad (or the hand over the D-BEAM) changes for the whole kit'],
  PadReceiveMute: ['rxmute', 'Receive mute', 'Pad control'], PadReceivePitchRange: ['rxpitch', 'Receive pitch', 'Pad control', 'In cents', cents], PadReceiveRtm: ['rxrtm', 'Realtime modify', 'Pad control', 'On: this pad follows the REALTIME MODIFY knobs'], PadRollSpeed: ['roll', 'Roll speed', 'Pad control', 'OFF, a speed, or a note length of the tempo'],
  PadMidiNoteNum: ['note', 'MIDI note', 'MIDI', 'The note the pad sends and is played by'], PadMidiGateTime: ['gate', 'Gate time', 'MIDI', 'In seconds'],
  PadSnareBuzz: ['buzz', 'Snare buzz', HIDDEN], PadStrainer: ['strainer', 'Strainer', HIDDEN], PadHihatMountA: ['mounta', 'Hi-hat A', HIDDEN, 'NORMAL: follows the pedal. FIXED: stays at one opening'], PadHihatMountB: ['mountb', 'Hi-hat B', HIDDEN, 'NORMAL: follows the pedal. FIXED: stays at one opening'],
};
export const COLUMNS = [['a.group', 'Group A', 'Another group takes its first instrument'], ['a.inst', 'Instrument A'], ['a.level', 'Volume A'], ['a.pan', 'Pan A'], ['b.inst', 'Instrument B', 'Heard when Layer (Pad tab) is not OFF'], ['b.level', 'Volume B'], ['note', 'Note', 'The note the pad sends and is played by']];
const TABLE = new Set(COLUMNS.map(([k]) => k)), PAD_VIEW = F.KIT_FILE, FX_VIEW = F.KIT_FILE + 1;
export const padOf = (d) => (d[PAD_VIEW] < F.PADS ? d[PAD_VIEW] : 0), effectOf = (d) => (d[FX_VIEW] < F.EFFECTS ? d[FX_VIEW] : 0);
const GROUPS = [...F.INST.groups, ['USER', F.USER, F.USERS]], ALL = upTo(F.USER + F.USERS);
export const groupOf = (k) => Math.max(0, GROUPS.findIndex(([, a, n]) => k >= a && k < a + n));
/** Labels of the effect values: the program's names; NIU = not in use on the display. */
const FX_LABEL = { gain: 'Gain', sync: 'Sync', note: 'Note', attack: 'Attack', limiter: 'Limiter', fdbk: 'Feedback', invsw: 'Invert', ssync: 'Step sync', snote: 'Step note' };
const fxLabel = (t) => { const n = t.replace(/^NIU_/, ''); return n === t ? t.replace(/([a-z&\d]) ([A-Z])(?=[a-z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`) : FX_LABEL[n.toLowerCase()] ?? n; };

function kitParams() {
  const out = [], inst = ALL.map((k) => [k, instName(k)]);
  const layer = (p, l, prefix, section, group) => {
    const L = l ? 'B' : 'A', at = (d) => F.padAt(p(d)), now = (d) => F.instOf(d, p(d), l), list = (k) => { const [, a, n] = GROUPS[groupOf(k)]; return upTo(n).map((i) => [a + i, instName(a + i)]); }, table = !/^pad\./.test(prefix), name = (t) => (table ? `${t} ${L}` : t);
    return [
      { key: `${prefix}group`, label: name('Group'), group, section, offset: 0, options: GROUPS.map(([n], i) => [i, n]), control: 'list', relayout: true, help: 'Another group takes its first instrument', get: (d) => groupOf(now(d)), set: (d, v) => { if (v !== groupOf(now(d))) F.setInst(d, p(d), l, GROUPS[v][1]); } },
      { key: `${prefix}inst`, label: name('Instrument'), group, section, offset: 0, options: inst, control: 'list', relayout: true, get: now, set: (d, v) => F.setInst(d, p(d), l, Math.min(v, ALL.length - 1)), dynamic: (d) => ({ options: list(now(d)) }) },
      ...Object.entries(LAYER_ROWS).map(([n, [key, label, t, more]]) => ({ ...plain(rowOf(D.PAD, n + L), prefix + key, name(label), group, section, at, help(t)), ...more })),
    ];
  };
  const rest = (p, prefix, section, group) => Object.entries(PAD_ROWS).map(([n, [key, label, g, t, more]]) => ({ ...plain(rowOf(D.PAD, n), prefix + key, label, g === HIDDEN && section === 'pad' ? 'Pad, not on the display' : group(g), g === HIDDEN && section === 'pad' ? 'more' : section, (d) => F.padAt(p(d)), help(t)), ...more }));
  out.push({ key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: PAD_VIEW, options: F.PLACES.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The pad this tab shows', get: padOf, set: (d, v) => { d[PAD_VIEW] = v; } });
  out.push(...layer(padOf, 0, 'pad.a.', 'pad', 'Layer A'), ...layer(padOf, 1, 'pad.b.', 'pad', 'Layer B'), ...rest(padOf, 'pad.', 'pad', (g) => g));
  out.push({ key: 'pad.type', label: 'Control type', group: 'Pad control', section: 'pad', offset: 0, options: [[0, 'POSITION'], [1, 'SPEED']], control: 'list', help: 'What the D-BEAM follows: where the hand is, or how fast it moves. The pads always send their pressure', get: (d) => d[F.padAt(padOf(d)) + 0x23], set: (d, v) => { d[F.padAt(padOf(d)) + 0x23] = v; }, dynamic: (d) => ({ hidden: padOf(d) !== F.DBEAM }) });
  for (const [name, [label, group, section, h]] of Object.entries(KIT_ROWS)) out.push({ ...plain(rowOf(D.KIT, name), name.toLowerCase(), label, group, section, undefined, help(h)), ...(name === 'RtmPitchDefault' ? cents : name === 'RtmEffectSelect' ? { options: upTo(3).map((e) => [e, `Effect ${e + 1}`]), control: 'list', min: undefined, max: undefined } : {}) });
  // the three effects: one picker, then the values of the chosen one
  const base = (d) => F.fxAt(effectOf(d)), type = (d) => d[F.FX_TYPE + effectOf(d)], names = D.EFFECTS.map(([n], i) => [i, n]);
  out.push({ key: 'fx', label: 'Effect', group: 'Effect', section: 'fx', offset: FX_VIEW, options: upTo(3).map((e) => [e, `Effect ${e + 1}`]), control: 'list', relayout: true, help: 'The effect this tab shows. A pad layer chooses one with Effect (Pad tab)', get: effectOf, set: (d, v) => { d[FX_VIEW] = v; } });
  out.push({ key: 'fx.type', label: 'Type', group: 'Effect', section: 'fx', offset: 0, options: names, control: 'list', relayout: true, help: 'Another type starts with the HPD-20\'s own first values', get: type, set: (d, v) => { if (type(d) !== v) F.setFxType(d, effectOf(d), v); } });
  out.push({ key: 'fx.amb', label: 'Ambience send', group: 'Effect', section: 'fx', offset: 0, min: 0, max: 100, help: 'How much of the effect sound goes to the ambience', get: (d) => d[0xa6 + effectOf(d)], set: (d, v) => { d[0xa6 + effectOf(d)] = v; } });
  D.EFFECTS.forEach(([, , knob, rows], t) => {
    const only = { dynamic: (d) => ({ hidden: type(d) !== t }) };
    rows.forEach(([name, min, max, , texts, hidden], i) => { if (min !== max) out.push({ ...plain([name, 2 * i, 2, min, max, texts], `fx.${t}.${i}`, fxLabel(name), hidden ? HIDDEN : 'Effect values', 'fx', base, { list: /Freq|HPF|LPF|Cutoff/i.test(name) }), ...only }); });
    if (knob >= 0) { const [name, min, max, , texts] = rows[knob]; out.push({ ...plain([name, 0, 2, min, max, texts], `fx.${t}.knob`, 'Knob default', 'Effect', 'fx', (d) => F.RTM + 2 * effectOf(d), help(`${fxLabel(name)}: where the EFFECT knob (REALTIME MODIFY) starts when the kit is selected`)), ...only }); }
  });
  F.PLACES.forEach((name, p) => out.push(...[...layer(() => p, 0, `p${p}.a.`, 'pads', name), ...layer(() => p, 1, `p${p}.b.`, 'pads', name), ...rest(() => p, `p${p}.`, 'pads', () => name)].filter((x) => TABLE.has(x.key.slice(x.key.indexOf('.') + 1)))));
  return out;
}
export const KIT = kitParams();

// ---------------------------------------------------------------- the setup
const SETUP_ROWS = {
  Contrast: ['Contrast', 'Display', 'unit'], Brightness: ['Brightness', 'Display', 'unit'], IllumiKitBtn: ['-/+ buttons', 'Display', 'unit', 'Their light'], PadChase: ['Pad chase', 'Display', 'unit', 'The display follows the pad that is hit'],
  AutoOff: ['Auto off', 'Unit', 'unit', 'Turns itself off when nothing is played'], UsbAudioVolume: ['USB audio volume', 'Unit', 'unit'], SystemGain: ['System gain', 'Unit', 'unit'], DialLock: ['Value knob lock', 'Unit', 'unit'], WriteProtect: ['Write protect', 'Unit', 'unit'], PostRecTime: ['Recording tail', 'Unit', 'unit', 'How long the audio export goes on after the song'],
  MetroBeat: ['Beat', 'Metronome', 'unit'], MetroType: ['Rhythm type', 'Metronome', 'unit'], MetroSound: ['Sound', 'Metronome', 'unit'], MetroVolume: ['Volume', 'Metronome', 'unit'], MetroPan: ['Pan', 'Metronome', 'unit'],
  FootSwitchFunction0: ['Switch 1', 'Foot switches', 'inputs'], FootSwitchPolarity0: ['Switch 1 polarity', 'Foot switches', 'inputs'], FootSwitchFunction1: ['Switch 2', 'Foot switches', 'inputs'], FootSwitchPolarity1: ['Switch 2 polarity', 'Foot switches', 'inputs'],
  DBeamCalibMin: ['Lowest', 'D-BEAM range', 'inputs', 'Set on the unit (D-BEAM SETTINGS) with the hand over the beam'], DBeamCalibMax: ['Highest', 'D-BEAM range', 'inputs', 'Set on the unit (D-BEAM SETTINGS) with the hand over the beam'],
  PositionArea: ['Position area', 'Pads', 'inputs', 'Of the main pads. OFF: the position of a hit has no effect'], HHCtrlType: ['Pedal type', 'Hi-hat pedal', 'inputs', 'What is connected as the hi-hat control'],
  MidiSetupDrumCh: ['Channel', 'MIDI', 'midi'], MidiSetupLocal: ['Local control', 'MIDI', 'midi', 'Off: the pads do not play the unit\'s own sounds'], MidiSetupNoteChase: ['Note chase', 'MIDI', 'midi', 'The display follows the notes that come in'], MidiSetupPcTxSW: ['Prog change Tx', 'MIDI', 'midi'], MidiSetupPcRxSW: ['Prog change Rx', 'MIDI', 'midi', 'They select the kits'],
  MidiCtrlChangeTx: ['Ctrl change Tx', 'MIDI', 'midi'], MidiCtrlChangeRx: ['Ctrl change Rx', 'MIDI', 'midi'], MidiSetupPolyAfterTx: ['Pressure Tx', 'MIDI', 'midi', 'Poly aftertouch'], MidiSetupPolyAfterRx: ['Pressure Rx', 'MIDI', 'midi', 'Poly aftertouch'],
  MidiSetupDBeamCc: ['D-BEAM CC', 'MIDI', 'midi'], MidiSetupKnobPitchContrlCc: ['Pitch knob CC', 'MIDI', 'midi', 'The REALTIME MODIFY knobs'], MidiSetupKnobEffectContrlCc: ['Effect knob CC', 'MIDI', 'midi', 'The REALTIME MODIFY knobs'],
  MidiVisualControlMode: ['Control mode', 'Visual control', 'midi', 'For video units'], MidiVisualCtrlChannel: ['Channel', 'Visual control', 'midi'], MidiVisualCtrlKnobCc: ['Knob CC#', 'Visual control', 'midi'],
  MidiSetupHHPedalCc: ['Hi-hat pedal CC', HIDDEN, 'more'], MidiSetupHHCompat: ['Hi-hat values', HIDDEN, 'more', 'V-DRUMS: as V-Drums send them'], MidiSetupSendToPadCc: ['Send to pad CC', HIDDEN, 'more'], MidiSetupSendToKitCc: ['Send to kit CC', HIDDEN, 'more'],
  MetroOutput: ['Metronome output', HIDDEN, 'more'], MetroMidiCh: ['Metronome channel', HIDDEN, 'more', 'The metronome as MIDI notes'], MetroNoteAccent: ['Accent note', HIDDEN, 'more'], MetroNoteNormal: ['Normal note', HIDDEN, 'more'],
  PadCtrlAuxHeadFunc: ['Ext head as a switch', HIDDEN, 'more', 'A hit does this instead of a sound'], PadCtrlAuxRimFunc: ['Ext rim as a switch', HIDDEN, 'more', 'A hit does this instead of a sound'], AudioExportGain: ['Export gain', HIDDEN, 'more', 'Of the audio export'], // EncoderDbeamSetting (8Bh): the unit sets it to 0 when it loads a backup
};
const notes = { options: upTo(128).map((n) => [n, `${n} ${noteName(n)}`]), control: 'list', min: undefined, max: undefined };
const FIX = { MetroType: { options: ['Half notes', 'Quarter notes', '8th notes', '8th triplets', '16th notes'].map((t, i) => [i, t]), control: 'list', min: undefined, max: undefined }, MetroNoteAccent: notes, MetroNoteNormal: notes };
const ALWAYS = ['pads', 'ext'], TRIG_ROWS = { // [label, group, inputs that show it, help]; for the pads the rest is kept but not shown
  Sensitivity: ['Sensitivity', 'Trigger', ALWAYS], Threshold: ['Threshold', 'Trigger', ALWAYS, 'Softer hits than this do not sound'], Curve: ['Curve', 'Trigger', ALWAYS, 'How the volume follows the force'], PressureSens: ['Pressure sens', 'Trigger', ['pads']], HHPedalSens: ['Sensitivity', 'Trigger', ['pedal']],
  XTalkCancel: ['Crosstalk cancel', 'Trigger', ['ext'], 'Against hits on other pads'], ScanTime: ['Scan time', 'Trigger', ['ext'], 'In milliseconds'], MaskTime: ['Mask time', 'Trigger', ['ext'], 'In milliseconds: a second hit within it is left out'], RetrigCancel: ['Retrigger cancel', 'Trigger', ['ext']],
  RimGain: ['Rim gain', 'Trigger', ['ext']], RimAdjust: ['Head/rim adjust', 'Trigger', ['ext'], 'For pads with a rim sensor'],
};
/** Stored finer than the display shows: a step of the display is `by` stored units (the unit's own functions divide and multiply). */
const STEPS = { ScanTime: [10, 4, (v) => (v ? (v * 0.4).toFixed(1) : '0')], XTalkCancel: [16, 5, (v) => String(5 * v)] };
const stepped = (p, by) => (by ? { ...p, min: 0, max: by[0], format: by[2], get: (d) => Math.floor(p.get(d) / by[1]), set: (d, v) => p.set(d, v * by[1]) } : p);
const INPUT_VIEW = F.SETUP_FILE, CHAIN_VIEW = F.SETUP_FILE + 1, SONG_VIEW = F.SETUP_FILE + 2, SONGS = 0xc1c, SONG_SIZE = 36;
export const inputOf = (d) => (d[INPUT_VIEW] < F.INPUTS.length ? d[INPUT_VIEW] : 0), chainOf = (d) => (d[CHAIN_VIEW] < F.CHAINS ? d[CHAIN_VIEW] : 0);
const songOf = (d) => (d[SONG_VIEW] < F.SONGS ? d[SONG_VIEW] : 0);
export const chainName = (d) => F.textAt(d, F.chainAt(chainOf(d)), F.CHAIN_NAME), setChainName = (d, t) => F.putText(d, F.chainAt(chainOf(d)), F.CHAIN_NAME, t);
function setupParams() {
  const at = (d) => F.INPUTS_AT + F.INPUT * F.INPUTS[inputOf(d)][1], kind = (d) => ({ [F.EXT_INPUT]: 'ext', [F.PEDAL_INPUT]: 'pedal' })[inputOf(d)] ?? 'pads', small = (d) => kind(d) === 'pads';
  const picker = (key, label, group, section, view, list, get, h) => ({ key, label, group, section, offset: view, options: list.map((t, i) => [i, t]), control: 'list', relayout: true, help: h, get, set: (d, v) => { d[view] = v; } });
  const step = (d, s) => get(d, F.chainAt(chainOf(d)) + F.CHAIN_NAME + 2 * s, 2), kitList = () => [[F.CHAIN_END, 'END'], ...kits.map((t, k) => [k, t])];
  const song = (d) => SONG_SIZE * songOf(d), onOff = D.LISTS.indexOf('OFF|ON') + 1;
  return [
    ...Object.entries(SETUP_ROWS).map(([name, [label, group, section, h]]) => ({ ...plain(rowOf(D.SETUP, name), name.toLowerCase(), label, group, section, undefined, help(h)), ...FIX[name] })),
    plain(['MetroTempo', 0xb2, 2, 20, 260, 0], 'metrotempo', 'Tempo', 'Metronome', 'unit'),
    picker('input', 'Input', 'Input', 'inputs', INPUT_VIEW, F.INPUTS.map(([t]) => t), inputOf, 'The pad or trigger input this card shows'),
    { key: 'trig.type', label: 'Pad', group: 'Trigger', section: 'inputs', offset: 0, options: D.TRIG_TYPES.map((t, i) => [i, t]), control: 'list', help: 'The pad connected to TRIG IN', get: (d) => d[at(d)], set: (d, v) => { d[at(d)] = v; }, dynamic: (d) => ({ hidden: kind(d) !== 'ext' }) },
    ...Object.entries(TRIG_ROWS).map(([name, [label, group, where, h]]) => { const row = rowOf(D.TRIG, name), p = stepped(plain(row, `trig.${name.toLowerCase()}`, label, group, 'inputs', at, help(h)), STEPS[name]), less = /^(Sensitivity|Threshold)$/.test(name);
      return { ...p, dynamic: (d) => ({ hidden: !where.includes(kind(d)), ...(less && small(d) ? (p.options ? { options: p.options.slice(0, 10) } : { max: 9 }) : {}) }) }; }),
    ...['XTalkCancel', 'ScanTime', 'MaskTime', 'RetrigCancel'].map((name) => ({ ...stepped(plain(rowOf(D.TRIG, name), `pads.${name.toLowerCase()}`, TRIG_ROWS[name][0], 'Pads, not on the display', 'more', at, help('Of the pad chosen as Input on the Pads tab')), STEPS[name]), dynamic: (d) => ({ hidden: !small(d) }) })),
    picker('chain', 'Chain', 'Kit chain', 'chains', CHAIN_VIEW, upTo(F.CHAINS).map((c) => `Chain ${String.fromCharCode(65 + c)}`), chainOf, 'The chain this tab shows; its name is at the top'),
    ...upTo(F.STEPS).map((s) => ({ key: `step${s}`, label: `Step ${s + 1}`, group: 'Kit chain', section: 'chains', offset: 0, options: kitList(), control: 'list', relayout: true, help: 'END: the chain ends here', get: (d) => step(d, s), set: (d, v) => put(d, F.chainAt(chainOf(d)) + F.CHAIN_NAME + 2 * s, v, 2), dynamic: (d) => ({ options: kitList(), hidden: s > 0 && upTo(s).some((x) => step(d, x) >= F.CHAIN_END) }) })),
    picker('song', 'Song', 'Songs', 'songs', SONG_VIEW, upTo(F.SONGS).map((i) => `Song ${i + 1}`), songOf, 'The song whose values this card shows'),
    plain(['Loop', SONGS, 1, 0, 1, onOff], 'song.loop', 'Loop', 'Songs', 'songs', song), plain(['Volume', SONGS + 1, 1, 0, 100, 0], 'song.level', 'Volume', 'Songs', 'songs', song),
  ];
}
export const SETUP = setupParams();
