// Digital pianos that take General MIDI 2 messages and send no settings: Roland FP-30X, FP-90X, FP-60X, FP-10, LX, HP, GP, DP, KF, RP.
// Also the GW-8 workstation, with its own tones and drum sets (docs/devices/roland-gw8.md).
// Built from their MIDI Implementations (docs/devices/roland-fp30x.md, roland-fp10.md); their programs are encrypted and were not read. Everything goes one way:
//   Bn 00, 20, Cn             bank and program: the tones of the panel, 9 drum kits (bank 120), 256 GM2 tones (bank 121)
//   Bn 07 0A 0B 5B 5D 05 41   volume, pan, expression, sends, portamento;   Bn 47-4E sound settings around 64;   Bn 7E / 7F mono / poly
//   Bn RPN 0 1 2 5            bend range, fine and coarse tuning, modulation depth range
//   F0 7E 7F 09 03 F7         GM2 System On: every part to its first values (at least 50 ms pause after it)
//   F0 7F 7F 04 01 / 03 / 04  master volume, fine, coarse tuning;   04 05 01 01 01 01 01 / 02 pp vv   reverb, chorus
//   F0 7F 7F 09 01 0n pp rr   what channel pressure does;   09 03 0n cc pp rr   what a controller does
//   F0 7E 7F 08 08 ff gg hh + 12 bytes   scale tuning of the channels in the mask;   F0 7F 7F 0A 01 0n key nn vv   one drum sound
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { KITS, GM2 as GM2_TONES } from './roland-gm2-piano-data.js';

const CHANNELS = 16, NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const LOW = 21, KEYS = 88, ASIS = 128; // ASIS: nothing was set here, the kit's own value counts
export const F = { msb: 0, lsb: 1, prog: 2, volume: 3, expression: 4, pan: 5, reverb: 6, chorus: 7, shape: 8, porta: 16, time: 17, mono: 18, bend: 19, fine: 20, coarse: 22, mod: 23, scale: 25, press: 37, ctl: 43, dest: 44 };
const REC = 50, SYS = CHANNELS * REC, S = { volume: 0, fine: 1, coarse: 3, revType: 4, revTime: 5, choType: 6, rate: 7, depth: 8, feedback: 9, toReverb: 10, drumCh: 11 }, DRUM = SYS + 12;
export const SIZE = DRUM + KEYS * 4;
export const at = (i, f = 0) => i * REC + f;
const code = (m, l, p) => (m << 14) | (l << 7) | p, rawCodeAt = (d, i) => code(d[at(i)], d[at(i, 1)], d[at(i, 2)]);
const signed = (v) => (v > 0 ? `+${v}` : String(v)), lim = (v, a, b) => Math.max(a, Math.min(b, v)), centre = (v) => signed(v - 64);
const pair = (o) => ({ size: 2, get: (d) => (d[o] << 7) | d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } });
const semis = (v) => `${signed(v - 64)} semitones`, cents14 = (v) => `${signed(Math.round((v - 8192) * 1000 / 8192) / 10)} cents`;

const SHAPE = [[74, 'Cutoff'], [71, 'Resonance'], [73, 'Attack'], [75, 'Decay'], [72, 'Release'], [76, 'Vibrato rate'], [77, 'Vibrato depth'], [78, 'Vibrato delay']];
const DEST = [
  ['Pitch', 0x28, 0x58, 64, semis], ['Cutoff', 0, 127, 64, (v) => `${signed((v - 64) * 150)} cents`], ['Volume', 0, 127, 64, (v) => `${Math.round(v / 0.64)} %`],
  ['Vibrato', 0, 127, 0, (v) => `${Math.round(v * 600 / 127)} cents`], ['Filter LFO', 0, 127, 0, (v) => `${Math.round(v * 2400 / 127)} cents`], ['Tremolo', 0, 127, 0, (v) => `${Math.round(v / 1.27)} %`],
];
const REVERB = [[0, 'Room 1 (small)', 44], [1, 'Room 2 (medium)', 50], [2, 'Room 3 (large)', 56], [3, 'Hall 1 (medium)', 64], [4, 'Hall 2 (large)', 64], [8, 'Plate', 50]];
const CHORUS = [[0, 'Chorus 1', 3, 5, 0], [1, 'Chorus 2', 9, 19, 5], [2, 'Chorus 3', 3, 19, 8], [3, 'Chorus 4', 9, 16, 16], [4, 'FB Chorus', 2, 24, 64], [5, 'Flanger', 1, 5, 112]]; // rate, depth, feedback of the GM2 standard
const DRUMS = [['level', 'Level', 7], ['pan', 'Pan', 10], ['reverb', 'Reverb', 91], ['chorus', 'Chorus', 93]];
const CC_NAMES = { 1: 'Modulation', 2: 'Breath', 4: 'Foot', 5: 'Portamento time', 7: 'Volume', 10: 'Pan', 11: 'Expression', 64: 'Hold', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft', 91: 'Reverb send', 93: 'Chorus send' };
const CONTROLLERS = [[0, 'None'], ...Array.from({ length: 128 }, (_, n) => n).filter((n) => (n > 0 && n < 32) || (n > 63 && n < 96)).map((n) => [n, CC_NAMES[n] ? `CC ${n} ${CC_NAMES[n]}` : `CC ${n}`])];

/** def of one piano: name, its identity number, its tones as [[group, list]], reverb: false where the unit ignores the reverb messages. kits, gm2: [] where its document prints none.
 *  A tone may have a fifth value: its number on the unit. A kit: [name, program, sounds, bank [120, 0], number on the unit]. gm2Groups: the GM2 tones as [[group, list]].
 *  noun: what the texts call the unit; ident: family and version bytes of its identity; legato: it takes CC 68; unitSetup, midiNotes: its own.
 *  universal: false where only its MIDI chart is known: no system exclusive messages, no reset. drumOn: the one channel that takes the drum sets, where they share
 *  their bank numbers with the tones; start: bank and program at first. identify: false where its identity is not known; noDump: its own text. */
export function gm2Piano({ id, name: NAME, model, tones, kits = KITS, gm2 = GM2_TONES, reverb = true, coverage, gm2Groups = [['GM2', gm2]], noun = 'piano', ident = [0x19, 3, 0, 0, model, 1, 0, 0], legato = false, unitSetup, midiNotes, universal = true, drumOn, start, identify = true, noDump }) {
  // ------------------------------------------------------------------ tones
  const LIST = [], NAMES = new Map(), FLAG = drumOn === undefined ? 0 : 1 << 21; // FLAG: a drum set, where the numbers alone do not say so
  const codeAt = (d, i) => rawCodeAt(d, i) + (i === drumOn ? FLAG : 0);
  for (const [group, list] of [...tones, ['Drums', kits.map(([n, p, , [m, l] = [120, 0], no]) => [n, m, l, p, no, FLAG])], ...gm2Groups]) list.forEach(([n, m, l, p, no, flag = 0], k) => { const c = code(m, l, p) + flag; if (NAMES.has(c)) return; NAMES.set(c, n); LIST.push([c, `${group} ${no ?? k + 1}: ${n}`]); });
  const numbers = (c) => `Bank ${(c >> 14) & 127} / ${(c >> 7) & 127}, program ${(c & 127) + 1}`;
  const KIT_CODES = kits.map(([, p, , [m, l] = [120, 0]]) => code(m, l, p) + FLAG), kitOf = (d, i) => KIT_CODES.indexOf(!FLAG && d[at(i)] === 120 ? code(120, 0, d[at(i, 2)]) : codeAt(d, i)), isDrums = (d, i) => (FLAG ? i === drumOn : d[at(i)] === 120) || kitOf(d, i) >= 0;
  const LENGTH = SIZE + (legato ? CHANNELS : 0);

  // ------------------------------------------------------------------ settings
  const channel = (i) => {
    const o = at(i), P = [], list = FLAG ? LIST.filter(([c]) => (c >= FLAG) === (i === drumOn)) : LIST, add = (what, label, group, off, x = {}) => P.push({ what, key: `${what}${i + 1}`, label, group, section: `ch${i + 1}`, ch: i, offset: o + off, size: 1, min: 0, max: x.options ? Math.max(...x.options.map((q) => q[0])) : 127, ...x });
    add('tone', 'Tone', 'Channel', 0, { size: 3, max: code(127, 127, 127) + FLAG, options: list, get: (d) => codeAt(d, i), set: (d, v) => { d[o] = (v >> 14) & 127; d[o + 1] = (v >> 7) & 127; d[o + 2] = v & 127; }, dynamic: (d) => { const c = codeAt(d, i); return NAMES.has(c) ? {} : { options: [...list, [c, numbers(c)]] }; }, ...(kits.length && !FLAG ? { help: 'Drum kits play on any channel' } : {}) });
    add('volume', 'Volume', 'Channel', F.volume); add('expression', 'Expression', 'Channel', F.expression, { help: 'Multiplied with the volume' }); add('pan', 'Pan', 'Channel', F.pan, { format: centre });
    add('reverb', 'Reverb send', 'Channel', F.reverb); add('chorus', 'Chorus send', 'Channel', F.chorus);
    SHAPE.forEach(([cc, label], k) => add(`shape${k}`, label, 'Sound', F.shape + k, { cc, format: centre, help: 'Moves the tone\'s own value; 0 leaves it' }));
    add('mono', 'Notes', 'Playing', F.mono, { options: [[0, 'Poly'], [1, 'Mono']], help: 'Ends the notes that sound' });
    add('porta', 'Portamento', 'Playing', F.porta, { options: [[0, 'Off'], [1, 'On']], control: 'switch' });
    if (legato) add('legato', 'Legato', 'Playing', SIZE + i - o, { options: [[0, 'Off'], [1, 'On']], control: 'switch' });
    add('time', 'Portamento time', 'Playing', F.time);
    add('bend', 'Bend range', 'Playing', F.bend, { max: 24, format: (v) => `${v} semitones` });
    if (universal) add('mod', 'Modulation depth', 'Playing', F.mod, { ...pair(o + F.mod), max: 4 * 128 + 127, format: (v) => `${Math.round(v * 100 / 128)} cents`, help: 'The vibrato of the modulation wheel at its end' });
    add('coarse', 'Coarse tuning', 'Playing', F.coarse, { format: semis }); add('fine', 'Fine tuning', 'Playing', F.fine, { ...pair(o + F.fine), max: 16383, control: 'number', format: cents14 });
    if (!universal) return P;
    NOTES.forEach((n, k) => add(`scale${String(k).padStart(2, '0')}_`, n, 'Scale tuning', F.scale + k, { format: (v) => `${centre(v)} cents` }));
    DEST.forEach(([label, min, max, , format], k) => add(`press${k}`, label, 'Channel pressure', F.press + k, { min, max, format, pp: k }));
    add('ctl', 'Controller', 'Controller', F.ctl, { options: CONTROLLERS, noRandom: true, help: 'A second use for one controller of your keyboard. GM2 reset removes it' });
    DEST.forEach(([label, min, max, , format], k) => add(`dest${k}`, label, 'Controller', F.dest + k, { min, max, format, pp: k, dynamic: (d) => ({ hidden: !d[o + F.ctl] }) }));
    return P;
  };
  const sys = (what, label, group, x = {}) => ({ what, key: what, label, group, section: 'main', offset: SYS + S[what], size: 1, min: 0, max: x.options ? Math.max(...x.options.map((q) => q[0])) : 127, ...x });
  /** A type brings the values that the GM2 standard gives it. */
  const typed = (list, fields) => (d, v) => { d[SYS + fields[0]] = v; const row = list.find((r) => r[0] === v); fields.slice(1).forEach((f, k) => { d[SYS + f] = row?.[k + 2] ?? d[SYS + f]; }); };
  const SYSTEM = !universal ? [] : [
    sys('volume', 'Master volume', 'Master', { key: 'masterVolume' }), sys('coarse', 'Transpose', 'Master', { key: 'masterCoarse', min: 0x28, max: 0x58, format: semis }), sys('fine', 'Fine tuning', 'Master', { key: 'masterFine', ...pair(SYS + S.fine), max: 16383, control: 'number', format: cents14 }),
    ...(reverb ? [sys('revType', 'Type', 'Reverb', { options: REVERB.map((r) => r.slice(0, 2)), relayout: true, set: typed(REVERB, [S.revType, S.revTime]) }), sys('revTime', 'Time', 'Reverb')] : []),
    sys('choType', 'Type', 'Chorus', { options: CHORUS.map((r) => r.slice(0, 2)), relayout: true, set: typed(CHORUS, [S.choType, S.rate, S.depth, S.feedback]) }),
    sys('rate', 'Rate', 'Chorus'), sys('depth', 'Depth', 'Chorus'), sys('feedback', 'Feedback', 'Chorus'), sys('toReverb', 'Send to reverb', 'Chorus'),
  ];
  const cell = (k, c) => DRUM + k * 4 + c, noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
  const NO_KIT = kits.length;
  const DRUM_PARAMS = !kits.length || !universal ? [] : [
    { what: 'drumCh', key: 'drumCh', label: 'Channel', group: 'Drum sounds', section: 'drums', offset: SYS + S.drumCh, size: 1, min: 0, max: 15, options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), relayout: true, noRandom: true, help: 'The channel that these settings go to. It needs a drum kit as its tone' },
    ...Array.from({ length: KEYS }, (_, k) => [
      { what: 'name', key: `drum${k}name`, label: 'Sound', group: noteName(LOW + k), section: 'drums', offset: SYS + S.drumCh, size: 1, min: 0, max: NO_KIT, readOnly: true, options: [...kits.map(([, , s], n) => [n, s[k] || '-']), [NO_KIT, '-']], get: (d) => { const n = kitOf(d, d[SYS + S.drumCh]); return n < 0 ? NO_KIT : n; }, set: () => {} },
      ...DRUMS.map(([what, label, nn], c) => ({ what: 'drum', nn, note: LOW + k, key: `drum${k}${what}`, label, group: noteName(LOW + k), section: 'drums', offset: cell(k, c), size: 1, min: 0, max: c ? ASIS : 127, format: c ? (v) => (v === ASIS ? 'Kit' : c === 1 ? centre(v) : String(v)) : (v) => `${Math.round(v / 0.64)} %` })),
    ]).flat(),
  ];
  const PARAMS = [...SYSTEM, ...Array.from({ length: CHANNELS }, (_, i) => channel(i)).flat(), ...DRUM_PARAMS];

  /** As it is after GM2 System On. */
  function init() {
    const d = new Uint8Array(LENGTH);
    for (let i = 0; i < CHANNELS; i++) {
      const o = at(i); d.set(start?.[i === drumOn ? 1 : 0] ?? [i === 9 ? 120 : 121, 0, 0], o);
      d[o + F.volume] = 100; d[o + F.expression] = 127; d[o + F.pan] = 64; d[o + F.reverb] = 40; d.fill(64, o + F.shape, o + F.shape + 8);
      d[o + F.bend] = 2; d[o + F.fine] = 64; d[o + F.coarse] = 64; d[o + F.mod + 1] = 64; d.fill(64, o + F.scale, o + F.scale + 12); // (modulation depth: 50 cents, the GM2 standard's)
      DEST.forEach(([, , , v], k) => { d[o + F.press + k] = d[o + F.dest + k] = v; });
    }
    d.set([127, 64, 0, 64, 4, 64, 2, 3, 19, 8, 0, 9], SYS);
    for (let k = 0; k < KEYS; k++) { d[cell(k, 0)] = 64; d.fill(ASIS, cell(k, 1), cell(k, 4)); }
    return d;
  }

  // ------------------------------------------------------------------ messages
  const cc = (i, n, v) => [0xb0 | i, n, v], rpn = (i, n, hi, lo) => [cc(i, 101, 0), cc(i, 100, n), cc(i, 6, hi), ...(lo === undefined ? [] : [cc(i, 38, lo)]), cc(i, 101, 127), cc(i, 100, 127)];
  const live = (...b) => [0xf0, 0x7f, 0x7f, ...b, 0xf7], effect = (slot, pp, v) => live(4, 5, 1, 1, 1, 1, slot, pp, v), GM2_ON = [0xf0, 0x7e, 0x7f, 9, 3, 0xf7];
  const CCS = { volume: 7, expression: 11, pan: 10, reverb: 91, chorus: 93, time: 5 };
  const drumMsgs = (d, p) => { const v = d[p.offset]; return v === ASIS ? [] : [live(0x0a, 1, d[SYS + S.drumCh], p.note, p.nn, v)]; };
  const drumsSet = (d) => (kitOf(d, d[SYS + S.drumCh]) < 0 ? [] : DRUM_PARAMS.filter((p) => p.what === 'drum' && !(p.nn === 7 && d[p.offset] === 64)).flatMap((p) => drumMsgs(d, p)));
  /** The messages of one setting. */
  function paramMsgs(p, d) {
    const i = p.ch, o = at(i ?? 0), y = (k) => d[SYS + S[k]];
    if (p.section === 'main') {
      switch (p.what) {
        case 'volume': return [live(4, 1, 0, y('volume'))];
        case 'fine': return [live(4, 3, d[SYS + S.fine + 1], y('fine'))];
        case 'coarse': return [live(4, 4, 0, y('coarse'))];
        case 'revType': return [effect(1, 0, y('revType')), effect(1, 1, y('revTime'))];
        case 'revTime': return [effect(1, 1, y('revTime'))];
        case 'choType': return ['choType', 'rate', 'depth', 'feedback'].map((k, n) => effect(2, n, y(k)));
        default: return [effect(2, { rate: 1, depth: 2, feedback: 3, toReverb: 4 }[p.what], y(p.what))];
      }
    }
    if (p.section === 'drums') return p.what === 'drumCh' ? drumsSet(d) : p.what === 'drum' ? drumMsgs(d, p) : [];
    if (p.cc) return [cc(i, p.cc, d[p.offset])];
    if (CCS[p.what] !== undefined) return [cc(i, CCS[p.what], d[p.offset])];
    if (p.group === 'Scale tuning') return [[0xf0, 0x7e, 0x7f, 8, 8, i > 13 ? 1 << (i - 14) : 0, i > 6 && i < 14 ? 1 << (i - 7) : 0, i < 7 ? 1 << i : 0, ...d.slice(o + F.scale, o + F.scale + 12), 0xf7]];
    if (p.group === 'Channel pressure') return [live(9, 1, i, p.pp, d[p.offset])];
    switch (p.what) {
      case 'tone': return [cc(i, 0, d[o]), cc(i, 32, d[o + 1]), [0xc0 | i, d[o + 2]]];
      case 'porta': return [cc(i, 65, d[o + F.porta] ? 127 : 0)];
      case 'legato': return [cc(i, 68, d[p.offset] ? 127 : 0)];
      case 'mono': return [d[o + F.mono] ? cc(i, 126, 1) : cc(i, 127, 0)];
      case 'bend': return rpn(i, 0, d[o + F.bend], 0);
      case 'fine': return rpn(i, 1, d[o + F.fine], d[o + F.fine + 1]);
      case 'coarse': return rpn(i, 2, d[o + F.coarse], 0);
      case 'mod': return rpn(i, 5, d[o + F.mod], d[o + F.mod + 1]);
      case 'ctl': return d[o + F.ctl] ? DEST.map((_, k) => live(9, 3, i, d[o + F.ctl], k, d[o + F.dest + k])) : [];
      default: return d[o + F.ctl] ? [live(9, 3, i, d[o + F.ctl], p.pp, d[p.offset])] : []; // dest
    }
  }
  const ONCE = (p) => !(p.group === 'Scale tuning' && p.what !== 'scale00_') && !p.what.startsWith('dest') && p.section !== 'drums' && p.what !== 'revTime' && !['rate', 'depth', 'feedback'].includes(p.what);
  /** The whole page, after a GM2 reset: what an earlier page set is gone. */
  const allMsgs = (d) => [...(universal ? [GM2_ON] : []), ...PARAMS.filter(ONCE).flatMap((p) => paramMsgs(p, d)), ...(universal ? drumsSet(d) : [])];

  // ------------------------------------------------------------------ demo unit: it takes what the document names and answers an identity request
  function take(d, raw, st) {
    const b = Array.from(raw), i = b[0] & 15, o = at(i), s = b[0] & 0xf0;
    if (s === 0xc0) { [d[o], d[o + 1]] = st.bank[i]; d[o + 2] = b[1]; return; }
    if (s === 0xb0) {
      const [, n, v] = b, r = st.rpn[i], shape = SHAPE.findIndex(([c]) => c === n), key = Object.keys(CCS).find((k) => CCS[k] === n);
      if (n === 0) st.bank[i][0] = v; else if (n === 32) st.bank[i][1] = v;
      else if (key) d[o + F[key]] = v; else if (shape >= 0) d[o + F.shape + shape] = v;
      else if (n === 65) d[o + F.porta] = v > 63 ? 1 : 0; else if (n === 68 && legato) d[SIZE + i] = v > 63 ? 1 : 0; else if (n === 126 || n === 127) d[o + F.mono] = n === 126 ? 1 : 0;
      else if (n === 101) r[0] = v; else if (n === 100) r[1] = v;
      else if ((n === 6 || n === 38) && !r[0]) { const f = [F.bend, F.fine, F.coarse, null, null, F.mod][r[1]]; if (f != null && (n === 6 || r[1] === 1 || r[1] === 5)) d[o + f + (n === 38 ? 1 : 0)] = v; }
      return;
    }
    if (b[0] !== 0xf0 || b[2] !== 0x7f) return;
    const q = b.slice(3, -1), c = q[2];
    if (b[1] === 0x7e) {
      if (q[0] === 9 && q[1] === 3) d.set(init());
      if (q[0] === 8 && q[1] === 8) for (let k = 0; k < CHANNELS; k++) if (k < 7 ? q[4] >> k & 1 : k < 14 ? q[3] >> (k - 7) & 1 : q[2] >> (k - 14) & 1) d.set(q.slice(5, 17), at(k, F.scale));
    } else if (q[0] === 4) {
      if (q[1] === 1) d[SYS] = q[3]; else if (q[1] === 3) { d[SYS + S.fine] = q[3]; d[SYS + S.fine + 1] = q[2]; } else if (q[1] === 4) d[SYS + S.coarse] = q[3];
      else if (q[1] === 5 && (q[6] === 2 || reverb)) d[SYS + (q[6] === 1 ? [S.revType, S.revTime] : [S.choType, S.rate, S.depth, S.feedback, S.toReverb])[q[7]]] = q[8];
    } else if (q[0] === 9 && q[1] === 1) d[at(c, F.press + q[3])] = q[4];
    else if (q[0] === 9 && q[1] === 3) { d[at(c, F.ctl)] = q[3]; d[at(c, F.dest + q[4])] = q[5]; }
    else if (q[0] === 10) { d[SYS + S.drumCh] = c; d[cell(q[3] - LOW, DRUMS.findIndex((x) => x[2] === q[4]))] = q[5]; }
  }
  const IDENTITY = [0xf0, 0x7e, 0x10, 6, 2, 0x41, ...ident, 0xf7];
  function simulate() {
    const state = { data: init(), bank: Array.from({ length: CHANNELS }, (_, i) => [i === 9 ? 120 : 121, 0]), rpn: Array.from({ length: CHANNELS }, () => [127, 127]) };
    return { state, handle(b) { if (identify && b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from(IDENTITY)]; take(state.data, b, state); return []; } };
  }

  // ------------------------------------------------------------------ Head Library
  const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const BY_NAME = new Map([...NAMES].filter(([c]) => (c >> 14 & 127) !== 120 && !KIT_CODES.includes(c)).reverse().map(([c, n]) => [norm(n), c]));
  function toCommon(d) {
    const parts = Array.from({ length: CHANNELS }, (_, i) => {
      const o = at(i), kit = kitOf(d, i), c = codeAt(d, i);
      return { label: `Channel ${i + 1}`, on: true, channel: i, rhythm: isDrums(d, i), name: kit >= 0 ? kits[kit][0] : NAMES.get(c) ?? '', program: { bank: c >> 7, number: d[o + 2] }, level: (d[o + F.volume] * d[o + F.expression]) / (127 * 127), pan: (d[o + F.pan] - 64) / 64 };
    });
    return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts, extra: { family: id, model: id, data: toBase64(d), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const d = Uint8Array.from(base?.length === LENGTH ? base : init()), r = emptyReport();
    if (c?.extra?.family === id && c.extra.data) { r.mapped.push('all settings (same model)'); return { data: fromBase64(c.extra.data), report: r }; }
    (c?.parts || []).forEach((p, k) => {
      if (!p) return;
      const i = Number.isInteger(p.channel) ? p.channel : k, o = at(i);
      if (i < 0 || i >= CHANNELS) { r.dropped.push(`Part ${k + 1}: the ${NAME} has 16 channels`); return; }
      const drums = p.rhythm && (!FLAG || i === drumOn), kit = drums && kits.find(([n]) => norm(p.name).startsWith(norm(n))), tone = p.rhythm || i === drumOn ? undefined : BY_NAME.get(norm(p.name));
      if (drums) d.set(kit ? [...(kit[3] ?? [120, 0]), kit[1]] : start?.[1] ?? [120, 0, 0], o); else if (tone !== undefined) d.set([tone >> 14, (tone >> 7) & 127, tone & 127], o);
      if (!kit && tone === undefined) r.dropped.push(`channel ${i + 1}: the sound ${p.name || ''}`.trimEnd());
      if (p.on === false) { d[o + F.volume] = 0; r.mapped.push(`channel ${i + 1}: off, as volume 0`); return; }
      if (Number.isFinite(p.level)) { d[o + F.volume] = Math.round(lim(p.level, 0, 1) * 127); d[o + F.expression] = 127; }
      if (Number.isFinite(p.pan)) d[o + F.pan] = Math.round(lim(p.pan, -1, 63 / 64) * 64) + 64;
      r.mapped.push(`channel ${i + 1}: volume, pan${kit || tone !== undefined ? ', sound' : ''}`);
    });
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ definition
  const setup = {
    key: 'channels', page: 'Channels', icon: '⇶', label: 'Channels', size: LENGTH, cols: 4, init, params: PARAMS, name: () => '', generator: false,
    sections: [{ key: 'all', label: 'All channels' }, ...(universal ? [{ key: 'main', label: 'Master and effects' }] : []), ...Array.from({ length: CHANNELS }, (_, i) => ({ key: `ch${i + 1}`, label: `Channel ${i + 1}` })), ...(kits.length && universal ? [{ key: 'drums', label: 'Drum sounds' }] : [])],
    multi: {
      tab: 'all', label: 'Channels', count: CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, drumPart: (i, d) => isDrums(d, i),
      columns: [{ label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Chorus', params: ['Chorus send'] }],
    },
    groupInfo: {
      'Channel pressure': { note: 'What the pressure on the keys of this channel changes.', envelope: false }, Controller: { envelope: false }, Sound: { envelope: false },
      'Drum sounds': { note: '"Kit" is the value of the drum kit. To get it back after a change, click GM2 reset or Send all.' },
    },
    note: `The ${NAME} cannot send its settings. ${universal ? 'Click GM2 reset to start with the values shown here.' : 'Click Send all to bring it to this page.'}`,
    sendParam: (p, _v, d) => paramMsgs(p, d),
    sendAll: { label: 'Send all', title: `${universal ? 'A GM2 reset, then every' : 'Every'} setting of this page. Notes that sound stop`, memory: false, build: allMsgs },
    actions: !universal ? [] : [{
      label: 'GM2 reset', title: `The ${noun} and this page go to the same starting values`, sends: true,
      run: async (api) => {
        if (!(await api.confirm('GM2 reset', `Every channel, the tuning and the effects of the ${NAME} go back to the General MIDI 2 starting values. This page follows.`, 'Reset'))) return false;
        await api.send([GM2_ON]); api.g.setObjectData('channels', init()); return true;
      },
    }],
    toCommon, fromCommon,
  };
  const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && ident.slice(0, 5).every((b, k) => raw[6 + k] === b);
  const def = {
    id, name: `Roland ${NAME}`, fromDocs: true, coverage, deviceId: false, ...(identify ? { identity: isIdentity } : {}), sds: false,
    noDump: noDump ?? `The ${NAME} does not send its settings, so there is no complete dump.`,
    gapAfter: (b) => (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 9 ? 60 : 0), // at least 50 ms after a GM system message
    unitSetup: unitSetup ?? [{ name: 'USB cable', value: 'In the USB COMPUTER port', where: 'On the piano', need: 'everything this editor sends.', required: true }],
    describe: () => null, simulate, objects: [setup],
    linkNeeds: { reply: `a unit that sends its settings, which the ${NAME} does not` },
    midiNotes: [
      'Notes, pitch bend, CC 1 modulation, CC 64 hold, CC 66 sostenuto, CC 67 soft, channel pressure on all 16 channels.', ...(midiNotes ?? []),
      ...(midiNotes ? [] : ['After a GM1 System On message the piano ignores bank numbers. GM2 reset puts that right.']),
      ...(reverb ? [] : [`The ${NAME} takes the reverb messages, but they change nothing.`]),
    ],
    _test: { init, paramMsgs, allMsgs, take, toCommon, fromCommon, NAMES, IDENTITY, GM2_ON },
  };
  return def;
}
