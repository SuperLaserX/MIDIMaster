// Korg microX simulator (demo mode and tests): the memories, the edit buffers and the mode, answering the requests and
// taking the dumps, writes and parameter changes as the OS 1.05 does (korg-microx-midi.js; docs/devices/korg-microx.md).
// Which mode takes which dump follows Korg's editor (it switches the mode before each current dump): 40 in the
// program modes, 49 in the combination modes, 4A in Multi; refused with 24 elsewhere, as a 41 for another mode is.

import * as X from './korg-microx-data.js';
import { MODEL, pack, unpack, fn, isMx } from './korg-microx-midi.js';
import { MICROX, countsOf } from './korg-microx-model.js';
import { SIZE } from './korg-microx-params.js';
import { programParams, soundParams, kitParams, arpParams, extParams } from './korg-microx-objects.js';
import { writeParam } from '../../core/model/memmap.js';

const named = (size, name) => { const d = new Uint8Array(size); for (let i = 0; i < 16; i++) d[i] = name.charCodeAt(i) || 32; return d; };
const PB = ['A', 'B', 'C', 'D', 'E'];

export function initProgram(name = 'Init Program', model = MICROX) {
  const d = Uint8Array.from(model.initProgram);
  for (let i = 0; i < 16; i++) d[i] = name.charCodeAt(i) || 32;
  return d;
}
/** Timbre / track defaults: INT on its channel, full key and velocity zones, volume 100, pan centre. */
function initPart(d, at, { on, channel, program = 0 }) {
  d[at] = program >> 8; d[at + 1] = program & 255;
  d[at + 2] = ((on ? 0 : 1) << 5) | channel;
  d[at + 5] = 100; d[at + 0x0b] = 64; d[at + 0x0c] = 0; d[at + 0x0d] = 0; d[at + 0x10] = 1;
  d[at + 0x14] = 0xff; // portamento PRG (-1)
  d[at + 0x06] = 0xe7; // bend range PRG (-25)
  d[at + 0x11] = 0xff; d[at + 0x12] = 0xff; // MIDI filters on
  d[at + 0x15] = 127; d[at + 0x16] = 0; d[at + 0x18] = 127; d[at + 0x19] = 1;
}
export function initCombi(name = 'Init Combi') {
  const d = named(SIZE.combination, name);
  for (let t = 0; t < 8; t++) initPart(d, 0x80 + 0x1c * t, { on: t === 0, channel: 16 });
  d[0x60] = 120; d[0x50] = 127; d[0x51] = 127;
  return d;
}
export function initMulti(name = 'Init Multi') {
  const d = named(SIZE.multi, name);
  for (let t = 0; t < 16; t++) {
    initPart(d, 0x80 + 0x1c * t, { on: true, channel: t });
    const at = 0x3c0 + 16 * t;
    const tn = `TRACK ${t + 1}`;
    for (let i = 0; i < 16; i++) d[at + i] = tn.charCodeAt(i) || 32;
  }
  d[0x60] = 120; d[0x50] = 127; d[0x51] = 127;
  return d;
}
export const initKit = (name = 'Init Kit') => named(SIZE.drumkit, name);
export function initArp(name = 'Init Pattern') {
  const d = named(SIZE.arppattern, name);
  d[0x11] = 8; // length
  for (let s = 0; s < 48; s++) d.set([0, 50, 64, 0, 0, 0], 0x20 + 6 * s); // empty steps: gate 50%, velocity 64
  return d;
}
export const initExt = (n = 0) => named(SIZE.extcontrol, `ExternalSet${String(n).padStart(3, '0')}`);
export function initGlobal() {
  const d = new Uint8Array(SIZE.global);
  X.DEFAULT_CATEGORIES.forEach((c, i) => { for (let k = 0; k < 16; k++) d[0x148 + 16 * i + k] = c.charCodeAt(k) || 32; });
  return d;
}

// 41 / 53 / 6D / 6F: the parameter each address names (built on first use)
let maps = null;
function addressMaps() {
  if (maps) return maps;
  const by = (params) => { const m = new Map(); for (const p of params) if (p.sg != null && p.sg >= 0 && p.si != null && !p.spare) m.set(`${p.sg}:${p.si}`, p); return m; };
  const kit = new Map();
  for (const p of kitParams()) if (!p.spare) kit.set(`${p.note}:${p.si}`, p);
  const arp = new Map();
  for (const p of arpParams()) if (!p.spare && p.test === undefined) arp.set(`${p.step ?? 0}:${p.tone ?? 0}:${p.si}`, p);
  const ext = new Map();
  for (const p of extParams()) ext.set(String(p.si), p);
  maps = { 3: by(programParams().filter((p) => p.perf === undefined)), 1: by(soundParams('combination')), 4: by(soundParams('multi')), kit, arp, ext };
  return maps;
}
const s14 = (hi, lo) => { const v = (hi << 7) | lo; return v & 0x2000 ? v - 0x4000 : v; };

/** The unit (model: MICROX or X50, korg-microx-model.js). The X50 refuses the external control messages with 24 (its
 *  parser answers a 6E so: re/korg/microx/work/x50/parser_run.py; 1E / 6F are assumed the same, never sent to it). */
export function simulate(model = MICROX) {
  const COUNTS = countsOf(model);
  const BANKS = model.programBanks;
  const programs = Array.from({ length: COUNTS.program }, (_, i) => initProgram(`Program ${PB[i >> 7]}${String(i & 127).padStart(3, '0')}`, model));
  const combis = Array.from({ length: COUNTS.combination }, (_, i) => initCombi(`Combi ${PB[i >> 7]}${String(i & 127).padStart(3, '0')}`));
  const multis = Array.from({ length: COUNTS.multi }, (_, i) => initMulti(`Multi ${String(i).padStart(3, '0')}`));
  const kits = Array.from({ length: COUNTS.drumkit }, (_, i) => initKit(`Kit ${String(i).padStart(2, '0')}`));
  const arps = Array.from({ length: COUNTS.arppattern }, (_, i) => initArp(`Pattern U${String(i).padStart(3, '0')}`));
  const exts = Array.from({ length: COUNTS.extcontrol }, (_, i) => initExt(i));
  const extOnly = (f) => !model.ext && (f === 0x1e || f === 0x6e || f === 0x6f);
  const glob = initGlobal();
  const s = {
    mode: 0, channel: 0, flags: 0x07, filters: 0x1f, protect: false,
    prog: Uint8Array.from(programs[0]), combi: Uint8Array.from(combis[0]), multi: Uint8Array.from(multis[0]),
    progAt: [0, 0], combiAt: [0, 0], multiAt: 0, bank: [0, 0], log: [],
  };
  const hdr = (f) => [0xf0, 0x42, 0x30 | s.channel, MODEL, f];
  const reply = (f, extra = [], data = null) => [[...hdr(f), ...extra, ...(data ? pack(data) : []), 0xf7]];
  const ok = () => reply(0x23);
  const refuse = () => reply(0x24);
  const cat = (list) => { if (!list.length) return new Uint8Array(0); const out = new Uint8Array(list.length * list[0].length); list.forEach((x, i) => out.set(x, i * x.length)); return out; };
  const put = (list, size, data, from = 0) => { for (let i = 0; from + i < list.length && (i + 1) * size <= data.length; i++) list[from + i] = data.slice(i * size, (i + 1) * size); };
  const modeData = () => reply(0x42, [s.mode, 0x06, s.flags & 0x7f, s.filters & 0x7f, 0, 0x02, s.progAt[0], s.progAt[1], 0, 0x00, s.combiAt[0], s.combiAt[1], 0, 0x04, 0, s.multiAt, 0, 0x21, 0, 0, 0]);
  const progMode = () => s.mode === 2 || s.mode === 3;
  const selected = (bank, n) => [[0xb0 | s.channel, 0, bank === 5 ? 0x79 : bank === 6 ? 0x78 : glob[842] & 0x10 ? 0x3f : 0], [0xb0 | s.channel, 0x20, bank < 5 ? bank : 0], [0xc0 | s.channel, n]];
  const combiMode = () => s.mode === 0 || s.mode === 1;
  const sizeOf = { 0x40: SIZE.program, 0x49: SIZE.combination, 0x4a: SIZE.multi, 0x51: SIZE.global };
  const body = (d, head) => unpack(d.slice(head, -1));
  const select = (n) => {
    const [msb, lsb] = s.bank;
    const bank = msb === 0x79 ? 5 : msb === 0x78 ? 6 : lsb;
    if (progMode()) {
      if (bank < BANKS) { s.prog = Uint8Array.from(programs[bank * 128 + n]); s.progAt = [bank, n]; } else if (bank >= 5) s.progAt = [bank, n];
    } else if (combiMode() && bank < 3) { s.combi = Uint8Array.from(combis[bank * 128 + n]); s.combiAt = [bank, n]; }
  };
  return {
    state: s, model, programs, combis, multis, kits, arps, exts, global: glob,
    handle(d) {
      s.log.push(Array.from(d));
      const st = d[0] & 0xf0;
      if (st === 0xb0 && (d[0] & 15) === s.channel) {
        if (d[1] === 0) s.bank[0] = d[2];
        else if (d[1] === 0x20) s.bank[1] = d[2];
        return [];
      }
      if (st === 0xc0 && (d[0] & 15) === s.channel) { select(d[1]); return []; }
      if (d[0] === 0xf3) { if (s.mode === 4) { s.multiAt = d[1]; s.multi = Uint8Array.from(multis[d[1]]); } return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, s.channel, 0x06, 0x02, 0x42, MODEL, 0x00, model.member, 0x00, 0x01, 0x00, 0x01, 0x08, 0xf7]];
      if (d[1] === 0x7f && d[3] === 0x04 && d[4] === 0x01) { s.volume = d[5] | (d[6] << 7); return []; }
      if (!isMx(d)) return null;
      if ((d[2] & 15) !== s.channel) return null; // SysEx on the global channel only
      const f = fn(d);
      if (extOnly(f)) return refuse();
      switch (f) {
        case 0x12: return modeData();
        case 0x4e: if (![0, 1, 2, 3, 4, 6].includes(d[5])) return refuse(); s.mode = d[5]; return ok();
        case 0x10: return reply(0x40, [0], s.prog);
        case 0x19: return reply(0x49, [0], s.combi);
        case 0x16: return reply(0x4a, [0], s.multi);
        case 0x0e: return reply(0x51, [0], glob);
        case 0x0f: return reply(0x50, [model.allFlag, 0], Uint8Array.from([...glob, ...cat(kits), ...cat(arps), ...cat(combis), ...cat(programs), ...cat(multis), ...cat(exts)]));
        case 0x1c: case 0x1d: {
          const prog = f === 0x1c;
          const t = d[5] >> 4;
          const bank = d[5] & 15;
          const list = prog ? programs : combis;
          const banks = prog ? BANKS : 3;
          if (bank >= banks) return refuse();
          const pick = t === 0 ? list : t === 1 ? list.slice(bank * 128, bank * 128 + 128) : [list[bank * 128 + d[6]]];
          return reply(prog ? 0x4c : 0x4d, [prog ? model.allFlag : 0, d[5], d[6]], cat(pick));
        }
        case 0x18: return reply(0x48, [d[5], d[6], 0], cat(d[5] ? [multis[d[6]]] : multis));
        case 0x0d: return reply(0x52, [d[5], d[6], 0], cat(d[5] ? [kits[d[6]]] : kits));
        case 0x34: { const t = d[5] >> 6; const n = (d[6] << 7) | d[7]; return reply(0x69, [d[5], d[6], d[7]], cat(t ? [arps[n]] : arps)); }
        case 0x1e: return reply(0x6e, [d[5], d[6], 0], cat(d[5] ? [exts[d[6]]] : exts));
        // the edit buffers take their dumps in any mode (live 2026-12-21)
        case 0x40: s.prog = body(d, 6).slice(0, sizeOf[f]); return ok();
        case 0x49: s.combi = body(d, 6).slice(0, sizeOf[f]); return ok();
        case 0x4a: s.multi = body(d, 6).slice(0, sizeOf[f]); return ok();
        case 0x51: glob.set(body(d, 6).slice(0, SIZE.global)); return ok();
        case 0x50: {
          const a = body(d, 7);
          let o = 0;
          const take = (list, size) => { put(list, size, a.slice(o, o + size * list.length)); o += size * list.length; };
          glob.set(a.slice(0, SIZE.global)); o = SIZE.global;
          take(kits, SIZE.drumkit); take(arps, SIZE.arppattern); take(combis, SIZE.combination); take(programs, SIZE.program); take(multis, SIZE.multi); take(exts, SIZE.extcontrol);
          return ok();
        }
        case 0x4c: case 0x4d: {
          const prog = f === 0x4c;
          const t = d[6] >> 4;
          const bank = d[6] & 15;
          const list = prog ? programs : combis;
          const size = prog ? SIZE.program : SIZE.combination;
          put(list, size, body(d, 8), t === 0 ? 0 : t === 1 ? bank * 128 : bank * 128 + d[7]);
          return ok();
        }
        case 0x48: put(multis, SIZE.multi, body(d, 8), d[5] ? d[6] : 0); return ok();
        case 0x52: put(kits, SIZE.drumkit, body(d, 8), d[5] ? d[6] : 0); return ok();
        case 0x69: put(arps, SIZE.arppattern, body(d, 8), d[5] >> 6 ? (d[6] << 7) | d[7] : 0); return ok();
        case 0x6e: put(exts, SIZE.extcontrol, body(d, 8), d[5] ? d[6] : 0); return ok();
        // a write selects the slot written and sends it, as the unit does: bank select, program change, the dump, 21
        case 0x11: if (!progMode() || s.protect || d[5] >= BANKS) return reply(0x22); programs[d[5] * 128 + d[6]] = Uint8Array.from(s.prog); s.progAt = [d[5], d[6]]; return [...selected(d[5], d[6]), ...reply(0x40, [0], s.prog), ...reply(0x21)];
        case 0x1a: if (!combiMode() || s.protect || d[5] > 2) return reply(0x22); combis[d[5] * 128 + d[6]] = Uint8Array.from(s.combi); s.combiAt = [d[5], d[6]]; return [...selected(d[5], d[6]), ...reply(0x49, [0], s.combi), ...reply(0x21)];
        case 0x17: if (s.mode !== 4 || s.protect) return reply(0x22); multis[d[6]] = Uint8Array.from(s.multi); s.multiAt = d[6]; return [[0xf3, d[6]], ...reply(0x4a, [0], s.multi), ...reply(0x21)];
        case 0x41: {
          const mm = d[5];
          if (mm !== s.mode) return refuse(); // the unit's own mode only (live: 24 otherwise)
          if (mm === 2 || mm === 6) return ok(); // Performance Editor, arpeggio pattern setup
          // Combi Play: group sg is Combi Edit's sg + 1 (timbres, arpeggiators); 0Bh the play page's own five
          if (mm === 0 && d[7] >= 0x0b) return ok();
          const buf = mm === 3 ? s.prog : mm <= 1 ? s.combi : mm === 4 ? s.multi : null;
          const p = buf && addressMaps()[mm === 0 ? 1 : mm]?.get(`${mm === 0 ? d[7] + 1 : d[7]}:${(d[8] << 7) | d[9]}`);
          if (!p) return refuse();
          writeParam(buf, p, s14(d[10], d[11]));
          return ok();
        }
        case 0x53: { // Global mode only; the key byte is the dump slot + 12 (0-12 all slot 0)
          const p = addressMaps().kit.get(`${Math.max(0, d[6] - 12)}:${d[8]}`);
          if (s.mode !== 6 || !p || d[5] >= kits.length) return refuse();
          writeParam(kits[d[5]], p, s14(d[9], d[10]));
          return ok();
        }
        case 0x6d: {
          const n = (d[6] << 7) | d[7];
          const p = addressMaps().arp.get(`${d[8]}:${d[9]}:${d[11]}`) || addressMaps().arp.get(`0:0:${d[11]}`);
          if (!p || n >= arps.length) return refuse();
          writeParam(arps[n], p, s14(d[12], d[13]));
          return ok();
        }
        case 0x6f: {
          const p = addressMaps().ext.get(String(d[7]));
          if (!p || d[5] >= exts.length) return refuse();
          writeParam(exts[d[5]], p, s14(d[8], d[9]));
          return ok();
        }
        default: return null;
      }
    },
  };
}
