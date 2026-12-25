// Roland SPD-SX (2011): sampling pad, 9 pads, 4 trigger and 2 foot switch inputs, 100 kits, up to 10000 waves, two kit effects and a master effect of 20 types.
// Everything here is from its own OS (1.10; ARM), whose file and text functions were run in an emulator (tools/roland/td/spdsx_unit.py, spdsx_extract.py);
// docs/devices/roland-spdsx.md.
//
// Over MIDI it answers the identity request and takes notes (its pads), program changes (kits) and the control changes set in its setup: no other SysEx.
// Kits, setup and waves are files on its own drive, which it shows a computer in USB MODE "WAVE MGR" (roland-spdsx-drive.js).
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { memoryDir } from '../../core/sample/folder.js';
import { wavBytes } from '../../core/sample/file.js';
import * as D from './roland-spdsx-data.js';
import * as F from './roland-spdsx-files.js';
import * as P from './roland-spdsx-params.js';
import * as C from './roland-spdsx-drive.js';
import { toCommon, fromCommon } from './roland-spdsx-translate.js';

const KIT_PARAMS = P.kitParams(), SYSTEM_PARAMS = P.systemParams(), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const nameField = (length, get, set, more = {}) => ({ length, get, set, chars: (c) => c >= 32 && c < 127, help: `${length} characters: letters, digits and signs`, ...more });

// ---------------------------------------------------------------- actions
async function openFile(api) {
  const [f] = await (api.pickFiles ?? pickFiles)('.spd', false) ?? [];
  if (f) api.g.setObjectData('kit', F.readKit(F.decode(new Uint8Array(await f.arrayBuffer()))));
}
const saveFile = (api) => (api.download ?? downloadBlob)(F.encode(F.writeKit(api.data)), `${safeFileName(F.kitName(api.data)) || 'kit'}.spd`);
async function withDrive(api) { if (!C.driveOf(api.g)) await C.chooseDrive(api.g); return !!C.driveOf(api.g); }
async function saveKit(api) {
  if (!(await withDrive(api))) return;
  const k = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm });
  if (k != null) api.toast(`Kit ${k + 1} is written and read back the same. Eject the drive and leave the USB mode on the SPD-SX to play it.`, 'good', 6000);
}
async function saveSystem(api) {
  const data = api.data;
  if (!C.driveOf(api.g)) { if (!(await withDrive(api))) return; api.toast('The setup of the drive is on the page now. Make your changes, then save.', 'good', 5000); return; }
  if (await C.saveSystem(api.g, data, { confirm: api.confirm })) api.toast('The setup is written and read back the same.', 'good', 4000);
}

// ---------------------------------------------------------------- demo mode: a drive of the editor's own
const RATE = 44100;
/** A short sound: a falling tone and noise. */
function sound(from, to, seconds, noise, seed = 1) {
  const n = Math.round(RATE * seconds), x = new Float32Array(n); let phase = 0, r = seed * 7919 + 1;
  for (let i = 0; i < n; i++) { const t = i / n; phase += (2 * Math.PI * (to + (from - to) * Math.exp(-8 * t))) / RATE; r = (r * 48271) % 2147483647; x[i] = 0.8 * Math.exp(-6 * t) * ((1 - noise) * Math.sin(phase) + noise * (r / 1073741823.5 - 1)); }
  return wavBytes({ channels: [x], rate: RATE, bits: 16 });
}
const DEMO = [['Demo Kick', 0, 160, 45, 0.35, 0], ['Demo Kick Lo', 0, 110, 35, 0.5, 0], ['Demo Snare', 1, 260, 180, 0.25, 0.7], ['Demo Rim', 1, 1700, 900, 0.06, 0.1], ['Demo Clap', 1, 900, 700, 0.2, 0.95], ['Demo Hat', 2, 8000, 7000, 0.06, 0.95], ['Demo OpenHat', 2, 8000, 7000, 0.4, 0.95], ['Demo LowTom', 3, 150, 80, 0.4, 0], ['Demo MidTom', 3, 210, 120, 0.35, 0], ['Demo HighTom', 3, 300, 170, 0.3, 0], ['Demo Crash', 4, 5000, 4000, 0.9, 0.95], ['Demo Bass', 5, 80, 79, 0.8, 0]];
const DEMO_TAGS = ['Kick', 'Snare', 'Hi-hat', 'Tom', 'Cymbal', 'Bass'];
function demoKit(k) {
  const d = F.makeKit(`Demo ${k + 1}`), pad = (p, tag, v) => F.put(d, F.padAt(p) + F.indexOf(D.PAD, tag), v); F.setSubName(d, ['Plain', 'With effects', 'Two waves'][k]);
  [5, 6, 10, 3, 2, 9, 8, 0, 7, 1, 4].forEach((n, p) => pad(p, 'Wv', n)); pad(0, 'MuteGrp', 1); pad(1, 'MuteGrp', 1);
  [42, 46, 49, 37, 38, 48, 45, 36, 41].forEach((n, p) => pad(p, 'NoteNum', n));
  if (k) { F.setFxType(d, F.FX.fx1, [0, 3, 19][k]); F.setFxType(d, F.FX.fx2, [0, 7, 5][k]); pad(4, 'OutAsgn', 1); pad(2, 'OutAsgn', 2); }
  if (k === 2) { pad(7, 'SubWv', 11); pad(7, 'SubWvLevel', 60); }
  return d;
}
export function demoFiles() {
  const out = { [F.SYSTEM_FILE]: F.encode(F.writeSystem(F.makeSystem())) }, waves = new Map(); let list = [];
  for (let k = 0; k < 3; k++) out[F.kitFile(k)] = F.encode(F.writeKit(demoKit(k)));
  DEMO.forEach(([name, tag, a, b, t, noise], n) => { const w = { ...F.newWave(name, n), tag }; waves.set(n, w); out[F.waveFile(n)] = F.encode(F.writeWave(w)); out[`WAVE/DATA/${w.path}`] = sound(a, b, t, noise, n + 1); list = F.addToList(list, n, (x) => waves.get(x).name); });
  out[F.LIST_FILE] = F.encode(F.writeList(list));
  out[F.TAG_FILE] = F.encode(`<TagList>\n${upTo(20).map((t) => { const s = (DEMO_TAGS[t] ?? `Tag ${t + 1}`).padEnd(12); return `\t<TagPrm>\n${upTo(12).map((i) => `\t\t<Nm${i}>${s.charCodeAt(i)}</Nm${i}>\n`).join('')}\t\t<Order>${t}</Order>\n\t</TagPrm>\n`; }).join('')}</TagList>\n\n`);
  return Object.fromEntries(Object.entries(out).map(([p, x]) => [`${F.ROOT.join('/')}/${p}`, x]));
}
export const demoDrive = () => C.openFolder(memoryDir('Demo drive', demoFiles()));
const demoReady = new WeakMap();
const withDemo = (view) => (root, g) => {
  if (g.demo && !C.driveOf(g) && !demoReady.has(g)) demoReady.set(g, demoDrive().then((d) => { if (!C.driveOf(g)) C.setDrive(g, d); }).catch((err) => g.error(err, 'The demo drive')));
  return view(root, g);
};
export function simulate() {
  const st = { kit: 0, notes: [] };
  return { state: st, handle(b) {
    if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x5b, 2, 0, 0, 0, 1, 0, 0, 0xf7]] : [];
    const s = b[0] & 0xf0; if (s === 0xc0 && b[1] < F.KITS) st.kit = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); return [];
  } };
}

// ---------------------------------------------------------------- pages
const COLUMNS = [['note', 'Note', 'The note the pad sends and is played by'], ['wave', 'Wave', 'The main wave'], ['level', 'Volume'], ['pan', 'Pan'], ['sub', 'Sub wave', 'A second wave'], ['sublevel', 'Sub volume'], ['out', 'Output', 'KIT FX1 and KIT FX2: through a kit effect'], ['loop', 'Loop'], ['mute', 'Mute group', 'Pads of one group cut each other off']];
const KITS = new Map(KIT_PARAMS.map((p) => [p.key, p])), NO_CURVE = { envelope: false };
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true, params: KIT_PARAMS, cols: 3,
  sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }, { key: 'kit', label: 'Kit' }, { key: 'fx', label: 'Effects' }],
  // the groups of the places (PAD 1 ... FS 2) are drawn by the table of the Pads tab
  layout: ['Pad', 'Main wave', 'Sub wave', 'Playing', 'Output', 'MIDI', 'Kit', 'FX1', 'FX2', ...F.PLACES].map((group) => ({ group })), groupInfo: { FX1: NO_CURVE, FX2: NO_CURVE },
  kit: {
    label: 'Pads', section: 'pads', keepOrder: true, places: true, maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: F.PLACES.map((label, note) => ({ note, label })) } }],
    columns: COLUMNS.map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) })), param: (_k, col, p) => KITS.get(`p${p}.${col}`) ?? null, channel: () => null, note: 'Everything else of a pad is on the Pad tab.',
  },
  name: F.kitName, setName: F.setKitName, nameField: [nameField(F.NAME, F.kitName, F.setKitName), nameField(F.SUB_NAME, F.subName, F.setSubName, { label: 'Sub name' })],
  category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon, generator: false,
  note: 'The SPD-SX takes kits only as files on its drive. Changes are heard after Save to drive, once the SPD-SX has the drive back.',
  actions: [
    { label: 'Save to drive', title: 'In place of one of the 100 kits, read back to check', run: saveKit },
    { label: 'Open kit file', title: 'A single .spd file', run: openFile },
    { label: 'Save as file', title: 'A .spd file on this computer', run: saveFile },
  ],
};
const system = {
  key: 'system', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SYSTEM, init: F.makeSystem, notLive: true, params: SYSTEM_PARAMS, cols: 3, mainlib: false, generator: false, name: () => '',
  sections: [['unit', 'System'], ['midi', 'MIDI'], ['inputs', 'Pads and triggers'], ['control', 'Switches'], ['chain', 'Kit chains'], ['master', 'Master effects']].map(([key, label]) => ({ key, label })),
  layout: [...['Display', 'General', 'Audio', 'Click', 'MIDI', 'Master effects by CC', 'V-LINK'].map((group) => ({ group })), { group: 'Pads', rows: upTo(9).map((n) => ({ label: `PAD ${n + 1}`, keys: D.INT.map((r) => `int${n}.${r[0].toLowerCase()}`) })) }, ...upTo(4).map((n) => ({ group: `TRIG ${n + 1}` })),
    ...['Pads as switches', 'Foot switches', 'Playing', 'Steps', 'Equalizer', 'Filter', 'Delay', 'Short looper', 'FX'].map((group) => ({ group }))],
  groupInfo: { ...Object.fromEntries(['Filter', 'Delay', 'Short looper', 'FX', 'Pads', 'TRIG 1', 'TRIG 2', 'TRIG 3', 'TRIG 4'].map((g) => [g, NO_CURVE])),
    Steps: { steps: false, note: 'Each step is one kit, called in this order. --- is an empty step.' } }, // kits come from a list, not from bars
  nameField: upTo(8).map((n) => nameField(F.CHAIN_NAME, (d) => F.chainName(d, n), (d, t) => F.setChainName(d, n, t), { label: `Chain ${String.fromCharCode(65 + n)}`, section: 'chain', card: 'Chain names' })),
  note: 'The setup is one file on the drive: open the drive first, change it here, then save.',
  actions: [
    { label: 'Read from drive', title: 'The setup as it is on the drive', run: async (api) => { if (!C.driveOf(api.g)) { await C.chooseDrive(api.g); return; } await C.openSystem(api.g); api.toast('The setup of the drive is on the page.', 'good', 2500); } },
    { label: 'Save to drive', title: 'Replace the setup on the drive, read back to check', run: saveSystem },
  ],
};

const def = {
  coverage: 'Edits the 100 kits (pads, both waves of each, all effect types), the setup (triggers, MIDI, kit chains, master effects) and the waves on the SPD-SX\'s own USB drive: it sends and takes none of them over MIDI. Waves go both ways as WAV files. Over MIDI: kit selection. Checked with its own OS 1.10 in an emulator, not on a unit.',
  deviceId: false,
  identity: { family: [0x5b, 0x02] },
  unitSetup: [
    { name: 'USB MODE', value: 'WAVE MGR', where: 'SETUP', need: 'opening its kits, setup and waves here.', more: 'With AUDIO/MIDI the USB connection carries sound and MIDI instead. The MIDI sockets work with both.' },
    { name: 'GLOBAL CH', value: 'the channel of this connection', where: 'SETUP, MIDI', need: 'selecting kits.' },
    { name: 'PC TX/RX SW', value: 'ON', where: 'SETUP, MIDI', need: 'selecting kits from the editor.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false,
  simulate, libraryItems: () => [],
  pages: [{ key: 'spdsx-drive', label: 'Drive', icon: '▤', view: withDemo((root, g) => C.drivePage(root, g, def)) }, { key: 'spdsx-waves', label: 'Waves', icon: '∿', view: withDemo(C.wavesPage) }],
  files: [{
    kind: 'roland-spdsx-kit', label: 'SPD-SX kit', accept: '.spd', ext: '.spd',
    identify: (bytes) => { const t = F.decode(bytes.subarray(0, 40)); if (!F.isKitText(t)) return null; try { const d = F.readKit(F.decode(bytes)); return { name: F.kitName(d), notes: 'A kit file of the SPD-SX\'s drive' }; } catch { return null; } },
    patches: (bytes) => { const d = F.readKit(F.decode(bytes)); return [{ object: 'kit', name: F.kitName(d), data: d }]; },
    actions: [{ label: 'Open', title: 'On the Kit page', run: async (api, e) => { api.g.setObjectData('kit', F.readKit(F.decode(Uint8Array.from(e.bytes)))); api.toast('The kit is on the Kit page.', 'good', 2500); } }],
  }],
  objects: [kit, system],
  midiNotes: ['Kits, setup and waves: files on its USB drive (USB MODE: WAVE MGR).', 'Notes play the pads that stand on them, on the channel of the pad or the global channel. Program changes 1 to 100 select the kits (PC TX/RX SW).', 'Control changes (CC TX/RX SW): those set in the setup choose the master effect and turn CTRL 1 and CTRL 2.'],
};
export default def;
export const _test = { KIT_PARAMS, SYSTEM_PARAMS, demoKit, saveKit, saveSystem, saveFile, openFile };
