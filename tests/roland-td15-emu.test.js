// The TD-15 and TD-11 editors against the units' own program (tools/roland/td/td15.mjs): it loads the editor's files and keeps every value, and its own files open
// here. Skipped without the firmware image; what the unit holds is read here and never kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { _test as T15 } from '../js/devices/defs/roland-td15.js';
import { _test as T11 } from '../js/devices/defs/roland-td11.js';
import * as F from '../js/devices/defs/roland-td15-files.js';
import { writeShown } from '../js/core/model/memmap.js';

const tool = new URL('../tools/roland/td/td15.mjs', import.meta.url);
const here = existsSync(fileURLToPath(tool)) && (process.env.TD15_IMAGE || existsSync(fileURLToPath(new URL('../re/roland/sn/img/td15.img', import.meta.url)))), skip = here ? false : 'no TD-15 firmware here';
const M = here ? await import(tool) : null, { upTo } = F, same = (a, b, what) => { const i = a.findIndex((x, k) => x !== b[k]); assert.equal(i, -1, `${what}: byte ${i.toString(16)} ${a[i]} ${b[i]}`); };

for (const T of [T15, T11]) {
  const id = T.m.id.slice(7);
  test(`${T.m.name}: kits and backups go both ways`, { skip }, () => {
    const u = M.unit(id), path = [...(u.saveKit(0), u.saveBackup(0), u.files.keys())], [kitPath] = path.filter((p) => /KIT/.test(p)), [backPath] = path.filter((p) => /BKUP/.test(p));
    const own = F.ownFile(u.files.get(kitPath), T.m); same(F.writeFile(T.m, 'kit', own.data), u.files.get(kitPath), 'the unit\'s kit file, written again');
    const back = F.ownFile(u.files.get(backPath), T.m); same(F.writeFile(T.m, 'backup', back.data), u.files.get(backPath), 'its backup, written again'); same(F.bytesOf(F.kitIn(back.data, 0)), own.data, 'kit 1 of the backup');
    // each effect with each control at its ends: the unit loads the kit and keeps all of it
    for (const t of upTo(11)) for (const end of [0, 1]) {
      const d = F.setFxType(F.makeKit(T.m, `Test ${t}`), t);
      for (const p of T.KIT) { if (/^pad|group$|^fx\.type$/.test(p.key) || p.dynamic?.(d, {})?.hidden) continue; const l = p.key.endsWith('inst') ? p.options : p.dynamic?.(d, {})?.options ?? p.options; writeShown(d, p, l ? l.at(end ? -1 : 0)[0] : end ? p.max : p.min, {}); }
      u.files.set(kitPath, F.writeFile(T.m, 'kit', F.bytesOf(d))); assert.equal(u.loadKit(0) | 0, 1); const mem = u.mem(); same(F.bytesOf(F.kitIn(mem, 0)), F.bytesOf(d), `effect ${t} ${end}`);
    }
    const bad = u.files.get(kitPath).slice(); bad[60] ^= 1; u.files.set(kitPath, bad); assert.equal(u.loadKit(0) | 0, 0);
  });
  test(`${T.m.name}: the trigger values show as on the display`, { skip }, () => {
    const u = M.unit(id), { A } = M, at = 0x140, c = u.c;
    for (const [key, n, off] of [['trig.scantime', 6, 4], ['trig.xtalkcancel', 9, 7], ['trig.curve', 5, 3], ['trig.rimgain', 11, 9]]) { const p = T.SETUP.find((x) => x.key === key), d = F.makeSetup();
      for (const raw of upTo(key === 'trig.curve' ? 8 : 41)) { d[at + off] = raw; c.w8(A.mem + at + 0x30 + off, raw); const shown = p.get(d), text = u.text(A.trigText, n, u.b.call(A.trigGet, 0, n, 1) | 0, 1).trim(); const mine = p.options ? p.options.find(([v]) => v === shown)[1] : p.format?.(shown) ?? String(shown); if (/^-+$/.test(text)) continue; assert.equal(mine, text, `${key} ${raw}`); } }
  });
  test(`${T.m.name}: a setup in a backup is kept`, { skip }, () => {
    for (const end of [0, 1]) { // a unit for each: the display task that takes the news of a second backup does not run here
      const u = M.unit(id); u.saveBackup(0); const [path] = [...u.files.keys()].filter((p) => /BKUP/.test(p)), first = F.ownFile(u.files.get(path), T.m).data, keep = F.setupIn(first);
      const d = Uint8Array.from(keep);
      for (const i of upTo(100)) { d[F.SETUP_FILE] = i % 10; d[F.SETUP_FILE + 1] = i; for (const p of T.SETUP) { if (p.key === 'input' || p.key === 'song') continue; if (i && !p.key.startsWith('trig.') && !p.key.startsWith('song.')) continue; const l = p.options?.filter(([v]) => p.key !== 'trig.type' || v < 26); writeShown(d, p, l ? l.at(end ? -1 : 0)[0] : end ? p.max : p.min, {}); } }
      u.files.set(path, F.writeFile(T.m, 'backup', F.withSetup(first, d))); assert.equal(u.loadBackup(0) | 0, 1); same(F.bytesOf(F.setupIn(u.mem())), F.bytesOf(d), `setup ${end}`);
    }
  });
}
