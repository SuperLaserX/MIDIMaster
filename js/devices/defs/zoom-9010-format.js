// Zoom 9010: effects, patches and messages, read from its own software A00 (docs/devices/zoom-9010.md).
// Every range, value text and starting value is what the unit's own pages show.
import { to7, from7 } from './zoom-9050-format.js';

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** '0.3..5.0/0.1 5.5' -> ['0.3', '0.4', ... '5.0', '5.5'], each with the unit. */
function ramp(text, unit = '') {
  return text.split(' ').flatMap((part) => {
    const m = part.match(/^(\S+)\.\.(\S+)\/(\S+)$/); if (!m) return [part + unit];
    const dec = (m[1].split('.')[1] || '').length, k = 10 ** Math.max(dec, (m[3].split('.')[1] || '').length), a = Math.round(m[1] * k), s = Math.round(m[3] * k);
    return seq(Math.round((m[2] * k - a) / s) + 1, (i) => ((a + i * s) / k).toFixed(dec) + unit);
  });
}
export const TEXTS = {
  rt: ramp('0.3..5.0/0.1 5.5..10.0/0.5 11.0..20.0/1.0 25.0 30.0', ' s'), // reverb times; class A stops at 10.0 s
  lfo: ramp('0.05..1.00/0.05 1.10..9.90/0.10 10.0..15.0/1.0', ' Hz'),
  mdly: ramp('0.05..5.00/0.05 5.10..9.90/0.10 10.0..99.0/1.0', ' ms'),
  mix: ramp('0.0..15.0/0.1 16.0..99.0/1.0', ' ms'),
  hz: ramp('16..22/2 25..31/3 35..50/5 56 63 71 80..100/10 112 125 140..200/20 224 250 280 315 355 400..500/50 560 630 710 800..1000/100 1120 1250 1400..2000/200 2240 2500 2800 3150 3550 4000..5000/500 5600 6300 7100 8000', ' Hz'),
  q: ramp('0.5..2.0/0.1'),
  c10: ramp('1..10/1'),
  sync: ['Off', ...ramp('0..345/15', ' deg')],
  xdly: ['Off', ...ramp('1..700/1', ' ms')], xtap: ['Off', ...ramp('1..200/1', ' %')],
  onoff: ['Off', 'On'], phase: ['Invert', 'Non inverted'], mode: ['Mono', 'Stereo'], voices: ['4', '8', '12', '16', '20', '24', '28', '32', '36'], box: ['Compact', 'Combo', 'Stack'],
};
TEXTS.rtA = TEXTS.rt.slice(0, 58); TEXTS.hzLo = TEXTS.hz.slice(0, 37); TEXTS.hzHi = TEXTS.hz.slice(24);
/** An effect: its settings as 'label on the display | values | bits | starting value'. Values: a list of TEXTS, or 'low..high unit'. */
function E(name, text) {
  let at = 48;
  return { name, params: text.split('; ').map((s) => {
    const [label, kind, bits, def] = s.split(' | '), r = kind.match(/^(-?\d+)\.\.(-?\d+)(?: (\S+))?$/), p = { label, kind, bits: +bits, def: +def, at };
    at += p.bits; if (r) Object.assign(p, { min: +r[1], max: +r[2], unit: r[3] || '' }); else Object.assign(p, { list: TEXTS[kind], min: 0, max: TEXTS[kind].length - 1 });
    return p;
  }) };
}
/** The effects of the four slot classes, in the order of their numbers. */
export const CLASSES = {
  A: [
    E('THRU', 'Output | 0..200 % | 8 | 100'),
    E('REVERB A', 'Rev Time | rtA | 6 | 11; Pre Dly | 0..125 ms | 7 | 36; Attack | 0..100 | 7 | 0; Hi Cut | 0..10 | 7 | 4; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 20; Direct | 0..100 % | 7 | 100'),
    E('E/REFLECTION A', 'Tap Width | 0..100 | 7 | 35; Tap Angle | -10..10 | 5 | 5; Pre Dly | 0..125 ms | 7 | 27; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 31; Direct | 0..100 % | 7 | 100'),
    E('ECHO A', 'Delay | 1..490 ms | 9 | 250; Feedback | 0..99 % | 7 | 15; Hi Damp | 0..10 | 4 | 2; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 35; Direct | 0..100 % | 7 | 100'),
    E('CHORUS A', 'Mod Depth | 0..100 % | 7 | 31; Effect | 0..100 % | 7 | 35; Direct | 0..100 % | 7 | 100'),
    E('FLANGER A', 'Mod Frq | lfo | 7 | 4; Mod Dep | 0..100 % | 7 | 25; Mod Dly | mdly | 8 | 0; Feedback | -99..99 % | 8 | 62; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 60; Direct | 0..100 % | 7 | 100'),
    E('PHASER A', 'Mod Frq | lfo | 8 | 9; Mod Dep | 0..100 % | 8 | 50; Peak | 0..100 | 8 | 75; Effect | 0..100 % | 8 | 100; Direct | 0..100 % | 8 | 100'),
    E('PITCH SHIFTER A', 'Pitch | -12..12 | 5 | -12; Fine | -50..50 | 7 | 0; Effect | 0..100 % | 7 | 60; Direct | 0..100 % | 7 | 100'),
    E('AUTO WAH', 'Sense | 0..100 | 7 | 100; Range | 0..100 | 7 | 45; Manual | 0..100 | 7 | 33; Effect | 0..100 % | 7 | 100; Direct | 0..100 % | 7 | 75'),
    E('EQUALIZER A', 'Lo EQ F | hzLo | 8 | 18; Lo EQ Q | q | 8 | 0; Lo EQ G | -12..12 dB | 8 | 0; Hi EQ F | hzHi | 8 | 16; Hi EQ Q | q | 8 | 0; Hi EQ G | -12..12 dB | 8 | 0; Output | 0..100 % | 8 | 100'),
    E('ENHANCER', 'Depth | -10..10 | 5 | 10; Character | c10 | 4 | 9; Output | 0..200 % | 8 | 100'),
    E('NOISE GATE', 'Threshold | 0..100 | 7 | 50; Hold | 0..100 | 7 | 0; Attack | 0..100 | 7 | 0; Release | 0..100 | 7 | 33; Depth | 0..100 % | 7 | 100; Output | 0..200 % | 8 | 100'),
    E('DISTORTION', 'Distortion | 1..100 | 8 | 100; Pre EQ | 0..10 | 8 | 10; Hi EQ | 0..100 | 8 | 25; Lo EQ | 0..100 | 8 | 25; Output | 0..200 % | 8 | 50'),
    E('AMP.SIMULATOR', 'BPF F | hz | 8 | 38; BPF Q | q | 8 | 0; BPF G | -12..12 dB | 8 | -12; Enclosure | box | 8 | 2; Character | 0..100 | 8 | 91; Output | 0..200 % | 8 | 75'),
    E('COMPRESSOR', 'Sense | 0..100 | 8 | 75; Attack | 0..10 | 8 | 5; AttackClip | 0..10 | 8 | 5; Output | 0..200 % | 8 | 75'),
    E('LIMITER', 'Threshold | 0..100 | 8 | 50; Release | 0..100 | 8 | 50; Output | 0..200 % | 8 | 100'),
  ],
  B: [
    E('THRU', 'L-Output | 0..200 % | 8 | 100; R-Output | 0..200 % | 8 | 100'),
    E('REVERB1 B', 'Rev Time | rt | 8 | 14; Pre Dly | 0..300 ms | 9 | 38; E/R Lvl | 0..100 % | 7 | 94; E/R Dly | 0..300 ms | 9 | 38; Hi Damp | 0..10 | 7 | 2; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 40; Direct | 0..100 % | 7 | 100'),
    E('REVERB2 B', 'Rev Time | rt | 8 | 32; Pre Dly | 0..300 ms | 9 | 59; E/R Lvl | 0..100 % | 7 | 75; E/R Dly | 0..300 ms | 9 | 75; Hi Damp | 0..10 | 7 | 3; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 40; Direct | 0..100 % | 7 | 100'),
    E('E/REFLECTION1 B', 'Tap Width | 0..100 | 7 | 63; Tap Angle | -10..10 | 5 | 3; Pre Dly | 0..200 ms | 8 | 37; Hi Cut | 0..10 | 4 | 3; Density | 0..10 | 4 | 4; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 40; Direct | 0..100 % | 7 | 100'),
    E('E/REFLECTION2 B', 'Tap Width | 0..100 | 7 | 48; Tap Angle | -10..10 | 5 | -3; Pre Dly | 0..200 ms | 8 | 59; Hi Cut | 0..10 | 4 | 3; Density | 0..10 | 4 | 5; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 40; Direct | 0..100 % | 7 | 100'),
    E('GATE REVERB', 'Threshold | 0..100 | 7 | 25; Hold | 0..100 | 7 | 8; Attack | 0..100 | 7 | 0; Smoothing | 0..100 | 7 | 65; Rev Time | rt | 7 | 7; Pre Dly | 0..300 ms | 9 | 12; Hi Damp | 0..10 | 4 | 3; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 56; Direct | 0..100 % | 7 | 100'),
    E('ECHO B', 'Delay | 1..990 ms | 10 | 250; Feedback | 0..99 % | 7 | 33; L-1stDly | 1..990 ms | 10 | 125; R-1stDly | 1..990 ms | 10 | 250; Hi Damp | 0..10 | 4 | 1; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 48; Direct | 0..100 % | 7 | 100'),
    E('CHORUS B', 'Mod Depth | 0..100 % | 7 | 50; Effect | 0..100 % | 7 | 80; Direct | 0..100 % | 7 | 100'),
    E('MOD CHORUS', 'Mod Depth | 0..100 % | 7 | 58; Bend | -100..100 % | 8 | 33; Smoothing | 0..100 | 7 | 53; Sense | 0..100 | 7 | 77; Trig Mask | 0..100 | 7 | 55; Effect | 0..100 % | 7 | 95; Direct | 0..100 % | 7 | 100'),
    E('FLANGER B', 'L-ModFrq | lfo | 7 | 0; L-ModDep | 0..100 % | 7 | 90; L-ModDly | mdly | 8 | 59; L-FB | -99..99 % | 8 | -20; R-ModFrq | lfo | 7 | 2; R-ModDep | 0..100 % | 7 | 75; R-ModDly | mdly | 8 | 19; R-FB | -99..99 % | 8 | 60; Sync | sync | 5 | 13; Input | 0..100 % | 7 | 50; Effect | 0..100 % | 7 | 100; Direct | 0..100 % | 7 | 100'),
    E('PHASER B', 'Mod Frq | lfo | 8 | 9; Frq Ofst | 0..100 | 8 | 50; Mod Dep | 0..100 % | 8 | 50; Peak | 0..100 | 8 | 75; Effect | 0..100 % | 8 | 100; Direct | 0..100 % | 8 | 25'),
    E('PITCH SHIFTER B', 'L-Pitch | -12..12 | 5 | 5; L-Fine | -50..50 | 7 | 0; L-Effect | 0..100 % | 7 | 25; R-Pitch | -12..12 | 5 | -12; R-Fine | -50..50 | 7 | 0; R-Effect | 0..100 % | 7 | 100; Direct | 0..100 % | 7 | 75'),
    E('TREMOLO', 'L-Frq | lfo | 7 | 42; R-Frq | lfo | 7 | 33; Sync | sync | 5 | 13; Effect | 0..100 % | 7 | 100; Direct | 0..100 % | 7 | 26'),
    E('EQUALIZER B', 'L-LoEQ F | hzLo | 6 | 18; L-LoEQ Q | q | 4 | 0; L-LoEQ G | -12..12 dB | 5 | 0; L-HiEQ F | hzHi | 6 | 16; L-HiEQ Q | q | 4 | 0; L-HiEQ G | -12..12 dB | 5 | 0; L-Output | 0..100 % | 8 | 100; R-LoEQ F | hzLo | 6 | 18; R-LoEQ Q | q | 4 | 0; R-LoEQ G | -12..12 dB | 5 | 0; R-HiEQ F | hzHi | 6 | 16; R-HiEQ Q | q | 4 | 0; R-HiEQ G | -12..12 dB | 5 | 0; R-Output | 0..100 % | 8 | 100; Link | onoff | 1 | 0'),
  ],
  C: [
    E('THRU', 'L-Output | 0..200 % | 8 | 100; R-Output | 0..200 % | 8 | 100'),
    E('REVERB1 C', 'Rev Time | rt | 7 | 18; Pre Dly | 0..300 ms | 9 | 61; E/R Lvl | 0..100 % | 7 | 67; E/R Dly | 0..300 ms | 9 | 61; Hi Damp | 0..10 | 4 | 4; Hi Cut | 0..10 | 4 | 6; Density | 0..10 | 4 | 4; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 20; Direct | 0..100 % | 7 | 100'),
    E('REVERB2 C', 'Rev Time | rt | 7 | 16; Pre Dly | 0..300 ms | 9 | 24; E/R Lvl | 0..100 % | 7 | 36; E/R Dly | 0..300 ms | 9 | 24; Hi Damp | 0..10 | 4 | 2; Hi Cut | 0..10 | 4 | 2; Density | 0..10 | 4 | 5; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 20; Direct | 0..100 % | 7 | 100'),
    E('E/REFLECTION1 C', 'Tap Width | 0..100 | 7 | 74; Tap Angle | -10..10 | 5 | 7; Pre Dly | 0..200 ms | 8 | 27; Hi Cut | 0..10 | 4 | 3; Density | 0..10 | 4 | 2; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 35; Direct | 0..100 % | 7 | 100'),
    E('E/REFLECTION2 C', 'Tap Width | 0..100 | 7 | 56; Tap Angle | -10..10 | 5 | 5; Pre Dly | 0..200 ms | 8 | 5; Hi Cut | 0..10 | 4 | 1; Density | 0..10 | 4 | 3; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 20; Direct | 0..100 % | 7 | 100'),
    E('ECHO C', 'L-Delay | 1..700 ms | 10 | 250; L-FB | -99..99 % | 8 | 18; R-Delay | 1..700 ms | 10 | 250; R-FB | -99..99 % | 8 | 18; Hi Damp | 0..10 | 4 | 0; L-1stDly | 1..700 ms | 10 | 250; L-XDly | xdly | 10 | 250; R-1stDly | 1..700 ms | 10 | 250; R-XDly | xdly | 10 | 250; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 20; Direct | 0..100 % | 7 | 100'),
    E('CHORUS C', 'Mod Depth | 0..100 % | 7 | 50; Effect | 0..100 % | 7 | 80; Direct | 0..100 % | 7 | 100'),
    E('FLANGER C', 'L-ModFrq | lfo | 7 | 1; L-ModDep | 0..100 % | 7 | 75; L-ModDly | mdly | 8 | 33; L-FB | -99..99 % | 8 | -75; R-ModFrq | lfo | 7 | 1; R-ModDep | 0..100 % | 7 | 75; R-ModDly | mdly | 8 | 37; R-FB | -99..99 % | 8 | 75; Sync | sync | 5 | 13; Input | 0..100 % | 7 | 100; Effect | 0..100 % | 7 | 50; Direct | 0..100 % | 7 | 100'),
    E('PHASER C', 'Mod Frq | lfo | 8 | 3; Frq Ofst | 0..100 | 8 | 30; Mod Dep | 0..100 % | 8 | 75; Peak | 0..100 | 8 | 40; Phase | phase | 8 | 0; HiFrqSft | 0..10 | 8 | 10; Effect | 0..100 % | 8 | 100; Direct | 0..100 % | 8 | 25'),
    E('PITCH SHIFTER C', 'L-Pitch | -12..12 | 5 | 0; L-Fine | -50..50 | 7 | 3; L-Delay | 1..600 ms | 10 | 15; L-FB | 0..99 % | 7 | 0; L-Effect | 0..100 % | 7 | 50; R-Pitch | -12..12 | 5 | 0; R-Fine | -50..50 | 7 | -3; R-Delay | 1..600 ms | 10 | 20; R-FB | 0..99 % | 7 | 0; R-Effect | 0..100 % | 7 | 50; Hi Damp | 0..10 | 4 | 0; XTaps | xtap | 8 | 20; Input | 0..100 % | 7 | 100; Direct | 0..100 % | 7 | 100'),
    E('EQUALIZER C', 'L-LoEQ F | hzLo | 6 | 18; L-LoEQ Q | q | 4 | 0; L-LoEQ G | -12..12 dB | 5 | 0; L-HiEQ F | hzHi | 6 | 16; L-HiEQ Q | q | 4 | 0; L-HiEQ G | -12..12 dB | 5 | 0; L-Output | 0..100 % | 8 | 100; R-LoEQ F | hzLo | 6 | 18; R-LoEQ Q | q | 4 | 0; R-LoEQ G | -12..12 dB | 5 | 0; R-HiEQ F | hzHi | 6 | 16; R-HiEQ Q | q | 4 | 0; R-HiEQ G | -12..12 dB | 5 | 0; R-Output | 0..100 % | 8 | 100; Link | onoff | 1 | 0'),
  ],
  D: [
    E('THRU', 'Output1 | 0..200 % | 8 | 100; Output2 | 0..200 % | 8 | 100; Output3 | 0..200 % | 8 | 100; Output4 | 0..200 % | 8 | 100'),
    E('REVERB D', 'Rev T Hi | rt | 7 | 24; Rev T Lo | rt | 7 | 19; Pre Dly | 0..300 ms | 9 | 48; E/R Lvl | -100..100 % | 8 | -15; E/R Dly | 0..300 ms | 9 | 100; Rev H/L Bal | 1..12 | 4 | 7; Hi Damp | 0..10 | 4 | 3; Lo Damp | 0..4 | 4 | 0; Hi Cut | 0..10 | 4 | 2; Density | 0..10 | 4 | 0; Separation | 0..4 | 3 | 4; Spread | 0..7 | 3 | 7; Character | 0..99 | 8 | 80; Input Mode | mode | 1 | 0; Effect | 0..100 % | 7 | 75; Direct | 0..100 % | 7 | 60'),
    E('MULTI CHORUS', 'Mod Depth | 0..100 % | 7 | 30; Mod Voices | voices | 4 | 5; Input Mode | mode | 1 | 0; Effect | 0..100 % | 7 | 75; Direct | 0..100 % | 7 | 100'),
  ],
};
export const SLOT_SIZE = { A: 13, B: 17, C: 21, D: 34 };

// ---------------------------------------------------------------- the four Groups (RTG 1-4) and their settings after the effects
const seq4 = (f) => seq(4, (i) => f(i + 1));
const mixers = [
  ...seq4((n) => [`Mix${n} Lvl`, 7, 0, 100, 100, '%']), ...seq4((n) => [`Mix${n} Pan`, 8, -100, 100, 0, 'pan']), ...seq4((n) => [`Send${n} Lvl`, 7, 0, 100, 100, '%']), ...seq4((n) => [`Send${n} Pan`, 8, -100, 100, 0, 'pan']),
  ...seq4((n) => [`Mix${n} Dly`, 8, 0, 234, 0, 'mix']), ...seq4((n) => [`MdlyLR${n}`, 9, -234, 234, 0, 'mixLR']), ...seq4((n) => [`Send${n} Dly`, 8, 0, 234, 0, 'mix']), ...seq4((n) => [`SdlyLR${n}`, 9, -234, 234, 0, 'mixLR']),
];
/** Where an external effect sits in the chain of RTG 4. */
export const EXT = ['Off', 'IN>>E1', 'E1>>E2', 'E2>>E3', 'E3>>E4', 'E4>>E5', 'E5>>E6', 'E6>>E7'];
export const GROUPS = [
  { name: 'RTG 1', slots: 'D', routing: [] },
  { name: 'RTG 2', slots: 'BAAAC', routing: mixers },
  { name: 'RTG 3', slots: 'CCAA', routing: [['Out Assign', 8, 0, 100, 100, '']] },
  { name: 'RTG 4', slots: 'AAAAAAB', routing: [['Ex Efx1', 4, 0, 7, 0, 'ext'], ['Ex Efx2', 4, 0, 7, 0, 'ext']] },
].map((G) => {
  const at = []; let p = 19; for (const k of G.slots) { at.push(p); p += SLOT_SIZE[k]; }
  let bit = p * 8; return { ...G, at, routing: G.routing.map(([label, bits, min, max, def, kind]) => { const r = { label, bits, min, max, def, kind, at: bit }; bit += bits; return r; }) };
});

// ---------------------------------------------------------------- the patch: 128 bytes
export const SIZE = 128, NAME = 16, N_PATCHES = 60;
/** What moves a modulation: byte 0 is the pedal, 128 (in one patch of the maker) moves nothing. */
export const SOURCES = [...[...seq(5, (i) => i + 1), ...seq(25, (i) => i + 7), ...seq(27, (i) => i + 64), 92, 93, 94, 95].map((n) => [n, `CtrlChange ${String(n).padStart(2, '0')}`]), [208, 'Chan Pressure'], [224, 'Pitch Bender'], [128, 'None']];
const SOURCE_OK = new Set([0, ...SOURCES.map(([v]) => v)]);
export const readBits = (d, at, n, signed) => { let v = 0; for (let k = 0; k < n; k++, at++) v |= ((d[at >> 3] >> (at & 7)) & 1) << k; return signed && v >> (n - 1) ? v - (1 << n) : v; };
export const writeBits = (d, at, n, v) => { for (let k = 0; k < n; k++, at++) { const m = 1 << (at & 7); if ((v >> k) & 1) d[at >> 3] |= m; else d[at >> 3] &= ~m; } };
export const groupOf = (d) => (d[0] >= 1 && d[0] <= 4 ? d[0] : 1);
export const groupInfo = (d) => GROUPS[groupOf(d) - 1];
/** Class, first byte, effect number and effect of slot i; fx is null for an effect of an algorithm card (number from 80h). */
export function slotOf(d, i) { const G = groupInfo(d), k = G.slots[i]; if (!k) return null; const at = G.at[i]; return { k, at, id: d[at], fx: CLASSES[k][d[at]] ?? null }; }
export const getParam = (d, slot, p) => readBits(d, slot.at * 8 + p.at, p.bits, p.min < 0);
export const setParam = (d, slot, p, v) => writeBits(d, slot.at * 8 + p.at, p.bits, v);
/** Another effect in slot i, with the values that the unit gives it; no modulation. */
export function setEffect(d, i, id) {
  const G = groupInfo(d), k = G.slots[i], at = G.at[i]; d.fill(0, at, at + SLOT_SIZE[k]); d[at] = id;
  const s = slotOf(d, i); for (const p of s.fx?.params ?? []) setParam(d, s, p, p.def);
  if (k === 'D' && !id) d[at + 10] = 100; // a fifth output level that no page shows; the unit sets it so
  return d;
}
/** Brings every value into its range (the unit does not check them). Returns how many were wrong. */
export function fit(d) {
  let n = 0; const put = (i, v) => { if (d[i] !== v) { d[i] = v; n++; } };
  if (d[0] < 1 || d[0] > 4) put(0, 1);
  for (let i = 1; i <= NAME; i++) if (d[i] < 32 || d[i] > 125) put(i, 32);
  const G = groupInfo(d);
  [...G.slots].forEach((k, i) => {
    let s = slotOf(d, i); if (s.id >= 0x80) return; // an effect of an algorithm card: its values are not known here
    if (!s.fx) { setEffect(d, i, 0); n++; s = slotOf(d, i); }
    for (const m of [1, 2]) if (!SOURCE_OK.has(d[s.at + m])) put(s.at + m, 0);
    for (const m of [3, 4]) { const v = (d[s.at + m] << 24) >> 24; if (Math.abs(v) > 100) put(s.at + m, Math.sign(v) * 100 & 255); }
    const top = s.fx.params.length; // a target counts only with an amount
    if (d[s.at + 3] && (d[s.at + 5] & 15) >= top) put(s.at + 5, d[s.at + 5] & 0xf0); if (d[s.at + 4] && d[s.at + 5] >> 4 >= top) put(s.at + 5, d[s.at + 5] & 15);
    for (const p of s.fx.params) { const v = getParam(d, s, p), w = Math.max(p.min, Math.min(p.max, v)); if (v !== w) { setParam(d, s, p, w); n++; } }
  });
  for (const r of G.routing) { const v = readBits(d, r.at, r.bits, r.min < 0), w = Math.max(r.min, Math.min(r.max, v)); if (v !== w) { writeBits(d, r.at, r.bits, w); n++; } }
  return n;
}
export function prepare(data) { const d = new Uint8Array(SIZE); d.set(Uint8Array.from(data).slice(0, SIZE)); fit(d); return d; }
export function initPatch(group = 1) {
  const d = new Uint8Array(SIZE); d[0] = group; d.fill(32, 1, NAME + 1);
  const G = groupInfo(d); [...G.slots].forEach((_, i) => setEffect(d, i, 0)); for (const r of G.routing) writeBits(d, r.at, r.bits, r.def);
  return d;
}
export const nameOf = (d) => Array.from(d.subarray(1, NAME + 1), (c) => (c >= 32 && c < 126 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function setName(d, s) { const t = String(s ?? ''); for (let i = 0; i < NAME; i++) { const c = t.charCodeAt(i); d[i + 1] = c >= 32 && c < 126 ? c : 32; } return d; }

// ---------------------------------------------------------------- messages: F0 52 <channel - 1, 7F all> 01 <message> ... F7
const send = (ctx, ...b) => [0xf0, 0x52, ctx?.channel ?? 0, 0x01, ...b, 0xf7];
export const msg = {
  getEdit: (ctx) => send(ctx, 0x11), getAll: (ctx) => send(ctx, 0x13),
  store: (n, ctx) => send(ctx, 0x12, n), // the edit buffer as user patch n, 0-59; answer 14
  edit: (d, ctx) => send(ctx, 0x21, ...to7(d)), // answer 15; no answer, and nothing done, for a patch of another Group
  all: (patches, ctx) => send(ctx, 0x22, ...to7(patches.flatMap((p) => Array.from(p)))), // answer 15
};
export const isZoom = (r) => r?.[0] === 0xf0 && r[1] === 0x52 && r[3] === 0x01 && r.at(-1) === 0xf7;
export const idOf = (r) => r[4];
export const LEN = { 0x21: 153, 0x22: 8784 };
const whole = (id) => (r) => isZoom(r) && r[4] === id && r.length === LEN[id];
export const isEdit = whole(0x21), isAll = whole(0x22);
export const isStore = (r) => isZoom(r) && r[4] === 0x12 && r.length === 7 && r[5] < N_PATCHES;
export const editFrom = (r) => from7(r.slice(5, -1)).slice(0, SIZE);
export const patchesFrom = (r) => { const b = from7(r.slice(5, -1)); return seq(N_PATCHES, (n) => b.slice(n * SIZE, (n + 1) * SIZE)); };
/** Why a message must not go out. */
export function harmful(r) {
  if (!isZoom(r)) return null;
  if (LEN[r[4]] && r.length !== LEN[r[4]]) return 'This message does not have the length that the 9010 needs.';
  if (r[4] === 0x21 && fit(editFrom(r))) return 'This patch has values that the 9010 does not know.';
  if (r[4] === 0x22 && patchesFrom(r).some((p) => fit(p))) return 'These patches have values that the 9010 does not know.';
  return null;
}
