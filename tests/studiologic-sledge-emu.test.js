// The Sledge's own OS 2.5.2 in emulators, against the editor: its two sound processors (tools/waldorf/sledge-unit.mjs) keep what the
// editor stores, take its changes and clean data the same way; its front panel (sledge-panel.mjs) shows the editor's texts.
// Needs re/tmp/sledge (not in the repository).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as X from '../js/devices/defs/studiologic-sledge-codec.js';
import * as P from '../js/devices/defs/studiologic-sledge-params.js';
import def from '../js/devices/defs/studiologic-sledge.js';
import { demoSound, simulate } from '../js/devices/defs/studiologic-sledge-sim.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const have = ['../re/tmp/sledge/chunks.json', '../re/tmp/sledge/f.bin', '../re/tmp/sledge/s12flash.bin', '../tools/waldorf/sledge-unit.mjs'].every((f) => existsSync(new URL(f, import.meta.url)));
const opts = { skip: have ? false : 'no re/tmp/sledge' };
const { Unit } = have ? await import('../tools/waldorf/sledge-unit.mjs') : {};
const { Panel } = have ? await import('../tools/waldorf/sledge-panel.mjs') : {};
const obj = (k) => def.objects.find((o) => o.key === k);
const [S, G] = [obj('sound'), obj('global')];
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const [x, y] = [Array.from(a), Array.from(b)]; assert.ok(x.length === y.length && x.every((v, i) => v === y[i]), `${what} got ${x.map((v, i) => (v === y[i] ? '' : `${i}: ${v} not ${y[i]}`)).filter(Boolean).slice(0, 12).join(', ')} (${x.length}, ${y.length})`); };
/** The editor's connection to a unit. */
function connect(u) {
  const log = []; const toasts = [];
  const send = (raw) => {
    assert.equal(def.neverSend(Uint8Array.from(raw)), null);
    log.push(Array.from(raw)); const ask = raw[0] === 0xf0 && raw[4] < 0x10;
    let r = u.midi(Array.from(raw), ask ? 60 : 24); for (let i = 0; ask && !r.some((x) => x[0] === 0xf0) && i < 40; i++) r = u.midi([], 60); // the flash memory may be busy
    if (raw[0] === 0xf0 && raw[4] === 0x10) u.dsp.loops(800); else if (raw[0] === 0xc0) u.dsp.loops(1500);
    return r.map((x) => Uint8Array.from(x));
  };
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = {
    ctx, can: () => true, error: (e) => { throw e; },
    client: { pending: 0, send: async (b) => { send(b); }, sendNow: send, request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, x)); if (!r) throw new Error('timeout'); return { raw: r }; } },
  };
  return { log, toasts, send: (o) => list(o).forEach(send), api: { g, ctx, data: null, send: (o) => list(o).forEach(send), setData: () => {}, toast: (t) => toasts.push(t) } };
}
let seed = 7; const any = (n) => Uint8Array.from({ length: n }, () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 12) & 127; });

test('the unit cleans sounds as the editor does, keeps what it stores, and takes every value', opts, async () => {
  const u = new Unit(); const { api, send } = connect(u);
  assert.equal(X.identity(u.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 60)[0]).version, '2.10');
  same(await S.fetch(api), X.initSound(), 'a new unit'); same(await G.fetch(api), X.initGlobal(), 'its settings');
  for (let i = 0; i < 8; i++) {
    const a = any(X.SOUND); const n = i === 7 ? 103 : 9 + i;
    send(X.frame(0x7f, X.ID.sound, [i, n], a));
    const r = await api.g.client.request(X.M.soundReq(0x7f, [i, n]), { match: () => true }); same(X.parse(r.raw).data, X.cleanSound(a), 'sound');
  }
  const d = demoSound(9); send(S.slots.store(7, 103, api.ctx, d)); assert.equal(await S.slots.stored(api, 7, 103, d), true);
  // the page of a sound in the flash memory gets full after some stores, and the unit then loses what did not change: hence two stores
  const [one, two] = [demoSound(9), demoSound(9)]; let lost = 0;
  for (let k = 0; k < 40; k++) {
    for (const e of [one, two]) [161, 78, 80, 199, 201, 202, 211, 217].forEach((b, j) => { e[b] = (k * 13 + j * 29) % 128; });
    send(S.slots.store(3, 4, api.ctx, one)[0]); if (!(await S.slots.stored(api, 3, 4, one))) lost++;
    send(S.slots.store(3, 5, api.ctx, two)); assert.equal(await S.slots.stored(api, 3, 5, two), true, `store ${k}`);
  }
  assert.ok(lost > 0, 'one store is not enough');
  // every value of a sound, one message each, as the page sends it
  let now = await S.fetch(api);
  let i = 0;
  for (const p of S.params) {
    if (p.hidden) continue;
    const values = p.options ? p.options.map((o) => o[0]) : [p.min, p.max];
    for (const v of [values[0], values[values.length >> 1], values.at(-1)]) { writeParam(now, p, v); send(S.sendParam(p, v, now, api.ctx)); i++; }
    if (p.whole || p.with || p.options) same(await S.fetch(api), now, `${p.key} ${p.label}`);
  }
  same(await S.fetch(api), now, 'changes'); assert.ok(i > 200);
  // each destination writes the slots the editor writes
  for (const [b, dst] of P.LFOS.map((x) => [x, x + 8])) for (let v = 0; v < 10; v++) { const [p, q] = [dst, dst + 1].map((o) => S.params.find((x) => x.offset === o)); writeParam(now, p, v); send(S.sendParam(p, v, now, api.ctx)); writeParam(now, q, 30 + 7 * v); send(S.sendParam(q, 0, now, api.ctx)); same(await S.fetch(api), now, `LFO at ${b}, destination ${v}`); }
  const was = now.slice(); S.nameField.set(now, 'Bright one'); send(S.nameField.send(now, api.ctx, was)); same(await S.fetch(api), now, 'name');
  now = demoSound(6); send(S.sendAll.build(now, api.ctx)); same(await S.fetch(api), now, 'the whole sound');
});

test('a message with something wrong in it changes nothing', opts, async () => {
  const u = new Unit(); const { api, send } = connect(u);
  const id = X.initGlobal(); send(X.M.sound(0x7f, [0, 5], demoSound(1))); const before = [await S.fetch(api), await G.fetch(api), await S.slots.stored(api, 0, 5, demoSound(1))];
  const good = [X.M.sound(0, [X.EDIT, 0], demoSound(7)), X.M.sound(0, [0, 5], demoSound(7)), X.M.param(0, 0, 78, 3), X.M.setting(0, 49, 9)];
  const wrong = good.flatMap((m) => {
    const put = (i, v) => { const x = [...m]; x[i] = v; return x; };
    return [put(1, 0x3f), put(2, 0x13), put(2, 0x14), put(3, 5), put(4, 0x30), ...(m.length > 300 ? [put(m.length - 2, (m.at(-2) + 1) & 127 || 1), put(5, 9), m.slice(0, 200).concat(0xf7)] : [])];
  });
  wrong.push(X.M.param(0, 0, 400, 3), X.M.sound(0, [7, 110], demoSound(7)));
  for (const m of wrong) { assert.equal(u.midi(m, 30).length, 0); u.dsp.loops(300); }
  same(await S.fetch(api), before[0]); same(await G.fetch(api), before[1]); assert.ok(before[2]); assert.equal(await S.slots.stored(api, 0, 5, demoSound(1)), true);
  assert.equal(id.length, X.GLOBAL);
  send(good[2]); assert.equal((await S.fetch(api))[78], 3, 'the right one is taken'); // the device ID of a new unit is 0
});

test('stored sounds open by program change, with the second sound; "Load the second sound"; which one plays', opts, async () => {
  const u = new Unit(); const { api, send, log, toasts } = connect(u); const { x } = u.dsp.cpu;
  const [a, b, d] = [demoSound(0), demoSound(1), demoSound(9)]; assert.equal(d[101], 52);
  send(S.slots.store(0, 0, api.ctx, a)); send(S.slots.store(0, 1, api.ctx, b)); send(S.slots.store(2, 17, api.ctx, d));
  log.length = 0;
  same(await S.slots.fetch(api, 2, 17), d); assert.ok(log.some((m) => m[0] === 0xc0 && m[1] === 17)); assert.ok(!log.some((m) => m[4] === 0x10), 'no dump needed');
  same((await G.fetch(api)).slice(2, 4), [2, 17]); same(await S.fetch(api), d);
  S.target.set(1); try { same(await S.fetch(api), b, 'the second sound'); } finally { S.target.set(0); }
  /** The edit buffers of the voices of a note. */
  const voices = (n) => { u.midi([0x90, n, 100], 6); const o = new Set(); for (let r = 0x6d2; x[r] & 0xffff; r++) { const q = x[(x[r] & 0xffff) + 8]; if (q) o.add(q); } u.midi([0x80, n, 0], 6); u.dsp.loops(1500); return [...o].map((q) => (q === 0x7dc ? 0 : 1)).sort().join(''); };
  assert.equal([40, 52, 53, 80].map(voices).join(), '1,1,0,0', 'up to the split key: the second sound');
  const p = S.params.find((q) => q.key === 'smode'); writeParam(d, p, 2); send(S.sendParam(p, 2, d, api.ctx)); assert.equal(voices(60), '01', 'layer');
  // another second sound: only the button brings it
  const s = S.params.find((q) => q.key === 's106'); writeParam(d, s, 0); send(S.sendParam(s, 0, d, api.ctx)); api.data = d; await S.actions[0].run(api);
  S.target.set(1); try { same(await S.fetch(api), a, 'loaded'); } finally { S.target.set(0); } assert.equal(toasts.length, 0);
});

test('the tempo of a whole sound counts at once', opts, async () => {
  const notes = (tempo) => {
    const u = new Unit(); const { api, send } = connect(u); const { x } = u.dsp.cpu; const d = X.initSound(); d[311] = 1; d[315] = 0; d[314] = 5; d[214] = d[217] = 0; d[326] = tempo;
    send(S.sendAll.build(d, api.ctx)); u.midi([0x90, 60, 100], 6);
    let [n, was] = [0, false]; for (let i = 0; i < 1500; i++) { u.dsp.loops(4); let now = false; for (let r = 0x6d2; x[r] & 0xffff; r++) now ||= !!x[(x[r] & 0xffff) + 8]; if (now && !was) n++; was = now; }
    return n;
  };
  const [slow, fast] = [notes(0), notes(127)]; assert.ok(slow >= 3 && fast > 5 * slow, `${slow} and ${fast} notes`);
});

test('settings: one by one and as a whole; a knob of the panel goes out as its controller', opts, async () => {
  const u = new Unit(); const { api, send } = connect(u); const y = await G.fetch(api); const { x } = u.dsp.cpu;
  for (const p of G.params) { if (p.hidden) continue; const v = p.options ? p.options.at(-1)[0] : p.max; writeParam(y, p, v); send(G.sendParam(p, v, y, api.ctx)); if (p.offset === 37) api.ctx.deviceId = v; same(await G.fetch(api), y, p.label); }
  const z = X.initGlobal(); z[44] = 1; z[49] = 7; z[36] = 3; send(G.sendAll.build(z, api.ctx)); api.ctx.deviceId = 0; same(await G.fetch(api), z, 'whole');
  // the panel's messages come in by the ring at 2B56
  const d = await S.fetch(api);
  for (const [cc, v] of [[69, 33], [17, 5], [98, 0], [81, 90]]) {
    const r = x[0x2b56]; x[r] = 0xb00000 | (cc << 8) | v; x[0x2b56] = (r + 1) & ~0x40; u.sent = []; u.midi([], 30);
    same(u.sent.filter((w) => w !== 0xff), [0xb2, cc, v], 'sent');
    d.set(S.receive([0xb0, cc, v], d, { channel: 0 })); same(await S.fetch(api), d, `controller ${cc}`);
  }
});

// ------------------------------------------------------------------ the front panel
const plain = (t) => t.toLowerCase().replace(/[^a-z0-9.><+/-]/g, '').replace(/^([+-]?)0+(?=\d)/, '$1');
let shown = 0;
/** The first value of a text of the display, which cuts words short. */
function fits(display, text, what) {
  const [a, b] = [plain(display), plain(text)];
  const [m, n] = [Number(a), Number(b.replace(/(st|hz|oct|fixed)/g, ''))];
  assert.ok(a && (b.startsWith(a) || (a && !Number.isNaN(m) && m === n)), `${what}: the unit shows "${display}", the editor "${text}"`); shown++;
}

test('every knob of the panel: its controller and number', opts, () => {
  const seen = new Set();
  for (let c = 0; c < 38; c++) {
    const p = new Panel(); p.turn(c, 0);
    for (let v = 1; v < 127; v++) {
      const { sent, text } = p.turn(c, v); if (sent.length !== 3 || sent[1] === 7) continue; // no such knob; the master volume
      const q = S.params.find((x) => x.offset === P.CONTROLLERS.get(sent[1])); assert.ok(q && !q.hidden, `controller ${sent[1]}`);
      if (!text.trim() || /NEW/.test(text)) continue;
      seen.add(q.key); fits(text.trim().split(/\s+/)[0], formatParam({ ...q, unit: undefined }, sent[2]), `${q.group} ${q.label} ${sent[2]}`);
    }
  }
  assert.ok(seen.size >= 30, `${seen.size} knobs`); assert.ok(shown > 3000);
});

const PAGES = [[2, /MODE (\w+)/], [3, /TEMPO (\d+)/], [4, /DIR\. (UP|DOWN|ALT UP|ALT DOWN)/], [5, /RANGE (\d)/], [6, /CLOCK (.*) LENGTH/], [7, /LENGTH (.*)/], [8, /SORT (.*)/], [14, /CHANNEL (\w+)/], [15, /LOCAL (\w+)/], [16, /VELCURVE (\w+)/], [17, /CLOCK (\w+)/],
  [18, /SEND CTRL ?(ON|OFF)/], [19, /RECEIVE CTRL ?(ON|OFF)/], [22, /MASTERTUNE (\d+)/], [23, /TRANSPOSE (\S+)/], [24, /BEND RANGE (\d+)/], [25, /PEDAL (\w+)/], [28, /PITCH WHEEL ?(ALL|LOW|UPP)/], [29, /HOLD PEDAL ?(ALL|LOW|UPP)/], [30, /SPLIT\/LAYER (\w+)/]];
test('every menu page of the panel: what it sends and shows', opts, () => {
  const draw = (n) => (n <= 8 ? 0x8000703c : n <= 13 ? 0x80006c98 : n <= 20 ? 0x80006f04 : 0x80006d40);
  shown = 0;
  for (const [n, pattern] of PAGES) {
    const p = new Panel(); p.ram[0x845] = n; let last = '';
    for (let i = 0; i < 130; i++) {
      p.ram[0x3c5] = 1; p.take(); p.call(0x80004d94, [0]); p.lcd.fill(32); p.call(draw(n));
      const [m, text] = [p.take(), p.text().replace(/\s+/g, ' ').trim()]; if (text === last) break; last = text;
      const cc = m[0] === 0xb0; const [at, v] = cc ? [P.CONTROLLERS.get(m[1]), m[2]] : [m[6], m[7]]; if (!cc) same(m.slice(0, 6), [0xf0, 0x3e, 0x15, 0x7f, 0x50, 0x60]);
      const q = (cc ? S : G).params.find((x) => x.offset === at); assert.ok(q && !q.hidden, `page ${n}: ${at}`);
      fits(pattern.exec(text)?.[1] ?? '', formatParam({ ...q, unit: undefined }, v), `page ${n}, ${q.label} ${v}, "${text}"`);
    }
  }
  assert.ok(shown > 400, `${shown} values`);
  assert.equal(simulate().state.sounds.length, 1000);
});
