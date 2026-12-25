// Roland TD-15 and TD-11 (V-Drums modules, 2012): one program for both, the TD-11 with fewer kits and instruments. Everything here is from that program (OS 1.14;
// SH-2A; the 1.15 of the TD-11 adds the KT-9), whose text, limit and file functions were run in an emulator (tools/roland/td/td15.mjs, td15_extract.mjs); docs/devices/roland-td15.md.
//
// Over MIDI they answer the identity request, play notes and take program changes: no other SysEx. Kits and backups are files on a USB memory (roland-td15-drive.js).
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { memoryDir } from '../../core/sample/folder.js';
import * as F from './roland-td15-files.js';
import * as P from './roland-td15-params.js';
import * as C from './roland-td15-drive.js';
import { toCommon, fromCommon } from './roland-td15-translate.js';

const { upTo } = F, chars = (c) => c >= 32 && c < 127, NO_CURVE = { envelope: false };
const nameField = (length, get, set, more = {}) => ({ length, get, set, chars, help: `${length} characters: letters, digits and signs`, ...more });

export function tdFileDef(id) {
  const m = F.MODELS[id], KIT = P.kitParams(m), SETUP = P.setupParams(m), byKey = new Map(KIT.map((p) => [p.key, p]));
  // ---------------- actions
  const withDrive = async (api) => { if (!C.driveOf(api.g)) await C.chooseDrive(api.g, m); return !!C.driveOf(api.g); };
  const openBytes = (api, bytes) => { const f = F.ownFile(bytes, m); if (f.kind !== 'kit') throw new Error('This is a backup with all kits: open its folder on the USB memory page, or import it into the Library.'); api.g.setObjectData('kit', F.kitOf(f.data)); };
  const openFile = async (api) => { const [f] = await (api.pickFiles ?? pickFiles)('.td0', false) ?? []; if (f) openBytes(api, new Uint8Array(await f.arrayBuffer())); };
  const saveFile = (api) => (api.download ?? downloadBlob)(F.writeFile(m, 'kit', F.bytesOf(api.data)), 'KIT-001.TD0');
  const saveKit = async (api) => { if (!(await withDrive(api))) return; const p = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm }); if (p) api.toast(`${C.placeText(p)} is written and read back the same. Load it on the ${m.name}.`, 'good', 5000); };
  const saveSetup = async (api) => {
    const d = api.data; if (!(await withDrive(api))) return;
    const n = await C.saveSetup(api.g, d, { form: api.form }); if (n != null) api.toast('The setup is written and read back the same. It comes with the whole backup when you load that.', 'good', 5000);
  };

  // ---------------- demo mode: a USB memory of the editor's own
  const demoKit = (k) => {
    const d = F.makeKit(m, `Demo ${k + 1}`), at = (key, v) => { const p = byKey.get(key); p.set(d, v); }; F.setSubName(d, ['Plain', 'Low and dry', 'With filter'][k]);
    if (k === 1) { F.upTo(F.PADS).forEach((p) => at(`p${p}.group`, [1, 3, 3, 5, 5, 5, 5, 5, 5, 7, 7, 9, 9, 9, 9, 10, 10, 10, 12, 12][p] - (m.id === 'roland-td11' && p > 17 ? 1 : 0))); at('ambtype', 0); [3, 5, 7].forEach((p) => put16(d, p, -40)); }
    if (k === 2) { F.setFxType(d, 4); at('p1.fx', 1); at('p18.fx', 1); at('ambtype', 7); }
    return d;
  };
  const put16 = (d, p, v) => F.put(d, F.padAt(p) + 6, v, 2);
  const demoFiles = () => {
    let memory = F.withSetup(new Uint8Array(F.MEMORY), F.makeSetup()); const first = F.makeKit(m); for (let k = 0; k < F.STORED; k++) memory = F.withKit(memory, k, k < 3 ? demoKit(k) : first);
    return Object.fromEntries([...upTo(3).map((k) => [F.kitFile(k), F.writeFile(m, 'kit', F.bytesOf(demoKit(k)))]), [F.backupFile(0), F.writeFile(m, 'backup', memory)]].map(([p, x]) => [`Roland/${m.name}/${p}`, x]));
  };
  const demoDrive = () => C.openFolder(memoryDir('Demo memory', demoFiles()), m);
  const ready = new WeakSet();
  const view = (root, g) => { if (g.demo && !C.driveOf(g) && !ready.has(g)) { ready.add(g); demoDrive().then((d) => { if (!C.driveOf(g)) C.setDrive(g, d); }).catch((err) => g.error(err, 'The demo memory')); } return C.drivePage(root, g, def, m); };
  const simulate = () => { const st = { kit: 0, notes: [] }; return { state: st, handle(b) {
    if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, m.family, 3, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
    const s = b[0] & 0xf0; if (s === 0xc0 && b[1] < m.kits) st.kit = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); return [];
  } }; };

  // ---------------- pages
  const kit = {
    key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(m), notLive: true, params: KIT, cols: 3,
    sections: [['pads', 'Pads'], ['pad', 'Pad'], ['kit', 'Kit'], ['room', 'Ambience and EQ'], ['fx', 'Effect']].map(([key, label]) => ({ key, label })),
    layout: ['Pad', 'Instrument', 'Sound', 'Drum', 'Output', 'Kit', 'Hi-hat and cross stick notes', 'Ambience', 'Equalizer', 'Multi-effect', 'Not on the display', ...F.PLACES].map((group) => ({ group })),
    groupInfo: { 'Multi-effect': NO_CURVE, 'Not on the display': { ...NO_CURVE, note: `Values the ${m.name} uses but does not show. They are not in the manual.` }, Equalizer: NO_CURVE },
    kit: {
      label: 'Pads', section: 'pads', keepOrder: true, places: true, maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: F.PLACES.map((label, note) => ({ note, label })) } }],
      columns: P.COLUMNS.map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) })), param: (_k, col, p) => byKey.get(`p${p}.${col}`) ?? null, channel: () => null, note: 'Pitch, decay, muffling and the rest are on the Pad tab.',
    },
    name: F.kitName, setName: F.setKitName, nameField: [nameField(F.NAME, F.kitName, F.setKitName), nameField(F.SUB, F.subName, F.setSubName, { label: 'Sub name' })],
    category: () => 'drums', patchKinds: ['rhythm'], toCommon: toCommon(m), fromCommon: fromCommon(m), generator: false,
    note: `The ${m.name} takes kits only as files on a USB memory. Changes are heard after you load the file there.`,
    actions: [
      { label: 'Save to USB memory', title: 'As a kit file or into a backup, read back to check', run: saveKit },
      { label: 'Open kit file', title: 'A single KIT-001.TD0 file', run: openFile },
      { label: 'Save as file', title: `A kit file on this computer. For the ${m.name}, put it into Roland/${m.name}/Kit on the USB memory`, run: saveFile },
    ],
  };
  const setup = {
    key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SETUP, init: F.makeSetup, notLive: true, params: SETUP, cols: 3, mainlib: false, generator: false, name: () => '',
    sections: [['inputs', 'Triggers'], ['midi', 'MIDI'], ['unit', 'Unit'], ['coach', 'Coach'], ['songs', 'Songs']].map(([key, label]) => ({ key, label })),
    layout: ['Input', 'Basic', 'Rim', 'Advanced', 'Hi-hat pedal', 'Pad as a switch', 'MIDI', 'Visual control', 'Metronome', 'Display', 'Unit', 'Time check', 'Quiet count', 'Warm ups', 'Songs'].map((group) => ({ group })),
    groupInfo: Object.fromEntries(['Basic', 'Rim', 'Advanced', 'Metronome', 'Songs'].map((g) => [g, NO_CURVE])),
    note: 'The setup is part of a backup. Open the setup of a backup on the USB memory page, change it here, save it into the backup and load that on the unit.',
    actions: [{ label: 'Save into a backup', title: 'Only the setup of the backup changes, its kits stay; read back to check', run: saveSetup }],
  };
  const patches = (bytes) => { const f = F.ownFile(bytes, m); return f.kind === 'kit' ? [{ object: 'kit', name: F.kitName(f.data), data: F.kitOf(f.data) }] : upTo(m.kits).map((k) => { const d = F.kitIn(f.data, k); return { object: 'kit', name: F.kitName(d), data: d }; }); };
  const def = {
    coverage: `Edits the kits (all 20 sounds, ambience, equalizer, every effect type) and the setup (triggers, MIDI, metronome, coach, loop and volume of the songs) in the ${m.name}'s files on a USB memory: it sends and takes none of them over MIDI. Over MIDI: kit selection. Checked with the OS 1.14 of both units in an emulator, not on a unit.`,
    deviceId: false, identity: { family: [m.family, 3] },
    unitSetup: [
      { name: 'USB MEMORY', value: '1 KIT SAVE or SAVE BACKUP', where: 'the setup menu', need: 'opening its kits and setup here.', more: `Then move the USB memory to this computer. The files are in Roland/${m.name}.` },
      { name: 'Prog Change Rx', value: 'ON', where: 'the MIDI setup', need: 'selecting kits from the editor.' },
    ],
    describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false, simulate, libraryItems: () => [],
    pages: [{ key: `${id.slice(7)}-usb`, label: 'USB memory', icon: '▤', view }],
    files: [{
      kind: `${id}-file`, label: `${m.name} kit or backup`, accept: '.td0', ext: '.TD0',
      identify: (bytes) => { try { const f = F.ownFile(bytes, m); return f.kind === 'kit' ? { name: f.name, notes: `A kit file of the ${m.name}` } : { name: `${m.name} backup`, notes: `${m.kits} kits and the setup` }; } catch { return null; } },
      patches, actions: [{ label: 'Open', title: 'On the Kit page: the kit, or the first one of a backup', run: async (api, e) => { const [x] = patches(Uint8Array.from(e.bytes)); api.g.setObjectData('kit', x.data); api.toast(`${x.name} is on the Kit page.`, 'good', 2500); } }],
    }],
    objects: [kit, setup],
    midiNotes: ['Kits and setup: files on a USB memory (USB MEMORY menu).', `Notes play the pads that stand on them. Program changes 1 to ${m.kits} select the kits.`, 'No SysEx but the identity request.'],
  };
  return { def, _test: { m, KIT, SETUP, demoKit, demoDrive, demoFiles, saveKit, saveSetup, saveFile, openFile, simulate } };
}
