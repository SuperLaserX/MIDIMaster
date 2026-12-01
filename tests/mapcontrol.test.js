// Mapping a control to a MIDI input (shell.mapControl, the hook a control's context menu calls): the mapping
// dialog with the parameter filled in; saved as the device's own mapping.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer, openDialog } from './helpers/fakedom.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

test('mapControl: a parameter mapped to a controller from its control', async () => {
  const { Shell } = await import('../js/shell/app.js');
  const jp = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const obj = jp.objects.find((o) => o.key === 'patch');
  const p = obj.params.find((x) => x.label === 'FLT CUTOFF FREQ');
  const shell = Object.create(Shell.prototype);
  shell.settings = { value: { inputs: { slots: [{ port: 'Keys', enabled: true }], mappings: [] } } };
  shell.inputs = { access: null, learn: null };
  const dev = { value: {}, update(v) { Object.assign(this.value, v); } };
  const g = { host: { device: dev }, entry: { model: 'JP-8080' }, mappableObjects: () => [obj] };
  const done = shell.mapControl(g, obj, p);
  await settle(3);
  assert.ok(openDialog(), 'the mapping dialog opens');
  await answer('Save');
  const m = await done;
  assert.deepEqual(m.target, { type: 'param', object: 'patch', param: p.key });
  assert.equal(dev.value.inputMappings.length, 1);
  // no controller chosen: nothing opens
  shell.settings.value.inputs.slots = [];
  assert.equal(shell.canMapControls(), false);
  assert.equal(await shell.mapControl(g, obj, p), null);
});
