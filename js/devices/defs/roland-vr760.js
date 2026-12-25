// Roland VR-760 "V-Combo" (2003): the registration that plays (tone wheel organ with drawbars, piano part, synth part with 40
// multi-effects, reverb, rhythm), the 64 registrations of the user memory and the system settings over SysEx. Ranges, first values,
// effects and their texts from its own OS (roland-ckp-fw.js, by tools/roland/ckp). docs/devices/roland-vr760.md
import { dt1, intToAddr } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { srxLabel } from './roland-xv-map.js';
import { MFX, LISTS } from './roland-ckp-fw.js';
import { ckp, A, range, split, listed, around, noteName, signed, drawbar, barRow, orOff, OFF_ON, CHANNEL, FEET, TUNE, SPEAKER } from './roland-ckp.js';
import { ckpTranslator } from './roland-ckp-translate.js';
import { ckpTones } from './roland-ckp-tone.js';

const N = 'VR-760', MODEL = [0x00, 0x5f], ZERO = 32768;

// ------------------------------------------------------------------ tones
const at3 = (msb, lsb, pc) => msb * 16384 + lsb * 128 + pc;
/** [sound button, tones]: the tones of a button as [bank and program, name]. The bank bytes are 87/64 (piano), 87/65 (synth), 87/66 (synth, timbre), 86/64 (rhythm). */
const row = (lsb, from, names, msb = 87) => split(names).map((s, i) => [at3(msb, lsb, from + i), s]);
const SYNTH = 'Orch Strings|European Str|Jupiter8 Str|Real Choir|Female Vox|Jazz Scat|BrassSection|ConcertBrass|OB Fat Brass|Vintage Lead|Dual Lead|Retro Lead|OB Pad|2.3 Pad|Glassy Pad|Ac Bass|FretlessBass|Hefty Bass';
const of3 = (i) => split(SYNTH).slice(3 * i, 3 * i + 3).join('|');
/** The boards behind the bank LSB 0-26 (patches: MSB 93, rhythm sets: 92). */
const SRX = [1, 2, 3, 4, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 8, 9, 9, 9, 9, 10, 11, 0, 12];
const srxTones = (msb, word) => range(12, (k) => SRX.flatMap((id, lsb) => (id === k + 1 ? [lsb] : [])).flatMap((lsb, i) => range(128, (pc) => [at3(msb, lsb, pc), `${word} ${i * 128 + pc + 1}`])));
const SRX_PATCHES = srxTones(93, 'Patch'), SRX_SETS = srxTones(92, 'Rhythm set').map((l) => l.slice(0, 128));
const GROUPS = {
  p: [['Acoustic piano', row(64, 0, 'ConcertGrand|Classical Pf|European Pf')], ['Electric piano', row(64, 3, 'Rhodes Mark1|Rhodes Mark2|Dyno Rhodes')], ['Other piano', row(64, 6, 'Wurly Piano|Clav|Harpsichord')]],
  y: [
    ...split('Strings|Choir|Brass|Synth lead|Synth pad|Bass').map((s, i) => [s, row(65, 3 * i, of3(i))]),
    ['Rhythm sets', row(64, 0, 'VR Pops Kit|VR Rock Kit|VR R&Bs Kit|VR Jazz Kit', 86)], ['Timbre tones', row(66, 0, SYNTH)], ['User rhythm set', row(0, 0, 'User rhythm set', 86)],
    ...SRX_PATCHES.map((l, i) => [srxLabel(i + 1), l]), ...SRX_SETS.map((l, i) => [`SRX-${String(i + 1).padStart(2, '0')} rhythm sets`, l]),
  ],
};
/** Number in its list, name and list of every tone by its bank and program. */
const TONE_AT = Object.fromEntries(Object.entries(GROUPS).map(([k, l]) => [k, new Map(l.flatMap(([, tones], g) => tones.map(([v, s], i) => [v, { v, n: i + 1, name: s, g }])))]));
const toneOptions = (k, g) => GROUPS[k][g][1].map(([v, s]) => { const { n } = TONE_AT[k].get(v); return [v, /^(Patch|Rhythm set) \d/.test(s) ? s : `${n} ${s}`]; });
const ALL_TONES = Object.fromEntries(Object.keys(GROUPS).map((k) => [k, GROUPS[k].flatMap((_, g) => toneOptions(k, g))]));
const otherTone = (v) => `Bank ${v >> 14}/${(v >> 7) & 127}, program ${(v & 127) + 1}`;
/** The three bank and program bytes of a part as the sound button and the tone. */
const tone = (add, base, b) => {
  const k = b.key, at = base + 1, lists = GROUPS[k], now = (d) => at3(d[at], d[at + 1], d[at + 2]), put = (d, v) => { d[at] = v >> 14; d[at + 1] = (v >> 7) & 127; d[at + 2] = v & 127; };
  const send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(b.at + 1), Array.from(d.slice(at, at + 3)));
  const groupOf = (d) => TONE_AT[k].get(now(d))?.g ?? lists.length, groups = lists.map(([s], i) => [i, s]), first = lists[0][1][0][0];
  add({ at: 1, size: 2, group: 'Tone', label: 'Sound button', min: 0, max: lists.length, default: 0, options: groups, relayout: true, get: groupOf, set: (d, v) => { if (v < lists.length && v !== groupOf(d)) put(d, lists[v][1][0][0]); }, send, dynamic: (d) => (groupOf(d) < lists.length ? {} : { options: [...groups, [lists.length, 'Other bank']] }) });
  add({ at: 3, group: 'Tone', label: 'Tone', min: 0, max: at3(127, 127, 127), default: first, program: true, control: 'list', options: ALL_TONES[k], get: now, set: put, send, dynamic: (d) => { const g = groupOf(d), v = now(d); return { options: g < lists.length ? toneOptions(k, g) : [[v, otherTone(v)]] }; } });
  return [1, 2, 3];
};

// ------------------------------------------------------------------ multi-effects of the synth part
const FX = { type: 0x14, control: 0x17, at: 0x1b, params: 32, end: 0x9b };
const FX_NAMES = split('Through|Stereo EQ|Overdrive|Distortion|Phaser|Spectrum|Enhancer|Auto wah|Rotary|Compressor|Limiter|Hexa-chorus|Tremolo chorus|Space-D|Stereo chorus|Stereo flanger|Step flanger|Stereo delay|Modulation delay|Triple tap delay|Quadruple tap delay|Time control delay|2 voice pitch shifter|Feedback pitch shifter|Reverb|Gated reverb|Overdrive > chorus|Overdrive > flanger|Overdrive > delay|Distortion > chorus|Distortion > flanger|Distortion > delay|Enhancer > chorus|Enhancer > flanger|Enhancer > delay|Chorus > delay|Flanger > delay|Chorus > flanger|Chorus + delay|Flanger + delay|Chorus + flanger');
const WORDS = {
  FREQ: 'frequency', MID1: 'mid 1', MID2: 'mid 2', HI: 'high', ACCEL: 'acceleration', SEPARATE: 'separation', SEP: 'separation', DEV: 'deviation', CHO: 'chorus', TREM: 'tremolo', BAL: 'balance', DLY: 'delay', FBK: 'feedback', FLG: 'flanger', ENH: 'enhancer', DIST: 'distortion',
  OD: 'overdrive', PREDELAY: 'pre delay', DELAYTIME: 'delay time', SENS: 'sensitivity', HFDMP: 'HF damp', HF: 'HF', Q: 'Q', L: 'L', R: 'R', C: 'C', A: 'A', B: 'B',
};
/** The fixed frequencies of the spectrum's bands (effects list of the manual). */
const BANDS = [250, 500, 1000, 1250, 2000, 3150, 4000, 8000];
const fxLabel = (s) => { const band = /^Band (\d)$/.exec(s); if (band) return `Band ${band[1]}, ${BANDS[band[1] - 1]} Hz`; const t = s.toUpperCase().split(' ').map((w) => WORDS[w] ?? w.toLowerCase()).join(' '); return (t.charAt(0).toUpperCase() + t.slice(1)).replace(/ion drive$/, 'ion').replace(/^Overdrive drive$/, 'Overdrive'); };
const valueText = (s) => (/^(LPF|HPF|BPF)$/.test(s) ? s : /^[\d.:+]+$/.test(s) ? s : s.charAt(0) + s.slice(1).toLowerCase()).replace(/([a-z])(\d)$/, '$1 $2');
/** The unit of the numbers of a parameter, from the effects list of the manual. */
const unitOf = (label, texts) => ([0, 1, 2, 6, 7, 15, 19].includes(texts) ? 'Hz' : [12, 16, 20, 21].includes(texts) || label === 'Gate Time' ? 'ms' : texts === 10 || /Gain$|^Band/.test(label) ? 'dB' : label === 'Phase' ? '°' : /^(Feedback|\w+ Fbk)$/.test(label) ? '%' : /^Fine/.test(label) ? 'cents' : /^Coarse/.test(label) ? 'semitones' : '');
const withUnit = (s, u) => (u && /^[+-]?[\d.]+$/.test(s) ? `${s}${/[°%]/.test(u) ? '' : ' '}${u}` : s);
/** What an effect value shows. */
function look(label, texts, min) {
  const u = unitOf(label, texts);
  if (typeof texts === 'number') {
    const s = LISTS[texts];
    if (s === 'pan') return { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') };
    if (s === 'mix') return { format: (v) => `D${100 - v}:${v}W`, help: 'D is the direct sound, W the sound of the effect.' };
    const l = split(s);
    if (/^A100/.test(s)) return { format: (v) => { const [a, b] = l[v - min].split(':').map((x) => parseInt(x.replace('A', ''), 10)); return `A${a}:${b}B`; } };
    return l.length > 40 ? { format: (v) => withUnit(l[v - min] ?? String(v), u) } : { options: l.map((x, i) => [min + i, withUnit(valueText(x), u)]) };
  }
  const [first, step, dec, sign] = texts;
  return first === min && step === 1 && !u ? {} : { format: (v) => { const x = first + (v - min) * step; return withUnit(sign ? signed(x, dec) : x.toFixed(dec), u); } };
}
const nib = (v) => [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15], BY_NUMBER = MFX.map((t) => new Map(t[2].map((p) => [p[0], p])));
/** Type 0 has no settings. The first values of a type: the four controls off, and the 32 parameters. */
const fxFirst = (t) => [0, 0, 0, 0, ...range(FX.params, (k) => ZERO + (BY_NUMBER[t].get(k)?.[2] ?? 0)).flatMap(nib)];
const effect = (add, base, b) => {
  const type = (d) => Math.min(d[base + FX.type], MFX.length - 1), controls = (d) => split(MFX[type(d)][1]);
  add({
    at: FX.type, min: 0, max: MFX.length - 1, default: 0, group: 'Effect', label: 'Type', options: FX_NAMES.map((s, i) => [i, `${String(i).padStart(2, '0')} ${s}`]), relayout: true,
    help: 'A new type starts with the first values that the unit gives it.',
    after: (d, v) => { d.set(fxFirst(Math.min(v, MFX.length - 1)), base + FX.control); return null; },
    send: (v, ctx, d, from) => { const t = Math.min(v, MFX.length - 1); return dt1(MODEL, ctx.deviceId, intToAddr(b.at + FX.type), [t, d[base + FX.type + 1], d[base + FX.type + 2], ...(from ? d.slice(base + FX.control, base + FX.end) : fxFirst(t))]); },
  });
  add({ at: FX.control, min: 0, max: 16, default: 0, group: 'Effect', label: 'Control knob changes', options: range(17, (k) => [k, String(k)]), dynamic: (d) => { const l = controls(d); return { hidden: l.length < 2, max: l.length - 1, options: l.map((s, k) => [k, fxLabel(s)]) }; }, help: 'What the [MFX CONTROL] knob of the unit changes.' });
  for (let i = 1; i < 4; i++) add({ at: FX.control + i, min: 0, max: 16, default: 0, group: 'Not shown', label: `Control ${i + 1}`, hidden: true, help: 'The unit has one control knob. Kept as it is.' });
  for (let k = 0; k < FX.params; k++) {
    add({
      at: FX.at + 4 * k, nibbles: 4, bias: ZERO, min: 0, max: Math.max(1, ...BY_NUMBER.map((t) => t.get(k)?.[4] ?? 0)), default: 0, group: 'Effect', label: `Parameter ${k + 1}`, fxParam: k,
      dynamic: (d) => { const p = BY_NUMBER[type(d)].get(k); if (!p) return { hidden: true }; const [, name, , min, max, texts] = p; return { label: fxLabel(name), min, max, ...look(name, texts, min) }; },
    });
  }
  return [FX.type, ...range(4, (i) => FX.control + i), ...range(FX.params, (k) => FX.at + 4 * k)];
};

// ------------------------------------------------------------------ parameters of the address map
const PEDAL = split('Rotary slow / fast|Rotary speed|Rotary brake|Next registration|Previous registration|Organ overdrive|Wheel brake|Piano soft|Piano sostenuto|Piano octave|Piano pedal wah|Synth glide|Rhythm start / stop|Sequencer start / stop');
const RHYTHMS = split('Jazz Funk 1|Jazz Funk 2|Jazz Funk 3|Acid Jazz|8Beat Pop 1|8Beat Pop 2|16Beat Pop 1|16Beat Pop 2|4Beat Pop|Fusion|Pop Ballad|Blues 1|Blues 2|Rock 1|Rock 2|R&B 1|R&B 2|R&B 3|Swing Jazz|Slow Jazz|4Beat Jazz|5/4Bar Jazz|7/8Bar Jazz|Latin Jazz');
const PARTS = split('Control|Organ|Piano|Synth|Rhythm|External'), MESSAGE = { options: [...range(8, (i) => [i, `General purpose ${i + 1}`]), [8, 'SysEx']] }, SPLIT = listed('Organ|Piano|Synth|Off');
const TIMES = around(64), FINE = { ...around(64), help: 'In cents.' }, OCTAVE = around(64);
const LOOKS = {
  basic: {
    0: ['Tuning and keyboard', 'Master tune', TUNE], 4: ['Tuning and keyboard', 'Key transpose', around(64)], 5: ['Tuning and keyboard', 'Key touch', listed('Light|Medium|Heavy')],
    6: ['Tuning and keyboard', 'Quick firing', { ...OFF_ON, help: 'On: organ notes start before the key is all the way down.' }],
    7: ['Pedals', 'Damper polarity', listed('Standard|Reverse')], 8: ['Pedals', 'Damper for the organ', OFF_ON], 15: ['Pedals', 'Damper for the synth', OFF_ON], 9: ['Pedals', 'Expression for the piano', { ...OFF_ON, help: 'The expression pedal changes the piano part too.' }],
    10: ['Pedals', 'Control pedal polarity', listed('Standard|Reverse')], 11: ['Pedals', 'Control pedal', { options: PEDAL.map((s, i) => [i, s]) }],
    12: ['V-LINK and clock', 'V-LINK', { ...OFF_ON, help: 'Controls Roland video units from the VR-760.' }], 13: ['V-LINK and clock', 'V-LINK keyboard', OFF_ON], 14: ['V-LINK and clock', 'Clock', listed('Internal|MIDI')],
  },
  midi: {
    0: ['MIDI', 'Keyboard sends', { ...listed('Internal|External|Both'), help: 'Internal: the parts of the VR-760. External: the external part.' }], 1: ['MIDI', 'Send program changes', OFF_ON], 2: ['MIDI', 'Receive program changes', OFF_ON], 14: ['MIDI', 'Drawbars by MIDI', { ...OFF_ON, help: 'Controllers move the drawbars.' }],
    ...Object.fromEntries(PARTS.map((s, i) => [3 + i, ['MIDI channel', 'Channel', { ...CHANNEL, section: `ch${i}`, name: s }]])),
    9: ['Control messages', 'Rotary slow / fast', MESSAGE], 10: ['Control messages', 'Rotary brake', MESSAGE], 11: ['Control messages', 'Wheel brake', { options: MESSAGE.options.slice(0, 8) }], 12: ['Control messages', 'Pedal wah', { options: MESSAGE.options.slice(0, 8) }], 13: ['Control messages', 'Synth effect control', { options: MESSAGE.options.slice(0, 8) }],
  },
  common: {
    ...Object.fromEntries(range(12, (i) => [i, ['Name', `Name ${i + 1}`, { hidden: true }]])),
    12: ['Split', 'Split', OFF_ON], 13: ['Split', 'Split point', { format: noteName }], 14: ['Split', 'Lower part', SPLIT], 15: ['Split', 'Upper part', SPLIT],
    16: ['External part', 'Plays on', listed('Upper|Lower|Both')], 23: ['External part', 'Bank MSB', orOff()], 25: ['External part', 'Bank LSB'], 26: ['External part', 'Program Change Sent', orOff(1)],
    17: ['Bender and aftertouch', 'Bender', listed('Pitch bend|Rotary slow / fast')], 18: ['Bender and aftertouch', 'Bend range', { help: 'In semitones.' }], 20: ['Bender and aftertouch', 'Aftertouch', listed('Synth vibrato|Synth cutoff|Piano pitch')], 21: ['Bender and aftertouch', 'Aftertouch depth'],
    22: ['D Beam', 'Function', { ...listed('Off|Rotary speed|Piano octave|Synth glide'), max: 3 }],
    28: ['Rhythm', 'Pattern', { options: RHYTHMS.map((s, i) => [i, `R${String(i).padStart(2, '0')} ${s}`]), program: true }], 29: ['Rhythm', 'Volume'], 30: ['Rhythm', 'Reverb'], 31: ['Rhythm', 'Tempo', { help: 'Beats per minute.' }],
    33: ['Reverb', 'Type', listed('Room|Hall|Church')], 34: ['Reverb', 'Level'],
  },
  organ: {
    ...Object.fromEntries(FEET.map((s, i) => [i, ['Drawbars', s, drawbar(s)]])),
    9: ['Percussion', 'Percussion', OFF_ON], 10: ['Percussion', 'Harmonic', listed('Second|Third')], 11: ['Percussion', 'Volume', listed('Normal|Soft')], 12: ['Percussion', 'Decay', listed('Fast|Slow')],
    13: ['Rotary', 'Rotary', OFF_ON], 14: ['Rotary', 'Speed', { help: '0 is slow, 127 is fast.' }], 15: ['Rotary', 'Brake', OFF_ON],
    17: ['Organ', 'Volume'], 18: ['Organ', 'Octave', OCTAVE], 19: ['Organ', 'Fine tune', FINE], 47: ['Organ', 'Reverb'],
    16: ['Tone wheels', 'Wheel type', listed('Vintage 1|Vintage 2|Clean')], 20: ['Tone wheels', 'Leakage', { help: 'The noise of the other wheels.' }], 21: ['Tone wheels', 'Key on click'], 22: ['Tone wheels', 'Key off click'],
    23: ['Percussion levels', 'Soft level'], 24: ['Percussion levels', 'Normal level'], 25: ['Percussion levels', 'Slow time'], 26: ['Percussion levels', 'Fast time'], 27: ['Percussion levels', 'Recharge time', { help: 'How long the percussion needs before it sounds in full again.' }], 28: ['Percussion levels', 'Drawbar level', { help: 'The level of the drawbars while the percussion is on.' }],
    29: ['Vibrato and chorus', 'Switch', OFF_ON], 30: ['Vibrato and chorus', 'Type', listed('V-1|V-2|V-3|C-1|C-2|C-3')], 31: ['Vibrato and chorus', 'Vintage', { ...listed("'50|'60|'70"), help: 'The years of the organ that it follows.' }],
    32: ['Amp', 'Amp type', listed('Type I|Type II|Type III|Type IV')], 33: ['Amp', 'Overdrive'],
    ...Object.fromEntries(SPEAKER.flatMap(([, s], i) => [[34 + 2 * i, ['Rotary woofer', `Woofer ${s.toLowerCase()}`]], [35 + 2 * i, ['Rotary tweeter', `Tweeter ${s.toLowerCase()}`]]])), 46: ['Rotary cabinet', 'Mic distance'],
  },
  piano: {
    0: ['Part', 'Piano part', OFF_ON], 4: ['Part', 'Volume'], 5: ['Part', 'Octave', OCTAVE], 6: ['Part', 'Fine tune', FINE], 22: ['Part', 'Reverb'],
    7: ['Sound', 'Stereo width'], 8: ['Sound', 'Stretch tune', { ...listed('Off|1|2|3'), help: 'Higher: the high notes are higher and the low notes lower.' }], 9: ['Sound', 'Decay time', TIMES], 10: ['Sound', 'Release time', TIMES],
    11: ['Mic and amp', 'Simulates', { ...listed('Microphone|Amplifier'), help: 'Microphone for acoustic pianos, amplifier for electric pianos.' }], 12: ['Mic and amp', 'Mic / amp type', listed('Off|Type I|Type II')], 13: ['Mic and amp', 'Distance / EQ', { help: 'The distance of the microphone, or the tone of the amplifier.' }],
    14: ['Effect', 'Effect', listed('Off|Chorus|Tremolo|Wah|Phaser')], 15: ['Effect', 'Depth'], 16: ['Effect', 'Rate'],
    17: ['Effect details', 'Chorus return'], 18: ['Effect details', 'Tremolo type', listed('Mono|Stereo')], 19: ['Effect details', 'Wah type', { ...listed('Modulation|Touch'), help: 'Touch: the tone follows the force of the keys.' }], 20: ['Effect details', 'Wah resonance'], 21: ['Effect details', 'Phaser resonance'],
  },
  synth: {
    0: ['Part', 'Synth part', OFF_ON], 7: ['Part', 'Volume'], 8: ['Part', 'Octave', OCTAVE], 9: ['Part', 'Fine tune', FINE], 156: ['Part', 'Reverb'], 155: ['Part', 'Active expression', { ...listed('Normal|Fade|Timbre'), help: 'How the expression pedal changes the part. Timbre does not work with SRX tones.' }],
    4: ['SRX button', 'Calls', { options: [[92, 'Rhythm set'], [93, 'Patch']] }], 5: ['SRX button', 'Board', { options: SRX.flatMap((id, lsb) => (id ? [[lsb, `SRX-${String(id).padStart(2, '0')}${SRX.indexOf(id) !== lsb || SRX.lastIndexOf(id) !== lsb ? ` ${128 * (lsb - SRX.indexOf(id)) + 1}-${128 * (lsb - SRX.indexOf(id)) + 128}` : ''}`]] : [])), dynamic: (d, at, p) => (SRX[d[at]] ? {} : { options: [...p.options, [d[at], `Bank LSB ${d[at]}`]] }) }],
    6: ['SRX button', 'Program', { options: range(128, (i) => [i, String(i + 1)]), program: true, dynamic: (d, at) => ({ options: range(128, (i) => [i, d[at - 2] === 92 ? `Rhythm set ${i + 1}` : `Patch ${(SRX[d[at - 1]] ? 128 * (d[at - 1] - SRX.indexOf(SRX[d[at - 1]])) : 0) + i + 1}`]) }), help: 'What the [SRX EXPANSION] button calls.' }],
    10: ['Sound', 'Attack time', TIMES], 11: ['Sound', 'Release time', TIMES], 12: ['Sound', 'Cutoff', TIMES], 13: ['Sound', 'Resonance', TIMES],
    14: ['Playing', 'Voice', listed('Mono|Poly|Mono legato')], 15: ['Playing', 'Portamento', OFF_ON], 16: ['Playing', 'Portamento time'], 17: ['Playing', 'Portamento mode', { ...listed('Normal|Legato'), help: 'Legato: only while another key is held.' }], 18: ['Playing', 'Portamento type', { ...listed('Rate|Time'), help: 'Rate: longer for a larger interval. Time: always the same.' }],
    19: ['Effect', 'Effect', OFF_ON], 21: ['Effect sends', 'Effect level', { help: 'The volume of the sound after the effect.' }], 22: ['Effect sends', 'Chorus / delay', { help: 'The tone decides if it is a chorus or a delay.' }],
  },
};
const PAGE = new Set(['Drawbars', 'Percussion', 'Vibrato and chorus', 'Rotary', 'Amp', 'Organ']);
const REG = A('10 00 00 00');
const K = ckp({
  N, id: 'VR-760', model: MODEL, looks: LOOKS, custom: { piano: { 1: tone }, synth: { 1: tone, 20: effect } }, name: [0, 12],
  blocks: {
    registration: [
      { row: 'common', key: 'c', at: REG, section: () => 'common' }, { row: 'organ', key: 'o', at: REG + A('00 02 00'), section: (g) => (PAGE.has(g) ? 'organ' : 'detail') },
      { row: 'piano', key: 'p', at: REG + A('00 04 00'), section: () => 'piano' }, { row: 'synth', key: 'y', at: REG + A('00 06 00'), section: (g) => (/^Effect/.test(g) ? 'effect' : 'synth') },
    ],
    system: [{ row: 'basic', key: 's', at: 0, section: () => 'system' }, { row: 'midi', key: 'm', at: A('00 01 00'), section: () => 'midi' }],
  },
  channel: (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system[16 + 3] & 15 : 0),
  // a new registration is a plain organ
  first(kind, d, { organ: o, piano: p, synth: y }) { if (kind === 'registration') { NAME.set(d, 'New'); d[p.offset] = 0; d[y.offset] = 0; d[o.offset + 13] = 1; d.set(fxFirst(0), y.offset + FX.control); } },
  check(kind, d, part) {
    if (kind !== 'registration') return;
    const at = part.synth.offset, t = BY_NUMBER[d[at + FX.type]];
    if (d[at + FX.control] >= split(MFX[d[at + FX.type]][1]).length) d[at + FX.control] = 0;
    for (const [k, [, , first, min, max]] of t) { const p = at + FX.at + 4 * k, v = d[p] * 4096 + d[p + 1] * 256 + d[p + 2] * 16 + d[p + 3] - ZERO; if (v < min || v > max) d.set(nib(ZERO + first), p); }
    for (let k = 0; k < FX.params; k++) { const p = at + FX.at + 4 * k, v = d[p] * 4096 + d[p + 1] * 256 + d[p + 2] * 16 + d[p + 3]; if (v < 12768 || v > 52768) d.set(nib(ZERO), p); }
  },
  demo(d, i, part) {
    NAME.set(d, `Demo ${(i >> 3) + 1}${(i & 7) + 1}`);
    d.set(range(9, (k) => (k < 3 || k > 8 - (i & 7) ? 8 : (i * (k + 1)) % 9)), part.organ.offset); d[part.organ.offset + 16] = i % 3;
    d[part.piano.offset] = i & 1; d[part.piano.offset + 3] = i % 9; d[part.synth.offset] = (i >> 1) & 1; d[part.synth.offset + 3] = i % 18;
    return d;
  },
});
const NAME = byteName({ at: 0, length: 12 });
const { BUILT, part, safe, defaults } = K, organ = part.organ.offset, piano = part.piano.offset, synth = part.synth.offset;

// ------------------------------------------------------------------ the sounds behind the tones; the manual does not name them
const BANK = { piano: REG + A('00 04 01'), synth: REG + A('00 06 01') }, isKit = (msb) => msb === 86 || msb === 92;
const inMemory = (k, at) => (mem) => TONE_AT[k].get(at3(mem.get(at), mem.get(at + 1), mem.get(at + 2)))?.name ?? 'Tone';
const synthDemo = inMemory('y', BANK.synth), HAS_KIT = 'The synth part has a rhythm set now. Select a tone for it on the Registration page, or edit the rhythm set.', HAS_TONE = 'The synth part has no rhythm set now. Select one on the Registration page.';
const T = K.withTones(ckpTones({
  K, N, id: 'VR-760', uid: 'roland-vr760',
  places: {
    patch: [
      { key: 'synth', label: 'Synth part', at: A('12 00 00 00'), empty: async (read) => (isKit((await read(BANK.synth, 1))[0]) ? HAS_KIT : null), demo: (mem) => (isKit(mem.get(BANK.synth)) ? null : synthDemo(mem)) },
      { key: 'piano', label: 'Piano part', at: A('11 60 00 00'), demo: inMemory('p', BANK.piano) },
    ],
    rhythm: [
      { key: 'rhythm', label: 'Rhythm part', at: A('13 30 00 00'), demo: () => 'VR Pops Kit' },
      { key: 'synth', label: 'Synth part', at: A('12 10 00 00'), empty: async (read) => (isKit((await read(BANK.synth, 1))[0]) ? null : HAS_TONE), demo: (mem) => (isKit(mem.get(BANK.synth)) ? synthDemo(mem) : null) },
      { key: 'user', label: 'User rhythm set', at: A('40 00 00 00'), demo: () => 'INIT RHYTHM' },
    ],
  },
  synth: { saw: 'Vintage Lead' },
  labels: { patch: 'Tone' },
  cards: { MFX: { note: 'Works on the synth part only. A new effect on the Registration page replaces it.' }, Chorus: { note: 'Works on the synth part only.' } },
  note: 'Not in the manual. Heard at once. The unit loses your changes when you select another tone or registration: keep the sound in the library.',
}));

// ------------------------------------------------------------------ the editor
const putTone = (at) => (d, v) => d.set([v >> 14, (v >> 7) & 127, v & 127], at + 1), toneName = (k, at) => (d) => TONE_AT[k].get(at3(d[at + 1], d[at + 2], d[at + 3]))?.name ?? 'Tone', tones = (k, n) => [...TONE_AT[k].values()].slice(0, n);
const TR = ckpTranslator({
  family: 'roland-vr760', size: BUILT.registration.size, init: () => defaults('registration'), safe: (d) => safe('registration', d), nameOf: K.nameOf, setName: (d, s) => NAME.set(d, s.slice(0, 12)),
  organ: { bars: organ, level: organ + 17, fine: organ + 19, octave: organ + 18, reverb: organ + 47, percussion: organ + 9, rotary: organ + 13, speed: organ + 14, vibrato: [organ + 29, organ + 30], overdrive: organ + 33 },
  parts: [
    { on: piano, level: piano + 4, octave: piano + 5, fine: piano + 6, reverb: piano + 22, name: toneName('p', piano), tones: tones('p', 9), put: putTone(piano) },
    { on: synth, level: synth + 7, octave: synth + 8, fine: synth + 9, reverb: synth + 156, mono: synth + 14, portamento: [synth + 15, synth + 16], name: toneName('y', synth), tones: tones('y', 22), put: putTone(synth), plain: { saw: 'Vintage Lead', supersaw: 'Jupiter8 Str', noise: 'Glassy Pad', '': 'Retro Lead' } },
  ],
  bend: 18, reverb: { type: 33, level: 34, names: ['Room', 'Hall', 'Church'] },
  effect: { on: synth + 19, part: synth, names: FX_NAMES, type: (d) => d[synth + FX.type], put: (d, t) => { d[synth + FX.type] = t; d.set(fxFirst(t), synth + FX.control); }, kinds: { eq: 1, overdrive: 2, distortion: 3, phaser: 4, enhancer: 6, wah: 7, rotary: 8, compressor: 9, limiter: 10, chorus: 14, flanger: 15, delay: 17, pitch: 22, reverb: 24 } },
});

const KEEP = 'To keep it after power-off, select a registration with the buttons of the unit, then press [WRITE] and [ENTER].';
const def = {
  ...K.def,
  unitSetup: [
    { name: 'Device ID', value: '17', where: '[EDIT] + REGISTRATION [2], then CURSOR to Device ID', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Rx PC Switch', value: 'ON', where: '[EDIT] + REGISTRATION [2], then CURSOR to Rx PC Switch', need: 'loading the registrations of the unit.', more: 'It is ON when the unit leaves the factory.' },
  ],
  coverage: 'Edits the registration that plays: organ, piano, synth, all 40 effects, reverb and rhythm, and the sounds behind the tones. Reads and stores all 64 registrations and the system settings. Checked with its own operating system in an emulator, not on hardware.',
  objects: [
    {
      key: 'registration', page: 'Registration', icon: '♫', label: 'Registration', autoLoad: true, ...K.object('registration'), category: () => 'organ', name: K.nameOf,
      nameField: { ...NAME, help: 'Up to 12 letters, digits and signs.', send: (d, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(REG), Array.from(d.slice(0, 12)))] }, setName: (d, s) => { NAME.set(d, s); },
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
      sections: [{ key: 'organ', label: 'Organ' }, { key: 'detail', label: 'Organ details' }, { key: 'piano', label: 'Piano' }, { key: 'synth', label: 'Synth' }, { key: 'effect', label: 'Synth effect' }, { key: 'common', label: 'Keyboard and reverb' }],
      layout: [
        { group: 'Drawbars', wide: true, rows: [barRow('Organ', 'o', 0, 9)] },
        ...['Percussion', 'Vibrato and chorus', 'Rotary', 'Amp', 'Organ', 'Tone wheels', 'Percussion levels', 'Rotary woofer', 'Rotary tweeter', 'Rotary cabinet', 'Tone', 'Part', 'Sound', 'Playing', 'Mic and amp', 'Effect', 'Effect details', 'Effect sends', 'SRX button', 'Split', 'Reverb', 'Bender and aftertouch', 'D Beam', 'Rhythm', 'External part'].map((group) => ({ group })),
      ],
      groupInfo: { Drawbars: { note: '0 is pushed in, 8 is pulled out.' }, 'External part': { note: 'Sent to another instrument when you load the registration.' }, 'SRX button': { note: 'The tone that the [SRX EXPANSION] button calls.' } },
      sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => K.write('registration', d, ctx.deviceId) },
      note: `Edits the sound that plays, heard at once.`,
      generator: { exclude: ['Split', 'External part', 'Bender and aftertouch', 'D Beam', 'Rhythm', 'SRX button', 'Tone'], parts: [{ key: 'organ', label: 'Organ', sections: ['organ', 'detail'] }, { key: 'piano', label: 'Piano', sections: ['piano'] }, { key: 'synth', label: 'Synth', sections: ['synth', 'effect'] }, { key: 'common', label: 'Reverb', sections: ['common'] }] },
      slots: { ...K.slots, note: () => `A stored registration is ready to play at once. ${KEEP}` },
    },
    ...T.objects,
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...K.object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'midi', label: 'MIDI' }],
      layout: ['Tuning and keyboard', 'Pedals', 'V-LINK and clock', 'MIDI', 'Control messages', 'MIDI channel'].map((group) => ({ group })),
      groupInfo: { 'Control messages': { note: 'The controller that sends and receives each function: 1-4 are CC16-19, 5-8 are CC80-83.' } },
      note: 'Used at once. To keep the settings, press [EDIT] + REGISTRATION [1], then [EXIT] on the unit.',
      multi: {
        page: 'MIDI channels', label: 'Parts', count: PARTS.length, section: (i) => `ch${i}`, partLabel: (i) => PARTS[i], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }],
        note: 'The control channel selects the registrations.',
      },
    },
  ],
  _test: { ...K, T, GROUPS, TONE_AT, FX, FX_NAMES, LOOKS, PARTS, RHYTHMS, fxFirst, fxLabel, look, organ, piano, synth },
};
export default def;
