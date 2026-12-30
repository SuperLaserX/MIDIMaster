// Oberheim DPX-1 (OS 2.2; 1.5 the same but for the HDX-20): a player for sampler disks. What it takes over MIDI, read in its own program and run
// there (docs/devices/oberheim-dpx1.md):
//   Cn p      preset p. With an HDX-20 hard disk p from 52 on loads bank p - 52 instead (52: the disk in its drive); so does p 0-51 after CC 31 at 64+
//   Bn 00-79  controllers: the sounds of the loaded disk decide which ones do something. Samples sent over MIDI use 1, 7 and 64
//   Bn 7B 7D  notes off, omni on: only while it is on one channel. 7C, 7E and 7F change nothing
//   F0 7E     MIDI Sample Dump Standard (oberheim-dpx1-samples.js). No SysEx of its own, no identity
// Its panel sends the program change of the preset that is chosen there.
import { formDialog } from '../../core/ui/dom.js';
import { programChoices } from '../generic/program-list.js';
import { headerOf } from './yamaha-sample-rates.js';
import { samplesPage, simulateSamples, stateOf } from './oberheim-dpx1-samples.js';

const ch = (ctx) => (ctx?.channel ?? 0) & 15, cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v & 127];
const PRESETS = 100, OWN = 52, BANKS = 19;
const B = { preset: 0, hdx: 1, volume: 2, vibrato: 3, sustain: 4, number: 5, value: 6, disk: 7 }, SIZE = 8;
const KNOWN = { 2: 'Breath', 4: 'Foot', 5: 'Portamento time', 11: 'Expression', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft pedal' };
const OTHERS = Array.from({ length: 122 }, (_, n) => n).filter((n) => ![1, 7, 31, 64].includes(n)); // (31: see above)
const DISKS = [[0, 'Any'], [1, 'Mirage'], [2, 'Prophet 2000 / 2002'], [3, 'Emulator II']], COUNT = [PRESETS, 48, 12, 99];
/** What preset n does with a Mirage disk (Owner's Manual p. 36): 16 for both halves, 16 for the lower, 16 for the upper one. */
export function mirageText(n) {
  const half = ['Upper + lower', 'Lower', 'Upper'][n >> 4], k = n & 15;
  return k < 12 ? `${half} sound ${(k % 3) + 1}, program ${Math.floor(k / 3) + 1}` : `${half} to program ${k - 11}`;
}
const presets = (d) => programChoices(null, { count: Math.min(d[B.hdx] ? OWN : PRESETS, COUNT[d[B.disk]] ?? PRESETS) }).map(([n, t]) => [n, d[B.disk] === 1 ? `${t} ${mirageText(n)}` : d[B.disk] > 1 ? `${t} (${n + 1} on the sampler)` : t]);
const range = { min: 0, max: 127, control: 'knob' };
export const PARAMS = [
  { key: 'preset', label: 'Preset', group: 'Preset', options: presets([]), dynamic: (d) => ({ options: presets(d) }), noRandom: true, help: 'The number on its display. Which ones exist depends on the disk; its ERROR lamp flashes for others' },
  { key: 'hdx', label: 'HDX-20 hard disk', group: 'Preset', options: [[0, 'Not connected'], [1, 'Connected']], noRandom: true, help: 'Tells the editor what is connected; nothing is sent. With an HDX-20, programs from 52 on load a bank instead of choosing a preset' },
  { key: 'volume', label: 'Volume', group: 'Controllers', ...range, help: 'CC 7. The unit sets it to 127 with each preset; the page sends this value again after a preset is chosen here' },
  { key: 'vibrato', label: 'Vibrato', group: 'Controllers', ...range, help: 'CC 1, the modulation wheel' },
  { key: 'sustain', label: 'Sustain', group: 'Controllers', options: [[0, 'Off'], [127, 'On']], control: 'switch', noRandom: true, help: 'CC 64' },
  { key: 'number', label: 'Controller', group: 'Other controller', options: OTHERS.map((n) => [n, `CC ${n}${KNOWN[n] ? ` ${KNOWN[n]}` : ''}`]), noRandom: true, help: 'The controller that Value sends. Choosing it sends nothing' },
  { key: 'value', label: 'Value', group: 'Other controller', ...range, noRandom: true },
  { key: 'disk', label: 'Disk from', group: 'Preset', options: DISKS, noRandom: true, help: 'Names the presets as the sampler that made the disk does. Nothing is sent' },
].map((p) => ({ ...p, offset: B[p.key], size: 1, section: 'all', min: p.min ?? 0, max: p.max ?? Math.max(...p.options.map((o) => o[0])) }));
export function init() { const d = new Uint8Array(SIZE); d[B.volume] = 127; d[B.number] = 11; return d; }
const program = (d, ctx) => (d[B.hdx] && d[B.preset] >= OWN ? [] : [[0xc0 | ch(ctx), d[B.preset]]]);
/** The messages of one setting. */
export function paramMsgs(key, d, ctx) {
  if (key === 'preset') { const p = program(d, ctx); return p.length ? [...p, cc(ctx, 7, d[B.volume])] : p; } // (each preset sets the volume to 127)
  if (key === 'value') return [cc(ctx, d[B.number], d[B.value])];
  const n = { volume: 7, vibrato: 1, sustain: 64 }[key]; return n ? [cc(ctx, n, d[B[key]])] : [];
}

const link = { g: null, off: null };
/** The preset chosen on the unit's panel is chosen on the page. (In omni it sends on channel 1.) */
function follow(g) {
  if (link.g === g) return; link.off?.(); link.g = g; link.off = null; if (!g?.transport?.on) return;
  link.off = g.transport.on('midi', (m) => { const d = g.objectData?.sound; if (!d || (m[0] !== 0xc0 && m[0] !== (0xc0 | ch(g.ctx))) || m[1] >= PRESETS) return; d[B.preset] = m[1]; g.emit?.('object', 'sound'); });
}
/** Asks what to load from the HDX-20 and sends it. */
export async function loadBank(api, form = formDialog) {
  if (!api.data[B.hdx]) { api.toast('This needs the HDX-20 hard disk. Set "HDX-20 hard disk" to Connected first.', 'warn', 6000); return false; }
  if (!api.needsConnection()) return false;
  const r = await form('Load a bank', [{ key: 'bank', label: 'Load', type: 'select', value: '1', options: [...Array.from({ length: BANKS }, (_, i) => ({ value: String(i + 1), label: `Bank ${i + 1}` })), { value: '0', label: 'The disk in its drive' }] }], 'Load', 'This replaces the presets and samples in the memory of the DPX-1.');
  if (!r) return false;
  api.send([[0xc0 | ch(api.ctx), OWN + Number(r.bank)]]); if (api.g) Object.assign(stateOf(api.g), { list: null, adds: false });
  return false;
}
const command = (label, title, build, said) => ({ label, title, sends: false, run: async (api) => { if (api.needsConnection()) { api.send(build(api.ctx)); if (said) api.toast(said, 'info', 8000); } return false; } });

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, cols: 2, init, params: PARAMS, name: () => '', mainlib: false, generator: false,
  layout: [{ group: 'Preset' }, { group: 'Controllers' }, { group: 'Other controller' }],
  note: 'The DPX-1 plays the disk that is loaded; its sounds cannot be changed. It does not send its values: a control is right once you move it here.',
  groupInfo: {
    Preset: { note: 'The page follows when a preset is chosen on the unit.' },
    Controllers: { note: 'They work when Controllers (CE) is on at the unit and the sounds of the disk use them.' },
    'Other controller': { note: 'For disks whose sounds use another controller. The number is set on the sampler that made the disk.' },
  },
  sendParam: (p, _v, d, ctx) => paramMsgs(p.key, d, ctx),
  sendAll: { label: 'Send all', title: 'The preset, then volume, vibrato and sustain', memory: false, needs: 'cc', build: (d, ctx) => [...program(d, ctx), ...['volume', 'vibrato', 'sustain'].flatMap((k) => paramMsgs(k, d, ctx))] },
  actions: [
    { label: 'Load a bank…', title: 'From the HDX-20 hard disk, or the disk in its drive (OS 2.1 or later, not in the manual)', sends: false, run: (api) => loadBank(api) },
    command('All notes off', 'Stop notes that hang (CC 123). It works while the unit is on one channel', (ctx) => [cc(ctx, 123, 0)]),
    command('Receive on all channels', 'Omni on (CC 125)', (ctx) => [cc(ctx, 125, 0)], 'The unit now receives on all channels. Only its panel (MIDI CHANNEL) sets one channel again.'),
  ],
};

// ------------------------------------------------------------------ demo mode: what the unit does with each message
const OMNI = 16;
export function simulate({ channel = 0, hdx = false } = {}) {
  const samples = simulateSamples(), st = { preset: 0, channel, hdx, cc: new Uint8Array(128), held: new Set(), loaded: null, samples }; st.cc[7] = 127;
  return { state: st, handle(m) {
    if (m[0] === 0xf0) return m[1] === 0x7e ? samples.handle(m) : [];
    const kind = m[0] & 0xf0, c = m[0] & 15; if (m[0] >= 0xf0 || (st.channel !== OMNI && c !== st.channel)) return [];
    if (kind === 0x90 && m[2]) st.held.add(m[1]); else if (kind === 0x80 || kind === 0x90) st.held.delete(m[1]);
    else if (kind === 0xc0) {
      if (st.hdx && (m[1] >= OWN || st.cc[31] >= 64)) { st.loaded = m[1] >= OWN ? m[1] - OWN : m[1]; st.cc[31] = 0; samples.disk = true; } else { st.preset = m[1]; st.cc[7] = 127; }
    } else if (kind === 0xb0) {
      if (m[1] < 122) st.cc[m[1]] = m[2]; else if (st.channel !== OMNI) { if (m[1] === 123) st.held.clear(); if (m[1] === 125) st.channel = OMNI; }
    }
    return [];
  } };
}

const SDS = { 1: 'sample', 2: 'sample data', 3: 'request: sample', 0x7c: 'wait', 0x7d: 'cancel', 0x7e: 'send again', 0x7f: 'received' };
const isSds = (m) => m?.[0] === 0xf0 && m[1] === 0x7e && SDS[m[3]];
export default {
  coverage: 'Chooses presets and follows its panel, sends every controller, loads banks from an HDX-20 hard disk (undocumented). Its samples go to WAV files and back. Not over MIDI: tuning, filter level, transpose and the other panel settings, disks. Checked with its own OS 2.2 and 1.5 in an emulator, not on hardware.',
  deviceId: false, identity: false, sds: false, minGap: 2,
  gapAfter: (m) => ((m[0] & 0xf0) === 0xc0 ? 100 : 0), // (what comes sooner is lost: it sets the controllers when it has the preset)
  simulate: (o) => simulate(o), status: (g) => { follow(g); return []; },
  unitSetup: [
    { name: 'MIDI CHANNEL', value: 'The channel of this editor, or on (omni)', where: 'Function button until MIDI CHANNEL is lit', need: 'presets, controllers and notes.', required: true },
    { name: 'Controllers (CE)', value: 'on', where: 'Function button until MIDI CONTROLLER is lit', need: 'volume, vibrato and sustain.', more: 'CE stands for Controller Enable (OS 2.2). Older versions show on or oF at once.' },
    { name: 'MIDI Echo (EC)', value: 'oF', where: 'MIDI CONTROLLER, then >', need: 'sample transfers.', more: 'With it on, the unit sends back what it receives. OS 2.1 or later.' },
  ],
  recognise: () => false, isOwn: () => false,
  describe: (m) => { if (!isSds(m)) return null; const s = headerOf(m); return `DPX-1 ${SDS[m[3]]}${s ? ` ${s.n}: ${s.words} words at ${s.rate} Hz` : m[3] === 3 ? ` ${m[4] | (m[5] << 7)}` : ''}`; },
  objects: [sound], pages: [samplesPage],
  midiNotes: [
    'Notes with velocity, pitch bend and pressure, as the sounds of the disk use them.',
    'With OMNI on it ignores all notes off, and no message sets it to one channel. Mono and poly mode messages change nothing.',
    'Samples sent over MIDI: note 60 is the natural pitch. Very high notes sound an octave or more lower.',
    'It has no SysEx of its own and does not answer an identity request.',
  ],
};
export const _test = { sound, B, OWN };
