// The shared Wavetables page (queue row 72): the generic module adds it only for a def with def.wavetables; the page
// renders, generates, processes, undoes, and sends a table fitted to the device (no canvas in Node: drawing is skipped).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle, byText, answer, openDialog, change } from './helpers/fakedom.js';
import { wavetableHook, fitTable, limitsText, fitName, slotsOf } from '../js/core/wavetable/hook.js';
import { createTable } from '../js/core/wavetable/table.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

function fakeHost() {
  const settings = Object.assign(new Emitter(), { value: { midi: { sysexGap: 20, replyTimeout: 2500, bytesPerSecond: 2900, defaultOutput: '' } }, update() {} });
  const transport = Object.assign(new Emitter(), { input: null, output: null, connected: false, send() {} });
  return {
    demo: false, transport, settings,
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, setChannel() {}, setStatus() {}, setOnline() {}, error: (e) => { throw e; }, nav() {},
    shell: Object.assign(new Emitter(), { real: { access: null }, settings, device: null }),
    useTransport(t) { this.transport = t; },
  };
}

test('hook: defaults, limits text, names, slots', () => {
  assert.equal(wavetableHook({}), null);
  assert.throws(() => wavetableHook({ wavetables: {} }), /frameLength/);
  const h = wavetableHook({ wavetables: { frameLength: 128, frames: 32, depth: 12, names: { length: 8, upper: true, chars: ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' } } });
  assert.deepEqual([h.key, h.page, h.frames.min, h.frames.max, h.init().frames.length], ['wavetables', 'Wavetables', 32, 32, 1]);
  assert.equal(limitsText(h), '32 frames of 128 samples, 12-bit, names of 8 characters');
  assert.equal(fitName('my wave #1 long', h.names), 'MY WAVE ');
  assert.deepEqual(slotsOf({ slots: (g) => [{ id: g.n }] }, { n: 3 }), [{ id: 3 }]);
  const t = createTable({ name: 'x', frameLength: 256, frames: 4, fill: () => Float32Array.from({ length: 256 }, (_, i) => 1.5 * Math.sin((2 * Math.PI * i) / 256)) });
  const { table, notes } = fitTable(t, h);
  assert.deepEqual([table.frameLength, table.frames.length], [128, 32]);
  assert.ok(table.frames.every((f) => f.every((v) => v >= -1 && v < 1 && Number.isInteger(v * 2048))), '12-bit words, clipped');
  assert.ok(notes.some((n) => /clipped/.test(n)) && notes.some((n) => /resampled/.test(n)) && notes.some((n) => /read as 32/.test(n)), notes.join('; '));
});

test('module: the Wavetables page only for a def with def.wavetables; it opens and closes', async () => {
  const { createGenericModule } = await import('../js/devices/generic/module.js');
  const entry = { id: 'wt-test', title: 'WT test', maker: 'Test', model: 'WT', type: 'syn' };
  const plain = await createGenericModule(entry, { objects: [] }).create(fakeHost());
  assert.ok(!plain.pages.some((p) => p.key === 'wavetables'), 'nothing changes for other devices');
  plain.destroy();
  const inst = await createGenericModule(entry, { objects: [], wavetables: { frameLength: 256, frames: { max: 16 }, page: 'Waves' } }).create(fakeHost());
  const page = inst.pages.find((p) => p.key === 'wavetables');
  assert.deepEqual([page?.label, page?.icon], ['Waves', '∿']);
  const root = document.createElement('div');
  const view = inst.render('wavetables', root, {});
  await settle(10);
  assert.ok(root.textContent.includes('Waves'), 'the page rendered');
  assert.ok(root.textContent.includes('up to 16') || root.textContent.includes('1-16 frames'), root.textContent.slice(0, 300));
  view.destroy();
  inst.destroy();
});

test('page: generate, process, undo, name, send fitted to the device', async () => {
  const { wavetablePage } = await import('../js/devices/generic/views/wavetable-page.js');
  const sent = [];
  const def = { wavetables: { frameLength: 128, frames: 8, depth: 8, names: { length: 6 }, slots: [{ id: 1, label: 'User 1' }, { id: 2, label: 'User 2' }], send: async (g, t, slot) => { sent.push({ t, slot }); } } };
  const g = { setBusy() {}, error: (e) => { throw e; }, can: () => true };
  const root = document.createElement('div');
  const page = wavetablePage(root, g, {}, def);
  await settle(4);
  assert.ok(root.textContent.includes('8 frames of 128 samples, 8-bit'), 'the limits shown');
  // Generate: a new table of 16 frames x 256 (the dialog's defaults are changed by hand)
  byText(root, 'button', 'Generate...').click();
  await settle(2);
  const dlg = openDialog();
  const framesIn = dlg.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith('Frames'))[0].findAll((e) => e.tagName === 'INPUT')[0];
  framesIn.value = '16';
  await answer('Generate');
  assert.equal(g.wavetable.wavetables.table.frames.length, 16);
  assert.ok(root.textContent.includes('16 frames x 128'), 'the table bar updated');
  // Process: normalize each frame to -6 dB
  byText(root, 'button', 'Process...').click();
  await settle(2);
  const pdlg = openDialog();
  change(pdlg.findAll((e) => e.tagName === 'SELECT')[0], 'normalizeEach');
  change(pdlg.findAll((e) => e.tagName === 'SELECT')[1], 'all');
  const db = pdlg.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith('Peak (dB)'))[0].findAll((e) => e.tagName === 'INPUT')[0];
  db.value = '-6';
  await answer('Apply');
  const S = g.wavetable.wavetables;
  const peak = Math.max(...S.table.frames[5].map(Math.abs));
  assert.ok(Math.abs(peak - 10 ** (-6 / 20)) < 1e-3, `normalized (${peak})`);
  assert.equal(S.undo.length, 2);
  byText(root, 'button', 'Undo').click();
  await settle(2);
  assert.ok(Math.abs(Math.max(...S.table.frames[5].map(Math.abs)) - 10 ** (-6 / 20)) > 1e-3, 'undone');
  // the name box keeps the device's length
  const name = root.findAll((e) => e.tagName === 'INPUT' && e.classList.contains('wt-name'))[0];
  name.value = 'Long name here';
  name.dispatchEvent(new Event('change'));
  await settle(2);
  assert.equal(S.table.name, 'Long n');
  // Send: fitted (16 frames read as 8, 8-bit), to the chosen slot
  byText(root, 'button', 'Send to device').click();
  await answer('Send');
  await settle(4);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].slot, 1);
  assert.deepEqual([sent[0].t.frames.length, sent[0].t.frameLength], [8, 128]);
  assert.ok(sent[0].t.frames.every((f) => f.every((v) => Number.isInteger(v * 128))), '8-bit');
  assert.equal(S.dirty, false);
  page.destroy();
});

test('page: labels change the words of the two buttons; without them the words stay', async () => {
  const { wavetablePage } = await import('../js/devices/generic/views/wavetable-page.js');
  const open = async (more) => {
    const root = document.createElement('div'), sent = [], slots = [{ id: 1, label: 'User 1' }];
    const page = wavetablePage(root, { setBusy() {}, error: (e) => { throw e; }, can: () => true }, {}, { wavetables: { frameLength: 128, frames: 8, slots, read: async () => null, send: async (_g, t) => { sent.push(t); }, ...more } });
    await settle(4);
    const find = (re) => root.findAll((e) => e.tagName === 'BUTTON' && re.test(e.textContent))[0];
    return { find, sent, page };
  };
  const a = await open({});
  assert.equal(a.find(/Get from/).textContent.trim(), 'Get from device');
  assert.equal(a.find(/Send to/).textContent.trim(), 'Send to device');
  a.find(/Send to/).click(); await settle(2);
  assert.match(openDialog().textContent, /to User 1\? It replaces what is there/);
  await answer('Send'); await settle(4); assert.equal(a.sent.length, 1); a.page.destroy();
  const b = await open({ labels: { read: { text: 'Take', title: 'From the file' }, send: { text: 'Put', title: 'Into the file', ask: (t, slot) => `Put ${t.name} at ${slot}?` } } });
  assert.ok(!b.find(/device/), 'none of the usual words');
  assert.equal(b.find(/Take/).getAttribute('title'), 'From the file');
  b.find(/Put/).click(); await settle(2);
  assert.match(openDialog().textContent, /Put Sine at 1\?/);
  await answer('OK'); await settle(4); assert.equal(b.sent.length, 1); b.page.destroy();
});

test('the K3, K5 and K5000 keep the words of the Wavetables page', async () => {
  for (const id of ['kawai-k3', 'kawai-k5', 'kawai-k5000']) { const { default: def } = await import(`../js/devices/defs/${id}.js`); assert.ok(def.wavetables, id); assert.equal(def.wavetables.labels, undefined, id); }
});

test('page: import a WAV wavetable (frame length from its clm chunk), placed by replacing', async () => {
  const { wavetablePage } = await import('../js/devices/generic/views/wavetable-page.js');
  const { tableToWav } = await import('../js/core/wavetable/files.js');
  const src = createTable({ name: 'src', frameLength: 512, frames: 6, fill: (k) => Float32Array.from({ length: 512 }, (_, i) => Math.sin((2 * Math.PI * (k + 1) * i) / 512) * 0.5) });
  const wav = tableToWav(src);
  // the file picker: an <input type=file> answers its click with our file
  const proto = Object.getPrototypeOf(document.createElement('input'));
  const click = proto.click;
  proto.click = function () { if (this.type === 'file' || this.attributes?.type === 'file') { this.files = [{ name: 'six.wav', arrayBuffer: async () => wav }]; this.dispatchEvent(new Event('change')); } else click.call(this); };
  try {
    const def = { wavetables: { frameLength: 256, frames: { max: 64 }, depth: 16 } };
    const g = { setBusy() {}, error: (e) => { throw e; }, can: () => true };
    const root = document.createElement('div');
    const page = wavetablePage(root, g, {}, def);
    await settle(4);
    byText(root, 'button', 'Import...').click();
    await settle(6);
    const dlg = openDialog();
    assert.ok(dlg.textContent.includes('stated: clm'), 'the frame length the file states');
    await answer('Import');
    const t = g.wavetable.wavetables.table;
    assert.deepEqual([t.frames.length, t.frameLength, t.name], [6, 256, 'six'], 'replaced: the file\'s 6 frames, at the table\'s length');
    const h = Math.max(...t.frames[0].map(Math.abs));
    assert.ok(Math.abs(h - 1) < 1e-6, 'normalized');
    page.destroy();
  } finally { proto.click = click; }
});
