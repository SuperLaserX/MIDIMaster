// The engines of a unit inside its one editor (js/devices/engines.js): the table, what the choice offers for every answer of a
// unit, the questions each unit is asked, the old ids of the engines, and the shell's choice (js/shell/app.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
const { ENGINES, hostOf, listedId, listedIds, listedOnly, enginesOf, engineOf, engineFor, engineChoices, runningNote } = await import('../js/devices/engines.js');
const { DEVICES, getDevice, loadDef } = await import('../js/devices/registry.js');
const { ENGINES: S8 } = await import('../js/devices/defs/roland-system8-plugouts.js');
const { default: system1 } = await import('../js/devices/defs/roland-system1.js');
const { default: system1m } = await import('../js/devices/defs/roland-system1m.js');
const { default: system8 } = await import('../js/devices/defs/roland-system8.js');
const { default: xt } = await import('../js/devices/defs/roland-vsynthxt.js');
const { default: vsynth } = await import('../js/devices/defs/roland-vsynth.js');
const { default: vc1 } = await import('../js/devices/defs/roland-vsynthxt-vc1.js');
const { ASK_TYPE, ASK_PLUGOUT, isQuestion, answerTo, readRecord } = await import('../js/devices/defs/roland-system1-plugouts.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { underHost } = await import('../js/devices/identify.js');
const hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(' ');
const labels = (c) => c.list.map((x) => x.label);
const u8 = (a) => Uint8Array.from(a);
const slot = (n, model, name, more = {}) => ({ place: `PLUG-OUT ${n}`, bank: n, model, name, version: 0x100, empty: model === 0xffff, ...more });

test('the table: every id is an editor, stands under one unit, and carries the number and name of its engine', async () => {
  let n = 0;
  for (const [host, t] of Object.entries(ENGINES)) {
    assert.ok(getDevice(host)?.hasDef && !getDevice(host).host, host);
    assert.equal(new Set(t.engines.map((e) => e.key)).size, t.engines.length);
    const def = await loadDef(host);
    assert.equal(typeof def.engines?.find, 'function', host);
    for (const e of t.engines) {
      if (e.id) { assert.ok(getDevice(e.id)?.hasDef, e.id); assert.equal((await loadDef(e.id)).engines, def.engines, e.id); } else assert.ok(await def.variant({ engine: e.key }) !== def);
      if (e.model !== undefined) assert.equal(S8[e.name]?.model ?? 5, e.model, e.name);
    }
  }
  for (const d of DEVICES) if (d.host) { n++; assert.equal(d.host, hostOf(d.id)); assert.ok(engineOf(d.id)); }
  assert.equal(n, 12);
  assert.equal(listedOnly(DEVICES).length, DEVICES.length - 12);
  assert.equal(hostOf('roland-vsynth-xt-vc1'), 'roland-vsynth-xt');
  assert.equal(engineOf('roland-vsynth-xt-vc1', 'roland-vsynth').note, 'Checked on the V-Synth XT only.');
  assert.equal(enginesOf('roland-vsynth-gt'), null, 'its system has neither');
  assert.equal(enginesOf('toString'), null);
});

test('old ids: lists show the unit once, in the place of the first; an engine keeps its own id', () => {
  assert.deepEqual(listedIds(['roland-system8-sh101', 'korg-m1', 'roland-system8', 'roland-system8-sh2', 'roland-vsynth-xt-vc2']), ['roland-system8', 'korg-m1', 'roland-vsynth-xt']);
  assert.equal(listedId('korg-m1'), 'korg-m1');
  assert.ok(getDevice('roland-system8-sh101').openable);
  const found = underHost({ id: 'roland-vsynth-xt-vc2', title: 'x', how: 'identity', alternatives: ['roland-vsynth-xt', 'roland-vsynth-xt-vc1', 'roland-d50'] });
  assert.deepEqual([found.id, found.engine, found.title, found.alternatives], ['roland-vsynth-xt', 'roland-vsynth-xt-vc2', 'Roland V-Synth XT', ['roland-d50']]);
  assert.equal(underHost({ id: 'roland-system8-sh2', how: 'request', alternatives: [] }).engine, undefined, 'every engine of the SYSTEM-8 answers the same');
  assert.deepEqual(underHost({ id: null, title: 'Roland device', alternatives: ['roland-system8-sh2', 'roland-system8'] }).alternatives, ['roland-system8']);
});

test('the choice: no, one and three PLUG-OUTs, the same twice, an unknown one, no answer, demo mode', () => {
  const H = 'roland-system8', of = (places, more = {}) => engineChoices(H, { found: places && { places }, connected: true, ...more });
  const none = of([slot(1, 0xffff, ''), slot(2, 0xffff, ''), slot(3, 0xffff, '')]);
  assert.deepEqual(labels(none), ['SYSTEM-8']); assert.ok(none.canShowAll); assert.equal(none.reason, '');
  const one = of([slot(1, 0xffff, ''), slot(2, 1, 'SH-101')]);
  assert.deepEqual(labels(one), ['SYSTEM-8', 'PLUG-OUT 2: SH-101']); assert.deepEqual([one.list[1].id, one.list[1].bank], ['roland-system8-sh101', 2]);
  const three = [slot(1, 6, 'JUPITER-8'), slot(2, 7, 'JUNO-106'), slot(3, 3, 'SYSTEM-100')];
  assert.deepEqual(labels(of(three)), ['SYSTEM-8', 'PLUG-OUT 1: JUPITER-8', 'PLUG-OUT 2: JUNO-106', 'PLUG-OUT 3: SYSTEM-100']);
  const all = of(three, { all: true });
  assert.equal(all.list.length, 10); assert.equal(all.list.filter((x) => /\(not installed\)$/.test(x.label)).length, 6);
  const twice = of([slot(1, 2, 'SH-2'), slot(3, 2, 'SH-2')], { current: 'sh2', place: 'PLUG-OUT 3' });
  assert.deepEqual(labels(twice), ['SYSTEM-8', 'PLUG-OUT 1: SH-2', 'PLUG-OUT 3: SH-2']); assert.equal(twice.current, 'sh2@PLUG-OUT 3');
  assert.equal(new Set(twice.list.map((x) => x.value)).size, 3);
  for (const odd of [slot(2, 77, 'NEW ONE'), slot(2, 1, 'SH-2'), slot(2, 9, '')]) { // unknown, and number and name disagree
    const c = of([odd]);
    assert.match(labels(c)[1], /^PLUG-OUT 2: .*\(no editor\)$/); assert.ok(c.list[1].off); assert.equal(c.list.length, 11, 'then all are offered'); assert.equal(c.canShowAll, false);
  }
  for (const c of [of(null), engineChoices(H, {}), engineChoices(H, { demo: true, connected: true })]) { assert.equal(c.list.length, 10); assert.match(c.reason, /all engines are listed/); assert.ok(!labels(c).some((l) => /not installed/.test(l))); }
  assert.match(of(null).reason, /did not say/); assert.match(engineChoices(H, {}).reason, /No unit/); assert.match(engineChoices(H, { demo: true }).reason, /Demo/);
  // an old link to an engine that is not installed still shows it
  const old = of([slot(1, 6, 'JUPITER-8')], { current: 'sh101' });
  assert.deepEqual([old.current, labels(old).at(-1)], ['sh101', 'SH-101 (not installed)']);
  assert.equal(engineFor(H, { model: 1, name: 'sh-101 ' })?.key, 'sh101');
});

test('the choice for the V-Synths: three applications in every XT; the first V-Synth names a card only when it answers or on request', () => {
  assert.deepEqual(labels(engineChoices('roland-vsynth-xt', { found: { running: 'vc1' }, connected: true })), ['V-Synth', 'VC-1 (D-50)', 'VC-2 (Vocal Designer)']);
  assert.deepEqual(labels(engineChoices('roland-vsynth', { connected: true })), ['V-Synth']); assert.ok(engineChoices('roland-vsynth', {}).canShowAll);
  assert.deepEqual(labels(engineChoices('roland-vsynth', { found: { running: '' }, connected: true })), ['V-Synth']);
  const card = engineChoices('roland-vsynth', { found: { running: 'vc2' }, connected: true });
  assert.deepEqual(labels(card), ['V-Synth', 'VC-2 (Vocal Designer)']); assert.match(card.list[1].note, /XT only/);
  assert.equal(engineChoices('roland-vsynth', { all: true }).list.length, 3);
  assert.equal(runningNote('roland-vsynth-xt', { running: 'vc1' }, '', 'V-Synth XT'), 'The V-Synth XT runs VC-1 (D-50). Select V-Synth on its V-CARD screen to use this page.');
  assert.equal(runningNote('roland-vsynth-xt', { running: 'vc1' }, 'vc1', 'V-Synth XT'), ''); assert.equal(runningNote('roland-vsynth-xt', undefined, '', 'x'), '');
  // the PLG100-XG: no message tells whether it is fitted, so it is offered on request
  const plg = Object.keys(ENGINES).filter((h) => ENGINES[h].engines.some((e) => e.id === 'yamaha-plg100xg'));
  assert.deepEqual(plg, ['yamaha-motif-es', 'yamaha-motif-es-rack', 'yamaha-s90es', 'yamaha-s90', 'yamaha-motif-rack', 'yamaha-cs6x', 'yamaha-cs6r', 'yamaha-s80'], 'the units whose own manuals name the board');
  for (const h of plg) {
    assert.deepEqual([engineChoices(h, { connected: true }).list.length, engineChoices(h, { connected: true }).canShowAll], [1, true], h);
    const card = engineChoices(h, { all: true }).list[1];
    assert.equal(card.label, 'PLG100-XG'); assert.match(card.note, /not checked with the board/);
    assert.equal(!!card.ownPort, !/cs6|s80/.test(h), h); assert.match(card.note, card.ownPort ? /own: select that port on the Connect page/ : /port of the unit/);
  }
  assert.equal(engineChoices('korg-m1'), null);
});

/** A client that keeps what is asked; answer(bytes) -> the raw answers. */
function asked(answer, more = {}) {
  const sent = [];
  return { sent, client: { async request(b, o) {
    sent.push(hex(b));
    const messages = [];
    for (const raw of answer(u8(b)) || []) { const m = { raw }; if (o.collect(m, raw)) messages.push(m); }
    if (!messages.length) throw new Error('No reply');
    return { messages };
  } }, ctx: { deviceId: 0x10 }, ...more };
}
const dt = (addr, data) => { const b = [...addr, ...data]; return u8([0xf0, 0x41, 0x10, 0, 0, 0x7e, 0x12, ...b, (128 - (b.reduce((s, v) => s + v, 0) & 127)) & 127, 0xf7]); };
const nib = (v, n = 4) => Array.from({ length: n }, (_, i) => (v >> (4 * (n - 1 - i))) & 15);
const record = (model, version, name) => [0, 0, 0, 0, 0, 0, 0, 0, ...nib(model), ...nib(version), ...Array.from({ length: 16 }, (_, i) => nib(name.charCodeAt(i) || 0, 2)).flat()];

test('SYSTEM-1: two fixed questions, each once; every answer', async () => {
  assert.equal(hex(ASK_TYPE), 'f0 41 10 00 00 7e 12 70 00 02 00 00 0e f7'); assert.equal(hex(ASK_PLUGOUT), 'f0 41 10 00 00 7e 12 70 00 01 00 00 0f f7');
  const unit = (type, rec) => asked((b) => (isQuestion(b) ? [b[9] === 2 ? dt([0x71, 0, 2, 0], [type]) : dt([0x71, 0, 1, 0], rec)] : []));
  for (const [def, host, type] of [[system1, 'roland-system1', 0], [system1m, 'roland-system1m', 1]]) {
    for (const e of ENGINES[host].engines) {
      const g = unit(type, record(e.model, 0x107, e.name)), found = await def.engines.find(g);
      assert.deepEqual(g.sent, [hex(ASK_TYPE), hex(ASK_PLUGOUT)]);
      assert.deepEqual([found.places.length, found.places[0].model, found.places[0].name, found.places[0].version, found.text], [1, e.model, e.name, 0x107, '']);
      assert.deepEqual(labels(engineChoices(host, { found, connected: true })), [ENGINES[host].own, `PLUG-OUT: ${e.label}`]);
    }
  }
  const empty = await system1.engines.find(unit(0, [0, 0, 0, 0, 0, 0, 0, 0, ...Array(40).fill(15)]));
  assert.ok(empty.places[0].empty); assert.match(empty.text, /^No PLUG-OUT in the SYSTEM-1/); assert.deepEqual(labels(engineChoices('roland-system1', { found: empty, connected: true })), ['SYSTEM-1']);
  const other = await system1.engines.find(unit(0, record(6, 0x108, 'JUPITER-8')));
  assert.match(other.text, /no words for the PLUG-OUT "JUPITER-8"/); assert.equal(engineChoices('roland-system1', { found: other, connected: true }).list.length, 7);
  assert.equal(await system1.engines.find(unit(2, record(1, 1, 'SH-101'))), null, 'a SYSTEM-8 answers'); assert.equal(await system1.engines.find(unit(0, [...record(1, 1, 'SH-101').slice(0, 47), 16])), null, 'an odd record');
  await assert.rejects(system1.engines.find(asked(() => []))); await assert.rejects(system1.engines.find(unit(0, record(1, 1, 'SH-101').slice(1))), 'a short record');
  const bad = dt([0x71, 0, 2, 0], [0]); bad[12] ^= 1; assert.equal(answerTo(ASK_TYPE, bad, 1), null, 'checksum'); assert.equal(answerTo(ASK_PLUGOUT, dt([0x71, 0, 2, 0], [0]), 1), null, 'the answer to the other question');
  assert.equal(readRecord([]), null);
});

test('SYSTEM-1: nothing else of address 70 leaves, by hand, from a file or from the Branch Library', () => {
  const others = [dt([0x70, 0x10, 0, 0], [1]), dt([0x70, 0x20, 0, 0], [0]), dt([0x70, 0x30, 0, 9], [0, 1, 2]), dt([0x70, 0x30, 2, 0], [0]), dt([0x70, 0, 2, 0], [0, 0]), dt([0x70, 0, 2, 0], []), dt([0x70, 0, 2, 0], [1]), dt([0x70, 0, 1, 0], [1]),
    dt([0x70, 0, 0, 0], [0]), dt([0x70, 0, 2, 3], [0]), u8([...ASK_TYPE].map((v, i) => (i === 2 ? 0x11 : v))), u8([...ASK_TYPE].map((v, i) => (i === 6 ? 0x11 : v))), u8([...ASK_TYPE].map((v, i) => (i === 12 ? 0x0f : v)))];
  for (const def of [system1, system1m]) {
    for (const m of others) { assert.equal(isQuestion(m), false, hex(m)); assert.match(def.neverSend(m) || '', /address 70/, hex(m)); assert.ok(def.skipOnSend(m), hex(m)); }
    for (const q of [ASK_TYPE, ASK_PLUGOUT]) { assert.equal(def.neverSend(q), null); assert.match(def.skipOnSend(q), /PLUG-OUTs and updates/, 'a question has no place in a library'); }
    assert.equal(def.neverSend(u8([0xf0, 0x43, 0x10, 0x70, 0xf7])), null);
  }
});

test('SYSTEM-1: the page of a PLUG-OUT has the same data and sends the same bytes as the SYSTEM-1 page', async () => {
  const old = system1.objects[0];
  for (const e of ENGINES['roland-system1'].engines) {
    const def = await system1.variant({ engine: e.key }), o = def.objects[0];
    assert.equal(await system1.variant({ engine: e.key }), def, 'made once'); assert.equal(system1.variant({}), system1); assert.equal(system1.variant({ engine: 'toString' }), system1);
    assert.deepEqual([o.key, o.size, o.params.map((p) => p.key)], [old.key, old.size, old.params.map((p) => p.key)]);
    for (const k of ['fetch', 'receive', 'toSyx', 'fromSyx', 'init', 'toCommon', 'fromCommon', 'sendAll']) assert.equal(o[k], old[k], k);
    assert.equal(o.slots.store, old.slots.store); assert.equal(o.slots.recall, old.slots.recall); assert.deepEqual(o.slots.banks.map(([b]) => b), [8, 9, 10, 11, 12, 13, 14, 15]);
    const rows = e.key === 'system8' ? null : new Map(S8[e.name].rows.map((r) => [r[1], r])); // the SYSTEM-8 has the ranges of its own editor
    o.params.forEach((p, i) => {
      const q = old.params[i], [name, , , , low, high] = rows?.get(p.address) || [p.label, 0, 0, 0, p.min, p.max];
      assert.ok(p.label && p.group, p.key);
      for (const v of [p.min, p.max]) {
        const d = old.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${e.name} ${p.key}`);
        assert.deepEqual(p.send(v, {}, d), q.send(readParam(d, q), {}, d), p.key); assert.deepEqual(Array.from(p.send(v, {}, d)).slice(7, 11).reduce((s, b) => s * 128 + b, 0), 3 * 128 ** 3 + (p.address >> 7) * 128 + (p.address & 127));
      }
      if (p.options === undefined && low >= 0) assert.deepEqual([p.min, p.max], [low, high], `${e.name} ${name}: the range of the plug-in`);
      assert.equal(!!p.hidden, low === high, name);
    });
    const shown = o.params.filter((p) => !p.hidden), sections = new Set(o.sections.map((s) => s.key));
    assert.ok(shown.every((p) => sections.has(p.section) && o.layout.some((c) => c.group === p.group)), 'every value has its place');
    assert.equal(o.layout.length, new Set(o.layout.map((c) => c.group)).size);
    // the engine's own texts; the values it reads nowhere are together, without texts
    for (const p of shown.filter((x) => x.options && x.section !== 'rest')) { const vs = p.options.map(([v]) => v); assert.deepEqual([Math.min(...vs), Math.max(...vs), vs.length], [p.min, p.max, p.max - p.min + 1], `${e.name} ${p.key}`); assert.ok(p.options.every(([, t]) => t && t === t.trim()), p.key); }
    const ext = shown.filter((p) => /^ext\d/.test(p.key)); assert.equal(ext.filter((p) => p.section !== 'rest').length, { system100: 23, system8: 40 }[e.key] || 0, `${e.name}: EXTEND values in use`);
    assert.ok(shown.filter((p) => p.section === 'rest').every((p) => !p.options));
    const trig = o.params.find((p) => p.key === 'lfoKey').options.map(([, t]) => t);
    assert.deepEqual(trig, { sh101: ['GATE', 'LFO', 'G+TRIG'], sh2: ['GATE', 'LFO', 'G+TRIG', 'LFO+G'], system100: ['GATE', 'LFO', 'TRIG'], promars: ['OFF', 'ON'], system8: ['OFF', 'ON'] }[e.key]);
    if (e.key === 'system8') { const d = old.init(), key = (k) => o.params.find((p) => p.label === k), texts = () => key('LFO WAVE').dynamic(d).options[0][1]; const one = texts(); writeParam(d, key('LFO VARIATION'), 1); assert.notEqual(texts(), one, 'the waves of the other variation'); }
  }
});

test('SYSTEM-8: the slot records, asked as before', async () => {
  const names = { 1: [6, 'JUPITER-8'], 3: [6, 'JUPITER-8'] };
  const g = asked((b) => { const a = b.slice(7, 11); if (a[2] === 2 && a[3] === 0) return [dt([0x71, 0, 2, 0], [2])]; if (a[2] === 2) return [dt([0x71, 0, 2, 3], [4])]; const s = b[11]; return [dt([0x71, 0, 1, 0], names[s] ? record(names[s][0], 0x108, names[s][1]) : [0, 1, 3, 2, 0, 0, 0, 0, ...Array(40).fill(15)])]; });
  const found = await system8.engines.find(g);
  assert.deepEqual(g.sent.map((m) => m.slice(21, 35)), ['70 00 02 00 00', '70 00 02 03 00', '70 00 01 00 00', '70 00 01 00 01', '70 00 01 00 02', '70 00 01 00 03']);
  assert.deepEqual(labels(engineChoices('roland-system8', { found, connected: true })), ['SYSTEM-8', 'PLUG-OUT 1: JUPITER-8', 'PLUG-OUT 3: JUPITER-8']);
  assert.equal(system8.engines.needs, 'sysex');
});

test('V-Synth XT: the identity settles it; the VC-1 is asked only when no identity came, with its own device ID', async () => {
  const id = (...b) => u8([0xf0, 0x7e, 0x10, 6, 2, 0x41, ...b, 0xf7]), quiet = asked(() => []);
  const run = (raw) => xt.engines.find({ ...quiet, identityReply: raw });
  assert.deepEqual(await run(id(0x53, 1, 0, 0, 1, 0, 0, 0)), { running: '' }); assert.deepEqual(await run(id(0x0d, 2, 0, 0, 0, 0, 0, 0)), { running: 'vc2' }); assert.equal(await run(id(0x10, 1, 0, 0, 0, 0, 0, 0)), null);
  assert.equal(quiet.sent.length, 0); assert.equal(vsynth.engines, xt.engines);
  const stored = { value: { deviceId: 0 } }, g = asked((b) => (b[3] === 0x14 ? [u8([0xf0, 0x41, b[2], 0x14, 0x12, 0, 0, 0, 5, 0x7b, 0xf7])] : []), { deviceId: 0x10, entry: getDevice('roland-vsynth-xt'), host: { settings: { device: (x) => { assert.equal(x, 'roland-vsynth-xt-vc1'); return stored; } } } });
  assert.deepEqual(await xt.engines.find(g), { running: 'vc1' });
  assert.deepEqual(g.sent, [hex(vc1.requests[0].bytes({ deviceId: 0 }))], 'the read its own page starts with; not device ID 10h');
  assert.equal(await xt.engines.find(asked(() => [], { entry: getDevice('roland-vsynth-xt-vc1'), deviceId: 3 })), null);
});

// ------------------------------------------------------------ the generic module and the shell
async function open(id, { found, demo = false, value = {}, handler } = {}) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { Emitter } = await import('../js/core/emitter.js');
  const entry = getDevice(id), def = await loadDef(id), sets = [];
  const transport = Object.assign(new Emitter(), { input: { name: 'A' }, output: { name: 'A' }, send() {}, access: {} });
  const engines = { host: hostOf(id) || id, key: '', found, set(f) { this.found = f; sets.push(f); } };
  const g = new GenericContext({ demo, transport, useTransport(t) { this.transport = t; }, engines, shell: new Emitter(), settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 20, bytesPerSecond: 1e6 } } }, device: { value, update() {} }, setBusy() {}, setStatus() {}, setOnline() {}, error: (e) => { throw e; } }, entry, { ...def, engines: { ...def.engines, find: handler || def.engines.find } });
  return { g, sets, engines };
}

test('the generic module asks once for the open ports, again on request, never in demo mode', async () => {
  let n = 0;
  const { g, sets, engines } = await open('roland-system1', { handler: async () => { n++; return { places: [] }; } });
  assert.equal(n, 0, 'nothing at opening');
  await g.askEngines(); await g.askEngines(); assert.equal(n, 1); await g.askEngines(true); assert.equal(n, 2); assert.equal(sets.length, 2);
  engines.found = null; await g.askEngines(); assert.equal(n, 2, 'no answer: not asked again by itself'); engines.found = undefined; await g.askEngines(); assert.equal(n, 3, 'other ports');
  const failing = await open('roland-system1', { handler: async () => { throw new Error('No reply'); } }); assert.equal(await failing.g.askEngines(), false); assert.deepEqual(failing.sets, [null]);
  const demo = await open('roland-system1', { demo: true, handler: async () => { n++; } }); await demo.g.askEngines(true); assert.equal(n, 3);
  g.destroy(); failing.g.destroy(); demo.g.destroy();
});

test('V-Synth XT: while the unit runs another application, the page opened reads nothing', async () => {
  let reads = 0;
  for (const [running, expected] of [['vc1', 0], ['', 1]]) {
    const { g } = await open('roland-vsynth-xt', { handler: async () => ({ running }) });
    reads = 0; g.def = { ...g.def, objects: [{ key: 'system', label: 'System', autoLoad: true, init: () => new Uint8Array(1), fetch: async () => { reads++; return new Uint8Array(1); } }], connectTasks: [] };
    await g.loadStandard(); assert.equal(reads, expected, running); g.destroy();
  }
});

test('shell: an old id opens the unit at that engine; the choice keeps the ports, not the device ID of a V-Synth engine; a running job stays', async () => {
  const { Shell } = await import('../js/shell/app.js');
  const { Settings, storedDevice } = await import('../js/core/settings.js');
  kept.clear();
  const s = Object.create(Shell.prototype), gone = []; s._handlers = new Map(); s.settings = new Settings(); s.real = s.transport = { input: { name: 'Hub in' }, output: { name: 'Hub' }, access: {} }; s.demo = false; s.renderNav = () => {}; s.go = (h) => gone.push(h);
  let job = null;
  const show = (id, page = 'patch', host = null) => { s._engineHost = host; s._enginePlace = null; s.page = page; s.device = { entry: getDevice(id), page, instance: { context: { get job() { return job; }, def: { engines: { find() {} } } } }, host: { device: s.settings.device(id, { channel: 0, deviceId: getDevice(id).defaultDeviceId ?? null }) } }; };
  const choices = () => engineChoices(s.engineHost(), { found: s.enginesFound(s.engineHost()), current: s.engineKey(s.engineHost()), all: true, connected: true });
  const pick = (key) => s.chooseEngine(choices().list.find((x) => x.key === key));
  show('roland-system8-sh101');
  assert.equal(s.engineHost(), 'roland-system8'); assert.equal(s.engineKey('roland-system8'), 'sh101'); assert.equal(s.deviceTitle('roland-system8-sh101', 'x'), 'Roland SYSTEM-8, SH-101'); assert.equal(s.deviceTitle('korg-m1', 'Korg M1'), 'Korg M1');
  const row = s.engineRow(); assert.match(row.textContent, /SH-101/); assert.equal(s.navHead(s.device.entry).textContent.startsWith('RolandSYSTEM-8'), true);
  // another engine: the open ports win over remembered ones; the channel of its own stays
  s.settings.device('roland-system8-sh2').update({ input: 'old', output: 'old', channel: 5 });
  s.device.host.device.update({ channel: 2, deviceId: 0x11, speed: { port: 'Hub', sendGap: 3 } });
  await pick('sh2'); assert.deepEqual(gone, ['#/d/roland-system8-sh2/patch']);
  const v = storedDevice('roland-system8-sh2'); assert.deepEqual([v.input, v.output, v.channel, v.deviceId, v.speed.sendGap], ['Hub in', 'Hub', 5, 0x11, 3]);
  // a place of the unit opens on its slot
  s._engines = { host: 'roland-system8', input: 'Hub in', output: 'Hub', found: { places: [slot(3, 7, 'JUNO-106')] } };
  await pick('juno106'); assert.equal(storedDevice('roland-system8-juno106').views.patch.bank, 3); assert.deepEqual(s._pick, { id: 'roland-system8-juno106', host: 'roland-system8', place: 'PLUG-OUT 3' });
  s.transport = s.real = { ...s.real, output: { name: 'Other' } }; assert.equal(s.enginesFound('roland-system8'), undefined, 'another port: not known');
  // a running dump keeps its engine
  gone.length = 0; job = { title: 'Complete dump' }; await pick('sh2'); assert.deepEqual(gone, []); job = null;
  // V-Synth XT: three device IDs of their own
  show('roland-vsynth-xt'); s.device.host.device.update({ deviceId: 0x12 }); await pick('vc1'); assert.equal(gone.pop(), '#/d/roland-vsynth-xt-vc1/patch'); assert.equal(storedDevice('roland-vsynth-xt-vc1').deviceId, undefined); assert.equal(storedDevice('roland-vsynth-xt-vc1').output, 'Other');
  // chosen in the first V-Synth, it stays under that unit
  show('roland-vsynth'); await pick('vc2'); assert.equal(s._pick.host, 'roland-vsynth'); show('roland-vsynth-xt-vc2', 'patch', s._pick.host); assert.equal(s.engineHost(), 'roland-vsynth'); assert.match(s.engineRow().textContent, /Checked on the V-Synth XT only/); show('roland-vsynth-xt-vc2'); assert.equal(s.engineHost(), 'roland-vsynth-xt');
  // a board with a MIDI port of its own: neither takes the ports of the other; without a port yet, its Connect page opens
  s.transport = s.real = { ...s.real, input: { name: 'Hub in' }, output: { name: 'Hub' } };
  show('yamaha-s90es'); s.device.host.device.update({ input: 'Hub in', output: 'Hub' }); await pick('plgxg');
  assert.deepEqual([gone.pop(), storedDevice('yamaha-plg100xg').output], ['#/d/yamaha-plg100xg/intro', undefined]); assert.equal(s._pick.host, 'yamaha-s90es');
  s.settings.device('yamaha-plg100xg').update({ output: 'Hub 3' }); await pick('plgxg'); assert.deepEqual([gone.pop(), storedDevice('yamaha-plg100xg').output], ['#/d/yamaha-plg100xg/patch', 'Hub 3']);
  show('yamaha-plg100xg', 'parts', 'yamaha-s90es'); s.transport = s.real = { ...s.real, output: { name: 'Hub 3' } }; assert.equal(s.deviceTitle('yamaha-plg100xg', 'x'), 'Yamaha S90 ES, PLG100-XG');
  await pick(''); assert.deepEqual([gone.pop(), storedDevice('yamaha-s90es').output], ['#/d/yamaha-s90es/parts', 'Hub']);
  // in a unit with one port the board takes it
  show('yamaha-cs6x'); await pick('plgxg'); assert.equal(storedDevice('yamaha-plg100xg').output, 'Hub 3');
  // SYSTEM-1: a view of the same device
  let again = 0; s.reopenDevice = async () => { again++; }; show('roland-system1'); gone.length = 0; await pick('sh101'); assert.deepEqual([again, gone.length, storedDevice('roland-system1').engine, s.engineKey('roland-system1')], [1, 0, 'sh101', 'sh101']);
  await pick(''); assert.equal(storedDevice('roland-system1').engine, ''); show('korg-m1'); assert.equal(s.engineRow(), null);
});

test('start page: Recent shows a unit once; Continue leads to the engine', async () => {
  const { keepStartCards } = await import('../js/shell/home.js');
  const { earlyContent } = await import('../js/shell/early.js');
  kept.clear(); kept.set('midimaster.recent', JSON.stringify(['roland-system8-sh101', 'roland-system8', 'korg-m1'])); keepStartCards('x');
  const c = earlyContent('#/'); assert.deepEqual(c.recent.map((d) => [d.id, d.model]), [['roland-system8', 'SYSTEM-8'], ['korg-m1', 'M1']]);
  assert.deepEqual([c.go.hash, c.go.text], ['#/d/roland-system8-sh101', 'Continue: SYSTEM-8, SH-101']); assert.deepEqual(JSON.parse(kept.get('midimaster.recent')).length, 3, 'the kept list is not changed');
});
