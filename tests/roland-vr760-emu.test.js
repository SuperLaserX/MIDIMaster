// The Roland VR-760 editor against the unit's own OS: the whole OS runs in tools/roland/ckp (board.mjs), messages go in and out by MIDI,
// and its display and buttons work (panel.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, intToAddr } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-vr760.js';
import { headerCheck } from './helpers/roland-header-check.js';
import { MFX } from '../js/devices/defs/roland-ckp-fw.js';

const tool = await import('../tools/roland/ckp/panel.mjs').catch(() => null), board = await import('../tools/roland/ckp/board.mjs').catch(() => null);
const opts = { skip: tool && board?.haveImage('VR-760') ? false : 'needs the OS image under re/roland/pianos/img' };
const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, B = T.BUILT, R = def.objects[0], S = def.objects.find((o) => o.key === 'system'), QUIET = 1.2e6;
let unit = null;
const boot = () => (unit ??= tool.panel('VR-760'));
const readAll = (u, kind, at = null) => { const d = new Uint8Array(B[kind].size); for (const p of B[kind].parts) { const r = u.read(intToAddr(at === null ? p.address : p.address - B.registration.parts[0].address + T.user(at)), p.size, QUIET); assert.equal(r.length, p.size, `${kind} ${p.row}`); d.set(r, p.offset); } return d; };
const sendAll = (u, kind, d, at = null) => { for (const m of T.write(kind, d, 0x10, at)) u.send(Array.from(m), QUIET); };
const send = (u, m) => (Array.isArray(m[0]) || ArrayBuffer.isView(m[0]) ? m : [m]).forEach((x) => u.send(Array.from(x), 3e5));

test('the unit answers the identity request and every request of the editor, with the sizes the pages use', opts, () => {
  const { u } = boot();
  assert.ok(u.send([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).some((m) => def.identity(Uint8Array.from(m))));
  for (const [r, kind] of [['Registration that plays', 'registration'], ['System', 'system']]) {
    const got = def.requests.find((x) => x.label === r).bytes(ctx).flatMap((m) => u.send(Array.from(m))).filter((m) => def.recognise(Uint8Array.from(m)));
    assert.deepEqual(got.map((m) => parseDt1(Uint8Array.from(m), T.MODEL).data.length), B[kind].parts.map((p) => p.size));
  }
});

test('the lowest and the highest value of every setting is kept as sent; a value that does not fit its bits becomes the first value of the table', opts, () => {
  const { u } = boot();
  for (const kind of ['registration', 'system']) {
    const o = kind === 'system' ? S : R, before = readAll(u, kind);
    for (const end of ['min', 'max']) {
      const d = o.init();
      for (const p of o.params) if (!p.get && !p.hidden && p.fxParam === undefined && p.label !== 'Control knob changes' && !(p.label === 'Type' && p.section === 'effect')) writeParam(d, p, p[end]);
      sendAll(u, kind, d); assert.deepEqual([...readAll(u, kind)], [...T.safe(kind, d)], `${kind} ${end}`);
    }
    sendAll(u, kind, before); assert.deepEqual([...readAll(u, kind)], [...before], kind);
  }
  const click = R.params.find((p) => p.label === 'Key on click'), split = R.params.find((p) => p.label === 'Split point');
  u.set(intToAddr(click.address), [100]); assert.equal(u.read(intToAddr(click.address), 1)[0], click.default);
  u.set(intToAddr(split.address), [127]); assert.equal(u.read(intToAddr(split.address), 1)[0], 127, 'a wrong value that fits is kept: safe() stops it'); u.set(intToAddr(split.address), [60]);
});

test('effects: first and highest values are kept as sent, and the first values are those of the unit\'s own [INC] button', opts, () => {
  const p = boot(), { u } = p, type = R.params.find((x) => x.label === 'Type' && x.section === 'effect'), at = [0x10, 0, 6, 0x14], s = T.synth + 0x14, ps = R.params.filter((x) => x.fxParam !== undefined);
  p.b.run(3e7); u.send(Array.from(type.send(0, ctx, R.init())));
  const start = p.save();
  p.both([6, 1], [5, 2]); for (let i = 0; i < 9; i++) p.press(4, 3);
  assert.equal(p.page()[0], 'Synth MFX Type');
  for (let t = 1; t < MFX.length; t++) {
    p.press(4, 5);
    const back = p.save(), own = u.read(at, 135, 6e5), ours = parseDt1(type.send(t, ctx, R.init()), T.MODEL).data; // (its note about the request holds the buttons up: go back to before it)
    back();
    assert.equal(own[0], t); assert.equal(own.length, ours.length); assert.deepEqual(own.slice(3, 7), [0, 0, 0, 0]);
    for (const [k] of MFX[t][2]) assert.deepEqual([...own.slice(7 + 4 * k, 11 + 4 * k)], [...ours.slice(7 + 4 * k, 11 + 4 * k)], `type ${t} parameter ${k}`);
  }
  start();
  for (let t = 0; t < MFX.length; t++) {
    const d = R.init(); writeParam(d, type, t); type.after(d, t);
    for (const x of ps) { const q = x.dynamic(d); if (!q.hidden) writeParam(d, x, q.max); }
    d[s + 3] = MFX[t][1].split('|').length - 1;
    u.send(Array.from(T.write('registration', d, 0x10)[3]), 6e5);
    assert.deepEqual(u.read(at, 135, 6e5), [...d.slice(s, s + 135)], `type ${t} highest`);
  }
});

test('every value text of the effects is the one on the display of the unit', opts, () => {
  const shown = JSON.parse(readFileSync(new URL('../tools/roland/ckp/vr760-mfx.json', import.meta.url))), type = R.params.find((x) => x.label === 'Type' && x.section === 'effect'), ps = R.params.filter((x) => x.fxParam !== undefined);
  const plain = (s) => String(s).toUpperCase().replace(/ ?(HZ|MS|DB|°|%|CENTS|SEMITONES)$/, '').replace(/[ +]/g, '').replace(/([ABLR])0+(\d)/g, '$1$2').replace(/^0+(\d+R)$/, '$1').replace(/:0(\d)/, ':$1');
  let n = 0;
  for (const t of shown) {
    const d = R.init(); writeParam(d, type, t.t); type.after(d, t.t);
    for (const p of t.params) {
      const q = ps[p.k].dynamic(d), own = (v) => (q.options ? q.options.find(([x]) => x === v)[1] : q.format ? q.format(v) : v);
      assert.deepEqual([q.min, q.max], [p.min, p.max], `${t.t} ${p.label}`);
      const texts = Array.isArray(p.texts) ? p.texts : Object.values(p.texts);
      const notes = texts.some((s) => /[^ -~]/.test(s)) ? 10 : 0; // the last ten are notes, drawn with signs of its own
      texts.forEach((s, i) => { if (i >= texts.length - notes) return; n++; assert.equal(plain(own(p.min + i)), plain(s).replace(/^A0?(\d+):0?(\d+)B$/, 'A$1:$2B').replace(/^D0?(\d+):0?(\d+)W$/, 'D$1:$2W'), `${t.t} ${p.label} ${p.min + i}: ${s}`); });
    }
  }
  assert.ok(n > 15000, n);
});

test('registrations are stored at their address, loaded by their number and kept after [WRITE] and [ENTER]', opts, () => {
  const p = boot(), { u } = p, start = p.save(), d = R.init();
  p.b.run(3e7);
  R.nameField.set(d, 'Tested'); writeParam(d, R.params.find((x) => x.key === 'o_3'), 5); writeParam(d, R.params.find((x) => x.label === 'Tempo'), 201);
  sendAll(u, 'registration', d, 12); assert.deepEqual([...readAll(u, 'registration', 12)], [...d]);
  for (const m of R.slots.recall(1, 4, { ...ctx, loaded: new Set(['system']), data: { system: readAll(u, 'system') } })) u.send(m, 3e6);
  assert.deepEqual([...readAll(u, 'registration')], [...d]); assert.equal(R.name(readAll(u, 'registration')), 'Tested');
  p.b.run(4e7); // the button of the unit chooses the number that [WRITE] offers
  p.press(5, 4); p.b.run(1e7); const fifth = readAll(u, 'registration'); p.b.run(4e7); p.press(6, 0); assert.match(p.lines()[0], /Write Regist 24/); p.press(6, 7); p.b.run(1.5e8);
  const again = tool.panel('VR-760', { flash: p.b.fl.slice() });
  assert.deepEqual([...readAll(again.u, 'registration', 12)], [...d], 'after a power cycle'); assert.deepEqual([...readAll(again.u, 'registration', 11)], [...fifth], 'the one that plays is written over itself');
  start();
});

test('a whole message with a wrong header or sum changes nothing and gets no answer', opts, async () => { const { u } = boot(); await headerCheck({ model: T.MODEL, obj: R, ctx, send: (m) => u.send(Array.from(m), QUIET) }); });
