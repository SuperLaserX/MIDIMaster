// Casio MZ-X500 and MZ-X300: the 16 parts and the system effects as they sound now, by controllers, NRPN and universal messages (chapters 7, 8 and
// 12 of Casio's MIDI Implementation; docs/devices/casio-mz-x500.md). The unit sends them when they change on its panel; it has no request for them.
//   Bn 00 mm 20 00, Cn pp   tone; bank 70: stage setup      NRPN 22 00 part on; 23 00-0F DSP values; 5x 00-07 Hex Layer x + 1; 56 00 detune
import { readParam } from '../../core/model/memmap.js';

export const PARTS = 16, STAGE_BANK = 0x70;
const upTo = (n) => Array.from({ length: n }, (_, i) => i), lim = (v, a, b) => Math.max(a, Math.min(b, v));
const signed = (v) => (v > 0 ? `+${v}` : String(v)), centre = (v) => signed(v - 64), pan = (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const ONOFF = [[0, 'Off'], [1, 'On']];
export const REVERB = [[0, 'Room'], [3, 'Hall 1'], [4, 'Hall 2'], [8, 'Plate']], CHORUS = [[0, 'Light chorus'], [2, 'Chorus'], [4, 'FB chorus'], [5, 'Flanger']];
const typeOf = (list, v) => [...list].reverse().find(([x]) => x <= v)?.[0] ?? list[0][0];

const F = { own: 0, msb: 1, prog: 2, on: 3, bend: 4, fine: 5, coarse: 7, cc: 8 };
const CCS = [ // [controller, label, card, first value, format]
  [7, 'Volume', 'Part', 100], [10, 'Pan', 'Part', 64, pan], [11, 'Expression', 'Part', 127], [93, 'Chorus send', 'Part', 0], [94, 'Delay send', 'Part', 0], [91, 'Reverb send', 'Part', 40],
  [74, 'Cutoff', 'Sound', 64, centre], [71, 'Resonance', 'Sound', 64], [73, 'Attack', 'Sound', 64, centre], [72, 'Release', 'Sound', 64, centre], [76, 'Vibrato rate', 'Sound', 64, centre], [77, 'Vibrato depth', 'Sound', 64, centre], [78, 'Vibrato delay', 'Sound', 64, centre],
  [65, 'Portamento', 'Playing', 0], [5, 'Portamento time', 'Playing', 0],
];
const REC = F.cc + CCS.length, SYS = PARTS * REC, S = { volume: 0, tune: 1, coarse: 3, reverb: 4, time: 5, chorus: 6, rate: 7, depth: 8, toReverb: 9 };
export const SIZE = SYS + 10;
const at = (i, f = 0) => i * REC + f, word = (o) => ({ size: 2, get: (d) => (d[o] << 7) | d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } });
/** Table 26.6: 415.5 to 465.9 Hz, sent as a master fine tuning of 16384 steps for 200 cents. */
const TUNE = [4155, 4659];
export const tuneValue = (t) => Math.round(8192 + 1200 * Math.log2(t / 4400) * 81.92);
const tuneOf = (v) => { let best = 4400; for (let t = TUNE[0]; t <= TUNE[1]; t++) if (Math.abs(tuneValue(t) - v) < Math.abs(tuneValue(best) - v)) best = t; return best; };

export const partName = (i) => (i < 4 ? `Zone ${i + 1}` : `Part ${i + 1}`);
function partParams(i) {
  const o = at(i), out = [], add = (what, label, group, f, x = {}) => out.push({ what, key: `${what}${i + 1}`, label, group, section: `p${i}`, ch: i, offset: o + f, size: 1, min: 0, max: x.options ? Math.max(...x.options.map((q) => q[0])) : 127, ...x });
  const own = (f) => ({ control: 'number', noRandom: true, dynamic: (d) => ({ hidden: !d[o + F.own] }), set: (d, v) => { d[o + f] = v; d[o + F.own] = 1; } });
  add('own', 'Tone', 'Tone', F.own, { options: [[0, 'As on the unit'], [1, 'By number']], noRandom: true, relayout: true, help: 'By number: the bank and program numbers of the Tone List that comes with the unit' });
  add('msb', 'Bank MSB', 'Tone', F.msb, { ...own(F.msb), help: 'From the Tone List' }); add('prog', 'Program', 'Tone', F.prog, { ...own(F.prog), help: 'The number as MIDI sends it: 0 to 127' });
  add('on', 'Part on', 'Part', F.on, { options: ONOFF, control: 'switch' });
  CCS.forEach(([cc, label, group, , format], k) => add(`cc${cc}_`, label, group, F.cc + k, { cc, ...(format ? { format } : {}), ...(cc === 65 ? { options: ONOFF, control: 'switch' } : {}) }));
  add('bend', 'Bend range', 'Playing', F.bend, { max: 24, format: (v) => `${v} semitones` });
  add('coarse', 'Coarse tuning', 'Playing', F.coarse, { min: 0x28, max: 0x58, format: (v) => `${centre(v)} semitones`, help: 'No effect on drums' });
  add('fine', 'Fine tuning', 'Playing', F.fine, { ...word(o + F.fine), max: 16383, control: 'number', format: (v) => `${signed(Math.round((v - 8192) * 1000 / 8192) / 10)} cents` });
  return out;
}
const sys = (what, label, group, x = {}) => ({ what, key: `sys_${what}`, label, group, section: 'main', offset: SYS + S[what], size: 1, min: 0, max: x.options ? Math.max(...x.options.map((q) => q[0])) : 127, ...x });
export const PARAMS = [
  sys('volume', 'Master volume', 'Master'), sys('coarse', 'Coarse tuning', 'Master', { min: 0x28, max: 0x58, format: (v) => `${centre(v)} semitones` }),
  sys('tune', 'Tuning', 'Master', { ...word(SYS + S.tune), min: TUNE[0], max: TUNE[1], control: 'number', format: (v) => `${(v / 10).toFixed(1)} Hz` }),
  sys('reverb', 'Type', 'Reverb', { options: REVERB, fx: [1, 0] }), sys('time', 'Time', 'Reverb', { fx: [1, 1] }),
  sys('chorus', 'Type', 'Chorus', { options: CHORUS, fx: [2, 0] }), sys('rate', 'Rate', 'Chorus', { fx: [2, 1] }), sys('depth', 'Depth', 'Chorus', { fx: [2, 2] }), sys('toReverb', 'To reverb', 'Chorus', { fx: [2, 4] }),
  ...upTo(PARTS).flatMap(partParams),
];
export function init() {
  const d = new Uint8Array(SIZE);
  for (const i of upTo(PARTS)) { d[at(i, F.on)] = 1; d[at(i, F.bend)] = 2; d[at(i, F.fine)] = 64; d[at(i, F.coarse)] = 64; CCS.forEach((c, k) => { d[at(i, F.cc + k)] = c[3]; }); }
  d.set([127, 4400 >> 7, 4400 & 127, 64, 4, 64, 2, 64, 64, 0], SYS); return d;
}

// ------------------------------------------------------------------ messages
const cc = (i, n, v) => [0xb0 | i, n, v], universal = (...b) => [0xf0, 0x7f, 0x7f, 4, ...b, 0xf7];
const numbered = (i, kind, hi, lo, v, low = 0) => [cc(i, kind, lo), cc(i, kind + 1, hi), cc(i, 6, v), cc(i, 38, low), cc(i, 100, 127), cc(i, 101, 127)];
const rpn = (i, n, v, low) => numbered(i, 100, 0, n, v, low), nrpn = (i, hi, lo, v) => numbered(i, 98, hi, lo, v);
export const stage = (i, n) => [cc(i, 0, STAGE_BANK), cc(i, 32, 0), [0xc0 | i, n]];
export function paramMsgs(p, d) {
  const i = p.ch, r = (f) => d[at(i, f)], v = d[p.offset];
  if (p.fx) return [universal(5, 1, 1, 1, 1, ...p.fx, v)];
  if (p.section === 'main') { if (p.what === 'tune') { const t = tuneValue(p.get(d)); return [universal(3, t & 127, t >> 7)]; } return [universal(p.what === 'volume' ? 1 : 4, 0, v)]; }
  if (p.cc) return [cc(i, p.cc, p.cc === 65 ? (v ? 127 : 0) : v)];
  if (p.what === 'on') return nrpn(i, 0x22, 0, v ? 127 : 0);
  if (p.what === 'bend') return rpn(i, 0, v); if (p.what === 'coarse') return rpn(i, 2, v); if (p.what === 'fine') return rpn(i, 1, r(F.fine), r(F.fine + 1));
  return r(F.own) ? [cc(i, 0, r(F.msb)), cc(i, 32, 0), [0xc0 | i, r(F.prog)]] : [];
}
/** Every setting once; the tones first, as a tone may bring values of its own. */
const ONCE = PARAMS.filter((p) => !['msb', 'prog'].includes(p.what)).sort((a, b) => (b.what === 'own') - (a.what === 'own'));
export const allMsgs = (d) => ONCE.flatMap((p) => paramMsgs(p, d));

// ------------------------------------------------------------------ the tone of a part: DSP values and Hex Layers, one way
/** The unit reads these as 0 to 127: a list goes as the middle of its step. */
const OCTAVES = [[0x0c, '-2'], [0x25, '-1'], [0x40, '0'], [0x58, '+1'], [0x73, '+2']], SWITCH = [[0, 'Off'], [127, 'On']];
const LAYER = [['On', { options: SWITCH, first: 127 }], ['Octave', { options: OCTAVES }], ['Pitch LFO depth'], ['Filter LFO depth'], ['Volume', { first: 100 }], ['Pan', { format: pan }], ['Amp LFO depth'], ['DSP', { options: SWITCH, first: 127 }]];
const LIVE = [
  ...upTo(16).map((k) => ({ key: `dsp${k}`, label: `Value ${k + 1}`, group: 'DSP effect', section: 'dsp', at: [0x23, k] })),
  { key: 'detune', label: 'Detune', group: 'All layers', section: 'hex', at: [0x56, 0], options: upTo(32).map((v) => [4 * v + 1, String(v)]), first: 1 },
  ...upTo(6).flatMap((l) => LAYER.map(([label, x], k) => ({ key: `l${l}_${k}`, label, group: `Layer ${l + 1}`, section: 'hex', at: [0x50 + l, k], ...x }))),
];
const N = LIVE.length;
export const live = { part: 0 };
export const LIVE_SIZE = PARTS * N;
const nearest = (o, v) => o.reduce((a, b) => (Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a))[0];
export const LIVE_PARAMS = LIVE.map(({ at: nr, first = 64, ...p }, k) => ({ ...p, nr, first, offset: k, size: 1, min: 0, max: 127, get: (d) => { const v = d[live.part * N + k]; return p.options ? nearest(p.options, v) : v; }, set: (d, v) => { d[live.part * N + k] = v; } }));
export const liveInit = () => Uint8Array.from({ length: LIVE_SIZE }, (_, i) => LIVE_PARAMS[i % N].first);
export const liveMsgs = (p, d) => nrpn(live.part, ...p.nr, readParam(d, p));

// ------------------------------------------------------------------ what comes in
/** The bank and RPN / NRPN numbers that came before, for each channel. */
export const newState = () => ({ bank: upTo(PARTS).map(() => 0), nr: upTo(PARTS).map(() => null) });
/** What a message changes: {parts} or {live}, a new copy; null: nothing here. */
export function take(raw, was, liveWas, st) {
  const b = Array.from(raw), i = b[0] & 15, kind = b[0] & 0xf0, put = (o, ...v) => { const d = Uint8Array.from(was); d.set(v, o); return { parts: d }; };
  if (kind === 0xc0) return st.bank[i] === STAGE_BANK ? null : put(at(i), 1, st.bank[i], b[1]);
  if (kind === 0xb0) {
    const [, n, v] = b, k = CCS.findIndex((c) => c[0] === n);
    if (k >= 0) return put(at(i, F.cc + k), n === 65 ? Number(v > 63) : v);
    if (n === 0) { st.bank[i] = v; return null; }
    if (n >= 98 && n <= 101) { const rp = n > 99, w = st.nr[i]?.rpn === rp ? st.nr[i] : { rpn: rp, hi: 127, lo: 127 }; w[n & 1 ? 'hi' : 'lo'] = v; st.nr[i] = w; return null; }
    const w = st.nr[i]; if (!w || w.hi === 127 || (n !== 6 && n !== 38)) return null;
    if (w.rpn) { if (w.hi || w.lo > 2 || (n === 38 && w.lo !== 1)) return null; return put(at(i, [F.bend, F.fine, F.coarse][w.lo]) + (n === 38 ? 1 : 0), w.lo === 0 ? Math.min(v, 24) : w.lo === 2 ? lim(v, 0x28, 0x58) : v); }
    if (n === 38) return null; if (w.hi === 0x22 && !w.lo) return put(at(i, F.on), Number(v > 63));
    const x = LIVE.findIndex((p) => p.at[0] === w.hi && p.at[1] === w.lo); if (x < 0 || !liveWas) return null;
    const d = Uint8Array.from(liveWas); d[i * N + x] = v; return { live: d };
  }
  if (b[0] !== 0xf0 || b[1] !== 0x7f || b[3] !== 4) return null;
  if (b[4] === 1) return put(SYS, b[6]); if (b[4] === 4) return put(SYS + S.coarse, lim(b[6], 0x28, 0x58));
  if (b[4] === 3) { const t = tuneOf((b[6] << 7) | b[5]); return put(SYS + S.tune, t >> 7, t & 127); }
  const p = b[4] === 5 && PARAMS.find((q) => q.fx && q.fx[0] === b[9] && q.fx[1] === b[10]); return p ? put(p.offset, p.options ? typeOf(p.options, b[11]) : b[11]) : null;
}
export const isSystem = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7f && !!take(raw, init(), null, newState());
export const fieldOf = (i, what) => PARAMS.find((p) => p.key === `${what}${i + 1}`);
