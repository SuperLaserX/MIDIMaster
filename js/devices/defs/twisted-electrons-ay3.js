// Twisted Electrons AY3 (firmware 4.0 to 4.5): six voices on two AY-3-8912 chips. MIDI IN only: nothing is read back.
// Everything is from the maker's source and the unit's own program, run in an emulator (docs/devices/twisted-electrons-ay3.md,
// tests/twisted-electrons-ay3*.test.js).
import * as A from './twisted-electrons-ay3-data.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';

const { NAME, AT, upTo, VOICES } = A, FAMILY = 'twisted-electrons-ay3', CAN = ['sysex', 'cc', 'notes', 'pc'], ch = (ctx) => ctx?.channel ?? 0;
const LETTER = 'abcdef', OFF_ON = [[0, 'Off'], [1, 'On']], signed = (v) => (v > 0 ? `+${v}` : String(v));
const TICKS = [0, 1, 2, 3, 4, 6, 8, 12, 16, 18, 24, 32, 36, 40, 48, 56]; // MIDI clocks a step of the sequence
/** Extra octaves of the arpeggio by the depth knob (the firmware's own scaling). */
export const arpOctaves = (v) => Math.trunc((v * 2 * 6) / 255);
export const stepTicks = (v) => TICKS[v >> 4];

const params = [
  { key: 'speed', label: 'Speed', group: 'LFO and arpeggiator', offset: AT.speed, size: 1, min: 0, max: 127, cc: 2, help: 'One knob for both: the speed of the LFO, or of the arpeggio.' },
  { key: 'depth', label: 'Depth', group: 'LFO and arpeggiator', offset: AT.depth, size: 1, min: 0, max: 127, cc: 3, format: (v) => `${v} (+${arpOctaves(v)} oct)`, help: 'The depth of the LFO, or the octaves the arpeggio adds.' },
  { key: 'detuneMode', label: 'Detune / chord', group: 'Tuning', offset: AT.detuneMode, size: 1, cc: 6, relayout: true, options: [[0, 'Detune'], ...upTo(7).map((i) => [i + 1, `Chord ${i + 1}`]), [8, 'Polyphonic']], help: 'Detune: all voices on one key. Chord: each voice its own interval. Polyphonic: one voice a key, up to six.' },
  { key: 'detune', label: 'Detune', group: 'Tuning', offset: AT.detune, size: 1, min: 0, max: 63, cc: 6, dynamic: (d) => ({ hidden: !!d[AT.detuneMode] }), help: 'How far the voices are apart.' },
  { key: 'glide', label: 'Glide', group: 'Tuning', offset: AT.glide, size: 1, min: 0, max: 127, cc: 7, help: 'Slides from key to key. Not in the polyphonic mode.' },
  { key: 'envSpeed', label: 'Speed', group: 'Envelope and sequence', offset: AT.envSpeed, size: 1, min: 0, max: 127, cc: 8, format: (v) => `${v} (step ${(v >> 4) + 1})`, help: `One knob for both. A higher value makes the envelope faster and the sequence slower. With a MIDI clock, steps 1 to 16 are ${TICKS.join(', ')} clocks long (24 are a quarter note).` },
  ...[1, 2].map((n) => ({ key: `noiseFreq${n}`, label: `Voices ${n === 1 ? 'a to c' : 'd to f'}`, group: 'Noise', offset: AT[`noise${n}`], size: 1, min: 0, max: 31, cc: 9 + n, help: `The noise of chip ${n}: 0 is the highest, 31 the lowest.` })),
  ...upTo(VOICES).flatMap((i) => {
    const group = `Voice ${LETTER[i]}`, sw = (key, label, at, cc, help) => ({ key: `${key}${i}`, label, group, offset: at + i, size: 1, options: OFF_ON, control: 'switch', cc: cc + i, help });
    return [
      sw('voice', 'Voice', AT.voice, 24, 'The tone of the voice.'), sw('noise', 'Noise', AT.noise, 30, 'The noise of its chip.'), sw('lfo', 'LFO / arp', AT.lfo, 36, 'The LFO or the arpeggio moves this voice.'),
      sw('env', 'Envelope', AT.env, 42, 'The envelope takes the place of the volume.'), sw('seq', 'Sequence', AT.seq, 48, 'The voice plays the sequence.'),
      { key: `volume${i}`, label: 'Volume', group, offset: AT.volume + i, size: 1, min: 0, max: 15, cc: 18 + i },
      { key: `tune${i}`, label: 'Tune', group, offset: AT.tune + i, size: 1, signed: true, min: -24, max: 24, cc: 12 + i, format: signed, help: 'Semitones.' },
    ];
  }),
];

// ------------------------------------------------------------------ demo mode
export function simulate() {
  const st = { sound: A.initSound(), preset: 0, notes: [], song: false, regs: new Uint8Array(A.REGS), settings: null, clock: false };
  const one = (b) => {
    if (b[0] === 0xf0) {
      if (b[1] === A.AYMID) { if (b[2] === A.START) st.song = true; const f = A.readFrame(b); if (f) { st.song = true; for (const [r, v] of f) st.regs[r] = v; } if (b[2] === A.STOP) st.regs.fill(0); }
      else if (A.isSettings(b)) { st.settings = [...b.slice(6, 10)]; st.song = false; }
      return;
    }
    if (st.song) return; // while a song plays the unit takes nothing else
    if (b[0] === 0xfa || b[0] === 0xfb) st.clock = true; if (b[0] === 0xfc) st.clock = false; if (b[0] >= 0xf0) return;
    if ((b[0] & 0xf0) === 0xc0 && b[1] < A.PRESETS) st.preset = b[1];
    if ((b[0] & 0xf0) === 0xb0) A.takeCC(st.sound, b[1], b[2]); if ((b[0] & 0xf0) === 0x90 && b[2]) st.notes.push([b[0] & 15, b[1]]);
  };
  return { state: st, handle(b) { if (b[0] === 0xf0) { one(b); return null; } for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; one(b.slice(i, i + n)); i += n; } return null; } };
}

// ------------------------------------------------------------------ the shared sound model
export function toCommon(d) {
  const on = upTo(VOICES).filter((i) => d[AT.voice + i] || d[AT.noise + i]), mode = d[AT.detuneMode], tune = (i) => (d[AT.tune + i] << 24) >> 24;
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: mode === 8 ? 'poly' : 'unison', portamento: { on: d[AT.glide] > 0, time: d[AT.glide] / 127 }, unisonDetune: mode ? 0 : d[AT.detune] },
    osc: on.slice(0, 2).map((i) => ({ wave: d[AT.voice + i] ? 'square' : 'noise', coarse: mode ? 0 : tune(i), level: d[AT.volume + i] / 15 })),
    amp: { level: on.length ? Math.max(...on.map((i) => d[AT.volume + i])) / 15 : 0 },
    ...(upTo(VOICES).some((i) => d[AT.lfo + i]) ? { lfo: [{ rate: d[AT.speed] / 127 }], pitch: { lfo1: d[AT.depth] / 127 } } : {}),
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) },
  };
}
export function fromCommon(c) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null;
  if (mine?.length === A.SIZE) { r.mapped.push(`the whole sound (${NAME})`); return { data: Uint8Array.from(mine), report: r, choices: [] }; }
  const d = A.initSound(), ok = (v) => typeof v === 'number' && Number.isFinite(v), to = (v, max) => Math.max(0, Math.min(max, Math.round(v * max)));
  const oscs = (c?.osc ?? []).filter((o) => o && o.on !== false).slice(0, 2);
  for (const i of upTo(VOICES)) d[AT.voice + i] = d[AT.noise + i] = 0;
  for (const i of upTo(VOICES)) {
    const o = oscs.length ? oscs[i % 3] : i % 3 ? null : { wave: 'square' }; if (!o) continue;
    d[(o.wave === 'noise' ? AT.noise : AT.voice) + i] = 1; d[AT.volume + i] = ok(o.level) ? Math.max(1, to(Math.min(1, o.level), 15)) : 12;
    if (ok(o.coarse)) d[AT.tune + i] = Math.max(-24, Math.min(24, Math.round(o.coarse))) & 255;
  }
  if (oscs.length) r.mapped.push('the oscillators as voices, with their pitch and level');
  if (oscs.some((o) => o.wave && o.wave !== 'square' && o.wave !== 'noise')) r.approximated.push('the waves: the chips play square and noise');
  if (c?.voice?.mode === 'poly') { d[AT.detuneMode] = 8; r.mapped.push('polyphonic'); } else if (ok(c?.voice?.unisonDetune)) { d[AT.detune] = Math.max(0, Math.min(63, Math.round(c.voice.unisonDetune))); r.approximated.push('the detune'); }
  if (c?.voice?.portamento?.on) { d[AT.glide] = to(c.voice.portamento.time ?? 0, 127); r.approximated.push('the glide'); }
  const depth = c?.pitch?.lfo1; if (ok(depth) && depth) { d[AT.depth] = to(Math.min(1, Math.abs(depth)), 127); d[AT.speed] = to(c.lfo?.[0]?.rate ?? 0.4, 127); for (const i of upTo(VOICES)) if (d[AT.voice + i]) d[AT.lfo + i] = 1; r.approximated.push('the LFO on the pitch'); }
  if (c?.filter) r.dropped.push(`the filter (the ${NAME} has none)`);
  if (c?.amp?.env) r.dropped.push('the envelope of the level (its shape is set on the unit)');
  if (Object.values(c?.effects ?? {}).some((e) => e?.level)) r.dropped.push(`effects (the ${NAME} has none)`);
  return { data: d, report: tidy(r), choices: [] };
}

// ------------------------------------------------------------------ objects
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: A.SIZE, cols: 3, needs: 'cc', patchKinds: ['patch'], init: A.initSound, params, name: () => '',
  layout: ['LFO and arpeggiator', 'Tuning', 'Envelope and sequence', 'Noise', ...upTo(VOICES).map((i) => `Voice ${LETTER[i]}`)].map((group) => ({ group })),
  note: `Not over MIDI: the LFO, arpeggio and envelope shapes, note-follow and the sequence steps. Set these on the unit. Changes here are heard at once. The ${NAME} cannot send its sound, so this page shows what the editor sent last. To keep a sound: hold the data wheel until the lamps have counted down, turn it to the number and press it.`,
  sendParam: (p, _v, d, ctx) => A.changeMessages(d, p.offset, ch(ctx)),
  sendAll: { label: 'Send all', title: 'All values as the sound being played (not stored)', memory: false, build: (d, ctx) => A.soundMessages(d, ch(ctx)) },
  slots: {
    label: 'Presets', banks: upTo(8).map((b) => [b, `Bank ${b + 1}`]), count: 8, slotLabel: (_b, i) => `Preset ${i + 1}`, recallNeeds: 'pc',
    recall: (b, i, ctx) => [[0xc0 | ch(ctx), b * 8 + i]],
    note: () => 'The BANK lamp must be lit for the right preset: press the data wheel. With the PRESET lamp lit, preset 1 of banks 2 to 8 plays preset 8 of the bank before. The values of a preset cannot be read.',
  },
  actions: [
    { label: 'Start', title: 'The arpeggio and the sequence follow the MIDI clock (MIDI Start)', run: (api) => api.send([0xfa]) },
    { label: 'Stop', title: 'They run at their own speed again (MIDI Stop)', run: (api) => api.send([0xfc]) },
    { label: 'Init', title: 'Two voices, as a new preset of the unit', run: (api) => api.setData(A.initSound()) },
  ],
  toCommon, fromCommon,
};
const AS_IS = [A.KEEP, 'Leave as it is'];
const settings = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: A.SETTINGS_SIZE, cols: 2, notLive: true, needs: 'sysex', mainlib: false, init: A.initSettings, name: () => '',
  params: [
    { key: 'clock', label: 'Clock', group: 'Unit', offset: 0, size: 1, options: [AS_IS, [0, 'Atari (2 MHz)'], [1, 'ZX (1.77 MHz)'], [2, 'Legacy (500 kHz)']], help: 'The clock of the sound chips. ZX needs a unit of board revision B: on revision A it plays out of tune. Legacy sounds as firmware 3.' },
    { key: 'envType', label: 'Envelope speed', group: 'Unit', offset: 1, size: 1, options: [AS_IS, [0, 'Log / linear'], [1, 'Legacy table']], help: 'How the envelope speed knob works. Legacy table: as firmware 3.' },
    { key: 'channel', label: 'MIDI channel', group: 'Unit', offset: 2, size: 1, options: [AS_IS, [0, 'Channel 1']], help: 'The unit takes only channel 1 from here. Other channels: switch on holding SEQ (the fifth row button), turn the data wheel, switch off and on.' },
  ],
  note: `Firmware 4.4 or later. The ${NAME} stores these and restarts at once. They cannot be read.`,
  sendAll: { label: 'Send and restart', title: 'Stores the settings; the unit restarts', memory: true, question: () => `The ${NAME} stores these settings and restarts. The sound being played is lost if it is not stored. Send them?`, build: (d) => [A.settingsMessage(d)] },
  toSyx: null,
};

function describe(b) {
  if (!b?.length) return null;
  if (b[0] === 0xf0) {
    if (b[1] === A.AYMID) return b[2] === A.START ? 'AYMID: start' : b[2] === A.STOP ? 'AYMID: stop' : A.readFrame(b) ? `AYMID: ${A.readFrame(b).size} registers` : null;
    return A.isSettings(b) ? `${NAME} settings` : A.HEAD.every((x, i) => b[i] === x) ? `${NAME} message ${b[5]?.toString(16).toUpperCase()}h` : null;
  }
  if ((b[0] & 0xf0) !== 0xb0) return null;
  const d = A.initSound(); if (!A.takeCC(d, b[1], b[2])) return null;
  const p = params.find((x) => x.cc === b[1]); return p ? `${NAME} ${p.group}, ${p.label}` : b[1] === A.CC.noiseBoth ? `${NAME} noise of both chips` : null;
}
const isOwn = (b) => b?.[0] === 0xf0 && A.HEAD.every((x, i) => b[i] === x);
const def = {
  simulate,
  unitSetup: [
    { name: 'Firmware', value: '4.0 or later', where: 'the AY3 update of the maker', need: 'everything here. 4.4 or later: the Settings page.', required: true, more: 'Firmware 3 takes only some of the controllers.' },
    { name: 'MIDI channel', value: 'the one you choose above', where: '{power} Switch on holding SEQ, turn the data wheel, then switch off and on', need: 'everything here.', required: true, more: 'Channel 1 from the factory. With channel 1, channels 2 to 7 play one voice each, 8 plays all voices polyphonic, 9 to 14 play the noise of one voice.' },
    { name: 'BANK lamp', value: 'lit', where: 'Press the data wheel', need: 'preset 1 of banks 2 to 8.', more: 'With the PRESET lamp lit, the unit plays preset 8 of the bank before.' },
  ],
  coverage: `Edits every value the ${NAME} takes over MIDI: voices, volumes, tuning, noise, LFO, envelope and sequence switches. Plays its 64 presets, songs for its sound chips, and changes its clock. The ${NAME} has no MIDI OUT: nothing is read back.`,
  minGap: 5, linkNeeds: { reply: `a MIDI OUT, which the ${NAME} does not have` }, ports: { output: /\bay3\b/i },
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN, note: `The ${NAME} has a MIDI IN only: the editor sends, nothing comes back.` }),
  isOwn, recognise: () => false, describe,
  // songs and the settings of this page go out; the reset, board and calibration messages and firmware do not
  skipOnSend: (b) => (b[0] !== 0xf0 || A.isSong(b) || A.isSafeSettings(b) ? null : `not a song or settings message of the ${NAME}`),
  sendQuestion: (l) => (l.some(A.isSettings) ? `The ${NAME} stores these settings and restarts. Send them?` : null),
  deviceId: false, deviceIds: [FAMILY],
  pages: [{
    key: 'song', label: 'Song player', icon: '♫',
    view: (root, g) => {
      let v = null, gone = false;
      import('./twisted-electrons-ay3-song-page.js').then((m) => { if (!gone) v = m.songView(root, g); }).catch((err) => g.error(err, 'Song player page'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
  libraryItems: (l) => l.map((m, i) => ({ key: String(i), label: describe(m) ?? `Message ${i + 1}`, name: '', msgs: [m] })),
  objects: [sound, settings],
};
export default def;
export const _test = { sound, settings };
