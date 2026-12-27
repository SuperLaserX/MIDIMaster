// Simulated reface units (the demo and the tests): requests, changes, blocks and controllers, as the operating system of
// the units answered them (docs/devices/yamaha-reface-cs.md, -dx.md, -cp.md, -yc.md). The voices are our own.

import * as R from './yamaha-reface-common.js';
import { TONE as CS } from './yamaha-reface-cs-tone.js';
import { TONE as CP } from './yamaha-reface-cp-tone.js';
import { TONE as YC } from './yamaha-reface-yc-tone.js';
import * as V from './yamaha-reface-dx-voice.js';

const limit = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** System settings of the CS and the DX that stay as they are when a value is out of their range (the CS takes a wrong Local as On); the others, and all of the CP and the YC, take the nearest value. */
const KEEP = new Set([6, 11, 12, 13, 14, 15, 17, 18, 19, 20]);
const IDENTITY = { [R.MODEL.CS]: [0x51, 6, 3], [R.MODEL.DX]: [0x53, 6, 3], [R.MODEL.CP]: [0x52, 6, 0], [R.MODEL.YC]: [0x54, 6, 0] };

/** What all units do; tone: {request(m) -> messages | null, take(m), channel(raw)}. */
function unit(model, tone) {
  const system = R.systemInit(model), params = R.systemParams(model);
  // the settings that a message changes: [lowest, highest]
  const RANGE = new Map(params.filter((p) => !p.readOnly && !p.get).map((p) => { const o = p.options?.map(([v]) => v).filter((v) => v < 127); return [p.offset, o ? [Math.min(...o), Math.max(...o)] : [p.min, p.max]]; }));
  const setSystem = (a, data, whole) => {
    const pair = (o) => (whole ? data.slice(o, o + (o === 2 ? 4 : 2)) : a === o ? data : null);
    const tune = pair(2), tempo = R.isSynth(model) ? pair(8) : null;
    if (tune?.length === 4) system.set(tune[0] || tune[1] > 7 ? [0, 7, 15, 15] : [0, tune[1], tune[2] & 15, tune[3] & 15], 2);
    if (tempo?.length === 2) { const v = limit(tempo[0] * 128 + tempo[1], 30, 300); system.set([v >> 7, v & 127], 8); }
    for (const [o, [lo, hi]] of RANGE) { const v = whole ? data[o] : a === o && data.length ? data[0] : null; if (v === null || v === undefined || (R.isSynth(model) && KEEP.has(o) && !(o === 6 && model === R.MODEL.CS) && (v < lo || v > hi))) continue; system[o] = o === 0 && v > (R.isSynth(model) ? 126 : 71) ? 127 : limit(v, lo, hi); }
  };
  return {
    system,
    handle(raw) {
      const d = Array.from(raw);
      if (d[0] < 0xf0) { const c = system[1]; if (c > 15 || (d[0] & 15) === c) tone.channel(d, !!system[14]); return []; }
      if (!R.isSynth(model) && d[2] & 15) return []; // the CP and the YC take device number 0 only
      if (d[1] === 0x7e && d[2] < 16 && d[3] === 6 && d[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, R.YAMAHA, 0, 0x41, ...IDENTITY[model], 0, 0, 0x7f, 0xf7]];
      const m = R.parse(d);
      if (!m?.ok || m.model !== model) return [];
      if (m.kind === 'bulkRequest') return R.isAt(m, R.SYSTEM_AT) ? [R.bulk(model, R.SYSTEM_AT, Array.from(system))] : tone.request(m) ?? [];
      if (m.kind === 'request') return [];
      if (m.at[0] === 0) { if (m.at[1] === 0) setSystem(m.at[2], m.data, m.kind === 'bulk' && m.at[2] === 0); } else tone.take(m);
      return [];
    },
  };
}

/** A unit whose sound is its panel; start: its sound, sliders: where the sliders and switches stand; always: control changes heard without MIDI control. */
function panelSimulator(T, start, sliders, always) {
  const tone = T.init(), panel = T.init();
  tone.set(start); panel.set(sliders);
  let held = null;
  const put = (o, v) => { const p = T.params.find((x) => x.offset === o); if (!p || p.readOnly) return; const [lo, hi] = p.any ? [0, 127] : T.rangeOf(p); tone[o] = limit(v, lo, hi); };
  const u = unit(T.model, {
    request: (m) => (m.at[0] === 0x0e && m.at[1] === 0x0f && m.at[2] < 2 ? R.wrap(T.model, [0x0f, m.at[2]], [[[0x30, m.at[2], 0], Array.from(m.at[2] ? panel : tone)]]) : null),
    take: (m) => {
      if (m.kind === 'change') { if (m.at[0] === 0x30 && m.at[1] === 0) put(m.at[2], m.data[0]); return; }
      if (R.isHead(m)) held = []; else if (m.at[0] === 0x30 && m.at[1] === 0) held?.push(m.data); else if (R.isFoot(m)) { held?.forEach((data) => data.forEach((v, i) => put(i, v))); held = null; }
    },
    channel: (raw, control) => { if ((raw[0] & 0xf0) === 0xb0 && (control || always.includes(raw[1]))) T.take(raw, tone); },
  });
  return { ...u, tone, panel };
}
export const csSimulator = () => panelSimulator(CS, [110, 64, 2, 30, 50, 0, 0, 70, 60, 70, 40, 40, 5, 60, 80, 40, 1, 60, 40], [100, 64, 3, 0, 64, 0, 1, 0, 64, 90, 20, 64, 0, 40, 100, 30, 3, 50, 70], [1, 7]);
export const cpSimulator = () => panelSimulator(CP, [100, 64, 2, 25, 1, 70, 60, 0, 40, 50, 2, 45, 30, 25], [90, 64, 1, 0, 0, 40, 50, 1, 70, 30, 0, 50, 60, 40], [7]);
export const ycSimulator = () => panelSimulator(YC, [100, 64, 0, 6, 6, 6, 2, 0, 0, 0, 0, 1, 1, 2, 1, 0, 1, 2, 30, 35], [90, 64, 1, 4, 0, 6, 5, 0, 3, 0, 0, 2, 0, 1, 0, 1, 3, 3, 0, 60], [1, 7, 121]);

const DEMO = ['Soft Keys', 'Glass Bell', 'Round Bass', 'Slow Pad', 'Reed', 'Pluck', 'Organ', 'Sweep'];
const demoVoice = (n) => {
  const d = V.init(`${DEMO[n % 8]}${n < 8 ? '' : ` ${(n >> 3) + 1}`}`);
  d[V.ALG] = [7, 4, 0, 8, 1, 7, 11, 2][n % 8]; d[18] = 40 + n; d[29] = 1 + (n % 7); d[32] = 7;
  for (let op = 1; op <= 4; op++) { const b = V.opBase(op); d[b + 18] = 100 - 9 * op + (n >> 3); d[b + 22] = [1, 2, 1, 3][(op + n) % 4]; d[b + 2] = 50; d[b + 7] = 90; d[b + 19] = op === 4 ? 30 : 0; }
  return d;
};
export function dxSimulator() {
  const M = R.MODEL.DX, voices = Array.from({ length: V.MEMORIES }, (_, n) => demoVoice(n)), edit = Uint8Array.from(voices[0]);
  let into = null; // the start message of a whole voice names its place: null until one came
  const ok = (o, data) => data.every((v, i) => { const l = V.limitsOf(o + i); return !l || (v >= l[0] && v <= l[1]); });
  const offsetOf = (m) => (m.at[0] === 0x30 && m.at[1] === 0 ? m.at[2] : m.at[0] === 0x31 && m.at[1] < 4 ? V.COMMON + m.at[1] * V.OP + m.at[2] : null);
  const u = unit(M, {
    request: (m) => {
      if (m.at[0] !== 0x0e) return null;
      const n = m.at[1] === 0x0f && m.at[2] === 0 ? null : m.at[1] === 0 && m.at[2] < V.MEMORIES ? m.at[2] : -1;
      return n === -1 ? null : V.voiceMessages(n === null ? edit : voices[n], {}, n);
    },
    take: (m) => {
      if (R.isHead(m)) { into = m.at[1] === 0x0f ? edit : voices[m.at[2]] ?? null; return; }
      if (R.isFoot(m)) { into = null; return; }
      const o = offsetOf(m);
      if (o === null) return;
      if (m.kind === 'change') { const l = V.limitsOf(o); if (l) edit[o] = limit(m.data[0], l[0], l[1]); } else if (into && ok(o, m.data)) m.data.forEach((v, i) => { if (V.limitsOf(o + i)) into[o + i] = v; });
    },
    channel: (raw, control) => {
      if ((raw[0] & 0xf0) === 0xc0 && raw[1] < V.MEMORIES) edit.set(voices[raw[1]]);
      if ((raw[0] & 0xf0) === 0xb0 && control) V.takeController(raw, edit);
    },
  });
  return { ...u, voices, edit };
}
