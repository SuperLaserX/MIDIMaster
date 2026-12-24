// The app as E-mu's MidiDisk: the disk drive that an SP-12 (Turbo) and an SP-1200 work over MIDI. The unit is the
// master. Its messages are `F0 18 01 cmd ... F7`; the drive answers in the same frame. Read from the units' own
// programs (SP-12 OS 2.6: 0685h-0892h; SP-1200 ROM: 0D20h-0E72h) and run against them: docs/devices/emu-mididisk.md.
//
//   unit -> drive   00            status?            drive -> unit   one byte: 40h drive there, 01h disk ready, 02h protected
//                   01            end of the work    (no answer)
//                   02            format             20h when done
//                   06 <n x 293>  n blocks (1-24), each 256 bytes as 293 of 7 bits, then
//                   03 hi lo n    "write them": hi lo = the block after the last one      20h
//                   04 hi lo n    read n blocks (1-24) from block hi lo                   20h, then for each
//                   05            ready for a block                                       06 <293>
//
// hi and lo are plain bytes: lo is 80h or more for half of all block numbers. A browser does not pass such a message
// (a status byte inside a SysEx message: it drops the message), and other MIDI software does what it likes with it. So
// the drive uses a block number when it arrives whole, and works without it when it does not:
//   - writing: the blocks come before their number, and a unit writes a file from block 0 upward, so the place is
//     known and "done" goes out as soon as the blocks are in;
//   - reading in order: a request that did not arrive leaves the unit waiting for "done" (it waits without end). After
//     a short silence (`quiet`) the drive sends it and goes on with the next block. A request for a block whose
//     number is below 80h always arrives, so the drive only does this where the next block's number cannot;
//   - reading one sound or one segment (SP-12 functions 36 and 34): the unit jumps to its blocks. When that request
//     is lost, the drive works out which sounds or segments it can be for: one place: it goes on; more: it asks
//     (the `ask` event). A later request that does arrive shows whether the answer was right (`counts.wrong`).
// The unit reads its MIDI input through a buffer and in order, so a "done" that is early is still taken, and one that
// comes when it waits for nothing (back in its main loop) is ignored there.
//
// The stored disk is changed only when a whole file has arrived and the unit has ended the work (01); a transfer that
// stops halfway leaves it as it was. Format clears the stored disk only after the app's question (`ask`); until then,
// and after a No, the unit gets no "done". This module sends no 02 and no 03 / 06 to a unit by itself: it only answers.
//
// No DOM here: the page is emu-mididisk-page.js. Nothing of E-mu's is in this file.

export const BLOCK = 256;
export const PACKED = 293; // 256 bytes as 7-bit bytes, most significant bit first: 2048 bits / 7, rounded up
export const BATCH = 24; // the most blocks of one request
export const CMD = { STATUS: 0x00, STOP: 0x01, FORMAT: 0x02, WRITE: 0x03, READ: 0x04, READY: 0x05, DATA: 0x06, DONE: 0x20 };
/** A refusal: any first byte but 20h ends the unit's wait with its "Data Read Error". */
export const REFUSED = 0x7f;
export const SEQUENCES = 0x17, SOUNDS = 0x18;

export const frame = (...body) => Uint8Array.from([0xf0, 0x18, 0x01, ...body, 0xf7]);
export const isFrame = (m) => !!m && m.length >= 5 && m[0] === 0xf0 && m[1] === 0x18 && m[2] === 0x01 && m[m.length - 1] === 0xf7;
/** True when every byte between F0 and F7 is a MIDI data byte: only such a message arrives whole through an interface. */
export const isClean = (m) => { for (let i = 1; i < m.length - 1; i++) if (m[i] & 0x80) return false; return true; };

/** 256 bytes -> 293 bytes of 7 bits (the last one holds 4 bits and 3 zeros). */
export function packBlock(block, at = 0) {
  const out = new Uint8Array(PACKED);
  for (let i = 0; i < PACKED; i++) {
    let v = 0;
    for (let bit = 0; bit < 7; bit++) { const p = 7 * i + bit, b = p >> 3; v = (v << 1) | (b < BLOCK ? ((block[at + b] ?? 0) >> (7 - (p & 7))) & 1 : 0); }
    out[i] = v;
  }
  return out;
}
/** 293 bytes of 7 bits -> 256 bytes. */
export function unpackBlock(src, at = 0) {
  const out = new Uint8Array(BLOCK);
  for (let k = 0; k < BLOCK; k++) {
    let v = 0;
    for (let bit = 0; bit < 8; bit++) { const p = 8 * k + bit; v = (v << 1) | (((src[at + Math.floor(p / 7)] ?? 0) >> (6 - (p % 7))) & 1); }
    out[k] = v;
  }
  return out;
}

export const statusByte = ({ disk = true, protect = false } = {}) => 0x40 | (disk ? 0x01 : 0) | (protect ? 0x02 : 0);
export const statusMsg = (s) => frame(statusByte(s));
export const doneMsg = () => frame(CMD.DONE);
export const refusedMsg = () => frame(REFUSED);
export const blockMsg = (block, at = 0) => frame(CMD.DATA, ...packBlock(block, at));

// ------------------------------------------------------------------------------------------------ what is on a disk
const w16 = (b, at) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
/** Blocks of the sound memory a size in samples takes: whole pairs of 256 samples, 12 bits a sample (3 bytes for 2). */
export function soundBlocks(samples) {
  if (!samples) return 0;
  let pages = ((samples - 1) >> 8) + 1;
  if (pages & 1) pages++;
  return pages + (pages >> 1);
}
const SEQ_BASE = 0x6f04; // the unit's memory address that byte 7 of a sequence file holds
const SEQ_HEAD = 7;
const SOUND_HEAD = 4; // blocks of sound settings before the samples
const SOUND_SETTINGS = 0x90; // each sound's 10 settings bytes, the second one first
const SIZE_B = 0x89, SIZE_A = 0x8b; // samples used in the second and the first part of the sound memory

/** The name the unit gives a sound: sounds 25-32 are "User 1" ... "User 8"; 1-24 are the sounds in its ROM. */
export const soundName = (i) => (i >= 24 ? `User ${i - 23}` : `Sound ${i + 1}`);
const two = (n) => String(n).padStart(2, '0');

/**
 * What a disk image holds, as far as the unit's own programs show the layout:
 *   {type: 'empty' | 'sequences' | 'sounds' | 'other', blocks, need, complete, turbo, items: [{kind, number, label, ...}], summary}
 * `need` is the number of blocks the file's first block says it has; `complete` is false when the image is shorter.
 */
export function describeDisk(bytes) {
  const b = bytes || new Uint8Array(0), blocks = Math.floor(b.length / BLOCK);
  if (!blocks) return { type: 'empty', blocks: 0, need: 0, complete: true, items: [], summary: 'Empty' };
  if (b[0] === SEQUENCES) {
    const top = w16(b, 1), end = w16(b, 3), low = w16(b, 5);
    const lowLen = Math.max(0, end - SEQ_BASE), topLen = Math.max(0, top - low);
    const size = SEQ_HEAD + lowLen + topLen, need = Math.ceil(size / BLOCK);
    const items = [], starts = [];
    for (let i = 0; i < 100; i++) { const p = w16(b, SEQ_HEAD + 2 * i); if (p) starts.push([i, p]); }
    const order = starts.map(([, p]) => p).sort((x, y) => x - y);
    for (const [i, p] of starts) {
      const next = order.find((x) => x > p) ?? end;
      items.push({ kind: 'segment', number: i, label: `Segment ${two(i)}`, at: p, bytes: Math.max(0, next - p), shown: (p & 0xff) !== 0 });
    }
    for (let i = 0; i < 100; i++) { const p = w16(b, SEQ_HEAD + 200 + 2 * i); if (p) items.push({ kind: 'song', number: i, label: `Song ${two(i)}`, at: p }); }
    const segs = items.filter((x) => x.kind === 'segment').length, songs = items.length - segs;
    return {
      type: 'sequences', blocks, need, size, complete: blocks >= need, turbo: top > 0x9fff, top, end, low, items,
      summary: `Sequences: ${segs} segment${segs === 1 ? '' : 's'}, ${songs} song${songs === 1 ? '' : 's'}`,
    };
  }
  if (b[0] === SOUNDS) {
    const sizeA = w16(b, SIZE_A), sizeB = w16(b, SIZE_B);
    const need = SOUND_HEAD + soundBlocks(sizeA) + soundBlocks(sizeB);
    const items = [];
    for (let i = 0; i < 32; i++) {
      const start = w16(b, 1 + 4 * i), length = w16(b, 3 + 4 * i);
      if (!length) continue;
      const part = (b[SOUND_SETTINGS + 10 * i] & 7) === 7 ? 0 : 1;
      items.push({ kind: 'sound', number: i, label: soundName(i), start, samples: length, part });
    }
    const n = items.length;
    return {
      type: 'sounds', blocks, need, complete: blocks >= need, turbo: sizeB > 0, sizeA, sizeB, items,
      summary: `Sounds: ${n} sound${n === 1 ? '' : 's'}, ${sizeA + sizeB} samples`,
    };
  }
  return { type: 'other', blocks, need: blocks, complete: true, items: [], summary: 'Not a sequence or sound file of these units' };
}

/**
 * What the unit reads when it loads one sound (SP-12 function 36) or one segment (34): [{item, block, count}] for
 * every item of the disk it can load so: the first block and how many. The unit's own sums (3E0Eh-3E5Eh for a sound,
 * 4FC2h-502Dh for a segment); its real requests are compared with these in tools/emu/mididisk/check_mididisk.mjs.
 * A segment is read with all that follows it in the file (the unit finds the segment's end itself), or less when the
 * unit's memory has less room.
 */
export function jumps(bytes) {
  const d = describeDisk(bytes), out = [];
  if (d.type === 'sounds') {
    for (const it of d.items) {
      // the samples before it: 3 bytes for 2 samples, after the settings blocks and (second part) the first part's blocks
      const from = Math.floor((it.start * 3) / 2), size = Math.floor((it.samples * 3) / 2);
      const block = SOUND_HEAD + (it.part ? soundBlocks(d.sizeA) : 0) + (from >> 8);
      out.push({ item: it, block, count: Math.ceil(((from & 0xff) + size) / BLOCK) });
    }
  } else if (d.type === 'sequences') {
    // block 0 is read first; then it skips to the block of the segment's first byte (the file's byte 7 is 6F04h)
    for (const it of d.items) {
      if (it.kind !== 'segment' || !(it.at >> 8)) continue;
      const block = 1 + (((it.at - SEQ_BASE + SEQ_HEAD - BLOCK) & 0xffff) >> 8);
      out.push({ item: it, block, count: Math.max(1, (d.size >> 8) - block + 1) }); // (one more than the file has when its size is a whole number of blocks)
    }
  }
  return out;
}
/** True when a request for this block arrives whole through any MIDI interface (both bytes of the number below 80h). */
export const cleanAt = (block) => !(block & 0x80) && (block >> 8) < 0x80;

// ------------------------------------------------------------------------------------------------ the drive
const NOTES = {
  noDisk: 'No disk is in the drive: the unit shows "Drive Not Ready".',
  protect: 'The disk is protected: the unit shows "Write Protected".',
  kept: 'The transfer stopped before its end. The disk is as it was.',
  short: 'The unit ended the work before a whole file had arrived. The disk is as it was.',
  other: 'The data is not a sequence or sound file. The disk is as it was.',
  formatNo: 'Format was refused. The unit shows "Data Read Error".',
  wrong: 'The unit did not read the blocks that the drive expected. What it loaded can be wrong: load it again.',
  noAnswer: 'Nothing was sent. If the unit still waits, press NO on it.',
};

/**
 * The drive. `send(bytes)` puts an answer on MIDI OUT at once; `timer(fn, ms)` -> cancel() (setTimeout by default).
 * The disk in the drive is {bytes: Uint8Array, protect: bool} or null: this object never changes `bytes` in place.
 * Events (on(name, fn)):
 *   'commit' ({bytes, why: 'save' | 'format', info})  the stored disk must become `bytes` (the page stores it)
 *   'ask'    ({kind: 'format' | 'item', choices?, answer(value)})  a visible question; nothing goes on before answer().
 *            format: answer(true) clears the disk. item: answer(one of choices, or its number); answer(null): none.
 *            `asking` is the open question, or null: it also closes when the unit goes on by itself.
 *   'state'  ()                                        something to show changed (work, blocks, note, asking)
 */
export class MidiDiskDrive {
  constructor({ send, timer, quiet = 250 } = {}) {
    this.send = send || (() => {});
    this.timer = timer || ((fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); });
    this.quiet = quiet;
    this.disk = null;
    this.handlers = new Map();
    this.counts = { read: 0, written: 0, guessed: 0, ignored: 0, wrong: 0 };
    this.note = '';
    this.reset();
  }
  on(name, fn) { const l = this.handlers.get(name) || []; l.push(fn); this.handlers.set(name, l); return () => { const k = this.handlers.get(name) || []; const i = k.indexOf(fn); if (i >= 0) k.splice(i, 1); }; }
  emit(name, arg) { for (const fn of [...(this.handlers.get(name) || [])]) { try { fn(arg); } catch { /* a listener's error is not the drive's */ } } }
  reset() {
    this.cancel?.(); this.cancel = null;
    this.work = 'idle'; // 'idle' | 'open' (status answered) | 'read' | 'write' | 'format'
    this.pos = 0; // the next block in order
    this.written = null; // Map(block -> bytes) of the transfer that is going on
    this.last = null; // the batch that came last: {at, n} (its place can still be put right by its 03)
    this.owed = false; // a "done" was sent that no request we saw asked for: the next request we see gets none
    this.asked = null; // the read request that came last: {at, n}
    this.blind = false; // blocks went out from a place the drive worked out itself
    this.guessing = false;
    this.jumped = null; // the sound or segment the drive took a lost request to be for: {block, count, served}
    this.asking = null;
  }
  /** What the disk in the drive holds (describeDisk). */
  get info() {
    const bytes = this.disk?.bytes || null;
    if (this.infoOf !== bytes) { this.infoOf = bytes; this.infoIs = describeDisk(bytes); }
    return this.infoIs;
  }
  /** Put a disk in the drive ({bytes, protect}) or take it out (null). A transfer that is going on is dropped. */
  insert(disk) {
    if (this.work === 'write' && this.written?.size) this.say(NOTES.kept);
    this.reset();
    this.disk = disk ? { bytes: disk.bytes || new Uint8Array(0), protect: !!disk.protect } : null;
    this.emit('state');
  }
  say(note) { this.note = note; this.emit('state'); }
  get busy() { return this.work === 'read' || this.work === 'write' || this.work === 'format'; }

  done() { this.send(doneMsg()); }
  arm(fn) { this.cancel?.(); this.cancel = this.timer(() => { this.cancel = null; fn(); }, this.quiet); }
  disarm() { this.cancel?.(); this.cancel = null; }

  /** A message from the unit (a whole SysEx message, or anything else: ignored). */
  receive(m) {
    if (!isFrame(m)) { if (m && m[0] === 0xf0) this.counts.ignored++; return; }
    const cmd = m[3], n = m.length;
    if (cmd === CMD.STATUS && n === 5) return this.status();
    if (cmd === CMD.STOP && n === 5) return this.stop();
    if (cmd === CMD.FORMAT && n === 5) return this.format();
    if (cmd === CMD.READY && n === 5) return this.ready();
    // (a block number that arrives whole is used, whatever its bytes: only some MIDI software passes the high ones)
    if (cmd === CMD.READ && n === 8) return this.read((m[4] << 8) | m[5], m[6]);
    if (cmd === CMD.WRITE && n === 8) return this.placed((m[4] << 8) | m[5], m[6]);
    if (cmd === CMD.DATA && n > 5 && (n - 5) % PACKED === 0 && (n - 5) / PACKED <= BATCH) return this.data(m);
    this.counts.ignored++;
  }

  status() {
    this.disarm();
    if (this.work === 'write' && this.written?.size) this.note = NOTES.kept;
    const disk = this.disk;
    this.reset();
    this.work = disk ? 'open' : 'idle';
    this.send(statusMsg({ disk: !!disk, protect: disk?.protect }));
    if (!disk) this.note = NOTES.noDisk;
    this.emit('state');
  }

  stop() {
    this.disarm();
    const was = this.work, written = this.written, j = this.jumped;
    this.reset();
    // the unit read another number of blocks than the sound or segment has that the drive took its request to be for
    if (j && j.served && j.served !== j.count) { this.counts.wrong++; this.note = NOTES.wrong; }
    if (was === 'write' && written?.size) this.finish(written);
    this.emit('state');
  }

  /** The end of a save: the stored disk changes only when the blocks are a whole file from block 0. */
  finish(written) {
    const count = Math.max(...written.keys()) + 1;
    const bytes = new Uint8Array(count * BLOCK);
    for (let i = 0; i < count; i++) { const b = written.get(i); if (!b) { this.note = NOTES.short; return; } bytes.set(b, i * BLOCK); }
    const info = describeDisk(bytes);
    if (info.type !== 'sequences' && info.type !== 'sounds') { this.note = NOTES.other; return; }
    if (!info.complete) { this.note = NOTES.short; return; }
    this.disk = { ...this.disk, bytes };
    this.note = `Saved: ${info.summary.toLowerCase()} (${count} blocks).`;
    this.emit('commit', { bytes, why: 'save', info });
  }

  format() {
    this.disarm();
    if (!this.disk || this.disk.protect || this.asking) return; // the unit asked for the status first: it does not come here
    this.work = 'format';
    const answer = (yes) => {
      if (this.asking?.answer !== answer) return;
      this.asking = null;
      if (this.work !== 'format') return; // the unit gave up meanwhile (01, or a new status request)
      this.work = 'open';
      if (yes) {
        const bytes = new Uint8Array(0);
        this.disk = { ...this.disk, bytes };
        this.note = 'Formatted: the disk is empty.';
        this.emit('commit', { bytes, why: 'format', info: describeDisk(bytes) });
        this.done();
      } else { this.note = NOTES.formatNo; this.send(refusedMsg()); }
      this.emit('state');
    };
    this.asking = { kind: 'format', answer };
    this.emit('ask', this.asking);
    this.emit('state');
  }

  // ---------------------------------------------------------------- writing
  data(m) {
    this.disarm();
    if (!this.disk || this.disk.protect || this.work === 'format' || this.work === 'idle') return;
    if (this.work !== 'write') { this.work = 'write'; this.written = new Map(); }
    const n = (m.length - 5) / PACKED;
    for (let i = 0; i < n; i++) this.written.set(this.pos + i, unpackBlock(m, 4 + i * PACKED));
    this.last = { at: this.pos, n };
    this.pos += n;
    this.counts.written += n;
    // the number follows (03 hi lo n) and can be one that no interface passes: a unit writes in order, so the place
    // is known, and "done" goes now. A 03 that does arrive puts the place right (placed()).
    this.done();
    this.emit('state');
  }
  placed(end, n) {
    const l = this.last;
    if (this.work !== 'write' || !l || l.n !== n || l.at === end - n) return;
    const moved = [];
    for (let i = 0; i < n; i++) { moved.push(this.written.get(l.at + i)); this.written.delete(l.at + i); }
    moved.forEach((b, i) => this.written.set(end - n + i, b));
    this.last = { at: end - n, n };
    this.pos = end;
  }

  // ---------------------------------------------------------------- reading
  read(at, n) {
    this.disarm();
    if (!this.disk || this.work === 'idle' || this.work === 'write' || this.work === 'format') return;
    this.work = 'read';
    if (this.asking?.kind === 'item') this.asking = null; // the request came after all
    // blocks went out from a place the drive worked out, and this request does not go on from there: it was wrong
    if (this.blind && at !== this.pos) { this.counts.wrong++; this.note = NOTES.wrong; this.jumped = null; }
    this.blind = this.guessing = false;
    this.asked = { at, n };
    this.pos = at;
    if (this.owed) this.owed = false; else this.done();
    this.emit('state');
  }
  ready() {
    this.disarm();
    if (!this.disk || this.work !== 'read') return;
    this.owed = false;
    if (this.guessing) this.blind = true;
    if (this.jumped) this.jumped.served++;
    const at = this.pos * BLOCK, bytes = this.disk.bytes;
    this.send(at + BLOCK <= bytes.length ? blockMsg(bytes, at) : blockMsg(new Uint8Array(BLOCK)));
    this.pos++;
    this.counts.read++;
    this.arm(() => this.silence());
    this.emit('state');
  }
  /** Nothing came after a block: the unit is done, or it waits for "done" after a request that did not arrive. */
  silence() {
    if (this.work !== 'read' || !this.disk || this.asking) return;
    const info = this.info, last = this.asked;
    if (cleanAt(this.pos)) {
      // a request for the next block in order would have arrived. So the unit has jumped to one sound's or one
      // segment's blocks (after the blocks that say where they are), or it asks for nothing more.
      const from = info.type === 'sounds' ? last?.at === 1 && last.n === 3 && this.pos === SOUND_HEAD
        : info.type === 'sequences' ? last?.at === 0 && last.n === 1 && this.pos === 1 : false;
      this.asked = null;
      if (from) this.lostJump();
      return;
    }
    if (this.pos < info.need) this.guess(this.pos);
  }
  guess(at) {
    this.pos = at;
    this.owed = true;
    this.guessing = true;
    this.counts.guessed++;
    this.done();
    this.emit('state');
  }
  /** The request that jumps to one sound or segment did not arrive: it is for a block whose number has a high byte. */
  lostJump() {
    const lost = jumps(this.disk.bytes).filter((j) => !cleanAt(j.block));
    if (!lost.length) return;
    const go = (j) => { this.guess(j.block); this.jumped = { block: j.block, count: j.count, served: 0 }; };
    if (new Set(lost.map((j) => j.block)).size === 1) return go(lost[0]);
    const answer = (item) => {
      if (this.asking?.answer !== answer) return;
      this.asking = null;
      const j = item === null || item === undefined ? null : lost.find((x) => x.item === item || x.item.number === item);
      if (j && this.work === 'read') return go(j);
      if (!j) this.note = NOTES.noAnswer;
      this.emit('state');
    };
    this.asking = { kind: 'item', what: lost[0].item.kind, choices: lost.map((j) => j.item), answer };
    this.emit('ask', this.asking);
    this.emit('state');
  }
}
