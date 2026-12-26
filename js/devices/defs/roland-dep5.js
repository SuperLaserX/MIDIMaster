// Roland DEP-5 (digital effects processor, 1986): the editor from its v1.6 program (docs/devices/roland-dep5.md). MIDI IN and
// THRU only: the unit sends nothing, so the editor shows what it sent last. Every text is what the unit's display shows for the
// value (roland-dep5-fw.js, from the program run in an emulator); the messages are those its receiver takes (roland-dep5-common.js):
//   APR 35h   the whole setting becomes the current one
//   PGR 34h   01 recall memory 1-99, 02 write the current setting into memory 1-99
//   BLD 37h   the memory of each program change; control change 7Ch / 7Dh: OMNI OFF / ON, for program changes only
// Many values from 0 to 255 share one text on the display (they also sound the same, but for the rate of the chorus): a list
// holds each text once, and a setting keeps the exact value it came with.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { TEXTS, TIME_LIMITS, PRESETS } from './roland-dep5-fw.js';
import { findBytes, firmwarePresets, unpackDiffs, withFirmware } from './firmware-presets.js';
import * as M from './roland-dep5-common.js';

export { TEXTS, TIME_LIMITS };
const { O, SIZE, MEMORIES } = M;
const FAMILY = 'roland-dep5', UNIT = 'DEP-5';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// ------------------------------------------------------------------ the texts of the display
const LAST = { sel: 21, out: 2, q: 90, freq: 127 };
/** Where value v lies in a list: the first value of its text. */
const rowOf = (list, v) => { const t = TEXTS[list]; let i = 0; while (i + 1 < t.length && t[i + 1][0] <= v) i++; return i; };
const PLUS = new Set(['eq']);
const dress = (list, t) => (PLUS.has(list) && Number(t) > 0 ? `+${t}` : list === 'delay' ? (t.includes('.') ? `${t} s` : `${t} ms`) : t);
/** The display's text for value v of a list (+ before a boost, ms or s after a delay time). */
export const text = (list, v) => dress(list, TEXTS[list][rowOf(list, v)][1]);
/** The number the display shows: seconds, ms, dB ... (a delay always in ms). */
export const shown = (list, v) => { const t = TEXTS[list][rowOf(list, v)][1]; return Number(t) * (list === 'delay' && t.includes('.') ? 1000 : 1); };
/** The value nearest to the number x, within lo-hi. */
export function nearest(list, x, lo = 0, hi = LAST[list] ?? 255) {
  let best = lo;
  for (const [v] of [[lo], ...TEXTS[list].filter(([v0]) => v0 > lo && v0 <= hi)]) if (Math.abs(shown(list, v) - x) < Math.abs(shown(list, best) - x)) best = v;
  return best;
}
/** One option for each text between lo and hi; the text of value v stands for v itself. */
function options(list, v, lo = 0, hi = LAST[list] ?? 255) {
  const t = TEXTS[list], out = [];
  t.forEach(([first, s], i) => {
    const last = i + 1 < t.length ? t[i + 1][0] - 1 : LAST[list] ?? 255;
    if (last < lo || first > hi) return;
    out.push([v >= first && v <= last ? v : Math.max(lo, first), dress(list, s)]);
  });
  return out;
}

// ------------------------------------------------------------------ the algorithms
// number: [name, chorus (2 with feedback, 1 modulation only), 'r' reverb | 'n' non-linear | 'd' delay]
export const ALGORITHMS = [
  ['Chorus', 2, ''], ['Reverb', 0, 'r'], ['Reverb with modulation', 1, 'r'], ['Chorus on reverb', 2, 'r'], ['Reverb and chorus in parallel', 2, 'r'],
  ['Reverb and chorus in series and parallel', 2, 'r'], ['Non-linear reverb', 0, 'n'], ['Non-linear reverb with modulation', 1, 'n'],
  ['Non-linear reverb and chorus in series and parallel', 2, 'n'], ['Chorus and delay in parallel', 2, 'd'], ['Non-linear reverb of low density with modulation', 1, 'n'],
];
export const algorithm = (d) => rowOf('alg', d[O.alg]) + 1;
const partOf = (d) => ALGORITHMS[algorithm(d) - 1][2];
const chorusOf = (d) => ALGORITHMS[algorithm(d) - 1][1];
const algValue = (n) => TEXTS.alg[n - 1][0];
const timeList = { r: 'time', n: 'gateTime', d: 'fb' }, dampList = { r: 'damp', n: 'gate', d: 'damp' };
/** What the unit makes of a setting that arrives (its routine at 1AF4h). */
export function settle(data) {
  const d = Uint8Array.from(data), part = partOf(d);
  d[O.sel] = Math.min(d[O.sel], part === 'r' ? 21 : part ? 2 : 0);
  d[O.level] = Math.min(d[O.level], 99); d[O.q] = clamp(d[O.q], 2, 90); d[O.freq] = Math.min(d[O.freq], 127);
  if (part === 'r') d[O.time] = clamp(d[O.time], ...TIME_LIMITS[d[O.sel]]);
  return d;
}
const settled = (d) => { d.set(settle(d)); };

// ------------------------------------------------------------------ the setting
const OUT_N = ['1 Usual', '2 Panning from B to A', '3 Panning from A to B'], OUT_D = ['1 Usual', '2 Inverted phase', '3 Panning'];
const part = (key, label, group, off, on, list, x = {}) => ({
  key, label, group, offset: O[off], options: options(list, 0), control: 'list',
  dynamic: (d) => ({ hidden: !on(d), ...(x.limits ? { options: options(list, d[O[off]], ...x.limits(d)) } : { options: options(list, d[O[off]]) }) }), help: x.help,
});
const is = (p) => (d) => partOf(d) === p;
const params = [
  { key: 'alg', label: 'Algorithm', group: 'Algorithm', offset: O.alg, control: 'list', options: ALGORITHMS.map(([n], i) => [algValue(i + 1), `${i + 1} ${n}`]), after: settled,
    dynamic: (d) => ({ options: ALGORITHMS.map(([n], i) => [i + 1 === algorithm(d) ? d[O.alg] : algValue(i + 1), `${i + 1} ${n}`]) }), help: 'Knob 4: the effects and how they connect. The sound stops for a moment.' },
  { key: 'level', label: 'Output level', group: 'Algorithm', offset: O.level, min: 0, max: 99, help: 'OUTPUT LEVEL: the level of the effect sound.' },
  part('fb', 'Feedback (%)', 'Chorus', 'fb', (d) => chorusOf(d) === 2, 'fb', { help: 'Knob 1 with CHORUS selected: more feedback gives a flanger.' }),
  part('rate', 'Rate (Hz)', 'Chorus', 'rate', (d) => chorusOf(d) > 0, 'rate', { help: 'Knob 2 with CHORUS selected: the speed of the modulation.' }),
  part('depth', 'Depth (cent)', 'Chorus', 'depth', (d) => chorusOf(d) > 0, 'depth', { help: 'Knob 3 with CHORUS selected: the depth of the modulation.' }),
  { key: 'sel', label: 'Reverb select', group: 'Reverb', offset: O.sel, control: 'list', options: options('sel', 0), after: settled, dynamic: (d) => ({ hidden: !is('r')(d) }),
    help: 'S special, P plate, H hall and R room with its size in meters. Each reverb has its own range of reverb times.' },
  part('pre', 'Pre delay (ms)', 'Reverb', 'pre', is('r'), 'pre', { help: 'Knob 5: the time from the direct sound to the reverb.' }),
  part('time', 'Reverb time (s)', 'Reverb', 'time', is('r'), 'time', { limits: (d) => TIME_LIMITS[Math.min(d[O.sel], 21)], help: 'Knob 6: the range depends on the reverb.' }),
  part('damp', 'HF damp', 'Reverb', 'damp', is('r'), 'damp', { help: 'Knob 7: the reverb time of high sounds, as a part of the reverb time.' }),
  { key: 'nOut', label: 'Output', group: 'Non-linear reverb', offset: O.sel, control: 'list', options: OUT_N.map((t, i) => [i, t]), dynamic: (d) => ({ hidden: !is('n')(d) }), help: 'The number that the display shows, and what it does.' },
  part('nPre', 'Pre delay (ms)', 'Non-linear reverb', 'pre', is('n'), 'pre', { help: 'Knob 5: the time from the direct sound to the reverb.' }),
  part('nTime', 'Reverb time (s)', 'Non-linear reverb', 'time', is('n'), 'gateTime', { help: 'Knob 6: below 0, the sound grows until the gate closes.' }),
  part('nGate', 'Gate time (ms)', 'Non-linear reverb', 'damp', is('n'), 'gate', { help: 'Knob 7: the time until the reverb stops.' }),
  { key: 'dOut', label: 'Output', group: 'Delay', offset: O.sel, control: 'list', options: OUT_D.map((t, i) => [i, t]), dynamic: (d) => ({ hidden: !is('d')(d) }), help: 'The number that the display shows, and what it does.' },
  part('dTime', 'Delay time', 'Delay', 'pre', is('d'), 'delay', { help: 'Knob 5: up to 2 seconds.' }),
  part('dFb', 'Feedback (%)', 'Delay', 'time', is('d'), 'fb', { help: 'Knob 6: the unit plays 100 as 99.8.' }),
  part('dDamp', 'HF damp', 'Delay', 'damp', is('d'), 'damp', { help: 'Knob 7: how fast high sounds go away in the repeats.' }),
  ...[['low', 'Low (dB)', 'Knob 1 with EQ selected: a shelf at 100 Hz.'], ['mid', 'Middle (dB)', 'Knob 2 with EQ selected.'], ['high', 'High (dB)', 'Knob 3 with EQ selected: a shelf at 10 kHz.']]
    .map(([k, label, help]) => part(k, label, 'Equalizer', k, () => true, 'eq', { help })),
  { key: 'q', label: 'Middle Q', group: 'Equalizer', offset: O.q, options: options('q', 0), control: 'list', help: 'PARAMETRIC EQ: a high Q makes a narrow band.' },
  { key: 'freq', label: 'Middle frequency (kHz)', group: 'Equalizer', offset: O.freq, options: options('freq', 0), control: 'list', help: 'PARAMETRIC EQ.' },
];

/** A name for a setting (the DEP-5 has no names): its main values as the display shows them. */
export function nameOf(d) {
  const n = algorithm(d), p = partOf(d), chorus = `${text('rate', d[O.rate])}Hz`;
  const main = p === 'r' ? `${text('sel', Math.min(21, d[O.sel]))} ${text('time', d[O.time])}s` : p === 'n' ? `${n === 11 ? 'LOW ' : ''}NON LIN ${text('gate', d[O.damp])}ms` : p === 'd' ? `DELAY ${text('delay', d[O.pre]).replace(' ', '')}` : `CHORUS ${chorus}`;
  return main + (p && chorusOf(d) ? (chorusOf(d) === 2 ? ' +CHO' : ' +MOD') : '');
}

// The unit has no MIDI OUT: its 29 settings are here for "Preset…", from the user's own firmware when it was opened. In the ROM
// they lie at a fixed distance from the tables of the reverb times.
const COUNT = 29, FROM_TIMES = 0x49bc - 0x27f4;
export const firmware = firmwarePresets({
  id: FAMILY, unit: UNIT, what: 'preset settings', file: 'its two program EPROMs (16 KB each), or both in one file', size: SIZE * COUNT, shipped: () => unpackDiffs(PRESETS, COUNT, M.initial()),
  find: (b) => {
    const at = findBytes(b, Uint8Array.from([...TIME_LIMITS.map(([lo]) => lo), ...TIME_LIMITS.map(([, hi]) => hi)]));
    return at < 0 || at + FROM_TIMES + SIZE * COUNT > b.length ? null : b.slice(at + FROM_TIMES, at + FROM_TIMES + SIZE * COUNT);
  },
});
export const preset = (i) => firmware.tables().slice(SIZE * i, SIZE * (i + 1));

// ------------------------------------------------------------------ the translator
const u = (x, max) => clamp(x / max, 0, 1);
const KIND = { S: 'SPECIAL', P: 'PLATE', H: 'HALL', R: 'ROOM' };
function toCommon(d0) {
  const d = settle(d0.slice(0, SIZE)), p = partOf(d), effects = {}, damping = shown('damp', d[O.damp]);
  if (p === 'r') {
    const s = text('sel', d[O.sel]), seconds = shown('time', d[O.time]), pre = shown('pre', d[O.pre]);
    effects.reverb = { type: `${KIND[s[0]]} ${s.slice(1)}`, seconds, time: u(seconds, 25), preDelayMs: pre, preDelay: u(pre, 160), damping, level: u(d[O.level], 99) };
  } else if (p === 'n') {
    const seconds = shown('gateTime', d[O.time]), pre = shown('pre', d[O.pre]);
    effects.reverb = { type: seconds < 0 ? 'NON LINEAR (INVERSE)' : 'NON LINEAR', seconds, time: u(Math.abs(seconds), 25), gateMs: shown('gate', d[O.damp]), preDelayMs: pre, preDelay: u(pre, 160), level: u(d[O.level], 99) };
  } else if (p === 'd') {
    const ms = shown('delay', d[O.pre]);
    effects.delay = { type: d[O.sel] === 2 ? 'PANNING DELAY' : 'DELAY', ms, time: u(ms, 2000), feedback: u(shown('fb', d[O.time]), 100), damping, level: u(d[O.level], 99) };
  }
  if (chorusOf(d)) {
    const fb = chorusOf(d) === 2 ? shown('fb', d[O.fb]) : 0;
    effects.chorus = { type: fb >= 50 ? 'FLANGER' : 'CHORUS', hz: shown('rate', d[O.rate]), rate: u(shown('rate', d[O.rate]), 10), depth: u(shown('depth', d[O.depth]), 50), feedback: u(fb, 100), level: u(d[O.level], 99) };
  }
  effects.eq = { type: 'DEP-5 3-band EQ', bands: [{ name: 'LOW', kind: 'lowshelf', hz: 100, gain: shown('eq', d[O.low]) },
    { name: 'MID', kind: 'peak', hz: shown('freq', d[O.freq]) * 1000, gain: shown('eq', d[O.mid]), q: d[O.q] / 10 }, { name: 'HI', kind: 'highshelf', hz: 10000, gain: shown('eq', d[O.high]) }] };
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: UNIT, algorithm: algorithm(d), data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Setting (exact)'); return { data: settle(x.data.map((y) => y & 255)), report: tidy(r) }; }
  const d = Uint8Array.from(base?.length === SIZE ? base : M.initial()), fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0;
  const rv = on(fx.reverb) ? fx.reverb : null, dl = on(fx.delay) ? fx.delay : null, ch = on(fx.chorus) ? fx.chorus : null;
  const gated = /non ?lin|gate|inverse|reverse/i.test(String(rv?.type || '')), num = Number.isFinite;
  if (!rv && !dl && !ch) r.dropped.push('No reverb, delay or chorus in the source: the setting keeps its effect');
  else d[O.alg] = algValue(rv ? (gated ? (ch ? 9 : 7) : ch ? 5 : 2) : dl ? 10 : 1);
  if (rv) {
    const s = num(rv.seconds) ? rv.seconds : num(rv.time) ? rv.time * 25 : null, pre = num(rv.preDelayMs) ? rv.preDelayMs : num(rv.preDelay) ? rv.preDelay * 160 : null, t = String(rv.type || '');
    if (pre !== null) d[O.pre] = nearest('pre', pre);
    if (gated) {
      d[O.sel] = 0;
      if (s !== null) d[O.time] = nearest('gateTime', /inverse|reverse/i.test(t) ? -Math.max(0.1, Math.abs(s)) : s);
      if (num(rv.gateMs)) d[O.damp] = nearest('gate', rv.gateMs);
      r.approximated.push('Reverb as a non-linear reverb: reverb time, gate time, pre delay');
    } else {
      const kind = /plate/i.test(t) ? 'P' : /room|chamber/i.test(t) ? 'R' : 'H', size = Number(/(\d+(\.\d+)?)/.exec(t)?.[1]) || (kind === 'P' ? 1 : kind === 'R' ? 14 : 36);
      const list = TEXTS.sel.filter(([, y]) => y[0] === kind), of = ([, y]) => Math.abs(Math.log(Number(y.slice(1)) / size));
      d[O.sel] = list.reduce((a, y) => (of(y) < of(a) ? y : a))[0];
      if (s !== null) d[O.time] = nearest('time', s, ...TIME_LIMITS[d[O.sel]]);
      if (num(rv.damping)) d[O.damp] = nearest('damp', rv.damping);
      r.approximated.push(`Reverb as ${text('sel', d[O.sel])}: reverb time, pre delay, HF damp`);
    }
    if (dl) r.dropped.push('Delay (the DEP-5 plays a reverb or a delay)');
  } else if (dl) {
    d[O.sel] = /pan|ping/i.test(String(dl.type || '')) ? 2 : 0;
    const ms = num(dl.ms) ? dl.ms : num(dl.time) ? dl.time * 2000 : null;
    if (ms !== null) d[O.pre] = nearest('delay', ms);
    if (num(dl.feedback)) d[O.time] = nearest('fb', dl.feedback * 100);
    if (num(dl.damping)) d[O.damp] = nearest('damp', dl.damping);
    if (!ch) { d[O.depth] = 0; d[O.fb] = 0; }
    r.approximated.push('Delay: time, feedback, HF damp');
  }
  if (ch) {
    const hz = num(ch.hz) ? ch.hz : num(ch.rate) ? ch.rate * 10 : null;
    if (hz !== null) d[O.rate] = nearest('rate', hz);
    if (num(ch.depth)) d[O.depth] = nearest('depth', ch.depth * 50);
    if (num(ch.feedback)) d[O.fb] = nearest('fb', Math.abs(ch.feedback) * 100);
    r.approximated.push('Chorus: rate, depth, feedback');
  }
  const level = (rv || dl || ch)?.level;
  if (num(level)) d[O.level] = Math.round(clamp(level, 0, 1) * 99);
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.hz) && b.hz > 0 && num(b?.gain));
  if (bands.length) {
    for (const [k, hz, names] of [['low', 100, /^low/i], ['mid', 1000, /^mid/i], ['high', 10000, /^hi/i]]) {
      const away = (b) => Math.abs(Math.log(b.hz / hz)), b = bands.find((y) => names.test(String(y.name || ''))) || bands.reduce((a, y) => (away(y) < away(a) ? y : a));
      d[O[k]] = nearest('eq', b.gain);
      if (k === 'mid') { d[O.freq] = nearest('freq', b.hz / 1000); if (num(b.q)) d[O.q] = clamp(Math.round(b.q * 10), 2, 90); }
    }
    r.approximated.push('EQ: each band from the band of its name, or the nearest one');
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'chorus', 'eq'].includes(k)) r.dropped.push(`Effect ${k}`);
  return { data: settle(d), report: tidy(r) };
}

// ------------------------------------------------------------------ the settings (program changes, OMNI)
const SYS = 129; // 0-127: the memory (0-98) of each program change; 128: OMNI
export const initSystem = () => Uint8Array.from([...upTo(128).map((p) => p % MEMORIES), 1]); // as the unit is with new memory
const systemParams = [
  { key: 'omni', label: 'OMNI', group: 'MIDI', offset: 128, control: 'switch', options: [[0, 'Off'], [1, 'On']], help: 'On: the unit takes program changes on each channel. Settings always need its own channel.' },
  ...upTo(128).map((p) => ({ key: `pc${p}`, label: `Program ${p + 1}`, group: `Programs ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, offset: p, ...programList({ object: 'effect', count: MEMORIES, label: (m) => String(m + 1) }), help: `The memory that program change ${p + 1} recalls.` })),
];

// Tables that the user saved in the app (the unit cannot send its own): name -> 128 memories and OMNI, in this browser.
const TABLES = 'midimaster.roland-dep5.tables';
const isTable = (a) => Array.isArray(a) && a.length === SYS && a.every((v, i) => Number.isInteger(v) && v >= 0 && v < (i < 128 ? MEMORIES : 2));
export function savedTables() {
  try { return Object.fromEntries(Object.entries(JSON.parse(globalThis.localStorage?.getItem(TABLES) ?? '{}') || {}).filter(([, a]) => isTable(a))); } catch { return {}; }
}
const writeTables = (t) => { try { globalThis.localStorage.setItem(TABLES, JSON.stringify(t)); return true; } catch { return false; } };
async function saveTable(api) {
  const all = savedTables(), pick = await api.form('Save table', [{ key: 'name', label: 'Name', type: 'text', value: Object.keys(all)[0] || 'My DEP-5' }], 'Save', 'The app keeps the table on this computer. A table with the same name is replaced.');
  const name = String(pick?.name ?? '').trim().slice(0, 40);
  if (!name) return;
  if (!writeTables({ ...all, [name]: Array.from(api.data).slice(0, SYS) })) throw new Error('This browser cannot keep the table. Use File, Export .syx.');
}
async function openTable(api) {
  const all = savedTables(), names = Object.keys(all);
  if (!names.length) throw new Error('There is no saved table. Set the programs as on the unit, then select Save table.');
  const pick = await api.form('Open table', [{ key: 'n', label: 'Table', type: 'select', value: '0', options: names.map((n, i) => ({ value: String(i), label: n })) }], 'Open', 'The table opens on this page. Send puts it in the unit.');
  if (pick) api.setData(Uint8Array.from(all[names[Number(pick.n)]]));
}

// ------------------------------------------------------------------ demo mode: the unit as its program acts (no replies)
export function simulate(o = {}) {
  const st = { channel: o.channel ?? 0, omni: 1, current: M.initial(), memories: upTo(MEMORIES).map((i) => {
    const d = M.initial(); // memory i of the demo unit: made up
    d[O.alg] = algValue(1 + (i % 11)); d[O.sel] = (i * 5) % 22; d[O.time] = 60 + (i * 7) % 60; d[O.pre] = 40 + (i * 11) % 90; d[O.damp] = 50 + (i * 13) % 90;
    return settle(d);
  }), map: initSystem().slice(0, 128) };
  return { state: st, handle(b) {
    const s = b[0], m = s === 0xf0 ? M.parse(b) : null;
    if (m && m.ch === st.channel) {
      if (m.kind === 'bld') st.map = Uint8Array.from(m.map);
      else if (m.kind === 'apr') st.current = settle(m.data);
      else if (m.op === 2) st.memories[m.memory] = Uint8Array.from(st.current);
      else st.current = settle(st.memories[m.memory]);
    } else if ((s & 0xf0) === 0xb0 && (s & 15) === st.channel && !b[2] && (b[1] === 0x7c || b[1] === 0x7d)) st.omni = b[1] - 0x7c;
    else if ((s & 0xf0) === 0xc0 && (st.omni || (s & 15) === st.channel)) st.current = settle(st.memories[st.map[b[1] & 0x7f]]);
    return []; // no MIDI OUT
  } };
}

// ------------------------------------------------------------------ messages by name, files
function describe(raw) {
  if (!raw?.length) return null;
  if ((raw[0] & 0xf0) === 0xb0 && (raw[1] === 0x7c || raw[1] === 0x7d) && raw[2] === 0) return `${UNIT} OMNI ${raw[1] === 0x7d ? 'ON' : 'OFF'}`;
  const m = M.parse(raw);
  if (!m) return null;
  if (m.kind === 'pgr') return m.op === 1 ? `${UNIT} recall memory ${m.memory + 1}` : `${UNIT} write the current setting into memory ${m.memory + 1}`;
  return m.kind === 'bld' ? `${UNIT} memory of each program change` : `${UNIT} setting: ${nameOf(settle(m.data))}`;
}
/** The setting the last APR leaves in the unit (null without one). */
export const fromMessages = (msgs) => { let d = null; for (const raw of msgs) { const m = M.parse(raw); if (m?.kind === 'apr') d = settle(m.data); } return d; };
const mapFrom = (msgs) => { let d = null; for (const raw of msgs) { const m = M.parse(raw); if (m?.kind === 'bld') { d = d || initSystem(); d.set(m.map); } } return d; };
function libraryItems(msgs) {
  const items = [];
  let last = null;
  const flush = (label, more = []) => {
    if (last) { const d = settle(last.data); items.push({ key: String(items.length), label, name: nameOf(d), object: 'effect', data: d, msgs: [last.raw, ...more] }); }
    last = null;
  };
  for (const raw of msgs) {
    const m = M.parse(raw);
    if (m?.kind === 'apr') { flush('Current setting'); last = { raw, data: m.data }; }
    else if (m?.kind === 'pgr' && m.op === 2) flush(`Memory ${m.memory + 1}`, [raw]);
    else if (m?.kind === 'bld') items.push({ key: String(items.length), label: 'Program changes', name: '', object: 'system', data: mapFrom([raw]), msgs: [raw] });
  }
  flush('Current setting');
  return items;
}

const CAN = ['sysex', 'cc', 'pc'];
const link = ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN, note: 'The DEP-5 has MIDI IN and MIDI THRU only. The editor sends, and nothing comes back.' });

const effect = {
  key: 'effect', page: 'Effect', icon: '◆', label: 'Setting', size: SIZE, cols: 3,
  init: M.initial, params,
  layout: ['Algorithm', 'Chorus', 'Reverb', 'Non-linear reverb', 'Delay', 'Equalizer'].map((group) => ({ group })),
  groupInfo: { Equalizer: { eq: { range: 12, bands: [{ type: 'lowshelf', freq: 100, gain: 'low', label: 'Low' }, { type: 'peak', freq: 'freq', gain: 'mid', q: 'q', label: 'Middle', hz: (_v, _k, text) => 1000 * Number.parseFloat(text) }, { type: 'highshelf', freq: 10000, gain: 'high', label: 'High' }] } } },
  note: 'The DEP-5 cannot send its setting. This page shows what the editor sent last, and sends the whole setting at each change.',
  name: nameOf, category: () => 'none', patchKinds: ['effect'],
  sendParam: (_p, _v, d, ctx) => M.apr(chOf(ctx), d),
  sendAll: { label: 'Send', title: 'Make this the current setting of the unit. Memories do not change.', memory: false, build: (d, ctx) => [M.apr(chOf(ctx), d)] },
  actions: [{
    label: 'Preset…', title: 'Open one of the 29 settings that the unit keeps in its ROM for memories 1-29.',
    run: async (api) => {
      const pick = await api.form('Preset', [{ key: 'n', label: 'Preset', type: 'select', value: '0', options: upTo(COUNT).map((i) => ({ value: String(i), label: `${i + 1} ${nameOf(preset(i))}` })) }], 'Open');
      if (pick) api.setData(preset(Number(pick.n)));
    },
  }],
  slots: {
    label: 'Memories', banks: [[0, 'Memories 1-99']], count: MEMORIES, slotLabel: (_b, i) => String(i + 1),
    note: 'Play recalls a memory. Store sends this setting and writes it there. The names are from the editor: the unit has none and cannot send its memories.',
    writable: () => true, name: nameOf,
    recall: (_b, i, ctx) => [M.recall(chOf(ctx), i)],
    store: (_b, i, ctx, d) => [M.apr(chOf(ctx), d), M.write(chOf(ctx), i)],
    storeQuestion: (_b, i) => `Write this setting into memory ${i + 1} of the DEP-5? The unit replaces what memory ${i + 1} holds. The editor cannot read it first.`,
  },
  toSyx: (d, ctx) => M.apr(chOf(ctx), d),
  fromSyx: fromMessages,
  toCommon, fromCommon,
};
const mapMessage = (d, ctx) => M.bld(chOf(ctx), d.slice(0, 128));
const system = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: SYS, cols: 4, mainlib: false,
  init: initSystem, params: systemParams, namesFrom: ['effect'],
  note: 'The unit cannot send these settings. The page starts with the values of a unit with new memory. OMNI goes out at once. The unit takes the programs only as one table: set them all, then select Send. To keep your own table, press the MIDI button of the unit two times, read each program from the display and set it here. Then select Save table.',
  sendParam: (p, x, _d, ctx) => (p.key === 'omni' ? M.omni(chOf(ctx), x) : null),
  sendAll: { label: 'Send', title: 'Send the memories of all program changes, and OMNI.', memory: true, question: () => 'Replace the memory of all 128 program changes in the DEP-5? The editor cannot read them first. Use a saved table, or one that you copied from the display.', build: (d, ctx) => [mapMessage(d, ctx), M.omni(chOf(ctx), d[128])] },
  actions: [
    { label: 'Open table…', title: 'Open a table that you saved in the app.', run: openTable },
    { label: 'Save table…', title: 'Keep these programs and OMNI in the app, under a name.', run: saveTable },
  ],
  toSyx: mapMessage, fromSyx: mapFrom,
};

const def = {
  coverage: 'Edits each value of the current setting, recalls and writes the 99 memories, opens the 29 presets, and sets the program changes and OMNI. The DEP-5 has no MIDI OUT: the editor cannot read it. Checked with its own program v1.6 in an emulator, not on hardware.',
  deviceId: false, identity: false, // it answers nothing
  keyboard: false, // an effects unit: it takes no notes
  unitSetup: [
    { name: 'MIDI channel', value: 'The channel of the editor (1 when new)', where: 'Press the MIDI button. Set the channel with the REVERB SELECTOR button.', need: 'all settings and memories.', required: true },
  ],
  link, linkNeeds: { reply: 'a MIDI OUT, which the DEP-5 does not have' },
  isOwn: (raw) => !!M.parse(raw),
  recognise: (raw) => { const k = M.parse(raw)?.kind; return k === 'apr' || k === 'bld'; },
  describe, libraryItems, simulate,
  objects: [effect, system],
  midiNotes: [
    'SysEx F0 41 <op> <channel - 1> 52 ... F7. The unit takes it on its own MIDI channel only, also with OMNI on. It has no MIDI OUT.',
    'APR (35h) 20 01: reverb select or output, output level, middle Q, middle frequency. Then two half bytes each, low half first: EQ low, middle, high; chorus feedback, rate, depth; algorithm; pre delay or delay time; reverb time or feedback; HF damp or gate time.',
    'PGR (34h) 20 00 00 <memory 0-98> <01 recall, 02 write the current setting>. BLD (37h) 30 01 00 00 <the memory of each of the 128 programs>; the unit takes a value above 98 as memory 1.',
    'Control change 7Ch or 7Dh with value 0 on the channel of the unit: OMNI OFF or ON, for program changes only.',
  ],
};
export default withFirmware(def, firmware, ['effect']);
export const _test = { effect, system, params, systemParams, link, describe, libraryItems };
