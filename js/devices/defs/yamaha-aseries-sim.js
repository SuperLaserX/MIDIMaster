// Demo mode of the Yamaha A3000, A4000 and A5000 editors: answers as their OS does (docs/devices/yamaha-a3000.md, yamaha-a4000.md).
import { make as wire } from './yamaha-aseries-wire.js';
import { make as sound } from './yamaha-aseries-sound.js';
import { each } from './yamaha-aseries-models.js';

export const make = each((M) => {
const W = wire(M);
const S = sound(M);
const reply = (tag, name, data) => W.bulks(tag, name, data);
/** The list of objects: one block after another, without their lengths. */
function listMessage(l) {
  const data = [...l.flatMap(([type, name]) => { const e = new Uint8Array(17); e[0] = type; W.putText(e, 1, name); return [...e]; })], head = [...`LM  ${W.ID}OL`.padEnd(26)].map((c) => c.charCodeAt(0)), all = [...head, ...data.flatMap((v) => [v >> 4, v & 15])], out = [0xf0, W.YAMAHA, 0, 0x7a];
  for (let i = 0; i < all.length; i += W.BLOCK) { const s = all.slice(i, i + W.BLOCK); out.push(...s, s.reduce((x, y) => x ^ y, 0)); } out.push(0xf7); return Uint8Array.from(out);
}
function simulator(def) {
  const st = { objects: new Map(), system: S.newSystem(), protect: true, pick: null, waiting: [], panel: [], join: W.joiner() }, key = (type, name) => `${type}:${name}`, get = (type, name) => st.objects.get(key(type, name)), put = (d) => { st.objects.delete(key(d[0], W.nameOf(d))); st.objects.set(key(d[0], W.nameOf(d)), d); };
  for (let i = 1; i <= W.PROGRAMS; i++) put(S.newProgram(String(i).padStart(3, '0')));
  const tone = (n, f, soft) => Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.exp((-soft * i) / n) * Math.sin(i * f)));
  const make = (name, ch, rate, loop, k) => { const { sample, waves } = S.soundToSample(name, ch, rate, loop, k); for (const w of waves) put(w); put(sample); return sample; };
  make('Demo tone', [tone(2205, (2 * Math.PI) / 100, 0)], 44100, { start: 200, end: 2199 }, 69); make('Demo pluck', [tone(6000, 0.09, 6)], 22050, null, 57); make('Demo wide', [tone(4000, 0.05, 4), tone(4000, 0.052, 4)], 32000, null, 60);
  let bank = W.addMember(S.newBank('Demo bank'), 'Demo pluck'); bank = W.addMember(bank, 'Demo wide'); put(bank); put(W.putText(W.addLink(W.addLink(get(W.PG, '001'), 'Demo tone', W.SP), 'Demo bank', W.SB), 0x40, 'Demo', 8));
  const objects = Object.fromEntries(def.objects.map((o) => [o.key, o])), same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]), six = (a) => [...a, 0, 0, 0, 0, 0, 0].slice(0, 6);
  const tables = {}, table = (k) => { const l = objects[k].params; if (tables[k]?.l !== l) tables[k] = { l, map: new Map(l.filter((p) => p.io).map((p) => [six(p.io.addr).join(), p])) }; return tables[k].map; }; // (a program grows: more settings)
  /** What came is put together when the last of it is there: names that lead nowhere are left out. */
  function settle(list) {
    for (const d of list.filter((x) => x[0] === W.WD)) put(d);
    for (const d of list.filter((x) => x[0] === W.SP)) if (S.waveNames(d).length && S.waveNames(d).every((n) => get(W.WD, n))) put(d);
    for (let d of list.filter((x) => x[0] === W.SB)) { for (let i = W.memberCount(d) - 1; i >= 0; i--) { const n = W.members(d)[i]; if (!get(W.SP, n) || [...st.objects.values()].some((x) => x[0] === W.SB && W.nameOf(x) !== W.nameOf(d) && W.members(x).includes(n))) d = W.dropMember(d, i); } put(d); }
    for (let d of list.filter((x) => x[0] === W.PG)) { const inBank = new Set(W.links(d).filter((x) => x.type === W.SB && get(W.SB, x.name)).flatMap((x) => W.members(get(W.SB, x.name)))); for (let i = W.linkCount(d) - 1; i >= 0; i--) { const x = W.links(d)[i]; if (!get(x.type, x.name) || (x.type === W.SP && inBank.has(x.name))) d = W.dropLink(d, i); } put(d); }
    for (const d of list.filter((x) => x[0] === W.SQ)) put(d);
  }
  function handle(b) {
    if (b[1] !== W.YAMAHA) return []; const q = W.asked(b);
    if (q) { settle(st.waiting.splice(0)); if (q.tag === 'SY') return reply('SY', '', st.system); if (q.tag === 'OL') return [listMessage([...st.objects.values()].map((d) => [d[0], W.nameOf(d)]))]; const d = get(W.TAGS[q.tag], q.name); return d ? reply(q.tag, q.name, d) : []; }
    const p = b[3] === 0x7a ? st.join(W.parse(b)) : null;
    if (p && p.tag !== 'OL') { if (st.protect || !W.goodSize(p.tag, p.data)) return []; if (p.tag === 'SY') st.system = p.data; else st.waiting.push(p.data); return []; }
    const s = W.parseSetting(b); if (!s) return [];
    if (s.kind === 'panel') st.panel.push([s.key, s.value]); if (s.kind === 'pick') { settle(st.waiting.splice(0)); st.pick = [s.type, s.name]; }
    if (s.kind === 'unit') { if (same(s.addr, M.protect)) { st.protect = !!s.value; return []; } const r = table('system').get(s.addr.join()); if (r) r.set(st.system, r.io.in ? r.io.in(s.value) : signed(r, s)); }
    if (s.kind === 'object' && st.pick) { const d = get(...st.pick), k = { [W.PG]: 'program', [W.SP]: 'sample', [W.SB]: 'bank' }[st.pick[0]]; if (d && k === 'program' && same(s.addr, [1, 0, 0, 0, 0, 0])) W.putText(d, 0x40, W.text(b.slice(11, -1).reduce((a, v, i) => { if (i & 1) a[i >> 1] |= v; else a[i >> 1] = v << 4; return a; }, new Uint8Array(8)), 0, 8), 8); else { const r = d && table(k).get(s.addr.join()); if (r) r.set(d, signed(r, s)); } }
    return [];
  }
  const signed = (r, s) => { const low = r.options ? Math.min(...r.options.map((o) => o[0])) : r.min; return low < 0 && s.value >= 256 ** s.bytes / 2 ? s.value - 256 ** s.bytes : s.value; };
  return { state: st, handle, settle: () => settle(st.waiting.splice(0)), get };
}

return { simulator };
});
