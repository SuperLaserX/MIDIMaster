// Yamaha MO6 / MO8 and S90 ES: their files on a USB device, with our own data written and read again; and files their operating systems 1.02 and
// 1.03 saved in the project's emulator (re/yamaha/motif/saved-line, skipped without them): the same bytes again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import mo from '../js/devices/defs/yamaha-mo6.js';
import s90 from '../js/devices/defs/yamaha-s90es.js';
import es from '../js/devices/defs/yamaha-motif-es.js';
import { card as moCard } from '../js/devices/defs/yamaha-mo6-card.js';
import { card as s90Card } from '../js/devices/defs/yamaha-s90es-card.js';
import { card as esCard } from '../js/devices/defs/yamaha-motif-es-card.js';
import * as P from '../js/devices/defs/yamaha-motif-play.js';

const object = (def, key) => def.objects.find((o) => o.key === key), named = (def, key, name) => object(def, key).setName(object(def, key).init(), name);
const notes = (n) => Array.from({ length: n }, (_, i) => ({ tick: i * 240, note: 48 + i, vel: 100, gate: 200 }));
const label = (name) => Uint8Array.from({ length: 16 }, (_, i) => (i < 10 ? name.charCodeAt(i) || 0x20 : 0));
/** Everything a unit's file of everything holds, of our own. */
function full({ W, S, unit }) {
  const { def, layout = def } = unit, ws = { ...W.newWork(), name: 'OURS' };
  const rec = (kind, name, no, data) => ({ kind, name, label: label(name), no, links: [], data }), put = (list, kind, key, no, name) => ws[list].push(rec(kind, name, no, S.FORM.toFile(key, named(def, key, name), object(layout, key).init())));
  put('voices', 'NVC', 'voice', 0x80000, 'Voice'); put('voices', 'NVC', 'voice', 0x90005, 'Second');
  const drum = new Uint8Array(object(def, 'drum').size + 23 * 50); drum.set(named(def, 'drum', 'Kit')); ws.drums.push(rec('DVC', 'Kit', 0, drum));
  put('performances', 'PFM', 'performance', 1, 'Perf'); put('masters', 'MST', 'master', 0, 'Mast');
  if (def.format.memories.mixing) put('multis', 'MLT', 'mixing', 3, 'Multi');
  ws.system = rec('SYS', 'system', 0, new Uint8Array(unit.system)); W.setSystem(ws, object(def, 'system').init());
  return ws;
}

test('MO6: a .M7A of everything, and Motif ES files for each kind', () => {
  const { W, S, A, F } = moCard, ws = full(moCard), s = W.empty('songs', 2), p = W.empty('styles', 5);
  W.setName('songs', s, 'OurSong'); s.tracks[0] = F.writeTrack({ events: notes(8), length: 1920 }); W.storeScene(s, 1); W.setOwnVoice(s, 2, named(mo, 'voice', 'Own'));
  W.setPhrase(p, 0, { ...W.newPhrase(p, { name: 'First', measures: 1 }), events: notes(8) }); W.setSections(p, [{ measure: 0, section: 0 }]);
  W.put(ws, 'songs', s); W.put(ws, 'styles', p); ws.arpeggios = [A.newArp(4)]; ws.songChain = [2, 0x7e, 2];
  const saved = W.save('all', ws), one = saved[0][1], f = W.readFile(one);
  assert.deepEqual(saved.map(([ext]) => ext), ['M7A']);
  assert.deepEqual([f.voices.length, f.drums.length, f.performances.length, f.masters.length, f.songs.length, f.styles.length, f.arpeggios.length, f.songChain.join()], [2, 1, 1, 1, 1, 1, 1, '2,126,2']);
  assert.deepEqual(W.save('all', { ...W.newWork(), ...f })[0][1], one);
  for (const [kind, ext] of [['songs', 'W7S'], ['patterns', 'W7P'], ['voices', 'W7V'], ['arpeggios', 'W7G']]) {
    const [[e, bytes]] = W.save(kind, ws); assert.equal(e, ext); assert.equal(W.kindOf(bytes), kind); assert.equal(esCard.W.kindOf(bytes), kind, 'the Motif ES opens it too');
  }
  assert.equal(W.kindOf(esCard.W.save('voices', full(esCard))[0][1]), 'voices'); assert.equal(esCard.W.kindOf(one), null);
  assert.equal(S.LEVEL_ROWS, 16); assert.ok(!W.X.BANK_OPTIONS.some(([, l]) => /Sample/.test(l)));
});
test('MO6: its mixing in the files is the Motif ES\'s; what the MO does not have stays', () => {
  const { W, S } = moCard, x = W.empty('songs', 0), big = object(es, 'mixing'), at = S.partParam(4, 'Volume').offset;
  assert.equal(W.mixing(x).length, big.size); assert.equal(at, big.params.find((p) => p.section === 'part5' && p.label === 'Volume').offset);
  const mix = object(mo, 'mixing').init(); mix[object(mo, 'mixing').params.find((p) => p.section === 'part5' && p.label === 'Volume').offset] = 55;
  const before = W.mixing(x).slice(); before.fill(3, big.size - 40); // the last plug-in part's
  const put = S.FORM.toFile('mixing', mix, before);
  assert.equal(put[at], 55); assert.deepEqual(put.subarray(big.size - 40), before.subarray(big.size - 40)); assert.deepEqual(S.FORM.toLive('mixing', put), mix);
});
test('S90 ES: a .S7A of everything with its Multis, and the chain of Sequence Play', async () => {
  const { W } = s90Card, ws = full(s90Card);
  assert.throws(() => W.save('all', { ...ws, playChain: null }), Error);
  const chain = P.newChain(), step = { does: 3, name: 'OURS.MID', tracks: P.NEW_TRACKS().map((t, i) => ({ ...t, port: i % 4, external: i > 3 })) };
  P.setFolder(chain.data, 'g:\\SETS\\'); P.writeStep(chain.data, 7, step); P.writeStep(chain.data, 8, { does: 2, name: 'not kept', tracks: P.NEW_TRACKS() }); ws.playChain = chain;
  const [[ext, one], ...rest] = W.save('all', ws), f = W.readFile(one);
  assert.deepEqual([ext, rest.length, f.multis[0].name, f.multis.length], ['S7A', 0, 'Multi', 1]);
  assert.deepEqual(W.save('all', { ...W.newWork(), ...f })[0][1], one);
  const c = W.readFile(W.save('chain', ws)[0][1]).playChain.data;
  assert.deepEqual([P.folderOf(c), P.readStep(c, 7), P.readStep(c, 8).name, P.readStep(c, 0).does], ['g:\\SETS\\', step, '', 0]);
  const items = (await s90.readFile('X.S7A', one)).filter((i) => i.object);
  assert.deepEqual(items.map((i) => [i.object, i.name]), [['voice', 'Voice'], ['voice', 'Second'], ['drum', 'Kit'], ['performance', 'Perf'], ['mixing', 'Multi']]);
});

const SAVED = new URL('../re/yamaha/motif/saved-line/', import.meta.url);
test('files the operating systems saved are the same bytes again', { skip: existsSync(SAVED) ? false : 'no saved files here' }, () => {
  let n = 0;
  for (const name of readdirSync(SAVED)) {
    const { F, W } = /^MO/.test(name) ? moCard : s90Card, bytes = new Uint8Array(readFileSync(new URL(name, SAVED))), kind = W.kindOf(bytes), ws = { ...W.newWork(), ...W.readFile(bytes) };
    const raw = F.writeFile({ ...F.readFile(bytes) }), again = W.save(kind, ws)[0][1], differ = (a) => a.reduce((k, v, i) => k + (v !== bytes[i]), Math.abs(a.length - bytes.length));
    // "Voice Editor" files are written as AllVoice: 8 letters of the head; the song chain's label (twice) is what lay in the memory
    assert.ok(differ(raw) <= (/E$/.test(name) ? 8 : 0), name); assert.ok(differ(again) <= 32, `${name}: ${differ(again)}`);
    n++;
  }
  assert.ok(n > 8);
});
