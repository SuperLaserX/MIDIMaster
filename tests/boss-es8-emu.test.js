// The ES-8's own code (OS 2.05) in an emulator against its editor: the settings table, starting values, whole messages, the loop structure's
// steps, direct controls. Needs re/boss/tri2 and tools/boss (not in the repository): skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import def, { _test as X, request, live, blockOf, parse, get, put } from '../js/devices/defs/boss-es8.js';
import * as PATH from '../js/devices/defs/boss-es8-path.js';
import { paramRange } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

const abs = (f) => fs.realpathSync('.').replaceAll('\\', '/') + '/' + f, IMAGE = 're/boss/tri2/ES-8.img', EMU = 'tools/boss/es8_emu.py', TMP = 're/tmp/boss';
const skip = !(fs.existsSync(IMAGE) && fs.existsSync(EMU) && fs.existsSync(TMP)), MODEL = def.sysex.model;
let seed = 11; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
function run(name, jobs) {
  const f = `${TMP}/es8-${name}`; fs.writeFileSync(`${f}.json`, JSON.stringify(jobs));
  const r = spawnSync('python', ['-I', EMU, abs(IMAGE), abs(`${f}.json`), abs(`${f}.out`)], { encoding: 'utf8', maxBuffer: 1e8 }); assert.equal(r.status, 0, r.stderr.slice(-600)); return JSON.parse(fs.readFileSync(`${f}.out`));
}
function randomEdits(params, d, n) { for (let k = 0; k < n; k++) { const p0 = params[rnd(params.length)], x = p0.dynamic?.(d, { names: {} }) ?? {}; if (p0.hidden || x.hidden) continue; const p = { ...p0, ...x }, r = p.options ? null : paramRange(p), v = p.options ? p.options[rnd(p.options.length)][0] : r.min + rnd(r.max - r.min + 1); p.set(d, v); if (p0.key.startsWith('s67')) continue; assert.equal(p.get(d), v, p.key); } return d; }

test('ES-8: the settings table is the one of the OS', { skip }, () => {
  const b = fs.readFileSync(IMAGE); for (const [id, r] of Object.entries(X.ROWS)) { const a = 0x19190 + 28 * id; assert.deepEqual(r, [b[a] & 15, b[a + 1] * 8 + (b[a + 2] & 7), (b[a + 2] >> 3) & 15, b[a + 4], b.readUInt16LE(a + 6) & 1023, b.readUInt16LE(a + 8) & 1023, b.readUInt16LE(a + 10) & 1023], id); }
  const shown = new Set([...X.patchParams, ...X.systemParams, ...X.mapParams].filter((p) => !p.hidden).map((p) => (/^map/.test(p.key) ? 0x5b + Number(p.key[3]) : parseInt(p.key.slice(1), 16))));
  assert.deepEqual(Object.keys(X.ROWS).map(Number).filter((id) => !shown.has(id)), [0x45, 0x46, 0x47, 0x63, 0x76]); // two switch modes no code reads, the bypass state, the structure and the name (own controls)
});

test('ES-8: starting values are those of the unit', { skip }, () => {
  const [r] = run('init', [{ read: [0, ...Array.from({ length: 8 }, (_, i) => 800 + i)], ms: 1 }]), own = r.records;
  const a = X.initPatch(); for (let i = 0; i < 16; i++) put(a, 0x76, 32, i); assert.deepEqual(Array.from(a), own[0]);
  assert.deepEqual(Array.from(X.initSystem()), own[1]); assert.deepEqual(Array.from(X.initMaps()), own.slice(2).flat());
});

test('ES-8: patches, system settings and program maps are stored and read back whole', { skip }, () => {
  const ps = [0, 1, 77, 799].map((n) => [n, randomEdits(X.patchParams, X.initPatch(), 400)]), s = randomEdits(X.systemParams, X.initSystem(), 300), m = randomEdits(X.mapParams, X.initMaps(), 200); put(s, 0x25, 5);
  const jobs = [...ps.map(([n, d]) => ({ send: X.patchBlocks(n, d), gap: 100, ms: 60, read: [n] })), { send: [...X.systemBlocks(s), ...X.mapBlocks(m)], gap: 100, ms: 60, read: Array.from({ length: 8 }, (_, i) => 800 + i) }, { ms: 2600 }, ...ps.map(([n]) => ({ send: [request(0x10 + 2 * n)], ms: 400 })), { send: [request(0, 16)], ms: 1200 }, { send: [request(0x10 + 16 * 9, 16)], ms: 1200 }];
  const got = run('store', jobs); ps.forEach(([n, d], i) => { assert.deepEqual(got[i].records[0], Array.from(d), `patch ${n}`); const b = got[6 + i].out.map((x) => blockOf(x)); assert.equal(b.length, 2); assert.deepEqual(b.flatMap((x) => x.bytes), Array.from(d)); });
  assert.deepEqual(got[4].records.flat(), [...s, ...m]); assert.deepEqual(got[10].out.flatMap((x) => blockOf(x).bytes), [...s, ...m]); assert.deepEqual([...new Set(got[11].out.map((x) => blockOf(x).key))], Array.from({ length: 8 }, (_, i) => `p${72 + i}`));
});

test('ES-8: every step of the loop structure is the unit\'s own step', { skip }, () => {
  const steps = [], want = []; let c = [...PATH.START], d = X.initPatch(); const kinds = new Map();
  for (let n = 0; n < 4000; n++) {
    if (n % 40 === 0) { c = [...PATH.START]; d = X.initPatch(); }
    if (n % 9 === 0) { const i = rnd(9), p = X.patchParams.find((q) => q.key === `s67_${i}`); p.set(d, rnd(2)); }
    const s = X.initSystem(), st = [rnd(8) > 0 ? 1 : 0, rnd(8) > 0 ? 1 : 0]; if (n % 40 === 0) X.st = st; put(s, 0x36, X.st[0]); put(s, 0x37, X.st[1]); X.known.system = s;
    const loop = rnd(9), op = ['in', 'out', 'in', 'out', 'parallel', 'split'][rnd(6)], at = c.indexOf(loop), carry = X.carryOf(d); X.setPath(d, c);
    // (the page removes a parallel at its first letter, a left / right part at its last one)
    const place = op === 'parallel' && PATH.isParallel(c, loop) ? c.lastIndexOf(PATH.MIX, at) : op === 'split' && PATH.isSplit(c, loop) ? c.indexOf(PATH.RIGHT, at) : op === 'split' ? at + 1 : at;
    steps.push({ patch: Array.from(d), system: Array.from(s), op: op === 'in' || op === 'out' ? 'swap' : op, at: place, way: op === 'in' ? 1 : -1 });
    const r = PATH.step(c, loop, op, carry, X.stereo()); // Ending the first of two left / right parts (] 8 [): the unit takes the second one's [ away with it, the editor its own. The editor makes no empty part.
    const odd = op === 'split' && place === at + 1 && loop === 8 && X.st[1] && c[place] <= PATH.IN && c.indexOf(PATH.LEFT, PATH.endOf(c)) > 0 ? 'empty' : op === 'split' && c[place] === PATH.RIGHT && c[place + 1] === 8 && c[place + 2] === PATH.LEFT;
    want.push([r.path ?? [...c], PATH.mixers(c, carry, X.stereo()), op, r.why, odd]); kinds.set(`${op} ${r.why ?? 'done'}`, (kinds.get(`${op} ${r.why ?? 'done'}`) ?? 0) + 1); if (r.path) { c = r.path; assert.ok(PATH.isWhole(c)); }
  }
  X.known.system = null; const bad = []; run('path', [{ ms: 1, steps }])[0].steps.forEach(([own, mixers], i) => { if ((own.join() !== want[i][0].join()) !== !!want[i][4] || mixers !== want[i][1]) bad.push(`${i} ${steps[i].op} ${steps[i].at}: ${own} (${mixers}) / ${want[i]}`); });
  console.log([...kinds].map(([k, n]) => `${k}: ${n}`).join(', ')); assert.deepEqual(bad.slice(0, 12), []);
});

test('ES-8: direct controls, selection, storing the state now; a wrong header does nothing', { skip }, () => {
  const d = X.initPatch(); put(d, 0x75, 200); const stored = X.patchBlocks(9, d), good = live(6, 1), wrong = wrongHeaders(good, MODEL).map(([w, m]) => [w, Array.from(m)]).filter(([, m]) => m[2] !== 0x7f || m.length !== good.length || m.some((v, i) => v !== good[i]));
  const ask = [request(0x3f84)], one = [request(0x3f81)], jobs = [
    { send: stored, gap: 100, ms: 2600 }, { send: [live(1, 9)], ms: 200 }, { send: one, ms: 100 }, { send: ask, ms: 100 }, { send: [live(4, 1), live(5, 1), live(6, 1), live(14, 1), live(0x30, 300)], ms: 100, live: true }, { send: ask, ms: 100 },
    { send: [live(4, 0), live(2, 9)], ms: 200, read: [9] }, { send: [live(5, 0), live(14, 0), live(6, 0)], ms: 50 }, ...wrong.map(([, m]) => ({ send: [m], ms: 60, live: true })), { send: [good], ms: 60, live: true }, ...wrongHeaders(one[0], MODEL).map(([, m]) => ({ send: [Array.from(m)], ms: 100 })),
  ], got = run('live', jobs), values = (g) => { const p = parse(g.out[0]); return p.data.filter((_, i) => i & 1); };
  assert.deepEqual(parse(got[2].out[0]).data, [0, 9]); assert.deepEqual(values(got[3]), Array(11).fill(0)); assert.deepEqual(values(got[5]), [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1]);
  const now = got[6].records[0]; assert.deepEqual([get(now, 0x62, 0), get(now, 0x62, 8), get(now, 0x75)], [1, 1, 200]); // loops kept, the tempo is the patch's own
  wrong.forEach(([w], i) => assert.equal(get(got[8 + i].live[9], 0x62, 0), w === LAX ? 1 : 0, w)); assert.equal(get(got[8 + wrong.length].live[9], 0x62, 0), 1);
  wrongHeaders(one[0], MODEL).forEach(([w], i) => assert.equal(got[9 + wrong.length + i].out.length > 0, w === LAX, w));
});
const LAX = 'a wrong checksum'; // the OS does not look at the sum of these

test('ES-8: a selection waits until a stored patch is taken', { skip }, () => {
  const d = X.initPatch(), got = run('wait', [{ send: X.patchBlocks(3, d), gap: 100, ms: 60 }, { send: [live(1, 3)], ms: 100 }, { send: [request(0x3f81)], ms: 100 }, { ms: 2400 }, { send: [live(1, 3)], ms: 100 }, { send: [request(0x3f81)], ms: 100 }]);
  assert.deepEqual([parse(got[2].out[0]).data, parse(got[5].out[0]).data], [[0, 0], [0, 3]]);
});

