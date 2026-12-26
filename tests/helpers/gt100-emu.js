// The editors of the Boss GT-100 family against the units' own OS in an emulator (tools/boss/gt100): random patches and system settings
// go in as the editor sends them and come back from the unit unchanged. Skipped without the image or Python with unicorn (not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeParam } from '../../js/core/model/memmap.js';
import { rq1, dt1 } from '../../js/core/midi/roland.js';

const file = (p) => fileURLToPath(new URL(p, import.meta.url)), TOOL = file('../../tools/boss/gt100/check_gt100.py');

/** image: the unit's OS below re/boss (or below the folder in GT100_IMAGES). */
export function takesEverything(name, { P, T, def, image, patches = 40, systems = 20 }) {
  const path = join(process.env.GT100_IMAGES || file('../../re/boss'), image), ready = existsSync(path) && existsSync(TOOL) && spawnSync('python', ['-c', 'import unicorn']).status === 0;
  let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 2 ** 24; };
  const any = (p) => (p.options ? p.options[Math.floor(rnd() * p.options.length)][0] : p.min + Math.floor(rnd() * (p.max - p.min + 1)));
  test(`${name}: the unit takes every patch and system setting as the editor sends it`, { skip: ready ? false : `no ${name} firmware or emulator here`, timeout: 300000 }, () => {
    const items = [], parts = { patch: [{ address: 0x60 * 128 ** 3, offset: 0, size: P.SIZE }], system: P.SYSTEM_PARTS }, add = (kind, data, msgs) => items.push({ kind, data: [...data], msgs: msgs.map((m) => [...m]) });
    for (let n = 0; n < patches; n++) { const d = P.blank(); for (const p of P.PARAMS) if (!/_group$/.test(p.key)) writeParam(d, p, any(p)); const f = P.fit(d); add('patch', f, T.patchMessages(f, {})); }
    for (let n = 0; n < systems; n++) { const d = P.initSystem(); for (const p of P.SYSTEM_PARAMS) writeParam(d, p, any(p)); const f = P.fitSystem(d); add('system', f, T.systemMessages(f, {})); }
    // the header: what the unit must hear and what it must not. [name, message, answers (-1: at least one), the first 16 bytes of the patch after it]
    const { model, deviceIdDefault: dev } = def.sysex, live = [0x60, 0, 0, 0], text = (c) => Array(16).fill(c.charCodeAt(0)), write = (c, id = model, d = dev) => dt1(id, d, live, text(c)), ask = (id = model, d = dev) => rq1(id, d, live, 16);
    const broken = (m) => { const x = [...m]; x[x.length - 2] ^= 1; return x; }, maker = (m) => { const x = [...m]; x[1] = 0x42; return x; }, wrong = [[0, ...model], model.slice(1), [...model.slice(0, -1), model.at(-1) ^ 1]];
    const { family, model: member } = def.identity, no = (what, w, r) => [[`a write with ${what}`, w, 0], [`a request with ${what}`, r, 0]];
    const heard = [['a write', write('A'), 0, text('A')], ['a request', ask(), 1], ...def.requests.map((r) => [`request: ${r.label}`, r.bytes({ deviceId: dev }), -1]), ['identity', [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 1],
      ...wrong.flatMap((id) => no(`model ID ${id}`, write('B', id), ask(id))), ...no('another Device ID', write('B', model, dev + 5), ask(model, dev + 5)), ...no('a wrong checksum', broken(write('B')), broken(ask())), ...no('another maker', maker(write('B')), maker(ask()))]
      .map(([n, m, c, d]) => [n, Array.isArray(m) && typeof m[0] !== 'number' ? m.map((x) => [...x]) : [[...m]], c, d ?? null]);
    const dir = mkdtempSync(join(tmpdir(), 'gt100-'));
    try { writeFileSync(join(dir, 'v.json'), JSON.stringify({ parts, items, heard, identity: [0x41, ...family, ...member] })); const r = spawnSync('python', [TOOL, path, join(dir, 'v.json')], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout.slice(-3000) + r.stderr.slice(-2000)); } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
