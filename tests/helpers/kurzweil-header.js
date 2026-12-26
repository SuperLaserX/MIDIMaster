import assert from 'node:assert/strict';

/**
 * How a right Kurzweil message is made wrong in one place of its header: [what, (message) => the wrong one]. Its unit must take none of them.
 * device, model: where the header has its device ID and product number (model null: this message has none); otherDevice: an ID that is not
 * the unit's; models: product numbers of other units.
 */
export function wrongWays({ device, model, otherDevice = 5, models = [] }) {
  const put = (i, v) => (msg) => { const b = Uint8Array.from(msg); b[i] = v; return b; };
  return [['another maker', put(1, 0x06)], ['a maker of three bytes', (m) => Uint8Array.from([0xf0, 0, 0, ...Array.from(m).slice(1)])],
    ['no maker', (m) => Uint8Array.from([0xf0, ...Array.from(m).slice(2)])], ['another device ID', put(device, otherDevice)],
    ...(model === null ? [] : [...models.map((v) => [`product number ${v.toString(16)}`, put(model, v)]), ['no product number', (m) => Uint8Array.from(m).filter((_, i) => i !== model)]])];
}

/**
 * Puts a request and a write, whole and with every wrong header, into a unit's own receiver. say(message): what it answers;
 * held(): what the write changes, as the unit has it (each: false
 * looks once, after all the wrong ones). writeWays: the wrong ways of the write, when not all. The wrong ones get no answer and change nothing, the right ones do.
 */
export async function checkHeaders({ ways, writeWays = ways, say, held, request, write, each = true }) {
  const before = await held(), all = async (msgs) => { const out = []; for (const m of msgs) out.push(...await say(m)); return out; };
  for (const [why, wrong] of ways) assert.deepEqual((await say(wrong(request))).map((r) => Buffer.from(r).toString('hex')), [], `a request with ${why}`);
  for (const [why, wrong] of writeWays) {
    assert.deepEqual((await all(write.map(wrong))).map((r) => Buffer.from(r).toString('hex')), [], `a write with ${why}`);
    if (each) assert.equal(await held(), before, `a write with ${why}: nothing changed`);
  }
  assert.equal(await held(), before, 'nothing changed');
  assert.ok((await say(request)).length, 'the right request is answered');
  await all(write); const after = await held(); assert.notEqual(after, before, 'the right write is taken');
  return after;
}

/** The same for the PC3 and its followers, whose store is three messages: NEW, LOAD, SAVE. fetch(bank, place): the editor's own read. */
export async function checkVastHeaders(def, M, { ways, writeWays, ask, fetch, slot: [bank, i], own, each }) {
  const o = def.objects.find((x) => x.key === 'program'), ctx = { deviceId: 127, channel: 0, names: {} };
  const held = async () => { try { const d = await fetch(bank, i); return `${M.nameOf(d)}: ${Buffer.from(M.objectForm(M.T.PROGRAM, d)).toString('hex')}`; } catch { return 'nothing'; } };
  const write = o.slots.store(bank, i, ctx, o.setName(o.init(), 'Header Test')).filter((m) => m[0] === 0xf0);
  assert.equal(write.length, 3);
  const after = await checkHeaders({ ways, writeWays, say: ask, held, request: own.ask(127, M.IO.DIR, M.T.PROGRAM, 1), write, each });
  assert.match(after, /^Header Test/);
  const load = Uint8Array.from(write[1]); load[load.length - 2] ^= 1; // the last byte of its sum
  const said = await ask(load); assert.deepEqual(said.map((r) => M.ioOf(r)), [M.IO.NACK], 'a wrong checksum is refused'); assert.equal(await held(), after);
}
