// Casio CT-S500 and CT-S1000V keyboards: one definition for both, from Casio's MIDI Implementation for firmware 1.06 (CT-S500) and 1.02
// (CT-S1000V); docs/devices/casio-ct-s500.md. They answer no request: settings go out one by one, and what is changed on the panel comes in
// as the same messages, which the pages follow.
//   Bn 00 mm, 20 ll, Cn pp      tone; ll + 40: the effect types change with the tone.   Bank 74: a registration (ll bank, pp area)
//   Bn 07 0A 0B 5B 5D 5E 05 41  volume, pan, expression, sends, portamento;   Bn 47-4A, 4C-4E  sound;   RPN 0 1 2  bend range, tuning
//   F0 7F 7F 04 01 / 03 / 04    master volume, tuning, transpose;   04 05 01 01 01 01 01 / 02 pp vv   reverb time, chorus settings
//   F0 44 7E 7F 7F cc ss 00 pp ch data F7   Casio: 04 effect types, 06 the voice synthesis of the CT-S1000V, 07 registration
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), CHANNELS = 16;
const lim = (v, a, b) => Math.max(a, Math.min(b, v)), signed = (v) => (v > 0 ? `+${v}` : String(v)), centre = (v) => signed(v - 64), pan = (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const ONOFF = [[0, 'Off'], [1, 'On']], SAME = 127, asIs = (list) => [[SAME, 'As on the unit'], ...list]; // SAME: never sent

export const REVERB = [[0, 'Room1'], [1, 'Room2'], [2, 'Room3'], [3, 'Hall1'], [4, 'Hall2'], [5, 'Plate1'], [6, 'Delay'], [7, 'Pan Delay'], [8, 'Plate2'], [10, 'Large Room1'], [11, 'Large Room2'], [12, 'Stadium1'], [13, 'Stadium2'], [14, 'Long Delay1'], [15, 'Long Delay2'],
  [16, 'Room4'], [17, 'Room5'], [22, 'Church'], [23, 'Hall3'], [24, 'Hall4'], [25, 'Hall5'], [26, 'Hall6'], [30, 'Cathedral'], [31, 'Stadium3'], [32, 'Off'], [45, 'Tone']];
export const CHORUS = [[0, 'Chorus1'], [1, 'Chorus2'], [2, 'Chorus3'], [3, 'Chorus4'], [4, 'FB Chorus'], [5, 'Flanger4'], [6, 'Flanger3'], [7, 'Flanger2'], [8, 'Flanger1'], [9, 'Short Delay1'], [10, 'Short Delay2'], [15, 'Deep Chorus'], [16, 'Tone']];
export const DELAY = [[0, 'Short1'], [1, 'Short2'], [2, 'Echo'], [3, 'Tempo Sync Short'], [4, 'Tempo Sync Middle'], [5, 'Tempo Sync Long'], [6, 'Ambience'], [7, 'Middle1'], [8, 'Middle2'], [9, 'Long1'], [10, 'Long2'], [16, 'Middle Pan'], [17, 'Long Pan1'], [18, 'Long Pan2'], [19, 'Long Pan3'], [20, 'Tone']];

// ------------------------------------------------------------------ the channels page: 16 records, then the master settings
const F = { own: 0, msb: 1, lsb: 2, follow: 3, prog: 4, bend: 5, fine: 6, coarse: 8, cc: 9 };
const CCS = [ // [controller, label, card, first value, format, help]
  [7, 'Volume', 'Channel', 100], [11, 'Expression', 'Channel', 127, null, 'Multiplied with the volume'], [10, 'Pan', 'Channel', 64, pan],
  [91, 'Reverb send', 'Channel', 40], [93, 'Chorus send', 'Channel', 0], [94, 'Delay send', 'Channel', 0],
  [74, 'Cutoff', 'Sound', 64, centre], [71, 'Resonance', 'Sound', 64], [73, 'Attack', 'Sound', 64, centre], [72, 'Release', 'Sound', 64, centre],
  [76, 'Vibrato rate', 'Sound', 64, centre], [77, 'Vibrato depth', 'Sound', 64, centre], [78, 'Vibrato delay', 'Sound', 64, centre],
  [65, 'Portamento', 'Playing', 0], [5, 'Portamento time', 'Playing', 0],
];
const REC = F.cc + CCS.length, SYS = CHANNELS * REC, S = { volume: 0, tune: 1, coarse: 3, types: 4, time: 10, rate: 11, depth: 12, toReverb: 13 }, SIZE = SYS + 14;
const at = (i, f = 0) => i * REC + f;

/** The tuning table of the document: 415.5 to 465.9 Hz, sent as a master fine tuning of 16384 steps for 200 cents. */
const TUNE_LOW = 4155, TUNE_HIGH = 4659, tuneValue = (t) => Math.round(8192 + 1200 * Math.log2(t / 4400) * 81.92);
const tuneOf = (v) => { let best = 4400, d = 1e9; for (let t = TUNE_LOW; t <= TUNE_HIGH; t++) { const x = Math.abs(tuneValue(t) - v); if (x < d) { d = x; best = t; } } return best; };
const word = (offset) => ({ size: 2, get: (d) => (d[offset] << 7) | d[offset + 1], set: (d, v) => { d[offset] = v >> 7; d[offset + 1] = v & 127; } });

function channelParams(i) {
  const o = at(i), P = [], add = (what, label, group, f, x = {}) => P.push({ what, key: `${what}${i + 1}`, label, group, section: `ch${i + 1}`, ch: i, offset: o + f, size: 1, min: 0, max: x.options ? Math.max(...x.options.map((q) => q[0])) : 127, ...x });
  /** A number chosen in the table of all channels counts as a tone by number. */
  const own = (f) => ({ set: (d, v) => { d[o + f] = v; d[o + F.own] = 1; } });
  const hidden = { control: 'number', noRandom: true, dynamic: (d) => ({ hidden: !d[o + F.own] }) };
  add('own', 'Tone', 'Tone', F.own, { options: [[0, 'As on the unit'], [1, 'By number']], noRandom: true, relayout: true, help: 'By number: the bank and program numbers of the Tone List in the User\'s Guide' });
  add('msb', 'Bank MSB', 'Tone', F.msb, { ...hidden, ...own(F.msb), help: 'From the Tone List' }); add('prog', 'Program', 'Tone', F.prog, { ...hidden, ...own(F.prog), format: (v) => String(v), help: 'The number as MIDI sends it: 0 to 127' });
  add('lsb', 'Bank LSB', 'Tone', F.lsb, { ...hidden, ...own(F.lsb), max: 1, help: 'From the Tone List' });
  add('follow', 'Effect types', 'Tone', F.follow, { ...hidden, ...own(F.follow), control: undefined, options: [[0, 'Stay as they are'], [1, 'Change with the tone']], help: 'Reverb, chorus and delay types when this tone is chosen' });
  CCS.forEach(([cc, label, group, , format, help], k) => add(`cc${cc}_`, label, group, F.cc + k, { cc, ...(format ? { format } : {}), ...(help ? { help } : {}), ...(cc === 65 ? { options: ONOFF, control: 'switch' } : {}) }));
  add('bend', 'Bend range', 'Playing', F.bend, { max: 24, format: (v) => `${v} semitones` });
  add('coarse', 'Coarse tuning', 'Playing', F.coarse, { min: 0x28, max: 0x58, format: (v) => `${centre(v)} semitones`, help: 'No effect on drums' });
  add('fine', 'Fine tuning', 'Playing', F.fine, { ...word(o + F.fine), max: 16383, control: 'number', format: (v) => `${signed(Math.round((v - 8192) * 1000 / 8192) / 10)} cents` });
  return P;
}
const sys = (what, label, group, off, x = {}) => ({ what, key: `sys_${what}`, label, group, section: 'main', offset: SYS + off, size: 1, min: 0, max: x.options ? Math.max(...x.options.map((q) => q[0])) : 127, ...x });
const BLOCKS = [['Effects of channels 1 to 5', 0], ['Effects of the other channels', 5]], TYPES = [['Reverb', REVERB], ['Chorus', CHORUS], ['Delay', DELAY]];
const PARAMS = [
  sys('volume', 'Master volume', 'Master', S.volume), sys('coarse', 'Transpose', 'Master', S.coarse, { min: 0x28, max: 0x58, format: (v) => `${centre(v)} semitones` }),
  sys('tune', 'Tuning', 'Master', S.tune, { ...word(SYS + S.tune), min: TUNE_LOW, max: TUNE_HIGH, control: 'number', format: (v) => `${(v / 10).toFixed(1)} Hz` }),
  ...BLOCKS.flatMap(([group, ch], b) => TYPES.map(([label, list], k) => sys(`type${b}${k}`, `${label} type`, group, S.types + b * 3 + k, { options: asIs(list), ch, slot: k, noRandom: true }))),
  sys('time', 'Reverb time', 'Effect settings', S.time, { pp: [1, 1] }), sys('rate', 'Chorus rate', 'Effect settings', S.rate, { pp: [2, 1] }), sys('depth', 'Chorus depth', 'Effect settings', S.depth, { pp: [2, 2] }), sys('toReverb', 'Chorus to reverb', 'Effect settings', S.toReverb, { pp: [2, 4] }),
  ...upTo(CHANNELS).flatMap(channelParams),
];

function init() {
  const d = new Uint8Array(SIZE);
  for (const i of upTo(CHANNELS)) { d[at(i, F.bend)] = 2; d[at(i, F.fine)] = 64; d[at(i, F.coarse)] = 64; CCS.forEach((c, k) => { d[at(i, F.cc + k)] = c[3]; }); }
  d[SYS] = 127; d[SYS + S.tune] = 4400 >> 7; d[SYS + S.tune + 1] = 4400 & 127; d[SYS + S.coarse] = 64; d.fill(SAME, SYS + S.types, SYS + S.types + 6); d.fill(64, SYS + S.time, SYS + S.toReverb);
  return d;
}

// ------------------------------------------------------------------ messages
const casio = (cat, sub, param, ...data) => [0xf0, 0x44, 0x7e, 0x7f, 0x7f, cat, sub, 0, param, ...data, 0xf7], live = (...b) => [0xf0, 0x7f, 0x7f, 4, ...b, 0xf7];
const cc = (i, n, v) => [0xb0 | i, n, v], rpn = (i, n, hi, lo) => [cc(i, 100, n), cc(i, 101, 0), cc(i, 6, hi), cc(i, 38, lo), cc(i, 100, 127), cc(i, 101, 127)];
export const recall = (bank, area) => casio(7, 0, 0, bank & 15, area & 3), GM_ON = [0xf0, 0x7e, 0x7f, 9, 1, 0xf7], GM_OFF = [0xf0, 0x7e, 0x7f, 9, 2, 0xf7];
export function paramMsgs(p, d) {
  const i = p.ch, r = (f) => d[at(i, f)];
  if (p.section === 'main') {
    if (p.what === 'volume') return [live(1, 0, d[p.offset])];
    if (p.what === 'coarse') return [live(4, 0, d[p.offset])];
    if (p.what === 'tune') { const v = tuneValue(p.get(d)); return [live(3, v & 127, v >> 7)]; }
    if (p.pp) return [live(5, 1, 1, 1, 1, ...p.pp, d[p.offset])];
    return d[p.offset] === SAME ? [] : [casio(4, p.slot, 0, p.ch, d[p.offset])];
  }
  if (p.cc) return [cc(i, p.cc, p.cc === 65 ? (d[p.offset] ? 127 : 0) : d[p.offset])];
  if (p.what === 'bend') return rpn(i, 0, r(F.bend), 0);
  if (p.what === 'coarse') return rpn(i, 2, r(F.coarse), 0);
  if (p.what === 'fine') return rpn(i, 1, r(F.fine), r(F.fine + 1));
  return r(F.own) ? [cc(i, 0, r(F.msb)), cc(i, 32, r(F.lsb) | (r(F.follow) ? 0x40 : 0)), [0xc0 | i, r(F.prog)]] : [];
}
/** Every setting once; the tones first, as a tone may bring its own effect types. */
const ONCE = PARAMS.filter((p) => !['msb', 'lsb', 'prog', 'follow'].includes(p.what)).sort((a, b) => (b.what === 'own') - (a.what === 'own'));
export const allMsgs = (d) => ONCE.flatMap((p) => paramMsgs(p, d));

/** What a message changes in a page: a new copy, or null. `st` keeps the bank and RPN numbers that came before. */
export const newState = () => ({ bank: upTo(CHANNELS).map(() => [0, 0]), rpn: upTo(CHANNELS).map(() => [127, 127]) });
export function take(raw, was, st) {
  const b = Array.from(raw), i = b[0] & 15, kind = b[0] & 0xf0, d = Uint8Array.from(was), put = (o, ...v) => { d.set(v, o); return d; };
  if (kind === 0xc0) { const [m, l] = st.bank[i]; return m === 0x74 ? null : put(at(i), 1, m, l & 1, l & 0x40 ? 1 : 0, b[1]); }
  if (kind === 0xb0) {
    const [, n, v] = b, r = st.rpn[i], k = CCS.findIndex((c) => c[0] === n);
    if (k >= 0) return put(at(i, F.cc + k), n === 65 ? Number(v > 63) : v);
    if (n === 0) st.bank[i][0] = v; else if (n === 32) st.bank[i][1] = v; else if (n === 101) r[0] = v; else if (n === 100) r[1] = v; else if (n === 98 || n === 99) r.fill(127);
    else if ((n === 6 || n === 38) && !r[0] && r[1] < 3) { if (n === 38 && r[1] !== 1) return null; return put(at(i, [F.bend, F.fine, F.coarse][r[1]]) + (n === 38 ? 1 : 0), r[1] === 0 ? Math.min(v, 24) : r[1] === 2 ? clamp(v, 0x28, 0x58) : v); }
    return null;
  }
  if (b[0] !== 0xf0 || b[2] !== 0x7f && b[2] !== 0x7e) return null;
  if (b[1] === 0x7f && b[3] === 4) {
    if (b[4] === 1) return put(SYS, b[6]);
    if (b[4] === 3) { const t = tuneOf((b[6] << 7) | b[5]); return put(SYS + S.tune, t >> 7, t & 127); }
    if (b[4] === 4) return put(SYS + S.coarse, clamp(b[6], 0x28, 0x58));
    const p = b[4] === 5 && PARAMS.find((q) => q.pp && q.pp[0] === b[9] && q.pp[1] === b[10]); return p ? put(p.offset, b[11]) : null;
  }
  if (b[1] === 0x44 && b[5] === 4 && b[6] < 3 && b.length === 12 && TYPES[b[6]][1].some(([v]) => v === b[10])) return put(SYS + S.types + (b[9] < 5 ? 0 : 3) + b[6], b[10]);
  return null;
}

// ------------------------------------------------------------------ the voice page of the CT-S1000V
const bip = { format: centre }, V = (key, label, group, sub, param, x = {}) => ({ key, label, group, sub, param, size: 1, min: 0, max: x.options ? Math.max(...x.options.map((q) => q[0])) : 127, first: 0, ...x });
export const LYRIC = [
  V('mode', 'Play mode', 'Lyric', 0, 0, { options: [[0, 'Note Mode'], [1, 'Phrase Mode']] }), V('hold', 'Pedal hold', 'Lyric', 0, 1, { options: ONOFF, control: 'switch' }),
  V('fix', 'Hold one syllable', 'Lyric', 0, 2, { options: ONOFF, control: 'switch', relayout: true }), V('syllable', 'Syllable', 'Lyric', 0, 2, { control: 'number', format: (v) => String(v + 1), dynamic: (d) => ({ hidden: !d[2] }) }),
  V('attack', 'Attack', 'Lyric', 1, 0, { max: 30 }), V('balance', 'Attack balancer', 'Lyric', 1, 1, { options: ONOFF, control: 'switch' }), V('speed', 'Speed', 'Lyric', 1, 2, { min: 20, max: 255, first: 120, format: (v) => `${v} BPM` }),
  V('vocalist', 'Vocalist', 'Vocalist', 2, 2, { options: upTo(23).map((n) => [n, `Vocalist ${n + 1}`]), help: 'Chosen by number: the document has no names' }),
  V('gender', 'Gender', 'Vocalist', 2, 0, { max: 50, first: 25, format: (v) => (v === 0 ? '0 Male' : v === 50 ? '50 Female' : String(v)) }), V('age', 'Age', 'Vocalist', 2, 1, { max: 50, first: 25, format: (v) => (v === 0 ? '0 Child' : v === 50 ? '50 Adult' : String(v)) }),
  ...[['Attack time', 9], ['Release time', 10], ['Modulation range', 11], ['Vibrato depth', 12], ['Vibrato rate', 13], ['Vibrato delay', 14], ['Cutoff', 15], ['Portamento', 16], ['Portamento time', 17], ['Octave shift', 18]].map(([label, id]) => V(`v${id}`, label, 'Vocalist sound', 2, 3, {
    id, ...(id === 11 ? { format: (v) => String(v >> 1) } : id === 16 ? { options: ONOFF, control: 'switch' } : id === 17 ? {} : id === 18 ? { max: 6, first: 3, format: (v) => signed(v - 3) } : { ...bip, first: 64 }),
  })),
].map((p, i) => ({ ...p, offset: i }));
const I = Object.fromEntries(LYRIC.map((p) => [p.key, p.offset])), lyricInit = () => Uint8Array.from(LYRIC, (p) => p.first);
export function lyricMsgs(p, d) {
  const v = d[p.offset];
  if (p.sub === 0 && p.param === 2) return [casio(6, 0, 2, 0, d[I.fix], d[I.syllable])];
  if (p.key === 'speed') { const us = Math.floor(6e7 / v); return [casio(6, 1, 2, 0, us >> 21, (us >> 14) & 127, (us >> 7) & 127, us & 127)]; }
  if (p.id) return [casio(6, 2, 3, 0, 0, p.id, p.id === 16 && v ? 127 : v)];
  return [casio(6, p.sub, p.param, 0, v)];
}
/** The vocalist goes first: he may bring his own values. */
const lyricAll = (d) => LYRIC.filter((p) => p.key !== 'syllable').sort((a, b) => (b.key === 'vocalist') - (a.key === 'vocalist')).flatMap((p) => lyricMsgs(p, d));
export function lyricTake(raw, was) {
  const b = Array.from(raw); if (b[1] !== 0x44 || b[2] !== 0x7e || b[5] !== 6) return null;
  const x = b.slice(10, -1), d = Uint8Array.from(was);
  if (b[6] === 0 && b[8] === 2) { d[I.fix] = x[0] ? 1 : 0; d[I.syllable] = x[1]; return d; }
  if (b[6] === 1 && b[8] === 2) { const us = (x[0] << 21) | (x[1] << 14) | (x[2] << 7) | x[3]; if (!us) return null; d[I.speed] = clamp(Math.round(6e7 / us), 20, 255); return d; }
  const p = LYRIC.find((q) => q.sub === b[6] && q.param === b[8] && (!q.id || q.id === x[1])); if (!p) return null;
  const v = p.id ? x[2] : x[0]; d[p.offset] = p.id === 16 ? Number(v > 63) : clamp(v, p.min, p.max); return d;
}

// ------------------------------------------------------------------ definition
export function makeCtS({ id, name: NAME, other, lyric, firmware }) {
  const FAMILY = 'casio-ct-s', LYRICS = 'casio-ct-s-lyric', states = new WeakMap(), none = {};
  const stateOf = (ctx) => { const k = ctx?.data ?? none; if (!states.has(k)) states.set(k, newState()); return states.get(k); };
  const NOTE = `The ${NAME} sends no settings on request, so the page starts with common values. What you change on the unit shows here, and what you change here goes to the unit.`;
  const toneText = (d, i) => (d[at(i)] ? `Bank ${d[at(i, F.msb)]}, program ${d[at(i, F.prog)]}` : '');
  function toCommon(d) {
    const k = (n) => F.cc + CCS.findIndex((c) => c[0] === n);
    const parts = upTo(CHANNELS).map((i) => ({ label: `Channel ${i + 1}`, on: true, channel: i, name: toneText(d, i), ...(d[at(i)] ? { program: { bank: (d[at(i, F.msb)] << 7) | d[at(i, F.lsb)], number: d[at(i, F.prog)] } } : {}), level: (d[at(i, k(7))] * d[at(i, k(11))]) / (127 * 127), pan: (d[at(i, k(10))] - 64) / 64 }));
    return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts, extra: { family: FAMILY, model: id, data: toBase64(d), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), d = Uint8Array.from(base?.length === SIZE ? base : init()), k = (n) => F.cc + CCS.findIndex((x) => x[0] === n);
    if (c?.extra?.family === FAMILY && c.extra.data) { const own = fromBase64(c.extra.data); if (own.length === SIZE) { r.mapped.push('every setting'); return { data: own, report: r }; } }
    (c?.parts || []).forEach((p, n) => {
      if (!p) return; const i = Number.isInteger(p.channel) ? p.channel : n; if (i < 0 || i >= CHANNELS) { r.dropped.push(`Part ${n + 1}: the ${NAME} has 16 channels`); return; }
      if (p.name) r.dropped.push(`channel ${i + 1}: the sound ${p.name}`);
      if (p.on === false) { d[at(i, k(7))] = 0; r.mapped.push(`channel ${i + 1}: off, as volume 0`); return; }
      if (Number.isFinite(p.level)) { d[at(i, k(7))] = Math.round(lim(p.level, 0, 1) * 127); d[at(i, k(11))] = 127; }
      if (Number.isFinite(p.pan)) d[at(i, k(10))] = Math.round(lim(p.pan, -1, 63 / 64) * 64) + 64;
      r.mapped.push(`channel ${i + 1}: volume, pan`);
    });
    return { data: d, report: tidy(r) };
  }
  const RECALL = {
    label: 'Recall registration...', title: 'The unit loads a setup of its registration buttons', sends: true,
    run: async (api) => {
      const r = await api.form('Recall registration', [{ key: 'bank', label: 'Bank', type: 'select', value: '0', options: upTo(16).map((n) => [String(n), String(n + 1)]) }, { key: 'area', label: 'Area', type: 'select', value: '0', options: upTo(4).map((n) => [String(n), String(n + 1)]) }], 'Recall');
      if (!r) return false; await api.send([recall(Number(r.bank), Number(r.area))]); return true;
    },
  };
  const gm = (label, title, msg, text) => ({ label, title, sends: true, run: async (api) => { if (!(await api.confirm(label, text, label))) return false; await api.send([msg]); return true; } });
  const channels = {
    key: 'channels', page: 'Channels', icon: '⇶', label: 'Channels', size: SIZE, cols: 4, init, params: PARAMS, name: () => '', generator: false,
    sections: [{ key: 'all', label: 'All channels' }, { key: 'main', label: 'Master and effects' }, ...upTo(CHANNELS).map((i) => ({ key: `ch${i + 1}`, label: `Channel ${i + 1}` }))],
    multi: { tab: 'all', label: 'Channels', count: CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns: [{ label: 'Tone', params: ['Tone'] }, { label: 'Bank', params: ['Bank MSB'] }, { label: 'Program', params: ['Program'] }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Chorus', params: ['Chorus send'] }, { label: 'Delay', params: ['Delay send'] }] },
    groupInfo: {
      Tone: { envelope: false }, Sound: { note: 'Moves the tone\'s own values. The middle leaves them.', envelope: false },
      'Effects of channels 1 to 5': { note: 'The effects of the parts on the keys, with "MIDI IN 1-5 Ch port" on A.' },
      'Effect settings': { note: 'They act on the types chosen above.' },
    },
    note: NOTE, receive: (raw, d, ctx) => take(raw, d, stateOf(ctx)), sendParam: (p, _v, d) => paramMsgs(p, d),
    sendAll: { label: 'Send all', title: 'Every setting of this page. Tones and effect types only where you chose one', memory: false, build: allMsgs },
    actions: [RECALL, gm('GM on', 'General MIDI mode of the sound source', GM_ON, `Put the sound source of the ${NAME} into General MIDI mode? Channel settings on the unit go back to starting values.`), gm('GM off', 'Back to the unit\'s own presetting', GM_OFF, `Put the sound source of the ${NAME} back to its own presetting? Channel settings on the unit go back to starting values.`)],
    toCommon, fromCommon,
  };
  const voice = {
    key: 'lyric', page: 'Voice', icon: '♪', label: 'Vocal synthesis', size: LYRIC.length, cols: 4, init: lyricInit, params: LYRIC, name: () => '', generator: false,
    note: `The voice that sings lyric tones, for the whole ${NAME}. ${NOTE}`, receive: (raw, d) => lyricTake(raw, d), sendParam: (p, _v, d) => lyricMsgs(p, d),
    sendAll: { label: 'Send all', title: 'Every setting of this page', memory: false, build: lyricAll }, groupInfo: { 'Vocalist sound': { envelope: false } },
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', parts: [], extra: { family: LYRICS, model: id, data: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => { const r = emptyReport(), own = c?.extra?.family === LYRICS && c.extra.data ? fromBase64(c.extra.data) : null; if (own?.length === LYRIC.length) { r.mapped.push('every setting'); return { data: own, report: r }; } r.dropped.push('a sound of another unit'); return { data: Uint8Array.from(base?.length === LYRIC.length ? base : lyricInit()), report: r }; },
  };
  const isOwn = (raw) => raw[0] === 0xf0 && raw[1] === 0x44 && raw[2] === 0x7e;
  const describe = (raw) => {
    if (!isOwn(raw)) return null; const [cat, sub, , p] = raw.slice(5), v = raw[10];
    if (cat === 4 && sub < 3) return `${TYPES[sub][0]} type: ${TYPES[sub][1].find(([n]) => n === v)?.[1] ?? v} (${raw[9] < 5 ? 'channels 1 to 5' : 'other channels'})`;
    if (cat === 7) return `Registration bank ${raw[9] + 1}, area ${raw[10] + 1}`;
    if (cat === 6) { const q = LYRIC.find((x) => x.sub === sub && x.param === p && (!x.id || x.id === raw[11])); return q ? `Vocal synthesis: ${q.label}` : 'Vocal synthesis'; }
    return 'Casio general message';
  };
  function simulate() {
    const state = { channels: init(), lyric: lyricInit(), registration: null }, st = newState();
    return { state, handle(b) { const c = take(b, state.channels, st); if (c) state.channels = c; const l = lyric && lyricTake(b, state.lyric); if (l) state.lyric = l; if (isOwn(b) && b[5] === 7) state.registration = [b[9], b[10]]; return []; } };
  }
  return {
    id, name: `Casio ${NAME}`, fromDocs: true, deviceId: false, identity: false, sds: false,
    coverage: `Edits the 16 channels, tuning and effects live${lyric ? ', and the vocal synthesis' : ''}; follows changes made on the unit; recalls registrations. The unit sends no settings on request. Its own tones, DSP, rhythms and registrations have no MIDI message. Made from Casio's documents, not checked on a ${NAME}.`,
    noDump: `The ${NAME} does not send its settings on request, so there is no complete dump.`,
    unitSetup: [
      { name: 'Firmware', value: `${firmware} or higher`, need: 'the messages of this editor.', more: 'Casio\'s document describes this version. Older ones may not know registration recall.' },
      { name: 'MIDI IN 1-5 Ch port', value: 'A', need: 'changing the parts you play on the keys, on channels 1 to 5.', more: 'With C, channels 1 to 5 play parts of their own and leave the keys alone.' },
    ],
    midiNotes: [
      'Every message of the editor is a controller, a program change, a universal message or F0 44 7E 7F 7F ... F7, Casio\'s general message without a model number.',
      'The unit works on channels 1 to 16. Channels 1 to 5 are the parts of the keys or parts of their own ("MIDI IN 1-5 Ch port").',
      'Bank MSB 116 with a program change 1 to 4 recalls a registration.',
    ],
    describe, isOwn, isRequest: () => false, recognise: (raw) => isOwn(raw) && raw[5] === 6 && lyric, deviceIds: [id],
    skipOnSend: (raw) => (isOwn(raw) && raw[5] === 6 && !lyric ? `vocal synthesis of the ${other}` : null),
    simulate, objects: lyric ? [channels, voice] : [channels],
    linkNeeds: { reply: `a unit that sends its settings on request, which the ${NAME} does not` },
    _test: { init, take, allMsgs, tuneValue, tuneOf, lyricInit, lyricAll, SIZE },
  };
}
