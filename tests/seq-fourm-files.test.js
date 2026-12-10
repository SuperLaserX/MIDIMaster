// Sequential Fourm: its program files and tools (js/devices/defs/seq-fourm-files.js, seq-fourm-pages.js): the files (open /
// save), templates, copy / paste, Initialize Seq / Voice; the generic generator over the Fourm's program (genetics, the
// morpher's messages, the patch maker, its parts) and the Generator page with the fake DOM; and, when an editor
// installer's files are extracted in re/, a factory file (the same 256 programs as Sequential's U1 and F2 banks) and a
// Basic Program file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import def, * as F from '../js/devices/defs/seq-fourm.js';
import * as S from '../js/devices/defs/seq-fourm-files.js';
import * as G from '../js/devices/generic/generator.js';
import { readParam } from '../js/core/model/memmap.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle, byText, answer } from './helpers/fakedom.js';

const prog = def.objects.find((o) => o.key === 'program');
const inRange = (p, v) => (p.options ? p.options.some(([x]) => x === v) : v >= (p.min ?? 0) && v <= p.max);
const DL = 're/sequential/fourm/dl';
// an editor installer's resources, extracted somewhere under re/sequential/fourm (a folder named "FOURM Editor Resources")
const RES = (() => {
  const root = 're/sequential/fourm';
  if (!fs.existsSync(root)) return null;
  for (const d of fs.readdirSync(root)) { const p = path.join(root, d, 'app', 'FOURM Editor Resources'); if (fs.existsSync(p)) return p; }
  return null;
})();
const messages = (buf) => { const out = []; let s = -1; for (let i = 0; i < buf.length; i++) { if (buf[i] === 0xf0) s = i; else if (buf[i] === 0xf7 && s >= 0) { out.push(Array.from(buf.subarray(s, i + 1))); s = -1; } } return out; };
const prg = (name, edit) => { const d = prog.init(); F.setName(d, name); if (edit) edit(d); return d; };
const KEPT = [0, 22, 32, 39, 55, 109]; // kept as read, and the Editor Byte: in no part, never generated

test('Fourm files: containers, program file, SysEx banks', () => {
  const a = prg('Alpha', (d) => { d[86] = 3; });
  const b = prg('Beta', (d) => { d[86] = 4; });
  for (const kind of ['data', 'lib', 'seq', 'arp', 'flt']) {
    const w = S.wrap(kind, [a, b]);
    assert.equal(w.length, 26 + 2 * 4096);
    const r = S.readFile(w, `x${S.KINDS[kind].ext}`);
    assert.equal(r.kind, kind);
    assert.deepEqual(r.items.map((it) => [it.name, it.category]), [['Alpha', 3], ['Beta', 4]]);
    assert.deepEqual(Array.from(r.items[1].data), Array.from(b));
  }
  assert.equal(String.fromCharCode(...S.wrap('data', [a]).subarray(0, 13)), 'FOURM   Data>');
  assert.equal(String.fromCharCode(...S.wrap('seq', [a]).slice(-13)), '<FOURMSeqTmpl');
  // All FOURM Data in slot order: 512 records = U1, U2, F1, F2
  const all = S.readFile(S.wrap('data', Array.from({ length: 512 }, () => a)), 'all.fourm');
  assert.deepEqual([all.items[0].bank, all.items[200].bank, all.items[200].prog, all.items[511].bank], [0, 1, 72, 3]);
  const pf = S.progFile(a);
  assert.equal(pf.length, 4096);
  assert.ok(pf.subarray(727).every((x) => x === 0));
  assert.deepEqual(S.readFile(pf, 'a.fourm_prog').items[0].name, 'Alpha');
  const syx = S.bankSyx([{ data: a, bank: 1, prog: 5 }, { data: b, bank: 1, prog: 6 }]);
  const r = S.readFile(syx, 'bank.fourm_bank');
  assert.equal(r.kind, 'syx');
  assert.deepEqual(r.items.map((it) => [it.bank, it.prog, it.name]), [[1, 5, 'Alpha'], [1, 6, 'Beta']]);
  assert.equal(S.readFile(Uint8Array.from(F.editFrame(a))).items[0].name, 'Alpha');
  assert.throws(() => S.readFile(new Uint8Array(100), 'x.bin'), /Not a Fourm file/);
  const broken = S.wrap('lib', [a]).slice(0, -2);
  assert.throws(() => S.readFile(broken), /broken end/);
  assert.equal(S.ACCEPT, F.FILE_ACCEPT);
});

test('Fourm tools: templates, copy / paste parts, Initialize Seq / Voice', () => {
  const a = prg('Target');
  const t = prg('Template', (d) => { F.setWord(d, 27, 300); d[29] = 200; d[40] = 99; d[110] = 1; d[111] = 6; d[87] = 99; d[116] = 32; d[F.noteAt(0, 3)] = 64; d[15] = 1; });
  const flt = S.applyGroups(a, t, S.TEMPLATE_GROUPS.flt);
  assert.deepEqual([F.wordOf(flt, 27), flt[29], flt[40], flt[110], flt[15]], [300, 200, 99, a[110], a[15]], 'the filter template takes the filter and its envelope only');
  const arp = S.applyGroups(a, t, S.TEMPLATE_GROUPS.arp);
  assert.deepEqual([arp[110], arp[111], arp[87], arp[29], arp[116]], [1, 6, 99, a[29], a[116]]);
  const seq = S.applyGroups(a, t, S.TEMPLATE_GROUPS.seq);
  assert.deepEqual([seq[116], seq[F.noteAt(0, 3)], seq[110]], [32, 64, a[110]]);
  assert.equal(F.nameOf(seq), 'Target');
  const empty = S.initSequence(t);
  assert.equal(empty[116], 16);
  for (let s = 0; s < 64; s++) for (let k = 0; k < 4; k++) assert.ok(F.isRest(empty, k, s));
  assert.equal(empty[29], 200, 'the sound stays');
  const voice = S.initVoice(t);
  assert.deepEqual([F.nameOf(voice), voice[116], voice[F.noteAt(0, 3)], voice[29]], ['Template', 32, 64, prog.init()[29]]);
});

test('Fourm generator: the program\'s parts, every byte in one part (or kept), the step ranges', () => {
  const { parts, partOf, genes } = G.genesOf(prog);
  assert.deepEqual(parts.map((p) => p.label), ['Oscillators', 'Mixer', 'Glide', 'Filter', 'Filter Envelope', 'Amp Envelope', 'LFO', 'Modulation', 'Aftertouch',
    'Unison & Chord', 'Arpeggiator & Clock', 'Misc', 'Sequencer', 'Name']);
  assert.ok(!partOf.has('p0') && !partOf.has('p109') && !genes.some((p) => KEPT.includes(p.offset)), 'kept bytes and the Editor Byte are no genes');
  assert.ok(![...partOf.values()].includes('other'), 'every gene in one of the Fourm\'s parts');
  assert.equal(genes.length, prog.params.length - 6, 'every parameter but the five kept bytes and the Editor Byte');
  const owned = new Map();
  for (const [k, , bytes] of S.GROUPS) for (const x of bytes) { assert.ok(!owned.has(x), `byte ${x} in ${owned.get(x)} and ${k}`); owned.set(x, k); }
  for (let x = 0; x < F.PROGRAM_SIZE; x++) if (!KEPT.includes(x)) assert.ok(owned.has(x), `byte ${x} in no part`);
  assert.deepEqual(prog.generator.range(prog.params.find((p) => p.key === 's1n1')), { min: 0, max: 128 });
  assert.deepEqual(prog.generator.range(prog.params.find((p) => p.key === 's1v1')), { min: 0, max: 127 });
  assert.equal(G.sendMode(prog), 'auto', 'the whole edit buffer, then NRPN changes');
});

test('Fourm genetics: Mix, Morph, Mutate, Random within range; parts kept; morph ends are the parents', () => {
  const a = prg('Mother', (d) => { d[29] = 10; d[21] = 0; F.setWord(d, 27, 100); });
  const b = prg('Father', (d) => { d[29] = 88; d[21] = 2; F.setWord(d, 27, 900); d[F.noteAt(0, 0)] = 60; d[F.velocityAt(0, 0)] = 100; });
  const R = G.rng(7);
  for (const how of ['mix', 'morph', 'mutate', 'random']) {
    const kids = G.brood(prog, a, b, how, 8, { random: R });
    assert.equal(kids.length, 8);
    for (const d of kids) {
      for (const q of prog.params) assert.ok(inRange(q, readParam(d, q)), `${how} ${q.key} ${readParam(d, q)}`);
      for (let s = 0; s < 64; s++) for (let k = 0; k < 4; k++) assert.ok(d[F.noteAt(k, s)] <= 128 && d[F.velocityAt(k, s)] <= 127, `${how}: step ${s + 1} voice ${k + 1}`);
      for (const at of KEPT) assert.equal(d[at], a[at], `${how}: byte ${at} stays the mother's`);
      if (how === 'mix') assert.ok([10, 88].includes(d[29]), 'mix: one parent\'s value');
      if (how === 'mutate') assert.ok(d[29] >= 10 && d[29] <= 88, 'mutate: between the parents');
    }
  }
  const m = G.brood(prog, a, b, 'morph', 5);
  assert.deepEqual(m.map((d) => d[29]), [10, 30, 49, 69, 88]);
  assert.deepEqual(m.map((d) => F.wordOf(d, 27)), [100, 300, 500, 700, 900], 'the 16-bit cutoff through its get / set');
  assert.deepEqual(m.map((d) => d[21]), [0, 0, 2, 2, 2], 'a list changes half way');
  assert.equal(F.nameOf(m[0]), 'Mother');
  assert.equal(F.nameOf(m[4]), 'Father');
  assert.equal(F.nameOf(m[1]), 'Mother>Father 25%', 'between: "A>B" and how far');
  assert.deepEqual(Array.from(m[0]), Array.from(a), 'the first child is the mother');
  assert.deepEqual(Array.from(m[4].subarray(1)), Array.from(b.subarray(1)), 'the last the father (but the mother\'s kept bytes)');
  const kept = G.child(prog, a, b, 'random', { random: G.rng(3), keep: ['filter', 'seq', 'name'] });
  assert.deepEqual([kept[29], F.wordOf(kept, 27), F.nameOf(kept), kept[F.noteAt(0, 0)]], [10, 100, 'Mother', a[F.noteAt(0, 0)]]);
  // seeded: the same seed, the same brood
  assert.deepEqual(G.brood(prog, a, b, 'mix', 4, { random: G.rng(42) }).map((d) => Array.from(d)), G.brood(prog, a, b, 'mix', 4, { random: G.rng(42) }).map((d) => Array.from(d)));
  // mutate with a spread may leave the range between the parents, never the parameter's
  const wide = G.brood(prog, a, a, 'mutate', 16, { random: G.rng(5), spread: 0.25 });
  assert.ok(wide.some((d) => d[29] !== 10), 'a spread varies even one parent');
  for (const d of wide) for (const q of prog.params) assert.ok(inRange(q, readParam(d, q)), `spread ${q.key}`);
});

test('Fourm patch maker and morpher messages: each part from its program; the whole edit buffer once, then NRPN changes', () => {
  const a = prg('Mother', (d) => { d[29] = 10; d[21] = 0; });
  const b = prg('Father', (d) => { d[29] = 88; d[21] = 2; d[36] = 6; F.setName(d, 'Father'); });
  const choice = Object.fromEntries(G.genesOf(prog).parts.map((p) => [p.key, p.key === 'filter' || p.key === 'mixer' ? 'b' : 'a']));
  const pm = G.patchMaker(prog, a, { a, b }, choice);
  assert.deepEqual([pm[29], pm[21], pm[36], F.nameOf(pm)], [88, 2, a[36], 'Mother']);
  assert.equal(F.nameOf(G.patchMaker(prog, a, { a, b }, { ...choice, name: 'b' })), 'Father', 'the name as a part of its own');
  // the morpher: changes only as NRPN (CC 99 / 98 / 6 / 38), each with its parameter's key
  const t = G.child(prog, a, b, 'morph', { t: 0.5, keep: ['name'] });
  const ch = G.changeMessages(prog, a, t, { channel: 0 });
  assert.ok(ch && ch.length > 0);
  assert.ok(ch.some((c) => c.key === 'p29'));
  for (const c of ch) for (const msg of c.out) assert.ok(msg[0] === 0xb0 && [0x63, 0x62, 0x06, 0x26].includes(msg[1]), JSON.stringify(msg));
  const cutoff = G.changeMessages(prog, a, (() => { const d = Uint8Array.from(a); F.setWord(d, 27, 777); return d; })(), { channel: 0 });
  assert.deepEqual(cutoff.map((c) => c.key), ['p27'], 'the 16-bit cutoff as one NRPN (both bytes)');
  assert.deepEqual(cutoff[0].out.flat().slice(-1), [777 & 0x7f]);
  // a change no parameter message carries (byte 0, kept as read): the whole edit buffer instead
  const odd = Uint8Array.from(a); odd[0] = 5;
  assert.equal(G.changeMessages(prog, a, odd, { channel: 0 }), null);
  // the name: twenty NRPNs from the name box
  const named = F.setName(Uint8Array.from(a), 'Renamed');
  assert.deepEqual(G.changeMessages(prog, a, named, { channel: 0 }).map((c) => c.key), ['name']);
});

test('Fourm Generator page (fake DOM): genetics, play, edit, the morpher\'s sends, the patch maker', async () => {
  const restore = installFakeDom();
  try {
    const { generatorView } = await import('../js/devices/generic/views/generator.js');
    const sent = [];
    const g = new Emitter();
    const mother = prg('Mother', (d) => { d[29] = 10; });
    Object.assign(g, {
      def, entry: { model: 'Fourm' }, ctx: { channel: 0, deviceId: 0, names: {}, data: {} }, objectData: { program: mother }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
      setBusy() {}, error: (e) => { throw e; }, connected: true, setSlotName() {},
      client: { pending: 0, on() {}, off() {}, sendNow: (b) => sent.push(Array.from(b)), send: async (b) => { sent.push(Array.from(b)); } },
      setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
    });
    const root = document.createElement('div');
    const view = generatorView(root, g, {}, prog);
    for (const t of ['Program Genetics', 'Program Morpher', 'Patch Maker']) assert.ok(byText(root, 'h2', t), t);
    const keeps = root.findAll((e) => e.tagName === 'LABEL' && e.classList.contains('gen-keep')).map((e) => e.textContent.trim());
    assert.ok(keeps.includes('Oscillators') && keeps.includes('Sequencer') && keeps.includes('Name'), keeps.join());
    // the mother from the Program page, the father: a changed program on the page
    const pagePick = (which) => root.findAll((e) => e.classList?.contains('gen-parent') && e.textContent.startsWith(which))[0]
      .findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Program page')[0];
    pagePick('Mother (A)').click();
    g.objectData.program = prg('Father', (d) => { d[29] = 88; });
    pagePick('Father (B)').click();
    assert.ok(byText(root, 'b', 'Mother (A): Mother') && byText(root, 'b', 'Father (B): Father'));
    // the morpher: the first move sends the whole edit buffer, the next only NRPN changes
    sent.length = 0;
    const slider = root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'range')[0];
    slider.value = '25'; slider.dispatchEvent(new Event('input'));
    await settle(30);
    assert.equal(sent.length, 1);
    assert.ok(F.isEdit(sent[0]));
    assert.equal(F.decodeProgram(sent[0]).data[29], 30, 'a quarter of the way: 10 + (88 - 10) / 4');
    slider.value = '75'; slider.dispatchEvent(new Event('input'));
    await settle(30);
    assert.ok(sent.length > 1 && sent.slice(1).every((m) => m[0] === 0xb0), 'then NRPN only');
    assert.ok(sent.slice(1).some((m, i, all) => m[1] === 0x62 && m[2] === 29 && all[i + 2]?.[2] === 69 && all[i - 1][2] === 0), 'NRPN 29 = 69');
    // Keep: the morph on the Program page, named "A>B"
    byText(root, 'button', 'Keep on the Program page').click();
    assert.equal(F.nameOf(g.objectData.program), 'Mother>Father');
    assert.equal(g.objectData.program[29], 69);
    byText(root, 'button', 'Generate').click();
    const rows = root.findAll((e) => e.tagName === 'TR' && e.parentNode?.parentNode?.classList?.contains('gen-kids'));
    assert.equal(rows.length, 16);
    // Play: the child to the edit buffer (03); Edit: onto the Program page
    rows[3].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Play')[0].click();
    assert.ok(F.isEdit(sent.at(-1)), 'Play sends the edit buffer');
    rows[3].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Edit')[0].click();
    assert.deepEqual(Array.from(g.objectData.program), Array.from(F.decodeProgram(sent.at(-1)).data));
    assert.ok(rows[0].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Store…').length && rows[0].findAll((e) => e.textContent === 'Save').length);
    // after Play the unit holds that child: the morpher's next move sends only what differs from it
    sent.length = 0;
    slider.value = '50'; slider.dispatchEvent(new Event('input'));
    await settle(30);
    assert.ok(sent.length > 0 && sent.every((m) => m[0] === 0xb0), 'NRPN changes from the child played');
    // the patch maker: the filter from B, the rest from A; built, played and opened
    sent.length = 0;
    const filterSel = root.findAll((e) => e.tagName === 'SELECT' && e.attributes['aria-label'] === 'filter')[0];
    filterSel.value = 'b'; filterSel.dispatchEvent(new Event('change'));
    byText(root, 'button', 'Build, play and open').click();
    assert.equal(g.objectData.program[29], 88);
    assert.equal(F.nameOf(g.objectData.program), 'Mother');
    assert.ok(F.isEdit(sent.at(-1)));
    // Store… writes a program dump into the chosen slot
    sent.length = 0;
    rows[0].findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Store…')[0].click();
    await answer('Next');
    await answer('Store');
    assert.ok(F.isProgram(sent.at(-1)) && sent.at(-1)[4] === 0 && sent.at(-1)[5] === 0, 'U1-001');
    view.destroy();
  } finally { restore(); }
});

test('Fourm definition: the Generator page is the generic one; the actions; the Banks page', () => {
  const labels = prog.actions.map((a) => a.label);
  for (const l of ['Open file…', 'Save .fourm_prog', 'Copy / paste…', 'Templates…', 'Initialize…', 'Snapshots…']) assert.ok(labels.includes(l), l);
  assert.deepEqual(def.pages.map((p) => p.label), ['Banks']);
  for (const p of def.pages) assert.equal(typeof p.view, 'function');
  assert.ok(G.generatorOf(prog), 'program.generator');
  assert.equal(prog.generator.file.accept, F.FILE_ACCEPT);
});

test('Fourm files from an editor installer (when extracted in re/): a factory file of Sequential\'s U1 + F2, a Basic Program file', { skip: !RES }, async () => {
  const dat = fs.readFileSync(`${RES}/FOURM_factory.dat`);
  const r = S.readFile(new Uint8Array(dat), 'FOURM_factory.dat');
  assert.equal(r.kind, 'data');
  assert.equal(r.items.length, 256);
  assert.deepEqual([r.items[0].bank, r.items[255].bank], [2, 3]);
  if (fs.existsSync(DL)) {
    const seq = [...messages(fs.readFileSync(`${DL}/x_Fourm-Factory-Programs_U1/Fourm Factory Programs_U1/Fourm_Factory_Programs_U1_USER_v1.0.syx`)),
      ...messages(fs.readFileSync(`${DL}/x_Fourm-Factory-Programs_F2/Fourm Factory Programs_F2/Fourm_Factory_Programs_F2_FACTORY_V1.0.syx`))];
    r.items.forEach((it, i) => assert.deepEqual(Array.from(it.data), Array.from(F.decodeProgram(seq[i]).data), `record ${i}`));
  }
  for (const it of r.items) for (const q of prog.params) assert.ok(inRange(q, readParam(it.data, q)), `${it.name} ${q.key}`);
  assert.ok(Buffer.compare(Buffer.from(S.wrap('data', r.items.map((it) => it.data))), dat) === 0, 'the editor writes the factory file byte for byte');
  const f2 = `${DL}/x_Fourm-Factory-Programs_F2/Fourm Factory Programs_F2/Fourm_Factory_Programs_F2_FACTORY_V1.0.syx`;
  if (fs.existsSync(f2)) {
    const syx = S.bankSyx(r.items.slice(128).map((it) => ({ data: it.data, bank: it.bank, prog: it.prog })));
    assert.ok(Buffer.compare(Buffer.from(syx), fs.readFileSync(f2)) === 0, 'its F2 records as a .syx bank: Sequential\'s F2 file byte for byte');
  }
  const basic = S.readFile(new Uint8Array(fs.readFileSync(`${RES}/Basic Program.fourm_prog`)), 'Basic Program.fourm_prog');
  assert.equal(basic.kind, 'prog');
  assert.equal(basic.items[0].name, 'Basic Program');
  assert.equal(basic.items[0].data[0], 0, 'that Basic Program has format byte 0 (the factory programs 1)');
  // the generator's file hooks read and write the same files
  const items = await prog.generator.file.read(new Uint8Array(dat), 'FOURM_factory.dat');
  assert.deepEqual([items.length, items[0].label, items[0].name], [256, 'F1-001', r.items[0].name]);
  const saved = await prog.generator.file.save(r.items[0].data);
  assert.equal(saved.bytes.length, 4096);
  assert.match(saved.name, /\.fourm_prog$/);
});
