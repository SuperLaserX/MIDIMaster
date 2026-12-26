// Many Roland and Boss units do not look at the checksum: they store a damaged message (their own OS in the emulators:
// Fantom family, JUNO, JUPITER-80, GAIA, INTEGRA-7, JD-Xi, JD-XA, AE-10, MC-909 / 808, V-Synth, SH-32, RD, V-Piano, VR-700,
// GR-20, GR-55, VG-99, VB-99, KR-370, R-8, DD-500, VE-500 ...). So the shared code holds such a message back for every
// definition with Roland addressing. This walks over all of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
import { isDamagedRoland, dt1, rq1 } from '../js/core/midi/roland.js';
import { sysexMessages } from '../js/core/midi/smf.js';

installFakeDom();
const { loadDef } = await import('../js/devices/registry.js');
const flat = (x) => (!x ? [] : typeof x[0] === 'number' ? [x] : Array.from(x)).flatMap((b) => sysexMessages(Uint8Array.from(b)));
const hurt = (m) => { const x = Uint8Array.from(m); x[x.length - 2] ^= 1; return x; };
/** The definition's own data messages, whole sounds as it sends and exports them. */
function own(def, ctx) {
  const out = [];
  for (const o of def.objects || []) for (const f of [() => o.sendAll?.build(o.init(), ctx), () => o.toSyx?.(o.init(), ctx)]) { let l = []; try { l = flat(f()); } catch { /* a page without such a send here */ } out.push(...l); }
  return out;
}
/** Roland's data messages in the form with a model ID: not the older ones (operation codes 30-52 at the device ID). */
const summed = (m) => m[1] === 0x41 && m[2] < 0x30;

testByDefs(import.meta.url, 'every Roland and Boss editor: its own messages pass, the same with a wrong sum is seen as damaged', async (t, DEF_IDS) => {
  let editors = 0, checked = 0;
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    const msgs = own(def, { deviceId: def.sysex?.deviceIdDefault ?? 0x10, channel: 0 });
    for (const m of msgs) if (isDamagedRoland(m)) assert.fail(`${id}: a message of its own is called damaged: ${Array.from(m.slice(0, 14))}`);
    const mine = msgs.filter(summed);
    for (const m of mine) assert.ok(isDamagedRoland(hurt(m)), `${id}: not seen: ${Array.from(m.slice(0, 14))}`);
    if (mine.length) editors++;
    checked += mine.length;
  }
  return { editors, checked };
}, { size: 45, total: ({ editors, checked }) => assert.ok(editors > 110 && checked > 5000, `${editors} editors, ${checked} messages`) });

test('requests, commands of other makers and the older formats are no damaged messages; a cut one is', () => {
  const bad = (m) => { const x = Array.from(m); x[x.length - 2] ^= 1; return x; };
  for (const m of [rq1([0x42], 0x10, [0x40, 1, 2], 4), bad(rq1([0, 0, 0x41], 0x10, [1, 0, 0, 0], 4)), [0xf0, 0x41, 0x36, 0, 0x23, 0x20, 1, 5, 0x12, 0xf7], [0xf0, 0x41, 0x30, 0, 0, 0x12, 5, 6, 0xf7], [0xf0, 0x43, 0x10, 0x4c, 0x12, 0, 0, 0, 0xf7]]) assert.equal(isDamagedRoland(m), false);
  const good = dt1([0, 0, 0x55], 0x10, [0x10, 0, 0, 0], [1, 2, 3]);
  assert.equal(isDamagedRoland(good), false);
  assert.equal(isDamagedRoland([...Array.from(good).slice(0, -3), 0xf7]), true);
  assert.equal(isDamagedRoland(Array.from(good).slice(0, -1)), true);
});

async function branch(def, msgs, run) {
  const restore = installFakeDom();
  try {
    const { librarianView } = await import('../js/devices/generic/views/librarian.js');
    const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
    const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
    const sent = [], toastBox = document.createElement('div'), root = document.createElement('div');
    const entry = { id: 1, device: 'test', name: 'Memory', bytes: Uint8Array.from(msgs.flatMap((m) => Array.from(m))), created: 1, notes: '' };
    const g = { entry: { id: 'test', model: 'Test', title: 'Test' }, def, ctx: { deviceId: 16, channel: 0, data: {} }, connected: true, cannot: () => null,
      host: { library: { list: async () => [entry] }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3125 } } } },
      transport: { on: () => () => {} }, client: { s: { bytesPerSecond: 3125 }, send: async (b) => { sent.push(Array.from(b)); return { at: null }; } },
      loadedKeys: new Set(), objectData: {}, slotNames: {}, error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {} };
    document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
    const view = librarianView(root, g);
    await settle();
    byText(byText(root, 'tr', 'Memory'), 'button', 'Open').click();
    await settle();
    try { await run({ root, sent, toastBox }); } finally { view.destroy(); }
  } finally { restore(); }
}

test('Branch Library: damaged messages stay in the entry, are not read and never sent, before any hook of the definition', async () => {
  const good = dt1([0, 0, 0x55], 0x10, [0x10, 0, 0, 0], [1]), bad = hurt(dt1([0, 0, 0x55], 0x10, [0x10, 0, 0, 1], [2]));
  const seen = [];
  const def = {
    libraryItems: (l) => { seen.push(l.length); return l.length ? [{ key: 'a', label: 'Sound', name: '', msgs: l }] : []; },
    rewriteOnSend: (m) => { seen.push(m[m.length - 3]); return null; },
  };
  await branch(def, [good, bad], async ({ root, sent, toastBox }) => {
    assert.match(root.textContent, /Damaged message \(wrong checksum\)/);
    byText(root, 'button', 'Send selected').click();
    await settle(10);
    assert.deepEqual(sent, [Array.from(good)]);
    assert.ok(seen.length >= 2 && seen.every((x) => x === 1), `the hooks see the good message only: ${seen}`);
    assert.match(toastBox.textContent, /Left out: 1 a damaged message/);
  });
  await branch({}, [bad], async ({ root, sent, toastBox }) => {
    byText(root, 'button', 'Send selected').click();
    await settle(10);
    assert.deepEqual(sent, []);
    assert.match(toastBox.textContent, /Nothing left to send/);
  });
});

test('Head Library: a damaged message is kept as data, not read as a sound (units whose editor does not check itself)', async () => {
  const { importSysex } = await import('../js/core/mainlib/importers.js');
  for (const id of ['roland-tr-8s', 'roland-jupiter80', 'roland-jupiter50']) {
    const def = await loadDef(id), ctx = { deviceId: 0x10, channel: 0 };
    const o = def.objects.find((x) => x.sendAll && x.fromSyx), msgs = flat(o.toSyx ? o.toSyx(o.init(), ctx) : o.sendAll.build(o.init(), ctx)).filter(summed);
    const { patches } = await importSysex(msgs.map(hurt), { device: id });
    assert.ok(patches.length && patches.every((p) => p.kind === 'data'), `${id}: ${patches.map((p) => p.kind)}`);
  }
});
