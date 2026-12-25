// DigiTech TSR family (TSR-24S, TSR-24, TSR-12) and the RP-10, which has the same OS: the program as the unit keeps it, as the editor's fixed-size object,
// and what each value byte means. See docs/devices/digitech-tsr24s.md.
//
// A program record (the body of a 42h message, the data the program pointers lead to):
//   algorithm (40h up: factory, below: the user's own), name 0 (TSR-24S, TSR-12: "name\ralgorithm name"),
//   links n x [CC, parameter, max (2 bytes, low first), min], 4 quick parameters (not on the TSR-12), values n x 1,
//   DSP start words n x [address, 24 bits] (two lists on the TSR-24S and the TSR-24, one on the TSR-12).
// The TSR-24's factory programs and its own dumps end before the lists, but its OS counts them when it stores: a 42h
// message without the two (zero) counts makes it read old bytes there and take 1 KB more of its small program memory.
// After it in a 42h message: TSR-24S 00 02 hold ramp; TSR-12 one byte, its mixer pages 0 displayed / 1 hidden.
// RP-10: seven bytes a link, its number (0-9) first; no quick parameters, one word list, nothing after the record. Its
// first eight values are the analogue preamp (module 128 here), then module 127 (noise gate, EQ, cabinet, mix).
// An algorithm made on the unit (TSR-24S, TSR-24) goes along in the object: a program message with one makes the unit wait for that
// algorithm (30h). Its record: 11 offsets, the count of modules, 23 bytes each (0 number, 2 letter, 3 count of parameters), then the rest.
// The values belong to the algorithm's modules in order, each module's parameters in its page order.
import { TEXTS, RT60, FREQS, MODULES, SAME, ALGORITHMS } from './digitech-tsr-fw.js';

export const NAME = 16, LINKS = 10, VALUES = 255, WORDS = 255, MODS = 60;
export const AT = { alg: 0, name: 1, label: 17, nl: 33, links: 34, quick: 34 + 6 * LINKS };
AT.nv = AT.quick + 4; AT.values = AT.nv + 1; AT.nc = AT.values + VALUES; AT.words = AT.nc + 2;
AT.tail = AT.words + 8 * WORDS; AT.nm = AT.tail + 2; AT.mods = AT.nm + 1;
AT.own = AT.mods + 3 * MODS;            // the algorithm made on the unit: its length (2 bytes, 0: a factory algorithm), its record
export const OWN_MAX = 0xa00;           // the longest one the OS takes
export const NO_CC = 0x81, CHP = 0x80, NONE = 255;
/** The mixers, and the Master Mix / dry path at the unit's outputs. */
export const isMixer = (m) => !m || / Mixer$/.test(m.name) || (m.id >= 126 && !m.front);
// the RP-10's front end by card: [module, first parameter, card]
const FRONT = [[128, 0, 'Compressor'], [128, 3, 'Distortion'], [127, 0, 'Noise Gate'], [127, 7, 'Output'], [127, 8, 'Parametric EQ'], [127, 20, 'Cabinet'], [127, 22, 'Output']];
const TIME = /^T(\d+)$/, t12 = (kind) => kind === 't12' || kind === 'rp';

/** The program of one model: kind 's2' (TSR-24S), 'v122' (TSR-24), 't12' (TSR-12) or 'rp' (RP-10). */
export function makeProgram(kind) {
  const rp = kind === 'rp', lists = t12(kind) ? 1 : 2, quick = !t12(kind), labelled = kind !== 'v122', maxLinks = kind === 's2' || rp ? 10 : 4;
  const SIZE = AT.own + (quick ? 2 + OWN_MAX : 0);
  const own = MODULES[kind], rows = kind === 'v122' ? [...MODULES.s2.filter((m) => SAME.includes(m[0])), ...own].sort((a, b) => a[0] - b[0]) : rp ? [...own.filter((m) => m[0] > 126).reverse(), ...own.filter((m) => m[0] < 127)] : own; // the RP-10's front end first, as on the unit
  const MODULE = new Map(rows.map(([id, short, name, params]) => [id, { id, short, name: name || 'Input', front: rp && id >= 127, params: params.map(([n, t]) => ({ name: n, t })) }]));
  const ALG = new Map(ALGORITHMS[kind].map(([v, name, mods, words, icon]) => [v, { v, name, words, icon, mods: mods.map(([id, letter = 0, from = []]) => ({ id, letter, from, n: MODULE.get(id)?.params.length ?? 0 })) }]));
  /** The card parameter j of module m belongs to. */
  const cardOf = (m, j) => (m?.front ? FRONT.filter(([id, from]) => id === m.id && from <= j).pop()[2] : m?.name);
  const texts = (t) => TEXTS[kind][t] || TEXTS.s2[t];
  const secs = (v) => v.toFixed(2);
  const bpm = (ms) => { const b = 60000 / ms; return b >= 1000 ? `${Math.round(b / 1000)}K` : b >= 100 ? String(Math.round(b)) : b.toFixed(1); };
  /** The value list of a text key; size: the reverb size's value byte (RT60 pages), off: the filter is bypassed. */
  function listOf(t, { size = 0, off = false } = {}) {
    if (t[0] === 'Z') return RT60.map((s, v) => [v, `${v + 1} - ${secs(s * (size + 1))} s`]);
    if (t === 'CB') return FREQS.map((s, v) => [v, off ? 'Bypass' : s]);
    return texts(t)?.map((s, v) => [v, s]) || null;
  }
  const timeText = (ms) => `${(ms / 1000).toFixed(3)} s${kind === 's2' && ms ? ` (${bpm(ms)} bpm)` : ''}`;

  // ------------------------------------------------------------------ where a value is
  const modsOf = (d) => Array.from({ length: Math.min(d[AT.nm], MODS) }, (_, i) => ({ id: d[AT.mods + 3 * i], letter: d[AT.mods + 3 * i + 1], n: d[AT.mods + 3 * i + 2] }));
  function setMods(d, mods) {
    d[AT.nm] = Math.min(mods.length, MODS); d.fill(0, AT.mods, AT.own);
    mods.slice(0, MODS).forEach((m, i) => { d[AT.mods + 3 * i] = m.id; d[AT.mods + 3 * i + 1] = m.letter; d[AT.mods + 3 * i + 2] = m.n; });
  }
  /** The modules in the record u of an algorithm made on the unit; null when it is none. */
  function modulesIn(u) {
    if (!quick || !(u?.length > 45 && u.length <= OWN_MAX)) return null;
    for (let i = 0, last = 45; i < 11; i++) { const v = u[2 * i] | (u[2 * i + 1] << 8); if (v < last || v > u.length) return null; last = v; }
    const n = u[22]; if (!n || n > MODS || 23 + 23 * n > (u[0] | (u[1] << 8))) return null;
    return Array.from({ length: n }, (_, i) => ({ id: u[23 + 23 * i], letter: u[25 + 23 * i], n: u[26 + 23 * i] }));
  }
  /** The record of the algorithm made on the unit that d brings along, or null. */
  const ownOf = (d) => { const n = quick ? d[AT.own] | (d[AT.own + 1] << 8) : 0; return n ? d.slice(AT.own + 2, AT.own + 2 + n) : null; };
  function setOwn(d, u) {
    if (!quick) return false; d.fill(0, AT.own, SIZE); const mods = modulesIn(u); if (!mods) return false;
    d[AT.own] = u.length & 255; d[AT.own + 1] = u.length >> 8; d.set(u, AT.own + 2);
    if (mods.reduce((n, m) => n + m.n, 0) === d[AT.nv]) setMods(d, mods); return true;
  }
  const seen = new Map();
  /** The values of d's algorithm in order: [{m (module), k (which one of its kind), j (its parameter), key, title, p}]. */
  function placesOf(d) {
    const id = d.subarray ? d.subarray(AT.nm, AT.own).join() : d.slice(AT.nm, AT.own).join();
    let out = seen.get(id);
    if (out) return out;
    out = { list: [], at: new Map() }; const count = new Map();
    for (const x of modsOf(d)) {
      const m = MODULE.get(x.id), k = count.get(x.id) || 0; count.set(x.id, k + 1);
      for (let j = 0; j < x.n; j++) {
        const p = m && m.params.length === x.n ? m.params[j] : null, key = `m${x.id}_${k}_${j}`;
        if (p) out.at.set(key, out.list.length);
        out.list.push({ id: x.id, k, j, key, p, title: `${cardOf(m, j) ?? `Module ${x.id}`}${x.letter ? ` ${String.fromCharCode(x.letter)}` : ''}` });
      }
    }
    if (seen.size > 200) seen.clear();
    seen.set(id, out);
    return out;
  }
  const placeOf = (d, key) => placesOf(d).at.get(key) ?? -1;
  /** The list a value reads now: the RT60 pages follow the Size, a filter frequency its type. */
  function choices(d, i) {
    const x = placesOf(d).list[i], t = x?.p?.t;
    if (!t) return null;
    if (t[0] === 'Z') return listOf(t, { size: Math.min(9, d[AT.values + i - Number(t[1])]) });
    if (t === 'CB') return listOf(t, { off: d[AT.values + i - 1] === 0 });
    return listOf(t);
  }

  // ------------------------------------------------------------------ names, the record
  const text = (d, at) => String.fromCharCode(...Array.from(d.slice(at, at + NAME), (c) => (c >= 0x20 && c < 0x7f ? c : 0x20))).trimEnd();
  const nameOf = (d) => text(d, AT.name);
  function setText(d, at, s, last = 0) { for (let i = 0; i < NAME; i++) { const c = String(s).charCodeAt(i); d[at + i] = c >= 0x20 && c < 0x7f ? c : 0x20; } if (last) d[at + NAME - 1] = last; }
  const setName = (d, s) => setText(d, AT.name, s);
  const algName = (d) => ALG.get(d[0])?.name ?? (labelled && text(d, AT.label) ? text(d, AT.label) : `User algorithm ${d[0] + 1}`);
  /** The record of d (without the 42h tail). */
  function encode(d) {
    const out = [d[0]]; const put = (at, trim) => { const a = Array.from(d.slice(at, at + NAME)); while (a.length && a[a.length - 1] === (trim ? 0x20 : 0)) a.pop(); out.push(...a.map((c) => c || 0x20)); };
    put(AT.name, true); if (labelled) { out.push(0x0d); put(AT.label, false); } out.push(0);
    const nl = Math.min(d[AT.nl], LINKS), link = (i) => Array.from(d.slice(AT.links + 6 * i, AT.links + 6 * i + 6));
    if (rp) { const on = Array.from({ length: LINKS }, (_, i) => i).filter((i) => d[AT.links + 6 * i] <= CHP); out.push(on.length, ...on.flatMap((i) => [i, ...link(i)])); } else out.push(nl, ...d.slice(AT.links, AT.links + 6 * nl));
    if (quick) out.push(...d.slice(AT.quick, AT.quick + 4));
    out.push(d[AT.nv], ...d.slice(AT.values, AT.values + d[AT.nv]));
    for (let l = 0; l < lists; l++) { const n = d[AT.nc + l], at = AT.words + 4 * WORDS * l; out.push(n, ...d.slice(at, at + 4 * n)); }
    return out;
  }
  const tailOf = (d) => (kind === 's2' ? [0, 2, d[AT.tail], d[AT.tail + 1]] : kind === 't12' ? [d[AT.tail]] : []);
  /** {d, end} of a record (end: the bytes it took), null when it is cut short or is none. bare: it ends before the word lists. */
  function decode(b, bare = false) {
    const d = new Uint8Array(SIZE); d.fill(0x20, AT.name, labelled ? AT.label : AT.nl); // the label keeps its length: zeros after a short one
    d.fill(NONE, AT.quick, AT.quick + 4);
    for (let i = 0; i < LINKS; i++) d[AT.links + 6 * i] = NO_CC;
    d[0] = b[0];
    const e = Array.prototype.indexOf.call(b, 0, 1);
    if (e < 0 || e > 2 + 2 * NAME + 2) return null;
    let at = AT.name, k = 0;
    for (let i = 1; i < e; i++) { if (b[i] === 0x0d && labelled) { at = AT.label; k = 0; } else if (k < NAME) d[at + k++] = b[i]; }
    let o = e + 1; const nl = b[o++];
    if (nl === undefined || nl > LINKS) return null;
    d[AT.nl] = nl;
    if (rp) for (let i = 0; i < nl; i++, o += 7) { if (b[o] < LINKS) d.set(b.slice(o + 1, o + 7), AT.links + 6 * b[o]); } else { d.set(b.slice(o, o + 6 * nl), AT.links); o += 6 * nl; }
    if (quick) { d.set(b.slice(o, o + 4), AT.quick); o += 4; }
    const nv = b[o++]; if (nv === undefined) return null;
    d[AT.nv] = nv; d.set(b.slice(o, o + nv), AT.values); o += nv;
    for (let l = 0; l < lists; l++) { if (bare || (kind === 'v122' && (o >= b.length || b[o] === 255))) break; const n = b[o++]; if (n === undefined) return null; d[AT.nc + l] = n; d.set(b.slice(o, o + 4 * n), AT.words + 4 * WORDS * l); o += 4 * n; }
    if (o > b.length) return null;
    if (kind === 's2') { d[AT.tail] = 0; d[AT.tail + 1] = 0; }
    const own2 = ALG.get(d[0])?.mods;
    if (own2 && own2.reduce((n, m) => n + m.n, 0) === nv) setMods(d, own2);
    return { d, end: o };
  }
  /** The program of a 42h message's body (record and tail), or null. */
  function fromBody(b) {
    const r = decode(b); if (!r) return null;
    if (kind === 's2') { r.d[AT.tail] = b[r.end + 2] ?? 0; r.d[AT.tail + 1] = b[r.end + 3] ?? 0; } else if (kind === 't12') r.d[AT.tail] = b[r.end] ?? 0xff;
    return r.d;
  }

  // ------------------------------------------------------------------ an algorithm's start: our own neutral values
  const middle = (t) => { const L = listOf(t); return L ? L.length >> 1 : 0; };
  function neutral(p, i, all) {
    const { name: n, t } = p, L = TIME.test(t) || t === 'F' ? null : listOf(t);
    if (/(Sample|Smpl) Start/.test(n)) return 0; if (/(Sample|Smpl) Stop/.test(n) && TIME.test(t)) return Number(t.slice(1)) - 1; // the whole sample
    if (TIME.test(t)) return Math.min(Number(t.slice(1)) - 1, 3); if (t === 'F') return 0;
    if (rp) { // the front end: compressor, distortion, gate off; EQ flat; cabinet and mixer pages on
      if (/^p[03]$/.test(t) || n === 'Noise Gate') return 0; if (t === 'p1') return 10; if (t === 'p2') return 3; if (t === 'p5') return 10; if (t === 'p6' || t === 'p7') return L.findIndex(([, s]) => s === '0.0dB'); if (n === 'Mixers' || n === 'Cabinet Emulator') return 1;
      if (/^NG (Atten|Thresh)/.test(n)) return n.includes('Thresh') ? 7 : L.length - 1; if (/^GEQ10 (?!Level)|PEQ.*Gain/.test(n)) return 15; if (n === 'WahPedalPosition') return 0; if (n === 'Smpl Record/Play') return 1;
    }
    const has = (re) => L?.findIndex(([, s]) => re.test(s)) ?? -1;
    if (L?.length === 2) return Math.max(0, /Phase/.test(L[0][1]) || /Off/.test(L[0][1]) && /Hold/.test(L[1][1]) ? 0 : /Mixers/.test(n) ? 1 : has(/^On$/));
    if (/ In \d+ Pan$/.test(n)) return Number(/In (\d+)/.exec(n)[1]) % 2 ? 0 : 26;
    if (/Master Mix/.test(n)) return Math.round((L.length - 1) / 2);
    if (/Gain|Hz$/.test(n) && has(/^0(\.0)? dB$/) >= 0) return has(/^0(\.0)? dB$/);
    if (/Freq|Frq|Cntr/.test(n)) { if (/Hi|LPF|High/.test(n)) return L.length - 4; const b = /Band ?(\d)|PEQ(\d)|(\d)$/.exec(n); return /Lo|HPF/.test(n) ? 3 : Math.min(L.length - 5, 8 + 5 * (Number(b?.[1] ?? b?.[3] ?? 2) - 1)); }
    if (/Threshold/.test(n)) return /Duc/.test(n) ? L.length - 21 : 0;
    if (/ Q|Q\(/.test(n)) return 3;
    if (/Feedb|Regen/.test(n)) return L.length > 150 ? (L.length >> 1) + 20 : 25;
    if (/Direct|Dry|Lvl|Level|Levl|Accent (L|R)/.test(n)) return L.length - 1 > 90 ? (/Reverb|Accent/.test(n) ? 80 : 100) : middle(t);
    if (/Tones/.test(L?.[0]?.[1]) && L.length === 49) return 24; if (/Cents/.test(L?.[0]?.[1]) && L.length === 201) return /Detune Amount|Dtune|Detune/.test(n) ? 106 : 100;
    if (/Accent Delay/.test(n)) return 50; if (/Predel|Predly|Pre-Delay|Delay Predelay/.test(n)) return 10;
    if (/Speed|Rate/.test(n)) return L.length > 200 ? 40 : middle(t); if (/Attack|Hold|Release/.test(n)) return Math.min(20, middle(t)); if (/Depth/.test(n)) return Math.round(L.length / 5);
    return middle(t);
  }
  /**
   * Switch d to the factory algorithm v: its modules and DSP start words, no links, no quick parameters. A module both
   * algorithms have keeps its values; the others start from neutral ones (the unit's panel has settings of its own).
   */
  function setAlgorithm(d, v) {
    const a = ALG.get(v); if (!a) return;
    const old = placesOf(d), was = Array.from(d.slice(AT.values, AT.values + VALUES));
    if (quick) d.fill(0, AT.own, SIZE);
    d[0] = v; setText(d, AT.label, labelled ? a.name : '', labelled ? a.icon : 0); setMods(d, a.mods);
    const now = placesOf(d).list; d.fill(0, AT.values, AT.nc); d[AT.nv] = now.length;
    now.forEach((x, i) => { const j = old.at.get(x.key); d[AT.values + i] = j !== undefined && !isMixer(MODULE.get(x.id)) ? was[j] : neutral(x.p, i, now); });
    d.fill(0, AT.links, AT.quick); for (let i = 0; i < LINKS; i++) d[AT.links + 6 * i] = NO_CC;
    d[AT.nl] = kind === 'v122' ? 4 : 0; d.fill(NONE, AT.quick, AT.quick + 4);
    d.fill(0, AT.nc, AT.tail);
    for (let l = 0; l < lists; l++) { const w = a.words[l] || []; d[AT.nc + l] = w.length / 2; const at = AT.words + 4 * WORDS * l; for (let i = 0; i < w.length; i += 2) d.set([w[i], w[i + 1] & 255, (w[i + 1] >> 8) & 255, w[i + 1] >> 16], at + 2 * i); }
  }
  function make(v, name) { const d = new Uint8Array(SIZE); setName(d, name); setAlgorithm(d, v); return d; }

  return { kind, AT, SIZE, modulesIn, ownOf, setOwn, MODULE, ALG, rows, maxLinks, quick, labelled, lists, cardOf, listOf, timeText, placesOf, placeOf, choices, modsOf, setMods, nameOf, setName, algName, encode, tailOf, decode, fromBody, setAlgorithm, make, isTime: (t) => TIME.test(t) };
}
