// A stand-in for the unit at the other end of the MidiDisk cable: it does what an SP-12's "Cassette/Disk" functions
// 30-39 (and the SP-1200 ROM's two loads) put on MIDI, in the same order, and takes the drive's answers. For the demo
// and for tests that must run without the units' programs; tools/emu/mididisk/check_mididisk.mjs compares what it
// sends with the SP-12's own program, message for message. Its data is made up here: nothing of E-mu's is in this file.
//
//   const unit = new StandInUnit({ send });     send(bytes): one message of the unit, as it is on the cable
//   unit.press('save-sounds')                    'format' | 'save-sequences' | 'save-sounds' | 'load-sequences' |
//   unit.receive(bytes)                          'load-sounds' | 'verify-sequences' | 'verify-sounds' | 'catalog' |
//   unit.result                                  'load-segment' (number) | 'load-sound' (number)
//
// The numbers of a block request are plain bytes (emu-mididisk.js): browserPasses() gives what of a message a browser
// hands to a page, so that a test or the demo loses the same requests as the real connection.

import { BLOCK, PACKED, BATCH, CMD, SEQUENCES, SOUNDS, frame, isFrame, packBlock, unpackBlock, describeDisk, jumps, soundBlocks } from './emu-mididisk.js';

/** The unit's display texts for the end of a function, by its result number. */
export const RESULTS = ['Complete', 'Aborted', 'Data Read Error', 'Wrong File Type', 'NotEnough Memory', 'Non-existant', 'Write Protected', 'Disk Error #', 'NoDisk Connected', 'Drive Not Ready', 'SoftwareError'];
const OK = 0, ABORTED = 1, READ_ERROR = 2, WRONG_TYPE = 3, NONE = 5, PROTECTED = 6, NO_DRIVE = 8, NOT_READY = 9;

const LENGTH = (s) => (s >= 0xf0 ? [0, 2, 3, 2, 0, 0, 1, 0][s & 7] : (s & 0xe0) === 0xc0 ? 2 : 3);
/**
 * The messages a browser hands to a page for these bytes of a MIDI cable: a status byte inside a SysEx message drops
 * that message; a channel or system message arrives when it has all its bytes; real-time bytes arrive by themselves.
 */
export function browserPasses(bytes) {
  const out = [];
  let cur = null;
  for (const b of bytes) {
    if (b >= 0xf8) { out.push(Uint8Array.of(b)); continue; }
    if (b < 0x80) {
      if (!cur) continue;
      cur.push(b);
      if (cur[0] !== 0xf0 && cur.length === LENGTH(cur[0])) { out.push(Uint8Array.from(cur)); cur = null; }
      continue;
    }
    if (cur && cur[0] === 0xf0 && b === 0xf7) { cur.push(b); out.push(Uint8Array.from(cur)); cur = null; continue; }
    cur = null;
    if (b === 0xf0) cur = [b]; else if (LENGTH(b) === 1) out.push(Uint8Array.of(b)); else if (LENGTH(b) > 1) cur = [b];
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ made-up files
const put16 = (b, at, v) => { b[at] = v & 0xff; b[at + 1] = (v >> 8) & 0xff; };
const SEQ_BASE = 0x6f04, SEQ_DATA = 0x7194;
/**
 * A sequence file: segments [{number 0-99, bytes, at?}] (at: the unit's memory address, 7194h or more; else one after
 * the other). The bytes of a segment are not checked: for the stand-in only.
 */
export function makeSequences(segments = [], { turbo = true } = {}) {
  const mem = new Uint8Array(0x10000 - SEQ_BASE);
  let end = SEQ_DATA;
  for (const s of segments) {
    const at = s.at ?? end;
    mem.set(s.bytes, at - SEQ_BASE);
    put16(mem, 2 * s.number, at);
    end = Math.max(end, at + s.bytes.length);
  }
  const top = turbo ? 0xffff : 0x9fff, size = 7 + end - SEQ_BASE;
  const out = new Uint8Array(Math.ceil(size / BLOCK) * BLOCK);
  out[0] = SEQUENCES; put16(out, 1, top); put16(out, 3, end); put16(out, 5, top);
  out.set(mem.subarray(0, end - SEQ_BASE), 7);
  return out;
}
/**
 * A sound file: sounds [{number 0-31, samples: 12-bit values, part: 0 | 1}] (part 1: the second half of a Turbo's
 * sound memory). Two samples take three bytes.
 */
export function makeSounds(sounds = [], { turbo = true } = {}) {
  const parts = [[], []];
  const head = new Uint8Array(4 * BLOCK);
  head[0] = SOUNDS; head[0x8e] = 0x1f;
  // every sound without samples as the unit keeps an empty one (this stand-in has no sounds of its own)
  for (let n = 0; n < 32; n++) { const set = 0x8f + 10 * n; head[set] = n | 6; head[set + 1] = 0x80; put16(head, set + 4, ~2); put16(head, set + 8, ~2); }
  for (const s of sounds) {
    const part = s.part ? 1 : 0, start = parts[part].length, n = s.samples.length;
    for (const v of s.samples) parts[part].push(v & 0xfff);
    put16(head, 1 + 4 * s.number, start); put16(head, 3 + 4 * s.number, n);
    // the sound's settings as the unit keeps them (emu-mididisk-wav.js): channel, tuning in the middle, the memory bank,
    // where it plays from, NOT (samples it plays: all but the last 10), no loop
    const set = 0x8f + 10 * s.number;
    head[set] = s.number | 6; head[set + 1] = 0x80 | (part ? 6 : 7);
    put16(head, set + 2, start); put16(head, set + 4, ~Math.max(0, n - 10)); put16(head, set + 6, 0); put16(head, set + 8, ~2);
  }
  put16(head, 0x8b, parts[0].length); put16(head, 0x89, parts[1].length);
  put16(head, 0x30f, turbo ? 0xffff : 0x9fff); // the top of the unit's memory: the last thing of its settings blocks
  const pack = (list) => {
    const out = new Uint8Array(soundBlocks(list.length) * BLOCK);
    for (let i = 0; i < list.length; i += 2) {
      const a = list[i], b = list[i + 1] ?? 0, at = (i >> 1) * 3;
      out[at] = a >> 4; out[at + 1] = b >> 4; out[at + 2] = ((b & 15) << 4) | (a & 15);
    }
    return out;
  };
  const a = pack(parts[0]), b = pack(parts[1]);
  const out = new Uint8Array(head.length + a.length + b.length);
  out.set(head); out.set(a, head.length); out.set(b, head.length + a.length);
  return out;
}
/** Made-up content for the demo's unit: three short segments and two sounds. */
export function demoMemory() {
  const tone = (n, every) => Array.from({ length: n }, (_, i) => Math.round(2048 + 1800 * Math.sin((i * 2 * Math.PI) / every) * (1 - i / n)));
  return {
    sequences: makeSequences([{ number: 1, bytes: [0, 0, 1] }, { number: 2, bytes: [0, 0, 0, 0, 1] }, { number: 10, bytes: [0, 1] }]),
    sounds: makeSounds([{ number: 24, samples: tone(6000, 40) }, { number: 25, samples: tone(9000, 90) }]),
  };
}

// ------------------------------------------------------------------------------------------------ the unit
const FUNCTIONS = {
  format: { model: ['sp12'], label: 'Format (30)' },
  'save-sequences': { model: ['sp12'], label: 'Save sequences (31)' },
  'save-sounds': { model: ['sp12'], label: 'Save sounds (32)' },
  'load-sequences': { model: ['sp12', 'sp1200'], label: 'Load sequences (33)' },
  'load-segment': { model: ['sp12'], label: 'Load one segment (34)', arg: 'segment' },
  'load-sounds': { model: ['sp12', 'sp1200'], label: 'Load sounds (35)' },
  'load-sound': { model: ['sp12'], label: 'Load one sound (36)', arg: 'sound' },
  'verify-sequences': { model: ['sp12'], label: 'Verify sequences (37)' },
  'verify-sounds': { model: ['sp12'], label: 'Verify sounds (38)' },
  catalog: { model: ['sp12'], label: 'Catalog (39)' },
};
/** The functions a model has: [{key, label, arg}]. */
export const functionsOf = (model) => Object.entries(FUNCTIONS).filter(([, f]) => f.model.includes(model)).map(([key, f]) => ({ key, label: f.label, arg: f.arg || null }));

export class StandInUnit {
  constructor({ send, model = 'sp12', memory } = {}) {
    this.send = send || (() => {});
    this.model = model;
    this.memory = memory || { sequences: makeSequences(), sounds: makeSounds() };
    this.run = null; this.wait = null; this.result = ''; this.busy = false;
    this.loaded = null; // what the last load took: {kind, number?, at, bytes}
    this.wire = []; // every request it sent, as the cable has it
    this.onEnd = null;
  }
  out(...body) { const m = frame(...body); this.wire.push(m); this.send(m); }
  /** Start a function, as its keys and ENTER do. False when it does not have it, or is at work. */
  press(fn, arg) {
    if (this.busy || !FUNCTIONS[fn]?.model.includes(this.model)) return false;
    this.busy = true; this.result = ''; this.loaded = null; this.okText = fn.startsWith('verify') ? 'Verify OK' : '';
    this.run = this.script(fn, arg);
    this.step(undefined);
    return true;
  }
  /** NO on the panel: it ends a wait. */
  no() { if (!this.busy) return; this.out(CMD.STOP); this.end(ABORTED); }
  end(code) { this.busy = false; this.run = null; this.wait = null; this.code = code; this.result = code === OK && this.okText ? this.okText : RESULTS[code]; this.onEnd?.(code); }
  step(value) {
    const r = this.run.next(value);
    if (r.done) { if (this.busy) this.end(r.value ?? OK); } else this.wait = r.value;
  }
  /** A message from the drive. The unit takes the byte after F0 18 01 and, for a block, the 293 that follow. */
  receive(m) {
    if (!this.busy || !this.wait || !isFrame(m)) return;
    this.wait = null;
    this.step(m);
  }

  *status(writes) {
    this.out(CMD.STATUS);
    const s = (yield 'status')[3];
    if ((s & 0xbc) || !(s & 0x40)) { this.out(CMD.STOP); return NO_DRIVE; }
    if (!(s & 1)) { this.out(CMD.STOP); return NOT_READY; }
    if (writes && (s & 2)) { this.out(CMD.STOP); return PROTECTED; }
    return OK;
  }
  /** Read `count` blocks from block `at`: requests of 24 at most; each block after its own "ready". */
  *read(at, count, into) {
    while (count > 0) {
      const n = Math.min(BATCH, count);
      this.out(CMD.READ, at >> 8, at & 0xff, n);
      if ((yield 'done')[3] !== CMD.DONE) { this.out(CMD.STOP); return READ_ERROR; }
      for (let i = 0; i < n; i++) {
        this.out(CMD.READY);
        const m = yield 'block';
        into.push(m.length >= 5 + PACKED ? unpackBlock(m, 4) : new Uint8Array(BLOCK));
      }
      at += n; count -= n;
    }
    return OK;
  }
  /** Write blocks from block `at`: 24 at most in a message, then their place (the block after the last one). */
  *write(bytes, at, count) {
    while (count > 0) {
      const n = Math.min(BATCH, count), body = [];
      for (let i = 0; i < n; i++) body.push(...packBlock(bytes, (at + i) * BLOCK));
      this.out(CMD.DATA, ...body);
      at += n; count -= n;
      this.out(CMD.WRITE, at >> 8, at & 0xff, n);
      if ((yield 'done')[3] !== CMD.DONE) { this.out(CMD.STOP); return READ_ERROR; }
    }
    return OK;
  }
  *script(fn, arg) {
    const kind = fn.endsWith('sequences') || fn === 'load-segment' ? 'sequences' : 'sounds';
    const type = kind === 'sequences' ? SEQUENCES : SOUNDS;
    let r = yield* this.status(fn === 'format' || fn.startsWith('save'));
    if (r) return r;
    if (fn === 'format') {
      this.out(CMD.FORMAT);
      if ((yield 'done')[3] !== CMD.DONE) { this.out(CMD.STOP); return READ_ERROR; }
      this.out(CMD.STOP);
      return OK;
    }
    if (fn.startsWith('save')) {
      const file = this.memory[kind], blocks = file.length / BLOCK;
      const head = kind === 'sounds' ? 4 : blocks; // the sound settings go first, in a call of their own
      if ((r = yield* this.write(file, 0, head))) return r;
      if (blocks > head && (r = yield* this.write(file, head, blocks - head))) return r;
      this.out(CMD.STOP);
      return OK;
    }
    const got = [];
    if ((r = yield* this.read(0, 1, got))) return r;
    if (fn === 'catalog') { this.out(CMD.STOP); this.loaded = { kind: got[0][0] === SEQUENCES ? 'sequences' : 'sounds', at: 0, bytes: got[0] }; return OK; }
    if (got[0][0] !== type) { this.out(CMD.STOP); return WRONG_TYPE; }
    const join = () => { const b = new Uint8Array(got.length * BLOCK); got.forEach((x, i) => b.set(x, i * BLOCK)); return b; };
    if (fn === 'load-segment') {
      const j = jumps(got[0]).find((x) => x.item.number === arg);
      if (!j) { this.out(CMD.STOP); return NONE; }
      const data = [];
      if ((r = yield* this.read(j.block, j.count, data))) return r;
      this.out(CMD.STOP);
      this.loaded = { kind: 'segment', number: arg, at: j.block, bytes: Uint8Array.from(data.flatMap((x) => [...x])) };
      return OK;
    }
    if (fn === 'load-sound') {
      if ((r = yield* this.read(1, 3, got))) return r;
      const j = jumps(join()).find((x) => x.item.number === arg);
      if (!j) return NONE; // (the unit sends no "end of the work" here)
      const data = [];
      if ((r = yield* this.read(j.block, j.count, data))) return r;
      this.out(CMD.STOP);
      this.loaded = { kind: 'sound', number: arg, at: j.block, bytes: Uint8Array.from(data.flatMap((x) => [...x])) };
      return OK;
    }
    // the whole file: sounds read their three other settings blocks one by one, then the samples in one call
    if (kind === 'sounds') { for (let i = 1; i < 4; i++) if ((r = yield* this.read(i, 1, got))) return r; }
    const need = describeDisk(kind === 'sounds' ? join() : got[0]).need;
    if (need > got.length) { if ((r = yield* this.read(got.length, need - got.length, got))) return r; this.out(CMD.STOP); } else if (kind === 'sequences') this.out(CMD.STOP);
    const file = join();
    if (fn.startsWith('verify')) {
      const own = this.memory[kind];
      return own.length !== file.length || own.some((v, i) => v !== file[i]) ? READ_ERROR : OK;
    }
    this.memory[kind] = file;
    this.loaded = { kind, at: 0, bytes: file };
    return OK;
  }
}

/**
 * The demo's unit (def.simulate): the stand-in behind a browser's MIDI rules. handle(bytes) takes what the app sends
 * and gives what arrives back; press(fn, arg) starts a function and gives the unit's first messages.
 */
export function simulate(model) {
  let sent = [];
  const unit = new StandInUnit({ model, memory: demoMemory(), send: (m) => sent.push(m) });
  const take = () => { const raw = sent; sent = []; return raw.flatMap((m) => browserPasses(m)).filter((m) => m[0] === 0xf0); };
  return {
    unit,
    press(fn, arg) { return unit.press(fn, arg) ? take() : null; },
    no() { unit.no(); return take(); },
    handle(bytes) {
      if (bytes[0] === 0xf0 && bytes[1] === 0x7e) return []; // it knows no identity request
      unit.receive(bytes);
      return take();
    },
  };
}
