// Every page of every definition has an icon, and buttons (js/devices, js/core, js/shell) carry icons, not typed marks. A source scan, so that a new
// definition is checked without a run. A new symbol: add it to GLYPH_ICONS (or GLYPH_SAME) in js/core/ui/icons.js, with
// an icon of vendor/icons/sync-icons.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

import { GLYPH_ICONS, GLYPH_SAME, iconName } from '../js/core/ui/icons.js';

const root = new URL('../', import.meta.url);
const files = (dir) => readdirSync(new URL(dir, root), { withFileTypes: true })
  .flatMap((f) => (f.isDirectory() ? files(`${dir}${f.name}/`) : f.name.endsWith('.js') ? [`${dir}${f.name}`] : []));
const sources = files('js/devices/').map((path) => ({ path, text: readFileSync(new URL(path, root), 'utf8') }));
const app = [...files('js/core/'), ...files('js/shell/')].map((path) => ({ path, text: readFileSync(new URL(path, root), 'utf8') }));
const unescaped = (s) => s.replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})/gi, (_, a, b) => String.fromCodePoint(parseInt(a || b, 16)));

/** The symbols a source gives as an icon: icon: '◆', and page('key', 'Label', '◆', ...) of the page helpers. */
export function symbolsOf(text) {
  const src = unescaped(text);
  return [...src.matchAll(/(?:\b(?:icon|pageIcon)\s*[:=][^,;{}]*?|\b(?:filePage|page|lazyPage|diskPage)\([^()]*?)(['"`])([^\x00-\x7f]\ufe0f?)\1/gu)].map((m) => m[2]);
}
/** The icon names a source gives: icon('play'), icon: 'gear'. */
const namesOf = (text) => [...text.matchAll(/\bicon(?:\(|:\s*)'([a-z0-9]+(?:-[a-z0-9]+)*)'/g)].map((m) => m[1]);
/** Buttons whose words start or end with a typed mark: '▶ Play', 'WAV ⇩', '✕'. */
export function marksOf(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(\/\/|\*)/.test(line) || !/button|btn/i.test(line)) continue;
    for (const m of line.matchAll(/(?:\bbutton\(|\bbtn\(|\}, |\? |: |textContent = )(['`])((?:\\.|(?!\1).){1,40})\1/gu)) {
      if (/^[▶■●⏺⏹✕✖＋▲▼◀◂▸⇩⇧↑↓](?:\s|$)|\s[⇩⇧▶]$/u.test(m[2]) && !/icon:\s*$/.test(line.slice(0, m.index + m[0].length - m[2].length - 2))) out.push(m[2]);
    }
  }
  return out;
}

test('each symbol a page names has an icon', () => {
  const missing = sources.flatMap(({ path, text }) => symbolsOf(text).filter((g) => !iconName(g)).map((g) => `${path}: ${g} (U+${g.codePointAt(0).toString(16)})`));
  assert.deepEqual([...new Set(missing)], [], 'add the symbol to js/core/ui/icons.js');
  for (const [a, b] of Object.entries(GLYPH_SAME)) assert.ok(GLYPH_ICONS[b] && !GLYPH_ICONS[a], `${a} stands for ${b}`);
  assert.deepEqual(symbolsOf("{ icon: '\\u2756' }, page('x', 'X', '☃', 1)"), ['❖', '☃'], 'the scan finds both forms');
});

test('each icon named in a definition is bundled', () => {
  const missing = [...sources, ...app].flatMap(({ path, text }) => namesOf(text).filter((n) => !existsSync(new URL(`vendor/icons/solid/${n}.svg`, root))).map((n) => `${path}: ${n}`));
  assert.deepEqual([...new Set(missing)], [], 'add the icon to vendor/icons/sync-icons.mjs');
});

test('buttons have an icon beside the word, not a typed mark', () => {
  // the arrow keys of the K2000's front panel are drawn as on the unit
  const found = [...sources, ...app].filter(({ path }) => !path.endsWith('defs/kurzweil-k2000-frontpanel.js')).flatMap(({ path, text }) => marksOf(text).map((m) => `${path}: ${m}`));
  assert.deepEqual(found, [], "use icon('play'), 'Play' (js/core/ui/icons.js)");
  assert.deepEqual(marksOf("h('button.btn', { onclick: f }, '▶ Play'), button('MIDI file ⇩', f)"), ['▶ Play', 'MIDI file ⇩']);
});
