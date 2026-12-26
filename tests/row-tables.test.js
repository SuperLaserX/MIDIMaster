// Equal cards of a section as one table (views/editor.js rowsCard, sections: {rows}): the Krome's Track View and RPPR.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { loadDef } from '../js/devices/registry.js';

const restore = installFakeDom();
test.after(() => restore());
const { editorView } = await import('../js/devices/generic/views/editor.js');

const P = (key, label, group, offset, more = {}) => ({ key, label, group, section: 'v', offset, min: 0, max: 2, options: [[0, 'A'], [1, 'B'], [2, 'C']], ...more });
const object = () => ({
  key: 'song', label: 'Song', size: 8, init: () => new Uint8Array(8), sections: [{ key: 'v', label: 'View', rows: { match: /^Row \d/, title: 'Rows', head: 'Row' } }],
  params: [P('all', 'Scale', 'View', 0), P('a1', 'Track', 'Row 1', 1), P('b1', 'Shows', 'Row 1', 2), P('a2', 'Track', 'Row 2', 3), P('b2', 'Shows', 'Row 2', 4), P('a3', 'Track', 'Row 3', 5), P('n3', 'Names', 'Row 3', 6)],
});
function show(obj, ux = {}) {
  const g = Object.assign(new Emitter(), {
    host: { shell: { ux } }, def: { objects: [obj] }, entry: { model: 'Test' }, ctx: { deviceId: 0, channel: 0 }, objectData: { song: obj.init() }, slotNames: {}, loadedKeys: new Set(['song']), loading: new Set(), setBusy() {},
    error: (e) => { throw e; }, connected: false, client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.emit('object', key); }, setSlotName() {},
  });
  const el = document.createElement('div');
  editorView(el, g, { autoFetch: false }, obj);
  return { g, el, cards: () => el.findAll((e) => e.attributes?.['data-card'] !== undefined || e.dataset?.card !== undefined).map((e) => e.getAttribute('data-card')) };
}

test('the rows of a section are one card with a table; what is not a row keeps its card', async () => {
  const { g, el, cards } = show(object());
  await settle();
  assert.deepEqual(cards(), ['View', 'Rows']);
  const table = el.findAll((e) => e.classList?.contains('rows-table'))[0], rows = table.findAll((e) => e.tagName === 'TR');
  assert.deepEqual(rows[0].findAll((e) => e.tagName === 'TH').map((e) => e.textContent), ['Row', 'Track', 'Shows', 'Names']);
  assert.equal(rows.length, 4);
  assert.equal(rows[3].findAll((e) => e.tagName === 'TD')[1].textContent, '', 'a row without this setting');
  const sel = rows[2].findAll((e) => e.tagName === 'SELECT')[0];
  sel.value = '2'; sel.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(g.objectData.song[3], 2, 'a change goes to the setting of its row');
});

test('the switch gives the cards back', async () => {
  const { cards } = show(object(), { rowTables: false });
  await settle();
  assert.deepEqual(cards(), ['View', 'Row 1', 'Row 2', 'Row 3']);
});

test('the Krome: the settings of a row have the same names in every card that becomes a row', async () => {
  const song = (await loadDef('korg-krome')).objects.find((o) => o.key === 'song');
  for (const [key, count, most] of [['Track View', 17, 6], ['RPPR', 72, 6]]) {
    const s = song.sections.find((x) => x.key === key), groups = new Map();
    for (const p of song.params) if (p.section === key && s.rows.match.test(p.group)) groups.set(p.group, [...(groups.get(p.group) ?? []), p.label]);
    assert.equal(groups.size, count, key);
    assert.equal(new Set([...groups.values()].flat()).size, most, key);
    for (const labels of groups.values()) assert.equal(new Set(labels).size, labels.length, 'one setting for each column');
  }
});
