// Reading a name must not touch the sound that the unit plays. A real Summit lost its unsaved edits because slots.fetch, which also
// sends what it reads to the edit buffer, was used for the names. This runs the name reads of every definition against its demo unit
// and looks at what goes out: no program change, no controller, no block of data, and the demo's own edit buffer stays as it was.
// A unit that tells a name only for the sound it plays says so: slots.namesSwitch (one line on the page and a question), or its own
// slots.scanNote. Such a bank is read only when the person asks, and the device tests leave it out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { loadDef, getDevice } from '../js/devices/registry.js';
import { Emitter } from '../js/core/emitter.js';

/** MIDI-CI, "get property data": a question of more than a few bytes (the Korg units on their USB link). */
const isQuestion = (d) => d[1] === 0x7e && d[3] === 0x0d && d[4] === 0x34;
/** What goes out here for another reason, and why it leaves the sound alone. */
const HARMLESS = {
  'sequential-prophetvs/program': 'program changes 126 and 127 only choose the memory (OS 1.2, 5378h): they load no program',
};
const EDITED = ['edit', 'now', 'multi', 'live', 'playing']; // where the demo units hold what plays
const plain = (v) => JSON.stringify(v ?? null, (_k, x) => (x instanceof Map || x instanceof Set ? [...x] : ArrayBuffer.isView(x) ? Array.from(x) : x));
const hex = (d) => Array.from(d.slice(0, 12), (x) => x.toString(16).padStart(2, '0')).join(' ');
const some = (banks) => (banks.length <= 6 ? banks : [...banks.slice(0, 3), ...banks.slice(-3)]);

/** A device page's context with the demo unit of a definition. */
async function demoOf(id, def) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const host = { demo: true, transport: null, useTransport(t) { this.transport = t; }, engines: { host: id, key: '', set() {} }, shell: Object.assign(new Emitter(), { real: {} }), settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => 1, list: async () => [] }, setBusy() {}, error() {}, setStatus() {}, setOnline() {}, setChannel() {} };
  return new GenericContext(host, getDevice(id), def);
}

/** What goes out while one name is read that no name read may send. */
async function sentFor(g, o, bank) {
  const { readBankNames } = await import('../js/devices/generic/objects.js'), out = [], off = g.transport.on('traffic', (e) => { if (e.dir === 'out') out.push(e.data); });
  const st = g.transport.sim?.state, held = () => EDITED.map((k) => (st && k in st ? plain(st[k]) : '')), before = held();
  let n = 0, late = null;
  const read = readBankNames(g, o, bank, { onProgress: (i) => { n = i; }, shouldStop: () => n >= 1 });
  let over = false;
  await Promise.race([read, new Promise((r) => { late = setTimeout(() => { over = true; r(); }, 6000); })]).catch(() => {}); // (no answer from the demo: what went out counts)
  clearTimeout(late); off?.();
  const bad = out.filter((d) => (d[0] >= 0xb0 && d[0] < 0xd0) || (d[0] === 0xf0 && d.length > 48 && !isQuestion(d))).map(hex), after = held();
  EDITED.forEach((k, i) => { if (before[i] !== after[i]) bad.push(`its ${k}`); });
  return { bad, over };
}

test('a bank whose names switch the sound: asked first, never read by itself, not in the device tests', async () => {
  const { namesQuestion, namesSwitch, NAMES_SWITCH } = await import('../js/devices/generic/objects.js');
  const { autoNamesOn } = await import('../js/devices/generic/namesjob.js');
  const { planTests } = await import('../js/devices/generic/selftest.js');
  const obj = (slots) => ({ key: 'a', label: 'Patch', slots: { banks: [[0, 'User'], [1, 'Preset']], count: 4, name: () => 'x', fetchName() {}, ...slots } });
  const some = obj({ namesSwitch: (b) => b === 1 });
  assert.deepEqual([0, 1].map((b) => [namesSwitch(some, b), namesQuestion(some, b), autoNamesOn(some.slots, b)]), [[false, null, true], [true, NAMES_SWITCH, false]]);
  assert.equal(autoNamesOn(obj({ namesSwitch: true, namesOnOpen: true }).slots, 0), false);
  assert.equal(namesQuestion(obj({ scanNote: 'Ten seconds.' }), 0), 'Ten seconds.', 'a text as well as a function');
  const names = (...objects) => planTests({ def: { objects }, ctx: {}, can: () => true }).filter((t) => t.key.startsWith('names:')).map((t) => t.label);
  assert.deepEqual(names(obj({ namesSwitch: true })), []); assert.deepEqual(names(obj({ scanNote: () => 'Ten seconds.' })), []);
  assert.deepEqual(names(obj({ namesSwitch: (b) => b === 0 })), ['Names of Patch Preset']);
});

testByDefs(import.meta.url, 'reading a name changes nothing on the unit, or the page says so first', async (_t, ids) => {
  const { canScan, namesQuestion } = await import('../js/devices/generic/objects.js');
  const found = [], real = globalThis.setTimeout, swallow = () => {};
  let banksRead = 0;
  const ran = new Map(); // units of a family share their code: a read of the same text runs for the first three
  const again = (s) => { const k = String(s.scanBank || s.fetchName || s.fetch), n = (ran.get(k) || 0) + 1; ran.set(k, n); return n > 3; };
  globalThis.setTimeout = (f, ms = 0, ...x) => real(f, ms / 20, ...x); // the demo's cable and the pauses, 20 times as fast
  process.on('unhandledRejection', swallow);
  try {
    let next = 0;
    await Promise.all(Array.from({ length: 60 }, async () => {
      while (next < ids.length) {
        const id = ids[next++], def = await loadDef(id), ctx = { channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {}, entry: getDevice(id) };
        let g = null; // one demo unit for the whole definition; a new one after a read that did not end
        for (const o of def?.objects || []) {
          if (!o.slots || again(o.slots)) continue;
          let banks = [];
          try { banks = ((typeof o.slots.banks === 'function' ? o.slots.banks(ctx) : o.slots.banks) || []).filter(([b]) => canScan(o, b, ctx) && !namesQuestion(o, b, ctx)); } catch { continue; }
          for (const [bank] of o.slots.scanBank ? banks.slice(0, 1) : some(banks)) {
            const { bad, over } = await sentFor(g ??= await demoOf(id, def), o, bank); banksRead++; if (over) g = null;
            if (bad.length && !HARMLESS[`${id}/${o.key}`]) found.push(`${id}/${o.key}, bank ${bank}: ${[...new Set(bad)].slice(0, 3).join('; ')}`);
          }
        }
      }
    }));
  } finally { globalThis.setTimeout = real; process.off('unhandledRejection', swallow); }
  assert.deepEqual(found, [], 'give these slots a fetchName that only reads, or namesSwitch (js/devices/generic/objects.js)');
  return { banksRead };
}, { total(r) { assert.ok(r.banksRead > 500, `${r.banksRead} banks`); } });
