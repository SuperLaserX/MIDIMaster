// Roland TD-25 (V-Drums module, 2014). Everything here is from its own program (OS 1.11, SH-2A, a later build of the TD-30's), whose text, limit, sound, instrument, reverb,
// effect, trigger and file functions were run in an emulator (tools/roland/td/td25.mjs, td30_extract.mjs); docs/devices/roland-td25.md.
//
// Over MIDI it answers the identity request, plays notes and takes program changes: no SysEx for its values. Kits, trigger banks and the setup are files on a USB memory
// (roland-td25-drive.js).
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { memoryDir } from '../../core/sample/folder.js';
import * as F from './roland-td25-files.js';
import * as P from './roland-td25-params.js';
import * as C from './roland-td25-drive.js';
import { kitToCommon, kitFromCommon } from './roland-td25-translate.js';

const { M, upTo } = F, NO_CURVE = { envelope: false }, HIDDEN = P.HIDDEN, hiddenNote = { ...NO_CURVE, note: 'Values the TD-25 stores but does not show.' };
const field = (get, set, more = {}) => ({ length: F.NAME, get, set, chars: (c) => c >= 32 && c < 127, help: '12 characters: letters, digits and signs', ...more }), NAME_FIELD = field(F.nameOf, F.setName);
const sections = (list) => list.map(([key, label]) => ({ key, label })), groups = (list) => list.map((group) => ({ group })), noted = (list, note) => Object.fromEntries(list.map((g) => [g, note ? { ...NO_CURVE, note } : NO_CURVE]));
const KIT = P.kitParams(), SETUP = P.setupParams(), TRIG = P.trigParams(), kitKey = new Map(KIT.map((p) => [p.key, p]));

// ---------------------------------------------------------------- actions
const withDrive = async (api) => { if (!C.driveOf(api.g)) await C.chooseDrive(api.g, M); return !!C.driveOf(api.g); };
const openFile = async (api) => {
  const [x] = await (api.pickFiles ?? pickFiles)('.td0', false) ?? []; if (!x) return;
  const f = F.ownFile(new Uint8Array(await x.arrayBuffer())); if (f.kind !== 'kit') throw new Error('This is a backup of everything: open its folder on the USB memory page, or import it into the Library.');
  api.g.setObjectData('kit', F.kitOf(f.data));
};
const saveFile = (api) => (api.download ?? downloadBlob)(F.writeFile(M, 'kit', F.bytesOf(api.data)), 'TD25_Kit0001.TD0');
const saveKit = async (api) => { if (!(await withDrive(api))) return; const p = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm }); if (p) api.toast(`${C.placeText(p)} is written and read back the same. Load it on the TD-25.`, 'good', 5000); };
const saveTrig = async (api) => { const d = api.data; if (!(await withDrive(api))) return; const what = await C.savePart(api.g, 'trig', d, { form: api.form }); if (what) api.toast(`${what} is written and read back the same. It comes with the whole backup when you load that.`, 'good', 5000); };
const saveSetup = async (api) => { const d = api.data; if (!(await withDrive(api))) return; const n = await C.saveSetup(api.g, d, { form: api.form }); if (n != null) api.toast('The setup is written and read back the same. It comes with the whole backup when you load that.', 'good', 5000); };
const inBackup = (what) => `${what} part of a backup. Open one on the USB memory page, change it here, save it into the backup and load that on the TD-25.`;

// ---------------------------------------------------------------- demo mode: a USB memory of the editor's own
const demoKit = (k) => {
  const d = F.makeKit(`Demo ${k + 1}`), sound = (s, name) => F.setSound(d, s, F.listOf(F.padOf(s)).names.indexOf(name));
  if (k === 1) { sound(0, 'TR808 Long'); sound(2, 'TR808'); [4, 6, 8].forEach((s, i) => sound(s, `TR808 T${i + 1}`)); sound(12, 'TR808'); F.setReverb(d, 7); F.setFxType(d, 1); F.setFxSend(d, 2, { level: 60 }); }
  if (k === 2) { sound(2, 'Brush'); [4, 6, 8].forEach((s, i) => sound(s, `Brush T${i + 1}`)); F.setReverb(d, 1); F.setTuning(d, 2, 30); F.setSize(d, 14, 18); }
  return d;
};
const demoMemory = () => F.makeMemory({ kit: (k) => (k < 3 ? demoKit(k) : F.makeKit(`Kit ${k + 1}`)) });
const demoFiles = () => Object.fromEntries([...upTo(3).map((k) => [F.kitFile(k), F.writeFile(M, 'kit', F.bytesOf(demoKit(k)))]), [F.backupFile(0), F.writeFile(M, 'backup', demoMemory())]].map(([p, x]) => [`Roland/TD-25/${p}`, x]));
const demoDrive = () => C.openFolder(memoryDir('Demo memory', demoFiles()), M);
const ready = new WeakSet();
const view = (root, g) => { if (g.demo && !C.driveOf(g) && !ready.has(g)) { ready.add(g); demoDrive().then((d) => { if (!C.driveOf(g)) C.setDrive(g, d); }).catch((err) => g.error(err, 'The demo memory')); } return C.drivePage(root, g, def, M); };
const simulate = () => { const st = { kit: 0, notes: [] }; return { state: st, handle(b) {
  if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, M.family, 3, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
  const s = b[0] & 0xf0; if (s === 0xc0 && b[1] < M.kits) st.kit = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); return [];
} }; };

// ---------------------------------------------------------------- pages
const AMBIENCE = ['Overhead mics', 'Room', 'Reverb'], OF_SOUND = ['Instrument', 'V-Edit', 'Compressor', 'Equalizer'];
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true, params: KIT, cols: 3,
  sections: sections([['pads', 'Pads'], ['pad', 'Pad'], ['kit', 'Kit'], ['room', 'Ambience'], ['fx', 'Effect'], ['master', 'Master']]),
  layout: groups(['Pad', 'Sound', 'Mix', ...OF_SOUND, 'Kit', 'Snare', ...AMBIENCE, 'Multi-effect', 'On / off', 'Master compressor', 'Master equalizer', HIDDEN, ...F.SOUNDS]),
  groupInfo: {
    ...noted(['Sound', 'Master equalizer']), ...noted(['Instrument'], 'Of this side alone. The unit has no page for it.'), ...noted(OF_SOUND.slice(1), 'Not on the display: a new sound brings its own values.'), ...noted(AMBIENCE, 'Not on the display: a new reverb type brings its own values.'),
    Mix: { ...NO_CURVE, note: 'On the display: volume and effect send, there for both sides at once.' }, 'Multi-effect': { ...NO_CURVE, note: 'Step 1 to 8 (step filter: Cutoff 1 to 8): the frequency of each step, 0 to 127. They play in turn at the rate.' },
    'Master compressor': { ...NO_CURVE, note: 'Used when the setup leaves it to the kits (Audio, Master comp and EQ: EACH KIT).' }, [HIDDEN]: hiddenNote,
  },
  kit: {
    label: 'Pads', section: 'pads', keepOrder: true, places: true, maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: F.ACTIVE.map((note) => ({ note, label: F.SOUNDS[note] })) } }],
    columns: P.COLUMNS.map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) })), param: (_k, col, s) => kitKey.get(`p${s}.${col}`) ?? null, channel: () => null, note: 'Tuning, size, muffling and the rest are on the Pad tab. Pans and MIDI notes are in the setup, for all kits.',
  },
  name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, category: () => 'drums', patchKinds: ['rhythm'], toCommon: kitToCommon, fromCommon: kitFromCommon, generator: false,
  note: 'The TD-25 takes kits only as files on a USB memory. Changes are heard after you load the file there.',
  actions: [
    { label: 'Save to USB memory', title: 'As a kit file or into a backup, read back to check', run: saveKit },
    { label: 'Open kit file', title: 'A single TD25_Kit0001.TD0 file', run: openFile },
    { label: 'Save as file', title: 'A kit file on this computer. For the TD-25, put it into Roland/TD-25/Kit on the USB memory', run: saveFile },
  ],
};
const trig = {
  key: 'trig', page: 'Triggers', icon: '◎', label: 'Trigger bank', size: F.TRIG, init: () => F.makeTrig(), notLive: true, params: TRIG, cols: 3, mainlib: false, generator: false,
  sections: sections([['inputs', 'Inputs'], ['bank', 'Bank']]), layout: groups(['Input', 'Basic', 'Rim', 'Advanced', 'Crosstalk cancel', 'Hi-hat', 'Bank', HIDDEN]),
  groupInfo: { ...noted(['Basic', 'Rim', 'Advanced', 'Hi-hat', 'Bank', 'Crosstalk cancel']), [HIDDEN]: hiddenNote },
  name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, note: `How the pads are read. ${inBackup('A trigger bank is')}`, actions: [{ label: 'Save into a backup', title: 'Only this bank of the backup changes; read back to check', run: saveTrig }],
};
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SETUP, init: F.makeSetup, notLive: true, params: SETUP, cols: 3, mainlib: false, generator: false, name: F.systemName, namesFrom: ['kit'],
  nameField: field(F.systemName, F.setSystemName, { label: 'Backup name' }),
  sections: sections([['play', 'Playing'], ['notes', 'Pads'], ['midi', 'MIDI'], ['out', 'Audio'], ['master', 'Master'], ['click', 'Click'], ['coach', 'Coach'], ['pads', 'Switches'], ['pc', 'Program changes']]),
  layout: groups(['Now playing', 'Module', 'Pan of each pad', 'MIDI note of each pad', 'MIDI', 'Control changes of the pads', 'Audio', 'Master compressor', 'Master equalizer', 'Click', 'Time check', 'Quiet count', 'Warm ups', 'Program change of each kit', HIDDEN]),
  groupInfo: { ...noted(['Click', 'Audio', 'Warm ups']), 'Master compressor': { ...NO_CURVE, note: 'Not on the display.' }, 'Master equalizer': { ...NO_CURVE, note: 'On the display: Low freq (BASS) and High freq (TREBLE); their gains are the knobs.' }, 'Program change of each kit': { note: 'Not on the display. With the same number twice, the first kit is chosen.' }, [HIDDEN]: hiddenNote },
  note: inBackup('The setup is'), actions: [{ label: 'Save into a backup', title: 'Only the setup of the backup changes, its kits stay; read back to check', run: saveSetup }],
};

const patches = (bytes) => { const f = F.ownFile(bytes), one = (d) => ({ object: 'kit', name: F.nameOf(d), data: d }); return f.kind === 'kit' ? [one(F.kitOf(f.data))] : upTo(M.kits).map((k) => one(F.kitIn(f.data, k))); };
const def = {
  coverage: 'Edits the kits (the sound of each pad with tuning, size and muffling, V-Edit, compressors, equalizers, reverb types, every effect type), trigger banks and the setup in the TD-25\'s files on a USB memory: it sends and takes none of them over MIDI. Over MIDI: kit selection. Checked with its OS 1.11 in an emulator, not on a unit.',
  deviceId: false, identity: { family: [M.family, 3] },
  unitSetup: [
    { name: 'USB MEMORY', value: 'Save Backup', where: 'the SETUP screen', need: 'opening its kits, triggers and setup here.', more: 'One kit: Save 1 Kit. Then move the USB memory to this computer. The files are in Roland/TD-25.' },
    { name: 'Program Change Rx', value: 'ON', where: 'the MIDI setup', need: 'selecting kits from the editor.', more: 'On the MIDI channel chosen here.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false, simulate, libraryItems: () => [],
  pages: [{ key: 'td25-usb', label: 'USB memory', icon: '▤', view }],
  files: [{
    kind: 'roland-td25-file', label: 'TD-25 kit or backup', accept: '.td0', ext: '.TD0',
    identify: (bytes) => { try { const f = F.ownFile(bytes); return { name: f.name || `TD-25 ${f.kind}`, notes: f.kind === 'kit' ? 'A kit file of the TD-25' : '36 kits, triggers and setup' }; } catch { return null; } },
    patches, actions: [{ label: 'Open', title: 'On the Kit page: the kit, or the first one of a backup', run: async (api, e) => { const [x] = patches(Uint8Array.from(e.bytes)); api.g.setObjectData('kit', x.data); api.toast(`${x.name} is on the Kit page.`, 'good', 2500); } }],
  }],
  objects: [kit, trig, setup],
  midiNotes: ['Kits, triggers and setup: files on a USB memory (USB MEMORY menu).', 'Each pad sends and is played by its own note, set in the setup for all kits.', 'Program changes select the kit that has the number in the setup. No bank select.', 'No SysEx but the identity request and GS reset.'],
};
export default def;
export const _test = { KIT, SETUP, TRIG, demoKit, demoMemory, demoDrive, demoFiles, saveKit, saveTrig, saveSetup, saveFile, openFile, simulate };
