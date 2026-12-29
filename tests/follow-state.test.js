// What a page takes from the unit's knobs when the unit changed its state while another page was open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDef } from '../js/devices/registry.js';

for (const id of ['clavia-nordlead4', 'clavia-nordleada1']) {
  test(`${id}: a slot chosen on the panel while any page is open is the slot that a knob changes`, async () => {
    const def = await loadDef(id), [program, performance] = def.objects, { unit } = def._test, heard = [];
    const ctx = { channel: 0, data: {}, loaded: new Set() }, g = { transport: { on: (_k, f) => { heard.push(f); return () => heard.splice(heard.indexOf(f), 1); } } };
    await def.connectTasks[0].run({ ctx, g }); await def.connectTasks[0].run({ ctx, g }); assert.equal(heard.length, 1);
    const cc = [...Array(119).keys()].find((c) => program.receive([0xb0, c, 100], program.init(), ctx) && program.receive([0xb0, c, 3], program.init(), ctx));
    unit.slot = 0;
    for (const f of heard) f([0xb0, 119, 127]); // slot D, while another page is open
    assert.equal(program.receive([0xb0, cc, 100], program.init(), ctx), null);
    unit.slot = 3; assert.ok(program.receive([0xb0, cc, 100], program.init(), ctx)); unit.slot = 0;
    // the performance page, last read in slot A: the knob belongs to slot D
    const d = performance.init(); d[1] = 0;
    const e = [100, 3].map((v) => performance.receive([0xb0, cc, v], Uint8Array.from(d), ctx)).find((x) => x.some((y, i) => i > 1 && y !== d[i]));
    assert.equal(e[1], 3);
    const at = [...e.keys()].filter((i) => i > 1 && e[i] !== d[i]), size = (d.length - Math.min(...at)); assert.ok(size <= d.length / 3, 'in the last sound');
    // and the choice made while the performance page is open holds for the program page
    performance.receive([0xb0, 119, 0], Uint8Array.from(d), ctx); assert.ok(program.receive([0xb0, cc, 100], program.init(), ctx));
  });
}

test('Virus TI: a bank select from the unit does not change the format number of the sound', async () => {
  for (const id of ['access-virus-ti2', 'access-virus-ti-desktop', 'access-virus-snow']) {
    const o = (await loadDef(id)).objects.find((x) => x.key === 'single'), ctx = { channel: 0, data: {}, settings: {} };
    assert.equal(o.receive([0xb0, 0, 3], o.init(ctx), ctx), null, id);
    assert.ok(o.receive([0xb0, 40, 3], o.init(ctx), ctx), id);
  }
});
