// The TD-9 editor against the unit's own program (tools/roland/td/td9.mjs): it loads the editor's backups and recordings and keeps every value, sets the same bytes for an
// instrument and a pad type, shows the same texts, and plays a recording made here. Skipped without the firmware image; what the unit holds is read here and never kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { _test as T } from '../js/devices/defs/roland-td9.js';
import * as F from '../js/devices/defs/roland-td9-files.js';
import * as D from '../js/devices/defs/roland-td9-data.js';
import { writeShown } from '../js/core/model/memmap.js';

const tool = new URL('../tools/roland/td/td9.mjs', import.meta.url);
const here = existsSync(fileURLToPath(tool)) && (process.env.TD9_IMAGE || existsSync(fileURLToPath(new URL('../re/roland/sn/img/td9.img', import.meta.url)))), skip = here ? false : 'no TD-9 firmware here';
const U = here ? await import(tool) : null, { upTo, M, N } = F, DIR = '/usbHd/00/Roland/TD9/', BACKUP = `${DIR}BACKUP1.TD9`, KEPT = 12 + 128; // the first 128 bytes stay the unit's own
const same = (a, b, what, from = 0) => { assert.equal(a.length, b.length, what); const i = a.findIndex((x, k) => k >= from && x !== b[k]); assert.equal(i, -1, `${what}: byte ${i.toString(16)} ${a[i]} ${b[i]}`); };
const end = (d, p, last) => { const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) return; const l = v.options; writeShown(d, p, l ? l.at(last ? -1 : 0)[0] : last ? v.max : v.min, {}); };
const memory = (u) => u.bytes(U.A.memory, U.SIZE), pads = (d) => d.slice(F.COMMON, F.KIT_SIZE);

test('a backup is loaded and kept, lowest and highest values; a damaged or shorter one is refused', { skip }, () => {
  const u = U.unit(); assert.equal(u.save(1, 'BACKUP  '), 0); const own = u.files.get(BACKUP), first = F.readFile(own).data; same(F.writeFile(M, 'backup', first), own, 'its backup, written again');
  for (const last of [0, 1]) {
    const setup = F.setupIn(first), d = F.makeKit('Test'); for (const i of upTo(100)) { setup[F.SETUP_SIZE] = i % 10; setup[F.SETUP_SIZE + 1] = i; for (const p of T.SETUP) if (!/^(input|song|n\d+\..*)$/.test(p.key) && (!i || /^(song|trig)\./.test(p.key))) end(setup, p, last); }
    for (const p of T.SETUP) if (/^n\d+\./.test(p.key)) end(setup, p, last); for (const p of T.KIT) if (!/^pad/.test(p.key)) end(d, p, last); for (const k of upTo(F.PADS)) { d[F.KIT_SIZE] = k; for (const p of T.KIT) if (/^pad\./.test(p.key)) end(d, p, last); }
    const x = F.withKit(F.withKit(F.withSetup(first, setup), 98, d), 0, T.demoKit(last + 1)); u.files.set(BACKUP, F.writeFile(M, 'backup', x)); assert.equal(u.load(1, 0), 0); same(memory(u), x.slice(12), `setup and kits ${last}`, 128);
  }
  const demo = T.demoMemory(); u.files.set(BACKUP, F.writeFile(M, 'backup', demo)); assert.equal(u.load(1, 0), 0); same(memory(u), demo.slice(12), 'the demo', KEPT); assert.ok(u.text('drum', 29, u.get('drum', 29)).trim().endsWith(F.NAMES[F.instOf(F.kitIn(demo, 0), 0)]));
  const good = u.files.get(BACKUP), bad = good.slice(); bad[9000] ^= 1; u.files.set(BACKUP, bad); assert.equal(u.load(1, 0), -2); u.files.set(BACKUP, good.slice(0, 70000)); assert.notEqual(u.load(1, 0), 0);
});
test('an instrument sets the same bytes as the unit', { skip }, () => {
  const u = U.unit(), at = U.A.memory + 18120, d = F.makeKit(), step = (k) => { u.set('drum', 29, k); F.setInst(d, 0, k); same(u.bytes(at, 16), d.slice(F.COMMON, F.COMMON + 16), F.NAMES[k]); };
  Object.entries({ 6: 40, 8: 22, 9: 33, 10: 2, 12: 3 }).forEach(([o, v]) => { d[F.COMMON + Number(o)] = v; }); u.poke(at, [...d.slice(F.COMMON, F.COMMON + 48)]); for (let k = 0; k < F.NAMES.length; k += 7) step(k);
  for (const g of [6, 0, 7, 2, 11, 4, 8, 6, 13, 9, 1]) { d[F.COMMON + 7] = 9; d[F.COMMON + 10] = 1; d[F.COMMON + 9] = 7; d[F.COMMON + 12] = 2; u.poke(at, [...d.slice(F.COMMON, F.COMMON + 48)]); u.set('drum', 29, F.firstOf(g)); F.setInst(d, 0, F.firstOf(g)); same(u.bytes(at, 16), d.slice(F.COMMON, F.COMMON + 16), D.GROUPS[g][0]); }
  assert.equal(pads(d).length, 960);
});
test('a pad type sets the same bytes as the unit', { skip }, () => {
  const u = U.unit(), at = U.A.memory + 732 + 44 * 3, d = F.makeSetup(), o = F.AT.trig + 44 * 3; u.poke(at, [...d.slice(o, o + 44)]);
  D.TRIG_TYPES.forEach(([name], t) => { u.set('trig', 2, t, 3); F.setTrigType(d, 3, t); same(u.bytes(at, 11), d.slice(o, o + 11), name); });
});
test('the values show as on the display', { skip }, () => {
  const u = U.unit(), d = F.makeKit(), wrong = []; let n = 0; const kitAt = U.A.memory + 10596, padAt = U.A.memory + 18120, tidy = (t) => String(t).toUpperCase().replace(/[\s+*"]/g, '').replace('CTR', 'C').replace(/^OFF$/, 'OFF');
  const IDS = { kitvolume: 5, hihatpedalvolume: 6, xstickvolume: 7, xstickthreshold: 8, ambtype: 10, ambroomsize: 11, ambwalltype: 12, ambmicposition: 13, ambroomshape: 14, amboutlevel: 15, ambeqsw: 16, amblofreq: 17, amblogain: 18, ambhifreq: 19, ambhigain: 20, 'pad.level': 25, 'pad.amb': 27, 'pad.tuning': 31, 'pad.size': 34, 'pad.decay': 35, 'pad.muffling': 36, 'pad.pan': 37, 'pad.mount': 38, 'pad.note': 39 };
  for (const g of [0, 2, 4, 6, 7, 11]) { F.setInst(d, 0, F.firstOf(g)); for (const [key, id] of Object.entries(IDS)) {
    const p0 = T.KIT.find((x) => x.key === key), p = p0.dynamic ? { ...p0, ...p0.dynamic(d) } : p0; if (p.hidden || (g && !key.startsWith('pad'))) continue; const list = p.options ? p.options.map(([v]) => v) : upTo(p.max - p.min + 1).map((i) => p.min + i);
    for (const v of list) { const e = Uint8Array.from(d); e[35] = 1; p.set(e, v);  u.poke(kitAt, [...e.slice(0, 76)]); u.poke(padAt, [...e.slice(76, 124)]); const text = tidy(u.text('drum', id, u.get('drum', id))), mine = tidy(p.options ? p.options.find(([x]) => x === v)[1] : p.format?.(v) ?? v); n++;
      if (key === 'pad.note' ? parseInt(text, 10) !== parseInt(mine, 10) && text !== mine : text !== mine) wrong.push(`${key} ${v}: ${text} / ${mine}`); }
  } }
  assert.ok(n > 1500, String(n)); assert.deepEqual(wrong.slice(0, 20), []);
});
test('a recording made here is loaded and played by the unit, and its own comes back the same', { skip }, () => {
  const u = U.unit(), path = `${DIR}SEQD004.TD9`, r = T.demoRec(1), file = F.writeFile(M, 'pattern', r); u.files.set(path, file); assert.equal(u.loadSong(4), 0); assert.equal(u.saveSong(5, 'DEMO 2  '), 0);
  same(u.files.get(`${DIR}SEQD005.TD9`), file, 'saved again by the unit');
  const hits = [], perc = []; u.b.breaks.set(0x0c0a0518, () => { hits.push([u.c.r[4], u.c.r[5]]); return u.b.ret(0); }); u.b.breaks.set(0x0c0a0594, () => { perc.push([u.c.r[4], u.c.r[5]]); return u.b.ret(0); });
  u.play(); const p = N.toModel('', r.head, r.file), notes = (part) => p.events.filter((e) => e.part === part && e.note !== undefined), trigger = (n) => N.HITS.find((h) => h[2] === n)[1];
  assert.deepEqual(hits, notes('pads').map((e) => [trigger(e.note), e.vel])); assert.deepEqual(perc, notes('perc').map((e) => [e.note, e.vel])); const bad = file.slice(); bad[80] ^= 1; u.files.set(path, bad); assert.notEqual(u.loadSong(4), 0);
});
