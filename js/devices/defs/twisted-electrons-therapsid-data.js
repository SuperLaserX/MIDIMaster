// Twisted Electrons TherapSID (MKI, open-source firmware 4.0, ATmega1284P): the memory, the preset and the settings,
// read from the firmware's source (github.com/twistedelectrons/TherapSID, tag V4.0, which matches the released 4.0
// image byte for byte in its settings, knob and CC tables). docs/devices/twisted-electrons-therapsid.md.
//
// The unit's whole memory is its 4096-byte EEPROM: 0000-0001 a cookie (19028), 0002-0003 the format version (5),
// 0004-001F the settings, 0020-0024 unused, the presets 1-99 at 0028 + 40 (n - 1) (40 bytes each) and each preset's
// 41st byte at 0FA0 + n - 1 (presets 1-96) or 0025-0027 (97-99). It sends it all when switched on with PRESET DOWN
// held ("SE": F0 64, each byte as two (low 7 bits, top bit), F7) and takes it back with PRESET UP held ("rE"); it
// answers no request. The settings are also read and written over CCs on channel 16 (the maker's web tool).

// ------------------------------------------------------------------ the memory
export const MEM_SIZE = 4096;
export const DUMP_SIZE = 3 + 2 * MEM_SIZE; // F0 64 <pairs> F7
export const DUMP_ID = 0x64;
export const PRESETS = 99;
export const PRESET_BYTES = 40;
export const OBJ_SIZE = 41; // the 40 bytes and the 41st byte stored apart
export const COOKIE = 19028;
export const FORMAT_VERSION = 5;
export const SETTINGS_AT = 0x04;
export const SETTINGS_SIZE = 28; // 0004-001F
export const IN_CH_AT = 0x05, OUT_CH_AT = 0x06; // a received memory keeps the unit's own

export const presetAt = (n) => 0x28 + (n - 1) * PRESET_BYTES;
export const extraAt = (n) => (n <= 96 ? 0x28 + PRESETS * PRESET_BYTES + n - 1 : 0x28 + n - 100);

export const isDump = (raw) => !!raw && raw.length === DUMP_SIZE && raw[0] === 0xf0 && raw[1] === DUMP_ID && raw[raw.length - 1] === 0xf7;

/** The 4096 bytes of a memory dump (each byte sent as its low 7 bits and its top bit). */
export function decodeDump(raw) {
  if (!isDump(raw)) throw new Error('Not a TherapSID memory dump (F0 64, 8192 data bytes, F7).');
  const mem = new Uint8Array(MEM_SIZE);
  for (let i = 0; i < MEM_SIZE; i++) {
    const lo = raw[2 + 2 * i], hi = raw[3 + 2 * i];
    if (lo > 0x7f || hi > 1) throw new Error(`The dump's byte ${i} is not a pair the unit sends (${lo}, ${hi}).`);
    mem[i] = lo | (hi << 7);
  }
  return mem;
}

/** The memory as the unit sends it and takes it: F0 64, every byte as (low 7 bits, top bit), F7. */
export function encodeDump(mem) {
  const out = new Uint8Array(DUMP_SIZE);
  out[0] = 0xf0; out[1] = DUMP_ID; out[DUMP_SIZE - 1] = 0xf7;
  for (let i = 0; i < MEM_SIZE; i++) { out[2 + 2 * i] = mem[i] & 0x7f; out[3 + 2 * i] = mem[i] >> 7; }
  return out;
}

/**
 * A dump whose F0 was lost on the way (seen once over USB, 2026-12-21: the unit's power-off sends a CC, and its
 * power-on dump then came as running-status CCs): the 64 and the pairs arrive as the data bytes of messages with
 * that status, first "CC 100 = 54" (64, the cookie's low byte), then "CC 0 = 4A"... Feed it each short message; it
 * returns null while collecting, or {mem, lostLast} once 4096 pairs are in (lostLast: the last byte, 0FFF's top bit,
 * left alone in the running status and never passed on; taken as 0).
 */
export function lostF0Reader() {
  const FULL = 1 + 2 * MEM_SIZE; // 64 and the pairs
  let data = null, status = 0;
  return {
    get collecting() { return !!data; },
    push(m) {
      const st = m?.[0];
      if (!m || m.length < 2 || st < 0x80 || st >= 0xf0) { data = null; return null; }
      if (data && st !== status) data = null;
      if (!data) {
        if (m[1] !== DUMP_ID) return null;
        data = []; status = st;
      }
      data.push(...m.slice(1));
      if (data.length >= 2 && data[1] !== (COOKIE & 0x7f)) { data = null; return null; }
      return data.length >= FULL - 1 ? this.finish() : null;
    },
    /** The memory from what came (every byte, or all but the last), else null. */
    finish() {
      if (!data || data.length < FULL - 1) return null;
      const body = data.slice(1, FULL);
      data = null;
      const lostLast = body.length < 2 * MEM_SIZE;
      if (lostLast) body.push(0);
      if (body.some((x, i) => x > (i % 2 ? 1 : 0x7f))) return null;
      return { mem: decodeDump([0xf0, DUMP_ID, ...body, 0xf7]), lostLast };
    },
  };
}

export const cookieOf = (mem) => mem[0] | (mem[1] << 8);
export const versionOf = (mem) => mem[2] | (mem[3] << 8);
/** The checks the unit makes at power-on: another cookie resets the settings, an older version converts the presets. */
export function memoryProblems(mem) {
  const out = [];
  if (cookieOf(mem) !== COOKIE) out.push(`the cookie is ${cookieOf(mem)}, not ${COOKIE}: the unit would reset its settings`);
  if (versionOf(mem) !== FORMAT_VERSION) out.push(`the format version is ${versionOf(mem)}, not ${FORMAT_VERSION}: the unit would convert the presets`);
  return out;
}

// ------------------------------------------------------------------ older memories, as firmware 4.0 takes them
/** Firmware 1.x's dump (its source, v1.9 midi.cpp sendDump): F0 64, the first 4000 bytes as pairs, F7: 8003 bytes. */
export const OLD_MEM_SIZE = 4000;
export const OLD_DUMP_SIZE = 3 + 2 * OLD_MEM_SIZE;
export const isOldDump = (raw) => !!raw && raw.length === OLD_DUMP_SIZE && raw[0] === 0xf0 && raw[1] === DUMP_ID && raw[raw.length - 1] === 0xf7;
export const isAnyDump = (raw) => isDump(raw) || isOldDump(raw);

/**
 * A memory as firmware 4.0 sets it up after taking it (tsid.cpp setup()): another cookie writes the cookie, format 1
 * and every setting's default; then each older format is converted in turn: 1 to 2 every 41st byte 07 (the filter on
 * for all three voices); 2 to 3 the bend range, no arp on 1 key and the ARMSID settings to their defaults; 3 to 4 the
 * filter calibration to its defaults; 4 to 5 the 41st byte's triangle mode (bits 3-4) to the TESID alternate bits.
 * Returns {mem, from} (from: the format it had, null without the cookie).
 */
export function upgradeMemory(src) {
  const mem = new Uint8Array(MEM_SIZE);
  mem.set(src.subarray(0, MEM_SIZE));
  const from = cookieOf(mem) === COOKIE ? versionOf(mem) : null;
  const toDefault = (keys) => keys.forEach((k) => { const s = SETTING.get(k); mem[s.addr] = s.def; });
  if (from === null) {
    mem[0] = COOKIE & 0xff; mem[1] = COOKIE >> 8; mem[2] = 1; mem[3] = 0;
    toDefault(SETTINGS.map((s) => s.key));
  }
  let v = versionOf(mem);
  if (v === 1) { for (let n = 1; n <= PRESETS; n++) mem[extraAt(n)] = 0x07; v = 2; }
  if (v === 2) { toDefault(['bendUp', 'bendDown', 'noArp1', ...ARMSID_KEYS]); v = 3; }
  if (v === 3) { toDefault(['cal1o', 'cal1r', 'cal2o', 'cal2r', 'cal3o', 'cal3r']); v = 4; }
  if (v === 4) {
    for (let n = 1; n <= PRESETS; n++) {
      const x = mem[extraAt(n)];
      const tri = (x >> 3) & 3; // 1 NES triangle, 2 sine saw
      const alt = tri === 1 ? 1 : tri === 2 ? 2 : 0;
      mem[extraAt(n)] = (x & 7) | (alt << 3) | (((x >> 5) & 1) << 6) | (((x >> 6) & 1) << 7);
    }
    v = 5;
  }
  mem[2] = v & 0xff; mem[3] = v >> 8;
  return { mem, from };
}

/**
 * A dump read as firmware 4.0 takes it: the 4096 bytes, an older format converted (upgradeMemory); a firmware 1.x
 * dump's 4000 bytes too (its presets sit where they still are: preset n at n x 40). Returns {mem, from, old}.
 */
export function readDump(raw) {
  if (isOldDump(raw)) {
    const full = new Uint8Array(DUMP_SIZE); // the 96 bytes it lacks (the 41st bytes of 1-96) are set by the upgrade
    full.set(raw.subarray(0, OLD_DUMP_SIZE - 1));
    full[DUMP_SIZE - 1] = 0xf7;
    return { ...upgradeMemory(decodeDump(full)), old: true };
  }
  const mem = decodeDump(raw);
  if (cookieOf(mem) === COOKIE && versionOf(mem) === FORMAT_VERSION) return { mem, from: FORMAT_VERSION, old: false };
  return { ...upgradeMemory(mem), old: false };
}
/** Where a dump came from, for its description: '' for the current format. */
export function dumpOrigin(raw) {
  if (isOldDump(raw)) return 'a firmware 1.x memory (4000 bytes, no settings)';
  if (!isDump(raw)) return '';
  const byte = (i) => (raw[2 + 2 * i] & 0x7f) | ((raw[3 + 2 * i] & 1) << 7);
  const cookie = byte(0) | (byte(1) << 8);
  const version = byte(2) | (byte(3) << 8);
  if (cookie !== COOKIE) return 'a memory without the cookie (the settings reset)';
  if (version === FORMAT_VERSION) return '';
  const fw = FORMAT_FIRMWARE[version];
  return `format ${version}${fw ? ` (firmware ${fw})` : ''}`;
}
/** The firmware that writes each memory format (the source's tags: globals.h EEPROM_FORMAT_VERSION_Vn). */
export const FORMAT_FIRMWARE = { 2: '2.0-2.4', 3: '2.5-2.7', 4: '3.0-3.1', 5: '4.0' };

/** Preset n (1-99) of a memory: its 40 bytes and its 41st byte. */
export function presetOf(mem, n) {
  const d = new Uint8Array(OBJ_SIZE);
  d.set(mem.subarray(presetAt(n), presetAt(n) + PRESET_BYTES));
  d[40] = mem[extraAt(n)];
  return d;
}
export function putPreset(mem, n, d) {
  mem.set(d.subarray(0, PRESET_BYTES), presetAt(n));
  mem[extraAt(n)] = d[40];
  return mem;
}
export const settingsOf = (mem) => Uint8Array.from(mem.subarray(SETTINGS_AT, SETTINGS_AT + SETTINGS_SIZE));
export const putSettings = (mem, s) => { mem.set(s.subarray(0, SETTINGS_SIZE), SETTINGS_AT); return mem; };

// ------------------------------------------------------------------ the unit's number arithmetic (AVR float = float32)
const f = Math.fround;
const trunc = Math.trunc;
/** ui_controller.cpp scale100: 0-1023 to the two digits, 99 at most. */
export const scale100 = (x) => Math.min(99, trunc((x * 100) / 1023));
/** The LFO speed load() makes of a stored byte: (b << 2) * 1.3. */
export const lfoSpeedOf = (b) => trunc(f(f(b * 4) * f(1.3)));
/** fine_base after load(): b / 255. */
const fineOf = (b) => f(f(b) / f(255));

// What the display shows for a stored byte (show_changed: two digits, no sign)
export const SHOW = {
  pw: (b) => scale100(b * 4),
  tune: (t) => Math.abs(t - 12),
  fine: (b) => Math.abs(trunc((trunc(f(fineOf(b) * f(1023))) * 100) / 1023) - 50),
  lfoRate: (b) => scale100(trunc(f(f(lfoSpeedOf(b)) / f(1.3)))),
  amount: (b) => scale100(b * 4), // LFO depth, cutoff
  arpRate: (b) => scale100(1023 - 4 * (b || 1)),
};
/** Fine as signed cents (the unit shows the distance from the middle). */
export const fineCents = (b) => trunc((trunc(f(fineOf(b) * f(1023))) * 100) / 1023) - 50;

// ------------------------------------------------------------------ CCs (midi.cpp HandleControlChange, ui_pots.cpp)
// A knob CC c moves the knob to c << 3 (0-1016); what a preset then stores (save()) for each kind of knob:
export const FROM_CC = {
  pw: (c) => (c * 16) >> 3,
  tune: (c) => Math.min(24, trunc((c * 8 * 25) / 1023)),
  fine: (c) => trunc(f(f(f(c * 8) / f(1023)) * f(255))),
  glide: (c) => (c * 8) >> 4,
  nibble: (c) => (c * 8) >> 6, // attack, decay, sustain, release, resonance
  lfoRate: (c) => trunc(f(f(f(trunc(f(f(c * 8) * f(1.3)))) / f(1.3)) / f(4))),
  amount: (c) => (c * 8) >> 2, // LFO depth, cutoff
  arpRate: (c) => (1023 - c * 8) >> 2,
  arpRange: (c) => (c * 8) >> 8,
};
// The knob value a pot at v stores (for v 0-1023); a pot's CC is v >> 3
const FROM_POT = {
  pw: (v) => (v << 1) >> 3,
  tune: (v) => Math.min(24, trunc((v * 25) / 1023)),
  fine: (v) => trunc(f(f(f(v) / f(1023)) * f(255))),
  glide: (v) => v >> 4,
  nibble: (v) => v >> 6,
  lfoRate: (v) => trunc(f(f(f(trunc(f(f(v) * f(1.3)))) / f(1.3)) / f(4))),
  amount: (v) => v >> 2,
  arpRate: (v) => (1023 - v) >> 2,
  arpRange: (v) => v >> 8,
};
// The CC load() sends for a stored value ("UPDATE EDITOR": sendCC(n, x) sends x >> 3)
export const LOAD_ECHO = {
  pw: (b) => (b * 4) >> 3,
  tune: (t) => trunc((t * 1023) / 25) >> 3,
  fine: (b) => trunc(f(fineOf(b) * f(1023))) >> 3,
  glide: (g) => (g << 4) >> 3,
  nibble: (x) => (x << 6) >> 3,
  lfoRate: (b) => trunc(f(f(lfoSpeedOf(b)) / f(1.3))) >> 3,
  amount: (b) => (b << 2) >> 3,
  arpRate: (b) => (b << 2) >> 3, // sent as stored: the unit reads CC 35 the other way round
  arpRange: (r) => (r << 8) >> 3,
};
const best = new Map();
/** The CC that makes the unit store the value nearest b (the first of equals). */
export function ccFor(kind, b) {
  if (!best.has(kind)) {
    const table = [];
    for (let x = 0; x < 256; x++) {
      let pick = 0, dist = Infinity;
      for (let c = 0; c < 128; c++) { const d = Math.abs(FROM_CC[kind](c) - x); if (d < dist) { dist = d; pick = c; } }
      table.push(pick);
    }
    best.set(kind, table);
  }
  return best.get(kind)[Math.max(0, Math.min(255, b))];
}
/** A knob CC the unit sent (a knob turned, or a preset loaded): b when it can be what the unit holds, else what the CC sets. */
export function fromUnitCC(kind, c, b) {
  if (LOAD_ECHO[kind](b) === c) return b;
  for (let v = c * 8; v < c * 8 + 8; v++) if (FROM_POT[kind](v) === b) return b;
  return FROM_CC[kind](c);
}

// Filter modes: the stored enum (preset.h FilterMode) and the order of the FILTER MODE button and CC 55
export const FILTER_MODES = [[0, 'LP'], [1, 'BP'], [2, 'HP'], [3, 'LP+HP (notch)'], [4, 'Off'], [5, 'LP+BP'], [6, 'BP+HP'], [7, 'LP+BP+HP']];
export const FILTER_ORDER = [0, 5, 1, 6, 2, 3, 7, 4]; // getFilterModeIdx: LP, LB, BP, BH, HP, Notch, LBH, Off
export const filterModeCC = (mode) => Math.ceil((FILTER_ORDER.indexOf(mode & 7) * 127) / 7);
export const filterModeFromCC = (c) => FILTER_ORDER[trunc((c * 7) / 127)];

// ------------------------------------------------------------------ the preset (save() / load(), src/preset.cpp)
const OFF_ON = [[0, 'Off'], [1, 'On']];
const pp2 = (n) => String(n).padStart(2, '0');
const signed = (v) => (v > 0 ? `+${v}` : `${v}`);
const bit = (d, o, b) => (d[o] >> b) & 1;
const setBit = (d, o, b, v) => { d[o] = v ? d[o] | (1 << b) : d[o] & ~(1 << b); };

export const WAVES = [['pulse', 'Pulse', 6], ['tri', 'Tri', 4], ['saw', 'Saw', 5], ['noise', 'Noise', 7]];
/** PresetVoice::set_shape: noise on clears the other three, any other on clears noise. */
export function setWave(d, v, bitNo, on) {
  setBit(d, v, bitNo, on);
  if (!on) return;
  if (bitNo === 7) d[v] &= ~0x70;
  else d[v] &= ~0x80;
}
/** Tune of voice v (0-24 when loaded; 5 bits stored): byte 7 bits 0-4 (V1), 7:5-7 + 8:0-1 (V2), 8:2-6 (V3). */
export function getTune(d, v) {
  if (v === 0) return d[7] & 31;
  if (v === 1) return (d[7] >> 5) | ((d[8] & 3) << 3);
  return (d[8] >> 2) & 31;
}
export function setTune(d, v, t) {
  t &= 31;
  if (v === 0) d[7] = (d[7] & ~31) | t;
  else if (v === 1) { d[7] = (d[7] & 31) | ((t & 7) << 5); d[8] = (d[8] & ~3) | (t >> 3); }
  else d[8] = (d[8] & ~(31 << 2)) | (t << 2);
  setBit(d, 8, 7, bit(d, 7, 7)); // save() leaves byte 7's top bit in byte 8 (never read)
}
// LFO destinations (the knobs' bindID): bit lfo * 20 + dest from byte 27, low bit first
export const DESTS = ['PW 1', 'Tune 1', 'Fine 1', 'PW 2', 'Tune 2', 'Fine 2', 'PW 3', 'Tune 3', 'Fine 3',
  'LFO 1 rate', 'LFO 1 depth', 'LFO 2 rate', 'LFO 2 depth', 'LFO 3 rate', 'LFO 3 depth', 'Cutoff', 'Resonance', 'Arp scrub', 'Arp rate', 'Arp range'];
const mapBit = (l, dest) => { const k = l * 20 + dest; return [27 + (k >> 3), k & 7]; };
export const getMap = (d, l, dest) => { const [o, b] = mapBit(l, dest); return bit(d, o, b); };
export const setMap = (d, l, dest, v) => { const [o, b] = mapBit(l, dest); setBit(d, o, b, v); };
/** LFO shape: LFO 1 at byte 34 bits 4-6, LFO 2 at 34:7 + 35:0-1, LFO 3 at 35:2-4. */
export function getShape(d, l) {
  if (l === 0) return (d[34] >> 4) & 7;
  if (l === 1) return (d[34] >> 7) | ((d[35] & 3) << 1);
  return (d[35] >> 2) & 7;
}
export function setShape(d, l, s) {
  s &= 7;
  if (l === 0) d[34] = (d[34] & ~0x70) | (s << 4);
  else if (l === 1) { d[34] = (d[34] & 0x7f) | ((s & 1) << 7); d[35] = (d[35] & ~3) | (s >> 1); }
  else d[35] = (d[35] & ~0x1c) | (s << 2);
}
export const LFO_SHAPES = [[0, 'None (manual: the depth as a fixed amount)'], [1, 'Square (RECT)'], [2, 'Triangle'], [3, 'Saw (falling)'], [4, 'Noise'], [5, 'Env 3'], [6, '6 (no shape lit: holds)'], [7, '7 (no shape lit: holds)']];
export const FAT_MODES = [[0, 'F1 unison'], [1, 'F2 octave up'], [2, 'F3 detune slight'], [3, 'F4 detune much'], [4, 'F5 more voices'], [5, 'F6 paraphonic 2-op'], [6, '6 (loads as F1)'], [7, '7 (loads as F1)']];
export const ARP_MODES = [[0, 'OF off'], [1, 'UP up'], [2, 'dO down'], [3, 'Ud up/down'], [4, 'rd random'], [5, 'OC octave'], [6, 't1 trill +1'], [7, 't2 trill +2'],
  ...Array.from({ length: 8 }, (_, i) => [8 + i, `${8 + i} (no text)`])];
export const SID_MODELS = [[0, '85 (8580)'], [1, '65 (6581)'], [2, 'CB (circuit-bent, TESID)'], [3, 'CB (6581 bit set: loads as CB)']];

/** The CC (and its kind) of each preset parameter the unit takes as a CC; the rest reach it only with the memory. */
const knob = (key, label, group, offset, kind, cc, extra) => ({ key, label, group, offset, min: 0, max: 255, control: 'knob', kind, cc, ...extra });

export const PRESET_PARAMS = [];
for (let v = 0; v < 3; v++) {
  const group = `Voice ${v + 1}`;
  for (const [w, label, b] of WAVES) {
    PRESET_PARAMS.push({ key: `v${v}${w}`, label, group, offset: v, bits: 1, shift: b, options: OFF_ON, control: 'switch',
      get: (d) => bit(d, v, b), set: (d, x) => setWave(d, v, b, x),
      cc: 37 + 4 * v + WAVES.findIndex((x) => x[0] === w), kind: 'switch',
      help: w === 'noise' ? 'Noise on switches pulse, triangle and saw off (as the panel does).' : 'On switches noise off (as the panel does).' });
  }
  PRESET_PARAMS.push(
    { key: `v${v}sync`, label: 'Sync', group, offset: v, bits: 1, shift: 1, options: OFF_ON, control: 'switch', cc: 49 + 2 * v, kind: 'switch' },
    { key: `v${v}ring`, label: 'Ring', group, offset: v, bits: 1, shift: 2, options: OFF_ON, control: 'switch', cc: 50 + 2 * v, kind: 'switch' },
    { key: `v${v}filter`, label: 'Filter', group, offset: 40, bits: 1, shift: v, options: OFF_ON, control: 'switch',
      help: 'The voice goes through the filter (hold FILTER MODE and press the voice\'s waveform buttons). Stored only: sent with the memory.' },
    knob(`v${v}pw`, 'PW', group, 9 + v, 'pw', [2, 10, 18][v], { format: (b) => pp2(SHOW.pw(b)), help: 'Pulse width; the display shows 00-99. By CC the unit takes even values only.' }),
    { key: `v${v}tune`, label: 'Tune', group, offset: 7 + (v === 2 ? 1 : 0), min: 0, max: 24, control: 'knob', kind: 'tune', cc: [3, 11, 19][v],
      get: (d) => getTune(d, v), set: (d, t) => setTune(d, v, t),
      format: (t) => (t > 24 ? `${t} (loads as +12)` : signed(t - 12)), parse: (s) => Number(String(s).replace(/[^-\d]/g, '')) + 12,
      help: 'Semitones, -12 to +12 (the display shows the distance: 00-12).' },
    knob(`v${v}fine`, 'Fine', group, 4 + v, 'fine', [4, 12, 20][v], { format: (b) => signed(fineCents(b)),
      help: 'Cents, -50 to +50 (the display shows the distance: 00-50).' }),
    { key: `v${v}glide`, label: 'Glide', group, offset: 12 + v, min: 0, max: 63, control: 'knob', kind: 'glide', cc: [5, 13, 21][v],
      format: (g) => (g > 63 ? `${g} (loads as 63)` : pp2(g)) },
    { key: `v${v}a`, label: 'Attack', group, offset: 15 + 2 * v, bits: 4, shift: 4, min: 0, max: 15, control: 'knob', kind: 'nibble', cc: [6, 14, 22][v] },
    { key: `v${v}d`, label: 'Decay', group, offset: 15 + 2 * v, bits: 4, shift: 0, min: 0, max: 15, control: 'knob', kind: 'nibble', cc: [7, 15, 23][v] },
    { key: `v${v}s`, label: 'Sustain', group, offset: 16 + 2 * v, bits: 4, shift: 4, min: 0, max: 15, control: 'knob', kind: 'nibble', cc: [8, 16, 24][v] },
    { key: `v${v}r`, label: 'Release', group, offset: 16 + 2 * v, bits: 4, shift: 0, min: 0, max: 15, control: 'knob', kind: 'nibble', cc: [9, 17, 25][v] },
  );
}
PRESET_PARAMS.push(
  knob('cutoff', 'Cutoff', 'Filter', 38, 'amount', 59, { format: (b) => pp2(SHOW.amount(b)) }),
  { key: 'reso', label: 'Resonance', group: 'Filter', offset: 37, bits: 4, shift: 0, min: 0, max: 15, control: 'knob', kind: 'nibble', cc: 33,
    dynamic: (d) => ((d[40] >> 7) & 1 ? { format: (r) => `${r} (${16 - Math.min(15, r)} bits)`, help: 'Circuit-bent (CB): the knob sets the bit depth, shown as 16 - resonance.' } : {}) },
  { key: 'fmode', label: 'Mode', group: 'Filter', offset: 36, bits: 3, shift: 3, options: FILTER_MODES, control: 'list', kind: 'filter', cc: 55,
    help: 'FILTER MODE steps LP, LP+BP, BP, BP+HP, HP, notch, LP+BP+HP, off.' },
);
for (let l = 0; l < 3; l++) {
  const group = `LFO ${l + 1}`;
  PRESET_PARAMS.push(
    knob(`l${l}rate`, 'Rate', group, 21 + l, 'lfoRate', [26, 28, 30][l], { format: (b) => pp2(SHOW.lfoRate(b)) }),
    knob(`l${l}depth`, 'Depth', group, 24 + l, 'amount', [27, 29, 31][l], { format: (b) => pp2(SHOW.amount(b)) }),
    { key: `l${l}shape`, label: 'Shape', group, offset: 34 + (l ? 1 : 0), min: 0, max: 7, options: LFO_SHAPES, control: 'list',
      get: (d) => getShape(d, l), set: (d, s) => setShape(d, l, s), help: 'The shape buttons (pressing the lit one again: none). Stored only: sent with the memory.' },
    { key: `l${l}retrig`, label: 'Retrig', group, offset: 35, bits: 1, shift: 5 + l, options: OFF_ON, control: 'switch', help: 'Restarts with each note. Stored only.' },
    { key: `l${l}loop`, label: 'Loop', group, offset: 36, bits: 1, shift: l, options: OFF_ON, control: 'switch', help: 'Off: one cycle per note. Stored only.' },
  );
}
DESTS.forEach((dest, k) => {
  for (let l = 0; l < 3; l++) {
    const own = k === 9 + 2 * l || k === 10 + 2 * l;
    PRESET_PARAMS.push({ key: `map${l}_${k}`, label: `LFO ${l + 1}`, group: 'LFO destinations', offset: mapBit(l, k)[0], bits: 1, shift: mapBit(l, k)[1],
      options: OFF_ON, control: 'switch', get: (d) => getMap(d, l, k), set: (d, x) => setMap(d, l, k, x), readOnly: own || undefined,
      help: own ? 'An LFO on its own rate or depth: the panel cannot set it and the firmware never reads it.' : `LFO ${l + 1} moves ${dest} (turn the knob, then press LFO CHAIN ${l + 1}). Stored only.` });
  }
});
PRESET_PARAMS.push(
  { key: 'arpMode', label: 'Mode', group: 'Arpeggiator', offset: 37, bits: 4, shift: 4, min: 0, max: 15, options: ARP_MODES, control: 'list', help: 'ARP MODE. Stored only.' },
  { key: 'arpRate', label: 'Rate', group: 'Arpeggiator', offset: 39, min: 0, max: 255, control: 'knob', kind: 'arpRate', cc: 35,
    format: (b) => (b >= 250 ? `${pp2(SHOW.arpRate(b))} (stopped: scrub only)` : pp2(SHOW.arpRate(b))),
    help: 'Stored 0 loads as 1. Stored 250 or more stops the arpeggiator (the ARP SCRUB knob steps it). With MIDI clock: 1, 3, 6, 8, 12, 24, 32 or 48 clocks a step, set when the knob is turned (a loaded preset keeps the last).' },
  { key: 'arpRange', label: 'Range', group: 'Arpeggiator', offset: 36, bits: 2, shift: 6, min: 0, max: 3, control: 'knob', kind: 'arpRange', cc: 36, help: 'Octaves above the held notes.' },
  { key: 'fat', label: 'Fat mode', group: 'Voicing', offset: 3, bits: 3, shift: 0, options: FAT_MODES, control: 'list',
    help: 'Hold FILTER MODE and press ARP MODE. F6 only with paraphonic on (hold voice 1\'s waveform button; not stored). Stored only.' },
  { key: 'model', label: 'SID model', group: 'Chip', offset: 40, bits: 2, shift: 6, options: SID_MODELS, control: 'list',
    help: 'Hold ARP MODE and press FILTER MODE. Needs a TESID or ARMSID (CB: TESID only). Stored only.' },
  { key: 'altTri', label: 'Triangle: NES (nS)', group: 'Chip', offset: 40, bits: 1, shift: 3, options: OFF_ON, control: 'switch', help: 'TESID only (ARP MODE + triangle). Stored only.' },
  { key: 'altSaw', label: 'Saw: sine (Sn)', group: 'Chip', offset: 40, bits: 1, shift: 4, options: OFF_ON, control: 'switch', help: 'TESID only (ARP MODE + saw). Stored only.' },
  { key: 'altSqr', label: 'Pulse: big-square swarm (BS)', group: 'Chip', offset: 40, bits: 1, shift: 5, options: OFF_ON, control: 'switch', help: 'TESID only (ARP MODE + square); PW sets the swarm width. Stored only.' },
  { key: 'altNoise', label: 'Noise: NES (nn)', group: 'Chip', offset: 3, bits: 1, shift: 3, options: OFF_ON, control: 'switch', help: 'TESID only (ARP MODE + noise). Stored only.' },
);
// bits the panel never sets: kept as they are
for (let v = 0; v < 3; v++) {
  PRESET_PARAMS.push(
    { key: `v${v}test`, label: `Voice ${v + 1} test bit`, group: 'Stored format', offset: v, bits: 1, shift: 3, min: 0, max: 1, input: 'number',
      help: 'The SID TEST bit: no control sets it; a 1 is written to the SID with the waveform and holds the oscillator (silence).' },
    { key: `v${v}gate`, label: `Voice ${v + 1} gate bit`, group: 'Stored format', offset: v, bits: 1, shift: 0, min: 0, max: 1, input: 'number',
      help: 'Cleared on save and on load: never used.' },
  );
}
PRESET_PARAMS.push(
  { key: 'unused3', label: 'Byte 3 bits 4-7', group: 'Stored format', offset: 3, bits: 4, shift: 4, min: 0, max: 15, input: 'number', help: 'Saved as 0, never read.' },
  { key: 'copy8', label: 'Byte 8 bit 7', group: 'Stored format', offset: 8, bits: 1, shift: 7, min: 0, max: 1, input: 'number',
    help: 'save() leaves a copy of byte 7\'s top bit (voice 2 tune bit 2) here; never read. The editor keeps it as save() does.' },
);
export const PRESET_BY_KEY = new Map(PRESET_PARAMS.map((p) => [p.key, p]));
export const CC_PARAMS = new Map(PRESET_PARAMS.filter((p) => p.cc !== undefined).map((p) => [p.cc, p]));
CC_PARAMS.set(32, PRESET_BY_KEY.get('cutoff')); // the unit reads CC 59 as 32

const LFO_ROWS = DESTS.map((dest, k) => ({ label: dest, keys: [0, 1, 2].map((l) => `map${l}_${k}`) }));
export const PRESET_LAYOUT = [
  ...[0, 1, 2].map((v) => ({ group: `Voice ${v + 1}`, rows: [
    { label: 'Wave', keys: WAVES.map(([w]) => `v${v}${w}`).concat([`v${v}sync`, `v${v}ring`, `v${v}filter`]) },
    { label: 'Pitch', keys: [`v${v}pw`, `v${v}tune`, `v${v}fine`, `v${v}glide`] },
    { label: 'Env', keys: [`v${v}a`, `v${v}d`, `v${v}s`, `v${v}r`] },
  ], wide: true })), // a row per voice, as on the panel
  { group: 'Filter' }, { group: 'LFO 1' }, { group: 'LFO 2' }, { group: 'LFO 3' },
  { group: 'LFO destinations', rows: LFO_ROWS, wide: true },
  { group: 'Arpeggiator' }, { group: 'Voicing' }, { group: 'Chip' }, { group: 'Stored format' },
];

/** A new sound: voice 1 saw, full sustain, filter open (the editor's own; the unit has no init preset). */
export function initPreset() {
  const d = new Uint8Array(OBJ_SIZE);
  d[0] = 0x20; // voice 1 saw
  setTune(d, 0, 12); setTune(d, 1, 12); setTune(d, 2, 12);
  for (let v = 0; v < 3; v++) { d[4 + v] = 128; d[9 + v] = 128; d[16 + 2 * v] = 0xf0; }
  d[38] = 255; d[39] = 100; d[40] = 0x07;
  return d;
}

/** The messages that set preset parameter p to v on the unit (CC on the channel), or null: stored only. */
export function presetCC(p, v, channel = 0) {
  if (p.cc === undefined) return null;
  const st = 0xb0 | (channel & 15);
  if (p.kind === 'switch') return [[st, p.cc, v ? 127 : 0]];
  if (p.kind === 'filter') return [[st, p.cc, filterModeCC(v)]];
  return [[st, p.cc, ccFor(p.kind, v)]];
}

// ------------------------------------------------------------------ the settings (globals.cpp globalSettings; tool/sketch.js)
// [address, key, label, min, max, default, tool CC, base one]
export const SETTINGS = [
  [0x04, 'preset', 'Preset', 1, 99, 1, null, false],
  [0x05, 'chMaster', 'MIDI channel', 1, 16, 1, 90, true],
  [0x06, 'chOut', 'Output channel', 1, 16, 1, 91, true],
  [0x07, 'sendLfo', 'LFO sends CC', 0, 1, 0, 92, false],
  [0x08, 'sendArp', 'Arp sends notes', 0, 1, 0, 93, false],
  [0x09, 'mwLfo1', 'Modwheel > LFO1', 0, 1, 1, 85, false],
  [0x0a, 'atLfo2', 'Aftertouch > LFO2', 0, 1, 1, 86, false],
  [0x0b, 'velLfo3', 'Velocity > LFO3', 0, 1, 0, 87, false],
  [0x0c, 'volume', 'Master vol', 1, 15, 15, 89, false],
  [0x0d, 'pwLimit', 'PW limiter', 0, 1, 1, 88, false],
  [0x0e, 'chV1', 'MIDI channel', 1, 16, 2, 94, true],
  [0x0f, 'chV2', 'MIDI channel', 1, 16, 3, 95, true],
  [0x10, 'chV3', 'MIDI channel', 1, 16, 4, 96, true],
  [0x11, 'bendUp', 'Up', 1, 48, 2, 99, true],
  [0x12, 'bendDown', 'Down', 1, 48, 2, 100, true],
  [0x13, 'noArp1', 'No arp on 1 key', 0, 1, 0, 101, false],
  [0x14, 'armEmu', 'Chip emulation', 0, 255, 0x00, 102, false],
  [0x15, 'armAdsr', 'ADSR bug', 0, 17, 0x00, 103, false],
  [0x16, 'arm6581s', '6581 filter strength', 0, 255, 0x77, 104, false],
  [0x17, 'arm6581l', '6581 filter low', 0, 255, 0x11, 106, false],
  [0x18, 'arm8580c', '8580 filter central', 0, 255, 0x33, 107, false],
  [0x19, 'arm8580l', '8580 filter low', 0, 255, 0x33, 108, false],
  [0x1a, 'cal1o', 'SID 1 offset', 0, 255, 0x7f, null, false],
  [0x1b, 'cal1r', 'SID 1 range', 0, 255, 0x7f, null, false],
  [0x1c, 'cal2o', 'SID 2 offset', 0, 255, 0x7f, null, false],
  [0x1d, 'cal2r', 'SID 2 range', 0, 255, 0x7f, null, false],
  [0x1e, 'cal3o', 'SID 3 offset', 0, 255, 0x7f, null, false],
  [0x1f, 'cal3r', 'SID 3 range', 0, 255, 0x7f, null, false],
].map(([addr, key, label, min, max, def, cc, baseOne]) => ({ addr, at: addr - SETTINGS_AT, key, label, min, max, def, cc, baseOne }));
export const SETTING = new Map(SETTINGS.map((s) => [s.key, s]));
export const ARMSID_KEYS = ['armEmu', 'armAdsr', 'arm6581s', 'arm6581l', 'arm8580c', 'arm8580l'];

export function initSettings() {
  const d = new Uint8Array(SETTINGS_SIZE);
  for (const s of SETTINGS) d[s.at] = s.def;
  return d;
}

/** The settings in the order of the firmware's table (globals.cpp globalSettings): the tool reply and CC handling go in it. */
export const TABLE_ORDER = ['mwLfo1', 'atLfo2', 'velLfo3', 'sendLfo', 'sendArp', 'pwLimit', 'noArp1', 'chMaster', 'chOut', 'chV1', 'chV2', 'chV3',
  'volume', 'preset', 'bendUp', 'bendDown', ...ARMSID_KEYS, 'cal1o', 'cal1r', 'cal2o', 'cal2r', 'cal3o', 'cal3r'].map((k) => SETTING.get(k));

/** The CCs of the tool's reply in the order the unit sends them: [cc, setting, top bit?]. */
export const REPLY_ORDER = TABLE_ORDER.filter((s) => s.cc !== null).flatMap((s) => (s.max > 127 ? [[s.cc, s, false], [s.cc + 1, s, true]] : [[s.cc, s, false]]));

/**
 * The tool's reply read in order (CC 103, 107 and 108 each carry two settings, told apart by their place): the
 * channel-16 CCs [cc, value] that arrived, from CC 1 = 2 on. Returns {device, version, values: Map(key -> byte)} or
 * null when the reply is not all there.
 */
export function readToolReply(ccs) {
  const at = ccs.findIndex(([c, v]) => c === 1 && v === 2);
  if (at < 0 || ccs.length < at + 3 + REPLY_ORDER.length) return null;
  const [, major] = ccs[at + 1], [, minor] = ccs[at + 2];
  if (ccs[at + 1][0] !== 2 || ccs[at + 2][0] !== 3) return null;
  const values = new Map();
  for (let i = 0; i < REPLY_ORDER.length; i++) {
    const [cc, s, top] = REPLY_ORDER[i];
    const [c, v] = ccs[at + 3 + i];
    if (c !== cc) return null;
    values.set(s.key, top ? (values.get(s.key) & 0x7f) | (v ? 0x80 : 0) : v);
  }
  return { device: 2, version: `${major}.${minor}`, values };
}

/**
 * The tool CCs (channel 16) that leave setting s at value v. The unit must have answered the tool handshake first
 * (CC 19 = 82 twice): it then takes CCs 85-109 on channel 16 as settings until it is switched off.
 */
export function settingCCs(s, v) {
  if (s.cc === null) return [];
  if (ARMSID_KEYS.includes(s.key)) throw new Error('ARMSID settings go together: armsidCCs()');
  return [[0xbf, s.cc, s.baseOne ? v - 1 : v]];
}

/**
 * The six ARMSID settings share CCs on the unit (midi.cpp: a CC n + 1 adds 0x80 to the setting on CC n, and 103,
 * 107 and 108 are also the next setting's own CC), so they are written together, in an order that leaves each
 * byte exact: a setting's top bit is the parity of the non-zero values on the next CC sent after it, and the last
 * of those is the next setting's own value.
 */
export function armsidCCs(d) {
  const v = (k) => d[SETTING.get(k).at];
  const out = [];
  const cc = (n, x) => out.push([0xbf, n, x & 0x7f]);
  // a CC n assigning the next setting `next`, sent so that the one before gets top bit `top`
  const chain = (n, next, top) => {
    const nz = next !== 0;
    if (nz === top) cc(n, next);
    else if (top) { cc(n, 1); cc(n, 0); } // next is 0: one non-zero, then 0
    else { cc(n, next); cc(n, next); } // two non-zero: the top bit back to 0
  };
  const E = v('armEmu'), A = v('armAdsr'), S = v('arm6581s'), P = v('arm6581l'), C = v('arm8580c'), L = v('arm8580l');
  cc(102, E); // emulation's low 7 bits
  chain(103, A, E > 0x7f); // the ADSR setting (0-17), the emulation's top bit
  cc(104, S); cc(105, S > 0x7f ? 1 : 0); // strength: no other setting on 104 / 105
  cc(106, P); // 6581 low
  chain(107, C & 0x7f, P > 0x7f); // 8580 central's low bits, 6581 low's top bit
  chain(108, L & 0x7f, C > 0x7f); // 8580 low's low bits (the chips take the settings here), central's top bit
  cc(109, L > 0x7f ? 1 : 0);
  return out;
}

/** The firmware's handling of a CC on channel 16 in tool mode (midi.cpp), for the demo unit and the tests. */
export function toolWrite(d, cc, value) {
  for (const s of TABLE_ORDER) {
    if (s.cc === null) continue;
    if (s.cc === cc) {
      const x = s.baseOne ? value + 1 : value;
      if (x >= s.min && x <= s.max) d[s.at] = x;
    } else if (s.max > 127 && s.cc + 1 === cc) d[s.at] = (d[s.at] + (value ? 0x80 : 0)) & 0xff;
  }
  return d;
}

/** The tool's reply to the handshake (CC 1 = 2, 2 = version, 3 = decimal, then each setting with a CC). */
export function toolReply(d, version = [4, 0]) {
  const out = [[0xbf, 1, 2], [0xbf, 2, version[0]], [0xbf, 3, version[1]]];
  for (const s of TABLE_ORDER) {
    if (s.cc === null) continue;
    out.push([0xbf, s.cc, d[s.at] & 0x7f]);
    if (s.max > 127) out.push([0xbf, s.cc + 1, d[s.at] > 0x7f ? 1 : 0]);
  }
  return out;
}
export const HANDSHAKE = [[0xbf, 19, 82], [0xbf, 19, 82]];
