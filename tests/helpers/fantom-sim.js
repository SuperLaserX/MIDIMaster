// The editors of the Fantom generation (roland-fantom.js) with their simulator: connecting, banks, effects, files, saving, translators.
// What the units' own OS does with the messages: fantom-emu.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../../js/core/midi/roland.js';
import { fxFirst, fxTypes } from '../../js/devices/defs/roland-xv-map.js';
import xv from '../../js/devices/defs/roland-xv-5050.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

/** id, model: catalog; names: {patchA2: patch 2 of PRESET A, performance1: preset performance 1}; refused: what a refused store says; mfx: how many effects;
 * banks: the labels of its banks (LABELS); null: it has none. */
const LABELS = { a: 'PRESET A', b: 'PRESET B', user: 'USER 129-256', gm: 'GM2', gmKit: 'GM2 ROOM', perf: 'PRESET', card: 'CARD 1-128' };
export function fantomSim({ id, model, def, T, names, refused, mfx = 79, banks }) {
  const L = { ...LABELS, ...banks };
  const presetsOnly = (k) => !!T.STYLE[k] && !T.USER[k];
  const obj = (k, d = def) => d.objects.find((o) => o.key === k);
  const par = (o, section, label) => { const p = o.params.find((x) => x.section === section && x.label.toLowerCase() === label.toLowerCase()); assert.ok(p, `${section} ${label}`); return p; };
  const KINDS = def.objects.map((o) => o.key).filter((k) => k !== 'sample'); // samples: tests/roland-sample-audio.test.js
  const text = (m) => String.fromCharCode(...m);
  const addr = (m) => { const p = parseDt1(Uint8Array.from(m), T.MODEL); return p && addrToInt(p.addr); };

  /** The same editor without the reading of all user names on connecting, which takes most of the time. */
  const quick = (d = def) => ({ ...d, objects: d.objects.map((o) => (o.slots ? { ...o, slots: { ...o.slots, autoNames: [] } } : o)) });
  async function connected(d = def) {
    const { GenericContext } = await import('../../js/devices/generic/module.js');
    const { objectApi } = await import('../../js/devices/generic/objects.js');
    const errors = [];
    const host = {
      demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); }, // answers at once
      settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
      device: { value: {}, update(v) { Object.assign(this.value, v); } },
      setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
    };
    const g = new GenericContext(host, { id, model, sysex: '41' }, d);
    g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null;
    g.renderStatus = () => {};
    const done = new Promise((r) => g.on('standard-loaded', r));
    await g.connect();
    await done;
    return { g, errors, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: () => {} }) };
  }

  test('connecting reads what plays; sounds load for patch mode or a part; presets of arpeggios and chords load', async () => {
    const { g, errors, api } = await connected();
    assert.deepEqual(errors, []);
    assert.deepEqual([...g.loadedKeys].sort(), ['patch', 'performance', 'system']);
    const [patch, rhythm, perf] = ['patch', 'rhythm', 'performance'].map((k) => obj(k));
    const at = (k, l) => T.BANKS[k].findIndex((b) => b.label === l);
    assert.equal(patch.name(await patch.slots.fetch(api('patch'), at('patch', L.a), 1)).trim(), names.patchA2);
    assert.equal(patch.name(await patch.slots.fetch(api('patch'), at('patch', L.user), 127)).trim(), `Patch ${T.USER.patch[2]}`);
    assert.equal(rhythm.name(await rhythm.slots.fetch(api('rhythm'), at('rhythm', L.gm), 8)).trim(), L.gmKit);
    assert.equal(perf.name(await perf.slots.fetch(api('performance'), at('performance', L.perf), 0)).trim(), names.performance1);
    if (L.card) await assert.rejects(patch.slots.fetch(api('patch'), at('patch', L.card), 0), /did not load CARD/);
    T.target.patch = 9;
    try {
      await perf.slots.fetch(api('performance'), at('performance', L.perf), 0);
      await assert.rejects(patch.fetch(api('patch')), /Part 10 is a (rhythm set|drum kit) now/);
      assert.equal(patch.name(await patch.slots.fetch(api('patch'), at('patch', L.b), 0)).trim(), T.BANKS.patch[at('patch', L.b)].known[0].trim());
    } finally { T.target.patch = 'kbd'; }
    for (const mode of ['patch', 'perform']) {
      T.target.style = mode;
      try { for (const k of ['arp', 'chord', 'group', 'pattern'].filter((x) => obj(x))) for (const bank of presetsOnly(k) ? [0] : [0, 1]) assert.equal(obj(k).name(await obj(k).slots.fetch(api(k), bank, 5)).trim(), bank || presetsOnly(k) ? (T.PRESETS[k][5] ?? `Preset ${k} 006`).trim() : { arp: 'Arpeggio 006', chord: 'Chord 006', group: 'Group 006', pattern: 'Pattern 006' }[k], `${mode} ${k} ${bank}`); } finally { T.target.style = 'patch'; }
    }
    g.destroy();
  });

  test('every byte that means something has one parameter, in range and in its list, with a text of its own', () => {
    for (const key of KINDS) {
      const o = obj(key);
      const d = o.init();
      const seen = new Uint8Array(o.size);
      const c = { ...ctx, data: { [key]: d } };
      for (const p of o.params) {
        for (let i = 0; i < (p.nibbles || 1) + (p.bank ? 1 : 0); i++) seen[p.offset + i]++;
        const q = { ...p, ...(p.dynamic?.(d, c) || {}) };
        assert.ok(p.label && !/undefined|\bnull\b/.test(p.label), `${key} ${p.section} ${p.label}`);
        if (q.hidden) continue;
        const v = p.get ? p.get(d) : readParam(d, p);
        if (q.options) assert.ok(q.options.some(([x]) => x === v), `${key} ${p.section} ${p.label} ${v} in its list`);
        else assert.ok(v >= q.min && v <= q.max, `${key} ${p.section} ${p.label} ${v}`);
        if (q.format) for (const x of [q.min, v, q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.section} ${p.label} ${x}`);
      }
      assert.ok([...seen].every((n) => n === 1), `${key}: ${[...seen].findIndex((n) => n !== 1)}`);
    }
  });

  test('every effect type has its own parameters and first values, shows one of a synced pair, and sends type and values', () => {
    const o = obj('patch');
    for (const [kind, n] of [['mfx', mfx], ['chorus', 4], ['reverb', 6]]) {
      assert.equal(fxTypes(T.id, kind).length, n);
      const p = o.params.find((x) => x.fx === kind);
      for (let v = 0; v < n; v++) {
        const d = o.init();
        writeParam(d, p, v);
        p.after(d, v);
        const shown = o.params.filter((x) => x.typeOffset === p.typeOffset && x.fxSlot !== undefined && !x.dynamic(d, ctx).hidden);
        const type = fxTypes(T.id, kind)[v];
        assert.equal(shown.length, type.p.filter((x) => !x[6] || type.p.find((y) => (y[0] - type.p[0][0]) / 4 + (type.p[0][0] - (kind === 'mfx' ? 7 : 3)) / 4 === x[6][0])[4] === x[6][1]).length, type.name);
        for (const x of shown) { const q = { ...x, ...x.dynamic(d, ctx) }; const now = readParam(d, x); assert.ok(q.options ? q.options.some(([y]) => y === now) : now >= q.min && now <= q.max, `${type.name} ${q.label} ${now}`); }
        const m = p.send(v, ctx, d);
        assert.equal(m.slice(1).reduce((s, x) => s + x.length - 10 - T.MODEL.length, 0), fxFirst(T.id, kind, v).length, type.name);
      }
    }
  });

  if (T.autoSave) test('a store is its writes alone, because the unit saves by itself; no command ever goes out', () => {
    const o = obj('patch'), d = o.init(), two = T.BANKS.patch[1].user ? 1 : 0, m = o.slots.store(two, 5, ctx, d);
    assert.equal(addr(m[0]), T.userAddress('patch', 128 * two + 5));
    const danger = Uint8Array.from([0xf0, 0x41, 0x10, ...T.MODEL, 0x12, 0x0f, 0, 0x10, 0, 1, 0x60, 0xf7]);
    assert.deepEqual(def.tidySend([danger, ...m], ctx), m);
    assert.ok(m.every((x) => addr(x) >> 21 !== 0x0f));
    assert.equal(def.skipOnSend(danger), 'command');
    const page = def.unitSetup.some((x) => x.name === 'Librarian' && x.when === 'for Store'); // the page the unit needs for a store, if it needs one
    assert.equal(/saves it by itself\. Open its Librarian page first/.test(o.slots.note(0)), page);
    assert.match(o.slots.note(0), /saves it by itself\./);
    assert.equal(!!obj('system').actions, !page);
    // the unit writes its flash right after the store: the question says to keep it on
    for (const x of def.objects) if (x.slots?.store && x.key !== 'multi') assert.equal(/Keep the .+ switched on/.test(x.slots.storeQuestion?.(0, 0, ctx, d) ?? ''), !page, x.key);
  });
  else test('storing opens the memories, writes, saves once and closes them; other commands never go out', () => {
    const { store } = obj('patch').slots;
    const d = obj('patch').init();
    const m = store(1, 5, ctx, d);
    const [PC, SAVE] = [T.PC_MODE, T.SAVE].map((a) => addrToInt(a));
    assert.deepEqual([m[0], m[1], m.at(-2), m.at(-1)].map(addr), [PC, T.userAddress('patch', 133), SAVE, PC]);
    assert.deepEqual([m[0], m.at(-1)].map((x) => parseDt1(Uint8Array.from(x), T.MODEL).data[0]), [1, 0]);
    assert.equal(def.gapAfter(Uint8Array.from(m.at(-2))), 10000);
    const danger = Uint8Array.from([0xf0, 0x41, 0x10, ...T.MODEL, 0x12, 0x0f, 1, 0, 0, 0, 0x70, 0xf7]);
    const out = def.tidySend([...m, danger, ...store(0, 0, ctx, d)], ctx);
    assert.deepEqual(out.map(addr).filter((a) => a >> 21 === 0x0f), [PC, SAVE, PC]);
    assert.equal(def.skipOnSend(danger), 'command');
    assert.equal(def.tidySend([danger], ctx).length, 0);
    const live = obj('patch').sendAll.build(d, ctx);
    assert.deepEqual(def.tidySend(live, ctx), live);
  });

  /** Three patches of the Head Library into three memories (sendto.js): stored, or the page's own warning. */
  async function severalFromHeadLibrary(g, refuse) {
    const { installFakeDom, settle, answer } = await import('./fakedom.js');
    const { MainLibrary, MemoryFolder, KvStore } = await import('../../js/core/mainlib/store.js');
    const { makePatch, toBase64 } = await import('../../js/core/mainlib/format.js');
    const { sendToDevice } = await import('../../js/devices/generic/sendto.js');
    const { getDevice } = await import('../../js/devices/registry.js');
    const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
    const sub = await lib.createSub('Fantom');
    const o = obj('patch');
    await lib.addPatches(sub, [1, 2, 3].map((i) => {
      const d = o.init(); o.setName(d, `Library ${i}`);
      return makePatch({ name: `Library ${i}`, kind: 'patch', device: { id: id, maker: 'Roland', model }, native: { object: 'patch', bytes: toBase64(d) } });
    }));
    const restore = installFakeDom();
    try {
      const toasts = [], box = document.createElement('div'), add = box.appendChild.bind(box);
      box.appendChild = (el) => { toasts.push(el.textContent); return add(el); };
      document.getElementById = (id) => (id === 'toasts' ? box : null);
      g.entry = getDevice(id);
      g.setBusy ??= () => {};
      const job = sendToDevice(g, lib, await lib.allRows());
      await settle();
      await answer('Send');
      await job;
      assert.equal(toasts.filter((t) => /Stored 3 patch\(s\)/.test(t)).length, 1, toasts.join(' | '));
      assert.equal(toasts.some((t) => /Not kept or not checked: the user memories\./.test(t)), refuse, toasts.join(' | '));
    } finally { restore(); }
    assert.equal(o.name(await o.slots.fetch(Object.assign((await import('../../js/devices/generic/objects.js')).objectApi(g, o), { toast: () => {} }), 0, 2)).trim(), refuse ? 'Patch 003' : 'Library 3');
  }

  test('a store the unit refuses is found by reading back, and the user is told why; so is a refused save', async () => {
    const { checkStored } = await import('../../js/devices/generic/storecheck.js');
    for (const refuse of [false, true]) {
      const sim = Object.assign(def.simulate(), { refuse });
      const { g, errors } = await connected({ ...quick(), simulate: () => sim });
      const { objectApi } = await import('../../js/devices/generic/objects.js');
      for (const [k, bank, i] of [['patch', T.BANKS.patch[1].user ? 1 : 0, 5], ['performance', 0, 63], ['rhythm', 0, 2], ['arp', 0, 127], ['pattern', 0, 9], ['chord', 0, 3], ['group', 0, 31]].filter(([k]) => T.USER[k])) {
        const o = obj(k), d = o.init(), told = [], before = [...sim.mem.values()], saves = sim.saves();
        if (o.setName) o.setName(d, `Stored ${k}`);
        const api = Object.assign(objectApi(g, o), { toast: (t) => told.push(t) });
        const put = async () => { api.send(o.slots.store(bank, i, g.ctx, d)); };
        await put();
        assert.equal(await o.slots.stored(api, bank, i, d), !refuse, k);
        assert.equal(await checkStored(g, o, bank, i, d, put), !refuse, k);
        assert.equal(sim.pcMode(), 0);
        if (!refuse) { assert.ok(sim.saves() > saves); assert.deepEqual(told, []); continue; }
        assert.deepEqual([...sim.mem.values()], before);
        assert.equal(sim.saves(), 0);
        if (k === 'patch') assert.match(told[0], refused);
      }
      { // many stores at once
        const o = obj('patch'), told = [], api = Object.assign(objectApi(g, o), { toast: (t) => told.push(t) });
        const d = o.init(); o.setName(d, 'Many');
        const all = def.tidySend([1, 2, 3].flatMap((i) => o.slots.store(0, i, g.ctx, d)), g.ctx).map((x) => Uint8Array.from(x));
        api.send(all);
        assert.deepEqual(await def.afterSend(api, all), { lost: refuse ? ['the user memories'] : [], unread: [] });
      }
      await severalFromHeadLibrary(g, refuse);
      if (!T.autoSave) {
        const told = [], saves = sim.saves(), before = [...sim.mem.values()];
        const api = Object.assign(objectApi(g, obj('system')), { toast: (t) => told.push(t) });
        assert.equal(await obj('system').actions[0].run(api), !refuse);
        await g.client.drain();
        if (!refuse) assert.match(told.at(-1), / saved its memories\.$/); // said when the unit answers after the save
        assert.equal(sim.pcMode(), 0);
        assert.equal(sim.saves(), refuse ? 0 : saves + 1);
        assert.deepEqual([...sim.mem.values()], before);
      }
      assert.deepEqual(errors, []);
      g.destroy();
    }
  });

  test('the two ends of a range do not cross: the other one goes along, as on the unit', () => {
    let n = 0;
    for (const [k, at] of [['patch', 'tmt'], ['rhythm', 'k60']]) {
      const o = obj(k), ps = o.params.filter((p) => p.section === at);
      for (const [i, low] of ps.entries()) if (/range lower$/i.test(low.label)) {
        const high = ps[i + 1], d = o.init();
        writeParam(d, high, 50); writeParam(d, low, 70); low.after(d, 70, ctx);
        assert.deepEqual([readParam(d, low), readParam(d, high)], [70, 70]);
        writeParam(d, high, 30); high.after(d, 30, ctx);
        assert.deepEqual([readParam(d, low), readParam(d, high)], [30, 30]);
        n++;
      }
    }
    assert.equal(n, 12);
  });

  test('files: every object goes to a file and back, and a file splits into its memories', () => {
    for (const key of KINDS) {
      const o = obj(key);
      const d = o.init();
      if (o.setName) o.setName(d, 'A name');
      const syx = Uint8Array.from(o.toSyx(d, ctx));
      const msgs = [];
      for (let i = 0, s = 0; i < syx.length; i++) { if (syx[i] === 0xf0) s = i; if (syx[i] === 0xf7) msgs.push(syx.slice(s, i + 1)); }
      assert.deepEqual([...o.fromSyx(msgs)], [...d], key);
      const items = def.libraryItems(msgs);
      assert.equal(items.length, 1, key);
      assert.equal(items[0].object, key);
      if (o.setName) assert.equal(items[0].name.trim(), 'A name', key);
      if (o.slots?.store) {
        const stored = def.libraryItems(o.slots.store(0, 3, ctx, d).filter((x) => addr(x) >> 21 !== 0x0f).map((x) => Uint8Array.from(x)));
        assert.equal(stored.length, 1, key);
        assert.match(stored[0].label, /^User .* 004$/, key);
      }
    }
    const labels = def.requests.map((r) => r.label);
    for (const s of def.fullDump) if (typeof s === 'string') assert.ok(labels.includes(s), s); else if (s.request) assert.ok(labels.includes(s.request), s.request);
  });

  test('patches and performances go to an XV-5050 and come back; a library sound without Roland data finds waves and effects', () => {
    const [patch, perf] = [obj('patch'), obj('performance')];
    const d = patch.init();
    const set = (o, data, s, l, v) => writeParam(data, { ...par(o, s, l), dynamic: undefined, options: undefined }, v);
    const last = T.WAVES.length; // the second group, where there is one
    set(patch, d, 't0', 'Wave number L (mono)', 1); set(patch, d, 't0', 'Wave group ID', last);
    set(patch, d, 't0', 'Cutoff frequency', 77);
    const c = patch.toCommon(d);
    assert.equal(c.osc[0].wave, `rom:${T.WAVES[last - 1][0]}`);
    assert.deepEqual([...patch.fromCommon(c, patch.init()).data], [...d]);
    const plain = { ...c, extra: undefined };
    assert.deepEqual([par(patch, 't0', 'Wave group ID'), par(patch, 't0', 'Wave number L (mono)')].map((p) => readParam(patch.fromCommon(plain, patch.init()).data, p)), [last, 1]);
    const on5050 = obj('patch', xv).fromCommon(c, obj('patch', xv).init()).data;
    assert.equal(readParam(on5050, par(obj('patch', xv), 't0', 'Cutoff frequency')), 77);
    const back = patch.fromCommon(obj('patch', xv).toCommon(on5050), patch.init());
    assert.equal(readParam(back.data, par(patch, 't0', 'Cutoff frequency')), 77);
    const made = patch.fromCommon({ kind: 'patch', osc: [{ wave: 'saw', level: 1 }], filter: { type: 'lpf', cutoff: 0.5 }, effects: { modulation: { type: 'Phaser', level: 1 }, delay: { time: 0.3, feedback: 0.5, level: 0.6 } } }, patch.init()).data;
    assert.equal(fxTypes(T.id, 'mfx')[readParam(made, par(patch, 'mfx', 'MFX type'))].name, '11 PHASER');
    const delay = patch.toCommon(made).effects.delay;
    assert.ok(Math.abs(delay.time - 0.3) < 0.01 && Math.abs(delay.feedback - 0.5) < 0.02);
    // a part's keys are its zone's, on a unit with a keyboard
    const f = perf.fromCommon({ kind: 'performance', keyMode: 'split', splitPoint: 60, parts: [{ channel: 0, low: 60, high: 127 }, { channel: 0, low: 0, high: 59 }] }, perf.init()).data;
    const zone = (n) => ['lower', 'upper'].map((x) => readParam(f, perf.params.find((p) => p.key.startsWith(`${T.ZONE[0] ? 'z' : 'p'}${n}_`) && p.label.toLowerCase().replace('keyboard', 'key').endsWith(`key range ${x}`))));
    assert.deepEqual([zone(0), zone(1)], [[60, 127], [0, 59]]);
    assert.deepEqual(perf.toCommon(f).parts.slice(0, 2).map((p) => [p.low, p.high]), [[60, 127], [0, 59]]);
  });

  test('the simulated unit answers its identity, and the editor tells it from its relatives', () => {
    const [id] = def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]));
    assert.ok(def.identity(Uint8Array.from(id)));
    assert.ok(!def.identity(Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x10, 1, 0, 0, 0, 0, 0, 0, 0xf7])));
    assert.ok(def.recognise(Uint8Array.from(obj('patch').sendAll.build(obj('patch').init(), ctx)[0])));
    assert.match(def.describe(Uint8Array.from(obj('arp').sendAll.build(obj('arp').init(), ctx)[0])), /Arpeggio being played/);
    assert.equal(text(obj('patch').init().slice(0, 12)).trim(), '');
  });
  return Object.assign(connected, { quick });
}
