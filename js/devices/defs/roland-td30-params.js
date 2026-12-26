// Roland TD-30: every value of a kit, a percussion set, a trigger bank, a kit chain, a user pattern and the setup, with the texts of the display (roland-td30-data.js, run
// from the unit's own program). What the unit stores and shows on no page stands in groups of its own.
import { TONES } from './roland-td20-data.js';
import * as D from './roland-td30-data.js';
import * as F from './roland-td30-files.js';
import { tdParams, HIDDEN } from './roland-td3x-params.js';

const { get, put, upTo } = F, { plain, note, rowOf, help, three, masterParams, COLUMNS, sideOf, kitParams, inputOf, trigParams } = tdParams(D, F, { patterns: (...a) => patternOptions(...a) });
export { HIDDEN, COLUMNS, sideOf, kitParams, inputOf, trigParams, note as noteText };

// ---------------------------------------------------------------- names from the backup in use
let source = () => null;
/** fn(ctx) -> { kits, patterns }: the kit and user pattern names of the backup in use, or null. */
export const namesFrom = (fn) => { source = fn; };
const PRESETS = D.PRESET_PATTERNS.split('|').map((n, i) => `P${i + 1} ${n}`), named = (no, t) => `${no} ${t ?? ''}`.trimEnd();
const kitTexts = (ctx) => { const n = source(ctx)?.kits; return upTo(F.M.kits).map((i) => named(three(i), n?.[i])); };
const patternOptions = (off, ctx) => { const n = source(ctx)?.patterns; return [...(off ? [[0, 'Off']] : []), ...[...PRESETS, ...upTo(100).map((i) => named(`U${i + 101}`, n?.[i]))].map((t, i) => [i + (off ? 1 : 0), t])]; };

// ---------------------------------------------------------------- a percussion set
const PERC_ROWS = { Pitch: ['pitch', 'Pitch'], Volume: ['level', 'Volume'], Pan: ['pan', 'Pan'], Decay: ['decay', 'Decay'], ChoSendLvl: ['chorus', 'Chorus'], RevSendLvl: ['reverb', 'Reverb'], Cc: ['cc', 'CC', 'The number of its control changes'] };
export const PERC_COLUMNS = [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ...Object.values(PERC_ROWS)];
export const percInst = (d, n) => get(d, F.noteAt(n), 2);
export const PERC_PARAMS = upTo(128).flatMap((n) => {
  const at = F.noteAt(n), group = note(n), now = (d) => percInst(d, n), put2 = (d, v) => put(d, at, v, 2);
  return [
    { key: `n${n}.group`, label: 'Group', group, offset: 0, options: F.GROUPS.map((g, i) => [i, g.name]), control: 'list', relayout: true, get: (d) => F.GROUP_OF[now(d)] ?? 0, set: (d, v) => { if (v !== F.GROUP_OF[now(d)]) put2(d, F.GROUPS[v].list[0]); } },
    { key: `n${n}.inst`, label: 'Instrument', group, offset: 0, options: F.INSTS.map((t, i) => [i, t]), control: 'list', relayout: true, get: now, set: put2, dynamic: (d) => ({ options: F.GROUPS[F.GROUP_OF[now(d)] ?? 0].list.map((i) => [i, F.INSTS[i]]) }) },
    ...Object.entries(PERC_ROWS).map(([name, [key, label, h]]) => { const { section, ...p } = plain(rowOf(D.PERC, name), `n${n}.${key}`, label, group, undefined, () => at, help(h)); return p; }),
  ];
});

// ---------------------------------------------------------------- a kit chain
const kitOptions = (ctx) => [...kitTexts(ctx).map((t, i) => [i, t]), [F.END, 'END']];
export const CHAIN_PARAMS = upTo(F.STEPS).map((k) => ({ key: `c${k}`, label: `Step ${k + 1}`, group: 'Steps', offset: F.NAME + k, options: kitOptions(), control: 'list', dynamic: (_d, ctx) => ({ options: kitOptions(ctx) }) }));

// ---------------------------------------------------------------- the settings of a user pattern
const PATTERN_ROWS = {
  PtnLength: ['Length (measures)', 'Pattern', 'Stored, notes after the end are cut; a longer pattern gets silence'], PtnTimeSigNum: ['Beats', 'Pattern'], PtnTimeSigDen: ['Beat unit', 'Pattern'], PtnTempo: ['Tempo', 'Pattern'], PtnPlayType: ['Play type', 'Pattern', 'TAP: each hit plays the next note'], PtnQuickPlay: ['Quick play', 'Pattern', 'On: starts at the first note, not at the silence before it'], PtnTapResetTime: ['Tap reset time (s)', 'Pattern', 'After this time without a hit a TAP pattern starts from its beginning'], PtnRefTempoSw: ['Own tempo', HIDDEN],
  PtnEfxRevSw: ['Switch', 'Reverb'], PtnEfxRevType: ['Type', 'Reverb'], PtnEfxRevTime: ['Time', 'Reverb'], PtnEfxChoSw: ['Switch', 'Chorus'], PtnEfxChoRate: ['Rate', 'Chorus'], PtnEfxChoDepth: ['Depth', 'Chorus'],
};
const PART_ROWS = { PtnPartVol: 'Volume', PtnPartPan: 'Pan', PtnPartRevSend: 'Reverb send', PtnPartChoSend: 'Chorus send', PtnPartKeyShift: 'Key shift', PtnPartBendRange: 'Bend range' };
export const PARTS = ['MELODY', 'BASS', 'BACK 1', 'BACK 2', 'PERC', 'DRUM'];
const tones = (prog) => (TONES[prog] ?? '').split('|').map((x) => { const k = x.indexOf(':'); return [Number(x.slice(0, k)), `${x.slice(0, k)} ${x.slice(k + 1)}`]; });
export const PATTERN_PARAMS = [
  ...Object.entries(PATTERN_ROWS).map(([name, [label, group, h]]) => { const { section, ...p } = plain(rowOf(D.PATTERN, name), name.toLowerCase(), label, group, undefined, undefined, help(h)); return p; }),
  ...upTo(5).flatMap((n) => {
    const at = F.PART_AT(n), group = PARTS[n], pc = `part${n}.inst`;
    return [
      n === 4 ? { key: pc, label: 'Percussion set', group, offset: at, options: upTo(8).map((v) => [v, `Set ${v + 1}`]), control: 'list' } : { key: pc, label: 'Instrument', group, offset: at, options: upTo(128).map((v) => [v, `${v + 1} ${TONES[v]?.split('|')[0].replace(/^\d+:/, '') ?? ''}`]), control: 'list', relayout: true, set: (d, v) => { if (d[at] !== v) { d[at] = v; d[at + 1] = tones(v)[0][0]; } } },
      ...(n === 4 ? [] : [{ key: `part${n}.var`, label: 'Variation', group, offset: at + 1, options: tones(0), control: 'list', dynamic: (d) => ({ options: tones(d[at]) }) }]),
      ...Object.entries(PART_ROWS).map(([name, label]) => { const row = name === 'PtnPartPan' ? ['Pan', 4, 1, -15, 15, 'pan'] : rowOf(D.PATTERN, name), { section, ...p } = plain(row, `part${n}.${name.slice(7).toLowerCase()}`, label, group, undefined, () => at); return name === 'PtnPartPan' ? { ...p, get: (d) => d[at + 4] - 15, set: (d, v) => { d[at + 4] = v + 15; } } : p; }),
    ];
  }),
];

// ---------------------------------------------------------------- the setup
const SETUP_ROWS = { // name -> [label, group, section, help]
  KitNum: ['Kit', 'Now playing', 'play'], TrigBank: ['Trigger bank', 'Now playing', 'play'], PtnNum: ['Pattern', 'Now playing', 'play'], Tempo: ['Tempo', 'Now playing', 'play'], MasterTune: ['Master tune', 'Module', 'play', 'The pitch of A4'], LcdContrast: ['Contrast', 'Module', 'play'], LCDBrightness: ['Brightness', 'Module', 'play'], AutoOff: ['Auto off', 'Module', 'play', 'Turns itself off when nothing is played'], SysProtect: ['System protect', 'Module', 'play', 'On: nothing can be changed on the unit'],
  MasterCompEqMode: ['Master comp and EQ', 'Outputs', 'out', 'EACH KIT: each kit has its own. GLOBAL: the ones on the Master tab'], MasterCompEqSw: ['Master comp and EQ on', 'Outputs', 'out'], OutAsgnBackingOut: ['Backing parts', 'Outputs', 'out'], OutAsgnPercOut: ['Percussion', 'Outputs', 'out'], OutAsgnUsbSongOut: ['USB song', 'Outputs', 'out'], OutAsgnClickOut: ['Click', 'Outputs', 'out'], OutAsgnMixInOut: ['Mix in', 'Outputs', 'out'], OutAsgnAmbOut: ['Ambience', 'Outputs', 'out'], OutAsgnMfxOut: ['Multi-effect', 'Outputs', 'out'],
  DigitalOutGain: ['Digital out gain (dB)', 'Levels', 'out'], USBAudioInGain: ['USB audio in gain (dB)', 'Levels', 'out'], USBAudioOutGain: ['USB audio out gain (dB)', 'Levels', 'out'], MixInput: ['Mix in jacks', 'Mix in', 'out'], MixInMode: ['Mix in mode', 'Mix in', 'out'], MixInGain: ['Mix in gain (dB)', 'Mix in', 'out'],
  ClickPlaySw: ['During play', 'Click', 'click'], ClickRecSw: ['During recording', 'Click', 'click'], ClickInst: ['Sound', 'Click', 'click'], ClickLvl: ['Level', 'Click', 'click'], ClickPan: ['Pan', 'Click', 'click'], ClickPlayCntIn: ['Count-in to play', 'Click', 'click'], ClickRecCntIn: ['Count-in to record', 'Click', 'click'], ClickTimeSignNum: ['Beats', 'Click', 'click'], ClickTimeSignDen: ['Beat unit', 'Click', 'click'], ClickInterval: ['Interval', 'Click', 'click'], ClickRevSend: ['Reverb send', 'Click', 'click'],
  TapSw: ['Tap tempo pad', 'Tap tempo', 'pads', 'On: the pad below taps the tempo'], TapPad: ['Pad', 'Tap tempo', 'pads'], PrevDynamics: ['Dynamics', 'PREVIEW button', 'pads', 'On: the force on the button sets how loud the sound is'], PrevVelocity: ['Velocity', 'PREVIEW button', 'pads'],
  FootSwFunc: ['Function', 'Foot switches', 'pads'], FootSwSw1Asgn: ['Switch 1', 'Foot switches', 'pads'], FootSwSw2Asgn: ['Switch 2', 'Foot switches', 'pads'], PadSwFunc: ['Function', 'Pads as switches', 'pads', 'Hits on the pads AUX do this instead of a sound'], PadSwSw1HeadAsgn: ['Pad 1 head', 'Pads as switches', 'pads'], PadSwSw1RimAsgn: ['Pad 1 rim', 'Pads as switches', 'pads'], PadSwSw2HeadAsgn: ['Pad 2 head', 'Pads as switches', 'pads'], PadSwSw2RimAsgn: ['Pad 2 rim', 'Pads as switches', 'pads'],
  MidiDevID: ['Device ID', 'MIDI', 'midi'], MidiTxPcSw: ['Send program changes', 'MIDI', 'midi'], MidiRxPcSw: ['Receive program changes', 'MIDI', 'midi', 'They select the kits and percussion sets'], MidiLocalCtrl: ['Local control', 'MIDI', 'midi', 'Off: the pads play only what is connected to MIDI OUT'], MidiSyncMode: ['Sync mode', 'MIDI', 'midi', 'What sets the tempo'], MidiSyncClockSrc: ['Clock from', 'MIDI', 'midi', 'Used when the sync mode is not INTERNAL'], MidiSoftThruMidi: ['Thru from MIDI IN', 'MIDI', 'midi'], MidiSoftThruUsb: ['Thru from USB', 'MIDI', 'midi'], MidiDrumPartVolumeCCRx: ['Drum part volume CC', 'MIDI', 'midi', 'On: control change 7 sets the volume of the part DRUM'],
  MidiPedalPosCC: ['Hi-hat pedal', 'Control changes of the pads', 'midi'], MidiSnrPosCC: ['Snare position', 'Control changes of the pads', 'midi'], MidiRidePosCC: ['Ride position', 'Control changes of the pads', 'midi'], MidiTomsPosCC: ['Toms position', 'Control changes of the pads', 'midi'], MidiHHNoteBorder: ['Hi-hat note border', 'Control changes of the pads', 'midi', 'Closed hi-hat notes from this pedal position on'],
  MidiVisualControlMode: ['Mode', 'Visual control', 'midi', 'For video units'], MidiMvcCh: ['Channel', 'Visual control', 'midi'],
  FaderPos: ['Faders', HIDDEN, 'play'], TrigIndi: ['Trigger indicator', HIDDEN, 'play'], UsbDriverMode: ['USB driver mode', HIDDEN, 'midi', 'Read at power on'], MidiMvcDevID: ['Visual control device ID', HIDDEN, 'midi'], MidiBrashCC: ['Brush CC', HIDDEN, 'midi'], PrevMode: ['PREVIEW mode', HIDDEN, 'pads'], PrevPtn: ['PREVIEW pattern', HIDDEN, 'pads'], OutMonSel: ['Level meter source', HIDDEN, 'out'], OutMonDispSw: ['Level meter', HIDDEN, 'out'],
};
export function setupParams() {
  const out = [], only = (at, v) => (d) => ({ hidden: d[at] !== v }), row = (n) => rowOf(D.SETUP, n), at = (n) => row(n)[1];
  for (const [name, [label, group, section, h]] of Object.entries(SETUP_ROWS)) {
    const r = name === 'AutoOff' ? [...row(name).slice(0, 4), 240, 0] : row(name), p = plain(r, name.toLowerCase(), label, group, section, undefined, help(h));
    if (name === 'KitNum') Object.assign(p, { min: undefined, max: undefined, control: 'list', options: kitTexts().map((t, i) => [i, t]), dynamic: (_d, ctx) => ({ options: kitTexts(ctx).map((t, i) => [i, t]) }) });
    if (name === 'PtnNum') Object.assign(p, { min: undefined, max: undefined, format: undefined, control: 'list', options: patternOptions(false), dynamic: (_d, ctx) => ({ options: patternOptions(false, ctx) }) });
    if (name === 'MasterTune') p.format = (v) => `${((4153 + v) / 10).toFixed(1)} Hz`;
    if (name === 'AutoOff') p.format = (v) => (v ? `${v} min` : 'Off');
    if (/^(FootSwFunc|PadSwFunc|PrevDynamics|TapSw)$/.test(name)) p.relayout = true;
    if (/^FootSwSw/.test(name)) p.dynamic = only(at('FootSwFunc'), 8);
    if (/^PadSwSw/.test(name)) p.dynamic = only(at('PadSwFunc'), 17);
    if (name === 'PrevVelocity') p.dynamic = only(at('PrevDynamics'), 0);
    out.push(p);
  }
  for (const n of upTo(6)) out.push({ key: `part${n}.sw`, label: 'Receive', group: PARTS[n], section: `part${n}`, offset: 0x314 + n, options: [[0, 'Off'], [1, 'On']], control: 'switch' }, { key: `part${n}.ch`, label: 'MIDI channel', group: PARTS[n], section: `part${n}`, offset: 0x31a + n, options: upTo(16).map((c) => [c, String(c + 1)]), control: 'list' });
  for (const [k, base, label] of [[0, 0x3d0, 'master'], [1, 0x3f0, 'direct']]) F.SOUNDS.forEach((s, i) => out.push(plain(D.PAD_OUT[k], `${label}${i}`, `${s.split(' ').at(-1)}: ${label} out`, F.PADS[i >> 1], 'pads-out', () => base + i)));
  const number = { options: upTo(128).map((v) => [v, String(v + 1)]), control: 'list' };
  upTo(F.M.kits).forEach((i) => out.push({ key: `pc${i}`, label: `Kit ${i + 1}`, group: 'Program change of each drum kit', section: 'pc', offset: F.MAP.kits + i, ...number, dynamic: (_d, ctx) => ({ label: `Kit ${kitTexts(ctx)[i]}` }) }));
  upTo(8).forEach((i) => out.push({ key: `pcs${i}`, label: `Set ${i + 1}`, group: 'Program change of each percussion set', section: 'pc', offset: F.MAP.sets + i, ...number }));
  out.push(...masterParams('Master', D.SETUP));
  return out;
}
