// The Haken Continuum editor (js/devices/defs/haken-continuum.js): the layout of a preset, every control, what never goes out, reading, storing, files, translator, against the simulator.
// The factory presets of the maker are read too, where they are on this computer (re/ is not in the repository).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { box, unbox, channelMessages, dumpMessages } from '../js/devices/defs/haken-continuum.js';
import * as M from '../js/devices/defs/haken-continuum-model.js';
import * as P from '../js/devices/defs/haken-continuum-params.js';
import * as D from '../js/devices/defs/haken-continuum-data.js';
import { presetPart, simplePreset } from '../js/devices/defs/haken-continuum-translate.js';
import { shortText } from '../js/devices/defs/haken-continuum-matrix.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { AT, SIZE, range, textOf, emptyPreset, cellAt, formAt } = M, { inner } = def, [preset, settings] = def.objects, hex = (m) => Buffer.from(m).toString('hex'), FACTORY = 'z:/MIDIMaster/re/triage/t4/new.json';
function open({ slow = false, deaf = null } = {}) {
  inner.forget(); const sim = def.simulate(), ears = { midi: new Set(), traffic: new Set(), connection: new Set() }, sent = [], entries = [], toasts = [], heard = (k, x) => { for (const f of [...ears[k]]) f(x); };
  const client = { send: async (m) => { const raw = Uint8Array.from(m); assert.equal(M.refused(raw), false, hex(raw)); assert.ok(raw.every((v, i) => !i || v < 128), hex(raw)); sent.push(Array.from(m)); heard('traffic', { dir: 'out', data: raw }); if (deaf?.(m)) return; for (const r of sim.handle(raw)) heard('midi', Uint8Array.from(r)); } };
  const ctx = { names: {}, loaded: new Set() }, g = { ctx, connected: true, entry: { id: 'haken-continuum', model: 'Continuum' }, objectData: {}, client, transport: { on: (k, f) => { ears[k]?.add(f); return () => ears[k]?.delete(f); } }, on: () => () => {}, emit() {}, error: (e) => { throw e; }, setSlotName() {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); }, host: { library: { put: async (e) => entries.push(e) } } };
  return { sim, st: sim.state, g, sent, entries, toasts, heard, api: { g, ctx, get data() { return g.objectData.preset; }, setData: (d) => { g.objectData.preset = Uint8Array.from(d); }, toast: (t) => toasts.push(t), confirm: async () => true }, slow };
}
const all = (p) => (p.options ? p.options.map(([v]) => Number(v)) : p.max - p.min > 300 ? range(41).map((i) => Math.round(p.min + (p.max - p.min) * i / 40) || 0) : range(p.max - p.min + 1).map((i) => p.min + i || 0));
const settle = (msgs, d = emptyPreset()) => { const o = Uint8Array.from(d), r = M.createReader((at, v) => { o[at] = v; }, (at) => o[at]); for (const m of msgs) r.feed(m); return o; };

test('only listed messages may go out: no update, calibration, erase, reset, tests, restart', () => {
  const ok109 = [16, 32, 39]; for (const v of range(128)) { assert.equal(M.refused([0xbf, 109, v]), !ok109.includes(v), `109 ${v}`); assert.equal(M.refused([0xbf, 110, v]), v !== 100); for (const a of [75, 111, 113, 114, 115, 117, 119, 120, 121, 123]) assert.ok(M.refused([0xbf, a, v]), `${a} ${v}`); }
  for (const v of range(128)) assert.equal(M.refused([0xbf, 45, v]), ![116, 122, 123, 124, 125, 126, 127].includes(v), `45 ${v}`); assert.ok(M.refused([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])); assert.ok(M.refused([0xff])); assert.ok(M.refused(box(emptyPreset()))); assert.equal(def.neverSend, M.refused);
  assert.deepEqual(def.tidySend([[0xbf, 109, 8], [0xbf, 109, 17], [0xbf, 114, 1], [0xf0, 0x7d, 0xf7]]), []); for (const m of [...M.presetMessages(simplePreset()), ...M.storeMessages(simplePreset(), 127), ...M.select(127, 7, 3), M.PING, M.TELL_ALL, M.ASK_FILE]) assert.equal(M.refused(m), false, hex(m)); assert.ok(!M.MAT_IDS.some((id) => [109, 110, 126, 127].includes(id)));
});

test('every control writes, shows and sends its values, and touches nothing else', () => {
  const base = simplePreset(); let n = 0; for (const o of def.objects) {
    const views = [base]; if (o === preset) { for (const t of D.SOURCE_TYPES.map(([v]) => v)) { const d = base.slice(); d.fill(t, AT.MAT + 72, AT.MAT + 77); views.push(d); } for (const t of Object.keys(D.BANK)) for (const c of Object.keys(D.BANK_C)) { const d = base.slice(); d[AT.MAT + 91] = t === '8' ? 0 : t; d[AT.MAT + 92] = t; d[AT.MAT + 93] = c; views.push(d); } for (const t of range(7)) { const d = base.slice(); d[AT.MAT + 62] = t; d[AT.MAT + 16] = t & 1; views.push(d); } for (const w of range(14)) for (const f of range(9)) { const d = base.slice(); for (const [k, v] of [[40, w], [66, f % 7], [39, f], [85, f], [55, f], [62, f], [8, f % 7], [100, f], [56, f], [11, 1]]) d[formAt(1, k)] = v; views.push(d); } const d = base.slice(); d[cellAt(0, 0)] = 49; d[cellAt(0, 0) + 1] = 50; views.push(d); }
    const keys = new Set(), used = new Set(), groups = new Set(o.layout.map((l) => l.group)); for (const p0 of o.params) {
      assert.ok(!keys.has(p0.key), p0.key); keys.add(p0.key); assert.ok(groups.has(p0.group), p0.group); const seen = new Set();
      for (const [k, x] of views.entries()) {
        if (k && !p0.dynamic) break; const p = p0.dynamic ? { ...p0, ...p0.dynamic(x, {}) } : p0; if (p.hidden) continue; used.add(p0.key); assert.ok(p.label && !/undefined/.test(p.label), p0.key); const kind = JSON.stringify([p.label, p.options?.length]); if (seen.has(kind)) continue; seen.add(kind);
        for (const v of all(p)) {
          const d = Uint8Array.from(x); writeParam(d, p, v); if (p.key === 'frac' && !v) continue; if (p0.key !== 'frac') assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); n++; if (p.options) assert.ok(!/undefined|NaN/.test(String(p.options.find(([q]) => Number(q) === v)[1])), p.key); else { const t = p.parse ? p.parse(formatParam(p, v)) : v; assert.ok(t !== null && formatParam(p, t) === formatParam(p, v), `${o.key} ${p.key} ${v}: ${formatParam(p, v)} ${t}`); }
          const out = o.sendParam(p0, v, d, {}); if (p0.look) { assert.equal(out, null); continue; } assert.ok(out?.length, p0.key); for (const m of out) { assert.equal(M.refused(m), false, `${p0.key} ${hex(m)}`); assert.ok(m.slice(1).every((b) => b >= 0 && b < 128), `${p0.key} ${v} ${m}`); }
          const got = settle(out, x); for (const at of [AT.FSEL, AT.RSEL, AT.CSEL]) got[at] = d[at]; assert.equal(hex(got), hex(d), `${o.key} ${p0.key} ${v}: the unit does not end where the editor is`);
        }
      }
    }
    assert.deepEqual([...keys].filter((k) => !used.has(k)), [], o.key);
  }
  assert.ok(n > 40000, String(n));
});

test('every setting that a preset keeps has a control', () => {
  const used = { mat: new Set(P.PARAMS.filter((p) => p.mat !== undefined).map((p) => p.mat)), form: new Set(P.PARAMS.filter((p) => p.form !== undefined).flatMap((p) => [p.form, p.sign])), cc: new Set(P.PARAMS.filter((p) => p.cc !== undefined).map((p) => p.cc)) };
  assert.deepEqual(M.MAT_IDS.filter((id) => !used.mat.has(id)), []); assert.deepEqual(M.FORM_IDS.filter((id) => !used.form.has(id)), []); assert.deepEqual([...M.PRESET_CC, M.TUNING].filter((c) => !used.cc.has(c)), []); assert.deepEqual(M.UNIT_IDS.filter((id) => !P.UNIT_PARAMS.some((p) => p.mat === id)), []);
});

test('the whole preset: sent, read as the unit tells it, as a file, as a library message', () => {
  const d = simplePreset({ name: 'Two waves', oscs: [{ wave: 1, octave: -1, level: 0.5 }, { wave: 2, octave: 1, level: 0.5 }] }); d[cellAt(4, 20)] = 49; d[cellAt(4, 20) + 1] = 12; d[cellAt(4, 20) + 2] = 34; d[cellAt(16, 60)] = 3 | 64; d[formAt(44, 42)] = 99; d[formAt(44, 13)] = 1; d[AT.LO + 89] = 5; d[AT.HI + 89] = 127; d[AT.MAT + 72] = 19; const t = P.putTextPart(P.putTextPart(d, 'i', 'Body_Small_Large'), 'C', 'WI_RS'); assert.equal(P.textParts(t).i, 'Body_Small_Large'); assert.equal(P.controlName(t, 0), 'i Body');
  const strip = (x) => { const o = Uint8Array.from(x); o.fill(0, AT.FSEL); return hex(o); }, noise = emptyPreset(); for (const f of range(M.FORMULAS, 1)) for (const id of M.FORM_IDS) noise[formAt(f, id)] = 1; for (const r of range(17)) noise[cellAt(r, 3)] = 50; assert.equal(strip(settle(M.presetMessages(t), noise)), strip(t)); const was = simplePreset(); was[formAt(9, 42)] = 7; assert.equal(strip(settle(M.presetMessages(t, was), was)), strip(t));
  const unnamed = strip(M.putText(t, '')); assert.equal(strip(M.readAll(M.fileMessages(t))), unnamed); const file = channelMessages(inner.toFile(t)); assert.equal(strip(M.fromFile(file)), unnamed); // (the name of a preset file is its file name) const plain = M.readAll(dumpMessages(t, { hi: 0, lo: 0, pc: 3 })); assert.equal(hex(plain.slice(0, AT.FORM)), hex(t.slice(0, AT.FORM))); assert.equal(hex(plain.slice(AT.CELL, AT.FSEL)), hex(t.slice(AT.CELL, AT.FSEL)));
  assert.equal(hex(unbox(box(t, 5)).data), hex(t)); assert.equal(unbox(box(t, 5)).n, 5); assert.equal(unbox(box(t)).stored, false); assert.ok(def.recognise(box(t))); assert.equal(def.recognise([0xf0, 0x7d, 0xf7]), false); assert.throws(() => M.fromFile([[0xb0, 1, 2]])); assert.throws(() => channelMessages(Uint8Array.of(1, 2)));
});

test('reading leaves what plays; a store has a backup, is checked, and Put back undoes it', async () => {
  const u = open(), { api, st } = u; st.edit[AT.CC + 20] = 99; const d = await preset.fetch(api); assert.equal(textOf(d), 'Demo 1.1'); assert.equal(preset.name(d), 'Demo 1'); assert.equal(d[AT.CC + 20], 99); assert.equal(d[formAt(1, 42)], st.edit[formAt(1, 42)]);
  const other = await preset.slots.fetch(api, 1, 20); assert.equal(textOf(other), 'Maker Demo 21'); assert.equal(st.edit[AT.CC + 20], 99); assert.equal(textOf(st.edit), 'Demo 1.1'); const list = []; await preset.slots.scanBank(api, 0, (i, t) => { list[i] = t; }); assert.equal(list.length, 16); assert.equal(list[15], 'Demo 16'); assert.equal(preset.slots.count(0), 16);
  const mine = M.putText(d, 'Mine'); mine[formAt(30, 42)] = 77; mine[formAt(30, 40)] = 2; const store = async (n, x) => { const ok = await def.beforeWrite(api, preset.slots.store(0, n, u.ctx, x)); for (const m of preset.slots.store(0, n, u.g.ctx, x)) await u.g.client.send(m); return ok && preset.slots.stored(api, 0, n, x); };
  assert.equal(await store(5, mine), true); assert.equal(textOf(st.users[5]), 'Mine.6'); assert.equal(st.users[5][formAt(30, 42)], 77); assert.equal(u.entries.length, 1); assert.equal(textOf(unbox(u.entries[0].bytes).data), 'Demo 6.6'); assert.ok(inner.putBack.available()); assert.equal(await inner.putBack.run(api), true); assert.equal(textOf(st.users[5]), 'Demo 6.6'); assert.equal(st.users[5][formAt(30, 42)], 0); await assert.rejects(def.beforeWrite(api, M.storeMessages(mine, 40)), /16 user presets/);
});

test('a store that the unit does not take is told; no answer and old firmware are told', async () => {
  const deaf = { on: false }, u = open({ deaf: (m) => deaf.on && m[0] === 0xbf && m[1] === 112 }), d = await preset.fetch(u.api), mine = M.putText(d, 'Lost'); deaf.on = true; for (const m of preset.slots.store(0, 3, u.g.ctx, mine)) await u.g.client.send(m); assert.equal(await preset.slots.stored(u.api, 0, 3, mine), false);
  const mute = open({ deaf: () => true }); await assert.rejects(preset.fetch(mute.api), /No answer.*Haken Editor/); const old = open({ deaf: (m) => m[1] === 110 }); await assert.rejects(preset.fetch(old.api), /10\.10/);
});

test('live: one point of the matrix, a formula, a preset chosen on the unit, a control moved on the unit', async () => {
  const u = open(), { api, st } = u; api.setData(await preset.fetch(api)); const d = api.data.slice(); d[AT.RSEL] = 2; d[AT.CSEL] = 30; const p = (k) => P.PARAMS.find((x) => x.key === k); writeParam(d, p('val'), 48); for (const m of preset.sendParam(p('val'), 48, d)) await u.g.client.send(m); assert.equal(st.edit[cellAt(2, 30)], 48); writeParam(d, p('mute'), 1); for (const m of preset.sendParam(p('mute'), 1, d)) await u.g.client.send(m); assert.equal(st.edit[cellAt(2, 30)], 48 | 64); assert.equal(inner.unit.has[cellAt(2, 30)], 48 | 64);
  assert.equal(preset.receive(Uint8Array.of(0xb0, 12, 64), d)[AT.HI], 64); assert.equal(preset.receive(Uint8Array.of(0xbf, 56, 0), d), null); st.at = { hi: 127, lo: 0, pc: 7 }; st.edit = st.system[7].slice(); for (const m of [[0xbf, 0, 127], [0xbf, 32, 0], [0xcf, 7]]) u.heard('midi', Uint8Array.from(m)); assert.equal(inner.unit.has, null); await new Promise((r) => setTimeout(r, 800)); assert.equal(textOf(u.g.objectData.preset), 'Maker Demo 8');
  const s = await settings.fetch(api); assert.match(settings.note(), /Slim Continuum 46, firmware 10\.81/); assert.ok(s.length === SIZE); assert.equal(shortText(23, 0), "A'"); assert.equal(shortText(49, 5), '.05'); assert.ok(P.usesOf(simplePreset(), 1).length === 1);
});

test('library messages: sent as real messages, several stores leave what plays', async () => {
  const u = open(), { api, st } = u; await preset.fetch(api); const a = simplePreset({ name: 'One' }), b = simplePreset({ name: 'Two', oscs: [{ wave: 2, octave: 0, level: 1 }] }), msgs = def.tidySend([box(a, 2), box(b, 3)]); assert.ok(msgs.every((m) => m[0] !== 0xf0)); assert.match(def.sendQuestion(msgs).text, /2 user presets/); assert.equal(await def.beforeWrite(api, msgs), true); for (const m of msgs) await u.g.client.send(m); assert.deepEqual(await def.afterSend(api, msgs), { lost: [], unread: [] });
  assert.equal(textOf(st.users[2]), 'One.3'); assert.equal(textOf(st.users[3]), 'Two.4'); assert.equal(textOf(st.edit), 'Demo 1.1'); assert.equal(def.libraryItems([box(a, 2)])[0].name, 'One'); assert.equal(def.sendQuestion(def.tidySend([box(a)])), null);
});

test('translator: exactly back, and a simple sound both ways', () => {
  const d = simplePreset({ name: 'Back' }); d[formAt(7, 42)] = 5; const c = presetPart.toCommon(d); assert.equal(c.name, 'Back'); assert.equal(c.osc[0].wave, 'saw'); assert.equal(c.filter.type, 'lpf'); assert.equal(hex(presetPart.fromCommon(c).data), hex(d));
  const { data, report } = presetPart.fromCommon({ name: 'Other', osc: [{ wave: 'square', coarse: 12 }, { wave: 'saw', coarse: -5, level: 0.5 }], filter: { type: 'bpf', cutoff: 0.5, resonance: 0.6, slope: 24 }, voice: { mode: 'mono' }, effects: { reverb: { type: 'hall', level: 0.5 }, chorus: { type: 'chorus', level: 1 } }, amp: { env: {} } }), back = presetPart.toCommon(data); assert.deepEqual(back.osc.map((o) => o.wave), ['square', 'saw']); assert.equal(back.filter.type, 'bpf'); assert.ok(Math.abs(back.filter.cutoff - 0.5) < 0.02); assert.ok(Math.abs(back.filter.resonance - 0.6) < 0.02); assert.equal(back.effects.reverb.type, 'hall'); assert.equal(back.voice.mode, 'mono'); assert.ok(report.dropped.length >= 2);
});

test('the presets of the maker: each goes through the editor without a change, each choice has a name', { skip: !fs.existsSync(FACTORY) }, () => {
  const files = JSON.parse(fs.readFileSync(FACTORY)), strange = new Map(); for (const [name, msgs] of files) {
    const d = M.fromFile(msgs), strip = (x) => { const o = Uint8Array.from(x); o.fill(0, AT.FSEL); return hex(o); }; assert.equal(strip(M.readAll(M.fileMessages(d))), strip(d), name); assert.equal(strip(settle(M.presetMessages(d))), strip(d), name); assert.equal(strip(unbox(box(d)).data), strip(d), name); presetPart.toCommon(d);
    const check = (p0, x, where) => { const p = p0.dynamic ? { ...p0, ...p0.dynamic(x, {}) } : p0; if (p.hidden) return; const v = readParam(x, p); if (p.options ? !p.options.some(([q]) => Number(q) === v) : v < p.min || v > p.max) strange.set(`${p0.key}=${v}`, (strange.get(`${p0.key}=${v}`) || 0) + 1); void where; };
    for (const p of P.PARAMS) if (p.form === undefined && !p.cell && !p.look) check(p, d, name); for (const f of range(M.FORMULAS, 1)) { if (!M.formUsed(d, f)) continue; d[AT.FSEL] = f; for (const p of P.PARAMS) if (p.form !== undefined) check(p, d, name); }
  }
  assert.ok(files.length > 900); assert.deepEqual([...strange], [['m95=2', 4]]); // (one preset, in four folders: a choice that the maker's description does not have)
});
