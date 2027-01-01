// formDialog (js/core/ui/dom.js): a list in a question takes [value, label] and {value, label}. Until 2026-12-30 the first
// form gave empty lines, and every answer was the first place.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, openDialog } from './helpers/fakedom.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

const options = { pairs: [[0, 'Patch 1'], [5, 'Patch 6']], objects: [{ value: 0, label: 'Patch 1' }, { value: 5, label: 'Patch 6' }] };
for (const [kind, list] of Object.entries(options)) {
  test(`a list of ${kind}: texts shown, the value of the field selected`, async () => {
    const { formDialog } = await import('../js/core/ui/dom.js');
    formDialog('Store', [{ key: 'n', label: 'Patch', type: 'select', value: '5', options: list }]);
    await settle(2);
    const o = openDialog().findAll((e) => e.tagName === 'OPTION');
    assert.deepEqual(o.map((x) => x.textContent), ['Patch 1', 'Patch 6']);
    assert.deepEqual(o.map((x) => String(x.value ?? x.getAttribute('value'))), ['0', '5']);
    openDialog().remove();
  });
}
