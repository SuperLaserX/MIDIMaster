// The classic Korg TRITON design: the edit commands of the UTILITY menus (Parameter Guides; the values from the OS), on the editor's
// copy, then sent as the unit takes it. The commands that are the same bytes as the microX's (scales, drum kits, keys,
// steps, LFOs) are that module's (korg-microx-commands.js).
//
//   PROG      Copy Oscillator, Swap Oscillator, Swap LFO 1&2, Copy Arpeggiator, Copy / Swap Insert Effect, Copy / Swap
//             Master Effect (an EXB-MOSS program: the arpeggiator and effect commands)
//   COMBI     Detune BPM Adj., Copy Arpeggiator, the effect commands
//   MULTI     (the TRITON: SEQ, songs) Copy From Multi (Without Patterns), Copy From Combi (with Effects, To Track 1-8 / 9-16), GM Initialize,
//             Detune BPM Adj., Copy Arpeggiator, the effect commands
//   GLOBAL    Copy Scale, Copy Drum Kit, Copy Key Setup, Copy Arpeggio Pattern, Initialize Steps, Copy / Delete / Insert /
//             Rotate Step
// (Write, Rename and Dump are the slots, the name boxes and the Branch Library; Select by Category the program lists.
// Solo Selected Timbre / Track, Memory Status, Delete Multi, the template multis, Copy From Multi's pattern data and Load
// Preload Data work on the unit only.)

import {
  copyScale, copyDrumKit, copyKeySetup, copyPattern, initializeSteps, copySteps, deleteStep, insertStep, rotateSteps, swapLfos,
} from './korg-microx-commands.js';
import { banksFor, perModel, TRITON_RACK, BANK_F, BANK_G, BANK_GD, noteName, pad } from './korg-triton-model.js';
import { midiFor } from './korg-triton-midi.js';
import { objectsFor } from './korg-triton-objects.js';
import * as S from './korg-triton-seq.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { copyKarmaModule, initKarmaModule, copyScene, swapScenes, modulesOf, LETTER } from './korg-karma-params.js';
import { KARMA_AT, KARMA_PART } from './korg-karma-codec.js';

/** The UTILITY commands of a model. */
export const commandsFor = perModel((MODEL) => {
  const { PROGRAM_BANKS, COMBI_BANKS, programLabel, programName, combiLabel, kitLabel, arpLabel, fieldOfBank } = banksFor(MODEL);
  const { msg, marked, dumpData, askSeq, ask, serial, KIND, unit } = midiFor(MODEL);
  const { BLOCKS, loadEffectDefaults, isDouble, PART_AT, PART_SIZE } = objectsFor(MODEL);
  const { SEQ_MAX, joinSeq, splitSeq, multiRecord } = S.seqFor(MODEL);
  const W = MODEL.words;
  
  const SIZE = MODEL.size;
  const WHO = MODEL.name;
  const block = (key) => BLOCKS.find((b) => b.key === key);
  /** A program object's kind: bank F's are the EXB-MOSS programs. */
  const programObject = (bank) => (bank === BANK_F ? 'mossprogram' : 'program');

  // ------------------------------------------------------------------ reading stored items
  const READ = {
    program: (ctx, bank, n) => [msg.programsRequest(ctx, KIND.one, bank, n), 0x4c],
    mossprogram: (ctx, bank, n) => [msg.programsRequest(ctx, KIND.one, BANK_F, n), 0x4c],
    combination: (ctx, bank, n) => [msg.combisRequest(ctx, KIND.one, bank, n), 0x4d],
    drumkit: (ctx, _b, n) => [msg.kitRequest(ctx, n), 0x52],
    arppattern: (ctx, _b, n) => [msg.arpRequest(ctx, n), 0x69],
  };
  /** One stored item, read from the unit (inside a serial job). */
  async function readStoredNow(api, object, bank, n) {
    const [bytes, want] = READ[object](api.ctx, bank, n);
    const size = SIZE[object];
    const d = dumpData(await ask(api, bytes, want, size));
    if (d.length < size) throw new Error(`The ${WHO} sent a short ${object} dump.`);
    return d.slice(0, size);
  }
  const readStored = serial(readStoredNow);
  /** The multi memory whole (inside a serial job); how long it is depends on the multis' pattern data. */
  async function readSeqNow(api) {
    const { seq, extra } = await askSeq(api, SEQ_MAX);
    const d = dumpData(seq);
    if (d.length < S.HEAD) throw new Error(`The ${WHO} sent a short ${W.memory} dump.`);
    return joinSeq(d, extra && dumpData(extra));
  }
  /** The messages that carry the memory: a 48, on the STUDIO between a 6E and a 6F, on the Extreme with its mark first. */
  function seqMessages(ctx, image) {
    const { seq, extra } = splitSeq(image);
    const m = msg.seq(ctx, seq, S.seqSize(seq));
    if (!extra) return [m];
    const three = [msg.songsFollow(ctx), m, msg.songExtras(ctx, extra)];
    return MODEL.valve ? [msg.valveFollows(ctx), ...three] : three;
  }

  // ------------------------------------------------------------------ source choices
  const nameIn = (ctx, object, bank, i) => String(ctx?.names?.[object]?.get?.(`${bank}:${i}`) ?? '').trim();
  const withName = (label, name) => (name ? `${label} ${name}` : label);
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  /** Stored items as select options {value 'object:bank:n', label}. The EXB banks hold programs and combinations only
   *  when their memory was loaded, but the unit always has them. */
  function storedChoices(ctx, object) {
    switch (object) {
      case 'program': return PROGRAM_BANKS.flatMap((b) => list(128, (i) => ({ value: `program:${b}:${i}`, label: withName(`Program ${programLabel(b, i)}`, programName(ctx, b, i)) })));
      case 'mossprogram': return unit.moss === false ? [] : list(128, (i) => ({ value: `mossprogram:${BANK_F}:${i}`, label: withName(`Program ${programLabel(BANK_F, i)}`, programName(ctx, BANK_F, i)) }));
      case 'combination': return COMBI_BANKS.flatMap((b) => list(128, (i) => ({ value: `combination:${b}:${i}`, label: withName(`Combination ${combiLabel(b, i)}`, nameIn(ctx, 'combination', b, i)) })));
      case 'multi': return list(MODEL.multis, (i) => ({ value: `multi:0:${i}`, label: withName(`${W.One} ${W.slot}${pad(i)}`, nameIn(ctx, 'multi', 0, i)) }));
      case 'drumkit': return list(MODEL.kits, (i) => ({ value: `drumkit:0:${i}`, label: withName(kitLabel(i), nameIn(ctx, 'drumkit', 0, i)) }));
      case 'arppattern': return list(MODEL.arpUsers, (i) => ({ value: `arppattern:0:${i}`, label: withName(arpLabel(i + 5), nameIn(ctx, 'arppattern', 0, i)) }));
      default: return [];
    }
  }
  const readMulti = serial(async (api, n) => {
    api.g.setBusy?.(1, `Reading the ${WHO}'s ${W.many}`);
    try {
      const rec = multiRecord(await readSeqNow(api), n);
      if (!rec) throw new Error(`${W.One} ${W.slot}${pad(n)} is empty on the ${WHO}.`);
      return rec;
    } finally { api.g.setBusy?.(0); }
  });
  /** The item a choice names: the editor's copy ('edit:object') or a stored one read from the unit. */
  async function source(api, choice) {
    const [a, b, c] = String(choice).split(':');
    if (a === 'edit') {
      const d = api.g?.objectData?.[b];
      if (!d) throw new Error(`The editor has no ${WORD[b]} yet: open its page first.`);
      return { object: b, data: Uint8Array.from(d) };
    }
    return { object: a, data: a === 'multi' ? await readMulti(api, Number(c)) : await readStored(api, a, Number(b), Number(c)) };
  }
  const WORD = { program: 'program', mossprogram: 'EXB-MOSS program', combination: 'combination', multi: W.one, drumkit: 'drum kit' };
  const editChoice = (object) => ({ value: `edit:${object}`, label: `The ${WORD[object]} in the editor` });

  // ------------------------------------------------------------------ oscillators
  const OSC_AT = [0xe6, 0x180];
  const OSC_SIZE = 0x9a;
  function copyOscillator(dst, src, from, to) {
    const d = Uint8Array.from(dst);
    d.set(src.subarray(OSC_AT[from], OSC_AT[from] + OSC_SIZE), OSC_AT[to]);
    return d;
  }
  const swapOscillators = (dst) => copyOscillator(copyOscillator(dst, dst, 1, 0), dst, 0, 1);

  // ------------------------------------------------------------------ arpeggiators
  const ARP_FIELDS = ['Pattern', 'Resolution', 'Octave', 'Gate', 'Velocity', 'Swing', 'Sort', 'Latch', 'Key Sync.', 'Keyboard', 'Top Key', 'Bottom Key', 'Top Velocity', 'Bottom Velocity'];
  const isProgram = (object) => object === 'program' || object === 'mossprogram';
  /** The settings of a program's arpeggiator, or of arpeggiator A / B of a combination or multi, by field name. */
  function arpMap(params, object, which) {
    const m = new Map();
    for (const p of params) {
      if (p.spare) continue;
      if (isProgram(object)) { if (['Arpeggiator', 'Arp Scan Zone'].includes(p.group) && ARP_FIELDS.includes(p.label)) m.set(p.label, p); } else if (p.group === `Arp. ${which}` && ARP_FIELDS.includes(p.label)) m.set(p.label, p);
      else if (p.group === 'Arp Scan Zone' && p.label.startsWith(`${which}-`)) m.set(p.label.slice(2), p);
      if (p.label === 'Tempo' && ['Arpeggiator', 'Arp Setup'].includes(p.group)) m.set('Tempo', p);
    }
    return m;
  }
  function copyArpeggiator(P, dst, dstObject, dstWhich, src, srcObject, srcWhich) {
    const d = Uint8Array.from(dst);
    const from = arpMap(P[srcObject], srcObject, srcWhich);
    for (const [label, p] of arpMap(P[dstObject], dstObject, dstWhich)) if (from.has(label)) writeParam(d, p, readParam(src, from.get(label)));
    return d;
  }

  // ------------------------------------------------------------------ effects
  /** Whether effect type t can sit in a block: the double-size ones (90-102) only in IFX2-IFX4. */
  const fits = (key, t) => !isDouble(t) || ['IFX2', 'IFX3', 'IFX4'].includes(key);
  /** A block's type, parameters and on / off into another block (the routing and levels around it stay). */
  function copyEffect(dst, dstKey, src, srcKey) {
    const [to, from] = [block(dstKey), block(srcKey)];
    if (!fits(dstKey, src[from.type])) throw new Error(`${MODEL.data.EFFECT_TYPES[src[from.type]]} is a double-size effect: it fits IFX2, IFX3 or IFX4 only.`);
    const d = Uint8Array.from(dst);
    d.set(src.subarray(from.at, from.at + 0x11), to.at);
    d[to.type + 1] = (d[to.type + 1] & ~0x40) | (src[from.type + 1] & 0x40);
    return d;
  }
  /** "All": the five insert effects with their routing (chain, pan, bus, sends), but not the control channels. */
  function copyInsertEffects(dst, src) {
    const d = Uint8Array.from(dst);
    for (let n = 0; n < 5; n++) {
      const at = BLOCKS[n].at;
      const ch = d[at + 0x11] & 0x3f;
      d.set(src.subarray(at, at + 24), at);
      d[at + 0x11] = (src[at + 0x11] & 0xc0) | ch;
    }
    return d;
  }
  // Valve Force: byte 34 bit 0 on / off, bit 1 the placement; the tube's knobs; behind it (Placement Insert) pan, bus, sends
  const VALVE_KNOBS = [58, 82, 59, 83];
  const VALVE_MIXER = [106, 107, 130, 131];
  /** Copy Valve Force: what 'controller' (the four knobs), 'placement' (with the mixer when the source is Insert) or 'all'
   *  (both, and on / off; the control channel stays). */
  function copyValve(dst, src, what = 'all') {
    const d = Uint8Array.from(dst);
    if (what !== 'placement') for (const at of VALVE_KNOBS) d[at] = src[at];
    if (what !== 'controller') {
      d[34] = (d[34] & ~2) | (src[34] & 2);
      if (what === 'all' || !(src[34] & 2)) for (const at of VALVE_MIXER) d[at] = src[at];
    }
    if (what === 'all') d[34] = (d[34] & ~1) | (src[34] & 1);
    return d;
  }
  const swapEffects = (dst, a, b) => copyEffect(copyEffect(dst, a, dst, b), b, dst, a);

  // ------------------------------------------------------------------ combinations and multis
  // Status has the same codes in both (0 INT, 1 Off, 2 BTH, 3 EXT, 4 EX2); a combination has no BTH
  const status = (d, at) => d[at + 2] >> 5;
  const setStatus = (d, at, v) => { d[at + 2] = (d[at + 2] & 0x1f) | (v << 5); };
  const COMMON = [0x10, PART_AT];
  const isFx = (p) => p.fx || p.section === 'InsertFX' || p.section === 'MasterFX';
  /** The bits of the common area the multi's parameters cover, and those of its effect pages. */
  const MASKS = new WeakMap();
  function masks(P) {
    if (MASKS.has(P)) return MASKS.get(P);
    const all = new Uint8Array(PART_AT);
    const fx = new Uint8Array(PART_AT);
    for (const b of BLOCKS) for (let o = b.at; o < b.at + (b.type == null ? 9 : 0x10); o++) { all[o] = 255; fx[o] = 255; }
    for (const p of P.multi) {
      if (p.spare || p.fx || p.readOnly || p.perf !== undefined || /^t\d/.test(p.section || '') || p.offset < 0x10 || p.offset >= PART_AT) continue;
      for (const s of p.spans || [p]) {
        let v = (2 ** (s.bits || 8 * (s.size || 1)) - 1) * 2 ** (s.shift || 0);
        for (let i = (s.size || 1) - 1; i >= 0; i--) { all[s.offset + i] |= v % 256; if (isFx(p)) fx[s.offset + i] |= v % 256; v = Math.floor(v / 256); }
      }
    }
    MASKS.set(P, { all, fx });
    return MASKS.get(P);
  }
  /** Copy From Combi: a combination's settings and its 8 timbres (into tracks 1-8, or 9-16 with to 1); with effects its
   *  effects too. The multi's name, track names, patterns and RPPR stay. */
  function copyCombiIntoMulti(P, multi, combi, { effects = true, to = 0, keepName = true } = {}) {
    const d = Uint8Array.from(multi);
    const { all, fx } = masks(P);
    if (!keepName) d.set(combi.subarray(0, 16));
    for (let o = COMMON[0]; o < COMMON[1]; o++) { const m = effects ? all[o] : all[o] & ~fx[o]; d[o] = (d[o] & ~m) | (combi[o] & m); }
    for (let t = 0; t < 8; t++) {
      const at = PART_AT + PART_SIZE * (t + 8 * to);
      const from = PART_AT + PART_SIZE * t;
      d.set(combi.subarray(from, from + PART_SIZE), at);
    }
    if (MODEL.karma) d.set(combi.subarray(KARMA_AT.combination, KARMA_AT.combination + KARMA_PART.combination), KARMA_AT.multi);
    return S.withRouting(d);
  }
  /** A multi's common settings and first 8 tracks as a combination (the Head Library's cross-copy). */
  function copyMultiIntoCombi(P, combi, multi, { keepName = true } = {}) {
    const d = Uint8Array.from(combi);
    const { all } = masks(P);
    if (!keepName) d.set(multi.subarray(0, 16));
    for (let o = COMMON[0]; o < COMMON[1]; o++) { const m = o === 0xd6 ? 0 : all[o]; d[o] = (d[o] & ~m) | (multi[o] & m); }
    for (let t = 0; t < 8; t++) {
      const at = PART_AT + PART_SIZE * t;
      d.set(multi.subarray(at, at + PART_SIZE), at);
      if (status(multi, at) === 2) setStatus(d, at, 0);
    }
    if (MODEL.karma) d.set(multi.subarray(KARMA_AT.multi, KARMA_AT.multi + KARMA_PART.multi), KARMA_AT.combination);
    return d;
  }
  /** Copy From Multi, "Without Patterns": the settings, effects, tracks and track names; the name, the pattern data and
   *  the RPPR setup stay (the All choice also moves pattern data, which only the unit can). */
  function copyMultiSettings(dst, src) {
    const d = Uint8Array.from(dst);
    const from = 0x10;
    const names = 0x2ac;
    d.set(src.subarray(from, 0x2a0), from);
    d.set(src.subarray(names, names + 256), names);
    if (MODEL.karma) d.set(src.subarray(KARMA_AT.multi - 384), KARMA_AT.multi - 384); // the Tone Adjusts and the KARMA functions
    return S.withRouting(d);
  }
  /** Detune BPM Adj.: the part's Detune moved by the pitch that turns From bpm into To bpm. */
  function detuneBpm(P, object, dst, part, from, to) {
    const d = Uint8Array.from(dst);
    const p = P[object].find((x) => x.section === `t${part}` && x.label === 'Detune (BPM Adj.)');
    writeParam(d, p, Math.max(-1200, Math.min(1200, readParam(d, p) + Math.round(1200 * Math.log2(to / from)))));
    return d;
  }
  /** GM Initialize: the Parameter Guide's table (tracks 1-9 and 11-16 G001, track 10 g(d)001 on BUS DKit; pan C064, volume
   *  100, sends 0 / 40; MFX1 St.Chorus, MFX2 Rev Smth. Hall at their defaults, returns 127 / 50); the rest stays. */
  function gmInitialize(P, dst) {
    const d = Uint8Array.from(dst);
    const F = new Map(P.multi.filter((p) => !p.spare).map((p) => [`${p.section}|${p.group}|${p.label}`, p]));
    const set = (s, g, l, v) => { const p = F.get(`${s}|${g}|${l}`); if (!p) throw new Error(`No ${g} ${l}`); writeParam(d, p, v); };
    for (let t = 0; t < 16; t++) {
      const s = `t${t}`;
      set(s, 'Program', 'Program Select', fieldOfBank(t === 9 ? BANK_GD : BANK_G) << 7);
      set(s, 'Mixer', 'Pan', 64); set(s, 'Mixer', 'Volume', 100);
      set(s, 'BUS', 'BUS Select', t === 9 ? 0 : 1);
      set(s, 'BUS', 'Send1(MFX1)', 0); set(s, 'BUS', 'Send2(MFX2)', 40);
    }
    for (const [key, type] of [['MFX1', 16], ['MFX2', 53]]) { d[block(key).type] = type; loadEffectDefaults(d, block(key), type); }
    set('MasterFX', 'MFX Setup', 'Return1', 127); set('MasterFX', 'MFX Setup', 'Return2', 50);
    return d;
  }

  // ------------------------------------------------------------------ the actions
  const choice = (value, label) => ({ value: String(value), label });
  const INIT = { program: MODEL.data.INIT_PROGRAM, mossprogram: MODEL.data.INIT_MOSS, combination: MODEL.data.INIT_COMBI, multi: MODEL.data.INIT_MULTI };
  const OSC_CHOICES = [choice(0, 'OSC1'), choice(1, 'OSC2')];
  const STEPS = 48;
  const AB = [choice('A', 'Arpeggiator A'), choice('B', 'Arpeggiator B')];
  const IFX_CHOICES = list(5, (n) => choice(`IFX${n + 1}`, `Insert effect ${n + 1}`));
  const MFX_CHOICES = [choice('MFX1', 'Master effect 1'), choice('MFX2', 'Master effect 2')];
  const sounds = (ctx) => [...['program', 'mossprogram', 'combination', 'multi'].map(editChoice), ...['program', 'mossprogram', 'combination', 'multi'].flatMap((o) => storedChoices(ctx, o))];

  /** The UTILITY commands of an object as page actions. P: every object's params; done(api, data): put the result in the
   *  editor and send it as the unit takes it. */
  function commandActions(object, P, done) {
    const run = (label, title, fn, extra = {}) => ({
      label, title, ...extra,
      run: async (api) => { try { const d = await fn(api); if (d) await done(api, d); } catch (err) { api.toast(err.message, 'warn', 6000); } },
    });
    const sel = (key, label, options, value = options[0]?.value) => ({ key, label, type: 'select', options, value: String(value) });
    /** A command with a form: fields(api), then fn(api, form). */
    const withForm = (label, title, fields, fn, { ok = 'Copy', ...extra } = {}) => run(label, title, async (api) => { const f = await api.form(label, fields(api), ok); return f ? fn(api, f) : null; }, extra);
    const from = (api) => sel('src', 'From', sounds(api.ctx), `edit:${object}`);

    const own = modulesOf(object);
    const modules = (n) => list(n, (m) => choice(m, `Module ${LETTER[m]}`));
    const SCENES = [choice(0, 'Scene 1'), choice(1, 'Scene 2')];
    const PANEL = sel('panel', 'KARMA RT & panel settings too', [choice(0, 'No'), choice(1, 'Yes')]);
    const arpAndFx = [
      ...(MODEL.karma ? [
        withForm('Copy KARMA Module', `A KARMA module of this or another program, combination or ${W.one} into this one (its MIDI channels stay)`,
          (api) => [from(api), sel('from', `From (combination / ${W.one})`, modules(4)), ...(own > 1 ? [sel('to', 'To', modules(own))] : []), PANEL],
          async (api, f) => { const s = await source(api, f.src); return copyKarmaModule(api.data, object, Number(f.to || 0), s.data, s.object, modulesOf(s.object) > 1 ? Number(f.from) : 0, f.panel === '1'); }),
        withForm('Init KARMA Module', 'The module at its first settings; the GE stays, with its own first values',
          () => [...(own > 1 ? [sel('m', 'Module', [choice('all', 'All'), ...modules(own)])] : []), PANEL],
          (api, f) => { let d = api.data; for (const m of f.m === 'all' ? list(own, (x) => x) : [Number(f.m || 0)]) d = initKarmaModule(d, object, m, INIT[object], f.panel === '1'); return d; }, { ok: 'Initialize' }),
        withForm('Copy KARMA Scene', 'The knobs and switches of one scene into the other', () => [sel('from', 'From', SCENES)], (api, f) => copyScene(api.data, object, Number(f.from))),
        run('Swap KARMA Scene', 'Scenes 1 and 2 change places', async (api) => swapScenes(api.data, object)),
      ] : [withForm('Copy Arpeggiator', `Another program's arpeggiator, or arpeggiator A / B of a combination or ${W.one}, into this one's`,
        (api) => [from(api), sel('from', `From (combination / ${W.one})`, AB), ...(isProgram(object) ? [] : [sel('to', 'To', AB)])],
        async (api, f) => { const s = await source(api, f.src); return copyArpeggiator(P, api.data, object, f.to || 'A', s.data, s.object, f.from); })]),
      withForm('Copy Insert Effect', `An effect of this or another program, combination or ${W.one} into an insert effect, or all five with their routing`,
        (api) => [from(api), sel('fx', 'Effect', [...IFX_CHOICES, ...MFX_CHOICES, choice('all', 'All insert effects')]), sel('to', 'To', IFX_CHOICES)],
        async (api, f) => { const s = await source(api, f.src); return f.fx === 'all' ? copyInsertEffects(api.data, s.data) : copyEffect(api.data, f.to, s.data, f.fx); }),
      withForm('Swap Insert Effect', 'Two insert effects change places', () => [sel('a', 'Source 1', IFX_CHOICES), sel('b', 'Source 2', IFX_CHOICES, 'IFX2')],
        (api, f) => (f.a === f.b ? null : swapEffects(api.data, f.a, f.b)), { ok: 'Swap' }),
      withForm('Copy Master Effect', `An effect of this or another program, combination or ${W.one} into a master effect`,
        (api) => [from(api), sel('fx', 'Effect', [...MFX_CHOICES, ...IFX_CHOICES]), sel('to', 'To', MFX_CHOICES)],
        async (api, f) => copyEffect(api.data, f.to, (await source(api, f.src)).data, f.fx)),
      run('Swap Master Effect', 'Master effects 1 and 2 change places', async (api) => swapEffects(api.data, 'MFX1', 'MFX2')),
      ...(MODEL.valve ? [withForm('Copy Valve Force', `The tube's settings of another program, combination or ${W.one}`,
        (api) => [from(api), sel('what', 'Copy', [choice('controller', 'Controller (Trim, Gain, Boost, Level)'), choice('placement', 'Placement'), choice('all', 'All')], 'all')],
        async (api, f) => copyValve(api.data, (await source(api, f.src)).data, f.what))] : []),
    ];
    const parts = object === 'multi' ? 16 : 8;
    const bpm = (v) => Math.max(40, Math.min(240, Number(v) || 120));
    const detune = withForm('Detune BPM Adj.', `Detune a ${object === 'multi' ? 'track' : 'timbre'} so that a loop played at From bpm plays at To bpm`, () => [
      sel('part', object === 'multi' ? 'Track' : 'Timbre', list(parts, (i) => choice(i, String(i + 1)))),
      { key: 'from', label: 'From (bpm)', type: 'number', value: 120, min: 40, max: 240 }, { key: 'to', label: 'To (bpm)', type: 'number', value: 120, min: 40, max: 240 },
    ], (api, f) => detuneBpm(P, object, api.data, Number(f.part), bpm(f.from), bpm(f.to)), { ok: 'Adjust' });

    if (object === 'program') {
      return [
        withForm('Copy Oscillator', 'An oscillator of this or another program (its OSC, pitch, filter, amp and LFO settings) into OSC1 or OSC2',
          (api) => [sel('src', 'From program', [editChoice('program'), ...storedChoices(api.ctx, 'program')]), sel('from', 'From', OSC_CHOICES), sel('to', 'To', OSC_CHOICES, 1)],
          async (api, f) => copyOscillator(api.data, (await source(api, f.src)).data, Number(f.from), Number(f.to))),
        run('Swap Oscillator', 'OSC1 and OSC2 change places (Double programs)', async (api) => swapOscillators(api.data),
          { disabled: (g) => ((g.objectData?.program?.[0xcc] & 3) === 1 ? null : 'The program is not Double (Oscillator Mode)') }),
        withForm('Swap LFO 1&2', 'LFO1 and LFO2 of an oscillator change places', () => [sel('osc', 'Of', OSC_CHOICES)], (api, f) => swapLfos(api.data, P.program, Number(f.osc)), { ok: 'Swap' }),
        ...arpAndFx,
      ];
    }
    if (object === 'mossprogram') return arpAndFx;
    if (object === 'combination') return [detune, ...arpAndFx];
    if (object === 'multi') {
      return [
        withForm(`Copy From ${W.One}`, `Another ${W.one}'s settings, tracks and effects into this one, without its patterns and RPPR (those the unit copies itself)`,
          (api) => [sel('src', W.One, storedChoices(api.ctx, 'multi'))], async (api, f) => copyMultiSettings(api.data, (await source(api, f.src)).data)),
        withForm('Copy From Combi', `A combination's settings and its 8 timbres into this ${W.one} (the ${W.one} and track names stay)`, (api) => [
          sel('src', 'Combination', [editChoice('combination'), ...storedChoices(api.ctx, 'combination')]),
          sel('fx', 'with Effects', [choice(1, 'Yes'), choice(0, 'No')]), sel('to', 'To', [choice(0, 'Track 1 to 8'), choice(1, 'Track 9 to 16')]),
        ], async (api, f) => copyCombiIntoMulti(P, api.data, (await source(api, f.src)).data, { effects: f.fx === '1', to: Number(f.to) })),
        run('GM Initialize', `The ${W.one} set up for GM: G001 on every track, the GM drum kit on track 10, chorus and reverb`, async (api) => (
          (await api.confirm('GM Initialize', 'Set the tracks to GM programs (track 10: drums) and the master effects to chorus and reverb?', 'Initialize')) ? gmInitialize(P, api.data) : null)),
        detune, ...arpAndFx,
      ];
    }
    if (object === 'global') {
      const scales = list(16, (i) => choice(i, `Octave Scale ${pad(i, 2)}`));
      return [withForm('Copy Scale', 'One user octave scale over another', () => [sel('from', 'From', scales), sel('to', 'To', scales, 1)], (api, f) => copyScale(api.data, Number(f.from), Number(f.to)))];
    }
    if (object === 'drumkit') {
      const keys = list(128, (k) => choice(k, noteName(k)));
      return [
        withForm('Copy Drum Kit', `Another kit's keys over this kit's (the name stays; the GM kits are copied on the ${WHO})`,
          (api) => [sel('src', 'From', storedChoices(api.ctx, 'drumkit'))], async (api, f) => copyDrumKit(api.data, (await source(api, f.src)).data)),
        withForm('Copy Key Setup', 'One key, or several in a row, of this or another kit onto other keys', (api) => [
          sel('src', 'From kit', [{ ...editChoice('drumkit'), label: 'This kit' }, ...storedChoices(api.ctx, 'drumkit')]), sel('from', 'From key', keys, 36),
          sel('count', 'Keys', list(128, (i) => choice(i + 1, `${i + 1} key${i ? 's' : ''}`))), sel('to', 'To key', keys, 37),
        ], async (api, f) => copyKeySetup(api.data, (await source(api, f.src)).data, Number(f.from), Number(f.to), Number(f.count))),
      ];
    }
    if (object === 'arppattern') {
      const steps = list(STEPS, (s) => choice(s, `Step ${s + 1}`));
      const at = () => [sel('at', 'Step', steps)];
      return [
        withForm('Copy Arpeggio Pattern', 'Another user pattern over this one (the name stays)', (api) => [sel('src', 'From', storedChoices(api.ctx, 'arppattern'))],
          async (api, f) => copyPattern(api.data, (await source(api, f.src)).data)),
        run('Initialize Steps', 'Every step empty', async (api) => ((await api.confirm('Initialize Steps', 'Empty every step of this pattern?', 'Initialize')) ? initializeSteps(api.data) : null)),
        withForm('Copy Step', 'A step, or several in a row, onto other steps',
          () => [sel('from', 'From step', steps), sel('count', 'Steps', list(STEPS, (i) => choice(i + 1, `${i + 1} step${i ? 's' : ''}`))), sel('to', 'To step', steps, 1)],
          (api, f) => copySteps(api.data, Number(f.from), Number(f.to), Number(f.count))),
        withForm('Delete Step', 'A step goes; the later steps move one to the left', at, (api, f) => deleteStep(api.data, Number(f.at)), { ok: 'Delete' }),
        withForm('Insert Step', 'An empty step; the later steps move one to the right (step 48 drops off)', at, (api, f) => insertStep(api.data, Number(f.at)), { ok: 'Insert' }),
        withForm('Rotate Step', 'The steps up to Length move one place', () => [sel('dir', 'Direction', [choice('f', 'Forward'), choice('b', 'Backward')])], (api, f) => rotateSteps(api.data, f.dir === 'f'), { ok: 'Rotate' }),
      ];
    }
    return [];
  }
  return {
    programObject, readStoredNow, readStored, readSeqNow, seqMessages, storedChoices, OSC_AT, OSC_SIZE, copyOscillator, swapOscillators,
    copyArpeggiator, fits, copyEffect, copyInsertEffects, copyValve, swapEffects, copyCombiIntoMulti, copyMultiIntoCombi,
    copyMultiSettings, detuneBpm, gmInitialize, commandActions, copyScale, copyDrumKit, copyKeySetup, copyPattern,
    initializeSteps, copySteps, deleteStep, insertStep, rotateSteps, swapLfos,
  };
});
export const {
  programObject, readStoredNow, readStored, readSeqNow, seqMessages, storedChoices, OSC_AT, OSC_SIZE, copyOscillator, swapOscillators,
  copyArpeggiator, fits, copyEffect, copyInsertEffects, swapEffects, copyCombiIntoMulti, copyMultiIntoCombi,
  copyMultiSettings, detuneBpm, gmInitialize, commandActions,
} = commandsFor(TRITON_RACK);
export {
  copyScale, copyDrumKit, copyKeySetup, copyPattern, initializeSteps, copySteps, deleteStep, insertStep, rotateSteps,
  swapLfos,
};
