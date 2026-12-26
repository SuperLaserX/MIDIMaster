// Effect names, parameter names and value texts of the RD-700GX family: from the texts of the operating system to those of the page.
import { LISTS } from './roland-rdgx-fw.js';
import { split, signed } from './roland-ckp.js';

/** Names of the multi-effects up to 84, by the name in the OS. */
const NAMES = Object.fromEntries(split('PIANO EFX:Piano effect|E.PIANO EFX:E.Piano effect|KR REVERB:KR reverb|THRU:Thru|EQUALIZER:Equalizer|SPECTRUM:Spectrum|ISOLATOR:Isolator|LOW BOOST:Low boost|SUPER FILTR:Super filter|STEP FILTER:Step filter|ENHANCER:Enhancer|AUTO WAH:Auto wah|HUMANIZER:Humanizer|SP.SIMULATR:Speaker simulator|PHASER:Phaser|STEP PHASER:Step phaser|MULT PHASER:Multi stage phaser|INF PHASER:Infinite phaser|RING MODLTR:Ring modulator|STEP R.MOD:Step ring modulator|TREMOLO:Tremolo|AUTO PAN:Auto pan|STEP PAN:Step pan|SLICER:Slicer|ROTARY:Rotary|VK ROTARY:VK rotary|CHORUS:Chorus|FLANGER:Flanger|STEP FLANGR:Step flanger|HEXA-CHORUS:Hexa-chorus|TREMOLO CHO:Tremolo chorus|SPACE-D:Space-D|3D CHORUS:3D chorus|3D FLANGER:3D flanger|3D S.FLANGR:3D step flanger|2BND CHORUS:2 band chorus|2BND FLANGR:2 band flanger|2BND S.FLN:2 band step flanger|OVERDRIVE:Overdrive|DISTORTION:Distortion|VS OVRDRIVE:VS overdrive|VS DIST:VS distortion|GTR AMP SIM:Guitar amp simulator|COMPRESSOR:Compressor|LIMITER:Limiter|GATE:Gate|DELAY:Delay|LONG DELAY:Long delay|SERIAL DLY:Serial delay|MOD DELAY:Modulation delay|3TP PAN DLY:3 tap pan delay|4TP PAN DLY:4 tap pan delay|MULTTAP DLY:Multi tap delay|REVERSE DLY:Reverse delay|SHUFFLE DLY:Shuffle delay|3D DELAY:3D delay|T-CTRL DLY:Time control delay|LONG TC DLY:Long time control delay|TAPE ECHO:Tape echo|LOFI NOISE:LoFi noise|LOFI COMPRS:LoFi compress|LOFI RADIO:LoFi radio|TELEPHONE:Telephone|PHONOGRAPH:Phonograph|PCH SHIFTER:Pitch shifter|2V P.SHIFTR:2 voice pitch shifter|S.P.SHIFTER:Step pitch shifter|REVERB:Reverb|GATED REV:Gated reverb|OVDRVCHO:Overdrive > chorus|OVDRVFLNGR:Overdrive > flanger|OVDRVDELAY:Overdrive > delay|DISTCHORUS:Distortion > chorus|DISTFLANGR:Distortion > flanger|DISTDELAY:Distortion > delay|ENHCHORUS:Enhancer > chorus|ENHFLANGER:Enhancer > flanger|ENHDELAY:Enhancer > delay|CHODELAY:Chorus > delay|FLNDELAY:Flanger > delay|CHOFLANGER:Chorus > flanger|SYM.RESONCE:Sympathetic resonance|VR CHORUS:VR chorus|VR TREMOLO:VR tremolo|VR AUTO WAH:VR auto wah|VR PHASER:VR phaser|ORGAN MULTI:Organ multi|LINEDRIVE:Line drive|SMALL PHASR:Small phaser|STEREO EQ:Stereo EQ|HEXA-CHO:Hexa-chorus|TREMOL CHO:Tremolo chorus|STEREO CHO:Stereo chorus|ST.FLANGER:Stereo flanger|STEP FLNGR:Step flanger|STEREO DLY:Stereo delay|TRIPLE DLY:Triple tap delay|QUAD.DELAY:Quadruple tap delay|2V PCH SFT:2 voice pitch shifter|FBK P.SFT:Feedback pitch shifter|GATE REV:Gated reverb|OVDRVFLN:Overdrive > flanger|OVDRVDLY:Overdrive > delay|DISTCHO:Distortion > chorus|DISTFLNGR:Distortion > flanger|ENHFLANGR:Enhancer > flanger|FLANGRDLY:Flanger > delay|CHOFLANGR:Chorus > flanger|CHORUS/DLY:Chorus / delay|FLANGR/DLY:Flanger / delay|CHO/FLNGR:Chorus / flanger|OLD CASE:old case|NEW CASE:new case|DYNO:Dyno|WURLY:Wurly|STAGE TWIN:stage twin|WAH:wah|RING MOD:ring modulator|OFF:Off|GM2 CHORUS:GM2 chorus|ROOM:Room|HALL:Hall|PLATE:Plate|GM2 REVERB:GM2 reverb|CATHEDRAL:Cathedral').map((s) => { const i = s.indexOf(':'); return [s.slice(0, i), s.slice(i + 1)]; }));
const AMPS = split('OLD CASE|NEW CASE|DYNO|WURLY|STAGE TWIN');
/** The types of a list as the pages name them. "*" marks the types for the tones of the SRX boards; those behind OLD CASE belong to the E.Piano tones. */
export function typeNames(types) {
  const piano = types.findIndex((t) => t[0] === 'OLD CASE');
  return types.map(([s], i) => (s[0] === '*' ? `${NAMES[s.slice(1)] ?? s.slice(1)} (SRX)` : piano >= 0 && i >= piano && s !== 'SYM.RESONCE' ? `E.Piano ${AMPS.includes(s) ? 'amp' : 'effect'}: ${NAMES[s].toLowerCase()}` : NAMES[s] ?? s));
}

const KEEP_CASE = /^(LPF|BPF|HPF|HF|LF|EQ|EP|LP|SP|Q|OD|OD-\d|JC-\d+|MS\S*|BG|SLDN|TRI|SQR|SIN|SAW\d|RND|[A-Z]|[SML](\+[SML])+|Hz|V-\d|C-\d|\d\S*)$/;
const nice = (s) => { const t = s.split(' ').map((w) => (KEEP_CASE.test(w) ? w : w.toLowerCase())).join(' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const WORDS = {
  Freq: 'Frequency', FREQ: 'frequency', 'W/F': 'wow/flutter', LoFi: 'LoFi', 'Vib/Cho': 'Vibrato/chorus', 'VIB/CHO': 'Vibrato/chorus', Sw: 'switch', Lev: 'level', LVL: 'Level', Thres: 'threshold', Wf: 'Woofer', Tw: 'Tweeter', Trans: 'transition', Deviat: 'deviation', Cho: 'Chorus', Treml: 'Tremolo', Trm: 'Tremolo', LoStp: 'Low step', HiStp: 'High step', Rt: 'rate', Hi: 'High',
  Dly: 'delay', DLY: 'delay', Dly1: 'Delay 1', Dly2: 'Delay 2', Rev: 'Reverse', Fbk: 'feedback', HFDmp: 'HF damp', Fltr: 'filter', 'F-Cutoff': 'filter cutoff', DiscNoise: 'Disc noise', Dist: 'distortion', ScratchNoise: 'Scratch noise', PreDly: 'pre delay', Bal: 'balance', Flngr: 'Flanger', Fln: 'Flanger',
  'R-Wf': 'Woofer', 'R-Tw': 'Tweeter', Sp: 'speed', Separat: 'separation', APhase: 'Anti-phase', StepRate: 'Step rate', HighRate: 'High rate', STEPRATE: 'Step rate', HIGHRATE: 'High rate', LOSTP: 'Low step', HISTP: 'High step', RT: 'rate', HI: 'High', CHO: 'Chorus', TRM: 'Tremolo', FLN: 'Flanger', FLNGR: 'Flanger', FBK: 'feedback', LEV: 'level', BAL: 'balance', DIST: 'Distortion',
};
export const fxLabel = (s) => nice(s.replace(/^P-Sft/, 'Pitch shift').replace(/ to Rev$/, ' to reverb').replace(/^Band(\d) \( ?(\d+)Hz\)$/, (_, n, f) => `Band ${n}, ${f} Hz`).replace(/^Step 0?(\d+)$/, 'Step $1').replace(/^REV DLY/, 'REVERSE DLY').replace(/^(Delay|Pch|Mid|Vowel|DELAY|PCH)(\d)/, (_, w, n) => `${{ Pch: 'Pitch', PCH: 'Pitch' }[w] ?? w} ${n}`).split(' ').map((w) => WORDS[w] ?? w).join(' ')).replace(/\bhf\b/, 'HF').replace(/^Lofi/, 'LoFi').replace(/ hz$/, ' Hz');
const WAVES = { TRI: 'Triangle', SQR: 'Square', SIN: 'Sine', SAW1: 'Saw 1', SAW2: 'Saw 2', TRP: 'Trapezoid', RND: 'Random', ms: 'ms' };
const valueText = (s) => (WAVES[s] ?? nice(s.replace(/^(ROOM|STAGE|HALL|SWEEP)(\d)$/, '$1 $2').replace(/^(\d+)-(STAGE|STACK)$/, (x) => x.toLowerCase())));
/** What an effect value shows. lists: the texts that a number means. */
export function fxLook(texts, min, lists = LISTS) {
  if (typeof texts === 'number') {
    const s = lists[texts];
    if (s === 'pan') return { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') };
    if (s.startsWith('mix')) return { format: (v) => `${s[3]}${100 - v}:${v}${s[4]}` };
    const l = split(s);
    return l.length > 40 ? { format: (v) => l[v - min] ?? String(v) } : { options: l.map((x, i) => [min + i, valueText(x)]) };
  }
  const [first, step, dec, sign, unit] = texts;
  if (first === min && step === 1 && !unit) return {};
  return { format: (v) => { const x = first + (v - min) * step; return (sign ? signed(x, dec) : x.toFixed(dec)) + (unit ? ` ${unit}` : ''); } };
}
/** Whether the texts are those of a switch between a rate or time and a note. */
export const isNoteSwitch = (texts, lists = LISTS) => /^(Hz|ms|msec)\|Note$/.test(lists[texts] ?? '');
