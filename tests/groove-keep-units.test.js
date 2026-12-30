// Groove editors that read by themselves and keep it (js/devices/generic/groove/keep.js), each with its own simulator:
// Machinedrum, Monomachine, Sirius, Rave-O-Lution, D-10, Venom, V50, DSR-1000.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { keepOf } = await import('../js/devices/generic/groove/keep.js');
const { GenericContext } = await import('../js/devices/generic/module.js');
const { grooveApi } = await import('../js/devices/generic/views/groove-common.js');
const { view: patternView } = await import('../js/devices/generic/views/groove-pattern.js');
const { view: songView } = await import('../js/devices/generic/views/groove-song.js');
const wait = (ms = 20) => new Promise((r) => { setTimeout(r, ms); });
const until = async (f, what = '') => { for (let i = 0; i < 1600; i++) { if (f()) return; await wait(5); } assert.fail(`waited in vain ${what}`); };

async function connect(file, id) {
  const def = (await import(`../js/devices/defs/${file}.js`)).default, errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 60000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id, maker: '', model: id }, def);
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await Promise.race([done, wait(4000)]);
  const sent = [], was = g.transport.send.bind(g.transport); g.transport.send = (b, ...x) => { if (b[0] !== 0xf8) sent.push([...b]); return was(b, ...x); };
  return { g, def, errors, sent, api: grooveApi(g, def) };
}
const show = (V, g, def) => { const root = document.createElement('div'), v = V(root, g, def); return { root, end: () => v.destroy() }; };

/** The page reads what it shows once; page again, no message. */
async function once({ g, def, sent }, V, kept) {
  let p = show(V, g, def); await until(kept, 'the first read'); await wait(60); p.end();
  const n = sent.length; p = show(V, g, def); await wait(80); p.end();
  return sent.slice(n);
}
for (const [file, id] of [['elektron-machinedrum', 'elektron-machinedrum'], ['elektron-monomachine', 'elektron-monomachine']]) test(`${id}: reads by itself, keeps, and Play chooses the pattern after one question`, async () => {
  const u = await connect(file, id), { g, def, api, sent } = u, P = def.groove.patterns, S = def.groove.songs;
  const here = await P.current(api), again = await once(u, patternView, () => P.open(api, here.bank, here.index));
  assert.ok(again.every((m) => m[6] === 0x70), 'only the question what is open');
  await once(u, songView, () => [...Array(32)].some((_, i) => S.open(api, i)));
  assert.equal(await S.pattern(api, 100, { held: true }), null);
  const n = sent.length, i = (here.index + 1) % 16; await S.pattern(api, 16 * here.bank + i); assert.ok(sent.length > n); assert.ok(P.open(api, here.bank, i));
  const picks = () => sent.filter((m) => m[6] === 0x57).map((m) => m[7]); let asked = 0; const yes = { ...api, confirm: async () => { asked++; return true; } };
  assert.equal(await P.play(yes, here.bank, i), true); assert.deepEqual(picks(), [], 'only looked at');
  assert.equal(await P.play({ ...api, confirm: async () => false }, here.bank, i, { start: true }), false); assert.deepEqual(picks(), []);
  assert.equal(await P.play(yes, here.bank, i, { start: true }), true); assert.equal(await P.play(yes, here.bank, i, { start: true }), true);
  await P.play(yes, here.bank, here.index, { playing: true }); assert.equal(asked, 1);
  // the kit the unit plays, changed here and not stored: asked again, then read again
  const key = file.endsWith('drum') ? 'kit' : 'multi', o = def.objects.find((x) => x.key === key), d = await o.fetch(api); g.setObjectData(key, d, { fromUnit: true });
  await P.play(yes, here.bank, i, { playing: true }); assert.equal(asked, 1); g.setObjectData(key, await o.fetch(api), { fromUnit: true });
  const e = Uint8Array.from(g.objectData[key]); e[20] ^= 1; g.setObjectData(key, e); await P.play(yes, here.bank, here.index, { playing: true }); assert.equal(asked, 2);
  sent.length = 0; await P.play(yes, here.bank, i, { playing: true }); await P.play(yes, here.bank, here.index, { playing: true });
  assert.deepEqual(picks(), [16 * here.bank + i, 16 * here.bank + here.index]);
  assert.deepEqual(u.errors, []);
});
for (const id of ['quasimidi-sirius', 'quasimidi-raveolution']) test(`${id}: motifs and songs`, async () => {
  const u = await connect(id, id), { g, def, api, sent } = u, P = def.groove.patterns, S = def.groove.songs;
  assert.ok((await once(u, patternView, () => P.open(api, 0, 0))).every((m) => m[5] !== 0x77), 'at most the names of the percussion set');
  assert.deepEqual(await once(u, songView, () => S.open(api, 0)), []);
  assert.equal(P.play, undefined);
  if (!def.groove.live) return;
  const p = show(patternView, g, def), n = sent.length, solo = () => p.root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'S')[0], mutes = () => sent.slice(n).filter((m) => m[0] === 0xf0).map((m) => m.slice(-3, -1));
  solo().click(); await wait(60); assert.equal(sent.length - n, 6, 'solo mutes the other six parts');
  solo().click(); await wait(60); assert.equal(sent.length - n, 12); assert.equal(mutes().length, 12); assert.equal(g.grooveState.pattern.dirty, false);
  p.end(); assert.deepEqual(u.errors, []);
});
test('roland-d10: patterns and track', async () => {
  const u = await connect('roland-d10', 'roland-d10'), { def, api } = u, P = def.groove.patterns;
  assert.deepEqual(await once(u, patternView, () => P.open(api, 'U', 0)), []);
  assert.deepEqual(await once(u, songView, () => def.groove.songs.open(api, 0)), []);
  assert.equal(await def.groove.songs.pattern(api, 3, { held: true }), null); assert.deepEqual(u.errors, []);
});
test('m-audio-venom: a pattern only with Get (nothing says what a read does to the one that plays), then kept', async () => {
  const u = await connect('m-audio-venom', 'm-audio-venom'), P = u.def.groove.patterns, b = P.banks[0][0], n = u.sent.length;
  const p = show(patternView, u.g, u.def); await wait(80); p.end(); assert.equal(u.sent.length, n); assert.match(p.root.textContent, /Stop the pattern on the Venom, then select Get/);
  await P.read(u.api, b, 0); assert.ok(P.open(u.api, b, 0)); assert.deepEqual(u.errors, []);
});
test('yamaha-v50: the rhythm memory once for all; a song of the sequencer only with Get', async () => {
  const u = await connect('yamaha-v50', 'yamaha-v50'), { g, def, api, sent } = u, P = def.groove.patterns, S = def.groove.songs;
  g.grooveState = { ...g.grooveState, pattern: undefined };
  await assert.rejects(P.read(api, 's', 0, { auto: true }), (e) => /^Select Get to read this song/.test(e.hint)); const k = sent.length;
  const p = show(patternView, g, def); await wait(100); if (P.banks[0][0] === 's') assert.equal(sent.length, k, 'nothing is asked'); p.end();
  await P.read(api, 'r', 3); const n = sent.length; assert.ok(P.open(api, 'r', 7)); assert.ok(S.open(api, 0)); assert.match(P.age(api, 'r', 7).text, /^Read/); assert.match(S.age(api, 0).text, /^Read/);
  assert.equal(sent.length, n);
  const e = P.open(api, 'r', 7), o = P.open(api, 'r', 8); await P.write(api, 'r', 7, { ...e, events: e.events.slice(0, 1) });
  assert.equal(P.open(api, 'r', 7).events.length, Math.min(1, e.events.length)); assert.deepEqual(P.open(api, 'r', 8), o);
  await P.read(api, 's', 0); assert.ok(P.open(api, 's', 0)); assert.deepEqual(u.errors, []);
});
test('yamaha-dsr1000: only its panel sends; Get listens again', async () => {
  const u = await connect('yamaha-dsr1000', 'yamaha-dsr1000'), { g, def, api } = u, P = def.groove.patterns;
  const p = show(patternView, g, def); await wait(80); assert.match(p.root.textContent, /Select Get, then on the DSR-1000 hold MIDI MODE/); assert.equal(P.open(api, 0, 0), null); p.end();
  await P.read(api, 0, 0); assert.ok(P.open(api, 0, 3)); assert.match(P.age(api, 0, 3).text, /^Read [^,]*$/);
  g.transport.sim.state.pattern[3].fill(0, 10, 20); await P.read(api, 0, 3); assert.deepEqual(u.errors, []);
});

// ---- units whose memory the device file keeps (def.groove.batch)
const whole = { 'alesis-sr16': (g, d) => !d.groove.patterns.unread({ g }), 'casio-rz1': (g, d) => !d.groove.patterns.unread({ g }), 'yamaha-ry30': (g, d) => !d.groove.patterns.unread({ g }), 'yamaha-rx11': (g, d) => !d.groove.patterns.unread({ g }), 'roland-td8': (g, d) => !d.groove.patterns.unread({ g }) };
for (const [id, read] of Object.entries(whole)) test(`${id}: the first page reads the memory, once; an edit made before stays`, async () => {
  const u = await connect(id, id), { g, def, api } = u, P = def.groove.patterns, S = def.groove.songs, b = P.banks[0][0];
  assert.equal(P.unread(api), true);
  const p = P.open(api, b, 1) ?? P.empty(b, 1); P.keep(api, b, 1, { ...p, events: [] });
  const waits = def.groove.batch.pending(api).length;
  assert.deepEqual(await once(u, patternView, () => read(g, def)), []);
  assert.ok(def.groove.batch.pending(api).length >= waits, 'the edit is still there');
  assert.deepEqual(await once(u, songView, () => S.open(api, 0)), []); assert.deepEqual(u.errors, []);
});
for (const [id, song] of [['arturia-drumbrute', false], ['behringer-rd8', true], ['simmons-portakit', false], ['korg-electribe2', false], ['korg-phase8', false]]) test(`${id}: the pattern shown is read by itself, once`, async () => {
  const u = await connect(id, id), { def, api } = u, P = def.groove.patterns, b = P.banks.at(id === 'korg-electribe2' ? 1 : 0)[0];
  if (id === 'korg-electribe2') { show(patternView, u.g, def).end(); await wait(60); Object.assign(u.g.grooveState.pattern, { bank: b, index: 0 }); }
  assert.deepEqual(await once(u, patternView, () => (P.unread ? !P.unread(api, b, 0) : u.g.grooveState?.pattern && P.open(api, u.g.grooveState.pattern.bank, u.g.grooveState.pattern.index))), []);
  if (song) assert.deepEqual(await once(u, songView, () => def.groove.songs.open(api, 0)), []);
  assert.deepEqual(u.errors, []);
});
for (const id of ['korg-es1', 'korg-esx1', 'korg-emx1']) test(`${id}: a stored pattern only with Get (it selects it on the unit); songs by themselves; Play goes to the pattern`, async () => {
  const u = await connect(id, id), { g, def, api, sent } = u, P = def.groove.patterns;
  await assert.rejects(P.read(api, 0, 3, { auto: true }), (e) => /^Select Get to read this pattern\. The .* then goes to it/.test(e.hint)); assert.equal(sent.length, 0);
  assert.deepEqual(await once(u, songView, () => def.groove.songs.open(api, 0)), []);
  assert.equal(def.groove.songs.pattern(api, 5, { held: true }), null);
  const n = sent.length, pc = () => sent.slice(n).filter((m) => m[0] !== 0xf0 && m.some((x) => (x & 0xf0) === 0xc0)).length, a = { ...api, confirm: async () => true };
let asked = ''; a.confirm = async (_t, text) => { asked = text; return true; };
  assert.equal(await P.play(a, 'E', 0, { start: true }), true); assert.equal(pc(), 0);
  await P.play(a, 0, 3, { start: true }); assert.equal(pc(), 1); assert.match(asked, /Asked once until you disconnect/); asked = '';
  await P.play(a, 0, 3, { start: true }); assert.equal(pc(), 2, 'the dial may have moved: the message goes at every Start'); assert.equal(asked, '');
  const o = def.objects.find((x) => x.key === 'pattern'), d = o.init(); o.sendParam(o.params[0], 1, d, g.ctx);
  await P.play(a, 0, 3, { start: true }); assert.match(asked, /not written/, 'an edit made here: asked again'); asked = '';
  await P.play(a, 0, 3, { start: true }); assert.equal(asked, '');
  keepOf(g).old(); await P.play(a, 0, 3, { start: true }); assert.match(asked, /not written/, 'disconnected: asked again');
});
test('units that send only from their panel, or whose read changes something, are left alone and say why', async () => {
  for (const id of ['akai-xr10', 'cheetah-md16', 'jomox-xbase09', 'kawai-r100', 'boss-dr880', 'alesis-dm10', 'yamaha-rx5', 'yamaha-rx21', 'roland-tr909']) {
    const u = await connect(id, id), n = u.sent.length, p = show(patternView, u.g, u.def); await wait(60);
    assert.equal(u.sent.length, n, id); assert.match(p.root.textContent, /Not read yet/, id); p.end();
  }
});
test('casio-rz1: the complete dump holds the patterns, the songs and the samples, in the form the unit takes back', async () => {
  const { runFullDump, fullDumpSteps } = await import('../js/devices/generic/fulldump.js'), M = await import('../js/devices/defs/casio-rz1-memory.js');
  const { g, def } = await connect('casio-rz1', 'casio-rz1'), sim = g.transport.sim.state;
  const run = await runFullDump({ transport: g.transport, client: g.client, ctx: g.ctx }, fullDumpSteps(def)), got = run.results.map((r) => r.messages);
  assert.deepEqual(got.map((l) => l.length), [1, 1]);
  assert.deepEqual([...M.memoryOf(got[0][0])], [...sim.memory]); assert.deepEqual([...M.memoryOf(got[1][0])], [...sim.samples]);
  assert.ok(got.every((l) => def.recognise(l[0]) && [0x20, 0x24].includes(l[0][5])));
});
test('roland-mc303: without a copy of the memory, the user pattern and the song shown are read, once', async () => {
  const u = await connect('roland-mc303', 'roland-mc303'), { def, api } = u, P = def.groove.patterns;
  assert.equal(P.open(api, 'U', 0), null);
  assert.deepEqual(await once(u, patternView, () => P.open(api, 'U', 0)), []);
  assert.deepEqual(await once(u, songView, () => def.groove.songs.open(api, 0)), []); assert.deepEqual(u.errors, []);
});
