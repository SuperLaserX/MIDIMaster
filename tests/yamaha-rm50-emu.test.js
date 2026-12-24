// The RM50's own program (EPROM 1.06 and 1.05, run by tools/yamaha/rm50_emu.mjs) against the editor's messages and its simulator. Skipped without the ROM.
// What the emulator cannot show: the ROM inside the CPU (sound, pauses, program change) is not known; docs/devices/yamaha-rm50.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-rm50.js';
import * as F from '../js/devices/defs/yamaha-rm50-format.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const emu = await import('../tools/yamaha/rm50_emu.mjs').catch(() => null), rom = (v) => ({ skip: !emu?.haveRom(v) && 'no RM50 EPROM here' });
const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), list = (o) => (!o ? [] : Array.isArray(o[0]) ? o : [o]), ctx = { deviceId: 0, data: {} };
const [V, K, M, S, P] = def.objects;
const START = {};
let version = '';
/** The unit after its own first start and factory set, then filled with the simulator's memories by the editor's dumps. */
function open() {
  const u = new emu.Rm50({ version }), sim = def.simulate(), ask = (kind, bank, no) => { const r = Uint8Array.from(u.midi(F.askDump(ctx, kind, bank, no))); return r.length ? F.parseDump(r) : null; };
  if (!START[version]) {
    u.boot(); u.far(0x62996); u.boot(); u.ram[0x70ff] = 1;
    for (const kind of ['voices', 'waves', 'presets', 'kits', 'multi', 'system', 'programs']) u.midi(sim.handle(Uint8Array.from(F.askDump(ctx, kind)))[0]);
    START[version] = u.save();
  } else u.load(START[version]);
  const both = (m) => { u.midi(m); sim.handle(Uint8Array.from(m)); };
  return { u, sim, ask, both };
}
/** The unit's memory of an object as the editor's bytes. */
const held = (u, kind, bank = 6, no = 0) => {
  if (kind === 'voice') { // six settings, then the voice
    const w = bank >= F.WAVE_BANK, i = F.COUNTS.slice(6, w ? 13 : bank).reduce((x, y) => x + y, 0) + (w ? 32 * (bank - F.WAVE_BANK) : 0) + no, at = w ? 0x98e2 + 66 * (32 * (bank - F.WAVE_BANK) + no) : 66 * no;
    return Uint8Array.from([...u.ram.slice(0x5740 + 6 * i, 0x5746 + 6 * i), ...(bank === 6 || w ? u.ram.slice(at, at + 66) : [])]);
  }
  const [at, n] = { kit: [0x2100 + 217 * no, 217], multi: [0x7362, 86], system: [0x70b0, 690], programs: [0x73b8, 256] }[kind];
  return u.ram.slice(at, at + n);
};

for (const [v, os] of [['', '1.06'], ['_105', '1.05']]) {
test(`${os}: the dumps it sends are the ones the editor builds, and taken back they change nothing`, rom(v), () => {
  version = v;
  const { u, sim, ask } = open();
  for (const kind of ['voices', 'waves', 'presets', 'kits', 'multi', 'system', 'programs']) {
    const m = sim.handle(Uint8Array.from(F.askDump(ctx, kind)))[0], got = u.midi(F.askDump(ctx, kind));
    assert.deepEqual(got, m, kind);
  }
  for (const [bank, no] of [[6, 127], [7, 101], [12, 50], [20, 0], [22, 31]]) assert.deepEqual(ask('voice', bank, no).data.subarray(0, 6), sim.mem.voices[bank][no].subarray(0, 6));
  assert.deepEqual(ask('voice', 21, 31).data, sim.mem.voices[21][31]);
  for (const no of [0, 63]) assert.deepEqual(u.midi(F.askDump(ctx, 'kit', 1, no)), sim.handle(Uint8Array.from(F.askDump(ctx, 'kit', 1, no)))[0]);
  for (let bank = 0; bank < 13; bank++) for (const no of [0, F.COUNTS[bank] - 1]) { if (bank === 6) continue; assert.equal(F.nameOf('voice')(ask('voice', bank, no).data), F.presetNames(bank)[no], `${bank} ${no}`); }
  for (const no of [0, 41, 63]) assert.equal(F.nameOf('kit')(ask('kit', 0, no).data), F.kitChoices(null, 0)[no][1].replace(/^\d+ /, ''));
});

test(`${os}: one voice and one kit go into the memory named`, rom(v), () => {
  version = v;
  const { u, ask } = open(), x = F.setName('voice')(F.INIT.voice(), 'Mine'), k = F.setName('kit')(F.INIT.kit(), 'My Kit');
  for (const no of [0, 127]) { u.midi(F.dumpMsg(ctx, 'voice', no, x)); assert.match(u.screen().join(' '), /received/i); assert.deepEqual(ask('voice', 6, no).data, x); }
  for (const no of [0, 63]) { u.midi(F.dumpMsg(ctx, 'kit', no, k)); assert.deepEqual(ask('kit', 1, no).data, k); }
});

test(`${os}: every setting of the editor, lowest and highest, as the unit takes it`, rom(v), () => {
  version = v;
  const { u } = open();
  const run = (o, kind, group, bank, no, d, send) => {
    for (const end of ['max', 'min', 'some']) for (const p of o.params) {
      const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
      if (v.hidden || p.readOnly || /source$/.test(p.key) || (/(bank|voice|sound)/.test(p.key) && end === 'some')) continue;
      const cards = (x) => !/bank/.test(p.key) || x < 13 || x > 19, options = v.options?.filter(([x]) => cards(x)), r = v.options ? null : paramRange(v);
      const value = options ? options[end === 'max' ? options.length - 1 : end === 'min' ? 0 : options.length >> 1][0] : end === 'some' ? (r.min + r.max) >> 1 : r[end];
      if (version && p.key === 'assign' && value === 3) continue; // poly/alt came with 1.06
      writeShown(d, p, value, ctx);
      for (const m of F.settingMsgs(ctx, p, d, group, bank, no)) send(m);
      const at = held(u, kind, bank, no);
      if (Buffer.compare(at, d)) assert.deepEqual(at, d, `${kind} ${p.key} ${end} ${value}`);
      assert.equal(readParam(at, p), value);
    }
  };
  const d = held(u, 'voice', 6, 5); run(V, 'voice', 3, 6, 5, d, (m) => u.midi(m));
  run(K, 'kit', 2, 1, 7, held(u, 'kit', 1, 7), (m) => u.midi(m));
  run(M, 'multi', 1, 0, 0, held(u, 'multi'), (m) => u.midi(m));
  run(S, 'system', 4, 0, 0, held(u, 'system'), (m) => u.midi(m));
  run(P, 'programs', 5, 0, 0, held(u, 'programs'), (m) => u.midi(m));
});

test(`${os}: the simulator takes and refuses what the unit does`, rom(v), () => {
  version = v;
  const { u, sim, both } = open();
  const values = [0, 1, 2, 3, 5, 7, 8, 11, 12, 13, 15, 16, 31, 32, 48, 49, 63, 64, 65, 72, 73, 99, 100, 120, 121, 126, 127, 128, 130, 132, 133, 136, 144, 145, 210, 211, 240, 241, 255], voices = [5 * 128 + 50, 5 * 128 + 51, 6 * 128 + 127, 12 * 128 + 50, 20 * 128 + 31, 20 * 128 + 32, 23 * 128, 23 * 128 + 99, 24 * 128], refs = { 1: [2], 2: [0, 10], 4: [0], 5: [3] };
  const check = (what, a, b) => { if (Buffer.compare(Buffer.from(a), Buffer.from(b))) assert.deepEqual(Array.from(a), Array.from(b), what); };
  const go = (kind, group, bank, no, parts, top, mine) => { for (const part of parts) for (let s = 0; s <= top; s++) for (const v of refs[group]?.includes(s) && (group !== 2 || part) && (group !== 4 || part === 6) ? [...values, ...voices] : values) { if ((group === 4 && part === 7 && s === 0x25) || (version && group === 3 && part === 1 && s === 10 && (v & 127) === 3)) continue; const m = F.change(ctx, group, bank, no, part, s, v); try { both(m); } catch (e) { throw new Error(`${m} ${e.message}`); } check(`${kind} ${bank} ${no} part ${part} setting ${s} value ${v}`, held(u, kind, bank, no), mine()); } };
  go('voice', 3, 6, 9, [0, 1, 2, 3], 36, () => sim.mem.voices[6][9]);
  go('voice', 3, 8, 9, [0], 8, () => sim.mem.voices[8][9].subarray(0, 6));
  go('voice', 3, 21, 9, [1, 2], 36, () => sim.mem.voices[21][9]);
  go('kit', 2, 1, 9, [0, 1, 24, 25, 49], 18, () => sim.mem.kits[1][9]);
  go('multi', 1, 0, 0, [0, 15], 13, () => sim.mem.multi);
  go('system', 4, 0, 0, [0, 5, 6, 7], 38, () => sim.mem.system);
  go('programs', 5, 0, 0, [0, 127], 4, () => sim.mem.programs);
  const at = u.save().ram, no = F.change(ctx, 3, 0, 3, 1, 0, 65);
  u.midi(no); u.midi(F.change(ctx, 2, 0, 3, 0, 0, 65)); assert.deepEqual(Array.from(u.ram.slice(0, 0x7000)), Array.from(at.slice(0, 0x7000)), 'presets stay');
});

test(`${os}: a voice of W-S1 to W-S3 goes in as settings`, rom(v), () => {
  version = v;
  const { u, ask } = open(), d = F.setName('voice')(F.INIT.voice(), 'Wave X'); d[20] = 66; d[23] = 72; d[49] = 50; d[8] = 0x95; d[0] = 90;
  for (const m of F.voiceAsSettings(ctx, 20, 4, d)) u.midi(m);
  const got = ask('voice', 20, 4).data; assert.deepEqual(got, d);
});

test(`${os}: another device number is not heard`, rom(v), () => {
  version = v;
  const { u } = open(), other = { deviceId: 3 };
  assert.equal(u.midi(F.askDump(other, 'multi')).length, 0); assert.ok(u.midi(F.askDump(ctx, 'multi')).length);
});
}
