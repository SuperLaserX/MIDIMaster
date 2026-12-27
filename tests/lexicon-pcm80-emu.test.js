// The Lexicon PCM 80 (software 1.10) and PCM 81 (1.00) as they are, in an emulator (tools/lexicon/pcm80), with the messages that the editor
// makes: programs, values, texts, patches, stores, settings, maps, chains, and messages with a wrong header. Skipped without the EPROM images.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def80, { _test as T80 } from '../js/devices/defs/lexicon-pcm80.js';
import def81, { _test as T81 } from '../js/devices/defs/lexicon-pcm81.js';
import * as F from '../js/devices/defs/lexicon-pcm80-format.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const D = await import('../tools/lexicon/pcm80/driver.mjs').catch(() => null), QUICK = !process.env.PCM80_ALL, same = (a, b, t) => { const x = [...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} not ${b[i]}`])); assert.equal(x.slice(0, 8).join(', '), '', t); };
const list = (m) => (m == null ? [] : typeof m[0] === 'number' ? [m] : [...m]), O = (def, k) => def.objects.find((o) => o.key === k), P = (o, k) => o.params.find((p) => p.key === k);
for (const [v, def, T] of [[110, def80, T80], [81, def81, T81]]) {
  const skip = !D || !existsSync(D.ROMS[v]) ? 'no EPROM image' : false, m = T.m;
  test(`PCM ${m.key}: its own software takes what the editor sends`, { skip, timeout: 1200000 }, () => {
    const b = D.start(v), ctx = { deviceId: 0 }, slow = m.key === '81' ? 40 : 12, send = (x, run = 6e5) => { const r = D.talk(b, [...x], { wait: 3 }); b.run(run); return r; }, ask = (x) => { for (let i = 0; i < 6; i++) {
      const r = D.talk(b, x, { wait: slow })[0]; if (r && r[4] !== 0x7c) return F.parse(r.filter((q) => q < 0xf8), m); // MIDI clock can stand inside a message
    } return null; }, req = (...a) => ask(F.request(m, 0, ...a)), now = () => req(2, 127, 127).data;
    const o = O(def, 'program'), set = (d, key, x) => { const p = P(o, key) ?? key; writeParam(d, p, x); for (const y of list(p.send(readParam(d, p), ctx, d))) send(y); };
    const text = (cls, i) => { const r = D.talk(b, F.request(m, 0, 0x17, cls, i), { wait: slow })[0]; return String.fromCharCode(...r.slice(7, -1)).replace(/\s+/g, ' ').replace(/\( /, '(').replace('msecs', 'ms').trim(); };
    for (const id of QUICK ? (m.key === '80' ? [0, 1, 4, 7] : [40, 49, 56]) : m.algs) {
      const a = F.ALGO[id], d = F.startProgram(id, `TEST ${id}`); send(F.programMessage(m, 0, d), 1.2e7); same(F.plain(now()), F.plain(d), `${a.name}: whole program`);
      const some = a.used.filter((p, k) => p.label !== 'Link' && p.label !== 'Size' && (k % 9 === id % 9 || p.text < 0)); if (a.size) set(d, o.params.find((p) => p.label === 'Size' && !p.dynamic(d).hidden), 91);
      for (const p of some) { const q = o.params.find((x) => /^v/.test(x.key) && x.offset === F.offsetOf(p.i) && x.label === p.label && !x.dynamic(d).hidden); set(d, q, Math.floor(p.max * 0.37)); assert.equal(text(1, p.i), F.textOf(p, F.valueOf(d, p.i), d), `${a.name} ${p.label}`); }
      const beat = a.used.find((p) => p.beat && p.i > 15), t = o.params.find((x) => /^t/.test(x.key) && x.offset === F.offsetOf(beat.i) - 1 && !x.dynamic(d).hidden), k = t.key.slice(1);
      set(d, 'src2', 11); set(d, 'dst2', beat.i); set(d, 'num2', 3); set(d, t.key, 1); set(d, `e${k}`, 3); set(d, `b${k}`, 5); assert.match(text(1, beat.i), /^3: ?5 /); set(d, 'num2', 2); set(d, 'z2_1', F.ratio(6, 7));
      const wide = a.used.find((p) => p.max > 300 && !p.beat); set(d, 'src5', 255); set(d, 'src5', 1); set(d, 'dst5', wide.i); set(d, 'num5', 3); set(d, 'x5_1', 60); set(d, 'y5_1', 123); set(d, 'soft4', 0x11); set(d, 'x0', 123); set(d, 'x9', 130); set(d, 'adjust', 44); assert.equal(text(2, 0), '163 BPM');
      same(F.plain(now()), F.plain(d), `${a.name}: single changes`);
      if (id === m.algs[0] || id === 40) { // a register, with the memory protection on
        send(F.valueMessage(m, 0, 0, 12, 1)); send(F.programMessage(m, 0, d, m.user, 7), 3e6);
        same(F.plain(req(2, m.user, 7).data), F.plain(d), 'register'); assert.equal(req(0x1a, m.user, 7).name, `TEST ${id}`); send(F.loadMessage(m, 0, 0, 5), 1.2e7); assert.equal(F.nameOf(now()), m.factory[0][5][0]); assert.equal(req(0).banks[m.user], 50);
      }
    }
    const S = O(def, 'settings'), s = req(0x18, 127).data; for (const p of S.params) if (!p.readOnly && ![0, 2, 3, 29, 35, 38, 40].includes(p.n)) { const x = p.n === 21 ? 1 : p.n === 22 ? 3 : p.options ? p.options.map(([q]) => q).filter((q) => q !== readParam(s, p)).at(-1) : p.max - 1; writeParam(s, p, x); send(S.sendParam(p, x, s, ctx)); } same(T.settled(req(0x18, 127).data), T.settled(s), 'settings');
    const keep = Uint8Array.from(s); keep.set([...'MY SETUP '].map((c) => c.charCodeAt(0))); send(S.slots.store(0, 3, ctx, keep)[0], 3e6); same(T.settled(req(0x18, 3).data), T.settled(keep), 'setup');
    const M = O(def, 'maps'), map = Uint8Array.from([...req(3, 0).data, ...req(3, 1).data]); for (const [k, x] of [['m0p3', m.user << 7 | 7], ['m1p127', 2 << 7 | 49]]) { const p = P(M, k); writeParam(map, p, x); for (const y of p.send(x, ctx, map)) send(y); } same(req(3, 0).data, map.slice(0, 256)); same(req(3, 1).data, map.slice(256)); map[20] = 1; map[21] = 33; for (const y of M.sendAll.build(map, ctx)) send(y, 3e6); same(req(3, 0).data, map.slice(0, 256));
    const C = O(def, 'chains'), c = Uint8Array.from(req(5, 0).data); for (const [k, x] of [['c0s0', 5], ['c9s9', 1 << 7 | 2]]) { const p = P(C, k); writeParam(c, p, x); for (const y of p.send(x, ctx, c)) send(y); } same(req(5, 0).data, c); for (let q = 20; q < 40; q += 2) { c[q] = 0; c[q + 1] = 127; } for (const y of C.sendAll.build(c, ctx)) send(y, 2e6); same(req(5, 0).data, c, 'chains');
    // The PCM 81 also takes the changes that a PCM 80 sends (07).
    const good = F.valueMessage(m, 0, 2, 0, 200), was = req(0x0b, 2, 0).value; for (const [i, x] of [[1, 7], [2, m.product ^ 1], [2, 6], [3, 5]]) { const y = [...good]; y[i] = x; send(y); assert.equal(req(0x0b, 2, 0).value, was, `header byte ${i}`); } send(good); assert.equal(req(0x0b, 2, 0).value, 200); const id = D.talk(b, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { wait: slow }).map((r) => r.filter((q) => q < 0xf8))[0]; assert.equal(def.identity(id), true);
  });
}
