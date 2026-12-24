// The checks shared by the MU80, MU90, MU100R and MU128 (tests/yamaha-mu80*.test.js ...): the editor against its simulator, and against
// the unit's own operating system in an interpreter (tools/yamaha/mu8x_unit.mjs, not in git: skipped without it).
// Not checks on hardware.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam, paramRange, formatParam } from '../../js/core/model/memmap.js';
import { splitSysex } from '../../js/core/midi/describe.js';
import { fullDumpSteps } from '../../js/devices/generic/fulldump.js';

const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const shown = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const OBJECTS = ['system', 'effects', 'parts', 'drums'];

export function muChecks({ def, _test: T }) {
  const { X, P } = T;
  const obj = (key) => def.objects.find((o) => o.key === key);
  const ctxOf = (mode = X.MODE.XG) => { const system = X.systemInit(); system[7] = mode; return { deviceId: 0, data: { system } }; };
  /** The parts of an open device the definition's functions use, over a simulator. */
  function open(sim = def.simulate()) {
    const sent = [];
    const g = {
      demo: true, objectData: {}, loadedKeys: new Set(), recentSent: new Map(), setBusy() {}, emit() {}, error(e) { throw e; },
      client: {
        on() {},
        send: async (b) => { sent.push(Array.from(b)); sim.handle(b); },
        request: async (b, { match }) => { sent.push(Array.from(b)); for (const r of sim.handle(b) ?? []) { const raw = Uint8Array.from(r); if (match(null, raw)) return { raw }; } throw new Error('no reply'); },
      },
      get ctx() { return { deviceId: 0, data: g.objectData, loaded: g.loadedKeys, names: {} }; },
    };
    const api = (key, extra = {}) => ({
      g, obj: obj(key), get ctx() { return g.ctx; }, get data() { return g.objectData[key] ?? obj(key).init(); },
      setData: (d) => { g.objectData[key] = Uint8Array.from(d); g.loadedKeys.add(key); }, toast() {},
      request: async (b, match, decode) => decode((await g.client.request(Uint8Array.from(b), { match: (_m, r) => match(r) })).raw), ...extra,
    });
    return { sim, g, sent, api, load: async (key) => { const d = await obj(key).fetch(api(key)); g.objectData[key] = d; g.loadedKeys.add(key); return d; } };
  }

  return {
    obj, open, ctxOf, shown, list,
    /** Every object reads back; every parameter's message puts its value into the simulator. */
    async simulator() {
      let o = open();
      for (const key of OBJECTS) assert.deepEqual(await o.load(key), obj(key).init(), key);
      for (const key of OBJECTS) {
        o = open();
        for (const k of OBJECTS) o.g.objectData[k] = obj(k).init();
        const d = o.g.objectData[key];
        for (const p of obj(key).params) {
          const v = shown(p, d, o.g.ctx);
          if (v.hidden || v.readOnly || ['Element Reserve', 'Part Mode'].includes(p.label) || p.kind === 'voice') continue;
          const value = v.options ? v.options.at(-1)[0] : paramRange(v).max;
          writeParam(d, v, value);
          for (const m of list(obj(key).sendParam(p, readParam(d, v), d, o.g.ctx))) o.sim.handle(Uint8Array.from(m));
          p.after?.(d, value, o.g.ctx);
          assert.equal(readParam(o.sim.mem[key], v), readParam(d, v), `${key} ${p.key}`);
          assert.ok(v.options || formatParam(v, value) !== '', p.key);
        }
      }
    },
    files() {
      // an effect type's own start values lie inside the ranges of its parameters
      for (const kind of ['reverb', 'chorus', 'variation', 'insertion']) for (const t of X.EFFECT_TYPES[kind] ?? []) for (let i = 0; i < 16; i++) {
        const s = X.fxParam(kind, t, i);
        if (!s || (t[2] === 'PHASER 2' && i === 11)) continue; // the units start it at 1 and take 4 to 124
        const v = kind === 'variation' ? (i < 10 ? t[6][i * 2] * 128 + t[6][i * 2 + 1] : t[6][i + 10]) : t[6][i];
        assert.ok(v >= (s.min ?? s.options[0][0]) && v <= (s.max ?? s.options.at(-1)[0]), `${kind} ${t[2]} ${s.label} ${v}`);
      }
      for (const o of def.objects) {
        const d = o.init();
        assert.equal(d.length, o.size, `${o.key}: every parameter has its place`);
        if (o.key === 'parts') d[11] = 33;
        assert.deepEqual(o.fromSyx(splitSysex(Uint8Array.from(o.toSyx(d, ctxOf())))), d, o.key);
      }
      for (let i = 0; i < P.PRESET_NAMES.length; i++) {
        const d = P.demoPreset(i);
        assert.equal(P.perfName(d), P.PRESET_NAMES[i]);
        assert.deepEqual(P.applyStored(P.storedMessages(d, 9, {}).map((m) => Uint8Array.from(m)), P.demoPreset(i + 1)), { data: d, count: P.BLOCKS.length, slot: 9 });
      }
    },
    async performances() {
      const o = open(), perf = obj('performance');
      await o.load('system');
      await assert.rejects(o.load('performance'), /PFM/);
      await T.changeModule(o.api('system', { form: async () => ({ mode: String(X.MODE.PERFORM) }) }));
      assert.equal(o.g.objectData.system[7], X.MODE.PERFORM);
      await assert.rejects(o.load('parts'), /PFM/);
      const d = await o.load('performance');
      assert.deepEqual(d, P.demoPreset(0));
      for (const p of perf.params) {
        const v = shown(p, d, o.g.ctx);
        if (v.hidden) continue;
        const value = v.options ? v.options.at(-1)[0] : paramRange(v).max;
        writeParam(d, v, value);
        for (const m of list(perf.sendParam(p, readParam(d, v), d, o.g.ctx))) o.sim.handle(Uint8Array.from(m));
        p.after?.(d, value, o.g.ctx);
        const i = d.findIndex((x, k) => x !== o.sim.own.edit[k]);
        assert.ok(i < 0, `${p.key}: byte ${i} is ${o.sim.own.edit[i]}, not ${d[i]}`);
      }
      perf.nameField.set(d, 'LD:My sound 123');
      for (const m of perf.nameField.send(d, o.g.ctx)) o.sim.handle(Uint8Array.from(m));
      assert.deepEqual(o.sim.own.edit, d);
      for (const m of perf.slots.store('int', 90, o.g.ctx, d)) o.sim.handle(Uint8Array.from(m));
      assert.deepEqual(await perf.slots.fetch(o.api('performance'), 'int', 90), d);
      assert.equal(await perf.slots.fetchName(o.api('performance'), 'int', 90), 'LD:My sound');
      for (const [bank, slot, want] of [['pre', 3, P.demoPreset(3)], ['int', 90, d]]) { for (const m of perf.slots.recall(bank, slot, o.g.ctx)) o.sim.handle(Uint8Array.from(m)); assert.deepEqual(o.sim.own.edit, want); }
      for (const m of perf.sendAll.build(P.demoPreset(8), o.g.ctx)) o.sim.handle(Uint8Array.from(m));
      assert.deepEqual(o.sim.own.edit, P.demoPreset(8));
    },
    async modes() {
      const o = open();
      await o.load('system');
      for (const mode of [...X.MODES.slice(1), ...X.MODES.slice(0, -1).reverse()].map(([m]) => m)) {
        await T.changeModule(o.api('system', { form: async () => ({ mode: String(mode) }) }));
        assert.equal(o.sim.own.mode, mode);
        assert.equal(o.g.objectData.system[7], mode, X.modeName(mode));
      }
      // in PFM: only what the unit sends there is asked for, shown and saved; after leaving it (here on the panel) the rest is read
      const sys = obj('system'), quiet = [...X.PFM_SILENT], gone = () => sys.params.filter((p) => shown(p, o.g.objectData.system, o.g.ctx).hidden).map((p) => p.key).sort();
      const inSim = () => { for (const [i, v] of [[4, 77], ...(X.adStereo ? [[X.STEREO_AT, 1]] : [])]) o.sim.mem.system[i] = v; };
      await T.changeModule(o.api('system', { form: async () => ({ mode: String(X.MODE.PERFORM) }) }));
      inSim();
      delete o.g.objectData.system;
      const inPfm = await o.load('system');
      assert.equal(inPfm[7], X.MODE.PERFORM);
      assert.deepEqual(gone(), quiet.sort());
      for (const p of sys.params) if (quiet.includes(p.key)) assert.ok(sys.note(o.g.ctx).includes(p.label), p.key);
      assert.equal(/does not send/.test(sys.note(o.g.ctx)), quiet.length > 0);
      if (X.unit.pfmDeaf) {
        const map = sys.params.find((p) => p.key === 'set12');
        assert.match(obj('performance').note(o.g.ctx), /Map MU100Native/);
        o.g.objectData.system[map.offset] = 0; // known from another mode: the names stay with it
        assert.equal((await o.load('system'))[map.offset], 0);
        assert.match(obj('performance').note(o.g.ctx), /Map MU basic/);
      }
      assert.equal(sys.toSyx(inPfm, o.g.ctx).some((v, i, l) => v === 0xf0 && l[i + 3] === X.XG && !l[i + 4]), !X.unit.pfmDeaf, 'nothing unread in a file');
      for (const m of X.moduleMessages(X.MODE.XG, {})) o.sim.handle(Uint8Array.from(m));
      inSim();
      await o.load('parts');
      if (quiet.length) { assert.equal(o.g.objectData.system[4], 77); assert.equal(o.g.objectData.system[X.STEREO_AT], 1); }
      assert.equal(o.g.objectData.system[7], X.MODE.XG);
      assert.deepEqual(gone(), []);
      // RcvGMExcl off: the unit takes no such change, so none is sent
      o.g.objectData.system[X.SETTINGS_AT + 3] = 0;
      const said = [], n = o.sent.length;
      await T.changeModule({ ...o.api('system', { form: async () => ({ mode: '1' }) }), toast: (t) => said.push(t) });
      assert.match(said[0], /is off/);
      assert.equal(o.sent.length, n);
    },
    async liveVoice() {
      const o = open();
      for (const k of ['system', 'parts']) await o.load(k);
      def.connectTasks[0].run(o.api('system'));
      o.sent.length = 0;
      const d = o.g.objectData.parts, bank = obj('parts').params.find((p) => p.part === 2 && p.label === 'Bank');
      writeParam(d, bank, 127 * 128);
      const out = obj('parts').sendParam(bank, 127 * 128, d, o.g.ctx);
      assert.equal(out.length, 3, 'bank MSB, LSB and program; no request among them');
      for (const m of out) o.sim.handle(Uint8Array.from(m));
      await new Promise((r) => { setTimeout(r, 5); });
      assert.deepEqual(o.sent, [X.xgRequest({}, [8, 2, 0])]);
      assert.equal(o.g.objectData.parts[2 * 128 + 7], 3, 'the kit made it a drum part');
    },
    dump() {
      const sim = def.simulate(), msgs = [];
      for (const s of fullDumpSteps(def)) {
        const r = sim.handle(Uint8Array.from(s.bytes({ deviceId: 0 }))).map((x) => Uint8Array.from(x));
        if (s.silentOk && !r.length) continue;
        assert.ok(r.length === 1 && s.accept(r[0]), s.label);
        assert.ok(def.recognise(r[0]) && def.isOwn(r[0]) && !def.neverSend(r[0]), s.label);
        msgs.push(r[0]);
      }
      const items = def.libraryItems(msgs);
      assert.equal(items.length, 4 + P.memories);
      for (const it of items) assert.ok(obj(it.object).fromSyx(it.msgs), it.key);
    },
    library() {
      for (const [key, change] of [['parts', 11], ['drums', 2], ['effects', 12], ['performance', 60]]) {
        const o = obj(key), d = o.init();
        d[change] = 21;
        assert.deepEqual(o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(d))), o.init()).data, d, key);
      }
      const e = obj('effects').fromCommon({ kind: 'effect', effects: { reverb: { type: 'Plate', seconds: 2 }, delay: { ms: 300, feedback: 0.5 }, chorus: { type: 'Flanger', rate: 0.3 } } }, obj('effects').init());
      assert.equal(X.typeOf('reverb', e.data)[2], 'PLATE');
      assert.equal(X.typeOf('variation', e.data)[2], 'DELAY L,R');
    },
  };
}

// ------------------------------------------------------------------ against the unit's own operating system
const tool = (f) => new URL(`../../tools/yamaha/${f}`, import.meta.url);
const have = ['mu50_unit.mjs', 'mu50_check.mjs', 'mu8x_unit.mjs'].every((f) => fs.existsSync(tool(f)));
const U = have ? await import(tool('mu8x_unit.mjs').href) : null;
const C = have ? await import(tool('mu50_check.mjs').href) : null;
export const muOptions = (img) => ({ skip: U?.haveRom(img) ? false : 'firmware not present', timeout: 1200000 });

export function muUnitChecks({ def, _test: T }, img) {
  const { X, P } = T;
  const obj = (key) => def.objects.find((o) => o.key === key);
  const begin = (seed = 5) => { const u = new U.Mu8xUnit(def, img); const e = U.editorOver(u, def); Object.defineProperty(u, 'ctx', { get: () => e.g.ctx }); return { u, e, rnd: C.random(seed) }; };
  const size = { parts: 128, drums: X.NOTE_SIZE };
  const same = (want, got, what, n) => assert.equal(C.differ(want, got, n), '', what);
  const change = (u, e, mode) => u.onItsClock(() => T.changeModule(e.api('system', { form: async () => ({ mode: String(mode) }) })));
  const live = (u, e, key, p, value) => {
    const d = e.g.objectData[key], v = C.shown(p, d, e.g.ctx);
    writeParam(d, v, value);
    const out = list(obj(key).sendParam(p, readParam(d, v), d, e.g.ctx));
    p.after?.(d, value, e.g.ctx);
    for (const m of out) {
      if ((m[2] & 0xf0) !== 0x20) { u.send(m, e.g.ctx); continue; }
      const r = u.ask(m), k = X.placeOf(X.parseXg(r).addr).key; // as the editor's own follow-up: into the page it belongs to
      if (e.g.objectData[k]) e.g.objectData[k] = X.applyMessages(k, [r], e.g.objectData[k]).data;
    }
  };
  // the start values are those of XG On: after power on the MU90 has 0 in two effect bytes nothing uses
  const xgOn = (u) => { u.send(X.XG_ON({})); u.m.ms(800); };
  const SAMPLE = [13, 36, 60, 91];
  /** An object as the unit has it. The later units pause so long that their drum setups are read in part: some notes of each, over `base`. */
  const load = async (u, e, key, base) => {
    if (!X.unit.waitsInterval) return e.load(key);
    if (key === 'few') { let d = Uint8Array.from(base); for (const b of X.BLOCKS.parts.filter((x) => x.addr[0] < 0x10 && x.addr[1] < 4)) d = X.applyMessages('parts', [u.ask(X.xgRequest({}, b.addr))], d).data; return d; }
    if (key !== 'drums') return e.load(key);
    let d = Uint8Array.from(base);
    for (const b of X.BLOCKS.drums.filter((x) => SAMPLE.includes(x.addr[1]))) { const r = u.ask(X.xgRequest({}, b.addr)); d.fill(255, b.at, b.at + b.size); d = X.applyMessages('drums', [r], d).data; }
    return d;
  };
  /** Effects without the bytes their types do not use: a type chosen alone fills them, a bulk dump leaves them at 0. */
  const used = (key, d) => {
    if (key !== 'effects' && key !== 'performance') return d;
    const e = Uint8Array.from(d);
    for (const p of key === 'effects' ? X.PARAMS.effects : P.PERF) if (p.dynamic && C.shown(p, d, {}).hidden) {
      const ins = key === 'effects' && /^insert(\d)([PW])(\d+)$/.exec(p.key); // parameters 1-10 of the later units are in two places
      const twin = ins && X.PARAMS.effects.find((q) => q.key === `insert${ins[1]}${ins[2] === 'P' ? 'W' : 'P'}${ins[3]}`);
      if (twin && !C.shown(twin, d, {}).hidden) continue;
      e.fill(0, p.offset, p.offset + (p.size || 1));
    }
    return e;
  };
  /** AD PartLock and EQ Lock off: with them on the OS takes no change of the A/D parts and the EQ. */
  const unlock = (u, e) => { for (const i of [1, 2]) live(u, e, 'system', obj('system').params.find((p) => p.key === `set${i}`), 0); };
  /** The presets as its own ROM holds them, where they are plain records there (not the MU128's and MU1000's). */
  const romPresets = () => ({ rom: T.PRE.fw ? T.PRE.fw.open(fs.readFileSync(new URL(`../../re/yamaha/mu/img/${img}.bin`, import.meta.url))) : null, size: X.unit.data.PRESET_SIZE });
  /** A new unit's memories hold the presets, again and again. */
  const romMemories = (sim) => { const { rom, size } = romPresets(); if (rom) sim.own.memory.forEach((_m, i, l) => { const k = i % T.PRE.names.length; l[i] = P.fromRecord(rom.subarray(k * size, (k + 1) * size)); }); };
  return {
    /** Start values and every parameter sent live. */
    async live(keys, seed) {
      const { u, e, rnd } = begin(seed);
      xgOn(u);
      await e.load('system');
      for (const key of keys) { const d = X.INIT[key](); same(d, await load(u, e, key, d), `start ${key}`, size[key]); e.g.objectData[key] = d; }
      const of = { parts: (p) => p.ad !== undefined || [0, 9, 20, 40].includes(p.part), drums: (p) => [13, 36, 91].includes(p.addr[1]) };
      for (const key of keys) {
        for (const p of obj(key).params.filter(of[key] ?? (() => true))) { const v = C.shown(p, e.g.objectData[key], e.g.ctx); if (!v.hidden && !v.readOnly) live(u, e, key, p, C.valueOf(v, rnd)); }
        const want = Uint8Array.from(e.g.objectData[key]);
        same(want, await load(u, e, key, want), `live ${key}`, size[key]);
        if (key === 'parts' && e.g.objectData.effects) same(Uint8Array.from(e.g.objectData.effects), await e.load('effects'), 'effects after the A/D programs');
        if (key === 'system') unlock(u, e);
      }
    },
    /** Every type of an effect, chosen live, with every parameter it has (the insertion types spread over all insertion effects). */
    async types(kinds, seed) {
      const { u, e, rnd } = begin(seed), P0 = X.PARAMS.effects;
      xgOn(u);
      await e.load('system');
      await e.load('effects');
      const wrong = [];
      for (const kind of kinds) {
        const n = kind === 'insertion' ? X.unit.insertions ?? 1 : 1;
        X.EFFECT_TYPES[kind].forEach((t, i) => {
          const at = i % n, name = kind === 'insertion' ? `insert${at + 1}` : kind, mine = P0.filter((p) => new RegExp(`^${name}(Type|[PW]\\d+)$`).test(p.key));
          live(u, e, 'effects', mine[0], t[0] * 128 + t[1]);
          for (const p of mine.slice(1)) { const v = C.shown(p, e.g.objectData.effects, e.g.ctx); if (!v.hidden) live(u, e, 'effects', p, C.valueOf(v, rnd)); }
          const want = e.g.objectData.effects;
          let got = Uint8Array.from(want);
          for (const b of X.BLOCKS.effects) if (kind === 'insertion' ? b.addr[0] === 3 && b.addr[1] === at && (!b.when || b.when(want)) : b.addr[0] === 2 && b.addr[1] === 1) got = X.applyMessages('effects', [u.ask(X.xgRequest({}, b.addr))], got).data;
          const d = mine.filter((p) => { const v = C.shown(p, want, e.g.ctx); return !v.hidden && readParam(want, v) !== readParam(got, v); }).map((p) => `${p.key} ${readParam(want, p)} / ${readParam(got, p)}`).join(', ');
          if (d) wrong.push(`${name} ${t[0]}/${t[1]} ${t[2]}: ${d}`);
          e.g.objectData.effects = got;
        });
      }
      assert.deepEqual(wrong, []);
    },
    /** Send all, with random values and with element reserves moved between parts. */
    async sendAll(keys, seed) {
      const { u, e, rnd } = begin(seed);
      await e.load('system');
      for (const key of keys) {
        const only = (p) => key !== 'parts' || (!['Element Reserve', 'Part Mode'].includes(p.label) && p.kind !== 'voice');
        const d = C.fill(obj(key).params.filter(only), obj(key).init(), e.g.ctx, rnd);
        if (key === 'system') d[7] = X.MODE.XG;
        if (key === 'parts') [0, 0, 10, 0, 0, 4, 4].forEach((v, p) => { d[p * 128] = v; });
        u.all(obj(key).sendAll.build(d, e.g.ctx));
        same(used(key, d), used(key, await load(u, e, key, d)), `Send all ${key}`, size[key]);
        if (key === 'system') unlock(u, e);
      }
    },
    async modes(list = X.MODES.map(([m]) => m)) {
      const { u, e, rnd } = begin();
      await e.load('system');
      for (const mode of list) {
        if (process.env.MU_LOG) console.log('mode', mode, new Date().toISOString().slice(11, 19));
        await change(u, e, mode);
        assert.equal(e.g.objectData.system[7], mode, X.modeName(mode));
        if (mode === X.MODE.PERFORM) {
          // the System page of an editor opened now: the unit answers each request made, and none of those left out
          assert.match(u.show().join(' '), /Pre 001/);
          const sys = obj('system'), was = e.g.objectData.system, tran = sys.params.find((p) => p.label === 'SysTran');
          delete e.g.objectData.system;
          same(was, await e.load('system'), 'System page in PFM');
          live(u, e, 'system', tran, 0x43);
          same(e.g.objectData.system, await e.load('system'), 'SysTran set in PFM');
          live(u, e, 'system', tran, 0x40);
          u.m.ms(400);
          const ask = (key) => (key === 'adStereo' ? X.ownAsk({}, [0x11, 0, 0], X.XG) : key === 'set12' ? X.ownAsk({}, [0, 0, 0x12]) : X.xgRequest({}, [0, 0, 0]));
          for (const key of X.PFM_SILENT) assert.equal(u.ask(ask(key), (r) => r[1] === 0x43, { rest: 300 }), null, `${key} is silent in PFM`);
        } else if (X.PFM_SILENT.size && mode === X.MODE.XG) same(e.g.objectData.system, await e.load('system'), 'all of the System page after PFM');
        if (mode === X.MODE.XG || mode === X.MODE.PERFORM) continue;
        await e.load('parts');
        assert.equal(e.g.objectData.system[7], mode, 'reading the parts keeps the mode');
        const of = (label) => obj('parts').params.find((p) => p.part === 1 && p.label === label);
        const ask = () => { e.g.objectData.parts = X.applyMessages('parts', [u.ask(X.xgRequest({}, [8, 1, 0]))], e.g.objectData.parts).data; };
        const words = () => u.show().join(' ').replace(/ +/g, ' ');
        for (let k = 0; !/ ?02 /.test(`${u.show().join(' ').slice(0, 24)} `); k++) { assert.ok(k < 40, `part 2 on the display: ${words()}`); u.m.press('PART+'); }
        for (let i = 0; i < 12; i++) {
          const d = e.g.objectData.parts, bank = C.shown(of('Bank'), d, e.g.ctx);
          writeParam(d, bank, C.valueOf(bank, rnd));
          const voice = C.shown(of('Voice'), d, e.g.ctx), [value, text] = voice.options[rnd(voice.options.length)];
          writeParam(d, voice, value);
          u.all(obj('parts').sendParam(of('Voice'), value, d, e.g.ctx));
          u.m.ms(300);
          ask();
          assert.ok(words().includes(text.slice(4).replace(/ +/g, ' ')), `${X.modeName(mode)} ${text}: ${words()}`);
        }
        for (const label of ['Pan', 'Volume', 'Note Shift', 'Filter Cutoff', 'Reverb Send']) live(u, e, 'parts', of(label), paramRange(of(label)).min + 5);
        const want = Uint8Array.from(e.g.objectData.parts);
        const again = () => (X.unit.waitsInterval ? load(u, e, 'few', want) : e.load('parts')); // parts 1-4 of the later units
        same(want, await again(), 'live', 128);
        want[128 + 14] = 20; want[3 * 128 + 11] = 9;
        u.all(obj('parts').sendAll.build(want, e.g.ctx));
        const got = await again();
        // a kit's bank: 127 until the part gets a program
        if (X.unit.kitBank127) for (const x of [want, got]) for (let p = 0; p < X.PARTS; p++) if (x[p * 128 + 7]) x[p * 128 + 1] = 0;
        same(want, got, 'Send all', 128);
      }
    },
    async performances() {
      const { u, e, rnd } = begin(), perf = obj('performance'), { PRE } = T;
      const { rom, size } = romPresets();
      if (PRE.fw) assert.equal(rom?.length, size * PRE.names.length);
      const inRom = (i, d, what) => { if (rom) same(P.fromRecord(rom.subarray(i * size, (i + 1) * size)), d, what); assert.equal(P.perfName(d).trim(), PRE.names[i]); };
      await e.load('system');
      await assert.rejects(e.load('performance'), /PFM/);
      await assert.rejects(u.onItsClock(() => perf.slots.fetch(e.api('performance'), 'pre', 5)), /PFM/, 'nothing is recalled in another mode');
      await change(u, e, X.MODE.PERFORM);
      await assert.rejects(e.load('parts'), /PFM/);
      const d = await e.load('performance');
      inRom(0, d, 'the edit buffer is preset 1');
      for (const p of P.PERF) {
        const v = C.shown(p, d, e.g.ctx);
        if (v.hidden) continue;
        const value = C.valueOf(v, rnd);
        writeParam(d, v, value);
        u.all(list(perf.sendParam(p, readParam(d, v), d, e.g.ctx)));
        p.after?.(d, value, e.g.ctx);
      }
      perf.nameField.set(d, 'MM:Test 1x+z');
      u.all(perf.nameField.send(d, e.g.ctx));
      same(d, await e.load('performance'), 'live');
      u.all(perf.sendAll.build(P.demoPreset(17), e.g.ctx));
      same(P.demoPreset(17), await e.load('performance'), 'Send all');
      u.all(perf.slots.store('int', 77, e.g.ctx, d));
      same(used('performance', d), used('performance', await u.onItsClock(() => perf.slots.fetch(e.api('performance'), 'int', 77))), 'stored');
      u.all(perf.slots.recall('int', 77, e.g.ctx));
      u.m.ms(400);
      same(used('performance', d), used('performance', await e.load('performance')), 'played');
      for (const i of [5, P.PRESET_NAMES.length - 1]) {
        u.all(perf.slots.recall('pre', i, e.g.ctx));
        u.m.ms(400);
        inRom(i, await e.load('performance'), `preset ${i + 1}`);
      }
      const read = await u.onItsClock(() => perf.slots.fetch(e.api('performance'), 'pre', 9)); // recalled, read and kept
      inRom(9, read, 'preset 10 by the editor'); assert.deepEqual(PRE.kept.get(9), read); same(read, await e.load('performance'), 'the unit plays it'); PRE.kept.clear();
    },
    /** The complete dump: every request answered at the first try, with its own pause; a unit with its start values gives what the
     *  simulator gives. every: only each such step of the long lists */
    dump(every = 1) {
      const { u } = begin(), all = fullDumpSteps(def), steps = all.filter((s, i) => i % every === 0 || !(/Drum|Performance/.test(s.label))), sim = def.simulate();
      romMemories(sim);
      xgOn(u);
      for (const s of steps) {
        // asked again once, as the app does it
        const b = s.bytes({ deviceId: 0 }), ask = () => u.ask(Array.from(b), s.accept, { rest: s.gap, wait: s.timeout }), r = ask() ?? ask();
        if (s.silentOk && !r) { assert.deepEqual(sim.handle(Uint8Array.from(b)), [], s.label); continue; }
        assert.ok(r, s.label);
        if (X.unit.perf?.later && b[3] === P.MODEL) continue; // its memories as delivered are not in the definition
        assert.equal(Buffer.from(r).toString('hex'), Buffer.from(sim.handle(Uint8Array.from(b))[0]).toString('hex'), s.label);
      }
    },
  };
}
