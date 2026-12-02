// The program and global bits of the microKORG XL that no OS record covers (the dummy / not-use bits of the MIDI
// implementation's Tables 1-6) and the two records without page or text (byte 15 bits 0-3, byte 208 bit 6), the
// effect byte 0 bit 7, the global byte 2 bits 0-1: does OS 1.04 use them? A program is loaded (40) and played (a
// note held, the arpeggiator stepping when it is on) in the emulated OS (tools/korg/mkxl_machine.mjs), once as it is
// and once with the free bits of one byte flipped, for every such byte; what the OS does is compared: the messages it
// writes to the sound DSP over the host port (counted by content: their place in the DSP's ring depends on timing)
// and the display. The same for the free global bits (Table 7: not use, dummy bytes) and the input select, each in a
// global dump (51) before a vocoder program is played.
//
//   node tools/korg/mkxl_unused.mjs [OUT.json] [--base=0,17,...] (program numbers; default one per voice mode and
//   kind: SINGLE, LAYER, SPLIT, MULTI, vocoder, PCM/DWGS, arpeggiator, LFO key sync) [--global] (the global only)
import { writeFileSync } from 'node:fs';
import def, * as XL from '../../js/devices/defs/korg-microkorg-xl.js';
import { XlOs } from './mkxl_machine.mjs';

const PROG = def.objects.find((o) => o.key === 'program');
const ctx = { deviceId: 0, channel: 0 };

/** The bits of the program no parameter of the editor owns (the dummy / not-use bits: each OS record is a parameter),
 *  plus the parameters without page or text: record 28 (byte 15 bits 0-3) and record 230 (byte 208 bit 6). */
export function freeBits() {
  const owner = new Uint8Array(XL.PROGRAM_SIZE);
  for (let i = 0; i < 8; i++) owner[i] = 0xff;
  for (const p of PROG.params) {
    const bytes = p.size === 2 ? [p.offset, p.offset + 1] : [p.offset];
    const mask = p.bits ? ((1 << p.bits) - 1) << p.shift : 0xff;
    for (const b of bytes) owner[b] |= mask;
  }
  const free = Array.from(owner, (m) => ~m & 0xff);
  free[15] |= 0x0f;
  free[208] |= 0x40;
  return free;
}

/** Run f on a fresh OS; what it sends to the DSP (message text -> count) and what the display shows. */
function record(f) {
  const os = new XlOs();
  const msgs = [];
  let cur = null;
  const h = os.b.hpi, w0 = h.write.bind(h);
  h.write = (o, v, size) => {
    if (o >= 4) { if (cur?.length) msgs.push(cur.join(',')); cur = []; }
    w0(o, v, size);
    if ((o === 2 && size === 2) || o === 3) (cur ??= []).push((o === 3 ? h.get16(h.addr - 2) : v & 0xffff).toString(16));
  };
  const shown = [];
  f(os, shown);
  if (cur?.length) msgs.push(cur.join(','));
  h.write = w0;
  const dsp = new Map();
  for (const x of msgs) dsp.set(x, (dsp.get(x) || 0) + 1);
  return { dsp, messages: msgs.length, shown: shown.join('|') };
}
const play = (d) => (os, shown) => {
  os.send(XL.msg.program(ctx, d)); os.b.run(20e6); shown.push(os.text());
  os.send([0x90, 60, 100], { quiet: 1e6 }); os.b.run(40e6); shown.push(os.text());
  os.send([0x80, 60, 0], { quiet: 1e6 }); os.b.run(10e6); shown.push(os.text());
};
const differ = (a, b) => [...new Set([...a.dsp.keys(), ...b.dsp.keys()])].filter((k) => a.dsp.get(k) !== b.dsp.get(k));

/** Programs to try: one of each voice mode, the vocoder, a PCM/DWGS wave, the arpeggiator on, an LFO key sync. */
export function bases(os) {
  const find = (f) => { for (let n = 0; n < 128; n++) if (f(os.image(n))) return n; return null; };
  const t1 = (d, o) => d[16 + o];
  const sel = {
    single: (d) => XL.VMODE(d) === 0, layer: (d) => XL.VMODE(d) === 1, split: (d) => XL.VMODE(d) === 2, multi: (d) => XL.VMODE(d) === 3,
    vocoder: (d) => (d[208] & 0x80) !== 0, pcm: (d) => (t1(d, 16) & 15) === 6, arp: (d) => (d[336] & 0x80) !== 0, keySync: (d) => (t1(d, 68) & 0x60) !== 0,
  };
  return Object.entries(sel).map(([k, f]) => [k, find(f)]).filter(([, n]) => n !== null);
}

export function run({ base = null, globalOnly = false } = {}) {
  const free = freeBits();
  const os0 = new XlOs();
  const out = { freeBits: free.map((m, i) => (m ? `${i}:${m.toString(16)}` : null)).filter(Boolean), programs: [] };
  for (const [kind, n] of base ? base.map((n) => ['given', n]) : globalOnly ? [] : bases(os0)) {
    const d = os0.image(n);
    const a = record(play(d));
    const effects = [];
    for (let i = 0; i < XL.PROGRAM_SIZE; i++) {
      if (!free[i]) continue;
      const f = Uint8Array.from(d); f[i] ^= free[i];
      const b = record(play(f));
      const dd = differ(a, b);
      if (dd.length || a.shown !== b.shown) effects.push({ byte: i, bits: free[i].toString(16), dspDiff: dd.length, display: a.shown === b.shown ? null : b.shown, first: dd.slice(0, 2).map((k) => `${k} x${a.dsp.get(k) || 0}/${b.dsp.get(k) || 0}`) });
    }
    out.programs.push({ kind, slot: XL.progLabel(n), name: XL.nameOf(d), dspMessages: a.messages, effects });
  }
  // the global: its free bits (Table 7: not use, dummy bytes) and the input select (byte 2 bits 0-1, a record on no
  // page) flipped one byte at a time in a global dump (51), then a vocoder program played
  const voc = bases(os0).find(([k]) => k === 'vocoder')?.[1] ?? 0;
  const g0 = os0.global();
  const gfree = globalFreeBits();
  const withGlobal = (g) => record((os, shown) => { os.send(XL.msg.global(ctx, g)); play(os0.image(voc))(os, shown); });
  const ga = withGlobal(g0);
  const geffects = [];
  for (let i = 0; i < XL.GLOBAL_SIZE; i++) {
    if (!gfree[i]) continue;
    const g = Uint8Array.from(g0); g[i] ^= gfree[i];
    if (i === 2) g[2] = (g0[2] & ~3) | 2; // the input select: INPUT1+2 (3 is out of range)
    const gb = withGlobal(g);
    const dd = differ(ga, gb);
    if (dd.length || ga.shown !== gb.shown) geffects.push({ byte: i, bits: gfree[i].toString(16), dspDiff: dd.length, display: ga.shown === gb.shown ? null : gb.shown });
  }
  out.global = { freeBits: gfree.map((m, i) => (m ? `${i}:${m.toString(16)}` : null)).filter(Boolean), dspMessages: ga.messages, effects: geffects };
  return out;
}

/** The global bits no parameter of the editor owns, plus the input select (byte 2 bits 0-1). */
export function globalFreeBits() {
  const owner = new Uint8Array(XL.GLOBAL_SIZE);
  for (const p of XL.GLOBAL) owner[p.offset] |= p.bits ? ((1 << p.bits) - 1) << p.shift : 0xff;
  const free = Array.from(owner, (m) => ~m & 0xff);
  free[2] |= 0x03;
  return free;
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('tools/korg/mkxl_unused.mjs');
if (isMain) {
  const args = process.argv.slice(2);
  const base = args.find((a) => a.startsWith('--base='))?.slice(7).split(',').map(Number) || null;
  const r = run({ base, globalOnly: args.includes('--global') });
  const OUT = args.find((a) => !a.startsWith('--')) || new URL('../../re/microkorg-xl/work/unused.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
  writeFileSync(OUT, JSON.stringify(r, null, 1));
  for (const p of r.programs) console.log(p.kind, p.slot, p.name, 'DSP messages', p.dspMessages, 'bytes with an effect:', p.effects.map((e) => `${e.byte}:${e.bits}`).join(' ') || 'none');
  console.log('global: DSP messages', r.global.dspMessages, 'bytes with an effect:', r.global.effects.map((e) => `${e.byte}:${e.bits}`).join(' ') || 'none', '->', OUT);
}
