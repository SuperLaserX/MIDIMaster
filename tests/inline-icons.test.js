// Small icons beside a word in our own texts (js/core/ui/inline-icons.js): "Press {up} UP" shows an arrow before
// "UP". The text stays complete without the icon, tooltips get plain text, and nothing ever becomes HTML.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { rich, plainIcons, hasIcons, inlineIcon, INLINE_ICONS } from '../js/core/ui/inline-icons.js';

const NAMES = ['up', 'down', 'left', 'right', 'plus', 'minus', 'play', 'stop', 'record', 'pause', 'power', 'enter', 'turn'];

test('the names of the guide, each with a drawing', () => {
  assert.deepEqual(Object.keys(INLINE_ICONS), NAMES);
  for (const [name, [d, filled, plain]] of Object.entries(INLINE_ICONS)) {
    assert.match(d, /^M[\d\sMLHVCSQTAZmlhvcsqtaz.,-]+$/, name);
    assert.equal(typeof filled, 'boolean', name);
    assert.ok(typeof plain === 'string' && plain.length <= 1, `${name}: one plain character or none`);
  }
});

test('rich(): the icon beside its word, hidden from screen readers; the text reads without the markup', () => {
  const restore = installFakeDom();
  try {
    assert.equal(rich('Press WRITE.'), 'Press WRITE.', 'a text without markup is given back as it is');
    assert.equal(rich(null), null);
    const box = document.createElement('div');
    box.append(rich('Press {up} UP, then PAGE {right} twice.'));
    assert.equal(box.textContent, 'Press UP, then PAGE twice.');
    const icons = box.findAll((e) => e.classList.contains('ii'));
    assert.deepEqual(icons.map((e) => e.className), ['ii ii-up', 'ii ii-right']);
    for (const ic of icons) {
      assert.equal(ic.getAttribute('aria-hidden'), 'true');
      assert.equal(ic.textContent, '', 'no text of its own');
      assert.equal(ic.firstChild.tagName, 'SVG');
    }
    // the icon and its word stay on one line
    const pairs = box.findAll((e) => e.classList.contains('ii-word'));
    assert.deepEqual(pairs.map((e) => e.textContent), ['UP,', 'twice.']);
    // an icon at the end of a text goes with the word before it
    const end = document.createElement('div');
    end.append(rich('Hold PLAY {play}'));
    assert.equal(end.textContent, 'Hold PLAY');
    assert.equal(end.findAll((e) => e.classList.contains('ii-after')).length, 1);
  } finally { restore(); }
});

test('unknown names and other braces stay as typed; nothing becomes HTML', () => {
  const restore = installFakeDom();
  try {
    for (const t of ['Value {x} of {y}', '{UP}', '{ up }', '{sideways}', '{Up}', '<b>{bold}</b> <img src=x onerror=alert(1)>']) {
      assert.equal(hasIcons(t), false, t);
      assert.equal(rich(t), t);
      assert.equal(plainIcons(t), t);
    }
    const box = document.createElement('div');
    box.append(rich('<b>Press</b> {stop} STOP <script>x</script>'));
    assert.equal(box.textContent, '<b>Press</b> STOP <script>x</script>', 'tags are text');
    assert.deepEqual(box.findAll(() => true).map((e) => e.tagName), ['SPAN', 'SPAN', 'SVG', 'PATH'], 'only the icon\'s own elements');
    assert.equal(inlineIcon('nothing'), null);
  } finally { restore(); }
});

test('plainIcons(): plain text for tooltips', () => {
  assert.equal(plainIcons('Press {up} UP or {down} DOWN.'), 'Press ↑ UP or ↓ DOWN.');
  assert.equal(plainIcons('Switch the unit off {power}, then on.'), 'Switch the unit off, then on.', 'no plain symbol: the word says it');
  assert.equal(plainIcons('{play} PLAY'), '▶ PLAY');
  assert.equal(plainIcons(undefined), undefined);
});

test('the Connect page box and notes take the markup; the unit\'s own name and value do not', async () => {
  const restore = installFakeDom();
  try {
    const { unitSetupBox } = await import('../js/devices/generic/unit-setup.js');
    const { shortNote } = await import('../js/core/ui/dom.js');
    const box = unitSetupBox({ unitSetup: [{ name: 'Exclusive {up}', value: '{plus}1', where: 'GLOBAL, then PAGE {right} twice', need: 'Store {record} REC.', required: true, more: 'Press {enter} ENTER.' }] });
    assert.ok(box.textContent.includes('Exclusive {up}') && box.textContent.includes('{plus}1'), 'name and value as written');
    assert.ok(box.textContent.includes('GLOBAL, then PAGE twice') && box.textContent.includes('Needed for Store REC.') && box.textContent.includes('Press ENTER.'));
    assert.deepEqual(box.findAll((e) => e.classList.contains('ii')).map((e) => e.className), ['ii ii-right', 'ii ii-record', 'ii ii-enter']);

    const note = shortNote('Press {minus} DEC to go back.');
    assert.equal(note.textContent, 'Press DEC to go back.');
    assert.equal(note.findAll((e) => e.classList.contains('ii-minus')).length, 1);
    // a long note: first sentence, the rest behind "More", icons in both
    const long = shortNote(`Press {up} UP to go to the next bank of the unit. ${'The unit keeps the sound until you switch it off. '.repeat(3)}Press {down} DOWN to go back.`);
    assert.equal(long.tagName, 'DETAILS');
    assert.equal(long.findAll((e) => e.tagName === 'SUMMARY')[0].textContent, 'Press UP to go to the next bank of the unit.');
    assert.equal(long.findAll((e) => e.classList.contains('ii')).length, 2);
  } finally { restore(); }
});
