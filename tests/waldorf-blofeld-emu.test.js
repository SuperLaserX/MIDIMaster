// The Blofeld's own OS 1.25, both processors in an emulator (tools/waldorf/blofeld-unit.mjs), against the editor: its display shows the
// texts the editor has for every value, it keeps what the editor stores, takes its changes, and cleans data the same way.
// Needs re/waldorf/blofeld (not in the repository).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as X from '../js/devices/defs/waldorf-blofeld-codec.js';
import * as P from '../js/devices/defs/waldorf-blofeld-params.js';
import def from '../js/devices/defs/waldorf-blofeld.js';
import { demoSound, simulate } from '../js/devices/defs/waldorf-blofeld-sim.js';
import { formatParam, writeParam, readParam } from '../js/core/model/memmap.js';
import { fitTable, wavetableHook } from '../js/core/wavetable/hook.js';
import { createTable } from '../js/core/wavetable/table.js';

const have = existsSync(new URL('../re/waldorf/blofeld/chunks.json', import.meta.url)) && existsSync(new URL('../tools/waldorf/blofeld-unit.mjs', import.meta.url));
const opts = { skip: have ? false : 'no re/waldorf/blofeld' };
const { Unit } = have ? await import('../tools/waldorf/blofeld-unit.mjs') : {};
const { Panel } = have ? await import('../tools/waldorf/blofeld-board.mjs') : {};
const obj = (k) => def.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const [x, y] = [Array.from(a), Array.from(b)]; assert.ok(x.length === y.length && x.every((v, i) => v === y[i]), `${what} got ${x.map((v, i) => (v === y[i] ? '' : `${i}: ${v} not ${y[i]}`)).filter(Boolean).slice(0, 12).join(', ')} (${x.length}, ${y.length})`); };
const settle = (u, loops = 400) => u.dsp.loops(loops);
/** The editor's connection to a unit. */
function connect(u) {
  const log = []; const toasts = [];
  const send = (raw) => { log.push(Array.from(raw)); const r = u.midi(Array.from(raw)); if (raw[0] === 0xf0 && (raw[4] & 0xf0) === 0x10) settle(u); else if (raw[0] === 0xc0) settle(u, 200); return r.map((x) => Uint8Array.from(x)); };
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = {
    ctx, can: () => true, error: (e) => { throw e; },
    client: { pending: 0, send: async (b) => { send(b); }, sendNow: send, request: async (bytes, { match }) => { const all = send(bytes); const r = all.find((x) => match(null, x)); if (!r) throw new Error('timeout'); return { raw: r }; } },
  };
  return { log, toasts, send: (o) => list(o).forEach(send), api: { g, ctx, send: (o) => list(o).forEach(send), setData: () => {}, toast: (t) => toasts.push(t) } };
}

// the display's texts: spaces at the end are filling, its own signs are pictures
const shown = (t) => t.replace(/\s+$/, '').replace(/^\{[0-9a-f]+\} (?=[a-z])/, '').replace(/\{7f\}/g, '°').replace(/^\? /, '').replace(/ \([0-9A-F]+h\)$/, '');
/** What the panel calls a parameter and shows for a value, beside the editor's. */
const PACKED = { uni: 407, alloc: 408, s196: 409, s208: 410, s220: 411, s232: 412, t196: 413, t208: 414, t220: 415, t232: 416 };
const STEP = { step: 417, acc: 433, gli: 449, tim: 465, len: 481 };
function soundIndex(p) {
  const k = p.key.replace(/^s(?=uni|alloc|t\d)/, '');
  if (PACKED[k]) return PACKED[k];
  const m = /^(step|acc|gli|tim|len)(\d+)$/.exec(k);
  return m ? STEP[m[1]] + Number(m[2]) - 1 : p.offset;
}
const PART_FLAGS = ['p1', 'p2', 'p4', 'st', 'r1', 'r2', 'r4', 'r8', 'r16', 'r32', 'o1', 'o2', 'o4', 't1', 't2', 't4', 't8', 't16', 't32'];
let compared = 0;
function compare(panel, p, index, space, d, label) {
  const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
  const range = panel.range(index, space);
  const values = q.options ? q.options.map((o) => o[0]) : Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i);
  same([Math.min(...values), Math.max(...values)], range, `range of ${p.key} ${p.label}`);
  for (const v of values) {
    const [want, got] = [shown(panel.value(index, v, { space })), formatParam({ ...q, unit: undefined }, v)];
    const cc = q.control === 'cc' ? got.replace(/ .*/, '') === want.replace(/ .*/, '') : got === want;
    assert.ok(cc, `${p.key} ${p.group} ${p.label} ${v}: editor "${got}", unit "${want}"`);
    compared++;
  }
  assert.equal(label, panel.label(index, space).trim(), `name of ${p.key}`);
}

test('the panel shows the editor\'s texts for every value of a sound', opts, () => {
  const panel = new Panel(); const d = panel.state.sound[0]; const base = X.initSound();
  base.forEach((v, i) => { d[i] = v; });
  // the names of shapes come from the unit's data memory: not in the update
  const SHAPE = [8, 24, 40, 15, 31];
  for (const p of obj('sound').params) {
    if (p.hidden || SHAPE.includes(p.offset) || /^Value /.test(p.label)) continue;
    if (p.offset === 95) d[95] = 64;
    compare(panel, p, soundIndex(p), 0, base, p.label.replace(/ \d+$/, (x) => (/^(Decay|Sustain) 2$/.test(p.label) ? x : '')).replace(/^(Osc \d|RingMod|Noise) /, (x) => (/Level|Balance|Colour/.test(p.label) ? '' : x)));
  }
  // a clocked LFO, and the effects' values by type
  const speed = obj('sound').params.find((p) => p.offset === 161); base[164] = d[164] = 1;
  for (let v = 0; v < 128; v++) assert.equal(formatParam({ ...speed, ...speed.dynamic(base) }, v), shown(panel.value(161, v)));
  for (const [b, types] of [[128, 6], [144, 9]]) for (let t = 0; t < types; t++) {
    base[b] = d[b] = t; panel.fxTypes();
    const rows = []; // the unit's rows in their order
    for (let k = 0; k < 14; k++) { const name = panel.label(b + 2 + k).trim(); if (name) rows.push([name, panel.range(b + 2 + k), k]); }
    same(rows.map((r) => r[0]), P.EFFECTS[t][1].map((x) => x[1]), `effect ${t}`);
    P.EFFECTS[t][1].forEach(([, name, spec], i) => {
      const [, range, k] = rows[i];
      const values = spec.options ? spec.options.map((o) => o[0]) : [0, 1, 63, 64, 65, 126, 127];
      same([Math.min(...values), Math.max(...values)], range, name);
      for (const v of values) { assert.equal(formatParam(spec, v), shown(panel.value(b + 2 + k, v)), `${name} ${v}`); compared++; }
    });
  }
  assert.ok(compared > 15000, `${compared} values`);
});

test('the panel shows the editor\'s texts for a multi and the settings', opts, () => {
  const panel = new Panel(); const m = X.initMulti();
  compared = 0;
  for (const p of obj('multi').params) {
    if (p.hidden || p.picks) continue;
    const part = /^i(\d+)_(.*)$/.exec(p.key);
    if (part && Number(part[1])) continue; // the sixteen parts are alike
    if (!part) { compare(panel, p, p.offset, 1, m, p.label); continue; }
    const flag = PART_FLAGS.indexOf(part[2]);
    compare(panel, p, flag >= 0 ? 497 + flag : 383 + p.offset - X.partAt(0), 0, m, p.label);
  }
  for (const p of obj('global').params) if (!p.hidden && !p.picks && p.offset !== X.AT.multi) compare(panel, p, p.offset, 2, X.initGlobal(), p.label);
  // the lists of sounds and multis: bank letter, number from 1
  for (const [i, s] of [[383, 0], [2, 2]]) for (let b = 0; b < 8; b++) assert.equal(shown(panel.value(i, b, { space: s })), X.bankLetter(b));
  for (const [i, s] of [[384, 0], [3, 2], [34, 2]]) assert.equal(Number(panel.value(i, 41, { space: s })), 42);
  assert.ok(compared > 1200, `${compared} values`);
});

test('the unit cleans data as the editor does, and keeps what the editor stores', opts, async () => {
  const u = new Unit(); const { api, send } = connect(u); const [s, m, g] = ['sound', 'multi', 'global'].map(obj);
  assert.ok(def.identity(u.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]));
  same(await g.fetch(api), X.initGlobal(), 'settings of a new unit');
  let seed = 7; const any = (n) => Uint8Array.from({ length: n }, () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 12) & 127; });
  for (let i = 0; i < 6; i++) {
    const [a, b] = [any(X.SOUND), any(X.MULTI)];
    send(X.frame(0x7f, X.ID.sound, [i, 9 + i], a)); send(X.frame(0x7f, X.ID.multi, [0, 20 + i], b));
    const read = async (req) => { const r = await api.g.client.request(req, { match: () => true }); return X.parse(r.raw).data; };
    same(await read(X.M.soundReq(0x7f, [i, 9 + i])), X.cleanSound(a), 'sound'); same(await read(X.M.multiReq(0x7f, 20 + i)), X.cleanMulti(b), 'multi');
  }
  const [d, y] = [demoSound(5), simulate().state.multis[4]];
  send(s.slots.store(7, 127, api.ctx, d)); assert.equal(await s.slots.stored(api, 7, 127, d), true);
  send(m.slots.store(0, 127, api.ctx, y)); assert.equal(await m.slots.stored(api, 0, 127, y), true);
  // every value of a sound, one message each
  const target = X.cleanSound(any(X.SOUND)); for (const b of [1, 17, 33]) target[b] = 28; /* whole octaves only */ let now = await s.fetch(api);
  let i = 0;
  for (let p = 0; p < X.SOUND; p++) if (target[p] !== now[p]) { now[p] = target[p]; send(X.M.param(0x7f, 0, p, target[p])); i++; }
  now = await s.fetch(api); same(now, target, 'changes'); assert.ok(i > 200);
  const x = now.slice(); x[154] = 99; send(X.M.param(0x7f, 0, 154, 99)); const type = s.params.find((p) => p.key === 's144'); writeParam(x, type, 7); send(s.sendParam(type, 0, x, api.ctx)); assert.equal(x[154], 0); same(await s.fetch(api), x, 'an effect with its values'); assert.equal(readParam(x, type), x[144]);
  // settings
  const z = await g.fetch(api); z[37] = 5; z[40] = 70; z[50] = 6; send(g.sendAll.build(z, api.ctx)); same(await g.fetch(api), z, 'settings');
});

test('Sound mode: a stored sound opens by program change; a multi is not taken, and the editor says so', opts, async () => {
  const u = new Unit(); const { api, log, toasts, send } = connect(u); const [s, m] = ['sound', 'multi'].map(obj);
  const [a, y] = [demoSound(2), simulate().state.multis[1]];
  send(s.slots.store(3, 17, api.ctx, a)); send(m.slots.store(0, 6, api.ctx, y));
  log.length = 0;
  same(await s.slots.fetch(api, 3, 17), a); assert.ok(log.some((b) => b[0] === 0xc0 && b[1] === 17)); assert.ok(!log.some((b) => b[4] === 0x10), 'no dump needed');
  same(await s.fetch(api), a); same((await obj('global').fetch(api)).slice(2, 4), [3, 17]);
  same(await m.slots.fetch(api, 0, 6), y); assert.match(toasts[0] ?? '', /Sound mode/);
});

test('Multi Mode: stored multis open and play, changes are taken, every part has its sound; names stay whole', opts, async () => {
  const u = new Unit(); const { api, toasts, send } = connect(u); const [s, m] = ['sound', 'multi'].map(obj);
  const y = simulate().state.multis[2]; const sounds = [[0, 2], [1, 7], [2, 12], [0, 17]]; // of its first parts
  for (const [i, [b, n]] of sounds.entries()) send(s.slots.store(b, n, api.ctx, demoSound(30 + i)));
  send(m.slots.store(0, 2, api.ctx, y));
  u.dsp.send([0xf5, 0x60, 1, 1, 0xf7]); settle(u, 300); // the panel's Multi Mode
  same(await m.slots.fetch(api, 0, 2), y); assert.equal(toasts.length, 0); settle(u);
  try {
    for (const [i, [b, n]] of sounds.entries()) { s.target.set(i); assert.equal(y[X.partAt(i)], b); assert.equal(y[X.partAt(i) + 1], n); same(await s.fetch(api), demoSound(30 + i), `part ${i + 1}`); }
    // another sound for part 2, by the Multi page; then one opened on the Sound page
    const p = m.params.find((q) => q.key === 'i1_0'); writeParam(y, p, 2); send(m.sendParam(p, 2, y, api.ctx)); settle(u);
    s.target.set(1); same(await s.fetch(api), demoSound(30)); same(await s.slots.fetch(api, 2, 12), demoSound(32)); same(await s.fetch(api), demoSound(32));
  } finally { s.target.set(0); }
  send(m.slots.store(0, 9, api.ctx, y)); assert.equal(await m.slots.stored(api, 0, 9, y), true); assert.match(m.name(await m.slots.fetch(api, 0, 9)), /^Demo multi 3$/);
});

test('settings under "At power on" count after a restart', opts, async () => {
  const u = new Unit(); const { api, send } = connect(u); const [s, g] = ['sound', 'global'].map(obj);
  send(s.slots.store(1, 3, api.ctx, demoSound(8)));
  const z = await g.fetch(api); z[2] = 1; z[3] = 3; send(g.sendAll.build(z, api.ctx)); settle(u, 9000); // the unit writes them a while after the last change
  const old = connect(new Unit({ flash: u.dsp.flash })); same(await g.fetch(old.api), z); same(await s.fetch(old.api), demoSound(8));
  z[1] = 1; z[34] = 4; send(g.sendAll.build(z, api.ctx)); settle(u, 9000); // the unit writes them a while after the last change
  const v = new Unit({ flash: u.dsp.flash }); same((await g.fetch(connect(v).api)).slice(1, 2), [1]);
  const y = simulate().state.multis[5]; const now = connect(v); now.send(obj('multi').slots.store(0, 5, now.api.ctx, y)); now.api.toast = (t) => assert.fail(t); same(await obj('multi').slots.fetch(now.api, 0, 5), y);
});

test('a wavetable: 64 waves taken and named', opts, async () => {
  const u = new Unit(); const hook = wavetableHook(def);
  const make = () => ({ ...createTable({ name: 'MY TABLE 7', frameLength: 128, frames: 64 }), frames: Array.from({ length: 64 }, (_, n) => Float32Array.from({ length: 128 }, (_x, i) => 0.9 * Math.sin((2 * Math.PI * i * (1 + (n % 4))) / 128))) });
  const waves = hook.toDevice(fitTable(make(), hook).table, { slot: 7 }); assert.equal(waves.length, 64);
  const block = u.dsp.block.bind(u.dsp); u.dsp.block = (n) => block(n, 4e6); // a page of the flash first
  for (const w of waves) u.midi(Array.from(w), 3);
  settle(u, 3000); u.dsp.send([0xf5, 0, 8, P.USER_SHAPE + 7, 0xf7]); settle(u, 300);
  assert.equal(u.panel.value(8, P.USER_SHAPE + 7).trim(), 'MY TABLE 7');
});

test('two faults of the Studiologic Sledge, whose OS is related, are not in OS 1.25: stores into a full flash page, the tempo of a whole sound', opts, async () => {
  const u = new Unit(); const { api, send } = connect(u); const S = obj('sound'); const d = demoSound(9); let erased = 0;
  const { dsp } = u; const strobe = dsp.strobe.bind(dsp); dsp.strobe = (a, b) => { const e = dsp.y5 === 0xd0 && !(a & 0x200) && (b & 0x200) && (b & 0x400); strobe(a, b); if (e && dsp.erased === 0x580) erased++; };
  for (let k = 0; k < 60; k++) { // each store adds its changes to the page of the sound; a full page is written anew
    [161, 78, 80, 199, 201, 202, 211, 217].forEach((b, j) => { d[b] = (k * 13 + j * 29) % 128; });
    send(S.slots.store(3, 4, api.ctx, d)); settle(u, 400); assert.equal(await S.slots.stored(api, 3, 4, d), true, `store ${k}`);
  }
  assert.ok(erased >= 2, `${erased} full pages`);
  const notes = (tempo) => {
    const v = new Unit(); const { x } = v.dsp.cpu; const s = X.initSound(); s[311] = 1; s[315] = 0; s[314] = 5; s[214] = s[217] = 0; s[326] = tempo;
    list(S.sendAll.build(s, api.ctx)).forEach((m) => v.midi(m)); settle(v); v.midi([0x90, 60, 100], 6);
    let [n, was] = [0, false]; for (let i = 0; i < 1500; i++) { settle(v, 4); let now = false; for (let r = 0x6d2; x[r] & 0xffff; r++) now ||= !!x[(x[r] & 0xffff) + 8]; if (now && !was) n++; was = now; }
    return n;
  };
  const [slow, fast] = [notes(0), notes(127)]; assert.ok(slow >= 3 && fast > 5 * slow, `${slow} and ${fast} notes`);
});
