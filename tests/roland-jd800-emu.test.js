// The JD-800 editor against the unit's own OS 1.01, run in an emulator (tools/roland/jd800/): what its receiver keeps and
// what its LCD shows decide. Skipped without re/roland/jd/ (ROM images and the texts read off the LCD).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-jd800.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { asList } from '../js/devices/generic/objects.js';

const DIR = new URL('../re/roland/jd/', import.meta.url);
const ready = ['jd800.bin', 'factory.nv', 'texts800.json', 'wave1.uns'].every((f) => existsSync(new URL(f, DIR)));
const emu = { skip: !ready && 're/roland/jd is missing' };
const { unit, read, dt1, ask, messages, quiet, makeCard, NV } = ready ? await import('../tools/roland/jd800/sysex.mjs') : {};
const { Jd800 } = ready ? await import('../tools/roland/jd800/machine.mjs') : {};
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => built.params.find((p) => p.section === section && p.label === label);
const top = (m) => m.lcd().slice(0, 2).map((s) => s.trim().replace(/ +/g, ' '));

/** The emulator as the device behind the editor's own client. */
function connect(m) {
  const handle = (d) => { m.out.length = 0; m.midi(Array.from(d), 30); if (d[4] === 0x11) quiet(m); return messages(m.out).filter((x) => x[0] === 0xf0).map((x) => Uint8Array.from(x)); };
  const t = new LoopbackTransport({ id: 'roland-jd800', model: 'JD-800', sysex: '41' }, { ...def, simulate: () => ({ handle }) });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1500 });
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: { patch: new Map() }, settings: {} };
  const api = { g: { client, demo: true }, ctx, send: (out) => { for (const b of asList(out)) client.send(Uint8Array.from(b)); }, toast() {}, refresh() {} };
  return { api, ctx, client };
}
const push = (m, msgs) => { for (const x of asList(msgs)) m.midi(Array.from(x), 30); };
const same = (a, b, msg) => { const bad = Array.from(a).map((x, i) => (x === b[i] ? null : `${i}: ${x} / ${b[i]}`)).filter(Boolean); assert.deepEqual(bad.slice(0, 8), [], msg); };
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** Valid random data; INT waves only (no WAVEFORM card in the unit). */
function random(built, init) {
  const d = init();
  for (const p of built.params) if (p.label !== 'WG source' && p.label !== 'Patch') writeParam(d, p, p.group === 'Name' ? 32 + rnd(94) : p.min + rnd(p.max - p.min + 1));
  // the temporary patch keeps the low end of a key range at or below the high one
  for (const p of built.params) if (/^Tone . low$/.test(p.label) && d[p.offset] > d[p.offset + 1]) [d[p.offset], d[p.offset + 1]] = [d[p.offset + 1], d[p.offset]];
  return d;
}

test('every parameter at both ends of its range: the OS keeps exactly the value', emu, () => {
  const ctx = { deviceId: 0x10, channel: 0 };
  const area = (built, base) => built.parts.filter((p) => base(p.address) !== null).map((p) => [base(p.address), p.offset, p.size]);
  let n = 0;
  const check = (multi, built, init, base, skip = () => false) => {
    const m = unit({ multi });
    for (const end of ['min', 'max']) {
      const d = init();
      for (const p of built.params) {
        if (skip(p)) continue;
        writeParam(d, p, p[end]); assert.equal(readParam(d, p), p[end]);
        push(m, p.send(p[end], ctx, d)); n++;
      }
      for (const [a, at, size] of area(built, base)) same(read(m, a, size).filter((_, i) => i < size), d.slice(at, at + size), `${end} at ${a.toString(16)}`);
    }
  };
  const card = (p) => p.label === 'WG source';
  T.setPatchTarget('single');
  push(unit(), []);
  check(false, T.patchBuilt, () => { const d = T.initPatch(); return d; }, (a) => a, card);
  T.setPatchTarget('p3');
  check(true, T.patchBuilt, () => { const d = T.initPatch(); return d; }, T.inPart(3), (p) => card(p) || p.section === 'effects');
  T.setPatchTarget('single');
  check(false, T.sysBuilt, () => T.R.defaults(T.sysBuilt), (a) => a);
  check(true, T.multiBuilt, T.initMulti, (a) => (a < 0 ? null : a), (p) => p.label === 'Patch');
  assert.ok(n > 1500, `${n} values`);
});

test('value texts: the editor shows what the LCD shows, for every value', emu, () => {
  const seen = JSON.parse(readFileSync(new URL('texts800.json', DIR)));
  // one spelling: no leading zeros, + signs or padding; the LCD's own signs for -1, LFO 1 and LFO 2
  const plain = (s) => String(s).replace(/⁻00\b/, '-100').replace(/⁻/g, '-1').replace(/▸/g, ' ').replace(/([-+ :RL]|^)0+(?=\d)/g, '$1').replace(/[-+](?=0(dB|%)?$)/, '').replace(/ +/g, ' ').trim();
  let n = 0; const wrong = [];
  const compare = (p, d, pages, pick) => {
    for (const { lo, texts, page } of pages) texts.forEach((s, i) => {
      const v = lo + i;
      if (v < p.min || v > p.max) return;
      writeParam(d, p, v);
      const view = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p;
      const mine = plain(view.options ? view.options.find(([x]) => x === v)[1] : formatParam(view, v));
      const lcd = plain(pick(s)); n++;
      if (mine !== lcd) wrong.push(`${page}: ${v} shows "${lcd}", editor "${mine}"`);
    });
  };
  const pat = T.patchBuilt.params.filter((p) => !p.bits);
  for (const [o, pages] of Object.entries(seen.patch).map(([k, v]) => [Number(k), v])) {
    const p = pat.find((x) => x.offset === (o === 0x70 ? 0x6f : o));
    if (!p || p.label === 'WG waveform' || p.label === 'WG source') continue;
    const d = T.initPatch();
    if (o >= 0x60) { // the four tones side by side, 4 characters each
      compare(p, d, pages, (s) => { const x = s.slice(0, 4); return /②|①/.test(x) && !/select/.test(p.label) ? x.replace('②', 'LFO2 ').replace('①', 'LFO1 ') : x.replace('②', 'LFO 2').replace('①', 'LFO 1'); });
      continue;
    }
    if (p.section === 'effects' && p.control === 'switch') continue; // DS / [] in a row: checked below by the addresses
    if (/Tone . high/.test(p.label)) writeParam(d, pat.find((x) => x.offset === o - 1), 0);
    compare(p, d, pages, common(p));
  }
  // system, multi setup and the special setup's common block, from the same pages
  for (const [area, built, init] of [['system', T.sysBuilt, () => T.R.defaults(T.sysBuilt)], ['multi', T.multiBuilt, T.initMulti], ['drums', T.specialBuilt, T.initSpecial]]) {
    for (const [k, pages] of Object.entries(seen[area])) { const p = built.params.find((x) => x.offset === Number(k) && x.label !== 'Patch'); compare(p, init(), pages.slice(0, 1), common(p)); }
  }
  function common(p) {
    return (s) => {
      const two = /[LDU][:▸ ]+([^:▸]*?) *[HU][:▸](.*)$/.exec(s);
      if (/Range|Bender|Channel|Prog/.test(s) && two) return /high|up$|Upper/.test(p.label) ? two[2] : two[1];
      if (/DRY/.test(s) && /EFF/.test(s)) return s.replace(':', ' : ').replace(/ +/g, ' ');
      return s.replace(/^(PATCH )?[A-Z].*?(?= {2,}|[+-]\d|(?<=[a-z]) \d)/, '').replace(/^(Early ref level|Pre delay time|Type|Rate|Manual|Mid Q|Width|Key mode|Hold mode|Portamento mode|MIDI Rx channel|Output assign|Effect mode|Pan)/, '');
    };
  }
  assert.ok(n > 5000, `${n} texts`);
  assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${n}`);
});

test('waves, orders and key names on the LCD', emu, () => {
  const m = unit(); const ctx = { deviceId: 0x10 };
  const d = T.initPatch(); const p = par(T.patchBuilt, 't0', 'WG waveform');
  T.setPatchTarget('single');
  push(m, obj('patch').sendAll.build(d, ctx));
  m.press('WG:SOURCE'); m.press('PAGE UP');
  for (const v of [0, 1, 46, 97, 107]) {
    writeParam(d, p, v); push(m, p.send(v, ctx, d));
    const [no, ...name] = p.dynamic(d, {}).options[v][1].split(' ');
    assert.match(m.lcd()[3], new RegExp(`I-${no}`), m.lcd()[3]);
    assert.equal(m.waveName(0, v).trim(), name.join(' '));
  }
  const short = { Distortion: 'DS', Phaser: 'PH', Spectrum: 'SP', Enhancer: 'EN', Chorus: 'CH', Delay: 'DL', Reverb: 'RV' };
  const seq = (label, pages, values) => { for (const v of values) {
    const u = unit(); const e = T.initPatch(); for (const l of Object.keys(short)) writeParam(e, par(T.patchBuilt, 'effects', l), 1);
    const q = par(T.patchBuilt, 'effects', label); writeParam(e, q, v); push(u, obj('patch').sendAll.build(e, ctx));
    u.press('PATCH EFFECT'); for (let i = 0; i < pages; i++) u.press('PAGE UP');
    assert.equal(q.options[v][1].split(' > ').map((x) => short[x]).join(' '), u.lcd()[1].replace(/◆|-+/g, ' ').trim().replace(/ +/g, ' '));
  } };
  seq('Sequence A', 0, Array.from({ length: 24 }, (_, i) => i)); seq('Sequence B', 2, [0, 1, 2, 3, 4, 5]);
  const s = unit({ multi: true }); const sp = T.initSpecial();
  T.specialTarget.key = 'temp';
  const keys = obj('special').nameField[24]; // C4, the key the unit shows first
  push(s, obj('special').sendAll.build(sp, ctx));
  s.press('SPECIAL SETUP'); s.press('INC/YES');
  push(s, keys.send(keys.set(Uint8Array.from(sp), 'Snare X') ?? sp, ctx, sp));
  s.press('PAGE UP'); s.press('PAGE DOWN');
  assert.match(s.lcd()[0], /C4:Snare X/);
});

test('through the editor\'s client: modes, reading, storing, playing, cards', emu, async () => {
  const card = makeCard({ 0: 'Card One', 63: 'Card Last' });
  const m = new Jd800({ nvram: readFileSync(NV), card }).boot();
  const { api, ctx } = connect(m);
  const patch = obj('patch'); const nv = readFileSync(NV);
  T.setPatchTarget('p2'); // the unit is in SINGLE: the editor follows it
  let d = await patch.fetch(api);
  assert.equal(patch.target.value(), 'single');
  assert.equal(patch.name(d).trim(), readName(m, 0).trim());
  const stored = await patch.slots.fetch(api, 0, 9);
  assert.equal(patch.name(stored).trim(), (await patch.slots.fetchName(api, 0, 9)).trim());
  api.send(patch.slots.recall(0, 9, ctx));
  d = await patch.fetch(api);
  same(d, stored, 'the stored patch, once played');
  assert.match(top(m)[1], /^I-22:/);
  const mine = random(T.patchBuilt, T.initPatch);
  api.send(patch.slots.store(0, 63, ctx, mine));
  same(await patch.slots.fetch(api, 0, 63), mine, 'stored');
  api.send(patch.sendAll.build(mine, ctx));
  same(await patch.fetch(api), mine, 'temporary');
  assert.equal(patch.name(await patch.slots.fetch(api, 1, 63)).trim(), 'Card Last');
  m.card = null; m.midi([0xc0, 3], 50);
  const before = await patch.fetch(api);
  await assert.rejects(patch.slots.fetch(api, 1, 0), /DATA card/);
  assert.equal(patch.name(await patch.fetch(api)), patch.name(before), 'the name is put back');
  await assert.rejects(obj('multi').fetch(api), /press MULTI/);
  await assert.rejects(obj('special').fetch(api), /press MULTI/);
  m.press('MULTI');
  d = await patch.fetch(api);
  assert.equal(patch.target.value(), 'p0');
  for (let i = 0; i < 64; i++) ctx.names.patch.set(`0:${i}`, nv.toString('latin1', 0x15a4 + i * 0x17e, 0x15b4 + i * 0x17e));
  ctx.names.patch.set('0:63', patch.name(mine));
  const multi = await obj('multi').fetch(api);
  ctx.data.multi = multi; ctx.loaded.add('multi');
  assert.equal(multi[T.PICK_AT], 27, 'part 1 plays I-44');
  const pick = par(T.multiBuilt, 'p1', 'Patch');
  writeParam(multi, pick, 5); api.send(pick.send(5, ctx, multi));
  patch.target.set('p1');
  d = await patch.fetch(api);
  assert.equal(patch.name(d).trim(), ctx.names.patch.get('0:5').trim());
  same(d.slice(0x60), (await patch.slots.fetch(api, 0, 5)).slice(0x60), 'its tones');
  api.send(patch.slots.recall(0, 9, ctx));
  assert.equal(patch.name(await patch.fetch(api)).trim(), patch.name(stored).trim(), 'played on the part\'s channel');
  const special = obj('special');
  const kit = random(T.specialBuilt, T.initSpecial);
  special.target.set('temp'); api.send(special.sendAll.build(kit, ctx)); same(await special.fetch(api), kit, 'special setup');
  special.target.set('int'); api.send(special.slots.store(0, 0, ctx, kit)); same(await special.fetch(api), kit, 'stored special setup');
  special.target.set('temp'); patch.target.set('single');
  const sys = random(T.sysBuilt, () => T.R.defaults(T.sysBuilt)); api.send(obj('system').sendAll.build(sys, ctx)); same(await obj('system').fetch(api), sys, 'system');
  const setup = random(T.multiBuilt, T.initMulti); api.send(obj('multi').sendAll.build(setup, ctx)); same((await obj('multi').fetch(api)).slice(0, 34), setup.slice(0, 34), 'multi');
  function readName(u, a) { return String.fromCharCode(...read(u, a, 16)); }
});

test('panel edits with Tx edit data ON reach the editor; portamento needs Solo', emu, () => {
  const m = unit(); T.setPatchTarget('single');
  m.press('MIDI'); for (let i = 0; i < 15; i++) m.press('PAGE UP');
  assert.match(m.lcd()[1], /Tx edit data/); m.press('INC/YES'); m.press('EXIT');
  let d = Uint8Array.from(read(m, 0, 0x180)); m.out.length = 0;
  const cut = par(T.patchBuilt, 't2', 'TVF cutoff freq');
  for (const v of [10, 100, 30, 64]) m.fader('TVF:CUTOFF FREQ', v);
  m.press('LFO1:WAVEFORM'); m.press('TVF:MODE'); quiet(m);
  let hits = 0;
  for (const x of messages(m.out)) { const n = obj('patch').receive(Uint8Array.from(x), d, {}); if (n) { d = n; hits++; } }
  assert.ok(hits > 2, `${hits} edits`);
  same(read(m, 0, 0x180), d, 'the editor follows');
  assert.equal(readParam(d, cut), 50);
  m.press('SOLO'); quiet(m); // what is common to the four tones is not sent
  assert.equal(messages(m.out).some((x) => x[0] === 0xf0 && (x[6] << 7 | x[7]) < 0x60), false);
  const p = unit(); const at = 0x1e; const was = read(p, at, 1)[0];
  p.press('PORTAMENTO'); assert.equal(read(p, at, 1)[0], was, 'Solo off: the button does nothing');
  p.press('SOLO'); p.press('PORTAMENTO'); assert.equal(read(p, at, 1)[0], 1 - was);
});

test('complete dump of the unit: every request answered, split into its patches; the simulator answers the same way', emu, () => {
  const ctx = { deviceId: 0x10, channel: 0 };
  for (const mode of ['single', 'multi']) {
    const m = unit({ multi: mode === 'multi' }); const sim = def.simulate({ mode });
    for (const r of def.requests) {
      m.out.length = 0; m.midi(r.bytes(ctx), 50); quiet(m);
      const real = messages(m.out).filter((x) => x[0] === 0xf0);
      const fake = sim.handle(Uint8Array.from(r.bytes(ctx)));
      assert.deepEqual(fake.map((x) => [x[5], x[6], x[7], x.length]), real.map((x) => [x[5], x[6], x[7], x.length]), `${mode} ${r.label}`);
      if (r.label === 'Internal patches') {
        const items = def.libraryItems(real.map((x) => Uint8Array.from(x)));
        assert.equal(items.length, 64);
        const nv = readFileSync(NV);
        items.forEach((it, i) => { assert.equal(it.object, 'patch'); assert.equal(it.name.trim(), nv.toString('latin1', 0x15a4 + i * 0x17e, 0x15b4 + i * 0x17e).trim()); assert.equal(obj('patch').fromSyx(it.msgs).length, 0x180); });
        same(obj('patch').fromSyx(items[63].msgs), read(m, T.memPatch(63), 0x180), 'I-88');
      }
    }
  }
  assert.ok(ask && dt1);
});

test('factory sounds translate: exactly for a JD-800, playable through the shared model', emu, () => {
  const m = unit(); const patch = obj('patch');
  for (let i = 0; i < 64; i++) {
    const d = Uint8Array.from(read(m, T.memPatch(i), 0x180));
    const c = patch.toCommon(d);
    same(patch.fromCommon(c, patch.init()).data, d, 'exact');
    const { extra, ...plain } = c; assert.ok(extra);
    const b = patch.fromCommon(plain, patch.init()).data;
    for (const p of T.patchBuilt.params) { const v = readParam(b, p); assert.ok(v >= p.min && v <= p.max, p.label); }
    const c2 = patch.toCommon(b);
    assert.deepEqual(c2.osc.map((o) => [o.wave, o.coarse, o.fine]), c.osc.map((o) => [o.wave, o.coarse, o.fine]));
  }
});

test('Show a text: the display takes 44 characters at most, sound and memory stay, a program change clears it', emu, async () => {
  for (const multi of [false, true]) {
    const m = unit({ multi }), nv = Uint8Array.from(m.nv), { api } = connect(m), before = multi ? null : read(m, 0, 0x180);
    const run = (a, b) => obj('system').actions.find((x) => x.label === 'Show a text').run({ ...api, form: async () => ({ a, b }) });
    await run('Line one', 'And the second line ..');
    assert.deepEqual(m.lcd().slice(0, 2), ['Line one'.padEnd(22), 'And the second line ..']);
    const low = m.lcd().slice(2); m.midi(dt1(7 << 14, Array(200).fill(65)), 50);
    assert.deepEqual(m.lcd(), ['A'.repeat(22), 'A'.repeat(22), ...low], 'too long a text is cut');
    if (before) same(read(m, 0, 0x180), before);
    same(m.nv, nv, 'memory');
    if (!multi) { m.midi([0xc0, 5], 50); assert.match(m.lcd()[0], /^SINGLE +006/); }
  }
});
