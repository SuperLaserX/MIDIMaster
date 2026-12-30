// The Viscount Legend '70s editor against the unit's own program 1.17 in an emulator: every setting live, programs, custom sounds, tunings, songs, sequences, FM voices, settings, stores.
// The FM board of the unit is a stand-in (tools/viscount/legend70s_emu.py). Skipped where the program is not on this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/viscount-legend-70s.js';
import * as M from '../js/devices/defs/viscount-legend-70s-messages.js';
import * as P from '../js/devices/defs/viscount-legend-70s-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { available, openUnit } from './helpers/viscount-legend-70s-unit.js';
import { open } from './helpers/viscount-legend-app.js';

const { range } = P, OPT = { skip: !available, timeout: 900000 }, hex = (b) => Buffer.from(b).toString('hex'), valuesOf = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; return q.hidden ? [] : q.options ? q.options.map((o) => Number(o[0])).filter((_v, i, l) => l.length < 40 || !(i % 11) || i === l.length - 1) : [q.min, q.max, Math.round(q.min + (q.max - q.min) * 0.3)]; }, diff = (a, b) => [...a].flatMap((x, i) => (x === b[i] ? [] : [`${i}: ${x} not ${b[i]}`]));
async function start(size) {
  const u = await openUnit(size), a = open(def, null); let lastFm = null; a.g.client.send = async (m) => { assert.equal(M.refused(m), null, hex(m)); a.sent.push(Array.from(m)); const r = await u.full(m); lastFm = r.fm; return r.sent.map((s) => Uint8Array.from(Buffer.from(s, 'hex'))); };
  a.g.client.request = async (m, { match, collect, complete }) => { const got = []; for (const raw of await a.g.client.send(m)) { if (collect?.(null, raw)) got.push({ raw }); else if (match(null, raw)) return { raw }; if (complete?.(got)) return { messages: got }; } throw new Error('No answer'); };
  const send = async (ms) => { let out = []; for (const m of [ms].flat()) out = out.concat(await a.g.client.send(m)); return out; }; return { ...a, u, send, fm: () => lastFm.map((s) => Uint8Array.from(Buffer.from(s, 'hex'))), store: async (o, b, i, d) => { const msgs = o.slots.store(b, i, a.ctx, d); assert.equal(await def.beforeWrite(a.api, msgs), true); await send(msgs); return o.slots.stored(a.api, b, i, d); } };
}

/** Sets values one by one; after each the unit holds what the editor holds. */
async function setter() {
  const a = await start(384), program = a.page('program'), { params } = program, k = (key) => params.find((p) => p.key === key), s = { a, program, params, k, n: 0, d: await program.fetch(a.api) };
  s.put = async (key, v) => { const p = k(key); writeParam(s.d, p, v); for (const m of await a.send(program.sendParam(p, v, s.d, a.ctx))) s.d = program.receive(m, s.d, a.ctx) ?? s.d; const back = await program.fetch(a.api); assert.deepEqual(diff(back, s.d), [], `${key} ${v}`); assert.equal(readParam(s.d, p), v, `${key} ${v}`); assert.deepEqual(diff(P.clean(back), back), [], `clean: ${key} ${v}`); s.n++; };
  s.all = async (list) => { for (const p of list) for (const v of valuesOf(p, s.d)) await s.put(p.key, v); }; return s;
}
test('every setting of a program, live, on its own program', OPT, async () => {
  const s = await setter(), { a, program, params, put } = s; try {
    for (const [key, v] of [['split', 0], ['clock', 0]]) await put(key, v); await s.all(params.filter((x) => !/^fx\d/.test(x.key)));
    for (const [key, v] of [['split', 1], ['clock', 0], ['rev.cat', 1]]) await put(key, v); await s.all(params.filter((x) => x.dynamic && !/^fx\d/.test(x.key)));
    for (const t of ['s1', 's2']) for (const c of range(8)) { await put(`${t}.cat`, c); for (const v of range(P.soundCount(c))) { await put(`${t}.sound`, v); for (const i of [1, 2, 3, 4, 5]) await put(`${t}.ctl${i}`, valuesOf(s.k(`${t}.ctl${i}`), s.d)[1] ?? 1); } }
    assert.ok(s.n > 1500, String(s.n)); P.setName(s.d, 'A new name'); await a.send(program.nameField.send(s.d)); assert.equal(P.nameOf(await program.fetch(a.api)), 'A new name');
  } finally { a.u.close(); }
});
for (const f of [1, 2]) test(`every setting of effect ${f}, all kinds and types, live`, OPT, async () => {
  const s = await setter(), { a, params, put } = s, of = (rx) => params.filter((x) => x.key.startsWith(`fx${f}.`) && rx.test(x.key)); try {
    await put(`fx${f}.config`, 1); await put(`fx${f}.config`, 0); await s.all(of(/\.(on|out|send)$/)); for (const [ci, name] of P.FX_KINDS.entries()) {
      await put(`fx${f}.cat`, Math.min(ci, 7)); if (ci > 6) await put(`fx${f}.type`, ci - 7); assert.equal(P.fxKind(s.d, f - 1), name); await s.all(of(/\.preset$/)); for (const t of ci > 6 ? [ci - 7] : range(P.FX[name].types.length)) { await put(`fx${f}.type`, t); await s.all(of(/\.v\d+$/)); }
    }
    assert.ok(s.n > 700, String(s.n));
  } finally { a.u.close(); }
});

test('programs: the unit\'s own are whole, reading leaves what plays, a store keeps, Put back, restart', OPT, async () => {
  const a = await start(384), o = a.page('program'); try {
    const own = await o.fetch(a.api); for (const n of range(384)) { const d = await o.slots.play(a.api, n >> 7, n & 127); assert.deepEqual(diff(P.clean(d), d), [], `program ${n + 1}`); }
    const now = await o.slots.play(a.api, 0, 1); writeParam(now, o.params.find((p) => p.key === 'ep.volume'), 31); await a.send(o.sendAll.build(now)); assert.deepEqual(diff(await o.fetch(a.api), now), []); const other = await o.slots.fetch(a.api, 2, 120); assert.equal(hex(await o.fetch(a.api)), hex(now)); const names = []; await o.slots.scanBank(a.api, 2, (i, t) => { names[i] = t; }); assert.equal(names[120], P.nameOf(other));
    const mine = P.clean(P.setName(now.slice(), 'Kept')); assert.equal(await a.store(o, 2, 120, mine), true); assert.equal(hex(await o.slots.fetch(a.api, 2, 120)), hex(mine)); assert.equal(await def.inner.putBack.run(a.api), true); assert.equal(hex(await o.slots.fetch(a.api, 2, 120)), hex(other)); assert.equal(await a.store(o, 1, 9, mine), true); await a.u.restart(); a.ctx.loaded = new Set(); assert.equal(hex(await o.slots.fetch(a.api, 1, 9)), hex(mine));
    // Memory Lock: the editor does not store; the unit itself would
    const s = a.page('settings'); a.api.data = await s.fetch(a.api); a.api.data[P.LOCK] = 1; await a.send(M.setting(40, 1)); await assert.rejects(a.store(o, 1, 9, own), /Memory Lock/); assert.equal(hex(await o.slots.fetch(a.api, 1, 9)), hex(mine));
    // Synth-8 presets: every one (preset 59 has 62 for Hold: On)
    for (const n of range(128)) { await a.send(M.synthPreset(n)); const d = await o.fetch(a.api); if (d[435]) d[435] = 1; assert.deepEqual(diff(P.clean(d), d), [], `preset ${n}`); }
  } finally { a.u.close(); }
});

test('custom sounds, tunings, songs, sequences, settings: every value, stored, after a restart', OPT, async () => {
  const a = await start(256), program = a.page('program'); try {
    const keep = []; await program.fetch(a.api); assert.equal(program.slots.banks().length, 2); await assert.rejects(program.slots.fetch(a.api, 2, 5));
    for (const kind of ['ep', 'ap', 'cl']) for (const i of range(P.SOUND_KINDS[kind].n)) {
      const o = a.page(kind); let x = await o.slots.fetch(a.api, 0, i); for (const p of o.params) for (const v of valuesOf(p, x)) { writeParam(x, p, v); await a.send(o.sendParam(p, v, x)); a.api.data = x; const back = await o.fetch(a.api); assert.equal(hex(back), hex(x), `${kind} ${i} ${p.key} ${v}`); }
      if (kind === 'ap') x = await o.slots.fetch(a.api, 0, i); o.setName(x, `My ${kind} ${i}`); assert.equal(await a.store(o, 0, i, x), true, `${kind} ${i}`); keep.push([o, 0, i, x]); if (!i) { a.api.data = x; await o.actions[0].run(a.api); const d = await program.fetch(a.api); assert.equal(d[P.AT[P.SOUND_KINDS[kind].part][0]], 0); }
    }
    for (const t of range(9)) { const o = a.page('tuning'), d = P.initTuning(t); for (const k of range(128)) d[1 + k] = (k * 3 + t) % 128; await a.send(o.sendParam(o.params[0], 0, d)); assert.equal(hex(await o.slots.fetch(a.api, 0, t)), hex(d)); assert.equal(await a.store(o, 0, t, d), true); keep.push([o, 0, t, d]); }
    for (const [l, i] of [[0, 0], [8, 39], [4, 17]]) { const o = a.page('song'), d = P.initSong(`Song ${l} ${i}`); o.params[3].set(d, 200 + l); assert.equal(await a.store(o, l, i, d), true); keep.push([o, l, i, d]); }
    const song = a.page('song'); a.api.data = keep.at(-1)[3]; await song.actions[0].run(a.api); assert.equal(M.parse((await a.send(M.ASK.mode()))[0]).song, true); await song.actions[1].run(a.api); assert.equal(M.parse((await a.send(M.ASK.mode()))[0]).song, false);
    const seq = a.page('seq'); for (const i of range(8)) { const d = P.initSeq(); d.set([125, 126, i, 55]); for (const s of range(64)) d[4 + s] = (s * 5 + i) % 128 || 1; let e = await seq.slots.fetch(a.api, 0, i); if (i < 2) for (const p of seq.params) { writeParam(e, p, d[p.offset]); await a.send(seq.sendParam(p, d[p.offset], e)); } else e = d; assert.equal(await a.store(seq, 0, i, e), true, `sequence ${i}`); keep.push([seq, 0, i, e]); }
    const st = a.page('settings'); let s = await st.fetch(a.api); for (const p of st.params) for (const v of valuesOf(p, s)) { writeParam(s, p, v); for (const m of await a.send(st.sendParam(p, v, s))) s = st.receive(m, s) ?? s; const back = await st.fetch(a.api); assert.deepEqual(diff(back, s), [], `${p.key} ${v}`); s = back; } await a.send(M.setting(40, 0)); s[P.LOCK] = 0; writeParam(s, st.params[1], 70); a.api.data = s; assert.equal(await def.inner.storeSettings.run(a.api), true);
    await a.u.restart(); a.ctx.loaded = new Set(); for (const [o, b, i, d] of keep) assert.equal(hex(await o.slots.fetch(a.api, b, i)), hex(d), `${o.key} ${b} ${i} after a restart`); console.log('settings after a restart:', diff(await st.fetch(a.api), s).join('; ') || 'the same');
  } finally { a.u.close(); }
});

test('FM voices, with a stand-in for the FM board: live, stored, both parts', OPT, async () => {
  const a = await start(256), o = a.page('fm'), program = a.page('program'); try {
    await program.fetch(a.api); const names = []; await o.slots.scanBank(a.api, 6, (i, t) => { names[i] = t; }); assert.equal(names[3], 'Cat7 No4');
    for (const part of [0, 1]) { await o.actions[part].run({ ...a.api, setData: (d) => { a.api.data = d; } }); const d = a.api.data, now = await program.fetch(a.api); assert.equal(d[P.FM_SIZE], part); assert.equal(o.name(d), `Cat${now[P.AT[[6, 9][part]][0]] + 1} No${now[P.AT[[6, 9][part]][1]] + 1}`); let n = 0; for (const p of o.params) for (const v of valuesOf(p, d)) { writeParam(d, p, v); await a.send(o.sendParam(p, v, d)); assert.deepEqual(diff(a.fm()[part], d.slice(0, 160)), [], `${p.key} ${v}`); n++; } assert.ok(n > 300); P.setName(d, 'By hand', P.FM_NAME, 10, 32); await a.send(o.nameField.send(d)); assert.equal(P.nameOf(a.fm()[part], P.FM_NAME, 10), 'By hand'); const edit = hex(a.fm()[part]);
      const x = o.setName(d.slice(), `Mine ${part}`); assert.equal(await a.store(o, 6 + part, 5, x), true); assert.equal(hex(a.fm()[part]), edit, 'the voice that plays'); assert.equal(hex(await program.fetch(a.api)), hex(now)); const back = await o.slots.fetch(a.api, 6 + part, 5); assert.equal(hex(back.slice(0, 160)), hex(x.slice(0, 160))); assert.equal(hex(a.fm()[part]), edit); assert.equal(hex(await program.fetch(a.api)), hex(now)); }
    await a.u.restart(); a.ctx.loaded = new Set(); assert.equal(o.name(await o.slots.fetch(a.api, 7, 5)), 'Mine 1'); assert.equal(await o.slots.fetch(a.api, 0, 31).then(o.name), 'Cat1 No32');
  } finally { a.u.close(); }
});
