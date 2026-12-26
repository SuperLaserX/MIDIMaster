// The missing parts of a complete dump (js/devices/generic/dumpparts.js, dumpjob.js): each entry knows what did not come; "Read
// the missing parts" asks for those only and puts them where they belong, also when the entries come from an earlier session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { startCompleteDump, startMissingParts, forgetMissing } from '../js/devices/generic/dumpjob.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { partsDump } from '../js/devices/generic/partsdump.js';

const REFUSE = 0x24;
const single = (bank, n) => ({ label: `Bank ${'AB'[bank]} sound ${n + 1}`, entry: `Bank ${'AB'[bank]}`, separate: true, bytes: () => [0xf0, 0x10, bank, n, 0xf7], accept: (r) => r[1] === 0x20 && r[2] === bank && r[3] === n, expect: 1, timeout: 15 });
const DEF = () => ({
  fullDump: [single(0, 0), single(0, 1), single(0, 2), single(1, 0), single(1, 1),
    { label: 'Settings', separate: false, bytes: () => [0xf0, 0x10, 5, 0, 0xf7], accept: (r) => r[2] === 5, expect: 1, timeout: 15 },
    { label: 'Multi', separate: false, silentOk: true, bytes: () => [0xf0, 0x10, 6, 0, 0xf7], accept: (r) => r[2] === 6, expect: 1, timeout: 15 }],
  refusal: (r) => (r[1] === REFUSE ? 'wrong mode' : null),
});

/** A device whose unit answers a request unless `off` holds "bank,n" ('refuse' or 'silent'). */
function unit(def = DEF()) {
  const transport = new Emitter(), items = [], asked = [], errors = [], off = new Map();
  let id = 0;
  const g = new Emitter();
  Object.assign(g, {
    entry: { id: 'test-synth', model: 'Test' }, def, ctx: {}, job: null, destroyed: false, connected: true, transport,
    client: { s: { minGap: 0 }, send: async (b) => {
      asked.push(`${b[2]},${b[3]}`);
      const how = off.get(`${b[2]},${b[3]}`);
      if (how === 'silent' || (b[2] === 6)) return;
      setTimeout(() => transport.emit('sysex', how === 'refuse' ? Uint8Array.of(0xf0, REFUSE, 0xf7) : Uint8Array.of(0xf0, 0x20, b[2], b[3], 0xf7)), 1);
    } },
    // entries come back as copies, as from the browser's database
    host: { device: { value: {} }, library: {
      put: async (e) => { const x = structuredClone({ notes: '', ...e, id: ++id }); items.push(x); return x.id; },
      list: async () => structuredClone(items), update: async (k, p) => { Object.assign(items.find((x) => x.id === k), structuredClone(p)); },
    } },
    setBusy() {}, error: (e) => errors.push(e),
  });
  return { g, items, asked, off, errors, dump: (steps = fullDumpSteps(def)) => startCompleteDump(g, steps), by: (name) => items.find((e) => e.name === name) };
}
const msgs = (e) => { const out = []; for (let i = 0; i < e.bytes.length; i += 5) out.push(`${e.bytes[i + 2]},${e.bytes[i + 3]}`); return out; };

test('the gaps are kept with their entry; only they are asked for, and they go to their place', async () => {
  const u = unit();
  u.off.set('0,1', 'silent'); u.off.set('1,0', 'refuse'); u.off.set('5,0', 'silent');
  await u.dump();
  assert.deepEqual(u.items.map((e) => e.name), ['Bank A', 'Bank B']);
  assert.deepEqual(u.by('Bank A').dump.gaps.map((x) => x.label), ['Bank A sound 2', 'Settings'], 'a part whose entry does not exist is named on the first one; a silent Multi is no gap');
  assert.deepEqual(u.by('Bank B').dump.gaps, [{ key: 'Bank B sound 1', label: 'Bank B sound 1', why: 'wrong mode' }]);

  u.off.delete('0,1'); u.off.delete('5,0'); u.asked.length = 0;
  await u.g.host.library.update(u.by('Bank A').id, { name: 'My sounds' });
  await startMissingParts(u.g, structuredClone(u.by('Bank B')));
  assert.deepEqual(u.asked, ['0,1', '1,0', '5,0'], 'nothing else is read again');
  assert.deepEqual(u.items.map((e) => e.name), ['My sounds', 'Bank B', 'Settings and other data'], 'a renamed entry keeps its name');
  assert.deepEqual(msgs(u.items[0]), ['0,0', '0,1', '0,2'], 'in the order of the dump');
  assert.deepEqual(msgs(u.items[2]), ['5,0']);
  assert.equal(u.items[2].created, u.items[0].created, 'listed with its dump');
  assert.deepEqual(u.items.map((e) => e.dump.gaps.length), [0, 1, 0]);
  assert.match(u.items[0].notes, /missing parts read/);

  u.off.clear(); u.asked.length = 0;
  await startMissingParts(u.g, u.items[0]);
  assert.deepEqual(u.asked, ['1,0']);
  assert.deepEqual(msgs(u.by('Bank B')), ['1,0', '1,1']);
  assert.ok(u.items.every((e) => !e.dump.gaps.length));
  assert.deepEqual(u.errors, []);
});

test('a dump that was stopped goes on where it stopped; Dismiss forgets the gaps', async () => {
  const u = unit();
  u.off.set('0,2', 'silent');
  const run = u.dump();
  u.g.on('job', (j) => { if (j?.step?.i === 2) j.stop(true); });
  await run;
  assert.equal(u.items.length, 1);
  assert.equal(u.items[0].name, 'Partial dump');
  assert.equal(u.items[0].dump.gaps.length, 5, 'what never ran is missing as well');
  const before = structuredClone(u.items[0]);
  u.g.removeAllListeners?.();
  const v = unit(); v.items.push(before); // another session: only the saved entry is left
  await startMissingParts(v.g, before);
  assert.deepEqual(msgs(v.items[0]), ['0,0', '0,1', '0,2', '1,0', '1,1', '5,0'], 'the only entry of the dump takes everything');
  assert.deepEqual(v.items[0].dump.gaps.map((x) => x.label), [], 'the Multi may stay silent');
  await forgetMissing(u.g, u.items[0]);
  assert.deepEqual(u.items[0].dump.gaps, []);
});

test('nothing is lost when the parts do not come, and an entry changed since is only added to', async () => {
  const u = unit();
  u.off.set('0,0', 'silent');
  await u.dump();
  const was = structuredClone(u.items);
  await startMissingParts(u.g, u.items[0]);
  assert.deepEqual(u.items, was);
  u.items[0].bytes = Uint8Array.of(0xf0, 0x20, 9, 9, 0xf7);
  u.off.clear();
  await startMissingParts(u.g, u.items[0]);
  assert.deepEqual(msgs(u.items[0]), ['9,9', '0,0']);
});

test('a definition that works on the results together gets its settings and the bank read along; only the gap is added', async () => {
  const seen = [];
  const def = { ...DEF(), afterFullDump: ({ results }) => { seen.push(results.map((r) => r.label)); } };
  const u = unit(def);
  u.off.set('0,1', 'silent');
  await u.dump();
  u.off.clear(); u.asked.length = 0;
  await startMissingParts(u.g, u.items[0]);
  assert.deepEqual(seen.at(-1), ['Bank A sound 1', 'Bank A sound 2', 'Bank A sound 3', 'Settings', 'Multi']);
  assert.deepEqual(msgs(u.by('Bank A')), ['0,0', '0,1', '0,2']);
  assert.deepEqual(msgs(u.by('Settings and other data')), ['5,0']);
});

test('a definition with its own complete dump keeps no gaps (its requests hold for one dump)', async () => {
  const u = unit({ ...DEF(), completeDump() {} });
  u.off.set('0,1', 'silent');
  await u.dump();
  assert.ok(u.items.every((e) => !e.dump));
});

test('a dump read piece by piece (partsdump.js): a silent piece no longer ends it; the rest is read later', async () => {
  const u = unit({ requestNeeds: null }), read = [], down = new Set(['P2']);
  let around = 0, whole = 0;
  const spec = { text: 't', name: 'All', what: 'the programs', notes: 'n', whole: () => { whole++; }, around: async (run) => { around++; await run(); },
    plan: async () => ['Map', 'P1', 'P2', 'P3', 'P4'].map((label, i) => ({ label, read: async () => { read.push(label); if (down.has(label)) throw new Error('No reply'); return label === 'P3' ? null : [0xf0, 0x20, 0, i, 0xf7]; } })) };
  Object.assign(u.g.def, { completeDump: (g) => partsDump(g, spec), missingParts: (g, e) => partsDump(g, spec, e) });
  await u.g.def.completeDump(u.g);
  assert.equal(u.items.length, 1);
  assert.deepEqual(msgs(u.items[0]), ['0,0', '0,1', '0,4']);
  assert.deepEqual(u.items[0].dump.gaps.map((x) => x.label), ['P2'], 'an empty place is no gap');
  assert.equal(whole, 0);
  down.clear(); read.length = 0;
  await startMissingParts(u.g, u.items[0]);
  assert.deepEqual(read, ['P2']);
  assert.deepEqual(msgs(u.items[0]), ['0,0', '0,1', '0,2', '0,4']);
  assert.deepEqual(u.items[0].dump.gaps, []);
  assert.equal(around, 2);
  assert.deepEqual(u.errors, []);
  // the unit is gone: three without an answer end it, and nothing is saved when nothing came
  for (const x of ['Map', 'P1', 'P2', 'P3', 'P4']) down.add(x);
  read.length = 0;
  await u.g.def.completeDump(u.g);
  assert.equal(read.length, 3);
  assert.equal(u.items.length, 1);
  assert.equal(u.errors.length, 1);
});

test('def.beforeMissing: requests that follow from the names of the unit are made again, and nothing is read along', async () => {
  let made = 0;
  const u = unit({ ...DEF(), completeDump() {}, beforeMissing: async () => { made++; }, afterFullDump() {} });
  u.off.set('0,1', 'silent');
  await u.dump();
  u.off.clear(); u.asked.length = 0;
  await startMissingParts(u.g, u.items[0]);
  assert.equal(made, 1);
  assert.deepEqual(u.asked, ['0,1']);
  assert.deepEqual(msgs(u.by('Bank A')), ['0,0', '0,1', '0,2']);
});
