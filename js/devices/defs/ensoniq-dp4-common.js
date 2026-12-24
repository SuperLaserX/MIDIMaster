// Ensoniq DP/4: its SysEx messages (the DP/4+ SysEx specification, checked against the v1.15 OS in the emulator:
// tools/ensoniq/dp4/check_editor.mjs) and the tables of ensoniq-dp4-fw.js as the page drawing (ensoniq-dp4-render.js)
// takes them.
//
//   header F0 0F 40 00 dd (dd = the unit's MIDI SysEx ID - 1), then the message type; data bytes as two nybbles each
//   01 command: 01 parameter change (unit 0-3 = A-D, 4 Config, 5 System; parameter; value word), 02 button, 03 knob;
//      each answered by 02 (00 ACK, 03 still busy, 06 illegal argument, 07 illegal value, 0A not loaded)
//   10 t n single preset request (t 0-3 = 1U, 2U, 4U, Config; n RAM 0-49), 11 st bank (s 0 RAM, 1 ROM, 2 alternate
//      ROM), 13 system, 15 edit buffer; dumps 20 t n (into RAM n; loaded when it suits the active unit), 21 t bank,
//      23 system (1312 bytes), 25 u edit buffer (sent only: the active unit, then a Config preset's 163 bytes)

import { NAMES, TABLES, PTR2, TEXTS, FRAC, PDEFS, ALGS, CONFIGS, SYSTEM, ROM_NAMES, SYSTEM_INIT } from './ensoniq-dp4-fw.js';

import { emptyUnit } from './ensoniq-dp-start.js';

export const TYPES = ['1U', '2U', '4U', 'Config'];
export const SIZE = [51, 87, 158, 163];
export const SYS_SIZE = 1312;
export const BANK = 50;
/** Where the units' blocks (34 bytes) start in a preset of each type. */
export const UNIT_AT = [[17], [17, 51], [17, 51, 87, 121], [17, 51, 87, 121]];
export const UNIT_SIZE = 34;
export const LETTERS = ['A', 'B', 'C', 'D'];
export const CONFIG_UNIT = 4;
export const SYSTEM_UNIT = 5;
/** Config preset bytes (also the edit buffer dump's). */
export const C = { name: 1, abRouting: 85, abDry: 86, cdRouting: 155, cdDry: 156, abcd: 157, type: 158, abInput: 159, cdInput: 160, status: 161 };
/** Unit block bytes. */
export const U = { algorithm: 0, mod1: 24, mod2: 28, volume: 32, mix: 33 };

// ------------------------------------------------------------------ the tables as pdef objects
const toPdef = ([f, t, a, o, x]) => (typeof x === 'number' ? { f, t, a, o, ram: x } : { f, t, a, o, tpl: x });
const PD = PDEFS.map(toPdef);
/** What ensoniq-dp4-render.js reads: tables by record address, two-text pdefs, fixed texts, fractions, the system list. */
export const ROM = {
  names: NAMES, tables: TABLES, ptr2: PTR2, texts: TEXTS, frac: FRAC,
  system: SYSTEM.list.map((i) => PD[i]),
};
export const algList = (a) => (ALGS[a] ? ALGS[a].list.map((i) => PD[i]) : []);
export const configList = (k) => (CONFIGS[k] ? CONFIGS[k].list.map((i) => PD[i]) : []);
export const systemList = () => ROM.system;
export const algName = (a) => (NAMES[a] ?? `Algorithm ${a}`).replace(/\s+$/, '');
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
/** The demo unit's ROM bank of type t, and preset n (0-49) of it. */
export const romBank = (t, alt = false) => demoRom.of(t, alt).slice();
export const romPreset = (t, n, alt = false) => romBank(t, alt).slice(SIZE[t] * n, SIZE[t] * (n + 1));
export const initSystem = () => unb64(SYSTEM_INIT);
/** A new preset of type t: No Effect in every unit, 1 Source, all in series. */
export function newPreset(t) { const d = new Uint8Array(SIZE[t]); d[0] = SIZE[t]; d.fill(0x20, 1, 17); for (const o of UNIT_AT[t]) d.set(emptyUnit(), o); return d; }
export const initEdit = () => { const d = newPreset(3); d.fill(0, 0, 17); return d; };

/** The name a preset shows (16 characters at 1; 7Eh / 7Fh are the display's arrows). */
export const nameChar = (c) => (c === 0x7e ? '→' : c === 0x7f ? '←' : c >= 0x20 && c < 0x7e ? String.fromCharCode(c) : ' ');
const nameText = (s) => Array.from(s, (ch) => nameChar(ch.charCodeAt(0))).join('').replace(/\s+$/, '');
export const presetName = (d) => nameText(String.fromCharCode(...d.subarray(C.name, C.name + 16)));
/** The name editor's characters (OS AF26: the knob steps a character between 20h and 7Fh). */
export const NAME_CHARS = Array.from({ length: 0x60 }, (_, i) => nameChar(0x20 + i)).join('');
export function setName(d, text) {
  const t = [...String(text ?? '')].map((ch) => (ch === '→' ? 0x7e : ch === '←' ? 0x7f : ch.charCodeAt(0))).filter((c) => c >= 0x20 && c <= 0x7f);
  for (let i = 0; i < 16; i++) d[C.name + i] = i < t.length ? t[i] : 0x20;
  return d;
}

// ------------------------------------------------------------------ messages
const head = (dev, type) => [0xf0, 0x0f, 0x40, 0x00, dev & 0x0f, type];
export const nyb = (bytes) => Array.from(bytes).flatMap((x) => [(x >> 4) & 15, x & 15]);
export const unnyb = (a) => { const o = new Uint8Array(a.length >> 1); for (let i = 0; i < o.length; i++) o[i] = ((a[2 * i] & 15) << 4) | (a[2 * i + 1] & 15); return o; };
/** Parameter change: unit 0-3 A-D, 4 Config, 5 System; v the word (an 8-bit value's MSB 0). */
export const param = (dev, unit, n, v) => [...head(dev, 0x01), ...nyb([0x01, unit, n, (v >> 8) & 0xff, v & 0xff]), 0xf7];
export const button = (dev, n, up) => [...head(dev, 0x01), ...nyb([0x02, (up ? 0x80 : 0) | n]), 0xf7];
export const requestPreset = (dev, t, n) => [...head(dev, 0x10), t & 3, n & 0x7f, 0xf7];
export const requestBank = (dev, t, select = 0) => [...head(dev, 0x11), ((select & 3) << 4) | (t & 3), 0xf7];
export const requestSystem = (dev) => [...head(dev, 0x13), 0xf7];
export const requestEdit = (dev) => [...head(dev, 0x15), 0xf7];
export const presetDump = (dev, t, n, d) => [...head(dev, 0x20), t & 3, n & 0x3f, ...nyb(d.subarray(0, SIZE[t])), 0xf7];
export const bankDump = (dev, t, d) => [...head(dev, 0x21), t & 3, ...nyb(d.subarray(0, SIZE[t] * BANK)), 0xf7];
export const systemDump = (dev, d) => [...head(dev, 0x23), ...nyb(d.subarray(0, SYS_SIZE)), 0xf7];
export const editDump = (dev, unit, d) => [...head(dev, 0x25), unit & 7, ...nyb(d.subarray(0, SIZE[3])), 0xf7];
export const ERRORS = {
  0: 'ACK', 1: 'receive time-out', 2: 'EOX when a command was expected', 3: 'still processing the last message',
  4: 'EOX when data was expected', 5: 'no EOX after the data', 6: 'illegal argument', 7: 'illegal value',
  8: 'illegal button', 9: 'illegal knob value', 10: 'preset saved, not loaded (the configuration does not take it)',
};

/** A DP/4 message: {kind, dev, ...}, or null. */
export function parse(raw) {
  const b = raw instanceof Uint8Array ? raw : Uint8Array.from(raw || []);
  if (b.length < 7 || b[0] !== 0xf0 || b[1] !== 0x0f || b[2] !== 0x40 || b[3] !== 0x00 || b[b.length - 1] !== 0xf7) return null;
  const dev = b[4] & 0x0f;
  const type = b[5];
  const body = b.subarray(6, b.length - 1);
  switch (type) {
    case 0x01: {
      const x = unnyb(body);
      if (x[0] === 1 && x.length >= 5) return { kind: 'param', dev, unit: x[1], n: x[2], v: (x[3] << 8) | x[4] };
      if (x[0] === 2) return { kind: 'button', dev, n: x[1] & 0x7f, up: !!(x[1] & 0x80) };
      if (x[0] === 3) return { kind: 'knob', dev, v: x[1] };
      return { kind: 'command', dev };
    }
    case 0x02: return { kind: 'error', dev, code: body[0] ?? 0 };
    case 0x10: return { kind: 'request', what: 'preset', dev, t: body[0] & 3, n: body[1] };
    case 0x11: return { kind: 'request', what: 'bank', dev, t: body[0] & 3, select: (body[0] >> 4) & 3 };
    case 0x12: return { kind: 'request', what: 'all', dev };
    case 0x13: return { kind: 'request', what: 'system', dev };
    case 0x14: return { kind: 'request', what: 'all+system', dev };
    case 0x15: return { kind: 'request', what: 'edit', dev };
    case 0x20: {
      const t = body[0] & 3;
      const d = unnyb(body.subarray(2));
      return d.length === SIZE[t] ? { kind: 'preset', dev, t, n: body[1], data: d } : null;
    }
    case 0x21: {
      const t = body[0] & 3;
      const d = unnyb(body.subarray(1));
      return d.length === SIZE[t] * BANK ? { kind: 'bank', dev, t, data: d } : null;
    }
    case 0x23: { const d = unnyb(body); return d.length === SYS_SIZE ? { kind: 'system', dev, data: d } : null; }
    case 0x25: { const d = unnyb(body.subarray(1)); return d.length === SIZE[3] ? { kind: 'edit', dev, unit: body[0], data: d } : null; }
    default: return null;
  }
}
export const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
