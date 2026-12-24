// Yamaha SY55 and TG55: messages, parameters, simulator, dumps, translation (docs/devices/yamaha-sy55.md). Their own OS: yamaha-sy55-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sy55 from '../js/devices/defs/yamaha-sy55.js';
import tg55 from '../js/devices/defs/yamaha-tg55.js';
import * as F from '../js/devices/defs/yamaha-sy55-format.js';
import * as D from '../js/devices/defs/yamaha-sy55-data.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : [out]);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, key) => o.params.find((p) => p.key === key);
function open(def) {
  const sim = def.simulate(), sent = [], ctx = { deviceId: 0, channel: 0, data: {} };
  sim.mem.system[F.DEVICE_AT] = 1;
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: ctx.data, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } } };
  const api = { g, ctx, data: def.objects[0].init(), send: (b) => list(b).forEach((x) => { sent.push(Array.from(x)); handle(x); }), toast: (s) => { api.said = s; } };
  return { sim, handle, sent, api, ctx };
}

test('the messages: checked and taken apart', () => {
  const ctx = { deviceId: 2 };
  assert.deepEqual(F.change(ctx, 7, 0x20, 0x5c, 200), [0xf0, 0x43, 0x12, 0x35, 7, 0x20, 0, 0x5c, 1, 72, 0xf7]);
  assert.equal(F.askDump(ctx, 'voice', 0, 5).length, 31);
  for (const [kind, d, n] of [['voice', F.voiceInit(), 192], ['drum', F.drumInit(), 620], ['multi', F.multiInit(), 194], ['system', F.systemInit(), 50]]) {
    const m = F.dumpMsg(ctx, kind, 0, 3, d), x = F.parseDump(m);
    assert.deepEqual([m.length, x.kind, x.no, x.from], [n, kind, 3, 0]);
    assert.deepEqual(x.data, d);
    assert.ok(sy55.recognise(Uint8Array.from(m)));
    m[40] ^= 1;
    assert.equal(F.parseDump(m), null);
  }
  const four = F.voiceInit(); four[F.MODE] = 7;
  assert.equal(F.dumpMsg(ctx, 'voice', 0, 0, four).length, 555);
  // every byte's place in the messages, there and back
  for (let i = 0; i < F.VOICE_SIZE; i++) { const [group, sub, param] = F.voiceAddress(i); assert.equal(F.voiceAt({ group, sub, param }), i); }
  for (let i = 0; i < F.DRUM_SIZE; i++) { const [group, sub, param] = F.drumAddress(i); assert.equal(F.drumAt({ group, sub, param }), i); }
  for (let i = 0; i < F.MULTI_SIZE; i++) { const [group, sub, param] = F.multiAddress(i); assert.equal(F.multiAt({ group, sub, param }), i); }
  assert.ok(!sy55.recognise([0xf0, 0x43, 0, 0x7a, 1, 2, 0xf7]) && sy55.isRequest(F.askDump(ctx, 'multi')));
  assert.deepEqual([D.WAVES.length, D.EFFECTS.length, D.PRESET_VOICES.length, D.PRESET_MULTIS.length], [74, 34, 64, 16]);
});

for (const def of [sy55, tg55]) {
  const [V, R, M, S] = def.objects, tg = def === tg55, id = tg ? 'TG55' : 'SY55';
  test(`${id}: every byte has a setting or a reason; every setting is drawn`, () => {
    const name = (at) => Array.from({ length: 10 }, (_, i) => at + i), left = {
      voice: [...name(1), 0x1a, 0x1b, 0x21, 0x23, 0x24, ...[0, 1, 2, 3].flatMap((e) => [F.elAt(e) + 0x19])],
      drum: [0, ...name(1), ...Array.from({ length: 14 }, (_, i) => 0x10 + i), 0x20, 0x21, 0x23, 0x24], multi: name(0), system: tg ? [3, 5, 12, 13, 14, 15] : [12, 13, 14, 15],
    };
    for (const o of def.objects) {
      const has = new Set(o.params.map((p) => p.offset));
      assert.deepEqual(Array.from({ length: o.size }, (_, i) => i).filter((i) => !has.has(i)), left[o.key], o.key);
      if (o.layout) { const groups = new Set(o.layout.map((l) => l.group)); assert.deepEqual(o.params.filter((p) => !groups.has(p.group)).map((p) => p.key), []); }
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    }
  });

  test(`${id}: every setting goes into the unit, in every effect type`, () => {
    const o = open(def);
    for (const [obj, kind] of [[V, 'voice'], [R, 'drum'], [M, 'multi']]) {
      const d = obj.init(), now = () => (kind === 'multi' ? o.sim.mem.multi : o.sim.mem.voice);
      if (kind === 'voice') d[F.MODE] = 7;
      if (kind === 'multi') for (let i = 0; i < 16; i++) d[F.PART_AT + 9 * i] = F.PART_ON;
      if (kind === 'drum') for (let i = 0; i < F.KEYS; i++) d[F.KEY_AT + 8 * i] |= F.KEY_ON;
      o.api.send(obj.sendAll.build(d, o.ctx));
      assert.deepEqual(now(), d);
      for (let t = 1; t <= 34; t++) {
        writeShown(d, by(obj, 'fxtype'), t, o.ctx); o.api.send(obj.sendParam(by(obj, 'fxtype'), t, d, o.ctx));
        for (const end of ['max', 'min']) for (const p of obj.params) {
          const v = view(p, d, o.ctx);
          if (v.hidden || /^(mode|fxtype)$/.test(p.key) || (t > 1 && !/^fx/.test(p.key)) || /^on|_on$|^source$/.test(p.key)) continue;
          const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
          writeShown(d, p, value, o.ctx); o.api.send(obj.sendParam(p, value, d, o.ctx));
          assert.equal(readParam(now(), p), value, `${p.key} ${v.label}`);
          assert.ok(String(formatParam(v, value)).length);
        }
        assert.deepEqual(now(), d);
      }
    }
    const d = S.init();
    for (const p of S.params) { if (p.readOnly) continue; const v = p.options ? p.options.at(-1)[0] : paramRange(p).max; writeShown(d, p, v, o.ctx); o.api.send(S.sendParam(p, v, d, o.ctx)); }
    assert.deepEqual(o.sim.mem.system, d);
  });

  test(`${id}: read, store, choose; what plays decides what is sent`, async () => {
    const o = open(def), { api, ctx, sent, sim } = o;
    const v = await V.fetch(api);
    assert.deepEqual(v, sim.mem.voice);
    writeShown(v, by(V, 'volume'), 90, ctx);
    assert.equal(list(V.sendParam(by(V, 'volume'), 90, v, ctx)).length, 1);
    const m = M.init(); writeShown(m, by(M, 'p1_vol'), 12, ctx);
    const out = M.sendParam(by(M, 'p1_vol'), 12, m, ctx); // a voice plays: the whole multi goes
    assert.equal(out.length, 5); api.send(out);
    assert.deepEqual([sim.mem.playing, sim.mem.multi[F.PART_AT + 3]], ['multi', 12]);
    for (const [obj, slot] of [[V, 61], [R, 1], [M, 15]]) {
      const d = obj.setName(obj.init(), `Mine ${slot}`);
      sim.mem.system[F.PROTECT_AT] = 1;
      api.send(obj.slots.store(0, slot, ctx, d));
      assert.ok(await obj.slots.stored(api, 0, slot, d));
      api.send(obj.slots.recall(0, slot, ctx));
      assert.deepEqual(await obj.fetch(api), d);
      assert.equal(obj.slots.names(1).length, obj.slots.count);
      assert.equal(obj.slots.names(0), null);
    }
    // a drum set plays when a voice is asked for: it goes to its page, the voice page stays
    api.send(R.slots.recall(0, 1, ctx));
    assert.deepEqual(await V.fetch(api), sim.mem.voices[0]);
    assert.equal(R.name(ctx.data.drum), 'Mine 1'); assert.match(api.said, /drum set plays/);
    // settings of a key or a part that is off wait for its switch
    const r = R.init(); api.send(R.sendAll.build(r, ctx));
    writeShown(r, by(R, 'vol50'), 7, ctx); assert.equal(R.sendParam(by(R, 'vol50'), 7, r, ctx), null);
    writeShown(r, by(R, 'on50'), 1, ctx); api.send(R.sendParam(by(R, 'on50'), 1, r, ctx)); assert.deepEqual(sim.mem.voice, r);
    // the unit's own device number stays when the system settings are sent
    ctx.data.system = await S.fetch(api);
    const sys = S.init(); sys[F.DEVICE_AT] = 0; sys[1] = 80;
    api.send(S.sendAll.build(sys, ctx));
    assert.deepEqual([sim.mem.system[F.DEVICE_AT], sim.mem.system[1]], [1, 80]);
    assert.ok(sent.length > 20);
  });

  test(`${id}: lists, names, the kit table`, () => {
    const ctx = { deviceId: 0, data: {}, names: { voice: new Map([['0:3', 'My Pad']]), drum: new Map([['0:1', 'My Kit']]) } }, d = M.init();
    const text = (bank, voice) => { d[F.PART_AT + 1] = bank; return view(by(M, 'p1_voice'), d, ctx).options.find(([x]) => x === voice)[1]; };
    assert.deepEqual([text(0, 3), text(0, 63), text(1, 0), text(0, 5)], ['I04 My Pad', 'I64 My Kit', `P01 ${D.PRESET_VOICES[0]}`, 'I06']);
    assert.ok(view(by(M, 'p2_vol'), d, ctx).hidden && !view(by(M, 'p1_vol'), d, ctx).hidden);
    const r = R.init(), [map] = R.kit.maps(r);
    assert.deepEqual([map.kit.notes[0].note, map.kit.notes[0].label], [36, 'BD 1']);
    for (const c of R.kit.columns) assert.ok(R.kit.param('set', c.key, 36), c.key);
    assert.equal(R.kit.columns.some((c) => c.key === 'out'), tg);
    assert.equal(S.params.some((p) => p.key === 'local'), !tg);
    const v = V.init(); V.nameField.set(v, 'Long name \\ here'); assert.equal(V.name(v).length <= 10, true);
    for (const c of M.multi.columns) assert.ok(M.params.some((p) => p.section === 'p16' && p.label === c.params[0]), c.label);
    // break points keep their order
    const bp = view(by(V, 'e1_abp2'), v, ctx).options; assert.deepEqual([bp[0][0], bp.at(-1)[0]], [25, 71]);
  });

  test(`${id}: the complete dump comes back as library items`, () => {
    const o = open(def), msgs = [], steps = fullDumpSteps(def, { ...o.ctx, entry: {} });
    for (const s of steps) { assert.ok(s.entry); const [r] = o.handle(s.bytes(o.ctx)); assert.ok(s.accept(r), s.label); assert.ok(!steps.some((x) => x !== s && x.accept(r)), s.label); msgs.push(r); }
    const items = def.libraryItems(msgs);
    assert.deepEqual(['voice', 'drum', 'multi', 'system'].map((k) => items.filter((x) => x.object === k).length), [62, 2, 16, 1]);
    assert.equal(new Set(items.map((x) => x.key)).size, items.length);
    for (const x of items) assert.ok(def.objects.find((q) => q.key === x.object).fromSyx(x.msgs));
    // a song dump is kept as it is
    const body = [...'LM  8103SS'].map((c) => c.charCodeAt(0)).concat(new Array(40).fill(0)), song = [0xf0, 0x43, 0, 0x7a, 0, body.length, ...body, -body.reduce((a, b) => a + b, 0) & 127, 0xf7];
    assert.deepEqual(def.libraryItems([song]).map((x) => [x.label, x.object]), [['Song', null]]);
  });
}

test('translation: exact in the family, sensible outside it', () => {
  const o = open(sy55), [V, R, M] = sy55.objects, [V2, R2, M2] = tg55.objects;
  for (const [a, b, d] of [[V, V2, o.sim.mem.voices[0]], [R, R2, o.sim.mem.voices[62]], [M, M2, o.sim.mem.multis[1]]]) assert.deepEqual(b.fromCommon(a.toCommon(d), b.init()).data, d);
  const outside = (obj, d) => { const c = obj.toCommon(d); delete c.extra; const r = obj.fromCommon(c, obj.init()); for (const p of obj.params) { const v = view(p, r.data, o.ctx); if (v.hidden) continue; const x = readParam(r.data, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `${p.key} ${x}`); } return r; };
  for (let i = 0; i < 5; i++) { // a voice through the shared model keeps its waves, levels and shape
    const d = o.sim.mem.voices[i], r = outside(V, d), e = F.elements(d);
    assert.equal(F.elements(r.data), e);
    for (let k = 0; k < e; k++) assert.deepEqual([r.data[F.elAt(k) + 1], r.data[F.mixAt(k)]], [d[F.elAt(k) + 1], d[F.mixAt(k)]]);
    assert.equal(r.data[F.elAt(0) + 0x1b], d[F.elAt(0) + 0x1b]); assert.equal(V.name(r.data), V.name(d)); assert.equal(r.data[F.EFFECT], d[F.EFFECT]);
  }
  const kit = outside(R, o.sim.mem.voices[62]).data; assert.deepEqual([kit[F.KEY_AT], kit[F.KEY_AT + 2]], [F.KEY_ON, 58]);
  const m = outside(M, o.sim.mem.multis[0]).data; assert.equal(m[F.PART_AT + 9 * 9], F.PART_ON);
  const lead = V.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'square', level: 1 }, { wave: 'supersaw', coarse: 12, level: 0.5 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.4, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.2, release: 0.3 } }, amp: { level: 1, env: { attack: 0.1, decay: 0.4, sustain: 0.5, release: 0.3 } }, lfo: [{ wave: 'sine', rate: 0.5 }], effects: { delay: { type: 'Delay', level: 0.4 } } }, V.init());
  assert.equal(D.WAVES[lead.data[F.elAt(0) + 1]], 'Pulse 50'); assert.equal(D.WAVES[lead.data[F.elAt(1) + 1]], 'Saw');
  assert.ok(lead.choices.length && lead.report.approximated.length); assert.equal(D.EFFECTS[lead.data[F.EFFECT] - 1][0], 'Delay');
});
