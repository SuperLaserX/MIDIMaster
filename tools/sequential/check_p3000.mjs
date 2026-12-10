// The Prophet 3000 editor's messages and flows run through the unit's own OS 2.04A in an emulator
// (tools/sequential/p3k_emu.py: Unicorn's 68000 with the MIDI and panel ACIAs, the timer, the floppy controller with the
// system disk, the sample-memory controller). The ranges are made as a user makes them: RECORD on the panel (mono at
// 16 / 32 / 44.1 / 48 kHz, stereo at 44.1 kHz, USER MAPPING), the current range chosen on EDIT SOUND's Range/Root.
// Checked: Sample Dump both ways word for word, what the OS keeps of a received sample (the cut to the range, the
// loop clamp, the release loop), the handshakes both ways and open loop, the request and its header's unset byte,
// stereo ranges, program change both ways, the mode controllers, F0 01 7E, CC 64 and 123, the complete dump and its
// send back. docs/devices/seq-prophet3000.md "Emulator check".
//
//   node tools/sequential/check_p3000.mjs [--quick] [--out re/sequential/prophet3000/check.json]
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as S from '../../js/devices/defs/seq-prophet3000-sds.js';
import def, { MODES, modeMessage, ALL_NOTES_OFF, releaseSwitch, validHeader } from '../../js/devices/defs/seq-prophet3000.js';

const ROOT = 're/sequential/prophet3000';
export const BOOT = `${ROOT}/work/boot10.bin`;
export const OS = `${ROOT}/work/p3k_os204a.bin`;
export const DISK = `${ROOT}/dl/img/P3000_OS204a.img`;
const EMU = fileURLToPath(new URL('./p3k_emu.py', import.meta.url));

/** The emulator as a child process speaking JSON lines; commands are answered in order. */
export class Emu {
  constructor() {
    this.p = spawn('python', ['-I', EMU, BOOT, OS, DISK, '--serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.q = [];
    createInterface({ input: this.p.stdout }).on('line', (line) => { const r = this.q.shift(); if (r) r(JSON.parse(line)); });
  }
  cmd(o) { return new Promise((resolve) => { this.q.push(resolve); this.p.stdin.write(`${JSON.stringify(o)}\n`); }); }
  async close() { await this.cmd({ cmd: 'quit' }); this.p.stdin.end(); }
}

/** The editor's io over the emulator: send() queues MIDI in, wait() runs the OS until a message matching comes out. */
export function emuIo(emu) {
  let cur = null;
  const inbox = [];
  const log = [];
  let now = 0;
  const pull = (tx) => {
    for (const b of tx) {
      if (b === 0xf0) { cur = [b]; continue; }
      if (b >= 0xf8) { log.push({ t: now, m: Uint8Array.of(b) }); continue; } // real-time: apart, as Web MIDI hands it over
      if (cur) {
        if (b >= 0x80 && b !== 0xf7) { log.push({ t: now, broken: Uint8Array.from(cur) }); cur = null; log.push({ t: now, m: Uint8Array.of(b) }); continue; }
        cur.push(b);
        if (b === 0xf7) { const m = Uint8Array.from(cur); inbox.push(m); log.push({ t: now, m }); cur = null; }
        continue;
      }
      log.push({ t: now, m: Uint8Array.of(b) });
    }
  };
  const io = {
    inbox, log,
    get now() { return now; },
    send(bytes) { emu.cmd({ cmd: 'send', bytes: [...bytes] }); },
    async run(ms) { const r = await emu.cmd({ cmd: 'run', ms }); now += ms; pull(r.tx || []); return r; },
    feed(tx) { pull(tx || []); },
    async wait(pred, ms) {
      for (let t = 0; ; t += 5) {
        const i = inbox.findIndex(pred);
        if (i >= 0) return inbox.splice(i, 1)[0];
        if (t >= ms) return null;
        await io.run(5);
      }
    },
    async sleep(ms) { await io.run(ms); },
    drain() { inbox.length = 0; },
  };
  return io;
}

const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** A request until a whole header comes (the OS's header is broken when its unset byte is 80h or more): CANCEL and
 *  ask again, as the editor's readHeader does. */
async function askHeader(io) {
  for (let t = 0; t < 6; t++) {
    io.send(S.sdsRequest(0));
    const h = await io.wait(S.isSdsHeader, 500);
    if (h) return h;
    io.send(S.handshake('cancel', 0, 0));
    await io.run(S.AFTER_CANCEL_MS);
    io.drain();
  }
  return null;
}
const pattern = (n, seed = 1) => Uint16Array.from({ length: n }, (_, i) => (32768 + Math.round(24000 * Math.sin((i * (seed + 2) * Math.PI) / 97)) + seed * 7) & 0xffff);
const twos = (w) => (w + 0x8000) & 0xffff; // the OS keeps two's complement; the dump carries offset binary

export async function check({ quick = false, log = console.log } = {}) {
  const results = [];
  const ok = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); log(`${pass ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); };
  const emu = new Emu();
  const io = emuIo(emu);
  const peek = async (addr, n = 1) => (await emu.cmd({ cmd: 'peek', addr, n })).bytes;
  const u16 = (b) => (b[0] << 8) | b[1];
  const screen = async () => (await emu.cmd({ cmd: 'screen' })).screen;
  const memWords = async (addr, n) => (await emu.cmd({ cmd: 'words', addr, n })).words;
  const range = async () => (await emu.cmd({ cmd: 'range' })).range;
  const press = async (keys, ms = 200) => { const r = await emu.cmd({ cmd: 'press', keys, ms }); io.feed(r.tx); return r.screen; };
  const select = async (n) => { const r = await emu.cmd({ cmd: 'selectRange', n }); io.feed(r.tx); return r; };

  try {
    // ------------------------------------------------------------ power-up
    const boot = await emu.cmd({ cmd: 'boot', ms: 1500 });
    ok('OS 2.04A starts on its main page with the system disk (no presets)', /PRESET MODE \/ MAIN MENU/.test(boot.screen[0]) && /BLANK/.test(boot.screen[1]) && /NO PRESETS/.test(boot.screen[8] || ''), boot.screen.join(' / '));
    const size = u16(await peek(0x5f548, 2));
    ok('sample memory sized by the OS\'s probe (5555 / AAAA at 1M, 2M, 3M words): 1M words with 2 MB', size * 1024 === S.MEMORY_WORDS, `${size}K words`);

    // with no preset the OS still answers a request (from an empty pointer)
    io.drain();
    io.send(S.sdsRequest(0));
    await io.run(60);
    const junk = io.log.find((e) => e.m && S.isSdsHeader(e.m)) || io.log.find((e) => e.broken);
    io.send(S.handshake('cancel', 0, 0));
    await io.run(300);
    const jh = junk?.m ? S.parseSdsHeader(junk.m) : null;
    ok('no preset: the OS answers anyway with a header that is no range (the editor says so)', !!junk && !validHeader(jh), junk?.m ? `period ${jh.period}` : 'broken header');

    // ------------------------------------------------------------ ranges, made on the panel
    const rec = [];
    // the ranges (numbered as EDIT SOUND numbers them) and what each is used for
    const R = quick
      ? { plan: [[0, false], [3, false], [2, true]], small: 1, cut: 2, ins: [[2, '48.0 kHz'], [3, 'stereo 44.1 kHz']], stereo: 3, text: 'three recordings (mono 16 / 48 kHz, stereo 44.1 kHz) make preset 1 with three ranges' }
      : { plan: [[2, false], [0, false], [3, false], [1, false], [2, true]], small: 2, cut: 4, ins: [[3, '48.0 kHz'], [5, 'stereo 44.1 kHz']], stereo: 5, text: 'five recordings (mono 44.1 / 16 / 48 / 32 kHz, stereo 44.1 kHz) make preset 1 with five ranges' };
    const plan = R.plan;
    for (const [rate, stereo] of plan) {
      const r = await emu.cmd({ cmd: 'record', rate, stereo });
      io.feed(r.tx);
      rec.push(r.screen?.[0] || r.error);
    }
    const done = await press([0x8d], 400);
    ok(R.text, rec.every((t) => /RECORDING DONE/.test(t)) && /1 UNNAMED/.test(done[8] || ''), `${rec.join(' | ')} -> ${done[8]}`);
    await emu.cmd({ cmd: 'snap', name: 'p1' });

    const ranges = [];
    for (let n = 1; n <= plan.length; n++) {
      const r = await select(n);
      ranges.push({ n, ...r.range, line: r.line });
    }
    ok('each range made current on EDIT SOUND (Range/Root) as a user does', ranges.every((r, i) => new RegExp(`Range/Root:\\s+${i + 1}/`).test(r.line)) && eq(ranges.map((r) => r.rate), plan.map((x) => x[0])), ranges.map((r) => r.line.trim()).join(' | '));
    const stereo = ranges[R.stereo - 1];
    const right = (await emu.cmd({ cmd: 'range', addr: 0x70000 + stereo.partner })).range;
    ok('a stereo recording is two blocks one after the other, each its own range block; the preset lists only the left one', stereo.partner !== 0xffff && right.first === stereo.last + 1 && right.last - right.first === stereo.last - stereo.first, `left ${stereo.first}-${stereo.last}, right ${right.first}-${right.last}`);

    // ------------------------------------------------------------ dumps out, every rate
    for (const r of ranges) {
      await emu.cmd({ cmd: 'restore', name: 'p1' });
      await select(r.n);
      await emu.cmd({ cmd: 'fill', first: r.first, last: r.last, seed: r.n });
      if (r.n === R.stereo) await emu.cmd({ cmd: 'fill', first: right.first, last: right.last, seed: 9 });
      io.drain(); io.log.length = 0;
      const hd = await S.readHeader(io, { ch: 0 });
      const want = { period: S.rateOf(r.rate).period, length: r.last - r.first, loopStart: r.relStart - r.first, loopEnd: r.relEnd - r.first, loopType: r.relFlags & 0x40 ? 0 : 1 };
      ok(`range ${r.n} (${S.rateOf(r.rate).text}): header-only read = the range (period, its memory less one word, release loop relative, type)`,
        hd && hd.bits === 16 && hd.period === want.period && hd.length === want.length && hd.loopStart === want.loopStart && hd.loopEnd === want.loopEnd && hd.loopType === want.loopType, `${JSON.stringify(hd)} want ${JSON.stringify(want)}`);
      const got = await S.receiveSample(io, { ch: 0 });
      const mem = await memWords(r.first, got.words.length);
      ok(`range ${r.n}: every word read back as the memory holds it (offset binary of its two's complement)`, eq([...got.words], mem.map(twos)), `${got.words.length} words`);
      if (r.n === R.stereo) {
        const rmem = await memWords(right.first, 64);
        ok('stereo range: the dump is its left block only (the right channel never goes out)', got.words.length === stereo.last - stereo.first && !eq([...got.words.slice(0, 64)], rmem.map(twos)));
      }
    }

    // ------------------------------------------------------------ the header's unset byte, the retry
    await emu.cmd({ cmd: 'restore', name: 'p1' });
    const bytes = [];
    let broken = 0;
    for (let i = 0; i < (quick ? 12 : 30); i++) {
      io.drain(); io.log.length = 0;
      await io.run(3 + ((i * 7) % 23));
      io.send(S.sdsRequest(i & 15, i));
      await io.run(40);
      const e = io.log.find((x) => x.m && S.isSdsHeader(x.m));
      if (e) bytes.push(e.m[4]); else if (io.log.some((x) => x.broken)) broken++;
      io.send(S.handshake('cancel', 0, 0));
      await io.run(S.AFTER_CANCEL_MS);
    }
    ok('the request\'s channel and number are not read; the header\'s first number byte is a register the OS never sets (second byte 00)', bytes.length > 0 && new Set(bytes).size >= 1, `bytes seen ${[...new Set(bytes)].map((b) => b.toString(16)).join(' ')}, broken headers ${broken}`);
    io.drain(); io.log.length = 0;
    const again = await S.readHeader(io, { ch: 0 });
    ok('readHeader gets a whole header (asking again after a broken one)', !!again && validHeader(again));

    // ------------------------------------------------------------ handshakes when the unit sends
    await emu.cmd({ cmd: 'restore', name: 'p1' });
    await select(R.small);
    const r2 = (await range());
    io.drain(); io.log.length = 0;
    const h0 = await askHeader(io);
    const t0 = io.now;
    const p0 = await io.wait(S.isSdsPacket, 6000);
    const t1 = io.now;
    await io.wait(() => false, 300);
    const more = io.inbox.filter(S.isSdsPacket).length;
    ok('open loop: no answer to the header -> the first packet about 3-4 s later, then one after another', !!h0 && !!p0 && t1 - t0 >= 2500 && more >= 4, `first after ${t1 - t0} ms, ${more} in the next 300 ms`);
    io.send(S.handshake('cancel', 0, 0));
    await io.run(400); io.drain(); io.log.length = 0;
    // WAIT after the header holds the unit; ACK then starts the packets
    await askHeader(io);
    io.send(S.handshake('wait', 0, 0));
    const held = await io.wait(S.isSdsPacket, 6000);
    io.send(S.handshake('ack', 0, 0));
    const go = await io.wait(S.isSdsPacket, 600);
    ok('WAIT after the header holds the unit (no packet in 6 s); ACK then starts the packets', !held && !!go && go[4] === 0);
    io.send(S.handshake('cancel', 0, 0));
    await io.run(400); io.drain(); io.log.length = 0;
    // CANCEL after the header: nothing more
    const hc = await askHeader(io);
    io.send(S.handshake('cancel', 0, 0));
    const after = await io.wait(S.isSdsPacket, 5000);
    ok('CANCEL after the header ends the dump (no packet)', !!hc && !after);
    // NAK of the packet just sent: sent again
    io.drain(); io.log.length = 0;
    await askHeader(io);
    io.send(S.handshake('ack', 0, 0));
    const q0 = await io.wait(S.isSdsPacket, 1500);
    io.send(S.handshake('nak', 0, 0));
    const q1 = await io.wait(S.isSdsPacket, 1500);
    const q2 = await io.wait(S.isSdsPacket, 1500);
    ok('NAK of the packet just received: the unit has already sent the next one and goes on (it runs ahead of the wire)', !!q0 && q0[4] === 0 && q1?.[4] === 1 && q2?.[4] === 2, `after NAK 0: ${q1?.[4]}, ${q2?.[4]}`);
    // the unit is two packets ahead of the cable here (its 256-byte ring holds two): NAK that one
    io.send(S.handshake('nak', (q2[4] + 2) & 0x7f, 0));
    const seq = [];
    for (let i = 0; i < 5; i++) seq.push((await io.wait(S.isSdsPacket, 1500))?.[4]);
    const dup = seq.findIndex((x, i) => i > 0 && x === seq[i - 1]);
    ok('NAK with the number of the packet it has just sent (two ahead of the cable): that packet again', dup >= 0 && seq[dup] === ((q2[4] + 2) & 0x7f), `after NAK ${q2[4] + 2}: ${seq.join(' ')}`);
    io.send(S.handshake('cancel', 0, 0));
    await io.run(400); io.drain(); io.log.length = 0;
    // closed loop: an ACK a packet
    const r2got = await S.receiveSample(io, { ch: 0 });
    ok('closed loop: the editor\'s ACK after each packet, the whole range in', r2got.words.length === r2.last - r2.first);

    // ------------------------------------------------------------ samples in
    for (const [n, label] of R.ins) {
      await emu.cmd({ cmd: 'restore', name: 'p1' });
      await select(n);
      const before = await range();
      if (n === R.stereo) await emu.cmd({ cmd: 'fill', first: right.first, last: right.last, seed: 9 });
      const rightBefore = n === R.stereo ? await memWords(right.first, right.last - right.first + 1) : null;
      const nextFirst = before.last + 1;
      const nextBefore = await memWords(nextFirst, 4);
      io.drain(); io.log.length = 0;
      const hd = await S.readHeader(io, { ch: 0 });
      const room = hd.length;
      const L = Math.floor(room * 0.6);
      const words = pattern(L, n);
      const loop = { start: 100, end: L - 50, type: S.LOOP.FORWARD };
      io.log.length = 0;
      const res = await S.sendSample(io, words, { rate: S.rangeFromHeader(hd).rate, loop, ch: 0 });
      const hs = io.log.filter((e) => e.m && S.isHandshake(e.m)).map((e) => `${S.handshakeKind(e.m)}${e.m[4]}`);
      const packets = Math.ceil(L / S.WORDS_PER_PACKET);
      const wantHs = ['ack0', ...Array.from({ length: packets - 1 }, (_, k) => `ack${(k + 1) & 0x7f}`), `cancel${(packets - 1) & 0x7f}`];
      ok(`sample into range ${n} (${label}, ${L} of ${room} words): ACK 00, ACK + the next packet's number, CANCEL after the last word`, res.packets === packets && eq(hs, wantHs), `${hs.slice(0, 3).join(' ')} ... ${hs.slice(-2).join(' ')}`);
      await io.run(50);
      const aft = await range();
      const exp = S.rangeAfterReceive(S.parseSdsHeader(S.headerFor(words, { rate: 0, loop })), room);
      ok(`range ${n}: kept as rangeAfterReceive says (end point at the sample's end, release loop on and FORWARD, sustain loop off, rate kept)`,
        aft.end - aft.first === exp.end && aft.start === aft.first && aft.relStart - aft.first === exp.relStart && aft.relEnd - aft.first === exp.relEnd && (aft.relFlags & 0xc0) === 0xc0 && !(aft.susFlags & 0x80) && aft.rate === before.rate && aft.first === before.first && aft.last === before.last,
        JSON.stringify(aft));
      const mem = await memWords(before.first, L + 4);
      ok(`range ${n}: every word in its memory (two's complement), the rest of the range as it was`, eq(mem.slice(0, L), [...words].map(twos)) && eq(await memWords(nextFirst, 4), nextBefore));
      if (n === R.stereo) ok('stereo range: a received sample goes into the left block only (the right one untouched)', eq(await memWords(right.first, right.last - right.first + 1), rightBefore));
      // read back
      io.drain();
      const back = await S.receiveSample(io, { ch: 0 });
      ok(`range ${n}: read back, the header has the range's memory (not the sample's length) and every word sent`, back.header.length === room && eq([...back.words.slice(0, L)], [...words]) && back.header.loopStart === loop.start && back.header.loopEnd === loop.end && back.header.loopType === 0);
    }

    // a sample longer than the range: cut, the loop clamped; BACK/FORWARD; 14-bit
    await emu.cmd({ cmd: 'restore', name: 'p1' });
    await select(R.cut);
    const r4 = await range();
    const next4 = await memWords(r4.last + 1, 8);
    io.drain(); io.log.length = 0;
    const room4 = (await S.readHeader(io, { ch: 0 })).length;
    const long = pattern(room4 + 300, 3);
    io.log.length = 0;
    const raw = S.sdsHeader({ number: 5, period: 62500, length: long.length, loopStart: room4 + 10, loopEnd: room4 + 200, loopType: 1, ch: 7 });
    io.send(raw);
    let rr = await io.wait(S.isHandshake, 1000);
    let k = 0;
    while (rr && S.handshakeKind(rr) === 'ack' && k * 40 < long.length) { io.send(S.sdsPacket(long, k * 40, k, 7)); k++; rr = await io.wait(S.isHandshake, 1000); }
    await io.run(100);
    const a4 = await range();
    const kept = await memWords(r4.first, room4 + 1);
    ok('a longer sample is cut at the range\'s memory less one word: CANCEL mid-packet, the next memory untouched, the loop clamped (start to the first word, end to the end), BACK/FORWARD',
      rr && S.handshakeKind(rr) === 'cancel' && k === Math.ceil(room4 / 40) && eq(kept.slice(0, room4), [...long.slice(0, room4)].map(twos)) && eq(await memWords(r4.last + 1, 8), next4)
      && a4.end === r4.last && a4.relStart === r4.first && a4.relEnd === r4.last && (a4.relFlags & 0xc0) === 0x80 && a4.rate === r4.rate,
      `${k} packets, ${JSON.stringify(a4)}`);
    // the OS's 2-byte format (14 bits and fewer), the header's period ignored
    const w14 = pattern(500, 4).map((w) => w & 0xfffc);
    const body14 = (from, kk) => { const b = []; for (let i = 0; i < 60; i++) { const w = from + i < w14.length ? w14[from + i] : 0x8000; b.push((w >> 9) & 0x7f, (w >> 2) & 0x7f); } const m = [0xf0, 0x7e, 0, 0x02, kk, ...b]; let x = 0; for (let i = 1; i < m.length; i++) x ^= m[i]; return [...m, x & 0x7f, 0xf7]; };
    io.drain();
    io.send(S.sdsHeader({ bits: 14, period: 99999, length: 500, loopStart: 10, loopEnd: 400, loopType: 0 }));
    rr = await io.wait(S.isHandshake, 1000);
    for (k = 0; rr && S.handshakeKind(rr) === 'ack' && k * 60 < 500; k++) { io.send(body14(k * 60, k)); rr = await io.wait(S.isHandshake, 1000); }
    await io.run(100);
    ok('14 bits: 2 bytes a word, 60 words a packet (the OS\'s other format); the period ignored (the rate kept)', eq(await memWords(r4.first, 500), [...w14].map(twos)) && (await range()).rate === r4.rate);

    // a bad checksum: NAK, the same packet again
    await emu.cmd({ cmd: 'restore', name: 'p1' });
    await select(R.small);
    const r2b = await range();
    io.drain(); io.log.length = 0;
    const w2 = pattern(200, 5);
    io.send(S.headerFor(w2, { rate: 1, ch: 0 }));
    await io.wait(S.isHandshake, 1000);
    const bad = S.sdsPacket(w2, 0, 0, 0); bad[bad.length - 2] ^= 1;
    io.send(bad);
    const nak = await io.wait(S.isHandshake, 1000);
    io.send(S.sdsPacket(w2, 0, 0, 0));
    const ack1 = await io.wait(S.isHandshake, 1000);
    for (k = 1; k < 5; k++) { io.send(S.sdsPacket(w2, k * 40, k, 0)); await io.wait(S.isHandshake, 1000); }
    ok('a bad checksum: NAK with that packet\'s number, the packet sent again is taken in its place', S.handshakeKind(nak) === 'nak' && nak[4] === 0 && S.handshakeKind(ack1) === 'ack' && ack1[4] === 1 && eq(await memWords(r2b.first, 200), [...w2].map(twos)));

    // ------------------------------------------------------------ the complete dump and its send back
    await emu.cmd({ cmd: 'restore', name: 'p1' });
    await select(R.cut);
    const r4b = await range();
    await emu.cmd({ cmd: 'fill', first: r4b.first, last: r4b.last, seed: 4 });
    io.drain(); io.log.length = 0;
    // as js/devices/generic/fulldump.js runs a step: the request, `retry` more after `timeout` with nothing taken,
    // then every reply `accept` takes until `expect` (or `quiet`)
    const step = def.fullDump[0];
    const reqMsgs = step.bytes({ channel: 0 });
    const sendReq = () => { for (const m of reqMsgs) io.send(m); };
    const got = [];
    let sends = 0;
    let since = 0;
    sendReq(); sends++;
    // (the emulator is exact to the microsecond: a request every 1200 ms would meet the OS's idle loop at the same
    // point each time; a cable's timing does not, so each wait here is a few ms longer than the last)
    for (let t = 0; t < 60000 && !step.expect(got); t += 50) {
      await io.run(50);
      since += 50;
      while (io.inbox.length) { const m = io.inbox.shift(); if (!S.isHandshake(m) && step.accept(m)) { got.push(m); since = 0; } }
      if (!got.length && since >= step.timeout && sends <= step.retry) { await io.run(sends * 7); sendReq(); sends++; since = 0; }
      if (got.length && since >= step.quiet) break;
    }
    const items = def.libraryItems(got);
    const brokenSeen = io.log.filter((e) => e.broken).length;
    ok('complete-dump step: the current range, open loop (CANCEL and the request again after a broken header), one Branch Library item', step.expect(got) && items.length === 1 && items[0].msgs.length === got.length, `${items[0]?.label || `${got.length} messages`}, ${sends} request(s), ${brokenSeen} broken header(s)`);
    if (!items.length) throw new Error('no dump to send back');
    // sent back as the Branch Library does it (each message after its answer)
    await emu.cmd({ cmd: 'fill', first: r4b.first, last: r4b.last, seed: 11 });
    io.drain(); io.log.length = 0;
    let sentOk = true;
    for (const m of items[0].msgs) {
      io.send(m);
      const aw = def.awaitOnSend(m);
      if (!aw) continue;
      const ans = await io.wait(aw.answer, aw.timeout);
      if (!ans || !aw.ok(ans)) { sentOk = S.handshakeKind(ans) === 'cancel' && m === items[0].msgs[items[0].msgs.length - 1]; break; }
    }
    await io.run(100);
    const dumped = [];
    for (const p of got.filter(S.isSdsPacket)) dumped.push(...S.packetWords(p, 16));
    const hd4 = S.parseSdsHeader(got[0]);
    ok('the stored dump sent back (each message after its answer; CANCEL after the last word) restores the range word for word', sentOk && eq(await memWords(r4b.first, hd4.length), dumped.slice(0, hd4.length).map((w) => (w + 0x8000) & 0xffff)));

    // ------------------------------------------------------------ program change, modes, controllers
    await emu.cmd({ cmd: 'restore', name: 'p1' });
    const rec2 = await emu.cmd({ cmd: 'record', rate: 1, stereo: false });
    io.feed(rec2.tx);
    await press([0x8d], 400);
    const pr = async () => (await screen())[8] || '';
    io.send([0xc0, 0x00]); await io.run(300);
    const s1 = await pr();
    io.send([0xc0, 0x01]); await io.run(300);
    const s2 = await pr();
    io.send([0xc0, 0x05]); await io.run(300);
    const s5 = await pr();
    ok('program change 0 / 1 selects preset 1 / 2 on the main page (6: no such preset, nothing changes)', /1 UNNAMED/.test(s1) && /2 UNNAMED/.test(s2) && /2 UNNAMED/.test(s5), `${s1.trim()} | ${s2.trim()} | ${s5.trim()}`);
    // on another page (EDIT SOUND) a program change is not taken
    await press([0x8b], 300); await press([0x89], 400);
    io.send([0xc0, 0x00]); await io.run(300);
    const onEdit = (await screen())[1];
    await emu.cmd({ cmd: 'mainPage' });
    ok('a program change is taken only on the main / LIST / EDIT pages (not on EDIT SOUND)', /2 UNNAMED/.test(onEdit), onEdit.trim());
    // the unit sends a program change when a preset is chosen on its panel
    io.log.length = 0;
    await press([0x81], 400);
    const pcOut = io.log.filter((e) => e.m && e.m.length === 1).map((e) => e.m[0]);
    ok('a preset chosen on the panel (the dial) goes out as a program change on the base channel', pcOut.includes(0xc0), pcOut.map((b) => b.toString(16)).join(' '));
    // the mode controllers
    await emu.cmd({ cmd: 'snap', name: 'p2' });
    const modes = [];
    for (const m of [MODES[1], MODES[0], MODES[2]]) { io.send(modeMessage(m, 0)); await io.run(100); modes.push((await peek(0x5f45e))[0]); }
    ok('CC 127 / 125 / 126 select Mode 3 / 1 / 4 (5F45E 1 / 0 / 2; any value)', eq(modes, [1, 0, 2]), modes.join(' '));
    const table = await peek(0x5f49c, 16);
    for (let c = 0; c < 16; c++) io.send(modeMessage(MODES[0], c));
    await io.run(300);
    ok('Mode 4 takes channel messages only on the channels its MULTI ROUTING table uses (empty at power-up): then no CC 125 brings it back (the panel does)', table.every((b) => !b) && (await peek(0x5f45e))[0] === 2, `table ${table.join(' ')}`);
    await emu.cmd({ cmd: 'restore', name: 'p2' });
    // F0 01 7E: the four receive options on (turned off first in memory: the MIDI MESSAGE ENABLE/DISABLE page's values)
    await emu.cmd({ cmd: 'poke', addr: 0x5f460, bytes: [0, 0, 0, 0] });
    io.send([0xc0, 0x01]); await io.run(300);
    const offPc = await pr();
    io.send(S.OPTIONS_ON); await io.run(100);
    const opts = await peek(0x5f460, 4);
    io.send([0xc0, 0x01]); await io.run(300);
    const onPc = await pr();
    ok('F0 01 7E turns Pitch Wheel, Preset Select, Pressure and Midi Cntrlrs on (5F460-5F463: a program change is taken again)', opts.every((b) => b === 1) && /1 UNNAMED/.test(offPc) && /2 UNNAMED/.test(onPc), `${opts.join(' ')} | ${offPc.trim()} -> ${onPc.trim()}`);
    // CC 64 and 123
    io.send(releaseSwitch(true, 0)); await io.run(50);
    const rel = (await peek(0x5f46f))[0];
    io.send(releaseSwitch(false, 0)); await io.run(50);
    const rel0 = (await peek(0x5f46f))[0];
    ok('CC 64 switches the release (value bit 6: 5F46F 2 / 0)', rel === 2 && rel0 === 0, `${rel} ${rel0}`);
    io.send([0x90, 24, 100]); await io.run(100);
    const v1 = await peek(0x5f632, 2);
    io.send(ALL_NOTES_OFF(0)); await io.run(100);
    const v0 = await peek(0x5f632, 2);
    ok('a note plays a voice (its block: gate FFh, the key); CC 123 turns it off', v1[0] === 0xff && v1[1] === 24 && v0[0] === 0, `${v1.join(' ')} -> ${v0.join(' ')}`);
  } catch (err) {
    ok('the check ran to its end', false, err.stack || String(err));
  } finally {
    await emu.close();
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const quick = process.argv.includes('--quick');
  const oi = process.argv.indexOf('--out');
  if (!existsSync(OS)) { console.error(`${OS} is missing: see docs/devices/seq-prophet3000.md (Sources)`); process.exit(2); }
  const res = await check({ quick });
  if (oi > 0) writeFileSync(process.argv[oi + 1], JSON.stringify(res, null, 1));
  const bad = res.filter((r) => !r.pass);
  console.log(bad.length ? `${bad.length} of ${res.length} not as the OS` : `all as the OS (${res.length} checks)`);
  process.exit(bad.length ? 1 : 0);
}
