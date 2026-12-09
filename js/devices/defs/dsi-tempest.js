// Dave Smith Instruments Tempest (2011, with Roger Linn): an analog drum machine of 6 voices, each with two analog
// oscillators, two sample oscillators (464 samples), a lowpass and a highpass filter, five envelopes, two LFOs and
// eight mod paths; Sounds in Beats in Projects, saved in its flash. Everything here comes from its own Main OS 1.5.0.2
// (a readable PIC32 image: re/sequential/tempest) through the generated dsi-tempest-data.js
// (tools/sequential/tempest_extract.mjs): each sound parameter's place, width, range, default and the text the
// Tempest shows for every value (its display routine run in unicorn); the Operation Manual 1.4 names the parameters.
// docs/devices/dsi-tempest.md.
//
// SysEx (F0 01 28 cmd): the Tempest sends what its Save/Load menu exports and loads what it receives; it answers no
// request. 60: a Sound from RAM (19 groups of 7 bytes packed MS-bit first = 133 bytes: a bit-stream of parameters
// 0-126 at their widths, least significant bit first, then the 20-character name as 7-bit fields from byte 110); it
// loads into the sound selected on the Tempest (its export 0x9D040C74, its import 0x9D040D34 + 0x9D031C20, both run in
// unicorn by tools/sequential/tempest_emu.py). 5C / 5F: a Beat to a pad / to RAM, 5E: a Project to RAM, 61-63: a
// Project / Beat / Sound file to flash, 70-74: sample bank and OS updates (described, not edited).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { toast } from '../../core/ui/dom.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, isIdentityRequest } from './dsi-common.js';
import { LISTS, SOUND, NAME_DEFAULT, SAMPLES } from './dsi-tempest-data.js';

export const ID = 0x28;
const STORED = SOUND.length; // parameters 0-126
const NAME_AT = STORED;
const NAME_LENGTH = 20;
export const SOUND_SIZE = NAME_AT + NAME_LENGTH; // 147: the editor's sound, one byte per parameter
const STREAM_SIZE = 133; // the message's unpacked bytes
const NAME_BIT = 8 * 110;
const SOUND_CMD = 0x60;

// ------------------------------------------------------------------ the sound bit-stream
/** The 133 bytes the Tempest packs: parameters 0-126 at their widths (LSB first), the name from byte 110. */
export function encodeStream(d) {
  const out = new Uint8Array(STREAM_SIZE);
  let bit = 0;
  const put = (v, n) => { for (let k = 0; k < n; k++, bit++) if ((v >> k) & 1) out[bit >> 3] |= 1 << (bit & 7); };
  for (const [p, n] of SOUND) put(d[p], n);
  bit = NAME_BIT;
  for (let i = 0; i < NAME_LENGTH; i++) put(d[NAME_AT + i], 7);
  return out;
}
/** The editor's sound from the 133 bytes, as the Tempest's import reads them (values kept as sent). */
export function decodeStream(b) {
  const d = new Uint8Array(SOUND_SIZE);
  let bit = 0;
  const get = (n) => { let v = 0; for (let k = 0; k < n; k++, bit++) v |= ((b[bit >> 3] >> (bit & 7)) & 1) << k; return v; };
  for (const [p, n] of SOUND) d[p] = get(n);
  bit = NAME_BIT;
  for (let i = 0; i < NAME_LENGTH; i++) d[NAME_AT + i] = get(7);
  return d;
}
/** 19 groups: a byte of the 7 bytes' top bits (bit k = byte k), then the 7 bytes' low 7 bits. */
export function packStream(s) {
  const out = [];
  for (let g = 0; g < STREAM_SIZE; g += 7) {
    let ms = 0;
    for (let k = 0; k < 7; k++) ms |= ((s[g + k] >> 7) & 1) << k;
    out.push(ms, ...Array.from({ length: 7 }, (_, k) => s[g + k] & 0x7f));
  }
  return out;
}
/**
 * The 133 bytes from the 152 sent. The Tempest's own export pads its last group oddly (0x9D0434F0 counts a byte it
 * does not write, then shifts the top-bit byte three more times): there bytes 126 and 127's top bits come as bits 2
 * and 3, not 0 and 1. Both places are read, so a sound exported by the unit keeps its 20th name character (the
 * Tempest's own import loses it when its bit 2 is set).
 */
export function unpackStream(body) {
  const s = new Uint8Array(STREAM_SIZE);
  for (let g = 0, i = 0; g < STREAM_SIZE; g += 7, i += 8) {
    const ms = body[i] ?? 0;
    for (let k = 0; k < 7; k++) s[g + k] = ((body[i + 1 + k] ?? 0) & 0x7f) | (((ms >> k) & 1) << 7);
  }
  const last = body[8 * 18] ?? 0;
  s[126] |= ((last >> 2) & 1) << 7;
  s[127] |= ((last >> 3) & 1) << 7;
  return s;
}

// ------------------------------------------------------------------ messages
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isSound = (raw) => ours(raw) && raw[3] === SOUND_CMD && raw.length === 4 + 152 + 1;
export const soundFrame = (d) => [0xf0, DSI, ID, SOUND_CMD, ...packStream(encodeStream(d)), 0xf7];
export function decodeSound(raw) {
  if (!isSound(raw)) throw new Error('Not a Tempest sound message.');
  return decodeStream(unpackStream(raw.slice(4, -1)));
}
const KINDS = { 0x5c: 'beat (to a pad)', 0x5e: 'project (to RAM)', 0x5f: 'beat (to RAM)', 0x60: 'sound (to RAM)', 0x61: 'project file', 0x62: 'beat file', 0x63: 'sound file',
  0x70: 'sample bank', 0x71: 'Main OS', 0x72: 'Voice OS', 0x73: 'Panel OS', 0x74: 'SAM OS' };

// ------------------------------------------------------------------ names
const char = (c) => (c >= 32 && c < 127 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), char)).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) d[NAME_AT + i] = char(t.charCodeAt(i));
  return d;
}

/** The OS's init sound ("Basic"): every parameter's default from its table. */
export function initSound() {
  const d = new Uint8Array(SOUND_SIZE);
  for (const [p, , , , def] of SOUND) d[p] = def;
  setName(d, NAME_DEFAULT);
  return d;
}

// ------------------------------------------------------------------ parameters
const SECTION_OF = (group) => (/^Oscillator/.test(group) ? 'osc' : /^(Lowpass|Highpass|Amp|Filter Envelope)/.test(group) ? 'filter'
  : /Envelope|^Envelopes/.test(group) ? 'env' : 'mod');
const HELP = {
  'Envelopes/Env Sustain': 'Off is the manual\'s AD Mode: the five envelopes play attack, peak and decay only.',
  'Oscillators/Glide Mode': 'The Tempest\'s SysEx import keeps FixTime and turns the other modes into FixRate (0x9D031C20).',
  'Oscillator 3/Reverse': 'Plays the sample backwards; the Tempest shows 0 / 1.',
  'Oscillator 4/Reverse': 'Plays the sample backwards; the Tempest shows 0 / 1.',
  'Sound/Format Version':'The sound format\'s version: the Tempest exports 3; an older one gets the LFO Restart and Reverse defaults when it loads.',
};
const valueSpec = (kind, a, b) => (kind === 'L' ? { options: LISTS[a].map((t, v) => [v, t.trim() || String(v)]) }
  : kind === 'o' ? { format: (v) => (v - a > 0 && b ? `+${v - a}` : String(v - a)) } : {});
const SAMPLE_OPTIONS = SAMPLES.map((t, v) => [v, t]);
const params = [];
for (const [p, , label, group, , max, kind, a, b] of SOUND) {
  if (kind === 's') {
    if (label !== 'Sample') continue; // the bank is the sample number's high part
    params.push({ key: `p${p}`, label: 'Sample', group, offset: p, size: 2, number: p, section: 'osc', options: SAMPLE_OPTIONS,
      help: 'Sample number = bank x 128 + index (parameters ' + p + ' and ' + (p + 1) + ').',
      get: (d) => Math.min(SAMPLES.length - 1, (d[p + 1] << 7) + (d[p] & 0x7f)), set: (d, v) => { d[p] = v & 0x7f; d[p + 1] = v >> 7; } });
    continue;
  }
  // the Reverse switches show 0 / 1 on the Tempest
  const spec = label === 'Reverse' ? { options: [[0, 'Off'], [1, 'On']] } : valueSpec(kind, a, b);
  const q = { key: `p${p}`, label, group, offset: p, size: 1, number: p, section: SECTION_OF(group), ...spec, get: (d) => d[p], set: (d, v) => { d[p] = v; } };
  if (!spec.options) Object.assign(q, { min: 0, max, control: 'knob' });
  const help = HELP[`${group}/${label}`];
  if (help) q.help = help;
  if (group === 'Sound') q.readOnly = true;
  params.push(q);
}
// each envelope's Peak (stored after the mod paths) goes between its Attack and Decay: delay, attack, peak, decay...
for (const peak of params.filter((p) => p.label === 'Peak')) {
  params.splice(params.indexOf(peak), 1);
  params.splice(params.findIndex((p) => p.group === peak.group && p.label === 'Attack') + 1, 0, peak);
}
export const PARAMS = params;
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filters & Amp' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFOs & Mod Paths' }];
const LAYOUT = ['Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4', 'Oscillators', 'Lowpass Filter', 'Highpass Filter', 'Filter Envelope', 'Amp', 'Amp Envelope',
  'Envelopes', 'Pitch Envelope', 'Aux 1 Envelope', 'Aux 2 Envelope', 'LFO 1', 'LFO 2', ...Array.from({ length: 8 }, (_, k) => `Mod ${k + 1}`), 'Sound'].map((group) => ({ group }));
const KEY = (group, label) => PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { delay: KEY(group, 'Delay'), attack: KEY(group, 'Attack'), hold: KEY(group, 'Peak'), decay: KEY(group, 'Decay'),
  sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });
const GROUP_INFO = Object.fromEntries(['Pitch Envelope', 'Filter Envelope', 'Amp Envelope', 'Aux 1 Envelope', 'Aux 2 Envelope'].map((g) => [g, envelope(g)]));

// ------------------------------------------------------------------ waiting for the Tempest's export
function waitForSound(g, timeout = 90000) {
  return new Promise((resolve, reject) => {
    let off = null;
    const t = setTimeout(() => { off?.(); reject(new Error(`No sound arrived from the Tempest within ${Math.round(timeout / 1000)} s`)); }, timeout);
    off = g.client.on('unsolicited', (_m, raw) => { if (raw && isSound(raw)) { clearTimeout(t); off(); resolve(Uint8Array.from(raw)); } });
  });
}
const EXPORT_STEPS = 'On the Tempest: 16 Sounds, tap the pad, Save/Load, Export Sound in RAM over MIDI, Next, the port, Export Now.';

// ------------------------------------------------------------------ translator (family "dsi-tempest")
const FAMILY = 'dsi-tempest';
const BY = (group, label) => PARAMS.find((p) => p.group === group && p.label === label);
const un = (n, max) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const v = (group, label) => BY(group, label)?.get(d) ?? 0;
  const mix = v('Oscillators', '1/2 Mix');
  const osc = [];
  for (const n of [1, 2]) {
    const shape = v(`Oscillator ${n}`, 'Shape');
    if (!shape) continue;
    osc.push({ wave: shape === 1 ? 'saw' : shape === 2 ? 'triangle' : shape === 3 ? 'saw' : 'pulse', level: un(n === 1 ? 127 - mix : mix, 127),
      semitone: v(`Oscillator ${n}`, 'Pitch') - 36, cents: v(`Oscillator ${n}`, 'Fine') - 50 });
  }
  for (const n of [3, 4]) {
    const s = v(`Oscillator ${n}`, 'Sample');
    if (s > 0 && s < 13 && v(`Oscillator ${n}`, 'Level')) osc.push({ wave: 'noise', level: un(v(`Oscillator ${n}`, 'Level'), 127) });
  }
  const env = (g) => ({ attack: un(v(g, 'Attack'), 127), decay: un(v(g, 'Decay'), 127), sustain: un(v(g, 'Sustain'), 127), release: un(v(g, 'Release'), 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: 'poly' }, osc,
    filter: { type: 'lpf', cutoff: un(v('Lowpass Filter', 'Frequency'), 164), resonance: un(v('Lowpass Filter', 'Resonance'), 127), envDepth: (v('Filter Envelope', 'Amount') - 127) / 127, env: env('Filter Envelope') },
    amp: { level: un(v('Amp', 'Volume'), 127), env: env('Amp Envelope') },
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.sound) { d.set(fromBase64(c.extra.sound).subarray(0, SOUND_SIZE)); r.mapped.push('the whole sound (same family)'); return { data: d, report: r }; }
  const set = (group, label, x, what) => { const p = BY(group, label); if (!p || !Number.isFinite(x)) return; const max = p.options ? p.options.length - 1 : p.max; p.set(d, Math.max(0, Math.min(max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 2);
  [1, 2].forEach((n, i) => {
    const o = oscs[i];
    if (!o) { set(`Oscillator ${n}`, 'Shape', 0); return; }
    set(`Oscillator ${n}`, 'Shape', { saw: 1, triangle: 2, pulse: 54, square: 54, sine: 2 }[o.wave] ?? 1, `oscillator ${n}`);
    if (o.wave === 'sine') r.approximated.push(`oscillator ${n}: sine -> triangle`);
    if (o.semitone != null) set(`Oscillator ${n}`, 'Pitch', 36 + o.semitone);
    if (o.cents != null) set(`Oscillator ${n}`, 'Fine', 50 + o.cents);
  });
  if (oscs.length === 2) set('Oscillators', '1/2 Mix', 127 * ((oscs[1].level ?? 1) / ((oscs[0].level ?? 1) + (oscs[1].level ?? 1) || 1)));
  else if (oscs.length === 1) set('Oscillators', '1/2 Mix', 0);
  const f = c.filter || {};
  set('Lowpass Filter', 'Frequency', (f.cutoff ?? 1) * 164, 'cutoff'); set('Lowpass Filter', 'Resonance', (f.resonance ?? 0) * 127, 'resonance');
  if (f.envDepth != null) set('Filter Envelope', 'Amount', 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [g, e, w] of [['Filter Envelope', f.env, 'filter'], ['Amp Envelope', c.amp?.env, 'amp']]) if (e) for (const s of ['Attack', 'Decay', 'Sustain', 'Release']) if (e[s.toLowerCase()] != null) set(g, s, e[s.toLowerCase()] * 127, `${w} ${s.toLowerCase()}`);
  if (c.amp?.level != null) set('Amp', 'Volume', c.amp.level * 127, 'level');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode: a Tempest that loads the sounds it is sent
function simulate() {
  const st = { sound: initSound() };
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [[0xf0, 0x7e, 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 0x15, 0x00, 0x15, 0xf7]];
      if (isSound(b)) st.sound = decodeSound(b);
      return null;
    },
  };
}

const identity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && raw[6] === ID;

export default {
  simulate,
  coverage: 'Edits the Tempest\'s sounds: all 127 stored parameters (four oscillators with the 464 samples by name, both filters, five envelopes with peak hold, two LFOs, the eight mod paths) and the 20-character name, with the ranges, defaults and texts of its own OS 1.5; takes the sounds the Tempest exports and sends each change as a whole sound to the one selected on the unit; keeps them in the Branch Library. Beats and projects are described, not edited.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity,
  describeIdentity: (raw) => (identity(raw) ? 'Tempest' : null),
  minGap: 15,
  recognise: (raw) => isSound(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID,
  isRequest: () => false,
  describe: (raw) => {
    if (!ours(raw)) return null;
    if (isSound(raw)) return `Tempest sound ${nameOf(decodeSound(raw))}`;
    const k = KINDS[raw[3]];
    return k ? `Tempest ${k}, ${raw.length} bytes` : null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => (isSound(m) ? [{ key: String(i), label: 'Sound', name: nameOf(decodeSound(m)), object: 'sound', data: decodeSound(m), msgs: [m] }] : [])),
  objects: [
    {
      key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SOUND_SIZE, init: initSound, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t), send: (d) => soundFrame(d) },
      warning: () => 'The Tempest answers no request: Get waits for its export (Save/Load, Export Sound in RAM over MIDI), and every change goes as a whole sound to the sound selected on it.',
      fetchOnOpen: false,
      fetch: async (api) => {
        toast(EXPORT_STEPS, 'info', 12000);
        api.g.setBusy?.(1, 'Waiting for the Tempest\'s sound export');
        try { return decodeSound(await waitForSound(api.g)); } finally { api.g.setBusy?.(0); }
      },
      receive: (raw) => (isSound(raw) ? decodeSound(raw) : null),
      sendParam: (p, v, data) => soundFrame(data),
      sendAll: { label: 'Send to the selected sound', build: (data) => soundFrame(data) },
      toSyx: (data) => soundFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isSound(m)) return decodeSound(m); return null; },
      toCommon, fromCommon,
    },
  ],
  requests: [],
};

export const _test = { SOUND, simulate, toCommon, fromCommon, STREAM_SIZE };
