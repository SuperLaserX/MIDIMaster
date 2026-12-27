// The drum instrument page of ZEN-Core keyboards: one key of a drum kit with four waves, a filter and three envelopes.
// Used by zencore-fantom.js and roland-juno-d6.js.
//
//   const B = sceneBlocks(Z, { ...own, 'Inst Common': [...], ...INST_ENVELOPES })
//   const { INST, instInit, instView } = zencoreInst(Z, B)     the layout, its first values, the page's cards

import { writeParam } from '../../core/model/memmap.js';
import { setName } from './zencore-layout.js';
import { BLOCKS, TEXTS } from './zencore-data.js';
import { at } from './zencore-areas.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const env = (k) => [BLOCKS[k][0], BLOCKS[k][1].map(([o, n, bias, label, text, lo, hi, first]) => [o, n, bias, label, typeof text === 'number' ? TEXTS[text] : text, lo, hi, first])];
export const INST_ENVELOPES = { 'Pitch Env': env('penv'), 'Filter Env': env('fenv'), 'Amp Env': env('aenv') };

export function zencoreInst(Z, B) {
  const waveOf = (o) => Math.floor((o - 0x1d) / 0x23);
  const instRows = (off) => B.rowParams('Inst Common', off, { section: 'inst', group: 'Instrument' }).map((p) => {
    const o = p.offset - off; const n = o >= 0x1d && o < 0xa9 ? waveOf(o) : null;
    if (n === null) return { ...p, key: `i_${p.key}`, label: p.label.replace(/^TV[FA] /, ''), group: /^TVF/.test(p.label) ? 'Filter' : /^TVA/.test(p.label) ? 'Amp' : 'Instrument', section: /^TV[FA]/.test(p.label) ? 'env' : 'inst' };
    const w = off + 0x1d + 0x23 * n; // this wave's first byte
    const nib = (d, a) => (d[a] & 15) * 4096 + (d[a + 1] & 15) * 256 + (d[a + 2] & 15) * 16 + (d[a + 3] & 15);
    const q = { ...p, key: `w${n + 1}_${p.key.replace(/^wave_/, '')}`, label: p.label.replace(/^Wave (?!Tempo)/, ''), section: 'waves', group: `Wave ${n + 1}` };
    if (p.label === 'Wave Group Type') q.relayout = true;
    if (p.label === 'Wave Group ID') Object.assign(q, { input: 'number', relayout: true, dynamic: (d) => (d[w + 1] === 0 ? { options: waveGroups(nib(d, w + 2)) } : {}) });
    if (/^Wave Number/.test(p.label)) Object.assign(q, { input: 'number', dynamic: (d) => (d[w + 1] === 0 ? waveList(nib(d, w + 2), nib(d, p.offset)) : {}) });
    if (/^DelayTime$/.test(p.label)) q.dynamic = (d) => ({ hidden: d[w + 25] === 1 });
    if (/^DelayTime \(note\)$/.test(p.label)) q.dynamic = (d) => ({ hidden: d[w + 25] !== 1 });
    if (/^DelayTime Sync$/.test(p.label)) q.relayout = true;
    return q;
  });
  const partialGroup = Z.tone.byKey.get('p1_wave_group_id'); const partialWave = Z.tone.byKey.get('p1_wave_l');
  const probe = Z.tone.init(); // the tone's own lists serve here too
  const asked = (id, n) => { const d = probe; d[Z.tone.byKey.get('p1_osc_type').offset] = 0; writeParam(d, { ...partialGroup, dynamic: undefined, options: undefined }, id); writeParam(d, { ...partialWave, dynamic: undefined, options: undefined }, n); return d; };
  const waveGroups = (id) => partialGroup.dynamic(asked(id, 0)).options;
  const waveList = (id, n) => { const { hidden, ...x } = partialWave.dynamic(asked(id, n)); return x; };
  const envRows = (struct, group) => (off) => B.rowParams(struct, off, { prefix: 'i_', section: 'env', group, labels: Object.fromEntries(B.rowNames(struct).map((l) => [l, l.replace(/^(Pitch|TVF|TVA) Env /, '')])) });
  const INST = B.layout('inst', [
    { struct: 'Inst Common', addr: 0, params: instRows },
    { struct: 'Pitch Env', addr: at(0, 0, 2), params: envRows('Pitch Env', 'Pitch envelope') },
    { struct: 'Filter Env', addr: at(0, 0, 3), params: envRows('Filter Env', 'Filter envelope') },
    { struct: 'Amp Env', addr: at(0, 0, 4), params: envRows('Amp Env', 'Amp envelope') },
  ]);
  const put = (d, k, v) => writeParam(d, { ...INST.p(k), dynamic: undefined }, v);
  const instInit = () => { const d = INST.init(); setName(d, 'INIT INST'); range(4, (n) => { put(d, `w${n + 1}_pan`, 64); put(d, `w${n + 1}_group_id`, Z.options.waves[0]); }); put(d, 'w1_switch', 1); put(d, 'i_alternate_pan_depth', 64); return d; };
  const envelope = (levels, start, extra = {}) => ({ envelope: { times: [1, 2, 3, 4].map((n) => `i_${extra.k}_env_time${n}`), levels, start, sustain: 2, ...(extra.bipolar ? { bipolar: true } : {}) } });
  const instView = {
    sections: [{ key: 'waves', label: 'Waves' }, { key: 'env', label: 'Filter, amp, envelopes' }, { key: 'inst', label: 'Instrument' }],
    layout: ['Wave 1', 'Wave 2', 'Wave 3', 'Wave 4', 'Pitch envelope', 'Filter', 'Filter envelope', 'Amp', 'Amp envelope', 'Instrument'].map((group) => ({ group })),
    groupInfo: {
      'Pitch envelope': envelope([1, 2, 3, 4].map((n) => `i_pitch_env_level${n}`), 'i_pitch_env_level0', { k: 'pitch', bipolar: true }),
      'Filter envelope': envelope([1, 2, 3, 4].map((n) => `i_tvf_env_level${n}`), 'i_tvf_env_level0', { k: 'tvf' }),
      'Amp envelope': envelope([...[1, 2, 3].map((n) => `i_tva_env_level${n}`), 0], 0, { k: 'tva' }),
    },
  };
  return { INST, instInit, instView };
}
