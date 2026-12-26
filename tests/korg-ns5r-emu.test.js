// Korg NS5R: the editor's messages against the unit's own system (1.15), run in an interpreter for its processor, at MIDI speed
// and with the editor's own pauses. Skips without the system (it stays on this computer). KORG_NS5R=all: every round, type, bank
// and kit (about 8 minutes); without it a part of them, others in each run of a day.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-ns5r.js';
import * as X from '../js/devices/defs/korg-ns5r-codec.js';
import * as P from '../js/devices/defs/korg-ns5r-params.js';
import * as I from '../js/devices/defs/korg-ns5r-init.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const TOOL = 'tools/korg/ns/ns.mjs';
const opt = { skip: ![TOOL, 're/korg/ns/work/ns5r.bin', 're/korg/ns/work/boot.bin'].every((f) => fs.existsSync(f)) };
const { M, FN, MODE, SIZE, MULTI } = X;
const ctx = { deviceId: 0, channel: 0, names: {} };
const obj = (k) => def.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const ALL = process.env.KORG_NS5R === 'all';
const DAY = Math.floor(Date.now() / 864e5);
const some = (a, step) => (ALL ? a : a.filter((_x, i) => i % step === DAY % step));
const random = rng(ALL ? 5 : DAY);
const pick = (a) => a[Math.floor(random() * a.length)];
const same = (got, want, what) => { const off = Array.from(want).flatMap((v, i) => (got[i] === v ? [] : [`${i}: ${got[i]} not ${v}`])); assert.ok(got.length === want.length && !off.length, `${what}: ${off.length} of ${want.length} bytes differ: ${off.slice(0, 16).join(', ')}`); };
const cut = (b) => { const out = []; let at = -1; b.forEach((v, i) => { if (v === 0xf0) at = i; else if (v === 0xf7 && at >= 0) { out.push(Uint8Array.from(b.slice(at, i + 1))); at = -1; } }); return out; };

async function unit() {
  const { booted } = await import(`../${TOOL}`);
  const m = booted();
  Object.assign(def._unit, { mode: null, part: 0, holds: null, at: { program: [0, 0, 0], combi: [89, 0, 0], kit: [61, 0, 0] }, api: null, kits: null, from: null, said: -1e9 });
  const replies = [];
  const put = (raw) => { m.outs[0] = []; m.in[0].push(...raw); while (m.in[0].length) m.ms(1); };
  const take = () => { const r = cut(m.outs[0]); replies.push(...r.map((x) => X.parse(x)).filter((x) => x?.fn === FN.reply)); return r; };
  /** As the MIDI client does it: the message, its answer when one is awaited, the pause of the unit. */
  const say = (raw) => {
    put(raw); const w = def.awaitOnSend(Uint8Array.from(raw)); let t = 0;
    if (w) { while (t < w.timeout && !cut(m.outs[0]).some(w.answer)) { m.ms(5); t += 5; } assert.ok(t < w.timeout, `no answer to ${def.describe(raw)}`); }
    m.ms(Math.max(1, def.gapAfter(Uint8Array.from(raw)) - t));
    return take();
  };
  const send = (out) => { const all = list(out).flatMap(say); const no = all.map((x) => X.parse(x)).filter((r) => r?.fn === FN.reply && r.code); assert.deepEqual(no, [], 'refused'); };
  const request = async (q, { match, timeout = 4000 }) => { def.gapAfter(Uint8Array.from(q)); put(q); for (let t = 0; t < timeout; t += 5) { m.ms(5); const r = cut(m.outs[0]).find((x) => match(null, x)); if (r) { m.ms(20); return { raw: r }; } } throw new Error('timeout'); };
  const g = { ctx, client: { request } };
  const api = { g, ctx, send, setData: () => {} };
  const read = async (kind) => { const r = await request(M.request(0, FN[kind]), { match: (_m, x) => X.parse(x)?.fn === FN[kind], timeout: 15000 }); return X.dataOf(X.parse(r.raw), FN[kind]); };
  return { m, api, send, read, replies, request };
}
const values = (p, d) => { const v = { ...p, ...p.dynamic?.(d, ctx) }; if (v.hidden || v.readOnly || p.name) return []; if (v.options) { const o = v.options.map(([x]) => x); return [o[0], o.at(-1), pick(o)]; } const { min, max } = paramRange(v); return [min, max, min + Math.floor(random() * (max - min + 1))]; };
/** Every parameter to its lowest, highest and one more value; the unit's record after each round of all. */
async function rounds(u, kind, d, params, what, how = values) {
  const o = obj(kind); let n = 0; const seen = new Set();
  for (let r = ALL ? 0 : 2; r < 3; r++) {
    for (const p of params) { const v = how(p, d)[r]; if (v === undefined) continue; seen.add(p.key); if (!writeShown(d, p, v, ctx)) continue; assert.equal(readParam(d, p), v, p.key); u.send(o.sendParam(p, v, d, ctx)); n++; }
    same(await u.read(kind), d, `${what}, round ${r + 1}`);
  }
  return [seen.size, n];
}

describe('NS5R: the unit\'s own system', opt, () => {
  test('identity', async () => {
    const { request } = await unit();
    const { raw } = await request([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { match: (_m, r) => r[1] === 0x7e });
    assert.equal(def.identity(raw), true); assert.deepEqual([...raw], [...def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0]]);
  });

  test('another maker, model or channel in the header is ignored', async () => {
    const u = await unit(), d = Uint8Array.from(await obj('program').fetch(u.api)); d[0] = d[0] === 65 ? 66 : 65;
    await ignoresOthers({ write: M.dump(0, FN.program, d), request: M.request(0, FN.program), send: (m) => { u.m.outs[0] = []; u.m.in[0].push(...m); while (u.m.in[0].length) u.m.ms(1); u.m.ms(600); return cut(u.m.outs[0]); } });
  });

  test('program: every parameter, SINGLE, DOUBLE and DRUMS', async () => {
    const u = await unit(); const o = obj('program'); const d = Uint8Array.from(await o.fetch(u.api));
    const mode = o.params.find((p) => p.key === 'mode');
    writeShown(d, mode, 1, ctx); u.send(o.sendParam(mode, 1, d, ctx)); same(await u.read('program'), d, 'DOUBLE');
    const [n] = await rounds(u, 'program', d, o.params.filter((p) => p !== mode), 'program'); assert.equal(n, 168);
    writeShown(d, mode, 2, ctx); u.send(o.sendParam(mode, 2, d, ctx)); same(await u.read('program'), d, 'DRUMS');
    const kit = o.params.filter((p) => p.key === 'o1p0'); for (let k = 38; k >= 0; k -= 2) { writeShown(d, kit[0], k, ctx); u.send(o.sendParam(kit[0], k, d, ctx)); } same(await u.read('program'), d, 'kits');
    const e = Uint8Array.from(d, () => Math.floor(random() * 256)); e.set(I.initProgram().slice(0, 11)); for (const a of [14, 86]) { e.set([1, 9, 244, e[a + 3], 0, 0, 0, 5, 99], a); e[a + 69] = 64; } u.send(o.sendAll.build(e, ctx)); same(await u.read('program'), e, 'any bytes, whole');
  });

  test('combination: every parameter', async () => {
    const u = await unit(); const o = obj('combi'); const d = Uint8Array.from(await o.slots.fetch(u.api, P.bankAt('CmbA'), 5));
    assert.equal(X.text(d), P.BANKS[P.bankAt('CmbA')].names[5]);
    const [n] = await rounds(u, 'combi', d, o.params, 'combination'); assert.equal(n, 146);
    const bank = o.params.find((p) => p.key === 't2p0'); for (const b of some(P.list(75, (x) => x), 5)) { writeShown(d, bank, b, ctx); u.send(o.sendParam(bank, b, d, ctx)); same((await u.read('combi')).slice(42, 45), d.slice(42, 45), `timbre bank ${b}`); }
  });

  test('drum kit: every drum, every value', async () => {
    const u = await unit(); const o = obj('kit'); const d = Uint8Array.from(await o.slots.fetch(u.api, 1, 0));
    const [n] = await rounds(u, 'kit', d, o.params, 'kit'); assert.equal(n, 97 * 15);
  });

  test('effect: every type with each of its parameters, in both effects', async () => {
    const u = await unit(); const o = obj('effect'); const d = Uint8Array.from(await o.fetch(u.api)); let n = 0;
    for (const e of [1, 2]) for (const t of some(P.EFFECT_TYPES.map((_t, i) => i), 4)) {
      const type = (k) => o.params.find((p) => p.key === `fx${k}type`);
      writeShown(d, type(3 - e), 0, ctx); writeShown(d, type(e), t, ctx); u.send(o.sendParam(type(e), t, d, ctx));
      const [, k] = await rounds(u, 'effect', d, o.params.filter((p) => p.key.startsWith(`fx${e}`) && p !== type(e)), `effect ${e} type ${t}`); n += k;
    }
    const rest = o.params.filter((p) => /^fx(placement|out|level)/.test(p.key));
    for (let place = 0; place < 4; place++) { const p = rest.find((x) => x.key === 'fxplacement'); writeShown(d, p, place, ctx); u.send(o.sendParam(p, place, d, ctx)); await rounds(u, 'effect', d, rest.filter((x) => x !== p), `placement ${place}`); }
    assert.ok(n > (ALL ? 1500 : 100), `${n}`);
  });

  test('multi: parts, master, ports, effect and modify kits', async () => {
    const u = await unit(); const o = obj('multi'); const d = Uint8Array.from(await o.fetch(u.api));
    for (const [a, b, what] of [[0, MULTI.effect, 'parts and master'], [MULTI.kits, SIZE.multi, 'modify kits']]) same(d.slice(a, b), I.initMulti().slice(a, b), `${what} after power on`);
    const ps = o.params.filter((p) => !p.sound && !p.loads && !p.fx);
    // a modify kit's relative values reach as far as a change can take them from the kit's own
    const near = (p) => { const base = P.kitValue(def._unit.from[p.map], p.note, p.relative); const [lo, hi] = [Math.max(-64, base - 64), Math.min(63, base + 63)]; return [lo, hi, lo + Math.floor(random() * (hi - lo + 1))]; };
    const [n] = await rounds(u, 'multi', d, ps, 'multi', (p, x) => (p.relative === undefined ? values(p, x) : near(p))); assert.equal(n, 32 * 102 + 148 + 5432);
    const fine = ps.find((p) => p.key === 'p2a12'); for (const v of some(P.list(101, (i) => i - 50), 10)) { writeShown(d, fine, v, ctx); u.send(o.sendParam(fine, v, d, ctx)); const got = await u.read('parts'); assert.equal(P.s8(got[2 * 92 + 9]), v, `fine tune ${v}`); }
  });

  test('modify kits count from the kit of their part', async () => {
    const u = await unit(); const o = obj('multi'); const d = Uint8Array.from(await o.fetch(u.api));
    const p = (l) => o.params.find((x) => x.part === 3 && x.label === l); const set = (q, v) => { writeShown(d, q, v, ctx); u.send(o.sendParam(q, v, d, ctx)); };
    const own = obj('kit').init(); for (let i = 0; i < 97; i++) for (const c of [2, 3, 7, 8, 9, 10]) own[14 * i + c] = pick([-9, 0, 5]) & 255;
    u.send(obj('kit').slots.store(0, 1, ctx, own)); await o.fetch(u.api);
    for (const k of some([0, 5, 17, 38], 2)) {
      const [msb, lsb, n] = P.KIT_PLACES[k]; set(p('Part Mode'), 0); set(p('Bank'), P.bankOf(msb, lsb)); set(p('Program'), n); set(p('Part Mode'), 4); clearTimeout(def._unit.timer);
      d.set(await o.fetch(u.api)); assert.equal(P.modifiedKit(d, 2, def._unit.kits), k);
      const cells = o.params.filter((q) => q.map === 2 && q.relative !== undefined); let one = 0;
      for (let i = 0; i < 40; i++) { const q = pick(cells); const v = pick([-20, -1, 0, 7, 30]); writeShown(d, q, v, ctx); const out = o.sendParam(q, v, d, ctx); one += X.parse(list(out).at(-1)).fn === FN.address; u.send(out); }
      assert.ok(one > 28, `${one} alone`); same(await u.read('multi'), d, `kit ${k}`);
    }
  });

  test('part sounds: every bank and kit, and the part modes', async () => {
    const u = await unit(); const o = obj('multi'); const d = Uint8Array.from(await o.fetch(u.api)); const p = (l) => o.params.find((x) => x.part === 3 && x.label === l);
    const set = async (label, v) => { writeShown(d, p(label), v, ctx); u.send(o.sendParam(p(label), v, d, ctx)); same((await u.read('parts')).slice(276, 368), d.slice(276, 368), `${label} ${v} (${P.BANKS[readParam(d, p('Bank'))].label} ${d[278]})`); };
    for (const b of some(P.BANKS.map((_b, i) => i), 10)) { await set('Bank', b); const l = P.soundList(b, ctx); await set('Program', l[0][0]); await set('Program', l.at(-1)[0]); await set('Program', pick(l)[0]); }
    for (const [msb, lsb, n] of some(P.KIT_PLACES, 10)) { await set('Bank', P.bankOf(msb, lsb)); await set('Program', n); assert.equal(d[283], 1); }
    for (const v of [2, 0, 5, 1, 3, 0]) await set('Part Mode', v);
    await set('Rx Program Change', 0); await set('Program', 40); await set('Rx Volume', 0); await set('Volume', 9); await set('Rx Program Change', 1);
    clearTimeout(def._unit.timer);
  });

  test('global settings', async () => {
    const u = await unit(); const o = obj('global'); const d = Uint8Array.from(await o.fetch(u.api)); same(d, I.initGlobal(), 'after power on');
    // the exclusive channel and the speed of the link change how it is reached; protect and boot stay as they are here
    const [n] = await rounds(u, 'global', d, o.params.filter((p) => !['EXCL.CH', 'PC/IF BPS'].includes(p.label)), 'global'); assert.equal(n, 17);
  });

  test('stores: programs, combinations, kits, effects and multis, read back from their banks', async () => {
    const u = await unit(); let last;
    for (const [k, own, i] of [['program', P.bankAt('PrgU'), 77], ['combi', P.bankAt('CmbU'), 3], ['kit', 0, 1], ['effect', 7, 90], ['multi', 0, 2]]) {
      const o = obj(k); const s = o.slots; const d = o.init();
      if (o.nameField) o.nameField.set(d, 'Test 42'); else if (k === 'kit') d[4] = 33; else d[P.partAt(4) + 10] = 42;
      u.send(s.store(own, i, ctx, d)); same(await s.fetch(u.api, own, i), d, `${k} opened`);
      const all = { program: FN.programs, combi: FN.combis, kit: FN.kits, effect: FN.effects }[k];
      if (all) { const { raw } = await u.request(M.request(0, all), { match: (_m, x) => X.parse(x)?.fn === all, timeout: 20000 }); last = X.dataOf(X.parse(raw), all); same(last.slice(i * SIZE[k], (i + 1) * SIZE[k]), d, `${k} in its bank`); assert.equal(def.libraryItems([raw]).length, X.COUNT[k] + 1); }
    }
    for (const k of ['program', 'combi', 'kit', 'effect', 'multi', 'global']) { const d = obj(k).init(); const [it] = def.libraryItems([obj(k).toSyx(d, ctx)]); u.send(M.setMode(0, MODE.multi)); u.send(it.msgs); if (k !== 'multi') same(await u.read(k), d, `${k} from a file`); }
  });

  test('sounds to open: all program banks, kits and effects', async () => {
    const u = await unit();
    for (const [b] of some(obj('program').slots.banks.filter(([x]) => P.BANKS[x].names), 6)) { const names = P.BANKS[b].names; for (const n of [names.findIndex(Boolean), names.findLastIndex(Boolean)]) { const d = await obj('program').slots.fetch(u.api, b, n); assert.equal(X.text(d).trim(), names[n].trim(), `${P.BANKS[b].label} ${n}`); } }
    for (const [b, l] of P.EFFECT_NAMES.entries()) for (const n of [0, 64, 127]) assert.equal(X.text(await obj('effect').slots.fetch(u.api, b, n), 0, 8).trim(), l[n].trim(), `effect ${b} ${n}`);
    for (const i of some(P.list(P.USER_KITS, (x) => x), 8)) assert.equal((await obj('kit').slots.fetch(u.api, 1, i)).length, SIZE.kit);
  });
});
