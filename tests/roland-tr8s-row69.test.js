// Roland TR-8S, queue row 69 (the user's requests, 2026-12-15): Get all for patterns (by itself over TR-8S CTRL), the
// Mixer's tone names without their number, the Kit Output buttons, kit names in the kit lists, the scatter's depths as
// sliders (its steps not shown), the Panel state picture, a click on a sample plays it, and the complete dump with
// the user samples (one entry: a ZIP of WAVs and settings) that Send to the TR-8S puts back.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as S from '../js/devices/defs/roland-tr-8s-samples.js';
import * as M from '../js/devices/defs/roland-tr-8s-mem.js';
import * as P from '../js/devices/defs/roland-tr-8s-params.js';
import * as B from '../js/devices/defs/roland-tr-8s-backup.js';
import { Tr8sSim } from '../js/devices/defs/roland-tr-8s-sim.js';
import def, { _test as T, ASSIGN_ORDER, runner } from '../js/devices/defs/roland-tr-8s.js';
import { readParam, writeParam, controlKind } from '../js/core/model/memmap.js';
import { mixerStrips } from '../js/devices/generic/views/groove-mixer.js';

const byKey = (params, key) => params.find((p) => p.key === key);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);

/** A device (module) over the simulator: transport with SysEx a moment later, events recorded. */
function fakeG(sim, extra = {}) {
  const listeners = new Set();
  const events = [];
  const g = {
    def, entry: { model: 'TR-8S', id: 'roland-tr-8s' }, ctx: { deviceId: 0x10 }, connected: true, demo: false, destroyed: false, job: null,
    objectData: {}, events,
    transport: {
      send: (b) => { const r = sim.handle(Array.from(b)); queueMicrotask(() => { for (const x of r) for (const l of [...listeners]) l(Uint8Array.from(x)); }); },
      on: (_type, fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    },
    on: () => () => {}, emit: (e, x) => events.push([e, x]), renderStatus() {}, error: (e) => { throw e; }, can: () => true, cannot: () => null,
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
    ...extra,
  };
  return g;
}
const resetUnit = () => { T.unit.kitNames = null; T.unit.kitData = null; T.unit.ptnNames = null; T.unit.ptnData = null; Object.assign(T.ptnRead, { done: 0, at: 0, running: false, stop: null, finished: null }); };

test('Get all: every pattern and the kit names into the editor\'s copy; the Pattern page opens a slot from it', async () => {
  resetUnit();
  const sim = T.demoSim();
  const g = fakeG(sim);
  assert.equal(def.groove.batch.refreshLabel, 'Get all');
  assert.equal(def.groove.batch.empty(), 'Patterns not read yet');
  assert.equal(def.groove.patterns.open(null, 0, 5), null, 'nothing to open before a read');
  const p = T.startPatternRead(g);
  assert.equal(T.ptnRead.running, true);
  assert.match(def.groove.batch.refreshLabel, /^Stop/);
  assert.equal(T.startPatternRead(g), p, 'one run at a time');
  assert.equal(await p, 128);
  assert.equal(T.ptnRead.running, false);
  assert.equal(T.unit.ptnData.size, 128);
  assert.equal(T.unit.kitNames.length, 128);
  assert.equal(T.unit.kitNames[3], 'Kit 004');
  assert.ok(def.groove.batch.age().text.startsWith('All read'));
  // the demo's pattern 1-01 variation A: its four-on-the-floor opens without Get
  const m = def.groove.patterns.open(null, 0, 0);
  assert.ok(m.events.filter((e) => e.note === 36).length >= 4);
  assert.ok(g.events.some(([e, x]) => e === 'groove-batch' && x?.reload), 'the Pattern page reopens the slot from the copy');
  // the status bar: no gauge once it is over
  assert.equal(def.status({ ...g, can: () => true }).some((x) => x.key === 'patterns'), false);
});

test('Get all: waits while a job runs, stops at once, and starts by itself over TR-8S CTRL only', async () => {
  resetUnit();
  const sim = T.demoSim();
  const g = fakeG(sim, { job: { kind: 'transfer' } });
  const p = T.startPatternRead(g);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(T.ptnRead.done, 0, 'nothing read while a job has the unit');
  const st = def.status(g);
  assert.ok(st.find((x) => x.key === 'patterns'), 'progress on the status bar');
  assert.ok(st.find((x) => x.icon === '✕'), 'and a stop button');
  g.job = null;
  await new Promise((r) => setTimeout(r, 30));
  T.stopPatternRead();
  const done = await p;
  assert.ok(done < 128, `stopped early (${done})`);
  assert.equal(T.ptnRead.at, 0, 'not complete');
  // the connect task: TR-8S CTRL only
  const task = def.connectTasks.find((t) => t.label === 'Reading the patterns');
  assert.equal(task.enabled({ link: { key: 'ctrl' } }), true);
  assert.equal(task.enabled({ link: { key: 'usb' } }), false);
  assert.equal(task.enabled({ link: { key: 'din' } }), false);
  assert.equal(task.enabled({ link: null }), false);
  // it returns at once (the read runs on)
  resetUnit();
  const g2 = fakeG(T.demoSim());
  const t0 = Date.now();
  await task.run({ g: g2 });
  assert.ok(Date.now() - t0 < 200);
  assert.equal(T.ptnRead.running, true);
  await T.ptnRead.finished;
});

test('the batch bar of Get all: no changes list and no Send (the page\'s own Send stays) (fake DOM)', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    resetUnit();
    const { batchBar } = await import('../js/devices/generic/views/groove-common.js');
    const g = fakeG(T.demoSim(), { on: () => () => {} });
    const bar = batchBar(g, def);
    const buttons = bar.findAll((e) => e.tagName === 'BUTTON').map((b) => b.textContent);
    assert.deepEqual(buttons, ['Get all']);
    assert.ok(!bar.textContent.includes('No changes to send'));
    assert.ok(bar.textContent.includes('Patterns not read yet'));
  } finally { restore(); }
});

test('the Mixer: tone names without their number (the number in the tooltip); set and send as Tone', () => {
  const kitObj = T.kitObject;
  const d = M.areaDefaults(M.KIT);
  const { strips } = mixerStrips(def, d, {});
  assert.equal(strips.length, 11);
  const tone = strips[0].cells.find((c) => c.role === 'patch').params[0];
  assert.equal(tone.key, 'inst[0].mixerTone');
  assert.equal(tone.hidden, true, 'not on the Kit page');
  const opts = view(tone, d).options;
  const plain = view(byKey(kitObj.params, 'inst[0].INST TONE'), d).options;
  assert.equal(opts.length, plain.length);
  assert.match(plain[1][1], /^0002 /);
  assert.equal(opts[1][1], plain[1][1].slice(5), 'the name alone');
  assert.equal(view(tone, d).optionTitle(1), `BD: ${plain[1][1]}`, 'the number in the tooltip');
  // a change: the same bytes and the same DT1 as the Kit page's Tone
  const d1 = Uint8Array.from(d);
  const d2 = Uint8Array.from(d);
  T.unit.kit = 0;
  writeParam(d1, tone, 5);
  writeParam(d2, byKey(kitObj.params, 'inst[0].INST TONE'), 5);
  assert.deepEqual(d1, d2);
  assert.equal(readParam(d1, tone), 5);
  const a = tone.send(5, {}, d1, d);
  const b = byKey(kitObj.params, 'inst[0].INST TONE').send(5, {}, d2, d);
  assert.deepEqual(a, b);
  assert.equal(tone.sendKey, 'inst[0].INST TONE');
});

test('the Kit Output card: All to MIX, Assign in order (toms share one, EXT IN on MIX) (fake DOM)', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const draw = T.kitObject.groupInfo.Output.draw;
    const set = new Map();
    const el = draw({ set: (k, v) => set.set(k, v) });
    assert.equal(draw({ prev: el, set: () => {} }), el, 'drawn once, kept');
    const [mix, order] = el.findAll((e) => e.tagName === 'BUTTON');
    assert.equal(mix.textContent, 'All to MIX');
    assert.equal(order.textContent, 'Assign in order');
    order.dispatchEvent(new Event('click'));
    const outs = M.INSTRUMENTS.map((_, i) => set.get(`kitOut.INST${String(i + 1).padStart(2, '0')} OUT`));
    assert.deepEqual(outs, ASSIGN_ORDER);
    const text = (v) => P.STRINGS.instOutput[v];
    assert.deepEqual(M.INSTRUMENTS.map((x, i) => `${x} ${text(outs[i])}`).slice(0, 5), ['BD ASSIGN 1', 'SD ASSIGN 2', 'LT ASSIGN 3', 'MT ASSIGN 3', 'HT ASSIGN 3']);
    assert.equal(set.get('kitOut.EXT IN OUT'), 0);
    assert.ok(Math.max(...outs) <= 6, 'the six mono ASSIGN outs');
    mix.dispatchEvent(new Event('click'));
    assert.ok([...set.values()].every((v) => v === 0));
    // the keys are the Output card's parameters
    for (const k of set.keys()) assert.equal(byKey(T.kitObject.params, k).group, 'Output');
  } finally { restore(); }
});

test('kit and pattern lists: number and name (the Pattern page\'s Kit, the panel state, Start Kit / Ptn)', () => {
  T.unit.kitNames = Array.from({ length: 128 }, (_, k) => `Name ${k + 1}`);
  T.unit.ptnNames = Array.from({ length: 128 }, (_, n) => `P${n}`);
  const d = M.areaDefaults(M.PTN);
  const kit = view(byKey(T.patternObject.params, 'ptn.KIT REFFERENCE'), d);
  assert.deepEqual(kit.options[0], [1, '001 Name 1'], 'stored 1-128');
  assert.equal(kit.options.length, 128);
  const sys = T.systemObject.params;
  assert.deepEqual(view(byKey(sys, 'sysGeneral.Start Kit'), d).options.slice(0, 2), [[0, 'LAST'], [1, '001 Name 1']]);
  assert.deepEqual(view(byKey(sys, 'sysGeneral.Start Ptn'), d).options[1], [1, '1-01 P0']);
  const st = T.stateObject.params;
  assert.deepEqual(view(byKey(st, 'stp.KIT_NUM'), d).options[124], [124, '125 Name 125']);
  assert.deepEqual(view(byKey(st, 'stp.PTN_NUM'), d).options[0], [0, '1-01 P0']);
  T.unit.kitNames = null;
  assert.deepEqual(view(byKey(T.patternObject.params, 'ptn.KIT REFFERENCE'), d).options[0], [1, '001'], 'numbers before the names are read');
});

test('scatter: the 16 depths as sliders in one row; the 16 steps not shown, kept as read', () => {
  const ps = T.patternObject.params;
  for (let s = 1; s <= 16; s++) {
    const k = String(s).padStart(2, ' ');
    const step = byKey(ps, `ptn.SCATTER PATTERN STEP${k}`);
    assert.equal(step.hidden, true);
    assert.equal(step.generator, false);
    const depth = byKey(ps, `ptn.SCATTER DEPTH STEP${k}`);
    assert.equal(depth.label, `Depth ${s}`);
    assert.equal(controlKind(depth), 'fader');
  }
  const sc = T.patternObject.layout.find((l) => l.group === 'Scatter');
  assert.deepEqual(sc.rows.map((r) => r.keys.length), [8, 8, 2]);
  assert.deepEqual(sc.rows[2].keys, ['ptn.SCATTER TYPE', 'ptn.SCATTER DEPTH']);
  // every shown parameter is in a card of the layout
  const groups = new Set(T.patternObject.layout.map((l) => l.group));
  for (const p of ps.filter((x) => !x.hidden)) assert.ok(groups.has(p.group), `${p.key} (${p.group}) shown`);
  // the stored steps still go out with the pattern (toSyx carries the whole area)
  const d = M.areaDefaults(M.PTN);
  writeParam(d, byKey(ps, 'ptn.SCATTER PATTERN STEP 3'), 9);
  const back = T.fromSyxArea(M.PTN, M.areaDt1s(M.PTN, 0, d, 0x10));
  assert.equal(readParam(back, byKey(ps, 'ptn.SCATTER PATTERN STEP 3')), 9);
});

test('the Panel state picture: screen, knobs, mutes, solo, steps; a click changes it as its control (fake DOM)', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const ps = T.stateObject.params;
    const d = M.areaDefaults(M.STP);
    writeParam(d, byKey(ps, 'stp.KIT_NUM'), 124);
    writeParam(d, byKey(ps, 'stp.CUR TEMPO'), 1400);
    writeParam(d, byKey(ps, 'stp.VOLUME'), 99);
    writeParam(d, byKey(ps, 'stp.LAST_STEP'), 11);
    writeParam(d, byKey(ps, 'stp.MUTE'), 0b100);
    writeParam(d, byKey(ps, 'stp.SOLO'), 2);
    T.unit.kitNames = Array.from({ length: 128 }, (_, k) => (k === 124 ? 'Sakura Kit' : ''));
    const draw = T.stateObject.groupInfo['Panel state'].draw;
    const sets = [];
    // the browser's outputs: START goes on the plain "TR-8S" port (MIDI Start and clock), not as SEQ_START
    const plain = { name: 'TR-8S', state: 'connected', sent: [], at: [], send(b, at) { this.sent.push(Array.from(b)); this.at.push(at); } };
    const ctrl = { name: 'TR-8S CTRL', state: 'connected', sent: [], send(b) { this.sent.push(Array.from(b)); } };
    // the unit (the simulator) at 133.0 BPM, while the picture shows 140.0 (or data not read yet)
    const sim = T.demoSim();
    const unitTempo = M.areaDefaults(M.STP);
    M.setField(unitTempo, 57, 'n4', 1330);
    for (const m of M.dt1For(M.STP, 0, unitTempo, 57, 4, 0x10)) sim.handle(m);
    const g = fakeG(sim, { transport: { ...fakeG(sim).transport, access: { outputs: new Map([['c', ctrl], ['p', plain]]) } } });
    const written = [];
    g.client = { send: async (b) => { written.push(Array.from(b)); sim.handle(Array.from(b)); } };
    const el = draw({ data: d, params: ps, set: (k, v) => sets.push([k, v]), g });
    globalThis.document.querySelector = (s) => (s === '.tr8s-panel' ? el : null); // the page shows the picture (the runner goes on)
    assert.equal(el.tagName.toLowerCase(), 'svg');
    const txt = el.textContent;
    assert.ok(txt.includes('125 Sakura Kit'), 'the kit with its name');
    assert.ok(txt.includes('140.0'), 'the tempo');
    for (const x of M.INSTRUMENTS) assert.ok(txt.includes(x));
    // the mute of LT (bit 2) is lit; a click on BD's mute adds bit 0
    const groups = el.findAll((e) => e.tagName === 'G' && e.childNodes.some((c) => c.tagName === 'TITLE' && /^BD mute/.test(c.textContent)));
    assert.equal(groups.length, 1);
    groups[0].dispatchEvent(new Event('click'));
    assert.deepEqual(sets.at(-1), ['stp.MUTE', 0b101]);
    const solo = el.findAll((e) => e.tagName === 'G' && e.childNodes.some((c) => c.tagName === 'TITLE' && /^SD solo: ON/.test(c.textContent)));
    solo[0].dispatchEvent(new Event('click'));
    assert.deepEqual(sets.at(-1), ['stp.SOLO', 0], 'a second click ends the solo');
    const start = el.findAll((e) => e.tagName === 'G' && e.childNodes.some((c) => c.tagName === 'TITLE' && /SEQ_START/.test(c.textContent)));
    start[0].dispatchEvent(new Event('click'));
    for (let i = 0; i < 50 && !runner.running; i++) await new Promise((r) => setTimeout(r, 5)); // the tempo read first
    assert.deepEqual(sets.at(-1), ['stp.SOLO', 0], 'START writes no SEQ_START (it plays nothing on the unit)');
    assert.deepEqual(plain.sent[0], [0xfa], 'MIDI Start on the plain port');
    assert.ok(plain.sent.slice(1).every((b) => b[0] === 0xf8), 'then the clock');
    assert.ok(plain.at.length >= 3);
    assert.ok(Math.abs(plain.at[2] - plain.at[1] - 60000 / (133 * 24)) < 1e-6, 'at the unit\'s tempo read (133.0), not the picture\'s');
    assert.equal(ctrl.sent.length, 0);
    assert.ok(runner.running);
    runner.stop(g);
    assert.deepEqual(plain.sent.at(-1), [0xfc], 'STOP: MIDI Stop');
    assert.ok(!runner.running);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(written, M.dt1For(M.STP, 0, unitTempo, 57, 4, 0x10), 'then the tempo it started at written back');
    // the Pattern page's Play stops a START left running without the write (it sets its own tempo)
    runner.start(g, 120, { back: () => written.push('back') });
    runner.stop(g, { back: false });
    assert.equal(written.at(-1)[0], 0xf0);
    // STOP with nothing of the editor's running (the unit's own START): MIDI Stop alone
    plain.sent.length = 0;
    runner.stop(g);
    assert.deepEqual(plain.sent, [[0xfc]]);
    assert.ok(byKey(ps, 'stp.SEQ_START').readOnly, 'the Playing value below is shown, not sent');
    // 12 of the 16 step keys lit (LAST_STEP 11)
    const steps = el.findAll((e) => e.tagName === 'RECT' && e.getAttribute?.('y') === '308');
    assert.equal(steps.length, 16);
    assert.equal(steps.filter((r) => r.getAttribute('fill') !== '#2a2a2f').length, 12);
    // the values stay below the picture as controls (the same parameters)
    assert.ok(ps.filter((p) => !p.hidden).length > 30);
  } finally { restore(); T.unit.kitNames = null; }
});

/** Run complete-dump steps against the simulator as fulldump.js does: each step's accepted replies. */
async function runSteps(sim, steps) {
  const io = S.simIo(sim);
  const results = [];
  for (const step of steps) {
    const got = [];
    await new Promise((resolve) => {
      const off = io.on((raw) => { if (step.accept && !step.accept(raw)) return; got.push(raw); if (!step.expect || step.expect(got)) { off(); resolve(); } });
      io.send(step.bytes({ deviceId: 0x10 }));
      setTimeout(() => { off(); resolve(); }, 500);
    });
    results.push({ label: step.label, count: got.length, bytes: got.reduce((a, m) => a + m.length, 0), messages: got, step });
  }
  return results;
}

test('the complete dump: the user samples as one optional group, then one entry (a ZIP of WAVs and settings)', async () => {
  const sim = T.demoSim();
  const io = S.simIo(sim);
  const slots = await S.readUserSlots(io);
  S.noteMemory(slots, null);
  const steps = def.fullDump;
  const samples = steps.filter((s) => s.sample);
  assert.equal(samples.length, 5);
  assert.equal(steps.length, 1 + 128 + 128 + 1 + 5);
  assert.ok(samples.every((s) => s.optional && s.silentOk && s.group === samples[0].group));
  assert.match(samples[0].group, /^User samples \(5, \d+\.\d MiB\)$/);
  assert.match(samples[0].label, /^Sample 0625 Demo Kick$/);
  // a kit step and the sample steps, as the dump runs them; afterFullDump takes the samples out of the SysEx
  const results = await runSteps(sim, [steps.find((s) => s.label === 'Kit 001'), ...samples]);
  assert.ok(results.slice(1).every((r) => r.count > 1));
  await def.afterFullDump({ results, ctx: { deviceId: 0x10 } });
  assert.equal(results.length, 1, 'only the kit stays SysEx');
  assert.ok(results[0].messages.at(-1).length < 20, 'with its WRITE');
  // completeDump: the usual dump (here faked), then the samples saved next to it at the same time
  const lib = [];
  const g = fakeG(sim, {
    host: { library: { list: async (dev) => lib.filter((e) => e.device === dev), put: async (e) => { lib.push({ created: Date.now(), ...e }); return lib.length; } } },
  });
  const standard = async () => {
    g.job = { kind: 'dump', title: 'Complete dump' };
    g.job.finished = (async () => {
      const rs = await runSteps(sim, [steps[0], ...def.fullDump.filter((s) => s.sample)]);
      await def.afterFullDump({ results: rs, ctx: g.ctx });
      await new Promise((r) => setTimeout(r, 5));
      lib.push({ device: 'roland-tr-8s', name: 'Complete dump', kind: 'sysex', created: Date.now(), bytes: new Uint8Array(rs[0].messages[0]) });
      g.job = null;
    })();
  };
  await def.completeDump(g, { standard });
  const entry = lib.find((e) => e.kind === B.KIND);
  assert.ok(entry, 'the samples entry');
  assert.equal(entry.created, lib.find((e) => e.kind === 'sysex').created, 'listed with the dump');
  assert.equal(entry.name, 'User samples');
  assert.match(entry.notes, /5 user samples/);
  assert.ok(B.looksLikeBackup(entry.bytes));
  assert.ok(def.files.find((f) => f.kind === B.KIND).identify(entry.bytes, 'x.zip'));
  assert.equal(def.files[0].identify(Uint8Array.of(1, 2, 3), 'x.zip'), null);
  // the entry read back: every sample's audio as the unit holds it
  const list = await B.readEntry(entry.bytes);
  assert.equal(list.length, 5);
  for (const s of list) {
    const slot = slots.find((x) => x.tone === s.tone);
    assert.equal(s.name, slot.header.name);
    assert.deepEqual(s.audio, await S.readAudio(io, slot.record));
  }
  // a dump that was cancelled saves no samples
  const before = lib.length;
  const cancelled = async () => { g.job = { kind: 'dump' }; g.job.finished = (async () => { const rs = await runSteps(sim, def.fullDump.filter((s) => s.sample)); await def.afterFullDump({ results: rs, ctx: g.ctx }); g.job = null; })(); };
  await def.completeDump(g, { standard: cancelled });
  assert.equal(lib.length, before);
  // without TR-8S CTRL: nothing (the hook checks its own needs)
  let called = false;
  await def.completeDump({ ...g, can: () => false, cannot: () => 'Needs TR-8S CTRL' }, { standard: async () => { called = true; } });
  assert.equal(called, false);
});

test('Send to the TR-8S: the samples go back into their own slots, the ones there are skipped, settings kept', async () => {
  const from = T.demoSim();
  const fromIo = S.simIo(from);
  const slots0 = await S.readUserSlots(fromIo);
  const list = [];
  for (const s of slots0.filter((x) => x.used)) list.push({ slot: s, audio: await S.readAudio(fromIo, s.record) });
  // a loop and a start / end on one, to see them back
  list[1].slot = { ...list[1].slot, header: { ...list[1].slot.header, loop: 1 }, record: { ...list[1].slot.record, start: 100, end: 2000, gain: 3 } };
  const entry = B.samplesEntry(list, { model: 'TR-8S', when: 'now' });
  const back = await B.readEntry(entry.bytes);
  // the same unit: everything there
  assert.equal(B.restorePlan(back.filter((s) => s.tone !== list[1].slot.tone), slots0).plan.count, 0);
  // a unit without samples: each to its own slot (0625-0629), whatever planImport chose first
  const to = new Tr8sSim();
  const toIo = S.simIo(to);
  const empty = await S.readUserSlots(toIo);
  const busy = empty.map((s) => (s.tone === S.USER_FIRST ? { ...s, used: false, deleted: true } : s)); // a deleted sample in 0625: free all the same
  const rp = B.restorePlan(back, busy);
  assert.equal(rp.plan.count, 5);
  assert.equal(rp.moved.length, 0);
  assert.deepEqual(rp.rows.map((r) => r.row.tone), back.map((s) => s.tone));
  const done = await B.restore(toIo, B.restorePlan(back, empty), empty);
  assert.equal(done.length, 5);
  const now = await S.readUserSlots(toIo);
  for (const s of back) {
    const slot = now.find((x) => x.tone === s.tone);
    assert.ok(slot.used, `${s.number} there`);
    assert.equal(slot.header.name, s.name);
    assert.equal(slot.header.category, s.category);
    assert.equal(slot.record.rate, s.rate);
    assert.deepEqual(await S.readAudio(toIo, slot.record), s.audio, `${s.number}: the audio bit for bit`);
  }
  const looped = now.find((x) => x.tone === list[1].slot.tone);
  assert.equal(looped.header.loop, 1);
  assert.deepEqual([looped.record.start, looped.record.end, looped.record.gain], [100, 2000, 3]);
  // again: all there, nothing to send
  assert.equal(B.restorePlan(back, now).plan.count, 0);
  // a slot taken by another sample: that one goes elsewhere (moved)
  const taken = now.map((s) => (s.tone === back[0].tone ? { ...s, header: { ...s.header, name: 'Other' } } : s));
  const rp2 = B.restorePlan([back[0]], taken);
  assert.equal(rp2.moved.length, 1);
  assert.notEqual(rp2.moved[0].tone, back[0].tone);
});

test('the Samples page\'s ZIP export is a samples backup too', async () => {
  const sim = T.demoSim();
  const io = S.simIo(sim);
  const s = (await S.readUserSlots(io)).find((x) => x.used);
  const audio = await S.readAudio(io, s.record);
  const wav = S.wavBytes(s.record, audio);
  const file = `${S.toneLabel(s.tone)} ${s.header.name}.wav`;
  const manifest = [{ number: s.tone + 1, name: s.header.name, category: S.CATEGORIES[s.header.category], loop: false, gain: 0, start: 0, end: s.record.end, rate: s.record.rate, channels: s.record.channels, file, kits: [] }];
  const zip = B.zipBytes([{ name: file, bytes: wav }, { name: 'samples.json', bytes: new TextEncoder().encode(JSON.stringify(manifest)) }]);
  const [x] = await B.readEntry(zip);
  assert.equal(x.tone, s.tone);
  assert.equal(x.category, s.header.category);
  assert.deepEqual(x.audio, audio);
});

test('the Samples page: a click on a sample plays it (select plays, quietly nothing while busy)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../js/devices/defs/roland-tr-8s-ui.js', import.meta.url), 'utf8');
  const sel = src.slice(src.indexOf('function select(tone)'), src.indexOf('function select(tone)') + 500);
  assert.match(sel, /play\(s, \{ onlyIf: \(\) => st\.sel === tone \}\)/);
  assert.match(sel, /st\.busy \|\| !can\(\) \|\| g\.job/);
});
