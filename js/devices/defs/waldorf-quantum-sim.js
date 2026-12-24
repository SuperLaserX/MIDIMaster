// Demo mode: a Quantum or Iridium that answers MIDI-CI as OS 4.0.6 does (tests/waldorf-quantum-emu.test.js) and takes the CCs of its
// session and of a mapping.

import * as CI from './korg-opsix-ci.js';
import * as F from './waldorf-quantum-file.js';
import { sessionControls, toCc, fromCc, MASTER_VOLUME, MAKER } from './waldorf-quantum-live.js';
import { makeParams } from './waldorf-quantum-params.js';

export const MODEL_NAMES = { quantum: 'Quantum', iridium: 'Iridium', keyboard: 'Iridium Keyboard', core: 'Iridium Core' };
const enc = new TextEncoder();
const u14 = (n) => [n & 0x7f, (n >> 7) & 0x7f];
const CHUNK = 448;

export function simulate(model) {
  const st = { data: F.initPatch(model), mapping: new Map(), muid: 0, peer: 0, volume: 101, program: null };
  F.setName(st.data, 0, 'Osc1Type', 'Waveform'); F.setF(st.data, 0, 'Filter1CutOff', 0.62); F.setF(st.data, 0, 'Filter1Reso', 0.2);
  F.setHeadText(st.data, F.NAME, 'Demo patch');
  const params = new Map(makeParams(model).filter((p) => p.layer === 0).map((p) => [p.src, p]));
  const shownAs = (key) => { const p = params.get(key); const v = { ...p, ...p.dynamic?.(st.data) }; const x = v.get(st.data); return v.format ? v.format(x) : v.options.find(([a]) => a === x)?.[1] ?? ''; };
  /** The 96 places of the session in order of their controllers. */
  function slots() {
    const at = sessionControls(st.data);
    const ccs = [...Array.from({ length: 20 }, (_, i) => 12 + i), ...Array.from({ length: 31 }, (_, i) => 33 + i), ...Array.from({ length: 45 }, (_, i) => 65 + i)];
    return ccs.map((cc) => {
      if (cc === MASTER_VOLUME) return { name: 'Master Vol', controlcc: cc, value: st.volume, text: `${(40 * Math.log10(st.volume / 127)).toFixed(3)} dB` };
      const key = at.get(cc);
      return key ? { name: params.get(key).label, controlcc: cc, value: toCc(st.data, 0, key, model), text: shownAs(key) } : { name: '', controlcc: cc, value: 0, text: '' };
    });
  }
  const resource = (name) => {
    switch (name) {
      case 'ResourceList': return ['DeviceInfo', 'ChannelList', 'ProgramList', 'JSONSchema', 'X-ParameterList', 'X-ProgramEdit'].map((r) => ({ resource: r }));
      case 'DeviceInfo': return { version: '4.0.6.0', manufacturerId: [MAKER, 0, 0], manufacturer: 'Waldorf Music GmbH', familyId: [0, 0], family: 'Quantum & Iridium', modelId: [43, 0], model: MODEL_NAMES[model], versionId: [4, 0, 6, 0] };
      case 'X-ParameterList': return slots().map((s) => ({ name: s.name, controlcc: s.controlcc, default: 0 }));
      case 'X-ProgramEdit': return { currentValues: slots().map((s) => ({ name: s.name, value: s.value, displayValue: s.text, displayUnit: '' })) };
      default: return null;
    }
  };
  const head = (sub) => [0xf0, 0x7e, 0x7f, 0x0d, sub, 1, ...CI.muidBytes(st.muid), ...CI.muidBytes(st.peer)];
  function reply(rid, body) {
    const bytes = body === null ? [] : [...enc.encode(JSON.stringify(body))];
    const chunks = Math.max(1, Math.ceil(bytes.length / CHUNK));
    return Array.from({ length: chunks }, (_, i) => {
      const h = i ? [] : [...enc.encode(JSON.stringify({ status: body === null ? 404 : 200 }))];
      const part = bytes.slice(i * CHUNK, (i + 1) * CHUNK);
      return [...head(0x35), rid, ...u14(h.length), ...h, ...u14(chunks), ...u14(i + 1), ...u14(part.length), ...part, 0xf7];
    });
  }
  function handle(raw) {
    if ((raw[0] & 0xf0) === 0xb0) {
      const [, cc, v] = raw;
      if (st.peer && cc === MASTER_VOLUME) { st.volume = v; return null; }
      const key = (st.peer && sessionControls(st.data).get(cc)) || st.mapping.get(cc);
      if (key) fromCc(st.data, 0, key, model, v);
      return null;
    }
    if ((raw[0] & 0xf0) === 0xc0) { st.program = raw[1]; return null; }
    if (raw[0] !== 0xf0 || raw[1] !== 0x7e || raw[3] !== 0x0d) return null;
    const from = CI.muidOf(raw, 6), to = CI.muidOf(raw, 10);
    if (raw[4] === 0x70) { st.muid ||= CI.newMuid(); st.peer = from; return [[...head(0x71), MAKER, 0, 0, 0, 0, 0x2b, 0, 0, 6, 0, 4, 0, 0, 0, 4, 0, 0xf7]]; }
    if (to !== st.muid && raw[4] !== 0x7e) return null;
    if (raw[4] === 0x7e) { if (from === st.peer) st.peer = 0; return null; }
    if (raw[4] === 0x30) return [[...head(0x31), 1, 0xf7]];
    if (raw[4] === 0x34) {
      const p = CI.parsePeReply(raw, [0x34]);
      return reply(p.rid, p.header ? resource(p.header.resource) : null);
    }
    return null;
  }
  return { state: st, handle };
}
