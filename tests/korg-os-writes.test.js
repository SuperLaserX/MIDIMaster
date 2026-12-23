// The microX, X50, TRITON Le and TR editors against their OS images: what the OS's own parameter setters write (run in an
// SH-3 interpreter: re/korg/microx/tools/mx_set41.py, re/korg/triton/tools/le_set41.py, re/korg/tr/tools/tr_set41.py; that part is skipped where the
// files are absent), the timbre Status bytes everywhere they are used, and the value texts and controls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam, controlKind } from '../js/core/model/memmap.js';
import * as X from '../js/devices/defs/korg-microx-data.js';
import * as C from '../js/devices/defs/korg-microx-commands.js';
import microx from '../js/devices/defs/korg-microx.js';
import x50 from '../js/devices/defs/korg-x50.js';
import le from '../js/devices/defs/korg-triton-le.js';
import tr from '../js/devices/defs/korg-tr.js';

const root = new URL('../re/korg/', import.meta.url);
const here = (f) => fs.existsSync(new URL(f, root));
const load = (f) => JSON.parse(fs.readFileSync(new URL(f, root)));
const DEFS = [
  { def: microx, os: 'microx/work/mx_set41.json', from: { program: 1390, combination: 2130, multi: 4000 } },
  { def: x50, os: 'microx/work/x50_set41.json', from: { program: 1390, combination: 2130, multi: 4000 } },
  { def: le, os: 'triton/work/le_set41.json', inits: 'triton/work/le_inits.json', from: { program: 1240, combination: 1720, song: 3190 } },
  { def: tr, os: 'tr/work/tr_set41.json', inits: 'tr/work/tr_inits.json', from: { program: 1240, combination: 1720, song: 3190 } },
];
const obj = (def, k) => def.objects.find((o) => o.key === k);
const status = (def, object, t) => obj(def, object).params.find((p) => p.section === `t${t}` && p.label === 'Status');
const AT = (t) => 0x80 + 0x1c * t + 2;
const ctx = { data: {}, names: {} };
// The bytes (bits 5-7) the OS's setters store and its getters read back: a combination timbre's handler adds 1 to a value
// of 2 or more (microX / X50 0x0C098A08, TRITON Le 0x004F520E), a multi or song track's does not (0x004FD11A).
const OS_STATUS = { combination: { INT: 0, Off: 1, EXT: 3, EX2: 4 }, multi: { INT: 0, Off: 1, BTH: 2, EXT: 3, EX2: 4 } };

for (const { def, os, inits, from } of DEFS) {
  const name = { mx: 'microX', x50: 'X50', le: 'TRITON Le', tr: 'TR' }[os.split('/').at(-1).split('_')[0]];
  test(`${name}: every change writes what the OS's own setters write`, { skip: !here(os) }, () => {
    const J = load(os);
    const init = J.init || load(inits);
    for (const [k, least] of Object.entries(from)) {
      const o = obj(def, k === 'song' ? 'multi' : k);
      const d0 = Uint8Array.from(init[k] || new Uint8Array(o.size));
      const by = new Map();
      for (const p of o.params) if (p.sg >= 0 && !p.spare && !p.fx && p.perf === undefined && !by.has(`${p.sg}:${p.si}`)) by.set(`${p.sg}:${p.si}`, p);
      let values = 0;
      for (const [sg, si, , was, sets] of J[k]) {
        const p = by.get(`${sg}:${si}`);
        if (!p) { assert.equal(`${k} ${sg}:${si}`, 'combination 124:15', 'the arpeggio test setup\'s'); continue; }
        // a new effect type loads its defaults
        if (p.fmt === 'fx') continue;
        // (BUS Select DKit shows as L/R without a drum program, and the interpreter's memory has no programs)
        // (a song's Volume is read from the sequencer's working copy, TRITON Le 0x00571930, which is empty there)
        if (!(p.label === 'BUS Select' && was === 1) && !(k === 'song' && p.label === 'Volume')) assert.equal(Math.max(p.min, Math.min(p.max, readParam(d0, p))), was, `${k} ${p.group} ${p.label}: read`);
        for (const [v, change] of sets) {
          if (v === was) continue; // (a sample bank's values are its bytes, the banks' ids)
          const want = Uint8Array.from(d0);
          for (const [at, b] of change) want[at] = b;
          const got = Uint8Array.from(d0);
          writeParam(got, p, v);
          assert.deepEqual(got, want, `${k} ${p.group} ${p.label} = ${v}`);
          values++;
        }
      }
      assert.ok(values >= least, `${k}: ${values} values`);
    }
  });

  test(`${name}: a timbre's and a track's Status is stored as the OS stores it, wherever it is used`, () => {
    for (const [object, codes] of Object.entries(OS_STATUS)) {
      const o = obj(def, object);
      for (const t of [0, 7]) {
        const p = status(def, object, t);
        assert.deepEqual(p.options.map(([, l]) => l), Object.keys(codes), object);
        for (const [text, code] of Object.entries(codes)) {
          const v = p.options.find(([, l]) => l === text)[0];
          const d = o.init();
          d[AT(t)] = 0xff;
          writeParam(d, p, v);
          assert.equal(d[AT(t)], (code << 5) | 0x1f, `${object} ${text}`);
          // what a unit sends is shown right, and played parts are marked in the parts table
          assert.equal(readParam(d, p), v, `${object} ${text}: read`);
          assert.equal(o.multi.on(t, d), text === 'INT' || text === 'BTH', `${object} ${text}: on`);
          // the Head Library keeps it, and says which parts play
          const c = o.toCommon(d);
          assert.equal(o.fromCommon(c, o.init()).data[AT(t)] >> 5, code, `${object} ${text}: translator`);
        }
      }
    }
    // Copy From Combi, and a multi as a combination
    const P = Object.fromEntries(['program', 'combination', 'multi'].map((k) => [k, obj(def, k).params]));
    const combi = obj(def, 'combination').init();
    [0, 1, 3, 4].forEach((code, t) => { combi[AT(t)] = (code << 5) | t; });
    const multi = C.copyCombiIntoMulti(P, obj(def, 'multi').init(), combi, { to: 1 });
    assert.deepEqual([8, 9, 10, 11].map((t) => status(def, 'multi', t).options[readParam(multi, status(def, 'multi', t))][1]), ['INT', 'Off', 'EXT', 'EX2']);
    [2, 3, 4, 1].forEach((code, t) => { multi[AT(t)] = code << 5; });
    const back = C.copyMultiIntoCombi(P, combi, multi);
    assert.deepEqual([0, 1, 2, 3].map((t) => status(def, 'combination', t).options[readParam(back, status(def, 'combination', t))][1]), ['INT', 'EXT', 'EX2', 'Off']);
  });

  test(`${name}: a combination's invalid Status byte is shown and kept until another is chosen`, () => {
    const o = obj(def, 'combination');
    const p = status(def, 'combination', 3);
    for (const raw of [2, 5, 6, 7]) {
      const d = o.init();
      d[AT(3)] = (raw << 5) | 9;
      const was = Uint8Array.from(d);
      const view = { ...p, ...p.dynamic(d, ctx) };
      const v = readParam(d, p);
      const text = view.options.find(([x]) => x === v)?.[1] || '';
      assert.match(text, new RegExp(`nvalid value ${raw}`));
      if (raw === 2) assert.equal(text, def === tr ? 'Off (invalid value 2)' : 'Off (invalid value 2, was EXT)');
      assert.equal(controlKind(view), 'select');
      assert.equal(o.multi.on(3, d), false);
      assert.equal(writeParam(d, view, v), null, 'the shown choice again: no change');
      const other = o.params.find((x) => x.section === 't3' && x.label === 'Volume');
      writeParam(d, other, 55);
      assert.equal(d[AT(3)], was[AT(3)], 'kept');
      const multi = C.copyCombiIntoMulti(Object.fromEntries(['program', 'combination', 'multi'].map((k) => [k, obj(def, k).params])), obj(def, 'multi').init(), was);
      if (raw === 2) assert.equal(multi[AT(3)] >> 5, 1, 'Off in a multi, not BTH');
      writeParam(d, view, 2);
      assert.equal(d[AT(3)], (3 << 5) | 9, 'EXT chosen');
      assert.deepEqual(p.dynamic(d, ctx), {});
      assert.equal(readParam(d, p), 2);
    }
  });

  test(`${name}: value texts have no display codes, and choices are lists`, () => {
    let seen = 0;
    const check = (p, q, what) => {
      if (q.hidden || p.spare) return;
      const n = q.max - q.min;
      const texts = q.options ? q.options.map(([, l]) => l) : q.format && n <= 1100 ? Array.from({ length: n + 1 }, (_, i) => q.format(q.min + i)) : [];
      const bad = texts.find((t) => t == null || /\\x|[^ -~]|undefined|NaN/.test(t));
      assert.equal(bad, undefined, `${what} ${q.label}`);
      if (q.readOnly || !texts.length) return;
      seen += texts.length;
      const words = texts.filter((t) => /[A-Za-z]{2}|^[A-G]#?-?\d$/.test(t.replace(/^[-+\d.\s]*(Inf|ms|sec|Hz|kHz|dB|cent|deg)/, ''))).length;
      if (words * 2 > texts.length || /^(MIDI Channel|Control Track|Meter|Resolution)$/.test(q.label) && !p.fx) assert.ok(['select', 'cc', 'switch'].includes(controlKind(q)), `${what} ${q.label} is a ${controlKind(q)}`);
    };
    for (const o of def.objects) {
      const d = o.init?.() || new Uint8Array(o.size || 0);
      for (const p of o.params) if (!p.fx) check(p, { ...p, ...(p.dynamic?.(d, ctx) || {}) }, `${o.key} ${p.group}`);
    }
    const prog = obj(def, 'program');
    const type = prog.params.find((p) => p.fmt === 'fx');
    for (let t = 0; t < X.EFFECT_TYPES.length; t++) {
      const d = prog.init();
      type.set(d, t);
      for (const p of prog.params) if (p.fx === 'IFX' || p.fx === 'MEQ') check(p, { ...p, ...p.dynamic(d, ctx) }, `effect ${t}`);
    }
    assert.ok(seen > 40000, `${seen} texts`);
    const reso = prog.params.find((p) => p.label === 'Resolution' && p.group === 'Arpeggiator');
    assert.deepEqual(reso.options.map(([, l]) => l), ['1/16 note triplet', '1/16 note', '1/8 note triplet', '1/8 note', '1/4 note triplet', '1/4 note']);
  });
}

const UNIT = 'microx/backup/20261221-192921/unpacked/';
test('microX: a unit\'s own combinations and multis read as the OS shows them', { skip: !here(`${UNIT}combis.bin`) }, () => {
  const count = (file, object, size, parts) => {
    const all = fs.readFileSync(new URL(UNIT + file, root));
    const seen = {};
    for (let at = 0; at < all.length; at += size) {
      const d = Uint8Array.from(all.subarray(at, at + size));
      for (let t = 0; t < parts; t++) {
        const p = status(microx, object, t);
        const v = readParam(d, p);
        const text = p.options.find(([x]) => x === v)[1];
        assert.equal(OS_STATUS[object][text], d[AT(t)] >> 5);
        seen[text] = (seen[text] || 0) + 1;
      }
    }
    return seen;
  };
  assert.deepEqual(count('combis.bin', 'combination', 544, 8), { INT: 2246, Off: 826 });
  assert.deepEqual(count('multis.bin', 'multi', 1220, 16), { BTH: 2048 });
});
