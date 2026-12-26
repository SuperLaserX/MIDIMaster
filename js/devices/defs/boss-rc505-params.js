// Boss RC-505: every setting of a memory and of the setup with the texts of its display (boss-rc505-data.js, from its own OS 2.01).
import * as D from './boss-rc505-data.js';
import * as F from './boss-rc505-files.js';
import { nice, seconds, measures } from './boss-rc-text.js';
export { nice };

const { get, put } = F, upTo = (n) => Array.from({ length: n }, (_, i) => i);
const list = (n) => D.LISTS[n - 1].split('|');
const AMOUNT = new Set([2, 3, 10, 35, 36, 37, 40, 43, 44, 46, 52]), NOTES = ['1/32', '1/16', '1/8T', '1/16.', '1/8', '1/4T', '1/8.', '1/4', '1/2T', '1/4.', '1/2'];
const ms = (v) => (v > 1000 ? NOTES[v - 1001] : `${v} ms`);
export const SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
/** Limits and texts of a value: [tag, lowest, highest, first, list of texts]. */
export function shape(s, lo = s.lo, hi = s.hi) {
  if (/^(Dly|PanDly|Rll)Tim$/.test(s.tag)) return { min: lo, max: hi, format: ms };
  if (s.tag === 'Tmp' || s.tag === 'RecTmp') return { min: lo, max: hi, format: (v) => (v / 10).toFixed(1) };
  if (!s.list) return { min: lo, max: hi };
  const t = list(s.list); if (s.list === 1) return SWITCH;
  if (AMOUNT.has(s.list)) return { min: lo, max: hi, format: (v) => t[v - lo] ?? String(v) };
  return { options: t.map((x, i) => [lo + i, nice(x)]), control: 'list' };
}
const key = (group, tag) => `${group}.${tag}`.toLowerCase();
const at = (s) => ({ size: s.size, offset: s.at });
function param(group, tag, label, card, section, more = {}, t = F.MEM) { const s = F.slot(`${group}.${tag}`, t); return { key: key(group, tag), label, group: card, section, ...at(s), ...shape(s), ...more }; }
const chooser = (values) => ({ options: values.map((x, i) => [i, x]), control: 'list' });
const bits = (group, tag, labels, card, section, help) => labels.map((label, i) => ({ key: `${key(group, tag)}.${i + 1}`, label, group: card, section, ...at(F.slot(`${group}.${tag}`)), shift: i, bits: 1, ...SWITCH, ...(help ? { help } : {}) }));

// ---------------------------------------------------------------- measures of a track
const BEATS = ['1/16', '1/8', '1/4', '1/4.', '1/2', '1/2.'], SHOWN = 200;
const measureText = (v) => (v === -7 ? 'Auto' : v === -6 ? 'Free' : v <= 0 ? BEATS[v + 5] : measures(v));
/** The value the unit shows: -7 AUTO, -6 FREE, -5 to 0 a part of a measure, else the measures. */
export function measureOf(d, t) { const v = (x) => get(d, `TRACK${t}.${x}`), b = v('MeasBtLp'); return b ? Math.min(b, 6) - 6 : v('MeasLen') || (v('MeasMod') === 1 ? -6 : -7); }
export function setMeasure(d, t, v) { const p = (x, n) => put(d, `TRACK${t}.${x}`, n); p('MeasMod', v === -7 ? 0 : v === -6 ? 1 : 2); p('MeasLen', v <= -6 ? 0 : Math.max(1, v)); p('MeasBtLp', v > -6 && v <= 0 ? v + 6 : 0); }
const measureList = (now) => { const l = upTo(SHOWN + 8).map((i) => i - 7); if (now > SHOWN) l.push(now); return l.map((v) => [v, measureText(v)]); };
const hasLoop = (d, t) => get(d, `TRACK${t}.WavLen`) > 0;

function trackParams(t) {
  const g = `TRACK${t}`, card = `Track ${t}`, p = (tag, label, more) => param(g, tag, label, card, 'tracks', more);
  return [
    p('PlyLvl', 'Level'), p('Pan', 'Pan'), p('Rev', 'Reverse'), p('One', '1Shot', { help: 'Plays once and stops; no overdub' }), p('TrkFx', 'Track FX'), p('PlyMod', 'Play mode', { help: 'Single: the other Single tracks stop when this one starts' }), p('StrtMod', 'Start'), p('StpMod', 'Stop'),
    { key: `${g}.measure`.toLowerCase(), label: 'Measure', group: card, section: 'tracks', control: 'list', options: measureList(0), get: (d) => measureOf(d, t), set: (d, v) => setMeasure(d, t, v), help: 'The length of the track. With a loop on the track it belongs to the loop',
      dynamic: (d) => ({ readOnly: hasLoop(d, t), options: measureList(measureOf(d, t)) }) },
    p('LpSync', 'Loop sync'), p('TmpSync', 'Tempo sync'),
    { key: `${g}.loop`.toLowerCase(), label: 'Loop', group: card, section: 'tracks', readOnly: true, min: 0, max: 0x20000000, get: (d) => (hasLoop(d, t) ? get(d, `${g}.WavLen`) : 0), set() {}, format: (v) => (v ? seconds(v) : 'None'), help: 'Its length. Loops are on the Loops page' },
    p('RecTmp', 'Loop tempo', { readOnly: true, help: 'The tempo the loop was recorded at', dynamic: (d) => ({ hidden: !hasLoop(d, t) }) }),
  ];
}

// ---------------------------------------------------------------- effects
const FX_TAG = { FILTER: 'Fil', PHASER: 'Ph', FLANGER: 'Fl', SYNTH: 'Syn', 'LO-FI': 'LoFi', 'RING MODULATOR': 'Rm', 'GUITAR TO BASS': 'GToB', 'SLOW GEAR': 'Sg', TRANSPOSE: 'Trans', 'PITCH BEND': 'Pb', ROBOT: 'Robo', 'VOCAL DIST': 'Dist', VOCODER: 'Voco', DYNAMICS: 'Dynm', EQ: 'Eq', ISOLATOR: 'Iso', OCTAVE: 'Oct', PAN: 'Pan', TREMOLO: 'Tr', SLICER: 'Sl', DELAY: 'Dly', 'PANNING DELAY': 'PanDly', 'TAPE ECHO': 'Ech', 'GRANULAR DELAY': 'Gra', ROLL: 'Rll', CHORUS: 'Cho', REVERB: 'Rev' };
const BEAT_TAG = { 'BEAT REPEAT': 'Rep', 'BEAT SHIFT': 'Shft', 'BEAT SCATTER': 'Scat', 'VINYL FLICK': 'Flick' };
const LABEL = { StepRate: 'Step rate', 'E.Level': 'Effect level', 'D.Level': 'Direct level', BitDepth: 'Bit depth', SampleRate: 'Sample rate', RiseTime: 'Rise time', Trans: 'Semitones', Dist: 'Distortion', ModSens: 'Mod sens', 'Low-Mid': 'Low-mid', 'High-Mid': 'High-mid', BandLevel: 'Band level', 'Oct.Level': 'Octave level', RepeatRate: 'Repeat rate', EchoLevel: 'Echo level' };
const BEAT_LABEL = { RepTyp: 'Type', RepLen: 'Length', ShftTyp: 'Type', ShftShft: 'Shift', ScatTyp: 'Type', ScatLen: 'Length', Flick: 'Flick' };
/** The effect of a setting: the longest beginning that fits (PanDlyTim is no Pan). */
const owner = (tag, map) => Object.entries(map).filter(([, x]) => tag.startsWith(x)).sort((a, b) => b[1].length - a[1].length)[0][0];
const OWNER = { ...Object.fromEntries(D.KINDS.FX.map(([tag]) => [tag, owner(tag, FX_TAG)])), ...Object.fromEntries(D.KINDS.BEAT_FX.map(([tag]) => [tag, owner(tag, BEAT_TAG)])) };
const typeKey = (fx, d, n) => `${fx}.${get(d, `${fx}.Mod`) ? 'Typ' : 'MltTyp'}${n}`;
/** The effect of part n (1-3: A, B, C) of INPUT_FX or TRACK_FX in the mode it is in. */
export const effectOf = (d, fx, n) => { const k = typeKey(fx, d, n); return list(F.slot(k).list)[get(d, k)]; };
export const typesOf = (fx, single, n) => list(F.slot(`${fx}.${single ? 'Typ' : 'MltTyp'}${n}`).list);
/** Does part n sound? */
export const isOn = (d, fx, n) => (get(d, `${fx}.Mod`) ? !!get(d, `${fx}.Sw`) && get(d, `${fx}.Sel`) === n - 1 : !!(get(d, `${fx}.MltSw`) >> (n - 1) & 1));
export const fxTag = (effect, tag) => `${FX_TAG[effect]}${tag}`;
function fxParams(fx, section) {
  const card = section === 'input' ? 'Input FX' : 'Track FX', single = (d) => !!get(d, `${fx}.Mod`), multi = bits(fx, 'MltSw', ['A on', 'B on', 'C on'], card, section);
  return [
    param(fx, 'Mod', 'Mode', card, section, { relayout: true, help: 'Single: one of A, B and C. Multi: all three at once, with fewer effects to choose from' }),
    param(fx, 'Sw', 'On', card, section, { ...SWITCH, dynamic: (d) => ({ hidden: !single(d) }) }),
    param(fx, 'Sel', 'Selected', card, section, { ...chooser(['A', 'B', 'C']), dynamic: (d) => ({ hidden: !single(d) }) }),
    ...multi.map((p) => ({ ...p, dynamic: (d) => ({ hidden: single(d) }) })),
    param(fx, 'MltMod', 'Multi connection', card, section, { ...chooser(['Normal', 'Alternative']), help: 'How A, B and C are connected in Multi mode. The RC-505 does not show this setting', dynamic: (d) => ({ hidden: single(d) }) }),
    ...upTo(3).flatMap((i) => {
      const n = i + 1, part = `${card} ${'ABC'[i]}`, own = (group, tag, label) => param(group, tag, label, part, section, { dynamic: (d) => ({ hidden: effectOf(d, fx, n) !== OWNER[tag] }) });
      return [
        param(fx, `Typ${n}`, 'Effect', part, section, { relayout: true, dynamic: (d) => ({ hidden: !single(d) }) }),
        param(fx, `MltTyp${n}`, 'Effect', part, section, { relayout: true, dynamic: (d) => ({ hidden: single(d) }) }),
        ...D.KINDS.FX.map(([tag]) => own(`${fx}${n}`, tag, LABEL[D.FX_NAMES[tag][1]] ?? D.FX_NAMES[tag][1])),
        ...(section === 'track' ? D.KINDS.BEAT_FX.map(([tag]) => own(`BEAT_FX${n}`, tag, BEAT_LABEL[tag])) : []),
      ];
    }),
  ];
}

// ---------------------------------------------------------------- assigns
const TARGETS = list(F.slot('ASSIGN1.Tgt').list);
/** What the target of assign n takes: limits and texts; null for a target without a value. */
export function targetShape(d, n) {
  const x = get(d, `ASSIGN${n}.Tgt`), t = D.TARGETS[x]; if (t === undefined) return { min: 0, max: 127 };
  if (t === -2) return { options: patterns(d), control: 'list' };
  if (typeof t === 'number') { const s = F.MEM.slots[t]; return s.tag === 'Sw' && s.group === 'RHYTHM' ? RHYTHM_SW : shape(s); }
  return t[1] ? shape({ tag: '', list: t[2] }, t[0], t[1]) : null;
}
const PLAIN = { options: undefined, format: undefined, control: undefined };
function assignParams(n) {
  const g = `ASSIGN${n}`, card = 'Assigns', p = (tag, label, more) => param(g, tag, label, card, 'assigns', more);
  const end = (d) => { const s = targetShape(d, n); return s ? { ...PLAIN, ...(s.options ? { min: s.options[0][0], max: s.options.at(-1)[0] } : {}), ...s } : { hidden: true }; };
  return [
    p('Sw', 'On'), p('Src', 'Source'), p('SrcMod', 'Mode'),
    p('Tgt', 'Target', { relayout: true, set: (d, v) => { if (get(d, `${g}.Tgt`) === v) return; put(d, `${g}.Tgt`, v); const s = targetShape(d, n); put(d, `${g}.TgtMin`, !s ? 0 : s.options ? s.options[0][0] : s.min); put(d, `${g}.TgtMax`, !s ? 0 : s.options ? s.options.at(-1)[0] : s.max); } }),
    p('TgtMin', 'Minimum', { dynamic: end }), p('TgtMax', 'Maximum', { dynamic: end }),
  ];
}
export const targetName = (d, n) => nice(TARGETS[get(d, `ASSIGN${n}.Tgt`)]);

// ---------------------------------------------------------------- the rest of a memory
const RHYTHM_SW = chooser(['Off', 'Standby', 'On']);
const patterns = (d) => D.PATTERNS[get(d, 'RHYTHM.Bt')].split('|').map((x, i) => [i, x]);
const TRACK_LABELS = upTo(5).map((i) => `Track ${i + 1}`);
export const MEMORY_PARAMS = [
  ...upTo(5).flatMap((i) => trackParams(i + 1)),
  param('RHYTHM', 'Sw', 'Rhythm', 'Rhythm', 'rhythm', { ...RHYTHM_SW, help: 'Standby: starts with the loops' }), param('RHYTHM', 'Lvl', 'Level', 'Rhythm', 'rhythm'),
  param('RHYTHM', 'Bt', 'Beat', 'Rhythm', 'rhythm', { relayout: true, help: 'Fixed on the RC-505 once a track is recorded', set: (d, v) => { put(d, 'RHYTHM.Bt', v); if (get(d, 'RHYTHM.Ptn') >= patterns(d).length) put(d, 'RHYTHM.Ptn', 0); } }),
  param('RHYTHM', 'Ptn', 'Pattern', 'Rhythm', 'rhythm', { control: 'list', options: upTo(58).map((i) => [i, `Pattern ${i + 1}`]), dynamic: (d) => ({ options: patterns(d) }) }),
  param('RHYTHM', 'LineOut', 'Line out', 'Rhythm', 'rhythm', { help: 'Off: the rhythm is in the phones only' }), param('RHYTHM', 'RecCnt', 'Count-in, recording', 'Rhythm', 'rhythm'), param('RHYTHM', 'PlyCnt', 'Count-in, playing', 'Rhythm', 'rhythm'), param('RHYTHM', 'Stp', 'Stop', 'Rhythm', 'rhythm'),
  param('MASTER', 'Tmp', 'Tempo', 'Master', 'master'), param('MASTER', 'Lvl', 'Level', 'Master', 'master', { help: 'The level of the memory' }), param('MASTER', 'Cs', 'Compressor', 'Master', 'master'), param('MASTER', 'Rv', 'Reverb', 'Master', 'master'),
  param('MASTER', 'PhOut', 'Phones out', 'Phones', 'master', { help: 'Monitor: the tracks chosen here are in the phones only' }), ...bits('MASTER', 'PhOutTr', TRACK_LABELS, 'Phones', 'master'),
  param('REC_OPTION', 'DubMod', 'Dub mode', 'Recording', 'master'), param('REC_OPTION', 'RecAct', 'Record button', 'Recording', 'master', { help: 'What follows a recording' }), param('REC_OPTION', 'RecQtz', 'Quantize', 'Recording', 'master'),
  param('PLAY_OPTION', 'SinglePlyChg', 'Single track change', 'Playing', 'master'), param('PLAY_OPTION', 'LpQtz', 'Loop quantize', 'Playing', 'master'),
  { key: 'play_option.length', label: 'Loop length', group: 'Playing', section: 'master', control: 'list', options: [[0, 'Auto'], ...upTo(SHOWN).map((i) => [i + 1, measureText(i + 1)])], get: (d) => (get(d, 'PLAY_OPTION.LpMod') ? get(d, 'PLAY_OPTION.LpLen') : 0), set: (d, v) => { put(d, 'PLAY_OPTION.LpMod', v ? 1 : 0); put(d, 'PLAY_OPTION.LpLen', v); },
    help: 'Auto: the longest track', dynamic: (d) => { const v = get(d, 'PLAY_OPTION.LpLen'); return v > SHOWN ? { options: [[0, 'Auto'], ...upTo(SHOWN).map((i) => [i + 1, measureText(i + 1)]), [v, measureText(v)]] } : {}; } },
  param('PLAY_OPTION', 'FadeTim', 'Fade time', 'Playing', 'master', { format: (v) => measureText(v), options: undefined, control: 'knob', min: 1, max: 64 }), param('PLAY_OPTION', 'TgtTr', 'Target track', 'Playing', 'master', { ...chooser(TRACK_LABELS), help: 'The track that the TGT TR functions of the assigns control' }),
  ...bits('PLAY_OPTION', 'AllStrt', TRACK_LABELS, 'All start', 'master', 'Starts with the ALL START/STOP button'), ...bits('PLAY_OPTION', 'AllStp', TRACK_LABELS, 'All stop', 'master', 'Stops with the ALL START/STOP button'),
  ...fxParams('INPUT_FX', 'input'), ...fxParams('TRACK_FX', 'track'),
  ...upTo(16).flatMap((i) => assignParams(i + 1)),
];

// ---------------------------------------------------------------- the setup
let names = [];
export const setNames = (l) => { names = l ?? []; };
export const memoryText = (k) => `${String(k + 1).padStart(2, '0')} ${names[k] ?? ''}`.trim();
export const memoryList = () => upTo(F.MEMORIES).map((k) => [k, memoryText(k)]);
const sys = (group, tag, label, card, more) => param(group, tag, label, card, undefined, more, F.SYS);
export const SYSTEM_PARAMS = [
  sys('SETUP', 'MemNum', 'Memory in use', 'General', { control: 'list', options: upTo(F.MEMORIES).map((k) => [k, String(k + 1).padStart(2, '0')]), dynamic: () => ({ options: memoryList(), readOnly: true }), help: 'The memory that was selected last. Choose another on the RC-505, or with Load on the unit' }),
  sys('SETUP', 'LcdContrast', 'Contrast', 'General', { format: (v) => String(v + 1) }), sys('SETUP', 'DispMod', 'Display', 'General'), sys('SETUP', 'IndMod', 'Loop indicator', 'General'), sys('SETUP', 'AutoOff', 'Auto off', 'General', { help: 'Switches itself off after 10 hours without use' }),
  sys('SETUP', 'AllClr', 'All clear', 'General', { help: 'Clear all tracks at once with the buttons' }), sys('SETUP', 'QuickClr', 'Quick clear', 'General', { help: 'Clear a track by holding its stop button' }), sys('SETUP', 'KnobMod', 'FX knobs', 'General', { help: 'Hook: a knob works once it passes the stored value' }),
  sys('INPUT_OUTPUT', 'InSrc', 'Input', 'Inputs and outputs'), sys('SETUP', 'PhantomPwr', 'Phantom power', 'Inputs and outputs', { help: '48 V for condenser microphones' }), sys('INPUT_OUTPUT', 'InNsThrs', 'Noise suppressor', 'Inputs and outputs'), sys('INPUT_OUTPUT', 'InLineOut', 'Input to line out', 'Inputs and outputs'),
  sys('INPUT_OUTPUT', 'LineOutLvl', 'Line out level', 'Inputs and outputs'), sys('INPUT_OUTPUT', 'OutLvlSel', 'Output knob', 'Inputs and outputs', { help: 'What the OUTPUT LEVEL knob controls' }),
  sys('USB', 'Mod', 'USB mode', 'USB', { help: 'Storage: the drive with the memories. Audio/MIDI: sound and MIDI' }), sys('USB', 'AuRouting', 'Audio routing', 'USB', { help: 'Where the sound from the computer goes' }), sys('USB', 'InLvl', 'Input level', 'USB'), sys('USB', 'OutLvl', 'Output level', 'USB'),
  sys('MIDI', 'RxCh', 'Receive channel', 'MIDI'), sys('MIDI', 'Omni', 'Omni', 'MIDI', { help: 'Receives on all channels' }), sys('MIDI', 'TxCh', 'Send channel', 'MIDI'), sys('MIDI', 'Sync', 'Sync', 'MIDI'), sys('MIDI', 'InSel', 'MIDI input', 'MIDI'), sys('MIDI', 'PcOut', 'Send program changes', 'MIDI'),
];
