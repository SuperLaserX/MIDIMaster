// The MV-1's Samples page (js/devices/defs/roland-mv1-samples.js over js/core/sample/page.js), clicked through on a card in
// memory and, when a copy of a real card is there (re/, not in the repository), on its folders. All sounds are made here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakeDom, settle, answer, change, openDialog } from './helpers/fakedom.js';
import { diskDir } from './helpers/diskdir.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { h } = await import('../js/core/ui/dom.js');
const { default: mv1 } = await import('../js/devices/defs/roland-mv1.js');
const { mv1SamplesPage: page, NAME, GUIDE, OPEN, demoFiles, _test: U } = await import('../js/devices/defs/roland-mv1-samples.js');
const { readBankList } = await import('../js/devices/defs/zencore-sample-bank.js');
const { tickRange } = await import('../js/core/sample/page.js');
const { probe, readAudio, wavBytes } = await import('../js/core/sample/file.js');
const { memoryDir, SampleFolder } = await import('../js/core/sample/folder.js');
const { refusal, target } = await import('../js/core/sample/convert.js');

const tone = (rate, s, a = 0.5, f = 300) => Float32Array.from({ length: Math.round(rate * s) }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / rate));
const wav = (rate, s, bits = 16, ch = 1, float = false, a = 0.5) => wavBytes({ channels: Array.from({ length: ch }, () => tone(rate, s, a)), rate, bits, float });
/** A made-up sample bank with the layout of the card's: [{ name, rate, ch, frames }]. */
function bank(list) {
  const u = (...v) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeUInt32LE(x, 4 * i)); return b; };
  const recs = list.map((x) => { const b = Buffer.alloc(64); b.write(x.name.padEnd(16)); return b; }); const n = list.length;
  const P = Buffer.concat([u(n, 64, 16 + 4 * n, 0), Buffer.alloc(4 * n), ...recs]);
  const snd = list.map((x) => { const b = Buffer.alloc(156 + 2 * x.ch * x.frames); b.write('SMPd'); b[8] = 0x30 + x.ch; b[9] = 0x10; b[10] = 2; b.writeUInt32LE(x.rate, 12); return b; });
  let at = 16 + 16 * n; const idx = snd.map((b, i) => { const e = u(i, at, b.length, 0); at += b.length; return e; });
  const D = Buffer.concat([u(n, 0, at, 0), ...idx, ...snd]); const head = Buffer.alloc(16); head.write('SVZa');
  return new Uint8Array(Buffer.concat([head, Buffer.from('USPaZCOR'), u(48, P.length), Buffer.from('USDaZCOR'), u(48 + P.length, D.length), P, D]));
}
const FILES = () => ({
  'Kick.wav': wav(44100, 0.2), 'Own/Pad 96.wav': wav(96000, 0.5, 24, 2), 'Own/Old.wav': wav(22050, 0.3), 'Own/Float.wav': wav(44100, 0.3, 32, 1, true),
  'P01/Bank.svz': bank([{ name: 'Made up 1', rate: 44100, ch: 2, frames: 44100 }, { name: 'Two', rate: 48000, ch: 1, frames: 480 }]), 'P01/pack.sdz': new Uint8Array(9), 'EXPORT/exp.wav': wav(44100, 0.1),
});
const card = () => memoryDir('SD', { 'ROLAND/MV/PROJECT/a.mvp': new Uint8Array([1, 2, 3]), 'ROLAND/SOUND/x.wav': wav(44100, 0.1), ...Object.fromEntries(Object.entries(FILES()).map(([k, v]) => [`ROLAND/MV/SAMPLE/${k}`, v])) });

function setup(picked) {
  const errors = []; const subs = []; const samples = new Map();
  const lib = {
    subs: () => subs, async createSub(name) { subs.push({ id: `s${subs.length}`, name, patches: [] }); return subs.at(-1).id; },
    async addPatches(id, list, smp) { subs.find((s) => s.id === id).patches.push(...list); for (const x of smp) samples.set(x.id, x); },
    async allRows() { return subs.flatMap((s) => s.patches.map((p) => ({ sub: s.id, id: p.id, name: p.name, model: 'Sample', subName: s.name, samples: p.samples.length }))); },
    async getPatch(s, id) { return subs.find((x) => x.id === s).patches.find((p) => p.id === id); }, async getSample(_s, id) { return samples.get(id); },
  };
  const g = Object.assign(new Emitter(), { def: mv1, entry: { id: 'roland-mv1', model: 'MV-1', maker: 'Roland' }, error: (e) => errors.push(e.message), host: { shell: { mainLibrary: async () => lib } } });
  const root = h('div'); globalThis.showDirectoryPicker = async () => picked;
  const v = page.view(root, g);
  const find = (label, el = root) => el.findAll((e) => e.tagName === 'BUTTON' && (typeof label === 'string' ? e.textContent.trim() === label : label.test(e.textContent)))[0];
  const click = async (label, n = 10) => { const b = find(label); assert.ok(b, `button ${label}`); assert.ok(!b.disabled, `button ${label} is off`); b.click(); await settle(n); };
  const row = (re) => root.findAll((e) => e.tagName === 'TR' && re.test(e.textContent)).at(-1);
  const drop = async (files) => { const box = root.childNodes[1]; box.dispatchEvent(Object.assign(new Event('drop'), { preventDefault() {}, dataTransfer: { files, items: [] } })); await settle(12); };
  const field = (label, el = root) => el.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith(label))[0].findAll((e) => ['SELECT', 'INPUT'].includes(e.tagName))[0];
  return { g, root, v, errors, subs, st: page.stateOf(g), find, click, row, drop, field, tick: (re) => { const b = row(re).findAll((e) => e.tagName === 'INPUT')[0]; b.checked = !b.checked; b.click(); } };
}
const file = (name, b) => new File([b], name);
const fold = (c) => new SampleFolder(c.sub('ROLAND').sub('MV').sub('SAMPLE'));
/** Everything on the card outside ROLAND/MV/SAMPLE, and its banks and packs: none of it may ever change. */
const outside = async (c) => { const out = {}; const walk = async (d, at) => { for await (const [n, x] of d.entries()) { const p = `${at}/${n}`; if (x.kind === 'directory') await walk(x, p); else if (!p.startsWith('/ROLAND/MV/SAMPLE/') || !/\.wav$/i.test(n)) out[p] = Buffer.from(await (await x.getFile()).arrayBuffer()).toString('hex'); } }; await walk(c, ''); return out; };

test('the limits are the manual\'s: tones 32-96 kHz 16 / 24-bit, looper 44.1 kHz up to 32-bit float', async () => {
  const i = (o) => ({ kind: 'wav', rate: 44100, bits: 16, float: false, channels: 2, frames: 9, problem: null, ...o });
  const says = (o) => [U.TONES, U.LOOPER, U.BOTH].map((u) => !refusal(i(o), u));
  assert.deepEqual(says({}), [true, true, true]); assert.deepEqual(says({ rate: 48000 }), [true, false, false]); assert.deepEqual(says({ bits: 32, float: true }), [false, true, false]); assert.deepEqual(says({ bits: 32 }), [false, true, false]);
  assert.deepEqual(says({ rate: 31999 }), [false, false, false]); assert.deepEqual(says({ rate: 32000 }), [true, false, false]); assert.deepEqual(says({ rate: 96000, bits: 24 }), [true, false, false]); assert.deepEqual(says({ rate: 96001 }), [false, false, false]);
  const t = target(i({ rate: 96000, bits: 32, float: true }), U.BOTH); assert.deepEqual([t.rate, t.bits, t.float], [44100, 24, false]);
  assert.ok(mv1.pages.includes(page)); assert.equal(page.key, 'samplecard');
  assert.ok(OPEN.some((s) => /STORAGE MODE/.test(s)) && GUIDE.length === 5);
  for (const [p, b] of Object.entries(demoFiles())) { const x = await probe(new Blob([b])); assert.equal(x.problem, null, p); assert.ok(p.split('/')[1].length - 4 <= NAME.length); }
});

test('ticking a range with Shift, either way, on and off', () => {
  const s = new Set(); const o = ['a', 'b', 'c', 'd']; tickRange(s, o, 'b', true, null, false); tickRange(s, o, 'd', true, 'b', true); assert.deepEqual([...s], ['b', 'c', 'd']); tickRange(s, o, 'a', false, 'c', true); assert.deepEqual([...s], ['d']); tickRange(s, o, 'a', true, 'gone', true); assert.deepEqual([...s], ['d', 'a']);
});

test('a sample bank: its list, never its sound; damaged ones are told', async () => {
  const b = bank([{ name: 'Made up 1', rate: 44100, ch: 2, frames: 1000 }, { name: 'Two', rate: 48000, ch: 1, frames: 333 }]);
  assert.deepEqual(await readBankList(new Blob([b])), [{ name: 'Made up 1', rate: 44100, channels: 2, frames: 1000 }, { name: 'Two', rate: 48000, channels: 1, frames: 333 }]);
  await assert.rejects(readBankList(new Blob([b.slice(0, 1000)])), /damaged/); assert.equal(await readBankList(new Blob([new Uint8Array(99)])), null);
});

test('the page: opening, what each file works for, search in banks, a wrong folder', async () => {
  const c = card(); const T = setup(memoryDir('Other'));
  assert.match(T.root.textContent, /PLEASE CONNECT USB CABLE/);
  await T.click('Open the card...'); assert.match(T.errors.pop(), /No ROLAND\/MV\/SAMPLE folder in "Other"/);
  globalThis.showDirectoryPicker = async () => { throw Object.assign(new Error('no'), { name: 'AbortError' }); }; await T.click('Open the card...'); assert.deepEqual(T.errors, []);
  globalThis.showDirectoryPicker = async () => c; await T.click('Open the card...');
  assert.match(T.row(/^Kick\.wav/).textContent, /Tones, kits, vocals, Looper/); assert.ok(T.row(/^Kick\.wav/).findAll((e) => e.tagName === 'BUTTON' && e.attributes['aria-label'] === 'Play Kick.wav').length, 'it can be played'); assert.match(T.row(/Pad 96/).textContent, /96 kHz 24-bit stereoTones, kits, vocals$/);
  assert.match(T.row(/Old\.wav/).textContent, /Not taken: 22\.05 kHz/); assert.match(T.row(/Float\.wav/).textContent, /float monoLooper$/); assert.match(T.row(/Bank\.svz/).textContent, /Sample bank, 2 samples/); assert.match(T.row(/pack\.sdz/).textContent, /Licensed pack: not opened/);
  assert.equal(T.row(/Bank\.svz/).findAll((e) => e.tagName === 'INPUT').length, 0, 'a bank cannot be ticked'); assert.equal(T.row(/pack\.sdz/).findAll((e) => e.tagName === 'BUTTON').length, 0);
  T.row(/Bank\.svz/).click(); await settle(); assert.match(T.root.textContent, /Made up 1/); assert.match(T.root.textContent, /stored scrambled/); assert.match(T.root.textContent, /0:01\.000/);
  const q = T.root.findAll((e) => e.attributes.type === 'search' || e.type === 'search')[0]; q.value = 'made up'; q.dispatchEvent(new Event('input')); assert.ok(T.row(/Bank\.svz/)); assert.equal(T.st.ticked.size, 0); assert.ok(!T.root.findAll((e) => e.tagName === 'TR' && /Kick\.wav/.test(e.textContent)).length);
  assert.deepEqual(T.errors, []); T.v.destroy();
});

test('adding files: converted, named, copied; nothing on the card is replaced', async () => {
  const c = card(); const T = setup(c); const before = await outside(c); const old = Buffer.from(await fold(c).read('Kick.wav'));
  // the copy list's row: it has the box for the new name (the folder's list may hold a file of the same name)
  const planRow = (re) => T.root.findAll((e) => e.tagName === 'TR' && re.test(e.textContent) && e.findAll((x) => x.classList.contains('smp-file')).length)[0];
  await T.click('Open the card...');
  const fits = wav(44100, 0.25); await T.drop([file('Kick.wav', fits), file('A long name for a snare.wav', wav(48000, 1, 24, 2)), file('broken.wav', new Uint8Array(60)), file('notes.txt', new Uint8Array(5))]);
  assert.match(openDialog().textContent, /broken\.wav: Not a WAV/); await answer('OK');
  assert.match(T.root.textContent, /2 of 2 ticked/); assert.match(T.row(/A long name/).textContent, /48 kHz 24-bit stereo44\.1 kHz 24-bit stereo/); assert.match(planRow(/^Kick\.wav0/).textContent, /copied as it is/);
  const name = (re) => planRow(re).findAll((e) => e.classList.contains('smp-file'))[0];
  assert.equal(name(/^Kick\.wav0/).value, 'Kick 2'); change(name(/^Kick\.wav0/), 'kick'); assert.match(planRow(/^Kick\.wav0/).textContent, /Already in the folder/); assert.ok(T.find('Copy 1 file onto the card'));
  change(name(/^Kick\.wav0/), 'New: kick'); assert.equal(name(/^Kick\.wav0/).value, 'New kick');
  await T.click('Copy 2 files onto the card', 40); assert.deepEqual(T.errors, []); assert.equal(T.st.plan.length, 0);
  const f = fold(c); assert.deepEqual(Buffer.from(await f.read('New kick.wav')), Buffer.from(fits)); const s = await probe(await f.file('A long name for.wav')); assert.deepEqual([s.rate, s.bits, s.channels, s.frames], [44100, 24, 2, 44100]);
  assert.deepEqual(Buffer.from(await f.read('Kick.wav')), old); assert.deepEqual(await outside(c), before); T.v.destroy();
});

test('the editor: undo, save as new, replace with a backup, put back, slices into the copy list', async () => {
  const c = card(); const T = setup(c); const f = fold(c); const old = Buffer.from(await f.read('Kick.wav')); const before = await outside(c);
  await T.click('Open the card...'); T.row(/Kick\.wav/).click(); await settle();
  assert.ok(T.find('Save as a new file...').disabled); await T.click('Reverse'); await T.click('Normalize'); assert.match(T.root.textContent, /Not saved yet/);
  await T.click('Undo'); await T.click('Undo'); assert.ok(T.find('Replace the file...').disabled, 'back to the start'); await T.click('Redo');
  await T.click('Save as a new file...'); await answer('Save'); await settle(20); assert.deepEqual(T.errors, []); assert.deepEqual(Buffer.from(await f.read('Kick.wav')), old);
  const made = readAudio(await f.read('Kick 2.wav')).channels[0]; const src = readAudio(old).channels[0]; assert.equal(made.length, src.length); assert.ok(made.every((v, i) => Math.abs(v - src[src.length - 1 - i]) < 5 / 32768));
  await T.click('Replace the file...'); await answer('Replace'); await settle(20); assert.deepEqual(T.errors, []);
  const kept = (await f.list()).files.filter((x) => x.dir === 'MIDIMaster backup'); assert.equal(kept.length, 1); assert.deepEqual(Buffer.from(await f.read(kept[0].path)), old); assert.ok(!Buffer.from(await f.read('Kick.wav')).equals(old));
  await T.click('Put back...'); await answer('Put back'); await settle(20); assert.deepEqual(Buffer.from(await f.read('Kick.wav')), old); assert.equal((await f.list()).files.filter((x) => x.dir === 'MIDIMaster backup').length, 2);
  T.row(/Kick\.wav/).click(); await settle(); await T.click('Slice'); change(T.field('Equal parts'), '4'); await T.click('Cut equally'); assert.match(T.root.textContent, /4 parts/); await T.click('Make 4 files', 20);
  assert.deepEqual(T.st.plan.map((r) => [r.source, r.info.frames]), [1, 2, 3, 4].map((n) => [`Kick 0${n}.wav`, 2205])); await T.click('Copy 4 files onto the card', 40);
  const parts = []; for (const n of [1, 2, 3, 4]) parts.push(...readAudio(await f.read(`Kick 0${n}.wav`)).channels[0]); assert.deepEqual(parts, [...src], 'the parts together are the sample');
  assert.deepEqual(T.errors, []); assert.deepEqual(await outside(c), before); T.v.destroy();
});

test('ticked files: convert with backup, move, rename, delete after a question, folders', async () => {
  const c = card(); const T = setup(c); const f = fold(c); const before = await outside(c); const old = Buffer.from(await f.read('Own/Old.wav'));
  await T.click('Open the card...'); T.tick(/Old\.wav/); T.tick(/Float\.wav/); await T.click('Convert...'); assert.match(openDialog().textContent, /2 files change/); await answer('Convert'); await settle(40);
  assert.deepEqual(T.errors, []); const i = await probe(await f.file('Own/Old.wav')); assert.deepEqual([i.rate, i.bits, i.frames], [44100, 16, 13230]); assert.equal((await probe(await f.file('Own/Float.wav'))).bits, 24);
  const kept = (await f.list()).files.find((x) => /backup\/Own\/Old /.test(x.path)); assert.deepEqual(Buffer.from(await f.read(kept.path)), old);
  await T.click('New folder...'); openDialog().findAll((e) => e.tagName === 'INPUT')[0].value = 'Drums'; await answer('Make'); await settle(); assert.equal(T.st.dir, 'Drums');
  T.row(/^All folders/).click(); await settle(); assert.equal(T.st.ticked.size, 2); await T.click('Move...'); change(openDialog().findAll((e) => e.tagName === 'SELECT')[0], 'Drums'); await answer('Move'); await settle(20);
  assert.ok(await f.exists('Drums/Old.wav')); assert.ok(!(await f.exists('Own/Old.wav'))); assert.deepEqual([...T.st.ticked].sort(), ['Drums/Float.wav', 'Drums/Old.wav']);
  T.row(/Old\.wav/).click(); await settle(); const nm = T.root.findAll((e) => e.classList.contains('smp-file'))[0]; change(nm, 'Snap'); await settle(20); assert.ok(await f.exists('Drums/Snap.wav')); assert.equal(T.st.sel.path, 'Drums/Snap.wav');
  change(T.root.findAll((e) => e.classList.contains('smp-file'))[0], 'Fl?oat'); await settle(); assert.match(T.errors.pop(), /cannot be the name/); change(T.root.findAll((e) => e.classList.contains('smp-file'))[0], 'float'); await settle(20); assert.match(T.errors.pop(), /already there/); assert.ok(await f.exists('Drums/Snap.wav'));
  await T.click('Delete...'); assert.match(openDialog().textContent, /Drums\/Float\.wavDrums\/Snap\.wav/); await answer('Cancel'); assert.ok(await f.exists('Drums/Float.wav')); await T.click('Delete...'); await answer('Delete'); await settle(20); assert.ok(!(await f.exists('Drums/Float.wav')));
  T.row(/^Drums/).click(); await settle(); await T.click('Delete folder...'); await answer('Delete'); await settle(20); assert.ok(!(await f.list()).folders.includes('Drums'));
  T.row(/^P01/).click(); await settle(); await T.click('Delete folder...'); assert.equal(openDialog(), null, 'a folder with a bank is kept'); T.row(/^EXPORT/).click(); await settle(); assert.equal(T.find('Delete folder...'), undefined, 'the MV-1\'s own export folder is kept');
  assert.deepEqual(T.errors, []); assert.deepEqual(await outside(c), before); T.v.destroy();
});

test('Head Library: ticked files in, and out again into the copy list; the state stays while another page is shown', async () => {
  const c = card(); const T = setup(c); await T.click('Open the card...'); T.tick(/Pad 96/); T.tick(/Kick/); await T.click('To Head Library...'); await answer('Add'); await settle(12);
  assert.deepEqual(T.errors, []); assert.deepEqual(T.subs[0].patches.map((p) => [p.name, p.kind]), [['Kick', 'sample'], ['Pad 96', 'sample']]);
  await T.click('From the Head Library...'); const d = openDialog(); assert.match(d.textContent, /Kick/); d.findAll((e) => e.tagName === 'TR' && /Pad 96/.test(e.textContent))[0].click(); await settle(); assert.match(d.textContent, /1 ticked/); await answer('To the copy list'); await settle(12);
  assert.deepEqual(T.st.plan.map((r) => [r.source, r.info.rate, r.info.bits]), [['Pad 96', 96000, 24]]); T.v.destroy();
  const root = h('div'); const v = page.view(root, T.g); assert.match(root.textContent, /Copy list1 of 1 ticked/); assert.match(root.textContent, /Kick\.wav/); v.destroy();
});

const REAL = new URL('../re/tmp/mv1samples/card/ROLAND/MV/SAMPLE/', import.meta.url);
test('a copy of a real card: 566 samples listed in 12 banks, and the folder handles on a disk', { skip: !fs.existsSync(REAL) && 'no copy of a card' }, async () => {
  const f = new SampleFolder(diskDir(new URL(REAL).pathname.replace(/^\/(\w:)/, '$1').replace(/\/$/, '')), { readOnly: true }); const { files } = await f.list(); const banks = files.filter((x) => /\.svz$/.test(x.name)); let n = 0;
  for (const b of banks) { const l = await readBankList(await f.file(b.path)); for (const s of l) { assert.match(s.name, /\S/); assert.ok([44100, 48000].includes(s.rate) && s.frames > 100); n++; } }
  assert.deepEqual([banks.length, n], [12, 566]);
});
test('changes on a real disk: write, a new spelling of a name, replace, folders', { skip: process.platform !== 'win32' && 'needs a disk that ignores case' }, async () => {
  const base = new URL('../re/tmp/mv1samples/disk/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'); if (!fs.existsSync(new URL('../re/', import.meta.url))) return;
  fs.mkdirSync(base, { recursive: true }); for (const e of fs.readdirSync(base)) if (/\.wav$/i.test(e)) fs.unlinkSync(base + e);
  const f = new SampleFolder(diskDir(base.replace(/\/$/, ''))); const a = wav(44100, 0.1);
  await f.write('one.wav', a); await f.move('one.wav', 'ONE.wav'); assert.deepEqual((await f.list()).files.map((x) => x.name), ['ONE.wav']); assert.deepEqual(Buffer.from(await f.read('one.wav')), Buffer.from(a));
  await assert.rejects(f.write('One.wav', a), /already there/); await f.makeFolder('Sub'); await f.move('ONE.wav', 'Sub/two.wav'); await assert.rejects(f.removeFolder('Sub'), /not empty/); await f.remove('Sub/two.wav'); await f.removeFolder('Sub'); assert.deepEqual(await f.list(), { files: [], folders: [] });
});
