// Arturia MiniBrute 2 and 2S: the values of their sequences and settings, by their program 1.0.18 (run in an emulator) and the words of
// their manuals. m: the model (arturia-minibrute2-def.js); m.s: the 2S.
import { P, STEPS, TIED, TYPE, RANGE, trackAt, stepAt, rangeOf } from './arturia-minibrute2-codec.js';

const upTo = (n) => Array.from({ length: n }, (_x, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]), OFF_ON = list(['off', 'on']), ON_7F = [[0, 'off'], [127, 'on']];
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${KEYS[n % 12]}${Math.floor(n / 12) - 2}`; // note 60 is C3 in its manual
export const DIVISIONS = ['1/4', '1/8', '1/16', '1/32', '1/4T', '1/8T', '1/16T', '1/32T'];
/** Steps in a quarter note. */
export const PER_QUARTER = [1, 2, 4, 8, 1.5, 3, 6, 12];
export const DIRECTIONS = ['forward', 'reverse', 'alternate', 'random'];
export const SCALES = ['Chromatic', 'Major', 'Minor', 'Dorian', 'Mixolydian', 'Harmonic Minor', 'Blues', 'User'];
export const TYPES = ['Pitch', 'Gate', 'Velocity / Pressure', 'Volt', 'Envelope', 'LFO'];
export const tempoOf = (d) => (d[0] << 8 | d[1]) / 100;
export const lengthOf = (d, t = 0) => d[trackAt('length', t)];
export const trackNames = (m) => (m.s ? ['Notes', 'Velo / Mod 1', 'Press / Mod 2'] : ['Notes', 'Velocity', 'Pressure']);
const SYNCED = ['8 bars', '4 bars', '2 bars', '1 bar', '1/2', '1/4', '1/8', '1/16', '1/32'];
/** 1-100 is 0.6-100 Hz; the steps between are the unit's own, so the number stays. */
const rate = (v) => (v === 0 ? 'hold' : SYNCED[v - 101] ?? String(v));
/** The value of a Mod step in the words of the track's type. */
const TEXT = [noteName, (v) => (v === TIED ? 'tied' : `${v}%`), String, (v) => `${v}%`, String, rate];
const SECOND = ['Slide', 'Repeats', 'Slide', 'Slide', 'Attack', 'Depth'];
const tempoFormat = { format: (v) => (v / 100).toFixed(2), parse: (text) => { const v = parseFloat(String(text).replace(',', '.')); return Number.isFinite(v) ? Math.round(v * 100) : null; } };

/** { params, sections, layout, info } of the sequence page. */
export function sequencePage(m) {
  const names = trackNames(m), it = m.one, PLAY = m.s ? 'Play' : 'Length and swing', stepsOf = (t) => `${names[t]} steps`, group = (t) => `${names[t]} track`;
  const extra = m.s ? '' : ' Not on its panel.';
  const track = (t) => {
    const p = (what, label, help, more) => ({ key: `${what}${t}`, label, group: group(t), section: `t${t}`, offset: trackAt(what, t), help, ...more });
    const type = () => ({
      ...p('type', 'Type', `What this track controls. A change keeps the steps, inside the range of the new type.${extra}`, { options: list(TYPES), control: 'list' }),
      set: (d, v) => { d[trackAt('type', t)] = v; [`value${t}`, `second${t}`].forEach((what, k) => { const l = RANGE[v][k]; for (let i = 0; i < STEPS; i++) d[stepAt(what, i)] = clamp(d[stepAt(what, i)], ...l); }); },
      get: (d) => d[trackAt('type', t)],
    });
    const forType = (n) => ({ dynamic: (d) => ({ hidden: d[trackAt('type', t)] !== n }) }), pitched = t ? forType(TYPE.pitch) : {};
    return [
      ...(t ? [type()] : []),
      p('length', 'Length', 'After how many steps it starts again', { min: 1, max: STEPS }),
      ...(m.s ? [p('division', 'Time division', 'How long a step is', { options: list(DIVISIONS), control: 'list' })] : []),
      p('direction', 'Direction', `The order of the steps.${extra}`, { options: list(DIRECTIONS), control: 'list' }),
      p('scale', 'Scale', `Other notes play as the nearest note of this scale.${extra}`, { options: list(m.s ? SCALES : SCALES.slice(0, 7)), control: 'list', ...pitched }),
      p('root', 'Root note', `The scale starts at this note.${extra}`, { min: 0, max: 127, format: noteName, control: 'number', ...pitched }),
      ...(t ? [p('volts', 'Voltage', 'The highest voltage of the track', { options: list(['1 V', '2 V', '5 V', '8 V']), control: 'list', ...forType(TYPE.volt) }),
        p('wave', 'LFO wave', 'The wave of the track\'s LFO', { options: list(['sine', 'triangle', 'saw up', 'saw down', 'square', 'sample and hold']), control: 'list', ...forType(TYPE.lfo) })] : []),
    ];
  };
  const steps = (t) => upTo(STEPS).flatMap((i) => {
    const p = (key, rest, plane, help, more) => ({ key: `t${t}.${key}${i}`, label: `Step ${i + 1}${rest}`, group: stepsOf(t), section: `t${t}`, offset: stepAt(plane, i), help, ...more });
    const on = p('on', '', `on${t}`, 'The step plays. Off is a rest', { options: OFF_ON, control: 'switch' });
    if (!t) return [on,
      p('note', ' note', 'note', 'The note of this step', { min: 24, max: 96, format: noteName, control: 'number' }),
      m.s ? p('gate', ' gate', 'gate', 'How long it sounds, in % of the step. 100 ties it to the next step', { min: 1, max: TIED, format: (v) => (v === TIED ? 'tie' : String(v)) })
        : p('gate', ' tie', 'gate', 'Tied to the next step: no new start of the envelopes', { options: OFF_ON, control: 'switch', get: (d) => +(d[stepAt('gate', i)] === TIED), set: (d, v) => { d[stepAt('gate', i)] = v ? TIED : 50; } }),
      p('slide', ' slide', 'slide', `How long the pitch takes to arrive.${extra}`, { min: 0, max: 100 }),
      p('repeat', ' repeat', 'repeat', `Times it plays within the step.${extra}`, { options: list(['1', '2', '3', '4'], 1), control: 'list' })];
    const typed = (k, format) => ({ min: 0, max: 127, dynamic: (d) => { const [min, max] = rangeOf(d, t)[k]; return { min, max, format: format(d[trackAt('type', t)]) }; } });
    return [on, p('value', ' value', `value${t}`, 'By the type of the track', typed(0, (n) => TEXT[n] ?? String)), p('second', ' second', `second${t}`, 'By the type of the track', typed(1, () => String))];
  });
  const values = `Value and Second by type: ${TYPES.map((n, k) => `${n}: ${['note', 'gate %', 'amount', 'level %', 'decay', 'rate (1-100: 0.6-100 Hz, then in time)'][k]}, ${SECOND[k].toLowerCase()}`).join('. ')}.`;
  const end = (t) => (d) => lengthOf(d, t);
  return {
    sections: [{ key: 'play', label: it }, ...names.map((label, t) => ({ key: `t${t}`, label }))],
    params: [
      ...(m.s ? [{ key: 'tempo', label: 'Tempo', group: PLAY, section: 'play', offset: 0, size: 2, min: 3000, max: 24000, ...tempoFormat, help: 'BPM, 30.00-240.00. Not used while Global tempo is on (Settings page)' }] : []),
      { key: 'length', label: 'Length', group: PLAY, section: 'play', offset: trackAt('length', 0), min: 1, max: STEPS, get: (d) => lengthOf(d), set: (d, v) => { for (let t = 0; t < 3; t++) d[trackAt('length', t)] = v; }, help: 'Steps: sets all three tracks' },
      { key: 'swing', label: 'Swing', group: PLAY, section: 'play', offset: P.swing, min: 50, max: 75, unit: '%', help: '50 is straight. Master swing on the Settings page says which notes move' },
      ...(m.s ? [] : [{ key: 'gateLength', label: 'Gate length', group: PLAY, section: 'play', offset: P.gateLength, options: list(['10%', '25%', '50%', '75%', '90%']), control: 'list', help: 'How long each note sounds, in % of a step' }]),
      ...[0, 1, 2].flatMap((t) => [...track(t), ...steps(t)]),
    ],
    layout: [{ group: PLAY, wide: true }, ...[0, 1, 2].flatMap((t) => [{ group: group(t), wide: true }, { group: stepsOf(t), wide: true }])],
    info: {
      ...(m.s ? {} : { [PLAY]: { note: 'Tempo and time division are on the panel of the MiniBrute 2, not in a sequence.' } }),
      [stepsOf(0)]: { note: `Each step sets whether a note plays, which one, ${m.s ? 'its gate' : 'a tie'}, slide and repeats. How hard it plays: the ${names[1]} steps.`, steps: { lanes: { '': 'Plays', note: 'Note', gate: 'Gate %', tie: 'Tie', slide: 'Slide', repeat: 'Repeat' }, end: end(0) } },
      ...Object.fromEntries([1, 2].map((t) => [stepsOf(t), { note: `Each step sets a value for this output${t === 1 ? '; the value is also how hard the note plays' : ''}. ${values}`, steps: { lanes: { '': 'Plays', value: 'Value', second: 'Second' }, end: end(t) } }])),
    },
  };
}
export const played = (d) => { let n = 0; for (let i = 0; i < lengthOf(d); i++) n += d[stepAt('on0', i)] & 1; return n; };
export const titleOf = (m) => (d) => { const n = played(d); return n ? `${lengthOf(d)} steps, ${n} note${n > 1 ? 's' : ''}${m.s ? `, ${tempoOf(d)} BPM` : ''}` : 'Empty'; };

// ------------------------------------------------------------------ settings: the offset is the number the unit gives the setting
export const S = { channel: 0x06, input: 0x07, sync: 0x20, instant: 0x23, fixed: 0x26, userScale: 0x29, globalTempo: 0x38, volts1: 0x46, transport: 0x60 };
const USER = 0x41;
const G = { midi: 'MIDI', keys: 'Keyboard', pads: 'Pads', seq: 'Sequencer', transpose: 'Transposition', cv: 'CV and gate', mod: 'Mod 1 and Mod 2 pitch', transport: 'Transport buttons', scale: 'User scale' };
export function settingsPage(m) {
  const s = m.s, them = `${m.one.toLowerCase()}s`, keys = s ? G.pads : G.keys, key = s ? 'Pads' : 'Keyboard';
  const channel = upTo(16).map((c) => [c, String(c + 1)]), channelUser = [[USER, 'as MIDI channel'], ...channel];
  const set = (n, id, label, group, help, more) => ({ key: id, label, group, offset: n, help, ...more });
  const pick = (n, id, label, group, help, options) => set(n, id, label, group, help, { options, control: 'list' });
  const sw = (n, id, label, group, help, options = OFF_ON) => set(n, id, label, group, help, { options, control: 'switch' });
  const num = (n, id, label, group, help, more) => set(n, id, label, group, help, { min: 0, max: 127, control: 'number', ...more }), NOTES = upTo(128).map((n) => [n, noteName(n)]), note = (n, id, label, group, help) => pick(n, id, label, group, help, NOTES);
  const PORTS = [[1, 'USB'], [2, 'MIDI'], [3, 'USB and MIDI']], CURVES = list(['logarithmic', 'linear', 'antilogarithmic']);
  const usesCc = (d) => ({ readOnly: d[S.transport] === 2 }), hz = (n) => ({ dynamic: (d) => ({ hidden: d[S.volts1 + n] !== 1 }) }), volt = (n) => ({ dynamic: (d) => ({ hidden: d[S.volts1 + n] === 1 }) });
  const params = [
    pick(S.channel, 'channel', 'MIDI channel', G.midi, `The channel of ${s ? 'pads' : 'keyboard'} and sequencer`, channel),
    pick(S.input, 'input', 'Input channel', G.midi, 'The channel it is played by', channelUser),
    sw(0x08, 'thru', 'MIDI Thru', G.midi, 'On: MIDI OUT repeats what comes in at MIDI IN'),
    pick(0x1b, 'keyPort', `${key} to`, G.midi, `Where the notes of the ${s ? 'pads' : 'keyboard'} go`, PORTS), pick(0x1c, 'seqPort', 'Sequencer to', G.midi, 'Where the notes of the sequencer go', PORTS),
    ...(s ? [pick(0x17, 'velCurve', 'Velocity curve', keys, 'How the pads answer to how hard you play', CURVES), pick(0x19, 'atCurve', 'Aftertouch curve', keys, 'How the pads answer to pressure', CURVES), sw(0x1a, 'poly', 'Poly aftertouch', keys, 'On: each pad sends its own pressure')]
      : [pick(0x18, 'atCurve', 'Aftertouch curve', keys, 'How the keys answer to pressure', CURVES), pick(0x13, 'wheelCh', 'Mod wheel channel', keys, 'The channel the wheel sends on', channelUser), num(0x14, 'wheelCc', 'Mod wheel controller', keys, 'The controller the wheel sends'),
        pick(0x15, 'bendCh', 'Pitch bend channel', keys, 'The channel the pitch wheel sends on', channelUser)]),
    sw(S.fixed, 'fixed', 'Fixed velocity', keys, 'On: every note plays equally hard'), set(0x27, 'fixedValue', 'Velocity', keys, 'The velocity of every note while Fixed velocity is on', { min: 0, max: 127, dynamic: (d) => ({ readOnly: !d[S.fixed] }) }),
    pick(S.sync, 'sync', 'Clock in / out', G.seq, 'Pulses at the SYNC sockets', list(['1 step (gate)', '1 step (clock)', '1 pulse (Korg)', '24 PPQ', '48 PPQ'])),
    sw(S.instant, 'instant', 'Instant change', G.seq, `On: a new ${m.one.toLowerCase()} starts at once. Off: at the end of the old one`),
    ...(s ? [pick(S.globalTempo, 'globalTempo', 'Global tempo', G.seq, `On: one tempo for all ${them}. Paused: a new tempo waits for a stop or pause`, list(['off', 'on', 'paused'])), sw(0x39, 'oneRoot', 'One root note', G.seq, 'On: a new root note counts for all three tracks. Not in its manual')]
      : [pick(0x3a, 'knob', 'Tempo knob', G.seq, 'Jump: at once. Hook: when it passes the old tempo', list(['jump', 'hook']))]),
    pick(0x22, 'taps', 'Tap tempo', G.seq, 'How many taps set the tempo', list(['2 taps', '3 taps', '4 taps'], 2)),
    pick(0x36, 'swing', 'Master swing', G.seq, 'The notes that Swing moves', list(['1/8', '1/16', '1/32'], 1)),
    pick(0x37, 'metronome', 'Metronome', G.seq, 'How often it clicks', list(['1/4', '1/8', '1/16', '1/32'])),
    pick(0x25, 'trPort', 'Input', G.transpose, `The input whose notes transpose ${them}`, PORTS), pick(0x21, 'trCh', 'Channel', G.transpose, 'The channel of those notes', channelUser), note(0x28, 'trCenter', 'Center note', G.transpose, 'This note does not transpose'),
    pick(0x4d, 'priority', 'Note priority', G.cv, 'Which of several held notes plays. First is not in its manual', list(['low', 'high', 'last', 'first'])),
    sw(0x4e, 'retrig', 'Envelope retrigger', G.cv, 'Off: a note played over another does not start the envelopes again', ON_7F),
    sw(0x54, 'lfo1', 'LFO 1 key retrigger', G.cv, 'On: a note starts LFO 1 again', ON_7F), sw(0x55, 'lfo2', 'LFO 2 key retrigger', G.cv, 'On: a note starts LFO 2 again', ON_7F),
    ...(s ? [set(0x50, 'bend', 'Pitch bend range', G.cv, 'For pitch bend that comes in, in semitones', { min: 1, max: 24, control: 'number' })] : []),
    set(0x52, 'velVolts', 'Velocity range', G.cv, 'The highest voltage of the velocity output', { min: 1, max: 10, unit: 'V' }), set(0x53, 'prVolts', 'Pressure range', G.cv, 'The highest voltage of the pressure output', { min: 1, max: 10, unit: 'V' }),
    note(0x45, 'base', 'V/Oct base note', G.cv, 'The reference note of the KBD output'),
    ...(s ? [0, 1].flatMap((n) => [pick(S.volts1 + n, `cv${n}`, `Mod ${n + 1} pitch`, G.mod, 'For a Mod track of the type Pitch', list(['V/Oct', 'Hz/V'])), { ...note(0x48 + n, `voct${n}`, `Mod ${n + 1} V/Oct base note`, G.mod, 'The reference note of V/Oct'), ...volt(n) },
      { ...note(0x4a + n, `hzv${n}`, `Mod ${n + 1} Hz/V base note`, G.mod, 'The reference note of Hz/V'), ...hz(n) }]) : []),
    pick(S.transport, 'transport', 'Sends', G.transport, 'What Play, Stop and Record send besides MIDI Start and Stop', [[1, 'MIDI CC'], [2, 'MMC'], [3, 'both']]),
    ...['Stop', 'Record', 'Play'].flatMap((name, i) => [pick(0x61 + i, `btCh${i}`, `${name} channel`, G.transport, `The channel of ${name}'s controller`, channelUser), num(0x64 + i, `btCc${i}`, `${name} controller`, G.transport, `The controller ${name} sends`)].map((p) => ({ ...p, dynamic: usesCc }))),
    ...(s ? KEYS.map((name, i) => sw(S.userScale + i, `scale${i}`, name, G.scale, `${name} is in the scale User`, ON_7F)) : []),
  ];
  return { params, layout: Object.values(G).filter((group) => params.some((p) => p.group === group)).map((group) => ({ group, ...(group === G.scale ? { wide: true } : {}) })), info: s ? { [G.scale]: { note: 'The notes of the scale User, counted from the root note.' } } : {} };
}
/** The settings of a new unit. */
export function initSettings() {
  const d = new Uint8Array(128);
  for (const [n, v] of [[S.input, USER], [0x13, USER], [0x14, 1], [0x15, USER], [0x1b, 3], [0x1c, 3], [S.sync, 1], [0x21, 14], [0x22, 3], [0x25, 1], [0x27, 100], [0x28, 60], [0x36, 2], [S.globalTempo, 1], [0x45, 24], [0x48, 24], [0x49, 24], [0x4a, 24], [0x4b, 24],
    [0x4d, 2], [0x4e, 127], [0x50, 2], [0x52, 5], [0x53, 5], [S.transport, 1], [0x61, USER], [0x62, USER], [0x63, USER], [0x64, 0x33], [0x65, 0x32], [0x66, 0x36]]) d[n] = v;
  d.fill(127, S.userScale, S.userScale + 12);
  return d;
}
