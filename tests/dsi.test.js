// Dave Smith Instruments Mopho, Tetra and Prophet '08 (js/devices/defs/dsi-*.js): the packed MS bit format, the
// program / combo / global messages, each model's byte -> NRPN map, the layers and combo parts, the translators;
// and, when the Tetra OS is in re/, the editors held to its tables (tools/sequential/check_dsi_tables.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

import { packMS, unpackMS, packedLength, nrpn } from '../js/devices/defs/dsi-common.js';
import mopho, * as M from '../js/devices/defs/dsi-mopho.js';
import tetra, * as T from '../js/devices/defs/dsi-tetra.js';
import p08, * as P from '../js/devices/defs/dsi-prophet08.js';
import { checkDsiTables, DEFAULT_OS } from '../tools/sequential/check_dsi_tables.mjs';

const objOf = (def, key) => def.objects.find((o) => o.key === key);

test('DSI packed MS bit: 7 bytes in 8, bit k of the first = bit 7 of byte k; the manuals\' sizes', () => {
  assert.deepEqual(packMS([0x80, 1, 0xff, 3, 4, 5, 0x86, 7]), [0x45, 0, 1, 0x7f, 3, 4, 5, 6, 0, 7]);
  for (const [n, len] of [[256, 293], [384, 439], [1024, 1171]]) {
    const d = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff);
    const p = packMS(d);
    assert.equal(p.length, len); assert.equal(packedLength(n), len);
    assert.ok(p.every((b) => b < 0x80));
    assert.deepEqual(unpackMS(p, n), d);
  }
  assert.deepEqual(nrpn(2, 384 + 6, 1), [[0xb2, 0x63, 3], [0xb2, 0x62, 6], [0xb2, 0x06, 0], [0xb2, 0x26, 1]]);
});

test('each program: every byte and NRPN owned once; names at 184; the edit buffer and stored program messages', () => {
  for (const [def, mod, size, msg] of [[mopho, M, 256, 300], [tetra, T, 384, 446], [p08, P, 384, 446]]) {
    const o = objOf(def, 'program');
    const bytes = new Set(), nrpns = new Set();
    for (const p of o.params) {
      assert.ok(!bytes.has(p.offset), `${p.key} byte ${p.offset}`); bytes.add(p.offset);
      if (p.nrpn != null) { assert.ok(!nrpns.has(p.nrpn), `${p.key} NRPN ${p.nrpn}`); nrpns.add(p.nrpn); }
      assert.ok(p.offset < size && !(p.offset >= 184 && p.offset < 200), p.key);
      assert.ok(p.options || p.max != null, p.key);
    }
    const d = o.init();
    mod.setName(d, 'Test Name 123');
    const f = mod.programFrame(d, 1, 99);
    assert.equal(f.length, msg, 'the manuals\' whole-message size');
    const r = mod.decodeProgram(f);
    assert.equal(r.bank, 1); assert.equal(r.prog, 99); assert.deepEqual(r.data, d);
    assert.equal(mod.nameOf(r.data), 'Test Name 123');
    assert.deepEqual(mod.decodeProgram(mod.editFrame(d)).data, d);
    assert.equal(mod.requestProgram(2, 5).length, 7);
    assert.ok(def.recognise(f) && def.recognise(mod.editFrame(d)));
  }
});

test('Mopho: the manual\'s byte map (Sub Osc beside each oscillator, Key Assign at NRPN 96), 1.4\'s arpeggiator and slew', () => {
  const k = (key) => M.PARAMS.find((p) => p.key === key);
  assert.deepEqual([k('sub1').offset, k('sub1').nrpn, k('osc2Freq').offset, k('osc2Freq').nrpn], [5, 114, 6, 5]);
  assert.deepEqual([k('keyMode').offset, k('keyMode').nrpn, k('extIn').offset, k('extIn').nrpn], [16, 96, 19, 116]);
  assert.equal(k('arpMode').options.length, 15);
  assert.deepEqual(k('seq2Dest').options.at(-1), [47, 'Seq 1 Slew']);
  assert.deepEqual(k('seq4Dest').options.at(-1), [47, 'Seq 3 Slew']);
  assert.equal(k('seq3Dest').options.length, 47);
  assert.equal(k('seq1s1').options.at(-1)[1], 'Rest');
  assert.equal(k('seq2s1').options.at(-1)[1], 'Reset');
  // the globals reply: 20 nibbles, low first
  const sim = mopho.simulate();
  sim.state.globals[2] = 0x1a;
  const [g] = sim.handle(M.requestGlobals());
  assert.equal(g.length, 25);
  assert.equal(M.decodeGlobals(g)[2], 0x1a);
});

test('Tetra: layer B at +200 (bytes and NRPNs), the A-only bytes, the OS\'s 95 / 96 and its ranges', () => {
  const k = (key) => T.PARAMS.find((p) => p.key === key);
  assert.deepEqual([k('unisonMode').offset, k('unisonMode').nrpn, k('keyMode').offset, k('keyMode').nrpn], [93, 95, 94, 96]);
  assert.deepEqual([k('cutoffB').offset, k('cutoffB').nrpn], [220, 215]);
  assert.deepEqual([k('seq4s16B').offset, k('seq4s16B').nrpn], [383, 383]);
  for (const key of ['split', 'kbdMode', 'assign1', 'editorByte']) assert.equal(k(`${key}B`), undefined, key);
  assert.equal(k('split').options.length, 121);
  assert.deepEqual(k('seq2Dest').options.at(-1), [48, 'Seq 1 Slew']);
  assert.equal(k('lfo1Dest').options.length, 48);
});

test('Tetra combo: four parts of 256 bytes, NRPN 512 + 256 part + n; the combo and part names; 1177-byte messages', () => {
  const o = objOf(tetra, 'combo');
  const k = (key) => o.params.find((p) => p.key === key);
  assert.deepEqual([k('cutoffP1').offset, k('cutoffP1').nrpn], [20, 527]);
  assert.deepEqual([k('cutoffP4').offset, k('cutoffP4').nrpn], [788, 1295]);
  assert.deepEqual([k('assign1P1').nrpn, k('assign1P2')], [617, undefined]);
  assert.equal(k('unisonModeP1').nrpn, null, 'the combo ignores Unison Mode as an NRPN');
  for (const key of ['arpModeP2', 'arpP3', 'unisonP4', 'splitP1', 'kbdModeP1']) assert.equal(k(key), undefined, key);
  const d = o.nameField[0].set(T.initCombo(), 'My Combo');
  const d2 = o.nameField[2].set(d, 'Bass part');
  assert.equal(T.comboNameOf(d2), 'My Combo');
  assert.equal(T.partNameOf(d2, 2), 'Bass part');
  assert.equal(T.partNameOf(d2, 1), 'Part 2');
  const f = T.comboFrame(d2, 7);
  assert.equal(f.length, 1177);
  assert.deepEqual(T.decodeCombo(f), { combo: 7, data: d2 });
  assert.equal(T.comboEditFrame(d2).length, 1176);
  const sim = tetra.simulate();
  assert.deepEqual(T.decodeCombo(sim.handle(T.requestComboEdit())[0]).data, sim.state.comboEdit);
  assert.equal(o.nameField[0].send(d, { channel: 0 })[0][2], 696 >> 7);
});

test('Tetra: the editor byte drawn on the Program page and on Part 1 of the Combo page, typed as a number (row 75)', () => {
  for (const [o, key, nrpnNo] of [[objOf(tetra, 'program'), 'editorByte', 117], [objOf(tetra, 'combo'), 'editorByteP1', 629]]) {
    const p = o.params.find((q) => q.key === key);
    assert.deepEqual([p.group, p.offset, p.nrpn, p.min, p.max], ['Program', 117, nrpnNo, 0, 127], key);
    assert.ok(o.layout.some((l) => l.group === 'Program'), `${o.key}: the layout lists its card`);
    assert.ok(!p.hidden && !p.control && p.input === 'number', `${key}: a typed number`);
  }
  // in a combo the Program card holds part 1's editor byte only (no split point or keyboard mode in a combo)
  assert.deepEqual(objOf(tetra, 'combo').params.filter((q) => q.group === 'Program').map((q) => q.key), ['editorByteP1']);
});

test('Tetra globals: the OS\'s 20 in its order, 40 nibbles; Parameter Receive and Mode Lock', () => {
  assert.deepEqual(T.GLOBALS.map((p) => p.key).slice(0, 4), ['transpose', 'fine', 'channel', 'clock']);
  assert.equal(T.GLOBALS.length, 20);
  assert.equal(T.GLOBALS.find((p) => p.key === 'modeLock').readOnly, true);
  const sim = tetra.simulate();
  const [g] = sim.handle(T.requestGlobals());
  assert.equal(g.length, 4 + 40 + 1);
  assert.equal(T.decodeGlobals(g)[15], 14, 'balance 0 = 14');
});

test('Prophet \'08: byte = NRPN, 95 Unison Mode and 96 Key Mode (the Tetra\'s reading), the Special Edition\'s ID', () => {
  const k = (key) => P.PARAMS.find((p) => p.key === key);
  assert.deepEqual([k('unisonMode').offset, k('keyMode').offset, k('spread').offset, k('volume').offset], [95, 96, 28, 29]);
  assert.deepEqual([k('osc2FreqB').offset, k('osc2FreqB').nrpn], [205, 205]);
  assert.equal(k('splitB'), undefined);
  const se = [...P.editFrame(P.initProgram())]; se[2] = 0x24;
  assert.ok(p08.recognise(se), 'the Special Edition (24)');
  const prog = objOf(p08, 'global').params.find((p) => p.key === 'program');
  assert.ok(prog.options && prog.dynamic, 'the current program is a program list');
});

test('DSI translators: the whole program in the same family; a voice through the common model', () => {
  for (const def of [mopho, tetra, p08]) {
    for (const o of def.objects.filter((x) => x.toCommon)) {
      const d = o.init();
      const c = o.toCommon(d);
      assert.ok(c.name && c.osc.length >= 1, `${o.key}: ${c.name}`);
      assert.deepEqual(o.fromCommon(c, new Uint8Array(o.size)).data, d, `${o.key} round trip`);
      const r = o.fromCommon({ ...c, extra: undefined }, o.init());
      assert.ok(r.report.mapped.includes('cutoff'), o.key);
    }
  }
});

test('Tetra takes Mopho and Prophet \'08 programs as its OS does, and keeps the Slew destination', () => {
  const prog = objOf(tetra, 'program');
  const get = (d, k) => T.PARAMS.find((p) => p.key === k).get(d);
  const fill = (def) => { const o = def.objects[0], d = o.init(); o.params.forEach((p, i) => { const v = p.options ? p.options.map(([x]) => x) : [p.min ?? 0, p.max]; p.set(d, v[i % v.length]); }); return d; };
  for (const [def, U] of [[mopho, M], [p08, P]]) {
    const s = fill(def);
    U.setName(s, 'From another');
    const { data: d, report } = prog.fromCommon(def.objects[0].toCommon(s), prog.init());
    assert.equal(T.nameOf(d), 'From another');
    assert.deepEqual(report.mapped, ['the whole program']);
    assert.deepEqual(prog.fromSyx([U.editFrame(s)]), d);
    const fixed = def === mopho ? ['extIn', 'mod1Src', 'mod2Src', 'mod3Src', 'mod4Src', 'seqTrigger', 'pushMode', 'assign1', 'assign2', 'assign3', 'assign4'] : [];
    for (const p of def.objects[0].params) if (!fixed.includes(p.key)) assert.equal(get(d, p.key), p.get(s), p.key);
  }
  // Mopho: the audio input level is the feedback volume; a value the Tetra does not have is 0; the knobs keep their parameter
  const m = M.initProgram(), set = (k, v) => M.PARAMS.find((p) => p.key === k).set(m, v), byte = (mod, k) => mod.PARAMS.find((p) => p.key === k).offset;
  set('extIn', 70); set('mod1Src', 22); set('assign1', byte(M, 'env3Att')); set('cutoff', 88);
  const d = T.mophoToTetra(m);
  assert.deepEqual(['fbVol', 'mod1Src', 'assign1', 'cutoff', 'cutoffB', 'unison'].map((k) => get(d, k)), [70, 0, byte(T, 'env3Att'), 88, 88, 0]);
  const q = T.p08ToTetra(P.initProgram());
  assert.deepEqual(['sub1', 'fbVol', 'pushNote', 'assign1', 'assign4'].map((k) => get(q, k)), [0, 0, 60, 5, 23]);
  // Slew is 47 on the Mopho, 44 on the Prophet '08, 48 here (the OS copies the number); the other tracks have none
  set('seq2Dest', 47); set('seq4Dest', 47); set('seq1Dest', 46);
  assert.deepEqual(['seq1Dest', 'seq2Dest', 'seq4Dest', 'seq2DestB', 'seq4DestB'].map((k) => get(T.mophoToTetra(m), k)), [46, 48, 48, 48, 48]);
  const s = P.initProgram(), setP = (k, v) => P.PARAMS.find((p) => p.key === k).set(s, v);
  setP('seq2Dest', 44); setP('seq4DestB', 44); setP('seq4Dest', 43);
  assert.deepEqual(['seq2Dest', 'seq4Dest', 'seq2DestB', 'seq4DestB'].map((k) => get(T.p08ToTetra(s), k)), [48, 43, get(q, 'seq2DestB'), 48]);
});

test('DSI voices and the Prophet Rev2 give a sound the same pitch in the common model', async () => {
  const rev2 = (await import('../js/devices/defs/dsi-rev2.js')).default.objects[0];
  const o = p08.objects[0], c = o.toCommon(o.init());
  assert.deepEqual(c.osc.map((x) => x.coarse), [0, 0]);
  assert.deepEqual(rev2.fromCommon({ ...c, extra: undefined }, rev2.init()).data.slice(0, 2), Uint8Array.of(24, 24));
});

test('DSI editors against the Tetra Main OS 1.5 tables (when re/ has it)', { skip: !fs.existsSync(DEFAULT_OS) && 'no Tetra OS in re/' }, async () => {
  const { ok, res } = await checkDsiTables(fs.readFileSync(DEFAULT_OS));
  assert.ok(ok, res.fails.join('\n'));
  assert.equal(res.mopho.checkedBytes, M.PARAMS.length);
});

const hasUnicorn = (() => { try { return execSync('python -I -c "import unicorn"', { stdio: 'ignore' }), true; } catch { return false; } })();
test('Tetra Main OS 1.5 run on the editor\'s messages (when re/ has it and unicorn is installed)', { skip: (!fs.existsSync(DEFAULT_OS) || !hasUnicorn) && 'no Tetra OS or unicorn', timeout: 600000 }, () => {
  const out = execSync('node tools/sequential/check_tetra.mjs', { encoding: 'utf8', timeout: 600000 });
  assert.match(out, /all checks pass/);
});
