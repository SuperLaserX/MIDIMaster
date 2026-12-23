// Novation KS4 / KS5 / KS Rack program and performance <-> the shared synth model (core/mainlib/common.js).
//
// A program is the K-Station's with more waves, a filter type and more modulation: its translator with those parts
// changed (novation-station-translate.js). A K-Station or A-Station program is taken as the KS's own system converts
// it (B06C). A performance is four parts, each with its whole sound: it comes back exactly within the family.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { stationTranslator } from './novation-station-translate.js';

const FAMILY = 'novation-ks';
const PSIZE = 256;
const NAME_AT = 0x97;
const PERF_NAME = 0xc0;
const ROM = ['Organ', 'Harpsichord', 'Electric piano', 'Slap bass', 'Rhodes piano', 'Rhodes tine', 'Wurly EP', 'Clavinet', 'Analogue bass', 'Kick 1', 'Kick 2', 'Kick 3', 'Snare 1', 'Snare 2', 'Snare 3',
  'Tom start', 'Rimshot', 'Sticks', 'Closed hi-hat', 'Open hi-hat', 'Tambourine', 'Conga', 'Cowbell', 'Cymbal'];
const WAVES = ['sine', 'triangle', 'saw', 'square', 'noise', 'noise', 'noise', 'noise', ...ROM.map((x) => `rom:${x}`)];
const LFO_WAVES = ['sine', 'triangle', 'saw', 'square', 'sample-hold', ...Array.from({ length: 27 }, () => null)];
const CATS = ['synth-bass', 'pulsating', 'other-synth', 'techno-synth', 'soft-pad', 'el-piano', 'strings', 'synth-brass', 'organ', 'synth-fx', 'soft-lead', 'hard-lead', 'bell', 'sound-fx', 'vox', 'beat-groove', 'drums'];
const CAT_FROM = { ...Object.fromEntries(CATS.map((id, i) => [id, i])), bass: 0, 'bright-pad': 4, 'ac-piano': 5, keyboards: 5, orchestra: 6, 'ac-brass': 7, 'hit-stab': 7, percussion: 16, plucked: 1 };

/** The Head Library category of a program (byte B0; the User categories and Init have none). */
export const programCategory = (d) => CATS[d[0xb0]] ?? 'none';
export const setProgramCategory = (d, id) => { if (CAT_FROM[id] !== undefined) d[0xb0] = CAT_FROM[id]; };

/** A K-Station / A-Station program (128 bytes) as the KS converts one it receives. `rest`: a KS program for bytes 80-D0. */
export function fromStation(s, rest) {
  const d = Uint8Array.from(rest);
  d.set(s.subarray(0, 128));
  [0x80, 0x81, 0x82].forEach((b, i) => { d[b] = (s[5] >> (2 * i)) & 3; });
  d[5] = (s[5] >> 6) & 1;
  d[0x83] = ((s[0x4e] >> 2) & 3) + 1;
  d[0x84] = ((s[0x4e] >> 4) & 3) + 1;
  d[0x4f] = s[0x4f] & 0xf6;
  d[0x93] = (s[0x50] & 0x78) >> 1;
  d[0x7d] = Math.max(0, s[0x7d] - 64);
  return d;
}

const putText = (d, at, t) => { for (let i = 0; i < 16; i++) { const c = String(t ?? '').charCodeAt(i); d[at + i] = c >= 32 && c <= 126 ? c : 32; } };
const textAt = (d, at) => String.fromCharCode(...d.subarray(at, at + 16)).trimEnd();

/** engine: what differs in the XioSynth and X-Station, the same program with fewer waves and more bytes (novation-xio-common.js). */
export function ksTranslator(params, { modelId, unitName, initProgram, initPerf, engine = {} }) {
  const own = stationTranslator(params, { modelId, unitName }, {
    family: FAMILY, size: 0xd1, shared: 'KS4, KS5 and KS Rack share it', waves: WAVES.slice(0, engine.waves ?? WAVES.length), lfoWaves: LFO_WAVES, waveKey: (i) => `b8${i}`, lfoKey: (i) => `b8${3 + i}`,
    filterKey: 'b8c', filterTypes: ['lpf', 'bpf', 'hpf'], pitchLfo2: 0xab, cutoffVelocity: 0x96, level: [0, 0, 30],
    convert: {
      'novation-station': (s, _base, r) => { r.mapped.push('the whole program, converted as the KS does it'); return fromStation(s, initProgram()); },
      'novation-xs': (s, _base, r) => { const d = initProgram(); d.set(s.subarray(0, 0xd1)); r.mapped.push('the whole program, the KS has the same'); return d; },
      'novation-xio': (s, _base, r) => { const d = initProgram(); d.set(s.subarray(0, 0xd1)); r.mapped.push('the whole program, the KS has the same'); if (s[0xe3] & 1) r.dropped.push('X-Gator'); return d; },
      ...engine.convert,
    },
    ...engine.own,
  });
  const programToCommon = (d) => ({ ...own.toCommon(d), name: textAt(d, NAME_AT) });
  const programFromCommon = (c, base) => {
    const out = own.fromCommon(c, base);
    if (c.name && c.extra?.family !== (engine.own?.family ?? FAMILY)) putText(out.data, NAME_AT, c.name);
    return out;
  };

  function perfToCommon(d) {
    const parts = [0, 1, 2, 3].map((k) => {
      const p = d.subarray(k * PSIZE, (k + 1) * PSIZE);
      return {
        part: k + 1, name: textAt(p, NAME_AT), on: !!((d[0xbe] >> k) & 1), channel: p[0xb5] & 15, bank: p[0xbb], program: p[0xbc], level: unit(p[0xb3]), low: p[0xb6], high: p[0xb7],
        transpose: p[0xb8] - 64, fine: p[0xb9] - 64, patch: programToCommon(Uint8Array.from(p)),
      };
    });
    const { model, kind, ...first } = parts.find((p) => p.on)?.patch ?? parts[0].patch; // a synth without parts plays the first sound
    return { ...first, model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: textAt(d, PERF_NAME), tempo: d[0x54] + 64, parts, extra: { family: FAMILY, model: modelId, performance: toBase64(d), match: hashBytes(d) } };
  }

  function perfFromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.performance) {
      const d = Uint8Array.from(base);
      d.set(fromBase64(c.extra.performance).subarray(0, 4 * PSIZE));
      r.mapped.push(`the whole performance (${c.extra.model === modelId ? 'the same instrument' : 'KS4, KS5 and KS Rack share it'})`);
      return { data: d, report: r };
    }
    const d = initPerf();
    const list = c.parts?.length ? c.parts : [{ on: true, patch: c }];
    let playing = 0;
    list.slice(0, 4).forEach((p, k) => {
      if (!p) return;
      const at = k * PSIZE;
      const patch = p.patch ?? (k === 0 && c.osc ? c : null);
      if (patch) {
        const s = programFromCommon({ ...patch, kind: 'patch' }, initProgram());
        d.set(s.data.subarray(0, 0xb3), at);
        r.mapped.push(`Part ${k + 1}: its sound`);
        r.approximated.push(...s.report.approximated.map((x) => `Part ${k + 1}: ${x}`)); r.dropped.push(...s.report.dropped.map((x) => `Part ${k + 1}: ${x}`));
      } else r.dropped.push(`Part ${k + 1}: its sound (only its number is known)`);
      if (p.name) putText(d, at + NAME_AT, p.name);
      if (p.on !== false) playing |= 1 << k;
      if (typeof p.channel === 'number') d[at + 0xb5] = p.channel & 15;
      if (typeof p.level === 'number') d[at + 0xb3] = fromUnit(p.level);
      if (typeof p.low === 'number') d[at + 0xb6] = clamp(p.low, 0, 127);
      if (typeof p.high === 'number') d[at + 0xb7] = clamp(p.high, 0, 127);
      if (typeof p.transpose === 'number') d[at + 0xb8] = clamp(64 + p.transpose, 0, 127);
      if (typeof p.fine === 'number') d[at + 0xb9] = clamp(64 + p.fine, 0, 127);
    });
    if (list.length > 4) r.dropped.push(`${list.length - 4} part(s) beyond four`);
    d[0xbe] = playing || 1;
    d[0xbd] = 1;
    if (c.tempo) { d[0x54] = clamp(c.tempo - 64, 0, 127); r.mapped.push('Tempo'); }
    d[0xbf] = d[0x54];
    putText(d, PERF_NAME, c.name || 'PERFORMANCE');
    return { data: d, report: tidy(r) };
  }
  return { programToCommon, programFromCommon, perfToCommon, perfFromCommon };
}
