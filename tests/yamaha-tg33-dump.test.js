// Yamaha TG33 complete dump and voice selection (js/devices/defs/yamaha-tg33.js, generic/fulldump.js), against the
// definition's simulator made to behave as the unit does (checked 2026-12-07): it takes its time to send (the 64
// voices: one 37 631-byte message, 14.8 s), it drops a request that comes while it is sending or the moment it ends,
// it answers the multi edit buffer request in Multi mode only, and a program change selects a voice in voice mode but
// sets a part's voice in Multi mode. Times are scaled down 50 times; the steps' gap stays as it is.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, { initVoice } from '../js/devices/defs/yamaha-tg33.js';
import * as B from '../js/devices/defs/yamaha-tg33-bulk.js';
import { fullDumpSteps, runFullDump } from '../js/devices/generic/fulldump.js';
import { objectApi } from '../js/devices/generic/objects.js';
import { Emitter } from '../js/core/emitter.js';

const SCALE = 50;
const MS_PER_BYTE = 14800 / 37631 / SCALE; // the unit's pace, scaled
const MIN_WAIT = 500; // ms: the scaled waits are no shorter, or a busy computer makes a step ask again too soon
const DEAD = 60; // ms after a dump ends in which a request is dropped (not scaled: the steps' gap is 100 ms)

/** The simulator as a TG33 on a MIDI port: replies take their time, requests while busy are dropped. */
function tg33Port(sim) {
  const transport = new Emitter();
  const log = [];
  let busyUntil = 0;
  const take = (b) => {
    const now = performance.now();
    const type = b[0] === 0xf0 ? String.fromCharCode(b[12], b[13]) : `PC ${b[1]}`;
    if (now < busyUntil) { log.push(`dropped ${type}`); return; }
    log.push(type);
    let t = 0;
    for (const m of sim.handle(Uint8Array.from(b)) || []) {
      t += m.length * MS_PER_BYTE;
      setTimeout(() => transport.emit('sysex', Uint8Array.from(m)), t);
    }
    if (t) busyUntil = now + t + DEAD;
  };
  const client = {
    send: async (b) => take(b),
    sendAt: (b, at) => setTimeout(() => take(b), Math.max(0, at - performance.now())),
  };
  return { transport, client, log };
}

const scaled = (steps, over = {}) => steps.map((s) => ({ ...s, timeout: Math.max(MIN_WAIT, (s.timeout ?? 5000) / SCALE), ...(over[s.label] || {}) }));
const typeOf = (m) => String.fromCharCode(m[14], m[15]);

test('TG33 complete dump: both edit buffers and the whole memory, each under its own step', async () => {
  const sim = def.simulate();
  sim.state.multiMode = true;
  const port = tg33Port(sim);
  const steps = fullDumpSteps(def);
  assert.deepEqual(steps.map((s) => s.label), ['Voice edit buffer', 'Multi edit buffer (Multi mode)', '64 internal voices', '16 multis', 'System']);
  for (const s of steps) assert.ok(s.accept && s.gap >= 100 && s.retry >= 1, `${s.label}: own replies only, a gap, a retry`);
  assert.ok(steps[2].timeout >= 2 * 14800, 'the 64 voices: twice the 14.8 s they take on the unit');
  const run = await runFullDump({ transport: port.transport, client: port.client, ctx: { deviceId: 0 } }, scaled(steps));
  assert.deepEqual(run.results.map((r) => r.messages.map(typeOf).join()), ['VE', 'ME', 'VC', 'MU', 'SY']);
  assert.equal(run.results[2].messages[0].length, 37631);
  assert.ok(!port.log.some((l) => l.startsWith('dropped')), 'no request is dropped');
});

test('TG33 complete dump: a voice bank later than its wait is still kept with its step, and the multis still come', async () => {
  const sim = def.simulate(); // voice mode: no multi edit buffer
  const port = tg33Port(sim);
  const steps = fullDumpSteps(def);
  // the dump as it was: the voice bank's wait shorter than its transfer (15 s for 14.8 s, and the browser's own
  // delay on top), no retry
  const run = await runFullDump({ transport: port.transport, client: port.client, ctx: { deviceId: 0 } }, scaled(steps, { '64 internal voices': { timeout: 50, retry: 0 } }));
  assert.deepEqual(run.results.map((r) => [r.label, r.messages.map(typeOf).join()]), [
    ['Voice edit buffer', 'VE'], ['Multi edit buffer (Multi mode)', ''], ['64 internal voices', 'VC'], ['16 multis', 'MU'], ['System', 'SY']]);
  assert.equal(run.results[2].late, 1, 'the bank came after its step gave up');
  assert.ok(port.log.includes('dropped MU'), 'the multis request came while the bank was arriving, and was sent again');
  assert.ok(steps[1].silentOk, 'no multi edit buffer in voice mode is not reported as missing');
});

/** An editor context on the simulator (the requests answered at once). */
function editor(sim, { system = null } = {}) {
  const g = new Emitter();
  Object.assign(g, {
    def, sim, objectData: { voice: initVoice() }, slotNames: {}, loadedKeys: new Set(), connected: true, host: { shell: null },
    get ctx() { return { deviceId: 0, channel: 0 }; },
    client: {
      pending: 0, s: { timeout: 1000, minGap: 0 },
      send: async (b) => { sim.handle(Uint8Array.from(b)); },
      sendNow: (b) => { sim.handle(Uint8Array.from(b)); },
      request: async (b, opts) => {
        const hit = (sim.handle(Uint8Array.from(b)) || []).map((x) => Uint8Array.from(x)).find((x) => opts.match(null, x));
        if (!hit) throw new Error('No reply from the TG33');
        return { raw: hit };
      },
    },
    setSlotName() {}, setBusy() {}, error: (err) => { throw err; },
  });
  if (system) { g.objectData.system = Uint8Array.from(system); g.loadedKeys.add('system'); }
  return g;
}
const voiceObj = def.objects.find((o) => o.key === 'voice');
const nameOf = (d) => voiceObj.name(d);

test('TG33 Edit: with Program Change on, voice mode selects the voice by program change and reads it back', async () => {
  const sim = def.simulate();
  sim.state.voices[4][0x0c] = 'X'.charCodeAt(0); // the memory differs from any copy the editor might hold
  const g = editor(sim, { system: [0x10, 0xfd, 0x00, 0x01, 0x00, 0x00] });
  const d = await voiceObj.slots.fetch(objectApi(g, voiceObj), 0, 4);
  assert.equal(nameOf(d), 'Xemo I15', 'the voice as the TG33 holds it');
  assert.equal(nameOf(sim.state.edit), 'Xemo I15', 'selected on the TG33 itself');
  assert.equal(g.tg33Voices, undefined, 'no 15 s bank read needed');
});

test('TG33 Edit: in Multi mode (or with Program Change off) the voice goes to the edit buffer as a bulk, the multi untouched', async () => {
  for (const [multiMode, system] of [[true, [0x10, 0xfd, 0x00, 0x01, 0x00, 0x00]], [false, [0x10, 0xfc, 0x00, 0x01, 0x00, 0x00]]]) {
    const sim = def.simulate();
    sim.state.multiMode = multiMode;
    const parts = Array.from(sim.state.multi);
    const g = editor(sim, { system });
    const d = await voiceObj.slots.fetch(objectApi(g, voiceObj), 0, 6);
    assert.equal(nameOf(d), 'Demo I17');
    assert.equal(nameOf(sim.state.edit), 'Demo I17', 'the edit buffer holds it');
    assert.deepEqual(Array.from(sim.state.multi), parts, 'no program change set a part\'s voice');
    assert.equal(g.tg33Voices.length, 64, 'from one bank read');
  }
  // the simulator itself: a program change in Multi mode sets the channel's part (as the unit did)
  const sim = def.simulate();
  sim.state.multiMode = true;
  sim.handle(Uint8Array.of(0xc0, 4));
  assert.equal(sim.state.multi[0x22], 4);
  assert.equal(B.decode(sim.handle(Uint8Array.from(B.request('ME', 0)))[0]).multi[0x22], 4);
});
