// Neutral values for the effects of the Yamaha DEQ7, REV5 and SPX1000: a start for a new memory or a new type, and for the demo
// unit. Chosen by what a parameter is called on the display and how its values read; our own, not those of any ROM memory.
import { parseText } from './yamaha-spx1000-common.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const LOW = (_lo) => _lo, HIGH = (_lo, hi) => hi, ZERO = (lo, hi) => clamp(0, lo, hi);
const part = (u) => (lo, hi) => Math.round(lo + u * (hi - lo));
const varies = (list) => (_lo, _hi, seed) => list[seed % list.length];
/** [what the name says, a text of the display or a function of the range]. The first that fits. */
const RULES = [
  [/^(CO|DI|CH|SY|EX|RV)$/, 'On'], [/ EQ\.?$/, 'SHLV'], [/^(REC\. MODE|MIDI TRG\.|INPUT TRG|ANALOG TRG|OUT PHASE|BASE KEY|START|LOOP|TYPE|MODE|ER TYPE|EQ|Ft\.CTRL|CONTROL|CTL TYPE)$/, LOW], [/^END$/, HIGH],
  [/LOW (FRQ\.|F)$|BASS FREQ$/, '100 Hz'], [/MID (FRQ\.?|F)$/, '1.0 kHz'], [/HI (FRQ\.|F)$|TREBLE FREQ$/, '8.0 kHz'], [/^F CENTER$/, '500 Hz'],
  [/BAND1 FREQ$/, '125 Hz'], [/BAND2 FREQ$/, '500 Hz'], [/BAND3 FREQ$/, '2.0 kHz'], [/BAND4 FREQ$/, '8.0 kHz'], [/^(EX\. )?HPF (FRQ|F)$/, '2.0 kHz'], [/[HL]PF|NOTCH/, 'THRU'],
  [/(^| )Q$/, '1.4'], [/THRSLD$|^THRESHOLD$|THRS$/, (lo) => lo + 15], [/RATIO$/, '2.0'],
  [/^GATE LVL$/, ZERO], [/^(A\.)?TRG\.? (LVL|LEVEL)$/, 20], [/^BALANCE|^OUT LVL|^([123] )?LEVEL$/, '100 %'], [/BAL$|BALANCE$|MIX|LEVEL$|LVL$/, '50 %'],
  [/^REV2 TIME$/, (_lo, hi, seed) => (hi === 100 ? 10 : 20 + seed % 5)], [/^(REV1? TIME|(RV\.|PLT|HAL) RT)$/, varies(['2.0s', '1.5s', '2.5s', '3.0s', '1.2s'])], [/^[WHD] DECAY$/, 10],
  [/HIGH$/, '0.7'], [/LOW$/, '1.0'], [/DIF/, '7'], [/^DENSITY$/, HIGH], [/^SPACE MOD$/, '3'],
  [/(FINE|PITCH)$/, ZERO], [/^[123LR] F\.B/, ZERO], [/^FB GAIN$/, ZERO], [/F\.B|FB\d GAIN$/, '25 %'],
  [/^DET\. DLY$|^TRG\.? DLY$/, (lo, hi) => clamp(0, lo, hi)], [/INI DLY$/, '20 ms'], [/^(REV|ER|RV\.|PLT|HAL|REV[12]) DLY$/, '30 ms'], [/^MOD\.\s?DLY/, '3 ms'],
  // up to 1 s: a first reflection; longer: an echo
  [/^Cch DLY$/, (_lo, hi) => (hi > 10000 ? 5000 : 150)], [/^Rch DLY$/, (_lo, hi) => (hi > 10000 ? 3750 : 230)], [/^Lch DLY$/, (_lo, hi, seed) => (hi > 10000 ? 2500 + 500 * (seed % 3) : 190)], [/^RFB DLY$/, '375 ms'], [/^LFB DLY$/, '250 ms'],
  [/^FB\d? DLY$/, '300 ms'], [/^[123LR] DLY$/, '10 ms'], [/^DELAY$/, (_lo, hi) => (hi === 14000 ? 3000 : 10)], [/DELAY$|DLY$/, varies(['300 ms', '200 ms', '400 ms'])], // DELAY: the REV5's echo, or the time a pitch change or a compressor waits
  [/(FRQ\.?|SPEED|LFO FREQ)$/, varies(['0.5Hz', '0.3Hz', '0.8Hz', '1.0Hz'])], [/^F DEPTH$/, '3'], [/^AM DEPTH$|^CH\.AM DEPTH$/, '20 %'], [/^PHASE$/, '0'],
  [/^WIDTH$/, '8.0 m'], [/^HEIGHT$/, '4.0 m'], [/^LIS\. POSI\.$/, 'CENT.'], [/^WALL VARY$/, '5'], [/^ROOM SIZE$/, '2.0'], [/^LIVENESS$/, '5'], [/^ER NUMBER$/, '10'],
  [/ATTACK$/, '10 ms'], [/MSK$/, LOW], [/^HOLD$/, '300 ms'], [/RELEASE$|RELS$/, '200 ms'], [/^PANNING$/, '500 ms'], [/^SHIFT$/, HIGH], [/^SLOPE$/, LOW],
];
/** A neutral value of the parameter `name` (its name on the display), lowest to highest value, `text`: value => its text. */
export function neutral(name, lo, hi, text, seed = 0) {
  const first = String(text(lo)).trim(), last = String(text(hi)).trim();
  if (lo < 0 && hi > 0 && /dB$/i.test(first)) return seed ? clamp(((seed * 7 + name.length * 3) % 9) - 4, lo, hi) : 0; // an equaliser band
  if (/^-\d+ ?dB$/.test(first) && /^\+/.test(last)) return parseText(text, lo, hi, '+6 dB');
  if (name === 'DEPTH' && / m$/.test(last)) return parseText(text, lo, hi, '10 m');
  const rule = RULES.find(([re]) => re.test(name))?.[1] ?? (/DEPTH\d?$|DPT$|DIST/.test(name) ? varies(['40 %', '50 %', '30 %']) : part(0.5));
  const v = typeof rule === 'function' ? rule(lo, hi, seed) : rule;
  return clamp((typeof v === 'string' ? parseText(text, lo, hi, v) : v) ?? part(0.5)(lo, hi), lo, hi);
}
