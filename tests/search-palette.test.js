// The search over everything (Ctrl+K): the matcher, the box, the settings of a definition and the way to a control
// (js/core/ui/palette.js, js/shell/search.js, js/devices/generic/search.js).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { plain, queryOf, score, findItems, foundAs, openPalette, paletteOpen } from '../js/core/ui/palette.js';
import { settingsIndex } from '../js/devices/generic/search.js';
import { searchItems, settingItems, goSetting } from '../js/shell/search.js';
import { showControl } from '../js/core/ui/found.js';
import { DEVICES, getDevice, loadDef } from '../js/devices/registry.js';
import { listedOnly } from '../js/devices/engines.js';

let restore;
const kept = new Map();
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
before(() => {
  restore = installFakeDom();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
});
after(() => { restore(); if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });

const item = (label, more = {}) => ({ group: 'Settings', label, ...more });
const fits = (it, q) => score(it, queryOf(q));

test('matching: every word, any order, in the label, the place or the key; the better the fit the higher', () => {
  assert.equal(plain('  Résonance / VCF-2 '), 'resonance vcf 2');
  const cut = () => item('Cutoff', { where: 'Patch > Tone 1 > TVF', words: 'tvf Cutoff Freq' });
  assert.equal(fits(cut(), 'cutoff'), 5);
  assert.equal(fits(cut(), 'CUT'), 4);
  assert.equal(fits(cut(), 'cut off'), 5);
  assert.equal(fits(cut(), 'tvf cutoff'), 1);
  assert.equal(fits(cut(), 'tone 1 cutoff'), 1);
  assert.equal(fits(cut(), 'tone 2 cutoff'), 0);
  assert.equal(fits(cut(), ''), 0);
  assert.equal(fits(item('Filter 1 cutoff'), 'cutoff filter'), 3);
  assert.equal(fits(item('Prefilter'), 'filter'), 2);
  assert.equal(fits(item('Chorus 21'), 'chorus 1'), 0, 'one character is the start of a word');
  const mc = item('Roland MC-303', { names: ['MC-303'] });
  for (const q of ['mc303', 'MC-303', 'mc 303', 'roland mc-303']) assert.equal(fits(mc, q), 5, q);
});

test('groups: the group with the best item first, then the order given; what is near goes first; the rest is counted', () => {
  const items = [
    ...Array.from({ length: 5 }, (_, i) => item('Level', { where: `Tone ${i + 1}`, near: i === 3 })),
    { group: 'Pages', label: 'Levels of all parts' }, { group: 'Devices', label: 'Level' },
  ];
  const got = findItems(items, 'level', { order: ['Pages', 'Settings', 'Devices'], limits: { Settings: 2 } });
  assert.deepEqual(got.map((g) => g.group), ['Settings', 'Devices', 'Pages']);
  assert.deepEqual(got[0].items.map((x) => x.where), ['Tone 4', 'Tone 1']);
  assert.equal(got[0].more, 3);
});

test('the box: results as the words come, the arrow keys, Enter runs the choice after the box is closed', () => {
  const ran = [];
  let asked = 0;
  const run = (name) => () => ran.push([name, !!paletteOpen()]);
  const box = openPalette({
    now: [{ group: 'Pages', label: 'Program', run: run('Program') }, { group: 'Devices', label: 'Another', typed: true, run: run('Another') }],
    later: () => { asked += 1; return [item('Cutoff', { run: run('Cutoff') }), item('Cutoff key track', { run: run('track') })]; },
    order: ['Pages', 'Settings', 'Devices'],
  });
  assert.deepEqual(box.results().map((x) => x.label), ['Program'], 'nothing typed: no settings, no long list');
  assert.equal(asked, 0);
  const type = (v) => { box.input.value = v; for (const f of box.input.listeners.input) f({}); };
  const key = (k) => { const ev = { type: 'keydown', key: k, preventDefault() {}, stopPropagation() {} }; for (const f of box.dialog.listeners.keydown) f(ev); };
  type('cut'); type('cutoff');
  assert.equal(asked, 1, 'the settings are asked for once');
  assert.deepEqual(box.results().map((x) => x.label), ['Cutoff', 'Cutoff key track']);
  const options = box.list.findAll((e) => e.attributes.role === 'option');
  assert.equal(options[0].getAttribute('aria-selected'), 'true');
  assert.equal(box.input.getAttribute('aria-activedescendant'), options[0].id);
  key('ArrowDown');
  assert.equal(box.input.getAttribute('aria-activedescendant'), options[1].id);
  key('ArrowDown'); key('ArrowUp');
  key('Enter');
  assert.deepEqual(ran, [['track', false]]);
  assert.equal(paletteOpen(), null);
  const again = openPalette({ now: [item('A')] });
  assert.equal(openPalette({}), again, 'one box at a time');
  again.input.value = 'zzz'; for (const f of again.input.listeners.input) f({});
  assert.equal(again.results().length, 0);
  assert.match(again.list.textContent, /Nothing found/);
  again.close();
});

test('the settings of a definition: page, tab and card; what does not apply now and the name are left out', () => {
  const def = { objects: [{
    key: 'patch', sections: [{ key: 't1', label: 'Tone 1' }], nameField: { keys: ['n1'] }, init: () => [1],
    params: [
      { key: 'vcfCutoff', label: 'Cutoff', group: 'Filter', section: 't1' }, { key: 'gone', label: 'Gone', group: 'Filter', hidden: true },
      { key: 'n1', label: 'Name 1', group: 'Name' }, { key: 'fx1', label: 'Parameter 1', group: 'Effect', dynamic: (d) => ({ label: d[0] ? 'Depth' : 'Rate' }) },
      { key: 'fx2', label: 'Parameter 2', group: 'Effect', dynamic: () => ({ hidden: true }) },
    ] }, { key: 'other', params: [{ key: 'x', label: 'No page', group: 'X' }] }] };
  const got = settingsIndex(def, { pages: [{ key: 'patch', label: 'Patch' }] });
  assert.deepEqual(got.map((x) => [x.label, x.where, x.section]), [['Cutoff', 'Patch > Tone 1 > Filter', 't1'], ['Depth', 'Patch > Effect', undefined]]);
  assert.match(got[0].words, /vcf Cutoff/);
});

// What a person types, and what has to be the first setting (the card is part of the name: "Cutoff" in the card
// "Filter"; the makers' words "Fc", "Q", "VDF", "EG RATE 1", "OUTPUT LEVEL" are found by the plain ones). null: the
// device has no such setting; its MIDI channel is then the one of the Connect page.
const TYPED = {
  'yamaha-ex5': { 'filter cutoff': 'Voice > Element 1 > Filter 1: Fc', cutoff: 'Voice > Element 1 > Filter 1: Fc', resonance: 'Voice > Element 1 > Filter EG: Q', attack: 'Voice > Element 1 > Amplitude: AR/IHR', 'reverb level': 'Voice > Common > Reverb: Reverb Return', 'midi channel': 'Performance > Part 1 > MIDI: MIDI Ch', volume: 'Voice > Common > Voice: Voice Volume' },
  'korg-m1': { 'filter cutoff': 'Program > OSC1 / VDF1 / VDA1 > OSC1 VDF: Cutoff', resonance: null, attack: 'Program > OSC1 / VDF1 / VDA1 > OSC1 VDA EG: Attack time', 'midi channel': 'Combination > Timbre 1 > MIDI: MIDI channel', volume: 'Program > OSC1 / VDF1 / VDA1 > OSC1 VDA: Level' },
  'roland-jv2080': { 'filter cutoff': 'Patch > Tone 1 > Filter: Cutoff frequency', resonance: 'Patch > Tone 1 > Filter: Resonance', attack: 'Patch > Tone 1 > Amplifier: A-env time 1', 'reverb level': 'Patch > Common > Chorus, reverb and tempo: Reverb level', 'midi channel': 'Performance > Part 1 > Patch: Receive channel', volume: 'Patch > Common: Patch level' },
  'yamaha-dx7': { 'filter cutoff': null, attack: 'Voice > OP1 > OP1 EG: EG RATE 1', 'midi channel': null, volume: 'Voice > OP1 > OP1 Output and sensitivity: OUTPUT LEVEL' },
  'access-virus-ti2': { 'filter cutoff': 'Single > Filters > Filter 1: Filter 1 Cutoff', resonance: 'Single > Filters > Filter 1: Filter 1 Resonance', attack: 'Single > Envelopes > Amp Envelope: Attack', 'reverb level': 'Single > Effects > Reverb: Send', 'midi channel': 'Multi > Part 1: MIDI channel', volume: 'Single > Common > Patch Common: Patch Volume' },
};
const indexOf = async (id) => {
  const def = await loadDef(id);
  return settingsIndex(def, { pages: def.objects.map((o) => ({ key: o.key, label: o.page || o.label })) }).map((x) => ({ group: 'Settings', ...x }));
};
test('words a person types: the setting most people look for is the first', async () => {
  for (const [id, words] of Object.entries(TYPED)) {
    const items = await indexOf(id);
    for (const [q, want] of Object.entries(words)) {
      const x = findItems(items, q)[0]?.items[0];
      assert.equal(x ? `${x.where}: ${x.label}` : null, want, `${id}: ${q}`);
    }
  }
});

test('a run of the same setting comes after the single ones; the tab shown gives the first of a run', async () => {
  const items = await indexOf('yamaha-ex5');
  const fc = findItems(items, 'filter cutoff')[0].items[0];
  assert.equal(foundAs(fc, queryOf('filter cutoff')), 'cutoff', 'the list says why "Fc" is there');
  const twelve = findItems(items, 'filter cutoff', { limits: { Settings: 12 } })[0].items;
  assert.ok(twelve.every((x) => x.page === 'voice'), 'no setting of the VL page among the first');
  const runs = twelve.slice(0, 5).map((x) => x.series);
  assert.equal(new Set(runs).size, runs.length, 'the first five are five different settings');
  const jv = (await indexOf('roland-jv2080')).map((x) => ({ ...x, near: x.page === 'patch' && / Tone 3 /.test(x.where) }));
  assert.match(findItems(jv, 'cutoff')[0].items[0].where, /Tone 3/);
  assert.match(findItems(jv, 'tone 2 cutoff')[0].items[0].where, /Tone 2/, 'a number that is typed is kept to');
});

test('real definitions: every setting has a name, a page and a key that the page has', async () => {
  for (const id of ['korg-m1', 'roland-jv2080', 'yamaha-dx7', 'moog-minitaur', 'alesis-quadraverb', 'roland-mc303']) {
    const def = await loadDef(id);
    const pages = (def.objects || []).map((o) => ({ key: o.key, label: o.page || o.label })).concat(def.params?.length ? [{ key: 'params', label: 'Parameters' }] : []);
    const got = settingsIndex(def, { pages });
    assert.ok(got.length > 20, `${id}: ${got.length}`);
    for (const x of got) assert.ok(x.label && x.where && x.key !== undefined && pages.some((p) => p.key === x.page), `${id} ${x.key}`);
  }
});

/** A shell with what the search uses. */
function fakeShell(device) {
  const calls = [];
  const shell = {
    device, page: device ? device.instance.pages[1].key : 'home', onShellPage: !device, calls,
    view: device ? { actions: () => [{ label: 'Undo', run: () => calls.push('undo') }], focusParam: (...a) => calls.push(['focus', shell.page, ...a]) } : null,
    go: (hash) => calls.push(hash), focusPage: () => calls.push('focusPage'),
    showDevicePage: (p, params) => { calls.push(['page', p, params]); shell.page = p; shell.onShellPage = false; },
  };
  return shell;
}

test('no device open: "m1" finds the M1 first; a device that cannot be opened is not offered', () => {
  kept.set('midimaster.recent', JSON.stringify(['roland-jv2080']));
  const items = searchItems(fakeShell(null));
  const devices = items.filter((x) => x.group === 'Devices');
  assert.equal(devices.length, listedOnly(DEVICES).filter((d) => d.openable).length);
  const best = findItems(items, 'm1')[0].items[0];
  assert.equal(best.label, getDevice('korg-m1').title);
  assert.ok(!items.some((x) => x.group === 'Application' && x.label === 'All devices'), 'not the page that is shown');
  assert.equal(items.filter((x) => x.group === 'Devices' && !x.typed).every((x) => x.where), true, 'before typing: the recent ones and the pinned ones');
});

test('a device open: pages, actions and settings; a setting opens its page once and goes to the control', () => {
  const instance = {
    pages: [{ key: 'intro', label: 'Connect' }, { key: 'program', label: 'Program' }, { key: 'global', label: 'Global' }, { key: 'librarian', label: 'Branch Library' }], dumps: true,
    context: { viewState: { program: { section: 'b' } } },
    search: () => [{ label: 'Cutoff', page: 'program', key: 'cut', section: 'a' }, { label: 'Tune', page: 'global', key: 'tune' }, { label: 'Option', page: 'not-fitted', key: 'o' }],
  };
  const shell = fakeShell({ entry: getDevice('korg-m1'), instance });
  const items = searchItems(shell);
  assert.deepEqual(items.filter((x) => x.group === 'Actions').map((x) => x.label), ['Undo', 'Complete dump']);
  assert.ok(!items.some((x) => x.label === getDevice('korg-m1').title), 'not the device that is open');
  assert.equal(settingItems(shell).length, 2, 'not the settings of a page this unit does not have');
  const [cut, tune] = settingItems(shell);
  assert.equal(cut.near, false, 'another tab');
  cut.run();
  assert.deepEqual(shell.calls, [['focus', 'program', 'cut', 'a']], 'the page is shown already');
  shell.calls.length = 0;
  tune.run();
  assert.deepEqual(shell.calls, [['page', 'global', {}], ['focus', 'global', 'tune', undefined]]);
  shell.calls.length = 0;
  shell.onShellPage = true;
  goSetting(shell, { page: 'global', key: 'tune' });
  assert.equal(shell.calls.length, 2, 'from Settings the page opens again');
  items.find((x) => x.label === 'Complete dump').run();
  assert.deepEqual(shell.calls[2], ['page', 'librarian', { dump: true }], 'the dialog opens: nothing is sent before Start');
});

test('showControl: nothing for a control that is not there', () => {
  assert.equal(showControl(null), false);
  const el = document.createElement('div');
  assert.equal(showControl(el), true);
  assert.ok(el.classList.contains('found'));
});

test('an action that is off now says so and is not run', () => {
  let ran = 0;
  const box = openPalette({ now: [{ group: 'Actions', label: 'Undo', off: true, where: 'Not available now', run: () => { ran += 1; } }] });
  const [el] = box.list.findAll((e) => e.attributes.role === 'option');
  assert.equal(el.getAttribute('aria-disabled'), 'true');
  el.click();
  assert.equal(ran, 0);
  assert.ok(paletteOpen(), 'the box stays');
  box.close();
});
