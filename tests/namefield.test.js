// Patch names as one text box (js/devices/generic/namefield.js, views/editor.js): the device's length and characters
// applied as they are typed (the user, 2026-12-02, starting with the EX5).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';

import { cleanName, nameHint, nameCharOk } from '../js/devices/generic/namefield.js';
import { installFakeDom, settle } from './helpers/fakedom.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

test('name field: printable ASCII by default, the length, capitals only, a character list', () => {
  const f = { length: 12 };
  assert.equal(cleanName('Matrix 2', f), 'Matrix 2');
  assert.equal(cleanName('Matrïx\t2', f), 'Matrx2', 'characters outside 32-126 are left out');
  assert.equal(cleanName('A very long patch name', f), 'A very long ', 'at most 12');
  assert.equal(cleanName('bass 1', { length: 10, upper: true }), 'BASS 1');
  const lcd = { length: 8, chars: ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-' };
  assert.equal(cleanName('Pad-3 (warm)!', { ...lcd, upper: true }), 'PAD-3 WA', 'only the listed characters');
  assert.equal(nameCharOk(lcd, '('), false);
  assert.match(nameHint(f), /Up to 12 characters/);
});

test('name field: the EX5 voice name is a text box that sends only the changed characters', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const def = (await import('../js/devices/defs/yamaha-ex5.js')).default;
  const obj = def.objects.find((o) => o.key === 'voice');
  assert.ok(obj.nameField, 'the voice has a name field');
  assert.ok(!obj.actions.some((a) => a.label === 'Rename'), 'the text box replaces Rename');
  const sent = [];
  const g = {
    def, entry: { model: 'EX5' }, ctx: { deviceId: 0, channel: 0 }, objectData: {}, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
    on: () => () => {}, emit() {}, setBusy() {}, error: (e) => { throw e; }, connected: false,
    client: { on() {}, off() {}, sendNow: (b) => sent.push(Array.from(b)), send: async (b) => { sent.push(Array.from(b)); } },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
  };
  const d0 = obj.init();
  obj.nameField.set(d0, 'Matrix');
  g.objectData.voice = d0;
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const box = () => root.findAll((e) => e.tagName === 'INPUT' && e.classList.contains('name-input'))[0];
  assert.equal(box().value, 'Matrix');
  assert.equal(Number(box().maxLength ?? box().getAttribute('maxLength')), 12, 'the box holds at most 12 characters');
  assert.ok(!root.textContent.includes('Name character 1'), 'the character parameters are not cards any more');
  // typed: a character the EX5 cannot show is left out at once
  box().value = 'Matrix ✓2';
  box().dispatchEvent(new Event('input'));
  assert.equal(box().value, 'Matrix 2');
  box().dispatchEvent(new Event('change'));
  assert.equal(obj.nameField.get(g.objectData.voice), 'Matrix 2');
  // "Matrix" -> "Matrix 2": only the 8th character changes (the 7th was already a padding space): one parameter change
  const addrs = sent.filter((m) => m[0] === 0xf0).map((m) => m.slice(4, 7));
  assert.deepEqual(addrs, [[0x40, 0, 7]], 'only the changed character (the 8th; the 7th stays a space)');
  view.destroy();
});

// ------------------------------------------------------------------ every editor (queue row 28)

const SAMPLE = 'Ab 1-Name Test 0123456789 xyz';
const msgsOf = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
/** The Rename-style actions an object still has (a name box replaces them). */
export const renameActions = (obj) => (obj.actions || []).filter((a) => /^rename\b/i.test(a.label || ''));
/** An object with per-character name parameters (the cards the box replaces). */
const hasNameChars = (obj) => (obj.params || []).some((p) => p.kind === 'char' || (p.group === 'Name' && /name/i.test(p.label || '')));
// named objects that keep no editable name of their own: the unit writes or derives the text itself
const NO_BOX = {
  'yamaha-tx7:performance': 'the TX7 always sends " YAMAHA  TX7  FUNCTION  DATA  " (C87C)',
  'yamaha-tx816:performance': 'the TF1 writes the voice and key limits into the name (D826)',
  'roland-vsynth-xt-vc2:system': 'the names of its eight sampling templates, one object (kept hidden as before)',
};

test('name fields: a Rename action next to a name box is caught', () => {
  const obj = { nameField: { length: 8, get: () => '', set: (d) => d }, actions: [{ label: 'Rename', run() {} }, { label: 'Init' }] };
  assert.deepEqual(renameActions(obj).map((a) => a.label), ['Rename']);
  assert.deepEqual(renameActions({ actions: [{ label: 'Store' }] }), []);
});

testByDefs(import.meta.url, 'name fields: every editor that names its sounds has one, with the device\'s length and characters', async (t, DEF_IDS) => {
  const { loadDef } = await import('../js/devices/registry.js');
  let boxes = 0;
  const failed = []; // one editor's fault does not hide the others'
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    for (const o of def.objects || []) try {
      const where = `${id}:${o.key}`;
      const fields = [].concat(o.nameField || []);
      if (!fields.length) {
        assert.ok(!renameActions(o).length, `${where}: a Rename action without a name box`);
        assert.ok(!o.setName || NO_BOX[where], `${where}: a writable name (setName) without a name box`);
        assert.ok(!hasNameChars(o) || NO_BOX[where], `${where}: name characters without a name box`);
        continue;
      }
      assert.deepEqual(renameActions(o).map((a) => a.label), [], `${where}: a Rename action next to the name box`);
      for (const f of fields) {
        const what = `${where}${f.label ? ` (${f.label})` : ''}`;
        boxes++;
        assert.ok(Number.isInteger(f.length) && f.length > 0 && f.length <= 64, `${what}: length`); // (64: the sub name of a Roland V71 kit)
        assert.ok(typeof f.get === 'function' && typeof f.set === 'function', `${what}: get / set`);
        assert.ok(f.help && nameHint(f).length < 240, `${what}: the rule in the tooltip`);
        // the parameters the box replaces exist
        for (const k of f.keys || []) assert.ok(o.params.some((p) => p.key === k), `${what}: key ${k}`);
        if (f.group) assert.ok(o.params.some((p) => p.group === f.group), `${what}: group ${f.group}`);
        const d0 = o.init ? o.init() : new Uint8Array(o.size);
        // round trip of a name the device can take
        const name = cleanName(SAMPLE, f);
        assert.ok(name.trim().length > 0, `${what}: the sample keeps some characters`);
        const d1 = f.set(Uint8Array.from(d0), name);
        assert.equal(f.get(d1), name.replace(/\s+$/, ''), `${what}: get(set(name))`);
        // the whole length, of characters the device shows
        const pool = [...(typeof f.chars === 'string' ? f.chars : Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''))].filter((c) => c !== ' ' && nameCharOk(f, c));
        const full = (f.fit ?? String)(Array.from({ length: f.length }, (_, i) => pool[(i * 7) % pool.length]).join('')); // (fit: a rule over the whole text)
        assert.equal(f.get(f.set(Uint8Array.from(d0), full)), full, `${what}: all ${f.length} characters kept`);
        assert.equal(cleanName(full + full, f), full, `${what}: at most ${f.length}`);
        // characters it cannot show are left out (always a check mark; and a printable one when the set is reduced)
        const bad = ['✓', ...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => !nameCharOk(f, c) && !(f.upper && nameCharOk(f, c.toUpperCase())))];
        const cleaned = cleanName(`A${bad.join('')}B`, f);
        for (const c of bad) assert.ok(!cleaned.includes(c), `${what}: "${c}" left out`);
        // a changed name is sent (unless the object is not live or the name travels only with the whole object)
        if (f.send && !o.notLive) {
          const ctx = { channel: 0, deviceId: 0x10, data: {} };
          const other = f.get(d1) === cleanName('Zz 9', f) ? cleanName('Yy 8', f) : cleanName('Zz 9', f);
          const d2 = f.set(Uint8Array.from(d1), other);
          const out = msgsOf(f.send(d2, ctx, d1));
          if (!out.length) assert.ok(o.warning?.(ctx), `${what}: a changed name sends nothing`);
          for (const m of out) assert.ok(m.length >= 2 && m[0] >= 0x80, `${what}: a MIDI message`);
        }
      }
    } catch (e) { failed.push(e.message.startsWith(id) ? e.message.split('\n')[0] : `${id}:${o.key}: ${e.message.split('\n')[0]}`); }
  }
  assert.deepEqual(failed, []);
  return { boxes };
}, { total: ({ boxes }) => assert.ok(boxes >= 120, `name boxes found: ${boxes}`) });

test('name fields: the device rules (LCD symbols, capitals, words, the messages each device takes)', async () => {
  const obj = async (file, key) => (await import(`../js/devices/defs/${file}.js`)).default.objects.find((o) => o.key === key);
  const ctx = { channel: 0, deviceId: 0x10, data: {} };
  const pnum = (m) => ((m[3] & 3) << 7) | m[4]; // a DX parameter change F0 43 1n gg pp vv F7
  // DX7: the HD44780's yen sign and arrows at 5Ch / 7Eh / 7Fh; ~ and \ are not typed; one parameter change per changed character
  const dx7 = await obj('yamaha-dx7', 'voice');
  const v0 = dx7.init();
  const v1 = dx7.nameField.set(Uint8Array.from(v0), 'A¥B→←');
  assert.deepEqual(Array.from(v1.subarray(145, 150)), [0x41, 0x5c, 0x42, 0x7e, 0x7f]);
  assert.equal(dx7.nameField.get(v1), 'A¥B→←');
  assert.equal(cleanName('a\\b~c', dx7.nameField), 'abc');
  assert.deepEqual(msgsOf(dx7.nameField.send(dx7.nameField.set(Uint8Array.from(v0), 'INIT VOICF'), ctx, v0)).map(pnum), [154], 'one parameter change: the 10th character');
  // DX5: the changed characters, then the algorithm once (to leave the name page); DX21: EDIT first, once
  const dx5 = await obj('yamaha-dx5', 'voice');
  const s5 = msgsOf(dx5.nameField.send(dx5.nameField.set(dx5.init(), 'INIT VOICF'), ctx, dx5.init()));
  assert.deepEqual(s5.map(pnum), [154, 134], 'name character 10, then the algorithm');
  const dx21 = await obj('yamaha-dx21', 'voice');
  const s21 = msgsOf(dx21.nameField.send(dx21.nameField.set(dx21.init(), 'INIT VOIC'), { ...ctx, data: {} }, dx21.init()));
  assert.ok(s21.length > 1, 'the panel presses (SINGLE, EDIT) first');
  assert.deepEqual(s21.slice(-1).map(pnum), [0x100 + 77 + 9], 'then the one changed character (group 4, 100h + 77-86)');
  // Intellifex: capitals only, without the characters its font has no segments for
  const ifx = await obj('rocktron-intellifex', 'effect');
  assert.equal(cleanName('big room.;[2]', ifx.nameField), 'BIG ROOM2', 'capitals; . ; [ have no segments; ] is past [');
  // JV-2080 / JP-8080: the firmware's list (no ~); the JP sends the changed span as one DT1
  const jp = await obj('roland-jp8080', 'patch');
  assert.equal(cleanName('a~b', jp.nameField), 'ab');
  const jp1 = jp.nameField.set(jp.init(), 'INIT PATXH');
  assert.equal(msgsOf(jp.nameField.send(jp1, ctx, jp.init())).length, 1);
  // SYSTEM-8: the changed characters' 4-character words, one DT1 from a word's start (a DT1 inside a word hung the unit)
  const s8 = await obj('roland-system8', 'patch');
  const t0 = s8.init();
  const t1 = s8.nameField.set(Uint8Array.from(t0), 'INIT PATCX');
  const dt = msgsOf(s8.nameField.send(t1, ctx, t0));
  assert.equal(dt.length, 1);
  assert.deepEqual(Array.from(dt[0].slice(7, 11)), [0x03, 0x00, 0x01, 0x10], 'from character 9, the third word');
  assert.equal(dt[0].length - 13, 8, 'one word: 4 characters as 8 nibbles');
  assert.equal(cleanName('a~}b', s8.nameField), 'a}b');
  // VC-1: three names in the D-50 character set
  const vc1 = await obj('roland-vsynthxt-vc1', 'patch');
  assert.deepEqual(vc1.nameField.map((f) => [f.label, f.length]), [['Name', 18], ['Upper tone', 10], ['Lower tone', 10]]);
  assert.equal(cleanName('Fat Bass #1!', vc1.nameField[0]), 'Fat Bass 1');
  // DigiTech DSP256: the title list of table 4D76h (no backslash; its LCD symbols kept)
  const dsp = await obj('digitech-dsp256xl', 'effect');
  assert.equal(cleanName('a\\b①→', dsp.nameField), 'ab①→');
  // K2000: 16 printable ASCII characters, whatever the rename dialog was given
  const { NAME_RULE } = await import('../js/devices/defs/kurzweil-k2000-protocol.js');
  assert.equal(cleanName('Grand Piano ✓ with strings', NAME_RULE), 'Grand Piano  wit');
});

test('name fields: an object with several names gets a box for each (the VC-1 patch and its tones)', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const def = (await import('../js/devices/defs/roland-vsynthxt-vc1.js')).default;
  const obj = def.objects.find((o) => o.key === 'patch');
  const sent = [];
  const g = {
    def, entry: { model: 'V-Synth XT' }, ctx: { deviceId: 0x10, channel: 0 }, objectData: { patch: obj.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
    on: () => () => {}, emit() {}, setBusy() {}, error: (e) => { throw e; }, connected: false,
    client: { on() {}, off() {}, sendNow: (b) => sent.push(Array.from(b)), send: async (b) => { sent.push(Array.from(b)); } },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
  };
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const boxes = root.findAll((e) => e.tagName === 'INPUT' && e.classList.contains('name-input'));
  assert.equal(boxes.length, 3);
  assert.deepEqual(boxes.map((b) => Number(b.maxLength ?? b.getAttribute('maxLength'))), [18, 10, 10]);
  // the upper tone's box: a character outside the D-50 set is left out as typed; the changed span goes as one DT1
  boxes[1].value = 'Brass!';
  boxes[1].dispatchEvent(new Event('input'));
  assert.equal(boxes[1].value, 'Brass');
  boxes[1].dispatchEvent(new Event('change'));
  assert.equal(obj.nameField[1].get(g.objectData.patch), 'Brass');
  assert.equal(obj.nameField[0].get(g.objectData.patch), obj.nameField[0].get(obj.init()), 'the patch name is kept');
  assert.equal(sent.filter((m) => m[0] === 0xf0).length, 1);
  view.destroy();
});
