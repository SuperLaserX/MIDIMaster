// Ensoniq DP/2: its SysEx messages (from its OS v1.02, checked in the emulator: tools/ensoniq/dp2/check_editor.mjs) and
// the tables of ensoniq-dp2-fw.js as the page drawing (ensoniq-dp4-render.js with ensoniq-dp2-render.js) takes them.
//
//   header F0 0F 40 02 dd (dd = the unit's MIDI SysEx ID - 1), then the message type; data bytes as two nybbles each
//   01 command: 01 parameter change (unit 0 A, 1 B, 2 Config, 3 System; parameter; value word), 02 button, 03 knob;
//      each answered by 02 (00 ACK, 03 still busy, 06 illegal argument, 07 illegal value, 0A not loaded)
//   10 t n single preset request (t 0-2 = 1U, 2U, Config, +40h the second hundred; n 0-49: RAM 00-49 or 00.-49.)
//   11 t bank (+10h ROM; +40h the second hundred), 13 system, 15 edit buffer; dumps 20 t n (into the RAM; loaded when
//      it suits the active unit), 21 t bank, 23 system (544 bytes), 25 u edit buffer (sent only: the active unit, then
//      a Config preset's 91 bytes); 12 / 14 (every bank, and with the system) are answered by 22 / 24
//
// Preset numbers as the unit counts them: 0-199, shown "00" to "99", then "00." to "99."; 00-49 and 00.-49. are RAM,
// 50-99 and 50.-99. ROM.

import { NAMES, TABLES, WORDS, EXISTS, NO_FEEDBACK, PTR2, TEXTS, FRAC, PDEFS, ALGS, CONFIGS, SYSTEM, ROM_NAMES, SYSTEM_INIT } from './ensoniq-dp2-fw.js';
import { dp2Rom } from './ensoniq-dp2-render.js';
import { emptyUnit } from './ensoniq-dp-start.js';

export const TYPES = ['1U', '2U', 'Config'];
export const SIZE = [51, 87, 91];
export const SYS_SIZE = 544;
export const BANK = 50;
export const CONFIG = 2; // the Config preset type
/** Where the units' blocks (34 bytes) start in a preset of each type. */
export const UNIT_AT = [[17], [17, 51], [17, 51]];
export const UNIT_SIZE = 34;
export const LETTERS = ['A', 'B'];
export const CONFIG_UNIT = 2;
export const SYSTEM_UNIT = 3;
/** Config preset bytes (also the edit buffer dump's). */
export const C = { name: 1, abRouting: 85, abDry: 86, type: 87, abInput: 88, status: 89, size: 91 };
/** Unit block bytes. */
export const U = { algorithm: 0, mod1: 24, mod2: 28, volume: 32, mix: 33 };

// ------------------------------------------------------------------ the tables as pdef objects
const toPdef = ([f, t, a, o, x, plus]) => ({ f, t, a, o, ...(typeof x === 'number' ? { ram: x } : { tpl: x }), ...(plus ? { plus } : {}) });
const PD = PDEFS.map(toPdef);
/** What ensoniq-dp4-render.js reads, with the DP/2's own drawing. */
export const ROM = dp2Rom({
  names: NAMES, tables: TABLES, words: WORDS, ptr2: PTR2, texts: TEXTS, frac: FRAC, noFeedback: toPdef(NO_FEEDBACK),
  system: SYSTEM.list.map((i) => PD[i]),
});
/** Whether the OS has algorithm a (18, 32-35, 51 and 52 are names only: it runs No Effect for them). */
export const algExists = (a) => !!EXISTS[a];
export const algList = (a) => (algExists(a) ? ALGS[a].list : ALGS[0].list).map((i) => PD[i]);
export const configList = (k) => (CONFIGS[k] ? CONFIGS[k].list.map((i) => PD[i]) : []);
export const systemList = () => ROM.system;
export const algName = (a) => (NAMES[a] ?? `Algorithm ${a}`).replace(/\s+/g, ' ').trim();
export const isWord = (pd) => [0x06, 0x12].includes(pd.t & 0xbf);
export const isMeter = (pd) => (pd.t & 0xbf) === 0x09 || (pd.t & 0xbf) === 0x0c;

// ------------------------------------------------------------------ bytes
export const unb64 = (s) => {
  const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary');
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
/** What the demo unit holds as ROM presets: made-up ones under the ROM's names, set by the definition ((type, alt) => bank).
 *  The emulator checks put the EPROM's here. The editor itself reads ROM presets from the unit. */
export const demoRom = { of: null };
/** The name of ROM preset n of type t (alt: of the alternate set). */
export const romName = (t, n, alt = false) => nameText(ROM_NAMES[alt ? 'alt' : 'rom'][t].split('|')[n]);
/** The demo unit's ROM preset n (0-99) of type t: 0-49 ROM 50-99, 50-99 ROM 50.-99. (alt: the alternate set). */
export const factory = (t, n, alt = false) => demoRom.of(t, alt).slice(SIZE[t] * n, SIZE[t] * (n + 1));
/** Half `half` (0, 1) of a set, 50 presets: what a ROM bank request answers (alt: what a cold start puts into the RAM). */
export const factoryBank = (t, half, alt = false) => demoRom.of(t, alt).slice(SIZE[t] * BANK * half, SIZE[t] * BANK * (half + 1));
export const initSystem = () => unb64(SYSTEM_INIT);
/** A new preset of type t: No Effect in both units, 1 Source, in series. */
export function newPreset(t) { const d = new Uint8Array(SIZE[t]); d[0] = SIZE[t]; d.fill(0x20, 1, 17); for (const o of UNIT_AT[t]) d.set(emptyUnit(), o); return d; }
export const initEdit = () => { const d = newPreset(CONFIG); d[0] = 0; return d; };

/** A preset number as the unit shows it: 0-99 "00"-"99", 100-199 "00."-"99.". */
export const presetNo = (n) => `${String(n % 100).padStart(2, '0')}${n >= 100 ? '.' : ''}`;
export const isRam = (n) => n % 100 < 50;
/** Preset number n (0-199) as the messages' type flag and number: [40h or 0, 0-49]. */
export const slotOf = (n) => [n >= 100 ? 0x40 : 0, (n % 100) % 50];

/** The name a preset shows (16 characters at 1; 7Eh / 7Fh are the display's arrows). */
export const nameChar = (c) => (c === 0x7e ? '→' : c === 0x7f ? '←' : c >= 0x20 && c < 0x7e ? String.fromCharCode(c) : ' ');
const nameText = (s) => Array.from(s, (ch) => nameChar(ch.charCodeAt(0))).join('').replace(/\s+$/, '');
export const presetName = (d) => nameText(String.fromCharCode(...d.subarray(C.name, C.name + 16)));
/** The name editor's characters (the knob steps a character between 20h and 7Fh). */
export const NAME_CHARS = Array.from({ length: 0x60 }, (_, i) => nameChar(0x20 + i)).join('');
export function setName(d, text) {
  const t = [...String(text ?? '')].map((ch) => (ch === '→' ? 0x7e : ch === '←' ? 0x7f : ch.charCodeAt(0))).filter((c) => c >= 0x20 && c <= 0x7f);
  for (let i = 0; i < 16; i++) d[C.name + i] = i < t.length ? t[i] : 0x20;
  return d;
}

// ------------------------------------------------------------------ messages
const head = (dev, type) => [0xf0, 0x0f, 0x40, 0x02, dev & 0x0f, type];
export const nyb = (bytes) => Array.from(bytes).flatMap((x) => [(x >> 4) & 15, x & 15]);
export const unnyb = (a) => { const o = new Uint8Array(a.length >> 1); for (let i = 0; i < o.length; i++) o[i] = ((a[2 * i] & 15) << 4) | (a[2 * i + 1] & 15); return o; };
/** Parameter change: unit 0-1 A-B, 2 Config, 3 System; v the word (an 8-bit value's MSB 0). */
export const param = (dev, unit, n, v) => [...head(dev, 0x01), ...nyb([0x01, unit, n, (v >> 8) & 0xff, v & 0xff]), 0xf7];
/** Button n (0 A, 1 B, 2 Config) pressed, or released (up). */
export const button = (dev, n, up) => [...head(dev, 0x01), ...nyb([0x02, (up ? 0x80 : 0) | n]), 0xf7];
/** RAM preset n (its number on the unit: 0-49, 100-149). */
export const requestPreset = (dev, t, n) => [...head(dev, 0x10), slotOf(n)[0] | t, slotOf(n)[1], 0xf7];
/** A bank of 50: half 0 / 1, from RAM or ROM (rom: the set Use Alternate ROM Presets = No plays). */
export const requestBank = (dev, t, half = 0, rom = false) => [...head(dev, 0x11), (half ? 0x40 : 0) | (rom ? 0x10 : 0) | t, 0xf7];
export const requestSystem = (dev) => [...head(dev, 0x13), 0xf7];
export const requestEdit = (dev) => [...head(dev, 0x15), 0xf7];
export const presetDump = (dev, t, n, d) => [...head(dev, 0x20), slotOf(n)[0] | t, slotOf(n)[1], ...nyb(d.subarray(0, SIZE[t])), 0xf7];
export const bankDump = (dev, t, half, d, rom = false) => [...head(dev, 0x21), (half ? 0x40 : 0) | (rom ? 0x10 : 0) | t, ...nyb(d.subarray(0, SIZE[t] * BANK)), 0xf7];
export const systemDump = (dev, d) => [...head(dev, 0x23), ...nyb(d.subarray(0, SYS_SIZE)), 0xf7];
export const editDump = (dev, unit, d) => [...head(dev, 0x25), unit & 3, ...nyb(d.subarray(0, C.size)), 0xf7];
export const ERRORS = {
  0: 'ACK', 1: 'receive time-out', 2: 'EOX when a command was expected', 3: 'still processing the last message',
  4: 'EOX when data was expected', 5: 'no EOX after the data', 6: 'illegal argument', 7: 'illegal value',
  8: 'illegal button', 9: 'illegal knob value', 10: 'preset saved, not loaded (the configuration does not take it)',
};

/** A DP/2 message: {kind, dev, ...}, or null. A preset's n and a bank's half as the unit counts them (0-199; 0, 1). */
export function parse(raw) {
  const b = raw instanceof Uint8Array ? raw : Uint8Array.from(raw || []);
  if (b.length < 7 || b[0] !== 0xf0 || b[1] !== 0x0f || b[2] !== 0x40 || b[3] !== 0x02 || b[b.length - 1] !== 0xf7) return null;
  const dev = b[4] & 0x0f;
  const type = b[5];
  const body = b.subarray(6, b.length - 1);
  const t = (body[0] ?? 0) & 0x0f;
  const half = body[0] & 0x40 ? 1 : 0;
  switch (type) {
    case 0x01: {
      const x = unnyb(body);
      if (x[0] === 1 && x.length >= 5) return { kind: 'param', dev, unit: x[1], n: x[2], v: (x[3] << 8) | x[4] };
      if (x[0] === 2) return { kind: 'button', dev, n: x[1] & 0x7f, up: !!(x[1] & 0x80) };
      if (x[0] === 3) return { kind: 'knob', dev, v: x[1] };
      return { kind: 'command', dev };
    }
    case 0x02: return { kind: 'error', dev, code: body[0] ?? 0 };
    case 0x10: return { kind: 'request', what: 'preset', dev, t, n: body[1] + 100 * half, ok: t <= 2 && body[1] < 50 && !(body[0] & 0x30) };
    case 0x11: return { kind: 'request', what: 'bank', dev, t, half, rom: !!(body[0] & 0x10), ok: t <= 2 && !(body[0] & 0x20) };
    case 0x12: return { kind: 'request', what: 'all', dev };
    case 0x13: return { kind: 'request', what: 'system', dev };
    case 0x14: return { kind: 'request', what: 'all+system', dev };
    case 0x15: return { kind: 'request', what: 'edit', dev };
    case 0x20: {
      const d = unnyb(body.subarray(2));
      return t <= 2 && d.length === SIZE[t] ? { kind: 'preset', dev, t, n: body[1] + 100 * half, data: d } : null;
    }
    case 0x21: {
      const d = unnyb(body.subarray(1));
      return t <= 2 && d.length === SIZE[t] * BANK ? { kind: 'bank', dev, t, half, rom: !!(body[0] & 0x10), data: d } : null;
    }
    case 0x23: { const d = unnyb(body); return d.length === SYS_SIZE ? { kind: 'system', dev, data: d } : null; }
    case 0x25: { const d = unnyb(body.subarray(1)); return d.length === C.size ? { kind: 'edit', dev, unit: body[0], data: d } : null; }
    default: return null;
  }
}
export const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
