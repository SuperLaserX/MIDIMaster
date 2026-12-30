// The search of the front page (shell/finddevice.js): names typed with or without their signs, the best first, one wrong
// letter; the search line of the Head Library keeps the focus when the page draws its bar again.

import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceFinder, nearly } from '../js/shell/finddevice.js';
import { DEVICES } from '../js/devices/registry.js';
import { listedOnly } from '../js/devices/engines.js';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { searchItem, groupDevices } = await import('../js/shell/home.js');
const editors = listedOnly(DEVICES).filter((d) => d.openable && d.hasDef);
const find = deviceFinder(searchItem), names = (t) => [...(find(editors, t).rank ?? new Map()).keys()].map((d) => d.model);

test('every editor is found by its name as written, without its signs and without its spaces, and stands first', () => {
  for (const d of editors) {
    for (const text of [d.model, d.model.replace(/[^\p{L}\p{N}+ ]/gu, ''), d.model.replace(/[^\p{L}\p{N}+]/gu, ''), `${d.maker} ${d.model}`]) {
      const { rank, near } = find(editors, text);
      assert.ok(rank.has(d) && !near, `${d.title}: "${text}"`);
    }
    const best = groupDevices([...find(editors, d.model).rank.keys()], 'type', find(editors, d.model).rank)[0].devices[0];
    assert.equal(find(editors, d.model).rank.get(best), 5, d.title);
  }
});

test('the other ways to look: the maker, the kind, the family; no text finds everything', () => {
  assert.equal(find(editors, '').rank, null);
  assert.equal(find(editors, ' - ').rank, null);
  assert.ok(names('drum machine').length > 40);
  assert.ok(names('fm').includes('DX7'));
  assert.ok(names('s-1').length < 30 && names('s-1').includes('S-1'), names('s-1').join());
  // (the SYSTEM-8 holds a JUNO-106 and a JUNO-60: found after every Juno)
  assert.deepEqual([...new Set(names('roland juno').map((n) => /juno/i.test(n)))], [true, false]);
  assert.deepEqual(names('roland juno').filter((n) => !/juno/i.test(n)), ['SYSTEM-8']);
});

test('a letter wrong, missing or swapped still finds the device, and only when nothing fits', () => {
  for (const [text, model] of [['yamha dx7', 'DX7'], ['oberhiem', 'Matrix-1000'], ['prophte', 'Prophet-5'], ['rolnad jv', 'JV-1080'], ['wavestaton', 'Wavestation']]) {
    const r = find(editors, text);
    assert.ok(r.near, text);
    assert.ok([...r.rank.keys()].some((d) => d.model === model), `${text}: ${[...r.rank.keys()].map((d) => d.model).slice(0, 9)}`);
  }
  assert.equal(find(editors, 'juno').near, false);
  assert.equal(find(editors, 'zzzzzz').rank.size, 0);
  assert.equal(find(editors, 'dx77').rank.size, 0, 'a number is never guessed');
  assert.ok(nearly('yamha', 'yamaha') && nearly('oberhiem', 'oberheim') && !nearly('korg', 'moog') && !nearly('bass', 'virus'));
});

test('a search line that is drawn again keeps the focus and the cursor', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { filterBar } = await import('../js/core/ui/mainlib.js');
    const rows = [{ id: 'a', name: 'Pad', device: 'yamaha-dx7', model: 'DX7', kind: 'voice' }], f = {};
    const line = (bar) => bar.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'search')[0];
    let q2 = null, at = null, on = null;
    const q1 = line(filterBar(rows, f, () => {
      q2 = line(filterBar(rows, f, () => {}));
      Object.defineProperty(q1, 'isConnected', { value: false });
      q2.focus = () => { on = q2; }; q2.setSelectionRange = (a) => { at = a; };
    }));
    document.activeElement = q1; q1.value = 'pa'; q1.selectionStart = 1;
    q1.dispatchEvent(new Event('input'));
    assert.equal(f.q, 'pa');
    assert.ok(q2 && on === q2, 'the new line has the focus');
    assert.equal(at, 1);
    document.activeElement = null; on = null; q2 = null; // the text is changed by something else than typing
    Object.defineProperty(q1, 'selectionStart', { value: 2 });
    q1.dispatchEvent(new Event('input'));
    assert.equal(on, null);
  } finally { restore(); }
});
