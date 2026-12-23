// The whole memory of a D-50 / D-550, or the selected user bank of a D-05 (64 patches and the reverb data 17-32) over MIDI. The unit answers no request for
// it: its own Data Transfer page starts a dump or a load, in one of two forms (docs/devices/roland-d50.md):
//
//   both ways   dump: the unit sends WSD 40h, each ACK 43h brings the next DAT 42h (256 bytes), then EOD 45h
//               load: the unit sends RQD 41h, every DAT is answered by an ACK, then EOD
//   one way     DT1 12h messages without answers (DATA TRANSFER, on the D-05 SHIFT, held while the function is chosen)
//
// readMemory listens for a dump in either form; sendMemory answers the RQD, or sends DT1s when told so.

import { dt1s, parse, MODEL, MEMORY, PATCH_SIZE, REVERB_SIZE } from './roland-vsynthxt-vc1.js';
import { addrToInt, intToAddr, checksum } from '../../core/midi/roland.js';
import { startTransfer, joinMsgs } from '../generic/dumpjob.js';

export const MEMORY_SIZE = 64 * PATCH_SIZE + 16 * REVERB_SIZE; // 8780h
const PACKET = 256;
const START_MS = 180000; // the user walks to the unit
const REPLY_MS = 6000;
export const CMD = { RQ1: 0x11, DT1: 0x12, WSD: 0x40, RQD: 0x41, DAT: 0x42, ACK: 0x43, EOD: 0x45, ERR: 0x4e, RJC: 0x4f };

export const short = (dev, cmd) => [0xf0, 0x41, dev & 0x7f, ...MODEL, cmd, 0xf7];
/** A handshake packet at `addr`: DAT with data, or WSD / RQD with a size as its data. */
export function packet(dev, cmd, addr, data) {
  const body = [...intToAddr(addr, 3), ...data];
  return [0xf0, 0x41, dev & 0x7f, ...MODEL, cmd, ...body, checksum(body), 0xf7];
}
export const packets = (dev, cmd, mem) => Array.from({ length: Math.ceil(mem.length / PACKET) }, (_, i) => packet(dev, cmd, MEMORY + i * PACKET, mem.slice(i * PACKET, (i + 1) * PACKET)));
export const isD50 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw.length >= 6;
const cmdOf = (raw) => (isD50(raw) ? raw[4] : null);

/** Every incoming D-50 message in order: next(ms) -> message or null. */
function inbox(g) {
  const queue = [];
  let wake = null;
  const off = g.transport.on('sysex', (raw) => { if (!isD50(raw)) return; queue.push(Uint8Array.from(raw)); wake?.(); });
  const next = async (io, ms) => {
    const until = performance.now() + ms;
    while (!queue.length) {
      if (io.signal.aborted) throw new Error('Stopped.');
      const left = until - performance.now();
      if (left <= 0) return null;
      await new Promise((resolve) => { const t = setTimeout(resolve, Math.min(left, 250)); wake = () => { clearTimeout(t); resolve(); }; });
      wake = null;
    }
    return queue.shift();
  };
  return { next, off };
}

/** Receive a dump started on the unit -> MEMORY_SIZE bytes. Nothing is returned unless every byte came. */
export function readMemory(g, { model, start = null }) {
  return startTransfer(g, {
    title: `Reading the ${model} memory`, direction: 'read', text: 'Waiting for the dump: start it on the unit.', leave: `The ${model} memory is being read. Leave and stop?`,
    run: async (io) => {
      const box = inbox(g);
      const mem = new Uint8Array(MEMORY_SIZE);
      const have = new Uint8Array(MEMORY_SIZE);
      let count = 0;
      const take = (raw) => {
        const p = parse(raw);
        if (!p) return;
        if (!p.ok) throw new Error('A damaged message came (checksum). Nothing was kept: start the dump again.');
        const at = addrToInt(p.addr) - MEMORY;
        for (let i = 0; i < p.data.length; i++) if (at + i >= 0 && at + i < MEMORY_SIZE) { mem[at + i] = p.data[i]; if (!have[at + i]) { have[at + i] = 1; count++; } }
        io.tally(raw.length);
        io.progress(count, MEMORY_SIZE, 'patches and reverb data');
      };
      try {
        start?.();
        let begun = false;
        while (true) {
          const raw = await box.next(io, begun ? REPLY_MS : START_MS);
          if (!raw) {
            if (count === MEMORY_SIZE) return mem;
            throw new Error(begun ? `The dump stopped after ${count} of ${MEMORY_SIZE} bytes. Nothing was kept.` : 'No dump came.');
          }
          const cmd = cmdOf(raw);
          if (cmd === CMD.ERR || cmd === CMD.RJC) throw new Error('The unit stopped the dump. Nothing was kept.');
          if (cmd === CMD.WSD) { begun = true; io.send(short(raw[2], CMD.ACK)); continue; }
          if (cmd === CMD.DAT) { begun = true; take(raw); io.send(short(raw[2], CMD.ACK)); continue; }
          if (cmd === CMD.EOD) {
            io.send(short(raw[2], CMD.ACK));
            if (count === MEMORY_SIZE) return mem;
            throw new Error(`Only ${count} of ${MEMORY_SIZE} bytes came. Nothing was kept.`);
          }
          // one way: the patch the unit is playing may be sent too (Exclusive on P-Dump); it does not start the dump
          if (cmd === CMD.DT1) { const before = count; take(raw); if (count > before) begun = true; if (count === MEMORY_SIZE) return mem; }
        }
      } finally { box.off(); }
    },
    done: (t) => `${model}: memory read (${t}).`,
  });
}

/** Send a whole memory: answer the unit's request packet by packet, or one way. -> true when all of it went. */
export function sendMemory(g, mem, { model, oneWay = false, dev = 0, start = null }) {
  if (mem?.length !== MEMORY_SIZE) throw new Error('Not a whole memory: nothing was sent.');
  return startTransfer(g, {
    title: `Sending the ${model} memory`, text: oneWay ? 'One way.' : 'Waiting for the unit to ask for it: start the load there.', leave: `The ${model} memory is being sent. Leaving now would leave part of it written. Leave?`,
    run: async (io) => {
      const box = inbox(g);
      try {
        start?.();
        if (oneWay) {
          const list = dt1s(dev, MEMORY, mem);
          for (const [i, m] of list.entries()) {
            io.send(m);
            io.progress(i + 1, list.length, 'patches and reverb data');
            await io.wait((m.length * 10) / 31.25 + 20); // its time on a DIN cable, and a pause
          }
          await io.wait(1000);
          return true;
        }
        let ask = null;
        while (!ask) {
          const raw = await box.next(io, START_MS);
          if (!raw) throw new Error('The unit did not ask for the data. Nothing was sent.');
          if (cmdOf(raw) === CMD.RQD) ask = raw;
        }
        const answer = async (m) => {
          for (let tries = 0; tries < 3; tries++) {
            io.send(m);
            const raw = await box.next(io, REPLY_MS);
            if (raw && cmdOf(raw) === CMD.ACK) return;
            if (raw && cmdOf(raw) === CMD.RJC) throw new Error('The unit stopped the load. Part of its memory may be written: send again.');
          }
          throw new Error('The unit no longer answers. Part of its memory may be written: send again.');
        };
        const list = packets(ask[2], CMD.DAT, mem);
        for (const [i, m] of list.entries()) { await answer(m); io.progress(i + 1, list.length, 'patches and reverb data'); }
        await answer(short(ask[2], CMD.EOD));
        return true;
      } finally { box.off(); }
    },
    done: (t) => (oneWay ? `${model}: memory sent (${t}). The unit shows Complete when it took everything.` : `${model}: memory sent, every packet confirmed (${t}).`),
  });
}

/** The memory as a file: DT1 messages, which the unit takes in its one-way load. */
export const memoryFile = (dev, mem) => joinMsgs(dt1s(dev, MEMORY, mem).map((m) => Uint8Array.from(m)));
