// Roland MC-303, queue row 56f (Sync Mode REMOTE, the editor's Play, the Song page): the mode read back instead of a
// fixed wait, Stop waiting for a Play still preparing (the switch back never overtakes the switch in), the put-back
// waiting for the unit to answer again, reads that got no reply never emptying a song or pattern, the factory demo songs,
// a declined data ROM asked once. Simulator, fake clients and the fake DOM; synthetic data only (the checks against the
// OS and a backup skip when re/ does not have them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import * as SQ from '../js/devices/defs/roland-mc303-seq.js';
import * as MEM from '../js/devices/defs/roland-mc303-memory.js';
import * as PV from '../js/devices/defs/roland-mc303-preview.js';
import { mc303Simulator } from '../js/devices/defs/roland-mc303-sim.js';
import { dt1 } from '../js/core/midi/roland.js';
import { encodeEvents } from '../js/devices/defs/roland-mc303-pattern.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const isMode = (m, v) => m[0] === 0xf0 && m[7] === 0x40 && m[8] === 0 && m[9] === 0x7f && m[10] === v;
const isModeRead = (m) => m[0] === 0xf0 && m[5] === 0x11 && m[7] === 0x40 && m[8] === 1 && m[9] === 0;

/** A client over the simulator, as the editor's (request with collect / complete; pending: queued reads). */
function simClient(sim, { silent = () => false } = {}) {
  const sent = [];
  return {
    sent, pending: 0,
    async request(bytes, opts) {
      sent.push(Array.from(bytes));
      const replies = silent(bytes) ? [] : sim.handle(Uint8Array.from(bytes)) || [];
      for (const r of replies) opts.collect?.(null, Uint8Array.from(r));
      if (!replies.length) throw new Error(`No reply from the MC-303 within ${opts.timeout ?? 2500} ms`);
      return {};
    },
    async send(bytes) { sent.push(Array.from(bytes)); sim.handle(Uint8Array.from(bytes)); },
    sendNow(bytes) { sent.push(Array.from(bytes)); sim.handle(Uint8Array.from(bytes)); },
    sendAt(bytes) { sent.push(Array.from(bytes)); sim.handle(Uint8Array.from(bytes)); },
  };
}
function fakeLibrary() {
  const rows = new Map();
  let id = 0;
  return {
    rows,
    async list(device) { return [...rows.values()].filter((e) => e.device === device).map((e) => ({ ...e })); },
    async put(e) { const row = { created: Date.now(), kind: 'sysex', notes: '', ...e, bytes: Uint8Array.from(e.bytes), id: ++id }; rows.set(row.id, row); return row.id; },
    async update(i, patch) { Object.assign(rows.get(i), patch); },
    async remove(i) { rows.delete(i); },
  };
}
function connect(sim, opts = {}) {
  const client = simClient(sim, opts);
  const g = {
    client, objectData: {}, loadedKeys: new Set(), demo: false, connected: true,
    host: { library: fakeLibrary() }, entry: { id: 'roland-mc303', model: 'MC-303' }, ctx: { deviceId: 0x10 },
    setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); },
    emit: () => {}, error: (err) => { throw err; },
  };
  const api = { g, ctx: { deviceId: 0x10 }, send: (m) => client.sendNow(m), setBusy: () => {}, toast: () => {} };
  return { api, g, client };
}
const PATTERN = () => T.userPattern(SQ.patternSetupsInit(), encodeEvents([{ part: 'R', tick: 0, note: 36, vel: 100, gate: 12 }], 384), 0);

test('the mode is read back: "GS" in Sound Module mode, "MC" in Normal mode (the simulator as the unit)', async () => {
  const sim = mc303Simulator();
  const { client } = connect(sim);
  assert.equal(await PV.readMode(client, 0x10), 'MC');
  await client.send(dt1([0, 3], 0x10, PV.MODE_SET, [0]));
  assert.equal(await PV.readMode(client, 0x10), 'GS');
  await client.send(dt1([0, 3], 0x10, PV.MODE_SET, [0x7f]));
  assert.equal(await PV.readMode(client, 0x10), 'MC');
  assert.deepEqual(PV.modeRequest(0x10).slice(5, 13), [0x11, 0, 0x40, 1, 0, 0, 0, 0, 0x10].slice(0, 8));
  assert.equal(PV.modeOf(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 1, 0], [...'GS Sound Source '].map((c) => c.charCodeAt(0))))), 'GS');
  assert.equal(PV.modeOf(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 1, 0x10], [1, 2]))), null, 'another address is not the mode');
});

test('Play: the queued reads first, MODE SET 00, the mode read until GS, then at once the setup (no fixed wait)', async () => {
  const sim = mc303Simulator();
  const { api, client } = connect(sim);
  let waited = 0;
  client.pending = 2; // two reads still queued: Play waits for them
  const wait = async (ms) => { waited += ms; if (client.pending) client.pending--; };
  const pv = PV.mc303Preview({ wait, now: () => 0 });
  assert.equal(await pv.prepare(api, PATTERN()), true);
  const s = client.sent;
  const mode = s.findIndex((m) => isMode(m, 0));
  const read = s.findIndex(isModeRead);
  const setup = s.findIndex((m) => m[0] === 0xc9);
  assert.ok(mode >= 0 && read > mode && setup > read, 'MODE SET 00, then the mode read, then part R\'s setup');
  assert.ok(waited < 1200, `no 1.2 s wait (waited ${waited} ms: the queue, the setup's own time)`);
  assert.equal(pv.stats.enter, 0);
  // stopped before the switch: nothing is sent, nothing to put back
  const quiet = connect(mc303Simulator());
  assert.equal(await PV.mc303Preview({ wait: async () => {}, now: () => 0 }).prepare(quiet.api, PATTERN(), { current: () => false }), false);
  assert.equal(quiet.client.sent.length, 0);
  // no answer in Sound Module mode: a clear error (Stop then puts it back)
  const deaf = connect(mc303Simulator(), { silent: (b) => isModeRead(Array.from(b)) });
  let t = 0;
  await assert.rejects(PV.mc303Preview({ wait: async (ms) => { t += ms; }, now: () => t }).prepare(deaf.api, PATTERN()), /did not answer in its Sound Module mode/);
  // without an input port: the old fixed wait
  const noIn = connect(mc303Simulator());
  noIn.client.canHear = false;
  const waits = [];
  await PV.mc303Preview({ wait: async (ms) => { waits.push(ms); }, now: () => 0 }).prepare(noIn.api, PATTERN());
  assert.ok(waits.includes(1200));
  assert.ok(!noIn.client.sent.some(isModeRead));
});

test('Stop: the queued reads first, MODE SET 7F, the mode read from 1 s, the parts once the unit answers again', async () => {
  const sim = mc303Simulator();
  const { api, client, g } = connect(sim);
  let clock = 1000;
  const sent = [];
  // the unit answers the mode read 1.65 s after MODE SET 7F (as on the unit in REMOTE)
  let modeAt = null;
  const io = {
    send: (m, at) => { const a = Array.from(m); sent.push({ m: a, at: at ?? clock }); if (isMode(a, 0x7f)) modeAt = at ?? clock; sim.handle(Uint8Array.from(a)); },
    wait: async (ms) => { clock += ms; if (client.pending) client.pending--; },
    until: async (at) => { clock = Math.max(clock, at); },
    waitFor: async (match, ms) => { const due = modeAt + 1650; if (clock + ms < due) { clock += ms; return null; } clock = Math.max(clock, due); const r = sim.handle(Uint8Array.from(PV.modeRequest(0x10)))[0]; return match(Uint8Array.from(r)) ? Uint8Array.from(r) : null; },
    progress: () => {},
  };
  client.pending = 1;
  const parts = [Uint8Array.from(dt1([0, 3], 0x10, [0, 0x48, 1, 0x10], [0, 0]))];
  const pv = PV.mc303Preview({ back: () => ({ parts }), now: () => clock });
  await pv.putBack(api)(io);
  const i7f = sent.findIndex((x) => isMode(x.m, 0x7f));
  assert.ok(i7f > 0 && client.pending === 0, 'the queued read went first');
  const reads = sent.filter((x) => isModeRead(x.m));
  assert.ok(reads.length >= 1 && reads[0].at >= modeAt + 1000, 'the mode is read from 1 s after the switch');
  const part = sent.find((x) => x.m[7] === 0x48);
  assert.ok(part.at >= modeAt + 1650, `the parts once the unit answers (${part.at - modeAt} ms after MODE SET 7F)`);
  assert.ok(Math.abs(pv.stats.back - 1650) < 10, `measured ${pv.stats.back} ms`);
  assert.equal(await PV.readMode(g.client, 0x10), 'MC');
  // the unit never answers: the parts at the measured 1.2 s
  const sent2 = [];
  clock = 0;
  const io2 = { ...io, send: (m, at) => sent2.push({ m: Array.from(m), at: at ?? clock }), waitFor: async (_m, ms) => { clock += ms; return null; } };
  await PV.mc303Preview({ back: () => ({ parts }), now: () => clock }).putBack(api)(io2);
  const t7f = sent2.find((x) => isMode(x.m, 0x7f)).at;
  const p2 = sent2.find((x) => x.m[7] === 0x48);
  assert.ok(p2.at >= t7f + PV.BACK_TIMES.mode, 'not before 1.2 s');
});

function device() {
  const transport = new Emitter();
  const sent = [];
  transport.send = (b) => sent.push(Array.from(b));
  const g = new Emitter();
  Object.assign(g, {
    entry: { id: 'test', model: 'Unit' }, job: null, destroyed: false, transport, connected: true,
    grooveState: {}, objectData: {}, loadedKeys: new Set(), ctx: { deviceId: 0x10, channel: 0 },
    client: { s: {}, hold: null, pending: 0, send: async (b) => sent.push(Array.from(b)), sendNow: (b) => sent.push(Array.from(b)), sendAt: (b) => sent.push(Array.from(b)) },
    host: { device: { value: {} } }, setBusy: () => {},
    setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); },
    error: () => {},
  });
  return { g, sent };
}
const GP = { ppq: 96, length: 384, tempo: 120, parts: [{ key: 'R', label: 'R', kind: 'drum', channel: 9 }], events: [{ part: 'R', tick: 0, note: 36, vel: 100, gate: 10 }] };

test('Stop while Play still prepares the unit: the switch back comes after the switch in, and prepare sends nothing more', async () => {
  const restore = installFakeDom();
  try {
    const box = document.createElement('div');
    document.getElementById = (id) => (id === 'toasts' ? box : null);
    const { groovePreview } = await import('../js/devices/generic/views/groove-common.js');
    const { g } = device();
    const order = [];
    let release;
    const gate = new Promise((r) => { release = r; });
    const def = {
      groove: {
        parts: GP.parts,
        preview: {
          // the switch in waits in the queue (behind reads) as the MC-303's does
          prepare: async (_api, _p, { current }) => { await gate; order.push('in'); if (!current()) { order.push('nothing more'); return true; } order.push('setup'); return true; },
          putBack: () => async () => { order.push('back'); },
        },
        putBack: { done: () => null },
      },
    };
    const pv = groovePreview(g, def, () => structuredClone(GP));
    const playing = pv.local.start();
    await settle();
    const stopping = pv.stop();
    await settle();
    assert.deepEqual(order, [], 'Stop waits for the prepare still running');
    release();
    await playing; await stopping;
    while (g.job) await g.job.finished;
    assert.deepEqual(order, ['in', 'nothing more', 'back']);
    // a prepare that changed nothing (stopped before the switch): nothing to put back
    order.length = 0;
    def.groove.preview.prepare = async (_a, _p, { current }) => { await settle(); return current() ? true : false; };
    const p2 = pv.local.start();
    const s2 = pv.stop();
    await p2; await s2;
    while (g.job) await g.job.finished;
    assert.deepEqual(order, []);
  } finally { restore(); }
});

test('Pattern page: the copy opened again with the same pattern does not stop what the editor plays', async () => {
  const restore = installFakeDom();
  try {
    const box = document.createElement('div');
    document.getElementById = (id) => (id === 'toasts' ? box : null);
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g, sent } = device();
    const calls = [];
    let shown = structuredClone(GP);
    const gdef = {
      groove: {
        parts: GP.parts,
        patterns: { label: 'Pattern', banks: [['U', 'User']], count: 2, empty: () => structuredClone(GP), open: () => structuredClone(shown), read: async () => structuredClone(GP), writable: () => true, keep: () => {} },
        transport: { tempo: { min: 20, max: 240 }, start: () => [0xfa], stop: () => [0xfc] },
        preview: { prepare: async () => { calls.push('prepare'); return true; }, putBack: () => async () => { calls.push('back'); } },
        putBack: { done: () => null },
      },
    };
    const root = document.createElement('div');
    const page = view(root, g, gdef);
    byText(root, 'button', 'Play').click();
    await settle();
    assert.ok(sent.some((m) => m[0] === 0x99), 'it plays');
    g.emit('groove-batch', { reload: true }); // e.g. the copy opened from the library as the editor opens
    await settle();
    assert.deepEqual(calls, ['prepare'], 'still playing: not stopped, nothing put back');
    shown = { ...structuredClone(GP), tempo: 99 }; // the copy now holds another pattern there: the page shows it
    g.emit('groove-batch', { reload: true });
    await settle(2);
    while (g.job) await g.job.finished;
    assert.deepEqual(calls, ['prepare', 'back']);
    page.destroy();
  } finally { restore(); }
});

test('the transport follows the connection: Play is on once the ports open', async () => {
  const restore = installFakeDom();
  try {
    const { grooveTransport } = await import('../js/devices/generic/views/groove-common.js');
    const { g } = device();
    g.connected = false;
    const el = grooveTransport(g, { groove: { transport: { tempo: {}, start: () => [0xfa], stop: () => [0xfc] } } }, {});
    const play = byText(el, 'button', 'Play');
    assert.equal(play.disabled, true);
    g.connected = true;
    g.transport.emit('connection', { input: 'x', output: 'x' });
    assert.equal(play.disabled, false);
    el.destroy();
  } finally { restore(); }
});

test('a song or pattern read that gets no reply keeps the editor\'s copy (an empty song also sends nothing)', async () => {
  const sim = mc303Simulator();
  const silentSeq = (b) => b[6] === SQ.RPS.aa || b[6] === SQ.SSET.aa || b[6] === SQ.SONG.aa || b[6] === SQ.PSU.aa || b[6] >= 0x40;
  const live = connect(sim);
  // the copy holds song 1 (read while the unit answered)
  const steps = await T.readSong(live.api, 0);
  assert.ok(steps.length > 0);
  assert.ok((await T.readUserPattern(live.api, 0)).length > 0);
  const deaf = connect(sim, { silent: silentSeq });
  MEM.setBase(deaf.g, MEM.currentMemory(live.g), { at: Date.now(), whole: true });
  const before = MEM.currentMemory(deaf.g).songs[0];
  await assert.rejects(T.readSong(deaf.api, 0), /No reply from the MC-303 for Song 1: the editor's copy is kept/);
  assert.deepEqual(MEM.currentMemory(deaf.g).songs[0], before, 'the steps are still there');
  await assert.rejects(T.readUserPattern(deaf.api, 0), /No reply from the MC-303 for U-01/);
  assert.ok(MEM.currentMemory(deaf.g).patterns[0].length > 0, 'U-01 still there');
  await assert.rejects(def.groove.pads[0].read(deaf.api, 0), /No reply from the MC-303 for RPS set 1/);
  // an empty song that answers its setup is empty indeed
  const empty = await T.readSong(live.api, 9);
  assert.deepEqual(empty, []);
  // the check before a Send: a silent unit is not taken for one without songs and patterns
  await assert.rejects(MEM.quickCheck(deaf.api), /could not be checked/);
});

test('the factory demo songs 1-6: the OS\'s ranges of the factory variations; said beside the steps; all songs writable', () => {
  assert.deepEqual(SQ.FACTORY_SONGS.map((s) => s.length), [14, 11, 8, 8, 20, 8]);
  assert.deepEqual(SQ.FACTORY_SONGS.map((s) => [s[0].n, s.at(-1).n]), [[231, 244], [245, 255], [256, 263], [264, 271], [272, 291], [292, 299]]);
  assert.ok(SQ.FACTORY_SONGS.every((s) => s.every((x) => x.kind === SQ.KIND.VARIATION)));
  const S = def.groove.songs;
  const asSong = (refs) => ({ steps: refs.map((r) => ({ pattern: SQ.refValue(r.kind, r.n), repeats: 1 })) });
  assert.equal(S.slotNote(null, 0, asSong(SQ.FACTORY_SONGS[0])).text, 'Factory demo song (writable)');
  assert.equal(S.slotNote(null, 0, asSong(SQ.FACTORY_SONGS[0].slice(1))), null, 'changed: no longer the demo song');
  assert.equal(S.slotNote(null, 7, asSong([])), null);
  assert.match(S.note, /All ten songs are the MC-303's own and can be written/);
  assert.ok(def.groove.patterns.writable('U') && !def.groove.patterns.writable('A'), 'presets read only, user patterns writable');
  // the OS keeps the ranges as words (first steps, then last steps), when re/ has the OS
  const os = 're/roland/mc303/fw/prog103.bin';
  if (existsSync(os)) {
    const b = readFileSync(os);
    const words = (at) => Array.from({ length: 6 }, (_, i) => b.readUInt16LE(at + 2 * i));
    assert.deepEqual(words(0x223c3), [0, 14, 25, 33, 41, 61]);
    assert.deepEqual(words(0x223cf), [13, 24, 32, 40, 60, 68]);
  }
  // and the unit holds exactly these, when re/ has the row's backup
  const bk = 're/roland/mc303/backup/2026-12-14_56f_start/seq_song.syx';
  if (existsSync(bk)) {
    const msgs = splitSysex(new Uint8Array(readFileSync(bk)));
    for (let n = 0; n < 6; n++) assert.deepEqual(SQ.songFromMsgs(msgs, n), SQ.FACTORY_SONGS[n]);
  }
});

test('songs of presets without the data ROM: asked once for every step, and the reason said', async () => {
  const sim = mc303Simulator();
  const { api, g } = connect(sim);
  MEM.setBase(g, sim.sequencer(), { at: Date.now(), whole: true });
  let asked = 0;
  api.confirm = async () => { asked++; return false; };
  const S = def.groove.songs;
  await assert.rejects(S.pattern(api, SQ.refValue(SQ.KIND.PRESET, 0)), /No data ROM opened: the notes of the preset patterns/);
  await assert.rejects(S.pattern(api, SQ.refValue(SQ.KIND.PRESET, 1)), /No data ROM opened/);
  await assert.rejects(S.pattern(api, SQ.refValue(SQ.KIND.VARIATION, 231)), /No data ROM opened/);
  assert.equal(asked, 1, 'one question for the whole song');
  // a user pattern needs no data ROM
  assert.ok(await S.pattern(api, SQ.refValue(SQ.KIND.USER, 0)));
});

test('Song page: when no step can play, Play says why (not only that there are no steps)', async () => {
  const restore = installFakeDom();
  try {
    const box = document.createElement('div');
    document.getElementById = (id) => (id === 'toasts' ? box : null);
    const { view } = await import('../js/devices/generic/views/groove-song.js');
    const { g } = device();
    const errors = [];
    g.error = (err) => errors.push(String(err?.message ?? err));
    let tries = 0;
    const gdef = {
      groove: {
        parts: GP.parts,
        songs: {
          label: 'Song', count: 2, open: () => ({ name: 'Song 1', loop: 0, steps: [{ pattern: 3231, repeats: 1 }, { pattern: 3232, repeats: 1 }] }), keep: () => {}, read: async () => null,
          patternChoices: () => [[3231, 'P-32 Variation'], [3232, 'P-33 Variation']],
          pattern: async () => { tries++; throw new Error('No data ROM opened: the notes of the preset patterns are in the data ROM.'); },
        },
        transport: { tempo: { min: 20, max: 240 }, start: () => [0xfa], stop: () => [0xfc] },
        preview: { prepare: async () => true, putBack: () => async () => {} },
        putBack: { done: () => null },
      },
    };
    const root = document.createElement('div');
    const page = view(root, g, gdef);
    byText(root, 'button', 'Play').click();
    await settle(3);
    assert.equal(tries, 2);
    assert.ok(errors.some((e) => /No data ROM opened/.test(e)), errors.join(' | '));
    assert.ok(!box.textContent.includes('The song has no steps to play.'));
    page.destroy();
  } finally { restore(); }
});

test('a song setup read loads the song\'s effects on the unit: the read\'s put-back sends the editor\'s reverb and chorus too', async () => {
  const sim = mc303Simulator();
  const { api, g } = connect(sim);
  g.setObjectData('parts', (await import('../js/devices/defs/roland-mc303-sm.js')).partsDefaults());
  g.setObjectData('system', T.SYSTEM_AFTER_MODE);
  await T.readSong(api, 0);
  const run = def.groove.afterRead(api);
  const sent = [];
  await run({ send: (m) => sent.push(Array.from(m)), wait: async () => {}, until: async () => {}, progress: () => {} });
  const fx = sent.filter((m) => m[7] === 0x40 && m[8] === 1 && m[9] >= 0x30);
  assert.equal(fx.length, 15, 'reverb (7) and chorus (8), macros first');
  assert.deepEqual([fx[0][9], fx[7][9]], [0x30, 0x38]);
  assert.ok(sent.indexOf(fx[0]) > sent.findLastIndex((m) => m[7] === 0x48), 'after the parts');
  // a pattern read does not load effects: parts only
  await T.readUserPattern(api, 0);
  const run2 = def.groove.afterRead(api);
  const sent2 = [];
  await run2({ send: (m) => sent2.push(Array.from(m)), wait: async () => {}, until: async () => {}, progress: () => {} });
  assert.ok(sent2.every((m) => m[7] === 0x48));
});
