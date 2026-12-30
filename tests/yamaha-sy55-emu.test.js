// Yamaha SY55 and TG55: the editors against the units' own operating system (1.06, the same ROMs for both) in the project's emulator
// (tools/yamaha/sy55_emu.mjs with the ROMs in re/; skipped without them), with the editor's own pauses. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import sy55 from '../js/devices/defs/yamaha-sy55.js';
import tg55 from '../js/devices/defs/yamaha-tg55.js';
import * as F from '../js/devices/defs/yamaha-sy55-format.js';
import * as D from '../js/devices/defs/yamaha-sy55-data.js';
import { paramRange, readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const TOOL = new URL('../tools/yamaha/sy55_emu.mjs', import.meta.url);
const T = existsSync(TOOL) ? await import(TOOL.href) : null, skip = T?.haveRoms() ? false : 'no SY55 ROMs or emulator here';
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : [out]);
const WHERE = { voice: [0x40190, F.VOICE_SIZE], drum: [0x40190, F.DRUM_SIZE], multi: [0x400f0, F.MULTI_SIZE], system: [0x400e0, F.SYSTEM_SIZE] };

const booted = {};
/** A unit after its start, device number 1, its memory holding our own start sounds. */
function boot(model) {
  const def = model === 'SY55' ? sy55 : tg55, [V, R, M, S] = def.objects;
  if (!booted[model]) { const m = new T.Sy55({ model }); m.run(4e6); m.ram[0x200e6] = 1; booted[model] = { chip: m.saveChip(), ram: m.ram.slice(), p: [m.p7, m.panelAt] }; }
  const m = new T.Sy55({ model, ram: booted[model].ram });
  m.loadChip(booted[model].chip); m.ram.set(booted[model].ram); [m.p7, m.panelAt] = booted[model].p;
  const ctx = { deviceId: 0, channel: 0, data: {} }, slow = [], sent = [];
  const wait = (b) => Math.max(def.minGap, def.gapAfter(b), Math.ceil(b.length * 0.32));
  const send = (out) => list(out).forEach((b) => { sent.push(b); m.talk(Array.from(b), wait(b)); });
  const syx = () => { const out = m.out.filter((x) => x !== 0xfe), r = []; for (let i = out.indexOf(0xf0); i >= 0; i = out.indexOf(0xf0, i + 1)) { const e = out.indexOf(0xf7, i); if (e > 0) r.push(Uint8Array.from(out.slice(i, e + 1))); } return r; };
  const ask = (b, match) => {
    m.out = []; m.talk(Array.from(b), 0); let t = 0, r;
    while (!(r = syx().find((x) => match(null, x))) && t < 2500) { m.ms(5); t += 5; }
    if (!r) throw new Error('no reply');
    if (t > def.gapAfter(b)) slow.push([b.slice(12, 16).join(), t]);
    m.ms(Math.max(0, def.gapAfter(b) - t)); m.out = [];
    return { raw: r };
  };
  const g = { objectData: {}, setObjectData: (k, d) => { g.objectData[k] = d; }, client: { request: async (b, { match }) => ask(b, match) } };
  const api = { ctx, g, send, data: null, toast: (s) => { api.said = s; } };
  const mem = (kind) => Uint8Array.from(m.ram.subarray(WHERE[kind][0] - 0x20000, WHERE[kind][0] - 0x20000 + WHERE[kind][1]));
  return { m, def, ctx, send, ask, syx, api, mem, slow, sent, V, R, M, S };
}
const alive = (u) => { const d = u.ask(F.askDump(u.ctx, 'system'), (_m, r) => F.parseDump(r)?.kind === 'system'); return !!d; };
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
/** A voice as long as its elements: the rest is not sent. */
const used = (kind, d) => (kind === 'voice' ? d.slice(0, F.elAt(F.elements(d))).filter((_, i) => i < F.mixAt(F.elements(d)) || i >= F.EL) : d);

for (const model of ['SY55', 'TG55']) {
  test(`${model} OS: every object is read, sent, stored and chosen`, { skip }, async () => {
    const u = boot(model), { V, R, M, S, ctx, send, api, mem, slow } = u;
    api.data = V.init();
    const sys = await S.fetch(api);
    assert.equal(sys[F.DEVICE_AT], 1);
    sys[4] = 16; sys[9] = 1; sys[1] = 70;
    send(S.sendAll.build(sys, { ...ctx, data: { system: sys } }));
    assert.deepEqual(await S.fetch(api), sys);
    assert.deepEqual(mem('system'), sys);
    for (const [o, kind, slot] of [[V, 'voice', 61], [V, 'voice', 0], [R, 'drum', 1], [M, 'multi', 15]]) {
      const d = o.init();
      if (kind === 'voice') d[F.MODE] = slot ? 7 : 6;
      o.setName(d, `T ${kind} ${slot}`);
      send(o.sendAll.build(d, ctx));
      const at = mem(kind);
      assert.deepEqual(used(kind, at), used(kind, d), `${kind}: the start contents are values the unit keeps`);
      assert.deepEqual(await o.fetch(api), d, `${kind} read back`);
      send(o.slots.store(0, slot, ctx, d));
      assert.equal(await o.slots.stored(api, 0, slot, d), true, `${kind} stored`);
      send(o.sendAll.build(o.init(), ctx));
      send(o.slots.recall(0, slot, ctx)); u.m.ms(100);
      assert.deepEqual(await o.fetch(api), d, `${kind} chosen`);
      if (o !== V) continue;
      assert.equal(o.name(await o.slots.fetch(api, 1, slot)).length > 0, true);
    }
    for (const [o, i, want] of [[V, 0, D.PRESET_VOICES[0]], [V, 61, D.PRESET_VOICES[61]], [R, 1, D.PRESET_VOICES[63]], [M, 9, D.PRESET_MULTIS[9]]]) assert.equal(o.name(await o.slots.fetch(api, 1, i)), want);
    for (let i = 0; i < 80; i++) { // the unit's own presets: every value has its text
      const o = i < 62 ? V : i < 64 ? R : M, d = await o.slots.fetch(api, 1, i < 62 ? i : i < 64 ? i - 62 : i - 64);
      for (const p of o.params) { const v = view(p, d, ctx); if (v.hidden) continue; const x = readParam(d, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `preset ${i} ${p.key} ${x}`); }
    }
    // the wrong page: what plays goes to its own
    send(R.slots.recall(0, 1, ctx)); u.m.ms(100);
    assert.equal(V.name(await V.fetch(api)), 'T voice 0');
    assert.match(api.said, /drum set plays/);
    assert.equal(R.name(api.g.objectData.drum), 'T drum 1');
    assert.deepEqual(slow, [], 'the pauses cover the answers');
  });

  test(`${model} OS: both ends of every setting are kept, and nothing else moves`, { skip, timeout: 900000 }, async () => {
    const u = boot(model), { V, R, M, S, ctx, send, mem } = u;
    let n = 0;
    const sweep = (o, kind, d, only = () => true) => {
      send(o.sendAll.build(d, kind === 'system' ? { ...ctx, data: { system: d } } : ctx));
      for (const end of ['max', 'min']) for (const p of o.params) {
        const v = view(p, d, ctx);
        if (v.hidden || p.readOnly || !only(p) || /^(mode|fxtype)$|bank\d*$/.test(p.key) && kind !== 'multi' || (kind === 'system' && p.offset === F.PROTECT_AT && end === 'max')) continue;
        const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end], before = Uint8Array.from(d);
        writeShown(d, p, value, ctx);
        const out = list(o.sendParam(p, value, d, ctx));
        assert.ok(out.every((b) => b.length <= 11), p.key);
        send(out);
        const now = mem(kind);
        assert.equal(readParam(now, p), readParam(d, p), `${p.key} ${v.label} ${value}`);
        assert.ok(String(formatParam(v, value)).length, p.key);
        if (n++ % 9 === 0) assert.deepEqual(used(kind, now), used(kind, d), `${p.key} moved something else`);
        if (/_(nlo|nhi|vlo|vhi)$|^p\d+_on$|^on\d+$/.test(p.key)) { d.set(before); send(list(o.sendParam(p, 0, d, ctx))); }
      }
      assert.deepEqual(used(kind, mem(kind)), used(kind, d));
    };
    const v = V.init(); v[F.MODE] = 7;
    sweep(V, 'voice', v);
    const set = R.init(); for (let i = 0; i < F.KEYS; i++) set[F.KEY_AT + 8 * i] |= F.KEY_ON;
    sweep(R, 'drum', set, (p) => p.section === 'set' || [36, 37, 60, 96].some((k) => p.key.endsWith(String(k))));
    const multi = M.init(); for (let i = 0; i < 16; i++) multi[F.PART_AT + 9 * i] = F.PART_ON;
    sweep(M, 'multi', multi);
    sweep(S, 'system', Uint8Array.from([...S.init()].map((x, i) => (i === F.DEVICE_AT ? 1 : x))));
    assert.ok(n > 1200, String(n));
    assert.ok(alive(u));
  });

  test(`${model} OS: every effect type with its settings, the modes, the names`, { skip, timeout: 600000 }, async () => {
    const u = boot(model), { V, M, ctx, send, mem } = u, by = (o, k) => o.params.find((p) => p.key === k);
    for (const [o, kind] of [[V, 'voice'], [M, 'multi']]) {
      const d = o.init();
      send(o.sendAll.build(d, ctx));
      for (let t = 34; t >= 1; t--) {
        writeShown(d, by(o, 'fxtype'), t, ctx); send(o.sendParam(by(o, 'fxtype'), t, d, ctx));
        assert.deepEqual(used(kind, mem(kind)), used(kind, d), `type ${t}`);
        for (const end of ['max', 'min']) for (const k of ['fx1', 'fx2', 'fx3']) {
          const p = by(o, k), r = paramRange(view(p, d, ctx));
          writeShown(d, p, r[end], ctx); send(o.sendParam(p, r[end], d, ctx));
          assert.equal(mem(kind)[p.offset], d[p.offset], `type ${t} ${k} ${end}`);
          if (end === 'max') { send(F.change(ctx, 8, 0, p.offset - F.EFFECT, r.max + 1)); assert.ok(mem(kind)[p.offset] <= r.max, `type ${t} ${k} ends at ${r.max}`); send(o.sendParam(p, r[end], d, ctx)); }
        }
      }
    }
    const d = V.init();
    send(V.sendAll.build(d, ctx));
    for (const mode of [7, 6, 5, 7]) { writeShown(d, by(V, 'mode'), mode, ctx); send(V.sendParam(by(V, 'mode'), mode, d, ctx)); assert.deepEqual(used('voice', mem('voice')), used('voice', d), `mode ${mode}`); }
    for (const [o, kind] of [[V, 'voice'], [M, 'multi']]) {
      const x = o.init(), before = Uint8Array.from(x);
      send(o.sendAll.build(x, ctx));
      o.nameField.set(x, 'Az09 {}~!'); send(o.nameField.send(x, ctx, before));
      assert.equal(o.name(mem(kind)), o.name(x)); assert.deepEqual(used(kind, mem(kind)), used(kind, x));
    }
  });

  test(`${model} OS: an edit from another page brings the whole sound; dumps of any contents leave the unit running`, { skip, timeout: 600000 }, async () => {
    const u = boot(model), { V, R, M, ctx, send, mem, m } = u, by = (o, k) => o.params.find((p) => p.key === k);
    const v = V.init(), r = R.init(), x = M.init();
    for (const [o, kind, d, k, value] of [[M, 'multi', x, 'p1_vol', 33], [R, 'drum', r, 'vol36', 44], [V, 'voice', v, 'e1_vol', 55], [M, 'multi', x, 'p1_vol', 66], [V, 'voice', v, 'e1_vol', 77]]) {
      writeShown(d, by(o, k), value, ctx); send(o.sendParam(by(o, k), value, d, ctx));
      assert.deepEqual(used(kind, mem(kind)), used(kind, d), `${kind} ${k}`);
      writeShown(d, by(o, k), value + 1, ctx); const out = list(o.sendParam(by(o, k), value + 1, d, ctx)); assert.equal(out.length, 1); send(out);
      assert.deepEqual(used(kind, mem(kind)), used(kind, d));
    }
    // a key and a part that are off keep to the page until they are switched on
    for (const [o, kind, d, k, on] of [[R, 'drum', r, 'vol50', 'on50'], [M, 'multi', x, 'p7_vol', 'p7_on']]) {
      send(o.sendAll.build(d, ctx));
      writeShown(d, by(o, k), 21, ctx); assert.equal(o.sendParam(by(o, k), 21, d, ctx), null);
      writeShown(d, by(o, on), 1, ctx); send(o.sendParam(by(o, on), 1, d, ctx));
      assert.deepEqual(mem(kind), d, on);
    }
    let seed = 5; const rnd = (k) => { seed = step(seed); return (seed >> 8) % k; };
    for (let i = 0; i < 60; i++) {
      const [o] = [[V], [R], [M]][i % 3], d = o.init();
      if (o === V) d[F.MODE] = 5 + rnd(3);
      for (const p of o.params) { const q = view(p, d, ctx); if (q.hidden || rnd(3)) continue; const { min, max } = paramRange(q); writeShown(d, p, q.options ? q.options[rnd(q.options.length)][0] : min + rnd(max - min + 1), ctx); }
      send(o.sendAll.build(d, ctx));
      for (const [n, vel] of [[60, 100], [36, 127], [96, 1]]) m.talk([0x90, n, vel], 15);
      m.ms(60);
      for (const n of [60, 36, 96]) m.talk([0x80, n, 0], 5);
      const kind = o === V ? 'voice' : o === R ? 'drum' : 'multi';
      assert.deepEqual(used(kind, mem(kind)), used(kind, d), `round ${i}`);
    }
    assert.ok(alive(u));
  });

  test(`${model} OS: its display shows the page's texts`, { skip, timeout: 600000 }, async () => {
    const u = boot(model), { def, ctx, send, m } = u;
    const SHORT = { hold: 'hld', fixed: 'fix', through: 'THU', 'low pass': 'LPF', 'high pass': 'HPF', 'sample & hold': 'S/H', triangle: 'tri', 'saw up': 'up', 'saw down': 'dwn', square: 'squ', sine: 'sin', '1/2 octave': '1/2oct', '1 octave': '1oct', '2 octaves': '2oct', Aftertouch: '= AT', voice: 'vce', even: 'evn', 'the multi\'s own': '=multi' };
    const onUnit = (p, v, t) => {
      if (SHORT[t]) return SHORT[t];
      if (p.key.endsWith('_fix')) return 'norm'; if (p.key.endsWith('_amode')) return 'nrm';
      if (/^of channel/.test(t)) return `CH${t.match(/\d+/)[0].padStart(2)}`;
      if (v.label === 'Pan') return t === 'C' ? '+0' : t.replace('R', '+').replace('L', '-');
      if (v.label === 'Velocity Curve') return `=${t.replace(' ', '(').replace(/ (\d)$/, '-$1')}`;
      if (/Controller$/.test(v.label)) return `#=${t.match(/\d+/)[0].padStart(3)}`;
      if (v.label === 'Voice') return t.split(' ')[0];
      if (v.label === 'Wave' && /^\d+ /.test(t)) return `P${t.match(/\d+/)[0].padStart(2, '0')}`;
      return t.replace(/ (ms|sec|%|KHz|Hz|dB)$/, '').replace(/-1$/, (x) => (/^[A-G]/.test(t) ? '\\02' : x)).replace(/-2$/, (x) => (/^[A-G]/.test(t) ? '\\03' : x));
    };
    let n = 0;
    for (const o of def.objects) {
      const kind = o.key, d = o.init();
      if (kind === 'voice') d[F.MODE] = 7; if (kind === 'multi') for (let i = 0; i < 16; i++) d[F.PART_AT + 9 * i] = F.PART_ON;
      if (kind !== 'system') { send(o.sendAll.build(d, ctx)); m.ms(100); }
      for (const p of o.params) {
        if (p.readOnly || /^(mode|protect|card|notes)$|bank\d*$|^on|_on$|^alt|^out|_out$/.test(p.key) || /^e[23]_|^p([2-9]|1[0-5])_/.test(p.key) || (p.section === 'keys' && !/\D36$/.test(p.key))) continue;
        for (const x of [1, 0, 0.4]) {
          const v = view(p, d, ctx);
          if (v.hidden) continue;
          const { min, max } = paramRange(v), value = v.options ? v.options[Math.round(x * (v.options.length - 1))][0] : Math.round(min + x * (max - min));
          writeShown(d, p, value, ctx); send(o.sendParam(p, readParam(d, p), d, ctx)); m.ms(30);
          const t = p.key === 'fxtype' ? null : String(v.options ? v.options.find(([y]) => y === value)[1] : formatParam(v, value)), shown = m.screen().join('|');
          if (t !== null) assert.ok(shown.includes(onUnit(p, v, t)), `${kind} ${p.key} ${v.label}: "${t}" on the page, "${shown}" on the unit`);
          n++;
        }
      }
    }
    assert.ok(n > 600, String(n));
  });
}

test('SY55 OS: a setting moved on its panel comes to the page; the TG55 sends none', { skip }, async () => {
  for (const model of ['SY55', 'TG55']) {
    const { V, ctx, send, m, syx, mem } = boot(model), d = V.init();
    send(V.sendAll.build(d, ctx));
    m.out = [];
    // the panel keys sent as messages: a page further (the wave), then -1 three times and +1
    for (const k of [0x13, 0x24, 0x24, 0x24, 0x16]) for (const x of [0, 0x40]) { m.send(F.change(ctx, 0x0d, 0, k, x)); m.ms(65); }
    const got = syx().filter((b) => F.parseChange(b)?.group !== undefined);
    assert.notDeepEqual(mem('voice'), d);
    let next = d;
    for (const b of got) next = V.receive(b, next, ctx) ?? next;
    if (model === 'TG55') assert.equal(got.length, 0);
    else assert.deepEqual(used('voice', next), used('voice', mem('voice')));
  }
});
