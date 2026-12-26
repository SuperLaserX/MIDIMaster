// The editors made by roland-mc909-common.js with their simulator: connecting, banks, knob messages, effects, files, patterns as MIDI files,
// translators. What the units' own OS does with the messages: mc-emu.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { parseDt1, addrToInt, dt1 } from '../../js/core/midi/roland.js';
import { fxFirst, fxTypes } from '../../js/devices/defs/roland-xv-map.js';
import { patternFile, fileSetup, withSetup, setupBytes, CONTROLS } from '../../js/devices/defs/roland-mc909-pattern.js';
import { readSmfTicks, smfToPattern } from '../../js/devices/generic/groove/model.js';
import xv from '../../js/devices/defs/roland-xv-5050.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

/** names: {patchA2, rhythm1}: presets; mfx: how many effects MFX1 and MFX2 have; reverbs; pc: the unit takes writes to its user memories in its PC Mode. */
export function mcSim({ id, model, def, T, names, mfx, reverbs = 5, pc = false }) {
  const obj = (k, d = def) => d.objects.find((o) => o.key === k);
  const par = (o, section, label) => { const p = o.params.find((x) => x.section === section && x.label.toLowerCase() === label.toLowerCase()); assert.ok(p, `${section} ${label}`); return p; };
  const KINDS = def.objects.map((o) => o.key);
  const addr = (m) => addrToInt(parseDt1(Uint8Array.from(m), T.MODEL).addr);
  const quick = (a, b, v, mask) => { const x = [a, b, v, mask]; return Uint8Array.from([0xf0, 0x41, 0x10, 0x5d, 0x12, ...x, (128 - (x.reduce((s, y) => s + y, 0) & 127)) & 127, 0xf7]); };

  async function connected() {
    const { GenericContext } = await import('../../js/devices/generic/module.js');
    const { objectApi } = await import('../../js/devices/generic/objects.js');
    const errors = [];
    const host = {
      demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); }, // answers at once
      settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
      device: { value: {}, update(v) { Object.assign(this.value, v); } },
      setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
    };
    const g = new GenericContext(host, { id, model, sysex: '41' }, { ...def, objects: def.objects.map((o) => (o.slots ? { ...o, slots: { ...o.slots, autoNames: [] } } : o)) });
    g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null;
    g.renderStatus = () => {};
    const done = new Promise((r) => g.on('standard-loaded', r));
    await g.connect();
    await done;
    return { g, errors, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: () => {} }) };
  }

  test('connecting reads parts and system; sounds load on the part being edited; user memories are read, never written', async () => {
    const { g, errors, api } = await connected();
    assert.deepEqual(errors, []);
    assert.deepEqual([...g.loadedKeys].sort(), ['parts', 'system']);
    const [patch, rhythm] = ['patch', 'rhythm'].map((k) => obj(k));
    const last = names.lastPatch ?? ['USER 129-256', 127, 'Patch 256'], firstSet = names.rhythm1 ? 'PRESET' : 'USER A';
    const at = (k, l) => T.BANKS[k].findIndex((b) => b.label === l);
    if (names.patchA2) assert.equal(patch.name(await patch.slots.fetch(api('patch'), at('patch', 'PRESET A'), 1)).trim(), names.patchA2);
    assert.equal(patch.name(await patch.slots.fetch(api('patch'), at('patch', last[0]), last[1])).trim(), last[2]);
    assert.equal(await patch.slots.fetchName(api('patch'), 0, 4), 'Patch 005');
    await assert.rejects(patch.slots.fetch(api('patch'), at('patch', names.card ?? 'CARD 1-128'), 0), /did not load CARD/);
    assert.ok(await rhythm.fetch(api('rhythm')), 'part 10 has a rhythm set at the start');
    T.target.rhythm = 0;
    assert.equal(rhythm.name(await rhythm.slots.fetch(api('rhythm'), at('rhythm', firstSet), 0)).trim(), names.rhythm1 ?? 'Drums 001');
    await assert.rejects(patch.fetch(api('patch')), /Part 1 plays a rhythm set now/);
    assert.deepEqual([...g.objectData.parts.slice(T.PART[0].offset + 1, T.PART[0].offset + 4)], T.RHYTHM_SOUND, 'the Parts page follows');
    T.target.rhythm = 9;
    for (const k of ['arp', 'chord']) for (const bank of [0, 1]) assert.equal((await obj(k).slots.fetch(api(k), bank, 5)).length, obj(k).size);
    assert.deepEqual((await T.padMap(Array.from({ length: 16 }, (_, i) => `S${i}`))).map.map((m) => m.label).slice(0, 2), ['Pad 1 S0', 'Pad 2 S1']);
    g.destroy();
  });

  test('every byte that means something has one parameter, in range and in its list, with a text of its own', () => {
    for (const key of KINDS) {
      const o = obj(key), d = o.init(), seen = new Uint8Array(o.size), c = { ...ctx, data: { [key]: d } };
      for (const p of o.params) {
        for (let i = 0; i < (p.wide || p.nibbles || 1) + (p.bank ? 1 : 0); i++) seen[p.offset + i]++;
        const q = { ...p, ...(p.dynamic?.(d, c) || {}) };
        assert.ok(p.label && !/undefined|\bnull\b/.test(p.label), `${key} ${p.section} ${p.label}`);
        if (q.hidden) continue;
        const v = p.get ? p.get(d) : readParam(d, p);
        if (q.options) assert.ok(q.options.some(([x]) => x === v), `${key} ${p.section} ${p.label} ${v} in its list`);
        else assert.ok(v >= q.min && v <= q.max, `${key} ${p.section} ${p.label} ${v}`);
        if (q.format) for (const x of [q.min, v, q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.section} ${p.label} ${x}`);
      }
      if (key === 'sample') seen.fill(1, 0, 16); // its name is the name field's
      assert.ok([...seen].every((n) => n === 1), `${key}: ${[...seen].findIndex((n) => n !== 1)}`);
    }
  });

  test('every effect type has its own parameters and first values, and sends type and values', () => {
    const o = obj('parts');
    for (const [kind, n] of [['mfx1', mfx[0]], ['mfx2', mfx[1]], ['mcReverb', reverbs]]) {
      assert.equal(fxTypes(T.id, kind).length, n);
      const p = o.params.find((x) => x.fx === kind);
      assert.equal(p.options.length, n);
      for (let v = 0; v < n; v++) {
        const d = o.init();
        writeParam(d, p, v); p.after(d, v);
        const shown = o.params.filter((x) => x.typeOffset === p.typeOffset && x.fxSlot !== undefined && !x.dynamic(d, ctx).hidden);
        assert.ok(shown.length <= fxTypes(T.id, kind)[v].p.length);
        assert.equal(shown.length > 0, v > 0);
        for (const x of shown) { const q = { ...x, ...x.dynamic(d, ctx) }, now = readParam(d, x); assert.ok(q.options ? q.options.some(([y]) => y === now) : now >= q.min && now <= q.max, `${kind} ${v} ${q.label} ${now}`); }
        assert.equal(p.send(v, ctx, d).slice(1).reduce((s, x) => s + x.length - 10 - T.MODEL.length, 0), fxFirst(T.id, kind, v).length);
      }
    }
  });

  test('knob messages of the unit reach the patch or rhythm set being edited; mutes are sent the same way', () => {
    const [patch, rhythm] = ['patch', 'rhythm'].map((k) => obj(k));
    let d = patch.receive(quick(0, 0x0b, 33, 0b0101), patch.init());
    assert.deepEqual([0, 1, 2, 3].map((n) => readParam(d, par(patch, `t${n}`, 'Cutoff frequency'))), [33, 127, 33, 127]);
    d = patch.receive(quick(0, 0x17, 100, 0b1000), d);
    assert.equal(readParam(d, par(patch, 't3', 'LFO1 rate')), 100);
    assert.equal(readParam(patch.receive(quick(0, 0x00, 5, 15), d), par(patch, 'common', 'Patch level')), 5);
    assert.equal(patch.receive(quick(1, 0x0b, 33, 15), d), null, 'another part');
    assert.equal(patch.receive(quick(0, 0x0a, 90, 15), d), null, 'no such filter type');
    const r = rhythm.receive(quick(0x29, 0x01, 20, 127), rhythm.init());
    assert.ok(T.PADS.every((k) => readParam(r, par(rhythm, `k${k}`, 'Key pan')) === 20));
    const sim = def.simulate();
    sim.handle(Uint8Array.from(T.muteMsg(ctx, 3, false)));
    assert.deepEqual([...sim.muted], [3]);
    assert.match(def.describe(Uint8Array.from(T.muteMsg(ctx, 3, false))), /part 4 mute MUTE/);
  });

  if (!pc) test('commands and writes to user memories never go out', () => {
    const o = obj('patch'), live = o.sendAll.build(o.init(), ctx);
    const command = Uint8Array.from(dt1(T.MODEL, 0x10, [0x0f, 0, 0x10, 1], [1])), user = T.writeParts(T.BUILT.patch, o.init(), 0x10, T.userAddress('patch', 3)).map((x) => Uint8Array.from(x));
    assert.deepEqual(def.tidySend([command, ...user, ...live], ctx), live);
    assert.equal(def.skipOnSend(command), 'command');
    assert.match(def.skipOnSend(user[0]), /user memories/);
    assert.equal(def.skipOnSend(Uint8Array.from(live[0])), null);
    for (const k of KINDS) { const x = obj(k); assert.ok(x.sendAll.build(x.init(), ctx).every((m) => addr(m) >> 21 < 0x19 && addr(m) >> 21 !== 0x0f)); assert.equal(x.sendAll.memory, false); if (x.slots) assert.ok(x.slots.banks().every(([b]) => !x.slots.writable(b))); }
    assert.equal(def.libraryItems(user)[0].label, 'User patch 004');
  });

  if (pc) {
    const user = (kind, i) => T.writeParts(T.BUILT[kind], obj(kind).init(), 0x10, T.userAddress(kind, i)).map((x) => Uint8Array.from(x));
    const hex = (m) => Array.from(m).map((b) => b.toString(16).padStart(2, '0')).join(' ');

    test('writes to user memories go out inside PC Mode, with one save; commands of a file never do', () => {
      const o = obj('patch'), live = o.sendAll.build(o.init(), ctx).map((x) => Uint8Array.from(x)), command = Uint8Array.from(dt1(T.MODEL, 0x10, [0x0f, 1, 0x40, 0], [1]));
      assert.deepEqual(def.tidySend([command, ...live], ctx), live, 'nothing for a user memory: no PC Mode');
      const writes = [...user('patch', 3), ...user('chord', 127)], out = def.tidySend([command, ...live, ...writes], ctx);
      assert.deepEqual(out.slice(1, -2), [...live, ...writes]);
      assert.deepEqual([out[0], ...out.slice(-2)].map((m) => hex(m.slice(7, -2))), ['0f 00 7f 00 01', '0f 00 10 01 01', '0f 00 7f 00 00']);
      assert.equal(def.skipOnSend(command), 'command');
      assert.equal(def.skipOnSend(writes[0]), null);
      assert.match(def.sendQuestion(writes, ctx).more, /not in the manual/);
      assert.equal(def.sendQuestion(live, ctx), null);
      for (const k of KINDS) { const x = obj(k); if (x.sendAll) assert.ok(x.sendAll.build(x.init(), ctx).every((m) => addr(m) >> 21 < 0x19 && addr(m) >> 21 !== 0x0f)); }
      const w = def.awaitOnSend(out[0], ctx), answer = (v) => Uint8Array.from(dt1(T.MODEL, 0x10, [0x0f, 0, 0x7f, 1], [v]));
      assert.deepEqual([w.answer(answer(1)), w.ok(answer(1)), w.ok(answer(0)), def.awaitOnSend(out.at(-1), ctx).ok(answer(0)), def.awaitOnSend(writes[0], ctx)], [true, true, false, true, null]);
    });

    test('Store keeps a sound, and the unit is out of PC Mode afterwards; a refused store is noticed', async () => {
      const { g, api } = await connected(), sim = g.transport.sim ?? g.transport.device;
      assert.ok(sim?.mem, 'the simulated unit');
      for (const kind of Object.keys(T.USER)) {
        const o = obj(kind), a = api(kind), d = o.init();
        if (kind === 'patch' || kind === 'rhythm') o.setName(d, 'Kept'); else d.fill(1, 0, 3);
        const bank = kind === 'patch' ? 7 : 0, saves = sim.saves;
        for (const m of o.slots.store(bank, 5, ctx, d)) await g.client.send(Uint8Array.from(m));
        assert.equal(await o.slots.stored(a, bank, 5, d), true, kind);
        assert.deepEqual([sim.saves - saves, sim.pc], [1, false], kind);
        assert.match(o.slots.storeQuestion(bank, 5), /Patch Protect does not stop this.*manual does not name/);
        const e = Uint8Array.from(d); if (e[0] === 9) e[0] = 8; else e[0] = kind === 'patch' || kind === 'rhythm' ? 66 : 2;
        for (const m of user(kind, 5)) await g.client.send(m); // without PC Mode
        assert.equal(await o.slots.stored(a, bank, 5, e), false, `${kind}: not kept`);
      }
      assert.ok(!obj('patch').slots.writable(T.BANKS.patch.findIndex((b) => b.card)));
      const names = [];
      await obj('patch').slots.scanBank(api('patch'), 7, (i, n) => { names[i] = n.trim(); });
      assert.deepEqual([names.length, names[5], names[127]], [128, 'Kept', 'Patch 1024']);
      const sent = def.tidySend([...user('patch', 1), ...user('rhythm', 1)], ctx);
      assert.deepEqual(await def.afterSend(api('patch'), sent), { lost: ['user patches', 'user rhythm sets'], unread: [] }, 'nothing was sent: the memories hold something else');
      for (const m of sent) await g.client.send(Uint8Array.from(m));
      assert.deepEqual(await def.afterSend(api('patch'), sent), { lost: [], unread: [] });
      g.destroy();
    });

    test('a page left open is closed: when a send breaks off, and on the next connection', async () => {
      const { g, api } = await connected(), sim = g.transport.sim ?? g.transport.device;
      T.PC.watch.idle = 60;
      g.client.gapAfterFn = (b) => { def.gapAfter(b, ctx); return 0; };
      await g.client.send(Uint8Array.from(def.tidySend(user('patch', 1), ctx)[0]));
      await g.client.send(user('patch', 1)[0]);
      assert.equal(sim.pc, true);
      await new Promise((r) => setTimeout(r, 250));
      assert.equal(sim.pc, false, 'closed by the watch');
      T.PC.watch.idle = undefined;
      sim.pc = true;
      await def.connectTasks[0].run(api('patch'));
      await g.client.drain();
      assert.equal(sim.pc, false, 'closed on connecting');
      const said = [], a = Object.assign(api('system'), { confirm: async () => true, toast: (t) => said.push(t) }), [, save, leave] = obj('system').actions;
      const saves = sim.saves;
      assert.equal(await save.run(a), true);
      assert.deepEqual([sim.saves - saves, sim.pc], [1, false]);
      assert.equal(await leave.run(a), false);
      assert.match(said.at(-1), /not in PC Mode/);
      g.destroy();
    });

    test('what a store replaces is read first, kept, and put back; without a copy only when the person says so', async () => {
      const { g, api } = await connected(), sim = g.transport.sim ?? g.transport.device, saved = [], said = [], asked = [];
      g.host.library = { put: async (e) => saved.push(e) };
      let answers = [], broken = false;
      const a = Object.assign(api('patch'), { toast: (t, _k, _ms, o) => said.push([t, o]), confirm: async (title) => { asked.push(title); const yes = answers.length ? answers.shift() : true; if (yes || /without/.test(title)) broken = false; return yes; } });
      const at = (i) => T.userAddress('patch', i), held = (i) => Array.from({ length: 12 }, (_, k) => String.fromCharCode(sim.mem.get(at(i) + k))).join('').trim();
      const sound = (n) => { const d = obj('patch').init(); obj('patch').setName(d, n); return d; };
      const store = async (n) => { const m = obj('patch').slots.store(0, 4, ctx, sound(n)); if (!(await def.beforeWrite(a, m, {}))) return false; for (const x of m) await g.client.send(Uint8Array.from(x)); return obj('patch').slots.stored(a, 0, 4, sound(n)); };
      const pages = sim.pages.length;
      assert.equal(await store('First'), true);
      assert.deepEqual([saved.length, saved[0].name], [1, 'Backup of User patch 005 "Patch 005" before a store']);
      assert.deepEqual(def.libraryItems(def.tidySend([Uint8Array.from(saved[0].bytes)].flatMap((b) => { const out = []; let i = 0; b.forEach((x, k) => { if (x === 0xf7) { out.push(b.slice(i, k + 1)); i = k + 1; } }); return out; }), ctx).slice(1, -2)).map((x) => [x.object, x.name.trim()]), [['patch', 'Patch 005']], 'the copy is a sound again');
      assert.equal(said.at(-1)[1].actions[0].label, 'Put back');
      assert.equal(await store('Second'), true);
      assert.equal(saved.length, 1, 'one entry for a memory in a session');
      assert.equal(await said.at(-1)[1].actions[0].run(), true);
      assert.equal(held(4), 'First');
      assert.equal(await obj('system').actions[0].run(a), true);
      assert.equal(held(4), 'Second', 'Put back is undone in the same way');
      // the read fails: said, and asked; nothing is written, the unit never saw PC Mode
      const seen = sim.pages.length, real = g.client.request.bind(g.client);
      assert.ok(seen > pages && !sim.pc);
      broken = true;
      g.client.request = (...x) => (broken ? Promise.reject(new Error('No reply.')) : real(...x));
      asked.length = 0;
      answers = [false, false];
      assert.equal(await store('Third'), false);
      assert.deepEqual([asked, held(4), sim.pages.length], [['No copy yet', 'Store without a copy?'], 'Second', seen]);
      broken = true; answers = [true];
      assert.equal(await store('Third'), true, 'read again');
      broken = true; answers = [false, true];
      const list = T.PC.copiesOf(g).list.length;
      assert.equal(await store('Fourth'), true);
      assert.equal(T.PC.copiesOf(g).list.length, list, 'stored without a copy');
      // stopped from the status line
      g.client.request = (...x) => { g.job.stop(); return real(...x); };
      assert.equal(await store('Fifth'), false);
      g.client.request = real;
      assert.deepEqual([held(4), g.job, sim.pc], ['Fourth', null, false]);
      // many memories: a complete dump is the copy
      const many = Array.from({ length: 300 }, (_, i) => T.writeParts(T.BUILT.chord, obj('chord').init(), 0x10, T.userAddress('chord', i % 128))[0]).concat(Array.from({ length: 200 }, (_, i) => T.writeParts(T.BUILT.patch, sound('X'), 0x10, at(i))[0]));
      const q = def.sendQuestion(many, ctx);
      assert.ok(q.dumpFirst && /complete dump first/.test(q.text));
      const n = T.PC.copiesOf(g).list.length;
      assert.equal(await def.beforeWrite(a, many, { dumpAsked: true }), true);
      assert.equal(T.PC.copiesOf(g).list.length, n);
      assert.match(def.sendQuestion(many.slice(0, 1), ctx).text, /first keeps a copy.*Remote Kbd Switch off/);
      g.destroy();
    });

    test('samples: names of a bank, settings, playing, processing and the errors of the unit', async () => {
      const { g, api } = await connected(), sim = g.transport.sim ?? g.transport.device, o = obj('sample'), said = [];
      const a = Object.assign(api('sample'), { toast: (t) => said.push(t), confirm: async () => true });
      const send = async (x) => { for (const m of Array.isArray(x[0]) ? x : [x]) await g.client.send(Uint8Array.from(m)); };
      await assert.rejects(o.fetch(a), /Choose a sample/);
      const names = [];
      await o.slots.scanBank(a, 0, (i, n) => { names[i] = n; });
      assert.deepEqual([names.length, names[0], names[59], names[4]], [128, 'Demo Loop', 'Demo Voice', '']);
      const second = []; await o.slots.scanBank(a, 1, (i, n) => { second[i] = n; });
      assert.equal(second[1], 'Demo Pad');
      let d = await o.slots.fetch(a, 0, 1);
      assert.equal(o.name(d).trim(), 'Demo Kick');
      const p = (l) => o.params.find((x) => x.label === l);
      writeParam(d, p('BPM'), 13350); await send(p('BPM').send(13350, ctx, d));
      writeParam(d, p('Loop start'), 1234567); await send(p('Loop start').send(0, ctx, d));
      assert.deepEqual(p('Last point').send(0, ctx, d), []);
      d = await o.fetch(a);
      assert.deepEqual([readParam(d, p('BPM')), p('BPM').format(13350), readParam(d, p('Loop start'))], [13350, '133.50', 1234567]);
      const act = (l) => o.actions.find((x) => x.label === l), forms = (...l) => { a.form = async () => l.shift(); };
      act('Play').run(a); await g.client.drain(); assert.equal(sim.samples.playing, true);
      forms({ what: 'stretch', to: 'same' }, { rate: 120, type: 4, quality: 9 });
      assert.equal(await act('Process').run(a), true);
      forms({ what: 'amp', to: 'same' }, { rate: 900 }); assert.equal(await act('Process').run(a), true);
      forms({ what: 'de', to: 'new' }); assert.equal(await act('Process').run(a), true);
      forms({ bank: '2', list: '1, 60 130' }); assert.equal(await act('Combine').run(a), true);
      assert.deepEqual(sim.samples.jobs, [[0x15, 7, 41, 64, 4, 9], [0x14, 1, 3, 16], [0x12, 0, 1], [0x17, 1, 2, 0, 1, 1, 2, 0, 60, 1, 2, 1, 2]]);
      await send(o.slots.recall(0, 99, ctx)); // no such sample
      forms({ what: 'normalize', to: 'new' }); assert.equal(await act('Process').run(a), false);
      assert.match(said.at(-1), /no such sample/);
      await act('Sample memory').run(a); assert.match(said.at(-1), /75 % free/);
      g.destroy();
    });
  }

  test('files: every object goes to a file and back', () => {
    for (const key of KINDS.filter((k) => obj(k).toSyx)) {
      const o = obj(key), d = o.init();
      if (o.setName) o.setName(d, 'A name');
      const syx = Uint8Array.from(o.toSyx(d, ctx)), msgs = [];
      for (let i = 0, s = 0; i < syx.length; i++) { if (syx[i] === 0xf0) s = i; if (syx[i] === 0xf7) msgs.push(syx.slice(s, i + 1)); }
      assert.deepEqual([...o.fromSyx(msgs)], [...d], key);
      const items = def.libraryItems(msgs);
      assert.deepEqual([items.length, items[0].object], [1, key]);
      if (o.setName) assert.equal(items[0].name.trim(), 'A name', key);
    }
    const labels = def.requests.map((r) => r.label);
    for (const s of def.fullDump) if (typeof s === 'string') assert.ok(labels.includes(s), s); else if (s.request) assert.ok(labels.includes(s.request), s.request);
  });

  test('a pattern goes to a MIDI file with the sounds of its parts and comes back', () => {
    const page = def.pages.find((p) => p.key === 'pattern')._test, g = { objectData: { parts: obj('parts').init() } };
    const p = page.fresh(g, 2), d = g.objectData.parts;
    assert.deepEqual(p.parts.map((x) => x.kind), Array.from({ length: 16 }, (_, i) => (i === 9 ? 'drum' : 'melodic')));
    p.events = [{ part: 'p0', tick: 0, note: 60, vel: 90, gate: 240 }, { part: 'p0', tick: 480, ctl: 74, value: 40 }, { part: 'p9', tick: 960, note: 59, vel: 127, gate: 60 }, { part: 'p9', tick: 1020, note: 59, vel: 100, gate: 60 }];
    p.tempo = 133;
    d[T.PART[0].offset + 4] = 77;
    const { bytes, report } = patternFile(p, (part) => setupBytes(d, T.PART[part.channel].offset, part.channel));
    assert.deepEqual(report, []);
    assert.equal(bytes[9], 1, 'format 1');
    const smf = readSmfTicks(bytes);
    assert.deepEqual([smf.ppq, smf.tempo, smf.tracks.length], [480, 133, 3]);
    const setup = fileSetup(bytes);
    assert.deepEqual([...setup.keys()].sort((a, b) => a - b), [0, 9]);
    assert.equal(setup.get(0)[7], 77);
    const there = withSetup(obj('parts').init(), T.PART, setup);
    for (const n of [0, 9]) assert.deepEqual([...there.slice(T.PART[n].offset, T.PART[n].offset + 12)], [...d.slice(T.PART[n].offset, T.PART[n].offset + 12)]);
    const back = smfToPattern(bytes, { ...page.fresh(g, 2) }, { ctlOf: (_p, cc) => (CONTROLS.some((c) => c.cc === cc) ? cc : null) }).pattern;
    assert.deepEqual(back.events.filter((e) => e.note !== undefined).map((e) => [e.part, e.tick, e.note, e.vel, e.gate]), [['p0', 0, 60, 90, 240], ['p9', 960, 59, 127, 60], ['p9', 1020, 59, 100, 60]]);
    assert.ok(back.events.some((e) => e.ctl === 74 && e.tick === 480 && e.value === 40));
    assert.match(patternFile({ ...p, events: p.events.slice(2) }, () => []).report[0], /Shift Clock/);
    assert.equal(patternFile({ ...p, events: [] }, () => []).bytes, null);
  });

  test('sounds go to an XV-5050 and come back; drums of a General MIDI layout find the pads for their kind', () => {
    const [patch, rhythm, parts] = [obj('patch'), obj('rhythm'), obj('parts')];
    const d = patch.init(), cut = par(patch, 't0', 'Cutoff frequency');
    writeParam(d, cut, 77);
    const c = patch.toCommon(d);
    assert.equal(c.osc[0].wave, `rom:${T.WAVES[0][0]}`);
    assert.deepEqual([...patch.fromCommon(c, patch.init()).data], [...d]);
    const xp = obj('patch', xv), on5050 = xp.fromCommon(c, xp.init()).data, back = patch.fromCommon(xp.toCommon(on5050), patch.init());
    assert.equal(readParam(back.data, cut), 77);
    const made = patch.fromCommon({ kind: 'patch', osc: [{ wave: 'saw', level: 1 }, { wave: 'noise', level: 0.5 }], effects: { chorus: { level: 1 }, reverb: { level: 0.5 } } }, patch.init());
    assert.match(made.report.dropped.join(), /Effects \(chorus, reverb\): they belong to the pattern/);
    assert.deepEqual([0, 1, 2, 3].map((n) => readParam(made.data, par(patch, 'tmt', `Tone ${n + 1} switch`))), [1, 1, 0, 0]);
    const kit = rhythm.fromCommon({ kind: 'rhythm', notes: [36, 38, 42, 46, 49, 51, 39].map((note, i) => ({ note, wave: 'noise', level: (i + 1) / 8 })) }, rhythm.init());
    const lv = (k) => readParam(kit.data, par(rhythm, `k${k}`, 'Key level'));
    assert.deepEqual([59, 62, 70, 72, 73, 74, 66].map(lv), [1, 2, 3, 4, 5, 6, 7].map((i) => Math.round(i / 8 * 127)));
    const own = rhythm.init(); writeParam(own, par(rhythm, 'k74', 'Key level'), 3);
    assert.deepEqual([...rhythm.fromCommon(rhythm.toCommon(own), rhythm.init()).data], [...own]);
    const f = parts.fromCommon({ kind: 'performance', keyMode: 'multi', parts: [{ channel: 4, level: 0.5, pan: -1 }, { channel: 4, rhythm: true }] }, parts.init());
    const on = parts.toCommon(f.data).parts.map((p, i) => (p.on ? [i, p.rhythm, Math.round(p.level * 127)] : null)).filter(Boolean);
    assert.deepEqual(on, [[0, true, 100], [4, false, 64]]);
    assert.deepEqual([...parts.fromCommon(parts.toCommon(f.data), parts.init()).data], [...f.data]);
  });

  test('the simulated unit answers its identity, and the editor tells it from its relatives', () => {
    const [reply] = def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]));
    assert.ok(def.identity(Uint8Array.from(reply)));
    assert.ok(!def.identity(Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x6b, 1, 0, 0, 0, 3, 0, 0, 0xf7])));
    assert.ok(def.recognise(Uint8Array.from(obj('patch').sendAll.build(obj('patch').init(), ctx)[0])));
  });
  return { connected };
}
