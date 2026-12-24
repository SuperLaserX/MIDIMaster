// Demo mode: a 3rd Wave or 8M in memory, answering as the MIDI specification says. Not the unit's own program.

import * as X from './groove-3rdwave-codec.js';

const { C, P, U, A, S } = X;
const TABLES = { [P]: ['Bright sweep', 'Organ bars', 'Hollow reed', 'Bell edge', 'Digital choir'], [U]: ['Slow vowel', 'Glass bow', 'Metal rows', 'Pulse walk'], [S]: ['Choir ah', 'Felt keys', 'Bowed bass'] };
const COUNTS = { [P]: 34, [U]: 24, [A]: 7, [S]: 3 };
const NAMES = ['Glass sweep', 'Soft pad', 'Sync lead', 'Round bass', 'Slow choir', 'Bell stack', 'Split keys'];

export function demoProgram(b, n) {
  const k = 100 * b + n, kind = k % NAMES.length;
  const d = X.initProgram();
  X.setName(d, `${NAMES[kind]} ${Math.floor(k / NAMES.length) + 1}`);
  const s = (num, v, p = 0) => X.put(d, num, v, p);
  s(102, (kind % 2 ? U : P) << 7 | (k % 20)); s(103, kind === 3 ? A << 7 | 2 : S << 7 | (k % 3)); s(256, kind > 2 ? 90 : 0); s(103 + 1, A << 7 | (k % 7)); s(257, kind > 4 ? 60 : 0);
  s(283, 50 + (k * 7) % 70); s(284, 20 + (k * 5) % 50); s(129, 127 + 40); s(118, kind === 1 ? 70 : 4); s(126, 20 + (k % 40)); s(332, 100);
  [30, 55, 20, 40, 10, 0].forEach((v, i) => { s(134 + 3 * i, 20 + 10 * i); s(265 + 3 * i, v); });
  s(230, 1); s(231, 11); s(327, 45); s(226, kind === 1 ? 1 : 0); s(227, 3);
  s(181, 16); s(197, 26); s(296, 127 + 30);
  if (kind === 6) { s(55, 1); s(58, 60); s(61, 1); s(62, 2); }
  if (kind === 5) s(61, 3);
  s(371, (2 << 8) | 0); s(372, (1 << 8) | 1);
  // a small sequence in pattern 1
  const ev = [60, 64, 67, 72].flatMap((note, i) => [note, 100, 0, 0, 0, i * 2, 0, 1, X.NOTE_EVENT, 1, 0].flatMap((v, j) => { const num = X.EVENT[j]; return [num >> 7, num & 127, v >> 7, v & 127]; }));
  const out = new Uint8Array(d.length + ev.length); out.set(d); out.set(ev, d.length);
  return out;
}
const wave = (type, n) => { const len = X.frameLength(type); return Array.from({ length: X.FRAMES }, (_, f) => Float32Array.from({ length: len }, (_x, i) => { const t = (2 * Math.PI * i) / len; return 0.6 * Math.sin(t) + (0.35 * f / 63) * Math.sin((2 + (n % 6)) * t); })); };
const sample = (name, root, low, high) => ({ name, rate: 44100, start: 0, end: 4410, loopStart: 441, loopEnd: 4000, crossfade: 0, volume: 1, pitch: 0, root, low, high, loop: 1, crossfadeType: 0, depth: 2, data: Int16Array.from({ length: 4411 }, (_, i) => 12000 * Math.sin((2 * Math.PI * i * 440 * 2 ** ((root - 69) / 12)) / 44100)) });

export function simulate(model) {
  const M = X.messages(model);
  const programs = new Map(), tables = new Map(), names = new Map(), slots = new Map();
  const counts = { ...COUNTS };
  for (const t of [P, U, S]) for (let i = 0; i < counts[t]; i++) names.set(`${t}:${i}`, `${TABLES[t][i % TABLES[t].length]}${i >= TABLES[t].length ? ` ${Math.floor(i / TABLES[t].length) + 1}` : ''}`);
  for (let i = 0; i < counts[S]; i++) slots.set(i, [sample('Low', 48, 0, 59), sample('High', 72, 60, 127)]);
  const get = (b, n) => { const k = 100 * b + n; if (!programs.has(k)) programs.set(k, demoProgram(b, n)); return programs.get(k); };
  const st = { bank: 0, n: 0, edit: Uint8Array.from(get(0, 0)), global: X.initGlobal(), get, programs, tables, names, slots, counts, mask: 1, loading: null, free: 1500000 };
  const open = (b, n) => { st.bank = b; st.n = n; st.edit = Uint8Array.from(get(b, n)); };
  const nrpn = { hi: 0, lo: 0, msb: 0 };
  function channel(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { if (raw[1] < X.SLOTS) open(st.bank, raw[1]); return null; }
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const [, c, v] = raw;
    if (c === 32) { if (v < X.BANKS) st.bank = v; } else if (c === 99) nrpn.hi = v; else if (c === 98) nrpn.lo = v; else if (c === 6) nrpn.msb = v; else if (c === 38) {
      let n = (nrpn.hi << 7) | nrpn.lo; const value = (nrpn.msb << 7) | v;
      const own = X.get(st.global, 462);
      if (!X.isGlobal(n) && X.get(st.global, 447) !== 2) return null;
      if (n === 0) { st.mask = value & 15; return null; }
      if (X.isGlobal(n)) { X.put(st.global, n, value); return null; }
      let mask = own ? 1 : st.mask;
      if (n >= 1000) { mask = 1 << Math.floor(n / 1000); n %= 1000; }
      if (X.isPart(n)) { for (let p = 0; p < X.PARTS; p++) if (mask & (1 << p)) X.put(st.edit, n, value, p); } else X.put(st.edit, n, value);
    }
    return null;
  }
  function handle(raw) {
    raw = Uint8Array.from(raw);
    if (raw[0] !== 0xf0) return channel(raw);
    if (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [Uint8Array.from([0xf0, 0x7e, raw[2], 6, 2, ...X.FAMILY, model, 0, 0, 0, 2, 0, 0xf7])];
    const m = X.parse(raw);
    if (!m) return null;
    switch (m.id) {
      case C.programReq: case C.programShortReq: return m.bank < X.BANKS && m.n < X.SLOTS ? [M.program(m.bank, m.n, get(m.bank, m.n))] : null;
      case C.editReq: return [M.edit(st.edit)];
      case C.program: programs.set(100 * m.bank + m.n, Uint8Array.from(m.body)); return [M.of(C.programDone, m.bank, m.n)];
      case C.edit: st.edit = X.complete(m.body); return [M.of(C.editDone)];
      case C.nameReq: return [M.of(C.name, m.bank, m.n, Array.from(X.nameOf(get(m.bank, m.n)), (c) => c.charCodeAt(0)))];
      case C.counts: return [M.of(C.countsIs, counts[P], counts[U], counts[A], counts[S])];
      case C.waveNameReq: return names.has(`${m.type}:${m.n}`) ? [M.waveName(m.type, m.n, names.get(`${m.type}:${m.n}`))] : null;
      case C.waveName: names.set(`${m.type}:${m.n}`, m.text); return null;
      case C.waveReq: {
        if (m.type === S) { const list = slots.get(m.n) || []; return [M.multisample(m.n, names.get(`${S}:${m.n}`) ?? '', list.length), ...list.map((s) => M.sample(m.n, s))]; }
        if (m.type !== X.WM && m.n >= counts[m.type]) return null;
        const k = `${m.type}:${m.type === X.WM ? 0 : m.n}`;
        return [M.wave(m.type, m.n, names.get(k) ?? 'Wave Maker', X.framesTo(tables.get(k) ?? wave(m.type, m.n)))];
      }
      case C.wave: {
        if (m.type !== X.WM && m.n > counts[m.type]) return null;
        const k = `${m.type}:${m.type === X.WM ? 0 : m.n}`;
        if (m.type === S) { st.loading = { n: m.n, left: m.count }; slots.set(m.n, []); } else tables.set(k, X.framesFrom(m.bytes, m.type).frames);
        names.set(k, m.text);
        if (m.type !== X.WM) counts[m.type] = Math.max(counts[m.type], m.n + 1);
        return [M.of(C.waveDone, m.type, m.n)];
      }
      case C.sample: slots.get(m.n)?.push(m.sample); st.free -= m.sample.data.length; return [M.of(C.sampleDone)];
      case C.freeReq: { const v = new Uint8Array(4); new DataView(v.buffer).setUint32(0, st.free, true); return [M.of(C.free, X.pack(v))]; }
      case C.paramsReq: { const list = slots.get(m.n) || []; return [M.params(m.n, list.length), ...list.map((s) => M.sampleParams(s))]; }
      case C.params: st.loading = { n: m.n, at: 0 }; return [M.of(C.paramsReady)];
      case C.sampleParams: { const s = slots.get(st.loading?.n)?.[st.loading.at++]; if (s) { const { little: _l, ...x } = m.sample; Object.assign(s, x); } return [M.of(C.sampleParamsDone)]; }
      case C.globalReq: return [M.of(C.global, st.global)];
      case C.screenReq[0]: return model === 1 ? [M.of(C.screen[0], Array.from(`PROGRAM ${X.slotLabel(st.bank, st.n)}`, (c) => c.charCodeAt(0)))] : null;
      case C.screenReq[1]: return model === 1 ? [M.of(C.screen[1], Array.from(X.nameOf(st.edit), (c) => c.charCodeAt(0)))] : null;
      case C.screenReq[2]: return model === 1 ? [M.of(C.screen[2], Array.from(`BPM ${X.get(st.edit, 468) / 10}`, (c) => c.charCodeAt(0)))] : null;
      default: return null;
    }
  }
  return { state: st, handle };
}
