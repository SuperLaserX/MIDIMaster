// A simulated Hammond organ of the XK-1c / SK family for demo mode and the tests: it answers as the programs of these units do, with
// patches of our own. It sends a dump on whatever the answers say, and stores packets of dump 02 at once.
import { upTo } from './hammond-packets.js';

const DEMO = [
  ['Three Bars', {}],
  ['Full Organ', { ...Object.fromEntries(upTo(9).map((i) => [`00.${12 + i}`, 8])), '08.0': 1, '08.1': 1 }],
  ['Soft Perc.', { '03.0': 1, '03.3': 1, '08.4': 1, '08.0': 1 }],
  ['Dirty', { '00.15': 6, '09.0': 1, '09.2': 80, '08.0': 1, '08.1': 1 }],
  ['Flutes', { '00.12': 0, '00.13': 0, '00.15': 6, '08.4': 1, '08.6': 2, '0A.0': 1 }],
  ['Chorus', { '00.15': 8, '00.20': 4, '08.4': 1, '08.6': 5 }],
  ['Pipes', { '00.3': 5, '00.12': 0, '00.13': 8, '00.16': 6, '0A.0': 1, '0A.1': 5 }],
];
const PRESETS = [['Bright', { '00.18': 6, '00.20': 8 }], ['Dark', { '00.14': 4, '09.16': 3 }]];


/** choose(st, bank, program) -> patch number or null; presetCabinets: how many cabinets are the user's. */
export function organSim({ M, P, T, model, patchOf }) {
  const { KIND, NOW } = M, X = M.M, ALL_LIVE = M.LIVE_AT ?? Infinity;
  const store = T.initMemory();
  DEMO.forEach(([name, values], i) => store.set(T.initPatch(name, values), M.AT.patch(i)));
  const presets = upTo(M.PATCHES).map((i) => T.initPatch(...(PRESETS[i] ?? [`Preset ${M.patchLabel(i)}`, {}])));
  const st = { store, now: T.initNow(), settings: T.initSettings(), sending: null, bank: 0, log: [], broken: false };
  const o = (id) => P.offsetOf(id), set = (id) => st.settings[o(id)];
  /** The cabinet and the wheel sets that the patch names. */
  const follow = () => {
    const p = M.nowPatch(st.now), c = p[o('08.3')];
    st.now.set(c < 8 ? M.cabinetOf(st.store, c) : T.initCabinet(`Preset ${c - 7}`), NOW.cabinet);
    upTo(M.TYPES).forEach((t) => st.now.set((p[o(`00.${9 + t}`)] < M.SETS ? M.wheelsOf(st.store, t, p[o(`00.${9 + t}`)]) : T.initWheels(t)).slice(1), NOW.wheels(t)));
  };
  const choose = (n) => { if (n === null || n >= 2 * M.PATCHES) return; st.now.set(n < M.PATCHES ? M.patchOf(st.store, n) : presets[n - M.PATCHES], NOW.patch); follow(); };
  choose(0);
  const whole = () => { const m = Uint8Array.from(st.store); if (M.LIVE_AT) { m.set(st.now.subarray(NOW.patch), M.LIVE_AT); m.set(st.settings, M.LIVE_AT + st.now.length - NOW.patch); } return m; };
  const dumpOf = (kind) => { const d = kind === KIND.ALL ? whole() : kind === KIND.NOW ? (M.LIVE_AT ? whole().slice(0, st.now.length) : st.now) : kind === KIND.GLOBAL ? st.settings.slice(0, M.GLOBAL) : kind === KIND.SYSTEM ? st.settings.slice(M.GLOBAL) : null; return d && Uint8Array.from(d); };
  const packetAt = () => { const { kind, n, data } = st.sending; return [X.packet(set('21.6'), kind, n, data.subarray(n * 64, (n + 1) * 64))]; };
  const PATCH_IDS = new Set(P.PATCH_PARAMS.map((p) => p.id));
  /** Where a value lies: [bytes, offset, size]. */
  const place = (id) => { const g = id.split('.')[0]; return g === '1E' ? [st.now, NOW.cabinet + o(id)] : PATCH_IDS.has(id) ? [st.now, NOW.patch + o(id)] : [st.settings, o(id)]; };
  function change(b) {
    if (P.nameLive && b[6] === 1 && b[7] === 0) { M.putText(st.now, NOW.patch + M.NAME_AT, String.fromCharCode(...b.slice(9, -1)).slice(0, 10), Math.min(10, b.length - 10)); return; }
    const x = [...P.LIVE].find(([, v]) => (v[3] ?? 0) === b[6] && v[0] === b[7] && v[1] === b[8]);
    if (x) put(x[0], x[1][2], b[9]);
  }
  /** One value arrives, by a data set message or as NRPN. */
  function put(id, form, v) {
    const [d, at] = place(id), before = d[at];
    d[at] = (form === 0 ? v - 64 : id === '07.9' ? Math.min(12, v) : v) & 255;
    if (id === '02.3' && P.pedalDecay && d[at] !== before) st.now[NOW.patch + o('02.7')] = P.pedalDecay(d[at]);
    if (P.isType(id)) { const p = P.effectLimits(M.nowPatch(st.now), id); st.now.set(p, NOW.patch); }
    const voice = P.INSTRUMENT.find((x) => x[1] === id); // an instrument brings its own octave and velocity
    if (voice) { st.now[NOW.patch + o(voice[0].replace('.6', '.3'))] = 0; st.now[NOW.patch + o(voice[0].replace('.6', '.9'))] = 2; }
    if (id === '08.3' || /^00\.(9|10|11)$/.test(id)) follow();
  }
  function take(b) {
    const p = X.parse(b), reply = (s) => [X.ack(b[2], p.kind, p.n, s)];
    if (!p.data) return reply(5);
    if (!set('20.5')) return reply(6);
    if (p.kind === KIND.ALL) {
      if (p.n >= M.SENDABLE && !(M.LIVE_AT && p.n * 64 < M.LIVE_AT + st.now.length - NOW.patch)) st.broken = true;
      else upTo(64).forEach((i) => { const a = 64 * p.n + i; if (a < ALL_LIVE) st.store[a] = p.data[i]; else st.now[a - ALL_LIVE + NOW.patch] = p.data[i]; });
    }
    if (p.kind === KIND.NOW) { if (M.LIVE_AT) st.broken = true; else { if (p.n * 64 < (P.nowTaken ?? Infinity)) st.now.set(p.data.subarray(0, st.now.length - p.n * 64), p.n * 64); if (p.n === X.count(p.kind) - 1) follow(); } }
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
      if (![3, 4, 5, 6].includes(set('20.1')) && b[0] < 0xf0) return []; // MIDI IN plays other parts
      if (upper < 16 && b[0] === (0xb0 | upper)) {
        if (b[1] === 99) st.index = b[2]; else if (b[1] === 98) st.group = b[2];
        if (b[1] === 6 && set('20.3')) { const x = P.NRPN.get(`${st.group}:${st.index}`); if (x) put(x[0], x[1], b[2]); }

        const v = b[2] === 127 ? 8 : b[2] >> 4;
        if (b[1] === 0) st.bank = b[2]; else if (set('20.7')) { if (b[1] >= 12 && b[1] <= 20) st.now[NOW.patch + o(`00.${b[1]}`)] = v; else if (b[1] >= 21 && b[1] <= 29) st.now[NOW.patch + o(`01.${b[1] - 18}`)] = v; else if (b[1] === 33 || b[1] === 35) st.now[NOW.patch + o(`02.${b[1] === 33 ? 10 : 11}`)] = v; }
        return [];
      }
      if (upper < 16 && b[0] === (0xc0 | upper)) { if (set('20.6')) choose(patchOf(st.bank, b[1])); return []; }
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e) return b[3] === 6 && b[4] === 1 && (b[2] === dev || b[2] === 0x7f) ? [[0xf0, 0x7e, dev, 6, 2, 0x55, 0, 0x10, 0, model, 0, 0, 0, 0, 0xf7]] : [];
      if (!X.isOwn(b) || b[2] !== dev) return [];
      if (X.isAsk(b)) { const data = dumpOf(b[6]); if (!data) return []; st.sending = { kind: b[6], n: 0, data }; return packetAt(); }
      if (X.isAck(b)) { if (!st.sending) return []; st.sending.n++; if (st.sending.n >= X.count(st.sending.kind)) { st.sending = null; return []; } return packetAt(); }
      if (X.isSet(b)) { change(b); return []; }
      if (X.isPacket(b)) return take(b);
      return [];
    },
  };
}
