// Yamaha EX family: performances. A performance is the common block (132 bytes, Table 8) and 16 parts (126 bytes
// each, Table 9): 2148 bytes, one packed bulk 11 00 nn for a stored performance; the edit buffer is 10 00 00 (common)
// and 3p 00 00 (part p+1). Parameter changes 10 am al (Table 1) and 3p am al (Table 2), two data bytes, act in
// Performance mode only.
//
// Where each parameter lands in the bulk: measured on an EX5 in Performance mode (2026-11-30, a sweep of every Table 1
// / Table 2 address: yamaha-ex-perf-map.js, tools/yamaha/ex5_perf_gen.mjs). Ranges and value texts: the main ROM's
// descriptors (area 3 performance common 2915E8, area B performance part 290888); labels: the performance pages
// (page items of areas 3 and B), else the data list's names. Table 2's "reserve" 1D-66 is the part's own voice
// control set, as the screen shows it (ids B01D-B066): the controllers' switches to the 16 control sets (Src Sw:
// bits 0-7 of the low byte = sets 1-8, of the high byte = sets 9-16, as on the voice pages), the sets' depths (Dest
// Depth), destinations (Dest Param) and element switches (Elem Sw 1-4). docs/devices/yamaha-ex5.md "Performances".

import { PERF_COMMON_MAP, PERF_PART_MAP } from './yamaha-ex-perf-map.js';
import { PERF_COMMON, PERF_PART, PERF_LABELS, PART_LABELS, VC_NAMES, fwFields, effectParam, effectTypeOptions, EFFECTS } from './yamaha-ex-texts.js';
import { coverBytes } from './yamaha-ex-common.js';

export const PERF_COMMON_SIZE = 132;
export const PART_SIZE = 126;
export const PARTS = 16;
export const PERF_SIZE = PERF_COMMON_SIZE + PARTS * PART_SIZE; // 2148
export const partBase = (p) => PERF_COMMON_SIZE + p * PART_SIZE;

export const CONTROLLERS = ['PB', 'MW1', 'AT', 'MW2', 'FC', 'BC', 'RB', 'KN1', 'KN2', 'KN3', 'KN4', 'KN5', 'KN6'];
const CONTROLLER_NAMES = ['Bend Wheel', 'Modulation Wheel 1', 'Channel Aftertouch', 'Modulation Wheel 2', 'Foot Controller', 'Breath Controller', 'Ribbon Controller',
  'Knob 1', 'Knob 2', 'Knob 3', 'Knob 4', 'Knob 5', 'Knob 6'];

/** A screen label: the page item's text; of several pages (song / XG views first), the part edit page's, which
 *  comes last (e.g. 09h "Cho Send", 0Eh "Bright", 67h "PB Upper"). */
function pick(list) {
  if (!list?.length) return null;
  const plain = list.filter((l) => !/[()]/.test(l)).map((l) => l.replace(/\s+/g, ' ').trim());
  return plain[plain.length - 1] || list[list.length - 1].trim();
}

function field(n, row, desc, label, section, base, pc) {
  const [, name, byte, shift, bits] = row;
  const fw = desc[n] || [0, 127, 0, null, 0];
  const p = {
    key: `${section}_${n.toString(16).padStart(2, '0')}`, label: label ?? name ?? `Parameter ${n}`, section,
    offset: base + byte, size: bits > 8 ? 2 : 1, shift, bits, min: Math.max(0, fw[0]), max: Math.min(fw[1] > 0 ? fw[1] : 127, bits > 8 ? 0xffff : (1 << bits) - 1),
    pc: { addr: pc, bytes: 2 },
  };
  const f = fwFields(fw, { storedMin: p.min, storedMax: p.max });
  if (f.options) p.options = f.options;
  if (f.format) p.format = f.format;
  return p;
}

const CGROUPS = [[0x00, 'Name'], [0x0c, 'Performance'], [0x0f, 'Reverb'], [0x23, 'Chorus'], [0x37, 'Arpeggio'], [0x3b, 'Controllers'], [0x6d, 'Arpeggio'],
  [0x76, 'Knobs'], [0x82, 'Common edit']];
const PGROUPS = [[0x00, 'Voice'], [0x03, 'Voice'], [0x06, 'Part edit'], [0x13, 'Switches'], [0x17, 'Part edit'], [0x1c, 'Voice'], [0x1d, 'Control sets'],
  [0x67, 'Part'], [0x69, 'Output'], [0x6a, 'MIDI'], [0x6e, 'Part'], [0x73, 'MIDI'], [0x75, 'Master keyboard'], [0x78, 'Initial values'], [0x85, 'Transmit switches'], [0x95, 'Initial transmit']];
const groupIn = (g, n) => { let x = g[0][1]; for (const [a, l] of g) if (n >= a) x = l; return x; };

/** The performance common parameters (section 'common'). */
export function perfCommonParams() {
  const P = [];
  for (const row of PERF_COMMON_MAP) {
    const [n, , byte] = row;
    if (byte === null) continue;
    const pc = [0x10, n >> 7, n & 0x7f];
    // reverb (type 0Fh, parameters 10h-1Fh) and chorus (type 23h, parameters 24h-33h): per type, as in the voice
    const cls = n >= 0x10 && n <= 0x1f ? 'perfReverb' : n >= 0x24 && n <= 0x33 ? 'perfChorus' : null;
    if (cls) {
      const wide = (cls === 'perfReverb' && n >= 0x1c) || (cls === 'perfChorus' && n <= 0x2b);
      if (wide && (n & 1)) continue; // the low half (odd address) goes with its high half
      const p = { key: `common_${n.toString(16)}`, label: `${cls === 'perfReverb' ? 'Reverb' : 'Chorus'} parameter`, group: cls === 'perfReverb' ? 'Reverb' : 'Chorus', section: 'common',
        offset: byte, size: wide ? 2 : 1, min: 0, max: wide ? 0xffff : 255, pc: { addr: pc, bytes: 2 } };
      if (wide) { p.hl = byte; p.pcL = { addr: [0x10, (n + 1) >> 7, (n + 1) & 0x7f], bytes: 2 }; }
      p.dynamic = (d) => {
        const q = d && effectParam(cls, d, byte);
        if (!q) return { hidden: true };
        const v = wide ? d[byte] * 256 + d[byte + 1] : d[byte];
        return { label: q.label, ...fwFields(q.e, { storedMin: Math.min(q.e[0], v), storedMax: Math.max(q.e[1], v) }) };
      };
      P.push(p);
      continue;
    }
    const label = pick(PERF_LABELS[n]) ?? undefined;
    const p = field(n, row, PERF_COMMON, label, 'common', 0, pc);
    p.group = groupIn(CGROUPS, n);
    if (n < 12) Object.assign(p, { min: 32, max: 126, control: 'number', format: (v) => `${String.fromCharCode(v)} (${v})`, help: 'The Name box at the top of the page sets the whole name.' });
    if (n === 0x0f) Object.assign(p, { options: effectTypeOptions('perfReverb'), max: EFFECTS.reverb.length - 1, format: undefined, help: 'The parameters below follow the type.' });
    if (n === 0x23) Object.assign(p, { options: effectTypeOptions('perfChorus'), max: EFFECTS.chorus.length - 1, format: undefined, help: 'The parameters below follow the type.' });
    if (!p.options && !p.format && p.max > 127) p.control = 'number';
    // measured: the parameter change of the Arp Tempo stops at 127; the common bulk carries 128-220
    if (n === 0x75) Object.assign(p, { bulkAbove: 127, help: 'Values above 127 are sent with the whole common block (the EX5 takes up to 127 as a single change).' });
    if (n >= 0x38 && n <= 0x3a) {
      // Table 1 38h-3Ah, "reserve" in the data list: the unit stores them (bytes 56-58, measured) and the firmware has
      // descriptors (-64..+63, initial 0) but no page shows them: kept as stored
      Object.assign(p, { label: `Byte ${byte} (reserve, -64..+63)`, group: 'Common edit', readOnly: true, help: 'No EX5 page shows it (the firmware has a -64..+63 descriptor for it). Kept as stored.' });
    }
    P.push(p);
  }
  return coverBytes(P, 0, PERF_COMMON_SIZE, 'common', (o) => `Common byte ${o}`);
}

/** The parameters of part p (0-15): section `p${p}`. */
export function perfPartParams(p) {
  const base = partBase(p);
  const section = `p${p}`;
  const P = [];
  for (const row of PERF_PART_MAP) {
    const [n, name, byte] = row;
    if (byte === null) continue;
    // the part's control sets (1Dh-66h): the EX5 ignores their parameter changes (measured): the whole part is sent
    const viaBulk = n >= 0x1d && n <= 0x66;
    const pc = [0x30 + p, n >> 7, n & 0x7f];
    if (n >= 0x1d && n <= 0x36) {
      // a controller's switches to the 16 control sets: the high byte (1Dh, 1Fh...) sets 9-16, the low byte sets 1-8
      const c = (n - 0x1d) >> 1, high = !((n - 0x1d) & 1);
      for (let b = 0; b < 8; b++) {
        const set = (high ? 9 : 1) + b;
        P.push({ key: `${section}_sw${c}_${set}`, label: `${CONTROLLERS[c]} to set ${set}`, group: `Control set ${set}`, section, offset: base + byte, size: 1, shift: b, bits: 1,
          min: 0, max: 1, options: [[0, 'off'], [1, 'on']], partBulk: p,
          help: `Src Sw ${CONTROLLERS[c]} of control set ${set}: whether the ${CONTROLLER_NAMES[c]} drives it. Sent with the whole part.` });
      }
      continue;
    }
    const label = pick(PART_LABELS[n]) ?? undefined;
    const q = field(n, row, PART_PART_DESC, label, section, base, pc);
    q.group = groupIn(PGROUPS, n);
    if (n >= 0x37 && n <= 0x46) { const s = n - 0x36; q.label = `Set ${s} Dest Depth`; q.group = `Control set ${s}`; }
    if (n >= 0x47 && n <= 0x56) {
      const s = n - 0x46;
      Object.assign(q, { label: `Set ${s} Dest Param`, group: `Control set ${s}`, max: 255, control: undefined,
        options: [...Array.from({ length: 0x92 }, (_, v) => [v, `${String(v + 1).padStart(3, '0')}:${VC_NAMES[v + 1]}`]), [255, '000: --off--']],
        format: (v) => (v === 255 ? '000: --off--' : VC_NAMES[v + 1] ? `${String(v + 1).padStart(3, '0')}:${VC_NAMES[v + 1]}` : `${v} (beyond the range)`),
        help: 'The destination of the control set (its effect and engine destinations depend on the voice the part plays).' });
    }
    if (n >= 0x57 && n <= 0x66) {
      // Elem Sw 1-4 of a control set: bits 0-3 (the page draws four switches: ids B057, B157, B257, B357)
      const s = n - 0x56;
      for (let e = 0; e < 4; e++) {
        P.push({ key: `${section}_es${s}_${e + 1}`, label: `Set ${s} Elem Sw ${e + 1}`, group: `Control set ${s}`, section, offset: base + byte, size: 1, shift: e, bits: 1,
          min: 0, max: 1, options: [[0, 'off'], [1, 'on']], partBulk: p, help: 'Sent with the whole part.' });
      }
      continue;
    }
    if (viaBulk) { delete q.pc; q.partBulk = p; q.help = `${q.help ? `${q.help} ` : ''}Sent with the whole part.`; }
    // measured: a TG bank or program change also loads the new voice's control sets into the part (bytes 24-97)
    if (n === 0x04 || n === 0x1c) q.help = 'The EX5 also copies the control sets of the new voice into the part: read the performance again to see them.';
    if (n === 0x6c) {
      // Table 2 6Ch, "reserve" in the data list: stored at byte 101 bit 4 (measured); an off / on descriptor in the
      // firmware, no page item: kept as stored
      Object.assign(q, { label: 'Byte 101 bit 4 (reserve switch)', readOnly: true, help: 'No EX5 page shows it (the firmware has an off / on descriptor for it). Kept as stored.' });
    }
    P.push(q);
  }
  return coverBytes(P, base, PART_SIZE, section, (o) => `Part byte ${o - base}`);
}
const PART_PART_DESC = PERF_PART;

/**
 * The edit buffer's flags: bit 7 of bytes 11 and 12 of the common block and of each part (as of voice common bytes
 * 11 and 12). The unit sets them on a part after a parameter change to it or a part bulk (parts 2-16; also after
 * power-on), on the common block after some bulks; stored performances never have them (measured 2026-11-30).
 * Cleared when the edit buffer is read.
 */
export function clearEditFlags(d) {
  for (const at of [0, ...Array.from({ length: PARTS }, (_, p) => partBase(p))]) { d[at + 11] &= 0x7f; d[at + 12] &= 0x7f; }
  return d;
}

/** The value a parameter change carries: the field, or the whole byte for the switch grids. */
export function perfPcValue(p, v, d) {
  if (!p.byteSend) return v;
  return d[p.offset] & (p.byteMask ?? 0xff);
}

// The firmware's INIT performance common (main ROM 23272Ch, "Init Perform"); the parts: each part parameter's
// initial value from its descriptor (area B), placed by the measured map
const INIT_PERF_COMMON = '496e697420506572666f726d007f0101120a0d310432084000000000000800014040000100060036004d006a001c402e40402e4040400000000000c740c740c7400dc74004c74002c74016c7c010c74011c74012c74013c74014c74015c7400000007f5a030f0000000000000000000001807f407f7f4040404040404040000040404040';

function put(d, at, shift, bits, v) {
  if (bits > 8) { d[at] = (v >> 8) & 0xff; d[at + 1] = v & 0xff; return; }
  const m = ((1 << bits) - 1) << shift;
  d[at] = (d[at] & ~m) | ((v << shift) & m);
}
function get(d, at, shift, bits) {
  if (bits > 8) return (d[at] << 8) | d[at + 1];
  return (d[at] >> shift) & ((1 << bits) - 1);
}
const partRow = (n) => PERF_PART_MAP.find((r) => r[0] === n);
/** Part p's Table 2 parameter n (stored value), and its setter. */
export const partGet = (d, p, n) => { const r = partRow(n); return r && r[2] !== null ? get(d, partBase(p) + r[2], r[3], r[4]) : undefined; };
export const partSet = (d, p, n, v) => { const r = partRow(n); if (r && r[2] !== null) put(d, partBase(p) + r[2], r[3], r[4], Math.max(0, Math.min(v, r[4] > 8 ? 0xffff : (1 << r[4]) - 1))); };

export function initPerf() {
  const d = new Uint8Array(PERF_SIZE);
  d.set(Uint8Array.from(INIT_PERF_COMMON.match(/../g).map((x) => parseInt(x, 16))), 0);
  for (let p = 0; p < PARTS; p++) {
    for (const [n, , byte, shift, bits] of PERF_PART_MAP) if (byte !== null && PERF_PART[n]) put(d, partBase(p) + byte, shift, bits, Math.max(0, PERF_PART[n][2]));
  }
  return d;
}
