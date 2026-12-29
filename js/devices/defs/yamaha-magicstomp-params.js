// Yamaha Magicstomp: the parameters of the 64 effects as controls. The effects, places, ranges and value texts come from the
// unit's program (yamaha-magicstomp-tables.js, generated); the full names, groups and units are written here: the unit itself
// shows only names of four characters, which each control's help gives.
import { KINDS, EFFECTS } from './yamaha-magicstomp-tables.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const SIZE = 160, NAME = 16, NAME_LEN = 12, COMMON = 0x20, OWN = 0x36, NONE = 0x6b, SENT = 159; // (the last byte is never sent)

// ------------------------------------------------------------------ values
export const countOf = (kind) => (typeof KINDS[kind] === 'string' ? KINDS[kind].split('|').length : KINDS[kind][0]);
const number = ([, a, step, dec, tail, plus], v) => { const x = a + v * step, s = Math.abs(x) < step / 2 ? (0).toFixed(dec) : x.toFixed(dec); return (plus && x > step / 2 ? '+' : '') + s + tail; };
/** The text as the unit writes it (without its cut after four characters). */
export const unitText = (kind, v) => (typeof KINDS[kind] === 'string' ? KINDS[kind].split('|')[v] : number(KINDS[kind], v));
const WORDS = {
  Led: 'Lead', Drv: 'Drive', Crn: 'Crunch', Fuz: 'Fuzz', Dst: 'Distortion', Ovd: 'Overdrive', Odr: 'Overdrive', Hvy: 'Heavy', Cln: 'Clean', Con: 'Condenser', Dyn: 'Dynamic', Tub: 'Tube', Nyl: 'Nylon',
  Slid: 'Solid', Crun: 'Crunch', Byps: 'Bypass', Tri: 'Triangle', Sqr: 'Square', SawU: 'Saw up', SawD: 'Saw down', Othr: 'Other', Norm: 'Normal', Rvrs: 'Reverse', Stag: 'Stage', Plat: 'Plate', Shal: 'Small hall', Lhal: 'Large hall',
  Rand: 'Random', Spr: 'Spring', TypA: 'Type A', TypB: 'Type B', TrnL: 'Turn left', TrnR: 'Turn right', Stat: 'Start', Osc: 'Oscillator', Self: 'Self', Cho: 'Chorus', Dly: 'Delay', Vint: 'Vintage', Mdrn: 'Modern', Clsc: 'Classic', Hevy: 'Heavy',
  Driv: 'Drive', Dist: 'Distortion', 'R On': 'Right only', LROn: 'Left and right', OFF: 'Off', THRU: 'Thru', Cntr: 'Center', 'oo:1': '∞:1', 410: '4 x 10"', 210: '2 x 10"', 'L<>R': 'L <-> R', 'L->R': 'L -> R', 'L<-R': 'L <- R',
};
const CABINET = { A: 'American', B: 'British', M: 'Modern', Y: 'Yamaha', H: 'Hybrid' };
function word(t) {
  if (WORDS[t]) return WORDS[t];
  let m = t.match(/^([A-Z][a-z]+)(\d)$/); if (m && WORDS[m[1]]) return `${WORDS[m[1]]} ${m[2]}`;
  m = t.match(/^([ABMYH])(\d)(12)$/); if (m) return `${CABINET[m[1]]} ${m[2]} x 12"`;
  return t;
}
// H: Hz, kHz from the first smaller number on. D: dB. t: ms, then s. m: ms. s: seconds. d: dB when the range goes below 0. o: degrees.
const texts = new Map();
/** All texts of a kind with its unit, as shown in the editor. */
export function textsOf(kind, unit = '') {
  const key = `${kind}${unit}`;
  if (texts.has(key)) return texts.get(key);
  const raw = upTo(countOf(kind)).map((v) => unitText(kind, v)), nums = raw.map((t) => (/^[+-]?[\d.]+$/.test(t) ? Number(t) : null)), below = nums.some((x) => x < 0);
  let last = -Infinity, big = unit === 'H' && typeof KINDS[kind] === 'string' && nums[0] >= 1 && nums[0] < 19; // (a list that starts in kHz)
  const out = raw.map((t, v) => {
    const x = nums[v]; if (x === null) return word(t);
    if (x < last) big = true; last = x;
    const u = unit === 'H' ? (big ? ' kHz' : ' Hz') : unit === 't' ? (big ? ' s' : ' ms') : unit === 'm' ? ' ms' : unit === 's' ? ' s' : unit === 'D' || (unit === 'd' && below) ? ' dB' : unit === 'o' ? '°' : '';
    return t + u;
  });
  texts.set(key, out); return out;
}

// ------------------------------------------------------------------ names: display name -> [name, unit, start value]
// start: a text of the unit, a part of the range (0 to 1), or nothing: 0 when the range goes below 0, else the middle
const N = {
  TYPE: ['Type', '', 0], AMP: ['Amplifier type', '', 0], GAIN: ['Gain', 'd', 0.4], MSTR: ['Master', '', 0.7], TONE: ['Tone', '', 0.5], TRE: ['Treble', 'd', 0.5], HMID: ['High middle', 'd', 0.5], LMID: ['Low middle', 'd', 0.5], MID: ['Middle', 'd', 0.5], BASS: ['Bass', 'd', 0.5], PRE: ['Presence', 'd', 0.5],
  SP: ['Speaker simulator', '', 'A412'], DRV: ['Drive', '', 0.4], NG: ['Noise gate', '', 0], NGTH: ['Threshold', '', 0], NGAT: ['Attack', 't', 0.1], NGHL: ['Hold', 't', 0.3], NGDC: ['Decay', 't', 0.3], PELV: ['Level', '', 0.8],
  WAVE: ['Waveform', '', 0], FREQ: ['Speed', 'H', '0.80'], AMDP: ['Amplitude depth', '', 0.3], PMDP: ['Pitch depth', '', 0.4], DPT: ['Depth', '', 0.4], DPTH: ['Depth', '', 0.4], MDT: ['Modulation delay time', 'm', '5.0'], MIX: ['Mix', '', 0.5],
  LSHF: ['Low shelf frequency', 'H', 0.3], LSHG: ['Low shelf gain', 'd'], 'EQ.F': ['Middle frequency', 'H', 0.5], 'EQ.G': ['Middle gain', 'd'], 'EQ.Q': ['Middle Q', '', '1.0'], HSHF: ['High shelf frequency', 'H', 0.8], HSHG: ['High shelf gain', 'd'],
  FB: ['Feedback', '', '0%'], SPD: ['Speed', '', 0.3], MANU: ['Manual', '', 0.5], SPRD: ['Spread', '', 0.5], CLOR: ['Color', '', 0.5], STAG: ['Stages', '', 0], MODE: ['Mode', '', 0], OFST: ['Offset', '', 0.5], PHAS: ['Phase left to right', 'o', 0],
  DIR: ['Direction', '', 0], ROT: ['Rotor', '', 1], SLOW: ['Slow speed', 'H', '0.70'], FAST: ['Fast speed', 'H', '6.70'], ACCL: ['Acceleration', '', 0.5], LOW: ['Low', '', 0.7], HIGH: ['High', '', 0.7], SRC: ['Source', '', 0], OSC: ['Oscillator frequency', 'H', '440.0'], 'FM.F': ['FM speed', 'H', '1.00'], 'FM.D': ['FM depth', '', 0],
  RESO: ['Resonance', '', 0.3], LEVL: ['Level', '', 1], LVL: ['Level', '', 1], THRE: ['Threshold', 'd', '-20.0'], RATI: ['Ratio', '', '3:1'], ATAK: ['Attack', 'm', 0.2], RELE: ['Release', 't', 0.4], KNEE: ['Knee', '', 0.4],
  SLOP: ['Filter slope', 'd', 1], 'LO.G': ['Low gain', 'd', '0.0'], 'MI.G': ['Middle gain', 'd', '0.0'], 'HI.G': ['High gain', 'd', '0.0'], LKUP: ['Look-up', 'm', 0], CEIL: ['Ceiling', 'D', '0.0'], 'L-MX': ['Low to middle crossover', 'H', 0.3], 'M-HX': ['Middle to high crossover', 'H', 0.7],
  COMP: ['Switch', '', 0], CMPT: ['Threshold', 'd', '-12.0'], CTHR: ['Threshold', 'd', '-20.0'], CRAT: ['Ratio', '', '3:1'], CATA: ['Attack', 'm', 0.2], CATT: ['Attack', 'm', 0.2], CREL: ['Release', 't', 0.4], CKNE: ['Knee', '', 0.4], CGAI: ['Gain', 'D', 0],
  EXP: ['Switch', '', 0], EXPT: ['Threshold', 'd', 0], ERAT: ['Ratio', '', '2:1'], EREL: ['Release', 't', 0.4], LIM: ['Limiter', '', 0], LIMT: ['Threshold', 'd', '0.0'], LATA: ['Attack', 'm', 0], LREL: ['Release', 't', 0.4], LKNE: ['Knee', '', 0.4],
  DCY: ['Decay', 't', 0.3], SENS: ['Sensitivity', '', 0.5], TIME: ['Time', 'm', '350.0'], DT: ['Delay time', 'm', '350.0'], HRAT: ['High ratio', '', '0.6'], LRAT: ['Low ratio', '', '1.0'], HPF: ['High-pass filter', 'H', 0], LPF: ['Low-pass filter', 'H', 1],
  'DT.L': ['Time left', 'm', '350.0'], 'DT.R': ['Time right', 'm', '500.0'], 'DT.C': ['Time center', 'm', '425.0'], DTFB: ['Time of the feedback', 'm', '500.0'], 'LV.L': ['Level left', '', 1], 'LV.C': ['Level center', '', 1], 'LV.R': ['Level right', '', 1], DTFL: ['Feedback time left', 'm', '350.0'], DTFR: ['Feedback time right', 'm', '500.0'],
  'FB.L': ['Feedback left', '', 0.65], 'FB.R': ['Feedback right', '', 0.65], 'L->R': ['Feedback left to right', '', 0.5], 'R->L': ['Feedback right to left', '', 0.5],
  'W.F.': ['Waveform', '', 0], ELVL: ['Effect level', '', 0.7], DLVL: ['Direct level', '', 1], DPAN: ['Direct pan', '', 'Cntr'],
  IDLY: ['Initial delay', 'm', '20.0'], ERDL: ['Early reflections to reverb', 'm', '20.0'], DIFF: ['Diffusion', '', 0.7], DNST: ['Density', '', 0.8], ERBL: ['Early reflections balance', '', 0.6], GATE: ['Gate level', 'd', 0], ATCK: ['Gate attack', 'm', 0.1], HOLD: ['Gate hold', 't', 0.5], DCAY: ['Gate decay', 't', 0.5],
  SIZE: ['Room size', '', '3.0'], LIVE: ['Liveness', '', 0.5], ERNO: ['Number of reflections', '', 1], RT: ['Reverb time', 's', '2.0'], 'R.HI': ['High ratio', '', '0.6'], BAL: ['Balance', '', 0.5], REV: ['Reverb', '', 0.4],
  PIT: ['Pitch', '', 0.5], FINE: ['Fine', '', 0.5],
  CHDT: ['Delay time', 'm', '5.0'], CHSP: ['Speed', '', 0.3], CHDP: ['Depth', '', 0.4], CHLV: ['Level', '', 0], FLDT: ['Delay time', 'm', 0.1], FLSP: ['Speed', '', 0.2], FLDP: ['Depth', '', 0.4], FLFB: ['Feedback', '', 0.5], FLVL: ['Level', '', 0], FLLV: ['Level', '', 0], TRSP: ['Speed', '', 0.3], TRDP: ['Depth', '', 0], PHSP: ['Speed', '', 0.2], PHDP: ['Depth', '', 0.4], PHFB: ['Feedback', '', 0.5], PHLV: ['Level', '', 0],
  'D.FB': ['Feedback', '', '20%'], 'D.HI': ['High ratio', '', '0.6'], DHPF: ['High-pass filter', 'H', 0], DLPF: ['Low-pass filter', 'H', 1], RIDL: ['Initial delay', 'm', 0.1], RDIF: ['Diffusion', '', 0.7], RDNS: ['Density', '', 0.8], RLVL: ['Level', '', 0],
  BLND: ['Blend', '', 0.5], VOL: ['Volume', '', 0.8], STE: ['Stereo', '', 0], BASF: ['Bass frequency', 'H', 0.5], LMDF: ['Low middle frequency', 'H', 0.5], MIDF: ['Middle frequency', 'H', 0.5], HMDF: ['High middle frequency', 'H', 0.5], TREF: ['Treble frequency', 'H', 0.5], PREF: ['Presence frequency', 'H', 0.5], LMSW: ['Switch', '', 0],
  ETYP: ['Type', '', 0], RTYP: ['Type', '', 0], 'SP/T': ['Speed or time', '', 0.4], 'D/FB': ['Depth or feedback', '', 0.4], PEQF: ['Parametric frequency', 'H', 0.5], PEQQ: ['Parametric Q', '', 0.5], PEQG: ['Parametric gain', 'd'], SPSW: ['Speaker simulator', '', 2], OLIM: ['Output limiter', '', 0],
};
// with a number: of an equalizer band, a tap, a filter, a pitch voice
const NUMBERED = {
  EQF: ['frequency', 'H', 0.5], EQG: ['gain', 'd'], EQQ: ['Q', '', 0.5], PEF: ['frequency', 'H', 0.5], PEG: ['gain', 'd'], PEQ: ['Q', '', 0.5],
  DT: ['Delay time', 'm', '350.0'], LCF: ['Low cut', '', 0], HCF: ['High cut', '', 1], FB: ['Feedback', '', '0%'], WAV: ['Waveform', '', 0], PHS: ['Phase', '', 0], TAP: ['Tap position', '', 1], SPD: ['Speed', '', 0.3], DPT: ['Depth', '', 0], PAN: ['Pan', '', 0.5], LVL: ['Level', '', 0.7], SYN: ['Sync', '', null],
  TYP: ['Type', '', 0], FRQ: ['Frequency', 'H', 0.5], RES: ['Resonance', '', 0.2], PIT: ['Pitch', '', 0.5], FIN: ['Fine', '', 0.5],
};
// where a display name means something else
const OWN_NAMES = { '14 FB.L': ['Feedback left', '', '30%'], '14 FB.R': ['Feedback right', '', '30%'], '17 FB.L': ['Feedback left', '', '30%'], '17 FB.R': ['Feedback right', '', '30%'], '0 LIM': ['Level', '', 0], '46 LIM': ['Switch', '', 0], '0 ELVL': ['Level', '', 0.7],
  '46 PRE': ['Presence', '', 0.5], '63 NGAT': ['Level', 'd', 0], '9 TIME': ['Reverb time', 's', '2.0'], '54 GAIN': ['Gain', 'D', 0], '29 TYPE': ['Type', '', 0] };
const DYNAMIC_DELAYS = (t) => t >= 1 && t <= 7;
function nameOf(type, code) {
  let m = code.match(/^(EQ|PE)(\d)([FGQ])$/); if (m) { const x = NUMBERED[m[1] + m[3]]; return [`Band ${m[2]} ${x[0]}`, x[1], x[2] ?? (m[3] === 'F' ? 0.5 : undefined)]; }
  const own = OWN_NAMES[`${type} ${code}`] ?? (type >= 55 && type <= 62 && code === 'DLVL' ? ['Level', '', 0] : null); if (own) return own;
  if (N[code]) return N[code];
  m = code.match(/^([A-Z]+)(\d)$/); const x = m && NUMBERED[m[1]]; if (!x) throw new Error(`Magicstomp: no name for ${code}`);
  return x[2] === null ? [x[0], x[1], m[2]] : x;
}
const TYPED = new Set([47, 59, 60, 61, 62]), AMPS = new Set([8, 55, 56, 57, 58]);
function groupOf(type, code) {
  const n = code.match(/\d$/)?.[0];
  if (DYNAMIC_DELAYS(type)) return n ? `Tap ${n}` : 'Output';
  if (type === 45) return n ? `Filter ${n}` : 'Output';
  if (type === 25 && n) return `Voice ${n}`;
  if (type === 46) return /^(COMP|C[A-Z]{2,3}|CMPT)$/.test(code) && code !== 'CEIL' ? 'Compressor' : /^E(XP|XPT|RAT|REL)$/.test(code) ? 'Expander' : /^L(IM|IMT|ATA|REL|KNE)$/.test(code) ? 'Limiter' : 'Bands';
  if (type === 0) return /^(TYPE|BLND|VOL|STE)$/.test(code) ? 'Amplifier' : /^LM?/.test(code) ? 'Limiter' : /^(ETYP|SP\/T|D\/FB|ELVL)$/.test(code) ? 'Chorus or delay' : /^R/.test(code) ? 'Reverb' : 'Equalizer';
  if (type === 63) return /^(TYPE|GAIN|MSTR)$/.test(code) ? 'Amplifier' : code === 'NGAT' ? 'Noise gate' : /^(SPSW|OLIM)$/.test(code) ? 'Output' : /^C/.test(code) ? 'Compressor' : 'Equalizer';
  if (TYPED.has(type) || AMPS.has(type)) {
    if (/^NG/.test(code)) return 'Noise gate';
    if (/^EQ/.test(code)) return 'Equalizer'; if (/^PE\d|^PELV/.test(code)) return 'Parametric equalizer';
    if (/^C(THR|RAT|ATT|REL|KNE|GAI)$/.test(code)) return 'Compressor';
    if (/^(WAVE|CH|FL|TR(SP|DP)|PH)/.test(code)) return 'Modulation';
    if (/^(DT|D\.|DLVL|DHPF|DLPF)/.test(code)) return 'Delay'; if (/^R/.test(code)) return 'Reverb';
    return 'Amplifier';
  }
  if (type === 44) return /^(TYPE|DRV|MSTR|TONE|NG)$/.test(code) ? 'Amplifier' : code === 'BAL' ? 'Output' : 'Delay';
  if (type >= 33 && type <= 39) return /^(WAVE|FREQ|MDT|FB|AMDP|PMDP|DPTH|DIR)$/.test(code) ? 'Modulation' : /^(MIX|BAL)$/.test(code) ? 'Output' : 'Reverb';
  if (type >= 40 && type <= 43) return /^(MIX|BAL)$/.test(code) ? 'Output' : /^(DT|FB|HRAT|HPF|LPF)/.test(code) ? 'Delay' : type < 42 ? 'Early reflections' : 'Reverb';
  if (/^(LSH|HSH|EQ)/.test(code)) return 'Equalizer';
  if (code === 'MIX') return 'Output';
  return type === 9 && /^(GATE|ATCK|HOLD|DCAY)$/.test(code) ? 'Gate' : 'Effect';
}
export const GROUPS = ['Amplifier', 'Effect', 'Bands', ...upTo(3).map((i) => `Filter ${i + 1}`), 'Voice 1', 'Voice 2', 'Equalizer', 'Parametric equalizer', 'Noise gate', 'Gate', 'Compressor', 'Expander', 'Limiter', 'Modulation', 'Chorus or delay', 'Delay', 'Early reflections', 'Reverb', ...upTo(8).map((i) => `Tap ${i + 1}`), 'Output'];

// ------------------------------------------------------------------ the effects
const NAMES = { // the unit's 15 characters, written out
  DigiDistortion: 'Digital Distortion', AmpSimulator: 'Amp Simulator', VintageFlanger: 'Vintage Flanger', MonoVntagPhaser: 'Mono Vintage Phaser', StreoVintPhaser: 'Stereo Vintage Phaser', 'RingMod.': 'Ring Modulator', 'Mod.Filter': 'Modulation Filter', 'MultiBandDyna.': 'Multi-band Dynamics',
  'Dyna.Filter': 'Dynamic Filter', 'Dyna.Flange': 'Dynamic Flange', 'Dyna.Phaser': 'Dynamic Phaser', TapeEcho: 'Tape Echo', MonoDelay: 'Mono Delay', StereoDelay: 'Stereo Delay', 'Mod.Delay': 'Modulation Delay', DelayLCR: 'Delay L, C, R', '8BandParaDelay': '8-band Parallel Delay', '8BandSeriDelay': '8-band Series Delay',
  '4Band2TapModDly': '4-band 2-tap Mod. Delay', '2Band4TapM.Dly': '2-band 4-tap Mod. Delay', '8MultiTapM.Dly': '8 Multi-tap Mod. Delay', '2Lng4ShrtM.Dly': '2 Long + 4 Short Mod. Delay', 'S.M.L.ModDly': 'Short + Medium + Long Mod. Delay', 'Early Ref.': 'Early Reflections', 'HQ. Pitch': 'High Quality Pitch',
  '3BandParaEQ': '3-band Parametric EQ', MultiFilter: 'Multi-filter', 'Reverb+Sympho': 'Reverb + Symphonic', 'Reverb->Sympho': 'Reverb -> Symphonic', 'Delay+E.Ref.': 'Delay + Early Reflections', 'Delay->E.Ref.': 'Delay -> Early Reflections', 'Dist->Delay': 'Distortion -> Delay', AcousticMulti: 'Acoustic Multi', BassPreAmp: 'Bass Preamp',
};
const longName = (n) => { const m = n.match(/^(Amp|Dist)Multi\((\w+)\)$/); return m ? `${m[1] === 'Amp' ? 'Amp' : 'Distortion'} Multi (${{ Cho: 'Chorus', Flng: 'Flanger', Trem: 'Tremolo', Phas: 'Phaser' }[m[2]]})` : NAMES[n] ?? n.replace(/(\w)(->|\+)(\w)/, '$1 $2 $3'); };
/** EFFECT[type] = {type, name, short (the unit's text), slots: [{s, code, kind, max, label, unit, start, group}]}. */
export const EFFECT = [];
for (const [type, short, list] of EFFECTS) EFFECT[type] = {
  type, short, name: longName(short),
  slots: list.split(' ').map((x) => { const [, s, code, kind] = x.match(/^(\d+):(.+):(\d+)$/), [label, unit, start] = nameOf(type, code), k = Number(kind); return { s: Number(s), code, kind: k, max: countOf(k) - 1, label, unit, start, group: groupOf(type, code) }; }),
};
export const ORDER = EFFECTS.map((e) => e[0]);
for (const e of EFFECT) for (const x of e.slots) { // the start value, as a number
  const t = x.start, raw = (v) => unitText(x.kind, v), all = upTo(x.max + 1);
  if (typeof t === 'string') { const i = all.findIndex((v) => raw(v) === t), near = () => all.reduce((a, v) => (Math.abs(parseFloat(raw(v)) - parseFloat(t)) < Math.abs(parseFloat(raw(a)) - parseFloat(t)) ? v : a), 0); x.first = i >= 0 ? i : near(); }
  else if (t === undefined) { const i = all.findIndex((v) => Number(raw(v)) === 0); x.first = i >= 0 ? i : x.max >> 1; }
  else x.first = Math.round(Math.min(1, t) * x.max);
}
for (const e of EFFECT) for (const b of ['EQ', 'PE']) { const f = e.slots.filter((x) => x.code.startsWith(b) && /\dF$/.test(x.code)); if (countOf(f[0]?.kind ?? 0) === 256) f.forEach((x, i) => { x.first = Math.round(x.max * (0.25 + 0.25 * i)); }); } // (bands with the same range)

// ------------------------------------------------------------------ a patch
const place = (s) => (s < 11 ? COMMON + 2 * s : OWN + s - 11);
export const word7 = (d, at) => (d[at] << 7) | d[at + 1];
export const setWord7 = (d, at, v) => { d[at] = (v >> 7) & 127; d[at + 1] = v & 127; };
export const readSlot = (d, s) => (s < 11 ? word7(d, place(s)) : d[place(s)]);
export const writeSlot = (d, s, v) => { if (s < 11) setWord7(d, place(s), v); else d[place(s)] = v; };
export const typeOf = (d) => { const t = word7(d, 0); return EFFECT[t] ? t : 0; };
export const nameIn = (d) => String.fromCharCode(...d.slice(NAME, NAME + NAME_LEN)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const setName = (d, t) => { for (const i of upTo(NAME_LEN)) { const c = String(t).charCodeAt(i); d[NAME + i] = c >= 0x20 && c < 0x7f ? c : 0x20; } };
/** A patch of our own: neutral values, the first three settings on the knobs. */
export function start(type, name = EFFECT[type].name) {
  const d = new Uint8Array(SIZE), e = EFFECT[type];
  setWord7(d, 0, type); setName(d, name);
  upTo(3).forEach((i) => setWord7(d, 2 + 2 * i, e.slots[i]?.s ?? NONE));
  for (const x of e.slots) writeSlot(d, x.s, x.first);
  return d;
}
/** The bytes as the unit can hold them: values inside their ranges, unused bytes kept. */
export function fit(data) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => (data?.[i] ?? 0) & 127), t = typeOf(d), e = EFFECT[t];
  setWord7(d, 0, t); d[SIZE - 1] = 0;
  for (const x of e.slots) if (readSlot(d, x.s) > x.max) writeSlot(d, x.s, x.max);
  for (const i of upTo(3)) { const k = word7(d, 2 + 2 * i); if (k !== NONE && !e.slots.some((x) => x.s === k)) setWord7(d, 2 + 2 * i, NONE); }
  for (const i of upTo(NAME_LEN)) if (d[NAME + i] < 0x20 || d[NAME + i] > 0x7e) d[NAME + i] = 0x20;
  return d;
}

// ------------------------------------------------------------------ the controls
const found = new Map(); // one control per group and display name; the effect says which are there
for (const t of ORDER) for (const x of EFFECT[t].slots) { const key = `${x.group} ${x.code}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') + (x.code === 'L->R' ? '1' : x.code === 'R->L' ? '2' : ''); if (!found.has(key)) found.set(key, { key, group: x.group, at: [] }); found.get(key).at[t] = x; }
const LISTED = 260;
const view = (x) => { const T = textsOf(x.kind, x.unit); return { label: x.label, help: `The unit shows ${x.code}`, ...(T.length <= LISTED ? { options: T.map((t, v) => [v, t]) } : { options: undefined, min: 0, max: x.max, format: (v) => T[v] ?? String(v) }) }; };
// the order inside a group: each effect's pages in turn, a new setting behind the one before it
const lines = new Map(GROUPS.map((g) => [g, []]));
for (const t of [...ORDER].sort((a, b) => EFFECT[b].slots.length - EFFECT[a].slots.length)) for (const g of GROUPS) {
  let at = -1; const l = lines.get(g);
  for (const x of EFFECT[t].slots.filter((y) => y.group === g)) { const c = [...found.values()].find((y) => y.at[t] === x), i = l.indexOf(c); if (i < 0) l.splice(++at, 0, c); else at = Math.max(at, i); }
}
const order = GROUPS.flatMap((g) => lines.get(g));
export const controls = order.map(({ key, group, at }) => ({
  key, group, ...view(at.find(Boolean)), at,
  get: (d) => { const x = at[typeOf(d)]; return x ? Math.min(readSlot(d, x.s), x.max) : 0; },
  set: (d, v) => { const x = at[typeOf(d)]; if (x) writeSlot(d, x.s, Math.max(0, Math.min(x.max, v))); },
  dynamic: (d) => { const x = at[typeOf(d)]; return x ? view(x) : { hidden: true }; },
}));
export const slotOf = (type, code) => EFFECT[type].slots.find((x) => x.code === code) ?? null;
/** The value of a setting by its display name, and back. */
export const valueOf = (d, code) => { const x = slotOf(typeOf(d), code); return x ? Math.min(readSlot(d, x.s), x.max) : null; };
export const textOf = (d, code) => { const x = slotOf(typeOf(d), code); return x ? unitText(x.kind, Math.min(readSlot(d, x.s), x.max)) : null; };
export const put = (d, code, v) => { const x = slotOf(typeOf(d), code); if (x && Number.isFinite(v)) writeSlot(d, x.s, Math.max(0, Math.min(x.max, Math.round(v)))); return !!x; };
