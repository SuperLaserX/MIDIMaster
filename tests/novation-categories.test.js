// SuperNova / Nova (OS 4.1) program categories in the Head Library and in translations to and from the SuperNova II
// (week of 11/30, C8): the OS 4.1 list ends Organ, User 1-5; the SuperNova II's Organ, Brass, User 1-4.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as TR from '../js/devices/defs/novation-supernova2-translate.js';
import sn1 from '../js/devices/defs/novation-supernova.js';
import sn2 from '../js/devices/defs/novation-supernova2.js';

const prog = (def) => def.objects.find((o) => o.key === 'program');

test('OS 4.1 User 1-5 keep their meaning on the SuperNova II and back', () => {
  assert.deepEqual([14, 15, 16, 17, 18, 19].map(TR.catSn1ToSn2), [14, 16, 17, 18, 19, 19]);
  assert.deepEqual([14, 15, 16, 17, 18, 19].map(TR.catSn2ToSn1), [14, 19, 15, 16, 17, 18]);
  const d = prog(sn1).init();
  d[17] = 15; // User 1 on the SuperNova
  assert.equal(TR.sn1ToSn2Program(d)[17], 16, 'User 1 on the SuperNova II, not Brass');
  const c = prog(sn1).toCommon(d);
  const back = prog(sn2).fromCommon(c, prog(sn2).init()).data;
  assert.equal(back[17], 16);
  // a SuperNova II program on the SuperNova: User 2 -> User 2
  const e = prog(sn2).init();
  e[17] = 17;
  assert.equal(TR.sn2ToSn1Program(e)[17], 16);
});

test('Head Library category of an OS 4.1 program: User slots are no category, Organ is organ', () => {
  const o = prog(sn1);
  const d = o.init();
  d[17] = 14;
  assert.equal(o.category(d), 'organ');
  d[17] = 15;
  assert.equal(o.category(d), 'none', 'User 1 is not Brass');
  o.setCategory(d, 'bell');
  assert.equal(d[17], 7);
  o.setCategory(d, 'synth-brass');
  assert.equal(d[17], 7, 'no Brass on the SuperNova: unchanged');
});

test('a semantic translation into an OS 4.1 program keeps its User 5', () => {
  const o = prog(sn1);
  const base = o.init();
  base[17] = 19; // User 5
  const out = o.fromCommon({ model: 1, kind: 'patch', filter: { cutoff: 0.5 } }, base).data;
  assert.equal(out[17], 19);
});
