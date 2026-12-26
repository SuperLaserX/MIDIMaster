// Roland TD-20 and TD-12: the notes of the 100 user patterns (bulk object 75: the unit's pattern memory at 650000h, as it is in its RAM) and the groove model.
//
// The memory: 512 blocks of 256 bytes, then a record of each block, then the files. Pointers are the unit's own addresses.
//   0       block k at k * 100h: 42 events of 6 bytes
//   20000h  block record, 12 bytes: +0 block before, +4 block after (0 none), +8 u16 events in it, +Ah u16 sum of their delta times
//   21800h  160 files, 16 bytes: +0 u16 size of a record (6; the files 103-107: 4), +4 first block, +Ch flags; file 0: +4 first free block
//           files 1-100: the user patterns; 101-107: the unit's own, left as they are
//   22200h  open files: only while it runs, made again by the unit after a dump
// An event: [ticks to the next event, note, part, velocity, gate high, gate low]; 192 ticks a quarter note; the sum of all ticks is the pattern's length.
// Instead of the note: 80h a rest, E6h a control change [.., 0, number, value], EBh pitch bend [.., FFh, low, high], others the unit's own.
// Notes of the part DRUM are the sounds of the kit (TD-20: 0-34, TD-12: 0-28). The model has the note numbers the unit gives them by default, so MIDI files fit.
// The TD-30 has the same library with more blocks and with its numbers the other way round (big-endian): `memory` says so (roland-td30-files.js).
// Proven with the units' own OS and the same sequence library in the TD-8 (tests/roland-td20-emu.test.js); docs/devices/roland-td20.md.

/** The memory of the TD-20 and TD-12. */
const TD20 = { SIZE: 0x22d68, BASE: 0x650000, BLOCKS: 512, LINKS: 0x20000, FILES: 0x21800, OPEN: 0x22200, OPENS: 170, big: false };
export function tdPattern({ put16, u16, PARTS, HEADER_SIZE, SOUNDS, NOTES, nameOf, upTo }, memory = TD20) {
  const { SIZE, BASE, BLOCKS, LINKS, FILES, OPEN, OPENS, big } = memory, PPQ = 192, PER_BLOCK = 42, EVENT = 6;
  /** Blocks the unit keeps for its own recording. */
  const SPARE = 6;
  const u32 = big ? (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0 : (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
  const put32 = big ? (d, o, v) => { d[o] = v >>> 24; d[o + 1] = (v >>> 16) & 255; d[o + 2] = (v >>> 8) & 255; d[o + 3] = v & 255; } : (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >>> 8) & 255; d[o + 2] = (v >>> 16) & 255; d[o + 3] = v >>> 24; };
  const linkAt = (k) => LINKS + 12 * k, fileAt = (f) => FILES + 16 * f, pointer = (k) => (k < 0 ? 0 : BASE + linkAt(k));
  /** Number of the block a pointer names, -1 for none. */
  function blockOf(p) {
    if (!p) return -1;
    const k = (p - BASE - LINKS) / 12;
    if (!Number.isInteger(k) || k < 0 || k >= BLOCKS) throw new Error('The pattern memory is damaged: a link leads nowhere.');
    return k;
  }
  function chainOf(d, f) {
    const out = [], seen = new Set();
    for (let k = blockOf(u32(d, fileAt(f) + 4)); k >= 0; k = blockOf(u32(d, linkAt(k) + 4))) {
      if (seen.has(k)) throw new Error('The pattern memory is damaged: a file has no end.');
      seen.add(k); out.push(k);
    }
    return out;
  }
  const freeBlocks = (d) => chainOf(d, 0).length;
  /** The events of a file, one after the other. */
  function readFile(d, f) {
    const out = [];
    if (u16(d, fileAt(f))) for (const k of chainOf(d, f)) { const n = u16(d, linkAt(k) + 8); if (n > PER_BLOCK) throw new Error('The pattern memory is damaged: a block is too full.'); out.push(...d.subarray(k * 256, k * 256 + n * EVENT)); }
    return Uint8Array.from(out);
  }
  /** The files of the 100 patterns with other events: { index 0-99: bytes }. The other files keep their blocks. */
  function writeFiles(from, files) {
    const d = Uint8Array.from(from), list = Object.entries(files);
    let head = blockOf(u32(d, fileAt(0) + 4)), free = freeBlocks(d);
    const link = (k, prev, next) => { if (k >= 0) { if (prev !== null) put32(d, linkAt(k), pointer(prev)); if (next !== null) put32(d, linkAt(k) + 4, pointer(next)); } };
    for (const [i] of list) for (const k of u16(d, fileAt(+i + 1)) ? chainOf(d, +i + 1) : []) { d.fill(0, linkAt(k), linkAt(k) + 12); link(k, -1, head); link(head, k, null); head = k; free++; }
    const need = list.reduce((a, [, b]) => a + Math.ceil(b.length / EVENT / PER_BLOCK), 0);
    if (need > free - SPARE) throw new Error(`Too many notes for the pattern memory: ${need - (free - SPARE)} blocks of ${PER_BLOCK} events too many. Shorten or clear a pattern.`);
    for (const [i, b] of list) {
      const at = fileAt(+i + 1);
      put16(d, at, EVENT); put32(d, at + 4, 0); d[at + 12] = 2;
      for (let o = 0, prev = -1; o < b.length; o += PER_BLOCK * EVENT) {
        const k = head, part = b.subarray(o, o + PER_BLOCK * EVENT), n = part.length / EVENT;
        head = blockOf(u32(d, linkAt(k) + 4)); link(head, -1, null);
        d.set(part, k * 256); link(k, prev, -1); put16(d, linkAt(k) + 8, n);
        put16(d, linkAt(k) + 10, upTo(n).reduce((a, e) => a + part[e * EVENT], 0));
        if (prev < 0) put32(d, at + 4, pointer(k)); else link(prev, null, k);
        prev = k;
      }
    }
    put32(d, fileAt(0) + 4, pointer(head));
    // the free blocks from the highest to the lowest, as the unit links them after a dump
    const left = chainOf(d, 0).sort((x, y) => y - x);
    left.forEach((k, i) => link(k, left[i - 1] ?? -1, left[i + 1] ?? -1));
    put32(d, fileAt(0) + 4, pointer(left[0] ?? -1));
    return d;
  }
  /** A memory without patterns, as the unit makes it at its first start. */
  function emptyMemory() {
    const d = new Uint8Array(SIZE);
    for (let k = 0; k < BLOCKS; k++) { put32(d, linkAt(k), pointer(k === BLOCKS - 1 ? -1 : k + 1)); put32(d, linkAt(k) + 4, pointer(k - 1)); }
    put32(d, fileAt(0) + 4, pointer(BLOCKS - 1));
    for (let f = 1; f <= 107; f++) { put16(d, fileAt(f), f > 102 ? 4 : EVENT); d[fileAt(f) + 12] = 2; }
    for (let i = 0; i < OPENS; i++) { const at = OPEN + 16 * i; put32(d, at + 8, i ? BASE + at - 16 : 0); put32(d, at + 12, i < OPENS - 1 ? BASE + at + 16 : 0); }
    return d;
  }

  // ---------------------------------------------------------------- the model
  const PART_KEYS = ['melody', 'bass', 'back1', 'back2', 'perc', 'drum'];
  const DRUM = 5, CHANNELS = [0, 1, 2, 3, 10, 9];
  /** The sounds of a kit as a pattern plays them, and the note number each has in the model. */
  const DRUMS = [...SOUNDS, 'HH CLOSED BOW', 'HH CLOSED EDGE', 'HH PEDAL', 'BRUSH', 'X-STICK'];
  const DRUM_NOTES = [...NOTES, 42, 22, 44, 23, 37];
  /** The parts, the drums first. */
  const parts = (channels = CHANNELS, set = 0) => [5, 4, 0, 1, 2, 3].map((i) => ({ key: PART_KEYS[i], label: PARTS[i], kind: i < 4 ? 'melodic' : 'drum', channel: channels[i], ...(i === 4 ? { kit: `set${set}` } : i === DRUM ? { kit: 'kit' } : {}) }));
  const barOf = (beats, unit) => (768 * beats) >> unit;
  /** What the pads and the pedal send beside notes, under the numbers a pattern keeps them with (the setup has their numbers on MIDI). */
  const PAD_CC = [['pedal', 4, 'Hi-hat pedal', 0x31d], ['snare', 16, 'Snare position', 0x31a], ['ride', 17, 'Ride position', 0x31b], ['toms', 18, 'Toms position', 0x31c]];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

  function toModel(head, file, channels) {
    const beats = head[0x10] || 4, unit = head[0x11], events = [];
    let tick = 0;
    for (let o = 0; o < file.length; o += EVENT) {
      const [dt, k, p, v, a, b] = file.subarray(o, o + EVENT), part = PART_KEYS[p] ?? PART_KEYS[DRUM];
      if (k < 128 && p < 6 && v && v < 128 && (p !== DRUM || k < DRUMS.length)) events.push({ part, tick, note: p === DRUM ? DRUM_NOTES[k] : k, vel: v, gate: (a << 8) | b });
      else if (k === 0xe6 && p < 6 && !v && a < 128) events.push({ part, tick, ctl: (p === DRUM && PAD_CC.find((c) => c[1] === a)?.[0]) || a, value: b });
      else if (k === 0xeb && p < 6 && v === 255) events.push({ part, tick, ctl: 'bend', value: a | (b << 7) });
      else if (k !== 0x80) events.push({ part, tick, ctl: 'other', value: k, raw: [k, p, v, a, b] });
      tick += dt;
    }
    return { name: nameOf(head), ppq: PPQ, length: Math.max(1, u16(head, 12)) * barOf(beats, unit), timeSig: [beats, 1 << unit], tempo: u16(head, 14), parts: parts(channels, head[0x70]), events };
  }
  /** Events of the model as the unit has them, filled with rests up to the length. */
  function toFile(p) {
    const list = p.events.filter((e) => e.tick < p.length).map((e, i) => [e, i]).sort((x, y) => x[0].tick - y[0].tick || x[1] - y[1]).map(([e]) => e), out = [];
    if (!list.length) return new Uint8Array(0);
    const rest = (n) => { for (; n > 0; n -= 255) out.push(Math.min(n, 255), 0x80, 0x14, 0, 0, 0); };
    rest(list[0].tick);
    list.forEach((e, i) => {
      const gap = (list[i + 1]?.tick ?? p.length) - e.tick, n = PART_KEYS.indexOf(e.part);
      let body;
      if (e.raw) body = e.raw;
      else if (e.ctl === 'bend') body = [0xeb, n, 255, clamp(e.value, 0, 16383) & 127, clamp(e.value, 0, 16383) >> 7];
      else if (e.ctl !== undefined) body = [0xe6, n, 0, PAD_CC.find((c) => c[0] === e.ctl)?.[1] ?? e.ctl & 127, clamp(e.value, 0, 127)];
      else {
        const note = n === DRUM ? DRUM_NOTES.indexOf(e.note) : e.note, gate = clamp(e.gate ?? 1, 0, 65535);
        if (note < 0) throw new Error(`The part DRUM has no sound for note ${e.note}.`);
        body = [note, n, clamp(e.vel ?? 100, 1, 127), gate >> 8, gate & 255];
      }
      out.push(Math.min(gap, 255), ...body); rest(gap - 255);
    });
    return Uint8Array.from(out);
  }
  /** The settings of a pattern with what the model holds of them; file: its events. */
  function toHead(head, p, file) {
    const d = Uint8Array.from(head), unit = Math.log2(p.timeSig[1]), bar = barOf(p.timeSig[0], unit);
    put16(d, 12, Math.max(1, Math.ceil(p.length / bar))); put16(d, 14, clamp(p.tempo, 20, 260)); d[0x10] = p.timeSig[0]; d[0x11] = unit;
    put32(d, 0x20, file.length ? ticksOf(file) : 0); put32(d, 0x24, file.length);
    return d;
  }
  const ticksOf = (file) => { let t = 0; for (let o = 0; o < file.length; o += EVENT) t += file[o]; return t; };
  /** A pattern whose settings changed (length, beats): its events cut or filled to fit. -> { head, file } */
  function fit(head, file) {
    const p = toModel(head, file), f = ticksOf(file) === p.length ? file : toFile(p);
    return { head: toHead(head, p, f), file: f };
  }
  const headOf = (heads, i) => heads.slice(i * HEADER_SIZE, (i + 1) * HEADER_SIZE);
  return {
    PPQ, SPARE, freeBlocks, readFile, writeFiles, emptyMemory, PART_KEYS, DRUMS, DRUM_NOTES, parts, barOf, PAD_CC, toModel,
    toFile, toHead, ticksOf, fit, headOf, SIZE, BASE, BLOCKS, PER_BLOCK, EVENT,
  };
}
