// A knob turned on the unit: its controllers reach the open page (views/editor.js, transport event 'midi'), and no
// editor's receive() fails on one or answers with data of another size.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { testByDefs } from './helpers/bydefs.js';
import { loadDef } from '../js/devices/registry.js';
import { editorView } from '../js/devices/generic/views/editor.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function page(extra = {}, loaded = false) {
  const obj = { key: 'patch', label: 'Patch', size: 2, init: () => new Uint8Array(2), layout: [{ group: 'A' }],
    params: [{ key: 'a', label: 'Level', group: 'A', offset: 0, min: 0, max: 127 }], sendParam: () => null,
    // changes the data it gets, as some editors do
    receive: (raw, d) => { if ((raw[0] & 0xf0) !== 0xb0 || raw[1] !== 7) return null; d[0] = raw[2]; return d; }, ...extra };
  const heard = [], gone = [];
  const g = { def: { objects: [obj] }, entry: { id: 'dev', model: 'Test' }, ctx: {}, objectData: {}, loadedKeys: new Set(loaded ? ['patch'] : []), unitHolds: new Set(), loading: new Set(), connected: true,
    on: () => () => {}, client: { on() {}, off() {}, sendNow() {}, send: async () => {} }, transport: { on: (n, f) => { heard.push([n, f]); return () => gone.push(n); } },
    setBusy() {}, error: (e) => { throw e; }, host: { shell: {} } };
  const root = document.createElement('div'); document.body.append(root);
  const view = editorView(root, g, { autoFetch: false }, obj);
  return { g, view, gone, midi: (b) => heard.filter(([n]) => n === 'midi').forEach(([, f]) => f(Uint8Array.from(b))) };
}

test('controllers from the unit change the open page', async () => {
  const p = page();
  for (let v = 1; v <= 100; v++) p.midi([0xb0, 7, v]);
  p.midi([0x90, 7, 5]); p.midi([0xb0, 8, 5]);
  assert.equal(p.g.objectData.patch[0], 100);
  await wait(120);
  p.view.destroy?.();
  if (p.view.destroy) assert.ok(p.gone.includes('midi'), 'the page stops listening when it closes');
});

test('a page that can be read takes no controllers before its first read, none during a dump', () => {
  const a = page({ fetch: async () => new Uint8Array(2) }); a.midi([0xb0, 7, 9]); assert.equal(a.g.objectData.patch[0], 0);
  const b = page({ fetch: async () => new Uint8Array(2) }, true); b.midi([0xb0, 7, 9]); assert.equal(b.g.objectData.patch[0], 9);
  b.g.client.hold = 'a dump runs'; b.midi([0xb0, 7, 10]); assert.equal(b.g.objectData.patch[0], 9);
});

testByDefs(import.meta.url, 'every receive() takes any controller and program change', async (_t, ids) => {
  let pages = 0; const bad = [];
  for (const id of ids) {
    const def = await loadDef(id), channel = def.defaultChannel ?? 0;
    for (const o of def.objects || []) {
      if (!o.receive) continue;
      let d; const ctx = { channel, settings: {}, objectData: {}, def };
      try { d = o.init(ctx); } catch { continue; }
      let hit = false;
      for (let c = 0; c < 128; c++) for (const raw of [[0xc0 | channel, c], ...[0, 1, 64, 127].map((v) => [0xb0 | channel, c, v])]) {
        try {
          const r = o.receive(Uint8Array.from(raw), Uint8Array.from(d), ctx);
          if (r) { hit = true; if (r.length !== d.length) bad.push(`${id} ${o.key} ${raw}: ${r.length} bytes, not ${d.length}`); }
        } catch (e) { bad.push(`${id} ${o.key} ${raw}: ${e.message}`); }
      }
      if (hit) pages++;
    }
  }
  assert.deepEqual(bad.slice(0, 10), []);
  return { pages };
}, { total: (r) => assert.ok(r.pages >= 140, `${r.pages} pages follow the unit's knobs`) });
