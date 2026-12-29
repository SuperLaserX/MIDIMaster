// The E-mu UltraProteus of the demo mode: it keeps and answers what its manual describes. The names are the manual's; the numbers
// of the filters and effects and all values are made up here.
import * as D from './emu-ultraproteus-data.js';
import * as P from './emu-ultraproteus-params.js';
import * as X from './emu-ultraproteus-messages.js';

const { CMD, w14 } = X;
const chars = (s, n) => [...[...s.padEnd(n).slice(0, n)].map((c) => c.charCodeAt(0) & 127), 0];
/** The unit's lists: 256 instruments in set 9 (numbers from 1), the others in set 10. */
export function demoLayout() {
  let id = 1;
  const fx = (l) => [['No Effect', []], ...l].map(([n, p]) => [id++, n.slice(0, 12), p.map((q) => [...q])]);
  return {
    version: '1.00', presets: 256, hypers: 128, maps: 16, fxA: fx(D.EFFECTS_A), fxB: fx(D.EFFECTS_B),
    instruments: D.INSTRUMENTS.map((n, i) => [i < 255 ? 2305 + i : 2561 + i - 255, n.slice(0, 11)]),
    filters: D.FILTERS.map((n, i) => [i, n.slice(0, 11), i ? [0, 1, 3, 5][/4$/.test(n) ? 1 : /cube/i.test(n) ? 2 : i % 2 ? 3 : 0] : 0]),
  };
}
export function simulate() {
  const L = demoLayout(), dev = () => P.word(st.master, P.masterAt(274));
  const ids = L.instruments.map(([n]) => n), s = P.setWord;
  const preset = (name, n) => {
    const d = P.initPreset(name.slice(0, 12), L), words = name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);
    if (/^-def/.test(name)) return d;
    s(d, P.P.pri, L.instruments.find(([, x]) => words.some((w) => x.toLowerCase().includes(w)))?.[0] ?? ids[(n * 7) % ids.length]);
    s(d, P.P.pri + P.L.filter, (n * 5) % L.filters.length); s(d, P.P.pri + P.L.morph, (n * 37) % 256);
    if (n % 3 === 1) { s(d, P.P.sec, ids[(n * 11 + 4) % ids.length]); s(d, P.P.pri + P.L.pan, -4); s(d, P.P.sec + P.L.pan, 4); }
    if (n % 4 === 2) { s(d, P.P.pri + P.L.alt, 1); s(d, P.P.pri + P.L.attack, (n * 5) % 60); s(d, P.P.rt + 3, 10); s(d, P.P.rt + 4, 34); s(d, P.P.rt + 5, 90); s(d, P.P.fg1, 80); s(d, P.P.fg1 + 2, 900); s(d, P.P.fg1 + 7, P.levelWord(0, -60)); s(d, P.P.fg1 + 8, 1500); }
    return d;
  };
  const hyper = (name, n) => { const d = P.initHyper(name); if (name) for (let z = 0; z < 3; z++) { const w = P.H.zones + z * 11; s(d, w, (n * 13 + z * 5) % 256); s(d, w + 2, z * 6 - 6); } return d; };
  const midimap = (name, n) => { const d = P.initMap(name, L); for (let c = 0; n && c < 16; c++) s(d, 12 + 20 * c, (n * 16 + c) % 256); return d; };
  const st = {
    layout: L, preset: [...D.PRESETS_RAM, ...D.PRESETS_ROM].map(preset), hyper: Array.from({ length: 128 }, (_, n) => hyper(D.HYPERS[n] ?? 'Empty', n)), midimap: Array.from({ length: 16 }, (_, n) => midimap(D.MAPS[n] ?? `Map ${n}`, n)),
    master: P.initMaster(), maps: [0, 1, 2, 3].map(() => P.initMaps().slice(0, 256)), tuning: null, edit: {},
  };
  st.tuning = new Uint8Array(256); for (let n = 0; n < 128; n++) s(st.tuning, n, n * 64);
  const m = (n) => P.word(st.master, P.masterAt(n)), chan = (n) => 12 + 20 * m(256) + n;
  const select = (n) => { const [k, i] = P.programPlace(n), d = st[k][i]; if (!d) return; s(st.edit.midimap, chan(0), n); st.edit[k] = d.slice(); };
  const loadMap = (n) => { if (!st.midimap[n]) return; s(st.master, P.masterAt(320), n); st.edit.midimap = st.midimap[n].slice(); const p = P.word(st.edit.midimap, chan(0)); select(p); };
  st.edit.hyper = st.hyper[0].slice(); loadMap(0);
  const PER = { 257: 2, 258: 3, 259: 0 }, place = (n) => Object.entries(P.BASE).sort((a, b) => b[1] - a[1]).find(([k, b]) => n >= b && n < b + P.WORDS[k]);
  const get = (n) => { const p = place(n); if (p) return P.word(st.edit[p[0]], n - p[1]); if (n in PER) return P.word(st.edit.midimap, chan(PER[n])); return P.masterAt(n) === undefined ? 0 : m(n); };
  const set = (n, v) => {
    const p = place(n);
    if (p) {
      const i = n - p[1], fx = p[0] === 'midimap' && { [P.M.fxA]: L.fxA, [P.M.fxB]: L.fxB }[i], e = fx && P.effectOf(fx, v);
      s(st.edit[p[0]], i, v);
      if (e) for (let k = 0; k < P.M.values; k++) s(st.edit.midimap, i + 1 + k, e[2][k]?.[3] ?? 0); // (a new effect starts with its own settings)
    }
    else if (n === 259) select(v);
    else if (n in PER) s(st.edit.midimap, chan(PER[n]), v);
    else if (n === 320) loadMap(v);
    else if (P.masterAt(n) !== undefined) s(st.master, P.masterAt(n), v);
  };
  const names = (cmd, l) => [X.message(dev(), cmd, ...w14(l.length), ...l.flatMap((d) => chars(P.nameOf(d), 12)))];
  const fxList = (l) => [...w14(l.length), ...l.flatMap(([id, n, p]) => [...w14(id), ...chars(n, 12), ...w14(p.length), ...p.flatMap(([a, lo, hi, def]) => [...chars(a, 11), ...w14(lo), ...w14(hi), ...w14(def)])])];
  return {
    state: st,
    handle(raw) {
      const b = Uint8Array.from(raw);
      if ((b[0] & 0xf0) === 0xc0) { if ((b[0] & 15) === m(256)) { const bank = P.word(st.edit.midimap, chan(1)), map = P.word(st.edit.midimap, 332); select(bank ? bank * 128 + b[1] : map < 0 ? b[1] : P.word(st.maps[map], b[1])); } return []; }
      if (!X.isUltra(b)) return null;
      if (b[3] !== dev()) return [];
      const x = X.body(b), n = x.length > 1 ? X.u14(x[0], x[1]) : 0, ask = Object.entries(X.KINDS).find(([, K]) => K.ask === b[4]), kind = X.kindOf(b);
      if (ask) { const [k, K] = ask, show = (i) => X.soundMessage(k, dev(), i, st[k][i]); return n >= 0x400 ? Array.from({ length: K.bank }, (_, i) => (n - 0x400) * K.bank + i).filter((i) => st[k][i]).map(show) : st[k][n] ? [show(n)] : []; }
      if (kind) { const i = X.soundNumber(b); if (i >= 0 && i < (kind === 'midimap' ? 16 : 128)) { st[kind][i] = X.soundData(b); if (kind === 'midimap' && m(320) === i) loadMap(i); else if (kind !== 'midimap' && get(259) === P.programOf(kind, i)) st.edit[kind] = st[kind][i].slice(); } return []; }
      switch (b[4]) {
        case CMD.ask: return X.setMessages(dev(), [[n, get(n)]]);
        case CMD.set: for (const [p, v] of X.pairsOf(b)) set(p, v); return [];
        case CMD.askTuning: return [X.tableMessage(dev(), CMD.tuning, 0, st.tuning)];
        case CMD.tuning: st.tuning = X.tableData(b); return [];
        case CMD.askMap: return x[0] < 4 ? [X.tableMessage(dev(), CMD.map, x[0], st.maps[x[0]])] : [];
        case CMD.map: if (x[0] < 4) st.maps[x[0]] = X.tableData(b); return [];
        case CMD.askMaster: return [X.setMessages(dev(), [256, 257, 258, 259, ...P.MASTER.slice(1)].map((i) => [i, get(i)]), 999)[0], X.setMessages(dev(), Array.from({ length: 360 }, (_, i) => [2048 + i, get(2048 + i)]), 999)[0]];
        case CMD.askVersion: return [X.message(dev(), CMD.version, 2, 0x31, 0x30, 0x30)];
        case CMD.askConfig: return [X.message(dev(), CMD.config, ...w14(256), 9, ...w14(255), 10, ...w14(L.instruments.length - 255), ...[128, L.filters.length, 16, L.fxA.length, L.fxB.length].flatMap(w14))];
        case CMD.askInstruments: return [X.message(dev(), CMD.instruments, ...w14(L.instruments.length), ...L.instruments.flatMap(([i, t]) => [...w14(i), ...chars(t, 11)]))];
        case CMD.askFilters: return [X.message(dev(), CMD.filters, ...w14(L.filters.length), ...L.filters.flatMap(([i, t, f]) => [...w14(i), ...chars(t, 11), ...w14(f)]))];
        case CMD.askEffects: return [X.message(dev(), CMD.effects, ...fxList(L.fxA), ...fxList(L.fxB))];
        case CMD.askPresets: return names(CMD.presets, st.preset);
        case CMD.askHypers: return names(CMD.hypers, st.hyper);
        case CMD.askMidimaps: return names(CMD.midimaps, st.midimap);
        default: return [];
      }
    },
  };
}
