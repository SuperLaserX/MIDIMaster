// Drum machine pad labels (js/devices/defs/drum-pads.js) and the DSI Tempest's use of them: its Beat Events page and
// Beat page name each pad as the Tempest's Beat Events rows do, the pad, "/", the Sound Type the Mixer gives it
// ("A1/Kick", its OS 1.5 routine 0x9D002CAC), with the sound's own name as secondary text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle } from './helpers/fakedom.js';
import { padLabel, padLabelEl } from '../js/devices/defs/drum-pads.js';
import def from '../js/devices/defs/dsi-tempest.js';
import * as B from '../js/devices/defs/dsi-tempest-beat.js';
import { setName } from '../js/devices/defs/dsi-tempest-sound.js';
import { BEAT } from '../js/devices/defs/dsi-tempest-beat-data.js';

test('padLabel: the pad and its sound type, the sound\'s own name kept as secondary text', () => {
  assert.deepEqual(padLabel('A1', 'Kick', 'Basic', { sep: '/' }), { label: 'A1/Kick', secondary: 'Basic', text: 'A1/Kick (Basic)' });
  assert.deepEqual(padLabel('A1', 'Kick', 'Basic'), { label: 'A1 Kick', secondary: 'Basic', text: 'A1 Kick (Basic)' }, 'a space by default');
  assert.deepEqual(padLabel('B16', 'Kick', ' kick  ', { sep: '/' }), { label: 'B16/Kick', secondary: '', text: 'B16/Kick' }, 'a name that only repeats the type is left out');
  assert.deepEqual(padLabel('A2', '', 'Fat Snare', { sep: '/' }), { label: 'A2/Fat Snare', secondary: '', text: 'A2/Fat Snare' }, 'no type: the sound\'s name');
  assert.deepEqual(padLabel('A3', 'Rim', ''), { label: 'A3 Rim', secondary: '', text: 'A3 Rim' });
  assert.deepEqual(padLabel('A4', null, undefined), { label: 'A4', secondary: '', text: 'A4' });
});

test('padLabelEl: the label, the sound\'s name in a muted span, both in the tooltip', () => {
  const restore = installFakeDom();
  try {
    const el = padLabelEl(padLabel('A1', 'Kick', 'Basic', { sep: '/' }), 'td', { style: 'color: red' });
    assert.equal(el.tagName, 'TD');
    assert.equal(el.textContent, 'A1/Kick Basic');
    assert.equal(el.getAttribute('title'), 'A1/Kick (Basic)');
    assert.equal(el.getAttribute('style'), 'color: red');
    const muted = el.findAll((e) => e.classList.contains('muted'));
    assert.deepEqual(muted.map((e) => e.textContent), [' Basic']);
    assert.equal(padLabelEl(padLabel('A2', 'Snare', '')).findAll((e) => e.classList.contains('muted')).length, 0, 'no secondary text: no span');
  } finally { restore(); }
});

// a beat whose pads have known Sound Types and sound names
const TYPES = BEAT[0x26].texts;
function knownBeat() {
  const d = B.initBeat();
  const at = (s) => B.PAD_AT + B.PAD_SIZE * s + B.P.type;
  for (let s = 0; s < 32; s++) d[at(s)] = s % 31;
  d[at(0)] = TYPES.indexOf('Kick'); d[at(3)] = TYPES.indexOf('Snare'); d[at(17)] = TYPES.indexOf('Shaker');
  const name = (s, t) => { const snd = B.beatSound(d, s); setName(snd, t); return B.setBeatSound(d, s, snd); };
  let out = name(0, 'Deep Kick');
  out = B.withEvents(out, [{ step: 0, w: B.newEvent(0) }, { step: 3, w: B.newEvent(3, 90) }, { step: 9, w: B.newEvent(17, 70) }]);
  return out;
}

test('Tempest: pads named as its Beat Events rows name them ("A1/Kick"), following the Mixer\'s Sound Type', () => {
  const d = knownBeat();
  assert.equal(B.padType(d, 0), 0);
  assert.deepEqual(B.padLabelOf(d, 0), { label: 'A1/Kick', secondary: 'Deep Kick', text: 'A1/Kick (Deep Kick)' });
  assert.deepEqual(B.padLabelOf(d, 3), { label: 'A4/Snare', secondary: 'Basic', text: 'A4/Snare (Basic)' });
  assert.equal(B.padLabelOf(d, 17).label, 'B2/Shaker');
  // the Mixer's Sound Type control changes the label
  const typeParam = def.objects.find((o) => o.key === 'beat').params.find((p) => p.key === 'pad3_type');
  typeParam.set(d, TYPES.indexOf('Clap'));
  assert.equal(B.padLabelOf(d, 3).label, 'A4/Clap');
  // the Beat page's sound lists
  const choices = B.padChoices(d);
  assert.equal(choices.length, 32);
  assert.deepEqual(choices[0], { value: '0', label: 'A1/Kick (Deep Kick)' });
  assert.equal(choices[31].label, `B16/${TYPES[31 % 31]} (Basic)`);
  // the Note FX grid shows each pad's Sound Type above its four slots
  const notefx = def.objects.find((o) => o.key === 'beat').groupInfo['Note FX'].pattern({ data: d });
  assert.equal(notefx.lanes[0].label, 'Sound Type');
  assert.equal(notefx.lanes[0].names[notefx.lanes[0].steps[3].get(d)], 'Clap');
});

test('Tempest Beat Events page: rows, the selected note, the note list and the tooltips name pads "A1/Kick", and follow a Sound Type change', async () => {
  const restore = installFakeDom();
  try {
    const { eventsView } = await import('../js/devices/defs/dsi-tempest-events-view.js');
    const listeners = {};
    const g = {
      def, entry: { model: 'Tempest' }, objectData: { beat: knownBeat() },
      on: (ev, fn) => { (listeners[ev] ??= []).push(fn); return () => {}; },
      setObjectData(key, d) { this.objectData[key] = d; for (const fn of listeners.object || []) fn(key); },
      error: (err) => { throw err; },
    };
    const root = document.createElement('div');
    const view = eventsView(root, g);
    const rows = root.findAll((e) => e.classList.contains('tev-label'));
    assert.equal(rows.length, 32);
    assert.equal(rows[0].textContent, 'A1/Kick Deep Kick');
    assert.equal(rows[0].getAttribute('title'), 'A1/Kick (Deep Kick)');
    assert.equal(rows[0].findAll((e) => e.classList.contains('muted'))[0].textContent, ' Deep Kick', 'the sound\'s name muted');
    assert.equal(rows[3].textContent, 'A4/Snare Basic');
    assert.equal(rows[17].textContent, 'B2/Shaker Basic');
    const titles = root.findAll((e) => e.tagName === 'TITLE').map((e) => e.textContent);
    assert.deepEqual(titles, ['A1/Kick (Deep Kick), 1.1.1, velocity 100', 'A4/Snare (Basic), 1.2.1, velocity 90', 'B2/Shaker (Basic), 1.4.1, velocity 70']);
    const listCells = root.findAll((e) => e.tagName === 'TD' && e.getAttribute('title'));
    assert.deepEqual(listCells.map((e) => e.textContent), ['A1/Kick Deep Kick', 'A4/Snare Basic', 'B2/Shaker Basic']);
    // pick the second note from the list: the card names its pad the same way
    root.findAll((e) => e.tagName === 'TR' && e.textContent.includes('A4/Snare'))[0].click();
    const head = root.findAll((e) => e.tagName === 'H2')[0];
    assert.equal(head.textContent, 'A4/Snare Basic at 1.2.1');
    assert.equal(head.getAttribute('title'), 'A4/Snare (Basic)');
    // the Mixer page changes A4's Sound Type (in place, as the Beat page's controls do); the page shows it when redrawn
    const typeParam = def.objects.find((o) => o.key === 'beat').params.find((p) => p.key === 'pad3_type');
    typeParam.set(g.objectData.beat, TYPES.indexOf('Clap'));
    g.setObjectData('beat', g.objectData.beat);
    await settle(1);
    assert.equal(root.findAll((e) => e.classList.contains('tev-label'))[3].textContent, 'A4/Clap Basic');
    assert.equal(root.findAll((e) => e.tagName === 'H2')[0].textContent, 'A4/Clap Basic at 1.2.1');
    assert.ok(root.findAll((e) => e.tagName === 'TITLE').some((e) => e.textContent.startsWith('A4/Clap (Basic)')));
    // a fresh page (opened after the Mixer change) reads the beat as it is
    const root2 = document.createElement('div');
    eventsView(root2, g).destroy();
    assert.equal(root2.findAll((e) => e.classList.contains('tev-label'))[3].textContent, 'A4/Clap Basic');
    view.destroy();
  } finally { restore(); }
});
