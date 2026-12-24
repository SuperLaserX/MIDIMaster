// Demo mode of the Akai S5000 / S6000 editor: answers as OS 2.14 does (docs/devices/akai-s5000.md).
import * as X from './akai-s5000-protocol.js';
import { TYPES, SLOT_TYPES, paramCount, defaults } from './akai-s5000-fx.js';
import { FILTERS } from './akai-s5000-params.js';

const { P, K, Z, T, g16, p16, g32, p32, gName, pName, encode, decode } = X;
export function simulator(F) {
  const st = { programs: [], multis: [], samples: [], name: 'AKAI S6000', mode: 1, lock: 0, midi: [], filter: new Set(), clock: null, size: 0, board: true, cur: { programs: 0, multis: 0, samples: 0 } };
  const wave = (name, len, ch = 1) => { const d = pName(new Uint8Array(X.SAMPLE_SIZE), name), s = (k, v) => p32(d, X.sAt(k), v); s('end', len); s('pitch', 60); s('play', 3); s('loopEnd', len); s('channels', ch); s('length', len); s('rate', 44100); return d; };
  for (const [n, l, c] of [['BASS C2', 44100], ['KICK', 22050], ['SNARE', 18000], ['HAT', 9000], ['PAD ST', 120000, 2]]) st.samples.push(wave(n, l, c));
  const bass = F.newProgram(2, 'BASS'), kit = F.newProgram(3, 'KIT'), k16 = (d, k, i, v, n = null) => p16(d, X.kgAt(k) + K.at(i, n), v);
  pName(bass, 'BASS C2', X.zoneAt(0, 1)); pName(bass, 'PAD ST', X.zoneAt(1, 1)); k16(bass, 0, 5, 59); k16(bass, 1, 4, 60); k16(bass, 0, 0x21, 62); k16(bass, 0, 0x22, 4); k16(bass, 0, 0x37, 30);
  ['KICK', 'SNARE', 'HAT'].forEach((n, k) => { pName(kit, n, X.zoneAt(k, 1)); k16(kit, k, 4, [36, 38, 42][k]); k16(kit, k, 5, [36, 38, 46][k]); }); st.programs.push(bass, kit);
  const band = F.newMulti(32, 'BAND'); pName(band, 'BASS', X.partAt(0)); pName(band, 'KIT', X.partAt(1)); p16(band, X.partAt(1) + T.at(0x10), 9); p16(band, X.partAt(0) + T.at(0x16), 1); p16(band, X.partAt(0) + T.at(0x17), 40); p16(band, X.fxAt(0, 2, 1), 1); st.multis.push(band);
  const err = (n) => [0x45, n >> 7, n & 127], done = [0x44], ok = (v) => [0x52, ...v], names = (l) => (l.length ? ok(l.flatMap((d) => encode('t', gName(d)))) : err(4)), LIST = { 0x0a: 'programs', 0x0c: 'multis', 0x0e: 'samples' };
  const taken = (l, name, not) => st[l].some((d, i) => i !== not && gName(d).toLowerCase() === name.toLowerCase()), bad = (s) => /[/:*"<>?|\\]/.test(s);
  /** A solo mutes the others for as long as it is on. */
  const mutes = (d) => { const n = X.partCount(d), solo = (i) => g16(d, X.partAt(i) + T.at(0x12)); const any = Array.from({ length: n }, (_, i) => solo(i)).some(Boolean); return Array.from({ length: n }, (_, i) => (any ? (solo(i) ? 0 : 1) : g16(d, X.partAt(i) + T.at(0x11))) | (solo(i) << 1)); };
  function get(kind, d, kg, [item, ...a]) {
    const from = (t, o, n) => { const f = [...t.map.values()].find((x) => x.get === item); if (!f) return null; if (f.type === 'u') return Array.from({ length: 12 }, (_, i) => encode('s', g16(d, f.at + 2 * i))).flat(); const at = t.at(f.item, f.nums ? n : null); return at < 0 ? null : encode(f.type, g16(d, o + at)); };
    if (kind === 'zone') { const o = X.zoneAt(kg - 1, a[0]); if (item === 0x2d && X.zoneSolo(d, kg - 1)) return [g16(d, o + Z.at(0x0e)) ? 0 : 1]; return item === 0x21 ? encode('t', gName(d, o) && !st.samples.some((s) => gName(s) === gName(d, o)) ? `?${gName(d, o)}` : gName(d, o)) : from(Z, o); }
    if (kind === 'keygroup') return from(K, X.kgAt(kg - 1), a[0]); if (kind === 'program' || kind === 'programOne') return item === 0x13 ? encode('t', gName(d)) : item === 0x14 ? [X.kgCount(d)] : from(P, 0, a[0]);
    if (kind === 'sample') { const g = (...l) => l.flatMap((k) => (X.SAMPLE_ITEMS[k] ? encode(X.SAMPLE_ITEMS[k][1], g32(d, X.sAt(k)) | 0) : encode(k === 'type' || k === 'channels' ? 'b' : 'l', g32(d, X.sAt(k))))); return item === 0x4b ? g(...X.SKEYS.slice(0, 8)) : item === 0x34 ? g(...X.SKEYS.slice(8)) : null; }
    if (kind === 'fx') { if (!st.board) return null; const [c, s, i] = a; if (item === 0x21) return [g16(d, X.muteAt(c))]; if (!(s < X.SLOTS[c])) return null; if (item === 0x31 || item === 0x41) return [g16(d, X.fxAt(c, s, item === 0x31 ? 0 : 1))]; return item === 0x51 && i < paramCount(g16(d, X.fxAt(c, s, 0))) ? encode('h', g16(d, X.fxAt(c, s, 2 + i))) : null; }
    const n = X.partCount(d), names_ = () => Array.from({ length: n }, (_, i) => encode('t', gName(d, X.partAt(i)))); if (item === 0x41) return encode('n', g16(d, X.NUMBER_AT)); if (item === 0x44) return [n - 1]; if (item === 0x46) return names_().flat(); if (item === 0x45) return a[0] < n ? names_()[a[0]] : null; if (item === 0x48) return mutes(d);
    if (item === 0x47 && a[0] < n) { const m = mutes(d)[a[0]]; return T.list.map((f) => (f.item === 0x11 ? m & 1 : g16(d, X.partAt(a[0]) + f.at))); } return from(T, X.partAt(a[0]));
  }
  function set(u, l, i) {
    const d = st[l][i], [it, ...a] = u.entries[0];
    if (u.kind === 'programOne' && it === 0x09) return rename(l, i, decode('t', a)); if (u.kind === 'multi' && it === 0x30) return rename(l, i, decode('t', a)); if (u.kind === 'sample' && it === 0x09) return rename(l, i, decode('t', a));
    if (it === 0x08 && ['programOne', 'multi', 'sample'].includes(u.kind)) { const n = gName(d); st[l].splice(i, 1); if (l === 'samples') for (const p of st.programs) each(p, (o) => { if (gName(p, o) === n) pName(p, '', o); }); return done; }
    if (u.kind === 'programOne' && it === 0x0b) { if (X.kgCount(d) + a[0] > X.MAX_KG) return err(2); st[l][i] = F.joinKg(d, [...F.kgsOf(d), ...Array.from({ length: a[0] }, () => F.newKeygroup())]); return done; }
    if (u.kind === 'programOne' && it === 0x0c) { if (a[0] >= X.kgCount(d) || X.kgCount(d) < 2) return err(6); st[l][i] = F.joinKg(d, F.kgsOf(d).filter((_, k) => k !== a[0])); return done; }
    if (u.kind === 'sample') { if (it === 0x0a || it === 0x0b) return done; const key = Object.keys(X.SAMPLE_ITEMS).find((k) => X.SAMPLE_ITEMS[k][0] === it); if (!key) return err(0); point(d, key, decode(X.SAMPLE_ITEMS[key][1], a)); return done; }
    if (u.kind === 'fx') { if (!st.board) return err(2); if (it === 0x30) { const [c, s, t] = a; if (!SLOT_TYPES[c < 2 ? 0 : 1][s]?.includes(t)) return err(2); defaults(t).forEach((v, k) => p16(d, X.fxAt(c, s, 2 + k), v)); } if (it === 0x50) { const [c, s, k] = a, p = TYPES[g16(d, X.fxAt(c, s, 0))]?.params[k]; if (!p) return err(2); p16(d, X.fxAt(c, s, 2 + k), Math.max(p[1], Math.min(p[2], decode('h', a, 3)))); return done; } }
    if (u.kind === 'multi' && it === 0x33) { const n = decode('t', a, 1), p = st.programs.find((x) => gName(x).toLowerCase() === n.toLowerCase()); if (!p) return err(n ? 4 : 1); pName(d, gName(p), X.partAt(a[0])); return done; }
    if (u.kind === 'zone') for (const e of u.entries) if (e[0] === 1) { const s = st.samples.find((x) => gName(x).toLowerCase() === decode('t', e, 2).toLowerCase()); if (s) e.splice(2, e.length, ...encode('t', gName(s))); }
    return (['multi', 'parts', 'fx'].includes(u.kind) ? X.setMulti(d, u) : X.setProgram(d, { ...u, kind: u.kind === 'programOne' ? 'program' : u.kind })) ? done : err(2);
  }
  const each = (d, f) => { for (let k = 0; k < X.kgCount(d); k++) for (let z = 1; z <= X.ZONES; z++) f(X.zoneAt(k, z)); };
  function rename(l, i, name) { if (!name) return err(1); if (bad(name) || taken(l, name, i)) return err(4); const old = gName(st[l][i]), s = name.trimEnd(); pName(st[l][i], s); if (l === 'samples') for (const p of st.programs) each(p, (o) => { if (gName(p, o) === old) pName(p, s, o); }); if (l === 'programs') for (const m of st.multis) for (let q = 0; q < X.partCount(m); q++) if (gName(m, X.partAt(q)) === old) pName(m, s, X.partAt(q)); return done; }
  /** Loops stay inside the sample and at least 16 long; moving a loop's end moves the loop. */
  function point(d, key, v) {
    const g = (k) => g32(d, X.sAt(k)) | 0, s = (k, x) => p32(d, X.sAt(k), x), len = g('length'); if (!/start|end/i.test(key)) { s(key, v); return; }
    const size = g('loopEnd') - g('loopStart'); if (key === 'start') s('start', Math.min(v, g('end') - 128)); else if (key === 'end') s('end', Math.min(v, len)); else if (key === 'loopEnd') { const e = Math.min(v, g('end')); s('loopEnd', e); s('loopStart', Math.max(g('start'), e - size)); } else s('loopStart', Math.max(g('start'), Math.min(v, g('loopEnd') - 16)));
    if (g('start') < 0) s('start', 0); if (g('loopEnd') > g('end')) s('loopEnd', g('end')); if (g('loopStart') > g('loopEnd') - 16) s('loopStart', Math.max(0, g('loopEnd') - 16));
  }
  function act(b, p) {
    const { sec, item, data } = p, l = LIST[sec];
    if (sec === 0x02) { const facts = { 0x00: [2, 14], 0x01: [0], 0x03: encode('t', st.name), 0x04: [1], 0x20: [st.mode], 0x21: [st.lock], 0x30: [98], 0x31: [99], 0x33: encode('l', 1 << 26), 0x34: encode('l', 60 << 20) }; if (item === 0x02) { st.name = decode('t', data).slice(0, X.NAME); return done; } if (item === 0x06) { st.clock = [...data]; return done; } if (item === 0x10) { st.mode = data[0]; return done; } if (item === 0x11) { st.lock = data[0]; return done; } return facts[item] ? ok(facts[item]) : err(0); }
    if (sec === 0x04) { if (item === 6 || item === 7) { if (data[0] >= FILTERS.length || data[1] > 31) return err(2); st.filter[item === 7 ? 'add' : 'delete'](data[0] * 32 + data[1]); return done; } if (item < 1 || item > 7 || data[0] > [0, 1, 2, 31, 127, 1][item]) return err(2); st.midi[item] = data[0]; return done; }
    if (sec === 0x12) return item === 1 ? ok([st.board ? 1 : 0]) : err(0);
    if (l) {
      if (item === (sec === 0x0a ? 0x19 : sec === 0x0c ? 0x51 : 0x12)) return names(st[l]);
      if (sec === 0x0a && (item === 2 || item === 3)) { const n = item === 3 ? data[0] : 1, name = decode('t', data, item - 2).trimEnd(); if (!name || n < 1 || n > X.MAX_KG) return err(1); if (bad(name)) return err(4); if (taken(l, name)) return err(5); st[l].push(F.newProgram(n, name)); return done; }
      if (sec === 0x0c && item === 0x01) { if (!(data[0] < 3)) return err(2); st.size = data[0]; return done; } if (sec === 0x0c && item === 0x02) { const name = decode('t', data).trimEnd(); if (!name) return err(1); if (taken(l, name)) return err(5); st[l].push(F.newMulti(X.PARTS[st.size], name)); return done; } if (sec === 0x0c && item === 0x52) return st[l].length ? ok(st[l].map((d) => X.partCount(d) - 1)) : err(4); return err(0);
    }
    const u = X.unbatch(b); if (!u) return err(0); const list = { sample: 'samples', multi: 'multis', parts: 'multis', fx: 'multis' }[u.kind] ?? 'programs', d = st[list][u.at]; if (!d) return err(4);
    if ((u.kind === 'zone' || u.kind === 'keygroup') && (u.kg < 1 || u.kg > X.kgCount(d))) return err(385); if (u.set) return set(u, list, u.at); const out = u.entries.map((e) => get(u.kind, d, u.kg, e)); return out.some((x) => !x) ? err(2) : ok(out.flat());
  }
  return { state: st, handle(b) { const p = X.parse(b); if (!p || p.code !== null) return []; const u = X.unbatch(b), r = act(b, p), ref = b.slice(3, 5 + (b[3] >> 5)), echo = !u ? p.item : u.kind === 'fx' ? 0 : X.KINDS[u.kind].kg ? u.kg : u.entries[0][0], say = (l) => Uint8Array.from([0xf0, 0x47, 0x5e, ...ref, ...l, 0xf7]); return [say([0x4f, p.sec, echo]), say([r[0], p.sec, echo, ...r.slice(1)])]; } };
}
