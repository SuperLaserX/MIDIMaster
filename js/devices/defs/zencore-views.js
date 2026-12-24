// ZEN-Core tone and drum kit pages, shared by every ZEN-Core editor: the cards, envelope and EQ graphs, the drum map
// table and the object's own functions (read, send, name, category, files). The layout and messages: zencore-layout.js.
//
//   const V = zencoreViews(Z, TR);                               TR: zencoreTranslator(...) of zencore-translate.js
//   { key: 'tone', page: 'Tone', label: 'Tone', target, slots, note, ...V.tone({ base: (ctx) => address, isBase }) }
//   { key: 'kit', page: 'Drum kit', ..., ...V.kit({ base, isBase, channel: (g) => 0-15 | null }) }
//
//   base(ctx)     address of the object being edited (a number, addrToInt)
//   isBase(addr)  the base of the tone (kit) that address belongs to, or null: which messages of a file are one
//   what          the unit's name for messages and buttons
// V.kitNotes(data) lists a kit's keys with their instruments. V.slot(kind, address) gives fetch / fetchName / store for a slot at address(bank, i).

import { intToAddr, readBlock } from '../../core/midi/roland.js';
import { readParam } from '../../core/model/memmap.js';
import { NAME_LENGTH, nameOf, setName, instName, KIT_FIRST, KIT_KEYS } from './zencore-layout.js';

const P4 = [1, 2, 3, 4];
const SECTIONS = [['common', 'Common'], ['mix', 'Partial mix'], ['osc', 'Oscillators'], ['pitch', 'Pitch'], ['filter', 'Filter'], ['amp', 'Amplifier'],
  ['lfo1', 'LFO 1'], ['lfo2', 'LFO 2'], ['matrix', 'Matrix'], ['eq', 'EQ'], ['mfx', 'MFX']].map(([key, label]) => ({ key, label }));
const KIT_SECTIONS = [['keys', 'Keys'], ['comp', 'Compressors'], ['mfx', 'MFX'], ['common', 'Common']].map(([key, label]) => ({ key, label }));
const KIT_COLUMNS = [['inst', 'Set instrument'], ['level', 'Level'], ['pan', 'Pan'], ['mute_group', 'Mute group'], ['output_assign', 'Output'], ['chorus_send_level', 'Chorus'], ['reverb_send_level', 'Reverb'],
  ['key_offset', 'Key offset'], ['fine_tune_offset', 'Fine'], ['tvf_cutoff_offset', 'Cutoff'], ['tvf_resonance_offset', 'Resonance'], ['tva_attack_time_offset', 'Attack'], ['tva_decay_time_offset', 'Decay'], ['tva_release_time_offset', 'Release'],
  ['eq_switch', 'EQ'], ['eq_low_gain', 'Low gain'], ['eq_low_frequency', 'Low freq'], ['eq_mid_gain', 'Mid gain'], ['eq_mid_frequency', 'Mid freq'], ['eq_mid_q', 'Mid Q'], ['eq_high_gain', 'High gain'], ['eq_high_frequency', 'High freq']].map(([key, label]) => ({ key, label }));

export function zencoreViews(Z, TR) {
  // ---------------------------------------------------------------- the tone's cards
  const layout = [];
  const groupInfo = {};
  const T = Z.tone;
  /** The card of a tone parameter: the four partials side by side, their envelopes, controllers and steps apart. */
  function regroup() {
    for (const p of T.params) {
      const m = /^p(\d)_(?:l(\d)_)?(.*)$/.exec(p.key);
      if (!m) continue;
      const [n, l, k] = [m[1], m[2], m[3]];
      const kind = /^(pitch|tvf|tva)_env_/.test(k) ? 'envelope' : /^[1-4]_(source|destination|sens)/.test(k) ? 'controllers' : l && /^step/.test(k) ? `LFO ${l} steps` : p.section === 'eq' ? 'EQ' : l ? `LFO ${l}` : null;
      if (l && /^step/.test(k)) { p.section = `lfo${l}`; if (/^step\d/.test(k)) p.control = 'fader'; }
      if (kind === 'controllers') p.label = p.label.replace(/^\d: /, ''); // the row names the controller
      p.group = `Partial ${n}${kind ? ` ${kind}` : ''}`;
    }
  }
  regroup();
  const rowsOf = (n, l) => [
    { label: 'Length', keys: [`p${n}_l${l}_step_size`] },
    // short rows: a row of a card does not wrap
    ...[0, 8].map((from) => ({ label: `Steps ${from + 1}-${from + 8}`, keys: Array.from({ length: 8 }, (_, i) => `p${n}_l${l}_step${from + i + 1}`) })),
    ...[0, 4, 8, 12].map((from) => ({ label: `Curves ${from + 1}-${from + 4}`, keys: Array.from({ length: 4 }, (_, i) => `p${n}_l${l}_step_curve${from + i + 1}`) })),
  ];
  const LAST = [];
  for (const n of P4) {
    const p = `p${n}`;
    layout.push({ group: `Partial ${n}` }, { group: `Partial ${n} envelope` });
    LAST.push({ group: `Partial ${n} LFO 1` }, { group: `Partial ${n} LFO 2` }, { group: `Partial ${n} LFO 1 steps`, rows: rowsOf(n, 1), wide: true }, { group: `Partial ${n} LFO 2 steps`, rows: rowsOf(n, 2), wide: true },
      { group: `Partial ${n} controllers`, rows: P4.map((c) => ({ label: `Control ${c}`, keys: [`${p}_${c}_source`, ...P4.flatMap((d) => [`${p}_${c}_destination_${d}`, `${p}_${c}_sens_${d}`])] })), wide: true }, { group: `Partial ${n} EQ` });
    const env = (k, levels, start, extra) => ({ times: P4.map((i) => `${p}_${k}_env_time_${i}`), levels, start, sustain: 2, ...extra });
    const lv = (k, list) => list.map((i) => `${p}_${k}_env_level_${i}`);
    groupInfo[`Partial ${n} envelope`] = { envelope: (ps) => {
      const s = ps[0]?.section;
      if (s === 'pitch') return env('pitch', lv('pitch', P4), `${p}_pitch_env_level_0`, { bipolar: true });
      if (s === 'filter') return env('tvf', lv('tvf', P4), `${p}_tvf_env_level_0`);
      return s === 'amp' ? env('tva', [...lv('tva', [1, 2, 3]), 0], 0) : false;
    } };
    for (const l of [1, 2]) groupInfo[`Partial ${n} LFO ${l} steps`] = { note: `The wave of LFO ${l} drawn by hand, used when its waveform is STEP. A step pushes up (+) or down (-); what moves (pitch, filter, level, pan) and how far is set by the LFO's depths. Curve is the shape of each step, 0 to 36 as in Roland's list.`, steps: { lanes: { '': 'Step level' } } };
    groupInfo[`Partial ${n} EQ`] = { eq: { range: 24, bands: [{ type: 'lowshelf', freq: `${p}_low_frequency`, gain: `${p}_low_gain` }, { type: 'peak', freq: `${p}_mid_frequency`, gain: `${p}_mid_gain`, q: `${p}_mid_q` }, { type: 'highshelf', freq: `${p}_high_frequency`, gain: `${p}_high_gain` }] } };
  }
  layout.push(...LAST);
  const seen = new Set(layout.map((l) => l.group));
  const rest = [...new Set(T.params.map((p) => p.group))].filter((x) => !seen.has(x)); // Tone, Pitch, Bend, Structure, MFX ...
  const mfxRows = P4.map((i) => ({ label: `Control ${i}`, keys: [`mfx_src${i}`, `mfx_dst${i}`, `mfx_sens${i}`] }));
  layout.unshift(...rest.map((group) => (group === 'MFX' ? { group, wide: true } : group === 'MFX control' ? { group, rows: mfxRows } : { group })));
  groupInfo.Structure = { note: 'How partials 1 + 2 and 3 + 4 work together: sync, ring modulation or cross modulation. Only the selected structure\'s levels are shown.' };
  groupInfo['MFX control'] = { note: 'Controllers that move settings of the selected MFX type.' };

  // ---------------------------------------------------------------- what both objects share
  function common(L, { base, isBase, needs = 'sysex', what = 'the unit' }) {
    const read = (api, a) => Z.read(api.g.client, api.ctx.deviceId, L, a);
    return {
      size: L.size, init: L.init, params: L.params, needs, cols: 3,
      name: nameOf, setName: (d, s) => setName(d, s),
      nameField: {
        length: NAME_LENGTH, help: 'Printable ASCII', get: nameOf, set: (d, s) => setName(d, s),
        send: (d, ctx) => [Z.nameMessage(ctx.deviceId, base(ctx), d)],
      },
      fetch: (api) => read(api, base(api.ctx)),
      receive: (raw, data, ctx) => { const d = Uint8Array.from(data); return Z.place(L, base(ctx), raw, d) ? d : null; },
      sendParam: (p, v, data, ctx) => Z.change(ctx.deviceId, L, base(ctx), p, data),
      sendAll: { label: `Send to ${what}`, build: (data, ctx) => Z.write(ctx.deviceId, L, base(ctx), data) },
      toSyx: (data, ctx) => Z.write(ctx?.deviceId ?? 0x10, L, base(ctx), data),
      // a file with a part of a tone or kit missing is not loaded: the rest would be made up
      fromSyx: (msgs) => { const r = Z.fromSyx(L, msgs, isBase); return r?.complete ? r.data : null; },
    };
  }

  const tone = (o) => ({
    ...common(T, o), sections: SECTIONS, layout, groupInfo,
    category: (d) => TR.toneCategory(d), setCategory: (d, id) => TR.setToneCategory(d, id),
    toCommon: (d) => TR.toneToCommon(d), fromCommon: (c, base) => TR.toneFromCommon(c, base),
  });

  const NOTES = Array.from({ length: KIT_KEYS }, (_, i) => KIT_FIRST + i);
  const instOn = (d, n) => readParam(d, Z.kit.byKey.get(`k${n}_inst`)) % 65536 > 0;
  /** The keys of a kit that have an instrument: [{ note, label }]. */
  const kitNotes = (d) => NOTES.filter((n) => instOn(d, n)).map((n) => ({ note: n, label: instName(readParam(d, Z.kit.byKey.get(`k${n}_inst`))) }));
  const kit = (o) => ({
    ...common(Z.kit, o), sections: KIT_SECTIONS,
    kit: {
      label: 'Drum kit', section: 'keys', columns: KIT_COLUMNS,
      maps: (d) => [{ key: 'kit', label: 'Kit', kit: { label: nameOf(d), notes: kitNotes(d) } }],
      param: (map, col, note) => Z.kit.byKey.get(`k${note}_${col}`),
      ...(o.channel ? { channel: (map, g) => o.channel(g) } : {}),
    },
    toCommon: (d) => TR.kitToCommon(d), fromCommon: (c, base) => TR.kitFromCommon(c, base),
  });

  /** fetch, fetchName and store of a slot list. address(bank, i) -> the slot's base. */
  const slot = (kind, address) => ({
    name: nameOf,
    fetch: (api, bank, i) => Z.read(api.g.client, api.ctx.deviceId, Z[kind], address(bank, i)),
    fetchName: async (api, bank, i) => nameOf(Uint8Array.from(await readBlock(api.g.client, Z.model, api.ctx.deviceId, intToAddr(address(bank, i)), NAME_LENGTH))),
    store: (bank, i, ctx, data) => Z.write(ctx.deviceId, Z[kind], address(bank, i), data),
  });
  return { tone, kit, slot, kitNotes };
}
