// The Studio 440 editor's messages and flows run through the 440's own OS in an emulator (tools/sequential/s440_emu.py:
// Unicorn's 68000 with the 440's UART, sample memory chips, LCD, panel and interrupts): Sample Dump both ways with the
// OS's handshake (WAIT, the target deleted, ACK each packet; open loop after 2 s), what the OS keeps of a received
// sample, its refusals, its MIDI channel, the header-only read, the Branch Library's complete dump and its send back,
// program changes, the pad key tables; v2.10 has no Sample Dump. docs/devices/seq-studio440.md "Emulator check".
//
//   node tools/sequential/check_s440.mjs [--quick] [--out re/sequential/studio440/check.json]
// (images from tools/sequential/s440_image.py in re/sequential/studio440/work; symbols: the source's CODE.SYM)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as S from '../../js/devices/defs/seq-studio440-sds.js';
import def, { KEY_PADS, PAD_SEND_KEYS, isCue, cueText, kitText } from '../../js/devices/defs/seq-studio440.js';

const ROOT = 're/sequential/studio440';
export const ROM230 = `${ROOT}/work/s440_v230.bin`;
export const ROM210 = `${ROOT}/work/s440_v210.bin`;
export const SYM = `${ROOT}/src221/studio440_os/CODE.SYM`;
const EMU = fileURLToPath(new URL('./s440_emu.py', import.meta.url));

/** The emulator as a child process speaking JSON lines; commands are answered in order. */
export class Emu {
  constructor(rom, sym = null) {
    this.p = spawn('python', ['-I', EMU, rom, ...(sym ? [sym] : []), '--serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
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
      if (cur) { cur.push(b); if (b === 0xf7) { const m = Uint8Array.from(cur); inbox.push(m); log.push({ t: now, m }); cur = null; } continue; }
      if (b < 0xf8) log.push({ t: now, m: Uint8Array.of(b) });
    }
  };
  const io = {
    inbox, log,
    get now() { return now; },
    send(bytes) { emu.cmd({ cmd: 'send', bytes: [...bytes] }); },
    async run(ms) { const r = await emu.cmd({ cmd: 'run', ms }); now += ms; pull(r.tx || []); return r; },
    /** what the OS sent during another command (a pad hit, a switch press) */
    feed(tx, ms = 0) { now += ms; pull(tx || []); },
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
const sineWords = (len, f, amp = 1800) => Uint16Array.from({ length: len }, (_, i) => (2048 + Math.round(amp * Math.sin((i * f * Math.PI) / 64))) & 0xfff);
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

export async function check({ quick = false, log = console.log } = {}) {
  const results = [];
  const ok = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); log(`${pass ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); };
  const emu = new Emu(ROM230, SYM);
  const io = emuIo(emu);
  const screen = async () => (await emu.cmd({ cmd: 'screen' })).screen.join(' / ');
  const peek = async (sym, off, n) => (await emu.cmd({ cmd: 'peek', sym, off, n })).bytes;
  const sBlk = async (n) => peek('S_BLK_00', n * 0xc0, 0xc0);
  /** What the OS keeps of sound n (S_BLK_EQ: name, begin, finish, rate, status; sub-blocks 2Ch and 76h). */
  const sound = async (n) => {
    const b = await sBlk(n);
    const sub = (o) => ({ start: u32(b, o), end: u32(b, o + 4), loopStart: u32(b, o + 8), loopEnd: u32(b, o + 12), loopType: b[o + 18] });
    return { name: String.fromCharCode(...b.slice(0, 8)), begin: u32(b, 8), finish: u32(b, 12), rate: b[18], status: b[24], a: sub(0x2c), b: sub(0x76) };
  };
  const memWords = async (a, n) => (await emu.cmd({ cmd: 'words', addr: a, n })).words;

  const boot = await emu.cmd({ cmd: 'boot', ms: 8000 });
  ok('OS 2.30 boots to its PointSource screen', /Studio 440 PLUS!/.test(boot.screen[0]) && /PointSource/.test(boot.screen[1]), boot.screen.join(' / '));
  await io.run(500);

  // 1. an empty memory: no answer to a request, "Sample not there"
  io.drain();
  const empty = await S.readHeader(io, 0, { ms: 600 });
  ok('a request for a deleted sound gets no answer', empty === null && !io.log.some((e) => e.m[0] === 0xf0), await screen());

  // 2. a sample in (sendSample: header -> WAIT, ACK; packets -> ACK)
  const w0 = sineWords(1000, 3);
  io.drain(); io.log.length = 0;
  const r0 = await S.sendSample(io, 0, w0, { rate: 1, loop: { start: 100, end: 900, type: S.LOOP.FORWARD } });
  const hs0 = io.log.filter((e) => S.isHandshake(e.m)).map((e) => S.handshakeKind(e.m));
  ok('sample into an empty sound: WAIT, ACK, an ACK a packet', r0.packets === 17 && eq(hs0, ['wait', 'ack', ...Array(17).fill('ack')]), hs0.join(' '));
  await io.run(100);
  ok('the screen says the transfer is complete', /Sample transfer/.test(await screen()), await screen());
  const s0 = await sound(0);
  const e0 = S.soundFromHeader(S.parseSdsHeader(S.headerFor(0, w0, { rate: 1, loop: { start: 100, end: 900 } })));
  const subOk = (sub, e, begin) => sub.start === begin && sub.end === begin + e.end && sub.loopStart === begin + e.loopStart && sub.loopEnd === begin + e.loopEnd && sub.loopType === e.loopType;
  ok('the OS keeps it as soundFromHeader says (name, rate, START / END, loop, both parameter sets, 1K blocks)',
    s0.name === 'MIDIdata' && s0.status === 0xc0 && s0.rate === e0.rate && s0.finish - s0.begin + 1 === e0.blocks * 1024 && subOk(s0.a, e0, s0.begin) && subOk(s0.b, e0, s0.begin),
    JSON.stringify(s0));
  // the OS keeps samples in two's complement (SDSILRD_20: the left-justified word - 8000h)
  ok('every word in the sample memory (in two\'s complement: the word - 800h)', eq(await memWords(s0.begin, w0.length), [...w0].map((w) => w ^ 0x800)));

  // 3. and back out (receiveSample: request -> header; ACK each packet)
  io.drain();
  const back0 = await S.receiveSample(io, 0);
  ok('read back: header (number, 12 bits, 32000 ns, length, loop relative to START, type 00)',
    back0.header.number === 0 && back0.header.bits === 12 && back0.header.period === 32000 && back0.header.length === 1000 && back0.header.loopStart === 100 && back0.header.loopEnd === 900 && back0.header.loopType === 0, JSON.stringify(back0.header));
  ok('read back: every word', eq([...back0.words], [...w0]));

  // 4. rates and loop types
  const w1 = sineWords(1500, 5), w2 = sineWords(3000, 2);
  await S.sendSample(io, 1, w1, { rate: 0, loop: { start: 200, end: 1400, type: S.LOOP.BACK_FORTH } });
  await S.sendSample(io, 2, w2, { rate: 2, loop: null });
  await io.run(100);
  const [s1, s2] = [await sound(1), await sound(2)];
  ok('16 KHz, back and forth loop: S_RATE 0, RELEASE <---> (D0h)', s1.rate === 0 && s1.a.loopType === 0xd0 && s1.b.loopType === 0xd0, `${s1.rate} ${s1.a.loopType.toString(16)}`);
  ok('42 KHz, no loop: S_RATE 2, LOOP OFF (10h)', s2.rate === 2 && s2.a.loopType === 0x10, `${s2.rate} ${s2.a.loopType.toString(16)}`);
  const b1 = (await S.receiveSample(io, 1)).header, b2r = await S.receiveSample(io, 2);
  ok('read back: 64000 ns and loop type 01; 24000 ns, LOOP OFF sent as 7F with both points at the end',
    b1.period === 64000 && b1.loopType === 1 && b1.loopStart === 200 && b1.loopEnd === 1400 && b2r.header.period === 24000 && b2r.header.loopType === 0x7f && b2r.header.loopStart === 2999 && b2r.header.loopEnd === 2999 && eq([...b2r.words], [...w2]),
    `${JSON.stringify(b1)} ${JSON.stringify(b2r.header)}`);

  // 5. a sound replaced: WAIT, the old one deleted (the sounds above move down), ACK; the others intact
  const w1b = sineWords(2500, 7, 1200);
  io.log.length = 0;
  await S.sendSample(io, 1, w1b, { rate: 1, loop: { start: 10, end: 2400, type: S.LOOP.FORWARD } });
  await io.run(100);
  const hsR = io.log.filter((e) => S.isHandshake(e.m)).map((e) => S.handshakeKind(e.m));
  const r1 = await S.receiveSample(io, 1), r0b = await S.receiveSample(io, 0), r2b = await S.receiveSample(io, 2);
  ok('replacing sound 2: WAIT, then ACK once the old sample is deleted', hsR[0] === 'wait' && hsR[1] === 'ack', hsR.slice(0, 3).join(' '));
  ok('replacing sound 2: it holds the new sample, sounds 1 and 3 keep theirs (memory moved)', eq([...r1.words], [...w1b]) && eq([...r0b.words], [...w0]) && eq([...r2b.words], [...w2]));

  // 6. the rate the OS gives a header's period (SDS_IN_EXEC thresholds) = rateFromPeriod
  const periods = quick ? [22676, 50000, 49999, 28571, 28570] : [22676, 22727, 24000, 28570, 28571, 31746, 32000, 49999, 50000, 64000, 125000];
  const got = [];
  for (const p of periods) {
    io.drain();
    io.send(S.sdsHeader({ number: 3, period: p, length: 60, loopStart: 59, loopEnd: 59, loopType: 0x7f }));
    await io.wait((m) => S.handshakeKind(m) === 'ack', 3000);
    io.send(S.sdsPacket(sineWords(60, 1), 0, 0));
    await io.wait((m) => S.handshakeKind(m) === 'ack', 1000);
    await io.run(50);
    got.push([p, (await sound(3)).rate, S.rateFromPeriod(p)]);
  }
  ok('the rate from the header\'s period as rateFromPeriod (50000 ns and up 16 KHz, 28571 and up 31 KHz, else 42 KHz)', got.every(([, a, b]) => a === b), got.map(([p, a]) => `${p}:${a}`).join(' '));

  // 7. refusals: CANCEL and the reason on the screen
  const refuse = async (frame) => { io.drain(); io.send(frame); const r = await io.wait(S.isHandshake, 1500); await io.run(50); return [S.handshakeKind(r), await screen()]; };
  const [k32, t32] = await refuse(S.sdsHeader({ number: 32, length: 100 }));
  ok('sample number 33 and up: CANCEL, "Sample number is out of range"', k32 === 'cancel' && /out of range/.test(t32), t32);
  const [k0, t0] = await refuse(S.sdsHeader({ number: 4, length: 0 }));
  ok('length 0: CANCEL, "MIDI dump halted by inapprop data"', k0 === 'cancel' && /inapprop/.test(t0), t0);
  const [kBig, tBig] = await refuse(S.sdsHeader({ number: 4, length: 600000 }));
  ok('more than the free memory: CANCEL, "Sample too large"', kBig === 'cancel' && /too large/.test(tBig), tBig);
  let refusedMsg = '';
  try { await S.sendSample(io, 4, new Uint16Array(600000)); } catch (err) { refusedMsg = err.message; }
  ok('sendSample says why', /does not fit/.test(refusedMsg), refusedMsg);
  // the largest the OS takes: its free blocks after deleting the target (POSTDEL_SAMSPC)
  const used = (await sound(0)).finish - (await sound(0)).begin + 1 + (await sound(1)).finish - (await sound(1)).begin + 1 + (await sound(2)).finish - (await sound(2)).begin + 1 + (await sound(3)).finish - (await sound(3)).begin + 1;
  const free = S.MEMORY_WORDS - used;
  const [kFit] = await refuse(S.sdsHeader({ number: 4, length: free }));
  if (kFit === 'wait') { await io.wait((m) => S.handshakeKind(m) === 'ack', 3000); io.send(S.handshake('cancel')); await io.run(100); }
  const [kOver] = await refuse(S.sdsHeader({ number: 5, length: free + 1 }));
  ok(`the whole free memory is taken (${free} words), one word more is not`, kFit === 'wait' && kOver === 'cancel', `${kFit} ${kOver}`);
  // a cancelled receive keeps what came (here nothing): give the room back by replacing it with a short sample
  await S.sendSample(io, 4, sineWords(100, 1));

  // 8. the MIDI channel: the OS takes Sample Dump only on its MIDI IN channel and answers on it
  io.drain();
  io.send(S.sdsRequest(0, 5));
  const wrong = await io.wait(S.isSdsHeader, 600);
  await emu.cmd({ cmd: 'poke', sym: 'MIDI_IN_CHANNEL', bytes: [0, 5] });
  io.drain();
  const h5 = await S.readHeader(io, 0, { ch: 5 });
  await io.run(100);
  await emu.cmd({ cmd: 'poke', sym: 'MIDI_IN_CHANNEL', bytes: [0, 0] });
  ok('MIDI IN channel: another channel is ignored; on channel 6 the header comes back on 6', wrong === null && h5 && h5.ch === 5, `${wrong ? 'answered' : 'ignored'} ${h5?.ch}`);
  ok('a header read ends with CANCEL: "MIDI dump halted by the receiver"', /by the receiver/.test(await screen()), await screen());
  // the Samples page's "Read the 32 sounds": header reads one after another (sounds 1-5 hold samples, 6-8 are empty)
  const scan = [];
  for (let n = 0; n < 8; n++) { io.drain(); const hd = await S.readHeader(io, n); scan.push(hd ? hd.length : 0); }
  await io.run(200);
  ok('header reads one after another: every sound answers right after the one before (empty ones do not)', eq(scan.map((x) => x > 0), [true, true, true, true, true, false, false, false]), scan.join(' '));

  // 9. open loop (no handshakes, as the Branch Library's complete dump): 2 s after the header, a packet every 60 ms
  io.drain(); io.log.length = 0;
  io.send(S.sdsRequest(0));
  const t0h = io.now;
  await io.wait(S.isSdsHeader, 1000);
  const tHead = io.now;
  const pk = [];
  while (pk.length < 17) { const p = await io.wait(S.isSdsPacket, 3000); if (!p) break; pk.push({ t: io.now, p }); }
  const gaps = pk.slice(1).map((x, i) => x.t - pk[i].t);
  const words = pk.flatMap((x) => S.packetWords(x.p)).slice(0, 1000);
  ok('open loop: the first packet about 2 s after the header, then one about every 60 ms, every word right',
    pk.length === 17 && pk[0].t - tHead >= 1900 && pk[0].t - tHead <= 2300 && gaps.every((g) => g >= 40 && g <= 90) && eq(words, [...w0]),
    `first ${pk[0]?.t - tHead} ms, gaps ${Math.min(...gaps)}-${Math.max(...gaps)} ms (header after ${tHead - t0h} ms)`);
  await io.run(300);

  // 10. WAIT from the receiver holds the 440 until another handshake
  io.drain();
  io.send(S.sdsRequest(2));
  await io.wait(S.isSdsHeader, 1000);
  io.send(S.handshake('ack'));
  await io.wait(S.isSdsPacket, 1000);
  io.send(S.handshake('wait'));
  await io.run(50); io.drain();
  const held = await io.wait(S.isSdsPacket, 3000);
  io.send(S.handshake('ack'));
  const resumed = await io.wait(S.isSdsPacket, 1000);
  io.send(S.handshake('cancel'));
  await io.run(200);
  ok('WAIT holds the 440 (no packet in 3 s), ACK goes on', held === null && !!resumed);

  // 11. the Branch Library: a complete-dump step's replies, its items, and the dump sent back with awaitOnSend
  const step = def.fullDump[0];
  io.drain();
  io.send(step.bytes({ channel: 0 }));
  const gotMsgs = [];
  for (let t = 0; t < 8000 && !step.expect(gotMsgs); t += 5) { await io.run(5); while (io.inbox.length) { const m = io.inbox.shift(); if (step.accept(m)) gotMsgs.push(m); } }
  const items = def.libraryItems(gotMsgs);
  // the 440 sends its last packet and only then (60 ms on, open loop) leaves the transfer: what comes meanwhile is
  // swallowed, so the next request of a complete dump waits step.gap after the last reply
  io.drain(); io.send(S.sdsRequest(1));
  const swallowed = !(await io.wait(S.isSdsHeader, 40));
  await io.run(step.gap);
  io.drain();
  const nextOk = !!(await S.readHeader(io, 1));
  await io.run(200);
  ok(`right after the last packet a request is swallowed; ${step.gap} ms later it is answered (fullDump gap)`, swallowed && nextOk);
  ok('complete dump step: header and packets, one Branch Library item', step.expect(gotMsgs) && items.length === 1 && items[0].msgs.length === 18, items[0]?.label);
  let refused = 0;
  for (const m of items[0].msgs) {
    const out = def.rewriteOnSend(m, { channel: 0 }) || [m];
    for (const x of out) {
      const w = def.awaitOnSend(x);
      io.drain();
      io.send(x);
      const ans = w ? await io.wait(w.answer, w.timeout) : null;
      if (w && !(ans && w.ok(ans))) { refused++; if (refused < 4) log(`  not taken: ${[...x.slice(0, 6)].map((b) => b.toString(16)).join(' ')} -> ${ans ? [...ans].map((b) => b.toString(16)).join(' ') : 'nothing'}`); }
    }
  }
  await io.run(100);
  const sentBack = await S.receiveSample(io, 0);
  ok('the dump sent back as the Branch Library does (each message after its answer): stored whole', refused === 0 && eq([...sentBack.words], [...w0]), `${refused} refused, ${sentBack.words.length} words`);

  // 12. program changes 1-16 select the MIDI program (CUR_MIDI_PROG); 17 and up are ignored
  // (MIDI IN goes to the sequencer at power-up, IN TO: SEQUENCER: program changes then only go into a recording)
  await emu.cmd({ cmd: 'poke', sym: 'SOUND_SEQ_SWITCH', bytes: [0, 0] });
  io.send([0xc0, 5]); await io.run(50);
  const p5 = (await peek('CUR_MIDI_PROG', 0, 2))[1];
  io.send([0xc0, 20]); await io.run(50);
  const p20 = (await peek('CUR_MIDI_PROG', 0, 2))[1];
  ok('program change 6 selects MIDI program 6, 21 is ignored', p5 === 5 && p20 === 5, `${p5} ${p20}`);

  // 13. a pad hit: the cue message to the SMPTE board (F0 01 10 ...), and notes on MIDI OUT when the panel's kit is
  // one of the MIDI program's two (CUR_L_MAP = KIT_INDEX, preset bank A at power-up): the pitch key, then the pad key
  const kit = (await peek('KIT_INDEX', 0, 2))[1];
  await emu.cmd({ cmd: 'poke', sym: 'CUR_L_MAP', bytes: [0, kit] });
  await emu.cmd({ cmd: 'poke', sym: 'MIDI_OUT_CHANNEL', bytes: [0, 0] });
  await io.run(50);
  const padKeys = [];
  const cues = [];
  /** notes in a stream with running status: [[status, key, velocity], ...] */
  const notesOf = (tx) => { const out = []; let st = 0; for (let i = 0; i < tx.length;) { if (tx[i] & 0x80) st = tx[i++]; out.push([st, tx[i], tx[i + 1]]); i += 2; } return out; };
  for (let p = 0; p < 8; p++) {
    const r = await emu.cmd({ cmd: 'pad', pad: p, value: 0x80, ms: 40, after: 60 });
    const n = notesOf(r.tx);
    padKeys.push(n.length === 4 && n[0][1] === 84 && n[2][2] === 0 && n[3][1] === 84 && n[3][2] === 0 ? n[1][1] : -1);
    cues.push(r.tc);
  }
  ok('a pad hit sends its pad key (PAD1-8 of the left kit: 36 40 43 47 46 44 49 39) after the pitch key 84 (pitch 19), both off at once', eq(padKeys, PAD_SEND_KEYS[0]), padKeys.join(' '));
  // the sound byte: n * 2, + 1 for the ALT PARAMS version; the kit here is user kit 1 (the program change above installed
  // its left kit, KIT_INDEX 0), which holds 1a-8a at power-up
  const kitNow = (await peek('KIT_INDEX', 0, 2))[1];
  const cueOk = cues.every((c, p) => c.length === 18 && isCue(c.slice(0, 9)) && c[3] === (kitNow % 4) * 16 + 2 * p + (kitNow < 4 ? 1 : 0) && c[4] > 0 && c[5] === 19 && c[6] === 15 && c[7] === 31 && eq(c.slice(9, 18), [...c.slice(0, 4), 0, ...c.slice(5, 9)]));
  ok('each pad hit sends F0 01 10 (sound, velocity, pitch, pan, level) F7 to the SMPTE board, again with velocity 0 when it ends', cueOk, `${kitText(kitNow)}: ${cueText(cues[0].slice(0, 9))}`);

  // 14. STOP on the panel during a receive: CANCEL, "MIDI dump halted by you, the user"
  io.drain(); io.log.length = 0;
  io.send(S.headerFor(5, sineWords(600, 2)));
  await io.wait((m) => S.handshakeKind(m) === 'ack', 3000);
  io.drain();
  io.feed((await emu.cmd({ cmd: 'press', row: 5, bit: 5, ms: 80 })).tx, 80);
  const stopAns = await io.wait(S.isHandshake, 500);
  await io.run(50);
  ok('STOP during a receive: CANCEL, "MIDI dump halted by you, the user"', S.handshakeKind(stopAns) === 'cancel' && /by you/.test(await screen()), await screen());
  io.drain();
  await S.sendSample(io, 5, sineWords(60, 1));

  // 15. while the sequencer plays (XPORT_STATE bit 3, PLAY_BIT) Sample Dump is ignored: SYS_EX_IN's first test, run
  // with the bit set as PLAY sets it
  const xs = (await peek('XPORT_STATE', 0, 1))[0];
  await emu.cmd({ cmd: 'poke', sym: 'XPORT_STATE', bytes: [xs | 8] });
  io.drain();
  const whilePlaying = await S.readHeader(io, 0, { ms: 800 });
  await emu.cmd({ cmd: 'poke', sym: 'XPORT_STATE', bytes: [xs] });
  io.drain();
  const afterStop = await S.readHeader(io, 0);
  await io.run(200);
  ok('with the sequencer playing a request is ignored; stopped, it is answered', whilePlaying === null && !!afterStop);

  // 16. closed loop with a silent receiver: after an ACK for the header the 440 waits 2 s for each answer
  io.drain();
  io.send(S.sdsRequest(0));
  await io.wait(S.isSdsHeader, 1000);
  io.send(S.handshake('ack'));
  await io.wait(S.isSdsPacket, 1000);
  const tA = io.now;
  const nextP = await io.wait(S.isSdsPacket, 3000);
  const waited = io.now - tA;
  io.send(S.handshake('cancel'));
  await io.run(300);
  ok('closed loop: with no answer the next packet goes about 2 s later', !!nextP && waited >= 1900 && waited <= 2300, `${waited} ms`);

  // 17. the pad key tables in the ROM equal the editor's
  const rom = readFileSync(ROM230);
  const words16 = (arr) => Buffer.from(arr.flatMap((v) => [(v >> 8) & 0xff, v & 0xff]));
  const keyAt = rom.indexOf(words16(KEY_PADS)), padAt = rom.indexOf(words16(PAD_SEND_KEYS.flat()));
  ok('KEY_CONV_TBL and PAD_CONV_TBL in the 2.30 ROM equal the editor\'s pad keys', keyAt > 0 && padAt > 0, `KEY_CONV_TBL ${keyAt.toString(16)}h, PAD_CONV_TBL ${padAt.toString(16)}h`);
  const r210 = existsSync(ROM210) ? readFileSync(ROM210) : null;
  if (r210) ok('the same tables in 2.10', r210.indexOf(words16(KEY_PADS)) > 0 && r210.indexOf(words16(PAD_SEND_KEYS.flat())) > 0);
  await emu.close();

  // 14. OS 2.10: no Sample Dump at all
  if (r210 && !quick) {
    const e10 = new Emu(ROM210);
    const io10 = emuIo(e10);
    const b10 = await e10.cmd({ cmd: 'boot', ms: 7000 });
    await io10.run(500);
    io10.send(S.sdsRequest(0)); io10.send(S.sdsHeader({ number: 0, length: 100 }));
    await io10.run(1500);
    ok('OS 2.10 boots and does not answer a Sample Dump request or header', !io10.log.some((x) => x.m[0] === 0xf0), b10.screen.join(' / '));
    await e10.close();
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(new URL(`file://${process.argv[1].replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1:')}`))) {
  const args = process.argv.slice(2);
  const outAt = args.indexOf('--out');
  const res = await check({ quick: args.includes('--quick') });
  const bad = res.filter((r) => !r.pass);
  if (outAt >= 0) writeFileSync(args[outAt + 1], JSON.stringify(res, null, 1));
  console.log(bad.length ? `${bad.length} of ${res.length} checks differ` : `all ${res.length} checks as the OS`);
  process.exitCode = bad.length ? 1 : 0;
}
