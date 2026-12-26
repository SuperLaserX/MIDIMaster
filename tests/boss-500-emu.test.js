// The DD-500's and VE-500's own code (OS 2.03, 1.10) in an emulator against their editors: whole messages, every value text, assign targets,
// random edits. Needs re/boss/tri2 and tools/boss (not in the repository): skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import dd, { _test as DT } from '../js/devices/defs/boss-dd500.js';
import ve, { _test as VT } from '../js/devices/defs/boss-ve500.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { wrongHeaders } from './helpers/roland-header.js';

const abs = (f) => fs.realpathSync('.').replaceAll('\\', '/') + '/' + f, TMP = 're/tmp/boss', EMU = 'tools/boss/dd500/emu.py';
let seed = 7; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
const ctx = { deviceId: 0x10, names: {} }, many = (m) => (typeof m[0] === 'number' ? [m] : m).map((x) => Array.from(x));
const GLYPHS = {
  'DD-500': { '\x1d': '1/16', '\x15': '1/8T', '\x13': '1/16.', '\x1e': '1/8', '\x16': '1/4T', '\x17': '1/8.', '\x1f': '1/4', '\x19': '1/2T', '\x18': '1/4.', '\x1b': '1/2', '\x14': '1/1T', '\x1a': '1/2.', '\x1c': '1/1', '\x12': '', '\x09': '' },
  'VE-500': { '\x01': '∞', '\x15': '2/1', '\x14': '1/1', '\x13': '1/2', '\x18': '1/4', '\x12': '1/8', '\x11': '1/16', '\x0c': '1/32', '\x17': 'T' },
};

for (const [unit, def, X] of [['DD-500', dd, DT], ['VE-500', ve, VT]]) {
  const IMAGE = `re/boss/tri2/${unit}.app`, skip = !(fs.existsSync(IMAGE) && fs.existsSync(EMU) && fs.existsSync(TMP)), MODEL = def.sysex.model, { U, S } = X;
  function run(name, jobs) {
    const f = `${TMP}/${unit}-${name}`; fs.writeFileSync(`${f}.json`, JSON.stringify(jobs));
    const r = spawnSync('python', ['-I', EMU, abs(IMAGE), abs(`${f}.json`), abs(`${f}.out`)], { encoding: 'utf8', maxBuffer: 1e8 });
    assert.equal(r.status, 0, r.stderr.slice(-600)); return JSON.parse(fs.readFileSync(`${f}.out`));
  }
  const laid = (L, answers) => { const d = Array(L.size).fill(-1); for (const m of answers.flat()) { const p = parseDt1(Uint8Array.from(m), MODEL); assert.ok(p?.ok); for (const b of L.parts) p.data.forEach((v, i) => { const k = addrToInt(p.addr) + i - b.address; if (k >= 0 && k < b.size) d[b.offset + k] = v; }); } return d; };
  const flat = (t) => Array.from(String(t), (c) => GLYPHS[unit][c] ?? c).join('').replace(/^BPM(?=\d)/, 'BPM ').replace(/\s/g, '').replace(/^=/, '');
  const OBJ = [['patch', X.PATCH], ...(X.BANK ? [['bank', X.BANK]] : []), ['system', X.SYSTEM], ['play', X.PLAY]];
  const settingAt = (address) => { if (X.state && address >= X.PATCH.parts[0].address) address = X.PATCH.parts[0].address + (address - X.PATCH.parts[0].address) % 0x800; // patch A, B, C
    for (const [k, L] of OBJ) for (const b of L.parts) if (address >= b.address && address < b.address + b.size) { const o = b.offset + address - b.address, list = def.objects.find((x) => x.key === k).params.filter((p) => p.offset === o && !p.get); return { key: k, list, offset: o }; } return null; };

  test(`${unit}: every setting of its address map has a control with its range and texts`, { skip }, () => {
    const map = run('map', { map: true }).map, jobs = [], what = [], none = []; if (X.state) X.state.target = 0;
    for (const [address, bytes, prm, min, max] of map) {
      const at = settingAt(address); if (!at) { none.push(address.toString(16)); continue; }
      const p = at.list[0]; if (!p) { if (!def.objects.find((o) => o.key === at.key).params.some((q) => q.get && q.offset === at.offset)) none.push(`${at.key} ${at.offset}`); continue; }
      assert.deepEqual([p.nibbles ?? 1, p.min, p.max], [bytes, min, max], `${at.key} ${p.label}`);
      if (/^name_|_(min|max|cc)$|^map/.test(p.key) || /^(Heel|Toe) down$/.test(p.label)) continue;
      const n = max - min, vals = n <= 420 ? Array.from({ length: n + 1 }, (_, i) => min + i) : [min, min + 1, min + 7, Math.floor((min + max) / 2), max - 1, max]; jobs.push([prm, vals, {}]); what.push([p, vals]);
    }
    const got = run('texts', { texts: jobs }).texts, wrong = []; let count = 0;
    got.forEach((l, i) => { const [p, vals] = what[i]; l.forEach((t, k) => { count++; const mine = flat(S.textOf(p, vals[k])), own = flat(t); if (mine !== own && !same(p, mine, own)) wrong.push(`${p.key} ${p.label} ${vals[k]}: ${mine} / ${own}`); }); });
    console.log(`${unit}: ${count} values, ${wrong.length} differ, ${none.length} places without a control: ${none.slice(0, 20)}`); assert.deepEqual(wrong.slice(0, 40), []);
    assert.deepEqual(none, unit === 'DD-500' ? NONE : []);
  });

  test(`${unit}: the ends of every assign target read as on the unit`, { skip }, () => {
    const map = run('map', { map: true }).map, o = def.objects[0], params = o.params, L = X.PATCH, key = (k) => params.find((p) => p.key === `as1_${k}`), idAt = (off) => { const b = L.parts.findLast((q) => q.offset <= off); return map.find(([a]) => a === b.address + off - b.offset)[2]; };
    const target = key('target'), min = key('min'), max = key('max'), d = o.init(ctx), jobs = [], what = []; if (X.state) X.state.target = 0;
    X.T.list.forEach((t, n) => { target.set(d, n); const v = { ...min, ...min.dynamic(d, ctx) }, vals = [...new Set([v.min, readParam(d, min), Math.floor((v.min + v.max) / 2), readParam(d, max), v.max])]; assert.ok(vals.every((x) => x >= v.min && x <= v.max), t.label); jobs.push([idAt(min.offset), vals, { [idAt(target.offset)]: n }]); what.push([n, v, vals]); });
    const wrong = []; run('targets', { texts: jobs }).texts.forEach((l, i) => { const [n, v, vals] = what[i], t = X.T.list[n]; l.forEach((x, k) => { const mine = flat(S.textOf(v, vals[k])), own = flat(x); if (mine !== own && !same({ label: /^BPM/.test(t.label) ? 'BPM' : t.label }, mine, own)) wrong.push(`${n} ${t.category} ${t.label} ${vals[k]}: ${mine} / ${own}`); }); });
    console.log(`${unit}: ${X.T.list.length} targets, ${wrong.length} texts differ`); assert.deepEqual(wrong.slice(0, 60), []);
  });

  for (const [k, L] of OBJ.filter(([x]) => x !== 'play')) test(`${unit}: random edits of the ${k}: the unit's memory follows the editor`, { skip }, () => {
    const o = def.objects.find((x) => x.key === k), d = o.init(ctx), steps = [], want = [], what = [], read = many(U.requests(L)(ctx)), COUNT = k === 'bank' ? 60 : 700;
    if (X.state) X.state.target = 0; let send = many(U.messages(L, d, 0x10)); const shown = (p) => !p.hidden && !p.dynamic?.(d, ctx)?.hidden;
    for (let n = 0; n < COUNT; n++) {
      let p; do p = o.params[rnd(o.params.length)]; while (!shown(p));
      const q = { ...p, ...Object.fromEntries(Object.entries(p.dynamic?.(d, ctx) ?? {}).filter(([, v]) => v !== undefined)) }, r = q.options ? null : paramRange(q), v = q.options ? q.options[rnd(q.options.length)][0] : r.min + rnd(r.max - r.min + 1);
      if (p.set) p.set(d, v); else writeParam(d, p, v); assert.equal(p.get ? p.get(d) : readParam(d, p), v, p.key); send.push(...many(p.send(v, ctx, d)));
      if (n % 10 === 9) { steps.push({ send, read }); want.push(Array.from(d)); what.push(p.key); send = []; }
    }
    const bad = []; run(k, { steps }).steps.forEach((g, i) => laid(L, g).forEach((v, n) => { if (v !== want[i][n]) bad.push(`${i} ${what[i]} ${n}: ${v} / ${want[i][n]}`); })); assert.deepEqual(bad.slice(0, 20), []);
  });

  test(`${unit}: memories, the bank being played and the patch number at their addresses`, { skip }, () => {
    const o = def.objects[0], steps = [], want = [], add = (L, move, d) => { steps.push({ send: many(U.messages(L, d, 0x10, move)), read: many(U.requests(L, move)(ctx)) }); want.push([L, move, Array.from(d)]); };
    const sample = (L, obj) => { const d = obj.init(ctx); for (const p of obj.params) if (!p.get && !p.hidden && p.max > p.min) writeParam(d, p, p.min + rnd(p.max - p.min + 1)); return d; };
    if (X.state) { const m = [0, 1, 2, 3, 149, 296].map((n) => X.memoryAt(n)); for (const x of [0, 0x800, 0x1000, ...m]) add(X.PATCH, x, sample(X.PATCH, o)); for (const n of [0, 1, 99]) add(X.BANK, n * 0x10000, sample(X.BANK, def.objects[1])); } else for (const n of [0, 1, 2, 50, 99]) add(X.PATCH, n * X.STEP, sample(X.PATCH, o));
    const got = run('memories', { steps: [...steps, ...steps.map((s) => ({ send: [], read: s.read }))] }).steps, all = [...want, ...want]; // and once more after all of them are written
    got.forEach((g, i) => assert.deepEqual(laid(X.PATCH === all[i][0] ? { ...X.PATCH, parts: X.PATCH.parts.map((b) => ({ ...b, address: b.address + all[i][1] })) } : { ...all[i][0], parts: all[i][0].parts.map((b) => ({ ...b, address: b.address + all[i][1] })) }, g), all[i][2], `step ${i}`));
  });

  test(`${unit}: whole messages at the unit's receiver: one with a wrong header does nothing`, { skip }, () => {
    const o = def.objects[0], d = o.init(ctx), p = o.params.find((x) => /level/i.test(x.label) && !x.hidden && !x.dynamic && !x.options && !x.nibbles), read = many(U.requests(X.PATCH)(ctx)), all = many(U.messages(X.PATCH, d, 0x10));
    const was = readParam(d, p), v = was === p.max ? p.min : p.max; writeParam(d, p, v); const [good] = many(p.send(v, ctx, d)), wrong = wrongHeaders(good, MODEL).map(([w, m]) => [w, Array.from(m)]), asks = wrongHeaders(read[0], MODEL).map(([w, m]) => [w, Array.from(m)]);
    const got = run('header', { steps: [{ send: all, read }, ...wrong.map(([, m]) => ({ send: [m], read })), { send: [], read: asks.map(([, m]) => m) }, { send: [good], read }] }).steps, value = (g) => readParam(Uint8Array.from(laid(X.PATCH, g)), p);
    assert.equal(value(got[0]), was); wrong.forEach(([w], i) => assert.equal(value(got[i + 1]), w === LAX ? v : was, w)); asks.forEach(([w], i) => assert.equal(got[7][i].length > 0, w === LAX, w)); assert.equal(value(got[8]), v);
  });
}
const LAX = 'a wrong checksum'; // the OS does not look at the sum
const NONE = ['patch 475', 'patch 475', 'patch 475']; // FADE: no page of the unit shows it
/** Texts that the editor writes on purpose in another way. */
function same(p, mine, own) {
  if (p.key === 'p_17' || p.label === 'TIME') return mine === `${Math.round(parseFloat(own) * 100)}ms` || (own === '10' && mine === '10000ms'); // the printer asks the page for ms or Hz
  if (p.label === 'BPM') return own === `1/4=${mine}` || own === mine.replace(/\.\d$/, ''); // a note symbol before it; the VE-500 shows whole numbers
  if (/^Knob/.test(p.label)) return own.replace('HRM', 'LFX') === mine; // HRM or VOC by the lead effect
  return p.key === 'play_0' || /TAP$/.test(p.label) || (p.label === 'Top page' && Number(own) + 1 === Number(mine));
}
