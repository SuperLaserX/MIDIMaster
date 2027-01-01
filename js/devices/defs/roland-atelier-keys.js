// Roland Atelier organs: the voices and settings of their own keyboards (model ID 62H), from Roland's MIDI Implementation of the AT-900P, 900,
// 900C, 800, 500, 350C, 300, 100 and 75 (version 1.02). An organ takes them with MIDI IN Mode 2 and never sends them.
// Written from the document, not checked with an organ or its OS. docs/devices/roland-at300.md.
//
//   atelierKeys({ name, small }) -> { page, is(raw): the message or null, describe(raw), fromMessages(messages) }
//     small: the AT-300 / AT-100 / AT-75: no Manual Percussion, no Vintage Organ for the pedals, only its flute set, no vibrato switch
//     lists, adapt, organ: for another generation (roland-at90sl.js): { voices, drums, perc } in place of the lists here; adapt(settings) -> settings;
//       the name of the page's organ section
//     variation: false for organs without the reverb variations (00 00 2A)
import { dt1, parseDt1 } from '../../core/midi/roland.js';
import { drawbar } from './roland-ckp.js';
import { table, upTo, signed, wholeTranslator } from './roland-air-control.js';
import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { VOICES, DRUM_SETS, PERC_SETS } from './roland-atelier-keys-data.js';

export const KEYS_MODEL = [0x62];
const DEV = 0x10, LIST = { control: 'list' }, names = (...n) => ({ options: n.map((x, i) => [i, x]) });
const onOff = { ...names('Off', 'On'), control: 'switch' };
/** A voice is a number, a bank MSB and a bank LSB; one of the banks is always 0. Kept as number * 128 + bank. */
const pick = (n, bank) => n * 128 + bank;
const voicesOf = (kinds) => ({ options: Object.entries(kinds).flatMap(([kind, list]) => list.map(([label, n, msb]) => [pick(n, msb), `${kind}: ${label}`])) });
const sets = (list) => ({ options: list.map(([label, n, lsb]) => [pick(n, lsb), label]) });
const msbVoice = (v) => [v >> 7, v & 127, 0], lsbSet = (v) => [v >> 7, 0, v & 127];

/** [value in the list, its text, REVERB VARIATION, REVERB MACRO] */
const REVERBS = [...['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning Delay'].map((n, i) => [i, n, 0, i]), [8, 'Small Church', 1, 0], [9, 'Cathedral', 1, 3], [10, 'Large Church', 1, 4]];
const HARMONIES = ['Duet', 'Traditional *', 'Broadway', 'Octave 1 *', 'Octave 2 *', '1 Note *', 'Dixieland', 'Organ', '2 Notes *', 'Synth', 'Combo', 'Strings', '3 Notes *', 'Flute', 'Harp', 'Hymn', 'Hymn 2', 'Jazz Scat', 'Gospel', 'Block', '4 Notes *', 'Big Band',
  'Brass', 'Country', 'Organ *', 'Big Band *', 'Strings *', 'Block *', 'Hymn *', 'Duet/Dixie *', 'Combo/Brass *', 'Jazz Scat *', 'Country/Syn *', 'Broadway *', 'Flute *', 'Gospel *'];
const DBEAM = ['Off', 'Pitch', 'Filter', 'Volume', 'Bass Drum + Cymbal', 'Mallet Cymbal', 'Wind Chime Up', 'Rotary Fast/Slow', 'Pitch Up', 'Modulation', 'Fill In', 'Break', 'N.Control 1', 'N.Control 2', 'Crash Cymbal', 'Concert Cymbal', 'Concert BD',
  'Church Bell', 'Big Gong', 'Wind Chime Down', 'Triangle', 'Vibraslap', 'Wind Whistle', 'Big Shot', 'Smash Glass', 'Wheel Brake'];
const FOOT = names('Rotary Fast/Slow', 'Glide', 'Leading Bass', 'Rhythm Start/Stop', 'Composer Play/Stop', 'Intro/Ending', 'Variation Up', 'Variation Down', 'Variation Alt.', 'Damper of Upper', 'Damper of Lower', 'Break', 'N.Control 1', 'N.Control 2', 'Off');
const SUSTAIN = names('Short', 'Middle', 'Long'), touch = { options: [[1, 'Off'], ...upTo(10).map((i) => [i + 2, String(i + 1)])], ...LIST };
const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], noteText = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`, keys = (a, b) => ({ options: upTo(b - a + 1).map((i) => [a + i, noteText(a + i)]), ...LIST });
const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
/** The registration a player knows as the first one of a jazz organ; ours, not the maker's. */
const START = [8, 8, 8, 0, 0, 0, 0, 0, 0];

export function atelierKeys({ name: NAME, small = false, lists = { voices: VOICES, drums: DRUM_SETS, perc: PERC_SETS }, adapt = (settings) => settings, organ = 'Vintage Organ', variation = true }) {
  const reverbs = variation ? REVERBS : REVERBS.slice(0, 8);
  const voiceList = voicesOf(lists.voices);
  // Fields: [key, label, group, max | {options}, first value, help, { at: [address], wire, ... }]
  const F = [], add = (section) => (key, label, group, what, first, help, at, more = {}) => F.push([key, label, group, what, first, help, { at, section, ...more }]);
  const shift = { min: -24, format: signed, wire: (v) => [v + 64] };

  /** One layer of a keyboard. aa: its address 01 aa. */
  function layer(put, key, group, aa, { muted, voice, chorus = true, dbeam = false }) {
    put(`${key}Mute`, 'Mute', group, onOff, muted, '', [1, aa, 0]);
    put(`${key}Voice`, 'Voice', group, voiceList, voice, 'The voices of all models. A voice that your organ does not have may stay silent or not change.', [1, aa, 1], { ...LIST, max: 16383, wire: msbVoice });
    put(`${key}Volume`, 'Volume', group, 127, 100, '', [1, aa, 4]);
    put(`${key}Reverb`, 'Reverb depth', group, 127, 40, '', [1, aa, 5]);
    if (chorus) put(`${key}Chorus`, 'Chorus', group, onOff, 0, '', [1, aa, 6]);
    put(`${key}Shift`, 'Key shift', group, 24, 0, 'In semitones', [1, aa, 7], shift);
    if (dbeam) {
      put(`${key}BeamFilter`, 'D Beam filter', group, 127, 127, '', [1, aa, 0x3a]);
      put(`${key}BeamVolume`, 'D Beam volume', group, 127, 127, '', [1, aa, 0x3b]);
    }
  }
  const sustain = (put, key, group, aa) => { put(`${key}Sustain`, 'Sustain', group, onOff, 0, '', [1, aa, 3]); put(`${key}SustainLength`, 'Sustain length', group, SUSTAIN, 0, '', [1, aa, 4], LIST); };

  const U = add('upper');
  layer(U, 'uOrgan', 'Upper: Organ', 1, { muted: 0, voice: pick(0, 0), dbeam: true });
  layer(U, 'uSymph', 'Upper: Symphonic', 2, { muted: 1, voice: pick(40, 0), dbeam: true });
  layer(U, 'uOrch', 'Upper: Orchestral', 3, { muted: 1, voice: pick(56, 2), dbeam: true });
  sustain(U, 'u', 'Upper keyboard', 0);
  U('glide', 'Glide', 'Upper keyboard', onOff, 0, 'The pitch falls and comes back while it is on.', [1, 0, 5]);
  U('uTouch', 'Initial touch', 'Upper keyboard', touch, 1, 'How much the force of a key changes the sound', [0, 0, 0x2e]);
  U('after', 'Aftertouch', 'Upper keyboard', onOff, 0, '', [0, 0, 0x55]);
  U('afterSens', 'Aftertouch sensitivity', 'Upper keyboard', { options: upTo(10).map((i) => [i, String(i + 1)]) }, 4, '', [0, 0, 0x56], LIST);

  const L = add('lower');
  layer(L, 'lOrgan', 'Lower: Organ', 0x11, { muted: 0, voice: pick(14, 0) });
  layer(L, 'lSymph', 'Lower: Symphonic', 0x12, { muted: 1, voice: pick(40, 0) });
  layer(L, 'lOrch', 'Lower: Orchestral', 0x13, { muted: 1, voice: pick(56, 2) });
  sustain(L, 'l', 'Lower keyboard', 0x10);
  L('lHold', 'Lower hold', 'Lower keyboard', onOff, 0, 'A chord sounds until the next one.', [1, 0x10, 0]);
  L('lTouch', 'Initial touch', 'Lower keyboard', touch, 1, 'How much the force of a key changes the sound', [0, 0, 0x2f]);
  L('bassSplit', 'Bass split', 'Splits', onOff, 0, 'The left end of the Lower keyboard plays the pedal voice.', [0, 0, 0x30]);
  L('bassSplitAt', 'Bass split point', 'Splits', keys(0x1c, 0x67), 47, 'The highest key of the bass', [0, 0, 0x31]);
  L('soloLower', 'Solo to Lower', 'Splits', onOff, 0, 'The Lower keyboard plays the solo voice.', [0, 0, 0x2c]);
  L('soloMode', 'Solo to Lower mode', 'Splits', names('Layer', 'Split'), 0, 'Layer: with the lower voices. Split: from the split point up.', [0, 0, 0x32], LIST);
  L('soloSplitAt', 'Solo split point', 'Splits', keys(0x21, 0x60), 60, '', [0, 0, 0x33]);
  L('pedalLower', 'Pedal to Lower', 'Splits', onOff, 0, 'The Lower keyboard plays the pedal voice too.', [0, 0, 0x2d]);

  const B = add('pedal');
  layer(B, 'pOrgan', 'Pedal: Organ', 0x21, { muted: 0, voice: pick(114, 0), chorus: false });
  layer(B, 'pOrch', 'Pedal: Orchestral', 0x22, { muted: 1, voice: pick(114, 0), chorus: false });
  B('pMode', 'Pedal bass mode', 'Pedalboard', names('Mono', 'Poly'), 0, '', [1, 0x20, 1], LIST);
  sustain(B, 'p', 'Pedalboard', 0x20);
  B('pTouch', 'Initial touch', 'Pedalboard', onOff, 0, '', [0, 0, 0x58]);

  const S = add('solo');
  layer(S, 'solo', 'Solo', 0x31, { muted: 1, voice: pick(94, 0), chorus: false, dbeam: true });
  S('soloPoly', 'Solo mode', 'Solo keys', names('Mono', 'Poly'), 0, '', [1, 0x30, 1], LIST);
  S('soloType', 'Solo type', 'Solo keys', names('Top note', 'Last note'), 0, 'Which key of a chord the solo voice plays', [1, 0x30, 2], LIST);
  S('soloDamper', 'Solo damper', 'Solo keys', onOff, 0, 'The damper pedal holds the solo voice too.', [0, 0, 0x52]);
  const drums = (key, group, aa, list) => {
    S(`${key}Mute`, 'Mute', group, onOff, 1, '', [1, aa, 0]);
    S(`${key}Set`, 'Set', group, sets(list), 0, '', [1, aa, 1], { ...LIST, max: 16383, wire: lsbSet });
    S(`${key}Volume`, 'Volume', group, 127, 100, '', [1, aa, 4]);
    S(`${key}Reverb`, 'Reverb depth', group, 127, 40, '', [1, aa, 5]);
  };
  drums('drum', 'Manual Drum', 0x41, lists.drums);
  if (!small) drums('perc', 'Manual Percussion', 0x51, lists.perc);

  const O = add('organ'), ORGAN = 'Vintage Organ';
  O('vMute', 'Vintage Organ', ORGAN, onOff, 0, 'For all keyboards together', [2, 0, 0], { wire: (v) => [v ? 0 : 127], format: (v) => (v ? 'On' : 'Off') });
  if (!small) O('vSet', 'Set', ORGAN, { options: [[1, 'Flute'], [2, 'Pipe'], [3, 'Theater']] }, 1, 'The AT-500 and AT-350C have only Flute.', [2, 0, 2], { ...LIST, min: 1 });
  O('vFlute', 'Flute volume', ORGAN, 127, 100, '', [0, 0, 0x3c]);
  O('vType', 'Flute type', ORGAN, names('Jazz', 'Rock'), 0, '', [0, 0, 0x42], LIST);
  if (!small) O('vVibrato', 'Vibrato and chorus', ORGAN, onOff, 0, '', [2, 0, 0x37]);
  O('vVibType', 'Vibrato and chorus type', ORGAN, { options: [[0, 'Vibrato 1'], [5, 'Chorus 3']] }, 5, '', [0, 0, 0x38], LIST);
  O('vPerc', 'Percussion', ORGAN, { options: [[0, 'Off'], [1, "4', fast decay"], [2, "2 2/3', fast decay"], [0x41, "4', slow decay"], [0x42, "2 2/3', slow decay"]] }, 0, 'Upper keyboard only', [2, 0, 13], LIST);
  O('vPercSoft', 'Percussion soft level', ORGAN, 15, 8, '', [0, 0, 0x4e]);
  [['vu', 'Upper harmonic bars', 0], ['vl', 'Lower harmonic bars', 1], ...(small ? [] : [['vp', 'Pedal harmonic bars', 2]])].forEach(([key, group, k]) => {
    FEET.forEach((f, i) => O(`${key}${i}`, f, group, 8, k === 2 ? (i ? 0 : 8) : START[i], '', [2, k, 3 + i], drawbar(f)));
    O(`${key}Level`, 'Level', group, 127, 100, 'For the sets Pipe and Theater. The volume of the set Flute is Flute volume.', [2, k, 1]);
    O(`${key}Reverb`, 'Reverb send', group, 127, 40, '', [2, k, 14]);
  });
  O('odrive', 'Overdrive', 'Organ sound', 127, 0, '', [0, 0, 0x3f]);
  const eq = { min: -12, format: signed, wire: (v) => [v + 64] };
  O('eqHigh', 'EQ high', 'Organ sound', 12, 0, '', [0, 0, 0x40], eq);
  O('eqLow', 'EQ low', 'Organ sound', 12, 0, '', [0, 0, 0x41], eq);
  O('leak', 'Leakage', 'Organ sound', 127, 0, 'Noise of the tone wheels', [0, 0, 0x4a]);
  O('clickOn', 'On click', 'Organ sound', 31, 8, '', [0, 0, 0x4b]);
  O('clickOff', 'Off click', 'Organ sound', 31, 0, '', [0, 0, 0x4c]);

  const X = add('effects');
  X('rotary', 'Rotary', 'Rotary', onOff, 0, '', [0, 0, 2]);
  X('rotaryFast', 'Speed', 'Rotary', names('Slow', 'Fast'), 0, '', [0, 0, 3], { control: 'switch' });
  X('rotaryType', 'Type', 'Rotary', names('Type 1', 'Type 2'), 0, '', [0, 0, 0x43], LIST);
  X('brake', 'Wheel brake', 'Rotary', onOff, 0, '', [0, 0, 0x57]);
  X('wSlow', 'Woofer slow speed', 'Rotary', 127, 20, '', [0, 0, 0x44]); X('wFast', 'Woofer fast speed', 'Rotary', 127, 100, '', [0, 0, 0x45]); X('wAccel', 'Woofer acceleration', 'Rotary', 15, 8, '', [0, 0, 0x46]);
  X('tSlow', 'Tweeter slow speed', 'Rotary', 127, 20, '', [0, 0, 0x47]); X('tFast', 'Tweeter fast speed', 'Rotary', 127, 100, '', [0, 0, 0x48]); X('tAccel', 'Tweeter acceleration', 'Rotary', 15, 8, '', [0, 0, 0x49]);
  X('revType', 'Type', 'Reverb', { options: reverbs.map(([v, n]) => [v, n]) }, 3, '', [0, 0, 0], { ...LIST });
  X('revLevel', 'Level', 'Reverb', 127, 64, '', [0, 0, 1]);
  X('wall', 'Wall type', 'Reverb', names('Drapery', 'Carpet', 'Acoustic Tile', 'Wood', 'Brick', 'Plaster', 'Concrete Block', 'Marble'), 3, 'The material of the walls of the room', [0, 0, 0x29], LIST);

  const P = add('play');
  P('transpose', 'Transpose', 'Performance', { options: upTo(12).map((i) => [i, NOTES[(i + 8) % 12]]) }, 4, 'The key that sounds when you play C. C: not transposed.', [0, 0, 0x2b], LIST);
  P('harmony', 'Harmony Intelligence', 'Performance', onOff, 0, 'Adds notes to the melody by the chord of the Lower keyboard.', [0, 0, 0x34]);
  P('harmonyType', 'Harmony type', 'Performance', names(...HARMONIES), 0, 'The types with * keep the voice that is selected. The others select voices of their own.', [0, 0, 0x35], LIST);
  P('chordInt', 'Chord Intelligence', 'Performance', onOff, 0, 'One to three keys play a whole chord.', [0, 0, 0x20]);
  P('chordHold', 'Chord hold', 'Performance', onOff, 0, '', [0, 0, 0x21]);
  P('leading', 'Leading bass', 'Performance', onOff, 0, '', [0, 0, 0x22]);
  P('nWhere', 'N.Control for', 'Performance', names('All', 'Upper', 'Lower', 'Pedal', 'Solo'), 0, 'The keyboard that N.Control 1 and 2 change (SuperNATURAL / Articulation voices)', [0, 0, 0x4d], LIST);
  P('n1', 'N.Control 1', 'Performance', onOff, 0, '', [0, 0, 0x36], { wire: (v) => [v] });
  P('n2', 'N.Control 2', 'Performance', onOff, 0, '', [0, 0, 0x36], { wire: (v) => [0x10 | v] });
  const A = 'Accompaniment';
  [['acc', 'Accomp', 0x23, 0x24], ['rhy', 'Rhythm', 0x25, 0x26], ['bas', 'Bass', 0x27, 0x28]].forEach(([k, n, v, r]) => { P(`${k}Volume`, `${n} volume`, A, 127, 100, '', [0, 0, v]); P(`${k}Reverb`, `${n} reverb`, A, 127, 40, '', [0, 0, r]); });
  const C = 'Pedals and D Beam';
  P('exprCurve', 'Expression curve', C, { options: upTo(4).map((i) => [i, String(i)]) }, 0, '', [0, 0, 0x3d], LIST);
  P('damper', 'Damper pedal for', C, names('Upper', 'Lower'), 0, '', [0, 0, 0x51], LIST);
  P('footL', 'Left foot switch', C, FOOT, 14, '', [0, 0, 0x4f], LIST); P('footR', 'Right foot switch', C, FOOT, 14, '', [0, 0, 0x50], LIST);
  P('bender', 'Bender/vibrato for', C, { options: [[0, 'Upper'], [3, 'Lower'], [6, 'Pedal']] }, 0, '', [0, 0, 0x53], LIST);
  P('bendRange', 'Bend range', C, 12, 2, 'In semitones', [0, 0, 0x54]);
  P('beam', 'D Beam', C, names(...DBEAM), 0, '', [0, 0, 0x3e], LIST);

  const T = table(adapt(F)), byAt = new Map(T.params.map((p) => [`${p.at}`, p])), one = (at, data) => dt1(KEYS_MODEL, DEV, at, data);
  /** The messages of one setting. */
  function messages(p, d) {
    const v = readParam(d, p);
    if (p.key === 'revType' || p.key === 'revLevel') { // the level has no message of its own: type and level go together
      const [, , church, macro] = REVERBS[readParam(d, T.by.get('revType'))] ?? REVERBS[0];
      return [...(variation ? [one([0, 0, 0x2a], [church])] : []), one([0, 0, 0], [macro, readParam(d, T.by.get('revLevel'))])];
    }
    return [one(p.at, p.wire ? p.wire(v) : [v])];
  }
  const all = (d) => T.params.filter((p) => p.key !== 'revLevel').flatMap((p) => messages(p, d));
  const is = (raw) => { const x = parseDt1(raw, KEYS_MODEL, 3); return x?.ok ? x : null; };
  /** One message into the settings: { p, v } of what it sets. */
  function take(d, x) {
    const [a] = x.data, [m, k, l] = x.addr, hit = [];
    const set = (p, v) => { if (p) { writeParam(d, p, v); hit.push(p); } };
    if (variation && !m && !k && l === 0x2a) { // a variation: the macro that is set stays
      const now = REVERBS[readParam(d, T.by.get('revType'))] ?? REVERBS[0], r = REVERBS.find((y) => y[2] === (a & 1) && y[3] === now[3]) ?? REVERBS.find((y) => y[2] === (a & 1));
      set(T.by.get('revType'), r[0]); return hit;
    }
    if (!m && !k && !l) {
      const now = REVERBS[readParam(d, T.by.get('revType'))] ?? REVERBS[0], r = REVERBS.find((y) => y[2] === now[2] && y[3] === a);
      if (r) set(T.by.get('revType'), r[0]);
      if (x.data.length > 1) set(T.by.get('revLevel'), x.data[1]);
      return hit;
    }
    if (!m && !k && l === 0x36) { set(T.by.get(a & 0x10 ? 'n2' : 'n1'), a & 1); return hit; }
    if (l === 1 && x.data.length >= 3) { const p = byAt.get(`${x.addr}`), v = p && pick(a, p.wire === lsbSet ? x.data[2] : x.data[1]); if (p?.options.some(([o]) => o === v)) set(p, v); return hit; }
    const p = byAt.get(`${x.addr}`);
    if (!p) return hit;
    const v = p.key.startsWith('vMute') ? (a ? 0 : 1) : p.min < 0 ? a - 64 : a;
    if (v >= p.min && v <= p.max) set(p, v);
    return hit;
  }
  const fromMessages = (list) => { const d = T.init(); let any = false; for (const m of list) { const x = is(m); if (x) any = take(d, x).length > 0 || any; } return any ? d : null; };
  const describe = (raw) => {
    const x = is(raw); if (!x) return null;
    const d = T.init(), [p] = take(d, x);
    return p ? `Keyboards: ${p.group}, ${p.label}: ${formatParam(p, readParam(d, p))}` : 'Keyboards: a setting that is not on the page';
  };

  const page = {
    key: 'keys', page: 'Keyboards', icon: '▤', label: 'Keyboards', size: T.size, params: T.params, init: () => T.init(), cols: 3, generator: false, name: () => '',
    layout: [...new Set(T.params.map((p) => p.group))].map((group) => ({ group, ...(/harmonic bars/.test(group) ? { wide: true } : {}) })),
    sections: [['upper', 'Upper'], ['lower', 'Lower'], ['pedal', 'Pedal'], ['solo', small ? 'Solo, drums' : 'Solo, percussion'], ['organ', organ], ['effects', 'Effects'], ['play', 'Performance']].map(([key, label]) => ({ key, label })),
    note: `The organ's own voices. Set MIDI IN Mode to MODE 2 for this page. Send only: the ${NAME} cannot send these settings, so this page does not show what the organ has.`,
    sendParam: (p, _v, d) => messages(p, d),
    sendAll: { label: `Send to ${NAME}`, title: `Every setting of this page. A registration on the ${NAME} brings its own back`, memory: false, build: all },
    toSyx: (d) => all(d).flat(), fromSyx: fromMessages,
    ...wholeTranslator('roland-atelier', 'program', () => T.init(), ''),
  };
  return { page, is, describe, fromMessages, take, all, T };
}
