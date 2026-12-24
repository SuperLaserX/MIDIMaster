// A simulated QS300 (the demo and the tests): its voices, user kit and settings, and the shared XG simulator with the QS300's
// answers: no checksum, and values under other addresses, as its operating system sends them (docs/devices/yamaha-qs300.md).
// Its sounds are plain ones of our own.
import * as X from './yamaha-qs300-xg.js';
import * as F from './yamaha-qs300-format.js';
import { xgSimulator } from './yamaha-xg-sim.js';

const DEMO = [['Demo Keys', 1, 56, 63, 30], ['Demo Pad', 12, 102, 20, 25], ['Demo Bass', 5, 97, 60, 45], ['Demo Lead', 11, 95, 55, 40], ['Demo Strng', 6, 92, 25, 28], ['Demo Bells', 2, 111, 63, 20]];
function demoVoice(n, name) {
  const [own, category, wave, attack, release] = DEMO[n % DEMO.length], d = F.setName(F.voiceInit(), name ?? (n < DEMO.length ? own : `${own.slice(0, 6)} ${n + 1}`));
  d[0x0a] = category; d[F.ON_AT] = [1, 3, 1, 7][n % 4];
  for (let e = 0; e < 4; e++) { const at = F.elementAt(e); d[at] = wave >> 7; d[at + 1] = wave & 127; d[at + 0x47] = attack; d[at + 0x4a] = release; d[at + 0x10] = 64 + 4 * e; d[at + 0x23] = 60 + ((n * 7) % 60); d[at + 0x43] = 7 - 2 * e; }
  const t = F.FX_TYPES[(n * 3) % F.FX_TYPES.length]; d[0x12] = t[0]; d[0x13] = t[1]; F.loadType(d);
  return d;
}
const fixed = (key, at) => { const a = at % X.PART_SIZE; return key === 'parts' ? (a > 0x28 && a < 0x30) || a > 0x6e : key === 'system' && at === 5; };
const couple = (key, at, data, mem) => {
  if (key === 'drums') { const note = X.NOTE_LOW + Math.floor(at / 16); return at < X.DRUM_SIZE && X.noChange([0x30, note]); }
  if (key !== 'parts' || data.length !== 1) return false;
  const p = Math.floor(at / X.PART_SIZE), a = at % X.PART_SIZE, o = p * X.PART_SIZE;
  if (a === 0) { let sum = data[0]; for (let q = 0; q < X.PARTS; q++) if (q !== p) sum += mem.parts[q * X.PART_SIZE]; if (sum <= 32) mem.parts[at] = data[0]; return true; }
  if (a === 6) { mem.parts[at] = Math.min(data[0], mem.parts[o + 7] ? 2 : 1); return true; }
  if (a === 4) { mem.parts[at] = data[0] > 16 ? 127 : data[0]; return true; }
  if (a === 7 && data[0] > 3) { mem.parts.set([127, 0, 0], o + 1); mem.parts[at] = 4; return true; }
  return false;
};
const xg = xgSimulator({ X, name: 'QS300', identity: [0x48, 0x01, 0x00, 0x00, 0x00, 0x01], fixed, couple, firstKit: [127, 0, 0], firstDrumMode: 1, pushLimits: true });

export function qs300Simulator() {
  const sim = xg(), handle = sim.handle.bind(sim), copy = (d) => Uint8Array.from(d);
  const store = { users: Array.from({ length: F.VOICES }, (_, i) => demoVoice(i)), kit: F.kitInit(), system: F.systemInit(), edit: demoVoice(1, 'CrystaLake'), cc: [0, 0], at: [X.PRESET_BANK, 0], channelSet: new Set() };
  const voiceOf = (bank, n) => (bank === X.USER_BANK ? store.users[n] : demoVoice(n, X.voiceName(bank >> 7, bank & 127, n).replace(/^[A-Z][a-z] /, '')));
  const answer = (model, addr, data) => [[0xf0, F.YAMAHA, 0, model, data.length >> 7, data.length & 127, ...addr, ...data, 0xf7]];
  const value = (model, addr, data) => [[0xf0, F.YAMAHA, 0x10, model, ...addr, ...data, 0xf7]];

  function xgAnswer(d) {
    const [h, m, l] = d.slice(4, 7), one = (d[2] & 0xf0) === 0x30, { parts, effects } = sim.mem;
    if (h === 8 && m < X.PARTS) {
      const o = m * X.PART_SIZE;
      if (one) return value(X.XG, [h, m, l], [parts[o + (l < 0x0a ? l : l + 7)]]);
      if (!l) { const b = Array.from(parts.slice(o, o + 41)); if (!store.channelSet.has(m)) b[4] = 0; return answer(X.XG, [h, m, l], b); }
      return l >= 0x2a && l < 0x3f ? answer(X.XG, [h, m, l], Array.from(parts.slice(o + l + 7, o + 0x46))) : [];
    }
    if (h === 2 && m === 1 && l >= 0x40) {
      const rest = [effects[0x41], ...X.carry(Array.from(effects.slice(0x42, 0x56))), ...effects.slice(0x56, 0x5e)];
      if (l === 0x40) { const r = answer(X.XG, [h, m, l], [0, effects[0x40] * 2, ...rest]); return effects[0x40] >= 0x40 ? [[...r[0].slice(0, 10), 0xf7]] : r; } // the rest is missing
      if (l === 0x42) return answer(X.XG, [h, m, l], rest);
      return l === 0x60 ? answer(X.XG, [h, m, l], [...effects.slice(0x5e, 0x61), ...effects.slice(0x70, 0x73)]) : [];
    }
    if (h === 1) return handle(d);
    return (handle(d) ?? []).map((r) => (X.parseXg(r) ? [...r.slice(0, -2).map((v, i) => (i === 10 && h === 2 && (l === 0 || l === 0x20) ? v * 2 : v)), 0xf7] : r));
  }
  function own(d) {
    const kind = d[2] & 0xf0;
    let [h, m, l] = d.slice(4, 7);
    if (kind === 0x20) {
      const b = h === 0x10 ? store.edit : h === 0x11 ? store.users[m] : h === 0 ? store.system : h === 0x40 ? [store.kit[0]] : null;
      if (b) return [F.bulk({}, [h, m, l], h === 0x11 ? shown(b) : Array.from(b))];
      if (h !== 0x30 || m < F.FIRST_KEY || m >= F.FIRST_KEY + F.KEYS) return [];
      const k = Array.from(store.kit.slice(F.keyAt(m), F.keyAt(m) + F.KEY_SIZE));
      return [F.bulk({}, [h, m, l], [...k.slice(0, 7), 0, ...k.slice(7, 15)])];
    }
    if (kind === 0x30) return h === 0x30 ? value(F.MODEL, [h, m, l], [store.kit[F.keyAt(m) + l]]) : [];
    const x = F.parse(d);
    if (!x) return [];
    [h, m, l] = x.addr;
    const at = F.voicePlace(x.addr);
    if (x.bulk && h === 0x10) store.edit = Uint8Array.from(x.data);
    else if (x.bulk && h === 0x11) { const v = Uint8Array.from(x.data), free = F.ELEMENTS - store.users.reduce((n, y, i) => n + (i === m ? 0 : F.elementsOf(y)), 0); if (F.elementsOf(v) <= free) store.users[m] = v; }
    else if (h === 0x70) store.edit = copy(store.users[m]);
    else if (at >= 0) { store.edit.set(x.data, at); if (at === 0x12) F.loadType(store.edit); if (at >= F.ELEMENT_AT) F.pushLevels(store.edit, at); }
    else if (h === 0) { store.system.set(x.data, l); if (!x.bulk) F.settle(store.system, l); }
    else F.applyKit([d], store.kit);
    return [];
  }
  /** An element that is off is not kept: the unit answers a start element instead. */
  function shown(v) { const x = copy(v); for (let e = 0; e < 4; e++) if (!(x[F.ON_AT] & (1 << e))) x.set(F.elementInit(), F.elementAt(e)); return Array.from(x); }

  return Object.assign(sim, {
    store,
    handle(raw) {
      const d = Array.from(raw), status = d[0] & 0xf0;
      if (status === 0xb0) { if (d[1] === 0) store.cc[0] = d[2]; if (d[1] === 32) store.cc[1] = d[2]; return []; }
      if (status === 0xc0) { const bank = store.cc[0] * 128 + store.cc[1]; store.at = [bank, d[1]]; store.edit = copy(voiceOf(bank, d[1])); return []; }
      if (F.isOwn(d)) return d[2] & 15 ? [] : own(d);
      if (X.isXg(d) && [0x20, 0x30].includes(d[2] & 0xf0)) return xgAnswer(d);
      if (X.isXg(d)) { const m = X.parseXg(d); if (m?.addr[0] === 8 && m.addr[2] <= 4 && m.addr[2] + m.data.length > 4) store.channelSet.add(m.addr[1]); }
      return handle(d);
    },
  });
}
