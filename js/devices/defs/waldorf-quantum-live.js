// What reaches a Quantum or Iridium over MIDI while a patch is edited (docs/devices/waldorf-quantum.md).
//
// 1. With "CI Support" on, the unit opens a MIDI-CI session (property exchange, reading only): it names 40 controls of the layer selected,
//    their values and shown texts, and takes each one's CC as long as the session is open. The four engine controls of an oscillator follow
//    its type.
// 2. A mapping file (.mimap, loaded on the unit) gives any CC a setting; the one made here covers the settings below. It counts with or
//    without a session.
// A CC sets value / 127 of the range; a list goes by its places. The unit takes no patch and no other setting over MIDI. Its own SysEx is
// for updates of its software: it is never sent.

import * as CI from './korg-opsix-ci.js';
import { TABLE } from './waldorf-quantum-data.js';
import * as F from './waldorf-quantum-file.js';
import { TEXTS, typed } from './waldorf-quantum-texts.js';
import { depOf } from './waldorf-quantum-params.js';

export const MAKER = 0x3e;
const ENGINE = {
  Wavetable: ['WavetableTable', 'WavetablePosition', 'WavetableTravel', 'WavetableSpectrum'], Waveform: ['WaveformShape', 'WaveformPW', 'WaveformDesity', 'WaveformSpread'],
  Particle: ['ParticlePos', 'ParticleTravel', 'ParticleLength', 'ParticleCount'], Resonator: ['ResonatorColor', 'ResonatorSpread', 'ResonatorDensity', 'ResonatorRepeats'],
};
const COMMON = [[12, 'Osc1Vol'], [13, 'Osc2Vol'], [14, 'Osc3Vol'], [15, 'Filter1CutOff'], [16, 'Filter1Reso'], [17, 'FXTotalDryWet'], [18, 'LayerPan'],
  [46, 'Filter1CutOff'], [47, 'Filter1Reso'], [48, 'Filter12Type'], [49, 'Filter1Model'], [50, 'FilterLink'], [51, 'Filter1Keytrack'], [52, 'Filter1EnvAmount']];
export const MASTER_VOLUME = 19;
const OSC_CC = [[20, 21, 22, 23, 24, 25, 26, 27], [28, 29, 30, 31, 33, 34, 35, 36], [37, 38, 39, 40, 41, 42, 43, 44]];
/** The controls of a session for a patch: Map CC -> key. */
export function sessionControls(d, layer = 0) {
  const map = new Map(COMMON);
  OSC_CC.forEach((ccs, i) => {
    const o = i + 1;
    const type = F.nameAt(d, layer, `Osc${o}Type`);
    const engine = type === 'Kernels' ? [1, 2, 3, 4].map((n) => `V4Osc${o}Macro${n}`) : (ENGINE[type] || []).map((k) => `Osc${o}${k}`);
    map.set(ccs[0], `Osc${o}Type`);
    engine.forEach((k, n) => map.set(ccs[n + 1], k));
    [['CoarsePitch', 5], ['FinePitch', 6], ['Vol', 7]].forEach(([k, n]) => map.set(ccs[n], `Osc${o}${k}`));
  });
  return map;
}

// ------------------------------------------------------------------ a CC's value
const places = (p, model) => F.placesOf(p, model) || p.list.map((_, i) => i);
export function toCc(d, layer, key, model) {
  const p = F.byKey.get(key);
  if (p.kind !== 'l') return Math.round(F.getF(d, layer, key) * 127);
  const list = places(p, model);
  return Math.round((Math.max(0, list.indexOf(F.getL(d, layer, key))) * 127) / Math.max(1, list.length - 1));
}
/** Puts a CC's value into the data as the unit takes it. */
export function fromCc(d, layer, key, model, v) {
  const p = F.byKey.get(key);
  if (p.kind !== 'l') { F.setF(d, layer, key, v / 127); return; }
  const list = places(p, model);
  F.setF(d, layer, key, list[Math.round((v / 127) * (list.length - 1))]);
}

// ------------------------------------------------------------------ mapping files: lines "PidForCC12<tab>pid"
/** The settings of a model by their number on the unit. The Quantum keeps empty numbers for the CV settings of the Iridiums. */
const numbered = (model) => (model === 'core' ? TABLE : TABLE.filter((p) => p.only < 2));
export const CC_COUNT = 120;
export function readMapping(text, model) {
  const table = numbered(model);
  const map = new Map();
  for (const m of String(text).matchAll(/PidForCC(\d+)\s+(-?\d+)/g)) {
    const [cc, pid] = [Number(m[1]), Number(m[2])];
    if (cc < CC_COUNT && table[pid]) map.set(cc, table[pid].key);
  }
  if (!map.size) throw new Error('This file maps no controller. The unit saves one with GLOBAL > MIDI > Save Mapping File.');
  return map;
}
export function writeMapping(map, model) {
  const at = new Map(numbered(model).map((p, i) => [p.key, i]));
  return Array.from({ length: CC_COUNT }, (_, cc) => `PidForCC${cc}\t${at.get(map.get(cc)) ?? -1}\n`).join('');
}
// left free: bank and data entry, wheel, breath, foot, volume, expression, sustain and the other pedals, NRPN and RPN, MPE's 74
const FREE = [3, 5, 8, 9, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 33, 34, 35, 36, 37, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63,
  70, 71, 72, 73, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119];
const osc = (n) => ['Vol', 'Pan', 'CoarsePitch', 'FinePitch', 'WavetablePosition', 'WavetableSpectrum', 'WavetableTravel', 'WaveformPW', 'WaveformSpread', 'WaveformSync', 'ParticlePos', 'ResonatorColor', 'ResonatorDensity'].map((k) => `Osc${n}${k}`);
const env = (e) => ['Attack', 'Decay', 'Sustain', 'Release'].map((k) => `${e}${k}`);
const WANTED = [...osc(1), ...osc(2), ...osc(3), 'Filter1CutOff', 'Filter1Reso', 'Filter1Keytrack', 'Filter1EnvAmount', 'Filter1VeloAmount', 'Filter2CutOff', 'Filter2Reso', 'Filter2EnvAmount', 'FilterPan', 'FilterLevel', 'Filter12Type',
  'DigiFormerType', 'DigiFormerAmount', 'DigiFormerColor', 'DigiFormerLevel', ...env('AmpEnv'), ...env('Filter1Env'), ...env('FreeEnv1'), 'Lfo1Speed', 'Lfo1Warp', 'Lfo2Speed', 'Lfo2Warp', 'Lfo3Speed', 'KomplexSpeed', 'KomplexShape',
  'FXTotalDryWet', 'DelayDryWet', 'DelayFeed', 'ReverbGain', 'ReverbTime', 'LayerVolume', 'LayerPan', 'GlideRate', 'UnisonoDetune', 'ArpGate', 'ArpSwing'];
/** The mapping this editor makes: the settings most turned, on controllers with no job of their own. */
export const ownMapping = () => new Map(WANTED.slice(0, FREE.length).map((k, i) => [FREE[i], k]));

// ------------------------------------------------------------------ the session
export function createLive(model) {
  const states = new WeakMap(); // the data of an editor (ctx.data) -> its state
  const stateOf = (data) => { if (!states.has(data)) states.set(data, { session: null, mapping: null, mappingName: '', values: null, rid: 0 }); return states.get(data); };
  const mine = (st, raw, sub = [0x35]) => { const p = CI.parsePeReply(raw, sub); return p && st.session && p.to === st.session.me && p.from === st.session.dev ? p : null; };

  async function open(g) {
    const st = stateOf(g.ctx.data);
    const me = CI.newMuid();
    st.session = null;
    const r = await g.client.request(Uint8Array.from(CI.discovery(me, 512)), { match: (_m, raw) => { const p = CI.parseDiscoveryReply(raw); return !!p && p.to === me && p.manufacturer[0] === MAKER; }, timeout: 2500 });
    const info = CI.parseDiscoveryReply(Uint8Array.from(r.raw ?? r));
    st.session = { me, dev: info.muid, info, port: g.transport?.output?.name ?? '' };
    await g.client.request(Uint8Array.from(CI.peCapabilities(me, info.muid)), { match: (_m, raw) => raw[3] === 0x0d && raw[4] === 0x31 && CI.muidOf(raw, 10) === me, timeout: 2500 });
    return st;
  }
  async function get(g, resource) {
    const st = stateOf(g.ctx.data);
    if (!st.session || st.session.port !== (g.transport?.output?.name ?? '')) await open(g);
    st.rid = (st.rid + 1) & 0x7f;
    const rid = st.rid;
    const ok = (raw) => { const p = mine(st, raw); return p?.rid === rid ? p : null; };
    const r = await g.client.request(Uint8Array.from(CI.peGetMessage(st.session.me, st.session.dev, rid, { resource })), {
      match: () => false, collect: (_m, raw) => !!ok(raw), complete: (list) => CI.assemble(list.map((m) => ok(m.raw ?? m)).filter(Boolean)).complete, timeout: 4000,
    });
    const got = CI.assemble((r.messages || []).map((m) => ok(m.raw ?? m)).filter(Boolean));
    if (!got.complete) throw new Error(`The unit sent only part of its answer (${resource}).`);
    if (got.header?.status && got.header.status !== 200) throw new Error(`The unit has no ${resource} (status ${got.header.status}).`);
    return got.body;
  }
  /** What the unit plays now: [{cc, name, value, text}], its 40 controls. */
  async function readControls(g) {
    const [list, now] = [await get(g, 'X-ParameterList'), await get(g, 'X-ProgramEdit')];
    const st = stateOf(g.ctx.data);
    st.values = (now?.currentValues || []).map((x, i) => ({ cc: list?.[i]?.controlcc, name: String(x.name ?? list?.[i]?.name ?? '').trim(), value: x.value, text: `${x.displayValue ?? ''}${x.displayUnit ? ` ${x.displayUnit}` : ''}`.trim() })).filter((x) => x.name && Number.isInteger(x.cc));
    return st.values;
  }
  /** A value of the unit put into a patch: its text is finer than its 127 steps, so it counts where both agree. */
  function put(d, key, { value, text }) {
    fromCc(d, 0, key, model, value);
    const p = F.byKey.get(key);
    if (p.kind === 'l' || !text || !TEXTS[p.text]) return;
    const x = typed(p.text, text, depOf(p, model)?.(d, 0), value / 127);
    if (x !== null && Math.abs(x - value / 127) <= 1 / 127) F.setF(d, 0, key, x);
  }
  /** Those values put into a patch: the oscillator types first, as they say what the engine controls are. */
  function applyControls(d, values) {
    const at = new Map(values.map((x) => [x.cc, x]));
    OSC_CC.forEach((ccs, i) => { if (at.has(ccs[0])) fromCc(d, 0, `Osc${i + 1}Type`, model, at.get(ccs[0]).value); });
    let n = 0;
    for (const [cc, key] of sessionControls(d)) if (at.has(cc)) { put(d, key, at.get(cc)); n++; }
    return n;
  }
  /** The CC of a setting now, or null. */
  function ccOf(data, d, layer, key) {
    const st = stateOf(data);
    if (layer) return null; // the unit hears its selected layer only
    if (st.session) for (const [cc, k] of sessionControls(d)) if (k === key) return cc;
    if (st.mapping) for (const [cc, k] of st.mapping) if (k === key && !(st.session && sessionControls(d).has(cc))) return cc;
    return null;
  }
  const sendParam = (p, _v, d, ctx) => {
    if (!p.src || !ctx?.data) return null;
    const cc = ccOf(ctx.data, d, p.layer ?? 0, p.src);
    return cc === null ? null : [0xb0 | (ctx.channel ?? 0), cc, toCc(d, p.layer ?? 0, p.src, model)];
  };
  function close(g) {
    const st = stateOf(g.ctx.data);
    if (st.session) g.client.sendNow?.(Uint8Array.from(CI.invalidateMuid(st.session.me)));
    st.session = null;
  }
  return { stateOf, open, get, readControls, applyControls, ccOf, sendParam, close };
}
