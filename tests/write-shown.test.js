// A control whose range, list or bias follows other values (p.dynamic): the value the page offers is the value stored
// (core/model/memmap.js writeShown), on every device.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeShown, paramRange, formatParam, controlKind } from '../js/core/model/memmap.js';

test('writeShown follows the dynamic range, list and bias', () => {
  const wide = { key: 'a', offset: 0, options: [[0, 'A'], [1, 'B']], dynamic: () => ({ options: [[0, 'A'], [90, 'Z']] }) };
  const d = new Uint8Array(2);
  assert.ok(writeShown(d, wide, 90, {}));
  assert.equal(d[0], 90);
  const biased = { key: 'b', offset: 1, min: 0, max: 255, dynamic: () => ({ bias: 128, min: -40, max: 40 }) };
  assert.ok(writeShown(d, biased, -10, {}));
  assert.equal(d[1], 118);
  assert.ok(writeShown(d, biased, 99, {}));
  assert.equal(d[1], 168);
  assert.equal(writeShown(d, { key: 'c', offset: 0, min: 0, max: 5, dynamic: () => { throw new Error('no'); } }, 9, {})?.offset, 0);
  assert.equal(d[0], 5);
});

test('every choice at the ends of a dynamic control is stored as shown', async () => {
  const src = fs.readFileSync(new URL('../js/devices/registry.js', import.meta.url), 'utf8');
  const bad = [];
  let checked = 0;
  // WRITE_SHOWN_PART=1/2: only every second editor, starting with the first (two runs side by side cover them all);
  // WRITE_SHOWN_ONLY=<id>,<id>: these editors only
  const [part, parts] = (process.env.WRITE_SHOWN_PART || '1/1').split('/').map(Number);
  const every = [...src.matchAll(/'([\w-]+)':\s*\(\)\s*=>\s*import\('\.\/(defs\/[^']+)'\)/g)];
  const only = process.env.WRITE_SHOWN_ONLY?.split(',').map((x) => x.trim()).filter(Boolean);
  // An id that the registry of this tree lacks would be checked by nothing and pass: a staged editor needs its staged registry
  assert.deepEqual((only ?? []).filter((id) => !every.some((m) => m[1] === id)), [], 'not in js/devices/registry.js: nothing would be checked');
  const editors = every.filter((m, i) => (only ? only.includes(m[1]) : i % parts === part - 1));
  for (const m of editors) {
    const { default: def } = await import(`../js/devices/${m[2]}`);
    const data = {};
    for (const o of def?.objects || []) { try { data[o.key] = o.init?.(); } catch { /* needs the unit */ } }
    const ctx = { data, names: {}, deviceId: 0 };
    for (const o of def?.objects || []) {
      for (const p of o.params || []) {
        // relayout: routes and effect orders the definition sorts itself after a change
        if (!p.dynamic || p.relayout || !data[o.key]) continue;
        let view;
        try { view = { ...p, ...p.dynamic(data[o.key], ctx) }; } catch { continue; }
        if (view.hidden || view.readOnly) continue;
        const { min, max } = paramRange(view);
        if (!Number.isFinite(min) || !Number.isFinite(max)) continue;
        for (const v of view.options ? [view.options[0][0], view.options.at(-1)[0]] : [min, max]) {
          const d = Uint8Array.from(data[o.key]);
          writeShown(d, p, v, ctx);
          checked++;
          if (readParam(d, view) === v) continue;
          let now = view;
          try { now = { ...p, ...p.dynamic(d, ctx) }; } catch { /* as before */ }
          // two stored values the unit shows alike (the Pro 3's velocity 0 and 1) count as one
          if (readParam(d, now) !== v && formatParam(now, readParam(d, now)) !== formatParam(now, v)) bad.push(`${m[1]} ${o.key} ${p.key} (${controlKind(view)}): ${v} is stored as ${readParam(d, now)}`);
        }
      }
    }
  }
  if (!process.env.WRITE_SHOWN_ONLY) assert.ok(checked > 1000, `only ${checked} checked`);
  assert.deepEqual(bad.slice(0, 60), [], `${bad.length} values`);
});
