// The TD-30 editor against the unit's own program (tools/roland/td/td30.mjs): it loads the editor's files and keeps every value, shows the same texts, sets the same
// bytes for an instrument, an effect and a trigger type, and takes the patterns. Skipped without the firmware image; what the unit holds is read here and never kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { _test as T } from '../js/devices/defs/roland-td30.js';
import * as F from '../js/devices/defs/roland-td30-files.js';
import * as D from '../js/devices/defs/roland-td30-data.js';
import * as P from '../js/devices/defs/roland-td30-params.js';
import { writeShown } from '../js/core/model/memmap.js';

const tool = new URL('../tools/roland/td/td30.mjs', import.meta.url);
const here = existsSync(fileURLToPath(tool)) && (process.env.TD30_IMAGE || existsSync(fileURLToPath(new URL('../re/roland/sn/img/td30.img', import.meta.url)))), skip = here ? false : 'no TD-30 firmware here';
const U = here ? await import(tool) : null, { upTo, M, PARTS } = F, MEM = 0x0d638000, KIT0 = MEM + PARTS.kit.at, TRIG0 = MEM + PARTS.trig.at;
const same = (a, b, what) => { assert.equal(a.length, b.length, what); const i = a.findIndex((x, k) => x !== b[k]); assert.equal(i, -1, `${what}: byte ${i.toString(16)} ${a[i]} ${b[i]}`); };
const file = (u, re) => [...u.files.keys()].find((k) => re.test(k));
/** Writes a parameter at one end of what it offers now. */
const end = (d, p, last) => { const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) return; const l = v.options; writeShown(d, p, l ? l.at(last ? -1 : 0)[0] : last ? v.max : v.min, {}); };
const end1 = (d, p, v) => writeShown(d, p, v, {});
const saveKit = (u) => { assert.equal(u.saveKit(0), 1); return file(u, /Kit/i); }, idsOf = (u, kind, n) => new Map(upTo(n).map((i) => [u.name(kind, i), i]).reverse());

test('kits: each effect with every control at its ends is loaded and kept', { skip }, () => {
  const u = U.unit(), path = saveKit(u), own = F.readFile(u.files.get(path)); same(F.writeFile(M, 'kit', own.data), u.files.get(path), 'the unit\'s kit file, written again'); assert.match(path, /TD30_Kit0001\.TD0$/i);
  const base = T.KIT.filter((p) => !/^p\d|^pad|^fx\.type$|^v\.|group$|inst$/.test(p.key)), pad = T.KIT.filter((p) => /^pad\.|^v\./.test(p.key) && !/group$|inst$/.test(p.key));
  for (const t of upTo(D.EFFECTS.length)) for (const last of [0, 1]) {
    const d = F.makeKit(`Test ${t}`); F.setFxType(d, t); for (const s of upTo(F.SIDES)) F.setInst(d, s, (t * 61 + s * 37) % F.INSTS.length);
    for (const p of base) end(d, p, last); for (const s of upTo(F.SIDES)) { d[F.KIT_FILE] = s; for (const p of pad) end(d, p, last); }
    u.files.set(path, F.writeFile(M, 'kit', F.bytesOf(d))); assert.equal(u.loadKit(0), 1); same(u.bytes(KIT0, F.KIT_FILE), F.bytesOf(d), `effect ${t} ${last}`);
  }
  const bad = u.files.get(path).slice(); bad[60] ^= 1; u.files.set(path, bad); assert.notEqual(u.loadKit(0), 1);
});
test('an instrument and an effect set the same bytes as the unit', { skip }, () => {
  const u = U.unit(), d = F.kitOf(u.bytes(KIT0, F.KIT_FILE)), now = () => u.bytes(KIT0, F.KIT_FILE);
  for (const k of [...upTo(F.INSTS.length).filter((i) => i % 13 === 0), ...F.GROUPS.flatMap((g) => [g.list[0], g.list.at(-1)])]) { u.set('kit', 19, k, 0, 0); F.setInst(d, 0, k); same(now(), F.bytesOf(d), `instrument ${k} ${F.INSTS[k]}`); }
  u.resetEffects(); const type = 165;
  [...upTo(21), 0, 1].forEach((shown) => { u.set('kit', type, shown, 0, 0); const t = u.c.r8(KIT0 + F.FX_TYPE); F.setFxType(d, t); same(now(), F.bytesOf(d), `effect ${t}`); });
});
test('a trigger type sets the same bytes as the unit', { skip }, () => {
  const u = U.unit(), c = u.c; u.b.limit = 4e6; const kept = Object.entries(c).filter(([k, v]) => typeof v === 'number' || typeof v === 'boolean' || k === 'r' || (ArrayBuffer.isView(v) && v.length < 200)).map(([k, v]) => [k, typeof v === 'object' ? v.slice() : v]);
  /** The unit's function sometimes waits for a display task that does not run here: another type first, then again. */
  const set = (...a) => { try { u.set(...a); return true; } catch { for (const [k, v] of kept) if (typeof v === 'object') c[k].set(v); else c[k] = v; return false; } };
  const b = F.partIn(Uint8Array.from([...new Uint8Array(PARTS.trig.at), ...u.bytes(TRIG0, PARTS.trig.size)]), 'trig', 0);
  upTo(D.TRIG_TYPES.length).forEach((t) => { let done = false; for (let k = 0; k < 6 && !done; k++) { if (k) set('trig', 0, (t + 1) % 40, 3); done = set('trig', 0, t, 3); } assert.ok(done); F.setTrigType(b, 3, t); same(u.bytes(TRIG0 + F.inputAt(3), F.INPUT), b.slice(F.inputAt(3), F.inputAt(3) + F.INPUT), D.TRIG_TYPES[t][0]); });
});
test('the values show as on the display', { skip }, () => {
  const u = U.unit(); let n = 0; const wrong = [], tidy = (t) => String(t).toUpperCase().replace(/HZ$|MIN$|[\s()+]/g, '').replace(/([A-G]#?)-1?$/, '$1-').replace(/^(CENTER|CTR)$/, 'C');
  const LISTS = [['kit', 200, D.KIT, T.KIT.filter((p) => !/^p\d/.test(p.key)), F.makeKit(), KIT0, [0, 0]], ['kit', 200, D.PAD, T.KIT.filter((p) => /^pad\./.test(p.key)), F.makeKit(), KIT0, [0, 0]], ['setup', 200, D.SETUP, T.SETUP, F.makeSetup(), MEM, []], ['perc', 20, D.PERC, P.PERC_PARAMS.slice(0, 9), F.makePerc(), MEM + PARTS.perc.at, [0, 0]], ['ptn', 60, D.PATTERN, P.PATTERN_PARAMS, F.makePattern(), MEM + PARTS.pattern.at, [100, 0]]];
  for (const [kind, count, rows, params, d, at, place] of LISTS) {
    const ids = idsOf(u, kind, count); if (kind === 'setup') for (const [k, v] of [['footswfunc', 8], ['padswfunc', 17], ['prevdynamics', 0]]) end1(d, params.find((p) => p.key === k), v); u.put(at, d.slice(0, kind === 'kit' ? F.KIT_FILE : d.length));
    for (const [name] of rows) {
      const p = params.find((x) => x.prm === name), id = ids.get(name); if (!p || id === undefined || /Tempo$|Num$|MidiDevID|PadMixer|SendLvl$|DryOff|SysProtect|^PtnPart/.test(name)) continue;
      const list = p.options ? p.options.map(([v]) => v) : upTo(p.max - p.min + 1).map((i) => p.min + i);
      for (const v of list.length > 60 ? list.filter((_, i) => i % 7 === 0) : list) {
        const e = Uint8Array.from(d); p.set ? p.set(e, v) : F.put(e, p.offset, v, p.size ?? 1); u.put(at, e.slice(0, kind === 'kit' ? F.KIT_FILE : e.length));
        let text; try { text = tidy(u.text(kind, id, u.get(kind, id, ...place), ...place).replace(/\x16\/\x15/, 'PLAY/STOP')); } catch { u.c.halted = false; break; } if (/^-+$/.test(text) || !text || (p.options && /^\d+$/.test(text) && !/^\d+$/.test(p.options.find(([x]) => x === v)[1]))) continue; // no text: the display has a picture
        const mine = tidy(p.options ? p.options.find(([x]) => x === v)[1] : p.format?.(v) ?? v); n++; if (mine !== text) wrong.push(`${name} ${v}: ${mine} / ${text}`);
      }
      u.put(at, d.slice(0, kind === 'kit' ? F.KIT_FILE : d.length));
    }
  }
  if (process.env.SHOW) console.log(n, wrong.length, wrong.filter((x, i) => i % Math.ceil(wrong.length / 60) === 0).join('\n')); assert.ok(n > 1500, String(n)); assert.deepEqual(wrong.slice(0, 20), []);
});
for (const last of [0, 1]) test(`a backup is kept, ${last ? 'highest' : 'lowest'} values; the unit takes its patterns`, { skip }, () => {
  const u = U.unit(); assert.equal(u.saveBackup(0), 1); const path = file(u, /Backup/i), first = F.readFile(u.files.get(path)).data; same(F.writeFile(M, 'backup', first, F.readFile(u.files.get(path)).name), u.files.get(path), 'its backup, written again');
  const setup = F.setupIn(first), perc = F.makePerc('Set'), trig = F.makeTrig('Bank'), chain = F.makeChain('Chain'), head = F.makePattern('Ptn');
  for (const p of T.SETUP) end(setup, p, last); for (const p of P.PERC_PARAMS) end(perc, p, last); for (const p of P.CHAIN_PARAMS) end(chain, p, last); for (const p of P.PATTERN_PARAMS) if (!/length|timesig/.test(p.key)) end(head, p, last);
  for (const i of upTo(F.PADS.length)) { trig[F.TRIG - 1] = i; for (const p of T.TRIG) if (p.key !== 'input' && !(p.key === 'trig.type' && i !== 2)) end(trig, p, last); }
  let x = F.withSetup(first, setup); for (const [k, d] of [['perc', perc], ['trig', trig], ['chain', chain]]) x = F.withPart(x, k, 1, d);
  const demo = T.demoPattern(last); x = F.withPatterns(x, [[4, demo], [5, { head, file: demo.file }]]);
  u.files.set(path, F.writeFile(M, 'backup', x)); assert.equal(u.loadBackup(0), 1); const got = u.bytes(MEM, F.MEMORY); same(F.bytesOf(F.setupIn(got)), F.bytesOf(setup), 'setup');
  for (const [k, d] of [['perc', perc], ['trig', trig], ['chain', chain]]) same(F.bytesOf(F.partIn(got, k, 1)), F.bytesOf(d), k);
  // the unit writes a pattern of the editor into a file, and reads one of the editor's files into another place
  assert.equal(u.savePattern(0, 4), 1); const pt = file(u, /Pattern/i), f = F.readFile(u.files.get(pt)); assert.match(pt, /TD30_Pattern0001\.TD0$/i); const want = Uint8Array.from(demo.head); F.put(want, 0x2c, 105, 2); const mine = F.patternOf(f.data); assert.deepEqual(mine.file, demo.file); same(mine.head.slice(0, 0x20), want.slice(0, 0x20), 'settings');
  same(F.writeFile(M, 'pattern', f.data), u.files.get(pt), 'the pattern file');
  u.files.set(pt, F.writeFile(M, 'pattern', F.patternBytes(T.demoPattern(2)))); assert.equal(u.loadPattern(0, 60), 1); const back = F.patternIn(u.bytes(MEM, F.MEMORY), 60); assert.deepEqual(back.file, T.demoPattern(2).file); assert.equal(F.nameOf(back.head), 'Demo 3');
});
