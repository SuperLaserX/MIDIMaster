// The SY-300's own code (OS 1.03) in an emulator against the editor: every value text, and what random edits leave in its
// memory. Needs re/boss/sy and tools/boss (not in the repository): skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import def from '../js/devices/defs/boss-sy300.js';
import * as P from '../js/devices/defs/boss-sy300-params.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { wrongHeaders } from './helpers/roland-header.js';

const DIR = 're/boss/sy', TMP = 're/tmp/boss';
const ready = ['sy300_M.bin', 'sy300_prm.json', 'emu.py'].every((f) => fs.existsSync(`${DIR}/${f}`)) && fs.existsSync('tools/boss/sy300_emu.py') && fs.existsSync(TMP);
const abs = (f) => fs.realpathSync('.').replaceAll('\\', '/') + '/' + f;
function run(name, jobs) {
  fs.writeFileSync(`${TMP}/${name}.json`, JSON.stringify(jobs));
  const r = spawnSync('python', ['-I', 'tools/boss/sy300_emu.py', DIR, abs(`${TMP}/${name}.json`), abs(`${TMP}/${name}.out`)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr.slice(-600) + r.stdout.slice(-300));
  return JSON.parse(fs.readFileSync(`${TMP}/${name}.out`));
}
let seed = 7;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
const ctx = { deviceId: 0x10, names: {} }, MODEL = def.sysex.model;
/** The editor's own requests for an object, and the bytes of a block in the unit's answers to them. */
const messages = (m) => (typeof m[0] === 'number' ? [m] : m).map((x) => Array.from(x));
const requestsOf = (key) => messages(def.requests.find((q) => (key === 'patch' ? /patch/ : /System/).test(q.label)).bytes(ctx));
const blockOf = (answers, b) => { const d = Array(b.size).fill(-1); for (const m of answers.flat()) { const p = parseDt1(Uint8Array.from(m), MODEL); assert.ok(p?.ok); p.data.forEach((v, i) => { const k = addrToInt(p.addr) + i - b.address; if (k >= 0 && k < b.size) d[k] = v; }); } return d; };
const textOf = (p, v) => (p.options ? p.options.find(([x]) => x === v)?.[1] : p.format ? p.format(v) : String(v));

test('every value reads as on the unit\'s display', { skip: !ready }, () => {
  const T = run('texts', { texts: true }).texts;
  const at = (L, n, params) => new Map(params.filter((p) => !p.get && p.offset >= L.parts[n].offset && p.offset < L.parts[n].offset + L.parts[n].size).map((p) => [p.offset - L.parts[n].offset, p]));
  let values = 0; const wrong = new Map(), missing = [];
  // the display's note symbols, line breaks and shortened words
  const NOTE = { 0x14: '1/1', 0x13: '1/2', 0x18: '1/4', 0x12: '1/8', 0x11: '1/16', 0x0c: '1/32', 0x17: 'T' };
  const flat = (t) => Array.from(String(t), (c) => NOTE[c.charCodeAt(0)] ?? c).join('').replace(/^AMBIENC$/, 'AMBIENCE').replace(/([A-Z])-/g, '$1').replace(/^(BPM)?/, '').replace(/\s/g, '');
  const same = (a, b) => flat(a) === flat(b) || (/^[UP]\d\d /.test(a) && a.startsWith(b));
  for (const [b, L, n, params] of [...P.PATCH.parts.map((_, i) => [i, P.PATCH, i, P.PATCH_PARAMS]), [11, P.SYSTEM, 0, P.SYSTEM_PARAMS], [12, P.SYSTEM, 1, P.SYSTEM_PARAMS], [13, P.SYSTEM, 2, P.SYSTEM_PARAMS]]) {
    const map = at(L, n, params);
    for (const [off, [min, list]] of Object.entries(T[b])) {
      const p = map.get(Number(off));
      if (!p) { missing.push(`${b}:${off}`); continue; }
      if (p.hidden || (b > 6 && b < 11 && p.offset - L.parts[n].offset === 1)) continue; // the name's characters; the effect names, written out here
      list.forEach((t, i) => { values++; if (!same(textOf(p, min + i), t)) { const k = `${b}:${off} ${p.label}`; if (!wrong.has(k)) wrong.set(k, []); wrong.get(k).push(`${min + i}: ${textOf(p, min + i)} / ${t}`); } });
    }
  }
  console.log(`${values} values, ${wrong.size} parameters differ`);
  assert.deepEqual([...wrong.keys()], []);
  // only the assignments' Function (Preset / Manual) and the chain's 12 bytes are edited another way
  assert.ok(missing.every((k) => k.startsWith('2:') || k === '11:115' || /^1[2]?:/.test(k)) && missing.length === 73);
});

for (const [key, L, count] of [['patch', P.PATCH, 1500], ['system', P.SYSTEM, 800]]) {
  test(`${count} random edits of the ${key}: the unit's memory follows the editor`, { skip: !ready }, () => {
    const o = def.objects.find((x) => x.key === key), d = o.init(ctx), steps = [], want = [], what = [];
    const read = requestsOf(key);
    let send = o.sendAll.build(d, ctx).map((m) => Array.from(m));
    const shown = (p) => !p.hidden && !p.dynamic?.(d, ctx)?.hidden;
    for (let k = 0; k < count; k++) {
      let p; do p = o.params[rnd(o.params.length)]; while (!shown(p));
      const q = { ...p, ...Object.fromEntries(Object.entries(p.dynamic?.(d, ctx) ?? {}).filter(([, v]) => v !== undefined)) };
      const r = q.options ? null : paramRange(q), v = q.options ? q.options[rnd(q.options.length)][0] : r.min + rnd(r.max - r.min + 1);
      if (p.set) p.set(d, v); else writeParam(d, p, v);
      assert.equal(p.get ? p.get(d) : readParam(d, p), v, p.key);
      const m = p.send(v, ctx, d);
      send.push(...(m[0] === 0xf0 ? [m] : m).map((x) => Array.from(x)));
      if (k % 5 < 4) continue;
      steps.push({ send, read }); want.push(Array.from(d)); what.push(p.key); send = [];
    }
    const got = run(key, { steps }).steps;
    const bad = [];
    got.forEach((g, i) => L.parts.forEach((b) => blockOf(g, b).forEach((v, k) => { if (v !== want[i][b.offset + k]) bad.push(`${i} ${what[i]} ${b.offset + k}: ${v} / ${want[i][b.offset + k]}`); })));
    assert.deepEqual(bad.slice(0, 12), []);
    console.log(`${count} edits, ${got.length} times ${L.size} bytes read back`);
  });
}

test('whole messages at the unit\'s receiver: one with a wrong header or sum does nothing', { skip: !ready }, () => {
  const o = def.objects.find((x) => x.key === 'patch'), d = o.init(ctx), p = o.params.find((x) => /level/i.test(x.label) && !x.hidden && !x.options), read = requestsOf('patch'), { min, max } = paramRange(p);
  const all = o.sendAll.build(d, ctx).map((m) => Array.from(m)), was = readParam(d, p), v = was === max ? min : max; writeParam(d, p, v); const good = messages(p.send(v, ctx, d)); assert.equal(good.length, 1);
  const wrong = wrongHeaders(good[0], MODEL).map(([w, m]) => [w, Array.from(m)]), asks = wrongHeaders(read[0], MODEL).map(([w, m]) => [w, Array.from(m)]);
  const got = run('header', { steps: [{ send: all, read }, ...wrong.map(([, m]) => ({ send: [m], read })), { send: [], read: asks.map(([, m]) => m) }, { send: good, read }] }).steps;
  const value = (g) => { const b = Uint8Array.from(P.PATCH.parts.flatMap((q) => blockOf(g, q))); return readParam(b, p); };
  assert.equal(value(got[0]), was); wrong.forEach(([w], i) => assert.equal(value(got[i + 1]), was, w)); asks.forEach(([w], i) => assert.equal(got[7][i].length, 0, w)); assert.equal(value(got[8]), v);
});
