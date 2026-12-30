// The Roland GR-55 editor (roland-gr55.js) with its simulator: connecting, patches, effects, modeling tones, assigns, files, translators,
// and the bytes the unit must never get by accident: a patch selection inside a longer message, the GUITAR<->BASS bytes.
// What the unit's own OS does with the messages: tests/roland-gr55-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, controlKind } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import * as FW from '../js/devices/defs/roland-gr55-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-gr55.js';
import { step as nextSeed } from './helpers/random.js';

const ctx = () => ({ deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} });
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
const KINDS = def.objects.map((o) => o.key);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const data = (m) => parseDt1(Uint8Array.from(m), MODEL);
const addrOf = (m) => addrToInt(Array.from(m.slice(7, 11)));
const now = (p, d, c = ctx()) => (p.dynamic ? { ...p, ...p.dynamic(d, c) } : p);
const shown = (o, d, section) => o.params.map((p) => now(p, d)).filter((p) => !p.hidden && (!section || p.section === section));
const width = (p) => p.nibbles || p.size || 1;

function unit() {
  const sim = def.simulate(), sent = [], c = ctx();
  const client = { request: async (bytes, { collect }) => { sent.push(Array.from(bytes)); for (const m of sim.handle(Uint8Array.from(bytes)) ?? []) collect({ raw: Uint8Array.from(m) }); } };
  const api = { g: { client, demo: true }, ctx: c, toast: () => {}, send: (msgs) => { for (const m of list(msgs)) { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); } } };
  return { sim, sent, api, ctx: c };
}
let seed = 7;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
/** Every parameter somewhere in its range, as the page allows it. */
function fill(o) {
  const d = o.init();
  for (let pass = 0; pass < 2; pass++) for (const p of o.params) { // lists that decide what shows come first
    if (!!p.relayout !== !pass) continue;
    const q = now(p, d);
    if (q.hidden || q.readOnly) continue;
    writeParam(d, { ...q, dynamic: undefined }, q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
    p.after?.(d, readParam(d, p), ctx());
  }
  return d;
}

test('connecting reads the patch', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-gr55', model: 'GR-55', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['patch']);
  assert.equal(obj('patch').name(g.ctx.data.patch).trim(), 'INIT PATCH');
  g.destroy();
});

test('the blocks are the sizes the OS answers with, and every byte has a parameter or a kept first value', () => {
  assert.deepEqual(KINDS, ['patch', 'gkg', 'gkb', 'map', 'system']);
  assert.deepEqual(KINDS.map((k) => obj(k).size), [334 + 274 + 30 + 125 + 214 + 2 * 35 + 2 * 52, 35, 36, 384, 39 + 133]);
  for (const key of KINDS) {
    const o = obj(key), owner = new Array(o.size).fill(0);
    for (const [at, n] of T.BUILT[key].fixed) for (let i = 0; i < n; i++) owner[at + i]++;
    for (const p of o.params) for (let i = 0; i < width(p); i++) owner[p.offset + i]++;
    assert.equal(owner.filter((x) => x === 0).length, key === 'patch' ? 2 : 0, `${key}: bytes without a parameter`); // the bank LSB of each PCM tone is in the tone list
    assert.equal(owner.filter((x) => x > 1).length, 0, `${key}: bytes with two`);
  }
  assert.deepEqual(KINDS.map((k) => obj(k).params.length), [904, 34, 35, 128, 142]);
});

test('every parameter starts in its range with a text for every value; no two controls of a card share a name', () => {
  for (const key of KINDS) for (const mode of [0, 1]) {
    const o = obj(key), d = o.init(), keys = new Set();
    if (key === 'patch') d[T.MODE] = mode;
    for (const p0 of o.params) {
      assert.ok(!keys.has(p0.key), p0.key); keys.add(p0.key);
      const p = now(p0, d);
      assert.ok(p.label && !/dummy|reserve|GK mode/i.test(p.label), `${key} ${p.key} ${p.label}`);
      const v = readParam(d, p);
      if (p.options) { assert.ok(p.options.some(([x]) => x === v), `${key} ${p.label}: ${v} is not in its list`); for (const [, s] of p.options) assert.ok(typeof s === 'string' && s.length, p.label); }
      else { assert.ok(v >= p.min && v <= p.max, `${key} ${p.label} ${v}`); if (p.format) for (const x of [p.min, v, p.max]) assert.equal(typeof p.format(x), 'string', p.label); }
    }
  }
  for (let i = 0; i < 40; i++) for (const key of KINDS) {
    const o = obj(key), d = fill(o), names = new Set();
    if (i % 2 && key === 'patch') d[T.MODE] = 1;
    for (const p of shown(o, d).filter((x) => x.group !== 'Name')) { const k = `${p.section}|${p.group}|${p.label}`; assert.ok(!names.has(k), `${key}: ${k} twice`); names.add(k); }
  }
  // texts as the display prints them
  const o = obj('patch'), d = o.init(), f = (s, l, g, v) => { const p = now(par(o, s, l, g), d); return p.options ? p.options.find(([x]) => x === v)[1] : (p.format ?? String)(v); };
  assert.deepEqual([f('t0', 'Pan', 'PCM tone', 0), f('t0', 'Pan', 'PCM tone', 127), f('t0', 'Level', 'PCM tone', 127), f('t0', 'Cutoff', 'Filter', 0), f('t0', 'Octave', 'PCM tone', -1)], ['L50', 'R50', '100', '0', '-1']);
  assert.deepEqual([f('t0', 'Rate', 'LFO 1', 150), f('t0', 'Rate', 'LFO 1', 140), f('t0', 'Rate', 'LFO 1', 127), f('fx', 'Rate', 'Chorus', 113), f('fx', 'Time', 'Delay', 3400), f('fx', 'Time', 'Delay', 3413)], ['TONE', '1/4', '100', '1/16', '3400 ms', '1/1']);
  assert.deepEqual(par(o, 'mfx', 'MFX Type').options.length, 20);
  assert.deepEqual([par(o, 'mod', 'MOD Type').options.length, par(o, 'amp', 'Type', 'Amplifier').options.length], [14, 42]);
});

test('lists of names and controller numbers are lists, and there is no audition keyboard', () => {
  assert.equal(def.keyboard, false);
  const kinds = [['patch', /^(Amp Type|ASSIGN\d Source|V-LINK (Pallete|Patch Clip))$/, 11], ['system', / CC$/, 5]];
  for (const [key, re, n] of kinds) { const ps = obj(key).params.filter((p) => re.test(p.plain ?? '')); assert.equal(ps.length, n, key); for (const p of ps) assert.equal(controlKind(p), 'select', p.plain); }
});

test('only the settings of the chosen effect, function, tone and tuning show', () => {
  const o = obj('patch'), d = o.init(), c = ctx();
  const labels = (section, group) => shown(o, d, section).filter((p) => p.group === group).map((p) => p.label);
  const set = (p, v) => { assert.ok(writeParam(d, { ...p, dynamic: undefined }, v) || readParam(d, p) === v); p.after?.(d, v, c); };
  const pick = (p, text) => { const q = now(p, d), v = q.options.find(([, s]) => s === text); assert.ok(v, `${p.label}: ${text}`); set(p, v[0]); };
  pick(T.mfxType, 'TREMOLO');
  assert.deepEqual(labels('mfx', 'MFX').slice(6), ['Mod Wave', 'Rate Sync', 'Rate', 'Depth', 'Low Gain', 'High Gain', 'Level']);
  set(o.params.find((p) => p.plain === 'TREMOLO Rate (sync sw)'), 1);
  assert.deepEqual(labels('mfx', 'MFX').slice(6, 9), ['Mod Wave', 'Rate Sync', 'Rate Note']);
  for (const [i] of T.mfxType.options) { set(T.mfxType, i); assert.ok(labels('mfx', 'MFX').length > 11, T.MFX[i]); assert.equal(labels('mfx', 'MFX').at(-1), 'Level'); }
  for (const [i] of T.modType.options) { set(T.modType, i); assert.ok(labels('mod', 'MOD').length >= 8, T.MOD[i]); }
  const fn = par(o, 'ctl', 'Function', 'EXP pedal');
  pick(fn, 'PITCH BEND'); assert.deepEqual(labels('ctl', 'EXP pedal'), ['Function', 'Bend Range', 'Bend Switch PCM Tone 1', 'Bend Switch PCM Tone 2', 'Bend Switch Modeling Tone']);
  pick(fn, 'MOD CONTROL'); assert.deepEqual(labels('ctl', 'EXP pedal'), ['Function', 'MOD Control Min', 'MOD Control Max']);
  pick(fn, 'OFF'); assert.deepEqual(labels('ctl', 'EXP pedal'), ['Function']);
  assert.ok(!labels('common', 'Alternate tuning').some((l) => /User/.test(l)));
  pick(par(o, 'common', 'Type', 'Alternate tuning'), 'USER'); assert.equal(labels('common', 'Alternate tuning').length, 8);
  // the modeling tones of both modes, each with settings of its own
  const sounds = (mode) => { d[T.MODE] = mode; const out = {}; for (const [v, cat] of now(o.params.find((p) => p.label === 'Tone Category' && p.block === 'model' && !now(p, d).hidden), d).options) { set(o.params.find((p) => p.label === 'Tone Category' && p.block === 'model' && !now(p, d).hidden), v); const no = o.params.find((p) => p.label === 'Tone Number' && !now(p, d).hidden); for (const [n, s] of no.options) { set(no, n); out[`${cat} ${s}`] = labels('model', 'Sound'); } } return out; };
  const g = sounds(0), b = sounds(1);
  assert.deepEqual([Object.keys(g).length, Object.keys(b).length], [23, 17]);
  for (const [k, l] of [...Object.entries(g), ...Object.entries(b)]) assert.ok(l.length >= 1, k);
  assert.deepEqual([g['E.GTR CLA-ST'], g['AC STEEL'], g['SYNTH WAVE SYNTH'], b['E.BASS RICK'], b['E.BASS M-MAN']], [['Pickup Select 5', 'Volume', 'Tone'], ['Type', 'Body', 'Tone'], ['Type', 'Color'], ['Rear Volume', 'Front Volume', 'Volume', 'Rear Tone', 'Front Tone', 'Pickup Select'], ['Volume', 'Treble', 'Bass']]);
  assert.deepEqual(labels('model', 'String levels').map((l) => l.slice(7, 8)), ['H', '1', '2', '3', '4', 'L']);
  // every sound setting belongs to a tone
  assert.equal(new Set(T.SOUND.flatMap(([, a, z]) => Array.from({ length: z - a + 1 }, (_, i) => a + i))).size, o.params.filter((p) => p.group === 'Sound').length);
});

test('a PCM tone is a category and a tone, sent as its three bytes', () => {
  const o = obj('patch'), d = o.init(), c = ctx(), cat = par(o, 't1', 'Tone Category'), tone = par(o, 't1', 'Tone');
  assert.deepEqual([FW.TONES.length, cat.options.length, FW.CATEGORIES.at(-1)], [910, 41, [896, 'Drums']]);
  for (const [i, bytes] of [[0, [88, 0, 0]], [895, [88, 6, 127]], [896, [86, 0, 0]], [909, [86, 0, 13]]]) { assert.deepEqual(T.toneBytes(i), bytes); assert.equal(T.toneIndex(...bytes), i); }
  writeParam(d, cat, 40);
  assert.equal(readParam(d, tone), 896);
  assert.deepEqual(now(tone, d).options.map(([v]) => v), Array.from({ length: 14 }, (_, i) => 896 + i));
  const m = tone.send(896, c, d);
  assert.deepEqual([addrOf(m), Array.from(data(m).data)], [A('18 00 21 00'), [86, 0, 0]]);
});

test('assigns: the target gives its range and texts, and a new one starts with its whole range', () => {
  assert.deepEqual([FW.TARGETS.guitar.length, FW.TARGETS.bass.length], [535, 524]);
  const o = obj('patch'), d = o.init(), c = ctx(), [tg, lo, hi] = ['Target', 'Target Min', 'Target Max'].map((l) => par(o, 'asg', l, 'Assign 3'));
  const index = (name) => { const i = now(tg, d).options.findIndex(([, s]) => s === name); assert.ok(i >= 0, name); return i; };
  const to = (name) => { const v = index(name); writeParam(d, tg, v); tg.after(d, v); return tg.send(v, c, d); };
  let msgs = to('PCM1: Tone: Pan');
  assert.deepEqual([now(lo, d).format(readParam(d, lo)), now(hi, d).format(readParam(d, hi))], ['L50', 'R50']);
  assert.deepEqual(msgs.map((m) => Array.from(data(m).data)), [tg, lo, hi].map((p) => Array.from(d.slice(p.offset, p.offset + 3))));
  assert.equal(addrOf(msgs[1]) + 3, addrOf(msgs[2]));
  msgs = to('Delay: Time'); assert.equal(now(hi, d).format(readParam(d, hi)), '3400 ms');
  to('PCM1: Tone: Number'); assert.equal(now(hi, d).options.length, 910);
  to('PCM1: Tone: Switch'); assert.deepEqual(now(lo, d).options, [[0, 'OFF'], [1, 'ON']]);
  d[T.MODE] = 1; assert.equal(now(tg, d).options.length, 524);
  // every target's lowest and highest value has a text
  for (const l of Object.values(FW.TARGETS)) for (const t of l) for (const v of [t[1], t[2]]) assert.ok(T.targetText(t, v).length, t[0]);
});

test('a whole send carries every byte but the mode, and files bring everything back', () => {
  for (const key of KINDS) {
    const o = obj(key), d = fill(o), back = o.init();
    assert.equal(o.sendAll.memory, key !== 'patch', key);
    const msgs = o.sendAll.build(d, ctx());
    for (const m of msgs) {
      const p = data(m), a = addrToInt(p.addr);
      assert.ok(p.ok && T.place(a) && T.place(a).user === undefined, key);
      assert.equal(def.skipOnSend(m), null);
      assert.ok(a !== T.PATCH && !(a <= T.SYSTEM + 26 && a + p.data.length > T.SYSTEM + 26), `${key}: a mode byte went out`);
      o.receive(Uint8Array.from(m), back)?.forEach((v, i) => { back[i] = v; });
    }
    assert.deepEqual(Array.from(back), Array.from(d), key);
    const bytes = o.toSyx(d, ctx()), l = []; for (let i = 0; i < bytes.length;) { const e = bytes.indexOf(0xf7, i); l.push(Uint8Array.from(bytes.slice(i, e + 1))); i = e + 1; }
    assert.deepEqual(Array.from(o.fromSyx(l)), Array.from(d), key);
    assert.ok(l.every((m) => def.recognise(m) && def.isOwn(m)));
  }
  T.target.gkset = 9; T.target.map = 127;
  try { assert.deepEqual(['gkg', 'gkb', 'map'].map((k) => addrOf(obj(k).sendAll.build(obj(k).init(), ctx())[0])), [A('02 00 0D 00'), A('02 00 0D 23'), A('02 04 7C 00')]); } finally { T.target.gkset = 0; T.target.map = 0; }
});

test('patches: selected by the setup bytes, stored with one message after the nine blocks', async () => {
  const { sim, sent, api } = unit(), s = obj('patch').slots;
  assert.deepEqual(s.banks().map(([b]) => s.count(b)), [297, 120, 120, 120]);
  assert.deepEqual([s.slotLabel(0, 0), s.slotLabel(0, 296), s.names(1).length, s.names(0)], ['01-1', '99-3', 120, null]);
  assert.deepEqual([[0, 0], [0, 127], [0, 128], [0, 296], [1, 0], [2, 7], [2, 8], [3, 119]].map(([b, i]) => T.setupBytes(b, i)), [[0, 0], [0, 127], [1, 0], [2, 40], [16, 0], [16, 127], [17, 0], [18, 103]]);
  T.unit.mode = 1;
  try { assert.deepEqual([s.count(1), s.names(3).length, T.setupBytes(3, 35)], [36, 36, [16, 107]]); assert.throws(() => s.store(0, 1, api.ctx, new Uint8Array(1151)), /GUITAR mode/); } finally { T.unit.mode = 0; }
  const d = await s.fetch(api, 1, 4);
  assert.equal(obj('patch').name(d).trimEnd(), T.PRESETS.guitar[4].name);
  const mine = fill(obj('patch')); obj('patch').setName(mine, 'My patch');
  const msgs = s.store(0, 200, api.ctx, mine);
  assert.equal(msgs.length, 10);
  assert.deepEqual([addrOf(msgs[0]), addrOf(msgs[9]), Array.from(data(msgs[9]).data)], [A('21 48 00 01'), A('0F 00 00 01'), [1]]);
  sent.length = 0; api.send(msgs);
  assert.equal(sim.stores(), 1);
  assert.equal(await s.stored(api, 0, 200, mine), true);
  assert.equal(sim.flash(T.userAt(200) + 1), 'M'.charCodeAt(0));
  assert.equal((await s.fetchName(api, 0, 200)).trimEnd(), 'My patch');
  assert.deepEqual(Array.from(await s.fetch(api, 0, 200)), Array.from(mine));
  assert.ok(def.gapAfter(Uint8Array.from(msgs[9])) >= 500 && def.gapAfter(Uint8Array.from(T.selectMsgs(api.ctx, 0, 1)[0])) >= 500);
});

test('backups: the whole memory by entry, sent back without selections or mode bytes and stored once', () => {
  const { sim, api } = unit(), steps = def.fullDump;
  assert.equal(steps.length, 4 + 1 + 297);
  assert.deepEqual([...new Set(steps.map((x) => x.entry))].slice(0, 4), ['Settings', 'What plays now', 'User patches 01-1 to 10-3', 'User patches 11-1 to 20-3']);
  const dump = steps.flatMap((x) => sim.handle(Uint8Array.from(x.bytes(api.ctx)))).map((m) => Uint8Array.from(m));
  assert.equal(dump.length, 2 + 10 + 128 + 9 + 297 * 9);
  const items = def.libraryItems(dump);
  assert.equal(items.length, 1 + 10 + 128 + 1 + 297);
  for (const i of items) assert.equal(obj(i.object).fromSyx(i.msgs)?.length, obj(i.object).size, i.label);
  assert.deepEqual(items.filter((i) => i.key === 'u296').map((i) => [i.label, i.name.trim(), i.msgs.length]), [['User patch 99-3', 'INIT PATCH', 9]]);
  assert.ok(dump.every((m) => def.skipOnSend(m) === null));
  const out = def.tidySend([...dump, ...T.selectMsgs(api.ctx, 0, 3)], api.ctx);
  assert.equal(out.filter((m) => addrOf(m) === T.STORE).length, 1);
  assert.equal(addrOf(out.at(-1)), T.STORE);
  for (const m of out) { const a = addrOf(m), n = data(m).data.length; assert.ok(!(a <= T.SYSTEM + 26 && a + n > T.SYSTEM + 26) && a !== T.PATCH && !(a >= T.USER.at && (a - T.USER.at) % T.USER.step === 0)); }
  assert.match(def.sendQuestion(dump), /297 user patches/);
  assert.equal(def.sendQuestion(obj('patch').sendAll.build(obj('patch').init(), api.ctx)), null);
  // held back: unknown addresses, the unit's own answer, a mode byte alone, damaged messages
  const one = (a, d) => dt1(MODEL, 0x10, intToAddr(A(a)), d);
  for (const a of ['0F 00 00 00', '10 00 00 00', '22 29 00 00', '40 00 00 00', '02 05 00 00']) assert.match(def.skipOnSend(one(a, [0])), /does not know/, a);
  assert.match(def.skipOnSend(sim.handle(Uint8Array.from(one('0F 00 00 01', [1])))[0]), /answer of the GR-55/);
  for (const a of ['02 00 00 1A', '18 00 00 00', '20 05 00 00']) assert.match(def.skipOnSend(one(a, [1])), /GUITAR<->BASS/, a);
  assert.match(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(A('41 00 00 00')), 4)), /outside/);
  const bad = one('18 00 00 10', [65]); bad[bad.length - 2] ^= 1; assert.match(def.skipOnSend(bad), /checksum/);
  assert.match(def.describe(Uint8Array.from(one('20 05 00 01', [65]))), /User patch 02-3$/);
});

test('names, the program map and the read-only mode', () => {
  const o = obj('patch'), d = o.init();
  o.nameField.set(d, 'A patch name that is long');
  assert.equal(o.name(d), 'A patch name tha');
  assert.equal(d[T.MODE], 0);
  assert.ok(o.nameField.send(d, ctx(), o.init()).every((m) => addrOf(m) > A('18 00 00 00') && addrOf(m) < A('18 00 00 11')));
  const c = ctx(); c.names.patch = new Map([['0:2', 'Mine']]);
  const map = obj('map'), p = map.params[127], opts = now(p, map.init(), c).options;
  assert.deepEqual([opts.length, opts[0], opts[1][1], opts[363]], [658, [0, 'OFF'], `LEAD 01-1 ${T.PRESETS.guitar[0].name}`, [363, 'USER 01-3 Mine']]);
  T.target.map = 64; try { assert.equal(now(p, map.init(), c).options.length, 1 + 108 + 297); } finally { T.target.map = 0; }
  assert.equal(par(obj('system'), 'system', 'GUITAR<->BASS').readOnly, true);
  assert.equal(par(o, 'common', 'For Mode').readOnly, true);
  const level = par(obj('system'), 'system', 'Audio Player Level'), s = obj('system').init();
  writeParam(s, level, 200); assert.deepEqual([readParam(s, level), Array.from(data(level.send(200, c, s)).data)], [200, [1, 72]]);
});

test('translators: exact within the GR-55, the main settings for other instruments', () => {
  const o = obj('patch'), d = fill(o), c = o.toCommon(d);
  assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d));
  const x = o.init(), set = (s, l, g, v) => writeParam(x, { ...par(o, s, l, g), dynamic: undefined }, v);
  set('t0', 'Tone', 'PCM tone', 450); set('t0', 'Pitch Shift', 'PCM tone', 7); set('t0', 'Octave', 'PCM tone', 1); set('t0', 'Cutoff', 'Filter', -20); set('t0', 'Type', 'Filter', 3);
  const k = o.toCommon(x);
  assert.deepEqual([k.osc.length, k.osc[0].coarse, k.filter.type], [2, 19, 'hpf']);
  const r = o.fromCommon({ ...k, extra: {} }, o.init());
  for (const [l, g] of [['Tone', 'PCM tone'], ['Pitch Shift', 'PCM tone'], ['Octave', 'PCM tone'], ['Cutoff', 'Filter'], ['Type', 'Filter']]) assert.equal(readParam(r.data, par(o, 't0', l, g)), readParam(x, par(o, 't0', l, g)), l);
  assert.ok(r.report.mapped.length);
  const one = o.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'saw' }] }, o.init());
  assert.equal(readParam(one.data, par(o, 't1', 'Mute Switch')), 1);
});
