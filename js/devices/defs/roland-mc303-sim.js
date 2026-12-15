// A simulated MC-303 (the demo and the tests): identity, an individual RQ1 answered with that one parameter (as the
// unit does), the 48 bulk (system and part images, nibbles) and the 49 bulk (as OS 1.03 sends it: without the LEVEL
// array), DT1 of individual parameters and of the 48 part images. The sequencer section answers its requests (10-15,
// 40-71) from a memory like the unit's; it takes sequencer DT1s only while "waiting for a bulk dump"
// (sim.bulkReceive(true), the panel's SHIFT + FUNC + pad 16, SELECT ▶) and, as the unit does (row 56j), stores each
// record it is sent and keeps the rest; a song or a user pattern is rebuilt from its first packet (offset 0).
//
// Row 56i: the system settings the panel sets and no MIDI message reads (sim.settings: syncMode 0 INT, 1 SLAVE, 2
// REMOTE; syncOut 0 / 1): Start (FAh) or Continue (FBh) in Normal mode with REMOTE start its sequencer, Stop (FCh) stops
// it, and while it plays no sequencer request is answered (row 56h); MODE SET 00 stores Sync Mode INT and Sync Out OFF
// (OS 1.03, the Sound Module screen's entry FFBF2F), which the switch back keeps.

import { dt1, checksum, addrToInt, intToAddr } from '../../core/midi/roland.js';
import * as SM from './roland-mc303-sm.js';
import * as SQ from './roland-mc303-seq.js';
import { encodeEvents } from './roland-mc303-pattern.js';
import { RHYTHM_SETS, rhythmSetOf } from './roland-mc303-lists.js';
import { setMap } from './roland-mc303-kits.js';

/**
 * A rhythm set's drum map as the simulator loads it: the set's own values from the OS's tables (roland-mc303-kits.js
 * setMap; on the unit a map loaded from a set reads back equal to them, 2026-12-14). Returns d[k][note] for the 8
 * parameters (41 m1-m8 order).
 */
export function rhythmSetMap(pc0) {
  const set = rhythmSetOf(pc0) ?? RHYTHM_SETS[0];
  const d = setMap(set.n);
  return Array.from({ length: 8 }, (_, k) => Array.from(d.subarray(k * 128, (k + 1) * 128)));
}

/** A demo sequencer memory: the factory-like tables, two songs, U01 with a one-bar beat. */
export function demoSequencer() {
  const tables = {
    [SQ.VAR.aa]: SQ.variationsInit(), [SQ.RPS.aa]: SQ.rpsInit(), [SQ.PSET.aa]: SQ.patternSetsInit(),
    [SQ.SSET.aa]: SQ.songSetupsInit(), [SQ.PSU.aa]: SQ.patternSetupsInit(),
  };
  const songs = Array.from({ length: SQ.SONG.count }, () => []);
  songs[0] = [0, 1, 1, 2].map((n) => ({ kind: SQ.KIND.PRESET, n, rest: [0, 0, 0] }));
  songs[1] = [{ kind: SQ.KIND.USER, n: 0, rest: [0, 0, 0] }, { kind: SQ.KIND.VARIATION, n: 0, rest: [0, 0, 0] }];
  const ev = [];
  for (let b = 0; b < 4; b++) ev.push({ part: 'R', tick: b * 96, note: 36, vel: 110, offVel: 110, gate: 12 }, { part: 'R', tick: b * 96 + 48, note: 42, vel: 80, offVel: 80, gate: 12 });
  ev.push({ part: 'R', tick: 96, note: 38, vel: 100, offVel: 100, gate: 12 }, { part: 'R', tick: 288, note: 38, vel: 100, offVel: 100, gate: 12 });
  ev.push({ part: '1', tick: 0, note: 36, vel: 100, offVel: 100, gate: 40 }, { part: '1', tick: 144, note: 48, vel: 90, offVel: 90, gate: 20 }, { part: '1', tick: 240, note: 43, vel: 100, offVel: 100, gate: 40 });
  const patterns = Array.from({ length: SQ.USER.count }, () => new Uint8Array(0));
  patterns[0] = encodeEvents(ev, 384);
  return { tables, songs, patterns };
}

const { MODEL } = SM;
const A = (...b) => addrToInt(b);

/** How many bytes an individual RQ1 at `a` answers (0: no parameter there). */
export function paramSizeAt(a) {
  const [, aa, bb, cc] = intToAddr(a);
  if (aa === 0x40 && bb === 0x00) return cc === 0 ? 4 : [4, 5, 6, 0x7f].includes(cc) ? 1 : 0;
  if (aa === 0x40 && bb === 0x01) return cc === 0 || cc === 0x10 ? 16 : (cc === 0x20 || (cc >= 0x30 && cc <= 0x3f && cc !== 0x37)) ? 1 : 0;
  if (aa === 0x40 && (bb & 0xf0) === 0x10) {
    if (cc === 0x00 || cc === 0x17) return 2;
    if ((cc >= 0x02 && cc <= 0x16) || (cc >= 0x19 && cc <= 0x23) || (cc >= 0x30 && cc <= 0x37) || cc === 0x39) return 1;
    if (cc >= 0x40 && cc <= 0x4b) return 12;
    if (cc === 0x50) return 12; // a part name the OS drops on receive and answers as 12 spaces
    return 0;
  }
  if (aa === 0x40 && (bb & 0xf0) === 0x20) return (cc & 15) <= 10 && cc < 0x60 ? 1 : 0;
  if (aa === 0x41 && (bb >> 4) <= 1 && (bb & 15) >= 1 && (bb & 15) <= 8) return 1;
  if (aa === 0x41 && (bb >> 4) <= 1 && (bb & 15) === 0 && cc === 0) return 12; // the drum map name: 12 spaces, dropped
  return 0;
}

export function mc303Simulator() {
  const mem = new Map();
  const sys = SM.systemDefaults();
  for (const [addr, size, off] of SM.SYSTEM_READS) for (let i = 0; i < size; i++) mem.set(addrToInt(addr) + i, sys[off + i]);
  const parts = SM.partsDefaults();
  for (let b = 0; b < 16; b++) for (let i = 0; i < 256; i++) mem.set(A(0, 0x40, (i < 128 ? 0x10 : 0x20) | b, i & 127), parts[b * 256 + i]);
  const drums = SM.drumsDefaults();
  for (let m = 0; m < 2; m++) for (let k = 0; k < 8; k++) for (let n = 0; n < 128; n++) mem.set(addrToInt(SM.drumAddr(m, k, n)), drums[SM.drumOffset(m, k, n)]);
  const get = (a) => mem.get(a) ?? 0;

  const blockData = (b) => Uint8Array.from({ length: 256 }, (_, i) => get(A(0, 0x40, (i < 128 ? 0x10 : 0x20) | b, i & 127)));
  const drumData = () => { const d = new Uint8Array(SM.DRUMS_SIZE); for (let m = 0; m < 2; m++) for (let k = 0; k < 8; k++) for (let n = 0; n < 128; n++) d[SM.drumOffset(m, k, n)] = get(addrToInt(SM.drumAddr(m, k, n))); return d; };
  function bulk48() {
    const nib = new Uint8Array(addrToInt([0, 0, 0x1d, 0x10]));
    const put = (off, bytes) => bytes.forEach((x, k) => { nib[off + 2 * k] = x >> 4; nib[off + 2 * k + 1] = x & 15; });
    put(0, [0, 4, 0x7f, 0x54, 0x7f, get(A(0, 0x40, 0, 5)), get(A(0, 0x40, 0, 6)), 0]);
    put(0x10, Array.from({ length: 128 }, (_, i) => get(A(0, 0x40, 1, i))));
    for (let b = 0; b < 16; b++) put(0x90 + SM.bulkIndexOf(b) * 0xe0, SM.partToBulk(blockData(b)));
    return nib;
  }
  const packets = (base, bytes) => {
    const out = [];
    for (let i = 0; i < bytes.length; i += 128) out.push(dt1(MODEL, 0x10, intToAddr(base + i), Array.from(bytes.subarray(i, i + 128))));
    return out;
  };

  // the sequencer memory, as its messages (one map: address -> data, the unit's own message boundaries)
  let seqMsgs = new Map();
  const loadSeq = (m) => { seqMsgs = new Map(); for (const raw of SQ.memoryMsgs(m)) { const body = raw.slice(6, -2); seqMsgs.set(addrToInt(body.slice(0, 4)), body.slice(4)); } };
  loadSeq(demoSequencer());
  let receiving = false;
  // row 56i: the stored system settings set at the panel (as the user's unit: REMOTE, Sync Out ON) and the sequencer
  const settings = { syncMode: 2, syncOut: 1 };
  let playing = false;
  const normalMode = () => get(A(0, 0x40, 0, 0x7f)) !== 0;
  const seqReply = (a, size) => {
    const end = a + size;
    const out = [];
    for (const [addr, data] of [...seqMsgs.entries()].sort((x, y) => x[0] - y[0])) {
      if (addr < a || addr > end) continue;
      out.push(dt1(MODEL, 0x10, intToAddr(addr), data.slice(0, Math.min(data.length, end - addr + 1))));
    }
    return out;
  };

  return {
    mem,
    /** The sequencer memory as the unit holds it ({ tables, songs, patterns }). */
    sequencer: () => SQ.memoryFromMsgs([...seqMsgs.entries()].map(([addr, data]) => dt1(MODEL, 0x10, intToAddr(addr), data))),
    /** Waiting for a bulk dump (the panel's Bulk Dump receive): it keeps what it is not sent (row 56j). */
    bulkReceive(on = true) { receiving = on; },
    get receiving() { return receiving; },
    /** The panel's system settings (row 56i): { syncMode: 0 INT | 1 SLAVE | 2 REMOTE, syncOut: 0 | 1 }. */
    settings,
    /** Whether its own sequencer plays (Start taken). */
    get playing() { return playing; },
    handle(d) {
      // Start / Continue / Stop: taken in Normal mode with Sync Mode REMOTE (SLAVE waits for the clock: not modelled)
      if (d.length === 1 && (d[0] === 0xfa || d[0] === 0xfb)) { if (normalMode() && settings.syncMode === 2) playing = true; return []; }
      if (d.length === 1 && d[0] === 0xfc) { playing = false; return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, d[2], 0x06, 0x02, 0x41, 0x03, 0x01, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0xf7]];
      if (d[1] !== 0x41 || d[3] !== MODEL[0] || d[4] !== MODEL[1] || ![0x10, 0x7f].includes(d[2])) return null;
      const body = Array.from(d.subarray(6, d.length - 2));
      if (checksum(body) !== d[d.length - 2]) return null;
      const a = addrToInt(body.slice(0, 4));
      const seq = body[0] !== 0; // the sequencer section: 10-15, 40-71 (the sound module's addresses start 00)
      // while its sequencer plays the unit answers no sequencer request (row 56h)
      if (seq && d[5] === 0x11) return playing ? [] : seqReply(a, addrToInt(body.slice(4, 8)));
      if (seq && d[5] === 0x12) {
        if (!receiving) return [];
        // a song's or user pattern's first packet starts it anew (OS 1.03 FFED8B / FFEE74)
        const [aa, bb, cc, dd] = body;
        const song = aa === SQ.SONG.aa, pat = aa >= 0x40 && aa <= 0x71;
        if ((song && cc === 0 && dd === 0) || (pat && bb === 0 && cc === 0 && dd === 0)) {
          for (const k of [...seqMsgs.keys()]) { const x = intToAddr(k); if (x[0] === aa && (!song || x[1] === bb)) seqMsgs.delete(k); }
        }
        seqMsgs.set(a, body.slice(4));
        return [];
      }
      if (d[5] === 0x11) {
        const [, aa, bb] = intToAddr(a);
        if (aa === 0x48 && a === A(0, 0x48, 0, 0)) return packets(a, bulk48());
        // the 49 bulk as the OS sends it: from the record field the address names, upward (roland-mc303-sm.js)
        if (aa === 0x49 && bb >> 4 < 2 && !(bb & 1) && intToAddr(a)[3] === 0) return packets(a, SM.bulk49Sent(drumData(), bb >> 4, (bb & 15) >> 1, addrToInt(body.slice(4, 8))));
        const n = paramSizeAt(a);
        if (!n) return null;
        // the names the OS keeps nowhere (40 1x 50, 41 m0 00): 12 spaces from its start-up image
        if ((aa === 0x40 && intToAddr(a)[3] === 0x50) || aa === 0x41) if (n === 12) return [dt1(MODEL, 0x10, intToAddr(a), Array(12).fill(0x20))];
        return [dt1(MODEL, 0x10, intToAddr(a), Array.from({ length: n }, (_, i) => get(a + i)))];
      }
      if (d[5] === 0x12) {
        const data = body.slice(4);
        const [, aa] = intToAddr(a);
        if (aa === 0x48) {
          // a part image (or part of one): write its parameters
          const nib = bulk48();
          data.forEach((x, i) => { nib[a - A(0, 0x48, 0, 0) + i] = x & 15; });
          for (let b = 0; b < 16; b++) {
            const off = 0x90 + SM.bulkIndexOf(b) * 0xe0;
            const img = Uint8Array.from({ length: 112 }, (_, k) => (nib[off + 2 * k] << 4) | nib[off + 2 * k + 1]);
            const bd = SM.partFromBulk(img);
            for (let i = 0; i < 256; i++) mem.set(A(0, 0x40, (i < 128 ? 0x10 : 0x20) | b, i & 127), bd[i]);
          }
          return [];
        }
        if (aa === 0x49) {
          // the 49 bulk as the OS takes it: the manual's order from 49 m0 00 (the name at mE 00 dropped)
          const m = intToAddr(a)[2] >> 4;
          if (m > 1) return [];
          const base = A(0, 0x49, m << 4, 0);
          const nib = new Map(data.map((x, i) => [a - base + i, x]));
          const d = drumData();
          SM.drumsFromBulk49Taken(nib, m, d);
          for (let k = 0; k < 8; k++) for (let n = 0; n < 128; n++) mem.set(addrToInt(SM.drumAddr(m, k, n)), d[SM.drumOffset(m, k, n)]);
          return [];
        }
        // what the OS drops: 40 01 20 (F88F89), the part names 40 1x 50 (F89735), the drum map names 41 m0 00 (F89874)
        const [, , bb, cc] = intToAddr(a);
        if (aa === 0x40 && ((bb === 0x01 && cc === 0x20) || ((bb & 0xf0) === 0x10 && cc === 0x50))) return [];
        if (aa === 0x41 && (bb & 15) === 0) return [];
        data.forEach((x, i) => mem.set(a + i, x));
        // MODE SET (40 00 7F): the system name reads "GS Sound Source " in Sound Module mode, "MC..." in Normal mode
        // (on the unit 2026-12-14, row 56f: the editor reads it to know the switch is done)
        if (a === A(0, 0x40, 0, 0x7f) && (data[0] === 0 || data[0] === 0x7f)) [...(data[0] ? 'MC' : 'GS')].forEach((ch, i) => mem.set(A(0, 0x40, 1, i), ch.charCodeAt(0)));
        // row 56i: Sound Module mode stops the sequencer and stores Sync Mode INT and Sync Out OFF (the switch back keeps them)
        if (a === A(0, 0x40, 0, 0x7f) && data[0] === 0) { playing = false; settings.syncMode = 0; settings.syncOut = 0; }
        // USE FOR RHYTHM PART (40 1x 15): the OS's setter keeps the map in part byte 05's bits 5-6 (F809C6)
        if (aa === 0x40 && (bb & 0xf0) === 0x10 && cc <= 0x15 && cc + data.length > 0x15 && [1, 2].includes(data[0x15 - cc])) mem.set(A(0, 0x40, bb, SM.MAP_BITS), data[0x15 - cc]);
        // a rhythm part's tone (40 1x 00), even the one it holds, or its USE FOR RHYTHM PART set to MAP1 / MAP2 reloads
        // that map from the rhythm set (on the unit 2026-12-14, kit_live.py: part R's tone reloads MAP1, a MAP2 part's
        // tone or setting a part to MAP2 reloads MAP2)
        if (aa === 0x40 && (bb & 0xf0) === 0x10 && (cc === 0 || (cc <= 0x15 && cc + data.length > 0x15))) {
          const use = get(A(0, 0x40, bb, 0x15));
          if (use === 1 || use === 2) {
            const img = rhythmSetMap(get(A(0, 0x40, bb, 1)));
            for (let k = 0; k < 8; k++) for (let n = 0; n < 128; n++) mem.set(addrToInt(SM.drumAddr(use - 1, k, n)), img[k][n]);
          }
        }
        return [];
      }
      return null;
    },
  };
}
