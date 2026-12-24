// Roland XP-10: the editor against the unit's own OS (ROM 1.02), run whole in tools/roland/xp10/machine.mjs with its buttons,
// display and MIDI port. What the editor sends goes in at the MIDI port, what the unit keeps is read back over MIDI (and, for
// the GS side, from its memory); texts are read from its display. Skipped when the ROM or the tools are not here.
// In two independent parts, each with a machine of its own: tests/roland-xp10-emu.test.js and tests/roland-xp10-emu-display.test.js.
//   XP_FULL=1: every part and every value (of the tone lists, others on each part)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeParam, formatParam } from '../../js/core/model/memmap.js';
import { dt1, rq1 } from '../../js/core/midi/roland.js';
import def, { GS, PERF, SYSTEM, TONE, DRUMSET, simulate, toneOf, setDefault, _test as X } from '../../js/devices/defs/roland-xp10.js';

const TOOL = new URL('../../tools/roland/xp10/machine.mjs', import.meta.url), ROM = new URL('../../re/roland/xp10/prog.bin', import.meta.url);
const opts = existsSync(TOOL) && existsSync(ROM) ? {} : { skip: 'the XP-10 ROM or tools/ are not here' };
const FULL = !!process.env.XP_FULL;
const ctx = { deviceId: 0x10 };
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const hexOf = (raw) => Buffer.from(raw).toString('hex');
const u8 = (x) => Uint8Array.from(x);
const obj = (key) => def.objects.find((o) => o.key === key);
const GAP = 80000; // 40 ms: what the editor leaves between messages (the CPU runs about 2 million instructions a second)
const GSM = 0x8000;
const AREAS = {
  gsSystem: (m) => m.ram.slice(GSM, GSM + 72), gsParts: (m) => m.ram.slice(GSM + 72, GSM + 72 + 1792),
  gsDrums: (m) => { const d = new Uint8Array(1816); for (const k of [0, 1]) d.set(m.ram.subarray(GSM + 0x848 + k * 0x48c, GSM + 0x848 + k * 0x48c + 908), k * 908); return d; },
};
const SIM = { gsSystem: 'system', gsParts: 'parts', gsDrums: 'drums' };
const differ = (x, d) => Array.from(x, (v, i) => (v === d[i] ? '' : `${i}: unit ${v} editor ${d[i]}`)).filter(Boolean).slice(0, 10).join(', ');
const done = { states: 0, bytes: 0, texts: 0 }; // what was compared
const same = (x, d, what) => { done.states++; done.bytes += d.length; if (hexOf(x) !== hexOf(d)) assert.fail(`${what}: ${differ(x, d)}`); };
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

const checks = [];
const check = (name, f) => checks.push([name, f]);
/** Register part 0 (settings and memory) or 1 (display, GS side, complete dump) as tests. */
export const runPart = (part) => checks.filter((_, i) => (i < FIRST ? 0 : 1) === part).forEach(([name, f]) => test(name, opts, async (t) => { const was = { ...done }; await f(); t.diagnostic(`${done.states - was.states} states of ${done.bytes - was.bytes} bytes, ${done.texts - was.texts} display texts compared`); }));

const { powered } = opts.skip ? {} : await import(TOOL);
const m = powered?.();
const feed = (raw, after = GAP) => { m.out = []; m.midi(raw, { after }); };
const packets = () => { const out = []; let cur = null; for (const b of m.out) { if (b > 0xf7) continue; if (b === 0xf0) cur = []; cur?.push(b); if (b === 0xf7 && cur) { out.push(u8(cur)); cur = null; } } return out; };
const ask = (raw) => { feed(raw, 60000); const n = () => m.out.reduce((k, b) => k + (b < 0xf8 ? 1 : 0), 0); for (let c = -1, still = 0; still < 6;) { const k = n(); still = k === c ? still + 1 : 0; c = k; m.run(100000); } return packets(); };
// the editor's client: the next message goes minGap after lastSend, a reply is over with its last packet
const client = {
  wait: 0, set lastSend(at) { this.wait = Math.max(0, at - performance.now()); }, get lastSend() { return 0; },
  request: async (raw, { collect, complete }) => {
    pause(); feed(raw, 0);
    for (let i = 0, seen = 0; i < 12000 && !complete(); i++) { m.run(10000); const p = packets(); for (; seen < p.length; seen++) collect({ raw: p[seen] }, p[seen]); }
    if (!complete()) throw new Error('No reply');
  },
};
const pause = () => { m.run(2000 * (client.wait + (client.wait ? 38 : 0))); client.wait = 0; }; // the pause and minGap
const sendAll = (raws, after = 300000) => { pause(); for (const raw of list(raws)) feed(raw); m.run(after); };
const api = { g: { client, objectData: {} }, ctx, send: (raws) => sendAll(raws, 0) };
const perf = () => obj('performance').fetch(api);
const lcd = () => m.lcd().join('|');
const press = (b, after = 250000) => m.hold1(b, 100000, after);
const reset = () => { pause(); feed(GS.reset(ctx), 5e6); };
const starting = async () => { reset(); sendAll(X.perfMessages(obj('performance').init(), ctx), 1e6); };

check('identity, probe, and the state after a GS reset', async () => {
  const id = ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
  assert.deepEqual([...id[0].slice(5, 10)], [0x41, ...def.identity.family, ...def.identity.model]);
  const r = ask(def.probe.bytes(ctx));
  assert.ok(r.length === 1 && def.probe.match(r[0]));
  const before = await perf();
  reset();
  for (const k of Object.keys(AREAS)) same(AREAS[k](m), obj(k).init(), `${k} after a GS reset`);
  const d = obj('performance').init(), now = await perf();
  for (let i = 13; i < 31; i++) { assert.equal(now[i], before[i], `byte ${i} is not reset`); now[i] = d[i]; }
  same(now, d, 'performance after a GS reset');
});

check('performance: every setting lands where the editor keeps it, and nothing else changes', async () => {
  await starting();
  const blocks = FULL ? Array.from({ length: 16 }, (_, i) => i) : [0, 1, 10];
  let n = 0, d = await perf();
  for (const p of PERF) {
    if (p.readOnly || (p.block !== undefined && !blocks.includes(p.block))) continue;
    const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p, all = q.options?.map(([v]) => v) ?? [q.min, (q.min + q.max) >> 1, q.max];
    const values = FULL && all.length > 200 ? all.filter((_, i) => i % 41 === p.block || i > all.length - 3) : FULL || (all.length < 10 && p.block !== 10) ? all : [all[0], all[all.length >> 1], all.at(-1)];
    for (const v of [...values, readParam(d, p)]) {
      const want = Uint8Array.from(d);
      const raws = list(obj('performance').sendParam(p, v, d, ctx));
      writeParam(want, p, v);
      p.after?.(want, v, ctx);
      sendAll(raws);
      const got = await perf();
      // a user tone: the unit writes the tone behind it into the performance itself
      const user = toneOf(want, p.block ?? 0);
      if (p.label === 'Tone' && user >= X.USER_TONE && user < X.PRESET_SET) for (const k of [0, 1]) want[32 + 2 * p.block + k] = got[32 + 2 * p.block + k];
      if (p.label === 'Keyboard mode' && v === 0x14) for (const b of [d[11], d[12]]) want[80 + b] = got[80 + b]; // X-Dual: the slider sets both levels
      same(got, want, `${p.key} ${p.label} = ${v} (${raws.length} messages)`);
      d = got; n++;
    }
  }
  assert.ok(n > 250, String(n));
});

check('whole performances: played, stored, read back; the demo unit does the same', async () => {
  const o = obj('performance'), sim = simulate();
  await starting();
  for (const msg of X.perfMessages(o.init(), ctx)) sim.handle(u8(msg));
  // the user memory of the demo unit as the unit's own
  sim.state.tones.set(X.bytesOf(Uint8Array.from(ask(rq1([0x7b], 0x10, [0x30, 0, 0], 5120)).flatMap((r) => [...r.slice(8, -2)]))));
  const sets = []; for (let i = 0; i < 20; i++) sets.push(await o.slots && await obj('drumSet').slots.fetch(api, 0, i));
  sets.forEach((s, i) => sendAll(X.storeSet(0, i, ctx, s), 100000)); // 17-20 were never written in this machine: now plain sets
  sets.forEach((s, i) => sim.state.sets.set(s, i * 514));
  for (let round = 0; round < (FULL ? 30 : 6); round++) {
    const d = o.init();
    for (const p of PERF) {
      if (p.readOnly || p.label === 'Voice reserve') continue;
      const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p, v = q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1);
      writeParam(d, p, v); p.after?.(d, v, ctx);
    }
    // two drum parts on one map with different sets: which one it plays depends on their order; a set of its own per map here
    for (const map of [0x20, 0x40]) { const on = Array.from({ length: 16 }, (_, b) => b).filter((b) => d[240 + b] & 0x10 && (d[240 + b] & 0x60) === map); for (const b of on.slice(1)) { d[240 + b] &= 0x8f; PERF.find((p) => p.key === `p${b.toString(16)}_tone`).set(d, b); } for (const b of on.slice(0, 1)) if (toneOf(d, b) >= X.USER_SET) d[33 + 2 * b] = sets[toneOf(d, b) - X.USER_SET][1]; }
    const raws = o.sendAll.build(d, ctx);
    sendAll(raws, 1e6); for (const r of raws) sim.handle(u8(r));
    const got = await perf(), want = Uint8Array.from(d);
    for (let b = 0; b < 16; b++) { const v = toneOf(d, b); if (v >= X.USER_TONE && v < X.PRESET_SET) want.set(sim.state.tones.subarray((v - X.USER_TONE) * 10, (v - X.USER_TONE) * 10 + 2), 32 + 2 * b); }
    const own = sim.current();
    if (d[3] === 0x14) for (const b of [d[11], d[12]]) got[80 + b] = want[80 + b] = own[80 + b]; // X-Dual: the control sets both levels
    same(got, want, `round ${round}`);
    same(own, want, `demo unit, round ${round}`);
    for (const k of Object.keys(AREAS)) { const x = AREAS[k](m); if (k === 'gsParts' && d[3] === 0x14) for (const b of [d[11], d[12]]) x[b * 112 + 8] = d[80 + b]; same(x, sim.state.gs[SIM[k]], `${k}, round ${round}`); }
    const slot = rnd(64);
    sendAll(o.slots.store(0, slot, ctx, d)); same(await o.slots.fetch(api, 0, slot), d, 'stored');
    assert.equal(hexOf(o.fromSyx(list(o.toSyx(d, ctx)).length ? [u8(o.toSyx(d, ctx))].flatMap((x) => { const out = []; let c = null; for (const b of x) { if (b === 0xf0) c = []; c.push(b); if (b === 0xf7) out.push(u8(c)); } return out; }) : [])), hexOf(d), 'file');
  }
});

check('user tones and drum sets: heard on a part, read from it, stored', async () => {
  await starting();
  const tone = obj('tone'), set = obj('drumSet');
  let d = tone.init();
  for (const [i, p] of TONE.entries()) {
    const all = p.options?.map(([v]) => v) ?? [p.min, 64, p.max];
    for (const v of p.options ? [all[7], all[40], all.at(-1)] : all) { const raws = tone.sendParam(p, v, d, ctx); writeParam(d, p, v); sendAll(raws); same(await tone.fetch(api), d, `tone ${p.key} = ${v}`); }
    const [b, s] = [i & 1, 3 + 12 * i];
    sendAll(tone.slots.store(b, s, ctx, d)); same(await tone.slots.fetch(api, b, s), d, 'tone stored');
  }
  const names = []; await tone.slots.scanBank(api, 1, (i, n) => { names[i] = n; }); assert.equal(names.length, 128); assert.equal(names[15], tone.name(await tone.slots.fetch(api, 1, 15)));
  d = await set.fetch(api);
  same(d, setDefault(0), 'drum set after a GS reset');
  for (const [i, p] of DRUMSET.entries()) {
    if (p.readOnly || (p.k !== undefined && (i % 37))) continue;
    const q = { ...p, ...p.dynamic?.(d, ctx) }, v = q.options ? q.options[9][0] : rnd(2) ? q.min : q.max;
    const raws = set.sendParam(p, v, d, ctx); writeParam(d, p, v); p.after?.(d, v, ctx); sendAll(raws, 600000);
    same(await set.fetch(api), d, `set ${p.key} = ${v}`);
  }
  const e = setDefault(4); for (let n = 27; n < 88; n++) { e[2 + n] = rnd(128); e[258 + n] = rnd(128); e[386 + n] = rnd(128); }
  sendAll(set.sendAll.build(e, ctx), 600000); same(await set.fetch(api), e, 'whole set');
  sendAll(set.slots.store(0, 11, ctx, e)); same(await set.slots.fetch(api, 0, 11), e, 'set stored'); assert.equal(await set.slots.fetchName(api, 0, 11), 'TR-808');
  // the stored set and tone on a part, through the performance
  const pd = await perf(), c2 = { ...ctx, names: { drumSet: new Map([['0:11', 'TR-808']]), tone: new Map([['1:15', names[15]]]) } };
  const T = (b) => PERF.find((p) => p.block === b && p.label === 'Tone');
  sendAll(obj('performance').sendParam(T(0), X.USER_SET + 11, pd, c2), 1e6); same(await set.fetch(api), e, 'the stored set on part 10');
  writeParam(pd, T(0), X.USER_SET + 11); T(0).after(pd, X.USER_SET + 11, c2);
  sendAll(obj('performance').sendParam(T(1), X.USER_TONE + 143, pd, c2), 1e6);
  writeParam(pd, T(1), X.USER_TONE + 143); T(1).after(pd, X.USER_TONE + 143, c2);
  same(await tone.fetch(api), await tone.slots.fetch(api, 1, 15), 'the stored tone on part 1');
  same(await perf(), pd, 'the performance with both');
});

check('names of the banks: read as far as a request reaches one by one, the rest in one go', async () => {
  for (const key of ['performance', 'drumSet']) {
    const s = obj(key).slots, names = []; await s.scanBank(api, 0, (i, n) => { names[i] = n; });
    assert.equal(names.length, s.count); assert.ok(names.every((n) => typeof n === 'string' && n));
    for (const i of [0, 15, 16, 17, s.count - 1, 31]) if (i < s.count) assert.equal(names[i], s.name(await s.fetch(api, 0, i)), `${key} ${i}`);
  }
});

check('system: every setting, the whole, and out of range', async () => {
  const o = obj('system'), first = await o.fetch(api);
  let d = Uint8Array.from(first);
  for (const p of SYSTEM) for (const v of p.options?.map(([x]) => x) ?? [p.min, (p.min + p.max) >> 1, p.max]) { const raws = o.sendParam(p, v, d, ctx); writeParam(d, p, v); sendAll(raws); same(await o.fetch(api), d, `${p.label} = ${v}`); }
  sendAll(o.sendAll.build(o.init(), ctx)); same(await o.fetch(api), o.init(), 'whole');
  same(first, o.init(), 'the starting values');
});

const FIRST = checks.length;
// ------------------------------------------------------------------ the display
const plain = (x) => String(x).replace(/ (Hz|cent)$/, '').replace(/[ +|#\u0001-\u0007]/g, '').toUpperCase();
const KEY = { edit: 4, enter: 3, up: 22, down: 26, 6: 19, 7: 15, 8: 10, 9: 11, 0: 7 };
const menu = (i) => { if (!/^EDIT/.test(lcd())) press(KEY.edit); if (!/^EDIT/.test(lcd())) press(KEY.edit); for (let k = 0; k < 4; k++) press(KEY.down); for (let k = 0; k < i; k++) press(KEY.up); m.run(300000); press(KEY.enter, 500000); };
const page = (key, name) => { for (let i = 0; i < 28 && !lcd().replace('|', ' ').includes(name); i++) press(KEY[key], 400000); assert.ok(lcd().replace('|', ' ').includes(name), `${name}: "${lcd()}"`); };
/** Step a page's value with the buttons; every step the display must read what the editor shows for the unit's data. */
let shown = 0;
async function step(key, title, field, p, get, { alias = (x) => x, steps = 300, from = 'down' } = {}) {
  page(key, `${title}${field ? ` ${field}` : ''}`);
  const text = () => m.lcd()[1].slice(field.length);
  let last = null;
  for (let i = 0; i < 140; i++) { press(KEY[from], 60000); if (i % 8 === 7) { m.run(200000); const x = lcd(); if (x === last) break; last = x; } }
  for (let i = 0; i <= steps; i++) {
    m.run(500000);
    const d = await get(), v = readParam(d, p), q = { ...p, ...p.dynamic?.(d, ctx) };
    assert.equal(plain(text()), plain(alias(formatParam(q, v), v)), `${p.label} = ${v}: "${lcd()}"`);
    shown++; done.texts++;
    const end = q.options ? (from === 'down' ? q.options.at(-1)[0] : q.options[0][0]) : from === 'down' ? p.max : p.min;
    if (v === end) return;
    press(from === 'down' ? KEY.up : KEY.down);
  }
  if (steps === 300) assert.fail(`${p.label}: the end of the range never came`);
}

check('performance pages: the texts are the ones on the display', async () => {
  await starting();
  const C = (label) => PERF.find((p) => p.label === label && p.block === undefined), P = (label) => PERF.find((p) => p.block === 1 && p.label === label);
  const few = FULL ? {} : { steps: 6 }, both = async (...a) => { await step(...a, { ...few }); await step(...a, { ...few, from: 'up' }); };
  const num = (x) => x.replace(/^Part /, '');
  menu(1);
  await both('6', 'LEVEL', 'Level:', C('Level'), perf);
  await step('6', 'CHORUS', 'Type:', C('Chorus'), perf); await both('6', 'CHORUS', 'Level:', C('Chorus level'), perf);
  await step('6', 'REVERB', 'Type:', C('Reverb'), perf); await both('6', 'REVERB', 'Level:', C('Reverb level'), perf);
  await step('7', 'MIDI Tx', 'Channel:', C('Transmit channel'), perf); await step('7', 'MIDI Rx', 'Tone Change:', C('Receive tone change'), perf);
  await both('8', 'KEYBOARD', 'Transpose:', C('Transpose'), perf); await both('8', 'KEYBOARD', 'Split Point:', C('Split point'), perf);
  // Upper and Lower Part: the display steps through the parts in order
  for (const [k, f] of [['Upper part', 'Upper Part:'], ['Lower part', 'Lower Part:']]) await step('8', 'KEYBOARD', f, C(k), perf, { alias: num, steps: 20 });
  await step('9', 'CONTROL', 'X-DUAL Ctrl:', C('X-Dual control'), perf, { alias: (x) => ({ Pedal: 'PEDL', Modulation: 'MOD', Slider: 'SLDE' })[x] });
  await step('9', 'MOD', 'Asgn:', C('Modulation assign'), perf); await both('9', 'MOD', 'Depth:', C('Modulation depth'), perf);
  await step('9', 'SLIDER', 'Asgn:', C('Slider assign'), perf);
  await step('9', 'PEDAL', 'Asgn:', C('Pedal assign'), perf); await both('9', 'PEDAL', 'Depth:', C('Pedal depth'), perf);
  await step('0', 'ARPEGGIO', 'Style:', C('Style'), perf); await step('0', 'ARPEGGIO', 'Motif:', C('Motif'), perf); await step('0', 'ARPEGGIO', 'Beat Ptrn:', C('Beat pattern'), perf);
  await both('0', 'ARPEGGIO', 'Tempo:', C('Tempo'), perf); await step('0', 'ARPEGGIO', 'Octave Range:', C('Octave range'), perf); await both('0', 'ARPEGGIO', 'Key Velo:', C('Key velocity'), perf);
  await both('0', 'ARPEGGIO', 'Shuffle Rate:', C('Shuffle rate'), perf); await both('0', 'ARPEGGIO', 'Groove Rate:', C('Groove rate'), perf);
  await step('0', 'ARPEGGIO', 'Slider1:', C('Slider 1'), perf); await step('0', 'ARPEGGIO', 'Slider2:', C('Slider 2'), perf); await step('0', 'ARPEGGIO', 'Sync Source:', C('Sync source'), perf);
  await starting(); menu(2);
  await both('6', 'LEVEL', 'Level:', P('Level'), perf); await both('6', 'EFFECT', 'Chorus Depth:', P('Chorus'), perf); await both('6', 'EFFECT', 'Reverb Depth:', P('Reverb'), perf);
  await step('7', 'MIDI', 'Rx Channel:', P('Channel'), perf); await both('7', 'TUNE', 'Key Shift:', P('Key shift'), perf); await step('7', 'TUNE', 'Scale Tune:', P('Scale tune'), perf);
  await both('8', 'KEYBOARD', 'Velo Sens:', P('Velocity sense'), perf); await step('8', 'KEYBOARD', 'Solo Switch:', P('Solo'), perf); await both('8', 'KEYBOARD', 'Porta Time:', P('Portamento time'), perf);
  await both('9', 'CONTROL', 'Bend Range:', P('Bend range'), perf); await step('9', 'CONTROL', 'Tone Type:', P('Tone type'), perf, { alias: (x) => x.replace(' ', '') });
  assert.ok(shown > 300, String(shown));
});

check('system pages', async () => {
  const get = () => obj('system').fetch(api), S = (label) => SYSTEM.find((p) => p.label === label), few = FULL ? {} : { steps: 6 };
  menu(3);
  await step('8', 'CONTROL', 'LCD Contrast:', S('LCD contrast'), get);
  await step('7', 'MIDI', 'Local:', S('Local control'), get); await step('7', 'MIDI Rx', 'GS Reset:', S('Receive GS reset'), get);
  await step('7', 'MIDI Tx', 'PerformDump:', S('Send performance'), get); await step('7', 'MIDI Tx', 'UserBankSel:', S('Send user banks'), get);
  for (const [f, l] of [['Slider1 CC#:', 'Slider 1 controller'], ['Slider2 CC#:', 'Slider 2 controller'], ['Pedal   CC#:', 'Pedal controller']]) await step('7', 'MIDI Tx', f, S(l), get, { alias: (x) => x.replace('CC ', '') });
  for (const from of ['down', 'up']) { await step('7', 'TUNE', 'MstrKeyShift:', S('Master key shift'), get, { ...few, from }); await step('7', 'TUNE', 'ScaleTune C :', S('C'), get, { ...few, from }); }
  // master tune: values sent, the page drawn again
  for (let v = 24; v <= 2024; v += FULL ? 1 : 40) {
    const d = await get(); sendAll(obj('system').sendParam(S('Master tune'), v, d, ctx), 100000);
    if (v === 24 || !/MasterTune/.test(lcd())) page('7', 'MasterTune:'); else { press(KEY.up); press(KEY.down); }
    const w = readParam(await get(), S('Master tune'));
    done.texts++; assert.equal(m.lcd()[1].slice(11).trim(), formatParam(S('Master tune'), w).replace(' Hz', ''), `tune ${w}: "${lcd()}"`);
  }
  sendAll(obj('system').sendAll.build(obj('system').init(), ctx));
});

check('tones and drum sets: the names in the lists are the ones on the display', async () => {
  await starting();
  for (const [v] of GS.TONE_OPTIONS) {
    const bank = v >> 8, pc = v & 127, name = GS.toneName(bank, pc);
    pause(); feed(dt1([0x42], 0x10, [0x40, 0x11, 0], [bank, pc]), 150000);
    for (let i = 0; i < 20 && m.lcd()[0].slice(4).trimEnd() !== name; i++) m.run(50000);
    done.texts++; assert.equal(m.lcd()[0].slice(4).trimEnd(), name, `${bank}/${pc}: "${lcd()}"`);
    if (!FULL && v % 5) continue;
    assert.equal(toneOf(await perf(), 1), v);
  }
  const type = PERF.find((p) => p.key === 'p1_type'), tone = PERF.find((p) => p.key === 'p1_tone');
  let d = await perf(); sendAll(obj('performance').sendParam(type, 2, d, ctx), 600000); writeParam(d, type, 2); type.after(d, 2, ctx);
  for (const [i, k] of X.kits.entries()) {
    sendAll(obj('performance').sendParam(tone, X.PRESET_SET + i, d, ctx), 600000);
    done.texts += 2; assert.equal(m.lcd()[0].slice(4).trimEnd(), k.name); assert.match(m.lcd()[1], new RegExp(`D2 Preset: ${String(i + 1).padStart(2, '0')}`));
    same(AREAS.gsDrums(m).subarray(908), GS.kitValues(k.pc), k.name);
  }
});

// ------------------------------------------------------------------ the GS side
check('GS: every setting lands where the editor keeps it, and nothing else changes; the demo unit agrees', async () => {
  reset();
  const sim = simulate(); sim.state.gs.reset();
  let n = 0;
  for (const key of Object.keys(AREAS)) {
    const o = obj(key);
    for (const p of o.params) {
      if (p.readOnly || (key === 'gsParts' && !(FULL ? true : [0, 1, 10].includes(p.block))) || (key === 'gsDrums' && !FULL && (p.note * 5 + p.k) % 11)) continue;
      const all = (p.dynamic && p.options ? { ...p, ...p.dynamic(AREAS[key](m), ctx) } : p).options?.map(([v]) => v) ?? [p.min, (p.min + p.max) >> 1, p.max];
      for (const v of all.length <= 8 ? all : [all[0], all[all.length >> 1], all.at(-1)]) {
        const d = AREAS[key](m);
        if (p.group === 'Voice reserve' && p.key !== 'sys20') { const z = dt1([0x42], 0x10, [0x40, 1, 0x10], Array(16).fill(0)); feed(z); sim.handle(u8(z)); d.fill(0, 0x18, 0x28); }
        const raws = list(o.sendParam(p, v, d, ctx));
        writeParam(d, p, v); p.after?.(d, v, ctx);
        for (const raw of raws) { feed(raw, /Tone|Drum part/.test(p.label) ? 200000 : GAP); sim.handle(u8(raw)); }
        same(AREAS[key](m), d, `${key} ${p.key} ${p.label} = ${v}`);
        for (const k of Object.keys(AREAS)) same(AREAS[k](m), sim.state.gs[SIM[k]], `demo unit, ${k} after ${p.key} ${p.label} = ${v}`);
        n++;
      }
    }
  }
  assert.ok(n > 1000, String(n));
  for (const key of ['gsParts', 'gsDrums', 'gsSystem']) { // whole sends at the editor's pace, whole reads
    const o = obj(key), d = o.init();
    for (const p of o.params) if (!p.readOnly && p.group !== 'Voice reserve' && p.label !== 'Drum part' && p.label !== 'Tone' && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
    sendAll(o.sendAll.build(d, ctx), 1.5e6);
    same(AREAS[key](m), d, `${key} sent whole`); same(await o.fetch(api), d, `${key} read back`);
  }
});

check('the complete dump: every packet the editor waits for, filed as library items', () => {
  const msgs = [];
  for (const s of def.fullDump) { const r = ask(s.bytes(ctx)).filter((x) => s.accept(x)); assert.equal(r.length, s.expect, s.label); msgs.push(...r); }
  const items = def.libraryItems(msgs), count = (o) => items.filter((i) => i.object === o).length;
  assert.deepEqual([count('performance'), count('tone'), count('drumSet'), count('system'), count('gsParts'), count('gsDrums'), count('gsSystem')], [65, 256, 20, 1, 1, 1, 1]);
  assert.ok(items.every((i) => i.msgs.every((x) => def.recognise(u8(x)))));
});
