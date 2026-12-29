// Roland TD-9 (V-Drums module, 2008) with OS version 2.00. Everything here is from its own program (SH-2A), whose text, limit, file, recorder and setting functions were run in an
// emulator (tools/roland/td/td9.mjs, td9_extract.mjs); docs/devices/roland-td9.md.
//
// Over MIDI it answers the identity request, plays notes and takes program changes: no other SysEx. Kits and setup are in backups on a USB memory, the recordings of its
// Quick Rec are files next to them (roland-td9-drive.js). Files of version 1.x have another length and are refused with a text that says so.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { noteName } from '../../core/music.js';
import { memoryDir } from '../../core/sample/folder.js';
import * as F from './roland-td9-files.js';
import * as P from './roland-td9-params.js';
import * as C from './roland-td9-drive.js';
import { toCommon, fromCommon } from './roland-td9-translate.js';

const { M, N, upTo } = F, NO_CURVE = { envelope: false }, KIT = P.kitParams(), SETUP = P.setupParams(), REC = P.recParams(), kitKey = new Map(KIT.map((p) => [p.key, p])), setupKey = new Map(SETUP.map((p) => [p.key, p]));
const field = (length, get, set, more = {}) => ({ length, get, set, chars: (c) => c >= 32 && c < 127, help: `${length} characters: letters, digits and signs`, ...more });
const sections = (list) => list.map(([key, label]) => ({ key, label })), groups = (list) => list.map((group) => ({ group })), plain = (list) => Object.fromEntries(list.map((g) => [g, NO_CURVE]));

// ---------------------------------------------------------------- actions
const withDrive = async (api) => { if (!C.driveOf(api.g)) await C.chooseDrive(api.g, M); return !!C.driveOf(api.g); };
const saveKit = async (api) => { const d = api.data; if (!(await withDrive(api))) return; const p = await C.saveKit(api.g, d, { form: api.form, confirm: api.confirm }); if (p) api.toast(`${C.placeText(p)} is written and read back the same. Load the backup on the TD-9.`, 'good', 5000); };
const saveSetup = async (api) => { const d = api.data; if (!(await withDrive(api))) return; const n = await C.saveSetup(api.g, d, { form: api.form }); if (n != null) api.toast('The setup is written and read back the same. Load the backup on the TD-9.', 'good', 5000); };
const saveRecs = async (api) => {
  if (!(await withDrive(api))) return null;
  const what = await C.saveRecs(api.g, { confirm: api.confirm }); api.g.emit?.('groove-batch', { reload: true }); if (what) api.toast(`${what}: written and read back the same. Load it on the TD-9 as Quick Rec data.`, 'good', 5000); return what;
};
const openRecFile = async (api) => {
  const [f] = await (api.pickFiles ?? pickFiles)('.td9', false) ?? []; if (!f) return;
  const x = F.ownFile(new Uint8Array(await f.arrayBuffer())); if (x.kind !== 'pattern') throw new Error('This is a backup, not a recording: open its folder on the USB memory page, or import it into the Library.');
  const i = C.takeRec(api.g, x.data); api.toast(`${f.name} is recording ${F.noText('pattern', i)} here. Save it to the USB memory to keep it.`, 'good', 5000);
};

// ---------------------------------------------------------------- demo mode: a USB memory of the editor's own
const demoKit = (k) => {
  const d = F.makeKit(['Demo 1', 'Demo 2', 'Demo 3'][k]), set = (key, v) => kitKey.get(key).set(d, v); F.setSubName(d, ['Plain', 'Low and dry', 'Percussion'][k]);
  if (k === 1) { upTo(F.PADS).forEach((p) => { const g = [1, 3, 3, 5, 5, 5, 5, 5, 5][p]; if (g) set(`p${p}.group`, g); }); set('ambtype', 0); [0, 3, 5, 7].forEach((p) => F.put(d, F.padAt(p) + 6, -40, 2)); }
  if (k === 2) { upTo(F.PADS).forEach((p) => { if (p < 9) set(`p${p}.inst`, F.firstOf(11) + 4 * p); }); set('ambtype', 7); set('ambeqsw', 1); }
  return d;
};
/** Four measures: hi-hat, snare and kick, with some percussion. */
const demoRec = (n) => {
  const head = N.makeRec(`DEMO ${n + 1}`), hit = (step, note, vel, part = 'pads') => ({ part, tick: step * 120, note, vel, gate: N.GATE }), kicks = [[0, 8, 11], [0, 6, 10], [0, 3, 8, 14]][n];
  const p = { ...N.toModel('', head, new Uint8Array(0)), length: 4 * 1920, end: 4 * 1920, tempo: 96 + 12 * n, events: upTo(4).flatMap((b) => [...upTo(8).map((i) => hit(16 * b + 2 * i, i === 7 ? 46 : 42, i % 2 ? 70 : 100)), hit(16 * b + 4, 38, 110), hit(16 * b + 12, 38, 112), ...kicks.map((s) => hit(16 * b + s, 36, 118)), ...[2, 7, 10].map((s) => hit(16 * b + s, 56, 80, 'perc'))]) };
  return N.toRec(head, p);
};
const demoMemory = () => F.makeMemory({ name: 'DEMO', kit: (k) => (k < 3 ? demoKit(k) : F.makeKit(`Kit ${k + 1}`)) });
const demoFiles = () => Object.fromEntries([[F.backupFile(0), F.writeFile(M, 'backup', demoMemory())], ...upTo(3).map((i) => [F.patternFile(i), F.writeFile(M, 'pattern', demoRec(i))])].map(([p, x]) => [`Roland/TD9/${p}`, x]));
const demoDrive = () => C.openFolder(memoryDir('Demo memory', demoFiles()), M);
const ready = new WeakSet();
const view = (root, g) => { if (g.demo && !C.driveOf(g) && !ready.has(g)) { ready.add(g); demoDrive().then((d) => { if (!C.driveOf(g)) C.setDrive(g, d); }).catch((err) => g.error(err, 'The demo memory')); } return C.drivePage(root, g, def, M); };
const simulate = () => { const st = { kit: 0, notes: [] }; return { state: st, handle(b) {
  if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, M.family, 2, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
  const s = b[0] & 0xf0; if (s === 0xc0 && b[1] < M.kits) st.kit = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); return [];
} }; };

// ---------------------------------------------------------------- pages
const PERC_CH = 10, channelOf = (part, g) => (part?.key === 'perc' ? PERC_CH : g?.channel ?? 9); // the percussion part is always on channel 11
const table = (label, section, columns, notes, param, note, places = true) => ({ label, section, keepOrder: true, places, maps: () => [{ key: section, label, kit: { label: '', notes } }], columns: columns.map(([key, text, help]) => ({ key, label: text, ...(help ? { help } : {}) })), param, channel: () => null, ...(note ? { note } : {}) });
const HIDDEN_NOTE = { ...NO_CURVE, note: 'The TD-9 keeps this value in its files but does not show it. It is not in the manual.' };
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true, params: KIT, cols: 3,
  sections: sections([['pads', 'Pads'], ['pad', 'Pad'], ['kit', 'Kit'], ['room', 'Ambience and EQ']]),
  layout: groups(['Pad', 'Instrument', 'Sound', 'Output', 'Kit', 'Hi-hat and cross stick notes', 'Ambience', 'Equalizer', ...F.PLACES]), groupInfo: plain(['Sound', 'Equalizer']),
  kit: table('Pads', 'pads', P.COLUMNS, F.PLACES.map((label, note) => ({ note, label })), (_k, col, p) => kitKey.get(`p${p}.${col}`) ?? null, 'Tuning, muffling, cymbal size and the rest are on the Pad tab.'),
  name: F.kitName, setName: F.setKitName, nameField: [field(F.NAME, F.kitName, F.setKitName), field(F.SUB, F.subName, F.setSubName, { label: 'Sub name' })],
  category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon, generator: false,
  note: 'The TD-9 takes kits only inside a backup on a USB memory. Changes are heard after you load the backup there.',
  actions: [{ label: 'Save to USB memory', title: 'Into a kit of a backup, read back to check. The other kits stay', run: saveKit }],
};
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SETUP, init: () => F.makeSetup(), notLive: true, params: SETUP, cols: 3, mainlib: false, generator: false,
  sections: sections([['inputs', 'Triggers'], ['midi', 'MIDI'], ['perc', 'Percussion set'], ['unit', 'Unit']]),
  layout: groups(['Input', 'Basic', 'Rim', 'Advanced', P.HIDDEN, 'Hi-hat pedal', 'Pad as a switch', 'MIDI', 'Hi-hat over MIDI', 'Unit', 'Metronome', 'Songs', ...upTo(128).map((n) => `Note ${n}`)]), groupInfo: { ...plain(['Basic', 'Rim', 'Advanced', 'Metronome', 'Songs']), [P.HIDDEN]: HIDDEN_NOTE },
  kit: table('Percussion set', 'perc', P.PERC_COLUMNS, upTo(128).map((n) => ({ note: n, label: `${n} ${noteName(n)}` })), (_k, col, n) => setupKey.get(`n${n}.${col}`) ?? null, 'Songs play these sounds, and so do notes on MIDI channel 11.', 'Note'),
  name: F.nameOf, setName: F.setName, nameField: field(F.NAME, F.nameOf, F.setName, { label: 'Backup name' }),
  note: 'The setup is part of a backup. Open the setup of a backup on the USB memory page, change it here, save it into the backup and load that on the TD-9.',
  actions: [{ label: 'Save into a backup', title: 'Only the setup and the name of the backup change, its kits stay; read back to check', run: saveSetup }],
};
const rec = {
  key: 'rec', page: 'Recording settings', icon: '♫', label: 'Recording', size: N.HEAD, init: () => N.makeRec(), notLive: true, params: REC, cols: 3, mainlib: false, generator: false,
  layout: groups(['Recording']), groupInfo: plain(['Recording']), name: F.nameOf, setName: F.setName, nameField: field(F.NAME, F.nameOf, F.setName), note: 'Of the recording on the Pattern page, or the one opened on the USB memory page.',
  actions: [
    { label: 'Save to USB memory', title: 'These settings and every change of the Pattern page', run: async (api) => { C.keepSettings(api.g, api.data); await saveRecs(api); } },
    { label: 'Open recording file', title: 'A single SEQD001.TD9 file, into the first free recording', run: openRecFile },
    { label: 'Save as file', title: 'A recording file on this computer. For the TD-9, put it into Roland/TD9 on the USB memory', run: async (api) => C.saveRecFile(api) },
  ],
};

// ---------------------------------------------------------------- the page with the recordings
let shown = null; // the app
const model = (g, i) => { shown = g; const { head, file } = C.slotOf(g, i); return N.toModel(F.nameOf(head), head, file, ['pads', `perc${C.driveOf(g)?.use ?? ''}`]); };
function percMap(key, api) {
  const m = C.memoryOf(api.g), d = m && F.setupIn(m); return { key, label: 'Percussion set', map: upTo(128).flatMap((note) => { const k = d ? P.percInst(d, note) : F.OFF; return k >= F.OFF ? [] : [{ note, pad: `Note ${note}`, sound: F.NAMES[k], label: F.NAMES[k] }]; }) };
}
const groove = {
  pages: ['pattern'], ppq: N.PPQ, parts: N.PARTS(), kitsLocal: true, kits: (key, api) => (key === 'pads' ? { key, label: 'Pads', map: N.HITS.map(([pad, , note]) => ({ note, pad, sound: '', label: pad })) } : percMap(key, api)),
  patterns: {
    label: 'Quick Rec', banks: [[0, 'Recordings']], count: F.RECORDINGS, slotLabel: (_b, i) => (shown ? C.codeOf(shown, i) : F.noText('pattern', i)),
    empty: () => N.toModel('New', N.makeRec(), new Uint8Array(0)),
    open: (api, _b, i) => { const p = model(api.g, i); if (C.placeOf(api.g) !== i) C.showRec(api.g, i); return p; },
    read: async (api, _b, i) => { await C.readAgain(api.g); return model(api.g, i); },
    writable: () => true, keep: (api, _b, i, p) => { shown = api.g; C.keepRec(api.g, i, N.toRec(C.slotOf(api.g, i).head, p)); },
    itemKey: (_b, i) => `pattern:${i}`, write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); await saveRecs(api); return []; },
    grids: [[480, '1/4'], [320, '1/4T'], [240, '1/8'], [160, '1/8T'], [120, '1/16'], [80, '1/16T'], [60, '1/32'], [40, '1/32T']],
    lengths: (p) => { const now = Math.round(p.length / N.barOf(...p.timeSig)); return [...new Set([...upTo(32).map((i) => i + 1), 48, 64, 96, 128, 192, 256, now])].sort((a, b) => a - b).map((n) => [n, `${n} measure${n > 1 ? 's' : ''}`]); },
    window: { bars: 8 }, limits: { grid: 1, velocity: [1, 127], maxGate: N.GATE, maxEvents: N.ROOM - 2000 },
    getTitle: () => 'Read the files again. Your changes stay', note: () => 'Name and beats: Recording settings page.',
  },
  motion: { controls: () => [{ key: 'pedal', cc: 4, label: 'Hi-hat pedal', min: 0, max: 127 }] },
  audition: (part, note, vel, ctx) => { const ch = channelOf(part, ctx?.g ?? shown); return [[0x90 | ch, note, vel], [0x80 | ch, note, 0]]; },
  transport: { tempo: { min: 20, max: 300, step: 1 } },
  preview: { label: 'Editor plays', note: 'Editor plays: the recording as it is here, sent as notes. Pads that have other notes in the kit of the TD-9 sound different.', prepare: async () => true, finish: async () => {}, channel: (part) => channelOf(part, shown), knob: (_part, ctl, value, ch) => (ctl === 'pedal' ? [[0xb0 | ch, 4, value & 127]] : []) },
  ctlLabel: (ctl) => ({ pedal: 'Hi-hat pedal', choke: 'Choke', song: 'Song start or stop' })[ctl] ?? 'Kept as the TD-9 wrote it', ctlRange: () => ({ min: 0, max: 127 }),
  batch: {
    local: true, // files, no unit: Save works without a connection
    pending: (api) => C.pendingRecs(api.g), send: async (api) => { await saveRecs(api); return []; }, refresh: (api) => C.readAgain(api.g),
    refreshLabel: 'Read again', refreshTitle: 'Read the files again. Your changes stay', sendLabel: 'Save to USB memory',
    age: (api) => { const dr = C.driveOf(api.g); return dr ? { text: dr.label, title: 'The USB memory these recordings are on' } : null; },
    empty: (api) => (C.driveOf(api.g) ? null : 'No USB memory open. Open it on its page, or draw a recording here and save it.'), note: 'Changes wait here until you save them to the USB memory.',
  },
};

const patches = (bytes) => { const f = F.ownFile(bytes); return f.kind === 'pattern' ? [] : upTo(M.kits).map((k) => { const d = F.kitIn(f.data, k); return { object: 'kit', name: F.kitName(d), data: d }; }); };
const def = {
  coverage: 'Edits the kits (all 20 sounds, ambience and equalizer), the setup (triggers, MIDI, percussion set, metronome, type and volume of the songs) and the Quick Rec recordings in the files of a TD-9 with version 2.00 on a USB memory: it sends and takes none of them over MIDI. Files of version 1.x are not read. Over MIDI: kit selection. Checked with its OS 2.00 in an emulator, not on a unit.',
  deviceId: false, identity: { family: [M.family, 2] },
  unitSetup: [
    { name: 'Software version', value: '2.00', where: 'SETUP, UTIL, UTIL, INFO', need: 'opening its files here. Files of version 1.x are refused.', more: 'They have another length, and the editor cannot check them. Version 2 was an upgrade for the first TD-9. After the upgrade, save a new backup.' },
    { name: 'USB memory', value: 'SAVE BACKUP DATA', where: 'SETUP, UTIL, USB, SAVE, BACKUP', need: 'opening its kits and setup here.', more: 'A recording: SAVE QUICK REC DATA. Then move the USB memory to this computer. The files are in Roland/TD9.' },
    { name: 'Rx PC', value: 'ON', where: 'SETUP, MIDI, GLOBAL', need: 'selecting kits from the editor.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false, simulate, libraryItems: () => [], groove,
  pages: [{ key: 'td9-usb', label: 'USB memory', icon: '▤', view }],
  files: [{
    kind: 'roland-td9-file', label: 'TD-9 backup or recording', accept: '.td9', ext: '.TD9',
    identify: (bytes) => { try { const f = F.ownFile(bytes); return { name: f.name || `TD-9 ${f.kind}`, notes: f.kind === 'backup' ? '99 kits and the setup' : 'A Quick Rec recording of the TD-9' }; } catch { return null; } },
    patches, actions: [{ label: 'Open', title: 'On its page: the first kit of a backup, or a recording', run: async (api, e) => {
      const bytes = Uint8Array.from(e.bytes), [x] = patches(bytes); if (!x) { const i = C.takeRec(api.g, F.ownFile(bytes).data); api.toast(`Recording ${F.noText('pattern', i)} is on the Pattern page.`, 'good', 2500); return; }
      api.g.setObjectData('kit', x.data); api.toast(`${x.name} is on the Kit page.`, 'good', 2500);
    } }],
  }],
  objects: [kit, setup, rec],
  midiNotes: ['Kits, setup and recordings: files on a USB memory (SETUP, UTIL, USB).', 'Notes on the set channel play the pads that stand on them; notes on channel 11 play the percussion set. With the pads on channel 11 the percussion set is silent. Program changes 1 to 99 select the kits. No bank select.', 'No SysEx but the identity request.'],
};
export default def;
export const _test = { KIT, SETUP, REC, demoKit, demoRec, demoMemory, demoDrive, demoFiles, saveKit, saveSetup, saveRecs, openRecFile, simulate };
