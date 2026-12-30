// The Roland RD-800, RD-2000 and RD-2000 EX editors against the units' own OS: both processors of each run in tools/roland/rd/rd800.mjs, messages go in and out by the MIDI sockets.
// RD800_ONLY=rd800|rd2000|rd2000ex: one of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../js/core/midi/roland.js';
import { valueText } from '../js/devices/defs/roland-rd800-texts.js';
import rd800 from '../js/devices/defs/roland-rd800.js';
import rd2000 from '../js/devices/defs/roland-rd2000.js';
import rd2000ex from '../js/devices/defs/roland-rd2000ex.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';
import { change } from './helpers/app-order.js';

const tool = await import('../tools/roland/rd/rd800.mjs').catch(() => null);
const gen = await import('../tools/roland/rd/gen800.mjs').catch(() => null);
const messages = (a) => { const l = []; let m = null; for (const v of a) { if (v >= 0xf8) continue; if (v === 0xf0) m = []; m?.push(v); if (v === 0xf7 && m) { l.push(m); m = null; } } return l; };
for (const [id, def] of [['rd800', rd800], ['rd2000', rd2000], ['rd2000ex', rd2000ex]].filter(([id]) => !process.env.RD800_ONLY || process.env.RD800_ONLY === id)) {
  const opts = { skip: tool?.haveRd800(id) ? false : 'needs the OS images under re/roland/sn' }, N = def._test.UNIT.N;
  const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, [S, Y] = def.objects;
  let u = null, fresh = null;
  const boot = () => { if (!u) { u = tool.boot(id); fresh = tool.freeze(u); } else tool.thaw(u, fresh); return u; };
  const list = (m) => (!m?.length ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]), own = (l) => l.map((m) => Uint8Array.from(m)).filter((m) => m[6] === 0x12);
  const ask = (o) => (o === S ? def.requests[0] : def.requests[1]).bytes(ctx);
  /** Requests at MIDI speed with 20 ms between them, as a dump of the editor sends them; writes without a pause, to the RD-2000 at more than twice that speed, to the RD-800 as fast as the editor sends by USB (at twice the MIDI speed it loses some). */
  const send = (l, rest = 0) => {
    const port = u.c.scif[5]; l = list(l); port.out.length = 0;
    for (const m of l) { const ask = m[6] === 0x11; port.gap = ask || id === 'rd800' ? (ask ? 64000 : 42000) : 28000; port.in.push(...m); u.run(m.length * port.gap + (ask ? 4e6 : 0)); }
    const want = l.filter((m) => m[6] === 0x11).length, have = () => port.out.reduce((n, v) => n + (v === 0xf7), 0); for (let n = 0, a = -1; have() < want && have() !== a; n++) { a = have(); u.run(1e7); }
    const out = port.out.slice(); port.out.length = 0;
    if (rest) u.run(rest); port.gap = 64;
    return messages([...out, ...port.out]).map((m) => Uint8Array.from(m)).filter((m) => m[6] === 0x12);
  };
  const read = (o) => { const l = send(ask(o)); let d = o.init(), n = 0; for (const m of l) { const p = parseDt1(m, T.MODEL), x = o.receive(m, d, ctx); assert.ok(p.ok); if (x) { d = x; n += p.data.length; } } assert.equal(l.length, def.fullDump[o === S ? 0 : 1].expect); assert.equal(n, T.BUILT[o.key].parts.reduce((s, p) => s + p.size, 0), `${o.key}: all bytes`); return d; };
  const name = (o, i, d) => { const p = o.params.find((x) => i >= x.offset && i < x.offset + (x.nibbles || x.size || 1)); return p ? `${p.section}/${p.group}/${p.label} [${p.key}]${p.fxParam !== undefined ? ` of ${(({ mfx: T.MFX, delay: T.DELAY, reverb: T.REVERB })[p.fx][p.fx === 'mfx' ? d[p.fxBase + 1] * 16 + d[p.fxBase + 2] : d[p.fxBase + { delay: 2, reverb: 0 }[p.fx]]] ?? ['?'])[0]}` : ''}` : i; };
  const differ = (o, a, b, skip = () => false) => [...a].flatMap((v, i) => (v === b[i] || skip(i) ? [] : [`${name(o, i, b)}: ${v}/${b[i]}`]));
  /** The bytes that the unit fills from the tone. */
  const filled = (i) => T.BUILT.setup.parts.some((p) => p.row === 'internal' && i >= p.offset + T.TONE_FROM && i < p.offset + T.TONE_TO);
  /** A place of an effect that its type does not use: the unit leaves what was there. */
  const unused = (o, d, i) => o.params.some((p) => (p.fxParam !== undefined || p.fxAssign) && i >= p.offset && i < p.offset + (p.nibbles ?? 1) && p.dynamic(d).hidden);
  let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const look = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), get = (p, d) => { if (p.get) return p.get(d); let v = 0; for (let i = 0; i < (p.nibbles ?? 1); i++) v = v * 16 + d[p.offset + i]; return v - (p.bias ?? 0); };
  const write = (d, p, v) => { if (p.set) p.set(d, v); else if (p.nibbles) for (let i = 0; i < p.nibbles; i++) d[p.offset + i] = ((v + (p.bias ?? 0)) >> (4 * (p.nibbles - 1 - i))) & 15; else d[p.offset] = v; p.after?.(d, v, ctx); };
  const values = (q) => (q.options ? q.options.map(([v]) => v) : [q.min, q.max, q.min + rnd(q.max - q.min + 1)]);
  const shown = (o) => o.params.filter((p) => !p.hidden && !p.readOnly);
  const random = (o, what) => { const d = o.init(); for (const p of shown(o)) { if (what === 'mix' && p.section === 'voicing' && p.key === 'note_zone') { write(d, p, rnd(4)); continue; } const q = look(p, d); if (q.hidden) continue; const v = values(q); write(d, p, what === 'mix' ? v[rnd(v.length)] : what === 'min' ? v[0] : q.options ? v.at(-1) : v[1]); } return T.safe(o.key, d); };

  test(`${N}: the identity, and one answer to every request of the editor`, opts, () => {
    boot();
    const l = u.send([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).map((m) => Uint8Array.from(m)), others = [rd800, rd2000, rd2000ex].filter((o) => o !== def);
    assert.ok(l.some((m) => def.identity(m))); assert.ok(!l.some((m) => others.some((o) => o.identity(m))));
    for (const o of [S, Y]) { const d = read(o); assert.deepEqual(differ(o, d, T.safe(o.key, d), (i) => unused(o, d, i)), [], `${o.key}: every value of the unit is one the editor knows`); }
  });

  if (id === 'rd800') test(`${N}: reading what plays keeps the edits in the unit`, opts, async () => {
    boot(); const x = random(S, 'max'); send(T.write('setup', x, 0x10), 3e7); const api = { ctx, g: { client: { request: async (m, o) => { for (const raw of send([m])) o.collect({ raw }, raw); } } }, send: async (m) => { send([m]); } };
    const d = await S.fetch(api); u.run(3e7);
    for (const y of [d, read(S)]) { y.set(x.slice(-2), y.length - 2); assert.deepEqual(differ(S, y, x, filled), []); }
  });
  for (const o of [S, Y]) for (const what of ['min', 'max', 'mix', 'mix 2', 'init']) test(`${N}: a whole send (${o.key}, ${what}) is kept as sent`, opts, () => {
    boot(); seed = what === 'mix 2' ? 99 : 11;
    const x = what === 'init' ? T.safe(o.key, o.init()) : random(o, what.slice(0, 3));
    send(T.write(o.key, x, 0x10), 3e7);
    const back = read(o); if (o === S) back.set(x.slice(-2), back.length - 2);
    assert.deepEqual(differ(o, back, x, o === S ? filled : undefined), []);
  });
  test(`${N}: an effect type chosen on the page goes out with its first values, and the unit then holds what the page shows`, opts, () => {
    // The RD-800 loads a tone again when its number is read: its next answer has the tone's effects and designer values, not the edits. No loss by the whole send (its first
    // answer is as sent), no value that the unit refuses: so the setup goes out again after each reading, as readBack of the editor does it.
    boot(); const d = T.safe('setup', S.init()), wrong = [], put = () => send(T.write('setup', d, 0x10), 3e7); let n = 0; put();
    for (const pick of [(l) => l[1], (l) => l[l.length >> 1], (l) => l.at(-2)]) { // every effect gets its type, then the whole setup is read
      for (const p of S.params.filter((q) => q.fxKind && !q.hidden)) if (change(S, p, pick(look(p, d).options.map(([v]) => v)), d, ctx, (m) => send([m], 3e6))) n++;
      const back = read(S); back.set(d.slice(-2), back.length - 2); wrong.push(...differ(S, back, d, (i) => filled(i) || unused(S, d, i))); if (id === 'rd800') put();
    }
    assert.ok(n > 8, n); assert.deepEqual(wrong.slice(0, 12), []);
  });
  test(`${N}: every effect type has the settings, ranges, first values and texts of the unit's own pages`, opts, () => {
    const b = tool.boards(id).c, os = { id, b }, [a, d, r] = gen.AT[id].counts, flat = (x) => String(x).toLowerCase().replace(/msec/g, 'ms').replace(/deg/g, '°').replace(/cents/, 'cent').replace(/([a-z:])0+(?=\d)/g, '$1').replace(/[\s+]/g, '').replace(/^(\d{4,})hz$/, (_, x) => `${x / 1000}khz`).replace(/\.0+(?=\D|$)/, '');
    let texts = 0;
    for (const [kind, first, count] of [['mfx', 0, a], ['delay', a, d], ['reverb', a + d, r]]) for (let t = 0; t < count; t++) {
      if (kind !== 'mfx' && !t) continue; // OFF
      const { name: osName, all } = gen.typeOf(os, first + t), data = S.init(), base = T.blockOf(kind).offset; T.setFx(data, kind, base, t);
      const slots = S.params.filter((p) => p.fx === kind && p.fxBase === base), used = new Set();
      for (const p of kind === 'mfx' ? all.slice(4) : all) {
        if (/^(_|!\(dummy\))$/.test(p.name)) continue;
        const k = (p.place - (kind === 'mfx' ? 7 : 3)) / 4, param = slots[k], sync = T.typesOf[kind][t].at(-1)[k][5]; used.add(k); assert.equal(get(param, data), p.def, `${osName} ${p.name}`);
        const x = data.slice(); if (sync) write(x, slots[sync[0]], sync[1]);
        const q = look(param, x); assert.ok(!q.hidden, `${osName} ${p.name}`); assert.deepEqual([q.min, q.max], [p.min, p.max], `${osName} ${p.name}`);
        for (const v of new Set([p.min, p.max, p.def, p.min + rnd(p.max - p.min + 1), p.min + rnd(p.max - p.min + 1)])) {
          const raw = gen.textOf(os, p.id, v).replace(/\(.*\)$/, ''), mine = q.options ? q.options.find(([o]) => o === v)?.[1] : q.format ? q.format(v) : String(v); texts++;
          if (/\(sync sw\)$/.test(p.name)) assert.equal(mine === 'Note', v === 1, `${osName} ${p.name}`);
          else assert.ok(mine === valueText(raw) || flat(mine) === flat(raw) || (/^[LR]\d+$/.test(raw) && flat(mine).replace(/[lr]/, '') === flat(raw).slice(1)), `${osName} ${p.name} ${v}: ${mine} / ${raw}`);
        }
      }
      for (const [k, p] of slots.entries()) if (!used.has(k)) assert.ok(look(p, data).hidden, `${osName} ${k}`);
    }
    assert.ok(texts > 2000, `${texts} texts`);
  });
  test(`${N}: a program change selects each stored sound, and it is loaded when the editor asks for it`, opts, () => {
    const ms = (n) => n * 2e5, step = (def.fullDump.length - 2) / (id === 'rd800' ? 200 : 300), at = (n) => def.fullDump[2 + n * step].bytes({ ...ctx, data: { system: Y.init() }, loaded: new Set() });
    boot(); u.c.scif[5].gap = 64; const names = new Map(), picks = id === 'rd800' ? [1, 128, 199] : [1, 299, 127], wait = ms(def.gapAfter([0xc0, 0]));
    for (const n of picks) {
      const m = at(n), change = m.filter((x) => x[0] < 0xf0), asked = m.filter((x) => x[0] === 0xf0); assert.equal(change.length, 3);
      u.c.scif[5].in.push(...change.flat()); u.run(wait);
      const [first] = send([asked[0]]), slot = id === 'rd800' ? send([rq1(T.MODEL, 0x10, [0, 0, 0, 0x19], 3)])[0].slice(11) : [84, 64 + (n >> 7), n & 127]; // the RD-2000 does not tell its number
      assert.deepEqual([...slot.slice(0, 3)], [84, 64 + (n >> 7), n & 127], `sound ${n} is selected`);
      const soon = [first, ...send(asked.slice(-3))]; u.run(ms(500)); const late = send([asked[0], ...asked.slice(-3)]);
      assert.deepEqual(soon.map((x) => [...x]), late.map((x) => [...x]), `sound ${n} is loaded in time`); names.set(n, String.fromCharCode(...first.slice(11, 27)));
    }
    if (process.env.RD800_SHOW) console.log(id, [...names]);
    assert.ok(new Set(names.values()).size > 1, 'they are not one and the same');
  });
  if (id !== 'rd800') test(`${N}: the V-Piano tones and the expansions`, opts, () => {
    boot(); u.c.scif[5].gap = 64000; const z = T.BUILT.setup.parts.find((p) => p.row === 'internal'), t = S.params.find((p) => p.key === 'p0_tone' || (p.section === 'p0' && p.group === 'Tone' && p.label === 'Tone'));
    const sound = (v) => { const d = S.init(); T.tonePut(d, z.offset, v); send([list(t.send(v, ctx, d))[0]], 3e7); return send([rq1(T.MODEL, 0x10, intToAddr(z.address + T.TONE_FROM), 3)])[0].slice(11, 14).join(); };
    const own = T.TONES.filter((x) => x.v >= 2048 && x.v < 2176).map((x) => sound(x.v)); assert.equal(own.length, 17); assert.equal(new Set(own).size, 17); assert.equal(sound(2065), own.at(-1), 'no more than 17');
    // without the waves of an expansion the unit keeps the tone before
    for (const v of [2176, 2192, 2304]) assert.equal(sound(v), own.at(-1), String(v));
  });
  test(`${N}: whole messages with a wrong header are ignored`, opts, async () => {
    boot(); u.c.scif[5].gap = 64000; await headerCheck({ model: T.MODEL, obj: Y, lax: NO_SUM, ctx, send: (m) => u.send(Array.from(m), 2e7) });
  });
}
