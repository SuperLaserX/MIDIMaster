// Effect names, setting names and value texts of the Roland RD-800 and RD-2000: from the texts of the operating system to those of the page.
import { split, signed } from './roland-ckp.js';
import { LISTS } from './roland-rd800-fw.js';

/** Types that need more than small letters. The rest: capital letter first. */
const TYPE = Object.fromEntries(split("2VOICE PITCH SHIFTER=2 voice pitch shifter|TIME CTRL DELAY=Time control delay|3TAP PAN DELAY=3 tap pan delay|4TAP PAN DELAY=4 tap pan delay|LOFI COMPRESS=LoFi compress|SPACE-D=Space-D|T-SCREAM=T-Scream|RE-201=RE-201|D-COMP=D-Comp|CE-1=CE-1|SDD-320=SDD-320|SBF-325=SBF-325|UNI-V=Uni-V|CRY WAH=Cry wah|SS PHASER=SS phaser|A.PIANO=Acoustic piano|E.PIANO=E.Piano|SYM.RESONCE=Sympathetic resonance|MKS-20 Tremolo=MKS-20 tremolo|ROTARY Type2=Rotary type 2|T-CTRL DELAY=Time control delay|2TAP DELAY=2 tap delay|3TAP TAP DELAY=3 tap delay|GM2 REVERB=GM2 reverb").map((s) => s.split('=')));
const PART = { OD: 'Overdrive', DS: 'Distortion', 'OD/DS': 'Drive', TWAH: 'touch wah', AWAH: 'auto wah', GTAMPSIM: 'Guitar amp', EP: 'E.Piano amp' };
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1), typeName = (s) => TYPE[s] ?? (s.includes('->') ? s.split('->').map((x, i) => (i ? PART[x]?.toLowerCase() ?? x.toLowerCase() : PART[x] ?? capital(x.toLowerCase()))).join(' > ') : capital(s.toLowerCase()));
/** The names of a list of types. A name that comes twice (the amplifier types also stand in the long list) gets a number. */
export const typeNames = (types) => { const names = types.map(([s]) => typeName(s)); return names.map((s, i) => (names.indexOf(s) === i ? s : `${s} (${names.slice(0, i + 1).filter((x) => x === s).length})`)); };

const KEEP = /^(LPF|HPF|LF|HF|Q|APF|A|B|S|M|L|\d+|Hz|LoFi)$/;
const WORDS = Object.fromEntries(split('Freq=frequency|FREQUENCY=frequency|Sw=switch|Fback=feedback|FBACK=feedback|DLY=Delay|DST=Distortion|FLN=Flanger|TWah=Touch wah|TWAH=Touch wah|AutoWah=Auto wah|AUTOWAH=Auto wah|ODGAIN=Overdrive gain|ODDRIVE=Overdrive|ODLEVEL=Overdrive level|OD=Overdrive|AtkIn=Attack in|AtkInPkg=Attack in, peak|BodyIn=Body in|PreDelay=Pre delay|CombBal=comb balance|CombA=Comb A|CombB=Comb B|RevB=Reverb B|Pkg=peak|Trans=transition|Accel=acceleration|CH-L=Left|CH-R=Right|AMP=amp|W/F=Wow / flutter|LoFi=LoFi|RESO=resonance|Sens=sensitivity|SENS=sensitivity').map((s) => s.split('=')));
/** The label of a setting, or of a choice for the control of an effect. */
export function fxLabel(s) {
  const w = s.replace(/^Rev Delay|^REV DLY/, 'Reverse delay').replace(/^Rev(?= |$)/, 'Reverb').replace(/^Band(\d) \((\d+)Hz\)$/, 'Band $1, $2 Hz').replace(/^BAND(\d)$/, 'Band $1').replace(/^Step 0?(\d+)$/, 'Step $1').replace(/^(Mid|Pitch|Vowel)(\d)/i, '$1 $2').replace(/^Head ([SML]) Pan$/, 'Head $1 pan').split(' ').map((x) => WORDS[x] ?? (KEEP.test(x) ? x : x.toLowerCase())).join(' ');
  return capital(w).replace(/ (?!Hz)([A-Z][a-z])/g, (x) => x.toLowerCase()).replace(/hf damp/i, 'HF damp').replace(/min rev time/, 'min reverb time');
}

const VALUE = Object.fromEntries(split('NORM=Normal|INV=Inverse|INVERSE=Inverse|TRI=Triangle|SQR=Square|SIN=Sine|SAW1=Saw 1|SAW2=Saw 2|TRP=Trapezoid|OLDCASE=Old case|NEWCASE=New case|MONOCASE=Mono case|OLDCASE MONO=Old case, mono|OLDCASE STEREO=Old case, stereo|REV=Reverb|MAIN+REV=Main and reverb|PRST=Preset|GTR AMP=Guitar amp|MVC=MVC|V-LINK=V-LINK|USB=USB|2ND=2nd|3RD=3rd|OD-2 TURBO=OD-2 turbo|OUT1=MIDI OUT 1|OUT2=MIDI OUT 2|MONO/LEGATO=Mono legato|TONE/LIVE SET=Tone or live set|TONE/PROGRAM=Tone or program|SMALL_ROOM=Small room|MEDIUM_ROOM=Medium room|LARGE_ROOM=Large room|MEDIUM_HALL=Medium hall|LARGE_HALL=Large hall|T-CTRL DELAY=Time control delay|DELAY->TREMOLO=Delay > tremolo|2TAP DELAY=2 tap delay|3TAP DELAY=3 tap delay|GM2 REVERB=GM2 reverb|ROOM1=Room 1|ROOM2=Room 2|HALL1=Hall 1|HALL2=Hall 2|TYPE1=Type 1|TYPE2=Type 2|TYPE3=Type 3|UPPER1=Upper 1|UPPER2=Upper 2|UPPER3=Upper 3|EQ=Equalizer|INT=The RD-2000|EXT=External instrument|IN=Input|OUT=Output|1:INF=1:infinite|Bypass=Off|BYPASS=Off|LIVE SET=Live set').map((s) => { const i = s.indexOf('='); return [s.slice(0, i), s.slice(i + 1)]; }));
const AS_IS = /^(\d|[A-Z]$|LPF|BPF|HPF|JC-|BG |MS1959|SLDN|OD-|FL\d|CHO$|[SML](\+[SML])+$|Hz$|ms$|-\d|CC)/;
/** A value of a list as the page shows it. */
export const valueText = (s) => VALUE[s] ?? (/^\d+ Hz$/.test(s) && parseInt(s, 10) >= 1000 ? `${parseInt(s, 10) / 1000} kHz` : /^\d+-(STAGE|STACK)$/.test(s) ? s.toLowerCase() : /^MS /.test(s) || AS_IS.test(s) ? s.replace(/^(BG|SLDN|MS) (\w+)/, (_, a, b) => `${a} ${b.toLowerCase()}`) : capital(s.toLowerCase()));
/** How a number shows. texts: the number of a list, or [first, step, decimals, with sign, unit]. */
export function look(texts, min) {
  if (typeof texts === 'number') {
    const s = LISTS[texts];
    if (s === 'pan') return { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') };
    if (s.startsWith('mix')) return { format: (v) => `${s[3]}${100 - v}:${v}${s[4]}` };
    const l = split(s).map(valueText);
    return l.length > 45 ? { format: (v) => l[v - min] ?? String(v) } : { options: l.map((x, i) => [min + i, x]) };
  }
  const [first, step, dec, sign, unit] = texts;
  if (first === min && step === 1 && !unit) return {};
  return { format: (v) => { const x = first + (v - min) * step; return (sign ? signed(x, dec) : x.toFixed(dec)) + (unit ? ` ${unit}` : ''); } };
}
/** Whether the texts are those of a switch between a rate or time and a note. */
export const isNoteSwitch = (texts) => /^(Hz|ms)\|Note$/.test(LISTS[texts] ?? '');

const JOB = Object.fromEntries(split('EXT START/STOP=External start / stop|PLAY/STOP=Play / stop|SONG RESET=Song to the start|SONG BWD=Song back|SONG FWD=Song forward|LIVE SET DOWN=Previous live set|LIVE SET UP=Next live set|PROGRAM DOWN=Previous program|PROGRAM UP=Next program|SCENE DOWN=Previous scene|SCENE UP=Next scene|AMP SIM SWITCH=Amp simulator switch|AMP SIM DRIVE=Amp simulator drive|MOD FX SWITCH=Modulation FX switch|MOD FX DEPTH=Modulation FX depth|MOD FX RATE=Modulation FX rate').map((s) => s.split('=')));
/** The list of jobs of a pedal, knob or button: the controllers by their usual names, then the rest. */
export const jobs = (list, ccName) => ({ options: split(LISTS[list]).map((s, i) => [i, /^CC\d/.test(s) ? ccName(i - 1) : JOB[s] ?? capital(s.toLowerCase())]), control: 'list' });
