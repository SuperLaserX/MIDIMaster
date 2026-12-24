// Neutral values for the effects of the Sony DPS units: a start for a new program, a new structure or a new effect, and for the
// demo unit's presets. Chosen by what a parameter is called and how its values read; our own, not those of any factory preset.
import { writeParam } from '../../core/model/memmap.js';
import { hzText } from './sony-dps-kit.js';

const clamp = (v, p) => Math.max(p.min, Math.min(p.max, v));
const MS = [[/trigger delay|(on|off) delay/, 0], [/attack/, 10], [/rising|falling/, 1000], [/hold|sustain|mask/, 100], [/release|decay/, 300], [/early/, 15], [/pre ?delay|direct delay|dry signal/, 20], [/feedback|fdbk|length/, 250]];
/** Which of several the name says ("tap 3 level", "LFO 2 depth"): 1 when it says none. */
const nth = (name) => Number(/(?:tap|rfl\.|delay|PEQ|LFO|feedback|LPF|HPF|time) (\d+)/.exec(name)?.[1] ?? 1);
const HZ = [[/bass/, 200], [/PEQ|mid/, 1000], [/treble|HB/, 4000], [/HPF/, 20], [/LPF|cutoff/, 20000]];
const nearest = (list, f) => list.reduce((p, x) => (Math.abs(f(x[1])) < Math.abs(f(p[1])) ? x : p))[0];

function choice(p, name, off) {
  const list = p.options, texts = list.map(([, t]) => String(t)), last = texts.at(-1);
  if (texts[0] === 'off' && /on\/off$|^round$/.test(name)) return list[off?.test(name) ? 0 : 1][0];
  if (/Hz$/.test(last)) { const band = /^PEQ(\d)/.exec(name)?.[1], hz = band ? 80 * 3.2 ** band : HZ.find(([re]) => re.test(name))?.[1] ?? 1000; return nearest(list, (t) => Math.log(hzText(t) / hz)); }
  if (last === 'thru') return list.at(-1)[0];
  if (/ ?q$/.test(name)) return nearest(list, (t) => parseFloat(t) - 1);
  if (/^[A-G]#?-?\d$/.test(texts[0]) || (list.length === 5 && /'$/.test(last))) return list[Math.round(list.length / 2 - 0.5)][0]; // a note, the length of an organ pipe
  if (/^stage number/.test(name)) return list[4][0];
  if (name === 'mode' && texts.includes('LFO')) return list[texts.indexOf('LFO')][0];
  const none = texts.findIndex((t) => t === 'off' || t === '0' && texts[0] === '-');
  return list[Math.max(0, none)][0];
}

function number(p, name, seed) {
  const top = String(p.format?.(p.max) ?? p.max), low = String(p.format?.(p.min) ?? p.min), mid = Math.round((p.min + p.max) / 2), has = (re) => re.test(name), more = seed % 5;
  const typed = (t) => { const v = p.parse?.(t); return Number.isFinite(v) ? clamp(v, p) : p.min; };
  if (has(/range from$|limit min$/)) return p.min;
  if (has(/range to$|limit max$/)) return p.max;
  if (has(/exciter level$/)) return typed('30 %');
  if (has(/mod(ulation)?( ?\d)?$|f\.mod|intensity|KBD track|velocity|sweep|shifting|vibrato|fine|coarse|bend|^pitch|note interval/)) return p.min < 0 || /^-\s*L?\d/.test(low) ? typed('0') : p.min;
  const early = Number(/^early ref\. ?(\d+)/.exec(name)?.[1] ?? 0); // one of up to 48 reflections of a room
  if (early && has(/time$/)) return typed(`${9 * early + ((5 * early) % 7)} ms`);
  if (early && has(/level$/)) return typed(`${Math.round(50 * 0.93 ** early)} %`);
  if (has(/^reverb time$/)) return typed(String(1.5 + 0.5 * more));
  if (has(/^(gate|envelope) time/)) return typed('300 ms');
  if (/sec|word/.test(top) && has(/time|delay|length|interval|width/)) {
    const base = MS.find(([re]) => re.test(name))?.[1], n = nth(name), ms = (base ?? (has(/tap/) ? 60 * n : 150 * n)) * (has(/early|cross/) ? n : 1) * [1, 1.25, 1.5, 0.75, 2][more];
    return typed(`${ms.toFixed(2)} ms`);
  }
  if (/km\/h/.test(top)) return typed('60 km/h');
  if (/\d m$/.test(top)) return typed(has(/min/) ? '5' : '50');
  if (/Hz$/.test(top)) return typed(`${has(/S\/H/) ? 0 : has(/^OSC/) ? 100 : has(/horn|rotor/) ? (has(/slow/) ? 0.7 : 6) : 0.4 + 0.2 * more} Hz`);
  if (/°$/.test(top)) return has(/step$/) ? typed('180') : p.min;
  if (has(/panpot|\bpan$/)) return has(/^(input|output) panpot$/) ? p.min : mid;
  if (has(/depth/)) return typed(`${30 + 10 * more} %`);
  if (has(/damping/)) return p.max;
  if (has(/feedback|fdbk|resonance/) && !/dB/.test(top)) return /%/.test(top) ? typed(`${15 + 5 * more} %`) : typed('20');
  if (has(/hysterisis/)) return typed('5 %');
  if (has(/threshold/)) return typed(/dB/.test(top) ? '-20 dB' : '25 %');
  if (has(/ratio/)) return typed('2');
  if (/dB/.test(top)) return typed(has(/target|max /) ? '6 dB' : '0 dB');
  if (has(/^start level/)) return typed('0 %');
  if (has(/tap \d+ level/)) return nth(name) > 4 ? p.min : typed('50 %');
  if (has(/mix level|sustain level|early|cross/)) return typed('60 %');
  if (has(/level$/)) return typed(p.max > 100 || /%/.test(top) ? '100 %' : '80');
  return /^\+?0$|^0\D/.test(low) && has(/fine|tune/) ? p.min : mid;
}

/** A neutral value for a parameter as its page shows it (its dynamic parts filled in). off: the switches that start off. */
export const neutralValue = (p, { seed = 0, off = null } = {}) => { const name = (p.name ?? p.label).replace(/ ch\d$/, ''); return p.options ? choice(p, name, off) : number(p, name, seed); };

/** Neutral values into every parameter of the list. hidden: also those the page does not show now. unit: what the editor knows of the
 *  unit; the texts are read in ms, % and q whatever its System page has. */
export function neutralize(unit, d, params, { hidden = false, ...how } = {}) {
  const { time, level, q } = unit; Object.assign(unit, { time: 1, level: 0, q: 0 });
  for (const pass of [0, 1]) for (const p of params) { // twice: a mode shows and hides others
    if (p.readOnly) continue;
    const v = p.dynamic ? { ...p, ...p.dynamic(d) } : p;
    if (!v.hidden || (hidden && pass === 0)) writeParam(d, v, neutralValue(v, how));
  }
  Object.assign(unit, { time, level, q });
  return d;
}
