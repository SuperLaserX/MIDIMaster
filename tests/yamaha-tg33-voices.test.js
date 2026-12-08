// Yamaha TG33 voice memory and multi groups (js/devices/defs/yamaha-tg33.js): the 64 internal voices read in one
// bank (names, Edit into the editor and the edit buffer), the preset names, the multi parts' voice lists, the two
// groups of the multi (Assign, Group, G2 output and send) and the Vector page's voice list, against the definition's
// own simulator (demo mode) as the TG33.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, { MULTI, initVoice, initMulti, voiceOptions, readVoices } from '../js/devices/defs/yamaha-tg33.js';
import * as B from '../js/devices/defs/yamaha-tg33-bulk.js';
import { PRESET_VOICES } from '../js/devices/defs/yamaha-tg33-fw.js';
import { readVector } from '../js/devices/defs/yamaha-tg33-vector-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { objectApi, readBankNames, bankNames } from '../js/devices/generic/objects.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, change } from './helpers/fakedom.js';

const voiceObj = def.objects.find((o) => o.key === 'voice');
const multiObj = def.objects.find((o) => o.key === 'multi');

/** An editor context whose device is the definition's simulator. */
function simEditor() {
  const sim = def.simulate();
  const g = new Emitter();
  const toSim = (b) => sim.handle(Uint8Array.from(b));
  Object.assign(g, {
    def, sim,
    objectData: { voice: initVoice() }, slotNames: {}, loading: new Set(), loadedKeys: new Set(),
    connected: true, channel: 0, host: { shell: null },
    get ctx() { return { deviceId: 0, channel: 0, names: this.slotNames, data: this.objectData }; },
    client: {
      pending: 0, s: { timeout: 1000 },
      send: async (b) => { toSim(b); },
      sendNow: (b) => { toSim(b); },
      request: async (b, opts) => {
        const hit = (toSim(b) || []).map((x) => Uint8Array.from(x)).find((x) => opts.match(null, x));
        if (!hit) throw new Error('no reply');
        return { raw: hit };
      },
    },
    setBusy() {},
    error: (err) => { throw err; },
    setSlotName(key, bank, i, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${i}`, name); this.emit('names', key); },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.loadedKeys.add(key); this.emit('object', key); },
    setParam(obj, p, v) {
      const d = this.objectData[obj.key];
      writeParam(d, p, v);
      const out = obj.sendParam?.(p, readParam(d, p), d, this.ctx);
      if (out) for (const m of Array.isArray(out[0]) ? out : [out]) toSim(m);
      return true;
    },
  });
  return g;
}

test('TG33 voices: the internal bank read once gives every name; presets are named from the OS', async () => {
  const g = simEditor();
  await readBankNames(g, voiceObj, 0);
  const names = bankNames(g, voiceObj, 0);
  assert.equal(names.get(0), 'Demo I11');
  assert.equal(names.get(63), 'Demo I88');
  assert.equal(g.tg33Voices.length, 64, 'the voices are kept for Edit');
  const presets = bankNames(g, voiceObj, 1);
  assert.ok(presets.fixed);
  assert.equal(presets.get(0), PRESET_VOICES[0]);
  assert.deepEqual(voiceObj.slots.slotLabel(0, 0) + voiceObj.slots.slotLabel(1, 63), 'I11P88');
  assert.ok(voiceObj.slots.autoNames.includes(0));
});

test('TG33 voices: Edit puts the voice into the editor and the TG33\'s edit buffer; a preset says how to choose it', async () => {
  const g = simEditor();
  const api = objectApi(g, voiceObj);
  const d = await voiceObj.slots.fetch(api, 0, 4);
  assert.equal(voiceObj.name(d), 'Demo I15');
  // the TG33's edit buffer now holds it
  const ve = B.decode(g.sim.handle(Uint8Array.from(B.request('VE', 0)))[0]).voice;
  assert.deepEqual(Array.from(ve), Array.from(d));
  await assert.rejects(voiceObj.slots.fetch(api, 1, 0), /on the TG33 itself/);
  // a second Edit needs no new bank read
  let asked = 0;
  const req = g.client.request;
  g.client.request = (...a) => { asked++; return req(...a); };
  await voiceObj.slots.fetch(api, 0, 5);
  assert.equal(asked, 0);
  assert.equal((await readVoices(api)).length, 64);
});

test('TG33 multi: each part picks its voice by number and name, from the bank its Bank setting names', () => {
  const names = new Map([['0:0', 'SP*Pro33'], ['0:9', 'SP*Echo ']]);
  assert.deepEqual(voiceOptions(false, names).slice(0, 2), [[0, 'I11 SP*Pro33'], [1, 'I12']]);
  assert.deepEqual(voiceOptions(false, names)[9], [9, 'I22 SP*Echo']);
  assert.deepEqual(voiceOptions(true)[0], [0, `P11 ${PRESET_VOICES[0].trim()}`]);
  const d = initMulti();
  const voice = MULTI.find((p) => p.label === 'Voice' && p.part === 2);
  const bank = MULTI.find((p) => p.label === 'Bank' && p.part === 2);
  writeParam(d, bank, 0);
  assert.equal(voice.dynamic(d, { names: { voice: names } }).options[0][1], 'I11 SP*Pro33');
  writeParam(d, bank, 1);
  assert.match(voice.dynamic(d, { names: { voice: names } }).options[0][1], /^P11 /);
  assert.equal(voice.dynamic(d, {}).options.length, 64, 'no names yet: numbers only');
  assert.deepEqual(multiObj.namesFrom, ['voice'], 'the Multi page redraws when the names arrive');
});

test('TG33 multi: the two groups (Assign, each part\'s Group, the G2 output and send) as the TG33 shows them', () => {
  const P = (label, part) => MULTI.find((p) => p.label === label && (part === undefined ? p.section === 'common' : p.part === part));
  const group = P('Group', 0);
  assert.deepEqual([group.offset, group.shift, group.bits], [0x20, 2, 1]);
  assert.deepEqual([P('Send G2').offset, P('Output G2').offset, P('Output G2').shift], [6, 7, 1]);
  const d = initMulti();
  d[0x15] = 0; // 32/0: one group
  assert.ok(group.dynamic(d).readOnly && P('Send G2').dynamic(d).readOnly && P('Output G2').dynamic(d).readOnly);
  assert.ok(!P('Send G1').dynamic(d).readOnly);
  d[0x15] = 1; // 24/8
  assert.ok(!group.dynamic(d).readOnly && !P('Send G2').dynamic(d).readOnly && !P('Output G2').dynamic(d).readOnly);
  d[7] = 1; // group 1 to out2: no effect for it
  assert.ok(P('Send G1').dynamic(d).readOnly);
  assert.match(multiObj.groupInfo.Assign.note, /32\/0.*24\/8.*16\/16/s);
  assert.ok(multiObj.multi.columns.some((c) => c.params.includes('Group')));
  // the bytes no page shows are kept, read only
  for (const o of [2, 3, 4, 8, 12, 0x16, 0x1f, 0x27, 0x28]) assert.ok(MULTI.some((p) => p.offset === o && p.readOnly), `byte ${o.toString(16)}`);
});

test('TG33 Vector page: the voice list loads a voice and its vectors', async () => {
  const restore = installFakeDom();
  try {
    globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
    const { vectorView } = await import('../js/devices/defs/yamaha-tg33-vector.js');
    const g = simEditor();
    const root = document.createElement('div');
    const view = vectorView(root, g);
    const picker = () => root.findAll((e) => e.tagName === 'SELECT' && e.classList.contains('tg-vec-voice'))[0];
    assert.ok(picker(), 'a voice list');
    const namesOption = () => picker().findAll((e) => e.tagName === 'OPTION' && String(e.value) === 'names').length;
    assert.equal(namesOption(), 1, 'names not read yet: an entry to read them');
    // read the names, then pick I15 (the demo voice with the circle)
    change(picker(), 'names');
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(picker().textContent.includes('I15 Demo I15'));
    assert.equal(namesOption(), 0);
    change(picker(), '4');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(voiceObj.name(g.objectData.voice), 'Demo I15');
    const v = readVector(g.objectData.voice, 'level');
    assert.equal(v.loop, true, 'its vector: the circle');
    assert.equal(v.steps.length, 16);
    assert.ok(picker().textContent.startsWith('I15 Demo I15'), 'the list shows the voice picked');
    assert.equal(root.findAll((e) => e.tagName === 'TR').length - 1, 16, 'the step table shows its steps');
    view.destroy();
  } finally { restore(); }
});
