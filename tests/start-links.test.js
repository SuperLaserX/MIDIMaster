// The start of the page: the links of index.html (tools/start_links.mjs), and the large lists that wait for the first paint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOL = new URL('../tools/start_links.mjs', import.meta.url), skip = !existsSync(TOOL); // (tools/ is not in every copy)
const { withLinks } = skip ? {} : await import(TOOL);

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const links = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);

test('index.html names every module of the start (else: node tools/start_links.mjs)', { skip }, () => assert.equal(withLinks(html), html));

test('each link of index.html is a file, once', () => {
  assert.ok(links.includes('js/main.js') && links.includes('js/shell/home.js') && links.length > 60);
  assert.equal(new Set(links).size, links.length);
  for (const f of links) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
});

test('the lists of the planned devices and of the levels are not part of the start', () => {
  for (const late of ['js/devices/levels.js', 'js/devices/verified.js', 'js/devices/researched.js', 'js/shell/planned.js', 'js/devices/device-index-data.js']) assert.ok(!links.includes(late), late);
});

test('the front page uses the text of the tag as verified.js has it', async () => {
  const { VERIFIED_TAG } = await import('../js/devices/verified.js');
  const { TAG } = await import('../js/shell/home.js');
  assert.equal(TAG, VERIFIED_TAG);
});
