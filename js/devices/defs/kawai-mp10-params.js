// Kawai MP10: the settings of a setup (640 bytes) and of a sound (144 bytes). See kawai-mp10-data.js.
import * as F from './kawai-mp10-data.js';

const signed = (v) => (v > 0 ? `+${v}` : String(v)), SW = [[0, 'Off'], [1, 'On']], list = (l) => l.map((n, i) => [i, n]), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const pan = (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `R${v - 64}`), centre = (v) => signed(v - 64), LIVE = 'Live over MIDI', FX = 'Effects', KEYS = 'Keys', SND = 'Sound', AMP = 'Amp simulator', PED = 'Pedals and wheels';
const own = (d, p) => (p.get ? p.get(d) : d[p.offset]), setOf = (p) => (d, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };

/** The velocity the unit sets with the dynamics. */
const velocity = (v) => (v ? 120 - 5 * v : 100);
/** One effect of a section: its type sets the start values, as on the unit; the names follow the type. */
function effect(key, name, b, on) {
  const type = b + on + 1, wet = type + 1, fx = (d) => F.EFFECTS[Math.min(24, d[type])], p = (k, label, offset, o) => ({ key: `${key}${k}`, label: `${name} ${label}`, group: FX, offset, min: 0, max: 127, ...o });
  return [
    { ...p('On', 'on', b + on), label: name, options: SW, control: 'switch' }, { ...p('Type', 'type', type), options: list(F.EFFECTS.map((x) => x.name)), relayout: true, help: 'A new type starts with its own values, as on the unit', set: (d, v) => { if (d[type] !== v) { d[type] = v; d.set(F.EFFECTS[v].start, wet); } } },
    p('Wet', 'dry/wet', wet, { dynamic: (d) => ({ label: `${name} ${fx(d).first.replace('Dry/Wet', 'dry/wet').replace('WetLevel', 'wet level').toLowerCase()}` }) }),
    p('One', 'parameter 1', wet + 1, { dynamic: (d) => ({ label: `${name} ${fx(d).one.replace('DelayTime', 'delay time').toLowerCase()}`, format: (v) => F.effectOne(d[type], v) }) }),
    p('Two', 'parameter 2', wet + 2, { dynamic: (d) => (fx(d).two ? { label: `${name} ${fx(d).two.toLowerCase()}` } : { hidden: true }) }),
  ];
}
/** The settings of sound section s whose first byte is b. x: a sound by itself (no split, on switch or volume fader). */
function soundSection(s, b, x) {
  const p = (key, label, i, group, o) => ({ key, label, offset: b + i, group, min: 0, max: 127, ...o }), sw = (key, label, i, group, o) => ({ key, label, offset: b + i, group, options: SW, control: 'switch', ...o }), off = { format: (v) => (v ? String(v) : 'Off') }, ten = { max: 10, ...off };
  const cc = (key, label, i, c, o) => p(key, label, i, LIVE, { ...(x ? {} : { live: { s, cc: c } }), ...o }), mid = { format: centre };
  return [
    { key: 'tone', label: 'Sound', offset: b + 16, group: LIVE, options: upTo(F.PER).map((i) => [s * F.PER + i, F.TONES[s * F.PER + i]]), get: (d) => F.toneOf(d, b), set: (d, v) => { F.putTone(d, b, v); }, ...(x ? {} : { live: { s, tone: true } }) },
    cc('volume', 'Volume', 90, 7, { control: 'fader' }), cc('pan', 'Pan', 89, 10, { format: pan }), cc('reverbDepth', 'Reverb depth', 70, 91), cc('cutoff', 'Cutoff', 85, 74, mid), cc('resonance', 'Resonance', 84, 71, mid),
    cc('attack', 'Attack', 80, 73, mid), cc('decay', 'Decay', 81, 75, mid), cc('sustain', 'Sustain', 82, 70, mid), cc('release', 'Release', 83, 72, mid), cc('fine', 'Fine tune', 35, 'fine', mid), cc('bendRange', 'Bend range', 91, 'range', { max: 7, help: 'Semitones' }),
    ...(x ? [] : [sw('on', 'Plays', 14, KEYS), { ...p('split', 'Split', 110, KEYS), options: list(['Off: all keys', 'Lower keys', 'Upper keys']), get: (d) => (d[b + 110] > 2 ? 0 : d[b + 110]) }]),
    p('octave', 'Octave shift', 56, KEYS, { min: 61, max: 67, format: centre }), p('touch', 'Touch', 51, KEYS, { options: list(F.TOUCH) }), ...(s === 2 ? [p('dynamics', 'Dynamics', 52, KEYS, { ...ten, help: '10: full touch response. Off: every key sounds with the same velocity', set: (d, v) => { d[b + 52] = v; d[b + 53] = velocity(v); } })] : []),
    sw('ksDamping', 'KS damping', 58, KEYS, { help: 'Key scaling: the level falls from the KS key up' }), p('ksKey', 'KS key', 57, KEYS, { min: 21, max: 108, format: F.keyName, dynamic: (d) => ({ hidden: !d[b + 58] }) }),
    ...(s === 0 ? [p('voicing', 'Voicing', 21, SND, { options: list(F.VOICINGS) }), p('stringReso', 'String resonance', 24, SND, ten), p('damperReso', 'Damper resonance', 23, SND, ten), p('keyOff', 'Key-off effect', 25, SND, ten), p('damperNoise', 'Damper noise', 22, SND, ten), p('hammerDelay', 'Hammer delay', 20, SND, ten), p('fallback', 'Fall-back noise', 26, SND, ten), p('width', 'Stereo width', 19, SND), p('brilliance', 'Brilliance', 71, SND, { min: 54, max: 74, format: (v) => `${centre(v)} dB` })] : []),
    ...(s === 1 ? [p('keyOffNoise', 'Key-off noise', 26, SND, off), p('keyOffDelay', 'Key-off delay', 27, SND, off)] : []), ...(s === 2 ? [p('sweep', 'Sweep', 17, SND, off), p('bell', 'Bell', 18, SND, off)] : []),
    p('stretch', 'Stretch tuning', 36, SND, { options: list(F.STRETCH) }), p('temperament', 'Temperament', 37, SND, { options: list(F.TEMPERAMENTS), relayout: true }), p('temperKey', 'Temperament key', 38, SND, { options: list(F.NOTES), dynamic: (d) => ({ hidden: !d[b + 37] }) }),
    sw('reverbOn', 'Reverb', 69, FX), ...effect('fx', s === 1 ? 'EFX1' : 'EFX', b, 59), ...(s === 1 ? effect('fy', 'EFX2', b, 64) : []),
    ...(s === 1 ? [sw('ampOn', 'Amp simulator', 28, AMP), p('ampType', 'Type', 29, AMP, { options: list(F.AMPS), relayout: true, help: 'A new type starts with its own values, as on the unit', set: (d, v) => { if (d[b + 29] !== v) { d[b + 29] = v; d.set(F.AMP_START[v], b + 30); } } }), p('ampLevel', 'Level', 30, AMP), p('ampDrive', 'Drive', 31, AMP), p('ampLow', 'EQ low', 32, AMP), p('ampMid', 'EQ mid', 33, AMP), p('ampHigh', 'EQ high', 34, AMP)] : []),
    sw('damper', 'Damper pedal', 73, PED), p('damperMode', 'Damper mode', 72, PED, { options: [[0, 'Normal'], [1, 'Hold']] }), sw('leftPedal', 'Left pedal', 74, PED), sw('footSwitch', 'Foot switch', 75, PED), sw('expression', 'Expression pedal', 76, PED), sw('modulation', 'Modulation wheel', 77, PED), sw('bender', 'Pitch bend', 78, PED),
    ...upTo(8).map((k) => p(`knob${k}`, `Knob${k > 3 ? ' 2' : ''} ${'ABCD'[k & 3]}`, 93 + k, 'Knobs', { options: F.KNOB_LIST[s].map((i) => [i, s === 1 ? F.KNOBS.get(i).name.replace(/^EFX /, 'EFX1 ') : F.KNOBS.get(i).name]), dynamic: (d) => (F.KNOB_LIST[s].includes(d[b + 93 + k]) ? {} : { options: [...F.KNOB_LIST[s].map((i) => [i, F.KNOBS.get(i).name]), [d[b + 93 + k], `Number ${d[b + 93 + k]}`]] }) })),
  ];
}
const pedalCC = { min: 0, max: 120, options: [...upTo(120).map((i) => [i, `CC ${i}${{ 1: ' Modulation', 7: ' Volume', 10: ' Pan', 11: ' Expression', 64: ' Hold', 66: ' Sostenuto', 67: ' Soft', 74: ' Cutoff' }[i] ?? ''}`]), [120, 'Aftertouch']] };
function midiSection() {
  const b = F.MIDI, p = (key, label, i, group, o) => ({ key, label, offset: b + i, group, min: 0, max: 127, ...o }), sw = (key, label, i, group, o) => ({ key, label, offset: b + i, group, options: SW, control: 'switch', ...o }), num = { control: 'number' }, M = 'MIDI OUT';
  return [
    sw('on', 'Plays', 0, M), p('channel', 'Channel', 1, M, { options: upTo(16).map((i) => [i, String(i + 1)]) }), p('program', 'Program', 2, M, { format: (v) => String(v + 1), control: 'list' }), p('msb', 'Bank MSB', 4, M, num), p('lsb', 'Bank LSB', 3, M, num), p('volume', 'Volume', 28, M, { control: 'fader' }), p('bendRange', 'Bend range', 27, M, { max: 12, help: 'Semitones' }),
    { ...p('split', 'Split', 12, KEYS), options: list(['Off: all keys', 'Lower keys', 'Upper keys']), get: (d) => (d[b + 12] > 2 ? 0 : d[b + 12]) }, p('octave', 'Octave shift', 10, KEYS, { min: 61, max: 67, format: centre }), p('touch', 'Touch', 5, KEYS, { options: list(F.TOUCH) }), p('dynamics', 'Dynamics', 6, KEYS, { max: 10, format: (v) => (v ? String(v) : 'Off'), help: '10: full touch response. Off: every key sends the same velocity', set: (d, v) => { d[b + 6] = v; d[b + 7] = velocity(v); } }), p('solo', 'Solo', 9, KEYS, { options: list(['Off', 'Last note', 'Highest note', 'Lowest note']) }),
    sw('damper', 'Damper pedal', 14, PED), sw('leftPedal', 'Left pedal', 15, PED), sw('footSwitch', 'Foot switch', 16, PED), sw('expression', 'Expression pedal', 17, PED), sw('modulation', 'Modulation wheel', 18, PED), sw('bender', 'Pitch bend', 19, PED),
    p('leftCC', 'Left pedal sends', 23, PED, pedalCC), p('footCC', 'Foot switch sends', 24, PED, pedalCC), p('expCC', 'Expression pedal sends', 25, PED, pedalCC), p('wheelCC', 'Modulation wheel sends', 26, PED, pedalCC),
    ...upTo(8).flatMap((k) => { const n = `Knob${k > 3 ? ' 2' : ''} ${'ABCD'[k & 3]}`; return [p(`knob${k}`, `${n} sends`, 30 + k, 'Knobs', pedalCC), p(`value${k}`, `${n} value`, 38 + k, 'Knobs')]; }),
  ];
}
/** Reverb type, time and pre-delay at byte i. of(d): the values in use. */
const reverb = (i, of) => [
  { key: 'reverbType', label: 'Reverb type', offset: i, options: list(F.REVERBS), help: 'A new type starts with its own time and pre-delay, as on the unit', get: (d) => of(d)[0], set: (d, v) => { if (of(d)[0] !== v) d.set([v, ...F.REVERB_START[v]], i); }, relayout: true },
  { key: 'reverbTime', label: 'Reverb time', offset: i + 1, min: 0, max: 127, get: (d) => of(d)[1], set: (d, v) => { d.set([of(d)[0], v, of(d)[2]], i); }, dynamic: (d) => ({ format: (v) => F.reverbTime(of(d)[0], v) }) },
  { key: 'preDelay', label: 'Pre-delay', offset: i + 2, min: 0, max: 127, format: (v) => `${(v * 0.8).toFixed(1)} ms`, get: (d) => of(d)[2], set: (d, v) => { d.set([of(d)[0], of(d)[1], v], i); } },
];
const PRE = ['p.', 'e.', 's.'];
/** Every change keeps the values beside the knobs, and the section named, as the unit has them. */
const kept = (p) => { const put = setOf(p); return { ...p, get: (d) => own(d, p), set: (d, v) => { put(d, v); for (let s = 0; s < 3; s++) F.followKnobs(d, F.at(s), d); } }; };
export function setupParams() {
  const c = (key, label, offset, group, o) => ({ key, label, offset, section: 'all', group, ...o });
  return [
    ...reverb(24, (d) => [Math.min(6, d[24]), d[25], d[26]]).map((p) => ({ ...p, section: 'all', group: 'Reverb' })),
    c('eqOn', 'Equalizer', 19, 'Equalizer', { options: SW, control: 'switch' }), ...[['eqLow', 'Low', 20], ['eqMid', 'Mid', 22], ['eqHigh', 'High', 21]].map(([k, l, i]) => c(k, l, i, 'Equalizer', { min: 55, max: 73, format: (v) => `${centre(v)} dB` })), c('eqFreq', 'Mid frequency', 23, 'Equalizer', { options: F.MID_HZ.map((f, i) => [i, `${f} Hz`]) }),
    c('transposeOn', 'Transpose', 32, 'Keyboard', { options: SW, control: 'switch' }), c('transpose', 'Transpose by', 33, 'Keyboard', { min: 40, max: 88, format: centre, help: 'Semitones' }), c('splitKey', 'Split point', 43, 'Keyboard', { min: 21, max: 108, format: F.keyName, get: (d) => (d[43] === 127 ? 54 : d[43]), help: 'For the sections on Lower keys or Upper keys' }), c('selected', 'Section selected', 14, 'Keyboard', { options: list([...F.SECTIONS, 'MIDI']) }),
    c('leftMode', 'Left pedal', 27, 'Pedals and wheel for the sounds', { options: [[0, 'Soft'], [1, 'Sostenuto']] }), ...[['footDoes', 'Foot switch', 28], ['expDoes', 'Expression pedal', 29], ['wheelDoes', 'Modulation wheel', 30]].map(([k, l, i]) => c(k, l, i, 'Pedals and wheel for the sounds', { options: list(F.ASSIGNS) })),
    ...[0, 1, 2].flatMap((s) => soundSection(s, F.at(s), false).map((p) => ({ ...p, key: PRE[s] + p.key, section: `s${s}` }))), ...midiSection().map((p) => ({ ...p, key: `m.${p.key}`, section: 'midi' })),
  ].map(kept);
}
export const SETUP_SECTIONS = [{ key: 's0', label: 'PIANO' }, { key: 's1', label: 'E.PIANO' }, { key: 's2', label: 'SUB' }, { key: 'midi', label: 'MIDI' }, { key: 'all', label: 'All sections' }];

/** A sound: the settings its own section has. */
export function soundParams() {
  const i = F.SECTION, group = 'Reverb', soundReverb = [ // no pre-delay: the unit stores none with a sound
    { key: 'reverbType', label: 'Reverb type', group, offset: i, options: list(F.REVERBS), help: 'A new type starts with its own time, as on the unit', get: (d) => Math.min(6, d[i]), set: (d, v) => { if (d[i] !== v) d.set([v, F.REVERB_START[v][0]], i); }, relayout: true },
    { key: 'reverbTime', label: 'Reverb time', group, offset: i + 1, min: 0, max: 127, dynamic: (d) => ({ format: (v) => F.reverbTime(d[i], v) }) }];
  const of = (d) => F.sectionOfTone(F.toneOf(d)), sets = [0, 1, 2].map((s) => new Map(soundSection(s, 0, true).map((p) => [p.key, p]))), keys = [...new Set(sets.flatMap((m) => [...m.keys()]))];
  const all = keys.map((key) => {
    const first = sets.find((m) => m.has(key)).get(key), whose = (d) => sets[of(d)].get(key); if (key === 'tone') return { ...first, options: F.TONES.map((n, i) => [i, `${F.SECTIONS[F.sectionOfTone(i)]} ${(i % F.PER) + 1}: ${n}`]), relayout: true };
    return { ...first, group: first.group === LIVE ? 'Sound' : first.group, dynamic: (d, ctx) => { const p = whose(d); return p ? { label: p.label, ...(p.options ? { options: p.options } : {}), ...(p.dynamic?.(d, ctx) ?? {}) } : { hidden: true }; } };
  }).map((p) => (p.key === 'tone' ? { ...p, group: 'Sound' } : p));
  return [...all, ...soundReverb].map((p) => { const put = setOf(p); return { ...p, get: (d) => own(d, p), set: (d, v) => { put(d, v); const r = F.reverbOf(d); F.followKnobs(d, 0, { 24: r[0], 25: r[1], 26: r[2] }); } }; });
}
/** The settings the unit takes over MIDI in Receive Mode "Section", as messages on channel ch. */
export const LIVE_KEYS = [['volume', 90, 7], ['pan', 89, 10], ['attack', 80, 73], ['decay', 81, 75], ['sustain', 82, 70], ['release', 83, 72], ['resonance', 84, 71], ['cutoff', 85, 74], ['reverbDepth', 70, 91], ['fine', 35, 'fine'], ['bendRange', 91, 'range']];
export function message(ch, cc, v) { const m = (n, x) => [0xb0 | ch, n, x & 127]; return typeof cc === 'number' ? [m(cc, v)] : [m(101, 0), m(100, cc === 'fine' ? 1 : 0), m(6, v), m(101, 127), m(100, 127)]; }
export const tone = (ch, d, b) => [[0xc0 | ch, F.toneOf(d, b) % F.PER]];
/** A whole section: its sound first, which the unit loads with its stored settings, then what it takes besides. */
export const section = (ch, d, b) => [...tone(ch, d, b), ...LIVE_KEYS.flatMap(([, i, cc]) => message(ch, cc, d[b + i]))];
