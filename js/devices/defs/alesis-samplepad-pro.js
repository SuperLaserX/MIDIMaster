// Alesis SamplePad Pro (2014): kits of 17 pads and triggers, on internal sounds or WAV files, from its SD card. Everything here is
// from its own OS (1.1.00; Cortex-M), whose routines were run in an emulator (tools/alesis/emu/check_samplepad.py);
// docs/devices/alesis-samplepad-pro.md.
//
// Over MIDI (DIN and USB) the unit takes notes (its pads, by their notes) and program changes (kits), and throws SysEx away: kits
// are files on the card only (alesis-samplepad-pro-card.js). The ten kits in the unit itself cannot be reached.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { writeParam } from '../../core/model/memmap.js';
import * as F from './alesis-samplepad-pro-files.js';
import * as P from './alesis-samplepad-pro-params.js';
import * as T from './alesis-samplepad-pro-translate.js';
import * as C from './alesis-samplepad-pro-card.js';

const KIT_PARAMS = P.kitParams(), KITS = new Map(KIT_PARAMS.map((p) => [p.key, p]));
const set = (d, key, v) => writeParam(d, KITS.get(key), v);

async function openFile(api) {
  const [f] = await (api.pickFiles ?? pickFiles)('.kit', false) ?? [];
  if (f) api.g.setObjectData('kit', F.readKit(new Uint8Array(await f.arrayBuffer()), F.fileKitName(f.name ?? 'KIT')));
}
const saveFile = (api) => (api.download ?? downloadBlob)(F.writeKit(api.data), `${F.cleanName(F.kitName(api.data)) || 'KIT'}.KIT`);
async function saveCard(api) {
  if (!C.cardOf(api.g)) { await C.chooseCard(api.g); if (!C.cardOf(api.g)) return; }
  const f = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm });
  if (f) api.toast(`${F.fileKitName(f)} is written and read back the same. Dismount the card, then choose the kit on the SamplePad Pro.`, 'good', 6000);
}

/** The tables of a kit: each note once in a table; pads that share a note go to a second one. The key says which pad is which. */
export function padMaps(d) {
  const tables = [];
  for (const [p, label] of F.PAD_LIST) {
    const note = d[F.padAt(p) + F.NOTE] & 127; let t = tables.find((x) => !x.some((y) => y.note === note));
    if (!t) tables.push(t = []);
    t.push({ note, label, p });
  }
  return tables.map((t, i) => ({ key: t.map((x) => `${x.note}:${x.p}`).join(' '), label: i ? `Same notes${i > 1 ? ` ${i}` : ''}` : 'Pads', title: i ? 'Pads that share their note with a pad of the first table' : 'The pads and trigger inputs, by their MIDI notes', kit: { label: '', notes: t.map(({ note, label }) => ({ note, label })) } }));
}
const padIn = (key, note) => { const x = String(key).split(' ').find((y) => y.startsWith(`${note}:`)); return x ? Number(x.split(':')[1]) : null; };
const kitGrid = {
  label: 'Pads', section: 'pads', keepOrder: true, octave: -2, maps: padMaps,
  columns: [['loc', 'LOC', 'INT: an internal sound. CARD: WAV files of the card'], ['any', 'Sound', 'The internal sound, or the WAV file of layer A'], ['level', 'LEV', 'Level, 0 to 10'], ['pan', 'PAN', 'L4 to R4'], ['tune', 'TUNE', '-4 to +4'], ['reverb', 'REV', 'Reverb, 0 to 10'], ['mode', 'MODE', 'How the pad plays, or what it does'], ['note', 'MIDI', 'The note the pad sends and is played by'], ['group', 'MGRP', 'Mute group']].map(([key, label, help]) => ({ key, label, help })),
  param: (key, col, note) => { const p = padIn(key, note); return p == null ? null : KITS.get(`p${p}.${col}`) ?? null; },
  channel: (_k, g) => g?.channel ?? 0,
  playTitle: 'Play a pad on the SamplePad Pro when its name is clicked, with the kit it plays now',
  note: 'Layer B, velocities and sensitivity are on the Pad tab.',
};

// ---------------------------------------------------------------- demo mode: kits and file names of the editor's own
const demoWaves = () => ['DEMOKICK', 'DEMOSNR', 'DEMOSNRH', 'DEMOCLAP', 'DEMOLOOP', 'DEMOBELL', 'DEMOVOX'].map((n) => F.waveOfFile(`${n}.WAV`));
function demoKit(name, k) {
  const d = F.makeKit(name), w = demoWaves(), card = (p, a, b) => { d[F.padAt(p) + 7] = 1; F.setLayer(d, p, 0, w[a]); if (b != null) { F.setLayer(d, p, 1, w[b]); d[F.layerAt(p, 0) + 3] = 90; d[F.layerAt(p, 1) + 2] = 91; } };
  if (k) { card(0, 0); card(1, 1, 2); }
  if (k === 2) { card(2, 3); card(5, 4); set(d, 'p5.mode', 2); card(6, 6); }
  set(d, 'p4.pan', 3); set(d, 'p5.pan', -2); set(d, 'p1.reverb', 3 + k); set(d, 'p7.level', 6); set(d, 'p3.tune', k); if (k === 1) set(d, 'p10.mode', 4);
  return d;
}
const demoCard = () => C.memoryCard(Object.fromEntries(['DEMO_A', 'DEMO_B', 'DEMO_C'].map((n, i) => [`${n}.KIT`, F.writeKit(demoKit(n, i))])), demoWaves());
function simulate() {
  const st = { kit: 0, notes: [] };
  return { state: st, handle(b) { const s = b[0] & 0xf0; if (s === 0xc0 && b[1] < 99) st.kit = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); return []; } };
}

const cardPage = { key: 'samplepad-card', label: 'Card', icon: '▤', view: (root, g) => { if (g.demo && !C.cardOf(g)) C.setCard(g, demoCard()); return C.cardPage(root, g, def); } };

const def = {
  coverage: 'Kits: edits the kit files on the SamplePad Pro\'s SD card (17 pads and triggers: internal sound or two WAV files by velocity, level, pan, tune, reverb, mode, sensitivity, note, mute group). The SamplePad Pro sends and takes no kits over MIDI. Live over MIDI: playing its pads and choosing kits. Not included: the ten kits in the unit itself, its settings, and WAV files.',
  // no def.sysex: the unit has no SysEx of its own and does not answer the identity request
  deviceId: false,
  identity: false,
  unitSetup: [
    { name: 'LOAD SAMPLES/KITS VIA USB', value: 'opened', where: 'Menu', need: 'opening its card here without a card reader.', more: 'Dismount the drive on the computer first, then hold UP and LEFT on the unit to leave.' },
    { name: 'RECEIVE CHANNEL', value: 'the channel of this connection, or ALL', where: 'Menu, MIDI', need: 'playing pads and choosing kits.' },
    { name: 'RECEIVE PROGRAM CHANGES', value: 'YES', where: 'Menu, MIDI', need: 'choosing kits from the editor.' },
  ],
  describe: () => null,
  recognise: () => false,
  isOwn: () => false,
  isRequest: () => false,
  simulate,
  libraryItems: () => [],
  pages: [cardPage],
  files: [{
    kind: 'samplepad-pro-kit', label: 'SamplePad Pro kit', accept: '.kit', ext: '.KIT',
    identify: (bytes) => (F.isKitFile(bytes) ? { name: F.kitName(bytes), notes: 'A kit file of the SamplePad Pro\'s card' } : null),
    patches: (bytes) => { const d = F.readKit(bytes); return [{ object: 'kit', name: F.kitName(d), data: d }]; },
    actions: [{ label: 'Open', title: 'On the Kit page', run: async (api, e) => { api.g.setObjectData('kit', F.readKit(Uint8Array.from(e.bytes), e.name)); api.toast('The kit is on the Kit page.', 'good', 2500); } }],
  }],
  objects: [{
    key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true,
    params: KIT_PARAMS, cols: 3,
    sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }],
    layout: ['Pads', 'Pad', 'Sound', 'Layer A', 'Layer B', 'Playing'].map((group) => ({ group })),
    kit: kitGrid,
    name: F.kitName, setName: F.setKitName,
    nameField: { length: F.NAME_LENGTH, upper: true, chars: F.NAME_CHARS, help: 'The name of the file on the card: 8 capital letters and digits', get: F.kitName, set: F.setKitName },
    category: () => 'drums', patchKinds: ['rhythm'],
    toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
    note: 'A kit is a file on the SD card: changes are heard after it is saved there and chosen again on the SamplePad Pro.',
    actions: [
      { label: 'Save to card', title: 'As a new kit or in place of one, read back to check', run: saveCard },
      { label: 'Open kit file', title: 'A single .KIT file', run: openFile },
      { label: 'Save as file', title: 'A .KIT file on this computer', run: saveFile },
    ],
  }],
  midiNotes: ['Kits: files in the KITS folder of its SD card.', 'Live, on its receive channel: notes play the pads that stand on them, program changes 1 to 10 choose the kits in the unit, 11 to 99 those of the card by name.'],
};
export default def;
export const _test = { KIT_PARAMS, demoKit, demoCard, demoWaves, padMaps, saveCard, saveFile, openFile };
