// The ADD-one editor against the unit's own OS 2.22 in the emulator (tools/dynacord). Skipped without the firmware or tools.
// All values of all settings: node tools/dynacord/check_addone.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/dynacord-addone.js';
import * as M from '../js/devices/defs/dynacord-addone-data.js';

const url = (n) => new URL(`../tools/dynacord/${n}`, import.meta.url);
const T = fs.existsSync(url('check_addone.mjs')) ? await import(url('check_addone.mjs').href) : null;
const opts = { skip: T && (await import(url('addone_board.mjs').href)).present() ? false : 'no Dynacord firmware here' }, [prog] = def.objects;

test('ADD-one OS: every setting as its display shows it (ends and middle), the global pages and the chain', opts, () => {
  const b = T.open(), r = T.check(b, { all: false }); assert.deepEqual(r.wrong, []); assert.ok(r.count > 250); assert.deepEqual(T.checkGlobal(b), []);
});
test('ADD-one OS: 128 programs sent one after another arrive whole, and the dump brings them back', opts, () => {
  const b = T.open(), mem = M.upTo(128).map((n) => { const d = M.initProgram(); M.upTo(8).forEach((c) => { M.write(d, c, 'pitch', (n * 3 + c) % 99); M.write(d, c, 'number', (n + c) & 255); M.write(d, c, 'high', n); }); return d; });
  T.wire(b, mem.map((d, n) => M.programMsg(n, d))); b.idle();
  for (const s of def.fullDump) { const raw = b.exchange(s.bytes({})); assert.ok(s.accept(raw), s.label); const p = M.programOf(raw); if (p) assert.deepEqual(p.data, mem[p.n], s.label); }
});
test('ADD-one OS: Hear edits plays the change and puts program 127 back; protected, nothing is stored', opts, async () => {
  const b = T.open(), old = T.audible(); M.write(old, 0, 'low', 90); b.exchange(M.programMsg(127, old));
  const g = { objectData: { program: T.audible() }, loadedKeys: new Set(), host: { device: { update() {} } } }; g.ctx = { channel: 0, loaded: g.loadedKeys };
  const api = { g, ctx: g.ctx, send: (l) => T.wire(b, l), confirm: async () => true, request: async (m, match, map) => { const raw = b.exchange(m); assert.ok(match(raw)); return map(raw); } };
  await prog.actions[0].run(api);
  for (const v of [10, -30, 77]) {
    const d = T.audible(); M.write(d, 0, 'pitch', v); T.wire(b, prog.sendParam(null, 0, d, g.ctx)); b.idle();
    assert.equal(b.at(0x7288), 127); assert.equal(b.at(0x706a + 2), v & 255); assert.equal(Number(b.page(0, 3)[1].slice(0, 4)), v);
  }
  b.protect = true; await assert.rejects(prog.actions[1].run(api), /MEMORY PROTECT/); b.protect = false;
  await prog.actions[1].run(api); assert.deepEqual(await prog.slots.fetch(api, 0, 127), old);
  b.protect = true; b.exchange(M.programMsg(4, old)); assert.ok(!(await prog.slots.stored(api, 0, 4, old)));
});
