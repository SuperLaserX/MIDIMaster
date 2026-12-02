// Korg microKORG S (korg-microkorg-s.js over korg-microkorg.js). Korg's microKORG S MIDI implementation (re/, not in
// git) is used when present: every program parameter of the editor is checked against its Tables 1-3 (byte, bits and
// the parameter ID its key names). No S OS is available, so nothing runs the S's own receiver: the editor is checked
// against the simulator, which does what the MIDI implementation documents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import def, * as S from '../js/devices/defs/korg-microkorg-s.js';
import mk, * as MK from '../js/devices/defs/korg-microkorg.js';
import ms2000, * as MS from '../js/devices/defs/korg-ms2000.js';
import { deviceFamily } from '../js/devices/families.js';
import { getDevice } from '../js/devices/registry.js';

const MIDIIMP = 're/microkorg-s/dl/microKORG_S_MIDIimp.txt';
const ctx = { deviceId: 0, channel: 0 };
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const P = S.PROGRAM_SIZE;
const u8 = (m) => Uint8Array.from(m);

/** An api whose client answers from the simulator (what the editor's fetch / scan code sees). */
function simApi(sim) {
  const client = {
    s: { timeout: 50, bytesPerSecond: 1e9 },
    request: async (bytes, { match }) => {
      const r = (sim.handle(u8(bytes)) || []).map(u8).find((x) => match(null, x));
      if (!r) throw new Error('no answer');
      return { raw: r };
    },
  };
  return { g: { client }, ctx };
}

test('microKORG S: identity family 40 01 member 01, its own model ID 00 01 40; the microKorg and MS2000 do not claim it', () => {
  const id = u8([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x40, 0x01, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0xf7]);
  assert.equal(def.describeIdentity(id), 'Korg microKORG S (OS 1.00)');
  assert.ok(def.identity(id));
  for (const other of [mk, ms2000]) { assert.equal(other.describeIdentity(id), null); assert.equal(other.identity(id), false); }
  const mkId = u8([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x58, 0x00, 0x11, 0x00, 0x03, 0x01, 0x01, 0x00, 0xf7]);
  assert.equal(def.identity(mkId), false);
  assert.equal(def.describeIdentity(mkId), null);
  // the messages (3 of the MIDI implementation): 2-byte program numbers, 7-bit LSB first
  assert.deepEqual(S.msg.programRequest(ctx), [0xf0, 0x42, 0x30, 0x00, 0x01, 0x40, 0x10, 0xf7]);
  assert.deepEqual(S.msg.oneProgramRequest({ deviceId: 5 }, 200), [0xf0, 0x42, 0x35, 0x00, 0x01, 0x40, 0x1c, 72, 1, 0xf7]);
  assert.deepEqual(S.msg.writeProgram(ctx, 255), [0xf0, 0x42, 0x30, 0x00, 0x01, 0x40, 0x11, 0x7f, 0x01, 0xf7]);
  assert.deepEqual(S.msg.globalRequest(ctx).slice(6), [0x0e, 0xf7]);
  assert.deepEqual(S.msg.allProgramsRequest(ctx).slice(6), [0x0f, 0xf7]);
  // dump sizes: NOTE 1-3 (291, 74 314 and 229 data bytes), as the Korg Sound Editor checks them
  assert.equal(S.msg.program(ctx, S.initProgram()).length, 7 + 291 + 1);
  assert.equal(S.msg.oneProgram(ctx, 3, S.initProgram()).length, 9 + 291 + 1);
  assert.equal(S.msg.global(ctx, S.initGlobal()).length, 7 + 229 + 1);
  assert.equal(S.msg.allPrograms(ctx, new Uint8Array(256 * P)).length, 7 + 74314 + 1);
  // each editor recognises only its own messages
  const sProg = u8(S.msg.program(ctx, S.initProgram()));
  const mkProg = u8(MK.msg.program(ctx, MK.initProgram()));
  assert.ok(def.recognise(sProg));
  assert.ok(!def.recognise(mkProg));
  assert.ok(!mk.recognise(sProg) && !ms2000.recognise(sProg));
  assert.ok(def.isRequest(u8(S.msg.oneProgramRequest(ctx, 1))));
  assert.equal(def.describe(u8(S.msg.writeProgram(ctx, 130))), 'microKORG S program write request C.13');
  // registered: catalog entry, definition, front page family (virtual analog, as the microKorg)
  const e = getDevice('korg-microkorg-s');
  assert.ok(e?.hasDef);
  assert.equal(e.model, 'microKORG S');
  assert.equal(deviceFamily({ id: e.id, type: e.type }), 'va');
});

test('microKORG S: the program is the microKorg program (same bytes, keys, values and texts)', () => {
  assert.equal(S.PROGRAM.length, MK.PROGRAM.length);
  S.PROGRAM.forEach((p, i) => {
    const q = MK.PROGRAM[i];
    for (const k of ['key', 'offset', 'shift', 'bits', 'size', 'signed', 'bias', 'min', 'max', 'readOnly', 'group', 'section', 'timbre', 'vocoder', 'sendKey']) assert.equal(p[k], q[k], `${q.key} ${k}`);
    assert.deepEqual(p.options, q.options, `${q.key} options`);
    if (q.format) for (const v of [-100, -63, -12, -1, 0, 1, 12, 63, 64, 127]) assert.equal(p.format(v), q.format(v));
    assert.ok(!/microKorg sets/.test(p.help || ''), `${p.key}: ${p.help}`);
    if (p.readOnly && p.group === 'Not on the panel') assert.match(p.help, p.key === 'v2b' ? /^No page on the microKORG S: 0 \(stored 64\)/ : /^Reserved on the microKORG S/);
  });
  assert.equal(S.LISTS, MK.LISTS);
  assert.deepEqual(Array.from(S.initProgram()), Array.from(MK.initProgram()));
});

// Tables 1-3 of the S MIDI implementation: byte (+ timbre / vocoder offset), bits and the parameter ID of each row
function docRows(text, from, to) {
  const lines = text.slice(text.indexOf(from), text.indexOf(to)).split(/\r?\n/);
  const rows = [];
  let byte = null;
  for (const ln of lines) {
    if (!ln.startsWith('|') || /^\|[-+ ]*$/.test(ln.replace(/-/g, ''))) continue;
    const cells = ln.split('|').slice(1, -1);
    if (cells.length < 2) continue;
    const head = cells[0].trim();
    const m = head.match(/^\+?(\d+)(?:~(\d+))?\s*(?:B(\d)(?:[~,](\d))?)?$/);
    const b = head.match(/^B(\d)(?:[~,](\d))?$/);
    if (m) byte = [Number(m[1]), Number(m[2] ?? m[1])];
    else if (!b) continue;
    const bits = m ? (m[3] !== undefined ? [Number(m[3]), Number(m[4] ?? m[3])] : [0, 7]) : [Number(b[1]), Number(b[2] ?? b[1])];
    const ids = cells.slice(-2).map((c) => {
      const x = c.trim().match(/^([0-9A-F]{2}):([0-9A-F]{2})(?:~([0-9A-F]{2}))?$/);
      return x ? (parseInt(x[1], 16) << 7) + parseInt(x[2], 16) : c.trim() === '--:--' ? null : undefined;
    });
    rows.push({ byte, bits, ids, label: cells[1].trim() });
  }
  return rows;
}

test('microKORG S MIDI implementation: every program parameter at its byte and bits, the parameter ID its key names', { skip: !existsSync(MIDIIMP) && 'no MIDI implementation (re/microkorg-s/dl)' }, () => {
  const text = readFileSync(MIDIIMP, 'latin1');
  const t1 = docRows(text, 'TABLE 1 :', 'TABLE 2 :');
  const t2 = docRows(text, 'TABLE 2 :', 'TABLE 3 :');
  const t3 = docRows(text, 'TABLE 3 :', 'TABLE 4 :');
  // the parameter ID a key names (the MS2000 41 IDs: common c<ID>, timbre 1 40h + offset, timbre 2 D0h + offset, vocoder 160h + offset)
  const idOf = (p) => {
    const k = p.key;
    if (k === 'cLayer') return 0x10;
    if (k === 'cOct') return 0x2b;
    if (k === 'cLast') return 0x2d;
    if (/^cStep\d$/.test(k)) return 0x30 + Number(k.slice(5)) - 1;
    let m = k.match(/^c([0-9a-f]+)$/); if (m) return parseInt(m[1], 16);
    m = k.match(/^t([12])_([0-9a-f]+)$/); if (m) return (m[1] === '1' ? 0x40 : 0xd0) + parseInt(m[2], 16);
    m = k.match(/^v([0-9a-f]+)$/); if (m) return 0x160 + parseInt(m[1], 16);
    return undefined;
  };
  // no parameter ID in the MIDI implementation: E.F.Sense and the E.F. hold levels
  const noId = (p) => p.key === 'v25' || /^v7[0-9a-f]$/.test(p.key);
  let checked = 0;
  for (const p of S.PROGRAM) {
    const [rows, rel, col] = p.section === 'common' ? [t1, p.offset, 0] : p.vocoder ? [t3, p.offset - 38, 0] : [t2, p.offset - (p.timbre ? 146 : 38), p.timbre];
    const lo = p.shift ?? 0;
    const hi = lo + Math.min(p.bits ?? 8, 8) - 1;
    const at = rows.filter((r) => rel >= r.byte[0] && rel <= r.byte[1] && r.bits[0] <= hi && r.bits[1] >= lo);
    const row = at.find((r) => r.label !== 'not use') ?? at[0];
    assert.ok(row, `${p.key} ${p.label}: byte ${rel} bits ${lo}-${hi} is in the MIDI implementation`);
    const ids = rows === t2 ? row.ids : [row.ids[row.ids.length - 1]];
    let doc = ids[col] ?? ids[0];
    if (doc !== null && doc !== undefined && row.bits[1] - row.bits[0] === 7 && p.bits === 1) doc += lo; // 15 B0~7: 00:30~37
    // the vocoder velocity sense has an ID but one value (Table 3: 64=0); the other fixed bytes are reserved
    if (p.readOnly && p.group === 'Not on the panel') assert.equal(doc, p.key === 'v2b' ? idOf(p) : null, `${p.key} ${p.label}: reserved (${row.label})`);
    else if (noId(p)) assert.equal(doc, null, `${p.key} ${p.label}: no parameter ID`);
    else assert.equal(doc, idOf(p), `${p.key} ${p.label}: ${row.label} ${doc?.toString(16)}`);
    checked++;
  }
  assert.equal(checked, S.PROGRAM.length);
  // and the other way: every parameter ID of Tables 1-3 has its parameter (the name: Rename; the odd vocoder
  // channels [1], [3] ... = the even ones: a band writes both)
  const have = new Set(S.PROGRAM.map(idOf).filter((x) => x !== undefined));
  const want = [];
  for (const r of t1) if (typeof r.ids[1] === 'number' && r.label !== 'Program Name') want.push(...(r.label === 'Trigger Pattern' ? [0, 1, 2, 3, 4, 5, 6, 7].map((i) => r.ids[1] + i) : [r.ids[1]]));
  for (const r of t2) for (const x of r.ids) if (typeof x === 'number') want.push(x);
  for (const r of t3) if (typeof r.ids[1] === 'number' && !/^CH (LEVEL|PAN) \[\d*[13579]\]$/.test(r.label)) want.push(r.ids[1]);
  assert.ok(want.length > 150, `${want.length} parameter IDs`);
  for (const x of want) assert.ok(have.has(x), `parameter ID ${(x >> 7).toString(16)}:${(x & 127).toString(16)} has a parameter`);
  // the S header, identity and the dumps it documents
  assert.match(text, /00,01,40 :microKORG S ID/);
  assert.match(text, /\|\s+40\s+\| microKORG S\s+\( Family ID\s+\(LSB\)\)/);
  assert.match(text, /254\*256Bytes\s+= 7\*9289\+1\s+-> 8\*9289\+\(1\+1\) => 74314Bytes/);
  assert.match(text, /\| 72\s+B1~7 \| \(Reserved\)[\s\S]*?\|\s+B0\s+\| Speaker/);
  assert.match(text, /\| 80~87\s+\| Favorite \[1\]~\[8\]/);
});

test('microKORG S: the global (Table 5): one owner per bit, the documented bytes covered, Speaker and Favorites', () => {
  const bits = new Map();
  for (const p of S.GLOBAL) {
    if (p.get) { for (const o of [3, 4]) for (let b = 0; b < 8; b++) bits.set(`${o}.${b}`, p.key); continue; }
    const lo = p.shift ?? 0;
    for (let b = lo; b < lo + (p.bits ?? 8); b++) { const k = `${p.offset}.${b}`; assert.ok(!bits.has(k), `${k}: ${bits.get(k)} and ${p.key}`); bits.set(k, p.key); }
  }
  // what Table 5 names (and the Korg Sound Editor 2.00 reads for the S: bytes 0-17, the knob CC map 18-58, 72 b0, 80-87)
  const named = ['0', '1', '2.0', '3', '4', '5.0', '5.2', '8.0', '8.1', '9.0', '9.1', '9.2', '9.3', '10', '11', '14', '15', '16.0', '16.1', '16.7', '17.0', '17.2', '17.6',
    ...Array.from({ length: 41 }, (_, i) => String(18 + i)), '72.0', ...Array.from({ length: 8 }, (_, i) => String(80 + i))];
  for (const n of named) {
    const has = n.includes('.') ? bits.has(n) : Array.from({ length: 8 }, (_, b) => `${n}.${b}`).every((k) => bits.has(k));
    assert.ok(has, `global ${n} has a parameter`);
  }
  // nothing on the reserved bytes (6-7, 12-13, 59-71, 72 b1-7, 73-79, 88-199)
  for (const k of bits.keys()) { const [o, b] = k.split('.').map(Number); assert.ok(o < 60 || (o === 72 && b === 0) || (o >= 80 && o < 88), `reserved ${k}: ${bits.get(k)}`); }
  const by = (k) => S.GLOBAL.find((p) => p.key === k);
  assert.equal(by('g72_0').label, 'Speaker');
  assert.deepEqual(by('g72_0').options, [[0, 'oFF'], [1, 'on']]);
  assert.equal(by('g2_0').group, 'MIDI', 'POSITION is on the MIDI page of the S');
  assert.equal(by('g87').options[255][1], 'd.88');
  // Send: the documented fixed values, SysEx on, protect off, the editor's channel
  const g = S.initGlobal();
  g[4] = 5; g[5] |= 1; g[9] = 7; g[14] = 9; g[16] = 3;
  const out = S.globalToSend(Uint8Array.from(g), 2, 0);
  assert.deepEqual([out[4], out[5] & 1, out[9] & 15, out[14], out[15], out[16]], [2, 0, 2, 0, 3, 0x80]);
  const sent = glob.sendAll.build(g, { deviceId: 2 });
  assert.equal(sent[2], 0x32);
  for (const p of S.GLOBAL) { const v = readParam(S.initGlobal(), p); const { min, max } = paramRange(p); if (!p.options) assert.ok(v >= min && v <= max, `${p.key} ${v}`); }
});

test('microKORG S: slots are 8 genre banks with sides A, b, C and d; Play is bank select and program change', () => {
  assert.equal(prog.slots.banks.length, 8);
  assert.equal(prog.slots.count, 32);
  const seen = new Set();
  for (let g = 0; g < 8; g++) for (let i = 0; i < 32; i++) seen.add(S.progOf(g, i));
  assert.equal(seen.size, 256);
  assert.equal(prog.slots.slotLabel(0, 0), 'A.11');
  assert.equal(prog.slots.slotLabel(1, 13), 'b.26', 'Owner’s Manual p.8 example');
  assert.equal(prog.slots.slotLabel(0, 16), 'C.11');
  assert.equal(prog.slots.slotLabel(7, 31), 'd.88');
  assert.equal(S.progOf(0, 16), 128);
  assert.deepEqual(prog.slots.recall(0, 16, { deviceId: 3 }), [[0xb3, 0, 0], [0xb3, 0x20, 1], [0xc3, 0]]);
  assert.deepEqual(prog.slots.recall(7, 15, ctx), [[0xb0, 0, 0], [0xb0, 0x20, 0], [0xc0, 127]]);
  const st = prog.slots.store(7, 31, ctx, S.initProgram());
  assert.deepEqual(st[0], S.msg.program(ctx, S.initProgram()));
  assert.deepEqual(st[1], [0xf0, 0x42, 0x30, 0x00, 0x01, 0x40, 0x11, 0x7f, 0x01, 0xf7]);
  // each change is the whole program into the edit buffer (one send key), as the Korg Sound Editor sends it
  const d = S.initProgram();
  writeParam(d, S.PROGRAM.find((p) => p.key === 't1_15'), 10);
  assert.deepEqual(prog.sendParam(null, 10, d, ctx), S.msg.program(ctx, d));
  assert.ok(S.PROGRAM.every((x) => x.sendKey === 'program'));
  assert.equal(def.gapAfter(u8(S.msg.program(ctx, d))), 200);
  assert.equal(def.gapAfter(u8(S.msg.writeProgram(ctx, 1))), 0);
});

test('microKORG S: simulator as documented: dumps, one-program requests and writes, protect, bank select, Search Device', () => {
  const sim = def.simulate();
  const one = (m) => sim.handle(u8(m)).map((r) => r[6]);
  assert.equal(sim.handle(u8([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]))[0][6], 0x40);
  assert.deepEqual(sim.handle(u8([0xf0, 0x42, 0x50, 0x00, 0x2a, 0xf7]))[0].slice(0, 10), [0xf0, 0x42, 0x50, 0x01, 0x00, 0x2a, 0x40, 0x01, 0x01, 0x00]);
  assert.deepEqual(one(S.msg.program(ctx, S.initProgram())), [0x23]);
  assert.deepEqual(one(S.msg.writeProgram(ctx, 200)), [0x21]);
  assert.deepEqual(Array.from(sim.programs[200]), Array.from(S.initProgram()));
  const x = S.initProgram(); x[0] = 0x41;
  assert.deepEqual(one(S.msg.oneProgram(ctx, 129, x)), [0x23]);
  assert.equal(sim.programs[129][0], 0x41);
  const r = sim.handle(u8(S.msg.oneProgramRequest(ctx, 129)))[0];
  assert.deepEqual([r[6], r[7], r[8]], [0x4c, 1, 1]);
  assert.equal(S._test.dumpData(r)[0], 0x41);
  sim.glob[5] |= 1;
  assert.deepEqual(one(S.msg.writeProgram(ctx, 5)), [0x22]);
  assert.deepEqual(one(S.msg.global(ctx, sim.glob)), [0x24]);
  assert.deepEqual(one(S.msg.oneProgram(ctx, 5, x)), [0x24]);
  sim.glob[5] &= 0xfe;
  sim.handle(u8([0xb0, 0x00, 0x00])); sim.handle(u8([0xb0, 0x20, 0x01])); sim.handle(u8([0xc0, 70]));
  assert.equal(sim.state.current, 198);
  assert.equal(S._test.nameOf(sim.state.edit), 'Program d.17');
  assert.equal(sim.handle(u8(MK.msg.program(ctx, MK.initProgram()))), null, 'no answer to the microKorg header');
});

test('microKORG S: the editor reads programs, names and the global through the documented requests', async () => {
  const sim = def.simulate();
  const api = simApi(sim);
  assert.equal(S._test.nameOf(await prog.slots.fetch(api, 3, 9)), 'Program b.42');
  assert.equal(S._test.nameOf(await prog.slots.fetch(api, 7, 31)), 'Program d.88');
  const names = [];
  await prog.slots.scanBank(api, 6, (i, n) => { names[i] = n; });
  assert.equal(names.length, 32);
  assert.deepEqual([names[0], names[8], names[16], names[31]], ['Program A.71', 'Program b.71', 'Program C.71', 'Program d.78']);
  assert.equal((await prog.fetch(api)).length, P);
  const g = await glob.fetch(api);
  assert.equal(g[72], 1);
  // Store, then read back the slot
  const d = S.initProgram(); d.set([0x53, 0x54], 0);
  for (const m of prog.slots.store(2, 20, ctx, d)) sim.handle(u8(m));
  assert.equal(S._test.nameOf(await prog.slots.fetch(api, 2, 20)), 'ST');
  assert.equal(S._test.nameOf(sim.programs[S.progOf(2, 20)]), 'ST');
});

test('microKORG S: Branch Library items and send-back of a complete dump', () => {
  const sim = def.simulate();
  const cur = u8(sim.handle(u8(S.msg.programRequest(ctx)))[0]);
  const all = u8(sim.handle(u8(S.msg.allProgramsRequest(ctx)))[0]);
  const gl = u8(sim.handle(u8(S.msg.globalRequest(ctx)))[0]);
  assert.equal(all.length, 7 + 74314 + 1);
  const items = def.libraryItems([cur, all, gl], ctx);
  assert.equal(items.length, 258);
  assert.deepEqual([items[0].label, items[255].label, items[256].object, items[257].label], ['Program A.11', 'Program d.88', 'global', 'Program (edit buffer)']);
  assert.deepEqual(items[200].msgs[1], u8(S.msg.writeProgram(ctx, 200)));
  const one = def.libraryItems([u8(S.msg.oneProgram(ctx, 140, S.initProgram()))], ctx);
  assert.deepEqual([one.length, one[0].label], [1, 'Program C.25']);
  // the 50 whole, the dump's edit buffer again after it, the global as it is
  const out = [cur, all, gl].flatMap((m) => def.rewriteOnSend(m, ctx) ?? [m]);
  assert.deepEqual(out.map((m) => m[6]), [0x40, 0x50, 0x40, 0x51]);
  assert.equal(out[2], out[0]);
  // another channel: the S takes SysEx on its global channel only
  const other = Uint8Array.from(gl); other[2] = 0x35;
  assert.equal(def.rewriteOnSend(other, ctx)[0][2], 0x30);
  assert.equal(def.skipOnSend(u8(S.msg.allProgramsRequest(ctx))), 'requests (they ask the microKORG S for data)');
  assert.equal(def.skipOnSend(all.slice(0, 500)), 'incomplete dumps');
  assert.equal(def.skipOnSend(all), null);
  const w = def.awaitOnSend(all);
  assert.ok(w.ok(u8([0xf0, 0x42, 0x30, 0x00, 0x01, 0x40, 0x23, 0xf7])));
  assert.ok(w.timeout > 40000, 'a 74 KB dump and its memory write');
  for (const m of out) assert.deepEqual(sim.handle(m).map((r) => r[6]), [0x23]);
});

test('microKORG S: translator: a microKorg program comes across byte for byte (one family), and back', () => {
  const d = MK.initProgram();
  d[14] = 3; d[15] = 0x5a; d[37] = 0xfe; d[38 + 20] = 77;
  const mkProg = mk.objects.find((o) => o.key === 'program');
  const c = mkProg.toCommon(d);
  assert.equal(c.extra.family, 'korg-microkorg');
  assert.deepEqual(Array.from(prog.fromCommon(c, null).data), Array.from(d));
  const back = prog.toCommon(d);
  assert.equal(back.extra.model, 'korg-microkorg-s');
  assert.deepEqual(Array.from(mkProg.fromCommon(back, null).data), Array.from(d));
  // an MS2000 program (another family): Split becomes Layer
  const ms = MS.initProgram();
  ms[16] = (ms[16] & 0xcf) | 0x10;
  const r = prog.fromCommon(ms2000.objects[0].toCommon(ms), null);
  assert.equal((r.data[16] >> 4) & 3, 2, 'Layer');
});
