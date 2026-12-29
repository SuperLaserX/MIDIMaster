// The Moog moogerfoogers with MIDI: MF-104M Analog Delay, MF-105M MIDI MuRF, MF-108M Cluster Flux. Every controller of their manuals.
// They answer nothing, so the pages start from usual values. Their programs were not opened: fromDocs. See docs/devices/moog-moogerfooger.md.

import { liveTable, steps, SWITCH, CENTER, chan } from './cc-live.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';

const cc = (ctx, n, v = 127) => [0xb0 | chan(ctx), n, v], PCT = { format: (v) => `${Math.round((v / 16383) * 1000) / 10}%`, parse: (t) => { const m = /\d+(?:[.,]\d+)?/.exec(String(t)); return m ? Math.round((Number(m[0].replace(',', '.')) / 100) * 16383) : null; } };
const wide = (key, group, label, hi, def = 8192, more = {}) => ({ key, group, label, cc2: [hi, hi + 32], def, ...PCT, ...more });
const DIVISIONS = ['4 whole notes', '3 whole notes', '2 whole notes', 'Whole + dotted 1/2', 'Dotted whole', 'Whole + 1/4', 'Whole note', 'Dotted 1/2', 'Whole triplet', '1/2 note', 'Dotted 1/4', '1/2 triplet', '1/4 note', 'Dotted 1/8', '1/4 triplet', '1/8 note', 'Dotted 1/16', '1/8 triplet', '1/16 note', '1/16 triplet', '1/32 note', '1/32 triplet'];
const AT = [0, 6, 12, 18, 24, 30, 35, 41, 47, 53, 59, 64, 70, 76, 82, 88, 94, 99, 105, 111, 117, 123];
const WAVES = steps([0, 'Sine'], [16, 'Triangle'], [32, 'Square'], [48, 'Saw'], [64, 'Ramp'], [80, 'Random, stepped'], [96, 'Random, smoothed']);
const BEND = steps([0, 'Off'], [16, '2 semitones'], [32, '3 semitones'], [48, '4 semitones'], [64, '5 semitones'], [80, '7 semitones'], [96, '12 semitones'], [112, '24 semitones']);
const TIMES = steps([0, 'Normal'], [32, 'x2'], [64, 'x4'], [96, 'x8']);
const ON = { ...SWITCH, def: 64 };
const divisions = (n) => ({ cc: n, ...steps(...AT.map((v, i) => [v, DIVISIONS[i]])), def: 70, help: 'With the LFO on MIDI clock' });
const tap = (n) => ({ label: 'Tap tempo', title: 'Press it in time: each press is one tap', run: (api) => { api.send(cc(api.ctx, n)); } });
const NEVER_READ = 'MIDI cannot read the unit. A change sends that value alone and replaces the knob until you turn it.';

// ------------------------------------------------------------------ Head Library: the main controls as the shared model's effects
const lim = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
function translator(id, T, out, take) {
  return {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'effect', name: '', effects: out((k) => T.get(d, k)), extra: { family: id, model: id, data: Array.from(d), match: hashBytes(d) } }),
    fromCommon: (c) => {
      const r = emptyReport(), d = T.init(), x = c?.extra;
      if (x?.family === id && Array.isArray(x.data) && x.data.length === d.length) { d.set(x.data); r.mapped.push('every control (exact)'); return { data: d, report: r }; }
      const done = take((k, v) => T.set(d, k, v), c?.effects ?? {});
      if (done.length) r.mapped.push(...done); else r.dropped.push('No effect that this pedal has');
      for (const [k, e] of Object.entries(c?.effects ?? {})) if (e && !done.some((t) => t.toLowerCase().includes(k)) && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
      return { data: d, report: tidy(r) };
    },
  };
}
const setAll = (T) => ({ label: 'Send all', title: 'Sends every value of this page', memory: false, build: (d, ctx) => T.all(d, ctx) });
function pedal({ id, name, T, tr, setup, note = '', actions = [], groupInfo, midiNotes, coverage, neverCC, objects = [], simulate }) {
  return {
    coverage: `${coverage} Built from the manual, not checked with the unit's own program or on hardware. MIDI cannot read the unit.`,
    fromDocs: true, deviceId: false, identity: false,
    unitSetup: [{ name: 'MIDI channel', value: 'the channel selected here', need: 'everything this editor sends.', required: true, ...setup }],
    minGap: 2, recognise: () => false, isOwn: () => false, simulate: simulate ?? (() => T.simulate()), requests: [], ...(neverCC ? { neverCC } : {}),
    objects: [T.object({ key: 'panel', page: 'Panel', icon: '◆', label: 'Panel', note: `${NEVER_READ}${note}`, sendAll: setAll(T), actions: [{ label: 'Init', title: 'Usual values (not sent until you change something or press Send all)', run: (api) => api.setData(T.init()) }, ...actions], ...(groupInfo ? { groupInfo } : {}), ...tr }), ...objects],
    midiNotes,
  };
}
const BOTH = 'Hold TAP TEMPO and BYPASS, then change something here: the unit takes the channel';

// ------------------------------------------------------------------ MF-104M Analog Delay
const D = liveTable([
  { key: 'on', group: 'Delay', label: 'Effect', cc: 80, ...ON }, wide('time', 'Delay', 'Time', 12), wide('feedback', 'Delay', 'Feedback', 13, 4096), wide('mix', 'Delay', 'Mix', 14), wide('output', 'Delay', 'Output level', 7),
  { key: 'range', group: 'Delay', label: 'Range', cc: 86, ...steps([0, 'Long'], [64, 'Short']), help: '1 octave apart. The manual calls the values slow and fast' }, { key: 'multiplier', group: 'Delay', label: 'Time multiplier', cc: 87, ...TIMES, help: 'Above Normal the clock of the delay can be heard' },
  { key: 'dark', group: 'Delay', label: 'Filter', cc: 85, ...steps([0, 'Bright'], [64, 'Dark']), help: 'The filter only, not the range' }, wide('slew', 'Delay', 'Time slew rate', 5, 0),
  wide('rate', 'LFO', 'Rate', 15), wide('amount', 'LFO', 'Amount', 16, 0), { key: 'wave', group: 'LFO', label: 'Waveform', cc: 102, ...WAVES }, { key: 'division', group: 'LFO', label: 'Clock division', ...divisions(107) },
  { key: 'timesync', group: 'MIDI', label: 'Delay time on MIDI clock', cc: 89, ...ON }, { key: 'lfosync', group: 'MIDI', label: 'LFO on MIDI clock', cc: 108, ...ON }, { key: 'notereset', group: 'MIDI', label: 'Notes restart the LFO', cc: 109, ...SWITCH },
  { key: 'notes', group: 'MIDI', label: 'Notes set the time', cc: 113, ...steps([0, 'Off'], [42, 'Absolute'], [84, 'Relative']), help: 'Relative: note 60 leaves the time as it is, an octave up halves it' }, { key: 'spill', group: 'MIDI', label: 'Notes switch the input', cc: 110, ...SWITCH, help: 'Note on opens the delay, note off closes it; the echoes go on' },
  { key: 'bend', group: 'MIDI', label: 'Pitch bend', cc: 83, ...BEND, def: 32 }, { key: 'wheel', group: 'MIDI', label: 'Mod wheel sets the LFO amount', cc: 119, ...ON }, { key: 'led', group: 'MIDI', label: 'Time LED shows', cc: 117, ...steps([0, 'Time'], [64, 'MIDI']) },
]);
export const mf104m = pedal({
  id: 'moog-mf-104m', name: 'MF-104M', T: D,
  coverage: 'Edits every setting of the MF-104M that its manual lists for MIDI, live.',
  setup: { where: BOTH, more: 'It is channel 1 when the unit leaves the factory. The unit keeps the channel at power off.' },
  actions: [tap(114), { label: 'Restart the LFO', title: 'The LFO starts from the beginning of its wave', run: (api) => { api.send(cc(api.ctx, 105)); } }],
  midiNotes: ['Notes 0 to 90 set the delay time when Notes set the time is on.'],
  tr: translator('moog-mf-104m', D, (g) => ({ delay: { type: 'Delay, analog', time: g('time') / 16383, feedback: g('feedback') / 16383, level: g('on') ? g('mix') / 16383 : 0 }, ...(g('amount') ? { modulation: { type: 'Vibrato', rate: g('rate') / 16383, depth: g('amount') / 16383, level: 1 } } : {}) }), (set, fx) => {
    const done = [], { delay: e, modulation: m } = fx;
    if (e) { if (Number.isFinite(e.time)) set('time', lim(e.time) * 16383); else if (Number.isFinite(e.ms)) set('time', lim(e.ms / 800) * 16383); set('feedback', lim(e.feedback) * 12000); set('mix', lim(e.level) * 16383); done.push('Delay'); }
    if (m?.level) { set('rate', lim(m.rate ?? 0.5) * 16383); set('amount', lim(m.depth) * 6000); done.push('Modulation (of the delay time)'); }
    return done;
  }),
});

// ------------------------------------------------------------------ MF-108M Cluster Flux
const F = liveTable([
  { key: 'on', group: 'Flanger and chorus', label: 'Effect', cc: 91, ...ON }, { key: 'range', group: 'Flanger and chorus', label: 'Range', cc: 74, ...steps([0, 'Flange'], [64, 'Chorus']) },
  wide('time', 'Flanger and chorus', 'Delay time', 12), wide('feedback', 'Flanger and chorus', 'Feedback', 13, 8192, { format: (v) => `${v > 8192 ? '+' : ''}${Math.round(((v - 8192) / 8192) * 100)}%`, parse: (t) => { const m = /[+-]?\d+/.exec(t); return m ? Math.round(8192 + (Number(m[0]) / 100) * 8191) : null; }, help: 'Below the middle the feedback is negative, as on the knob' }), wide('mix', 'Flanger and chorus', 'Mix', 14), wide('output', 'Flanger and chorus', 'Output level', 7),
  wide('slew', 'Flanger and chorus', 'Delay time portamento', 5, 0, { help: '0 after every power on' }), { key: 'multiplier', group: 'Flanger and chorus', label: 'Time multiplier', cc: 75, ...TIMES, help: 'Above Normal the clock of the delay can be heard' },
  wide('rate', 'LFO', 'Rate', 15), wide('amount', 'LFO', 'Amount', 16), { key: 'wave', group: 'LFO', label: 'Waveform', cc: 70, ...WAVES }, { key: 'division', group: 'LFO', label: 'Clock division', ...divisions(71) },
  { key: 'sync', group: 'MIDI', label: 'LFO on MIDI clock', cc: 76, ...ON, help: 'On after every power on' }, { key: 'notereset', group: 'MIDI', label: 'Notes restart the LFO', cc: 73, ...SWITCH }, { key: 'notes', group: 'MIDI', label: 'Notes set the delay time', cc: 77, ...ON, help: 'On after every power on' }, { key: 'spill', group: 'MIDI', label: 'Notes switch the input', cc: 78, ...SWITCH, help: 'Note on opens the effect, note off closes it; what is in it goes on' },
  { key: 'bend', group: 'MIDI', label: 'Pitch bend', cc: 80, ...BEND, def: 32 }, { key: 'wheel', group: 'MIDI', label: 'Mod wheel sets the LFO amount', cc: 79, ...ON },
]);
export const mf108m = pedal({
  id: 'moog-mf-108m', name: 'MF-108M', T: F,
  coverage: 'Edits every setting of the MF-108M that its manual lists for MIDI, live.',
  setup: { where: BOTH, more: 'It is channel 1 when the unit leaves the factory. The unit keeps the channel at power off.' },
  actions: [tap(92), { label: 'Restart the LFO', title: 'The LFO starts from the beginning of its wave', run: (api) => { api.send(cc(api.ctx, 72)); } }],
  midiNotes: ['Notes 0 to 90 set the delay time when Notes set the delay time is on.'],
  tr: translator('moog-mf-108m', F, (g) => ({ modulation: { type: g('range') ? 'chorus' : 'flanger', rate: g('rate') / 16383, depth: g('amount') / 16383, feedback: Math.abs(g('feedback') - 8192) / 8192, level: g('on') ? g('mix') / 16383 : 0 } }), (set, fx) => {
    const m = fx.modulation; if (!m) return [];
    set('range', /flang/i.test(m.type || '') ? 0 : 64); set('rate', lim(m.rate ?? 0.5) * 16383); set('amount', lim(m.depth ?? 0.5) * 16383); if (Number.isFinite(m.feedback)) set('feedback', 8192 + lim(m.feedback) * 8191); set('mix', lim(m.level) * 16383); return ['Modulation'];
  }),
});

// ------------------------------------------------------------------ MF-105M MIDI MuRF
const BANDS = Array.from({ length: 8 }, (_, i) => i + 1);
const RATES = [[0, '4 whole notes'], [7, '3 whole notes'], [13, '2 whole notes'], [20, 'Dotted whole'], [26, 'Whole note'], [33, 'Dotted 1/2'], [39, 'Whole triplet'], [45, '1/2 note'], [52, 'Dotted 1/4'], [58, '1/2 triplet'], [65, '1/4 note'], [71, 'Dotted 1/8'], [77, '1/4 triplet'], [84, '1/8 note'], [90, 'Dotted 1/16'], [97, '1/16 note'], [103, 'Dotted 1/32'], [109, '1/32 note'], [116, 'Dotted 1/64'], [122, '1/64 note']];
const inClock = (v) => RATES.reduce((b, [n, t]) => (n <= v ? t : b), '');
export const PATTERNS = ['No Animation', 'Downward Staircase', 'Upward Cascade', 'DoubleX', 'Perpetual Motion', 'Stereo Pyramid', 'Double Dip', 'Inverted Rhythmicon', 'Prime Number Rhythmicon', 'Folded Rhythmicon', 'Breakbeat', 'Big Beat',
  'No Animation', 'Upward Staircase', 'Downward Cascade', 'Criss Cross', 'Brownian Motion', 'Random-like', 'Downward Band Expansion', 'Down and Up', 'Pulsar', 'Growing and Shrinking Band', 'Double Cascade', 'Rhythmicon'];
const G = liveTable([
  { key: 'on', group: 'Animation', label: 'Effect', cc: 87, ...ON }, { key: 'rate', group: 'Animation', label: 'Rate', cc: 9, def: 64, help: 'On MIDI clock it is a division: 65 to 70 is a quarter note', format: (v) => `${v} (${inClock(v)})`, parse: (t) => { const m = /^\s*(\d+)/.exec(t); return m ? Number(m[1]) : null; } },
  { key: 'envelope', group: 'Animation', label: 'Envelope', cc: 1, def: 64 }, { key: 'scale', group: 'Animation', label: 'Envelope scale', cc: 70, def: 64, help: 'Makes the envelope longer or shorter, with the same shape' }, { key: 'sync', group: 'Animation', label: 'Pattern on MIDI clock', cc: 89, ...ON }, { key: 'staccato', group: 'Animation', label: 'Staccato', cc: 68, ...SWITCH, help: 'Notes 48 to 60: the envelope ends with the note' },
  { key: 'drive', group: 'Panel', label: 'Drive', cc: 2, def: 40 }, { key: 'mix', group: 'Panel', label: 'Mix', cc: 8, def: 127 }, { key: 'output', group: 'Panel', label: 'Output', cc: 7, def: 100 },
  { key: 'voicing', group: 'Panel', label: 'Filters', cc: 86, ...steps([0, 'BASS'], [64, 'MIDS']), help: 'The pattern stays' }, { key: 'lfo', group: 'Panel', label: 'LFO', cc: 85, ...SWITCH }, { key: 'lforate', group: 'Panel', label: 'LFO rate / sweep', cc: 3, def: 64, help: 'With the LFO off it moves the frequencies of all filters' },
]);
const H = liveTable(BANDS.map((i) => ({ key: `band${i}`, group: 'Filters', label: String(i), cc: 19 + i, def: 127, control: 'fader' })));
export const mf105m = pedal({
  id: 'moog-mf-105m', name: 'MF-105M', T: G,
  coverage: 'Edits every setting of the MF-105M that its manual lists for MIDI, live, and selects its patterns. The format of the patterns is not in the manual, so they are not edited.',
  setup: { where: 'Hold bypass at power on, LFO and FREQ to the left: PATTERN 1 to 12 is the channel', more: 'It is channel 1 when the unit leaves the factory. The unit keeps the channel at power off.' },
  actions: [
    { label: 'Select a pattern...', title: 'Selects one of the 24 patterns. The FREQ switch stays', run: async (api) => {
      const f = await api.form('Select a pattern', [{ key: 'n', label: 'Pattern', type: 'select', value: '0', options: PATTERNS.map((t, i) => ({ value: String(i), label: `${i < 12 ? 'Bass' : 'Mids'} ${(i % 12) + 1}: ${t}` })) }], 'Select', 'The names are those of the factory patterns.');
      if (f) api.send([0xc0 | chan(api.ctx), Math.max(0, Math.min(23, Number(f.n) || 0))]);
    } },
    { label: 'Restart the pattern', title: 'The pattern starts again at step 1', run: (api) => { api.send(cc(api.ctx, 90)); } },
    { label: 'Next step', title: 'Stops the pattern clock and goes to the next step. Rate starts the clock again', run: (api) => { api.send([0x90 | chan(api.ctx), 108, 100]); api.send([0x80 | chan(api.ctx), 108, 0]); } },
  ],
  objects: [H.object({ key: 'bands', mainlib: false, page: 'Filters', icon: '≡', label: 'Filter levels', cols: 4, note: 'A change stops the pattern clock and sets the level of that filter, up to its slider. Rate on the Panel page starts the pattern again.', sendAll: setAll(H) })],
  simulate: () => { const a = G.simulate(), b = H.simulate(); return { state: { get data() { return a.state.data; }, bands: b.state }, handle(m) { b.handle(m); return a.handle(m); } }; },
  midiNotes: ['Program changes 0-23 select the patterns.', 'White keys from note 24 mute filters 1 to 8, from 48 trigger them, from 72 play them while held.', 'Note 65 starts the pattern again.'],
  tr: translator('moog-mf-105m', G, (g) => ({ filter: { type: 'Filter bank, animated', rate: g('rate') / 127, level: g('on') ? g('mix') / 127 : 0 } }), (set, fx) => { const m = fx.filter; if (!m) return []; set('rate', lim(m.rate ?? 0.5) * 127); set('mix', lim(m.level) * 127); return ['Filter']; }),
});
