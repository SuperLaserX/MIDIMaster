// "Set on the unit first" (def.unitSetup, js/devices/generic/unit-setup.js): the settings an editor needs that only the
// unit's own panel can make. Every editor lists them or is on the NONE list below; the box shows on the Connect page.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { installFakeDom } from './helpers/fakedom.js';

// Editors that need nothing set on the unit (or whose settings the editor makes itself over MIDI). A new editor either
// has a def.unitSetup or is added here after checking its device notes and firmware menus.
const NONE = new Set([
  'roland-e28', // fixed channels and device number; its panel has no MIDI setting
  'yamaha-dtxpro', // answers every device number; no switch for SysEx
  'yamaha-dtx502', // takes every device number; no switch for SysEx; every setting is on the Settings page
  'roland-kr1077', 'roland-kr377', // only their MIDI document is here: it names no setting of the panel
  'roland-vp550', // fixed channels; its manual has three settings, none for MIDI
  'novation-bassstation', // no manual and no program of the keyboard here: its settings are not known
  'korg-sv1', // it takes SysEx whatever its MIDI channel; no setting for it
  'korg-sv2', // the same: its messages carry no channel, the Global page sets the rest
  'roland-e70', // its manual prints no panel switch for GS mode; the GS reset button of the pages sets it
  'roland-ex50', // takes every channel after power-on, seen in its OS; nothing to set on the unit
  'roland-rd700nx', 'roland-rd300nx', // device ID always 17, everything else goes over MIDI
  'roland-rd800', 'roland-rd2000', 'roland-rd2000ex', // the same
  'oberheim-matrix1000', 'roland-mt32', 'roland-cm32l', 'roland-cm32p', 'roland-tr-8s', 'roland-tr-6s', 'roland-srv2000', 'roland-mv1',
  'moog-subharmonicon', // MIDI IN only, answers nothing; channel and transport go over MIDI, its panel has no menu for them
  'novation-supernova2', 'novation-nova', 'novation-nova2', // Memory protect: a button on the Global page
  'yamaha-tx7', 'yamaha-dx7s', 'yamaha-tx816',
  'sequential-sixtrak', 'sequential-max', 'sequential-prophet600', 'sequential-prophet600-gligli', 'sequential-prophetvs',
  'sequential-prophet2000', 'sequential-prophet2002',
  'alesis-d4', 'alesis-dm5', 'alesis-dmpro', 'alesis-wedge', 'alesis-midiverb4', 'alesis-microverb4', 'alesis-midiverb3',
  'art-multiverb-alpha2', 'art-multiverb-alpha2-se', 'art-multiverb-alpha-se',
  'arturia-microfreak', // its settings that matter (channels, Knob Send CCs) travel over MIDI
  'fractal-ax8', // its program has no switch for SysEx and no device ID, and presets are chosen by SysEx
  'boss-sl2', // its program has no switch for SysEx, and the device ID comes with the identity reply
  'boss-es8', // answers every device ID (7F), with every Link and Thru setting
  'boss-gx100', 'boss-gx10', // Roland's document fixes the device ID and names no switch for SysEx
  'waldorf-microq', 'waldorf-q', 'waldorf-qplus', // takes changes whatever its Ctl. receive says; every setting is on the Global page
  'waldorf-m', // takes every message as it comes; its own controllers are on when it leaves the factory
  'waldorf-pulse', 'waldorf-pulse-plus', 'waldorf-streichfett', // answer to every device ID (7F), nothing to switch on
  'yamaha-db50xg', 'yamaha-db60xg', // boards without a panel
  'ketron-sd2', // a box without a panel; it only receives
  'casio-ctk-6000', 'casio-ctk-7000', 'casio-ctk-6200', 'casio-ctk-7200', 'casio-at-3', 'casio-wk-3800', 'casio-px-575r', 'casio-mz-2000', 'casio-mz-x500', 'casio-ctk-4000', 'casio-ctk-4200', // a fixed device ID; their documents name no switch for SysEx
  'yamaha-seqtrak', // answers whatever its settings in its OS; every setting is on the Settings page
  'emu-proteus1000', 'emu-b3', 'emu-b3-128', 'emu-xtremelead1', 'emu-xtremelead1-128', 'emu-mophatt',
  'emu-mophatt-128', 'emu-planetearth', 'emu-planetearth-128', 'emu-virtuoso2000', 'emu-orbit3', 'emu-vintagepro',
  'emu-xl7', 'emu-mp7', 'emu-px7', 'emu-proteus2500', 'emu-pk6', 'emu-mk6', 'emu-xk6', 'ensoniq-halo',
  'emu-audity2000', 'emu-proteus2000', // (and the sixteen above) answer to every device ID (7F); their settings are all on the Setup page
  'roland-scc1', 'roland-scb55', // cards without a panel
  'creative-mb10', // no display, no settings of its own
  'korg-wavestation', 'korg-wavestation-ad', 'korg-wavestation-sr', // the editor sets Parameters and Memory Protect by MIDI
  'korg-rk100s', // no Memory Protect; the SysEx filter is on in its OS's own settings and has no known panel setting (docs/devices/korg-rk100s.md)
  'korg-ns5r', // no switch for SysEx; memory protect is on the Global page
  'akai-z4', // answers as it comes; every setting is on the Setup page
  'akai-s01', // answers as it comes, whatever its SysEx ID
  'akai-s5000', // answers as it comes, whatever its device ID
  'elektron-machinedrum', // answers every SysEx as it comes; controllers, clock and channels are on the Global page
  'roland-ae10', // answers as it comes: a fixed device ID, and no switch for SysEx in its OS
  'lexicon-lxp15', 'lexicon-lxp1', 'lexicon-lxp5', 'digitech-dsp128plus',
]);
// Known to need an entry, not written yet: take it off when its def.unitSetup exists.
const BACKLOG = new Set([]);

const FIELDS = { name: 50, value: 45, where: 90, need: 80, when: 30, more: 170 };

testByDefs(import.meta.url, 'every editor lists what must be set on the unit, or is known to need nothing', async (t, DEF_IDS) => {
  const { loadDef } = await import('../js/devices/registry.js');
  for (const id of DEF_IDS) {
    const { unitSetup: list } = await loadDef(id);
    const listed = NONE.has(id) || BACKLOG.has(id);
    assert.ok(list || listed, `${id}: give it a def.unitSetup (js/devices/generic/unit-setup.js), or add it to NONE when it needs nothing`);
    assert.ok(!(list && listed), `${id} has a def.unitSetup now: take it off the list in this test`);
  }
  return { ids: [...DEF_IDS] };
}, { total: ({ ids }) => { for (const id of [...NONE, ...BACKLOG]) assert.ok(ids.includes(id), `${id}: no such editor`); } });

testByDefs(import.meta.url, 'the entries: known fields, short texts, no setting twice', async (t, DEF_IDS) => {
  const { loadDef } = await import('../js/devices/registry.js');
  for (const id of DEF_IDS) {
    const { unitSetup: list } = await loadDef(id);
    if (!list) continue;
    assert.ok(Array.isArray(list) && list.length, `${id}: a list with entries (leave the field out for none)`);
    const seen = new Set();
    for (const x of list) {
      const at = `${id} "${x.name}"`;
      for (const k of ['name', 'value', 'need']) assert.ok(x[k], `${at}: ${k}`);
      for (const [k, v] of Object.entries(x)) {
        if (k === 'required') { assert.equal(v, true, `${at}: required is true or left out`); continue; }
        assert.ok(FIELDS[k], `${at}: unknown field ${k}`);
        assert.ok(typeof v === 'string' && v.trim() === v && v, `${at}: ${k} is a text`);
        // the limits count the text as shown: an icon's markup ("{up} ", js/core/ui/inline-icons.js) is not text
        const shown = v.replace(/\{[a-z]+\} ?/g, '');
        assert.ok(shown.length <= FIELDS[k], `${at}: ${k} shows ${shown.length} characters, at most ${FIELDS[k]}`);
      }
      assert.match(x.need, /[.]$/, `${at}: need is a line ending with a full stop`);
      const key = x.name.toLowerCase();
      assert.ok(!seen.has(key), `${at}: listed twice`);
      seen.add(key);
    }
  }
});

test('the box: required first, then "For some functions"; none for a device that needs nothing', async () => {
  const restore = installFakeDom();
  try {
    const { unitSetupBox, setupHint } = await import('../js/devices/generic/unit-setup.js');
    const def = { unitSetup: [
      { name: 'Memory Protect', value: 'Off', need: 'Store.' },
      { name: 'Exclusive', value: 'On', where: 'GLOBAL, page 2', need: 'Everything.', required: true, when: 'over DIN', more: 'On from the factory.' },
    ] };
    const box = unitSetupBox(def);
    const text = box.textContent;
    const order = ['Set on the unit first', 'Exclusive', 'On', 'over DIN', 'GLOBAL, page 2', 'Everything.', 'For some functions', 'Memory Protect', 'Off', 'Store.'];
    let from = 0;
    for (const t of order) { const i = text.indexOf(t, from); assert.ok(i >= 0, `"${t}" in its place`); from = i + t.length; }
    assert.equal(box.findAll((e) => e.tagName === 'DETAILS').length, 1, 'only the entry with details has "More"');
    assert.match(setupHint(def), /Set on the unit first/);

    const only = unitSetupBox({ unitSetup: [def.unitSetup[0]] });
    assert.equal(only.findAll((e) => e.tagName === 'UL').length, 1);
    assert.equal(setupHint({ unitSetup: [def.unitSetup[0]] }), '', 'nothing required: no reason for a missing answer');
    for (const none of [null, {}, { unitSetup: [] }]) { assert.equal(unitSetupBox(none), null); assert.equal(setupHint(none), ''); }
  } finally { restore(); }
});

test('Connect page: the box beside the ports, and the "no reply" line points to it', async () => {
  const restore = installFakeDom();
  try {
    const { GenericContext } = await import('../js/devices/generic/module.js');
    const { getDevice, loadDef } = await import('../js/devices/registry.js');
    const { introView } = await import('../js/devices/generic/views/intro.js');
    for (const [id, has] of [['korg-ms2000', true], ['lexicon-lxp1', false]]) {
      const host = {
        demo: true, transport: null, useTransport(tr) { this.transport = tr; },
        settings: { on: () => () => {}, value: { midi: { sysexGap: 150, replyTimeout: 1500, bytesPerSecond: 2900 } } },
        device: { value: {}, update(v) { Object.assign(this.value, v); } },
        setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
        rememberPorts() {}, ensureMidi: async () => {},
      };
      const g = new GenericContext(host, getDevice(id), await loadDef(id));
      g.renderStatus = () => {};
      g.loadStandard = async () => {};
      const root = document.createElement('div');
      const v = introView(root, g);
      const boxes = root.findAll((e) => e.classList.contains('unit-setup'));
      assert.equal(boxes.length, has ? 1 : 0, id);
      if (has) {
        const cards = boxes[0].parentNode.childNodes;
        assert.ok(cards[cards.indexOf(boxes[0]) - 1].textContent.includes('MIDI ports'), 'right after the ports');
      }
      g.emit('identity', null);
      assert.ok(root.textContent.includes('No identity reply'));
      assert.equal(root.textContent.includes('See "Set on the unit first"'), has, id);
      v.destroy();
      g.destroy();
    }
  } finally { restore(); }
});
