// The file dialog closed without a choice: pickFiles answers with an empty list, and every caller does nothing then.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { installFakeDom, settle } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { pickFiles } = await import('../js/core/ui/dom.js');

/** What the next file dialog answers. */
function dialogGives(kind, files) {
  const make = document.createElement;
  document.createElement = (t) => { const el = make(t); if (t === 'input') el.click = () => { el.files = files; el.dispatchEvent(new Event(kind)); document.createElement = make; }; return el; };
}

test('pickFiles: files, or an empty list when it is cancelled', async () => {
  dialogGives('change', ['a', 'b']); assert.deepEqual(await pickFiles('.syx', true), ['a', 'b']);
  dialogGives('cancel', []); assert.deepEqual(await pickFiles('.syx'), []);
});

test('a cancelled dialog leaves a page as it was, and the page is not busy', async () => {
  const E2 = await import('../js/devices/defs/korg-e2-pages.js'), { byText } = await import('./helpers/fakedom.js');
  const busy = [], errors = [], g = { grooveState: {}, setBusy: (n) => busy.push(n), error: (e) => errors.push(e), emit() {} }, r = document.createElement('div'), v = E2.samplesPage(r, g, { e2: { D: { names: {} } } });
  for (const t of ['Open card file', 'Import samples']) { dialogGives('cancel', []); byText(r, 'button', t).click(); await settle(); }
  assert.deepEqual(errors, []); assert.equal(busy.at(-1), 0); assert.equal(busy.length, 2, 'both answered'); assert.equal(g.grooveState.e2Card.changed, false); v.destroy();
});

// A caller that uses the first file must look first if there is one. A loop over the files needs nothing.
test('every caller of pickFiles has a check for "no file"', () => {
  const root = new URL('../js/', import.meta.url), bad = []; let n = 0;
  for (const f of readdirSync(root, { recursive: true }).map(String).filter((x) => x.endsWith('.js'))) {
    const s = readFileSync(new URL(f.replaceAll('\\', '/'), root), 'utf8');
    for (const m of s.matchAll(/\bpickFiles\)?\(/g)) {
      const pre = s.slice(s.lastIndexOf('\n', m.index) + 1, m.index), rest = s.slice(m.index, m.index + 700);
      if (/function $|^\s*(\/\/|\*|\/\*)|\/\/ for $/.test(pre)) continue;
      n++;
      // `const pick = (...) => ...pickFiles(...)` only passes the files on: its callers in the file must look
      const own = /const (\w+) = \([^()]*\) => (?:\(api\.pickFiles \?\? )?$/.exec(pre)?.[1];
      if (own) {
        for (const c of s.matchAll(new RegExp(`\\b${own}\\(`, 'g'))) {
          const before = s.slice(s.lastIndexOf('\n', c.index) + 1, c.index), after = s.slice(c.index, c.index + 700);
          if (/for \(const \w+ of (\[\.\.\.)?\(?await $/.test(before)) continue;
          if (f.endsWith('yamaha-aseries-pages.js') && /^pick\(\) : null\)/.test(after)) continue; // openDisk looks itself: `if (!f?.length) break`
          const got = /(\w+)\]? = (?:\[\.\.\.)?\(?await $/.exec(before)?.[1];
          if (!got || !new RegExp(`!${got}\\b|if \\(${got}\\b|\\b${got}\\?\\.|\\b${got}\\.length|of ${got}\\b`).test(after)) bad.push(`${f}:${s.slice(0, c.index).split('\n').length} (${own})`);
        }
        continue;
      }
      if (/for \(const \w+ of (\[\.\.\.)?\(?await /.test(pre)) continue;
      const v = /(?:const|let)\b.*?(\[?)\b(\w+)\]? = [^=]*$/.exec(pre), x = v ? /(\w+)\]? = [^=]*$/.exec(pre)[1] : null;
      const uses = x && new RegExp(`!${x}\\b|if \\(${x}\\b|\\b${x}\\?\\.|\\b${x}\\.length|return ${x} \\?|of ${x}\\b|if \\(!f\\)`).test(rest);
      if (!uses && !/\)\)?\(\)\)\?\.\[0\];\s*if \(!f\)/.test(rest)) bad.push(`${f}:${s.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.ok(n > 100, `${n} calls found`); assert.deepEqual(bad, []);
});
