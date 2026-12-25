// Roland SPD-SX: every value of a kit and of the setup with the texts of its display (roland-spdsx-data.js, run from the unit's own OS).
import { noteName } from '../../core/music.js';
import * as D from './roland-spdsx-data.js';
import * as F from './roland-spdsx-files.js';

const { get, put } = F, upTo = (n) => Array.from({ length: n }, (_, i) => i);
const KEEP = /^(FX\d?|SW|MIDI|CC|PC|LCD|FS\d?|LFO|V-LINK|USB|USB-MIDI|I\/F|CH|EQ|TRIG\d?|CTRL\d?|RX|W\/F|DRIVE|V)$/;
/** A label of the display in sentence case, its short words as they are. */
export const nice = (t) => { const s = t.replace(/\bSW\b/, '').replace(/\s+/g, ' ').trim().split(' ').map((w) => (KEEP.test(w) && w !== 'DRIVE' ? w : w.toLowerCase())).join(' '); return s[0].toUpperCase() + s.slice(1); };

// ---------------------------------------------------------------- the waves and kits of the open drive
let waves = new Map(), order = [], tags = [], kitNames = new Map();
export const number = (n) => String(n + 1).padStart(5, '0');
export function setWaves(map, list, tagNames) { waves = map ?? new Map(); order = list ?? [...waves.keys()]; tags = tagNames ?? []; }
export function setKits(list) { kitNames = new Map((list ?? []).map((k) => [k.k, k.name])); }
export const hasWaves = () => waves.size > 0;
export const waveName = (n) => waves.get(n)?.name ?? '';
export const waveText = (n) => (n < 0 ? '---' : `${number(n)} ${waveName(n)}`.trim());
export const waveList = () => order.map((n) => [n, waveName(n)]);
export const tagText = (t) => tags[t] || `Tag ${t + 1}`;
export const tagRows = () => upTo(20).map((t) => [t, tagText(t)]);
const inTag = (t) => order.filter((n) => waves.get(n)?.tag === t);
const TABLE_LIMIT = 800; // more waves than this: the table's lists hold the waves of the same tag
const options = (list, now, none = true) => { const l = [...(none ? [[-1, '---']] : []), ...list.map((n) => [n, waveText(n)])]; return l.some(([n]) => n === now) ? l : [...l, [now, waveText(now)]]; };
export const kitText = (k) => `${String(k + 1).padStart(3, '0')} ${kitNames.get(k) ?? ''}`.trim();
const kitRows = (none) => [...(none ? [[-1, '---']] : []), ...upTo(F.KITS).map((k) => [k, kitText(k)])];

// ---------------------------------------------------------------- a row of the data file as a parameter's shape
const LISTED = new Set(['PadType', 'VLinkCh', 'LinkPad0', 'LinkPad1']);
export function shape([tag, min, max, , , t]) {
  if (tag === 'NoteNum') return { options: [[-1, 'OFF'], ...upTo(128).map((n) => [n, `${n} ${noteName(n)}`])], control: 'list' };
  if (tag === 'KitChainBank') return { options: upTo(8).map((n) => [n, String.fromCharCode(65 + n)]) };
  if (t === 0) return { min, max };
  if (t === 'tempo') return { min, max, format: (v) => (v / 10).toFixed(1), unit: '' };
  if (typeof t === 'string') return { min, max, format: (v) => `${v}${t}` };
  const list = D.LISTS[t - 1].split('|'), last = list.at(-1);
  if (last === 'ON' && list.length === 2) return { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
  if (tag === 'GateTime' || (!LISTED.has(tag) && list.length >= 10 && /^[LRD]?[+-]?\d/.test(list[0]) && /^[LRD]?[+-]?\d/.test(last) && !last.includes('/'))) return { min, max, format: (v) => list[v - min] ?? String(v) };
  return { options: list.map((x, i) => [min + i, x]), control: 'list' };
}
const value = (at) => ({ size: 2, signed: true, offset: 2 * at });
const plain = (row, at, key, group, section, more = {}) => ({ key, label: nice(row[4]), group, section, ...value(at), ...shape(row), ...more });

// ---------------------------------------------------------------- effects
/** Sync switches: the value after one is the free time or rate, the next one its note value. */
export function synced(type, i, valueOf) {
  const label = (k) => (k < 0 ? '' : F.fxRow(type, k)[3] ?? '');
  if (/SYNC SW$/.test(label(i - 1))) return !valueOf(i - 1);
  if (/SYNC SW$/.test(label(i - 2)) && label(i) === label(i - 1)) return !!valueOf(i - 2);
  return true;
}
/** The values of an effect block: one parameter for each value any of its types has, shown while such a type is chosen. */
function fxParams(key, group, section, sw) {
  const fx = F.FX[key], seen = new Map();
  D.EFFECTS.forEach(([, rows], t) => rows.forEach((row, i) => { const k = `${i}|${row[3]}|${row[0]}|${row[1]}|${row[4]}`; if (!seen.has(k)) seen.set(k, { row, i, types: new Set() }); seen.get(k).types.add(t); }));
  return [
    ...(sw == null ? [] : [{ key: `${key}.on`, label: 'On', group, section, ...value(sw), options: [[0, 'Off'], [1, 'On']], control: 'switch' }]),
    { key: `${key}.type`, label: 'Type', group, section, ...value(fx.type), options: D.EFFECTS.map(([n], i) => [i, n]), relayout: true, control: 'list', help: 'Another type starts with the SPD-SX\'s own first values', set: (d, v) => { if (get(d, fx.type) !== v) F.setFxType(d, fx, v); } },
    ...[...seen.values()].map(({ row, i, types }) => {
      const sync = /SYNC SW$/.test(row[3]);
      return {
        key: `${key}.${i}.${row[3].toLowerCase().replace(/[^a-z0-9]+/g, '')}.${row[1]}.${row[4]}`, label: nice(row[3].replace(/ SYNC SW$|^SYNC SW$/, (m) => (m === 'SYNC SW' ? 'Sync' : ' sync'))), group, section, ...value(fx.prm(i)), ...shape(['', ...row]),
        ...(sync ? { relayout: true, help: 'On: a note value of the kit tempo. Off: a free time or rate' } : {}),
        dynamic: (d) => { const t = get(d, fx.type); return { hidden: !types.has(t) || !synced(t, i, (k) => get(d, fx.prm(k))) }; },
      };
    }),
  ];
}

// ---------------------------------------------------------------- a kit
const P = (tag) => F.indexOf(D.PAD, tag), LAST = F.KIT - 1;
export const padOf = (d) => (d[LAST] < F.PADS ? d[LAST] : 0);
/** [tag, key, label, group, help] */
const PAD_ROWS = [
  ['WvLevel', 'level', 'Volume', 'Main wave'], ['WvPan', 'pan', 'Pan', 'Main wave'],
  ['SubWvLevel', 'sublevel', 'Volume', 'Sub wave'], ['SubWvPan', 'subpan', 'Pan', 'Sub wave'],
  ['PlayMode', 'template', 'Template', 'Playing', 'The kind of pad the SPD-SX shows'], ['TrigType', 'trig', 'Trigger type', 'Playing', 'ALT: a second hit stops the wave'],
  ['Loop', 'loop', 'Loop', 'Playing', 'ON: until it is stopped. x2 to x8: so many times'], ['GateTime', 'gate', 'Gate', 'Playing'], ['Dynamics', 'dyn', 'Dynamics', 'Playing', 'Off: every hit plays at full volume'],
  ['VoiceAsgn', 'poly', 'Poly/Mono', 'Playing', 'MONO: a new hit cuts the last one off'], ['MuteGrp', 'mute', 'Mute group', 'Playing', 'Pads of one group cut each other off'], ['TempoSync', 'sync', 'Tempo sync', 'Playing', 'The wave follows the kit tempo'],
  ['Reverse', 'reverse', 'Reverse', 'Playing', 'Plays the wave backwards'], ['OutAsgn', 'out', 'Output', 'Output', 'KIT FX1 and KIT FX2 send the pad through a kit effect'],
  ['NoteNum', 'note', 'MIDI note', 'MIDI', 'The note the pad sends and is played by'], ['PadMidiCh', 'ch', 'MIDI channel', 'MIDI', 'GLOBAL: the channel of the setup'], ['MidiCtrl', 'ext', 'Ext ctrl', 'MIDI'],
];
export function kitParams() {
  const K = (tag, group, more) => plain(D.KIT[F.kitAt(tag)], F.kitAt(tag), tag.toLowerCase(), group, 'kit', more);
  const at = (d, p, i) => F.padAt(p) + i;
  const cell = (tag, key, label, group, help, prefix, section, padFn) => { const i = P(tag); return { key: prefix + key, label, group, section, offset: 0, ...shape(D.PAD[i]), ...(help ? { help } : {}), get: (d) => get(d, at(d, padFn(d), i)), set: (d, v) => put(d, at(d, padFn(d), i), v) }; };
  const wave = (tag, key, label, group, prefix, section, padFn, choices) => { const i = P(tag), now = (d) => get(d, at(d, padFn(d), i)); return { key: prefix + key, label, group, section, offset: 0, options: [[-1, '---']], control: 'list', relayout: true,
    get: now, set: (d, v) => put(d, at(d, padFn(d), i), v), dynamic: (d) => ({ options: options(choices(now(d)), now(d)) }) }; };
  const tagOf = (n) => (waves.has(n) ? waves.get(n).tag : -1);
  const tag = (field, key, group) => { const i = P(field), now = (d) => tagOf(get(d, at(d, padOf(d), i))); return { key: `pad.${key}`, label: 'Tag', group, section: 'pad', offset: 0, options: [[-1, 'All']], control: 'list', relayout: true, help: 'The group of the wave. Another one takes its first wave',
    get: now, set: (d, v) => { if (v !== now(d)) put(d, at(d, padOf(d), i), inTag(v)[0] ?? -1); }, dynamic: (d) => ({ options: [[-1, 'All'], ...tagRows().filter(([t]) => t === now(d) || inTag(t).length)], hidden: !hasWaves() }) }; };
  const wide = (n) => { const t = tagOf(n); return t < 0 ? order : inTag(t); }, table = (n) => (order.length <= TABLE_LIMIT ? order : wide(n).slice(0, TABLE_LIMIT));
  return [
    K('Level', 'Kit'), K('Tempo', 'Kit'), K('LinkPad0', 'Kit', { label: 'Pad link 1', help: 'A hit on one of the two linked pads plays both' }), K('LinkPad1', 'Kit', { label: 'Pad link 2', help: 'A hit on one of the two linked pads plays both' }),
    { key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: LAST, options: F.PLACES.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The pad this tab shows', get: padOf, set: (d, v) => { d[LAST] = v; } },
    tag('Wv', 'tag', 'Main wave'), wave('Wv', 'wave', 'Wave', 'Main wave', 'pad.', 'pad', padOf, wide), tag('SubWv', 'subtag', 'Sub wave'), wave('SubWv', 'sub', 'Wave', 'Sub wave', 'pad.', 'pad', padOf, wide),
    ...PAD_ROWS.map(([t, key, label, group, help]) => cell(t, key, label, group, help, 'pad.', 'pad', padOf)),
    ...fxParams('fx1', 'FX1', 'fx', F.kitAt('Fx1Sw')), ...fxParams('fx2', 'FX2', 'fx', F.kitAt('Fx2Sw')),
    { ...K('Fx2Asgn', 'FX2', { label: 'Output', help: 'Where the sound of FX2 goes' }), section: 'fx' },
    ...F.PLACES.flatMap((name, p) => { const f = () => p, k = `p${p}.`; return [wave('Wv', 'wave', 'Wave', name, k, 'pads', f, table), wave('SubWv', 'sub', 'Sub wave', name, k, 'pads', f, table),
      ...PAD_ROWS.filter(([, key]) => TABLE.has(key)).map(([t, key, label, , help]) => cell(t, key, key.startsWith('sub') ? `Sub ${label.toLowerCase()}` : label, name, help, k, 'pads', f))]; }),
  ];
}
const TABLE = new Set(['level', 'pan', 'sublevel', 'out', 'mute', 'loop', 'note']);

// ---------------------------------------------------------------- the setup
const CHAIN_VIEW = F.SYSTEM - 1;
export const chainOf = (d) => (d[CHAIN_VIEW] < 8 ? d[CHAIN_VIEW] : 0);
const TAGS = { // part and tag -> [section, group, label, help]
  LCDContrast: ['unit', 'Display'], LCDBright: ['unit', 'Display'], DispMode: ['unit', 'Display', 'Display mode', 'What the play page shows under the kit name'], MultiView: ['unit', 'Display'], PadIllumi: ['unit', 'Display', 'Pad indicate', 'When the pads light up'], TempoIndi: ['unit', 'Display'],
  StartupKit: ['unit', 'General', 'Startup kit', 'The SPD-SX writes the kit that was last played here'], PadLock: ['unit', 'General'], AutoPowerOff: ['unit', 'General'], USBDevMode: ['unit', 'General', 'USB mode', 'WAVE MGR: the drive with its files. AUDIO/MIDI: sound and MIDI over USB'], FS1Porality: ['control', 'Foot switches'], FS2Porality: ['control', 'Foot switches'],
  MIDICh: ['midi', 'MIDI', 'Global channel'], MIDISync: ['midi', 'MIDI', 'MIDI sync', 'AUTO: follows an incoming MIDI clock'], LocalCtrl: ['midi', 'MIDI'], SoftThru: ['midi', 'MIDI'], USBMIDIThru: ['midi', 'MIDI', 'USB-MIDI interface', 'The MIDI sockets work as a USB MIDI interface'],
  MIDIPCCtrl: ['midi', 'MIDI', 'Program change', 'Sent and received: selects the kits'], MIDICCCtrl: ['midi', 'MIDI', 'Control change', 'Sent and received'], MEfctCCSel: ['midi', 'Master effects by CC', 'Select', 'This control change chooses the master effect'],
  MEfctCCKnob1: ['midi', 'Master effects by CC', 'CTRL 1', 'This control change turns knob CTRL 1'], MEfctCCKnob2: ['midi', 'Master effects by CC', 'CTRL 2', 'This control change turns knob CTRL 2'],
  ClickSndGrp: ['unit', 'Click', 'Sound from', 'USER: a wave of the drive'], ClickSnd: ['unit', 'Click'], ClickWv: ['unit', 'Click', 'Wave', 'For the USER sound'], ClickInterval: ['unit', 'Click'], ClickPan: ['unit', 'Click'], ClickAsgn: ['unit', 'Click'], ClickLevel: ['unit', 'Click'],
  AudInLevel: ['unit', 'Audio', 'Audio in volume'], AudInAsgn: ['unit', 'Audio', 'Audio in to'], USBDAudInLevel: ['unit', 'Audio', 'USB in volume'], SubOutLevel: ['unit', 'Audio', 'Sub out volume'], SystemGain: ['unit', 'Audio'], Fx2Asgn: ['unit', 'Audio', 'FX2 output'],
  KitChainSw: ['chain', 'Playing'], KitChainBank: ['chain', 'Playing', 'Chain'],
  VLinkMode: ['midi', 'V-LINK', 'Mode'], VLinkBank: ['midi', 'V-LINK', 'Bank'], VLinkCh: ['midi', 'V-LINK', 'Channel'], VLinkKnob1CC: ['midi', 'V-LINK', 'Knob 1'], VLinkKnob2CC: ['midi', 'V-LINK', 'Knob 2'], VLinkCtrlOnly: ['midi', 'V-LINK', 'Visual control only'],
};
const HEAD = { FltrPrm: 'Filter', FltrType: 'Filter', DrPrm: 'Delay', DrType: 'Delay', SpPrm: 'Short looper', SpType: 'Short looper', MEQ: 'Equalizer' };
const FILTER_ORDER = [0, 1, 2, 3, 5, 4];
/** The presets of the master effects: choosing one writes its values, as on the unit. */
const PRESETS = [
  ['FltrPreset', 'Filter', D.FILTERS, (v, w) => { w('FltrType', v[0]); FILTER_ORDER.forEach((n, i) => w(`FltrPrm${n}`, v[i + 1])); }],
  ['DlyPreset', 'Delay', D.DELAYS, (v, w) => { w('DrType', v[0]); v.slice(1).forEach((x, i) => w(`DrPrm${i}`, x)); }],
  ['SLoopPreset', 'Short looper', D.LOOPS, (v, w) => { w('SpType', v[0]); v.slice(1).forEach((x, i) => w(`SpPrm${i}`, x)); }],
];
export function systemParams() {
  const out = [], S = (part, tag, n = 0) => F.systemAt(part, tag, n), M = (tag) => S('MEfctPrm', tag);
  for (const [part, rows] of [['SetupPrm', D.SETUP], ['SysPrm', D.SYS]]) for (const row of rows) {
    const tag = row[0], pad = /^PadCtrl(Pad|Ext|FS)(\d)$/.exec(tag);
    if (pad) { out.push(plain(row, S(part, tag), tag.toLowerCase(), pad[1] === 'FS' ? 'Foot switches' : 'Pads as switches', 'control', { label: `${{ Pad: 'PAD', Ext: 'TRIG', FS: 'FS' }[pad[1]]} ${pad[2]}` })); continue; }
    const [section, group, label, help] = TAGS[tag], more = { ...(label ? { label } : {}), ...(help ? { help } : {}) };
    if (tag === 'StartupKit') out.push({ key: 'startupkit', group, section, ...value(S(part, tag)), options: kitRows(false), control: 'list', dynamic: () => ({ options: kitRows(false) }), ...more });
    else if (tag === 'ClickWv') { const at = S(part, tag); out.push({ key: 'clickwv', group, section, ...value(at), options: [[0, waveText(0)]], control: 'list', dynamic: (d) => ({ options: options(order, get(d, at), false), hidden: !get(d, S(part, 'ClickSndGrp')) }), ...more }); } else if (tag === 'ClickSnd') out.push({ ...plain(row, S(part, tag), 'clicksnd', group, section, more), dynamic: (d) => ({ hidden: !!get(d, S(part, 'ClickSndGrp')) }) });
    else out.push(plain(row, S(part, tag), tag.toLowerCase(), group, section, { ...more, ...(tag === 'ClickSndGrp' ? { relayout: true } : {}) }));
  }
  for (let n = 0; n < 9; n++) for (const row of D.INT) out.push(plain(row, S('IntPad', row[0], n), `int${n}.${row[0].toLowerCase()}`, 'Pads', 'inputs', { label: { Sens: 'Sensitivity', Threshold: 'Threshold', Curve: 'Curve' }[row[0]] }));
  for (let n = 0; n < 4; n++) for (const row of D.EXT) out.push(plain(row, S('ExtPad', row[0], n), `ext${n}.${row[0].toLowerCase()}`, `TRIG ${n + 1}`, 'inputs', row[0] === 'Sens' ? { label: 'Sensitivity' } : row[0] === 'Curve' ? { label: 'Curve' } : {}));
  out.push({ key: 'chain', label: 'Show chain', group: 'Steps', section: 'chain', offset: CHAIN_VIEW, options: upTo(8).map((n) => [n, String.fromCharCode(65 + n)]), relayout: true, help: 'The kit chain whose steps this card shows', get: chainOf, set: (d, v) => { d[CHAIN_VIEW] = v; } });
  for (let i = 0; i < 20; i++) out.push({ key: `step${i}`, label: `Step ${i + 1}`, group: 'Steps', section: 'chain', offset: 0, options: kitRows(true), control: 'list', dynamic: () => ({ options: kitRows(true) }), get: (d) => get(d, S('KitChain', `Stp${i}`, chainOf(d))), set: (d, v) => put(d, S('KitChain', `Stp${i}`, chainOf(d)), v) });
  for (const [tag, group, list, write] of PRESETS) out.push({ key: tag.toLowerCase(), label: 'Preset', group, section: 'master', ...value(M(tag)), options: list.map(([n], i) => [i, n]), control: 'list', relayout: true, help: 'Choosing one sets the values below', set: (d, v) => { put(d, M(tag), v); write(list[v].slice(1), (t, x) => put(d, M(t), x)); } });
  D.MASTER.forEach((row, i) => {
    const tag = row[0], group = HEAD[tag.replace(/\d+$/, '')] ?? (tag.startsWith('MEQ') ? HEAD.MEQ : null); if (!row[4] || !group) return;
    const sync = /SYNC SW$/.test(row[4]), n = Number(/Prm(\d+)$/.exec(tag)?.[1] ?? NaN), head = tag.replace(/\d+$/, ''), first = { FltrPrm: 1, DrPrm: 0, SpPrm: 0 }[head];
    out.push(plain(row, S('MEfctPrm', tag), tag.toLowerCase(), group, 'master', { ...(sync ? { label: head === 'DrPrm' ? 'Sync' : 'Rate sync', relayout: true, help: 'On: a note value of the kit tempo. Off: a free time or rate' } : {}),
      ...(n === first + 1 ? { dynamic: (d) => ({ hidden: !!get(d, M(`${head}${first}`)) }) } : n === first + 2 ? { dynamic: (d) => ({ hidden: !get(d, M(`${head}${first}`)) }) } : {}) }));
  });
  return [...out, ...fxParams('master', 'FX', 'master', null)];
}
