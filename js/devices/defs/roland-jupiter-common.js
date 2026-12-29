// The JUPITER-80 and the JUPITER-50 (roland-jupiter80.js, roland-jupiter50.js): one memory map, one OS family. Registration (4 parts, 16 external
// zones, effects), live set (4 layers, 4 MFX, reverb), SuperNATURAL synth tone, system.
// Every byte comes from the unit's own OS (roland-jupiter80-fw.js, roland-jupiter50-fw.js); each OS was run in an emulator against its editor's messages.
// docs/devices/roland-jupiter80.md, roland-jupiter50.md
//
// What the two OS showed and this file relies on:
//   - the registration that plays, the live sets of the Upper and Lower parts and the SuperNATURAL synth tones of their layers and of
//     the Solo part each have a memory of their own. The memory of a tone is there only while the layer plays a SuperNATURAL synth tone;
//   - the bytes bank MSB, bank LSB, program load a sound when they arrive, also with the same values and inside a whole block:
//     what was edited in it is lost. A tone of a layer also sets the layer's offsets and Modify Parameters to their first values;
//   - the same three bytes of the setup block load a registration: held back from whole sends and files, sent when chosen on the page only;
//   - the stored sounds answer requests. The OS ignores a DT1 there unless a message opened its librarian mode: roland-jupiter80-store.js;
//   - 02 00 03 00 answers with values laid out wrongly and a write there changes the reverb of 02 00 04 00: never read or written;
//   - a new effect type does not bring its first values: the editor sends them.

import { readText } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { snBlocks, withNow, lookOf, withVoiceReserve } from './roland-sn-blocks.js';
import { jupiterTranslator } from './roland-jupiter80-translate.js';
import { jupiterStore, MODE_AT, OPEN, SAVE } from './roland-jupiter80-store.js';

/**
 * U: { id, N, MODEL, family: the first byte of the family in the identity reply, os: its version, FW: the unit's fw file,
 *      knobs: { card, names: the knobs on the panel, parts: the masks of parts a knob can have }, hidden: more [block, name] that no code of this OS reads,
 *      voiceReserve: where its Voice Reserve bytes lie, setup: where its system settings lie in its menus (Owner's Manual),
 *      store: what differs in the times of the store, likes: catalog ids of units with the same live set and tone bytes }
 */
export function jupiterEditor(U) {
  const { N, MODEL } = U, FW = U.voiceReserve ? withVoiceReserve(U.FW, U.voiceReserve) : U.FW;
  const CMD = 3 + MODEL.length, HEAD = CMD + 5; // where the command and the data of a message start
  const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
  const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const hex4 = (a) => intToAddr(a).map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  const num = (n, w = 3) => String(n).padStart(w, '0');
  const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  const noteName = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;
  const listText = (i) => FW.TEXTS[i];

  // ------------------------------------------------------------------ addresses
  const [SETUP, SYSTEM, BLOCK, AREA, TOP] = [A('01 00 00 00'), A('02 00 00 00'), A('00 00 01 00'), A('00 01 00 00'), A('01 00 00 00')];
  const REG = A('14 00 00 00'), LIVE = [A('10 00 00 00'), A('12 00 00 00')]; // the registration that plays; the live sets of Upper and Lower
  const TONE_STEP = A('00 20 00 00');
  /** The parts whose tone can be edited: layers 1-4 of Upper and Lower, then Solo. */
  const PLACES = [
    ...[0, 1].flatMap((s) => range(4, (n) => ({ label: `${s ? 'Lower' : 'Upper'} layer ${n + 1}`, set: s, layer: n, at: A(s ? '13 01 00 00' : '11 01 00 00') + n * TONE_STEP }))),
    { label: 'Solo', set: null, at: A('15 01 00 00') },
  ];
  const layerAt = (s, n) => LIVE[s] + A('00 00 20 00') + n * BLOCK;
  const partAt = (n) => REG + A('00 00 10 00') + n * BLOCK;
  const LAYER_TONE = 6, PART_SOUND = 1; // where bank MSB, bank LSB, program lie in a layer and in a part of the registration
  const STORED = { liveset: { at: A('20 00 00 00'), count: 2560 }, tone: { at: A('50 00 00 00'), count: 2048 }, registration: { at: A('60 00 00 00'), count: 256 } };
  const KINDS = Object.keys(STORED);
  const WORD = { registration: 'Registration', liveset: 'Live set', tone: 'SN synth tone' };
  const userAt = (kind, i) => STORED[kind].at + i * AREA;
  const storedKind = (a) => KINDS.find((k) => a >= STORED[k].at && a < userAt(k, STORED[k].count)) ?? null;
  const LIST = { registration: A('0F 00 02 05'), liveset: A('0F 00 03 05'), tone: A('0F 00 04 05') }; // names of a bank (requests only)
  const NAME_LENGTH = { registration: 16, liveset: 16, tone: 12 };
  const MSB = { registration: 83, liveset: 84, tone: 93 };
  const BANKS = Object.fromEntries(KINDS.map((kind) => [kind, range(STORED[kind].count / 128, (k) => ({ msb: MSB[kind], lsb: k, count: 128, user: 128 * k, label: `${128 * k + 1}-${128 * k + 128}` }))]));
  const width = (kind) => String(STORED[kind].count).length;
  const slotNumber = (kind, b, i) => num(b.user + i + 1, width(kind));

  // ------------------------------------------------------------------ tones
  const nameIn = (kind, i, ctx) => ctx?.names?.[kind]?.get(`${i >> 7}:${i & 127}`) ?? '';
  const fixedGroup = (label, rows) => ({ label, count: rows.length, bytes: (i) => rows[i].slice(0, 3), index: (b) => rows.findIndex((r) => r[0] === b[0] && r[1] === b[1] && r[2] === b[2]), text: (i) => `${num(i + 1)} ${rows[i][3]}` });
  const storedGroups = (kind, label) => BANKS[kind].map((bank) => ({
    label: `${label} ${bank.label}`, count: 128, bytes: (i) => [bank.msb, bank.lsb, i], index: (b) => (b[0] === bank.msb && b[1] === bank.lsb ? b[2] : -1), text: (i, ctx) => `${slotNumber(kind, bank, i)} ${nameIn(kind, bank.user + i, ctx)}`.trim(),
  }));
  const ACOUSTIC = fixedGroup('SN acoustic', FW.INSTRUMENTS);
  const KITS = fixedGroup('Drums / SFX', FW.KITS.map((s, i) => [86, 64, i, s])), PERCUSSION = fixedGroup('Manual percussion', FW.PERCUSSION.map((s, i) => [86, 65, i, s]));
  // drums are for the Percussion part only: elsewhere the OS takes their bytes but gives them no Modify Parameters, and no stored live set read has them
  const TONE_GROUPS = [ACOUSTIC, ...storedGroups('tone', 'SN synth')], ALL_TONES = [...TONE_GROUPS, KITS, PERCUSSION];
  const LIVE_GROUPS = storedGroups('liveset', 'Live sets'), REG_GROUPS = storedGroups('registration', 'Registrations');
  const isSynth = (b) => !!b && b[0] === MSB.tone && b[1] < 16;
  const INST = new Map(FW.INSTRUMENTS.map((x) => [x.slice(0, 3).join(), x]));
  /** The "Tone Modify Type" the OS gives a tone: the set of its Modify Parameters. */
  const modifyKind = (b, percussion = false) => (b[0] === 93 ? 7 : b[0] === 90 ? 6 : b[0] === 92 ? 5 : b[0] === 89 ? 8 : b[0] === 86 && percussion ? (b[1] === 65 ? 9 : 2) : 0);
  const DRUM_LEVEL = 100; // the levels of the drums: the OS's list says 127, the OS sets 100
  /** The first values of the 32 Modify Parameters of a tone. */
  const modifyFirst = (b, percussion) => { const kind = modifyKind(b, percussion), out = new Array(32).fill(0); for (const r of FW.MODIFY[kind] ?? []) out[r[0]] = (kind === 2 || kind === 9) && r[4] === 127 ? DRUM_LEVEL : r[4]; return out; };
  /** What the k-th Modify Parameter of a tone is, or null. */
  function modifyShape(b, k, percussion) {
    const kind = modifyKind(b, percussion), row = FW.MODIFY[kind]?.find((r) => r[0] === k);
    if (!row) return null;
    const cc = /^(.*) \(CC#(\d+)\)$/.exec(row[1]);
    const out = { label: cc ? cc[1] : row[1], min: row[2], max: row[3], format: undefined, options: undefined, ...(cc ? { help: `Also CC ${cc[2]} on the part's channel` } : {}) };
    const zero = Array.isArray(row[5]) ? row[5][2] : null;
    Object.assign(out, zero === null ? lookOf(FW.TEXTS, row[5], row[2]) : { format: (v) => (v > zero ? `+${v - zero}` : String(v - zero)) });
    if (kind !== 8) return out;
    const x = INST.get(b.join());
    if (!x) return null;
    if (k === 9) return x[5].length ? { ...out, label: 'Variation', max: x[5].length, options: [[0, 'OFF'], ...x[5].map((s, i) => [i + 1, s]).filter(([, s]) => s)] } : null;
    if (!x[4][k]) return null;
    return { ...out, label: FW.LABELS[x[4][k]] };
  }

  // ------------------------------------------------------------------ cards: the OS's names sorted on the page
  const strip = (re) => (name) => name.replace(re, '').replace(/  +/g, ' ');
  const first = (rules) => (name, o) => { for (const [re, card, label] of rules) if (re.test(name)) return [typeof card === 'function' ? card(name, o) : card, label ? label(name) : name]; return undefined; };
  const REVERB = first([[/./, 'Reverb', (n) => (n === 'Reverb Type' ? n : n.replace(/^Reverb /, ''))]]);
  const LAYER = first([
    [/^Receive Channel Group/, 'Layer'], [/^Receive /, 'Receive', strip(/^Receive /)], [/^Keyboard/, 'Keyboard range', strip(/^Keyboard /)], [/^Velocity (Range|Fade)/, 'Velocity range', strip(/^Velocity /)],
    [/ Time Offset$|Offset$|Vibrato/, 'Offsets', strip(/^Layer /)], [/Send Level$|Output/, 'Output', strip(/^Layer /)], [/./, 'Layer', strip(/^Layer /)],
  ]);
  const MATRIX = [/^Matrix Control (\d)/, (n) => `Matrix control ${n[15]}`, strip(/^Matrix Control \d /)];
  const OFFSETS = first([
    MATRIX, [/^LFO(\d)/, (n) => (n[3] === '1' ? 'LFO' : 'Modulation LFO'), strip(/^LFO\d /)], [/^Pitch Env/, 'Pitch offsets', strip(/^Pitch /)], [/Random Pitch/, 'Pitch offsets', strip(/^Layer /)], [/^TVF/, 'Filter offsets', strip(/^TVF /)], [/^TVA|^Bias/, 'Amplifier offsets', strip(/^TVA /)],
    [/^Layer (Legato|Portamento)/, 'Voice', strip(/^Layer /)], [/./, 'Partials', strip(/^Layer /)],
  ]);
  const knobOf = (n) => U.knobs.names[n[6] - 1]; // "Knob E1 Assign ID"
  const CARDS = {
    setup: first([[/^Live Set\d MFX/, 'Effects on', (n) => n.replace(/^Live Set1/, 'Upper').replace(/^Live Set2/, 'Lower')], [/Effect Switch$|^Reverb/, 'Effects on', strip(/^Registration /)], [/^Registration/, 'Registration'], [/^Rec|^Metronome/, 'Recorder'], [/./, 'USB audio']]),
    system: first([[/Scale Tune/, 'Scale tune', strip(/^Live Set Scale Tune (for )?/)], [/^Master|^Tone Remain/, 'Master'], [/^System Control|^System Clock/, 'Control'], [/./, 'MIDI']]),
    mastering: first([[/^USB Song/, 'Mastering of USB songs', strip(/^USB Song /)], [/./, 'Mastering']]),
    sreverb: REVERB, lreverb: REVERB, rreverb: REVERB,
    controller: first([[/^Transmit|^Local|^Remote/, 'MIDI'], [/^Keyboard|^Aftertouch/, 'Keyboard', strip(/^Keyboard /)], [/^(D-BEAM|Beam)/, 'D Beam', strip(/^(D-BEAM|Beam) /)], [/Pedal/, 'Pedals'], [/./, 'Keyboard']]),
    lcommon: first([[/^Voice Reserve/, 'Voice reserve', (n) => `Layer ${n.slice(-1)}`], [/^MFX\d Switch|^Reverb Switch/, 'Effects on'], [/^MFX|^Tone Control/, 'Control sources'], [/^Common/, 'Live set'], [/^Phrase/, 'Preview', (n) => (n === 'Phrase Number' ? 'Phrase' : n.replace(/^Phrase /, ''))], [/^Live Set Category Key/, 'Category keys', strip(/^Live Set Category /)], [/./, 'Live set', strip(/^Live Set /)]]),
    lmfx: first([[/./, 'MFX', (n) => (n === 'MFX Type' ? n : n.replace(/^MFX /, ''))]]),
    layer: (name, o) => (name === 'Layer Assign Sw' ? ['Layer', 'Layer Section Switch'] : LAYER(name, o)), upper: LAYER,
    offsets: (name, o) => { // the cards by the descriptor's names, the labels as the unit's page has them
      const [card, label] = OFFSETS(name, o), own = FW.OFFSET_NAMES[name];
      return [card, own ? own.replace(/^(Modulation LFO|LFO|FILTER|AMP|OSC Pitch) (?=.)/, '') : label];
    },
    modify: first([[/./, 'Modify']]), umodify: first([[/./, 'Modify']]),
    blender: first([[/./, 'Tone Blender', strip(/^Tone Blender Dest /)]]),
    lmore: first([[/^AutoHarmony/, 'Harmony', strip(/^Auto/)], [/./, 'Live set']]),
    rcommon: first([[/^Voice Reserve/, 'Voice reserve', (n) => ['Solo part', 'Percussion part'][n.slice(-1) - 1]], [/./, 'Registration', strip(/^Registration /)]]),
    rfx: (name, o) => (o === 0 ? ['Reverb', name] : o < 23 ? ['Rotary', name] : ['EQ', name]),
    part: first([[/^Tx/, 'Controllers', strip(/^Tx /)], [/./, 'Part', strip(/^Part /)]]),
    zone: first([[/^External Program Number$/, 'Zone', () => 'Program Change Sent'], [/./, 'Zone', strip(/^(External|Part) (?=.)/)]]),
    rcontrol: first([
      [/^Arpeggio/, 'Arpeggio', strip(/^Arpeggio /)], [/^Harmony/, 'Harmony', strip(/^Harmony /)], [/^(D-BEAM|Beam)/, 'D Beam', strip(/^(D-BEAM|Beam) (?=S|A)/)], [/^Control Pedal|^Switch S/, 'Pedals and switches'],
      [/Split|^Transpose|^Octave|^Panel/, 'Keyboard'],
      [/ Rainbow Switch Number$/, 'Tone buttons', (n) => n.split(' ')[0]], [/ Alternate Switch$/, 'Tone buttons', strip(/ Switch$/)], [/^Motion/, 'Motion', strip(/^Motion /)],
      [/^Knob E\d Assign ID$/, U.knobs.card, knobOf], [/^Knob E\d Assign Sub Number1$/, U.knobs.card, (n) => `${knobOf(n)} Part`], [/./, 'Not shown'],
    ]),
    ufx: (name, o) => (o < 7 ? ['Compressor', name.replace(/^Comp /, '')] : o < 19 ? ['EQ', name] : ['Delay', name.replace(/^Delay (?!Level)/, '')]),
    scommon: first([[/^Partial\d|^RING/, 'Partials'], [/^Portamento|^Mono|^Legato|^Unison|^Pitch Bend|^Octave/, 'Voice'], [/^Phrase/, 'Phrase', strip(/^Phrase /)], [/^Tone Category/, 'Tone', () => 'Category'], [/./, 'Tone', strip(/^Tone (?=Level)/)]]),
    partial: first([
      [/^Modulation LFO/, 'Modulation LFO', strip(/^Modulation LFO /)], [/^LFO/, 'LFO', strip(/^LFO /)], [/^OSC|^Wave|^Super Saw/, 'Oscillator', strip(/^OSC /)],
      [/^FILTER|^HPF|^Cutoff/, 'Filter', strip(/^FILTER /)], [/^AMP|^Level After/, 'Amplifier', strip(/^AMP /)],
    ]),
  };
  const { build, defaults: firstValues, writeParts, lay, nameFieldOf, cardOrder } = snBlocks({ sysex: MODEL, fw: FW, cards: CARDS, screenNames: !!U.setup });

  // ------------------------------------------------------------------ objects
  const target = { liveset: { n: 0 }, tone: { n: 0, chosen: false } }; // Upper or Lower; the place whose tone the page edits
  /** The three sound bytes of each place, as last read or sent. */
  const playing = PLACES.map(() => null);
  const PARTS = ['Upper', 'Lower', 'Solo', 'Percussion'], SKEYS = ['pu', 'pl', 'ps', 'pp'];
  const at = (base, s) => base + A(s);
  const BUILT = {
    registration: build([
      { fw: 'rcommon', key: 'c', address: REG, section: 'common' }, { fw: 'rfx', key: 'e', address: at(REG, '00 00 02 00'), section: 'fx' },
      ...range(4, (n) => ({ fw: 'part', key: `p${n}`, address: partAt(n), section: SKEYS[n] })),
      ...range(16, (n) => ({ fw: 'zone', key: `z${n.toString(16)}`, address: at(REG, '00 00 20 00') + n * BLOCK, section: 'zones', group: `Zone ${n + 1}` })),
      { fw: 'rcontrol', key: 'k', address: at(REG, '00 00 30 00'), section: 'common' },
      ...range(2, (n) => ({ fw: 'upper', key: `l${n}`, address: at(REG, '00 00 40 00') + n * BLOCK, section: SKEYS[2 + n] })),
      ...range(2, (n) => ({ fw: 'umodify', key: `m${n}`, address: at(REG, '00 00 50 00') + n * BLOCK, section: SKEYS[2 + n] })),
      ...range(2, (n) => ({ fw: 'ufx', key: `x${n}`, address: at(REG, '00 00 60 00') + n * BLOCK, section: SKEYS[2 + n] })), { fw: 'rreverb', key: 'r', address: at(REG, '00 00 70 00'), section: 'fx', fx: 'reverb' },
    ]),
    liveset: build([
      { fw: 'lcommon', key: 'c', address: LIVE[0], section: 'common' }, { fw: 'lmfx', key: 'x0', address: at(LIVE[0], '00 00 02 00'), section: 'x0', fx: 'mfx' }, { fw: 'lreverb', key: 'r', address: at(LIVE[0], '00 00 06 00'), section: 'reverb', fx: 'reverb' },
      ...range(3, (n) => ({ fw: 'lmfx', key: `x${n + 1}`, address: at(LIVE[0], '00 00 08 00') + 2 * n * BLOCK, section: `x${n + 1}`, fx: 'mfx' })),
      ...['layer', 'offsets', 'modify', 'blender'].flatMap((fw, k) => range(4, (n) => ({ fw, key: `${'lomb'[k]}${n}`, address: at(LIVE[0], `00 00 ${2 + k}0 00`) + n * BLOCK, section: `l${n}` }))),
      { fw: 'lmore', key: 'h', address: at(LIVE[0], '00 00 70 00'), section: 'common' },
    ], (a) => a - LIVE[0] + LIVE[target.liveset.n]),
    tone: build([
      { fw: 'scommon', key: 'c', address: PLACES[0].at, section: 'common' }, ...range(3, (n) => ({ fw: 'partial', key: `t${n}`, address: PLACES[0].at + (n + 1) * BLOCK, section: `t${n}` })),
    ], (a) => a - PLACES[0].at + PLACES[target.tone.n].at),
    system: build([
      { fw: 'setup', key: 's', address: SETUP, section: 'setup' }, { fw: 'system', key: 'y', address: SYSTEM, section: 'system' }, { fw: 'mastering', key: 'm', address: at(SYSTEM, '00 00 02 00'), section: 'mastering' },
      { fw: 'sreverb', key: 'r', address: at(SYSTEM, '00 00 04 00'), section: 'reverb', fx: 'reverb' }, { fw: 'controller', key: 'k', address: at(SYSTEM, '00 00 40 00'), section: 'controller' },
    ]),
  };
  const { registration: REGB, liveset: LIVEB, tone: TONEB, system: SYSB } = BUILT;
  const partOf = (built, key) => built.parts.find((p) => p.key === key);
  const named = (built, section, plain) => built.params.find((p) => p.section === section && p.plain === plain);

  /** After a new sound was chosen: what a page read of the old one is read again when the page is shown. */
  const forget = (ctx, keys) => { for (const k of keys) ctx?.loaded?.delete?.(k); };
  /** Three bytes MSB, LSB, program as a list of groups and a list of the sounds of the group; after(d, bytes, ctx): what the unit does with them. */
  function groupPicker(built, part, offset, labels, groups, after, help) {
    const o = part.offset + offset, all = [...new Set([...groups, ...(groups.includes(ACOUSTIC) ? ALL_TONES : [])])];
    const [m, l, pc] = [0, 1, 2].map((k) => built.params.find((p) => p.offset === o + k));
    const bytes = (d) => Array.from(d.slice(o, o + 3));
    const where = (d) => { const b = bytes(d), g = all.findIndex((x) => x.index(b) >= 0); return [g, g < 0 ? -1 : all[g].index(b)]; };
    const NONE = 999;
    const send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(part.address + offset)), bytes(d));
    const done = (d, _v, ctx) => { after?.(d, bytes(d), ctx); return null; };
    const common = { send, after: done, format: undefined, relayout: true, picker: true };
    Object.assign(m, common, {
      label: labels[0], min: 0, max: NONE, default: 0, bank: true, help,
      get: (d) => { const [g] = where(d); return g < 0 ? NONE : g; }, set: (d, v) => { if (all[v]) d.set(all[v].bytes(0), o); },
      dynamic: (d) => { const g = m.get(d); return { options: withNow(groups.map((x) => [all.indexOf(x), x.label]), g, () => (g === NONE ? `Bank ${d[o]}/${d[o + 1]}` : all[g].label)) }; },
    });
    Object.assign(pc, common, {
      label: labels[1], min: 0, max: NONE, default: 0, program: true, help: undefined,
      get: (d) => { const [g, i] = where(d); return g < 0 ? NONE : i; }, set: (d, v) => { const [g] = where(d); if (all[g] && v < all[g].count) d.set(all[g].bytes(v), o); },
      dynamic: (d, ctx) => { const [g] = where(d); return { options: g < 0 ? [[NONE, `Program ${d[o + 2] + 1}`]] : range(all[g].count, (i) => [i, all[g].text(i, ctx)]) }; },
    });
    built.params.splice(built.params.indexOf(l), 1);
    return { at: o, address: part.address + offset, bytes };
  }

  const LAYERS = range(4, (n) => ({ layer: partOf(LIVEB, `l${n}`), offsets: partOf(LIVEB, `o${n}`), modify: partOf(LIVEB, `m${n}`) }));
  const RPART = range(4, (n) => partOf(REGB, `p${n}`));
  const OFFSETS_FIRST = firstValues(LIVEB).slice(LAYERS[0].offsets.offset, LAYERS[0].offsets.offset + LAYERS[0].offsets.size);
  const setModify = (d, part, b) => { const percussion = part === partOf(REGB, 'm1'); d.set([modifyKind(b, percussion), ...modifyFirst(b, percussion)], part.offset); };
  const LOADS = 'A new tone starts from its stored settings: what was edited in the old one and not stored on the unit is lost.';
  const layerTone = LAYERS.map((x, n) => groupPicker(LIVEB, x.layer, LAYER_TONE, ['Tone Bank', 'Tone'], TONE_GROUPS, (d, b, ctx) => {
    d.set(OFFSETS_FIRST, x.offsets.offset); setModify(d, x.modify, b);
    const i = 4 * target.liveset.n + n;
    playing[i] = b; if (target.tone.n === i) forget(ctx, ['tone']);
  }, LOADS));
  const LIVE_HELP = 'Loads the live set with its tones. Edits that are not stored on the unit are lost.';
  const partSound = RPART.map((part, n) => groupPicker(REGB, part, PART_SOUND, n < 2 ? ['Live Set Bank', 'Live Set'] : ['Tone Bank', 'Tone'], n < 2 ? LIVE_GROUPS : n === 2 ? TONE_GROUPS : [KITS, PERCUSSION, ACOUSTIC, ...TONE_GROUPS.slice(1)], (d, b, ctx) => {
    if (n < 2) { for (let k = 0; k < 4; k++) playing[4 * n + k] = null; if (target.liveset.n === n) forget(ctx, ['liveset']); forget(ctx, ['tone']); return; }
    setModify(d, partOf(REGB, `m${n - 2}`), b);
    if (n === 2) { playing[8] = b; if (target.tone.n === 8) forget(ctx, ['tone']); }
  }, n < 2 ? LIVE_HELP : LOADS));
  const REG_AT = groupPicker(SYSB, SYSB.parts[0], 0, ['Registration Bank', 'Registration'], REG_GROUPS, (_d, _b, ctx) => { playing.fill(null); forget(ctx, KINDS); }, 'Loads the registration with its live sets and tones. Edits that are not stored on the unit are lost.');

  // what the fw rows cannot say by themselves
  const TONE_WORD = 'TONE';
  const GAIN = listText(FW.BLOCKS.mastering.find((r) => r[2] === 'Low Gain')[7]), NOTES = listText(FW.BLOCKS.ufx.find((r) => r[2] === 'Delay Left (note)')[7]);
  const ZONE_PAN = listText(FW.BLOCKS.zone.find((r) => r[2] === 'External Pan')[7]);
  const NOT_SENT = '---'; // so the OS's page of the zones shows 128, and its MIDI OUT stays silent
  const orNone = (f = String) => (v) => (v === 128 ? NOT_SENT : f(v));
  const DOC = [ // [block, name, text of a value, as a list]
    [/^(layer|upper)$/, /Pitch Bend Range$/, (v) => (v === 25 ? TONE_WORD : String(v))], [/^(layer|upper)$/, /Portamento Time$/, (v) => (v === 128 ? TONE_WORD : String(v))],
    [/^offsets$/, /^LFO\d Rate$|Delay Time$/, (v) => (v === 150 ? TONE_WORD : v < 128 ? String(v) : NOTES[v - 128])], [/^offsets$/, /Velocity Curve$/, (v) => (v === 8 ? TONE_WORD : v ? String(v) : 'FIXED'), true],
    [/^offsets$/, /^Bias Level$/, (v) => (v === 11 ? TONE_WORD : v > 0 ? `+${10 * v}` : String(10 * v))], [/^offsets$/, /^LFO\d \w+ Depth Offset$/, (v) => (v === -64 ? 'OFF' : v > 0 ? `+${v}` : String(v))],
    [/^(rcontrol|controller)$/, /Keyboard Velocity$/, (v) => (v ? String(v) : 'REAL')],
    [/^system$/, /Control Channel$/, (v) => (v === 16 ? 'OFF' : String(v + 1)), true], // the OS's text counts from 0
    [/./, /Keyboard Range (Lower|Upper)$|Split ?Point$/, noteName], [/^rfx$/, /^(Low|Mid1|Mid2|High) Gain$/, (v) => GAIN[v]],
    [/^zone$/, /^External (Bank Select MSB|Level)$/, orNone()], [/^zone$/, /^External Pan$/, orNone((v) => ZONE_PAN[v])], [/^zone$/, /^External Program Number$/, orNone((v) => String(v + 1)), true],
    [/^partial$/, /^FILTER Mode$/, (v) => ['BYPASS', 'LPF1', 'HPF', 'BPF', 'PKG', 'LPF2', 'LPF3', 'LPF4'][v], true], // the OS's parameter text says LPF_J, LPF_M, LPF_P
    [/^(partial|offsets)$/, /^(FILTER Cutoff|AMP Level) Keyfollow$|^TVF Cutoff Keyfollow Offset$/, (v) => (v > 0 ? `+${10 * v}` : String(10 * v))], // the unit's screen counts in tens
    [/^(layer|upper)$/, /Curve Type$/, (v) => (v ? String(v) : 'OFF'), true], [/^layer$/, /Output Assign$/, (v) => ['MFX', 'L+R'][v], true],
  ];
  const AS_LIST = [[/./, /Source$|Output Assign$|Assign$|Destination \d$/]];
  // kept as they are: no code of the OS reads them, or they follow from another setting (the proof for each: docs/devices/roland-jupiter80.md, roland-jupiter50.md)
  const HIDDEN = [...(U.hidden ?? []), [/^rcontrol$/, /^Rainbow Switch \d|^Knob E\d Assign (Group|Sub Number[23])$|^Motion (Switch|Knob|Mute)|^V-Link/], [/^(u?modify)$/, /^Tone Modify Type/], [/^lcommon$/, /Channel Group$/], [/^controller$/, /reserve/]];
  const PART_BITS = ['UPPER', 'LOWER', 'SOLO', 'PERC'], partMask = (v) => PART_BITS.filter((_s, i) => v & (1 << i)).join(' & ') || 'None';
  const KNOB_LIST = (k) => [[0, `First setting: ${FW.KNOBS[FW.KNOB_FIRST[k][0] - 1]}, ${partMask(FW.KNOB_FIRST[k][1])}`], ...FW.KNOBS.map((s, i) => [i + 1, s])];
  const BUTTON_HELP = 'The tone button of this registration. With ALTERNATE off the unit finds the button by the category of the tone, unless OTHER is stored.';
  /** What the screens of the OS add to a row: lists and help. */
  const SCREEN = [ // [block, name, (name) => list or null, help]
    [/^rcontrol$/, /^(Upper|Lower|Solo) Rainbow Switch Number$/, (n) => FW.BUTTONS[n.split(' ')[0].toLowerCase()].map((s, i) => [i, s]), BUTTON_HELP],
    [/^rcontrol$/, /^(Upper|Lower|Solo) Alternate Switch$/, null, 'The ALTERNATE button: each tone button holds a second tone.'],
    [/^rcontrol$/, /^Knob E\d Assign ID$/, (n) => KNOB_LIST(Number(n[6]) - 1), 'What the knob changes.'],
    [/^rcontrol$/, /^Knob E\d Assign Sub Number1$/, () => U.knobs.parts.map((v) => [v, partMask(v)]), 'The parts the knob changes. Not used while the knob has its first setting.', partMask],
    [/^rcontrol$/, /^Arpeggio Style$/, () => FW.ARP_STYLES.map((s, i) => [i, s]), undefined],
    [/^rcontrol$/, /^Motion (Number|Key Trigger)$/, null, 'Only a service screen of the OS uses it.'],
    [/^rcontrol$/, /^Motion (Tempo|Measure) Coef$/, (n) => FW.MOTION[n.split(' ')[1].toLowerCase()].map((s, i) => [i, `x${s}`]), 'Only a service screen of the OS uses it.'],
    [/^lcommon$/, /^Live Set Category$/, () => FW.CATEGORIES.map((s, i) => [i, s]), undefined],
    [/^lcommon$/, /^Live Set Category Key/, null, 'The OS has a name and a number for it, but no use was found.'],
    [/^lcommon$/, /^Phrase Number$/, () => FW.PHRASES.map((s, i) => [i, i ? `${num(i)} ${s}` : s]), 'The phrase of the preview.'],
    [/^scommon$/, /^Phrase Number$/, null, 'The screen of the unit has no names for it.'],
  ];
  const TONE_CATEGORIES = FW.CATEGORIES.slice(0, 48).map((s, i) => [i, s]); // the last three (Stack, Zone, Distorted) are for live sets: the unit's tone page has no text for them
  for (const built of Object.values(BUILT)) {
    for (const p of [...built.params]) {
      if ((p.min >= p.max && p.kind !== 'char' && p.fxSlot === undefined) || HIDDEN.some(([b, n]) => b.test(p.block) && n.test(p.plain))) {
        built.params.splice(built.params.indexOf(p), 1); built.fixed.push([p.offset, p.nibbles || 1, p.default + (p.bias || 0)]);
      }
    }
    for (const p of built.params) {
      const add = SCREEN.find(([x, n]) => x.test(p.block) && n.test(p.plain));
      if (add) {
        p.help = add[3];
        const list = add[2]?.(p.plain), other = add[4];
        if (list) Object.assign(p, { options: list, format: undefined, dynamic: (d) => ({ options: withNow(list, p.read(d), other && (() => other(p.read(d)))) }) });
      }
      if (p.plain === 'External Program Number') p.help = `The program change this zone sends to the unit on MIDI OUT. It picks no sound of the ${N}. ---: not sent.`;
      if (/^External (Bank Select MSB|Level|Pan)$/.test(p.plain)) p.help = '---: not sent.';
      if (p.plain === 'Tone Category') Object.assign(p, { options: TONE_CATEGORIES, format: undefined, dynamic: (d) => ({ options: withNow(TONE_CATEGORIES, p.read(d), (v) => FW.CATEGORIES[v] ?? String(v)) }) });
      if (/Velocity Range Upper$/.test(p.plain)) p.min = 1; // as on the unit's screen: a stored 0 shows there as 1
      if (AS_LIST.some(([b, n]) => b.test(p.block) && n.test(p.plain)) && !p.options && !p.fx) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, p.format ? p.format(p.min + i) : String(p.min + i)]), format: undefined });
      const doc = DOC.find(([b, n]) => b.test(p.block) && n.test(p.plain));
      if (doc) { if (doc[3]) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, doc[2](p.min + i)]), format: undefined }); else Object.assign(p, { format: doc[2], options: undefined }); }
      if (p.block === 'offsets' && p.options?.some(([, s]) => /^\(.*\)$|^---$/.test(s))) { // the unit's page has no such choices
        const all = p.options, list = all.filter(([, s]) => !/^\(.*\)$|^---$/.test(s));
        Object.assign(p, { options: list, dynamic: (d) => ({ options: withNow(list, p.read(d), (v) => all.find(([x]) => x === v)?.[1] ?? String(v)) }) });
      }
      if (p.options?.some(([, s]) => s === 'CC01')) { // the controllers with the names of the unit's screens; S1 and S2 take only some of them
        const all = p.options.map(([v, s]) => [v, s, FW.CONTROLLERS[/^CC(\d+)$/.exec(s)?.[1] | 0]]).map(([v, s, n]) => [v, n ? `${s} ${n}` : s, s]);
        const text = (v) => all.find(([x]) => x === v)?.[1] ?? String(v);
        p.options = all.filter(([v, , s]) => !(v && s === 'OFF') && (!/^Switch S\d Assign$/.test(p.plain) || FW.S_BUTTON.includes(s))).map(([v, s]) => [v, s]);
        if (p.options.length < all.length) { const list = p.options; p.dynamic = (d) => ({ options: withNow(list, p.read(d), text) }); }
      }
    }
  }
  { // the variations of a preset style; how many a USER style has only the unit knows
    const [bank, style, variation] = ['Bank', 'Style', 'Variation'].map((x) => named(REGB, 'common', `Arpeggio ${x}`)), text = (v) => String(v + 1);
    for (const p of [bank, style]) p.relayout = true;
    Object.assign(variation, {
      format: text, help: 'A USER style can have fewer: the unit then shows its last one.',
      dynamic: (d) => (bank.read(d) ? {} : { options: withNow(range(FW.ARP_VARIATIONS[style.read(d)] ?? 1, (i) => [i, text(i)]), variation.read(d), text), help: undefined }),
    });
  }
  // the Modify Parameters are what the tone of the layer or part makes of them
  for (const [built, list, of] of [[LIVEB, LAYERS.map((x) => x.modify), (n) => layerTone[n]], [REGB, [0, 1].map((n) => partOf(REGB, `m${n}`)), (n) => partSound[2 + n]]]) list.forEach((part, n) => {
    for (const p of built.params.filter((x) => x.offset > part.offset && x.offset < part.offset + part.size)) {
      const k = p.offset - part.offset - 1;
      p.dynamic = (d) => { const s = modifyShape(of(n).bytes(d), k, built === REGB && n === 1); return s ? { ...s, ...(s.options ? { options: withNow(s.options, d[p.offset]) } : {}) } : { hidden: true }; };
    }
  });
  const SYNTH_PCM = [[0, 'OFF'], ...FW.WAVE_ORDER.map((v, i) => [v, `${num(i + 1)} ${FW.WAVES[v - 1]}`])]; // numbered as on the unit's screen
  for (const p of TONEB.params) if (p.plain === 'Wave Number') Object.assign(p, { max: FW.WAVES.length, format: undefined, options: SYNTH_PCM, dynamic: (d) => ({ options: withNow(SYNTH_PCM, p.read(d)) }), help: 'Plays when the oscillator wave is PCM.' });

  // ------------------------------------------------------------------ scale tune
  // a scale tune type other than CUSTOM sets the twelve notes, in the editor as in the OS (which does it when the type or the key arrives)
  const scaleNotes = (type, key) => {
    const base = FW.SCALES[type - 1], turned = base.map((_v, i) => base[(i + 12 - key) % 12]);
    return type === 8 ? turned : turned.map((v) => v - turned[9]); // ARABIC turns only; the others keep A where it is
  };
  const TUNE = partOf(SYSB, 'y').offset + 10; // type, key, twelve notes
  {
    const [type, key] = ['Type', 'Key'].map((x) => named(SYSB, 'system', `Live Set Scale Tune ${x}`));
    const after = (d) => { if (d[TUNE]) scaleNotes(d[TUNE], d[TUNE + 1]).forEach((v, i) => { d[TUNE + 2 + i] = v + 64; }); };
    for (const p of [type, key]) Object.assign(p, { after, relayout: true });
    type.help = 'A type other than CUSTOM sets the twelve notes.';
    for (const p of SYSB.params.filter((x) => /^Live Set Scale Tune for/.test(x.plain))) Object.assign(p, { dynamic: (d) => (d[TUNE] ? { readOnly: true } : {}), help: 'Set the type to CUSTOM to change the notes.' });
  }

  const FIRST_ON = ['Partial1 Switch', 'Partial1 Select'].map((l) => named(TONEB, 'common', l));
  const defaults = (built) => {
    const d = firstValues(built);
    if (built === TONEB) for (const p of FIRST_ON) d[p.offset] = 1; // as in the unit's own INIT SYNTH: the first partial sounds
    if (built === LIVEB) { // INIT LIVESET: the first layer on
      LAYERS.forEach((x, n) => { d.set(FW.INSTRUMENTS[0].slice(0, 3), layerTone[n].at); setModify(d, x.modify, layerTone[n].bytes(d)); });
      d[LAYERS[0].layer.offset + 1] = 1;
    }
    if (built === REGB) {
      [[84, 0, 0], [84, 0, 0], FW.INSTRUMENTS[0].slice(0, 3), [86, 65, 0]].forEach((b, n) => { d.set(b, partSound[n].at); if (n > 1) setModify(d, partOf(REGB, `m${n - 2}`), b); });
      d[RPART[0].offset] = 1;
    }
    if (built === SYSB) d.set([83, 0, 0], REG_AT.at);
    return d;
  };

  // ------------------------------------------------------------------ envelopes
  const adsrOf = (pre) => (ps) => {
    const k = ['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time'].map((l) => ps.find((p) => p.label === `${pre}${l}`)?.key);
    return k.some((x) => !x) ? false : { keys: { attack: k[0], decay: k[1], sustain: k[2], release: k[3] } };
  };
  const SYNTH_ENV = { Filter: { envelope: adsrOf('Env ') }, Amplifier: { envelope: adsrOf('Env ') } };

  // ------------------------------------------------------------------ reading and writing
  const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
  /** Block by block, each by its own address and size. */
  async function fetchParts(api, built) {
    const out = defaults(built);
    for (const part of built.parts) out.set(await read(api, built.rebase(part.address), part.size), part.offset);
    return out;
  }
  /** Keep what a whole object just read says about the tones that play. */
  function learn(kind, d) {
    if (kind === 'liveset') layerTone.forEach((x, n) => { playing[4 * target.liveset.n + n] = x.bytes(d); });
    if (kind === 'registration') playing[8] = partSound[2].bytes(d);
    return d;
  }
  const isUserAddress = (a) => storedKind(a) !== null;
  /** The object an address belongs to and where that object starts. */
  function place(a) {
    if (a >= SETUP && a < SETUP + BLOCK) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
    if (a >= SYSTEM && a < SYSTEM + A('00 00 41 00') && SYSB.parts.some((p) => a >= p.address && a < p.address + p.size)) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
    if (a >= REG && a < REG + AREA) return { object: 'registration', base: REG, key: 'reg', label: 'Registration' };
    const s = LIVE.findIndex((x) => a >= x && a < x + AREA);
    if (s >= 0) return { object: 'liveset', base: LIVE[s], key: `live${s}`, label: `Live set of ${PARTS[s]}` };
    const n = PLACES.findIndex((x) => a >= x.at && a < x.at + 4 * BLOCK);
    if (n >= 0) return { object: 'tone', base: PLACES[n].at, key: `tone${n}`, label: `${PLACES[n].label}: tone` };
    const k = storedKind(a);
    if (!k) return null;
    const i = Math.floor((a - STORED[k].at) / AREA);
    return { object: k, base: userAt(k, i), key: `u${k}${i}`, user: true, label: `Stored ${WORD[k]} ${num(i + 1, width(k))}` };
  }
  const nameOf = (kind) => (d) => readText(d, 0, NAME_LENGTH[kind]);
  const fromSyx = (built, kind) => (msgs) => {
    const d = defaults(built);
    let base = null;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      const w = p?.ok && place(addrToInt(p.addr));
      if (w && w.object === kind && (base === null || w.base === base) && lay(built, d, m, w.base)) base = w.base; // the first one of a whole dump
    }
    return base === null ? null : d;
  };
  const HELD = { at: SETUP, n: 3 }; // the registration of the setup block loads when it arrives. Alone only
  const isMine = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && MODEL.every((x, i) => m[3 + i] === x);
  const addressOf = (m) => addrToInt(Array.from(m.slice(CMD + 1, CMD + 5)));
  /** Why a message of a file must not go to the unit, or null. */
  function skipOnSend(m) {
    const raw = Uint8Array.from(m);
    if (!isMine(raw)) return null;
    if (isDamaged(raw, MODEL)) return DAMAGED;
    const a = addressOf(raw);
    if (raw[CMD] === 0x12) {
      if (a === addrToInt(MODE_AT)) return `a message that makes the ${N} write its whole user memory`;
      if (isUserAddress(a) && !STORE.fits(a, parseDt1(raw, MODEL)?.data.length ?? 0)) return 'a stored sound address this editor does not know';
      if (!place(a)) return 'an address this editor does not write to';
    }
    if (raw[CMD] === 0x11 && !place(a) && !Object.values(LIST).includes(a)) return 'a request outside the memory this editor knows';
    return null;
  }
  /** A DT1 without the bytes that load a registration, unless it holds nothing else. */
  function withoutSelects(raw) {
    const p = isMine(raw) && raw[CMD] === 0x12 ? parseDt1(Uint8Array.from(raw), MODEL) : null;
    if (!p?.ok) return [raw];
    const a = addrToInt(p.addr), data = Array.from(p.data), from = HELD.at + HELD.n;
    if (a >= from || a < HELD.at || a + data.length <= from) return [raw];
    return [dt1(MODEL, raw[2], intToAddr(from), data.slice(from - a))];
  }

  // ------------------------------------------------------------------ names, asked by special requests
  /** An RQ1 whose size bytes say which bank and how many. */
  const listRequest = (dev, a, bytes) => { const d = [...intToAddr(a), ...bytes]; return [0xf0, 0x41, dev, ...MODEL, 0x11, ...d, (128 - (d.reduce((x, y) => x + y, 0) & 127)) & 127, 0xf7]; };
  /** The names of a bank from number i on: [[i, name]], at most 64. The unit answers one message for each name and no end mark,
   *  about 24 ms apart: it reads each stored sound. Half of what it takes at once, so that another request does not wait long. */
  async function askNames(api, kind, b, i, count = 32) {
    const from = LIST[kind], out = [], n = Math.min(count, b.count - i);
    const take = (raw) => {
      const p = parseDt1(raw, MODEL);
      if (!p?.ok || addrToInt(p.addr) !== from) return false;
      if (p.data[0] === b.msb && p.data[1] === b.lsb) out.push([p.data[2], String.fromCharCode(...p.data.slice(3, 3 + NAME_LENGTH[kind])).trimEnd()]);
      return true;
    };
    await api.g.client.request(Uint8Array.from(listRequest(api.ctx.deviceId, from, [b.msb, b.lsb, i, n])), { collect: (m, r) => take(r ?? m.raw), complete: () => out.length >= n, quiet: 800, resolveOnQuiet: true, timeout: 2500 });
    return out;
  }
  async function scanNames(api, kind, bank, onName, stop) {
    const b = BANKS[kind][bank];
    for (let i = 0; i < b.count && !stop?.(); i += 32) for (const [k, name] of await askNames(api, kind, b, i)) onName(k, name);
  }
  const unread = (ctx) => ['registration', 'liveset', 'tone'].flatMap((kind) => BANKS[kind].map((b, bank) => [kind, bank, b]).filter(([, bank, b]) => !ctx.names?.[kind]?.has(`${bank}:${b.count - 1}`)));

  // ------------------------------------------------------------------ selecting
  /** The address a sound of this kind is chosen at: [address, object, offset in it]. */
  function selectAt(kind) {
    if (kind === 'registration') return [REG_AT.address, 'system', REG_AT.at];
    if (kind === 'liveset') return [partSound[target.liveset.n].address, 'registration', partSound[target.liveset.n].at];
    const x = PLACES[target.tone.n];
    return x.set === null ? [partSound[2].address, 'registration', partSound[2].at] : [layerAt(x.set, x.layer) + LAYER_TONE, x.set === target.liveset.n ? 'liveset' : null, layerTone[x.layer].at];
  }
  function selectMsgs(ctx, kind, b, i) {
    const bytes = [b.msb, b.lsb, i], [a, object, o] = selectAt(kind);
    if (object && ctx?.loaded?.has(object)) {
      ctx.data[object].set(bytes, o);
      if (kind === 'tone') { const x = PLACES[target.tone.n]; if (x.set === null) setModify(ctx.data[object], partOf(REGB, 'm0'), bytes); else { ctx.data[object].set(OFFSETS_FIRST, LAYERS[x.layer].offsets.offset); setModify(ctx.data[object], LAYERS[x.layer].modify, bytes); } }
    }
    if (kind === 'registration') playing.fill(null);
    if (kind === 'liveset') for (let k = 0; k < 4; k++) playing[4 * target.liveset.n + k] = null;
    if (kind === 'tone') playing[target.tone.n] = bytes;
    return [dt1(MODEL, ctx.deviceId, intToAddr(a), bytes)];
  }
  async function selectSound(api, kind, b, i) {
    api.send(selectMsgs(api.ctx, kind, b, i));
    forget(api.ctx, kind === 'registration' ? KINDS : kind === 'liveset' ? ['tone'] : []);
    const length = NAME_LENGTH[kind], name = readText(await read(api, userAt(kind, b.user + i), length), 0, length);
    const t0 = Date.now(), where = BUILT[kind].rebase(BUILT[kind].parts[0].address);
    for (;;) { // the sound is there when it answers with its name
      await sleep(api.g?.demo ? 0 : 150);
      const n = await read(api, where, length, { timeout: 600, retries: 0 }).then((d) => readText(d, 0, length)).catch(() => null);
      if (n !== null && n.trimEnd() === name.trimEnd()) return n;
      if (api.g?.demo || Date.now() - t0 > 4000) { if (n) return n; throw new Error(`The ${N} did not load ${WORD[kind]} ${slotNumber(kind, b, i)}.`); }
    }
  }
  /** The place whose tone the page edits plays an SN synth tone; until one is chosen on the page, the first one that does is taken. */
  async function findPlace(api) {
    const t = target.tone, order = [t.n, ...(t.chosen ? [] : PLACES.map((_x, n) => n).filter((n) => n !== t.n))];
    for (const n of order) {
      const x = PLACES[n];
      playing[n] = Array.from(await read(api, x.set === null ? partSound[2].address : layerAt(x.set, x.layer) + LAYER_TONE, 3));
      if (isSynth(playing[n])) { t.n = n; return; }
    }
    throw new Error(t.chosen ? `${PLACES[t.n].label} does not play an SN synth tone. Choose another layer, or a tone in the list.` : 'No layer plays an SN synth tone. Choose one on the Live set page, or in the list of tones.');
  }
  const KEEP = `To keep it, store it on the ${N}, or use Store in the list of stored sounds: it asks first and tells the risk.`;
  /** Where a message may be cut: not inside a value. */
  const blocksOf = Object.fromEntries(KINDS.map((kind) => [kind, BUILT[kind].parts.map((p) => {
    const inside = new Set(FW.BLOCKS[p.fw].flatMap(([o, n]) => range(Math.max(0, n - 1), (i) => o + 1 + i)));
    return { at: p.address - BUILT[kind].parts[0].address, size: p.size, from: p.offset, starts: new Set(range(p.size, (i) => i).filter((i) => !inside.has(i))) };
  })]));
  const STORE = jupiterStore({ N, MODEL, os: U.os, ...U.store, isUser: isUserAddress, place, blocks: (kind) => blocksOf[kind], nameLength: (kind) => NAME_LENGTH[kind], nameOf: (kind, d) => nameOf(kind)(d) });
  const slotsOf = (kind, label) => ({
    label,
    banks: () => BANKS[kind].map((b, i) => [i, b.label]),
    count: (bank) => BANKS[kind][bank].count,
    slotLabel: (bank, i) => slotNumber(kind, BANKS[kind][bank], i),
    name: nameOf(kind),
    recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
    play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
    fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], i); return learn(kind, await fetchParts(api, BUILT[kind])); },
    scanBank: (api, bank, onName, stop) => scanNames(api, kind, bank, onName, stop),
    writable: () => true,
    store: (bank, i, ctx, d) => STORE.slotMsgs(writeParts(BUILT[kind], d, ctx.deviceId, userAt(kind, BANKS[kind][bank].user + i))),
    storeQuestion: (bank, i) => `Store in ${WORD[kind]} ${slotNumber(kind, BANKS[kind][bank], i)}? The next question tells the risk.`,
    autoNames: BANKS[kind].map((_b, i) => i),
    note: `Play selects the ${{ registration: 'registration', liveset: 'live set for the part chosen above', tone: 'tone for the layer chosen above' }[kind]}; Edit also reads it. ${KEEP}`,
  });

  // ------------------------------------------------------------------ simulator (demo mode, tests)
  function simulate() {
    let userWrites = 0, open = false, saves = 0;
    const rowsOf = Object.fromEntries(Object.entries(FW.BLOCKS).map(([k, rows]) => [k, rows.filter((r) => r[1] > 1)]));
    const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
    const withName = (d, kind, name) => { for (let i = 0; i < NAME_LENGTH[kind]; i++) d[i] = name.charCodeAt(i) || 32; return d; };
    const stored = new Map();
    const storedData = (kind, i) => { const k = `${kind}${i}`; if (!stored.has(k)) stored.set(k, withName(Uint8Array.from(D[kind]), kind, { registration: 'INIT REGIST', liveset: 'INIT LIVESET', tone: 'INIT SYNTH' }[kind])); return stored.get(k); };
    { // our own set-up: the first registration plays two live sets, each with a tone of each kind
      const r = withName(storedData('registration', 0), 'registration', 'Demo Regist');
      r.set([84, 0, 1], partSound[1].at); r[RPART[1].offset] = 1;
      range(2, (s) => { const l = withName(storedData('liveset', s), 'liveset', `Demo Live Set ${s + 1}`); l.set([93, 0, s], layerTone[0].at); setModify(l, LAYERS[0].modify, [93, 0, s]); withName(storedData('tone', s), 'tone', `Demo Synth ${s + 1}`); return l; });
    }
    const system = Uint8Array.from(D.system);
    let reg, live = [], tones = [];
    const loadTone = (n, b) => { tones[n] = isSynth(b) ? Uint8Array.from(storedData('tone', 128 * b[1] + b[2])) : null; };
    const loadLive = (s) => { const b = partSound[s].bytes(reg); if (b[0] !== 84 || b[1] >= 20) return; live[s] = Uint8Array.from(storedData('liveset', 128 * b[1] + b[2])); layerTone.forEach((x, n) => loadTone(4 * s + n, x.bytes(live[s]))); };
    const loadReg = () => { const b = REG_AT.bytes(system); if (b[0] !== 83 || b[1] > 1) return; reg = Uint8Array.from(storedData('registration', 128 * b[1] + b[2])); loadLive(0); loadLive(1); loadTone(8, partSound[2].bytes(reg)); };
    loadReg();
    /** Every block that starts below `to` and ends after `from`: [address, part, data, stored, live set or layer number]. */
    function blocks(from, to) {
      const out = [];
      const add = (built, base, d, extra = {}) => { const zero = built.parts[0].address; for (const p of built.parts) { const a = base + p.address - zero; if (a < to && a + p.size > from) out.push({ a, p, d: d(), ...extra }); } };
      if (from < LIVE[0]) add(SYSB, SETUP, () => system);
      if (from < STORED.liveset.at) { live.forEach((d, s) => add(LIVEB, LIVE[s], () => d, { set: s })); tones.forEach((d, n) => { if (d) add(TONEB, PLACES[n].at, () => d); }); add(REGB, REG, () => reg); }
      for (const [kind, s] of Object.entries(STORED)) for (let i = Math.max(0, Math.floor((from - s.at) / AREA)); i < s.count && userAt(kind, i) < to; i++) add(BUILT[kind], userAt(kind, i), () => storedData(kind, i), { user: true });
      return out.sort((x, y) => x.a - y.a);
    }
    const listed = (kind, [msb, lsb, pc, count]) => {
      const out = [];
      if (msb === MSB[kind] && lsb < BANKS[kind].length) for (let i = pc; i < Math.min(128, pc + count); i++) out.push(dt1(MODEL, 0x10, intToAddr(LIST[kind]), [msb, lsb, i, ...storedData(kind, 128 * lsb + i).slice(0, NAME_LENGTH[kind])]));
      return out;
    };
    function write(a, data) {
      const hits = [];
      for (const { a: from0, p, d, user, set } of blocks(a, a + data.length)) {
        if (user) { userWrites++; if (!open) continue; } // the OS ignores it outside its librarian mode
        const from = Math.max(0, a - from0), to = Math.min(p.size, a + data.length - from0);
        const cut = rowsOf[p.fw].filter(([o, n]) => (o < from && o + n > from) || (o < to && o + n > to));
        const got = (o, n = 1) => from < o + n && to > o;
        // a tone of a layer resets the offsets and Modify Parameters before the rest of the block is laid
        const put = () => { for (let i = from; i < to; i++) if (!cut.some(([o, n]) => i >= o && i < o + n)) d[p.offset + i] = data[from0 + i - a]; }; // a value is taken whole or not at all
        put();
        if (!user) hits.push([p, d, got, set]);
      }
      for (const [p, d, got, set] of hits) {
        if (p.fw === 'setup' && got(0, 3)) loadReg();
        if (p.fw === 'system') { if (got(10, 2)) { if (d[TUNE]) scaleNotes(d[TUNE], d[TUNE + 1]).forEach((v, i) => { d[TUNE + 2 + i] = v + 64; }); } else if (got(12, 12)) d[TUNE] = 0; }
        if (p.fw === 'part' && got(PART_SOUND, 3)) { const n = RPART.indexOf(p), b = partSound[n].bytes(reg); if (n < 2) loadLive(n); else { setModify(reg, partOf(REGB, `m${n - 2}`), b); if (n === 2) loadTone(8, b); } }
        if (p.fw === 'layer' && got(LAYER_TONE, 3)) { const n = LAYERS.findIndex((x) => x.layer === p), b = layerTone[n].bytes(d); d.set(OFFSETS_FIRST, LAYERS[n].offsets.offset); setModify(d, LAYERS[n].modify, b); loadTone(4 * set + n, b); }
      }
    }
    return {
      userWrites: () => userWrites, saves: () => saves, isOpen: () => open, hasTone: (n) => !!tones[n],
      handle(raw) {
        const d = Array.from(raw);
        if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 || (d[0] & 0xe0) === 0x80 ? [] : null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return d[2] === 0x10 || d[2] === 0x7f ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, U.family, 0x02, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0xf7]] : [];
        if (!isMine(d)) return null;
        if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
        if (d[CMD] === 0x12) {
          const p = parseDt1(Uint8Array.from(d), MODEL);
          if (p?.ok && addrToInt(p.addr) === addrToInt(MODE_AT)) { if (p.data[0] === SAVE && open) saves++; open = p.data[0] === OPEN; } else if (p?.ok) write(addrToInt(p.addr), Array.from(p.data));
          return [];
        }
        if (d[CMD] !== 0x11) return [];
        const a = addressOf(d), sizeBytes = d.slice(HEAD, HEAD + 4), kind = KINDS.find((k) => LIST[k] === a);
        if (kind) return listed(kind, sizeBytes);
        const to = a + addrToInt(sizeBytes), out = [];
        for (const { a: from0, p, d: data } of blocks(a, to)) {
          let from = Math.max(0, a - from0), end = Math.min(p.size, to - from0);
          for (const [o, n] of rowsOf[p.fw]) if (o < from && o + n > from) from = o + n;
          for (const [o, n] of rowsOf[p.fw]) if (o < end && o + n > end) end = o; // a value of several bytes is sent whole or not at all
          if (end > from) out.push(dt1(MODEL, 0x10, intToAddr(from0 + from), Array.from(data.slice(p.offset + from, p.offset + end))));
        }
        return out;
      },
    };
  }

  function describe(raw) {
    if (!isMine(raw)) return null;
    const a = addressOf(raw), names = KINDS.find((k) => LIST[k] === a);
    if (raw[CMD] === 0x11) return names ? `${N} request for the names of bank ${raw[HEAD]} / ${raw[HEAD + 1]}` : `${N} RQ1 ${hex4(a)} size ${addrToInt(Array.from(raw.slice(HEAD, HEAD + 4)))}`;
    const p = parseDt1(raw, MODEL);
    if (!p) return null;
    const what = a === addrToInt(MODE_AT) ? ['open the librarian mode', 'save the user memory', 'close the librarian mode'][p.data[0]] : names ? 'a name of a bank' : place(a)?.label;
    return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${what ? `: ${what}` : ''}${p.ok ? '' : ' checksum error'}`;
  }
  /** A SysEx file split into the memories it holds (Branch Library). */
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null;
      const w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      const it = items.get(w.key);
      it.msgs.push(m);
      if (w.object && w.object !== 'system' && a === w.base && p.data.length >= NAME_LENGTH[w.object]) it.name = readText(p.data, 0, NAME_LENGTH[w.object]);
    }
    return [...items.values()];
  }

  const TR = jupiterTranslator(BUILT, { U, layerTone, partSound, INST, modifyFirst, setModify, LAYERS });
  /** The messages of a whole object. A tone goes to a layer that plays an SN synth tone: any other layer first gets the first one. */
  function sendWhole(kind, d, ctx) {
    const out = writeParts(BUILT[kind], d, ctx.deviceId);
    if (kind !== 'tone') return out.flatMap(withoutSelects);
    return isSynth(playing[target.tone.n]) ? out : [dt1(MODEL, ctx.deviceId, intToAddr(selectAt('tone')[0]), [93, 0, 0]), ...out];
  }
  const syx = (kind) => {
    const built = BUILT[kind];
    return {
      init: () => defaults(built), params: built.params, size: built.size,
      receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
      sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => sendWhole(kind, d, ctx) },
      toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(), fromSyx: fromSyx(built, kind),
      fetch: async (api) => { if (kind === 'tone') await findPlace(api); return learn(kind, await fetchParts(api, built)); },
    };
  };
  const sound = (kind) => ({ ...syx(kind), setName: (d, name) => byteName({ at: 0, length: NAME_LENGTH[kind] }).set(d, name), name: nameOf(kind), nameField: nameFieldOf(BUILT[kind], NAME_LENGTH[kind]), cols: 3, toCommon: TR[kind].toCommon, fromCommon: TR[kind].fromCommon });

  // ------------------------------------------------------------------ dumps
  const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
  /** One request for a whole sound: the unit answers with one message for each block. The system block by block: a block between them is not read. */
  const soundStep = (kind, base) => { const p = BUILT[kind].parts, last = p.reduce((x, y) => (y.address > x.address ? y : x)); return { bytes: ask(base, last.address - p[0].address + last.size), expect: p.length, seconds: kind === 'liveset' ? 0.9 : 0.6 }; };
  const systemSteps = SYSB.parts.map((p, i, all) => ({ label: `System (${i + 1}/${all.length})`, bytes: ask(p.address, p.size), expect: 1 }));
  const nowDump = [
    ...systemSteps, { label: 'Registration', ...soundStep('registration', REG) }, ...LIVE.map((a, s) => ({ label: `Live set of ${PARTS[s]}`, ...soundStep('liveset', a) })),
    ...PLACES.map((x) => ({ label: `${x.label}: tone`, ...soundStep('tone', x.at), timeout: 1000, silentOk: true })), // answers while it plays an SN synth tone
  ];
  const userDump = ['registration', 'liveset', 'tone'].flatMap((kind) => range(STORED[kind].count, (i) => {
    const bank = i & ~127, entry = `Stored ${WORD[kind]}s ${bank + 1}-${bank + 128}`;
    return { label: `Stored ${WORD[kind]} ${num(i + 1, width(kind))}`, ...soundStep(kind, userAt(kind, i)), entry, group: entry };
  }));

  const def = {
    coverage: `Edits what the ${N} plays now: the registration with its four parts, 16 external zones and effects, the live sets of the Upper and Lower parts with four layers each, the SuperNATURAL synth tones of the layers and of the Solo part, and the system settings its messages reach. Reads all stored registrations, live sets and synth tones for a backup. Stores a registration, live set or SN synth tone in the user memory, with a warning: the unit writes its whole user memory for it. Checked with its own OS ${U.os} in an emulator, not on hardware.`,
    unitSetup: [
      // names and values from the OS (its system settings); the places from the Owner's Manual (U.setup)
      { name: 'Device ID', value: '17', where: U.setup?.id ?? 'System settings of the unit', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
      { name: 'Receive Exclusive', value: 'ON', where: U.setup?.rx ?? 'System settings of the unit', need: 'reading and sending sounds.', required: true, ...(U.setup ? { more: U.setup.keep } : {}) },
      { name: 'USB Driver', value: 'GENERIC (MIDI only)', where: 'System settings of the unit; write the system, then restart it', need: 'the USB port without Roland\'s driver.', more: 'The other value works with Roland\'s driver only. The MIDI sockets need no setting.' },
    ],
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 20,
    // the unit loads a sound when its bytes arrive
    gapAfter: (raw) => {
      const p = isMine(raw) && raw[CMD] === 0x12 ? parseDt1(Uint8Array.from(raw), MODEL) : null;
      if (!p?.ok) return 0;
      const a = addrToInt(p.addr), end = a + p.data.length, hit = (x) => a < x + 3 && end > x;
      if (hit(HELD.at)) return 500;
      if (partSound.some((x) => hit(x.address))) return 400;
      return LIVE.some((_x, s) => range(4, (n) => layerAt(s, n) + LAYER_TONE).some(hit)) ? 200 : 0;
    },
    speedTest: { target: { object: 'liveset', label: 'Live set' } },
    describe, simulate, libraryItems, skipOnSend, beforeWrite: STORE.beforeWrite, afterSend: STORE.afterSend,
    tidySend: (msgs) => msgs.filter((m) => !skipOnSend(m)).flatMap(withoutSelects),
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === U.family && raw[7] === 0x02 && raw[8] === 0x00,
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
    isOwn: isMine,
    isRequest: (raw) => isMine(raw) && raw[CMD] === 0x11,
    connectTasks: [
      { label: 'Reading names', enabled: (ctx) => unread(ctx).length > 0, run: async (api) => { for (const [kind, bank] of unread(api.ctx)) { if (!api.g.connected) return; await scanNames(api, kind, bank, (i, name) => api.g.setSlotName(kind, bank, i, name), () => !api.g.connected); } } },
    ],
    fullDump: [...nowDump.map((s) => ({ ...s, entry: 'What plays now', group: 'What plays now' })), ...userDump],
    objects: [
      {
        key: 'registration', page: 'Registration', icon: '◫', label: 'Registration', autoLoad: true, ...sound('registration'), namesFrom: ['liveset', 'tone'],
        sections: [{ key: 'common', label: 'Common' }, ...PARTS.map((label, n) => ({ key: SKEYS[n], label })), { key: 'fx', label: 'Effects' }, { key: 'zones', label: 'External zones' }],
        layout: cardOrder(REGB, ['Registration', 'Keyboard', 'Tone buttons', U.knobs.card, 'Part', 'Layer', 'Modify', 'Offsets', 'Output', 'Compressor', 'EQ', 'Delay', 'Keyboard range', 'Velocity range', 'Rotary', 'Reverb']),
        multi: {
          page: 'Parts', label: 'Parts', count: 4, section: (i) => SKEYS[i], partLabel: (i) => PARTS[i],
          columns: [{ label: 'On', params: ['Switch'], role: 'on' }, { label: 'Sound', params: ['Live Set Bank', 'Live Set', 'Tone Bank', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Octave', params: ['Octave Shift'] }],
          note: `The four parts of the registration. Upper and Lower play a live set, Solo and Percussion a tone. ${KEEP}`,
        },
        note: `The registration that plays now. Sending the whole registration loads its live sets and tones again: edits of them that are not stored are lost. ${KEEP}`,
        slots: slotsOf('registration', 'Registrations'), actions: [STORE.putBack],
      },
      {
        key: 'liveset', page: 'Live set', icon: '☰', label: 'Live set', ...sound('liveset'), namesFrom: ['tone'],
        target: { label: 'Edit', title: 'The part whose live set you edit', value: () => String(target.liveset.n), set: (v) => { target.liveset.n = Number(v); }, options: () => [['0', 'Upper'], ['1', 'Lower']] },
        sections: [{ key: 'common', label: 'Common' }, ...range(4, (n) => ({ key: `l${n}`, label: `Layer ${n + 1}` })), ...range(4, (n) => ({ key: `x${n}`, label: `MFX ${n + 1}` })), { key: 'reverb', label: 'Reverb' }],
        layout: cardOrder(LIVEB, ['Live set', 'Layer', 'Modify', 'Offsets', 'Output', 'Voice', 'Keyboard range', 'Velocity range', 'Pitch offsets', 'Filter offsets', 'Amplifier offsets', 'LFO', 'Modulation LFO']),
        note: `Edits the live set of the Upper or Lower part, heard at once: four layers, each with a tone, four MFX and a reverb. Sending the whole live set loads its tones again. ${KEEP}`,
        slots: slotsOf('liveset', 'Live sets'), actions: [STORE.putBack],
      },
      {
        key: 'tone', page: 'SN synth', icon: '◆', label: 'SN synth tone', ...sound('tone'),
        target: {
          label: 'Edit', title: 'The layer whose SN synth tone you edit', value: () => String(target.tone.n), set: (v) => { target.tone = { n: Number(v), chosen: true }; },
          options: () => PLACES.map((x, n) => [String(n), `${x.label}${playing[n] ? (isSynth(playing[n]) ? ' (SN synth)' : ' (other kind)') : ''}`]),
        },
        sections: [{ key: 'common', label: 'Common' }, ...range(3, (n) => ({ key: `t${n}`, label: `Partial ${n + 1}` }))],
        groupInfo: SYNTH_ENV, layout: cardOrder(TONEB, ['Tone', 'Partials', 'Voice', 'Oscillator', 'Filter', 'Amplifier', 'LFO', 'Modulation LFO']),
        note: `Edits the SuperNATURAL synth tone of a layer or of the Solo part, heard at once: three partials, each an oscillator, filter, amplifier and two LFOs. ${KEEP}`,
        slots: slotsOf('tone', 'SN synth tones'), actions: [STORE.putBack],
      },
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx('system'), cols: 3, namesFrom: ['registration'],
        sections: [{ key: 'system', label: 'System' }, { key: 'controller', label: 'Controllers' }, { key: 'mastering', label: 'Mastering' }, { key: 'reverb', label: 'Reverb' }, { key: 'setup', label: 'Setup' }], layout: cardOrder(SYSB, ['Master', 'MIDI', 'Registration', 'Effects on']),
        note: `Counts until the ${N} is switched off, unless you save the system settings on the unit. Registration, on the Setup tab, selects the registration.`,
      },
    ],
    requests: nowDump,
    templates: [],
  };

  const _test = {
    BUILT, BANKS, KINDS, PLACES, STORED, LIST, HELD, SETUP, SYSTEM, REG, LIVE, LAYERS, RPART, TONE_GROUPS, ALL_TONES, defaults, place, target, playing, layerAt, partAt, userAt, isSynth, modifyKind, modifyFirst, modifyShape, layerTone, partSound, REG_AT, OFFSETS_FIRST,
    STORE, blocksOf, selectMsgs, selectAt, skipOnSend, withoutSelects, isUserAddress, scaleNotes, listRequest, askNames, unread, addressOf, CMD,
    reset: () => { target.liveset.n = 0; target.tone = { n: 0, chosen: false }; playing.fill(null); },
  };
  return { def, _test };
}
