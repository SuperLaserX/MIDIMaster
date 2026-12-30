// Sonicware SmplTrek (2022): its drum kit files (.stk) and samples on its SD card, and the controllers of its levels, effects and tracks.
// Everything is from its own system 3.2, run in an emulator (docs/devices/sonicware-smpltrek.md).
//
// Over MIDI the unit takes notes, clock and controllers. It has no SysEx, takes no program change and sends no controller, so nothing can
// be read over MIDI: a setting there is "?" until it is set here. Kits and samples are files on its card.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { writeParam } from '../../core/model/memmap.js';
import { simulateAll } from './cc-unknown.js';
import * as F from './sonicware-smpltrek-files.js';
import * as P from './sonicware-smpltrek-params.js';
import * as C from './sonicware-smpltrek-card.js';
import * as M from './sonicware-smpltrek-control.js';
import { toCommon, fromCommon } from './sonicware-smpltrek-translate.js';
import { samples, demoWaves } from './sonicware-smpltrek-samples.js';

const KIT = P.kitParams(), KEYS = new Map(KIT.map((p) => [p.key, p])), set = (d, key, v) => writeParam(d, KEYS.get(key), v);

// ---------------------------------------------------------------- kits
async function openFile(api) { const [f] = await (api.pickFiles ?? pickFiles)('.stk', false) ?? []; if (f) api.g.setObjectData('kit', F.readKit(new Uint8Array(await f.arrayBuffer()), f.name)); }
async function saveFile(api) { const d = await C.fillSounds(api.g, Uint8Array.from(api.data)); (api.download ?? downloadBlob)(F.writeKit(d), `${F.cleanName(F.kitName(d)) || 'Kit'}.stk`); }
async function saveCard(api) {
  if (!C.cardOf(api.g) && !(await C.chooseCard(api.g))) return; const name = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm });
  if (name) api.toast(`${name} is written and read back the same. Eject the card, then load the kit from the KIT POOL on the SmplTrek.`, 'good', 6000);
}
const padChoice = (api, title, ok) => api.form(title, [{ key: 'p', label: 'Pad', type: 'select', value: String(P.padOf(api.data)), options: P.PAD_NAMES.map((t, p) => ({ value: String(p), label: `${t}${F.pathOf(api.data, p) ? `: ${F.stem(F.pathOf(api.data, p))}` : ''}` })) }], ok);
async function importWav(api) {
  const r = await padChoice(api, 'Import a sound', 'Choose the file'); if (!r) return; const [f] = await (api.pickFiles ?? pickFiles)('.wav,.wave,.aif,.aiff', false) ?? []; if (!f) return;
  const p = Number(r.p), bytes = await C.soundFile(f), d = Uint8Array.from(api.data); F.setPath(d, p, `${F.POOL_AUDIO}/${F.cleanName(F.stem(f.name)) || 'Sound'}.wav`); F.setSound(d, p, bytes); d[F.SHOWN] = p; api.g.setObjectData('kit', d, { edit: true, key: 'sound' });
}
async function saveWav(api) {
  const r = await padChoice(api, 'Save a sound', 'Save'); if (!r) return; const p = Number(r.p), path = F.pathOf(api.data, p); if (!path) { api.toast('This pad has no sound.', 'warn', 3000); return; }
  const bytes = F.soundOf(api.data, p) ?? await C.cardOf(api.g)?.read(path); if (!bytes) throw new Error('Open the card first: this sound is not in the kit file.'); (api.download ?? downloadBlob)(bytes, `${F.stem(path)}.wav`, 'audio/wav');
}
const COLUMNS = [['sound', 'Sample', 'A WAV file of the open card'], ['level', 'Level', 'LEVEL'], ['pan', 'Pan', 'L63 to R63'], ['send', 'FX send', 'FX SEND'], ['pitch', 'Pitch', 'In cents'], ['slope', 'Slope', 'Attack and release'], ['reverse', 'Reverse', 'REVERSE'], ['choke', 'Choke', 'Pads with the same number stop each other']].map(([key, label, help]) => ({ key, label, help }));
const NOTE = 36, padMaps = [{ key: 'pads', label: 'Pads', kit: { label: '', notes: P.PAD_NAMES.map((label, p) => ({ note: NOTE + p, label })) } }];
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.SIZE, init: () => F.makeKit(), params: KIT, cols: 3, notLive: true, toSyx: null,
  sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }], layout: [{ group: 'Pads', wide: true }, { group: 'Kit' }, { group: 'Pad' }],
  kit: { label: 'Pads', section: 'pads', keepOrder: true, maps: () => padMaps, columns: COLUMNS, param: (_key, col, note) => KEYS.get(`p${note - NOTE}.${col}`) ?? null },
  name: F.kitName, setName: F.setKitName, nameField: { length: F.NAME_LENGTH - 1, allow: (c) => F.cleanName(`a${String.fromCharCode(c)}a`).length === 3, get: F.kitName, set: F.setKitName, help: 'The name of the file on the card' },
  category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon,
  note: 'A kit is a file on the SD card, with its sounds inside. Only the program of the SmplTrek in our emulator has loaded a kit saved here, no unit: keep a copy of the card.',
  actions: [
    { label: 'Save to card', sends: false, title: 'Into the pool of the card. A file that is there is replaced only after a question', run: saveCard }, { label: 'Open kit file', sends: false, title: 'A single .stk file', run: openFile }, { label: 'Save as file', sends: false, title: 'An .stk file on this computer', run: saveFile },
    { label: 'Import WAV', sends: false, title: 'A WAV or AIFF file of this computer for a pad', run: importWav }, { label: 'Save WAV', sends: false, title: 'The sound of a pad as a WAV file', run: saveWav },
  ],
};
const files = [{
  kind: 'smpltrek-kit', label: 'SmplTrek kit', accept: '.stk', ext: '.stk', identify: (bytes) => (F.isKitFile(bytes) ? { name: 'SmplTrek kit', notes: 'A drum kit of the SmplTrek\'s card, with its sounds' } : null),
  patches: (bytes) => { const d = F.readKit(bytes); return [{ object: 'kit', name: F.kitName(d), data: d }]; },
  actions: [{ label: 'Open', title: 'On the Kit page', run: async (api, e) => { api.g.setObjectData('kit', F.readKit(Uint8Array.from(e.bytes), e.name)); api.toast('The kit is on the Kit page.', 'good', 2500); } }],
}];

// ---------------------------------------------------------------- demo mode: sounds and a kit of the editor's own
export function demoFiles() {
  const w = demoWaves(), names = Object.keys(w), d = F.makeKit('Demo Kit'); names.forEach((n, p) => { F.setPath(d, p, `${F.POOL_AUDIO}/${n}`); F.setSound(d, p, w[n]); }); set(d, 'p2.choke', 1); set(d, 'p3.choke', 1); set(d, 'p2.pan', 20); set(d, 'p4.send', 60);
  return { ...Object.fromEntries(names.map((n) => [`Pool/Audio/${n}`, w[n]])), 'Pool/Kit/Demo Kit.stk': F.writeKit(d), 'Project/Demo/Audio/Drum/Take 1.wav': w['Kick.wav'] };
}
const cardPage = { key: 'smpltrek-card', label: 'Card', icon: '▤', view: (root, g) => { if (g.demo && !C.cardOf(g)) C.memoryCard(demoFiles()).then((c) => C.setCard(g, c)); return C.cardPage(root, g); } };

// ---------------------------------------------------------------- over MIDI
const live = { unit: 'SmplTrek', follows: false, plainAction: false, mainlib: false, generator: false };
const project = M.refine(M.project.page({ ...live, key: 'project', page: 'Levels and effects', icon: '▥', label: 'Levels and effects', actions: M.TRANSPORT, note: 'Choose the type of an effect to see its parameters.' }));
const tracks = M.trackPage({ ...live, key: 'tracks', page: 'Tracks', icon: '◆', label: 'Tracks', navGroup: 'sounds' });

export default {
  coverage: 'Drum kit files with their sounds (15 pads, every setting of the KIT EDIT pages), the samples on the card as WAV files, and the recordings of the projects. Over MIDI, live: levels, the insert, send and master effects, and the tracks. The SmplTrek cannot be read over MIDI. Songs, sequences and the other settings of a project are not covered. Checked with its own system 3.2 in an emulator, not on hardware.',
  deviceId: false, identity: false, sds: false, minGap: 5,
  unitSetup: M.SETUP, link: ({ output = '' } = {}) => ({ key: 'midi', label: `MIDI ("${output}")`, short: 'MIDI', can: ['cc', 'notes'], note: 'The SmplTrek takes notes and controllers. It sends no setting back.' }),
  linkNeeds: { reply: 'a way to read it, which the SmplTrek does not have' },
  recognise: () => false, isOwn: () => false, isRequest: () => false, requests: [], simulate: () => simulateAll({ project: M.project, tracks: M.tracks }),
  pages: [cardPage, samples], files, objects: [kit, project, tracks],
  midiNotes: M.NOTES, _test: { KIT, KEYS, demoFiles, saveCard, saveFile, openFile, importWav, saveWav },
};
