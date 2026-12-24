// Roland Juno-X and Jupiter-X: one editor for ZEN-Core synthesizers with five parts, scenes and model tones.
// Built from Roland's MIDI Implementations, Parameter Guides and the readable files of the updates: the program itself
// is encrypted, so nothing here was checked against it, nor on a unit. docs/devices/roland-juno-x.md.
//
//   const { def, _test } = zencoreSynth(cfg)      cfg: see roland-juno-x.js
//
// Parts 1-4 play a tone, part R a drum kit. Which temporary area answers depends on the tone's engine, so a tone page
// first reads which tone the part plays. User tones are published as data without contents: they are backed up and
// restored as they are, and edited in the part that plays them.

import { addrToInt, dt1, intToAddr, parseDt1, rq1 } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { zencore, nameOf, setName, ALL_CATEGORIES, NAME_LENGTH } from './zencore-layout.js';
import { zencoreTranslator, CATEGORY_IDS } from './zencore-translate.js';
import { zencoreViews } from './zencore-views.js';
import { zencoreSim } from './zencore-sim.js';
import { zencoreFiles } from './zencore-files.js';
import { zencoreBanksPage } from './zencore-banks.js';
import { withPanel } from './zencore-panel.js';
import { sceneBlocks, writeObject, changeObject, negatives } from './zencore-scene.js';
import { modelTranslator, sceneTranslator } from './zencore-synth-translate.js';
import { SCREEN, SYN0_VIEWS, SYNTH_EFFECTS } from './zencore-synth-names.js';
import { PRESETS, ARP_TYPES, ARP_RHYTHMS, ARP_STYLES, PROBABILITY_STYLES } from './zencore-presets.js';

const BB = 128 * 128;
const at = (aa, bb = 0, cc = 0, dd = 0) => ((aa * 128 + bb) * 128 + cc) * 128 + dd;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const num = (n, w) => String(n).padStart(w, '0');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const list = (text, first = 0, width = 0) => text.split('|').map((n, i) => [i + first, width ? `${num(i + first, width)} ${n}` : n]);
const TEMP_SCENE = at(1);
const SETUP = at(0, 0x10);
const PART_NAMES = ['Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part R'];
const STEPS = 64;
const LINES = 16;

export function zencoreSynth(cfg) {
  const N = cfg.name;
  const MODEL = cfg.model;
  const Z = zencore({ model: MODEL, categories: 50, mfxTypes: 93, chorusTypes: 9, reverbTypes: 7, ...SYNTH_EFFECTS, ...cfg.zencore });
  const TR = zencoreTranslator(Z, { id: cfg.id, model: N });
  const V = zencoreViews(Z, TR);
  const F = zencoreFiles(Z);
  const category = { min: 0, max: 50, options: ALL_CATEGORIES.map((t, i) => [i, t]), format: undefined };
  const B = sceneBlocks(Z, {
    ...cfg.structs, 'ToneName': [16, []], 'ToneCom': [23, [[16, 1, 0, 'Category', null, 0, 50]]], 'User Pattern': [LINES * (2 + 2 * STEPS), []],
  });
  const hex4 = (a) => intToAddr(a).map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');

  // ------------------------------------------------------------------ tone banks
  const GROUPS = cfg.groups.map((g, i) => ({ ...g, index: i, names: PRESETS[g.name]?.split('|') ?? null, lsbs: Math.ceil(g.count / 128) }));
  const USER = GROUPS.find((g) => g.kind === 'user');
  const groupOf = (msb, lsb) => GROUPS.find((g) => g.msb === msb && lsb >= g.lsb && lsb < g.lsb + g.lsbs) ?? null;
  /** The tone three bytes stand for: { group, i } or null. */
  const toneAt = (b, o = 0) => { const g = groupOf(b[o], b[o + 1]); return g && { group: g, i: (b[o + 1] - g.lsb) * 128 + b[o + 2] }; };
  const toneBytes = (g, i) => [g.msb, g.lsb + (i >> 7), i & 127];
  const toneName = (g, i, ctx) => g.names?.[i] ?? (g === USER ? String(ctx?.names?.tone?.get?.(`0:${i}`) ?? '').trim() : '');
  const toneText = (g, i, ctx) => `${g.name} ${num(i + 1, 4)} ${toneName(g, i, ctx)}`.trim();
  const presetLists = new Map();
  function toneOptions(g, ctx) {
    if (g !== USER && presetLists.has(g.name)) return presetLists.get(g.name);
    const l = range(g.count, (i) => [i, `${num(i + 1, 4)} ${toneName(g, i, ctx)}`.trim()]);
    if (g !== USER) presetLists.set(g.name, l);
    return l;
  }
  /** Bank select MSB, LSB and program of a part as a bank list and a tone list; all three bytes go out together. */
  function tonePicker(part, o, where) {
    const kit = part === 4;
    const fits = GROUPS.filter((g) => g === USER || (g.kind === 'kit') === kit);
    const banks = fits.map((g) => [g.index, g.name]);
    const more = { section: where.section, group: where.group, offset: o, sendBytes: [o, 3], relayout: true };
    const bankOf = (d) => groupOf(d[o], d[o + 1])?.index ?? 1000 + d[o] * 128 + d[o + 1];
    const first = kit ? GROUPS.findIndex((g) => g.kind === 'kit') : GROUPS.findIndex((g) => g.kind === 'zcore');
    return [
      { ...more, key: `${where.prefix}tone_bank`, label: kit ? 'Kit bank' : 'Tone bank', size: 2, options: banks, default: first, bank: true,
        get: bankOf, set: (d, v) => { if (v === bankOf(d)) return; const g = GROUPS[v]; if (g) d.set(toneBytes(g, 0), o); else if (v >= 1000) { d[o] = (v - 1000) >> 7; d[o + 1] = (v - 1000) & 127; } },
        dynamic: (d) => { const v = bankOf(d); return banks.some(([x]) => x === v) ? {} : { options: [...banks, [v, GROUPS[v]?.name ?? `Bank ${d[o]} / ${d[o + 1]}`]] }; } },
      { ...more, key: `${where.prefix}tone`, label: kit ? 'Drum kit' : 'Tone', size: 3, min: 0, max: 2047, default: 0, program: true, options: range(128, (i) => [i, num(i + 1, 4)]),
        get: (d) => toneAt(d, o)?.i ?? d[o + 2], set: (d, v) => { const g = groupOf(d[o], d[o + 1]); if (g) d.set(toneBytes(g, Math.min(v, g.count - 1)), o); else d[o + 2] = v & 127; },
        dynamic: (d, ctx) => { const x = toneAt(d, o); if (!x) return {}; const l = toneOptions(x.group, ctx); return { options: x.i < l.length ? l : [...l, [x.i, num(x.i + 1, 4)]] }; } },
    ];
  }

  // ------------------------------------------------------------------ the scene
  const partRows = (part) => (off) => {
    const pre = `part${part + 1}_`;
    const rows = B.rowParams('Scene Part', off, { prefix: pre, section: `part${part + 1}`, group: SCREEN.partGroup, labels: SCREEN.part });
    const i = rows.findIndex((p) => p.offset === off + 2);
    rows.splice(i, 3, ...tonePicker(part, off + 2, { prefix: pre, section: `part${part + 1}`, group: 'Part' }));
    return rows;
  };
  const arpLists = {
    'Original Type No.': { options: list(ARP_TYPES, 0, 2), format: undefined }, 'Original Rhythm No.': { options: list(ARP_RHYTHMS, 0, 2), format: undefined },
    'I-Arp Style': { options: ARP_TYPES.split('|').map((n, i) => [i, i ? `TYPE${i} ${n}` : 'CURRENT TYPE']), format: undefined },
    'Arp Style': { options: ARP_STYLES.split('|').map((n, i) => [i, `${num(i + 1, 3)} ${n}`]), format: undefined, bias: undefined, min: 0, max: 127, default: 0 },
    'Probability Style': { options: [[0, 'OFF'], ...PROBABILITY_STYLES.split('|').map((n, i) => [i + 1, `${num(i + 1, 2)} ${n}`])], max: 64, format: undefined },
    'End of Grid': { bias: undefined, min: 1, max: STEPS - 1, default: 15, format: (v) => String(v + 1), help: 'Steps', relayout: true }, // the screen shows 2-64
    'Arp Variation': { input: 'number' }, 'Initial Pattern Number': { input: 'number' },
    'Ducking Note': { control: 'list' },
  };
  /** Step patterns: lines of a type, a number and 64 steps. Only used lines show their steps, as many as the grid is long. */
  const stepRows = (part, endAt) => (off) => range(LINES, (l) => {
    const o = off + l * (2 + 2 * STEPS);
    const where = { section: `arp${part + 1}`, group: `Step line ${l + 1}` };
    const pre = `arp${part + 1}_line${l + 1}_`;
    const unused = (d) => d[o] === 0;
    return [
      { key: `${pre}type`, label: 'Type', ...where, offset: o, size: 1, options: [[0, 'NONE'], [1, 'NOTE'], [2, 'CC']], default: 0, relayout: true },
      { key: `${pre}number`, label: 'Number', ...where, offset: o + 1, size: 1, min: 0, max: 127, default: 0, dynamic: (d) => ({ hidden: unused(d), label: d[o] === 2 ? 'CC number' : 'Note', ...(d[o] === 2 ? {} : { format: SCREEN.note }) }) },
      ...range(STEPS, (s) => ({ key: `${pre}step${s + 1}`, label: `Step ${s + 1}`, ...where, offset: o + 2 + 2 * s, nibbles: 2, min: 0, max: 129, default: 128, input: 'number', format: (v) => ['OFF', 'TIE'][v - 128] ?? String(v),
        parse: (t) => ({ off: 128, tie: 129 })[t.trim().toLowerCase()] ?? (/^\d+$/.test(t.trim()) ? Number(t) : null), dynamic: (d) => ({ hidden: unused(d) || s > d[endAt()] }) })),
    ];
  }).flat();
  let SCENE = null;
  const endOf = (i) => () => SCENE.p(`arp${i + 1}_end_of_grid`).offset;
  SCENE = B.layout('scene', [
    { struct: 'Scene Common', addr: 0, section: 'common', group: SCREEN.sceneGroup, labels: SCREEN.scene, more: { 'Scene Tempo': SCREEN.tempo, 'Current Part': { options: PART_NAMES.map((n, i) => [i, n]), format: undefined, bias: undefined, min: 0, max: 4, default: 0 } } },
    ...range(5, (i) => ({ struct: 'Scene Part', part: i, addr: at(0, 0, 0x10 + i), params: partRows(i) })),
    ...range(5, (i) => ({ struct: 'Scene EQ', part: i, addr: at(0, 0, 0x20 + i), prefix: `eq${i + 1}_`, section: `part${i + 1}`, group: 'EQ', labels: SCREEN.eq })),
    ...range(5, (i) => ({ fx: 'mfx', part: i, addr: at(0, 0, 0x30 + 2 * i), prefix: `mfx${i + 1}_`, section: `mfx${i + 1}`, group: `MFX ${PART_NAMES[i].slice(5)}` })),
    ...range(5, (i) => ({ struct: 'Scene Zone', part: i, addr: at(0, 0, 0x40 + i), prefix: `zone${i + 1}_`, section: `part${i + 1}`, group: SCREEN.zoneGroup, labels: SCREEN.zone })),
    { fx: 'chorus', key: 'cho', addr: at(0, 0, 0x50), prefix: 'cho_', section: 'fx', group: 'Chorus' },
    { fx: 'chorus', key: 'dly', addr: at(0, 0, 0x51), prefix: 'dly_', section: 'fx', group: 'Delay', labels: SYNTH_EFFECTS.typeLabels.delay },
    { fx: 'reverb', key: 'rev', addr: at(0, 0, 0x52), prefix: 'rev_', section: 'fx', group: 'Reverb' },
    { struct: 'Drive', addr: at(0, 0, 0x53), prefix: 'drive_', section: 'fx', group: 'Overdrive', labels: SCREEN.drive },
    { struct: 'Arpeggio Common', addr: at(0, 0, 0x54), prefix: 'arp_', section: 'arp', group: 'Arpeggio', labels: SCREEN.arpCommon, more: arpLists },
    ...range(5, (i) => ({ struct: 'Arpeggio Part', part: i, addr: at(0, 0, 0x55 + i), prefix: `arp${i + 1}_`, section: `arp${i + 1}`, group: SCREEN.arpGroup, labels: SCREEN.arp, more: arpLists })),
    ...range(5, (i) => ({ struct: 'User Pattern', part: i, addr: at(0, 0, 0x5a + 0x20 * i), params: stepRows(i, endOf(i)) })),
  ]);
  const PART = SCENE.blocks.filter((b) => b.key === 'Scene Part');
  const sceneInit = () => {
    const d = SCENE.init();
    setName(d, 'INIT SCENE');
    const set = (k, v) => writeParam(d, { ...SCENE.p(k), dynamic: undefined }, v);
    set('scene_level', 127); set('scene_tempo', 12000);
    range(5, (i) => {
      const s = `part${i + 1}_`;
      set(`${s}part_switch`, 1); set(`${s}part_level`, 100); set(`${s}part_pan`, 64); set(`${s}receive_channel`, i === 4 ? 10 : i + 1);
      for (const k of ['part_mono_poly', 'part_legato_switch', 'part_portamento_switch', 'unison_switch', 'bend_mode']) set(s + k, 2);
      set(`${s}part_bend_range`, 25); set(`${s}part_portamento_time`, 128); set(`${s}voice_assign_mode`, 1); set(`${s}part_scale_tune_type`, 1); set(`${s}keyboard_fixed_velocity`, 100);
      for (const p of SCENE.params) if (p.section === `part${i + 1}` && /^Rx/.test(p.label) && p.control === 'switch') writeParam(d, p, 1);
      for (const [k, v] of [['keyboard_switch', i === 0 ? 1 : 0], ['keyboard_range_upper', 127], ['velocity_range_lower', 1], ['velocity_range_upper', 127]]) set(`zone${i + 1}_${k}`, v);
      set(`arp${i + 1}_duration`, 100); set(`arp${i + 1}_end_of_grid`, 15); set(`arp${i + 1}_grid_note`, 3); set(`arp${i + 1}_ducking_part`, 0); set(`eq${i + 1}_switch`, 0);
      set(`mfx${i + 1}_switch`, 1);
    });
    set('arp_keyboard_input_range_upper', 127);
    return d;
  };

  // ------------------------------------------------------------------ system
  const SYSTEM = B.layout('system', [
    { struct: 'System Common', addr: 0, prefix: 'sys_', section: 'system', group: SCREEN.systemGroup, labels: SCREEN.system, more: { 'Master Tune': SCREEN.masterTune, 'System Tempo': SCREEN.tempo } },
    { struct: 'System Control', addr: at(0, 0, 1), prefix: 'ctl_', section: 'control', group: SCREEN.controlGroup, labels: SCREEN.control },
    { fx: 'chorus', key: 'cho', addr: at(0, 0, 2), prefix: 'cho_', section: 'fx', group: 'Chorus' },
    { fx: 'chorus', key: 'dly', addr: at(0, 0, 3), prefix: 'dly_', section: 'fx', group: 'Delay', labels: SYNTH_EFFECTS.typeLabels.delay },
    { fx: 'reverb', key: 'rev', addr: at(0, 0, 4), prefix: 'rev_', section: 'fx', group: 'Reverb' },
    { struct: 'Master EQ', addr: at(0, 0, 5), prefix: 'meq_', section: 'master', group: 'Master EQ', labels: SCREEN.eq },
    { struct: 'Master Comp', addr: at(0, 0, 6), prefix: 'mcomp_', section: 'master', group: 'Master compressor' },
    ...range(16, (i) => ({ struct: 'Model Bank Assign', part: i, addr: at(0, 0, 7 + i), params: (off) => bankRows(i, off) })),
    ...range(10, (i) => ({ struct: 'Button Color Set', part: i, addr: at(0, 0, 0x17 + i), params: (off) => B.rowParams('Button Color Set', off, { prefix: `col${i + 1}_`, section: 'colors', group: `Color set ${i + 1}` }).map((p, k) => ({ ...p, label: `Button ${k + 1}`, control: 'list' })) })),
  ]);
  /** A MODEL button: an attribute, and eight models, categories or expansions; only the chosen attribute's show. */
  function bankRows(i, off) {
    const rows = B.rowParams('Model Bank Assign', off, { prefix: `bank${i + 1}_`, section: 'banks', group: `Model bank ${i + 1}` });
    return rows.map((p) => {
      const o = p.offset - off;
      if (!o) return { ...p, relayout: true };
      const [kind, k] = o < 9 ? [0, o] : o < 17 ? [1, o - 8] : [3, (o - 17) / 4 + 1];
      return { ...p, key: `bank${i + 1}_${['model', 'category', '', 'exz'][kind]}${k}`, label: `${['Model', 'Category', '', 'Expansion'][kind]} ${k}`, ...(kind === 1 ? category : kind === 3 ? { input: 'number' } : {}), dynamic: (d) => ({ hidden: d[off] !== kind }) };
    });
  }

  // ------------------------------------------------------------------ messages
  const read = (api, L, base) => Z.read(api.g.client, api.ctx.deviceId, L, base);
  async function readBytes(api, a, size) {
    const L = { size, blocks: [{ key: 'x', part: null, addr: 0, off: 0, size }], requests: [[0, size]] };
    return read(api, L, a);
  }
  const sceneAddr = (i) => { const [bank, n] = [Math.floor(i / 256), i % 256]; return at(cfg.sceneAreas[bank]) + n * 5 * BB; };
  const userToneAddr = (i) => at(0x50) + i * 2 * BB;
  const live = (L, base) => ({
    size: L.size, params: L.params, needs: 'sysex',
    fetch: (api) => read(api, L, base()),
    receive: (raw, data) => { const d = Uint8Array.from(data); return Z.place(L, base(), raw, d) ? d : null; },
    sendParam: (p, v, data, ctx) => changeObject(Z, ctx.deviceId, L, base(), p, data),
    toSyx: (data, ctx) => Z.write(ctx?.deviceId ?? 0x10, L, base(), data), // a file has every byte; what is sent goes through writeObject
  });
  /** What stays as the unit has it when this data is written. */
  const kept = (L, data) => { const n = negatives(L, data); return n.length ? ` ${n.length} value${n.length > 1 ? 's' : ''} below 0 cannot be sent and stay${n.length > 1 ? '' : 's'} as ${n.length > 1 ? 'they are' : 'it is'} there (${[...new Set(n.map((p) => p.label))].join(', ')}).` : ''; };
  const namedField = (o, base) => ({
    length: NAME_LENGTH, help: 'Printable ASCII', get: (d) => nameOf(d.subarray(o, o + NAME_LENGTH)), set: (d, s) => { setName(d.subarray(o, o + NAME_LENGTH), s); return d; },
    send: (d, ctx) => [Z.nameMessage(ctx.deviceId, base(), d.subarray(o, o + NAME_LENGTH))],
  });

  // ------------------------------------------------------------------ scene page
  const nameIn = (ctx, key, k) => String(ctx?.names?.[key]?.get?.(k) ?? '').trim();
  const holds = (n) => (n ? ` It holds "${n}".` : '');
  const sceneText = (bank, i) => `Scene ${num(Math.floor(i / 16) + 1, 2)}-${num((i % 16) + 1, 2)}${cfg.sceneAreas.length > 1 ? ` (${bank ? '257-512' : '1-256'})` : ''}`;
  const ST = sceneTranslator({ L: SCENE, id: 'roland-zencore-synth', count: 5, isKit: (d, i) => toneAt(d, PART[i].off + 2)?.group.kind === 'kit' || i === 4, nameOf: (d, i) => { const x = toneAt(d, PART[i].off + 2); return x && x.group.names?.[x.i]; } });
  const sceneObject = {
    ...live(SCENE, () => TEMP_SCENE), key: 'scene', page: 'Scene', icon: '▦', label: 'Scene', cols: 3, autoLoad: true, init: sceneInit,
    sections: [{ key: 'common', label: 'Scene' }, ...PART_NAMES.map((l, i) => ({ key: `part${i + 1}`, label: l })), ...PART_NAMES.map((l, i) => ({ key: `mfx${i + 1}`, label: `MFX ${l.slice(5)}` })), { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggio' }, ...PART_NAMES.map((l, i) => ({ key: `arp${i + 1}`, label: `Arp ${l.slice(5)}` }))],
    layout: [
      ...['Scene', 'Voice reserve', 'Buttons', 'Pedals and sliders', 'Wheels', 'Control sources', 'Part', 'Playing', 'Sends', 'Tuning', 'Tone offsets', 'Zone', 'Rx on this zone', 'Master keyboard', 'MIDI', 'EQ', 'Amp envelope offsets', 'Filter envelope offsets', 'Pitch envelope offsets', 'LFO depth offsets', 'Scale tune', 'Arpeggio', 'Arpeggio part', 'Grid', 'Probability', 'Setting'].map((group) => ({ group })),
      ...['1', '2', '3', '4', 'R'].flatMap((n) => [{ group: `MFX ${n}`, wide: true }, { group: `MFX ${n} control` }]),
      ...['Chorus', 'Delay', 'Reverb', 'Overdrive'].map((group) => ({ group })),
      ...range(LINES, (l) => ({ group: `Step line ${l + 1}`, wide: true })),
    ],
    groupInfo: Object.fromEntries(range(LINES, (l) => [`Step line ${l + 1}`, { ...(l ? {} : { note: 'The steps of Arp Mode STEP: a note\'s velocity or a CC value, OFF or TIE.' }) }])),
    name: nameOf, setName: (d, s) => setName(d, s), nameField: namedField(0, () => TEMP_SCENE),
    sendAll: { label: `Send to ${N}`, title: 'Write the whole scene into the one being played', question: (d) => `Replace the scene the ${N} plays now?${kept(SCENE, d)}`, build: (d, ctx) => writeObject(Z, ctx.deviceId, SCENE, TEMP_SCENE, d) },
    fromSyx: (msgs) => { const r = Z.fromSyx({ ...SCENE, init: sceneInit }, msgs, (a) => sceneOf(a)?.base ?? null); return r?.complete ? r.data : null; },
    toCommon: (d) => ST.toCommon(d), fromCommon: (c, base) => ST.fromCommon(c, base),
    namesFrom: ['tone', 'scene'],
    note: `The scene being played. Write it on the ${N} or store it here in a user scene to keep it. To edit a part's sound, select the part on a tone page.`,
    multi: {
      page: 'MIDI channels', label: 'Parts', count: 5, section: (i) => `part${i + 1}`, partLabel: (i) => PART_NAMES[i],
      columns: [
        { label: 'On', params: ['Part Sw'], role: 'on' }, { label: 'Channel', params: ['Rx Ch'], role: 'channel' }, { label: 'Tone', params: ['Tone bank', 'Tone', 'Kit bank', 'Drum kit'], role: 'patch' },
        { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Keyboard', params: ['Keyboard Sw'] },
      ],
      note: 'The channels belong to the scene. Program changes on the control channel (System page) change the scene.',
    },
    slots: {
      label: 'User scenes', banks: cfg.sceneAreas.map((_, b) => [b, cfg.sceneAreas.length > 1 ? `Scenes ${b * 256 + 1}-${b * 256 + 256}` : 'User scenes']), count: () => 256, slotLabel: (b, i) => sceneText(b, i).slice(6, 11), needs: 'sysex', name: nameOf,
      recall: (b, i, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(SETUP), [85, b * 2 + (i >> 7), i & 127]),
      fetch: (api, b, i) => read(api, SCENE, sceneAddr(b * 256 + i)),
      fetchName: async (api, b, i) => nameOf(await readBytes(api, sceneAddr(b * 256 + i), NAME_LENGTH)),
      store: (b, i, ctx, d) => writeObject(Z, ctx.deviceId, SCENE, sceneAddr(b * 256 + i), d),
      storeQuestion: (b, i, ctx, d) => `Store "${nameOf(d)}" as ${sceneText(b, i)}?${holds(nameIn(ctx, 'scene', `${b}:${i}`))}${kept(SCENE, d)}`,
      note: () => 'Play calls the scene up. Edit reads it into the editor without playing it.',
    },
  };

  // ------------------------------------------------------------------ tone pages
  const target = { part: 0 };
  const kindsText = { zcore: 'Tone', syn0: cfg.syn0?.page, model: cfg.modelTone?.page, rd: 'RD piano' };
  const engineOf = (g) => (g.kind === 'voc' ? null : g.kind);
  const partAddr = (i) => TEMP_SCENE + PART[i].addr + 2;
  /** Which tone the part plays; an error when its data is on another page. */
  async function partTone(api, i, kinds) {
    const x = toneAt(await readBytes(api, partAddr(i), 3));
    if (!x || x.group === USER || kinds.includes(x.group.kind)) return x;
    const page = kindsText[engineOf(x.group)];
    throw Object.assign(new Error(`Part ${i + 1} plays ${toneText(x.group, x.i)}. ${page ? `Its settings are on the ${page} page.` : 'This tone has no settings that can be reached over MIDI.'}`), { otherPage: true });
  }
  const syncScene = (ctx, i, bytes) => { if (ctx?.loaded?.has?.('scene') && ctx.data?.scene) ctx.data.scene.set(bytes, PART[i].off + 2); };
  const selectTone = (ctx, i, g, n) => { const b = toneBytes(g, n); syncScene(ctx, i, b); return dt1(MODEL, ctx.deviceId, intToAddr(partAddr(i)), b); };
  const userName = (b) => { const s = range(NAME_LENGTH, (i) => (b[2 * i] & 15) * 16 + (b[2 * i + 1] & 15)); return s.every((c) => c >= 32 && c < 127) ? String.fromCharCode(...s).trimEnd() : ''; };

  /** What every tone page shares. kinds: the groups it edits. nameAt: where the name lies. */
  function tonePage({ key, page, label, icon, kinds, base, L, nameAt, onePart = false, fetchOne }) {
    const groups = GROUPS.filter((g) => g === USER || kinds.includes(g.kind));
    const part = () => (onePart ? 0 : target.part);
    const nm = (d) => nameOf(d.subarray(nameAt, nameAt + NAME_LENGTH));
    const load = async (api) => {
      try { await partTone(api, part(), kinds); } catch (e) {
        // until the user picks a part, the page opens on the first one that plays such a tone
        if (onePart || target.chosen || !e.otherPage) throw e;
        let found = -1;
        for (let i = 0; i < 4 && found < 0; i++) if (i !== target.part && await partTone(api, i, kinds).then((x) => x && x.group !== USER, () => false)) found = i;
        if (found < 0) throw e;
        target.part = found;
      }
      return fetchOne(api);
    };
    return {
      key, page, label, icon, namesFrom: ['tone'],
      fetch: load,
      ...(onePart ? {} : { target: { label: 'Edit', title: 'The part whose tone this page edits', options: () => range(4, (i) => [String(i), `Part ${i + 1}`]), value: () => String(target.part), set: (v) => { target.part = Number(v); target.chosen = true; } } }),
      note: `The tone ${onePart ? 'of part 1' : 'of the selected part'}, heard at once. Write it as a user tone on the ${N} to keep it.`,
      sendAll: { label: `Send to ${N}`, title: 'Write the whole tone into the part', build: (d, ctx) => writeObject(Z, ctx.deviceId, L, base(), d) },
      slots: {
        label: 'Tones', banks: groups.map((g) => [g.index, g.name]), count: (b) => GROUPS[b].count, slotLabel: (b, i) => num(i + 1, 4), needs: 'sysex', name: nm,
        names: (b) => GROUPS[b].names, autoNames: [], writable: () => false,
        recall: (b, i, ctx) => selectTone(ctx, part(), GROUPS[b], i),
        fetchName: async (api, b, i) => (GROUPS[b] === USER ? userName(await readBytes(api, userToneAddr(i), NAME_LENGTH * 2)) : GROUPS[b].names[i]),
        fetch: async (api, b, i) => {
          const g = GROUPS[b];
          await api.g.client.send(Uint8Array.from(selectTone(api.ctx, part(), g, i)));
          for (let t = 0; ; t++) {
            await sleep(api.g.demo ? 0 : 250);
            if (g === USER) return fetchOne(api);
            const d = await fetchOne(api);
            if (nm(d) === g.names[i] || t > 7) { if (nm(d) !== g.names[i]) api.toast?.(`Part ${part() + 1} answers with "${nm(d)}".`, 'warn'); return d; }
          }
        },
        note: (b) => (GROUPS[b] === USER ? `Play puts the tone on ${onePart ? 'part 1' : 'the selected part'}. User tones are written on the ${N}; complete dumps hold them.` : `Play puts the tone on ${onePart ? 'part 1' : 'the selected part'}, Edit also reads it.`),
      },
    };
  }
  const zBase = () => at(2, target.part);
  const zcoreObject = withPanel({
    ...V.tone({ base: zBase, isBase: (a) => (a >= at(2) && a < at(2, 4) ? a - (a % BB) : null), what: N }),
    ...tonePage({ key: 'tone', page: 'Tone', label: 'Tone', icon: '◆', kinds: ['zcore'], base: zBase, L: Z.tone, nameAt: 0, fetchOne: (api) => read(api, Z.tone, zBase()) }),
  }, {
    Z, base: zBase,
    audition: (ctx) => {
      const scene = ctx.data?.scene;
      const p = SCENE.byKey.get(`p${target.part + 1}_receive_channel`);
      return { channel: scene && p ? (readParam(scene, p) - 1) & 15 : target.part };
    },
  });
  zcoreObject.sendAll = { ...zcoreObject.sendAll, build: (d, ctx) => Z.write(ctx.deviceId, Z.tone, zBase(), d) };

  /** The page of a model tone: its parameters, its MFX and its name and category. bb: the area's second address byte. */
  function modelPage({ key, page, label, icon, kinds, struct, bb, mfxAt, comAt, rows, sections, layout, groupInfo, init, models }) {
    const L = B.layout(key, [
      { struct, addr: 0, params: (off) => rows(off, B) },
      { fx: 'mfx', addr: at(0, 0, mfxAt), prefix: 'mfx_', section: 'mfx', group: 'MFX' },
      { struct: 'ToneCom', addr: at(0, 0, comAt), prefix: 'c_', section: sections[0].key, group: 'Tone', more: { Category: category } },
    ]);
    const nameAt = L.block('ToneCom').off;
    const base = () => at(2, bb + target.part);
    const T = modelTranslator({ L, struct, id: cfg.id, mfxTypes: Z.mfxTypes, models });
    const first = () => { const d = L.init(); setName(d.subarray(nameAt, nameAt + NAME_LENGTH), 'INIT TONE'); writeParam(d, L.p('mfx_switch'), 1); init(L, d); return d; };
    const cat = L.p('c_category');
    const field = namedField(nameAt, () => base() + at(0, 0, comAt)); // its block has its own address
    return {
      ...live(L, base), cols: 3, init: first, sections: [...sections, { key: 'mfx', label: 'MFX' }], layout, groupInfo,
      ...tonePage({ key, page, label, icon, kinds, base, L, nameAt, fetchOne: (api) => read(api, L, base()) }),
      name: field.get, setName: field.set, nameField: field,
      category: (d) => CATEGORY_IDS[readParam(d, cat)] ?? 'none', setCategory: (d, id) => { const n = CATEGORY_IDS.indexOf(id); if (n > 0) writeParam(d, cat, n); return d; },
      fromSyx: (msgs) => { const r = Z.fromSyx({ ...L, init: first }, msgs, (a) => (a >= at(2, bb) && a < at(2, bb + 4) ? a - (a % BB) : null)); return r?.complete ? r.data : null; },
      toCommon: (d) => T.toCommon(d), fromCommon: (c, b) => T.fromCommon(c, b), _L: L,
    };
  }
  const syn0Object = cfg.syn0 && modelPage({ struct: 'MDLSYN0', bb: 0x10, mfxAt: 2, comAt: 4, kinds: ['syn0'], ...cfg.syn0, ...syn0Rows(cfg.syn0.models) });
  /** The analog models share one block; each shows the settings its screen has, under its names. */
  function syn0Rows(models) {
    const views = new Map(models.map((m) => [m, new Map(SYN0_VIEWS[m].rows.map(([name, label, , , extra]) => [name, { label, ...extra }]))]));
    const where = new Map([...models].reverse().flatMap((m) => SYN0_VIEWS[m].rows.map(([name, , section, group]) => [name, { section, group }])));
    const names = [...new Set(models.flatMap((m) => SYN0_VIEWS[m].rows.map(([name]) => name)))]; // in the first model's order
    const eg = (n) => ({ envelope: { keys: Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((x) => [x, `env${n}_${x}`])) } });
    return {
      sections: [{ key: 'osc', label: 'LFO and oscillator' }, { key: 'filter', label: 'Filter and amp' }, { key: 'common', label: 'Playing' }],
      layout: ['LFO', 'Oscillator', 'Oscillator 2', 'Pitch envelope', 'Mixer', 'Filter', 'Amp', 'Envelope 1', 'Envelope', 'Bend and modulation', 'Portamento', 'Aftertouch', 'Character', 'Tone', 'MFX', 'MFX control'].map((group) => (group === 'MFX' ? { group, wide: true } : { group })),
      groupInfo: { 'Envelope 1': eg(1), Envelope: eg(2) },
      rows: (off, blocks) => {
        const model = (d) => (d[off] & 15) * 16 + (d[off + 1] & 15);
        const order = (p) => names.indexOf(p.name0);
        return blocks.rowParams('MDLSYN0', off, { section: 'osc', group: 'Tone' }).map((p, i) => ({ ...p, name0: blocks.rowNames('MDLSYN0')[i] }))
          .map((p) => {
            if (p.key === 'model') return { ...p, section: 'osc', group: 'Tone', readOnly: true, control: 'list', default: models[0], options: models.map((m) => [m, SYN0_VIEWS[m].name]), name0: undefined };
            if (!where.has(p.name0)) return { ...p, internal: true };
            const own = p.dynamic;
            return { ...p, ...where.get(p.name0), dynamic: (d) => {
              const v = views.get(model(d)) ?? views.get(models[0]);
              const x = v.get(p.name0);
              if (!x) return { hidden: true };
              const rest = { ...x };
              const now = readParam(d, { ...p, dynamic: undefined });
              if (rest.options && !rest.options.some(([n]) => n === now)) rest.options = [...rest.options, [now, String(now)]];
              return { ...(own ? own(d) : {}), ...rest };
            } };
          }).sort((a, b) => order(a) - order(b));
      },
      init: (L, d) => { for (const [k, v] of Object.entries(SYN0_VIEWS[models[0]].init)) writeParam(d, { ...L.p(k), options: undefined, dynamic: undefined }, v); },
    };
  }
  const modelObject = cfg.modelTone && modelPage({ kinds: ['model'], ...cfg.modelTone, rows: (off, blocks) => cfg.modelTone.rows(off, blocks) });

  // the RD piano: its name and two settings, on part 1 only
  const RD = B.layout('rd', [{ struct: 'ToneName', addr: 0 }, { struct: 'Sympathetic Resonance', addr: at(0, 0, 1), section: 'rd', group: 'RD piano', labels: SCREEN.rd }]);
  const rdBase = () => at(2, 0x20);
  const rdObject = {
    ...live(RD, rdBase), init: () => { const d = RD.init(); setName(d, 'INIT TONE'); return d; }, mainlib: false,
    ...tonePage({ key: 'rdpiano', page: 'RD piano', label: 'RD piano', icon: '◇', kinds: ['rd'], base: rdBase, L: RD, nameAt: 0, onePart: true, fetchOne: (api) => read(api, RD, rdBase()) }),
    name: nameOf, nameField: namedField(0, rdBase), setName: (d, s) => setName(d, s),
    fromSyx: (msgs) => { const r = Z.fromSyx(RD, msgs, (a) => (a >= rdBase() && a < rdBase() + BB ? rdBase() : null)); return r?.complete ? r.data : null; },
  };

  const systemObject = {
    ...live(SYSTEM, () => 0), key: 'system', page: 'System', icon: '⚙', label: 'System', cols: 3, init: SYSTEM.init,
    sections: [{ key: 'system', label: 'System' }, { key: 'control', label: 'Controls' }, { key: 'fx', label: 'Effects' }, { key: 'master', label: 'Master' }, { key: 'banks', label: 'Model buttons' }, { key: 'colors', label: 'Button colors' }],
    groupInfo: { Chorus: { note: 'Used when Chorus Source is SYS.' }, Delay: { note: 'Used when Delay Source is SYS.' }, Reverb: { note: 'Used when Reverb Source is SYS.' }, 'Model bank 1': { note: 'What the 16 model buttons offer.' } },
    note: `Whether the ${N} keeps changes made over MIDI after power-off is not documented.`,
  };

  // ------------------------------------------------------------------ complete dump
  /** Which object an address belongs to. */
  function sceneOf(a) {
    if (a >= TEMP_SCENE && a < TEMP_SCENE + 5 * BB) return { base: TEMP_SCENE, i: null };
    for (let b = 0; b < cfg.sceneAreas.length; b++) { const n = Math.floor((a - at(cfg.sceneAreas[b])) / (5 * BB)); if (n >= 0 && n < 256) return { base: sceneAddr(b * 256 + n), i: b * 256 + n }; }
    return null;
  }
  const userToneOf = (a) => { const n = Math.floor((a - at(0x50)) / (2 * BB)); return n >= 0 && n < USER.count ? n : null; };
  const RAW_TONE = { size: 16 * 256, blocks: range(16, (i) => ({ key: 'data', part: i, addr: at(0, 0, 2 * i), off: i * 256, size: 256 })) };
  const AREAS = [
    { label: 'System', base: 0, L: SYSTEM, seconds: 1 },
    { label: 'Scene being played', base: TEMP_SCENE, L: SCENE, seconds: 5 },
    ...range(cfg.sceneAreas.length * 256, (i) => ({ label: `Scene ${num(Math.floor(i / 16) + 1, 2)}-${num((i % 16) + 1, 2)}`, base: sceneAddr(i), L: SCENE, seconds: 5, entry: 'User scenes', group: 'User scenes' })),
    ...range(USER.count, (i) => ({ label: `User tone ${num(i + 1, 4)}`, base: userToneAddr(i), L: RAW_TONE, seconds: 2, entry: 'User tones', group: 'User tones' })),
  ];
  const inside = (s, raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok) return null; const a = addrToInt(p.addr) - s.base; const b = a >= 0 && s.L.blocks.find((x) => a >= x.addr && a + p.data.length <= x.addr + x.size); return b ? [b.off + a - b.addr, p.data.length] : null; };
  const counts = new WeakMap();
  function covered(s, got) {
    let c = counts.get(got);
    if (!c || c.n > got.length) counts.set(got, c = { n: 0, bytes: 0, seen: new Set() });
    for (; c.n < got.length; c.n++) { const x = inside(s, got[c.n]); if (x && !c.seen.has(x[0])) { c.seen.add(x[0]); c.bytes += x[1]; } }
    return c.bytes;
  }
  const asks = (s, dev) => s.L.blocks.map((b) => rq1(MODEL, dev, intToAddr(s.base + b.addr), b.size));
  const requests = AREAS.map((s) => ({
    label: s.label, seconds: s.seconds, ...(s.entry ? { entry: s.entry, group: s.group } : {}), bytes: (ctx) => asks(s, ctx.deviceId),
    accept: (raw) => !!inside(s, raw), expect: (got) => covered(s, got) >= s.L.size, timeout: 4000, quiet: 1000, retry: 2, area: s,
  }));
  /** Blocks lost or damaged are read again before the dump is saved; what stays incomplete is said. */
  async function repairDump({ ctx, client, results }) {
    const bad = [];
    for (const r of results) {
      const s = r.step?.area;
      if (!s || !r.count) continue;
      const d = new Uint8Array(s.L.size); const have = new Uint8Array(s.L.size);
      const keep = (raw) => Z.place(s.L, s.base, raw, d, have);
      const all = new Map();
      const add = (raw) => { const x = inside(s, raw); if (!x) return false; keep(raw); if (!(all.get(x[0])?.[1] >= x[1])) all.set(x[0], [Uint8Array.from(raw), x[1]]); return true; };
      r.messages.forEach(add);
      const missing = () => s.L.blocks.filter((b) => have.subarray(b.off, b.off + b.size).includes(0));
      if (!missing().length) continue;
      for (let t = 0; t < 3 && missing().length; t++) {
        for (const b of missing()) {
          try { await client.request(Uint8Array.from(rq1(MODEL, ctx.deviceId, intToAddr(s.base + b.addr), b.size)), { collect: (m, raw) => add(raw ?? m.raw), complete: () => !have.subarray(b.off, b.off + b.size).includes(0), quiet: 400, resolveOnQuiet: true, timeout: 2500 }); } catch (err) { if (err.cancelled || client.hold) throw err; }
        }
      }
      r.messages = [...all].sort((x, y) => x[0] - y[0]).map(([, m]) => m[0]);
      r.count = r.messages.length;
      if (missing().length) bad.push(r.label);
    }
    if (bad.length) throw new Error(`Incomplete after 3 more tries: ${bad.join(', ')}.`);
  }

  // ------------------------------------------------------------------ files
  function areaOf(a) {
    const s = sceneOf(a);
    if (s) return { key: `scene${s.i ?? 'T'}`, object: 'scene', L: { ...SCENE, init: sceneInit }, base: s.base, label: s.i === null ? 'Scene being played' : AREAS[2 + s.i].label };
    const u = userToneOf(a);
    if (u !== null) return { key: `user${u}`, label: `User tone ${num(u + 1, 4)}`, raw: true, base: userToneAddr(u) };
    if (a < at(0, 1)) return { key: 'system', object: 'system', L: SYSTEM, base: 0, label: 'System' };
    for (const [bb, L, object, label] of [[0, Z.tone, 'tone', 'Tone'], ...(syn0Object ? [[0x10, syn0Object._L, cfg.syn0.key, cfg.syn0.label]] : []), ...(modelObject ? [[cfg.modelTone.bb, modelObject._L, cfg.modelTone.key, cfg.modelTone.label]] : [])]) {
      const p = Math.floor((a - at(2, bb)) / BB);
      if (p >= 0 && p < 4) return { key: `${object}${p}`, object, L, base: at(2, bb + p), label: `${label} of part ${p + 1}` };
    }
    if (a >= rdBase() && a < rdBase() + BB) return { key: 'rd', object: 'rdpiano', L: RD, base: rdBase(), label: 'RD piano of part 1' };
    return { key: 'other', label: 'Other data' };
  }
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      if (!p?.ok) continue;
      const x = areaOf(addrToInt(p.addr));
      if (!items.has(x.key)) items.set(x.key, { ...x, name: '', msgs: [], first: null });
      const it = items.get(x.key);
      it.msgs.push(m);
      if (x.raw && addrToInt(p.addr) === x.base && p.data.length >= 32) it.name = userName(p.data);
    }
    return [...items.values()].map(({ L, base, raw, first, ...it }) => {
      if (!it.object) return { ...it, object: null };
      const r = Z.fromSyx(L, it.msgs, (a) => (areaOf(a).base === base ? base : null));
      if (!r?.complete) return { ...it, object: null, label: `${it.label} (incomplete)` };
      const o = def.objects.find((x) => x.key === it.object);
      return { ...it, name: o.name ? o.name(r.data) : '', data: r.data };
    });
  }
  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    if (p) { const a = addrToInt(p.addr); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes): ${areaOf(a).label}${p.ok ? '' : ', checksum error'}`; }
    if (isOwn(raw) && raw[3 + MODEL.length] === 0x11) { const b = Array.from(raw.slice(4 + MODEL.length, 12 + MODEL.length)); return `${N} RQ1 ${hex4(addrToInt(b.slice(0, 4)))} size ${addrToInt(b.slice(4))}: ${areaOf(addrToInt(b.slice(0, 4))).label}`; }
    return null;
  }
  /** A stored message going back to the unit: the bytes of negative values are left out, as when a page is sent. */
  function rewriteOnSend(raw) {
    const p = parseDt1(raw, MODEL);
    const x = p?.ok && areaOf(addrToInt(p.addr));
    if (x?.object !== 'scene' && x?.object !== 'system') return null;
    const a = addrToInt(p.addr) - x.base;
    const b = x.L.blocks.find((k) => a >= k.addr && a + p.data.length <= k.addr + k.size);
    if (!b) return null;
    const from = b.off + a - b.addr;
    const skip = x.L.params.filter((q) => q.negative && q.offset >= from && q.offset + q.nibbles <= from + p.data.length && p.data[q.offset - from] & 8).sort((m, n) => m.offset - n.offset);
    if (!skip.length) return null;
    const out = []; let start = 0;
    const send = (end) => { if (end > start) out.push(dt1(MODEL, raw[2], intToAddr(x.base + a + start), Array.from(p.data.slice(start, end)))); };
    for (const q of skip) { send(q.offset - from); start = q.offset - from + q.nibbles; }
    send(p.data.length);
    return out;
  }
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);

  // ------------------------------------------------------------------ simulator
  /** The unit's memory as the address map prints it: scenes, the parts' tones by engine, system. Presets are first values with their names. */
  function simulate() {
    const S = zencoreSim(Z, { identity: cfg.identity });
    const mem = S.state.mem;
    S.addObject(SYSTEM, 0, SYSTEM.init());
    S.add(SETUP, [85, 0, 0]);
    const demo = sceneInit();
    setName(demo, 'Demo Scene');
    range(5, (i) => { const g = GROUPS.filter((x) => (i === 4 ? x.kind === 'kit' : ['zcore', 'model', 'syn0'].includes(x.kind))); const pick = cfg.demoParts?.[i] ?? [g[0].name, 0]; demo.set(toneBytes(GROUPS.find((x) => x.name === pick[0]), pick[1]), PART[i].off + 2); });
    const put = (L, base, d) => S.addObject(L, base, d);
    const block = (base, L) => Uint8Array.from(L.blocks.flatMap((b) => Array.from(mem.get(base + b.addr))));
    function loadTone(i) {
      if (i > 3) return;
      const x = toneAt(mem.get(TEMP_SCENE + PART[i].addr), 2);
      if (!x) return;
      const name = x.group.names?.[x.i] ?? `User tone ${x.i + 1}`;
      const [o, L, base] = { zcore: [zcoreObject, Z.tone, at(2, i)], user: [zcoreObject, Z.tone, at(2, i)], syn0: [syn0Object, syn0Object?._L, at(2, 0x10 + i)], model: [modelObject, modelObject?._L, at(2, (cfg.modelTone?.bb ?? 0) + i)], rd: [rdObject, RD, rdBase()] }[x.group.kind] ?? [];
      if (!o || (x.group.kind === 'rd' && i)) return;
      const d = o.init();
      o.nameField.set(d, name);
      if (x.group.kind === 'syn0') { const m = SYN0_BY_NAME[x.group.name]; for (const [k, v] of Object.entries(SYN0_VIEWS[m].init)) writeParam(d, { ...L.p(k), options: undefined, dynamic: undefined }, v); }
      put(L, base, d);
    }
    const loadScene = (d) => { put(SCENE, TEMP_SCENE, d); range(4, loadTone); };
    loadScene(demo);
    // user memory is made when it is first asked for
    const ensure = (a) => {
      const s = sceneOf(a);
      if (s?.i != null && !mem.has(s.base)) { const d = Uint8Array.from(demo); setName(d, `User Scene ${s.i + 1}`); put(SCENE, s.base, d); }
      const u = userToneOf(a);
      if (u !== null && !mem.has(userToneAddr(u))) { const d = new Uint8Array(RAW_TONE.size); `User Tone ${u + 1}`.padEnd(16).split('').forEach((c, k) => { d[2 * k] = c.charCodeAt(0) >> 4; d[2 * k + 1] = c.charCodeAt(0) & 15; }); put(RAW_TONE, userToneAddr(u), d); }
    };
    return { state: S.state, handle: (m) => {
      if (m[0] !== 0xf0) return (m[0] & 0xf0) === 0xb0 || (m[0] & 0xf0) === 0xc0 ? [] : null;
      const op = isOwn(m) ? m[3 + MODEL.length] : 0;
      const a = op ? addrToInt(Array.from(m.slice(4 + MODEL.length, 8 + MODEL.length))) : null;
      if (op) ensure(a);
      const out = S.handle(m);
      if (op === 0x12) {
        if (a === SETUP) { const [b, l, p] = mem.get(SETUP); if (b === 85) { const i = l * 128 + p; if (i < cfg.sceneAreas.length * 256) { ensure(sceneAddr(i)); loadScene(block(sceneAddr(i), SCENE)); } } }
        const i = PART.findIndex((b) => a >= TEMP_SCENE + b.addr && a <= TEMP_SCENE + b.addr + 4);
        if (i >= 0) loadTone(i);
      }
      return out;
    } };
  }
  const SYN0_BY_NAME = Object.fromEntries(Object.entries(SYN0_VIEWS).map(([m, v]) => [v.name, Number(m)]));

  const def = {
    ...(cfg.identity ? { identity: { family: cfg.identity.slice(6, 8), model: cfg.identity.slice(8, 10) } } : {}),
    unitSetup: cfg.unitSetup, coverage: cfg.coverage,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 20,
    speedTest: { only: true, read: { dump: 'scene' } }, // requests only
    describe, recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn, isRequest: (raw) => isOwn(raw) && raw[3 + MODEL.length] === 0x11,
    ...(cfg.ports ? { ports: cfg.ports } : {}),
    ...(cfg.describeIdentity ? { describeIdentity: cfg.describeIdentity } : {}),
    simulate, requests, fullDump: requests.map((r) => r.label), afterFullDump: repairDump, libraryItems, rewriteOnSend,
    // the MV-1 answers for a sound file unless this one was chosen as the device
    readFile: (file, bytes, { chosen = false } = {}) => (chosen ? F.readFile(file, bytes) : null),
    pages: [zencoreBanksPage({ Z, F, object: 'tone', model: N, places: null })],
    objects: [sceneObject, zcoreObject, modelObject, syn0Object, rdObject, systemObject].filter(Boolean),
  };
  return { def, _test: { Z, TR, V, B, F, MODEL, SCENE, SYSTEM, RD, RAW_TONE, PART, GROUPS, AREAS, requests, sceneInit, sceneAddr, userToneAddr, sceneOf, areaOf, toneAt, toneBytes, target, repairDump, covered, TEMP_SCENE, SETUP, negatives } };
}
