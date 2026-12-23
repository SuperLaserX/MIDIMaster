// The D-110 editor's texts against the texts its own OS (1.13) puts on the display: re/roland/la/d110_*.json holds every value of every
// page, read off the emulated LCD while the unit's buttons were pressed. Skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import def from '../js/devices/defs/roland-d110.js';
import { have, unit, connect } from './helpers/roland-la-unit.js';

const file = (n) => new URL(`../re/roland/la/d110_${n}.json`, import.meta.url);
const ok = ['tone', 'rest', 'rhy', 'pcm1', 'pcm2'].every((n) => existsSync(file(n)));
const skip = { skip: !ok && 're/roland/la is missing' };
const obj = (k) => def.objects.find((o) => o.key === k);
const shown = (p, v) => (p.options ? p.options.find(([x]) => x === v)?.[1] : formatParam(p, v)) ?? '';
const norm = (s) => s.replace(/\{3\}/g, '-').replace(/\{2\}/g, '+').replace(/\s+/g, ' ').replace(/^ ?([<>]) /, '$1').trim().replace(/^([+-]?)0+(?=\d)/, '$1').replace(/^[+-]0$/, '0');
const lcd = (t) => norm(t.split('|')[1].split('=').slice(1).join('='));

test('every value shows as on the unit\'s display', skip, () => {
  let n = 0; const bad = [];
  const check = (where, p, entries, make = null, map = (x) => x) => { for (const [v, t] of entries) { const want = map(lcd(t)); const got = norm(make ? make(v) : shown(p, v)); n++; if (got !== want) bad.push(`${where} ${v}: ${got} / ${want}`); } };
  const at = (o, off) => obj(o).params.find((p) => p.offset === off && (p.size || 1) === 1 && !p.bits);
  for (const e of JSON.parse(readFileSync(file('tone')))) {
    if (e.off === null || (e.off - 14) % 58 === 5) continue;
    if (/PCM Bank/.test(e.first)) continue;
    if ((e.off - 14) % 58 === 4) { const p = obj('patch').params.find((x) => x.label === 'WG Waveform' && x.offset === e.off); check(e.page, p, e.texts, (v) => shown(p, v & 1), (x) => x.slice(0, 3)); continue; }
    const p = at('patch', e.off); assert.ok(p, `${e.page} ${e.off}`);
    check(`${e.page} ${p.label}`, p, e.texts);
  }
  const pcm = obj('patch').params.find((p) => p.label === 'WG PCM Wave');
  for (const b of [1, 2]) check(`PCM ${b}`, pcm, JSON.parse(readFileSync(file(`pcm${b}`)))[0].texts, (v) => pcm.options[(b - 1) * 128 + v][1].slice(4), (x) => x.slice(x.indexOf(':') + 1));
  for (const e of JSON.parse(readFileSync(file('rest')))) {
    if (e.off === null || !e.texts.length) continue;
    const [page, sub] = e.page.split(' ');
    if (page === 'common') { if (e.off === 12) continue; const p = at('patch', e.off); check(p.label, p, e.texts, (v) => (e.off < 12 ? shown(p, v).slice(0, 2) : shown(p, v)), (x) => (x === 'NO SUS' ? 'NO SUSTAIN' : x)); }
    else if (page === 'timbre') { if (e.off < 2) { const g = Number(sub.split('.')[1]) + 1; const p = obj('timbre').params[0]; if (g !== 2) check('Tone', p, e.texts, (v) => (g === 3 && v === 63 ? 'OFF' : shown(p, g * 64 + v).slice(4))); } else { const p = at('timbre', e.off); check(p.label, p, e.texts, null, (x) => x); } }
    else if (page === 'part') { const p = obj('performance').params.find((x) => x.offset === 31 + e.off); check(p.label, p, e.texts); }
    else if (page === 'chan') { const p = obj('performance').params.find((x) => x.offset === (e.off === 13 ? 22 : 13)); check(p.label, p, e.texts); }
    else if (page === 'patch') { const p = obj('performance').params.find((x) => x.offset === 9 + e.off); check(p.label, p, e.texts); }
    else if (page === 'system') check('Master Tune', at('system', 0), e.texts, (v) => shown(at('system', 0), v).replace(' Hz', ''));
  }
  const key = obj('rhythm').params[0];
  const names = JSON.parse(readFileSync(file('rhy'))).find((e) => e.texts[0]?.[1].includes('Tone =')).texts.filter(([v]) => v > 63);
  check('Rhythm tone', key, names, (v) => shown(key, v).replace(/^r\d\d /, ''));
  assert.deepEqual(bad.filter((x) => !/^Output Assign 0: MIX \(0\) \/ MIX$/.test(x)).slice(0, 20), []);
  assert.ok(n > 3000, `${n} texts`);
});

test('the unit: a text on the display, names of the temporary patch, memory kept at power off', { skip: !have('roland-d110') && 're/roland/la is missing' }, async () => {
  const m = await unit('roland-d110');
  const { api, ctx, push } = connect(m, def);
  const patch = obj('performance');
  const d = await patch.fetch(api);
  const named = patch.nameField.set(Uint8Array.from(d), 'Zz 9 Test');
  push(patch.nameField.send(named, ctx, d));
  assert.equal(patch.name(await patch.fetch(api)), 'Zz 9 Test');
  const tone = obj('patch'); const t = tone.nameField.set(tone.init(), 'Kept Tone');
  push(tone.slots.store(0, 5, ctx, t)); push(patch.slots.store(0, 63, ctx, named));
  const n = await unit('roland-d110', Uint8Array.from(m.nvram));
  const c = connect(n, def);
  assert.equal(await tone.slots.fetchName(c.api, 0, 5), 'Kept Tone');
  assert.equal(await patch.slots.fetchName(c.api, 0, 63), 'Zz 9 Test');
  const system = obj('system').actions[0];
  await system.run({ ...api, form: async () => ({ text: 'MIDI text 123' }), send: push });
  assert.match(m.lcd().join(''), /MIDI text 123/);
});

for (const [os, id, what] of [['roland-d110-106', 'roland-d110', 'D-110 OS 1.06'], ['roland-mt32-104', 'roland-mt32', 'MT-32 OS 1.0.4']]) {
  test(`${what}: the oldest OS here takes and answers the same messages`, { skip: !have(os) && 're/roland/la is missing' }, async () => {
    const { default: old } = await import(`../js/devices/defs/${id}.js`);
    const { api, ctx, push } = connect(await unit(os), old);
    for (const o of old.objects) {
      const lo = o.init(), hi = o.init();
      for (const p of o.params) if (p.label !== 'Partial Reserve') { writeParam(lo, p, p.min); writeParam(hi, p, p.max); }
      for (const d of [hi, lo]) { push(o.sendAll.build(d, ctx)); assert.deepEqual(Array.from(await o.fetch(api)), Array.from(d), o.key); }
    }
    const tone = old.objects[0];
    push(tone.slots.store(0, 63, ctx, tone.init()));
    assert.equal(await tone.slots.fetchName(api, 0, 63), 'Init Tone');
  });
}
