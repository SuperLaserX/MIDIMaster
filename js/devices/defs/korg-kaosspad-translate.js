// A program memory of the Kaoss Pad <-> the shared model. It holds no settings of the effect: which effect program plays, its depth, and the pad.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { nearestName } from './translate-helpers.js';
import { initMemory, isMemory } from './korg-kaosspad-data.js';

const FAMILY = 'korg-kaoss-pad', PART = { filter: 'eq', eq: 'eq', modulation: 'modulation', lfo: 'modulation', delay: 'delay', reverb: 'reverb', compressor: 'compressor' };
/** Words in the name of another unit's effect, and the name of the program that is closest to it. */
const WORDS = [[/PING/, 'PingPongDl'], [/REVERSE.*(DEL|ECHO)/, 'RvsDlyMix'], [/TAPE/, 'TapeEcho'], [/DUB/, 'DubEcho'], [/MULTI|LCR|3-?TAP/, 'LCR Delay'], [/ECHO|DELAY/, 'Delay'], [/SPRING/, 'SpringRvb'], [/GATE/, 'GateReverb'], [/REVERSE/, 'ReversGate'], [/REVERB|HALL|ROOM|PLATE/, 'Reverb'],
  [/PHAS/, 'Phaser'], [/FLANG|CHORUS|ENSEMBLE/, 'Flanger'], [/PAN|TREM/, 'AutoPan'], [/RING/, 'RingMod&HP'], [/PITCH|SHIFT|OCTAV|HARMON/, 'PitchShift'], [/DECIM|CRUSH|LO-?FI/, 'Decimator'], [/DIST|FUZZ|DRIVE|TUBE/, 'FuzzDist'], [/COMP|LIMIT/, 'Compressor'], [/ISOLAT/, 'Isolator'], [/HIGH ?PASS|HPF/, 'HPF'], [/BAND ?PASS|BPF/, 'BPF'], [/LOW ?PASS|LPF|FILTER|WAH/, 'LPF'], [/EQ/, '4bandEQ']];
const KIND = { delay: 'Delay', reverb: 'Reverb', modulation: 'Flanger', distortion: 'FuzzDist', compressor: 'Compressor', eq: '4bandEQ' };

export function translators({ id, programs, motion = true }) {
  const named = (n) => programs.findIndex((p) => p.name === n);
  return {
    category: () => 'none',
    toCommon: (d) => { const p = programs[d[0]] ?? programs[0], part = PART[p.kind]; return { model: COMMON_MODEL, kind: 'effect', name: p.name, effects: part ? { [part]: { type: p.name, level: d[6] / 127 } } : {}, extra: { family: FAMILY, model: id, memory: toBase64(d), program: p.name } }; },
    fromCommon(c, base) {
      const r = emptyReport(), x = c?.extra?.family === FAMILY && c.extra.memory ? c.extra : null, was = x ? fromBase64(x.memory) : null;
      if (x?.model === id && isMemory(was, programs, motion)) { r.mapped.push('the whole program memory'); return { data: was, report: r, choices: [] }; }
      const d = Uint8Array.from(isMemory(base, programs, motion) ? base : initMemory()), fx = Object.entries(c?.effects ?? {}).filter(([, e]) => e && (e.level ?? 1) > 0);
      const [kind, e] = fx.find(([k]) => k === 'delay') ?? fx.find(([k]) => k === 'reverb') ?? fx[0] ?? [], type = String(e?.type ?? c?.name ?? ''), word = WORDS.find(([re]) => re.test(type.toUpperCase()))?.[1];
      if (!e && !word) { r.dropped.push('No effect in the source sound: the memory keeps its program'); return { data: d, report: r, choices: [] }; }
      const same = named(type), n = same >= 0 ? same : named(word ?? KIND[kind]); d[0] = n >= 0 ? n : Math.max(0, nearestName(type, programs.map((p) => p.name)));
      (same >= 0 ? r.mapped : r.approximated).push(`${type || kind} as the program ${programs[d[0]].name}`); if (typeof e?.level === 'number') { d[6] = Math.max(0, Math.min(127, Math.round(e.level * 127))); r.mapped.push('FX Depth'); }
      fx.filter(([k]) => k !== kind).forEach(([k]) => r.dropped.push(`the ${k}: a program is one effect`)); r.dropped.push('The settings of the effect: the pad plays them'); return { data: d, report: r, choices: [] };
    },
  };
}
