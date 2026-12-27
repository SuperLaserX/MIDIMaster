// The controls of the Elektron Analog Heat editor, in the order of the unit's own pages. Values: elektron-heat-data.js.
import * as M from './elektron-heat-data.js';

const list = (names, from = 0) => names.map((n, i) => [i + from, n]);
const OFF_ON = list(['Off', 'On']);
// ------------------------------------------------------------------ the preset
export const CIRCUITS = ['Clean Boost (CB)', 'Saturation (SA)', 'Enhancement (EN)', 'Mid Drive (MD)', 'Rough Crunch (RC)', 'Classic Dist (CD)', 'Round Fuzz (RF)', 'High Gain (HG)'];
export const FILTERS = ['Low pass 2 (LP2)', 'Low pass 1 (LP1)', 'Band pass (BP)', 'High pass 1 (HP1)', 'High pass 2 (HP2)', 'Band stop (BS)', 'Peak (PK)'];
export const ENV_MODES = ['Attack, hold, release (AR)', 'Attack, decay (AD)', 'Follower (FLW)'], SENSITIVITIES = 42;
export const LFO_WAVES = ['Triangle (TRI)', 'Sine (SIN)', 'Square (SQR)', 'Saw (SAW)', 'Exponential (EXP)', 'Ramp (RAMP)', 'Random (RND)'];
export const LFO_MODES = ['Free (FREE)', 'Trig (TRIG)', 'Hold (HOLD)', 'One (ONE)', 'Half (HALF)'];
const TIMES = ['1', '2', '4', '8', '16', '32', '64', '128', '256', '512', '1k', '2k'];
export const LFO_MULTS = [...TIMES.map((t) => `BPM ×${t}`), ...TIMES.map((t) => `${t} (own tempo)`)];
const X = Object.fromEntries(M.VALUES.map((x) => [x.key, x]));

/** One value of the preset as a control. Values with hundredths move in steps of two: the unit's controllers carry no finer part. */
function control(key, label, group, more = {}) {
  const x = X[key], unit = x.lsb ? 2 : x.step, off = x.signed ? 0x4000 / x.step : 0;
  return {
    key, label, group, offset: x.at, size: 2, min: 0, max: Math.floor(x.max / unit), value: x, control: 'knob',
    get: (d) => Math.floor(M.raw(d, x) / unit), set: (d, v) => M.put(d, x, v * unit),
    format: (v) => { const t = M.shown(x, v * unit); return x.signed && !/^-/.test(t) && Number(t) ? `+${t}` : t; },
    parse: (t) => { const n = parseFloat(String(t).replace(/^\+/, '')); return Number.isFinite(n) ? Math.max(0, Math.min(Math.floor(x.max / unit), Math.round(((n + off) * x.step) / unit))) : null; },
    ...(x.signed ? { center: 0x4000 / unit } : {}), ...more,
  };
}
const choice = (key, label, group, names, more = {}) => ({ key, label, group, offset: X[key].at, size: 2, min: 0, max: names.length - 1, value: X[key], options: list(names), control: 'list', get: (d) => M.raw(d, X[key]) >> 8, set: (d, v) => M.put(d, X[key], v << 8), ...more });
const dest = (key, label, group, ids) => ({ key, label, group, offset: X[key].at, size: 2, min: 0, max: 38, value: X[key], options: ids.map((n) => [n, M.DESTS[n]]), control: 'list', get: (d) => M.raw(d, X[key]) >> 8, set: (d, v) => M.put(d, X[key], v << 8) });
const high = (d, x) => M.raw(d, x) >> 8;
const G = { amp: 'Amp', filter: 'Filter', eq: 'Equalizer', env: 'Envelope', envTo: 'Envelope destinations', lfo: 'LFO', lfoTo: 'LFO destinations', a: 'Control In A', b: 'Control In B', gate: 'Noise gate' };

export const SOUND = [
  choice('circuit', 'Circuit', G.amp, CIRCUITS, { help: 'The big knob of the unit: the kind of distortion.' }),
  control('drive', 'Drive', G.amp), control('wet', 'Wet level', G.amp, { help: 'The level of the distorted signal.' }), control('mix', 'Dry/wet', G.amp), control('volume', 'Preset volume', G.amp),
  { key: 'filterOn', label: 'Filter', group: G.filter, offset: X.filterType.at, size: 1, min: 0, max: 1, value: X.filterType, options: OFF_ON, control: 'switch', get: (d) => high(d, X.filterType) & 1, set: (d, v) => M.put(d, X.filterType, ((high(d, X.filterType) & 0xfe) | v) << 8) },
  { key: 'filterType', label: 'Type', group: G.filter, offset: X.filterType.at, size: 1, min: 0, max: 6, value: X.filterType, options: list(FILTERS), control: 'list', get: (d) => high(d, X.filterType) >> 1, set: (d, v) => M.put(d, X.filterType, ((v << 1) | (high(d, X.filterType) & 1)) << 8) },
  control('freq', 'Frequency', G.filter), control('reso', 'Resonance', G.filter), control('filterEnv', 'Envelope', G.filter, { help: 'How far the envelope moves the frequency.' }), control('filterLfo', 'LFO', G.filter, { help: 'How far the LFO moves the frequency.' }),
  control('freqPan', 'Frequency pan', G.filter, { help: 'FRQPAN: the left and right filters apart.' }), control('dirt', 'Dirt', G.filter),
  control('eqLow', 'Low', G.eq), control('eqHigh', 'High', G.eq),
  { key: 'envMode', label: 'Mode', group: G.env, offset: X.envMode.at, size: 1, min: 0, max: 2, value: X.envMode, options: list(ENV_MODES), control: 'list', help: 'Follower: the envelope follows the level of the input.', get: (d) => Math.floor(high(d, X.envMode) / SENSITIVITIES), set: (d, v) => M.put(d, X.envMode, (v * SENSITIVITIES + (high(d, X.envMode) % SENSITIVITIES)) << 8) },
  { key: 'envSens', label: 'Sensitivity', group: G.env, offset: X.envMode.at, size: 1, min: 0, max: SENSITIVITIES - 1, value: X.envMode, control: 'knob', help: 'The number in the MODE box on the display. Higher: softer input is enough.', get: (d) => high(d, X.envMode) % SENSITIVITIES, set: (d, v) => M.put(d, X.envMode, (Math.floor(high(d, X.envMode) / SENSITIVITIES) * SENSITIVITIES + v) << 8), format: (v) => `+${(v * 1.5).toFixed(1)}`, parse: (t) => { const n = parseFloat(String(t).replace('+', '')); return Number.isFinite(n) ? Math.max(0, Math.min(SENSITIVITIES - 1, Math.round(n / 1.5))) : null; } },
  control('attack', 'Attack', G.env), control('release', 'Release', G.env), control('trigLevel', 'Trig level', G.env, { help: 'The input level that starts the envelope.' }), control('base', 'Base', G.env, { help: 'With Width: the band of the input that moves the envelope.' }), control('width', 'Width', G.env),
  dest('envDest1', 'Destination 1', G.envTo, M.ENV_DESTS), control('envDepth1', 'Depth 1', G.envTo), dest('envDest2', 'Destination 2', G.envTo, M.ENV_DESTS), control('envDepth2', 'Depth 2', G.envTo),
  control('lfoSpeed', 'Speed', G.lfo), choice('lfoMult', 'Multiplier', G.lfo, LFO_MULTS, { help: 'BPM: with the tempo. The others keep their speed at every tempo.' }), choice('lfoWave', 'Wave', G.lfo, LFO_WAVES), control('lfoStart', 'Start', G.lfo, { help: 'Where in the wave it starts.' }), control('lfoFade', 'Fade', G.lfo, { help: 'Below 0: in. Above 0: out.' }), choice('lfoMode', 'Mode', G.lfo, LFO_MODES, { help: 'Free: runs on. Trig: starts again. Hold: keeps one value. One, Half: stops after one or half a turn.' }),
  dest('lfoDest1', 'Destination 1', G.lfoTo, M.LFO_DESTS), control('lfoDepth1', 'Depth 1', G.lfoTo), dest('lfoDest2', 'Destination 2', G.lfoTo, M.LFO_DESTS), control('lfoDepth2', 'Depth 2', G.lfoTo),
  ...['A', 'B'].flatMap((p) => { const g = G[p.toLowerCase()]; return [dest(`cv${p}Dest`, 'CV destination', g, M.CONTROL_DESTS), control(`cv${p}Depth`, 'CV depth', g), dest(`expr${p}Dest`, 'Pedal destination', g, M.CONTROL_DESTS), control(`expr${p}Depth`, 'Pedal depth', g)]; }),
  control('gateThreshold', 'Threshold', G.gate), control('gateHold', 'Hold', G.gate), control('gateRelease', 'Release', G.gate), control('gateRange', 'Range', G.gate),
];
export const SOUND_LAYOUT = Object.values(G).map((group) => ({ group }));
export const SOUND_INFO = {
  [G.a]: { note: 'What a signal in the CONTROL IN A socket moves: a control voltage (CV) or an expression pedal.' }, [G.b]: { note: 'The same for the CONTROL IN B socket.' },
  [G.gate]: { note: 'Every preset has these four values, but the unit has no page for them. A change sends the whole preset.', envelope: false },
};

// ------------------------------------------------------------------ the settings
const S = Object.fromEntries(M.SETTINGS.map((x) => [x.key, x]));
const set = (key, label, group, more = {}) => { const x = S[key]; return { key, label, group, offset: x.at, size: x.bytes, min: x.min, max: x.max, get: (d) => M.setting(d, x), set: (d, v) => M.putSetting(d, x, v), ...(more.options ? { control: 'list' } : { options: OFF_ON, control: 'switch' }), ...more }; };
const from = (names, first = 0) => ({ options: list(names, first) });
const volts = (key, label, group, more) => set(key, label, group, { options: undefined, control: 'knob', format: (v) => `${(v / 1000).toFixed(3)} V`, parse: (t) => { const n = parseFloat(String(t).replace('+', '')); return Number.isFinite(n) ? Math.max(S[key].min, Math.min(S[key].max, Math.round(n * 1000))) : null; }, ...more });
const GAIN = ['0dB', '+6dB', '+12dB', '+18dB', '+24dB', '+30dB'], PORTS = ['NONE', 'MIDI', 'USB', 'MIDI+USB'], PORT_FUNC = ['MIDI', 'DIN24', 'DIN48'];
const socket = (p) => {
  const g = `Control In ${p}`, shownIn = (n) => ({ dynamic: (d) => ({ hidden: M.setting(d, S[`mode${p}`]) !== n }) });
  return [
    set(`mode${p}`, 'Control mode', g, { ...from(['OFF', 'CV', 'EXPR', 'FOOTSW']), relayout: true }),
    volts(`cvZero${p}`, 'CV zero level', g, shownIn(1)), volts(`cvMax${p}`, 'CV max level', g, shownIn(1)),
    volts(`exprUp${p}`, 'Pedal up', g, { ...shownIn(2), help: 'The unit learns it: EXPRESSION LEARN.' }), volts(`exprDown${p}`, 'Pedal down', g, { ...shownIn(2), help: 'Exchange up and down to reverse the pedal.' }),
    set(`footDest${p}`, 'Footswitch does', g, { ...from(['OFF', 'TEMPO', 'ACTIVE', 'PRESET +', 'PRESET -', 'ENV TRIG']), ...shownIn(3) }), volts(`footUp${p}`, 'Switch up', g, { ...shownIn(3), help: 'The unit learns it: FOOTSWITCH LEARN.' }), volts(`footDown${p}`, 'Switch down', g, { ...shownIn(3), help: 'Exchange up and down to reverse the switch.' }),
  ];
};
const HIDDEN = 'Not in the menus of the unit.';
export const SETTINGS = [
  set('active', 'Effect active', 'Now', { help: 'The ACTIVE key.' }), set('slot', 'Preset in use', 'Now', { options: [[-1, '---'], ...Array.from({ length: M.SLOTS }, (_, i) => [i, String(i + 1).padStart(3, '0')])], help: 'Only its number: the sound playing stays.' }),
  set('tempo', 'Internal tempo', 'Options', { options: undefined, control: 'knob', format: (v) => (v / 120).toFixed(1), parse: (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.max(3600, Math.min(36000, Math.round(n * 120))) : null; } }),
  set('atStart', 'Active at start', 'Options'), set('knobMode', 'Knob mode', 'Options', from(['CATCH', 'JUMP'])), set('sensitivity', 'Input sensitivity', 'Options', from(['LOW', 'MEDIUM', 'HIGH', 'MAX'])),
  set('gateMode', 'Noise gate', 'Options', { ...from(['MONO', 'STEREO']), help: HIDDEN }), set('channels', 'Effect on channels', 'Options', { ...from(['L+R', 'L', 'R']), help: HIDDEN }),
  set('analogIo', 'Analog in/out', 'Audio routing', from(['AUTO', 'IN+OUT', 'IN', 'OUT', 'OFF'])), set('usbCc', 'USB CC mode', 'Audio routing', from(['INSERT', 'PRE', 'POST', 'BYPASS'])), set('usbToMain', 'USB to main', 'Audio routing', from(GAIN.slice(0, 4))), set('fxToUsb', 'Effect to USB', 'Audio routing', from(GAIN)),
  set('usbMode', 'USB mode', 'USB', { ...from(['OVERBRIDGE', 'USB MIDI', 'USB AUDIO/MIDI']), help: 'A change stops the USB connection for a moment. This editor needs one of the MIDI modes.' }), set('inChannels', 'Input channels', 'USB', from(['OFF', '2 CH', '4 CH'])), set('outChannels', 'Output channels', 'USB', from(['OFF', '2 CH', '4 CH'])),
  set('channel', 'MIDI channel', 'MIDI', { options: [[-1, 'OFF'], ...Array.from({ length: 16 }, (_, i) => [i, `CH${i + 1}`])] }), set('clockIn', 'Clock receive', 'MIDI'), set('clockOut', 'Clock send', 'MIDI'), set('pcIn', 'Program change receive', 'MIDI'), set('pcOut', 'Program change send', 'MIDI'),
  set('paramIn', 'Parameter input', 'MIDI', { help: 'On: the unit takes controllers. Changes in this editor need it.' }), set('noteIn', 'Note input', 'MIDI', { help: HIDDEN }), set('paramOut', 'Parameter output', 'MIDI', { ...from(['NRPN', 'CC']), help: 'The editor follows the knobs with CC.' }), set('encoder', 'Encoder destination', 'MIDI', { ...from(['INT', 'INT+EXT']), help: 'INT+EXT: the knobs also send MIDI.' }),
  set('turbo', 'Turbo speed', 'MIDI ports', from(['AUTO', 'x1.00', 'x2.00', 'x3.33', 'x4.00', 'x5.00', 'x6.66', 'x8.00', 'x10.0', 'x13.3', 'x16.0', 'x20.0'])), set('outFunc', 'OUT port', 'MIDI ports', from(PORT_FUNC)), set('thruFunc', 'THRU port', 'MIDI ports', from(PORT_FUNC)), set('inputFrom', 'Input from', 'MIDI ports', from(PORTS)), set('outputTo', 'Output to', 'MIDI ports', from(PORTS)),
  ...socket('A'), ...socket('B'),
];
export const SETTINGS_LAYOUT = ['Now', 'Options', 'Audio routing', 'USB', 'MIDI', 'MIDI ports', 'Control In A', 'Control In B'].map((group) => ({ group }));
