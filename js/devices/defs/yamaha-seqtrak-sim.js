// Simulated SEQTRAK (the demo and the tests): requests, changes, whole sounds and projects, lists of names, bank and
// program changes, as the operating system of the unit answered them (docs/devices/yamaha-seqtrak.md). The sounds are our own.

import * as C from './yamaha-seqtrak-common.js';
import * as P from './yamaha-seqtrak-params.js';
import * as S from './yamaha-seqtrak-sound.js';
import * as J from './yamaha-seqtrak-project.js';
import { contentsSimulator } from './yamaha-seqtrak-contents-sim.js';

const KINDS = { reverb: [0x41], delay: [0x42], insert: [0x43, 0x49], filter: [0x44, 0x45], comp: [0x46], lphp: [0x4a] };
const effectAt = (hi, mid) => (hi === 0x30 ? Object.keys(KINDS).find((k) => KINDS[k].includes(mid)) : hi === 0x31 && mid >> 4 === 2 ? 'insert' : hi === 0x31 && mid >> 4 === 3 ? 'lphp' : null);
const kindFor = (track) => (track === C.DX ? 'dx' : track === C.SAMPLER ? 'sampler' : 'awm');
const LIST = 228;

/** A sound of ours for preset n. */
function preset(n) {
  const p = [...C.PRESETS].reverse().find((x) => x.first <= n), kind = p.main === 2 ? 'dx' : 'awm', d = S.init(kind, p.names[n - p.first]);
  d[101] = [1, 2, 4][p.main]; d[102] = p.main; d[103] = p.sub;
  if (kind === 'awm') { const e = C.at('awm', 0x41, 0), f = C.at('awm', 0x42, 0); d[e + 52] = 30 + (n * 7) % 60; d[e + 79] = p.sub ? 64 : 52; d[f + 1] = 0; d[f + 2] = 60 + (n * 11) % 60; d[f + 5] = (n * 5) % 50; } else { const o = S.dxPlaces; d[o.head] = n % 12; for (let i = 1; i <= 4; i++) { d[o.op(i) + 19] = 110 - 12 * i; d[o.op(i) + 26] = 1 + ((n + i) % 3); d[o.op(i) + 7] = 80; } }
  return d;
}
export function simulator() {
  const project = J.init('Demo project'), system = J.systemInit(), user = new Map(), stored = Array.from({ length: C.PROJECTS }, (_, i) => (i < 2 ? J.init(`Demo ${i + 1}`) : null));
  const number = [0, 112, 246, 160, 262, 400, 520, 855, 1200, 1932, 0], bank = Array.from({ length: 11 }, () => [63, 0]);
  const select = (t, n) => {
    const kind = kindFor(t), d = n >= C.FIRST_USER ? user.get(n - C.FIRST_USER) : n < 2032 ? preset(n) : null, have = d && (d.length === C.sizeOf('dx') ? 'dx' : 'awm');
    if (!d || t === C.SAMPLER || have !== kind) return; // a DX sound on the DX track only
    number[t] = n; J.putSound(project, t, d, kind);
  };
  number.forEach((n, t) => { if (t !== C.SAMPLER) select(t, n); });
  J.putSound(project, C.SAMPLER, S.init('sampler', ''), 'sampler');
  [6, 40, 84, 120, 200, 310, C.FACTORY_SAMPLES].forEach((n, i) => project.set([n >> 7, n & 127], C.at('project', 0x41, i * 16 + C.SAMPLER) + 3));
  user.set(0, preset(900)); user.set(1, preset(1940)); C.setName(user.get(0), 0, 40, 'My synth'); C.setName(user.get(1), 0, 40, 'My DX');
  const soundOf = (t) => { const kind = kindFor(t), d = new Uint8Array(C.sizeOf(kind)); for (const x of C.LAYOUT[kind]) { const b = C.LAYOUT.project.find((y) => y.hi === x.hi && y.mid === (x.mid | t)); if (b) d.set(project.subarray(b.at, b.at + b.size), x.at); } return d; };
  const kindOf = (d) => (d.length === C.sizeOf('dx') ? 'dx' : 'awm'), empty = S.init('awm', '');
  empty[101] = 0; empty[102] = 0; empty[C.at('awm', 0x41, 0)] = 0;

  const list = (at) => {
    const entries = at[0] === 0x0b ? stored.map((d, i) => [i, d ? C.nameOf(d, 0, 40) : '']) : [...user].filter(([, d]) => d[102] === (at[1] & 15) && d[103] === at[2]).map(([n, d]) => [C.FIRST_USER + n, C.nameOf(d, 0, 40)]);
    if (at[0] === 0x0c && at[1] < 16) return [C.bulk(at, [0, 0, 0, 0])];
    if (!entries.length) return [C.bulk(at, [0, 0, 0, 0])];
    return [C.bulk(at, [0, 1, 0, 0, ...entries.flatMap(([n, name]) => { const e = new Uint8Array(LIST); e.set([n >> 7, n & 127]); C.setName(e, 25, 40, name); return Array.from(e); })])];
  };
  const contents = contentsSimulator(2);
  let openSlot = 0, plays = 0;
  let sentBefore = null; // the unit answers for an empty place with the sound that it sent before
  let open = null, into = null; // a whole object that comes in
  const change = (m) => {
    const [hi, mid, lo] = m.at;
    if (hi === 0 && mid === 0) { const d = J.systemTakes(C.change(m.at, m.data, {}), system); if (d) system.set(d); return; }
    if (hi === 1 && (mid & 0x70) === 0x10 && lo === 0x35) { const b = C.at('project', 0x31, mid & 15); project.set(m.data.slice(0, 100), b); return; }
    if (hi === 1 && mid === 0x10 && lo === 0x20) { plays = m.data[0] ? 1 : 0; return; }
    if (hi === 1 && mid === 0x10 && lo === 0x16) { project.set(m.data.slice(0, 88), 0); return; }
    if (hi === 1 && mid === 0x32 && m.at[2] === 1) { let n = 0; while (user.has(n)) n++; user.set(n, soundOf(m.data[0])); return; }
    const o = C.takes('project', m);
    if (o === null) return;
    const fx = effectAt(hi, mid), start = o - lo;
    if (fx && lo === 0 && m.data.length === 2) { P.startEffect(fx, project, start, m.data[0] * 128 + m.data[1], fx === 'insert' && !(hi === 0x30 && mid === 0x43)); return; }
    if (fx && lo === 2) { const x = P.typeAt(fx, project, start); if (x) P.startEffect(fx, project, start, x[0]); project[start + 2] = m.data[0]; return; }
    m.data.forEach((v, i) => { project[o + i] = v; });
  };
  return {
    project, system, user, stored, number, contents,
    handle(raw) {
      const d = Array.from(raw);
      if (d[0] < 0xf0) {
        const t = d[0] & 15, k = d[0] & 0xf0;
        if (t < 11 && k === 0xb0 && (d[1] === 0 || d[1] === 32)) bank[t][d[1] ? 1 : 0] = d[2];
        // a stored project opened: the unit says that it loads, then that it is ready
        if (t < 11 && k === 0xc0 && bank[t][0] === 64 && stored[d[1]]) { openSlot = d[1]; plays = 0; project.set(stored[openSlot]); return [1, 0].map((v) => C.change([1, 0x10, 0x18], [v], {})); }
        if (t < 11 && k === 0xc0 && bank[t][0] === 63) select(t, bank[t][1] * 128 + d[1]);
        return [];
      }
      if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x64, 6, 0x0a, 0, 0, 0x7f, 0xf7]];
      const m = C.parse(d);
      if (!m?.ok || m.model !== C.MODEL || C.blocked(d)) return [];
      if (m.kind === 'change' && m.at[0] === 1 && m.at[1] === 0x10 && m.at[2] === 1) plays = 0; // (the contents mode stops the unit)
      const whole = contents.handle(m);
      if (whole) return whole;
      if (m.kind === 'request') {
        const [hi, mid, lo] = m.at;
        if (hi === 0 && mid === 0) { const p = J.SYSTEM.find((x) => x.lo === lo); return p ? [C.change(m.at, Array.from(system.slice(lo, lo + p.bytes)), {})] : []; }
        if (hi === 1 && mid === 0x10 && (lo === 0x15 || lo === 0x20)) return [C.change(m.at, [lo === 0x15 ? openSlot : plays], {})];
        if (hi === 1 && lo === 0x33) { const n = number[mid & 15] ?? 0; return [C.change(m.at, [n >> 7, n & 127], {})]; }
        const o = C.takes('project', m), fx = effectAt(hi, mid);
        return o === null ? [] : [C.change(m.at, Array.from(project.slice(o, o + (fx && (lo === 0 || (lo > 2 && lo < 51)) ? 2 : 1))), {})];
      }
      if (m.kind === 'bulkRequest') {
        const [hi, mid, lo] = m.at;
        if (hi === 0x0b || hi === 0x0c || hi === 0x0d) return list(m.at);
        if (hi !== C.HEAD) return [];
        if (mid === 0) return C.projectMessages(project, {});
        if (mid === 1) return lo < C.PROJECTS ? C.projectMessages(stored[lo] ?? J.init(''), {}, lo) : [];
        if (mid === 2) return lo < 11 ? C.soundMessages(kindFor(lo), soundOf(lo), {}, { track: lo }) : [];
        const n = C.userOf(m), x = n === null ? null : user.get(n) ?? sentBefore ?? empty;
        if (x && n !== null) sentBefore = x;
        return x ? C.soundMessages(kindOf(x), x, {}, { user: n }) : [];
      }
      if (m.kind === 'change') { change(m); return []; }
      if (C.isHead(m)) { open = m.at; into = []; return []; }
      if (!C.isFoot(m)) { into?.push(d); return []; }
      if (!open || open[1] !== m.at[1] || open[2] !== m.at[2]) { open = null; return []; }
      const kind = C.kindOf(into), n = C.userOf(m);
      if (m.at[1] === 0) project.set(C.apply('project', into, project).data);
      else if (m.at[1] === 1 && m.at[2] < C.PROJECTS) stored[m.at[2]] = C.apply('project', into, J.init('')).data;
      else if (m.at[1] === 2 && kind === kindFor(m.at[2])) J.putSound(project, m.at[2], C.apply(kind, into, soundOf(m.at[2]), m.at[2]).data, kind);
      else if (n !== null && (kind === 'awm' || kind === 'dx')) user.set(n, C.apply(kind, into.map((r) => r), S.init(kind, ''), null).data);
      const at = open; open = null; into = null;
      return [C.bulk([1, 0x20, 0], [0, C.FOOT, at[1], at[2], 0, 0])];
    },
  };
}
