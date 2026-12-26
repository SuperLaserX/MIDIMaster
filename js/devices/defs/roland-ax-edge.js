// Roland AX-Edge (2018): a shoulder synthesizer with ZEN-Core tones. A program has four parts and the carrier of the vocoder.
// Built from Roland's MIDI Implementation 1.01, the Parameter Guide (eng03) and the readable files of update 1.11. The
// program that runs the unit is encrypted: nothing here was checked against it, nor on a unit. docs/devices/roland-ax-edge.md.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { zencore, nameOf, setName, NAME_LENGTH } from './zencore-layout.js';
import { zencoreTranslator } from './zencore-translate.js';
import { zencoreViews } from './zencore-views.js';
import { zencoreFiles } from './zencore-files.js';
import { zencoreBanksPage } from './zencore-banks.js';
import { withPanel } from './zencore-panel.js';
import { sceneBlocks } from './zencore-scene.js';
import { zencoreAreas, at } from './zencore-areas.js';
import { SCREEN } from './zencore-synth-names.js';
import { PRESETS } from './zencore-presets.js';
import { AX_EDGE } from './roland-ax-edge-data.js';

const N = 'AX-Edge';
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const num = (n, w) => String(n).padStart(w, '0');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const PART_NAMES = ['Part 1', 'Part 2', 'Part 3', 'Part 4', 'Carrier'];
const PROGRAMS = 320;
const USER_TONES = 256;
const TEMP = at(1);
const SETUP = at(2);

const Z = zencore({ model: [0, 0, 0, 0x52], synthPartial: 29, categories: 49, portamentoCurve: [0, 2], mfxTypes: 90, chorusTypes: 9, reverbTypes: 7 });
Z.tone.requests = Z.tone.blocks.map((b) => [b.addr, b.size]);
// Pitch Env Velocity Curve: the document prints this byte after the filter envelope, the unit's own table (C1A) holds it after
// the pitch envelope, as every other ZEN-Core unit does. If it does not come, the rest of the tone still counts.
for (const b of Z.tone.blocks) if (b.key === 'penv') b.spare = 1;
const TR = zencoreTranslator(Z, { id: 'roland-ax-edge', model: N });
const V = zencoreViews(Z, TR);
const F = zencoreFiles(Z);
const B = sceneBlocks(Z, AX_EDGE);

// ------------------------------------------------------------------ tones: bank select and program
// The two preset banks of the document follow each other as PRESET 0001-1296 on the screen
const PRESET_NAMES = [...PRESETS['PR-B'].split('|'), ...PRESETS.COMMON.split('|')];
const BANKS = [
  { index: 0, name: 'USER', count: USER_TONES, at: [[0, 87, 0]] },
  { index: 1, name: 'PRESET', count: PRESET_NAMES.length, at: [[0, 87, 64], [459, 87, 85]], names: PRESET_NAMES },
];
const [USER, PRESET] = BANKS;
const toneBytes = (g, i) => { const [first, msb, lsb] = g.at.filter(([f]) => i >= f).at(-1); return [msb, lsb + ((i - first) >> 7), (i - first) & 127]; };
/** The tone three bytes stand for: { group, i } or null. */
function toneAt(b, o = 0) {
  for (const g of BANKS) {
    for (const [k, [first, msb, lsb]] of g.at.entries()) {
      const i = first + (b[o + 1] - lsb) * 128 + b[o + 2];
      if (b[o] === msb && b[o + 1] >= lsb && i < (g.at[k + 1]?.[0] ?? g.count)) return { group: g, i };
    }
  }
  return null;
}
const toneName = (g, i, ctx) => g.names?.[i] ?? String(ctx?.names?.tone?.get?.(`0:${i}`) ?? '').trim();
const presetList = range(PRESET.count, (i) => [i, `${num(i + 1, 4)} ${PRESET_NAMES[i]}`]);
const toneOptions = (g, ctx) => (g === PRESET ? presetList : range(g.count, (i) => [i, `${num(i + 1, 4)} ${toneName(g, i, ctx)}`.trim()]));
/** Bank select MSB, LSB and program of a part as a bank list and a tone list; all three bytes go out together. */
function tonePicker(o, where) {
  const more = { section: where.section, group: where.group, offset: o, sendBytes: [o, 3], relayout: true };
  const banks = BANKS.map((g) => [g.index, g.name]);
  const bankOf = (d) => toneAt(d, o)?.group.index ?? 1000 + d[o] * 128 + d[o + 1];
  return [
    { ...more, key: `${where.prefix}tone_bank`, label: 'Bank', size: 2, options: banks, default: 1, bank: true,
      get: bankOf, set: (d, v) => { if (v === bankOf(d)) return; if (BANKS[v]) d.set(toneBytes(BANKS[v], 0), o); else if (v >= 1000) { d[o] = (v - 1000) >> 7; d[o + 1] = (v - 1000) & 127; } },
      dynamic: (d) => { const v = bankOf(d); return v < 1000 ? {} : { options: [...banks, [v, `Bank ${d[o]} / ${d[o + 1]}`]] }; } },
    { ...more, key: `${where.prefix}tone`, label: 'Tone', size: 3, min: 0, max: 2047, default: 0, program: true, options: presetList,
      get: (d) => toneAt(d, o)?.i ?? d[o + 2], set: (d, v) => { const x = toneAt(d, o); if (x) d.set(toneBytes(x.group, Math.min(v, x.group.count - 1)), o); else d[o + 2] = v & 127; },
      dynamic: (d, ctx) => { const x = toneAt(d, o); return { options: x ? toneOptions(x.group, ctx) : range(128, (i) => [i, num(i + 1, 3)]) }; } },
  ];
}

// ------------------------------------------------------------------ names on the screen (Parameter Guide)
const each = (n, from, to) => Object.fromEntries(range(n, (i) => [from(i + 1), to(i + 1)]));
const CONTROLS = {
  ...each(7, (n) => `Assignable Button(${n}) Function`, (n) => `S${n} (F)`), ...each(7, (n) => `Assignable Button(${n}) Mode`, (n) => `S${n} (M)`), 'Assignable Button Source': 'Source',
  'Modulation Bar Function': 'Func', 'Modulation Bar Source': 'Source', 'Ribbon Position Function': 'Posi', 'Ribbon Pressure Function': 'Pres', 'Ribbon Controller Source': 'Source',
  'Assignable Knob Function': 'Func', 'Assignable Knob Source': 'Source', 'Pedal Function': 'Func', 'Pedal Polarity': 'Pole', 'Pedal Source': 'Source',
};
const controlGroup = (l) => (/Button/.test(l) ? 'Ctrl button' : /Modulation Bar/.test(l) ? 'Ctrl mod bar' : /Ribbon/.test(l) ? 'Ctrl ribbon' : /Knob/.test(l) ? 'Ctrl knob' : /Pedal/.test(l) ? 'Ctrl pedal' : null);
const L_COMMON = { ...CONTROLS, 'Program Level': 'Level', 'Program Tempo': 'Tempo', ...each(4, (n) => `Control Source(${n})`, (n) => `CtrlSrc${n}`), ...each(5, (n) => `Voice Reserve Layer(${n})`, (n) => PART_NAMES[n - 1]) };
const commonGroup = (l) => controlGroup(l) ?? (/^Voice/.test(l) ? 'Voice reserve' : /^Control Source/.test(l) ? 'Control sources' : 'Program');
const L_PART = { ...SCREEN.part, 'Output Assign': 'Output', 'Voice Assign Mode': 'VoiceAsgn', 'Follow Tone MFX': 'FllwToneMfx', 'Part Octave Shift': 'Oct Shift' };
const L_ZONE = {
  ...SCREEN.zone, 'Keyboard Switch': 'Kbd Sw', 'Arpeggio Switch': 'Arp Sw', 'Ribbon Position': 'Ribbon Posi', 'Ribbon Pressure': 'Ribbon Pres', 'Modulation Bar': 'Mod Bar', 'Control Pedal': 'Ctrl Pedal', 'Control Knob': 'Ctrl Knob',
  'Control Aftertouch': 'Aftertouch', 'External Control Volume Knob': 'Ext Volume', ...each(7, (n) => `Assignable Button(${n})`, (n) => `S${n}`), 'Master Keyboard Tx CH': 'Mkb Ch',
};
const zoneGroup = (l) => (/^(Keyboard|Velocity) |^Arpeggio/.test(l) ? 'Keyboard' : /^Master|^Tx/.test(l) ? 'MIDI out' : 'Ctrl Rx');
const L_ARP = { 'Arpeggio Switch': 'Switch', 'Arpeggio Hold': 'Hold', 'Arpeggio Motif': 'Motif', 'Arpeggio Duration': 'Duration', 'Arpeggio Velocity': 'Velocity', 'Arpeggio Octave Range': 'Oct Range', 'Arpeggio Shuffle Rate': 'Shuffle Rate', 'Arpeggio Shuffle Resolution': 'Shuffle Reso', 'Arpeggio Grid': 'Grid' };
const L_VOC = { 'Vocoder Switch': 'Switch', 'Vocoder Level': 'Level', 'Vocoder Envelope': 'Envelope', 'Vocoder Carrier Level': 'Carrier Level', 'Vocoder Mic Sens': 'Mic Sens', 'Vocoder Mic Mix Level': 'Mic Mix Level', 'Vocoder Mic HPF': 'Mic HPF' };
const L_SYS = { ...SCREEN.system, 'Program Control Channel': 'Ctrl Ch', 'Basic Channel': 'Basic Ch', 'Noise Suppressor Threshold': 'NS Threshold', 'Noise Suppressor Release': 'NS Release' };
const systemGroup = (l) => (/^Noise/.test(l) ? 'Noise suppressor' : /Tempo/.test(l) ? 'Tempo' : /Channel|Control Source|Receive|Remote/.test(l) ? 'MIDI' : 'General');
const L_CTL = { ...CONTROLS, 'Transmit Program Change': 'Tx PC', 'Transmit Bank Select': 'Tx Bank', 'Keyboard Velocity': 'Velocity', 'Keyboard Velocity Curve': 'Velo Curve', 'Keyboard Velocity Curve Offset': 'Curve Offset' };
const note = { format: SCREEN.note };

// ------------------------------------------------------------------ the program
const partRows = (i) => (off) => {
  const w = { prefix: `part${i + 1}_`, section: `part${i + 1}`, group: 'Part' };
  const rows = B.rowParams('Program Tone', off, { ...w, group: (l) => SCREEN.partGroup(l), labels: L_PART });
  rows.splice(0, 3, ...tonePicker(off, w));
  return rows;
};
const PROGRAM = B.layout('program', [
  { struct: 'Program Common', addr: 0, section: 'common', group: commonGroup, labels: L_COMMON, more: { 'Program Tempo': { default: 120, input: 'number', format: (v) => `${v} BPM` } } },
  ...range(5, (i) => ({ struct: 'Program Tone', part: i, addr: at(0, 0, 0x10 + i), params: partRows(i) })),
  ...range(5, (i) => ({ struct: 'Program EQ', part: i, addr: at(0, 0, 0x20 + i), prefix: `eq${i + 1}_`, section: `part${i + 1}`, group: 'EQ', labels: SCREEN.eq })),
  ...range(5, (i) => ({ fx: 'mfx', part: i, addr: at(0, 0, 0x30 + 2 * i), prefix: `mfx${i + 1}_`, section: `mfx${i + 1}`, group: `MFX ${PART_NAMES[i].replace('Part ', '')}` })),
  ...range(5, (i) => ({ struct: 'Program Zone', part: i, addr: at(0, 0, 0x40 + i), prefix: `zone${i + 1}_`, section: `part${i + 1}`, group: zoneGroup, labels: L_ZONE, more: { 'Keyboard Range Lower': note, 'Keyboard Range Upper': note } })),
  { fx: 'mfx', key: 'ifx', part: 5, addr: at(0, 0, 0x50), prefix: 'ifx_', section: 'ifx', group: 'IFX' },
  { fx: 'chorus', key: 'cho', addr: at(0, 0, 0x52), prefix: 'cho_', section: 'fx', group: 'Chorus' },
  { fx: 'reverb', key: 'rev', addr: at(0, 0, 0x53), prefix: 'rev_', section: 'fx', group: 'Reverb' },
  { struct: 'Arpeggio', addr: at(0, 0, 0x54), prefix: 'arp_', section: 'common', group: 'Arpeggio', labels: L_ARP },
  { struct: 'Vocoder', addr: at(0, 0, 0x55), prefix: 'voc_', section: 'vocoder', group: 'Vocoder', labels: L_VOC },
]);
const PART = PROGRAM.blocks.filter((b) => b.key === 'Program Tone');
const put = (L, d, k, v) => writeParam(d, { ...L.p(k), dynamic: undefined }, v);
const get = (L, d, k) => readParam(d, { ...L.p(k), dynamic: undefined });
function programInit() {
  const d = PROGRAM.init();
  setName(d, 'INIT PROGRAM');
  const set = (k, v) => put(PROGRAM, d, k, v);
  set('program_level', 127);
  range(5, (i) => {
    const s = `part${i + 1}_`;
    for (const [k, v] of [['part_level', 100], ['part_pan', 64], ['part_mono_poly', 2], ['part_legato_switch', 2], ['part_bend_range', 25], ['part_portamento_switch', 2], ['part_portamento_time', 128], ['bend_mode', 2], ['unison_switch', 2], ['voice_assign_mode', 1], ['follow_tone_mfx', 1], ['part_scale_tune_type', 1]]) set(s + k, v);
    for (const [k, v] of [['keyboard_switch', i === 0 ? 1 : 0], ['keyboard_range_upper', 127], ['velocity_range_upper', 127]]) set(`zone${i + 1}_${k}`, v);
    for (const p of PROGRAM.params) if (p.section === `part${i + 1}` && ['Ctrl Rx', 'MIDI'].includes(p.group) && p.control === 'switch') writeParam(d, p, 1);
    set(`eq${i + 1}_switch`, 0);
  });
  set('voc_vocoder_level', 100);
  return d;
}

const SYSTEM = B.layout('system', [
  { struct: 'System Common', addr: 0, prefix: 'sys_', section: 'system', group: systemGroup, labels: L_SYS, more: {
    'Master Tune': SCREEN.masterTune, 'System Tempo': { default: 120, input: 'number', format: (v) => `${v} BPM` },
    'Basic Channel': { control: 'list', options: range(10, (i) => [i + 1, String(i + 1)]), format: undefined, help: 'The channel of part 1. Parts 2-4 have the next ones.' }, 'Program Control Channel': { help: 'Program changes on this channel change the program.' } } },
  { struct: 'System Control', addr: at(0, 0, 1), prefix: 'ctl_', section: 'control', group: (l) => (/^Transmit/.test(l) ? 'MIDI Tx' : controlGroup(l) ?? 'Keyboard'), labels: L_CTL },
  { fx: 'chorus', key: 'cho', addr: at(0, 0, 2), prefix: 'cho_', section: 'fx', group: 'Chorus' },
  { fx: 'reverb', key: 'rev', addr: at(0, 0, 3), prefix: 'rev_', section: 'fx', group: 'Reverb' },
  { struct: 'Master EQ', addr: at(0, 0, 4), prefix: 'meq_', section: 'master', group: 'Master EQ', labels: { ...SCREEN.eq, 'EQ Switch': 'Switch' } },
  { struct: 'Master Comp', addr: at(0, 0, 5), prefix: 'mcomp_', section: 'master', group: 'Master Comp' },
]);

// ------------------------------------------------------------------ addresses
const toneInit = (name) => { const d = Z.tone.init(); setName(d, name); return d; };
const A = zencoreAreas(Z, {
  name: N, definition: () => def,
  areas: [
    { key: 'system', label: 'System', base: 0, L: SYSTEM, object: 'system', seconds: 1 },
    { key: 'program', label: 'Program being played', base: TEMP, L: { ...PROGRAM, init: programInit }, object: 'program', seconds: 2 },
    { key: 'parttone', label: (i) => `Tone of ${i < 4 ? `part ${i + 1}` : 'the carrier'}`, base: at(1, 1), step: at(0, 2), count: 5, L: Z.tone, object: 'tone', seconds: 3 },
    { key: 'programs', label: (i) => `Program ${num(i + 1, 3)}`, base: at(0x10), step: at(0, 1), count: PROGRAMS, L: { ...PROGRAM, init: programInit }, object: 'program', entry: 'Programs', seconds: 2, init: (i) => { const d = programInit(); setName(d, `User Program ${i + 1}`); return d; } },
    { key: 'tones', label: (i) => `User tone ${num(i + 1, 4)}`, base: at(0x20), step: at(0, 2), count: USER_TONES, L: Z.tone, object: 'tone', entry: 'User tones', seconds: 3, init: (i) => toneInit(`User Tone ${i + 1}`) },
  ],
});
const nameIn = (ctx, key, k) => String(ctx?.names?.[key]?.get?.(k) ?? '').trim();
const holds = (n) => (n ? ` It holds "${n}".` : '');
const programText = (i) => `program ${num(i + 1, 3)}`;
const readName = async (api, a) => nameOf(await A.readBytes(api, a, NAME_LENGTH));
const NOT_TRIED = 'Never tried on a unit: make a complete dump before the first Store.';

// ------------------------------------------------------------------ program page
const FAMILY = 'roland-ax-edge-program';
const at64 = (v) => Math.max(-1, Math.min(1, (v - 64) / 63));
function programToCommon(d) {
  const g = (k) => get(PROGRAM, d, k);
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', tempo: g('program_tempo'),
    parts: range(4, (i) => {
      const s = `part${i + 1}_`; const z = `zone${i + 1}_`; const x = toneAt(d, PART[i].off);
      return {
        on: !!g(`${z}keyboard_switch`), program: { bank: g(`${s}tone_bank`), number: g(`${s}tone`) }, name: x?.group.names?.[x.i], level: g(`${s}part_level`) / 127, pan: at64(g(`${s}part_pan`)),
        transpose: g(`${s}part_coarse_tune`) + 12 * g(`${s}part_octave_shift`), fine: g(`${s}part_fine_tune`), low: g(`${z}keyboard_range_lower`), high: g(`${z}keyboard_range_upper`), velLow: g(`${z}velocity_range_lower`), velHigh: g(`${z}velocity_range_upper`), rhythm: false,
      };
    }),
    effects: { ...(g('cho_switch') && g('cho_type') ? { chorus: { type: 'Chorus', level: g('cho_level') / 127 } } : {}), ...(g('rev_switch') && g('rev_type') ? { reverb: { type: 'Hall', level: g('rev_level') / 127 } } : {}) },
    extra: { family: FAMILY, model: 'roland-ax-edge', program: toBase64(d), match: hashBytes(d.subarray(16)) },
  };
}
function programFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { const b = fromBase64(c.extra.program); if (b.length === d.length) { d.set(b); r.mapped.push('the whole program (same model)'); return { data: d, report: r }; } }
  const set = (k, v, what) => { put(PROGRAM, d, k, v); if (what) r.mapped.push(what); };
  const list = (c.parts || []).filter((p) => p && !p.rhythm);
  if ((c.parts || []).some((p) => p?.rhythm)) r.dropped.push('Drum parts: the AX-Edge has no drum kits');
  if (list.length > 4) r.dropped.push(`${list.length - 4} part(s) beyond the 4 parts`);
  range(4, (i) => {
    const p = list[i]; const s = `part${i + 1}_`; const z = `zone${i + 1}_`;
    set(`${z}keyboard_switch`, p && p.on !== false ? 1 : 0, p ? `Part ${i + 1}` : undefined);
    if (!p) return;
    if (p.level !== undefined) set(`${s}part_level`, p.level * 127, `Part ${i + 1} level`);
    if (typeof p.pan === 'number') set(`${s}part_pan`, 64 + p.pan * 63);
    if (typeof p.transpose === 'number') { set(`${s}part_octave_shift`, 0); set(`${s}part_coarse_tune`, p.transpose, `Part ${i + 1} transpose`); }
    if (typeof p.fine === 'number') set(`${s}part_fine_tune`, p.fine);
    for (const [from, to] of [['low', 'keyboard_range_lower'], ['high', 'keyboard_range_upper'], ['velLow', 'velocity_range_lower'], ['velHigh', 'velocity_range_upper']]) if (typeof p[from] === 'number') set(z + to, Math.max(to.startsWith('velocity') ? 1 : 0, p[from]));
  });
  if (typeof c.tempo === 'number') set('program_tempo', Math.round(c.tempo), 'Tempo');
  if (list.length) r.approximated.push('Tones left to choose: another instrument\'s program numbers do not apply here');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio');
  if (c.effects?.delay?.level > 0) r.dropped.push('Delay');
  for (const [k, pre] of [['chorus', 'cho_'], ['reverb', 'rev_']]) if (c.effects?.[k]?.level > 0) { set(`${pre}switch`, 1); set(`${pre}level`, c.effects[k].level * 127, `${k[0].toUpperCase()}${k.slice(1)} level`); }
  return { data: d, report: tidy(r) };
}
const nameField = (base) => ({ length: NAME_LENGTH, help: 'Printable ASCII', get: nameOf, set: (d, s) => setName(d, s), send: (d, ctx) => [Z.nameMessage(ctx.deviceId, base(), d)] });
const G_LAYOUT = ['Program', 'Arpeggio', 'Voice reserve', 'Control sources', 'Ctrl button', 'Ctrl mod bar', 'Ctrl ribbon', 'Ctrl knob', 'Ctrl pedal', 'Part', 'Playing', 'Sends', 'Tuning', 'Tone offsets', 'Keyboard', 'EQ', 'Ctrl Rx', 'MIDI', 'MIDI out', 'Scale tune', 'Vocoder', 'Chorus', 'Reverb'];
const MFX_CARDS = [...PART_NAMES.map((n) => `MFX ${n.replace('Part ', '')}`), 'IFX'];
const sourceNote = (what) => ({ note: `Used when Source of the program's ${what} is SYS.` });
const programObject = {
  ...A.live(PROGRAM, () => TEMP), key: 'program', page: 'Program', icon: '▦', label: 'Program', cols: 3, autoLoad: true, init: programInit,
  sections: [{ key: 'common', label: 'Program' }, ...PART_NAMES.map((l, i) => ({ key: `part${i + 1}`, label: l })), { key: 'vocoder', label: 'Vocoder' }, ...PART_NAMES.map((l, i) => ({ key: `mfx${i + 1}`, label: MFX_CARDS[i] })), { key: 'ifx', label: 'IFX' }, { key: 'fx', label: 'Chorus / Reverb' }],
  layout: [...G_LAYOUT.map((group) => ({ group })), ...MFX_CARDS.flatMap((g) => [{ group: g, wide: true }, { group: `${g} control` }])],
  groupInfo: {
    ...Object.fromEntries(MFX_CARDS.slice(0, 5).map((g) => [g, { note: 'Heard when FllwToneMfx of the part is OFF. With ON the tone\'s own MFX plays.' }])),
    IFX: { note: 'For the parts whose Output is IFX.' },
    Chorus: { note: 'Heard when Chorus Source is PRG.' }, Reverb: { note: 'Heard when Reverb Source is PRG.' },
  },
  name: nameOf, setName: (d, s) => setName(d, s), nameField: nameField(() => TEMP),
  sendAll: { label: `Send to ${N}`, title: 'Write the whole program into the one being played', memory: false, build: (d, ctx) => A.write(ctx.deviceId, PROGRAM, TEMP, d) },
  fromSyx: A.fromSyx({ ...PROGRAM, init: programInit }, ['program', 'programs']),
  toCommon: programToCommon, fromCommon: programFromCommon,
  namesFrom: ['tone', 'program'],
  note: `${NOT_TRIED} This is the program being played: write it on the ${N} or store it here to keep it.`,
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 5, section: (i) => `part${i + 1}`, partLabel: (i) => PART_NAMES[i],
    columns: [
      { label: 'On', params: ['Kbd Sw'], role: 'on' }, { label: 'Tone', params: ['Bank', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
      { label: 'MIDI out', params: ['Tx Mode'] }, { label: 'Out channel', params: ['Mkb Ch'] },
    ],
    note: 'The parts receive on channels in a row: part 1 on Basic Ch (System page), parts 2-4 on the next ones. The carrier\'s channel is not documented; Audition takes the one after part 4.',
  },
  slots: {
    label: 'Programs', banks: [[0, 'Programs']], count: () => PROGRAMS, slotLabel: (b, i) => num(i + 1, 3), needs: 'sysex', name: nameOf,
    recall: (b, i, ctx) => A.setBytes(ctx.deviceId, SETUP, [84, i >> 7, i & 127]),
    fetch: (api, b, i) => A.read(api, PROGRAM, A.address('programs', i)),
    fetchName: (api, b, i) => readName(api, A.address('programs', i)),
    store: (b, i, ctx, d) => A.write(ctx.deviceId, PROGRAM, A.address('programs', i), d),
    storeQuestion: (b, i, ctx, d) => `Store "${nameOf(d)}" as ${programText(i)}?${holds(nameIn(ctx, 'program', `0:${i}`))} Storing over MIDI has not been tried on an ${N}.`,
    note: () => 'Play calls the program up. Edit reads it into the editor without playing it.',
  },
};

// ------------------------------------------------------------------ tone page
const target = { part: 0 };
const toneBase = () => A.address('parttone', target.part);
const partWord = (i) => (i < 4 ? `part ${i + 1}` : 'the carrier');
function selectTone(ctx, part, g, i) {
  const b = toneBytes(g, i);
  if (ctx?.loaded?.has?.('program') && ctx.data?.program) ctx.data.program.set(b, PART[part].off);
  return A.setBytes(ctx.deviceId, TEMP + PART[part].addr, b);
}
const readTone = (api, base) => Z.read(api.g.client, api.ctx.deviceId, Z.tone, base);
const partChannel = (ctx, part) => { const s = ctx?.data?.system; return ((s ? get(SYSTEM, s, 'sys_basic_channel') - 1 : 0) + part) & 15; };
const toneObject = withPanel({
  ...V.tone({ base: toneBase, isBase: A.baseIn(['parttone', 'tones']), what: N }),
  key: 'tone', page: 'Tone', label: 'Tone', icon: '◆', namesFrom: ['tone'],
  fromSyx: A.fromSyx(Z.tone, ['parttone', 'tones']),
  target: { label: 'Edit', title: 'The part whose tone this page edits', options: () => PART_NAMES.map((l, i) => [String(i), l]), value: () => String(target.part), set: (v) => { target.part = Number(v); } },
  sendAll: { label: `Send to ${N}`, title: 'Write the whole tone into the part', memory: false, build: (d, ctx) => Z.write(ctx.deviceId, Z.tone, toneBase(), d) },
  note: `${NOT_TRIED} This is the tone of the selected part, heard at once: store it as a user tone to keep it. Pitch Env Velocity Curve follows Roland\'s data file, the document prints it elsewhere.`,
  slots: {
    label: 'Tones', banks: BANKS.map((g) => [g.index, g.name]), count: (b) => BANKS[b].count, slotLabel: (b, i) => num(i + 1, 4), needs: 'sysex', name: nameOf,
    names: (b) => BANKS[b].names ?? null, autoNames: [], writable: (b) => b === USER.index,
    recall: (b, i, ctx) => selectTone(ctx, target.part, BANKS[b], i),
    fetchName: async (api, b, i) => BANKS[b].names?.[i] ?? readName(api, A.address('tones', i)),
    fetch: async (api, b, i) => {
      if (BANKS[b] === USER) return readTone(api, A.address('tones', i));
      await api.g.client.send(Uint8Array.from(selectTone(api.ctx, target.part, BANKS[b], i))); // presets have no address: the part takes it first
      for (let t = 0; ; t++) {
        await sleep(api.g.demo ? 0 : 250);
        const d = await readTone(api, toneBase());
        if (nameOf(d) === PRESET_NAMES[i] || t > 7) { if (nameOf(d) !== PRESET_NAMES[i]) api.toast?.(`${PART_NAMES[target.part]} answers with "${nameOf(d)}".`, 'warn'); return d; }
      }
    },
    store: (b, i, ctx, d) => Z.write(ctx.deviceId, Z.tone, A.address('tones', i), d),
    storeQuestion: (b, i, ctx, d) => `Store "${nameOf(d)}" as user tone ${num(i + 1, 4)}?${holds(nameIn(ctx, 'tone', `0:${i}`))} Storing over MIDI has not been tried on an ${N}.`,
    note: (b) => (BANKS[b] === USER ? `Play puts the tone on ${partWord(target.part)}. Edit reads it without playing it.` : `Play puts the tone on ${partWord(target.part)}, Edit also reads it.`),
  },
}, {
  Z, base: toneBase, audition: (ctx) => ({ channel: partChannel(ctx, target.part) }),
  store: { bank: USER.index, label: 'Store as user tone', read: (api, b, i) => readTone(api, A.address('tones', i)) },
});

const systemObject = {
  ...A.live(SYSTEM, () => 0), key: 'system', page: 'System', icon: '⚙', label: 'System', cols: 3, init: SYSTEM.init,
  sections: [{ key: 'system', label: 'System' }, { key: 'control', label: 'Controls' }, { key: 'fx', label: 'Chorus / Reverb' }, { key: 'master', label: 'Master' }],
  groupInfo: {
    Chorus: sourceNote('chorus'), Reverb: sourceNote('reverb'), 'Ctrl button': sourceNote('Ctrl button card'), 'Ctrl mod bar': sourceNote('Ctrl mod bar card'),
    'Ctrl ribbon': sourceNote('Ctrl ribbon card'), 'Ctrl knob': sourceNote('Ctrl knob card'), 'Ctrl pedal': sourceNote('Ctrl pedal card'),
  },
  note: `Whether the ${N} keeps changes made over MIDI after power-off is not documented.`,
};

// ------------------------------------------------------------------ simulator
const IDENTITY = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x52, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0xf7]; // as printed, software revision included
/** The unit's memory as the address map prints it. Presets are first values with their names. */
function simulate() {
  const demo = programInit();
  setName(demo, 'Demo Program');
  range(5, (i) => demo.set(toneBytes(PRESET, i * 100), PART[i].off));
  const programs = A.AREAS.find((a) => a.key === 'programs');
  const S = A.simulator(IDENTITY, {
    extra: [[SETUP, [84, 0, 0]]],
    after: (a, mem) => {
      if (a === SETUP) { const [msb, lsb, pc] = mem.get(SETUP); const i = lsb * 128 + pc; if (msb === 84 && i < PROGRAMS) { S.ensure(programs.base + i * programs.step); loadProgram(S.block(PROGRAM, A.address('programs', i))); } }
      const p = PART.findIndex((b) => a >= TEMP + b.addr && a < TEMP + b.addr + 3);
      if (p >= 0) loadTone(p);
    },
  });
  function loadTone(p) {
    const x = toneAt(S.state.mem.get(TEMP + PART[p].addr));
    if (!x) return;
    if (x.group === USER) { S.ensure(A.address('tones', x.i)); S.put(Z.tone, A.address('parttone', p), S.block(Z.tone, A.address('tones', x.i))); } else S.put(Z.tone, A.address('parttone', p), toneInit(PRESET_NAMES[x.i]));
  }
  const loadProgram = (d) => { S.put(PROGRAM, TEMP, d); range(5, loadTone); };
  S.ensure(0);
  loadProgram(demo);
  return { state: S.state, handle: S.handle };
}

export const def = {
  identity: { family: IDENTITY.slice(6, 8), model: IDENTITY.slice(8, 10) },
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM: MIDI RX', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM: MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Tx Edit', value: 'ON', where: 'SYSTEM: MIDI TX', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the program with its four parts, carrier, vocoder, arpeggio and effects, the tones and the system settings; stores programs and user tones. Built from Roland\'s documents and update 1.11: the OS is encrypted. Not checked on hardware.',
  sysex: { manufacturer: [0x41], model: Z.model, deviceIdDefault: 0x10 }, minGap: 20,
  speedTest: { only: true, read: { dump: 'program' } }, // requests only
  ...A.messages, simulate,
  // the MV-1 answers for a sound file unless this one was chosen as the device
  readFile: (file, bytes, { chosen = false } = {}) => (chosen ? F.readFile(file, bytes) : null),
  pages: [zencoreBanksPage({ Z, F, object: 'tone', model: N, places: { banks: [USER.index], read: (api, b, i) => readTone(api, A.address('tones', i)) } })],
  objects: [programObject, toneObject, systemObject],
};
export const _test = { Z, A, B, TR, V, F, MODEL: Z.model, PROGRAM, SYSTEM, PART, BANKS, PRESET_NAMES, toneAt, toneBytes, target, programInit, SETUP, TEMP, IDENTITY };
export default def;
