// The Fantom-G editor with its simulator: connecting, sounds of the parts, effects, stores, samples as WAV, project files, translators.
// What the unit's own OS does with the messages: roland-fantom-g-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { parseWav } from '../js/core/wav.js';
import { smfNotes, smfTempo } from '../js/core/midi/smf.js';
import def, { _test as T } from '../js/devices/defs/roland-fantom-g.js';
import { readPhrase, readSong, songMidi, phraseMidi, phrasesOf, openFiles } from '../js/devices/defs/roland-fantom-g-songs.js';
import xv from '../js/devices/defs/roland-xv-5050.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k) => def.objects.find((o) => o.key === k);
const KINDS = Object.keys(T.BUILT);
const addr = (m) => addrToInt(parseDt1(Uint8Array.from(m), T.MODEL).addr);

async function connected() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [], sim = def.simulate();
  const quick = { ...def, simulate: () => sim, objects: def.objects.map((o) => (o.slots ? { ...o, slots: { ...o.slots, autoNames: [] } } : o)) };
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: T.id, model: 'Fantom-G', sysex: '41' }, quick);
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await done;
  return { g, sim, errors, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: () => {} }) };
}

test('Fantom-G: connecting reads what plays; a sound loads for a live or a studio part; a part of another kind says so', async () => {
  const { g, errors, api } = await connected();
  try {
    assert.deepEqual(errors, []);
    assert.deepEqual([...g.loadedKeys].sort(), ['live', 'patch', 'system']);
    for (const [k, t] of [['patch', 'live0'], ['patch', 'studio15'], ['rhythm', 'studio3'], ['sset', 'live7']]) {
      T.target[k] = t; const o = obj(k), d = await o.slots.fetch(api(k), 0, 4);
      assert.match(o.name(d), / 005$/, `${k} ${t}`);
      assert.deepEqual(await o.fetch(api(k)), d, `${k} ${t}: what plays`);
    }
    T.target.patch = 'live7';
    await assert.rejects(obj('patch').fetch(api('patch')), /part 8/i);
  } finally { for (const k of ['patch', 'rhythm', 'sset']) T.target[k] = 'live0'; g.destroy(); }
});

test('Fantom-G: every byte has at most one parameter, its first value in range and in its list, with a text', () => {
  for (const key of KINDS) {
    const o = obj(key), d = o.init(), seen = new Uint8Array(o.size), c = { ...ctx, data: { [key]: d } };
    for (const p of o.params) {
      if (!p.bank && !p.program) for (let i = 0; i < (p.nibbles || 1); i++) seen[p.offset + i]++;
      const q = { ...p, ...(p.dynamic?.(d, c) || {}) };
      if (q.hidden) continue;
      assert.ok(p.label && !/undefined|\bnull\b|dummy|reserve/i.test(p.label), `${key} ${p.section} ${p.label}`);
      const v = p.get ? p.get(d) : readParam(d, p);
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${key} ${p.section} ${p.label} ${v} in its list`); else assert.ok(v >= q.min && v <= q.max, `${key} ${p.section} ${p.label} ${v}`);
      if (q.format) for (const x of [q.min, v, q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.section} ${p.label} ${x}`);
    }
    assert.ok([...seen].every((n) => n <= 1), `${key}: byte ${[...seen].findIndex((n) => n > 1)}`);
  }
});

test('Fantom-G: a store writes only the memory and asks first; no command ever goes out', () => {
  for (const key of Object.keys(T.USER)) {
    const o = obj(key), d = o.init(), m = o.slots.store(0, 5, ctx, d), first = T.userAddress(key, 5);
    assert.ok(m.every((x) => addr(x) >= first && addr(x) < first + T.USER[key][1]), key);
    assert.match(o.slots.storeQuestion(0, 5, ctx, d), /gone at power off, unless you save the project/, key);
    const danger = Uint8Array.from([0xf0, 0x41, 0x10, ...T.MODEL, 0x12, 0x0f, 0, 0x10, 0, 1, 0x60, 0xf7]);
    assert.deepEqual(def.tidySend([danger, ...m], ctx), m); assert.equal(def.skipOnSend(danger), 'command');
  }
});

test('Fantom-G: a stored patch is there and is what the editor sent', async () => {
  const { g, api } = await connected();
  try {
    for (const key of Object.keys(T.USER)) {
      const o = obj(key), d = o.init(), i = T.USER[key][2] - 1, bank = Math.max(0, Math.ceil(T.USER[key][2] / 128) - 1), at = T.BANKS[key] ? [bank, i - bank * 128] : [0, i];
      o.setName(d, 'Kept'); api(key).send(o.slots.store(...at, g.ctx, d));
      const back = await o.slots.fetch(api(key), ...at); assert.equal(o.name(back).trim(), 'Kept', key); assert.deepEqual(back, d, key);
    }
  } finally { g.destroy(); }
});

test('Fantom-G: a multisample: one sample on a range of keys, stored, read back; nothing goes out before the store', async () => {
  const { g, sim, api } = await connected();
  try {
    const o = obj('multi'), form = { l: '2', side: 'stereo', from: '40', to: '36' }, asked = [];
    g.slotNames.sample = new Map([['0:0', 'Demo Sine'], ['0:1', 'Demo Two']]);
    const a = Object.assign(api('multi'), { form: async (_t, fields) => { asked.push(fields); return form; } });
    const before = new Map(sim.mem);
    assert.equal(await o.actions[0].run(a), true);
    assert.deepEqual(asked[0][0].options.map((x) => x.label), ['OFF', '0001 Demo Sine', '0002 Demo Two']);
    const d = a.data, of = (k, l) => { const p = o.params.find((x) => x.section === `k${k}` && x.label.startsWith(l)); return readParam(d, p); };
    assert.deepEqual([35, 36, 40, 41].map((k) => [of(k, 'Wave group ID'), of(k, 'Sample L'), of(k, 'Sample R')]), [[1, 0, 0], [2, 2, 2], [2, 2, 2], [1, 0, 0]]);
    assert.deepEqual(sim.mem, before, 'the unit has not changed');
    o.setName(d, 'Twelve letters and more'); assert.equal(o.name(d), 'Twelve lette');
    a.send(o.slots.store(0, 127, g.ctx, d));
    assert.deepEqual(await o.slots.fetch(a, 0, 127), d); assert.equal(await o.slots.fetchName(a, 0, 127), 'Twelve lette'); assert.equal(await o.slots.stored(a, 0, 127, d), true);
    const type = T.BUILT.patch.params.find((p) => p.section === 't0' && p.wave === 'type'), wave = T.BUILT.patch.params.find((p) => p.section === 't0' && p.wave === 'number'), t = T.defaults('patch');
    g.slotNames.multi = new Map([['0:127', 'Twelve lette']]);
    t[type.offset] = 3; type.after(t, 3); assert.equal(wave.dynamic(t, g.ctx).options[128][1], '128 Twelve lette');
  } finally { g.destroy(); }
});

test('Fantom-G: a user sample plays as a patch; arpeggio styles by bank, with the names of a project file', async () => {
  const { g, api } = await connected();
  try {
    const o = obj('patch'), bank = o.slots.banks().findIndex(([, l]) => l === 'SAMPLE 1-128');
    assert.equal(o.slots.banks().filter(([, l]) => /^SAMPLE/.test(l)).length, 16); assert.equal(o.slots.banks()[bank + 15][1], 'SAMPLE 1921-2000'); assert.equal(o.slots.count(bank + 15), 80); assert.equal(o.slots.writable(bank), false);
    assert.equal(o.name(await o.slots.fetch(api('patch'), bank, 2)).trim(), 'Demo Stereo');
    const p = (l) => T.BUILT.arp.params.find((x) => x.label === l), d = T.defaults('arp'), list = (l) => p(l).dynamic(d, g.ctx).options;
    assert.deepEqual([list('Style')[0], list('Variation').length], [[0, '001 NOTE VALUES'], 12]);
    d[p('Variation').offset] = 11; d[p('Style').offset] = 1; p('Style').after(d, 1);
    assert.equal(d[p('Variation').offset], 4, 'the highest variation of the new style'); assert.equal(p('Style').send(1, g.ctx, d).length, 2);
    d[p('Style bank').offset] = 1; assert.equal(list('Style')[0][1], '001');
    const file = new Uint8Array(128 * 64); for (let i = 0; i < 128; i++) file.set(Array.from(`Mine ${i}`.padEnd(16), (c) => c.charCodeAt(0)), i * 64);
    assert.deepEqual(T.readStyleNames(file).slice(0, 2), ['Mine 0', 'Mine 1']); assert.equal(T.readStyleNames(file.slice(1)), null); assert.equal(T.readStyleNames(new Uint8Array(8192).fill(200)), null);
  } finally { g.destroy(); }
});

test('Fantom-G: sounds go to the shared library and come back; a patch of the XV-5050 comes in', () => {
  for (const key of ['patch', 'rhythm', 'live', 'studio']) {
    const o = obj(key), d = o.init(); o.setName(d, 'Round trip');
    const back = o.fromCommon(o.toCommon(d), o.init()).data; assert.equal(o.name(back).trim(), 'Round trip'); assert.deepEqual(back, d, key);
  }
  const x = xv.objects.find((o) => o.key === 'patch'), r = obj('patch').fromCommon(x.toCommon(x.init()), obj('patch').init());
  assert.equal(r.data.length, obj('patch').size);
  for (const p of T.BUILT.patch.params) if (/^(MFX|Chorus|Reverb) switch$/.test(p.label) && p.section === 'common') assert.equal(readParam(r.data, p), 1, p.label);
});

test('Fantom-G: Save as WAV reads both sides of a stereo sample under its one number', async () => {
  const { g, sim, api } = await connected();
  try {
    const o = obj('sample'), said = [], files = [], asked = [], samples = sim.samples;
    assert.ok(!o.slots.banks().some(([, l]) => /CARD/.test(l)), 'no card bank');
    const a = Object.assign(api('sample'), { toast: (x) => said.push(x), confirm: async (_t, x) => { asked.push(x); return true; }, download: (b, file) => files.push([file, b]) });
    const pick = async (n) => { for (const q of [o._test.selectMsg(ctx, 2, n)].flatMap((m) => (Array.isArray(m[0]) ? m : [m]))) await g.client.send(Uint8Array.from(q)); };
    const save = o.actions.find((q) => q.label === 'Save as WAV').run;
    await pick(3);
    assert.equal(await save(a), true, said.at(-1));
    assert.match(asked.at(-1), /0\.1 s long, stereo/);
    const [file, bytes] = files.at(-1), wav = parseWav(bytes.buffer);
    assert.deepEqual([file, wav.sampleRate, wav.channels.length, wav.frames], ['Demo_Stereo.wav', 44100, 2, 5000]);
    for (const [c, n] of [[0, 3], [1, 4]]) for (const i of [0, 116, 117, 4999]) assert.equal(Math.round(wav.channels[c][i] * 32768), samples.point(n, i) & ~3, `${n} ${i}`);
    assert.equal(samples.outside, undefined);
  } finally { g.destroy(); }
});

// ------------------------------------------------------------------ project files, made here
const le = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** i) % 256), chars = (s, n) => Array.from(s.padEnd(n), (c) => c.charCodeAt(0));
const event = (gap, kind, channel, data = []) => { const e = [...le(gap, 2), kind, channel, 0, 0, 0, ...data]; return [...e, ...Array(16 - e.length).fill(0)]; };
const note = (gap, key, channel, velocity, length) => event(gap, key, channel, [velocity, ...le(length, 4), 64]);
const phraseFile = (name, events) => { const body = events.flat(); return Uint8Array.from([...chars('MPhd', 4), ...le(42, 4), 2, 0, 2, 0, ...le(480, 2), ...chars(name, 16), ...Array(20).fill(0), ...chars('MPdt', 4), ...le(body.length, 4), ...body]); };
const chunk = (id, body) => [...chars(id, 4), ...le(body.length, 4), ...body];
const track = (name, events) => chunk('STrk', [...Array(10).fill(0), ...chars(name, 16), ...events.flat()]);

test('Fantom-G: a phrase and a song of a project become MIDI files', async () => {
  const phrase = phraseFile('Bass', [event(0, 0x80, 0), note(480, 36, 9, 100, 240), event(0, 0x9b, 1, [0xb1, 7, 90]), note(1440, 40, 1, 80, 960)]);
  const p = readPhrase(phrase);
  assert.deepEqual([p.name, p.ppq, p.length, p.notes], ['Bass', 480, 1920, 2]);
  assert.deepEqual(p.events.map((e) => [e.tick, ...e.bytes]), [[0, 0x99, 36, 100], [240, 0x89, 36, 64], [480, 0xb1, 7, 90], [480, 0x91, 40, 80], [1440, 0x81, 40, 64]]);
  const head = [...Array(30).fill(0), ...chars('My song', 16)];
  const song = Uint8Array.from([...chunk('STcf', [1, 2, 3, 4]), ...chunk('SThd', head), ...track('Beat Track', [event(0, 0x82, 0, [6, 3, 120])]), ...track('Tempo Track', [event(0, 0x83, 0, [0, ...le(3000, 4), ...le(100, 4)])]),
    ...track('Bass', [event(1920, 0x80, 0), event(1920, 0x87, 0, [2, ...le(7, 2)]), event(0, 0x87, 0, [2, ...le(300, 2)])])]);
  const s = readSong(song);
  assert.deepEqual([s.name, s.tempos, s.meters, s.tracks], ['My song', [{ tick: 0, bpm: 100 }], [{ tick: 0, over: 6, under: 8 }], [{ name: 'Bass', phrases: [{ tick: 1920, number: 7 }, { tick: 3840, number: 300 }] }]]);
  assert.deepEqual(phrasesOf(s), [7, 300]);
  const mid = songMidi(s, new Map([[7, p]]));
  assert.equal(smfTempo(mid), 600000);
  assert.deepEqual(smfNotes(mid).filter((n) => n.on).map((n) => [n.channel, n.note, Math.round(n.time * 1000)]), [[9, 36, 2400], [1, 40, 3000]]);
  assert.equal(smfNotes(phraseMidi(p)).length, 4);
  const file = (name, b) => ({ name, size: b.length, arrayBuffer: async () => b.buffer }), state = { songs: [], phrases: new Map() };
  const got = await openFiles(state, [file('001My song.SVQ', song), file('0007.SVP', phrase), file('other.SVP', Uint8Array.of(1, 2, 3))]);
  assert.deepEqual([got, [...state.phrases.keys()], state.songs.length], [{ songs: 1, phrases: 1, others: ['other.SVP'] }, [7], 1]);
  for (const b of [new Uint8Array(0), new Uint8Array(100), phrase.slice(0, 57)]) { assert.equal(readPhrase(b), null); assert.equal(readSong(b), null); }
});
