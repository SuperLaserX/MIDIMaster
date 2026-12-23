// The shared ZEN-Core modules (js/devices/defs/zencore-*.js): layout, pages, translator, simulator, checked reads.
// The last tests use a real unit's dump (re/roland/mv1, not in the repository) and skip without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { zencore, display, nameOf, setName, instByName, instName, waveName, TONE_CATEGORIES, NOTES22 } from '../js/devices/defs/zencore-layout.js';
import { zencoreTranslator } from '../js/devices/defs/zencore-translate.js';
import { zencoreViews } from '../js/devices/defs/zencore-views.js';
import { zencoreSim } from '../js/devices/defs/zencore-sim.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../js/core/midi/roland.js';

const MODEL = [0, 0, 0, 0x6f];
const Z = zencore({ model: MODEL });
const TR = zencoreTranslator(Z, { id: 'roland-mv1', model: 'MV-1' });
const V = zencoreViews(Z, TR);
const P = (L, k) => { const p = L.byKey.get(k); assert.ok(p, k); return p; };
const shown = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d) : {}) });

test('layouts: sizes and addresses of Roland\'s published maps; every parameter inside its block, keys once', () => {
  assert.equal(Z.tone.size, 2120);
  assert.equal(Z.kit.size, 4969);
  const at = (L, key, part = null) => intToAddr(L.block(key, part).addr).slice(2).map((b) => b.toString(16).padStart(2, '0')).join(' ');
  assert.equal(at(Z.tone, 'mfx'), '01 00'); assert.equal(at(Z.tone, 'pmt'), '10 00'); assert.equal(at(Z.tone, 'partial', 3), '23 00'); assert.equal(at(Z.tone, 'synpart', 3), '41 00');
  for (const L of [Z.tone, Z.kit]) {
    assert.equal(new Set(L.params.map((p) => p.key)).size, L.params.length);
    for (const p of L.params) {
      const w = Z.locate(L, p.offset);
      assert.ok(w && p.offset + (p.nibbles || p.size || 1) <= w.block.off + w.block.size, p.key);
    }
  }
  const lim = zencore({ model: MODEL, limits: { k_output_assign: 1 } }).kit.byKey;
  assert.deepEqual([lim.get('k36_output_assign'), lim.get('comp1_output_assign'), P(Z.kit, 'k36_output_assign')].map((p) => [p.max, p.options.length]), [[1, 2], [3, 4], [7, 8]], 'a model\'s own limits');
  assert.equal(P(Z.tone, 'p1_damper_free_note').options.length, 128);
  assert.equal(zencore({ model: MODEL, synthPartial: 30 }).tone.size, 2124, 'the 30-byte partial of other models');
});

test('value texts: linear ranges, pan, note lengths, units', () => {
  assert.equal(display('L64~63R', -64, 63).format(-64), 'L64');
  assert.equal(display('L64~63R', -64, 63).format(10), '10R');
  assert.equal(display('-24.0~+24.0 [dB]', -240, 240).format(15), '+1.5 dB');
  assert.equal(NOTES22.length, 22);
  assert.equal(TONE_CATEGORIES.length, 50);
  const d = Z.tone.init();
  assert.equal(formatParam(P(Z.tone, 'p1_key_range_high'), 127), 'G9 (127)');
  for (const p of Z.tone.params) { const q = shown(p, d); const v = readParam(d, q); const r = paramRange(q); if (!q.hidden) assert.ok(q.options ? q.options.some((o) => o[0] === v) : v >= r.min && v <= r.max, `${p.key} = ${v}`); }
});

test('MFX: a type brings its own settings, defaults and destinations; synced rates show the note', () => {
  assert.equal(Z.mfxTypes.length, 94);
  const d = Z.tone.init();
  const type = P(Z.tone, 'mfx_type');
  for (let t = 0; t < 94; t++) {
    writeParam(d, type, t);
    const rows = Z.mfxTypes[t].rows;
    for (let i = 0; i < 32; i++) {
      const q = shown(P(Z.tone, `mfx_p${i + 1}`), d);
      if (i >= rows.length) { assert.ok(q.hidden, `${t} ${i}`); continue; }
      assert.equal(q.label, rows[i][0]);
      assert.equal(readParam(d, q), rows[i][4]);
    }
  }
  const t = Z.mfxTypes.findIndex((x) => x.rows.some((r) => /\(sync sw\)$/i.test(r[0])));
  writeParam(d, type, t);
  const rows = Z.mfxTypes[t].rows;
  const sw = rows.findIndex((r) => /\(sync sw\)$/i.test(r[0]));
  const stem = rows[sw][0].replace(/ \(sync sw\)$/i, '');
  const vis = () => rows.map((r, i) => (r[0].startsWith(stem) && i !== sw && !shown(P(Z.tone, `mfx_p${i + 1}`), d).hidden ? r[0] : null)).filter(Boolean);
  writeParam(d, P(Z.tone, `mfx_p${sw + 1}`), 1); const on = vis();
  writeParam(d, P(Z.tone, `mfx_p${sw + 1}`), 0); const off = vis();
  assert.ok(on.length === 1 && /note/i.test(on[0]) && off.length === 1 && !/note/i.test(off[0]), `${on} / ${off}`);
});

test('pages: every card of the tone is laid out; envelopes, EQ, steps and the drum map name real parameters', () => {
  const o = V.tone({ base: () => 0, isBase: () => 0 });
  const listed = new Set(o.layout.map((l) => l.group));
  const keys = new Set(o.params.map((p) => p.key));
  const sections = new Set(o.sections.map((s) => s.key));
  for (const p of o.params) { assert.ok(listed.has(p.group), p.group); assert.ok(sections.has(p.section), p.section); }
  for (const l of o.layout) if (l.rows) {
    const inRows = l.rows.flatMap((r) => r.keys);
    for (const k of inRows) assert.ok(keys.has(k), k);
    assert.deepEqual(o.params.filter((p) => p.group === l.group).map((p) => p.key).filter((k) => !inRows.includes(k)), [], `${l.group}: settings without a row`);
  }
  for (const [g, i] of Object.entries(o.groupInfo)) {
    for (const s of ['pitch', 'filter', 'amp']) { const e = i.envelope?.(o.params.filter((p) => p.group === g && p.section === s)); if (e) for (const k of [...e.times, ...e.levels, e.start]) assert.ok(typeof k === 'number' || keys.has(k), k); }
    for (const b of i.eq?.bands || []) for (const k of [b.freq, b.gain, b.q]) assert.ok(!k || keys.has(k), k);
  }
  const k = V.kit({ base: () => 0, isBase: () => 0 });
  for (const c of k.kit.columns) assert.ok(k.kit.param('kit', c.key, 60), c.key);
  const rest = k.params.filter((p) => /^k60_/.test(p.key)).length;
  assert.equal(rest, k.kit.columns.length, 'every setting of a key is a column');
  assert.equal(k.kit.param('kit', 'level', 5), undefined);
  const d = Z.kit.init();
  assert.deepEqual(k.kit.maps(d)[0].kit.notes, []);
  writeParam(d, P(Z.kit, 'k36_inst'), instByName('TR-909 Kick 1aP'));
  assert.deepEqual(k.kit.maps(d)[0].kit.notes, [{ note: 36, label: 'TR-909 Kick 1aP' }]);
});

test('translator: exact within the family; a sound from elsewhere keeps its waves, filter, envelopes and effects', () => {
  const d = setName(Z.tone.init(), 'Exact');
  writeParam(d, P(Z.tone, 'p2_partial_switch'), 1); writeParam(d, P(Z.tone, 'p2_osc_type'), 3); writeParam(d, P(Z.tone, 'p2_tvf_cutoff_frequency'), 500);
  const c = TR.toneToCommon(d);
  assert.equal(c.osc[1].wave, 'supersaw');
  assert.deepEqual(TR.toneFromCommon(c, Z.tone.init()).data, d);
  const ext = { model: 1, kind: 'patch', voice: { mode: 'mono', bendUp: 2 }, osc: [{ wave: 'saw', level: 1 }, { wave: 'square', level: 0.5, coarse: -12 }], filter: { type: 'hpf', cutoff: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.25, release: 0.1 } }, amp: { level: 1 }, lfo: [{ wave: 'saw-down', rate: 0.5 }], effects: { chorus: { level: 0.5 }, modulation: { type: 'Phaser', level: 1 } } };
  const r = TR.toneFromCommon(ext, Z.tone.init());
  const back = TR.toneToCommon(r.data);
  assert.deepEqual(back.osc.map((o) => o.wave), ['saw', 'square']);
  assert.equal(back.osc[1].coarse, -12);
  assert.equal(back.filter.type, 'hpf'); assert.ok(Math.abs(back.filter.env.sustain - 0.25) < 0.01);
  assert.equal(back.lfo[0].wave, 'saw-down'); assert.equal(back.voice.mode, 'mono');
  assert.match(back.effects.modulation.type, /Phaser/); assert.ok(back.effects.chorus.level > 0.45);
  const wave = waveName(0, 8, 10);
  const w = TR.toneFromCommon({ model: 1, kind: 'patch', osc: [{ wave: `rom:${wave}` }] }, Z.tone.init()).data;
  assert.equal(TR.toneToCommon(w).osc[0].wave, `rom:${wave}`);
  const kit = TR.kitFromCommon({ model: 1, kind: 'rhythm', notes: [{ note: 36, wave: 'rom:TR-909 Kick 1aP', level: 0.5, muteGroup: 3 }, { note: 5, wave: 'x' }] }, Z.kit.init());
  assert.equal(instName(readParam(kit.data, P(Z.kit, 'k36_inst'))), 'TR-909 Kick 1aP');
  assert.equal(readParam(kit.data, P(Z.kit, 'k36_mute_group')), 3);
  assert.equal(kit.report.dropped.length, 1);
});

// a client over the simulator: requests collect replies as DeviceClient does; lose(n, msg) -> drop / damage a reply
function clientOn(S, lose = (m) => m) {
  const c = { sent: 0, async request(bytes, { collect, complete }) {
    c.sent++;
    let any = false;
    for (const m0 of S.handle(bytes)) { const m = lose(Uint8Array.from(m0)); if (m && collect({ raw: m }, m)) any = true; }
    if (!any && !complete()) throw new Error('timeout');
  } };
  return c;
}
test('reads: whole or refused; lost and damaged messages are read again', async () => {
  const S = zencoreSim(Z);
  const kit = setName(Z.kit.init(), 'Read Me');
  S.addObject(Z.kit, 0x4000, kit); S.addObject(Z.kit, 0x4000 + 3 * 16384, setName(Z.kit.init(), 'Next'));
  let c = clientOn(S);
  assert.deepEqual(await Z.read(c, 0x10, Z.kit, 0x4000), kit);
  assert.equal(c.sent, 1, 'one request reads all of it');
  // the size counts data bytes, and a gap wider than what is left ends the answer: measured on the MV-1
  S.addObject(Z.tone, 0x2000000, Z.tone.init());
  assert.deepEqual([2120, 2246, 2249, Z.tone.request].map((n) => S.handle(rq1(MODEL, 0x10, intToAddr(0x2000000), n)).length), [3, 3, 33, 33]);
  let n = 0; let told = 0;
  c = clientOn(S, (m) => { n++; if (n === 7) return null; if (n === 9) { m[20] ^= 1; return m; } if (n === 12) return m.slice(0, 20); return m; });
  assert.deepEqual(await Z.read(c, 0x10, Z.kit, 0x4000, { onRetry: (k) => { told = k; } }), kit);
  assert.equal(told, 3); assert.equal(c.sent, 4, 'only the three missing blocks again');
  const gone = Z.kit.blocks[10].addr + 0x4000;
  await assert.rejects(Z.read(clientOn(S, (m) => (addrToInt(parseDt1(m, MODEL).addr) === gone ? null : m)), 0x10, Z.kit, 0x4000), /Incomplete reply: 1 of 184/);
  await assert.rejects(Z.read(clientOn(S), 0x10, Z.kit, 0x7000000), /No reply/);
});

test('messages: write and read back in the simulator, one parameter, the MFX as a block, name; files need every block', () => {
  const S = zencoreSim(Z);
  S.addObject(Z.tone, 0, Z.tone.init());
  const d = setName(Z.tone.init(), 'Written');
  for (const m of Z.write(0x10, Z.tone, 0, d)) S.handle(m);
  writeParam(d, P(Z.tone, 'p3_level'), 17);
  const one = Z.change(0x10, Z.tone, 0, P(Z.tone, 'p3_level'), d);
  assert.equal(one.length, 1); assert.equal(parseDt1(one[0], MODEL).data.length, 1); S.handle(one[0]);
  writeParam(d, P(Z.tone, 'mfx_type'), 5);
  const mfx = Z.change(0x10, Z.tone, 0, P(Z.tone, 'mfx_type'), d);
  assert.equal(parseDt1(mfx[0], MODEL).data.length, 144); S.handle(mfx[0]);
  const msgs = S.handle(rq1(MODEL, 0x10, [0, 0, 0, 0], 8192));
  const r = Z.fromSyx(Z.tone, msgs, () => 0);
  assert.ok(r.complete); assert.deepEqual(r.data, d); assert.equal(nameOf(r.data), 'Written');
  const o = V.tone({ base: () => 0, isBase: () => 0 });
  assert.equal(o.fromSyx(msgs.slice(1)), null, 'a file with a block missing is refused');
  assert.deepEqual(o.fromSyx(msgs), d);
});

const DIR = new URL('../re/roland/mv1/live/backup_2026-12-22/', import.meta.url);
const syx = (f) => { const b = fs.readFileSync(new URL(f, DIR)); const out = []; for (let i = 0; i < b.length;) { const e = b.indexOf(0xf7, i); out.push(Uint8Array.from(b.subarray(i, e + 1))); i = e + 1; } return out; };
test('a real dump: every tone and kit rewritten message for message, every value inside its range or list', { skip: !fs.existsSync(DIR) }, () => {
  for (const [f, L, step] of [['tones.syx', Z.tone, 2 * 16384], ['usertones.syx', Z.tone, 2 * 16384], ['kits.syx', Z.kit, 3 * 16384], ['userkits.syx', Z.kit, 3 * 16384]]) {
    const msgs = syx(f);
    const start = addrToInt(parseDt1(msgs[0], MODEL).addr);
    const groups = new Map();
    for (const m of msgs) { const n = Math.floor((addrToInt(parseDt1(m, MODEL).addr) - start) / step); if (!groups.has(n)) groups.set(n, []); groups.get(n).push(m); }
    assert.equal(groups.size, /^user/.test(f) ? 64 : 136);
    for (const [n, list] of groups) {
      const base = start + n * step;
      const r = Z.fromSyx(L, list, () => base);
      assert.ok(r.complete, `${f} ${n}`);
      assert.deepEqual(new Set(Z.write(0x10, L, base, r.data).map((m) => m.join())), new Set(list.map((m) => m.join())), `${f} ${n}`);
      for (const p of L.params) {
        const q = shown(p, r.data);
        if (q.hidden) continue;
        const v = readParam(r.data, q); const lim = paramRange(q);
        assert.ok(q.options ? q.options.some((o) => o[0] === v) : v >= lim.min && v <= lim.max, `${f} ${n} ${p.key} = ${v}`);
      }
      const c = L === Z.tone ? TR.toneToCommon(r.data) : TR.kitToCommon(r.data);
      assert.deepEqual((L === Z.tone ? TR.toneFromCommon : TR.kitFromCommon)(c, L.init()).data, r.data);
    }
  }
});
