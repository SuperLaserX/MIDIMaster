// The Roland RD-700GX, RD-700NX and RD-300NX editors against the units' own operating systems: they run in tools/roland/rd/machine.mjs,
// messages go in and out by MIDI. One unit per run (each starts for about 30 s): RD_UNIT=rdgx | rdnx | rd3nx, all without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import { parseDt1, intToAddr, rq1 } from '../js/core/midi/roland.js';
import { headerCheck } from './helpers/roland-header-check.js';

const tool = await import('../tools/roland/rd/machine.mjs').catch(() => null);
const UNITS = { rdgx: 'roland-rd700gx', rdnx: 'roland-rd700nx', rd3nx: 'roland-rd300nx' };
const LIMIT = { timeout: 900000 };

for (const [id, file] of Object.entries(UNITS)) {
  if (process.env.RD_UNIT && process.env.RD_UNIT !== id) continue;
  const def = (await import(`../js/devices/defs/${file}.js`)).default, T = def._test, gx = id === 'rdgx', small = id === 'rd3nx', S = def.objects[0], Y = def.objects[1];
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
  const STYLE = gx ? T.blockOf('play').offset + T.nameIn('play', 'Arpeggio Style') : -1;
  let on = null;
  /** The unit as it is after it was switched on, its flash memory too. */
  const boot = () => {
    if (!on) { const u = tool.boot(id); on = { u, was: u.b.snapshot(), flash: u.b.flash.m.slice() }; }
    const { u, was, flash } = on; u.b.restore(was); u.b.flash.m.set(flash); u.b.flash.mode = 'read'; u.b.flash.step = 0; u.b.midi.out.length = 0; return u;
  };
  const opts = { ...LIMIT, skip: tool?.haveImage(id) ? false : 'needs the OS image under re/roland/sn/img' };
  const own = (l) => l.map((m) => Uint8Array.from(m)).filter((m) => m[6] === 0x12);
  const list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
  const ask = (u, address, n) => { const m = rq1(T.MODEL, 16, intToAddr(address), n), l = own(u.send(m, 8e6)); return l.length ? l : own(u.send(m, 4e7)); }; // a busy unit answers later
  /** A sound or the system read with the requests of the editor. */
  const read = (u, kind) => { const o = kind === 'setup' ? S : Y; let d = o.init(), n = 0; for (const p of T.BUILT[kind].parts) for (const [at, len] of p.pieces) for (const m of ask(u, p.address + at, len)) { const x = o.receive(m, d, ctx); if (x) { d = x; n++; } } assert.equal(n, T.expect(kind)); return T.safe(kind, d).map((v, i) => (kind === 'setup' && i === STYLE ? v : d[i])); };
  /** Sends at the pace of the editor (20 ms between messages). */
  const send = (u, l, gap = 4e6) => { const out = []; for (const m of list(l)) out.push(...own(u.send(Array.from(m), gap + m.length * 12000))); return out; };
  const settle = (u, n = 3e7) => { u.b.run(n); u.b.midi.out.length = 0; };
  /** What the unit does not take over MIDI: arpeggio styles above 128, reserved bytes, the rhythm set of a pattern, numbers above 255 (sent as 255). */
  const differ = (kind, a, b) => T.BUILT[kind].parts.flatMap((p) => T.tables[p.row].filter(([o, n, , , , name]) => {
    const x = [...a.slice(p.offset + o, p.offset + o + n)], y = [...b.slice(p.offset + o, p.offset + o + n)];
    if (x.join() === y.join() || /Output Assign|^Rhythm Set for/.test(name) || (name === 'Arpeggio Style' && y[0] === 128)) return false;
    return !(p.row === 'common' && n === 3 && y[0] && x.join() === '0,15,15');
  }).map((r) => `${p.key}+${r[0]} ${r[5]}`));
  let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const fill = (kind, what) => {
    const d = (kind === 'setup' ? S : Y).init(), put = (o, n, v) => { for (let i = 0; i < n; i++) d[o + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v; };
    if (what !== 'init') for (const p of T.BUILT[kind].parts) {
      for (const [o, n, min, max] of T.tables[p.row]) if (!(p.key === 's' && o === 5)) put(p.offset + o, n, what === 'mix' ? min + rnd(max - min + 1) : what === 'max' ? max : min);
      if (p.row === 'mfx') T.setFx(d, 'mfx', p.offset, what === 'mix' ? rnd(T.MFX.length) : what === 'max' ? T.MFX.length - 1 : 0);
    }
    if (gx && kind === 'setup') for (let i = 0; i < 8; i++) T.mirror(d, i);
    return T.safe(kind, d);
  };

  test(`${id}: identity`, opts, () => { assert.ok(boot().send([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).some((m) => def.identity(Uint8Array.from(m)))); });

  for (const kind of ['system', 'setup']) test(`${id}: whole sends of the ${kind}: the first, the lowest, the highest and mixed values are kept`, opts, () => {
    for (const what of ['init', 'min', 'max', 'mix', 'mix']) { const u = boot(), d = fill(kind, what); send(u, T.write(kind, d, 16)); settle(u); assert.deepEqual(differ(kind, read(u, kind), d), [], what); }
  });

  test(`${id}: every control alone changes its own setting and nothing else`, opts, () => {
    const u = boot(); send(u, T.write('setup', S.init(), 16)); settle(u);
    let d = S.init(), n = 0;
    const last = 'p1', shown = (p) => ({ ...p, ...(p.dynamic?.(d, ctx, p) ?? {}) });
    const picks = S.params.filter((p) => !p.hidden && !p.fxKind && p.fxParam === undefined && !['tune_part', 'Rhythm set'].includes(p.key) && p.label !== 'Rhythm set' && !(/^p\d/.test(p.section) && p.section !== last) && !(/^x\d/.test(p.section) && p.section !== 'x1') && !(/^f[1-3]/.test(p.section)) && !(p.section === 'tuning' && p.offset % 28) && !['Channel', 'Receive volume', 'Receive pan', 'Volume', 'Plays part', 'Group'].includes(p.label) && !/^Multi-effect \d type$/.test(p.label));
    for (const p of picks) {
      const q = shown(p); if (q.hidden) continue;
      const v = q.options ? q.options[rnd(q.options.length)][0] : q.max; const e = d.slice(); writeParam(e, p, v); p.after?.(e, v);
      const m = p.send(v, ctx, e); if (!m.length) continue;
      d = e; send(u, m); n++;
    }
    settle(u); assert.ok(n > (small ? 130 : 180), n); // GX: a pattern brings the tone of the rhythm part, and a zone that goes off takes the control zone with it
    assert.deepEqual(differ('setup', read(u, 'setup'), d).filter((s) => !(gx && /^(t9\+|c\+202 )/.test(s))), []);
  });

  test(`${id}: every effect type goes out with its first values, and the unit keeps them all`, opts, () => {
    const u = boot(); send(u, T.write('setup', S.init(), 16)); settle(u);
    const wrong = []; let n = 0;
    for (const [kind, types] of [['mfx', T.MFX], ['chorus', T.CHORUS], ['reverb', T.REVERB]]) {
      const b = T.blockOf(kind), type = S.params.find((p) => p.fxKind === kind);
      for (let t = types.length - 1; t >= 0; t--) {
        const d = S.init(); writeParam(d, type, t); type.after(d, t); send(u, type.send(t, ctx, d));
        const got = b.pieces.flatMap(([a, len]) => ask(u, b.address + a, len)).flatMap((m) => [...parseDt1(m, T.MODEL).data]); n++;
        if (got.join() !== [...d.slice(b.offset, b.offset + b.size)].join()) wrong.push(`${kind} ${t} ${types[t][0]}`);
      }
    }
    assert.ok(n > 145, n); assert.deepEqual(wrong, []);
  });

  test(`${id}: stored sounds are selected and read, every value has a place in the editor, and a read sound goes back the same`, opts, () => {
    const u = boot(), names = [];
    for (const [bank, i] of gx ? [[0, 0], [0, 41], [0, 99]] : [[2, 0], [2, 120], [1, 3], [0, 2], [3, 0], [3, 45]]) {
      send(u, S.slots.recall(bank, i, ctx), 2e7); settle(u, 1.4e8);
      const d = read(u, 'setup'); names.push(S.name(d));
      assert.deepEqual([...T.safe('setup', d)], [...d], `${bank} ${i}`);
      if (!gx && bank < 3) assert.equal(S.name(d), S.slots.names(bank)[i]);
      if (!gx && bank === 3) assert.equal(String.fromCharCode(...ask(u, 0x2800 + 16 * i, 16).flatMap((m) => [...parseDt1(m, T.MODEL).data])).trimEnd(), S.name(d));
      send(u, T.write('setup', S.init(), 16)); settle(u); send(u, T.write('setup', d, 16)); settle(u);
      assert.deepEqual(differ('setup', read(u, 'setup'), d), [], `${bank} ${i} again`);
    }
    assert.ok(new Set(names).size > names.length - 2, names.join());
  });

  if (!gx) test(`${id}: "Keep the favorites" stores them: they are there after the unit is switched off and on`, opts, async () => {
    const u = boot(), q = Y.params.filter((p) => p.label === 'Button 1' && /^Bank/.test(p.group))[0], d = Y.init(), sent = [];
    writeParam(d, q, 2017); send(u, q.send(1, ctx, d)); u.b.run(1e8);
    await Y.actions[0].run({ ctx, confirm: async () => true, send: async (m) => { sent.push(m); } }); send(u, sent); u.b.run(3e8);
    const b = tool.board(id); b.flash.m.set(u.b.flash.m); b.reset(); b.run(1.2e9); b.midi.out.length = 0;
    const got = b.send(Array.from(rq1(T.MODEL, 16, intToAddr(q.address), 4)), { quiet: 8e6, max: 5e8 }); assert.deepEqual([...got].slice(11, 15), [2, 0, 1, 1]);
  });

  test(`${id}: a whole message with a wrong header or sum changes nothing and gets no answer`, opts, async () => { const u = boot(); await headerCheck({ model: T.MODEL, obj: S, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'] /* its OS does not look at the sum */, send: (m) => u.send(Array.from(m), 1e7) }); });
}
