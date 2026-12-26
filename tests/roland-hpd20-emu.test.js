// The HPD-20 editor against the unit's own program (tools/roland/td/hpd20.mjs): it loads the editor's files and keeps every value, shows the same texts, and makes
// the same table of user instruments from a WAV file. Skipped without the firmware image; what the unit holds is read here and never kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { _test as T } from '../js/devices/defs/roland-hpd20.js';
import * as F from '../js/devices/defs/roland-hpd20-files.js';
import * as D from '../js/devices/defs/roland-hpd20-data.js';
import { writeShown } from '../js/core/model/memmap.js';
import { wavBytes } from '../js/core/sample/file.js';

const tool = new URL('../tools/roland/td/hpd20.mjs', import.meta.url);
const here = existsSync(fileURLToPath(tool)) && (process.env.HPD20_IMAGE || existsSync(fileURLToPath(new URL('../re/roland/sn/img/hpd20.img', import.meta.url)))), skip = here ? false : 'no HPD-20 firmware here';
const U = here ? await import(tool) : null, { upTo, M } = F;
const same = (a, b, what) => { assert.equal(a.length, b.length, what); const i = a.findIndex((x, k) => x !== b[k]); assert.equal(i, -1, `${what}: byte ${i.toString(16)} ${a[i]} ${b[i]}`); };
const file = (u, re) => [...u.files.keys()].find((k) => re.test(k));
/** Writes a parameter at one end of what it offers now. */
const end = (d, p, last) => { const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) return; const l = v.options; writeShown(d, p, l ? l.at(last ? -1 : 0)[0] : last ? v.max : v.min, {}); };

test('kits: each effect with every control at its ends is loaded and kept', { skip }, () => {
  const u = U.unit(); u.saveKit(0); const path = file(u, /KIT/), own = F.readFile(u.files.get(path)); same(F.writeFile(M, 'kit', own.data), u.files.get(path), 'the unit\'s kit file, written again');
  for (const t of upTo(26)) for (const last of [0, 1]) {
    const d = F.makeKit(); F.setKitName(d, `Test ${t}`);
    for (const e of upTo(3)) { d[F.KIT_FILE + 1] = e; F.setFxType(d, e, (t + e) % 26); for (const p of T.KIT) if (p.key !== 'fx.type' && p.key !== 'fx') { if (/^pad/.test(p.key)) continue; if (!/inst$|group$/.test(p.key) || t < 2) end(d, p, last); } }
    for (const k of upTo(17)) { d[F.KIT_FILE] = k; for (const p of T.KIT) if (/^pad\./.test(p.key) && !/inst$|group$/.test(p.key)) end(d, p, last); }
    u.files.set(path, F.writeFile(M, 'kit', F.bytesOf(d))); assert.equal(u.loadKit(0), 1); same(F.bytesOf(F.kitIn({ memory: u.mem() }, 0)), F.bytesOf(d), `effect ${t} ${last}`);
  }
  const bad = u.files.get(path).slice(); bad[60] ^= 1; u.files.set(path, bad); assert.equal(u.loadKit(0), 0);
});
test('the trigger values show as on the display', { skip }, () => {
  const u = U.unit(), names = [4, 5, 6, 7, 8, 9, 10, 12, 13, 15, 16], at = F.INPUTS_AT + F.INPUT * F.INPUTS[F.EXT_INPUT][1]; let n = 0;
  u.put(at, [12]);
  D.TRIG.forEach(([name, off, , min, max], k) => { if (/Pressure|Pedal/.test(name)) return; const p = T.SETUP.find((x) => x.key === `trig.${name.toLowerCase()}`), d = F.makeSetup(); d[F.SETUP_FILE] = F.EXT_INPUT;
    for (let raw = min; raw <= max; raw++) { d[at + off] = raw; u.put(at + off, [raw]); const v = p.get(d), mine = p.options ? p.options.find(([x]) => x === v)?.[1] : p.format?.(v) ?? String(v), text = u.text('trig', names[k], u.get('trig', names[k], 14), 14).trim(); if (/^-+$/.test(text)) continue; n++; assert.equal(mine, text, `${name} ${raw}`); } });
  assert.ok(n > 200, String(n));
});
for (const last of [0, 1]) test(`a setup in a backup is kept, ${last ? 'highest' : 'lowest'} values`, { skip }, () => { // a unit for each: the display task that takes the news of a second backup does not run here
  const u = U.unit(); u.saveBackup(0); const path = file(u, /BKUP/), first = F.readFile(u.files.get(path)).data, d = Uint8Array.from(F.setupIn(first)); same(F.writeFile(M, 'backup', first), u.files.get(path), 'its backup, written again');
  for (const i of upTo(100)) { d[F.SETUP_FILE] = i % 15; d[F.SETUP_FILE + 1] = i % 15; d[F.SETUP_FILE + 2] = i; for (const p of T.SETUP) { if (/^(input|chain|song)$/.test(p.key) || (i && !/^(trig|pads|step|song)/.test(p.key))) continue; if (p.key.startsWith('step') && !last && i > 14) continue; end(d, p, last); } }
  u.files.set(path, F.writeFile(M, 'backup', F.withSetup(first, d))); assert.equal(u.loadBackup(0), 1); same(F.bytesOf(F.setupIn({ memory: u.mem() })), F.bytesOf(d), 'setup');
});
test('user instruments: the same table and sound as the unit\'s own import; both flash chips', { skip }, () => {
  const u = U.unit(), one = [Int16Array.from({ length: 1000 }, (_, i) => i - 500)], two = [Int16Array.from({ length: 70000 }, (_, i) => (i * 7) & 0x3fff), Int16Array.from({ length: 70000 }, (_, i) => -(i & 0xfff))];
  const wav = (ch) => wavBytes({ channels: ch.map((c) => Float32Array.from(c, (v) => v / 32768)), rate: 44100, bits: 16 }); same(F.emptyWaves().table, u.waves(), 'no user instruments');
  assert.equal(u.importWave(3, wav(one), '\\One.wav', 0), 0); assert.equal(u.importWave(7, wav(two), '\\Two.wav', 1), 0);
  const w = F.addWave(F.addWave(F.emptyWaves(), 3, { name: 'One', channels: one }), 7, { name: 'Two', channels: two, loop: true }); same(w.table, u.waves(), 'the table'); u.saveBackup(0, true);
  const path = file(u, /BKUP/), back = F.readFile(u.files.get(path)).data; same(F.writeFile(M, 'backup', { ...back, waves: w }), u.files.get(path), 'the backup'); assert.deepEqual(F.soundOf(back.waves, 7), two);
  let z = F.emptyWaves(); for (const b of upTo(256)) z.table[2 * b + 1] = 9 + 0 * (z.table[2 * b] = 0); z = F.addWave(z, 8, { name: 'High', channels: one }); for (const b of upTo(256)) z.table[2 * b] = z.table[2 * b + 1] = 255; assert.ok(z.blocks.has(256));
  const v = U.unit(), f = F.writeFile(M, 'backup', { ...back, waves: z }); v.files.set(path, f); assert.equal(v.loadBackup(0), 1); v.saveBackup(0, true); same(v.files.get(path), f, 'the second chip');
});
test('program changes select the kits: bank select MSB 1 for kits 129 to 200', { skip }, () => {
  const u = U.unit(), c = u.c, BANK = 0x0fff0000, call = (f, ...a) => (u.call ? u.call(f, a) : u.b.call(f, ...a)); let kit = null; u.b.breaks.set(0x0c1443d4, () => { kit = c.r[6] | 0; return u.b.ret(0); }); // the function that takes a new kit
  c.w8(0x0c9a3eaf, 1); c.w8(0x0c9a3a6c + 1088, 9); // Program Change Rx on, channel 10
  for (const [bank, program, want] of [[0, 5, 5], [0, 127, 127], [1, 0, 128], [1, 71, 199], [1, 1, 129], [1, 100, 199], [2, 3, null]]) { kit = null; c.w8(BANK, bank); c.w8(BANK + 1, 0); call(0x0c1503b0, call(0x0c150ba8), program, BANK); assert.equal(kit, want, `${bank} ${program}`); }
});
