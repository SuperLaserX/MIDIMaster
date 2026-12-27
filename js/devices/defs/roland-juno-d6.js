// Roland JUNO-D6, JUNO-D7 and JUNO-D8 (2024): ZEN-Core keyboards. A scene has seven tone parts and a rhythm part (Part R),
// arpeggiators and an eight-part step sequencer. Addresses, ranges and texts from Roland's MIDI Implementation 1.00; preset,
// wave and instrument names, effect types and the vocoder's settings from the readable files of update 1.20. The main program
// is encrypted: docs/devices/roland-juno-d6.md. Only what plays now can be reached, no user memory has an address.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { zencore, nameOf, setName, NAME_LENGTH } from './zencore-layout.js';
import { zencoreTranslator } from './zencore-translate.js';
import { zencoreViews } from './zencore-views.js';
import { zencoreFiles } from './zencore-files.js';
import { withPanel } from './zencore-panel.js';
import { sceneBlocks, changeObject } from './zencore-scene.js';
import { zencoreAreas, at } from './zencore-areas.js';
import { zencoreInst, INST_ENVELOPES } from './zencore-inst.js';
import { zoneSceneTranslator } from './zencore-fantom-translate.js';
import { SCREEN, SYNTH_EFFECTS } from './zencore-synth-names.js';
import { PRESETS } from './zencore-presets.js';
import { FANTOM_0 } from './roland-fantom-0-data.js';
import { JUNO_D, TONES, KITS } from './roland-juno-d6-data.js';

const N = 'JUNO-D';
const PARTS = 8; // the last is Part R, the rhythm part
const TONE_PARTS = 7;
const RHYTHM = 7;
const STEPS = 64;
const VOICES = 8;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const num = (n, w) => String(n).padStart(w, '0');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const partName = (i) => (i === RHYTHM ? 'Part R' : `Part ${i + 1}`);
const list = (names, first = 0) => ({ options: names.map((t, i) => [i + first, t]), format: undefined, control: 'list' });
const SETUP_AT = at(0, 0x10);
const SCENE_AT = at(1);
const KIT_AT = at(3);
const INST_AT = at(3, 0x30);

const Z = zencore({
  model: [1, 5, 0x0a], synthPartial: 30, categories: 50, drift: false, kitPhrase: false, insts: [0, 1, 5], waves: [8, 10, 11, 16, 48],
  mfxTypes: 93, chorusTypes: 9, reverbTypes: 7, moreChorus: SYNTH_EFFECTS.moreChorus, moreReverb: SYNTH_EFFECTS.moreReverb, limits: { comp_output_assign: 2 },
});
for (const L of [Z.tone, Z.kit]) L.requests = L.blocks.map((b) => [b.addr, b.size]); // sizes as the address map prints them
const TR = zencoreTranslator(Z, { id: 'roland-juno-d6', model: N });
const V = zencoreViews(Z, TR);
const F = zencoreFiles(Z);
const B = sceneBlocks(Z, { ...JUNO_D, Vocoder: [82, []], 'Inst Common': FANTOM_0['Inst Common'], ...INST_ENVELOPES });
const { INST, instInit, instView } = zencoreInst(Z, B);

// ------------------------------------------------------------------ tones and kits: bank select and program
const group = (name, msb, lsb, kind, names, count = names?.length) => ({ name, msb, lsb, kind, names, count, user: !names });
const GROUPS = [
  group('USER', 71, 24, 'tone', null, 128), group('PR-A', 71, 109, 'tone', TONES), group('PR-B', 87, 64, 'tone', PRESETS['PR-B'].split('|')), group('PR-C', 87, 68, 'tone', PRESETS['PR-C'].split('|')),
  group('PR-D', 87, 69, 'tone', PRESETS['PR-D'].split('|')), group('PR-E', 87, 78, 'tone', PRESETS['XV-5080'].split('|')), group('COMMON', 87, 85, 'tone', PRESETS.COMMON.split('|')),
  group('USER', 70, 7, 'kit', null, 16), group('PR-A', 70, 74, 'kit', KITS), group('COMMON', 86, 65, 'kit', PRESETS['CMN DRUM'].split('|')),
].map((g, index) => ({ ...g, index }));
const byKind = (kind) => GROUPS.filter((g) => g.kind === kind);
/** The sound three bytes stand for: { group, i }, or null for a bank the document does not name. */
function toneAt(b, o = 0) {
  const g = GROUPS.find((x) => x.msb === b[o] && b[o + 1] >= x.lsb && (b[o + 1] - x.lsb) * 128 + b[o + 2] < x.count);
  return g ? { group: g, i: (b[o + 1] - g.lsb) * 128 + b[o + 2] } : null;
}
const toneBytes = (g, i) => [g.msb, g.lsb + (i >> 7), i & 127];
const lists = GROUPS.map((g) => range(g.count, (i) => [i, `${num(i + 1, g.kind === 'kit' ? 3 : 4)} ${g.names?.[i] ?? ''}`.trim()]));
const numbers = range(128, (i) => [i, num(i + 1, 3)]);
/** Bank select MSB, LSB and program of a part as a bank list and a tone list; all three bytes go out together. */
function tonePicker(o, kind, { prefix, section }) {
  const more = { section, group: 'Part', offset: o, sendBytes: [o, 3], relayout: true };
  const groups = byKind(kind);
  const banks = groups.map((g) => [g.index, g.name]);
  const bankOf = (d) => toneAt(d, o)?.group.index ?? 1000 + d[o] * 128 + d[o + 1];
  return [
    { ...more, key: `${prefix}tone_bank`, label: 'Bank', size: 2, options: banks, default: groups[1].index, bank: true,
      get: bankOf, set: (d, v) => { if (v === bankOf(d)) return; if (GROUPS[v]) d.set(toneBytes(GROUPS[v], 0), o); else if (v >= 1000) { d[o] = (v - 1000) >> 7; d[o + 1] = (v - 1000) & 127; } },
      dynamic: (d) => { const v = bankOf(d); return groups.some((g) => g.index === v) ? {} : { options: [...banks, [v, GROUPS[v] ? `${GROUPS[v].name} ${GROUPS[v].kind}s` : `Bank ${d[o]} / ${d[o + 1]}`]] }; } },
    { ...more, key: `${prefix}tone`, label: kind === 'kit' ? 'Kit' : 'Tone', size: 3, min: 0, max: 2047, default: 0, program: true, options: numbers,
      get: (d) => toneAt(d, o)?.i ?? d[o + 2], set: (d, v) => { const x = toneAt(d, o); if (x) d.set(toneBytes(x.group, Math.min(v, x.group.count - 1)), o); else d[o + 2] = v & 127; },
      dynamic: (d) => { const x = toneAt(d, o); return x ? { options: lists[x.group.index] } : {}; } },
  ];
}

// ------------------------------------------------------------------ names on the screen
const each = (n, from, to) => Object.fromEntries(range(n, (i) => [from(i + 1), to(i + 1)]));
const note = { format: SCREEN.note };
const FUNCS = { 'Hold Pedal Function': 'Hold', 'Control Pedal Function': 'Control', ...each(4, (n) => `Knob ${n} Function`, (n) => `Knob ${n}`), 'Pitch Bend Function': 'Pitch Bend', 'Modulation Function': 'Modulation' };
const funcGroup = (l) => (/Pedal/.test(l) ? 'Pedals' : /^Knob/.test(l) ? 'Knobs' : /^Pitch Bend|^Modulation/.test(l) ? 'Bend and modulation' : null);
const L_COMMON = { ...FUNCS, 'Scene Level': 'Level', 'Scene Tempo': 'Tempo', ...each(8, (n) => `Voice Reserve Part ${n === 8 ? 'R' : n}`, (n) => partName(n - 1)), ...each(4, (n) => `Control Source ${n}`, (n) => `Ctrl Src ${n}`), 'Chord Memory Switch': 'Switch', 'Chord Memory Form': 'Form', 'Chord Memory Key': 'Key', 'Rolled Chord Switch': 'Rolled Chord', 'Rolled Chord Type': 'Rolled Type' };
const commonGroup = (l) => funcGroup(l) ?? (/^Voice/.test(l) ? 'Voice reserve' : /^Control Source/.test(l) ? 'Control sources' : /Chord/.test(l) ? 'Chord memory' : 'Scene');
const partGroup = (l) => (/^Output|Follow/.test(l) ? 'Sends' : SCREEN.partGroup(l));
const L_ZONE = { ...SCREEN.zone, 'Receive Hold Pedal': 'Rx Hold Pedal', 'Receive Control Pedal': 'Rx Ctrl Pedal', ...each(4, (n) => `Receive Knob ${n}`, (n) => `Rx Knob ${n}`), 'Receive Pitch Bend': 'Rx Pitch Bend', 'Receive Modulation': 'Rx Modulation', 'Master Keyboard Tx Channel': 'Mkb Ch', 'Master Keyboard Program Change': 'Program Change Sent' };
const zoneGroup = (l) => (/^Receive/.test(l) ? 'Ctrl Rx' : /^Master|^Tx/.test(l) ? 'MIDI out' : 'Keyboard');
const L_ARP = { 'Part Switch': 'Arpeggio Sw', 'Octave Range': 'Oct Range', 'Shuffle Resolution': 'Shuffle Reso', 'Offset Velocity': 'Offset Velo', 'Arp Style': 'Style', 'Arp Variation': 'Variation' };
const L_SYS = { ...SCREEN.system, 'Scale Tune Switch': 'Scale Tune Sw', ...each(4, (n) => `System Control Source ${n}`, (n) => `Sys Ctrl Src ${n}`), 'Receive Start/Stop': 'Rx Start/Stop', 'Mic Noise Suppressor Switch': 'NS Switch', 'Mic Noise Suppressor Threshold': 'NS Threshold', 'Mic Noise Suppressor Release': 'NS Release', ...Object.fromEntries(['Switch', 'Level', 'Type', 'Pre-LPF', 'Time', 'Delay Feedback'].map((x) => [`Mic Reverb ${x}`, `Rev ${x}`])), ...Object.fromEntries(['Switch', 'Type', 'Level', 'Count-In'].map((x) => [`Metronome ${x}`, x])) };
const systemGroup = (l) => (/^Metronome/.test(l) ? 'Metronome' : /^Mic Reverb/.test(l) ? 'Mic reverb' : /^Mic Comp/.test(l) ? 'Mic compressor' : /^Mic Noise/.test(l) ? 'Mic noise suppressor' : /Control Source/.test(l) ? 'Control sources' : /(Tempo|Chorus|Reverb) Source|^System Tempo/.test(l) ? 'Tempo and effect sources' : /Receive|Channel|Remote|Local/.test(l) ? 'MIDI' : 'General');
const systemSection = { 'Mic reverb': 'mic', 'Mic compressor': 'mic', 'Mic noise suppressor': 'mic' };
const L_CTL = { ...FUNCS, 'Transmit Program Change': 'Tx PC', 'Transmit Bank Select': 'Tx Bank', 'Keyboard Velocity': 'Velocity', 'Keyboard Velocity Curve': 'Velo Curve', 'Keyboard Velocity Curve Offset': 'Curve Offset', 'Hold Pedal Source': 'Hold Source', 'Hold Pedal Polarity': 'Hold Polarity', 'Control Pedal Source': 'Control Source', 'Control Pedal Polarity': 'Control Polarity', 'Pitch Bend Source': 'Bend Source', 'Modulation Source': 'Mod Source', ...each(8, (n) => `Pad ${n} Note Number`, (n) => `Pad ${n} Note`) };
const ctlGroup = (l) => (/^Pad/.test(l) ? 'Pads' : /^Transmit/.test(l) ? 'MIDI Tx' : funcGroup(l) ?? 'Keyboard');
const L_EQ = { ...SCREEN.eq, 'EQ Switch': 'EQ Sw' };

// ------------------------------------------------------------------ the scene
const partRows = (i) => (off) => {
  const w = { prefix: `z${i + 1}_`, section: `part${i + 1}` };
  const rows = B.rowParams('Scene Part', off, { ...w, group: partGroup, labels: { ...SCREEN.part, 'Part Switch': 'Part Sw', 'Output Assign': 'Output' } }).filter((p) => p.offset < off + 2 || p.offset > off + 4);
  rows.splice(2, 0, ...tonePicker(off + 2, i === RHYTHM ? 'kit' : 'tone', w));
  return rows;
};
// the engine's own table of the vocoder's 20 parameters: 1 the vocoder, 2 the pitch corrector
const MIC = (dry) => [['Mic Dry Level', '0~127', 0, 127, dry], ['Mic Sens', '-24.0~+24.0 [dB]', -48, 48, 0], ['Pan', 'L64~63R', 0, 127, 64], ['Level', '0~127', 0, 127, 127]];
const KEYS = 'C|C#|D|D#|E|F|F#|G|G#|A|A#|B';
const VOCODER = [{ name: 'OFF', rows: [] }, { name: 'Vocoder', rows: [['Envelope', 'SHARP|SOFT|LONG', 0, 2, 0], ...MIC(0)] },
  { name: 'Auto Pitch', rows: [['Type', 'SOFT|HARD|ELECTRIC1|ELECTRIC2|ROBOT', 0, 4, 0], ['Scale', 'Chromatic|Major|Minor|Pentatonic|Ryukyu|Aug|#5', 0, 6, 0], ['Key', KEYS, 0, 11, 0], ['Octave', '-1~+1', -1, 1, 0], ['Gender', '-10~+10', -10, 10, 0], ['Note', KEYS, 0, 11, 0], ['Delay', '0~100 [msec]', 0, 100, 0], ['Tone', '-50~+50', -50, 50, 0], ...MIC(0)] }];
const vocoderRows = (off) => Z.typedParams({ types: VOCODER, base: off, typeAt: 1, first: 2, slots: 20, prefix: 'voc_', section: 'vocoder', group: 'Vocoder', labels: VOCODER.map((t, i) => [i, t.name]),
  fixed: [{ key: 'voc_switch', label: 'Switch', section: 'vocoder', group: 'Vocoder', offset: off, size: 1, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', default: 0 }] });
const partMore = (i) => ({ section: `part${i + 1}` });
const SCENE = B.layout('scene', [
  { struct: 'Scene Common', addr: 0, section: 'common', group: commonGroup, labels: L_COMMON, more: { 'Scene Tempo': SCREEN.tempo, 'Current Part': { ...list(range(PARTS, partName), 1), default: 1 }, 'Rhythm Group': { ...list(range(30, (i) => String(i + 1))), help: 'Roland does not publish which group has which number' } } },
  ...range(PARTS, (i) => ({ struct: 'Scene Part', part: i, addr: at(0, 0, 1 + i), params: partRows(i) })),
  ...range(PARTS, (i) => ({ struct: 'Scene EQ', part: i, addr: at(0, 0, 9 + i), prefix: `eq${i + 1}_`, ...partMore(i), group: 'EQ', labels: L_EQ })),
  ...range(PARTS, (i) => ({ fx: 'mfx', part: i, addr: at(0, 0, 0x11 + 2 * i), prefix: `mfx${i + 1}_`, section: `mfx${i + 1}`, group: `MFX ${partName(i)}` })),
  ...range(PARTS, (i) => ({ struct: 'Scene Zone', part: i, addr: at(0, 0, 0x21 + i), prefix: `k${i + 1}_`, ...partMore(i), group: zoneGroup, labels: L_ZONE, more: { 'Keyboard Range Lower': note, 'Keyboard Range Upper': note } })),
  { fx: 'mfx', key: 'ifx', part: 8, addr: at(0, 0, 0x29), prefix: 'ifx_', section: 'ifx', group: 'IFX' },
  { fx: 'chorus', key: 'cho', addr: at(0, 0, 0x2b), prefix: 'cho_', section: 'fx', group: 'Chorus' },
  { fx: 'reverb', key: 'rev', addr: at(0, 0, 0x2c), prefix: 'rev_', section: 'fx', group: 'Reverb' },
  { struct: 'Vocoder', addr: at(0, 0, 0x2d), params: vocoderRows },
  { struct: 'Arpeggio Common', addr: at(0, 0, 0x2e), prefix: 'arp_', section: 'common', group: 'Arpeggio', labels: { 'Hold Switch': 'Hold' } },
  ...range(PARTS, (i) => ({ struct: 'Arpeggio Part', part: i, addr: at(0, 0, 0x2f + i), prefix: `a${i + 1}_`, ...partMore(i), group: 'Arpeggio part', labels: L_ARP, more: { 'Arp Style': list(range(128, (n) => num(n + 1, 3)), 1), 'Arp Variation': { input: 'number' } } })),
]);
const PART = SCENE.blocks.filter((b) => b.key === 'Scene Part');
const put = (L, d, k, v) => writeParam(d, { ...L.p(k), dynamic: undefined }, v);
const get = (L, d, k) => readParam(d, { ...L.p(k), dynamic: undefined });
function sceneInit() {
  const d = SCENE.init();
  setName(d, 'INIT SCENE');
  put(SCENE, d, 'scene_level', 127);
  Z.setType(d, SCENE.block('Vocoder').off, 1, 2, 20, VOCODER, 0);
  range(PARTS, (i) => {
    const [z, k] = [`z${i + 1}_`, `k${i + 1}_`];
    d.set(toneBytes(byKind(i === RHYTHM ? 'kit' : 'tone')[1], 0), PART[i].off + 2);
    for (const [key, v] of [['part_switch', 1], ['part_level', 100], ['part_pan', 64], ['part_mono_poly', 2], ['part_legato_switch', 2], ['part_bend_range', 25], ['part_portamento_switch', 2], ['part_portamento_time', 128], ['bend_mode', 2], ['unison_switch', 2], ['voice_assign_mode', 1], ['follow_tone_mfx', 1], ['part_scale_tune_type', 1], ['keyboard_fixed_velocity', 100], ['receive_channel', i === RHYTHM ? 10 : i + 1]]) put(SCENE, d, z + key, v);
    for (const p of SCENE.params) if (p.section === `part${i + 1}` && ['Ctrl Rx', 'MIDI'].includes(p.group) && p.control === 'switch') writeParam(d, p, 1);
    for (const g of ['input', 'low', 'mid', 'high']) put(SCENE, d, `eq${i + 1}_eq_${g}_gain`, 1024); // 0 dB
    for (const [key, v] of [['keyboard_switch', i ? 0 : 1], ['keyboard_range_upper', 127], ['velocity_range_upper', 127], ['master_keyboard_tx_channel', i + 1]]) put(SCENE, d, k + key, v);
    for (const [key, v] of [['duration', 80], ['mode', 4], ['scale', 6], ['octave_range', 0], ['arp_style', 1]]) put(SCENE, d, `a${i + 1}_${key}`, v);
  });
  return d;
}

// ------------------------------------------------------------------ the step sequencer: settings and 64 steps of 8 voices for each part
const NOTES = [[127, 'OFF'], ...range(128, (n) => [128 + n, SCREEN.note(n)])];
const seqRows = (off) => {
  const row = (grp, section, key, name, k, size, o) => range(STEPS, (s) => ({ key: `s${s + 1}_${key}`, label: `Step ${s + 1} ${name}`, section, group: grp, offset: off + 64 * s + k, ...(size > 1 ? { nibbles: size } : { size }), ...o }));
  return [
    ...range(VOICES, (v) => {
      const [g, s] = [`Voice ${v + 1}`, v < 4 ? 'v1' : 'v5'];
      return [
        ...row(g, s, `note${v + 1}`, 'Note', 2 * v, 2, { min: 127, max: 255, options: NOTES, default: 127, control: 'list' }), ...row(g, s, `velo${v + 1}`, 'Velocity', 16 + v, 1, { min: 0, max: 127, default: 100 }),
        ...row(g, s, `gate${v + 1}`, 'Gate', 24 + v, 1, { min: 0, max: 101, options: range(102, (i) => [i, i > 100 ? 'TIE' : `${i} %`]), default: 80, control: 'list' }), ...row(g, s, `sub${v + 1}`, 'Sub Step', 56 + v, 1, list(['OFF', 'FLAM', '1/4', '1/3', '1/2'])),
      ];
    }).flat(),
    ...range(4, (c) => [
      ...row(`Control ${c + 1}`, 'cc', `cc${c + 1}`, 'CC Number', 32 + 2 * c, 2, { min: 127, max: 255, options: [[127, 'OFF'], ...range(128, (n) => [128 + n, `CC${num(n, 2)}`])], default: 127, control: 'list' }),
      ...row(`Control ${c + 1}`, 'cc', `value${c + 1}`, 'CC Value', 40 + 2 * c, 2, { min: 0, max: 255, default: 0 }),
    ]).flat(),
  ].map((p) => ({ min: 0, max: p.options?.at(-1)[0], default: 0, ...p }));
};
const DATA = sceneBlocks(Z, { ...JUNO_D, 'Sequencer Data': [64 * STEPS, []] });
const seqLayout = (i) => DATA.layout('sequence', [ // both blocks lie at a different distance for each part
  { struct: 'Sequencer', addr: 0, prefix: 'q_', section: 'v1', group: 'Sequence', labels: { 'CC Switch': 'CC Sw', 'Mute Switch': 'Mute' }, more: { 'Step Length': { default: 16 }, Scale: { default: 4 } } },
  { struct: 'Sequencer Data', addr: at(0, 0, 0x10 + 0x1e * i), params: i ? () => [] : seqRows },
]);
const SEQ = seqLayout(0);
const SEQS = range(PARTS, (i) => { const L = i ? seqLayout(i) : SEQ; return { ...SEQ, blocks: L.blocks, requests: L.requests, span: L.span }; });
const seqAt = (i) => SCENE_AT + at(0, 0, 0x37 + 2 * i);

// ------------------------------------------------------------------ system
const SYSTEM = B.layout('system', [
  { struct: 'System Common', addr: 0, prefix: 'sys_', section: 'system', group: systemGroup, labels: L_SYS, more: { 'Master Tune': SCREEN.masterTune, 'System Tempo': SCREEN.tempo } },
  { struct: 'System Control', addr: at(0, 0, 1), prefix: 'ctl_', section: 'control', group: ctlGroup, labels: L_CTL, more: Object.fromEntries(range(PARTS, (i) => i + 1).flatMap((n) => [[`Pad ${n} Part`, list(range(PARTS, partName), 1)], [`Pad ${n} Note Number`, note]])) },
  { fx: 'chorus', key: 'cho', addr: at(0, 0, 2), prefix: 'cho_', section: 'fx', group: 'Chorus' },
  { fx: 'reverb', key: 'rev', addr: at(0, 0, 3), prefix: 'rev_', section: 'fx', group: 'Reverb' },
  { struct: 'System EQ', addr: at(0, 0, 4), prefix: 'eq_', section: 'eq', group: 'EQ', labels: { ...SCREEN.eq, 'EQ Switch': 'Switch' } },
]);
for (const p of SYSTEM.params) if (systemSection[p.group]) p.section = systemSection[p.group];

// ------------------------------------------------------------------ addresses
const A = zencoreAreas(Z, {
  name: N, definition: () => def,
  areas: [
    { key: 'system', label: 'System', base: 0, L: SYSTEM, object: 'system', seconds: 1 },
    { key: 'scene', label: 'Scene being played', base: SCENE_AT, L: { ...SCENE, init: sceneInit }, object: 'scene', seconds: 3 },
    ...range(PARTS, (i) => ({ key: `seq${i}`, label: `Sequence of ${partName(i)}`, base: seqAt(i), L: SEQS[i], regions: [0], object: 'sequence', entry: 'Sequences of the parts', seconds: 3 })),
    { key: 'tone', label: (i) => `Tone of ${partName(i)}`, base: at(2), step: at(0, 1), count: TONE_PARTS, L: Z.tone, object: 'tone', entry: 'Tones of the parts', seconds: 3 },
    { key: 'kit', label: 'Drum kit of Part R', base: KIT_AT, L: Z.kit, object: 'kit', seconds: 8 },
    { key: 'inst', label: 'Drum instrument', base: INST_AT, L: { ...INST, init: instInit }, object: 'inst', seconds: 1 },
  ],
});

// ------------------------------------------------------------------ pages of a part's sound
const NOT_TRIED = 'Never tried on a unit.';
const target = { part: 0, seq: 0 };
const partAddr = (i) => SCENE_AT + PART[i].addr;
const partTarget = (key, count, title) => ({ label: 'Edit', title, options: () => range(count, (i) => [String(i), partName(i)]), value: () => String(target[key]), set: (v) => { target[key] = Number(v); } });
function selectTone(ctx, i, g, n) {
  const b = toneBytes(g, n);
  if (ctx?.loaded?.has?.('scene') && ctx.data?.scene) ctx.data.scene.set(b, PART[i].off + 2);
  return A.setBytes(ctx.deviceId, partAddr(i) + 2, b);
}
/** The list of sounds of a tone or kit page. Presets and user sounds have no address: the part takes one, then it is read. */
function soundSlots(kind, L, base, part) {
  const groups = byKind(kind);
  const name = async (api) => nameOf(await A.readBytes(api, base() + L.blocks[0].addr, L.blocks[0].size));
  return {
    label: kind === 'kit' ? 'Drum kits' : 'Tones', banks: groups.map((g) => [g.index, g.name]), count: (b) => GROUPS[b].count, slotLabel: (b, i) => num(i + 1, kind === 'kit' ? 3 : 4), needs: 'sysex', name: nameOf,
    names: (b) => GROUPS[b].names ?? null, writable: () => false,
    scanNote: () => 'The part has to play each sound to tell its name. The one it plays now comes back after that, without its unsaved changes.',
    scanBank: async (api, b, onName, stop) => {
      const p = part(); const g = GROUPS[b];
      const was = Array.from((await A.readBytes(api, partAddr(p), JUNO_D['Scene Part'][0])).subarray(2, 5)); // the whole block: a request has a fixed start and size
      const pick = (x) => api.g.client.send(Uint8Array.from(A.setBytes(api.ctx.deviceId, partAddr(p) + 2, x)));
      try {
        for (let i = 0; i < g.count && !stop?.(); i++) { await pick(toneBytes(g, i)); await sleep(api.g.demo ? 0 : 250); onName(i, await name(api)); }
      } finally { await pick(was); }
    },
    recall: (b, i, ctx) => selectTone(ctx, part(), GROUPS[b], i),
    fetch: async (api, b, i) => {
      const wanted = GROUPS[b].names?.[i];
      await api.g.client.send(Uint8Array.from(selectTone(api.ctx, part(), GROUPS[b], i)));
      for (let t = 0; ; t++) {
        await sleep(api.g.demo ? 0 : 250);
        const d = await A.read(api, L, base());
        if (!wanted || nameOf(d) === wanted || t > 7) { if (wanted && nameOf(d) !== wanted) api.toast?.(`${partName(part())} answers with "${nameOf(d)}".`, 'warn'); return d; }
      }
    },
    note: () => `Play puts it in ${kind === 'kit' ? 'Part R' : 'the selected part'}, Edit also reads it.`,
  };
}
const partChannel = (ctx, i) => { const s = ctx?.data?.scene; return s ? Math.max(0, get(SCENE, s, `z${i + 1}_receive_channel`) - 1) : i === RHYTHM ? 9 : i; };
const keep = `Write it on the ${N} to keep it: no memory can be reached over MIDI.`;
const nameField = (base) => ({ length: NAME_LENGTH, help: 'Printable ASCII', get: nameOf, set: (d, s) => setName(d, s), send: (d, ctx) => [Z.nameMessage(ctx.deviceId, base(), d)] });
const withName = (base) => ({ name: nameOf, setName: (d, s) => setName(d, s), nameField: nameField(base) });
const sendAll = (title, L, base) => ({ label: `Send to ${N}`, title, memory: false, build: (d, ctx) => A.write(ctx.deviceId, L(), base(), d) });

const toneBase = () => A.address('tone', target.part);
const toneObject = withPanel({
  ...V.tone({ base: toneBase, isBase: A.baseIn(['tone']), what: N }), key: 'tone', page: 'Tone', label: 'Tone', icon: '◆', namesFrom: ['tone'], fromSyx: A.fromSyx(Z.tone, ['tone']),
  target: partTarget('part', TONE_PARTS, 'The part whose tone this page edits'),
  sendAll: { label: `Send to ${N}`, title: 'Write the whole tone into the part', memory: false, build: (d, ctx) => Z.write(ctx.deviceId, Z.tone, toneBase(), d) },
  note: `${NOT_TRIED} The tone of the selected part, heard at once. ${keep}`,
  slots: soundSlots('tone', Z.tone, toneBase, () => target.part),
}, { Z, base: toneBase, audition: (ctx) => ({ channel: partChannel(ctx, target.part) }) });

const kitObject = {
  ...V.kit({ base: () => KIT_AT, isBase: A.baseIn(['kit']), what: N, channel: (g) => partChannel(g.ctx, RHYTHM) }), key: 'kit', page: 'Drum kit', label: 'Drum kit', icon: '◍', namesFrom: ['kit'], fromSyx: A.fromSyx(Z.kit, ['kit']),
  sendAll: { label: `Send to ${N}`, title: 'Write the whole drum kit into Part R', memory: false, build: (d, ctx) => Z.write(ctx.deviceId, Z.kit, KIT_AT, d) },
  note: `${NOT_TRIED} The drum kit of Part R, heard at once. ${keep}`,
  slots: soundSlots('kit', Z.kit, () => KIT_AT, () => RHYTHM),
};

const instObject = {
  ...A.live({ ...INST, init: instInit }, () => INST_AT), key: 'inst', page: 'Drum instrument', label: 'Drum instrument', icon: '●', cols: 3, init: instInit, mainlib: false, ...withName(() => INST_AT), ...instView,
  fromSyx: A.fromSyx({ ...INST, init: instInit }, ['inst']), sendAll: sendAll('Write the whole drum instrument', () => INST, () => INST_AT),
  note: `${NOT_TRIED} Roland gives one address for the instrument and does not say which key it is: probably the key that is selected on the ${N}.`,
};

// ------------------------------------------------------------------ sequencer page
const STEP_NOTE = 'One bar for each of the 64 steps; steps after Step Length do not play.';
const sequenceObject = {
  size: SEQ.size, params: SEQ.params, init: SEQ.init, needs: 'sysex', key: 'sequence', page: 'Sequencer', label: 'Sequence', icon: '▤', cols: 3, mainlib: false,
  fetch: (api) => A.read(api, SEQS[target.seq], seqAt(target.seq)),
  receive: (raw, data) => { const d = Uint8Array.from(data); return Z.place(SEQS[target.seq], seqAt(target.seq), raw, d) ? d : null; },
  sendParam: (p, v, data, ctx) => changeObject(Z, ctx.deviceId, SEQS[target.seq], seqAt(target.seq), p, data),
  toSyx: (data, ctx) => A.write(ctx?.deviceId ?? 0x10, SEQS[target.seq], seqAt(target.seq), data),
  fromSyx: (msgs) => { for (const [i, L] of SEQS.entries()) { const d = A.fromSyx(L, [`seq${i}`])(msgs); if (d) return d; } return null; },
  target: partTarget('seq', PARTS, 'The part whose steps this page edits'),
  sections: [{ key: 'v1', label: 'Voices 1-4' }, { key: 'v5', label: 'Voices 5-8' }, { key: 'cc', label: 'Control changes' }],
  layout: [{ group: 'Sequence', wide: true }, ...range(VOICES, (v) => ({ group: `Voice ${v + 1}`, wide: true })), ...range(4, (c) => ({ group: `Control ${c + 1}`, wide: true }))],
  groupInfo: {
    ...Object.fromEntries(range(VOICES, (v) => [`Voice ${v + 1}`, { note: `${STEP_NOTE} Gate is the length in percent of a step, TIE holds the note into the next one.`, steps: { end: 'q_step_length', lanes: { Note: 'Note', Velocity: 'Velocity', Gate: 'Gate', 'Sub Step': 'Sub step' }, height: 44 } }])),
    ...Object.fromEntries(range(4, (c) => [`Control ${c + 1}`, { note: `${STEP_NOTE} Heard when CC Sw is ON.`, steps: { end: 'q_step_length', lanes: { 'CC Number': 'Controller', 'CC Value': 'Value' }, height: 44 } }])),
  },
  sendAll: sendAll('Write the whole sequence into the part', () => SEQS[target.seq], () => seqAt(target.seq)),
  note: `${NOT_TRIED} The steps of the selected part in the scene being played: up to 8 notes and 4 control changes in a step. Write the scene on the ${N} to keep them.`,
};

// ------------------------------------------------------------------ scene and system pages
const ownKey = (k) => k.replace(/^zone_receive_switch$/, 'part_switch').replace(/^zone_/, 'part_').replace('_control_range', '_range');
const sceneT = zoneSceneTranslator({ L: SCENE, id: 'roland-juno-d6', zones: PARTS, key: ownKey, kit: RHYTHM, toneOf: (d, i) => { const x = toneAt(d, PART[i].off + 2); return { name: x?.group.names?.[x.i], kit: i === RHYTHM }; } });
const SCENE_BANKS = [['USER', 0, 128], ['PR-A', 64, 128], ['PR-B', 65, 128], ['PR-C', 66, 73]];
const recallScene = (dev, b, i) => A.setBytes(dev, SETUP_AT, [85, SCENE_BANKS[b][1], i]);
const MFX_CARDS = [...range(PARTS, (i) => `MFX ${partName(i)}`), 'IFX'];
const G_SCENE = ['Scene', 'Arpeggio', 'Chord memory', 'Voice reserve', 'Control sources', 'Pedals', 'Knobs', 'Bend and modulation', 'Part', 'Playing', 'Sends', 'Tuning', 'Tone offsets', 'Keyboard', 'EQ', 'Arpeggio part', 'Filter envelope offsets', 'Amp envelope offsets', 'Pitch envelope offsets', 'LFO depth offsets', 'Ctrl Rx', 'MIDI', 'MIDI out', 'Scale tune', 'Vocoder', 'Chorus', 'Reverb'];
const sceneSource = { note: 'Used when its Source on the System page is SCENE.' };
const sceneObject = {
  ...A.live({ ...SCENE, init: sceneInit }, () => SCENE_AT), key: 'scene', page: 'Scene', icon: '▦', label: 'Scene', cols: 3, autoLoad: true, init: sceneInit, namesFrom: ['scene'],
  sections: [{ key: 'common', label: 'Scene' }, ...range(PARTS, (i) => ({ key: `part${i + 1}`, label: partName(i) })), { key: 'vocoder', label: 'Vocoder' }, ...range(PARTS, (i) => ({ key: `mfx${i + 1}`, label: MFX_CARDS[i] })), { key: 'ifx', label: 'IFX' }, { key: 'fx', label: 'Chorus / Reverb' }],
  layout: [...G_SCENE.map((g) => ({ group: g })), ...MFX_CARDS.flatMap((g) => [{ group: g, wide: true }, { group: `${g} control` }])],
  groupInfo: {
    ...Object.fromEntries(MFX_CARDS.slice(0, PARTS).map((g) => [g, { note: 'Heard when Follow Tone MFX of the part is OFF. With ON the tone\'s own MFX plays.' }])),
    IFX: { note: 'For the parts whose Output is IFX.' }, Chorus: { note: 'Heard when Chorus Source is SCENE.' }, Reverb: { note: 'Heard when Reverb Source is SCENE.' }, Pedals: sceneSource, Knobs: sceneSource, 'Bend and modulation': sceneSource,
    'Arpeggio part': { note: 'Roland does not publish which style has which number.' }, 'MIDI out': { note: 'The settings after Tx Mode are used when it is MKB.' },
  },
  ...withName(() => SCENE_AT),
  sendAll: { label: `Send to ${N}`, title: 'Write the whole scene into the one being played, without its sequences', memory: false, build: (d, ctx) => A.write(ctx.deviceId, SCENE, SCENE_AT, d) },
  fromSyx: A.fromSyx({ ...SCENE, init: sceneInit }, ['scene']),
  toCommon: (d) => sceneT.toCommon(d), fromCommon: (c, base) => sceneT.fromCommon(c, base),
  note: `${NOT_TRIED} The scene being played; its steps are on the Sequencer page. ${keep}`,
  multi: {
    page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `part${i + 1}`, partLabel: partName,
    columns: [{ label: 'On', params: ['Part Sw'], role: 'on' }, { label: 'Channel', params: ['Rx Ch'], role: 'channel' }, { label: 'Bank', params: ['Bank'], role: 'patch' }, { label: 'Sound', params: ['Tone', 'Kit'] }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Keyboard', params: ['Keyboard Sw'] }],
    note: 'The channels belong to the scene. Program changes on Ctrl Ch (System page) change the scene.',
  },
  slots: {
    label: 'Scenes', banks: SCENE_BANKS.map(([n], b) => [b, n]), count: (b) => SCENE_BANKS[b][2], slotLabel: (b, i) => num(i + 1, 3), needs: 'sysex', name: nameOf, writable: () => false,
    scanNote: () => 'The unit has to call each scene up to tell its name: about 3 minutes. The scene in use comes back after that, without its unsaved changes. Stop playing first.',
    scanBank: async (api, b, onName, stop) => {
      const was = Array.from(await A.readBytes(api, SETUP_AT, 3));
      const call = async (x) => { await api.g.client.send(Uint8Array.from(A.setBytes(api.ctx.deviceId, SETUP_AT, x))); await sleep(api.g.demo ? 0 : 1000); };
      try {
        for (let i = 0; i < SCENE_BANKS[b][2] && !stop?.(); i++) { await call([85, SCENE_BANKS[b][1], i]); onName(i, nameOf(await A.readBytes(api, SCENE_AT, SCENE.blocks[0].size))); }
      } finally { await call(was); }
    },
    recall: (b, i, ctx) => recallScene(ctx.deviceId, b, i),
    fetch: async (api, b, i) => { await api.g.client.send(Uint8Array.from(recallScene(api.ctx.deviceId, b, i))); await sleep(api.g.demo ? 0 : 1000); return A.read(api, SCENE, SCENE_AT); },
    note: () => 'Play calls the scene up, Edit also reads it.',
  },
};
const systemSource = { note: 'Used when its Source is SYSTEM.' };
const systemObject = {
  ...A.live(SYSTEM, () => 0), key: 'system', page: 'System', icon: '⚙', label: 'System', cols: 3, init: SYSTEM.init, mainlib: false,
  sections: [{ key: 'system', label: 'System' }, { key: 'control', label: 'Controls' }, { key: 'mic', label: 'Mic' }, { key: 'fx', label: 'Chorus / Reverb' }, { key: 'eq', label: 'EQ' }],
  layout: ['General', 'MIDI', 'Tempo and effect sources', 'Control sources', 'Metronome', 'Keyboard', 'MIDI Tx', 'Pedals', 'Knobs', 'Bend and modulation', 'Mic noise suppressor', 'Mic compressor', 'Mic reverb', 'Chorus', 'Reverb', 'EQ'].map((g) => ({ group: g })).concat({ group: 'Pads', wide: true, rows: range(PARTS, (i) => ({ label: `Pad ${i + 1}`, keys: ['part', 'note_number', 'velocity'].map((k) => `ctl_pad_${i + 1}_${k}`) })) }),
  groupInfo: { Pedals: systemSource, Knobs: systemSource, 'Bend and modulation': systemSource, Chorus: { note: 'Heard when Chorus Source is SYSTEM.' }, Reverb: { note: 'Heard when Reverb Source is SYSTEM.' } },
  note: `${NOT_TRIED} Whether the ${N} keeps changes made over MIDI after power-off is not documented.`,
};

// ------------------------------------------------------------------ simulator
const IDENTITY = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x0a, 0x05, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0xf7]; // a JUNO-D6, as printed
/** The unit's temporary memory as the address map prints it. Presets are first values with their names. */
function simulate() {
  const demo = sceneInit();
  setName(demo, 'Demo Scene');
  range(TONE_PARTS, (i) => demo.set(toneBytes(GROUPS[1], 40 * i), PART[i].off + 2));
  const S = A.simulator(IDENTITY, {
    extra: [[SETUP_AT, [85, 64, 0]]],
    after: (a, mem) => {
      if (a === SETUP_AT) { const [msb, lsb, pc] = mem.get(SETUP_AT); const b = SCENE_BANKS.find((x) => x[1] === lsb); if (msb === 85 && b && pc < b[2]) { const d = Uint8Array.from(demo); setName(d, `Scene ${b[0]} ${num(pc + 1, 3)}`); load(d); } }
      const p = PART.findIndex((b) => a >= SCENE_AT + b.addr && a < SCENE_AT + b.addr + 5);
      if (p >= 0) loadTone(p);
    },
  });
  function loadTone(i) {
    const x = toneAt(S.state.mem.get(partAddr(i)), 2);
    if (!x || (x.group.kind === 'kit') !== (i === RHYTHM)) return;
    const L = i === RHYTHM ? Z.kit : Z.tone;
    const d = L.init();
    setName(d, x.group.names?.[x.i] ?? `User ${num(x.i + 1, 3)}`);
    if (L === Z.kit) range(16, (n) => writeParam(d, L.params.find((p) => p.key === `k${36 + n}_inst`), 1 + n)); // the first instruments, so that the demo has filled keys
    S.put(L, i === RHYTHM ? KIT_AT : A.address('tone', i), d);
  }
  function load(d) { S.put(SCENE, SCENE_AT, d); range(PARTS, loadTone); }
  S.ensure(0);
  load(demo);
  return { state: S.state, handle: S.handle };
}

export const def = {
  identity: { family: IDENTITY.slice(6, 8), model: IDENTITY.slice(8, 10) },
  describeIdentity: (raw) => (raw?.length === 15 && raw[5] === 0x41 && raw[6] === 0x0a && raw[7] === 5 && raw[10] < 3 ? `Roland JUNO-D${6 + raw[10]}, revision ${Array.from(raw.slice(11, 14), (b) => b.toString(16).padStart(2, '0')).join(' ')}` : null),
  ports: { input: /juno-?d[678]/i, output: /juno-?d[678]/i }, // the model names; the USB port's real name is not documented
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM EDIT: COMMON, MIDI', need: 'everything this editor reads and sends.', required: true },
  ],
  coverage: 'Edits the scene of a JUNO-D6, D7 or D8 with its parts, arpeggios, sequences, vocoder and effects, the tones, the drum kit and the system settings. Built from Roland\'s documents and the readable files of update 1.20: the OS is encrypted. Not checked on hardware.',
  sysex: { manufacturer: [0x41], model: Z.model, deviceIdDefault: 0x10 }, minGap: 20, speedTest: { only: true, read: { dump: 'scene' } },
  ...A.messages, simulate,
  readFile: (f, bytes, { chosen = false } = {}) => (chosen ? F.readFile(f, bytes) : null),
  objects: [sceneObject, sequenceObject, toneObject, kitObject, instObject, systemObject],
};
export const _test = { Z, A, B, TR, V, F, MODEL: Z.model, SCENE, SYSTEM, INST, SEQ, SEQS, seqAt, PART, GROUPS, SCENE_BANKS, VOCODER, toneAt, toneBytes, target, sceneInit, SETUP_AT, SCENE_AT, KIT_AT, INST_AT, IDENTITY };
export default def;
