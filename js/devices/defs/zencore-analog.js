// The tones of Roland's analog models (JUPITER-8, JX-8P, JUNO-106, SH-101, JUNO-60) as an editor page: they share the block
// MDLSYN0, and each shows the settings of its own screen (zencore-synth-names.js SYN0_VIEWS). Used by zencore-synth.js
// (Juno-X, Jupiter-X) and roland-gaia2.js.
//
//   syn0Rows([4, 1, 3])   { sections, layout, groupInfo, rows(offset, blocks), init(L, data) }; the first model is the one of a new tone

import { readParam, writeParam } from '../../core/model/memmap.js';
import { SYN0_VIEWS } from './zencore-synth-names.js';

/** The analog models share one block; each shows the settings its screen has, under its names. */
export function syn0Rows(models) {
  const views = new Map(models.map((m) => [m, new Map(SYN0_VIEWS[m].rows.map(([name, label, , , extra]) => [name, { label, ...extra }]))]));
  const where = new Map([...models].reverse().flatMap((m) => SYN0_VIEWS[m].rows.map(([name, , section, group]) => [name, { section, group }])));
  const names = [...new Set(models.flatMap((m) => SYN0_VIEWS[m].rows.map(([name]) => name)))]; // in the first model's order
  const eg = (n) => ({ envelope: { keys: Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((x) => [x, `env${n}_${x}`])) } });
  return {
    sections: [{ key: 'osc', label: 'LFO and oscillator' }, { key: 'filter', label: 'Filter and amp' }, { key: 'common', label: 'Playing' }],
    layout: ['LFO', 'Oscillator', 'Oscillator 2', 'Pitch envelope', 'Mixer', 'Filter', 'Amp', 'Envelope 1', 'Envelope', 'Bend and modulation', 'Portamento', 'Aftertouch', 'Character', 'Tone', 'MFX', 'MFX control'].map((group) => (group === 'MFX' ? { group, wide: true } : { group })),
    groupInfo: { 'Envelope 1': eg(1), Envelope: eg(2) },
    rows: (off, blocks) => {
      const model = (d) => (d[off] & 15) * 16 + (d[off + 1] & 15);
      const order = (p) => names.indexOf(p.name0);
      return blocks.rowParams('MDLSYN0', off, { section: 'osc', group: 'Tone' }).map((p, i) => ({ ...p, name0: blocks.rowNames('MDLSYN0')[i] }))
        .map((p) => {
          if (p.key === 'model') return { ...p, section: 'osc', group: 'Tone', readOnly: true, control: 'list', default: models[0], options: models.map((m) => [m, SYN0_VIEWS[m].name]), name0: undefined };
          if (!where.has(p.name0)) return { ...p, internal: true };
          const own = p.dynamic;
          return { ...p, ...where.get(p.name0), dynamic: (d) => {
            const v = views.get(model(d)) ?? views.get(models[0]);
            const x = v.get(p.name0);
            if (!x) return { hidden: true };
            const rest = { ...x };
            const now = readParam(d, { ...p, dynamic: undefined });
            if (rest.options && !rest.options.some(([n]) => n === now)) rest.options = [...rest.options, [now, String(now)]];
            return { ...(own ? own(d) : {}), ...rest };
          } };
        }).sort((a, b) => order(a) - order(b));
    },
    init: (L, d) => { for (const [k, v] of Object.entries(SYN0_VIEWS[models[0]].init)) writeParam(d, { ...L.p(k), options: undefined, dynamic: undefined }, v); },
  };
}
