// The settings of a program, a multi with its effects, a sample and the unit itself on the pages of the Akai S5000 / S6000 editor.
// Where each stands: akai-s5000-protocol.js. Labels as on the unit's screen (OS 2.14).
import * as X from './akai-s5000-protocol.js';
import * as L from './akai-s5000-lists.js';
import { TYPES, SLOT_TYPES, SLOT_NAMES, CHANNELS, fxParam } from './akai-s5000-fx.js';

const { g16, p16, g32, p32, P, K, Z, T } = X;
const once = { generator: false }, listed = { control: 'list', ...once }, num = { control: 'number', input: 'number', ...once };
const PCT = { min: 0, max: 100 }, BI = { min: -100, max: 100, format: L.plus }, SW = { options: L.OFFON }, KEY = { options: L.KEYS, ...listed }, PAN = { min: 14, max: 114, format: L.PAN }, SEMI = { min: -36, max: 36, format: L.plus }, FINE = { min: -50, max: 50, format: L.plus }, SRC = { options: L.list(L.SOURCES), ...listed };
const val = (o) => ({ offset: o, size: 2, get: (d) => g16(d, o), set: (d, v) => p16(d, o, v) });
const guard = (p, there) => ({ ...p, get: (d) => (there(d) ? p.get(d) : p.options?.[0]?.[0] ?? p.min ?? 0), set: (d, v) => { if (there(d)) p.set(d, v); }, dynamic: (d, ctx) => (there(d) ? p.dyn?.(d, ctx) ?? {} : { hidden: true }) });
/** A choice among names the unit holds; one it has not stays in the list, marked. The unit puts a ? before a sample it lacks. */
const byName = (cur, what, o) => {
  const now = (d) => X.gName(d, o), l = (d) => ['', ...new Set([...(cur.cat?.[what] ?? []).map((x) => x.name), ...(now(d) ? [now(d)] : [])])];
  return { offset: o, size: 1, options: [[0, 'None']], control: 'list', ...once, get: (d) => Math.max(0, l(d).indexOf(now(d))), set: (d, v) => { const n = l(d)[v]; if (n !== undefined) X.pName(d, n, o); }, dyn: (d) => ({ options: l(d).map((n, i) => [i, !i ? 'None' : cur.cat && !cur.cat[what].some((x) => x.name === n) ? `${n} (not in the unit)` : n]) }) };
};

// ------------------------------------------------------------------ programs
export function programParams(cur) {
  const I = (group, key, label, item, o = {}, n = null, section = 'common') => { const { dyn, ...r } = o; return { key, section, group, label, ...val(P.at(item, n)), sendKey: key, io: { kind: 'program', item, n, type: P.map.get(item).type }, ...r, ...(dyn ? { dynamic: dyn } : {}) }; };
  const user = (d) => ({ hidden: g16(d, P.at(0x32)) !== 0 }), porta = (d) => ({ hidden: !g16(d, P.at(0x45)) }), clocked = (on) => (d) => ({ hidden: !!g16(d, P.at(0x5e, 2)) !== on });
  const pair = (group, key, label, src, amt, n, help) => [I(group, `${key}Src`, label, src, { ...SRC, ...(help ? { help } : {}) }, n), I(group, `${key}Amt`, 'Amount', amt, BI, n)];
  const lfo = (n) => { const G = `LFO ${n}`, x = `lfo${n}`, hid = n === 2 ? { dyn: clocked(false) } : {}; return [
    I(G, `${x}Rate`, 'Rate', 0x50, { ...PCT, ...hid }, n), I(G, `${x}Delay`, 'Delay', 0x51, PCT, n), I(G, `${x}Depth`, 'Depth', 0x52, PCT, n), I(G, `${x}Wave`, 'Waveform', 0x53, { options: L.LFO_WAVE }, n),
    ...(n === 1 ? [I(G, 'lfo1Sync', 'LFO Sync', 0x54, { ...SW, help: 'All notes share one LFO' }, 1), I(G, 'lfo1Wheel', 'Modwheel', 0x5c, { ...PCT, help: 'Depth the mod wheel adds' }, 1), I(G, 'lfo1Touch', 'Aftertouch', 0x5d, { ...PCT, help: 'Depth aftertouch adds' }, 1)]
      : [I(G, 'lfo2Retrig', 'LFO Re-trigger', 0x55, SW, 2), I(G, 'lfo2Clock', 'MIDI CLOCK', 0x5e, { ...SW, help: 'ON: it follows the MIDI clock' }, 2), I(G, 'lfo2Div', 'Clock Division', 0x5f, { options: L.DIVISION, ...listed, dyn: clocked(true) }, 2)]),
    ...pair(`${G} modulation`, `${x}RateMod`, 'Rate Mod', 0x56, 0x57, n), ...pair(`${G} modulation`, `${x}DelayMod`, 'Delay Mod', 0x58, 0x59, n), ...pair(`${G} modulation`, `${x}DepthMod`, 'Depth Mod', 0x5a, 0x5b, n)]; };
  return [
    I('Program', 'number', 'Program number', 0x0a, { options: L.NUMBER, ...listed, help: 'The program change that chooses it' }), { key: 'count', section: 'common', group: 'Program', label: 'Keygroups', offset: 0, size: 1, readOnly: true, options: Array.from({ length: X.MAX_KG + 1 }, (_, i) => [i, String(i)]), get: X.kgCount, set: () => {}, ...once }, I('Program', 'xfade', 'Kgrp Xfade', 0x0d, { ...SW, ...once, help: 'Keygroups that share keys fade into one another' }),
    I('Output', 'loudness', 'Loudness', 0x20, PCT), I('Output', 'velSens', 'Velocity Sens', 0x21, BI),
    ...two((n) => pair('Amp modulation', `amp${n}`, `Amp Mod ${n}`, 0x22, 0x23, n)), ...three((n) => pair('Pan modulation', `pan${n}`, `Pan Mod ${n}`, 0x24, 0x25, n)),
    I('Tune', 'semi', 'Semitone Tune', 0x30, SEMI), I('Tune', 'fine', 'Fine Tune', 0x31, FINE), I('Tune', 'scale', 'Tune Template', 0x32, { options: L.SCALES, ...once }), I('Tune', 'scaleKey', 'Key', 0x34, { options: L.list(L.NOTES), ...once }),
    ...L.NOTES.map((_, i) => I('User tuning', `user${i}`, `Key +${i}`, 0x33, { ...FINE, format: (v) => `${L.plus(v)} ct`, ...once, dyn: (d) => ({ ...user(d), label: L.NOTES[(g16(d, P.at(0x34)) + i) % 12] }) }, i)),
    I('Pitch bend', 'bendUp', 'Pitchbend Up', 0x40, { min: 0, max: 24, ...once }), I('Pitch bend', 'bendDown', 'Pitchbend Down', 0x41, { min: 0, max: 24, ...once }), I('Pitch bend', 'bendMode', 'Bend Mode', 0x42, { options: L.list(['NORMAL', 'HELD']), ...once, help: 'HELD: only notes held down bend' }), I('Pitch bend', 'touch', 'Aftertouch', 0x43, { min: -12, max: 12, format: L.plus, help: 'Semitones at full pressure' }),
    I('Portamento', 'legato', 'Mono Legato', 0x44, { ...SW, ...once }), I('Portamento', 'porta', 'Portamento', 0x45, SW), I('Portamento', 'portaMode', 'Port. Mode', 0x46, { options: L.list(['TIME', 'RATE']), dyn: porta }), I('Portamento', 'portaTime', 'Port. Time', 0x47, { ...PCT, dyn: porta }),
    ...lfo(1), ...lfo(2),
    I('Keygroup modulation sources', 'pitch1Src', 'Pitch Mod 1', 0x70, { ...SRC, help: 'How far: in each keygroup' }, 1), I('Keygroup modulation sources', 'pitch2Src', 'Pitch Mod 2', 0x70, SRC, 2), I('Keygroup modulation sources', 'kAmpSrc', 'Amp Mod', 0x71, SRC, 1), ...three((n) => [I('Keygroup modulation sources', `filt${n}Src`, `Filter Mod Input ${n}`, 0x72, SRC, n)]),
    ...Array.from({ length: X.MAX_KG }, (_, k) => keygroupParams(cur, k)).flat(),
  ];
}
const two = (f) => [1, 2].flatMap(f), three = (f) => [1, 2, 3].flatMap(f);
function keygroupParams(cur, k) {
  const N = k + 1, section = `kg${N}`, there = (d) => X.kgCount(d) > k, b = X.kgAt(k);
  const I = (group, key, label, item, o = {}, n = null) => guard({ key: `${key}_${N}`, section, group, label, ...val(b + K.at(item, n)), sendKey: `${key}_${N}`, io: { kind: 'keygroup', item, n, kg: k, type: K.map.get(item).type }, ...o }, there);
  const src = (item, n) => (d) => ({ help: `Source: ${L.SOURCES[g16(d, P.at(item, n))] ?? '?'} (Program tab)` });
  const zone = (z) => {
    const G = `Zone ${z}`, x = `z${z}`, o = X.zoneAt(k, z), Y = (key, label, item, m) => guard({ key: `${x}${key}_${N}`, section, group: G, label, ...val(o + Z.at(item)), sendKey: `${x}${key}_${N}`, io: { kind: 'zone', item, n: z, kg: k, type: Z.map.get(item).type }, ...m }, there);
    return [
      guard({ key: `${x}Sample_${N}`, section, group: G, label: 'Sample', ...byName(cur, 'samples', o), io: { kind: 'zone', item: 1, n: z, kg: k, type: 't', name: o } }, there),
      Y('Level', 'Level', 0x02, BI), Y('Pan', 'Pan', 0x03, PAN), Y('Semi', 'Semi', 0x07, SEMI), Y('Fine', 'Fine', 0x06, FINE), Y('Filter', 'Filt', 0x05, BI), Y('Out', 'Out', 0x04, { options: L.ZONE_OUT, ...listed, help: 'MULTI: as the part of the multi says' }), Y('Kbd', 'Kbd', 0x08, { ...SW, ...once, help: 'OFF: every key plays the same pitch' }),
      Y('Play', 'Playback', 0x09, { options: L.ZONE_PLAY, ...listed }), Y('Start', 'V>St', 0x0a, { min: -9999, max: 9999, ...num, help: 'How far velocity moves its start, in samples' }), Y('Low', 'Low velocity', 0x0c, { min: 0, max: 127, ...once }), Y('High', 'High velocity', 0x0b, { min: 0, max: 127, ...once }), Y('Mute', 'Mute', 0x0d, { ...SW, ...once }), Y('Solo', 'Solo', 0x0e, { ...SW, ...once }),
    ];
  };
  return [
    I('Keys', 'low', 'Low key', 0x04, KEY), I('Keys', 'high', 'High key', 0x05, KEY), I('Keys', 'mute', 'Mute Group', 0x06, { options: L.GROUPS, ...listed, help: 'Keygroups of one group cut each other off' }), I('Keys', 'zXfade', 'Zone Xfade', 0x09, { ...SW, ...once, help: 'Zones that share velocities fade into one another' }),
    I('Pitch / Amp', 'kSemi', 'Semitone Tune', 0x10, SEMI), I('Pitch / Amp', 'kFine', 'Fine Tune', 0x11, FINE), I('Pitch / Amp', 'kLevel', 'Keygroup Level', 0x12, { options: L.KG_LEVEL }), I('Pitch / Amp', 'pitch1', 'Pitch Mod 1', 0x13, { ...BI, dyn: src(0x70, 1) }, 1), I('Pitch / Amp', 'pitch2', 'Pitch Mod 2', 0x13, { ...BI, dyn: src(0x70, 2) }, 2), I('Pitch / Amp', 'kAmp', 'Amp Mod', 0x14, { ...BI, dyn: src(0x71, 1) }, 1),
    I('Effects', 'fx', 'Override FX', 0x07, { options: L.FX_SEND, ...once, help: 'Sends the keygroup there instead of where its part goes. Needs the effects board' }), I('Effects', 'fxSend', 'FX Send Level', 0x08, { ...PCT, ...once, dyn: (d) => ({ hidden: !g16(d, b + K.at(0x07)) }) }),
    ...[1, 2, 3, 4].flatMap(zone),
    I('Filter', 'fMode', 'Mode', 0x20, { options: L.FILTERS, control: 'list' }), I('Filter', 'cutoff', 'Cutoff', 0x21, PCT), I('Filter', 'reso', 'Resonance', 0x22, { min: 0, max: 15 }), I('Filter', 'track', 'Keyboard Track', 0x23, SEMI), I('Filter', 'atten', 'Attenuation', 0x25, { options: L.ATTEN }), ...three((n) => [I('Filter', `fMod${n}`, `Mod Input ${n}`, 0x24, { ...BI, dyn: src(0x72, n) }, n)]),
    I('Amp envelope', 'aAttack', 'Attack', 0x50, PCT), I('Amp envelope', 'aDecay', 'Decay', 0x52, PCT), I('Amp envelope', 'aSustain', 'Sustain', 0x53, PCT), I('Amp envelope', 'aRelease', 'Release', 0x54, PCT), I('Amp envelope', 'aVelAtt', 'Velo>Attack', 0x51, BI), I('Amp envelope', 'aVelRel', 'On Vel>Rel', 0x55, BI), I('Amp envelope', 'aOffRel', 'Off Vel>Rel', 0x57, BI), I('Amp envelope', 'aScale', 'Keyscale', 0x56, BI),
    I('Filter envelope', 'fAttack', 'Attack', 0x30, PCT), I('Filter envelope', 'fDecay', 'Decay', 0x32, PCT), I('Filter envelope', 'fSustain', 'Sustain', 0x33, PCT), I('Filter envelope', 'fRelease', 'Release', 0x34, PCT), I('Filter envelope', 'fDepth', 'Filt Env Depth', 0x37, BI), I('Filter envelope', 'fVelAtt', 'Velo>Attack', 0x31, BI), I('Filter envelope', 'fVelRel', 'On Vel>Rel', 0x35, BI), I('Filter envelope', 'fOffRel', 'Off Vel>Rel', 0x38, BI), I('Filter envelope', 'fScale', 'Keyscale', 0x36, BI),
    ...[1, 2, 3, 4].flatMap((n) => [I('Aux envelope', `xR${n}`, `Rate ${n}`, 0x60, PCT, n), I('Aux envelope', `xL${n}`, `Level ${n}`, 0x63, PCT, n)]), I('Aux envelope', 'xVel1', 'Vel>Rate 1', 0x61, BI, 1), I('Aux envelope', 'xVel4', 'Vel>Rate 4', 0x61, BI, 4), I('Aux envelope', 'xKey', 'Keyboard>R2/R4', 0x62, BI), I('Aux envelope', 'xOff4', 'Off Vel>Rate 4', 0x64, BI, 4),
  ];
}

// ------------------------------------------------------------------ multis
export function multiParams(cur) {
  const board = (d) => !!g16(d, X.BOARD_AT);
  const effect = (c, s) => {
    const G = `${CHANNELS[c]}: ${SLOT_NAMES[c < 2 ? 0 : 1][s]}`, x = `fx${c}${s}`, types = SLOT_TYPES[c < 2 ? 0 : 1][s], type = (d) => g16(d, X.fxAt(c, s, 0)), section = `fx${c}`, no = (d) => ({ hidden: !board(d) });
    const E = (key, label, i, io, o) => ({ key: `${x}${key}`, section, group: G, label, ...val(X.fxAt(c, s, i)), sendKey: `${x}${key}`, io: { c, s, ...io }, ...once, dynamic: no, ...o });
    return [
      ...(types.length > 1 ? [E('Type', s === 3 ? 'Delay Type' : 'Mod FX Type', 0, { item: 0x30 }, { options: types.map((t) => [t, TYPES[t].name]), control: 'list', help: 'Its settings are read again after a change' })] : []),
      // the inputs and the output mix have no switch
      ...(types[0] === 15 || types[0] === 16 ? [] : [E('On', 'ACTIVE', 1, { item: 0x40 }, SW)]),
      ...Array.from({ length: Math.max(...types.map((t) => TYPES[t].params.length)) }, (_, i) => E(`P${i + 1}`, `Parameter ${i + 1}`, 2 + i, { item: 0x50, param: i }, { min: -9999, max: 9999, dynamic: (d) => (board(d) && fxParam(type(d), i, c)) || { hidden: true } })),
    ];
  };
  return [
    { key: 'number', section: 'common', group: 'Multi', label: 'Number', ...val(X.NUMBER_AT), options: L.NUMBER, ...listed, sendKey: 'number', io: { item: 0x31 }, help: 'The bank or program change that chooses it' },
    { key: 'parts', section: 'common', group: 'Multi', label: 'Parts', offset: 0, size: 1, readOnly: true, options: X.PARTS.map((n) => [n, String(n)]), get: X.partCount, set: () => {}, ...once, help: 'Chosen when a multi is made' },
    { key: 'board', section: 'common', group: 'Multi', label: 'Effects board', ...val(X.BOARD_AT), readOnly: true, options: [[0, 'Not fitted'], [1, 'Fitted']], set: () => {}, ...once },
    ...X.SLOTS.flatMap((slots, c) => [{ key: `mute${c}`, section: 'common', group: 'FX STATUS', label: ['FX1/RV1', 'FX2/RV2', 'RV 3', 'RV 4'][c], ...val(X.muteAt(c)), options: [[0, 'Sounds'], [1, 'Muted']], control: 'switch', sendKey: `mute${c}`, io: { c, item: 0x20 }, ...once, dynamic: (d) => ({ hidden: !board(d) }), help: 'Counts for every multi' }, ...Array.from({ length: slots }, (_, s) => effect(c, s)).flat()]),
    ...Array.from({ length: 128 }, (_, i) => partParams(cur, i)).flat(),
  ];
}
function partParams(cur, i) {
  const b = X.partAt(i), N = i + 1, section = `part${N}`, there = (d) => X.partCount(d) > i;
  const I = (group, key, label, item, o = {}) => guard({ key: `${key}_${N}`, section, group, label, ...val(b + T.at(item)), sendKey: `${key}_${N}`, io: { item, part: i }, ...once, ...o }, there);
  return [
    guard({ key: `prog_${N}`, section, group: 'Part', label: 'Program', ...byName(cur, 'programs', b), io: { item: 0x33, part: i, name: b } }, there), I('Part', 'ch', 'MIDI channel', 0x10, { options: L.CH32, ...listed }), I('Part', 'pMute', 'Mute', 0x11, SW), I('Part', 'pSolo', 'Solo', 0x12, { ...SW, help: 'Mutes the other parts' }),
    I('Mix', 'pLevel', 'Level', 0x13, PCT), I('Mix', 'pPan', 'Pan', 0x15, PAN), I('Mix', 'pOut', 'Out', 0x14, { options: L.PART_OUT, ...listed }), I('Mix', 'pFx', 'FX', 0x16, { options: L.FX_SEND, help: 'Needs the effects board' }), I('Mix', 'pSend', 'Send', 0x17, { ...PCT, dyn: (d) => ({ hidden: !g16(d, b + T.at(0x16)) }) }),
    I('Keys', 'pSemi', 'Tran', 0x19, { min: 0, max: 72, format: (v) => L.plus(v - 36), help: 'Semitones' }), I('Keys', 'pFine', 'Fine', 0x18, { min: 0, max: 100, format: (v) => L.plus(v - 50) }), I('Keys', 'pLow', 'Low key', 0x1a, KEY), I('Keys', 'pHigh', 'High key', 0x1b, KEY),
  ];
}

// ------------------------------------------------------------------ samples
export function sampleParams() {
  const I = (group, key, label, o = {}) => ({ key, group, label, offset: X.sAt(key), size: 4, get: (d) => g32(d, X.sAt(key)) | 0, set: (d, v) => p32(d, X.sAt(key), v), sendKey: key, io: { key }, ...once, ...o });
  const fact = (key, label, f) => ({ key, group: 'Recording', label, offset: 0, size: 1, readOnly: true, options: [[0, '']], get: () => 0, set: () => {}, ...once, dynamic: (d) => ({ options: [[0, f(d)]] }) }), len = (d) => g32(d, X.sAt('length')), rate = (d) => g32(d, X.sAt('rate'));
  const point = (group, key, label, o) => I(group, key, label, { min: 0, max: 0x0fffffff, ...num, dynamic: (d) => ({ min: 0, max: len(d) }), ...o });
  return [
    I('Sample', 'pitch', 'Original Note', KEY), I('Sample', 'semi', 'Semitone Tune', SEMI), I('Sample', 'fine', 'Fine Tune', FINE), I('Sample', 'play', 'Playback', { options: L.list(L.PLAYBACK), ...listed }),
    point('Trim', 'start', 'Start'), point('Trim', 'end', 'End'), point('Loop', 'loopStart', 'Loop start', { help: 'Kept at least 16 samples before its end' }), point('Loop', 'loopEnd', 'Loop end', { help: 'Moving it moves the whole loop' }),
    fact('length', 'Length', (d) => `${len(d).toLocaleString('en')} samples`), fact('lasts', 'Lasts', (d) => `${(len(d) / Math.max(1, rate(d))).toFixed(2)} s`), fact('rate', 'S/Rate', (d) => `${rate(d).toLocaleString('en')} Hz`), fact('channels', 'Channels', (d) => (g32(d, X.sAt('channels')) === 2 ? 'Stereo' : 'Mono')), fact('type', 'Kept in', (d) => (g32(d, X.sAt('type')) ? 'VIRTUAL (disk)' : 'RAM')),
  ];
}

// ------------------------------------------------------------------ the unit
export const FILTERS = ['NOTE ON', 'AFTERTOUCH', 'WHEELS', 'MIDI VOLUME'], UNKNOWN = -1;
const FACTS = ['model', 'version', 'sub', 'wave', 'cpu', 'total', 'free'], M0 = X.NAME + 4, F0 = M0 + 10, I0 = F0 + 2 * 4 * 32;
export const SETUP_SIZE = I0 + 4 * FACTS.length, modeAt = X.NAME, lockAt = X.NAME + 2, midiAt = (i) => M0 + 2 * i, filterAt = (type, ch) => F0 + 2 * (32 * type + ch), factAt = (k) => I0 + 4 * FACTS.indexOf(k);
/** The settings of section 04, in the order of their items (01-05). It takes them, but does not tell them. */
export const MIDI_ITEMS = [
  { key: 'progChange', label: 'Program Change', options: L.OFFON, help: 'Whether program changes are followed' }, { key: 'multiSelect', label: 'Multi Select', options: L.list(['OFF', 'PROG CHANGE', 'BANK']), help: 'What chooses multis over MIDI' }, { key: 'multiCh', label: 'Multi Slct Ch', options: L.CH32 },
  { key: 'extApm', label: 'Ext APM Cont', options: Array.from({ length: 128 }, (_, i) => [i, String(i)]), help: 'The controller behind the source EXTERNAL' }, { key: 'touchType', label: 'Aftertouch', options: L.list(['CHANNEL', 'POLYPHONIC']) },
];
export function setupParams() {
  const none = [UNKNOWN, 'Not known'], fact = (key, label, f) => ({ key, section: 'unit', group: 'About', label, offset: factAt(key), size: 4, readOnly: true, options: [[0, '']], get: () => 0, set: () => {}, ...once, dynamic: (d) => ({ options: [[0, f(g32(d, factAt(key)), d)]] }) }), mb = (v) => `${(v / 1048576).toFixed(1)} MB`;
  return [
    { key: 'mode', section: 'unit', group: 'Panel', label: 'Mode', ...val(modeAt), options: [[0, 'MULTI'], [1, 'EDIT PROGRAM'], [2, 'EDIT SAMPLE']], ...once, sendKey: 'mode', io: { sec: 2, item: 0x10 }, dynamic: (d) => (g16(d, modeAt) < 0 ? { options: [none, [0, 'MULTI'], [1, 'EDIT PROGRAM'], [2, 'EDIT SAMPLE']] } : {}), help: 'The page it shows, and what notes play: the multi, the program or the sample' },
    { key: 'lock', section: 'unit', group: 'Panel', label: 'Panel lock', ...val(lockAt), options: L.OFFON, ...once, sendKey: 'lock', io: { sec: 2, item: 0x11 }, help: 'ON: its keys do nothing until this is OFF again' },
    ...MIDI_ITEMS.map((m, i) => ({ key: m.key, section: 'unit', group: 'MIDI setup', label: m.label, ...val(midiAt(i)), options: [none, ...m.options], ...listed, sendKey: m.key, io: { sec: 4, item: i + 1 }, ...(m.help ? { help: m.help } : {}) })),
    fact('model', 'Model', (v) => (v ? 'S6000' : 'S5000')), fact('version', 'OS', (v, d) => `${v >> 7}.${String(v & 127).padStart(2, '0')}${g32(d, factAt('sub')) ? `.${g32(d, factAt('sub'))}` : ''}`), fact('total', 'Memory', mb), fact('free', 'Free', mb), fact('wave', 'Wave free', (v) => `${v}%`), fact('cpu', 'CPU free', (v) => `${v}%`),
    ...L.CH32.flatMap(([ch, t]) => FILTERS.map((f, type) => ({ key: `f${type}_${ch}`, section: 'filter', group: ch < 16 ? 'MIDI IN A' : 'MIDI IN B', label: `${t} ${f}`, ...val(filterAt(type, ch)), options: [none, [0, 'Pass'], [1, 'Ignore']], ...listed, sendKey: `f${type}_${ch}`, io: { filter: type, ch } }))),
  ];
}
export const setupLayout = [{ group: 'Panel' }, { group: 'MIDI setup' }, { group: 'About' }, ...['MIDI IN A', 'MIDI IN B'].map((group, p) => ({ group, wide: true, columns: FILTERS, rows: Array.from({ length: 16 }, (_, i) => ({ label: L.CH32[16 * p + i][1], keys: FILTERS.map((_, t) => `f${t}_${16 * p + i}`) })) }))];
