// The Program page of the Alesis Ion, the Alesis Micron and the Akai Miniak from the table in alesis-ion-params.js: controls,
// cards, envelope graphs, start sound and the changes a unit is sent.
import * as P from './alesis-ion-params.js';
import * as D from './alesis-ion-data.js';
import { putName, put as putWord } from './alesis-ion-common.js';

const SECTIONS = [['voice', 'Voice'], ['osc', 'Oscillators'], ['mix', 'Mixer'], ['filt', 'Filters'], ['out', 'Output'], ['env', 'Envelopes'], ['lfo', 'LFOs, S&H'], ['mod', 'Modulation'], ['track', 'Tracking'], ['fx', 'Effects'], ['arp', 'Arpeggiator']];
const PITCH = 1000; // a semitone in the steps of Fine

/**
 * unit: 'ion', 'micron' or 'miniak'. change(list, ctx, d) makes the messages of a change: list holds [number, value], or null
 * where the unit has no number for it.
 */
export function programModel(unit, change) {
  const ion = unit === 'ion', rows = P.rowsFor(unit), rowOf = new Map(rows.map((r) => [r.key, r]));
  const listOf = (r, d) => (r.view ? { ...r, ...r.view(d) } : r);
  /** The value as the unit takes it by number. */
  const wire = (r, v, d) => { const x = listOf(r, d); return ion || r.plain || !x.options ? v : P.placeOf(x.options, v) ?? 0; };
  /** The number and value of a setting: null when the unit has none, [] when it takes the change only with the whole program. */
  function edit(r, d) {
    if (r.field !== undefined && !ion) { const rank = model.slots.indexOf(r.slot); return rank < 0 ? [] : [[P.slotNumber(rank, r.field), wire(r, r.get(d), d)]]; }
    if (r.nrpn === 'mode') return [d[0x4b] ? edit(rowOf.get('f2.off'), d)[0] : edit(rowOf.get('f2.freq'), d)[0]];
    return r.nrpn === null ? null : [[r.nrpn, wire(r, r.get(d), d)]];
  }
  const more = {}; // rows that move others along: key -> the keys sent with it
  if (ion) {
    // the Ion keeps Fine on the side of the semitone it has: -10 cents under semitone 3 is 90 cents over semitone 2
    for (const o of ['o1', 'o2', 'o3']) {
      const semi = rowOf.get(`${o}.semi`), fine = rowOf.get(`${o}.fine`), tune = (d, s, f) => { const x = Math.max(-7 * PITCH - 995, Math.min(7 * PITCH + 995, s * PITCH + f)), n = Math.trunc(x / PITCH); semi.own(d, n); fine.own(d, Math.max(-995, Math.min(995, x - n * PITCH))); };
      for (const r of [semi, fine]) { r.own = r.set; more[r.key] = [semi.key, fine.key]; }
      semi.set = (d, v) => { const f = fine.get(d); tune(d, v, v * f < 0 ? 0 : f); };
      fine.set = (d, v) => { const s = semi.get(d); if (s * v < 0) tune(d, s, v); else fine.own(d, v); };
    }
    // the frequency ends at 20 kHz with most filter types: the unit keeps a higher one until the frequency is sent again
    const mode = rowOf.get('f2.mode'), own = mode.set;
    mode.set = (d, v) => { own(d, v); const freq = rowOf.get('f2.freq'); if (!v) freq.set(d, Math.min(freq.get(d), P.topFreq(d[0x4d]))); };
  } else {
    for (const f of ['f1', 'f2']) { const type = rowOf.get(`${f}.type`), freq = rowOf.get(`${f}.freq`), own = type.set; type.set = (d, v) => { own(d, v); freq.set(d, Math.min(freq.get(d), P.topFreq(v))); }; }
    const preset = rowOf.get('t.preset'), points = rowOf.get('t.points'), own = points.set;
    preset.set = (d, v) => { d[P.PRESET_AT] = v; P.applyPreset(d); };
    points.set = (d, v) => { own(d, v); P.applyPreset(d); };
    for (const r of rows) if (r.point !== undefined) { const set = r.set; r.set = (d, v) => { set(d, v); d[P.PRESET_AT] = 0; }; }
  }
  /** What a change is sent as; `keys`: the settings that go with it. */
  function sendRow(r, ctx, d) {
    const list = [];
    for (const k of more[r.key] ?? [r.key]) { const e = edit(rowOf.get(k), d); if (!e) return change(null, ctx, d); list.push(...e); }
    if (r.fx && ion) P.FX1[d[0x117]]?.forEach((_, i) => list.push(...edit(rowOf.get(`fx.${i + 1}`), d))); // values that did not fit the new type
    return change(list, ctx, d);
  }
  const known = (options, v) => (options.some(([x]) => x === v) ? options : [...options, [v, `${v}`]]);
  const params = rows.map((r) => {
    const p = { key: r.key, label: r.label, group: r.group, section: r.section, offset: r.at, get: r.get, set: r.set, send: (_v, ctx, d) => sendRow(r, ctx, d) };
    for (const k of ['options', 'min', 'max', 'format', 'help', 'step', 'relayout']) if (r[k] !== undefined) p[k] = r[k];
    if (r.slot !== undefined) p.label = `${r.label} ${r.slot + 1}`;
    if (r.key === 'v.poly') p.help = 'Monophonic plays one note at a time';
    if (r.hidden || r.view || r.options) {
      p.dynamic = (d) => { const x = listOf(r, d); if (r.hidden?.(d) || x.hidden === true) return { hidden: true }; const { label, min, max, format } = x; return x.options ? { label: r.view ? label : p.label, options: known(x.options, r.get(d)), min: undefined, max: undefined } : { label: r.view ? label : p.label, options: undefined, min, max, format }; };
    }
    return p;
  });
  const groups = [...new Set(rows.map((r) => r.group))];
  const layout = groups.map((group) => {
    if (group === 'Modulation') return { group, wide: true, rows: Array.from({ length: P.SLOTS }, (_, i) => ({ label: `${i + 1}`, keys: ['src', 'dst', 'lvl', 'off'].map((k) => `m${i + 1}.${k}`) })) };
    if (group === 'Points') return { group, wide: true, rows: [['Below the center', 0, 16], ['From the center', 16, 33]].map(([label, a, b]) => ({ label, keys: Array.from({ length: b - a }, (_, i) => `t.${a + i}`) })) };
    return { group };
  });
  const seconds = (text) => { const n = parseFloat(text); return /ms/.test(text) ? n / 1000 : n; };
  const envelope = (ps) => {
    const k = /^(e\d)\./.exec(ps[0]?.key ?? '')?.[1];
    if (!k) return false;
    const time = (key) => rowOf.get(key).format;
    return { keys: { attack: `${k}.a`, decay: `${k}.d`, sustain: `${k}.s`, release: `${k}.r` }, time: (v, key) => (v >= 256 ? 30 : seconds(time(key)(v))), level: (v) => (k === 'e1' ? v / 100 : (v + 100) / 200), ...(k === 'e1' ? {} : { bipolar: true }) };
  };
  const groupInfo = Object.fromEntries(groups.filter((g) => /^Envelope/.test(g)).map((g) => [g, { envelope }]));
  if (!ion) groupInfo.Modulation = { note: 'A slot that was empty plays only after Store.' };
  groupInfo['Tracking generator'] = { note: `It turns its input into the curve of the points, for the modulation source ${ion ? '"tracking generator"' : 'of that name'}.` };

  function init() {
    const d = new Uint8Array(P.PROGRAM_SIZE);
    for (const o of rows) if (o.key !== 'fx.type' && o.key !== 'fz.type') { const first = o.options ? o.options[0]?.[0] : Math.max(o.min ?? 0, 0); if (first !== undefined && o.slot === undefined && o.point === undefined) o.set(d, first); }
    putName(d, 0, 'Init');
    if (ion) { for (const [at, v] of START_ION) d[at] = v; return d; }
    rows.forEach((r) => { if (r.nrpn === null || r.fx || /^f[xz]\./.test(r.key) || r.slot !== undefined || r.point !== undefined) return; const v = D.MICRON_START[r.nrpn], x = listOf(r, d); if (v !== undefined) r.set(d, r.plain ? v : x.options ? x.options[v]?.[0] ?? 0 : Math.max(x.min, v)); });
    rowOf.get('t.preset').set(d, 1); d[0x120] = 12; d[0x11f] = 1; d[0x8b] = 12; d[0x9f] = 0x40; d[0xa0] = 4; d[0xa1] = 0xb0; // the last three: the Ion's arpeggiator, kept by the unit
    putWord(d, P.ID_AT, 0x00012001); putName(d, P.NAME2_AT, 'Init', 16);
    return d;
  }
  const model = {
    slots: [], params, rows, rowOf, layout, groupInfo, init, wire, edit,
    sections: SECTIONS.filter(([k]) => rows.some((r) => r.section === k)).map(([key, label]) => ({ key, label })),
    /** Remembers which modulation slots the unit's program has: it numbers only those. */
    onUnit(d) { model.slots = Array.from({ length: P.SLOTS }, (_, i) => i).filter((i) => d[0xa7 + i] && d[0xb3 + i]); return d; },
    /** Puts what a knob of the unit sent into the program: true when it is a setting of this table. */
    take(d, number, value) {
      if (!ion) {
        const n = number & 255, s = n - 0xb4;
        if (s >= 0 && s < 4 * P.SLOTS) { const slot = model.slots[s >> 2], r = slot === undefined ? null : rowOf.get(`m${slot + 1}.${['src', 'dst', 'lvl', 'off'][s & 3]}`); return r ? put(d, r, value) : false; }
        const r = rows.find((x) => x.nrpn === n);
        return r ? put(d, r, value) : false;
      }
      const r = rows.find((x) => x.nrpn === number);
      if (!r) return false;
      put(d, r, value);
      if (number === 0x100 || number === 0x101) rowOf.get('l1.sync').set(d, number & 1); // choosing one rate also chooses it
      if (number === 0x102 || number === 0x103) rowOf.get('l2.sync').set(d, number & 1);
      if (number === 0x104 || number === 0x105) rowOf.get('sh.sync').set(d, number & 1);
      if (number === 0x701 || number === 0x702) d[0x4b] = number & 1 ? 0 : 1;
      return true;
    },
  };
  function put(d, r, v) {
    const x = listOf(r, d);
    if (x.options) { const o = ion || r.plain ? v : x.options[v]?.[0]; if (o === undefined || !x.options.some(([y]) => y === o)) return false; (r.own ?? r.set)(d, o); return true; }
    if (x.min === undefined) return false;
    (r.own ?? r.set)(d, Math.max(x.min, Math.min(x.max, v)));
    return true;
  }
  return model;
}
/** A new program of the Ion's own (its routine 30098448), with the oscillators at their middle octave; over zeros. */
const START_ION = [[0x0f, 3], [0x10, 0x80], [0x11, 0xb3], [0x12, 1], [0x21, 0x73], [0x22, 0x48], [0x23, 9], [0x24, 0x80], [0x25, 0x73], [0x26, 0x73], [0x27, 0x22], [0x2d, 100], [0x2e, 0], [0x2f, 0], [0x36, 100], [0x4b, 0], [0x4c, 1], [0x4d, 1], [0x3f, 3], [0x40, 255], [0x41, 3], [0x42, 255], [0x48, 100], [0x4a, 100], [0x53, 100], [0x61, 0], [0x62, 50],
  ...[0, 1, 2].flatMap((i) => [[0x69 + i, 0], [0x6c + i, 0], [0x6f + i, 100], [0x72 + 2 * i, 1], [0x73 + 2 * i, 0], [0x78 + 2 * i, 0], [0x79 + 2 * i, 0], [0x81 + i, 3], [0x84 + i, 0]]),
  [0x8d, 0xcd], [0x8f, 0xcd], [0x92, 0x1c], [0x94, 0xcd], [0x96, 3], [0x97, 0x44], [0x98, 0], [0x99, 0], [0x9a, 0], [0x9b, 0], [0x95, 0], [0x9d, 0x61], [0x9e, 2], [0x9f, 0x40], [0xa0, 4], [0xa1, 0xb0], [0xef, 0], [0xf0, 1],
  ...Array.from({ length: 33 }, (_, i) => [P.POINTS_AT + i, D.TRACK_PRESETS[1][0][i] & 255]), [0x117, 0], [0x118, 0]];
