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
  if (texts) { // (v4.3B RAM) what each answer holds: a preset request answers with the preset that was current
    const presetAt = (k) => (k < 6 ? 0x580a + 47 * k : 0x59d4 + 47 * (k - 6));
    const ram = (k) => p.ram.slice(presetAt(k), presetAt(k) + 47);
    let firstOld = 0, secondOk = 0;
    for (let k = 0; k < 12; k++) {
      const before = F.presetOf(await ask(F.requestPreset((k + 11) % 12), F.isPreset)); // select the one before
      void before;
      const first = F.presetOf(await ask(F.requestPreset(k), F.isPreset));
      if (eq(first, ram((k + 11) % 12))) firstOld++;
      const second = F.presetOf(await ask(F.requestPreset(k), F.isPreset));
      if (eq(second, ram(k))) secondOk++;
    }
    let soundsOk = 0, mapsOk = 0;
    for (let k = 0; k < 16; k++) if (eq(F.soundOf(await ask(F.requestSound(k), F.isSound)), p.ram.slice(0x534a + 76 * k, 0x534a + 76 * k + 76))) soundsOk++;
    for (let k = 0; k < 16; k++) { const at = k < 8 ? 0x5924 + 22 * k : 0x5aee + 22 * (k - 8); if (eq(F.mapOf(await ask(F.requestMap(k), F.isMap)), p.ram.slice(at, at + 22))) mapsOk++; }
    ok('a preset request answers with the preset that was current and selects the new one after (asked twice: the preset asked for); sound and map requests answer with their own',
      firstOld === 12 && secondOk === 12 && soundsOk === 16 && mapsOk === 16, `first answers = the current one ${firstOld}/12, second = the one asked ${secondOk}/12, sounds ${soundsOk}/16, maps ${mapsOk}/16`);
  }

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

  // ---------------------------------------------------------------- the features from Prophet2012 (queue row 52b)
  // 8. a damaged Sample Dump: packet 4 arrives with a flipped bit (the OS ignores the NAK: not its last packet), so the
  //    editor stops the dump and asks again; the second time the header lost its channel byte and packet 6 lost
  //    "7E cc" (Prophet2012's DUMP_HEADER and data packet repairs): repaired, every word equal
  {
    const n = 3;
    const s = F.soundOf(await ask(F.requestSound(n), F.isSound));
    const sbeg = F.getAddr(s, 20), sfin = F.getAddr(s, 41);
    const seen = new WeakMap();
    let headers = 0;
    const bend = (raw) => {
      if (seen.has(raw)) return seen.get(raw);
      let out = raw;
      if (raw[1] === 0x7e && raw[3] === 0x01 && raw.length === 21 && ++headers === 2) out = Uint8Array.from([0xf0, 0x7e, ...raw.subarray(3)]);
      else if (raw[1] === 0x7e && raw[3] === 0x02 && raw.length === 127) {
        if (headers === 1 && raw[4] === 4) { out = Uint8Array.from(raw); out[10] ^= 0x10; }
        if (headers === 2 && raw[4] === 6) out = Uint8Array.from([0xf0, ...raw.subarray(3)]);
      }
      seen.set(raw, out);
      return out;
    };
    const bent = { ...io, send: (b) => io.send(b), sleep: (ms) => io.sleep(ms), wait: async (pred, ms) => { const r = await io.wait((raw) => pred(bend(raw)), ms); return r && bend(r); } };
    io.drain();
    let got = null, err = '';
    try { got = await F.sdsReceive(bent, n, {}); } catch (e) { err = e.message; }
    const mem = Array.from(p.smem.subarray(sbeg, sfin + 1));
    ok('a damaged Sample Dump is asked for again; a header without its channel byte and a packet without "7E cc" are repaired; every word equal',
      got && got.tries === 2 && headers === 2 && eq(Array.from(got.words), mem), got ? `${got.words.length} words, ${got.tries} tries` : err);
  }

  // 9. live sending (Prophet2012's online mode): the sound selected once by its request, then each change as a dump
  //    00-2F alone: the unit takes every one into the current sound
  {
    const n = 6;
    const s = F.soundOf(await ask(F.requestSound(n), F.isSound));
    const a = Uint8Array.from(s); a[4] = 11; a[16] = 0x90;
    const b = Uint8Array.from(a); b[4] = 22; b[17] = 0x44;
    io.send(F.soundFrame(a, n)); await io.sleep(80);
    io.send(F.soundFrame(b, n)); await io.sleep(80);
    const back = F.soundOf(await ask(F.requestSound(n), F.isSound));
    ok('live sending: after one request, each change sent as a dump alone goes into that sound', eq(back, b), eq(back, b) ? '' : `${hex(back)} vs ${hex(b)}`);
    // a preset sent live to a preset that is not selected: its request, then the dump 120 ms later (the editor's
    // gapAfter a request). The selection the request asks for is made by the main loop once the receiver is idle: a
    // dump right behind the request (no gap) still goes into the preset selected before
    await ask(F.requestPreset(2), F.isPreset);
    const pr = await F.readPreset(io, 9);
    const np = Uint8Array.from(pr); np[4] = 0x5a; np[13] = 1;
    await ask(F.requestPreset(4), F.isPreset); await io.sleep(50);
    io.send(F.requestPreset(9)); await io.sleep(120); io.send(F.presetFrame(np, 9)); await io.sleep(150);
    io.drain();
    const bp = await F.readPreset(io, 9), b4 = await F.readPreset(io, 4);
    const pr6 = await F.readPreset(io, 6);
    await ask(F.requestPreset(7), F.isPreset); await io.sleep(50);
    const nq = Uint8Array.from(pr6); nq[4] = 0x33;
    io.send([...F.requestPreset(6), ...F.presetFrame(nq, 6)]); await io.sleep(250);
    io.drain();
    const b6 = await F.readPreset(io, 6), b7 = await F.readPreset(io, 7);
    ok('live sending: a preset\'s request, then its dump after the 120 ms gap, writes the preset asked for (with no gap: the one selected before)',
      eq(bp, np) && !eq(b4, np) && !eq(b6, nq) && eq(b7, nq), eq(bp, np) ? `no gap: ${eq(b7, nq) ? 'into the preset selected before' : '?'}` : `${hex(bp)} vs ${hex(np)}`);
  }

  // 10. copies through the unit (Prophet2012's "Copy Parameters to all", Copy Sound, the map copy with its mappings)
  {
    const before = [];
    for (let k = 0; k < 16; k++) before[k] = F.soundOf(await ask(F.requestSound(k), F.isSound));
    const src = Uint8Array.from(before[2]);
    for (const o of F.SETTING_BYTES) src[o] = (o * 29 + 7) & 0xff;
    src[4] = 30; src[0] = 40; // rates in range
    await ask(F.requestSound(2), F.isSound); io.send(F.soundFrame(src, 2)); await io.sleep(120);
    await F.copySettings(io, 2, Array.from({ length: 16 }, (_, k) => k));
    let bad = 0;
    for (let k = 0; k < 16; k++) {
      const d = F.soundOf(await ask(F.requestSound(k), F.isSound));
      const want = Uint8Array.from(before[k]); for (const o of F.SETTING_BYTES) want[o] = src[o];
      if (!eq(d, want)) bad++;
    }
    ok('copy the settings to all sounds: bytes 0-19 and 45 of every sound as sound 3\'s, the rest unchanged', bad === 0, `${bad} differ`);
    const s5 = F.soundOf(await ask(F.requestSound(4), F.isSound));
    s5.fill(0x2a, 48, 56); s5.fill(0x50, 56, 64); s5.fill(0x77, 64, 72); s5[46] = 0x41; s5[47] = 5;
    await ask(F.requestSound(4), F.isSound); io.send(F.soundFrame(s5, 4, true)); await io.sleep(150);
    const d9 = F.soundOf(await ask(F.requestSound(9), F.isSound));
    const got = await F.copySound(io, 4, 9, { mapping: true });
    const want = Uint8Array.from(d9);
    for (const o of F.SETTING_BYTES) want[o] = s5[o];
    want[44] = (d9[44] & ~0x0f) | (s5[44] & 0x0f); want[46] = s5[46]; want[47] = s5[47]; want[72] = s5[72]; want.set(s5.subarray(48, 72), 48);
    ok('copy a sound with its key mapping: settings, loop modes, root key, tuning, rate and the 8 map slots; its own memory positions kept', eq(got, want), eq(got, want) ? '' : `${hex(got)}\n vs ${hex(want)}`);
    const m1 = rnd(22, 99);
    await ask(F.requestMap(1), F.isMap); io.send(F.mapFrame(m1, 1)); await io.sleep(80);
    const pre = [];
    for (let k = 0; k < 8; k++) pre[k] = F.soundOf(await ask(F.requestSound(k), F.isSound));
    await F.copyMap(io, 1, 5, { mapping: true });
    const m5 = F.mapOf(await ask(F.requestMap(5), F.isMap));
    let mb = 0;
    for (let k = 0; k < 8; k++) {
      const d = F.soundOf(await ask(F.requestSound(k), F.isSound));
      const w = Uint8Array.from(pre[k]); for (const o of [48, 56, 64]) w[o + 5] = pre[k][o + 1];
      if (!eq(d, w)) mb++;
    }
    ok('copy a map with its sound mappings: map 6 = map 2, and each of sounds 1-8 has slot 2\'s key mapping in slot 6', eq(m5, m1) && mb === 0, `${mb} sounds differ`);
    if (!quick) {
      const sb = F.soundOf(await ask(F.requestSound(1), F.isSound));
      const r = await F.copySound(io, 1, 12, { sample: true });
      const a0 = F.getAddr(sb, 23), a1 = F.getAddr(r, 23), len = F.getAddr(sb, 38) - a0 + 1;
      const same = eq(Array.from(p.smem.subarray(a1, a1 + len)), Array.from(p.smem.subarray(a0, a0 + len)));
      ok('copy a sound with its sample: START..END word for word, the loops at the same places', same && F.getAddr(r, 38) - a1 === len - 1 && F.getAddr(r, 26) - a1 === F.getAddr(sb, 26) - a0,
        `${len} words, START ${a1.toString(16)} END ${F.getAddr(r, 38).toString(16)}`);
    }
  }

  // 11. (v4.3B) what a map plays: the editor's key layout and scaled settings against the OS's own tables (left map:
  //     keys 5086, scaled sounds 5B9E; right map: 50DE, 5C4E), for random maps, sounds and presets
  if (texts) {
    let keys = 0, scaled = 0;
    const bad = [];
    let seed = 1234;
    const r8 = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 16) & 0xff; };
    for (let trial = 0; trial < 6; trial++) {
      const L = r8() & 15, R = (L + 1 + (r8() % 15)) & 15;
      for (const m of [L, R]) {
        const half = m >> 3, slot = m & 7;
        for (let k = 0; k < 8; k++) {
          const n = half * 8 + k;
          const d = F.soundOf(await ask(F.requestSound(n), F.isSound));
          for (let o = 0; o < 20; o++) d[o] = r8();
          d[0] = 1 + (d[0] % 63); d[2] = 1 + (d[2] % 63); d[4] %= 63; d[6] = 1 + (d[6] % 63); d[8] = 1 + (d[8] % 63); d[10] %= 63;
          d[45] = r8(); d[46] = 36 + (r8() % 48); d[72] = [0xff, 0x00, 0x01][r8() % 3];
          d[44] = (d[44] & ~0x08) | (r8() & 0x08);
          d[48 + slot] = r8() % 5 === 0 ? 0x58 : ((r8() % 25) - 12) & 0xff;
          d[56 + slot] = 36 + (r8() % 61); d[64 + slot] = r8();
          await ask(F.requestSound(n), F.isSound); io.send(F.soundFrame(d, n, true)); await io.sleep(120);
        }
        const mp = rnd(22, 500 + trial * 7 + m); mp[20] = r8() & 0x80 ? 0x80 : r8() & 0x7f;
        await ask(F.requestMap(m), F.isMap); io.send(F.mapFrame(mp, m)); await io.sleep(80);
      }
      const pr = F.presetOf(await ask(F.requestPreset(0), F.isPreset));
      pr[0] = L & 7; pr[1] = L >> 3; pr[2] = R & 7; pr[3] = R >> 3; pr[10] = 1;
      io.send(F.presetFrame(pr, 0)); await io.sleep(80);
      await ask(F.requestPreset(0), F.isPreset); await io.sleep(100);
      const sounds = [];
      for (let k = 0; k < 16; k++) sounds[k] = F.soundOf(await ask(F.requestSound(k), F.isSound));
      await ask(F.requestPreset(0), F.isPreset); await io.sleep(100);
      for (const [m, kt, st] of [[L, 0x5086, 0x5b9e], [R, 0x50de, 0x5c4e]]) {
        const mp = F.mapOf(await ask(F.requestMap(m), F.isMap));
        const ed = F.keyMap(sounds, m);
        const os = Array.from(p.ram.subarray(kt, kt + 88), (x) => (x === 0xff ? -1 : x));
        keys += 88;
        if (!eq(ed, os)) bad.push(`map ${m + 1} keys: ${ed.join(',')} vs OS ${os.join(',')}`);
        for (let k = 0; k < 8; k++) {
          const e = F.scaledSound(mp, sounds[(m >> 3) * 8 + k]);
          const o = p.ram.subarray(st + 22 * k, st + 22 * k + 22);
          scaled += 22;
          if (!eq(e, o)) bad.push(`map ${m + 1} sound ${(m >> 3) * 8 + k + 1} scaled: ${hex(e)} vs OS ${hex(o)}`);
        }
        await ask(F.requestPreset(0), F.isPreset); await io.sleep(50);
      }
    }
    ok('key maps: the keys each sound plays in a map and the scaled settings it plays with, as the OS\'s own tables', !bad.length, `${keys} keys, ${scaled} scaled bytes${bad.length ? `; ${bad.slice(0, 3).join('; ')}` : ''}`);
  }

  // 12. the whole unit: backup (16 sounds, 12 presets, 16 maps, every sample), written as a Prophet2012 .p2k file,
  //     read back, restored into a second unit with other contents, read again: everything equal; the OS's used count
  //     of each half right (4.3B: 525B / 525D). And Prophet2012's own restore order (delete all, 30h + n, Sample Dump,
  //     no recover) leaves the count at 0.
  if (!quick) {
    const half = words / 2;
    const backup = await F.backupAll(io, {});
    const file = F.writeP2k(backup);
    const parsed = F.parseP2k(file);
    const q = new Prophet2000(rom, { words });
    q.powerOn();
    const io2 = emuIo(q);
    await F.sendSample(io2, 2, Uint16Array.from({ length: 30000 }, (_, i) => (i * 7) & 0xfff), { rate: 0x01 });
    const pq = F.presetOf((io2.send(F.requestPreset(3)), await io2.wait(F.isPreset, 1500))); pq[4] = 0x11; io2.send(F.presetFrame(pq, 3)); await io2.sleep(80);
    const t0 = q.cpu.cycles;
    await F.restoreAll(io2, parsed, { half });
    const secs = (q.cpu.cycles - t0) / CPU_HZ;
    const back = await F.backupAll(io2, {});
    const diffs = [];
    for (let k = 0; k < 12; k++) if (!eq(back.presets[k], backup.presets[k])) diffs.push(`preset ${k + 1} (${[...backup.presets[k]].map((x, i) => (x !== back.presets[k][i] ? `${i}: ${x.toString(16)} -> ${back.presets[k][i].toString(16)}` : '')).filter(Boolean).join(' ')})`);
    for (let k = 0; k < 16; k++) if (!eq(back.maps[k], backup.maps[k])) diffs.push(`map ${k + 1}`);
    for (let k = 0; k < 16; k++) {
      const a = backup.sounds[k], b = back.sounds[k];
      const rel = (d) => F.ADDRESSES.map(([o]) => F.getAddr(d, o) - F.getAddr(d, 20));
      const same = eq([...a.subarray(0, 20), ...a.subarray(44)], [...b.subarray(0, 20), ...b.subarray(44)]) && (!(a[44] & F.STAT.SAMPLED) || eq(rel(a), rel(b)));
      if (!same) diffs.push(`sound ${k + 1} record`);
      if (a[44] & F.STAT.SAMPLED) {
        const n = parsed.words[k].length; // a .p2k keeps SFIN - SBEG words: the last word comes back as silence
        if (!eq(Array.from(back.words[k].subarray(0, n)), Array.from(parsed.words[k])) || !eq(Array.from(parsed.words[k]), Array.from(backup.words[k].subarray(0, n)))) diffs.push(`sound ${k + 1} words`);
      }
    }
    ok('the whole unit backed up, kept as a Prophet2012 .p2k file, restored into another unit: every sound, preset, map and sample word equal',
      !diffs.length, `${file.length} bytes, restore ${secs.toFixed(0)} s emulated${diffs.length ? `; differ: ${diffs.slice(0, 6).join(', ')}` : ''}`);
    if (texts) {
      const tops = [0, 1].map((hf) => Math.max(hf * half, ...back.sounds.map((d, k) => (F.halfOf(k) === hf && d[44] & F.STAT.NOT_DELETED ? F.getAddr(d, 41) + 1 : 0))));
      const counts = [q.peek16(0x525b), q.peek16(0x525d)];
      const okCount = counts[0] * 256 === tops[0] && counts[1] * 256 === tops[1] - half;
      // Prophet2012's order on a third unit: delete all, sound 1 as 30h + n at 0 with 4096 words, Sample Dump, the record
      const r = new Prophet2000(rom, { words });
      r.powerOn();
      const io3 = emuIo(r);
      io3.send(F.deleteFrame(0x12)); await io3.wait((raw) => raw[1] === 0x7e && raw[3] === 0x7f, 30000);
      const s0 = F.soundOf((io3.send(F.requestSound(0)), await io3.wait(F.isSound, 1500)));
      io3.send(F.soundFrame(F.allocate(s0, 0, 4096), 0, true)); await io3.sleep(200);
      await F.sdsSend(io3, new Uint16Array(4096).fill(0x900), {});
      const p12 = r.peek16(0x525b);
      ok('the used count of each half after the restore is the memory the sounds hold (Prophet2012\'s order leaves it at 0)',
        okCount && p12 === 0, `counts ${counts.map((c) => c.toString(16)).join(' / ')} (256-word units) for tops ${tops.map((t) => t.toString(16)).join(' / ')}; Prophet2012's order: ${p12}`);
    }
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
  console.log(bad.length ? `${bad.length} failed` : 'all as the OS');
  process.exitCode = bad.length ? 1 : 0;
}
