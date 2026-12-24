// Demo mode: a Waldorf M in memory, answering as its own program does (tests/waldorf-m-emu.test.js).

import * as X from './waldorf-m-codec.js';

const { ID } = X;
const rename = (d, text) => { for (let i = 0; i < X.NAME; i++) d[i] = text.charCodeAt(i) || 32; return d; };
const KINDS = [
  // name, values
  ['Glass sweep', { 30: 0, 43: 0, 31: 8, 33: 40, 69: 90, 72: 20, 97: 60, 16: 6 }],
  ['Soft pad', { 30: 27, 43: 16, 94: 70, 97: 80, 69: 60, 71: 20, 161: 30, 16: 9 }],
  ['Sync lead', { 30: 28, 43: 28, 28: 1, 201: 1, 179: 1, 180: 30, 69: 80, 72: 30 }],
  ['Fold bass', { 200: 2, 206: 4, 210: 3, 207: 70, 14: -1, 0: -1, 69: 40, 72: 45, 110: 40, 111: 20 }],
];
export function demoSound(b, n) {
  const k = 128 * b + n;
  const [name, values] = KINDS[k % KINDS.length];
  const d = X.initSound();
  for (const [i, v] of Object.entries(values)) X.putWord(d, X.soundAt(Number(i)), v);
  X.putWord(d, X.soundAt(71), (7 * k) % 90);
  return X.cleanSound(rename(d, `${name} ${Math.floor(k / KINDS.length) + 1}`));
}
export function demoMulti(n) {
  const d = rename(X.initMulti(), `Demo multi ${n + 1}`);
  for (let p = 0; p < X.PARTS; p++) for (const [k, v] of [[0, p < 2 ? 1 : 0], [2, p], [3, 1 + ((n + 7 * p) % 128)], [13, 20 * (p % 2 ? 1 : -1)], [15, p]]) X.putWord(d, X.partAt(p, k), v);
  return d;
}

export function simulate({ multi = false } = {}) {
  const sounds = new Map(), multis = new Map();
  const at = (b, n) => 128 * b + n;
  const st = {
    multi, bank: 0, n: 0, m: 0, global: X.initGlobal(), buttons: [], parts: [], edit: null, current: null,
    sound: (b, n) => { const k = at(b, n); if (!sounds.has(k)) sounds.set(k, demoSound(b, n)); return sounds.get(k); },
    keep: (b, n, d) => sounds.set(at(b, n), Uint8Array.from(d)),
    stored: (n) => { if (!multis.has(n)) multis.set(n, demoMulti(n)); return multis.get(n); },
    keepMulti: (n, d) => multis.set(n, Uint8Array.from(d)),
  };
  const word = (p, k) => X.wordAt(st.current, X.partAt(p, k));
  const loadPart = (p) => { st.parts[p] = Uint8Array.from(st.sound(word(p, 2), word(p, 3) - 1)); };
  const loadMulti = (n) => { st.m = n; st.current = Uint8Array.from(st.stored(n)); for (let p = 0; p < X.PARTS; p++) loadPart(p); };
  const loadSound = (b, n) => { st.bank = b; st.n = n; st.edit = Uint8Array.from(st.sound(b, n)); };
  loadSound(0, 0); loadMulti(0);
  const setValue = (d, at0, [lo, hi], v) => X.putWord(d, at0, Math.max(lo, Math.min(hi, v)));

  function channelMessage(raw) {
    const [status, ch] = [raw[0] & 0xf0, raw[0] & 15];
    const pick = status === 0xb0 && raw[1] === 32 ? [raw[2] & 15, null] : status === 0xc0 ? [null, raw[1]] : null;
    if (!pick) return null;
    if (!st.multi) { if (ch === X.wordAt(st.global, 12) - 1) loadSound(pick[0] ?? st.bank, pick[1] ?? st.n); return null; }
    for (let p = 0; p < X.PARTS; p++) {
      if (word(p, 1) - 1 !== ch || !word(p, 0) || word(p, pick[0] === null ? 16 : 11)) continue;
      if (pick[0] !== null) X.putWord(st.current, X.partAt(p, 2), pick[0]); else X.putWord(st.current, X.partAt(p, 3), pick[1] + 1);
      loadPart(p);
    }
    return null;
  }
  function handle(raw) {
    if (raw[0] !== 0xf0) return channelMessage(raw);
    const m = X.parse(raw);
    if (!m) return null;
    const buffer = () => (st.multi ? st.parts[0] : st.edit); // the unit's own page is on part 1 here
    // a sound goes out without its place
    const out = (d) => { const b = X.M.sound(0, 0, d); b[34] = 0; return [b]; };
    switch (m.id) {
      case ID.state: return [X.frame(ID.stateIs, 0, st.bank, st.n, st.m, 0, 0)];
      case ID.mode: if (m.multi !== st.multi) { st.multi = m.multi; if (m.multi) loadMulti(st.m); else loadSound(st.bank, st.n); } return null;
      case ID.load: if (st.multi) loadMulti(m.n & 127); return null;
      case ID.paramReq: { const d = st.multi ? st.parts[m.part] : st.edit; return m.p < X.VALUES ? [X.M.param(st.multi ? m.part : 0, m.p, X.val(d, m.p))] : null; }
      case ID.param: { const d = st.multi ? st.parts[m.part] : st.edit; if (m.p < X.VALUES) setValue(d, X.soundAt(m.p), X.SOUND_LIMITS[m.p], m.v); return null; }
      case ID.soundReq: return m.bank > X.BANKS ? null : out(m.bank ? st.sound(m.bank - 1, m.n) : buffer());
      case ID.sound:
        if (st.multi) return null;
        if (m.bank || m.n) { if (m.bank >= 1 && m.bank <= X.BANKS) st.keep(m.bank - 1, m.n, m.data); } else { st.edit = Uint8Array.from(m.data); if (!raw[34]) st.keep(st.bank, st.n, m.data); }
        return null;
      case ID.multiReq: {
        if (!st.multi) return null;
        const b = X.M.multi(m.n, m.n === null ? st.current : st.stored(m.n));
        return [b];
      }
      case ID.multi:
        if (!st.multi) return null;
        if (m.stored) st.keepMulti(m.n, m.data); else st.keepMulti(st.m, m.data);
        loadMulti(st.m);
        return null;
      case ID.partReq: { const k = X.PART_IDS.indexOf(m.p); return st.multi && k >= 0 ? [X.M.part(m.part, m.p, word(m.part, k))] : null; }
      case ID.part: { const k = X.PART_IDS.indexOf(m.p); if (st.multi && k >= 0) setValue(st.current, X.partAt(m.part, k), X.PART_LIMITS[k], m.v); return null; }
      case ID.globalReq: return m.p >= 0 && m.p < X.GLOBALS ? [X.M.global(m.p, X.wordAt(st.global, 2 * m.p))] : null;
      case ID.global: if (X.GLOBAL_LIMITS[m.p] && !X.READ_ONLY.includes(m.p)) X.putWord(st.global, 2 * m.p, m.v); return null;
      default: return null;
    }
  }
  return { state: st, handle };
}
