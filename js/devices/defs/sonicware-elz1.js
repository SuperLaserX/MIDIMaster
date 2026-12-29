// Sonicware ELZ_1: its memory and pattern files, both ways, and what it takes over MIDI (notes, pitch bend, memory and pattern choice).
// The layout was read from the data and the texts of its system 7.0 (docs/devices/sonicware-elz-1.md); no file of a unit was at hand.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { AUDIO_FILE, probe, readAudio, wavBytes } from '../../core/sample/file.js';
import { convert } from '../../core/sample/convert.js';
import * as D from './sonicware-elz1-data.js';
import * as F from './sonicware-elz1-file.js';
import { toCommon, fromCommon } from './sonicware-elz1-translate.js';
import { notesView } from './sonicware-elz1-notes.js';

const ID = 'sonicware-elz-1', upTo = (n) => Array.from({ length: n }, (_, i) => i), signed = (v) => (v > 0 ? `+${v}` : String(v)), RATE = 48000, LONGEST = 5 * RATE;
const files = new WeakMap(); // g -> { page: the name of the open file }

// ------------------------------------------------------------------ the settings of a memory
const PARTS = { osc: ['Engine', 'sound'], mod: ['Modulation', 'sound'], m1: ['Modulation 1', 'sound'], m2: ['Modulation 2', 'sound'], m3: ['Modulation 3', 'sound'], m4: ['Modulation 4', 'sound'], filter: ['Filter', 'shape'], fmod: ['Filter modulation', 'shape'], env: ['Envelope', 'shape'], voice: ['Voices', 'shape'], drive: ['Drive', 'effects'], modfx: ['Modulation effect', 'effects'], delay: ['Delay', 'effects'], reverb: ['Reverb', 'effects'], arp: ['Arpeggiator', 'effects'] };
/** The FM modulators there are: none, three or four; the other engines have one. */
const isThere = (d, part) => { const several = F.typeOf(d, 'mod') < 0; return part === 'mod' ? !several : /^m\d$/.test(part) ? several && Number(part[1]) <= F.countOf(d, 'mod') : true; };
const other = (options, v) => (options.some(([o]) => o === v) ? options : [...options, [v, `Other (${v})`]]);
const typesOf = (part) => (D.ORDER[part] ?? Object.keys(D.TYPES[part]).map(Number)).map((t) => [t, D.TYPES[part][t].name]);
function partParams(part) {
  const [group, section] = PARTS[part], types = typesOf(part), out = [];
  out.push({ key: `${part}.type`, label: part === 'osc' ? 'Engine' : 'Type', group, section, offset: 0, options: types, control: 'list', relayout: true, get: (d) => F.typeOf(d, part), set: (d, v) => F.setType(d, part, v), ...(part === 'osc' ? { help: 'Another engine starts with its plain values. The modulation is switched off' } : {}), dynamic: (d) => (isThere(d, part) ? {} : { hidden: true }) });
  for (const [t] of types) for (const [i, v] of D.TYPES[part][t].values.entries()) {
    if (v.fixed) continue; const { def, assign, fixed, ...rest } = v, here = (d) => isThere(d, part) && F.typeOf(d, part) === t, fm = part === 'osc' && t === 8 && i < 16;
    out.push({ ...rest, ...(assign ? { options: upTo(17).map((x) => [x, String(x + 1)]) } : {}), key: `${part}.${t}.${i}`, group: fm ? `Operator ${(i >> 2) + 1}` : group, section, offset: 0, get: (d) => (here(d) ? F.value(d, part, i) : def), set: (d, x) => { if (here(d)) F.setValue(d, part, i, x); },
      dynamic: (d) => { const show = here(d) ? {} : { hidden: true }, now = here(d) ? F.value(d, part, i) : def; if (assign) { const list = D.targetsOf(part, F.typeOf(d, 'osc'), F.typeOf(d, 'filter')).map((x, k) => [k, x]); return { ...show, options: other(list.length ? list : [[0, 'Nothing']], now) }; } return rest.options ? { ...show, options: other(rest.options, now) } : show; } });
  }
  return out;
}
const setting = (i, more) => ({ key: `set.${i}`, group: 'Memory', section: 'sound', offset: 0, get: (d) => F.value(d, 'set', i), set: (d, v) => F.setValue(d, 'set', i, v), ...more });
const waveCount = (d) => D.wavesOf(d, F.value);
const waveParams = upTo(D.WAVES).flatMap((w) => upTo(D.WAVE_LENGTH).map((k) => ({ key: `w${w + 1}.${k + 1}`, label: `Point ${k + 1}`, group: `Wave ${w + 1}`, section: 'sound', offset: F.waveOffset(w, k), min: -128, max: 127, control: 'number', format: signed, generator: false, get: (d) => F.wave(d, w)[k], set: (d, v) => { F.wave(d, w)[k] = v; }, dynamic: (d) => (w < waveCount(d) ? {} : { hidden: true }) })));
const memoryParams = [
  setting(0, { label: 'Octave', options: [-2, -1, 0, 1, 2].map((v) => [v, signed(v)]), control: 'list' }), setting(1, { label: 'Level', min: 0, max: 127 }),
  setting(2, { label: 'Tuning', options: [[0, 'Global'], [1, 'Memory']], control: 'list', help: 'Global: the tuning of the unit. Memory: the tune beside it' }), setting(3, { label: 'Tune', min: -75, max: 75, format: (v) => `${signed(v)} cents` }),
  ...partParams('osc'), ...waveParams, ...['mod', ...F.FM_MODS, 'filter', 'fmod', 'env', 'voice', 'drive', 'modfx', 'delay', 'reverb', 'arp'].flatMap(partParams),
];
const seconds = (v) => v / 1000;
const modEnvelope = (part) => ({ envelope: (_ps, d) => (isThere(d, part) && F.typeOf(d, part) === 2 ? { keys: { delay: `${part}.2.1`, attack: `${part}.2.4`, decay: `${part}.2.5`, sustain: `${part}.2.6`, release: `${part}.2.7` }, time: seconds } : false) });
const envelope = (_ps, d) => {
  const t = F.typeOf(d, 'env'), k = (i) => `env.${t}.${i}`; if (t < 2) { const at = t ? [0, 2, 4, 5] : [0, 1, 2, 3]; return { keys: { attack: k(at[0]), decay: k(at[1]), sustain: k(at[2]), release: k(at[3]) }, time: seconds }; }
  const at = t === 2 ? [0, 1, 2, 3, 4, 5] : [0, 2, 4, 5, 6, 8]; return { times: [k(at[0]), k(at[1]), k(at[3]), k(at[5])], levels: [1, k(at[2]), k(at[4]), 0], start: 0, sustain: 1, time: seconds };
};
const waveInfo = (w) => ({ wide: true, note: 'One cycle of 32 points. The Wavetables page has more ways to draw or open one.', pattern: ({ params }) => ({ length: D.WAVE_LENGTH, column: 'point', lanes: [{ label: 'Level', kind: 'bar', min: -128, max: 127, zero: 0, height: 120, steps: upTo(D.WAVE_LENGTH).map((k) => params.find((p) => p.key === `w${w + 1}.${k + 1}`)) }] }) });
const groupInfo = { Envelope: { envelope }, ...Object.fromEntries(['mod', ...F.FM_MODS, 'fmod'].map((p) => [PARTS[p][0], modEnvelope(p)])), ...Object.fromEntries(upTo(D.WAVES).map((w) => [`Wave ${w + 1}`, waveInfo(w)])) };
const layout = ['Memory', 'Engine', ...upTo(4).map((i) => `Operator ${i + 1}`), ...upTo(D.WAVES).map((i) => `Wave ${i + 1}`), 'Modulation', ...upTo(4).map((i) => `Modulation ${i + 1}`), 'Filter', 'Filter modulation', 'Envelope', 'Voices', 'Drive', 'Modulation effect', 'Delay', 'Reverb', 'Arpeggiator'].map((group) => ({ group }));

// ------------------------------------------------------------------ files
const pick = (api, accept) => (api.pickFiles ?? pickFiles)(accept, false), save = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name);
const plain = (s) => String(s ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, ''), fileName = (s) => [...String(s)].map((c) => (/[A-Za-z0-9 !#$%&'()+,\-.;=@[\]^_`{}]/.test(c) ? c : '_')).join('').trim();
const PAGE = { memory: 'Memory', pattern: 'Pattern' };
async function openFile(api, kind) {
  const [f] = await pick(api, '.e1m,.e1p,.ebk') ?? []; if (!f) return; const got = F.openFile(new Uint8Array(await f.arrayBuffer()));
  const list = [...got.memories.map((data) => ({ key: 'memory', data })), ...got.patterns.map((data) => ({ key: 'pattern', data }))]; let i = 0;
  if (list.length > 1) {
    const count = {}; const r = await api.form('Open from the backup', [{ key: 'i', label: 'Memory or pattern', type: 'select', value: String(Math.max(0, list.findIndex((x) => x.key === kind))), options: list.map((x, k) => { count[x.key] = (count[x.key] ?? 0) + 1; return { value: String(k), label: `${PAGE[x.key]} ${count[x.key]}: ${F.nameOf(x.data)}` }; }) }], 'Open'); if (!r) return; i = Number(r.i);
  }
  const { key, data } = list[i]; files.set(api.g, { ...files.get(api.g), [key]: list.length > 1 ? '' : plain(f.name) }); api.g.setObjectData(key, data); if (key !== kind) api.toast(`It is on the ${PAGE[key]} page.`, 'good', 3000);
}
const saveFile = (api, kind) => save(api, kind === 'memory' ? F.writeMemory(api.data) : F.writePattern(api.data), `${fileName(files.get(api.g)?.[kind] || F.nameOf(api.data)) || kind}${kind === 'memory' ? '.e1m' : '.e1p'}`);
const fileActions = (kind, fresh) => [
  { label: 'Open file', sends: false, title: 'A memory (.e1m), a pattern (.e1p), or one of them out of a backup (.ebk)', run: (api) => openFile(api, kind) },
  { label: 'Save file', sends: false, title: kind === 'memory' ? 'An .e1m file for the MEMORY folder of the ELZ_1' : 'An .e1p file for the PATTERN folder of the ELZ_1', run: (api) => saveFile(api, kind) },
  { label: 'New', sends: false, title: `Start with a plain ${kind}`, run: (api) => { files.set(api.g, { ...files.get(api.g), [kind]: '' }); api.g.setObjectData(kind, fresh()); } },
];
/** A number chosen from here: program change or song select. */
const chooser = (what, bytes, need, title) => ({ label: `Choose ${what} on the ELZ_1`, sends: false, needs: need, title, run: async (api) => {
  const r = await api.form(`Choose a ${what}`, [{ key: 'n', label: PAGE[what], type: 'select', value: '0', options: upTo(128).map((i) => ({ value: String(i), label: String(i).padStart(3, '0') })) }], 'Choose'); if (r) await api.send(bytes(Number(r.n), api.ctx?.channel ?? 0));
} });
/** An audio file as WAVEDATA: WAV, 16-bit, 48 kHz, mono, five seconds at most. */
export async function waveData(file) {
  if (!AUDIO_FILE.test(file.name)) throw new Error(`${file.name} is not a WAV or AIFF file.`); const info = await probe(file); if (info.problem) throw new Error(`${file.name}: ${info.problem}.`);
  let s = readAudio(new Uint8Array(await file.arrayBuffer())); if (s.rate !== RATE || s.channels.length > 1 || s.bits !== 16 || s.float) s = readAudio(await convert(s, { rate: RATE, bits: 16, float: false, channels: 1 }));
  const cut = s.channels[0].length > LONGEST; return { cut, bytes: wavBytes({ channels: [cut ? s.channels[0].slice(0, LONGEST) : s.channels[0]], rate: RATE, bits: 16 }) };
}
const toFrame = (w) => Float32Array.from(w, (x) => x / 128), toWave = (frame) => Int8Array.from(frame, (x) => Math.max(-128, Math.min(127, Math.round(x * 128))));
/** A wave as the ELZ_1 exports it: WAV, 8-bit (unsigned, as WAV has it), 48 kHz, mono, 32 samples. */
function waveFile(w) {
  const b = new Uint8Array(44 + w.length), v = new DataView(b.buffer), text = (at, s) => b.set([...s].map((c) => c.charCodeAt(0)), at); text(0, 'RIFF'); v.setUint32(4, 36 + w.length, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); text(36, 'data'); v.setUint32(40, w.length, true); w.forEach((x, i) => { b[44 + i] = x + 128; }); return b;
}
const noWaves = (api) => { if (waveCount(api.data)) return false; api.toast('This engine has no waves in the memory. Choose one of the 8bit wavemem engines.', 'warn', 4000); return true; };
const whichWave = async (api, title, ok) => { const n = waveCount(api.data); if (n < 2) return 0; const r = await api.form(title, [{ key: 'w', label: 'Wave', type: 'select', value: '0', options: upTo(n).map((i) => ({ value: String(i), label: `Wave ${i + 1}` })) }], ok); return r ? Number(r.w) : null; };
const memoryActions = [...fileActions('memory', () => F.initMemory()),
  chooser('memory', (n, ch) => [0xc0 | ch, n], 'pc', 'Program change: the ELZ_1 goes to this memory'),
  { label: 'Save wave as WAV', sends: false, title: 'For Bank01 to Bank50 of the ELZ_1: 8-bit, 48 kHz, 32 samples', run: async (api) => { if (noWaves(api)) return; const w = await whichWave(api, 'Save wave as WAV', 'Save'); if (w !== null) save(api, waveFile(F.wave(api.data, w)), `${fileName(F.nameOf(api.data)) || 'wave'} ${w + 1}.wav`); } },
  { label: 'Load wave', sends: false, title: 'The first 32 samples of a WAV file, as the ELZ_1 reads it. Other sounds: the Wavetables page', run: async (api) => {
    if (noWaves(api)) return; const [f] = await pick(api, '.wav,.wave,.aif,.aiff') ?? []; if (!f) return; const s = readAudio(new Uint8Array(await f.arrayBuffer())); if (s.channels[0].length < D.WAVE_LENGTH) throw new Error('A wave needs 32 samples.');
    const w = await whichWave(api, 'Load wave', 'Load'); if (w === null) return; const d = Uint8Array.from(api.data); F.wave(d, w).set(toWave(s.channels[0].subarray(0, D.WAVE_LENGTH))); api.g.setObjectData('memory', d, { edit: true, key: 'wave' });
  } },
  { label: 'Make WAVEDATA', sends: false, title: 'Any WAV or AIFF as a recording for DNA explorer and SiGRINDER: 16-bit, 48 kHz, mono, up to 5 seconds', run: async (api) => { const [f] = await pick(api, '.wav,.wave,.aif,.aiff') ?? []; if (!f) return; const r = await waveData(f); save(api, r.bytes, `${fileName(plain(f.name)) || 'wavedata'}.wav`); if (r.cut) api.toast('Only the first five seconds were kept.', 'warn', 4000); } },
];

// ------------------------------------------------------------------ the pages
const nameField = (help) => ({ length: F.NAME_LENGTH, allow: (c) => c >= 32 && c < 127, get: F.nameOf, set: (d, t) => F.putName(d, t), help });
const HOW = 'Files go to the ELZ_1 as a USB drive. No unit has loaded a file saved here yet: make a backup on the ELZ_1 first.';
const common = { notLive: true, cols: 3, toSyx: null, name: F.nameOf, note: HOW };
const memory = { ...common, key: 'memory', page: 'Memory', navGroup: 'sounds', icon: '◆', label: 'Memory', init: () => F.initMemory(), params: memoryParams, sections: [{ key: 'sound', label: 'Oscillator' }, { key: 'shape', label: 'Filter and envelope' }, { key: 'effects', label: 'Effects and arpeggiator' }], layout, groupInfo, actions: memoryActions, nameField: nameField('The name of the memory on the ELZ_1'), category: () => 'none', patchKinds: ['patch'], toCommon, fromCommon };
const patternParams = [
  { key: 'length', label: 'Length', group: 'Pattern', offset: 0, min: 1, max: F.STEPS, control: 'number', format: (v) => `${v} step${v > 1 ? 's' : ''}`, get: (d) => F.field(d, 'length'), set: (d, v) => F.setField(d, 'length', v) },
  { key: 'step', label: 'Step length', group: 'Pattern', offset: 0, options: D.SYNC.map((x, i) => [i, x]), control: 'list', get: (d) => F.field(d, 'step'), set: (d, v) => F.setField(d, 'step', v), dynamic: (d) => ({ options: other(D.SYNC.map((x, i) => [i, x]), F.field(d, 'step')) }) },
  { key: 'gate', label: 'Gate', group: 'Pattern', offset: 0, min: 1, max: 100, format: (v) => `${v}%`, help: 'How much of a step a note sounds', get: (d) => F.field(d, 'gate'), set: (d, v) => F.setField(d, 'gate', v) },
];
const pattern = { ...common, key: 'pattern', page: 'Pattern', icon: '▦', label: 'Pattern', mainlib: false, generator: false, init: () => F.initPattern(), params: patternParams, note: `${HOW} The notes are on the Notes page.`, nameField: nameField('The name of the pattern on the ELZ_1'),
  actions: [...fileActions('pattern', () => F.initPattern()), chooser('pattern', (n) => [0xf3, n], 'songselect', 'Song select: works while the ELZ_1 shows its step sequencer')] };
const has = (g, slot) => { if (g.objectData?.memory && slot < waveCount(g.objectData.memory)) return true; throw new Error('Choose an 8bit wavemem engine on the Memory page first.'); };
/** The waves of the open memory on the Wavetables page. */
const wavetables = {
  page: 'Wavetables', frameLength: D.WAVE_LENGTH, frames: 1, depth: 8, names: null, note: 'One cycle of 32 points, 8 bits, for a wave of the memory that is open here.',
  help: 'Send puts the wave into the memory on the Memory page. Save the file there. A memory has waves only with an 8bit wavemem engine.',
  slots: (g) => upTo(g?.objectData?.memory ? waveCount(g.objectData.memory) : 0).map((i) => ({ id: i, label: `Wave ${i + 1} of the memory` })),
  toDevice: (t) => toWave(t.frames[0]), fromDevice: (w) => ({ name: 'ELZ_1 wave', frameLength: D.WAVE_LENGTH, frames: [toFrame(w)] }),
  read: async (g, slot = 0) => has(g, slot) && ({ name: `Wave ${slot + 1}`, frameLength: D.WAVE_LENGTH, frames: [toFrame(F.wave(g.objectData.memory, slot))] }),
  send: async (g, table, slot = 0) => { has(g, slot); const d = Uint8Array.from(g.objectData.memory); F.wave(d, slot).set(toWave(table.frames[0])); g.setObjectData('memory', d, { edit: true, key: 'wave' }); },
};
const inside = (bytes) => { try { return F.openFile(bytes); } catch { return { memories: [], patterns: [] }; } };
/** Demo mode: it takes notes and choices and answers nothing. */
export function simulate() { const st = { notes: [], memory: 0, pattern: 0 }; return { state: st, handle(b) { const s = b[0] & 0xf0; if (s === 0x90 && b[2]) st.notes.push([b[0] & 15, b[1], b[2]]); else if (s === 0xc0) st.memory = b[1]; else if (b[0] === 0xf3) st.pattern = b[1]; return []; } }; }
export default {
  simulate, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, controllers: false, panic: false, objects: [memory, pattern], isOwn: () => false, recognise: () => false, deviceIds: [ID], wavetables,
  pages: [{ key: 'elz1-notes', label: 'Notes', icon: '♫', group: 'patterns', view: (root, g) => { g.objectData.pattern ??= F.initPattern(); return notesView(root, g); } }],
  files: [{ kind: ID, label: 'ELZ_1 file', accept: '.e1m,.e1p,.ebk', ext: '.e1m',
    identify: (bytes, name) => { const { memories: m, patterns: p } = inside(bytes); return m.length || p.length ? { name: plain(name) || 'ELZ_1 file', notes: [m.length ? `${m.length} memor${m.length > 1 ? 'ies' : 'y'}` : '', p.length ? `${p.length} pattern${p.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ') } : null; },
    patches: (bytes) => inside(bytes).memories.map((data) => ({ object: 'memory', name: F.nameOf(data), data })) }],
  link: () => ({ key: 'midi', label: 'MIDI', short: 'MIDI', can: ['notes', 'bend', 'pc', 'songselect', 'clock'], note: 'The ELZ_1 takes notes, pitch bend, program change, song select and clock. Its settings go by file.' }), linkNeeds: { sysex: 'System Exclusive, which the ELZ_1 does not have', cc: 'controllers, which the ELZ_1 does not take' },
  unitSetup: [
    { name: 'USB MASS STORAGE MODE', value: 'The ELZ_1 as a drive', where: 'MENU, STORAGE', need: 'copying files.', more: 'Memories go into the folder MEMORY, patterns into PATTERN, WAV files into WAVEDATA. Eject the drive before you unplug it.' },
    { name: 'Import', value: 'The file you copied', where: 'MENU, MEMORY (or PATTERN), then the place for it', need: 'hearing a file on the unit.', more: 'It replaces the memory or pattern of that place. Export there makes a file to open here.' },
    { name: 'RX CHANNEL', value: 'The channel chosen here', where: 'MENU, MIDI', need: 'playing it from here.', more: 'For USB: MENU, MIDI, USB MIDI, MIDI DEVICE MODE.' },
  ],
  coverage: 'Opens, edits and saves memories (.e1m) and patterns (.e1p) as files: every engine, modulator, effect, wave and note of system 7.0. Backups (.ebk) can be opened, not saved. WAV files both ways for waves, and recordings made ready for DNA explorer and SiGRINDER. Files of the ELZ_1 play and core have another format. No unit has loaded a file saved here yet.',
  midiNotes: ['Takes notes with velocity, pitch bend, program change 0 to 127 (memory), song select 0 to 127 (pattern, in step sequencer mode), clock, start and stop.', 'Sends notes, program change and clock from system 4.', 'No controllers and no System Exclusive: settings cannot be read or changed over MIDI.'],
};
export const _test = { memory, pattern, wavetables, waveFile, toWave, openFile, files };
