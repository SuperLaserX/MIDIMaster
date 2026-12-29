// js/core/article.js: "a" or "an" by the first sound of a name, and the shared texts that use it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { article, withArticle } from '../js/core/article.js';

test('article: by the first sound of the name', () => {
  for (const n of ['MC-808', 'RD-800', 'Aerophone AE-30', 'opsix', 'FP-10', 'SH-01A', 'SRV-2000', 'NTS-1', 'XV-5080', 'INTEGRA-7', 'S-550', 'EX5', 'AN1x', 'UltraNova', '8-track']) assert.equal(article(n), 'an', n);
  for (const n of ['U-20', 'JUNO-106', 'FANTOM-G', 'SYSTEM-8', 'Virus TI2', 'MOTIF XS', 'RADIAS', 'microX', 'K2000', 'TR-8S', 'MAX', 'Xpander', 'MOX6', 'Universal', '707', '01/W']) assert.equal(article(n), 'a', n);
  assert.equal(withArticle('MC-808'), 'an MC-808');
});

test('article: no shared text puts a fixed "a" before a model name', () => {
  for (const f of ['selftest.js', 'inputs.js', 'mainlib-panel.js', 'multi.js', 'editor.js', '../sendto.js', '../../../core/ui/mainlib.js']) {
    const s = readFileSync(new URL(`../js/devices/generic/views/${f}`, import.meta.url), 'utf8');
    assert.ok(!/\ba \$\{(g\.entry\.model|device\.model|model|noun|x\.kind|drumLabel|obj\.label)/.test(s), f);
  }
});
