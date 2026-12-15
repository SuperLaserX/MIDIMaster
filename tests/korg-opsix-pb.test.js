// Korg opsix protobuf codec (js/devices/defs/korg-opsix-pb.js) and its schema (generated from the opsix OS's own
// descriptors by tools/korg/opsix_schema.py): byte-for-byte round trips of the 500 factory programs (the OS's
// opsixFactoryPreset.op6All) and of program files saved by Korg's apps (re/korg/opsix/samples), skipped when those
// git-ignored files are not present; the proto3 rules (defaults not written, packed lists) on messages built here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

import { decode, encode, create, setPath, getPath, readContainer, writeContainer, table, clone } from '../js/devices/defs/korg-opsix-pb.js';

const FACTORY = 're/korg/opsix/fw/root/Korg/Operator6/FileSystem/Internal/opsixFactoryPreset.op6All';
const SAMPLES = 're/korg/opsix/samples';
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

test('opsix codec: proto3 scalars at their default are not written; oneof members are', () => {
  const p = create('FloatParameter', { value: 0 });
  assert.equal(encode(p).length, 0, 'value 0 is the default');
  p.value = 0.5;
  assert.deepEqual(Array.from(encode(p)), [0x0d, 0, 0, 0, 0x3f]);
  const i = create('IntParameter', { value: -1 });
  assert.deepEqual(Array.from(encode(i)), [0x08, 0x01], 'sint32 zigzag');
  assert.equal(decode(encode(i), 'IntParameter').value, -1);
  // SoundListBundle.Item: performance / program are a oneof (explicit presence)
  const item = create('SoundListBundle.Item', { performance: create('Performance') });
  assert.deepEqual(Array.from(encode(item)), [0x52, 0x00], 'an empty oneof message is still written');
  assert.ok(table('Track').byName.get('instrument_track').explicit);
});

test('opsix codec: paths, unknown fields kept in place, clone', () => {
  const m = create('Operator6Osc');
  setPath(m, 'operatorProto.2.output_level_percent.value', 75);
  setPath(m, 'algorithm_selector.value', 4);
  assert.equal(getPath(m, 'operatorProto.2.output_level_percent.value'), 75);
  assert.equal(m.operatorProto.length, 3);
  const bytes = encode(m);
  const back = decode(bytes, 'Operator6Osc');
  assert.equal(back.algorithm_selector.value, 4);
  assert.equal(getPath(back, 'operatorProto.2.output_level_percent.value'), 75);
  // a field number the schema does not know (99, varint 7) between known ones stays where it was
  const withUnknown = Uint8Array.from([0x12, 0x02, 0x08, 0x08, 0x98, 0x06, 0x07, ...bytes.slice(0, 0)]);
  const u = decode(withUnknown, 'Operator6Osc');
  assert.ok(u.$u?.[99]);
  assert.ok(same(encode(u), withUnknown));
  assert.ok(same(encode(clone(back)), bytes));
});

test('opsix codec: the 500 factory programs round-trip byte for byte (skipped without the extracted OS)', (t) => {
  if (!existsSync(FACTORY)) { t.skip(`${FACTORY} not present`); return; }
  const file = new Uint8Array(readFileSync(FACTORY));
  const c = readContainer(file);
  assert.equal(c.payloads.length, 1);
  assert.equal(c.payloads[0].type, '.op6all');
  const bundle = decode(c.payloads[0].bytes, 'SoundListBundle');
  assert.equal(bundle.product_type, 'x18101');
  assert.equal(bundle.item.length, 500);
  assert.equal(bundle.sound_list.item.length, 64, 'the 64 favourites');
  assert.equal(bundle.item[0].info.name, 'Dat Electric Piano');
  let inner = 0;
  for (const it of bundle.item) {
    const perf = it.performance;
    const bytes = encode(perf);
    const model = getPath(perf, 'track.0.instrument_track.Program.patch.0.data');
    if (model) {
      const om = decode(model, 'Operator6Model');
      assert.ok(same(encode(om), model), `${it.info.name}: Operator6Model`);
      inner++;
    }
    assert.ok(bytes.length > 1000, it.info.name);
  }
  assert.equal(inner, 500, 'every program holds an Operator6Model');
  assert.ok(same(encode(bundle), c.payloads[0].bytes), 'the whole bundle');
  assert.ok(same(writeContainer(c.info, [encode(bundle)]), file), 'the whole file');
});

test('opsix codec: program files from Korg\'s apps round-trip byte for byte (skipped without samples)', (t) => {
  const files = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((n) => /\.op6/i.test(n)) : [];
  if (!files.length) { t.skip(`no .op6* files in ${SAMPLES}`); return; }
  for (const n of files) {
    const file = new Uint8Array(readFileSync(`${SAMPLES}/${n}`));
    const c = readContainer(file);
    assert.ok(c, n);
    const out = [];
    for (const p of c.payloads) {
      const type = { '.op6program': 'Performance', ObjectInfo: 'ObjectInfo', '.op6all': 'SoundListBundle', '.op6lib': 'SoundListBundle' }[p.type];
      assert.ok(type, `${n}: payload ${p.type}`);
      const m = decode(p.bytes, type);
      const b = encode(m);
      assert.ok(same(b, p.bytes), `${n}: ${p.type}`);
      out.push(b);
      if (type === 'Performance') {
        const model = getPath(m, 'track.0.instrument_track.Program.patch.0.data');
        assert.ok(same(encode(decode(model, 'Operator6Model')), model), `${n}: Operator6Model`);
      }
    }
    assert.ok(same(writeContainer(c.info, out), file), `${n}: the whole file`);
  }
});

// every Korg file under the samples (the user's librarian files, re/korg/opsix/samples/user) and the 500 programs read
// from the unit over its USB link (re/korg/opsix/link/unit/programs): each chunk decodes and encodes byte for byte.
// The Sound Librarian's .op6all names one payload but holds three chunks: favourites (SoundList), global settings
// (Operator6GlobalSettings), the programs (SoundListBundle); .op6global is the global settings alone, .op6favs a SoundList.
const CHUNKS = {
  '.op6program': ['Performance', 'ObjectInfo'], performance: ['Performance', 'ObjectInfo'], '.op6lib': ['SoundListBundle'], '.op6favs': ['SoundList'],
  '.op6global': ['Operator6.Operator6GlobalSettings'], '.op6all': ['SoundListBundle'],
};
const filesUnder = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((n) => /\.op6(program|lib|favs|global|all)$/i.test(n)).map((n) => `${dir}/${n}`) : []);
test('opsix codec: librarian files (.op6all .op6lib .op6favs .op6global) and the unit\'s programs round-trip byte for byte (skipped without them)', (t) => {
  const files = [...filesUnder(`${SAMPLES}/user`), ...filesUnder('re/korg/opsix/link/unit/programs')];
  if (!files.length) { t.skip('no librarian samples'); return; }
  const kinds = new Map();
  for (const f of files) {
    const bytes = new Uint8Array(readFileSync(f));
    const c = readContainer(bytes);
    assert.ok(c, f);
    const type = c.payloads[0].type.toLowerCase();
    kinds.set(type, (kinds.get(type) || 0) + 1);
    const chunks = [...c.payloads.map((p) => p.bytes), ...c.more];
    const types = type === '.op6all' && c.more.length ? ['SoundList', 'Operator6.Operator6GlobalSettings', 'SoundListBundle'] : CHUNKS[type];
    assert.equal(chunks.length, types.length, `${f}: ${chunks.length} chunks`);
    chunks.forEach((ch, i) => assert.ok(same(encode(decode(ch, types[i])), ch), `${f}: chunk ${i + 1} (${types[i]})`));
    assert.ok(CHUNKS[type] || types, `${f}: payload type ${type}`);
    assert.ok(same(writeContainer(c.info, chunks), bytes), `${f}: container`);
  }
  assert.ok(kinds.size >= 1);
});
