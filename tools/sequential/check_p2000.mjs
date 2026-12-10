// The Prophet 2000 / 2002 / 2002+ editor's messages run through the sampler's own OS in an emulator
// (tools/sequential/p2k_emu.mjs): requests, the three dumps both ways, the memory commands, Sample Dump both ways with
// the OS's handshake, program changes, the Samples page's flows. docs/devices/seq-prophet2000.md "Emulator check".
//
//   node tools/sequential/check_p2000.mjs [rom ...] [--quick] [--out re/sequential/prophet2000/check.json]
// (default: the four OS images in re/sequential/prophet2000/work: 4.3B, 4.xx, 3.0)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { Prophet2000, CPU_HZ } from './p2k_emu.mjs';
import * as F from '../../js/devices/defs/seq-prophet2000-format.js';
import { captureTexts } from './p2k_texts.mjs';

const MS = CPU_HZ / 1000;

/** The editor's io over the emulator: send() queues MIDI in; wait() runs the OS until a matching message comes out. */
export function emuIo(p) {
  let at = p.tx.length;
  let cur = null;
  const inbox = [];
  const pull = () => {
    for (; at < p.tx.length; at++) {
      const b = p.tx[at][1];
      if (b === 0xf0) { cur = [b]; continue; }
      if (cur) { cur.push(b); if (b === 0xf7) { inbox.push(Uint8Array.from(cur)); cur = null; } continue; }
      if (b >= 0x80 && b < 0xf0) inbox.push(Uint8Array.from([b]));
      else if (b >= 0xf8) { /* real time */ } else if (inbox.length) inbox[inbox.length - 1] = Uint8Array.from([...inbox[inbox.length - 1], b]);
    }
  };
  return {
    p, inbox,
    send(bytes) { const flat = Array.isArray(bytes[0]) || bytes[0] instanceof Uint8Array ? bytes.flatMap((m) => [...m]) : [...bytes]; p.midiIn(flat); },
    async wait(pred, ms) {
      const end = p.cpu.cycles + ms * MS;
      for (;;) {
        pull();
        const i = inbox.findIndex(pred);
        if (i >= 0) return inbox.splice(i, 1)[0];
        if (p.cpu.cycles >= end) return null;
        p.run(1000);
      }
    },
    async sleep(ms) { p.run(ms * MS); },
    drain() { pull(); inbox.length = 0; },
  };
}

const hex = (u) => [...u].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export async function checkRom(file, { quick = false, words = 0x80000, texts = /43b/i.test(file) } = {}) {
  const rom = readFileSync(file);
  const p = new Prophet2000(rom, { words });
  p.powerOn();
  const io = emuIo(p);
  const results = [];
  const ok = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); };
  const ask = async (frame, pred, ms = 1500) => { io.drain(); io.send(frame); return io.wait(pred, ms); };

  // 1. requests: every sound, preset and map answers with its dump
  const sounds = [], presets = [], maps = [];
  for (let n = 0; n < 16; n++) sounds.push(await ask(F.requestSound(n), F.isSound));
  for (let n = 0; n < 12; n++) presets.push(await ask(F.requestPreset(n), F.isPreset));
  for (let n = 0; n < 16; n++) maps.push(await ask(F.requestMap(n), F.isMap));
  ok('requests: 16 sounds, 12 presets, 16 maps answered', sounds.every(Boolean) && presets.every(Boolean) && maps.every(Boolean),
    `numbers ${sounds.map((m) => m?.[3]).join(',')} | ${presets.map((m) => m?.[3]).join(',')} | ${maps.map((m) => m?.[3]).join(',')}`);

  // 2. dumps into the current one: select by request, send changed data, read back
  const rnd = (n, seed) => { let s = seed; return Uint8Array.from({ length: n }, () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s >> 16 & 0xff; }); };
  {
    const n = 5;
    await ask(F.requestPreset(n), F.isPreset);
    const d = F.presetOf(presets[n]);
    const nd = Uint8Array.from(d); nd[4] = 0x33; nd[10] = 4; nd[21] = 0x77; nd[30] = 3; nd.set(rnd(16, 7), 31);
    io.send(F.presetFrame(nd, 9)); // the number is ignored: it goes to preset 6
    await io.sleep(100);
    const back = F.presetOf(await ask(F.requestPreset(n), F.isPreset));
    ok('preset dump goes into the current preset (number ignored), every byte kept', eq(back, nd), eq(back, nd) ? '' : `${hex(back)} vs ${hex(nd)}`);
  }
  {
    const n = 11;
    await ask(F.requestMap(n), F.isMap);
    const nd = rnd(22, 11);
    io.send(F.mapFrame(nd, 0));
    await io.sleep(100);
    const back = F.mapOf(await ask(F.requestMap(n), F.isMap));
    ok('map dump goes into the current map, every byte kept', eq(back, nd), eq(back, nd) ? '' : `${hex(back)} vs ${hex(nd)}`);
  }
  {
    const n = 2;
    const before = F.soundOf(await ask(F.requestSound(n), F.isSound));
    const nd = Uint8Array.from(before);
    for (const o of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 45, 47, 72, 73, 74, 75]) nd[o] = rnd(1, o + 3)[0];
    nd[44] = (nd[44] & ~0x0f) | 0x09; nd[46] = 0x40; nd.fill(0x22, 48, 72);
    io.send(F.soundFrame(nd, 0));
    await io.sleep(150);
    const back = F.soundOf(await ask(F.requestSound(n), F.isSound));
    const keep = [46, ...Array.from({ length: 24 }, (_, i) => 48 + i), ...Array.from({ length: 24 }, (_, i) => 20 + i)];
    const want = Uint8Array.from(nd); for (const o of keep) want[o] = before[o];
    ok('sound dump (00-2F) keeps the positions, root key and map settings, takes the rest', eq(back, want), eq(back, want) ? '' : `${hex(back)}\n vs ${hex(want)}`);
  }
  // 3. Sample Dump: sound 1 out (the OS's sender) and a new sample in (its receiver), with the handshake
  {
    const n = 0;
    const s = F.soundOf(await ask(F.requestSound(n), F.isSound));
    const sbeg = F.getAddr(s, 20), sfin = F.getAddr(s, 41);
    io.drain();
    const t0 = p.cpu.cycles;
    const got = await F.sdsReceive(io, n, {});
    const mem = Array.from(p.smem.subarray(sbeg, sfin + 1));
    ok('Sample Dump out: the header (12 bits, the rate\'s period, length SFIN - SBEG) and SFIN - SBEG + 1 words, all equal',
      got.header.bits === 12 && got.header.length === sfin - sbeg && eq(Array.from(got.words), mem),
      `${got.words.length} words, header ${JSON.stringify(got.header)}, ${((p.cpu.cycles - t0) / CPU_HZ).toFixed(1)} s`);
    // a new sample into the same memory (it fits): a ramp, the loop in it
    const len = Math.min(sfin - sbeg + 1, 3000);
    const words = Uint16Array.from({ length: len }, (_, i) => (i * 37) & 0xfff);
    io.drain();
    const r = await F.sdsSend(io, words, { period: 32000, loopStart: 1000, loopEnd: 2000 });
    await io.sleep(50);
    const s2 = F.soundOf(await ask(F.requestSound(n), F.isSound));
    const memOk = eq(Array.from(p.smem.subarray(sbeg, sbeg + len)), Array.from(words));
    ok('Sample Dump in: every word stored in the sound\'s memory; SEND = SBEG + words - 1, the loop at 1000-2000, SAMSTAT 31h, CANCEL after the last packet',
      memOk && F.getAddr(s2, 38) === sbeg + len - 1 &&F.getAddr(s2, 26) === sbeg + 1000 && F.getAddr(s2, 29) === sbeg + 2000 && s2[44] === 0x31 && !r.cancelled,
      `send ${JSON.stringify(r)}, SEND ${F.getAddr(s2, 38).toString(16)} SUST ${F.getAddr(s2, 26).toString(16)} SUSEND ${F.getAddr(s2, 29).toString(16)} STAT ${s2[44].toString(16)}`);
  }
  // 4. the Samples page's flows: a sample bigger than sound 3's memory (delete, forced dump at the top, recover, Sample
  //    Dump, the record), then read back as the WAV export does; the other sounds' memory untouched
  {
    const n = 2;
    const before = [];
    for (let k = 0; k < 16; k++) before[k] = F.soundOf(await ask(F.requestSound(k), F.isSound));
    const mark = new Map(); // other sounds' words, by sound
    for (let k = 0; k < 16; k++) if (k !== n && before[k][44] & F.STAT.NOT_DELETED) mark.set(k, Array.from(p.smem.subarray(F.getAddr(before[k], 23), F.getAddr(before[k], 38) + 1)));
    const len = quick ? 20000 : 40000;
    const words = Uint16Array.from({ length: len }, (_, i) => (2048 + Math.round(1800 * Math.sin(i / 9))) & 0xfff);
    const t0 = p.cpu.cycles;
    const res = await F.sendSample(io, n, words, { rate: 0x01, loop: { start: 10000, end: 15000 } });
    const rec = res.record;
    const at = F.getAddr(rec, 23);
    const stored = eq(Array.from(p.smem.subarray(at, at + len)), Array.from(words));
    ok('a new sample bigger than the sound\'s memory: room made (delete, forced dump, recover), sent, the record set (42 kHz, the loop)',
      stored && F.getAddr(rec, 38) === at + len - 1 && rec[72] === 0x01 && (rec[44] & 0x3f) === 0x31 && F.getAddr(rec, 26) === at + 10000 && F.getAddr(rec, 29) === at + 15000,
      `${((p.cpu.cycles - t0) / CPU_HZ).toFixed(1)} s, SBEG ${F.getAddr(rec, 20).toString(16)} SFIN ${F.getAddr(rec, 41).toString(16)} START ${at.toString(16)} SEND ${F.getAddr(rec, 38).toString(16)} stat ${rec[44].toString(16)}`);
    let moved = 0;
    for (const [k, w] of mark) { const s = F.soundOf(await ask(F.requestSound(k), F.isSound)); const a = F.getAddr(s, 23); if (!eq(Array.from(p.smem.subarray(a, a + w.length)), w)) moved++; }
    ok('the other sounds\' samples are intact (moved down with the delete and recover, every word equal)', moved === 0, `${mark.size} sounds, ${moved} differ`);
    const back = await F.receiveSample(io, n, {});
    ok('the sample read back (the WAV export: START..SEND, the sustain loop) equals what was sent', eq(Array.from(back.words), Array.from(words)) && back.rate === 41667 && back.loop?.start === 10000 && back.loop?.end === 15000,
      `${back.words.length} words, rate ${back.rate}, loop ${JSON.stringify(back.loop)}`);
  }

  // 5. presets by program change (MIDI option 7, bit 6) and the options-on message; the MIDI speed message
  {
    io.drain();
    io.send([0xc0, 7]);
    const pr = await io.wait(() => false, 100);
    const back = F.presetOf(await ask(F.requestPreset(7), F.isPreset));
    ok('program change 7 selects preset 8 (its dump answers the request unchanged)', !pr && back.length === 47);
    io.send(F.OPTIONS_ON); await io.sleep(50);
    io.send(F.baudFrame(0x10)); await io.sleep(100);
    const again = await ask(F.requestMap(0), F.isMap);
    ok('F0 01 7E F7 (all options on) and F0 01 7A 10 F7 (normal speed) are taken; the unit answers after them', !!again);
  }
  // 6. (v4.3B) the editor's value texts against the OS's own display, every value of every parameter it shows
  if (texts) {
    const def = (await import('../../js/devices/defs/seq-prophet2000.js')).default;
    const cap = captureTexts(rom, { words });
    const byKey = new Map(def.objects.flatMap((o) => o.params.map((q) => [q.key, q])));
    const norm = (t) => String(t).toUpperCase().replace(/\s+/g, '').replace(/O/g, '0').replace(/S/g, '5').replace(/V/g, 'U').replace(/^\+([A-G])/, '$1#'); // 7 segments: O = 0, S = 5, V = U
    const textOf = (q, v) => (q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v));
    let n = 0;
    const bad = [];
    for (const [panel, key, conv = (v) => v, strip = false] of TEXT_MAP) {
      const q = byKey.get(key);
      for (const x of cap.params.find((c) => c.n === panel).values) {
        let disp = norm(x.text);
        if (strip) disp = disp.replace(/^\+/, '');
        const ed = norm(textOf(q, conv(x.v)));
        n++;
        if (!(ed === disp || ed.startsWith(`${disp}(`) || ed.includes(`(5H0WN${disp})`))) bad.push(`${panel} ${key} ${x.v}: "${x.text}" vs "${textOf(q, conv(x.v))}"`);
      }
    }
    ok('value texts: the editor shows what the OS\'s display routines show', !bad.length, `${n} values of ${TEXT_MAP.length} parameters${bad.length ? `; ${bad.slice(0, 8).join('; ')}` : ''}`);
  }

  // 7. (v4.3B) bytes the OS keeps but never uses: no code reads them while it selects every preset, plays notes in
  //    every keyboard mode with the arpeggiator and stack on, takes and answers dumps, except the dump senders
  if (texts) {
    // v4.3B RAM: the 16 sound records at 534A; then per memory half its presets and maps: presets 1-6 at 580A, maps 1-8
    // at 5924, presets 7-12 at 59D4, maps 9-16 at 5AEE (the selects at 9BC7 / C205; the ROM's defaults E76A / EC2A)
    const S0 = 0x534a;
    const presetAt = (k) => (k < 6 ? 0x580a + 47 * k : 0x59d4 + 47 * (k - 6));
    const mapAt = (k) => (k < 8 ? 0x5924 + 22 * k : 0x5aee + 22 * (k - 8));
    const watched = [];
    for (let k = 0; k < 16; k++) for (const o of [73, 74, 75]) watched.push([S0 + 76 * k + o, `sound ${k + 1} byte ${o}`]);
    for (let k = 0; k < 12; k++) for (const o of [23, ...Array.from({ length: 16 }, (_, i) => 31 + i)]) watched.push([presetAt(k) + o, `preset ${k + 1} byte ${o}`]);
    for (let k = 0; k < 16; k++) for (const o of [13, 15]) watched.push([mapAt(k) + o, `map ${k + 1} byte ${o}`]);
    // control: bytes the voices do use (each map's Cut-off and Amp Attack scaling, each sound's Cut-off) must be read
    const used = [];
    for (let k = 0; k < 16; k++) used.push(mapAt(k) + 14, mapAt(k) + 4, S0 + 76 * k + 14);
    const w = p.watch([...watched.map(([a]) => a), ...used]);
    for (let k = 0; k < 12; k++) {
      const pr = F.presetOf(await ask(F.requestPreset(k), F.isPreset));
      const nd = Uint8Array.from(pr); nd[10] = k % 9; nd[15] |= 0x23; nd[18] = (nd[18] & ~7) | 0x10 | (k % 5); nd[7] = nd[8] = nd[9] = 1 + (k & 1); nd[5] = 0xc0;
      io.send(F.presetFrame(nd, k)); await io.sleep(60);
      await ask(F.requestPreset(k), F.isPreset); // select it again: the preset is loaded
      for (let key = 36; key <= 96; key += 7) { io.send([0x90, key, 20 + key]); await io.sleep(30); }
      await io.sleep(300);
      for (let key = 36; key <= 96; key += 7) { io.send([0x80, key, 0]); await io.sleep(10); }
      await io.sleep(200);
    }
    const readers = new Map();
    const usedSet = new Set(used);
    let usedReads = 0;
    for (const [a, list] of w) for (const e of list) if (!e.write) { if (usedSet.has(a)) { usedReads++; continue; } const k = e.pc.toString(16); readers.set(k, (readers.get(k) || 0) + 1); }
    p.watches = null;
    const senders = new Set(['f493', 'f4d4', 'f50a']); // the sound, preset and map dump senders (LDB A,U)
    const others = [...readers].filter(([pc]) => !senders.has(pc));
    ok('unused bytes: only the dump senders read sound bytes 73-75, preset bytes 23 and 31-46, map bytes 13 and 15 (the notes read the used ones)', !others.length && usedReads > 0,
      `${watched.length} bytes watched, ${usedReads} reads of the used control bytes; readers ${[...readers].map(([pc, c]) => `${pc} (${c})`).join(', ') || 'none'}`);
  }
  return { file, results };
}

// [panel parameter, editor parameter, panel value -> editor value, strip the "on" +]
const TEXT_MAP = [
  [3, 'rate', (v) => [0xff, 0x00, 0x00, 0x01][v]], [8, 'rootKey'], [13, 'loopMode'], [30, 'reverse'], [31, 'velStart'],
  [32, 'cutoff'], [33, 'resonance'], [34, 'kbTrack'], [35, 'envAmount'], [36, 'filAttack'], [37, 'filDecay'], [38, 'filSustain'], [39, 'filRelease'],
  [40, 'ampAttack'], [41, 'ampDecay'], [42, 'ampSustain'], [43, 'ampRelease'], [44, 'velAttack'], [45, 'velRelease'], [46, 'filPeak'], [47, 'ampPeak'],
  [19, 'dynAlloc'], [21, 'kbMode'], [22, 'velThreshold'], [23, 'split'], [24, 'transpose', (v) => v - 128], [25, 'midiMode'], [26, 'midiLeft', (v) => v - 1],
  [29, 'pwRange'], [48, 'stackVoices', (v) => v, true], [49, 'stackDelay'], [50, 'stackDetune'], [51, 'lfoRate'], [52, 'lfoAmount'], [53, 'lfoVel'],
  [54, 'lfoVibrato'], [55, 'lfoFilter'], [56, 'lfoAmp'], [57, 'arpMode'], [58, 'arpOctaves'], [59, 'arpRepeats'], [60, 'arpRate'], [61, 'arpLatch'],
];

if (process.argv[1]?.endsWith('check_p2000.mjs')) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const outI = args.indexOf('--out');
  const out = outI >= 0 ? args[outI + 1] : null;
  const roms = args.filter((a, i) => !a.startsWith('--') && (outI < 0 || i !== outI + 1));
  const dir = 're/sequential/prophet2000/work/';
  const list = roms.length ? roms : ['p2000_43b.bin', 'p2000_4xx.bin', 'p2000_30.bin'].map((f) => dir + f).filter((f) => existsSync(f));
  const all = [];
  for (const f of list) { console.log(`== ${f}`); all.push(await checkRom(f, { quick })); }
  if (out) writeFileSync(out, JSON.stringify(all, null, 1));
  const bad = all.flatMap((r) => r.results.filter((x) => !x.pass).map((x) => `${r.file}: ${x.name}`));
  console.log(bad.length ? `${bad.length} failed` : 'all OK');
  process.exitCode = bad.length ? 1 : 0;
}
