// Ensoniq Mirage with MASOS 2.0 or MASOS_BE (js/devices/defs/ensoniq-mirage-masos.js): its messages, tables and pages against a stand-in
// Mirage written from the published MIDI specification (the definition's simulate()). This proves the editor against the document, not
// against a Mirage: neither MASOS nor MASOS_BE was read or run (docs/devices/ensoniq-mirage.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as S from '../js/devices/defs/ensoniq-mirage-masos.js';

const { M, K } = S, [program, wave, setup] = def.objects, T = def._test;
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
const P = (obj, num) => obj.params.find((p) => p.num === num);
const ALL = []; // every message any test sent, for the last test
/** The pages over a stand-in Mirage: the app's client (queue, replies, def.parse) in a few lines. */
function bench(opts) {
  T.forget(); T.cur.wait = 1;
  const sim = S.simulate(opts), sent = [], data = {}, toasts = [], asked = [];
  const deliver = (bytes) => { sent.push([...bytes]); ALL.push([...bytes]); const r = sim.handle([...bytes]); for (const x of r) def.parse(x); return r; };
  const client = {
    s: { timeout: 10 },
    send: async (bytes) => { deliver(bytes); return { sent: true }; },
    request: async (bytes, o) => {
      const got = []; let hit = null;
      for (const r of deliver(bytes)) { if (o.collect?.(null, r)) got.push(r); else if (!hit && o.match?.(null, r)) hit = r; }
      if (hit) return { raw: Uint8Array.from(hit) };
      if (got.length && o.resolveOnQuiet) return { messages: got, partial: true };
      throw new Error('No reply');
    },
  };
  const ctx = { channel: 0, data, settings: {} };
  const g = { client, objectData: data, setObjectData: (k, d) => { data[k] = Uint8Array.from(d); }, error: (e) => { throw e; }, emit: () => {}, ctx };
  const api = (key) => ({ g, ctx, get data() { return data[key]; }, setData: (d) => { data[key] = Uint8Array.from(d); }, confirm: async (...a) => { asked.push(a); return true; }, toast: (t, k) => toasts.push([t, k]) });
  /** The page sends what sendParam gives, as the app does. */
  const change = (obj, num, v) => { const p = P(obj, num), d = data[obj.key]; p.set ? p.set(d, v) : (d[p.at] = v); for (const m of obj.sendParam(p, v, d, ctx)) deliver(m); };
  const panel = (...keys) => { for (const r of sim.handle([0xf0, 0x0f, 0x01, 0x01, ...keys, 0x7f, 0xf7])) def.parse(r); };
  const idle = async () => { await new Promise((r) => setTimeout(r, 15)); await T.cur.work; await T.cur.selecting; await new Promise((r) => setTimeout(r, 5)); };
  return { sim, st: sim.state, sent, g, ctx, api, toasts, asked, data, change, panel, idle };
}
const progAt = (st, h, n) => [...st.half[h].slice(S.PROGRAMS_AT + S.PROGRAM * n, S.PROGRAMS_AT + S.PROGRAM * (n + 1))];
const waveAt = (st, h, w) => [...st.half[h].slice(S.WAVES_AT + S.WAVE * w, S.WAVES_AT + S.WAVE * (w + 1))];

test('MASOS: the messages of the specification, byte for byte', () => {
  assert.equal(hex(M.keys(K.prog, 3)), 'f0 0f 01 01 00 03 7f f7', 'select program 3 in the current half');
  assert.equal(hex(M.keys(K.lower, 5)), 'f0 0f 01 01 15 05 7f f7'); assert.equal(hex(M.keys(K.upper, 1)), 'f0 0f 01 01 14 01 7f f7');
  assert.equal(hex(M.keys(K.param, 3, 6)), 'f0 0f 01 01 0c 03 06 7f f7', 'show parameter 36');
  assert.equal(hex(M.programWrite(0, 0, 6, 73)), 'f0 0f 01 0d 00 06 09 04 f7', 'Filter Cutoff (byte 6) = 73 in the selected lower program');
  assert.equal(hex(M.waveWrite(1, 2, 8, 1)), 'f0 0f 01 0e 12 08 01 00 f7', 'the loop on for upper wavesample 3');
  assert.equal(hex(M.rotate(1, 2, true)), 'f0 0f 01 0c 12 01 f7', 'one byte for the direction, not two halves');
  assert.equal(hex(M.dumpRequest(1)), 'f0 0f 01 13 f7'); assert.equal(hex(M.configRequest()), 'f0 0f 01 00 f7');
  assert.equal(M.dump(0, new Uint8Array(S.DUMP)).length, 1255); assert.equal(M.config(S.initConfig()).length, 63);
  assert.deepEqual([...S.dataOf(M.config(S.initConfig()))], [...S.initConfig()]);
  // what the editor cannot build at all
  for (const bad of [[0x0a], [K.param, 1, 1, 0x0a], [0x0b], [0x10, 1], [0x11, 1], [0x12], [0x13], [0x16, 1], [0x17], [1, 2, 3, 4, 5, 6], []]) assert.throws(() => M.keys(...bad), /not a key sequence/, `keys ${bad}`);
  for (const at of [0, 7, 20, 23]) assert.throws(() => M.waveWrite(0, 0, at, 1), /never written/);
  assert.deepEqual([...S.initConfig()], [0, 50, 2, 30, 64, 0, 34, 160, 0, 48, 0, 1, 0, 0, 1, 0, 0, 255, 239, 0, 1, 0, 0, 255, 1, 0, 0, 0, 0], 'the values of a new MASOS_BE disk');
});

test('MASOS: every parameter at its byte, with the number and the values of the panel', () => {
  const at = (obj) => obj.params.map((p) => p.at).sort((a, b) => a - b);
  assert.deepEqual(at(program), [0, 1, 2, 3, 4, 5, 6, 7, 8, ...Array.from({ length: 22 }, (_, i) => 10 + i)], 'program: 0-31 without the spare byte 9; 32-35 are spare');
  assert.deepEqual(at(wave), Array.from({ length: 12 }, (_, i) => 8 + i), 'wavesample: 8-19 only');
  assert.deepEqual(at(setup), Array.from({ length: 27 }, (_, i) => 1 + i), 'configuration: 1-27; 0 and 28 are not parameters');
  // parameter number -> byte (the Mirage sends the number, a write takes the byte)
  const want = { 29: 0, 31: 1, 32: 2, 33: 3, 34: 4, 35: 5, 36: 6, 37: 7, 38: 8, 27: 10, 28: 11, 40: 12, 44: 16, 45: 17, 49: 21, 50: 22, 54: 26, 55: 27, 59: 31 };
  for (const [num, a] of Object.entries(want)) assert.equal(P(program, +num).at, a, `[${num}]`);
  for (const [num, a] of Object.entries({ 65: 8, 67: 9, 68: 10, 69: 11, 70: 12, 71: 13, 72: 14, 60: 15, 61: 16, 62: 17, 63: 18, 64: 19 })) assert.equal(P(wave, +num).at, a, `[${num}]`);
  for (const [num, a] of Object.entries({ 21: 1, 25: 5, 73: 6, 77: 10, 81: 11, 82: 12, 83: 13, 84: 14, 85: 15, 90: 20, 94: 21, 95: 22, 96: 23, 91: 24, 92: 25, 93: 26, 97: 27 })) assert.equal(P(setup, +num).at, a, `[${num}]`);
  for (const obj of def.objects) for (const p of obj.params) { assert.match(p.label, /^\[\d\d\] /); assert.equal(p.offset, p.at); const d = obj.init(), v = p.get ? p.get(d) : d[p.at]; assert.ok(v >= p.min && v <= p.max, `${p.label}: the start value`); }
  // the panel shows some bytes divided by 2 or 4: the page works in the panel's steps
  const cut = P(program, 36), d = S.initProgram(); d[6] = 73; assert.equal(cut.get(d), 36); cut.set(d, 40); assert.equal(d[6], 80); assert.equal(cut.max, 99);
  assert.deepEqual([P(program, 34).max, P(program, 37).max, P(program, 45).max, P(wave, 70).max, P(setup, 24).max, P(setup, 76).max], [63, 40, 31, 99, 63, 63]);
  assert.equal(S.fix(P(program, 34), 255), 252); assert.equal(S.fix(P(program, 36), 73), 72); assert.equal(S.fix(P(setup, 73), 3), 20); assert.equal(S.fix(P(setup, 22), 40), 34);
  assert.equal(P(wave, 72).options.length, 61); assert.equal(P(wave, 72).options[0][1], '1 (C2)'); assert.equal(P(wave, 60).format(0x3f), '3F (63)');
  for (const num of [83, 91, 92, 97]) assert.equal(P(setup, num).readOnly, true, `[${num}] is shown, not changed`);
});

test('MASOS: what goes into a dump and into the configuration', () => {
  const fresh = S.simulate().state.half[0].slice(), page = S.initProgram(); page[9] = 99; page[33] = 7; page[4] = 255;
  const out = S.withProgram(fresh, 2, page), base = S.PROGRAMS_AT + 2 * S.PROGRAM, may = new Set(S.PROGRAM_PARAMS.map((p) => base + p.at));
  for (let i = 0; i < S.DUMP; i++) if (!may.has(i)) assert.equal(out[i], fresh[i], `byte ${i} is the Mirage's own`);
  assert.equal(out[base + 4], 252, 'inside the range, on a panel step'); assert.equal(out[base + 6], 198);
  // configuration: only the page's changes, and the four bytes that never change from here
  const unit = S.initConfig(); unit[27] = 20; unit[28] = 9; unit[19] = 0x44; unit[13] = 1; unit[24] = 0;
  const base0 = S.initConfig(), mine = S.initConfig(); mine[12] = 5; mine[0] = 3; mine[25] = 1; mine[13] = 1; mine[24] = 0; mine[27] = 77;
  const c = S.safeConfig(unit, mine, base0);
  assert.equal(c[12], 5, 'the change'); assert.equal(c[19], 0x44, 'a value set on the panel since the read stays'); assert.deepEqual([c[0], c[13], c[24], c[25]], [0, 0, 1, 0]);
  assert.deepEqual([c[27], c[28]], [20, 9], 'version and spare: the Mirage\'s own');
});

test('MASOS_BE: found by a write that is read back and put back; pages send single changes', async () => {
  const b = bench(), before = [...b.st.half[0]];
  await setup.fetch(b.api('setup'));
  assert.equal(await T.findSystem(b.g), true); assert.deepEqual([...b.st.half[0]], before, 'the byte is back');
  assert.equal(setup.badge().text, 'MASOS_BE');
  // a program: read, selected on the Mirage with keys, confirmed by its status
  b.data.program = await program.slots.fetch(b.api('program'), 1, 2);
  assert.deepEqual([...b.data.program], progAt(b.st, 1, 2)); assert.deepEqual([b.st.panel, b.st.sel[1]], [1, 2]);
  b.sent.length = 0; b.change(program, 36, 40);
  assert.deepEqual(b.sent.map(hex), ['f0 0f 01 0d 12 06 00 05 f7'], 'one message: the byte of [36], not its number'); assert.equal(progAt(b.st, 1, 2)[6], 80);
  // the user selects upper program 1 on the panel: the next change selects program 3 again first, and waits for the status
  b.panel(K.prog, 1); assert.equal(b.st.sel[1], 0);
  b.sent.length = 0; b.change(program, 37, 10); b.change(program, 37, 11);
  assert.equal(b.sent.length, 0, 'nothing goes before the selection is confirmed'); await b.idle();
  assert.deepEqual(b.sent.map(hex), ['f0 0f 01 01 00 03 7f f7', 'f0 0f 01 0d 12 07 0c 02 f7'], 'select, then the latest value only');
  assert.equal(progAt(b.st, 1, 2)[7], 44); assert.notEqual(progAt(b.st, 1, 0)[7], 44, 'not into the program the panel had');
  // a wavesample selected on the panel also sends a program status with the wavesample number: never taken as a program
  b.panel(K.upper, 3); b.panel(K.lower, 2);
  b.sent.length = 0; b.change(program, 33, 5); await b.idle();
  assert.deepEqual(b.sent.map((m) => m[3]), [1, 1, 0x0d], 'the half first (no key changes it alone), then the program, then the change');
  assert.equal(progAt(b.st, 1, 2)[3], 5); assert.deepEqual([b.st.panel, b.st.sel[1]], [1, 2]);
  // an edit on the panel arrives with the parameter NUMBER: the page puts it at its byte
  const next = program.receive([0xf0, 0x0f, 0x01, 0x0d, 0x12, 36, 0x02, 0x03, 0xf7], b.data.program, b.ctx); assert.equal(next[6], 0x32);
  assert.equal(program.receive([0xf0, 0x0f, 0x01, 0x0d, 0x11, 36, 0x02, 0x03, 0xf7], b.data.program, b.ctx), null, 'another program');
  // Send program: every parameter byte, nothing else
  b.data.program = S.initProgram(); await program.actions[0].run(b.api('program'));
  assert.deepEqual(progAt(b.st, 1, 2).filter((_, i) => i !== 9 && i < 32), [...S.initProgram()].filter((_, i) => i !== 9 && i < 32));
  assert.deepEqual(b.st.broke, []); assert.deepEqual(b.st.never, []); assert.equal(b.st.dumps, 0, 'no dump is written to MASOS_BE');
});

test('MASOS_BE: wavesample settings, Rotate, the configuration', async () => {
  const b = bench(); await T.findSystem(b.g);
  b.data.wave = await wave.slots.fetch(b.api('wave'), 0, 4);
  assert.deepEqual([...b.data.wave], waveAt(b.st, 0, 4));
  b.sent.length = 0; b.change(wave, 72, 30); assert.deepEqual(b.sent.map(hex), ['f0 0f 01 0e 04 0e 0e 01 f7'], 'no selection needed: the message names the wavesample');
  // a checked value: the Mirage moves the loop, the page reads what it kept
  b.change(wave, 61, 0x90); await b.idle();
  assert.deepEqual([...b.data.wave], waveAt(b.st, 0, 4)); assert.equal(b.data.wave[18], 0x90, 'the loop is at the new end');
  // Send wavesample: [60] [61] [62] [63] [64] [65], then the others
  const mine = Uint8Array.from(b.data.wave); mine[15] = 0x82; mine[16] = 0x8f; mine[17] = 0x84; mine[18] = 0x8e; mine[19] = 0x40; mine[8] = 1; mine[11] = 22; b.data.wave = mine;
  b.sent.length = 0; await wave.actions[0].run(b.api('wave'));
  assert.deepEqual(b.sent.filter((m) => m[3] === 0x0e).map((m) => m[5]), [15, 16, 17, 18, 19, 8, 9, 10, 11, 12, 13, 14]);
  assert.deepEqual(waveAt(b.st, 0, 4).slice(8, 20), [...mine.slice(8, 20)]); assert.deepEqual([...b.data.wave], waveAt(b.st, 0, 4), 'the page shows what the Mirage holds');
  // an edit on the panel
  assert.equal(wave.receive([0xf0, 0x0f, 0x01, 0x0e, 0x04, 72, 0x05, 0x00, 0xf7], b.data.wave, b.ctx)[14], 5);
  // Rotate: a question first; then one message
  b.sent.length = 0; await wave.actions[2].run(b.api('wave'));
  assert.deepEqual(b.sent.map(hex), ['f0 0f 01 0c 04 01 f7']); assert.deepEqual(b.st.rotated, [[0, 4, 1]]); assert.equal(b.asked.length, 1); assert.equal(b.asked[0][2], 'Rotate');
  assert.equal(def.gapAfter(M.rotate(0, 4, 1)), 250, 'nothing goes while the Mirage rotates');
  // configuration
  b.data.setup = await setup.fetch(b.api('setup'));
  b.st.config[19] = 0x33; // set on the panel after the read (this stand-in's hand: no message)
  P(setup, 82).set ? 0 : (b.data.setup[12] = 9); b.data.setup[25] = 1; b.data.setup[13] = 1;
  assert.deepEqual(setup.sendParam(), [], 'not live: Send settings');
  await setup.actions[0].run(b.api('setup'));
  assert.equal(b.st.config[12], 9); assert.equal(b.st.config[19], 0x33, 'the panel\'s newer value is not put back'); assert.deepEqual([b.st.config[0], b.st.config[13], b.st.config[24], b.st.config[25], b.st.config[27]], [0, 0, 1, 0, 100]);
  assert.equal(setup.receive([0xf0, 0x0f, 0x01, 0x0d, 0x00, 82, 0x03, 0x00, 0xf7], b.data.setup, b.ctx)[12], 3, 'a configuration edit on the panel');
  assert.deepEqual(b.st.broke, []); assert.deepEqual(b.st.never, []);
});

for (const valueEcho of [false, true]) {
  test(`MASOS 2.0: whole program dumps and panel keys${valueEcho ? ' (VALUE also answers)' : ''}`, async () => {
    const b = bench({ be: false, valueEcho }), before = [[...b.st.half[0]], [...b.st.half[1]]];
    assert.equal(await T.findSystem(b.g), false); assert.equal(b.st.ignored, 1, 'MASOS 2.0 does not take the message'); assert.deepEqual([...b.st.half[0]], before[0]);
    assert.equal(program.badge().text, 'MASOS 2.0');
    b.data.program = await program.slots.fetch(b.api('program'), 0, 1); assert.deepEqual([b.st.panel, b.st.sel[0]], [0, 1]);
    b.sent.length = 0; b.change(program, 36, 12); b.change(program, 27, 3); assert.equal(b.sent.length, 0, 'no single changes');
    // Send program: the dump is read now, only this program's parameter bytes change, then the Mirage is made to work the data in
    b.st.half[0][S.WAVES_AT + 14] = 44; // the top key of wavesample 1 changed on the panel since the read
    await program.actions[0].run(b.api('program'));
    assert.equal(progAt(b.st, 0, 1)[6], 24); assert.equal(progAt(b.st, 0, 1)[10], 3); assert.equal(b.st.dumps, 1);
    assert.deepEqual(b.st.broke, [], 'wavesample blocks and segment lists went back as they came');
    assert.equal(b.st.half[0][S.WAVES_AT + 14], 44); assert.equal(b.st.stale[0], false, 'a panel edit on [72], and its opposite, after the dump');
    for (const n of [0, 2, 3]) assert.deepEqual(progAt(b.st, 0, n), before[0].slice(S.PROGRAMS_AT + S.PROGRAM * n, S.PROGRAMS_AT + S.PROGRAM * (n + 1)), `program ${n + 1} untouched`);
    // wavesample settings: with the keys, each step checked
    b.data.wave = await wave.slots.fetch(b.api('wave'), 1, 6);
    const was = waveAt(b.st, 1, 6), mine = Uint8Array.from(b.data.wave); mine[14] = was[14] - 5; mine[11] = was[11] + 3; mine[12] = was[12] - 6; mine[8] = 1; mine[18] = was[18] - 2; b.data.wave = mine;
    b.sent.length = 0; b.change(wave, 69, mine[11]); assert.equal(b.sent.length, 0);
    await wave.actions[0].run(b.api('wave'));
    assert.deepEqual(waveAt(b.st, 1, 6).slice(8, 20), [...mine.slice(8, 20)]); assert.deepEqual([b.st.panel, b.st.ws[1]], [1, 6]);
    assert.ok(b.sent.every((m) => m[3] === 1 || m[3] === 0x13), 'keys and reads only');
    assert.equal(hex(b.sent.find((m) => m[3] === 1 && m[4] === K.param)), 'f0 0f 01 01 0c 06 03 0d 0f 7f f7', 'PARAM, 6, 3, VALUE, then the arrow');
    // Rotate is never sent here: in MASOS 2.0 its command byte means sample data
    b.sent.length = 0; await wave.actions[2].run(b.api('wave'));
    assert.ok(!b.sent.some((m) => m[3] === 0x0c)); assert.match(b.toasts.at(-1)[0], /^Not sent/); assert.equal(b.asked.length, 0);
    assert.equal(wave.actions[2].available(b.g), false); assert.equal(wave.actions[0].available, undefined);
    assert.deepEqual(b.st.never, []); assert.deepEqual(b.st.broke, []);
  });
}

test('MASOS: no answer: [83] Off and [91] On with the panel keys, then the read again', async () => {
  const b = bench({ echo: true, port: false });
  const c = await setup.fetch(b.api('setup'));
  assert.deepEqual([c[13], c[24]], [0, 1]);
  assert.deepEqual(b.sent.map(hex), ['f0 0f 01 00 f7', 'f0 0f 01 01 0c 08 03 0d 0f 7f f7', 'f0 0f 01 01 0c 09 01 0d 0e 7f f7', 'f0 0f 01 00 f7']);
  // nothing there at all: a plain text, no more keys than those two
  const dead = bench(); dead.sim.handle = () => []; dead.sent.length = 0;
  await assert.rejects(program.fetch(dead.api('program')), /No answer from the Mirage/);
  assert.equal(dead.sent.filter((m) => m[3] === 1).length, 2);
});

test('MASOS: translators, library, texts', async () => {
  const d = S.simulate().state.half[0].slice(S.PROGRAMS_AT, S.PROGRAMS_AT + S.PROGRAM), c = program.toCommon(d);
  assert.deepEqual([...program.fromCommon(c).data], [...d]); assert.equal(c.filter.type, 'lpf');
  const made = program.fromCommon({ model: 1, kind: 'patch', filter: { cutoff: 0.5, resonance: 1, env: { attack: 0.2, decay: 0.5, sustain: 0.7, release: 0.4 } }, amp: { env: { attack: 0, decay: 1, sustain: 1, release: 0.3 } }, effects: {} });
  for (const p of S.PROGRAM_PARAMS) assert.equal(made.data[p.at], S.fix(p, made.data[p.at]), `${p.label} inside its range`);
  assert.ok(made.report.dropped.includes('effects'));
  const w = S.initWave(); assert.deepEqual([...wave.fromCommon(wave.toCommon(w)).data], [...w]); assert.equal(wave.fromCommon({ model: 1, kind: 'patch' }).data, null);
  // library
  const sim = S.simulate(), cfg = sim.handle(M.configRequest())[0], low = sim.handle(M.dumpRequest(0))[0], up = sim.handle(M.dumpRequest(1))[0];
  const items = def.libraryItems([cfg, low, up]);
  assert.equal(items.length, 1 + 13 + 13); assert.equal(items[0].object, 'setup'); assert.equal(items[2].label, 'Lower program 1'); assert.equal(items.at(-1).label, 'Upper wavesample 8 settings');
  assert.deepEqual([...items[16].data], [...sim.state.half[1].slice(S.PROGRAMS_AT + S.PROGRAM, S.PROGRAMS_AT + 2 * S.PROGRAM)]);
  assert.match(def.skipOnSend(low), /Send program/); assert.match(def.skipOnSend(cfg), /Send settings/); assert.equal(def.skipOnSend(M.keys(K.prog, 1)), null);
  assert.deepEqual(def.fullDump.map((s) => s.entry), ['Configuration', 'Lower sound', 'Upper sound']);
  assert.ok(def.fullDump[0].accept(cfg) && def.fullDump[1].accept(low) && !def.fullDump[1].accept(up) && def.fullDump[2].accept(up));
  assert.ok(def.recognise(low) && !def.recognise([0xf0, 0x00, 0x00, 0x23, 0x01, 0x02, 0xf7]) && !def.recognise([0xf0, 0x0f, 0x02, 0x00, 0xf7]));
  assert.ok(def.isRequest(M.dumpRequest(1)) && def.isRequest(M.configRequest()) && !def.isRequest(low));
  assert.equal(def.describe(M.keys(K.param, 9, 1, K.value, K.up)), 'Mirage panel keys: PARAM, 9, 1, VALUE, UP');
  assert.equal(def.describe([0xf0, 0x0f, 0x01, 0x08, 0x12, 0xf7]), 'Mirage status: upper wavesample 3'); assert.equal(def.describe(up), 'Mirage upper programs and wavesample settings');
  assert.deepEqual([def.identity, def.deviceId, def.sds, def.minGap, def.link().gap], [false, false, false, 20, 20]);
  for (const x of def.unitSetup) assert.match(x.need, /[.]$/);
  for (const o of def.objects) { assert.equal(o.slots?.store, undefined); assert.equal(o.sendAll, undefined, 'nothing writes without a read first'); }
  const words = (t) => t.split(/\s+/).length; assert.ok(words(def.coverage) <= 60); assert.match(def.coverage, /Not covered: .*Not checked on hardware/);
});

test('MASOS: nothing that must never go was sent by any test above', () => {
  const OK = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0x0c, 0x0d, 0x0e, 0x0f, 0x14, 0x15]);
  assert.ok(ALL.length > 100, `${ALL.length} messages`);
  for (const m of ALL) {
    assert.deepEqual(m.slice(0, 3), [0xf0, 0x0f, 0x01]); assert.equal(m.at(-1), 0xf7);
    const c = m[3];
    assert.ok([0x00, 0x01, 0x02, 0x03, 0x13, 0x05, 0x15, 0x0c, 0x0d, 0x0e].includes(c), `command ${c.toString(16)}`);
    if (c === 0x01) { const keys = m.slice(4, -2); assert.ok(keys.length >= 1 && keys.length <= 5 && keys.every((k) => OK.has(k)), `keys ${keys}`); assert.equal(m.at(-2), 0x7f); assert.ok(!keys.some((k, i) => k === 0 && keys[i + 1] === 0), 'two PROG codes would change the half'); }
    if (c === 0x02) { const d = S.dataOf(m); assert.deepEqual([d.length, d[0], d[13], d[24], d[25]], [29, 0, 0, 1, 0]); }
    if (c === 0x0e) assert.ok(m[5] >= 8 && m[5] <= 19);
    if (c === 0x0d) assert.ok(S.PROGRAM_PARAMS.some((p) => p.at === m[5]), `program byte ${m[5]}`);
    if (c === 0x0c) assert.equal(m.length, 7, 'Rotate only: never sample data');
  }
});
