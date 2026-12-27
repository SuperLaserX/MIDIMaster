// Roland GAIA 2 (js/devices/defs/roland-gaia2.js over zencore-areas.js): addresses, tone picking, pages, sequencer, complete dump,
// files and translators, in the simulator; expected bytes are written out from the MIDI Implementation. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-gaia2.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const MODEL = [1, 5, 6];
const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const bytes = (m) => Array.from(m).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, key) => o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
const ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const apiOn = (S, c = ctx(), lose = (m) => m) => ({ ctx: c, toast() {}, g: { demo: true, client: {
  async send(b) { S.handle(Uint8Array.from(b)); },
  async request(b, { collect, complete }) { for (const x of S.handle(Uint8Array.from(b))) { const m = lose(Uint8Array.from(x)); if (m) collect({ raw: m }, m); } if (complete && !complete()) throw new Error('No answer'); },
} } });
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const change = (o, d, key, v, c = ctx()) => { const p = view(par(o, key), d); writeParam(d, p, v); return o.sendParam(p, v, d, c); };
const sent = (m) => { assert.equal(m.length, 1); const p = parseDt1(m[0], MODEL); assert.ok(p.ok); return [hex(addrToInt(p.addr)), Array.from(p.data)]; };
const [USER, PRESET, SH101] = [0, 1, 2];

test('messages: the bytes the MIDI Implementation prints', () => {
  const o = obj('tone'); const d = o.init();
  // the document's own example: Level of Tone Sub, 74
  assert.equal(bytes(change(o, d, 'sub_level', 74)[0]), 'f0 41 10 01 05 06 12 01 00 10 00 4a 25 f7');
  assert.deepEqual(sent(change(o, d, 'cutoff_frequency', 200)), ['02 40 04 0a', [12, 8]]);
  assert.deepEqual(sent(change(o, d, 'osc1_pitch', -1200)), ['02 40 02 02', [7, 11, 5, 0]]);
  { const a = obj('analog'); assert.deepEqual(sent(change(a, a.init(), 'filter_freq', 1023)), ['02 10 00 4f', [0, 3, 15, 15]]); }
  assert.deepEqual(sent(change(obj('system'), obj('system').init(), 'sys_midi_channel', 3)), ['00 00 00 1c', [2]], 'channel 3 is stored as 2');
  assert.deepEqual([0, 511].map((i) => [hex(T.A.address('users', i)), hex(T.A.address('users', i) + T.RAW)]), [['40 00 00 00', '50 00 00 00'], ['47 7e 00 00', '57 7e 00 00']]);
  assert.deepEqual([def.identity.family, def.identity.model], [[0x65, 3], [0, 0]]);
  // every block with the size the address map gives it
  assert.deepEqual(T.TONE.blocks.map((b) => [hex(T.TEMP + b.addr), b.size]), [['01 00 00 00', 25], ['01 00 10 00', 10], ['01 00 20 00', 144], ['01 00 30 00', 144], ['01 00 40 00', 10], ['01 00 50 00', 8], ['01 00 60 00', 27], ['01 00 70 00', 12], ['01 01 00 00', 4096], ['01 01 40 00', 800], ['02 40 00 00', 134], ['02 40 02 00', 58], ['02 40 04 00', 74], ['02 40 08 00', 23]]);
  assert.deepEqual(T.ANALOG_TONE.blocks.slice(-2).map((b) => [hex(T.TEMP + b.addr), b.size]), [['02 10 00 00', 167], ['02 10 04 00', 23]]);
  assert.deepEqual(T.SYSTEM.blocks.map((b) => [hex(b.addr), b.size]), [['00 00 00 00', 53], ['00 00 01 00', 8], ['00 00 02 00', 15], ['00 00 03 00', 21]]);
});

test('the receiver takes whole messages of its own model only', () => {
  const S = def.simulate(); const a0 = [1, 0, 0x10, 0];
  const rq = Array.from(rq1(MODEL, 0x10, a0, 10));
  assert.equal(S.handle(Uint8Array.from(rq)).length, 1);
  S.handle(Uint8Array.from(dt1(MODEL, 0x10, a0, [66])));
  assert.equal(S.state.mem.get(addrToInt(a0))[0], 66);
  for (const i of [1, 3, 4, 5]) {
    const a = [...rq]; a[i] ^= 1; const b = Array.from(dt1(MODEL, 0x10, a0, [67])); b[i] ^= 1;
    assert.equal((S.handle(Uint8Array.from(a)) ?? []).length, 0, `byte ${i}`); S.handle(Uint8Array.from(b));
    assert.equal(def.recognise(Uint8Array.from(b)), false);
  }
  assert.equal(S.state.mem.get(addrToInt(a0))[0], 66);
});

test('every setting of every page starts inside its range or list, and has a card', () => {
  for (const o of def.objects) {
    const d = o.init(); const seen = new Set();
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${o.key}: ${p0.key} twice`); seen.add(p0.key);
      assert.ok(!p0.signed, `${o.key} ${p0.key}: the document has no value below 0 without an offset`);
      const p = view(p0, d); if (p.hidden) continue;
      const v = readParam(d, p); const r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(!o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown/);
    }
  }
});

test('tones: numbers, banks and the names of the lists', () => {
  assert.deepEqual([0, 7, 8, 64, 255, 511].map(T.toneNumber), ['A1-1', 'A1-8', 'A2-1', 'B1-1', 'D8-8', 'H8-8']);
  assert.equal(T.toneNumber(96), 'B5-1', 'the last SH-101 tone');
  assert.deepEqual([[USER, 511], [PRESET, 255], [SH101, 96]].map(([b, i]) => T.toneBytes(T.BANKS[b], i)), [[85, 3, 127], [85, 65, 127], [97, 70, 96]]);
  for (const g of T.BANKS) { if (g.names) assert.equal(g.names.length, g.count); for (let i = 0; i < g.count; i++) { const x = T.toneAt(T.toneBytes(g, i)); assert.ok(x?.group === g && x.i === i); } }
  assert.equal(T.toneAt([97, 70, 97]), null);
  assert.equal(T.TABLES.length, 63);
  const o = obj('tone');
  assert.deepEqual(sent([o.slots.recall(PRESET, 200, ctx())]), ['00 10 00 00', [85, 65, 72]]);
});

test('tone pages: Edit selects the tone and reads it; the page of the other model says so', async () => {
  const S = def.simulate(); const c = ctx(); const said = []; const api = { ...apiOn(S, c), toast: (t) => said.push(t) };
  const [o, a] = [obj('tone'), obj('analog')];
  assert.equal(o.name(await o.fetch(api)), T.BANKS[PRESET].names[0]);
  assert.equal(o.name(await o.slots.fetch(api, PRESET, 77)), T.BANKS[PRESET].names[77]);
  await assert.rejects(a.fetch(api), /open the page Tone/);
  assert.equal(a.name(await a.slots.fetch(api, SH101, 5)), T.BANKS[SH101].names[5]);
  await assert.rejects(o.fetch(api), /open the page SH-101/);
  assert.equal(await o.slots.fetchName(api, USER, 8), 'User A2-1');
  assert.equal(o.name(await o.slots.fetch(api, USER, 8)), 'User A2-1');
  assert.equal(said.length, 0);
  assert.equal(o.slots.writable(USER), false);
  assert.ok(!o.slots.store && o.sendAll.memory === false);
});

test('one change each way on every page', async () => {
  for (const [k, key, v] of [['tone', 'osc2_waveform', 5], ['tone', 'mfx_type', 113], ['tone', 'rev_type', 7], ['tone', 'cho_type', 3], ['tone', 'v8_s64_note', 60], ['tone', 'm4_s64_value', 255], ['tone', 'lfo2_step_16', -72], ['tone', 'ctl_chord_memory_note_8', 127], ['analog', 'filter_reso', 700], ['analog', 'arp_scale', 3], ['system', 'meq_eq_switch', 1], ['system', 'sys_startup_tone', 767]]) {
    const S = def.simulate(); const api = apiOn(S); const o = obj(k);
    if (k === 'analog') S.handle(Uint8Array.from(o.slots.recall(SH101, 0, ctx())));
    const d = await o.fetch(api);
    if (/s64/.test(key)) for (const m of change(o, d, 'seq_step_length', 64)) S.handle(Uint8Array.from(m));
    for (const m of change(o, d, key, v)) S.handle(Uint8Array.from(m));
    assert.deepEqual(await o.fetch(api), d, `${k} ${key}`);
    assert.equal(readParam(d, view(par(o, key), d)), v);
  }
});

test('effects: a type comes with its first values and the names of the screen', () => {
  const o = obj('tone'); const d = o.init(); const type = par(o, 'mfx_type');
  assert.equal(type.options.length, 99, '94 types of the engine and 5 of this unit');
  assert.deepEqual([111, 0, 93].map((v) => type.options.find((x) => x[0] === v)[1]), ['06 Side Band Filter', '00 Thru', '53 JD-Multi']);
  const m = change(o, d, 'mfx_type', 115); // Downer
  assert.equal(m.length, 1); assert.equal(parseDt1(m[0], MODEL).data.length, 144);
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => view(par(o, `mfx_p${i}`), d)).map((p) => [p.label, readParam(d, p), !!p.hidden]), [['Depth', 100, false], ['Rate (sync sw)', 1, false], ['Rate (Hz)', 10, true], ['Rate (note)', 12, false], ['Filter', 60, false]]);
  change(o, d, 'mfx_type', 81);
  assert.equal(readParam(d, view(par(o, 'mfx_p4'), d)), 2, 'a first value that differs from the MV-1');
  change(o, d, 'rev_type', 1); // Shimmer Reverb
  assert.deepEqual([par(o, 'rev_type').options.map((x) => x[1]).slice(0, 3), formatParam(view(par(o, 'rev_p10'), d), readParam(d, view(par(o, 'rev_p10'), d)))], [['00 Off', '01 Shimmer Reverb', '02 Modulation Reverb'], '0%']);
  for (const k of ['mfx_type', 'rev_type']) for (const [v] of par(o, k).options) { change(o, d, k, v); for (const p of o.params.filter((x) => x.key.startsWith(k.slice(0, 4)))) { const q = view(p, d); if (q.hidden) continue; const x = readParam(d, q); const r = paramRange(q); assert.ok(x >= r.min && x <= r.max, `${k} ${v} ${q.label} ${x}`); } }
});

test('sequencer: step addresses, muted steps, steps past the length are hidden', () => {
  const o = obj('tone'); const d = o.init();
  change(o, d, 'seq_step_length', 32);
  assert.deepEqual(sent(change(o, d, 'v3_s2_note', 60)), ['01 01 00 44', [11, 12]], 'step 2 starts at 64, voice 3 at 4 in it');
  assert.deepEqual(sent(change(o, d, 'v1_s3_gate', 101)), ['01 01 01 18', [101]]);
  assert.deepEqual(sent(change(o, d, 'm2_s1_cc', 3)), ['01 01 00 22', [8, 3]]);
  assert.deepEqual(sent(change(o, d, 'mute1', 1)), ['01 00 60 0a', [0, 0, 0, 1]]);
  assert.deepEqual(sent(change(o, d, 'mute16', 1)), ['01 00 60 0a', [8, 0, 0, 1]]);
  assert.deepEqual(sent(change(o, d, 'mute17', 1)), ['01 00 60 0e', [0, 0, 0, 1]]);
  assert.deepEqual([32, 33].map((s) => !!view(par(o, `v1_s${s}_note`), d).hidden), [false, true]);
  assert.equal(formatParam(par(o, 'pad_points'), readParam(d, par(o, 'pad_points'))), 'nothing');
});

test('complete dump: system and 512 user tones, a lost block read again, named items', async () => {
  const R = def.requests;
  assert.equal(R.length, 1 + 512);
  const S = def.simulate(); const c = ctx();
  const results = [R[0], R[1], R[512]].map((step) => { const messages = step.bytes(c).flatMap((b) => S.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m)); assert.ok(step.expect(messages), step.label); return { step, label: step.label, messages, count: messages.length }; });
  assert.deepEqual(def.libraryItems(results.flatMap((r) => r.messages)).map((i) => [i.object, i.label, i.name]), [['system', 'System', ''], [null, 'User tone A1-1', 'User A1-1'], [null, 'User tone H8-8', 'User H8-8']]);
  const [lost] = results[2].messages.splice(20, 1);
  assert.equal(R[512].expect(results[2].messages), false);
  await def.afterFullDump({ ctx: c, client: apiOn(S, c).g.client, results });
  assert.ok(results[2].messages.some((m) => bytes(m) === bytes(lost)));
  results[2].messages.splice(20, 1);
  await assert.rejects(async () => def.afterFullDump({ ctx: c, client: apiOn(S, c, () => null).g.client, results }), /Incomplete/);
});

test('files: a page comes back the same, a part of it is refused; settings that both pages have count for the right one', () => {
  for (const o of def.objects) {
    const d = o.init(); o.setName?.(d, 'File Test');
    const m = o.toSyx(d, ctx());
    assert.ok(m.every((x) => parseDt1(x, MODEL).ok && parseDt1(x, MODEL).data.length <= 256));
    const items = def.libraryItems(m);
    assert.deepEqual(items.map((i) => i.object), [o.key], o.key); assert.deepEqual(items[0].data, d);
    if (!o.fromSyx) continue;
    assert.deepEqual(o.fromSyx(m), d, o.key);
    assert.equal(o.fromSyx(m.slice(1)), null, o.key);
  }
  const both = [...obj('tone').toSyx(obj('tone').init(), ctx()), ...obj('analog').toSyx(obj('analog').init(), ctx())];
  assert.deepEqual(def.libraryItems(both).map((i) => i.object).sort(), ['analog', 'tone']);
});

test('names and categories: 16 characters at the address of the model\'s own block', () => {
  for (const [k, a] of [['tone', '02 40 08 00'], ['analog', '02 10 04 00']]) {
    const o = obj(k); const d = o.init(); o.nameField.set(d, 'Sixteen letters!!');
    const p = parseDt1(o.nameField.send(d, ctx())[0], MODEL);
    assert.deepEqual([hex(addrToInt(p.addr)), String.fromCharCode(...p.data)], [a, 'Sixteen letters!']);
    o.setCategory(d, 'ac-guitar'); assert.equal(o.category(d), 'ac-guitar');
  }
});

test('translators: the same tone comes back whole; without the bytes the main settings do', () => {
  for (const k of ['tone', 'analog']) { const o = obj(k); const d = o.init(); o.setName(d, 'Whole'); const r = o.fromCommon(o.toCommon(d), o.init()); assert.deepEqual(r.data ?? r, d, k); }
  const o = obj('tone'); const d = o.init(); const set = (k, v) => writeParam(d, { ...par(o, k), dynamic: undefined }, v); const get = (x, k) => readParam(x, { ...par(o, k), dynamic: undefined });
  const want = { osc1_level: 0, osc2_level: 127, osc2_waveform: 3, osc2_shape: 40, osc2_range: 2, osc3_level: 90, osc3_waveform: 4, osc3_pitch: 400, cutoff_frequency: 120, resonance: 60, filter_type: 2, filter_env_depth: 30, filter_env_decay_time: 88, amp_env_release_time: 44, lfo1_waveform: 4, lfo1_rate: 90, lfo1_assign_1: 16, lfo1_assign_1_depth: 20, mono_poly: 1, bend_up_range: 7 };
  for (const [k, v] of Object.entries(want)) set(k, v);
  const c = o.toCommon(d); delete c.extra;
  const { data, report } = o.fromCommon(c, o.init());
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, get(data, k)])), want);
  assert.deepEqual(report.dropped, []);
  set('osc1_level', 100); set('osc1_wavetable_number', 56);
  const e = o.toCommon(d); delete e.extra;
  assert.equal(e.osc[0].wave, 'rom:GAIA');
  assert.equal(get(o.fromCommon(e, o.init()).data, 'osc1_wavetable_number'), 56);
});
