// The K2661 editor against the unit's own operating system (OS 1.30 in Unicorn, tools/k2500, not in the repository): its
// object forms, on the factory's objects and on edited ones, and the words of every page. Skipped where those files are not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def from '../js/devices/defs/kurzweil-k2661.js';
import * as M from '../js/devices/defs/kurzweil-k2500-model.js';
import { view } from '../js/devices/defs/kurzweil-k2500-params.js';

const root = fileURLToPath(new URL('..', import.meta.url)).replaceAll('\\', '/');
const tool = (name) => `${root}tools/k2500/${name}.py`, work = `${root}re/tmp/erica-linn/`;
const there = ['forms', 'build'].every((n) => fs.existsSync(tool(n))) && fs.existsSync(`${work}k25/fw/2661s130.kos`) && spawnSync('python', ['-I', '-c', 'import unicorn, capstone']).status === 0;
const skip = there ? false : 'the operating system and its tools are not here';
const python = (args, input) => { const r = spawnSync('python', ['-I', ...args], { input, maxBuffer: 1e9, env: { ...process.env, TEMP: work, TMP: work, TMPDIR: work } }); assert.equal(r.status, 0, String(r.stderr).slice(-800)); return r.stdout.toString(); };
const hex = (b) => Buffer.from(b).toString('hex');

/** Every value of a factory object is one the editor shows, and set to itself it changes nothing. */
function offered(o, d, name) {
  for (view.layer = 0; view.layer < (o === def.objects[0] ? M.layersOf(d) : 1); view.layer++) for (const p of o.params) {
    const now = p.dynamic?.(d, { names: {} }) ?? {}, list = now.options ?? p.options, v = p.get(d);
    if (p.view || p.hidden || now.hidden) continue;
    assert.ok(list ? list.some((x, i) => (Array.isArray(x) ? x[0] === v : i === v)) : v >= (now.min ?? p.min) && v <= (now.max ?? p.max), `${name}, ${p.key} ${now.label ?? p.label}: ${v}`);
    // a zone's program number sets its MIDI bank and program, an edited FXMod gets its number; two times lie between the steps of their list
    if (/^(z\d\.45\.[02]|fxmod.*|88\.8|91\.3)$/.test(p.key)) continue;
    const e = Uint8Array.from(d); p.set(e, v);
    if (Buffer.compare(e, d)) assert.fail(`${name}, ${p.key} ${now.label ?? p.label} ${v}: changes the object`);
  }
  view.layer = 0;
}

test('the factory\'s programs, setups and keymaps: read, sent and stored as the unit does', { skip }, () => {
  const all = JSON.parse(python([tool('forms'), 'k2661', 'factory'])), count = {}, edited = [];
  assert.ok(all.length > 500);
  const P = def.objects[0], S = def.objects[1];
  all.forEach(([type, id, name, stored, load], n) => {
    const d = M.readObject(type, M.hexBytes(stored)), back = M.readObject(type, M.hexBytes(load));
    assert.equal(hex(M.objectForm(type, d)), load, `${type} ${id} ${name}: LOAD form`);
    assert.equal(hex(M.objectForm(type, back)), load, `${type} ${id} ${name}: read again`);
    count[type] = (count[type] ?? 0) + 1;
    if (type !== 133) offered(type === 132 ? P : S, back, name);
    if (type === 133 || n % 4) return;
    // a few changes by the editor's own parameters, different ones for every object
    const params = (type === 132 ? P : S).params, e = Uint8Array.from(back);
    for (let k = n; k < params.length; k += 37) {
      const p = params[k], now = p.dynamic?.(e, { names: {} }) ?? {}, list = now.options ?? p.options;
      if (p.view || now.hidden || p.hidden) continue;
      if (list) { const o = list[(n + k) % list.length]; p.set(e, Array.isArray(o) ? o[0] : list.indexOf(o)); } else p.set(e, (now.max ?? p.max));
    }
    edited.push([type, name, e]);
  });
  assert.deepEqual(count, { 132: 598, 133: 483, 137: 201 });
  const kept = JSON.parse(python([tool('forms'), 'k2661'], JSON.stringify(edited.map(([type, , e]) => ['back', type, hex(M.objectForm(type, e))]))));
  const again = JSON.parse(python([tool('forms'), 'k2661'], JSON.stringify(kept.map((h, i) => [edited[i][0], h]))));
  edited.forEach(([type, name, e], i) => {
    if (type === 132) assert.equal(kept[i], hex(M.storedProgram(M.readObject(132, M.objectForm(132, e)))), `${name}, edited: stored`);
    assert.equal(again[i], hex(M.objectForm(type, M.readObject(type, M.hexBytes(kept[i])))), `${name}, edited: sent again`);
  });
});

test('every page, name and value text is the operating system\'s own', { skip }, () => {
  const out = fs.mkdtempSync(`${work}k2661-`);
  try {
    python([tool('build'), 'k2661', out]);
    for (const part of ['data', 'names']) assert.equal(fs.readFileSync(`${out}/kurzweil-k2661-${part}.js`, 'utf8'), fs.readFileSync(`${root}js/devices/defs/kurzweil-k2661-${part}.js`, 'utf8').replaceAll('\r\n', '\n'), part);
    const effects = (path) => fs.readFileSync(path, 'utf8').replaceAll('\r\n', '\n').split('\n').slice(1).join('\n');
    assert.equal(effects(`${out}/kurzweil-k2661-fx.js`), effects(`${root}js/devices/defs/kurzweil-k2500-fx.js`), 'the effects are the K2500\'s');
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});
