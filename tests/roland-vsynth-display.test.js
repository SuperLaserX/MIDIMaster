// Roland V-Synth XT and V-Synth: every value text the editors show against the unit's own value display routine, run on
// the OS image (tools/roland/vsynth/display.mjs: XT 2.02 VAPP1, V-Synth 2.00; the XT's VC-2 application for the effects
// its editor shares). Skipped without the images. The texts themselves without an image: tests/roland-vsynthxt.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { display } from '../js/devices/defs/roland-vsynthxt.js';
import * as VS from '../js/devices/defs/roland-vsynthxt-fw.js';
import * as VC2 from '../js/devices/defs/roland-vsynthxt-vc2-fw.js';

const TOOL = new URL('../tools/roland/vsynth/display.mjs', import.meta.url);
const os = fs.existsSync(TOOL) ? await import(TOOL.href) : null;
const skipFor = (unit) => (!os || !fs.existsSync(os.UNITS[unit].image)) && `needs the OS image of ${unit}`;

const GLYPH = { '\x0c': '1/32', '\x11': '1/16', '\x12': '1/8', '\x18': '1/4', '\x13': '1/2', '\x14': '1', '\x15': '2' };
/** A text without its spaces and the unit's brackets; the OS writes note values as LCD glyphs, "+0" and "D99:01E". */
function plain(s) {
  const t = s.replace(/^ +| +$/g, '');
  if (GLYPH[t[0]]) return GLYPH[t[0]] + (t[1] === '\x17' ? 'T' : t[1] === '.' ? '.' : '');
  const bal = /^E?D?(\d+):D?(\d+)E?$/.exec(t);
  if (bal) return t[0] === 'D' ? `E${+bal[2]}:D${+bal[1]}` : `E${+bal[1]}:D${+bal[2]}`;
  return t.replace(/[\s[\]]/g, '').replace(/HzHz$/, 'Hz').replace(/^\+0(?![\d.])/, '0');
}
/** The parameters (id, name, count of values) whose texts differ, or whose number the routine prints bare. */
function compare(unit, F) {
  const d = os.display(unit), wrong = [], bare = new Set();
  let texts = 0;
  const one = (id, name, min, max, shift, segs, u) => {
    if (['E', 'A', 'X'].includes(segs[0]?.[0]) || max - min > 1200) return; // effect slots, characters, 16-bit numbers
    const shown = display(segs, u, min, max), label = shown.options ? (v) => shown.options[v - min][1] : shown.format;
    const bias = shift + d.bias(id), diff = [];
    let plainNumber = true;
    for (let v = min; v <= max; v++) {
      const a = d.show(id, v - bias, 1), mine = plain(String(label(v)));
      if (a.replace(/\[.*\]| /g, '') !== String(v - bias)) plainNumber = false;
      if (mine !== plain(a) && mine !== plain(d.show(id, v - bias, 0))) diff.push(`${v}: ${label(v)} / ${a}`);
      else texts++;
    }
    // no case in the routine (it prints the step): the screen draws these itself, the editor uses their display spec
    if (diff.length && plainNumber) bare.add(name); else if (diff.length) wrong.push(`${id} ${name}: ${diff.slice(0, 3).join(', ')}`);
  };
  F.P.forEach((p, i) => { if (p) one(i, p[0], p[2], p[3], p[7], p[5], p[6]); });
  F.E.forEach((e, i) => { if (e) one(F.P.length + i, `${F.FX.find((x) => i >= x[1] && i <= x[2])?.[0]}: ${e[0]}`, e[3], e[4], 0, e[5], e[6]); });
  return { wrong, bare, texts };
}

for (const [unit, name] of [['xt', 'V-Synth XT 2.02'], ['vs', 'V-Synth 2.00']]) {
  test(`${name}: every value text is the one its display routine prints`, { skip: skipFor(unit) }, () => {
    const r = compare(unit, VS);
    assert.deepEqual(r.wrong, []);
    assert.ok(r.texts > 40000, `${r.texts} texts`);
    // the effect values without a case of their own use the list of the same display spec
    assert.deepEqual([...r.bare].filter((x) => x.includes(': ') && !/^(HALL|GARAGE|TVF|\dST|\dND)/.test(x)), ['PLATE: Xover Freq']);
  });
}

test('VC-2 application: the effect and system texts are the ones its display routine prints', { skip: skipFor('vc2') }, () => {
  const r = compare('vc2', VC2);
  // left as they are: key follow in the parameter's display spec, room sizes and a rate the routine prints as one line or blank
  assert.deepEqual(r.wrong.filter((x) => !/Growl Keyfollow|Room Size|Sample Rate Down/.test(x)), []);
  assert.ok(r.texts > 40000, `${r.texts} texts`);
});
