// Teenage Engineering OP-1 (the first one): its patch and drum kit files. The maker publishes no controllers for it, so it has no live page.
// Its program was not opened (docs/devices/teenage-engineering-op-1.md): fromDocs.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { AUDIO_FILE, probe, readAudio, wavBytes, timeText } from '../../core/sample/file.js';
import { convert } from '../../core/sample/convert.js';
import * as player from '../../core/sample/player.js';
import * as F from './teenage-op1-file.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), PAGE = { synth: 'Synth patch', drum: 'Drum kit' }, names = new WeakMap(); // g -> { kind: the name of the open file }
const shut = (d) => (F.isOpen(d) ? {} : { hidden: true }), seconds = (f) => `${(f / F.RATE).toFixed(4)} s`;
const typedSeconds = (t) => { const m = /-?\d+(?:[.,]\d+)?/.exec(String(t)); return m ? Math.round(Number(m[0].replace(',', '.')) * F.RATE) : null; };
const base = (f) => String(f ?? '').replace(/^.*[\\/]/, ''), stem = (f) => base(f).replace(/\.[^.]*$/, '');

// ------------------------------------------------------------------ the settings
const raw = (kind, list, i, label, group, more = {}) => { const at = F.listAt(kind, list) + i; return { key: `${list}${i + 1}`, label, group, offset: 0, control: 'number', min: -32768, max: 32767, get: (d) => F.int(d, at), set: (d, v) => F.putInt(d, at, v), dynamic: shut, ...more }; };
/** A list of known values; another value in the file is shown as its number and kept. */
const known = (kind, list, i, label, group, options, more = {}) => { const p = raw(kind, list, i, label, group, more); return { ...p, control: 'list', options, dynamic: (d) => { if (!F.isOpen(d)) return { hidden: true, options }; const v = F.int(d, F.listAt(kind, list) + i); return { options: options.some(([o]) => o === v) ? options : [...options, [v, `Other (${v})`]] }; } }; };
const flag = (at, key, label, group) => ({ key, label, group, offset: at, size: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', dynamic: shut });
const fact = (key, label, group, text) => ({ key, label, group, offset: 0, control: 'number', min: 0, max: 0, readOnly: true, generator: false, get: () => 0, set: () => {}, dynamic: (d) => (F.isOpen(d) ? { format: () => text(F.facts(d)) } : { hidden: true }) });
/** What an empty page shows. */
const nothing = { key: 'nofile', label: 'File', group: 'File', offset: 0, control: 'number', min: 0, max: 0, readOnly: true, generator: false, get: () => 0, set: () => {}, format: () => 'None open. Press Open file.', dynamic: (d) => (F.isOpen(d) ? { hidden: true } : {}) };
const octaves = range(5).map((i) => [i - 2, `${i > 2 ? '+' : ''}${i - 2}`]);
const octave = { key: 'octave', label: 'Octave', group: 'Patch', offset: 4, options: octaves, control: 'list', get: (d) => (d[4] << 24) >> 24, set: (d, v) => { d[4] = v & 255; }, dynamic: (d) => { if (!F.isOpen(d)) return { hidden: true, options: octaves }; const v = (d[4] << 24) >> 24; return { options: Math.abs(v) < 3 ? octaves : [...octaves, [v, `Other (${v})`]] }; } };
const length = (f) => timeText(f.frames / F.RATE);
const common = (kind) => [
  fact('fxtype', 'Type', 'Effect', (f) => f.fx), flag(2, 'fx', 'Effect', 'Effect'), ...range(8).map((i) => raw(kind, 'fx_params', i, `Value ${i + 1}`, 'Effect')),
  fact('lfotype', 'Type', 'LFO', (f) => f.lfo), flag(3, 'lfo', 'LFO', 'LFO'), ...range(8).map((i) => raw(kind, 'lfo_params', i, `Value ${i + 1}`, 'LFO')),
];
const MODES = [[2048, 'Poly'], [5120, 'Mono'], [11264, 'Legato'], [14336, 'Unison']];
const synthParams = [
  nothing,
  fact('engine', 'Engine', 'Patch', (f) => f.engine), octave, fact('length', 'Sound in the file', 'Patch', length),
  ...range(8).map((i) => raw('synth', 'knobs', i, `Value ${i + 1}`, 'Engine')),
  ...['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => raw('synth', 'adsr', i, l, 'Envelope')),
  known('synth', 'adsr', 4, 'Play mode', 'Play', MODES), raw('synth', 'adsr', 5, 'Portamento', 'Play', { help: '64 is off' }), raw('synth', 'adsr', 6, 'Value 7', 'Play'), raw('synth', 'adsr', 7, 'Value 8', 'Play'),
  ...common('synth'),
];
const PLAY = [[4096, 'While held'], [8192, 'Once'], [18432, 'Loop']], WAY = [[8192, 'Forward'], [18432, 'Reverse']];
const place = (list, i, label, group) => { const at = F.listAt('drum', list) + i; return { key: `${list}${i + 1}`, label, group, section: 'keys', offset: 0, control: 'number', min: 0, max: F.LAST, format: seconds, parse: typedSeconds, get: (d) => F.frameOf(d, list, i), set: (d, v) => { if (F.frameOf(d, list, i) !== v) F.putInt(d, at, v * F.UNIT); }, dynamic: shut }; };
const drumParams = [
  { ...nothing, section: 'keys' }, { ...nothing, key: 'nofile2', section: 'whole' },
  ...range(F.KEYS).flatMap((i) => { const group = `Key ${i + 1}`, at = { section: 'keys' }; return [place('start', i, 'Start', group), place('end', i, 'End', group), raw('drum', 'pitch', i, 'Pitch', group, at), raw('drum', 'volume', i, 'Level', group, at), known('drum', 'playmode', i, 'Play', group, PLAY, at), known('drum', 'reverse', i, 'Direction', group, WAY, at)]; }),
  ...[octave, fact('length', 'Sound in the file', 'Patch', length), ...range(8).map((i) => raw('drum', 'dyna_env', i, `Value ${i + 1}`, 'Dynamic envelope')), ...common('drum')].map((p) => ({ ...p, section: 'whole' })),
];

// ------------------------------------------------------------------ files
const pick = (api, accept, many = false) => (api.pickFiles ?? pickFiles)(accept, many), save = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name);
async function openFile(api, kind) {
  const [f] = await pick(api, '.aif,.aiff,.aifc') ?? []; if (!f) return; const d = F.read(new Uint8Array(await f.arrayBuffer())), got = F.kindOf(d);
  names.set(api.g, { ...names.get(api.g), [got]: base(f.name) }); api.g.setObjectData(got, d); if (got !== kind) api.toast(`This is a ${got === 'drum' ? 'drum kit: it is on the Drum kit' : 'synth patch: it is on the Synth patch'} page.`, 'good', 4000);
}
const opened = (api) => { if (F.isOpen(api.data)) return true; api.toast('Open a file first.', 'warn'); return false; };
const fileName = (api, kind) => stem(names.get(api.g)?.[kind] ?? '') || F.nameOf(api.data).replace(/[^\w -]/g, '_') || 'op-1';
const float = (values) => [Float32Array.from(values, (x) => x / 32768)];
const wavOf = (values) => wavBytes({ channels: float(values), rate: F.RATE, bits: 16 });
const part = (d, i) => { const from = F.frameOf(d, 'start', i), to = F.frameOf(d, 'end', i); return F.sound(d).subarray(from, Math.max(from, to + 1)); };
/** An audio file as the values of an OP-1 file: mono, 16-bit, 44.1 kHz. A file that is this already keeps every value. */
async function values(file) {
  if (!AUDIO_FILE.test(file.name)) throw new Error(`${base(file.name)} is not a WAV or AIFF file.`); const info = await probe(file); if (info.problem) throw new Error(`${base(file.name)}: ${info.problem}.`);
  let s = readAudio(new Uint8Array(await file.arrayBuffer())); if (s.rate !== F.RATE || s.channels.length > 1 || s.bits !== 16 || s.float) s = readAudio(await convert(s, { rate: F.RATE, bits: 16, float: false, channels: 1 }));
  return Int16Array.from(s.channels[0], (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32768))));
}
const tooLong = (n) => { if (n > F.DRUM_FRAMES) throw new Error(`That is ${timeText(n / F.RATE)} of sound. A kit holds 12 seconds.`); };
const keyList = (extra = []) => [...extra, ...range(F.KEYS).map((i) => ({ value: String(i), label: `Key ${i + 1}` }))];
const openAction = (kind) => ({ label: 'Open file', sends: false, title: 'An .aif file from the synth or drum folder of the OP-1', run: (api) => openFile(api, kind) });
const saveAction = (kind) => ({ label: 'Save file', sends: false, title: 'An .aif file for the OP-1. Keep the file you opened as a backup', run: (api) => { if (opened(api)) save(api, F.write(api.data), `${fileName(api, kind)}.aif`); } });
const synthActions = [openAction('synth'), saveAction('synth'),
  { label: 'Play sound', sends: false, title: 'The sound in the file, on this computer. It is a sample, or a preview of the patch as it was stored', run: (api) => { if (opened(api)) return player.play({ channels: float(F.sound(api.data)), rate: F.RATE }); } },
  { label: 'Save as WAV', sends: false, title: 'The sound in the file', run: (api) => { if (opened(api)) save(api, wavOf(F.sound(api.data)), `${fileName(api, 'synth')}.wav`); } },
  { label: 'Load WAV', sends: false, title: 'Another sound for a sampler patch, of the same length', run: async (api) => {
    if (!opened(api)) return; if (F.facts(api.data).engine !== 'sampler') { api.toast('Only a patch of the sampler engine plays the sound in its file. Here it is a preview.', 'warn', 5000); return; }
    const [f] = await pick(api, '.wav,.wave,.aif,.aiff') ?? []; if (!f) return; const v = await values(f), n = F.facts(api.data).frames;
    if (v.length !== n) throw new Error(`The new sound must be as long as the old one: ${n} samples at 44.1 kHz. This one has ${v.length}. How the loop points of a sampler patch count is not known.`); api.g.setObjectData('synth', F.withSound(api.data, v), { unsent: true });
  } },
];
const drumActions = [openAction('drum'), saveAction('drum'),
  { label: 'Play key', sends: false, title: 'The part of a key, on this computer, without pitch and effects', run: async (api) => { if (!opened(api)) return; const r = await api.form('Play key', [{ key: 'n', label: 'Key', type: 'select', value: '0', options: keyList() }], 'Play'); if (!r) return; const v = part(api.data, Number(r.n)); if (v.length) await player.play({ channels: float(v), rate: F.RATE }); } },
  { label: 'Save as WAV', sends: false, title: 'The whole sound, or the part of one key', run: async (api) => {
    if (!opened(api)) return; const r = await api.form('Save as WAV', [{ key: 'n', label: 'Sound', type: 'select', value: 'all', options: keyList([{ value: 'all', label: 'Whole sound' }]) }], 'Save'); if (!r) return;
    const v = r.n === 'all' ? F.sound(api.data) : part(api.data, Number(r.n)); if (!v.length) { api.toast('This key has no sound.', 'warn'); return; } save(api, wavOf(v), `${fileName(api, 'drum')}${r.n === 'all' ? '' : ` key ${Number(r.n) + 1}`}.wav`);
  } },
  { label: 'Load WAV', sends: false, title: 'Another sound for the whole kit, up to 12 seconds. The keys keep their places', run: async (api) => {
    if (!opened(api)) return; const [f] = await pick(api, '.wav,.wave,.aif,.aiff') ?? []; if (!f) return; const v = await values(f); tooLong(v.length); const r = F.replaceSound(api.data, v); api.g.setObjectData('drum', r.data, { unsent: true });
    api.toast(r.moved ? `The new sound is shorter: ${r.moved} keys now end with it.` : 'The keys keep their places.', r.moved ? 'warn' : 'good', 5000);
  } },
  { label: 'Kit from WAV files', sends: false, title: 'Up to 24 files, by name, one a key. It replaces the sound and all starts and ends', run: async (api) => {
    if (!opened(api)) return; const files = [...await pick(api, '.wav,.wave,.aif,.aiff', true) ?? []].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })); if (!files.length) return;
    if (files.length > F.KEYS) throw new Error(`A kit has ${F.KEYS} keys. You chose ${files.length} files.`); const list = []; for (const f of files) list.push(await values(f)); tooLong(list.reduce((n, x) => n + x.length, 0));
    api.g.setObjectData('drum', F.layOut(api.data, list), { unsent: true }); api.toast(`${files.length} sounds on the first keys.${files.length < F.KEYS ? ' The other keys play the last one.' : ''}`, 'good', 4000);
  } },
];

// ------------------------------------------------------------------ the pages
const nameField = { length: F.NAME_LENGTH, allow: (c) => c >= 32 && c < 127 && c !== 34 && c !== 92, get: F.nameOf, set: (d, t) => F.putName(d, t), help: 'The name in the patch data. The OP-1 lists files by their file name: the maker asks for at most 10 common characters there' };
const NOTE = 'The maker does not publish this format and no OP-1 has loaded a file saved here. Keep the file you open as a backup.';
const page = (key, icon, params, actions, more) => ({ key, page: PAGE[key], icon, label: PAGE[key], cols: 3, notLive: true, mainlib: false, generator: false, init: () => F.empty(key), params, actions, name: F.nameOf, nameField, note: NOTE, toSyx: null, ...more });
const RAW = 'The numbers of the file. What they do depends on the type.';
const synth = page('synth', '◆', synthParams, synthActions, { layout: ['File', 'Patch', 'Engine', 'Envelope', 'Play', 'Effect', 'LFO'].map((group) => ({ group })), groupInfo: { Engine: { note: 'The numbers of the file. What they do depends on the engine.' }, Envelope: { envelope: false }, Effect: { note: RAW }, LFO: { note: RAW } } });
const drum = page('drum', '▦', drumParams, drumActions, {
  sections: [{ key: 'keys', label: 'Keys', rows: { match: /^Key \d+$/, title: 'Keys', head: 'Key' } }, { key: 'whole', label: 'Whole kit' }],
  layout: [{ group: 'File' }, ...range(F.KEYS).map((i) => ({ group: `Key ${i + 1}` })), ...['Patch', 'Dynamic envelope', 'Effect', 'LFO'].map((group) => ({ group }))],
  groupInfo: { 'Dynamic envelope': { note: 'The numbers of the file, in its order.' }, Effect: { note: RAW }, LFO: { note: RAW } },
});

/** Demo mode: it takes notes and answers nothing. */
export function simulate() { const st = { notes: [] }; return { state: st, handle(b) { if ((b[0] & 0xf0) === 0x90 && b[2]) st.notes.push([b[0] & 15, b[1], b[2]]); return []; } }; }
export default {
  simulate, fromDocs: true, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, controllers: false, panic: false, objects: [synth, drum], isOwn: () => false, recognise: () => false, deviceIds: ['teenage-engineering-op-1'],
  link: () => ({ key: 'midi', label: 'USB', short: 'USB', can: ['notes'], note: 'The OP-1 takes and sends notes over USB. The maker publishes no controllers for it.' }), linkNeeds: { sysex: 'System Exclusive, which the maker does not describe', cc: 'controllers, which the maker does not publish for the OP-1' },
  unitSetup: [
    { name: 'DISK', value: 'The OP-1 as a drive', where: 'Shift + COM, then T3', need: 'copying patch and kit files.', more: 'Put a kit into the user folder of the drum folder, a patch into the user folder of the synth folder. Eject the drive before you unplug it.' },
    { name: 'OP-1', value: 'Stand-alone mode', where: 'Shift + COM, then T1', need: 'playing it from here over USB.' },
    { name: 'MIDI channel', value: 'The channel chosen here', where: 'Shift + the blue encoder, in OP-1 mode', need: 'playing it from here.', more: 'It is 1 from the factory.' },
  ],
  credits: [{ text: 'teoperator and libop1, two open source projects, describe parts of the OP-1\'s files. We used them for reference only; no code was copied. Thanks to their authors.', link: 'teoperator', href: 'https://github.com/schollz/teoperator' }, { text: 'The other project:', link: 'libop1', href: 'https://github.com/padenot/libop1' }],
  coverage: 'Opens, edits and saves the synth patches and drum kits of the OP-1 as files: every number in them, start, end, pitch, level, play mode and direction of the 24 keys, samples as WAV both ways. No live page: the maker publishes no controllers for the OP-1. The file format is not official: it was read from other people\'s published files, and no OP-1 has loaded a file saved here.',
  midiNotes: ['The OP-1 is a MIDI device over USB. It takes and sends notes on one channel, 1 from the factory.', 'The maker\'s guide gives no controller numbers. Those of the OP-1 field are for the OP-1 field only.'],
};
export const _test = { synth, drum, values, wavOf, part, names };
