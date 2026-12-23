// SR-JV80 boards that hold other patches than the built-in list of their number (a House board with 256 patches, not 156):
// found when connecting, or by the first patch that does not fit; names read from the unit win and are kept by device ID.
// With the simulators of the JV-2080, JV-1010, JV-1080 and an XV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SRJV80_BOARDS as B } from '../js/devices/defs/roland-srjv80.js';
import { SRJV80_OTHER } from '../js/devices/defs/roland-srjv80-other.js';
import { boardLists } from '../js/devices/defs/roland-jv-boards.js';
import { GenericContext } from '../js/devices/generic/module.js';
import { objectApi, readBankNames, bankNames, canScan } from '../js/devices/generic/objects.js';

const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' ? merge(o[k], v) : v; return o; };
const OTHER = Array.from({ length: 256 }, (_, i) => (i ? `Other ${String(i + 1).padStart(3, '0')}` : B[19].patches[0])); // patch 1 is the same
const at = (T, l) => T.PATCH_BANKS.findIndex((b) => b.label === l);

/** The editor on a simulated unit, connected; before(sim) runs before the boards are looked for. */
async function editor(id, before = () => {}, value = {}) {
  const m = await import(`../js/devices/defs/roland-${id}.js`);
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; before(tr.sim); },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value, update(v) { this.value = merge(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: `roland-${id}`, model: id, sysex: '41' }, m.default);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => { g.on('standard-loaded', r); });
  await g.connect();
  await done;
  const patch = m.default.objects.find((o) => o.key === 'patch');
  const toasts = [];
  const api = objectApi(g, patch, { quiet: true, toast: (t) => toasts.push(t) });
  const button = () => g.def.connectTasks[0].run(objectApi(g, patch, { quiet: false, confirm: async () => true, toast: (t) => toasts.push(t) })); // Find boards
  return { g, host, errors, api, button, T: m._test, patch, toasts, sim: host.transport.sim };
}

for (const [id, prefix, boards] of [['jv2080', 'XP-', [5, 19, 0, 0, 0, 0, 0, 0]], ['jv1080', 'EXP-', [5, 19, 0, 0]], ['jv1010', 'XP-', [9, 19]]]) {
  test(`${id}: a House board with 256 other patches, a normal board and an empty slot`, async () => {
    const e = await editor(id, (sim) => { sim.boards.splice(0, sim.boards.length, ...boards); sim.held[19] = OTHER; });
    const { g, patch, T, host } = e;
    const slots = patch.slots;
    assert.deepEqual(e.errors, []);
    assert.deepEqual(host.device.value.jvBoards, boards);
    const [b1, b2] = [at(T, `${prefix}B 1-128`), at(T, `${prefix}B 129-256`)];
    // the House: no built-in name is shown, both banks are offered whole, Read names is there, one line says why
    assert.deepEqual([slots.names(b1, g.ctx), slots.count(b1, g.ctx), slots.count(b2, g.ctx)], [null, 128, 128]);
    assert.ok(canScan(patch, b1, g.ctx) && canScan(patch, b2, g.ctx));
    const note = slots.note(b1, g.ctx);
    const first = note.match(/^([\s\S]{20,170}?[.!?])\s+(?=[A-Z(0-9"])/)[1]; // what shortNote leaves in view
    assert.match(first, /House holds other patches than the built-in list: press Read names\.$/);
    // a part's patch list: numbers only, all 256
    const perf = g.def.objects.find((o) => o.key === 'performance');
    const d = perf.init();
    const p = (l) => perf.params.find((x) => x.section === 'p0' && x.label === l);
    const partList = () => { d[p('Patch group type').offset] = 2; d[p('Patch group ID').offset] = 19; return p('Patch number').dynamic(d, g.ctx).options; };
    assert.deepEqual([partList().length, partList()[4], partList()[255]], [256, [4, '005'], [255, '256']]);
    // the normal board or the built-in one: as before; the empty slot: as before
    const normal = at(T, `${prefix}A 1-128`);
    assert.equal(slots.names(normal, g.ctx).length, 128);
    assert.ok(!canScan(patch, normal, g.ctx));
    assert.doesNotMatch(slots.note(normal, g.ctx), /other patches/);
    if (id !== 'jv1010') {
      assert.equal(slots.names(normal, g.ctx)[0], 'World Tour!');
      assert.equal(slots.names(at(T, `${prefix}A 129-256`), g.ctx).length, 127);
      assert.match(slots.banks(g.ctx)[at(T, `${prefix}C 1-128`)][1], /empty/);
      await assert.rejects(slots.fetch(e.api, at(T, `${prefix}C 1-128`), 0));
    }
    // Edit loads the number chosen and keeps its name; the other names stay unknown
    assert.equal(patch.name(await slots.fetch(e.api, b1, 4)).trim(), OTHER[4]);
    assert.equal(partList()[4][1], `005 ${OTHER[4]}`);
    assert.equal(partList()[5][1], '006');
    // Read names, one bank stopped half way, then both
    const start = patch.name(await patch.fetch(e.api));
    let n = 0;
    await readBankNames(g, patch, b1, { onName: () => { n++; }, shouldStop: () => n >= 10 });
    assert.deepEqual([slots.names(b1, g.ctx), partList()[9][1], partList()[10][1]], [null, `010 ${OTHER[9]}`, '011']);
    await readBankNames(g, patch, b1);
    assert.deepEqual(slots.names(b1, g.ctx).map((x) => x.trim()), OTHER.slice(0, 128));
    assert.equal(slots.names(b2, g.ctx), null);
    await readBankNames(g, patch, b2);
    assert.deepEqual(slots.names(b2, g.ctx).map((x) => x.trim()), OTHER.slice(128));
    assert.deepEqual([bankNames(g, patch, b2).fixed, slots.count(b2, g.ctx), partList()[255][1]], [true, 128, `256 ${OTHER[255]}`]);
    assert.doesNotMatch(slots.note(b1, g.ctx), /other patches than/);
    assert.equal(patch.name(await patch.fetch(e.api)), start, 'the patch before the read is back');
    // remembered by device ID, and only for that board
    assert.deepEqual(Object.keys(host.device.value.jvBoardOwn), ['16']);
    assert.deepEqual(Object.keys(host.device.value.jvBoardOwn[16]), ['19']);
    assert.equal(slots.names(b1, { ...g.ctx, deviceId: 0x11 })[4], B[19].patches[4], 'another unit (device ID) has its own');
    // the next connection finds the same board: nothing is said, nothing lost
    const saved = host.device.value;
    g.destroy();
    const again = await editor(id, (sim) => { sim.boards.splice(0, sim.boards.length, ...boards); sim.held[19] = OTHER; }, saved);
    assert.equal(again.patch.slots.names(b2, again.g.ctx)[127].trim(), OTHER[255]);
    again.g.destroy();
    // a board as the built-in list has it in that slot: the list is used again (the connection compares only a new board)
    const back = await editor(id, (sim) => sim.boards.splice(0, sim.boards.length, ...boards), saved);
    assert.equal(back.patch.slots.names(b1, back.g.ctx)[4].trim(), OTHER[4]);
    await back.button();
    assert.equal(back.patch.slots.names(b1, back.g.ctx)[4], B[19].patches[4]);
    assert.equal(back.patch.slots.count(b2, back.g.ctx), 156 - 128);
    back.g.destroy();
  });
}

test('a slot whose board changed forgets the names remembered for it', async () => {
  const e = await editor('jv2080', (sim) => { sim.boards.splice(0, 8, 19, 0, 0, 0, 0, 0, 0, 0); sim.held[19] = OTHER; });
  const b1 = at(e.T, 'XP-A 1-128');
  let n = 0;
  await readBankNames(e.g, e.patch, b1, { onName: () => { n++; }, shouldStop: () => n >= 5 });
  assert.equal(e.g.slotNames.patch.get(`${b1}:3`).trim(), OTHER[3]);
  const user = e.g.slotNames.patch.get('0:3');
  e.sim.boards[0] = 97;
  await e.g.def.connectTasks[0].run(e.api);
  assert.equal(e.g.slotNames.patch.get(`${b1}:3`), undefined);
  assert.equal(e.g.slotNames.patch.get('0:3'), user);
  e.g.destroy();
});

test('told once, in one line, when boards are looked for', async () => {
  const e = await editor('jv2080', (sim) => { sim.boards.splice(0, 8, 5, 0, 0, 0, 0, 0, 0, 0); });
  e.sim.boards[1] = 19; e.sim.held[19] = OTHER;
  await e.g.def.connectTasks[0].run(e.api);
  assert.deepEqual(e.toasts.filter((t) => /other patches/.test(t)), ['XP-B SR-JV80-19 House: other patches than the built-in list. Press Read names on the Patch page.']);
  e.toasts.length = 0;
  // connecting again compares nothing: patch 1 of each slot is all that is selected
  let sent = 0;
  const send = e.host.transport.send;
  e.host.transport.send = function s(b, ...x) { if ((b[0] & 0xf0) === 0xc0) sent++; return send.call(this, b, ...x); };
  await e.g.def.connectTasks[0].run(e.api);
  assert.deepEqual([e.toasts, sent], [[], 3 + 8 + 1]); // USER 001 before slots A-C (an empty slot leaves it selected), the slots, the patch before
  await e.button();
  assert.deepEqual(e.toasts.filter((t) => /other patches/.test(t)), [], 'known already');
  e.g.destroy();
});

test('without the search when connecting, the first patch that does not fit shows it', async () => {
  const e = await editor('jv2080', (sim) => { sim.boards.splice(0, 8, 19, 0, 0, 0, 0, 0, 0, 0); sim.held[19] = OTHER; }, { jvScanBoards: false, jvBoards: [19, 0, 0, 0, 0, 0, 0, 0] });
  const b1 = at(e.T, 'XP-A 1-128');
  await e.patch.slots.fetch(e.api, b1, 0); // the same name on both
  assert.ok(e.patch.slots.names(b1, e.g.ctx));
  await e.patch.slots.fetch(e.api, b1, 1);
  assert.equal(e.patch.slots.names(b1, e.g.ctx), null);
  assert.equal(e.toasts.length, 1);
  e.g.destroy();
});

test('XV-5080: SR-JV80 banks follow the board in the unit; a board of the built-in list and other banks stay', async () => {
  const PIANO = Array.from({ length: 256 }, (_, i) => `Piano ${i + 1}`);
  const e = await editor('xv-5080', (sim) => { sim.held[19] = OTHER; sim.held[5] = B[5].patches; sim.held[3] = PIANO; });
  const { g, patch, T } = e;
  const s = patch.slots;
  const bank = (id, from = 0) => T.BANKS.patch.findIndex((b) => b.board === id && b.from === from);
  const shown = () => s.banks(g.ctx).map(([i]) => i);
  assert.equal(s.count(bank(19, 128), g.ctx), 28);
  assert.ok(!shown().includes(bank(3, 128)), 'Piano: 111 patches, one bank');
  await s.fetch(e.api, bank(5), 7);
  assert.equal(s.names(bank(5), g.ctx)[7], B[5].patches[7]);
  await s.fetch(e.api, bank(19), 1);
  assert.deepEqual([s.names(bank(19), g.ctx), s.count(bank(19, 128), g.ctx), e.toasts.length], [null, 128, 1]);
  assert.match(s.note(bank(19), g.ctx), /^This .*19.* holds other patches than the built-in list: press Read names\. [A-Z]/);
  for (const from of [0, 128]) await readBankNames(g, patch, bank(19, from));
  assert.deepEqual([0, 128].flatMap((from) => s.names(bank(19, from), g.ctx).map((x) => x.trim())), OTHER);
  await s.fetch(e.api, bank(3), 0);
  assert.ok(shown().includes(bank(3, 128)), 'the bank its list did not have');
  assert.deepEqual(Object.keys(g.ctx.settings.jvBoardOwn[16]).sort(), ['19', '3']);
  g.destroy();
});

test('boardLists: shorter boards, ends and boards without a list', async () => {
  const L = boardLists({ 7: { patches: Array.from({ length: 200 }, (_, i) => `P${i}`), patchSource: 'rom' }, 8: { patches: null } });
  const api = { ctx: { deviceId: 16, settings: {} }, g: { host: { device: { update(v) { api.ctx.settings = merge(api.ctx.settings, v); } } } } };
  const N = Array.from({ length: 128 }, (_, i) => `N${i}`);
  assert.equal(L.keep(api, 7, 0, ['P0', 'P1']), false, 'names of the list: nothing to keep');
  assert.equal(L.count(7, api.ctx), 200);
  assert.equal(L.keep(api, 7, 0, N), true);
  assert.equal(L.count(7, api.ctx), null, 'not known while names are missing');
  L.keep(api, 7, 128, [], 0); // the second bank does not answer: exactly 128
  assert.deepEqual([L.count(7, api.ctx), L.note(7, api.ctx, 'X'), L.source(7, api.ctx)], [128, '', 'read']);
  L.keep(api, 8, 0, N.slice(0, 40), 40);
  assert.deepEqual([L.count(8, api.ctx), L.patches(8, api.ctx).length], [40, 40]);
  // the board read earlier is compared with what was read of it, then with the list
  const on = (names) => async (n) => names[n] ?? null;
  assert.equal(await L.check(api, 7, on(N)), null);
  assert.equal(await L.check(api, 7, on([...N, 'more'])), 'differs', 'one patch more than before');
  assert.equal(await L.check(api, 7, on(Array.from({ length: 200 }, (_, i) => `P${i}`))), 'back');
  assert.equal(L.count(7, api.ctx), 200);
});

for (const marked of [false, true]) {
  test(`jv2080: the other House, Techno and Special FX boards are known${marked ? ', also when marked as different before' : ''}: names at once, nothing to read`, async () => {
    const boards = [19, 11, 15, 5, 0, 0, 0, 0];
    const value = marked ? { jvBoardOwn: { 16: { 19: { names: [], count: null }, 11: { names: [], count: null }, 15: { names: [], count: null } } }, jvBoardsChecked: { 16: boards } } : {};
    const e = await editor('jv2080', (sim) => { sim.boards.splice(0, 8, ...boards); Object.assign(sim.held, SRJV80_OTHER); }, value);
    assert.equal(e.g.ctx.deviceId, 16);
    const { slots } = e.patch;
    for (const [k, id] of [[0, 19], [1, 11], [2, 15]]) for (const h of [0, 1]) {
      const b = at(e.T, `XP-${'ABC'[k]} ${h ? '129-256' : '1-128'}`);
      assert.deepEqual(slots.names(b, e.g.ctx), SRJV80_OTHER[id].slice(h * 128, h * 128 + 128));
      assert.ok(!canScan(e.patch, b, e.g.ctx));
      assert.doesNotMatch(slots.note(b, e.g.ctx) || '', /press Read names/);
    }
    assert.deepEqual([e.errors, e.toasts.filter((t) => /Read names/.test(t))], [[], []]);
  });
}
