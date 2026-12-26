// Roland Octapad SPD-30 (2010). Everything here is from its own program (OS 2.04, SH-2A), whose text, limit, file and setting functions were run in an emulator
// (tools/roland/td/spd30.mjs, spd30_extract.mjs); docs/devices/roland-spd30.md.
//
// Over MIDI it answers the identity request, plays notes and takes program changes: no other SysEx. Kits, phrases, trigger banks, kit chains and the setup are files on a USB
// memory (roland-spd30-drive.js).
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { memoryDir } from '../../core/sample/folder.js';
import * as F from './roland-spd30-files.js';
import * as P from './roland-spd30-params.js';
import * as C from './roland-spd30-drive.js';
import { toCommon, fromCommon } from './roland-spd30-translate.js';

const { M, N, upTo } = F, NO_CURVE = { envelope: false }, HIDDEN = P.HIDDEN;
const field = (get, set, more = {}) => ({ length: F.NAME, get, set, chars: (c) => c >= 32 && c < 127, help: '16 characters: letters, digits and signs', ...more }), NAME_FIELD = field(F.nameOf, F.setName);
const sections = (list) => list.map(([key, label]) => ({ key, label })), groups = (list) => list.map((group) => ({ group })), plain = (list) => Object.fromEntries(list.map((g) => [g, NO_CURVE]));
const KIT = P.kitParams(), PHRASE = P.phraseParams(), TRIG = P.trigParams(), CHAIN = P.chainParams(), SETUP = P.setupParams(), kitKey = new Map(KIT.map((p) => [p.key, p]));

// ---------------------------------------------------------------- actions
const withDrive = async (api) => { if (!C.driveOf(api.g)) await C.chooseDrive(api.g, M); return !!C.driveOf(api.g); };
const openBytes = async (api, bytes) => {
  const f = F.ownFile(bytes); if (f.kind === 'pattern') return C.fromFile(api.g, f.data, { form: api.form });
  if (f.kind === 'backup') throw new Error('This is a backup of everything: open its folder on the USB memory page, or import it into the Library.');
  api.g.setObjectData('kit', F.kitOf(f.data)); return 'kit';
};
const openFile = async (api) => { const [f] = await (api.pickFiles ?? pickFiles)('.bin', false) ?? []; if (f) await openBytes(api, new Uint8Array(await f.arrayBuffer())); };
const saveFile = (api) => (api.download ?? downloadBlob)(F.writeFile(M, 'kit', F.bytesOf(api.data)), 'KIT01.BIN');
const saveKit = async (api) => { if (!(await withDrive(api))) return; const p = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm }); if (p) api.toast(`${C.placeText(p)} is written and read back the same. Load it on the SPD-30.`, 'good', 5000); };
const WHOLE = 'It comes with the whole backup when you load that.';
const savePart = (key) => async (api) => { const d = api.data; if (!(await withDrive(api))) return; const what = await C.savePart(api.g, key, d, { form: api.form }); if (what) api.toast(`${what} is written and read back the same. ${WHOLE}`, 'good', 5000); };
const saveSetup = async (api) => { const d = api.data; if (!(await withDrive(api))) return; const n = await C.saveSetup(api.g, d, { form: api.form }); if (n != null) api.toast(`The setup is written and read back the same. ${WHOLE}`, 'good', 5000); };
const savePhrases = async (api) => {
  if (!(await withDrive(api))) return null;
  const what = await C.savePatterns(api.g, { confirm: api.confirm }); api.g.emit?.('groove-batch', { reload: true }); if (what) api.toast(`${what} are written and read back the same. Load the backup on the SPD-30.`, 'good', 5000); return what;
};
const saveIt = (key) => [{ label: 'Save into a backup', title: 'Only this part of the backup changes; read back to check', run: savePart(key) }], inBackup = (what) => `${what} part of a backup. Open one on the USB memory page, change it here, save it into the backup and load that on the SPD-30.`;

// ---------------------------------------------------------------- demo mode: a USB memory of the editor's own
const demoKit = (k) => {
  const d = F.makeKit(`Demo ${k + 1}`), put = (p, l, g, n = 0) => F.setInst(d, p, l, F.first(g, n));
  if (k === 1) { upTo(8).forEach((p) => put(p, 0, 'PC1', 7 + p)); put(0, 1, 'PC1', 9); d[F.padAt(0)] = 2; d[F.padAt(0) + 1] = 90; d[0x1c] = 1; F.setFxType(d, 17); d[F.layerAt(0, 0) + 11] = 40; }
  if (k === 2) { upTo(8).forEach((p) => { put(p, 0, 'MEL', 5); F.put(d, F.layerAt(p, 0) + 4, 2400 + [0, 200, 400, 500, 700, 900, 1100, 1200][p], 2); }); F.setFxType(d, 11); }
  return d;
};
/** Four measures: hi-hat, snare and kick of kit 1, and a line of kit 3. */
const demoPhrase = (n) => {
  const hit = (step, pad, vel, part = 'part1') => ({ part, tick: step * 120, note: 60 + pad, vel, gate: N.GATE }), head = F.makePattern(`Demo ${n + 1}`), kicks = [[0, 8, 11], [0, 6, 10], [0, 3, 8, 14]][n], bars = upTo(4);
  head[N.PART_AT + 16] = 2; head[N.PART_AT + 17] = 80;
  const p = { ...N.toModel('', head, new Uint8Array(0)), tempo: 96 + 12 * n, events: bars.flatMap((b) => [...upTo(8).map((i) => hit(16 * b + 2 * i, 6, i % 2 ? 70 : 100)), hit(16 * b + 4, 5, 110), hit(16 * b + 12, 5, 112), ...kicks.map((s) => hit(16 * b + s, 4, 118)), ...[0, 4, 2, 6].map((x, i) => hit(16 * b + 4 * i, (x + b) % 8, 90, 'part2'))]) };
  const file = N.toFile(p); return { head: N.toHead(head, p, file), file };
};
const demoMemory = () => F.makeMemory({ kit: (k) => (k < 3 ? demoKit(k) : F.makeKit(`Kit ${k + 1}`)), phrases: upTo(3).map(demoPhrase), chain: (i) => { const d = F.makeChain(`Chain ${i + 1}`); if (!i) d.set([1, 1, 1, 2, 1, 3, 1, 2], F.STEP_AT); return d; } });
const demoFiles = () => Object.fromEntries([...upTo(3).map((k) => [F.kitFile(k), F.writeFile(M, 'kit', F.bytesOf(demoKit(k)))]), [F.patternFile(0), F.patternBytes(demoPhrase(1))], [F.backupFile(0), F.writeFile(M, 'backup', demoMemory())]].map(([p, x]) => [`ROLAND/SPD30/DATA01/${p}`, x]));
const demoDrive = () => C.openFolder(memoryDir('Demo memory', demoFiles()), M);
const ready = new WeakSet();
const view = (root, g) => { if (g.demo && !C.driveOf(g) && !ready.has(g)) { ready.add(g); demoDrive().then((d) => { if (!C.driveOf(g)) C.setDrive(g, d); }).catch((err) => g.error(err, 'The demo memory')); } return C.drivePage(root, g, def, M); };
const simulate = () => { const st = { kit: 0, notes: [] }; return { state: st, handle(b) {
  if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, M.family, 2, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
  const s = b[0] & 0xf0; if (s === 0xc0 && b[1] < M.kits) st.kit = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); return [];
} }; };

// ---------------------------------------------------------------- pages
const LAYERS = ['Layer A or head', 'Layer B or rim'], hiddenNote = { ...NO_CURVE, note: 'The SPD-30 keeps these values in its files but does not show them. They are not in the manual.' };
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true, params: KIT, cols: 3, namesFrom: ['kit'],
  sections: sections([['pads', 'Pads'], ['pad', 'Pad'], ['kit', 'Kit'], ['fx', 'Effect']]),
  layout: groups(['Pad', ...LAYERS, 'Kit', 'Phrase', 'Hi-hat', 'Knobs as control changes', 'Effect', 'Effect values', P.STEPS, HIDDEN, ...F.PLACES]),
  groupInfo: { ...plain(['Pad', ...LAYERS, 'Effect']), 'Effect values': NO_CURVE, [P.STEPS]: { ...NO_CURVE, note: 'Step 1 to 8 play in turn at the rate: the cutoff, frequency or level of each step.' }, [HIDDEN]: hiddenNote },
  kit: {
    label: 'Pads', section: 'pads', keepOrder: true, places: true, maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: F.PLACES.map((label, note) => ({ note, label })) } }],
    columns: P.COLUMNS.map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) })), param: (_k, col, p) => kitKey.get(`p${p}.${col}`) ?? null, channel: () => null, note: 'Tuning, layers, notes and the rest are on the Pad tab.',
  },
  name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon, generator: false,
  note: 'The SPD-30 takes kits only as files on a USB memory. Changes are heard after you load the file there.',
  actions: [
    { label: 'Save to USB memory', title: 'As a kit file or into a backup, read back to check', run: saveKit },
    { label: 'Open kit file', title: 'A single KIT01.BIN file', run: openFile },
    { label: 'Save as file', title: 'A kit file on this computer. For the SPD-30, put it into ROLAND/SPD30/DATA01/KIT on the USB memory', run: saveFile },
  ],
};
const phrase = {
  key: 'pattern', page: 'Phrase settings', icon: '♫', label: 'Phrase settings', size: N.HEAD, init: () => F.makePattern(), notLive: true, params: PHRASE, cols: 3, mainlib: false, generator: false, namesFrom: ['kit'],
  layout: groups(['Phrase', 'Part 1', 'Part 2', 'Part 3']), groupInfo: plain(['Phrase', 'Part 1', 'Part 2', 'Part 3']),
  name: F.phraseName, setName: F.setPhraseName, nameField: field(F.phraseName, F.setPhraseName), note: 'Open a phrase on the USB memory page: a backup, Part: Phrases. Its hits are on the page Pattern.',
  actions: [
    { label: 'Save to USB memory', title: 'These settings and every change of the page Pattern, into the backup in use', run: async (api) => { C.keepSettings(api.g, api.data); await savePhrases(api); } },
    { label: 'Open phrase file', title: 'A single PHRASE01.BIN file, in place of a phrase', run: async (api) => { await C.openPatternFile(api); } },
    { label: 'Save as file', title: 'Settings and hits as a phrase file on this computer. For the SPD-30, put it into ROLAND/SPD30/DATA01/PHRASE on the USB memory', run: C.savePatternFile },
  ],
};
const trig = {
  key: 'trig', page: 'Triggers', icon: '◎', label: 'Trigger bank', size: F.TRIG, init: () => F.makeTrig(), notLive: true, params: TRIG, cols: 3, mainlib: false, generator: false,
  layout: groups(['Input', 'Trigger', 'Rim', 'Hi-hat pedal']), groupInfo: plain(['Input', 'Trigger', 'Rim', 'Hi-hat pedal']), name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, note: `For the external pads. ${inBackup('A trigger bank is')}`, actions: saveIt('trig'),
};
const chain = {
  key: 'chain', page: 'Kit chains', icon: '⛓', label: 'Kit chain', size: F.CHAIN, init: () => F.makeChain(), notLive: true, params: CHAIN, cols: 3, mainlib: false, generator: false, namesFrom: ['kit'],
  layout: groups(['Kit chain']), groupInfo: { 'Kit chain': { note: 'The kits in the order they are played.', steps: false } }, name: F.nameOf, setName: F.setName, nameField: NAME_FIELD, note: inBackup('A chain is'), actions: saveIt('chain'),
};
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SETUP, init: F.makeSetup, notLive: true, params: SETUP, cols: 3, mainlib: false, generator: false, name: () => '', namesFrom: ['kit'],
  sections: sections([['play', 'Playing'], ['sound', 'Sound'], ['own', 'Pads'], ['midi', 'MIDI'], ['pads', 'Switches'], ['unit', 'Unit']]),
  layout: groups(['Now', 'Phrase recording', 'Click', 'Favorite kits', 'Ambience', 'Equalizer', 'Limiter', ...F.PLACES.slice(0, F.OWN), 'MIDI', 'Clock and phrases', 'Visual control', 'V-LINK clip of each pad', 'Foot switches', 'External pads as switches', 'Unit']),
  groupInfo: plain(['Click', 'Ambience', 'Equalizer', 'Limiter', 'Unit', ...F.PLACES.slice(0, F.OWN)]),
  note: inBackup('The setup is'), actions: [{ label: 'Save into a backup', title: 'Only the setup of the backup changes, its kits and phrases stay; read back to check', run: saveSetup }],
};

// ---------------------------------------------------------------- the page with the hits
const kitNow = (g, k) => { const x = C.memoryOf(g); return x && k < M.kits ? F.kitIn(x, k) : null; };
function kitMap(key, api) {
  const k = Number(key.slice(3)), d = kitNow(api.g, k);
  return { key, label: d ? F.nameOf(d) : `Kit ${k + 1}`, map: N.HITS.map(([pad, , p, side, note]) => { const i = d && F.instOf(d, p, side), sound = d && i >> 8 !== F.OFF ? F.instName(i) : ''; return { note, pad, sound, label: sound ? `${pad}: ${sound}` : pad }; }) };
}
const modelOf = (g, i) => { const { head, file } = C.slotOf(g, i); return N.toModel(F.phraseName(head), head, file); };
let shown = null, heardIn = [0, 0, 0]; // the app and the kits of the phrase on the page
const show = (g, i) => { shown = g; const p = modelOf(g, i); heardIn = p.parts.map((x) => Number(x.kit.slice(3))); return p; };
/** What a hit is on MIDI: the note and channel its pad has in the kit of the part. */
function wire(ctx, part, note, channel) {
  const h = N.HITS.find((x) => x[4] === note), d = h && kitNow(shown ?? ctx?.g ?? ctx, heardIn[N.PART_KEYS.indexOf(part.key)] ?? 0), o = d && F.layerAt(h[2], h[3]); return d && d[o + 14] < 128 ? [d[o + 13] < 16 ? d[o + 13] : channel, d[o + 14]] : [channel, note];
}
const groove = {
  pages: ['pattern'], ppq: N.PPQ, parts: N.parts(), kits: kitMap, kitsLocal: true,
  patterns: {
    label: 'Phrase', banks: [[0, 'Phrases']], count: F.PTN.count, slotLabel: (_b, i) => `${F.PTN.code(i)} ${shown && C.isOpen(shown, i) ? F.phraseName(C.slotOf(shown, i).head) : ''}`.trim(),
    empty: () => N.toModel('New phrase', F.makePattern(), new Uint8Array(0)),
    open: (api, _b, i) => { shown = api.g; return C.isOpen(api.g, i) ? show(api.g, i) : null; },
    read: async (api, _b, i) => { await C.readAgain(api.g); return show(api.g, i); },
    writable: () => true,
    keep: (api, _b, i, p) => { shown = api.g; const was = C.slotOf(api.g, i), file = N.toFile(p); C.keepPattern(api.g, i, { head: N.toHead(was.head, p, file), file }); },
    itemKey: (_b, i) => `pattern:${i}`, write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); await savePhrases(api); return []; },
    grids: [[480, '1/4'], [320, '1/4T'], [240, '1/8'], [160, '1/8T'], [120, '1/16'], [80, '1/16T'], [60, '1/32'], [40, '1/32T']],
    lengths: (p) => { const now = Math.round(p.length / N.barOf(...p.timeSig)); return [...new Set([...upTo(32).map((i) => i + 1), 48, 64, 96, now])].sort((a, b) => a - b).map((n) => [n, `${n} measure${n > 1 ? 's' : ''}`]); },
    window: { bars: 8 }, limits: { grid: 1, velocity: [1, 127], maxGate: N.GATE },
    getTitle: () => 'Read the backup in use again. Your changes stay', note: () => 'Name, beats, and the kit and level of each part: Phrase settings page.',
  },
  motion: { controls: () => [{ key: 'pedal', cc: 4, label: 'Hi-hat pedal', min: 0, max: 127 }] },
  audition: (part, note, vel, ctx) => { const [ch, n] = wire(ctx, part, note, part.channel & 15); return [[0x90 | ch, n, vel], [0x80 | ch, n, 0]]; },
  transport: { tempo: { min: 40, max: 260, step: 1 }, start: () => [0xfa], stop: () => [0xfc], cont: () => [0xfb], clock: 'always', unitNote: 'The SPD-30 plays the phrase of its kit, as stored in it. MIDI sync (Setup) must be AUTO or MIDI, and Receive start / stop on.' },
  preview: {
    label: 'Editor plays', unitLabel: 'SPD-30 plays', note: 'Editor plays: the phrase as it is here, sent as notes. All parts sound with the kit chosen on the SPD-30.',
    prepare: async () => true, finish: async () => {}, channel: (part) => part.channel ?? 9, knob: (_part, ctl, value, ch) => (ctl === 'pedal' ? [[0xb0 | ch, 4, value & 127]] : []),
  },
  ctlLabel: (ctl) => (ctl === 'pedal' ? 'Hi-hat pedal' : 'Kept as the SPD-30 wrote it'), ctlRange: (ctl) => ({ min: 0, max: ctl === 'pedal' ? 127 : 255 }),
  batch: {
    local: true, // files, no unit: Save works without a connection
    pending: (api) => C.pendingPatterns(api.g), send: async (api) => { await savePhrases(api); return []; }, refresh: (api) => C.readAgain(api.g),
    refreshLabel: 'Read again', refreshTitle: 'Read the backup in use again. Your changes stay', sendLabel: 'Save to USB memory',
    age: (api) => { const n = C.backupOf(api.g); return n === null ? null : { text: `Backup ${F.noText('backup', n)}`, title: 'The backup in use: the one last shown on the USB memory page' }; },
    empty: (api) => (C.memoryOf(api.g) ? null : 'No backup open. Open the USB memory on its page.'), note: 'Changes wait here until you save them into the backup.',
  },
};

const patches = (bytes) => { const f = F.ownFile(bytes), one = (d) => ({ object: 'kit', name: F.nameOf(d), data: d }); return f.kind === 'kit' ? [one(F.kitOf(f.data))] : f.kind === 'pattern' ? [] : upTo(M.kits).map((k) => one(F.kitIn(f.data, k))); };
const def = {
  coverage: 'Edits the kits (8 pads with two layers, 4 external pads, every effect), the phrases with their hits, trigger banks, kit chains and the setup in the SPD-30\'s files on a USB memory: it sends and takes none of them over MIDI. Over MIDI: kit selection. Checked with its OS 2.04 in an emulator, not on a unit.',
  deviceId: false, identity: { family: [M.family, 2] },
  unitSetup: [
    { name: 'USB MEMORY', value: 'SAVE: BACKUP', where: 'the MENU screen', need: 'opening its kits, phrases and setup here.', more: 'One kit or phrase: SAVE: KIT or PHRASE. Then move the USB memory to this computer. The files are in ROLAND/SPD30/DATA01.' },
    { name: 'Prog Change Rx', value: 'ON', where: 'the MIDI setup', need: 'selecting kits from the editor.', more: 'On the global channel, chosen here as MIDI channel. It is off on a new unit.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false, simulate, libraryItems: () => [], groove,
  pages: [{ key: 'spd30-usb', label: 'USB memory', icon: '▤', view }],
  files: [{
    kind: 'roland-spd30-file', label: 'SPD-30 kit, phrase or backup', accept: '.bin', ext: '.BIN',
    identify: (bytes) => { try { const f = F.ownFile(bytes); return { name: f.name || `SPD-30 ${f.kind}`, notes: { kit: 'A kit file of the SPD-30', pattern: 'A phrase of the SPD-30', backup: '99 kits, 50 phrases, triggers, kit chains and setup' }[f.kind] }; } catch { return null; } },
    patches, actions: [{ label: 'Open', title: 'On its page: a kit (the first one of a backup) or a phrase', run: async (api, e) => {
      const bytes = Uint8Array.from(e.bytes), [x] = patches(bytes); if (!x) { await openBytes(api, bytes); return; }
      api.g.setObjectData('kit', x.data); api.toast(`${x.name} is on the Kit page.`, 'good', 2500);
    } }],
  }],
  objects: [kit, phrase, trig, chain, setup],
  midiNotes: ['Kits, phrases, triggers, kit chains and setup: files on a USB memory (USB MEMORY menu).', 'Each sound of a pad sends and is played by its own note, set in the kit.', 'Program changes on the global channel select the kits 1 to 99. No bank select.', 'No SysEx but the identity request.'],
};
export default def;
export const _test = { KIT, PHRASE, TRIG, CHAIN, SETUP, demoKit, demoPhrase, demoMemory, demoDrive, demoFiles, saveKit, savePart, saveSetup, savePhrases, saveFile, openFile, simulate };
