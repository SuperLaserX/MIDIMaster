// What a unit takes and how a sample becomes that (no DOM). A use is one way a unit plays samples:
//   { key, label, rates: { min, max } , choices: [Hz], bits: [16, 24], float: bool, channels: 2, limit: { seconds, per: 'channel' | 'length', text } }
// also: [bits it takes too, never written here]; plain: true - no extended WAV header; even: true - no chunk of odd length before the sound;
// aiff: true - it takes AIFF files too; exact: true - only the rates in `choices`, nothing between them.
// `per` says how the unit's memory counts: 'channel' - a stereo second takes two; 'length' - a second is a second.

import { readAudio, wavBytes, formatText } from './file.js';
import * as E from './edit.js';

const khz = (r) => `${r / 1000} kHz`;

/** Does the unit take this rate? */
const takesRate = (r, use) => (use.exact ? use.choices.includes(r) : r >= use.rates.min && r <= use.rates.max);

/** Why a file cannot be used this way, or null. info: probe() of file.js. */
export function refusal(info, use) {
  if (info.problem) return info.problem;
  if (info.kind !== 'wav' && !(use.aiff && info.kind === 'aiff')) return 'Not a WAV file';
  if (info.channels > (use.channels ?? 2)) return `${info.channels} channels`;
  if (!takesRate(info.rate, use)) return khz(info.rate);
  if (info.float ? !use.float : !use.bits.includes(info.bits) && !use.also?.includes(info.bits)) return `${info.bits}-bit${info.float ? ' float' : ''}`;
  if (use.plain && info.extended) return 'extended WAV header';
  if (use.even && info.oddChunk) return 'WAV header it does not read';
  return null;
}
/** Two uses at once: what both take. */
export const both = (a, b, more = {}) => ({
  rates: { min: Math.max(a.rates.min, b.rates.min), max: Math.min(a.rates.max, b.rates.max) }, choices: a.choices.filter((r) => b.choices.includes(r)),
  bits: a.bits.filter((x) => b.bits.includes(x)), float: a.float && b.float, channels: Math.min(a.channels ?? 2, b.channels ?? 2), ...(a.exact || b.exact ? { exact: true } : {}), ...more,
});

/**
 * The format a file gets. opts: { rate: 0 (keep where it can be) | Hz, bits: 0 | 16 | 24 | 32 | 'float', mono: '' | 'mix' | 'left' | 'right',
 * normalize: null | dB }. -> { rate, bits, float, channels, same: the file can be copied as it is }
 */
export function target(info, use, opts = {}) {
  const ok = (r) => takesRate(r, use);
  let rate = opts.rate && ok(opts.rate) ? opts.rate : info.rate;
  if (!ok(rate)) { // the same family (44.1 or 48 kHz) where there is one, never above the file's own rate when it can be helped
    const fam = use.choices.filter((r) => rate % r === 0 || r % rate === 0);
    const list = [...(fam.length ? fam : use.choices)].sort((a, b) => a - b);
    // exact rates have gaps (16 kHz between 11.025 and 22.05): there the next higher one keeps the whole sound
    rate = (use.exact && list.find((r) => r >= info.rate)) || (list.filter((r) => r <= rate).at(-1) ?? list[0]);
  }
  let bits; let float = false;
  if (opts.bits === 'float' && use.float) { bits = 32; float = true; } else if (use.bits.includes(opts.bits)) bits = opts.bits;
  else if (info.float ? use.float : use.bits.includes(info.bits)) { bits = info.bits; float = info.float; } else bits = info.bits <= 16 ? 16 : Math.max(...use.bits.filter((b) => b <= Math.max(24, info.bits)));
  const channels = opts.mono || info.channels > (use.channels ?? 2) ? 1 : info.channels;
  const same = !refusal(info, use) && !info.extended && !info.edited && rate === info.rate && bits === info.bits && float === info.float && channels === info.channels && opts.normalize == null;
  return { rate, bits, float, channels, same };
}
export const targetText = (info, t) => (t.same ? 'copied as it is' : formatText(t));

/** The changes themselves. sound: readAudio()'s; -> the bytes of the new WAV file, or null when say() returned false. */
export async function convert(sound, t, { mono = '', normalize = null } = {}, say = () => true) {
  let ch = sound.channels;
  if (t.channels < ch.length) ch = E.mono(ch, ch.length === 2 ? mono || 'mix' : 'mix');
  const from = sound.rate;
  ch = await E.resample(ch, from, t.rate, say);
  if (!ch) return null;
  if (normalize != null) ch = E.normalize(ch, normalize);
  else if (from !== t.rate && !t.float && E.peak(ch) > 1 && E.peak(sound.channels) <= 1) ch = E.normalize(ch, 0); // a new rate can overshoot
  return wavBytes({ channels: ch, rate: t.rate, bits: t.bits, float: t.float, dither: !t.float && t.bits === 16 && (sound.bits > 16 || from !== t.rate || !!sound.edited || normalize != null) });
}
/** Bytes ready for the unit: untouched where nothing has to change. */
export async function convertFile(bytes, info, use, opts, say) {
  const t = target(info, use, opts);
  return t.same ? { bytes, target: t } : { bytes: await convert(readAudio(bytes), t, opts, say), target: t };
}

/** Seconds of a unit's memory that sounds take: list of { frames, rate, channels }. */
export const memorySeconds = (list, limit) => list.reduce((s, x) => s + (x.frames / x.rate) * (limit.per === 'channel' ? Math.min(2, x.channels) * (limit.rate ? x.rate / limit.rate : 1) : 1), 0);

/** A name the unit takes: { length, chars, upper: capitals only, gap: '' before a number } of its rule, unique among `taken` (lower case names, without ending). */
export function sampleName(name, rule, taken = new Set()) {
  const gap = rule.gap ?? ' '; const plain = String(name).replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const base = [...(rule.upper ? plain.toUpperCase().replace(/\s+/g, '') : plain)].map((c) => (rule.chars(c.charCodeAt(0)) ? c : '_')).join('').replace(/\s+/g, ' ').trim().slice(0, rule.length).replace(/[. ]+$/, '') || 'Sample';
  let out = base;
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${base.slice(0, rule.length - String(i).length - gap.length).trimEnd()}${gap}${i}`;
  return out;
}
/** Names of the parts of a sound: "Break 01", "Break 02" ... within the rule's length. */
export const partName = (name, i, count, rule) => { const n = String(i + 1).padStart(Math.max(2, String(count).length), '0'); const gap = rule.gap ?? ' '; return `${name.slice(0, rule.length - n.length - gap.length).trimEnd()}${gap}${n}`; };
