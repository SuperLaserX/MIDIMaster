// Roland VR-09 (61 keys) and VR-730 (73 keys), "V-Combo" (2013 / 2016): what plays now (organ with drawbars, percussion, vibrato and rotary speaker, the piano
// and synth tones of the two hands, pedal bass, drums, effects, reverb), the settings that MIDI reaches, and the synth tones with their three partials.
// Both units run the same OS 1.12; everything here was checked against it in an emulator. docs/devices/roland-vr09.md
//
// What the OS showed and this file relies on:
//   - the keyboard part has the model ID 62 and three address bytes; every byte is sent alone (only the first byte of a longer message counts), but for
//     the reverb type with its level and a tone with its two bank bytes;
//   - the synth tones have the model ID 00 00 71 and four address bytes; they answer only while their part is on and plays such a tone;
//   - the drum kit and its volume read back from the synth address only; the unit rounds the reverb level to 13 steps; it reports the D-Beam as OFF,
//     PITCH or "another" only;
//   - after a request for a synth tone it repeats that answer behind every answer of the keyboard part: only answers with the asked address count;
//   - in MIDI IN MODE 1 it takes no data for the keyboard part, but still answers;
//   - no message stores one of the 100 registrations or selects one: the panel does.

import { readText } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { snBlocks, withNow, adsr } from './roland-sn-blocks.js';
import { snSynthTranslator } from './roland-sn-translate.js';
import { vr09Translator } from './roland-vr09-translate.js';
import * as FW from './roland-vr09-fw.js';

export const KEYS = [0x62], SYNTH = [0x00, 0x00, 0x71];
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const split = (s) => s.split('|');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const listed = (s, from = 0) => ({ options: split(s).map((x, i) => [from + i, x]) });
const OFF_ON = listed('OFF|ON'), HIDDEN = 'Not in the manual.';
const at3 = (a, b, c) => a * 16384 + b * 128 + c;

// ------------------------------------------------------------------ texts of the unit
const MFX = split('TWIN ROTARY|SMALL PHASER 1|SMALL PHASER 2|PHASER|STEP PHASER|TEMPO STEP PHASER|CHORUS|HEXA-CHORUS|FLANGER|MODULATION D|TREMOLO 1|TREMOLO 2|T.WAH 1|T.WAH 2|RING MODULATOR|BIT CRASH|DISTORTION|SLICER|TEMPO SLICER|PITCH SHIFTER');
const DELAYS = split('DELAY|TAPE ECHO|REVERSE DELAY|3TAP PAN DELAY|TEMPO DELAY|TEMPO REVERSE DLY');
/** [type + 16 x variation, name, in the manual] */
const REVERBS = [[2, 'ROOM', 1], [3, 'HALL', 1], [19, 'CATHEDRAL', 1], [20, 'STAGE', 1], [5, 'PLATE', 1], [7, 'SPRING', 1], [0, 'ROOM 1'], [1, 'ROOM 2'], [4, 'HALL 2'], [16, 'SMALL CHURCH'], [6, 'DELAY']];
const LEVELS = [0, 8, 16, 25, 33, 42, 50, 59, 67, 76, 84, 93, 101];
const FEET = split("16'|5-1/3'|8'|4'|2-2/3'|2'|1-3/5'|1-1/3'|1'");
const TRANSPOSE = split('Ab|A|Bb|B|C|C#|D|Eb|E|F|F#|G');
const FOOT = split('ROTARY FAST/SLOW|GLIDE|LEADING BASS|RHYTHM START/STOP|SONG START/STOP|INTRO/ENDING|VARIATION UP|VARIATION DOWN|VARIATION ALT.|DAMPER OF UPPER|DAMPER OF LOWER|BREAK|N. CONTROL1|N. CONTROL2|OFF|FILL IN');
const PEDAL = split('REGISTRATION SHIFT|LOOPER|ROTARY FAST/SLOW|RHYTHM START/STOP|SONG START/STOP');
const BEAM = [[0, 'OFF'], [1, 'PITCH'], [7, 'ROTARY FAST/SLOW'], [9, 'MODULATION'], [12, 'N.CONTROL 1'], [13, 'N.CONTROL 2'], [14, 'CRASH CYMBAL'], [18, 'BIG GONG'], [19, 'WIND CHIME DOWN'],
  ...split('VIBRASLAP|WIND WHISTLE|BIG SHOT|SMASH GLASS|WHEEL BRAKE|SCRATCH 1|SPRING SHOCK|SCRATCH 2|REVERSE CYM|TR KICK|TR CYMBAL|EXPLOSION|SCI-FI BEAM|LASER SHOT').map((s, i) => [21 + i, s])];
const WALLS = 'DRAPERY|CARPET|ACOUSTIC TILE|WOOD|BRICK|PLASTER|CONCRETE BLOCK|MARBLE';

/** The keyboard parts: [middle address byte, key, card, first tone, page, plays with] */
const PARTS = [
  [0x01, 'up', 'Upper piano', 56, 6, 'upper', 'The PIANO tone of the right hand. With another upper part it makes DUAL.'], [0x31, 'up2', 'Upper piano 2', 56, 6, 'upper', 'The second PIANO tone, for DUAL with two piano tones.'],
  [0x03, 'us', 'Upper synth', 89, 1, 'upper', 'The SYNTH tone of the right hand.'], [0x02, 'us2', 'Upper synth 2', 89, 1, 'upper', 'The second SYNTH tone, for DUAL with two synth tones.'],
  [0x11, 'lp', 'Lower piano', 59, 2, 'lower', 'The PIANO tone of the left hand. A lower part that is on splits the keyboard.'], [0x13, 'ls', 'Lower synth', 123, 3, 'lower', 'The SYNTH tone of the left hand.'],
  [0x12, 'ls2', 'Lower synth 2', 123, 3, 'lower', 'A second SYNTH tone of the left hand. Not in the manual.'], [0x22, 'pb', 'Pedal bass', 114, 0, 'other', 'The bass tone of a pedal keyboard. Not in the manual.'],
];
/** The synth tone behind each part: the address of its common block. */
const SLOTS = [['us', 0x19, 0x41], ['us2', 0x19, 0x21], ['up', 0x19, 0x01], ['up2', 0x1b, 0x01], ['ls', 0x1a, 0x21], ['ls2', 0x1a, 0x01], ['lp', 0x19, 0x61]]
  .map(([key, a, b]) => ({ key, at: addrToInt([a, b, 0, 0]), part: PARTS.find((p) => p[1] === key) }));

// ------------------------------------------------------------------ tones
const GROUPS = FW.GROUPS.map(([label, list]) => ({ label, tones: split(list).map((s) => { const [, v, edit, own, name] = /^(\d+)(\*?)(\+?) (.*)$/.exec(s); return { v: Number(v), edit: !!edit, big: !!own, name }; }) }));
for (const g of GROUPS) g.tones.forEach((t, i) => { t.group = g; t.label = `${i + 1} ${t.name}${t.edit ? ' *' : ''}`; });
const TONE_AT = new Map(GROUPS.flatMap((g) => g.tones.map((t) => [t.v, t])));
const KITS = FW.KITS.map(([s, pc, msb]) => [msb * 128 + pc, s]);
const otherTone = (v) => `Bank ${v >> 7}, program ${(v & 127) + 1}`;

const DEVICES = {
  vr09: { id: 'roland-vr09', N: 'VR-09', family: 0x01, big: false },
  vr730: { id: 'roland-vr730', N: 'VR-730', family: 0x02, big: true },
};

/** The bytes of the keyboard part that an object edits: one byte of data each. key: a letter per block, at: its address. */
function table() {
  const params = [], fields = [];
  const make = (k, q, addresses, wire) => {
    q.messages = (d, dev) => wire(d).map(([a, x]) => dt1(KEYS, dev, intToAddr(a, 3), Array.from(x)));
    q.send = (_v, ctx, d) => q.messages(d, ctx.deviceId);
    q.addresses = addresses;
    return q;
  };
  return {
    params, fields,
    /** bytes: one address, or several that belong together (sent in one message unless wire says otherwise). */
    add(k, bytes, group, label, more = {}) {
      const list = [].concat(bytes), offset = fields.length, { blind, wire, seen, ...rest } = more; // seen(now, read): the value to keep after a read
      for (const b of list) fields.push({ address: k.at + b, blind: !!blind, seen });
      const q = { min: 0, max: 127, default: 0, ...rest, group, label, section: k.section, key: `${k.key}_${list[0].toString(16)}`, offset };
      if (!q.get && list.length > 1) { q.get = (d) => d[offset]; q.set = (d, v) => { list.forEach((_b, i) => { d[offset + i] = v; }); }; }
      params.push(make(k, q, list.map((b) => k.at + b), wire ? (d) => wire(d, offset) : (d) => [[k.at + list[0], d.slice(offset, offset + list.length)]]));
      return q;
    },
    /** Another control for the bytes of a parameter: a tone's group, the level of the reverb. */
    share(k, of, before, group, label, more) {
      const q = { min: 0, max: 127, default: 0, ...more, group, label, section: k.section, key: `${of.key}_${label.toLowerCase().replace(/\W+/g, '')}`, offset: of.offset, shared: true, addresses: [], messages: of.messages, send: of.send };
      params.splice(params.indexOf(of) + (before ? 0 : 1), 0, q);
      return q;
    },
    done() {
      const first = new Uint8Array(fields.length);
      for (const p of params) if (!p.shared) { if (p.set) p.set(first, p.default); else first[p.offset] = p.default; }
      for (const p of params) if (p.shared && p.first) p.set(first, p.default);
      return { size: fields.length, params, fields, first, where: new Map(fields.map((f, i) => [f.address, i])) };
    },
  };
}
const bar = (label) => ({ max: 8, control: 'drawbar', help: `Harmonic bar ${label}: 0 is pushed in, 8 is pulled out.` });
const BLIND = 'The unit does not report it.', AROUND = { default: 64, format: (v) => signed(v - 64) };
const TOUCH = [[1, 'OFF'], ...range(10, (i) => [i + 2, String(i + 1)])];
const PART = { options: [[0, 'ON'], [1, 'OFF']], max: 1 };

function soundTable(groups, known) {
  const t = table(), O = range(3, (i) => ({ key: `o${i}`, at: at3(2, i, 0), section: 'organ' })), C = { key: 'c', at: 0, section: 'organ' }, E = { key: 'f', at: 0, section: 'effects' };
  // organ
  t.add(O[0], 0, 'Organ', 'Organ', { ...PART, help: 'For all three organ parts.' });
  t.add(C, 0x42, 'Organ', 'Type', { ...listed('JAZZ|ROCK|TRANSISTOR'), max: 2 }); t.add(C, 0x3c, 'Organ', 'Level', { default: 100 });
  t.add(O[0], 0x0e, 'Organ', 'Reverb', { default: 101, help: `For all organ parts. The unit shows it from 0 to 10. ${HIDDEN}` });
  for (const [a, l] of [[0x41, 'Low'], [0x40, 'High']]) t.add(C, a, 'Organ', l, { min: 52, max: 76, ...AROUND, blind: true, help: BLIND });
  t.add(C, 0x57, 'Organ', 'Wheel brake', { ...OFF_ON, max: 1, blind: true, help: `ON: the tone wheels run down. ${BLIND}` });
  const BARS = [[8, 8, 8, 8], [0, 0, 8, 6], [8]];
  O.forEach((k, m) => FEET.forEach((f, i) => t.add(k, 3 + i, 'Drawbars', `${['Upper', 'Lower', 'Pedal'][m]} ${f}`, { ...bar(f), default: BARS[m][i] ?? 0 })));
  t.add(O[0], 0x0d, 'Percussion', 'Percussion', { options: [[0, 'OFF'], [1, '2ND, SHORT'], [2, '3RD, SHORT'], [65, '2ND, LONG'], [66, '3RD, LONG']], max: 66, help: 'For the upper part.' });
  t.add(C, 0x4e, 'Percussion', 'Level', { max: 18, default: 3, options: [...range(16, (i) => [i, `SOFT ${i}`]), [18, 'NORMAL']] });
  t.add(C, 0x38, 'Vibrato and chorus', 'Type', { ...listed('V-1|V-2|V-3|C-1|C-2|C-3'), max: 5, default: 5 });
  t.add(O[0], 0x37, 'Vibrato and chorus', 'Vibrato and chorus', { ...OFF_ON, max: 1, help: 'One switch for all three organ parts.' });
  t.add(C, 0x4a, 'Tone wheels', 'Leakage', { default: 5, help: 'The unit shows it from 0 to 31.' }); t.add(C, 0x4b, 'Tone wheels', 'On click', { max: 31, default: 8 }); t.add(C, 0x4c, 'Tone wheels', 'Off click', { max: 31, default: 4 });
  t.add(C, 0x02, 'Rotary', 'Rotary', { ...OFF_ON, max: 1, default: 1 }); t.add(C, 0x03, 'Rotary', 'Speed', { ...listed('SLOW|FAST'), max: 1 });
  t.add(C, 0x43, 'Rotary', 'Type', { ...listed('TYPE 1|TYPE 2|TYPE 3'), max: 2, default: 2, help: 'The manual names types 1 and 2 only.' });
  for (const [name, at, rise, v] of [['woofer', 0x44, 0x63, [12, 62, 4, 36, 36]], ['tweeter', 0x47, 0x65, [23, 99, 12, 92, 80]]]) {
    const g = `Rotary ${name}`;
    t.add(C, at, g, 'Slow speed', { default: v[0] }); t.add(C, at + 1, g, 'Fast speed', { default: v[1] }); t.add(C, at + 2, g, 'Acceleration', { max: 15, default: v[2], format: (x) => String(x + 1) });
    t.add(C, rise, g, 'Rise time', { default: v[3], help: `From slow to fast. ${HIDDEN}` }); t.add(C, rise + 1, g, 'Fall time', { default: v[4], help: `From fast to slow. ${HIDDEN}` });
  }
  // parts
  const tonePick = (k, group, first) => {
    const now = (d) => d[p.offset + 1] * 128 + d[p.offset], groupOf = (d) => { const g = known(now(d))?.group.label, i = groups.findIndex((x) => x.label === g); return i < 0 ? groups.length : i; };
    const put = (d, v) => { d[p.offset] = v & 127; d[p.offset + 1] = v >> 7; d[p.offset + 2] = 0; }, names = groups.map((g, i) => [i, g.label]);
    const p = t.add(k, [1, 2, 3], group, 'Tone', {
      max: 16383, default: first, program: true, control: 'list', help: '* The page Synth tone edits it.', get: now, set: put, options: groups.flatMap((g) => g.tones.map((x) => [x.v, x.label])),
      dynamic: (d) => ({ options: withNow((groups[groupOf(d)]?.tones ?? []).map((x) => [x.v, x.label]), now(d), otherTone) }),
    });
    t.share(k, p, true, group, 'Tone group', {
      max: groups.length, default: groups.findIndex((g) => g.label === known(first).group.label), options: names, relayout: true, get: groupOf,
      set: (d, v) => { if (v < groups.length && v !== groupOf(d)) put(d, groups[v].tones[0].v); }, dynamic: (d) => (groupOf(d) === groups.length ? { options: [...names, [groups.length, 'Another tone']] } : {}),
    });
    return p;
  };
  const tones = {};
  for (const [mid, key, group, pc, msb, section, help] of PARTS) {
    const k = { key, at: at3(1, mid, 0), section };
    t.add(k, 0, group, 'Part', { ...PART, default: 1, help });
    tones[key] = tonePick(k, group, msb * 128 + pc);
    t.add(k, 4, group, 'Volume', { default: 100 }); t.add(k, 5, group, 'Reverb', { default: 101, help: `The unit shows it from 0 to 10. ${HIDDEN}` });
    t.add(k, 6, group, 'Effects', { ...OFF_ON, max: 1, help: `The send of the tone to the effects. ${HIDDEN}` });
    t.add(k, 7, group, 'Octave', { min: 28, max: 100, default: key === 'pb' ? 52 : 64, options: range(7, (i) => [28 + 12 * i, signed(i - 3)]) });
    t.add(k, 0x3a, group, 'Cutoff', { ...AROUND, blind: true, help: `On top of the tone. ${BLIND}` });
    for (const [a, l] of [[0x59, 'Resonance'], [0x5a, 'Attack'], [0x5b, 'Decay'], [0x5c, 'Release']]) t.add(k, a, group, l, { ...AROUND, help: 'On top of the tone.' });
    t.add(k, 0x63, group, 'Portamento', { ...listed('OFF|ON|DEFAULT'), max: 2, default: 2, blind: true, help: `DEFAULT: as the tone has it. ${BLIND}` });
    t.add(k, 0x64, group, 'Portamento time', { default: 32, blind: true, help: BLIND });
  }
  const D = { key: 'dr', at: at3(1, 0x41, 0), section: 'other' };
  t.add(D, 0, 'Drums', 'Part', { ...PART, blind: true, help: `The rhythm also plays with this kit. ${BLIND}` });
  const kit = t.add(D, [1, 2, 3], 'Drums', 'Kit', {
    blind: true, max: 16383, default: KITS[0][0], program: true, options: KITS, get: (d) => d[kit.offset + 1] * 128 + d[kit.offset], set: (d, v) => { d[kit.offset] = v & 127; d[kit.offset + 1] = v >> 7; d[kit.offset + 2] = 0; },
    dynamic: (d) => ({ options: withNow(KITS, kit.get(d), otherTone) }),
  });
  const volume = t.add(D, 4, 'Drums', 'Volume', { default: 100, blind: true }); t.add(D, 5, 'Drums', 'Reverb', { default: 41, help: `The unit shows it from 0 to 10. ${HIDDEN}` });
  // effects
  t.add(E, 0x3f, 'Effects', 'Overdrive'); t.add(E, 0x67, 'Effects', 'Overdrive mix', { help: `The clean sound with the overdrive. The unit shows it from 0 to 12. ${HIDDEN}` }); t.add(E, 0x61, 'Effects', 'Tone', AROUND); t.add(E, 0x62, 'Effects', 'Compressor');
  t.add(E, 0x5d, 'Multi-effect', 'Type', { options: MFX.map((s, i) => [i, s]), max: 19, default: 6 }); t.add(E, 0x5e, 'Multi-effect', 'Level', { help: '0 is off.' });
  t.add(E, 0x5f, 'Delay', 'Type', { options: DELAYS.map((s, i) => [i, s]), max: 5 }); t.add(E, 0x60, 'Delay', 'Level', { help: '0 is off.' });
  // type, level, variation: the level goes with the type, the variation first
  const type = t.add(E, [0, 1, 0x2a], 'Reverb', 'Type', {
    max: 20, default: 3, options: REVERBS.map(([v, s]) => [v, s]), help: 'The manual names the first six.', wire: (d, o) => [[0x2a, [d[o + 2]]], [0, [d[o], d[o + 1]]]],
    get: (d) => { const v = d[type.offset] + 16 * d[type.offset + 2]; return REVERBS.some(([x]) => x === v) ? v : v & 15; }, set: (d, v) => { d[type.offset] = v & 15; d[type.offset + 2] = v >> 4; },
  });
  t.share(E, type, false, 'Reverb', 'Level', { max: 101, default: 33, first: true, options: LEVELS.map((v, i) => [v, i ? String(i) : 'OFF']), help: 'The unit has these 13 steps.', get: (d) => LEVELS.findLast((v) => v <= d[type.offset + 1]), set: (d, v) => { d[type.offset + 1] = v; } });
  t.add(E, 0x29, 'Reverb', 'Walls', { ...listed(WALLS), max: 7, default: 3, help: 'What the walls of the room are made of.' });
  return Object.assign(t.done(), { tones, kit, volume });
}

function settingsTable() {
  const t = table(), S = { key: 's', at: 0, section: 'settings' }, pick = (a, group, label, list, more = {}) => t.add(S, a, group, label, { options: list.map((x, i) => (Array.isArray(x) ? x : [i, x])), max: Array.isArray(list[0]) ? list.at(-1)[0] : list.length - 1, ...more });
  pick(0x2b, 'Keyboard', 'Transpose', TRANSPOSE, { default: 4 });
  pick([0x2e, 0x2f], 'Keyboard', 'Initial touch', TOUCH, { min: 1, default: 11, wire: (d, o) => [[0x2e, [d[o]]], [0x2f, [d[o + 1]]]] });
  pick(0x54, 'Keyboard', 'Pitch bend range', range(13, String), { default: 2, help: `In semitones. ${HIDDEN}` });
  pick(0x51, 'Pedals', 'Damper plays on', split('UPPER|LOWER|ALL'), { default: 2 }); pick(0x69, 'Pedals', 'Damper pedal', ['DAMPER', ...PEDAL], { help: HIDDEN });
  pick(0x3d, 'Pedals', 'Expression curve', split('1|2|3|4'), { default: 1 }); pick(0x6a, 'Pedals', 'Expression pedal', ['EXPRESSION', ...PEDAL], { help: HIDDEN });
  pick(0x4f, 'Pedals', 'Left foot switch', FOOT, { help: 'The manual names 8 of these 16.' }); pick(0x50, 'Pedals', 'Right foot switch', FOOT, { help: 'The manual names 8 of these 16.' });
  pick(0x3e, 'D-Beam and N.Control', 'D-Beam', BEAM, { seen: (now, v) => (v === 7 && now > 7 ? now : v), help: 'The unit reports only OFF, PITCH or another one.' }); pick(0x36, 'D-Beam and N.Control', 'N.Control', split('OFF|1|2|1 and 2'), { blind: true, help: BLIND });
  pick(0x4d, 'D-Beam and N.Control', 'N.Control plays on', split('ALL|UPPER|LOWER'), { blind: true, help: `${BLIND} ${HIDDEN}` });
  t.add(S, 0x25, 'Rhythm and song', 'Rhythm level', { default: 100 }); t.add(S, 0x23, 'Rhythm and song', 'Song level', { default: 100 });
  return t.done();
}

// ------------------------------------------------------------------ cards of the synth tone
const strip = (re) => (name) => name.replace(re, '');
const first = (rules) => (name) => { for (const [re, card, label] of rules) if (re.test(name)) return [card, label?.(name) ?? name]; return undefined; };
const SN = snBlocks({ sysex: SYNTH, fw: { ...FW, FX: {} }, cards: {
  common: first([[/^Partial\d|^RING/, 'Partials'], [/^(Porta|Mono|Legato|Unison|Octave|Analog|Wave Shape)/, 'Voice'], [/^Tone Category/, 'Tone', () => 'Category'], [/./, 'Tone', strip(/^Tone (?=Level)/)]]),
  tone: first([
    [/^Modulation LFO/, 'Modulation LFO', strip(/^Modulation LFO /)], [/^LFO/, 'LFO', strip(/^LFO /)], [/^OSC|^Wave|^Super Saw/, 'Oscillator', strip(/^OSC /)],
    [/^FILTER|^HPF|^Cutoff/, 'Filter', strip(/^FILTER /)], [/^AMP|^Level After/, 'Amplifier', strip(/^AMP /)],
  ]),
} });
// The OS has no text for the category of a synth tone; the tones of the unit carry these numbers, the ones of the related units (JP8 Brass 35, Vox Pad 1 32 ...).
const CATEGORIES = 'No assign|Ac.Piano|Pop Piano|E.Grand Piano|E.Piano1|E.Piano2|E.Organ|Pipe Organ|Reed Organ|Harpsichord|Clav|Celesta|Accordion|Harmonica|Bell|Mallet|Ac.Guitar|E.Guitar|Dist.Guitar|Ac.Bass|E.Bass|Synth Bass|Plucked/Stroke|Solo Strings|Ensemble Strings|Orchestral|Solo Brass|Ensemble Brass|Wind|Flute|Sax|Recorder|Vox/Choir|Scat|Synth Lead|Synth Brass|Synth Pad/Strings|Synth Bellpad|Synth PolyKey|Synth FX|Synth Seq/Pop|Phrase|Pulsating|Beat&Groove|Hit|Sound FX|Drums|Percussion'.split('|').map((s, i) => [i, s]);
const TONE_BASE = SLOTS[0].at, DRUM_READ = addrToInt([0x18, 0x00, 0x29, 0x06]);

export function vr09(which) {
  const { id: DEV, N, family, big } = DEVICES[which];
  const groups = GROUPS.map((g) => ({ ...g, tones: big ? g.tones : g.tones.filter((t) => !t.big) })), known = (v) => { const t = TONE_AT.get(v); return t && (big || !t.big) ? t : undefined; };
  const sound = soundTable(groups, known), settings = settingsTable();
  const target = { part: 0, chosen: false }; // the part whose synth tone the page edits; until one is chosen, the first that plays such a tone
  const slot = () => SLOTS[target.part];
  const toneBuilt = SN.build([{ fw: 'common', key: 'c', address: TONE_BASE, section: 'common' }, ...range(3, (n) => ({ fw: 'tone', key: `t${n}`, address: TONE_BASE + (n + 1) * 128, section: `t${n}` }))], (a) => a - TONE_BASE + slot().at);
  for (const p of toneBuilt.params) {
    const row = FW.BLOCKS[p.block][p.index];
    p.help = [p.plain === 'Wave Number' ? 'For the wave PCM. 0 is no wave.' : p.plain === 'Super Saw Detune' ? 'For the wave SUPER-SAW.' : '', row[10] ? HIDDEN : ''].filter(Boolean).join(' ') || undefined;
    if (p.plain === 'Wave Number') p.control = 'number';
    if (p.group === 'Tone' && p.label === 'Category') Object.assign(p, { options: CATEGORIES, format: undefined, dynamic: (d) => ({ options: withNow(CATEGORIES, p.read(d)) }), help: 'What kind of sound it is. The unit has no page that shows it.' });
  }
  const BUILT = { sound, settings, tone: toneBuilt };
  const toneFirst = () => { const d = SN.defaults(toneBuilt); byteName({ at: 0, length: 12 }).set(d, 'INIT TONE'); for (const k of ['c_19', 'c_1a']) d[toneBuilt.params.find((p) => p.key === k).offset] = 1; return d; };
  const defaults = (kind) => {
    if (kind === 'tone') return toneFirst();
    return BUILT[kind].first.slice(); // the organ plays, as after the start of the OS without registrations
  };
  /** Only the values that the OS has a text for. */
  function safe(kind, data) {
    const d = Uint8Array.from(data);
    if (kind === 'tone') { for (const p of toneBuilt.params) { const v = p.read(d); if (v < p.min || v > p.max) p.nibbles ? d.set(range(p.nibbles, () => 0), p.offset) : d[p.offset] = p.default + (p.bias ?? 0); } return d; }
    for (const p of BUILT[kind].params) {
      if (p.shared) continue;
      if (p.program) { d[p.offset + 2] = 0; continue; }
      const v = p.get ? p.get(d) : d[p.offset], ok = v >= p.min && v <= p.max && (!p.options || p.options.some(([x]) => x === v));
      if (p.set) p.set(d, ok ? v : p.default); else if (!ok) d[p.offset] = p.default;
    }
    return d;
  }

  // ---------------------------------------------------------------- messages
  /** The order of a whole send: the tones and which parts sound, then what belongs to them, then the rest. */
  const rank = (p) => (p.program ? 0 : p.label === 'Part' || p.label === 'Organ' ? 1 : 2);
  const ordered = Object.fromEntries(['sound', 'settings'].map((k) => [k, BUILT[k].params.filter((p) => !p.shared).map((p, i) => [rank(p), i, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2])]));
  const writeParts = (kind, data, dev, base) => { const d = safe(kind, data); return kind === 'tone' ? SN.writeParts(toneBuilt, d, dev, base) : ordered[kind].flatMap((p) => p.messages(d, dev)); };
  /** What a message of the keyboard part changes: [address, value] of each byte. */
  const keyBytes = (raw) => { const p = parseDt1(raw, KEYS, 3); return p?.ok ? Array.from(p.data, (v, i) => [addrToInt(p.addr) + i, v]) : []; };
  const toneBase = (a) => SLOTS.find((s) => a >= s.at && a < s.at + 512)?.at;
  const heard = (kind, i, now, v) => BUILT[kind].fields[i].seen?.(now, v) ?? v;
  /** The kit and the volume of the drums, from the synth address. */
  const drumsOf = (raw) => { const p = parseDt1(raw, SYNTH); return p?.ok && p.data.length === 4 && addrToInt(p.addr) === DRUM_READ ? p.data : null; };
  const putDrums = (d, x) => { sound.kit.set(d, (x[1] >> 6) * 128 + x[2]); d[sound.volume.offset] = x[3]; };
  const layDrums = (d, raw) => { const x = drumsOf(raw); if (x) putDrums(d, x); return !!x; };
  function lay(kind, d, raw, base) {
    if (kind === 'tone') return SN.lay(toneBuilt, d, raw, base);
    let hit = false;
    for (const [a, v] of keyBytes(raw)) { const i = BUILT[kind].where.get(a); if (i !== undefined && !BUILT[kind].fields[i].blind) { d[i] = heard(kind, i, d[i], v); hit = true; } }
    return (kind === 'sound' && layDrums(d, raw)) || hit;
  }
  /** A file that was sent holds what the unit does not report, too; an answer of the unit (a whole block) has nothing there. */
  const layFile = (kind, d, raw) => { const all = keyBytes(raw); if (all.length > 3 || !all.length) return lay(kind, d, raw); let hit = false; for (const [a, v] of all) { const i = BUILT[kind].where.get(a); if (i !== undefined) { d[i] = v; hit = true; } } return hit; };
  const fromSyx = (kind) => (msgs) => {
    const d = defaults(kind);
    let any = false, base;
    for (const m of msgs) {
      if (kind !== 'tone') { any = layFile(kind, d, m) || any; continue; }
      const p = parseDt1(m, SYNTH), b = p?.ok ? toneBase(addrToInt(p.addr)) : undefined;
      if (b !== undefined && (base === undefined || base === b) && SN.lay(toneBuilt, d, m, b)) { base = b; any = true; }
    }
    return any ? safe(kind, d) : null;
  };

  // ---------------------------------------------------------------- reading
  /** The blocks to ask for: [address, bytes]. */
  const BLOCKS_OF = { sound: [[0, 0x6b], ...[...PARTS.map((p) => p[0]), 0x41].map((m) => [at3(1, m, 0), 0x5d]), ...range(3, (i) => [at3(2, i, 0), 0x38])], settings: [[0, 0x6b]] };
  const readKeys = (api, [a, size]) => readBlock(api.g.client, KEYS, api.ctx.deviceId, intToAddr(a, 3), size);
  async function fetchKeys(api, kind) {
    const out = api.ctx?.loaded?.has(kind) && api.ctx.data?.[kind]?.length === BUILT[kind].size ? Uint8Array.from(api.ctx.data[kind]) : defaults(kind);
    for (const b of BLOCKS_OF[kind]) (await readKeys(api, b)).forEach((v, i) => { const at = BUILT[kind].where.get(b[0] + i); if (at !== undefined && !BUILT[kind].fields[at].blind) out[at] = heard(kind, at, out[at], v); });
    if (kind === 'sound') putDrums(out, await readBlock(api.g.client, SYNTH, api.ctx.deviceId, intToAddr(DRUM_READ), 4));
    return out;
  }
  const playing = {}; // the tone of each part, as last read or sent: {v, on}
  const editable = (now) => !!now?.on && !!TONE_AT.get(now.v)?.edit, partOn = Object.fromEntries(SLOTS.map((s) => [s.key, sound.params.find((p) => p.group === s.part[2] && p.label === 'Part')]));
  const readTone = async (api, s) => { const d = await readKeys(api, [at3(1, s.part[0], 0), 4]); return (playing[s.key] = { v: d[2] * 128 + d[1], on: !d[0] }); };
  const where = (s) => s.part[2].toLowerCase();
  async function fetchTone(api) {
    const order = [slot(), ...(target.chosen ? [] : SLOTS.filter((s) => s !== slot()))];
    let found = null;
    for (const s of order) if (editable(await readTone(api, s))) { found = s; break; }
    if (!found) throw new Error(target.chosen ? `The ${where(slot())} part ${playing[slot().key].on ? 'does not play a synth tone that can be edited' : 'is off'}. Load a tone from the list of tones: this also switches the part on.` : 'No part plays a synth tone that can be edited. Load one from the list of tones.');
    target.part = SLOTS.indexOf(found);
    const out = toneFirst();
    for (const part of toneBuilt.parts) out.set(await readBlock(api.g.client, SYNTH, api.ctx.deviceId, intToAddr(toneBuilt.rebase(part.address)), part.size, { timeout: 1500 }), part.offset);
    return out;
  }
  /** The part is first switched on with a synth tone when it does not play one: without it, the unit ignores the data. */
  const sendTone = (d, ctx) => {
    const s = slot(), now = ctx?.loaded?.has('sound') ? { v: sound.tones[s.key].get(ctx.data.sound), on: ctx.data.sound[partOn[s.key].offset] === 0 } : playing[s.key], out = writeParts('tone', d, ctx.deviceId);
    return editable(now) ? out : [...select(s, EDITABLE[0].tones[0].v, ctx), ...out];
  };
  const EDITABLE = groups.map((g) => ({ label: g.label, tones: g.tones.filter((t) => t.edit) })).filter((g) => g.tones.length);
  function select(s, v, ctx) {
    playing[s.key] = { v, on: true };
    if (ctx?.loaded?.has('sound')) { sound.tones[s.key].set(ctx.data.sound, v); ctx.data.sound[partOn[s.key].offset] = 0; }
    return [dt1(KEYS, ctx.deviceId, intToAddr(at3(1, s.part[0], 1), 3), [v & 127, v >> 7, 0]), dt1(KEYS, ctx.deviceId, intToAddr(at3(1, s.part[0], 0), 3), [0])];
  }
  const ask = {
    sound: (ctx) => [...BLOCKS_OF.sound.map(([a, n]) => rq1(KEYS, ctx.deviceId, intToAddr(a, 3), n)), rq1(SYNTH, ctx.deviceId, intToAddr(DRUM_READ), 4)], settings: (ctx) => BLOCKS_OF.settings.map(([a, n]) => rq1(KEYS, ctx.deviceId, intToAddr(a, 3), n)),
    tone: (s) => (ctx) => toneBuilt.parts.map((p) => rq1(SYNTH, ctx.deviceId, intToAddr(p.address - TONE_BASE + s.at), p.size)),
  };

  // ---------------------------------------------------------------- simulator (demo mode, tests)
  function simulate() {
    const mem = new Map();
    for (const [a, n] of BLOCKS_OF.sound) for (let i = 0; i < n; i++) mem.set(a + i, 0);
    for (const k of ['sound', 'settings']) { const d = defaults(k); BUILT[k].fields.forEach((f, i) => mem.set(f.address, f.blind ? 0 : d[i])); }
    mem.set(at3(1, 0x03, 0), 0);
    const kit = [0x7d, 0x40, 3, 100], drumAt = at3(1, 0x41, 0);
    const tones = SLOTS.map(() => toneFirst()), toneNow = (i) => { const a = at3(1, SLOTS[i].part[0], 0), t = TONE_AT.get(mem.get(a + 2) * 128 + mem.get(a + 1)); return { t, edit: t?.edit && !mem.get(a) }; };
    const load = (i) => { const { t } = toneNow(i); if (!t) return; const d = toneFirst(); byteName({ at: 0, length: 12 }).set(d, t.name); tones[i] = d; };
    SLOTS.forEach((_s, i) => load(i));
    return {
      mem, tones,
      handle(d) {
        if (d[0] !== 0xf0) return d[0] >= 0x80 ? [] : null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x62, 0, family, 6, 0, 1, 0, 0, 0xf7]];
        if (!isOurs(d)) return null;
        const k = parseDt1(d, KEYS, 3), s = parseDt1(d, SYNTH);
        if (k) {
          const a = addrToInt(k.addr), long = a === 0 ? 2 : (a >> 14) === 1 && (a & 127) === 1 ? 3 : 1;
          if (!k.ok || (k.data.length < long && long > 1)) return [];
          if (a === drumAt + 1) { kit[1] = k.data[1] << 6; kit[2] = k.data[0]; }
          if (a === drumAt + 4) kit[3] = k.data[0];
          if (a === 0) k.data[1] = LEVELS.findLast((v) => v <= k.data[1]);
          if (mem.has(a)) for (let i = 0; i < long; i++) if (!BLIND_AT.has(a + i)) mem.set(a + i, k.data[i]);
          const i = SLOTS.findIndex((x) => at3(1, x.part[0], 1) === a);
          if (i >= 0) load(i);
          return [];
        }
        if (s) { const b = s.ok && toneBase(addrToInt(s.addr)), i = SLOTS.findIndex((x) => x.at === b); if (i >= 0 && toneNow(i).edit) SN.lay(toneBuilt, tones[i], d, b); return []; }
        if (d[3] === 0x62 && d[4] === 0x11) { const a = addrToInt(Array.from(d.slice(5, 8))), n = addrToInt(Array.from(d.slice(8, 11))); return mem.has(a) ? [dt1(KEYS, d[2], intToAddr(a, 3), range(n, (i) => mem.get(a + i) ?? 0))] : []; }
        if (d[3] === 0 && d[6] === 0x11) {
          const a = addrToInt(Array.from(d.slice(7, 11))), n = addrToInt(Array.from(d.slice(11, 15))), b = toneBase(a), i = SLOTS.findIndex((x) => x.at === b);
          if (a === DRUM_READ) return [dt1(SYNTH, d[2], intToAddr(a), kit.slice(0, n))];
          if (i < 0 || !toneNow(i).edit) return [];
          const part = toneBuilt.parts.find((p) => p.address - TONE_BASE + b === (a & ~127));
          return part ? [dt1(SYNTH, d[2], intToAddr(a), Array.from(tones[i].slice(part.offset + (a & 127), part.offset + Math.min(part.size, (a & 127) + n))))] : [];
        }
        return [];
      },
    };
  }
  const BLIND_AT = new Set(['sound', 'settings'].flatMap((k) => BUILT[k].fields.filter((f) => f.blind).map((f) => f.address)));

  // ---------------------------------------------------------------- what a message is
  const isKeys = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0x62, isSynth = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && SYNTH.every((b, i) => raw[3 + i] === b) && (raw[6] === 0x11 || raw[6] === 0x12);
  const isOurs = (raw) => isKeys(raw) || isSynth(raw);
  const kindOf = (raw) => {
    const s = parseDt1(raw, SYNTH);
    if (s) return drumsOf(raw) ? 'sound' : s.ok && toneBase(addrToInt(s.addr)) !== undefined ? 'tone' : null;
    const [b] = keyBytes(raw);
    return !b ? null : sound.where.has(b[0]) ? 'sound' : settings.where.has(b[0]) ? 'settings' : null;
  };
  const LABEL = { sound: 'Sound', settings: 'Settings', tone: 'Synth tone' };
  function describe(raw) {
    const k = parseDt1(raw, KEYS, 3), s = k ? null : parseDt1(raw, SYNTH), p = k ?? s, kind = p && kindOf(raw);
    if (p) return `${N} DT1 ${hex(p.addr)} (${p.data.length} bytes)${kind ? `: ${LABEL[kind]}` : ''}${p.ok ? '' : ' checksum error'}`;
    if (isKeys(raw) && raw[4] === 0x11) return `${N} RQ1 ${hex(raw.slice(5, 8))} size ${addrToInt(Array.from(raw.slice(8, 11)))}`;
    return isSynth(raw) ? `${N} RQ1 ${hex(raw.slice(7, 11))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
  }
  /** Why a message of a file must not go to the unit, or null: only the bytes this editor knows, and only values with a meaning. */
  function skipOnSend(m) {
    const raw = Uint8Array.from(m);
    if (!isOurs(raw) || raw[isKeys(raw) ? 4 : 6] === 0x11) return null;
    const p = isKeys(raw) ? parseDt1(raw, KEYS, 3) : parseDt1(raw, SYNTH);
    if (!p?.ok) return 'a damaged message (its checksum is wrong)';
    return kindOf(raw) ? null : 'an address this editor does not know';
  }
  /** A file split into what it holds. A dump of the unit has whole blocks: the first holds the settings too. */
  function libraryItems(msgs) {
    const items = [];
    for (const m of msgs) {
      const kind = kindOf(m), p = kind === 'tone' ? parseDt1(m, SYNTH) : null, s = p && SLOTS.find((x) => x.at === toneBase(addrToInt(p.addr))), key = kind === 'tone' ? `tone ${s.key}` : kind ?? 'other';
      const add = (k, object, label) => { let it = items.find((x) => x.key === k); if (!it) items.push(it = { key: k, object, label, name: '', msgs: [] }); it.msgs.push(m); };
      add(key, kind, kind === 'tone' ? `Synth tone, ${where(s)}` : LABEL[kind] ?? 'Other messages');
      if (kind === 'sound' && keyBytes(m).some(([a]) => settings.where.has(a) && !sound.where.has(a))) add('settings', 'settings', LABEL.settings);
    }
    return items;
  }

  // ---------------------------------------------------------------- the editor
  const SYN = snSynthTranslator(toneBuilt, { dev: DEV, model: N, families: ['roland-vr09-synth'], what: 'synth tone', tag: 'vr09' });
  // (the bend range is a setting of the unit, not of a tone)
  const TR = { toCommon: (d) => { const c = SYN.toCommon(d); delete c.voice.bendUp; delete c.voice.bendDown; return c; }, fromCommon: SYN.fromCommon };
  const VR = vr09Translator({ built: sound, defaults: () => defaults('sound'), safe: (d) => safe('sound', d), PARTS, TONE_AT: { get: known }, groups, MFX, DELAYS, REVERBS });
  const syx = (kind) => ({
    init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw) ? d : null; },
    toSyx: (d, ctx) => writeParts(kind, d, ctx.deviceId, kind === 'tone' ? TONE_BASE : undefined).flat(), fromSyx: fromSyx(kind), fetch: (api) => (kind === 'tone' ? fetchTone(api) : fetchKeys(api, kind)),
  });
  const KEEP = `To keep it, store a registration on the ${N}.`;
  const lines = [['Upper', 'o0'], ['Lower', 'o1'], ['Pedal', 'o2']].map(([label, k]) => ({ label, keys: range(9, (i) => `${k}_${(3 + i).toString(16)}`) }));
  const flat = Object.fromEntries(PARTS.map((p) => [p[2], { envelope: false }]));
  const ENV = adsr('Env Attack Time', 'Env Decay Time', 'Env Sustain Level', 'Env Release Time');
  /** One step for each request: the unit repeats its last answer about the synth tones after an answer of the keyboard part. */
  const steps = (kind) => ask[kind]({ deviceId: 0x10 }).map((m, i) => {
    const at = m.slice(3, m.length === 13 ? 8 : 11).filter((_x, k) => k !== (m.length === 13 ? 1 : 3)).join(); // model and address
    return { label: i ? `${LABEL[kind]} ${i + 1}` : LABEL[kind], entry: 'What plays now', group: 'What plays now', bytes: (ctx) => ask[kind](ctx)[i], accept: (raw) => { const k = parseDt1(raw, KEYS, 3), p = k ?? parseDt1(raw, SYNTH); return !!p && [...(k ? KEYS : SYNTH), ...p.addr].join() === at; }, expect: 1 };
  });

  const def = {
    coverage: `Edits what the ${N} plays now: organ and drawbars, piano and synth tones, pedal bass, drums, effects, settings and synth tone partials. Registrations are stored only on the panel. Checked with OS 1.12 in an emulator, not on a unit.`,
    unitSetup: [
      { name: 'MIDI IN Mode', value: 'MODE 2', where: '[MENU], then MIDI', need: 'editing. In MODE 1 the unit answers, but it ignores the edits.', more: 'MODE 2 is the value from the factory.', required: true },
    ],
    sysex: { manufacturer: [0x41], model: KEYS, deviceIdDefault: 0x10 },
    deviceId: false, // the unit answers as device 17 (10h) only and has no setting for it
    defaultChannel: 3, // the upper part; the lower part is on channel 3, the pedals on 2, the drums on 11
    minGap: 40,
    gapAfter: (raw) => { const p = parseDt1(raw, KEYS, 3); return p && p.addr[0] === 1 && p.addr[2] === 1 ? 150 : 0; }, // the unit loads a tone
    speedTest: { target: { object: 'sound', label: 'Sound' } },
    describe, simulate, libraryItems, skipOnSend,
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x62 && raw[7] === 0 && raw[8] === family,
    recognise: (raw) => !!(parseDt1(raw, KEYS, 3)?.ok || (isSynth(raw) && kindOf(raw))), isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[isKeys(raw) ? 4 : 6] === 0x11,
    fullDump: [
      ...steps('sound'), ...steps('settings'),
      // a part with another kind of tone does not answer
      ...SLOTS.map((s) => ({ label: `Synth tone, ${where(s)}`, entry: 'Synth tones', group: 'Synth tones', bytes: ask.tone(s), accept: (raw) => { const p = parseDt1(raw, SYNTH); return !!p && toneBase(addrToInt(p.addr)) === s.at; }, expect: 4, optional: true, seconds: 1 })),
    ],
    objects: [
      {
        key: 'sound', page: 'Sound', icon: '♫', label: 'Sound', autoLoad: true, ...syx('sound'), category: () => 'organ', name: () => '',
        toCommon: (d) => VR.toCommon(d), fromCommon: (c, base) => VR.fromCommon(c, base),
        sections: [{ key: 'organ', label: 'Organ' }, { key: 'upper', label: 'Upper' }, { key: 'lower', label: 'Lower' }, { key: 'other', label: 'Pedal and drums' }, { key: 'effects', label: 'Effects' }],
        layout: [{ group: 'Drawbars', wide: true, rows: lines }, ...['Organ', 'Percussion', 'Vibrato and chorus', 'Rotary', 'Rotary woofer', 'Rotary tweeter', 'Tone wheels', ...PARTS.map((p) => p[2]), 'Drums', 'Effects', 'Multi-effect', 'Delay', 'Reverb'].map((group) => ({ group }))],
        groupInfo: { ...flat, Drawbars: { note: '0 is pushed in, 8 is pulled out. The panel has two for the pedals.' } },
        sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts('sound', d, ctx.deviceId) },
        note: `What plays now, heard at once. Two upper parts make DUAL, a lower part makes SPLIT. ${KEEP}`,
        generator: { exclude: ['Drums'], parts: [{ key: 'organ', label: 'Organ', sections: ['organ'] }, { key: 'parts', label: 'Parts', sections: ['upper', 'lower', 'other'] }, { key: 'effects', label: 'Effects', sections: ['effects'] }] },
      },
      {
        key: 'tone', page: 'Synth tone', icon: '◆', label: 'Synth tone', ...syx('tone'), name: (d) => readText(d, 0, 12), nameField: SN.nameFieldOf(toneBuilt, 12), setName: (d, name) => byteName({ at: 0, length: 12 }).set(d, name),
        toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
        sections: [{ key: 'common', label: 'Common' }, ...range(3, (n) => ({ key: `t${n}`, label: `Partial ${n + 1}` }))],
        layout: SN.cardOrder(toneBuilt, ['Tone', 'Partials', 'Voice', 'Oscillator', 'Filter', 'Amplifier', 'LFO', 'Modulation LFO']),
        groupInfo: { Filter: { envelope: ENV }, Amplifier: { envelope: ENV }, 'Modulation LFO': { note: 'The modulation brings it in.' } },
        sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => sendTone(d, ctx) },
        target: {
          label: 'Edit', title: 'The part whose synth tone you edit', value: () => String(target.part), set: (v) => { target.part = Number(v); target.chosen = true; },
          options: () => SLOTS.map((s, i) => { const now = playing[s.key], t = TONE_AT.get(now?.v); return [String(i), `${s.part[2]}${now && !now.on ? ' (off)' : t ? ` (${t.name})` : ''}`]; }),
        },
        note: `The synth tone of a part: three partials, each an oscillator, filter, amplifier and two LFOs. The panel of the unit cannot edit it. ${KEEP}`,
        slots: {
          label: 'Tones', banks: () => EDITABLE.map((g, i) => [i, g.label]), count: (b) => EDITABLE[b].tones.length, slotLabel: (b, i) => String(i + 1), name: (d) => readText(d, 0, 12), names: (b) => EDITABLE[b].tones.map((t) => t.name),
          recall: (b, i, ctx) => select(slot(), EDITABLE[b].tones[i].v, ctx),
          fetch: async (api, b, i) => { await api.send(select(slot(), EDITABLE[b].tones[i].v, api.ctx)); await sleep(api.g?.demo ? 0 : 400); return fetchTone(api); },
          writable: () => false, scannable: () => false, note: () => 'The tones of the unit that can be edited. One is loaded into the part chosen on this page, which is switched on.',
        },
      },
      {
        key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', mainlib: false, autoLoad: true, ...syx('settings'), sections: [{ key: 'settings', label: 'Settings' }],
        sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts('settings', d, ctx.deviceId) }, note: 'Heard at once. The other settings are in the menu of the unit only.',
      },
    ],
    midiNotes: ['Channels from the factory: upper part 4, lower part 3, pedals 2, drums 11. Set them on the unit: [MENU], then MIDI.', 'The panel sends no edits: press Read after a change on the unit.'],
    requests: [{ label: 'Sound', bytes: ask.sound }, { label: 'Settings', bytes: ask.settings }],
    _test: { BUILT, SLOTS, PARTS, groups, KITS, EDITABLE, MFX, DELAYS, REVERBS, FOOT, defaults, safe, writeParts, sendTone, target, playing, select, BLOCKS_OF, TONE_BASE, skipOnSend, kindOf },
  };
  return def;
}
