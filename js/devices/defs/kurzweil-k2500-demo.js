// Sample memory of the K2500 / K2600 / K2661 demo unit: Sample Dumps both ways, and what the operating systems do with the audio of
// samples that are split, replaced or deleted (as run in tools/k2500/os_sds.py): stretches no sample uses any more are closed
// at once, and the later samples move down with their pointers.

import { MSG, build } from '../kurzweil-k2000/protocol.js';
import { Soundblock } from '../kurzweil-k2000/model/soundblock.js';
import { writeSmf } from '../../core/midi/smf.js';
import { importSmf } from '../kurzweil-k2000/model/song.js';
import { u32be, put32be, put16be } from '../../core/bits.js';
import { hexBytes, T } from './kurzweil-k2500-model.js';

const FREE_K = 1024, BASE = 0x100000; // where the demo unit's sample memory starts, in words
/** The object the unit makes of a Sample Dump of 4096 words at 44.1 kHz (os_sds.py). */
const MADE = '0001000000080000000000003cb00000180300000010000000100fff0010000000100fff0008000600005893ffff000100000000f9c00000ffff000100000000f9c00000';
const POINTERS = [8, 12, 16, 20];

/** mem: the demo unit's objects ('type:id' -> {type, id, name, data}). */
export function demoSamples(mem, dev = () => 0) {
  let words = new Int16Array(0), rx = null, tx = null;
  const all = () => [...mem.values()].filter((o) => o.type === T.SAMPLE);
  const parts = (o) => new Soundblock(o.data).headers.filter((x) => x.flags & 0x70);
  const free = () => FREE_K * 512 - words.length;
  function tidy() {
    const used = all().flatMap((o) => parts(o).map((x) => [Math.min(x.start, x.altStart, x.loopStart) - BASE, x.end + 1 - BASE])).filter(([a, b]) => a >= 0 && b <= words.length).sort((a, b) => a[0] - b[0]), keep = [];
    for (const [a, b] of used) { const l = keep.at(-1); if (l && a <= l[1]) l[1] = Math.max(l[1], b); else keep.push([a, b]); }
    const next = new Int16Array(keep.reduce((n, [a, b]) => n + b - a, 0)), moves = [];
    let at = 0;
    for (const [a, b] of keep) { next.set(words.subarray(a, b), at); moves.push([a + BASE, b + BASE, at - a]); at += b - a; }
    for (const o of all()) {
      o.data = Uint8Array.from(o.data);
      for (const x of parts(o)) { const m = moves.find(([a, b]) => x.start >= a && x.start < b); if (m) for (const f of POINTERS) put32be(o.data, x.offset + f, u32be(o.data, x.offset + f) + m[2]); }
    }
    words = next;
  }
  const say = (sub, n = 0) => [0xf0, 0x7e, dev(), sub, n & 127, 0xf7], lsb = (b, at, n) => { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 128 + b[at + i]; return v; };
  function put(id, name, pcm, period, loop) {
    const d = hexBytes(MADE), start = BASE + words.length, next = new Int16Array(words.length + pcm.length);
    next.set(words); next.set(pcm, words.length); words = next;
    d[13] = 0x30; // without a loop the units hold the last word: a loop of one
    put16be(d, 16, Math.round(4800 + 1200 * Math.log2(96000 * period / 1e9)));
    put32be(d, 20, start); put32be(d, 24, start); put32be(d, 28, start + (loop ? loop[0] : pcm.length - 1)); put32be(d, 32, start + (loop ? loop[1] : pcm.length - 1)); put32be(d, 40, period);
    mem.set(`${T.SAMPLE}:${id}`, { type: T.SAMPLE, id, name, data: d });
  }
  /** The messages of a dump: its header, then a packet for every 40 words. */
  function dumpOf(n, x) {
    const pcm = Array.from(words.subarray(x.start - BASE, x.end + 1 - BASE), (v) => (v & ~8) + 0x8000), low = (v, n) => Array.from({ length: n }, (_, i) => v >> 7 * i & 127); // the units lose bit 3
    const out = [[0xf0, 0x7e, dev(), 1, ...low(n, 2), 16, ...low(x.period, 3), ...low(pcm.length, 3), ...low(x.loopStart - x.start, 3), ...low(x.end - x.start, 3), x.looped ? 0 : 0x7f, 0xf7]];
    for (let p = 0; p * 40 < pcm.length; p++) {
      const m = [0x7e, dev(), 2, p & 127];
      for (let k = 0; k < 40; k++) { const v = pcm[p * 40 + k] ?? 0; m.push(v >> 9 & 127, v >> 2 & 127, v << 5 & 0x60); }
      out.push([0xf0, ...m, m.reduce((a, v) => a ^ v, 0) & 127, 0xf7]);
    }
    return out;
  }
  return {
    put, tidy, free,
    memory: () => [0xf0, 7, dev(), 0x78, MSG.MEMREPLY, 0, 1, 123, ...[free() >> 10 >> 14, free() >> 10 >> 7, free() >> 10].map((v) => v & 127), 0xf7],
    split(id, first) {
      const o = mem.get(`${T.SAMPLE}:${id}`);
      if (!o) return;
      const n = new Soundblock(o.data).headers.length;
      for (let i = 0, to = first; i < n; i++, to++) {
        while (mem.has(`${T.SAMPLE}:${to}`)) to++;
        const d = new Uint8Array(12 + 32 + 24); d.set(o.data.subarray(0, 12)); d[3] = 0; d[6] = 0; d.set(o.data.subarray(12 + 32 * i, 44 + 32 * i), 12); d[18] = d[19] = 0; put16be(d, 36, 8); put16be(d, 38, 6); d.set(hexBytes(MADE).subarray(44), 44);
        mem.set(`${T.SAMPLE}:${to}`, { type: T.SAMPLE, id: to, name: (o.data[6] & 1 ? `${o.name.slice(0, 14)}-${i % 2 ? 'R' : 'L'}` : o.name), data: d });
      }
    },
    /** Names one part: the text goes to the end of the object. */
    subName(id, index, name) {
      const o = mem.get(`${T.SAMPLE}:${id}`), x = o && new Soundblock(o.data).headers[index];
      if (!x) return;
      const d = new Uint8Array(o.data.length + (name.length + 3 & ~1)); d.set(o.data); d.set(Array.from(name, (c) => c.charCodeAt(0)), o.data.length + 1);
      put16be(d, x.offset + 6, o.data.length + 1 - x.offset - 6); o.data = d;
    },
    /** A Sample Dump message -> the unit's answers, or null when it is none. */
    handle(raw) {
      if (raw[1] !== 0x7e || raw[2] !== dev()) return null;
      const sub = raw[3];
      if (sub === 1) {
        const n = raw[4] | raw[5] << 7, length = lsb(raw, 10, 3);
        if (length > free()) return [say(0x7d)];
        let id = (n & 0x3ff) + 1;
        if (n === 0) { id = 200; while (mem.has(`${T.SAMPLE}:${id}`)) id++; } else if (id < 200) id += 200;
        rx = { id, period: lsb(raw, 7, 3), pcm: new Int16Array(length), at: 0, loop: raw[19] === 0x7f ? null : [lsb(raw, 13, 3), lsb(raw, 16, 3)] };
        return [say(0x7f)];
      }
      if (sub === 2 && rx) {
        for (let p = 5; p < 125 && rx.at < rx.pcm.length; p += 3) rx.pcm[rx.at++] = (raw[p] << 9 | raw[p + 1] << 2 | raw[p + 2] >> 5) - 0x8000;
        if (rx.at >= rx.pcm.length) { mem.delete(`${T.SAMPLE}:${rx.id}`); tidy(); put(rx.id, 'New Sample', rx.pcm, rx.period, rx.loop); rx = null; }
        return [say(0x7f, raw[4])];
      }
      if (sub === 3) {
        const n = raw[4] | raw[5] << 7, o = mem.get(`${T.SAMPLE}:${(n & 0x3ff) + 1}`), x = o && parts(o).find((y) => y.index === n >> 10);
        if (!x) return [say(0x7d)];
        tx = dumpOf(n, x);
        return tx.splice(0, 1);
      }
      if (sub === 0x7f && tx) return tx.splice(0, 1);
      if (sub === 0x7d) { rx = null; tx = null; }
      return [];
    },
  };
}

/** Audio for the demo unit: a decaying tone of `n` words, `cycles` long periods of `period` words. */
export const demoTone = (n, period, decay = 4) => Int16Array.from({ length: n }, (_, i) => Math.round(Math.exp(-decay * i / n) * (14000 * Math.sin(2 * Math.PI * i / period) + 5000 * Math.sin(4 * Math.PI * i / period + 1))) & ~15);

/** Four bars for the demo unit: a bass on channel 1, chords on channel 2. */
export function demoSong() {
  const q = 96, ev = (tick, ...bytes) => ({ tick, bytes }), notes = (ch, list, len) => list.flatMap(([t, n, v]) => [ev(t, 0x90 | ch, n, v), ev(t + len, 0x80 | ch, n, 0)]);
  const bass = notes(0, Array.from({ length: 16 }, (_, i) => [i * q, [33, 33, 38, 40][i >> 2], 100 - 20 * (i % 2)]), q - 12), chords = notes(1, [0, 1, 2, 3].flatMap((i) => [57, 60, 64].map((n) => [i * 4 * q, n + [0, 3, 5, 7][i], 76])), 4 * q - 12);
  return importSmf(writeSmf({ ppq: q, tempo: 500000, tracks: [{ name: 'Demo Song', events: [] }, { name: 'Bass', events: bass, end: 16 * q }, { name: 'Chords', events: chords, end: 16 * q }] }), { name: 'Demo Song' }).data;
}
