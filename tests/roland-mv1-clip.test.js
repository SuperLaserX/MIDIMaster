// Roland MV-1 clips, tracks and system MIDI (js/devices/defs/roland-mv1-clip.js, roland-mv1-system.js), in the simulator and
// against the unit's own dump (re/roland/mv1, not in the repository; skipped without it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-mv1.js';
import { TRACK } from '../js/devices/defs/roland-mv1-system.js';
import { parseDt1, addrToInt, intToAddr, dt1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { patternToSmf, smfToPattern } from '../js/devices/generic/groove/model.js';

const { C, groove, clipBase } = T;
const obj = (k) => def.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, names: {}, data: {} };
/** An api on a simulated unit. filter(message to the unit) -> what it takes instead (null: lost). */
function on(S, { filter = (m) => m, confirm = true } = {}) {
  const log = { sent: [], asked: [], toasts: [] };
  const client = {
    async send(b) { const m = filter(b); log.sent.push(Uint8Array.from(b)); if (m) S.handle(m); },
    async request(b, { collect, complete }) { for (const x of S.handle(b)) { const m = Uint8Array.from(x); collect({ raw: m }, m); } if (!complete()) throw new Error('timeout'); },
  };
  return { log, ctx, client, g: { client, connected: true }, confirm: async (t, q) => { log.asked.push(q); return confirm; }, toast: (t) => log.toasts.push(t), data: () => null };
}
const P = groove.patterns;
/** The unit's rule for signed bytes: a negative one is stored as the maximum. */
const signedMax = new Map([[0x17, 5], [2 * 16384 + 0x0d, 50], [2 * 16384 + 0x0f, 12], [2 * 16384 + 0x10, 15]]);

test('a phrase: notes, long notes, several notes a step, and the steps after the length kept', () => {
  const ev = [{ tick: 17, note: 61, vel: 90, gate: 84 }, { tick: 200, note: 60, vel: 100, gate: 350, held: [[90, 0], [100, 3], [100, 0]] }, { tick: 200, note: 64, vel: 90, gate: 20, sub: 4 }, { tick: 1599, note: 0, vel: 1, gate: 1 }, { tick: 700, note: 127, vel: 127, gate: 100 }];
  const before = C.emptyPhrase(); before.set(C.eventsToPhrase([{ tick: 100, note: 50, vel: 70, gate: 10 }], 16, C.emptyPhrase()).subarray(0, 2048), 40 * 128);
  const d = C.eventsToPhrase(ev, 16, before);
  // as the unit wrote it when STA was set to 17 with LEN 84 (docs 4.3): this step's end 100, the rest in the next step
  assert.deepEqual([d[0x40] * 16 + d[0x41], d[0x60], d[128 + 0x10] * 16 + d[128 + 0x11], d[128 + 0x60], d[128 + 0x30]], [17, 100, 61, 1, 90]);
  const back = C.phraseEvents(d, 16, 'x').map(({ slot, part, ...e }) => e);
  assert.deepEqual(back, [...ev].sort((a, b) => a.tick - b.tick || a.note - b.note));
  assert.deepEqual(C.phraseEvents(d, 128, 'x').at(-1).tick, 41 * 100, 'steps after the length are untouched');
});

test('a phrase that does not fit says what was changed', () => {
  const report = [];
  const many = Array.from({ length: 18 }, (_, i) => ({ tick: 0, note: 40 + i, vel: 100, gate: 50 }));
  const d = C.eventsToPhrase([...many, { tick: 1500, note: 60, vel: 100, gate: 400 }, { tick: 300, note: 70, vel: 100, gate: 500 }, { tick: 600, note: 70, vel: 100, gate: 50 }], 16, C.emptyPhrase(), report);
  assert.equal(report.length, 3);
  assert.match(report[0], /^2 notes left out: a step holds 16/);
  assert.match(report.join(' '), /1 notes shortened: a note ends where the same note starts again.*1 notes shortened to the clip's end/);
  assert.deepEqual(C.phraseEvents(d, 16, 'x').filter((e) => e.note === 70).map((e) => [e.tick, e.gate]), [[300, 299], [600, 50]]);
});

test('clip page: Get, edit, Send writes only the changed steps and the length, and reads them back', async () => {
  const S = def.simulate(); const api = on(S);
  const p = await P.read(api, 4, 0);
  assert.equal(p.parts[0].kind, 'melodic'); assert.equal(p.parts[0].label, 'BASS'); assert.equal(p.ppq, 400); assert.equal(p.length, 1600);
  assert.deepEqual(p.events.map((e) => [e.tick, e.note, e.gate]), [[0, 36, 80], [300, 36, 80], [600, 39, 80], [800, 36, 250], [1100, 43, 80], [1400, 41, 80]]);
  assert.deepEqual(await P.write(api, 4, 0, p), []);
  assert.equal(api.log.sent.length, 0, 'nothing changed: nothing sent');
  const q = { ...p, length: 3200, events: [...p.events, { part: 't5', tick: 3050, note: 48, vel: 100, gate: 50 }] };
  await P.write(api, 4, 0, q);
  assert.equal(api.log.sent.length, 2); assert.equal(api.log.asked.length, 0);
  const again = await P.read(api, 4, 0);
  assert.equal(again.length, 3200); assert.equal(again.events.at(-1).tick, 3050);
  await P.write(api, 4, 0, { ...q, events: [] });
  assert.equal((await P.read(api, 4, 0)).events.length, 0);
});

test('clip page: a clip that holds other notes is replaced only after a question; a lost step is noticed', async () => {
  const S = def.simulate();
  const no = on(S, { confirm: false });
  await assert.rejects(P.write(no, 4, 0, P.empty(4, 0)), /Nothing was sent/);
  assert.equal(no.log.sent.length, 0); assert.match(no.log.asked[0], /BASS clip 01 already has notes/);
  const p = await P.read(no, 4, 0);
  S.handle(C.stepMessage(T.MODEL, 0x10, clipBase(4, 0), C.eventsToPhrase([{ tick: 100, note: 1, vel: 1, gate: 1 }], 16, C.emptyPhrase()), 1));
  await assert.rejects(P.write(no, 4, 0, p), /Nothing was sent/);
  assert.match(no.log.asked[1], /was changed on the MV-1 since it was read/);
  let n = 0;
  const lossy = on(S, { filter: (m) => (++n === 2 ? null : m) });
  await assert.rejects(P.write(lossy, 1, 1, { ...P.empty(1, 1), events: [0, 1, 2].map((s) => ({ part: 't2', tick: s * 100, note: 60, vel: 100, gate: 50 })) }), /did not take step 2 as sent/);
});

test('clip settings: negative values are left out of a write and named; everything else is checked', async () => {
  const S = def.simulate(); const o = obj('utility');
  const d = o.init();
  for (const [k, v] of [['shuffle', -20], ['transpose', -3], ['pad_octave', -1]]) { const p = C.SETTINGS.byKey.get(k); d[p.offset] = v & 127; assert.equal(readParam(d, { ...p, signed: false }) > 63, true); }
  assert.deepEqual(C.unsendable(d).map((x) => [x.label, x.value]), [['Pad Octave', -1], ['Shuffle', -20], ['Transpose', -3], [null, -2]]);
  const base = clipBase(2, 4);
  for (const m of C.settingsMessages(T.MODEL, 0x10, base, d)) {
    const p = parseDt1(m, T.MODEL); const a = addrToInt(p.addr) - base;
    for (const s of signedMax.keys()) assert.ok(s < a || s >= a + p.data.length, `byte ${s.toString(16)} is not sent`);
  }
  o.target.set('2:4');
  const api = on(S);
  await o.actions[0].run({ ...api, data: d });
  assert.match(api.log.asked[0], /takes no negative values over MIDI: set Pad Octave -1, Shuffle -20, Transpose -3 on the MV-1/);
  assert.match(api.log.toasts[0], /Still to set on the MV-1: Pad Octave -1, Shuffle -20, Transpose -3/);
  let n = 0;
  writeParam(d, C.SETTINGS.byKey.get('cutoff'), 20);
  await assert.rejects(o.actions[0].run({ ...on(S, { filter: (m) => (parseDt1(m, T.MODEL).data.length > 100 && !n++ ? null : m) }), data: d }), /holds other values for: .*Cutoff/);
  o.target.set('3:0');
  await assert.rejects(o.actions[0].run({ ...on(S), data: d }), /another track type/);
  o.target.set('0:0');
});

test('clip settings: a negative value is shown, and cannot be chosen', () => {
  const p = C.SETTINGS.byKey.get('transpose'); const d = obj('utility').init();
  assert.equal(p.options.length, 13); assert.equal(p.options[0][0], 0);
  d[p.offset] = 125;
  assert.equal(readParam(d, p), -3);
  assert.deepEqual(p.dynamic(d).options[0], [-3, '-3 (set on the MV-1)']);
});

test('tracks: channels from the system area, level, pan and EQ from the project, on one page', async () => {
  const S = def.simulate(); const o = obj('global'); const api = on(S);
  const d = await o.fetch(api);
  assert.deepEqual(d, o.init());
  const send = (key, v) => { const p = o.params.find((x) => x.key === key); writeParam(d, p, v); const m = o.sendParam(p, v, d, ctx); assert.equal(m.length, 1); S.handle(m[0]); return Array.from(parseDt1(m[0], T.MODEL).addr); };
  assert.deepEqual(send('t4_channel', 9), [0, 0, 0, 0x0e]);
  assert.deepEqual(send('t8_level', 5), [0x10, 0, 0x0f, 0x35]);
  assert.deepEqual(send('t1_pan', -100), [0x10, 0, 0x08, 0x36]);
  const pan = o.params.find((x) => x.key === 't1_pan');
  assert.deepEqual([...d.subarray(8 + 0x36, 8 + 0x38)], [9, 12], 'as the unit took -100');
  assert.equal(readParam(d, pan), -100);
  assert.deepEqual(send('t2_mute', 0), [0x10, 0, 0x09, 0x0d]);
  assert.deepEqual(send('t2_tx_note', 1), [0x10, 0, 0x09, 0x32]);
  const pad = (t) => o.params.find((x) => x.key === `t${t}_pad4`);
  assert.equal(pad(4).dynamic(d).hidden, false); assert.equal(pad(2).dynamic(d).hidden, true); assert.match(pad(4).label, /46/);
  assert.deepEqual(send('eq3_mid_gain', 3), [0x10, 0, 0x12, 2]);
  assert.deepEqual(await o.fetch(api), d);
  for (let i = 0; i < 8; i++) for (const c of o.multi.columns) for (const l of c.params) assert.ok(o.params.some((p) => p.section === o.multi.section(i) && p.label === l));
});

test('scale tune: a tuning in a key sets the twelve notes as the unit does; changing one makes it CUSTOM', () => {
  // read back from the unit (re/roland/mv1/live/night/n21.log)
  assert.deepEqual(C.scaleTunes(2, 0), [16, -14, 20, 31, 2, 14, -16, 18, -12, 0, 33, 4]);
  for (const [t, k, v] of [[2, 1, [80, 92, 62, 96, 107, 78, 90, 60, 94, 64, 76, 109]], [3, 6, [80, 51, 62, 33, 66, 37, 49, 82, 53, 64, 35, 47]], [4, 11, [82, 72, 62, 76, 66, 80, 70, 84, 74, 64, 78, 68]],
    [5, 5, [74, 69, 67, 73, 66, 77, 67, 70, 71, 64, 75, 67]], [6, 8, [75, 92, 68, 85, 61, 78, 95, 71, 88, 64, 81, 99]], [7, 9, [58, 54, 62, 52, 60, 56, 52, 60, 56, 64, 54, 56]]]) assert.deepEqual(C.scaleTunes(t, k).map((x) => x + 64), v, `${t} ${k}`);
  const p = (k) => C.SETTINGS.byKey.get(k); const d = C.initSettings(0, 1);
  const set = (k, v) => { writeParam(d, p(k), v); p(k).after(d); };
  set('tune_type', 8); assert.equal(readParam(d, p('tune_1')), 45);
  set('tune_key', 2); assert.equal(readParam(d, p('tune_3')), 45);
  set('tune_0', 5); assert.deepEqual([readParam(d, p('tune_type')), readParam(d, p('tune_key'))], [0, 0]);
  set('tune_key', 7); assert.equal(readParam(d, p('tune_0')), 5, 'a custom tuning does not turn with the key');
});

test('knobs: the targets by the unit\'s numbers; an assignment without a name is shown, not lost', () => {
  const p = C.SETTINGS.params.find((x) => x.key === 'ctrl1');
  const name = (id) => p.options.find(([v]) => v === id)?.[1];
  assert.deepEqual([0x2001, 0x2002, 0x2009, 0x200a, 0x200e, 0x2014, 0x2015, 0x201a, 0x201b, 0x201d, 0x20a1, 0x20a4, 0x20a5, 0x20a6].map(name),
    ['Level', 'Pan', 'Porta Time', 'Cutoff', 'Release', 'Delay Send', 'Reverb Send', 'Velo Curve', 'Tuning', 'Tune C', 'SYS-Ctrl1', 'SYS-Ctrl4', 'Pitch Bend', 'Mix Level']);
  const d = C.initSettings(0, 1);
  assert.equal(name(readParam(d, p)), 'Cutoff');
  d[p.offset + 3] = 0; d[p.offset + 2] = 0; assert.match(p.dynamic(d).options[0][1], /8192/);
});

test('motion: read with the clip, drawn, and only the changed steps written', async () => {
  const S = def.simulate(); const api = on(S);
  const p = await P.read(api, 5, 0);
  const lanes = groove.motion.controls(p, p.parts[0]);
  assert.deepEqual(lanes.map((l) => [l.key, l.label, l.cc]), [['lane1', 'CTRL 1: Cutoff', 80], ['lane2', 'CTRL 2: SYS-Ctrl1', 81], ['lane3', 'CTRL 3: Reverb Send', 82], ['lane4', 'CTRL 4: Delay Send', 83], ['bend', 'Pitch Bend', undefined]]);
  assert.equal(p.events.filter((e) => e.ctl === 'lane1').length, 16);
  assert.deepEqual(await P.write(api, 5, 0, p), []); assert.equal(api.log.sent.length, 0);
  const add = [{ part: 't6', tick: 213, ctl: 'lane3', value: 99 }, { part: 't6', tick: 288, ctl: 'bend', value: -8192 }, { part: 't6', tick: 300, ctl: 'bend', value: 8191 }];
  await P.write(api, 5, 0, { ...p, events: [...p.events, ...add] });
  assert.deepEqual(api.log.sent.map((m) => { const x = parseDt1(m, T.MODEL); return [addrToInt(x.addr) - clipBase(5, 0), x.data.length]; }), [[4 * 16384 + 256, 128], [5 * 16384 + 256, 32], [5 * 16384 + 384, 32]]);
  const again = await P.read(api, 5, 0);
  assert.deepEqual(again.events.filter((e) => e.ctl === 'bend' || e.ctl === 'lane3'), add);
  assert.equal(api.log.asked.length, 0);
});

test('motion: a clip with motion is replaced after a question; a step lost on the way is noticed; Motion OFF is said', async () => {
  const S = def.simulate(); const no = on(S, { confirm: false });
  await assert.rejects(P.write(no, 5, 0, P.empty(5, 0)), /Nothing was sent/);
  const e = { ...P.empty(6, 3), events: [{ part: 't7', tick: 0, ctl: 'lane2', value: 5 }] };
  await assert.rejects(P.write(on(S, { filter: () => null }), 6, 3, e), /did not take the motion/);
  S.handle(dt1(T.MODEL, 0x10, intToAddr(clipBase(6, 3) + 2 * 16384 + 0x12), [0]));
  assert.match((await P.write(on(S), 6, 3, e)).join(' '), /Motion is OFF/);
  for (const n of [1, 16, 64, 65, 128]) { const L = C.motionLayout(n); assert.equal(L.blocks.length, 2 * n); assert.equal((await T.Z.read(on(S).client, 0x10, L, clipBase(6, 3))).length, L.size); }
});

test('recording: controllers and bend go to the lanes of the clip, others are left out', async () => {
  const part = (await P.read(on(def.simulate()), 5, 0)).parts[0]; const f = groove.record.live.ctl;
  assert.deepEqual(f(part, [0xb5, 80, 7]), { ctl: 'lane1', value: 7 }); assert.deepEqual(f(part, [0xe5, 0, 64]), { ctl: 'bend', value: 0 });
  assert.equal(f(part, [0xb5, 7, 7]), null); assert.equal(f(part, [0xd5, 7]), null);
});

const LOOP_KEYS = ['level', 'pan', 'delay_send', 'reverb_send', 'chrom', 'fine', 'shift', 'stretch', 'window', 'reverse', 'steps', 'start', 'end'];
test('looper: read only from a looper clip, each value goes to its own address, name and sample are never sent', async () => {
  const S = def.simulate(); const o = obj('master'); const api = on(S);
  const p = (k) => o.params.find((x) => x.key === k);
  o.target.set('6:0');
  await assert.rejects(o.fetch(api), /not a looper clip/);
  assert.equal(o.sendParam(p('level'), 5, o.init(), ctx), null, 'nothing goes to a clip that is not a looper clip');
  assert.match(o.note(), /Press Get first/);
  o.target.set('6:15');
  const d = await o.fetch(api);
  assert.deepEqual([1, 2, 3, 4].map((n) => p(`ctrl${n}`).format(readParam(d, p(`ctrl${n}`)))), ['Pitch Fine', 'Reverse', 'Reverb Send', 'Delay Send'], 'the names the user read on the unit');
  assert.equal(p('ctrl1').readOnly, true);
  assert.equal(o.name(d), 'Demo loop'); assert.equal(readParam(d, p('tempo')), 8333); assert.equal(readParam(d, p('steps')), 16);
  const clip = clipBase(6, 15) + 16384, loop = (0x40 * 128 + 6 * 17 + 15) * 16384;
  const want = { level: clip, pan: clip + 1, delay_send: clip + 0x14, reverb_send: clip + 0x15, chrom: loop + 0x12, fine: loop + 0x13, shift: loop + 0x33, stretch: loop + 0x11, window: loop + 0x3a, reverse: loop + 0x15, steps: loop + 0x31, start: loop + 0x1e, end: loop + 0x26, mfx_type: loop + 128 };
  const val = { level: 103, pan: 5, delay_send: 4, reverb_send: 5, chrom: 5, fine: -100, shift: 400, stretch: 0, window: 4, reverse: 1, steps: 128, start: 70000, end: -8, mfx_type: 77 };
  for (const k of [...LOOP_KEYS, 'mfx_type']) {
    writeParam(d, p(k), val[k]); assert.equal(readParam(d, p(k)), val[k], k);
    const m = o.sendParam(p(k), val[k], d, ctx); assert.equal(m.length, 1); assert.equal(addrToInt(parseDt1(m[0], T.MODEL).addr), want[k], k); S.handle(m[0]);
  }
  assert.deepEqual(await o.fetch(api), d);
  assert.deepEqual(Array.from(d.subarray(0x26, 0x2e)), [15, 15, 15, 15, 15, 15, 15, 8]);
  for (const x of o.params.filter((y) => y.offset < 60 && (y.offset <= 0x10 || y.key === 'tempo'))) assert.ok(x.readOnly, x.key);
  await assert.rejects(P.read(api, 6, 15), /Looper page/);
  o.target.set('5:0');
});

const LOOPLOG = new URL('../re/roland/mv1/live/looper/states.jsonl', import.meta.url);
test('looper: the user\'s changes on the unit, one after the other, are read as the values set', { skip: !fs.existsSync(LOOPLOG) }, () => {
  const o = obj('master'); const all = fs.readFileSync(LOOPLOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x[1] === 'looper clip 1').map((x) => { const d = o.init(); d.set(x[3]); return d; });
  const say = []; const keys = LOOP_KEYS.slice(4);
  for (let i = 1; i < all.length; i++) for (const k of keys) { const p = o.params.find((x) => x.key === k); const a = readParam(all[i - 1], p), b = readParam(all[i], p); if (a !== b) say.push(`${k} ${a} ${b}`); }
  assert.deepEqual(say, ['chrom 0 5', 'fine 0 3', 'shift 100 103', 'stretch 2 1', 'window 0 2', 'reverse 0 1', 'start 0 4', 'end 0 -8', 'steps 16 19', 'steps 19 17']);
  assert.equal(o.name(all[0]), 'Pure 808');
});

test('a clip as a MIDI file and back', async () => {
  const p = await P.read(on(def.simulate()), 4, 0);
  const { bytes } = patternToSmf(p);
  const { pattern } = smfToPattern(bytes, { ...p, events: [] }, { limits: P.limits });
  assert.deepEqual(pattern.events.map((e) => [e.tick, e.note, e.vel, e.gate]), p.events.map((e) => [e.tick, e.note, e.vel, e.gate]));
});

test('a phrase as the unit plays it: SUB starts a note again, MTE does not, a second note of one pitch in a step is left out', () => {
  const report = [];
  const d = C.eventsToPhrase([{ tick: 0, note: 60, vel: 9, gate: 100 }, { tick: 100, note: 60, vel: 9, gate: 50, sub: 1 }, { tick: 400, note: 60, vel: 9, gate: 100 }, { tick: 500, note: 60, vel: 9, gate: 50, prob: 100 }, { tick: 800, note: 60, vel: 1, gate: 20 }, { tick: 850, note: 60, vel: 2, gate: 20 }], 16, C.emptyPhrase(), report);
  assert.deepEqual([0, 1, 4, 5].map((s) => d[s * 128 + 0x60]), [100, 50, 99, 50]);
  assert.deepEqual(C.phraseEvents(d, 16, 'x').map((e) => [e.tick, e.gate, e.prob ?? 0]), [[0, 100, 0], [100, 50, 0], [400, 99, 0], [500, 50, 100], [800, 20, 0]]);
  assert.match(report.join(' '), /1 notes left out: a step plays the same note once/);
});

const song = groove.songs;
test('song: only changed positions are sent; adding one is asked first; it cannot get shorter, nor a key go below 0', async () => {
  const S = def.simulate(); const api = on(S);
  const s = await song.read(api, 0);
  assert.deepEqual(s.steps.map((x) => [x.pattern, x.key]), [[0, 0], [1, 0], [0, 0], [2, 0]]);
  assert.equal(s.tempo, 70);
  await song.write(api, 0, s); assert.equal(api.log.sent.length, 0);
  const at = (i, patch) => ({ ...s, steps: s.steps.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  await song.write(api, 0, at(2, { key: 5 }));
  assert.equal(api.log.sent.length, 1); assert.equal(api.log.asked.length, 0);
  assert.deepEqual(Array.from(parseDt1(api.log.sent[0], T.MODEL).addr), [0x70, 0, 0x13, 0]);
  const more = { ...s, steps: [...s.steps, { pattern: 3, key: 0 }, { pattern: 4, key: 0 }] };
  const no = on(S, { confirm: false });
  await assert.rejects(song.write(no, 0, more), /Nothing was sent/); assert.equal(no.log.sent.length, 0);
  assert.match(no.log.asked[0], /positions 5 to 6, now empty on the MV-1\. They cannot be emptied again from here/);
  await song.write(api, 0, more);
  assert.equal((await song.read(api, 0)).steps.length, 6);
  const n = api.log.sent.length;
  await assert.rejects(song.write(api, 0, s), /cannot empty a position over MIDI/);
  await assert.rejects(song.write(api, 0, { ...more, steps: more.steps.map((x) => ({ ...x, key: -1 })) }), /below 0 can only be set on the MV-1/);
  assert.equal(api.log.sent.length, n);
  for (const m of api.log.sent) assert.ok(parseDt1(m, T.MODEL).data.every((b) => b < 64), 'no negative value is sent');
});

test('a section as one pattern: its clips repeated over its measures, a song step\'s key moves the tones and not the drums', async () => {
  const api = on(def.simulate());
  const p = await song.pattern(api, 0);
  assert.equal(p.length, 8 * 1600); assert.equal(p.parts.length, 7);
  assert.equal(p.events.filter((e) => e.part === 't5').length, 6 * 8);
  const q = song.stepPattern({ key: 2 }, p);
  const notes = (x, k) => x.events.filter((e) => e.part === k).slice(0, 3).map((e) => e.note);
  assert.deepEqual(notes(q, 't5'), notes(p, 't5').map((n) => n + 2)); assert.deepEqual(notes(q, 't4'), notes(p, 't4'));
});

test('clip settings: Init is an unused clip of the unit: in tune, pitch bend in the middle, its knobs assigned', () => {
  const o = obj('utility'); o.target.set('4:2');
  const d = o.init(); const part = C.SETTINGS.blocks[1].off;
  assert.deepEqual([...d.subarray(part + 0x1b, part + 0x29)], [1, 0, ...Array(12).fill(64)]);
  const p = C.SETTINGS.byKey.get('pitch_bend');
  assert.equal(readParam(d, p), 0); assert.deepEqual([...d.subarray(part + 0x20d, part + 0x211)], [2, 0, 0, 0]);
  writeParam(d, p, -8192); assert.deepEqual([...d.subarray(part + 0x20d, part + 0x211)], [0, 0, 0, 0]);
  writeParam(d, p, 8191); assert.deepEqual([...d.subarray(part + 0x20d, part + 0x211)], [3, 15, 15, 15]);
  assert.deepEqual([...d.subarray(part + 0x29, part + 0x2d)], [2, 0, 10, 1]);
});

const NEW = new URL('../re/roland/mv1/live/project_backup_1931.txt', import.meta.url);
test('a new project of the unit: every clip not touched since equals Init, byte for byte (BASS: but Pad Octave)', { skip: !fs.existsSync(NEW) }, () => {
  const A = new Map(); for (const l of fs.readFileSync(NEW, 'utf8').trim().split('\n')) { const [a, h] = l.trim().split(' '); Buffer.from(h, 'hex').forEach((v, i) => A.set(Number(a) + i, v)); }
  const touched = new Set(['0:0', '0:1', '0:2', '7:16']); // the user's panel steps and the write tests (docs 1); the 17th areas: only the note last played may differ
  let n = 0;
  for (let t = 0; t < 8; t++) for (let i = 0; i < 17; i++) {
    if (touched.has(`${t}:${i}`)) continue;
    const d = C.initSettings(t === 7 ? 0x7f : t === 3 ? 1 : 0, t); const bad = [];
    for (const b of C.SETTINGS.blocks) for (let k = 0; k < b.size; k++) if (!(i === 16 && b.key === 'part' && k >= 0x212) && A.get(clipBase(t, 0) + i * (clipBase(0, 1) - clipBase(0, 0)) + b.addr + k) !== d[b.off + k]) bad.push(b.off + k);
    assert.deepEqual(bad, t === 4 && i < 16 ? [0x17] : [], `track ${t + 1} clip ${i + 1}`); n++;
  }
  assert.equal(n, 132);
  for (let t = 0; t < 8; t++) assert.deepEqual([...TRACK.init(t)], Array.from({ length: 60 }, (_, k) => A.get(0x10 * 2097152 + (8 + t) * 128 + k)), `track ${t + 1}`);
});

test('Tracks: BPM Sync is byte 1Dh of the track, shown for a looper track only', () => {
  const o = obj('global'); const d = o.init(); const p = o.params.find((x) => x.key === 't6_bpm_sync');
  assert.equal(p.dynamic(d).hidden, true);
  d[p.offset - 0x1d + 3] = 2;
  assert.equal(p.dynamic(d).hidden, false);
  d[p.offset] = 0;
  const m = Array.from([o.sendParam(p, 0, d, { deviceId: 0x10 })].flat()[0]);
  assert.deepEqual(m.slice(8, 13), [0x10, 0, 0x0d, 0x1d, 0]);
});

const DIR = new URL('../re/roland/mv1/live/backup_2026-12-22/', import.meta.url);
const read = (f) => { const b = fs.readFileSync(new URL(f, DIR)); const out = []; for (let i = 0; i < b.length;) { const e = b.indexOf(0xf7, i); out.push(Uint8Array.from(b.subarray(i, e + 1))); i = e + 1; } return out; };
test('the unit\'s own clips: every phrase comes back byte for byte, every setting shown is in its range', { skip: !fs.existsSync(DIR) }, () => {
  const by = new Map();
  for (const m of [...read('clips.syx'), ...read('clips2.syx')]) { const a = addrToInt(parseDt1(m, T.MODEL).addr); const n = Math.floor((a - clipBase(0, 0)) / (clipBase(0, 1) - clipBase(0, 0))); if (!by.has(n)) by.set(n, []); by.get(n).push(m); }
  assert.equal(by.size, 136);
  let notes = 0;
  for (const [n, msgs] of by) {
    const base = clipBase(0, 0) + n * (clipBase(0, 1) - clipBase(0, 0));
    const s = new Uint8Array(C.SETTINGS.size).fill(0xff); const f = new Uint8Array(C.PHRASE.size).fill(0xff);
    for (const m of msgs) { T.Z.place(C.SETTINGS, base, m, s); T.Z.place(C.PHRASE, base, m, f); }
    assert.ok(!s.includes(0xff) && !f.includes(0xff));
    const p = C.toPattern(s, f, { key: 'x' });
    notes += p.events.length;
    assert.deepEqual(C.changedSteps(C.eventsToPhrase(p.events, C.stepLength(s), f), f), [], `clip ${n}`);
    for (const q0 of C.SETTINGS.params) { const q = { ...q0, ...(q0.dynamic ? q0.dynamic(s) : {}) }; const v = readParam(s, q); const r = paramRange(q); assert.ok(q.options ? q.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `clip ${n} ${q.key} = ${v}`); }
  }
  assert.ok(notes > 0);
  const o = obj('system');
  let d = o.init(); for (const m of read('system.syx')) d = o.receive(m, d) || d;
  assert.deepEqual(d, o.init());
});
