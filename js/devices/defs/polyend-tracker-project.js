// Polyend Tracker, Tracker Mini, Tracker+: the pages of a project: its song, the settings, the mixer with the master effects, the MIDI
// instruments, the synthesizers (Mini and Tracker+) and the Performance mode. Names, lists, ranges and texts are the unit's; the places are in polyend-tracker-protocol.js.
import { noteName } from '../../core/ui/stepgrid.js';
import * as T from './polyend-tracker-data.js';
import * as X from './polyend-tracker-protocol.js';
import { byte, word, share, cut, knob, listed, inDb, number, nearest } from './polyend-tracker-instrument.js';

const { P, midiAt } = X, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), range = (n) => Array.from({ length: n }, (_, i) => i);
const onOff = listed(['Off', 'On']), mute = (at) => ({ ...byte(at), ...onOff, label: 'Mute' });

// ------------------------------------------------------------------ a new project, as the unit makes it
/** synths: with the three synthesizers and the names of 16 tracks (Mini and Tracker+). */
export function initProject(synths = false) {
  const d = new Uint8Array(X.PROJECT_SIZE), v = (o) => 0x110 + o; d.set([0x4d, 0x54, 0, 0, 1, 9, 2, 0xff, 0x11, 0x11, 0x11, 0x11, X.PROJECT_SIZE & 255, X.PROJECT_SIZE >> 8]); d[X.SONG] = 1;
  d[P.pattern] = 1; d[P.layout] = 11; d[P.root] = 24; X.set16(d, v(8), 8); d[P.feedback] = 50; X.set16(d, P.time, 500); X.set16(d, P.attack, 100); X.set32(d, P.release, 0x3f03126f); X.set32(d, P.threshold, 0x011075f8); X.setFloat(d, v(0x2c), 87.5);
  for (let k = 0; k < 8; k++) { X.set16(d, P.perfPattern + 2 * k, 1); X.setTextAt(d, P.trackNames + 21 * k, 9, `Track ${k + 1}`); d[P.volumes + k] = 86; }
  for (let k = 0; k < 12; k++) d[P.perfEffect + k] = k + 1; X.setFloat(d, P.tempo, 130); X.set16(d, P.length, 32);
  for (let k = 0; k < X.MIDI_INSTRUMENTS; k++) d.set([k, 127, 1, 5, 7, 11, 64, 128], midiAt(k));
  for (const at of [P.size, P.damping, P.predelay]) X.setFloat(d, at, 0.5); X.set32(d, P.diffusion, 0x3f2e147b); for (let k = 0; k < (synths ? 8 : 4); k++) X.setTextAt(d, P.midiNames + 8 * k, 8, `Midi ${k + 9}`);
  d[P.reverb] = d[P.delayVolume] = d[P.dry] = d[P.line] = 86; for (const at of [P.lineMute, P.lineReverbMute, P.lineDelayMute, P.antiAliasing, P.sends, P.headroom, P.saturation, P.snap]) d[at] = 1; d[P.divider] = 3; X.set16(d, P.delayFilter, 20000);
  if (synths) [3, 0, 2].forEach((model, k) => { const a = X.synthAt(k); X.setFloat(d, a + X.Y.gain, -9); X.set32(d, a + X.Y.voices, 1); X.set32(d, a + X.Y.model, model); X.setTextAt(d, a + X.Y.name, X.SYNTH_NAME, 'Init'); d.fill(0, a + X.Y.macros, a + X.Y.macros + 6); });
  X.setTextAt(d, P.path, 32, 'New project'); return d;
}

// ------------------------------------------------------------------ the song and the settings
const SOURCES = ['Line in', 'Radio', 'Mic LG', 'Mic HG']; // the unit's names: microphone with low and with high gain
const HZ = [115, 330, 990, 3000, 9900], PART = 32;
const songPart = (d) => Math.min(7, d[X.PROJECT_SIZE - 1]), slot = (d, s) => X.SONG + PART * songPart(d) + s; // the last byte of the CRC, written fresh on saving, holds the part shown
const patternText = (v) => (v ? String(v) : 'End');
export const SONG_GRID = {
  wide: true, note: 'The number of the pattern for each place of the song. The song ends at the first empty place.',
  pattern: ({ data: d, params }) => ({ length: PART, stepLabel: (i) => String(PART * songPart(d) + i + 1), lanes: [{ label: 'Pattern', kind: 'bar', steps: range(PART).map((s) => params.find((p) => p.key === `song${s}`)), min: 0, max: X.PATTERNS, zero: 0, height: 60, width: 5, show: (v) => (v ? String(v) : ''), parse: (t) => { const x = t.trim(); if (!x || x === '-' || x === '.') return 0; const n = number(x); return n == null ? null : clamp(Math.round(n), 0, X.PATTERNS); } }] }),
};
const flag = (at, bit) => ({ offset: at, size: 1, get: (d) => (d[at] >> bit) & 1, set: (d, v) => { d[at] = v ? d[at] | 1 << bit : d[at] & ~(1 << bit); } });
const plain = (key, label, group, ...how) => Object.assign({ key, label, group }, ...how);
const time = (min, max) => ({ min, max, control: 'knob', format: (v) => `${v} ms`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n), min, max); } });
const eq = (k) => ({ key: `eq${k}`, label: `${HZ[k]} Hz`, group: 'Equalizer', offset: P.eq + 4 * k, size: 4, get: (d) => clamp(Math.round(100 * X.float(d, P.eq + 4 * k)), -100, 100), set: (d, v) => X.setFloat(d, P.eq + 4 * k, v / 100), ...knob(-100, 100), format: (v) => `${(v * 0.12).toFixed(2)} dB`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n / 0.12), -100, 100); } });
const SONG_PARAMS = [
  plain('tempo', 'Tempo', 'Project', { offset: P.tempo, size: 4, min: 100, max: 4000, control: 'knob', get: (d) => Math.round(10 * X.float(d, P.tempo)), set: (d, v) => { if (Math.round(10 * X.float(d, P.tempo)) !== v) X.setFloat(d, P.tempo, v / 10); }, format: (v) => `${v / 10} BPM`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(10 * n), 100, 4000); } }),
  plain('pattern', 'Pattern', 'Project', byte(P.pattern), { control: 'list', options: range(X.PATTERNS).map((i) => [i + 1, `Pattern ${i + 1}`]), help: 'The pattern shown when the project opens' }), plain('newLength', 'Length of new patterns', 'Project', word(P.length), knob(1, 128, ' steps')), plain('editStep', 'Edit step', 'Project', byte(P.editStep), knob(0, 32), { help: 'How far the cursor moves after a note is entered' }), plain('divider', 'Pattern divider', 'Project', byte(P.divider), knob(0, 15), { format: (v) => `${v + 1} steps`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n) - 1, 0, 15); }, help: 'Every so many steps the pattern on the unit has a line of another colour' }),
  plain('scale', 'Scale', 'Scale', byte(P.scale), listed(T.SCALES), { control: 'list' }), plain('root', 'Root note', 'Scale', byte(P.root), { control: 'list', options: range(37).map((i) => [i, noteName(i + 12, { octave: 0 })]) }), plain('layout', 'Note layout', 'Scale', byte(P.layout), { control: 'list', options: range(12).map((i) => [i, String(i + 1)]), help: 'How many notes a row of pads is above the one before' }),
  { key: 'part', label: 'Places shown', group: 'Song', offset: X.PROJECT_SIZE - 1, size: 1, relayout: true, get: songPart, set: (d, v) => { d[X.PROJECT_SIZE - 1] = v; }, options: range(8).map((i) => [i, `${i * PART + 1} to ${Math.min(X.SONG_SLOTS, i * PART + PART)}`]) },
  ...range(PART).map((s) => ({ key: `song${s}`, label: `Place ${s + 1}`, group: 'Song', offset: X.SONG + s, size: 1, min: 0, max: X.PATTERNS, format: patternText, get: (d) => d[slot(d, s)], set: (d, v) => { if (slot(d, s) < X.SONG + X.SONG_SLOTS) d[slot(d, s)] = v; }, dynamic: (d) => ({ label: `Place ${PART * songPart(d) + s + 1}`, hidden: slot(d, s) >= X.SONG + X.SONG_SLOTS }) })),
];
// ------------------------------------------------------------------ the mixer and the master
const level = (at) => ({ ...byte(at), ...inDb(T.TRACK_DB) });
const MIXER_PARAMS = [
  ...range(8).flatMap((k) => [plain(`track${k}`, `Track ${k + 1}`, 'Tracks', level(P.volumes + k), { lineStart: k === 0 }), plain(`mute${k}`, `Mute ${k + 1}`, 'Mutes', byte(P.mutes + k), onOff)]),
  plain('dry', 'Dry mix', 'Mix', level(P.dry)), plain('dryMute', 'Mute dry mix', 'Mix', mute(P.dryMute), { label: 'Mute dry mix' }), plain('reverbLevel', 'Reverb', 'Mix', level(P.reverb)), plain('reverbMute', '', 'Mix', mute(P.reverbMute), { label: 'Mute reverb' }), plain('delayLevel', 'Delay', 'Mix', level(P.delayVolume)), plain('delayMute', '', 'Mix', mute(P.delayMute), { label: 'Mute delay' }),
  plain('line', 'Line in', 'Line in', level(P.line)), plain('lineMute', '', 'Line in', mute(P.lineMute), { label: 'Mute line in' }), plain('lineReverb', 'Reverb send', 'Line in', byte(P.lineReverb), inDb(T.SEND_DB)), plain('lineReverbMute', '', 'Line in', mute(P.lineReverbMute), { label: 'Mute its reverb' }), plain('lineDelay', 'Delay send', 'Line in', byte(P.lineDelay), inDb(T.SEND_DB)), plain('lineDelayMute', '', 'Line in', mute(P.lineDelayMute), { label: 'Mute its delay' }),
  plain('size', 'Size', 'Reverb', cut(P.size)), plain('damping', 'Damping', 'Reverb', cut(P.damping)), plain('predelay', 'Predelay', 'Reverb', cut(P.predelay)), plain('diffusion', 'Diffusion', 'Reverb', { ...cut(P.diffusion, 1, 85), format: (v) => String(Math.trunc((v * 100) / 85)), parse: (t) => { const n = number(t); return n == null ? null : Math.max(0, Math.min(85, Math.ceil(n * 0.85))); } }),
  plain('feedback', 'Feedback', 'Delay', byte(P.feedback), knob(0, 100)), plain('sync', 'Sync', 'Delay', flag(P.delay, 6), onOff, { relayout: true, help: 'On: its time follows the tempo' }), plain('time', 'Time', 'Delay', word(P.time), time(1, 3000), { dynamic: (d) => (d[P.delay] & 64 ? { hidden: true } : {}) }),
  plain('rateSync', 'Rate', 'Delay', { offset: P.delay, size: 1, get: (d) => Math.min(18, d[P.delay] & 63), set: (d, v) => { d[P.delay] = (d[P.delay] & 0xc0) | v; } }, listed(T.DELAY_RATES), { control: 'list', help: 'In steps', dynamic: (d) => (d[P.delay] & 64 ? {} : { hidden: true }) }), plain('pingPong', 'Ping pong', 'Delay', flag(P.delay, 7), onOff), plain('delayFilter', 'Filter', 'Delay', word(P.delayFilter), knob(100, 20000, ' Hz')),
  ...range(5).map(eq), plain('bass', 'Bass boost', 'Master', byte(P.bass), knob(0, 100)), plain('space', 'Space', 'Master', byte(P.space), knob(0, 100)), plain('saturation', 'Saturation', 'Master', byte(P.saturation), listed(T.SATURATION), { control: 'list' }),
  plain('attack', 'Attack', 'Limiter', word(P.attack), time(1, 1000)), plain('release', 'Release', 'Limiter', { offset: P.release, size: 4, get: (d) => Math.round(X.float(d, P.release)), set: (d, v) => { if (Math.round(X.float(d, P.release)) !== v) X.setFloat(d, P.release, v); } }, time(0, 5000)),
  plain('threshold', 'Threshold', 'Limiter', { offset: P.threshold, size: 2, ...inDb(T.THRESHOLD_DB), get: (d) => clamp(Math.floor((100 * (X.u16(d, P.threshold) & 0x7fff)) / 32767), 0, 100), set: (d, v) => { if (Math.floor((100 * X.u16(d, P.threshold)) / 32767) !== v) X.set16(d, P.threshold, Math.ceil((v * 32767) / 100)); } }), plain('sidechain', 'Sidechain', 'Limiter', byte(P.sidechain), listed(['Disable', ...range(8).map((i) => `Track ${i + 1}`), 'Line in L', 'Line in R']), { control: 'list' }), plain('limiter', 'Limiter mode', 'Limiter', byte(P.limiter), listed(['Subtle', 'Extreme'])),
  plain('source', 'Source', 'Recorder', byte(P.source), listed(SOURCES), { control: 'list' }), ...SOURCES.map((n, k) => plain(`gain${k}`, `Gain, ${n}`, 'Recorder', byte(P.sourceGains[k]), knob(0, 100))), plain('monitor', 'Monitor', 'Recorder', byte(P.monitor), onOff),
  plain('radio', 'Radio frequency', 'Recorder', { offset: P.radio, size: 4, min: 760, max: 1080, control: 'knob', get: (d) => clamp(Math.round(10 * X.float(d, P.radio)), 760, 1080), set: (d, v) => { if (Math.round(10 * X.float(d, P.radio)) !== v) X.setFloat(d, P.radio, v / 10); }, format: (v) => `${(v / 10).toFixed(1)} MHz`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(10 * n), 760, 1080); } }),
  plain('sends', 'Sends', 'Sound engine', byte(P.sends), listed(['Pre-fader', 'Post-fader'])), plain('antiAliasing', 'Anti-aliasing', 'Sound engine', byte(P.antiAliasing), onOff), plain('headroom', 'Extra headroom', 'Sound engine', byte(P.headroom), onOff), plain('snap', 'Snap to zero crossing', 'Sound engine', byte(P.snap), onOff),
].map((p) => ({ section: 'mixer', ...p }));
// ------------------------------------------------------------------ the MIDI instruments
const MIDI_PARAMS = range(X.MIDI_INSTRUMENTS).flatMap((k) => [
  plain(`m${k}velocity`, 'Velocity', `MIDI ${k + 1}`, byte(midiAt(k) + 1), knob(0, 127)), ...range(6).map((c) => plain(`m${k}cc${c}`, `CC ${'ABCDEF'[c]}`, `MIDI ${k + 1}`, byte(midiAt(k) + 2 + c), listed(T.CCS), { control: 'list', help: `What the effect ${'abcdef'[c]} - CC ${'ABCDEF'[c]} of a step sends` })),
]).map((p) => ({ section: 'midi', ...p }));
// ------------------------------------------------------------------ the Performance mode
const IN_PROJECT = { pattern: P.perfPattern, effect: P.perfEffect, values: P.perfValues, slot: P.perfSlot, on: P.perfOn };
/** at: where they are; the Mini and the Tracker+ have a second set in the settings of the unit (polyend-tracker-config.js). */
export const performance = (effects, at = IN_PROJECT) => {
  const effectOf = (d, k) => effects[d[at.effect + k] - 1] ?? null, s16 = (o) => ({ offset: o, size: 2, get: (d) => (X.u16(d, o) << 16) >> 16, set: (d, v) => X.set16(d, o, v & 0xffff) });
  return [
    ...range(8).flatMap((k) => [plain(`on${k}`, `Track ${k + 1}`, 'Tracks played', byte(at.on + k), onOff), plain(`pat${k}`, `Pattern ${k + 1}`, 'Patterns', word(at.pattern + 2 * k), { label: `Track ${k + 1}`, control: 'list', options: range(X.PATTERNS).map((i) => [i + 1, `Pattern ${i + 1}`]) })]),
    ...range(12).flatMap((k) => { const group = `Place ${k + 1}`, a = at.values + 8 * k; return [
      plain(`fx${k}`, 'Effect', group, byte(at.effect + k), { control: 'list', relayout: true, options: [[0, 'None'], ...effects.map((x, i) => [i + 1, x[0]])], set: (d, v) => { if (d[at.effect + k] === v) return; d[at.effect + k] = v; for (let j = 0; j < 4; j++) X.set16(d, a + 2 * j, 0); } }),
      plain(`now${k}`, 'Value chosen', group, byte(at.slot + k), { options: [[0, 'None'], [1, '1'], [2, '2'], [3, '3']], dynamic: (d) => (effectOf(d, k) ? {} : { hidden: true }) }),
      ...[1, 2, 3].map((j) => plain(`fx${k}v${j}`, `Value ${j}`, group, s16(a + 2 * j), { min: -255, max: 255, control: 'knob', dynamic: (d) => { const e = effectOf(d, k); return !e ? { hidden: true } : e[3] ? { control: 'list', options: e[3].map((t, i) => [i, t]) } : { min: e[1], max: e[2], bipolar: true, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n), e[1], e[2]); } }; } })),
    ]; }),
  ].map((p) => ({ section: 'performance', ...p }));
};
// ------------------------------------------------------------------ the synthesizers
const real = (at, step, how) => ({ offset: at, size: 4, ...how, get: (d) => clamp(Math.round(X.float(d, at) * step), how.min, how.max), set: (d, v) => { if (Math.round(X.float(d, at) * step) !== v) X.setFloat(d, at, v / step); } });
const SYNTH_PARAMS = range(X.SYNTHS).flatMap((k) => {
  const a = X.synthAt(k), { Y } = X, group = `Synth ${k + 1}`; return [
    plain(`syn${k}model`, 'Engine', group, { offset: a + Y.model, size: 4, get: (d) => X.u32(d, a + Y.model), set: (d, v) => X.set32(d, a + Y.model, v) }, listed(X.MODELS), { help: 'It belongs to the patch: change both with Use in a project on the Patch page' }),
    plain(`syn${k}voices`, 'Polyphony', group, { offset: a + Y.voices, size: 4, get: (d) => X.u32(d, a + Y.voices), set: (d, v) => X.set32(d, a + Y.voices, v) }, { ...knob(0, 8), format: (v) => (v ? String(v) : 'Off'), help: 'The three synths have 8 voices together' }),
    plain(`syn${k}gain`, 'Gain', group, real(a + Y.gain, 2, { min: -192, max: 24, control: 'knob', format: (v) => `${(v / 2).toFixed(2)} dB`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(2 * n), -192, 24); } })), plain(`syn${k}pan`, 'Panning', group, real(a + Y.panning, 1, { ...knob(-100, 100), bipolar: true })),
    plain(`syn${k}reverb`, 'Reverb send', group, real(a + Y.reverb, 1, inDb(T.SEND_DB))), plain(`syn${k}delay`, 'Delay send', group, real(a + Y.delay, 1, inDb(T.SEND_DB))),
    ...range(6).map((m) => plain(`syn${k}macro${m}`, `Macro ${m + 1}`, group, byte(a + Y.macros + m), knob(0, 127), { lineStart: m === 0, help: 'Where the macro of the patch stands. 63 is the middle of a bipolar one' })),
  ];
}).map((p) => ({ section: 'synths', ...p }));

export const PROJECT_INFO = { Song: SONG_GRID, Tracks: { wide: true }, Mutes: { wide: true } };
const NAME_CHARS = (c) => c > 31 && c < 127;
/** effects: the list of the Performance mode; synths: the unit has the three synthesizers. */
export function projectPage({ effects = T.PERFORMANCE, synths = false } = {}) {
  const params = [...SONG_PARAMS.map((p) => ({ section: 'song', ...p })), ...MIXER_PARAMS, ...MIDI_PARAMS, ...(synths ? SYNTH_PARAMS : []), ...performance(effects)];
  const sections = [{ key: 'song', label: 'Song, settings' }, { key: 'mixer', label: 'Mixer, effects' }, { key: 'midi', label: 'MIDI instruments' }, ...(synths ? [{ key: 'synths', label: 'Synths' }] : []), { key: 'performance', label: 'Performance' }];
  const layout = ['Project', 'Scale', 'Song', 'Tracks', 'Mutes', 'Mix', 'Line in', 'Reverb', 'Delay', 'Equalizer', 'Master', 'Limiter', 'Recorder', 'Sound engine', ...range(X.MIDI_INSTRUMENTS).map((k) => `MIDI ${k + 1}`), ...(synths ? range(X.SYNTHS).map((k) => `Synth ${k + 1}`) : []), 'Tracks played', 'Patterns', ...range(12).map((k) => `Place ${k + 1}`)].map((group) => ({ group }));
  const names = [...range(8).map((k) => ({ at: P.trackNames + 21 * k, n: 21, label: `Track ${k + 1}` })), ...range(synths ? 8 : 4).map((k) => ({ at: P.midiNames + 8 * k, n: 8, label: `Track ${k + 9}` })), ...(synths ? range(X.SYNTHS).map((k) => ({ at: X.synthAt(k) + X.Y.name, n: X.SYNTH_NAME, label: `Synth ${k + 1}`, section: 'synths', card: 'Patch names' })) : [])]
    .map(({ at, n, label, section = 'song', card = 'Track names' }) => ({ label, length: n - 1, chars: NAME_CHARS, help: `Up to ${n - 1} characters`, section, card, get: (d) => X.textAt(d, at, n), set: (d, t) => { X.setTextAt(d, at, n, t); return d; } }));
  return { params, sections, layout, names };
}
export const { params: PROJECT_PARAMS, sections: PROJECT_SECTIONS, layout: PROJECT_LAYOUT, names: PROJECT_NAMES } = projectPage();

// ------------------------------------------------------------------ the controllers for the mixer
const MIXER_CC = Object.fromEntries([...range(8).map((k) => [`track${k}`, 71 + k]), ['delayLevel', 79], ['reverbLevel', 80], ['dry', 81], ['line', 82]]), OF_100 = (v) => Math.trunc((v * 100) / 127);
export const mixerMessages = (d, keys = Object.keys(MIXER_CC), channel = 0) => keys.filter((k) => k in MIXER_CC).map((k) => Uint8Array.of(0xb0 | channel, MIXER_CC[k], nearest(OF_100, PROJECT_PARAMS.find((p) => p.key === k).get(d))));
/** What the check tool compares with the unit's pages: [parameter, the function that writes its text]. */
const ms = (t) => t.replace(' s', 's');
export const TEXT_CHECKS = [['delayFilter', 0x38f18], ['time', 0x38e74], ['feedback', 0x38e08], ['size', 0x377f0], ['damping', 0x37874], ['predelay', 0x378f8], ['diffusion', 0x3797c], ['threshold', 0x37b1c], ['saturation', 0x387f0], ['bass', 0x3883c], ['space', 0x38894], ['attack', 0x37a04, (t) => `${(Number.parseInt(t, 10) / 1000).toFixed(3)}s`], ['release', 0x37a88, (t) => `${(Number.parseInt(t, 10) / 1000).toFixed(3)}s`]].map(([a, b, c]) => [a, b, c ?? ms]);
