// Yamaha CS6x, CS6R and S80 (from their Data Lists): messages, every setting, sounds by name, memories, the dump and the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const UNITS = await Promise.all(['cs6x', 'cs6r', 's80'].map(async (n) => (await import(`../js/devices/defs/yamaha-${n}.js`)).default)), [CS6X, CS6R, S80] = UNITS, NAMES = ['CS6x', 'CS6R', 'S80'];
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const object = (def, key) => def.objects.find((o) => o.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, label, start = '') => o.params.find((p) => p.label === label && p.key.startsWith(start)), text = (p, d) => formatParam(shown(p, d), readParam(d, p));
/** Its own pages, without those of the plug-in boards (yamaha-plg-an.test.js, yamaha-plg-dx.test.js). */
const mine = (def) => def.objects.filter((o) => def.format.KIND[o.key]);
function open(def) {
  const sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { match, collect, complete }) => {
    const messages = handle(b).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
    if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : messages[0];
  };
  return { sim, handle, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach(handle) } };
}

test('CS6x: its messages as the Data List prints them', () => {
  const F = CS6X.format, b = F.bulk(ctx, [0x40, 0, 0], [1, 2, 3]);
  assert.deepEqual(F.ask(ctx, [0x0e, 0x08, 5]), [0xf0, 0x43, 0x20, 0x64, 0x0e, 0x08, 5, 0xf7]);
  assert.deepEqual(F.change({ deviceId: 2 }, [0x41, 1, 6], [36]), [0xf0, 0x43, 0x12, 0x64, 0x41, 1, 6, 36, 0xf7]);
  assert.deepEqual(b, [0xf0, 0x43, 0, 0x64, 0, 3, 0x40, 0, 0, 1, 2, 3, (-(3 + 0x40 + 6)) & 127, 0xf7]);
  for (const [i, v] of [[1, 0x41], [3, 0x6b], [12, 1]]) { const x = Uint8Array.from(b); x[i] = v; assert.equal(F.parseBulk(x), null); }
  UNITS.forEach((def, i) => { const [id] = def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)); assert.deepEqual(id, [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x5c + i, 3, 0, 0, 0, 1, 0xf7]); assert.deepEqual([...def.identity.family, ...def.identity.model], id.slice(6, 10)); });
});

test('CS6x: the byte counts of the bulk table; what each of the three has', () => {
  const size = (def, base) => def.format.BLOCK[base].len, F = CS6X.format;
  for (const [base, n] of Object.entries({ '000000': 60, '002000': 20, 300000: 68, 300100: 24, 300200: 25, 300300: 22, 300400: 34, 300500: 10, 301000: 20, 302000: 68, 310000: 37, 320000: 16, 407000: 56, 400000: 13, 400500: 30, 400600: 14, 410000: 13, 410020: 29, 420000: 27, 430000: 48, 440000: 8, 440040: 6, 460000: 7, 470000: 18, 470020: 12, 480000: 3, 490000: 8, '4a0000': 8, '4c1000': 35, '4c2000': 68 })) assert.equal(size(CS6X, base), n, base);
  assert.deepEqual(F.KIND.performance.blocks.map((b) => b.addr.join('.')).slice(-8), ['49.64.0', '49.80.0', '49.96.0', '49.97.0', '50.0.0', '50.1.0', '50.2.0', '50.3.0']);
  const tabs = (def) => object(def, 'performance').sections.map((s) => s.key);
  assert.ok(tabs(CS6X).includes('zones') && tabs(CS6X).includes('clips')); assert.ok(!tabs(CS6R).includes('zones') && tabs(CS6R).includes('clips')); assert.ok(tabs(S80).includes('zones') && !tabs(S80).includes('clips'));
  assert.deepEqual(UNITS.map((d) => !!param(object(d, 'system'), 'Velocity curve')), [true, false, true]); assert.deepEqual(UNITS.map((d) => param(object(d, 'voice'), 'Wave', 'e1_').options.length), [480, 480, 554]);
  assert.deepEqual(UNITS.map((d) => { const o = object(d, 'system'); return text(param(o, 'Start with'), o.init()); }), ['Voice (internal)', 'Voice (internal)', 'Voice (preset 1)']);
});

UNITS.forEach((def, u) => {
  const F = def.format, name = NAMES[u];
  test(`${name}: objects; every setting has a page`, () => {
    assert.deepEqual(mine(def).map((o) => o.key), ['voice', 'drum', 'performance', 'remote', 'system']);
    for (const o of mine(def)) {
      assert.deepEqual(o.fromSyx(list(o.toSyx(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []);
      assert.deepEqual(o.sections.filter((s) => s.key !== 'keys' && !o.params.some((p) => p.section === s.key)), []);
    }
    for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
    assert.ok(def.fromDocs && def.unitSetup.length === 6 && def.coverage.includes('not checked on a unit'));
  });

  test(`${name}: every setting goes into the unit; both ends`, () => {
    let n = 0;
    for (const o of mine(def)) {
      const { sim, handle, api } = open(def), d = o.init();
      F.toMessages(o.key, ctx, d, F.KIND[o.key].header).forEach(handle);
      const l = o.params.filter((p) => o.key !== 'drum' || !/^k\d/.test(p.key) || /^k(0|72)_/.test(p.key)), all = [...l.filter((p) => p.effectType), ...l.filter((p) => !p.effectType)];
      for (const end of [-1, 0]) for (const p of all) {
        const v = shown(p, d);
        if (v.hidden) continue;
        const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
        writeShown(d, p, x, ctx); api.send(o.sendParam(p, x, d, {}));
        assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); assert.ok(String(formatParam(shown(p, d), x)).length, p.key); n++;
      }
      assert.deepEqual(d, Uint8Array.from(sim.mem.edit[o.key]), o.key);
    }
    assert.ok(n > 3000, String(n));
  });

  test(`${name}: memories, the dump and its parts`, async () => {
    const o = open(def);
    for (const x of mine(def)) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
    for (const x of mine(def).filter((q) => q.slots)) for (const [bank] of x.slots.banks.filter(([b]) => x.slots.writable(b))) {
      const n = x.slots.count(bank), d = x.setName(x.init(), 'Kept');
      x.slots.store(bank, n - 1, ctx, d).forEach(o.handle);
      assert.deepEqual(await x.slots.fetch(o.api, bank, n - 1), d, `${x.key} ${bank}`);
    }
    const steps = fullDumpSteps(def), msgs = [];
    for (const s of steps) { const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
    const all = def.libraryItems(msgs), want = 2 * 128 + 4 + 128 + 64 + 2 * 64 + 1;
    assert.equal(all.length, want); assert.equal(new Set(all.map((x) => x.key)).size, want); assert.ok(all.every((x) => x.object));
    assert.deepEqual([...new Set(steps.map((s) => s.group))], ['System', 'Voices (Voice mode)', 'Memory card, voices (Voice mode)', 'Drum voices (Voice mode)', 'Performances (Performance mode)', 'Memory card, performances (Performance mode)', 'Plug-in boards (Voice mode)']);
  });

  test(`${name}: a preset is read while it plays, with its name before`, async () => {
    const { api } = open(def), sent = [], send = api.send; api.send = (m) => { sent.push(...list(m)); send(m); };
    for (const [key, bank, i, select] of [['voice', 1, 5, [63, 1]], ['drum', 0x20, 2, [63, 32]]]) {
      const o = object(def, key); sent.length = 0;
      assert.equal(o.slots.writable(bank), false); assert.equal((await o.slots.fetch(api, bank, i)).length, o.size); assert.deepEqual(sent, [[0xb0, 0, select[0]], [0xb0, 32, select[1]], [0xc0, i]]); assert.ok(o.slots.names(bank)[i].length > 2);
    }
    assert.equal(object(def, 'voice').slots.names(8), null);
  });
});

test('CS6x, CS6R, S80: a unit answers for the mode it is in; reads go one after the other', async () => {
  for (const def of UNITS) {
    const o = open(def), { request } = o.api.g.client, VOICE = [0x0f, 0x1f, 0x2f, 8, 9, 0x18, 0x19, 0x28, 0x29]; let mode = 'performance', busy = 0, most = 0, asked = 0;
    // [SW7] of the Data List: voices in Voice mode, performances in Performance mode, the system in both
    o.api.g.client.request = async (b, x) => { asked++; if (b[4] === 0x0e && VOICE.includes(b[5]) !== (mode === 'voice')) throw new Error('no reply'); most = Math.max(most, ++busy); await new Promise((r) => { setTimeout(r, 2); }); busy--; return request(b, x); };
    assert.deepEqual(def.objects.filter((x) => x.autoLoad).map((x) => x.key), ['system'], 'what loads by itself answers in both modes');
    const voice = object(def, 'voice'), perf = object(def, 'performance'), good = ['performance', 'system'].map((k) => object(def, k).fetch(o.api));
    await assert.rejects(voice.fetch(o.api), /in Voice mode and try again/); await Promise.all(good); await assert.rejects(voice.slots.fetch(o.api, 8, 3), /Voice mode/); assert.equal((await perf.slots.fetch(o.api, 0x40, 3)).length, perf.size);
    mode = 'voice'; most = 0; const n = asked, sent = [], { send } = o.api; o.api.send = (m) => { sent.push([asked - n, busy]); send(m); };
    const [a, b, c] = await Promise.all([voice.fetch(o.api), voice.slots.fetch(o.api, 1, 5), object(def, 'drum').fetch(o.api)]); assert.deepEqual([a.length, b.length, c.length], [voice.size, voice.size, object(def, 'drum').size]);
    assert.equal(most, 1); assert.deepEqual(sent, [[1, 0]], 'a preset is selected when the read before it is done'); assert.equal(voice.name(b), voice.name((await voice.slots.fetch(o.api, 1, 5))));
    await assert.rejects(perf.fetch(o.api), /in Performance mode and try again/); assert.match(perf.slots.note(), /^Reading and storing need Performance mode/); assert.match(voice.slots.note(), /^Reading and storing need Voice mode on the unit\. A preset is read/);
  }
});

test('CS6x: sounds, arpeggios, destinations and effects by name; what a choice hides', () => {
  const o = object(CS6X, 'voice'), d = o.init(), at = (label, k) => param(o, label, k);
  assert.equal(text(at('Type', '407000'), d), '001 Sq: UpOct1'); assert.equal(text(at('Wave', 'e1_'), d), '001 Pf: Grand'); assert.equal(at('Wave', 'e1_').options.length, 480);
  const type = at('Insertion 1 type'), dest = at('Set 1 moves'); writeShown(d, type, type.options.find(([, t]) => /Chorus 1/.test(t))[0], ctx);
  const names = Object.fromEntries(shown(dest, d).options); assert.match(names[4], /^Insertion 1: [A-Z]/); assert.equal(names[30], 'Common LFO speed'); assert.equal(names[33], 'Portamento time'); assert.equal(names[59], 'Filter cutoff'); assert.equal(names[61], 'HPF cutoff'); assert.equal(Object.keys(names).length, 62);
  const filter = at('Type', 'e1_430000'), hidden = (label) => !!shown(at(label, 'e1_430000'), d).hidden; writeShown(d, filter, 0, ctx); assert.deepEqual(['HPF cutoff', 'Resonance'].map(hidden), [false, false]); writeShown(d, filter, 12, ctx); assert.deepEqual(['HPF cutoff', 'Resonance'].map(hidden), [true, true]);
  const s = object(CS6X, 'system'), moves = param(s, 'Knob A moves').options; assert.deepEqual([moves[1][1], moves[26][1], moves[40][1], moves[45][1], moves[51][1], moves.length], ['EQ low gain', 'Reverb return', 'Chorus to reverb', 'Tempo', 'Resonance', 52]);
  const q = object(CS6X, 'performance'), e = q.init(), bank = param(q, 'Bank', 'p1_'), program = param(q, 'Program', 'p1_'); writeShown(e, bank, 63 << 7, ctx); assert.equal(shown(program, e).options[0][1], '001 Grand'); writeShown(e, bank, 63 << 7 | 32, ctx); assert.deepEqual([shown(program, e).options.length, shown(program, e).options[7][1]], [8, '008 8o8 Kit']);
  assert.deepEqual(list(q.sendParam(program, 3, e, ctx)).length, 1); assert.equal(q.sendParam(bank, 0, e, ctx).length, 3);
  assert.deepEqual([0, 1, 15].map((i) => text(param(q, 'Receive channel', `p${i + 1}_`), e)), ['1', '2', '16']);
});

test('CS6x: a drum key that plays a voice shows its own settings only and sends its bank and program as one item', () => {
  const o = object(CS6X, 'drum'), d = o.init(), k = (label) => param(o, label, 'k3_'), hidden = (label) => !!shown(k(label), d).hidden;
  assert.deepEqual(['Wave', 'Bank', 'Program', 'Random pan', 'LPF cutoff', 'Level'].map(hidden), [false, true, true, false, false, false]);
  writeShown(d, k('Sound'), 1, ctx); assert.deepEqual(['Wave', 'Bank', 'Program', 'Random pan', 'LPF cutoff', 'Level'].map(hidden), [true, false, false, true, true, false]);
  writeShown(d, k('Bank'), 63 << 7 | 8, ctx); writeShown(d, k('Program'), 9, ctx); assert.deepEqual(o.sendParam(k('Program'), 9, d, ctx), [0xf0, 0x43, 0x10, 0x64, 0x47, 3, 8, 63, 8, 9, 0xf7]);
});

test('CS6x: a new effect type goes with the settings the editor shows', () => {
  const o = object(CS6X, 'voice'), d = o.init(), p = param(o, 'Chorus type'); writeShown(d, p, p.options.at(-1)[0], ctx); const sent = o.sendParam(p, 0, d, ctx);
  assert.equal(sent.length, 11); const { sim, api } = open(CS6X); api.send(o.toSyx(o.init(), ctx)); api.send(sent); assert.deepEqual(Uint8Array.from(sim.mem.edit.voice), d);
});

test('CS6x: a sound without the blocks of a plug-in board is whole, one without an element is not', () => {
  const F = CS6X.format, o = object(CS6X, 'performance'), all = o.toSyx(o.init(), ctx).map((x) => Uint8Array.from(x)), without = (test) => F.objectsIn(all.filter((m) => { const x = F.parseBulk(m); return !test(x.addr); }))[0].whole;
  assert.equal(without(() => false), true); assert.equal(without((a) => a[0] === 0x31 && a[1] >= 0x60), true); assert.equal(without((a) => a[0] === 0x31 && a[1] === 3), false);
});

test('CS6x, CS6R, S80: sounds through the shared model, whole among the three', () => {
  for (const key of ['voice', 'drum', 'performance']) for (const from of UNITS) for (const to of UNITS) {
    const A = object(from, key), B = object(to, key), d = A.setName(A.init(), 'Travels'), pan = param(A, 'Pan', { voice: 'e1_', drum: 'k0_', performance: 'p1_' }[key]); d[pan.offset] = 100;
    const r = B.fromCommon(A.toCommon(d)); assert.equal(r.data.length, B.size); assert.equal(B.name(r.data), 'Travels'); assert.equal(r.data[param(B, 'Pan', pan.key.slice(0, 3)).offset], 100); if (from === to) assert.deepEqual(r.data, d);
  }
  const s = object(S80, 'voice'), d = s.init(), w = param(s, 'Wave', 'e1_'); writeShown(d, w, 550, ctx); const r = object(CS6X, 'voice').fromCommon(s.toCommon(d)); assert.equal(readParam(r.data, param(object(CS6X, 'voice'), 'Wave', 'e1_')), 1); assert.match(r.report.approximated.join(), /1 wave/);
  const c = object(CS6X, 'voice').toCommon(object(CS6X, 'voice').init()); delete c.extra; const back = object(CS6X, 'voice').fromCommon({ ...c, osc: [{ wave: 'saw' }, { wave: 'square', coarse: 12 }] });
  assert.equal(back.data[object(CS6X, 'voice').params.find((p) => p.key.endsWith('400000_01_b0')).offset], 3); assert.match(text(param(object(CS6X, 'voice'), 'Wave', 'e1_'), back.data), /Saw2/);
});

test('CS6x, CS6R, S80: the pages of the PLG150-VL, PLG150-AN and PLG150-DX: the part the unit fixes, its voice through the plug-in voice or part', () => {
  UNITS.forEach((def, u) => {
    const hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' '), F = def.format, an = object(def, 'plgan'), dx = object(def, 'plgdx');
    const fresh = (part) => { const data = { remote: F.init('remote'), performance: F.init('performance'), plgan: an.init(), plgdx: dx.init() }; for (const o of [an, dx]) data[o.key][o.params.find((p) => p.key === 'assign').offset] = part; return { deviceId: 0, data }; };
    for (const o of [an, dx]) { const p = o.params.find((x) => x.key === 'assign'); assert.deepEqual(p.options.map(([v]) => v), [0, 15, 14]); assert.equal(o.sendParam(p, 15, o.init(), ctx), null); assert.match(o.note(fresh(0)), /not checked with the board.*Send only/); assert.ok(!/Parts page/.test(o.note(fresh(0))) && o.note(fresh(0)).includes(NAMES[u])); }
    let c = fresh(0);
    assert.deepEqual(an.slots.recall(2, 5, c).map(hex), ['f0 43 10 64 4c 10 00 24 f7', 'f0 43 10 64 4c 10 01 02 f7', 'f0 43 10 64 4c 10 02 05 f7']);
    assert.deepEqual([...c.data.remote.subarray(F.blockAt('remote', '4c1000').at).subarray(0, 3)], [36, 2, 5]);
    assert.ok(def.gapAfter(an.slots.recall(2, 5, c)[2], c) >= 100);
    c = fresh(14); assert.equal(hex(dx.slots.recall(1, 1, c)[0]), 'f0 43 10 64 31 61 00 23 f7');
    c = fresh(15); assert.equal(hex(dx.slots.recall(1, 1, c)[2]), 'f0 43 10 64 31 60 02 21 f7');
    // the whole page: no Part Assign message; the DX board gets one of its User voices first
    c = fresh(0); delete c.data.remote;
    const whole = an.sendAll.build(c.data.plgan, c).map(hex); assert.ok(whole.every((m) => m.startsWith('f0 43 00 5c')), whole[0]);
    const d = dx.sendAll.build(c.data.plgdx, c).map(hex); assert.equal(d[0], 'f0 43 10 64 4c 10 00 23 f7'); assert.ok(!d.some((m) => m.startsWith('f0 43 10 4c')));
    assert.ok(def.recognise(Uint8Array.from(an.sendAll.build(c.data.plgan, c)[0]))); assert.deepEqual(def.connectOptions.map((o) => o.key), ['plgVl', 'plgAn', 'plgDx', 'plgDr', 'plgPc', 'plgAp']);
    // the PLG150-VL: no common values here (the unit's), the rest with model 57
    const vl = object(def, 'plgvl'), v = { deviceId: 0, data: { plgvl: vl.init(), remote: F.init('remote') } }, all = vl.sendAll.build(v.data.plgvl, v).map(hex);
    assert.deepEqual(all.slice(0, 3), ['f0 43 10 64 4c 10 00 21 f7', 'f0 43 10 64 4c 10 01 00 f7', 'f0 43 10 64 4c 10 02 00 f7']); assert.ok(!all.some((m) => m.startsWith('f0 43 10 4c 08') || m.startsWith('f0 43 10 4c 70')));
    const at = (l) => vl.params.find((p) => p.addr?.[0] === 9 && p.addr[2] === l), change = (p, n) => hex([vl.sendParam(p, n, Object.assign(v.data.plgvl, { [p.offset]: n }), v)].flat());
    assert.equal(change(at(3), 11), 'f0 43 10 57 09 00 03 0b f7'); assert.equal(change(at(1), 2), 'f0 43 10 4c 09 00 01 02 f7'); assert.match(vl.note(v), /not checked with the board/);
    assert.ok(!vl.params.some((p) => p.addr?.[0] === 8 && p.kind !== 'voice'));
  });
});
