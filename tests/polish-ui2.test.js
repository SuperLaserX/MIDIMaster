// Polish, UI stage 2 (intdocs/polish/PROGRESS.md): the tokens later stages build on. Six type sizes and no others,
// tabular digits for numbers that change, motion tokens with nothing moving for a person who asked for less motion,
// colour roles, and one icon for one meaning. The contrast targets are in tests/contrast.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

import { GLYPH_ICONS, iconName } from '../js/core/ui/icons.js';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const app = read('css/app.css');
const theme = read('css/theme.css');
/** The body of the first rule whose selector is exactly `sel`. */
const rule = (sel) => {
  const at = app.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `css/app.css has the rule ${sel}`);
  return app.slice(at, app.indexOf('}', at));
};

test('type scale: six sizes as tokens; no rule of the style sheet names another rem size', () => {
  const tokens = Object.fromEntries([...app.matchAll(/^\s*(--fs-[\w]+):\s*([\d.]+)rem;/gm)].map(([, k, v]) => [k, Math.round(Number(v) * 14)]));
  assert.deepEqual(tokens, { '--fs-2xs': 11, '--fs-xs': 12, '--fs-s': 13, '--fs-m': 14, '--fs-l': 16, '--fs-xl': 22 });
  const other = [...app.matchAll(/^.*font-size:\s*[\d.]+rem.*$/gm)].map(([line]) => line.trim().slice(0, 80));
  assert.deepEqual(other, [], 'a size in rem that is not one of the six tokens');
  // headings: the page title, card titles, sub-headings
  assert.match(app, /\nh1 \{ font-size: var\(--fs-xl\);/);
  assert.match(app, /\nh2 \{ font-size: var\(--fs-m\);/);
  assert.match(app, /\nh3 \{ font-size: var\(--fs-s\);/);
  // the text a person reads most, the name of a control, is 12 px (11 px in the compact density)
  for (const sel of ['.knob .k-label', '.fader .f-label', '.pfield .p-label']) assert.match(rule(sel), /font-size: var\(--fs-xs\)/, sel);
  assert.match(app, /:root\[data-density="compact"\] :is\(\.knob \.k-label, \.fader \.f-label, \.pfield \.p-label\) \{ font-size: var\(--fs-2xs\); \}/);
  // lists and fields of a parameter have the size of the buttons, so one height
  assert.match(app, /\n\.pfield select, \.pfield input \{ font-size: var\(--fs-s\); \}/);
  assert.match(theme, /--ctl-h: 2rem;/);
  assert.match(rule('.icon-btn.square'), /width: var\(--ctl-h\); min-height: var\(--ctl-h\)/);
});

test('digits: a value keeps its width while it changes (tabular digits), in the text font', () => {
  assert.match(app, /\.mem, td\.mono, \.stat b, \.speed-line b, \.k-value, \.f-value \{ font-variant-numeric: tabular-nums; \}/);
  assert.match(rule('input[type=number]'), /font-variant-numeric: tabular-nums/);
  for (const sel of ['.knob .k-value', '.fader .f-value']) {
    assert.match(rule(sel), /font-size: var\(--fs-xs\); font-family: var\(--font\)/, `${sel}: 12 px in the text font (mono stays for bytes and slot numbers)`);
  }
});

test('motion: two durations and one curve as tokens; nothing moves for a person who asked for less motion', () => {
  assert.match(app, /--t-fast: 90ms;/);
  assert.match(app, /--t-med: 160ms;/);
  assert.match(app, /--ease: cubic-bezier\(\.2, 0, 0, 1\);/);
  assert.match(app, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ transition-duration: 0\.01ms !important; animation-duration: 0\.01ms !important; \}\s*\}/);
  // every transition of the style sheet uses the tokens (no other duration)
  const fixed = [...app.matchAll(/^.*transition:[^;]*;.*$/gm)].map(([line]) => line.trim()).filter((line) => /transition:[^;]*\b\d*\.?\d+m?s\b/.test(line));
  assert.deepEqual(fixed.map((l) => l.slice(0, 80)), [], 'a transition with a duration of its own');
});

test('colour roles: written down once; a pattern\'s notes are blue (--info), a lit switch is the accent', () => {
  assert.match(app, /Colour roles: one colour, one meaning\./);
  for (const role of ['Accent', 'Green', 'Amber', 'Red', 'Blue', 'Neutral']) assert.ok(new RegExp(`\\* {3}${role}\\b`).test(app), role);
  assert.match(rule('.kbd .wk.pat'), /var\(--info\)/);
  assert.match(rule('.kbd .bk.pat'), /var\(--info\)/);
  assert.ok(!/\.pat \{ background: #/.test(app), 'no fixed blue beside the role colour');
  assert.match(app, /\.btn\.toggle\.switch\.on \.lamp \{ background: var\(--accent\)/);
});

test('icons: one icon for one meaning, and each is bundled', () => {
  const byIcon = new Map();
  for (const [glyph, name] of Object.entries(GLYPH_ICONS)) byIcon.set(name, [...(byIcon.get(name) || []), glyph]);
  const shared = [...byIcon].filter(([, glyphs]) => glyphs.length > 1).map(([name, glyphs]) => `${name}: ${glyphs.join(' ')}`);
  assert.deepEqual(shared, [], 'two symbols with the same icon');
  for (const name of byIcon.keys()) assert.ok(existsSync(new URL(`vendor/icons/solid/${name}.svg`, root)), `vendor/icons/solid/${name}.svg`);
  // pairs that looked the same at 16 px are apart: the two arrow pairs, the two notes, the two lists
  assert.notEqual(iconName('⇆'), iconName('⇄'));
  assert.equal(iconName('⇄'), 'sort');
  assert.notEqual(iconName('♪'), iconName('♫'));
  assert.notEqual(iconName('◇'), iconName('▤'));
  assert.notEqual(iconName('♪'), iconName('◆'), 'Controllers and an object editor are in the same sidebar');
});

test('icons: the pages every device has carry different icons in the sidebar', async () => {
  const src = read('js/devices/generic/module.js');
  // the fixed pages of the generic device module (Connect, Parameters, Controllers, Input mappings, Branch Library...)
  const fixed = [...src.matchAll(/\{ key: '([\w-]+)', label: (?:'([^']+)'|[^,]+), icon: '([^']+)'/g)].map(([, key, label, glyph]) => ({ key, label, glyph }));
  assert.ok(fixed.length >= 5, `found the page list: ${fixed.map((p) => p.key).join(', ')}`);
  const standard = fixed.filter((p) => ['intro', 'params', 'play', 'inputs', 'librarian', 'console', 'program'].includes(p.key));
  const names = standard.map((p) => iconName(p.glyph));
  assert.equal(new Set(names).size, names.length, `each its own icon: ${standard.map((p) => `${p.key}=${iconName(p.glyph)}`).join(', ')}`);
  // sizes: 14 px in buttons, 16 px in the sidebar
  assert.match(app, /\.btn > wa-icon, \.icon-btn > wa-icon \{ margin: 0 !important; font-size: var\(--fs-m\); \}/);
  assert.match(app, /\n\.sidebar \.nav-ico \{[^}]*font-size: var\(--fs-l\)/);
});

test('narrow window: the top bar keeps its buttons whole; Ko-fi and Panic are icons whose words stay for a screen reader', () => {
  // from 900 px down (where the sidebar becomes a drawer): with their words the two left the busy line a few letters
  const at = app.lastIndexOf('@media', app.indexOf('#link-kofi, #btn-panic {'));
  assert.ok(app.startsWith('@media (max-width: 900px) {', at), 'the two are icons where the sidebar goes');
  const block = app.slice(at, app.indexOf('\n}', at));
  assert.match(block, /\.topbar \.icon-btn \{ flex: none; \}/, 'the bell and the other buttons are not squeezed');
  assert.match(block, /#link-kofi > span, #btn-panic > span \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\)/);
  assert.doesNotMatch(block, /display: none/, 'hidden to the eye only: the words are the names of the two buttons');
  const narrow = app.indexOf('@media (max-width: 760px) {');
  assert.ok(narrow > at, 'the rule for a narrower top bar');
  assert.match(app.slice(narrow, app.indexOf('\n}', narrow)), /#module-status \{ overflow: hidden;/, 'the channel and device ID chips give way first');
});

test('type scale: the breadcrumb separator and the key hints use sizes of the scale (15.6 px and 9.9 px before)', () => {
  assert.match(app, /\n\.crumb \.crumb-sep \{[^}]*font-size: var\(--fs-l\)/);
  assert.match(app, /\n\.key-hints kbd \{[^}]*font-size: var\(--fs-2xs\)/);
});
