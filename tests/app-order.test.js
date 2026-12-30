// The app sends a change first and runs the parameter's after() second. Where a choice brings other values with it and its message carries them,
// the message must already have the new ones: it is the same as the one made from the finished data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeShown, readParam, paramRange } from '../js/core/model/memmap.js';
import { asList } from '../js/devices/generic/objects.js';
import { step } from './helpers/random.js';

const load = async (file) => (await import(`../js/devices/defs/${file}.js`)).default;
const contextFor = (o, d) => ({ deviceId: 0x10, channel: 0, names: {}, settings: {}, data: { [o.key]: d }, loaded: new Set([o.key]) });
const sent = (o, p, d, ctx) => asList(p.send ? p.send(readParam(d, p), ctx, d) : o.sendParam(p, readParam(d, p), d, ctx)).map((m) => Array.from(m).join(' '));

const CASES = [
  ...['mc505', 'jx305', 'mc307', 'd2'].map((x) => [`roland-${x}`, /^(EFX type|Wave group ID|Patch group type)$/]),
  ...['rd300sx', 'rd300gx', 'rd300nx', 'rd700sx', 'rd700gx', 'rd700nx', 'rd800', 'rd2000', 'rd2000ex'].map((x) => [`roland-${x}`, /^(Type|Effect)$/]),
  ...['juno-di', 'juno-stage', 'juno-ds', 'juno-g', 'fantom-s', 'fantom-x', 'fantom-xa', 'fantom-xr', 'mc808', 'mc909'].map((x) => [`roland-${x}`, /^Tone 4 .*range (lower|upper)$/i]),
  ['roland-fantom-g', /^(Tone 4 .*range (lower|upper)|Style bank)$/i],
  ['roland-rd700', /^Type$/], ['ensoniq-fizmo', /^Destination$/],
  ['hammond-gm1000', /^PART TYPE$/], ['kawai-k1', /^Key track$/], ['kawai-k1r2', /^Key track$/],
  ...['mrrack', 'mr61', 'zr76', 'asrx'].map((x) => [`ensoniq-${x}`, /^(Dest|Bank)$/]),
];
for (const [file, label] of CASES) test(`${file}: a choice goes out with the values that it brings`, async () => {
  const def = await load(file); let seed = 5, n = 0; const rnd = (k) => { seed = step(seed); return (seed >> 8) % k; };
  for (const o of def.objects) {
    const kinds = new Map();
    for (const p of o.params ?? []) if (label.test(p.label) && !p.readOnly && !p.hidden) { const k = p.key.replace(/\d+/g, '#') + p.label; kinds.set(k, [...(kinds.get(k) ?? []), p]); }
    for (const list of kinds.values()) for (const p of list.slice(0, 8)) for (let turn = 0; turn < 12; turn++) {
      const d = o.init(), ctx = contextFor(o, d);
      for (const q of o.params) { // the values of the state before: any
        if (q.readOnly || q.hidden || o.params.length > 3000) continue;
        const r = paramRange(q); try { writeShown(d, q, q.options ? q.options[rnd(q.options.length)][0] : r.min + rnd(r.max - r.min + 1), ctx); } catch { /* not in this state */ }
      }
      const v = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p; if (v.hidden || v.readOnly) continue;
      const r = paramRange(v), x = v.options ? v.options[rnd(v.options.length)][0] : r.min + rnd(r.max - r.min + 1);
      if (!writeShown(d, p, x, ctx)) continue;
      const first = sent(o, p, d, ctx); p.after?.(d, readParam(d, p), ctx); n++;
      assert.deepEqual(first, sent(o, p, d, ctx), `${o.key} ${p.key} ${p.label} = ${x}`);
    }
  }
  assert.ok(n > 0, `${n} changes`);
});

test('SC-88Pro, user patch: a change that brings other values with it carries its own value too', async () => {
  const pro = (await load('roland-sc88pro')).objects.find((o) => o.key === 'gsUserPatch'), macro = pro.params.find((p) => p.key === 'revMacro');
  let d = pro.init(); assert.ok(writeShown(d, macro, 1, contextFor(pro, d)));
  // the byte lies at `offset`, in two nibbles; the values it brings follow
  const at = (m) => ((m[6] & 0x7f) << 7) | m[7], covers = asList(pro.sendParam(macro, 1, d, contextFor(pro, d))).some((m) => at(m) <= 2 * macro.offset && at(m) + m.length - 10 >= 2 * macro.offset + 2);
  assert.ok(covers, 'the number of the reverb itself');
});
