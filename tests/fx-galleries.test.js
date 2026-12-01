// Effects-unit galleries stay readable: every picture of every effects editor's gallery (an algorithm or
// configuration as blocks) is drawn at most ~210 px wide, so a gallery tile (190 px and up) does not shrink it,
// and its text is 8 px or larger. The rule and its helper: js/devices/defs/fx-blocks.js (from the EFX-10;
// the user, 2026-11-30: "apply those changes ... to any other effects unit that displays their algorithm like
// that ... and this needs to be remembered for future work"). A new effects editor with a gallery is checked here
// by itself (any editor in the Effects family).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { DEVICES, loadDef } from '../js/devices/registry.js';
import { deviceFamily } from '../js/devices/families.js';
import { FX_GALLERY, blockChain } from '../js/devices/defs/fx-blocks.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

/** Every value a gallery's parameter takes. */
function valuesOf(obj, gal) {
  const p = (obj.params || []).find((x) => x.key === gal.param);
  if (!p) return [];
  if (p.options) return p.options.map(([v]) => v);
  const out = [];
  for (let v = p.min ?? 0; v <= (p.max ?? 0); v++) out.push(v);
  return out;
}
const all = (el, out = []) => { for (const c of el.childNodes || []) if (c.tagName) { out.push(c); all(c, out); } return out; };
/** Problems with one picture: too wide, or text too small. */
function problems(svg) {
  const out = [];
  const vb = String(svg.getAttribute('viewBox') || '').split(/\s+/).map(Number);
  const width = svg.getAttribute('width');
  const shown = width === '100%' || width == null ? vb[2] : Number(width);
  if (!(shown <= FX_GALLERY.maxWidth)) out.push(`${shown} wide`);
  // scaled: the text as drawn, in pixels, when the picture is shown at its width attribute
  const scale = width && width !== '100%' && vb[2] ? Number(width) / vb[2] : 1;
  for (const t of all(svg).filter((e) => e.tagName.toLowerCase() === 'text')) {
    const px = Number(t.getAttribute('font-size')) * scale;
    if (px < FX_GALLERY.minFont) out.push(`text "${t.textContent}" at ${px.toFixed(1)} px`);
  }
  return out;
}

test('fx-blocks: a long chain wraps two to a row and keeps 10 px text', () => {
  const svg = blockChain(['EQ', 'COMPRESSOR', 'DISTORTION', 'N.SUPPRESSOR', 'CHORUS', 'DELAY', 'REVERB']);
  assert.deepEqual(problems(svg), []);
  assert.equal(svg.getAttribute('width'), '196');
  const texts = all(svg).filter((e) => e.tagName.toLowerCase() === 'text');
  assert.ok(texts.every((t) => t.getAttribute('font-size') === '10'));
  assert.ok(texts.find((t) => t.textContent === 'N.SUPPRESSOR').getAttribute('textLength'), 'a long name is squeezed, not shrunk');
  const two = blockChain([{ label: 'REV 1', sub: 'Large Hall' }, { label: 'DLY 2', sub: 'Stereo Delay' }]);
  assert.deepEqual(problems(two), []);
});

test('every effects editor gallery: pictures at most ~210 px wide, text 8 px or larger', async () => {
  const fx = DEVICES.filter((e) => e.hasDef && deviceFamily(e) === 'fx');
  assert.ok(fx.length >= 10, 'effects editors found');
  const seen = new Set();
  let galleries = 0;
  const bad = [];
  for (const entry of fx) {
    let def = null;
    try { def = await loadDef(entry.id); } catch { continue; } // loading is checked by tests/devices.test.js
    if (!def || seen.has(def)) continue;
    seen.add(def);
    for (const obj of def.objects || []) {
      for (const gal of obj.galleries || []) {
        galleries++;
        for (const value of valuesOf(obj, gal)) {
          let svg;
          try { svg = gal.draw({ value, data: obj.init?.(), ctx: {} }); } catch (err) { bad.push(`${entry.id} ${gal.key} ${value}: ${err.message}`); continue; }
          if (!svg) continue;
          for (const p of problems(svg)) bad.push(`${entry.id} ${gal.key} value ${value}: ${p}`);
        }
      }
    }
  }
  assert.ok(galleries >= 3, `galleries found: ${galleries}`);
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} problem(s); fix with fx-blocks.js blockChain`);
});
