// Twisted Electrons TherapSID (firmware 4.0, from its source): the memory dump, the preset's packing, the CCs both
// ways, the settings over the tool's CCs (with the shared CCs of the ARMSID settings), the demo unit, the translators,
// and the generic hooks it uses (row 73b): the Branch Library's rebuild of a dump that lost its F0 (def.rebuildDump),
// the receive-mode question before a library send (def.sendQuestion), preset items opened with their data, and the
// device tests skipping the reads that need the panel's dump (obj.readNeedsButton).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, * as T from '../js/devices/defs/twisted-electrons-therapsid.js';

const obj = (key) => def.objects.find((o) => o.key === key);
const rnd = (seed) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed >> 8; };

test('therapsid: the memory dump is F0 64, each byte as (low 7 bits, top bit), F7', () => {
  const mem = T._test.demoMemory();
  const raw = T.encodeDump(mem);
  assert.equal(raw.length, 8195);
  assert.deepEqual([raw[0], raw[1], raw[raw.length - 1]], [0xf0, 0x64, 0xf7]);
  assert.deepEqual(T.decodeDump(raw), mem);
  assert.deepEqual([raw[2], raw[3], raw[4], raw[5]], [0x54, 0, 0x4a, 0], 'the cookie 19028 (4A54), low byte first');
  const bad = Uint8Array.from(raw); bad[3] = 2;
  assert.throws(() => T.decodeDump(bad), /pair/);
  assert.equal(T.isDump(raw.subarray(0, 8000)), false);
  assert.deepEqual(T.memoryProblems(mem), []);
});

test('therapsid: presets at 0028 + 40 (n - 1), the 41st byte at 0FA0 + n - 1 (1-96) or 0025-0027 (97-99)', () => {
  assert.equal(T.presetAt(1), 0x28);
  assert.equal(T.presetAt(99), 0x28 + 98 * 40);
  assert.equal(T.presetAt(99) + 40, 0xfa0);
  assert.deepEqual([1, 96, 97, 98, 99].map(T.extraAt), [0xfa0, 0xfff, 0x25, 0x26, 0x27]);
  const mem = new Uint8Array(4096);
  const p = Uint8Array.from({ length: 41 }, (_, i) => i + 1);
  T.putPreset(mem, 97, p);
  assert.deepEqual(T.presetOf(mem, 97), p);
  assert.equal(mem[0x25], 41);
  // every address of the memory belongs to one thing: cookie, version, settings, unused, a preset or its 41st byte
  const owner = new Array(4096).fill(0);
  [0, 1, 2, 3].forEach((a) => owner[a]++);
  for (let a = 4; a < 0x20; a++) owner[a]++;
  for (let a = 0x20; a < 0x25; a++) owner[a]++;
  for (let n = 1; n <= 99; n++) { for (let i = 0; i < 40; i++) owner[T.presetAt(n) + i]++; owner[T.extraAt(n)]++; }
  assert.ok(owner.every((x) => x === 1), 'each byte once');
});

/** The bits a parameter writes (from all zeros and from all ones). */
function bitsOf(p, size) {
  const out = new Set();
  for (const fill of [0, 0xff]) {
    const vals = p.options ? p.options.map(([v]) => v) : [p.min ?? 0, p.max ?? 255];
    for (const v of vals) {
      const d = new Uint8Array(size).fill(fill);
      writeParam(d, p, v);
      d.forEach((b, i) => { for (let k = 0; k < 8; k++) if (((b ^ fill) >> k) & 1) out.add(i * 8 + k); });
    }
  }
  return out;
}

test('therapsid: every bit of the preset (40 bytes + the 41st) and of the settings is a named parameter', () => {
  for (const [o, size] of [['preset', 41], ['global', 28]]) {
    const all = new Set();
    for (const p of obj(o).params) for (const b of bitsOf(p, size)) all.add(b);
    const missing = [];
    for (let b = 0; b < size * 8; b++) if (!all.has(b)) missing.push(`${b >> 3}:${b & 7}`);
    assert.deepEqual(missing, [], `${o}: bits no parameter writes`);
  }
});

test('therapsid: tune packing as save() writes it (byte 8 bit 7 keeps byte 7 bit 7)', () => {
  const d = new Uint8Array(41);
  T.setTune(d, 0, 24); T.setTune(d, 1, 21); T.setTune(d, 2, 7);
  assert.deepEqual([T.getTune(d, 0), T.getTune(d, 1), T.getTune(d, 2)], [24, 21, 7]);
  assert.equal(d[7], 24 | ((21 & 7) << 5));
  assert.equal(d[8] & 3, 21 >> 3);
  assert.equal((d[8] >> 2) & 31, 7);
  assert.equal(d[8] >> 7, d[7] >> 7, 'the leftover copy');
  // LFO destinations and shapes where save() puts them
  T.setMap(d, 1, 0, 1); assert.equal((d[29] >> 4) & 1, 1, 'LFO 2 > PW 1: byte 29 bit 4');
  T.setMap(d, 2, 19, 1); assert.equal((d[34] >> 3) & 1, 1, 'LFO 3 > arp range: byte 34 bit 3');
  T.setShape(d, 1, 5); assert.equal(d[34] >> 7, 1); assert.equal(d[35] & 3, 2); assert.equal(T.getShape(d, 1), 5);
  T.setShape(d, 2, 3); assert.equal((d[35] >> 2) & 7, 3);
});

test('therapsid: waveforms as the panel sets them (noise alone)', () => {
  const d = T.initPreset();
  const p = (k) => T.PRESET_BY_KEY.get(k);
  writeParam(d, p('v0pulse'), 1);
  assert.equal(d[0] & 0xf0, 0x60, 'pulse + saw');
  writeParam(d, p('v0noise'), 1);
  assert.equal(d[0] & 0xf0, 0x80, 'noise clears the others');
  writeParam(d, p('v0tri'), 1);
  assert.equal(d[0] & 0xf0, 0x10, 'triangle clears noise');
});

test('therapsid: CCs reach the nearest value the unit can store; switch and list CCs are exact', () => {
  for (let t = 0; t <= 24; t++) assert.equal(T.FROM_CC.tune(T.ccFor('tune', t)), t, `tune ${t}`);
  for (let g = 0; g < 64; g++) assert.equal(T.FROM_CC.glide(T.ccFor('glide', g)), g);
  for (let x = 0; x < 16; x++) assert.equal(T.FROM_CC.nibble(T.ccFor('nibble', x)), x);
  for (let r = 0; r < 4; r++) assert.equal(T.FROM_CC.arpRange(T.ccFor('arpRange', r)), r);
  for (const kind of ['pw', 'fine', 'lfoRate', 'amount', 'arpRate']) {
    for (let b = 1; b < 255; b++) assert.ok(Math.abs(T.FROM_CC[kind](T.ccFor(kind, b)) - b) <= 1, `${kind} ${b}`);
  }
  for (let m = 0; m < 8; m++) assert.equal(T.filterModeFromCC(T.filterModeCC(m)), m, `filter mode ${m}`);
  const p = T.PRESET_BY_KEY.get('v1tune');
  assert.deepEqual(T.presetCC(p, 24, 2), [[0xb2, 11, 123]]);
  assert.equal(T.presetCC(T.PRESET_BY_KEY.get('l0shape'), 1, 0), null, 'stored only');
});

test('therapsid: CCs from the unit keep exact values (a preset loading) and follow its knobs', () => {
  const ctx = { channel: 0, data: {} };
  const d = T.presetOf(T._test.demoMemory(), 2);
  for (const p of T.PRESET_PARAMS) {
    if (p.cc === undefined || p.kind === 'switch' || p.kind === 'filter') continue;
    const v = readParam(d, p);
    assert.equal(T.receivePreset([0xb0, p.cc, T.LOAD_ECHO[p.kind](v)], d, ctx), null, `${p.key}: the load's echo`);
  }
  const moved = T.receivePreset([0xb0, 59, 10], d, ctx);
  assert.equal(moved[38], 20, 'cutoff from the knob');
  const wave = T.receivePreset([0xb0, 40, 127], d, ctx);
  assert.equal(wave[0] >> 7, 1, 'noise on (CC 40)');
  assert.equal(T.receivePreset([0xbf, 2, 40], d, ctx), null, 'channel 16 is the tool\'s');
  assert.equal(T.receivePreset([0xb3, 2, 40], d, ctx), null, 'another channel');
});

test('therapsid: settings over the tool CCs, the ARMSID bytes exact through the shared CCs', () => {
  const s = T.initSettings();
  const reply = T.toolReply(s).map(([, c, v]) => [c, v]);
  const r = T.readToolReply(reply);
  assert.equal(r.version, '4.0');
  for (const [k, v] of r.values) assert.equal(v, s[T.SETTING.get(k).at], k);
  // the reply of the unit itself (firmware 4.0, 2026-12-21), in the order of the firmware's table
  const live = [[1, 2], [2, 4], [3, 0], [85, 1], [86, 1], [87, 0], [92, 0], [93, 0], [88, 1], [101, 0], [90, 1], [91, 1], [94, 2], [95, 3], [96, 4],
    [89, 15], [99, 2], [100, 2], [102, 0x22], [103, 0], [103, 0], [104, 0x77], [105, 0], [106, 0x11], [107, 1], [107, 0x33], [108, 1], [108, 0x33], [109, 0]];
  const u = T.readToolReply(live);
  assert.equal(u.version, '4.0');
  assert.deepEqual(Object.fromEntries(u.values), { mwLfo1: 1, atLfo2: 1, velLfo3: 0, sendLfo: 0, sendArp: 0, pwLimit: 1, noArp1: 0, chMaster: 1, chOut: 1,
    chV1: 2, chV2: 3, chV3: 4, volume: 15, bendUp: 2, bendDown: 2, armEmu: 0x22, armAdsr: 0, arm6581s: 0x77, arm6581l: 0x91, arm8580c: 0xb3, arm8580l: 0x33 });
  const back = T.initSettings();
  for (const [k, v] of u.values) back[T.SETTING.get(k).at] = v;
  assert.deepEqual(T.toolReply(back).map(([, c, v]) => [c, v]), live, 'the demo unit answers as the unit does');
  const next = rnd(7);
  for (let n = 0; n < 400; n++) {
    const want = T.initSettings();
    for (const k of T.ARMSID_KEYS) want[T.SETTING.get(k).at] = k === 'armAdsr' ? next() % 18 : next() & 0xff;
    const got = T.initSettings().fill(0x5a);
    for (const [st, cc, v] of T.armsidCCs(want)) { assert.equal(st, 0xbf); assert.ok(v < 128); T.toolWrite(got, cc, v); }
    for (const k of T.ARMSID_KEYS) assert.equal(got[T.SETTING.get(k).at], want[T.SETTING.get(k).at], `${k} case ${n}`);
  }
  // the maker's tool sends each once (102, 103, 104, 105, 106, 107, 108): 6581 low and 8580 central gain a top bit
  const tool = T.initSettings();
  for (const [cc, v] of [[102, 0], [103, 0], [104, 0x77], [105, 0], [106, 0x11], [107, 0x33], [108, 0x33]]) T.toolWrite(tool, cc, v);
  assert.equal(tool[T.SETTING.get('arm6581l').at], 0x91);
  assert.equal(tool[T.SETTING.get('arm8580c').at], 0xb3);
  // base-one settings: the CC carries the value - 1
  assert.deepEqual(T.settingCCs(T.SETTING.get('chV2'), 3), [[0xbf, 95, 2]]);
  const { sendSetting } = T._test;
  const glob = obj('global');
  const d = T.initSettings();
  assert.deepEqual(sendSetting(glob.params.find((p) => p.key === 'preset'), 5, d, { channel: 1 }), [[0xc1, 4]], 'the preset by program change');
  assert.equal(sendSetting(glob.params.find((p) => p.key === 'cal1o'), 3, d, {}), null, 'calibration: stored only');
  assert.deepEqual(sendSetting(glob.params.find((p) => p.key === 'bendUp'), 12, (d[0x11 - 4] = 12, d), {}).slice(0, 3), [...T.HANDSHAKE, [0xbf, 99, 11]]);
});

test('therapsid: ADSR bug slots keep the byte within 0-17', () => {
  const p0 = obj('global').params.find((p) => p.key === 'armAdsr0');
  const p1 = obj('global').params.find((p) => p.key === 'armAdsr1');
  const d = T.initSettings();
  const at = T.SETTING.get('armAdsr').at;
  writeParam(d, p0, 5); assert.equal(d[at], 5);
  writeParam(d, p1, 1); assert.equal(d[at], 0x11, 'slot 2 fixed: slot 1 down to 1');
  writeParam(d, p0, 9); assert.equal(d[at], 0x11);
});

test('therapsid: the demo unit answers as the firmware does', () => {
  const sim = def.simulate();
  const reply = sim.handle([0xbf, 19, 82]) ?? [];
  assert.equal(reply.length, 0);
  const r = sim.handle([0xbf, 19, 82]);
  assert.ok(T.readToolReply(r.map(([, c, v]) => [c, v])), 'the tool reply');
  sim.handle([0xbf, 99, 6]); // bend up 7
  assert.equal(sim.state.set[0x11 - 4], 7);
  const echo = sim.handle([0xc0, 2]);
  assert.equal(sim.state.mem[4], 3, 'preset 3 loaded and kept');
  assert.ok(echo.length > 20);
  const mem = T._test.demoMemory();
  mem[5] = 9; mem[100] = 0xab;
  sim.handle(T.encodeDump(mem));
  assert.equal(sim.state.mem[100], 0xab);
  assert.equal(sim.state.mem[5], 1, 'a received memory keeps the unit\'s MIDI channel');
  assert.equal(T.decodeDump(sim.dump()[0])[100], 0xab);
});

test('therapsid: store sends the whole memory held, with the preset in it', () => {
  const s = T._test.presetSlots;
  const mem = T._test.demoMemory();
  const ctx = { loaded: new Set(['memory']), data: { memory: mem } };
  const p = T.initPreset(); p[38] = 77;
  const out = s.store(0, 41, ctx, p);
  assert.equal(out.length, 8195);
  assert.equal(T.presetOf(T.decodeDump(out), 42)[38], 77);
  assert.throws(() => s.store(0, 0, { loaded: new Set(), data: {} }, p), /memory first/);
  assert.deepEqual(s.recall(0, 41, { channel: 3 }), [0xc3, 41]);
});

test('therapsid: translators exact within the family, from another synth in range', async () => {
  const mem = T._test.demoMemory();
  const d = T.presetOf(mem, 4);
  const pr = obj('preset');
  const c = pr.toCommon(d);
  assert.deepEqual(pr.fromCommon(c, T.initPreset()).data, d);
  const m = obj('memory');
  assert.deepEqual(m.fromCommon(m.toCommon(mem), null).data, mem);
  const other = (await import('../js/devices/defs/dreadbox-nymphes.js')).default.objects.find((o) => o.key === 'preset');
  const foreign = other.toCommon(other.init());
  const r = pr.fromCommon(foreign, T.initPreset());
  assert.equal(r.data.length, 41);
  for (const p of T.PRESET_PARAMS) {
    const v = readParam(r.data, p);
    if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key} ${v}`);
    else assert.ok(v >= (p.min ?? 0) && v <= (p.max ?? 255), `${p.key} ${v}`);
  }
  assert.ok(r.report.mapped.length > 0);
});

test('therapsid: library items, the display formulas, the MIDI channels page', () => {
  const raw = T.encodeDump(T._test.demoMemory());
  const items = def.libraryItems([raw]);
  assert.equal(items.length, 101);
  assert.equal(items.filter((x) => x.object === 'preset').length, 99);
  assert.ok(items.every((x) => x.data));
  assert.equal(T.SHOW.pw(255), 99);
  assert.equal(T.SHOW.pw(128), 50);
  assert.deepEqual([T.fineCents(0), T.fineCents(128), T.fineCents(255)], [-50, 0, 50]);
  assert.equal(T.SHOW.lfoRate(13), 4, 'the unit\'s float32 rounding');
  assert.equal(T.SHOW.arpRate(0), 99);
  assert.equal(T.SHOW.arpRate(255), 0);
  const g = obj('global');
  for (let i = 0; i < g.multi.count; i++) assert.ok(g.params.some((p) => p.section === g.multi.section(i) && p.label === 'MIDI channel'), `part ${i}`);
  assert.ok(g.params.find((p) => p.key === 'preset').options.length === 99);
});

test('therapsid: the pages draw (preset with a card per voice across, settings, memory, MIDI channels)', async () => {
  const { installFakeDom, settle } = await import('./helpers/fakedom.js');
  const { Emitter } = await import('../js/core/emitter.js');
  const restore = installFakeDom();
  try {
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const { multiView } = await import('../js/devices/generic/views/multi.js');
    const mem = T._test.demoMemory();
    const g = new Emitter();
    Object.assign(g, {
      def, entry: { model: 'TherapSID' }, ctx: { deviceId: 0, channel: 0 }, slotNames: {}, loadedKeys: new Set(['memory']), loading: new Set(),
      objectData: { memory: mem, preset: T.presetOf(mem, 2), global: T.settingsOf(mem) },
      setBusy() {}, error: (e) => { throw e; }, connected: false,
      client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
      setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); },
    });
    for (const key of ['preset', 'global', 'memory']) {
      const root = document.createElement('div');
      const view = editorView(root, g, { autoFetch: false }, obj(key));
      await settle(2);
      const cards = root.findAll((e) => e.classList?.contains('card'));
      assert.ok(cards.length > 1, `${key}: cards`);
      if (key === 'preset') {
        const wide = cards.filter((c) => c.classList.contains('wide')).map((c) => c.textContent.slice(0, 7));
        assert.deepEqual(wide.slice(0, 3), ['Voice 1', 'Voice 2', 'Voice 3']);
        assert.ok(root.findAll((e) => e.classList?.contains('knob')).length >= 30, 'the knobs');
      }
      view.destroy?.();
    }
    const root = document.createElement('div');
    const view = multiView(root, g, {}, obj('global'));
    await settle(2);
    for (const part of ['Master', 'Voice 1', 'Voice 2', 'Voice 3']) assert.ok(root.textContent.includes(part), part);
    view.destroy?.();
  } finally { restore(); }
});

test('therapsid: a dump that lost its F0 (running-status CCs) is rebuilt by the listener', async () => {
  const mem = T._test.demoMemory();
  mem[0xfff] = 0x87; // the last byte's top bit is the one that cannot come
  const data = [...T.encodeDump(mem).subarray(1, T.DUMP_SIZE - 1)]; // 64 and the pairs, no F0 / F7
  const msgs = [];
  for (let i = 0; i + 1 < data.length; i += 2) msgs.push([0xb0, data[i], data[i + 1]]);
  assert.equal(msgs.length, 4096, 'the last byte stays alone in the running status');
  const r = T.lostF0Reader();
  let got = null;
  for (const m of [[0xb0, 10, 0], ...msgs]) got = r.push(m) || got;
  assert.ok(got?.lostLast);
  const want = Uint8Array.from(mem); want[0xfff] = 0x07;
  assert.deepEqual(got.mem, want);
  // a stream that is not a dump is not taken
  const r2 = T.lostF0Reader();
  assert.equal([[0xb0, 100, 3], [0xb0, 0, 0x4a]].map((m) => r2.push(m)).filter(Boolean).length, 0);
  // the listener: CCs in, the memory out
  const subs = { sysex: [], midi: [] };
  const tr = { on: (k, f) => { subs[k].push(f); return () => { subs[k] = subs[k].filter((x) => x !== f); }; } };
  let kept = null; const toasts = [];
  const api = { g: { transport: tr, setObjectData: (k, d) => { kept = d; } }, toast: (t) => toasts.push(t) };
  const p = T.listenDump(api, { first: 1000 });
  for (const m of msgs) subs.midi.forEach((f) => f(m));
  assert.deepEqual(await p, want);
  assert.deepEqual(kept, want);
  assert.ok(toasts.some((t) => /rebuilt/.test(t)));
  assert.equal(subs.midi.length + subs.sysex.length, 0, 'stops listening');
});

test('therapsid: the Branch Library records a dump that lost its F0 (def.rebuildDump); a whole one as before', async () => {
  const mem = T._test.demoMemory();
  mem[0xfff] = 0x87;
  const data = [...T.encodeDump(mem).subarray(1, T.DUMP_SIZE - 1)];
  const msgs = [];
  for (let i = 0; i + 1 < data.length; i += 2) msgs.push(Uint8Array.of(0xb0, data[i], data[i + 1]));
  const want = Uint8Array.from(mem); want[0xfff] = 0x07;
  // the hook alone: the power-off CC first (seen on the unit), then the dump under its running status
  const r = def.rebuildDump([Uint8Array.of(0xb0, 10, 0), ...msgs]);
  assert.equal(r.msgs.length, 1);
  assert.deepEqual(T.decodeDump(r.msgs[0]), want);
  assert.match(r.note, /rebuilt/);
  assert.equal(def.rebuildDump([Uint8Array.of(0xb0, 100, 3), Uint8Array.of(0xb0, 0, 0x4a)]), null, 'CCs that hold no dump');
  assert.equal(def.rebuildDump(msgs.slice(0, 2000)), null, 'not all there yet');
  // the recorder (the Branch Library's complete dump: def.panelDump) with the definition
  const { Emitter } = await import('../js/core/emitter.js');
  const { startCapture } = await import('../js/devices/generic/dumpjob.js');
  const record = async (feed) => {
    const transport = new Emitter();
    const saved = [];
    const g = new Emitter();
    Object.assign(g, { entry: { id: 'twisted-electrons-therapsid', model: 'TherapSID' }, def, ctx: { channel: 0 }, job: null, destroyed: false, transport,
      client: { s: { minGap: 0 }, send: async () => {} }, host: { library: { put: async (e) => { saved.push(e); return 1; } } }, setBusy() {}, error: (e) => { throw e; } });
    const job = startCapture(g, { name: 'Complete dump', quiet: 40, expect: def.panelDump.expect });
    feed(transport);
    await job.finished;
    return saved;
  };
  const lost = await record((tr) => { tr.emit('midi', Uint8Array.of(0xb0, 10, 0)); for (const m of msgs) tr.emit('midi', m); });
  assert.equal(lost.length, 1);
  assert.deepEqual(T.decodeDump(lost[0].bytes), want);
  assert.match(lost[0].notes, /rebuilt/);
  assert.equal(def.libraryItems([lost[0].bytes]).length, 101);
  const whole = await record((tr) => tr.emit('sysex', T.encodeDump(mem)));
  assert.deepEqual(T.decodeDump(whole[0].bytes), mem, 'a whole dump: every bit');
  assert.doesNotMatch(whole[0].notes, /rebuilt/);
});

test('therapsid: a Branch Library send asks for receive mode; preset items open in the editor; device tests skip the panel reads', async () => {
  const dump = T.encodeDump(T._test.demoMemory());
  const q = def.sendQuestion([dump], { channel: 0 });
  assert.match(q.text, /PRESET UP/);
  assert.match(q.text, /"rE"/);
  assert.ok(q.text.length < 140, 'short: the detail is behind More');
  assert.match(q.more, /restarts/);
  assert.match(def.sendQuestion([dump, dump]).text, /Select one memory/);
  assert.equal(def.sendQuestion([Uint8Array.of(0xb0, 1, 2)]), null);
  // library items: the presets and the settings carry their data, no message of their own (Open in editor uses it)
  const items = def.libraryItems([dump]);
  const preset = items.find((x) => x.key === '0:5');
  assert.deepEqual(preset.msgs, []);
  assert.deepEqual(preset.data, T.presetOf(T._test.demoMemory(), 5));
  assert.equal(preset.data.length, obj('preset').size);
  assert.equal(items.find((x) => x.object === 'global').data.length, obj('global').size);
  // device tests: the preset's and the memory's reads need the panel's dump; the settings are read over the tool CCs
  assert.match(obj('preset').readNeedsButton, /PRESET DOWN/);
  assert.match(obj('memory').readNeedsButton, /PRESET DOWN/);
  assert.equal(obj('global').readNeedsButton, undefined);
  // the device tests against the demo unit (its CC replies as short messages, as the unit sends them)
  const { Emitter } = await import('../js/core/emitter.js');
  const { runSelfTests, planTests } = await import('../js/devices/generic/selftest.js');
  const sim = def.simulate();
  const transport = new Emitter();
  Object.assign(transport, { input: { name: 'TherapSID' }, output: { name: 'TherapSID' } });
  const queue = []; // the replies one after another, as the unit sends them
  let pumping = false;
  const pump = () => { // all that is queued, in order, at once (one timer: no slow chain when the machine is busy)
    while (queue.length) { const m = queue.shift(); transport.emit(m[0] === 0xf0 ? 'sysex' : 'midi', Uint8Array.from(m)); }
    pumping = false;
  };
  const deliver = (b) => {
    queue.push(...(sim.handle(Uint8Array.from(b)) || []));
    if (!pumping && queue.length) { pumping = true; setTimeout(pump, 2); }
  };
  const g = {
    def, entry: { id: 'twisted-electrons-therapsid', title: 'Twisted Electrons TherapSID', model: 'TherapSID' }, ctx: { channel: 0, deviceId: 0 }, channel: 0, deviceId: 0,
    can: () => true, transport, objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); }, error: (e) => { throw e; },
    client: { s: { minGap: 0 }, pending: 0, identity: async () => { throw new Error('no reply'); }, drain: async () => {}, send: async (b) => deliver(b), sendNow: (b) => deliver(b) },
  };
  assert.deepEqual(planTests(g).filter((t) => t.button).map((t) => t.key), ['read:preset', 'read:memory', 'readback:preset', 'readback:memory', 'edit:preset']);
  const r = await runSelfTests(g, {});
  const by = (k) => r.results.find((x) => x.key === k);
  for (const k of ['read:preset', 'read:memory', 'readback:preset', 'readback:memory']) assert.equal(by(k).status, 'skip', k);
  assert.equal(by('read:global').status, 'pass', by('read:global').detail);
  assert.equal(by('readback:global').status, 'pass', by('readback:global').detail);
});

// ------------------------------------------------------------------ row 73c: older memories, as firmware 4.0 takes them
/** Firmware 1.x's dump of the first 4000 bytes (v1.9 midi.cpp sendDump): F0 64, the pairs, F7. */
const oldDump = (mem4000) => Uint8Array.from([0xf0, 0x64, ...Array.from(mem4000).flatMap((b) => [b & 0x7f, b >> 7]), 0xf7]);
const withVersion = (mem, v) => { const m = Uint8Array.from(mem); m[2] = v & 0xff; m[3] = v >> 8; return m; };

test('therapsid 73c: a current memory is read as it is; an unknown format is left alone', () => {
  const mem = T._test.demoMemory();
  const r = T.readDump(T.encodeDump(mem));
  assert.deepEqual(r.mem, mem);
  assert.equal(r.from, 5);
  assert.equal(T.dumpOrigin(T.encodeDump(mem)), '');
  const odd = withVersion(mem, 7);
  assert.deepEqual(T.upgradeMemory(odd).mem, odd, 'format 7: no step of the firmware matches it');
});

test('therapsid 73c: a firmware 1.x dump (8003 bytes) is read as 4.0 sets it up', () => {
  const src = T._test.demoMemory().subarray(0, 4000);
  const old = Uint8Array.from(src);
  for (let a = 0; a < 0x28; a++) old[a] = 0xaa; // 1.x kept no cookie or settings there
  old[0x21] = 0x5c;
  const raw = oldDump(old);
  assert.equal(raw.length, 8003);
  assert.ok(T.isOldDump(raw) && T.isAnyDump(raw) && !T.isDump(raw));
  const { mem, from, old: wasOld } = T.readDump(raw);
  assert.equal(from, null);
  assert.ok(wasOld);
  assert.equal(T.cookieOf(mem), T.COOKIE);
  assert.equal(T.versionOf(mem), 5);
  assert.deepEqual(T.settingsOf(mem), T.initSettings(), 'no cookie: every setting at its default');
  for (let n = 1; n <= 99; n++) {
    assert.deepEqual(mem.subarray(T.presetAt(n), T.presetAt(n) + 40), old.subarray(T.presetAt(n), T.presetAt(n) + 40), `preset ${n} where it was`);
    assert.equal(mem[T.extraAt(n)], 0x07, `preset ${n}'s 41st byte: the filter on for all voices (format 1 to 2)`);
  }
  assert.equal(mem[0x21], 0x5c, 'unused bytes kept as taken');
  assert.deepEqual(T.memoryProblems(mem), []);
  assert.match(T.dumpOrigin(raw), /firmware 1\.x/);
});

test('therapsid 73c: formats 1-4 are converted step by step as tsid.cpp setup() does', () => {
  const base = T._test.demoMemory();
  const S = (k) => T.SETTING.get(k);
  const odd = Uint8Array.from(base);
  for (const s of T.SETTINGS) odd[s.addr] = s.key === 'preset' ? 7 : (s.def + 1) & (s.max > 127 ? 0xff : 0x7f) || 1;
  // format 4 (3.0-3.1): the 41st byte's triangle mode (bits 3-4) becomes the TESID alternate bits; bits 5, 6 move up
  const v4 = withVersion(odd, 4);
  v4[T.extraAt(1)] = 0x07 | (1 << 3) | (1 << 5) | (1 << 6); // NES triangle, two flags
  v4[T.extraAt(2)] = 0x05 | (2 << 3); // sine saw
  v4[T.extraAt(97)] = 0x03 | (3 << 3); // mode 3: none
  let m = T.upgradeMemory(v4).mem;
  assert.equal(m[T.extraAt(1)], 0x07 | (1 << 3) | (1 << 6) | (1 << 7));
  assert.equal(m[T.extraAt(2)], 0x05 | (2 << 3));
  assert.equal(m[T.extraAt(97)], 0x03);
  assert.equal(T.versionOf(m), 5);
  assert.deepEqual(T.settingsOf(m), T.settingsOf(odd), 'format 4: the settings kept');
  // format 3 (2.5-2.7): the filter calibration to its defaults first
  m = T.upgradeMemory(withVersion(odd, 3)).mem;
  for (const k of ['cal1o', 'cal1r', 'cal2o', 'cal2r', 'cal3o', 'cal3r']) assert.equal(m[S(k).addr], S(k).def, k);
  assert.equal(m[S('bendUp').addr], odd[S('bendUp').addr]);
  // format 2 (2.0-2.4): the bend range, no arp on 1 key and the ARMSID settings to their defaults too
  m = T.upgradeMemory(withVersion(odd, 2)).mem;
  for (const k of ['bendUp', 'bendDown', 'noArp1', ...T.ARMSID_KEYS, 'cal1o']) assert.equal(m[S(k).addr], S(k).def, k);
  for (const k of ['chMaster', 'volume', 'preset', 'mwLfo1']) assert.equal(m[S(k).addr], odd[S(k).addr], `${k} kept`);
  // format 1: every 41st byte 07 first
  m = T.upgradeMemory(withVersion(odd, 1)).mem;
  for (let n = 1; n <= 99; n++) assert.equal(m[T.extraAt(n)], 0x07);
  // presets themselves are never rewritten
  for (const v of [1, 2, 3, 4]) {
    const u = T.upgradeMemory(withVersion(odd, v)).mem;
    for (let n = 1; n <= 99; n++) assert.deepEqual(u.subarray(T.presetAt(n), T.presetAt(n) + 40), odd.subarray(T.presetAt(n), T.presetAt(n) + 40));
  }
  assert.match(T.dumpOrigin(T.encodeDump(withVersion(odd, 3))), /format 3 \(firmware 2\.5-2\.7\)/);
});

test('therapsid 73c: older dumps in the library, the Memory page and the demo unit', () => {
  const old = Uint8Array.from(T._test.demoMemory().subarray(0, 4000));
  old.fill(0xff, 0, 0x28); // 1.x: no cookie, no settings there
  const raw = oldDump(old);
  assert.ok(def.recognise(raw));
  assert.match(def.describe(raw), /firmware 1\.x.*read as firmware 4\.0 converts it/);
  const items = def.libraryItems([raw]);
  assert.equal(items.length, 101);
  const whole = items[0];
  assert.ok(T.isDump(whole.msgs[0]), 'the whole memory goes as a current dump');
  assert.deepEqual(T.decodeDump(whole.msgs[0]), T.readDump(raw).mem);
  assert.match(whole.name, /converted from a firmware 1\.x memory/);
  assert.match(items[1].name, /defaults/);
  assert.deepEqual(items[2].data, T.presetOf(T.readDump(raw).mem, 1));
  assert.ok(def.sendQuestion(whole.msgs), 'the library asks for "rE" before it');
  assert.deepEqual(obj('memory').fromSyx([raw]), T.readDump(raw).mem);
  const v3 = withVersion(T._test.demoMemory(), 3);
  const items3 = def.libraryItems([T.encodeDump(v3)]);
  assert.equal(T.versionOf(T.decodeDump(items3[0].msgs[0])), 5);
  const cur = T.encodeDump(T._test.demoMemory());
  assert.equal(def.libraryItems([cur])[0].msgs[0], cur, 'a current dump is sent as it came');
  const sim = def.simulate();
  sim.handle([0xbf, 90, 4]); // the unit's own channel stays
  const ch = sim.state.mem[5];
  sim.handle(raw);
  assert.equal(T.versionOf(sim.state.mem), 5);
  assert.equal(sim.state.mem[T.extraAt(1)], 0x07);
  assert.equal(sim.state.mem[5], ch, 'the receive keeps the unit\'s MIDI channel');
});
