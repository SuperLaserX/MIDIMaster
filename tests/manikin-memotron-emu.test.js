// The Memotron editor's messages through the unit's own panel program (OS 1.3) in an emulator: what its display then shows, what it passes to
// its sound processor, what it answers. Needs re/memotron/OS13.mos (git-ignored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { PARAMS, init, simulate, panText, _test } from '../js/devices/defs/manikin-memotron.js';

const tool = new URL('../tools/manikin/memotron.mjs', import.meta.url), T = existsSync(tool) ? await import(tool) : null;
const { sound, P } = _test, opt = { skip: !T?.present() && 'no firmware here' }, ROWS = { volume: 2, attack: 3, release: 4, pan: 5 };
/** The display as {volumeA: '127', ...}. */
function shown(u) {
  const out = {};
  for (const [k, row] of Object.entries(ROWS)) for (const line of u.sound(row).slice(1)) { const m = /^.(Volume|Attack|Release|Panorama)([ABC]):\s*(\S+?)<?\s*$/.exec(line); assert.ok(m, line); out[k + m[2]] = m[3]; }
  return out;
}
const wanted = (d) => Object.fromEntries(Object.keys(ROWS).flatMap((k) => ['A', 'B', 'C'].map((t) => { const v = d[P[k + t].offset]; return [k + t, k === 'pan' ? panText(v) : String(v)]; })));

test('Memotron OS 1.3: starts with the values of the editor', opt, () => { const u = T.board(); assert.match(u.display()[0], /MEMOTRON/); assert.deepEqual(shown(u), wanted(init())); });
test('Memotron OS 1.3: each control reaches its own line of the display and its sound processor', opt, () => {
  const u = T.board(), d = init();
  for (const p of PARAMS) for (const v of p.options ? [0, 127] : [0, 63, 64, 99, 127]) {
    d[p.offset] = v; const m = sound.sendParam(p, v, d, { channel: 0 }), got = u.midi(m);
    if (p.key === 'local') { assert.deepEqual(got, []); assert.equal(u.get('local'), v ? 1 : 0); } else assert.deepEqual(got, [m]);
    if (p.group !== 'Panel') assert.deepEqual(shown(u), wanted(d), p.key);
  }
});
test('Memotron OS 1.3: Send all, A to all tracks; the demo unit agrees', opt, async () => {
  const u = T.board(), s = simulate(), d = init(); for (const p of PARAMS) d[p.offset] = p.options ? 0 : 3 + 6 * p.offset;
  const put = (l) => { for (const m of l) { u.midi(m); s.handle(m); } };
  put(sound.sendAll.build(d, { channel: 0 })); assert.deepEqual(shown(u), wanted(d)); assert.deepEqual([...s.state.data], [...d]);
  let now; await sound.actions[0].run({ data: d, ctx: { channel: 0 }, setData: (x) => { now = x; }, needsConnection: () => true, send: put }); assert.deepEqual(shown(u), wanted(now)); assert.deepEqual([...s.state.data], [...now]);
});
test('Memotron OS 1.3: every controller, on and off the channel: the demo unit takes the same ones', opt, () => {
  const u = T.board(), s = simulate();
  for (let c = 0; c < 120; c++) { u.midi([0xb0, c, 40]); s.handle([0xb0, c, 40]); u.midi([0xb1, c, 90]); s.handle([0xb1, c, 90]); }
  assert.deepEqual(shown(u), wanted(s.state.data));
  const passed = Array.from({ length: 128 }, (_, c) => c).filter((c) => u.midi([0xb0, c, 1]).length && c < 124);
  assert.deepEqual(passed, [...PARAMS.map((p) => p.cc).filter((c) => c !== 122), 10, 72, 73, 121, 123].sort((a, b) => a - b));
});
test('Memotron OS 1.3: channel modes, notes, bend, no program change', opt, () => {
  const u = T.board(), s = simulate(), both = (m) => { s.handle(m); return u.midi(m); };
  assert.deepEqual([both([0x90, 60, 100]), both([0x90, 60, 0]), both([0xe0, 5, 90]), both([0xc0, 1]), both([0xd0, 9])], [[[0x90, 60, 100]], [[0x90, 60, 0]], [[0xe0, 5, 90]], [], []]);
  for (const m of [[0xb0, 125, 0], [0xb9, 20, 7], [0xb9, 124, 0], [0xb9, 20, 8], [0xb0, 21, 9]]) { both(m); assert.equal(u.get('channel'), s.state.channel); assert.deepEqual(shown(u), wanted(s.state.data)); }
});
test('Memotron OS 1.3: identity, by its device ID and by 7F', opt, () => {
  for (const id of [0, 5, 126]) {
    const u = T.board(), s = simulate({ deviceId: id }); u.set('deviceId', id);
    for (const ask of [0x7f, id, id ^ 1]) { const q = [0xf0, 0x7e, ask, 6, 1, 0xf7]; u.midi(q); assert.deepEqual(u.sent(), s.handle(q).flat()); }
    u.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.equal(def.describeIdentity(u.sent()), 'Memotron (OS v1.3)');
  }
});
