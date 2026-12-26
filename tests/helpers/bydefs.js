// A check of every device definition, part by part. All definitions together take 2 GB and more, and a module that is
// loaded stays loaded: so the test starts its own file again for about 90 definitions at a time, one process after the
// other, and adds the results up. No definition and no check is left out.
//
//   testByDefs(import.meta.url, 'every editor ...', async (t, ids) => {
//     for (const id of ids) { const def = await loadDef(id); ... }      // checks of one definition, with assert as usual
//     return { boxes, seen };                                          // what the whole needs: numbers are added,
//   }, { total(r) { assert.ok(r.boxes >= 120); } });                   // lists joined, {word: number} objects added by word
//
// { size: 45 } makes the parts smaller for a check that needs much memory itself.
// The name of the test must be the only one of its kind in the file. The rest of the file (other tests, before / after)
// runs once, in the first process; the top level of the file runs in every part, so load no definitions there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEF_IDS } from '../../js/devices/registry.js';

const SIZE = 90;
const PART = process.env.MM_DEF_PART ? JSON.parse(process.env.MM_DEF_PART) : null;

/** All definitions in parts: devices of one maker stay together, they share their modules. */
export function defParts(ids = DEF_IDS, size = SIZE) {
  const all = [...ids].sort(), n = Math.max(1, Math.ceil(all.length / size));
  return Array.from({ length: n }, (_, i) => all.slice(Math.floor((i * all.length) / n), Math.floor(((i + 1) * all.length) / n)));
}

/** The results of the parts as one. */
export function mergeParts(list) {
  const out = {};
  for (const r of list) for (const [k, v] of Object.entries(r || {})) {
    if (typeof v === 'number') out[k] = (out[k] || 0) + v;
    else if (Array.isArray(v)) out[k] = [...(out[k] || []), ...v];
    else { out[k] ??= {}; for (const [w, n] of Object.entries(v)) out[k][w] = (out[k][w] || 0) + n; }
  }
  return out;
}

function runPart(file, name, ids, out) {
  const env = { ...process.env, MM_DEF_PART: JSON.stringify({ name, ids, out }) };
  delete env.NODE_TEST_CONTEXT; // the part is a run of its own, not a file of the runner's
  const exact = `^${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`;
  return new Promise((ok) => {
    let text = '';
    const p = spawn(process.execPath, ['--test-name-pattern', exact, file], { env, windowsHide: true });
    for (const s of [p.stdout, p.stderr]) s.on('data', (x) => { text = (text + x).slice(-4000); });
    p.on('error', (e) => ok(String(e)));
    p.on('exit', () => ok(text));
  });
}

/** One test over all definitions: body(t, ids) per part, total(result, t) once for the whole. */
export function testByDefs(url, name, body, { total = null, timeout = 900000, size = SIZE } = {}) {
  if (PART) {
    if (PART.name === name) test(name, async (t) => {
      let r;
      try { r = { result: (await body(t, PART.ids)) || {} }; } catch (e) { r = { error: e?.stack || String(e) }; }
      writeFileSync(PART.out, JSON.stringify(r));
    });
    return;
  }
  test(name, { timeout }, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'mm-defs-')), results = [], failed = [];
    try {
      for (const [i, ids] of defParts(DEF_IDS, size).entries()) {
        const out = join(dir, `${i}.json`), text = await runPart(fileURLToPath(url), name, ids, out);
        const r = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { error: `the process ended without a result\n${text}` };
        if (r.error) failed.push(`${ids[0]} ... ${ids.at(-1)}: ${r.error}`); else results.push(r.result);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
    assert.equal(failed.length, 0, failed.join('\n\n'));
    await total?.(mergeParts(results), t);
  });
}
