// The SPD-30 editor against the unit's own program (tools/roland/td/spd30.mjs): it loads the editor's files and keeps every value, shows the same texts, sets the same
// bytes for an instrument, an effect, the pedal and a trigger type, and takes the phrases. Skipped without the firmware image; what the unit holds is read here and never kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { _test as T } from '../js/devices/defs/roland-spd30.js';
import * as F from '../js/devices/defs/roland-spd30-files.js';
import * as D from '../js/devices/defs/roland-spd30-data.js';
import { writeShown } from '../js/core/model/memmap.js';

const tool = new URL('../tools/roland/td/spd30.mjs', import.meta.url);
const here = existsSync(fileURLToPath(tool)) && (process.env.SPD30_IMAGE || existsSync(fileURLToPath(new URL('../re/roland/sn/img/spd30.img', import.meta.url)))), skip = here ? false : 'no SPD-30 firmware here';
const U = here ? await import(tool) : null, { upTo, M, N } = F, KIT = 'A:/KIT.BIN', BACKUP = 'A:/BACKUP.BIN', flash = (i) => `C:\\ROLAND\\SPD30\\PHRASE\\SPD-P${String(i + 1).padStart(3, '0')}.BIN`;
const same = (a, b, what) => { assert.equal(a.length, b.length, what); const i = a.findIndex((x, k) => x !== b[k]); assert.equal(i, -1, `${what}: byte ${i.toString(16)} ${a[i]} ${b[i]}`); };
/** Writes a parameter at one end of what it offers now. */
const end = (d, p, last) => { const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) return; const l = v.options; writeShown(d, p, l ? l.at(last ? -1 : 0)[0] : last ? v.max : v.min, {}); };
const kitNow = (u) => u.bytes(U.EDIT.kit, F.KIT_SIZE);

test('kits: each effect, the three hidden ones too, with every control at its ends is loaded and kept', { skip }, () => {
  const u = U.unit(); assert.equal(u.saveKit(1), 1); const own = F.readFile(u.files.get(KIT)); same(F.writeFile(M, 'kit', own.data).slice(48, -16), u.files.get(KIT).slice(48, -16), 'its kit');
  const base = T.KIT.filter((p) => !/^p\d|^pad|^fx\.type$/.test(p.key)), pad = T.KIT.filter((p) => /^pad\./.test(p.key) && !/^pad\.(group|inst)/.test(p.key));
  for (const t of upTo(D.EFFECTS.length)) for (const last of [0, 1]) {
    const d = F.makeKit(`Test ${t}`); F.setFxType(d, t); for (const p of base) end(d, p, last);
    for (const k of upTo(F.PADS)) { d[F.KIT_SIZE] = k; for (const l of [0, 1]) { const g = (t + k + l) % (F.GROUPS.length - 1); F.setInst(d, k, l, (g << 8) | (last ? F.INSTS[g].length - 1 : 0)); } for (const p of pad) end(d, p, last); }
    u.files.set(KIT, F.writeFile(M, 'kit', F.bytesOf(d))); assert.equal(u.loadKit(3), 1, `effect ${t}`); assert.equal(u.saveKit(3), 1); same(F.readFile(u.files.get(KIT)).data, F.bytesOf(d), `effect ${t} ${last}`);
  }
  const bad = u.files.get(KIT).slice(); bad[90] ^= 1; u.files.set(KIT, bad); assert.notEqual(u.loadKit(3), 1);
});
test('an instrument group, an effect and the pedal set the same bytes as the unit; reverse is offered for the same instruments', { skip }, () => {
  const u = U.unit(), d = F.makeKit(); u.put(U.EDIT.kit, F.bytesOf(d));
  for (const [q, l, h] of [[1, 0, 2], [6, 0, 0], [6, 1, 3], [3, 0, 3]]) d[F.layerAt(q, l) + 12] = h; u.put(U.EDIT.kit, F.bytesOf(d)); u.set('kit', 7, 100, 0); u.put(U.EDIT.kit, F.bytesOf(d));
  for (const g of [3, 6, 12, 0]) { u.set('kit', 1, g, 5); F.setGroup(d, 2, 1, g); same(kitNow(u), F.bytesOf(d), `group ${g}`); }
  for (const [p, l] of [[2, 0], [10, 0], [2, 1], [11, 1], [9, 0]]) { u.set('kit', 17, 4, 2 * p + l); F.setPedal(d, p, l, 4); same(kitNow(u), F.bytesOf(d), `pedal on ${F.PLACES[p]} ${l}`); }
  [...D.FX_ORDER.keys(), 1].forEach((i) => { u.set('kit', 18, i, 0); F.setFxType(d, D.FX_ORDER[i]); same(kitNow(u), F.bytesOf(d), `effect ${i}`); });
  F.INSTS.forEach((list, g) => list.forEach((_, i) => { if (g === F.OFF || i % 7) return; u.put(U.EDIT.kit + F.layerAt(0, 0), [g, i]); assert.equal(u.closed('kit', 9, 0) === 1, !F.canReverse((g << 8) | i), `${g} ${i}`); }));
});
test('the values of a kit show as on the display', { skip }, () => {
  const u = U.unit(), d = F.makeKit(), IDS = { volume: 7, pan: 8, tuning: 2, muffling: 3, attack: 4, tone: 5, sweep: 6, hhctrl: 17, channel: 10, note: 11, gate: 12, 'pad.mute': 15, 'pad.layer': 13, 'pad.dynamics': 16, pedalcc: 23, knobch: 28 }, wrong = []; let n = 0;
  const tidy = (t) => String(t).toUpperCase().replace('*', '').replace(/\u266f/g, '#').replace(/SEC$|[\s()+\x00-\x1f]/g, '').replace(/^\d+(?=[A-G]#?-?\d$)/, '').replace(/^([A-G]#?)-1$/, '$1-').replace(/^(CENTER|CTR)$/, 'C'); d[F.KIT_SIZE] = 0; u.put(U.EDIT.kit, F.bytesOf(d));
  for (const [k, id] of Object.entries(IDS)) {
    const p = T.KIT.find((x) => x.key === `pad.${k}.0`) ?? T.KIT.find((x) => x.key === k), list = p.options ? p.options.map(([v]) => v) : upTo(p.max - p.min + 1).map((i) => p.min + i);
    for (const v of list.length > 300 ? list.filter((_, i) => i % 97 === 0) : list) { const e = Uint8Array.from(d); p.set(e, v); u.put(U.EDIT.kit, F.bytesOf(e)); const text = tidy(u.text('kit', id, u.get('kit', id, 0), 0)), mine = tidy(p.options ? p.options.find(([x]) => x === v)[1] : p.format?.(v) ?? v); if (!text) continue; n++; if (mine !== text) wrong.push(`${k} ${v}: ${mine} / ${text}`); }
  }
  if (process.env.SHOW) console.log(n, wrong.length, wrong.filter((_, i) => i % Math.ceil(wrong.length / 60 || 1) === 0).join('\n')); assert.ok(n > 900, String(n)); assert.deepEqual(wrong.slice(0, 20), []);
});
test('a trigger type sets the same bytes as the unit', { skip }, () => {
  const u = U.unit(), at = U.EDIT.kit + U.EDIT.tbk + F.inputAt(2), t = F.makeTrig(); const slot = upTo(17).find((s) => { const old = u.bytes(at + 2, 1)[0], x = u.get('trig', 4, s); u.put(at + 2, [old ^ 1]); const y = u.get('trig', 4, s); u.put(at + 2, [old]); return x !== y; }); assert.ok(slot >= 0);
  const kept = u.bytes(at, 1)[0]; for (const shown of [1, ...upTo(29)].map((i) => i + 3)) { u.set('trig', 3, shown, slot); const b = u.bytes(at, F.INPUT); t[F.inputAt(2)] = kept; F.setTrigType(t, 2, b[1]); same(b, t.slice(F.inputAt(2), F.inputAt(2) + F.INPUT), D.TRIG_TYPES[b[1] - 3][0]); }
});
for (const last of [0, 1]) test(`a backup is kept, ${last ? 'highest' : 'lowest'} values; the unit takes its phrases`, { skip }, () => {
  const u = U.unit(); u.saveBackup(); const own = u.files.get(BACKUP), first = F.readFile(own).data; same(F.writeFile(M, 'backup', first), own, 'its backup, written again');
  const setup = F.setupIn(first), trig = F.makeTrig('Bank'), chain = F.makeChain('Chain'), head = F.makePattern('Phrase'); for (const p of T.SETUP) end(setup, p, last); for (const i of upTo(F.INPUTS)) { trig[F.TRIG - 1] = i; for (const p of T.TRIG) if (p.key !== 'input') end(trig, p, last); }
  for (const p of T.CHAIN) end(chain, p, 1); for (const p of T.PHRASE) if (p.key !== 'measures') end(head, p, last);
  const long = N.toModel('', F.makePattern(), new Uint8Array(0)), full = { ...long, length: 96 * 1920, events: upTo(6000).map((i) => ({ part: N.PART_KEYS[i % 3], tick: 30 * i, note: N.HITS[i % 16][4], vel: 1 + (i % 127), gate: N.GATE })) }, file = N.toFile(full);
  const list = [[0, { head: N.fit(head, new Uint8Array(0)).head, file: N.fit(head, new Uint8Array(0)).file }], [4, T.demoPhrase(1)], [48, { head: N.toHead(F.makePattern('Long'), full, file), file }], [49, T.demoPhrase(2)]];
  let x = F.withPart(F.withPart(F.withSetup(first, setup), 'trig', 1, trig), 'chain', 7, chain); x = F.withKit(F.withPatterns(x, list), 98, T.demoKit(1)); const bytes = F.writeFile(M, 'backup', x);
  u.files.clear(); u.files.set(BACKUP, bytes); assert.equal(u.loadBackup(), 1); for (const [i, p] of list) same(u.files.get(flash(i)), F.patternBytes(p), `phrase ${i + 1} in the unit`);
  // the unit's own check of a phrase in a file (its events, and the pads they play); the path of the file is given here
  u.b.breaks.set(0x0c19722c, () => { if (u.c.r[4] !== 1) return undefined; [...`${flash(u.c.r[5] - 1)}\0`].forEach((x, i) => u.c.w8((u.c.r[6] >>> 0) + i, x.charCodeAt(0))); return u.b.ret(1); });
  const check = (i) => u.call(0x0c1973c8, i + 1); for (const [i] of list) assert.equal(check(i), 0, `phrase ${i + 1}`);
  const cut = u.files.get(flash(4)); u.files.set(flash(4), cut.slice(0, 900)); assert.equal(check(4), -2, 'a cut one is refused'); u.files.set(flash(4), cut); u.files.delete(BACKUP); u.saveBackup(); const got = F.readFile(u.files.get(BACKUP)).data;
  for (const [k, a] of Object.entries(x)) if (k === 'stp') same([...got.stp.slice(0, 5), got.stp[9]], [...a.slice(0, 5), a[9]], k); else if (k !== 'name' && k !== 'phrases') same(got[k], a, k); // (stp 5 to 8: the state of the unit, not taken from a backup)
  same(got.phrases[48], F.patternBytes(list[2][1]), 'the long phrase');
});
