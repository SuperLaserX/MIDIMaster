// The parameters of the Yamaha CP5 and CP50 as the editor shows them: value texts, voices by name, the settings of the chosen effect, pre-amplifier
// settings by its type, and what other settings hide (docs/devices/yamaha-cp5.md).
import { readValue, writeValue } from './yamaha-motif-format.js';
import { choice, noteText, noteValue } from './yamaha-motif-show.js';
import { MOX_TEXTS, startValues, LOW_PEAK } from './yamaha-cp5-map.js';
import { codeOf, loadPreAmp } from './yamaha-cp5-voices.js';
import { PHRASES, KITS } from './yamaha-cp5-data.js';

/** The unit moves the other note limit along: low is never above high. to: 1 the limit above, -1 the one below. */
export const keepLimits = (d, at, to) => { if ((d[at + to] - d[at]) * to < 0) d[at + to] = d[at]; };
/** What the unit does at a new effect type: the start values of its program. */
export function startEffect(_effects, slot, d, at) {
  const code = readValue(d, at, 6), v = startValues(`${code >> 8}.${code & 127}`, slot);
  for (let i = 0; i < 16; i++) writeValue(d, at + 4 + 2 * i, 1, v[i]);
  return d;
}

const M = 64, OFF_ON = [[0, 'off'], [1, 'on']], range = (n) => Array.from({ length: n }, (_, i) => i), PROGRAMS = range(128).map((i) => [i, String(i + 1)]), HIDE = { hidden: true };
export const number3 = (i) => String(i + 1).padStart(3, '0');
const list = (pairs) => ({ options: (min, max) => pairs.filter(([v]) => v >= min && v <= max) }), channels = range(16).map((i) => [i, String(i + 1)]);
const rule = (show, parse) => ({ show, parse }), plus = (n, digits = 0) => `${n > 0 ? '+' : ''}${n.toFixed(digits)}`, number = (t) => parseFloat(String(t).replace(',', '.'));
const linear = (middle, by, digits, word = '', sign = true) => rule((v) => { const n = (v - middle) * by; return `${sign ? plus(n, digits) : n.toFixed(digits)}${word}`; }, (t) => middle + Math.round(number(t) / by));
/** The value texts the MOX has for the settings both have. */
const amountText = (t) => /^[-+]?[\d.]+( ?(ms|s|Hz|kHz|dB))?$/.test(t);
const mox = Object.fromEntries(MOX_TEXTS.slice(0, 80).map(([from, l], i) => [`mox${i}`, l.slice(1).every(amountText) ? rule((v) => l[v - from] ?? String(v), (t) => { const w = String(t).replace(/\s/g, '').toLowerCase(), k = l.findIndex((x) => x.replace(/\s/g, '').toLowerCase() === w || (/\d/.test(w) && x.split(' ')[0] === w)); return k < 0 ? null : k + from; }) : list(l.map((t, k) => [k + from, t]))]));
const CC = { 1: 'modulation', 2: 'breath', 4: 'foot controller', 5: 'portamento time', 7: 'volume', 10: 'pan', 11: 'expression', 64: 'sustain', 65: 'portamento', 66: 'sostenuto', 67: 'soft', 71: 'resonance', 72: 'release', 73: 'attack', 74: 'cutoff', 75: 'decay', 88: 'foot switch', 91: 'reverb send' };
const ccs = range(96).map((i) => [i, i ? `${i}${CC[i] ? ` ${CC[i]}` : ''}` : 'off']);
export const cp5Formats = {
  ...mox, rxChannel: list([...channels, [16, 'all (omni)'], [127, 'off']]), txChannel: list([...channels, [127, 'off']]), curve: choice(['stretch', 'flat']), port: choice(['MIDI', 'USB']), memory: choice(['Preset 1', 'Preset 2', 'Preset 3', 'User 1', 'User 2', 'User 3', 'External 1', 'External 2', 'External 3']),
  program: list(range(40).map((i) => [i, `${'ABCD'[Math.floor(i / 10)]}${i % 10 + 1} (${number3(i)})`])), switchCc: list([...ccs, [98, '98 play / stop'], [99, '99 next program'], [100, '100 previous program']]), pedalCc: list(ccs), sustain: choice(['FC3, half pedal', 'FC3, no half pedal', 'FC4 / FC5']),
  toBend: choice(['off', 'modulation effect']), toPedal: choice(['off', 'volume', 'modulation effect']), toSwitch: choice(['off', 'vibrato', 'modulation effect off', 'power amplifier off']), latch: choice(['momentary', 'latch']), backing: choice(['drum phrase', 'user song', 'wave file']),
  beat: list(range(48).map((i) => [i, `${i % 16 + 1}/${[4, 8, 16][Math.floor(i / 16)]}`])), startKey: rule((v) => (v > 127 ? 'all' : noteText(v)), (t) => (/^\s*a/i.test(t) && !/\d/.test(t) ? 128 : noteValue(t))), micro: choice(['Equal temperament', 'Pure major', 'Pure minor', 'Pythagorean', 'Mean tone', 'Werckmeister', 'Kirnberger']),
  strike: choice(['top 3', 'top 2', 'top 1', 'normal', 'rear 1', 'rear 2', 'rear 3'], 61), hammer: choice(['soft 2', 'soft 1', 'normal', 'hard 1', 'hard 2'], 62),
};

// ------------------------------------------------------------------ the pre-amplifier by its type
const gain = ['Input gain', 28, 72, linear(64, 0.5, 1, ' dB')], volume = ['Volume', 0, 127], zeroTen = linear(0, 0.2, 1, '', false), both = linear(25, 0.4, 1), band = linear(64, 0.5, 1, ' dB');
const up = (l) => [l, 0, 50, zeroTen], tone = (l) => [l, 0, 50, both], db = (l) => [l, 40, 88, band];
const GRAND = { 9: ['Damper resonance', 10, 42, linear(26, 1, 0)] }, CP = { 0: up('Bass'), 1: up('Middle'), 2: up('Treble'), 3: ['Brilliance', 0, 2, null, [[0, 'low'], [1, 'medium'], [2, 'high']]], 4: volume, 14: gain };
const RD = { 0: tone('Bass'), 1: tone('Treble'), 2: up('Vibrato depth'), 3: up('Vibrato speed'), 4: volume, 14: gain }, DYNO = { 0: up('Bass boost'), 1: up('Normal'), 2: up('Overtone'), 4: volume, 14: gain };
const WR = { 0: tone('Bass'), 1: up('Mid boost'), 2: tone('Treble'), 3: up('Vibrato depth'), 4: volume, 14: gain }, DX = { 0: db('Low'), 1: db('Low mid'), 2: db('High mid'), 3: db('High'), 4: volume, 14: gain };
/** What the settings are, by the type of the pre-amplifier. */
export const PRE_AMP = { 0x0d30: GRAND, 0x1000: RD, 0x1001: RD, 0x1002: RD, 0x1100: RD, 0x1200: DYNO, 0x1300: WR, 0x1301: WR, 0x1400: CP, 0x1401: CP, 0x1600: DX };
/** The settings of the block "piano" that a knob can move. */
const PIANO = { 0: 'Decay', 1: 'Release', 2: 'Key-off noise', 4: 'Striking position', 6: 'Hammer stiffness' };

/** Which list of effect types a block uses. */
export const slotOf = (_effects, base) => ({ 300100: 'rev', 330000: 'mod', 340000: 'pow', 360100: 'mic' })[base];

/** The parameters of object `key`. spec: { cp5, parts: their names }; voices: its voices by number (yamaha-cp5-voices.js). */
export function cp5Params({ F, effects, spec, key, view, voices }) {
  const out = [], system = key === 'system', at = (base, off, i = 0) => { const b = F.blockAt(key, base, i); return b ? b.at + off : -1; };
  const codeAt = (d, i) => { const o = at('310000', 0, i); return codeOf(d[o], d[o + 1], d[o + 2]); }, preAt = (d, i) => { const o = at('320000', 0, i); return PRE_AMP[d[o] << 8 | d[o + 1]]; }, typeAt = (d, base, i) => { const o = at(base, 0, i); return o < 0 ? null : effects[slotOf(null, base)].types.get(readValue(d, o, 6)); };
  const BLOCKS = [['piano', '310000'], ['pre-amplifier', '320000'], ['modulation effect', '330000'], ['power amplifier', '340000']];
  const knobTarget = (v) => (v > 0 && v < 17 ? { part: Math.floor((v - 1) / 4), block: (v - 1) % 4 } : null), knobOptions = [[0, 'off'], ...range(16).filter((i) => spec.cp5 || (i < 8 && i % 4 < 3)).map((i) => [i + 1, `${spec.parts[Math.floor(i / 4)]}: ${BLOCKS[i % 4][0]}`]), [17, 'Reverb']];
  /** The names of the 16 settings a knob can move in its block. */
  const targetNames = (d, v) => {
    const t = knobTarget(v), T = v === 17 ? typeAt(d, '300100', 0) : t?.block > 1 ? typeAt(d, BLOCKS[t.block][1], t.part) : null, pre = t?.block === 1 ? preAt(d, t.part) : null;
    return (i) => (t?.block === 0 ? (i === 6 && !spec.cp5 ? undefined : PIANO[i]) : t?.block === 1 ? pre?.[i]?.[0] : T?.params.get(i)?.label);
  };
  for (const p of F.params(key, view)) {
    const { block: b, off, extra: x } = p, own = (o) => b.at + o, slot = slotOf(null, b.base);
    if (x.cp5 && !spec.cp5) continue;
    if (x.part) { out.push({ ...p, label: spec.cp5 ? p.label : p.label.replace(' 1', ''), ...(spec.cp5 || p.max < 3 ? {} : { options: p.options.slice(0, 3) }) }); continue; }
    if (x.bits) { for (const [n, label, only] of x.bits) if (!only || spec.cp5) out.push({ ...p, key: `${p.key}_b${n}`, label, min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => d[p.offset] >> n & 1, set: (d, v) => { d[p.offset] = (d[p.offset] & ~(1 << n)) | (v ? 1 << n : 0); } }); continue; }
    if (x.zone) {
      const bit = (n, label) => out.push({ ...p, key: `${p.key}_b${n}`, label, min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => d[p.offset] >> n & 1, set: (d, v) => { d[p.offset] = (d[p.offset] & ~(1 << n)) | (v ? 1 << n : 0); } });
      bit(5, `Plays the ${spec.name}`); bit(4, 'Plays over MIDI');
      out.push({ ...p, key: `${p.key}c`, label: 'MIDI channel', min: 0, max: 15, options: channels, get: (d) => d[p.offset] & 15, set: (d, v) => { d[p.offset] = (d[p.offset] & 0x30) | v; } });
      continue;
    }
    // ------------------------------------------------ effects
    if (x.fx !== undefined) { out.push({ ...p, dynamic: (d) => { const r = typeAt(d, b.base, b.i)?.params.get(x.fx); return r ? { hidden: false, label: r.label, min: r.min, max: r.max, options: r.options, format: r.format, parse: r.parse } : HIDE; } }); continue; }
    if (p.type === 6) {
      const known = effects[slot].options;
      out.push({ ...p, options: known, effectType: slot, dynamic: (d) => { const v = readValue(d, p.offset, 6); return { options: known.some(([o]) => o === v) ? known : [...known, [v, `Type ${v >> 8} / ${v & 127}`]] }; }, set: (d, v) => { if (readValue(d, p.offset, 6) === v) return; writeValue(d, p.offset, 6, v); startEffect(effects, slot, d, b.at); } });
      continue;
    }
    if (x.pre !== undefined) {
      out.push({ ...p, dynamic: (d) => {
        const r = preAt(d, b.i)?.[x.pre];
        return r ? { hidden: false, label: r[0], min: r[1], max: r[2], options: r[4], format: r[3]?.show, parse: r[3]?.parse } : HIDE;
      } });
      continue;
    }
    // ------------------------------------------------ voices, phrases, knobs
    if (x.voice) { // bank and program are one choice; the pre-amplifier comes with it
      const l = voices.options(), msb = p.offset - 1;
      out.push({ ...p, size: 2, min: 0, max: 0x1fffff, options: l, voice: true, get: (d) => codeAt(d, b.i), set: (d, v) => { if (codeAt(d, b.i) === v) return; d[msb] = v >> 14; d[msb + 1] = v >> 7 & 127; d[msb + 2] = v & 127; loadPreAmp(d, at('320000', 0, b.i), voices.name(v)); },
        dynamic: (d) => { const v = codeAt(d, b.i); return { options: l.some(([c]) => c === v) ? l : [...l, [v, `Voice ${d[msb]} / ${d[msb + 1]} / ${d[msb + 2] + 1}`]] }; } });
      continue;
    }
    if (x.limit) { out.push({ ...p, loads: true, set: (d, v) => { d[p.offset] = v; keepLimits(d, p.offset, x.limit); } }); continue; }
    if (x.lowBand) { out.push({ ...p, dynamic: (d) => ({ min: d[own(3)] ? LOW_PEAK : p.min }) }); continue; }
    if (x.lowShape) { out.push({ ...p, set: (d, v) => { d[p.offset] = v; if (v) d[own(1)] = Math.max(d[own(1)], LOW_PEAK); } }); continue; }
    if (x.quarter) { // the program keeps each fourth value, and 127 for +16
      out.push({ ...p, min: -16, max: 16, get: (d) => Math.round((d[p.offset] - M) / 4), set: (d, v) => { d[p.offset] = Math.min(127, M + 4 * v); }, format: (v) => `${v > 0 ? '+' : ''}${v}` });
      continue;
    }
    if (x.song) { const named = PHRASES.map((t, i) => [i, `${number3(i)} ${t}`]), plain = range(128).map((i) => [i, number3(i)]); out.push({ ...p, options: named, dynamic: (d) => { const drums = d[own(0)] === 0, l = drums ? named : plain; return d[own(0)] === 2 ? HIDE : { hidden: false, label: drums ? 'Phrase' : 'User song', options: l.some(([v]) => v === d[p.offset]) ? l : [...l, [d[p.offset], number3(d[p.offset])]] }; } }); continue; }
    if (x.kit) { const l = KITS.map((t, i) => [i, `${number3(i)} ${t}`]); out.push({ ...p, options: l, dynamic: (d) => ({ hidden: d[own(0)] === 2 }) }); continue; }
    if (x.knobBlock) { out.push({ ...p, options: knobOptions, dynamic: (d) => ({ options: knobOptions.some(([v]) => v === d[p.offset]) ? knobOptions : [...knobOptions, [d[p.offset], `Block ${d[p.offset]}`]] }) }); continue; }
    if (x.knobParam) { out.push({ ...p, options: range(16).map((i) => [i, String(i + 1)]), dynamic: (d) => { const v = d[p.offset - 1], name = targetNames(d, v); if (!v) return HIDE; const l = range(16).filter((i) => name(i)).map((i) => [i, name(i)]), now = d[p.offset]; return { hidden: false, options: l.some(([i]) => i === now) ? l : [...l, [now, `Setting ${now + 1}`]] }; } }); continue; }
    // ------------------------------------------------ what other settings hide
    if (x.fixed) { out.push({ ...p, dynamic: (d) => ({ hidden: d[own(16)] !== 4 }) }); continue; }
    if (x.split) { out.push({ ...p, dynamic: (d) => ({ hidden: !d[own(14)] }) }); continue; }
    if (x.root) { out.push({ ...p, dynamic: (d) => ({ hidden: !d[own(7)] }) }); continue; }
    if (x.rxOf) { out.push({ ...p, label: spec.cp5 ? p.label : p.label.replace(' 1', ''), dynamic: (d) => ({ hidden: !d[own(48)] }) }); continue; }
    if (x.number) { out.push({ ...p, ...(p.label === 'Program' ? { options: PROGRAMS } : { input: 'number' }) }); continue; }
    if (!spec.cp5 && / 1$/.test(p.label) && p.group === 'Pedals') { out.push({ ...p, label: 'Foot controller' }); continue; }
    out.push(system || spec.cp5 ? p : { ...p, group: p.group.replace(/^Foot controller 1$/, 'Foot controller') });
  }
  if (!spec.cp5) for (const p of out) p.group = p.group.replace(/^Foot controller 1$/, 'Foot controller');
  // the switch of a card stands first in it
  const cards = new Map(), leads = (p) => p.label === p.group || (p.label === 'Part' && p.off !== 0) || /^(Noise gate|Compressor)$/.test(p.label);
  for (const p of out) { const id = `${p.key.split('_')[0]}|${p.section}|${p.group}`; cards.set(id, [...(cards.get(id) ?? []), p]); }
  return [...cards.values()].flatMap((l) => [...l.filter(leads), ...l.filter((p) => !leads(p))]);
}

/** The messages of one changed setting. */
export const sendCp5 = (F) => (p, v, d, ctx) => {
  const block = p.block.at, bytes = (from, n) => F.change(ctx, [p.block.addr[0], p.block.addr[1], p.block.addr[2] + from], Array.from(d.subarray(block + from, block + from + n)));
  if (p.voice) return [bytes(1, 1), bytes(2, 1)]; // bank, then program; the unit loads the pre-amplifier of the voice
  // The unit loads the start values of the type. It forgets the 128 of those above 127 in its dumps until they are sent once.
  if (p.effectType) return [bytes(p.off, 2), ...range(16).filter((i) => d[block + 4 + 2 * i]).map((i) => bytes(4 + 2 * i, 2))];
  return F.sendParam(p, v, d, ctx);
};
