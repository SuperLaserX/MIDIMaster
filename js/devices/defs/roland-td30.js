// Roland TD-30 (V-Drums module, 2012). Everything here is from its own program (OS 1.13, SH-2A), whose text, limit, instrument, effect, trigger and file functions were run
// in an emulator (tools/roland/td/td30.mjs, td30_extract.mjs); docs/devices/roland-td30.md.
//
// Over MIDI it answers the identity request, plays notes and takes program changes: no SysEx for its values. Kits, percussion sets, trigger banks, kit chains, user
// patterns and the setup are files on a USB memory (roland-td30-drive.js).
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { memoryDir } from '../../core/sample/folder.js';
import * as F from './roland-td30-files.js';
import * as P from './roland-td30-params.js';
import * as C from './roland-td30-drive.js';
import { kitToCommon, kitFromCommon, percToCommon, percFromCommon } from './roland-td30-translate.js';

const { M, upTo, get, P: N } = F, NO_CURVE = { envelope: false }, HIDDEN = P.HIDDEN, hiddenNote = { ...NO_CURVE, note: 'Values the TD-30 stores but does not show. They are not in the manual.' };
const field = (get, set, more = {}) => ({ length: F.NAME, get, set, chars: (c) => c >= 32 && c < 127, help: '12 characters: letters, digits and signs', ...more }), NAME_FIELD = field(F.nameOf, F.setName);
const sections = (list) => list.map(([key, label]) => ({ key, label })), groups = (list) => list.map((group) => ({ group })), columns = (list) => list.map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) }));
const KIT = P.kitParams(), SETUP = P.setupParams(), TRIG = P.trigParams(), kitKey = new Map(KIT.map((p) => [p.key, p])), percKey = new Map(P.PERC_PARAMS.map((p) => [p.key, p]));

// ---------------------------------------------------------------- actions
const withDrive = async (api) => { if (!C.driveOf(api.g)) await C.chooseDrive(api.g, M); return !!C.driveOf(api.g); };
const openBytes = async (api, bytes) => {
  const f = F.ownFile(bytes); if (f.kind === 'pattern') return C.fromFile(api.g, f.data, { form: api.form });
  if (f.kind === 'backup') throw new Error('This is a backup of everything: open its folder on the USB memory page, or import it into the Library.');
  api.g.setObjectData('kit', F.kitOf(f.data)); return 'kit';
};
const openFile = async (api) => { const [f] = await (api.pickFiles ?? pickFiles)('.td0', false) ?? []; if (f) await openBytes(api, new Uint8Array(await f.arrayBuffer())); };
const saveFile = (api) => (api.download ?? downloadBlob)(F.writeFile(M, 'kit', F.bytesOf(api.data)), 'TD30_Kit0001.TD0');
const saveKit = async (api) => { if (!(await withDrive(api))) return; const p = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm }); if (p) api.toast(`${C.placeText(p)} is written and read back the same. Load it on the TD-30.`, 'good', 5000); };
const savePart = (key) => async (api) => { const d = api.data; if (!(await withDrive(api))) return; const what = await C.savePart(api.g, key, d, { form: api.form }); if (what) api.toast(`${what} is written and read back the same. It comes with the whole backup when you load that.`, 'good', 5000); };
const saveSetup = async (api) => { const d = api.data; if (!(await withDrive(api))) return; const n = await C.saveSetup(api.g, d, { form: api.form }); if (n != null) api.toast('The setup is written and read back the same. It comes with the whole backup when you load that.', 'good', 5000); };
const savePatterns = async (api) => {
  if (!(await withDrive(api))) return null;
  const what = await C.savePatterns(api.g, { confirm: api.confirm }); api.g.emit?.('groove-batch', { reload: true }); if (what) api.toast(`${what} are written and read back the same. Load the backup on the TD-30.`, 'good', 5000); return what;
};
const saveIt = (key) => [{ label: 'Save into a backup', title: 'Only this part of the backup changes; read back to check', run: savePart(key) }], inBackup = (what) => `${what} part of a backup. Open one on the USB memory page, change it here, save it into the backup and load that on the TD-30.`;

// ---------------------------------------------------------------- demo mode: a USB memory of the editor's own
const demoKit = (k) => {
  const d = F.makeKit(`Demo ${k + 1}`), group = (s, name, i = 0) => F.setInst(d, s, F.GROUPS.find((g) => g.name === name).list[i]);
  if (k === 1) { upTo(2).forEach((s) => group(s, 'KICK ELECTRONIC', 3)); [2, 3].forEach((s) => group(s, 'SNARE ELECTRONIC', 5)); upTo(8).forEach((i) => group(4 + i, 'TOM ELECTRONIC', 2)); F.setFxType(d, 4); F.setFxSend(d, 2, { level: 60 }); }
  if (k === 2) { group(2, 'SNARE BRUSH', 0); d[17] = 1; d[57] = 1; d[62] = 80; }
  return d;
};
/** Two measures: kick, snare, hi-hat and a bass line. */
const demoPattern = (n) => {
  const hit = (step, note, vel, part = 'drum', gate = 24) => ({ part, tick: step * 48, note, vel, gate }), kicks = [[0, 8, 16, 24, 26], [0, 6, 16, 22], [0, 10, 16, 26]][n], head = F.makePattern(`Demo ${n + 1}`);
  const p = { ...N.toModel(head, new Uint8Array(0)), length: 1536, tempo: 96 + 12 * n, events: [...upTo(16).map((i) => hit(i * 2, i % 8 === 7 ? 46 : 42, i % 2 ? 70 : 100)), ...[4, 12, 20, 28].map((s) => hit(s, 38, 110)), ...kicks.map((s) => hit(s, 36, 120)), ...kicks.map((s, i) => hit(s, 36 + [0, 0, 7, 5, 3][i], 96, 'bass', 80)), { part: 'drum', tick: 0, ctl: 'pedal', value: 120 }] };
  const file = N.toFile(p); return { head: N.toHead(head, p, file), file };
};
const demoMemory = () => F.withPatterns(F.makeMemory({ kit: (k) => (k < 3 ? demoKit(k) : F.makeKit(`Kit ${k + 1}`)), chain: (i) => { const d = F.makeChain(`CHAIN-${String(i + 1).padStart(2, '0')}`); if (!i) d.set([0, 1, 2, 1], F.NAME); return d; } }), upTo(3).map((i) => [i, demoPattern(i)]));
const demoFiles = () => Object.fromEntries([...upTo(3).map((k) => [F.kitFile(k), F.writeFile(M, 'kit', F.bytesOf(demoKit(k)))]), [F.patternFile(0), F.writeFile(M, 'pattern', F.patternBytes(demoPattern(1)))], [F.backupFile(0), F.writeFile(M, 'backup', demoMemory())]].map(([p, x]) => [`Roland/TD-30/${p}`, x]));
const demoDrive = () => C.openFolder(memoryDir('Demo memory', demoFiles()), M);
const ready = new WeakSet();
const view = (root, g) => { if (g.demo && !C.driveOf(g) && !ready.has(g)) { ready.add(g); demoDrive().then((d) => { if (!C.driveOf(g)) C.setDrive(g, d); }).catch((err) => g.error(err, 'The demo memory')); } return C.drivePage(root, g, def, M); };
const simulate = () => { const st = { kit: 0, notes: [] }; return { state: st, handle(b) {
  if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, M.family, 2, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
  const s = b[0] & 0xf0; if (s === 0xc0 && b[1] < M.kits) st.kit = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); return [];
} }; };

// ---------------------------------------------------------------- pages
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true, params: KIT, cols: 3,
  sections: sections([['pads', 'Pads'], ['pad', 'Pad'], ['kit', 'Kit'], ['room', 'Ambience'], ['fx', 'Effect'], ['master', 'Master']]),
  layout: groups(['Pad', 'Instrument', 'V-Edit', 'Mix', 'Compressor', 'Equalizer', 'MIDI', 'Control', 'Kit', 'Snare', 'Hi-hat', 'Overhead mics', 'Room', 'Reverb', 'Multi-effect', 'On / off', 'Master compressor', 'Master equalizer', HIDDEN, ...F.SOUNDS]),
  groupInfo: { ...Object.fromEntries(['Instrument', 'V-Edit', 'Mix', 'Compressor', 'Equalizer', 'Hi-hat', 'Reverb', 'Master equalizer'].map((g) => [g, NO_CURVE])), 'Multi-effect': { ...NO_CURVE, note: 'Step 1 to 8 (step filter: Cutoff 1 to 8): the frequency of each step, 0 to 127. They play in turn at the rate.' }, [HIDDEN]: hiddenNote, 'Master compressor': { ...NO_CURVE, note: 'Used when the setup leaves it to the kits (Outputs, Master comp and EQ: EACH KIT).' } },
  kit: {
    label: 'Pads', section: 'pads', keepOrder: true, places: true, maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: F.SOUNDS.map((label, note) => ({ note, label })) } }],
    columns: columns(P.COLUMNS), param: (_k, col, s) => kitKey.get(`p${s}.${col}`) ?? null, channel: () => null, note: 'V-Edit, compressor, equalizer and the rest are on the Pad tab.',
  },
  name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, namesFrom: ['kit'],
  category: () => 'drums', patchKinds: ['rhythm'], toCommon: kitToCommon, fromCommon: kitFromCommon, generator: false,
  note: 'The TD-30 takes kits only as files on a USB memory. Changes are heard after you load the file there.',
  actions: [
    { label: 'Save to USB memory', title: 'As a kit file or into a backup, read back to check', run: saveKit },
    { label: 'Open kit file', title: 'A single TD30_Kit0001.TD0 file', run: openFile },
    { label: 'Save as file', title: 'A kit file on this computer. For the TD-30, put it into Roland/TD-30/Kit on the USB memory', run: saveFile },
  ],
};
const perc = {
  key: 'perc', page: 'Percussion', icon: '▤', label: 'Percussion set', size: F.PERC, init: () => F.makePerc(), notLive: true, params: P.PERC_PARAMS, cols: 3,
  kit: {
    label: 'Notes', keepOrder: true, maps: () => [{ key: 'set', label: '128 notes', kit: { label: '', notes: upTo(128).map((note) => ({ note, label: P.noteText(note), title: `Note ${note}` })) } }],
    columns: columns(P.PERC_COLUMNS), param: (_k, col, n) => percKey.get(`n${n}.${col}`) ?? null, channel: () => null,
  },
  name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, category: () => 'drums', patchKinds: ['rhythm'], toCommon: percToCommon, fromCommon: percFromCommon, generator: false,
  note: `An instrument for each note of the part PERC. ${inBackup('A set is')}`, actions: saveIt('perc'),
};
const trig = {
  key: 'trig', page: 'Triggers', icon: '◎', label: 'Trigger bank', size: F.TRIG, init: () => F.makeTrig(), notLive: true, params: TRIG, cols: 3, mainlib: false, generator: false,
  sections: sections([['inputs', 'Inputs'], ['bank', 'Bank']]), layout: groups(['Input', 'Basic', 'Rim', 'Advanced', 'Crosstalk cancel', 'Hi-hat', 'Bank']),
  groupInfo: Object.fromEntries(['Basic', 'Rim', 'Advanced', 'Hi-hat', 'Bank', 'Crosstalk cancel'].map((g) => [g, NO_CURVE])),
  name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, note: `How the pads are read. ${inBackup('A trigger bank is')}`, actions: saveIt('trig'),
};
const chain = {
  key: 'chain', page: 'Kit chains', icon: '⛓', label: 'Kit chain', size: F.PARTS.chain.size, init: () => F.makeChain(), notLive: true, params: P.CHAIN_PARAMS, cols: 1, mainlib: false, generator: false, namesFrom: ['kit'],
  groupInfo: { Steps: { note: 'The kits in the order they are played. END: back to step 1.', steps: false } },
  name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, note: inBackup('A chain is'), actions: saveIt('chain'),
};
const pattern = {
  key: 'pattern', page: 'Pattern settings', icon: '♫', label: 'Pattern settings', size: F.PARTS.pattern.size, init: () => F.makePattern(), notLive: true, params: P.PATTERN_PARAMS, cols: 3, mainlib: false, generator: false,
  layout: groups(['Pattern', 'Reverb', 'Chorus', ...P.PARTS.slice(0, 5), HIDDEN]), groupInfo: { Reverb: NO_CURVE, Chorus: NO_CURVE, [HIDDEN]: hiddenNote },
  name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, note: 'Of a user pattern. Open one on the USB memory page: a backup, Part: User patterns. The notes are on the page Pattern.',
  actions: [
    { label: 'Save to USB memory', title: 'These settings and every change of the page Pattern, into the backup in use', run: async (api) => { C.keepSettings(api.g, api.data); await savePatterns(api); } },
    { label: 'Open pattern file', title: 'A single TD30_Pattern0001.TD0 file, in place of a user pattern', run: async (api) => { await C.openPatternFile(api); } },
    { label: 'Save as file', title: 'Settings and notes as a pattern file on this computer. For the TD-30, put it into Roland/TD-30/Pattern on the USB memory', run: C.savePatternFile },
  ],
};
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SETUP, init: F.makeSetup, notLive: true, params: SETUP, cols: 3, mainlib: false, generator: false, name: F.systemName, namesFrom: ['kit'],
  nameField: field(F.systemName, F.setSystemName, { label: 'Backup name' }),
  sections: sections([['play', 'Playing'], ['out', 'Outputs'], ['pads-out', 'Pad outputs'], ['master', 'Master'], ['click', 'Click'], ['pads', 'Switches'], ['midi', 'MIDI'], ...P.PARTS.map((label, i) => [`part${i}`, label]), ['pc', 'Program changes']]),
  layout: groups(['Now playing', 'Module', 'Outputs', 'Levels', 'Mix in', 'Master compressor', 'Master equalizer', 'Click', 'Tap tempo', 'PREVIEW button', 'Foot switches', 'Pads as switches', 'MIDI', 'Control changes of the pads', 'Visual control', ...P.PARTS, ...F.PADS, 'Program change of each drum kit', 'Program change of each percussion set', HIDDEN]),
  groupInfo: { ...Object.fromEntries(['Master compressor', 'Master equalizer', 'Click', 'Levels'].map((g) => [g, NO_CURVE])), 'Program change of each drum kit': { note: 'With the same number twice, the first kit is chosen.' }, [HIDDEN]: hiddenNote },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 6, section: (n) => `part${n}`, partLabel: (n) => P.PARTS[n],
    columns: [{ label: 'Receive', params: ['Receive'], role: 'on' }, { label: 'Channel', params: ['MIDI channel'], role: 'channel' }], on: (n, d) => d[0x314 + n] === 1, note: 'Part of the setup: save it into a backup.',
  },
  note: inBackup('The setup is'), actions: [{ label: 'Save into a backup', title: 'Only the setup of the backup changes, its kits and patterns stay; read back to check', run: saveSetup }],
};

// ---------------------------------------------------------------- the page Pattern
const channels = (g) => { const x = C.memoryOf(g); return x ? [...x.subarray(0x31a, 0x320)] : undefined; };
const modelOf = (g, i) => { const { head, file } = C.slotOf(g, i); return N.toModel(head, file, channels(g)); };
const kitNow = (g) => { const x = C.memoryOf(g); return C.driveOf(g)?.open ? g.objectData?.kit ?? null : x ? F.kitIn(x, x[0]) : null; };
function kitMap(key, api) {
  const g = api.g, memory = C.memoryOf(g);
  if (key === 'kit') { const d = kitNow(g); return { key, label: d ? F.nameOf(d) : 'Drum kit', map: N.DRUMS.map((label, i) => { const sound = d && i < F.SIDES ? F.INSTS[F.instOf(d, i)] : ''; return { note: N.DRUM_NOTES[i], pad: label, sound, label: sound ? `${label}: ${sound}` : label }; }) }; }
  const n = Number(key.slice(3)), d = memory && n < 8 ? F.partIn(memory, 'perc', n) : null;
  return { key, label: d ? F.nameOf(d) : `Set ${n + 1}`, map: upTo(128).filter((v) => (d ? !F.isOff(get(d, F.noteAt(v), 2)) : v >= 36 && v < 84)).map((v) => { const sound = d ? F.INSTS[get(d, F.noteAt(v), 2)] : ''; return { note: v, pad: P.noteText(v), sound, label: sound ? `${v} ${sound}` : P.noteText(v) }; }) };
}
/** Where a kit keeps the note of each sound of the part DRUM, and where the setup keeps the control changes of the pads. */
const DRUM_AT = [...upTo(F.SIDES).map((s) => F.sideAt(s) + 48), 33, 34, 32, 19, 20], CC_AT = { pedal: 0x325, snare: 0x322, ride: 0x323, toms: 0x324 };
const heard = (g, part, note) => { const i = part.key === 'drum' ? N.DRUM_NOTES.indexOf(note) : -1, d = i >= 0 ? kitNow(g) : null, v = d ? d[DRUM_AT[i]] : note; return v < 128 ? v : note; };
const MELODIC_CC = [[64, 'Hold pedal'], [1, 'Modulation'], [7, 'Volume'], [10, 'Pan'], [11, 'Expression']];
let shown = null; // the app the labels of the page Pattern read their names from
const groove = {
  pages: ['pattern'], ppq: N.PPQ, parts: N.parts(), kits: kitMap, kitsLocal: true,
  patterns: {
    label: 'Pattern', banks: [[0, 'User']], count: 100, slotLabel: (_b, i) => `U${i + 101} ${shown && C.isOpen(shown, i) ? F.nameOf(C.slotOf(shown, i).head) : ''}`.trim(),
    empty: (_b, i) => { const head = F.makePattern(`User Ptn ${(i ?? 0) + 101}`); return N.toModel(head, new Uint8Array(0)); },
    open: (api, _b, i) => { shown = api.g; return C.isOpen(api.g, i) ? modelOf(api.g, i) : null; },
    read: async (api, _b, i) => { shown = api.g; await C.readAgain(api.g); return modelOf(api.g, i); },
    writable: () => true,
    keep: (api, _b, i, p) => { shown = api.g; const was = C.slotOf(api.g, i), file = N.toFile(p); C.keepPattern(api.g, i, { head: N.toHead(was.head, p, file), file }); },
    itemKey: (_b, i) => `pattern:${i}`, write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); await savePatterns(api); return []; },
    grids: [[192, '1/4'], [128, '1/4T'], [96, '1/8'], [64, '1/8T'], [48, '1/16'], [32, '1/16T'], [24, '1/32'], [16, '1/32T']],
    lengths: (p) => { const now = Math.round(p.length / (768 * p.timeSig[0] / p.timeSig[1])); return [...new Set([...upTo(32).map((i) => i + 1), 48, 64, 96, 128, 999, now])].sort((a, b) => a - b).map((n) => [n, `${n} measure${n > 1 ? 's' : ''}`]); },
    window: { bars: 8 }, limits: { grid: 1, velocity: [1, 127], maxGate: 65535 },
    getTitle: () => 'Read the backup in use again. Your changes stay', note: () => 'Name, beats, reverb, chorus and the backing instruments: Pattern settings page.',
  },
  motion: { controls: (_pattern, part) => (part?.key === 'drum' ? N.PAD_CC.map(([key, cc, label]) => ({ key, cc, label, min: 0, max: 127 })) : MELODIC_CC.map(([key, label]) => ({ key, cc: key, label, min: 0, max: 127 }))) },
  audition: (part, note, vel, ctx) => { const ch = part.channel & 15, n = heard(shown ?? ctx, part, note); return [[0x90 | ch, n, vel], [0x80 | ch, n, 0]]; },
  transport: { tempo: { min: 20, max: 260, step: 1 }, start: () => [0xfa], stop: () => [0xfc], cont: () => [0xfb], clock: 'always', unitNote: 'The TD-30 plays the pattern chosen on it, as stored in it. Sync mode (Setup, MIDI) must be EXTERNAL or AUTO.' },
  preview: {
    label: 'Editor plays', unitLabel: 'TD-30 plays', note: 'Editor plays: the pattern as it is here, sent as notes, with the kit, the percussion set and the backing instruments chosen on the TD-30.',
    prepare: async () => true, finish: async () => {}, channel: (part) => part.channel ?? 0,
    knob: (_part, ctl, value, ch) => { if (ctl === 'bend') return [[0xe0 | ch, value & 127, (value >> 7) & 127]]; const c = N.PAD_CC.find((x) => x[0] === ctl), n = c && (shown && C.memoryOf(shown)?.[CC_AT[ctl]] || c[1]); return n ? [[0xb0 | ch, n, value & 127]] : []; },
  },
  ctlLabel: (ctl) => (ctl === 'bend' ? 'Pitch bend' : ctl === 'other' ? 'Kept as the TD-30 wrote it' : N.PAD_CC.find((x) => x[0] === ctl)?.[2] ?? `CC ${ctl}`), ctlRange: (ctl) => ({ min: 0, max: ctl === 'bend' ? 16383 : ctl === 'other' ? 255 : 127 }),
  batch: {
    local: true, // files, no unit: Save works without a connection
    pending: (api) => C.pendingPatterns(api.g), send: async (api) => { await savePatterns(api); return []; }, refresh: (api) => C.readAgain(api.g),
    refreshLabel: 'Read again', refreshTitle: 'Read the backup in use again. Your changes stay', sendLabel: 'Save to USB memory',
    age: (api) => { const n = C.backupOf(api.g); return n === null ? null : { text: `Backup ${String(n + 1).padStart(3, '0')}`, title: 'The backup in use: the one last shown on the USB memory page' }; },
    empty: (api) => (C.memoryOf(api.g) ? null : 'No backup open. Open the USB memory on its page.'), note: 'Changes wait here until you save them into the backup.',
  },
};

const patches = (bytes) => {
  const f = F.ownFile(bytes), one = (object, d) => ({ object, name: F.nameOf(d), data: d });
  if (f.kind === 'kit') return [one('kit', F.kitOf(f.data))]; if (f.kind === 'pattern') return [];
  return [...upTo(M.kits).map((k) => one('kit', F.kitIn(f.data, k))), ...upTo(8).map((i) => one('perc', F.partIn(f.data, 'perc', i)))];
};
const def = {
  coverage: 'Edits the kits (30 sounds with V-Edit, compressors, equalizers, ambience, every effect type), percussion sets, trigger banks, kit chains, user patterns with their notes, and the setup in the TD-30\'s files on a USB memory: it sends and takes none of them over MIDI. Over MIDI: kit selection. Checked with its OS 1.13 in an emulator, not on a unit.',
  deviceId: false, identity: { family: [M.family, 2] },
  unitSetup: [
    { name: 'USB SAVE', value: 'Save All Data to USB Memory', where: 'the USB memory pages', need: 'opening its kits, patterns and setup here.', more: 'One kit: USB SAVE (1 KIT). One user pattern: PATTERN SAVE. Then move the USB memory to this computer. The files are in Roland/TD-30.' },
    { name: 'Receive program changes', value: 'ON', where: 'the MIDI setup', need: 'selecting kits from the editor.', more: 'The part DRUM must receive too, on the channel chosen here. The setup gives each kit its program number.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false, simulate, libraryItems: () => [], groove,
  pages: [{ key: 'td30-usb', label: 'USB memory', icon: '▤', view }],
  files: [{
    kind: 'roland-td30-file', label: 'TD-30 kit, pattern or backup', accept: '.td0', ext: '.TD0',
    identify: (bytes) => { try { const f = F.ownFile(bytes); return { name: f.name || `TD-30 ${f.kind}`, notes: { kit: 'A kit file of the TD-30', pattern: 'A user pattern of the TD-30', backup: '100 kits, 8 percussion sets, 100 user patterns, triggers and setup' }[f.kind] }; } catch { return null; } },
    patches, actions: [{ label: 'Open', title: 'On its page: a kit (the first one of a backup) or a pattern', run: async (api, e) => {
      const bytes = Uint8Array.from(e.bytes), [x] = patches(bytes); if (!x) { await openBytes(api, bytes); return; }
      api.g.setObjectData('kit', x.data); api.toast(`${x.name} is on the Kit page.`, 'good', 2500);
    } }],
  }],
  objects: [kit, perc, trig, chain, pattern, setup],
  midiNotes: ['Kits, percussion sets, triggers, patterns and setup: files on a USB memory (USB SAVE, USB LOAD).', 'Each pad sends and is played by its own note, set in the kit.', 'Program changes on the channel of the part DRUM select the kit that has the number in the setup, on the channel of PERC a percussion set. No bank select.', 'The parts MELODY, BASS, BACK 1 and BACK 2 play the backing instruments.', 'No SysEx but the identity request and GS reset.'],
};
export default def;
export const _test = { KIT, SETUP, TRIG, demoKit, demoPattern, demoMemory, demoDrive, demoFiles, saveKit, savePart, saveSetup, savePatterns, saveFile, openFile, simulate };
