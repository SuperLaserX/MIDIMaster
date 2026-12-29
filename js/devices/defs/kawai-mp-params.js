// Kawai MP4, MP5, MP6 and MP8: the settings of a setup (432 bytes, MP6 528) and of a sound (52 bytes, MP6 76). See kawai-mp-data.js.
import * as F from './kawai-mp-data.js';

const signed = (v) => (v > 0 ? `+${v}` : String(v)), SW = [[0, 'Off'], [1, 'On']], list = (l) => l.map((n, i) => [i, n]), one = (n) => String(n + 1);
const pan = (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `R${v - 64}`), { INT, EXT, BOTH } = F, SIX = 'mp6';
const VEL = [[0, 'Off'], [1, 'Soft: below the value'], [2, 'Loud: above the value']];
const centred = (label, offset, o = {}) => ({ label, offset, min: 14, max: 114, format: (v) => signed(v - 64), ...o });

/** The tone list: the panel's sounds in its order, and the number a setup holds when it is none of them. */
const tones = (kind) => F.PANEL[kind].map((n, i) => [n, `${F.isFive(kind) ? `${(i >> 5) + 1}-${((i >> 2) & 7) + 1}-${'ABCD'[i & 3]}` : `${(i >> 3) + 1}-${(i & 7) + 1}`} ${F.toneName(kind, n)}`]);
function tone(kind, at) {
  const options = tones(kind), known = new Set(F.PANEL[kind]), get = (d) => d[at] * 128 + d[at + 1];
  return { key: 'tone', label: 'Sound', offset: at + 1, options, get, set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; }, dynamic: (d) => (known.has(get(d)) ? {} : { options: [...options, [get(d), F.toneName(kind, get(d))]] }) };
}
const effects = (kind) => F.EFFECT_ORDER[kind].map((n, i) => [n, `${i + 1} ${F.EFFECTS[n]}`]);
const effectType = (kind, offset) => ({ label: 'Effect type', offset, options: effects(kind) });
const effectRate = (offset, type) => ({ label: 'Effect rate', offset, min: 0, max: 127, dynamic: (d) => ({ label: `Effect ${F.RATE_NAME(d[type]).toLowerCase()}` }) });
const reverb = (at) => [{ key: 'reverbType', label: 'Reverb type', offset: at, options: list(F.REVERBS) }, { key: 'reverbTime', label: 'Reverb time', offset: at + 1, min: 0, max: 127 }];

/** A knob on pan has the zone's pan as its value; for release, attack, cutoff and decay (72-75) the unit puts in a value of its own. */
const OWN_CC = (cc) => cc === 10 || (cc >= 72 && cc <= 75);
/** What both sections of a zone have. at: its first byte; cc: the four controller numbers of the knobs. */
function common(kind, at, cc, ext) {
  const p = (key, label, i, o) => ({ key, label, offset: at + i, ...o }), sw = (key, label, i, o) => p(key, label, i, { options: SW, control: 'switch', ...o });
  const knobs = [0, 1, 2, 3];
  return [
    p('volume', 'Volume', 16, { min: 0, max: 127, control: 'fader' }),
    // the unit keeps the value of a knob set to CC 10 the same as the pan
    p('pan', 'Pan', 17, { min: 0, max: 127, format: pan, set: (d, v) => { d[at + 17] = v; for (const k of knobs) if (d[cc + k] === 10) d[at + 27 + k] = v; } }),
    p('transpose', 'Transpose', 8, { min: 28, max: 100, format: (v) => signed(v - 64), help: 'Semitones' }), p('fine', 'Fine tune', 22, { min: 1, max: 127, format: (v) => signed(v - 64), help: '63 steps are 50 cents' }),
    sw('effectOn', 'Effect', 9), p('effectDepth', 'Effect depth', 19, { min: 0, max: 127, ...(kind === 'mp4' && !ext ? { help: 'One effect for all internal sounds: zones 1 to 4 share it', set: (d, v) => { for (let z = 0; z < 4; z++) d[INT(z) + BOTH.int + 19] = v; } } : {}) }), sw('reverbOn', 'Reverb', 10), p('reverbDepth', 'Reverb depth', 18, { min: 0, max: 127 }),
    centred('Cutoff', at + 23, { key: 'cutoff' }), centred('Attack', at + 24, { key: 'attack' }), centred('Decay', at + 25, { key: 'decay' }), centred('Release', at + 26, { key: 'release' }),
    p('low', 'Lowest key', 1, { min: 0, max: 127, format: F.keyName }), p('high', 'Highest key', 2, { min: 0, max: 127, format: F.keyName }),
    p('velType', 'Velocity switch', 3, { options: VEL }), p('velValue', 'Switch value', 4, { min: 0, max: 127, dynamic: (d) => ({ hidden: !d[at + 3] }) }),
    p('velComp', 'Velocity range', 5, { min: 0, max: 10, help: '10: full touch response. 0: every key sounds with the same velocity' }),
    p('velOffset', 'Velocity offset', 31, { min: 1, max: 127, help: 'The velocity used as the velocity range gets smaller', dynamic: (d) => ({ hidden: d[at + 5] === 10 }) }),
    sw('solo', 'Solo', 6, { help: 'One note at a time' }), p('soloMode', 'Solo note', 7, { options: list(['Last', 'Highest', 'Lowest']), dynamic: (d) => ({ hidden: !d[at + 6] }) }),
    p('damper', 'Damper pedal', 11, { options: list(ext ? ['Off', 'On'] : ['Off', 'Normal', 'Hold']) }), sw('footSwitch', 'Foot switch', 12), sw('expression', 'Expression pedal', 13), sw('modulation', 'Modulation wheel', 14),
    sw('bender', 'Pitch bend', 15), p('bendRange', 'Bend range', 20, { min: 0, max: ext ? 12 : 7, help: 'Semitones' }),
    ...knobs.map((k) => p(`ccValue${k}`, `Knob ${'ABCD'[k]} value`, 27 + k, { min: 0, max: 127, dynamic: (d) => ({ hidden: OWN_CC(d[cc + k]) }) })),
  ];
}
const PIANO = 'Piano sounds only';
/** The first MP8 has no key-off effect (its byte is "undefined" in the manual, and the panel has no page for it). */
const piano = (kind, at) => (kind === SIX ? piano6(at) : [
  { key: 'voicing', label: 'Voicing', offset: at + 2, options: list(F.VOICINGS), help: PIANO },
  ...(kind === 'mp4' ? [{ key: 'pedalEffect', label: 'Pedal resonance', offset: at + 3, options: list(['Off', 'Normal', 'Strong']), help: PIANO }]
    : [['damperReso', kind === 'mp8' ? 'Damper effect' : 'Damper resonance', 4], ['stringReso', 'String resonance', 5], ...(kind === 'mp8' ? [] : [['keyOff', 'Key-off effect', 42]])].map(([key, label, i]) => ({ key, label, offset: at + i, min: 0, max: 10, help: PIANO }))),
]);
/** The MP6 shows a setting only for the sounds that have it. */
const familyOf = (d, at) => F.family6(d[at] * 128 + d[at + 1]), only = (at, names, o) => ({ ...o, dynamic: (d) => (names.includes(familyOf(d, at)) ? {} : { hidden: true }) });
const piano6 = (at) => [
  only(at, ['piano'], { key: 'voicing', label: 'Voicing', offset: at + 2, options: list(F.VOICINGS) }), only(at, ['piano'], { key: 'damperReso', label: 'Damper resonance', offset: at + 4, min: 0, max: 10 }), only(at, ['piano'], { key: 'stringReso', label: 'String resonance', offset: at + 5, min: 0, max: 10 }),
  { key: 'keyOff', label: 'Key-off effect', offset: at + 42, min: 0, max: 10, dynamic: (d) => { const f = familyOf(d, at); return f === 'piano' ? {} : f === 'epiano' ? { label: 'Key-off noise' } : { hidden: true }; } }, only(at, ['epiano'], { key: 'keyOffDelay', label: 'Key-off delay', offset: at + 38, min: 0, max: 127 }),
];
const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], num127 = (key, label, offset) => ({ key, label, offset, min: 0, max: 127 });
/** Amp simulator and tone wheels: the unit has them for zone 1 only; the key click for every drawbar organ. */
function only6(at, first) {
  const amp = { group: 'Amp simulator' }, perc = { group: 'Percussion and key click' }, w = (o) => only(at, ['wheel'], o);
  return [
    ...(first ? [{ key: 'ampOn', label: 'Amp simulator', offset: at + 48, options: SW, control: 'switch', ...amp }, ...[['ampDrive', 'Drive', 50], ['ampLevel', 'Level', 49], ['ampLow', 'EQ low', 51], ['ampHigh', 'EQ high', 52]].map(([k, l, i]) => ({ ...num127(k, l, at + i), ...amp })),
      ...FEET.map((n, i) => w({ key: `bar${i + 1}`, label: n, group: 'Drawbars', offset: at + 53 + i, min: 0, max: 8, control: 'drawbar', get: (d) => Math.round((d[at + 53 + i] + 1) / 16), set: (d, v) => { d[at + 53 + i] = v ? v * 16 - 1 : 0; } })),
      w({ key: 'perc', label: 'Percussion', offset: at + 62, options: SW, control: 'switch', ...perc }), w({ key: 'percLevel', label: 'Percussion level', offset: at + 63, options: list(['Soft', 'Normal']), ...perc }), w({ key: 'percDecay', label: 'Percussion decay', offset: at + 64, options: list(['Slow', 'Fast']), ...perc }), w({ key: 'percHarm', label: 'Percussion harmonic', offset: at + 65, options: list(['2nd', '3rd']), ...perc })] : []),
    only(at, first ? ['wheel', 'organ'] : ['organ'], { ...num127('click', 'Key click', at + 66), ...perc }),
  ];
}
/** Settings of the internal section that starts at byte `at`; cards by what they are for. */
const CARD = { tone: 'Sound', voicing: 'Sound', pedalEffect: 'Sound', damperReso: 'Sound', stringReso: 'Sound', keyOff: 'Sound', volume: 'Sound', pan: 'Sound', transpose: 'Sound', fine: 'Sound', cutoff: 'Tone', attack: 'Tone', decay: 'Tone', release: 'Tone', effectOn: 'Effects', effectType: 'Effects', effectRate: 'Effects', effectDepth: 'Effects', reverbOn: 'Effects', reverbDepth: 'Effects' };
const CONTROL = ['damper', 'footSwitch', 'expression', 'modulation', 'bender', 'bendRange'], cardOf = (key) => CARD[key] ?? (CONTROL.includes(key) ? 'Pedals and wheels' : /^ccValue/.test(key) ? 'Knobs' : 'Keys');
/** The MP6 has no page for these with a tone wheel sound. */
const NO_WHEEL = ['velComp', 'velOffset', 'solo', 'soloMode', 'modulation', 'bender', 'bendRange', 'pan'], notWheel = (at) => (p) => (NO_WHEEL.includes(p.key) ? { ...p, dynamic: (d, ctx) => (familyOf(d, at) === 'wheel' ? { hidden: true } : p.dynamic?.(d, ctx) ?? {}) } : p);
const internal = (kind, at, cc) => { const all = common(kind, at + BOTH.int, cc, false), c = kind === SIX ? all.map(notWheel(at)) : all, cut = c.findIndex((p) => p.key === 'effectDepth'); return [tone(kind, at), ...piano(kind, at), ...c.slice(0, cut), ...(F.isFive(kind) ? [{ key: 'effectType', ...effectType(kind, at + 40) }, { key: 'effectRate', ...effectRate(at + 41, at + 40) }] : []), ...c.slice(cut)]; };

// ------------------------------------------------------------------ a zone
/** The unit keeps which sections play beside the zone switch and its mode. */
function follow(d, z, kind) { const on = d[25 + z], mode = d[21 + z]; d[INT(z, kind) + BOTH.int] = on && mode !== 2 ? 1 : 0; d[EXT(z, kind) + BOTH.ext] = on && mode !== 1 ? 1 : 0; }
const named = (p, z, x, hidden) => ({ ...p, key: `z${z + 1}.${x}${p.key}`, section: `z${z + 1}`, dynamic: (d, ctx) => ({ ...(p.dynamic?.(d, ctx) ?? {}), ...(hidden(d) ? { hidden: true } : {}) }) });
function zone(kind, z) {
  const cc = 38 + 4 * z, e = EXT(z, kind), at = INT(z, kind), head = { section: `z${z + 1}`, group: 'Zone' }, noInt = (d) => d[21 + z] === 2, noExt = (d) => d[21 + z] === 1;
  const sw = (key, label, i, o) => ({ key, label, offset: e + i, options: SW, control: 'switch', ...o }), num = (key, label, i, o) => ({ key, label, offset: e + i, min: 0, max: 127, control: 'number', ...o });
  const out = [
    { key: 'channel', label: 'Channel', offset: e, options: Array.from({ length: 16 }, (_, i) => [i, one(i)]) },
    sw('sendProgram', 'Send program', 4), num('program', 'Program', 1, { format: one, control: 'list', dynamic: (d) => ({ hidden: !d[e + 4] }) }),
    sw('sendBank', 'Send bank', 5), num('msb', 'Bank MSB', 3, { dynamic: (d) => ({ hidden: !d[e + 5] }) }), num('lsb', 'Bank LSB', 2, { dynamic: (d) => ({ hidden: !d[e + 5] }) }),
    sw('sendVolume', 'Send volume', 6), sw('sendControls', 'Send controllers', 7, { help: 'Pan, fine tune and the knob values, when the setup is chosen' }), sw('sendBend', 'Send bend range', 8),
    ...(F.isFive(kind) ? [{ key: 'keyboard', label: 'Send the keyboard', offset: e + 43, options: SW, control: 'switch', get: (d) => d[e + 43] & 1, set: (d, v) => { d[e + 43] = (d[e + 43] & 126) | v; } }] : []),
  ];
  return [
    { ...head, key: `z${z + 1}.on`, label: 'Zone', offset: 25 + z, options: SW, control: 'switch', set: (d, v) => { d[25 + z] = v; follow(d, z, kind); } },
    { ...head, key: `z${z + 1}.mode`, label: 'Plays', offset: 21 + z, options: [[1, 'Internal sound'], [2, 'MIDI OUT'], [0, 'Both']], relayout: true, set: (d, v) => { d[21 + z] = v; if (v) d[17 + z] = v; follow(d, z, kind); } },
    ...[0, 1, 2, 3].map((k) => ({ ...head, group: 'Knobs', key: `z${z + 1}.cc${k}`, label: `Knob ${'ABCD'[k]} controller`, offset: cc + k, min: 0, max: 119, control: 'cc', ...(kind === SIX ? { ...pedalCC(['Aftertouch']), control: null, help: 'An internal sound takes 10, 70 to 78 and 93' } : z === 3 ? { help: 'With CC 72-75 in zone 4 the unit sends a damaged dump: it cannot be read back' } : {}), set: (d, v) => { d[cc + k] = v; if (v === 10) for (const a of [at + BOTH.int, e + BOTH.ext]) d[a + 27 + k] = d[a + 17]; } })),
    ...[...internal(kind, at, cc), ...(kind === SIX ? only6(at, z === 0) : [])].map((p) => named({ ...p, group: p.group ?? cardOf(p.key), ...(/^ccValue/.test(p.key) ? { label: p.label.replace('value', 'value, internal') } : {}) }, z, '', noInt)),
    ...out.map((p) => named({ ...p, group: 'MIDI OUT' }, z, 'out.', noExt)),
    ...common(kind, e + BOTH.ext, cc, true).map((p) => named({ ...p, group: /^ccValue/.test(p.key) ? 'Knobs' : `MIDI OUT: ${cardOf(p.key).replace('Sound', 'level and tuning').replace(/^[KPET]/, (c) => c.toLowerCase())}`, ...(/^ccValue/.test(p.key) ? { label: p.label.replace('value', 'value, MIDI OUT') } : {}) }, z, 'out.', noExt)),
  ];
}

const pedalCC = (extra) => ({ min: 0, max: 119 + extra.length, options: [...Array.from({ length: 120 }, (_, i) => [i, `CC ${i}${{ 1: ' Modulation', 7: ' Volume', 10: ' Pan', 11: ' Expression', 64: ' Hold', 66: ' Sostenuto', 67: ' Soft' }[i] ?? ''}`]), ...extra.map((n, i) => [120 + i, n])] });

// ------------------------------------------------------------------ the whole setup
// Files of the MP6 hold 0 as the tempo and 127 for the beat and the wheel: the unit then plays 120, 4/4 and takes modulation.
export function setupParams(kind) {
  const five = F.isFive(kind), c = (key, label, offset, group, o) => ({ key, label, offset, section: 'all', group, ...o }), user = (d) => d[61] === 7, rotaryAmp = kind === SIX ? ['Rotary slow / fast', 'Amp simulator'] : [];
  return [
    ...reverb(36).map((p) => ({ ...p, section: 'all', group: 'Reverb' })),
    ...(five ? [] : [{ ...effectType(kind, 34), key: 'effectType' }, { ...effectRate(35, 34), key: 'effectRate' }].map((p) => ({ ...p, section: 'all', group: 'Effect' }))),
    ...(kind === SIX ? [['Low', 0], ['Mid', 1], ['High', 3]].map(([n, i]) => c(`eq${i}`, n, 30 + i, 'Equalizer', { min: 55, max: 73, format: (v) => `${signed(v - 64)} dB` })) : ['Low', 'Low mid', 'High mid', 'High'].map((n, i) => c(`eq${i}`, n, 30 + i, 'Equalizer', { min: 52, max: 76, format: (v) => `${signed(v - 64)} dB` }))),
    ...(kind === SIX ? [c('eqFreq', 'Mid frequency', 32, 'Equalizer', { options: F.MID_HZ.map((f, i) => [55 + i, `${f} Hz`]) }),
      c('tempo', 'Tempo', 1, 'Metronome', { help: 'Goes with a file only: over MIDI the unit keeps its own tempo', min: 30, max: 300, format: (v) => `${v} BPM`, get: (d) => { const v = d[0] * 128 + d[1]; return v < 30 ? 120 : v; }, set: (d, v) => { d[0] = v >> 7; d[1] = v & 127; } }), c('pattern', 'Beat', 79, 'Metronome', { options: list(F.PATTERNS), get: (d) => F.PATTERNS[d[79]] ? d[79] : 3 }), c('metroVolume', 'Volume', 78, 'Metronome', { min: 0, max: 10, get: (d) => Math.min(10, d[78]) })] : []),
    c('volume', 'Master volume', 75, 'Panel', { min: 0, max: 127, control: 'fader' }),
    c('selected', 'Zone selected', 16, 'Panel', { options: list(['1', '2', '3', '4']) }), c('knobs', 'Knobs set', 29, 'Panel', { options: list(['Effect', 'EQ', 'Tone modify', 'Controllers']) }),
    c('swType', 'SW button', 58, 'Panel', { options: list(kind === SIX ? [...F.SWITCHES, 'Amp simulator'] : F.SWITCHES) }), c('swOn', 'SW', 59, 'Panel', { options: SW, control: 'switch', ...(five ? { help: 'As Rotary speed, the unit sets it by the rate of the first zone with a Rotary effect: on from 64' } : {}) }),
    ...(five ? [] : [c('transposeOn', 'Transpose', 56, 'Panel', { options: SW, control: 'switch' }), c('transpose', 'Transpose by', 57, 'Panel', { min: 40, max: 88, format: (v) => signed(v - 64), help: 'Semitones' })]),
    c('footCC', 'Foot switch', 54, 'Pedals and wheel', pedalCC(['SW button', ...rotaryAmp])), c('expCC', 'Expression pedal', 55, 'Pedals and wheel', pedalCC(['Aftertouch', 'Rotary slow / fast', ...rotaryAmp.slice(1)])),
    ...(five ? [c('wheelCC', 'Modulation wheel', 77, 'Pedals and wheel', kind === SIX ? { ...pedalCC(['Aftertouch', ...rotaryAmp]), get: (d) => (d[77] > 122 ? 1 : d[77]) } : { min: 0, max: 119, control: 'cc' }), c('leftPedal', 'Left pedal', 76, 'Pedals and wheel', { options: [[0, 'Sostenuto'], [127, 'Soft']], get: (d) => (d[76] === 127 ? 127 : 0) })] : []),
    c('stretch', 'Stretch tuning', 60, 'Tuning', { options: list(F.STRETCH) }), c('temperament', 'Temperament', 61, 'Tuning', { options: list(F.TEMPERAMENTS), relayout: true }),
    c('temperKey', 'Key', 62, 'Tuning', { options: list(F.NOTES), dynamic: (d) => ({ hidden: !d[61] }) }),
    ...F.NOTES.map((n, i) => c(`tune${i}`, n, 63 + i, 'User temperament', { min: 14, max: 114, format: (v) => signed(v - 64), help: 'Cents', dynamic: (d) => ({ hidden: !user(d) }) })),
    ...[0, 1, 2, 3].flatMap((z) => zone(kind, z)),
  ];
}
export const SETUP_SECTIONS = [{ key: 'z1', label: 'Zone 1' }, { key: 'z2', label: 'Zone 2' }, { key: 'z3', label: 'Zone 3' }, { key: 'z4', label: 'Zone 4' }, { key: 'all', label: 'All zones' }];

/** A sound of the MP5 or MP6: the internal section of a zone with a reverb and the four controller numbers. */
export const soundParams = (kind = 'mp5') => [
  ...[...internal(kind, 8, 3), ...(kind === SIX ? only6(8, true) : [])].map((p) => ({ ...p, group: p.group ?? cardOf(p.key) })), ...reverb(1).map((p) => ({ ...p, group: 'Effects' })),
  ...[0, 1, 2, 3].map((k) => ({ group: 'Knobs', key: `cc${k}`, label: `Knob ${'ABCD'[k]} controller`, offset: 3 + k, min: 0, max: 119, control: 'cc', set: (d, v) => { d[3 + k] = v; if (v === 10) d[41 + k] = d[31]; } })),
];
/** The sound as zone 1 of a setup, so that it can be heard before it is stored. */
export function soundAsSetup(s, kind = 'mp5') { const d = F.initSetup(kind); d.set(s.slice(8, s.length - 1), INT(0)); d[INT(0) + BOTH.int] = 1; d.set(s.slice(1, 3), 36); d.set(s.slice(3, 7), 38); return F.putName(d, 'Sound'); }
