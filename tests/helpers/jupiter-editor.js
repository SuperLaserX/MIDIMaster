// The JUPITER-80 and JUPITER-50 editors (roland-jupiter-common.js, roland-sn-blocks.js) with their simulator: connecting, the part and the layer a
// page edits, tones and their Modify Parameters, effects, names, files, translators, and the things the unit must never get.
// What each unit's own OS does with the messages: jupiter-emu-read.js, jupiter-emu-edit.js, jupiter-emu-text.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { addrToInt, intToAddr, rq1, dt1 } from '../../js/core/midi/roland.js';
import * as INTEGRA_FW from '../../js/devices/defs/roland-integra7-fw.js';
import integra from '../../js/devices/defs/roland-integra7.js';

export function editorTests(U) {
  const { N, def, T, MODEL, FW } = U;
  const ctx = () => ({ deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} });
  const obj = (k) => def.objects.find((o) => o.key === k);
  const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
  const ALL = def.objects.map((o) => o.key);
  const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
  const list = (m) => (typeof m[0] === 'number' ? [m] : m);
  const addrOf = (m) => addrToInt(Array.from(m.slice(7, 11)));
  const DT = (a, data) => Uint8Array.from(dt1(MODEL, 0x10, intToAddr(a), data));
  const RQ = (a, size) => Uint8Array.from(rq1(MODEL, 0x10, intToAddr(a), size));
  const split = (bytes) => { const out = []; for (let i = 0; i < bytes.length;) { const e = bytes.indexOf(0xf7, i); out.push(Uint8Array.from(bytes.slice(i, e + 1))); i = e + 1; } return out; };
  const chars = (s) => Array.from(s, (x) => x.charCodeAt(0));

  /** The simulator behind the calls an object's fetch and the slots make. */
  function unit() {
    T.reset();
    const sim = def.simulate();
    const sent = [], toasts = [];
    const c = ctx();
    const client = { request: async (bytes, { collect }) => { sent.push(Array.from(bytes)); let n = 0; for (const m of sim.handle(Uint8Array.from(bytes)) ?? []) { collect({ raw: Uint8Array.from(m) }); n++; } if (!n) throw new Error('no answer'); } };
    const g = { client, demo: true, connected: true, setSlotName: (k, b, i, n) => { (c.names[k] ??= new Map()).set(`${b}:${i}`, n); } };
    const api = { g, ctx: c, toast: (t) => toasts.push(t), send: (msgs) => { for (const m of list(msgs)) { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); } } };
    return { sim, sent, api, ctx: c, toasts };
  }
  let seed = 11;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  /** Every parameter somewhere in its range; effect and Modify Parameters in the range of their type. */
  function fill(o) {
    const d = o.init(), now = (p) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
    const put = (p, q) => { writeParam(d, { ...q, dynamic: undefined, options: undefined }, q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1)); p.after?.(d, readParam(d, p), ctx()); };
    for (const p of o.params.filter((x) => x.fx || x.picker)) put(p, now(p));
    for (const p of o.params) { const q = now(p); if (!p.fx && !p.picker && !q.hidden && !q.readOnly) put(p, q); }
    return d;
  }

  test(`${N}: connecting reads the registration and the names of all stored sounds`, async () => {
    const { GenericContext } = await import('../../js/devices/generic/module.js');
    T.reset();
    const errors = [];
    const host = {
      demo: true, transport: null, useTransport(tr) { this.transport = tr; const real = tr._reply; tr._reply = (b) => real.call(tr, b, 0); }, // 4864 names without the pace of a cable
      settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
      device: { value: {}, update(v) { Object.assign(this.value, v); } },
      setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
    };
    const g = new GenericContext(host, { id: U.id, model: N, sysex: '41' }, def);
    g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null;
    g.renderStatus = () => {};
    const done = new Promise((r) => g.on('standard-loaded', r));
    await g.connect();
    await done;
    assert.deepEqual(errors, []);
    assert.deepEqual([...g.loadedKeys], ['registration']);
    assert.deepEqual(T.KINDS.map((k) => [k, g.ctx.names[k].size]), [['liveset', 2560], ['tone', 2048], ['registration', 256]]);
    assert.equal(T.unread(g.ctx).length, 0);
    const live = par(obj('registration'), 'pl', 'Live Set').dynamic(g.ctx.data.registration, g.ctx).options;
    assert.deepEqual([live.length, live[1]], [128, [1, '0002 Demo Live Set 2']]);
    g.destroy();
  });

  test(`${N}: the blocks are the sizes the OS answers with, and every byte has a parameter or a kept first value`, () => {
    const sizes = { registration: 38 + 35 + 4 * 17 + 16 * 22 + 308 + 2 * 60 + 2 * 37 + 2 * 51 + 99, liveset: 73 + 145 * 4 + 99 + 4 * (66 + 109 + 37 + 40) + 27, tone: 64 + 3 * 61, system: 20 + 35 + 24 + 99 + 31 };
    assert.deepEqual(ALL, Object.keys(sizes));
    for (const key of ALL) {
      const o = obj(key), built = T.BUILT[key], owner = new Array(o.size).fill(0);
      assert.equal(o.size, sizes[key], key);
      for (const [at, n] of built.fixed) for (let i = 0; i < n; i++) owner[at + i]++;
      for (const p of o.params) for (let i = 0; i < (p.picker ? (p.bank ? 2 : 1) : p.nibbles || 1); i++) owner[p.offset + i]++;
      assert.equal(owner.filter((x) => x === 0).length, 0, `${key}: bytes without a parameter`);
      assert.equal(owner.filter((x) => x > 2).length, 0, `${key}: bytes with more than one parameter`);
    }
    // a block the OS answers with wrong values is in no object
    assert.ok(!T.BUILT.system.parts.some((p) => p.address === A('02 00 03 00')));
    assert.equal(T.place(A('02 00 03 00')), null);
    assert.match(def.skipOnSend(DT(A('02 00 03 10'), [1])), /does not write/);
  });

  test(`${N}: every parameter starts in its range and in its list, with a text for every value`, () => {
    for (const key of ALL) {
      const o = obj(key), d = o.init(), c = ctx(), seen = new Set(), names = new Set();
      for (const p0 of o.params) {
        assert.ok(!seen.has(p0.key), `${key} ${p0.key} twice`); seen.add(p0.key);
        const p = p0.dynamic ? { ...p0, ...p0.dynamic(d, c) } : p0;
        if (p.hidden) continue;
        const v = readParam(d, p);
        assert.ok(p.label && !/dummy|reserve/i.test(p.label), `${key} ${p.key} label ${p.label}`);
        if (p.options) assert.ok(p.options.some(([x]) => x === v), `${key} ${p.key} ${p.label}: ${v} is not in its list`);
        else { assert.ok(v >= p.min && v <= p.max, `${key} ${p.key} ${p.label}: ${v} outside ${p.min}..${p.max}`); if (p.format) for (const x of [p.min, v, p.max]) assert.equal(typeof p.format(x), 'string', `${key} ${p.label}`); }
        if (/Source$|Channel$|Output Assign$|Destination \d$|Tone$|Live Set$|Bank$/.test(p.label)) assert.ok(p.options, `${key} ${p.label} is a list`);
        const k = `${p.section}|${p.group}|${p.label}`; assert.ok(!names.has(k), `${key}: ${k} twice`); names.add(k);
      }
    }
    // a zone's program change goes to another unit: named so, and a list
    const sent = obj('registration').params.filter((p) => p.label === 'Program Change Sent');
    assert.deepEqual([sent.length, sent[0].options.length, sent[0].options[0], sent[0].options.at(-1)], [16, 129, [0, '1'], [128, '---']]);
    const lv = obj('liveset'), tone = obj('tone');
    // what the OS's screens call the tone buttons, the knobs, the preview
    const reg = obj('registration'), rd = reg.init(), say = (p, v) => { writeParam(rd, { ...p, dynamic: undefined, options: undefined }, v); return p.dynamic(rd).options.find(([x]) => x === v)[1]; };
    for (const [l, v, text] of U.buttons) assert.equal(say(par(reg, 'common', l), v), text);
    for (const [l, v, text] of U.knobs) assert.equal(say(par(reg, 'common', l), v), text);
    assert.equal(reg.params.filter((p) => p.section === 'common' && /^Knobs/.test(p.group)).length, 2 * U.knobCount);
    assert.deepEqual([par(lv, 'common', 'Phrase').options.at(-1), par(lv, 'common', 'Category').options[35]], [[210, '210 1Fingered Groove'], [35, 'Synth Brass']]);
    const s1 = par(reg, 'common', 'Switch S1 Assign'); // the unit shows OFF for a controller its list does not have
    assert.deepEqual([say(s1, 1), say(s1, 97), s1.options.some(([, s]) => s === 'CC05 Porta Time'), say(s1, 5)], ['CC01 Modulation', 'MONO/POLY', false, 'CC05 Porta Time']);
    assert.deepEqual([par(lv, 'l0', 'Velocity Curve Type').options.map(([, s]) => s), par(lv, 'l0', 'Output Assign').options], [['OFF', '1', '2', '3', '4'], [[0, 'MFX'], [1, 'L+R']]]);
    const off = (l, g) => par(lv, 'l0', l, g); // the offsets of a layer, by the names of the unit's page
    assert.deepEqual([off('Rate', 'Modulation LFO').plain, off('Env Attack Time Offset', 'Amplifier offsets').plain], ['LFO2 Rate', 'TVA Env Time 1 Offset']);
    assert.deepEqual([off('Pitch Depth Offset', 'LFO').format(-64), off('Cutoff Keyfollow Offset').format(-20), off('Level Keyfollow').format(11)], ['OFF', '-200', 'TONE']);
    assert.deepEqual(off('Shape', 'LFO').options.map(([, s]) => s), ['SIN', 'TRI', 'SAW-UP', 'SQR', 'RND', 'S&H', 'TONE']);
    const arp = (l) => par(reg, 'common', l, 'Arpeggio');
    writeParam(rd, { ...arp('Bank'), dynamic: undefined }, 0); writeParam(rd, { ...arp('Style'), dynamic: undefined }, 1);
    assert.deepEqual([say(arp('Style'), 0), say(arp('Variation'), 11), arp('Keyboard Velocity').format(0)], ['ArpStyle01', '12', 'REAL']);
    assert.ok(!def.objects.some((x) => x.params.some((p) => /Not shown|Further/.test(p.group))), 'every setting has a card of its own');
    assert.deepEqual([par(lv, 'l0', 'Pitch Bend Range').format(25), par(lv, 'l0', 'Portamento Time').format(128)], ['TONE', 'TONE']);
    assert.deepEqual(par(tone, 't0', 'Mode').options.map(([, s]) => s), ['BYPASS', 'LPF1', 'HPF', 'BPF', 'PKG', 'LPF2', 'LPF3', 'LPF4']);
    for (const card of ['Filter', 'Amplifier']) assert.ok(tone.groupInfo[card].envelope(tone.params.filter((p) => p.section === 't0' && p.group === card)), card);
  });

  test(`${N}: waves of the synth partials: in the order and with the numbers the unit shows`, () => {
    const o = obj('tone'), p = par(o, 't1', 'Wave Number', 'Oscillator'), l = p.dynamic(o.init()).options;
    assert.equal(FW.WAVES.filter(Boolean).length, 363);
    assert.deepEqual([l.length, l[0], l[1], l.at(-1)[0]], [364, [0, 'OFF'], [366, '001 JP-8 Saw'], FW.WAVE_ORDER.at(-1)]);
    assert.equal(l.find(([v]) => v === 1)[1], '045 Sync Sweep');
    const d = o.init(), gap = FW.WAVES.indexOf('') + 1;
    writeParam(d, { ...p, dynamic: undefined, options: undefined }, gap);
    assert.ok(p.dynamic(d).options.some(([v]) => v === gap), 'a number without a name stays as it is');
  });

  test(`${N}: a tone brings its Modify Parameters and the first values of its offsets`, () => {
    const o = obj('liveset'), d = o.init(), c = ctx(), [bank, tone] = [par(o, 'l1', 'Tone Bank'), par(o, 'l1', 'Tone')], level = o.params.find((p) => p.section === 'l1' && p.block === 'offsets' && p.max > p.default);
    const shown = () => o.params.filter((p) => p.section === 'l1' && p.group === 'Modify').map((p) => ({ ...p, ...p.dynamic(d) })).filter((p) => !p.hidden);
    const choose = (b) => { const g = T.ALL_TONES.findIndex((x) => x.index(b) >= 0); writeParam(d, bank, g); writeParam(d, tone, T.ALL_TONES[g].index(b)); tone.after(d, 0, c); };
    assert.deepEqual(bank.dynamic(d).options.map(([, s]) => s).filter((s) => !/^SN synth/.test(s)), ['SN acoustic']);
    const first = readParam(d, level); writeParam(d, level, level.max); choose([93, 3, 7]);
    assert.equal(readParam(d, level), first, 'the offsets start again');
    const m = tone.send(0, c, d);
    assert.deepEqual([addrOf(m), Array.from(m.slice(11, 14))], [T.layerAt(0, 1) + 6, [93, 3, 7]]);
    assert.equal(shown().length, FW.MODIFY[7].length);
    // every tone: each setting has a list or a range its first value is in
    for (const x of FW.INSTRUMENTS.map((y) => y.slice(0, 3))) { choose(x); for (const p of shown()) { const v = readParam(d, p); assert.ok(p.label && (p.options ? p.options.some(([y]) => y === v) : v >= p.min && v <= p.max), `${x} ${p.label} ${v}`); } }
    // drums are for the Percussion part
    const r = obj('registration'), rd = r.init();
    assert.deepEqual([par(r, 'pp', 'Tone Bank').dynamic(rd).options[1][1], par(r, 'pp', 'Tone').dynamic(rd, c).options.length], ['Manual percussion', FW.PERCUSSION.length]);
  });

  test(`${N}: effects: a new type sends its first values`, () => {
    assert.deepEqual(Object.entries(FW.FX).map(([k, l]) => `${k} ${l.length}`), ['mfx 77', 'reverb 6']);
    const c = ctx();
    T.reset(); T.target.liveset.n = 1;
    for (const [k, s, l] of [['liveset', 'x2', 'MFX Type'], ['liveset', 'reverb', 'Reverb Type'], ['registration', 'fx', 'Reverb Type'], ['system', 'reverb', 'Reverb Type']]) {
      const o = obj(k), d = o.init(), t = par(o, s, l), v = t.options[3][0];
      writeParam(d, t, v); t.after(d, v, c);
      const msgs = list(t.send(v, c, d));
      assert.ok(msgs.length === 2 && addrOf(msgs[1]) > addrOf(msgs[0]), `${k} ${s}`);
      if (s === 'x2') assert.equal(addrOf(msgs[0]) - T.LIVE[1] < A('00 01 00 00'), true, 'the Lower part');
    }
    T.reset();
  });

  test(`${N}: the tone page takes the first layer that plays an SN synth tone; one chosen on the page stays`, async () => {
    const { sim, api } = unit(), o = obj('tone');
    assert.equal(o.name(await o.fetch(api)).trimEnd(), 'Demo Synth 1');
    assert.deepEqual([T.target.tone.n, o.target.options()[0][1]], [0, 'Upper layer 1 (SN synth)']);
    o.target.set('1');
    await assert.rejects(o.fetch(api), /Upper layer 2 does not play an SN synth tone/);
    o.target.set('8');
    await assert.rejects(o.fetch(api), /Solo does not play/);
    T.reset();
    api.send(DT(T.layerAt(0, 0) + 6, [89, 64, 0]));
    assert.equal(sim.hasTone(0), false);
    assert.equal(o.name(await o.fetch(api)).trimEnd(), 'Demo Synth 2');
    assert.equal(T.target.tone.n, 4, 'the first layer of Lower');
    for (const [s, n] of [[1, 0], [1, 1], [1, 2], [1, 3]]) api.send(DT(T.layerAt(s, n) + 6, [89, 64, 0]));
    T.reset();
    await assert.rejects(o.fetch(api), /No layer plays an SN synth tone/);
    // a tone sent to a layer that plays another kind: first an SN synth tone, then the blocks
    const d = fill(o), msgs = o.sendAll.build(d, api.ctx);
    assert.deepEqual([msgs.length, addrOf(msgs[0]), Array.from(msgs[0].slice(11, 14))], [5, T.layerAt(0, 0) + 6, [93, 0, 0]]);
    api.send(msgs);
    assert.deepEqual(Array.from(await o.fetch(api)), Array.from(d));
    assert.equal(o.sendAll.build(d, api.ctx).length, 4);
    T.reset();
  });

  test(`${N}: the memory lists: select, edit, names; nothing is stored by them`, async () => {
    const { api, sim, toasts, ctx: c } = unit();
    for (const kind of T.KINDS) {
      const s = obj(kind).slots, n = T.BANKS[kind].length, names = [];
      await s.scanBank(api, n - 1, (i, name) => { names[i] = name; });
      assert.equal(names.filter(Boolean).length, 128, kind);
      assert.equal(s.writable(0), true);
      if (kind === 'tone') { T.target.tone = { n: 0, chosen: true }; }
      const d = await s.fetch(api, n - 1, 127);
      assert.equal(obj(kind).name(d).trimEnd(), names[127]);
      assert.equal(s.slotLabel(n - 1, 127), String(T.STORED[kind].count));
    }
    assert.deepEqual([sim.userWrites(), toasts.length], [0, 0]);
    // each kind is chosen where the unit keeps it
    T.reset(); T.target.liveset.n = 1; T.target.tone = { n: 8, chosen: true };
    assert.deepEqual([addrOf(obj('registration').slots.recall(1, 5, c)[0]), addrOf(obj('liveset').slots.recall(1, 5, c)[0]), addrOf(obj('tone').slots.recall(1, 5, c)[0])], [A('01 00 00 00'), T.partAt(1) + 1, T.partAt(2) + 1]);
    T.reset();
  });

  test(`${N}: whole sends: what plays now only, no registration selection, everything comes back`, async () => {
    for (const key of ALL) {
      const { sim, api, sent } = unit(), o = obj(key), d = fill(o);
      assert.equal(o.sendAll.memory, false, key);
      if (key === 'tone') await o.fetch(api);
      const msgs = o.sendAll.build(d, ctx());
      for (const m of msgs) { assert.equal(def.skipOnSend(m), null, key); assert.ok(addrOf(m) >= T.HELD.at + T.HELD.n, `${key}: the bytes that load a registration`); }
      const before = key === 'system' ? await o.fetch(api) : null;
      api.send(msgs);
      const back = await o.fetch(api);
      if (before) for (let i = 0; i < T.HELD.n; i++) d[i] = before[i];
      assert.deepEqual(Array.from(back), Array.from(d), key);
      for (const p of o.params) if (!p.picker && !p.program) api.send(p.send(readParam(d, p), api.ctx, d));
      assert.equal(sim.userWrites(), 0);
      for (const m of sent) assert.equal(def.skipOnSend(m), null);
    }
    // after the messages that load something, time
    assert.deepEqual([DT(T.SETUP, [83, 0, 1]), DT(T.partAt(0) + 1, [84, 0, 0]), DT(T.partAt(2), new Array(17).fill(0)), DT(T.layerAt(1, 3) + 6, [93, 0, 0]), DT(T.layerAt(1, 3) + 9, [1]), DT(T.partAt(0), [1])].map((m) => def.gapAfter(m)), [500, 400, 400, 200, 0, 0]);
    T.reset();
  });

  test(`${N}: files: sounds back from their messages, stored sounds named, dangerous messages left out on the way to the unit`, () => {
    for (const key of ALL) {
      const o = obj(key), d = fill(o), msgs = split(o.toSyx(d, ctx()));
      assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
      assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
    }
    const { sim, api } = unit();
    const run = (steps) => steps.flatMap((s) => { const got = sim.handle(Uint8Array.from(s.bytes(api.ctx))); if (!s.silentOk) assert.equal(got.length, s.expect, s.label); return got; }).map((m) => Uint8Array.from(m));
    const dump = run(def.fullDump.filter((s) => /^Stored .* 0*2$/.test(s.label))), items = def.libraryItems(dump);
    assert.deepEqual(items.map((i) => `${i.label}|${i.object}|${i.name.trim()}|${i.msgs.length}`), ['Stored Registration 002|registration|INIT REGIST|30', 'Stored Live set 0002|liveset|Demo Live Set 2|23', 'Stored SN synth tone 0002|tone|Demo Synth 2|4']);
    for (const i of items) assert.equal(obj(i.object).fromSyx(i.msgs).length, obj(i.object).size, i.label);
    // stored sounds of a file reach beforeWrite (roland-jupiter80-store.test.js); the messages of the librarian mode never come from a file
    for (const m of dump) assert.equal(def.skipOnSend(m), null);
    for (const v of [0, 1, 2]) assert.match(def.skipOnSend(DT(A('0F 00 10 10'), [v])), /whole user memory/);
    assert.deepEqual(def.tidySend([DT(A('0F 00 10 10'), [1])]), []);
    assert.match(def.skipOnSend(DT(T.userAt('tone', 0) + 4 * 128, [1])), /does not know/);
    // the dump: what plays now, then the 4864 stored sounds bank by bank, one request each
    assert.deepEqual([def.fullDump.length, new Set(def.fullDump.map((s) => s.entry)).size, def.fullDump.filter((s) => s.silentOk).length], [5 + 1 + 2 + 9 + 4864, 1 + 2 + 20 + 16, 9]);
    const now = run(def.requests).map((m) => Array.from(m));
    assert.equal(now.length, 5 + 30 + 2 * 23 + 2 * 4);
    const safe = def.tidySend(now);
    assert.deepEqual([safe.length, addrOf(safe[0]), safe[0].length - 13], [now.length, T.SETUP + 3, 17]);
    for (const a of ['02 00 03 00', '0F 00 02 05', '16 00 00 00', '70 00 00 00']) assert.match(def.skipOnSend(DT(A(a), [1])), /does not write/, a);
    for (const a of ['02 00 03 00', '16 00 00 00', '0F 00 00 00']) assert.match(def.skipOnSend(RQ(A(a), 64)), /outside/, a);
    for (const a of ['0F 00 02 05', '0F 00 04 05', '20 00 00 00']) assert.equal(def.skipOnSend(RQ(A(a), 64)), null, a);
    assert.match(def.describe(Uint8Array.from(now.at(-1))), new RegExp(`^${N} DT1 [0-9A-F ]{11} \\(61 bytes\\): Lower layer 1: tone$`));
  });

  test(`${N}: names: 16 characters for a registration and a live set, 12 for a tone`, () => {
    for (const [key, n] of [['registration', 16], ['liveset', 16], ['tone', 12]]) {
      const o = obj(key), d = o.init(), f = [].concat(o.nameField)[0];
      f.set(d, 'A long name that goes on');
      assert.equal(o.name(d).trimEnd(), 'A long name that goes on'.slice(0, n).trimEnd()); assert.equal(f.length, n);
      assert.ok(f.send(d, ctx(), o.init()).every((m) => T.place(addrOf(m)).object === key), key);
    }
  });

  test(`${N}: the simulator: values taken whole, scale tune, tones that load, name lists`, () => {
    const { sim } = unit(), get = (a, n) => sim.handle(RQ(a, n)).flatMap((m) => Array.from(m.slice(11, -2)));
    sim.handle(DT(T.SYSTEM + 10, [2, 1])); assert.deepEqual(get(T.SYSTEM + 12, 12).map((v) => v - 64), T.scaleNotes(2, 1));
    sim.handle(DT(T.SYSTEM + 13, [70])); assert.deepEqual(get(T.SYSTEM + 10, 1), [0], 'a note sets the type to CUSTOM');
    const cut = T.PLACES[0].at + 128 + 20, was = get(cut, 1)[0];
    sim.handle(DT(cut, [was ^ 1])); assert.deepEqual(get(cut, 1), [was ^ 1]);
    sim.handle(DT(T.layerAt(0, 0) + 6, [93, 0, 0])); assert.deepEqual(get(cut, 1), [was], 'the same three bytes load the tone again');
    sim.handle(DT(T.layerAt(0, 0) + 6, [86, 64, 0])); assert.deepEqual(get(cut, 1), []);
    const names = sim.handle(Uint8Array.from(T.listRequest(0x10, T.LIST.liveset, [84, 0, 0, 2])));
    assert.deepEqual(names.map((m) => Array.from(m.slice(11, -2))), [1, 2].map((n) => [84, 0, n - 1, ...chars(`Demo Live Set ${n} `)]));
    assert.deepEqual(sim.handle(Uint8Array.from(T.listRequest(0x10, T.LIST.liveset, [83, 0, 0, 2]))), []);
    const kept = get(T.userAt('tone', 3), 12); sim.handle(DT(T.userAt('tone', 3), [90])); assert.equal(sim.userWrites(), 1); assert.deepEqual(get(T.userAt('tone', 3), 12), kept, 'ignored, as by the OS');
  });

  test(`${N}: what the unit sets by itself, the editor sets too: the notes of a scale tune type`, () => {
    const o = obj('system'), d = o.init(), c = ctx(), p = (l) => par(o, 'system', l, 'Scale tune'), [type, key] = [p('Type'), p('Key')];
    writeParam(d, type, 2); writeParam(d, key, 1); key.after(d, 1, c);
    assert.deepEqual(Array.from(d.slice(p('C').offset, p('C').offset + 12)).map((v) => v - 64), T.scaleNotes(2, 1));
    assert.equal(p('C').dynamic(d, c).readOnly, true);
    writeParam(d, type, 0); assert.deepEqual(p('C').dynamic(d, c), {});
  });

  test(`${N}: translators: exact within the Jupiter-80 and for the synth tone of the INTEGRA-7, the main settings for other instruments`, () => {
    for (const key of T.KINDS) {
      const o = obj(key), d = fill(o), c = o.toCommon(d);
      assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d), key);
      const r = o.fromCommon({ ...c, extra: {} }, o.init());
      assert.equal(r.data.length, o.size); assert.ok(r.report.mapped.length, key);
    }
    // an SN synth tone goes to the INTEGRA-7 and back with its main settings
    const o = obj('tone'), d = o.init(), sn = integra.objects.find((x) => x.key === 'synth');
    writeParam(d, par(o, 't0', 'Cutoff'), 64); writeParam(d, par(o, 't0', 'Env Attack Time', 'Amplifier'), 33);
    const there = sn.fromCommon(o.toCommon(d), sn.init()).data, cut = sn.params.find((p) => p.section === 't0' && p.label === 'Cutoff');
    assert.equal(readParam(there, cut), 64);
    const back = o.fromCommon({ ...sn.toCommon(there), extra: {} }, o.init()).data;
    assert.equal(readParam(back, par(o, 't0', 'Cutoff')), 64);
    // a PCM wave goes over by its name: the two units number them differently
    const [wj, wi] = [par(o, 't0', 'Wave Number', 'Oscillator'), sn.params.find((p) => p.section === 't0' && p.label === 'Wave Number')], raw = (p, v) => [{ ...p, dynamic: undefined, options: undefined }, v];
    const both = FW.WAVES.findIndex((s, i) => s && INTEGRA_FW.WAVES.synth.includes(s) && INTEGRA_FW.WAVES.synth.indexOf(s) !== i) + 1;
    writeParam(d, ...raw(par(o, 't0', 'Wave', 'Oscillator'), 7)); writeParam(d, ...raw(wj, both));
    const pcm = sn.fromCommon(o.toCommon(d), sn.init()).data, number = readParam(pcm, wi);
    assert.equal(INTEGRA_FW.WAVES.synth[number - 1], FW.WAVES[both - 1]); assert.notEqual(number, both);
    assert.equal(readParam(o.fromCommon({ ...sn.toCommon(pcm), extra: {} }, o.init()).data, wj), both);
    // a live set's four layers, a registration's four parts
    const lv = obj('liveset').toCommon(obj('liveset').init()), rg = obj('registration').toCommon(obj('registration').init());
    assert.deepEqual([lv.parts.map((p) => p.on), rg.parts.map((p) => p.on), rg.parts[3].rhythm], [[true, false, false, false], [true, false, false, false], true]);
  });
}
