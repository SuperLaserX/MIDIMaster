// Roland Fantom family: one editor for ZEN-Core keyboards whose scenes have 16 zones, each with a tone of its own engine.
// Built from Roland's MIDI Implementation; the unit's memories are not in it: only what plays now can be read and written.
// First user: roland-fantom-0.js (docs/devices/roland-fantom-0.md).
//
//   const { def, _test } = zencoreFantom({
//     id, name, structs (a data file like roland-fantom-0-data.js: rows with first values), identity, describeIdentity, ports,
//     zencore (options of zencore-layout.js), scenes (how many), groups: [{ name, msb, lsb, count, kind, names, user }],
//     exz: [{ name, msb, kind }] (banks whose LSB the document leaves open),
//     lists: { arp, chord, instruments, variations }, organ (zone whose organ is edited), models, vocoder, unitSetup, coverage,
//     big (FANTOM 6 / 7 / 8: third pedal, S3, CV/Gate, analog filter, second input), vpiano: { zone, names } })
//   kind: 'zcore' | 'kit' | 'sna' | 'vtw' | 'exsn' | 'model' | 'vpiano': it decides which temporary area holds the zone's tone.
//     Without organ, models or vpiano the unit has no such page.

import { rq1, intToAddr } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { formDialog } from '../../core/ui/dom.js';
import { zencore, nameOf, setName, NAME_LENGTH, KIT_FIRST, KIT_KEYS, ALL_CATEGORIES } from './zencore-layout.js';
import { zencoreTranslator, CATEGORY_IDS } from './zencore-translate.js';
import { zencoreViews } from './zencore-views.js';
import { zencoreFiles } from './zencore-files.js';
import { withPanel } from './zencore-panel.js';
import { sceneBlocks } from './zencore-scene.js';
import { zencoreAreas, at } from './zencore-areas.js';
import { zencoreInst, INST_ENVELOPES } from './zencore-inst.js';
import { SCREEN } from './zencore-synth-names.js';
import { JUPITER_X } from './zencore-scene-data.js';
import { syn0Rows } from './zencore-analog.js';
import { modelTranslator } from './zencore-synth-translate.js';
import { zoneSceneTranslator, namedToneTranslator, organTranslator, vpianoTranslator } from './zencore-fantom-translate.js';
import { FEET, drawbar } from './roland-ckp.js';
import { vpianoTone, VPIANO_KEY_BLOCKS } from './zencore-vpiano.js';

const ZONES = 16;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const num = (n, w) => String(n).padStart(w, '0');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const numbered = (text, first = 0, width = 2) => text.split('|').map((n, i) => [i + first, `${num(i + 1, width)} ${n}`]);
const ON_OFF = { options: [[0, 'OFF'], [1, 'ON']], control: 'switch' };
const SCENE_AT = at(2);
const SETUP_AT = at(1);
const VOCODER_AT = at(1, 0, 2);

// ------------------------------------------------------------------ names on the screen (Parameter Guide)
const RX = { 'Program Change': 'Rx PC', 'Bank Select': 'Rx Bank', 'Pitch Bend': 'Rx Bend', 'Poly Key Pressure': 'Rx Poly Pres', 'Channel Pressure': 'Rx Ch Pres', Modulation: 'Rx Mod', Volume: 'Rx Volume', Pan: 'Rx Pan', Expression: 'Rx Exp', 'Hold-1': 'Rx Hold-1', Channel: 'Rx Ch' };
const short = (l) => l.replace(/^Receive (.*)$/, (_, x) => RX[x] ?? `Rx ${x}`).replace(/^Zone (Scale Tune (for )?)?/, '').replace(/ Offset$/, '').replace(/Portamento Switch|Portamento Sw/, 'Porta Sw').replace('Portamento Time', 'Porta Time')
  .replace('Legato Switch', 'Legato Sw').replace('Switch', 'Sw').replace(/^(Keyboard|Velocity) Control Range/, '$1 Range').replace(/^(Control|External) /, '').replace('Program Change', 'Program Change Sent').replace(/^Vibrato /, 'Vib ');
const named = (structs, struct, f) => Object.fromEntries(structs[struct][1].map((r) => [r[3], f(r[3])]));
const zoneGroup = (l) => (/^Receive (?!Channel$)/.test(l) ? 'Rx filter' : /Scale Tune/.test(l) ? 'Scale tune' : /Tune|Bend Range|Portamento|Octave/.test(l) ? 'Pitch' : /Vibrato/.test(l) ? 'Vibrato' : /(Cutoff|Resonance|Time) Offset/.test(l) ? 'Offset'
  : /Mono|Legato|Assign Mode|Bend Mode|Hold|Curve|Sens/.test(l) ? 'Playing' : /Send|Output/.test(l) ? 'Output' : 'Zone');
const ctrlGroup = (l) => (/^External|^Internal/.test(l) ? 'External MIDI' : /^Control/.test(l) ? 'Controllers' : 'Keyboard');
const controlGroup = (l) => (/^Pedal|^Hold Pedal|^Continuous/.test(l) ? 'Pedals' : /^Knob/.test(l) ? 'Assign knobs' : /^Slider/.test(l) ? 'Assign sliders' : /^S[123]\b|^S1-S/.test(l) ? 'S1/S2' : /^CV|^Gate/.test(l) ? 'CV/Gate' : /^Wheel/.test(l) ? 'Wheels' : /^Arpeggio/.test(l) ? 'Arpeggio' : /^Chord|^Rolled/.test(l) ? 'Chord memory'
  : /^Rhythm/.test(l) ? 'Rhythm pattern' : /^Motional/.test(l) ? 'Motional pad' : /^Pad/.test(l) ? 'Pads' : /^Transmit/.test(l) ? 'MIDI Tx' : /^Keyboard Velocity|^Hi-Res|^Aftertouch/.test(l) ? 'Keyboard' : 'General');
const ARP = (l) => l.replace(/^(Arpeggio|Chord Memory|Rhythm Pattern|Motional Pad) /, '').replace(/^(Octave Range|Shuffle Rate|Shuffle Resolution|Keyboard Velocity)$/, (x) => ({ 'Octave Range': 'Oct Range', 'Shuffle Rate': 'Shuffle Rate', 'Shuffle Resolution': 'Shuffle Reso', 'Keyboard Velocity': 'Velocity' })[x]);
const COMP = (l) => l.replace(' Time', '').replace('Threshold', 'Thresh').replace('Output Gain', 'Level').replace('Frequency', 'Freq');
const note = { format: SCREEN.note };
const zoneList = { control: 'list', options: range(ZONES, (i) => [i + 1, `Zone ${i + 1}`]), format: undefined };
const zoneList0 = { control: 'list', options: range(ZONES, (i) => [i, `Zone ${i + 1}`]), format: undefined };

const OVERDRIVE = [null, { name: 'VK Overdrive', rows: [['Drive', '0~127', 0, 127, 4], ['Level', '0~127', 0, 127, 100]] },
  { name: 'Tube Distortion', rows: [['Distortion', '0~127', 0, 127, 35], ['LPF Freq', '2000Hz|2500Hz|3150Hz|4000Hz|5000Hz|6300Hz|8000Hz|10000Hz|BYPASS', 0, 8, 6], ['Level', '0~127', 0, 127, 127]] },
  { name: 'Guitar Amp Simulator', rows: null }];
const HZ = '0.05~10.00 [Hz]';
const ROTARY = [null, { name: 'Rotary', rows: [['Speed', 'SLOW|FAST', 0, 1, 0], ['Brake', 'OFF|ON', 0, 1, 0], ['Woofer Slow Speed', HZ, 1, 200, 13], ['Woofer Fast Speed', HZ, 1, 200, 112], ['Woofer Accel High', '0~127', 0, 127, 36], ['Woofer Accel Low', '0~127', 0, 127, 36], ['Woofer Level', '0~127', 0, 127, 110],
  ['Tweeter Slow Speed', HZ, 1, 200, 15], ['Tweeter Fast Speed', HZ, 1, 200, 144], ['Tweeter Accel High', '0~127', 0, 127, 90], ['Tweeter Accel Low', '0~127', 0, 127, 80], ['Tweeter Level', '0~127', 0, 127, 115], ['Spread', '0~10', 0, 10, 9], ['Level', '0~127', 0, 127, 127]] }];

const NOT_TRIED = 'Never tried on a unit.';
export const KINDS = { zcore: 'Tone', kit: 'Drum kit', sna: 'SN-A tone', vtw: 'Organ', exsn: 'EXSN tone', model: 'Model tone', vpiano: 'V-Piano tone' };

export function zencoreFantom(cfg) {
  const { id, name: N, structs } = cfg;
  const Z = zencore({ synthPartial: 29, categories: 49, drift: false, kitPhrase: false, mfxTypes: 93, chorusTypes: 9, reverbTypes: 7, ...cfg.zencore });
  const big = !!cfg.big;
  const SW = big ? 'S1-S3' : 'S1/S2';
  const PLAY_CARDS = [SW, 'Wheels', 'Pedals', ...(big ? ['CV/Gate'] : [])];
  const ctlGroup = (l) => { const g = controlGroup(l); return g === 'S1/S2' ? SW : g; };
  if (big) for (const p of Z.kit.params) if (/^comp\d+_output_assign$/.test(p.key)) Object.assign(p, { max: 5, options: ['DRY', 'MFX', 'MAIN', 'SUB1', 'SUB2', 'AFX'].map((t, i) => [i, t]) });
  for (const L of [Z.tone, Z.kit]) L.requests = L.blocks.map((b) => [b.addr, b.size]); // sizes as the address map prints them
  const TR = zencoreTranslator(Z, { id, model: N });
  const V = zencoreViews(Z, TR);
  const F = zencoreFiles(Z);
  const S = { ...VPIANO_KEY_BLOCKS, ...structs, MDLSYN0: JUPITER_X.MDLSYN0, Overdrive: [131, []], Rotary: [130, []], ...INST_ENVELOPES };
  const B = sceneBlocks(Z, S);
  const category = { min: 0, max: 49, options: ALL_CATEGORIES.slice(0, 50).map((t, i) => [i, t]), format: undefined };
  const wide = { min: 0, max: 127, options: undefined, input: 'number' };
  // the engines' own tables name 49 categories; a higher number is shown as it is
  const anyCategory = { ...category, dynamic: (d) => { const v = d[16]; return v < 50 ? {} : { options: [...category.options, [v, String(v)]] }; } };

  // ---------------------------------------------------------------- tones: bank select and program
  const GROUPS = [...cfg.groups, ...cfg.exz.map((g) => ({ ...g, open: true, lsb: 0, count: 128 * 128 }))].map((g, index) => ({ ...g, index, lsbs: Math.ceil(g.count / 128) }));
  const groupOf = (msb, lsb) => GROUPS.find((g) => g.msb === msb && lsb >= g.lsb && lsb < g.lsb + g.lsbs) ?? null;
  /** The tone three bytes stand for: { group, i }, or null for a bank the document does not name. */
  const toneAt = (b, o = 0) => { const g = groupOf(b[o], b[o + 1]); return g && { group: g, i: (b[o + 1] - g.lsb) * 128 + b[o + 2] }; };
  const toneBytes = (g, i) => [g.msb, g.lsb + (i >> 7), i & 127];
  const toneText = (g, i) => (g.open ? `${g.name} ${i >> 7}:${num((i & 127) + 1, 3)}` : `${g.name} ${num(i + 1, 4)} ${g.names?.[i] ?? ''}`.trim());
  const lists = new Map();
  const toneOptions = (g) => { if (!lists.has(g.index)) lists.set(g.index, range(g.open ? 128 : g.count, (i) => [i, `${num(i + 1, g.open ? 3 : 4)} ${g.names?.[i] ?? ''}`.trim()])); return lists.get(g.index); };
  const numbers = range(128, (i) => [i, num(i + 1, 3)]);
  /** Bank select MSB, LSB and program as a bank list and a tone list; all three bytes go out together. */
  function tonePicker(o, { prefix, section, group }) {
    const more = { section, group, offset: o, sendBytes: [o, 3], relayout: true };
    const banks = GROUPS.map((g) => [g.index, g.name]);
    const bankOf = (d) => groupOf(d[o], d[o + 1])?.index ?? 1000 + d[o] * 128 + d[o + 1];
    const open = (d) => !!groupOf(d[o], d[o + 1])?.open;
    return [
      { ...more, key: `${prefix}tone_bank`, label: 'Bank', size: 2, options: banks, default: GROUPS.findIndex((g) => g.kind === 'zcore' && !g.user), bank: true,
        get: bankOf, set: (d, v) => { if (v === bankOf(d)) return; const g = GROUPS[v]; if (g) d.set(toneBytes(g, 0), o); else if (v >= 1000) { d[o] = (v - 1000) >> 7; d[o + 1] = (v - 1000) & 127; } },
        dynamic: (d) => { const v = bankOf(d); return v < 1000 ? {} : { options: [...banks, [v, `Bank ${d[o]} / ${d[o + 1]}`]] }; } },
      { ...more, key: `${prefix}tone_lsb`, label: 'Bank LSB', size: 1, min: 0, max: 127, default: 0, input: 'number', help: 'Roland does not publish the numbers of this bank', get: (d) => (open(d) ? d[o + 1] : 0), set: (d, v) => { if (open(d)) d[o + 1] = v; }, dynamic: (d) => ({ hidden: !open(d) }) },
      { ...more, key: `${prefix}tone`, label: 'Tone', size: 3, min: 0, max: 2047, default: 0, program: true, options: numbers,
        get: (d) => { const x = toneAt(d, o); return x && !x.group.open ? x.i : d[o + 2]; },
        set: (d, v) => { const g = groupOf(d[o], d[o + 1]); if (g && !g.open) d.set(toneBytes(g, Math.min(v, g.count - 1)), o); else d[o + 2] = v & 127; },
        dynamic: (d) => { const x = toneAt(d, o); if (!x) return {}; const l = toneOptions(x.group); return { options: x.group.open || x.i < l.length ? l : [...l, [x.i, num(x.i + 1, 4)]] }; } },
    ];
  }

  /** 16 zones as switches: a number in 4 nibbles whose lowest bit is zone 1 (the unit's own first values: group n = zone n). */
  const zoneSwitches = (o, { prefix, section, group, first = 0 }) => range(ZONES, (i) => {
    const q = o + 3 - (i >> 2); const bit = 1 << (i & 3);
    return { key: `${prefix}${i + 1}`, label: `Zone ${i + 1}`, section, group, offset: q, size: 1, ...ON_OFF, default: (first >> i) & 1, sendBytes: [o, 4], get: (d) => (d[q] & bit ? 1 : 0), set: (d, v) => { d[q] = v ? d[q] | bit : d[q] & ~bit; } };
  });

  // ---------------------------------------------------------------- the scene
  const zoneWhere = (i) => ({ section: `zone${i + 1}` });
  const zoneRows = (i) => (off) => {
    const w = { prefix: `z${i + 1}_`, ...zoneWhere(i), group: 'Zone' };
    const rows = B.rowParams('Scene Zone', off, { ...w, group: zoneGroup, labels: { ...named(S, 'Scene Zone', short), 'Mute Switch': 'Mute', 'Receive Channel': 'Rx Ch', 'Zone Receive Switch': 'Rx Sw', 'Zone Output Assign': 'Output', 'Zone Velocity Sens Offset': 'Velo Sens' } });
    rows.splice(0, 3, ...tonePicker(off, w));
    const p = rows.find((x) => x.label === 'Mute'); if (p) p.control = 'switch';
    return rows.map((x) => (x.label === 'Rx Ch' ? { ...x, options: range(16, (c) => [c + 1, String(c + 1)]), format: undefined, control: 'list', default: i + 1 } : x));
  };
  const vsw = { options: range(65, (i) => [i, i < 64 ? String(i) : 'FULL']), format: undefined };
  const commonGroup = (l) => (/^Voice/.test(l) ? 'Voice reserve' : /^Tone Control/.test(l) ? 'Control sources' : /^Vocoder/.test(l) ? 'Vocoder' : /IFX|Output Assign/.test(l) ? 'Effect routing' : /^Rhythm Comp/.test(l) ? 'Rhythm comp' : 'Scene');
  const commonRows = (off) => {
    const w = { section: 'common', group: commonGroup, labels: named(S, 'Scene Common', (l) => l.replace(/^Scene (?!Color|Rating)/, '').replace(/^Voice Reserve /, 'Zone ').replace('Tone Control Source', 'Ctrl Src').replace(/^Vocoder /, '').replace(/ Output Assign$/, ' Output').replace(/^Rhythm Comp /, '')),
      more: { 'Scene Tempo': { ...SCREEN.tempo, default: 12000 }, 'Current Zone': { ...zoneList, default: 1 }, 'Rhythm Comp Zone': zoneList, 'Vocoder Setting Number': { control: 'list', options: numbers, format: undefined }, ...Object.fromEntries(range(ZONES, (i) => [`Voice Reserve ${i + 1}`, vsw])) } };
    return B.rowParams('Scene Common', off, w).flatMap((p) => (p.label === 'Zone Select' ? zoneSwitches(p.offset, { prefix: 'voc_zone', section: 'common', group: 'Vocoder zones' })
      : p.label === 'Selected Zone' ? zoneSwitches(p.offset, { prefix: 'sel_zone', section: 'common', group: 'Selected zones', first: 0 }) : [p]));
  };
  const L_CONTROLLER = named(S, 'Scene Controller', ARP);
  const controllerRows = (off) => B.rowParams('Scene Controller', off, { prefix: 'x_', section: 'control', group: ctlGroup, labels: L_CONTROLLER,
    more: {
      'Arpeggio Style': { options: numbered(cfg.lists.arp, 0, 3), format: undefined }, 'Chord Memory Form': { options: numbered(cfg.lists.chord, 1), format: undefined }, 'Arpeggio Variation': { ...wide, format: (v) => String(v + 1) }, 'Rhythm Pattern Zone': zoneList0,
      'Rhythm Pattern Variation': wide, 'Rhythm Pattern Number': wide, ...Object.fromEntries(range(4, (i) => [`Motional Pad Area${i + 1} Zone`, zoneList])), 'Rhythm Comp Zone': zoneList,
    } }).flatMap((p) => {
    const m = /^Keyboard Switch Group ?(\d+)$/.exec(p.label);
    const section = ['Arpeggio', 'Chord memory', 'Rhythm pattern'].includes(p.group) ? 'arp' : ['Motional pad', 'Pads'].includes(p.group) ? 'pads' : 'control';
    return m ? zoneSwitches(p.offset, { prefix: `kbd${m[1]}_`, section: 'groups', group: 'Keyboard switch groups', first: 1 << (Number(m[1]) - 1) }) : [{ ...p, section }];
  });
  const SCENE = B.layout('scene', [
    { struct: 'Scene Common', addr: 0, params: commonRows },
    { fx: 'chorus', key: 'cho', addr: at(0, 0, 2), prefix: 'cho_', section: 'fx', group: 'Chorus' },
    { fx: 'reverb', key: 'rev', addr: at(0, 0, 3), prefix: 'rev_', section: 'fx', group: 'Reverb' },
    { fx: 'mfx', key: 'ifx', part: 0, addr: at(0, 0, 4), prefix: 'ifx1_', section: 'ifx1', group: 'IFX1' },
    { fx: 'mfx', key: 'ifx', part: 1, addr: at(0, 0, 6), prefix: 'ifx2_', section: 'ifx2', group: 'IFX2' },
    ...range(ZONES, (i) => ({ struct: 'Scene Zone', part: i, addr: at(0, 0, 0x10 + i), params: zoneRows(i) })),
    ...range(ZONES, (i) => ({ struct: 'Zone EQ', part: i, addr: at(0, 0, 0x20 + i), prefix: `eq${i + 1}_`, ...zoneWhere(i), group: 'EQ', labels: { ...SCREEN.eq, 'EQ Switch': 'EQ Sw' } })),
    ...range(ZONES, (i) => ({ struct: 'Zone Control', part: i, addr: at(0, 0, 0x30 + i), prefix: `k${i + 1}_`, ...zoneWhere(i), group: ctrlGroup,
      labels: { ...named(S, 'Zone Control', short), 'Keyboard Switch': 'Keyboard Sw', 'Arpeggio Switch': 'Arpeggio Sw', 'Internal/External': 'Int/Ext', 'External MIDI Port': 'MIDI Tx Port', 'External Zone Tx Channel': 'Tx Ch' },
      more: { 'Keyboard Control Range Lower': note, 'Keyboard Control Range Upper': note, 'External Zone Tx Channel': { control: 'list', options: range(16, (c) => [c + 1, String(c + 1)]), format: undefined, default: i + 1 }, 'External Fine Tune': { control: 'list' } } })),
    { struct: 'Scene Controller', addr: at(0, 0, 0x40), params: controllerRows },
    ...(big ? [{ struct: 'Analog Filter', addr: at(0, 0, 0x43), prefix: 'af_', section: 'afx', group: 'Analog filter', labels: named(S, 'Analog Filter', (l) => l.replace('Analog Filter ', '').replace('Noise Suppressor', 'Noise Supp').replace(/ Level (?=[12]$)/, (x, i, t) => (/Send/.test(t) ? ' ' : x))) }] : []),
  ]);
  const ZONE = SCENE.blocks.filter((b) => b.key === 'Scene Zone');
  const put = (L, d, k, v) => writeParam(d, { ...L.p(k), dynamic: undefined }, v);
  const get = (L, d, k) => readParam(d, { ...L.p(k), dynamic: undefined });
  const MEMO = 0x42; const MEMO_LENGTH = 64;
  const sceneInit = () => {
    const d = SCENE.init();
    setName(d, 'INIT SCENE');
    d.fill(32, MEMO, MEMO + MEMO_LENGTH);
    range(ZONES, (i) => {
      d.set(toneBytes(GROUPS.find((g) => g.kind === (i === 9 ? 'kit' : 'zcore') && !g.user), 0), ZONE[i].off);
      put(SCENE, d, `z${i + 1}_zone_receive_switch`, i ? 0 : 1);
      put(SCENE, d, `k${i + 1}_keyboard_switch`, i ? 0 : 1);
      put(SCENE, d, `z${i + 1}_zone_pan`, 64); // the table's first value 0 is hard left
    });
    return d;
  };

  // ---------------------------------------------------------------- system, vocoder
  const SYSTEM = B.layout('system', [
    { struct: 'System Common', addr: 0, prefix: 'sys_', section: 'system', group: (l) => (/^Receive|Channel$/.test(l) ? 'MIDI' : /Control Source/.test(l) ? 'Control sources' : 'General'), labels: { ...named(S, 'System Common', (l) => l.replace('System Control Source', 'Ctrl Src').replace(/^Receive (.*)$/, (_, x) => RX[x])), 'Scene Control Channel': 'Ctrl Ch', 'Control Source Select': 'Ctrl Src Sel' },
      more: { 'Master Tune': SCREEN.masterTune } },
    { struct: 'System Control', addr: at(0, 0, 2), prefix: 'ctl_', section: 'control', group: ctlGroup, labels: named(S, 'System Control', (l) => l.replace(/^Transmit Program Change/, 'Tx PC').replace(/^Transmit Bank Select/, 'Tx Bank').replace('Assign Source', 'Source')),
      more: Object.fromEntries(range(16, (i) => i + 1).flatMap((n) => [[`Pad${n} Zone`, zoneList0], [`Pad${n} Note Number`, note]])) },
    { struct: 'Master Comp', addr: at(0, 0, 4), prefix: 'mcomp_', section: 'master', group: (l) => (/^(Low|Mid|High) /.test(l) ? `Master comp ${l.split(' ')[0].toLowerCase()}` : 'Master comp'), labels: named(S, 'Master Comp', (l) => COMP(l).replace(/^(Low|Mid|High) /, '')) },
    { struct: 'Master EQ', addr: at(0, 0, 6), prefix: 'meq_', section: 'master', group: 'Master EQ', labels: { ...SCREEN.eq, 'EQ Switch': 'Switch' } },
    { struct: 'Input EQ', addr: at(0, 0, 9), prefix: 'ieq_', section: 'input', group: 'Input EQ', labels: { ...SCREEN.eq, 'EQ Switch': 'Switch' } },
    { fx: 'reverb', key: 'irev', addr: at(0, 0, 0xb), prefix: 'irev_', section: 'input', group: 'Input reverb' },
    { fx: 'mfx', key: 'tfx', part: 0, addr: at(0, 0, 0x10), prefix: 'tfx_', section: 'tfx', group: 'TFX' },
    { fx: 'mfx', key: 'imfx', part: 1, addr: at(0, 0, 0x12), prefix: 'imfx_', section: 'input', group: 'Input MFX' },
    ...(big ? [
      { struct: 'Input EQ', part: 1, addr: at(0, 0, 0xa), prefix: 'ieq2_', section: 'input', group: 'Input 2 EQ', labels: { ...SCREEN.eq, 'EQ Switch': 'Switch' } },
      { fx: 'mfx', key: 'imfx2', part: 2, addr: at(0, 0, 0x14), prefix: 'imfx2_', section: 'input', group: 'Input 2 MFX' }] : []),
  ]);
  const vocRows = (off) => {
    const rows = B.rowParams('Vocoder', off, { prefix: 'v_', section: 'vocoder', group: (l) => (/^Band/.test(l) ? 'Bands' : /^Recommended/.test(l) ? 'Recommended tone' : 'Vocoder') });
    rows.splice(0, 3, ...tonePicker(off + 16, { prefix: 'v_', section: 'vocoder', group: 'Recommended tone' }));
    return rows.map((p) => (p.group === 'Bands' ? { ...p, control: 'fader', label: p.label.replace('Band ', ''), default: 64 } : p));
  };
  const VOCODER = B.layout('vocoder', [{ struct: 'Vocoder', addr: 0, params: vocRows }]);
  const vocoderInit = () => { const d = VOCODER.init(); setName(d, 'INIT VOCODER'); for (const [k, v] of [['v_carrier_level', 100], ['v_mic_sens', 100], ['v_level', 100]]) put(VOCODER, d, k, v); return d; };

  // ---------------------------------------------------------------- tones with an engine of their own
  const toneGroup = (l) => (/Send/.test(l) ? 'Effect sends' : /Vib/.test(l) ? 'Vibrato' : /Offset/.test(l) && !/Octave/.test(l) ? 'Offset' : 'Tone');
  const VARIATIONS = cfg.lists.variations;
  const INSTRUMENTS = cfg.lists.instruments.split('|');
  const instAt = (d) => (d[0x27] & 15) * 16 + (d[0x28] & 15); // Inst Number, two nibbles
  const pipes = (d) => /Pipes/.test(INSTRUMENTS[instAt(d)] ?? '');
  const SNA = B.layout('sna', [
    { struct: 'SN-A Tone Common', addr: 0, prefix: 'c_', section: 'tone', group: (l) => (/^Inst|^Variation|^Noise|^Growl|^Mode|^Drone|^Play Scale|^Scale Key|^Glide/.test(l) ? 'Instrument' : toneGroup(l)), labels: named(S, 'SN-A Tone Common', (l) => l.replace(/ Offset$/, '').replace('Portamento Time', 'Porta Time')),
      more: {
        Category: anyCategory, 'Inst Number': { control: 'list', relayout: true, label: 'Instrument', format: undefined, options: INSTRUMENTS.map((n, i) => [i, `${num(i + 1, 3)} ${n}`]), max: 255, dynamic: (d) => { const v = instAt(d); return v < INSTRUMENTS.length ? {} : { options: [...INSTRUMENTS.map((n, i) => [i, `${num(i + 1, 3)} ${n}`]), [v, String(v + 1)]] }; } },
        'Inst Group ID': { input: 'number', dynamic: (d) => ({ hidden: d[0x22] === 0 }) }, 'Inst Group Type': { relayout: true },
        Variation: { dynamic: (d) => { const names = VARIATIONS[INSTRUMENTS[instAt(d)]] ?? []; return { options: ['OFF', ...range(4, (i) => names[i] || `VARI${i + 1}`)].map((t, i) => [i, t]) }; } },
        'Play Scale': { options: ['Chromatic', 'Major', 'Minor', '7th', 'Diminish', 'Whole', 'Harmonic Minor'].map((t, i) => [i, t]), format: undefined, dynamic: (d) => ({ hidden: INSTRUMENTS[instAt(d)] !== 'Harp' }) },
        'Scale Key': { dynamic: (d) => ({ hidden: INSTRUMENTS[instAt(d)] !== 'Harp' }) }, 'Drone Level': { dynamic: (d) => ({ hidden: !pipes(d) }) }, 'Drone Pitch': { dynamic: (d) => ({ hidden: !pipes(d) }) },
        'Mode Switch': { dynamic: (d) => { const n = INSTRUMENTS[instAt(d)] ?? ''; return { label: n === 'Harp' ? 'Glissando Mode' : /Violin|Viola|Cello|bass$|Strings|Choir/.test(n) && !/ Bass/.test(n) ? 'Hold Legato Mode' : /Tr(ump|omb)|Sax|Oboe|Clarinet|Flute|Piccolo/.test(n) ? 'Bend Mode' : 'Mode Switch' }; } },
      } },
    { fx: 'mfx', addr: at(0, 0, 1), prefix: 'mfx_', section: 'mfx', group: 'MFX' },
  ]);
  const EXSN = B.layout('exsn', [
    { struct: 'EXSN Tone Common', addr: 0, prefix: 'c_', section: 'tone', group: toneGroup, more: { Category: anyCategory, 'Noise Level': { help: 'Electric piano tones only' }, 'Stereo Width': { help: 'Piano tones only' } } },
    { fx: 'mfx', addr: at(0, 0, 1), prefix: 'mfx_', section: 'mfx', group: 'MFX' },
  ]);
  // the settings of the multi-effect of that name without Pan, with first values of their own
  const AMP_FIRST = [1, 9, 50, 90, 0, 64, 64, 64, 0, 0, 1, 13, 0, 100, 93, 127];
  const amp = Z.mfxTypes.find((t) => t.name === 'Guitar Amp Simulator').rows.filter((r) => r[0] !== 'Pan').map((r, i) => [...r.slice(0, 4), AMP_FIRST[i]]);
  const hasOrgan = cfg.organ !== undefined; const hasModels = !!cfg.models?.length;
  const overdrive = OVERDRIVE.map((t) => t && { ...t, rows: t.rows ?? amp });
  const typed = (types, prefix, group, fixed, first) => (off) => Z.typedParams({ types, base: off, typeAt: 0, first, slots: 32, prefix, section: 'drive', group, labels: types.flatMap((t, i) => (t ? [[i, t.name]] : [])), fixed: fixed(off) }).map((p, i) => (i ? p : { ...p, default: 1 }));
  const ORGAN = hasOrgan && B.layout('organ', [
    { struct: 'VTW Tone Common', addr: 0, prefix: 'c_', section: 'organ', group: (l) => (/Percussion/.test(l) ? 'Percussion' : /Vibrato/.test(l) ? 'Vibrato and chorus' : /Brake|Speed Up/.test(l) ? 'Tone wheel' : /Click|Leakage|Wheel/.test(l) ? 'Tone wheel' : 'Tone'), labels: named(S, 'VTW Tone Common', (l) => l.replace(/^(Percussion|Vibrato Chorus) /, '')), more: { Category: category } },
    { struct: 'VTW Tone Modify', addr: at(0, 0, 1), prefix: 'm_', section: 'organ', group: (l) => (/Bar/.test(l) ? 'Drawbars' : 'Percussion'), labels: named(S, 'VTW Tone Modify', (l) => l.replace(/^Percussion /, '').replace(/^Upper Harmonic Bar /, '')), more: Object.fromEntries(structs['VTW Tone Modify'][1].filter((r) => /Bar/.test(r[3])).map((r, i) => [r[3], drawbar(FEET[i])])) },
    { struct: 'Overdrive', addr: at(0, 0, 2), params: typed(overdrive, 'od_', 'Overdrive', (o) => [{ key: 'od_switch', label: 'Switch', section: 'drive', group: 'Overdrive', offset: o + 1, size: 1, ...ON_OFF, default: 1 }, { key: 'od_dry', label: 'Dry Mix Level', section: 'drive', group: 'Overdrive', offset: o + 2, size: 1, min: 0, max: 127, default: 0 }], 3) },
    { struct: 'Rotary', addr: at(0, 0, 4), params: typed(ROTARY, 'rot_', 'Rotary', (o) => [{ key: 'rot_switch', label: 'Switch', section: 'drive', group: 'Rotary', offset: o + 1, size: 1, ...ON_OFF, default: 1 }], 2) },
    { fx: 'mfx', addr: at(0, 0, 6), prefix: 'mfx_', section: 'mfx', group: 'MFX' },
  ]);
  const BARS = !hasOrgan ? [] : ORGAN.params.filter((p) => p.group === 'Drawbars').map((p) => p.key);
  const organInit = () => { const d = ORGAN.init(); setName(d, 'INIT TONE'); Z.setType(d, ORGAN.block('Overdrive').off, 0, 3, 32, overdrive, 1); Z.setType(d, ORGAN.block('Rotary').off, 0, 2, 32, ROTARY, 1); return d; };
  const syn0 = hasModels && syn0Rows(cfg.models);
  const MODELTONE = hasModels && B.layout('modeltone', [
    { struct: 'MDLSYN0', addr: 0, params: (off) => syn0.rows(off, B) },
    { fx: 'mfx', addr: at(0, 0, 2), prefix: 'mfx_', section: 'mfx', group: 'MFX' },
    { struct: 'Model Tone Com', addr: at(0, 0, 4), prefix: 'c_', section: syn0.sections[0].key, group: 'Tone', more: { Category: category } },
  ]);
  const MODEL_NAME = !hasModels ? 0 : MODELTONE.block('Model Tone Com').off;
  const modelInit = () => { const d = MODELTONE.init(); setName(d.subarray(MODEL_NAME, MODEL_NAME + NAME_LENGTH), 'INIT TONE'); put(MODELTONE, d, 'mfx_switch', 1); syn0.init(MODELTONE, d); return d; };
  const plainInit = (L) => () => { const d = L.init(); setName(d, 'INIT TONE'); if (L.byKey.has('c_pan')) put(L, d, 'c_pan', 64); return d; };

  const VP = cfg.vpiano && vpianoTone(B, { names: cfg.vpiano.names });
  /** Engines with one temporary area for the whole unit: kind -> the zone that plays them. */
  const ONLY = { ...(hasOrgan ? { vtw: cfg.organ } : {}), ...(VP ? { vpiano: cfg.vpiano.zone } : {}) };

  const { INST, instInit, instView } = zencoreInst(Z, B);

  // ---------------------------------------------------------------- addresses
  const zoneLabel = (what) => (i) => `${what} of zone ${i + 1}`;
  const kitInst = at(3); const INST_STEP = at(0, 0, 5); const KIT_STEP = at(0, 4);
  const A = zencoreAreas(Z, {
    name: N, definition: () => def,
    areas: [
      { key: 'system', label: 'System', base: 0, L: SYSTEM, object: 'system', seconds: 1 },
      ...(cfg.vocoder ? [{ key: 'vocoder', label: 'Vocoder', base: VOCODER_AT, L: { ...VOCODER, init: vocoderInit }, object: 'vocoder', seconds: 1 }] : []),
      { key: 'scene', label: 'Scene being played', base: SCENE_AT, L: { ...SCENE, init: sceneInit }, object: 'scene', seconds: 4 },
      { key: 'zcore', label: zoneLabel('Tone'), base: at(2, 0x10), step: at(0, 1), count: ZONES, L: Z.tone, object: 'tone', dump: false },
      { key: 'kit', label: zoneLabel('Drum kit'), base: at(2, 0x30), step: at(0, 2), count: ZONES, L: Z.kit, object: 'kit', dump: false },
      ...range(ZONES, (z) => ({ key: `inst${z}`, label: (i) => `Drum instrument ${SCREEN.note(KIT_FIRST + i)} of zone ${z + 1}`, base: kitInst + z * KIT_STEP, step: INST_STEP, count: KIT_KEYS, L: { ...INST, init: instInit }, object: 'inst', dump: false })),
      { key: 'sna', label: zoneLabel('SN-A tone'), base: at(4), step: at(0, 1), count: ZONES, L: { ...SNA, init: plainInit(SNA) }, object: 'sna', dump: false },
      ...(hasOrgan ? [{ key: 'vtw', label: 'Organ tone', base: at(4, 0x40), L: { ...ORGAN, init: organInit }, object: 'organ', dump: false }] : []),
      ...(VP ? [{ key: 'vpiano', label: 'V-Piano tone', base: at(4, 0x20), L: { ...VP.L, init: plainInit(VP.L) }, object: 'vpiano', dump: false }] : []),
      { key: 'exsn', label: zoneLabel('EXSN tone'), base: at(5), step: at(0, 1), count: ZONES, L: { ...EXSN, init: plainInit(EXSN) }, object: 'exsn', dump: false },
      ...(hasModels ? [{ key: 'model', label: zoneLabel('Model tone'), base: at(5, 0x20), step: at(0, 1), count: ZONES, L: { ...MODELTONE, init: modelInit }, object: 'modeltone', dump: false }] : []),
    ],
  });
  const areaOf = (key) => A.AREAS.find((a) => a.key === key);

  // ---------------------------------------------------------------- which engine a zone plays
  const target = { zone: 0, key: 15, chosen: false };
  const target0 = () => target.zone;
  const zoneAddr = (z) => SCENE_AT + ZONE[z].addr;
  async function zoneTone(api, z) {
    const b = await A.readBytes(api, zoneAddr(z), S['Scene Zone'][0]); // the whole block: a request has a fixed start and size
    return { bytes: b, tone: toneAt(b) };
  }
  /** Stops with the reason when the zone's tone is on another page; an unnamed bank may be anything. */
  async function checkZone(api, z, kind) {
    const { bytes, tone } = await zoneTone(api, z);
    if (!tone || tone.group.kind === kind) return;
    throw Object.assign(new Error(`Zone ${z + 1} plays ${toneText(tone.group, tone.i)}. Its settings are on the ${KINDS[tone.group.kind]} page.`), { otherPage: true, bytes });
  }
  const syncScene = (ctx, z, bytes) => { if (ctx?.loaded?.has?.('scene') && ctx.data?.scene) ctx.data.scene.set(bytes, ZONE[z].off); };
  const selectTone = (ctx, z, g, i) => { const b = toneBytes(g, i); syncScene(ctx, z, b); return A.setBytes(ctx.deviceId, zoneAddr(z), b); };

  /** What every page of a zone's tone shares: the zone, the check of its engine, the presets. fixed: the only zone it can be in. */
  function zonePage({ kind, key, icon, page = KINDS[kind], L, base, fixed = null, nameAt = 0, more = '' }) {
    const groups = GROUPS.filter((g) => g.kind === kind && !g.open);
    const zone = () => fixed ?? target.zone;
    const nm = (d) => nameOf(d.subarray(nameAt, nameAt + NAME_LENGTH));
    const readNow = (api) => A.read(api, L, base());
    const load = async (api) => {
      try { await checkZone(api, zone(), kind); } catch (e) {
        // until a zone is picked, the page opens on the first one with such a tone
        if (fixed !== null || target.chosen || !e.otherPage) throw e;
        let found = -1;
        for (let z = 0; z < ZONES && found < 0; z++) if (z !== target.zone && (await zoneTone(api, z)).tone?.group.kind === kind) found = z;
        if (found < 0) throw e;
        target.zone = found;
      }
      return readNow(api);
    };
    const zoneText = () => (fixed === null ? 'the selected zone' : `zone ${fixed + 1}`);
    return {
      key, page, label: page, icon, namesFrom: ['tone'], fetch: load,
      ...(fixed === null ? { target: { label: 'Edit', title: 'The zone whose tone this page edits', options: () => range(ZONES, (i) => [String(i), `Zone ${i + 1}`]), value: () => String(target.zone), set: (v) => { target.zone = Number(v); target.chosen = true; } } } : {}),
      sendAll: { label: `Send to ${N}`, title: `Write the whole ${page} page into the zone`, memory: false, build: (d, ctx) => A.write(ctx.deviceId, L, base(), d) },
      note: `${NOT_TRIED} The tone of ${zoneText()}, heard at once. Write it on the ${N} to keep it: no memory can be reached over MIDI.${more}`,
      ...(groups.length ? { slots: {
        label: kind === 'kit' ? 'Drum kits' : 'Tones', banks: groups.map((g) => [g.index, g.name]), count: (b) => GROUPS[b].count, slotLabel: (b, i) => num(i + 1, 4), needs: 'sysex', name: nm,
        names: (b) => GROUPS[b].names ?? null, writable: () => false,
        scanNote: (b) => `The zone has to play each sound to tell its name: about ${Math.ceil((GROUPS[b].count * 0.4) / 60)} minutes. The one it plays now comes back after that, without its unsaved changes.`,
        scanBank: async (api, b, onName, stop) => {
          const z = zone(); const g = GROUPS[b]; const at0 = zoneAddr(z);
          const was = Array.from((await zoneTone(api, z)).bytes.subarray(0, 3));
          const pick = (x) => api.g.client.send(Uint8Array.from(A.setBytes(api.ctx.deviceId, at0, x)));
          try {
            for (let i = 0; i < g.count && !stop?.(); i++) { await pick(toneBytes(g, i)); await sleep(api.g.demo ? 0 : 250); onName(i, nameOf(await A.readBytes(api, base() + L.blocks[0].addr, L.blocks[0].size))); }
          } finally { await pick(was); }
        },
        recall: (b, i, ctx) => selectTone(ctx, zone(), GROUPS[b], i),
        fetch: async (api, b, i) => {
          const g = GROUPS[b]; const wanted = g.names?.[i];
          await api.g.client.send(Uint8Array.from(selectTone(api.ctx, zone(), g, i)));
          for (let t = 0; ; t++) {
            await sleep(api.g.demo ? 0 : 250);
            const d = await readNow(api);
            if (!wanted || nm(d) === wanted || t > 7) { if (wanted && nm(d) !== wanted) api.toast?.(`Zone ${zone() + 1} answers with "${nm(d)}".`, 'warn'); return d; }
          }
        },
        note: () => `Play puts it in ${zoneText()}, Edit also reads it.`,
      } } : {}),
    };
  }
  const nameField = (base, nameAt = 0) => {
    const part = (d) => d.subarray(nameAt, nameAt + NAME_LENGTH);
    return { length: NAME_LENGTH, help: 'Printable ASCII', get: (d) => nameOf(part(d)), set: (d, s) => { setName(part(d), s); return d; }, send: (d, ctx) => [Z.nameMessage(ctx.deviceId, base(), part(d))] };
  };
  const withName = (base, nameAt) => { const f = nameField(base, nameAt); return { name: f.get, setName: f.set, nameField: f }; };
  const withCategory = (L) => ({ category: (d) => CATEGORY_IDS[get(L, d, 'c_category')] ?? 'none', setCategory: (d, c) => { const n = CATEGORY_IDS.indexOf(c); if (n > 0) put(L, d, 'c_category', n); return d; } });

  // ---------------------------------------------------------------- pages
  const zoneChannel = (ctx) => { const s = ctx?.data?.scene; return s ? get(SCENE, s, `z${target.zone + 1}_receive_channel`) - 1 : target.zone; };
  const zBase = () => A.address('zcore', target0());
  const toneObject = withPanel({
    ...V.tone({ base: zBase, isBase: A.baseIn(['zcore']), what: N }), ...zonePage({ kind: 'zcore', key: 'tone', icon: '◆', L: Z.tone, base: zBase }), fromSyx: A.fromSyx(Z.tone, ['zcore']),
  }, { Z, base: zBase, audition: (ctx) => ({ channel: zoneChannel(ctx) }) });
  toneObject.sendAll = { ...toneObject.sendAll, build: (d, ctx) => Z.write(ctx.deviceId, Z.tone, zBase(), d) };

  const kBase = () => A.address('kit', target0());
  const kitObject = {
    ...V.kit({ base: kBase, isBase: A.baseIn(['kit']), what: N, channel: (g) => zoneChannel(g.ctx) }), ...zonePage({ kind: 'kit', key: 'kit', icon: '◍', L: Z.kit, base: kBase, more: ' The waves of a key are on the Drum instrument page.' }), fromSyx: A.fromSyx(Z.kit, ['kit']),
  };
  kitObject.sendAll = { ...kitObject.sendAll, build: (d, ctx) => Z.write(ctx.deviceId, Z.kit, kBase(), d) };

  const iBase = () => A.address(`inst${target.zone}`, target.key);
  const instObject = {
    ...A.live({ ...INST, init: instInit }, iBase), key: 'inst', page: 'Drum instrument', label: 'Drum instrument', icon: '●', cols: 3, init: instInit, mainlib: false, ...withName(iBase),
    fetch: async (api) => {
      try { await checkZone(api, target.zone, 'kit'); } catch (e) {
        if (target.chosen || !e.otherPage) throw e;
        let found = -1;
        for (let z = 0; z < ZONES && found < 0; z++) if ((await zoneTone(api, z)).tone?.group.kind === 'kit') found = z;
        if (found < 0) throw e;
        target.zone = found;
      }
      return A.read(api, INST, iBase());
    },
    ...instView,
    target: { label: 'Key', title: 'The key of the zone\'s drum kit (choose the zone on the Drum kit page)', options: () => range(KIT_KEYS, (i) => [String(i), SCREEN.note(KIT_FIRST + i)]), value: () => String(target.key), set: (v) => { target.key = Number(v); } },
    fromSyx: A.fromSyx({ ...INST, init: instInit }, range(ZONES, (z) => `inst${z}`)),
    sendAll: { label: `Send to ${N}`, title: 'Write the whole instrument under the key', memory: false, build: (d, ctx) => A.write(ctx.deviceId, INST, iBase(), d) },
    note: `${NOT_TRIED} The instrument under one key of the zone's drum kit.`,
  };

  const file = (L, init, key) => A.fromSyx({ ...L, init }, [key]);
  const engineObject = ({ kind, L, base, init, translate, ...o }) => ({ ...A.live({ ...L, init }, base), cols: 3, init, ...zonePage({ kind, L, base, ...o }), ...withName(base), ...(L.byKey.has('c_category') ? withCategory(L) : {}), fromSyx: file(L, init, kind), toCommon: (d) => translate.toCommon(d), fromCommon: (c, b) => translate.fromCommon(c, b), sections: o.sections, layout: o.layout, groupInfo: o.groupInfo });
  const MFX_CARDS = [{ group: 'MFX', wide: true }, { group: 'MFX control' }];
  const snaObject = engineObject({
    kind: 'sna', key: 'sna', icon: '◌', L: SNA, base: () => A.address('sna', target0()), init: plainInit(SNA), sections: [{ key: 'tone', label: 'Tone' }, { key: 'mfx', label: 'MFX' }], layout: [...['Instrument', 'Tone', 'Offset', 'Vibrato'].map((group) => ({ group })), ...MFX_CARDS],
    translate: namedToneTranslator({ L: SNA, id, kind: 'sna', what: 'SuperNATURAL acoustic tone', names: INSTRUMENTS, get: instAt, set: (d, i) => { put(SNA, d, 'c_inst_group_type', 0); put(SNA, d, 'c_inst_group_id', 0); put(SNA, d, 'c_inst_number', i); } }),
  });
  const exsnObject = engineObject({
    kind: 'exsn', key: 'exsn', icon: '◈', L: EXSN, base: () => A.address('exsn', target0()), init: plainInit(EXSN), sections: [{ key: 'tone', label: 'Tone' }, { key: 'mfx', label: 'MFX' }], layout: [...['Tone', 'Effect sends'].map((group) => ({ group })), ...MFX_CARDS],
    translate: namedToneTranslator({ L: EXSN, id, kind: 'exsn', what: 'SuperNATURAL expansion tone' }), more: ' These tones come with a wave expansion of the unit.',
  });
  const vpianoObject = VP && engineObject({
    kind: 'vpiano', key: 'vpiano', icon: '☷', L: VP.L, base: () => A.address('vpiano'), init: plainInit(VP.L), fixed: cfg.vpiano.zone, sections: VP.sections, layout: VP.layout, groupInfo: VP.groupInfo,
    translate: vpianoTranslator({ L: VP.L, id, names: cfg.vpiano.names }), more: ` The unit has one V-Piano tone at a time; Roland's scenes play it in zone ${cfg.vpiano.zone + 1}.`,
  });
  const organObject = hasOrgan && engineObject({
    kind: 'vtw', key: 'organ', icon: '▤', L: ORGAN, base: () => A.address('vtw'), init: organInit, fixed: cfg.organ, sections: [{ key: 'organ', label: 'Organ' }, { key: 'drive', label: 'Overdrive and rotary' }, { key: 'mfx', label: 'MFX' }],
    layout: [{ group: 'Drawbars', wide: true, rows: [{ label: 'Upper', keys: BARS }] }, ...['Percussion', 'Vibrato and chorus', 'Tone wheel', 'Tone', 'Overdrive', 'Rotary'].map((group) => ({ group })), ...MFX_CARDS],
    translate: organTranslator({ L: ORGAN, id, bars: BARS }), more: ` Organ tones play in zone ${cfg.organ + 1} only.`,
  });
  const modelBase = () => A.address('model', target0());
  const modelT = hasModels && modelTranslator({ L: MODELTONE, struct: 'MDLSYN0', id, mfxTypes: Z.mfxTypes, models: cfg.models });
  const modelObject = hasModels && {
    ...engineObject({
      kind: 'model', key: 'modeltone', icon: '∿', L: MODELTONE, base: modelBase, init: modelInit, sections: [...syn0.sections, { key: 'mfx', label: 'MFX' }], layout: syn0.layout, groupInfo: syn0.groupInfo, nameAt: MODEL_NAME, translate: modelT,
      more: ' Model tones come with a sound model of the unit.',
    }),
    ...withName(() => modelBase() + MODELTONE.block('Model Tone Com').addr, MODEL_NAME),
  };

  const vocoderObject = {
    ...A.live({ ...VOCODER, init: vocoderInit }, () => VOCODER_AT), key: 'vocoder', page: 'Vocoder', label: 'Vocoder', icon: '♬', cols: 3, init: vocoderInit, mainlib: false, ...withName(() => VOCODER_AT), sections: [{ key: 'vocoder', label: 'Vocoder' }],
    layout: [{ group: 'Vocoder' }, { group: 'Recommended tone' }, { group: 'Bands', wide: true, rows: range(4, (r) => ({ label: `Bands ${8 * r + 1}-${8 * r + 8}`, keys: range(8, (i) => `v_band_${8 * r + i + 1}`) })) }],
    fromSyx: file(VOCODER, vocoderInit, 'vocoder'), sendAll: { label: `Send to ${N}`, title: 'Write the whole vocoder setting', memory: false, build: (d, ctx) => A.write(ctx.deviceId, VOCODER, VOCODER_AT, d) },
    note: `${NOT_TRIED} The vocoder setting in use. The scene chooses it and the zones it plays.`,
  };

  const sceneT = zoneSceneTranslator({ L: SCENE, id, zones: ZONES, toneOf: (d, i) => { const x = toneAt(d, ZONE[i].off); return { name: x?.group.names?.[x.i], kit: x?.group.kind === 'kit' }; } });
  const memoOf = (d) => String.fromCharCode(...d.subarray(MEMO, MEMO + MEMO_LENGTH)).replace(/[^ -~]/g, ' ').trimEnd();
  const setMemo = (d, text) => { const s = String(text).replace(/[^ -~]/g, ' ').slice(0, MEMO_LENGTH).padEnd(MEMO_LENGTH); for (let i = 0; i < MEMO_LENGTH; i++) d[MEMO + i] = s.charCodeAt(i); return d; };
  const sceneText = (i) => `${String.fromCharCode(65 + (i >> 7))}${num((i & 127) + 1, 3)}`;
  const recallScene = (dev, i) => A.setBytes(dev, SETUP_AT, [85, i >> 7, i & 127]);
  const G_SCENE = ['Scene', 'Effect routing', 'Control sources', 'Rhythm comp', 'Vocoder', 'Vocoder zones', 'Voice reserve', 'Zone', 'Keyboard', 'Pitch', 'Playing', 'Output', 'EQ', 'Offset', 'Vibrato', 'Scale tune', 'Controllers', 'Rx filter', 'External MIDI', 'General', ...(big ? ['Selected zones'] : []), ...PLAY_CARDS, 'Assign knobs', 'Assign sliders', 'Arpeggio', 'Chord memory', 'Rhythm pattern', 'Pads', 'Motional pad', 'Chorus', 'Reverb', ...(big ? ['Analog filter'] : [])];
  const sceneObject = {
    ...A.live({ ...SCENE, init: sceneInit }, () => SCENE_AT), key: 'scene', page: 'Scene', icon: '▦', label: 'Scene', cols: 3, autoLoad: true, init: sceneInit, namesFrom: ['scene'],
    sections: [{ key: 'common', label: 'Scene' }, ...range(ZONES, (i) => ({ key: `zone${i + 1}`, label: `Zone ${i + 1}` })), { key: 'groups', label: 'Keyboard groups' }, { key: 'control', label: 'Controllers' }, { key: 'arp', label: 'Arpeggio' }, { key: 'pads', label: 'Pads' }, { key: 'fx', label: 'Chorus / Reverb' }, { key: 'ifx1', label: 'IFX1' }, { key: 'ifx2', label: 'IFX2' }, ...(big ? [{ key: 'afx', label: 'Analog filter' }] : [])],
    layout: [...G_SCENE.map((group) => ({ group })), { group: 'Keyboard switch groups', wide: true, rows: range(ZONES, (g) => ({ label: `Group ${g + 1}`, keys: range(ZONES, (z) => `kbd${g + 1}_${z + 1}`) })) }, ...['IFX1', 'IFX2'].flatMap((g) => [{ group: g, wide: true }, { group: `${g} control` }])],
    groupInfo: {
      'Keyboard switch groups': { note: 'The zones that each KBD SW GROUP pad switches on.' }, 'External MIDI': { note: 'Used when Int/Ext is EXT or BOTH. --- sends nothing.' }, 'Rhythm pattern': { note: 'Roland does not publish which pattern has which number.' },
      ...Object.fromEntries(PLAY_CARDS.map((g) => [g, { note: 'Used when its Source on the System page is SCENE.' }])),
      ...(big ? { 'Analog filter': { note: 'The filter behind the outputs. Send a zone or an effect to AFX to hear it.' }, 'Selected zones': { note: 'The zones that the unit has selected on its screen.' } } : {}),
    },
    ...withName(() => SCENE_AT),
    actions: [{ label: 'Memo', title: 'The note that the scene keeps, up to 64 characters', run: async (api) => {
      const d = api.g.ctx.data.scene;
      const r = await formDialog('Scene memo', [{ key: 'memo', label: 'Memo', value: memoOf(d), maxlength: MEMO_LENGTH }], 'Send');
      if (!r) return undefined;
      const next = setMemo(Uint8Array.from(d), r.memo);
      api.send([A.setBytes(api.ctx.deviceId, SCENE_AT + MEMO, Array.from(next.subarray(MEMO, MEMO + MEMO_LENGTH)))]);
      api.g.setObjectData('scene', next);
      return undefined;
    } }],
    sendAll: { label: `Send to ${N}`, title: 'Write the whole scene into the one being played', memory: false, build: (d, ctx) => A.write(ctx.deviceId, SCENE, SCENE_AT, d) },
    fromSyx: file(SCENE, sceneInit, 'scene'),
    toCommon: (d) => sceneT.toCommon(d), fromCommon: (c, base) => sceneT.fromCommon(c, base),
    note: `${NOT_TRIED} The scene being played. Write it on the ${N} to keep it: no memory can be reached over MIDI.`,
    multi: {
      page: 'MIDI channels', label: 'Zones', count: ZONES, section: (i) => `zone${i + 1}`, partLabel: (i) => `Zone ${i + 1}`,
      columns: [{ label: 'On', params: ['Rx Sw'], role: 'on' }, { label: 'Channel', params: ['Rx Ch'], role: 'channel' }, { label: 'Tone', params: ['Bank', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Keyboard', params: ['Keyboard Sw'] }],
      note: 'The channels belong to the scene. Program changes on Ctrl Ch (System page) change the scene.',
    },
    slots: {
      label: 'Scenes', banks: range(Math.ceil(cfg.scenes / 128), (b) => [b, `Scenes ${String.fromCharCode(65 + b)}`]), count: () => 128, slotLabel: (b, i) => sceneText(b * 128 + i), needs: 'sysex', name: nameOf, writable: () => false,
      scanNote: () => 'The unit has to call each scene up to tell its name: about 3 minutes. The scene in use comes back after that, without its unsaved changes. Stop playing first.',
      scanBank: async (api, b, onName, stop) => {
        const was = Array.from(await A.readBytes(api, SETUP_AT, 5)); // the whole block: fixed start and size
        const call = async (x) => { await api.g.client.send(Uint8Array.from(A.setBytes(api.ctx.deviceId, SETUP_AT, x))); await sleep(api.g.demo ? 0 : 1000); };
        try {
          for (let i = 0; i < 128 && !stop?.(); i++) { await call([85, b, i]); onName(i, nameOf(await A.readBytes(api, SCENE_AT, SCENE.blocks[0].size))); }
        } finally { await call(was.slice(0, 3)); }
      },
      recall: (b, i, ctx) => recallScene(ctx.deviceId, b * 128 + i),
      fetch: async (api, b, i) => { await api.g.client.send(Uint8Array.from(recallScene(api.ctx.deviceId, b * 128 + i))); await sleep(api.g.demo ? 0 : 1000); return A.read(api, SCENE, SCENE_AT); },
      note: () => 'Play calls the scene up, Edit also reads it.',
    },
  };
  const systemObject = {
    ...A.live(SYSTEM, () => 0), key: 'system', page: 'System', icon: '⚙', label: 'System', cols: 3, init: SYSTEM.init, mainlib: false,
    sections: [{ key: 'system', label: 'System' }, { key: 'control', label: 'Controls' }, { key: 'master', label: 'Master' }, { key: 'input', label: 'Input' }, { key: 'tfx', label: 'TFX' }],
    layout: [...['General', 'MIDI', 'MIDI Tx', 'Control sources', 'Keyboard', ...PLAY_CARDS, 'Assign knobs', 'Assign sliders', 'Pads', 'Master comp', 'Master comp low', 'Master comp mid', 'Master comp high', 'Master EQ', 'Input EQ', 'Input reverb', ...(big ? ['Input 2 EQ'] : [])].map((group) => ({ group })), ...['Input MFX', ...(big ? ['Input 2 MFX'] : []), 'TFX'].flatMap((g) => [{ group: g, wide: true }, { group: `${g} control` }])],
    groupInfo: Object.fromEntries(PLAY_CARDS.map((g) => [g, { note: 'Used when its Source is SYS.' }])),
    note: `Whether the ${N} keeps changes made over MIDI after power-off is not documented.`,
  };

  // ---------------------------------------------------------------- complete dump: then the tone of each zone, whichever engine it has
  const kinds = Array(ZONES).fill(null); // filled by the scene step
  const sceneStep = A.messages.requests.find((r) => r.area.base === SCENE_AT);
  const { accept } = sceneStep;
  const zoneBlockAt = new Map(ZONE.map((b, z) => [SCENE_AT + b.addr, z]));
  sceneStep.bytes = ((own) => (ctx) => { kinds.fill(null); return own(ctx); })(sceneStep.bytes);
  sceneStep.accept = (raw) => {
    if (!accept(raw)) return false;
    const a = raw.slice(8, 12); const z = zoneBlockAt.get(at(...a));
    if (z !== undefined && raw.length >= 17) kinds[z] = toneAt(raw, 12)?.group.kind ?? null;
    return true;
  };
  // a kit with its 88 instruments as one object of the dump
  const composite = new Map();
  const KITSET = (z) => { if (!composite.has(z)) { let off = 0; const base = A.address('kit', z); const part = (L, b0) => L.blocks.map((b) => { const x = { key: b.key, part: b.part, addr: b0 - base + b.addr, off, size: b.size }; off += b.size; return x; });
    const blocks = [...part(Z.kit, base), ...range(KIT_KEYS, (i) => part(INST, A.address(`inst${z}`, i))).flat()]; composite.set(z, { size: off, blocks }); } return composite.get(z); };
  const zoneArea = (z) => { const k = kinds[z] ?? 'zcore'; if (k === 'kit') return { L: KITSET(z), base: A.address('kit', z) }; if (k in ONLY) return { L: areaOf(k).L, base: A.address(k) }; return { L: areaOf(k).L, base: A.address(k, z) }; };
  const inside = (s, raw) => { if (!A.messages.recognise(raw)) return null; const a = at(...raw.slice(8, 12)) - s.base; const n = raw.length - 14; const b = s.L.blocks.find((x) => a >= x.addr && a + n <= x.addr + x.size); return b ? [b.off + a - b.addr, n] : null; };
  const zoneSteps = range(ZONES, (z) => ({
    label: `Tone of zone ${z + 1} (after the scene)`, seconds: 4, entry: 'Tones of the zones', group: 'Tones of the zones',
    bytes: (ctx) => { const s = zoneArea(z); return s.L.blocks.map((b) => rq1(Z.model, ctx.deviceId, intToAddr(s.base + b.addr), b.size)); },
    accept: (raw) => !!inside(zoneArea(z), raw),
    expect: (got) => { const s = zoneArea(z); let n = 0; const seen = new Set(); for (const m of got) { const x = inside(s, m); if (x && !seen.has(x[0])) { seen.add(x[0]); n += x[1]; } } return n >= s.L.size; },
    timeout: 4000, quiet: 1000, retry: 2, silentOk: true, // a bank of an expansion may answer elsewhere
    get area() { return zoneArea(z); },
  }));
  const requests = [...A.messages.requests, ...zoneSteps];

  // ---------------------------------------------------------------- simulator
  /** The unit's temporary memory as the address map prints it. Presets are first values with their names. */
  function simulate() {
    const demo = sceneInit();
    setName(demo, 'Demo Scene');
    range(ZONES, (z) => { put(SCENE, demo, `z${z + 1}_zone_receive_switch`, 1); const g = GROUPS.find((x) => x.name === (cfg.demo[z] ?? [])[0]) ?? toneAt(demo, ZONE[z].off).group; demo.set(toneBytes(g, (cfg.demo[z] ?? [0, 0])[1]), ZONE[z].off); });
    const sim = A.simulator(cfg.identity, {
      extra: [[SETUP_AT, [85, 0, 0, 64, 64]]],
      after: (a, mem) => {
        if (a === SETUP_AT) { const [msb, lsb, pc] = mem.get(SETUP_AT); if (msb === 85 && lsb * 128 + pc < cfg.scenes) { const d = Uint8Array.from(demo); setName(d, `Scene ${sceneText(lsb * 128 + pc)}`); load(d); } }
        for (const [z, b] of ZONE.entries()) if (a >= SCENE_AT + b.addr && a < SCENE_AT + b.addr + 3) loadTone(z);
      },
    });
    const drop = (z) => { for (const k of ['zcore', 'kit', 'sna', 'exsn', ...(hasModels ? ['model'] : [])]) { const L = areaOf(k).L; for (const b of L.blocks) sim.state.mem.delete(A.address(k, z) + b.addr); }
      for (let i = 0; i < KIT_KEYS; i++) for (const b of INST.blocks) sim.state.mem.delete(A.address(`inst${z}`, i) + b.addr); };
    // only the area of the tone's engine answers; what the unit does with the others is not documented
    function loadTone(z) {
      const x = toneAt(sim.state.mem.get(zoneAddr(z)));
      drop(z);
      if (!x) return;
      const k = x.group.kind;
      if (k in ONLY && z !== ONLY[k]) return;
      const ar = areaOf(k); const d = Uint8Array.from(ar.init ? ar.init(z) : ar.L.init());
      const o = k === 'model' ? MODEL_NAME : 0;
      setName(d.subarray(o, o + NAME_LENGTH), x.group.names?.[x.i] ?? `${x.group.user ? 'User' : 'Tone'} ${num(x.i + 1, 4)}`);
      sim.put(ar.L, k in ONLY ? ar.base : A.address(k, z), d);
    }
    const load = (d) => { sim.put(SCENE, SCENE_AT, d); range(ZONES, loadTone); };
    sim.ensure(0); if (cfg.vocoder) sim.ensure(VOCODER_AT);
    load(demo);
    const own = sim.handle;
    // the generic simulator makes an area at its first request: a zone's other engines stay silent
    const silent = (m) => { if (m[0] !== 0xf0 || !A.messages.isOwn(m) || !(m[7] === 0x11 || m[7] === 0x12)) return false; const f = A.find(at(...m.slice(8, 12))); if (!f) return false; const z = f.area.key.startsWith('inst') ? Number(f.area.key.slice(4)) : f.i; const k = f.area.key.startsWith('inst') ? 'kit' : f.area.key;
      return k in KINDS && toneAt(sim.state.mem.get(zoneAddr(ONLY[k] ?? z)))?.group.kind !== k; };
    return { state: sim.state, handle: (m) => (silent(m) ? [] : own(m)) };
  }

  const def = {
    identity: { family: cfg.identity.slice(6, 8), model: cfg.identity.slice(8, 10) },
    ...(cfg.describeIdentity ? { describeIdentity: cfg.describeIdentity } : {}), ...(cfg.ports ? { ports: cfg.ports } : {}),
    unitSetup: cfg.unitSetup, coverage: cfg.coverage,
    sysex: { manufacturer: [0x41], model: Z.model, deviceIdDefault: 0x10 }, minGap: 20, speedTest: { only: true, read: { dump: 'scene' } },
    ...A.messages, requests, fullDump: requests.map((r) => r.label), simulate,
    readFile: (f, bytes, { chosen = false } = {}) => (chosen ? F.readFile(f, bytes) : null),
    objects: [sceneObject, toneObject, kitObject, instObject, snaObject, ...(hasOrgan ? [organObject] : []), ...(VP ? [vpianoObject] : []), exsnObject, ...(hasModels ? [modelObject] : []), ...(cfg.vocoder ? [vocoderObject] : []), systemObject],
  };
  return { def, _test: { Z, A, B, TR, V, F, S, MODEL: Z.model, SCENE, SYSTEM, VOCODER, SNA, EXSN, VP, ORGAN, MODELTONE, INST, ZONE, GROUPS, INSTRUMENTS, BARS, toneAt, toneBytes, target, sceneInit, kinds, zoneSteps, memoOf, setMemo, MEMO, MODEL_NAME, SETUP_AT, SCENE_AT, VOCODER_AT } };
}
