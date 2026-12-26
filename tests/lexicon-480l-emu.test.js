// Lexicon 480L: the editor against the unit's own software V4.10 in an emulator (tools/lexicon/480l). Skipped where the ROM files are not there.
// Whole messages go in at the unit's own MIDI receiver, and wrong headers must be ignored.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/lexicon-480l.js';
import * as M from '../js/devices/defs/lexicon-480l-format.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const here = (p) => new URL(`../${p}`, import.meta.url), skip = !(existsSync(here('re/fx/lex480/480L_ROM1')) && existsSync(here('tools/lexicon/480l/driver.mjs'))) && 'no ROM files';
const [program, programB, mapA, mapB, settings] = def.objects, list = (m) => (m == null ? [] : typeof m[0] === 'number' ? [m] : [...m]);
const same = (a, b, t) => assert.deepEqual([...(a ?? [])], [...b], t);
async function open() {
  const { Unit } = await import('../tools/lexicon/480l/driver.mjs'), u = new Unit().start(), ctx = { channel: 0 };
  const steps = (m) => { const p = M.parse(m); return p?.kind === 'live' || p?.kind === 'event' ? 3e6 : p?.kind === 'globals' || (p?.kind === 'value' && p.sub === 2) ? 5e6 : p?.kind === 'map' || p?.kind === 'stored' ? 2e6 : p?.kind === 'value' ? 2.5e5 : 9e5; };
  const send = (m) => u.midi([...m], steps(Uint8Array.from(m))), split = (o) => { const r = []; let at = 0; o.forEach((x, i) => { if (x === 0xf7) { r.push(Uint8Array.from(o.slice(at, i + 1))); at = i + 1; } }); return r; };
  const g = { ctx, client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = split(send(m)).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } }, emit() {} };
  return { u, ctx, send, read: (o) => { const r = split(send(o.request(ctx))).find((x) => o.match(x)); return r && o.decode(r); }, api: { g, ctx, toast() {}, confirm: async () => true, send: (l) => list(l).forEach(send) } };
}
const set = (e, o, d, p, v) => { writeParam(d, p, v); for (const m of list(p.send ? p.send(readParam(d, p), e.ctx, d) : o.sendParam(p, readParam(d, p), d, e.ctx))) e.send(m); };
let shared; const unit = async () => (shared ??= await open());

test('programs, settings, patches and the name reach the unit and come back', { skip }, async () => {
  const e = await unit();
  for (const id of [103, 3, 105, 134]) {
    const d = M.start(id, 'FROM EDITOR'); e.api.send(program.sendAll.build(d, e.ctx)); same(e.read(program), d, `algorithm ${id}`);
    for (const p of program.params.filter((x) => x.key.startsWith(`a${id}n`))) { const w = { ...p, ...p.dynamic(d) }; set(e, program, d, p, w.options ? w.options[w.options.length * 2 / 3 | 0][0] : w.max * 2 / 3 | 0); }
    for (const [k, v] of [['src2', 5], ['dst2', 1], ['amt2', -40], ['src9', 67], ['src0', M.NOTE_EVENT], ['lo0', 40], ['hi0', 60]]) set(e, program, d, program.params.find((p) => p.key === k), v);
    program.nameField.set(d, 'NEW NAME'); program.nameField.send(d, e.ctx).forEach(e.send); same(e.read(program), d, `edits of ${id}`);
  }
});
test('every algorithm that runs without its sound memory loads as sent', { skip }, async () => {
  const e = await open(), W = (a) => e.u.mem[a] << 8 | e.u.mem[a + 1];
  for (const id of M.ALGO_LIST.filter((x) => ![18, 40, 43].includes(x))) { const d = M.start(id, `ALG ${id}`); e.api.send(program.sendAll.build(d, e.ctx)); assert.equal(W(0xbb80 + 0x2f0), id); if (W(0xbb80 + 0x2ee) === 4) same(e.read(program), d, `algorithm ${id}`); }
});
test('registers, factory programs, Put back, protection', { skip }, async () => {
  const e = await unit(), d = M.start(5, 'STORED'), first = M.start(6, 'WAS HERE'), one = (x) => program.slots.store(0, 12, e.ctx, x);
  e.api.send(one(first)); const m = one(d); await def.beforeWrite(e.api, m); e.api.send(m); assert.deepEqual(await def.afterSend(e.api, m), { lost: [], unread: [] }); assert.equal(await T.putBack.run(e.api), true); assert.equal(await program.slots.stored(e.api, 0, 12, first), true);
  same(await program.slots.fetch(e.api, 0, 12), first); same(e.read(program), first); await assert.rejects(program.slots.fetch(e.api, 0, 49), /empty/); await assert.rejects(program.slots.fetch(e.api, 1, 0), /no cartridge/);
  for (const [i, n] of [[0, 'LARGE HALL'], [100, 'LARGE RHALL'], [168, 'PINK NOISE']]) { const p = await program.slots.fetch(e.api, 2, i); assert.equal(M.nameOf(p), n); assert.equal(M.PRESETS[i][1], n); assert.ok(M.ALGOS[M.word(p, 0)].settings.every((s) => M.word(p, M.settingAt(s)) < Math.max(1, s.count)), n); }
  await assert.rejects(program.slots.fetch(e.api, 2, 175), /cartridge/);
  e.send(M.valueMessage(2, 5, 1)); e.api.send(m); assert.deepEqual((await def.afterSend(e.api, m)).lost, ['Register 2.3']); e.send(M.valueMessage(2, 5, 0));
});
test('program maps, settings and machine B', { skip }, async () => {
  const e = await unit(), s = e.read(settings), P = (k) => settings.params.find((p) => p.key === k), map = mapA.init(); assert.equal(s.length, 30); e.api.send(mapA.sendAll.build(map, e.ctx)); same(e.read(mapA), map); set(e, mapA, map, mapA.params[70], 5); set(e, mapA, map, mapA.params[2], 0xfff); same(e.read(mapA), map);
  assert.equal(e.read(programB), undefined, 'no answer for machine B while there is one machine');
  for (const [k, v] of [['w0', 2], ['w1', 0], ['w10', 3], ['w10', 0]]) set(e, settings, s, P(k), v); same(e.read(settings).slice(0, 22), s.slice(0, 22));
  const V = (n) => e.u.call(0x7c560, [0, n]) & 0xffff; for (const [k, n, v] of [['chA', 0x383, 5], ['modeA', 0x384, 2], ['defA', 0x385, 924]]) { set(e, settings, s, P(k), v); assert.equal(V(n), v, k); }
  const d = M.start(37, 'MACHINE B'); e.api.send(programB.sendAll.build(d, e.ctx)); same(e.read(programB), d); set(e, programB, d, programB.params.find((p) => p.key === 'a37n8'), 77); same(e.read(programB), d); e.api.send(mapB.sendAll.build(map, e.ctx)); same(e.read(mapB), map);
  M.setWord(s, 0, 0); M.setWord(s, 2, 1); e.api.send(settings.sendAll.build(s, e.ctx)); same(e.read(settings).slice(0, 4), [0, 0, 0, 1]);
});
test('wrong headers and damaged messages are ignored', { skip }, async () => {
  const e = await unit(), d = M.start(2, 'HEADERS'); e.api.send(program.sendAll.build(d, e.ctx));
  const x = M.start(3, 'OTHER'), good = M.setupMessage(x, 'A');
  for (const [at, v] of [[1, 7], [2, 2], [3, 0x05], [good.length - 2, good.at(-2) ^ 1]]) { const m = good.slice(); m[at] = v; e.send(m); same(e.read(program), d, `byte ${at}`); }
  for (const [at, v] of [[1, 7], [2, 2], [3, 0x25]]) { const m = M.valueMessage(3, 4, 200); m[at] = v; e.send(m); same(e.read(program), d, `value, byte ${at}`); }
  for (const [at, v] of [[1, 7], [2, 0], [3, 0x45]]) { const m = M.askLive('A', 0); m[at] = v; assert.equal(e.send(m).length, 0); }
});
test('the texts are those of the unit', { skip: skip || (!existsSync(here('re/fx/lex480/pg2/p5.json')) && 'no texts') }, () => {
  const num = (t) => Number((String(t).replace(/\s+/g, '').match(/[+-]?\d+(\.\d+)?/) || [NaN])[0]), LINK = [2, 3, 8, 9, 10, 11]; let n = 0;
  const KINDS = /^(ms2|dly|dlym|pct|level|speed|time|dist|spread|wander|n|n:.*|t:(mix|size|size2|size104|bass|level27|cut|cut16|cross93|level107|pan|ratio|attack|release|expand|angle|lowcut))$/;
  for (const id of M.ALGO_LIST) {
    const f = ['pg3', 'pg2'].map((k) => here(`re/fx/lex480/${k}/p${id}.json`)).find(existsSync); if (!f) continue;
    const j = JSON.parse(readFileSync(f)), d = M.start(id); j.params.forEach((p, i) => M.setWord(d, 16 + 2 * i, p.base));
    M.ALGOS[id].settings.forEach((s, i) => { const p = j.params[i]; assert.equal(s.count, p.range); if (!p.page || !KINDS.test(s.kind) || (id === 50 && LINK.includes(i))) return; p.values.forEach((t, v) => { const raw = t.slice(12).trim().replace(/^[ZHF](?=[ \d])/, ''); if (!/^(CHAN|FULL|ALL|LEFT|RIGHT|0\.00 FLAT)/.test(raw)) { n++; assert.equal(num(M.textOf(id, s, v, d)), s.kind.startsWith('n') ? Math.sign(num(M.textOf(id, s, v, d)) || 1) * parseFloat(raw) : num(raw), `${id} ${s.label} ${v}`); } }); });
  }
  assert.ok(n > 80000);
});
