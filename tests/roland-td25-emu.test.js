// The TD-25 editor against the unit's own program (tools/roland/td/td25.mjs): it loads the editor's files and keeps every value, shows the same texts, and sets the same bytes for
// a sound, a tuning, an instrument, a reverb, an effect and a trigger type. Skipped without the firmware image; what the unit holds is read here and never kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { _test as T } from '../js/devices/defs/roland-td25.js';
import * as F from '../js/devices/defs/roland-td25-files.js';
import * as D from '../js/devices/defs/roland-td25-data.js';
import { writeShown } from '../js/core/model/memmap.js';

const tool = new URL('../tools/roland/td/td25.mjs', import.meta.url);
const here = existsSync(fileURLToPath(tool)) && (process.env.TD25_IMAGE || existsSync(fileURLToPath(new URL('../re/roland/sn/img/td25.img', import.meta.url)))), skip = here ? false : 'no TD-25 firmware here';
const U = here ? await import(tool) : null, { upTo, M, PARTS } = F, MEM = 0x0f638000, KIT0 = MEM + PARTS.kit.at, TRIG0 = MEM + PARTS.trig.at;
const same = (a, b, what) => { assert.equal(a.length, b.length, what); const i = a.findIndex((x, k) => x !== b[k]); assert.equal(i, -1, `${what}: byte ${i.toString(16)} ${a[i]} ${b[i]}`); };
const file = (u, re) => [...u.files.keys()].find((k) => re.test(k));
/** Writes a parameter at one end of what it offers now. */
const end = (d, p, last) => { const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) return; const l = v.options; writeShown(d, p, l ? l.at(last ? -1 : 0)[0] : last ? v.max : v.min, {}); };
const kitNow = (u) => u.bytes(KIT0, F.KIT_FILE), unit = () => { const u = U.unit(); u.b.limit = 4e6; return u; };
/** The unit's functions sometimes wait for a display task that does not run here: the processor as it was, and again. */
function patient(u) { const c = u.c, kept = Object.entries(c).filter(([k, v]) => typeof v === 'number' || typeof v === 'boolean' || k === 'r' || (ArrayBuffer.isView(v) && v.length < 200)).map(([k, v]) => [k, typeof v === 'object' ? v.slice() : v]); return (...a) => { try { u.set(...a); return true; } catch { for (const [k, v] of kept) if (typeof v === 'object') c[k].set(v); else c[k] = v; return false; } }; }

test('kits: each effect with every control at its ends is loaded and kept', { skip }, () => {
  const u = U.unit(); assert.equal(u.saveKit(0), 1); const path = file(u, /Kit/i), own = F.readFile(u.files.get(path)); same(F.writeFile(M, 'kit', own.data), u.files.get(path), 'the unit\'s kit file, written again'); assert.match(path, /TD25_Kit0001\.TD0$/i);
  const base = T.KIT.filter((p) => !/^p\d|^pad|^fx\.type$|^v\.|^reverb\.type|group$|inst$/.test(p.key)), pad = T.KIT.filter((p) => /^pad\.|^v\./.test(p.key) && !/group$|inst$|sound$/.test(p.key));
  for (const t of upTo(D.EFFECTS.length + 1)) for (const last of [0, 1]) {
    const d = F.makeKit(`Test ${t}`); F.setFxType(d, t); F.setReverb(d, t % 8); for (const s of F.ACTIVE) if (s === F.headOf(s)) F.setSound(d, s, (t * 61 + s * 37) % F.listOf(F.padOf(s)).names.length); if (last) for (const s of F.ACTIVE) F.setInst(d, s, (t * 61 + s * 37) % F.INSTS.length);
    for (const p of base) end(d, p, last); for (const s of F.ACTIVE) { d[F.KIT_FILE] = s; for (const p of pad) end(d, p, last); }
    u.files.set(path, F.writeFile(M, 'kit', F.bytesOf(d))); assert.equal(u.loadKit(0), 1); same(kitNow(u), F.bytesOf(d), `effect ${t} ${last}`);
  }
  const bad = u.files.get(path).slice(); bad[60] ^= 1; u.files.set(path, bad); assert.notEqual(u.loadKit(0), 1);
});
for (const [k, pad] of [['kick', 0], ['snare', 1], ['tom', 3], ['hihat', 6], ['cymbal', 8], ['ride', 9], ['aux', 11]]) test(`every sound of the list: ${k}, with tuning and decay`, { skip }, () => {
  const u = unit(), s = 2 * pad, set = patient(u); u.set('cur', 5, pad); const d = F.kitOf(kitNow(u)), n = F.listOf(pad).names;
  for (const i of upTo(n.length)) {
    if (F.soundOf(d, s) === i) { assert.ok(set('kit', 21, i + 1, pad, 0)); F.setSound(d, s, i + 1); }
    assert.ok(set('kit', 21, i, pad, 0), `${n[i]} is not taken`); F.setSound(d, s, i); same(kitNow(u), F.bytesOf(d), `${k} ${i} ${n[i]}`); assert.equal(u.text('kit', 21, i, pad, 0).trim(), n[i]);
    if (i % 3) continue; const v = [22, -30, 37, 5][(i / 3) % 4], sized = F.isSized(d, s);
    for (const x of [v, 0]) { u.set('kit', 22, sized ? Math.abs(v) + (x ? 0 : 1) : x, -1, -1); if (sized) F.setSize(d, s, Math.abs(v) + (x ? 0 : 1)); else F.setTuning(d, s, x); same(kitNow(u), F.bytesOf(d), `${n[i]} tuning ${x}`); }
    for (const x of [v % 31, i % 2 ? 0 : 7]) { u.set('kit', 23, x, -1, -1); F.setDecay(d, s, x); same(kitNow(u), F.bytesOf(d), `${n[i]} decay ${x}`); }
  }
});
test('instruments, reverb types and effects set the same bytes as the unit', { skip }, () => {
  const u = unit(), d = F.kitOf(kitNow(u)), set = patient(u);
  for (const k of [...upTo(F.INSTS.length).filter((i) => i % 5 === 0), ...F.GROUPS.flatMap((g) => (g.list.length ? [g.list[0], g.list.at(-1)] : []))]) { assert.ok(set('kit', 19, k, 0, 0)); F.setInst(d, 0, k); same(kitNow(u), F.bytesOf(d), `instrument ${k} ${F.INSTS[k]}`); }
  for (const v of [...upTo(8), 0]) { u.set('kit', 30, v, 0, 0); F.setReverb(d, v); same(kitNow(u), F.bytesOf(d), `reverb ${v}`); assert.equal(u.text('kit', 30, v, 0, 0).trim(), D.REVERBS[v][0]); }
  u.resetEffects(); F.setFxType(d, u.c.r8(KIT0 + F.FX_TYPE)); u.put(KIT0, F.bytesOf(d)); // the unit remembers the values of the effect it leaves
  [...upTo(22), 1, 0, 3].forEach((shown) => { u.set('kit', 163, shown, 0, 0); const t = u.c.r8(KIT0 + F.FX_TYPE); F.setFxType(d, t); same(kitNow(u), F.bytesOf(d), `effect ${t} ${shown}`); });
});
test('a trigger type sets the same bytes as the unit', { skip }, () => {
  const u = unit(), set = patient(u), b = F.partIn(Uint8Array.from([...new Uint8Array(PARTS.trig.at), ...u.bytes(TRIG0, PARTS.trig.size)]), 'trig', 0), N = D.TRIG_TYPES.length;
  for (const input of [3, 6]) upTo(N).forEach((t) => { let done = false; for (let k = 0; k < 6 && !done; k++) { if (k) set('trig', 0, (t + 1) % N, input); done = set('trig', 0, t, input); } assert.ok(done, D.TRIG_TYPES[t][0]); F.setTrigType(b, input, t); same(u.bytes(TRIG0 + F.inputAt(input), F.INPUT), b.slice(F.inputAt(input), F.inputAt(input) + F.INPUT), `${input} ${D.TRIG_TYPES[t][0]}`); });
});
test('the values show as on the display', { skip }, () => {
  const u = U.unit(); let n = 0; const wrong = [], tidy = (t) => String(t).toUpperCase().replace('\x16/\x15', 'PLAY/STOP').replace(/HZ$|MINS?$|[\s()+]/g, '').replace(/([A-G]#?)-1?$/, '$1-').replace(/^(CENTER|CTR)$/, 'C'), ids = (kind, count) => new Map(upTo(count).map((i) => [u.name(kind, i), i]).reverse());
  const LISTS = [['kit', 580, D.KIT, T.KIT.filter((p) => !/^p\d/.test(p.key)), F.makeKit(), KIT0, [0, 0]], ['kit', 580, D.PAD, T.KIT.filter((p) => /^pad\./.test(p.key)), F.makeKit(), KIT0, [0, 0]], ['setup', 130, D.SETUP, T.SETUP, F.makeSetup(), MEM, []], ['kit', 580, D.VEDIT.kick, T.KIT.filter((p) => /^v\.kick/.test(p.key)), F.makeKit(), KIT0, [0, 0]]];
  for (const [kind, count, rows, params, d, at, place] of LISTS) {
    const id = ids(kind, count), put = (e) => u.put(at, kind === 'kit' ? F.bytesOf(e) : e); if (kind === 'setup') for (const [k, v] of [['footswfunc', 8], ['padswfunc', 17], ['prevdynamics', 0], ['recbackingsw', 1]]) writeShown(d, params.find((p) => p.key === k), v, {}); put(d);
    for (const [name] of rows) {
      const p = params.find((x) => x.prm === name); if (!p || !id.has(name) || /Tempo$|Num$|MidiDevID|PadMixer|SendLvl$|DryOff|SysProtect|ClickPattern|ChangeUp|^MasterCmp(Attack|Release|Knee)/.test(name)) continue;
      const list = p.options ? p.options.map(([v]) => v) : upTo(p.max - p.min + 1).map((i) => p.min + i);
      for (const v of list.length > 60 ? list.filter((_, i) => i % 7 === 0) : list) {
        const e = Uint8Array.from(d); writeShown(e, p, v, {}); put(e);
        let text; try { text = tidy(u.text(kind, id.get(name), u.get(kind, id.get(name), ...place), ...place)); } catch { u.c.halted = false; break; } if (/^-+$/.test(text) || !text || (p.options && /^\d+$/.test(text) && !/^\d+$/.test(p.options.find(([x]) => x === v)[1]))) continue; // no text: the display has a picture
        const mine = tidy(p.options ? p.options.find(([x]) => x === v)[1] : p.format?.(v) ?? v); n++; if (mine !== text) wrong.push(`${name} ${v}: ${mine} / ${text}`);
      }
      put(d);
    }
  }
  if (process.env.SHOW) console.log(n, wrong.length, wrong.slice(0, 40).join('\n')); assert.ok(n > 900, String(n)); assert.deepEqual(wrong.slice(0, 20), []);
});
for (const last of [0, 1]) test(`a backup is kept, ${last ? 'highest' : 'lowest'} values`, { skip }, () => {
  const u = U.unit(); assert.equal(u.saveBackup(0), 1); const path = file(u, /Backup/i), f = F.readFile(u.files.get(path)), first = f.data; same(F.writeFile(M, 'backup', first, f.name), u.files.get(path), 'its backup, written again');
  const setup = F.setupIn(first), trig = F.makeTrig('Bank'); for (const p of T.SETUP) end(setup, p, last);
  for (const i of upTo(12)) { trig[F.TRIG - 1] = i; for (const p of T.TRIG) if (p.key !== 'input' && !(p.key === 'trig.type' && i !== 2)) end(trig, p, last); }
  const x = F.withKit(F.withPart(F.withSetup(first, setup), 'trig', 1, trig), 35, T.demoKit(2)); u.files.set(path, F.writeFile(M, 'backup', x)); assert.equal(u.loadBackup(0), 1);
  const got = u.bytes(MEM, F.MEMORY); same(F.setupIn(got), setup, 'setup'); same(F.bytesOf(F.partIn(got, 'trig', 1)), F.bytesOf(trig), 'trigger bank'); same(F.kitIn(got, 35), T.demoKit(2), 'kit'); same(got.slice(PARTS.perc.at, 0x69000), first.slice(PARTS.perc.at, 0x69000), 'the rest');
  // a memory of the editor's own is taken too
  const demo = T.demoMemory(); u.files.set(path, F.writeFile(M, 'backup', demo)); assert.equal(u.loadBackup(0), 1); same(u.bytes(KIT0, 3 * F.KIT_FILE), demo.slice(PARTS.kit.at, PARTS.kit.at + 3 * F.KIT_FILE), 'own memory');
});
