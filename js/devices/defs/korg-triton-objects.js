// The classic Korg TRITON design: the parameters of each object (program, EXB-MOSS program, combination, multi or song,
// global, drum kit, arpeggio pattern), built from the tables generated from the model's OS image (korg-triton-data.js,
// korg-triton-classic-data.js) with the value texts its pages show, and how each change is sent. docs/devices/
// korg-triton-rack.md, korg-triton.md, korg-triton-studio.md, korg-triton-extreme.md.

import { storeWatched } from '../generic/answers.js';
import { fromRows, specText, specOptions, choicesOf, coded, COMBI_STATUS, writeField, noteName } from './korg-microx-params.js';
import { egInfo, spareParams, cueParams as cueListParams, nameBox, nameOf, arpGrid, TONES_NOTE, FIXED_NOTE_NOTE } from './korg-microx-objects.js';
import { banksFor, perModel, TRITON_RACK, pad } from './korg-triton-model.js';
import { midiFor } from './korg-triton-midi.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { karmaParams, karmaSections } from './korg-karma-params.js';
import { NOT_THERE } from './korg-karma-codec.js';

/** A model's parameters, object by object, and how a change is sent. */
export const objectsFor = perModel((MODEL) => {
  const { programOptions, arpOptions, arpLabel, kitOptions, categoryNames, kitOfWord, wordOfKit, RIFF_OPTIONS, MS_OPTIONS, DS_OPTIONS, bankName, MAX_KIT_WORD, MAX_FIELD } = banksFor(MODEL);
  const { msg, marked, unit, enterMode, GLOBAL_MODE } = midiFor(MODEL);
  const W = MODEL.words;
  const BOARDS = MODEL.boardFor.length > 0;
  

  // ------------------------------------------------------------------ parameters from rows
  /** p with another dynamic part first: `first` may hide it, else both parts are merged. */
  function also(p, first) {
    const own = p.dynamic;
    return { ...p, dynamic: (d, ctx) => { const a = first(d, ctx) || {}; return a.hidden ? a : { ...a, ...(own ? own(d, ctx) || {} : {}) }; } };
  }
  /** A pattern number: its low byte at the offset, on the Rack bit 8 in bit 5 of the next byte (which holds Octave and
   *  Resolution); the TRITON's 237 fit the byte. */
  function arpNumber(p) {
    const at = p.offset;
    if (!MODEL.exb) return { ...p, options: arpOptions(null), dynamic: (_d, ctx) => ({ options: arpOptions(ctx) }) };
    return {
      ...p, size: 2, spans: [{ offset: at, size: 1 }, { offset: at + 1, size: 1, shift: 5, bits: 1 }],
      get: (d) => d[at] | ((d[at + 1] & 0x20) << 3), set: (d, v) => { d[at] = v & 255; d[at + 1] = (d[at + 1] & ~0x20) | ((v >> 8) << 5); },
      options: arpOptions(null), dynamic: (_d, ctx) => ({ options: arpOptions(ctx) }),
    };
  }
  /** A timbre's or track's program: the number, then the bank (korg-triton-model.js fieldOfBank). */
  function programChoice(p) {
    const at = p.offset;
    return {
      ...p, max: (MAX_FIELD << 7) | 127, get: (d) => ((d[at + 1] & 127) << 7) | (d[at] & 127), set: (d, v) => { d[at] = v & 127; d[at + 1] = (v >> 7) & 127; },
      options: programOptions(null), dynamic: (_d, ctx) => ({ options: programOptions(ctx) }),
    };
  }
  /** A sample number whose list is its bank's: the ROM's names; RAM and the EXB boards hold numbers only (their names are on
   *  the boards and no message reads them). */
  function sampleNumber(p, bankAt, romList, kitWhen = null, kind = 'ms') {
    return {
      ...p, min: 0, max: 4095,
      dynamic: (d, ctx) => {
        if (kitWhen?.(d)) return { label: 'Drum Kit', format: null, min: 0, max: MAX_KIT_WORD, options: kitOptions(ctx).map(([k, l]) => [wordOfKit(k), l]), whole: true };
        const v = readParam(d, p);
        const bank = d[bankAt];
        const own = MODEL.sampleBanks?.[bank]?.[kind];
        if (own && v < own.length) return { options: own.map((n, i) => [i, `${pad(i)}: ${n}`]), min: 0, max: own.length - 1, format: null };
        if (bank) return { options: null, min: 0, max: Math.max(bank === 1 && kind === 'ds' ? MODEL.ramDrums : 999, v), format: (x) => `${bankName(bank)} ${pad(x)}`, help: bank === 1 ? 'A sample in the unit\'s RAM: its name is on the unit only' : BOARDS ? 'A sample on an EXB-PCM board: its name is on the board, so only the number shows here' : `The ${MODEL.name} has no such sample` };
        if (v >= romList.length) return { options: [...romList, [v, `[${v}] (none)`]], min: 0, max: v, format: null };
        return { options: romList, min: 0, max: romList.length - 1, format: null };
      },
    };
  }
  /** The value of a STUDIO song's Tone Adjust: what it means, and its range, follow the parameter chosen two bytes before it.
   *  The unit keeps the number when another parameter is chosen, so one outside the new range stays listed. */
  function adjustValue(p, model) {
    const at = p.offset - 2;
    return {
      ...p, min: -32768, max: 32767, options: null, dynamic: (d) => {
        const row = model.data.ADJUST[d[at]];
        if (!row) return { min: -32768, max: 32767, options: null, format: String };
        const v = readParam(d, p);
        const [min, max, spec] = row;
        const out = pick(spec, min, max, model);
        if (v >= min && v <= max) return { min, max, ...out };
        const text = `[${v}] (outside)`;
        return { min: Math.min(min, v), max: Math.max(max, v), ...(out.options ? { options: [...out.options, [v, text]], format: null } : { options: null, format: (x) => (x < min || x > max ? `[${x}] (outside)` : out.format(x)) }) };
      },
    };
  }
  /** An EXB-MOSS modulation source's byte is its AMS number: EG1-4 and Amp EG are 1-5, LFO1-4 6-9. */
  const EG_CODES = [1, 2, 3, 4, 5];
  const LFO_CODES = [6, 7, 8, 9];
  const mossCodes = (label) => (/^(Pressure EG|Bow Speed EG|Frequency Mod\.EG|Level Mod\. EG)$/.test(label) ? EG_CODES : /^Waveform Mod\.LFO$/.test(label) ? LFO_CODES : /^Filter[12] Type$/.test(label) ? [1, 2, 3, 4, 5] : null);
  const OWN = new Set(['prog', 'progm', 'arp', 'fx', 'ms', 'riff', 'ds', 'cat', 'adj']);
  /** Parameters from table rows (korg-microx-params.js fromRows), the family's own kinds of value put in. */
  function build(rows, o) {
    const plain = rows.map((r) => (OWN.has(r[10]) ? Object.assign([...r], { 10: -1 }) : r));
    return fromRows(plain, { ...o, model: o.model }).map((p0, i) => {
      const p = { ...p0, fmt: rows[i][10] };
      switch (p.fmt) {
        case 'prog': case 'progm': return programChoice(p);
        case 'arp': return arpNumber(p);
        case 'riff': return { ...p, options: RIFF_OPTIONS };
        case 'cat': return { ...p, options: categoryNames(null, o.object === 'combination').map((n, k) => [k, n]), dynamic: (_d, ctx) => ({ options: categoryNames(ctx, o.object === 'combination').map((n, k) => [k, `${pad(k, 2)}: ${n}`]) }) };
        case 'ms': return sampleNumber(p, p.offset + 2, MS_OPTIONS, p.label === 'High Multisample' && p.offset === 0xe6 ? (d) => oscMode(d) === 2 : null);
        case 'ds': return sampleNumber(p, p.offset - 2, DS_OPTIONS, null, 'ds');
        case 'adj': return adjustValue(p, o.model);
        default: {
          const list = p.options ? null : p.label === 'MIDI Channel' ? Array.from({ length: p.max - p.min + 1 }, (_, c) => [p.min + c, p.format(p.min + c)]) : choicesOf(p.fmt, p.min, p.max, o.model);
          return list ? { ...p, options: list, format: undefined } : p;
        }
      }
    });
  }
  const pick = (fmt, min, max, model) => {
    if (fmt === 'note') return { options: Array.from({ length: max - min + 1 }, (_, i) => [min + i, noteName(min + i)]), format: null };
    if (typeof fmt !== 'number' || fmt < 0) return { options: null, format: String };
    const options = specOptions(fmt, min, max, model) || choicesOf(fmt, min, max, model);
    return options ? { options, format: null } : { options: null, format: (v) => specText(fmt, v, min, model) };
  };
  const field = (at, r) => ({ offset: at + r[2], size: r[3], ...(r[5] ? { shift: r[4], bits: r[5] } : {}), ...(r[6] ? { signed: true } : {}) });

  // ------------------------------------------------------------------ effects
  /** The effect blocks: five insert effects, two master effects, the master EQ. */
  const BLOCKS = [
    ...Array.from({ length: 5 }, (_, n) => ({ key: `IFX${n + 1}`, at: 0x10 + 24 * n, type: 0x20 + 24 * n, section: 'InsertFX', ifx: n })),
    { key: 'MFX1', at: 0x88, type: 0x98, section: 'MasterFX' }, { key: 'MFX2', at: 0x9c, type: 0xac, section: 'MasterFX' },
    { key: 'MEQ', at: 0xb4, type: null, section: 'MasterFX' },
  ];
  const SLOTS = 25;
  const DOUBLE_FROM = 90; // types 90-102 take the next insert effect's place as well
  const isDouble = (t) => t >= DOUBLE_FROM;
  /** Whether insert effect n (0-4) is taken by a double-size effect before it. */
  const ifxTaken = (d, n) => { let taken = false; for (let k = 1; k <= n; k++) taken = !taken && isDouble(d[BLOCKS[k - 1].type]) && k > 1; return taken; };
  const typeOf = (d, b, T) => (b.type == null ? T.MEQ_TYPE : d[b.type]);
  const rowsOfType = (T, t) => T.EFFECTS[t]?.[1] || [];
  const rowOf = (T, t, k) => rowsOfType(T, t).find((r) => r[1] === k) || null;
  /** A type's defaults into its block (what the unit loads when a type is chosen). */
  function loadEffectDefaults(d, b, type, T = MODEL.data) { for (const r of rowsOfType(T, type)) writeField(d, field(b.at, r), r[10]); }

  const BEATS = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 4 / 3, 2, 4];
  /** The BPM delays' "TimeOver?": the longest a tap can be (ms, the OS's limits) and each tap's Base, Times, Adjust. */
  const OVER = {
    49: { ms: 1366, taps: () => [[2, 3], [5, 6], [8, 9]] }, 100: { ms: 2731, taps: () => [[2, 3], [5, 6], [8, 9]] },
    50: { ms: 683.5, taps: (k) => (k === 5 ? [[2, 3, 4]] : [[6, 7, 8]]) }, 101: { ms: 1366, taps: (k) => (k === 5 ? [[2, 3, 4]] : [[6, 7, 8]]) },
  };
  function timeOver(T, d, b, type, k) {
    const val = (i) => { const r = i === undefined ? null : rowOf(T, type, i); return r ? readParam(d, field(b.at, r)) : 0; };
    const bpm = val(0);
    if (bpm < 40) return '----';
    const o = OVER[type];
    return o.taps(k).some(([base, times, adj]) => (60000 / bpm) * BEATS[val(base)] * (val(times) + 1) * (1 + val(adj) / 10000) > o.ms) ? 'OVER!' : '----';
  }
  /** Block b's parameters: slot k is the selected type's parameter k. */
  function effectParams(object, b, prefix, model) {
    const T = model.data;
    const sg = T.EFFECT_SG[object === 'mossprogram' ? 'moss' : object][BLOCKS.indexOf(b)];
    const hiddenFor = b.ifx ? (d) => ifxTaken(d, b.ifx) : () => false;
    return Array.from({ length: b.type == null ? rowsOfType(T, T.MEQ_TYPE).length : SLOTS }, (_, k) => ({
      key: `${prefix}${b.key}_${k}`, label: `${b.key} parameter ${k + 1}`, section: b.section, group: b.key, offset: b.at, size: 16, min: -32768, max: 32767, sg, si: k, fx: b.key,
      get: (d) => { const r = rowOf(T, typeOf(d, b, T), k); return r ? readParam(d, field(b.at, r)) : 0; },
      set: (d, v) => { const r = rowOf(T, typeOf(d, b, T), k); if (r) writeField(d, field(b.at, r), v); },
      dynamic: (d) => {
        const type = typeOf(d, b, T);
        const r = rowOf(T, type, k);
        if (!r || (r[11] & 2) || hiddenFor(d)) return { hidden: true };
        const [, , , , , , , min, max, fmt] = r;
        const label = type === 8 && k >= 2 && k <= 8 ? T.GEQ_BANDS[readParam(d, field(b.at, rowOf(T, 8, 0)))]?.[k - 2] || r[0] : r[0];
        const out = { label, min, max, group: b.type == null ? 'Master EQ' : `${b.key}: ${T.EFFECT_TYPES[type]}` };
        if (r[11] & 4) return { ...out, readOnly: true, options: null, format: () => timeOver(T, d, b, type, k) };
        if (type === 42 && k === 8) { const spec = T.REVERSE_TIME[readParam(d, field(b.at, rowOf(T, 42, 0)))] ?? T.REVERSE_TIME[0]; return { ...out, options: null, format: (v) => specText(spec, v, min, model) }; }
        return { ...out, ...pick(fmt, min, max, model) };
      },
    }));
  }
  /** The setup rows of the effect pages with each block's parameters after its card. */
  function withEffects(params, object, prefix, model) {
    const T = model.data;
    const typeOptions = T.EFFECT_TYPES.map((n, i) => [i, `${pad(i)}: ${n}`]);
    const setup = params.map((p) => {
      const n = /^IFX([1-5])$/.exec(p.group);
      let q = p;
      if (p.fmt === 'fx') {
        const b = BLOCKS.find((x) => x.type === p.offset);
        // a new type loads its defaults, as on the unit
        q = { ...p, options: typeOptions.slice(p.min, p.max + 1), relayout: true, get: (d) => d[b.type], set: (d, v) => { if (d[b.type] === v) return; d[b.type] = v; loadEffectDefaults(d, b, v, T); } };
      }
      return n && Number(n[1]) > 2 ? also(q, (d) => (ifxTaken(d, Number(n[1]) - 1) ? { hidden: true } : null)) : q;
    });
    const out = [];
    const inserted = new Set();
    const put = (b) => { inserted.add(b.key); out.push(...effectParams(object, b, prefix, model)); };
    for (const [i, p] of setup.entries()) {
      out.push(p);
      const b = BLOCKS.find((x) => x.key === p.group);
      if (b && setup[i + 1]?.group !== p.group && !inserted.has(b.key)) put(b);
    }
    for (const b of BLOCKS) if (!inserted.has(b.key)) put(b);
    return out;
  }
  const DOUBLE_NOTE = 'Effects 090-102 (IFX2-IFX4) are double size: each takes the next insert effect\'s place too, and that one is not shown.';

  // ------------------------------------------------------------------ bytes no page shows
  /** What the parameters cover, as spareParams marks it (a pattern number is not one run of bits; an effect block is all its
   *  types' parameters; the oscillator models' sets likewise). */
  function covered(params, T) {
    const plain = params.flatMap((p) => (p.fx || p.osc !== undefined || p.perf !== undefined ? [] : p.spans || [{ offset: p.offset, size: p.size, shift: p.shift, bits: p.bits }]));
    const blocks = BLOCKS.flatMap((b) => (b.type == null ? [T.MEQ_TYPE] : T.EFFECT_TYPES.map((_, t) => t)).flatMap((t) => rowsOfType(T, t).map((r) => field(b.at, r))));
    return [...plain, ...blocks];
  }
  function nearestSection(params) {
    const at = params.filter((p) => !p.fx && p.perf === undefined && p.offset != null && p.section).map((p) => [p.offset, p.section]).sort((a, b) => a[0] - b[0]);
    return (o) => { let s = at[0]?.[1]; for (const [x, sec] of at) { if (x > o) break; s = sec; } return s; };
  }
  const withSpare = (params, size, o, extra = []) => [...params, ...spareParams([...(o.effects === false ? params : covered(params, o.model.data)), ...extra], size, { sectionOf: nearestSection(params), names: [[0, 16]], ...o, effects: false })];

  // ------------------------------------------------------------------ sending
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const MODE_OF = { program: 3, mossprogram: 3, combination: 1, multi: 4 };
  /** The current item whole (a multi has no such dump: it goes in the multi memory). */
  const dumpOf = { program: (ctx, d) => marked(ctx, msg.program(ctx, d)), mossprogram: (ctx, d) => marked(ctx, msg.program(ctx, d)), combination: (ctx, d) => marked(ctx, msg.combi(ctx, d)) };
  /** Whether a parameter goes as a 41 now: it has an address, and the kit a Drums program plays does not count (its number
   *  in a 41 is the unit's list position, so the program goes whole). */
  const hasChange = (p, data, ctx) => (p.address ? !!p.address(data) : p.sg != null && p.sg >= 0) && !p.dynamic?.(data, ctx)?.whole;
  /** The parameter changes: one; a KARMA parameter that moves others on the unit sends those too (p.changes). An EXB-MOSS
   *  oscillator's group is its model's (p.address). */
  function changesOf(object, p, data, ctx) {
    if (p.changes) return p.changes(data).map(([sg, si, v]) => msg.param(ctx, MODE_OF[object], sg, si, v));
    const [sg, si] = p.address ? p.address(data) : [p.sg, p.si];
    return [msg.param(ctx, MODE_OF[object], sg, si, readParam(data, p))];
  }
  const noteSent = (object, retry) => { unit.last = { object, at: now(), retry }; };
  /** A refusal soon after a change (the unit left the mode on its panel): the object goes again whole, once. */
  function afterRefusal(object, raw) {
    if (storeWatched()) { if (raw?.[4] === 0x24) unit.mode = null; return; } // a Store: the page says it, nothing goes again
    const l = unit.last;
    if (raw?.[4] !== 0x24 || l?.object !== object || now() - l.at > 3000 || !unit.api) return;
    unit.last = null;
    unit.mode = null;
    const again = l.retry?.();
    if (again?.length) unit.api.send(again);
  }

  // ------------------------------------------------------------------ programs
  const oscMode = (d) => d[0xcc] & 3;
  /** The Performance Editor of PROG 1.1: offsets the unit applies to the program (the program is read back after each). */
  const perf = { values: new Int8Array(8) };
  const PERF = [['Octave', -3, 3], ['Pitch Stretch', -12, 12], ['OSC Balance', -10, 10], ['Amp Level', -10, 10], ['Attack Time', -10, 10], ['Decay Time', -10, 10], ['IFX Balance', -10, 10], ['MFX Balance', -10, 10]];
  const perfParams = (moss) => PERF.map(([label, min, max], i) => ({
    key: `pe${i}`, label, section: 'Play', group: 'Performance Editor', offset: 0, min, max, perf: i, generator: false,
    format: (v) => specText(`${min}~${max}\t%+03d,v`, v, min), get: () => perf.values[i], set: (_d, v) => { perf.values[i] = v; },
    help: 'Moves the program\'s own values, as PROG 1.1 P.Edit does; back to 0 when another program is selected',
    send: (v, ctx) => [...enterMode(ctx, 2), msg.param(ctx, 2, 0, i, v), msg.programRequest(ctx)],
  })).filter((p) => !(moss && p.perf === 1)); // Pitch Stretch: PCM programs only
  const DRUMS_UNUSED = /^(High MS Bank|Low MS Bank|Low Multisample|Low Start Offset|Low Reverse|Low Level|Velocity SW L->H)$/;
  const isOsc2 = (p) => p.sg >= 0x0f && p.sg <= 0x1b;

  function programParams(model = MODEL) {
    const T = model.data;
    const params = build(T.PROGRAM, { prefix: 'p', mode: 3, object: 'program', model }).map((p) => {
      let q = p;
      if (isOsc2(p)) q = also(q, (d) => (oscMode(d) === 1 ? null : { hidden: true }));
      if (p.sg === 2 && DRUMS_UNUSED.test(p.fwLabel ?? p.label)) q = also(q, (d) => (oscMode(d) === 2 ? { hidden: true } : null));
      // the unit swaps the multisample and the drum kit when the mode changes: the program is read back
      if (p.label === 'Oscillator Mode') q = { ...q, relayout: true, readBack: true };
      return q;
    });
    const all = withKarma(withEffects([...perfParams(false), ...params], 'program', 'pf', model), 'program', 'p', model);
    return withSpare(all, model.size.program, { names: [[0, 16], ...notThere('program', model)], prefix: 'px', extra: { what: 'program' }, model });
  }
  /** The KARMA functions (korg-karma-params.js) after the object's own parameters, and the bytes its record has no place for. */
  const withKarma = (params, object, key, model) => (model.karma ? [...params, ...karmaParams(object, key)] : params);
  const notThere = (object, model) => (model.karma ? [NOT_THERE[object]] : []);
  /** An object's pages; the KARMA's have its functions where the arpeggiator's are, and their controls apart. */
  const sections = (object, ...keys) => keys.flatMap((k) => (MODEL.karma && k === 'Arp/Ctrls' ? [{ key: k, label: 'Controls' }, ...karmaSections(object).map((x) => ({ key: x, label: x }))] : [{ key: k, label: k }]));
  const PROGRAM_SECTIONS = sections('program', 'Play', 'Basic', 'Pitch', 'LFOs', 'Filter1', 'Filter2', 'Amp1/2', 'Arp/Ctrls', 'InsertFX', 'MasterFX');

  // ------------------------------------------------------------------ EXB-MOSS programs
  const MOSS_TYPE_AT = [0x15d, 0x191];
  const MOSS_SLOTS = 32;
  /** The oscillator models 9-12 (Brass, Reed, Plucked String, Bowed String) are double size: OSC2 then cannot be used. */
  const mossOsc2Off = (d) => d[MOSS_TYPE_AT[0]] >= 9;
  /** A new oscillator model's parameters: values out of its ranges go to the nearest (the unit's own are read back). */
  const mossField = (at, r) => { const f = { ...field(at, r), min: r[7], max: r[8] }; const codes = mossCodes(r[0]); return codes ? coded(f, codes) : f; };
  function settleMoss(T, d, o) {
    for (const r of T.MOSS_OSC[d[MOSS_TYPE_AT[o]]]?.[3] || []) {
      const f = mossField(T.MOSS_SET[o], r);
      writeParam(d, f, Math.max(f.min, Math.min(f.max, readParam(d, f))));
    }
  }
  function mossOscParams(o, model) {
    const T = model.data;
    const at = T.MOSS_SET[o];
    const rowAt = (d, k) => T.MOSS_OSC[d[MOSS_TYPE_AT[o]]]?.[3].find((r) => r[1] === k);
    return Array.from({ length: MOSS_SLOTS }, (_, k) => ({
      key: `mo${o}_${k}`, label: `OSC${o + 1} parameter ${k + 1}`, section: 'OSC', group: `OSC${o + 1}`, offset: at, size: 38, min: -32768, max: 32767, osc: o, slot: k,
      get: (d) => { const r = rowAt(d, k); return r ? readParam(d, mossField(at, r)) : 0; },
      set: (d, v) => { const r = rowAt(d, k); if (r) writeParam(d, mossField(at, r), v); },
      address: (d) => { const [, sg, second] = T.MOSS_OSC[d[MOSS_TYPE_AT[o]]] || []; return sg == null || !rowAt(d, k) || (o && second == null) ? null : [sg, k + (o ? second : 0)]; },
      dynamic: (d) => {
        const r = rowAt(d, k);
        if (!r || (r[11] & 2) || (o && mossOsc2Off(d))) return { hidden: true };
        return { label: r[0], min: r[7], max: r[8], group: `OSC${o + 1}: ${T.MOSS_OSC[d[MOSS_TYPE_AT[o]]][0]}`, ...pick(r[9], r[7], r[8], model) };
      },
    }));
  }
  function mossParams(model = MODEL) {
    const T = model.data;
    const params = build(T.MOSS, { prefix: 'q', mode: 3, object: 'mossprogram', model }).map((p) => {
      const o = MOSS_TYPE_AT.indexOf(p.offset);
      if (o >= 0) {
        const q = { ...p, section: 'OSC', relayout: true, readBack: true, owns: [T.MOSS_SET[o], 52], set: (d, v) => { d[p.offset] = v; settleMoss(T, d, o); }, get: (d) => d[p.offset] };
        return o ? also(q, (d) => (mossOsc2Off(d) ? { hidden: true } : null)) : q;
      }
      if (p.group === 'OSC2 Pitch') return also(p, (d) => (mossOsc2Off(d) ? { hidden: true } : null));
      const codes = mossCodes(p.label);
      // Filter B: a second band of the Dual Band Pass type
      const b = /^Filter([12]) B/.exec(p.group);
      if (b) return also(p, (d) => (d[b[1] === '1' ? 0x1fb : 0x216] === DUAL_BPF ? null : { hidden: true }));
      return codes ? { ...coded(p, codes), relayout: /Type$/.test(p.label) } : p;
    });
    const at = params.findIndex((p) => p.group === 'Sub Oscillator');
    params.splice(at < 0 ? params.length : at, 0, ...mossOscParams(0, model), ...mossOscParams(1, model));
    const all = withKarma(withEffects([...perfParams(true), ...params], 'mossprogram', 'qf', model), 'mossprogram', 'q', model);
    const sets = [0, 1].flatMap((o) => T.MOSS_OSC.flatMap(([, , , rows]) => rows.map((r) => field(T.MOSS_SET[o], r))));
    return withSpare(all, model.size.mossprogram, { names: [[0, 16], ...notThere('mossprogram', model)], prefix: 'qx', extra: { what: 'program' }, model }, sets);
  }
  /** The byte of the filter type Dual Band Pass (A/B). */
  const DUAL_BPF = 5;
  const MOSS_SECTIONS = sections('mossprogram', 'Play', 'Basic', 'Pitch', 'OSC', 'Mixer', 'Filter', 'Amp', 'EGs', 'LFOs', 'Arp/Ctrls', 'InsertFX', 'MasterFX');

  // ------------------------------------------------------------------ combinations and multis
  const PART_AT = 0xe0;
  const PART_SIZE = 0x1c;
  const PART = { combination: { rows: 'TIMBRE', count: 8, name: 'Timbre' }, multi: { rows: 'TRACK', count: 16, name: 'Track' } };
  /** A velocity zone may hold 0 (the unit prints 000). */
  const zeroVelocity = (p) => { const f = p.format; return { ...p, dynamic: (d) => (d[p.offset] === 0 ? { min: 0, format: (v) => (v ? f?.(v) ?? String(v) : '000') } : {}) }; };
  /** The EXB-MOSS voices of all the parts together are 6: the OS holds each part's Voice Reserve at what the others leave. */
  const reserveLeft = (p, count) => (d) => {
    let others = 0;
    for (let t = 0; t < count; t++) { const at = PART_AT + PART_SIZE * t + 0x1b; if (at !== p.offset) others += d[at]; }
    return { max: Math.max(d[p.offset], 6 - others, 0) };
  };
  function partParams(object, model = MODEL) {
    const P = PART[object];
    return Array.from({ length: P.count }, (_, t) => build(model.data[P.rows], { prefix: `${object[0]}t${t}_`, base: PART_AT - 0x60 + PART_SIZE * t, sgAdd: t, section: `t${t}`, mode: MODE_OF[object], object, model })
      .map((p) => (p.label === 'Bottom Velocity' ? zeroVelocity(p) : p.label === 'Voice Reserve' ? { ...p, group: 'MOSS', section: `t${t}`, dynamic: reserveLeft(p, P.count) }
        : p.label === 'Status' && object === 'combination' ? coded(p, COMBI_STATUS) : p))).flat();
  }
  /** An RPPR key's pattern: 0-99 the multi's (song's) own U00-U99 (named in it), 100-249 the presets P00-P149. */
  function rpprPattern(p, model) {
    const presets = model.data.PRESET_PATTERNS.map((n, k) => [100 + k, `P${pad(k, 2)}: ${n}`]);
    const options = (d) => [...Array.from({ length: 100 }, (_, k) => { const n = d ? textAt(d, PATTERN_NAMES[k]) : ''; return [k, `U${pad(k, 2)}${n ? `: ${n}` : ''}`]; }), ...presets];
    return { ...p, options: options(null), dynamic: (d) => ({ options: options(d) }) };
  }
  /** A STUDIO song's own bytes: six Tone Adjusts a track, the two audio tracks and the WAVE file they play (the Extreme has
   *  the bytes, but no audio tracks). */
  const WAVE_PATH = 4376;
  function songExtras(model) {
    if (!model.songExtra && !model.karma) return [];
    const rows = build(model.data.SONG_EXTRA, { prefix: 'me', mode: MODE_OF.multi, object: 'multi', model }).map((p) => (/^Tone Adjust \d$/.test(p.label) ? { ...p, relayout: true } : p));
    if (!model.audioTracks) return rows;
    const file = (d) => { const s = d.subarray(WAVE_PATH, WAVE_PATH + 80); const end = s.indexOf(0); return String.fromCharCode(...s.subarray(0, end < 0 ? 80 : end)).replace(/[^\x20-\x7e]/g, ' ').trim(); };
    return [...rows, {
      key: 'mewave', label: 'WAVE file', section: 'Audio tracks', group: 'Audio Track', offset: WAVE_PATH, size: 1, min: 0, max: 255, sg: -1, readOnly: true, generator: false,
      get: (d) => d[WAVE_PATH], set: () => {}, dynamic: (d) => ({ options: null, format: () => file(d) || 'none' }),
      help: `The file the song's audio tracks play, on the ${model.name}'s disk (selected on the unit)`,
    }];
  }
  function soundParams(object, model = MODEL) {
    const rows = object === 'combination' ? model.data.COMBI : model.data.MULTI;
    const common = build(rows, { prefix: object[0] === 'c' ? 'c' : 'm', mode: MODE_OF[object], object, model })
      .map((p) => (p.section === 'RPPR' && p.label === 'Pattern' ? rpprPattern(p, model) : p));
    const all = withKarma([...withEffects(common, object, `${object[0]}f`, model), ...partParams(object, model), ...(object === 'multi' ? songExtras(model) : [])], object, object[0], model);
    const names = object === 'multi' ? [[0, 16], ...Array.from({ length: 16 }, (_, t) => [TRACK_NAME_AT(t), 16]), ...PATTERN_NAMES.map((at) => [at, 16]), ...(model.songExtra ? [[WAVE_PATH, model.audioTracks ? 80 : 100]] : []), ...notThere(object, model)] : [[0, 16], ...notThere(object, model)];
    return withSpare(all, model.size[object], { names, prefix: `${object[0]}x`, extra: { what: object === 'multi' ? W.one : object }, model });
  }
  const PARTS_TAB = { combination: 'Timbres', multi: 'Tracks' };
  const COMMON_SECTIONS = sections('combination', 'Common', 'Arp/Ctrls', 'InsertFX', 'MasterFX');
  const partSections = (object) => Array.from({ length: PART[object].count }, (_, t) => ({ key: `t${t}`, label: `${PART[object].name} ${t + 1}` }));
  /** The parts' table: the first tab of the combination's and the multi's page. */
  function multiPage(object, model = MODEL) {
    const P = PART[object];
    const multi = object === 'multi';
    return {
      tab: PARTS_TAB[object], label: `${P.name}s`, count: P.count, section: (i) => `t${i}`, partLabel: (i) => `${P.name} ${i + 1}`,
      columns: [
        ...(multi ? [{ label: 'Name', role: 'name', params: [] }] : []),
        { label: 'Program', params: ['Program Select'], role: 'patch' }, { label: 'Status', params: ['Status'] },
        { label: 'MIDI Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] },
        { label: 'Transpose', params: ['Transpose'] }, { label: 'Key Zone', params: ['Bottom Key', 'Top Key'] },
      ],
      // the parts the unit plays itself: INT, and a track on BTH (which also sends MIDI)
      on: (i, d) => { const st = d[PART_AT + PART_SIZE * i + 2] >> 5; return st === 0 || (multi && st === 2); },
      channels: [...Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]), [16, 'Gch']],
      note: multi
        ? `Each track plays its program on its MIDI channel (Gch: the global channel). BTH also sends to MIDI OUT; EXT and EX2 only send. Changes go straight into the ${model.name}'s ${W.one}.`
        : 'INT plays the timbre here (Gch: the global channel); EXT and EX2 send to MIDI OUT. Store the combination to keep the changes.',
    };
  }

  // ------------------------------------------------------------------ global
  const NOTES12 = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const LE_RECEIVE = [1, 2, 0]; // the mode data's Even / Odd / All as the page's All / Even / Odd
  /** What the mode data (42) says of the settings the global dump leaves out; null: no message reports it. */
  const isProtect = (off, bit) => off === 0x34c && bit < 5;
  function ramValue(off, label, bit) {
    if (isProtect(off, bit)) return unit.protect == null ? null : (unit.protect >> bit) & 1;
    if (unit.setup == null) return null;
    if (label === 'Note Receive') return LE_RECEIVE[unit.setup & 3] ?? 0;
    if (label === 'MIDI Clock') return (unit.setup >> 3) & 3;
    return null;
  }
  function globalParams(model = MODEL) {
    const T = model.data;
    const rows = build(T.GLOBAL, { prefix: 'g', mode: null, object: 'global', model }).map((p) => ({ ...p, sg: -1 }));
    const octave = Array.from({ length: 16 }, (_, s) => NOTES12.map((n, k) => ({
      key: `go${s}_${k}`, label: n, section: 'User Scale', group: `Octave Scale ${pad(s, 2)}`, offset: 8 + 12 * s + k, signed: true, min: -99, max: 99, format: (v) => specText('-99~99\t%+03d,v', v, -99), sg: -1,
    }))).flat();
    const ram = T.GLOBAL_RAM.filter((r) => r[0]).map(([label, page, , off, bit, , min, max, fmt], i) => {
      const reported = () => (off === 0x348 ? true : isProtect(off, bit) || label === 'Note Receive' || label === 'MIDI Clock');
      return {
        key: `gr${i}`, label: isProtect(off, bit) ? `Memory Protect ${label}` : label, section: page === 'MIDI' ? 'MIDI' : 'System', group: 'On the unit only (read only)', offset: 0, min, max, readOnly: true, generator: false, sg: -1,
        get: () => (off === 0x348 ? 0 : ramValue(off, label, bit) ?? 0),
        dynamic: (_d, ctx) => {
          if (off === 0x348) return { format: () => pad(((ctx?.deviceId ?? 0) & 15) + 1, 2) };
          if (!reported()) return { format: () => 'not reported' };
          const v = ramValue(off, label, bit);
          return { format: () => (v == null ? 'not read yet' : specText(fmt, v, min, model)) };
        },
        help: reported() ? `Set on the ${model.name} (GLOBAL): no message writes it` : `Set on the ${model.name} (GLOBAL): no message reads or writes it`,
      };
    });
    const base = [...rows, ...octave];
    return [...withSpare(base, model.size.global, { names: Array.from({ length: 32 }, (_, i) => [0x148 + 16 * i, 16]), prefix: 'gx', extra: { what: 'global settings' }, model, effects: false }), ...ram];
  }
  const GLOBAL_SECTIONS = sections('global', 'System', 'MIDI', 'User Scale', 'Category');

  // ------------------------------------------------------------------ drum kit
  /** shift: what the unit adds to the key played to find the kit's key (the current program's OSC1 octave and transpose);
   *  null when it is not known (each change then sends the kit whole and asks for the program: kitWhole). */
  const kitState = { kit: 0, shift: null };
  const shiftOf = (program) => (program?.length === MODEL.size.program ? 12 * ((program[0x106] << 24) >> 24) + ((program[0x107] << 24) >> 24) : null);
  function kitParams(model = MODEL) {
    const keys = Array.from({ length: 128 }, (_, k) => build(model.data.KIT_KEY, { prefix: `k${k}_`, base: 0x10 + 0x20 * k, section: 'Keys', card: `${noteName(k)} `, model })
      .map((p) => ({ ...p, note: k, column: p.fwLabel ?? p.label }))).flat();
    const all = withSpare(keys, model.size.drumkit, { prefix: 'kx', extra: { what: 'drum kit' }, model, effects: false, sectionOf: () => 'Keys' });
    return all.map((p) => {
      if (!p.spare) return p;
      const rel = (p.offset - 0x10) & 0x1f;
      const column = p.label.replace(/^Byte [0-9A-F]+h/, `Byte +${rel.toString(16).toUpperCase().padStart(2, '0')}h`);
      return { ...p, note: (p.offset - 0x10) >> 5, column, label: column, group: `${noteName((p.offset - 0x10) >> 5)} Not shown on the unit` };
    });
  }
  /** The kit whole, in Global mode with the current program asked for: its reply gives the shift for the next changes (the
   *  program stays while the unit is in Global mode). */
  function kitWhole(data, ctx) {
    const pre = enterMode(ctx, GLOBAL_MODE);
    if (pre.length) kitState.shift = null;
    return [...pre, ...(kitState.shift == null ? [msg.programRequest(ctx)] : []), msg.kit(ctx, data, kitState.kit)];
  }
  /** One key's change (53, Global mode), or null: the kit goes whole. */
  function kitSend(p, data, ctx) {
    const key = kitState.shift == null || unit.mode !== GLOBAL_MODE ? null : p.note - kitState.shift;
    if (key == null || key < 0 || key > 127 || p.spare) return null;
    return [msg.kitParam(ctx, kitState.kit, key, p.si, readParam(data, p))];
  }
  function kitView(params, model = MODEL) {
    const by = new Map();
    for (const p of params) { if (!by.has(p.note)) by.set(p.note, new Map()); by.get(p.note).set(p.column, p); }
    const spare = [...new Set(params.filter((p) => p.spare).map((p) => p.column))];
    const nameAt = (d, n) => { const at = 0x10 + 0x20 * n; const s = ((d[at + 2] << 8) | d[at + 3]) & 0xfff; return MODEL.sampleBanks?.[d[at]]?.ds?.[s] ?? (d[at] ? `${bankName(d[at])} ${pad(s)}` : model.data.DRUMSAMPLES[s] ?? ''); };
    return {
      label: 'Drum kit',
      maps: (d) => [{ key: 'kit', label: 'Keys', kit: { label: 'Keys', notes: Array.from({ length: 128 }, (_, n) => ({ note: n, label: `${noteName(n)} ${nameAt(d, n)}`.trim() })) } }],
      columns: [...model.data.KIT_KEY.map((r) => ({ key: r[0], label: r[0] })), ...spare.map((c) => ({ key: c, label: c, help: `No ${model.name} page shows this: kept as read` }))],
      param: (_m, col, note) => by.get(note)?.get(col) || null,
      channel: (_m, g) => (g.ctx?.deviceId ?? 0) & 15,
      playTitle: `Plays the note on the global channel, with the program or combination the ${model.name} has selected (select one that uses this kit)`,
      keepOrder: false,
      note: BOARDS ? 'Each change reaches the kit at once. The names of samples on EXB-PCM boards are on the boards: they show as numbers.' : 'Each change reaches the kit at once. Samples in RAM show as numbers.',
    };
  }

  // ------------------------------------------------------------------ arpeggio pattern
  const arpState = { pattern: 0 };
  const arpTest = { values: [0, 1, 0, 80, 128, 0, 0, 0, 1, 1, 127, 0, 127, 1] };
  const ARP_TEST = ['Pattern', 'Resolution', 'Octave', 'Gate', 'Velocity', 'Swing', 'Sort', 'Latch', 'Key Sync.', 'Keyboard', 'Top Key', 'Bottom Key', 'Top Velocity', 'Bottom Velocity'];
  const ARP_TEST_GROUP = 0x68;
  function arpParams(model = MODEL) {
    const T = model.data;
    const common = build(T.ARP, { prefix: 'a', section: 'Pattern', model }).filter((p) => p.label !== 'Fixed Note No.');
    const tones = Array.from({ length: 12 }, (_, t) => ({ key: `at${t}`, label: `Tone ${t} Note`, section: 'Pattern', group: 'Fixed Note', offset: 0x14 + t, min: 0, max: 127, options: Array.from({ length: 128 }, (_x, n) => [n, noteName(n)]), si: 5, tone: t }));
    const steps = Array.from({ length: 48 }, (_, s) => build(T.ARP_STEP, { prefix: `as${s}_`, base: 0x20 + 6 * s, section: 'Pattern', model }).map((p) => ({ ...p, group: 'Steps', lane: p.label, label: `Step ${s + 1} ${p.label}`, step: s }))).flat();
    // the Setup of GLOBAL 6.1: how the pattern plays while it is edited; nothing keeps it. Its texts are the program's
    const test = ARP_TEST.map((label, i) => {
      const own = build([T.PROGRAM.find((r) => r[0] === label && /^Arp/.test(r[2]))], { prefix: 'z', model })[0];
      return { ...own, key: `aq${i}`, section: 'Test', group: 'Test setup (Global mode)', offset: 0, size: 1, shift: undefined, bits: undefined, spans: undefined, test: i, generator: false, get: () => arpTest.values[i], set: (_d, v) => { arpTest.values[i] = v; }, help: 'How the pattern plays while you edit it; nothing keeps it' };
    });
    return [...withSpare([...common, ...tones, ...steps], model.size.arppattern, { prefix: 'ax', extra: { what: 'pattern' }, model, effects: false, sectionOf: () => 'Pattern' }), ...test];
  }
  /** 6D. In Global mode the unit applies it to the pattern its own page edits, so the pattern goes whole there: null. */
  function arpSend(p, data, ctx) {
    if (p.test !== undefined) return [...enterMode(ctx, GLOBAL_MODE), msg.param(ctx, GLOBAL_MODE, ARP_TEST_GROUP, p.test, readParam(data, p))];
    if (p.spare || unit.mode === GLOBAL_MODE) return null;
    return [msg.arpParam(ctx, arpState.pattern, p.step ?? 0, p.tone ?? 0, p.si, readParam(data, p))];
  }

  // ------------------------------------------------------------------ cue lists (the TRITON's SEQ P2.1; the TRITON Le's 220 bytes)
  const cueState = { list: 0 };
  const cueParams = (songName) => cueListParams({ ...MODEL, songs: MODEL.multis }, songName);

  // ------------------------------------------------------------------ names
  const textAt = (d, at) => String.fromCharCode(...d.subarray(at, at + 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
  const TRACK_NAME_AT = (t) => 0x2ac + 16 * t;
  const PATTERN_NAMES = Array.from({ length: 100 }, (_, k) => 1012 + 24 * k);
  return {
    BLOCKS, DOUBLE_FROM, isDouble, ifxTaken, loadEffectDefaults, DOUBLE_NOTE, MODE_OF, dumpOf, hasChange, changesOf,
    noteSent, afterRefusal, oscMode, perf, programParams, PROGRAM_SECTIONS, MOSS_TYPE_AT, mossOsc2Off, mossParams,
    DUAL_BPF, MOSS_SECTIONS, PART_AT, PART_SIZE, partParams, soundParams, PARTS_TAB, COMMON_SECTIONS, partSections,
    multiPage, globalParams, GLOBAL_SECTIONS, kitState, shiftOf, kitParams, kitWhole, kitSend, kitView, arpState, arpTest,
    ARP_TEST_GROUP, arpParams, arpSend, cueState, cueParams, TRACK_NAME_AT, PATTERN_NAMES, egInfo, nameBox, nameOf,
    arpGrid, TONES_NOTE, FIXED_NOTE_NOTE, arpLabel, kitOfWord, writeParam,
  };
});
export const {
  BLOCKS, DOUBLE_FROM, isDouble, ifxTaken, loadEffectDefaults, DOUBLE_NOTE, MODE_OF, dumpOf, hasChange, changesOf, noteSent,
  afterRefusal, oscMode, perf, programParams, PROGRAM_SECTIONS, MOSS_TYPE_AT, mossOsc2Off, mossParams, DUAL_BPF,
  MOSS_SECTIONS, PART_AT, PART_SIZE, partParams, soundParams, PARTS_TAB, COMMON_SECTIONS, partSections, multiPage,
  globalParams, GLOBAL_SECTIONS, kitState, shiftOf, kitParams, kitWhole, kitSend, kitView, arpState, arpTest,
  ARP_TEST_GROUP, arpParams, arpSend, cueState, cueParams, TRACK_NAME_AT, PATTERN_NAMES, arpLabel, kitOfWord,
} = objectsFor(TRITON_RACK);
export {
  egInfo, nameBox, nameOf, arpGrid, TONES_NOTE, FIXED_NOTE_NOTE, writeParam,
};
