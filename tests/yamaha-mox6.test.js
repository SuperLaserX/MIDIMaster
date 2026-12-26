// Yamaha MOX6 / MOX8: eight elements, arpeggios with names, effect presets, DAW remote templates: every setting, memories, the dump.
// Its own OS: yamaha-xs-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-mox6.js';
import es from '../js/devices/defs/yamaha-motif-es.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const F = def.format, ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const object = (key, d = def) => d.objects.find((o) => o.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, label, section, group) => o.params.find((p) => p.label === label && (!section || p.section === section) && (!group || p.group === group));
function open() {
  const sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { match, collect, complete }) => {
    const messages = handle(b).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
    if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : messages[0];
  };
  return { sim, handle, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach(handle) } };
}

test('MOX: its messages, the right headers only', () => {
  assert.deepEqual(F.ask(ctx, [0x0e, 0x0f, 0]), [0xf0, 0x43, 0x20, 0x7f, 0x14, 0x0e, 0x0f, 0, 0xf7]);
  const b = F.bulk(ctx, [0x40, 0, 0], [1, 2, 3]);
  assert.deepEqual(F.parseBulk(Uint8Array.from(b)), { addr: [0x40, 0, 0], data: Uint8Array.of(1, 2, 3) });
  for (const [i, v] of [[1, 0x41], [3, 0x7e], [4, 0], [13, 1]]) { const x = Uint8Array.from(b); x[i] = v; assert.equal(F.parseBulk(x), null); }
  assert.equal(def.recognise(Uint8Array.from(es.format.change(ctx, [0x40, 0, 1], [5]))), false); assert.equal(es.recognise(Uint8Array.from(F.change(ctx, [0x40, 0, 1], [5]))), false);
});

test('MOX: objects; every setting has a page and a text, every byte a setting or a reason', () => {
  assert.deepEqual(Object.fromEntries(def.objects.map((o) => [o.key, o.size])), { voice: 1740, drum: 3758, performance: 846, mixing: 2454, master: 96, remote: 339, system: 488 });
  assert.deepEqual(Object.fromEntries(def.objects.map((o) => [o.key, F.toMessages(o.key, ctx, o.init(), F.KIND[o.key].header).reduce((a, m) => a + m.length, 0)])).voice, 2052);
  const free = /^(3[06]|4[06]|00)0[0-5]00\+3$|^(00|3[06])[12]100\+(3|25)$|^460200\+27$|^400200\+27$|^3[06]0200\+27$|^003000/; // the free byte of an effect block, a byte after the last setting; the device number and the bulk protection are set on the unit only
  for (const o of def.objects) {
    const d = o.init();
    assert.deepEqual(o.fromSyx(list(o.toSyx(d, ctx)).map((x) => Uint8Array.from(x))), d, o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []);
    const have = new Set(o.params.flatMap((p) => Array.from({ length: p.size ?? 1 }, (_, i) => p.offset + i))), names = [o.nameField ?? []].flat(), base = Uint8Array.from(d);
    for (const f of names) { const x = f.set(Uint8Array.from(base), '~'.repeat(f.length)); x.forEach((v, i) => { if (v !== base[i]) have.add(i); }); }
    for (const b of F.KIND[o.key].blocks) for (const [off, , lo, hi] of b.rows) if (lo !== hi && !have.has(b.at + off)) assert.match(`${b.base}+${off.toString(16)}`, free);
  }
  for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
});

test('MOX: every setting goes into the unit; both ends', () => {
  let n = 0;
  for (const o of def.objects) {
    const { sim, handle, api } = open(), d = o.init();
    F.toMessages(o.key, ctx, d, F.KIND[o.key].header).forEach(handle);
    const l = o.params.filter((p) => o.key !== 'drum' || !/^k\d/.test(p.key) || /^k(0|72)_/.test(p.key)), first = (p) => (p.effectType || /Insertion connection/.test(p.label) ? 0 : 1), all = [...l].sort((a, b) => first(a) - first(b));
    for (const end of [-1, 0]) for (const p of all) {
      const v = shown(p, d);
      if (v.hidden) continue;
      const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
      writeShown(d, p, x, ctx); api.send(o.sendParam(p, x, d, {}));
      if (!/_b\d+$/.test(p.key)) assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); // (no more than three insertion switches)
      assert.ok(String(formatParam(shown(p, d), x)).length, p.key); n++;
    }
    assert.deepEqual(d, Uint8Array.from(sim.mem.edit[o.key]), o.key);
  }
  assert.ok(n > 8000, String(n));
});

test('MOX: arpeggios by category, effect presets, controller sets by name, three insertion switches', () => {
  const o = object('voice'), d = o.init(), cat = param(o, 'ARP 1 category'), type = param(o, 'ARP 1', 'arpeggio', 'Arpeggio buttons');
  writeShown(d, cat, 0, ctx); assert.equal(shown(type, d).hidden, true); writeShown(d, cat, 1, ctx); assert.equal(readParam(d, type), 1); assert.match(shown(type, d).options[0][1], /^0001 \S/);
  writeShown(d, type, 200, ctx); assert.equal(readParam(d, cat), 1); writeShown(d, cat, 77, ctx); assert.equal(shown(type, d).options.at(-1)[0], 6720); writeShown(d, cat, 78, ctx); assert.equal(readParam(d, type), 8192); assert.equal(shown(type, d).options.length, 256);
  const a = param(o, 'Insertion A type'), dest = param(o, 'Set 1 destination'), preset = param(o, 'Preset', 'effects', 'Insertion A');
  assert.equal(shown(preset, d).hidden, true); const code = a.options.find(([, t]) => /: .*Chorus/.test(t))[0]; writeShown(d, a, code, ctx);
  assert.match(shown(dest, d).options[1][1], /^Insertion A: \w/); assert.equal(shown(dest, d).options.find(([v]) => v === 65)[1], 'Volume'); assert.equal(preset.loads, true); assert.ok(shown(preset, d).options.every(([v, t]) => t.startsWith(`${v + 1} `)));
  const m = object('mixing'), x = m.init(), on = m.params.filter((p) => /_4c_b/.test(p.key)); assert.equal(on.length, 17);
  for (const p of on) writeShown(x, p, 1, ctx);
  assert.deepEqual(on.filter((p) => readParam(x, p)).map((p) => p.label), ['Part 1', 'Part 2', 'Part 3']);
});

test('MOX: the DAW remote: names, knob texts and parameter numbers go character by character', () => {
  const o = object('remote'), d = o.init(), sent = [], [name, , text, number] = o.nameField; assert.equal(o.nameField.length, 26);
  const before = Uint8Array.from(d); name.set(d, 'My synth'); sent.push(...name.send(d, ctx, before)); assert.equal(sent.length, 7); assert.deepEqual(sent[0], F.change(ctx, [1, 0, 0], [0x4d])); // (the space was there)
  text.set(d, 'Mix'); assert.equal(text.get(d), 'Mix'); assert.deepEqual(text.send(d, ctx, before)[0], F.change(ctx, [1, 0x10, 9], [0x4d])); number.set(d, '000000012'); assert.equal(number.get(d), '000000012');
  const { handle, sim } = open(); handle(F.change(ctx, [1, 0x10, 9], [0x43])); assert.equal(sim.mem.edit.remote[F.blockAt('remote', '011000').at + 9], 0x43);
});

test('MOX: memories, the dump and its parts', async () => {
  const o = open();
  for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
  for (const x of def.objects.filter((q) => q.slots)) for (const [bank] of x.slots.banks.filter(([b]) => x.slots.writable(b))) {
    const n = x.slots.count(bank), d = x.setName(x.init(), 'Kept');
    x.slots.store(bank, n - 1, ctx, d).forEach(o.handle);
    const back = await x.slots.fetch(o.api, bank, n - 1); assert.deepEqual(back, d, `${x.key} ${bank}`); assert.equal(x.slots.name(back), 'Kept');
  }
  const steps = fullDumpSteps(def), msgs = [], want = 128 * (3 + 8 + 1 + 2 + 1) + 32 + 64 + 1 + 50 + 1;
  assert.ok(steps.every((s) => s.entry));
  for (const s of steps) { const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
  const all = def.libraryItems(msgs); assert.equal(all.length, want); assert.equal(new Set(all.map((x) => x.key)).size, want); assert.deepEqual(all.filter((x) => !x.object), []);
});

test('MOX: a whole system send leaves the MIDI connection as the unit has it', async () => {
  const { api, sim } = open(), o = object('system'), at = F.blockAt('system', '000000').at + 0x18;
  sim.mem.edit.system[at] = 0; await o.fetch({ ...api, ctx: { ...ctx, data: (api.ctx.data = {}) } });
  const out = o.sendAll.build(o.init(), { ...ctx, data: api.ctx.data }), x = F.parseBulk(Uint8Array.from(out[0])); assert.equal(x.addr.join(), '0,0,0'); assert.equal(x.data[0x18], 0);
});

test('MOX: an edited sound is not lost by a read: the mode is set only when nothing answers; memories but the masters answer in every mode', async () => {
  for (const [key, mode] of [['voice', 0], ['performance', 1], ['mixing', 3], ['master', 4], ['remote', null]]) {
    const o = object(key), sim = def.simulate(), sent = []; let now = 9;
    const api = { ctx, g: { objectData: {}, client: { request: async (b, { collect, complete }) => {
      const [, , , , , , hi] = b, edit = (hi & 15) === 15; if (now !== mode && mode !== null && (edit || hi === 0x70)) throw new Error('no reply');
      const messages = sim.handle(Uint8Array.from(b)).map((m) => Uint8Array.from(m)).filter((m) => collect(null, m)).map((raw) => ({ raw })); assert.ok(complete(messages)); return { messages };
    } } }, send: async (l) => { for (const m of list(l)) { sent.push(m); const c = F.parseChange(m); if (c?.addr.join() === '10,0,1') { [now] = c.bytes; assert.ok(def.gapAfter(Uint8Array.from(m), ctx) >= 300); } } } };
    if (mode !== null) await assert.rejects(o.fetch(api), /No answer/);
    api.g.askedReads = 1; if (o.slots) { await o.slots.fetch(api, o.slots.banks[0][0], 3); assert.equal(sent.length, key === 'master' ? 1 : 0, key); }
    assert.deepEqual(await o.fetch(api), Uint8Array.from(sim.mem.edit[key])); assert.deepEqual(sent, mode === null ? [] : [F.change(ctx, [10, 0, 1], [mode])]);
  }
});

test('MOX: a master, a bank with its program', () => {
  const o = object('master'), d = o.init(), mode = param(o, 'Mode'), bank = param(o, 'Bank', 'common'), program = param(o, 'Program', 'common');
  writeShown(d, mode, 1, ctx); assert.equal(readParam(d, bank), 63 << 8 | 64); assert.equal(shown(bank, d).options.length, 2); writeShown(d, mode, 3, ctx); assert.equal(shown(bank, d).hidden, true); assert.equal(shown(program, d).options.at(-1)[1], 'Song 64');
  const m = object('mixing'), x = m.init(), b = param(m, 'Bank', 'part2'); writeShown(x, b, 63 << 8 | 40, ctx); assert.deepEqual(m.sendParam(b, 63 << 8 | 40, x, {}), [F.change(ctx, [0x37, 1, 1], [63]), F.change(ctx, [0x37, 1, 2], [40]), F.change(ctx, [0x37, 1, 3], [0])]);
});

test('MOX: its sounds through the shared model, also with the Motif ES', () => {
  for (const key of ['voice', 'drum', 'performance', 'mixing']) {
    const A = object(key), B = object(key, es), d = A.init(); if (A.nameField) A.setName(d, 'Travels');
    const pan = A.params.find((p) => p.label === 'Pan' && /^(e1|p1|k0)_/.test(p.key)); d[pan.offset] = 100;
    const whole = A.fromCommon(A.toCommon(d)).data; assert.deepEqual(whole, d);
    for (const [from, to] of [[A, B], [B, A]]) {
      const s = from === A ? d : from.fromCommon(A.toCommon(d)).data, r = to.fromCommon(from.toCommon(s)), p = to.params.find((x) => x.label === 'Pan' && x.key.startsWith(pan.key.slice(0, 3)));
      assert.ok(Math.abs(r.data[p.offset] - 100) <= 1, `${key} ${r.data[p.offset]}`); assert.equal(r.data.length, to.size);
    }
  }
  const o = object('voice'), c = { model: 'x', kind: 'patch', name: 'Two saws', osc: [{ wave: 'saw', level: 1 }, { wave: 'square', coarse: 12 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.25 }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.6, release: 0.3 } }, effects: { reverb: { type: 'Hall', level: 0.5 } } };
  const back = o.toCommon(o.fromCommon(c).data); assert.equal(back.name, 'Two saws'); assert.equal(back.osc.length, 2); assert.equal(back.osc[1].coarse, 12); assert.deepEqual([back.filter.type, back.filter.slope], ['hpf', 12]); assert.ok(Math.abs(back.amp.env.sustain - 0.6) < 0.01); assert.ok(back.effects.reverb.level > 0.4);
});
