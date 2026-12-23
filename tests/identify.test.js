// Port scan (js/devices/identify.js): simulated devices on fake Web MIDI ports, found by their identity
// reply, by answering an editor's read request, or by a definition's port names; a silent port stays silent.

import { test } from 'node:test';
import assert from 'node:assert/strict';

function fakeAccess(devs) {
  const inputs = new Map();
  const outputs = new Map();
  for (const d of devs) {
    const inp = { name: d.name, listeners: new Set(), addEventListener(_t, fn) { this.listeners.add(fn); }, removeEventListener(_t, fn) { this.listeners.delete(fn); } };
    inputs.set(d.name, inp);
    outputs.set(d.name, {
      name: d.name,
      send(bytes) {
        const out = d.handle?.(Uint8Array.from(bytes)) || [];
        setTimeout(() => { for (const m of out) for (const fn of inp.listeners) fn({ data: Uint8Array.from(m) }); }, 5);
      },
    });
  }
  return { inputs, outputs };
}

test('scan: identity reply, a read request answered, a port name, and silence', async () => {
  const { scanPorts, byPortName } = await import('../js/devices/identify.js');
  const jp = (await import('../js/devices/defs/roland-jp8080.js')).default.simulate();
  const ti = (await import('../js/devices/defs/access-virus-ti2.js')).default.simulate();
  const access = fakeAccess([
    { name: 'MIDI (OCTA-CAPTURE)', handle: (d) => jp.handle(d) },
    { name: 'Virus TI Synth', handle: (d) => (d[1] === 0x7e ? [] : ti.handle(d)) }, // the TI answers no identity request
    { name: 'Virus TI MIDI' }, // the TI's DIN sockets: the synth does not answer here
    { name: 'SYSTEM-8 CTRL' }, // silent in this test: found by the definition's port names
    { name: 'Some Interface' },
  ]);
  const r = await scanPorts(access, { identityMs: 40, probeMs: 120, gap: 0 });
  const by = Object.fromEntries(r.devices.map((d) => [d.output, d]));
  assert.match(by['MIDI (OCTA-CAPTURE)'].id, /^roland-jp80[08]0$/);
  assert.equal(by['MIDI (OCTA-CAPTURE)'].how, 'identity');
  assert.match(by['Virus TI Synth'].id, /^access-virus-ti/);
  assert.equal(by['Virus TI Synth'].how, 'request');
  assert.equal(by['Virus TI Synth'].input, 'Virus TI Synth');
  assert.equal(by['SYSTEM-8 CTRL'].id, 'roland-system8');
  assert.equal(by['SYSTEM-8 CTRL'].how, 'port');
  assert.equal(by['Virus TI MIDI'], undefined, 'no guess for another port of a device already found');
  assert.ok(r.silent.includes('Some Interface'));
  // port names alone
  assert.equal(byPortName('2- Supernova')[0]?.entry.id.startsWith('novation-supernova'), true);
});

test('scan: the exact model, never the maker alone (Virus TI2, Alesis D4, an unknown Roland)', async () => {
  const { scanPorts, byPortName, rank, checkedOnHardware } = await import('../js/devices/identify.js');
  const { DEVICES } = await import('../js/devices/registry.js');
  const ti = (await import('../js/devices/defs/access-virus-ti2.js')).default.simulate();
  const access = fakeAccess([
    // the TI2 answers the TI editors' read request: every TI model takes the reply; the TI2 (the model the
    // editor was checked on) comes first, the others are alternatives
    { name: 'Virus TI Synth', handle: (d) => (d[1] === 0x7e ? [] : ti.handle(d)) },
    // an Alesis D4: silent, found by its port name, not as the Microverb 4
    { name: '2- D4' },
    // a Roland that answers the identity request with codes no editor knows, on a port named after nothing
    { name: 'USB MIDI 3', handle: (d) => (d[1] === 0x7e && d[3] === 6 && d[4] === 1 ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x7a, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0xf7]] : []) },
    // the same codes on a port that names a Roland model: that model, as a port-name guess
    { name: 'JV-2080', handle: (d) => (d[1] === 0x7e && d[3] === 6 && d[4] === 1 ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x6a, 0x00, 0x03, 0x00, 0x00, 0x01, 0x00, 0x00, 0xf7]] : []) },
  ]);
  const r = await scanPorts(access, { identityMs: 40, probeMs: 120, gap: 0 });
  const by = Object.fromEntries(r.devices.map((d) => [d.output, d]));
  assert.equal(by['Virus TI Synth'].id, 'access-virus-ti2');
  assert.ok(by['Virus TI Synth'].alternatives.includes('access-virus-ti-desktop'));
  assert.equal(by['2- D4'].id, 'alesis-d4');
  assert.equal(by['2- D4'].how, 'name');
  assert.equal(by['USB MIDI 3'].id, null, 'the maker alone names no device');
  assert.equal(by['USB MIDI 3'].how, 'identity-unknown');
  assert.match(by['USB MIDI 3'].title, /Roland/);
  assert.ok(by['USB MIDI 3'].alternatives.every((id) => /^(roland|boss)-/.test(id)), 'Boss units answer with Roland\'s maker id');
  assert.equal(by['JV-2080'].id, 'roland-jv2080');
  assert.equal(by['JV-2080'].how, 'maker-name');
  // port names: whole model names as whole words, every catalog device with MIDI
  assert.equal(byPortName('2- D4')[0]?.entry.id, 'alesis-d4');
  assert.equal(byPortName('2- D4').some((c) => c.entry.id === 'alesis-microverb4'), false);
  assert.equal(byPortName('4- Microverb 4')[0]?.entry.id, 'alesis-microverb4');
  assert.equal(byPortName('MIDIOUT2 (JV-2080)')[0]?.entry.id, 'roland-jv2080');
  assert.equal(byPortName('MIDI (OCTA-CAPTURE)').length, 0);
  assert.equal(byPortName('Port 1').length, 0);
  assert.equal(byPortName('POD').length, 0, 'a short word needs the maker');
  // ranking ties: the model checked on hardware first
  const tis = DEVICES.filter((d) => /^access-virus-ti/.test(d.id)).map((entry) => ({ entry, def: null }));
  assert.equal(rank(tis, [])[0].entry.id, 'access-virus-ti2');
  assert.equal(checkedOnHardware({ id: 'access-virus-ti2' }), true);
  assert.equal(checkedOnHardware({ id: 'novation-supernova' }), false, 'validated in an emulator, not on hardware');
});
