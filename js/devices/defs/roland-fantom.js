// The Roland Fantom generation (Fantom-S, Fantom-X, Fantom-XR, Fantom-Xa, JUNO-G): one editor, made for a unit by fantom({...}) from the parameter tables of its own OS (cfg.fw, e.g.
// roland-fantom-fw.js). The sounds are the XV family's blocks (roland-xv-map.js, roland-xv-build.js) with effects, waves and a few
// parameters of their own. docs/devices/roland-fantom-x.md has the address map and where each fact comes from.
//
// Patch mode has two sounds, one for the keyboard and one for the pads (JUNO-G: the rhythm part; Fantom-XR: one sound); performance mode has 16 parts. The sound of each is chosen by three
// bytes (bank MSB, LSB, program) in the setup block or in the part. Writes to the user memories reach the unit's working memory and count at
// once; 0F 00 10 01 = 01 writes all user memories and the system settings to its flash memory (OS 2.10: 8C0923F0 -> 8CF1FCF0). The Fantom-S and
// Fantom-Xa have no such command: they save by themselves after every write to a user memory (cfg.autoSave).

import { readText, readParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { categoryFromRoland } from '../../core/mainlib/categories.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { addUnit, noteName, num3, readN, srxLabel, SRX_TITLES } from './roland-xv-map.js';
import { xvBlocks, rangeEnds, TONE_CARDS, ENVELOPES, NAME_HELP } from './roland-xv-build.js';
import { xvTranslator, setXvName } from './roland-xv-translate.js';
import { MULTI_ROWS, multisamplePage, sampleNamesAction, simulatedNames, sampleLook, multiLook } from './roland-multisample.js';
import { samplesWithAudio, simulatedAudio } from './roland-sample-audio.js';

const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const KEYS = range(88, (i) => 21 + i); // A0 to C8
const PARTS = 16;

const SETUP = A('01 00 00 00');
const SYSTEM = A('02 00 00 00');
const PERF = A('10 00 00 00');
const RHYTHM_AT = A('00 10 00 00'); // a part's rhythm set lies here above its patch
const partSound = (p) => A('11 00 00 00') + p * A('00 20 00 00');
const PLAY = { kbd: A('1F 00 00 00'), pad: A('1F 20 00 00') }; // patch mode
const AT = { perf: 1, kbd: 4, pad: 7 }; // where the setup block names the sounds
/** User memories: first address, distance, how many. A unit can have others (cfg.user), or none of a kind (null). */
const USER_AT = {
  performance: [A('20 00 00 00'), A('00 01 00 00'), 64], patch: [A('30 00 00 00'), A('00 01 00 00'), 256], rhythm: [A('40 00 00 00'), RHYTHM_AT, 32],
  chord: [A('50 00 00 00'), A('00 00 02 00'), 64], arp: [A('51 00 00 00'), A('00 01 00 00'), 128], group: [A('58 00 00 00'), A('00 00 01 00'), 32], pattern: [A('59 00 00 00'), A('00 01 00 00'), 256],
};
/** The arpeggio, chord and rhythm data being played, and where the setup block (patch mode) or the performance names their number (bank, number). */
const STYLE_AT = {
  arp: { patch: A('1E 11 00 00'), perform: A('1E 01 00 00'), setup: 0x1a, perf: 0x11, name: 2, title: 'Arpeggio' },
  chord: { patch: A('1E 12 00 00'), perform: A('1E 02 00 00'), setup: 0x2a, perf: 0x1f, name: 128, title: 'Chord' },
  group: { patch: A('1E 13 00 00'), perform: A('1E 03 00 00'), setup: 0x25, perf: 0x1a, name: 0, title: 'Rhythm group' },
  pattern: { patch: A('1E 00 00 00'), perform: A('1E 00 00 00'), setup: 0x22, wide: true, name: 2, title: 'Rhythm pattern' },
};
const CTL = PERF + A('00 00 60 00');
const COMMAND = 0x0f; // first address byte of the commands; the ones not named here work on samples (cfg.samples: roland-sample-audio.js)
const SAVE = [0x0f, 0x00, 0x10, 0x01];
// The unit takes writes to its user memories only while its Librarian page or its PC Mode page is open. 1 opens PC Mode (the panel is
// locked meanwhile), 0 closes it.
const PC_MODE = [0x0f, 0x00, 0x7f, 0x00];

// SRX boards by bank LSB (MSB 93 patches, 92 rhythm sets), as on the XV family
export const SRX_BANKS = { 1: [0], 2: [1], 3: [2], 4: [3], 5: [4, 5, 6], 6: [7, 8, 9, 10], 7: [11, 12, 13, 14], 8: [15, 16, 17, 18], 9: [19, 20, 21, 22], 10: [23], 11: [24], 12: [26] };
const GM_KITS = [1, 9, 17, 25, 26, 33, 41, 49, 57];
// waves of the ROM that are plain synth waves, by the shared library's names
const SYNTH = { saw: 'Synth Saw', square: 'JP-8 Square', pulse: 'JP8 Pls 1 HD', triangle: 'Syn Triangle', sine: 'Sine', noise: 'White Noise' };

// lists the unit shows as notes or in signs of its own ("16_", "Ud/H"), as its manual writes them
export const WRITTEN = {
  'Pad Roll Resolution': ['1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32', '1/32T'],
  'Arp/Ptn Grid': ['1/4', '1/8', '1/8L', '1/8H', '1/12', '1/16', '1/16L', '1/16H', '1/24'],
  'Arpeggio Motif': ['UP (L)', 'UP (L&H)', 'UP (_)', 'DOWN (L)', 'DOWN (L&H)', 'DOWN (_)', 'UP&DOWN (L)', 'UP&DOWN (L&H)', 'UP&DOWN (_)', 'RANDOM (L)', 'RANDOM (_)', 'PHRASE'],
};
const KEEP_CAPS = /^([A-Z0-9#&/+-]+|MIDI|Hz|USB)$/;
/** A label of the OS in the editor's style: "Arpeggio Octave Range" -> "Arpeggio octave range". */
export const sentence = (s) => s.replace(/ \(.*\)$/, '').split(' ').map((w, i) => (i === 0 || KEEP_CAPS.test(w) ? w : w.charAt(0).toLowerCase() + w.slice(1))).join(' ').replace('D beam', 'D Beam');
export const by = (rules, rows) => { const g = rows.map((r) => { const hit = rules.find(([re]) => re.test(r[0])); return typeof hit?.[1] === 'function' ? hit[1](re1(hit[0], r[0])) : hit?.[1]; }); return (i) => g[i]; };
const re1 = (re, s) => re.exec(s)[1];

/** Rows and effect types of an OS's tables with their texts: { rows(list), fx(list) }. */
export function tableTexts(TEXTS) {
  const texts = TEXTS.map((l) => (Array.isArray(l) ? l : l.split('|')));
  // "---" in a list of outputs is no output, an empty text is a choice this unit leaves out: not offered
  const look = (l, min) => { if (typeof l !== 'number') return l; const t = texts[l]; return t.some((s) => !s || s === '---') ? t.map((s, i) => [min + i, s]).filter(([, s]) => s && s !== '---') : t; };
  const row = ([name, bytes, min, max, def, l]) => [name.replace(/^(.* )?Name (\d+)$/, 'Name $2'), bytes, min, max, def, WRITTEN[name] ?? look(l, min)];
  const fx = (list) => list.map((t) => ({ ...t, ...(t.dest === undefined ? {} : { dest: look(t.dest, 0) }), p: t.p.map((x) => [...x.slice(0, 5), look(x[5], x[2]), ...x.slice(6)]) }));
  return { rows: (l) => l.map(row), fx };
}

/** The unit's tables as roland-xv-map.js takes them. */
function unitBlocks({ TEXTS, ROWS, FX_TYPES }, { kit = 'Rhythm set', extra = [], multisamples } = {}) {
  const { rows: read, fx } = tableTexts(TEXTS);
  const rows = Object.fromEntries(Object.entries(ROWS).map(([k, l]) => [k, read(l)]));
  // the input effect is a block of its own: its type first
  const input = rows.extInput.splice(5).map((r, i) => (i ? r : ['Input effect type', ...r.slice(1)]));
  const names = [[/^Name /, 'Name']];
  return {
    rows: { ...rows, pInput: input, ...(multisamples ? MULTI_ROWS : {}) },
    types: { mfx: fx(FX_TYPES.mfx), chorus: fx(FX_TYPES.chorus), reverb: fx(FX_TYPES.reverb), input: [{ name: '---', p: [] }, ...fx(FX_TYPES.input)] },
    shape: { chorus: { params: 20 }, input: { name: 'Input effect', first: 1, params: 20, place: 3 } },
    cards: {
      setup: by([[/^Sound Mode|^(Performance|Kbd|Pad|Rhy|Patch)( Patch)? (Bank|Program)/, 'Sounds'], [/^(MFX|Chorus|Reverb|Input Effect).*Switch|Source$/, 'Effects'], [/^(Arp|Arpeggio)[ /]/, 'Arpeggio'], [/^Rhythm Pattern/, 'Rhythm pattern'], [/^(Rolled )?Chord/, 'Chord'], [/./, 'Keyboard and controllers']], ROWS.setup),
      sysCommon: by([[/Scale Tune for/, 'Scale tune'], [/^(System Control)/, 'System controllers'], [/Channel|^Receive/, 'MIDI'], [/./, 'General']], ROWS.sysCommon),
      mastering: by([[/^(Low|Mid|High) band/, (s) => `${s} band`], [/./, 'Mastering']], ROWS.mastering),
      extInput: () => 'External input', pInput: () => 'Input effect',
      sysCtl: !ROWS.sysCtl ? undefined : by([[/^(Pad \d+) /, (s) => s], [/^Transmit/, 'MIDI'], [/^Beam/, 'D Beam'], [/^(Knob|Switch)/, 'Knobs and switches'], [/^Pad /, 'Pads'], [/./, 'Keyboard and pedals']], ROWS.sysCtl),
      perform: (i) => (i >= 53 ? 'Effect sources' : undefined), patch: (i) => (i >= 78 ? 'Common' : undefined),
      part: (i) => (i < 32 ? undefined : i < 33 ? 'Tone' : i < 36 ? 'Vibrato' : 'Scale tune'),
      tone: (i) => (i >= 125 ? 'LFO step' : undefined), key: (i) => (i >= 157 ? 'Key' : undefined),
      perfCtl: by([[/^(Pad \d+) /, (s) => s], [/^Beam/, 'D Beam'], [/^(Knob|Switch)/, 'Knobs and switches'], [/^(Arp|Arpeggio)[ /]/, 'Arpeggio'], [/^Rhythm Pattern/, 'Rhythm pattern'], [/^(Rolled )?Chord/, 'Chord'], [/./, 'General']], ROWS.perfCtl),
      arpCommon: by([...names, [/./, 'Common']], rows.arpCommon), arpNote: () => undefined,
      chord: by([...names, [/./, 'Notes']], rows.chord),
      rhythmCtl: by([[/^Beam/, 'D Beam'], [/^Pattern/, 'Pattern'], [/./, 'Knobs and switches']], ROWS.rhythmCtl),
      group: by([...names, [/^((?:Pad|Note) \d+) /, (s) => s], [/./, kit]], rows.group),
      multi: () => 'Name', multiKey: () => 'Sample',
      ...Object.fromEntries(extra.map((x) => [x.fw, by([...names, ...x.cards], rows[x.fw])])),
    },
  };
}

/** Banks of a kind of sound: [{label, msb, lsb, from, count, user, card, board, known: names, there: the programs that exist}]. */
function banksOf({ SOUNDS }, USER, presetNotes = {}, own = null) {
  const list = (s) => s.split('|');
  const gm = range(10, () => null);
  for (const e of list(SOUNDS.patchGM)) { const [, lsb, pc, name] = /^(\d+):(\d+):(.*)$/.exec(e); (gm[lsb] ??= [])[pc - 1] = name; }
  const user = (msb, kind) => range(Math.ceil(USER[kind][2] / 128), (i) => ({ label: `USER${USER[kind][2] > 128 ? ` ${i * 128 + 1}-${i * 128 + 128}` : ''}`, msb, lsb: i, from: i * 128, count: Math.min(128, USER[kind][2]), user: true }));
  const cards = (msb, kind) => user(msb, kind).map((b) => ({ ...b, label: b.label.replace('USER', 'CARD'), lsb: 32 + b.lsb, user: false, card: true }));
  const srx = (msb) => Object.entries(SRX_BANKS).flatMap(([id, l]) => l.map((lsb, k) => ({ label: `${srxLabel(Number(id))}${l.length > 1 ? ` ${k * 128 + 1}-${k * 128 + 128}` : ''}`, msb, lsb, from: k * 128, count: 128, board: Number(id) })));
  const fixed = (label, msb, lsb, names) => ({ label, msb, lsb, from: 0, count: names.length, known: names });
  if (own) return own(fixed, user, SOUNDS, gm, GM_KITS, srx);
  return {
    patch: [...user(87, 'patch'), ...Object.entries(SOUNDS.patch).map(([k, s], i) => fixed(`PRESET ${k}${presetNotes[k] ? ` (${presetNotes[k]})` : ''}`, 87, 64 + i, list(s))),
      ...gm.flatMap((names, lsb) => (names ? [{ ...fixed(lsb ? `GM2 variation ${lsb}` : 'GM2', 121, lsb, range(128, (i) => names[i] ?? '')) }] : [])), ...cards(87, 'patch'), ...srx(93)],
    rhythm: [...user(86, 'rhythm'), fixed('PRESET', 86, 64, list(SOUNDS.rhythm)), fixed('GM2', 120, 0, range(57, (i) => list(SOUNDS.rhythmGM)[GM_KITS.indexOf(i + 1)] ?? '')), ...cards(86, 'rhythm'), ...srx(92)],
    performance: [...user(85, 'performance'), fixed('PRESET', 85, 64, list(SOUNDS.performance)), ...cards(85, 'performance')],
  };
}

/**
 * Wave group type, group ID and wave L / R of a tone or a key's wave (the shape of waveParams() in roland-xv-map.js).
 * own: { type: its group IDs [[ID, name]], srx: the type of the SRX boards, first: { type: the ID that a change to it sends }, rest: any other ID of its own waves plays the first group, none: types without waves on this unit }
 */
export function waveChoice(banks, types, bankNames, own = {}) {
  const offer = (names) => [[0, 'OFF'], ...names.map((s, i) => [i + 1, `${String(i + 1).padStart(4, '0')} ${s}`])];
  const lists = banks.map(offer);
  const now = (list, v, label) => (list.some(([x]) => x === v) ? list : [...list, [v, label(v)]]);
  const offered = types.map((s, i) => [i, s]).filter(([i, s]) => s !== '---' && !own.none?.includes(i));
  return {
    firstId: (type) => own.first?.[type] ?? 1,
    type: (label) => ({ label, relayout: true, wave: 'type', ...(own.none?.length ? { dynamic: (d, _c, p) => ({ options: now(offered, d[p.offset], (v) => `${types[v] ?? v} (none here)`) }) } : { options: offered }) }),
    id: (label) => ({
      label, relayout: true, wave: 'id',
      dynamic: (d, _c, p) => {
        const [type, v] = [d[p.offset - 1], p.read(d)];
        const list = own[type] ?? (type === 1 && !own.srx ? Object.keys(SRX_TITLES).map((k) => [Number(k), srxLabel(k)]) : null); // own: {type: its group IDs}
        if (type === 0) return { options: now(banks.map((_, i) => [i + 1, bankNames[i]]), v, (x) => `ID ${x}`) };
        if (list) return { options: now(list, v, (x) => (type === 1 || own.srx === type ? srxLabel(x) : `ID ${x}`)) };
        return { input: 'number' };
      },
    }),
    wave: (label, back) => ({
      label, wave: 'number',
      dynamic: (d, _c, p) => {
        const g = readN(d, p.offset - back), list = d[p.offset - back - 1] === 0 ? lists[g - 1] ?? (own.rest && g ? lists[0] : null) : null;
        return list ? { options: now(list, p.read(d), String) } : { input: 'number', format: (v) => (v ? String(v) : 'OFF') };
      },
    }),
  };
}

/**
 * cfg: { id, name, sysex (model ID bytes), identity (reply bytes after 41), answers (is a reply, the same bytes, this unit's?),
 *   fw (TEXTS, ROWS, FX_TYPES, WAVES_A, WAVES_B, SOUNDS of the unit's OS), unitSetup, coverage, refused: why its memories may stay closed
 *   and what helps; second: { of, where, bank, sound }: the second sound of patch mode if it is not the pads', null: there is none;
 *   sampleIds: the wave group IDs of its samples if they are not 1 PRESET, 2 USER, 3 CARD, null: it has no samples; groupNote; kit: its word for a rhythm set; user: its user memories where they differ from USER_AT, with their place in their bank: { patch: [address, distance, count], chord: null };
 *   banks: its sound banks instead of the Fantom's, made by (fixed, user, SOUNDS, gm) => { patch, rhythm, performance }; presets: how many preset arpeggios, chords, rhythm groups and patterns there
 *   are when they have no user memory; oneStyle: true: both modes play the same arpeggio, chord and rhythm data; groupPatterns: 8: a rhythm group that is chosen selects the first of its patterns, 8 for each; 'pad 1': it selects the pattern of its pad 1, which only the unit knows: the editor sends its own pattern again; gmResets: true: the sound modes GM1, GM2 and GS put the master tune, key shift and level back; groupKit: true: a rhythm group that is chosen selects its recommended rhythm set for the rhythm part (in a performance the part of the Pad Transmit Channel), and the editor sends its own again; noChord: true: its OS holds a chord memory that nothing uses; extra: objects made of one block of its own, whose first 12 bytes are the name: [{ kind, fw: the block, at: where the one in use lies, user, label, plural, icon, note, rename: its labels, cards: [[label, card]], pick: a sound it names, as soundPicker takes it }]; waveBanks: names of the internal wave groups; waveIds: the group IDs of other wave types, as own of waveChoice; presetNotes: { F: 'S88 only' }: words after a preset bank's letter; autoSave: true: no command opens the memories or saves them. The user opens the
 *   Librarian page for a store, and the unit saves by itself; 'alone': it needs no page, and it knows the save command }
 */
export function fantom(cfg) { // cfg.multisamples: { user, most: how many there are, samples: how many samples, note, keep: how they are kept }: the page Multisample
  const { name: N, id, sysex: MODEL, fw } = cfg;
  addUnit(id, unitBlocks(fw, cfg));
  const USER = Object.fromEntries(Object.entries({ ...USER_AT, ...cfg.user }).filter(([, u]) => u));
  const userAddress = (kind, i) => USER[kind][0] + i * USER[kind][1];
  const STYLE = cfg.oneStyle ? Object.fromEntries(Object.entries(STYLE_AT).map(([k, s]) => [k, { ...s, perform: s.patch, perf: undefined }])) : STYLE_AT;
  const styleCount = (kind) => USER[kind]?.[2] ?? cfg.presets[kind];
  const KIT = cfg.kit ?? 'Rhythm set', kitWord = KIT.toLowerCase();
  const BANKS = banksOf(fw, USER, cfg.presetNotes, cfg.banks);
  const INT = cfg.waveBanks ?? ['A', 'B'], WAVES = [fw.WAVES_A, fw.WAVES_B].filter(Boolean).slice(0, INT.length);
  const has = (b) => !!fw.ROWS[b.fw];
  const WAVE_TYPES = [fw.TEXTS[fw.ROWS.tone.find(([l]) => l === 'Wave Group Type')[5]]].flat();
  // samples: under another group ID the OS finds none (docs/devices/roland-fantom-x.md)
  const [SAMPLED, MULTI] = [/^SAMP/, /^(MULTI|MSAM)/].map((r) => WAVE_TYPES.findIndex((s) => r.test(s))), IDS = cfg.sampleIds === undefined ? [[1, 'PRESET'], [2, 'USER'], [3, 'CARD']] : cfg.sampleIds;
  const USER_ID = IDS?.find(([, s]) => s === 'USER')[0];
  const WAVE_IDS = { rest: true, ...cfg.waveIds, ...(IDS ? { [SAMPLED]: IDS, [MULTI]: IDS.filter(([, s]) => s !== 'PRESET'), first: { [SAMPLED]: USER_ID, [MULTI]: USER_ID } } : { none: [SAMPLED, MULTI] }) };
  const SECOND = cfg.second === null ? null : cfg.second ?? { of: 'the pads', where: 'pads', bank: 'Pad bank', sound: 'Pad sound' };
  const PRESETS = Object.fromEntries(Object.entries({ arp: 'arpeggio', chord: 'chord', group: 'group', pattern: 'pattern' }).map(([k, s]) => [k, fw.SOUNDS[s] ? fw.SOUNDS[s].split('|') : []])); // empty: the unit's lists do not name them

  const presetName = (kind, i, ctx) => PRESETS[kind][i] ?? ctx?.settings?.fantomNames?.[`preset ${kind}`]?.[i];

  // ------------------------------------------------------------------ names of banks and numbers
  const bankIndex = (kind, msb, lsb) => BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb);
  const kindOfBank = (msb, lsb) => ['patch', 'rhythm'].find((k) => bankIndex(k, msb, lsb) >= 0) ?? null;
  const scanned = (ctx, kind, b) => ctx?.settings?.fantomNames?.[`${kind} ${b.msb}/${b.lsb}`] ?? null;
  const soundName = (kind, b, i, ctx) => b.known?.[i] ?? (b.user ? ctx?.names?.[kind]?.get(`${BANKS[kind].indexOf(b)}:${i}`) : scanned(ctx, kind, b)?.[i]) ?? '';
  function bankOptions(kinds, now) {
    const out = kinds.flatMap((k) => BANKS[k].map((b) => [b.msb * 128 + b.lsb, `${kinds.length > 1 && k === 'rhythm' ? `${KIT.split(' ')[0]} ` : ''}${b.label}`]));
    return out.some(([v]) => v === now) ? out : [...out, [now, `Bank ${now >> 7}/${now & 127}`]];
  }
  function programOptions(kinds, msb, lsb, now, ctx) {
    const kind = kinds.find((k) => bankIndex(k, msb, lsb) >= 0);
    const b = kind && BANKS[kind][bankIndex(kind, msb, lsb)];
    const list = range(b?.count ?? 128, (i) => i).filter((i) => !b?.known || b.known[i] || i === now).map((i) => [i, `${num3((b?.from ?? 0) + (b?.plus ?? 0) + i + 1)} ${b ? soundName(kind, b, i, ctx) : ''}`.trim()]);
    return list.some(([v]) => v === now) ? list : [...list, [now, num3(now + 1)]];
  }
  let wave = waveChoice(WAVES, WAVE_TYPES, INT, WAVE_IDS);
  if (cfg.multisamples) { // the names of its samples and multisamples, once read
    const own = wave, { most, samples } = cfg.multisamples, look = { [SAMPLED]: [samples, sampleLook], [MULTI]: [most, multiLook(most)] };
    wave = { ...own, wave: (label, back) => { const w = own.wave(label, back); return { ...w, dynamic: (d, ctx, p) => { const [top, f] = look[d[p.offset - back - 1]] ?? []; return f && p.read(d) <= top ? f(ctx, p.read(d)) : w.dynamic(d, ctx, p); } }; } };
  }
  const { build, soundPicker, defaults: first, cardOrder, nameFieldOf } = xvBlocks({ sysex: MODEL, model: id, caps: { wave }, bankOptions, programOptions });
  const style = (l) => sentence(l);

  // ------------------------------------------------------------------ objects
  const target = { patch: 'kbd', rhythm: SECOND ? 'pad' : 'kbd', style: 'patch' }; // kbd / pad: patch mode; a number: a part of the performance
  const soundAt = (kind) => (typeof target[kind] === 'number' ? partSound(target[kind]) : PLAY[target[kind]]) + (kind === 'rhythm' ? RHYTHM_AT : 0);
  const fxBlocks = (base) => [
    { fw: 'pMfx', key: 'x', address: base + A('00 00 02 00'), section: 'mfx', group: 'MFX' },
    { fw: 'pChorus', key: 'c', address: base + A('00 00 04 00'), section: 'mfx', group: 'Chorus' },
    { fw: 'pReverb', key: 'r', address: base + A('00 00 06 00'), section: 'mfx', group: 'Reverb' },
  ];
  const PB = PLAY.kbd, RB = PB + RHYTHM_AT;
  const patchBuilt = build([
    { fw: 'patch', key: 'p', address: PB, section: 'common' }, ...fxBlocks(PB),
    { fw: 'tmt', key: 'm', address: PB + A('00 00 10 00'), section: 'tmt' },
    ...range(4, (n) => ({ fw: 'tone', key: `t${n}`, address: PB + A('00 00 20 00') + n * A('00 00 02 00'), section: `t${n}` })),
  ], (a) => a - PB + soundAt('patch'));
  const rhythmBuilt = build([
    { fw: 'rhythm', key: 'r', address: RB, section: 'common' }, ...fxBlocks(RB),
    ...KEYS.map((k, i) => ({ fw: 'key', key: `k${k}`, address: RB + A('00 00 10 00') + i * A('00 00 02 00'), section: `k${k}` })),
    { fw: 'rhythmCtl', key: 'z', address: RB + A('00 01 40 00'), section: 'ctl', label: style },
  ], (a) => a - RB + soundAt('rhythm'));
  const perfBuilt = build([
    { fw: 'perform', key: 'f', address: PERF, section: 'common', label: style },
    ...['02', '08', '0A'].map((at, i) => ({ fw: 'pMfx', key: `x${i + 1}`, address: PERF + A(`00 00 ${at} 00`), section: 'mfx', group: `MFX ${i + 1}`, plain: !i, label: (l) => l.replace(/^MFX /, `MFX ${i + 1} `) })),
    { fw: 'pChorus', key: 'c', address: PERF + A('00 00 04 00'), section: 'mfx', group: 'Chorus' },
    { fw: 'pReverb', key: 'r', address: PERF + A('00 00 06 00'), section: 'mfx', group: 'Reverb' },
    ...range(PARTS, (n) => ({ fw: 'part', key: `p${n}`, address: PERF + A('00 00 20 00') + n * 128, section: `p${n}`, plain: true, label: (l) => sentence(l).replace(/^Part scale tune for /, '') })),
    ...range(PARTS, (n) => ({ fw: 'zone', key: `z${n}`, address: PERF + A('00 00 50 00') + n * 128, section: 'zones', group: `Zone ${n + 1}`, label: style })),
    { fw: 'perfCtl', key: 'k', address: CTL, section: 'ctl', label: style },
    ...range(16, (c) => ({ fw: 'midi', key: `h${c}`, address: PERF + A('00 00 10 00') + c * 128, section: 'midi', group: `Channel ${c + 1}`, label: style })),
  ].filter(has));
  const PART = perfBuilt.parts.filter((p) => p.fw === 'part');
  const ZONE = perfBuilt.parts.filter((p) => p.fw === 'zone');
  for (const part of PART) soundPicker(perfBuilt, part, 4, ['patch', 'rhythm'], ['Patch Bank', 'Patch Number']);
  for (const p of perfBuilt.params) if (p.block === 'part') p.plain = p.label === 'Patch Bank' || p.label === 'Patch Number' ? p.label : p.plain;
  // bank and program of whatever is connected to MIDI OUT: numbers only
  for (const p of perfBuilt.params) if (p.block === 'zone' && /program number|bank select/.test(p.label)) Object.assign(p, { options: range(p.max - p.min + 1, (i) => { const v = p.min + i; return [v, /program/.test(p.label) && v < 128 ? String(v + 1) : p.format ? p.format(v) : String(v)]; }), input: undefined });

  const sysBuilt = build([
    { fw: 'setup', key: 's', address: SETUP, section: 'setup', label: style },
    { fw: 'sysCommon', key: 'g', address: SYSTEM, section: 'system', label: (l) => sentence(l).replace(/^Patch scale tune for /, '') },
    { fw: 'mastering', key: 'm', address: SYSTEM + A('00 00 02 00'), section: 'mastering', label: style },
    { fw: 'extInput', key: 'e', address: SYSTEM + A('00 00 03 00'), section: 'input', label: style },
    { fw: 'pInput', key: 'i', address: SYSTEM + A('00 00 03 05'), section: 'input' },
    { fw: 'sysCtl', key: 'k', address: SYSTEM + A('00 00 40 00'), section: 'ctl', label: style },
  ].filter(has));
  if (cfg.noChord) for (const p of sysBuilt.params) if (/^(Rolled )?chord/i.test(p.label)) p.hidden = true;
  soundPicker(sysBuilt, sysBuilt.parts[0], AT.perf, ['performance'], ['Performance bank', 'Performance']);
  soundPicker(sysBuilt, sysBuilt.parts[0], AT.kbd, ['patch', 'rhythm'], SECOND ? ['Keyboard bank', 'Keyboard sound'] : ['Patch bank', 'Patch']);
  if (SECOND) soundPicker(sysBuilt, sysBuilt.parts[0], AT.pad, ['patch', 'rhythm'], [SECOND.bank, SECOND.sound]);

  /** The data an arpeggio, a rhythm pattern, a chord or a rhythm group is made of. */
  const styleBuilt = (kind, blocks) => { const at = STYLE[kind].patch; return build(blocks.map((b) => ({ ...b, address: at + b.address })), (a) => a - at + STYLE[kind][target.style]); };
  const lines = [{ fw: 'arpCommon', key: 'c', address: 0, section: 'notes', label: style }, ...range(16, (n) => ({ fw: 'arpNote', key: `n${n}`, address: A('00 00 10 00') + n * 128, section: 'notes', group: `Note ${n + 1}`, label: (l) => sentence(l).replace(/^Step(\d+) data$/, 'Step $1') }))];
  const [arpBuilt, patternBuilt] = [styleBuilt('arp', lines), styleBuilt('pattern', lines)];
  for (const b of [arpBuilt, patternBuilt]) for (const p of b.params) {
    if (p.label === 'Original note') Object.assign(p, { label: 'Note', format: (v) => (v > 127 ? 'OFF' : noteName(v)) });
    else if (/^Step \d/.test(p.label)) p.format = (v) => (v > 127 ? 'TIE' : v ? String(v) : '-');
  }
  const chordBuilt = styleBuilt('chord', [{ fw: 'chord', key: 'c', address: 0, section: 'notes', label: (l) => l.replace(/^Chord note(\d+)$/i, (_, n) => noteName(n - 1)) }]);
  for (const p of chordBuilt.params) if (p.group === 'Notes') p.group = `Octave ${Math.floor(p.offset / 12) - 1}`;
  const groupBuilt = styleBuilt('group', [{ fw: 'group', key: 'g', address: 0, section: 'pads', label: style }]);
  soundPicker(groupBuilt, groupBuilt.parts[0], 16, ['rhythm'], [`${KIT.split(' ')[0]} bank`, KIT]);

  /** A number whose list has the names of the bank chosen beside it (USER, PRESET). */
  function named(built, find, bankLabel, kind) {
    const found = built.params.filter((q) => find.test(q.label));
    if (!found.length) throw new Error(`${N}: nothing like ${find}`);
    for (const p of found) {
      const bank = built.params.find((q) => q.section === p.section && q.group === p.group && bankLabel.test(q.label));
      if (!bank && USER[kind]) throw new Error(`${N}: no bank for ${p.label}`);
      if (bank) bank.relayout = true; // no bank: presets only
      Object.assign(p, { format: undefined, options: undefined, program: true, dynamic: (d, ctx) => ({ options: range(p.max + 1, (i) => [i, `${num3(i + 1)} ${(!bank || d[bank.offset] ? presetName(kind, i, ctx) : ctx?.names?.[kind]?.get(`0:${i}`)) ?? ''}`.trim()]) }) });
    }
  }
  for (const b of cfg.oneStyle ? [sysBuilt] : [sysBuilt, perfBuilt]) {
    named(b, /^Arpeggio style$/i, /^Arpeggio bank$/i, 'arp');
    named(b, /^Chord form$/i, /^Chord (bank|group)$/i, 'chord');
    named(b, /^Rhythm pattern group number$/i, /^Rhythm pattern group bank$/i, 'group');
  }
  const [PATTERN, GROUP] = [/^Rhythm pattern style$/i, /^Rhythm pattern group number$/i].map((re) => sysBuilt.params.find((p) => re.test(p.label)));
  // what follows a rhythm group that is sent: the unit has chosen the recommended rhythm set of that group, and some units a pattern
  const three = (built, part, at) => (ctx, d) => [dt1(MODEL, ctx.deviceId, intToAddr((built.rebase?.(part.address) ?? part.address) + at), Array.from(d.slice(part.offset + at, part.offset + at + 3)))];
  const PAD_PART = perfBuilt.params.find((p) => p.address === CTL + 0x23); // Pad Transmit Channel (reserved in the units without pads): the part that gets the group's rhythm set
  const kitAgain = cfg.groupKit ? { system: three(sysBuilt, sysBuilt.parts[0], AT.pad), performance: (ctx, d) => three(perfBuilt, PART[d[PAD_PART.offset]] ?? PART[9], 4)(ctx, d) } : {};
  const afterGroup = {};
  if (cfg.groupPatterns) {
    const bank = cfg.groupPatterns === 'pad 1' && sysBuilt.params.find((p) => /^Rhythm pattern bank$/i.test(p.label));
    afterGroup.system = (ctx, d) => [...(bank ? [bank.send(d[bank.offset], ctx, d)] : []), PATTERN.send(0, ctx, d), ...(kitAgain.system?.(ctx, d) ?? [])];
  } else if (kitAgain.system) afterGroup.system = kitAgain.system;
  const groupsOf = (built) => built.params.filter((p) => !p.hidden && /^Rhythm pattern group (bank|number)$/i.test(p.label));
  if (kitAgain.performance && groupsOf(perfBuilt).length) afterGroup.performance = kitAgain.performance;
  for (const [k, built] of [['system', sysBuilt], ['performance', perfBuilt]]) if (afterGroup[k]) for (const p of groupsOf(built)) { const { send } = p; p.send = (v, ctx, d) => [send(v, ctx, d), ...afterGroup[k](ctx, d)]; }
  if (cfg.groupPatterns > 0) {
    const first = (v) => v * cfg.groupPatterns;
    Object.assign(GROUP, {
      relayout: true, get: (d) => d[GROUP.offset], set: (d, v) => { d[GROUP.offset] = v; d.set([first(v) >> 4, first(v) & 15], PATTERN.offset); },
    });
  }
  named(sysBuilt, /^Rhythm pattern style$/i, /^Rhythm pattern bank$/i, 'pattern');
  named(groupBuilt, /rhythm pattern number$/i, /rhythm pattern group$/i, 'pattern');

  for (const built of [patchBuilt, rhythmBuilt]) rangeEnds(built, MODEL);

  const TONE1 = patchBuilt.params.find((p) => p.section === 'tmt' && /^Tone 1 switch$/i.test(p.label));
  const defaults = (built) => {
    const d = first(built);
    if (built === perfBuilt) PART.forEach((p, n) => { d[p.offset] = n; if (n === 9) d.set([86, 64, 0], p.offset + 4); }); // the parts on their channels, a rhythm set on part 10
    if (built === groupBuilt && !built.params.find((p) => p.offset === 16).hidden) d.set([86, 64, 0], 16); // the first preset rhythm set
    if (built === patchBuilt) d[TONE1.offset] = 1; // a new patch can be heard
    return d;
  };
  // blocks only this unit has: kind, the block's name in fw.ROWS, where the one being used lies, its user memories
  const EXTRA = (cfg.extra ?? []).map((x) => ({ ...x, built: build([{ fw: x.fw, key: 'v', address: x.at, section: 'common', label: (l) => style(x.rename?.(l) ?? l) }]) }));
  for (const x of EXTRA) {
    USER[x.kind] = x.user;
    if (x.pick) soundPicker(x.built, x.built.parts[0], ...x.pick);
  }
  // which sample each of the 128 keys of a multisample plays
  const MS = cfg.multisamples, multiBuilt = MS && build([{ fw: 'multi', key: 'n', address: MS.user[0], section: 'common' }, ...range(128, (k) => ({ fw: 'multiKey', key: `k${k}`, address: MS.user[0] + A('00 00 10 00') + k * 128, section: `k${k}` }))]);
  if (MS) USER.multi = MS.user;
  const BUILT = { system: sysBuilt, patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt, arp: arpBuilt, pattern: patternBuilt, chord: chordBuilt, group: groupBuilt, ...Object.fromEntries(EXTRA.map((x) => [x.kind, x.built])), ...(MS ? { multi: multiBuilt } : {}) };
  const LABEL = { system: 'System', patch: 'Patch', performance: 'Performance', rhythm: KIT, arp: 'Arpeggio', pattern: 'Rhythm pattern', chord: 'Chord', group: 'Rhythm group', multi: 'Multisample', ...Object.fromEntries(EXTRA.map((x) => [x.kind, x.label])) };
  const NAME_AT = { patch: [0, 12], performance: [0, 12], rhythm: [0, 12], multi: [0, 12], ...Object.fromEntries(EXTRA.map((x) => [x.kind, [0, 12]])), ...Object.fromEntries(Object.entries(STYLE).map(([k, s]) => [k, [s.name, 16]])) };
  const nameOf = (kind) => (d) => readText(d, ...NAME_AT[kind]);

  // ------------------------------------------------------------------ reading and writing
  const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
  const SAMPLE = cfg.samples ? samplesWithAudio({ N, MODEL, read }) : null;
  const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
  /** Where the three bytes are that choose the sound being edited. */
  const chooser = (kind) => (kind === 'performance' ? SETUP + AT.perf : typeof target[kind] === 'number' ? PART[target[kind]].address + 4 : SETUP + AT[target[kind]]);
  const whose = (kind) => (typeof target[kind] === 'number' ? `Part ${target[kind] + 1}` : `The sound of ${target[kind] === 'pad' ? SECOND.of : SECOND ? 'the keyboard' : 'patch mode'}`);
  async function fetchParts(api, built, base) {
    const kind = base === undefined && (built === patchBuilt ? 'patch' : built === rhythmBuilt ? 'rhythm' : null);
    if (kind) {
      const [msb, lsb] = await read(api, chooser(kind), 3);
      const is = kindOfBank(msb, lsb);
      if (is && is !== kind) throw new Error(`${whose(kind)} is ${is === 'rhythm' ? `a ${kitWord}` : 'a patch'} now. Choose another part under Edit, or load a ${kind === 'patch' ? 'patch' : kitWord} from the list.`);
    }
    const out = defaults(built);
    const at = whereIs(built, base);
    for (const part of built.parts) out.set(await read(api, at(part), part.size), part.offset);
    return out;
  }
  /** A block in messages of up to 128 bytes, never cut inside a value. */
  function writeParts(built, d, dev, base) {
    const inside = built.inside ??= new Set(built.params.flatMap((p) => range((p.nibbles || 1) - 1, (i) => p.offset + i + 1)));
    return built.parts.flatMap((part) => {
      const [to, end, out] = [whereIs(built, base)(part), part.offset + part.size, []];
      for (let at = part.offset; at < end;) {
        let next = Math.min(end, at + 128);
        while (next < end && inside.has(next)) next--;
        out.push(dt1(MODEL, dev, intToAddr(to + at - part.offset), Array.from(d.slice(at, next))));
        at = next;
      }
      return out;
    });
  }
  /** Lay a DT1 over an object's data; base: where the object lies in a file. */
  function lay(built, d, raw, base) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr);
    let hit = false;
    for (const part of built.parts) {
      const k = a - whereIs(built, base)(part);
      for (let i = Math.max(0, -k); i < p.data.length && k + i < part.size; i++) { d[part.offset + k + i] = p.data[i]; hit = true; }
    }
    return hit;
  }
  /** The object an address belongs to and where that object starts. */
  function place(a) {
    const [aa, bb, cc] = [a >> 21, (a >> 14) & 127, (a >> 7) & 127];
    if ((aa === 1 || aa === 2) && bb === 0) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
    if (aa === 0x10 && bb === 0) return { object: 'performance', base: PERF, key: 'perf', label: 'Performance being played' };
    if ((aa >= 0x11 && aa <= 0x14) || (aa === 0x1f && bb < (SECOND ? 0x40 : 0x20))) {
      const low = bb & 31;
      const kind = !low ? 'patch' : low === 16 || low === 17 ? 'rhythm' : null;
      if (!kind) return null;
      const base = (aa << 21) + ((bb >> 5) << 19) + (kind === 'rhythm' ? RHYTHM_AT : 0);
      return { object: kind, base, key: `${kind}${base}`, label: `${LABEL[kind]} of ${aa === 0x1f ? (bb >> 5 ? SECOND.of : SECOND ? 'the keyboard' : 'patch mode') : `part ${(aa - 0x11) * 4 + (bb >> 5) + 1}`}` };
    }
    for (const x of EXTRA) if (a >= x.at && a < x.at + x.built.size) return { object: x.kind, base: x.at, key: `t${x.kind}`, label: `${x.label} being used` };
    if (aa === 0x1e) {
      const kind = ['pattern', 'arp', 'chord', 'group'][bb & 15];
      if (!kind || (cfg.noChord && kind === 'chord') || bb >> 4 > 1 || (cfg.oneStyle && bb && bb >> 4 !== 1) || (kind === 'pattern' && bb)) return null;
      return { object: kind, base: a & ~0x3fff, key: `t${kind}${bb >> 4}`, label: `${LABEL[kind]} being played${bb && !cfg.oneStyle ? ` (${bb >> 4 ? 'patch' : 'performance'} mode)` : ''}` };
    }
    for (const [kind, [at, step, n]] of Object.entries(USER)) {
      const i = Math.floor((a - at) / step);
      if (i >= 0 && i < n) return kind === 'chord' || kind === 'group' || EXTRA.some((x) => x.kind === kind) || cc < 128 ? { object: kind, base: at + i * step, key: `u${kind}${i}`, label: `User ${LABEL[kind].toLowerCase()} ${num3(i + 1)}` } : null;
    }
    return null;
  }

  // Keeping user memories: a write counts at once, but is gone at power off until the unit saves them all. One save after all the writes.
  const save = (ctx) => dt1(MODEL, ctx.deviceId, SAVE, [1]);
  const pcMode = (ctx, on) => dt1(MODEL, ctx.deviceId, PC_MODE, [on]);
  const keep = (ctx, msgs) => (cfg.autoSave ? msgs : [pcMode(ctx, 1), ...msgs, save(ctx), pcMode(ctx, 0)]);
  // A write the unit refuses gets no answer: the memory is read back. Reserved bytes (hidden) come back as 0.
  let told = 0; // when the last refusal was shown: a store is tried twice
  const tell = (api, text = `Nothing was stored: the ${N} refused it. ${cfg.refused}`) => { if (Date.now() - told > 5000) { told = Date.now(); api.toast?.(text, 'warn', 12000); } return false; };
  const used = (built) => built.used ??= [...new Set(built.params.filter((p) => !p.hidden || p.group === 'Name').flatMap((p) => range(p.nibbles || 1, (i) => p.offset + i)))];
  const holds = async (api, kind, i, data) => { const got = await fetchParts(api, BUILT[kind], userAddress(kind, i)); return used(BUILT[kind]).every((k) => got[k] === data[k]); };
  const stored = async (api, kind, i, data) => (await holds(api, kind, i, data)) || tell(api);
  /** After many stores at once or a file: the first and the last write to a user memory, read back (the unit refuses all or none). */
  async function afterSend(api, msgs) {
    const w = msgs.filter(isUser).map((m) => parsed(m));
    const what = 'the user memories';
    for (const p of new Set([w[0], w.at(-1)].filter(Boolean))) {
      const a = addrToInt(p.addr), { object, base } = place(a) ?? {};
      if (!object) continue;
      const built = BUILT[object], same = new Set(used(built));
      const got = await read(api, a, p.data.length).catch(() => null);
      if (!got) return { lost: [], unread: [what] };
      for (const part of built.parts) {
        const at = a - base - (part.address - built.parts[0].address);
        for (let i = Math.max(0, -at); i < p.data.length && at + i < part.size; i++) if (same.has(part.offset + at + i) && got[i] !== p.data[i]) { tell(api, cfg.refused); return { lost: [what], unread: [] }; }
      }
    }
    return { lost: [], unread: [] };
  }
  /** The save alone: nothing can be read back from it, so one letter of the last chord's name is changed first and put back. */
  async function saveAll(api) {
    const at = userAddress('chord', USER.chord[2] - 1) + NAME_AT.chord[0];
    const [was] = await read(api, at, 1);
    const put = (v) => api.send([dt1(MODEL, api.ctx.deviceId, intToAddr(at), [v])]);
    api.send([pcMode(api.ctx, 1)]);
    const other = was === 65 ? 66 : 65;
    put(other);
    const open = (await read(api, at, 1))[0] === other;
    put(was);
    if (!open) { api.send([pcMode(api.ctx, 0)]); return tell(api); }
    try { return await saved(api, 'memories'); } finally { api.send([pcMode(api.ctx, 0)]); }
  }
  /** Save and wait. The save has no answer of its own, but the unit answers a request sent after it only when its memory is written. */
  async function saved(api, what) {
    api.send([save(api.ctx)]); api.toast?.(`The ${N} saves its ${what}. Keep it on until they are saved.`, 'info');
    try { await read(api, SYSTEM, 4, { timeout: 15000 }); } catch { api.toast?.(`The ${N} did not answer after the save. Check the connection, then save again.`, 'warn'); return false; }
    api.toast?.(`The ${N} saved its ${what}.`, 'good'); return true;
  }
  /** The save of a unit whose memories are always open. */
  const saveAlone = (api) => saved(api, 'settings');
  const parsed = (m) => parseDt1(Uint8Array.from(m), MODEL);
  const isCommand = (m) => parsed(m)?.addr[0] === COMMAND;
  const isUser = (m) => { const p = parsed(m); return !!p?.ok && p.addr[0] >= 0x20 && p.addr[0] < 0x70; };
  const tidySend = (msgs, ctx) => { const out = msgs.filter((m) => !isCommand(m) && !isDamaged(m, MODEL)); return out.some(isUser) ? keep(ctx, out) : out; };
  const fromSyx = (built, kind) => (msgs) => {
    const d = defaults(built);
    let base = null;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      const w = p?.ok && place(addrToInt(p.addr));
      if (w && w.object === kind && (base === null || w.base === base) && lay(built, d, m, w.base)) base = w.base; // the first one of a dump
    }
    return base === null ? null : d;
  };

  // cfg.gmResets: GM1, GM2 and GS put the master tune, key shift and level back, also when the unit has the mode already
  const SOUND_MODE = sysBuilt.params.find((p) => /^Sound mode$/i.test(p.label)), START = defaults(sysBuilt);
  const MASTERS = cfg.gmResets ? sysBuilt.params.filter((p) => /^Master (tune|key shift|level)$/i.test(p.label)) : [];
  const isGm = (mode) => mode >= 2 && mode <= 4;
  if (MASTERS.length) Object.assign(SOUND_MODE, { relayout: true, after: (d, v) => { if (isGm(v)) for (const p of MASTERS) d.set(START.subarray(p.offset, p.offset + (p.nibbles || 1)), p.offset); return null; } });

  // ------------------------------------------------------------------ selecting a sound
  const sysData = (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system : null);
  const setMode = (ctx, mode) => { const s = sysData(ctx); if (s) s[0] = mode; return dt1(MODEL, ctx.deviceId, intToAddr(SETUP), [mode]); };
  const inPerf = (kind) => kind === 'performance' || typeof target[kind] === 'number';
  function selectMsgs(ctx, kind, b, i) {
    const bytes = [b.msb, b.lsb, i];
    if (typeof target[kind] === 'number') { if (ctx?.loaded?.has('performance')) ctx.data.performance.set(bytes, PART[target[kind]].offset + 4); } else sysData(ctx)?.set(bytes, kind === 'performance' ? AT.perf : AT[target[kind]]);
    return [setMode(ctx, inPerf(kind) ? 1 : 0), dt1(MODEL, ctx.deviceId, intToAddr(chooser(kind)), bytes)];
  }
  const tempAt = (kind) => (kind === 'performance' ? PERF : soundAt(kind));
  const readName = (api, kind, a, opts) => read(api, a + NAME_AT[kind][0], NAME_AT[kind][1], opts).then((d) => readText(d, 0, d.length));
  const MARK = 'reading name'; // written over the name first: a sound that is not there leaves it
  const mark = (api, kind, at = tempAt(kind)) => api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(at + NAME_AT[kind][0]), Array.from(MARK.padEnd(NAME_AT[kind][1]), (c) => c.charCodeAt(0))));
  async function loadedName(api, kind, ms, at = tempAt(kind)) {
    const t0 = Date.now();
    for (;;) {
      await sleep(api.g?.demo ? 0 : 150);
      const n = await readName(api, kind, at, { timeout: 600, retries: 1 }).catch(() => MARK);
      if (n.trim() !== MARK) return n;
      if (Date.now() - t0 > ms) return null;
    }
  }
  // A patch of an expansion that is not in the unit: the GM tone with that number plays instead (JUNO-DS). One name can be the same by chance, two are not.
  const GM = BANKS.patch?.find((b) => b.msb === 121 && b.lsb === 0)?.known;
  const notThere = (b, i) => `The ${N} did not load ${b.label} ${num3(b.from + i + 1)}.${b.card ? ' Is a memory card with this bank inserted?' : b.board ? ` Is this ${typeof b.board === 'string' ? 'expansion' : 'board'} installed?` : ''}`;
  async function gmInstead(api, kind, b, i, name, ms) {
    const isGm = (k, n) => n?.trim() === GM[k]?.trim();
    if (kind !== 'patch' || !b.board || b.count < 2 || !GM || !isGm(i, name)) return false;
    const look = async (k) => { mark(api, kind); api.send(selectMsgs(api.ctx, kind, b, k)); return loadedName(api, kind, ms); };
    const j = i ? i - 1 : 1;
    if (isGm(j, await look(j))) return true;
    await look(i);
    return false;
  }
  async function selectSound(api, kind, b, i) {
    const [mode, choice] = selectMsgs(api.ctx, kind, b, i);
    api.send([mode]); // loads what the mode played last: the mark goes over that name
    mark(api, kind);
    api.send([choice]);
    const n = await loadedName(api, kind, api.g?.demo ? 0 : 3000);
    if (n === null || await gmInstead(api, kind, b, i, n, api.g?.demo ? 0 : 3000)) throw new Error(notThere(b, i));
    return n;
  }
  /** Names of a card or a board: its sounds are selected one after the other; then what was there comes back, with its edits. */
  async function scanBank(api, kind, bank, onName, stop) {
    const b = BANKS[kind][bank];
    if (b.user) { for (let i = 0; i < b.count && !stop?.(); i++) onName(i, await readName(api, kind, userAddress(kind, b.from + i))); return; }
    const at = chooser(kind);
    const [mode, before] = [await read(api, SETUP, 1), await read(api, at, 3)];
    const keep = await fetchParts(api, BUILT[kind], tempAt(kind));
    const names = [];
    try {
      for (let i = 0; i < b.count && !stop?.(); i++) {
        mark(api, kind);
        api.send(selectMsgs(api.ctx, kind, b, i));
        const n = await loadedName(api, kind, api.g?.demo ? 0 : 1500);
        if (n === null) { api.toast(i ? `${b.label} holds ${i} sounds.` : `Nothing answers in ${b.label}.`, i ? 'info' : 'warn'); break; }
        if (!i && await gmInstead(api, kind, b, i, n, api.g?.demo ? 0 : 1500)) { api.toast(notThere(b, i), 'warn'); break; }
        names[i] = n;
        onName(i, n);
      }
    } finally {
      api.send([dt1(MODEL, api.ctx.deviceId, intToAddr(at), Array.from(before)), setMode(api.ctx, mode[0])]);
      if (at >= PERF) { if (api.ctx?.loaded?.has('performance')) api.ctx.data.performance.set(before, PART[target[kind]].offset + 4); } else sysData(api.ctx)?.set(before, at - SETUP);
      await sleep(api.g?.demo ? 0 : 500);
      api.send(writeParts(BUILT[kind], keep, api.ctx.deviceId, tempAt(kind)));
    }
    if (names.length) api.g.host.device.update({ fantomNames: { ...(api.ctx.settings?.fantomNames || {}), [`${kind} ${b.msb}/${b.lsb}`]: names } });
  }
  const SAVES = cfg.autoSave ? `, and the ${N} saves it by itself${cfg.autoSave === 'alone' ? '' : '. Open its Librarian page first'}` : `, then the ${N} saves its user memories`;
  // the unit rewrites its flash right after the store and says nothing of it: the question does
  const keepOn = (label) => (cfg.autoSave === 'alone' ? { storeQuestion: (bank, i) => `Store the editor contents into ${label(bank, i)}? This replaces what is there. Keep the ${N} switched on: it saves right after the store.` } : {});
  const slotLabelOf = (kind) => (bank, i) => `${BANKS[kind][bank].label.replace(/^(USER|CARD) .*/, '$1')} ${num3((BANKS[kind][bank].plus ?? 0) + BANKS[kind][bank].from + i + 1)}`;
  const userLabel = (_bank, i) => `USER ${num3(i + 1)}`;
  const slotsOf = (kind, label) => ({
    ...keepOn(slotLabelOf(kind)),
    label,
    banks: () => BANKS[kind].map((b, i) => [i, b.label]),
    count: (bank) => BANKS[kind][bank].count,
    slotLabel: slotLabelOf(kind),
    name: nameOf(kind),
    names: (bank, ctx) => { const b = BANKS[kind][bank]; const s = b.known ?? scanned(ctx, kind, b); return b.user || !s ? null : range(b.count, (i) => s[i] ?? ''); },
    recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
    play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
    fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], i); return fetchParts(api, BUILT[kind], tempAt(kind)); },
    fetchName: async (api, bank, i) => { const b = BANKS[kind][bank]; return b.user ? readName(api, kind, userAddress(kind, b.from + i)) : b.known?.[i] ?? ''; },
    scanBank: (api, bank, onName, stop) => scanBank(api, kind, bank, onName, stop),
    scanNote: (bank) => (BANKS[kind][bank].user ? null : `The ${N} tells these names only for the sound it plays, so each one is selected in turn. What was selected comes back afterwards, with its edits.`),
    store: (bank, i, ctx, data) => keep(ctx, writeParts(BUILT[kind], data, ctx.deviceId, userAddress(kind, BANKS[kind][bank].from + i))),
    stored: (api, bank, i, data) => stored(api, kind, BANKS[kind][bank].from + i, data),
    writable: (bank) => !!BANKS[kind][bank].user,
    namesOnOpen: (bank) => !!BANKS[kind][bank].user,
    autoNames: BANKS[kind].flatMap((b, i) => (b.user ? [i] : [])),
    note: (bank) => {
      const b = BANKS[kind][bank];
      const where = kind === 'performance' ? 'in performance mode' : typeof target[kind] === 'number' ? `on part ${target[kind] + 1} of the performance` : SECOND ? `for the ${target[kind] === 'pad' ? SECOND.where : 'keyboard'} in patch mode` : 'in patch mode';
      return `Play selects it ${where}; Edit also reads it.${b.user ? ` Store writes the editor's sound into this memory${SAVES}.` : b.card ? ' Needs a memory card with this bank.' : b.board ? ` Needs this ${typeof b.board === 'string' ? 'expansion' : 'board'} in the unit.` : ''}`;
    },
  });
  const targetOf = (kind, title) => ({
    label: 'Edit', title,
    options: () => [...(SECOND ? [['kbd', 'Patch mode: keyboard'], ['pad', `Patch mode: ${SECOND.where}`]] : [['kbd', 'Patch mode']]), ...range(PARTS, (p) => [String(p), `Performance part ${p + 1}`])],
    value: () => String(target[kind]),
    set: (v) => { target[kind] = /^\d/.test(v) ? Number(v) : v; },
  });

  // ------------------------------------------------------------------ arpeggios, rhythm patterns, chords, rhythm groups
  function styleMsgs(ctx, kind, preset, i) {
    const s = STYLE[kind];
    const perf = target.style === 'perform' && s.perf !== undefined;
    const bytes = [preset, ...(s.wide ? [i >> 4, i & 15] : [i])];
    const obj = perf ? 'performance' : 'system';
    const known = ctx?.loaded?.has(obj);
    if (known) ctx.data[obj].set(bytes, perf ? perfBuilt.parts.find((p) => p.fw === 'perfCtl').offset + s.perf : s.setup);
    return [dt1(MODEL, ctx.deviceId, intToAddr(perf ? CTL + s.perf : SETUP + s.setup), bytes), ...(known && kind === 'group' ? afterGroup[obj]?.(ctx, ctx.data[obj]) ?? [] : [])];
  }
  /** Select a preset and wait for it; its name, null: the unit did not load it. It loads when its number changes, so another one goes first. */
  async function loadPreset(api, kind, i) {
    const at = STYLE[kind][target.style], wait = api.g?.demo ? 0 : 300;
    api.send(styleMsgs(api.ctx, kind, 1, i ^ 1));
    await sleep(wait);
    mark(api, kind, at);
    api.send(styleMsgs(api.ctx, kind, 1, i));
    await sleep(wait);
    return loadedName(api, kind, api.g?.demo ? 0 : 2000, at);
  }
  /** Names no list has: each preset is selected in turn; the selection and what was being edited come back. */
  async function scanStyles(api, kind, bank, count, onName, stop) {
    if (!bank) { for (let i = 0; i < count && !stop?.(); i++) onName(i, await readName(api, kind, userAddress(kind, i))); return; }
    const probe = parseDt1(Uint8Array.from(styleMsgs(api.ctx, kind, 1, 0)[0]), MODEL); // where the selection is
    const at = addrToInt(probe.addr), before = await read(api, at, probe.data.length), keep = await fetchParts(api, BUILT[kind]);
    const names = [];
    try {
      for (let i = 0; i < count && !stop?.(); i++) {
        const name = await loadPreset(api, kind, i);
        if (name === null) { api.toast?.(`The ${N} did not load preset ${num3(i + 1)}.`, 'warn'); break; }
        names[i] = name; onName(i, name);
      }
    } finally {
      api.send(styleMsgs(api.ctx, kind, before[0], before.length > 2 ? before[1] * 16 + before[2] : before[1]));
      await sleep(api.g?.demo ? 0 : 300);
      api.send(writeParts(BUILT[kind], keep, api.ctx.deviceId));
    }
    if (names.length) api.g.host.device.update({ fantomNames: { ...(api.ctx.settings?.fantomNames || {}), [`preset ${kind}`]: names } });
  }
  /** Presets only: play and edit; what is edited is kept in the library or a file. */
  function presetSlots(kind, label, n) {
    const named = PRESETS[kind].length > 0;
    return {
      label, banks: () => [[0, 'PRESET']], count: () => n, slotLabel: (_bank, i) => `PRESET ${num3(i + 1)}`, name: nameOf(kind),
      names: () => (named ? PRESETS[kind] : null), recall: (_bank, i, ctx) => styleMsgs(ctx, kind, 1, i),
      fetch: async (api, _bank, i) => { if (await loadPreset(api, kind, i) === null) throw new Error(`The ${N} did not load preset ${num3(i + 1)}.`); return fetchParts(api, BUILT[kind]); },
      fetchName: async (_api, _bank, i) => PRESETS[kind][i] ?? '', writable: () => false, autoNames: [], namesOnOpen: () => false,
      note: () => `Play selects it. The ${N} has no user memory for these: keep your own as a file or in the library.`,
    };
  }
  /** User memories the unit cannot be told to select: Play writes the sound to where the one in use lies. */
  const memorySlots = (kind, label) => ({
    label, banks: () => [[0, 'USER']], count: () => USER[kind][2], slotLabel: userLabel, name: nameOf(kind), ...keepOn(userLabel),
    play: async (api, _bank, i) => api.send(writeParts(BUILT[kind], await fetchParts(api, BUILT[kind], userAddress(kind, i)), api.ctx.deviceId)),
    fetch: (api, _bank, i) => fetchParts(api, BUILT[kind], userAddress(kind, i)), fetchName: (api, _bank, i) => readName(api, kind, userAddress(kind, i)),
    store: (_bank, i, ctx, data) => keep(ctx, writeParts(BUILT[kind], data, ctx.deviceId, userAddress(kind, i))), stored: (api, _bank, i, data) => stored(api, kind, i, data),
    writable: () => true, autoNames: [0], namesOnOpen: () => true,
    note: () => `Play copies it to where the ${N} keeps the one in use. Store writes the editor's version into this memory${SAVES}.`,
  });
  const MULTISAMPLES = () => {
    const { init, params, size, toSyx, fromSyx } = syx('multi'), { play, ...slots } = memorySlots('multi', 'Multisamples');
    return multisamplePage({
      built: multiBuilt, id: USER_ID, most: MS.samples, played: false, init, params, size, toSyx, fromSyx, name: nameOf('multi'), setName: setXvName, nameField: nameFieldOf(multiBuilt),
      note: MS.note, actions: [sampleNamesAction({ N, MODEL })],
      slots: { ...slots, storeQuestion: (bank, i) => `Store the editor contents into ${userLabel(bank, i)}? This replaces what is there. ${MS.keep}`, note: () => `Store writes the editor's version into this memory. ${MS.keep}` },
    }).page;
  };
  const styleSlots = (kind, label) => {
    const n = styleCount(kind);
    if (!USER[kind]) return presetSlots(kind, label, n);
    return {
      ...keepOn(userLabel), label, banks: () => [[0, 'USER'], [1, 'PRESET']], count: () => n, slotLabel: (bank, i) => `${bank ? 'PRESET' : 'USER'} ${num3(i + 1)}`,
      name: nameOf(kind), names: (bank, ctx) => { const l = bank ? range(n, (i) => presetName(kind, i, ctx)) : []; return l.some(Boolean) ? l.map((x) => x ?? '') : null; },
      recall: (bank, i, ctx) => styleMsgs(ctx, kind, bank, i),
      fetch: async (api, bank, i) => {
        if (!bank) { api.send(styleMsgs(api.ctx, kind, bank, i)); return fetchParts(api, BUILT[kind], userAddress(kind, i)); }
        if (await loadPreset(api, kind, i) !== null) return fetchParts(api, BUILT[kind]);
        throw new Error(`The ${N} did not load preset ${num3(i + 1)}. Is it in ${target.style === 'patch' ? 'patch' : 'performance'} mode?`);
      },
      fetchName: async (api, bank, i) => (bank ? presetName(kind, i, api.ctx) ?? '' : readName(api, kind, userAddress(kind, i))),
      ...(PRESETS[kind].length ? {} : { scanBank: (api, bank, onName, stop) => scanStyles(api, kind, bank, n, onName, stop), scanNote: (bank) => (bank ? `The ${N} tells these names only for the ${label.toLowerCase().replace(/s$/, '')} in use, so each one is selected in turn. What was selected comes back afterwards.` : null) }),
      store: (_bank, i, ctx, data) => keep(ctx, writeParts(BUILT[kind], data, ctx.deviceId, userAddress(kind, i))),
      stored: (api, _bank, i, data) => stored(api, kind, i, data),
      writable: (bank) => !bank, autoNames: [0], namesOnOpen: (bank) => !bank,
      note: (bank) => `Play selects it.${bank ? '' : ` Store writes the editor's version into this memory${SAVES}.`}`,
    };
  };
  const styleTarget = {
    label: 'Edit', title: 'Each mode plays its own', options: () => [['patch', 'Patch mode'], ['perform', 'Performance mode']],
    value: () => target.style, set: (v) => { target.style = v; },
  };

  const editTarget = cfg.oneStyle ? {} : { target: styleTarget };

  // ------------------------------------------------------------------ simulator (demo mode, tests)
  function simulate() {
    const mem = new Map();
    const put = (kind, to, d, name) => {
      const built = BUILT[kind];
      for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(to + p.address - built.parts[0].address + i, d[p.offset + i]);
      if (name) for (let i = 0; i < NAME_AT[kind][1]; i++) mem.set(to + NAME_AT[kind][0] + i, name.charCodeAt(i) || 32);
    };
    const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
    const copy = (kind, from, to) => { const built = BUILT[kind]; for (const p of built.parts) for (let i = 0; i < p.size; i++) { const o = p.address - built.parts[0].address + i; mem.set(to + o, mem.get(from + o)); } };
    for (const kind of Object.keys(USER)) range(USER[kind][2], (i) => put(kind, userAddress(kind, i), D[kind], `${{ performance: 'Perform', rhythm: 'Drums', pattern: 'Pattern', group: 'Group', multi: 'Multi' }[kind] ?? LABEL[kind].split(' ')[0]} ${num3(i + 1)}`));
    let [saves, pc] = [0, 0];
    const sim = { refuse: false, samples: SAMPLE && simulatedAudio({ MODEL, init: SAMPLE.init }) }; // refuse: a unit whose user memories stay closed
    const at3 = (a) => [mem.get(a), mem.get(a + 1), mem.get(a + 2)];
    function load(kind, [msb, lsb, pc], to) { // the simulated unit has no boards and no card
      const b = BANKS[kind][bankIndex(kind, msb, lsb)];
      if (!b || pc >= b.count) return;
      if (typeof b.board === 'string' && kind === 'patch' && GM) return put(kind, to, D[kind], GM[pc]); // it has no expansion
      if (b.user) copy(kind, userAddress(kind, b.from + pc), to); else if (b.known?.[pc]) put(kind, to, D[kind], b.known[pc]);
    }
    const sound = (three, base) => { const kind = kindOfBank(three[0], three[1]); if (kind) load(kind, three, base + (kind === 'rhythm' ? RHYTHM_AT : 0)); };
    const loadParts = () => PART.forEach((p, n) => sound(at3(p.address + 4), partSound(n)));
    function loadStyle(kind, at, to) { const [bank, a, b] = at3(at); const i = STYLE[kind].wide ? a * 16 + b : a; if (bank) put(kind, to, D[kind], PRESETS[kind][i] ?? `Preset ${kind} ${num3(i + 1)}`); else copy(kind, userAddress(kind, i), to); }
    put('system', SETUP, D.system);
    put('performance', PERF, D.performance, 'Demo Perform');
    for (const at of [PLAY.kbd, ...(SECOND ? [PLAY.pad] : []), ...range(PARTS, partSound)]) { put('patch', at, D.patch, 'Demo Patch'); put('rhythm', at + RHYTHM_AT, D.rhythm, 'Demo Drums'); }
    for (const kind of Object.keys(STYLE)) for (const m of ['patch', 'perform']) put(kind, STYLE[kind][m], D[kind], `Demo ${LABEL[kind]}`);
    for (const x of EXTRA) put(x.kind, x.at, D[x.kind], `Demo ${x.label}`.slice(0, 12));
    const touches = (a, n, from, size = 3) => a < from + size && a + n > from;
    return Object.assign(sim, {
      mem, saves: () => saves, pcMode: () => pc,
      handle(d) {
        if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 ? [] : null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, ...cfg.identity, 0xf7]];
        if (d[1] !== 0x41 || !MODEL.every((b, i) => d[3 + i] === b)) return null;
        const op = 3 + MODEL.length, reply = (addr, data) => dt1(MODEL, d[2], addr, data);
        if (d[op] === 0x12) {
          const p = parseDt1(d, MODEL);
          if (!p?.ok) return [];
          if (SAMPLE && p.addr[0] === COMMAND && p.addr[1]) return sim.samples.dt1(p, reply) ?? [];
          const [a, n] = [addrToInt(p.addr), p.data.length];
          const open = (pc || cfg.autoSave) && !sim.refuse;
          if (p.addr[0] === COMMAND) { if (cfg.autoSave) return []; if (a === addrToInt(PC_MODE)) pc = p.data[0]; else if (open && a === addrToInt(SAVE) && p.data[0] === 1) saves++; return []; }
          if (isUser(d) && !open) return [];
          if (isUser(d) && cfg.autoSave) saves++;
          p.data.forEach((b, i) => { if (mem.has(a + i)) mem.set(a + i, b); });
          if (touches(a, n, SETUP, 1) && isGm(mem.get(SETUP))) for (const p of MASTERS) for (let i = 0; i < (p.nibbles || 1); i++) mem.set(p.address + i, START[p.offset + i]);
          if (touches(a, n, SETUP + AT.kbd)) sound(at3(SETUP + AT.kbd), PLAY.kbd);
          if (SECOND && touches(a, n, SETUP + AT.pad)) sound(at3(SETUP + AT.pad), PLAY.pad);
          if (touches(a, n, SETUP + AT.perf)) { load('performance', at3(SETUP + AT.perf), PERF); loadParts(); }
          PART.forEach((q, i) => { if (touches(a, n, q.address + 4)) sound(at3(q.address + 4), partSound(i)); });
          for (const [kind, s] of Object.entries(STYLE)) {
            const size = s.wide ? 3 : 2;
            if (touches(a, n, SETUP + s.setup, size)) loadStyle(kind, SETUP + s.setup, s.patch);
            if (s.perf !== undefined && touches(a, n, CTL + s.perf, size)) loadStyle(kind, CTL + s.perf, s.perform);
          }
          return [];
        }
        if (d[op] === 0x11) {
          if (MS && d[op + 1] === COMMAND) return simulatedNames(Array.from(d.slice(op + 1, op + 5)), Array.from(d.slice(op + 5, op + 9)), reply);
          if (SAMPLE && d[op + 1] === COMMAND) return sim.samples.rq1(Array.from(d.slice(op + 1, op + 5)), Array.from(d.slice(op + 5, op + 9)), reply) ?? [];
          const a = addrToInt(Array.from(d.slice(op + 1, op + 5)));
          const size = addrToInt(Array.from(d.slice(op + 5, op + 9)));
          const out = []; // block by block, gaps skipped
          for (let i = 0; i < size;) { const run = []; while (run.length < 128 && i < size && mem.has(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
          return out;
        }
        return [];
      },
    });
  }

  const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    const at = 4 + MODEL.length;
    if (p) { const a = addrToInt(p.addr); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${p.addr[0] === COMMAND ? ': command' : place(a) ? `: ${place(a).label}` : ''}${p.ok ? '' : ' checksum error'}`; }
    if (isOurs(raw) && raw[at - 1] === 0x11) return `${N} RQ1 ${hex4(addrToInt(Array.from(raw.slice(at, at + 4))))} size ${addrToInt(Array.from(raw.slice(at + 4, at + 8)))}`;
    return null;
  }
  /** A SysEx file split into the memories it holds (Branch Library). */
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      const a = p?.ok ? addrToInt(p.addr) : null;
      const w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      const it = items.get(w.key);
      it.msgs.push(m);
      const [at, n] = NAME_AT[w.object] ?? [];
      const k = at === undefined ? -1 : w.base + at - a;
      if (k >= 0 && k + n <= p.data.length) it.name = readText(p.data, k, n);
    }
    return [...items.values()];
  }

  // ------------------------------------------------------------------ the shared library
  const names = WAVES.flat();
  const TR = xvTranslator({ patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt }, {
    id, name: N, parts: PART, partCount: PARTS, family: 'roland-fantom', sameBlocks: true, ownBoards: !!cfg.waveIds?.srx, rhythmBanks: [86, 92, 120],
    waves: { id: 1, names, synth: SYNTH, at: (i) => (i < WAVES[0].length ? [0, 1, i + 1] : [0, 2, i - WAVES[0].length + 1]), nameOf: (type, g, n) => (type === 0 && g ? (WAVES[g - 1] ?? WAVES[0])[n - 1] ?? null : null) },
    mfx: { flanger: 24, phaser: 11, tremolo: 17, rotary: 21, eq: 1, delay: 43, reverb: 64, overdrive: 35, distortion: 36 },
    chorus: { rate: 5, rateMax: 200, depth: 7 }, delay: { time: [2, 5, 8], off: [1, 4, 7], feedback: 10 },
  });
  // the keys of a part are its zone's here; the shared code writes them where the XV has them, bytes the unit does not use
  const [LOW, ZLOW] = [23, ZONE[0] && perfBuilt.params.find((p) => p.key === 'z0_8').offset - ZONE[0].offset];
  function perfToCommon(d) {
    const c = TR.perfToCommon(d);
    if (ZONE[0]) c.parts.forEach((p, i) => { [p.low, p.high] = d.slice(ZONE[i].offset + ZLOW, ZONE[i].offset + ZLOW + 2); });
    return c;
  }
  function perfFromCommon(c, base) {
    const r = TR.perfFromCommon(c, base);
    if (ZONE[0]) PART.forEach((p, i) => { const [lo, hi] = r.data.slice(p.offset + LOW, p.offset + LOW + 2); if (lo !== 0 || hi !== 127) { r.data.set([lo, hi], ZONE[i].offset + ZLOW); r.data.set([0, 127], p.offset + LOW); } });
    return r;
  }

  const syx = (kind, memory = false) => {
    const built = BUILT[kind];
    return {
      init: () => defaults(built), params: built.params, size: built.size,
      receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
      sendAll: { label: `Send to ${N}`, memory, build: (d, ctx) => [...writeParts(built, d, ctx.deviceId), ...(afterGroup[kind]?.(ctx, d) ?? [])] }, // the group in the block chose other sounds
      toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(),
      fromSyx: fromSyx(built, kind), fetch: (api) => fetchParts(api, built),
    };
  };
  const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
  const PLURAL = Object.fromEntries(Object.entries({ patch: 'User patches', performance: 'User performances', rhythm: `User ${kitWord}s`, arp: 'User arpeggios', pattern: 'User rhythm patterns', chord: 'User chords', group: 'User rhythm groups', multi: 'User multisamples', ...Object.fromEntries(EXTRA.map((x) => [x.kind, x.plural])) }).filter(([k]) => USER[k]));
  const dumpOf = (kind) => range(USER[kind][2], (i) => ({ label: `User ${LABEL[kind].toLowerCase()} ${num3(i + 1)}`, entry: PLURAL[kind], group: PLURAL[kind], ...(kind === 'multi' ? { optional: PLURAL[kind] } : {}), bytes: ask(userAddress(kind, i), USER[kind][1]) }));
  const kinds = Object.keys(PLURAL);
  const styleName = (kind) => {
    const keys = BUILT[kind].params.filter((p) => p.group === 'Name').map((p) => p.key);
    const f = byteName({ at: STYLE[kind].name, length: 16 });
    return { nameField: { ...f, chars: charRange(32, 126), group: 'Name', help: NAME_HELP, send: (d, ctx, before) => paramChanges(BUILT[kind], keys, d, ctx, before) }, setName: (d, s) => { for (let i = 0; i < 16; i++) d[STYLE[kind].name + i] = Math.max(32, Math.min(126, String(s ?? '').charCodeAt(i) || 32)); } };
  };
  const steps = (what) => ({ steps: { lanes: { '': 'Velocity' }, end: (d) => d[0] * 16 + d[1] }, wide: true, note: what });
  const stepCards = Object.fromEntries(range(16, (n) => [`Note ${n + 1}`, steps('How hard each step plays the note. A dash is a rest, TIE holds the step before. Steps after End step do not play.')]));
  const LFO_CARD = { 'LFO step': { wide: true, note: 'The level of each step when an LFO has the STEP waveform, from -36 to +36.', steps: { lanes: { LFO: 'Level' }, zero: { LFO: 64 } } } };
  const CTL_CARD = { note: `Stored with the ${kitWord}, but not in the maker's address list. The unit may not use these settings.` };
  const G = (...groups) => groups;
  const STORE = 'Another selection replaces it: Store keeps it in a user memory.';

  const def = {
    unitSetup: cfg.unitSetup, coverage: cfg.coverage,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 25,
    // the unit takes its time to load a sound and to save its user memories
    gapAfter: (raw) => {
      const p = isOurs(raw) ? parseDt1(raw, MODEL) : null;
      if (!p?.ok) return 0;
      const [a, n] = [addrToInt(p.addr), p.data.length];
      if (a === addrToInt(SAVE)) return 10000;
      if (a === addrToInt(PC_MODE)) return 1000; // the page opens or closes
      if (a >= SETUP && a < SETUP + 10) return 150;
      return PART.some((q) => a < q.address + 7 && a + n > q.address + 4) ? 150 : 0;
    },
    ...cfg.def,
    speedTest: { target: { object: 'patch', label: 'Patch' } },
    describe, simulate, libraryItems, tidySend, afterSend,
    skipOnSend: (m) => (isCommand(m) ? 'command' : isDamaged(m, MODEL) ? DAMAGED : null),
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && cfg.answers(Array.from(raw.slice(6, 14))),
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
    isOwn: isOurs,
    isRequest: (raw) => isOurs(raw) && raw[3 + MODEL.length] === 0x11,
    fullDump: ['System', ...kinds.flatMap(dumpOf), 'Performance being played', 'Sounds of patch mode', ...range(PARTS, (p) => ({ request: `Sound of part ${p + 1}`, entry: 'Sounds of the parts' }))],
    objects: [
      {
        key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...syx('patch'),
        category: (d) => categoryFromRoland(d[12]), setCategory: (d, c) => TR.setCategory(d, c),
        setName: setXvName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
        sections: [{ key: 'common', label: 'Common' }, { key: 'tmt', label: 'Tone mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` })), { key: 'mfx', label: 'Effects' }],
        cols: 3, groupInfo: { ...ENVELOPES, ...LFO_CARD }, layout: cardOrder(patchBuilt, [...TONE_CARDS.slice(0, 11), 'LFO step', ...TONE_CARDS.slice(11)]), name: nameOf('patch'), nameField: nameFieldOf(patchBuilt),
        generator: {
          exclude: ['Output', 'MIDI and controllers'],
          parts: [{ key: 'wave', label: 'Waves', groups: G('Wave') }, { key: 'mix', label: 'Tone mix', groups: G('Structure', 'Tone 1', 'Tone 2', 'Tone 3', 'Tone 4') }, { key: 'pitch', label: 'Pitch', groups: G('Pitch') }, { key: 'filter', label: 'Filter', groups: G('Filter') },
            { key: 'amp', label: 'Amplifier', groups: G('Amplifier', 'Pan') }, { key: 'lfo', label: 'LFOs', groups: G('LFO 1', 'LFO 2', 'LFO step') }, { key: 'fx', label: 'Effects', groups: G('MFX', 'Chorus', 'Reverb') }],
        },
        target: targetOf('patch', 'The patch of patch mode, or the one a performance part plays'),
        note: `Edits the patch being played, heard at once. ${STORE}`,
        slots: slotsOf('patch', 'Patches'),
      },
      {
        key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', autoLoad: true, ...syx('performance'),
        setName: setXvName, toCommon: perfToCommon, fromCommon: perfFromCommon,
        sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, ...(ZONE[0] ? [{ key: 'zones', label: 'Zones' }] : []), { key: 'ctl', label: cfg.oneStyle ? 'Arpeggio' : 'Controllers' }, { key: 'midi', label: 'MIDI by channel' }, ...range(PARTS, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
        sectionLabel: 'Part', cols: 3, name: nameOf('performance'), nameField: nameFieldOf(perfBuilt),
        multi: {
          page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
          columns: [
            { label: 'Receive', params: ['Receive switch'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' },
            { label: 'Patch', params: ['Patch Bank', 'Patch Number'], role: 'patch' }, { label: 'Level', params: ['Part level'] }, { label: 'Pan', params: ['Part pan'] },
          ],
          note: `The ${N} plays these parts in performance mode (System page: Sound mode PERFORM). A ${KIT.split(' ')[0]} bank gives a part a ${kitWord}. Store the performance to keep the setup.`,
        },
        note: `Edits the performance being played. To edit the sound of a part, choose the part under Edit on the Patch or ${KIT} page.`,
        slots: slotsOf('performance', 'Performances'),
      },
      {
        key: 'rhythm', page: KIT, icon: '▤', label: KIT, ...syx('rhythm'),
        setName: setXvName, toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
        sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, { key: 'ctl', label: 'Controllers' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `Key ${k} ${noteName(k)}` }))],
        sectionLabel: 'Key', cols: 3, groupInfo: { ...ENVELOPES, 'D Beam': CTL_CARD, 'Knobs and switches': CTL_CARD, Pattern: CTL_CARD }, layout: cardOrder(rhythmBuilt, TONE_CARDS), name: nameOf('rhythm'),
        nameField: [nameFieldOf(rhythmBuilt), ...KEYS.map((k, i) => {
          const keys = rhythmBuilt.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
          return { ...byteName({ at: rhythmBuilt.parts[4 + i].offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Key name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(rhythmBuilt, keys, d, ctx, before) };
        })],
        target: targetOf('rhythm', `The ${kitWord} of patch mode, or the one a performance part plays`),
        note: `Edits the ${kitWord} being played, one key at a time, with up to four waves on each key. ${STORE}`,
        slots: slotsOf('rhythm', `${KIT}s`),
      },
      {
        key: 'arp', page: 'Arpeggio', icon: '⋰', label: 'Arpeggio', mainlib: false, ...syx('arp'), ...styleName('arp'), name: nameOf('arp'),
        sections: [{ key: 'notes', label: 'Notes' }], cols: 3, groupInfo: stepCards, ...editTarget,
        note: 'Up to 16 notes and 32 steps. The notes give the order; the keys you hold give the pitches.', slots: styleSlots('arp', 'Arpeggios'),
      },
      {
        key: 'pattern', page: 'Rhythm pattern', icon: '◍', label: 'Rhythm pattern', mainlib: false, ...syx('pattern'), ...styleName('pattern'), name: nameOf('pattern'),
        sections: [{ key: 'notes', label: 'Notes' }], cols: 3, groupInfo: stepCards,
        note: 'Up to 16 keys of the ' + kitWord + ' and 32 steps.', slots: styleSlots('pattern', 'Rhythm patterns'),
      },
      {
        key: 'group', page: 'Rhythm group', icon: '⊞', label: 'Rhythm group', mainlib: false, ...syx('group'), ...styleName('group'), name: nameOf('group'),
        sections: [{ key: 'pads', label: SECOND ? 'Pads' : 'Notes' }], cols: 4, ...editTarget,
        note: cfg.groupNote ?? 'What each pad plays: a note or a rhythm pattern.', slots: styleSlots('group', 'Rhythm groups'),
      },
      {
        key: 'chord', page: 'Chord', icon: '♫', label: 'Chord', mainlib: false, ...syx('chord'), ...styleName('chord'), name: nameOf('chord'),
        sections: [{ key: 'notes', label: 'Notes' }], cols: 3, ...editTarget,
        note: 'The notes one key plays in the chord memory.', slots: styleSlots('chord', 'Chords'),
      },
      ...EXTRA.map((x) => ({
        key: x.kind, page: x.label, icon: x.icon, label: x.label, mainlib: false, ...syx(x.kind), sections: [{ key: 'common', label: x.label }], cols: 3, name: nameOf(x.kind),
        nameField: nameFieldOf(x.built), setName: setXvName, note: x.note, slots: memorySlots(x.kind, x.plural),
      })),
      ...(MS ? [MULTISAMPLES()] : []),
      ...(SAMPLE ? [SAMPLE] : []),
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...syx('system'), cols: 3,
        sections: [{ key: 'setup', label: 'Setup' }, { key: 'system', label: 'System' }, { key: 'mastering', label: 'Mastering' }, { key: 'input', label: 'External input' }, ...(fw.ROWS.sysCtl ? [{ key: 'ctl', label: 'Controllers' }] : [])],
        ...(cfg.autoSave === 'alone' ? { actions: [{ label: 'Save on the unit', title: 'Keeps the system settings after power off. This command is not in the manual.', run: saveAlone }] } : cfg.autoSave ? {} : { actions: [{ label: 'Save on the unit', title: 'Keeps the system settings and all user memories after power off', run: saveAll }] }),
        note: `Sound mode and Sounds are what the unit plays now: changing them switches it. The other settings last until power off, unless ${cfg.autoSave === 'alone' ? 'you save them or store a user memory' : cfg.autoSave ? 'the unit saves them: it does so with the next user memory you store' : 'you save them'}.`,
      },
    ],
    requests: [
      { label: 'System', bytes: (ctx) => [...ask(SETUP, A('00 01 00 00'))(ctx), ...ask(SYSTEM, A('00 01 00 00'))(ctx)] }, { label: 'Performance being played', bytes: ask(PERF, A('00 01 00 00')) },
      { label: 'Sounds of patch mode', bytes: ask(PLAY.kbd, A(SECOND ? '00 40 00 00' : '00 20 00 00')) },
      ...range(PARTS, (p) => ({ label: `Sound of part ${p + 1}`, bytes: ask(partSound(p), A('00 20 00 00')) })),
      ...kinds.map((k) => ({ label: PLURAL[k], bytes: ask(USER[k][0], USER[k][2] * USER[k][1]) })),
    ],
    templates: [
      { label: 'Patch mode', bytes: (ctx) => setMode(ctx, 0) }, { label: 'Performance mode', bytes: (ctx) => setMode(ctx, 1) },
      { label: 'GM System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7] }, { label: 'GM2 System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x03, 0xf7] },
    ],
  };
  if (cfg.noChord) def.objects = def.objects.filter((o) => o.key !== 'chord');
  return { def, _test: { id, MODEL, BUILT, BANKS, WAVES, USER, STYLE, PRESETS, PART, ZONE, defaults, place, target, partSound, PLAY, RHYTHM_AT, PERF, SETUP, SYSTEM, KEYS, SAVE, PC_MODE, SECOND, autoSave: !!cfg.autoSave, used, userAddress, selectMsgs, styleMsgs, writeParts, readParam } };
}
