// Nord Drum 2: layout, messages, controllers, reads and stores through the simulator, files, translators, and the maker's
// factory banks where they are at hand. The unit's OS is scrambled: nothing here runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { D } from '../js/devices/defs/clavia-norddrum2.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [P] = def.objects, ctx = { channel: 9, data: {}, deviceId: 0x7f };
const par = (k) => { const p = P.params.find((x) => x.key === k); assert.ok(p, k); return p; };
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
const shown = (k, d) => { const p = view(par(k), d); return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };
function open() {
  const sim = def.simulate(), handle = (m) => sim.handle(Array.from(m)) || [];
  const api = {
    ctx, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) handle(m); },
    request: async (bytes, match, take) => { const r = handle(bytes).find(match); if (!r) throw new Error('No reply'); return take(r); },
  };
  return { sim, api, handle };
}

test('the values fill the program without overlap, and every one has a control', () => {
  const used = new Uint8Array(D.SIZE * 8);
  for (const f of Object.values(D.FIELDS)) for (let i = 0; i < f.bits; i++) { assert.equal(used[f.at + i], 0, f.id); used[f.at + i] = 1; }
  assert.equal(D.SIZE, 173); assert.equal(P.params.length, Object.keys(D.FIELDS).length); assert.equal(P.params.length, 35 * 6 - 6);
  for (const p of P.params) for (const end of ['min', 'max']) { const d = P.init(), v = paramRange(p)[end]; writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); }
  const groups = new Set(P.layout.map((l) => l.group)); for (const p of P.params) assert.ok(groups.has(p.group), p.group);
});

test('shown values, and what is hidden', () => {
  const d = P.init(), set = (k, v) => writeParam(d, par(k), v);
  assert.equal(shown('pitch1', d), '60.0'); set('pitch1', 139); assert.equal(shown('pitch1', d), '69.5'); assert.equal(shown('mix1', d), '20-0'); set('mix1', 0); assert.equal(shown('mix1', d), '0-20'); set('mix1', 25); assert.equal(shown('mix1', d), '20-15');
  assert.equal(shown('pan2', d), 'C'); set('pan2', 3); assert.equal(shown('pan2', d), 'L17'); assert.equal(shown('gain1', d), '0 dB'); set('gain1', 0); assert.equal(shown('gain1', d), '-24 dB'); assert.equal(shown('bend1', d), '0');
  assert.equal(shown('nlo1', d), 'Off'); set('nlo1', 1); assert.equal(shown('nlo1', d), '0'); set('fb1', 21); assert.equal(shown('fb1', d), 'rEP1'); set('fb1', 29); assert.equal(shown('fb1', d), 'rEP9');
  assert.equal(shown('timb1', d), null); set('wave1', 9); assert.equal(shown('wave1', d), 'F1 FM'); assert.equal(shown('timb1', d), '25'); set('wave1', 37); assert.equal(shown('wave1', d), 'C3 cymbal'); set('cty1', 35); assert.equal(shown('cty1', d), 'C9'); set('mode1', 12); assert.equal(shown('mode1', d), 'CLP9'); assert.equal(view(par('atk1'), d).label, 'Rate');
});

test('live edits: the channel in focus, then its controller; every value comes back from its number', () => {
  const d = P.init(), set = (k, v) => { writeParam(d, par(k), v); return P.sendParam(par(k), v, d, ctx); };
  const m = set('ffreq4', 30); assert.equal(m.length, 2); assert.deepEqual(m[0].slice(0, 2), [0xb9, 70]); assert.equal(Math.floor((m[0][2] * 6) / 128), 3); assert.equal(m[1][1], 14);
  assert.equal(Math.floor((71 * 6) / 128), 3); // the manual's own example: 71 is channel 4
  assert.deepEqual(set('pitch1', 137).map((x) => x[1]), [70, 63, 31]); assert.deepEqual(set('bpm1', 500).map((x) => x[1]), [70, 61, 29]);
  for (const f of Object.values(D.FIELDS).slice(0, 34)) {
    const p = par(`${f.id}1`), { min, max } = paramRange(p);
    for (let v = min; v <= max; v++) {
      const st = {}, e = P.init(); let hit = false;
      for (const x of D.controls(9, f, 0, v)) { assert.ok(x[2] >= 0 && x[2] < 128); hit = D.applyController(e, st, x[1], x[2]) || hit; }
      assert.ok(hit); assert.equal(D.read(e, `${f.id}1`), v, `${f.id} ${v}`);
      if (f.low == null) assert.ok(Math.abs(Math.round((D.controls(9, f, 0, v)[1][2] * (max - min)) / 127) - (v - min)) <= 1, `${f.id} ${v}: other rounding`);
    }
  }
  const u = open(), e = P.init(); D.write(e, 'wave6', 30); D.write(e, 'bpm3', 777); u.api.send(P.sendAll.build(e, ctx)); assert.deepEqual(u.sim.state.edit, e);
  let r = P.receive([0xb9, 70, 71], P.init(), ctx); assert.equal(r, null); r = P.receive([0xb9, 7, 64], P.init(), ctx); assert.equal(D.read(r, 'level4'), 25); assert.equal(P.receive([0xb5, 7, 64], P.init(), ctx), null);
});

test('messages as the maker\'s bank manager builds them; reading and storing', async () => {
  assert.deepEqual(D.ask(3 * 50 + 7).slice(0, 9), [0xf0, 0x33, 0x7f, 0x7f, 8, 3, 7, 0x43, 7]);
  const u = open(), d = P.init(); D.write(d, 'dist5', 33);
  const m = D.encodeStored(399, d); assert.equal(m.length, 212); assert.deepEqual(m.slice(4, 10), [8, 3, 8, 0x47, 49, 3]); assert.deepEqual(D.decode(m), d); assert.ok(m.slice(1, -1).every((x) => x < 128));
  const w = def.awaitOnSend(m); let a = u.handle(m)[0]; assert.ok(w.answer(a) && w.ok(a)); assert.deepEqual(await P.slots.fetch(u.api, 7, 49), d); assert.equal(await P.slots.stored(u.api, 7, 49, d), true); assert.equal(await P.slots.stored(u.api, 0, 1, d), false);
  u.sim.state.protect = true; [a] = u.handle(m); assert.ok(w.answer(a) && !w.ok(a)); assert.match(def.describe(a), /protected/);
  u.api.send(P.slots.recall(7, 49, ctx)); assert.deepEqual(u.sim.state.edit, d); assert.deepEqual(P.slots.recall(7, 49, ctx), [[0xb9, 32, 7], [0xb9, 0, 0], [0xc9, 49]]); assert.deepEqual(await P.fetch(u.api), d); assert.equal(P.slots.slotLabel(7, 49), '8.50');
  P.receive([0xb9, 32, 2], d, ctx); P.receive([0xc9, 5], d, ctx); assert.equal(D.numberOf(P.toSyx(d)), 105);
});

test('files: items, what a send replaces, damaged and foreign dumps', () => {
  const u = open(), msgs = def.fullDump.flatMap((s) => u.handle(s.bytes(ctx)).filter(s.accept)); assert.equal(msgs.length, 400); assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, 8);
  const items = def.libraryItems(msgs); assert.equal(items[51].label, 'Program 2.02'); assert.match(def.sendQuestion(msgs).text, /400 programs/); assert.equal(def.describe(msgs[0]), 'Nord Drum 2 program 1.01');
  const bad = Array.from(msgs[1]); bad[40] ^= 1; assert.equal(def.recognise(bad), false); assert.equal(def.recognise([0xf0, 0x33, 0x7f, 0x27, 8, 1, 4, 0, 0, 0xf7]), false);
  assert.equal(P.receive(msgs[0], P.init(), ctx), null); // a stored program is not what is played
});

test('translators: exact within the model, close through the shared one', () => {
  const u = open(), d = D.decode(u.handle(D.ask(4))[0]), c = P.toCommon(d); assert.equal(c.notes.length, 6); assert.deepEqual(P.fromCommon(c, P.init()).data, d);
  delete c.extra; const b = P.fromCommon(c, P.init()).data;
  for (const k of ['wave1', 'pitch1', 'dec1', 'bend1', 'btime1', 'mix2', 'mix3', 'ffreq3', 'ftype3', 'ndec4', 'mute4', 'pan5', 'level6']) assert.ok(Math.abs(D.read(b, k) - D.read(d, k)) <= 1, `${k} ${D.read(b, k)} ${D.read(d, k)}`);
  const s = P.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'saw', coarse: -12, level: 1 }], amp: { level: 1, env: { attack: 0, decay: 0.5, sustain: 0, release: 0 } } }, P.init()).data; assert.equal(D.read(s, 'wave1'), 2); assert.equal(D.read(s, 'pitch1'), 96); assert.equal(D.read(s, 'mix1'), 40);
});

const BANKS = new URL('../re/clavia/docs/newer/drum/x_nd2banks/', import.meta.url);
test('the maker\'s 200 factory programs: whole, in range, nothing outside the known bits', { skip: !fs.existsSync(BANKS) && 'no factory banks here' }, () => {
  let n = 0;
  for (const name of fs.readdirSync(BANKS)) {
    const b = fs.readFileSync(new URL(encodeURIComponent(name), BANKS));
    for (let i = b.indexOf('CBIN'); i >= 0; i = b.indexOf('CBIN', i + 4)) {
      const d = new Uint8Array(b.subarray(i + 24, i + 24 + D.SIZE)), rest = Uint8Array.from(d), crc = b.subarray(i + 24 + D.SIZE, i + 26 + D.SIZE); n++;
      for (const f of Object.values(D.FIELDS)) { assert.ok(D.read(d, f.id === undefined ? '' : Object.keys(D.FIELDS).find((k) => D.FIELDS[k] === f)) <= f.max); for (let k = f.at; k < f.at + f.bits; k++) rest[k >> 3] &= ~(128 >> (k & 7)); }
      assert.ok(rest.every((x) => x === 0), name);
      const m = D.encodeStored(0, d), back = D.decode(m); assert.deepEqual(back, d);
      // the CRC the message carries is the one in the maker's file
      let v = 0, bits = 0; const all = []; for (const x of m.slice(10, -2)) { v = (v << 7) | x; bits += 7; if (bits >= 8) { bits -= 8; all.push((v >> bits) & 255); v &= (1 << bits) - 1; } } assert.deepEqual(all.slice(D.SIZE, D.SIZE + 2), [...crc], name);
    }
  }
  assert.equal(n, 200);
});
