// A refused Store or whole Send (js/devices/generic/answers.js): the unit's own reason is told and nothing is sent again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom } from './helpers/fakedom.js';
import { onToast } from '../js/core/ui/dom.js';
import { sendStore, tellRefusedSend, storeWatched } from '../js/devices/generic/answers.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const OK = 0x23, STORED = 0x21, NO = 0x22, MODE = 0x24, DUMP = 0x40, WRITE = 0x11;
const def = {
  refusal: (r) => ({ [NO]: 'write error', [MODE]: 'data load error' })[r[1]] ?? null,
  awaitOnSend: (m) => (m[1] === WRITE ? { answer: (r) => [STORED, NO].includes(r[1]), ok: (r) => r[1] === STORED } : m[1] === DUMP ? { answer: (r) => [OK, MODE].includes(r[1]), ok: (r) => r[1] === OK } : null),
};
const OUT = [[0xf0, DUMP, 0xf7], [0xf0, WRITE, 0xf7]];
function rig(d = def) {
  const g = new Emitter(), sent = [], errors = [];
  Object.assign(g, { def: d, ctx: {}, entry: { model: 'Test' }, transport: new Emitter(), error: (e, where) => errors.push([e.message, where]) });
  return { g, sent, errors, say: (...b) => g.transport.emit('sysex', Uint8Array.of(0xf0, ...b, 0xf7)), send: () => { sent.push(...OUT); } };
}
async function toasts(run) {
  const restore = installFakeDom();
  const box = document.createElement('div'); document.getElementById = (id) => (id === 'toasts' ? box : null);
  const said = [], off = onToast((t) => said.push(t.text));
  try { await run(said); } finally { off(); restore?.(); }
}

test('a refused store: told with the reason, not stored, sent once', () => toasts(async (said) => {
  const r = rig();
  const done = sendStore(r.g, OUT, r.send, 'A.12');
  assert.ok(storeWatched(), 'the definition stays quiet and sends nothing again');
  r.say(OK); r.say(NO);
  assert.equal(await done, false);
  await wait(80);
  assert.ok(!storeWatched());
  assert.equal(r.sent.length, 2);
  assert.deepEqual(said, ['The Test refused to store into A.12: write error.']);
}));

test('a store the unit confirms, and a unit without answers, count as stored', () => toasts(async (said) => {
  let r = rig();
  const done = sendStore(r.g, OUT, r.send, 'A.12');
  r.say(OK); r.say(STORED);
  assert.equal(await done, true);
  r = rig({ refusal: def.refusal }); // no word when it is done: not waited for, a refusal is told when it comes
  const t0 = performance.now();
  assert.equal(await sendStore(r.g, OUT, r.send, 'B.01'), true);
  assert.ok(performance.now() - t0 < 500);
  assert.deepEqual(said, []);
  r.say(NO); await wait(5);
  assert.deepEqual(said, ['The Test refused to store into B.01: write error.']);
  r = rig({});
  assert.equal(await sendStore(r.g, OUT, r.send, 'C'), true);
  await wait(80);
}));

test('a whole send: a refusal is a failed send, unless the definition put it right', async () => {
  let r = rig();
  let w = tellRefusedSend(r.g, [OUT[0]]); w.sent();
  r.say(MODE); r.say(OK); // it changed the mode and sent the edit buffer again
  await w.done;
  assert.deepEqual(r.errors, []);
  r = rig();
  w = tellRefusedSend(r.g, [OUT[0]]); w.sent();
  r.say(MODE);
  await w.done;
  assert.deepEqual(r.errors, [['The Test refused it: data load error.', 'Send']]);
});
