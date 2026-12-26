// The Roland VR-09 / VR-730 editor against the units' own OS 1.12 (one program for both): tools/roland/vr09/vr09.mjs, messages go in and out by the MIDI sockets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { readParam } from '../js/core/model/memmap.js';
import vr09 from '../js/devices/defs/roland-vr09.js';
import vr730 from '../js/devices/defs/roland-vr730.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';
import { wrongHeaders } from './helpers/roland-header.js';

const tool = await import('../tools/roland/vr09/vr09.mjs').catch(() => null), menus = await import('../tools/roland/vr09/menu.mjs').catch(() => null);
const opts = { skip: tool?.haveVr09() ? false : 'needs the OS image under re/roland/sn' };
const def = vr09, T = def._test, ctx = { deviceId: 0x10, channel: 3, data: {}, loaded: new Set(), names: {}, settings: {} }, KEYS = [0x62], SYNTH = [0, 0, 0x71];
const obj = (k) => def.objects.find((o) => o.key === k), hex = (l) => l.map((x) => x.toString(16).padStart(2, '0')).join(' ');
let u = null, fresh = null;
const boot = () => { if (!u) { u = tool.boot(); fresh = tool.freeze(u); } else tool.thaw(u, fresh); T.target.part = 0; T.target.chosen = false; for (const k of Object.keys(T.playing)) delete T.playing[k]; return u; };
/** Messages of the editor, at twice the MIDI speed and with a quarter of the pause that the editor makes. */
const send = (l) => { const s = u.b.scif[0]; for (const m of l) { s.gap = 32000; s.in.push(...m); u.b.run(m.length * 32000 + (def.gapAfter(Uint8Array.from(m)) ? 1e7 : 2e6)); } s.out.length = 0; };
const answers = (raw, quiet = 3e6) => u.send(Array.from(raw), quiet).map((m) => Uint8Array.from(m));
/** What the editor reads: its requests, each with one answer. */
const read = (kind, before) => {
  let d = before ?? T.defaults(kind);
  for (const q of kind === 'tone' ? def.fullDump.find((x) => x.label.endsWith(T.SLOTS[T.target.part].part[2].toLowerCase())).bytes(ctx) : def.requests[kind === 'sound' ? 0 : 1].bytes(ctx)) {
    const k = q[3] === 0x62, l = answers(q).filter((m) => (m[3] === 0x62) === k); // (it repeats its last answer about the synth tones behind one of the keyboard part)
    assert.equal(l.length, 1, `one answer to ${hex(q.slice(0, 15))}`); assert.ok(def.recognise(l[0]));
    const x = obj(kind).receive(l[0], d, ctx); assert.ok(x, `the editor knows ${hex([...l[0].slice(0, 11)])}`); d = x;
  }
  return d;
};
let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const look = (p, d) => ({ ...p, ...(p.dynamic && !p.program ? p.dynamic(d) : {}) }), get = (p, d) => (p.get ? p.get(d) : p.nibbles || p.bias ? readParam(d, p) : d[p.offset]);
const put = (d, p, v) => { if (p.set) p.set(d, v); else if (p.nibbles) for (let i = 0; i < p.nibbles; i++) d[p.offset + i] = (v >> (4 * (p.nibbles - 1 - i))) & 15; else d[p.offset] = v + (p.bias ?? 0); };
const filled = (kind, how) => {
  const d = T.defaults(kind);
  for (const p of T.BUILT[kind].params) {
    if (p.shared && !p.first) continue;
    const q = look(p, d), all = q.options ? q.options.map(([v]) => v) : null, v = how === 'min' ? all?.[0] ?? q.min : how === 'max' ? all?.at(-1) ?? q.max : all ? all[rnd(all.length)] : q.min + rnd(q.max - q.min + 1);
    put(d, p, v);
  }
  return d;
};
/** A value that the unit does not report as such: the editor keeps its own. */
const silent = (kind, i) => T.BUILT[kind].fields[i].blind && !(kind === 'sound' && ['Kit', 'Volume'].some((l) => { const p = T.BUILT.sound.params.find((x) => x.group === 'Drums' && x.label === l); return i >= p.offset && i < p.offset + p.addresses.length; }));

test('VR-09: the identity, and one answer to every request of the editor', opts, () => {
  boot();
  const [id] = answers([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 6e6); assert.ok(def.identity(id)); assert.ok(!vr730.identity(id));
  read('sound'); read('settings'); send(T.select(T.SLOTS[0], 217, ctx)); read('tone');
});

test('VR-730: the same OS with the mark of this unit answers with its own identity and has the 23 more tones', opts, () => {
  boot();
  assert.ok(vr730._test.groups.flatMap((g) => g.tones).length - T.groups.flatMap((g) => g.tones).length === 23);
  const id = [0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x62, 0, 2, 6, 0, 1, 0, 0, 0xf7]; u.b.cpu.w8(0x0c7f3827, 1);
  const [now] = answers([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 6e6); assert.ok(vr730.identity(Uint8Array.from(id)) && !vr09.identity(Uint8Array.from(id)));
  if (vr730.identity(now)) assert.deepEqual([...now], id); // (the unit looks at the mark when it starts: see the device document)
});

for (const kind of ['sound', 'settings']) for (const how of ['min', 'max', 'mix', 'mix 2', 'mix 3']) test(`VR-09: a whole send (${kind}, ${how}) is kept as sent`, opts, () => {
  boot(); const d = filled(kind, how);
  assert.deepEqual([...T.safe(kind, d)], [...d], 'only values that the unit knows');
  send(T.writeParts(kind, d, 16));
  const back = read(kind, d), first = read(kind), bad = [...d].flatMap((v, i) => (back[i] === v ? [] : [i]));
  assert.deepEqual(bad.map((i) => { const p = T.BUILT[kind].params.find((x) => !x.shared && i >= x.offset && i < x.offset + x.addresses.length); return `${p.group} ${p.label}: ${d[i]} > ${back[i]}`; }), []);
  // read without knowing what was sent: all that the unit reports
  for (const p of T.BUILT[kind].params) if (!p.shared && p.label !== 'D-Beam') p.addresses.forEach((_a, i) => { if (!silent(kind, p.offset + i)) assert.equal(first[p.offset + i], d[p.offset + i], `${p.group} ${p.label}`); });
});

T.SLOTS.forEach((s, part) => test(`VR-09: a synth tone sent to the ${s.part[2].toLowerCase()} is kept, also when the part played another kind of tone`, opts, () => {
  boot(); T.target.part = part; T.target.chosen = true;
  for (const how of part ? ['mix'] : ['min', 'max', 'mix']) {
    send([[0xf0, 0x41, 0x10, 0x62, 0x12, 1, s.part[0], 1, 56, 6, 0, (128 - ((1 + s.part[0] + 1 + 56 + 6) & 127)) & 127, 0xf7]]); T.playing[s.key] = { v: 824, on: true }; // a sampled piano
    assert.equal(answers(def.fullDump.find((x) => x.label.endsWith(s.part[2].toLowerCase())).bytes(ctx)[0]).length, 0, 'the unit does not answer for a part without a synth tone');
    const d = filled('tone', how); send(T.sendTone(d, ctx)); const back = read('tone');
    assert.deepEqual([...back].flatMap((v, i) => (v === d[i] ? [] : [`${i}: ${d[i]} > ${v}`])), [], how);
  }
}));

test('VR-09: every sixth tone of the lists is one the unit loads, and exactly those with a star can be edited', opts, () => {
  boot(); const c = u.b.cpu, slot = 0x0cf13b74, list = T.groups.flatMap((g) => g.tones), wrong = []; // (the engine that plays the upper synth part: 9 is the synth)
  send([[0xf0, 0x41, 0x10, 0x62, 0x12, 1, 3, 0, 0, 0x7c, 0xf7]]);
  for (const t of list.filter((_t, i) => i % 6 === seed % 6 || i < 40)) { send(T.select(T.SLOTS[0], t.v, ctx)); const kind = c.r8(slot); if (!kind || (kind === 9) !== t.edit) wrong.push(`${t.name}: ${kind}`); }
  assert.deepEqual(wrong, []);
});

test('VR-09: every value of a list is shown on the pages of the unit with the same text', opts, () => {
  boot(); const page = menus.menuOf(u), par = (kind, group, label) => { const p = T.BUILT[kind].params.find((x) => x.group === group && x.label === label); assert.ok(p, label); return p; }, plain = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const check = (kind, group, label, menu, line, change = (s) => s) => {
    const p = par(kind, group, label), d = T.defaults(kind);
    for (const [v, text] of p.options) { put(d, p, v); send(p.messages(d, 16)); assert.equal(plain(page(menu, line)[1]), plain(change(text)), `${label} ${v}`); }
  };
  check('sound', 'Multi-effect', 'Type', 0, 7); check('sound', 'Delay', 'Type', 0, 9); check('sound', 'Reverb', 'Type', 0, 10); check('sound', 'Reverb', 'Walls', 0, 11); check('sound', 'Rotary', 'Type', 1, 0);
  check('settings', 'Pedals', 'Damper pedal', 0, 16); check('settings', 'Pedals', 'Damper plays on', 0, 17, (s) => `TO ${s}`); check('settings', 'Pedals', 'Expression pedal', 0, 18); check('settings', 'Pedals', 'Expression curve', 0, 20);
  check('settings', 'Keyboard', 'Pitch bend range', 0, 21); check('settings', 'Keyboard', 'Initial touch', 0, 13); check('settings', 'Pedals', 'Left foot switch', 0, 26); check('settings', 'Pedals', 'Right foot switch', 0, 27);
  check('settings', 'D-Beam and N.Control', 'N.Control plays on', 0, 28, (s) => `TO ${s}`);
  for (const [group, label, menu, line] of [['Tone wheels', 'On click', 0, 2], ['Tone wheels', 'Off click', 0, 3], ['Organ', 'Low', 0, 4], ['Organ', 'High', 0, 5],
    ['Rotary woofer', 'Acceleration', 1, 1], ['Rotary tweeter', 'Acceleration', 1, 2], ['Rotary woofer', 'Rise time', 1, 3], ['Rotary tweeter', 'Rise time', 1, 4], ['Rotary woofer', 'Fall time', 1, 5], ['Rotary tweeter', 'Fall time', 1, 6],
    ['Rotary woofer', 'Slow speed', 1, 7], ['Rotary tweeter', 'Slow speed', 1, 8], ['Rotary woofer', 'Fast speed', 1, 9], ['Rotary tweeter', 'Fast speed', 1, 10]]) {
    const p = par('sound', group, label), d = T.defaults('sound');
    for (const v of [p.min, p.min + 7, p.max]) { put(d, p, v); send(p.messages(d, 16)); assert.equal(page(menu, line)[1].trim(), String(p.format?.(v) ?? v).replace('+', ''), `${group} ${label} ${v}`); }
  }
});

test('VR-09: whole messages with a wrong header are ignored (the synth tones)', opts, async () => {
  boot(); send(T.select(T.SLOTS[0], 217, ctx)); await headerCheck({ model: SYNTH, obj: obj('tone'), lax: NO_SUM, ctx, send: (m) => u.send(Array.from(m), 2e6) });
});

test('VR-09: whole messages with a wrong header are ignored (the keyboard part)', opts, () => {
  boot(); const p = T.BUILT.sound.params.find((x) => x.group === 'Organ' && x.label === 'Level'), at = p.addresses[0], make = (v) => { const d = T.defaults('sound'); d[p.offset] = v; return Uint8Array.from(p.messages(d, 16)[0]); };
  const sum = (b) => (128 - (b.reduce((x, y) => x + y, 0) & 127)) & 127, body = [at >> 14, (at >> 7) & 127, at & 127, 0, 0, 1], ask = Uint8Array.from([0xf0, 0x41, 0x10, ...KEYS, 0x11, ...body, sum(body), 0xf7]);
  const mine = (m) => answers(m, 2e6).filter((x) => parseDt1(x, KEYS, 3)), value = () => { const l = mine(ask); assert.equal(l.length, 1); const x = parseDt1(l[0], KEYS, 3); assert.equal(addrToInt(x.addr), at); return x.data[0]; };
  answers(make(41), 2e6); assert.equal(value(), 41);
  const heard = [];
  for (const [what, m] of wrongHeaders(ask, KEYS)) if (mine(m).length) heard.push(`a request with ${what}`);
  for (const [what, m] of wrongHeaders(make(82), KEYS)) { answers(m, 2e6); if (value() !== 41) { heard.push(`a write with ${what}`); answers(make(41), 2e6); } }
  assert.deepEqual(heard, LAX); answers(make(82), 2e6); assert.equal(value(), 82);
});
/** What this OS takes all the same. */
const LAX = ['a request with a wrong checksum'];
