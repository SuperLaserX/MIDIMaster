// Moog One: the sound of its three synths, live by NRPN and as the preset file (.m1p). From Moog's public documents (MIDI Learn
// Addendum, manual, release notes) and its preset files. The program of the unit is encrypted: not read, and nothing here is
// checked with a unit. Notes: docs/devices/moog-one.md.
//
// The Moog One has no SysEx: nothing can be read from it. It takes 118 settings of each synth by NRPN, always. A change by MIDI is heard,
// but the unit does not store it with a preset (release note 1.2.0): a sound is kept by its preset file.

import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { range, clamp, SYNTHS, SYNTH, NRPN_STEP, MAX, KNOBS, LISTS, ROWS, OWN, ROW, ENVELOPES, DIVISIONS, RATES, NAME, placeOf, valueOf, divisionAt, envSeconds, envPlace, envDivision, lfoHz, noteSeconds } from './moog-one-data.js';
import { read, write, synthOn, putOn, initPreset, presetName, putName, NAME_CHARS, hasFile, readPresetFile, presetFile } from './moog-one-file.js';
import { oneTranslator } from './moog-one-translate.js';

const N = 'Moog One', unit = { synth: 0 };
const cur = (d, key) => read(d, ROW[key], ROW[key].common ? 0 : unit.synth), set = (d, key, v) => write(d, ROW[key], v, ROW[key].common ? 0 : unit.synth);

// ------------------------------------------------------------------ NRPN: number of synth 1, + 3840 for synth 2, + 7680 for synth 3; 14 bits
const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;
/** One change: the number (99, 98), then the value (6, 38). */
export const nrpn = (ctx, number, v) => { const c = 0xb0 | channelOf(ctx); return [[c, 99, number >> 7], [c, 98, number & 127], [c, 6, v >> 7], [c, 38, v & 127]]; };
const synced = (d, r, t) => !!(r.nrpnSync && read(d, ROW[`${r.env ?? r.lfo}Sync`], t));
const isPlace = (r) => r.kind === 'time' || r.kind === 'rate';
/** The 14-bit value of a setting: the middle of its part for a list, the place of the knob for the others. */
export function toMidi(r, v) {
  if (r.kind === 'b') return v ? MAX : 0;
  if (r.kind === 'l') { const n = LISTS[r.list].length; return Math.round(((clamp(v, 0, n - 1) + 0.5) * MAX) / n); }
  return Math.min(MAX, Math.ceil(MAX * (isPlace(r) ? clamp(v, 0, 1) : placeOf(r.kind, v)) - 1e-6));
}
export function fromMidi(r, m) {
  if (r.kind === 'b') return m > MAX / 2 ? 1 : 0;
  if (r.kind === 'l') { const n = LISTS[r.list].length; return Math.min(n - 1, Math.floor((m * n) / MAX)); }
  return isPlace(r) ? m / MAX : valueOf(r.kind, m / MAX);
}
const messages = (r, d, ctx, t = unit.synth) => nrpn(ctx, (synced(d, r, t) ? r.nrpnSync : r.nrpn) + t * NRPN_STEP, toMidi(r, read(d, r, t)));
const LIVE = OWN.filter((r) => r.nrpn !== null), BY_NUMBER = new Map(LIVE.flatMap((r) => [[r.nrpn, r], ...(r.nrpnSync ? [[r.nrpnSync, r]] : [])]));
/** All that MIDI carries for a synth. The switches first: they say which times count. */
const synthMsgs = (d, ctx, t) => [...LIVE].sort((a, b) => (b.kind === 'b') - (a.kind === 'b')).flatMap((r) => (r.kind === 'l' && read(d, r, t) < 0 ? [] : messages(r, d, ctx, t)));

// ------------------------------------------------------------------ parameters
const FILE_ONLY = 'Only in the preset file: MIDI does not carry it';
const SECTION = { 'Oscillator 1': 'osc', 'Oscillator 2': 'osc', 'Oscillator 3': 'osc', 'Pitch and FM': 'osc', Noise: 'osc', Mixer: 'osc', 'State variable filter': 'filter', 'Ladder filter': 'filter', 'Both filters': 'filter', 'Filter envelope': 'env', 'Amplifier envelope': 'env', 'Modulation envelope': 'env', Amplifier: 'env', 'LFO 1': 'lfo', 'LFO 2': 'lfo', 'LFO 3': 'lfo', 'LFO 4': 'lfo', Voices: 'voice', 'Glide and bend': 'voice', Preset: 'voice' };
const trim = (x, n = 1) => String(Number(x.toFixed(n))), sign = (s) => (s[0] === '-' || Number(s) === 0 ? s : `+${s}`), percent = (v) => `${trim(100 * v)}%`, both = (v) => `${sign(trim(100 * v))}%`;
const time = (s) => (s < 1 ? `${trim(1000 * s, s < 0.1 ? 2 : 0)} ms` : `${s.toFixed(2)} s`), hz = (v) => (v < 1000 ? `${trim(v, v < 10 ? 3 : 1)} Hz` : `${(v / 1000).toFixed(2)} kHz`), semis = (v) => `${sign(trim(v, 2))} st`;
const curve = (v) => (Math.abs(v) < 0.005 ? 'Linear' : `${Math.round(100 * Math.abs(v))}% ${v < 0 ? 'logarithmic' : 'exponential'}`);
const SHOW = { part: percent, both, semi: semis, beat: (v) => `${sign(trim(v, 2))} Hz`, cutoff: (v) => hz(440 * 2 ** ((v - 69) / 12)), width: percent, reset: (v) => `${trim(v, 3)} ms`, pan: (v) => { const p = Math.round(200 * v - 100); return p ? `${Math.abs(p)}% ${p < 0 ? 'L' : 'R'}` : 'Centre'; }, track: percent, keys: both, bend: semis, wheel: semis, tempo: (v) => `${trim(v)} BPM`, glide: time, noise: time, scale: (v) => `${Math.round(100 * 10 ** v)}%`, cents: (v) => `${trim(100 * v)} cents`, detune: percent, curve, time: (x) => time(envSeconds(x)), gate: (v) => (v ? time(v) : 'Off'), rate: (x) => hz(lfoHz(x)), vary: percent };
const numbers = (s) => { const m = /[-+]?\d+(?:[.,]\d+)?/.exec(String(s)); return m ? Number(m[0].replace(',', '.')) : null; };
const seconds = (n, s) => (/ms/i.test(s) ? n / 1000 : n), herz = (n, s) => (/k/i.test(s) ? n * 1000 : n);
/** What a typed text means; the kinds without an entry read a percentage. */
const TYPED = { semi: (n) => n, beat: (n) => n, bend: (n) => n, wheel: (n) => n, tempo: (n) => n, reset: (n) => n, cents: (n) => n / 100, glide: seconds, noise: seconds, gate: seconds, cutoff: (n, s) => 69 + 12 * Math.log2(Math.max(1, herz(n, s)) / 440), pan: (n, s) => (/l/i.test(s) ? 0.5 - n / 200 : 0.5 + n / 200), scale: (n) => Math.log10(Math.max(1, n) / 100), curve: (n, s) => (/log/i.test(s) ? -Math.abs(n) : n) / 100, time: (n, s) => envPlace(seconds(n, s)), rate: (n) => (n - 0.01) / 9.99 };

const divisions = (r) => (d) => { // what a knob shows while its section is synced, and the range of an LFO
  const on = !!cur(d, `${r.env ?? r.lfo}Sync`);
  if (r.kind === 'rate') { if (on) return { format: (v) => DIVISIONS[divisionAt(v / 1000)] }; const f = RATES[LISTS.rate[cur(d, `${r.lfo}Range`)]?.[0]] ?? 1; return { format: (v) => hz(lfoHz(v / 1000) * f), parse: (s) => { const n = numbers(s); return n === null ? null : clamp(Math.round((1000 * (n / f - 0.01)) / 9.99), 0, 1000); } }; }
  if (r.kind === 'time') return on ? { format: (v) => DIVISIONS[envDivision(v / 1000)] } : {};
  return on ? { max: DIVISIONS.length, format: (v) => (v ? DIVISIONS[DIVISIONS.length - v] : 'Off'), parse: (s) => { const i = DIVISIONS.indexOf(String(s).trim()); return i < 0 ? (/off/i.test(s) ? 0 : null) : DIVISIONS.length - i; } } : {};
};
/** A switch between seconds and note values: the delays and holds keep about the same length. */
function syncSwitch(r) {
  const k = r.key.slice(0, -4), gates = ROWS.filter((x) => x.kind === 'gate' && x.env === k), rate = ROW[`${k}Rate`];
  return (d, v) => {
    if (cur(d, r.key) === v) return;
    const tempo = cur(d, 'tempo'); set(d, r.key, v);
    for (const g of gates) { const x = cur(d, g.key); if (x) set(d, g.key, v ? 1 + range(DIVISIONS.length).reduce((a, i) => (Math.abs(noteSeconds(12 - i, tempo) - x) < Math.abs(noteSeconds(12 - a, tempo) - x) ? i : a), 0) : Math.min(10, noteSeconds(DIVISIONS.length - Math.round(x), tempo))); }
    if (rate && v) set(d, rate.key, divisionAt(cur(d, rate.key)) / 12);
  };
}
function paramOf(r) {
  const help = [r.help, r.nrpn === null ? FILE_ONLY : `NRPN ${r.nrpn}${r.nrpnSync ? `, synced ${r.nrpnSync}` : ''} (synth 1)`].filter(Boolean).join('. ');
  const p = { key: r.key, offset: r.at, section: SECTION[r.group], group: r.group, label: r.label, help, send: (_v, ctx, d) => (r.nrpn === null ? null : messages(r, d, ctx)) };
  if (r.line) p.label = `${r.line} ${r.label.toLowerCase().replace('svf', 'SVF')}`;
  const into = /Sync$/.test(r.key) && !/^osc/.test(r.key) ? syncSwitch(r) : (d, v) => set(d, r.key, v);
  if (r.kind === 'b') return { ...p, options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => cur(d, r.key), set: into };
  if (r.kind === 'l') { const options = LISTS[r.list].map(([, label], i) => [i, label]), kept = [[-1, 'As in the file'], ...options]; return { ...p, options, control: 'list', get: (d) => cur(d, r.key), set: into, dynamic: (d) => ({ options: cur(d, r.key) < 0 ? kept : options }) }; }
  const [lo, hi, steps] = KNOBS[r.kind], middle = lo < 0 && hi === -lo ? steps / 2 : 0, unitText = SHOW[r.kind];
  const gated = r.kind === 'gate', isSynced = (d) => gated && !!cur(d, `${r.env}Sync`);
  const place = (d) => Math.round(steps * (isPlace(r) ? clamp(cur(d, r.key), 0, 1) : placeOf(r.kind, cur(d, r.key)))) - middle, value = (v) => (isPlace(r) ? (v + middle) / steps : valueOf(r.kind, (v + middle) / steps));
  const get = (d) => (isSynced(d) ? clamp(Math.round(cur(d, r.key)), 0, DIVISIONS.length) : place(d));
  const outside = (d) => { const v = cur(d, r.key); return v < lo - 1e-6 || v > hi + 1e-6; };
  return {
    ...p, min: -middle, max: steps - middle, control: 'knob', get,
    set: (d, v) => { if (v !== get(d)) set(d, r.key, isSynced(d) ? v : r.kind === 'rate' && cur(d, `${r.lfo}Sync`) ? divisionAt(v / 1000) / 12 : value(v)); },
    format: (v) => unitText(value(v)), parse: (s) => { const n = numbers(s); return n === null ? null : clamp(Math.round(steps * (isPlace(r) ? TYPED[r.kind](n, s) : placeOf(r.kind, TYPED[r.kind] ? TYPED[r.kind](n, s) : n / 100))) - middle, -middle, steps - middle); },
    ...(r.env || r.lfo ? { dynamic: divisions(r) } : r.kind === 'semi' || r.kind === 'detune' ? { dynamic: (d) => (outside(d) ? { format: (v) => (v === get(d) ? unitText(cur(d, r.key)) : unitText(value(v))) } : {}) } : {}),
  };
}
const PARAMS = [{ key: 'on', offset: SYNTH - 8, section: 'voice', group: 'Voices', label: 'Synth', options: [[0, 'Off'], [1, 'On']], control: 'switch', help: FILE_ONLY, get: (d) => (synthOn(d, unit.synth) ? 1 : 0), set: (d, v) => putOn(d, unit.synth, v), send: () => null }, ...ROWS.map(paramOf)];

// ------------------------------------------------------------------ the preset page
const TR = oneTranslator({ initPreset, presetName, putName, putOn });
const NONE = 'The editor has no preset file yet. Choose a preset file (.m1p) of your unit: all that this page does not show comes from it, for example the sequence, the arpeggiator, the effects and the mod matrix.';
async function openFile() {
  const [file] = await pickFiles('.m1p');
  if (!file) return null;
  const bytes = new Uint8Array(await file.arrayBuffer()), f = readPresetFile(bytes);
  if (!f) throw new Error(`${file.name} is not a preset file of the ${N}.`);
  return { ...f, bytes };
}
const HOW = 'Copy the file to a USB drive and import it on the unit: SETTINGS, then LIBRARY.';
async function saveFile(api) {
  let d = api.data;
  if (!hasFile(d)) {
    if (!(await api.confirm('Choose a preset file to start from', NONE, 'Choose a file'))) return false;
    const f = await openFile(); if (!f) return false;
    d = readPresetFile(presetFile(d, f.bytes).bytes).data; api.setData(d);
  }
  const { bytes, missing } = presetFile(d);
  downloadBlob(bytes, `${safeFileName(presetName(d)) || 'preset'}.m1p`);
  api.toast(`Saved. ${HOW}${missing.length ? ` Not in the file, because its older system did not have them: ${missing.join(', ')}.` : ''}`, missing.length ? 'warn' : 'good', 12000);
  return false;
}
const names = ['Synth 1', 'Synth 2', 'Synth 3'];
const copyTo = (d, to) => { const o = Uint8Array.from(d); o.copyWithin(to * SYNTH, unit.synth * SYNTH, (unit.synth + 1) * SYNTH); return o; };
const live = { number: null, high: 0 };
/** NRPN from the unit (MIDI CONTROL OUTPUT: NRPN). The number may come once for many values. */
export function receive(raw, d, ctx) {
  if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channelOf(ctx)) return null;
  const [, cc, v] = raw;
  if (cc === 99) { live.number = (v << 7) | ((live.number ?? 0) & 127); return null; }
  if (cc === 98) { live.number = ((live.number ?? 0) & 0x3f80) | v; return null; }
  if ((cc !== 6 && cc !== 38) || live.number === null) return null;
  if (cc === 6) live.high = v;
  const t = Math.floor(live.number / NRPN_STEP), r = t < SYNTHS ? BY_NUMBER.get(live.number - t * NRPN_STEP) : null;
  if (!r) return null;
  const o = Uint8Array.from(d), m = (live.high << 7) | (cc === 38 ? v : 0);
  if (r.nrpnSync) write(o, ROW[`${r.env ?? r.lfo}Sync`], live.number - t * NRPN_STEP === r.nrpnSync ? 1 : 0, t);
  write(o, r, r.kind === 'rate' && live.number - t * NRPN_STEP === r.nrpnSync ? divisionAt(m / MAX) / 12 : fromMidi(r, m), t);
  return o;
}
const envelope = (k) => ({ envelope: { keys: { attack: `${k}Attack`, decay: `${k}Decay`, sustain: `${k}Sustain`, release: `${k}Release` } } });
const MIX = [['o1', 'Oscillator 1'], ['o2', 'Oscillator 2'], ['o3', 'Oscillator 3'], ['rm', 'Ring modulator'], ['n', 'Noise']];
const presetObj = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', autoLoad: false, init: initPreset, params: PARAMS, cols: 3, name: presetName,
  nameField: { length: NAME, chars: NAME_CHARS, get: presetName, set: putName, help: 'The name is in the preset file; MIDI does not carry it' },
  target: { label: 'Synth', options: () => names.map((l, i) => [i, l]), value: () => unit.synth, set: (v) => { unit.synth = clamp(Number(v) || 0, 0, SYNTHS - 1); } },
  sections: [['osc', 'Oscillators and mixer'], ['filter', 'Filters'], ['env', 'Envelopes and amplifier'], ['lfo', 'LFOs'], ['voice', 'Voices and preset']].map(([key, label]) => ({ key, label })),
  layout: Object.keys(SECTION).map((group) => (group === 'Mixer' ? { group, wide: true, rows: MIX.map(([k, label]) => ({ label, keys: [`mix_${k}`, `mix_${k}_svf`, `mix_${k}_ladder`] })) } : { group })),
  groupInfo: { ...Object.fromEntries(ENVELOPES.map(([, g, k]) => [g, envelope(k)])), Preset: { note: 'For all three synths. Only in the preset file.' } },
  note: 'A change is heard at once, but the unit does not store a change that came by MIDI. To keep the sound, save the preset file and import it on the unit.',
  sendAll: { label: 'Send this synth', title: 'All settings of the synth shown that MIDI carries: heard at once, not stored. The effects, the sequence, the arpeggiator and the mod matrix go only by the preset file', memory: false, build: (d, ctx) => Object.assign(synthMsgs(d, ctx, unit.synth), { sendKey: `synth${unit.synth}` }) },
  receive,
  actions: [
    { label: 'Open a preset file', title: 'A .m1p file that the unit exported, into the editor. Nothing is sent', run: async (api) => { const f = await openFile(); if (f) { api.setData(f.data); api.toast(`${presetName(f.data) || 'The preset'} is in the editor. Changes are heard on the unit; the whole preset goes by its file.`, 'info', 8000); } return false; } },
    { label: 'Save as a preset file', title: 'The file that you opened, with your changes. All that this page does not show stays as it was', run: saveFile },
    { label: 'Init', title: 'Start the synth shown from a basic sound (not sent until you change something or press Send)', run: (api) => { const o = Uint8Array.from(api.data), i = initPreset(); o.set(i.subarray(0, SYNTH), unit.synth * SYNTH); putOn(o, unit.synth, synthOn(api.data, unit.synth)); api.setData(o); return false; } },
    { label: 'Copy to the next synth', title: 'The next synth gets the settings of the synth shown (after synth 3 comes synth 1)', run: (api) => { api.setData(copyTo(api.data, (unit.synth + 1) % SYNTHS)); return false; } },
  ],
  slots: {
    label: 'Presets of the unit', banks: range(8).map((b) => [b, `Bank ${'ABCDEFGH'[b]}`]), count: 8, slotLabel: (b, i) => `${'ABCDEFGH'[b]}${i + 1}`, writable: () => false,
    recall: (b, i, ctx) => [[0xc0 | channelOf(ctx), b * 8 + i]],
    note: `Play loads a preset of the Performance Set that is active on the ${N}. The ${N} cannot send a preset or its name over MIDI.`,
  },
  generator: true, toCommon: (d) => TR.toCommon(d), fromCommon: (c, b) => TR.fromCommon(c, b),
};

// ------------------------------------------------------------------ controls that a preset does not hold
const wheel = (cc) => (v, ctx) => [[0xb0 | channelOf(ctx), cc, v]], master = (number) => (v, ctx) => nrpn(ctx, number, Math.round((MAX * v) / 1000));
const PLAY = [['volume', 'Master volume', 'NRPN 1', master(1), 1000, 0], ['phones', 'Headphones', 'NRPN 2', master(2), 1000, 2], ['mod', 'Mod wheel', 'CC 1', wheel(1), 127, 4], ['x', 'Pad X', 'CC 75', wheel(75), 127, 5], ['y', 'Pad Y', 'CC 76', wheel(76), 127, 6], ['press', 'Pad pressure', 'CC 77', wheel(77), 127, 7], ['sustain', 'Sustain pedal', 'CC 64', (v, ctx) => wheel(64)(v ? 127 : 0, ctx), 1, 8], ['sost', 'Sostenuto', 'CC 66. From system 1.5', (v, ctx) => wheel(66)(v ? 127 : 0, ctx), 1, 9]];
const playObj = {
  key: 'controls', mainlib: false, page: 'Controls', icon: '◉', label: 'Controls', size: 10, init: () => { const d = new Uint8Array(10); d[0] = d[2] = 500 & 255; d[1] = d[3] = 500 >> 8; return d; }, cols: 3, name: () => '',
  params: PLAY.map(([key, label, help, send, max, at]) => ({ key, offset: at, group: max === 1000 ? 'Outputs' : 'Controllers', label, help, send, ...(max === 1 ? { options: [[0, 'Off'], [1, 'On']], control: 'switch' } : { min: 0, max, ...(max === 1000 ? { size: 2, get: (d) => d[at] | (d[at + 1] << 8), set: (d, v) => { d[at] = v & 255; d[at + 1] = v >> 8; }, format: (v) => (v / 100).toFixed(1), parse: (s) => { const n = numbers(s); return n === null ? null : clamp(Math.round(100 * n), 0, 1000); } } : {}) }) })),
  layout: [{ group: 'Outputs' }, { group: 'Controllers' }], note: 'Controls of the unit that a preset file does not hold. The unit does not tell their positions.',
};

// ------------------------------------------------------------------ preset files in the Branch Library, and demo mode
const files = [{
  kind: 'm1p', label: `${N} preset files`, accept: '.m1p', ext: '.m1p',
  identify: (bytes) => { const f = readPresetFile(bytes); return f ? { name: presetName(f.data) || 'Preset', notes: `${N} preset, file version ${f.version}` } : null; },
  patches: (bytes) => { const f = readPresetFile(bytes); return f ? [{ object: 'preset', name: presetName(f.data) || `${N} preset`, data: f.data, tags: [] }] : []; },
  actions: [{ label: 'Open in the editor', title: 'Into the Preset page. Nothing is sent', run: async (api, entry) => {
    const f = readPresetFile(entry.bytes); if (!f) throw new Error(`This is not a preset file of the ${N}.`);
    api.setData(f.data); api.toast(`${entry.name} is in the editor.`, 'info', 6000); api.g.nav?.('preset'); return false;
  } }],
}];
function readFile(name, bytes) {
  if (!/\.m1p$/i.test(name)) return null;
  try { const f = readPresetFile(bytes); return f ? [{ object: 'preset', data: f.data, label: presetName(f.data) || String(name).split(/[\\/]/).pop().replace(/\.m1p$/i, '') }] : null; } catch (e) { return Object.assign([], { note: e.message }); }
}
function simulator() {
  const st = { preset: initPreset(), slot: 0, controls: {}, number: 0, high: 0, master: {} };
  return { state: st, handle(m) {
    const s = m[0] & 0xf0;
    if (s === 0xc0) st.slot = m[1] & 63;
    if (s === 0xb0) {
      if (m[1] === 99) st.number = (m[2] << 7) | (st.number & 127); else if (m[1] === 98) st.number = (st.number & 0x3f80) | m[2]; else if (m[1] === 6) st.high = m[2];
      else if (m[1] === 38) { const v = (st.high << 7) | m[2], t = Math.floor(st.number / NRPN_STEP), r = t < SYNTHS && BY_NUMBER.get(st.number - t * NRPN_STEP); if (st.number === 1 || st.number === 2) st.master[st.number] = v; else if (r) write(st.preset, r, fromMidi(r, v), t); } else st.controls[m[1]] = m[2];
    }
    return m[0] === 0xf0 ? null : [];
  } };
}

export const def = {
  coverage: 'Edits the sound of all three synths: 118 settings of each live by NRPN, and 199 in the preset file (.m1p). The effects, the sequence, the arpeggiator and the mod matrix stay as they are in the file. Built from Moog\'s public documents and preset files, because the program of the unit is encrypted. Not checked with a unit.',
  identity: false, deviceId: false,
  gapAfter: (b) => ((b[0] & 0xf0) === 0xb0 && b[1] === 38 ? 4 : 0),
  unitSetup: [
    { name: 'MIDI IN PORTS', value: 'DIN & USB', where: 'SETTINGS, MIDI I/O', required: true, need: 'the unit to hear the editor on both connections.' },
    { name: 'MIDI IN ROUTE', value: 'ALL SYNTHS', where: 'SETTINGS, MIDI I/O', need: 'one channel to reach all three synths.' },
    { name: 'MIDI IN CHANNEL ALL', value: 'The channel of the editor', where: 'SETTINGS, MIDI I/O', required: true, need: 'the unit to hear the editor.', more: 'With LOAD FROM PRESET on, a preset can bring its own MIDI settings: switch it off to keep yours.' },
    { name: 'MIDI CONTROL OUTPUT', value: 'NRPN', where: 'SETTINGS, GLOBAL, MIDI CONTROL', need: 'the editor to follow the knobs of the unit.' },
  ],
  recognise: () => false, isOwn: () => false,
  simulate: simulator, files, readFile, objects: [presetObj, playObj],
  midiNotes: ['The unit takes NRPN at all times; no setting is needed for it.', 'The display of the unit does not show most of the changes that come by MIDI, and a preset that you store there does not keep them (Moog, release notes 1.2.0).', 'The unit has no SysEx: a preset leaves and enters it only as a file, by USB drive.', 'The file and the NRPN values use different scales. For the knobs the editor assumes that both stand for the same knob position.', 'A program change 0 to 63 is taken as A1 to H8 (assumed; Moog documents only that it works).'],
};
export const internals = { unit, PARAMS, synthMsgs, live, copyTo, messages, LIVE };
export default def;
