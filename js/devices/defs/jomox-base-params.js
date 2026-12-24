// Jomox AirBase 99 and JazBase: one board with two operating systems and sample sets. Where everything is in the memory,
// the messages and the parameters, from the OS (PIC17C43) of each and checked against it in an emulator
// (tools/jomox/airbase.mjs, tests/jomox-airbase99-emu.test.js, tests/jomox-jazbase-emu.test.js);
// docs/devices/jomox-airbase99.md and jomox-jazbase.md have the details.
//
// The editor's kit: the unit's kit record (8 characters, the numbers of ten sounds, one unused byte), then the ten sounds
// themselves (63 bytes), in the order the unit keeps them in its edit buffer; on the JazBase then the sample starts of
// HiHat, Clap, Rims, Crash and Ride, which its memory keeps in tables of their own.
import { readParam, writeParam } from '../../core/model/memmap.js';

/** samples: the display's names of the four samples; starts: the unit has a sample start (JazBase). */
export function baseModel({ samples, starts = false }) {
  const RECORD = 19, SIZE = starts ? 87 : 82, NUMBERS = 8;
  const KITS = 256, USER_BANKS = 3, ROM = 3, ROM_COUNT = 100;
  const three = (v) => String(v).padStart(3, '0');
  const slotText = (bank, i) => `Bank${bank === ROM ? 'ROM' : three(bank)} KitNo${three(i)}`;

  const START_AREA = 0x78e0; // right after the last kit; unused memory on the AirBase

  // ------------------------------------------------------------------ the ten sounds
  // base: where sound 0 is in the unit's memory; notes: what plays it
  const PARTS = [
    { key: 'bd', label: 'Kick', size: 9, base: 0x0000, level: 8, note: 36 },
    { key: 'sd', label: 'Snare', size: 6, base: 0x0900, level: 5, note: 40 },
    { key: 'lt', label: 'LoTom', size: 3, base: 0x0f00, level: 2, note: 41 },
    { key: 'ht', label: 'HiTom', size: 3, base: 0x1200, level: 2, note: 43 },
    { key: 'hh', label: 'HiHat', size: 12, base: 0x1500, level: 8, note: 42 },
    { key: 'cp', label: 'Clap', size: 6, base: 0x2100, level: 5, note: 39 },
    { key: 'rm', label: 'Rims', size: 6, base: 0x2700, level: 5, note: 37 },
    { key: 'cr', label: 'Crash', size: 6, base: 0x2d00, level: 5, note: 49 },
    { key: 'rd', label: 'Ride', size: 6, base: 0x3300, level: 5, note: 52 },
    { key: 'lf', label: 'LFOs', size: 6, base: 0x3900 },
  ];
  { let at = RECORD; PARTS.forEach((p, i) => { p.index = i; p.at = at; at += p.size; });
    // startAt: the sample start in the kit; startBase: that of sound 0 in the unit's memory
    if (starts) PARTS.slice(4, 9).forEach((p, i) => { p.startAt = at + i; p.startBase = START_AREA + KITS * i; }); }
  const partOf = (key) => PARTS.find((p) => p.key === key);

  // ------------------------------------------------------------------ the unit's memory (as its dump holds it)
  const MEMORY = 0x7fe0, KIT_AREA = 0x3fe0, SYSTEM = 0x7fd0, SYSTEM_SIZE = 16;
  const kitAt = (bank, i) => KIT_AREA + RECORD * (bank * KITS + i);
  /** Kit `i` of user bank `bank` with its sounds, out of a whole memory. */
  function kitFrom(mem, bank, i) {
    const d = new Uint8Array(SIZE);
    d.set(mem.subarray(kitAt(bank, i), kitAt(bank, i) + RECORD));
    for (const p of PARTS) putSound(d, p, soundFrom(mem, p, d[NUMBERS + p.index]));
    return d;
  }
  /** Sound `n` of an instrument: its bytes, then its sample start where it has one. */
  const soundFrom = (mem, p, n) => {
    const own = mem.subarray(p.base + p.size * n, p.base + p.size * (n + 1));
    return p.startAt ? Uint8Array.from([...own, mem[p.startBase + n]]) : own;
  };
  const soundIn = (d, p) => (p.startAt ? Uint8Array.from([...d.subarray(p.at, p.at + p.size), d[p.startAt]]) : d.subarray(p.at, p.at + p.size));
  function putSound(d, p, bytes) { d.set(bytes.subarray(0, p.size), p.at); if (p.startAt) d[p.startAt] = bytes[p.size]; return d; }
  /** A plain kit of our own: LFOs still, effects of every sound off, all levels alike. */
  function initKit() {
    const d = new Uint8Array(SIZE);
    setName(d, 'Init');
    d.set([
      64, 64, 128, 0, 0, 0, 64, 4, 200, // Kick: tune, pitch, decay, harmonics, pulse, noise, attack, EQ, level
      96, 128, 128, 0, 128, 200, // Snare: tune, snappy, decay, detune, noise tune, level
      96, 32, 200, 160, 32, 200, // toms: tune, decay, level
      128, 0, 20, 40, 0, 60, 160, 0x10, 200, 255, 0, 0, // HiHat: tune, closed, open, the plain sample, level, filter open
      ...[0, 1, 2, 3].flatMap(() => [128, 0, 20, 120, 0, 200]), // Clap, Rims, Crash, Ride: tune, attack, peak, decay, sample, level
      0, 128, 0, 128, 0, 0, // LFOs: intensity and rate of each, destinations, waves
    ], RECORD);
    return d;
  }

  // ------------------------------------------------------------------ names: 8 characters; 80 is an empty place too
  const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, 8), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
  function setName(d, text) {
    if (String(text).trimEnd() === nameOf(d)) return d;
    const t = String(text).padEnd(8).slice(0, 8);
    for (let i = 0; i < 8; i++) { const c = t.charCodeAt(i); d[i] = c >= 32 && c < 127 ? c : 32; }
    return d;
  }

  // ------------------------------------------------------------------ messages
  // F0 31 <what> 56 <channel> ... F7; data bytes as two (top bit, seven bits)
  const MAKER = 0x31, UNIT = 0x56, ASK = 0x0e, DUMP = 0x7f, LOW = 0x3e, HIGH = 0x3f;
  const isOurs = (raw) => raw[0] === 0xf0 && raw[1] === MAKER && raw[3] === UNIT && raw.length >= 6;
  const ask = (ctx) => [0xf0, MAKER, ASK, UNIT, (ctx?.channel ?? 0) & 15, 0xf7];
  function pack(head, data) {
    const out = new Uint8Array(head.length + 2 * data.length + 1);
    out.set(head);
    data.forEach((b, i) => { out[head.length + 2 * i] = b >> 7; out[head.length + 2 * i + 1] = b & 127; });
    out[out.length - 1] = 0xf7;
    return out;
  }
  /** Write `data` at `at` of the memory: sounds with 3E, kits (from KIT_AREA) with 3F and their own count. */
  function write(ctx, at, data) {
    const kits = at >= KIT_AREA, a = kits ? at - KIT_AREA : at;
    return pack([0xf0, MAKER, kits ? HIGH : LOW, UNIT, (ctx?.channel ?? 0) & 15, a >> 7, a & 127], data);
  }
  const dumpOf = (ctx, mem) => pack([0xf0, MAKER, DUMP, UNIT, (ctx?.channel ?? 0) & 15], mem);
  /** {op, channel, at?, data?} of one of the unit's messages, or null. */
  function parse(raw) {
    if (!raw || !isOurs(raw) || raw[raw.length - 1] !== 0xf7) return null;
    const op = raw[2], channel = raw[4];
    if (op === ASK) return { op, channel };
    if (op !== DUMP && op !== LOW && op !== HIGH) return null;
    const from = op === DUMP ? 5 : 7, n = raw.length - 1 - from;
    if (n < 0 || n % 2) return null;
    const data = new Uint8Array(n / 2);
    for (let i = 0; i < data.length; i++) data[i] = (raw[from + 2 * i] & 1) << 7 | (raw[from + 2 * i + 1] & 127);
    if (op === DUMP) return data.length === MEMORY ? { op, channel, at: 0, data } : null;
    return { op, channel, at: (raw[5] << 7 | raw[6]) + (op === HIGH ? KIT_AREA : 0), data };
  }
  const isDump = (raw) => raw.length === 2 * MEMORY + 6 && !!parse(raw);
  /** The messages that select a kit: the bank (each user bank has two halves of 128), then the program. */
  function select(ctx, bank, i) {
    const ch = (ctx?.channel ?? 0) & 15;
    return [[0xb0 | ch, 32, bank * 2 + (i >> 7)], [0xc0 | ch, i & 127]];
  }
  /** One instrument of a kit into sound `n`. */
  function soundMessages(ctx, p, n, d) {
    const out = [write(ctx, p.base + p.size * n, d.subarray(p.at, p.at + p.size))];
    if (p.startAt) out.push(write(ctx, p.startBase + n, d.subarray(p.startAt, p.startAt + 1)));
    return out;
  }
  /** A kit into its place, its sounds first. */
  function kitMessages(ctx, bank, i, d) {
    return [...PARTS.flatMap((p) => soundMessages(ctx, p, d[NUMBERS + p.index], d)), write(ctx, kitAt(bank, i), d.subarray(0, RECORD))];
  }
  const BLOCK = 2304;
  /** A whole memory as writes: all sounds, then all kits; the unit's own settings stay. */
  function memoryMessages(ctx, mem) {
    const out = [];
    const add = (from, to, step) => { for (let a = from; a < to; a += step) out.push(write(ctx, a, mem.subarray(a, Math.min(to, a + step)))); };
    for (const p of PARTS) add(p.base, p.base + p.size * KITS, BLOCK - (BLOCK % p.size));
    if (starts) add(START_AREA, START_AREA + 5 * KITS, 5 * KITS);
    add(KIT_AREA, kitAt(USER_BANKS, 0), RECORD * 128);
    return out;
  }

  // ------------------------------------------------------------------ parameters
  const OFF_ON = [[0, 'OFF'], [1, 'ON']];
  const SAMPLES = samples.map((l, i) => [i, l]);
  const WAVES = ['Sup (saw up)', 'Sdo (saw down)', 'TRI (triangle)', 'RCT (square)'].map((l, i) => [i, l]);
  const DESTS = [['BDt', 'Kick tune'], ['SDt', 'Snare tune'], ['LTt', 'LoTom tune'], ['HTt', 'HiTom tune'], ['HHt', 'HiHat tune'], ['FIL', 'HiHat filter'], ['CPt', 'Clap tune'], ['RMt', 'Rims tune'], ['CRt', 'Crash tune'], ['RDt', 'Ride tune']].map(([l, what]) => `${l} (${what})`);
  const AFTER = 'Heard after Store';
  const PARAMS = [];

  /** A parameter of a sound. o.cc: its controller; o.value(v) -> 0-127 what it sends (default: the byte's top seven bits). */
  function add(part, off, key, label, shown, group, o = {}) {
    const p = partOf(part), { value, back, ...rest } = o;
    const param = {
      key: `${part}.${key}`, section: part, group, label, offset: p.at + off,
      ...(rest.options ? {} : { min: 0, max: 255 }),
      ...rest,
      help: [rest.help, shown && shown !== label ? `${shown} on the display` : null, rest.cc ? `controller ${rest.cc}` : null].filter(Boolean).join('; ') || undefined,
    };
    param.value = value ?? ((v) => v >> 1);
    param.back = back ?? ((c) => c * 2);
    param.send = rest.cc ? (v, ctx) => [0xb0 | (ctx?.channel ?? 0) & 15, rest.cc, Math.min(127, param.value(v))] : () => null;
    PARAMS.push(param);
    return param;
  }
  const SAMPLE_CC = 62;
  const after = (part, off, key, label, shown, bit, o = {}) => add(part, off, key, label, shown, AFTER, { shift: bit, bits: 1, options: OFF_ON, control: 'switch', ...o });

  // the number of each sound, first on its page; send() lives in jomox-airbase99.js, which knows the memory read
  PARTS.forEach((p) => PARAMS.push({ key: `${p.key}.no`, section: p.key, group: 'Stored sound', label: 'Sound', offset: NUMBERS + p.index, options: Array.from({ length: KITS }, (_, v) => [v, three(v)]), help: 'Which stored sound this kit uses. All kits share 256 of each' }));

  add('bd', 0, 'tune', 'Tune', 'Tune', 'Kick', { cc: 100 });
  add('bd', 1, 'pitch', 'Pitch', 'Pitch', 'Kick', { cc: 101 });
  add('bd', 2, 'decay', 'Decay', 'Decay', 'Kick', { cc: 102 });
  add('bd', 3, 'harmonics', 'Harmonics', 'Harmo', 'Kick', { cc: 103 });
  add('bd', 4, 'pulse', 'Pulse', 'Pulse', 'Kick', { cc: 104 });
  add('bd', 5, 'noise', 'Noise', 'Noise', 'Kick', { cc: 105 });
  add('bd', 6, 'attack', 'Attack', 'Attac', 'Kick', { cc: 106 });
  add('bd', 7, 'eq', 'EQ', 'EQ', 'Kick', { cc: 107, bits: 3, max: 7, value: (v) => v << 4, back: (c) => c >> 4 });
  add('bd', 8, 'level', 'Level', 'Level', 'Kick', { cc: 117 });

  add('sd', 0, 'tune', 'Tune', 'Tune', 'Snare', { cc: 108 });
  add('sd', 4, 'noisetune', 'Noise tune', 'NoiTu', 'Snare', { cc: 112 });
  add('sd', 3, 'detune', 'Detune', 'Detun', 'Snare', { cc: 111, bits: 4, max: 15, format: (v) => String(v * 16), parse: (t) => Math.round(parseInt(t, 10) / 16), value: (v) => v << 3, back: (c) => c >> 3 });
  add('sd', 1, 'snappy', 'Snappy', 'Snapp', 'Snare', { cc: 109 });
  add('sd', 2, 'decay', 'Decay', 'Decay', 'Snare', { cc: 110 });
  add('sd', 5, 'level', 'Level', 'Level', 'Snare', { cc: 118 });

  for (const [k, cc] of [['lt', 12], ['ht', 15]]) {
    const g = partOf(k).label;
    add(k, 0, 'tune', 'Tune', 'Tune', g, { cc });
    add(k, 1, 'decay', 'Decay', 'Decay', g, { cc: cc + 1, bits: 6, max: 63, format: (v) => String(v * 4), parse: (t) => Math.round(parseInt(t, 10) / 4), value: (v) => v << 1, back: (c) => c >> 1 });
    add(k, 2, 'level', 'Level', 'Level', g, { cc: cc + 2 });
  }

  add('hh', 0, 'tune', 'Tune', 'Tune', 'HiHat', { cc: 18 });
  add('hh', 8, 'level', 'Level', 'Level', 'HiHat', { cc: 25 });
  add('hh', 1, 'chattack', 'Attack', 'CHAtt', 'Closed', { cc: 19 });
  add('hh', 2, 'chpeak', 'Peak time', 'CHPkT', 'Closed', { cc: 20 });
  add('hh', 3, 'chdecay', 'Decay', 'CHDec', 'Closed', { cc: 21, max: 250 });
  add('hh', 4, 'ohattack', 'Attack', 'OHAtt', 'Open', { cc: 22 });
  add('hh', 5, 'ohpeak', 'Peak time', 'OHPkT', 'Open', { cc: 23 });
  add('hh', 6, 'ohdecay', 'Decay', 'OHDec', 'Open', { cc: 24, max: 250 });
  add('hh', 7, 'sample', 'Sample', 'Smple', 'Sample', { cc: SAMPLE_CC, bits: 2, options: SAMPLES, value: (v) => v });
  add('hh', 7, 'reverse', 'Reverse', 'Revrs', 'Sample', { cc: SAMPLE_CC, shift: 6, bits: 1, options: OFF_ON, control: 'switch', value: (v) => 20 + v });
  const sourceBits = (d) => d[partOf('hh').at + 7] >> 3 & 3;
  add('hh', 7, 'source', 'Source', 'Sourc', 'Sample', {
    cc: SAMPLE_CC, options: [[2, 'NOR'], [3, 'FIL'], [1, 'NOI']], value: (v) => ({ 2: 32, 3: 33, 1: 34 })[v],
    // both bits clear is NOR on the display too
    get: (d) => sourceBits(d) || 2,
    set: (d, v) => { const at = partOf('hh').at + 7; if ((sourceBits(d) || 2) !== v) d[at] = d[at] & ~0x18 | v << 3; },
    help: 'NOR: the sample; FIL: the sample through the filter; NOI: noise',
  });
  add('hh', 10, 'cuthp', 'Cut HP', 'CutHP', 'Filter', { cc: 59 });
  add('hh', 9, 'cutlp', 'Cut LP', 'CutLP', 'Filter', { cc: 60 });
  add('hh', 11, 'reso', 'Resonance', 'Reson', 'Filter', { cc: 61 });

  [['cp', 26, 8, 24], ['rm', 44, 4, 22], ['cr', 49, 12, 26], ['rd', 54, 16, 28]].forEach(([k, cc, sample, reverse]) => {
    const g = partOf(k).label;
    add(k, 0, 'tune', 'Tune', 'Tune', g, { cc });
    add(k, 1, 'attack', 'Attack', 'Attac', g, { cc: cc + 1 });
    add(k, 2, 'peak', 'Peak time', 'PeakT', g, { cc: cc + 2, max: k === 'cr' || k === 'rd' ? 250 : 255 });
    add(k, 3, 'decay', 'Decay', 'Decay', g, { cc: cc + 3 });
    add(k, 5, 'level', 'Level', 'Level', g, { cc: cc + 4 });
    add(k, 4, 'sample', 'Sample', 'Smple', 'Sample', { cc: SAMPLE_CC, bits: 2, options: SAMPLES, value: (v) => sample + v });
    add(k, 4, 'reverse', 'Reverse', 'Revrs', 'Sample', { cc: SAMPLE_CC, shift: 6, bits: 1, options: OFF_ON, control: 'switch', value: (v) => reverse + v });
  });

  if (starts) {
    // the sample processor gets the top five bits of the first three, the top seven of the others
    [['hh', 35], ['cp', 36], ['rm', 37], ['cr', 38], ['rd', 39]].forEach(([k, cc], i) => {
      const p = partOf(k), q = add(k, 0, 'start', 'Start', 'Start', 'Sample', { cc, help: `Where the sample starts${i < 3 ? ', in steps of 8' : ''}` });
      q.offset = p.startAt;
    });
  }

  const lf = partOf('lf').at;
  [[1, 75, 0], [2, 79, 4]].forEach(([n, cc, shift]) => {
    const group = `LFO${n}`, i = 2 * (n - 1);
    // wave and restart share a controller and a half byte
    const nibble = { cc, send: (_v, ctx, d) => [0xb0 | (ctx?.channel ?? 0) & 15, cc, d[lf + 5] >> shift & 15] };
    const own = (key, label, shown, o) => { const p = add('lf', 5, key, label, shown, group, o); p.send = nibble.send; };
    own(`wave${n}`, 'Wave', `L${n}Wav`, {
      cc, options: WAVES,
      // the LFO uses two bits; the third (set in a cleared LFO sound) only spoils the display, so a choice here clears it
      get: (d) => d[lf + 5] >> shift & 3, set: (d, v) => { d[lf + 5] = d[lf + 5] & ~(7 << shift) | v << shift; },
    });
    const last = n === 1 ? DESTS.length : 4;
    add('lf', 4, `dest${n}`, 'Destination', `L${n}Des`, group, {
      cc: cc + 1, shift, bits: 4, value: (v) => v, back: (c) => c, options: DESTS.slice(0, last).map((l, v) => [v, l]), help: n === 2 ? 'LFO2 reaches the first four only' : undefined,
      // a stored number past the last one moves nothing (some of the ROM kits have one)
      dynamic: (d) => { const v = d[lf + 4] >> shift & 15; return v < last ? {} : { options: [...DESTS.slice(0, last).map((l, k) => [k, l]), [v, `none (${v})`]] }; },
    });
    add('lf', i, `int${n}`, 'Intensity', `L${n}Int`, group, { cc: cc + 2 });
    add('lf', i + 1, `rate${n}`, 'Rate', `L${n}Rat`, group, { cc: cc + 3, help: 'Follows the tempo: BPM, or MIDI clock' });
    own(`sync${n}`, 'Restart', `L${n}Syn`, { cc, shift: shift + 3, bits: 1, options: OFF_ON, control: 'switch', help: 'ON: starts again with every hit of the instrument it moves' });
  });

  const PROTECT = { bd: [7, 5], sd: [3, 6], lt: [1, 7], ht: [1, 7], hh: [7, 2], cp: [4, 2], rm: [4, 2], cr: [4, 2], rd: [4, 2] };
  const VELOCITY = { bd: [7, 7], sd: [3, 7], lt: [1, 6], ht: [1, 6], hh: [7, 7], cp: [4, 7], rm: [4, 7], cr: [4, 7], rd: [4, 7] };
  for (const { key } of PARTS) {
    if (VELOCITY[key]) after(key, VELOCITY[key][0], 'velocity', 'Velocity', 'Veloc', VELOCITY[key][1], { help: 'ON: a note\'s velocity sets its loudness' });
    if (key === 'bd') after('bd', 7, 'scale', 'Scale', 'Scale', 6, { options: [[0, 'LIN'], [1, 'SEM']], help: 'SEM: the unit\'s own tune knob moves in semitones' });
    if (PROTECT[key]) after(key, PROTECT[key][0], 'protect', 'Protect', 'MemPr', PROTECT[key][1], { help: 'Keeps the unit\'s own Store from changing this sound; Store here writes it anyway' });
  }

  const KEYS = new Map(PARAMS.map((p) => [p.key, p]));
  const SECTIONS = [{ key: 'mix', label: 'Mix' }, ...PARTS.map((p) => ({ key: p.key, label: p.label }))];
  const LAYOUT = [...PARTS.slice(0, 4).map((p) => p.label), 'HiHat', 'Closed', 'Open', ...PARTS.slice(5, 9).map((p) => p.label), 'Sample', 'Filter', 'LFO1', 'LFO2', AFTER, 'Stored sound'].map((group) => ({ group }));
  const GROUP_INFO = Object.fromEntries([
    ['Kick', { envelope: false }], ['Snare', { envelope: false }], ['LoTom', { envelope: false }], ['HiTom', { envelope: false }],
    ['Closed', { envelope: { keys: { attack: 'hh.chattack', hold: 'hh.chpeak', decay: 'hh.chdecay' } } }],
    ['Open', { envelope: { keys: { attack: 'hh.ohattack', hold: 'hh.ohpeak', decay: 'hh.ohdecay' } } }],
    ...['cp', 'rm', 'cr', 'rd'].map((k) => [partOf(k).label, { envelope: { keys: { attack: `${k}.attack`, hold: `${k}.peak`, decay: `${k}.decay` } } }]),
    [AFTER, { note: 'No controller changes these: they work once the kit is stored.' }],
  ]);

  /** Every controller of a kit: the sound as the unit's edit buffer takes it. */
  function controllers(ctx, d, part = null) {
    const seen = new Set(), out = [];
    for (const p of PARAMS) {
      if (!p.cc || (part && p.section !== part)) continue;
      const v = p.get ? p.get(d) : d[p.offset] >> (p.shift ?? 0) & ((1 << (p.bits ?? 8)) - 1);
      const m = p.send(v, ctx, d), k = `${m[1]}:${p.cc === SAMPLE_CC ? p.key : ''}`;
      if (!seen.has(k)) { seen.add(k); out.push(m); }
    }
    return out;
  }

  // what the unit sends when a kit is chosen on its panel with SnpSh on: 60 controllers in this order, each with the top
  // seven bits of its byte, also where several settings share one; CutLP and CutHP are exchanged (OS 1.15)
  const SNAPSHOT = [
    ...[100, 101, 102, 103, 104, 105, 106, 107, 117].map((cc, i) => [cc, 'bd', i]),
    [118, 'sd', 5], [108, 'sd', 0], [109, 'sd', 1], [110, 'sd', 2], [111, 'sd', 3], [112, 'sd', 4],
    [12, 'lt', 0], [13, 'lt', 1], [14, 'lt', 2], [15, 'ht', 0], [16, 'ht', 1], [17, 'ht', 2],
    ...[0, 1, 2, 3, 4, 5, 6, 8].map((o, i) => [18 + i, 'hh', o]),
    ...[['cp', 26], ['rm', 44], ['cr', 49], ['rd', 54]].flatMap(([k, cc]) => [0, 1, 2, 3, 5].map((o, i) => [cc + i, k, o])),
    [59, 'hh', 9], [60, 'hh', 10], [61, 'hh', 11],
    [77, 'lf', 0], [78, 'lf', 1], [81, 'lf', 2], [82, 'lf', 3],
    [75, 'lf', 5, 0], [76, 'lf', 4, 0], [79, 'lf', 5, 4], [80, 'lf', 4, 4, 7], // half bytes, the last without its top bit
  ].map(([cc, part, off, half, mask = 15]) => ({ cc, at: partOf(part).at + off, half, mask }));
  /** The 60 values a kit gives in that order. */
  const snapshotOf = (d) => SNAPSHOT.map(({ at, half, mask }) => (half === undefined ? d[at] >> 1 : d[at] >> half & mask));
  /** A kit from 60 values, over `d`: what they do not say (the lowest bits, samples) stays as it is in `d`. */
  function fromSnapshot(d, values) {
    const out = Uint8Array.from(d);
    SNAPSHOT.forEach(({ at, half, mask }, i) => {
      if (half !== undefined) out[at] = out[at] & ~(mask << half) | values[i] << half;
      else if (out[at] >> 1 !== values[i]) out[at] = values[i] << 1;
    });
    return out;
  }

  const range = (p) => (p.options ? null : [p.min, p.max]);
  /** What controller `cc` with value `v` changes in kit `d`, as the unit takes it: false when nothing. */
  function applyController(d, cc, v) {
    if (cc === 75 || cc === 79) {
      const at = lf + 5, shift = cc === 79 ? 4 : 0, was = d[at];
      d[at] = was & ~(15 << shift) | (v & 15) << shift;
      return d[at] !== was;
    }
    const hits = PARAMS.filter((p) => p.cc === cc);
    const p = cc === SAMPLE_CC ? hits.find((x) => x.options.some(([o]) => x.value(o) === v)) : hits[0];
    if (!p) return false;
    const now = readParam(d, p), next = cc === SAMPLE_CC ? p.options.find(([o]) => p.value(o) === v)[0] : p.back(v), r = range(p);
    if (p.value(now) === v) return false;
    return !!writeParam(d, p, r ? Math.max(r[0], Math.min(r[1], next)) : next);
  }

  return { RECORD, KITS, three, slotText, PARTS, partOf, MEMORY, kitFrom, soundFrom, soundIn, putSound, soundMessages, START_AREA, initKit, nameOf, setName, MAKER, isOurs, ask, write, dumpOf, parse, isDump, select, kitMessages, memoryMessages, PARAMS, KEYS, SECTIONS, LAYOUT, GROUP_INFO, controllers, SNAPSHOT, snapshotOf, fromSnapshot, applyController, SIZE, NUMBERS, USER_BANKS, ROM, ROM_COUNT, KIT_AREA, SYSTEM, SYSTEM_SIZE, UNIT, ASK, DUMP, LOW, HIGH };
}
