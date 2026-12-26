// Roland SH-01A, TB-03, TR-09, VP-03, TR-8 and TR-08, and the backup files of the D-05: the controllers and the backup files against the units' own operating systems,
// run in tools/roland/air/bq_run.py (Unicorn). The OS's own controller tables and conversions; files made by the editor go through
// the OS's own reading and writing, and back. Skipped without the update files, the tool or Unicorn.
// The controllers of the TR-8 are not a table in its OS but code: every number and value is put through that code.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeParam, paramRange } from '../js/core/model/memmap.js';
import { valueOf } from '../js/devices/defs/roland-air-control.js';
import sh01a from '../js/devices/defs/roland-sh01a.js';
import tb03 from '../js/devices/defs/roland-tb03.js';
import tr09 from '../js/devices/defs/roland-tr09.js';
import vp03 from '../js/devices/defs/roland-vp03.js';
import tr08 from '../js/devices/defs/roland-tr08.js';
import tr8 from '../js/devices/defs/roland-tr8.js';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: d05 } = await import('../js/devices/defs/roland-d05.js');

const DIR = 'z:/firmwares/Roland/', EMU = fileURLToPath(new URL('../tools/roland/air/bq_run.py', import.meta.url)), FW = { bq3: `${DIR}SH-01A/boutique3_sys_108.zip`, bq2: `${DIR}TB-03/boutique2_sys_107.zip`, tr8: `${DIR}TR-8/tr8_sys_v161.zip` };
const here = existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0, opt = (k) => (here && existsSync(FW[k]) ? { timeout: 110000 } : { skip: 'the update file, tools/roland/air or Unicorn is not here' });
const running = new Map();
function os(k) {
  if (running.has(k)) return running.get(k);
  const proc = spawn('python', ['-I', EMU, FW[k]], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = []; let ready; const up = new Promise((r) => { ready = r; });
  createInterface({ input: proc.stdout }).on('line', (l) => { const j = JSON.parse(l); if (j.ready) ready(); else waiting.shift()(j); });
  const ask = async (q) => { await up; const a = await new Promise((r) => { waiting.push(r); proc.stdin.write(`${JSON.stringify(q)}\n`); }); assert.equal(a.error, undefined, JSON.stringify(q).slice(0, 200)); return a; };
  running.set(k, { ask, end: () => new Promise((r) => { proc.on('exit', r); proc.stdin.end(); }) }); return running.get(k);
}
after(async () => { for (const r of running.values()) await r.end(); });
const filled = (o, seed) => { const d = o.init(); o.params.forEach((p, i) => { const { min, max } = paramRange(p); if (p.key !== 'view') writeParam(d, p, seed === 'low' ? min : seed === 'high' ? max : min + (i * seed + 11) % (max - min + 1)); }); return d; };
const page = (def, key) => def.objects.find((o) => o.key === key);

/** The OS's controllers against a page: `unitOf` is the value in the unit for a value of the page. */
async function controllers(k, name, def, unitOf, own) {
  const { cc } = await os(k).ask({ cc: name }), mine = new Map(def.objects.filter((o) => o.byCc).flatMap((o) => [...o.byCc])); let n = 0;
  for (const [number, [, values]] of Object.entries(cc)) {
    const p = mine.get(Number(number)); assert.ok(p, `${name} controller ${number}`); n++;
    for (let c = 0; c < 128; c++) assert.equal(unitOf(p, valueOf(p, c)), Math.min(unitOf(p, paramRange(p).max), Math.max(unitOf(p, paramRange(p).min), values ? values[c] : c)), `${name} ${p.key} controller ${number} value ${c}`);
  }
  assert.deepEqual([...mine.keys()].filter((c) => !(c in cc)), own, 'controllers the OS takes outside its table');
  return n;
}
const wide = (v) => (v > 126 ? 255 : 2 * v);
test('SH-01A: controllers', opt('bq3'), async () => { assert.equal(await controllers('bq3', 'sh01a', sh01a, (p, v) => (p.key === 'tune' ? (v < 0 ? (v === -1 ? 127 : 2 * (v + 64)) : wide(v + 64)) : v), []), 38); });
test('TB-03: controllers', opt('bq2'), async () => { assert.equal(await controllers('bq2', 'tb03', tb03, (p, v) => (p.key === 'tuning' ? wide(v + 64) : p.max === 127 && p.key !== 'decay' ? wide(v) : v), [102]), 9); });
test('VP-03: controllers', opt('bq2'), async () => { assert.equal(await controllers('bq2', 'vp03', vp03, (p, v) => (['formant', 'tune'].includes(p.key) ? wide(v + 64) : p.options || p.max !== 127 ? v : wide(v)), [66, 14]), 26); });
test('TR-09: controllers', opt('bq2'), async () => { assert.equal(await controllers('bq2', 'tr09', tr09, (p, v) => (p.max === 100 || p.key === 'accent' ? v : wide(v)), []), 38); });
test('TR-08: controllers and notes', opt('bq3'), async () => {
  assert.equal(await controllers('bq3', 'tr08', tr08, (p, v) => (p.how === 'centre' ? (v === -1 ? 127 : wide(v + 64)) : p.max === 100 ? v : wide(v)), []), 38);
  const { sent, taken } = await os('bq3').ask({ notes: 'tr08' }), listed = tr08.midiNotes.map((t) => t.match(/\d+/g).map(Number)); assert.deepEqual(listed.flat().sort(), Object.keys(taken).map(Number).sort());
  assert.deepEqual(listed[0], Object.values(sent).slice(0, 11)); assert.deepEqual(listed[1].slice(0, 5), Object.values(sent).slice(11));
});

test('TR-08 and TR-09: the mode for a computer, message by message against the demo unit', opt('bq3'), async () => {
  const F = (n) => [0xf0, 0, 0x20, 0x7f, n, 0xf7], bend = (v) => [0xea, v & 127, v >> 7];
  const list = [F(0), bend(1000), [0x9a, 83, 127], F(1), F(3), bend(1000), F(0), bend(1000), [0x9a, 83, 0], [0x9a, 83, 126], bend(1000), [0x9a, 83, 127], bend(400), bend(937), bend(3000), [0x9a, 85, 127], bend(1000), F(0), F(2), F(0), bend(1000), F(2),
    [0xf0, 0, 0x20, 0x7f, 0xf7], [0xf0, 0, 0x20, 0x7f, 1, 0, 0xf7], [0xf0, 0, 0x21, 0x7f, 1, 0xf7], F(1), F(0), [0x9a, 83, 127], F(2), F(1), F(0), F(2)];
  for (const [k, name, def] of [['bq3', 'tr08', tr08], ['bq2', 'tr09', tr09]]) for (const playing of [0, 1]) {
    if (!existsSync(FW[k])) continue;
    const { steps } = await os(k).ask({ computer: [name, playing, list] }), sim = def.simulate({ channel: 9 }); sim.handle([playing ? 0xfa : 0xfc]);
    for (const [i, m] of list.entries()) {
      const s = steps[i], label = `${name} ${i} ${m}`;
      assert.deepEqual((sim.handle(m) ?? []).map((x) => (x.length > 2 ? x : [x[0]])), s.sent.map(([, ...b]) => b), label); assert.ok(s.sent.every(([port]) => port === 3), 'one port');
      assert.deepEqual([sim.state.computer, sim.state.sync], s.state, label);
      const tempo = s.set.find(([n]) => n === 2); if (tempo) assert.equal(sim.state.tempo, tempo[1], label); else assert.ok(m[0] !== 0xea || !s.taken, label);
    }
    assert.equal(sim.state.tempo, 30000);
  }
});

async function files(k, kindName, def, key) {
  const kind = def._test.KINDS[key], o = page(def, key), { ask } = os(k);
  for (const seed of ['low', 'high', 37, 101]) {
    const mine = kind.write(filled(o, seed)), { hex } = await ask({ load: [kindName, mine] }), { text } = await ask({ save: [kindName, hex] });
    assert.equal(text.replace(/ +$/gm, ''), mine.replace(/ +$/gm, ''), `${kindName} ${seed}: the OS writes what it read`); assert.equal(kind.write(kind.read(text)), mine, `${kindName} ${seed}: the editor reads the OS's file`);
  }
}
test('SH-01A: patch files', opt('bq3'), () => files('bq3', 'sh01a.patch', sh01a, 'patch'));
test('SH-01A: pattern files', opt('bq3'), () => files('bq3', 'sh01a.pattern', sh01a, 'pattern'));
test('TB-03: pattern files', opt('bq2'), () => files('bq2', 'tb03.pattern', tb03, 'pattern'));
test('TB-03: track files', opt('bq2'), () => files('bq2', 'tb03.track', tb03, 'track'));
test('TR-09: pattern files', opt('bq2'), () => files('bq2', 'tr09.pattern', tr09, 'pattern'));
test('TR-09: track files', opt('bq2'), () => files('bq2', 'tr09.track', tr09, 'track'));
test('TR-08: pattern files', opt('bq3'), () => files('bq3', 'tr08.pattern', tr08, 'pattern'));
test('TR-08: track files', opt('bq3'), () => files('bq3', 'tr08.track', tr08, 'track'));
test('VP-03: chord files', opt('bq2'), () => files('bq2', 'vp03.chord', vp03, 'chord'));
test('VP-03: pattern files', opt('bq2'), () => files('bq2', 'vp03.pattern', vp03, 'pattern'));
test('D-05: pattern files', opt('bq3'), async () => {
  await files('bq3', 'd05.pattern', d05, 'pattern'); const kind = d05._test.KINDS.pattern;
  for (const t of ['', 'NAME\t=  My Tune \nLENGTH\t= 99\nTEMPO\t= 99999\nSHUFFLE\t= -999\nPATCH\t= 999\nSTEP 1\t= REST=0 TIE=0 GATE=20\nSTEP 2\t= REST=1 TIE=1 GATE=200 NOTE=60:7\n', 'TEMPO\t= 1\nSHUFFLE\t= 0\nPATCH\t= 0\nSTEP 64\t= REST=0 TIE=1 GATE=0\n']) {
    const { hex } = await os('bq3').ask({ load: ['d05.pattern', t] }), { text } = await os('bq3').ask({ save: ['d05.pattern', hex] }); assert.equal(kind.write(kind.read(t)), text.replace(/ +$/gm, ''), t);
  }
});
test('D-05: patch and reverb files through its Restore and Backup', opt('bq3'), async () => {
  const { patch, reverb } = d05._test.KINDS, params = d05._test.params, hex = (b) => Buffer.from(b).toString('hex'), sent = {}, byte = (seed) => (_, i) => (i * seed + 11) & 255;
  ['low', 'high', 37, 101].forEach((seed, i) => { const d = d05._test.init(); params.forEach((p, k) => { const { min, max } = paramRange(p); writeParam(d, p, seed === 'low' ? min : seed === 'high' ? max : min + (k * seed + 11) % (max - min + 1)); }); sent[`U${2 * i + 1}/${patch.file(8 - i, i + 1)}`] = hex(patch.write(d)); });
  [3, 5].forEach((seed, i) => { sent[`U${8 - i}/${reverb.file(17 + 15 * i)}`] = hex(reverb.write(Uint8Array.from({ length: 188 }, byte(seed)))); });
  const { files: out, stored, names } = await os('bq3').ask({ d05: sent }); assert.deepEqual(out, sent, 'the OS writes what it read'); assert.equal(names.length, 640);
  assert.deepEqual(stored.sort((a, b) => a[0] - b[0] || a[1] - b[1]), [[1, 56], [1, 177], [1, 298], [1, 419], [3, 111], [3, 112]]);
  // what the unit refuses, the editor refuses
  const whole = patch.write(d05._test.init()), as = (b) => Array.from(b, (c) => String.fromCharCode(c)).join(''), bad = { short: whole.slice(0, -1), model: whole.map((v, i) => (i === 3 ? 48 : v)), kind: whole.map((v, i) => (i === 4 ? 82 : v)), part: whole.map((v, i) => (i === 19 ? 49 : v)), size: whole.map((v, i) => (i === 20 ? 0xbf : v)), longer: Uint8Array.from([...whole, 1, 2]) };
  for (const [name, b] of Object.entries(bad)) { const r = await os('bq3').ask({ d05: { 'U1/D05_PATCH_11.PRM': hex(b) } }); assert.equal(patch.is(as(b)), r.stored.length === 1, name); }
});
test('an empty file: the first values are those of the units', opt('bq3'), async () => {
  for (const [k, name, def, key] of [['bq3', 'tr08.pattern', tr08, 'pattern'], ['bq3', 'tr08.track', tr08, 'track'], ['bq2', 'tb03.pattern', tb03, 'pattern'], ['bq2', 'tb03.track', tb03, 'track'], ['bq2', 'tr09.pattern', tr09, 'pattern'], ['bq2', 'tr09.track', tr09, 'track'], ['bq2', 'vp03.pattern', vp03, 'pattern'], ...(existsSync(FW.bq3) ? [['bq3', 'sh01a.patch', sh01a, 'patch'], ['bq3', 'sh01a.pattern', sh01a, 'pattern']] : [])]) {
    const { hex } = await os(k).ask({ load: [name, ''] }), { text } = await os(k).ask({ save: [name, hex] }), kind = def._test.KINDS[key]; assert.equal(text.replace(/ +$/gm, ''), kind.write(kind.read('')), name);
  }
});
test('TR-8: every controller number and value through its receiving code', opt('tr8'), async () => {
  const { cc } = await os('tr8').ask({ cc: 'tr8' }), mine = new Map(tr8.objects.filter((o) => o.byCc).flatMap((o) => [...o.byCc]));
  assert.deepEqual(Object.keys(cc).map(Number), [...mine.keys()].sort((a, b) => a - b)); assert.equal(mine.size, 50);
  assert.equal(new Set(Object.values(cc).map(([param]) => param)).size, 50, 'each sets a parameter of its own');
  // the knobs are 0-255 in the unit; a SHUFFLE over 100 is not taken
  const unitOf = { shuffle: (v) => v + 50, ten: (v) => v, switch: (v) => v };
  for (const [number, [, values]] of Object.entries(cc)) {
    const p = mine.get(Number(number));
    for (let c = 0; c < 128; c++) assert.equal(values[c], p.how === 'shuffle' && c > 100 ? null : (unitOf[p.how] ?? ((v) => Math.floor((v * 255) / 127)))(valueOf(p, c)), `${p.key} controller ${number} value ${c}`);
  }
});
test('TR-8: kit and pattern files through its Restore and Backup', opt('tr8'), async () => {
  const [kit, pattern] = ['kit', 'pattern'].map((k) => page(tr8, k)), K = tr8._test.KINDS;
  for (const seed of ['low', 'high', 37, 101]) {
    const a = K.kit.write(filled(kit, seed)), b = K.pattern.write(filled(pattern, seed)), { files: out } = await os('tr8').ask({ tr8: [a, b] });
    assert.equal(out['TR8_KIT1.PRM'], a, `kit ${seed}`); assert.equal(out['TR8_PTN1.PRM'], b, `pattern ${seed}`); assert.deepEqual(K.kit.read(a), filled(kit, seed)); assert.deepEqual(K.pattern.read(b), filled(pattern, seed));
  }
  const { files: out } = await os('tr8').ask({ tr8: ['BD_LEV(201);\r\nBD_NUM(16);\r\n', 'SCALE(4);\r\n'] }); assert.equal(out['TR8_KIT1.PRM'], K.kit.write(K.kit.read('BD_LEV(201);'))); assert.equal(out['TR8_PTN1.PRM'], K.pattern.write(pattern.init()));
});
