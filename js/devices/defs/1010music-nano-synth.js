// 1010music nanobox Lemondrop and Fireball: one synthesizer with two kinds of oscillator. They share every part but the first two oscillators
// (Lemondrop: grains of a WAV file; Fireball: wavetables), so one place describes both. docs/devices/1010music-nanobox.md.
import { nanoFormat, NONE, STEPS } from './1010music-nano-files.js';
import { nanoParams } from './1010music-nano-params.js';
import { nanoDef } from './1010music-nano.js';
import { nanoTranslator } from './1010music-nano-translate.js';

const SOURCES = [['env1', 'ENV1'], ['env2', 'ENV2'], ['lfo1', 'LFO1'], ['lfo2', 'LFO2'], ['seq', 'SEQ'], ['velocity', 'Velocity'], ['aftertouch', 'Pressure'], ['key', 'Key'], ['modwheel', 'Mod Wheel'], ['macrox', 'X'], ['macroy', 'Y'], ['midicc', 'CC']];
const FX = ['modwheel', 'macrox', 'macroy', 'midicc'];

/** o: { id, unit, mark, ext, settings, TEXTS, CELLS, DESTS, osc (cell type), oscNames: [2 names], oscTab, fileLabel, start (the WAV file of a new preset), demo, ... } */
export function nanoSynth(o) {
  const cell = (key, row, ...types) => ({ key, synth: 0, row, types });
  const M = {
    unit: o.unit, mark: o.mark, own: o.osc, cells: o.CELLS, map: false, blank: (synth) => (synth === 3 ? 'null' : 'samtempl'),
    synths: [{ id: 0, rows: 17 }, { id: 1, rows: 1 }, { id: 2, rows: 1 }, { id: 3, rows: 1 }],
    slots: [
      { ...cell('osc1', 1, o.osc), file: true, fileNew: o.start }, { ...cell('osc2', 2, o.osc), file: true, fileNew: o.start }, cell('osc3', 3, 'osc'), cell('filt1', 4, 'filter'), cell('filt2', 5, 'filter'),
      cell('env1', 6, 'env'), cell('env2', 7, 'env'), cell('lfo1', 8, 'lfo'), cell('lfo2', 9, 'lfo'), cell('seq', 10, 'seqmod'), cell('main', 11, 'partparms'),
      { key: 'fx1', synth: 1, row: 0, types: ['flangerdist', 'chorus', 'phaser'], fx: true }, { key: 'fx2', synth: 2, row: 0, types: ['delay', 'reverb'], fx: true },
    ],
  };
  const F = nanoFormat(M);
  const PARTS = [['osc1', o.oscNames[0]], ['osc2', o.oscNames[1]], ['osc3', 'OSC'], ['filt1', 'Filter 1'], ['filt2', 'Filter 2'], ['env1', 'ENV1'], ['env2', 'ENV2'], ['lfo1', 'LFO1'], ['lfo2', 'LFO2'], ['fx1', 'FX1'], ['fx2', 'FX2']];
  const P = nanoParams(F, {
    TEXTS: o.TEXTS, DESTS: o.DESTS, sources: { cell: SOURCES, fx: SOURCES.filter(([n]) => FX.includes(n)) }, parts: PARTS, partNames: Object.fromEntries(PARTS), fileLabel: o.fileLabel, unshown: o.unshown,
    typeNames: { flangerdist: 'Flanger+Dist', chorus: 'Chorus', phaser: 'Phaser', delay: 'Delay', reverb: 'Reverb' },
    settings: [['nanobox', ['headphvol', 'scrbrightness', 'globcomp', 'enablelowpowermode']], ['MIDI', ['midiglobchan', 'midircvprogchng', 'macroxcc', 'macroycc', 'miditypeoutput']], ['Line input', ['liveinputamt', 'liveinputstereo']], ['Clock', ['clockinppq']], ['Recording', ['recinput', 'ingain', 'recusethres', 'recthresh']]],
  });
  const MAIN = [['Preset', ['globtempo', 'oscphasereset', 'midibend', ...(o.unshown ? [] : ['unisonmode', 'unisondetune', 'unisonspread', 'unisonvcount'])]], ['Keyboard', ['keymode', 'keyroot']], ['X/Y pad', ['macroxsnap', 'macroysnap']]];
  const group = (key) => PARTS.find(([k]) => k === key)[1];
  const part = (section, ...keys) => keys.flatMap((k) => P.cellParams(k, `${k}.`, group(k), section));
  const params = [
    ...part('osc', 'osc1', 'osc2', 'osc3'), ...part('filt', 'filt1', 'filt2'), ...part('env', 'env1', 'env2', 'lfo1', 'lfo2'),
    ...P.cellParams('seq', 'seq.', 'SEQ', 'seq'), ...P.seqmodSteps('seq'), ...part('fx', 'fx1', 'fx2'),
    ...MAIN.flatMap(([g, names]) => P.cellParams('main', 'main.', g, 'main', undefined, names)), ...P.modParams(),
  ];
  const stepsUsed = (d) => F.get(d, F.slot('seq'), 'seqsteps');
  const { toCommon, fromCommon } = nanoTranslator({ F, P, family: o.id, osc: o.osc, unit: o.unit });
  const assigned = (d) => { const by = new Map(); for (const [k, t] of PARTS) for (const m of F.mods(d, F.slot(k))) if (m.src === 'midicc') { const n = m.chan * 128 + m.cc; if (!by.has(n)) by.set(n, { chan: m.chan, cc: m.cc, does: [] }); by.get(n).does.push(`${t} ${P.destName(d, F.slot(k), m.dest)} ${P.show(9, m.amount)}`); } return [...by.entries()].sort(([a], [b]) => a - b).map(([, x]) => x); };
  const def = nanoDef({
    F, P, id: o.id, unit: o.unit, ext: o.ext, settings: o.settings, demo: () => o.demo(F, P), coverage: o.coverage,
    preset: {
      params, sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'filt', label: 'Filters' }, { key: 'env', label: 'Envelopes, LFOs' }, { key: 'mods', label: 'Modulations' }, { key: 'seq', label: 'SEQ' }, { key: 'fx', label: 'Effects' }, { key: 'main', label: 'Preset Config' }],
      layout: [...PARTS.map(([, g]) => ({ group: g })), { group: 'Part to modulate' }, P.modLayout, { group: 'SEQ' }, { group: 'Steps', wide: true }, ...MAIN.map(([g]) => ({ group: g }))],
      groupInfo: { Steps: { note: 'Each step moves the settings that have a modulation with the source SEQ, from -100% to 100% of its amount.', steps: { lanes: { '': 'Step' }, zero: { '': 0 }, end: stepsUsed } } },
      patchKinds: ['patch'], toCommon, fromCommon,
    },
    live: ({ d, s, h, slider, ch }) => {
      const xy = [['X', 'macroxcc'], ['Y', 'macroycc']].map(([t, n]) => [t, F.getSetting(s, n) - 1]).filter(([, cc]) => cc >= 0), cc = assigned(d);
      return [
        h('div.card.wide', h('h3', 'X/Y pad'), xy.length ? h('table.list', h('tbody', xy.map(([t, n]) => slider(`xy${t}`, `${t} (CC ${n})`, 'As the finger on the pad', (v) => [0xb0 | ch, n, v])))) : h('div.empty', 'Select controllers for X Mod and Y Mod on the Settings page, and on the unit.')),
        h('div.card.wide', h('h3', 'Controllers the preset uses'), cc.length ? h('table.list', h('tbody', cc.map((x) => slider(`${x.chan}/${x.cc}`, `CC ${x.cc}, Ch ${x.chan + 1}: ${x.does.join(', ')}`, '', (v) => [0xb0 | x.chan, x.cc, v])))) : h('div.empty', 'None. Add a modulation with source CC on the Preset page.')),
      ];
    },
    notes: ['Notes play it at their pitch, with velocity, pressure, bend and modulation wheel, on the channel of MIDI In.', 'X Mod and Y Mod (Settings): the controllers that move the X/Y pad.'],
  });
  return { def, F, P, params, assigned, NONE, STEPS };
}
