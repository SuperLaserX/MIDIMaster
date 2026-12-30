// Melbourne Instruments Nina (3.3.0): twelve voices, analog oscillators and filter, a wavetable or "macro" oscillator, two states with a morph. Its
// presets, patterns and layer setups do not go over MIDI: they are JSON files on a USB stick. Over MIDI it takes and sends controllers. Built from its
// manuals and the data files of its system, checked with its own program in our emulator. docs/devices/melbourne-instruments-nina.md.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { tableToWav, readSound, readFrames } from '../../core/wavetable/files.js';
import { steps } from './cc-live.js';
import { openTable, fx } from './cc-unknown.js';
import { CONTROLLERS, FACTORY_WAVES } from './melbourne-nina-data.js';
import * as X from './melbourne-nina-protocol.js';
import * as S from './melbourne-nina-sound.js';
import * as K from './melbourne-nina-bank.js';
import { patternsView, layersView, stepsView } from './melbourne-nina-pages.js';
import { toCommon, fromCommon } from './melbourne-nina-translate.js';

const base = (n) => String(n ?? '').replace(/^.*[\\/]/, '').replace(/\.json$/i, '').replace(/^\d{3}_/, '');
const fileOf = (n, b) => (/\.json$/i.test(String(n ?? '')) ? X.readPatch(b, base(n).slice(0, X.NAME_ROOM)) : null);

// ------------------------------------------------------------------ demo: presets of our own
function demoPatch(name, edit) { const d = X.initPatch(name); for (const [p, v] of Object.entries(edit)) for (const l of p[0] === '!' ? [X.COMMON] : [X.STATE_A, X.STATE_B]) X.setValue(d, l, p.replace('!', ''), Math.fround(v)); return d; }
export function demoBank() {
  const b = K.newBank('DEMO'), put = (n, d) => b.items.set(n, { name: X.nameOf(d), bytes: X.writePatch(d) });
  put(1, X.initPatch('ONE_OSC')); put(2, demoPatch('TWO_SAWS', { '~Mix_VCO_2': 0.8, '~VCO_2_Tune_Fine': 0.506, '~VCF_Cutoff': 0.6, '~VCF_Env_Mod': 0.7, '~VCF_Sustain': 0.4, '~VCA_Release': 0.3 }));
  const slow = demoPatch('SLOW_TABLE', { '~Mix_VCO_1': 0, '~Mix_Wave': 1, '~VCA_Attack': 0.5, '~VCA_Release': 0.6, '~Mod_LFO_1:OSC_3_Shape': 0.8, '~LFO_1_Rate': 0.2, '!%Reverb_Level': 0.4, '!%FX_Send_Level': 0.5 }); for (const l of [X.STATE_A, X.STATE_B]) X.setWave(slow, l, 'Harmonics'); put(3, slow);
  const morph = demoPatch('MORPH_BASS', { '~VCO_1_Tune_Octave': 1 / 5, '~VCF_Env_Mod': 0.8, '~VCF_Sustain': 0 }); X.setValue(morph, X.STATE_A, '~VCF_Cutoff', 0.25); X.setValue(morph, X.STATE_B, '~VCF_Resonance', 0.75); put(4, morph); return b;
}
const ready = (g) => { if (g.demo && !K.bankOf(g)) K.setBank(g, demoBank()); };

// ------------------------------------------------------------------ pages
const places = (b) => Array.from({ length: K.PRESETS }, (_, i) => ({ value: String(i + 1), label: `${String(i + 1).padStart(3, '0')} ${b?.items.get(i + 1)?.name ?? '(empty)'}` }));
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', notLive: true, size: X.PATCH_BYTES, init: () => X.initPatch(), params: S.PARAMS, sections: S.SECTIONS, layout: S.LAYOUT, groupInfo: S.INFO, cols: 4,
  name: X.nameOf, setName: (d, t) => { X.setName(d, K.cleanName(t)); }, nameField: { length: K.NAME_LENGTH, chars: K.NAME_CHARS, upper: true, help: `Up to ${K.NAME_LENGTH} characters: A to Z, 0 to 9, _ and -`, get: X.nameOf, set: (d, t) => X.setName(d, t) },
  note: 'Values are those of the Nina\'s own display. A preset has two states, A and B. The Nina does not take presets over MIDI: save this one in a bank (Bank page), then import the bank from a USB stick.',
  actions: [
    { label: 'Save in the bank', title: 'Into a place of the bank on the Bank page', run: async (api) => { ready(api.g); const b = K.bankOf(api.g), free = b?.open ?? places(b).findIndex((_, i) => !b?.items.has(i + 1)) + 1, f = await api.form('Save in the bank', [{ key: 'n', label: 'Place', type: 'select', value: String(free || 1), options: places(b) }], 'Save'); if (!f) return; const t = await K.savePreset(api.g, Uint8Array.from(api.data), Number(f.n), api.dialogs); if (t) api.toast(`${t} is in the bank. Save the bank as a file on the Bank page.`, 'good', 3500); } },
    { label: 'Open file', title: 'A single .json preset', run: async (api) => { const [f] = await (api.pickFiles ?? pickFiles)('.json', false) ?? []; if (!f) return; const d = fileOf(f.name, new Uint8Array(await f.arrayBuffer())); if (!d) throw new Error('This is no preset of a Nina.'); api.g.setObjectData('patch', d, { unsent: true }); api.toast(`${X.nameOf(d)} is open.`, 'good', 2500); } },
    { label: 'Save as file', title: 'A .json file, as in a bank', run: (api) => (api.download ?? downloadBlob)(X.writePatch(api.data), `001_${K.cleanName(X.nameOf(api.data)) || 'PRESET'}.json`) },
    { label: 'Copy A to B', title: 'State B becomes the same as state A', run: (api) => { const d = Uint8Array.from(api.data); S.copyState(d, X.STATE_A, X.STATE_B); api.setData(d); } },
    { label: 'Copy B to A', title: 'State A becomes the same as state B', run: (api) => { const d = Uint8Array.from(api.data); S.copyState(d, X.STATE_B, X.STATE_A); api.setData(d); } },
  ],
  toCommon, fromCommon, generator: { exclude: ['Source', 'Sequencer', 'Arpeggiator', 'Options', 'Play', 'Sources to Morph'] },
};
/** A controller sets its value to controller / 127; the Nina then shows it in its own numbers, or takes a place in a list. */
function ccView(p) {
  if (!p) return {}; const r = S.rowOf(p), n = r.list?.length; if (!n) return { format: (v) => S.textOf(r, v / 127), parse: (t) => { const v = S.typedOf(r, t); return v === null ? null : Math.round(v * 127); }, ...(r.shows ? { center: 63.5 } : {}) };
  return steps(...r.list.map((t, i) => [Array.from({ length: 128 }, (_, v) => v).find((v) => S.placeOf(v / 127, n) === i), t]));
}
const table = openTable(CONTROLLERS.map(([cc, label, group, p]) => fx(`cc${cc}`, 'all', group, label, cc, { def: null, help: `Controller ${cc}`, ...ccView(p) })), { programs: true });
const live = table.page({
  key: 'live', page: 'Live controls', icon: '◎', label: 'Live controls', unit: 'Nina', mainlib: false, generator: false, groupInfo: { EG1: { envelope: false }, EG2: { envelope: false } }, // no graph while values are not known
  note: 'The controllers of the Nina, on the MIDI channel of the layer, both ways. Values are those of the display; a controller has 128 steps.',
  plainAction: false, actions: [{ label: 'Select a preset...', title: 'Sends Bank Select and Program Change to the layers on this MIDI channel', run: async (api) => {
  const b = K.bankOf(api.g), f = await api.form('Select a preset', [{ key: 'bank', label: 'Bank', type: 'select', value: '1', options: Array.from({ length: 127 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })) }, { key: 'n', label: 'Preset', type: 'select', value: '1', options: places(b).map((o) => (b ? o : { ...o, label: o.value })) }], 'Select', `${b ? `The names are those of the bank that is open here (${b.name}). ` : ''}Changes on the Nina that you have not saved there are lost.`);
  if (!f) return; const ch = (api.ctx?.channel ?? 0) & 15; for (const m of [[0xb0 | ch, 0, Number(f.bank) - 1], [0xc0 | ch, Number(f.n) - 1]]) api.send(m); api.setData(table.init());
} }],
});

// ------------------------------------------------------------------ wavetables
const wavetables = {
  frameLength: 2048, frames: { min: 1, max: 256 }, depth: 16, names: { length: 40, chars: /[\w-]/ }, note: 'WAV files of 1 to 256 waves with 2048 samples each, 16 bit. They go into the bank that is open, and with it to the Nina.',
  help: `The Nina holds ${K.WAVES} wavetables: ${FACTORY_WAVES.length} of its own, the others yours. It takes them with a bank (Import Bank) or from ${K.WAVES_FILE} (Import Wavetables); both are on the Bank page.`,
  labels: {
    read: { text: 'Take from the bank', title: 'Open the wavetable that is selected in the bank' }, slot: 'The place in the bank that is open',
    send: { text: 'Put in the bank', title: 'Into the bank that is open. Save the bank on the Bank page', done: 'In the bank. Save the bank as a file on the Bank page.',
      ask: (t, slot, g) => { const n = K.cleanWave(slot === '+' || !slot ? t.name : slot); return `Put "${n}" in the bank?${K.bankOf(g)?.waves.has(n) ? ' It replaces the wavetable with this name.' : ''}`; } },
  },
  slots: (g) => { ready(g); return [{ id: '+', label: 'The bank, as a new wavetable' }, ...[...(K.bankOf(g)?.waves.keys() ?? [])].map((n) => ({ id: n, label: n }))]; },
  read: async (g, slot) => { const b = K.bankOf(g)?.waves.get(slot); if (!b) throw new Error('Select a wavetable of the bank first.'); return waveTable(b, slot); },
  send: async (g, t, slot) => { K.putWave(g, slot === '+' || !slot ? t.name : slot, new Uint8Array(tableToWav(t, { bits: 16, rate: 44100 }))); },
};
/** A wavetable file: waves of 2048 samples, or 64 waves of 256 (WaveEdit), which the Nina resamples. */
function waveTable(bytes, name) { const s = readSound(Uint8Array.from(bytes).buffer), cut = s.samples.length === 64 * 256 && s.stated?.clm !== 2048 ? 256 : 2048; return { name, frameLength: 2048, frames: readFrames(s, { length: 2048, cut }).frames }; }

export default {
  coverage: 'Edits the files of the Nina: presets (both states, the modulation matrix, the effects, the arpeggiator, the step sequencer), pattern banks with parameter locks, layer setups and wavetables of your own. Live control of 44 controllers. Values and files are checked with the unit\'s own program (3.3.0) in our emulator, not on hardware. Global settings are in no file that the Nina gives out.',
  fromDocs: true, noSysex: true, deviceId: false, identity: false, speedTest: false,
  ports: { input: /nina/i, output: /nina/i },
  unitSetup: [
    { name: 'MIDI Channel', value: 'your channel, or 0 for all', where: 'LAYER key', need: 'the Live controls page.', required: true, more: 'Each of the four layers has a channel of its own.' },
    { name: 'Midi Echo Filter', value: 'Echo Filter or No filter', where: 'SYSTEM soft-key, Global Settings', need: 'the Live controls page.', more: 'Filter All makes the Nina ignore every controller.' },
  ],
  recognise: () => false, isOwn: () => false, requests: [], simulate: () => table.simulate(),
  files: [{ kind: 'melbourne-nina-preset', label: 'Nina preset', accept: '.json', ext: '.json', identify: (b, n) => { const d = fileOf(n, b); return d ? { name: X.nameOf(d), notes: 'preset' } : null; }, patches: (b, e) => { const d = fileOf(e?.name, b); return d ? [{ object: 'patch', name: X.nameOf(d), data: d }] : []; },
    actions: [{ label: 'Open', title: 'On the Patch page', run: async (api, e) => { api.g.setObjectData('patch', fileOf(e.name, e.bytes), { unsent: true }); api.toast('The preset is on the Patch page.', 'good', 2500); } }] }],
  readFile: (n, b) => { const d = fileOf(n, b); return d ? [{ object: 'patch', name: X.nameOf(d), data: d }] : null; },
  pages: [{ key: 'bank', label: 'Bank', icon: '▤', view: (root, g) => { ready(g); return K.bankPage(root, g); } }, { key: 'steps', label: 'Step sequencer', icon: '▦', view: stepsView }, { key: 'patterns', label: 'Patterns', icon: '▦', view: patternsView }, { key: 'layers', label: 'Layers', icon: '▥', view: layersView }],
  wavetables, objects: [patch, live],
  midiNotes: ['Presets, patterns and layers do not go over MIDI: the Nina reads them from a USB stick.', 'Bank Select is controller 0 alone: 0 to 126 for banks 1 to 127. It counts for the next Program Change. Program Change 0 to 126 selects presets 1 to 127.'],
  _test: { table, waveTable, demoPatch },
};
