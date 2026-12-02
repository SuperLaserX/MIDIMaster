// The icons the page itself uses (index.html) are bundled: <wa-icon name="x" [family="brands" | variant="regular"]>
// loads vendor/icons/<solid | regular | brands>/x.svg (js/core/ui/wa.js sets the icon path; vendor/icons/sync-icons.mjs
// lists them). A missing file shows an empty button.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);

test('icons: every wa-icon of index.html is bundled (the GitHub and Ko-fi links included)', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  const icons = [...html.matchAll(/<wa-icon\b([^>]*)>/g)].map(([, attrs]) => {
    const get = (k) => attrs.match(new RegExp(`\\b${k}="([^"]+)"`))?.[1];
    return { name: get('name'), folder: get('family') === 'brands' ? 'brands' : get('variant') === 'regular' ? 'regular' : 'solid' };
  });
  assert.ok(icons.some((i) => i.name === 'github' && i.folder === 'brands'), 'the top bar links to the project on GitHub');
  for (const { name, folder } of icons) assert.ok(existsSync(new URL(`vendor/icons/${folder}/${name}.svg`, root)), `vendor/icons/${folder}/${name}.svg`);
  assert.match(html, /href="https:\/\/github\.com\/SuperLaserX\/MIDIMaster"/);
  assert.match(html, /href="https:\/\/ko-fi\.com\/midimaster"/, 'the Ko-fi link');
  const at = (id) => html.indexOf(`id="${id}"`);
  assert.ok(at('link-github') < at('link-kofi') && at('link-kofi') < at('btn-panic'), 'Ko-fi right of GitHub, left of Panic');
});
