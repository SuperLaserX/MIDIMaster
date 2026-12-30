// The SC-88Pro's checks against a unit's own OS, for the units that share its map (tests/roland-sc88pro-emu.test.js,
// tests/roland-sk88pro-emu.test.js). Every message the editor sends goes in at MIDI IN and the unit's memory is compared with
// the demo unit's and with the editor's data; names, effect parameters and values are read from its display.
//   checkPro(t, { u, def, SC, TONES, pointers, panel })
//     u: the running unit; pointers: where its RAM keeps the drum map pointers of the 32 parts;
//     panel(u, press): how its buttons reach the pages. SC88_FULL=1: every tone name and effect parameter
import assert from 'node:assert/strict';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { readParam, writeParam, formatParam } from '../../js/core/model/memmap.js';
import { dt1 } from '../../js/core/midi/roland.js';

const FULL = !!process.env.SC88_FULL;
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex');
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const MAPS = [0x9c8, 0xf84, 0x1ec8, 0x2484], MORE = [0x7c8, 0x1cc8];
/** Not compared: panel state (03, 08-1F), the drum maps' pointers and the bytes between them, what comes with a part's tone. */
const fromTone = (i) => MORE.some((b) => i >= b && i < b + 512 && (i - b) % 32 >= 0x11 && (i - b) % 32 < 0x1a);
const inPatchTone = (i) => i >= 0x4860 && [0xd0, 0x160].some((b) => { const k = ((i - 0x4860) % 0x180) - b; return k >= 0x11 && k < 0x1a; });
const aside = (a) => a === 3 || (a >= 8 && a < 0x20) || MAPS.some((b) => (a >= b && a < b + 0x180) || (a >= b + 0x58c && a < b + 0x590) || a === b + 0x591 || (a >= b + 0x593 && a < b + 0x5bc)) || fromTone(a) || inPatchTone(a);
const dt = (a, d) => dt1([0x42], 0x10, a, d);

/** The app's own client; `answer(bytes)` gives the unit's reply messages. They arrive before any timer runs: the emulator can take longer than the client waits. */
const clientOf = (answer) => {
  let hear = () => {};
  return new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw) => { const out = answer(u8(raw)); queueMicrotask(() => (out ?? []).forEach((r) => hear(u8(r)))); } }, { minGap: 0, timeout: 1000 });
};

export async function checkPro(t, { u, def, SC, TONES, pointers, panel }) {
  const obj = (key) => def.objects.find((o) => o.key === key);
  const sim = def.simulate(), mem = sim.state.gs, ram = () => u.ram.subarray(0x5000, 0x5000 + SC.SIZE);
  /** The drum map each drum part really plays: the OS keeps pointers, C9E0 on. */
  const maps = () => mem.drum.flatMap((d, i) => { const at = pointers + 2 * i, map = MAPS.indexOf(((u.ram[at] << 8) | u.ram[at + 1]) - 0x5000); return d < 0 || d === map ? [] : [`part ${i}: drum map ${map}, demo ${d}`]; });
  const off = () => { const a = ram(), out = []; for (let i = 0; i < SC.SIZE; i++) if (a[i] !== mem.ram[i] && !aside(i)) out.push(`${i.toString(16)}: unit ${a[i].toString(16)}, demo ${mem.ram[i].toString(16)}`); return [...out, ...maps()]; };
  const settle = (what) => { for (let n = 0; n < 20 && off().length; n++) u.run(200000); const o = off(); assert.equal(o.length, 0, `${what}: ${o.length} bytes, ${o.slice(0, 8).join('; ')}`); };
  const send = (raw, after = 200000) => { u.midi(Array.from(raw), { after }); sim.handle(u8(raw)); };
  const packets = () => { const out = []; let c = null; for (const b of u.out) { if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { out.push(u8(c)); c = null; } } return out; };
  const ask = (raw) => { u.out = []; u.midi(Array.from(raw), { after: 300000 }); for (let n = -1, still = 0; still < 3;) { still = u.out.length === n ? still + 1 : 0; n = u.out.length; u.run(200000); } return packets(); };
  const client = clientOf(ask), api = { g: { client, objectData: {} }, ctx };
  const data = (key) => (key === 'gsUserTone' ? Uint8Array.from({ length: 11 }, (_, i) => mem.ram[0x2a40 + (SC.cur.tone >> 7) * 0x580 + i * 128 + (SC.cur.tone & 127)]) : key === 'gsUserEffect' ? SC.effectOfRam(mem.ram, SC.cur.effect) : key === 'gsUserPatch' ? SC.patchOfRam(mem.ram, SC.cur.patch) : SC.gather(mem.ram, key));
  // what comes with a tone is not known to the demo unit: blanked where the two are compared
  const blank = (key, d) => { const x = u8(d); if (key === 'gsParts') for (const m of [0, 1]) for (let b = 0; b < 16; b++) x.fill(0, SC.X(m, b) + 0x11, SC.X(m, b) + 0x1a); if (key === 'gsUserPatch') for (const a of [0xd0, 0x160]) x.fill(0, a + 0x11, a + 0x1a); return hex(x); };
  let seed = 11; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const shown = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
  /** One edit as the page makes it, on the unit, the demo unit and the editor's own copy. */
  const edit = (o, p, v, what) => {
    const d = data(o.key);
    writeParam(d, p, v);
    for (const m of list(o.sendParam(p, v, d, ctx))) send(m);
    p.after?.(d, v, ctx);
    settle(what);
    assert.equal(blank(o.key, data(o.key)), blank(o.key, d), `${what}: the editor's own copy`);
  };

  await t.test('GS reset: the starting values', () => { send(SC.reset(ctx), 6e6); settle('GS reset'); for (const o of def.objects) assert.equal(hex(data(o.key)), hex(o.init()), o.key); });

  await t.test('every setting: only its own bytes, held at its limits', () => {
    const some = {
      gsParts: (p) => ['a0', 'a1', 'b5'].includes(p.section), gsDrums: (p) => [0, 36, 127].includes(p.note), gsUserKits: (p) => [0, 36, 127].includes(p.note), gsSystem: (p) => p.section !== 'B' && !/^fx\d/.test(p.key), gsUserTone: () => true,
      gsUserEffect: (p) => p.offset < 3 || p.offset > 0x16, gsUserPatch: (p) => !p.dynamic || p.section !== 'effect',
    };
    Object.assign(SC.cur, { effect: 5, patch: 3 });
    for (const o of def.objects) for (const p of o.params) {
      if (p.readOnly || !some[o.key](p)) continue;
      const q = shown(p, data(o.key));
      if (q.hidden) continue;
      const values = q.options ? [q.options[0][0], q.options.at(-1)[0], q.options[rnd(q.options.length)][0]] : [q.min, q.max, q.min + rnd(q.max - q.min + 1)];
      for (const v of new Set(values)) if (p.label !== 'MIDI input' || v !== readParam(data(o.key), p)) edit(o, p, v, `${o.key} ${p.section ?? ''} ${p.label} = ${v}`);
      if (p.ad && !p.options && !p.sendAt) for (const v of [0, 127]) { send(dt(p.ad, [v])); settle(`${o.key} ${p.label}: ${v} sent`); }
    }
  });

  await t.test('the insertion effect: every parameter of all 64 types, sends, controllers', () => {
    const o = obj('gsSystem'), P = (k) => o.params.find((p) => p.key === `fx${k}`);
    for (const e of SC.fxs.EFFECTS) {
      edit(o, P(0), e.type[0] * 256 + e.type[1], e.name);
      for (let n = 1; n <= 20; n++) {
        const q = shown(P(n + 2), data('gsSystem'));
        if (q.hidden) continue;
        const values = q.options ? [q.options[0][0], q.options.at(-1)[0]] : [q.min, q.max, q.min + rnd(q.max - q.min + 1)];
        for (const v of new Set(values)) edit(o, P(n + 2), v, `${e.name} ${q.label} = ${v}`);
      }
    }
    for (const k of [0x17, 0x18, 0x19, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f]) for (const v of P(k).options ? P(k).options.map(([x]) => x).filter((_x, i, a) => !(i % 16) || i > a.length - 3) : [0, 127, 50]) edit(o, P(k), v, `${P(k).label} = ${v}`);
    // a user effect as the type
    SC.cur.effect = 5;
    edit(obj('gsUserEffect'), obj('gsUserEffect').params.find((p) => p.key === 'fx0'), 0x0401, 'user effect 6: GTR Multi 2');
    edit(obj('gsUserEffect'), obj('gsUserEffect').params.find((p) => p.key === 'fx8'), 99, 'user effect 6: OD Drive');
    edit(o, P(0), 0x4005, 'user effect 6');
    edit(o, P(8), 98, 'user effect 6 in use: OD Drive');
    send(SC.storeEffect(40, ctx), 600000); settle('stored as user effect 41');
    send(SC.storePatch(14, ctx), 1e6); settle('stored as user patch 15');
    edit(o, P(0x17), 90, 'sends'); edit(o, P(0x19), 90, 'sends'); edit(o, P(0), 0x0110, 'Overdrive'); send(SC.storeEffect(41, ctx), 600000); settle('stored as user effect 42');
  });

  await t.test('names', () => {
    for (const o of def.objects) for (const f of [o.nameField ?? []].flat()) {
      if (f.label === 'Name of B') continue;
      const d = f.set(data(o.key), 'A name ~{}|'); send(f.send(d, ctx)); settle(f.label ?? o.key);
      assert.equal(f.get(data(o.key)), 'A name ~{}|');
    }
  });

  await t.test('kits, tone maps, part modes', () => {
    send(SC.reset(ctx), 6e6); settle('GS reset');
    const S = (what, a, d) => { send(dt(a, d)); settle(what); };
    S('A10 kit 9', [0x40, 0x10, 0], [0, 8]);
    S('A1 joins Drum 1', [0x40, 0x11, 0x15], [1]);
    S('A1 kit 25 for both', [0x40, 0x11, 0], [0, 24]);
    S('a kit there is not', [0x40, 0x10, 0], [0, 3]);
    S('A2 alone on Drum 2', [0x40, 0x12, 0x15], [2]);
    S('A2 user drum set 1', [0x40, 0x12, 0], [0, 64]);
    for (const map of [1, 2, 3]) { S(`A10 map ${map}, waits for a tone`, [0x40, 0x40, 0], [map]); S(`A10 kit of map ${map}`, [0x40, 0x10, 0], [0, 0]); S(`user set, map ${map}`, [0x40, 0x10, 0], [0, 65]); }
    S('A1 normal', [0x40, 0x11, 0x15], [0]);
    S('B10 on input A', [0, 1, 0x10], [0]);
    S('B10 kit on A Drum 1', [0x50, 0x10, 0], [0, 16]);
    for (const map of [2, 3]) { S(`A3 map ${map}`, [0x40, 0x43, 0], [map]); S('user instrument', [0x40, 0x13, 0], [64, 5]); S('another tone', [0x40, 0x13, 0], [0, 5]); }
    S('a delay send, then a kit', [0x41, 0x09, 36], [90]);
    S('kit after a delay send', [0x40, 0x10, 0], [0, 40]);
    for (const [m, s] of [[0, 0], [1, 1], [2, 0], [3, 1]]) { send(SC.copyMap(m, s, ctx), 600000); settle(`map ${m} into user set ${s + 1}`); }
  });

  await t.test('whole sends and reads', async () => {
    send(SC.reset(ctx), 6e6);
    for (const key of ['gsUserKits', 'gsDrums', 'gsUserEffect', 'gsSystem', 'gsParts', 'gsUserTone', 'gsUserPatch']) {
      const o = obj(key), d = data(key), type = o.params.find((p) => p.key === 'fx0');
      if (type) { const v = key === 'gsSystem' ? 0x0402 : 0x1105; writeParam(d, type, v); type.after(d, v, ctx); }
      for (const p of o.params) {
        if (p.readOnly || /^(Tone|Tone map|Default map|Part mode|MIDI input|From|Effect$)/.test(p.label) || (p.section === 'B' && key === 'gsSystem')) continue;
        const q = shown(p, d);
        if (q.hidden) continue;
        const v = q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1);
        writeParam(d, p, v); if (key === 'gsDrums') p.after?.(d, v, ctx);
      }
      if (key === 'gsParts') for (let b = 1; b < 16; b++) { d[SC.P(0, b) + 1] = 3 * b; d[SC.X(0, b)] = 1 + (b % 3); d[SC.PORT + 16 + b] = b & 1; }
      for (const m of o.sendAll.build(d, ctx)) send(m, 400000); // 40 ms apart, as def.minGap
      settle(`whole ${key}`);
      assert.equal(blank(key, data(key)), blank(key, d), key);
      assert.equal(blank(key, await o.fetch(api)), blank(key, d), `${key} read`);
    }
    // a dump goes back as it came
    for (const s of def.fullDump.filter((x) => x.entry === 'User effects')) for (const m of ask(s.bytes(ctx))) { m[m.length - 2] = (m[m.length - 2] + m[20]) & 127; m[20] = 0; send(m, 600000); settle(`${s.label} sent back`); }
    assert.equal(u.dropped, 0);
    for (const s of def.fullDump) {
      const raw = s.bytes(ctx), got = ask(raw), want = sim.handle(u8(raw));
      assert.equal(got.filter((m) => s.accept(m)).length, s.expect, s.label);
      assert.deepEqual(got.map((m) => hex(m.slice(0, 8))), want.map((m) => hex(m.slice(0, 8))), s.label);
      if (raw[5] !== 0x48 && raw[5] !== 0x58 && raw[5] !== 0x2b && raw[5] !== 8) assert.deepEqual(got.map(hex), want.map(hex), s.label);
    }
  });

  await t.test('a reset after parts were moved', () => {
    send(SC.reset(ctx), 6e6);
    for (const x of [[[0, 1, 0x10], [0]], [[0x50, 0x10, 2], [4]]]) { send(dt(...x)); send(SC.reset(ctx), 6e6); settle('B10 plays A Drum 1'); send(dt([0x40, 0x10, 0], [0, 24])); settle('kit for both'); send(SC.reset(ctx), 6e6); settle('second reset'); }
  });

  await t.test('patches: loading a user patch, storing', () => {
    send(SC.loadPatch(true, SC.cur.patch, ctx), 8e6); settle('user patch loaded');
    for (const m of [dt([0x40, 0x11, 0], [0, 40]), dt([0x40, 0x12, 0x15], [1]), dt([0x40, 0x12, 0], [0, 24]), dt([0x40, 0x41, 0x21], [2]), dt([0x40, 1, 0x30], [6]), dt([0x40, 3, 0], [5, 0])]) send(m);
    settle('changes');
    send(SC.storePatch(9, ctx), 1e6); settle('stored as user patch 10');
    send(SC.reset(ctx), 6e6); settle('GS reset');
    send(SC.loadPatch(true, 9, ctx), 8e6); settle('user patch 10');
    send(SC.loadPatch(true, 0, ctx), 8e6); settle('user patch 1');
    u.midi(Array.from(SC.loadPatch(false, 9, ctx)), { after: 8e6 });
    assert.deepEqual([...u.ram.subarray(0x5004, 0x5006)], [1, 9]);
    u.midi([0xc3, 11], { after: 3e6 });
    u.midi(Array.from(dt([0, 0, 3], [3])), { after: 3e5 }); u.midi([0xc3, 12], { after: 8e6 }); // a program change on the patch channel
    assert.deepEqual([...u.ram.subarray(0x5004, 0x5008)], [1, 12, 0, 3]);
    u.midi(Array.from(dt([0, 0, 3], [16])), { after: 3e5 });
  });

  await t.test('the two system modes', async () => {
    send(SC.modeMessage(0, ctx), 7e6); send(SC.reset(ctx), 6e6);
    send(dt([0x40, 0x41, 1], [1])); send(dt([0x40, 0x11, 0], [0, 4])); settle('default map');
    send(SC.reset(ctx), 6e6); settle('a GS reset keeps the default map');
    send(dt([0x50, 0, 4], [33])); settle('B is not taken in single mode');
    send(SC.modeMessage(1, ctx), 7e6); settle('double');
    for (const p of obj('gsSystem').params) if (p.section === 'B' && !p.readOnly) edit(obj('gsSystem'), p, p.options ? p.options.at(-1)[0] : p.min + 3, `B ${p.label}`);
    assert.equal(hex(await obj('gsSystem').fetch(api)), hex(data('gsSystem')));
    send(dt([0, 1, 0x11], [0])); send(SC.reset(ctx), 6e6); settle('GS reset of A: its input switches part B01 off');
    send(SC.modeMessage(0, ctx), 7e6); settle('single');
  });

  await t.test('who it is', () => {
    const [r] = ask(def.probe.bytes(ctx));
    assert.ok(def.probe.match(r), String.fromCharCode(...r));
    assert.deepEqual(ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).map(hex), [hex(sim.handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0])]);
  });

  await t.test('the display: tones, kits, values, effect parameters', () => {
    send(SC.reset(ctx), 6e6);
    // the OS redraws the line some time after a button goes down: read it when it holds still
    const press = (b) => u.press(b, 120000, 300000), go = panel(u, press);
    const line = () => { let was = u.text(); for (let n = 0, still = 0; n < 40 && still < 4; n++) { u.run(20000); const now = u.text(); still = now === was ? still + 1 : 0; was = now; } return was.slice(3, 19); };
    const show = (map, bank, pc) => { for (const x of [[[0x40, 0x41, 0], [map]], [[0x40, 0x11, 0], [bank, pc]]]) u.midi(Array.from(dt(...x)), { after: 200000 }); return line(); };
    // 16 columns: a mark before a name of 12 characters pushes its last one off
    for (const [i, tones] of TONES.entries()) for (const [pc, all] of tones.entries()) {
      if (!FULL && pc % 16) continue;
      for (const [bank, name] of all) { const s = show(i + 1, bank, pc); assert.ok(s.startsWith(String(pc + 1).padStart(3, '0')) && (s.trimEnd().endsWith(name.trim()) || (s[4] !== ' ' && s.endsWith(name.slice(0, 11)))), `${i} ${bank} ${pc} ${name}: "${s}"`); }
    }
    show(3, 0, 0);
    u.midi(Array.from(dt([0x40, 0x11, 0x15], [2])), { after: 1e6 });
    for (const k of SC.KITS.flat()) { const s = show(k.map, 0, k.pc); assert.ok(s.trimEnd().endsWith(k.name.trim()), `${k.name}: "${s}"`); }
    send(SC.reset(ctx), 6e6);
    // a value on its page, as the editor writes it
    const page = (name, way = go.next) => { for (let n = 0; n < 60 && !line().includes(name); n++) press(way); assert.ok(line().includes(name), name); };
    const number = (s) => s.replace(/ +(?=\d)/g, '').replace(/^.*?:/, '').trim();
    const values = (key, name, from, vs, text = (s) => s, near = 0) => { const o = obj(key), p = o.params.find(from); page(name); for (const v of vs) { for (const m of list(o.sendParam(p, v, o.init(), ctx))) u.midi(Array.from(m), { after: 200000 }); press(go.next); page(name, go.previous); const got = number(line()), want = text(formatParam(p, v)); assert.ok(got === want || (near && Math.abs(parseFloat(got) - parseFloat(want)) <= near), `${name} ${v}: "${line()}", editor ${want}`); } };
    const range = (a, b, s) => Array.from({ length: Math.floor((b - a) / s) + 1 }, (_, i) => a + i * s), A = (k) => (p) => p.key === k;
    go.partEdit();
    values('gsParts', 'Fine Tune', (p) => p.module === 0 && p.block === 1 && p.a === 0x2a, [0, 1, 64, 4096, 8192, 8274, 12345, 16383], (s) => s.replace(' cent', ''), 0.101); // the unit's own rounding differs in the last digit
    values('gsParts', 'OUT Asgn', (p) => p.module === 0 && p.block === 1 && p.a === 0x21 && p.mid === 0x40, [0, 1, 2, 3], (s) => s.replace('PUT', '').replace(' ', '-').replace(/ (.)$/, '$1'));
    go.allEdit();
    values('gsSystem', 'M. Tune', A('A_tune'), [24, 1024, 2024], (s) => s.replace(' Hz', ''));
    values('gsSystem', 'Dly Time C', A('A_dlyTime'), range(1, 115, 6), (s) => (s === '1 s' ? '1sec' : s.replace(' ms', 'm')));
    values('gsSystem', 'EFX C.Src1', A('fx27'), [0, 1, 95, 0x70, 0x71], (s) => ({ Off: 'Off', 'Channel aftertouch': 'CAf', 'Pitch bend': 'Bend' }[s] ?? s.replace(/^CC (\d+).*/, 'CC$1')));
    values('gsSystem', 'EFX C.Dep1', A('fx28'), [0, 1, 20, 63, 65, 100, 127], (s) => s.replace('%', ''));
    go.done();
    // the effect pages: type and parameter names, and the value the editor shows for the starting one
    go.effects();
    const o = obj('gsSystem'), T = o.params.find((p) => p.key === 'fx0');
    const plain = (s) => s.replace(/ ?(Hz|dB|cent|ms|%|°)$/, '').replace(/ kHz$/, 'k').replace(/ /g, '').replace(/(\d)m$/, '$1').replace(/^~/, '').replace(/Bypas$/, 'Bypass').replace(/^1sec$/, '1s').toLowerCase();
    for (const [i, e] of SC.fxs.EFFECTS.entries()) {
      if (!i || (!FULL && i % 7 !== 1)) continue;
      const d = o.init(), v = e.type[0] * 256 + e.type[1];
      for (const m of list(o.sendParam(T, v, d, ctx))) u.midi(Array.from(m), { after: 700000 });
      writeParam(d, T, v); T.after(d, v, ctx);
      go.firstParameter();
      for (const [n, label] of e.params) {
        const p = o.params.find((x) => x.key === `fx${n + 2}`), q = shown(p, d);
        const has = () => u.text().slice(6, 19).startsWith(label);
        for (let k = 0; k < 22; k++) { line(); if (has()) break; go.nextParameter(); }
        const s = line();
        assert.ok(has(), `${e.name} ${label}: "${s}"`);
        const want = plain(formatParam(q, readParam(d, p)));
        assert.ok(plain(s.replace(/[^\x20-\x7d]/g, '').trimEnd()).endsWith(want.replace(/[^\x20-\x7d]/g, '')), `${e.name} ${label}: "${s}", editor ${want}`);
      }
    }
  });
}
