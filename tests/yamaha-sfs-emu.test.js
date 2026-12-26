// Hard disks of the Yamaha A3000, A4000 and A5000 against the units' own OS in the emulators: the OS loads a volume made here and saves one that is read here.
// Skipped without the OS in re/yamaha/a3k (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import { A3000, A4000, A5000 } from '../js/devices/defs/yamaha-aseries-models.js';
import { make as wire } from '../js/devices/defs/yamaha-aseries-wire.js';
import { make as soundOf } from '../js/devices/defs/yamaha-aseries-sound.js';
import { make as diskOf } from '../js/devices/defs/yamaha-aseries-disk.js';
import { make as pagesOf } from '../js/devices/defs/yamaha-aseries-pages.js';
import { make as seqOf } from '../js/devices/defs/yamaha-aseries-seq.js';
import { openDisk, newDisk } from '../js/devices/defs/yamaha-sfs.js';

installFakeDom();
const here = (...f) => f.every((x) => existsSync(new URL(`../re/yamaha/a3k/${x}`, import.meta.url))), timeout = 1800000, wave = (n, f = 0.1) => Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin(i * f)));
const kit = (M) => ({ W: wire(M), S: soundOf(M), D: diskOf(M), G: pagesOf(M), Q: seqOf(M) });
/** Two long arrays (a failed deepEqual would print them). */
const alike = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
/** Differences outside what the unit writes for itself: pointers, the equalizer's numbers, marks, the programs that use it, the last page of each key, the disk it shows. */
const differ = (W, a, b) => { const o = [], sy = a[0] === undefined || a.length === W.SIZE.SY, k = a[0] === W.SB ? 0x30 : 0; for (let i = 0; i < Math.max(a.length, b.length); i++) { const p = i + k; if (a[i] === b[i] || i === 1) continue; if (sy ? (i > 0x3c && i < (W.SIZE.SY > 2000 ? 0x5f : 0x50)) || i >= 0x65c || i === 0x3de || i === 0x1ba || (i > 0x1d6 && i < 0x1dc) : (i >= 0x12 && i < 0x40) || (p >= 0x60 && p < 0x70 && !k) || (p >= 0x80 && p < 0x99) || (p >= 0x115 && p < 0x124) || (a[0] === W.PG && i >= W.SIZE.PG && ((i - W.SIZE.PG) % W.SIZE.LINK) >> 2 === 4) || (k && i >= W.SIZE.SB && (i - W.SIZE.SB) % 20 > 15)) continue; o.push(i.toString(16)); } return o; };
/** The unit with a disk in its drive; act('k12 w500 n5'): a key, a wait in ms, a knob by one (N: back). */
async function unit(M, W, image) {
  const Em = await import(M.later ? '../tools/yamaha/a5000_emu.mjs' : '../tools/yamaha/a3000_emu.mjs'), u = new Em[M.name](); u.hd = { id: 0, bytes: image }; let bulk = false;
  if (M.later) { u.boot(); u.go = (b) => { const q = W.asked(b); if (q) return u.ask(b, 400, 200000); u.send(b); while (u.midiIn.length) u.ms(5); u.ms(5); return u.msgs(); }; return u; }
  u.ms(9000); const send = (b) => { u.rx.push(...b); while (u.rx.length) u.ms(5); }; u.act = (s) => { for (const t of s.split(' ')) { const v = +t.slice(1); if (t[0] === 'k') { send(W.key(v, true)); u.ms(90); send(W.key(v, false)); u.ms(400); } else if (t[0] === 'n' || t[0] === 'N') { send(W.knob(v, t[0] === 'n' ? 1 : -1)); u.ms(100); } else u.ms(v); } return u; };
  u.go = (b) => { u.tx = []; send(b); let n = 0, last = u.cycles; const end = u.cycles + 60000 * 20000; while (u.cycles < end && u.cycles - last < 400 * 20000) { u.ms(20); if (u.tx.length !== n) { n = u.tx.length; last = u.cycles; } } const o = []; let c = null; for (const [, v] of u.tx) { if (v === 0xf0) c = [v]; else if (v < 0xf8 && c) { c.push(v); if (v === 0xf7) { o.push(c); c = null; } } } return o; }; return u;
}
/** Asks for one object; a second time where the first gets no answer (the unit may still show a message). */
const reader = (W, u) => { const once = (tag, n) => W.parseAll(u.go(W.ask(tag, n)).map((m) => Uint8Array.from(m)))[0]?.data; return (tag, n) => once(tag, n) ?? once(tag, n) ?? []; };
const KEYS = { later: { mount: 'w2000 k12 w5000 k4 w2500 n2 w3000 k3 w4000', load: 'k18 w2000 k18 w30000', settings: 'k6 w1500 k18 w1500 n1 w1500 k18 w1500 k18 w12000 k9 k12 w3000 k4 w2500 n2 w4000 k3 w4000', make: 'k15 w8000', save: 'k6 w1500 k15 w1500 k18 w2500 k18 w60000', keep: 'k9 k12 w3000 k3 w1500 k6 w1500 k18 w1500 k18 w1500 k18 w12000' },
  first: { mount: 'k12 w3000 k4 w1500 k4 w1500 n5 w6000 k3 w4000', load: 'k17 w2000 k18 w20000', settings: 'k13 w1500 k4 w1500 k6 w1500 n1 w500 k14 w1500 k18 w9000 k12 w3000 k4 w1500 N5 w2000 n5 w5000 k3 w4000', make: 'k18 w10000', save: 'k9 w3000 k18 w3000 k14 w3000 k18 w30000', keep: 'k13 w1500 k4 w1500 k6 w1500 k14 w3000 k18 w5000' } };

for (const M of [A3000, A4000, A5000]) test(`${M.name} ${M.os}: the OS loads a volume and settings from a hard disk made here, and what it saves reads the same`, { skip: !here(...(M.later ? ['m15.bin', 's15.bin'] : ['a3.bin'])) && 'the OS is not here', timeout }, async () => {
  const { W, S, D, G, Q } = kit(M), K = M.later ? KEYS.later : KEYS.first; let image; G._pages.save.file = (b) => { image = b; };
  const { sample, waves } = S.soundToSample('Both sides', [wave(3001), wave(3001, 0.17)], 44100, { start: 1000, end: 2999 }), L = S.soundToSample('Longer', [wave(20001, 0.05)], 32000), bank = W.addMember(S.newBank('A bank'), 'Both sides'), pg = W.putText(W.addLink(W.addLink(S.newProgram('003'), 'A bank', W.SB), 'Longer', W.SP), 0x40, 'FromDisk', 8), sy = S.newSystem(); sample[0xd2] = 77; sy[0x1b] = 9;
  const t = [0, 0x90, 60, 100, 0x30, 0x90, 60, 0, 0, 0xff, 0x2f, 0], ascii = (s) => [...s].map((c) => c.charCodeAt(0)), song = Q.fromMidi(Uint8Array.from([...ascii('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, ...ascii('MTrk'), 0, 0, 0, t.length, ...t]), 'Tune').data, all = [...waves, sample, ...L.waves, L.sample, bank, pg, song];
  const d = { label: 'Made here', objects: [], others: [], hard: null }; G.putOnDisk(d, [{ type: W.SY, name: D.SETTINGS, data: sy }, ...G.toItems(all)]); await G.saveDisk(d, 'Made here', 8); const u = await unit(M, W, new Uint8Array(await image.arrayBuffer())), read = reader(W, u);
  u.act(K.mount); u.act(K.load); const same = (x, y) => (x[0] === W.WD ? assert.ok(alike(y.slice(W.SIZE.WD), x.slice(W.SIZE.WD)), `${W.nameOf(x)}: ${y.length} ${x.length}`) : assert.deepEqual(differ(W, x, y), [], W.nameOf(x))); for (const x of all) same(x, read(W.TAG_OF[x[0]], W.nameOf(x)));
  u.act(K.settings); assert.equal(read('SY')[0x1b], 9); assert.deepEqual(differ(W, sy, read('SY')), [], 'the settings');
  u.act(K.make); u.act(K.save); u.act(K.keep); const hd = await openDisk(new Blob([u.hd.bytes])), p = hd.partitions[0], v = await p.volumes(); assert.deepEqual(v.map((x) => x.name).sort(), ['Made here', 'New Volume']); const back = D.readVolume((await p.files(v.find((x) => x.name === 'New Volume').node)).files); assert.deepEqual([back.others, back.bad], [[], []]);
  for (const x of all) if (x[0] !== W.SQ || M.later) same(x, back.objects.find((o) => o.type === x[0] && o.name === W.nameOf(x))?.data ?? []); assert.deepEqual(differ(W, sy, D.readVolume((await p.settings()).filter((f) => f.name.trimEnd() === D.SETTINGS)).objects[0].data), [], 'the settings it saved');
  // its files again, written here: the same but for addresses in its memory
  const files = [...(await p.files(v.find((x) => x.name === 'New Volume').node)).files], mine = D.volumeFiles(back.objects).files; for (const f of files) { const m = mine.find((x) => x.folder === f.folder && x.name === f.name), l = []; f.bytes.forEach((b, i) => { if (b !== m.bytes[i] && !(i >= 0x42 && i < 0x48) && !(i >= 0x6c && i < 0x78)) l.push(i.toString(16)); }); assert.deepEqual([f.bytes.length, l], [m.bytes.length, []], `${f.folder} ${f.name}`); }
});

test('A4000 1.50: a wave in more than a hundred pieces, and the second of two partitions', { skip: !here('m15.bin', 's15.bin') && 'the OS is not here', timeout }, async () => {
  const M = A4000, { W, S, D } = kit(M), L = S.soundToSample('Pieces', [wave(60001)], 44100), hd = await openDisk(newDisk(16 * 1048576, ['One', 'Two'])), [one, two] = hd.partitions, { files } = D.volumeFiles(pagesOf(M).toItems([L.sample, ...L.waves])); for (let c = one.first + 6; c < one.clusters; c += 2) one.mark(c, 1, true);
  await one.putVolume('Holes', files, D.VOLUME); await two.putVolume('Other', files, D.VOLUME); for (const p of [one, two]) await p.flush(); const u = await unit(M, W, new Uint8Array(await hd.source.toBlob().arrayBuffer())); u.act(KEYS.later.mount); u.act(KEYS.later.load); const r = reader(W, u)('WD', 'Pieces'); assert.ok(alike(r.slice(W.SIZE.WD), L.waves[0].slice(W.SIZE.WD)), `${r.length}`);
});
