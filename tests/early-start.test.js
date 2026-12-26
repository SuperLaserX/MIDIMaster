// The start of the page: what is drawn before the device list is loaded (js/shell/early.js), the planned devices after
// the first paint (js/shell/home.js), and which files the first page waits for.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { installFakeDom } from './helpers/fakedom.js';
import { earlyContent } from '../js/shell/early.js';
import { homeView, keepStartCards, loadPlanned } from '../js/shell/home.js';
import { rememberDevice, setPinned, startCards, Settings } from '../js/core/settings.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const kept = new Map();
let restore, had;
before(() => {
  restore = installFakeDom();
  had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
});
after(() => { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; restore(); });

/** The files a page script waits for: the static imports, and theirs. */
function waitsFor(entry) {
  const seen = new Set(), todo = [resolve(root, entry)];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of readFileSync(f, 'utf8').matchAll(/^\s*(?:import|export)\s(?:[^'"`;]*?\sfrom\s*)?['"](\.[^'"]+)['"]/gm)) todo.push(resolve(dirname(f), m[1]));
  }
  return [...seen].map((f) => f.slice(root.length + 1).replaceAll('\\', '/'));
}

test('the start: the first content needs only small files, the first page not the researched list nor the Head Library', () => {
  const early = waitsFor('js/shell/early.js');
  assert.ok(early.length <= 6, early.join(', '));
  assert.ok(!early.some((f) => /devices\//.test(f)), 'no device file');
  const main = waitsFor('js/main.js');
  for (const f of ['js/devices/researched.js', 'js/shell/planned.js', 'js/shell/mainlibrary.js', 'js/core/mainlib/importers.js']) assert.ok(!main.includes(f), `${f} loads after the first paint`);
  const html = readFileSync(resolve(root, 'index.html'), 'utf8');
  assert.ok(html.indexOf('js/shell/early.js') < html.indexOf('js/core/ui/wa.js') && html.indexOf('js/shell/early.js') > 0, 'the first script');
});

test('before the device list: recent and pinned devices and Continue from what the browser keeps', () => {
  kept.clear();
  assert.deepEqual(earlyContent('#/'), { counts: '', pinned: [], recent: [], go: null });
  rememberDevice('yamaha-dx7'); rememberDevice('korg-m1'); setPinned('roland-jp8080', true);
  keepStartCards('2 devices with an editor.');
  new Settings().device('korg-m1', {}).update({ input: 'In', output: 'Out', lastPage: 'program', lastPageLabel: 'Program' });
  const c = earlyContent('');
  assert.deepEqual(c.recent.map((d) => d.model), ['M1', 'DX7']);
  assert.equal(c.recent[0].maker, 'Korg');
  assert.equal(c.pinned.length, 1);
  assert.equal(c.counts, '2 devices with an editor.');
  assert.deepEqual(c.go, { id: 'korg-m1', hash: '#/d/korg-m1/program', text: 'Continue: M1, Program' });
  // the page of a device says which one opens; the other pages keep the line of index.html
  assert.deepEqual(earlyContent('#/d/korg-m1/program'), { opening: 'M1' });
  assert.deepEqual(earlyContent('#/d/unknown'), { opening: '' });
  assert.equal(earlyContent('#/settings'), null);
  assert.deepEqual(earlyContent('', { ux: { start: 'open', resumeLastPage: true } }), { opening: 'M1' });
  // what is kept can be broken: nothing is drawn from it
  kept.set('midimaster.startCards', '[1]');
  assert.deepEqual(earlyContent('#/').recent, []);
  assert.deepEqual(startCards(), { counts: '', cards: {} });
});

test('front page: the editors at once, the planned devices and the counts when their list is here', async () => {
  kept.clear();
  const page = document.createElement('div');
  const has = (c) => page.findAll((e) => e.classList.contains(c)).length;
  const saved = globalThis.requestAnimationFrame;
  let paint = null;
  globalThis.requestAnimationFrame = (fn) => { paint = fn; return 1; };
  const hold = Object.getOwnPropertyDescriptor(page, 'isConnected');
  if (!hold) Object.defineProperty(page, 'isConnected', { value: true });
  try {
    const v = homeView(page, { on: () => () => {}, go() {} });
    const cards = has('dev-card');
    assert.ok(cards > 100, 'the editors');
    assert.equal(has('dev-row'), 0);
    assert.match(page.textContent, /Loading the planned devices/);
    assert.ok(paint, 'the list is asked for after the first paint');
    paint();
    await new Promise((r) => setTimeout(r, 0));
    await loadPlanned();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(has('dev-card'), cards);
    assert.ok(has('dev-row') > 500, 'the planned devices');
    assert.match(page.textContent, /\d+ devices with an editor\. \d+ devices planned\./);
    assert.ok(!/Loading the planned/.test(page.textContent));
    v.destroy();
  } finally { globalThis.requestAnimationFrame = saved; }
});
