// Performances of Yamaha's MU80, MU90, MU100R and MU128 (sound module mode PFM). Addresses, ranges and the packing of the stored form from
// the units' operating systems (docs/devices/yamaha-mu80.md, yamaha-mu90.md).
//
// Two formats, with the same blocks in another order. An edit buffer takes and gives one address a message; the memories go as bulk
// dumps, a part's switches packed into its detune.
//
//   MU80 (SysEx model 49)               at        edit buffer    memory pp
//     common, 16 bytes                  0         09 00 00       30 pp 00
//     effects, 49, with the insertion   16        09 00 20       30 pp 20
//     EQ, 6: type and gains             65        09 00 70       30 pp 70
//     four parts, 38 (stored 35)        71        09 01-04 00    31-34 pp 00
//   MU90, MU100R, MU128 (model 59)
//     common, 24                        0         0B 00 00       40 pp 00
//     effects, 40                       24        0B 00 20       40 pp 20
//     insertion effects 1 and 2, 15     64, 79    0C 00-01 00    50-51 pp 00
//     EQ, 6                             94        0B 00 70       40 pp 70
//     four parts, 36 (stored 34)        100       09 00-03 00    30-33 pp 00; the MU100R's and MU128's bank MSB and LSB: 09 00-03 24, 30-33 pp 30
//     plug-in boards 1-3, 100 (MU128)   behind      none           60-62 pp 00: which board (7F: none) and its settings, kept as they are

import { plainPerformance, demoPerformance } from './yamaha-mu-presets.js';

/** X: the unit's tables (yamaha-xg-mu.js); data: its generated tables. unit.perf: { later: true for the second format, memories: how
 *  many, bank2: true where a part's bank has two bytes of its own (its byte 1 is then unused; oldBank: true where the presets hold something there), plugins: how many plug-in boards'
 *  settings a memory has } */
export function muPerformance({ X, data }) {
  const { later = false, memories = 128, bank2 = false, oldBank = false, plugins = 0 } = X.unit.perf ?? {};
  const MODEL = later ? 0x59 : X.OWN;
  const PERF_PARTS = 4;
  const BODY = later ? 36 : 38, tail = bank2 ? 2 : 0, PART_LEN = BODY + tail;
  const FX_AT = later ? 24 : 16, FX_LEN = later ? 40 : 49, INS_AT = 64, INS_LEN = 15, EQ_AT = later ? 94 : 65, PART_AT = later ? 100 : 71;
  const PLUG_AT = PART_AT + PERF_PARTS * PART_LEN, PLUG_LEN = 100, NO_PLUGIN = [0x7f, 0x7f, 0x7f, ...Array(PLUG_LEN - 3).fill(0)];
  const PERF_SIZE = PLUG_AT + plugins * PLUG_LEN;
  /** The place of a part's address (its bank's own two bytes follow the others there too). */
  const at0 = (p, a = 0) => PART_AT + p * PART_LEN + a;
  // the switches of a part, which its stored form keeps in the first half of the detune
  const FLAGS = later ? [[0x09, 0x40], [0x18, 0x20]] : [[0x09, 0x40], [0x1d, 0x20], [0x22, 0x10]];
  const DETUNE = 0x12, STORED_DETUNE = DETUNE - 1; // the part switch before it is left out
  const STORED_PART = BODY - FLAGS.length;
  function packPart(e) {
    const s = Array.from(e).filter((_, a) => !FLAGS.some(([f]) => f === a));
    s[STORED_DETUNE] = FLAGS.reduce((v, [f, bit]) => v | (e[f] ? bit : 0), e[DETUNE] & 15);
    return s;
  }
  function unpackPart(s) {
    const e = Array.from(s);
    for (const [f] of FLAGS) e.splice(f, 0, 0);
    for (const [f, bit] of FLAGS) e[f] = s[STORED_DETUNE] & bit ? 1 : 0;
    e[DETUNE] = s[STORED_DETUNE] & 15;
    return e;
  }

  // ------------------------------------------------------------------ the blocks: address in the edit buffer, in a memory, place, bytes
  const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const HEAD = later
    ? [{ edit: [0x0b, 0, 0], high: 0x40, low: 0, at: 0, size: 24 }, { edit: [0x0b, 0, 0x20], high: 0x40, low: 0x20, at: FX_AT, size: FX_LEN },
      ...range(2, (i) => ({ edit: [0x0c, i, 0], high: 0x50 + i, low: 0, at: INS_AT + i * INS_LEN, size: INS_LEN })), { edit: [0x0b, 0, 0x70], high: 0x40, low: 0x70, at: EQ_AT, size: 6 }]
    : [{ edit: [9, 0, 0], high: 0x30, low: 0, at: 0, size: 16 }, { edit: [9, 0, 0x20], high: 0x30, low: 0x20, at: FX_AT, size: FX_LEN }, { edit: [9, 0, 0x70], high: 0x30, low: 0x70, at: EQ_AT, size: 6 }];
  const PART_HIGH = later ? 0x30 : 0x31, partEdit = (p) => (later ? p : p + 1);
  const BLOCKS = [
    ...HEAD,
    ...range(PERF_PARTS, (p) => [
      { edit: [9, partEdit(p), 0], high: PART_HIGH + p, low: 0, at: at0(p), size: BODY, part: true },
      ...(tail ? [{ edit: [9, partEdit(p), BODY], high: PART_HIGH + p, low: 0x30, at: at0(p, BODY), size: tail }] : []),
    ]).flat(),
    ...range(plugins, (i) => ({ edit: null, high: 0x60 + i, low: 0, at: PLUG_AT + i * PLUG_LEN, size: PLUG_LEN })),
  ];
  const STORED_BLOCKS = BLOCKS.map((b) => [b.high, b.low]);
  const isMemory = (addr) => BLOCKS.some((b) => b.high === addr[0]);
  /** The bulk dumps of internal memory `slot`. */
  const storedMessages = (d, slot, ctx) => BLOCKS.map((b) => { const v = d.subarray(b.at, b.at + b.size); return X.ownBulk(ctx, [b.high, slot, b.low], b.part ? packPart(v) : Array.from(v), MODEL); });
  /** Put stored blocks into the data: { data, count, slot }. */
  function applyStored(msgs, base) {
    const d = Uint8Array.from(base);
    let count = 0, slot = null;
    for (const raw of msgs) {
      const m = raw[3] === MODEL ? X.parseOwn(raw) : null;
      const b = m?.bulk && BLOCKS.find((x) => x.high === m.addr[0] && x.low === m.addr[2]);
      if (!b) continue;
      slot = m.addr[1];
      d.set(b.part ? unpackPart(m.data.slice(0, STORED_PART)) : m.data.slice(0, b.size), b.at);
      count++;
    }
    return { data: d, count, slot };
  }
  const PRESET_PART = STORED_PART + tail, PRESET_NAMES = data.PRESETS.map((x) => x.trim());
  /** A preset performance from its record in the ROM, which has the blocks in this order, the parts packed. */
  function fromRecord(r) {
    const part = (p) => { const s = r.subarray(PART_AT + p * PRESET_PART, PART_AT + (p + 1) * PRESET_PART); const e = unpackPart(s.subarray(0, STORED_PART)); if (bank2 && !oldBank) e[1] = 0; return [...e, ...s.subarray(STORED_PART)]; };
    return Uint8Array.from([...r.subarray(0, PART_AT), ...range(PERF_PARTS, part).flat(), ...range(plugins, () => NO_PLUGIN).flat()]);
  }
  const perfName = (d) => String.fromCharCode(...d.subarray(0, 12)).trimEnd();

  // ------------------------------------------------------------------ parameters
  const { signed, panText, noteText, SWITCH } = X;
  const semis = (v) => `${signed(v)} semitones`;
  const pan1 = { min: 1, format: panText };
  const fxAt = (a) => a - 0x20 + FX_AT;
  const fxAddr = (a) => (later ? [0x0b, 0, a] : [9, 0, a]);
  // an effect in the performance: its type, first and tenth parameter: [address, place]; bytes a parameter
  const inFx = (a) => ({ addr: fxAddr(a), at: fxAt(a) });
  const inIns = (i, a) => ({ addr: [0x0c, i, a], at: INS_AT + i * INS_LEN + a });
  const FX = {
    reverb: { kind: 'reverb', title: 'Reverb', type: inFx(0x20), p1: inFx(0x22), bytes: 1, count: 5 },
    chorus: { kind: 'chorus', title: 'Chorus', type: inFx(0x29), p1: inFx(0x2b), bytes: 1, count: 4 },
    variation: { kind: 'variation', title: 'Variation', type: inFx(0x33), p1: inFx(0x35), bytes: 2, count: 5, p10: inFx(0x3f) },
    ...(later ? Object.fromEntries(range(2, (i) => [`insertion${i + 1}`, { kind: 'insertion', title: `${X.unit.insertName} ${i + 1}`, type: inIns(i, 0), p1: inIns(i, 2), bytes: 2, count: 5, p10: inIns(i, 0x0c), part: inIns(i, 0x0e), index: i }]))
      : { insertion: { kind: 'insertion', title: X.unit.insertName, type: inFx(0x48), p1: inFx(0x4a), bytes: 1, count: 5, p10: inFx(0x4f), part: inFx(0x50), index: 0 } }),
  };
  const typeOf = (f, d) => X.EFFECT_TYPES[f.kind].find((t) => t[0] === d[f.type.at] && t[1] === d[f.type.at + 1]) ?? null;
  // start value i of a type as `bytes` bytes (the variation's are in pairs already, the insertion effects' one value each)
  const startOf = (f, t, i) => { if (f.kind === 'variation') return t[6].slice(i * 2, i * 2 + 2); const v = t[6][i]; return f.bytes === 2 ? [v >> 7, v & 127] : [v]; };
  /** Put the values of an effect type into the performance (the parameters it keeps: 1-5, and 10 of the variation and the insertion effect). */
  function loadPerfType(f, t, d) {
    for (let i = 0; i < f.count; i++) d.set(startOf(f, t, i), f.p1.at + i * f.bytes);
    if (f.p10) d.set(startOf(f, t, 9), f.p10.at);
  }
  const PART_CHOICE = [[0, 'Part 1'], [1, 'Part 2'], [2, 'Part 3'], [3, 'Part 4'], [64, 'A/D part 1'], [65, 'A/D part 2'], [127, 'Off']];
  const partOf = (at) => ({ control: 'list', options: PART_CHOICE, dynamic: (d) => (PART_CHOICE.some(([x]) => x === d[at]) ? {} : { options: [...PART_CHOICE, [d[at], `Off (${d[at]})`]] }) });
  // the later units' insertion effects: with AD Part on they can be on the A/D parts, not on parts 3 and 4
  const AD_PART = 0x0f;
  const insOptions = (d) => PART_CHOICE.filter(([v]) => v === 127 || (d[AD_PART] ? v !== 2 && v !== 3 : v < 64));
  const insPart = (at) => (later ? { control: 'list', options: PART_CHOICE, dynamic: (d) => ({ options: insOptions(d) }) } : partOf(at));
  // a part that AD Part does not allow becomes Off: the MU100R does it by itself, the MU90 and the MU1000 keep the old value over MIDI
  const VAR_PART = inFx(0x47);
  const adPartLost = (d) => [VAR_PART, ...Object.values(FX).map((f) => f.part)].filter((x) => x && !insOptions(d).some(([v]) => v === d[x.at]));
  const adPartChanged = (d) => { for (const { at } of adPartLost(d)) d[at] = 127; };
  function effectParams() {
    const out = [];
    for (const [key, f] of Object.entries(FX)) {
      const { kind, title } = f, o = f.type.at, group = title, wide = f.bytes === 2;
      const get = (d) => d[o] * 128 + d[o + 1];
      const types = X.EFFECT_TYPES[kind].map((t) => [t[0] * 128 + t[1], t[2]]);
      out.push({
        key: `${key}Type`, label: `${title} Type`, offset: o, size: 2, min: 0, max: 0x3fff, section: 'effects', group, relayout: true, control: 'list', options: types, get,
        set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; },
        dynamic: (d) => (types.some(([v]) => v === get(d)) ? {} : { options: [...types, [get(d), `Type ${d[o]}/${d[o + 1]}`]] }),
        after: (d, v) => { const t = X.EFFECT_TYPES[kind].find((x) => x[0] * 128 + x[1] === v); if (t) loadPerfType(f, t, d); },
        addr: f.type.addr,
      });
      for (const i of [...range(f.count, (k) => k), ...(f.p10 ? [9] : [])]) {
        const { addr, at } = i === 9 ? f.p10 : { addr: [f.p1.addr[0], f.p1.addr[1], f.p1.addr[2] + i * f.bytes], at: f.p1.at + i * f.bytes };
        out.push({
          key: `${key}P${i + 1}`, label: `${title} parameter ${i + 1}`, offset: at, size: f.bytes, min: 0, max: wide ? 0x3fff : 127, section: 'effects', group, addr,
          ...(wide ? { get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; } } : {}),
          dynamic: (d) => { const s = X.fxParam(kind, typeOf(f, d), i); if (!s) return { hidden: true }; const { panel, free, ...rest } = s; return rest; },
        });
      }
      const one = (name, label, a, extra = {}) => out.push({ key: `${key}${name}`, label, offset: fxAt(a), min: 0, max: 127, section: 'effects', group, addr: fxAddr(a), ...extra });
      if (kind === 'reverb') { one('Return', 'Reverb Return', 0x27); one('Pan', 'Reverb Pan', 0x28, pan1); }
      if (kind === 'chorus') { one('Return', 'Chorus Return', 0x30); one('Pan', 'Chorus Pan', 0x31, pan1); one('ToReverb', 'Send Chorus to Reverb', 0x32); }
      if (f.part) out.push({ key: `${key}Part`, label: X.unit.insertPart.replace('#', f.index + 1), offset: f.part.at, min: 0, max: 127, section: 'effects', group, addr: f.part.addr, help: 'The part the effect works on.', ...insPart(f.part.at) });
      if (kind === 'variation') {
        one('Mode', 'VarConnect', 0x46, { options: [[0, 'Insertion'], [1, 'System']], relayout: true, help: 'Insertion: the effect works on one part, inside its signal. System: every part sends to it.' });
        one('Part', 'Variation Part', 0x47, { help: 'The part the effect works on in Insertion mode.', ...insPart(fxAt(0x47)) });
        one('Return', 'Variation Return', 0x41, { help: 'Used in System mode.' });
        one('Pan', 'Variation Pan', 0x42, { ...pan1, help: 'Used in System mode.' });
        one('ToReverb', 'Send Variation to Reverb', 0x43, { help: 'Used in System mode.' });
        one('ToChorus', 'Send Variation to Chorus', 0x44, { help: 'Used in System mode.' });
      }
    }
    // the EQ: a type brings its frequencies and gains; a performance keeps the type and the gains
    const eq = (i) => fxAddr(0x70 + i);
    out.push({ key: 'eqType', label: 'EQ Type', offset: EQ_AT, min: 0, max: 4, options: X.EQ_TYPES.map((t, v) => [v, t]), section: 'effects', group: 'EQ', addr: eq(0), relayout: true, after: (d, v) => loadEq(v, d) });
    for (let b = 0; b < 5; b++) out.push({ key: `eq${b}`, label: `EQ band ${b + 1}`, offset: EQ_AT + 1 + b, min: 52, max: 76, format: (v) => `${signed(v)} dB`, section: 'effects', group: 'EQ', addr: eq(1 + b), dynamic: (d) => ({ label: `EQ ${X.eqFreq(X.EQ_LOAD[Math.min(4, d[EQ_AT])][b * 4 + 1])}` }) });
    return out;
  }
  function loadEq(v, d) { for (let b = 0; b < 5; b++) if (X.EQ_LOAD[v]) d[EQ_AT + 1 + b] = X.EQ_LOAD[v][b * 4]; }

  const SFX = 127; // the bank byte of the SFX voices
  const bankMsb = (b) => (b === SFX ? 64 : 0), bankLsb = (b) => (b === SFX ? 0 : b);
  const BANKS = bank2 ? X.BANK_OPTIONS.filter(([v]) => v < 126 * 128) : [...X.BANK_OPTIONS.filter(([v]) => v < 128), [SFX, 'SFX 064']];
  const bankAt = (p) => at0(p, bank2 ? BODY : 1);
  /** The bank of part p: MSB and LSB. */
  const bankOf = (d, p) => { const o = bankAt(p); return bank2 ? [d[o], d[o + 1]] : [bankMsb(d[o]), bankLsb(d[o])]; };
  // where the formats differ: [address on the MU80, on the later units]
  const AT = Object.fromEntries(Object.entries({ poly: [0x1d, 0x18], velDepth: [0x1e, 0x19], velOffset: [0x1f, 0x1a], low: [0x20, 0x1b], high: [0x21, 0x1c], velLow: [0x24, 0x1d], velHigh: [0x25, 0x1e] }).map(([k, v]) => [k, v[later ? 1 : 0]]));
  const MODULATION = (a) => [
    [a, 'MW LFO PMod', 'Controllers', { help: 'Modulation wheel: vibrato depth.' }], [a + 1, 'MW LFO FMod', 'Controllers', { help: 'Modulation wheel: filter modulation depth.' }],
    [a + 2, 'Pitch Bend Control', 'Controllers', { min: 0x28, max: 0x58, format: semis }],
    [a + 3, 'AC1 Filter Control', 'Controllers', { format: signed }], [a + 4, 'AC1 Amplitude Control', 'Controllers', { format: signed }],
  ];
  const portamento = (a, group) => [[a, 'Portamento Sw', group, SWITCH], [a + 1, 'Portamento Time', group, {}]];
  const PART_LIST = [
    [0x09, 'Part', 'Voice', SWITCH],
    [AT.poly, 'Mono/Poly', 'Voice', { options: [[0, 'mono'], [1, 'poly']] }],
    [0x02, 'Volume', 'Mix', {}], [0x03, 'Pan', 'Mix', { format: panText }], [0x04, 'Dry Level', 'Mix', { help: 'Used while the variation effect is in System mode.' }],
    [0x06, 'Reverb Send', 'Mix', {}], [0x05, 'Chorus Send', 'Mix', {}], [0x07, 'Variation Send', 'Mix', { help: 'Used while the variation effect is in System mode.' }],
    [0x08, 'Note Shift', 'Pitch and range', { min: 0x28, max: 0x58, format: semis }],
    [DETUNE, 'Detune', 'Pitch and range', { nibbles: 2, min: 0, max: 255, format: (v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz` }],
    [AT.low, 'Note Limit Low', 'Pitch and range', { format: noteText, control: 'list' }], [AT.high, 'Note Limit High', 'Pitch and range', { format: noteText, control: 'list' }],
    [AT.velLow, 'Velocity Limit Low', 'Pitch and range', { min: 1 }], [AT.velHigh, 'Velocity Limit High', 'Pitch and range', { min: 1 }],
    [AT.velDepth, 'Velocity Depth', 'Pitch and range', {}], [AT.velOffset, 'Velocity Offset', 'Pitch and range', {}],
    ...(later ? [] : portamento(0x22, 'Pitch and range')),
    [0x0a, 'Filter Cutoff', 'Filter and EG', { format: signed }], [0x0b, 'Filter Resonance', 'Filter and EG', { format: signed }],
    ...(later ? [[0x23, 'HPF Cutoff', 'Filter and EG', { format: signed }]] : []),
    [0x0c, 'EG Attack Time', 'Filter and EG', { format: signed }], [0x0d, 'EG Decay Time', 'Filter and EG', { format: signed }], [0x0e, 'EG Release Time', 'Filter and EG', { format: signed }],
    ...(later ? [[0x21, 'EQ Low Freq', 'EQ', { min: 4, max: 40, format: X.eqFreq }], [0x1f, 'EQ Low Gain', 'EQ', { format: signed }], [0x22, 'EQ High Freq', 'EQ', { min: 28, max: 58, format: X.eqFreq }], [0x20, 'EQ High Gain', 'EQ', { format: signed }]] : []),
    [0x0f, 'Vibrato Rate', 'Vibrato', { format: signed }], [0x10, 'Vibrato Depth', 'Vibrato', { format: signed }], [0x11, 'Vibrato Delay', 'Vibrato', { format: signed }],
    [0x14, 'Pitch EG Initial Level', 'Pitch EG', { format: signed }], [0x15, 'Pitch EG Attack Time', 'Pitch EG', { format: signed }],
    [0x16, 'Pitch EG Release Level', 'Pitch EG', { format: signed }], [0x17, 'Pitch EG Release Time', 'Pitch EG', { format: signed }],
    ...(later ? [] : MODULATION(0x18)),
  ];
  // a low note limit set above the high one takes the high one along, and the other way round
  const pushes = X.unit.pushLimits !== false;
  const limits = (p, a) => (d, v) => { const o = at0(p, a === AT.low ? AT.high : AT.low); if (a === AT.low ? d[o] < v : d[o] > v) d[o] = v; };
  function partParams() {
    const out = [];
    for (let p = 0; p < PERF_PARTS; p++) {
      const base = { section: `p${p}`, part: p }, bank = bankAt(p), pgm = at0(p, 0);
      const getBank = (d) => (bank2 ? d[bank] * 128 + d[bank + 1] : d[bank]);
      const two = bank2 ? { size: 2, max: 0x3fff, get: getBank, set: (d, v) => { d[bank] = v >> 7; d[bank + 1] = v & 127; } } : {};
      out.push(
        { ...base, key: `p${p}_bank`, label: 'Bank', offset: bank, min: 0, max: 127, group: 'Voice', kind: 'voice', relayout: true, control: 'list', options: BANKS, ...two, dynamic: (d) => (BANKS.some(([v]) => v === getBank(d)) ? {} : { options: [...BANKS, [getBank(d), `Bank ${bankOf(d, p).join('/')}`]] }), help: 'The unit takes a bank together with a voice, so the editor sends both.' },
        { ...base, key: `p${p}_voice`, label: 'Voice', offset: pgm, min: 0, max: 127, group: 'Voice', kind: 'voice', control: 'list', options: X.voiceOptions(0, 0), dynamic: (d, ctx) => ({ options: X.voiceOptions(...bankOf(d, p), X.basicVoices(ctx)) }) },
        ...PART_LIST.map(([a, label, group, extra]) => ({ ...(pushes && (a === AT.low || a === AT.high) ? { after: limits(p, a) } : {}), ...base, key: `p${p}_${a.toString(16).padStart(2, '0')}`, label, offset: at0(p, a), min: 0, max: 127, group, addr: [9, partEdit(p), a], ...extra })),
      );
    }
    return out;
  }
  const common = (a) => (later ? [0x0b, 0, a] : [9, 0, a]);
  const PERF = [
    { key: 'volume', label: 'Pfm Vol', offset: 0x0c, min: 0, max: 127, section: 'common', group: 'Performance', addr: common(0x0c) },
    { key: 'pan', label: 'Pfm Pan', offset: 0x0d, min: 0, max: 127, section: 'common', group: 'Performance', addr: common(0x0d), ...pan1 },
    { key: 'ac1', label: 'AC1 CC No.', offset: 0x0e, min: 0, max: 95, section: 'common', group: 'Performance', control: 'cc', addr: common(0x0e), help: 'The controller that works as AC1.' },
    ...(later ? [
      { key: 'adPart', label: 'AD Part', offset: AD_PART, min: 0, max: 1, section: 'common', group: 'Performance', addr: common(AD_PART), ...SWITCH, relayout: true, after: adPartChanged, help: 'On: the two A/D parts belong to the performance. The variation and insertion effects can then work on them, not on parts 3 and 4.' },
      ...[...MODULATION(0x10), [0x15, 'AC1 LFO FMod', 'Controllers', { help: 'AC1: filter modulation depth.' }], ...portamento(0x16, 'Controllers')].map(([a, label, group, extra]) => ({ key: `c_${a.toString(16)}`, label, offset: a, min: 0, max: 127, section: 'common', group, addr: common(a), ...extra })),
    ] : []),
    ...effectParams(),
    ...partParams(),
  ];
  const START = plainPerformance({ size: PERF_SIZE, PERF, partAt: at0, types: Object.values(FX).map((f) => ({ kind: f.kind, list: X.EFFECT_TYPES[f.kind], at: f.type.at, load: (t, d) => loadPerfType(f, t, d) })) });
  for (let i = 0; i < plugins; i++) START.set(NO_PLUGIN, PLUG_AT + i * PLUG_LEN);
  const perfInit = () => Uint8Array.from(START);
  /** The demo unit's preset n (the presets again and again). */
  const demoPreset = (n) => demoPerformance(START, at0, PRESET_NAMES[n % PRESET_NAMES.length], n % PRESET_NAMES.length);
  const perfVoice = (d, p) => X.voiceName(...bankOf(d, p), d[at0(p, 0)]);

  // ------------------------------------------------------------------ the edit buffer
  const set = (ctx, addr, bytes) => X.ownSet(ctx, addr, bytes, MODEL);
  /** The message(s) for one changed parameter (its value already in d). */
  function sendPerf(p, _v, d, ctx) {
    if (p.kind === 'voice') return [bank2 ? set(ctx, [9, partEdit(p.part), BODY], Array.from(d.subarray(bankAt(p.part), bankAt(p.part) + 2))) : set(ctx, [9, partEdit(p.part), 1], [d[at0(p.part, 1)]]), set(ctx, [9, partEdit(p.part), 0], [d[at0(p.part, 0)]])];
    const out = set(ctx, p.addr, Array.from(d.subarray(p.offset, p.offset + (p.nibbles || p.size || 1))));
    return p.key === 'adPart' ? [out, ...adPartLost(d).map((x) => set(ctx, x.addr, [127]))] : out;
  }
  const nameMessages = (d, ctx) => range(12, (i) => set(ctx, common(i), [d[i]]));

  // addresses of two bytes: types, wide parameters, the detune
  const TWO = new Set([...Object.values(FX).flatMap((f) => [f.type.at, ...(f.bytes === 2 ? [...range(f.count, (i) => f.p1.at + i * 2), f.p10.at] : [])]), ...range(PERF_PARTS, (p) => at0(p, DETUNE)), ...(bank2 ? range(PERF_PARTS, bankAt) : [])]);
  /** Every address of the edit buffer in the order it is sent (types before their parameters, a bank before its program): [address, place, bytes]. */
  const EDIT_ORDER = BLOCKS.filter((b) => b.edit).flatMap((b) => {
    const out = [];
    for (let a = 0; a < b.size;) { const n = TWO.has(b.at + a) ? 2 : 1; out.push([[b.edit[0], b.edit[1], b.edit[2] + a], b.at + a, n]); a += n; }
    if (b.part) out.splice(0, 2, ...(bank2 ? [[[9, b.edit[1], BODY], b.at + BODY, 2], out[1], out[0]] : [out[1], out[0]])); // the bank before the program
    return b.edit[2] === BODY && b.edit[0] === 9 ? [] : out;
  });
  /** The whole performance into the edit buffer (it takes no bulk dump). */
  const editMessages = (d, ctx) => EDIT_ORDER.map(([addr, at, n]) => set(ctx, addr, Array.from(d.subarray(at, at + n))));
  return { MODEL, memories, later, plugins, PERF_SIZE, PERF_PARTS, partAt: at0, AT, BLOCKS, STORED_BLOCKS, isMemory, storedMessages, applyStored, fromRecord, demoPreset, PRESET_NAMES, perfInit, perfName, PERF, FX, EQ_AT, AD_PART, adPartChanged, loadPerfType, loadEq, perfVoice, sendPerf, nameMessages, EDIT_ORDER, editMessages };
}
