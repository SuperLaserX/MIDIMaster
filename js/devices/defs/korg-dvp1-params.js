// The Korg DVP-1 (1985), a digital voice processor: the 35 settings of a program and its three keys, packed in 24 bytes, and the
// messages. From its own program (850803): the table of settings at 0040 (place, bits, highest value) and what the display shows for
// every value; the names are the panel's, the words for the values the owner's manual's. docs/devices/korg-dvp1.md.
//   F0 42 4n F7                 -> F0 42 3n 09 F7          which model (n: the MIDI channel, parameter 83)
//   F0 42 3n 09 10 F7           -> 40 + 24 bytes           the sound being played; no message asks for a stored program
//   F0 42 3n 09 40 (24) F7                                 into the edit buffer, no answer; the unit checks no value
//   F0 42 3n 09 41 oo vv F7                                one packed byte, no answer
//   F0 42 3n 09 11 pp F7        -> 21 done, 22 refused     writes the edit buffer into program pp (WRITE switch on ENABLE)
// Parameters 81 to 88 (gate, MIDI) are not in a program and no message reaches them.
import { readParam, writeParam } from '../../core/model/memmap.js';

export const SIZE = 24, PROGRAMS = 64, MODEL = 0x09, MODE_AT = 23, NOTE_AT = 18, NOTES = 5, KEY_LOW = 24, KEY_HIGH = 84, OFF = -13;
export const G = {
  mode: 'Mode', formant: 'Formant', bypass: 'Breath Bypass', wave: 'Internal', pitchEg: 'Pitch EG', dcaEg: 'DCA EG', mg: 'MG', bend: 'Bend', porta: 'Portamento',
  harm: 'Harmonize', chord: 'Chord', shift: 'Pitch Shift', chorus: 'Chorus', unison: 'Unison',
};
export const MODES = ['Vocoder', 'Harmonize', 'Int Wave', 'Pitch Shift']; // by the stored value; the keys stand Vocoder, Harmonize / Int Wave, Pitch Shift
export const WAVES = ['Female "a" 1', 'Female "a" 2', 'Male "a" 1', 'Male "a" 2', 'Male "a" 3', 'Female "la"', 'Female "lu"', 'Male "wo"'];
/** The modes that use a group (the panel lets no other mode select its parameters); a group not listed is used by all. */
export const USED_IN = {
  [G.formant]: [0, 2], [G.bypass]: [0, 2], [G.wave]: [2], [G.pitchEg]: [0, 2], [G.dcaEg]: [0, 2], [G.mg]: [0, 2], [G.bend]: [0, 2], [G.porta]: [0, 2],
  [G.harm]: [1], [G.chord]: [1], [G.shift]: [3],
};
export const modeOf = (d) => d[MODE_AT] & 3;

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NAMES[v % 12]}${Math.floor(v / 12) - 1}`; // 24 = C1, as the display has it
const texts = (...t) => t.map((x, i) => [i, x]), to = (max) => ({ min: 0, max }), TIME = to(15);
const SWITCH = { options: texts('Off', 'On'), control: 'switch' }, ONE = (max) => ({ min: 1, max, bias: -1 }); // shown from 1, stored from 0
const SIGNED = (max) => ({ signed: true, min: -max, max, format: (v) => (v > 0 ? `+${v}` : String(v)) });
/** A chord note: bit 5 says it sounds, the five bits below are semitones. The display shows "--" for a note that is off. */
const chordNote = (i) => {
  const at = NOTE_AT + i, semis = (b) => ((b & 0x1f) ^ 0x10) - 0x10, on = (b) => !!(b & 0x20) && Math.abs(semis(b)) <= 12;
  return {
    options: [[OFF, 'Off'], ...Array.from({ length: 25 }, (_, k) => [k - 12, k > 12 ? `+${k - 12}` : String(k - 12)])],
    get: (d) => (on(d[at]) ? semis(d[at]) : OFF),
    set: (d, v) => { if (v === OFF) { if (on(d[at])) d[at] = 0x13; } else d[at] = 0x20 | (v & 0x1f); },
    help: `Semitones above or below the input. Off: this note is silent.${i === 4 ? ' With Chorus on, note 5 is silent.' : ''}`,
  };
};
// [panel number, key, group, label, offset, shift, bits, more]
const ROWS = [
  [0, 'mode', G.mode, 'Mode', MODE_AT, 0, 2, { options: [0, 2, 1, 3].map((v) => [v, MODES[v]]), control: 'list', relayout: true, help: 'The four MODE keys. A program keeps the settings of all four modes.' }],
  [11, 'shift', G.formant, 'Shift', 0, 0, 5, { ...SIGNED(15), help: 'Below 0: a slow, old or male voice. Above 0: a shrill, child or female voice.' }],
  [12, 'track', G.formant, 'KBD Track', 0, 5, 2, { options: texts('0 Off', '1 Half', '2 Full'), help: 'How much the formants follow the notes played.' }],
  [13, 'window', G.formant, 'Window Length', 1, 4, 3, { ...ONE(8), help: '1 is mumbled, 8 is distinct. KBD Track Off: little effect on high notes.' }],
  [14, 'bypass', G.bypass, 'Level', 2, 4, 3, { ...to(7), help: 'How loud the consonants go straight to the output. No effect in Int Wave mode.' }],
  [15, 'levelThr', G.bypass, 'Level Threshold', 3, 4, 1, { options: texts('1 Low', '2 High'), help: 'The level that tells consonants from vowels. 1: "h" sounds are clearer. 2: fewer vowels leak at a low input level.' }],
  [16, 'pitchThr', G.bypass, 'Pitch Threshold', 3, 5, 1, { options: texts('1 Low', '2 High'), help: 'The frequency that tells consonants from vowels. 1: "s" sounds are clearer. 2: fewer vowels leak with a high voice.' }],
  [21, 'wave', G.wave, 'Waveform', 1, 0, 3, { options: WAVES.map((w, i) => [i, `${i + 1} ${w}`]), help: 'The stored voice that sounds in place of the input.' }],
  [31, 'pAttack', G.pitchEg, 'Attack', 2, 0, 4, { ...TIME, help: 'The time to the largest pitch change.' }],
  [32, 'pDecay', G.pitchEg, 'Decay', 3, 0, 4, { ...TIME, help: 'The time back to the pitch of the note.' }],
  [33, 'pPolarity', G.pitchEg, 'Polarity', 4, 4, 1, { options: texts('1 Drop', '2 Rise'), help: '1: the pitch drops below the note and comes back. 2: it rises above the note.' }],
  [34, 'pInt', G.pitchEg, 'Intensity', 4, 0, 4, { ...TIME, help: '0: no pitch change.' }],
  [35, 'aAttack', G.dcaEg, 'Attack', 5, 0, 4, TIME], [36, 'aRelease', G.dcaEg, 'Release', 6, 0, 4, TIME],
  [41, 'mgRate', G.mg, 'Frequency', 7, 0, 4, TIME], [42, 'mgDelay', G.mg, 'Delay', 8, 0, 4, TIME],
  [43, 'mgPitch', G.mg, 'Pitch', 9, 0, 4, { ...TIME, help: 'Vibrato. Controller 1 adds to it.' }], [44, 'mgDca', G.mg, 'DCA', 10, 0, 4, { ...TIME, help: 'Tremolo. Controller 2 adds to it.' }],
  [45, 'bendPitch', G.bend, 'Pitch', 11, 0, 4, { ...to(12), help: 'Semitones.' }],
  [46, 'bendFormant', G.bend, 'Formant', 11, 4, 1, { ...SWITCH, help: 'On: pitch bend also moves the formants.' }],
  [47, 'porta', G.porta, 'Time', 12, 0, 4, { ...TIME, help: '0 is off.' }], [48, 'hold', G.porta, 'Hold', 12, 4, 1, { ...SWITCH, help: 'On: a note goes on after its key is released.' }],
  [51, 'keyNote', G.harm, 'Key Note', 17, 0, 7, { min: KEY_LOW, max: KEY_HIGH, format: noteName, help: 'Play this key and the output has the pitch of the input. Other keys shift it by their distance from this key.' }],
  [52, 'keyChange', G.harm, 'Key Change', 16, 1, 1, { ...SWITCH, help: 'On: the first key of a chord is the key note.' }],
  [53, 'chordMemory', G.harm, 'Chord Memory', 16, 0, 1, { ...SWITCH, help: 'On: notes go on after the keys are released, and the Chord notes sound without a keyboard.' }],
  ...Array.from({ length: NOTES }, (_, i) => [54 + i, `note${i + 1}`, G.chord, `Note ${i + 1}`, NOTE_AT + i, 0, 6, chordNote(i)]),
  [61, 'coarse', G.shift, 'Coarse', 13, 0, 5, { ...SIGNED(12), help: 'Semitones.' }], [62, 'fine', G.shift, 'Fine', 14, 0, 7, { ...to(99), help: 'Cents, added to Coarse.' }],
  [0, 'chorusOn', G.chorus, 'Chorus', MODE_AT, 3, 1, { ...SWITCH, help: 'The CHORUS key. On: four notes at once, not five.' }],
  [71, 'cSpeed', G.chorus, 'Speed', 15, 0, 2, ONE(4)], [72, 'cInt', G.chorus, 'Intensity', 15, 2, 2, ONE(4)],
  [73, 'cEffect', G.chorus, 'Effect', 15, 4, 2, { ...ONE(3), help: 'How much of the sound has the chorus.' }],
  [0, 'unisonOn', G.unison, 'Unison', MODE_AT, 2, 1, { ...SWITCH, help: 'The UNISON key. On: one note at a time.' }],
  [74, 'detune', G.unison, 'Detune', 13, 5, 2, { ...to(3), help: '0: one voice sounds. 1 to 3: all five sound, more and more apart. In Pitch Shift mode it works with Unison off too.' }],
];
export const PARAMS = ROWS.map(([panel, key, group, label, offset, shift, bits, more]) => ({
  key, group, label, offset, size: 1, shift, bits, panel, ...more, help: [more.help, panel ? `Panel: ${panel}.` : ''].filter(Boolean).join(' '),
  ...(USED_IN[group] ? { dynamic: (d) => ({ hidden: !USED_IN[group].includes(modeOf(d)) }) } : {}),
}));
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
const NOTE_PARAMS = PARAMS.filter((p) => p.group === G.chord), PLAIN = PARAMS.filter((p) => p.group !== G.chord);

/** Only values the panel can set, and nothing in the spare bits. A chord note that is off keeps its five bits (the unit looks at bit 5 only). */
export function tidy(bytes) {
  const d = new Uint8Array(SIZE);
  for (const p of PLAIN) { const v = readParam(bytes, p); writeParam(d, p, p.options ? (p.options.some(([x]) => x === v) ? v : p.options[0][0]) : Math.max(p.min, Math.min(p.max, v))); }
  for (const p of NOTE_PARAMS) d[p.offset] = p.get(bytes) === OFF ? bytes[p.offset] & 0x1f : bytes[p.offset] & 0x3f;
  return d;
}
/** A plain sound of our own: the vocoder, one chord note, no modulation. */
export function initProgram() {
  const d = new Uint8Array(SIZE);
  for (const [k, v] of Object.entries({ window: 8, bypass: 4, aAttack: 1, aRelease: 3, mgRate: 8, bendPitch: 2, keyNote: 48, note1: 0, cSpeed: 2, cInt: 2, cEffect: 2, detune: 1 })) writeParam(d, BY_KEY.get(k), v);
  return d;
}
export const sameSound = (a, b) => !!a && !!b && a.length === SIZE && b.length === SIZE && a.every((v, i) => v === b[i]);
/** What a program is, in a list: the unit keeps no names. */
export function summary(d) {
  if (!d || d.length < SIZE) return '';
  const v = (k) => readParam(d, BY_KEY.get(k)), mode = modeOf(d), signed = (x) => (x > 0 ? `+${x}` : String(x));
  const notes = NOTE_PARAMS.map((p) => p.get(d)).filter((x) => x !== OFF).map(signed).join(' ');
  const what = [MODES[0], `${MODES[1]}${notes ? ` ${notes}` : ''}`, `${MODES[2]} ${v('wave') + 1}`, `${MODES[3]} ${signed(v('coarse'))}${v('fine') ? ` and ${v('fine')} cents` : ''}`][mode];
  return `${what}${v('chorusOn') ? ', chorus' : ''}${v('unisonOn') ? ', unison' : ''}`;
}

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const msg = (ctx, ...rest) => [0xf0, 0x42, 0x30 | chOf(ctx), MODEL, ...rest, 0xf7];
export const M = {
  which: (ctx) => [0xf0, 0x42, 0x40 | chOf(ctx), 0xf7],
  select: (ctx, n) => [0xc0 | chOf(ctx), n & 63],
  request: (ctx) => msg(ctx, 0x10),
  dump: (ctx, d) => msg(ctx, 0x40, ...tidy(d)),
  value: (ctx, offset, v) => msg(ctx, 0x41, offset, v),
  write: (ctx, n) => { if (!(n >= 0 && n < PROGRAMS)) throw new Error('Programs are 11 to 88.'); return msg(ctx, 0x11, n); },
};
export const isOurs = (b) => b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
const LENGTH = { 0x10: 6, 0x11: 7, 0x21: 6, 0x22: 6, 0x40: SIZE + 6, 0x41: 8 };
/** What a message is, by its function and length; null for anything else (also the unit's two service functions, 70 and 78). */
export const fnOf = (b) => (!b || !isOurs(b) ? null : b.length === 5 ? 0 : LENGTH[b[4]] === b.length ? b[4] : null);
export const isDump = (b) => fnOf(b) === 0x40 && b.slice(5, 5 + SIZE).every((v) => v < 0x80);
export const soundOf = (b) => tidy(b.slice(5, 5 + SIZE));
export const progName = (n) => `${(n >> 3) + 1}${(n & 7) + 1}`;
/** One value message in words: a packed byte holds up to three settings. */
export const valueWord = (offset, v) => {
  if (offset >= SIZE) return `value ${offset} = ${v}`;
  const d = new Uint8Array(SIZE); d[offset] = v;
  const word = (p) => { const x = readParam(d, p), o = p.options?.find(([k]) => k === x); return o ? o[1] : p.format ? p.format(x) : x; };
  return PARAMS.filter((p) => p.offset === offset).map((p) => `${p.group === p.label ? '' : `${p.group} `}${p.label} = ${word(p)}`).join(', ');
};
