// The Roland AX-Synth editor against its MIDI Implementation and tone list, and with a simulator that follows them. From documents: nothing ran in an emulator, nothing on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, rq1, dt1, intToAddr } from '../js/core/midi/roland.js';
import { COMMON_MODEL } from '../js/core/mainlib/common.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import def, { _test as T } from '../js/devices/defs/roland-ax-synth.js';
import { REGULAR } from '../js/devices/defs/roland-ax-synth-data.js';
import fx from '../js/devices/defs/roland-fantom-x.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, M = [0, 0, 0x3c], at = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const [P, S] = def.objects, par = (o, section, label) => { const p = o.params.find((x) => x.section === section && x.label.toLowerCase() === label.toLowerCase()); assert.ok(p, `${section} ${label}`); return p; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx, p) ?? {}) }), list = (out) => (Array.isArray(out?.[0]) || out?.[0] instanceof Uint8Array ? out.flatMap(list) : out?.length ? [out] : []);
const split = (bytes) => { const out = []; for (let i = 0, s = 0; i < bytes.length; i++) { if (bytes[i] === 0xf0) s = i; if (bytes[i] === 0xf7) out.push(Uint8Array.from(bytes.slice(s, i + 1))); } return out; };

async function connected(sim = def.simulate()) {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [], told = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: T.ID, model: 'AX-Synth', sysex: '41' }, { ...def, simulate: () => sim }); g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r)); await g.connect(); await done;
  return { g, sim, errors, told, api: (o) => Object.assign(objectApi(g, o), { toast: (t) => told.push(t) }) };
}

test('addresses, sizes and messages of the document', () => {
  const parts = (k) => T.BUILT[k].parts.map((p) => [p.address, p.size]);
  assert.deepEqual(parts('patch'), [['1F 00 00 00', 0x4f], ['1F 00 02 00', 0x91], ['1F 00 04 00', 0x54], ['1F 00 06 00', 0x53], ['1F 00 10 00', 0x29], ...['20', '22', '24', '26'].map((x) => [`1F 00 ${x} 00`, 0x9a])].map(([a, n]) => [at(a), n]));
  assert.deepEqual(parts('system'), [[at('01 00 00 00'), 0x34], [at('02 00 00 00'), 0x1e], [at('02 00 40 00'), 0x50]]); assert.equal(T.userAt(255), at('31 7F 00 00'));
  assert.deepEqual(Array.from(P.slots.recall(0, 0, ctx)[0]), [0xf0, 0x41, 0x10, 0, 0, 0x3c, 0x12, 1, 0, 0, 4, 87, 0, 0, 0x24, 0xf7]);
  assert.deepEqual([[0, 128], [1, 3], [2, 0]].map(([k, i]) => Array.from(P.slots.recall(k, i, ctx)[0]).slice(11, 14)), [[87, 1, 0], [66, 0, 3], [87, 64, 0]]);
  const reply = def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0]; assert.deepEqual(reply.slice(5, 14), [0x41, 0x3c, 2, 0, 0, 0, 1, 0, 0]); assert.ok(def.identity(reply)); assert.ok(!def.identity(reply.with(6, 0x18)));
  const p = par(P, 't2', 'Cutoff frequency'), d = P.init(), part = T.BUILT.patch.parts[7]; writeShown(d, p, 100, ctx); const m = parseDt1(Uint8Array.from(list(P.sendParam ? P.sendParam(p, 100, d, ctx) : p.send(100, ctx, d))[0]), M); assert.deepEqual([addrToInt(m.addr), Array.from(m.data)], [at('1F 00 24 00') + p.offset - part.offset, [100]]); assert.equal(p.offset - part.offset, 0x49);
});

test('the tone list has the 256 names of the manual at their buttons', () => {
  assert.equal(REGULAR.length, 256); assert.ok(REGULAR.every((n) => n && n.length <= 13)); assert.deepEqual([0, 127, 128, 136, 171, 255].map((i) => REGULAR[i]), ['AX Saw Lead', 'Santur Stack', '80s Brass 1', '106 Brass', '106 Strings', 'Sweet Keys']);
  const tone = par(S, 'setup', 'Tone'), d = S.init(), o = shown(tone, d).options; assert.equal(o.length, 264); assert.equal(o[33][1], '034 Synth lead 2, 2: Theramax 1'); assert.equal(o[256][1], 'SuperNATURAL: Violin'); assert.equal(o[263][1], 'Special: Jazz Scat');
  tone.set(d, o[129][0]); assert.deepEqual(Array.from(d.slice(4, 7)), [87, 1, 1]); assert.deepEqual(Array.from(tone.send(0, ctx, d)).slice(7, 14), [1, 0, 0, 4, 87, 1, 1]);
});

test('every byte has one parameter in range; what the document reserves is not offered', () => {
  for (const o of [P, S]) {
    const d = o.init(), seen = new Uint8Array(o.size);
    for (const p of o.params) {
      for (let i = 0; i < (p.nibbles || p.size || 1); i++) seen[p.offset + i]++; const q = shown(p, d); if (q.hidden) continue; assert.ok(p.label && !/undefined|reserved/i.test(p.label), p.label);
      const v = readParam(d, p), { min, max } = paramRange(q); if (q.options) assert.ok(q.options.some(([x]) => x === v), `${p.section} ${p.label} ${v}`); else assert.ok(v >= min && v <= max, `${p.section} ${p.label} ${v}`);
      for (const x of q.options ? [] : [min, max]) assert.doesNotMatch(String(formatParam(q, x)), /undefined|NaN/, p.label); if (/output assign/i.test(p.label)) assert.ok(q.options.every(([, s]) => /^(MFX|A|1|2|TONE)$/.test(s)), p.label);
    }
    assert.ok(seen.every((n) => n === 1), `${o.key}: byte ${seen.findIndex((n) => n !== 1)}`);
  }
  const d = P.init(), max = (s, l) => paramRange(shown(par(P, s, l), d)).max, of = (s, l) => shown(par(P, s, l), d).options; assert.deepEqual([max('t0', 'Delay time'), max('t0', 'LFO1 rate'), of('common', 'Ctrl 1 dest 1').at(-1), of('mfx', 'MFX type').length, of('mfx', 'Chorus type').length, of('mfx', 'Reverb type').length], [127, 127, [33, 'MFX4'], 79, 3, 5]);
  assert.ok(!of('common', 'Ctrl 1 source').some(([, s]) => /SYS|TEMPO|---/.test(s))); assert.deepEqual(of('mfx', 'MFX control 1 source').at(-1), [97, 'AFT']); assert.deepEqual(of('t0', 'Wave group type'), [[1, 'INT']]);
  assert.deepEqual(shown(par(S, 'setup', 'D Beam assign'), S.init()).options.at(-1), [93, 'CC95']);
});

test('a patch is one of the Fantom-X, place for place', () => {
  const theirs = new Map(fx.objects.find((o) => o.key === 'patch').params.map((p) => [`${p.section} ${p.key}`, p])); assert.equal(theirs.size, P.params.length); assert.equal(fx.objects.find((o) => o.key === 'patch').size, P.size);
  for (const p of P.params) { const q = theirs.get(`${p.section} ${p.key}`); assert.deepEqual([p.offset, p.nibbles, p.label], [q.offset, q.nibbles, q.label], p.key); }
});

test('connected: reads what plays, reads names and tones, stores with a look at the memory, plays what cannot be edited', async () => {
  const { g, sim, errors, told, api } = await connected(), a = api(P); assert.deepEqual(errors, []); assert.equal(P.name(await P.fetch(a)).trim(), 'AX Saw Lead');
  const d = await P.slots.fetch(a, 0, 200); assert.equal(P.name(d).trim(), REGULAR[200]); assert.equal(await P.slots.fetchName(a, 0, 255), 'Sweet Keys'); assert.deepEqual([4, 5, 6].map((i) => sim.mem.get(T.SETUP + i)), [87, 1, 72]);
  P.nameField.set(d, 'My lead'); const w = par(P, 't0', 'Cutoff frequency'); writeShown(d, w, 33, ctx); for (const m of P.slots.store(0, 9, ctx, d)) sim.handle(Uint8Array.from(m)); assert.equal(await P.slots.stored(a, 0, 9, d), true); assert.equal((await P.slots.fetch(a, 0, 9))[w.offset], 33);
  sim.closed = true; for (const m of P.slots.store(0, 10, ctx, d)) sim.handle(Uint8Array.from(m)); assert.equal(await P.slots.stored(a, 0, 10, d), false); assert.match(told.at(-1), /Nothing was stored/);
  for (const m of P.slots.recall(1, 0, ctx)) sim.handle(Uint8Array.from(m)); await assert.rejects(P.fetch(a), /SuperNATURAL: Violin plays now/); await assert.rejects(P.slots.fetch(a, 2, 1), /Only regular tones/); assert.deepEqual([P.slots.writable(0), P.slots.writable(1), P.slots.readable(2)], [true, false, false]); g.destroy();
});

test('the complete dump: system and 256 tones, block by block; each part goes back', () => {
  const sim = def.simulate(), steps = fullDumpSteps(def, ctx); assert.equal(steps.length, 258); const back = []; let n = 0;
  for (const s of steps) for (const m of split(s.bytes(ctx))) { const r = sim.handle(m); assert.equal(r.length, 1); assert.equal(parseDt1(Uint8Array.from(r[0]), M).data.length, addrToInt(Array.from(m.slice(11, 15)))); back.push(Uint8Array.from(r[0])); n++; } assert.equal(n, 3 + 257 * 9);
  const items = def.libraryItems(back); assert.equal(items.length, 258); assert.deepEqual(items.slice(1, 3).map((x) => [x.object, x.label, x.name.trim()]), [['patch', 'Regular tone 001', 'AX Saw Lead'], ['patch', 'Regular tone 002', 'AX Sync Lead']]);
  const d = P.fromSyx(items[200].msgs); assert.equal(P.name(d).trim(), REGULAR[199]); assert.deepEqual(P.fromSyx(split(P.toSyx(d, ctx))), d); assert.ok(S.fromSyx(items[0].msgs)); assert.equal(P.fromSyx(items[0].msgs), null);
  assert.deepEqual(P.receive(Uint8Array.from(dt1(M, 0x10, intToAddr(T.TEMP), [65])), d)[0], 65); assert.ok(def.isRequest(Uint8Array.from(rq1(M, 0x10, intToAddr(T.TEMP), 12)))); assert.match(def.describe(Uint8Array.from(P.toSyx(d, ctx).slice(0, 93))), /Tone that plays/);
});

test('the shared library: its own sounds come back whole; others keep the waves of the editor and say so', () => {
  const d = P.init(); P.nameField.set(d, 'Mine'); writeShown(d, par(P, 't0', 'Wave number L (mono)'), 321, ctx); writeShown(d, par(P, 't0', 'Cutoff frequency'), 64, ctx); const c = P.toCommon(d), own = P.fromCommon(c, P.init()); assert.deepEqual(own.data, d); assert.match(c.osc[0].wave, /^ax-synth-wave:/);
  const o = { model: COMMON_MODEL, name: 'Other', osc: [{ wave: 'square', on: true }, { wave: 'saw', on: true }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.25 } }, base = P.init(); writeShown(base, par(P, 't0', 'Wave number L (mono)'), 55, ctx); const r = P.fromCommon(o, base), rep = r.report ?? r;
  assert.equal(readParam(r.data, par(P, 't0', 'Wave number L (mono)')), 55); assert.equal(readParam(r.data, par(P, 't1', 'Wave group type')), 1); assert.equal(readParam(r.data, par(P, 't0', 'Cutoff frequency')), 64); assert.ok(rep.dropped.some((s) => /names no wave/.test(s))); assert.doesNotMatch(JSON.stringify(rep.approximated ?? []), /OSC \d/);
});
