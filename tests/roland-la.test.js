// MT-32, CM-32L and D-110 editors with their simulator. What the units' own OSs do: roland-la-emu.test.js, roland-d110-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const IDS = ['roland-mt32', 'roland-cm32l', 'roland-d110'];
const DEFS = {};
for (const id of IDS) DEFS[id] = (await import(`../js/devices/defs/${id}.js`)).default;
const { STRUCTURES, noteName } = await import('../js/devices/defs/roland-la-common.js');
const { otherWave } = await import('../js/devices/defs/roland-la-translate.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const objOf = (id, k) => DEFS[id].objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

async function connect(id) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id, maker: 'Roland', model: id, sysex: '41' }, DEFS[id]);
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await done;
  return { g, errors, api: (key) => objectApi(g, objOf(id, key), { confirm: async () => true, toast() {} }), sim: g.transport.sim };
}
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

test('parameters: every byte of a tone but its name has one, the start values are inside the ranges', () => {
  for (const id of IDS) for (const o of DEFS[id].objects) {
    const d = o.init();
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${id} ${o.key}`);
    for (const p of o.params) { const v = readParam(d, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${id} ${o.key} ${p.label}: ${v}`); }
    if (o.key !== 'patch') continue;
    const used = new Set(o.params.flatMap((p) => Array.from({ length: p.size || 1 }, (_, i) => p.offset + i)));
    for (let i = 10; i < 246; i++) assert.ok(used.has(i), `${id}: byte ${i}`);
  }
  assert.equal(noteName(60), 'C4'); assert.equal(STRUCTURES.length, 13);
});

test('a PCM partial shows its wave, a synthesizer partial its waveform and filter', () => {
  const o = objOf('roland-d110', 'patch'); const d = o.init();
  const hidden = (label) => !!o.params.find((p) => p.section === 'p1' && p.label === label).dynamic(d).hidden;
  assert.deepEqual([hidden('WG PCM Wave'), hidden('WG Waveform'), hidden('TVF Resonance')], [true, false, false]);
  d[10] = 2;
  assert.deepEqual([hidden('WG PCM Wave'), hidden('WG Waveform'), hidden('TVF Resonance')], [false, true, true]);
  const wave = o.params.find((p) => p.label === 'WG PCM Wave');
  writeParam(d, wave, 128 + 5);
  assert.deepEqual([d[18] >> 1, d[19]], [1, 5]);
  assert.equal(wave.options[133][1], '134 Snare 3*');
  assert.equal(wave.send(133, ctx, d)[0].length, 12, 'bank and wave in one message');
});

test('connect, read, edit, store and read back on each unit', async () => {
  for (const id of IDS) {
    const { g, errors, api, sim } = await connect(id);
    assert.deepEqual(errors.map(String), [], id);
    const tone = objOf(id, 'patch');
    const names = g.slotNames.patch;
    assert.equal(names.get('0:0'), 'Demo 1', `${id}: internal tone names`);
    assert.match(g.slotNames.timbre.get('0:0'), /^a01 AcouPiano1$/);
    const d = await tone.slots.fetch(api('patch'), 1, 0);
    assert.equal(tone.name(d), 'AcouPiano1');
    tone.nameField.set(d, 'Mine');
    api('patch').send(tone.slots.store(0, 9, g.ctx, d)); await settle();
    assert.equal(await tone.slots.fetchName(api('patch'), 0, 9), 'Mine');
    const parts = objOf(id, 'performance');
    const s = await parts.fetch(api('performance'));
    const chan = parts.params.find((p) => p.section === 'part2' && p.label === 'MIDI Channel');
    writeParam(s, chan, 11); api('performance').send(chan.send(11, g.ctx, s)); await settle();
    assert.equal(sim.mem.get(0x40000 + 0x0f), 11);
    assert.equal((await parts.fetch(api('performance')))[24], 11);
    await g.disconnect?.();
  }
});

test('the partial reserves share 32 and go in one message', () => {
  const o = objOf('roland-mt32', 'performance'); const d = o.init();
  const p = o.params.find((x) => x.section === 'part0' && x.label === 'Partial Reserve');
  assert.equal(d.subarray(13, 22).reduce((a, b) => a + b, 0), 32);
  assert.equal(p.dynamic(d).max, 4);
  const [m] = p.send(4, ctx, d);
  assert.deepEqual([m.slice(5, 8), m.length - 10], [[0x10, 0, 4], 9]);
});

test('Head Library: dumps are recognised, split into objects, and filed under the right unit', async () => {
  const { importSysex } = await import('../js/core/mainlib/importers.js');
  const { splitSysex } = await import('../js/core/midi/describe.js');
  const o = objOf('roland-d110', 'performance'); const d = o.nameField.set(o.init(), 'Split Pad');
  const items = DEFS['roland-d110'].libraryItems(o.slots.store(0, 3, ctx, d).map((x) => Uint8Array.from(x)));
  assert.deepEqual(items.map((x) => [x.label, x.object, x.name]), [['Patch I-14', 'performance', 'Split Pad']]);
  assert.deepEqual(Array.from(o.fromSyx(items[0].msgs)), Array.from(d));
  const file = splitSysex(Uint8Array.from(o.toSyx(d, ctx)));
  const scores = IDS.map((id) => DEFS[id].prefer(file)).map((x) => Math.round(x * 10));
  assert.equal(scores.indexOf(Math.max(...scores)), 2, 'a patch name: the D-110');
  assert.ok(typeof importSysex === 'function');
  for (const id of IDS) assert.ok(DEFS[id].recognise(file[0]));
  // a tone of a damaged message is not taken
  const bad = Uint8Array.from(objOf('roland-mt32', 'patch').toSyx(objOf('roland-mt32', 'patch').init(), ctx)); bad[40] ^= 1;
  assert.equal(DEFS['roland-mt32'].recognise(bad.subarray(0, 250)), false);
});

test('between the units: tones exact but for the waves, which go by their counterparts as choices', () => {
  const mt = objOf('roland-mt32', 'patch'), d110 = objOf('roland-d110', 'patch'), cm = objOf('roland-cm32l', 'patch');
  const t = mt.nameField.set(mt.init(), 'Taiko');
  t[10] = 2; t[19] = 0; t[12] = 3; // partial 1: wave 1, partial 2: a saw
  const r = d110.fromCommon(mt.toCommon(t), d110.init());
  assert.equal(r.choices.length, 1);
  assert.match(r.report.approximated[0], /^Partial 1 wave 1 .*001 BsDrum1$/);
  t[19] = 21;
  assert.equal(d110.fromCommon(mt.toCommon(t), d110.init()).data[19], 35, 'wave 22 -> 036 OrgnPerc');
  const back = mt.fromCommon(d110.toCommon(d110.fromCommon(mt.toCommon(t), d110.init()).data), mt.init());
  assert.deepEqual(Array.from(back.data), Array.from(t));
  assert.deepEqual(Array.from(cm.fromCommon(mt.toCommon(t), cm.init()).data), Array.from(t), 'MT-32 to CM-32L: exact');
  t[18] = 2; assert.match(mt.fromCommon(cm.toCommon(t), mt.init()).report.approximated[0], /no counterpart/);
  for (let w = 0; w < 128; w++) { const o = otherWave('mt', 'd110', w); if (o !== null) assert.ok(o >= 0 && o < 256); }
  // parts and rhythm
  const pm = objOf('roland-mt32', 'performance'), pd = objOf('roland-d110', 'performance');
  const s = pd.fromCommon(pm.toCommon(pm.init()), pd.init());
  assert.equal(s.data[42], 127, 'all keys');
  const rm = objOf('roland-mt32', 'rhythm'), rd = objOf('roland-d110', 'rhythm');
  const k = rm.init(); k.set([64, 90, 5, 1], 48);
  const x = rd.fromCommon(rm.toCommon(k), rd.init());
  assert.equal(rd.params.find((p) => p.offset === 48).options.find(([v]) => v === x.data[48])[1], 'r15 BassDrum 1');
  assert.deepEqual([x.data[49], x.data[50]], [90, 5]);
});

test('sounds of other makers become valid tones', () => {
  const c = { model: 1, kind: 'patch', name: 'Other', voice: { mode: 'mono' }, osc: [{ wave: 'supersaw', coarse: -12, fine: 5 }, { wave: 'rom:Violin Solo', level: 0.5 }], mix: { balance: 0.2 }, filter: { type: 'hpf', cutoff: 0.5, resonance: 0.4, envDepth: -0.5, env: { attack: 0.1, decay: 0.3, sustain: 0.4, release: 0.2 } }, amp: { env: { attack: 0, decay: 0.5, sustain: 0.7, release: 0.3 } }, effects: { reverb: { type: 'Hall', level: 0.4 } }, pitch: { lfo1: 0.1, envDepth: -0.4 } };
  for (const id of IDS) {
    const o = objOf(id, 'patch'); const r = o.fromCommon(c, o.init());
    assert.equal(o.name(r.data), 'Other');
    assert.ok(r.choices.length >= 1 && r.report.dropped.length >= 2, id);
    for (const p of o.params) { const v = readParam(r.data, p); assert.ok(p.options ? p.options.some(([y]) => y === v) : v >= p.min && v <= p.max, `${id} ${p.label}`); }
  }
});
