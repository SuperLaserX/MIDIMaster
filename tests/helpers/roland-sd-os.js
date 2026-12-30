// Checks of the SD-90 / SD-80 editor against the unit's own OS in tools/roland/sd90 (used by tests/roland-sd90-emu.test.js and roland-sd80-emu.test.js):
// everything the editor sends is stored and read back, and every first value and sound name is the unit's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr } from '../../js/core/midi/roland.js';
import { fxFirst, FX } from '../../js/devices/defs/roland-xv-map.js';
import { AFX_TYPES, MIXER_TYPES, WAVES } from '../../js/devices/defs/roland-sd-fw.js';
import { step } from './random.js';

const tool = new URL('../../tools/roland/sd90/unit.mjs', import.meta.url);
const M = existsSync(tool) ? await import(tool) : null;
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const MODEL = [0, 0x48];

/** Returns what more checks of one unit need: check(what, fn) and the functions that talk to the unit. */
export function osTests({ def, T, unit, name }) {
  const skip = !M?.available(unit) && 'no image';
  const obj = (k) => def.objects.find((o) => o.key === k);
  let started = null;
  /** A started unit in Native mode, a new one for every check; send(messages), read(built) as the editor does. */
  const on = () => {
    if (!started) { started = M.powered(unit); send([def.templates[0].bytes(ctx)], 8e7); }
    return started;
  };
  const send = (msgs, quiet) => { for (const m of (typeof msgs[0] === 'number' ? [msgs] : msgs)) on().send([...m], quiet ?? (def.gapAfter(Uint8Array.from(m)) ? 2e7 : 25e4)); };
  // A large jump of an EQ or tone gain of the audio effect keeps the OS busy (up to 2e9 instructions seen); it answers after that.
  const at = (address, size, again = 3) => { const out = new Uint8Array(size); let n = 0; for (const [a, d] of on().ask(intToAddr(address), size)) { out.set(d, M.lin(a) - address); n += d.length; } if (n < size && again > -40) { if (again > 0) on().send([0xfe], 5e6); else on().m.run(1e8, () => false); return at(address, size, again - 1); } return n === size ? Array.from(out) : `${n} of ${size} bytes`; };
  const read = (built) => built.parts.map((p) => at(built.rebase(p.address), p.size));
  const check = (what, fn) => test(`${name}: ${what}`, { skip }, () => { started = null; fn(); });
  let seed = 11;
  const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
  /** Every parameter somewhere in its range; effect parameters in the range of their type. */
  function fill(o, pick) {
    const d = o.init();
    const c = { ...ctx, data: { [o.key]: d } };
    const types = o.params.filter((p) => p.fx || /^(AFX|Mixer) type$/.test(p.label));
    for (const p of types) { writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : rnd(p.max + 1)); p.after?.(d, readParam(d, p)); }
    for (const p of o.params) {
      if (types.includes(p) || p.bank || p.program) continue;
      const q = p.dynamic && (p.fxSlot !== undefined || /^AFX parameter/.test(p.label)) ? { ...p, ...p.dynamic(d, c) } : p;
      if (q.hidden && q.group !== 'Name') continue;
      const v = pick(q.min, q.max);
      writeParam(d, { ...p, options: undefined, dynamic: undefined }, q.options && !q.options.some(([x]) => x === v) ? q.options[rnd(q.options.length)][0] : v);
    }
    if (o.key === 'performance') T.PART.forEach((part, n) => { const b = T.BANKS[n % 5 ? 'patch' : 'rhythm'].filter((x) => !x.user); const bank = b[rnd(b.length)]; let i = rnd(128); while (!bank.known[i]) i = (i + 1) & 127; d.set([bank.msb, bank.lsb, i], part.offset + 4); });
    return d;
  }
  const same = (built, d, what) => read(built).forEach((got, i) => {
    const p = built.parts[i];
    const want = Array.from(d.slice(p.offset, p.offset + p.size));
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      const k = Array.isArray(got) ? got.findIndex((x, j) => x !== want[j]) : 0;
      const q = built.params.find((x) => x.offset <= p.offset + k && x.offset + (x.nibbles || 1) > p.offset + k);
      assert.fail(`${what} ${p.fw} ${intToAddr(p.address).map((x) => x.toString(16)).join(' ')} byte ${k} (${q?.section} ${q?.label}): sent ${want[k]}, read ${Array.isArray(got) ? got[k] : got}`);
    }
  });

  for (const key of def.objects.map((o) => o.key)) {
    check(`the OS keeps every value of the ${key} object`, () => {
      const o = obj(key);
      if (T.target[key] !== undefined) send(T.selectMsgs(ctx, key, T.BANKS[key][0], 0));
      for (const [what, pick] of [['lowest', (a) => a], ['highest', (_a, b) => b], ['any', (a, b) => a + rnd(b - a + 1)]]) {
        const d = fill(o, pick);
        send(o.sendAll.build(d, ctx));
        same(T.BUILT[key], d, `${key} ${what}`);
      }
      // one by one, as an edit on the page
      const d = Uint8Array.from(o.init());
      send(o.sendAll.build(d, ctx));
      const some = o.params.filter((p) => !p.dynamic && !p.hidden && !p.fx && p.group !== 'Name' && !/ type$/.test(p.label));
      for (let i = 0; i < 40; i++) { const p = some[rnd(some.length)]; writeParam(d, { ...p, options: undefined }, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); send([p.send(readParam(d, p), ctx, d)].flat(typeof p.send(0, ctx, d)[0] === 'number' ? 0 : 1)); }
      same(T.BUILT[key], d, `${key} edits`);
    });
  }

  check(`a new effect, audio effect or mixer type starts with the values the editor shows`, () => {
    const o = obj('performance');
    for (const type of o.params.filter((p) => p.fx).filter((p) => p.fx !== 'mfx' || p.group === 'MFX A')) {
      const fx = FX[type.fx];
      for (let t = type.max; t >= 0; t--) {
        send([[...type.send(t, ctx, o.init())][0]], 1e6);
        const got = at(type.address, fx.first + fx.params * 4);
        assert.equal(got[0], t, `${type.fx} ${t}`);
        const want = fxFirst(T.id, type.fx, t);
        const used = o.params.filter((p) => p.typeOffset === type.typeOffset && p.fxSlot !== undefined).filter((p) => { const d = o.init(); d[type.offset] = t; return !p.dynamic(d, ctx).hidden; });
        for (const p of used) { const k = p.fxSlot * 4; assert.deepEqual(got.slice(fx.first + k, fx.first + k + 4), want.slice(k, k + 4), `${type.fx} ${t} parameter ${p.fxSlot + 1}`); }
      }
    }
    if (!obj('audio')) return;
    const [audio, B] = [obj('audio'), T.BUILT.audio];
    const [mixer, afx] = ['Mixer type', 'AFX type'].map((l) => audio.params.find((p) => p.label === l));
    MIXER_TYPES.forEach((n, t) => { send([[...mixer.send(t, ctx, audio.init())][0]], 1.5e7); assert.deepEqual(at(B.parts[2].address, 68), T.mixerFirst(t), n); });
    for (const { value, name: n, p } of AFX_TYPES) { send([[...afx.send(value, ctx, audio.init())][0]], 6e6); assert.deepEqual(at(afx.address + 17, p.length * 4), T.afxFirst(value).slice(0, p.length * 4), n); }
  });

  check(`every bank loads its sounds under the names of the lists, with waves of the list`, () => {
    for (const kind of ['patch', 'rhythm']) for (const b of T.BANKS[kind].filter((x) => !x.user)) {
      const all = b.known.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
      for (const i of [all[0], all[all.length >> 1], all.at(-1)]) {
        send(T.selectMsgs(ctx, kind, b, i), 2e7);
        const base = T.partSound(T.target[kind]) + (kind === 'rhythm' ? T.RHYTHM_AT : 0);
        assert.equal(String.fromCharCode(...at(base, 12)).trim(), b.known[i], `${kind} ${b.label} ${i + 1}`);
        if (kind !== 'patch') continue;
        const o = obj('patch');
        const d = Uint8Array.from(read(T.BUILT.patch).flat());
        for (const t of [0, 1, 2, 3]) {
          const v = (l) => readParam(d, o.params.find((p) => p.section === `t${t}` && p.label === l));
          if (!readParam(d, o.params.find((p) => p.label === `Tone ${t + 1} Switch`))) continue;
          assert.deepEqual([v('Wave Group type'), v('Wave Group ID')], [0, 70], `${b.label} ${i + 1} tone ${t + 1}`);
          for (const l of ['Wave Number L (mono)', 'Wave Number R']) assert.ok(v(l) <= WAVES.length, `${b.label} ${i + 1} tone ${t + 1} ${l}`);
        }
      }
    }
  });
  return { check, on, send, at, read, fill, same, obj, ctx, start: (flash) => { started = M.powered(unit, flash); send([def.templates[0].bytes(ctx)], 8e7); } };
}
