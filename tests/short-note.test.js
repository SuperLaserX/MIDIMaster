// shortNote(text, cls): the second argument is a CSS class. A second sentence put there never reaches the user.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('no caller of shortNote gives a sentence as the class', () => {
  const root = new URL('../js/', import.meta.url), bad = [];
  for (const f of readdirSync(root, { recursive: true })) {
    if (!String(f).endsWith('.js')) continue;
    const s = readFileSync(new URL(String(f).replaceAll('\\', '/'), root), 'utf8');
    for (const m of s.matchAll(/shortNote\(\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)\s*,\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
      if (!/^[a-z][\w.-]*$/.test(m[2])) bad.push(`${f}: ${m[2].slice(0, 60)}`);
    }
  }
  assert.deepEqual(bad, []);
});
