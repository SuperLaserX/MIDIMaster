// The MU15 editor against the unit's own operating system (V1.01) in an H8S interpreter, tools/yamaha/mu15_emu.mjs (not in git:
// skipped without it). Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-mu15.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = fs.existsSync(file('mu15_unit.mjs')) && fs.existsSync(file('mu50_check.mjs')) ? await import(file('mu15_unit.mjs').href) : null;
const C = U ? await import(file('mu50_check.mjs').href) : null;
const opt = { skip: U?.haveRom() ? false : 'firmware not present', timeout: 400000 };
const { X } = T, { MODE } = X, KEYS = ['system', 'effects', 'parts', 'drums'], SIZE = { parts: 128, drums: 16 };
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const same = (want, got, what, size) => assert.equal(C.differ(want, got, size), '', what);

function open() {
  const u = new U.Mu15Unit(def), e = U.editorOver(u, def);
  return {
    u, e, load: e.load,
    mode: (v) => u.onItsClock(() => T.changeModule(e.api('system', { form: async () => ({ mode: String(v) }) }))),
    /** Messages as the editor sends them, one right after the other; what the unit answers goes into the editor's data. */
    live(key, p, value) {
      const d = e.g.objectData[key], v = C.shown(p, d, e.g.ctx);
      writeParam(d, v, value);
      const out = list(obj(key).sendParam(p, readParam(d, v), d, e.g.ctx));
      p.after?.(d, value, e.g.ctx);
      const asks = out.filter((m) => (m[2] & 0xf0) === 0x20).length;
      const got = u.all(out);
      for (let t = 0; got.length < asks && t < 200; t += 4) { u.m.ms(4); got.push(...u.take()); }
      assert.equal(got.length, asks, `answers to ${p.key}`);
      if (got.length) { e.g.objectData[key] = X.applyMessages(key, got, e.g.objectData[key]).data; X.shareKit(e.g.objectData[key], p.part); } // as yamaha-xg-editor.js follow
    },
  };
}

test('MU15: identity, start values, every parameter live, Send, in both sound module modes: the OS holds what the editor shows', opt, async () => {
  const { u, e, load, mode, live } = open();
  const id = u.ask([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  assert.deepEqual(Array.from(id).slice(3), Array.from(def.simulate().handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0]).slice(3));
  for (const now of [MODE.XG, MODE.TG300B]) {
    const rnd = C.random(5 + now);
    await mode(now);
    assert.equal(e.g.objectData.system[7], now);
    for (const key of KEYS.slice(1)) same(X.startOf(key, now), await load(key), `${now} start ${key}`, SIZE[key]);
    for (const key of KEYS) {
      let n = 0;
      await load(key); // the parts' kits have changed the drum setups
      for (const p of obj(key).params) {
        if (key === 'drums' && ![13, 36, 52, 91].includes(p.addr[1])) continue;
        const v = C.shown(p, e.g.objectData[key], e.g.ctx);
        if (v.hidden || v.readOnly) continue;
        live(key, p, C.valueOf(v, rnd)); n++;
      }
      const want = Uint8Array.from(e.g.objectData[key]);
      same(want, await load(key), `${now} live ${key} (${n})`, SIZE[key]);
    }
    for (const key of KEYS) {
      const only = (p) => key !== 'parts' || (!['Element Reserve', 'Part Mode'].includes(p.label) && p.kind !== 'voice');
      const base = key === 'system' ? Uint8Array.from(e.g.objectData.system) : X.startOf(key, now);
      const d = C.fill(obj(key).params.filter(only), base, e.g.ctx, rnd);
      u.all(obj(key).sendAll.build(d, e.g.ctx));
      same(d, await load(key), `${now} Send ${key}`, SIZE[key]);
    }
  }
});

test('MU15: every effect type: taken, its start values, the highest and lowest value of each parameter', opt, async () => {
  const { e, load, live } = open();
  await load('effects');
  for (const kind of ['reverb', 'chorus', 'variation']) for (const t of X.EFFECT_TYPES[kind]) {
    const params = obj('effects').params, type = params.find((p) => p.key === `${kind}Type`);
    live('effects', type, t[0] * 128 + t[1]);
    same(Uint8Array.from(e.g.objectData.effects), await load('effects'), `${kind} ${t[2]}`);
    for (const end of ['min', 'max']) {
      for (const p of params.filter((x) => x.key.startsWith(`${kind}P`) && /P\d+$/.test(x.key))) {
        const v = C.shown(p, e.g.objectData.effects, e.g.ctx);
        if (!v.hidden) live('effects', p, v.options ? v.options.at(end === 'min' ? 0 : -1)[0] : v[end]);
      }
      same(Uint8Array.from(e.g.objectData.effects), await load('effects'), `${kind} ${t[2]} ${end}`);
    }
  }
});

test('MU15: voices and kits in XG: the names of the display; voices in TG300B: the names in the voice data', opt, async () => {
  const { u, e, load, live, mode } = open();
  await load('parts');
  const of = (label) => obj('parts').params.find((p) => p.part === 0 && p.label === label);
  let n = 0;
  for (const [bank] of X.BANK_OPTIONS) {
    live('parts', of('Bank'), bank);
    const { options } = C.shown(of('Voice'), e.g.objectData.parts, e.g.ctx);
    for (const [v, text] of options.filter((_x, i) => options.length < 20 || i % 5 === bank % 5)) {
      live('parts', of('Voice'), v);
      u.m.ms(40);
      assert.equal(u.show()[0], text.slice(4), `bank ${bank >> 7}/${bank & 127} ${text}`);
      n++;
    }
  }
  assert.ok(n > 1100, String(n));
  // TG300B: the display says only *TG300B*; the OS keeps a pointer to the part's voice, whose name lies 8 bytes before it
  await mode(MODE.TG300B);
  await load('parts');
  const l32 = (a) => u.m.mem.subarray(a, a + 4).reduce((s, x) => s * 256 + x, 0);
  let t = 0;
  for (const [bank] of C.shown(of('Bank'), e.g.objectData.parts, e.g.ctx).options) {
    live('parts', of('Bank'), bank);
    for (const [v, text] of C.shown(of('Voice'), e.g.objectData.parts, e.g.ctx).options.filter((_x, i) => i % 3 === (bank >> 7) % 3)) {
      live('parts', of('Voice'), v);
      u.m.ms(20);
      const at = l32(0xc0200a);
      assert.equal(String.fromCharCode(...u.m.mem.subarray(at - 8, at)).trim(), text.slice(4), `TG300B bank ${bank >> 7} ${text}`);
      t++;
    }
  }
  assert.ok(t > 900, String(t));
});

test('MU15: a kit chosen for a drum setup: its own settings, in both modes', opt, async () => {
  const { e, load, mode, live } = open();
  for (const now of [MODE.XG, MODE.TG300B]) {
    await mode(now);
    await load('parts'); await load('drums');
    const of = (label) => obj('parts').params.find((p) => p.part === 9 && p.label === label);
    const kits = now === MODE.XG ? X.KITS.map((k) => [k.msb, k.pgm]) : C.shown(of('Voice'), e.g.objectData.parts, e.g.ctx).options.map(([v]) => [0, v]);
    for (const [msb, pgm] of kits) {
      e.g.objectData.parts.set([msb, 0, pgm], 9 * 128 + 1);
      live('parts', of('Voice'), pgm);
      const d = X.startOf('drums', now);
      X.loadKitIn(now, d, 0, msb, pgm);
      same(d, await load('drums'), `${now} kit ${msb}/${pgm}`, 16);
    }
  }
});
