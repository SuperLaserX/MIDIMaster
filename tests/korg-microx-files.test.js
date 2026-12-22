// Korg microX / X50 Editor files (korg-microx-files.js) and PCG import / export (korg-microx-pcg.js).
// Synthetic files only; the user's .X1prog files are read when present (never copied).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FILE_TYPES, ITEM_SIZES, ITEM_COUNTS, findFileType, identifyKorgFile, readKorgFile, writeKorgFile, convertModel,
  itemName, blankItem,
} from '../js/devices/defs/korg-microx-files.js';
import { identifyPcg, readPcg, writePcg, PCG_KINDS } from '../js/devices/defs/korg-microx-pcg.js';

// ---------------------------------------------------------------- helpers

let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) & 255;
function makeItem(object, name) {
  const d = new Uint8Array(ITEM_SIZES[object]);
  for (let i = 0; i < d.length; i++) d[i] = rnd();
  if (object !== 'global') {
    const n = name.padEnd(16, ' ').slice(0, 16);
    for (let i = 0; i < 16; i++) d[i] = n.charCodeAt(i);
  }
  return d;
}
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const BANKED = { program: true, combination: true };
const pos = (it) => (BANKED[it.object] ? it.bank * 128 + it.index : it.index);

function allItems() {
  const items = [];
  for (const object of ['combination', 'multi', 'program', 'drumkit', 'arppattern', 'extcontrol']) {
    for (let p = 0; p < ITEM_COUNTS[object]; p++) {
      const it = { object, data: makeItem(object, `${object.slice(0, 4)} ${p}`) };
      if (BANKED[object]) Object.assign(it, { bank: p >> 7, index: p & 127 });
      else Object.assign(it, { bank: 0, index: p });
      items.push(it);
    }
  }
  return items;
}

function checkFrame(bytes, type, model = 'microX') {
  const t = FILE_TYPES[type];
  assert.equal(ascii(bytes, 0, 4), t.id);
  assert.equal(be32(bytes, 4), bytes.length - 8, 'size field = length - 8');
  assert.equal(be32(bytes, 8), 1, 'version 1');
  assert.equal(be32(bytes, 12), 0);
  assert.equal(ascii(bytes, 16, 4), model === 'X50' ? 'KX50' : 'KX25');
  assert.ok(bytes.subarray(20, 32).every((x) => x === 0));
  assert.ok(bytes.subarray(bytes.length - 4).every((x) => x === 0), 'trailing zeros');
}

function sameItems(got, want) {
  assert.equal(got.length, want.length);
  const key = (it) => `${it.object}:${pos(it)}`;
  const map = new Map(want.map((it) => [key(it), it]));
  for (const it of got) {
    const w = map.get(key(it));
    assert.ok(w, `unexpected ${key(it)}`);
    assert.deepEqual(it.data, w.data, key(it));
    assert.equal(it.name, itemName(w.data));
  }
}

// ---------------------------------------------------------------- native files

test('FILE_TYPES: 16 types, Korg ids and minimum sizes', () => {
  const list = Object.values(FILE_TYPES);
  assert.equal(list.length, 16);
  assert.deepEqual(list.map((t) => t.code).sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => i + 1));
  assert.equal(new Set(list.map((t) => t.id)).size, 16);
  for (const t of list) {
    if (!t.object || t.key === 'Xall') continue;
    const body = t.count * ITEM_SIZES[t.object] + (['X1prog', 'X1combi', 'X1multi'].includes(t.key) ? 8 : 0);
    assert.equal(t.minSize, body + 0x1c, t.key);
  }
  assert.equal(FILE_TYPES.Xall.minSize, 0xdbaec);
  assert.equal(findFileType('.x1PROG'), FILE_TYPES.X1prog);
  assert.equal(findFileType('trp '), FILE_TYPES.X1prog);
  assert.equal(findFileType(1), FILE_TYPES.Xall);
  assert.equal(FILE_TYPES.X1prog.label, 'microX program');
  assert.equal(FILE_TYPES.X1prog.single, true);
});

test('single-item files round trip (.X1prog / .X1combi / .X1multi / .X1dkit / .X1apat / .X1extc)', () => {
  for (const [key, object] of [['X1prog', 'program'], ['X1combi', 'combination'], ['X1multi', 'multi'],
    ['X1dkit', 'drumkit'], ['X1apat', 'arppattern'], ['X1extc', 'extcontrol']]) {
    const data = makeItem(object, `One ${key}`);
    const banked = ['X1prog', 'X1combi', 'X1multi'].includes(key);
    const bytes = writeKorgFile(`.${key}`, { items: [{ object, data, bank: 1, index: 24 }] });
    checkFrame(bytes, key);
    assert.equal(bytes.length, FILE_TYPES[key].minSize + 8);
    assert.deepEqual(bytes.subarray(32, 32 + data.length), data);
    if (banked) assert.deepEqual([...bytes.subarray(32 + data.length, 40 + data.length)], [1, 24, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(identifyKorgFile(bytes), { type: key, model: 'microX', name: `One ${key}` });
    const r = readKorgFile(bytes, `x/One.${key}`);
    assert.equal(r.type, key);
    assert.equal(r.items.length, 1);
    assert.deepEqual(r.items[0].data, data);
    assert.equal(r.items[0].name, `One ${key}`);
    assert.equal(r.name, `One ${key}`);
    if (banked) {
      assert.deepEqual(r.current[object], data);
      assert.deepEqual(r.state[object], [1, 24, 0, 0, 0, 0, 0, 0]);
      assert.equal(r.items[0].bank, 1);
      assert.equal(r.items[0].index, 24);
      // current + state written as given
      const again = writeKorgFile(key, { current: r.current, state: r.state });
      assert.deepEqual(again, bytes);
    } else {
      assert.equal(r.items[0].index, null);
    }
  }
});

test('whole-kind files round trip (.Xallprog .Xallcombi .Xallmulti .Xalldkit .Xallapat .Xallextc)', () => {
  const items = allItems();
  for (const key of ['Xallprog', 'Xallcombi', 'Xallmulti', 'Xalldkit', 'Xallapat', 'Xallextc']) {
    const t = FILE_TYPES[key];
    const mine = items.filter((it) => it.object === t.object);
    for (const model of ['microX', 'X50']) {
      const bytes = writeKorgFile(key, { model, items: [...mine].reverse() });
      checkFrame(bytes, key, model);
      assert.equal(bytes.length, t.minSize + 8);
      const r = readKorgFile(bytes, null, { model });
      assert.equal(r.items.length, t.count);
      sameItems(r.items, mine);
    }
  }
});

test('bank files: .Xbankprog / .Xbankcombi hold one bank, no bank number', () => {
  const items = allItems();
  for (const [key, object] of [['Xbankprog', 'program'], ['Xbankcombi', 'combination']]) {
    const bank = 2;
    const bytes = writeKorgFile(key, { items: items.filter((it) => it.object === object), bank });
    checkFrame(bytes, key);
    assert.equal(bytes.length, FILE_TYPES[key].minSize + 8);
    const r = readKorgFile(bytes);
    assert.equal(r.items.length, 128);
    r.items.forEach((it, i) => {
      assert.equal(it.bank, null);
      assert.equal(it.index, i);
      assert.deepEqual(it.data, items.find((x) => x.object === object && x.bank === bank && x.index === i).data);
    });
    // the bank comes from the state when no bank is given, as Korg's writer does
    const viaState = writeKorgFile(key, { items: items.filter((it) => it.object === object), state: { [object]: [bank, 5] } });
    assert.deepEqual(viaState, bytes);
  }
});

test('.Xall round trip with current items, states, global, mode and knobs', () => {
  const items = allItems();
  const current = { program: makeItem('program', 'cur prog'), combination: makeItem('combination', 'cur combi'), multi: makeItem('multi', 'cur multi') };
  const state = { program: [4, 127, 0, 0, 0, 0, 0, 0], combination: [2, 3, 0, 0, 0, 0, 0, 0], multi: [0, 99, 0, 0, 0, 0, 0, 0] };
  const global = makeItem('global');
  const knobs = Uint8Array.from({ length: 0x80 }, (_, i) => (i % 3 ? 0x80 | i % 128 : 0));
  const bytes = writeKorgFile('.Xall', { items, current, state, global, mode: 4, knobs });
  checkFrame(bytes, 'Xall');
  assert.equal(bytes.length, 0xdbaec + 8);
  // fixed offsets: combis first, then multis, programs ...
  assert.deepEqual(bytes.subarray(32, 32 + 544), items.find((it) => it.object === 'combination').data);
  assert.equal(bytes[32 + 0xdba4c], 4, "mode byte (after the global and 2 zeros)");
  assert.deepEqual(bytes.subarray(32 + 0xdba50, 32 + 0xdbad0), knobs);
  const r = readKorgFile(bytes, 'D:/x/All.Xall');
  assert.equal(r.items.length, 384 + 128 + 640 + 40 + 251 + 64);
  sameItems(r.items, items);
  assert.deepEqual(r.current, current);
  assert.deepEqual(r.state, state);
  assert.deepEqual(r.global, global);
  assert.equal(r.mode, 4);
  assert.deepEqual(r.knobs, knobs);
  assert.equal(r.name, 'All');
  assert.equal(r.converted, false);
  assert.deepEqual(writeKorgFile('Xall', { items: r.items, current: r.current, state: r.state, global: r.global, mode: r.mode, knobs: r.knobs }), bytes);
});

test('.Xall defaults: blank items, current = item at the state, mode 2', () => {
  const p = makeItem('program', 'B005');
  const bytes = writeKorgFile('Xall', { items: [{ object: 'program', data: p, bank: 1, index: 5 }], state: { program: [1, 5] } });
  const r = readKorgFile(bytes);
  assert.deepEqual(r.current.program, p);
  assert.deepEqual(r.current.combination, blankItem('combination'));
  assert.equal(r.mode, 2);
  assert.deepEqual(r.global, new Uint8Array(850));
  assert.deepEqual(r.knobs, new Uint8Array(0x80));
  assert.equal(r.items.find((it) => it.object === 'program' && it.bank === 0 && it.index === 0).name, '');
});

test('old .Xall (no knob block): read as microX version 0', () => {
  const items = allItems();
  const full = writeKorgFile('Xall', { model: 'X50', items, global: makeItem('global') });
  const old = full.slice(0, full.length - 0x84); // no knob block, no trailing zeros
  old.set([0, 0x0d, 0xba, 0x68], 4);
  old.set([0, 0, 0, 0], 8);
  const r = readKorgFile(old, null, { model: 'microX' });
  assert.equal(r.fileModel, 'microX');
  assert.equal(r.version, 0);
  assert.equal(r.converted, false);
  assert.deepEqual(r.knobs, new Uint8Array(0x80));
  sameItems(r.items, items);
});

test('trx: selection, partial banks, global flag', () => {
  const items = allItems();
  const sel = { combiBank: 1, combiCount: 3, multiBank: -1, multiCount: 2, programBank: -1, programCount: 2, drumkits: 2, arps: 3, ext: 1, global: 1 };
  const global = makeItem('global');
  const bytes = writeKorgFile('trx', { items, selection: sel, global, mode: 3 });
  checkFrame(bytes, 'trx');
  assert.deepEqual([...bytes.subarray(32, 44)], [1, 3, 0xff, 2, 0xff, 2, 2, 3, 1, 1, 0, 0]);
  const body = 12 + 3 * 544 + 2 * 1220 + 5 * 2 * 444 + 2 * 4112 + 3 * 320 + 40 + 544 + 1220 + 444 + 24 + 850 + 2 + 4 + 0x80;
  assert.equal(bytes.length, 32 + body + 4);
  const r = readKorgFile(bytes);
  assert.deepEqual(r.selection, sel);
  const want = items.filter((it) =>
    (it.object === 'combination' && it.bank === 1 && it.index < 3) || (it.object === 'multi' && it.index < 2) ||
    (it.object === 'program' && it.index < 2) || (it.object === 'drumkit' && it.index < 2) ||
    (it.object === 'arppattern' && it.index < 3) || (it.object === 'extcontrol' && it.index < 1));
  sameItems(r.items, want);
  assert.deepEqual(r.global, global);
  assert.equal(r.mode, 3);
  // Korg's limits
  assert.throws(() => writeKorgFile('trx', { items, selection: { ...sel, arps: 252 } }));
  const bad = Uint8Array.from(bytes);
  bad[32 + 6] = 41;
  assert.equal(readKorgFile(bad), null);
  // default selection: whole banks of what is given, ext sets 0 on the X50
  const d = readKorgFile(writeKorgFile('trx', { model: 'X50', items: items.filter((it) => it.object !== 'multi') }), null, { model: 'X50' });
  assert.deepEqual(d.selection, { combiBank: -1, combiCount: 128, multiBank: -1, multiCount: 0, programBank: -1, programCount: 128, drumkits: 40, arps: 251, ext: 0, global: 0 });
});

test('VST chunks: fxp / fxb wrappers are unwrapped', () => {
  const data = makeItem('program', 'In a VST chunk');
  const file = writeKorgFile('X1prog', { items: [{ object: 'program', data, bank: 0, index: 7 }] });
  const fxp = new Uint8Array(0x3c + file.length);
  fxp.set([0x43, 0x63, 0x6e, 0x4b], 0); // CcnK
  fxp.set([0x46, 0x50, 0x43, 0x68], 8); // FPCh
  fxp.set([0x4b, 0x58, 0x32, 0x35], 16); // KX25
  fxp.set(file, 0x3c);
  const r = readKorgFile(fxp);
  assert.equal(r.vst, 'fxp');
  assert.deepEqual(r.items[0].data, data);
  assert.equal(identifyKorgFile(fxp).name, 'In a VST chunk');
  const trx = writeKorgFile('trx', { items: [{ object: 'program', data, bank: 0, index: 0 }] });
  const fxb = new Uint8Array(0xa0 + trx.length);
  fxb.set([0x43, 0x63, 0x6e, 0x4b], 0);
  fxb.set([0x46, 0x42, 0x43, 0x68], 8); // FBCh
  fxb.set([0x4b, 0x58, 0x35, 0x30], 16); // KX50
  fxb.set(trx, 0xa0);
  assert.equal(readKorgFile(fxb).vst, 'fxb');
});

test('refused files', () => {
  const ok = writeKorgFile('X1prog', { items: [{ object: 'program', data: makeItem('program', 'x'), bank: 0, index: 0 }] });
  const badModel = Uint8Array.from(ok);
  badModel.set([0x4b, 0x58, 0x39, 0x39], 16);
  assert.equal(readKorgFile(badModel), null);
  assert.equal(identifyKorgFile(badModel), null);
  const small = Uint8Array.from(ok);
  small.set([0, 0, 0x01, 0xdf], 4);
  assert.equal(readKorgFile(small), null);
  assert.equal(readKorgFile(ok.subarray(0, 100)), null);
  assert.equal(readKorgFile(new Uint8Array(10)), null);
  // a larger size field is accepted
  const big = new Uint8Array(ok.length + 16);
  big.set(ok);
  big.set([0, 0, 0x01, 0xf0], 4);
  assert.ok(readKorgFile(big));
  assert.throws(() => writeKorgFile('X1prog', { items: [{ object: 'program', data: new Uint8Array(10) }] }));
});

// ---------------------------------------------------------------- X50 <-> microX

function program({ mode = 0, osc = [0, 0, 0, 0], top = 0 } = {}) {
  const d = blankItem('program');
  d[0x6c] = mode;
  [0x86, 0x8a, 0x120, 0x124].forEach((o, i) => { d[o] = top | (osc[i] >> 8); d[o + 1] = osc[i] & 255; });
  return d;
}
const oscOf = (d) => [0x86, 0x8a, 0x120, 0x124].map((o) => ((d[o] & 0x3f) << 8) | d[o + 1]);

test('convertModel: programs through Korg\'s multisample maps', () => {
  // X50 -> microX: 8 -> 5, 5 -> 1 (0x101BC9C0); microX -> X50: 3 -> 11 (0x101BCD70)
  let d = convertModel('program', program({ osc: [8, 5, 8, 5], top: 0xc0 }), 'X50', 'microX');
  assert.deepEqual(oscOf(d), [5, 1, 8, 5], 'Single: OSC1 only');
  assert.equal(d[0x86] & 0xc0, 0xc0, 'start offset / reverse bits kept');
  d = convertModel('program', program({ mode: 1, osc: [8, 5, 8, 5000] }), 'X50', 'microX');
  assert.deepEqual(oscOf(d), [5, 1, 5, 0], 'Double: both oscillators; past the end -> 0');
  d = convertModel('program', program({ mode: 2, osc: [8, 5, 8, 5] }), 'X50', 'microX');
  assert.deepEqual(oscOf(d), [8, 5, 8, 5], 'Drums: untouched');
  assert.deepEqual(oscOf(convertModel('program', program({ osc: [3, 3, 0, 0] }), 'microX', 'X50')), [11, 11, 0, 0]);
  const c = makeItem('combination', 'same');
  assert.deepEqual(convertModel('combination', c, 'X50', 'microX'), c);
  assert.deepEqual(convertModel('program', program({ osc: [8, 5, 0, 0] }), 'X50', 'X50'), program({ osc: [8, 5, 0, 0] }));
});

test('convertModel: drum kits at key+2..3 and key+0x0E..0x0F (not Korg\'s one-byte-early addresses)', () => {
  const kit = blankItem('drumkit');
  for (let k = 0; k < 128; k++) {
    const key = 0x10 + 0x20 * k;
    kit[key + 1] = 0x03; // start offset / reverse
    kit[key + 2] = 0; kit[key + 3] = 7; // high sample 7
    kit[key + 0x0d] = 0x02;
    kit[key + 0x0e] = 0; kit[key + 0x0f] = 8; // low sample 8
  }
  // X50 -> microX drum map (0x101BD278): 7 -> 9, 8 -> 6
  const d = convertModel('drumkit', kit, 'X50', 'microX');
  for (let k = 0; k < 128; k++) {
    const key = 0x10 + 0x20 * k;
    assert.equal(d[key + 1], 0x03);
    assert.equal((d[key + 2] << 8) | d[key + 3], 9);
    assert.equal(d[key + 0x0d], 0x02);
    assert.equal((d[key + 0x0e] << 8) | d[key + 0x0f], 6);
  }
  // microX -> X50 (0x101BD688): 6 -> 8
  assert.equal(convertModel('drumkit', d, 'microX', 'X50')[0x10 + 0x0f], 8);
  // korgBugs: Korg's addresses key+1..2 / key+0x0D..0x0E (0x0300 -> past the end -> 0, 0x0200 -> 0)
  const bug = convertModel('drumkit', kit, 'X50', 'microX', { korgBugs: true });
  assert.equal(bug[0x11], 0);
  assert.equal(bug[0x12], 0);
  assert.equal(bug[0x13], 7, 'the real sample number is left alone');
});

test('readKorgFile converts the other model\'s programs and kits (korgBugs: Korg\'s choices)', () => {
  const p = program({ osc: [8, 7, 0, 0] });
  const one = writeKorgFile('X1prog', { model: 'X50', items: [{ object: 'program', data: p, bank: 0, index: 1 }] });
  const r = readKorgFile(one, null, { model: 'microX' });
  assert.equal(r.fileModel, 'X50');
  assert.equal(r.model, 'microX');
  assert.equal(r.converted, true);
  assert.equal(r.items[0].converted, true);
  assert.deepEqual(oscOf(r.items[0].data).slice(0, 2), [5, 3]);
  assert.deepEqual(oscOf(r.current.program).slice(0, 2), [5, 3]);
  // .Xallprog: converted here, not by Korg
  const all = writeKorgFile('Xallprog', { model: 'X50', items: [{ object: 'program', data: p, bank: 0, index: 0 }] });
  assert.deepEqual(oscOf(readKorgFile(all).items[0].data).slice(0, 2), [5, 3]);
  assert.deepEqual(oscOf(readKorgFile(all, null, { korgBugs: true }).items[0].data).slice(0, 2), [8, 7]);
  // trx: Korg remaps program banks with the drum kit map (7 -> 9, 8 -> 6)
  const trx = writeKorgFile('trx', { model: 'X50', items: [{ object: 'program', data: p, bank: 0, index: 0 }] });
  const t1 = readKorgFile(trx).items.find((it) => it.object === 'program' && it.index === 0);
  assert.deepEqual(oscOf(t1.data).slice(0, 2), [5, 3]);
  const t2 = readKorgFile(trx, null, { korgBugs: true }).items.find((it) => it.object === 'program' && it.index === 0);
  assert.deepEqual(oscOf(t2.data).slice(0, 2), [6, 9]);
  // combis untouched, no flag
  const ac = writeKorgFile('Xallcombi', { model: 'X50', items: [{ object: 'combination', data: makeItem('combination', 'c'), bank: 0, index: 0 }] });
  assert.equal(readKorgFile(ac).items[0].converted, undefined);
});

// ---------------------------------------------------------------- PCG

function pcg(product, chunks, { extreme = false } = {}) {
  const body = chunks.reduce((n, c) => n + 8 + c[1].length, 0);
  const b = new Uint8Array(0x18 + body);
  b.set([0x4b, 0x4f, 0x52, 0x47], 0);
  b[4] = product.charCodeAt(0);
  b[7] = product === 'P' ? 1 : 0;
  if (extreme) b[8] = 1;
  b.set([0x50, 0x43, 0x47, 0x31], 0x10);
  const put32 = (o, v) => b.set([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], o);
  put32(0x14, body);
  let p = 0x18;
  for (const [id, d] of chunks) {
    for (let i = 0; i < 4; i++) b[p + i] = id.charCodeAt(i);
    put32(p + 4, d.length);
    b.set(d, p + 8);
    p += 8 + d.length;
  }
  return b;
}
function sub(id, bank, datas, isize) {
  const b = new Uint8Array(0x14 + datas.length * isize);
  const put32 = (o, v) => b.set([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], o);
  for (let i = 0; i < 4; i++) b[i] = id.charCodeAt(i);
  put32(4, datas.length * isize + 12);
  put32(8, datas.length);
  put32(12, isize);
  put32(16, bank);
  datas.forEach((d, i) => b.set(d, 0x14 + i * isize));
  return b;
}
const cat = (...parts) => { const o = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of parts) { o.set(x, p); p += x.length; } return o; };
const named = (size, name) => { const d = new Uint8Array(size); d.fill(0x20, 0, 16); for (let i = 0; i < name.length; i++) d[i] = name.charCodeAt(i); return d; };

function parsePcg(b) {
  const out = [];
  let p = 0x18;
  const end = 0x18 + be32(b, 0x14);
  while (p < end) {
    const id = ascii(b, p, 4);
    const size = be32(b, p + 4);
    const c = { id, size, subs: [] };
    if (['PRG1', 'CMB1', 'DKT1', 'ARP1'].includes(id)) {
      let q = p + 8;
      while (q < p + 8 + size) {
        const s = { id: ascii(b, q, 4), size: be32(b, q + 4), count: be32(b, q + 8), isize: be32(b, q + 12), bank: be32(b, q + 16), off: q + 0x14 };
        c.subs.push(s);
        q += 8 + s.size;
      }
    } else c.off = p + 8;
    out.push(c);
    p += 8 + size;
  }
  return out;
}

/** A TRITON program (0x21C) with microX fields at microX offset + 0x60. */
function tritonProgram() {
  const s = named(0x21c, 'Tri Prog');
  s[0x25] = 3; // IFX routing -> 1
  s[0xcc] = 0; // 0x6C mode Single
  s[0xe6] = 0x40; s[0xe7] = 3; s[0xe8] = 0; // OSC1 hi: bank 0, multisample 3 (+ a top bit kept)
  s[0xea] = 0; s[0xeb] = 3; s[0xec] = 1; // OSC1 lo: bank 1, not in the table -> 0 / 0
  s[0xd2] = 9; // 0x72 > 5 -> 0
  s[0xc2] = 300 & 255; s[0xc3] = 0x20; s[0xc1] = 1; // arp pattern 300 -> 0, arp off
  s[0xcd] = 8; // bus 8 -> 6
  s[0x9a] = 0x02; s[0x9b] = 0x00; // 0x3A..0x3B = 512 -> 0
  return s;
}
function tritonCombi() {
  const s = named(0x1c0, 'Tri Combi');
  s[0xda] = 9; // 0x7A
  const t = (k) => 0xe0 + 0x1c * k;
  s[t(0) + 1] = 5; s[t(0)] = 10; // bank 5 -> 0 / 0
  s[t(1) + 1] = 7; s[t(1)] = 11; // bank 7 -> 5
  s[t(2) + 1] = 16; s[t(2)] = 12; // bank 16 -> 6
  s[t(3) + 1] = 4; s[t(3)] = 13; // bank E: kept on the microX, cleared on the X50
  s[t(4) + 0x10] = 3; // bus -> 2
  s[t(4) + 0x0f] = 3; // first 3-bit field 3 -> 5
  s[t(5) + 0x1b] = 0x55; // cleared
  return s;
}

test('identifyPcg: Korg\'s detection', () => {
  const glb = ['GLB1', new Uint8Array(0x358)];
  assert.equal(identifyPcg(pcg('P', [glb])), 'TRITON');
  assert.equal(identifyPcg(pcg('P', [['DIV1', new Uint8Array(4)], glb])), 'TRITON Rack');
  assert.equal(identifyPcg(pcg('P', [['DIV1', new Uint8Array(4)], ['INI1', new Uint8Array(4)], glb])), 'TRITON Studio');
  assert.equal(identifyPcg(pcg('P', [['INI1', new Uint8Array(4)], glb])), null);
  assert.equal(identifyPcg(pcg('P', [glb], { extreme: true })), 'TRITON Extreme');
  assert.equal(identifyPcg(pcg('c', [glb])), 'TRITON Le/TR');
  assert.equal(identifyPcg(pcg(']', [['GLB1', new Uint8Array(0x360)]])), 'KARMA');
  const bad = pcg('P', [glb]);
  bad[7] = 0;
  assert.equal(identifyPcg(bad), null);
  assert.equal(identifyPcg(new Uint8Array(8)), null);
});

test('readPcg: TRITON program, combi, kit, arp pattern and global with Korg\'s fix-ups', async () => {
  const drums = named(0x21c, 'Tri Drums');
  drums[0xcc] = 2; drums[0xe6] = 0; drums[0xe7] = 0x41; // kit 0x41 -> 0x29
  const kit = named(0x1010, 'Tri Kit');
  kit[0x10 + 0x19] = 15; // bus -> 12
  kit[0x12] = 0; kit[0x13] = 6; // high sample 6 -> 9 (0x101BECA0)
  kit[0x1e] = 0; kit[0x1f] = 8; // low sample 8 -> 6
  const arp = named(0x140, 'Tri Arp');
  const glob = new Uint8Array(0x358);
  glob[5] = 12; glob[6] = 3; glob[0x100] = 0x5a;
  const file = pcg('P', [
    ['PRG1', cat(sub('PBK1', 0, [tritonProgram(), drums], 0x21c), sub('PBK1', 0x20000, [tritonProgram()], 0x21c), sub('PBK1', 7, [tritonProgram()], 0x21c))],
    ['CMB1', sub('CBK1', 2, [tritonCombi()], 0x1c0)],
    ['DKT1', sub('DBK1', 0, [kit], 0x1010)],
    ['ARP1', sub('ABK1', 1, [arp], 0x140)],
    ['INI2', new Uint8Array(4)],
    ['GLB1', glob],
  ]);
  const r = await readPcg(file);
  assert.equal(r.kind, 'TRITON');
  const prog = r.items.find((it) => it.object === 'program' && it.bank === 0 && it.index === 0);
  const d = prog.data;
  assert.equal(prog.name, 'Tri Prog');
  assert.equal(d.length, 444);
  assert.equal(d[0x25], 1, 'IFX routing');
  assert.equal(d[0x86], 0x40, 'top bits kept, multisample 3 -> 13 (0x101C8518)');
  assert.equal(d[0x87], 13);
  assert.equal(d[0x8a] & 0x0f, 0);
  assert.equal(d[0x8b], 0);
  assert.equal(d[0x8c], 0, 'bank cleared');
  assert.equal(d[0x72], 0);
  assert.equal(d[0x62], 0);
  assert.equal(d[0x63] & 0x20, 0);
  assert.equal(d[0x61] & 1, 0);
  assert.equal(d[0x6d], 6, 'bus');
  assert.equal(d[0x3a], 0);
  assert.equal(d[0x3b], 0);
  const dr = r.items.find((it) => it.object === 'program' && it.bank === 0 && it.index === 1).data;
  assert.equal(dr[0x87], 0x29, 'drum kit number');
  // bank 0x20000 starts at (0x20000 - 0x1FFFB) * 128 = 640: past the last program
  assert.ok(r.dropped.some((x) => x.object === 'program' && x.sourceBank === 0x20000));
  assert.ok(r.dropped.some((x) => x.object === 'program' && x.sourceBank === 7 && x.reason === 'bank not imported'));
  assert.ok(r.dropped.some((x) => x.chunk === 'INI2'));
  const combi = r.items.find((it) => it.object === 'combination');
  assert.equal(combi.bank, 2);
  const c = combi.data;
  assert.equal(c.length, 544);
  assert.equal(c[0x7a], 0, '0x7A cleared (Korg clears 0x7B)');
  const t = (k) => 0x80 + 0x1c * k;
  assert.deepEqual([c[t(0) + 1], c[t(0)]], [0, 0]);
  assert.deepEqual([c[t(1) + 1], c[t(1)]], [5, 11]);
  assert.deepEqual([c[t(2) + 1], c[t(2)]], [6, 12]);
  assert.deepEqual([c[t(3) + 1], c[t(3)]], [4, 13]);
  assert.equal(c[t(4) + 0x10], 2);
  assert.equal(c[t(4) + 0x0f] & 7, 5);
  assert.equal(c[t(5) + 0x1b], 0);
  assert.deepEqual([...c.subarray(0x160, 0x178)], [0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0, 5, 0, 0, 0, 7, 0, 0, 0]);
  const k = r.items.find((it) => it.object === 'drumkit').data;
  assert.equal(k[0x29], 12);
  assert.equal(k[0x13], 9);
  assert.equal(k[0x1f], 6);
  const a = r.items.find((it) => it.object === 'arppattern');
  assert.equal(a.index, 200, 'ABK1 bank 1 starts at U200');
  assert.deepEqual(a.data, arp);
  const g = r.items.find((it) => it.object === 'global').data;
  assert.equal(g.length, 850);
  assert.equal(g[5], 0);
  assert.equal(g[6], 3);
  assert.equal(g[0x100], 0x5a);
  assert.deepEqual([...g.subarray(0x348)], [0x7f, 0, 0, 0, 0x0c, 0x7f, 0x7f, 0, 0, 0x0c]);
  // X50: multisample 3 -> 21, bank E timbre cleared; korgBugs: 0x7B cleared instead of 0x7A
  const x = await readPcg(file, { model: 'X50', korgBugs: true });
  assert.equal(x.items.find((it) => it.object === 'program').data[0x87], 21);
  const xc = x.items.find((it) => it.object === 'combination').data;
  assert.deepEqual([xc[t(3) + 1], xc[t(3)]], [0, 0]);
  assert.equal(xc[0x7a], 9);
});

test('readPcg: KARMA and TRITON Le/TR sources; bad sizes refused', async () => {
  const kp = named(0x324, 'Karma Prog');
  kp[0xc0] = 140; // tempo -> microX 0x60
  kp[0x88] = 0x11; // -> microX 0x28
  kp[0x1d4] = 0x20; // -> microX 0x6C (Single)
  kp[0x1d4 + 0x1a] = 0; kp[0x1d4 + 0x1b] = 4; // microX 0x86..0x87: multisample 4 -> 14
  const karma = pcg(']', [
    ['PRG1', sub('PBK1', 1, [kp], 0x324)],
    ['ARP1', sub('ABK1', 0, [named(0x140, 'arp')], 0x140)],
    ['GLB1', new Uint8Array(0x360)],
  ]);
  const r = await readPcg(karma);
  assert.equal(r.kind, 'KARMA');
  const d = r.items.find((it) => it.object === 'program').data;
  assert.equal(r.items.find((it) => it.object === 'program').bank, 1);
  assert.equal(d[0x28], 0x11);
  assert.equal(d[0x60], 140);
  assert.deepEqual([...d.subarray(0x62, 0x6c)], [0, 4, 0x50, 0x80, 0, 0, 0x7f, 0, 0x7f, 1]);
  assert.equal(d[0x6c], 0x20);
  assert.equal(d[0x87], 14);
  assert.ok(!r.items.some((it) => it.object === 'arppattern'));
  assert.ok(r.dropped.some((x) => x.object === 'arppattern'));

  const tp = named(0x1bc, 'TR Prog');
  tp[0x88] = 127; tp[0x86] = 0; tp[0x87] = 1; // TR bank 127 #1 -> microX 0 (0x101CA110)
  tp[0x8c] = 0; tp[0x8a] = 0; tp[0x8b] = 3; // 3 -> 13
  const tc = named(0x160, 'TR Combi');
  tc[0x80 + 1] = 4; tc[0x80] = 9; // timbre bank 4 -> 5 (0x101C7690)
  tc[0x80 + 0x1c + 1] = 6; // > 5 -> 0 / 0
  const tr = pcg('c', [['PRG1', sub('PBK1', 0, [tp], 0x1bc)], ['CMB1', sub('CBK1', 0, [tc], 0x160)], ['GLB1', new Uint8Array(0x358)]]);
  const t = await readPcg(tr);
  assert.equal(t.kind, 'TRITON Le/TR');
  const tpd = t.items.find((it) => it.object === 'program').data;
  assert.deepEqual([tpd[0x88], tpd[0x87], tpd[0x8c], tpd[0x8b]], [0, 0, 0, 13]);
  const tcd = t.items.find((it) => it.object === 'combination').data;
  assert.deepEqual([tcd[0x81], tcd[0x80], tcd[0x80 + 0x1c + 1]], [5, 9, 0]);

  assert.equal(await readPcg(pcg('P', [['PRG1', sub('PBK1', 0, [new Uint8Array(0x1bc)], 0x1bc)]])), null, 'program size');
  assert.equal(await readPcg(pcg('P', [['GLB1', new Uint8Array(0x360)]])), null, 'global size');
  const short = pcg('P', [['GLB1', new Uint8Array(0x358)]]);
  assert.equal(await readPcg(short.subarray(0, short.length - 1)), null, 'truncated');
});

test('writePcg: a microX program to every target, read back', async () => {
  const p = program({ osc: [3, 88, 0, 0] });
  p.set([...'Export Me'].map((ch) => ch.charCodeAt(0)), 0);
  const kit = blankItem('drumkit');
  kit[0x13] = 6; // microX drum 6 -> 8 (others) / 8 (TR)
  kit[0x10 + 0x20 + 0x03] = 40; // key 1: microX drum 40 -> TR bank 127 #7
  const combi = makeItem('combination', 'Export Combi');
  const t = (k) => 0x80 + 0x1c * k;
  combi[t(0) + 1] = 1; combi[t(0)] = 33; // bank B #33
  combi[t(1) + 1] = 5; combi[t(1)] = 7; // GM
  const items = [
    { object: 'program', data: p, bank: 0, index: 0 },
    { object: 'combination', data: combi, bank: 0, index: 0 },
    { object: 'drumkit', data: kit, index: 0 },
    { object: 'arppattern', data: named(320, 'U250'), index: 250 },
    { object: 'global', data: makeItem('global') },
  ];
  for (const [num, target] of Object.entries(PCG_KINDS)) {
    const kind = Number(num);
    const out = await writePcg(items, { target });
    const prod = kind === 6 ? 0x63 : kind === 7 ? 0x5d : 0x50;
    assert.equal(ascii(out, 0, 4), 'KORG');
    assert.equal(out[4], prod);
    assert.equal(out[7], prod === 0x50 ? 1 : 0);
    assert.equal(out[8], kind === 5 ? 1 : 0);
    assert.equal(ascii(out, 0x10, 4), 'PCG1');
    assert.equal(be32(out, 0x14), out.length - 0x18);
    // Korg's export writes no DIV1 / INI1: a Rack or Studio export reads back as a TRITON
    assert.equal(identifyPcg(out), kind === 3 || kind === 4 ? 'TRITON' : target);
    const chunks = parsePcg(out);
    assert.deepEqual(chunks.map((c) => c.id), kind === 7 ? ['PRG1', 'CMB1', 'DKT1', 'GLB1'] : ['PRG1', 'CMB1', 'ARP1', 'DKT1', 'GLB1']);
    const psize = { 6: 0x1bc, 7: 0x324 }[kind] || 0x21c;
    const prg = chunks[0];
    assert.equal(prg.subs.length, kind === 6 ? 4 : 5);
    prg.subs.forEach((s, i) => {
      assert.equal(s.id, 'PBK1');
      assert.deepEqual([s.count, s.isize, s.bank, s.size], [128, psize, i, 128 * psize + 12]);
    });
    assert.equal(prg.size, prg.subs.reduce((n, s) => n + 8 + s.size, 0));
    const first = out.subarray(prg.subs[0].off, prg.subs[0].off + psize);
    assert.equal(ascii(first, 0, 9), 'Export Me');
    // multisample numbers through the export tables: 3 -> 12, 88 -> 89 (0x101CE130); TR 88 -> bank 127 #11 (0x101CCD20)
    const base = kind === 6 ? 0 : kind === 7 ? 0x1d4 - 0x6c : 0x60;
    if (kind === 6) assert.deepEqual([first[0x88], first[0x87], first[0x8c], first[0x8b]], [0, 12, 127, 11]);
    else if (kind === 7) assert.deepEqual([first[base + 0x87], first[base + 0x8b]], [12, 89]);
    else {
      assert.deepEqual([first[0xe7], first[0xeb]], [12, 89]);
      assert.deepEqual([first[0x3a], first[0x52], first[0x53], first[0x6a], first[0x82], first[0x83], first[0x22] & 3], [0x7f, 0x40, 0x7f, 0x40, 0x7f, 0x7f, 2]);
    }
    const cmb = chunks[1];
    assert.deepEqual(cmb.subs.map((s) => [s.count, s.bank]), [[128, 0], [128, 1], [128, 2]]);
    const cfirst = out.subarray(cmb.subs[0].off, cmb.subs[0].off + cmb.subs[0].isize);
    const tb = kind === 6 ? 0x80 : kind === 7 ? 0x304 : 0xe0;
    assert.deepEqual([cfirst[tb + 1], cfirst[tb]], [1, 33], 'timbre program kept (Korg zeroes it)');
    assert.equal(cfirst[tb + 0x1c + 1], kind === 6 ? 4 : 6, 'GM bank');
    if (kind !== 7) {
      const arp = chunks[2];
      const counts = kind === 2 ? [200, 16, 16] : kind === 6 ? [200, 16] : [200, 16, 16, 16, 3];
      assert.deepEqual(arp.subs.map((s) => s.count), counts);
      assert.deepEqual(arp.subs.map((s) => s.bank), kind >= 3 && kind <= 5 ? [0, 0x20000, 0x20001, 0x20002, 0x20003] : counts.map((_, i) => i));
    }
    const dkt = chunks[chunks.length - 2];
    assert.deepEqual(dkt.subs.map((s) => s.count), kind === 6 ? [16, 8] : [16, 16, 8]);
    const k0 = out.subarray(dkt.subs[0].off, dkt.subs[0].off + 0x1010);
    assert.equal(k0[0x13], 8);
    if (kind === 6) assert.deepEqual([k0[0x10 + 0x20], k0[0x10 + 0x23]], [127, 7]);
    const glb = chunks[chunks.length - 1];
    assert.equal(glb.size, kind === 7 ? 0x360 : 0x358);
    assert.deepEqual([...out.subarray(glb.off + 0x348, glb.off + 0x34e)], [0, 0, 0xd1, 0x1f, 0, kind === 6 || kind === 7 ? 0x14 : 0]);
    // and back in
    const back = await readPcg(out);
    assert.equal(back.items.find((it) => it.object === 'program' && it.bank === 0 && it.index === 0).name, 'Export Me');
    assert.equal(back.items.find((it) => it.object === 'combination' && it.index === 0).name, 'Export Combi');
    if (kind !== 7) assert.equal(back.items.find((it) => it.object === 'arppattern' && it.index === 250)?.name, kind === 6 || kind === 2 ? undefined : 'U250');
  }
  // korgBugs: Korg zeroes the program number of timbres that keep their bank
  const bug = await writePcg(items, { target: 'TRITON', korgBugs: true });
  const c0 = parsePcg(bug)[1].subs[0].off;
  assert.deepEqual([bug[c0 + 0xe1], bug[c0 + 0xe0]], [1, 0]);
  // include, X50 banks, aliases
  const only = await writePcg(items, { target: 'TR', model: 'X50', include: ['program'] });
  assert.deepEqual(parsePcg(only).map((c) => c.id), ['PRG1']);
  assert.equal(parsePcg(only)[0].subs.length, 4);
  await assert.rejects(writePcg(items, { target: 'TRITON Classic' }));
});

// ---------------------------------------------------------------- the user's files (optional)

const NK = 'D:\\midi\\microX\\Nick Klimenko bank for MicroX';
test('user .X1prog files read and write back byte for byte (skipped when absent)', { skip: !fs.existsSync(NK) }, () => {
  const files = fs.readdirSync(NK).filter((f) => f.toLowerCase().endsWith('.x1prog'));
  assert.ok(files.length > 0);
  for (const f of files) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(NK, f)));
    const r = readKorgFile(bytes, f);
    assert.ok(r, f);
    assert.equal(r.type, 'X1prog');
    assert.equal(r.fileModel, 'microX');
    assert.equal(bytes.length, 488, f);
    assert.ok(r.items[0].name.length > 0, f);
    assert.equal(identifyKorgFile(bytes, f).name, r.items[0].name);
    assert.deepEqual(writeKorgFile('X1prog', { current: r.current, state: r.state }), bytes, f);
  }
});
