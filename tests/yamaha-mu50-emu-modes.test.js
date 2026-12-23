// The MU50 editor against the unit's own operating system (V1.06) in an H8/300H interpreter, tools/yamaha/mu50_emu.mjs (not
// in git: skipped without it): the sound module modes and the voices of each.
// Not a check on hardware. The other parts: yamaha-mu50-emu, -emu-perf, -emu-dump.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-mu50.js';
import * as X from '../js/devices/defs/yamaha-mu50-xg.js';
import { writeParam, paramRange } from '../js/core/model/memmap.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = fs.existsSync(file('mu50_unit.mjs')) && fs.existsSync(file('mu50_check.mjs')) ? await import(file('mu50_unit.mjs').href) : null;
const C = U ? await import(file('mu50_check.mjs').href) : null;
const opt = { skip: U?.haveRom() ? false : 'firmware not present', timeout: 300000 };
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const change = (u, e, mode) => u.onItsClock(() => T.changeModule(e.api('system', { form: async () => ({ mode: String(mode) }) })));

test('the sound module modes arrive and are recognised; voices and parts of TG300B and C/M', opt, async () => {
  const u = new U.Mu50Unit(def), e = U.editorOver(u, def), rnd = C.random(7);
  await e.load('system');
  for (const mode of [X.MODE.DOC, X.MODE.PERFORM, X.MODE.TG300B, X.MODE.CM]) {
    await change(u, e, mode);
    assert.equal(e.g.objectData.system[7], mode);
    assert.equal(u.mode(), X.MODES[mode][1]);
    if (mode !== X.MODE.TG300B && mode !== X.MODE.CM) continue;
    await e.load('parts');
    assert.equal(e.g.objectData.system[7], mode, 'reading the parts keeps the mode');
    if (mode === X.MODE.TG300B) u.m.press('PART+');
    const of = (label) => obj('parts').params.find((p) => p.part === 1 && p.label === label);
    const ask = () => { e.g.objectData.parts = X.applyMessages('parts', [u.ask(X.xgRequest({}, [8, 1, 0]))], e.g.objectData.parts).data; };
    for (let i = 0; i < 12; i++) {
      const d = e.g.objectData.parts, bank = C.shown(of('Bank'), d, e.g.ctx);
      writeParam(d, bank, C.valueOf(bank, rnd));
      const voice = C.shown(of('Voice'), d, e.g.ctx), [value, text] = voice.options[rnd(voice.options.length)];
      writeParam(d, voice, value);
      u.all(obj('parts').sendParam(of('Voice'), value, d, e.g.ctx));
      u.m.ms(300);
      ask();
      assert.equal(u.show()[0].slice(9, 17).trim(), text.slice(4), `${X.MODES[mode][1]} ${text}`);
    }
    for (const label of ['Pan', 'Volume', 'Note Shift', 'Filter Cutoff', 'Reverb Send']) {
      const d = e.g.objectData.parts, v = paramRange(of(label)).min + 5;
      writeParam(d, of(label), v);
      u.all(obj('parts').sendParam(of(label), v, d, e.g.ctx));
    }
    const want = Uint8Array.from(e.g.objectData.parts);
    assert.equal(C.differ(want, await e.load('parts'), 128), '', 'live');
    want[128 + 14] = 20; want[3 * 128 + 11] = 9;
    u.all(obj('parts').sendAll.build(want, e.g.ctx));
    assert.equal(C.differ(want, await e.load('parts'), 128), '', 'Send all');
  }
  await change(u, e, X.MODE.XG);
  assert.equal(u.mode(), 'XG');
});
