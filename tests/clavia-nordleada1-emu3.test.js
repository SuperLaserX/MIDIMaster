// Third part of clavia-nordleada1-emu.test.js: the maker's own factory sounds (formats 0-6), loaded from Nord Sound Manager
// files by the editor and, as they are, by the unit's OS 1.36 in Unicorn (tools/clavia/nla1_emu.py): both must get the same.
// Skipped without the factory file, the unpacked firmware or the emulator (they stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/clavia-nordleada1.js';
import { D } from '../js/devices/defs/clavia-nordleada1-data.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';

const EMU = 'tools/clavia/nla1_emu.py', FACTORY = 're/clavia/nl4/factory/restore.nlab';
const have = fs.existsSync(FACTORY), ok = have && fs.existsSync('re/clavia/newer/img/Nord_Lead_A1_v1.36_main_CODE.bin') && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const [O] = def.objects, F = def._test.files;
let proc; const waiting = [];
const next = () => new Promise((r) => { waiting.push((l) => r(JSON.parse(l))); });
const call = (q) => { const p = next(); proc.stdin.write(`${JSON.stringify(q)}\n`); return p; };
const send = async (m, t = 4) => (await call({ m: Array.isArray(m[0]) ? m : [m], t })).out;
const same = (a, b, what) => assert.equal([...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} / ${b[i]}`])).join(', '), '', what);
before(async () => { if (!ok) return; proc = spawn('python', ['-I', EMU], { stdio: ['pipe', 'pipe', 'inherit'] }); createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(l)); await next(); });
after(() => { proc?.stdin.end(); });

const crc = (b) => { let r = 0xffff; for (const x of b) { r ^= x << 8; for (let i = 0; i < 8; i++) r = r & 0x8000 ? ((r << 1) ^ 0x1021) & 0xffff : (r << 1) & 0xffff; } return r >> 9; };
/** The stored-sound message with the file's own bytes in it, old format and all. */
function rawMessage(like, blob) {
  const n = like.length - 45, bits = [...blob].flatMap((x) => [7, 6, 5, 4, 3, 2, 1, 0].map((k) => (x >> k) & 1)).slice(0, Math.floor((n * 7) / 8) * 8), b = like.slice(0, 43);
  for (let i = 0; i < n; i++) { let v = 0; for (let k = 0; k < 7; k++) v = v * 2 + (bits[i * 7 + k] || 0); b.push(v); }
  return [...b, crc(b), 0xf7];
}
async function factory() {
  const zip = await readZip(new BytesSource(new Uint8Array(fs.readFileSync(FACTORY)), 'restore')), out = [];
  for (const e of zip.entries) { const b = await zip.read(e), one = F.readOne(e.name, b); if (one) out.push({ ...one, blob: b.subarray(24, -2), v: b[25], file: e.name }); }
  return out;
}

/** Loading takes longer once in a while, when the unit tidies up its memory first: look again, up to 3 s of its time. */
async function settled(want, read) { let got = await read(); for (let k = 0; k < 6 && Buffer.compare(Buffer.from(got), Buffer.from(want)); k++) { await send([], 100); got = await read(); } return got; }

test('factory files: 350 programs and 150 performances in their places, through message, translator and importer', { skip: !have }, async () => {
  const all = await F.readAll('restore.nlab', new Uint8Array(fs.readFileSync(FACTORY)));
  assert.equal(all.filter((x) => x.object === 'program').length, 350); assert.equal(all.length, 500);
  assert.equal(new Set(all.map((x) => x.label)).size, 500, 'every place once');
  for (const x of all) {
    const o = def.objects.find((y) => y.key === x.object); assert.ok(x.name); same(o.fromSyx(x.msgs), x.data, x.label);
    assert.deepEqual(o.fromCommon(o.toCommon(x.data), o.init()).data, x.object === 'program' ? D.clean(x.data) : x.data);
    if (x.object !== 'program') continue;
    const c = o.toCommon(x.data); delete c.extra; const r = o.fromCommon(c, o.init());
    for (const k of ['freq', 'resonance', 'filterEnv', 'mAttack', 'aAttack', 'aDecay', 'aRelease', 'lfoRate', 'glide', 'mode', 'unison', 'track', 'bend', 'level', 'octave', 'arpOn', 'delayMix', 'delayTime', 'pingPong']) {
      if (/^delay|^pingPong/.test(k) && !x.data[O.params.find((p) => p.key === 'delayOn').field]) continue;
      if ((k === 'delayMix' || k === 'delayTime' || k === 'pingPong') && !x.data[O.params.find((p) => p.key === 'delayMix').field]) continue;
      const f = O.params.find((p) => p.key === k).field; assert.ok(Math.abs(r.data[f] - x.data[f]) <= 1, `${x.name} ${k}: ${x.data[f]} -> ${r.data[f]}`);
    }
  }
  assert.equal(F.readOne('x.nlat', new Uint8Array(84)), null); assert.equal(def.readFile('x.syx', Uint8Array.from([0xf0, 0xf7])), null);
});

test('factory sounds become what the unit makes of them, programs and performances', { skip: !ok }, async () => {
  const all = await factory(), programs = all.filter((x) => x.object === 'program'), perfs = all.filter((x) => x.object === 'performance');
  const some = [...programs.filter((x) => x.v !== 6), ...programs.filter((x, i) => x.v === 6 && i % 7 === 0)], seen = new Set();
  for (const x of some) {
    await send(rawMessage(D.encodeStored(3, 7, x.data), x.blob), 8);
    const want = D.clean(x.data).subarray(0, D.BODY);
    await send([[0xb0, 119, 0], [0xb0, 32, 3], [0xc0, 7]], 50);
    same(want, await settled(want, async () => D.clean(D.decodeProgram((await send(D.ask(1, 0)))[0])).subarray(0, D.BODY)), `${x.file}, format ${x.v}`); seen.add(x.v);
  }
  assert.deepEqual([...seen].sort(), [0, 1, 3, 4, 5, 6]); assert.ok(some.length >= 70, `${some.length}`);
  await call({ perf: 1 });
  let n = 0;
  for (const x of perfs.filter((_, i) => i % 5 === 0)) {
    await send(rawMessage(D.encodeStoredPerf(2, 7, x.data), x.blob), 10);
    await send([[0xb0, 32, 2], [0xc0, 7]], 100);
    const all4 = (d) => { const o = Uint8Array.from(d); o.fill(0, D.PERF_NAME, D.PERF_SOUND); return o; }, want = all4(x.data);
    same(want, await settled(want, async () => all4(D.decodePerf((await send(D.ask(5, 0), 6))[0]))), x.file); n++;
  }
  assert.equal(n, 30);
});
