// The K2000's Branch Library (js/devices/kurzweil-k2000/branch.js on the generic page; the user, 2026-12-07:
// "K2000 should function as all other editors"): its complete dump against the simulated K2000, empty banks
// recording nothing, the entries' items, the way a dump goes back (each WRITE answered), and the Head Library.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fullDumpSteps, requestAndRecord } from '../js/devices/generic/fulldump.js';
import { K2_BRANCH } from '../js/devices/kurzweil-k2000/branch.js';
import { DemoTransport } from '../js/devices/kurzweil-k2000/demo.js';
import { K2Client } from '../js/devices/kurzweil-k2000/client.js';
import { MSG, isK2, build } from '../js/devices/kurzweil-k2000/protocol.js';
import { importSysex } from '../js/core/mainlib/importers.js';

test('K2000 complete dump: one step per RAM object type and the master table; empty banks record nothing', async () => {
  const transport = new DemoTransport();
  const client = new K2Client(transport, { deviceId: 0, minGap: 0, timeout: 2000 });
  const ctx = { deviceId: 0, channel: 0 };
  const steps = fullDumpSteps(K2_BRANCH);
  assert.deepEqual(steps.map((s) => s.label).slice(0, 3), ['RAM samples (headers; audio by Sample Dump)', 'RAM keymaps', 'RAM programs'], 'samples, keymaps, programs: the order the K2000 needs them back');
  assert.ok(!steps.some((s) => s.label === 'All RAM objects'), 'not everything twice');
  const results = [];
  for (const step of steps) {
    const got = await requestAndRecord({ transport, client, ctx }, step);
    results.push({ label: step.label, got });
  }
  const by = Object.fromEntries(results.map((r) => [r.label, r.got]));
  assert.ok(by['RAM programs'].length >= 2, 'the demo RAM programs');
  assert.ok(by['RAM programs'].every((m) => isK2(m) && m[4] === MSG.WRITE), 'objects only: the ENDOFBANK ends the step without being kept');
  assert.equal(by['RAM setups'].length, 0, 'an empty bank records nothing');
  assert.equal(by['Master table'].length, 1);
  // the items of an entry: one per object, named
  const items = K2_BRANCH.libraryItems(by['RAM programs'], ctx);
  assert.ok(items.some((it) => it.label === 'Program 201' && it.name === 'Demo Bass'), JSON.stringify(items.map((it) => [it.label, it.name])));
  // into the Head Library: programs with their objects
  const all = [...by['RAM samples (headers; audio by Sample Dump)'], ...by['RAM keymaps'], ...by['RAM programs']];
  const r = await importSysex(all, { file: 'K2000 complete dump', device: 'kurzweil-k2000' });
  assert.ok(r.patches.some((p) => p.kind === 'program' && p.name === 'Demo Bass'), r.patches.map((p) => `${p.kind} ${p.name}`).join(', '));
  client.dispose();
});

test('K2000 Branch Library: sending back waits for each DACK, goes to the K2000\'s own SysEx ID, and leaves out its replies', () => {
  const write = Array.from(build.write(5, 132, 250, 0, 'Sent Back', new Uint8Array(20)));
  const endOfBank = [0xf0, 0x07, 0x00, 0x78, MSG.ENDOFBANK, 0x01, 0x04, 0x7f, 0xf7];
  assert.ok(K2_BRANCH.skipOnSend(endOfBank, {}));
  assert.equal(K2_BRANCH.skipOnSend(write, {}), null);
  const moved = K2_BRANCH.rewriteOnSend(write, { deviceId: 0 })[0];
  assert.equal(moved[2], 0, 'to the SysEx ID the K2000 answers on');
  assert.equal(K2_BRANCH.rewriteOnSend(moved, { deviceId: 0 }), null);
  const wait = K2_BRANCH.awaitOnSend(moved, {});
  assert.ok(wait.answer([0xf0, 0x07, 0x00, 0x78, MSG.DACK, 0x01, 0x04, 0x01, 0x7a, 0, 0, 0, 0, 0, 0, 0xf7]));
  assert.ok(wait.ok([0xf0, 0x07, 0x00, 0x78, MSG.DACK]));
  assert.ok(!wait.ok([0xf0, 0x07, 0x00, 0x78, MSG.DNAK]));
  assert.equal(K2_BRANCH.awaitOnSend(endOfBank, {}), null);
});
