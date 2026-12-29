// Technics SX-WSA1 / WSA1R: every setting with the texts of the unit's display (docs/devices/technics-wsa1.md).
//   sound 713 bytes: common 0-216, tones 217 + 81 t, modelling 541 + 43 t. Kit 408 bytes, drum sound of a key 150 bytes.
//   The dump of the system has a combination in it (parts, effects): DUMP_PARAMS and COMBI_PARAMS come from one table.
import * as D from './technics-wsa1-data.js';

const list = (names, from = 0) => names.map((n, i) => [i + from, n]);
const OFF_ON = [[0, 'Off'], [1, 'On']];
const sign = (v) => (v > 0 ? `+${v}` : `${v}`);
const NO_PAGE = 'The display of the unit has no page for this value.';
const num = (key, label, offset, max, more = {}) => ({ key, label, offset, min: 0, max, ...more });
const pm = (key, label, offset, by = 50, more = {}) => ({ key, label, offset, signed: true, min: -by, max: by === 128 ? 127 : by, format: sign, ...more });
const pick = (key, label, offset, options, more = {}) => ({ key, label, offset, options, ...more });
const raw = (key, label, offset, more = {}) => num(key, label, offset, 255, { input: 'number', help: NO_PAGE, ...more });
const note = (key, label, offset, more = {}) => num(key, label, offset, 127, { format: noteName, control: 'list', ...more });
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Middle C (60) is C3 on the unit. */
export const noteName = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
export const panText = (v) => (v === 64 ? 'Center' : v > 127 ? 'Random' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const pan = (key, label, offset, more = {}) => num(key, label, offset, 128, { format: panText, dynamic: (d) => (d[offset] > 127 ? {} : { max: 127 }), help: 'Random can be set on the unit only.', ...more });
/** A list that also shows a value outside it. */
const open = (p) => ({ ...p, dynamic: (d, ctx) => { const o = p.dynamic?.(d, ctx) ?? {}, opts = o.options ?? p.options, v = (d[p.offset] >> (p.shift ?? 0)) & ((2 ** (p.bits ?? 8)) - 1); return opts.some(([x]) => x === v) ? o : { ...o, options: [...opts, [v, `Value ${v}`]] }; } });
const pickOpen = (...a) => open(pick(...a));

// ------------------------------------------------------------------ effects
const T = D.TEXT, table = (t, from = 0) => ({ options: t.map((x, i) => [i + from, x]), control: 'knob' });
const GAIN = (v) => `${v > 24 ? '+' : ''}${((v - 24) / 2).toFixed(1)} dB`;
const CENTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 800, 900, 1000, 1100, 1200];
export const KIND = {
  n: { min: 0, max: 99 }, p: { min: 0, max: 180, format: (v) => `${v}°` }, r: { min: -99, max: 99, signed: true, format: sign }, m: { min: 0, max: 200, format: (v) => `${v} ms` },
  h: { min: 0, max: 24, format: (v) => `${v - 24} dB` }, i: { min: -36, max: 36, signed: true, format: (v) => sign(Math.sign(v) * CENTS[Math.abs(v)]) },
  a2: { min: 0, max: 99, format: (v) => `${((v + 1) / 5).toFixed(1)} s` }, a1: { min: 0, max: 99, format: (v) => `${((v + 1) / 100).toFixed(2)} s` },
  s: table(T.s), g: table(T.g), c: table(T.c), v: table(T.v), u: table(T.u), z: table(T.z), t: table(T.t, 15),
  w: { options: list(['Sine', 'Triangle', 'Square']) }, o: { options: list(['Wide', 'Middle', 'Narrow']) }, x: { options: list(['Slow', 'Fast']) },
};
const WORD = { size: 2, littleEndian: true };
/** The settings of an effect type: [{ label, at (byte in the block), len, move (the dynamic controller can move it), ...how it reads }]. */
function layoutOf(type) {
  const out = []; let at = 1;
  for (const t of D.FX[type]?.[1].split(' ; ') ?? []) {
    const move = t[0] === '*', [label, k] = t.slice(move ? 1 : 0).split(':');
    if (k === 'q') {
      const b = D.FX[type][1].includes('2:q') ? `Band ${label} ` : 'Band ';
      out.push({ label: `${b}Fc`, at, len: 2, ...WORD, shift: 6, bits: 5, options: T.f.slice(1).map((x, i) => [i + 1, x]), control: 'knob' }, { label: `${b}Q`, at, len: 2, ...WORD, shift: 11, bits: 5, options: list(T.q), control: 'knob' }, { label: `${b}gain`, at, len: 2, ...WORD, shift: 0, bits: 6, min: 0, max: 48, format: GAIN });
      at += 2; continue;
    }
    if (k === 'e') { out.push({ label, move, at, len: 2, ...WORD, shift: 6, bits: 5, options: T.f.slice(1).map((x, i) => [i + 1, x]), control: 'knob' }); at += 2; continue; }
    if (k[0] === 'd') { out.push({ label, move, at, len: 2, ...WORD, min: 0, max: Number(k.slice(1)), format: (v) => `${v} ms` }); at += 2; continue; }
    out.push({ label, move, at, len: 1, ...KIND[k] }); at += 1;
  }
  return out;
}
export const LAYOUTS = Object.fromEntries(Object.keys(D.FX).map((t) => [t, layoutOf(Number(t))]));
const REVERBS = [20, 21, 22, 23, 24, 25, 26, 27], OTHERS = Object.keys(D.FX).map(Number).filter((t) => !REVERBS.includes(t));
const typeList = (ids) => [[0, 'No operation'], ...ids.map((t) => [t, D.FX[t][0]])], SLOTS = 19;
/** One effect block: type, its settings (only those of the type), its equalizer, the way to the reverb, the dynamic controller. */
function effect(which, at, group, more = {}) {
  const rev = which === 'rev', name = { eff1: 'Effect 1', eff2: 'Effect 2', rev: 'Reverb' }[which], dynAt = at + (rev ? 21 : 22), out = [];
  out.push(open(pick(`${which}Type`, 'Type', at, typeList(rev ? [...REVERBS, ...OTHERS] : OTHERS), { group, reads: [at, rev ? 22 : 23], ...more, help: 'The unit loads its own start values for the new type.' })));
  for (let i = 0; i < SLOTS; i++) out.push({
    key: `${which}P${i + 1}`, label: `Setting ${i + 1}`, group, offset: at + 1 + i, min: 0, max: 255, slot: true, ...more,
    dynamic: (d) => { const s = LAYOUTS[d[at]]?.[i]; if (!s) return { hidden: true }; const { at: o, len, move, ...how } = s; return { offset: at + o, size: len, ...how }; },
  });
  if (which !== 'eff2') for (const [k, o, label] of [['Low', 17, 'low'], ['High', 19, 'high']]) out.push(
    { key: `${which}Eq${k}F`, label: `EQ ${label} frequency`, group, offset: at + o, ...WORD, shift: 6, bits: 10, options: list(T.f).slice(k === 'Low' ? 0 : 8, k === 'Low' ? 23 : 27), control: 'knob', ...more },
    { key: `${which}Eq${k}G`, label: `EQ ${label} gain`, group, offset: at + o, ...WORD, shift: 0, bits: 6, min: 0, max: 48, format: GAIN, ...more });
  if (!rev) out.push(num(`${which}ToRev`, 'To reverb', at + 21, 99, { group, ...more }));
  out.push({ ...pick(`${which}Dyn`, 'Dynamic controller moves', dynAt, [[255, 'Off']], { group, ...more, help: `The setting of ${name} that the controller function "${{ eff1: 'EFF1', eff2: 'EFF2', rev: 'REV' }[which]} DYNAMIC" moves.` }),
    dynamic: (d) => { const l = LAYOUTS[d[at]] ?? [], o = [[255, 'Off'], ...l.flatMap((s, i) => (s.move ? [[i, s.label]] : []))]; return { options: o.some(([v]) => v === d[dynAt]) ? o : [...o, [d[dynAt], l[d[dynAt]]?.label ?? `Item ${d[dynAt]}`]] }; } });
  return out;
}
const EFFECT_OUT = [[0, 'Off'], [1, 'Main'], [2, 'Sub 1'], [3, 'Sub 2'], [4, 'Sub 3']], ALGORITHM = [[0, 'Parallel'], [1, 'Serial']];
const effectsAt = (o, more = {}) => ({ eff1: effect('eff1', o[0], 'Effect 1', more), eff2: effect('eff2', o[1], 'Effect 2', more), rev: effect('rev', o[2], 'Reverb', more) });

// ------------------------------------------------------------------ the sound: common
const CTRL_TONE = [[0, 'Off'], [1, 'On'], [3, 'Inverted'], [2, 'Value 2']];
const FUNCTIONS = [[0, 'None'], ...D.FUNCTIONS];
/** One line of a controller: what it moves, how far, and for which tones. from: 0 for a sound, -3 for a kit. */
function line(key, label, at, group, more = {}) {
  return [
    { key: `${key}Fn`, label, group, offset: at + 1, options: FUNCTIONS, get: (d) => (d[at + 1] > 128 ? d[at + 1] : 0), set: (d, v) => { d[at + 1] = v || 128; }, lineStart: true, ...more },
    num(`${key}Depth`, `${label} depth`, at + 2, 127, { group, ...more }),
    ...[0, 1, 2, 3].map((t) => pick(`${key}Tone${t + 1}`, `${label} tone ${t + 1}`, at, CTRL_TONE, { group, shift: 2 * t, bits: 2, ...more })),
  ];
}
function controllers(o, tones, more) {
  const cut = (l) => l.filter((p) => !/Tone[34]$/.test(p.key) || tones === 4), out = [];
  const add = (key, label, at, group) => out.push(...cut(line(key, label, at + o, group, more)));
  add('bend', 'Pitch bend', 20, 'Pitch bend and pedal');
  add('mod1a', 'Function 1', 23, 'Modulation 1'); add('mod1b', 'Function 2', 26, 'Modulation 1'); add('mod2a', 'Function 1', 29, 'Modulation 2'); add('mod2b', 'Function 2', 32, 'Modulation 2');
  add('ped1', 'Pedal 1', 37, 'Pitch bend and pedal'); add('ped2', 'Pedal 2', 40, 'Pitch bend and pedal'); add('at1', 'After touch 1', 43, 'Pitch bend and pedal'); add('at2', 'After touch 2', 46, 'Pitch bend and pedal');
  for (let n = 1; n < 7; n++) { add(`set${n}y`, 'Function Y', 43 + 6 * n, `Real time set ${n}`); add(`set${n}x`, 'Function X', 46 + 6 * n, `Real time set ${n}`); }
  return out;
}
const LFO_KINDS = [['pitch', 'Pitch', 87], ['amp', 'Amplitude', 103], ['filter', 'Filter', 119]], SECOND = { section: 'control' };
const COMMON = [
  ...[0, 1, 2, 3].flatMap((t) => [
    pick(`tone${t + 1}On`, `Tone ${t + 1}`, 17, OFF_ON, { shift: 2 * t, bits: 1, group: 'Tones', control: 'switch', section: 'common' }),
    pick(`tone${t + 1}Trig`, `Tone ${t + 1} starts at`, 18, list(['Key on', 'Key off', 'Legato', 'Non legato']), { shift: 2 * t, bits: 2, group: 'Tones', section: 'common' }),
  ]),
  open(pick('scaling', 'Key scaling', 19, D.SCALES, { group: 'Pitch', section: 'common' })),
  num('octave', 'Octave shift', 85, 10, { min: 6, format: (v) => sign(v - 8), group: 'Pitch', section: 'common' }),
  pick('setDefault', 'Real time controller set', 35, list(['1', '2', '3', '4', '5', '6']), { group: 'Pitch', section: 'common', help: 'The set (1 to 6) of the real time controller when the sound is selected.' }),
  pick('creatorDefault', 'Real time creator set', 36, list(['1', '2', '3', '4', '5', '6']), { group: 'Pitch', section: 'common', help: 'The set (1 to 6) of the real time creator when the sound is selected.' }),
  raw('raw16', 'Byte 16', 16, { group: 'Not on the display', section: 'common' }), raw('raw86', 'Byte 86', 86, { group: 'Not on the display', section: 'common' }),
];
const LFOS = LFO_KINDS.flatMap(([k, name, at]) => [0, 1, 2, 3].flatMap((i) => {
  const o = at + 4 * i, g = `${name} LFO ${i + 1}`, m = { group: g, section: `lfo${k}` }, key = `${k}Lfo${i + 1}`;
  return [pick(`${key}Wave`, 'Waveform', o + 3, list(['Sine', 'Triangle', 'Square', 'Saw']), { shift: 6, bits: 2, ...m }), num(`${key}Depth`, 'Depth', o, 127, m), num(`${key}Speed`, 'Speed', o + 1, 127, m),
    num(`${key}Delay`, 'Delay', o + 3, 30, { shift: 0, bits: 6, ...m }), num(`${key}Touch`, 'Touch', o + 2, 50, { shift: 0, bits: 7, ...m }), pick(`${key}Sync`, 'Key sync', o + 2, OFF_ON, { shift: 7, bits: 1, control: 'switch', ...m })];
}));
const DIGITAL = ['Celeste 1', 'Celeste 2', 'Chorus 1', 'Chorus 2', 'Ensemble 1', 'Ensemble 2', 'Tremolo', 'Organ Tremolo', 'Single Delay', 'Repeat Delay', 'Solo Effect 1', 'Solo Effect 2'];
const n50 = { min: 0, max: 50 }, n30 = { min: 0, max: 30 }, s50 = { signed: true, min: -50, max: 50, format: sign }, BALANCE = { min: 0, max: 100 };
const CEL = [['Depth', n50], ['Speed', n50], ['Detune', s50], ['Delay', n50], ['Balance', BALANCE]], ENS = [['Depth 1', n50], ['Speed 1', n50], ['Depth 2', n50], ['Speed 2', n50], ['Detune', s50], ['Delay', n50]], SOLO = [['Distortion', { options: OFF_ON }], ['Touch depth', n50], ['Depth', n50]];
const DIG = [CEL, CEL, CEL, CEL, ENS, ENS, [['Depth', n50], ['Speed', n50], ['Waveform', { options: list(['Sine', 'Triangle', 'Square', 'Saw']) }], ['Balance', BALANCE]], ENS.slice(0, 4),
  [['Delay', n50], ['Detune', s50], ['Key shift', { ...s50, min: -24, max: 24 }], ['Balance', BALANCE]], [['Speed', n30], ['Decay', n30], ['Sustain', n30], ['Release', n30]], SOLO, SOLO];
const DIGITALS = [
  pick('digOn', 'Digital effect', 208, OFF_ON, { shift: 7, bits: 1, control: 'switch' }), open(pick('digType', 'Type', 208, list(DIGITAL), { shift: 0, bits: 6, reads: [208, 9], help: 'The unit loads its own start values for the new type.' })), pick('digStereo', 'Stereo', 208, OFF_ON, { shift: 6, bits: 1, control: 'switch' }),
  ...[0, 1, 2, 3, 4, 5].map((i) => ({ key: `digP${i + 1}`, label: `Setting ${i + 1}`, offset: 209 + i, min: 0, max: 255, slot: true, dynamic: (d) => { const s = DIG[d[208] & 63]?.[i]; return s ? { label: s[0], ...s[1] } : { hidden: true }; } })),
  pm('digIntensity', 'Intensity', 215), pm('digReverb', 'Reverb depth', 216),
].map((p) => ({ ...p, group: 'Digital effect', section: 'effects' }));
/** Direct outs, effect sends and where they go; o: 0 for a sound, the shift for a kit. */
const routing = (o, sound, more) => [
  ...(sound ? [pick('outMain', 'Direct main out', 135, [[0, 'Off'], [1, 'Main'], [5, 'Effect 2']], { shift: 0, bits: 4, help: '"Effect 2" sends the sound to effect 2. Only one of the two outputs can do this.' }), pick('outSub', 'Direct sub out', 135, [[0, 'Off'], [2, 'Sub 1'], [3, 'Sub 2'], [4, 'Sub 3'], [5, 'Effect 2']], { shift: 4, bits: 4, help: '"Effect 2" sends the sound to effect 2.' }), num('sendEff1', 'Effect 1 send', 136, 127), num('sendRev', 'Reverb send', 137, 127)].map(open) : []),
  open(pick('algorithm', 'Algorithm', 139 + o, ALGORITHM)), open(pick('outEff1', 'Effect 1 out', 138 + o, EFFECT_OUT, { shift: 0, bits: 4 })), open(pick('outEff2', 'Effect 2 out', 138 + o, EFFECT_OUT, { shift: 4, bits: 4 })),
].map((p) => ({ group: 'Sends and outputs', ...more, ...p, ...(p.options ? {} : { dynamic: undefined }) }));

// ------------------------------------------------------------------ the sound: a tone and its modelling
const RESO = ['Original', 'String', 'Cylinder', 'Cone', 'Flare', 'Plate low', 'Plate high', 'Membrane low', 'Membrane high', 'Through',
  ...['mellow', 'mute', 'bright', 'move', 'random', 'octave', 'harmonic', 'metal'].map((x) => `String ${x}`), ...['bottle', 'mellow', 'mute', 'bright', 'move', 'random', 'octave'].map((x) => `Cylinder ${x}`), ...['soft', 'mellow', 'mute', 'bright', 'move', 'random', 'octave'].map((x) => `Cone ${x}`), ...['mellow', 'mute', 'bright', 'move', 'random', 'octave'].map((x) => `Flare ${x}`),
  ...['wood', 'metal', 'mute', 'bright', 'move', 'random'].flatMap((x) => [`Plate ${x} low`, `Plate ${x} high`]), ...['small', 'large', 'mute', 'slap', 'move', 'random'].flatMap((x) => [`Membrane ${x} low`, `Membrane ${x} high`]), 'Special 1', 'Special 2'];
const paired = (v) => (v >= 5 && v <= 8) || (v >= 38 && v <= 61);
/** What the unit takes over MIDI: a plate or membrane works on a pair of tones; the first five and "four tones" are set on the unit. */
const RESONATORS = [...RESO.keys()].filter((v) => v < 5 || v > 8).filter((v) => !paired(v)).map((v) => [v, RESO[v]]).concat([...RESO.keys()].filter(paired).map((v) => [v | 64, `${RESO[v]} (pair)`]));
const resoText = (v) => `${RESO[v & 63]}${v & 128 ? ' (four tones)' : v & 64 ? ' (pair)' : ''}`;
const MUTING = [...Array.from({ length: 51 }, (_, i) => i), ...Array.from({ length: 50 }, (_, i) => i + 206)].map((v) => [v, muteText(v)]);
function muteText(v) { return v < 128 ? `${v - 127}, scale off` : `${v - 255}, scale on`; }
const WAVES = D.WAVES.map(([v, n]) => [v, n]), drumWave = new Map(D.TEMPLATES);
const wave = (key, label, offset, more) => ({ ...pick(key, label, offset, WAVES, { size: 2, ...more }), dynamic: (d) => { const v = (d[offset] << 8) | d[offset + 1]; return WAVES.some(([x]) => x === v) ? {} : { options: [...WAVES, [v, `Waveform ${v}`]] }; } });
const RESO_DB = (m) => (m === 3 || m === 4 ? ['-12', '-6', '0', '+6', '+12', '+18'] : ['-6', '-3', '0', '+3', '+6', '+9']).map((x, i) => [i, `${x} dB`]);
const CUT = { options: D.CUTOFF.map((t, i) => [i, `${t.replace('K', ' k')}${/K/.test(t) ? '' : ' '}Hz`]), control: 'knob' };
const MODES = ['Through', 'LPF + EQ', 'HPF + EQ', 'LPF 24 dB', 'HPF 24 dB', 'BPF'], CURVES = [-3, -2, -1, 0, 1, 2, 3].map((v, i) => [i, sign(v)]);
/** The filter of a tone; o: the places of its bytes. */
function filter(k, d0, more, o) {
  const m = { group: 'Filter', ...more }, mode = (d) => d[d0 + o.mode] & 31, eq = (d) => [1, 2, 6, 7].includes(mode(d)), bp = (d) => mode(d) === 5, thru = (d) => !mode(d);
  return [
    open(pick(`${k}FMode`, 'Mode', d0 + o.mode, list(MODES), { shift: 0, bits: 5, ...m })),
    { key: `${k}Cutoff`, label: 'Cutoff', offset: d0 + o.cut, ...CUT, ...m, dynamic: (d) => ({ hidden: thru(d), label: bp(d) ? 'Low cutoff' : 'Cutoff' }) },
    { ...pick(`${k}Reso`, 'Resonance', d0 + o.cut + 1, RESO_DB(1), m), dynamic: (d) => ({ hidden: thru(d), label: bp(d) ? 'Low resonance' : 'Resonance', options: RESO_DB(mode(d)) }) },
    { key: `${k}EqF`, label: 'EQ frequency', offset: d0 + o.cut + 2, ...CUT, ...m, dynamic: (d) => ({ hidden: !eq(d) && !bp(d), label: bp(d) ? 'High cutoff' : 'EQ frequency' }) },
    { ...pick(`${k}EqG`, 'EQ gain', d0 + o.cut + 3, list(['Off', ...Array.from({ length: 13 }, (_, i) => `${sign(i - 6)} dB`)]), { shift: 0, bits: 7, control: 'knob', ...m }), dynamic: (d) => (bp(d) ? { label: 'High resonance', shift: 0, bits: 8, options: RESO_DB(1), control: undefined } : { hidden: !eq(d) }) },
    { ...pick(`${k}EqR`, 'EQ range', d0 + o.cut + 3, [[0, 'Low'], [1, 'High']], { shift: 7, bits: 1, ...m }), dynamic: (d) => ({ hidden: !eq(d) }) },
    num(`${k}FTouch`, 'Touch', d0 + o.touch, 50, m), pick(`${k}FCurve`, 'Touch curve', d0 + o.mode, CURVES, { shift: 5, bits: 3, ...m }),
  ];
}
/** The modelling block (43 bytes) at m0; drum: a drum sound has no muting key follow (its page shows none, the unit takes only 0). */
function modelling(k, m0, more, drum = false) {
  const g = (group) => ({ ...more, group }), out = [];
  for (let i = 0; i < 4; i++) { out.push(wave(`${k}Wave${i + 1}`, `Waveform ${i + 1}`, m0 + 3 + 2 * i, { ...g('Driver'), lineStart: true })); if (i < 3) out.push(num(`${k}Vel${i + 1}`, `Up to velocity`, m0 + i, 127, g('Driver'))); }
  out.push(
    { ...pick(`${k}Resonator`, 'Resonator', m0 + 11, RESONATORS, { ...g('Resonator'), reads: [m0, 43], help: 'The unit loads its own start values for the new resonator. Plates and membranes work on two tones.' }), dynamic: (d) => (RESONATORS.some(([v]) => v === d[m0 + 11]) ? {} : { options: [...RESONATORS, [d[m0 + 11], resoText(d[m0 + 11])]] }) },
    num(`${k}Position`, 'Position', m0 + 13, 250, { format: (v) => (v / 5).toFixed(1), ...g('Connection') }), num(`${k}PosDepth`, 'Position depth', m0 + 14, 127, { shift: 0, bits: 7, ...g('Connection') }), pick(`${k}PosMove`, 'Formant', m0 + 14, [[0, 'Fix'], [1, 'Move']], { shift: 7, bits: 1, help: 'Move: the formant follows the pitch. Fix: it stays where it is.', ...g('Connection') }),
    num(`${k}MoveWidth`, 'Movement width', m0 + 17, 50, g('Connection')), num(`${k}MoveSpeed`, 'Movement speed', m0 + 18, 50, { shift: 0, bits: 7, ...g('Connection') }), pick(`${k}MoveHold`, 'Sample and hold', m0 + 18, OFF_ON, { shift: 7, bits: 1, control: 'switch', ...g('Connection') }),
    pm(`${k}MoveTouch`, 'Movement touch', m0 + 16, 50, g('Connection')), num(`${k}Interaction`, 'Interaction gain', m0 + 19, 127, g('Connection')),
    pm(`${k}SubGain`, 'Sub resonator gain', m0 + 33, 100, g('Sub resonator')), pm(`${k}SubTouch`, 'Sub gain touch', m0 + 36, 50, g('Sub resonator')));
  for (const [q, name, a, b, c, e, f] of [['Main', 'Main resonator', 21, 23, 25, 29, 30], ['Sub', 'Sub resonator', 31, 34, 37, 41, 42]]) {
    const s = g(name); out.push(
      num(`${k}${q}Fit`, 'Fitting', m0 + a, 127, { shift: 0, bits: 7, ...s }), pick(`${k}${q}Mode`, 'Resonator mode', m0 + a, [[0, '0'], [1, '1']], { shift: 7, bits: 1, ...s }),
      { ...pick(`${k}${q}Mute`, 'Muting', m0 + a + 1, MUTING, { ...s, help: 'Over MIDI the unit takes -127 to -77 with the scale off and -49 to 0 with the scale on. Set the others on the unit.' }), dynamic: (d) => (MUTING.some(([v]) => v === d[m0 + a + 1]) ? {} : { options: [...MUTING, [d[m0 + a + 1], muteText(d[m0 + a + 1])]] }) },
      pm(`${k}${q}FitTouch`, 'Fitting touch', m0 + b, 50, s), pm(`${k}${q}MuteTouch`, 'Muting touch', m0 + b + 1, 50, s), pm(`${k}${q}Shift`, 'Key shift', m0 + e, 60, s), pm(`${k}${q}Detune`, 'Detune', m0 + f, 128, s),
      ...(drum ? [] : [note(`${k}${q}Center`, 'Muting key center', m0 + c, s), note(`${k}${q}Low`, 'Muting key low', m0 + c + 1, { keyRange: false, ...s }), note(`${k}${q}High`, 'Muting key high', m0 + c + 2, { keyRange: false, ...s }), pm(`${k}${q}Slope`, 'Muting key slope', m0 + c + 3, 50, s)]));
  }
  out.push(...[[12, 'Byte 12'], [15, 'Byte 15'], [20, 'Byte 20']].map(([o, l]) => raw(`${k}Raw${o}`, l, m0 + o, g('Not on the display'))));
  return out;
}
const LFO_LINK = [0, 2, 3, 6, 7, 10, 11, 14, 15].map((v) => [v, v ? `LFO ${(v >> 2) + 1}${v & 1 ? ', inverted' : ''}` : 'Off']);
/** An envelope with levels: attack, decay 1, decay 2, release and the levels between them. */
const env = (k, at, names, m) => names.map(([key, label, off, signed]) => (signed ? pm(`${k}${key}`, label, at + off, 50, m) : num(`${k}${key}`, label, at + off, 100, m)));
function tone(t) {
  const o = 217 + 81 * t, k = `t${t + 1}`, section = `tone${t + 1}`, g = (group, more = {}) => ({ group, section, ...more });
  const follow = (q, name, at, m) => [note(`${k}${q}Center`, `${name} center`, o + at, m), pm(`${k}${q}Attack`, `${name} to attack`, o + at + 1, 50, m), pm(`${k}${q}Decay`, `${name} to decay`, o + at + 2, 50, m), pm(`${k}${q}Release`, `${name} to release`, o + at + 3, 50, m)];
  const slope = (q, at, m) => [note(`${k}${q}ZoneCenter`, 'Key center', o + at, m), note(`${k}${q}ZoneLow`, 'Key low', o + at + 1, { keyRange: false, ...m }), note(`${k}${q}ZoneHigh`, 'Key high', o + at + 2, { keyRange: false, ...m }), pm(`${k}${q}Slope`, 'Key slope', o + at + 3, 50, m)];
  const amp = g('Amplitude'), aenv = g('Amplitude envelope'), penv = g('Pitch envelope'), fenv = g('Filter envelope');
  return [
    wave(`${k}Template`, 'Tone template', o + 2, { ...g('Tone'), reads: [541 + 43 * t, 43], help: 'A new template replaces the modelling of this tone with the values of the unit.' }),
    num(`${k}Delay`, 'Delay', o, 50, { ...g('Tone'), dynamic: (d) => (d[o] > 50 ? { max: 255, format: (v) => (v > 127 ? `Chord ${v & 127}` : `${v}`) } : {}), help: 'Chord can be set on the unit only.' }), pan(`${k}Pan`, 'Panning', o + 1, g('Tone')),
    note(`${k}KeyLow`, 'Key low', o + 30, g('Layer')), note(`${k}KeyHigh`, 'Key high', o + 32, g('Layer')), note(`${k}KeyLowFade`, 'Low fade to', o + 31, g('Layer', { keyRange: false })), note(`${k}KeyHighFade`, 'High fade from', o + 33, g('Layer', { keyRange: false })),
    num(`${k}VelLow`, 'Velocity low', o + 34, 127, g('Layer')), num(`${k}VelHigh`, 'Velocity high', o + 36, 127, g('Layer')), num(`${k}VelLowFade`, 'Velocity low fade to', o + 35, 127, g('Layer', { keyRange: false })), num(`${k}VelHighFade`, 'Velocity high fade from', o + 37, 127, g('Layer', { keyRange: false })),
    pm(`${k}Shift`, 'Key shift', o + 4, 24, g('Pitch')), pm(`${k}Detune`, 'Detune', o + 5, 128, g('Pitch')), open(pick(`${k}Scale`, 'Tone scale', o + 6, ['Normal', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64', 'Fixed'].map((n, i) => [i, n]), { shift: 0, bits: 4, ...g('Pitch') })), open(pick(`${k}PitchLfo`, 'LFO', o + 6, LFO_LINK, { shift: 4, bits: 4, ...g('Pitch') })),
    pm(`${k}PTotal`, 'Total depth', o + 7, 50, penv), ...env(`${k}P`, o, [['Start', 'Start', 8, 1], ['A', 'Attack', 9], ['AL', 'Attack level', 10, 1], ['D1', 'Decay 1', 11], ['S1', 'Sustain 1', 12, 1], ['D2', 'Decay 2', 13], ['S2', 'Sustain 2', 14, 1], ['R', 'Release', 15], ['Stop', 'Stop', 16, 1]], penv),
    pm(`${k}PTimeTouch`, 'Touch to time', o + 17, 50, penv), pm(`${k}PDepthTouch`, 'Touch to depth', o + 18, 50, penv), ...follow('PKey', 'Key', 19, penv),
    num(`${k}Level`, 'Level', o + 23, 127, amp), pm(`${k}Touch`, 'Touch', o + 24, 50, amp), open(pick(`${k}Curve`, 'Touch curve', o + 25, CURVES, { shift: 5, bits: 3, ...amp })), ...slope('A', 26, amp), open(pick(`${k}AmpLfo`, 'LFO', o + 38, LFO_LINK, { shift: 4, bits: 4, ...amp })),
    ...env(`${k}A`, o, [['A', 'Attack', 39], ['D1', 'Decay 1', 40], ['S1', 'Sustain 1', 41], ['D2', 'Decay 2', 42], ['S2', 'Sustain 2', 43], ['R', 'Release', 44], ['RL', 'Release level', 45]], aenv),
    pm(`${k}AAttackTouch`, 'Touch to attack', o + 46, 50, aenv), pm(`${k}ADecayTouch`, 'Touch to decay', o + 47, 50, aenv), note(`${k}AKeyCenter2`, 'Key center', o + 48, aenv), note(`${k}AKeyLow2`, 'Key low', o + 49, { keyRange: false, ...aenv }), note(`${k}AKeyHigh2`, 'Key high', o + 50, { keyRange: false, ...aenv }),
    pm(`${k}AKeyAttack`, 'Key to attack', o + 51, 50, aenv), pm(`${k}AKeyDecay`, 'Key to decay', o + 52, 50, aenv), pm(`${k}AKeyRelease`, 'Key to release', o + 53, 50, aenv),
    ...filter(k, o, { section }, { mode: 54, touch: 55, cut: 77 }), open(pick(`${k}FilterLfo`, 'LFO', o + 56, LFO_LINK, { shift: 4, bits: 4, ...g('Filter') })), ...slope('F', 57, g('Filter')),
    pm(`${k}FTotal`, 'Total depth', o + 61, 50, fenv), ...env(`${k}F`, o, [['Start', 'Start', 62, 1], ['A', 'Attack', 63], ['AL', 'Attack level', 64, 1], ['D1', 'Decay 1', 65], ['S1', 'Sustain 1', 66, 1], ['D2', 'Decay 2', 67], ['S2', 'Sustain 2', 68, 1], ['R', 'Release', 69], ['Stop', 'Stop', 70, 1]], fenv),
    pm(`${k}FTimeTouch`, 'Touch to time', o + 71, 50, fenv), pm(`${k}FDepthTouch`, 'Touch to depth', o + 72, 50, fenv), ...follow('FKey', 'Key', 73, fenv),
  ];
}
const ctl = controllers(0, 4, SECOND), SE = { section: 'effects' }, SFX = effectsAt([140, 163, 186], SE);
export const SOUND = [
  ...COMMON, ...[0, 1, 2, 3].flatMap((t) => [...tone(t), ...modelling(`m${t + 1}`, 541 + 43 * t, { section: `model${t + 1}` })]), ...LFOS, ...ctl,
  ...routing(0, true, SE), ...DIGITALS, ...SFX.eff1, ...SFX.eff2, ...SFX.rev,
].map((p) => (p.dynamic === undefined ? strip(p) : p));
function strip(p) { const { dynamic, ...q } = p; return dynamic === undefined ? q : p; }
export const SOUND_SECTIONS = [['common', 'Sound'], ...[1, 2, 3, 4].flatMap((n) => [[`tone${n}`, `Tone ${n}`], [`model${n}`, `Model ${n}`]]), ['lfopitch', 'Pitch LFOs'], ['lfoamp', 'Amp LFOs'], ['lfofilter', 'Filter LFOs'], ['control', 'Controllers'], ['effects', 'Effects']].map(([key, label]) => ({ key, label }));

// ------------------------------------------------------------------ drum kits
const DRUM_LIST = D.DRUMS.map(([v, n]) => [v, n]), DRUM_NAMES = new Map(DRUM_LIST);
export const drumName = (v) => DRUM_NAMES.get(v) ?? `Drum sound ${v >> 8}/${v & 255}`;
const KE = { section: 'effects' }, KFX = effectsAt([84, 107, 130], KE);
export const KIT_KEYS = 152;
export const KIT = [
  ...Array.from({ length: 128 }, (_, n) => ({ ...pick(`key${n}`, noteName(n), KIT_KEYS + 2 * n, DRUM_LIST, { size: 2, littleEndian: true, group: `${noteName(n - (n % 12))} to ${noteName(Math.min(127, n - (n % 12) + 11))}`, section: `keys${n / 36 | 0}`, keyRange: false }), dynamic: (d) => { const v = d[KIT_KEYS + 2 * n] | (d[KIT_KEYS + 1 + 2 * n] << 8); return DRUM_NAMES.has(v) ? {} : { options: [...DRUM_LIST, [v, drumName(v)]] }; } })),
  ...controllers(-3, 2, { section: 'control' }), ...routing(-56, false, KE), ...KFX.eff1, ...KFX.eff2, ...KFX.rev, raw('raw16', 'Byte 16', 16, { group: 'Not on the display', section: 'effects' }),
  pick('setDefault', 'Real time controller set', 32, list(['1', '2', '3', '4', '5', '6']), { group: 'Sets', section: 'control' }), pick('creatorDefault', 'Real time creator set', 33, list(['1', '2', '3', '4', '5', '6']), { group: 'Sets', section: 'control' }),
].map(strip);
export const KIT_SECTIONS = [['keys0', 'Keys C-2 to B0'], ['keys1', 'Keys C1 to B3'], ['keys2', 'Keys C4 to B6'], ['keys3', 'Keys C7 to G8'], ['control', 'Controllers'], ['effects', 'Effects']].map(([key, label]) => ({ key, label }));

const TEMPLATES = D.TEMPLATES;
function drumTone(t) {
  const o = 18 + 23 * t, k = `t${t + 1}`, section = `tone${t + 1}`, g = (group) => ({ group, section }), e = g('Envelope');
  return [
    pick(`${k}On`, `Tone ${t + 1}`, 13, OFF_ON, { shift: 2 * t, bits: 1, control: 'switch', ...g('Tone') }),
    { ...pick(`${k}Template`, 'Tone template', o + 2, TEMPLATES, { size: 2, littleEndian: true, ...g('Tone'), reads: [64 + 43 * t, 43], help: 'A new template replaces the modelling of this tone with the values of the unit.' }), dynamic: (d) => { const v = d[o + 2] | (d[o + 3] << 8); return drumWave.has(v) ? {} : { options: [...TEMPLATES, [v, `Template ${v >> 8}/${v & 255}`]] }; } },
    num(`${k}Delay`, 'Delay', o, 50, g('Tone')), pan(`${k}Pan`, 'Panning', o + 1, g('Tone')), pm(`${k}Shift`, 'Key shift', o + 4, 50, g('Tone')), pm(`${k}Tune`, 'Tune', o + 5, 128, g('Tone')),
    num(`${k}Level`, 'Level', o + 6, 127, g('Amplitude')), pm(`${k}Touch`, 'Touch', o + 7, 50, g('Amplitude')), open(pick(`${k}Curve`, 'Touch curve', o + 8, CURVES, { shift: 5, bits: 3, ...g('Amplitude') })),
    ...env(k, o, [['A', 'Attack', 9], ['D1', 'Decay 1', 10], ['S1', 'Sustain 1', 11], ['D2', 'Decay 2', 12], ['S2', 'Sustain 2', 13], ['R', 'Release', 14]], e), pm(`${k}AttackTouch`, 'Touch to attack', o + 15, 50, e), pm(`${k}DecayTouch`, 'Touch to decay', o + 16, 50, e),
    ...filter(k, o, { section }, { mode: 17, touch: 18, cut: 19 }),
  ];
}
export const DRUM = [
  ...drumTone(0), ...modelling('m1', 64, { section: 'model1' }, true), ...drumTone(1), ...modelling('m2', 107, { section: 'model2' }, true),
  ...[pick('keyOff', 'Key off mode', 13, OFF_ON, { shift: 5, bits: 1, control: 'switch', help: 'On: the release starts when the key is released.' }), pick('dumpOn', 'Group dump', 14, OFF_ON, { shift: 7, bits: 1, control: 'switch', help: 'A sound of a dump group stops the other sounds of its group.' }), num('dumpGroup', 'Group', 14, 127, { shift: 0, bits: 7, input: 'number' }),
    open(pick('outMain', 'Direct main out', 15, [[0, 'Off'], [1, 'Main']], { shift: 0, bits: 4 })), open(pick('outSub', 'Direct sub out', 15, [[0, 'Off'], [2, 'Sub 1'], [3, 'Sub 2'], [4, 'Sub 3'], [5, 'Effect 2']], { shift: 4, bits: 4, help: '"Effect 2" sends the sound to effect 2.' })), num('sendEff1', 'Effect 1 send', 16, 127), num('sendRev', 'Reverb send', 17, 127)].map((p) => ({ ...p, group: 'Drum sound', section: 'tone1' })),
].map(strip);
export const DRUM_SECTIONS = [['tone1', 'Tone 1'], ['model1', 'Model 1'], ['tone2', 'Tone 2'], ['model2', 'Model 2']].map(([key, label]) => ({ key, label }));

// ------------------------------------------------------------------ parts, system and combinations
// Fields of a part: [address, key, label, group, byte in the part, how]. how: max | { shift, inverse (0 = on in the message), ... }.
const FLAGS = { shift: 0, bits: 1, options: OFF_ON, control: 'switch' }, flag = (shift) => ({ ...FLAGS, shift });
const CH = Array.from({ length: 32 }, (_, i) => [i, `${i < 16 ? 'Port 1' : 'Port 2'}, channel ${(i & 15) + 1}`]);
const orOff = (max = 127) => ({ min: 0, max: 128, format: (v) => (v > max ? 'Off' : String(v)), control: 'list' });
const PART = [
  [0x40, 'internal', 'Internal', 'Part', 13, flag(5)], [0x41, 'channel', 'MIDI channel', 'Part', 13, { shift: 0, bits: 5, options: CH }], [0x42, 'midiIn', 'MIDI in', 'Part', 13, flag(6)], [0x43, 'midiOut', 'MIDI out', 'Part', 13, flag(7)],
  [0x03, 'volume', 'Volume', 'Mixer', 3, { max: 127 }], [0x07, 'pan', 'Panning', 'Mixer', 8, { max: 127, format: panText }], [0x04, 'eff1', 'Effect 1 send', 'Mixer', 5, { max: 127 }], [0x05, 'eff2', 'Effect 2 send', 'Mixer', 6, { options: [[0, 'Off'], [1, 'On']], get: 'on127' }], [0x06, 'rev', 'Reverb send', 'Mixer', 7, { max: 127 }],
  [0x30, 'outMain', 'Main out', 'Mixer', 35, { options: [[0, 'Off'], [1, 'Main']] }], [0x31, 'outSub', 'Sub out', 'Mixer', 36, { options: [[0, 'Off'], [2, 'Sub 1'], [3, 'Sub 2'], [4, 'Sub 3']] }],
  [0x08, 'shift', 'Key shift', 'Pitch', 9, { min: 31, max: 100, format: (v) => sign(v - 64) }], [0x09, 'fine', 'Fine tune', 'Pitch', 10, { max: 255, format: (v) => sign(v - 128) }], [0x0a, 'bend', 'Bend range', 'Pitch', 11, { max: 12 }], [0x20, 'trim', 'Velocity offset', 'Layer', 37, { max: 48, format: (v) => sign(v - 24), help: 'Added to the velocity of the notes.' }], [0x10, 'mono', 'Monophonic', 'Pitch', 38, { options: OFF_ON, control: 'switch', help: 'On: one note at a time, the last one.' }],
  [0x28, 'keyLow', 'Key low', 'Layer', 39, { max: 127, format: noteName, control: 'list' }], [0x29, 'keyHigh', 'Key high', 'Layer', 40, { max: 127, format: noteName, control: 'list' }], [0x2a, 'velLow', 'Velocity low', 'Layer', 41, { max: 127 }], [0x2b, 'velHigh', 'Velocity high', 'Layer', 42, { max: 127 }],
  [0x48, 'inProgram', 'Program change', 'MIDI in filter', 47, flag(4)], [0x49, 'inBank', 'Bank select', 'MIDI in filter', 48, flag(7)], [0x4a, 'inVolume', 'Volume', 'MIDI in filter', 48, flag(2)],
  ...[[0x70, 'Pitch bend', 43, 6], [0x71, 'Modulation 1', 44, 1], [0x77, 'Hold', 44, 0], [0x72, 'Modulation 2', 46, 4], [0x73, 'Creator X', 46, 0], [0x74, 'Creator Y', 46, 1], [0x75, 'Controller X', 46, 2], [0x76, 'Controller Y', 46, 3], [0x78, 'Control pedal', 46, 5], [0x79, 'After touch', 43, 5]].map(([a, l, b, s]) => [a, `int${a.toString(16)}`, l, 'Internal sound filter', b, flag(s)]),
  ...[[0x50, 'Program change', 51, 4], [0x51, 'Bank select', 52, 7], [0x52, 'Volume', 52, 2], [0x53, 'Pan', 52, 4], [0x54, 'Effect depth', 52, 5], [0x55, 'Pitch bend', 51, 6], [0x56, 'Modulation 1', 52, 1], [0x57, 'Modulation 2', 54, 4], [0x58, 'Creator X', 54, 0], [0x59, 'Creator Y', 54, 1], [0x5a, 'Controller X', 54, 2], [0x5b, 'Controller Y', 54, 3], [0x5c, 'Hold', 52, 0], [0x5d, 'Control pedal', 54, 5], [0x5e, 'After touch', 51, 5]].map(([a, l, b, s]) => [a, `out${a.toString(16)}`, l, 'MIDI out filter', b, flag(s)]),
  [0x68, 'outShift', 'Key transpose', 'MIDI out', 55, { min: 31, max: 100, format: (v) => sign(v - 64) }], [0x60, 'outProgram', 'Program', 'MIDI out', 14, { ...orOff(), format: (v) => (v > 127 ? 'Off' : `${v + 1}`) }], [0x61, 'outBank', 'Bank', 'MIDI out', 15, 'bank'],
  [0x63, 'outVolume', 'Volume', 'MIDI out', 17, orOff()], [0x64, 'outPan', 'Pan', 'MIDI out', 18, orOff()], [0x65, 'outRev', 'Reverb depth', 'MIDI out', 20, orOff()], [0x66, 'outChorus', 'Chorus depth', 'MIDI out', 19, orOff()],
  [0x14, 'raw14', 'Key scaling', 'Pitch', 12, { ...flag(3), help: 'Off: this part ignores the key scaling.' }],
];
/** Where a part starts in the dump of the system: 1 to 8 are in the combination. */
export const partAt = (p) => (p < 8 ? 162 + 64 * p : 738 + 64 * (p - 8));
/** The bank number of an own field: 14 bits, high part x 2 in the second byte; 64/0 is off. */
const bankIO = (o) => ({ get: (d) => ((d[o + 1] >> 1) << 7) | (d[o] & 127) | (d[o] & 128 ? 0x2000 : 0), set: (d, v) => { d[o] = v & 0x2000 ? 128 : v & 127; d[o + 1] = v & 0x2000 ? 0 : (v >> 7) << 1; } });
export const bankBytes = (v) => (v & 0x2000 ? [64, 0] : [v >> 7, v & 127]);
const placeMap = new Map(D.PLACES), SOUNDS = { size: 2, littleEndian: true, options: D.PLACES };
function part(p, at, section) {
  const k = `p${p + 1}`, address = (lo) => D.A(0, 0x20 + p, lo);
  return [
    { key: `${k}sound`, label: 'Sound', group: 'Part', section, offset: at, ...SOUNDS, address: address(0), bytes: (v) => D.placeOf(v), dynamic: (d) => { const v = d[at] | (d[at + 1] << 8); return placeMap.has(v) ? {} : { options: [...D.PLACES, [v, `Program ${d[at]}, bank ${v >> 8}`]] }; } },
    ...PART.map(([lo, key, label, group, b, how]) => {
      const o = at + b, q = { key: `${k}${key}`, label, group, section, offset: o, address: address(lo) };
      if (how === 'bank') return { ...q, min: 0, max: 0x2000, input: 'number', format: (v) => (v & 0x2000 ? 'Off' : String(v)), ...bankIO(o), bytes: bankBytes, help: '0 to 8191. 8192 is off.' };
      const { get, ...h } = how; if (!h.options) h.min ??= 0;
      return { ...q, ...h, ...(get === 'on127' ? { get: (d) => (d[o] ? 1 : 0), set: (d, v) => { d[o] = v ? 127 : 0; } } : {}), };
    }),
  ];
}
const EQ = [['Low', 659, 0x20, [0, 18]], ['High', 661, 0x22, [17, 27]]];
/** System settings that a combination has too; o: the place of the combination in the data (32 in the dump, 0 alone). */
const shared = (o) => [
  { ...pick('total', 'Total key scaling', 642 + o, [...D.SCALES.filter(([v]) => ![1, 5].includes(v)), [128, 'User']]), address: D.A(0, 0x10, 0x11), group: 'Key scaling' },
  { ...pick('totalMode', 'Mode', 643 + o, [[0, 'Total'], [1, 'Sound']], { shift: 7, bits: 1 }), address: D.A(0, 0x10, 0x10), group: 'Key scaling' },
  { ...num('totalShift', 'Shift', 643 + o, 11, { shift: 0, bits: 7, options: NOTE_NAMES.map((n, i) => [i, `${sign(i)} (${n})`]) }), address: D.A(0, 0x10, 0x12), group: 'Key scaling' },
  ...NOTE_NAMES.map((n, i) => ({ ...num(`user${i}`, `User ${n}`, 644 + i + o, 255, { format: (v) => sign(v - 128) }), address: D.A(0, 0x10, 0x13 + i), group: 'Key scaling' })),
  { ...num('transpose', 'Key transpose', 658 + o, 100, { min: 31, format: (v) => sign(v - 64) }), address: D.A(0, 0x10, 0), group: 'Tune' },
  ...EQ.flatMap(([n, at, lo, [a, b]]) => [
    { key: `eq${n}F`, label: `${n} frequency`, offset: at + o, ...WORD, shift: 6, bits: 10, options: list(T.f).slice(a, b), control: 'knob', address: D.A(0, 0x10, lo), group: 'Main out equalizer' },
    { key: `eq${n}G`, label: `${n} gain`, offset: at + o, ...WORD, shift: 0, bits: 6, min: 0, max: 48, format: GAIN, address: D.A(0, 0x10, lo + 1), group: 'Main out equalizer' }]),
  { ...pick('algorithm', 'Algorithm', 20 + o, ALGORITHM), address: D.A(0, 0x11, 0), group: 'Effects' },
  { ...pick('outEff1', 'Effect 1 out', 663 + o, EFFECT_OUT.slice(1), { shift: 0, bits: 4 }), address: D.A(0, 0x11, 1), group: 'Effects' }, { ...pick('outEff2', 'Effect 2 out', 663 + o, EFFECT_OUT.slice(1), { shift: 4, bits: 4 }), address: D.A(0, 0x11, 2), group: 'Effects' },
];
export const tuneText = (v) => `${(440 + Math.trunc(Math.round(3 * (440 * 2 ** ((v * 0.8) / 1200) - 440)) / 3 * 10) / 10).toFixed(1)} Hz`;
const LOADS = [[0, 'Off'], [1, 'Combination'], [2, 'Sound and combination']];
const at0 = (lo, p) => ({ ...p, address: D.A(0, 0, lo) }), at1 = (lo, p) => ({ ...p, address: D.A(0, 1, lo), group: 'MIDI total mode' });
const SYSTEM = [
  { ...pm('tune', 'Master tune', 2378, 128, { min: -64, max: 63, format: tuneText, readOnly: true, help: 'Set it on the unit (SYSTEM, TUNE & SCALE): over MIDI the unit does not take the values of its display.' }), group: 'Tune' },
  ...shared(32),
  ...[['inMode', 'Input mode', 2357, { shift: 0, bits: 4 }, ['Multi', 'Single', 'Omni']], ['outMode', 'Output mode', 2357, { shift: 4, bits: 4 }, ['Multi', 'Single']], ['single', 'Single channel', 2358, { shift: 0, bits: 4 }, Array.from({ length: 16 }, (_, c) => `1-${c + 1}`)]].map(([key, label, o, how, names], i) => at1(i, pick(key, label, o, list(names), how))),
  at1(4, pick('progMode', 'Program change mode', 2354, list(['Normal', 'Technics']), { shift: 0, bits: 1 })), at1(5, pick('singleProg', 'Single channel program change', 2354, list(['Sound', 'Combination']), { shift: 3, bits: 1 })),
  at1(3, pick('raw103', 'Local total', 2358, [[1, 'Off'], [0, 'On']], { shift: 5, bits: 1, bytes: (v) => [v ? 0 : 1], help: 'Off: the keyboard and the panel do not play the sounds of the unit.' })),
  at0(0x30, pick('loadFx', 'Effect and output', 2276, LOADS, { shift: 0, bits: 4, group: 'Data load filter' })), at0(0x31, pick('loadCreator', 'Real time creator 1 to 6', 2276, LOADS, { shift: 4, bits: 4, group: 'Data load filter' })),
  ...[['loadOctave', 'Octave', 2], ['loadMidi', 'MIDI setting', 1], ['loadLayer', 'Key and velocity layer', 0], ['loadEq', 'Main out equalizer', 3], ['loadScale', 'Key scaling', 4]].map(([key, label, bit], i) => at0(0x32 + i, pick(key, label, 2311, [[1, 'Off'], [0, 'On']], { shift: bit, bits: 1, group: 'Data load filter', bytes: (v) => [v ? 0 : 1] }))),
  ...[['curve', 'Velocity curve', 2394, 9], ['offset', 'Velocity offset', 2396, 127], ['atCurve', 'After touch curve', 2399, 10], ['atThreshold', 'After touch threshold', 2400, 127]].map(([key, label, o, max], i) => at0(0x10 + i, num(key, label, o, max, { group: 'Touch sensitivity', help: 'The page of these settings is on the model with a keyboard.' }))),
];
/** Two switches that are not in the dump: they are read one by one and stand after it. */
export const EXTRA = [[D.A(0, 0, 0), 'protSound', 'Sounds'], [D.A(0, 0, 1), 'protCombi', 'Combinations']];
export const DUMP_PARAMS = [...SYSTEM, ...EXTRA.map(([address, key, label], i) => ({ ...pick(key, label, D.DUMP + i, OFF_ON, { control: 'switch' }), group: 'Memory protect', address }))].map((p) => ({ ...p, section: 'system' }))
  .concat(Array.from({ length: 32 }, (_, p) => part(p, partAt(p), `part${p + 1}`)).flat()).map(strip);
export const DUMP_SIZE = D.DUMP + EXTRA.length;
export const DUMP_SECTIONS = [{ key: 'system', label: 'System' }, ...Array.from({ length: 32 }, (_, p) => ({ key: `part${p + 1}`, label: `Part ${p + 1}` }))];

const CFX = effectsAt([34, 66, 98], { section: 'effects' });
export const COMBI_PARAMS = [...shared(0).map((p) => ({ ...p, section: 'effects' })), ...CFX.eff1, ...CFX.eff2, ...CFX.rev, ...Array.from({ length: 8 }, (_, p) => part(p, 130 + 64 * p, `part${p + 1}`)).flat()].map((p) => { const { address, bytes, ...q } = strip(p); return q; });
export const COMBI_SECTIONS = [...Array.from({ length: 8 }, (_, p) => ({ key: `part${p + 1}`, label: `Part ${p + 1}` })), { key: 'effects', label: 'Effects and tune' }];
