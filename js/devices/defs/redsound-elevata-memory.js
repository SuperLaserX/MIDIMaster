// The Red Sound eleVAta's memory and SysEx messages, from its OS 1.13 (H8/3002) and checked against it in an emulator
// (tools/redsound/elevata_emu.mjs, tests/redsound-elevata-emu.test.js); docs/devices/redsound-elevata.md. No DOM.
//
// `F0 00 20 3B 02 02 tt <bytes as two nibbles, low first> F7`. The unit sends from its UTILITY menu only and answers nothing.
//   tt 3  the sound now: a part 0-7, or 8 for the selected one, then 63 bytes. Heard at once, kept only by SAVE on the unit.
//   tt 1  the multi now: 88 bytes. It takes the program numbers but does not load the programs.
//   tt 2  a stored multi (10-89), tt 4 a stored program (0-127): they only fill a work copy that starts as the factory sounds.
//   tt 5  the global settings: the unit then writes that whole work copy over its memory. So 2, 4 and 5 go as one full set.
export const PROG = 63, EXT = 8, SOUND = PROG + EXT, PROGS = 128, MULTI = 88, MULTIS = 80, FIRST = 10, GLOBAL = 24, PARTS = 8, SELECTED = 8, VOICES = 16;
/** Where a sound has its level and its pan. */
export const LEVEL = PROG + 2, PAN = PROG + 3;
/** Voices a multi can share out: the chorus and the flanger take one of the sixteen. */
export const voicesOf = (multi) => (multi[0x4e] ? VOICES - 1 : VOICES);
export const SET = PROGS + MULTIS + 1;
const HEAD = [0xf0, 0x00, 0x20, 0x3b, 0x02, 0x02];
const SIZE = { 1: MULTI, 2: 1 + MULTI, 3: 0, 4: 1 + SOUND, 5: GLOBAL };
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ------------------------------------------------------------------ messages
const nib = (d) => Array.from(d).flatMap((v) => [v & 15, v >> 4]);
const make = (type, body) => Uint8Array.from([...HEAD, type, ...body, 0xf7]);
export const isOwn = (raw) => raw?.[raw.length - 1] === 0xf7 && HEAD.every((v, i) => raw[i] === v);
/** {type, n, data} of a complete message, else null. n: the part (3), the program (4) or the multi (2). */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const type = raw[6], nibbles = raw.length - 8, want = SIZE[type];
  if (want === undefined) return null;
  for (let i = 7; i < raw.length - 1; i++) if (raw[i] > 15) return null;
  const from = type === 3 ? 8 : 7;
  if (nibbles !== (type === 3 ? 1 + 2 * PROG : 2 * want)) return null;
  const d = Uint8Array.from({ length: (raw.length - 1 - from) >> 1 }, (_, i) => raw[from + 2 * i] | raw[from + 1 + 2 * i] << 4);
  if (type === 3) return raw[7] <= SELECTED ? { type, n: raw[7], data: d } : null;
  if (type === 1 || type === 5) return { type, n: 0, data: d };
  const ok = type === 4 ? d[0] < PROGS : d[0] >= FIRST && d[0] < FIRST + MULTIS;
  return ok ? { type, n: d[0], data: d.slice(1) } : null;
}
export const soundMessage = (d, part = SELECTED) => make(3, [part, ...nib(d.slice(0, PROG))]);
export const multiMessage = (d) => make(1, nib(d.slice(0, MULTI)));

/** The whole memory: {progs: 128 x 71, multis: 80 x 88, global: 24}. */
export const emptyMemory = () => ({ progs: new Uint8Array(PROGS * SOUND), multis: new Uint8Array(MULTIS * MULTI), global: new Uint8Array(GLOBAL) });
/** The complete set, in the order the unit sends it: multis, programs, and last the global settings, which start the writing. */
export const setMessages = (m) => [
  ...upTo(MULTIS).map((i) => make(2, nib([FIRST + i, ...m.multis.subarray(i * MULTI, (i + 1) * MULTI)]))),
  ...upTo(PROGS).map((i) => make(4, nib([i, ...m.progs.subarray(i * SOUND, (i + 1) * SOUND)]))),
  make(5, nib(m.global)),
];
/** The memory in a list of messages, or null when a program, a multi or the global settings are missing. */
export function memoryOf(msgs) {
  const m = emptyMemory(), seen = new Set();
  for (const raw of msgs) {
    const p = parse(raw);
    if (!p) continue;
    if (p.type === 2) m.multis.set(p.data, (p.n - FIRST) * MULTI); else if (p.type === 4) m.progs.set(p.data, p.n * SOUND); else if (p.type === 5) m.global.set(p.data); else continue;
    seen.add(`${p.type}:${p.n}`);
  }
  return seen.size === SET ? m : null;
}

// ------------------------------------------------------------------ a multi now, with the programs it names
/**
 * Messages that load a multi and its programs. The unit loads a program only by a program change on the part's channel, and
 * parts may share one: so first every part gets a channel of its own (none the master channel, on which a program change
 * chooses another multi), then the programs, then the multi as it is. The unit takes one part after the other, only what
 * differs, and never more than 16 voices in all: so the voices go to none and to one each before their numbers.
 */
export function loadMulti(d, master, parts = upTo(PARTS)) {
  const free = upTo(16).filter((c) => c !== (master & 15)), work = Uint8Array.from(d);
  for (const p of upTo(PARTS)) { work[p * EXT] = (work[p * EXT] & 0x70) | free[p]; work[p * EXT + 1] = 0; }
  const out = [multiMessage(work)];
  for (const p of upTo(PARTS)) work[p * EXT + 1] = 1;
  out.push(multiMessage(work));
  for (const p of parts) { const n = d[0x40 + p]; out.push([0xb0 | free[p], 32, n >> 7], [0xc0 | free[p], n & 127]); }
  out.push(multiMessage(d));
  return out;
}

// ------------------------------------------------------------------ values in range
const FLAGGED = new Set([0x00, 0x01, 0x02, 0x03, 0x06, 0x07, 0x14, 0x29, 0x33]);
const most = (v, m) => Math.min(v, m);
function tidyPart(o, at) {
  o[at] = (o[at] & 0x8f) | most((o[at] >> 4) & 3, 2) << 4;
  o[at + 1] = most(o[at + 1], 16);
  for (let i = 2; i < 7; i++) o[at + i] &= 127;
  o[at + 7] = 0;
}
function tidyArp(o, at) {
  if (o[at + 1] & 0x80) o[at + 1] &= 0x8f;
  o[at] &= 0x8f; o[at + 2] = most(o[at + 2] >> 6, 2) << 6 | (o[at + 2] & 0x20);
  o[at + 3] = most(o[at + 3] >> 5, 6) << 5 | most(o[at + 3] & 31, 16); o[at + 4] &= 127;
}
const tidyFx = (o, at) => { o[at] = most(o[at] & 3, 2); for (let i = 1; i < 5; i++) o[at + i] &= 127; };
/** A sound (63 bytes and its 8 of channel, voices and level) with every value in its range. */
export function tidySound(d) {
  const o = Uint8Array.from({ length: SOUND }, (_, i) => d[i] ?? 0), list = (i, hi) => { o[i] = most(o[i] >> 4, hi) << 4 | most(o[i] & 15, 14); };
  for (let i = 0; i < 0x3f; i++) {
    if (i === 4 || i === 5) o[i] = (o[i] & 0xf8) | most(o[i] & 7, 6);
    else if (i === 0x0e || i === 0x0f || i === 0x21) continue;
    else if (i === 0x14) o[i] &= 0x9b; else if (i === 0x19 || i === 0x1e) o[i] &= 0x1b;
    else if (i === 0x26) o[i] &= 0x33; else if (i === 0x2c) o[i] &= 0x31; else if (i === 0x31) o[i] = (o[i] >> 4 > 3 ? 2 + ((o[i] >> 4) & 1) : o[i] >> 4) << 4 | (o[i] & 1); // (4 and 5 are its LFOs again)
    else if (i === 0x2d) o[i] = (o[i] & 0xc0) | most(o[i] & 7, 6);
    else if (i === 0x32) o[i] = (o[i] & 0x80) | most(o[i] & 15, 12);
    else if (i === 0x34) o[i] = most(o[i] >> 4, 8) << 4;
    else if (i >= 0x35 && i <= 0x3b) list(i, 15);
    else if (i === 0x3c) o[i] &= 1; else if (i === 0x3d) o[i] &= 3; else if (i === 0x3e) o[i] = most(o[i] & 15, 14); else if (i === 0x2e) o[i] = 0;
    else o[i] &= FLAGGED.has(i) ? 0xff : 0x7f;
  }
  tidyPart(o, PROG);
  return o;
}
export function tidyMulti(d) {
  const o = Uint8Array.from({ length: MULTI }, (_, i) => d[i] ?? 0);
  for (let p = 0; p < PARTS; p++) tidyPart(o, p * EXT);
  tidyArp(o, 0x48); tidyFx(o, 0x4e); o.fill(0, 0x53);
  let left = voicesOf(o);
  for (let p = 0; p < PARTS; p++) { o[p * EXT + 1] = most(o[p * EXT + 1], left); left -= o[p * EXT + 1]; }
  return o;
}
export function tidyGlobal(d) {
  const o = Uint8Array.from({ length: GLOBAL }, (_, i) => d[i] ?? 0);
  o[0] &= 1; o[1] = most(o[1], FIRST + MULTIS - 1); o[3] &= 15; o[5] &= 7; tidyArp(o, 8); tidyFx(o, 0x0e);
  return o;
}

// ------------------------------------------------------------------ start contents of our own
const EXT_INIT = [0x00, 8, 100, 64, 64, 0, 127, 0];
export function initSound() {
  const d = new Uint8Array(SOUND), at = (o) => { for (const [k, v] of Object.entries(o)) d[Number(k)] = v; };
  at({ 0x00: 64, 0x01: 40, 0x04: 1, 0x05: 3, 0x08: 64, 0x09: 60, 0x0a: 127, 0x0b: 64, 0x0c: 12, 0x0d: 20, 0x0e: 0x04, 0x10: 64, 0x11: 64, 0x12: 64, 0x13: 64, 0x14: 0x12, 0x15: 127, 0x16: 127, 0x17: 64, 0x18: 64, 0x19: 0x1a });
  at({ 0x1a: 0, 0x1b: 0, 0x1c: 64, 0x1d: 64, 0x1e: 0x1a, 0x1f: 64, 0x20: 78, 0x23: 64, 0x25: 64, 0x26: 0x22, 0x27: 100, 0x28: 64, 0x29: 84, 0x2a: 10, 0x2b: 64, 0x2c: 0x20, 0x2d: 0x42, 0x2f: 64, 0x30: 64, 0x31: 0x20, 0x32: 0x82, 0x3e: 2 });
  for (let i = 0x35; i <= 0x3b; i++) d[i] = 0x07; // no movement
  d.set(EXT_INIT, PROG);
  return d;
}
const ARP_INIT = [0x00, 64, 0x40, 0x00, 64], FX_INIT = [0, 64, 40, 64, 0];
export function initMulti() {
  const d = new Uint8Array(MULTI);
  for (let p = 0; p < PARTS; p++) { d.set(EXT_INIT, p * EXT); d[p * EXT] = p; d[p * EXT + 1] = 2; d[0x40 + p] = p; }
  d.set(ARP_INIT, 0x48); d.set(FX_INIT, 0x4e);
  return d;
}
export function initGlobal() { const d = new Uint8Array(GLOBAL); d.set(ARP_INIT, 8); d.set(FX_INIT, 0x0e); return d; }

// ------------------------------------------------------------------ the factory programs of a firmware file: 128 x 63 bytes, then 128 x 8
export const FACTORY = PROGS * SOUND;
/** The factory sounds as 128 x 71 bytes, found by their form in an image of the EPROM; null: not this file. */
export function findFactory(image) {
  const len = PROGS * PROG;
  const good = (at) => { for (let i = 0; i < PROG; i++) { const v = image[at + i]; if ((i >= 0x08 && i <= 0x0d) || i === 0x10 || i === 0x11 || (i >= 0x1a && i <= 0x1d) || i === 0x27 || i === 0x2a) { if (v > 127) return false; } else if (i >= 0x35 && i <= 0x3b && (v & 15) > 14) return false; else if ((i === 4 || i === 5) && (v & 7) > 6) return false; } return true; };
  const ext = (at) => (image[at] & 0x4f) === 0 && image[at + 1] <= 16 && image[at + 2] < 128 && image[at + 3] < 128 && image[at + 4] < 128 && image[at + 5] <= image[at + 6] && image[at + 6] < 128;
  for (let at = 0; at + FACTORY <= image.length; at++) {
    if (!good(at) || !ext(at + len) || same(image.subarray(at, at + PROG), image.subarray(at + PROG, at + 2 * PROG))) continue; // (an empty area goes fast)
    let n = 0; while (n < PROGS && good(at + n * PROG) && ext(at + len + n * EXT)) n++;
    if (n < PROGS) continue;
    const out = new Uint8Array(FACTORY), seen = new Set();
    for (let i = 0; i < PROGS; i++) { const p = image.subarray(at + i * PROG, at + (i + 1) * PROG); seen.add(String(p)); out.set(p, i * SOUND); out.set(image.subarray(at + len + i * EXT, at + len + (i + 1) * EXT), i * SOUND + PROG); }
    if (seen.size > PROGS / 2) return out;
  }
  return null;
}

// ------------------------------------------------------------------ the editor's copy, a state per open device
const states = new WeakMap();
export const KINDS = {
  progs: { size: SOUND, count: PROGS, word: 'program', name: (i) => `PROG* ${i + 1}`, init: initSound, tidy: tidySound },
  multis: { size: MULTI, count: MULTIS, word: 'multi', name: (i) => `MULT ${i + FIRST + 1}`, init: initMulti, tidy: tidyMulti },
  global: { size: GLOBAL, count: 1, word: 'global setting', name: () => 'Global', init: initGlobal, tidy: tidyGlobal },
};
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, waiting: null, edits: { progs: new Map(), multis: new Map(), global: new Map() } });
  return states.get(key);
}
const part = (m, kind, i) => m[kind].slice(i * KINDS[kind].size, (i + 1) * KINDS[kind].size);
export const itemAt = (s, kind, i) => s.edits[kind].get(i) ?? (s.copy ? part(s.copy, kind, i) : KINDS[kind].init());
export const known = (s, kind, i) => !!s.copy || s.edits[kind].has(i);
export const waitingOf = (s) => Object.entries(s.edits).flatMap(([kind, m]) => [...m.keys()].sort((a, b) => a - b).map((i) => ({ kind, i, name: KINDS[kind].name(i) })));
/** What was read becomes the copy; an edit that says the same is none. */
export function take(s, m) {
  s.copy = m; s.at = Date.now();
  for (const [kind, map] of Object.entries(s.edits)) for (const [i, b] of [...map]) if (same(b, part(m, kind, i))) map.delete(i);
}
export const put = (s, kind, i, d) => { s.edits[kind].set(i, Uint8Array.from(d.slice(0, KINDS[kind].size))); };
/** The copy with every edit put in; `edits` none left. */
export function flush(s) {
  for (const [kind, map] of Object.entries(s.edits)) { for (const [i, b] of map) s.copy[kind].set(b, i * KINDS[kind].size); map.clear(); }
  return s.copy;
}
