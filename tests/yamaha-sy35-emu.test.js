// The SY35 editor against the SY35's own OS (tools/yamaha/sy35_emu.mjs, check_sy35.mjs): every turn of its edit pages, what
// its waves and EG types load, and the editor's messages taken by the OS. Needs re/yamaha/sy35 (not in git): skipped without.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const at = (p) => new URL(`../${p}`, import.meta.url);
const have = (...f) => f.every((p) => existsSync(at(p)));
const ROMS = have('re/yamaha/sy35/ic6.bin', 're/yamaha/sy35/ic7.bin', 'tools/yamaha/check_sy35.mjs');
const DATA = ROMS && have(...['chase0', 'chase1', 'chasem', 'defaults'].map((f) => `re/yamaha/sy35/work/${f}.json`));
const skip = !ROMS && 'no SY35 ROMs in re/', skipData = !DATA && 'no SY35 page data in re/';
const T = ROMS ? await import('../tools/yamaha/check_sy35.mjs') : null;

test('SY35: every turn of every edit page changes the bytes the editor changes', { skip: skipData }, () => {
  const all = T.chases();
  assert.deepEqual(all.flatMap(([, r]) => r.problems), []);
  assert.deepEqual(all.map(([, r]) => r.fields.length), [140, 80, 11]);
  // texts: but the ones the page draws as pictures (pan, LFO wave), its octave signs and the bank letters
  const drawn = ['Pan', 'LFO Wave', 'Bank', 'Low Note', 'High Note', 'Shift', 'Effect Type'];
  assert.deepEqual(all.flatMap(([, r]) => r.fields.filter((f) => f.wrong && !drawn.includes(f.label)).map((f) => `${f.name} ${f.sample}`)), []);
});

test('SY35: every wave and EG type loads what the OS loads', { skip: skipData }, () => {
  const r = T.loads();
  assert.equal(r.n, 1548);
  assert.deepEqual(r.bad, []);
});

test('SY35: the OS takes the editor\'s voice, answers with it and plays program changes', { skip }, () => {
  const { talk, m, api } = T.unit();
  const obj = T.def.objects[0], d = T.initVoice();
  const read = () => obj.decode(Uint8Array.from(talk(T.B.request('AE'), 700)));
  const same = (a, b) => assert.deepEqual([...a], [...T.B.checked(b)]);
  for (const [label, el, v] of [['Configuration', undefined, 0], ['Wave', 0, 28], ['EG Type', 1, 6], ['AR', 1, 20], ['Level', 2, 40]]) {
    const p = T.VOICE.find((x) => x.label === label && x.el === el);
    talk(obj.sendParam(p, v, d, api.ctx), 300);
    T.writeParam(d, p, v); p.after?.(d, v, {});
    same(read(), d);
  }
  obj.nameField.set(d, 'My voice');
  talk(obj.nameField.send(d, api.ctx), 300);
  assert.match(m.screen().join(' '), /My voice/);
  assert.equal(m.lost, 0);
});

test('SY35: Store writes one voice and one multi into the memory, nothing when it is protected', { skip }, async () => {
  const { api, m } = T.unit();
  const before = Uint8Array.from(await T.readMemory(api));
  const v = T.initVoice(); T.def.objects[0].nameField.set(v, 'Stored 1');
  await T.storeAt(api, 'voice', 9, v);
  const mu = T.initMulti(); T.def.objects[1].nameField.set(mu, 'Stored M');
  await T.storeAt(api, 'multi', 3, mu);
  const want = Uint8Array.from(before);
  want.set(T.B.checked(v), 9 * T.B.VOICE_SIZE); want.set(T.B.checked(mu), T.B.multiAt(3));
  assert.deepEqual([...m.ram.subarray(0x0c, 0x0c + T.B.MEMORY_SIZE)], [...want]);
  m.ram[0x7182] = 1;
  await assert.rejects(T.storeAt(api, 'voice', 2, v), /MEM\.PROTECT/);
  assert.deepEqual([...m.ram.subarray(0x0c, 0x0c + T.B.MEMORY_SIZE)], [...want]);
});
