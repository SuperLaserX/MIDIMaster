// A simulated Yamaha DTX-PRO (the demo and the tests): what its program does with the messages of the editor, as seen in the emulator
// (docs/devices/yamaha-dtxpro.md). Its kits are plain ones of our own.
import { F, init, keep, setName, nameOf, parseApp, app, layerAt, padAt, userNames, LAYER_BLOCKS, NAME_KIND } from './yamaha-dtxpro-params.js';
import * as MAP from './yamaha-dtxpro-map.js';
import * as FX from './yamaha-dtxpro-fx.js';
import * as X from './yamaha-dtxpro-files.js';
import { pack, unpack } from './yamaha-dtx502-files.js';
import { zonesOf, USER_KITS, USER_CLICKS, USER_VOICES } from './yamaha-dtxpro-labels.js';

const PART = 0x15e0; // bytes of a packet from the unit
export const IDENTITY = [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x5d, 6, 0, 0, 0, 0x7f, 0xf7];
const CATS = [2, 4, 11, 4, 11, 4, 11, 6, 6, 6, 8, 0, 10, 10]; // the category that the demo gives each pad
/** The voices of an instrument on the zones of its pad: those that start as it does, one after the other. */
function putInstrument(d, pad) {
  const cat = d[padAt(pad)], no = d[padAt(pad) + 1], word = (MAP.INSTRUMENTS[cat]?.[no] ?? '').split(' ')[0].toLowerCase().slice(0, 4);
  const like = cat < 12 && word ? MAP.VOICES[cat].map((t, i) => [t, i]).filter(([t]) => t.toLowerCase().startsWith(word)).map(([, i]) => i) : [], list = like.length ? like : [cat < 12 ? Math.min(no, MAP.VOICES[cat].length - 1) : no];
  zonesOf(pad).forEach((z, i) => { for (let l = 0; l < 4; l++) { d[layerAt(z, l) + 0x10] = cat; d[layerAt(z, l) + 0x11] = l ? 0 : list[Math.min(i, list.length - 1)]; } });
}
export function demoKit(n, name) {
  const d = setName('kit')(init('kit'), name);
  CATS.forEach((cat, i) => { const all = MAP.INSTRUMENTS[cat].flatMap((t, k) => (k && t && !t.startsWith('---') ? [k] : [])); d[padAt(i)] = cat; d[padAt(i) + 1] = all[(5 * n + i) % all.length]; putInstrument(d, i); });
  return d;
}
/** The settings of an algorithm in the middle of their ranges (the unit has start values of its own). */
function middle(d, at, unit, n) { const [, list] = FX.ALGORITHMS[FX.UNITS[unit][n] ?? 0]; for (let i = 0; i < 16; i++) { const s = FX.SETTINGS[list[i]], v = s ? s[1] + s[2] >> 1 : 0; d.set([v >> 7, v & 127], at + 4 + 2 * i); } d[at + 2] = n; }
export function simulate() {
  const kits = [...MAP.KITS.map((_, i) => demoKit(i, `Demo P${String(i + 1).padStart(3, '0')}`)), ...Array.from({ length: USER_KITS }, (_, i) => demoKit(i + 3, `Demo U${String(i + 1).padStart(3, '0')}`))], clicks = Array.from({ length: USER_CLICKS }, (_, i) => setName('click')(init('click'), `Click ${i + 1}`));
  const edit = { kit: Uint8Array.from(kits[0]), trigger: init('trigger'), click: Uint8Array.from(clicks[0]), system: init('system'), training: init('training'), now: init('now') }, voices = Array.from({ length: USER_VOICES }, () => '');
  const st = { edit, kits, clicks, voices, notes: [], waves: new Map(), session: false, job: null }, at = (key, a) => { const b = F.KIND[key].by.get(a.join()); return b ? b.at : -1; };
  const place = (bank, no) => (bank ? 70 + 100 * (bank - 1) + no : no);
  const text = (t) => { const p = pack(Array.from(t, (c) => c.charCodeAt(0))); return [p.length >> 7, p.length & 127, ...p]; }, say = (a, b, ...d) => [app(a, b, ...d)];
  /** The file transfers: as the unit answers them. */
  function transfer(a, b, d) {
    const j = st.job, wave = (v, l) => st.waves.get(`${v},${l}`), start = (job, ...answer) => { st.job = job; return say(...answer); };
    if (a === 0 && b === 0) { st.session = !!d[0]; st.job = null; return say(0, 2, d[0]); }
    if (a === 0 && b === 8) { const w = wave(d[0], d[1]); return say(0, 9, d[0], d[1], 1, 127, ...X.n32(w?.bytes.length ?? 0), ...text(w ? `${w.name.padEnd(16)}.wav` : 'Empty Wave      ')); }
    if (a === 2 && b === 6) { const w = wave(d[0], d[1]); return start({ out: w?.bytes ?? new Uint8Array(0), b: 8 }, 2, 7, d[0], d[1], ...X.n32(w?.bytes.length ?? 0), ...text(w ? `${w.name.padEnd(16)}.wav` : 'Empty Wave      ')); }
    if (a === 2 && b === 0) { const out = fileOf(d[0], d[1] * 128 + d[2]); return start({ out, b: 2 }, 2, 1, d[0], d[1], d[2], ...X.n32(out.length), ...text('File.bin')); }
    if (a === 1 && b === 0 && j?.out) { const no = j.last = X.num32(d); return no * PART >= j.out.length ? say(1, 2) : [X.packet(j.b, no, j.out.subarray(no * PART, (no + 1) * PART))]; }
    if (a === 2 && [1, 7].includes(b)) { if (!st.session) return []; const at = b === 1 ? 3 : 2, n = d[at + 5] * 128 + d[at + 6]; return start({ in: [], b: b + 1, size: X.num32(d, at), place: d.slice(0, at), name: X.textOf(Array.from(unpack(d.slice(at + 7, at + 7 + n)))).replace(/\.\w+$/, '') }, 1, 0, ...X.n32(0)); }
    if (a === 2 && j?.in && b === j.b) { const p = X.parsePacket({ data: d }); if (!p) return say(1, 5, 0); if (st.refuse) { st.job = null; return say(1, 5, st.refuse); } j.in.push(...p.data); return say(1, 0, ...X.n32(p.no + 1)); }
    if (a === 1 && b === 2 && j?.in) {
      const bytes = Uint8Array.from(j.in); st.job = null; if (bytes.length !== j.size) return say(1, 5, 2);
      if (j.b === 8) { if (!voices[j.place[0]]) voices[j.place[0]] = j.name.slice(0, 10); st.waves.set(j.place.join(), { name: j.name.slice(0, 16), bytes }); } else { const f = X.readFile(bytes); for (const k of f.kits) kits[70 + (f.kind === X.ONE_KIT ? j.place[1] * 128 + j.place[2] : k.no)] = k.data; for (const c of f.clicks) clicks[c.no] = c.data; if (f.triggers[0]) st.userTrigger = f.triggers[0].data; }
      return say(1, 3);
    }
    if (a === 1 && b === 5 && !d[0] && j?.out) return transfer(1, 0, X.n32(j.last));
    if (a === 1 && b === 4) st.job = null;
    return [];
  }
  /** A file of the unit, without waves. */
  function fileOf(kind, no) {
    const part = (t, n, d) => { const o = [...t].map((c) => c.charCodeAt(0)), pad = 16 - d.length % 16, w = (v) => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24]; return [...o, ...w(8 + d.length + pad), ...w(n), ...w(d.length), ...d, ...Array(pad).fill(0)]; }, u = (i) => part('SCEN', i, kits[70 + i]);
    const body = kind === X.ONE_KIT ? u(no) : kind === X.TRIGGER ? part('TRIG', 0, st.userTrigger ?? edit.trigger) : [...Array.from({ length: USER_KITS }, (_, i) => u(i)), ...(kind === X.ALL ? [...clicks.map((c, i) => part('CLK ', i, c)), part('TRIG', 0, edit.trigger)] : [])].flat();
    return Uint8Array.from([...'DTXF'].map((c) => c.charCodeAt(0)).concat([8, 0, 0, 0, 0x13, 5, 0, 0], [...X.KINDS[kind][0]].map((c) => c.charCodeAt(0)), body));
  }
  function app64(m) {
    const { a, b, data } = m, i = data[1] * 128 + data[2];
    if (a === 1 || a === 2 || (a === 0 && [0, 8].includes(b))) return transfer(a, b, data);
    if (a === 0 && b === 0x10) return [app(0, 0x11, 0, 4, ...[...'2.10'].map((c) => c.charCodeAt(0)))];
    if (a === 0 && b === 0x12) { const t = { [NAME_KIND.kits]: () => nameOf('kit')(kits[70 + i]).padEnd(12), [NAME_KIND.clicks]: () => nameOf('click')(clicks[i]).padEnd(10), [NAME_KIND.voices]: () => (voices[i] || X.EMPTY).padEnd(10) }[data[0]]?.(); return t === undefined ? [] : [app(0, 0x13, data[0], data[1], data[2], 0, t.length, ...[...t].map((c) => c.charCodeAt(0)))]; }
    if (a === 3 && b === 1) { if (data[0] === 0 && i < USER_KITS) { kits[70 + i] = Uint8Array.from(edit.kit); edit.now.set([1 + Math.floor(i / 100), i % 100], 2); } if (data[0] === 1 && i < USER_CLICKS) { clicks[i] = Uint8Array.from(edit.click); edit.now.set([0, i], 10); } return [app(3, 0x7f, 0)]; }
    return [];
  }
  /** What the unit does itself after a setting. */
  function after(key, a, d, was, v) {
    const [h, i, l] = a;
    if (key === 'now') { if (l === 2) edit.kit = Uint8Array.from(kits[place(d[2], d[3])] ?? edit.kit); if (l === 10) edit.click = Uint8Array.from(clicks[d[11]] ?? edit.click); }
    if (h === 0x13 && l < 2) { if (l === 0 && was[padAt(i)] !== v) d[padAt(i) + 1] = 0; putInstrument(d, i); }
    if (h >= 0x17 && h <= 0x1a) { const at0 = layerAt(i, h - 0x17); if (l === 0x10 && was[at0 + 0x10] !== v) d[at0 + 0x11] = 0; if (l === 0x1e) { const t = MAP.LAYER_TYPES[v]; d.set([t[1], t[2]], at0 + 9); d.set([t[3], t[4]], at0 + 13); } }
    if (h === 0x16 && l === 0xa) for (let k = 0; k < 4; k++) after(key, [0x17 + k, i, 0x1e], (d[layerAt(i, k) + 0x1e] = MAP.LAYER_MIXES[v][1 + k], d), was, MAP.LAYER_MIXES[v][1 + k]);
    const from = at(key, [h, i, 0]);
    if (h === 0x15 || (h === 0x1f && i === 0)) { if (l === 0) middle(d, from, 'effect', FX.MASTER_ALGORITHMS[v]); if (l === 2) middle(d, from, 'effect', v); }
    if (h === 0x1f && i === 1) { if (l === 0) middle(d, from, 'comp', v); if (l === 2) middle(d, from, 'comp', v); }
    if (h === 0x1d || h === 0x1e) { if (l === 0) { const [n, s] = (h === 0x1d ? FX.FX1_ALGORITHMS : FX.FX2_ALGORITHMS)[v]; middle(d, from, 'effect', n); d[from + 3] = s; } if (l === 2) middle(d, from, 'effect', v); }
    if (h === 0x1b && l === 0) FX.AMBIENCE_PARTS[v].forEach((n, k) => middle(d, at(key, [0x1c, k, 0]), k ? 'ambience2' : 'ambience', n));
    if (h === 0x1c && l === 2) middle(d, from, i ? 'ambience2' : 'ambience', v);
    if (h === 0 && l === 0x35 && key === 'system') for (let z = 0; z < 33; z++) d.set([v === 0 ? 0 : MAP.ZONE_NOTES[z], 0], at(key, [2, z, 0]) + 1);
  }
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw); if ((b[0] & 0xf0) === 0x90 && b[2]) { st.notes.push(b[1]); return []; }
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [IDENTITY];
      if (b[1] !== 0x43 || b[3] !== 0x7f || b[4] !== 0x1d) return [];
      const m = parseApp(b); if (m) return app64(m);
      const ctx = { deviceId: 0 }, kind = b[2] & 0xf0, a = b.slice(6, 9), keyOf = (q) => Object.keys(F.KIND).find((k) => F.KIND[k].by.has(q.join()));
      if (kind === 0x20) { const key = keyOf(a), x = key && F.KIND[key].by.get(a.join()); return x ? [F.bulk(ctx, a, edit[key].subarray(x.at, x.at + x.len))] : []; }
      const x = F.parseBulk(b); if (x) { const key = keyOf(x.addr), q = key && F.KIND[key].by.get(x.addr.join()); if (q && q.len === x.data.length) { edit[key].set(x.data, q.at); keep(key, edit[key]); } return []; }
      if (kind !== 0x10) return [];
      for (const key of Object.keys(F.KIND)) { const n = F.receive(key, b, edit[key]); if (!n) continue; const was = edit[key]; edit[key] = keep(key, n); after(key, a, edit[key], was, b[9]); break; }
      return [];
    },
  };
}
export { LAYER_BLOCKS, userNames };
