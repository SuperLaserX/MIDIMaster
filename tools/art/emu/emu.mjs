// The ART Multiverb Alpha 2 family booted in the Z80 emulator (z80.mjs, board.mjs): each image from reset with its
// battery RAM empty, then the factory reset a user does (PRESET, 0/ENTER and 4/MIDI held together: the main loop's
// key check 0928 / 0960 jumps to 0305 / 0319, which clears the RAM, sets the defaults, maps program c to preset c + 1
// and starts again), run to its main loop and saved, so every check starts from the same unit. exchange() plays MIDI
// bytes into the ACIA at MIDI speed and returns what the unit sends back.
//
// Addresses that differ between the images are found by code pattern (find()), as tools/art/alpha2_fw.py does.
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AlphaBoard } from './board.mjs';
import { messages } from '../../alesis/emu/board.mjs';

export { messages };
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export const UNITS = {
  alpha2: { name: 'Alpha 2 v2.02', file: 're/fx/art-alpha2/fw/alpha2_v202.bin', size: 0x10000, id: 'ALPHA v2.02', def: 'art-multiverb-alpha2' },
  alpha2se: { name: 'Alpha 2 SE v1.03', file: 're/fx/art-alpha2se/fw/ART_alpha2_se_EPROM_Firmware_v103_27c1001.BIN', size: 0x20000, id: 'Alpha 2 SE  1.03', def: 'art-multiverb-alpha2-se', se: true },
  alphase: { name: 'Alpha 2 SE v1.04 (Alpha SE)', file: 're/fx/art-alpha2se/fw/ART_MULTIVERB_ALPHA_SE_V1_04_M27C1001.bin', size: 0x20000, id: 'Alpha 2 SE  1.04', def: 'art-multiverb-alpha2-se', se: true,
    // its configuration table has two bytes that look misread (1810-1811, bit 0 set; docs/devices/art-multiverb-alpha2-se.md
    // "v1.04"): configuration 16 then overruns the effect area, and the editor (v1.03 tables) is not checked on it
    skipConfigs: [16] },
};
/** The panel keys of the factory reset (column * 2 + row in the key matrix: 0928 tests C18B bits 2 and 4, C18C bit 2). */
export const RESET_KEYS = [6, 4, 14];

export const present = (key) => existsSync(join(ROOT, UNITS[key].file));
export function image(key) {
  const u = UNITS[key];
  const d = new Uint8Array(readFileSync(join(ROOT, u.file)));
  if (d.length !== u.size || String.fromCharCode(...d.subarray(0x0f, 0x1f)).trim() !== u.id) throw new Error(`${u.file} is not the ${u.name} image`);
  return d;
}

/** Every address of a byte pattern ('??' = any byte) in the fixed code 0000-9FFF. */
export function find(img, pat) {
  const p = pat.split(' ').map((x) => (x === '??' ? -1 : parseInt(x, 16)));
  const out = [];
  for (let i = 0; i + p.length <= 0xa000; i++) if (p.every((x, k) => x < 0 || img[i + k] === x)) out.push(i);
  return out;
}
const one = (img, pat, what) => {
  const r = find(img, pat);
  if (r.length !== 1) throw new Error(`${what}: ${r.length} matches of ${pat}`);
  return r[0];
};
const word = (img, a) => img[a] | (img[a + 1] << 8);
/** The 16-bit operands named '<name' in a pattern (the generator's notation); every match must read the same. */
function operands(img, pat, what) {
  const toks = pat.split(' ');
  const read = (at) => {
    const out = {};
    let o = 0;
    for (const t of toks) { if (t.startsWith('<')) { out[t.slice(1)] = word(img, at + o); o += 2; } else o += 1; }
    return out;
  };
  const all = find(img, toks.map((t) => (t.startsWith('<') ? '?? ??' : t)).join(' ')).map(read);
  if (!all.length || all.some((x) => JSON.stringify(x) !== JSON.stringify(all[0]))) throw new Error(`${what}: ${all.length} matches of ${pat}`);
  return all[0];
}

/** The addresses the board and the checks need, from the image. */
export function layout(img) {
  const ap = one(img, 'f0 f0 f0 ff 4e 0d ff 00 0e', 'DSP test program');
  const rx = one(img, 'ed 4b ?? ?? 21 00 de 69 77 0c', 'MIDI in ring store');
  const tx = one(img, 'ed 4b ?? ?? 21 00 df 69 77 0c', 'MIDI out ring store');
  const txa = one(img, '3a ?? ?? b7 20 ?? db 62 e6 02', 'transmitter busy flag');
  const sp = find(img, '31 96 c0');
  return {
    apProgram: Array.from(img.subarray(ap, ap + 80)),
    rxIn: word(img, rx + 2), rxOut: word(img, rx + 2) + 1, // write / read index of the 256-byte ring DE00
    txIn: word(img, tx + 2), txOut: word(img, tx + 2) + 1, // the same for DF00
    txBusy: word(img, txa + 1),
    mainLoop: sp[1] + 3, // the main loop sets SP again at its top (0228 / 023C)
    isr: one(img, 'db 62 cb 7f ca 69 00', 'ACIA interrupt'),
    midiError: 0xc0c1, // set on a receive overrun or a full ring: the LCD shows MIDI INPUT ERROR
    ...operands(img, '21 <rxbuf 11 <edit 01 62 00 ed b0 3a', 'edit buffer'), // 05 copies its 98 bytes into the edit buffer
    ...operands(img, '06 c8 11 <directory cd ?? ?? 3e 00 32', 'preset directory'), // 200 words: a RAM preset or (SE) a ROM reference
    ...operands(img, '32 b6 c0 21 <map cf 32 b1 c0', 'program table'), // program c -> preset (128 / 200 bytes)
  };
}

/** Whether the unit still has MIDI bytes to read or to send. */
export function busy(b) {
  const r = b.ram, L = b.model;
  return r[L.rxIn - 0xc000] !== r[L.rxOut - 0xc000] || r[L.txIn - 0xc000] !== r[L.txOut - 0xc000] || r[L.txBusy - 0xc000] !== 0;
}

const snapshots = new Map();

/** Boot `key` from reset with empty RAM and do the factory reset on the panel; returns the board at its main loop. */
export function boot(key, { mhz = 6 } = {}) {
  const img = image(key);
  const b = new AlphaBoard(img, layout(img), { mhz });
  const T = mhz * 1e6;
  const atLoop = () => b.run(10 * T, (c) => c.pc === b.model.mainLoop);
  if (!atLoop()) throw new Error(`${UNITS[key].name}: the main loop was not reached`);
  b.run(0.5 * T);
  b.keys = new Set(RESET_KEYS);
  b.run(0.3 * T);
  b.keys = new Set();
  if (!atLoop()) throw new Error(`${UNITS[key].name}: no restart after the factory reset`);
  b.run(4 * T); // the start-up screens
  b.run(2 * T, (c) => c.pc === b.model.mainLoop);
  return b;
}

/** A fresh unit of `key` at its main loop after a factory reset (a snapshot per key and clock). */
export function unit(key, { mhz = 6 } = {}) {
  const k = `${key}@${mhz}`;
  let b;
  if (!snapshots.has(k)) {
    b = boot(key, { mhz });
    snapshots.set(k, b.save());
  } else {
    const img = image(key);
    b = new AlphaBoard(img, layout(img), { mhz });
  }
  b.load(snapshots.get(k));
  b.key = key;
  return b;
}

/**
 * Play bytes into the unit at MIDI speed and run until it has been quiet for `quiet` microseconds after the last byte
 * in or out (and its MIDI rings are empty); returns the messages it sent. paced: the next message may come `quiet`
 * after the last byte went in whatever the unit is doing (as the app's client paces messages: minGap after each).
 */
export function exchange(b, bytes, { quiet = 300000, max = 60e6, each = null, done = null, paced = false } = {}) {
  const T = b.mhz;
  const c = b.cpu;
  b.tx = [];
  b.rx(bytes);
  const end = c.cycles + max * T;
  let last = c.cycles, n = 0, seen = 0;
  const chunk = (paced ? 1000 : 5000) * T;
  while (c.cycles < end) {
    b.run(chunk);
    if (each && b.tx.length !== n) {
      const ms = messages(b.tx);
      const complete = ms.filter((m) => m[0] !== 0xf0 || m[m.length - 1] === 0xf7);
      for (; seen < complete.length; seen++) each(complete[seen]);
      if (done && done() && b.rxQueue.length === 0) { b.run(20000 * T); break; }
    }
    const active = b.rxQueue.length > 0 || (!paced && (b.shift >= 0 || busy(b)));
    if (active || b.tx.length !== n) { last = c.cycles; n = b.tx.length; continue; }
    if (c.cycles - last >= quiet * T) break;
  }
  return messages(b.tx);
}
