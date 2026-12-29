// A simulated XK-1c for demo mode and the tests: it answers as its OS 1.012 does, with patches of our own. It sends a dump
// on whatever the answers say, takes packet 27 of dump 07 as "make it sound", and stores packets of dump 02 at once.
import * as M from './hammond-xk1c-memory.js';
import * as P from './hammond-xk1c-params.js';
import { initPatch, initNow, initMemory, initSettings, initCabinet, initWheels } from './hammond-xk1c-translate.js';

const { KIND, NOW } = M, X = M.M;
const DEMO = [
  ['Three Bars', {}],
  ['Full Organ', { ...Object.fromEntries(M.upTo(9).map((i) => [`00.${12 + i}`, 8])), '08.0': 1, '08.1': 1 }],
  ['Soft Perc.', { '03.0': 1, '03.3': 1, '08.4': 1, '08.0': 1 }],
  ['Dirty', { '00.15': 6, '09.0': 1, '09.2': 80, '08.0': 1, '08.1': 1 }],
  ['Flutes', { '00.12': 0, '00.13': 0, '00.15': 6, '08.4': 1, '08.6': 2, '0A.0': 1 }],
  ['Chorus', { '00.15': 8, '00.20': 4, '08.4': 1, '08.6': 5 }],
  ['Pipes', { '00.3': 5, '00.12': 0, '00.13': 8, '00.16': 6, '0A.0': 1, '0A.1': 5 }],
];
const PRESETS = [['Bright', { '00.18': 6, '00.20': 8 }], ['Dark', { '00.14': 4, '09.16': 3 }]];

export function simulate() {
  const store = initMemory();
  DEMO.forEach(([name, values], i) => store.set(initPatch(name, values), M.AT.patch(i)));
  const presets = M.upTo(M.PATCHES).map((i) => initPatch(...(PRESETS[i] ?? [`Preset ${M.patchLabel(i)}`, {}])));
  const st = { store, now: initNow(), settings: initSettings(), sending: null, bank: 0, log: [], broken: false };
  const o = (id) => P.offsetOf(id), set = (id) => st.settings[o(id)];
  /** The cabinet and the wheel sets that the patch names. */
  const follow = () => {
    const p = M.nowPatch(st.now), c = p[o('08.3')];
    st.now.set(c < 8 ? M.cabinetOf(st.store, c) : initCabinet(`Preset ${c - 7}`), NOW.cabinet);
    M.upTo(M.TYPES).forEach((t) => st.now.set((p[o(`00.${9 + t}`)] < M.SETS ? M.wheelsOf(st.store, t, p[o(`00.${9 + t}`)]) : initWheels(t)).slice(1), NOW.wheels(t)));
  };
  const choose = (n) => { if (n > 127) return; st.now.set(n < 64 ? M.patchOf(st.store, n) : presets[n - 64], NOW.patch); follow(); };
  choose(0);
  const dumpOf = (kind) => { const d = kind === KIND.ALL ? st.store : kind === KIND.NOW ? st.now : kind === KIND.GLOBAL ? st.settings.slice(0, M.GLOBAL) : kind === KIND.SYSTEM ? st.settings.slice(M.GLOBAL) : null; return d && Uint8Array.from(d); };
  const packetAt = () => { const { kind, n, data } = st.sending; return [X.packet(set('21.6'), kind, n, data.subarray(n * 64, (n + 1) * 64))]; };
  /** Where a value lies: [bytes, offset, size]. */
  const place = (id) => { const g = parseInt(id, 16); return g === 0x1e ? [st.now, NOW.cabinet + o(id)] : g < 0x0b ? [st.now, NOW.patch + o(id)] : [st.settings, o(id)]; };
  function change(b) {
    if (b[6] !== 0) return; // the OS knows no other first address byte
    const x = [...P.LIVE].find(([, v]) => v[0] === b[7] && v[1] === b[8]);
    if (!x) return;
    const [id, [, , form]] = x, [d, at] = place(id);
    d[at] = (form === 0 ? b[9] - 64 : id === '07.9' ? Math.min(12, b[9]) : b[9]) & 255;
    if (id === '09.5') { const p = P.effectLimits(M.nowPatch(st.now)); st.now.set(p, NOW.patch); }
    if (id === '08.3' || /^00\.(9|10|11)$/.test(id)) follow();
  }
  function take(b) {
    const p = X.parse(b), reply = (s) => [X.ack(b[2], p.kind, p.n, s)];
    if (!p.data) return reply(5);
    if (!set('20.5')) return reply(6);
    if (p.kind === KIND.ALL) { if (p.n >= M.UNSAFE) st.broken = true; else st.store.set(p.data, p.n * 64); }
    if (p.kind === KIND.NOW) { if (p.n * 64 >= M.NOW_TAKEN) follow(); else st.now.set(p.data, p.n * 64); }
    if (p.kind === KIND.GLOBAL) st.settings.set(p.data.subarray(0, Math.min(64, M.GLOBAL - p.n * 64)), p.n * 64);
    if (p.kind === KIND.SYSTEM) { const own = [set('20.5'), set('21.6')]; st.settings.set(p.data.subarray(0, M.SYSTEM), M.GLOBAL); [st.settings[o('20.5')], st.settings[o('21.6')]] = own; }
    return reply(0);
  }
  return {
    state: st,
    /** TEMPORARY DUMP on the panel. */
    panel: () => [KIND.NOW, KIND.GLOBAL, KIND.SYSTEM].flatMap((k) => X.dump(16, k, dumpOf(k))),
    handle(bytes) {
      const b = Uint8Array.from(bytes), dev = set('21.6'), upper = set('21.3');
      st.log.push(b);
      if (upper < 16 && b[0] === (0xb0 | upper)) {
        const v = b[2] === 127 ? 8 : b[2] >> 4;
        if (b[1] === 0) st.bank = b[2]; else if (set('20.7')) { if (b[1] >= 12 && b[1] <= 20) st.now[NOW.patch + o(`00.${b[1]}`)] = v; else if (b[1] >= 21 && b[1] <= 29) st.now[NOW.patch + o(`01.${b[1] - 18}`)] = v; else if (b[1] === 33 || b[1] === 35) st.now[NOW.patch + o(`02.${b[1] === 33 ? 10 : 11}`)] = v; }
        return [];
      }
      if (upper < 16 && b[0] === (0xc0 | upper)) { if (set('20.6')) choose((st.bank === 1 ? 100 : 0) + b[1]); return []; }
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e) return b[3] === 6 && b[4] === 1 && (b[2] === dev || b[2] === 0x7f) ? [[0xf0, 0x7e, dev, 6, 2, 0x55, 0, 0x10, 0, 0x20, 0, 0, 0, 0, 0xf7]] : [];
      if (!X.isOwn(b) || b[2] !== dev) return [];
      if (X.isAsk(b)) { const data = dumpOf(b[6]); if (!data) return []; st.sending = { kind: b[6], n: 0, data }; return packetAt(); }
      if (X.isAck(b)) { if (!st.sending) return []; st.sending.n++; if (st.sending.n >= X.count(st.sending.kind)) { st.sending = null; return []; } return packetAt(); }
      if (X.isSet(b)) { change(b); return []; }
      if (X.isPacket(b)) return take(b);
      return [];
    },
  };
}
