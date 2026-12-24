// The settings of a program, a multi, a sample and the unit itself on the pages of the Akai Z4 / Z8 and MPC4000 editors.
// Where each stands: akai-z48-protocol.js. Labels as on the units' screens.
import * as X from './akai-z48-protocol.js';
import * as L from './akai-z48-lists.js';
import { EFFECTS, FX_TEXTS, MPC_NAMES } from './akai-z48-fx.js';

const { g16, p16, g32, p32, P, K, Z, M, T, H } = X;
export const MAX_KG = 128, MAX_PARTS = 128;
const num = { control: 'number', input: 'number', generator: false }, once = { generator: false }, listed = { control: 'list', ...once };
const LEVEL = { min: -600, max: 60, format: L.dB, parse: L.typed(10) }, SEND = { min: -400, max: 60, format: L.dB, parse: L.typed(10), ...once }, TUNE = { min: -3600, max: 3600, format: L.cents, parse: L.typed(100), help: 'Semitones, to the cent' };
const PAN = { min: 0, max: 100, format: L.PAN }, PCT = { min: 0, max: 100 }, KEY = { options: L.KEYS, ...listed }, SW = { options: L.OFFON };
/** One item at byte o: kind of message, item, its index. */
const at = (kind, tab, b, item, index, more = {}) => { const o = b + tab.at(item, index); return { offset: o, size: 2, io: { kind, item, index, type: tab.type(item), ...more }, get: (d) => g16(d, o), set: (d, v) => p16(d, o, v) }; };
const guard = (p, there) => ({ ...p, get: (d) => (there(d) ? p.get(d) : p.options?.[0]?.[0] ?? p.min ?? 0), set: (d, v) => { if (there(d)) p.set(d, v); }, dynamic: (d, ctx) => (there(d) ? p.dyn?.(d, ctx) ?? {} : { hidden: true }) });

// ------------------------------------------------------------------ programs
const nameList = (cur, what, used) => ['', ...new Set([...(cur.cat?.[what] ?? []).map((x) => x.name), ...used])];
/** A choice among names the unit holds; one it has not stays in the list, marked. */
const byName = (cur, what, o) => {
  const now = (d) => X.gName(d, o), l = (d) => nameList(cur, what, now(d) ? [now(d)] : []);
  return { offset: o, size: 1, options: [[0, 'None']], control: 'list', ...once, get: (d) => Math.max(0, l(d).indexOf(now(d))), set: (d, v) => { const n = l(d)[v]; if (n !== undefined) X.pName(d, n, o); }, dyn: (d) => ({ options: l(d).map((n, i) => [i, !i ? 'None' : cur.cat && !cur.cat[what].some((x) => x.name === n) ? `${n} (not in the unit)` : `${n}`]) }) };
};
const pinGroup = (p) => `Connections ${8 * (p >> 3) + 1} to ${8 * (p >> 3) + 8}`;
export function programParams(cur, mpc) {
  const I = (group, key, label, item, o = {}, index = null, section = 'common') => { const { dyn, ...r } = o; return { key, section, group, label, ...at('program', P, 0, item, index), sendKey: key, ...r, ...(dyn ? { dynamic: dyn } : {}) }; };
  const noDrum = (d) => ({ hidden: X.isDrum(d) }), user = (d) => ({ hidden: g16(d, P.at(0x31)) !== 0 }), porta = (d) => ({ hidden: !g16(d, P.at(0x45)) });
  const shownPins = (d, p) => { let last = -1; for (let i = 0; i < X.PINS; i++) if (g16(d, P.at(0x21, i)) || g16(d, P.at(0x22, i))) last = i; return p >> 3 <= last + 1 >> 3; }; // (eight at a time: a free one is always in sight)
  const kgShown = (d) => Math.min(cur.kg, X.kgCount(d));
  const out = [
    { key: 'type', section: 'common', group: 'Program', label: 'Type', offset: P.at(3), size: 1, readOnly: true, options: [[0, 'KEYGROUP'], [1, 'DRUM']], get: (d) => g16(d, P.at(3)), set: () => {}, ...once, help: 'DRUM: a keygroup for each of the 128 notes. Change it with Change type' },
    { key: 'count', section: 'common', group: 'Program', label: 'Keygroups', offset: 0, size: 1, readOnly: true, options: Array.from({ length: 129 }, (_, i) => [i, String(i)]), get: (d) => X.kgCount(d), set: () => {}, ...once },
    I('Program', 'number', 'Program number', 0x08, { options: L.NUMBER, ...listed, help: 'The program change that selects it' }),
    I('Program', 'group', 'Group', 0x01, { min: 0, max: 127, ...num, help: 'Yours to sort programs by' }),
    I('Program', 'xfade', 'Keygroup X-fade', 0x0a, { ...SW, ...once, dyn: noDrum, help: 'Keygroups that share keys fade into one another' }), I('Program', 'xcurve', 'X-fade curve', 0x0b, { options: L.CURVE, ...once }),
    I('Level', 'level', 'Level', 0x0c, LEVEL), I('Level', 'levelCurve', 'Curve', 0x0d, { options: L.list(['LIN', 'LOG']), ...once }), I('Level', 'poly', 'Polyphony', 0x10, { min: 1, max: 64, ...once }), I('Level', 'reassign', 'Reassignment', 0x11, { options: L.list(['QUIETEST', 'OLDEST']), ...once, help: 'The note that gives up its voice' }),
    I('Pitch', 'transpose', 'Transpose', 0x15, { min: -36, max: 36, format: (v) => `${L.plus(v)} st`, ...once }), I('Pitch', 'tune', 'Tune', 0x30, TUNE),
    I('Pitch', 'bendUp', 'Bend up', 0x40, { min: 0, max: 24, format: (v) => `${v} st`, ...once }), I('Pitch', 'bendDown', 'Bend down', 0x41, { min: 0, max: 24, format: (v) => `${v} st`, ...once }), I('Pitch', 'bendMode', 'Bend mode', 0x42, { options: L.list(['NORMAL', 'HELD']), ...once, help: 'HELD: only notes held down bend' }),
    I('Aftertouch', 'touch', 'Aftertouch', 0x43, { min: -12, max: 12, format: (v) => `${L.plus(v)} st`, help: 'Pitch at full pressure' }), I('Aftertouch', 'touchType', 'Type', 0x49, { options: L.list(['CHANNEL', 'POLY']), ...once }),
    I('Portamento', 'legato', 'Mono Legato', 0x44, { options: L.list(['OFF', 'PITCH']), ...once }), I('Portamento', 'porta', 'Portamento', 0x45, { ...SW, dyn: noDrum }), I('Portamento', 'portaMode', 'Mode', 0x48, { options: L.list(['PORTAMENTO', 'GLISSANDO']), dyn: porta }),
    I('Portamento', 'portaRef', 'Reference', 0x46, { options: L.list(['SPEED', 'TIME']), dyn: porta }), I('Portamento', 'portaRate', 'Rate', 0x47, { ...PCT, dyn: porta }),
    I('Soft pedal', 'softLoud', 'Loudness Reduction', 0x12, { ...PCT, ...once }), I('Soft pedal', 'softAttack', 'Attack stretch', 0x13, { ...PCT, ...once }), I('Soft pedal', 'softFilter', 'Filter close', 0x14, { ...PCT, ...once }),
    I('Scale', 'scale', 'Scale', 0x31, { options: L.SCALES, ...once }), I('Scale', 'scaleKey', 'Key', 0x33, { options: L.list(L.NOTES), ...once }), ...L.NOTES.map((n, i) => I('Scale', `user${i}`, n, 0x34, { min: -50, max: 50, format: (v) => `${L.plus(v)} ct`, ...once, dyn: user }, i)),
    { key: 'modKg', section: 'mod', group: 'Levels', label: 'Shown for', offset: 0, size: 1, options: [[0, 'ALL']], control: 'list', ...once, get: kgShown, set: (d, v) => { cur.kg = v; }, send: () => [], dynamic: (d) => ({ options: [[0, 'ALL'], ...Array.from({ length: X.kgCount(d) }, (_, i) => [i + 1, `Keygroup ${i + 1}`])] }), help: 'A connection has a level in each keygroup. ALL sets them alike and shows the first' },
    ...Array.from({ length: X.PINS }, (_, p) => {
      const hid = (d) => ({ hidden: !shownPins(d, p) }), o = { section: 'mod', group: pinGroup(p), ...listed };
      return [
        { ...I('', `src${p + 1}`, 'Source', 0x21, { options: L.list(L.SOURCES), dyn: hid, help: '>: its value when the note begins' }, p), ...o }, { ...I('', `dst${p + 1}`, 'Destination', 0x22, { options: L.list(L.DESTS), dyn: hid }, p), ...o },
        { key: `lvl${p + 1}`, section: 'mod', group: pinGroup(p), label: 'Level', offset: X.levelAt(0, p), size: 1, min: -100, max: 100, format: L.plus, sendKey: `lvl${p + 1}`, io: { level: p }, dynamic: (d) => ({ hidden: !shownPins(d, p) || !X.pinUsed(d, p), ...(g16(d, P.at(0x21, p)) === L.S.filtEnv ? { min: 0 } : {}) }),
          get: (d) => X.s8(d[X.levelAt(Math.max(0, kgShown(d) - 1), p)] ?? 0), set: (d, v) => { const k = kgShown(d); for (let q = k ? k - 1 : 0; q < (k || X.kgCount(d)); q++) d[X.levelAt(q, p)] = v & 255; } },
        { ...I('', `ctl${p + 1}`, 'Controller', 0x24, { control: 'cc', min: 0, max: 127, dyn: (d) => ({ hidden: ![L.S.ctrl, L.S.startCtrl].includes(g16(d, P.at(0x21, p))) }) }, p), section: 'mod', group: pinGroup(p), ...once },
      ];
    }).flat(),
    ...L.PADS.map((t, i) => ({ ...I(`Bank ${t[0]}`, `pad${t}`, t, 0x18, KEY, i, 'pads') })),
  ];
  return out.concat(Array.from({ length: MAX_KG }, (_, k) => keygroupParams(cur, k)).flat());
}
const BLOCK = ['Filter', 'Filter 2', 'Filter 3', 'Filter 4'];
function keygroupParams(cur, k) {
  const b = X.kgAt(k), N = k + 1, section = `kg${N}`, there = (d) => X.kgCount(d) > k;
  const I = (group, key, label, item, o = {}, index = null) => guard({ key: `${key}_${N}`, section, group, label, ...at('keygroup', K, b, item, index, { kg: k }), sendKey: `${key}_${N}`, ...o }, there);
  const filter = (i) => { const triple = (d) => ({ hidden: i > 0 && g16(d, b + K.at(0x20, 0)) !== L.TRIPLE }), f = (o) => ({ ...o, dyn: (d) => (i ? triple(d) : {}) }), s = i ? String(i + 1) : ''; return [I(BLOCK[i], `fType${s}`, 'Type', 0x20, f({ options: i ? L.FILTERS.slice(0, L.TRIPLE) : L.FILTERS, control: 'list' }), i), I(BLOCK[i], `cutoff${s}`, 'Cutoff freq', 0x21, f(PCT), i), I(BLOCK[i], `reso${s}`, 'Resonance', 0x22, f({ min: 0, max: 64 }), i)]; };
  const env = (group, x, i) => [...[1, 2, 3, 4].flatMap((n) => [I(group, `${x}R${n}`, `R${n}`, 0x2e + 2 * n, PCT, i), I(group, `${x}L${n}`, `L${n}`, 0x2f + 2 * n, PCT, i)]), I(group, `${x}Ref`, 'Reference', 0x42, { ...PCT, help: 'The level the envelope counts as nothing' }, i)];
  const lfo = (i) => {
    const G = `LFO ${i + 1}`, x = `lfo${i + 1}`, sync = (on) => (d) => ({ hidden: !!g16(d, b + K.at(0x56, i)) !== on });
    return [I(G, `${x}Wave`, 'Wave', 0x53, { options: L.LFO_WAVE }, i), I(G, `${x}Rate`, 'Rate', 0x50, { ...PCT, dyn: sync(false) }, i), I(G, `${x}Beat`, 'Beat', 0x57, { options: L.LFO_BEAT, control: 'list', ...once, dyn: sync(true) }, i), I(G, `${x}Delay`, 'Delay', 0x51, PCT, i), I(G, `${x}Depth`, 'Depth', 0x52, PCT, i),
      I(G, `${x}Phase`, 'Phase', 0x54, { min: 0, max: 360, format: (v) => `${v}°` }, i), I(G, `${x}Shift`, 'Shift', 0x55, { min: -50, max: 50, format: L.plus }, i), I(G, `${x}Sync`, 'Sync', 0x59, { ...SW, help: 'All notes share one LFO' }, i), I(G, `${x}Retrig`, 'Re-trigger', 0x58, SW, i), I(G, `${x}Midi`, 'MIDI sync', 0x56, SW, i)];
  };
  const zone = (z) => {
    const G = `Zone ${z}`, x = `z${z}`, Y = (key, label, item, o) => guard({ key: `${x}${key}_${N}`, section, group: G, label, ...at('zone', Z, b, item, z, { kg: k }), sendKey: `${x}${key}_${N}`, ...o }, there), o = b + Z.at(1, z);
    return [
      guard({ key: `${x}Sample_${N}`, section, group: G, label: 'Sample', ...byName(cur, 'samples', o), io: { kind: 'zone', item: 1, index: z, type: 's', kg: k, name: o } }, there),
      Y('Level', 'Level', 0x02, LEVEL), Y('Pan', 'Pan', 0x03, PAN), Y('Tune', 'Tune', 0x06, TUNE), Y('Filter', 'Filter', 0x05, { min: -100, max: 100, format: L.plus }), Y('Out', 'Output', 0x04, { options: L.ZONE_OUT, ...listed }), Y('Pitch', 'Pitch', 0x07, { options: L.list(['CONST', 'TRACK']), ...once, help: 'CONST: every key plays the same pitch' }),
      Y('Play', 'Play mode', 0x08, { options: L.ZONE_PLAY, ...once }), Y('Start', 'Start', 0x09, { min: -9999, max: 9999, ...num, help: 'How far velocity moves its start, in samples' }), Y('Low', 'Low velocity', 0x0a, { min: 0, max: 127, ...once }), Y('High', 'High velocity', 0x0b, { min: 0, max: 127, ...once }),
      Y('Mute', 'Mute', 0x0c, { ...SW, ...once }), Y('Solo', 'Solo', 0x0d, { ...SW, ...once }),
    ];
  };
  return [
    I('Keys', 'low', 'Low key', 0x04, { ...KEY, dyn: (d) => X.isDrum(d) ? { readOnly: true } : { options: L.KEYS.slice(0, g16(d, b + K.at(5)) + 1) } }), I('Keys', 'high', 'High key', 0x05, { ...KEY, dyn: (d) => X.isDrum(d) ? { readOnly: true } : { options: L.KEYS.slice(g16(d, b + K.at(4))) } }), I('Keys', 'trigger', 'Play Trigger', 0x18, { options: L.list(['NOTE ON', 'NOTE OFF', 'TOGGLE']), ...once }), I('Keys', 'trigVel', 'Velocity', 0x19, { options: L.TRIG_VEL, ...listed, dyn: (d) => ({ hidden: g16(d, b + K.at(0x18)) !== 1 }), help: 'Of notes started by letting go' }),
    I('Keys', 'kPoly', 'Polyphony', 0x0e, { min: 1, max: 64, ...once }), I('Keys', 'mute', 'Mute Group', 0x06, { options: L.NUMBER.slice(0, 65), ...listed, help: 'Keygroups of one group cut each other off' }),
    I('Output', 'kLevel', 'Level', 0x11, LEVEL), I('Output', 'kTune', 'Tune', 0x10, TUNE), I('Output', 'fx', 'FX', 0x07, { options: L.FX_SEND, ...once, help: 'MULTI: as the multi says' }), I('Output', 'fxSend', 'Send', 0x08, { ...SEND, dyn: (d) => ({ hidden: g16(d, b + K.at(0x07)) < 2 }) }),
    I('Output', 'zXfade', 'Zone X-fade', 0x09, { options: L.list(['OFF', 'VELOCITY', 'REAL TIME']), ...once, get: (d) => Math.min(2, g16(d, b + K.at(0x09))), help: 'REAL TIME: the source connected to ZONE SELECT moves between the zones' }), I('Output', 'zCurve', 'X-fade curve', 0x0a, { options: L.CURVE, ...once }),
    ...[1, 2, 3, 4].flatMap(zone),
    I('Amp envelope', 'aAttack', 'Attack', 0x30, PCT, 0), I('Amp envelope', 'aDecay', 'Decay', 0x32, PCT, 0), I('Amp envelope', 'aSustain', 'Sustain', 0x33, PCT, 0), I('Amp envelope', 'aRelease', 'Release', 0x34, PCT, 0), I('Amp envelope', 'aHold', 'Attack hold', 0x43, { ...SW, help: 'The attack is played to its end when the key is let go early' }, 0),
    ...[0, 1, 2, 3].flatMap(filter), I('Filter', 'atten', 'Attenuation', 0x23, { options: L.ATTEN, get: (d) => Math.min(5, g16(d, b + K.at(0x23))) }),
    ...env('Filter envelope', 'f', 1), ...env('Aux envelope', 'x', 2), ...lfo(0), ...lfo(1),
  ];
}
export const programLayout = [
  ...['Program', 'Level', 'Pitch', 'Aftertouch', 'Portamento', 'Soft pedal', 'Scale'].map((group) => ({ group })),
  { group: 'Levels' }, ...Array.from({ length: X.PINS / 8 }, (_, b) => ({ group: pinGroup(8 * b), wide: true, rows: Array.from({ length: 8 }, (_, i) => ({ label: String(8 * b + i + 1), keys: ['src', 'dst', 'lvl', 'ctl'].map((x) => `${x}${8 * b + i + 1}`) })) })),
  ...['A', 'B', 'C', 'D', 'E', 'F'].map((b) => ({ group: `Bank ${b}` })),
  ...['Keys', 'Output', 'Zone 1', 'Zone 2', 'Zone 3', 'Zone 4', 'Amp envelope', ...BLOCK, 'Filter envelope', 'Aux envelope', 'LFO 1', 'LFO 2'].map((group) => ({ group })),
];

// ------------------------------------------------------------------ multis
const fxName = (mpc, e) => (mpc && EFFECTS[e]?.[1]) || EFFECTS[e]?.[0] || String(e);
/** The effects as a list. */
export const fxList = (mpc) => EFFECTS.map((_, e) => [e, fxName(mpc, e)]);
/** NO EFFECT counts as having none: the MPC4000's OS crashes when asked for a parameter of a slot that never held an effect. */
export const fxParams = (e) => (e > 0 ? EFFECTS[e]?.[2].length ?? 0 : 0);
/** A parameter of effect e: {label, min, max, options | format, parse}. */
export function fxParam(e, i, mpc) {
  const p = i < fxParams(e) ? EFFECTS[e][2][i] : null; if (!p) return null; const [name, min, max, x] = p, own = mpc && MPC_NAMES[`${e}.${i}`];
  const twice = (n) => EFFECTS[e][2].filter(([t]) => t === n).length > 1, first = EFFECTS[e][2].findIndex(([t]) => t === name) === i, stereo = EFFECTS[e][0] === 'DELAY>STEREO';
  let label = own && !['Gain', 'Q', 'HF damp'].includes(own) ? own : name; if (twice(name)) label = stereo ? `${first ? 'L' : 'R'} ${name}` : first ? name : `Delay ${name}`;
  const text = typeof x === 'number' ? FX_TEXTS[x] : null, dec = typeof x === 'string' ? Number(x[0]) : 0, unit = typeof x === 'string' ? x.slice(1) : '', by = 10 ** dec;
  return { label, min, max, ...(text ? { options: text.map((t, k) => [min + k, t]), format: undefined, parse: undefined } : { options: undefined, format: (v) => `${(v / by).toFixed(dec)}${unit ? ` ${unit}` : ''}`, parse: L.typed(by) }) };
}
export function multiParams(cur, mpc, links) {
  const I = (group, key, label, item, o = {}, index = null, section = 'common') => { const { dyn, ...r } = o; return { key, section, group, label, ...at('multi', M, 0, item, index), sendKey: key, ...once, ...r, ...(dyn ? { dynamic: dyn } : {}) }; }, off = (d) => ({ hidden: !g16(d, M.at(0x31)) });
  const eq = (key, label, item, o) => I('Total EQ', key, label, item, { ...o, dyn: off }), gain = { min: -12, max: 12, format: (v) => `${L.plus(v)} dB` }, hz = (min, max) => ({ min, max, ...num, format: (v) => `${v} Hz` });
  const link = (q) => {
    const G = `Q-Link ${q + 1}`, x = `q${q + 1}`, fx = (d) => g16(d, M.at(0x50, q)) === 1, target = (d) => g16(d, M.at(0x51, q)), Q = (key, label, item, o) => I(G, `${x}${key}`, label, item, o, q, 'qlink');
    const slot = (d) => { const e = g16(d, X.fxAt(Math.min(3, target(d)), 3)); return Array.from({ length: fxParams(e) }, (_, i) => [i, fxParam(e, i, mpc).label]); };
    return [
      Q('Assign', 'Assign', 0x50, { options: L.list(['PART', 'FX']) }),
      Q('Target', 'Target', 0x51, { options: [[0, 'ALL']], ...listed, dyn: (d) => ({ options: fx(d) ? L.list(['FX A', 'FX B', 'FX C', 'FX D']) : [[0, 'ALL'], ...Array.from({ length: X.partCount(d) }, (_, i) => [i + 1, `Part ${i + 1}`])] }) }),
      Q('Dest', 'Destination', 0x52, { options: L.list(L.QLINK_DESTS), ...listed, dyn: (d) => (fx(d) ? { options: slot(d) } : {}) }),
      Q('Change', 'Change', 0x53, { options: L.list(['REPLACE', 'OFFSET']), dyn: (d) => ({ hidden: fx(d) || g16(d, M.at(0x52, q)) >= L.DESTS.length }) }), Q('Min', 'Minimum', 0x54, { min: -100, max: 100, format: L.plus }), Q('Max', 'Maximum', 0x55, { min: -100, max: 100, format: L.plus }),
      Q('Ctrl', 'Controller', 0x56, { options: L.CTRL, ...listed, help: 'The MIDI controller that does the same' }), Q('Ch', 'MIDI channel', 0x57, { options: L.CH32, ...listed, dyn: (d) => ({ hidden: !fx(d) }) }),
    ];
  };
  const effect = (c) => {
    const G = `Effect ${'ABCD'[c]}`, x = `fx${'ABCD'[c]}`, E = (key, label, item, i, o) => ({ key: `${x}${key}`, section: 'fx', group: G, label, offset: X.fxAt(c, i), size: 2, get: (d) => g16(d, X.fxAt(c, i)), set: (d, v) => p16(d, X.fxAt(c, i), v), sendKey: `${x}${key}`, io: { fx: c, item, param: item === 0x50 ? i - 5 : null }, ...once, ...o });
    return [
      E('Type', 'Effect', 0x31, 3, { options: fxList(mpc), control: 'list', help: 'The unit sets its parameters anew: they are read again' }), E('On', 'Enable', 0x40, 4, SW), E('Mute', 'Mute', 0x20, 0, { ...SW, help: 'Not kept without the effects board' }), E('In', 'Input', 0x21, 1, { options: L.FX_IN }), E('Out', 'Output', 0x22, 2, { options: L.FX_OUT, ...listed }),
      ...Array.from({ length: X.FX_PARAMS }, (_, i) => E(`P${i + 1}`, `Parameter ${i + 1}`, 0x50, 5 + i, { min: -60, max: 1500, dynamic: (d) => fxParam(g16(d, X.fxAt(c, 3)), i, mpc) ?? { hidden: true } })),
    ];
  };
  return [
    I('Multi', 'number', 'Number', 0x08, { options: L.NUMBER, ...listed, help: 'The bank or program change that selects it' }), I('Multi', 'select', 'Multi Select', 0x02, { options: L.list(['OFF', 'BANK', 'PROG CHANGE']), help: 'What selects multis over MIDI' }), I('Multi', 'selectCh', 'Channel', 0x03, { options: L.CH32, ...listed, dyn: (d) => ({ hidden: !g16(d, M.at(0x02)) }) }),
    I('Multi', 'group', 'Group', 0x01, { min: 0, max: 127, ...num }), { key: 'parts', section: 'common', group: 'Multi', label: 'Parts', offset: 0, size: 1, readOnly: true, options: Array.from({ length: 129 }, (_, i) => [i, String(i)]), get: X.partCount, set: () => {}, ...once },
    I('Total EQ', 'eqOn', 'EQ', 0x31, SW), eq('eqOut', 'Output', 0x30, { options: L.list(['1 (MASTER)', '2', '3', '4']) }), eq('eqLoF', 'Low freq', 0x32, hz(20, 500)), eq('eqLoG', 'Low gain', 0x33, gain), eq('eqMidF', 'Mid freq', 0x34, hz(500, 4000)), eq('eqMidG', 'Mid gain', 0x35, gain), eq('eqHiF', 'High freq', 0x36, hz(4000, 9999)), eq('eqHiG', 'High gain', 0x37, gain),
    ...[0, 1, 2, 3].flatMap(effect), ...Array.from({ length: links }, (_, q) => link(q)).flat(),
    ...Array.from({ length: MAX_PARTS }, (_, i) => partParams(cur, i)).flat(),
  ];
}
function partParams(cur, i) {
  const b = X.partAt(i), N = i + 1, section = `part${N}`, there = (d) => X.partCount(d) > i, o0 = b + T.at(0x0a, 0);
  const I = (group, key, label, item, o = {}) => { const a = at('multi', T, b, item, 0); a.io.index = i; return guard({ key: `${key}_${N}`, section, group, label, ...a, sendKey: `${key}_${N}`, ...once, ...o }, there); };
  return [
    guard({ key: `prog_${N}`, section, group: 'Part', label: 'Program', ...byName(cur, 'programs', o0), io: { kind: 'multi', item: 0x0a, index: i, type: 's', name: o0 } }, there),
    I('Part', 'ch', 'MIDI channel', 0x10, { options: L.CH32, ...listed, set: (d, v) => X.setPartChannel(d, i, v) }), I('Part', 'pMute', 'Mute', 0x11, SW), I('Part', 'pSolo', 'Solo', 0x12, { ...SW, help: 'Mutes the others; needs a program in the part' }), I('Part', 'pGroup', 'Group', 0x1f, { min: 0, max: 127, ...num }),
    I('Mix', 'pLevel', 'Level', 0x13, LEVEL), I('Mix', 'pPan', 'Pan', 0x15, PAN), I('Mix', 'pOut', 'Output', 0x14, { options: L.PART_OUT, ...listed }), I('Mix', 'pFx', 'FX', 0x16, { options: L.PART_FX }), I('Mix', 'pSend', 'Send', 0x17, { ...SEND, dyn: (d) => ({ hidden: !g16(d, b + T.at(0x16, 0)) }) }),
    I('Keys', 'pTune', 'Tune', 0x18, TUNE), I('Keys', 'pLow', 'Low key', 0x1a, { ...KEY, dyn: (d) => ({ options: L.KEYS.slice(0, g16(d, b + T.at(0x1b, 0)) + 1) }) }), I('Keys', 'pHigh', 'High key', 0x1b, { ...KEY, dyn: (d) => ({ options: L.KEYS.slice(g16(d, b + T.at(0x1a, 0))) }) }), I('Keys', 'priority', 'Priority', 0x1c, { options: L.list(['LOW', 'NORMAL', 'HIGH', 'HOLD']), help: 'Which parts give up voices first' }),
    I('Keys', 'pFilter', 'MIDI filter', 0x40, { ...SW, set: (d, v) => X.setFilter(d, i, v), help: 'What its channel ignores: the MIDI filter page. Counts for every part on the channel' }),
  ];
}
/** What a MIDI channel ignores: a byte for each of 101 kinds of message. */
export const maskParams = () => L.FILTER_TYPES.map((t, i) => ({ key: `m${i}`, group: i < 5 ? 'Messages' : i < 37 ? 'Controllers 0 to 31' : i < 69 ? 'Controllers 64 to 95' : 'Controllers 96 to 127', label: t, offset: i, size: 1, options: [[0, 'PASS'], [1, 'IGNORE']], control: 'switch', sendKey: `m${i}` }));

// ------------------------------------------------------------------ samples
export function sampleParams() {
  const I = (group, key, label, item, o = {}, index = null) => { const a = H.at(item, index); return { key, group, label, offset: a, size: 4, get: (d) => g32(d, a), set: (d, v) => p32(d, a, v), sendKey: key, io: { kind: 'sample', item, index, type: H.type(item) }, ...o }; };
  const fact = (key, label, f, help) => ({ key, group: 'Recording', label, help, offset: 0, size: 1, readOnly: true, options: [[0, '']], get: () => 0, set: () => {}, dynamic: (d) => ({ options: [[0, f(d)]] }) }), len = (d) => g32(d, H.at(0x50)), rate = (d) => g32(d, H.at(0x51));
  const point = (group, key, label, item, index, o = {}) => I(group, key, label, item, { min: 0, max: 0x7fffffff, ...num, ...o, dynamic: (d) => ({ min: 0, max: Math.max(0, len(d) - 1), ...o.dyn?.(d) }) }, index);
  return [
    I('Sample', 'pitch', 'Original Note', 0x24, KEY), I('Sample', 'tune', 'Tune', 0x25, TUNE), I('Sample', 'play', 'Play mode', 0x26, { options: L.list(['NO LOOP', 'LOOP', 'ONE SHOT']) }), I('Sample', 'group', 'Group', 0x01, { min: 0, max: 127, ...num }),
    point('Trim', 'start', 'Start', 0x20, null), point('Trim', 'end', 'End', 0x21, null, { help: 'Its last sample' }),
    ...Array.from({ length: 8 }, (_, i) => {
      const G = `Loop ${i + 1}`, dyn = (d) => ({ hidden: X.loopCount(d) <= i }), x = `loop${i + 1}`;
      return [point(G, `${x}Start`, 'Start', 0x30, i, { dyn }), point(G, `${x}End`, 'End', 0x31, i, { dyn }), I(G, `${x}Lock`, 'Loop Lock', 0x33, { ...SW, dynamic: dyn, help: 'Moving one end moves the other' }, i), I(G, `${x}Tune`, 'Tune', 0x34, { min: -50, max: 50, format: (v) => `${L.plus(v)} ct`, dynamic: dyn }, i),
        I(G, `${x}Dir`, 'Direction', 0x35, { options: L.list(['FORWARDS', 'ALTERNATING']), dynamic: dyn }, i), I(G, `${x}Type`, 'Type', 0x36, { options: L.list(['LOOP IN RELEASE', 'LOOP UNTIL RELEASE']), dynamic: dyn }, i)];
    }).flat(),
    ...Array.from({ length: 32 }, (_, i) => { const G = `Region ${i + 1}`, dyn = (d) => ({ hidden: X.regionCount(d) <= i }); return [point(G, `region${i + 1}Start`, 'Start', 0x40, i, { dyn }), point(G, `region${i + 1}End`, 'End', 0x41, i, { dyn })]; }).flat(),
    fact('length', 'Length', (d) => `${len(d).toLocaleString('en')} samples`), fact('lasts', 'Lasts', (d) => `${(len(d) / Math.max(1, rate(d))).toFixed(2)} s`), fact('rate', 'Sampling rate', (d) => `${rate(d).toLocaleString('en')} Hz`), fact('bits', 'Bits', (d) => String(g32(d, H.at(0x52)))), fact('channels', 'Channels', (d) => (g32(d, H.at(0x55)) === 2 ? 'Stereo' : 'Mono')),
  ].map((p) => ({ ...once, ...p }));
}

// ------------------------------------------------------------------ the unit's own settings: [key, group, label, section to set, item, index, type, options...]
export function setupTable(mpc) {
  const A = [], add = (group, key, label, sec, item, type, o = {}, index = null) => A.push({ group, key, label, sec, item, type, index, o }), sys = (g, k, l, i, t, o, x) => add(g, k, l, 0x06, i, t, o, x), rec = (k, l, i, t, o) => add('Recording', k, l, 0x32, i, t, o), sw = (t) => ({ options: L.list(t) }), out = { options: L.OFFON };
  sys('Play', 'playMode', 'Play Mode', 0x40, 'b', { ...sw(['MULTI', 'PROGRAM', 'SAMPLE', 'MUTED']), help: 'What notes play' }); sys('Play', 'progMonitor', 'Program Monitor', 0x41, 'b', { ...sw(['MULTI', 'PROGRAM(OMNI)']), help: 'What plays while programs are edited on the unit' }); sys('Play', 'sampMonitor', 'Sample Monitor', 0x42, 'b', sw(['MULTI', 'PROGRAM', 'SAMPLE(OMNI)']));
  sys('Play', 'masterLevel', 'Master Level', 0x04, 'b', sw([-42, -36, -30, -24, -18, -12, -6, 0].map((v) => `${v} dB`))); sys('Play', 'masterTune', 'Master Tune', 0x03, 'sw', TUNE);
  sys('MIDI', 'progChange', 'Program Change', 0x4c, 'b', { ...out, help: 'Whether program changes are followed' }); sys('MIDI', 'qlinkLocal', 'Q-Link local', 0x06, 'b', out); if (!mpc) { sys('MIDI', 'outA', 'MIDI out A', 0x05, 'b', sw(['OUT', 'A-THRU', 'B-THRU']), 0); sys('MIDI', 'outB', 'MIDI out B', 0x05, 'b', sw(['OUT', 'A-THRU', 'B-THRU']), 1); }
  if (!mpc) { sys('PLAY key', 'playNote', 'Note', 0x48, 'b', KEY); sys('PLAY key', 'playVel', 'Velocity', 0x49, 'b', { min: 0, max: 127 }); sys('PLAY key', 'playCh', 'MIDI channel', 0x4a, 'b', { options: L.CH32, control: 'list' }); sys('PLAY key', 'playEcho', 'Echo', 0x4b, 'b', { ...out, help: 'The key is sent over MIDI too' }); }
  sys('Display', 'noteDisplay', 'Note Display', 0x12, 'b', sw(['NOTE NUMBER', 'NOTE NAME'])); sys('Display', 'sort', 'Item sort', 0x1b, 'b', sw(['NAME', mpc ? 'CHRONIC' : 'CHRON'])); if (!mpc) sys('Display', 'contrast', 'Display Contrast', 0x11, 'b', { min: 1, max: 20 });
  sys('Display', 'date', 'Date', 0x13, 'b', sw(['DDMMYY', 'MMDDYY', 'YYMMDD'])); sys('Display', 'time', 'Time', 0x14, 'b', sw(['12 H', '24 H'])); sys('Display', 'waveScale', 'Waveform scale', 0x18, 'b', sw(['LINEAR', 'LOG'])); sys('Display', 'waveView', 'Waveform view', 0x19, 'b', sw(['RECTIFIED', 'BIPOLAR'])); sys('Display', 'waveFill', 'Waveform fill', 0x1a, 'b', out);
  sys('Digital', 'clock', 'System Clock', 0x30, 'b', { ...sw(['44.1kHz', '48kHz', '96kHz']), help: 'Counts after the unit is switched off and on' }); sys('Digital', 'sync', 'Digital Out Sync', 0x31, 'b', sw(['INTERNAL', 'DIGITAL IN', 'ADAT IN', 'WORDCLOCK'])); sys('Digital', 'format', 'Digital type', 0x32, 'b', sw(['PROFESSIONAL', 'CONSUMER'])); sys('Digital', 'adat', 'ADAT out 1/2', 0x33, 'b', sw(['L/R', '1/2']));
  sys('System', 'defaults', 'Default items', 0x07, 'b', { ...out, help: 'An empty program and multi are made when it starts' }); sys('System', 'autoload', 'Autoload', 0x4d, 'b', { ...out, help: 'It loads the disk folder AUTOLOAD when it starts' }); sys('System', 'scsi', 'SCSI self ID', 0x02, 'b', { options: Array.from({ length: 8 }, (_, i) => [i, String(i)]), control: 'list' }); sys('System', 'midiFile', 'MIDI file type', 0x08, 'b', sw(['0', '1']));
  sys('System', 'cdSpeed', 'CD-R write speed', 0x09, 'b', { options: [1, 2, 3, 4, 5, 6, 7].map((v) => [v, ['x2', 'x4', 'x6', 'x8', 'x12', 'x16', 'MAX'][v - 1]]) }); sys('System', 'cdMode', 'CD-R write mode', 0x0a, 'b', sw(['TEST+WRITE', 'TEST ONLY', 'WRITE ONLY'])); sys('System', 'panelLock', 'Panel lock', 0x10, 'b', { ...out, help: 'ON: the keys of the unit do nothing until this is OFF again' });
  if (mpc) { sys('Pads', 'padMode', 'Pad Assign', 0x50, 'b', sw(['DEFAULT', 'CHROMATIC'])); sys('Pads', 'padCh', 'Pad MIDI channel', 0x51, 'b', { options: L.CH32.slice(0, 16), control: 'list' }); sys('Pads', 'padStart', 'Chromatic from', 0x54, 'b', { ...KEY, readOnly: true, help: 'It can be read, not set, over MIDI' }); }
  rec('recIn', 'Input', 0x01, 'b', sw(mpc ? ['ANALOG IN', 'DIGITAL IN', 'MAIN OUT', 'ADAT 1/2', 'ADAT 3/4', 'ADAT 5/6', 'ADAT 7/8', 'INTERNAL(ANALOG)', 'INTERNAL(DIGITAL)'] : ['ANALOGUE', 'DIGITAL', 'MAIN OUT', 'ADAT 1-2', 'ADAT 3-4', 'ADAT 5-6', 'ADAT 7-8'])); rec('recMode', 'Mode', 0x02, 'b', sw(['STEREO', 'MONO L', 'MONO R', 'L-R MIX'])); rec('recMon', 'Monitor', 0x03, 'b', out);
  rec('recBits', 'Bit depth', 0x08, 'b', sw(['16 bit', '24 bit'])); rec('recTime', 'Time', 0x04, 'd', { min: 0, max: 9999, ...num, format: (v) => (v ? `${v} s` : 'MANUAL'), help: '0: until it is stopped. Kept below what fits in its memory' }); rec('recNote', 'Original note', 0x05, 'b', KEY); rec('recTrig', 'Record start', 0x07, 'b', sw(mpc ? ['MANUAL', 'THRESHOLD', 'MIDI'] : ['OFF', 'AUDIO', 'MIDI'])); rec('recThr', 'Threshold', 0x06, 'sb', { min: -63, max: 0, format: (v) => `${v} dB` });
  rec('recPre', 'Pre-recording time', 0x09, 'w', { min: 0, max: 999, ...num, format: (v) => `${v} ms` }); rec('recNorm', 'Auto normalise', 0x13, 'b', out);
  if (mpc) for (let i = 0; i < 16; i++) sys('Pad sensitivity', `padSens${i}`, `Pad ${i + 1}`, 0x52, 'b', { min: 0, max: 100, format: (v) => `${100 + v}%` }, i);
  if (mpc) L.PADS.forEach((t, i) => sys(`Default notes ${t[0]}`, `padNote${t}`, t, 0x53, 'b', KEY, i));
  let o = X.NAME; for (const s of A) { s.at = o; o += 2; } return { items: A, size: o };
}
export const setupParams = (S) => S.items.map((s) => ({ key: s.key, group: s.group, section: /^Default notes|^Pad/.test(s.group) ? 'pads' : s.group === 'Recording' ? 'record' : 'unit', label: s.label, offset: s.at, size: 2, get: (d) => g16(d, s.at), set: (d, v) => p16(d, s.at, v), sendKey: s.key, item: s, ...once, ...s.o }));
