// The Cheetah MD16's memory and its one SysEx message, from its OS 2.06 (Mitsubishi M50734) and checked against it in an
// emulator (tools/cheetah/md16_board.mjs, tests/cheetah-md16-emu.test.js); docs/devices/cheetah-md16.md. No DOM.
//
// `F0 36 08 <bytes as two nibbles, low first> F7`: 7D, then the battery memory 00C8-00CF, 01BA-01FF, 0300-7FFF, then the
// sum of all that as two bytes, low first: 64166 bytes. The unit stores every byte as it arrives and compares the sum at
// the end, so a message that stops early has stored its first part: with the settings and pads it is under half a second.
//
// Memory, as the parsed form here has it:
//   head  78 bytes: 00C8-00CF and 01BA-01FF, the settings (cheetah-md16-params.js)
//   pads  640 bytes from 0300: 64 MIDI notes, then 96 pad setups of six bytes (pads 1-48, then 49A 49B 49C ... 64C)
//   aux   the auxiliary pads (7D80), there when bit 3 of 00C8 is set, or null
//   songs, patterns: 254 places each, null when empty; from 0580: song numbers, FF, a pointer each and one to the end, the
//   songs; then the same for the patterns. A new one goes last whatever its number is, so the lists are not in order.
export const SIZE = 32078, HEAD = 78, PADS = 640, NOTES = 64, SETUPS = 96, SETUP = 6, SOUND = 5, PLACES = 254, TICKS = 96;
export const TOP = 0x8000, HEAP = 0x0580, AUX = 0x7d80;
export const MAX_LENGTH = 0xffff, MIN_LENGTH = TICKS, MAX_NAME = 11, MAX_STEPS = 255;
export const LENGTH = 64166;
const END = 0xff;
/** Where an address of the unit is in the head. */
export const at = (a) => (a < 0x100 ? a - 0xc8 : a - 0x1ba + 8);
export const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((v, i) => v === b[i]));
const w = (d, i) => d[i] | d[i + 1] << 8;
const lo = (v) => v & 255, hi = (v) => (v >> 8) & 255;

// ------------------------------------------------------------------ messages
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x36 && raw[2] === 0x08 && raw[raw.length - 1] === 0xf7;
const byteAt = (raw, i) => (raw[3 + 2 * i] & 15) | (raw[4 + 2 * i] & 15) << 4;
export function isMemory(raw) {
  if (!isOwn(raw) || raw.length !== LENGTH || byteAt(raw, 0) !== 0x7d) return false;
  let sum = 0;
  for (let i = 0; i <= SIZE; i++) sum += byteAt(raw, i);
  return (sum & 0xffff) === (byteAt(raw, SIZE + 1) | byteAt(raw, SIZE + 2) << 8);
}
export const memoryOf = (raw) => Uint8Array.from({ length: SIZE }, (_, i) => byteAt(raw, i + 1));
const wrap = (list) => { const out = new Uint8Array(4 + 2 * list.length); out.set([0xf0, 0x36, 0x08]); list.forEach((v, i) => { out[3 + 2 * i] = v & 15; out[4 + 2 * i] = v >> 4; }); out[out.length - 1] = 0xf7; return out; };
export function memoryMessage(mem) {
  if (mem.length !== SIZE) throw new Error('MD16: not a whole memory');
  let sum = 0x7d;
  for (const v of mem) sum += v;
  return wrap([0x7d, ...mem, lo(sum), hi(sum)]);
}
/** The first `n` bytes only: stored as they come, the rest of the memory stays. */
export const firstPart = (mem, n) => wrap([0x7d, ...mem.subarray(0, n)]);
// What goes before it. Its receiver keeps up with MIDI only just, so nothing else may run on the unit: bytes get lost while
// a voice still sounds, or while the display shows the position (after playing). MIDI Stop ends both playing and every
// sound, a program change puts the display on SELECT PATT.; then it takes the memory as from its idle state. Both need
// their RX settings on; the message with only its first byte, which is stored nowhere, stops what plays in any case.
export const SILENCE = Uint8Array.from([0xfc]);
export const quiet = (channel, pattern) => [SILENCE, Uint8Array.from([0xc0 | channel, pattern < 127 ? pattern + 1 : 1])];
export const STOP = wrap([0x7d]);

// ------------------------------------------------------------------ patterns
// a word: where the sounds are, from here; 1DF-1E2 (the A and B steps); beats a bar - 1 and auto voice in bit 4; the stereo
// mix; the name, FF; a word of time and its hits (sound, volume and three switches), FF, ...; the length, FF; five bytes a
// sound, FF.
export function decodePattern(b) {
  const table = w(b, 0), p = { steps: Array.from(b.slice(2, 6)), flags: b[6], mix: b[7], name: '', hits: [], sounds: [], length: 0 };
  let i = 8;
  while (i < table && b[i] !== END) p.name += String.fromCharCode(b[i++]);
  i++;
  while (i + 1 < table) {
    const tick = w(b, i); i += 2;
    if (b[i] === END) p.length = tick;
    while (i < table && b[i] !== END) { p.hits.push({ tick, sound: b[i], value: b[i + 1] }); i += 2; }
    i++;
  }
  for (i = table; i < b.length && b[i] !== END; i += SOUND) p.sounds.push(Array.from(b.slice(i, i + SOUND)));
  if (!p.length) throw new Error('A pattern has no end');
  return p;
}
export const cleanName = (s) => String(s ?? '').replace(/[^\x20-\x7f]/g, '').slice(0, MAX_NAME).trimEnd();
const text = (s) => [...cleanName(s)].map((c) => c.charCodeAt(0));
/** The sounds nobody plays and those that are there twice are left out; hits at one time keep their order. */
export function encodePattern(p) {
  const length = Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, p.length)), sounds = [], keys = new Map();
  const place = (s) => { const k = s.join(); if (!keys.has(k)) { keys.set(k, sounds.length); sounds.push(s); } return keys.get(k); };
  const body = [];
  let tick = -1;
  for (const h of p.hits.filter((x) => x.tick >= 0 && x.tick < length && p.sounds[x.sound]).sort((a, b) => a.tick - b.tick)) {
    if (h.tick !== tick) { if (tick >= 0) body.push(END); tick = h.tick; body.push(lo(tick), hi(tick)); }
    const n = place(p.sounds[h.sound]);
    if (n >= END) throw new Error('Too many different sounds in one pattern (255 at most).');
    body.push(n, h.value);
  }
  if (tick >= 0) body.push(END);
  const front = [...p.steps, p.flags, p.mix, ...text(p.name), END, ...body, lo(length), hi(length), END];
  return Uint8Array.from([lo(front.length + 2), hi(front.length + 2), ...front, ...sounds.flat(), END]);
}

// ------------------------------------------------------------------ songs
// the name, FF; pattern and repeats - 1, ..., FF; the start tempo (FF: none, nothing follows); tempo changes of four bytes
// (the tempo, where in quarters of a beat as a word, how fast it gets there), FF.
export function decodeSong(b) {
  const s = { name: '', steps: [], tempo: 0, changes: [] };
  let i = 0;
  while (i < b.length && b[i] !== END) s.name += String.fromCharCode(b[i++]);
  for (i++; i < b.length && b[i] !== END; i += 2) s.steps.push({ pattern: b[i], repeats: b[i + 1] + 1 });
  i++;
  if (i < b.length && b[i] !== END) { s.tempo = b[i]; for (i++; i + 3 < b.length && b[i] !== END; i += 4) s.changes.push({ tempo: b[i], at: w(b, i + 1), rate: b[i + 3] }); }
  return s;
}
export const encodeSong = (s) => Uint8Array.from([...text(s.name), END, ...s.steps.flatMap((x) => [x.pattern, x.repeats - 1]), END,
  ...(s.tempo ? [s.tempo, ...[...s.changes].sort((a, b) => a.at - b.at).flatMap((c) => [c.tempo, lo(c.at), hi(c.at), c.rate])] : []), END]);

// ------------------------------------------------------------------ the whole memory
const from = (a) => a - 0x300 + HEAD; // 0300-7FFF in the message's memory
export const hasAux = (head) => !!(head[at(0xc8)] & 8);
export function parseMemory(mem) {
  if (mem?.length !== SIZE) throw new Error('Not a whole MD16 memory');
  const m = { head: mem.slice(0, HEAD), pads: mem.slice(HEAD, HEAD + PADS), aux: null, songs: Array(PLACES).fill(null), patterns: Array(PLACES).fill(null) };
  if (hasAux(m.head)) m.aux = mem.slice(from(AUX), from(AUX) + PADS);
  const top = m.aux ? AUX : TOP;
  const list = (a, into, decode) => {
    const ids = [];
    for (; mem[from(a)] !== END; a++) { if (a >= top || ids.length > PLACES) throw new Error('This memory is damaged: its list of songs or patterns has no end.'); ids.push(mem[from(a)]); }
    a++;
    const ptr = (i) => w(mem, from(a + 2 * i));
    if (ptr(0) !== a + 2 * (ids.length + 1)) throw new Error('This memory is damaged: a list does not start where it should.');
    ids.forEach((id, i) => {
      if (id >= PLACES || ptr(i + 1) <= ptr(i) || ptr(i + 1) > top) throw new Error('This memory is damaged: a song or pattern has a wrong place.');
      into[id] = mem.slice(from(ptr(i)), from(ptr(i + 1)));
      decode(into[id]);
    });
    return ptr(ids.length);
  };
  const next = list(HEAP, m.songs, decodeSong);
  if (w(m.head, at(0x1bc)) !== next) throw new Error('This memory is damaged: the patterns are not where it says.');
  list(next, m.patterns, decodePattern);
  return m;
}
const used = (list) => list.reduce((n, b) => n + (b ? b.length + 3 : 0), 3);
/** What the unit can still take, in bytes (below 0: too much). */
export const freeBytes = (m) => (m.aux ? AUX : TOP) - HEAP - used(m.songs) - used(m.patterns);
export function buildMemory(m) {
  const free = freeBytes(m);
  if (free < 0) throw new Error(`Too much for the memory: ${-free} bytes over. Clear or shorten patterns or songs.`);
  const mem = new Uint8Array(SIZE);
  mem.set(m.head); mem.set(m.pads, HEAD);
  const list = (a, items) => {
    const ids = items.flatMap((b, i) => (b ? [i] : []));
    let p = a + ids.length + 1 + 2 * (ids.length + 1), q = from(a);
    for (const i of ids) mem[q++] = i;
    mem[q++] = END;
    for (const i of ids) { mem[q++] = lo(p); mem[q++] = hi(p); mem.set(items[i], from(p)); p += items[i].length; }
    mem[q++] = lo(p); mem[q] = hi(p);
    return p;
  };
  const next = list(HEAP, m.songs), end = list(next, m.patterns);
  if (m.aux) mem.set(m.aux, from(AUX));
  mem[at(0xc8)] = (mem[at(0xc8)] & ~8) | (m.aux ? 8 : 0);
  const room = (m.aux ? AUX : TOP) - end;
  mem.set([lo(room), hi(room), lo(next), hi(next)], at(0x1ba));
  return mem;
}

// ------------------------------------------------------------------ pads
/** The setups of pad 1-64 (0-63 here): one, or the three of level 4. */
export const setupsOf = (pad) => (pad < 48 ? [pad] : [0, 1, 2].map((k) => 48 + 3 * (pad - 48) + k));
export const setupOf = (pads, n) => Array.from(pads.slice(NOTES + SETUP * n, NOTES + SETUP * (n + 1)));
/** What a hit of a setup puts into a pattern: the setup without its first byte. */
export const soundOf = (pads, n) => setupOf(pads, n).slice(1);
export const NO_SAMPLE = 0xfe;
export const setupName = (n) => (n < 48 ? `PAD ${n + 1}` : `PAD ${49 + Math.floor((n - 48) / 3)}${'ABC'[n % 3]}`);
