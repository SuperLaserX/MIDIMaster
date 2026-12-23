// The Kawai K5000's sounds byte by byte, as its OS (4.04, S and R) keeps and shows them; see docs/devices/kawai-k5000.md.
//
// On the unit a single is as long as it needs to be: 82 common bytes, 86 for each source in use, 806 for each source that
// is additive. The editor keeps all six of each at fixed places (SINGLE bytes; pack and unpack go between the two), so
// every parameter has one place. A multi holds 103 bytes.

import { programList } from '../generic/program-list.js';
import { REVERBS, EFFECTS } from './kawai-k5000-fx.js';

export const COMMON = 82, SOURCE = 86, KIT = 806, SOURCES = 6, HARMONICS = 64, BANDS = 128, MULTI = 103, SECTIONS = 4;
export const KITS = COMMON + SOURCES * SOURCE, SINGLE = KITS + SOURCES * KIT;
export const srcAt = (s) => COMMON + s * SOURCE;
export const kitAt = (s) => KITS + s * KIT;
/** Places inside a kit. */
export const SOFT = 37, LOUD = 101, FORMANT = 165, ENVS = 293;

/** Sources in use (2-6), and whether source s is one, and additive. */
export const sourcesOf = (d) => Math.max(2, Math.min(SOURCES, d[51]));
export const isUsed = (d, s) => s < sourcesOf(d);
export const isAdditive = (d, s) => (d[srcAt(s) + 28] & 4) !== 0;
export const hasKit = (d, s) => isUsed(d, s) && isAdditive(d, s);

// ------------------------------------------------------------------ what the display writes
const list = (texts, first = 0) => texts.map((t, i) => [i + first, t]);
const upTo = (max) => ({ min: 0, max });
const plus = (v) => (v > 0 ? `+${v}` : String(v));
/** Values around 0, kept as 64 and more or less. */
const around = (top) => ({ min: -top, max: top, bias: 64, format: plus });
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as the K5000 writes it: 0 is C -2, 127 G 8. */
export const keyName = (n) => `${KEYS[n % 12]} ${Math.floor(n / 12) - 2}`;
const NOTES = Array.from({ length: 128 }, (_, n) => [n, keyName(n)]);
const FIXED = [[0, 'OFF'], ...NOTES.slice(21, 109)];
const CURVES = list(Array.from({ length: 12 }, (_, i) => String(i + 1)));
const DESTS = list(['Pitch', 'Cutoff', 'Level', 'Vibrato DP', 'Growl DP', 'Tremolo DP', 'LFO Speed', 'Atack Time', 'Decay1 T', 'Release T', 'Velocity', 'Resonance', 'Panpot', 'FF Bias', 'FF E/L DEP', 'FF E/L SPD', 'HARM LO', 'HARM HI', 'HARM Even', 'HARM Odd']);
const FROM = list(['Bender', 'CH PRESS', 'Wheel', 'EXPRESS', 'MIDI VOL', 'Panpot', ...Array.from({ length: 8 }, (_, i) => `G CONT ${i + 1}`)]);
const FX_DESTS = list([1, 2, 3, 4].flatMap((e) => [`E${e} DRY/WET`, `E${e} PARA`]).concat('RV DRY/WET1', 'RV DRY/WET2'));
const SWITCHES = list(['OFF', 'Harm Max', 'Harm Brigt', 'Harm Dark', 'Harm Saw', 'Select Loud', 'Add Oct', 'Add 5th', 'Add Odd', 'Add Even', 'HE #1', 'HE #2', 'HE Loop', 'FF max', 'FF comb1', 'FF hicut', 'FF comb2']);
const VELO = list(['Off', 'Loud', 'Soft']);
const VELO_AT = Array.from({ length: 32 }, (_, i) => [i, String(Math.min(127, i * 4 + 4))]);
const PATHS = list(['1', '2', '3', '4']);
const pan = { min: -63, max: 63, bias: 64, format: (v) => (v ? `${Math.abs(v)}${v < 0 ? 'L' : 'R'}` : '0') };

/** The PCM waves of the S and R, 342-464 (stored one less), named by the owner's manual: the OS holds only the numbers. */
const WAVE_NAMES = ('Piano Noise Attack|EP Noise Attack|Percus Noise Attack|Dist Gtr Noise Attack|Orch Noise Attack|Flanged Noise Attack|Saw Noise Attack|Zipper Noise Attack|Organ Noise Looped|Violin Noise Looped|Crystal Noise Looped|Sax Breath Looped|Panflute Noise Looped|Pipe Noise Looped|Saw Noise Looped|Gorgo Noise Looped|Enhancer Noise Looped|Tabla Spectrum Noise Looped|Cave Spectrum Noise Looped|White Noise Looped|'
  + 'Clavi Attack|Digi EP Attack|Glocken Attack|Vibe Attack|Marimba Attack|Org Key Click|Slap Bass Attack|Folk Gtr Attack|Gut Gtr Attack|Dist Gtr Attack|Clean Gtr Attack|Muted Gtr Attack|Cello & Violin Attack|Pizz Violin Attack|Pizz Double Bass Attack|Doo Attack|Trombone Attack|Brass Attack|F.Horn1 Attack|F.Horn2 Attack|Flute Attack|T.Sax Attack|Shamisen Attack|Voltage Attack|BBDigi Attack|BBDX Attack|BBBlip Attack|Techno Hit Attack|Techno Attack|X-Piano Attack|'
  + 'Noisy Voise Looped|Noisy Human Looped|Ravoid Looped|Hyper Looped|Beef Looped|Texture Looped|MMBass Looped|'
  + 'Syn PWM Cyc|Harpshichord Cyc|Digi EP Cyc|Soft EP Cyc|EP Bell Cyc|Bandneon Cyc|Chees Organ Cyc|Organ Cyc|Oboe Cyc|Crystal Cyc|Syn Bass1 Cyc|Syn Bass2 Cyc|Syn Saw1 Cyc|Syn Saw2 Cyc|Syn Saw3 Cyc|Syn Square1 Cyc|Syn Square2 Cyc|Syn Pulse1 Cyc|Syn Pulse2 Cyc|Pulse20 Cyc|Pulse40 Cyc|Nasty Cyc|Mini Max Cyc|Bottom Cyc|Over 64th harmonics only Cyc|Over 64th harmonics only Cyc|'
  + 'BD Attack|Ana Kick|SD Attack|Tiny SD Attack|Ana SD Attack|Ana HHO Attack|Simonzu Tom Attack|Ride Cup Attack|Cowbell Attack|Conga Attack|CongaMuted Attack|Agogo Attack|Castanet Attack|Claves Attack|Tambourine Attack|JingleBell Attack|BellTree Attack|WindowChime Attack|Atarigane Attack|Rama Attack|Udo Attack|TablaNa Attack|Voice Du Attack|HighQ Attack|Super Q Attack|Glass Attack|Metal Attack|Noise Attack|Pop Attack|Crash Looped|Burner Looped|Jet Engine Looped|'
  + Array.from({ length: 8 }, (_, i) => `Omnibus Loop ${i + 1}`).join('|')).split('|');
export const FIRST_WAVE = 341;
export const WAVES = WAVE_NAMES.map((n, i) => [FIRST_WAVE + i, `${FIRST_WAVE + i + 1} ${n}`]);
export const waveOf = (d, s) => (d[srcAt(s) + 28] & 7) << 7 | d[srcAt(s) + 29];

// ------------------------------------------------------------------ effects (single and multi alike, at byte 1)
const delayTime = (v) => (v <= 50 ? 2 * v : v <= 80 ? 100 + 5 * (v - 50) : 250 + 10 * (v - 80));
const KINDS = {
  dw: (v) => `${100 - v}/${v}`, plus1: (v) => String(v + 1), same: String, ms1: (v) => `${v}mS`, ms2: (v) => `${v * 2}mS`, ms10: (v) => `${v * 10}mS`,
  ms200: (v) => `${v * 10 + 200}mS`, sec: (v) => `${(v / 10).toFixed(1)}S`, db: (v) => `${plus(v - 12)}dB`, TABLE: (v) => `${delayTime(v)}mS`,
};
const LISTS = { wave: ['SIN', 'TRI'], slow: ['Slow', 'Fast'] };
const HELP = { dw: 'Dry / wet, in percent', TABLE: 'The unit\'s own steps' };
/** Unit u (0 the reverb, 1-4 the effects): its type byte, its types, the number of the first type. */
const unitAt = (u) => 2 + u * 6;
export const typesOf = (u) => (u ? EFFECTS : REVERBS);
const firstType = (u) => (u ? 11 : 0);
/** A factory single has effects of types below 11: the unit shows and plays them as the first one. */
export const typeNo = (d, u) => Math.max(firstType(u), d[unitAt(u)]);
export const fxType = (d, u) => typesOf(u)[typeNo(d, u) - firstType(u)];
/** Value n (1-5) of a unit as its type shows it. */
const fxView = (u, n) => (d) => {
  const x = fxType(d, u)?.[2].find(([i]) => i === n);
  if (!x) return { hidden: true };
  const [, label, kind, min, max] = x;
  return LISTS[kind] ? { label, options: list(LISTS[kind]), min, max, help: label } : { label, min, max, options: undefined, format: KINDS[kind], help: HELP[kind] || label };
};
const EQ = ['100', '200', '450', '1K', '2K', '4K', '8K'];
/** at: where the three effect control bytes pairs start. */
export function effectParams(at) {
  const P = (key, group, label, offset, extra) => ({ key, section: 'fx', group, label, offset, ...extra });
  const out = [P('alg', 'Algorithm', 'Algorithm', 1, { options: list(['1', '2', '3', '4']), help: 'How the four effects follow each other. Each source or section enters at its Effect Path' })];
  for (let u = 0; u < 5; u++) {
    const group = u ? `Effect ${u}` : 'Reverb', o = unitAt(u);
    out.push(P(`t${u}`, group, 'Type', o, {
      options: typesOf(u).map(([name], i) => [i + firstType(u), name]), relayout: true, help: 'A new type sets its own values, as on the unit',
      get: (d) => typeNo(d, u), set: (d, v) => { if (typeNo(d, u) === v) return; d[o] = v; const t = fxType(d, u); if (t) d.set(t[1], o + 1); },
    }));
    for (let n = 1; n <= 5; n++) out.push(P(`f${u}${n}`, group, `Value ${n}`, o + n, { ...upTo(127), dynamic: fxView(u, n) }));
  }
  EQ.forEach((f, i) => out.push(P(`eq${i}`, 'GEQ', f, 32 + i, { min: -6, max: 6, bias: 64, control: 'fader', format: (v) => `${plus(v)}dB` })));
  for (const i of [0, 1]) {
    out.push(
      P(`cs${i}`, 'Effect Control', `Source${i + 1}`, at + i * 3, { options: FROM, help: 'The controller' }),
      P(`cd${i}`, 'Effect Control', `DEST${i + 1}`, at + 1 + i * 3, { options: FX_DESTS, help: 'The effect setting it moves' }),
      P(`cv${i}`, 'Effect Control', `Depth${i + 1}`, at + 2 + i * 3, around(31)),
    );
  }
  return out;
}

// ------------------------------------------------------------------ one source
/** Which eight harmonics' envelopes the page shows, and which value its picture draws: the editor's own, in no sound. */
export const shown = { eight: Array(SOURCES).fill(0), value: Array(SOURCES).fill(1) };
export const STAGES = [['Attack rate', 0, 127], ['Attack level', 1, 63], ['Decay 1 rate', 2, 127], ['Decay 1 level', 3, 63], ['Decay 2 rate', 4, 127], ['Decay 2 level', 5, 63], ['Release rate', 6, 127], ['Release level', 7, 63]];
export const envAt = (s, h) => kitAt(s) + ENVS + (h - 1) * 8;
/** Decay Loop of the harmonic envelope at e: 0 OFF, 1 LP1, 2 LP2; bit 6 of the two decay levels, read as the unit reads it. */
export const loopOf = (d, e) => (d[e + 5] & 64 ? (d[e + 3] & 64 ? 1 : 2) : 0);
export const setLoop = (d, e, v) => { d[e + 3] = (d[e + 3] & 63) | (v === 1 ? 64 : 0); d[e + 5] = (d[e + 5] & 63) | (v ? 64 : 0); };

function sourceParams(s) {
  const at = srcAt(s), used = (d) => ({ hidden: !isUsed(d, s) });
  const P = (key, group, label, offset, extra = {}) => ({ key: `s${s + 1}${key}`, src: s, section: `s${s + 1}`, group, label, offset: at + offset, dynamic: used, ...extra });
  const time = upTo(127), sig = around(63);
  const pair = (key, group, name, offset) => [0, 1].flatMap((i) => [
    P(`${key}d${i}`, group, `${name}DEST${i + 1}`, offset + i * 2, { options: DESTS, help: 'What it moves' }),
    P(`${key}v${i}`, group, `${name}Depth${i + 1}`, offset + 1 + i * 2, around(31)),
  ]);
  return [
    { key: `s${s + 1}on`, src: s, section: `s${s + 1}`, group: 'Source', label: 'Source', offset: 52, shift: s, bits: 1, options: list(['--', 'ON']), control: 'switch', dynamic: used, help: 'Off: the source is silent' },
    P('vol', 'Source', 'Volume', 4, time), P('path', 'Source', 'Effect Path', 3, { options: PATHS }), P('delay', 'Source', 'Key ON Delay', 25, time),
    P('pantype', 'Source', 'Pan Type', 26, { options: list(['NRM', 'KS', '-KS', 'RND']), help: 'NRM: Pan Value. KS, -KS: by the key. RND: at random' }), P('pan', 'Source', 'Pan Value', 27, pan),
    P('bpitch', 'Source', 'Bender Pitch', 5, { ...upTo(24), help: 'Semitones' }), P('bcut', 'Source', 'Bender Cutoff', 6, upTo(31)),
    P('lo', 'Zone', 'Zone LO', 0, { options: NOTES }), P('hi', 'Zone', 'Zone HI', 1, { options: NOTES }),
    P('vsw', 'Zone', 'Velo SW', 2, { shift: 5, bits: 2, options: VELO, help: 'Loud: heard from the value up. Soft: heard below it' }), P('vat', 'Zone', 'Value', 2, { bits: 5, options: VELO_AT, help: 'The velocity Velo SW divides at' }),
    P('type', 'DCO', 'Wave Type', 28, {
      options: list(['PCM', 'ADD']), relayout: true, help: 'ADD: 64 harmonics of its own, on the pages S' + (s + 1) + ' harmonics, formant and envelopes', get: (d) => (isAdditive(d, s) ? 1 : 0),
      set: (d, v) => { if (v === (isAdditive(d, s) ? 1 : 0)) return; d[at + 28] = v ? 4 : FIRST_WAVE >> 7; d[at + 29] = v ? 0 : FIRST_WAVE & 127; },
    }),
    P('wave', 'DCO', 'PCM Wave No.', 28, {
      options: WAVES, get: (d) => waveOf(d, s), set: (d, v) => { if (!isAdditive(d, s)) { d[at + 28] = v >> 7; d[at + 29] = v & 127; } },
      dynamic: (d) => { const v = waveOf(d, s); return { hidden: !isUsed(d, s) || isAdditive(d, s), ...(v < FIRST_WAVE ? { options: [[v, `${v + 1} (a wave of the K5000W)`], ...WAVES] } : {}) }; },
    }),
    P('coarse', 'DCO', 'Coarse', 30, { ...around(24), help: 'Semitones' }), P('fine', 'DCO', 'Fine', 31, sig),
    P('fixed', 'DCO', 'Fixed Key', 32, { options: FIXED, help: 'Every key plays this one' }), P('kspitch', 'DCO', 'KS Pitch', 33, { options: list(['0cent', '25cent', '33cent', '50cent']) }),
    P('pstart', 'Pitch Envelope', 'STRT L', 34, sig), P('patk', 'Pitch Envelope', 'Atak T', 35, time), P('patkl', 'Pitch Envelope', 'Atak L', 36, sig), P('pdcy', 'Pitch Envelope', 'Dcay T', 37, time),
    P('pvt', 'Pitch Envelope', 'Vel to Time', 38, sig), P('pvl', 'Pitch Envelope', 'Vel to Level', 39, sig),
    P('dcf', 'DCF', 'DCF', 40, { options: list(['Active', 'Bypass']) }), P('fmode', 'DCF', 'Mode', 41, { options: list(['Lo pass', 'Hi pass']) }),
    P('cutoff', 'DCF', 'Cutoff', 45, time), P('res', 'DCF', 'Resonance', 43, upTo(7)),
    P('flevel', 'DCF', 'DCF Level', 44, { ...upTo(7), get: (d) => 7 - d[at + 44], set: (d, v) => { d[at + 44] = 7 - v; } }),
    P('fcurve', 'DCF', 'Velo Curve', 42, { options: CURVES }), P('fks', 'DCF', 'KS to Cut', 46, sig), P('fvel', 'DCF', 'Velo to Cut', 47, sig),
    P('fdepth', 'DCF Envelope', 'Depth', 48, sig), P('fatk', 'DCF Envelope', 'Atak T', 49, time), P('fd1', 'DCF Envelope', 'Dcy1 T', 50, time), P('fl1', 'DCF Envelope', 'Dcy1 L', 51, sig),
    P('fd2', 'DCF Envelope', 'Dcy2 T', 52, time), P('fl2', 'DCF Envelope', 'Dcy2 L', 53, sig), P('frel', 'DCF Envelope', 'Rels T', 54, time),
    P('fksa', 'DCF Modulation', 'KS to Attack', 55, sig), P('fksd', 'DCF Modulation', 'KS to DCY1', 56, sig), P('fve', 'DCF Modulation', 'Velo to Env', 57, sig), P('fva', 'DCF Modulation', 'Velo to Atk', 58, sig), P('fvd', 'DCF Modulation', 'Velo to DCY1', 59, sig),
    P('aatk', 'DCA Envelope', 'Atak T', 61, time), P('ad1', 'DCA Envelope', 'Dcy1 T', 62, time), P('al1', 'DCA Envelope', 'Dcy1 L', 63, time), P('ad2', 'DCA Envelope', 'Dcy2 T', 64, time), P('al2', 'DCA Envelope', 'Dcy2 L', 65, time), P('arel', 'DCA Envelope', 'Rels T', 66, time),
    P('acurve', 'DCA Modulation', 'VelCrv', 60, { options: CURVES, help: 'Velocity curve' }),
    P('aksl', 'DCA Modulation', 'KS to Level', 67, sig), P('aksa', 'DCA Modulation', 'KS to Attack Time', 68, sig), P('aksd', 'DCA Modulation', 'KS to Decay1 Time', 69, sig), P('aksr', 'DCA Modulation', 'KS to Release', 70, sig),
    P('avl', 'DCA Modulation', 'Velo to Level', 71, upTo(63)), P('ava', 'DCA Modulation', 'Velo to Attack Time', 72, sig), P('avd', 'DCA Modulation', 'Velo to Decay1 Time', 73, sig), P('avr', 'DCA Modulation', 'Velo to Release', 74, sig),
    P('lwave', 'LFO', 'Waveform', 75, { options: list(['TRI', 'SQR', 'SAW', 'SIN', 'RND']) }), P('lspeed', 'LFO', 'Speed', 76, time), P('lonset', 'LFO', 'Delay Onset', 77, time), P('lfade', 'LFO', 'Fade In Time', 78, time), P('lfsp', 'LFO', 'Fade In to SP', 79, { ...upTo(63), help: 'The speed fades in as well' }),
    P('lvib', 'LFO', 'Vibrato(DCO)', 80, upTo(63)), P('lvibks', 'LFO', 'KS to Vibrato', 81, sig), P('lgrw', 'LFO', 'Growl(DCF)', 82, upTo(63)), P('lgrwks', 'LFO', 'KS to Growl', 83, sig), P('ltrm', 'LFO', 'Tremolo(DCA)', 84, upTo(63)), P('ltrmks', 'LFO', 'KS to Tremolo', 85, sig),
    ...pair('pr', 'Pressure', '', 7), ...pair('wh', 'Wheel', '', 11), ...pair('ex', 'Expression', '', 15),
    ...[0, 1].flatMap((i) => [
      P(`gs${i}`, 'Assignable', `Source${i + 1}`, 19 + i * 3, { options: FROM, help: 'The controller' }), P(`gd${i}`, 'Assignable', `DEST${i + 1}`, 20 + i * 3, { options: DESTS, help: 'What it moves' }), P(`gv${i}`, 'Assignable', `Depth${i + 1}`, 21 + i * 3, around(31)),
    ]),
  ];
}

/** The additive part of source s: its harmonics, formant filter and harmonic envelopes. */
function kitParams(s) {
  const at = kitAt(s), N = s + 1, S = `S${N}`, kit = (d) => ({ hidden: !hasKit(d, s) });
  const make = (section) => (key, group, label, offset, extra = {}) => ({ key: `s${N}${key}`, src: s, kit: true, section: `${section}${N}`, group, label, offset: at + offset, dynamic: kit, ...extra });
  const H = make('h'), F = make('f'), E = make('e'), sig = around(63), time = upTo(127);
  const morf = 'A setting of the Morf page. Exec there works out the harmonics from four others';
  const out = [
    H('gain', 'Harmonics', 'Total Gain', 2, { min: 1, max: 63 }), H('grp', 'Harmonics', 'HARM Group', 3, { options: list(['LO', 'HI']), help: 'HI: the 64 harmonics start at the 65th' }), H('hks', 'Harmonics', 'KS To Gain', 4, sig),
    H('hcurve', 'Harmonics', 'Vel Curve', 5, { options: CURVES }), H('hvel', 'Harmonics', 'Vel Depth', 6, { ...time, help: 'How far velocity goes from the soft to the loud harmonics' }),
    ...Array.from({ length: HARMONICS }, (_, i) => H(`l${i + 1}`, `${S} soft`, String(i + 1), SOFT + i, { ...time, harmonic: i + 1, control: 'fader' })),
    ...Array.from({ length: HARMONICS }, (_, i) => H(`m${i + 1}`, `${S} loud`, String(i + 1), LOUD + i, { ...time, harmonic: i + 1, control: 'fader' })),
    H('mon', 'Morf', 'Mode', 1, { options: list(['Normal', 'Morf']), generator: false, help: 'Which pages the unit offers for the harmonics: its own Normal Mode or Morf Mode' }),
    ...[0, 1, 2, 3].flatMap((i) => [
      H(`mp${i}`, 'Morf', `P${i + 1} SNGL`, 7 + i * 2, { ...programList({ count: 128, label: (v) => String(v + 1), names: new Map() }), dynamic: kit, generator: false, help: morf }),
      H(`mq${i}`, 'Morf', `P${i + 1} SRC`, 8 + i * 2, { options: list([1, 2, 3, 4, 5, 6].map((n) => `${n}-S`).concat([1, 2, 3, 4, 5, 6].map((n) => `${n}-L`))), generator: false, help: `${morf}. S soft, L loud` }),
      H(`mt${i}`, 'Morf', `P${i + 1} Time`, 15 + i, { ...time, generator: false, help: morf }),
    ]),
    H('mloop', 'Morf', 'P3>P2 Loop', 19, { options: list(['OFF', 'ON']), generator: false, help: morf }),
    F('fbias', 'Formant Filter', 'Bias', 20, { ...sig, help: 'Moves the 128 bands along the keys' }), F('fmod', 'Formant Filter', 'Moved by', 21, { options: list(['Envelope', 'LFO']), relayout: true, help: 'What moves the bands: the envelope or the LFO' }),
    ...[['fed', 'Env Depth', 22, sig], ['far', 'Attack Rate', 23, time], ['fal', 'Attack LVL', 24, sig], ['fr1', 'DC1 Rate', 25, time], ['fv1', 'DC1 LVL', 26, sig], ['fr2', 'DC2 Rate', 27, time], ['fv2', 'DC2 LVL', 28, sig], ['frr', 'RLS Rate', 29, time], ['frl', 'RLS LVL', 30, sig],
      ['floop', 'Decay Loop', 31, { options: list(['OFF', 'LP1', 'LP2']) }], ['fevel', 'Velo Depth', 32, sig], ['feks', 'KS Depth', 33, sig]].map(([k, label, o, x]) => F(k, 'Formant Envelope', label, o, { ...x, dynamic: (d) => ({ hidden: !hasKit(d, s) || d[at + 21] === 1 }) })),
    ...[['flshape', 'LFO Shape', 35, { options: list(['TRI', 'SAW', 'RND']) }], ['flspeed', 'LFO Speed', 34, time], ['fldepth', 'LFO Depth', 36, upTo(63)]].map(([k, label, o, x]) => F(k, 'Formant LFO', label, o, { ...x, dynamic: (d) => ({ hidden: !hasKit(d, s) || d[at + 21] !== 1 }) })),
    ...Array.from({ length: BANDS }, (_, i) => F(`b${i + 1}`, `${S} bands`, String(i + 1), FORMANT + i, { ...time, band: i, control: 'fader' })),
    // the editor's own two choices: which value the picture draws, which harmonics have their controls shown
    E('evalue', `${S} envelopes`, 'Draw', 0, { options: list(STAGES.map(([t]) => t)), view: true, relayout: true, generator: false, get: () => shown.value[s], set: (_d, v) => { shown.value[s] = v; }, help: 'The value the picture shows and draws, for all 64 harmonics. It is no part of the sound' }),
    E('eight', `${S} envelopes`, 'Harmonics below', 0, { options: list(Array.from({ length: 8 }, (_, i) => `${i * 8 + 1}-${i * 8 + 8}`)), view: true, relayout: true, generator: false, get: () => shown.eight[s], set: (_d, v) => { shown.eight[s] = v; }, help: 'Which harmonics have their envelopes below. It is no part of the sound' }),
  ];
  for (let h = 1; h <= HARMONICS; h++) {
    const o = ENVS + (h - 1) * 8, here = (d) => ({ hidden: !hasKit(d, s) || shown.eight[s] !== (h - 1) >> 3 });
    const X = (k, label, i, extra) => E(`x${h}${k}`, `${S} harmonic ${h}`, label, o + i, { harmonic: h, dynamic: here, bits: 7, ...extra });
    out.push(
      X('a', 'Attack Rate', 0, time), X('b', 'Attack LVL', 1, upTo(63)), X('c', 'DC1 Rate', 2, time), X('d', 'DC1 LVL', 3, { ...upTo(63), bits: 6 }),
      X('e', 'DC2 Rate', 4, time), X('f', 'DC2 LVL', 5, { ...upTo(63), bits: 6 }), X('g', 'RLS Rate', 6, time), X('h', 'RLS LVL', 7, { ...upTo(63), bits: 6 }),
      X('l', 'Decay Loop', 3, { bits: undefined, options: list(['OFF', 'LP1', 'LP2']), get: (d) => loopOf(d, at + o), set: (d, v) => setLoop(d, at + o, v) }),
    );
  }
  return out;
}

const AMS = list(['OFF', '1->2', '2->3', '3->4', '4->5']);
export function singleParams() {
  const P = (key, group, label, offset, extra) => ({ key, section: 'common', group, label, offset, ...extra });
  const out = [
    P('vol', 'Common', 'Volume', 48, upTo(127)), P('poly', 'Common', 'Poly', 49, { options: list(['POLY', 'SOLO1', 'SOLO2']) }),
    P('sources', 'Common', 'Sources', 51, { options: list(['2', '3', '4', '5', '6'], 2), relayout: true, help: 'How many sources the single has. A new one is sent whole: up to 5 seconds' }),
    P('am', 'Common', 'AM', 53, { options: AMS, dynamic: (d) => ({ options: AMS.filter(([v]) => v < sourcesOf(d) || v === d[53]) }), help: 'One source moves the level of the next' }),
    P('porta', 'Common', 'Portamento', 60, { options: list(['OFF', 'ON']), control: 'switch' }), P('pspeed', 'Common', 'Porta Speed', 61, upTo(127)),
    ...[0, 1, 2, 3].flatMap((u) => [0, 1].flatMap((i) => [P(`u${u + 1}d${i}`, `User${u + 1}`, `DEST${i + 1}`, 62 + u * 2 + i, { options: DESTS, help: 'What the USER knob moves' }), P(`u${u + 1}v${i}`, `User${u + 1}`, `Depth${i + 1}`, 70 + u * 2 + i, around(31))])),
    ...['SW1', 'SW2', 'F.SW1', 'F.SW2'].map((t, i) => P(`sw${i}`, 'Switches', t, 78 + i, { options: SWITCHES, help: i > 1 ? 'A foot switch: only when FSW in SYSTEM is Single' : 'What the button does while the single plays' })),
    ...effectParams(54),
  ];
  for (let s = 0; s < SOURCES; s++) out.push(...sourceParams(s), ...kitParams(s));
  return out;
}

// ------------------------------------------------------------------ the multi
/** A section's single: bank code * 128 + number. 0 is the W's General MIDI set, 1 its bank B; the S and R have A, D, E and F. */
export const MULTI_BANKS = [[2, 'A'], [3, 'D'], [4, 'E'], [5, 'F']];
export const slotName = (letter, i) => `${letter}${String(i + 1).padStart(3, '0')}`;
export const secAt = (n) => 55 + n * 12;
/** other: the K5000W's {singles: the list of its singles, channels: false}. */
export function multiParams(other = null) {
  const values = MULTI_BANKS.flatMap(([b]) => Array.from({ length: 128 }, (_, i) => b * 128 + i));
  // the editor's banks: A 0, B 1, D 2, E 3, F 4 (the numbers of the messages)
  const label = (v) => slotName('GBADEF'[v >> 7] ?? '?', v & 127), slot = (v) => (v >> 7 >= 1 ? [[1, 0, 2, 3, 4][(v >> 7) - 1], v & 127] : null);
  const singles = other?.singles ?? programList({ object: 'single', values, label, slot });
  const out = [{ key: 'vol', section: 'common', group: 'Multi', label: 'VOL', offset: 47, ...upTo(127) }, ...effectParams(49)];
  for (let n = 0; n < SECTIONS; n++) {
    const at = secAt(n), M = (key, off, lab, extra) => ({ key: `p${n + 1}${key}`, section: `p${n + 1}`, group: `Section ${n + 1}`, label: lab, offset: at + off, ...extra });
    out.push(
      { ...M('on', 0, 'Section', { shift: n, bits: 1, options: list(['OFF', 'ON']), control: 'switch' }), offset: 48 },
      M('single', 0, 'Single', {
        ...singles, get: (d) => d[at] << 7 | d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; }, help: 'E and F need the memory expansion',
        dynamic: (d, ctx) => { const x = singles.dynamic(d, ctx), v = d[at] << 7 | d[at + 1]; return v < 256 && !other ? { options: [[v, `${label(v)} (K5000W only)`], ...x.options] } : x; },
      }),
      M('vol', 2, 'Volume', upTo(127)), M('pan', 3, 'Pan', pan), M('path', 4, 'Effect Path', { options: PATHS }), M('trns', 5, 'Transpose', { ...around(24), help: 'Semitones' }), M('fine', 6, 'Fine', around(63)),
      M('lo', 7, 'Zone LO', { options: NOTES }), M('hi', 8, 'Zone HI', { options: NOTES }), M('vsw', 9, 'Velo SW', { shift: 5, bits: 2, options: VELO, help: 'Loud: heard from the value up. Soft: heard below it' }), M('vat', 9, 'Value', { bits: 5, options: VELO_AT, help: 'The velocity Velo SW divides at' }),
      ...other?.channels === false ? [] : [M('ch', 11, 'Sec Ch', { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1).padStart(2, '0')]), help: 'The section\'s MIDI channel' })],
    );
  }
  return out;
}

// ------------------------------------------------------------------ names, sums, and the unit's own layout
/** The characters of the K5000's name page. */
export const NAME_CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const NAME_AT = { single: 40, multi: 39 };
export const nameOf = (object) => (d) => { let s = ''; for (let i = 0; i < 8; i++) { const c = d[NAME_AT[object] + i]; s += c >= 32 && c < 127 ? String.fromCharCode(c) : ' '; } return s.trimEnd(); };
export const setName = (object) => (d, text) => {
  const s = String(text ?? '').padEnd(8).slice(0, 8);
  for (let i = 0; i < 8; i++) d[NAME_AT[object] + i] = NAME_CHARS.includes(s[i]) ? s.charCodeAt(i) : 32;
  return d;
};
/** The unit's sum over bytes a+1 to b-1, kept in byte a. */
export const sum = (d, a, b) => { let q = 0xa5; for (let i = a + 1; i < b; i++) q += d[i]; return q & 127; };

/** Whether b can go out as a message: 7-bit bytes. Some multis of the factory's own file cannot: values above 127 where the sums are right. */
const isSound = (b) => b.every((v) => v < 128);
export const isMulti = (b) => b.length === MULTI && b[0] === sum(b, 0, MULTI) && isSound(b);

/** The editor's single as the unit keeps and sends it. */
export function pack(d) {
  const n = sourcesOf(d), head = d.slice(0, COMMON + n * SOURCE);
  head[51] = n; head[0] = sum(head, 0, head.length);
  const kits = Array.from({ length: n }, (_, s) => s).filter((s) => isAdditive(d, s)).map((s) => { const k = d.slice(kitAt(s), kitAt(s) + KIT); k[0] = sum(k, 0, KIT); return k; });
  const out = new Uint8Array(head.length + kits.length * KIT);
  out.set(head); kits.forEach((k, i) => out.set(k, head.length + i * KIT));
  return out;
}
/** A single of the unit in the editor's fixed places: {data, used: its length there}, or null when its length or sums are wrong. init: what fills the places it has not. */
export function unpack(b, init) {
  const n = b[51], head = COMMON + n * SOURCE;
  if (!(n >= 2 && n <= SOURCES) || b.length < head || b[0] !== sum(b, 0, head)) return null;
  const d = Uint8Array.from(init);
  d.set(b.subarray(0, head));
  let at = head;
  for (let s = 0; s < n; s++) if (isAdditive(d, s)) {
    if (at + KIT > b.length || b[at] !== sum(b, at, at + KIT)) return null;
    d.set(b.subarray(at, at + KIT), kitAt(s)); at += KIT;
  }
  return isSound(b.subarray(0, at)) ? { data: d, used: at } : null; // the next single of a bank's dump begins at used
}
