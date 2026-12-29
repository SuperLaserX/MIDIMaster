// Roland's Total Percussion Pads SPD-20 (1998) and SPD-11 (1992): settings, addresses and first values. Built from their owner's manuals alone
// (docs/devices/roland-spd-20.md); nothing ran in an emulator or on hardware. No DOM. Messages: tdModel in roland-td-early-model.js.
//
//   spdModel({ name, model, patches, lists, split: bits in the lower byte of an instrument number, mute: has a "phrase loop mute", channels: what TX CH offers,
//     alternate: gate time ALt, pedalCc: the ninth setting of a patch, system: [parameters], systemFirst: [bytes], chain: bytes, notes: codes of instruments for
//     the notes 35-81 })
import { tdModel, one, options, upTo, centre, from1, instruments, ONOFF, NOTES, noteText } from './roland-td-early-model.js';

export const SOUND = 17;
/** The 16 sounds of a pad bank in the order of their addresses, the head and rim of an external pad in one section. */
export const PLACES = [...upTo(8).map((i) => ({ label: `Pad ${i + 1}`, section: `p${i}` })), ...['head', 'rim'].flatMap((t) => upTo(4).map((i) => ({ label: `Ext ${i + 1} ${t}`, section: `x${i}` })))];
const plus = (v) => (v > 0 ? `+${v}` : String(v)), LEVEL = { min: 0, max: 15 };
export const PAN = [...upTo(7).map((i) => `L${7 - i}`), 'Ctr', ...upTo(7).map((i) => `r${i + 1}`), 'rnd'].map((t, i) => [i, t]);
export const CURVES = options('Lnr linear|EP1 exponential 1|EP2 exponential 2|EP3 exponential 3|EP4 exponential 4|SP1 spline 1|SP2 spline 2|SF1 soft 1|SF2 soft 2|SF3 soft 3|SF4 soft 4|Hd1 hard 1|Hd2 hard 2|Hd3 hard 3|Hd4 hard 4|CSt constant');
export const EFFECTS = options('1 Room, bright|2 Room, standard|3 Room, dark|4 Hall, bright|5 Hall, standard|6 Hall, dark|7 Plate, bright|8 Plate, standard|9 Chorus + reverb|10 Tremolo reverb|11 Chorus|12 Chorus + room|13 Chorus + hall|14 Chorus + plate|15 Flanger|16 Flanger reverb|17 Flanger + reverb|18 Pitched delay + reverb (pitch)|19 Pitched delay + reverb (rate)|20 Stereo delay|21 Stereo delay, feedback|22 Panning delay|23 Panning delay, feedback|24 Chorus + delay|25 Chorus + delay, feedback');
/** What FX TIME sets, by effect type (page 79 of the SPD-20's manual). */
const TIME = [...Array(10).fill('Reverb time'), 'Chorus rate', ...Array(3).fill('Reverb time'), 'Flanger rate', 'Reverb time', 'Flanger rate', 'Delay pitch', 'Delay rate', ...Array(6).fill('Delay time')];
const MSEC = [0, 5, 10, 20, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, 195, 210, 225, 240, 255, 270, 285, 300, 315, 330, 345, 360, 375, 390, 405, 420, 435, 450];
const OFF8 = 'OFF: nothing is sent';
/** A number of 0-127 and OFF, which the unit keeps in a byte of its own after the number. */
const withOff = (at, list, help) => ({ size: 2, options: [[128, 'oFF'], ...list], get: (d) => (d[at + 1] ? 128 : d[at]), set: (d, v) => { if (v === 128) d[at + 1] = 1; else { d[at] = v; d[at + 1] = 0; } }, help });
/** The settings of an external trigger input that both units share. */
export const threshold = { options: upTo(16).map((v) => [v, String(v)]), help: 'Softer hits are ignored' };

export function spdModel(S) {
  const INSTS = S.lists.flatMap(([c, , names]) => names.split('|').map((n, i) => (c === 'PH' ? `PH${i + 1} ${n}` : `${c}${String(i + 1).padStart(2, '0')} ${n}`)));
  let at = 0; const GROUPS = S.lists.map(([, label, names]) => { const g = [label, at]; at += names.split('|').length; return g; });
  if (S.mute) { GROUPS.push(['Mute', at]); INSTS.push('Mut Phrase loop mute'); }
  const OFF = INSTS.length, I = instruments(INSTS, GROUPS, OFF), low = (1 << S.split) - 1;
  const instAt = (d, o) => (d[o] << S.split) | d[o + 1], putInst = (d, o, n) => { d[o] = n >> S.split; d[o + 1] = n & low; };
  const common = S.pedalCc ? 9 : 8, SOUNDS = ['A', 'B'].flatMap((bank, b) => PLACES.map((p, i) => ({ bank, section: p.section, label: `${p.label}, ${bank}`, at: common + (b * 16 + i) * SOUND })));
  const code = (c) => (c === 'oFF' ? OFF : INSTS.findIndex((n) => n.startsWith(`${c} `)));
  const plain = (p) => (p.key.endsWith('.0') ? { ...p, format: (n) => (n === OFF ? 'oFF' : I.name(n)), dynamic: (d) => ({ options: p.dynamic(d).options.map(([n]) => [n, n === OFF ? 'oFF' : I.name(n)]) }) } : p);
  const delay = (t) => t === 10 || t >= 19;

  const sound = (s, i) => {
    const o = s.at, g = s.label, m = `${s.label}: MIDI`, k = (n) => `s${i}.${n}`;
    return [
      ...I.voice(`s${i}`, o, g, s.section, { size: 2, get: (d) => instAt(d, o), set: (d, n) => putInst(d, o, n) }).map(plain),
      one(k(2), 'Level', o + 2, g, s.section, LEVEL), one(k(3), 'Pitch', o + 3, g, s.section, { ...centre(0, 48, 24), help: 'In semitones. Some instruments do not go all the way up' }),
      one(k(4), 'Decay', o + 4, g, s.section, { min: -31, max: 31, format: plus, parse: Number, get: (d) => (d[o + 4] > 63 ? d[o + 4] - 128 : d[o + 4]), set: (d, v) => { d[o + 4] = v & 127; } }),
      one(k(5), 'Pan', o + 5, g, s.section, { options: PAN, help: 'rnd: another place at each hit' }), one(k(6), 'Velocity curve', o + 6, g, s.section, { options: CURVES }), one(k(7), 'Effect send', o + 7, g, s.section, LEVEL),
      one(k(8), 'Channel', o + 8, m, s.section, { options: S.channels, help: S.channelHelp }), one(k(9), 'Note', o + 9, m, s.section, withOff(o + 9, NOTES, 'The note the pad sends, and the note that plays it')),
      one(k(11), 'Gate time', o + 11, m, s.section, { options: [...upTo(40).map((v) => [v + 1, `${((v + 1) / 10).toFixed(1)} s`]), ...(S.alternate ? [[41, 'ALt']] : [])], help: `How long a note is held${S.alternate ? '. ALt: one hit starts it, the next one ends it' : ''}` }),
      one(k(12), 'MIDI pan', o + 12, m, s.section, { options: [...PAN, [16, 'oFF']], help: OFF8 }), one(k(13), 'Velocity curve', o + 13, m, s.section, { options: CURVES }), one(k(14), 'Velocity sensitivity', o + 14, m, s.section, from1(15)),
      one(k(15), 'Program change', o + 15, m, s.section, withOff(o + 15, upTo(128).map((v) => [v, String(v + 1)]), 'Sent when the patch is chosen')),
    ];
  };
  const PATCH_PARAMS = [
    one('c0', 'Pad bank', 0, 'Patch', 'patch', { options: options('A|B'), help: 'The bank the pads play while Layer is OFF' }), one('c1', 'Layer', 1, 'Patch', 'patch', { options: ONOFF, help: 'ON: a pad plays both banks at once. Notes from outside then play bank A only' }),
    one('c2', 'Effect', 2, 'Effect', 'patch', { options: ONOFF }), one('c3', 'Effect type', 3, 'Effect', 'patch', { options: EFFECTS, relayout: true }),
    one('c4', 'Time', 4, 'Effect', 'patch', { min: 0, max: 31, format: (v) => String(v + 1), parse: (t) => Math.round(Number(t)) - 1, dynamic: (d) => ({ label: TIME[d[3]] ?? 'Time', ...(d[3] >= 19 ? { format: (v) => `${v + 1} (${MSEC[v + 1]} ms)`, parse: (t) => Math.round(parseFloat(t)) - 1 } : {}) }) }),
    one('c5', 'Effect level', 5, 'Effect', 'patch', LEVEL),
    one('c6', 'Pedal controls', 6, 'Hi-hat pedal', 'patch', { options: options('HH hi-hat|EFS effect send|U07 pitch up 7|U12 pitch up 12|U24 pitch up 24|d05 pitch down 5|d12 pitch down 12|d24 pitch down 24') }),
    one('c7', 'Pedal hi-hat level', 7, 'Hi-hat pedal', 'patch', { ...LEVEL, help: 'For the instruments made for pedal control' }), ...(S.pedalCc ? [S.pedalCc] : []),
    ...SOUNDS.flatMap(sound),
  ];
  const keys = new Map(PATCH_PARAMS.map((p) => [p.key, p]));

  const M = tdModel({
    name: S.name, model: S.model,
    objects: {
      patch: { count: S.patches, word: 'patch', runs: SOUNDS.flatMap((s) => [[s.at, 2], [s.at + 9, 2], [s.at + 15, 2]]), blocks: (n) => [[[0, n, 0], common], ...upTo(32).map((t) => [[0, n, t + 1], SOUND])] },
      system: { count: 1, word: 'system', blocks: () => [[[1, 0, 0], S.systemFirst.length]] },
      chain: { count: 1, word: 'patch chains', blocks: () => [[[2, 0, 0], S.chain]] },
    },
  });

  // -------------------------------------------------------------- first values: our own, not the unit's
  const NOTE_CODES = S.notes.split(' '), forNote = (note) => code(NOTE_CODES[note - 35] ?? NOTE_CODES[41]);
  /** Bank A plays the common drum notes, bank B percussion, so that the 32 sounds of a patch answer to 32 notes. */
  const FIRST_NOTES = [49, 51, 48, 45, 38, 42, 36, 46, 41, 43, 39, 37, 57, 59, 40, 44, 54, 56, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 75, 76, 81];
  function firstPatch() {
    const d = new Uint8Array(M.objects.patch.size); d.set([0, 0, 1, 4, 11, 8, 0, 10], 0); if (S.pedalCc) d[8] = 2;
    SOUNDS.forEach((s, i) => { putInst(d, s.at, forNote(FIRST_NOTES[i])); d.set([12, 24, 0, 7, 0, 5, 9, FIRST_NOTES[i], 0, 1, 7, 0, 7, 0, 1], s.at + 2); });
    return d;
  }
  return {
    M, I, SOUNDS, INSTS, GROUPS, OFF, instAt, putInst, code, forNote, FIRST_NOTES, firstPatch, PATCH_PARAMS, SYSTEM_PARAMS: S.system, names: INSTS.map((n) => n.replace(/^\S+ /, '')),
    soundParam: (s, col) => keys.get(`s${s}.${col}`) ?? null, firstSystem: () => Uint8Array.from(S.systemFirst), isReverb: (t) => !delay(t) && t !== 14, name: S.name, patches: S.patches,
  };
}
export { upTo, one, options, from1, ONOFF, noteText };
