// Demo mode of the Akai Z4, Z8 and MPC4000 editors: answers as their OSes do (docs/devices/akai-mpc4000.md).
import * as X from './akai-z48-protocol.js';

const { P, K, Z, M, T, H, g16, p16, g32, p32, gName, pName, encode, decode } = X;
export function simulator(F) {
  const { mpc, setup: S } = F, st = { next: 4, programs: [], multis: [], samples: [], setup: F.initSetup(), cur: { program: 0, multi: 0, sample: 0 } }, give = () => X.handleOf(65536 + 0 * st.next++).map((v, i) => (i ? v : st.next));
  const add = (l, d) => { const h = give(); st[l].push({ h, d }); return h; };
  const wave = (name, len, ch = 1) => { const d = pName(new Uint8Array(X.SAMPLE_SIZE), name), s = (i, v, x = null) => p32(d, H.at(i, x), v); s(0x24, 60); s(0x21, len - 1); s(0x22, len); s(0x38, 1); s(0x44, 1); s(0x50, len); s(0x51, 44100); s(0x52, 16); s(0x55, ch); s(0x31, len - 1, 0); s(0x32, len, 0); s(0x41, len - 1, 0); s(0x42, len, 0); return d; };
  for (const [n, l, c] of [['BASS C2', 44100], ['KICK', 22050], ['SNARE', 18000], ['HAT', 9000], ['PAD ST', 120000, 2]]) add('samples', wave(n, l, c));
  const bass = F.newProgram(2, 'BASS', false, mpc), kit = F.newProgram(1, 'KIT', true, mpc), zone = (d, k, n) => pName(d, n, X.kgAt(k) + Z.at(1, 1)), put = (d, k, i, v, x = null) => p16(d, X.kgAt(k) + K.at(i, x), v);
  zone(bass, 0, 'BASS C2'); zone(bass, 1, 'PAD ST'); put(bass, 0, 5, 59); put(bass, 1, 4, 60); for (const k of [0, 1]) { put(bass, k, 0x20, 3, 0); put(bass, k, 0x21, 62, 0); } zone(kit, 36, 'KICK'); zone(kit, 38, 'SNARE'); zone(kit, 42, 'HAT'); zone(kit, 46, 'HAT'); put(kit, 42, 6, 1); put(kit, 46, 6, 1);
  add('programs', bass); add('programs', kit); const band = F.newMulti(8, 'BAND'); pName(band, 'BASS', X.partAt(0) + T.at(0x0a, 0)); pName(band, 'KIT', X.partAt(1) + T.at(0x0a, 0)); p16(band, X.partAt(1) + T.at(0x10, 0), 9); p16(band, X.fxAt(0, 3), 32); p16(band, X.fxAt(0, 4), 1); [30, 12, 24, 90, 70, 64, 127].forEach((v, i) => p16(band, X.fxAt(0, 5 + i), v)); add('multis', band);
  const typed = (t, v) => [X.typeCode(t), ...encode(t, v)], LIST = { 0x14: 'programs', 0x18: 'multis', 0x1c: 'samples' }, same = (a, b) => a.every((v, i) => v === b[i]);
  const err = (n) => [0x45, n & 127, n >> 7], done = [0x44];
  /** Values of one item asked for, typed; null: refused. */
  function get(u, d, [item, ...a]) {
    const from = (t, b, w) => { const f = t.map.get(item); if (!f) return null; const o = t.at(item, f.n ? a[0] : null); return o < 0 ? null : typed(f.type, f.type === 's' ? gName(d, b + o) : w === 4 ? g32(d, b + o) : g16(d, b + o)); };
    if (u.kind === 'sample') return from(H, 0, 4);
    if (u.kind === 'keygroup' || u.kind === 'zone') return u.kg < X.kgCount(d) ? from(u.kind === 'zone' ? Z : K, X.kgAt(u.kg)) : null;
    if (u.kind === 'program') {
      if (item === 0x09) return typed('w', X.kgCount(d));
      if (item === 0x20) { const k = decode('w', a, 1)[0]; return a[0] < X.PINS && k <= X.kgCount(d) ? [...typed('w', g16(d, P.at(0x21, a[0]))), ...typed('w', g16(d, P.at(0x22, a[0]))), ...typed('sb', X.s8(d[X.levelAt(Math.max(0, k - 1), a[0])]))] : null; } return from(P, 0);
    }
    if (u.kind === 'fx') { const c = a[0]; if (item === 0x50) return typed('sd', a[2] < X.FX_PARAMS ? g16(d, X.fxAt(c, 5 + a[2])) : 0); const i = X.FX_ITEMS.findIndex(([x]) => x === item); return i < 0 || c >= X.FX ? null : typed(X.FX_ITEMS[i][1], g16(d, X.fxAt(c, i))); }
    if (item === 0x0f) return typed('w', X.partCount(d)); if (item === 0x42) return typed('b', X.maskBit(d, a[0], a[1])); if (M.map.has(item)) return from(M, 0); return T.map.has(item) && a[0] < X.partCount(d) ? typed(T.type(item), T.type(item) === 's' ? gName(d, X.partAt(a[0]) + T.at(item, 0)) : g16(d, X.partAt(a[0]) + T.at(item, 0))) : null;
  }
  function set(u, e) {
    if (u.kind === 'program') {
      const [i, ...a] = u.entries[0]; if (i === X.TYPE) { if (a[0] && !X.isDrum(e.d)) { const old = F.kgsOf(e.d), l = Array.from({ length: 128 }, (_, k) => { const x = old[k] ?? F.newKeygroup(k); p16(x, K.at(4), k); p16(x, K.at(5), k); for (let z = 1; z < 5; z++) p16(x, Z.at(7, z), 0); return x; }); e.d = F.joinKg(e.d, l); p16(e.d, P.at(0x0a), 0); p16(e.d, P.at(0x45), 0); } p16(e.d, P.at(X.TYPE), a[0]); return done; }
      if (i === 0x09) { const n = decode('w', a)[0]; if (X.isDrum(e.d)) return err(258); if (n < 1 || n > 128) return err(4); const l = F.kgsOf(e.d).slice(0, n); while (l.length < n) l.push(F.newKeygroup()); e.d = F.joinKg(e.d, l); return done; }
    }
    if (u.kind === 'multi') {
      if (u.entries[0][0] === 0x0f) { const n = decode('w', u.entries[0], 1)[0]; if (n < 1 || n > 128) return err(4); const l = F.partsOf(e.d).slice(0, n); while (l.length < n) l.push(F.newPart(l.length)); e.d = F.joinParts(e.d, l); return done; }
      for (const [i, , ...a] of u.entries) { if (i === 0x0a && a[0] && !st.programs.some((x) => gName(x.d) === decode('s', a)[0])) return err(0); } for (const [i, c, t, v] of u.entries) if (i === 0x42 && t === 4) for (let q = c & 16, n = 0; n < 16; n++) X.setMask(e.d, q + n, 4, v);
    }
    if (u.kind === 'fx') for (const [i, c, , lo, hi] of u.entries) if (i === 0x31) for (let p = 0; p < X.FX_PARAMS; p++) if (lo + 128 * hi !== g16(e.d, X.fxAt(c, 3))) p16(e.d, X.fxAt(c, 5 + p), 0);
    const kgs = u.kind === 'keygroup' && X.isDrum(e.d) ? { ...u, entries: u.entries.filter(([i]) => i !== 4 && i !== 5) } : u, ok = u.kind === 'sample' ? X.setSample(e.d, u) : u.kind === 'multi' || u.kind === 'fx' ? X.setMulti(e.d, u) : X.setProgram(e.d, kgs);
    if (ok && u.kind === 'sample') { const d = e.d, g = (i, x = null) => g32(d, H.at(i, x)), top = g(0x50) - 1; for (const [a, b, n, x, moved] of [[0x20, 0x21, 0x22, null], [0x30, 0x31, 0x32, 0], [0x40, 0x41, 0x42, 0]].map((r) => [...r, u.entries.some(([i]) => i === r[1])])) { let s = Math.min(g(a, x), top), f = Math.min(g(b, x), top); if (s > f) { if (moved) s = f; else f = s; } p32(d, H.at(a, x), s); p32(d, H.at(b, x), f); p32(d, H.at(n, x), f - s + 1); } }
    return ok ? done : err(4);
  }
  function act(b, p) {
    const { sec, item, data } = p, l = LIST[sec];
    if (sec === 4) return item === 0 ? [0x52, 9, mpc ? 1 : 1, mpc ? 71 : 45] : item === 4 ? [0x52, 0, mpc ? 2 : 1] : err(0);
    if (sec === 7 || sec === 0x33) { if (sec === 7 && item === 1) return [0x52, ...typed('s', gName(st.setup))]; const s = S.items.find((x) => x.sec === sec - 1 && x.item === item && (x.index === null || x.index === data[0])); return s ? [0x52, ...typed(s.type, g16(st.setup, s.at))] : err(0); }
    if (sec === 6 || sec === 0x32) { if (sec === 6 && item === 1) { pName(st.setup, decode('s', data)[0]); return done; } if (sec === 6 && item >= 0x20 && item < 0x26) return done; const s = S.items.find((x) => x.sec === sec && x.item === item && (x.index === null || x.index === data[0])); if (!s) return err(0); p16(st.setup, s.at, decode(s.type, data, s.index === null ? 0 : 1)[0]); return done; }
    if (l) {
      const find = (h) => st[l].findIndex((x) => same(x.h, [...h])), one = l.slice(0, -1); if (item === 2) return [0x52, 0x20, ...st[l].flatMap((x) => [4, ...x.h, 8, ...encode('s', gName(x.d))])];
      if (item === 3) { const i = find(data); if (i < 0) return err(257); st.cur[one] = i; return done; }
      if (item === 0x0b) { const i = find(data); if (i < 0) return err(257); const [x] = st[l].splice(i, 1), n = gName(x.d); if (l === 'programs') for (const m of st.multis) for (let q = 0; q < X.partCount(m.d); q++) { const o = X.partAt(q) + T.at(0x0a, 0); if (gName(m.d, o) === n) pName(m.d, '', o); } return done; }
      if (item === 0x0d) { const i = find(data.subarray(0, 4)), n = decode('s', data, 4)[0].trim().slice(0, X.NAME); if (i < 0) return err(257); if (!n || st[l].some((x, k) => k !== i && gName(x.d) === n)) return err(256); const old = gName(st[l][i].d); pName(st[l][i].d, n); if (l === 'samples') for (const { d } of st.programs) for (let k = 0; k < X.kgCount(d); k++) for (let z = 1; z < 5; z++) { const o = X.kgAt(k) + Z.at(1, z); if (gName(d, o) === old) pName(d, n, o); } if (l === 'programs') for (const { d } of st.multis) for (let q = 0; q < X.partCount(d); q++) { const o = X.partAt(q) + T.at(0x0a, 0); if (gName(d, o) === old) pName(d, n, o); } return done; }
      if (item === 0x40 && l !== 'samples') { const n = decode('w', data)[0], name = decode('s', data, 2)[0].trim().slice(0, X.NAME); if (!name || st[l].some((x) => gName(x.d) === name)) return err(256); if (n < 1 || n > 128) return err(4); return [0x52, 4, ...add(l, l === 'programs' ? F.newProgram(n, name, false, mpc) : F.newMulti(n, name))]; }
      if (item === 0x42 && l === 'programs') { const e = st.programs[st.cur.program]; if (!e || X.isDrum(e.d) || X.kgCount(e.d) < 2) return err(258); e.d = F.joinKg(e.d, F.kgsOf(e.d).filter((_, k) => k !== data[0])); return done; }
      if (l === 'samples' && (item === 0x40 || item === 0x41)) return done; return err(0);
    }
    const u = X.unbatch(b); if (!u) return err(0); const e = st[{ sample: 'samples', multi: 'multis', fx: 'multis' }[u.kind] ?? 'programs'].find((x) => same(x.h, u.handle)); if (!e) return err(257);
    if (u.set) return set(u, e); const out = u.entries.map((x) => get(u, e.d, x)); if (out.some((x) => !x)) return err(4); return [0x52, ...out.flat()];
  }
  return { state: st, handle(b) { const p = X.parse(b); if (!p || p.code !== null) return []; const r = act(b, p), u = X.unbatch(b), ref = b.slice(3, 4 + (b[3] >> 5)), first = u ? u.entries[0][0] : p.item, say = (l) => Uint8Array.from([0xf0, 0x47, 0x5f, ...ref, ...l, 0xf7]); return [say([0x4f, p.sec, p.item]), say([r[0], p.sec, first, ...r.slice(1)])]; } };
}
