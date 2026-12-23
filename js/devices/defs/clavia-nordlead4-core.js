// Nord Lead 4 generation (Nord Lead A1, Nord Lead 4): the message format and the byte layout the editors work on.
// A program is a stream of bit fields: for each morph source a signed change, then the value. The field tables are the
// OS's own (clavia-nordleada1-data.js); evidence: docs/devices/clavia-nordleada1.md.
//
// Editor data of a program: one byte per field (index: sound id, then effect id), the changes of each morph source (signed
// bytes), a name of 16 characters. Of a performance: two bytes per field, name, then the four slots' programs without names.
//
// The Lead 4 writes the values first and then a short list of the changes in use: field, source, value. Its sources from the
// third on (the Impulse Morphs) hold a new value, not a change: kept here as that value + 1, 0 when not used. The four chord
// fields have 12 bits: their high bytes follow the morphs. Evidence: docs/devices/clavia-nordlead4.md.

export const range = (n) => Array.from({ length: n }, (_, i) => i);
const NAME = 16;
/** A stored sound's name is its file name in the unit: with any other sign the unit drops the sound, and the one that was there. */
const NOT_IN_NAMES = /[^A-Za-z0-9 -]/g;

export function crc(b) {
  let r = 0xffff;
  for (const x of b) { r ^= x << 8; for (let i = 0; i < 8; i++) r = r & 0x8000 ? ((r << 1) ^ 0x1021) & 0xffff : (r << 1) & 0xffff; }
  return r >> 9;
}
const put = (o, v, n) => { for (let i = n - 1; i >= 0; i--) o.push(Math.floor(v / 2 ** i) & 1); };
const take = (s, p, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 2 + (s[p + i] || 0); return v; };
/** Read and write a field of a bit array: the converters of old sounds use these. */
export const getU = (s, p, n) => take(s, p, n);
export const getS = (s, p, n) => { const v = take(s, p, n); return v >= 2 ** (n - 1) ? v - 2 ** n : v; };
export const putU = (s, p, n, v) => { for (let i = 0; i < n; i++) s[p + i] = (v >> (n - 1 - i)) & 1; };
const to7 = (s) => { const o = []; for (let i = 0; i < s.length; i += 7) o.push(take(s, i, 7)); return o; };
const from7 = (b) => { const o = []; for (const x of b) put(o, x, 7); return o; };
const s8 = (v) => (v << 24) >> 24;

/**
 * tables: rows [id, default, max, bits, morph mask, controller]; upgrade(bits, version): an older sound to today's.
 * lists: [[entries, bits of the count, bits of a field id], ...] of the sound and of the effects, where the changes are lists;
 * upgradePerf(bits, version): the performance's own bits, where it has a
 * version of its own (perfVersion).
 */
export function nordFormat({ model, sound, fx, perf, slot = [], version = 7, perfVersion = version, upgrade = null, upgradePerf = null, oldest = 0, clip = {}, lists = null }) {
  const F = [...sound, ...fx], nV = F.length, nS = sound.length, nP = perf.length, nL = slot.length;
  const real = F.map((f) => f[2] > 0 && f[3] > 0), sources = 32 - Math.clz32(Math.max(...F.map((f) => f[4])));
  const morphed = range(nV).filter((i) => F[i][4] && real[i]), width = morphed.length;
  const big = range(nV).filter((i) => F[i][2] > 255);
  const MAX = F.map((f, i) => (big.includes(i) ? 255 : Math.min(127, clip[i] ?? f[2])));
  const absolute = (k) => !!lists && k > 1;
  const morphAt = (i, k) => (real[i] && (F[i][4] >> k) & 1 ? nV + k * width + morphed.indexOf(i) : -1);
  const HIGH = nV + sources * width, BODY = HIGH + big.length, SIZE = BODY + NAME, slotAt = (s) => 2 * (nP + s * nL), PERF_NAME = 2 * (nP + 4 * nL), PERF_SOUND = PERF_NAME + NAME, PERF_SIZE = PERF_SOUND + 4 * BODY;
  const bitCount = (rows) => rows.reduce((n, f) => n + f[3] + range(8).filter((k) => (f[4] >> k) & 1).length * (f[3] + 1), 0);
  const values = (rows) => rows.reduce((n, f) => n + f[3], 0), listBits = ([n, c, id]) => c + n * (id + 12);
  const PROGRAM_BITS = lists ? values(F) + lists.reduce((n, l) => n + listBits(l), 0) : bitCount(F), PERF_BITS = bitCount(perf), SLOT_BITS = bitCount(slot);
  const PARTS = [[0, nS], [nS, nV]];

  const valueOf = (d, i) => (big.includes(i) ? d[HIGH + big.indexOf(i)] * 256 + d[i] : d[i]);
  const setValue = (d, i, v) => { d[i] = v & 255; if (big.includes(i)) d[HIGH + big.indexOf(i)] = v >> 8; };
  /** The changes in use of the sound (part 0) or the effects (part 1): [field id, source, value as the unit has it]. */
  const entries = (d, part) => {
    const [from, to] = PARTS[part], out = [];
    for (let i = from; i < to; i++) for (let k = 0; k < sources; k++) { const at = morphAt(i, k); if (at >= 0 && d[at]) out.push([i - from, k, absolute(k) ? Math.min(MAX[i], d[at] - 1) : s8(d[at])]); }
    return out;
  };
  const listSound = (d, o) => {
    lists.forEach((l, part) => {
      const [from, to] = PARTS[part], [n, cBits, idBits] = l, all = entries(d, part).slice(0, n);
      for (let i = from; i < to; i++) if (F[i][3]) put(o, real[i] ? Math.min(big.includes(i) ? F[i][2] : MAX[i], valueOf(d, i)) : 0, F[i][3]);
      put(o, all.length, cBits);
      for (const [id, k, v] of all) { put(o, id, idBits); put(o, k, 4); put(o, v & 255, 8); }
      for (let i = all.length; i < n; i++) put(o, 0, idBits + 12);
    });
    return o;
  };
  const listRead = (s, p) => {
    const d = new Uint8Array(BODY);
    lists.forEach(([n, cBits, idBits], part) => {
      const [from, to] = PARTS[part];
      for (let i = from; i < to; i++) { if (real[i]) { const v = take(s, p, F[i][3]); setValue(d, i, v > F[i][2] ? F[i][1] : v); } p += F[i][3]; }
      const count = Math.min(n, take(s, p, cBits)); p += cBits;
      for (let e = 0; e < count; e++) {
        const q = p + e * (idBits + 12), i = from + take(s, q, idBits), k = take(s, q + idBits, 4), v = getS(s, q + idBits + 4, 8), at = i < to && k < sources ? morphAt(i, k) : -1;
        if (at >= 0) d[at] = absolute(k) ? (v < 0 ? 0 : Math.min(MAX[i], v) + 1) : Math.abs(v) > MAX[i] ? 0 : v; // the OS drops a change wider than the value's range
      }
      p += n * (idBits + 12);
    });
    return d;
  };
  /** Changes in use and the most the unit holds, of the sound and of the effects; null where it holds them all. */
  const morphUse = (d) => lists && lists.map(([n], part) => ({ used: entries(d, part).length, most: n }));

  const soundBits = (d, o = []) => {
    if (lists) return listSound(d, o);
    F.forEach((f, i) => {
      for (let k = 0; k < sources; k++) if ((f[4] >> k) & 1) put(o, s8(d[morphAt(i, k)]) & (2 ** (f[3] + 1) - 1), f[3] + 1);
      if (f[3]) put(o, real[i] ? Math.min(MAX[i], d[i]) : 0, f[3]);
    });
    return o;
  };
  // a value out of range becomes the default, as the OS does it
  const readSound = (s, p = 0) => {
    if (lists) return listRead(s, p);
    const d = new Uint8Array(BODY);
    F.forEach((f, i) => {
      for (let k = 0; k < sources; k++) if ((f[4] >> k) & 1) { const v = getS(s, p, f[3] + 1); d[morphAt(i, k)] = Math.abs(v) > 127 ? 0 : v; p += f[3] + 1; }
      if (real[i]) { const v = take(s, p, f[3]); d[i] = v > f[2] ? f[1] : Math.min(MAX[i], v); } p += f[3];
    });
    return d;
  };
  const wide = (d, at) => d[at] * 256 + d[at + 1];
  const rows = (table, d, at, o) => table.forEach((f, i) => { if (f[3]) put(o, f[2] ? Math.min(f[2], wide(d, at + 2 * i)) : 0, f[3]); });
  const readRows = (table, s, p, d, at) => { table.forEach((f, i) => { if (f[2] && f[3]) { let v = take(s, p, f[3]); if (v > f[2]) v = f[1]; d[at + 2 * i] = v >> 8; d[at + 2 * i + 1] = v & 255; } p += f[3]; }); return p; };
  const perfBits = (d) => {
    const o = []; rows(perf, d, 0, o);
    for (let s = 0; s < 4; s++) rows(slot, d, slotAt(s), o);
    for (let s = 0; s < 4; s++) soundBits(d.subarray(PERF_SOUND + s * BODY, PERF_SOUND + (s + 1) * BODY), o);
    return o;
  };
  const readPerf = (s, v) => {
    if (upgradePerf && v < perfVersion) s = upgradePerf(s, v);
    const d = new Uint8Array(PERF_SIZE); let p = readRows(perf, s, 0, d, 0);
    for (let k = 0; k < 4; k++) p = readRows(slot, s, p, d, slotAt(k));
    for (let k = 0; k < 4; k++) { let x = s.slice(p, p + PROGRAM_BITS); if (v < perfVersion) x = upgrade(x, v); d.set(readSound(x), PERF_SOUND + k * BODY); p += PROGRAM_BITS; }
    return d;
  };

  const nameAt = (d, at) => String.fromCharCode(...d.subarray(at, at + NAME)).replace(/\0.*$/s, '').replace(NOT_IN_NAMES, '-').trimEnd();
  const withName = (d, at, t) => { const o = Uint8Array.from(d), text = String(t ?? '').replace(NOT_IN_NAMES, '-'); for (let i = 0; i < NAME; i++) o[at + i] = text.charCodeAt(i) || 0; return o; };

  const message = (id, body) => { const m = [0xf0, 0x33, 0x7f, model, 8, 1, id, ...body]; return [...m, crc(m), 0xf7]; };
  const ask = (id, a = 0, b = null) => message(id, b == null ? [a] : [a, b]);
  const names = (d, at) => [...range(NAME).map((i) => d[at + i] & 127), ...range(NAME).map(() => 0)];
  const bytesOf = (bits) => (bits >> 3);
  /** Edit buffer form: version in the header, the whole stream. Stored form: a version word first, whole bytes only. */
  const build = (id, a, b, d, at, bits) => {
    const v = id > 4 ? perfVersion : version;
    if (id === 2 || id === 6) return message(id, [a, 0, 0x11, v, ...names(d, at), ...to7(bits).slice(0, Math.floor(bits.length / 7))]);
    const s = []; put(s, v, 16); s.push(...bits); s.length = 16 + 8 * bytesOf(bits.length - (bits.length % 8 ? 0 : 8));
    return message(id, [a, b, 0x11, 0, ...names(d, at), ...to7(s)]);
  };
  const encodeProgram = (slotNo, d) => build(2, slotNo, 0, d, BODY, soundBits(d)), encodeStored = (b, i, d) => build(4, b, i, d, BODY, soundBits(d));
  const encodePerf = (d) => build(6, 0, 0, d, PERF_NAME, perfBits(d)), encodeStoredPerf = (b, i, d) => build(8, b, i, d, PERF_NAME, perfBits(d));

  const isOurs = (m) => m[0] === 0xf0 && m[1] === 0x33 && m[3] === model && m[4] === 8 && m[5] === 1 && m[6] >= 1 && m[6] <= 8;
  const isAsk = (m) => isOurs(m) && (m[6] & 1) === 1;
  const longEnough = (m, bits, stored) => m.length >= 45 + Math.floor((bits + (stored ? 8 : 0)) / 7);
  const isProgram = (m) => isOurs(m) && ((m[6] === 2 && longEnough(m, PROGRAM_BITS)) || (m[6] === 4 && longEnough(m, PROGRAM_BITS, true)));
  const isPerf = (m) => isOurs(m) && ((m[6] === 6 && longEnough(m, PERF_BITS + 4 * SLOT_BITS + 4 * PROGRAM_BITS)) || (m[6] === 8 && longEnough(m, PERF_BITS + 4 * SLOT_BITS + 4 * PROGRAM_BITS, true)));
  const isStored = (m) => m[6] === 4 || m[6] === 8;
  const body = (m) => { const s = from7(m.slice(43, -2)); return isStored(m) ? { v: take(s, 0, 16), s: s.slice(16) } : { v: m[10], s }; };
  const versionOf = (m) => body(m).v;
  const newest = (m) => (m[6] > 4 ? perfVersion : version);
  const readable = (v, top) => v === top || (!!upgrade && v < top && v >= oldest);
  const known = (m) => readable(versionOf(m), newest(m));
  const open = (m) => {
    if (crc(m.slice(0, -2)) !== m.at(-2)) throw new Error('This sound is damaged: its check byte is wrong.');
    const r = body(m);
    if (!readable(r.v, newest(m))) throw new Error(`This sound is from another OS version (format ${r.v}); this editor knows ${oldest} to ${newest(m)}.`);
    return r;
  };
  const nameIn = (d, at, m) => { for (let i = 0; i < NAME; i++) d[at + i] = m[11 + i]; return withName(d, at, nameAt(d, at)); };
  const decodeProgram = (m) => { const { v, s } = open(m); const d = new Uint8Array(SIZE); d.set(readSound(v < version ? upgrade(s, v) : s)); return nameIn(d, BODY, m); };
  const decodePerf = (m) => { const { v, s } = open(m); return nameIn(readPerf(s, v), PERF_NAME, m); };

  /** A sound as the unit keeps it (a file's content): version word, then the stream. */
  const fromFile = (kind, b, name) => {
    const o = []; for (const x of b) put(o, x, 8);
    const v = take(o, 0, 16), s = o.slice(16), one = kind === 'program';
    const top = one ? version : perfVersion;
    if (!readable(v, top)) throw new Error(`This sound is from another OS version (format ${v}); this editor knows ${oldest} to ${top}.`);
    if (!one) return withName(readPerf(s, v), PERF_NAME, name);
    const d = new Uint8Array(SIZE); d.set(readSound(v < version ? upgrade(s, v) : s)); return withName(d, BODY, name);
  };

  const initProgram = () => { const d = new Uint8Array(SIZE); F.forEach((f, i) => { if (real[i]) setValue(d, i, f[1]); }); return withName(d, BODY, 'Init'); };
  const initPerf = () => {
    const d = new Uint8Array(PERF_SIZE), one = initProgram().subarray(0, BODY);
    perf.forEach((f, i) => { if (f[2] && f[3]) { d[2 * i] = f[1] >> 8; d[2 * i + 1] = f[1] & 255; } });
    for (let s = 0; s < 4; s++) { slot.forEach((f, i) => { if (f[2]) { d[slotAt(s) + 2 * i] = f[1] >> 8; d[slotAt(s) + 2 * i + 1] = f[1] & 255; } }); d.set(one, PERF_SOUND + s * BODY); }
    return withName(d, PERF_NAME, 'Init');
  };
  /** The program in slot s of a performance; it takes the performance's name and the slot's letter. */
  const slotProgram = (d, s) => { const o = new Uint8Array(SIZE); o.set(d.subarray(PERF_SOUND + s * BODY, PERF_SOUND + (s + 1) * BODY)); return withName(o, BODY, `${nameAt(d, PERF_NAME).slice(0, 14)} ${'ABCD'[s]}`.trim()); };
  const clean = (d) => { const o = Uint8Array.from(d); F.forEach((f, i) => { if (!real[i]) o[i] = 0; else o[i] = Math.min(MAX[i], o[i]); }); for (let k = 0; k < sources; k++) morphed.forEach((f, j) => { const at = nV + k * width + j; if (!((F[f][4] >> k) & 1)) o[at] = 0; else if (absolute(k)) o[at] = Math.min(MAX[f] + 1, o[at]); else if (lists) o[at] = Math.max(-MAX[f], Math.min(MAX[f], s8(o[at]))); else if (o[at] === 0x80) o[at] = 0x81; });
    big.forEach((i, j) => { o[HIGH + j] &= F[i][2] >> 8; });
    if (lists) lists.forEach(([n], part) => { let left = n; const [from, to] = PARTS[part]; for (let i = from; i < to; i++) for (let k = 0; k < sources; k++) { const at = morphAt(i, k); if (at >= 0 && o[at] && left-- <= 0) o[at] = 0; } });
    return withName(o, BODY, nameAt(o, BODY)); };

  // Controllers: a list or range of n+1 values is spread evenly over 0-127 (the OS: floor(cc * (max + 1) / 128)).
  const ccOf = (i) => (F[i][5] >= 0 ? F[i][5] : null);
  const ccTop = (i) => F[i][2] + 1;
  const toCC = (v, n) => Math.min(127, Math.ceil((v * 128) / n));
  const fromCC = (x, n) => Math.floor((x * n) / 128);
  const byCC = new Map(range(nV).filter((i) => ccOf(i) != null).map((i) => [ccOf(i), i]));
  const applyCC = (d, cc, x) => { const i = byCC.get(cc); if (i == null) return false; d[i] = Math.min(MAX[i], fromCC(x, ccTop(i))); return true; };

  return {
    model, version, F, nV, nS, nP, nL, BODY, SIZE, PERF_NAME, PERF_SOUND, PERF_SIZE, PROGRAM_BITS, MAX, morphed, sources, real, slotAt, morphAt, nameAt, withName, ask, encodeProgram, encodeStored, encodePerf, encodeStoredPerf,
    isOurs, isAsk, isProgram, isPerf, isStored, versionOf, known, decodeProgram, decodePerf, fromFile, initProgram, initPerf, slotProgram, clean, ccOf, ccTop, toCC, fromCC, applyCC, soundBits, perfBits, readSound, wide, valueOf, setValue, morphUse, newest, absolute,
  };
}
