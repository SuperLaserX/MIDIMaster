// E-mu Proteus/1 and /2: the parameters of a preset and of the master settings, numbered as in the units' own SysEx. The
// numbers, ranges and texts are those the units' OS takes and shows (tools/emu/proteus, docs/devices/emu-proteus1.md).
// An object's bytes are the values in order, 14 bits each, low seven bits first, as the messages carry them.
import { programChoices } from '../generic/program-list.js';

export const NAME_LENGTH = 12, OFF = -1;
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Key names as the unit writes them: 60 is C3. */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
export const KEYS = Array.from({ length: 128 }, (_, n) => [n, keyName(n)]);

export const word = (d, i) => { const v = (d[2 * i] & 127) | ((d[2 * i + 1] & 127) << 7); return v > 8191 ? v - 16384 : v; };
export const setWord = (d, i, v) => { d[2 * i] = v & 127; d[2 * i + 1] = (v >> 7) & 127; return d; };
const at = (i) => ({ offset: 2 * i, size: 2, get: (d) => word(d, i), set: (d, v) => { setWord(d, i, v); } });
/** Names from 0 on, or [value, name] pairs. */
const list = (names) => ({ options: names.map((n, i) => (Array.isArray(n) ? n : [i, n])) });
const signed = (max, min = -max) => ({ min, max, format: (v) => (v > 0 ? `+${v}` : String(v)) });
const upto = (max) => ({ min: 0, max });
const ON = list(['Off', 'On']);

// ------------------------------------------------------------------ what the unit has: its presets and sound banks
/** What a unit holds: [bank, instruments] of its two sound banks and the number of presets, as message 0D says. */
export const layoutOf = (M, ctx) => { const l = ctx?.settings?.proteusLayout; return l?.presets && Array.isArray(l.list) ? l : M.layout; };
export const isXR = (l) => l.presets > 192;
export const userRange = (l) => (isXR(l) ? [0, 255] : [64, 127]);
export const presetLabel = (n) => String(n).padStart(3, '0');
export const instrumentName = (l, v) => (v & 255 ? l.list.find(([n]) => n === v)?.[1] ?? null : 'None');
/** The unit's instruments in the order it numbers them: [value, 'I004 Tight Piano']. */
export const instrumentOptions = (l) => [[0, 'I000 None'], ...l.list.map(([n, name], i) => [n, `I${String(i + 1).padStart(3, '0')} ${name}`])];
/** What a unit with these sound banks holds, before it has been read; order: its own numbering, where it is not the banks'. */
export const layoutFor = (presets, names, banks, order = banks.flatMap((b) => names[b].map((_, i) => b * 256 + i + 1))) => ({ presets, banks: banks.map((b) => [b, names[b].length]), list: order.map((n) => [n, names[n >> 8][(n & 255) - 1]]) });
/** A preset's number as the unit shows it: Orbit 2.00, Planet Phatt and Carnaval count 128 to a bank, the bank small behind it (130: 002\u00b9). */
export const presetNumberLabel = (M, l, n) => (M.fx ? `${presetLabel(n & 127)} ${n >> 7}` : M.beats && !isFirst(M, l) ? `${presetLabel(n & 127)}${'\u2070\u00b9\u00b2\u00b3\u2074'[n >> 7] ?? ''}` : presetLabel(n));
const presetChoices = (M, l, ctx, off) => [...(off ? [[OFF, 'Off']] : []), ...programChoices(ctx, { object: 'preset', count: l.presets, label: (n) => presetNumberLabel(M, l, n), slot: (v) => [v >> 6, v & 63] })];
const presetList = (M, off = false) => ({ control: 'list', options: presetChoices(M, M.layout, null, off), dynamic: (d, ctx) => ({ options: presetChoices(M, layoutOf(M, ctx), ctx, off) }) });

// ------------------------------------------------------------------ a preset
export const P = { link: 12, low: 15, high: 19, pri: 23, sec: 41, xmode: 59, lfo1: 64, lfo2: 69, aux: 74, keyvel: 81, realtime: 99, foot: 115, amount: 118, pressure: 122, bend: 123, curve: 124, centre: 125, output: 126, tuning: 127, portamento: 128, filter: 130 };
/** Places within an instrument's block (24-40, 42-58), counted from the instrument's own number. */
export const I = { start: 1, coarse: 2, fine: 3, volume: 4, pan: 5, delay: 6, low: 7, high: 8, attack: 9, hold: 10, decay: 11, sustain: 12, release: 13, alt: 14, solo: 15, chorus: 16, reverse: 17 };

export const SECTIONS = [{ key: 'pri', label: 'Primary' }, { key: 'sec', label: 'Secondary' }, { key: 'common', label: 'Crossfade, keys and links' }, { key: 'mod', label: 'LFOs and modulation' }, { key: 'ctl', label: 'Controllers' }];

/** The numbers of the primary instrument with those of the secondary one. */
export const pairsOfInstruments = (M) => [...Array.from({ length: 18 }, (_, i) => [P.pri + i, P.sec + i]), ...(M.second ? [[128, 129], [130, 133], [131, 134], [132, 135]] : [])];

export function presetParams(M) {
  const out = [], FW = M.lists;
  const add = (num, section, group, label, more) => { out.push({ key: `p${num}`, num, section, group, label, ...at(num), ...more }); return out.at(-1); };
  /** Hidden while test(data) says so; keeps a list's own dynamic part. */
  const hide = (p, test) => { const own = p.dynamic; p.dynamic = (d, ctx) => ({ ...(own?.(d, ctx) ?? {}), hidden: test(d) }); };
  for (let i = 0; i < NAME_LENGTH; i++) add(i, 'common', 'Name', `Character ${i + 1}`, { min: 32, max: i ? 122 : 127, hidden: true, format: (v) => String.fromCharCode(v) });

  for (const [base, s, W] of [[P.pri, 'pri', 'Primary'], [P.sec, 'sec', 'Secondary']]) {
    const g = (x) => `${x} ${s}`, p = (k, group, label, more) => add(base + I[k], s, g(group), label, more);
    const first = out.length;
    add(base, s, g('Instrument'), 'Instrument', { control: 'list', options: instrumentOptions(M.layout), dynamic: (d, ctx) => ({ options: instrumentOptions(layoutOf(M, ctx)) }), format: undefined, help: `${W} instrument, numbered as on the unit` });
    p('start', 'Instrument', 'Sound start', upto(127));
    p('reverse', 'Instrument', 'Reverse sound', ON);
    p('solo', 'Instrument', 'Solo mode', { ...list(FW.SOLO) });
    p('chorus', 'Instrument', 'Chorus', M.chorus ? { options: Array.from({ length: M.chorus + 1 }, (_, i) => [i, i ? String(i) : 'Off']) } : ON);
    p('volume', 'Level and pitch', 'Volume', upto(127));
    p('pan', 'Level and pitch', 'Pan', signed(7));
    p('coarse', 'Level and pitch', 'Tuning coarse', { ...signed(36), help: 'Semitones' });
    p('fine', 'Level and pitch', 'Tuning fine', { ...signed(64), help: '1/64 of a semitone' });
    p('delay', 'Level and pitch', 'Delay', upto(127));
    p('low', 'Level and pitch', 'Key range low', { options: KEYS });
    p('high', 'Level and pitch', 'Key range high', { options: KEYS });
    p('alt', 'Alternate envelope', 'Alt envelope', { ...ON, help: 'Off: the instrument\'s own volume envelope. A footswitch can switch this one in.' });
    for (const [k, label] of [['attack', 'Attack'], ['hold', 'Hold'], ['decay', 'Decay'], ['sustain', 'Sustain'], ['release', 'Release']]) p(k, 'Alternate envelope', label, upto(99));
    if (M.second) {
      const n = s === 'pri' ? 0 : 1, F = P.filter + 3 * n;
      add(P.portamento + n, s, g('Instrument'), 'Portamento rate', { ...upto(127), format: (v) => (v ? String(v) : 'Off') });
      add(F, s, g('Filter'), 'Type', list(FW.FILTERS));
      hide(add(F + 1, s, g('Filter'), 'Fc', { ...upto(255), help: 'Cutoff or centre frequency' }), (d) => !word(d, F)); hide(add(F + 2, s, g('Filter'), 'Q', upto(15)), (d) => !word(d, F));
    }
    for (const q of out.slice(first + 1)) { const own = q.dynamic; q.dynamic = (d, ctx) => { const o = own?.(d, ctx) ?? {}; return { ...o, hidden: o.hidden || !(word(d, base) & 255) }; }; }
  }

  add(P.xmode, 'common', 'Crossfade', 'Mode', list(['Off', 'Xfade', 'Xswitch']));
  const x = (num, label, more, test) => hide(add(num, 'common', 'Crossfade', label, more), (d) => !test(word(d, P.xmode)));
  x(60, 'Direction', list(['Pri > Sec', 'Sec > Pri']), (m) => m > 0);
  x(61, 'Balance', upto(127), (m) => m === 1);
  x(62, 'Amount', upto(255), (m) => m === 1);
  x(63, 'Switch point', { options: KEYS.map(([n, k]) => [n, `${presetLabel(n)} (${k})`]), help: 'A key or a velocity' }, (m) => m === 2);
  add(P.low, 'common', 'Keyboard', 'Key range low', { options: KEYS }); add(P.high, 'common', 'Keyboard', 'Key range high', { options: KEYS });
  add(P.centre, 'common', 'Keyboard', 'Center key', { options: KEYS, help: 'Where keyboard modulation is zero' });
  add(P.tuning, 'common', 'Keyboard', 'Tuning', { ...list(FW.TUNINGS), help: 'User: the User tuning page' });
  add(P.curve, 'common', 'Keyboard', 'Velocity curve', { ...list(['Off', '1', '2', '3', '4', 'Global']) });
  add(P.output, 'common', 'Keyboard', 'Mix output', M.fx ? { ...list(['Main', 'FxA', 'FxB']), help: 'FxA and FxB: into the effects, on channels whose Output is P' } : list(['Main', 'Sub1', 'Sub2']));
  for (let i = 0; i < 3; i++) {
    const n = P.link + i, off = (d) => word(d, n) < 0;
    add(n, 'common', 'Links', `Link ${i + 1} preset`, { ...presetList(M, true), help: 'Plays together with this preset' });
    hide(add(16 + i, 'common', 'Links', `Link ${i + 1} key low`, { options: KEYS }), off);
    hide(add(20 + i, 'common', 'Links', `Link ${i + 1} key high`, { options: KEYS }), off);
  }

  for (const [base, g] of [[P.lfo1, 'LFO 1'], [P.lfo2, 'LFO 2']]) {
    add(base, 'mod', g, 'Shape', { ...list(FW.LFO_SHAPES), help: FW.LFO_SHAPES.length > 5 ? 'Random, triangle, sine, sawtooth, square; Syn: with the tempo' : 'Random, triangle, sine, sawtooth, square' });
    ['Rate', 'Delay', 'Variation'].forEach((l, i) => add(base + 1 + i, 'mod', g, l, upto(127)));
    add(base + 4, 'mod', g, 'Amount', signed(127, -128));
  }
  add(80, 'mod', 'Auxiliary envelope', 'Amount', signed(127, -128)); add(74, 'mod', 'Auxiliary envelope', 'Delay', upto(127));
  ['Attack', 'Hold', 'Decay', 'Sustain', 'Release'].forEach((l, i) => add(75 + i, 'mod', 'Auxiliary envelope', l, upto(99)));
  const DEST = 'P after a name: the primary instrument only, S: the secondary only';
  for (let i = 0; i < 6; i++) {
    add(81 + i, 'mod', 'Key and velocity', `${i + 1} From`, { options: [[0, 'Key'], [1, 'Velocity']], help: 'Shown as K and V on the unit' });
    add(87 + i, 'mod', 'Key and velocity', `${i + 1} To`, { ...list(FW.KEYVEL_TO), help: DEST });
    add(93 + i, 'mod', 'Key and velocity', `${i + 1} Amount`, signed(127, -128));
  }
  for (let i = 0; i < 8; i++) {
    add(99 + i, 'mod', 'Realtime', `${i + 1} From`, { ...list(FW.REALTIME_FROM), help: 'Pitch wheel, controllers A-D, mono and poly pressure, LFOs, auxiliary envelope' });
    add(107 + i, 'mod', 'Realtime', `${i + 1} To`, { ...list(FW.REALTIME_TO), help: DEST });
  }

  ['A', 'B', 'C', 'D'].forEach((l, i) => add(P.amount + i, 'ctl', 'Amounts', `Controller ${l}`, { ...signed(127, -128), help: 'Its MIDI number is on the Master page' }));
  add(P.pressure, 'ctl', 'Amounts', 'Pressure', signed(127, -128));
  add(P.bend, 'ctl', 'Amounts', 'Pitch bend range', { options: Array.from({ length: 14 }, (_, n) => [n, n === 13 ? 'Global' : `+/-${n}`]) });
  for (let i = 0; i < 3; i++) add(P.foot + i, 'ctl', 'Footswitches', `Footswitch ${i + 1}`, { ...list(FW.SWITCH_TO), help: DEST });
  return out;
}

export const presetName = (d) => String.fromCharCode(...Array.from({ length: NAME_LENGTH }, (_, i) => Math.max(32, word(d, i)))).trimEnd();
export function setPresetName(d, name) { const s = String(name ?? '').padEnd(NAME_LENGTH).slice(0, NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) { const c = s.charCodeAt(i); setWord(d, i, c >= 32 && c <= 122 ? c : 32); } return d; }

/** The unit's own "--Default--" preset, with the unit's first instrument. */
export function initPreset(M, name = 'Init') {
  const d = new Uint8Array(2 * M.words);
  M.fallback.forEach((v, i) => setWord(d, i, v));
  return setPresetName(setWord(d, P.pri, M.layout.list[0][0]), name);
}

// ------------------------------------------------------------------ the user beats and songs (Orbit 2.00, Planet Phatt, Carnaval)
export const BEATS = 100, SONGS = 28, STEPS = 10, BEAT_WORDS = 3, STEP_WORDS = 4;
const digits = (n) => String(n).padStart(2, '0');
const BEAT_LIST = [...Array.from({ length: BEATS }, (_, n) => [n, `Beat ${digits(n)}`]), ...Array.from({ length: SONGS }, (_, n) => [BEATS + n, `Song ${digits(n)}`])];
/** What a song step does: play a beat, go on with a song, stop, or go back to an earlier step. */
export const ACTION = { song: 100, stop: 128, step: 129 };
const TEMPO = { ...upto(255), control: 'number', format: (v) => (v ? String(v) : 'Ext'), help: '0 (Ext): MIDI clock' }, X = { ...signed(36), control: 'number', help: 'Transpose in semitones' };
export const beatSections = Array.from({ length: 4 }, (_, q) => ({ key: `b${q}`, label: `${digits(q * 25)}-${digits(q * 25 + 24)}` }));
export const beatParams = (M) => Array.from({ length: BEATS }, (_, n) => {
  const at0 = n * BEAT_WORDS, base = { n, section: `b${Math.floor(n / 25)}`, group: `Beats ${beatSections[Math.floor(n / 25)].label}` };
  return [{ key: `b${n}t`, ...base, label: `Beat ${digits(n)} tempo`, ...at(at0), ...TEMPO }, { key: `b${n}x`, ...base, label: `Beat ${digits(n)} transpose`, ...at(at0 + 1), ...X }, { key: `b${n}p`, ...base, label: `Beat ${digits(n)} preset`, ...at(at0 + 2), ...presetList(M) }];
}).flat();
export const songSections = Array.from({ length: SONGS }, (_, n) => ({ key: `s${n}`, label: `Song ${digits(n)}` }));
const actions = (i) => [...Array.from({ length: BEATS }, (_, n) => [n, `do B ${digits(n)}`]), ...(i ? [...Array.from({ length: SONGS }, (_, n) => [ACTION.song + n, `to S ${digits(n)}`]), [ACTION.stop, 'Stop'], ...Array.from({ length: i }, (_, k) => [ACTION.step + k, `to E ${k}`])] : [])];
export const songParams = () => Array.from({ length: SONGS * STEPS }, (_, k) => {
  const n = Math.floor(k / STEPS), i = k % STEPS, at0 = k * STEP_WORDS, base = { n, section: `s${n}`, group: `Song ${digits(n)}` }, act = (d) => word(d, at0 + 2), stop = (d) => act(d) === ACTION.stop;
  return [
    { key: `s${n}.${i}a`, ...base, label: `Step ${i} action`, ...at(at0 + 2), options: actions(i), control: 'list', help: 'do B: plays a beat. to S: goes on with a song. to E: back to an earlier step' },
    { key: `s${n}.${i}r`, ...base, label: `Step ${i} repeats`, ...at(at0 + 3), min: 1, max: 65, control: 'number', format: (v) => (v === 65 ? '<>' : String(v)), help: '65 (<>): without end', dynamic: (d) => ({ hidden: act(d) >= ACTION.song && act(d) <= ACTION.stop }) },
    { key: `s${n}.${i}t`, ...base, label: `Step ${i} tempo`, ...at(at0), ...TEMPO, dynamic: (d) => ({ hidden: stop(d) }) },
    { key: `s${n}.${i}x`, ...base, label: `Step ${i} transpose`, ...at(at0 + 1), ...X, dynamic: (d) => ({ hidden: stop(d) }) },
  ];
}).flat();
export const fromWords = (l) => { const d = new Uint8Array(2 * l.length); l.forEach((v, i) => setWord(d, i, v)); return d; };

// ------------------------------------------------------------------ the master settings
// Channel settings (volume, pan, preset) are the numbers 257-259 of whichever channel 256 names, so they have places of their own
const PER_CHANNEL = [257, 258, 259], CHANNELS = 16;
export const MASTER = [256, ...Array.from({ length: 15 }, (_, i) => 260 + i), ...Array.from({ length: 48 }, (_, i) => 384 + i), ...Array.from({ length: CHANNELS }, (_, c) => PER_CHANNEL.map((n) => [n, c])).flat()];
/** The units with beats (Orbit, Planet Phatt, Carnaval) have more: beats and tempo from 336, the MIDI bank of each channel from 367. */
export const BEAT_NUMBERS = [336, 17], BANK_NUMBERS = [367, CHANNELS];
const EXTRA = [BEAT_NUMBERS, BANK_NUMBERS].flatMap(([from, n]) => Array.from({ length: n }, (_, i) => from + i));
export const MASTER_SIZE = 2 * MASTER.length, masterSize = (M) => MASTER_SIZE + (M?.beats ? 2 * EXTRA.length : 0);
const places = new Map([...MASTER, ...EXTRA].map((m, i) => [String(m), i]));
/** The first Orbit OS (1.x): 512 presets, fewer beats and settings, and no beats or songs over MIDI. */
export const isFirst = (M, l) => !!M.beats && l.presets <= 512;
/** Where a master number is among the values; undefined for a number that is none. */
export const masterAt = (num, ch) => places.get(ch === undefined ? String(num) : `${num},${ch}`);

export function masterParams(M) {
  const out = [], FW = M.lists;
  const add = (num, group, label, more, ch) => out.push({ key: ch === undefined ? `m${num}` : `c${ch + 1}.${num}`, num, ch, section: ch === undefined && num < 367 ? 'master' : `ch${(ch ?? (num < 384 ? num - 367 : (num - 384) % 16)) + 1}`, group, label, ...at(masterAt(num, ch)), ...more });
  add(260, 'Tuning', 'Master tune', { ...signed(64), help: '1/64 of a semitone' }); add(261, 'Tuning', 'Transpose', { ...signed(12), help: 'Semitones' });
  add(262, 'Playing', 'Global bend', { ...upto(12), format: (v) => `+/-${v}`, help: 'For presets with Pitch bend range at Global' }); add(263, 'Playing', 'Global velocity curve', list(['Off', ...Array.from({ length: M.second ? 8 : 4 }, (_, i) => String(i + 1))]));
  add(264, 'MIDI', 'Mode', { ...list(FW.MIDI_MODES), help: 'Multi: a preset on each of the 16 channels' });
  add(256, 'MIDI', 'Channel', { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), help: 'The basic channel; the Preset page edits the preset of this channel' });
  add(273, 'MIDI', 'Mode change', { ...list(['Disabled', 'Enabled']), help: 'Mode messages from MIDI' });
  add(265, 'MIDI', 'Overflow', { ...ON, help: 'Notes beyond 32 voices go to MIDI Out' });
  add(274, 'MIDI', 'Device ID', { options: Array.from({ length: 16 }, (_, i) => [i, String(i)]), readOnly: true, help: 'Set it on the unit (MIDI MODE page) and on the Connect page' });
  ['A', 'B', 'C', 'D'].forEach((l, i) => add(266 + i, 'Controllers', `Controller ${l}`, { ...upto(31), control: 'cc', help: 'MIDI controller number' }));
  for (let i = 0; i < 3; i++) add(270 + i, 'Controllers', `Footswitch ${i + 1}`, { min: 64, max: 79, control: 'cc', help: 'MIDI controller number' });
  if (M.beats) {
    const first = (ctx) => isFirst(M, layoutOf(M, ctx)), two = (n) => String(n).padStart(2, '0');
    const only2 = (p) => { p.dynamic = (_d, ctx) => ({ hidden: first(ctx) }); }, later = (num, group, label, more) => only2(add(num, group, label, more) && out.at(-1));
    const CTRL = { ...list([...Array.from({ length: 32 }, (_, i) => two(i)), 'Mpr', 'Pwh', 'Off']) };
    const tempo = add(336, 'Tempo', 'Global tempo', { ...upto(255), format: (v) => (v ? `${v} bpm` : 'External'), help: 'Beats and the tempo-synced LFO shapes. External: MIDI clock' }) && out.at(-1);
    tempo.dynamic = (_d, ctx) => (first(ctx) ? { options: [[0, 'External'], ...Array.from({ length: 236 }, (_, i) => [i + 5, `${i + 5} bpm`])] } : {});
    later(349, 'Tempo', 'Tempo control up', { ...CTRL, help: 'MIDI controller, mono pressure or pitch wheel that raises the tempo' }); later(350, 'Tempo', 'Tempo control down', CTRL);
    add(340, 'Beats', 'Beats mode', { ...list(['Factory Settings', '1:Constant Tempo', '2:Constant T,X,P', '3:User Settings']), help: 'Where a beat takes its tempo (T), transpose (X) and preset (P) from. User Settings: the Beats and Songs pages' });
    out.at(-1).dynamic = (_d, ctx) => (first(ctx) ? { options: ['Factory', 'User 1', 'User 2'].map((n, i) => [i, n]) } : {});
    add(338, 'Beats', 'Beat or song', { options: BEAT_LIST, help: 'A song selected while the unit shows its B: page stops its display for some seconds' }); out.at(-1).dynamic = (_d, ctx) => (first(ctx) ? { options: BEAT_LIST.slice(0, 60) } : {});
    add(339, 'Beats', 'Transpose', { ...signed(36), help: 'X on the unit' });
    later(341, 'Beats', 'X factor control up', { ...CTRL, help: 'What moves the transpose up' }); later(342, 'Beats', 'X factor control down', CTRL);
    add(337, 'Beats', 'Song start/stop', { ...list(['Disabled', 'Enabled']), help: 'Start and stop from MIDI' });
    later(343, 'Beats', 'Beats MIDI out', list(["Don't Transmit", 'Transmit', 'Transmit & Mute']));
    ['Mute key', 'Start key', 'Stop key'].forEach((l, i) => later(344 + i, 'Beats', l, { options: KEYS }));
    later(347, 'Retrigger and scratch', 'Retrigger channel', { options: Array.from({ length: 16 }, (_, i) => [i, two(i + 1)]) });
    later(348, 'Retrigger and scratch', 'Retrigger rate', { ...list([...Array.from({ length: 32 }, (_, i) => `Ctrl ${two(i)}`), 'MPres', 'Dbl', 'Dbl T', 'Whole', 'Whl T', 'Half', 'HalfT', '1/4', '1/4 T', '1/8', '1/8 T', '1/16', '1/16T', '1/32', '1/32T', '1/64', '1/64T', 'Off']), help: 'A controller or pressure sets the rate, or a note value; T: triplet' });
    later(351, 'Retrigger and scratch', 'Pitch wheel scratch', { ...list(['None', ...Array.from({ length: 16 }, (_, i) => two(i + 1)), 'All']), help: 'MIDI channel' }); later(352, 'Retrigger and scratch', 'Scratch amount', { min: 1, max: 100 });
  }
  for (let c = 0; c < CHANNELS; c++) {
    const g = `Channel ${c + 1}`;
    add(384 + c, g, 'MIDI', ON); add(259, g, 'Preset', presetList(M), c); add(400 + c, g, 'Preset change', M.fx ? { options: [[0, 'Off'], [-1, 'Map'], ...[1, 2, 3, 4].map((b) => [b, `Bank${b}`])], help: 'What a program change selects: a preset of a bank of 128 (bank select changes it), or one through the program map' } : { ...ON, help: 'Takes program changes' });
    add(257, g, 'Volume', upto(127), c); add(258, g, 'Pan', { min: -8, max: 7, format: (v) => (v === -8 ? 'P' : signed(7).format(v)), help: 'P: as the preset says' }, c);
    if (M.beats) { add(367 + c, g, 'MIDI bank', { ...list(['0', '1', '2', '3', '4']), help: 'Of the program changes: 1-4 select presets 128, 256, 384, 512 on; 0 goes through the program map. Controller 32 sets it too' }); out.at(-1).dynamic = (_d, ctx) => (isFirst(M, layoutOf(M, ctx)) ? { options: ['0', '1', '2', '3'].map((x, i) => [i, x]) } : {}); }
    add(416 + c, g, 'Output', { ...list(M.fx ? ['Main', 'FxA', 'FxB', 'P'] : ['Main', 'Sub1', 'Sub2', 'P']), help: 'P: as the preset says' });
  }
  return out;
}
export function initMaster(M) {
  const d = new Uint8Array(masterSize(M)), s = (num, v, ch) => setWord(d, masterAt(num, ch), v);
  s(262, 2); s(263, 3); s(264, 0); [1, 2, 3, 4].forEach((v, i) => s(266 + i, v)); [64, 65, 66].forEach((v, i) => s(270 + i, v));
  for (let c = 0; c < CHANNELS; c++) { s(384 + c, 1); s(400 + c, 1); s(416 + c, 3); s(257, 127, c); s(258, -8, c); s(259, 0, c); }
  if (M?.beats) { s(336, 120); [341, 342, 349, 350].forEach((n) => s(n, 34)); s(348, 49); s(352, 1); }
  return d;
}

// ------------------------------------------------------------------ the program map and the user tuning
export const TABLE_SIZE = 256;
const quarter = (n) => `q${n >> 5}`;
export const QUARTERS = [0, 1, 2, 3].map((q) => ({ key: `q${q}`, label: `${presetLabel(q * 32)}-${presetLabel(q * 32 + 31)}` }));
export const mapParams = (M) => Array.from({ length: 128 }, (_, n) => ({ key: `map${n}`, num: 512 + n, section: quarter(n), group: `Programs ${presetLabel(n & ~7)}-${presetLabel(n | 7)}`, label: `Program ${presetLabel(n)}`, ...at(n), ...presetList(M) }));
export const initMap = () => { const d = new Uint8Array(TABLE_SIZE); for (let n = 0; n < 128; n++) setWord(d, n, n); return d; };

export const tuningParams = () => Array.from({ length: 128 }, (_, n) => [
  { key: `tk${n}`, group: `Key ${keyName(n)}`, label: 'Sounds as', offset: 2 * n, size: 2, options: KEYS.map(([k, name]) => [k, `${name} (${presetLabel(k)})`]), get: (d) => word(d, n) >> 6, set: (d, v) => { setWord(d, n, (v << 6) | (word(d, n) & 63)); } },
  { key: `tf${n}`, group: `Key ${keyName(n)}`, label: 'Fine', offset: 2 * n, size: 2, min: 0, max: 63, control: 'number', help: '1/64 of a semitone', get: (d) => word(d, n) & 63, set: (d, v) => { setWord(d, n, (word(d, n) & ~63) | v); } },
]).flat();
export const initTuning = () => { const d = new Uint8Array(TABLE_SIZE); for (let n = 0; n < 128; n++) setWord(d, n, n * 64); return d; };
