// Contrast of the theme (WCAG relative luminance), computed from css/theme.css and js/core/theme.js: text at 4.5:1,
// the edge of a control whose edge is its only sign at 3:1 (WCAG 1.4.11), and the accent drawn at 3:1 (lines, arcs,
// the focus ring) or 4.5:1 (text) for any accent colour a person can set. A new token or a changed colour that
// falls under its target fails here, not on a person's screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { contrast, relativeLuminance, accentFor, CARD } from '../js/core/theme.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const theme = read('css/theme.css');
const app = read('css/app.css');
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
/** The declarations of one theme block of css/theme.css ('.wa-dark' | '.wa-light') as {name: value}. */
function block(selector) {
  const at = theme.indexOf(`  ${selector} {`);
  assert.ok(at > 0, `css/theme.css has a ${selector} block`);
  const body = theme.slice(at, theme.indexOf('\n  }', at));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
}
const THEMES = { dark: block('.wa-dark'), light: block('.wa-light') };
const ratio = (t, a, b) => contrast(rgb(THEMES[t][a]), rgb(THEMES[t][b]));

test('contrast formula: black on white is 21:1, a colour on itself 1:1', () => {
  assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255]) * 100) / 100, 21);
  assert.equal(contrast([120, 130, 140], [120, 130, 140]), 1);
  assert.equal(relativeLuminance([255, 255, 255]), 1);
  assert.equal(contrast([255, 255, 255], [0, 0, 0]), contrast([0, 0, 0], [255, 255, 255]), 'the order does not matter');
});

test('text: normal and quiet text have 4.5:1 or more on the card and on the page, in both themes', () => {
  for (const t of ['dark', 'light']) {
    for (const text of ['--wa-color-text-normal', '--wa-color-text-quiet']) {
      for (const surface of ['--wa-color-surface-default', '--wa-color-surface-lowered', '--wa-color-surface-raised']) {
        const r = ratio(t, text, surface);
        assert.ok(r >= 4.5, `${t}: ${text} on ${surface} is ${r.toFixed(2)}:1`);
      }
    }
  }
});

test('control edge: --control-line has 3:1 or more on every surface a control stands on; fields and lists use it', () => {
  for (const t of ['dark', 'light']) {
    const b = THEMES[t];
    assert.match(b['--control-line'], /^#[0-9a-f]{6}$/i, `${t}: a plain colour, so that it can be checked here`);
    for (const surface of ['--wa-color-surface-default', '--wa-color-surface-lowered', '--wa-color-surface-raised', '--wa-form-control-background-color']) {
      const r = ratio(t, '--control-line', surface);
      assert.ok(r >= 3, `${t}: --control-line on ${surface} is ${r.toFixed(2)}:1`);
    }
    assert.equal(b['--wa-form-control-border-color'], 'var(--control-line)', `${t}: the edge of a field and a list`);
    // the range hint is no control edge, but it must show against the card
    assert.ok(ratio(t, '--track', '--wa-color-surface-default') >= 1.5, `${t}: --track shows on the card`);
    assert.ok(ratio(t, '--track', '--wa-color-surface-default') < ratio(t, '--control-line', '--wa-color-surface-default'), `${t}: the track is quieter than a control edge`);
  }
  // what draws with it: the knob's disc, the fader's cap, an empty step or cell (through --cell-line)
  assert.match(app, /\.knob \.k-disc \{[^}]*stroke: var\(--control-line\)/);
  assert.match(app, /\.knob \.k-track \{ stroke: var\(--track\); \}/);
  assert.match(app, /\.fader \.f-cap \{[^}]*border: 1px solid var\(--control-line\)/);
  assert.match(app, /\.fader \.f-slot \{[^}]*background: var\(--track\)/);
  assert.match(app, /--cell-line: var\(--control-line\);/);
  // under the pointer the edge gets stronger, never weaker than at rest
  assert.match(app, /:where\(input, select, textarea\):hover:not\(:disabled, :focus\) \{ border-color: color-mix\(in oklab, var\(--text\) 60%, transparent\); \}/);
});

test('accent by rule: every accent colour is drawn with 3:1 (lines, arcs, focus) and 4.5:1 (text) against the card', () => {
  // the card colours the rule uses are the theme's own
  assert.deepEqual(CARD.dark, rgb(THEMES.dark['--wa-color-surface-default']));
  assert.deepEqual(CARD.light, rgb(THEMES.light['--wa-color-surface-default']));
  const accents = ['#f2b544', '#ffffff', '#000000', '#ffff66', '#ffd1dc', '#0b1f66', '#1a1a1a', '#7f7f7f', '#00e5ff', '#ff0033', '#39ff14', '#8a2be2'];
  for (const hex of accents) {
    for (const mode of ['dark', 'light']) {
      const line = accentFor(hex, mode, 3);
      const text = accentFor(hex, mode, 4.5);
      assert.ok(contrast(line, CARD[mode]) >= 3, `${hex} ${mode}: lines ${contrast(line, CARD[mode]).toFixed(2)}:1`);
      assert.ok(contrast(text, CARD[mode]) >= 4.5, `${hex} ${mode}: text ${contrast(text, CARD[mode]).toFixed(2)}:1`);
    }
  }
  // a colour that has the contrast already is drawn as chosen (the default accent in the dark theme)
  assert.deepEqual(accentFor('#f2b544', 'dark', 3), rgb('#f2b544'));
  assert.deepEqual(accentFor('#f2b544', 'dark', 4.5), rgb('#f2b544'));
  // the default accent on a white card: darker, in steps of 5 % (it was 2.53:1 with the fixed 15 %)
  const light = accentFor('#f2b544', 'light', 3);
  assert.ok(contrast(light, CARD.light) >= 3 && contrast(light, CARD.light) < 4, `no darker than needed: ${contrast(light, CARD.light).toFixed(2)}:1`);
  // not a colour at all: the default accent
  assert.deepEqual(accentFor('nonsense', 'dark', 3), rgb('#f2b544'));
});

test('focus ring: 2 px in the accent, 2 px away, for fields and for the application\'s own widgets', () => {
  assert.match(theme, /--wa-focus-ring-width: 2px;/);
  assert.match(theme, /--wa-focus-ring-offset: 2px;/);
  for (const t of ['dark', 'light']) assert.match(THEMES[t]['--wa-color-focus'], /^var\(--accent, /, `${t}: the ring is the accent as drawn (3:1 by rule), not a transparent mix`);
  const own = app.match(/:where\(([^)]*)\):focus-visible \{ outline: 2px solid var\(--accent\); outline-offset: 2px; \}/);
  assert.ok(own, 'one shared rule');
  for (const sel of ['.knob', '.dg-cell', '.pg-cell', '.trrec-step', '.dev-card', '.pkey']) assert.ok(own[1].split(',').map((x) => x.trim()).includes(sel), `${sel} shows the focus`);   // the points of a graph show it on their round handle
  assert.match(app, /\.env-h:focus-visible \.env-hit \{ stroke: var\(--accent\); \}/);
});
