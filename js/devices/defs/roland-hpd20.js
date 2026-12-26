// Roland HPD-20 (HandSonic, 2013). Everything here is from its own program (OS 1.04, SH-2A), whose text, limit, file and import functions were run in an emulator
// (tools/roland/td/hpd20.mjs, hpd20_extract.mjs); docs/devices/roland-hpd20.md.
//
// Over MIDI it answers the identity request, plays notes and takes program and control changes: no other SysEx. Kits and backups are files on a USB memory
// (roland-hpd20-drive.js); a backup can hold the user instruments with their sound.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { memoryDir } from '../../core/sample/folder.js';
import * as F from './roland-hpd20-files.js';
import * as P from './roland-hpd20-params.js';
import * as C from './roland-hpd20-drive.js';
import { toCommon, fromCommon } from './roland-hpd20-translate.js';

const { upTo, M } = F, chars = (c) => c >= 32 && c < 127, NO_CURVE = { envelope: false }, HIDDEN = 'Not on the display';
const nameField = (length, get, set, more = {}) => ({ length, get, set, chars, help: `${length} characters: letters, digits and signs`, ...more });
const byKey = new Map(P.KIT.map((p) => [p.key, p]));

// ---------------------------------------------------------------- actions
const withDrive = async (api) => { C.follow(api.g); if (!C.driveOf(api.g)) await C.chooseDrive(api.g, M); return !!C.driveOf(api.g); };
const openBytes = (api, bytes) => { const f = F.ownFile(bytes); if (f.kind !== 'kit') throw new Error('This is a backup with all kits: open its folder on the USB memory page, or import it into the Library.'); api.g.setObjectData('kit', F.kitOf(f.data)); };
const openFile = async (api) => { const [f] = await (api.pickFiles ?? pickFiles)('.hs0', false) ?? []; if (f) openBytes(api, new Uint8Array(await f.arrayBuffer())); };
const saveFile = (api) => (api.download ?? downloadBlob)(F.writeFile(M, 'kit', F.bytesOf(api.data)), 'KIT-001.HS0');
const saveKit = async (api) => { if (!(await withDrive(api))) return; const p = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm }); if (p) api.toast(`${C.placeText(p)} is written and read back the same. Load it on the HPD-20.`, 'good', 5000); };
const saveSetup = async (api) => {
  const d = api.data; if (!(await withDrive(api))) return;
  const n = await C.saveSetup(api.g, d, { form: api.form }); if (n != null) api.toast('The setup is written and read back the same. It comes with the whole backup when you load that.', 'good', 5000);
};

// ---------------------------------------------------------------- demo mode: a USB memory of the editor's own
export function demoKit(k) {
  const d = F.makeKit(`Demo ${k + 1}`), at = (key, v) => byKey.get(key).set(d, v); F.setSubName(d, ['Plain', 'Two layers', 'With effects'][k]);
  if (k === 1) for (const p of upTo(5)) { F.setInst(d, p, 1, F.USER + (p % 2)); d[F.padAt(p) + 0x2b] = 1; d[F.padAt(p) + 1] = 60; F.put(d, F.padAt(p) + 14, -300 + 150 * p, 2); }
  if (k === 2) { F.setFxType(d, 0, 2); F.setFxType(d, 1, 15); at('ambtype', 7); at('p0.a.inst', F.firstOf('ELECTRO')); d[F.padAt(0) + 0x19] = 1; d[F.padAt(1) + 0x19] = 2; }
  return d;
}
const demoSound = (length, f) => Int16Array.from({ length: Math.round(length * F.RATE) }, (_, i) => Math.round(26000 * f(i / F.RATE) * Math.exp(-6 * i / F.RATE / length)));
export function demoWaves() {
  const tone = (hz) => (t) => Math.sin(2 * Math.PI * hz * t * (1 + 0.6 * Math.exp(-30 * t))), knock = demoSound(0.3, (t) => 0.6 * Math.sin(2 * Math.PI * 740 * t) + 0.4 * Math.sin(2 * Math.PI * 1130 * t));
  return F.addWave(F.addWave(F.emptyWaves(), 0, { name: 'Demo low', channels: [demoSound(0.5, tone(95))] }), 1, { name: 'Demo knock', channels: [knock, knock.map((v) => v >> 1)] });
}
export function demoFiles() {
  let x = F.withSetup({ memory: new Uint8Array(F.MEMORY), waves: demoWaves(), name: '' }, F.makeSetup()); const first = F.makeKit(), memory = x.memory;
  for (let k = 0; k < M.kits; k++) { const d = k < 3 ? demoKit(k) : first; memory.set(d.subarray(0, F.COMMON), F.SETUP_FILE + F.COMMON * k); memory.set(d.subarray(F.COMMON, F.KIT_FILE), 0xc950 + F.PADS * F.PAD * k); }
  x = { ...x, memory }; return Object.fromEntries([...upTo(3).map((k) => [F.kitFile(k), F.writeFile(M, 'kit', F.bytesOf(demoKit(k)))]), [F.backupFile(0), F.writeFile(M, 'backup', x)]].map(([p, b]) => [`Roland/HPD-20/${p}`, b]));
}
export const demoDrive = () => C.openFolder(memoryDir('Demo memory', demoFiles()), M);
const ready = new WeakSet();
const page = (view) => (root, g) => {
  C.follow(g); if (!ready.has(g)) { ready.add(g); if (g.demo && !C.driveOf(g)) demoDrive().then((d) => { if (!C.driveOf(g)) C.setDrive(g, d); }).catch((err) => g.error(err, 'The demo memory')); }
  return view(root, g);
};
const simulate = () => { const st = { kit: 0, bank: 0, notes: [] }; return { state: st, handle(b) {
  if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, M.family, 2, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
  const s = b[0] & 0xf0; if (s === 0xb0 && !b[1]) st.bank = b[2]; if (s === 0xc0 && st.bank < 2) st.kit = Math.min(199, 128 * st.bank + b[1]); if (s === 0x90 && b[2]) st.notes.push(b[1]); return [];
} }; };

// ---------------------------------------------------------------- pages
const sections = (list) => list.map(([key, label]) => ({ key, label }));
const hiddenNote = { ...NO_CURVE, note: 'The HPD-20 keeps these values in its files but does not show them. They are not in the manual.' };
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true, params: P.KIT, cols: 3,
  sections: sections([['pads', 'Pads'], ['pad', 'Pad'], ['kit', 'Kit'], ['room', 'Ambience and EQ'], ['fx', 'Effects'], ['more', 'More']]),
  layout: ['Pad', 'Layer A', 'Layer B', 'Pad setup', 'Pad control', 'MIDI', 'Kit', 'Realtime modify', 'Ambience', 'Equalizer', 'Effect', 'Effect values', HIDDEN, 'Pad, not on the display', ...F.PLACES].map((group) => ({ group })),
  groupInfo: { Effect: NO_CURVE, 'Effect values': NO_CURVE, [HIDDEN]: hiddenNote, 'Pad, not on the display': { ...NO_CURVE, note: 'Of the pad chosen on the Pad tab.' }, Equalizer: NO_CURVE },
  kit: {
    label: 'Pads', section: 'pads', keepOrder: true, places: true, maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: F.PLACES.map((label, note) => ({ note, label })) } }],
    columns: P.COLUMNS.map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) })), param: (_k, col, p) => byKey.get(`p${p}.${col}`) ?? null, channel: () => null, note: 'Tuning, layers, effects and the rest are on the Pad tab.',
  },
  name: F.kitName, setName: F.setKitName, nameField: [nameField(F.NAME, F.kitName, F.setKitName), nameField(F.SUB, F.subName, F.setSubName, { label: 'Sub name' })],
  category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon, generator: false,
  note: 'The HPD-20 takes kits only as files on a USB memory. Changes are heard after you load the file there.',
  actions: [
    { label: 'Save to USB memory', title: 'As a kit file or into a backup, read back to check', run: saveKit },
    { label: 'Open kit file', title: 'A single KIT-001.HS0 file', run: openFile },
    { label: 'Save as file', title: 'A kit file on this computer. For the HPD-20, put it into Roland/HPD-20/Kit on the USB memory', run: saveFile },
  ],
};
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SETUP, init: F.makeSetup, notLive: true, params: P.SETUP, cols: 3, mainlib: false, generator: false, name: () => '',
  nameField: [nameField(F.CHAIN_NAME, P.chainName, P.setChainName, { label: 'Chain name' })],
  sections: sections([['inputs', 'Pads'], ['midi', 'MIDI'], ['unit', 'Unit'], ['chains', 'Kit chains'], ['songs', 'Songs'], ['more', 'More']]),
  layout: ['Input', 'Trigger', 'Pads', 'Hi-hat pedal', 'Foot switches', 'D-BEAM range', 'MIDI', 'Visual control', 'Metronome', 'Display', 'Unit', 'Kit chain', 'Songs', HIDDEN, 'Pads, not on the display'].map((group) => ({ group })),
  groupInfo: { ...Object.fromEntries(['Trigger', 'Metronome', 'Songs', 'D-BEAM range'].map((g) => [g, NO_CURVE])), [HIDDEN]: hiddenNote, 'Pads, not on the display': { ...NO_CURVE, note: 'Of the pad chosen as Input on the Pads tab.' } },
  note: 'The setup is part of a backup. Open the setup of a backup on the USB memory page, change it here, save it into the backup and load that on the unit.',
  actions: [{ label: 'Save into a backup', title: 'Only the setup of the backup changes, its kits and user instruments stay; read back to check', run: saveSetup }],
};
const patches = (bytes) => { const f = F.ownFile(bytes); return f.kind === 'kit' ? [{ object: 'kit', name: F.kitName(f.data), data: F.kitOf(f.data) }] : upTo(M.kits).map((k) => { const d = F.kitIn(f.data, k); return { object: 'kit', name: F.kitName(d), data: d }; }); };
const def = {
  coverage: 'Edits the kits (17 pads with two layers, three effects, ambience, equalizer), the setup (pads, trigger input, MIDI, metronome, kit chains, songs) and the user instruments (WAV files both ways) in the HPD-20\'s files on a USB memory: it sends and takes none of them over MIDI. Over MIDI: kit selection. Checked with its OS 1.04 in an emulator, not on a unit.',
  deviceId: false, identity: { family: [M.family, 2] },
  unitSetup: [
    { name: 'USB MEMORY', value: 'SAVE BACKUP', where: 'the MENU screen', need: 'opening its kits, setup and user instruments here.', more: 'With User Inst ON puts the user instruments in too. Then move the USB memory to this computer. The files are in Roland/HPD-20.' },
    { name: 'Program Change Rx', value: 'ON', where: 'the MIDI setup', need: 'selecting kits from the editor.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false, simulate, libraryItems: () => [],
  pages: [{ key: 'hpd20-usb', label: 'USB memory', icon: '▤', view: page((root, g) => C.drivePage(root, g, def, M)) }, { key: 'hpd20-waves', label: 'User instruments', icon: '∿', view: page(C.wavesPage) }],
  files: [{
    kind: 'roland-hpd20-file', label: 'HPD-20 kit or backup', accept: '.hs0', ext: '.HS0',
    identify: (bytes) => { try { const f = F.ownFile(bytes); return f.kind === 'kit' ? { name: f.name, notes: 'A kit file of the HPD-20' } : { name: f.name || 'HPD-20 backup', notes: `200 kits and the setup${f.data.waves ? `, ${F.wavesIn(f.data.waves).length} user instruments` : ''}` }; } catch { return null; } },
    patches, actions: [{ label: 'Open', title: 'On the Kit page: the kit, or the first one of a backup', run: async (api, e) => { const [x] = patches(Uint8Array.from(e.bytes)); api.g.setObjectData('kit', x.data); api.toast(`${x.name} is on the Kit page.`, 'good', 2500); } }],
  }],
  objects: [kit, setup],
  midiNotes: ['Kits, setup and user instruments: files on a USB memory (USB MEMORY menu).', 'Notes play the pads that stand on them. Program changes select the kits: with bank select MSB 0 kits 1 to 128, with 1 kits 129 to 200.', 'No SysEx but the identity request.'],
};
export default def;
export const _test = { KIT: P.KIT, SETUP: P.SETUP, demoKit, demoDrive, demoFiles, saveKit, saveSetup, saveFile, openFile, simulate };
