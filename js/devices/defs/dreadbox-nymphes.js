// Dreadbox Nymphes (firmware 2.1): six-voice analog synthesizer, 49 user and 49 factory presets, no display.
//
// Everything here comes from the 2.1 update (z:/firmwares/Dreadbox/Nymphes/Nymphes-Firmware-Update-V2.1.zip: one
// SysEx message, nibbles low first, an STM32 image at 0x08014000; re/nymphes, headless Ghidra) and Dreadbox's V2
// documents (owner's manual 2.0, "Nymphes V2 Firmware Updates", "V2.1 Fixes"); docs/devices/dreadbox-nymphes.md.
//
// - Presets travel as SysEx frames (dreadbox-nymphes-preset.js): F0 00 21 35 00 06 flag page bank preset, CRC-8,
//   the protobuf body as nibbles. The receiver (FUN_0802f6bc / FUN_0802f8bc / FUN_08033024): flag 00 decodes the
//   body and makes it the current sound (nothing saved); flag 01 writes the body to flash slot bank*7+preset (user
//   0-48, factory 49-97) without loading it. The unit sends a frame (flag 01) when a preset is loaded on its panel.
// - The dump request is F0 00 21 35 00 06 02 F7 (a 02 where the flag goes; the V2.1 note's F0 00 21 35 06 02 F7
//   lacks the 00): the unit sends its user presets, then the factory ones, A1 to G7.
// - Every slider value is a float 0.0-1.0 (clamped on load, FUN_0801d160); a CC sets value/127 and the unit sends
//   round(value * 127) (FUN_080333c4). The editor shows them as 0-127, a CC step each: a value it sets is exactly
//   what that CC sets on the unit, and values left alone keep their full precision.
// - Live edits go out as CCs (the CC list of the manual, checked against the firmware's CC table FUN_080345fc and
//   the preset loader): the unit takes them with CC In on
//   (Global settings 5; Off after a global reset). A load frame is not behind that switch. The mod source depths go as CC 30
//   (the source) and the depth CC. Chords have no CC: a chord change sends the whole preset as a load frame.
// - The panel has slide potentiometers: the editor shows faders laid out as the panel (the user, 2026-12-07).

import * as N from './dreadbox-nymphes-preset.js';
import { nymphesTranslator } from './dreadbox-nymphes-translate.js';
import { personTests, ask, withNote, wait, TEST_TIMES } from './dreadbox-tests.js';

export const FACTORY_NAMES = ['LONG PAD 1', 'MOVING PAD', 'SOFT PAD 1', 'LEAD', 'ETHEREAL 1', 'BASS 1', 'ETHEREAL 2',
  'PAD 1', 'SOFT PAD 2', 'DEEP PAD 1', "NIL'S LEAD", 'PAD 2', 'SHEARING', 'THIN PAD',
  'EPIC', 'RADIO', 'SPACE 1', 'DEEP PAD 2', 'SPACE 2', 'ETHEREAL 3', 'ETHEREAL 4',
  'BRASS 1', 'BRASS 2', 'BRASS 3', 'PIANO', 'ORGAN', 'ELC PIANO', 'FLUTE',
  'FAT UNISON', 'RUN ARP', 'MONOPHONIC', 'SLIDE CHORD', 'BASS 2', 'CHORD PROG', 'BASS 3',
  'KICK', 'SNARE', 'TOM', 'HAT', 'CLAP', 'STICK', 'DISCO',
  'CLICKY', 'PSEUDO DELAY', 'S+H VCF', 'BROKEN', 'SEASIDE', 'INITIAL (POLY)', 'INITIAL (UNISON)'];
export const slotName = (i) => `${'ABCDEFG'[Math.floor(i / 7)]}${(i % 7) + 1}`;
export const DUMP_REQUEST = [0xf0, 0x00, 0x21, 0x35, 0x00, 0x06, 0x02, 0xf7];
const SOURCE_NO = { lfo_2: 0, mod_w: 1, velo: 2, after: 3 }; // CC 30

// ------------------------------------------------------------------ the panel
// [field, panel text, help, CC (main), CC (as a modulation target)]
const SLIDER = {
  wave: ['WAVE', 'Oscillator wave: saw at the bottom, square in the middle, triangle at the top (a continuous morph).', 70, 31],
  lvl: ['LVL', 'Oscillator level.', 9, 32],
  sub: ['SUB', 'Sub oscillator level (a square an octave down).', 10, 33],
  noise: ['NOISE', 'White noise level.', 11, 34],
  osc_lfo: ['LFO', 'How much LFO 1 moves the pitch.', 13, 35],
  cut: ['CUT', 'Low-pass filter cutoff (24 dB, 32.7 Hz-16.7 kHz).', 74, 42],
  reson: ['RES', 'Resonance (self-oscillates at the top).', 71, 43],
  cut_eg: ['EG', 'How much the filter envelope opens the cutoff.', 3, 44],
  a1: ['A', 'Filter envelope attack (it also moves the pitch with Oscillator EG).', 79, 48],
  d1: ['D', 'Filter envelope decay.', 80, 49],
  s1: ['S', 'Filter envelope sustain.', 82, 50],
  r1: ['R', 'Filter envelope release.', 83, 51],
  lfo_rate: ['RATE', 'LFO 1 rate.', 18, 56],
  lfo_wave: ['WAVE', 'LFO 1 wave, five steps from the bottom: triangle, saw down, saw up, square, random.', 19, 57],
  pw: ['PW', 'Pulse width of the square part of the wave.', 12, 36],
  glide: ['GLD', 'Glide (a fixed rate; with Legato only between joined notes).', 5, 37],
  dtune: ['DTN', 'Detune between the voices of a note (unison and chord modes).', 15, 39],
  chord: ['CHORD', 'Chord: off at the bottom, then chords 1-7 (UNI A, UNI B, TRI and DUO only).', 16, 40],
  osc_eg: ['EG', 'How much the filter envelope moves the pitch (envelopes are unipolar).', 14, 41],
  hpf: ['HPF', 'High-pass filter cutoff (6 dB, after the low-pass).', 81, 45],
  track: ['TRACK', 'Key tracking of the cutoff (1:1 at the top).', 4, 46],
  cut_lfo: ['LFO', 'How much LFO 1 moves the cutoff.', 8, 47],
  a2: ['A', 'Amplitude envelope attack.', 73, 52],
  d2: ['D', 'Amplitude envelope decay.', 84, 53],
  s2: ['S', 'Amplitude envelope sustain.', 85, 54],
  r2: ['R', 'Amplitude envelope release.', 72, 55],
  lfo_delay: ['DELAY', 'LFO 1 delay before it starts.', 20, 58],
  lfo_fade: ['FADE', 'LFO 1 fade (delay 0 and fade at the top: one cycle only).', 21, 59],
};
// the panel's sections: [card, rows [label, upper (SHIFT) row, lower row]]
const CARDS = [
  ['Oscillator', 'SHIFT', ['pw', 'glide', 'dtune', 'chord', 'osc_eg'], '', ['wave', 'lvl', 'sub', 'noise', 'osc_lfo']],
  ['Filter', 'SHIFT', ['hpf', 'track', 'cut_lfo'], '', ['cut', 'reson', 'cut_eg']],
  ['Envelope', 'VCA', ['a2', 'd2', 's2', 'r2'], 'VCF', ['a1', 'd1', 's1', 'r1']],
  ['LFO 1', 'SHIFT', ['lfo_delay', 'lfo_fade'], '', ['lfo_rate', 'lfo_wave']],
];
const CARD_OF = new Map(CARDS.flatMap(([card, top, up, bottom, low]) => [...up.map((f) => [f, [card, top]]), ...low.map((f) => [f, [card, bottom]])]));
const SOURCES = [['lfo_2', 'LFO 2'], ['mod_w', 'Mod wheel'], ['velo', 'Velocity'], ['after', 'Aftertouch']];

const fader = (key, label, group, section, help, extra = {}) => ({
  key, label, group, section, help, offset: N.FIELDS.get(key).offset, size: 4, min: 0, max: 127, control: 'fader',
  get: (d) => Math.max(0, Math.min(127, Math.round(N.getF(d, key) * 127))),
  set: (d, v) => N.setF(d, key, Math.fround(v / 127)),
  ...extra,
});
const int = (key, label, group, section, extra = {}) => ({
  key, label, group, section, offset: N.FIELDS.get(key).offset, size: 4,
  get: (d) => N.getI(d, key), set: (d, v) => N.setI(d, key, v), ...extra,
});
const rowLabel = (label, row) => (row ? `${row} ${label}` : label);

// the main sliders (section 'main')
const MAIN = Object.entries(SLIDER).map(([f, [text, help, cc]]) => {
  const [card, row] = CARD_OF.get(f);
  return fader(`main.${f}`, `${card} ${rowLabel(text, row === 'SHIFT' ? '' : row)}`, card, 'main', help, { cc });
});
const OFF_ON = [[0, 'Off'], [1, 'On']];
const LFO_MODE = [[0, 'BPM'], [1, 'LOW'], [2, 'HIGH'], [3, 'TRACK']];
// the preset stores TRI as 4 and DUO as 3 (protobuf uni_2 / uni_3); CC 17 and the panel count POLY, UNI A, UNI B, TRI, DUO, MONO
const PLAY_MODE = [[0, 'POLY (6 notes)'], [1, 'UNI A (6 voices a note)'], [2, 'UNI B (4 voices a note)'], [4, 'TRI (3 notes, 2 voices each)'], [3, 'DUO (2 notes, 3 voices each)'], [5, 'MONO']];
const panelMode = (v) => (v === 3 ? 4 : v === 4 ? 3 : v);
const SETTINGS = [
  int('voice_mode', 'Play Mode', 'Play', 'main', { options: PLAY_MODE, cc: 17, ccValue: panelMode, help: 'MENU 1: how many notes play and how many voices each takes.' }),
  // CC 68 as the unit sends it on a preset load (FUN_080345fc): 0 or 127
  int('legato', 'Legato', 'Play', 'main', { options: OFF_ON, cc: 68, ccValue: (v) => (v ? 127 : 0), help: 'Glide only between joined notes (MENU 1 with SHIFT).' }),
  fader('amp_level', 'Level', 'Play', 'main', 'The preset\'s output level.', { cc: 7 }),
  int('lfo_settings.lfo_1_speed_mode', 'LFO 1 Rate', 'Play', 'main', { options: LFO_MODE, cc: 22, help: 'LFO 1 rate range (MENU 2 with SHIFT off): BPM follows MIDI clock (LOW without one), TRACK follows the keys.' }),
  int('lfo_settings.lfo_1_sync_mode', 'LFO 1 Key Sync', 'Play', 'main', { options: OFF_ON, cc: 23 }),
  int('lfo_settings.lfo_2_speed_mode', 'LFO 2 Rate', 'Play', 'main', { options: LFO_MODE, cc: 28, help: 'LFO 2 rate range (MENU 2 with SHIFT on).' }),
  int('lfo_settings.lfo_2_sync_mode', 'LFO 2 Key Sync', 'Play', 'main', { options: OFF_ON, cc: 29 }),
];
const REVERB = [['size', 'SIZE', 75, 86], ['decay', 'DEC', 76, 87], ['filter', 'FILT', 77, 88], ['mix', 'MIX', 78, 89]];
const REVERB_PARAMS = REVERB.map(([f, text, cc]) => fader(`reverb.${f}`, `Reverb ${text}`, 'Reverb', 'main',
  { size: 'Reverb size.', decay: 'Reverb decay.', filter: 'Low-pass filter on the reverb.', mix: 'Dry / wet mix.' }[f], { cc }));

// the modulation sources: the depth on every slider, LFO 2 and the reverb
function sourceParams(src, name) {
  const out = [];
  for (const [f, [text, help, , cc]] of Object.entries(SLIDER)) {
    const [card, row] = CARD_OF.get(f);
    const lfo1 = ['lfo_rate', 'lfo_wave', 'lfo_delay', 'lfo_fade'].includes(f);
    if (src === 'lfo_2' && lfo1) {
      // LFO 2's own rate, wave, delay and fade are its slots of these four (CC 24-27)
      out.push(fader(`lfo_2.${f}`, `LFO 2 ${rowLabel(text, row === 'SHIFT' ? '' : row)}`, 'LFO 2', src,
        { lfo_rate: 'LFO 2 rate.', lfo_wave: 'LFO 2 wave (as LFO 1).', lfo_delay: 'LFO 2 delay.', lfo_fade: 'LFO 2 fade.' }[f], { cc: { lfo_rate: 24, lfo_wave: 25, lfo_delay: 26, lfo_fade: 27 }[f] }));
      // its depth on LFO 1 (CC 56-59 with LFO 2 as the source; the panel does not offer it)
      out.push(fader(`extra_lfo_2.lfo_1_${f.slice(4)}`, `LFO 1 ${rowLabel(text, row === 'SHIFT' ? '' : row)}`, 'LFO 1', src,
        `How much LFO 2 moves LFO 1 ${f.slice(4)} (by CC only on the unit).`, { cc, src: 0 }));
      continue;
    }
    out.push(fader(`${src}.${f}`, `${card} ${rowLabel(text, row === 'SHIFT' ? '' : row)}`, card, src,
      `${name} on ${help.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase())}: how much it adds.`, { cc, src: SOURCE_NO[src] }));
  }
  const extra = `extra_${src}`;
  ['rate', 'wave', 'delay', 'fade'].forEach((x, k) => out.push(fader(`${extra}.lfo_2_${x}`, `LFO 2 ${x.toUpperCase()}`,
    src === 'lfo_2' ? 'LFO 2 on itself' : 'LFO 2', src, `How much ${name} moves LFO 2 ${x}.`, { cc: 60 + k, src: SOURCE_NO[src] })));
  for (const [f, text, , cc] of REVERB) {
    out.push(fader(`${extra}.reverb_${f}`, `Reverb ${text}`, 'Reverb', src, `How much ${name} moves the reverb ${f} (by CC only on the unit).`, { cc, src: SOURCE_NO[src] }));
  }
  return out;
}

// the eight chords: a root note and five more notes (MENU 1, CHORD EDIT; played on the unit)
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
const CHORDS = Array.from({ length: 8 }, (_, k) => [
  int(`chord_${k + 1}.root`, `Chord ${k + 1} Root`, `Chord ${k + 1}`, 'chords', { min: 0, max: 127, format: (v) => `${noteName(v)} (${v})`, help: 'The root note (the unit reads it as a byte).' }),
  ...[1, 2, 3, 4, 5].map((s) => int(`chord_${k + 1}.semi_${s}`, `Chord ${k + 1} Note ${s + 1}`, `Chord ${k + 1}`, 'chords',
    { min: -128, max: 127, input: 'number', help: 'Semitones from the root.' })),
]).flat();

export const PARAMS = [...MAIN, ...SETTINGS, ...REVERB_PARAMS, ...SOURCES.flatMap(([s, n]) => sourceParams(s, n)), ...CHORDS];
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

// the card rows: every section's keys (the editor shows the ones of the section shown)
const rowKeys = (fields, sections) => sections.flatMap((s) => fields.map((f) => (s === 'main' ? `main.${f}` : `${s}.${f}`)));
const ALL = ['main', 'mod_w', 'velo', 'after', 'lfo_2'];
const LAYOUT = CARDS.map(([card, top, up, bottom, low]) => ({ group: card, rows: [{ label: top, keys: rowKeys(up, ALL) }, { label: bottom, keys: rowKeys(low, ALL) }] }));
// the LFO 1 card of the LFO 2 page holds LFO 2's depths on LFO 1
LAYOUT[3].rows[0].keys.push('extra_lfo_2.lfo_1_delay', 'extra_lfo_2.lfo_1_fade');
LAYOUT[3].rows[1].keys.push('extra_lfo_2.lfo_1_rate', 'extra_lfo_2.lfo_1_wave');
LAYOUT.push(
  { group: 'LFO 2', rows: [
    { label: 'SHIFT', keys: ['lfo_2.lfo_delay', 'lfo_2.lfo_fade', ...['mod_w', 'velo', 'after'].flatMap((s) => [`extra_${s}.lfo_2_delay`, `extra_${s}.lfo_2_fade`])] },
    { label: '', keys: ['lfo_2.lfo_rate', 'lfo_2.lfo_wave', ...['mod_w', 'velo', 'after'].flatMap((s) => [`extra_${s}.lfo_2_rate`, `extra_${s}.lfo_2_wave`])] },
  ] },
  { group: 'LFO 2 on itself', rows: [{ label: 'SHIFT', keys: ['extra_lfo_2.lfo_2_delay', 'extra_lfo_2.lfo_2_fade'] }, { label: '', keys: ['extra_lfo_2.lfo_2_rate', 'extra_lfo_2.lfo_2_wave'] }] },
  { group: 'Reverb' },
  { group: 'Play' },
  ...Array.from({ length: 8 }, (_, k) => ({ group: `Chord ${k + 1}` })),
);

// ------------------------------------------------------------------ the Generator page (queue row 61)
// Parts as the panel's cards and the editor's tabs; the LFO rate ranges and key sync (on the Play card) go with their
// LFO. Left alone: the chords (their notes are typed values; a child keeps the mother's chords whole). Sent as the
// editor sends: the whole preset once (a load frame: heard at once, nothing saved), then each change as its CC (CC 30
// and the depth CC for a modulation depth) when that is quicker, else the whole preset.
const LFO1_OWN = ['lfo_settings.lfo_1_speed_mode', 'lfo_settings.lfo_1_sync_mode'];
const LFO2_OWN = ['lfo_2.lfo_rate', 'lfo_2.lfo_wave', 'lfo_2.lfo_delay', 'lfo_2.lfo_fade', 'lfo_settings.lfo_2_speed_mode', 'lfo_settings.lfo_2_sync_mode'];
const card = (key, label, group) => ({ key, label, test: (p) => p.section === 'main' && p.group === group });
export const GENERATOR = {
  parts: [
    card('osc', 'Oscillator', 'Oscillator'), card('filter', 'Filter', 'Filter'), card('env', 'Envelopes', 'Envelope'),
    { key: 'lfo1', label: 'LFO 1', test: (p) => (p.section === 'main' && p.group === 'LFO 1') || LFO1_OWN.includes(p.key) },
    { key: 'lfo2', label: 'LFO 2', keys: LFO2_OWN },
    card('reverb', 'Reverb', 'Reverb'), card('play', 'Play', 'Play'),
    ...SOURCES.map(([s, name]) => ({ key: s, label: s === 'lfo_2' ? 'LFO 2 depths' : name, sections: [s] })),
  ],
  exclude: (p) => p.section === 'chords',
  shorter: 'time',
};

// ------------------------------------------------------------------ messages
/** The live message(s) for a change: CC (with CC 30 first for a modulation depth), or the whole preset to load. */
export function liveMessages(p, v, data, ctx) {
  const ch = (ctx?.channel ?? 0) & 15;
  if (p.cc == null) return N.encodeFrame(data, { flag: 0 });
  const val = Math.max(0, Math.min(127, p.ccValue ? p.ccValue(v) : v));
  const cc = [0xb0 | ch, p.cc, val];
  return p.src != null ? [[0xb0 | ch, 30, p.src], cc] : cc;
}

/** A neutral preset: a saw through an open filter, sustained, poly; every modulation off. */
export function initPreset() {
  const d = new Uint8Array(N.MODEL_SIZE);
  const set = (key, cc) => N.setF(d, key, Math.fround(cc / 127));
  for (const [k, v] of Object.entries({ lvl: 127, cut: 100, s1: 127, s2: 127, d1: 64, d2: 64, r1: 20, r2: 20, lfo_rate: 64, pw: 64, track: 64 })) set(`main.${k}`, v);
  for (const [k, v] of Object.entries({ size: 64, decay: 64, filter: 64, mix: 0 })) set(`reverb.${k}`, v);
  set('lfo_2.lfo_rate', 64);
  set('amp_level', 127);
  N.setI(d, 'lfo_settings.lfo_1_speed_mode', 1);
  N.setI(d, 'lfo_settings.lfo_2_speed_mode', 1);
  for (let k = 1; k <= 8; k++) N.setI(d, `chord_${k}.root`, 60);
  return d;
}

// ------------------------------------------------------------------ the presets of the unit (one dump)
/** Select a preset: CC 0 = page (0 user, else factory), then program 0-48 (0x0802B008; both only with PROGRAM CHANGE In on). */
const recall = (bank, i, ctx) => { const ch = (ctx?.channel ?? 0) & 15; return [[0xb0 | ch, 0, bank ? 1 : 0], [0xc0 | ch, i]]; };
/** Every preset of the unit, read with one dump request: {0: user[49], 1: factory[49]} (kept as g.nymphesPresets). */
export async function readAll(api) {
  const g = api.g;
  const res = await g.client.request(Uint8Array.from(DUMP_REQUEST), {
    collect: (_m, raw) => N.isFrame(raw), complete: (list) => list.length >= 98, timeout: 15000, quiet: 3000, resolveOnQuiet: true,
  });
  const all = { 0: [], 1: [] };
  for (const m of res.messages || []) {
    const f = N.decodeFrame(m.raw ?? m);
    if (f?.crcOk && f.page < 2 && f.bank >= 1 && f.bank <= 7 && f.preset >= 1 && f.preset <= 7) all[f.page][(f.bank - 1) * 7 + f.preset - 1] = f.data;
  }
  const got = all[0].filter(Boolean).length + all[1].filter(Boolean).length;
  if (!got) throw new Error('The Nymphes sent no presets. Over its 3.5 mm MIDI IN it cannot answer: connect it by USB.');
  g.nymphesPresets = all;
  return all;
}
const PRESET_SLOTS = {
  label: 'Presets',
  banks: [[0, 'User'], [1, 'Factory']],
  count: 49,
  slotLabel: (bank, i) => slotName(i),
  names: (bank) => (bank === 1 ? FACTORY_NAMES : null),
  needs: 'reply',
  fetch: async (api, bank, i) => {
    const all = api.g.nymphesPresets?.[bank]?.[i] ? api.g.nymphesPresets : await readAll(api);
    const d = all[bank][i];
    if (!d) throw new Error(`The Nymphes sent no ${bank ? 'factory' : 'user'} preset ${slotName(i)}.`);
    await api.send(recall(bank, i, api.ctx)); // the panel shows the preset (with PROGRAM CHANGE In on)
    await api.send(N.encodeFrame(d, { flag: 0 })); // heard at once in any case (loaded, not saved)
    return Uint8Array.from(d);
  },
  recall,
  store: (bank, i, ctx, data) => N.encodeFrame(data, { flag: 1, page: bank, bank: Math.floor(i / 7) + 1, preset: (i % 7) + 1 }),
  writable: (bank) => bank === 0,
  note: (bank) => (bank ? 'The factory presets as shipped (their names from the manual; a SysEx import can replace them). Edit loads one into the editor and the Nymphes.'
    : 'User presets have no names: the Nymphes has no display. Edit loads one; Store writes the editor\'s preset to a user slot.'),
};

// ------------------------------------------------------------------ demo mode: a Nymphes in memory
function simulate() {
  const demo = (i, page) => {
    const d = initPreset();
    N.setF(d, 'main.cut', Math.fround(((i * 13 + page * 40) % 128) / 127));
    N.setF(d, 'main.wave', Math.fround(((i * 29) % 128) / 127));
    N.setF(d, 'reverb.mix', Math.fround(((i * 7) % 64) / 127));
    N.setI(d, 'voice_mode', i % 6);
    return d;
  };
  const st = { slots: { 0: Array.from({ length: 49 }, (_, i) => demo(i, 0)), 1: Array.from({ length: 49 }, (_, i) => demo(i, 1)) }, current: initPreset(), selected: null };
  let factory = 0; // CC 0
  const ccMap = new Map();
  for (const p of PARAMS) if (p.cc != null && p.control === 'fader' && p.src == null) ccMap.set(p.cc, p);
  // the LFO rate modes and key sync (their value), legato (above 63: on)
  const intCc = new Map(SETTINGS.filter((p) => p.cc != null && p.key !== 'voice_mode' && p.options).map((p) => [p.cc, p]));
  let source = 0;
  const bySource = new Map(PARAMS.filter((p) => p.src != null).map((p) => [`${p.src}:${p.cc}`, p]));
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) {
        if (b[1] < 49) { st.selected = [factory, b[1]]; st.current = Uint8Array.from(st.slots[factory][b[1]]); }
        return null;
      }
      if ((b[0] & 0xf0) === 0xb0) {
        const [cc, v] = [b[1], b[2]];
        if (cc === 0) { factory = v ? 1 : 0; return null; }
        if (cc === 30) { source = v & 3; return null; }
        const p = bySource.get(`${source}:${cc}`) || ccMap.get(cc);
        if (p) p.set(st.current, v);
        else if (cc === 17) N.setI(st.current, 'voice_mode', panelMode(v));
        else if (intCc.has(cc)) {
          const q = intCc.get(cc);
          const x = q.ccValue ? (v > 63 ? 1 : 0) : v;
          if (q.options.some(([o]) => o === x)) q.set(st.current, x);
        }
        return null;
      }
      if (b[0] !== 0xf0) return null;
      if (b.length === 8 && DUMP_REQUEST.every((x, i) => b[i] === x)) {
        return [0, 1].flatMap((page) => st.slots[page].map((d, i) => N.encodeFrame(d, { flag: 1, page, bank: Math.floor(i / 7) + 1, preset: (i % 7) + 1 })));
      }
      const f = N.isFrame(b) ? N.decodeFrame(b) : null;
      if (!f?.crcOk) return null;
      if (f.flag === 0) st.current = f.data;
      else st.slots[f.page][(f.bank - 1) * 7 + f.preset - 1] = f.data;
      return null;
    },
  };
}

// ------------------------------------------------------------------ connection
// Over USB the Nymphes takes and sends everything; its 3.5 mm socket is MIDI IN only: nothing comes back.
const LINK_IN = ['sysex', 'cc', 'pc', 'notes'];
function link({ output = '', input = '' } = {}) {
  if (/nymphes/i.test(output) || /nymphes/i.test(input)) return { key: 'usb', label: 'USB (Nymphes)', short: 'USB', can: [...LINK_IN, 'reply'], note: 'USB: every message, both ways.' };
  return { key: 'din', label: `MIDI ("${output}")`, short: 'DIN', can: LINK_IN, note: 'The 3.5 mm socket is MIDI IN only: the editor can send, but reading presets needs USB.' };
}

const TR = nymphesTranslator({ PARAMS, initPreset, FACTORY_NAMES });

const frameLabel = (f) => `${f.page ? 'Factory' : 'User'} ${slotName((f.bank - 1) * 7 + f.preset - 1)}`;
const frameName = (f) => (f.page === 1 ? FACTORY_NAMES[(f.bank - 1) * 7 + f.preset - 1] || '' : '');

// ------------------------------------------------------------------ the device tests
const CC_IN = 'MENU, 7, then MENU with SHIFT lit, 5, LFO RATE slider (In).';
/** One dump request: how many presets came, how fast, every CRC right. */
async function dumpTest(t) {
  const t0 = performance.now(), found = new Map(); let bad = 0, bytes = 0;
  const res = await t.g.client.request(Uint8Array.from(DUMP_REQUEST), {
    collect: (_m, raw) => N.isFrame(raw), complete: (list) => list.length >= 98 || t.stop(), timeout: 15000, quiet: 3000, resolveOnQuiet: true,
  }).catch(() => null);
  const ms = Math.round(performance.now() - t0);
  for (const m of res?.messages || []) {
    const raw = m.raw ?? m; bytes += raw.length;
    let f = null; try { f = N.decodeFrame(raw); } catch { /* counted as bad */ }
    if (f?.crcOk) found.set(`${f.page}:${f.bank}:${f.preset}`, f); else bad++;
  }
  if (!found.size && !bad) return { status: 'fail', detail: 'no answer to the dump request. Check: a USB cable (the 3.5 mm socket cannot answer), firmware 2.1 or later, and both USB ports selected here.' };
  const data = { presets: found.size, badCrc: bad, bytes, ms };
  return { status: found.size === 98 && !bad ? 'pass' : 'warn', detail: `${found.size} of 98 presets in ${(ms / 1000).toFixed(1)} s, ${bad} with a wrong checksum`, data };
}
/** The sound by a load frame, which the unit takes with CC In off too. */
async function loadTest(t) {
  await t.api.send(N.encodeFrame(initPreset(), { flag: 0 }));
  await wait(TEST_TIMES.gap);
  await withNote(t, 48, () => wait(TEST_TIMES.note * 2));
  return await ask(t, 'Did you hear a plain, bright sound without an effect?') ? { status: 'pass', detail: 'a preset sent by the editor plays' }
    : { status: 'fail', detail: 'the preset sent was not heard. Check the firmware (2.0 or later) and the MIDI channel.' };
}
const SELF_TESTS = [
  { key: 'dump', label: 'Read all presets with one request', writes: false, run: dumpTest },
  ...personTests({
    unit: 'Nymphes', cutoff: SLIDER.cut[2], recall: (i, ctx) => recall(0, i, ctx), shows: 'Do the lamps of the Nymphes show the user preset A2 now?',
    channel: 'MENU, 7, MENU. After a global reset it hears all channels.', ccIn: CC_IN, ccOut: 'MENU, 7, then MENU with SHIFT lit, 5, LFO WAVE slider (Out).', pcIn: 'MENU, 7, then MENU with SHIFT lit, 6, LFO RATE slider (In).',
  }),
  { key: 'load', label: 'Send a plain preset, play a note and ask if you hear it', writes: true, effect: 'The plain preset plays until you load another one. Nothing is stored.', run: loadTest },
];

export default {
  simulate,
  unitSetup: [
    { name: 'CC In', value: 'On', where: 'Press MENU, 7, then MENU again with SHIFT lit, then 5. Move the LFO RATE slider', need: 'live changes.', required: true, more: 'It is Off after a global reset (SHIFT and MENU held at power on). Send works without it.' },
    { name: 'PROGRAM CHANGE In', value: 'On', where: 'Press MENU, 7, then MENU again with SHIFT lit, then 6. Move the LFO RATE slider', need: 'selecting a preset.', required: true, more: 'Play, and a double-click in the list, send a program change. The Nymphes ignores it when this is Off.' },
    { name: 'MIDI channel', value: 'The channel selected here, or OMNI', need: 'live changes, selecting a preset.', required: true, more: 'After a global reset the Nymphes is on OMNI: it takes every channel.' },
    { name: 'Firmware', value: '2.1', where: 'The firmware update from Dreadbox', need: 'reading presets.', more: 'Before 2.0 the Nymphes has no preset messages and other controllers; the dump request came with 2.1.' },
  ],
  selfTests: SELF_TESTS,
  coverage: 'Edits the Nymphes presets: every slider, play and LFO modes, reverb, the four modulation sources, the eight chords. Reads all 98 presets in one dump over USB; loads and stores them. Checked with its own firmware in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x21, 0x35], deviceIdDefault: 0 },
  minGap: 20,
  link,
  recognise: N.isFrame,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x00 && raw[2] === 0x21 && raw[3] === 0x35 && raw[4] === 0x00 && raw[5] === 0x06,
  isRequest: (raw) => raw?.length === 8 && DUMP_REQUEST.every((x, i) => raw[i] === x),
  deviceIds: ['dreadbox-nymphes'],
  describe: (raw) => {
    if (raw?.length === 8 && DUMP_REQUEST.every((x, i) => raw[i] === x)) return 'Nymphes dump request (all presets)';
    if (!N.isFrame(raw)) return null;
    try {
      const f = N.decodeFrame(raw);
      return `Nymphes preset ${frameLabel(f)} (${f.flag ? 'write' : 'load'}${f.crcOk ? '' : ', bad CRC'})`;
    } catch { return 'Nymphes preset (unreadable)'; }
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (!N.isFrame(m)) return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }];
    try {
      const f = N.decodeFrame(m);
      if (!f.crcOk) return [{ key: String(i), label: `${frameLabel(f)} (bad CRC)`, name: '', msgs: [m] }];
      return [{ key: String(i), label: frameLabel(f), name: frameName(f), object: 'preset', data: f.data, msgs: [m] }];
    } catch { return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }]; }
  }),
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: N.MODEL_SIZE,
      init: initPreset, params: PARAMS, cols: 4, layout: LAYOUT,
      name: () => '',
      note: 'No change on the Nymphes? Set CC In to On there (Connect page): it is Off as shipped. Send to the Nymphes works without it.',
      sections: [
        { key: 'main', label: 'Panel' }, { key: 'lfo_2', label: 'LFO 2' }, { key: 'mod_w', label: 'Mod wheel' },
        { key: 'velo', label: 'Velocity' }, { key: 'after', label: 'Aftertouch' }, { key: 'chords', label: 'Chords' },
      ],
      groupInfo: {
        Envelope: { note: 'VCA: the amplitude envelope (the SHIFT row on the panel); VCF: the filter envelope, which also moves the pitch with Oscillator EG.' },
        'LFO 1': { note: 'LFO 1 plays in each voice and moves the pitch (Oscillator LFO) and the cutoff (Filter LFO).' },
        'LFO 2 on itself': { note: 'LFO 2 moving its own rate, wave, delay and fade: set by CC only on the unit.' },
        'Chord 1': { note: 'The CHORD slider picks chords 1-7 from the bottom up (UNI A, UNI B, TRI and DUO). A chord is played on the unit in MENU 1, CHORD EDIT; here its notes can be typed. Chord changes are sent as the whole preset.' },
      },
      warning: (ctx) => (ctx?.link?.key === 'din' ? 'Connected by the 3.5 mm MIDI IN: changes go out, but nothing can be read from the Nymphes.' : null),
      sendParam: (p, v, data, ctx) => liveMessages(BY_KEY.get(p.key) || p, v, data, ctx),
      sendAll: { label: 'Send to the Nymphes', build: (data) => N.encodeFrame(data, { flag: 0 }) },
      // the unit sends the preset it loads (panel LOAD, or a program change): the editor follows
      receive: (raw) => {
        if (!N.isFrame(raw)) return null;
        const f = N.decodeFrame(raw);
        return f?.crcOk ? f.data : null;
      },
      toSyx: (data) => N.encodeFrame(data, { flag: 0 }),
      fromSyx: (msgs) => { for (const m of msgs) { if (N.isFrame(m)) { const f = N.decodeFrame(m); if (f?.crcOk) return f.data; } } return null; },
      slots: PRESET_SLOTS,
      generator: GENERATOR,
      toCommon: (d) => TR.toCommon(d),
      fromCommon: (c, base) => TR.fromCommon(c, base),
    },
  ],
  requests: [
    { label: 'All 98 presets (user, then factory)', bytes: () => DUMP_REQUEST, needs: 'reply' },
  ],
  // Branch Library "Complete dump": the unit's whole memory in one request (98 frames over USB)
  fullDump: [
    { request: 'All 98 presets (user, then factory)', expect: 98, timeout: 10000, quiet: 3000, seconds: 4, accept: N.isFrame },
  ],
};

export const _test = { SLIDER, CARDS, LAYOUT, BY_KEY, panelMode, PLAY_MODE, link, simulate };
