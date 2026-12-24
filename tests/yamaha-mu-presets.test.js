// The preset performances of the MU family (js/devices/defs/yamaha-mu-presets.js): names in the editor, values from the unit, once, or
// from the user's own firmware. The units here are the simulators with made-up presets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import mu50, { _test as T50 } from '../js/devices/defs/yamaha-mu50.js';
import * as P50 from '../js/devices/defs/yamaha-mu50-perf.js';
import * as X50 from '../js/devices/defs/yamaha-mu50-xg.js';
import mu80, { _test as T80 } from '../js/devices/defs/yamaha-mu80.js';
import mu90, { _test as T90 } from '../js/devices/defs/yamaha-mu90.js';
import mu100, { _test as T100 } from '../js/devices/defs/yamaha-mu100.js';
import mu128, { _test as T128 } from '../js/devices/defs/yamaha-mu128.js';
import mu1000, { _test as T1000 } from '../js/devices/defs/yamaha-mu1000.js';
import { muChecks } from './helpers/yamaha-mu.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();
const UNITS = [['MU50', mu50, { ...T50, P: P50, X: X50 }], ['MU80', mu80, T80], ['MU90', mu90, T90], ['MU100R', mu100, T100], ['MU128', mu128, T128], ['MU1000', mu1000, T1000]];

/** A connected unit in the mode PFM with a Branch Library; the answers also as the background job hears them. */
async function connected(def, T, id) {
  const o = muChecks({ def, _test: T }).open(), items = [], hear = new Set(); let n = 0;
  await o.load('system'); await T.changeModule(o.api('system', { form: async () => ({ mode: String(T.X.MODE.PERFORM) }) }));
  const quick = globalThis.setTimeout; // the pauses for a real unit
  Object.assign(o.g, {
    demo: false, connected: true, entry: { id, model: id }, on: () => () => {},
    host: { library: { list: async () => items.slice(), put: async (e) => { items.push({ ...e, id: ++n, created: n }); }, remove: async (x) => { items.splice(items.findIndex((e) => e.id === x), 1); } } },
    transport: { on: (_t, f) => { hear.add(f); return () => hear.delete(f); }, send: (b) => { o.sent.push([...b]); for (const r of o.sim.handle(b) ?? []) for (const f of [...hear]) f(Uint8Array.from(r)); } },
  });
  globalThis.setTimeout = (f, ms, ...a) => quick(f, ms > 700 ? ms : 0, ...a);
  return { ...o, items, end: () => { globalThis.setTimeout = quick; T.PRE.kept.clear(); T.PRE.fw?.clear(); } };
}

for (const [name, def, T] of UNITS) test(`${name}: a preset is recalled, read once and kept`, async () => {
  const { PRE, P, X } = T, id = `yamaha-${name.toLowerCase().replace('r', '')}`, slots = def.objects.find((o) => o.key === 'performance').slots;
  const u = await connected(def, T, id);
  try {
    const api = u.api('performance'), last = PRE.names.length - 1;
    const d = await slots.fetch(api, 'pre', last); assert.deepEqual(d, P.demoPreset(last)); assert.deepEqual(u.sim.own.edit, d, 'it plays now');
    const before = u.sent.length; if (P50 === P) assert.deepEqual(await slots.fetch(api, 'pre', last + 32), d, 'the same 32 again'); assert.deepEqual(await slots.fetch(api, 'pre', last), d);
    assert.equal(u.sent.length, before, 'nothing asked again'); assert.equal(u.items.length, 1); assert.equal(u.items[0].device, id);
    PRE.kept.clear(); await def.restore(u.g); u.g.connected = false; assert.deepEqual(await slots.fetch(api, 'pre', last), d, 'opened with the device, no unit needed');
    await assert.rejects(slots.fetch(api, 'pre', 0), new RegExp(`Connect the ${name} first`));
    u.g.connected = true; await T.changeModule(u.api('system', { form: async () => ({ mode: String(X.MODE.XG) }) })); const n = u.sent.length;
    await assert.rejects(slots.fetch(api, 'pre', 0), /only in the sound module mode/); assert.ok(u.sent.slice(n).every((m) => m[0] === 0xf0), 'nothing recalled in another mode');
    assert.match(slots.note('pre'), /has to be connected/); assert.equal(slots.note('int'), '');
  } finally { u.end(); }
});

test('all presets in the background, those kept already left out; a preset that is not the one asked for', async () => {
  const { PRE } = T50, u = await connected(mu50, UNITS[0][2], 'yamaha-mu50');
  try {
    const api = u.api('performance', { confirm: async (_t, text) => { assert.match(text, /for 31/); return true; } });
    await PRE.fetch(api, 4); u.sent.length = 0;
    await PRE.action.run(api); await u.g.job?.finished;
    assert.ok(PRE.kept.complete); assert.equal(u.g.job, null); assert.equal(u.items.length, 1); assert.match(u.items[0].name, /32 of 32/);
    for (let i = 0; i < 32; i++) assert.deepEqual(PRE.kept.get(i), P50.demoPreset(i));
    assert.equal(u.sent.filter((m) => m[0] === 0xc0).length, 31);
    PRE.kept.clear(); const handle = u.sim.handle; u.sim.handle = (m) => (m[0] < 0xf0 ? [] : handle(m)); // receives no program change
    await assert.rejects(PRE.fetch(api, 7), /not preset 8/); assert.equal(PRE.kept.size, 0);
  } finally { u.end(); }
});

const FILES = { MU50: ['Yamaha/Yamaha MU50 (1.06) [27C4096].zip', 'Yamaha/YAMAHA MU-50 (ver.1.04).zip'], MU80: ['Yamaha/yamaha_mu80.zip', 'Yamaha/Yamaha_MU80_Ver1.04_firmware.zip'], MU90: ['Yamaha/yamaha_mu90.zip'], MU100R: ['Yamaha/yamaha_mu100r.zip'] };
for (const [name, def, T] of UNITS) if (FILES[name]) for (const file of FILES[name]) {
  const files = firmware(file);
  test(`${name}: the presets from ${file}`, { skip: !files && NO_FIRMWARE }, async () => {
    const { PRE, P } = T, whole = await PRE.fw.read(files); PRE.fw.use(whole);
    try {
      const slots = def.objects.find((o) => o.key === 'performance').slots, api = { g: { connected: false } };
      for (let i = 0; i < PRE.names.length; i++) {
        const d = await slots.fetch(api, 'pre', i); assert.equal(P.perfName(d).trim(), PRE.names[i]);
        assert.deepEqual(P.applyStored(P.storedMessages(d, 9, {}).map((m) => Uint8Array.from(m)), P.perfInit()).data, d);
      }
    } finally { PRE.fw.clear(); }
  });
} else if (T.PRE.fw) assert.fail(`${name}: no file named`);
