// Alesis Strike MultiPad (2018): kits of 19 pads and triggers with two waves each, from its USB drive. Everything here is from its
// own OS (1.3; ARM), whose routines were run in an emulator (tools/alesis/emu/multipad_unit.py, check_multipad.py);
// docs/devices/alesis-strike-multipad.md.
//
// Over MIDI (DIN and USB) the unit takes notes (its pads, by their notes), program changes (kits) and CC 7, on one channel, and
// the messages its own menus send its effects (alesis-strike-multipad-live.js: heard, not kept). It sends no data of its own: no request, no answer to the identity request. Kits, waves and settings are files on its own drive,
// which it shows a computer in its USB Mode "Mass Storage" (alesis-strike-multipad-drive.js).
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { writeParam } from '../../core/model/memmap.js';
import * as F from './alesis-strike-multipad-files.js';
import * as P from './alesis-strike-multipad-params.js';
import * as T from './alesis-strike-multipad-translate.js';
import * as C from './alesis-strike-multipad-drive.js';
import * as L from './alesis-strike-multipad-live.js';

const KIT_PARAMS = P.kitParams(), KITS = new Map(KIT_PARAMS.map((p) => [p.key, p]));
const set = (d, key, v) => writeParam(d, KITS.get(key), v);

async function openFile(api) {
  const [f] = await (api.pickFiles ?? pickFiles)('.kit', false) ?? [];
  if (f) api.g.setObjectData('kit', F.readKit(new Uint8Array(await f.arrayBuffer())));
}
const saveFile = (api) => (api.download ?? downloadBlob)(F.writeKit(api.data), `${F.kitName(api.data) || 'Kit'}.kit`);
async function saveDrive(api) {
  if (!C.driveOf(api.g)) { await C.chooseDrive(api.g); if (!C.driveOf(api.g)) return; }
  const k = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm });
  if (k != null) api.toast(`${F.kitNumber(k)} is written and read back the same. Eject the drive, then switch the MultiPad off and on.`, 'good', 6000);
}

// ---------------------------------------------------------------- the pads as a table, by the notes they stand on
/** The tables of a kit: each note once in a table; pads that share a note go to a second one. The key says which pad is which. */
export function padMaps(d) {
  const tables = [];
  for (const [p, label] of F.PAD_LIST) {
    const note = d[F.padAt(p) + 0x29] & 127; let t = tables.find((x) => !x.some((y) => y.note === note));
    if (!t) tables.push(t = []);
    t.push({ note, label, p });
  }
  return tables.map((t, i) => ({ key: t.map((x) => `${x.note}:${x.p}`).join(' '), label: i ? `Same notes${i > 1 ? ` ${i}` : ''}` : 'Pads', title: i ? 'Pads that share their note with a pad of the first table' : 'The pads and trigger inputs, by their MIDI notes', kit: { label: '', notes: t.map(({ note, label }) => ({ note, label })) } }));
}
const padIn = (key, note) => { const x = String(key).split(' ').find((y) => y.startsWith(`${note}:`)); return x ? Number(x.split(':')[1]) : null; };
const kitGrid = {
  label: 'Pads', section: 'pads', keepOrder: true, octave: -2, maps: padMaps,
  columns: [['awave', 'Wave A', 'The first wave'], ['avolume', 'Volume A', '0 to 100'], ['apan', 'Pan A', 'L15 to R15'], ['bwave', 'Wave B', 'The second wave'], ['bvolume', 'Volume B', '0 to 100'], ['bpan', 'Pan B', 'L15 to R15'],
    ['output', 'Output', 'Where the pad is heard; FX1 to FX3 are the kit effects'], ['fx', 'FX level', 'How much goes to the kit effect'], ['note', 'MIDI note', 'The note the pad sends and is played by'], ['sync', 'Sync group', 'Pads of one group act together']].map(([key, label, help]) => ({ key, label, help })),
  param: (key, col, note) => { const p = padIn(key, note); return p == null ? null : KITS.get(`p${p}.${col}`) ?? null; },
  channel: (_k, g) => g?.channel ?? 0,
  playTitle: 'Play a pad on the MultiPad when its name is clicked, with the kit the MultiPad plays now',
  note: 'Everything else of a pad is on the Pad tab.',
};

// ---------------------------------------------------------------- demo mode: kits and wave names of the editor's own
const DEMO_GROUPS = [['Kicks', ['Demo Kick', 'Demo Kick Low', 'Demo 808 Kick']], ['Snares', ['Demo Snare', 'Demo Rimshot', 'Demo Clap']], ['HiHats', ['Demo Closed Hat', 'Demo Open Hat', 'Demo Pedal Hat']], ['Toms', ['Demo Low Tom', 'Demo Mid Tom', 'Demo High Tom']], ['Cymbals', ['Demo Crash', 'Demo Ride', 'Demo Splash']], ['Percussion', ['Demo Cowbell', 'Demo Shaker', 'Demo Conga']]];
const demoWaves = () => { const waves = [], groups = DEMO_GROUPS.map(([g, l], i) => [g, l.map((name, k) => { const n = i * 100 + k; waves.push([n, waves.length, name]); return n; })]); return { waves, groups }; };
function demoKit(name, k) {
  const d = F.makeKit(name), put = (p, n, volume, pan) => { F.put16(d, F.waveAt(p, 0), n); set(d, `p${p}.avolume`, volume); set(d, `p${p}.apan`, pan); };
  [[0, 0, 90, 15], [1, 100 + k % 3, 85, 15], [2, 200, 70, 10], [3, 201, 70, 10], [4, 300, 80, 22], [5, 301, 80, 17], [6, 302, 80, 11], [7, 400, 75, 7], [8, 401, 70, 23], [15, 2 * (k % 2), 90, 15], [16, 202, 70, 10]].forEach((x) => put(...x));
  F.put16(d, F.waveAt(1, 1), 102); set(d, 'p1.bvolume', 40); set(d, 'p1.output', 1); set(d, 'fx1.on', 1); set(d, 'fx1.type', [1, 3, 9][k % 3]);
  set(d, 'mfx.type', [1, 22, 31][k % 3]); set(d, 'mfx.on', k % 2); set(d, 'eq.on', 1); set(d, 'eq.type', 41); if (k === 1) set(d, 'eq.own', 1);
  for (const p of [2, 3, 16]) set(d, `p${p}.sync`, 1); set(d, 'logocolor', [7, 14, 11][k % 3]);
  F.PAD_LIST.slice(0, 9).forEach(([p], i) => { d[F.padAt(p) + 8] = (i + 5 * k) % 17; d[F.padAt(p) + 12] = (i + 5 * k) % 17; });
  return d;
}
const demoDrive = () => C.memoryDrive(Object.fromEntries([[0, 'Demo kit 1'], [1, 'Demo kit 2'], [30, 'Demo kit 3']].map(([k, n], i) => [k, F.writeKit(demoKit(n, i))])), demoWaves());
function simulate() {
  const st = { kit: 0, level: 127, notes: [] };
  return { state: st, handle(b) { const s = b[0] & 0xf0; if (s === 0xc0 && b[1] < F.KITS) st.kit = b[1]; if (s === 0xb0 && b[1] === 7) st.level = b[2]; if (s === 0x90 && b[2]) st.notes.push(b[1]); return []; } };
}

const drivePage = { key: 'multipad-drive', label: 'Drive', icon: '▤', view: (root, g) => { if (g.demo && !C.driveOf(g)) C.setDrive(g, demoDrive()); return C.drivePage(root, g, def); } };
const GROUPS = ['Pads', 'Pad', 'Wave A', 'Wave B', 'Playing', 'Trigger', 'Lights', 'Kit', 'Logo light', 'FX 1', 'FX 2', 'FX 3', 'Master FX', 'Compressor', 'Equalizer'];

const def = {
  coverage: 'Kits: edits the 100 kit files on the MultiPad\'s own USB drive (19 pads and triggers with two waves each, playback modes, sync groups, pad functions, triggers, lights, three kit effects, master effect, compressor, equalizer, FX knobs), with the wave names of the drive. The MultiPad sends and takes no kits over MIDI. Live over MIDI: the effects of the kit now playing (heard, not stored; untested on a unit), playing its pads, choosing kits, and the level. Not included: its waves, setlists and settings.',
  // no def.sysex: the unit has no SysEx of its own and does not answer the identity request
  deviceId: false,
  identity: false,
  unitSetup: [
    { name: 'USB Mode', value: 'Mass Storage', where: 'Utility menu', need: 'opening its kits here.', more: 'Save your kits on the MultiPad first. After saving here, eject the drive and switch the MultiPad off and on.' },
    { name: 'Global MIDI Channel', value: 'the channel of this connection', where: 'Utility menu, MIDI', need: 'playing pads and choosing kits.' },
    { name: 'Program Change Switch', value: 'On', where: 'Utility menu, MIDI', need: 'choosing kits from the editor.' },
    { name: 'Control Change Switch', value: 'On', where: 'Utility menu, MIDI', need: 'the level slider.' },
  ],
  describe: () => null,
  recognise: () => false,
  isOwn: () => false,
  isRequest: () => false,
  simulate,
  libraryItems: () => [],
  pages: [drivePage],
  files: [{
    kind: 'strike-multipad-kit', label: 'Strike MultiPad kit', accept: '.kit', ext: '.kit',
    identify: (bytes) => (F.isKitFile(bytes) ? { name: F.kitName(bytes), notes: 'A kit file of the Strike MultiPad\'s drive' } : null),
    patches: (bytes) => { const d = F.readKit(bytes); return [{ object: 'kit', name: F.kitName(d), data: d }]; },
    actions: [{ label: 'Open', title: 'On the Kit page', run: async (api, e) => { api.g.setObjectData('kit', F.readKit(Uint8Array.from(e.bytes))); api.toast('The kit is on the Kit page.', 'good', 2500); } }],
  }],
  objects: [{
    key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true, // stored only as a file; the effects alone are heard live
    sendParam: (q, _v, d) => L.changeMessages(d, q.key),
    params: KIT_PARAMS, cols: 3,
    sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }, { key: 'kit', label: 'Kit' }, { key: 'fx', label: 'Effects' }, { key: 'master', label: 'Master' }],
    layout: [...GROUPS.map((group) => ({ group })), { group: 'FX knobs', wide: true, rows: P.KNOB_ROWS }],
    kit: kitGrid,
    name: F.kitName, setName: F.setKitName,
    nameField: { length: F.NAME_LENGTH, chars: (c) => c >= 32 && c < 127, help: '15 characters: letters, digits and signs', get: F.kitName, set: F.setKitName },
    category: () => 'drums', patchKinds: ['rhythm'],
    toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
    note: 'Effect changes are heard at once on the kit the MultiPad plays, but not stored. Save to drive stores the kit; other changes are heard only then, after switching the MultiPad off and on. Choose the same kit on the MultiPad first: the effects are heard on whatever it plays. After choosing a kit there, press Play effects to hear the ones shown here again. Not yet tried on a real MultiPad.',
    actions: [
      { label: 'Save to drive', title: 'In place of one of the 100 kits, read back to check', run: saveDrive },
      { label: 'Play effects', title: 'All effects shown here, on the kit the MultiPad plays now. Nothing is stored', run: (api) => { api.send(L.resend(api.data)); api.toast('Effects sent. Choosing a kit on the MultiPad brings its own back.', 'good', 3000); } },
      { label: 'Open kit file', title: 'A single .kit file', run: openFile },
      { label: 'Save as file', title: 'A .kit file on this computer', run: saveFile },
    ],
  }],
  midiNotes: ['Kits: files on its USB drive (USB Mode: Mass Storage).', 'Live, on its Global MIDI Channel: notes play the pads that stand on them, program changes 1 to 100 choose the kits, CC 7 sets the level.', 'Effects: SysEx of the unit\'s own menus, for the kit now playing; not stored.'],
};
export default def;
export const _test = { KIT_PARAMS, demoKit, demoDrive, demoWaves, padMaps, saveDrive, saveFile, openFile };
