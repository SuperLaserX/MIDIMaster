// Roland's ZEN-Core sound files (defs/zencore-svz.js, -record.js, -files.js), the Sound files page (zencore-banks.js) and
// the Head Library's import of them. Made-up tones; the last test uses the user's own files (re/, not in the repository).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { installFakeDom, settle, answer } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { h } = await import('../js/core/ui/dom.js');
const { default: mv1, _test: M } = await import('../js/devices/defs/roland-mv1.js');
const { _test: X } = await import('../js/devices/defs/roland-jupiter-x.js');
const { default: juno } = await import('../js/devices/defs/roland-juno-x.js');
const { toneRecord, needsOf, RECORD_SIZE } = await import('../js/devices/defs/zencore-record.js');
const { readSvz, writeSvz } = await import('../js/devices/defs/zencore-svz.js');
const { tick, chosen } = await import('../js/devices/defs/zencore-banks.js');
const { setName, nameOf } = await import('../js/devices/defs/zencore-layout.js');
const { importFiles } = await import('../js/core/mainlib/importers.js');
const { readParam, writeParam, paramRange } = await import('../js/core/model/memmap.js');

const { Z, F } = M;
const by = (k) => Z.tone.byKey.get(k);
const tone = mv1.objects.find((o) => o.key === 'tone');
/** A tone with a value of its own in every parameter. */
function varied(seed, L = Z.tone, name = `Made up ${seed}`) {
  const d = L.init();
  let n = seed;
  for (const p of L.params) {
    if (p.hidden || p.readOnly) continue;
    n = (n * 7919 + 13) % 100003;
    if (p.options && !p.get) writeParam(d, p, p.options[n % p.options.length][0]);
    else { const { min, max } = paramRange(p); writeParam(d, p, min + (n % (max - min + 1))); }
  }
  return setName(d, name);
}
const plain = (seed, name) => { const d = varied(seed, Z.tone, name); for (const n of [1, 2, 3, 4]) { writeParam(d, by(`p${n}_osc_type`), 1); } writeParam(d, by('mfx_mfx_type') ?? by('mfx_type'), 1); return d; };
const bank = (list, model = null) => writeSvz(list.map((d) => ({ record: toneRecord(Z).toRecord(d), area: model })));
const file = (name, b) => new File([Uint8Array.from(b)], name);

test('a tone goes into a file record and back with every setting, on the 2,120 and the 2,124 byte layout', () => {
  for (const [z, name] of [[Z, 'MV-1'], [X.Z, 'Jupiter-X']]) {
    const R = toneRecord(z);
    for (const seed of [1, 2, 3]) {
      const d = varied(seed, z.tone);
      const r = R.toRecord(d);
      assert.equal(r.length, RECORD_SIZE);
      const back = R.toTone(r);
      assert.deepEqual(back.wrong, []);
      const other = z.tone.params.filter((p) => !p.hidden && readParam(back.data, p) !== readParam(d, p)).map((p) => p.key);
      assert.deepEqual(other, [], `${name} ${seed}`);
    }
  }
});

test('files: written, read; damaged, cut short, sample banks and other files are told apart', async () => {
  const area = new Uint8Array(400); area[0] = 1;
  const b = writeSvz([{ record: toneRecord(Z).toRecord(plain(1)) }, { record: toneRecord(Z).toRecord(plain(2)), area }]);
  const f = await readSvz(b);
  assert.deepEqual([f.kind, f.source, f.tones.length, f.tones[0].model, f.tones[1].model], ['tones', 'instrument', 2, 0, 1]);
  assert.deepEqual([...toneRecord(Z).toTone(f.tones[0].record).data], [...plain(1)]);
  const bad = Uint8Array.from(b); bad[b.length - 900] ^= 1;
  await assert.rejects(readSvz(bad), /damaged/);
  await assert.rejects(readSvz(b.slice(0, 3000)), /cut short/);
  assert.equal(await readSvz(new Uint8Array(100)), null);
  assert.throws(() => writeSvz([]), /No tones/);
  const samples = Uint8Array.from(b); samples.set([...'USPa'].map((c) => c.charCodeAt(0)), 16);
  await assert.rejects(F.readBank('x.svz', samples), /samples/);
  await assert.rejects(F.readBank('x.sdz', b), /licensed/);
});

test("the software synthesizer's banks (.bin, compressed) are read; empty places are left out", async () => {
  const rec = toneRecord(Z).toRecord(plain(5, 'Soft one'));
  const empty = toneRecord(Z).toRecord(setName(Z.tone.init(), 'INITIAL TONE'));
  const size = 16 + 2048; const raw = Buffer.alloc(16 + 3 * size);
  raw.write('SVDx'); raw.writeUInt32LE(16, 4); raw.writeUInt32LE(size, 8); raw.writeUInt32LE(3, 12);
  [empty, rec, empty].forEach((r, i) => Buffer.from(r).copy(raw, 16 + i * size + 16));
  const z = zlib.deflateSync(raw);
  const sect = Buffer.alloc(64 + z.length); sect.writeUInt32LE(raw.length, 40); z.copy(sect, 64);
  const head = Buffer.alloc(32); head.write('SVZa'); head.write('EXTaZCOR', 16); head.writeUInt32LE(32, 24); head.writeUInt32LE(sect.length, 28);
  const b = new Uint8Array(Buffer.concat([head, sect]));
  const got = await F.readBank('My_Bank.bin', b);
  assert.deepEqual([got.name, got.tones.map((t) => [t.slot, t.name])], ['My Bank', [[1, 'Soft one']]]);
  assert.deepEqual([...got.tones[0].data], [...plain(5, 'Soft one')]);
});

test('what a tone needs: a sound model, the waves of an expansion; a plain tone nothing', () => {
  assert.deepEqual(needsOf(Z, plain(3)), []);
  assert.match(needsOf(Z, plain(3), 1)[0].text, /JUPITER-8/);
  const d = plain(3);
  writeParam(d, by('p1_partial_switch'), 1); writeParam(d, by('p1_osc_type'), 0); writeParam(d, by('p1_wave_group_type'), 1); writeParam(d, by('p1_wave_group_id'), 1012); writeParam(d, by('p1_wave_l'), 5);
  assert.match(needsOf(Z, d).map((x) => x.text).join(), /EXZ012/);
});

test('Head Library import: a bank by name, tagged tones, model tones kept apart, a sample bank and a chosen device', async () => {
  const area = new Uint8Array(400); area[0] = 1;
  const b = writeSvz([{ record: toneRecord(Z).toRecord(plain(1, 'Plain')) }, { record: toneRecord(Z).toRecord(plain(2, 'Model one')), area }]);
  const r = await importFiles([file('Bank one.svz', b)]);
  assert.deepEqual(r.patches.map((p) => [p.name, p.kind, p.device.id]), [['Plain', 'tone', 'roland-mv1'], ['Model one', 'model-tone', 'roland-mv1']]);
  assert.match(r.report[0].note, /1 tone marked/);
  const samples = Uint8Array.from(b); samples.set([...'USPa'].map((c) => c.charCodeAt(0)), 16);
  const s = await importFiles([file('Samples.svz', samples)]);
  assert.equal(s.patches.length, 0); assert.match(s.report[0].error, /samples/);
  const j = await importFiles([file('Bank one.svz', b)], { device: 'roland-juno-x' });
  assert.equal(j.patches[0].device.id, 'roland-juno-x');
  assert.equal(await juno.readFile('a.svz', b), null, 'the X synths answer only when chosen');
});

test('a Jupiter-X tone and an MV-1 tone go into each other whole', () => {
  const R = toneRecord(Z); const RX = toneRecord(X.Z);
  const d = plain(9);
  const x = RX.toTone(R.toRecord(d));
  assert.deepEqual(x.wrong, []);
  assert.deepEqual([...R.toTone(RX.toRecord(x.data)).data], [...d]);
});

test('ticking: one, a range either way, off again; what is chosen by bank', () => {
  const s = new Set(); const ids = [1, 2, 3, 4, 5];
  tick(s, ids, 2, true); tick(s, ids, 4, true, 2, true); assert.deepEqual([...s], [2, 3, 4]);
  tick(s, ids, 1, false, 3, true); assert.deepEqual([...s], [4]);
  tick(s, ids, 5, true, 99, true); assert.deepEqual([...s], [4, 5], 'the last one is not in the list any more');
  const banks = [{ tones: [{ id: 1 }, { id: 4 }] }, { tones: [{ id: 2 }] }];
  assert.deepEqual(chosen(banks, s).map((x) => x.tones.length), [1]);
});

test('Sound files page: many files at once, a sub-library for each bank, .svz saved, written into the unit with what was there kept', async () => {
  const S = mv1.simulate();
  const made = []; const saved = []; const errors = [];
  const lib = { subs: () => made.map((m) => ({ id: m.id, name: m.name })), createSub: async (name) => { made.push({ id: `s${made.length}`, name, patches: [] }); return made.at(-1).id; }, addPatches: async (id, list) => { made.find((m) => m.id === id).patches.push(...list); } };
  const g = new Emitter();
  Object.assign(g, {
    def: mv1, entry: { id: 'roland-mv1', model: 'MV-1', maker: 'Roland' }, objectData: { tone: tone.init() }, slotNames: {}, connected: true, error: (e) => errors.push(e), host: { shell: { mainLibrary: async () => lib } }, nav() {},
    ctx: { deviceId: 16, names: {}, data: {} }, setSlotName() {}, setObjectData(k, d) { this.objectData[k] = d; },
    client: { send: async (b) => { S.handle(Uint8Array.from(b)); }, async request(b, { collect, complete }) { for (const x of S.handle(Uint8Array.from(b))) { const m = Uint8Array.from(x); collect({ raw: m }, m); } if (!complete()) throw new Error('timeout'); } },
  });
  const root = h('div');
  const view = mv1.pages.find((p) => p.key === 'soundfiles').view(root, g);
  const button = (label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent.trim() === label)[0];
  const drop = async (files) => { root.findAll((e) => e.classList.contains('dropzone'))[0].dispatchEvent(Object.assign(new Event('drop'), { preventDefault() {}, dataTransfer: { files, items: [] } })); await settle(12); };
  const A = [plain(11, 'A one'), plain(12, 'A two')]; const B = [plain(13, 'B one')];
  await drop([file('Bank B.svz', bank(B)), file('Bank A.svz', bank(A)), file('pack.exz', new Uint8Array(9)), file('note.txt', new Uint8Array(3)), file('broken.svz', bank(A).slice(0, 2500))]);
  assert.match(root.textContent, /3 tones ticked in 2 banks/);
  assert.match(root.textContent, /Licensed .exz/); assert.match(root.textContent, /cut short/);
  button('Add to Head Library...').click(); await settle(3); await answer('Add'); await settle(12);
  assert.deepEqual(made.map((m) => [m.name, m.patches.map((p) => p.name)]), [['Bank A', ['A one', 'A two']], ['Bank B', ['B one']]]);

  const url = URL.createObjectURL; URL.createObjectURL = (b) => { saved.push(b); return 'blob:x'; };
  try { button('Save as .svz...').click(); await settle(140); } finally { URL.createObjectURL = url; }
  assert.deepEqual(errors, []);
  assert.equal(saved.length, 2);
  assert.deepEqual([...new Uint8Array(await saved[0].arrayBuffer())], [...bank(A)]);

  const at = (i) => Z.read(g.client, 16, Z.tone, M.slotAddress('tone', 0, i));
  const before = await at(1);
  button('Write into the MV-1...').click(); await settle(3); await answer('Write'); await settle(30);
  assert.deepEqual(errors, []);
  for (const [i, d] of [...A, ...B].entries()) assert.deepEqual([...await at(i)], [...d]);
  assert.match(root.textContent, /MV-1 before/);
  root.findAll((e) => e.tagName === 'TR' && /MV-1 before/.test(e.textContent))[0].click();
  assert.match(root.textContent, new RegExp(nameOf(before).trim()));
  view.destroy();
});

const REAL = new URL('../re/tmp/zen/files/', import.meta.url);
test("the user's own files: every tone converts and comes back equal; a software bank written equals the software's own export", { skip: !fs.existsSync(REAL) && 'no files' }, async () => {
  const R = toneRecord(Z);
  const read = (f) => new Uint8Array(fs.readFileSync(new URL(encodeURIComponent(f), REAL)));
  let n = 0;
  for (const f of fs.readdirSync(REAL)) {
    const s = await readSvz(read(f));
    if (s.kind !== 'tones') continue;
    for (const t of s.tones) { const { data, wrong } = R.toTone(t.record); assert.equal(wrong.length, 0); assert.ok(Buffer.from(R.toRecord(data)).equals(Buffer.from(t.record)), `${f} ${t.slot}`); n++; }
  }
  assert.ok(n > 500);
  const export2 = async (k) => { const s = await readSvz(read(`${k}.bin`)); const hard = read(`${k}.svz`); const count = (await readSvz(hard)).tones.length; return [Buffer.from(writeSvz(s.tones.slice(0, count))), Buffer.from(hard)]; };
  const [w2, h2] = await export2('TT2');
  assert.ok(w2.equals(h2), 'byte for byte');
  const [w1, h1] = await export2('TT1'); // an older export: another signature block
  assert.equal(w1.length, h1.length);
  const from = 16 + 3 * 16 + 16; const upto = from + 4 + 32; // its checksum and contents
  assert.deepEqual([...w1].flatMap((x, i) => (x !== h1[i] && (i < from || i >= upto) ? [i] : [])), []);
});
