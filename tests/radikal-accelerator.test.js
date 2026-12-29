// Radikal Accelerator: the settings of the manual's NRPN listing, both value formats, dumps, translator. Its OS is encrypted, so
// nothing here proves what the unit does: the listing itself is compared with the manual when that is in re/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { nrpn, reader, formatOf, _test as T } from '../js/devices/defs/radikal-accelerator.js';
import { PARAMS, SECTIONS, SIZE, BY_KEY, BY_NRPN, SOURCES, TARGETS } from '../js/devices/defs/radikal-accelerator-params.js';
import { initSound } from '../js/devices/defs/radikal-accelerator-translate.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const sound = def.objects[0];
const ctx = (accelerator, channel = 0) => ({ channel, settings: accelerator ? { accelerator } : {} });
const FORMATS = ['msb', 'lsb'].flatMap((seven) => ['twos', 'middle'].map((signed) => ({ seven, signed })));
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = () => { const d = initSound(); for (const p of PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };

test('346 settings, each number, key and place once, all laid out', () => {
  assert.equal(PARAMS.length, 346); assert.equal(BY_NRPN.size, 346); assert.equal(BY_KEY.size, 346); assert.equal(SIZE, 692);
  const sections = new Set(SECTIONS.map(([k]) => k)), groups = new Set(sound.layout.map((l) => l.group));
  for (const p of PARAMS) { assert.ok(sections.has(p.section) && groups.has(p.group), p.key); assert.ok(p.nrpn >> 7 < 128); }
  assert.equal(SOURCES.length, 51); assert.equal(new Set(SOURCES).size, 51); assert.equal(new Set(TARGETS).size, TARGETS.length);
});

const LISTING = 're/tmp/radikal/docs/de.tsv'; // tools/radikal/nrpn_table.py over the German manual (the English one misprints MOD25 to MOD31 Source)
test('numbers and types are the manual\'s', { skip: !fs.existsSync(LISTING) }, () => {
  const TYPE = { u7: /\(7 Bit\)?$/, s7: /\(7 Bit signed\)$/, u14: /\(14 Bit\)?$/, s14: /\(14 Bit signed\)$/ };
  const rows = fs.readFileSync(LISTING, 'utf8').trim().split(/\r?\n/).map((l) => l.split('\t'));
  assert.equal(rows.length, 346);
  for (const [i, at, hi, lo, name] of rows) {
    const p = BY_NRPN.get(parseInt(at, 16));
    assert.ok(p, `${i} ${name}`); assert.match(name, TYPE[p.type], name);
    assert.deepEqual(nrpn(p, 0, ctx()).slice(0, 2), [[0xb0, 99, parseInt(hi, 16)], [0xb0, 98, parseInt(lo, 16)]], name);
    const node = /^(G?)MOD0?(\d+) ?(\w+)/.exec(name);
    if (node) assert.equal(p.key, `${node[1] ? 'gmod' : 'mod'}${Number(node[2])}.${node[3].toLowerCase()}`);
  }
});

test('the messages of each kind of value', () => {
  const m = (key, v, f) => nrpn(BY_KEY.get(key), v, ctx(f, 2)).slice(2).map((x) => { assert.equal(x[0], 0xb2); return x.slice(1); });
  assert.deepEqual(m('vco1.wave', 100), [[6, 100]]); assert.deepEqual(m('vco1.wave', 100, { seven: 'lsb' }), [[6, 0], [38, 100]]);
  assert.deepEqual(m('bend.down', -2), [[6, 126]]); assert.deepEqual(m('bend.down', -2, { signed: 'middle' }), [[6, 62]]);
  assert.deepEqual(m('flt1.cutoff', -255), [[6, 126], [38, 1]]); assert.deepEqual(m('flt1.cutoff', -255, { signed: 'middle' }), [[6, 62], [38, 1]]);
  assert.deepEqual(m('dly.time', 16383), [[6, 127], [38, 127]]);
  assert.deepEqual(formatOf(ctx({ seven: 'x' })), { seven: 'msb', signed: 'twos' });
});

test('a whole sound out and in again, in every format; other channels, numbers and RPNs do nothing', () => {
  for (const f of FORMATS) {
    const c = ctx(f, 3), want = random(); let d = initSound();
    writeParam(want, BY_KEY.get('master.volume'), readParam(d, BY_KEY.get('master.volume')));
    const msgs = sound.sendAll.build(want, c);
    assert.ok(!msgs.some((x, i) => x[1] === 99 && x[2] === 8 && msgs[i + 1][2] === 0x41), 'the master volume stays');
    for (const x of msgs) d = sound.receive(x, d, c) ?? d;
    assert.deepEqual(d, want, JSON.stringify(f));
    for (const x of [[0xb3, 99, 8], [0xb3, 98, 0x7f], [0xb3, 6, 1], [0xb3, 101, 0], [0xb3, 100, 0], [0xb3, 6, 2], [0xb4, 99, 16], [0xb4, 98, 8], [0xb4, 6, 1], [0x93, 60, 1]]) assert.equal(sound.receive(x, d, c), null);
  }
  const p = BY_KEY.get('flt1.cutoff'), d = initSound(), c = ctx({}, 9); let out = null;
  for (const x of nrpn({ ...p, type: 's14' }, 900, c)) out = sound.receive(x, d, c) ?? out;
  assert.equal(readParam(out, p), 900, 'a value past the editor\'s range is shown as it came');
});

test('one change sends one setting; the demo unit follows', () => {
  const unit = def.simulate(), d = initSound();
  for (const [key, v] of [['env3.decay', 72], ['mod32.depth', -200], ['chr.wet', 64]]) { const p = BY_KEY.get(key); writeParam(d, p, v); for (const x of sound.sendParam(p, v, d, ctx())) unit.handle(x); }
  assert.deepEqual(unit.state.sound, d);
  const take = reader(); assert.equal(take([0xb0, 6, 5], ctx()), null);
});

test('value format: asked for, kept with the device, wrong values never kept', async () => {
  const kept = []; let asked;
  const api = { ctx: ctx(), form: async (_t, fields) => { asked = fields; return { seven: 'lsb', signed: 'other' }; }, toast() {}, g: { host: { device: { update: (o) => kept.push(o) } } } };
  const act = sound.actions.find((a) => a.label === 'Value format');
  await act.run(api);
  assert.deepEqual(asked.map((x) => x.value), ['msb', 'twos']); assert.deepEqual(kept, [{ accelerator: { seven: 'lsb', signed: 'twos' } }]);
  api.form = async () => null; await act.run(api); assert.equal(kept.length, 1);
});

test('dumps are kept as they are; update messages are never sent', () => {
  const own = (...x) => Uint8Array.of(0xf0, 0, 1, 0x36, ...x, 0xf7);
  const dump = own(0x7f, 0x41, 0x20, 1, 2, 3);
  assert.ok(def.recognise(dump)); assert.equal(def.neverSend(dump), null); assert.match(def.sendQuestion([dump]).text, /replaces/);
  assert.deepEqual(def.libraryItems([dump])[0].msgs, [dump]);
  for (const c of [0x11, 0x37, 0x38, 0x39, 0x3a, 0x3b, 0x3d]) { assert.ok(def.neverSend(own(0x7f, 0x41, c, 0)), c.toString(16)); assert.ok(def.skipOnSend(own(0, 0x41, c, 0))); assert.equal(def.recognise(own(0x7f, 0x41, c, 0)), false); }
  assert.equal(def.recognise(Uint8Array.of(0xf0, 0x3e, 1, 0xf7)), false); assert.equal(def.sendQuestion([Uint8Array.of(0xb0, 1, 1)]), null);
  assert.equal(def.gapAfter(dump), 110);
});

test('the update file of the maker holds only messages that are never sent', { skip: !fs.existsSync('Z:/firmwares/Radikal Technologies/Accelerator/AccUpdate191b.zip') || !fs.existsSync('re/tmp/radikal/src/AccUpdate191b') }, () => {
  const b = fs.readFileSync('re/tmp/radikal/src/AccUpdate191b/AccUpdate191b/MAC_OSX/AccUpdate191b.app/Contents/Resources/AcceleratorV191.mid');
  let n = 0;
  for (let i = 0; (i = b.indexOf(Buffer.from([0, 1, 0x36]), i)) >= 0; i += 3) { const end = b.indexOf(0xf7, i); assert.ok(def.neverSend(Uint8Array.of(0xf0, ...b.subarray(i, end + 1)))); n++; }
  assert.ok(n > 2600, String(n));
});

test('translator: its own sound comes back exactly; a foreign one gets its values and an honest report', () => {
  for (let i = 0; i < 20; i++) { const d = random(); assert.deepEqual(sound.fromCommon(sound.toCommon(d), initSound()).data, d); }
  const { data, report } = sound.fromCommon({ kind: 'patch', osc: [{ on: true, wave: 'square', coarse: -12, fine: 5, level: 1 }, { on: true, wave: 'noise', level: 0.5 }], filter: { type: 'hpf', cutoff: 0.5, resonance: 1, envDepth: -1, env: { attack: 0, decay: 1, sustain: 0, release: 0.5 } },
    voice: { mode: 'legato', bendUp: 12, bendDown: 12 }, amp: { level: 1 } }, initSound());
  const v = (k) => readParam(data, BY_KEY.get(k));
  assert.deepEqual(['vco1.wave', 'vco1.coarse', 'vco1.fine', 'vco2.volume', 'noise.volume', 'flt1.cutoff', 'flt1.reso', 'mod3.depth', 'env3.decay', 'mono.mode', 'mono.trigger', 'bend.down'].map(v), [127, -12, 5, 0, 64, 0, 127, -255, 127, 1, 0, -12]);
  assert.ok(report.dropped.some((x) => /Filter type hpf/.test(x)));
  const c = sound.toCommon(data); assert.equal(c.voice.mode, 'legato'); assert.equal(c.osc[0].wave, 'square'); assert.equal(c.osc.at(-1).wave, 'noise'); assert.equal(c.filter.envDepth, -1);
});

test('sending the whole sound asks first', () => {
  assert.equal(typeof sound.sendAll.question, 'function'); assert.match(sound.sendAll.question(initSound(), ctx()), /replaces every setting/);
});
