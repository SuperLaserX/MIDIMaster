// Every setting of an Alpha Base Mk II kit and pattern with its display's names and texts, from its OS. Where a word lies:
// jomox-alphabase-mk2-memory.js. Controllers: only those that store exactly what the display then shows are used; for
// everything else the whole kit goes over (a quarter of a second), which the unit plays at once.
// settingsOf makes the settings of a model: { first: true } is the first Alpha Base, which has no Noise Volume, keeps two
// filter values another way, and has no kit number in a pattern. What differs is marked with `first`.
import * as M from './jomox-alphabase-mk2-memory.js';

const { three, INSTRUMENTS, STEPS, at } = M;
const lo = (a) => at(a) + 1, hi = (a) => at(a);
const upTo = (n) => Array.from({ length: n }, (_, i) => i);

// ------------------------------------------------------------------ how a value sits in its word
const num = (t) => { const x = Number(String(t).trim().replace(',', '.')); return Number.isFinite(x) ? x : null; };
const parts = (n) => ({ format: (v) => String(Math.round(v / n * 100) / 100), parse: (t) => { const x = num(t); return x === null ? null : Math.round(x * n); } });
/** read(word) / write(word, value) and the range, by kind. `cc`: the controller value that stores exactly this, or -1. */
export const KINDS = {
  lo: { min: 0, max: 127, read: (w) => w & 255, write: (w, v) => w & 0xff00 | v },
  hi: { min: 0, max: 127, read: (w) => w >> 8, write: (w, v) => w & 0xff | v << 8 },
  // twelve bits, 0-127 on the display and by the unit's knobs
  w5: { min: 0, max: 127, read: (w) => w >> 5 & 127, write: (w, v) => w & 0xf000 | v << 5 },
  // fourteen bits; the knobs go in quarters of what the display shows
  w7: { min: 0, max: 511, read: (w) => w >> 5 & 511, write: (w, v) => w & 0xc000 | v << 5, ...parts(4) },
  // eight bits, half of it on the display
  half: { min: 0, max: 255, read: (w) => w & 255, write: (w, v) => w & 0xff00 | v, ...parts(2) },
  halfHi: { min: 0, max: 255, read: (w) => w >> 8, write: (w, v) => w & 0xff | v << 8, ...parts(2) },
  wave: { min: 0, max: 63, read: (w) => w & 63, write: (w, v) => w & 0xffc0 | v },
  rate: { min: 0, max: 255, read: (w) => w & 255, write: (w, v) => w & 0xff00 | v },
  whole: { min: 0, max: 0xffff, read: (w) => w, write: (_w, v) => v },
};
const flagKind = (mask, on = mask) => ({ min: 0, max: 1, read: (w) => ((w & mask) === on ? 1 : 0), write: (w, v) => w & ~mask & 0xffff | (v ? on : mask ^ on) });

// ------------------------------------------------------------------ controllers, as the OS takes them
/** What a controller's value c does to its word w. Several of them store something else than the display's number. */
export const OPS = {
  lo: (w, c) => w & 0xff00 | c, hi: (w, c) => w & 0xff | c << 8, x2: (w, c) => w & 0xff00 | c * 2,
  set: (_w, c) => c, w5: (_w, c) => c << 5, w7: (_w, c) => c << 7, w8: (_w, c) => c << 8, wave: (_w, c) => c & 63,
  low4: (w, c) => w & 0xff00 | c & 15, voices: (w, c) => (c < 6 ? c : w),
  sync: (w, c) => w & 0xff00 | c | (c & 64 ? 0x80 : 0), // on also spoils the wave: not used to switch it on
  loop: (w, c) => [w | 0x4000, w & 0xbfff, w & 0x7fff, w | 0x8000][c] ?? w,
};
const list = (text, base = 0) => text.split(/\s+/).map((t) => { const m = /^(\d+):([0-9a-f]+)\.(\w+)$/.exec(t); return [Number(m[1]), base + parseInt(m[2], 16), m[3]]; });
const ENVELOPES = '104:a.lo 105:a.hi 106:b.lo 107:b.hi 108:c.lo 109:c.hi 110:d.lo 111:d.hi';
const SAMPLE = `7:5.lo 65:3.loop 97:3.x2 99:4.hi 100:4.lo 101:1.x2 102:2.x2 103:0.lo`;
const sampler = `${SAMPLE} 94:14.lo 96:13.sync ${ENVELOPES} 112:6.lo 119:13.lo 121:f.w7 122:12.x2 124:11.w8 125:10.w7`;
const extra = `${SAMPLE} 96:b.sync 119:b.lo 121:8.w7 122:a.x2 124:9.w8`;
export function settingsOf({ first = false, kitDump }) {
  const RES = [113, 0x26de], S = M.SAMPLERS, noise = first ? '' : ' 89:7.hi';
  /** By MIDI channel (0-15): [controller, word, op]. Taken from the OS, its slips included (113 of the Clap reaches the Closed HH). */
  const CONTROLLERS = {
    0: list('7:26b9.lo 90:26c6.hi 91:26c7.hi 100:26b1.w5 101:26b2.lo 102:26b3.w5 103:26b4.w5 104:26b6.lo 105:26b7.lo 106:26b5.lo 107:26ba.lo 113:26b8.w5 114:26bb.set 115:26bc.lo 116:26c1.hi 119:26c0.wave 121:26c1.lo 122:26bf.lo'),
    1: list('7:26cb.lo 90:26c6.hi 91:26c7.hi 92:26d2.hi 93:26c3.w5 94:26c8.hi 95:26c9.hi 96:26d5.hi 97:26c5.w5 101:26c6.w5 103:26c7.lo 107:26cd.lo 108:26c2.lo 109:26c8.lo 110:26c9.lo 111:26c4.lo 112:26ca.w5 114:26cc.x2 115:26cf.low4 116:26ce.lo 119:26d1.wave 121:26d2.lo 122:26d0.lo 123:26d4.wave 124:26d5.hi 125:26d3.hi'),
    2: [...list(`${sampler}${noise} 114:7.w5 115:8.hi`, S.ch), [...RES, 'lo']],
    3: [...list(`${sampler}${noise} 114:7.w5 115:8.hi`, S.oh), [...RES, 'lo']],
    ...Object.fromEntries(['cp', 'rm', 'cr', 'rd'].map((k, i) => [4 + i, [...list(`${sampler}${noise} 115:7.lo`, S[k]), [...RES, 'w5']]])),
    8: list(extra, M.EXTRA.x1), 9: list(extra, M.EXTRA.x2),
    10: [...list('7:2780.lo 30:277f.voices'), ...upTo(16).flatMap((i) => [[100 + i, 0x276c + (i >> 1), i & 1 ? 'lo' : 'hi']]),
      ...upTo(4).flatMap((i) => [[14 + i, 0x2774 + i, 'hi'], [18 + i, 0x2774 + i, 'lo']]), ...upTo(4).flatMap((i) => [[22 + i, 0x2778 + (i >> 1), i & 1 ? 'lo' : 'hi'], [26 + i, 0x277a + (i >> 1), i & 1 ? 'lo' : 'hi']])],
    15: [...[0, 1, 3, 4].map((i) => [14 + i, 0x2790 + i, 'lo']), ...upTo(11).map((i) => [19 + i, 0x2795 + i, 'lo']), ...upTo(11).map((i) => [33 + i, 0x2795 + i, 'hi']), ...upTo(15).map((i) => [100 + i, 0x2781 + i, 'lo'])],
  };
  /** What a controller does to kit d; true when something changed. */
  function applyController(d, ch, cc, v) {
    const e = CONTROLLERS[ch]?.find(([n]) => n === cc);
    if (!e) return false;
    const was = M.kitWord(d, e[1]), now = OPS[e[2]](was, v) & 0xffff;
    M.setKitWord(d, e[1], now);
    return now !== was;
  }

  // ------------------------------------------------------------------ the kit's settings
  // page: where the unit shows it, [page number of the OS, line, field] (tests/jomox-alphabase-mk2-emu.test.js reads it there)
  const SPECS = [];
  const FX_CHANNEL = 15;
  const add = (section, group, key, label, shown, addr, kind, page, o = {}) => SPECS.push({ section, group, key: `${section}.${key}`, label, shown, addr, kind: typeof kind === 'string' ? KINDS[kind] : kind, page, ...o });
  const numbers = (n, names = {}) => upTo(n).map((i) => [i, names[i] ?? three(i)]);
  const WAVE_NAMES = ['saw', 'triangle', 'sine', 'rectified sine', 'first half sine', 'second half sine', 'faded sine', 'rectangle'];
  const WAVES = upTo(64).map((i) => [i, i < 16 ? `${three(i)} ${WAVE_NAMES[i >> 1]} ${i & 1 ? '-' : '+'}` : three(i)]);
  const OFF_ON = [[0, 'off'], [1, 'on']];
  const wave = { options: WAVES, help: 'The names are those of the factory set, 000-015' };
  const LFO = 'LFO', VOL = 'Volume', ACC = { help: 'How much louder an accent is; 0: no difference' };
  {
    const k = (group, ...a) => add('kd', group, ...a);
    k('Oscillator', 'tune', 'Tune', 'Tune', 0x26b1, 'w5', [0, 0, 0], { cc: 100, help: 'How far the pitch drops at the start' });
    k('Oscillator', 'pitch', 'Pitch', 'Pitch', 0x26b2, 'lo', [0, 0, 1], { cc: 101 });
    k('Oscillator', 'decay', 'Decay', 'Decay', 0x26b3, 'w5', [0, 0, 2], { cc: 102 });
    k('Oscillator', 'harm', 'Harmonics', 'Harm', 0x26b4, 'w5', [0, 0, 3], { cc: 103 });
    k('Attack', 'attack', 'Attack', 'Attck', 0x26b5, 'lo', [0, 1, 0], { cc: 106 });
    k('Attack', 'pulse', 'Pulse', 'Pulse', 0x26b6, 'lo', [0, 1, 1], { cc: 104 });
    k('Attack', 'noise', 'Noise', 'Noise', 0x26b7, 'lo', [0, 1, 2], { cc: 105 });
    k('Attack', 'metal', 'Metal Noise', 'MetNz', 0x26bc, 'lo', [4, 0, 1], { cc: 115 });
    k('Shape', 'eq', 'EQ', 'EQ', 0x26ba, 'lo', [0, 1, 3], { cc: 107 });
    k('Shape', 'compr', 'Compression', 'Compr', 0x26b8, 'w5', [4, 0, 0], { cc: 113 });
    k('Shape', 'gate', 'Gate Time', 'Gate', 0x26bb, 'lo', [4, 0, 3], { cc: 114 });
    k('Pitch envelope', 'patk', 'Attack', 'PtAtk', 0x26b5, 'hi', [1, 1, 0], { cc: 90 });
    k('Pitch envelope', 'pdec', 'Decay', 'PtDec', 0x26b6, 'hi', [1, 1, 1], { cc: 91 });
    k('Pitch envelope', 'pamt', 'Amount', 'EVAmt', 0x26c1, 'hi', [4, 0, 2], { cc: 116 });
    k(LFO, 'wave', 'Wave', 'LFWav', 0x26c0, 'wave', [4, 1, 0], { cc: 119, ...wave });
    k(LFO, 'rate', 'Rate', 'LFRat', 0x26bf, 'lo', [4, 1, 1], { cc: 122 });
    k(LFO, 'int', 'Intensity', 'LFInt', 0x26c1, 'lo', [4, 1, 2], { cc: 121, help: 'How far it moves the pitch' });
    k(VOL, 'vol', 'Volume', 'Vol', 0x26b9, 'lo', [4, 1, 3], { cc: 7 });
    k(VOL, 'acc', 'Accent', 'Acc', 0x26b9, 'hi', [5, 1, 3], ACC);
  }
  {
    const m = (group, ...a) => add('mb', group, ...a);
    const SCENES = [[0, 'off'], ...upTo(9).map((i) => [i + 1, `${three(i + 1)} ${i < 4 ? 'snare drum' : i < 7 ? 'tom-like' : 'kick drum'}`])];
    m('Membranes', 'scene', 'Scene', 'Scen', 0x26cc, 'hi', [12, 0, 3], { options: SCENES, help: 'Here only the number: turning Scen on the unit is what loads a scene. With a scene the pitch knobs reach less far' });
    for (const n of [1, 2]) {
      const a = 0x26c2 + 2 * (n - 1), c = 0x26c6 + n - 1;
      m('Membranes', `pitch${n}`, `Pitch ${n}`, `Pitc${n}`, a, 'lo', [8, 0, 2 * n - 2], { cc: n === 1 ? 108 : 111 });
      m('Membranes', `damp${n}`, `Dampen ${n}`, n === 1 ? 'Damp1' : 'Dmp2', a + 1, 'w5', [8, 0, 2 * n - 1], { cc: n === 1 ? 93 : 97 });
      m('Membranes', `cupl${n}`, `Coupling ${n} to ${3 - n}`, `Cupl${n}`, c, 'lo', [8, 1, n - 1], { cc: n === 1 ? 101 : 103 });
    }
    m('Noise', 'noise', 'Noise', 'Noise', 0x26c8, 'lo', [8, 1, 2], { cc: 109 });
    m('Noise', 'decay', 'Decay', 'Decy', 0x26c9, 'lo', [8, 1, 3], { cc: 110 });
    m('Noise', 'filter', 'Noise Filter', 'NzFil', 0x26ca, 'w5', [12, 0, 0], { cc: 112 });
    m('Noise', 'metal1', 'Metal Noise 1', 'MtNz1', 0x26cd, 'lo', [12, 0, 1], { cc: 107 });
    m('Noise', 'metal2', 'Metal Noise 2', 'MtNz2', 0x26ce, 'lo', [13, 0, 1], { cc: 116 });
    m('Noise', 'shape', 'Noise Shape', 'NzShp', 0x26cf, { ...KINDS.lo, max: 12 }, [12, 0, 2], { cc: 115, help: 'Works on Metal Noise 1: low is very high, high is a longer tone' });
    m('Noise', 'gate', 'Gate Time', 'Gate', 0x26cc, 'lo', [13, 0, 3], { cc: 114 });
    for (const n of [1, 2]) {
      const g = `Envelope ${n}`, w = 0x26c6 + 2 * (n - 1), l = `LFO ${n}`, x = 0x26d0 + 3 * (n - 1), p = n === 1 ? 12 : 13;
      m(g, `atk${n}`, 'Attack', `P${n}Atk`, w, 'hi', [9, 1, 2 * n - 2], { cc: n === 1 ? 90 : 94 });
      m(g, `dec${n}`, 'Decay', n === 1 ? 'P1Dec' : 'P2Dc', w + 1, 'hi', [9, 1, 2 * n - 1], { cc: n === 1 ? 91 : 95 });
      m(g, `amt${n}`, 'Amount', `E${n}Amt`, x + 2, 'hi', [13, 0, 2 * n - 2], { cc: n === 1 ? 92 : 96, help: `Moves Pitch ${n}` });
      m(l, `wave${n}`, 'Wave', `L${n}Wav`, x + 1, 'wave', [p, 1, 0], { cc: n === 1 ? 119 : 123, ...wave });
      m(l, `rate${n}`, 'Rate', `L${n}Rat`, x, 'lo', [p, 1, 1], { cc: n === 1 ? 122 : 125 });
      m(l, `int${n}`, 'Intensity', `L${n}Int`, x + 2, 'lo', [p, 1, 2], { cc: n === 1 ? 121 : 124, help: `How far it moves Pitch ${n}` });
    }
    m(VOL, 'vol', 'Volume', 'Vol', 0x26cb, 'lo', [12, 1, 3], { cc: 7 });
    m(VOL, 'acc', 'Accent', 'Acc', 0x26cb, 'hi', [13, 1, 3], ACC);
  }
  const RATE = { format: (v) => (v < 128 ? `S${three(v)}` : three(v - 128)), parse: (t) => { const m = /^\s*(s?)\s*(\d+)\s*$/i.exec(t), n = m ? Number(m[2]) : -1; return n < 0 || n > 127 ? null : m[1] ? n : n + 128; }, help: 'S: follows the tempo; without S it runs free' };
  const LAST_SAMPLE = 500;
  function sampleSpecs(s, a, p, isExtra) {
    add(s, 'Sample', 'sample', 'Sample', 'Samp', a, { ...KINDS.whole, max: LAST_SAMPLE }, [p, 0, 3], { cc: 103, control: 'list', options: numbers(LAST_SAMPLE + 1, isExtra ? { 0: 'RAM1', 1: 'RAM2' } : { 0: '000 no sample' }), help: isExtra ? 'RAM1 and RAM2: what X1 and X2 recorded last' : '000: only the metal noise sounds. The unit goes up to the last sample it holds' });
    add(s, 'Sample', 'pitch', 'Pitch', 'Pitch', a + 4, 'lo', [p, 0, 0], { cc: 100, help: 'In semitones; 55: as recorded' });
    add(s, 'Sample', 'cents', 'Cents', 'Cents', a + 4, 'hi', [p + 1, 0, 0], { cc: 99, help: '100 is one semitone' });
    add(s, 'Sample', 'start', 'Start', 'Start', a + 1, 'half', [p, 0, 1], { cc: 101 });
    add(s, 'Sample', 'stop', 'Stop', 'Stop', a + 2, 'half', [p, 0, 2], { cc: 102 });
    add(s, 'Sample', 'loopon', 'Loop On', 'LopOn', a + 3, flagKind(0x4000, 0), [p + 1, 0, 2], { options: OFF_ON, control: 'switch', cc: 65, text: ['000', '128'] });
    add(s, 'Sample', 'loop', 'Loop', 'Loop', a + 3, 'half', [p + 1, 0, 1], { cc: 97, help: 'Where the loop starts' });
    add(s, 'Sample', 'reverse', 'Reverse', 'Revr', a + 3, flagKind(0x8000), [p + 1, 0, 3], { options: OFF_ON, control: 'switch', cc: 65, text: ['000', '128'] });
  }
  const LFO_SYNC = { options: OFF_ON, control: 'switch', cc: 96, text: ['000', '128'], help: 'on: the wave starts again with every hit' };
  Object.entries(M.SAMPLERS).forEach(([s, a], i) => {
    const p = 16 + 8 * i, f = p + 4, hat = i < 2;
    sampleSpecs(s, a, p, false);
    ['Attack', 'Decay', 'Sustain', 'Release'].forEach((l, n) => add(s, 'Volume envelope', `v${n}`, l, ['VCAtt', 'VCDec', 'VCSus', 'VRel'][n], a + 10 + n, 'lo', [p, 1, n], { cc: 104 + 2 * n }));
    ['Attack', 'Decay', 'Sustain', 'Release'].forEach((l, n) => add(s, 'Filter envelope', `f${n}`, l, ['FiAtt', 'FiDec', 'FiSus', 'FRel'][n], a + 10 + n, 'hi', [p + 1, 1, n], { cc: 105 + 2 * n }));
    add(s, 'Filter', 'rout', 'Routing', 'Rout', a + 9, { ...KINDS.whole, max: hat ? 1 : 3 }, [f, 0, 3], { cc: 116, options: (hat ? ['000 no filter, no metal noise', '001 filter'] : ['000 no filter, no metal noise', '001 low pass', '002 high pass', '003 band pass']).map((t, v) => [v, t]) });
    add(s, 'Filter', 'cut', hat ? 'Low Pass Cutoff' : 'Cutoff', hat ? 'LPCut' : 'Cutof', a + 6, 'lo', [f, 0, 0], { cc: 112 });
    if (hat) add(s, 'Filter', 'hpcut', 'High Pass Cutoff', 'HPCut', a + 7, first ? 'w5' : 'lo', [f, 0, 1], { cc: 114 });
    if (hat) add(s, 'Filter', 'res', 'Resonance', 'Res', a + 8, 'lo', [f, 0, 2], { cc: 113 });
    else add(s, 'Filter', 'res', 'Resonance', 'Res', a + 8, 'w5', [f, 0, 1], { cc: 113 });
    add(s, 'Filter', 'env', 'Envelope Amount', 'EVAmt', hat ? a + 8 : a + 7, hat ? 'hi' : first ? { ...KINDS.whole, max: 127 } : 'lo', hat ? [f + 1, 0, first ? 2 : 1] : [f, 0, 2], { cc: 115 });
    add(s, 'Noise', 'metal', 'Metal Noise', 'MtNz', a + 20, 'lo', [f + 1, 0, 3], { cc: 94, help: 'Heard with Routing over 000' });
    if (!first) add(s, 'Noise', 'nzvol', 'Noise Volume', 'NzVol', a + 7, 'hi', [f + 1, 0, 2], { cc: 89 });
    add(s, LFO, 'wave', 'Wave', 'LFWav', a + 19, 'wave', [f, 1, 0], { cc: 119, ...wave });
    add(s, LFO, 'sync', 'Sync', 'LFsyn', a + 19, flagKind(0x80), [f + 1, 1, 0], LFO_SYNC);
    add(s, LFO, 'rate', 'Rate', 'LFRat', a + 18, 'rate', [f, 1, 1], { cc: 122, ...RATE });
    add(s, LFO, 'tune', 'Tune', 'LFTun', a + 15, 'w7', [f, 1, 2], { cc: 121, help: 'How far it moves the pitch' });
    add(s, LFO, 'lcut', 'Cutoff', 'LFcut', a + 16, 'w7', [f + 1, 1, 2], { cc: 125, help: 'How far it moves the filter' });
    add(s, LFO, 'vca', 'Volume', 'LFVCA', a + 17, 'lo', [f + 1, 1, 1], { cc: 124, help: 'How far it moves the volume' });
    add(s, VOL, 'vol', 'Volume', 'Vol', a + 5, 'lo', [f, 1, 3], { cc: 7 });
    add(s, VOL, 'acc', 'Accent', 'Acc', a + 5, 'hi', [f + 1, 1, 3], ACC);
  });
  Object.entries(M.EXTRA).forEach(([s, a], i) => {
    const p = 64 + 8 * i;
    sampleSpecs(s, a, p, true);
    if (s === 'x1') add(s, 'Input', 'mono', 'X Input Mono', 'XinMo', a + 3, flagKind(0x800), null, { options: OFF_ON, help: 'For recording X1 and X2: on mixes both inputs. Shift and Step 9 on the unit' });
    // the pages of the Mk II print these under the names of the other instruments' envelopes, or not at all
    add(s, LFO, 'wave', 'Wave', 'LFWav', a + 11, 'wave', [p, 1, 0], { cc: 119, ...wave });
    add(s, LFO, 'sync', 'Sync', 'LFsyn', a + 11, flagKind(0x80), [p + 1, 1, 0], { ...LFO_SYNC, text: ['000', '001'] });
    add(s, LFO, 'rate', 'Rate', 'LFRat', a + 10, 'rate', [p, 1, 1], { cc: 122, ...RATE });
    add(s, LFO, 'tune', 'Tune', 'LFTun', a + 8, 'w7', [p, 1, 2], { cc: 121, help: 'How far it moves the pitch' });
    add(s, LFO, 'vca', 'Volume', 'LFVCA', a + 9, 'lo', [p + 1, 1, 1], { cc: 124, help: 'How far it moves the volume' });
    add(s, VOL, 'vol', 'Volume', 'Vol', a + 5, 'lo', [p, 1, 3], { cc: 7 });
    add(s, VOL, 'acc', 'Accent', 'Acc', a + 5, 'hi', [p + 1, 1, 3], ACC);
  });
  {
    const f = (group, ...a) => add('fm', group, ...a), half = (i) => (i & 1 ? 'lo' : 'hi');
    const PAGES = { 0: [80, 0, 0], 1: [80, 1, 1], 2: [84, 0, 2], 3: [84, 1, 3], 4: [80, 0, 1], 5: [80, 0, 2], 6: [80, 0, 3], 7: [80, 1, 0], 8: [80, 1, 2], 9: [80, 1, 3], 10: [84, 0, 0], 11: [84, 0, 1], 12: [84, 0, 3], 13: [84, 1, 0], 14: [84, 1, 1], 15: [84, 1, 2] };
    const AMOUNTS = ['FM1-2', 'FM1-3', 'F1-4', 'FM2-1', 'FM2-3', 'F2-4', 'FM3-1', 'FM3-2', 'F3-4', 'FM4-1', 'FM4-2', 'FM4-3'];
    upTo(4).forEach((i) => {
      const g = `Operator ${i + 1}`, p = [i < 2 ? 81 : 85, i & 1];
      f(g, `freq${i + 1}`, 'Frequency', i === 3 ? 'S4fr' : `S${i + 1}frq`, 0x276c + (i >> 1), half(i), PAGES[i], { cc: 100 + i });
      f(g, `atk${i + 1}`, 'Attack', `EG${i + 1}At`, 0x2774 + i, 'hi', [...p, 0], { cc: 14 + i });
      f(g, `rel${i + 1}`, 'Release', `EG${i + 1}Rl`, 0x2774 + i, 'lo', [...p, 1], { cc: 18 + i });
      f(g, `amt${i + 1}`, 'Level', `S${i + 1}Amt`, 0x2778 + (i >> 1), half(i), [...p, 2], { cc: 22 + i, help: 'How loud it is heard; 0: only what it does to the others' });
      f(g, `mod${i + 1}`, 'Modulation', `S${i + 1}FM`, 0x277a + (i >> 1), half(i), [...p, 3], { cc: 26 + i, help: 'How far the envelope moves its frequency' });
    });
    AMOUNTS.forEach((shown, i) => { const [a, b] = [Number(shown.at(-3)), Number(shown.at(-1))]; f('Modulation', `m${a}${b}`, `${a} to ${b}`, shown, 0x276e + (i >> 1), half(i), PAGES[i + 4], { cc: 104 + i, help: `How far operator ${a} bends operator ${b}` }); });
    upTo(6).forEach((i) => f('Chord', `chord${i + 1}`, `Note ${i + 1}`, null, 0x277c + (i >> 1), half(i), null, { control: 'number', help: 'In semitones, 0 is C1. Voices says how many of the six notes sound. Notes played on channel 11 are written here by the unit' }));
    f('Chord', 'voices', 'Voices', 'FMvoi', 0x277f, { ...KINDS.whole, max: 5 }, [100, 1, 2], { cc: 30, options: upTo(6).map((i) => [i, three(i + 1)]) });
    f(VOL, 'vol', 'Volume', 'FVol', 0x2780, 'lo', [100, 1, 3], { cc: 7 });
    f(VOL, 'spatial', 'Spatial', 'FMspa', 0x2780, 'hi', [100, 1, 1], { help: 'Spreads the four operators left and right' });
  }
  {
    const x = (group, key, label, shown, addr, kind, page, o) => add('fx', group, key, label, shown, addr, kind, page, { ch: FX_CHANNEL, ...o });
    [['room', 'Room Size', 'RomSz'], ['low', 'Low Pass', 'LoFrq'], ['high', 'High Pass', 'HiFrq'], ['rlev', 'Level', 'RevL']].forEach(([k, l, s], i) => x('Reverb', k, l, s, 0x2781 + i, 'lo', [88, 0, i], { cc: 100 + i }));
    const TIMES = { 1: '1/4', 2: '1/8', 3: '1/8 T', 4: '1/16', 6: '1/16 T', 7: '1/4 dotted', 8: '1/4 T', 10: '1/8 T' };
    x('Delay', 'time', 'Time', 'DTime', 0x2790, { ...KINDS.lo, max: 140 }, [89, 0, 0], { cc: 14, options: [...upTo(13).map((i) => [128 + i, `S${String(i).padStart(2, '0')}${TIMES[i] ? ` ${TIMES[i]}` : ''}`]), ...numbers(128)], help: 'S: in steps of the tempo. S00 shows as 000 on the unit' });
    x('Delay', 'feedback', 'Feedback', 'Feedb', 0x2791, 'lo', [89, 0, 1], { cc: 15 });
    x('Delay', 'spatial', 'Spatial', 'Spatl', 0x2793, 'lo', [89, 0, 2], { cc: 17, help: '0: in the middle' });
    x('Delay', 'dlev', 'Level', 'DelL', 0x2794, 'lo', [89, 0, 3], { cc: 18 });
    INSTRUMENTS.forEach(({ key, label, short }, i) => {
      const place = (p) => (i < 4 ? [p, 1, i] : [p + 4, i < 8 ? 0 : 1, i % 4]), last = i === 3 || i === 7;
      x('Reverb sends', `rev.${key}`, label, last ? `${short}rv` : `${short}rev`, 0x2785 + i, 'lo', place(88), { cc: 104 + i });
      x('Delay sends', `del.${key}`, label, last ? `${short}dl` : `${short}del`, 0x2795 + i, 'lo', place(89), { cc: 19 + i });
    });
    INSTRUMENTS.forEach(({ key, label }, i) => {
      const wide = i < 8, page = i === 0 && !first ? null : i < 8 ? [96, i >> 2, i & 3] : i === 10 ? [100, 1, 0] : [100, 0, i - 8];
      x('Pan', `pan.${key}`, label, ['OH', 'RD'].includes(INSTRUMENTS[i].short) ? `${INSTRUMENTS[i].short}pn` : `${INSTRUMENTS[i].short}pan`, 0x2795 + i, wide ? 'halfHi' : 'hi', page, { cc: 33 + i, help: i > 7 ? '63: the middle' : i || first ? '63.5: the middle' : '63.5: the middle. Not on the display' });
    });
  }
  const DISPLAY = (p) => [p.help, p.shown && p.page && p.shown !== p.label ? `${p.shown} on the display` : null].filter(Boolean).join('. ') || undefined;
  const channelOf = (p) => p.ch ?? INSTRUMENTS.findIndex((i) => i.key === p.section);
  /** The controller that makes exactly value v of setting p in the unit, whatever it holds now; null: only the whole kit does. */
  function controllerFor(p, d) {
    const now = M.kitWord(d, p.addr), ch = channelOf(p), v = p.kind.read(now);
    const max = p.kind.max, others = [p.kind.min, max, Math.min(max, v ^ 1)].filter((x) => x !== v).map((x) => p.kind.write(now, x) & 0xffff);
    for (const [cc, addr, op] of CONTROLLERS[ch] ?? []) {
      if (addr !== p.addr) continue;
      for (let c = 0; c < 128; c++) if ((OPS[op](now, c) & 0xffff) === now && others.every((w) => (OPS[op](w, c) & 0xffff) === now)) return [0xb0 | ch, cc, c];
    }
    return null;
  }
  const wholeKit = (d) => Object.assign([kitDump(d)], { sendKey: 'kit:all' });
  const KIT_SPECS = SPECS;
  const KIT_PARAMS = SPECS.map((p) => {
    const { kind, addr, shown, page, cc, ch, text, ...rest } = p;
    return { min: kind.min, max: kind.max, ...(kind.format && !p.options ? { format: kind.format, parse: kind.parse } : {}), ...rest, help: DISPLAY(p), offset: at(addr), size: 2,
      get: (d) => kind.read(M.kitWord(d, addr)), set: (d, v) => M.setKitWord(d, addr, kind.write(M.kitWord(d, addr), v) & 0xffff),
      send: (_v, _ctx, d) => { const m = controllerFor(p, d); return m ? [m] : wholeKit(d); } };
  });
  const KIT_SECTIONS = [...INSTRUMENTS.map(({ key, label }) => ({ key, label })), { key: 'fx', label: 'Effects, pan' }];
  /** The cards in an order that is right for every instrument: the sound itself, its envelopes and filter, then LFO and volume. */
  const groupsOf = [...new Set(SPECS.map((p) => p.group))], LATER = ['Noise', LFO, VOL];
  const KIT_LAYOUT = [...groupsOf.filter((g) => !LATER.includes(g)), ...LATER.filter((g) => groupsOf.includes(g))].map((group) => ({ group }));
  const KIT_INFO = Object.fromEntries(KIT_LAYOUT.map(({ group }) => [group, { envelope: false }]));

  /** A knob turned on the unit, as it sends it (its TxCC): the setting and the display's number. true when something changed. */
  function takeFromUnit(d, ch, cc, c) {
    if (ch === 10 && cc === 112) return false; // F3-4 is sent as 0, whatever it is
    const hits = SPECS.filter((p) => p.cc === cc && channelOf(p) === ch);
    if (!hits.length) return false;
    let p = hits[0], v = c;
    if (cc === 65) { p = hits[c >> 1]; if (!p) return false; v = c & 1; }
    if (cc === 96 && p.shown === 'LFsyn') v = c >> 6;
    const n = p.kind.max === 511 ? 8 : p.kind.max === 255 ? 2 : 1, was = M.kitWord(d, p.addr), old = p.kind.read(was);
    if (Math.floor(old / n) === v) return false;
    v = Math.min(p.kind.max, v * n);
    M.setKitWord(d, p.addr, p.kind.write(was, v) & 0xffff);
    return true;
  }

  // ------------------------------------------------------------------ a pattern
  /** Roll and flam: when the extra hits of a step sound, in twelfths of a step after it (bit n), from the OS (C525h). */
  const ROLL_HITS = '2 4 8 10 20 40 80 100 200 400 42 82 102 202 402 44 84 104 204 404 48 88 108 208 408 808 222 444 888 92 124 248 490 292 494 4a4 8a2 244 295 495 455 855 555 aaa e 1c 38 70 1c0 f 1e 3c 78 fc 1f8 3f0 3f8 50e 1a8 fff'.split(' ').map((x) => parseInt(x, 16));
  const rollText = (m) => upTo(12).map((n) => (n === 0 || m >> n & 1 ? 'x' : '-')).join('');
  /** What the (first) Edit Lock of a step can hold: the instrument's controllers, by the names on this editor's pages. */
  const LOCKS = INSTRUMENTS.map(({ key }, i) => {
    const seen = new Map();
    for (const p of SPECS) if (p.section === key && p.cc !== undefined && channelOf(p) === i && !seen.has(p.cc)) seen.set(p.cc, p.cc === 65 ? 'Loop On / Reverse' : p.cc === 96 ? 'LFO Sync' : `${p.group === p.label ? '' : `${p.group} `}${p.label}`);
    return [...seen].map(([cc, label]) => ({ cc, label }));
  });
  const inWord = (i, shift, bits) => ({ get: (d) => M.word(d, i) >> shift & (1 << bits) - 1, set: (d, v) => { const m = (1 << bits) - 1; M.setWord(d, i, M.word(d, i) & ~(m << shift) & 0xffff | (v & m) << shift); }, offset: 2 * i, size: 2 });
  const NO_YES = [[0, '-'], [1, 'on']];
  const KEEP = 'pattern';
  const PATTERN_SECTIONS = [...INSTRUMENTS.map(({ key, label }) => ({ key: `t.${key}`, label })), { key: KEEP, label: 'Pattern' }];
  const LOCK = first ? 'P-Lock' : 'Edit Lock', TRACK_CARDS = ['Steps', LOCK];
  const PATTERN_PARAMS = [
    ...INSTRUMENTS.flatMap(({ key, label }, i) => {
      const section = `t.${key}`, locks = LOCKS[i], other = locks.length + 1, steps = (f) => upTo(STEPS).map((k) => f(k, M.stepAt(k, i)));
      const one = (k, g, name, group, o) => ({ section, group, key: `${key}.${name}${k + 1}`, label: `Step ${k + 1}${g ? ` ${g}` : ''}`, ...o });
      return [
        { section, group: 'Track', key: `${key}.last`, label: 'Last Step', min: 1, max: STEPS, control: 'number', ...inWord(M.TRACK(i), 0, 6), get: (d) => M.lastOf(d, i), set: (d, v) => M.setLast(d, i, v), help: 'Each track goes round on its own' },
        { section, group: 'Track', key: `${key}.shuffle`, label: 'Shuffle', min: 0, max: 11, control: 'number', ...inWord(M.TRACK(i), 12, 4), format: three, parse: num, help: 'How late every second step comes' },
        { section, group: 'Track', key: `${key}.rolls`, label: 'Roll/Flam', control: 'list', options: ROLL_HITS.map((m, n) => [n, `${three(n)} ${rollText(m)}`]), ...inWord(M.TRACK(i), 6, 6), help: 'What the steps marked Roll do: twelve parts of a step, x is a hit' },
        ...steps((k, w) => one(k, '', 'on', 'Steps', { ...inWord(w, 15, 1), options: NO_YES })),
        ...steps((k, w) => one(k, 'Accent', 'acc', 'Steps', { ...inWord(w, 7, 1), options: NO_YES })),
        ...steps((k, w) => one(k, 'Roll', 'roll', 'Steps', { ...inWord(w, 6, 1), options: NO_YES })),
        ...steps((k, w) => one(k, 'Pitch', 'pitch', 'Steps', { ...inWord(w, 8, 7), min: 0, max: M.MAX_PITCH, format: (v) => (v ? `+${v}` : '0'), parse: (t) => num(String(t).replace('+', '')) })),
        ...steps((k, w) => one(k, 'Setting', 'lock', LOCK, {
          offset: 2 * w + 2, size: 2, options: [[0, '-'], ...locks.map(({ label: l }, n) => [n + 1, l]), [other, 'another controller']],
          get: (d) => { const v = M.word(d, w + 1); if (!(v & M.LOCKED)) return 0; const n = locks.findIndex((x) => x.cc === (v >> 8 & 127)); return n < 0 ? other : n + 1; },
          set: (d, v) => { const now = M.word(d, w + 1); if (v === other) return; M.setWord(d, w + 1, v ? M.LOCKED | locks[v - 1].cc << 8 | now & 127 : 0); },
        })),
        ...steps((k, w) => one(k, 'Value', 'lockv', LOCK, { ...inWord(w + 1, 0, 7), min: 0, max: 127 })),
      ].map((p) => ({ ...p, trackLabel: label }));
    }),
    { section: KEEP, group: 'Pattern', key: 'scale', label: 'Scale', ...inWord(M.SCALE, 0, first ? 16 : 2), options: M.SCALES.map((x, n) => [n, x.label]), help: 'The length of a step' },
    ...(first ? [] : [{ section: KEEP, group: 'Pattern', key: 'kit', label: 'Kit', ...inWord(M.SCALE, 8, 8), options: numbers(128), dynamic: (_d, ctx) => ({ options: upTo(128).map((n) => [n, kitText(ctx, n)]) }), help: 'The kit that comes with the pattern: a single kit, or a multi kit in Multi mode' }]),
    { section: KEEP, group: 'Pattern', key: 'chain', label: 'Chain', ...inWord(M.CHAIN, 0, 16), options: upTo(16).map((n) => [n, n ? `and the next ${n}` : 'this pattern only']), help: 'With CHAIN lit on the unit' },
    { section: KEEP, group: 'Pattern', key: 'tempo', label: 'Tempo', ...inWord(M.TEMPO, 0, 16), min: 220, max: 3000, control: 'number', format: (v) => (v / 10).toFixed(1), parse: (t) => { const x = num(t); return x === null ? null : Math.round(x * 10); }, help: 'Stored with the pattern; this OS keeps its own tempo and does not use it' },
  ].map(({ trackLabel, ...p }) => p);
  function kitText(ctx, n) { const d = ctx && M.stateOf(ctx).kits.get(n); return `${three(n)}${d ? ` ${M.nameOf(d)}` : ''}`; }
  const PATTERN_LAYOUT = ['Track', ...TRACK_CARDS, 'Pattern'].map((group) => ({ group, ...(TRACK_CARDS.includes(group) ? { wide: true } : {}) }));
  const PATTERN_INFO = {
    Steps: { note: 'Whether the step plays, with an accent, with the track\'s Roll/Flam, and how many semitones higher. Pitch is heard with SEQ lit on the unit.', steps: { lanes: { '': 'Plays' } } },
    [LOCK]: { note: `One setting of the instrument that changes on this step, and its value 0-127 as a controller sends it. Heard with SEQ lit.${first ? '' : ' Locks 2 and 3 of a step stay on the unit: no message carries them.'}`, steps: { lanes: { Setting: 'Setting', Value: 'Value' } } },
  };
  return { CONTROLLERS, applyController, controllerFor, wholeKit, KIT_SPECS, KIT_PARAMS, KIT_SECTIONS, KIT_LAYOUT, KIT_INFO, takeFromUnit, ROLL_HITS, LOCKS, PATTERN_SECTIONS, PATTERN_PARAMS, kitText, PATTERN_LAYOUT, PATTERN_INFO };
}
export const { CONTROLLERS, applyController, controllerFor, wholeKit, KIT_SPECS, KIT_PARAMS, KIT_SECTIONS, KIT_LAYOUT, KIT_INFO, takeFromUnit, ROLL_HITS, LOCKS, PATTERN_SECTIONS, PATTERN_PARAMS, kitText, PATTERN_LAYOUT, PATTERN_INFO } = settingsOf({ kitDump: M.kitDump });
