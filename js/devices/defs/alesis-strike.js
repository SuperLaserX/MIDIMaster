// Alesis Strike drum module (2016): kits of 24 trigger zones with two instruments each, from its SD card. Everything here is
// from its own OS (1.50; Blackfin), whose routines were run in an emulator (tools/alesis/emu/strike_unit.mjs, check_strike.mjs);
// docs/devices/alesis-strike.md.
//
// Over MIDI the unit
//   sends its trigger setup from its SYSEX page (SEND SYX) and takes it back at any time (SysEx 0D); no SysEx asks for it;
//   takes notes, program changes and the controllers 118 and 119 (next and previous kit).
// Kits and instruments never travel over MIDI: they are files on the card (alesis-strike-card.js).
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { writeParam } from '../../core/model/memmap.js';
import * as F from './alesis-strike-files.js';
import * as P from './alesis-strike-params.js';
import * as T from './alesis-strike-translate.js';
import * as C from './alesis-strike-card.js';
import { INPUTS } from './alesis-strike-data.js';

const SEND_STEPS = 'open Utility, SYSEX on the Strike and press SEND SYX';
const DRUMS = 9; // channel 10
const byKey = (list) => new Map(list.map((p) => [p.key, p]));

// ---------------------------------------------------------------- kits: files
const KIT_PARAMS = P.kitParams(), KITS = byKey(KIT_PARAMS);
/** Plain kits of the editor's own. */
const newKit = (name = 'Init kit', k = 0) => {
  const at = (f, i) => { const l = P.byFolder().find(([x]) => x === f)[1]; return `${f}/${l[(i + 7 * k) % l.length][1]}`; };
  return F.makeKit(name, {
    'Kick1 Head': [at('Kicks', 0), 85], 'Snare Head': [at('Snares', 0), 82], 'Snare Rim': [at('Snares', 4), 78], 'Tom1 Head': [at('Toms', 0), 80, -20, 3], 'Tom2 Head': [at('Toms', 1), 80], 'Tom3 Head': [at('Toms', 2), 80, 20, -3], 'Tom4 Head': [at('Toms', 3), 80, 30, -5],
    'HiHat Bow': [at('HiHats', 0), 72, -15], 'HiHat Edge': [at('HiHats', 1), 72, -15], 'HiHat Foot': [at('HiHats', 2), 70, -15], 'Crash1 Bow': [at('Crashes', 0), 74, -25], 'Crash1 Edge': [at('Crashes', 1), 74, -25], 'Ride1 Bell': [at('Rides', 0), 70, 25], 'Ride1 Bow': [at('Rides', 1), 70, 25],
  });
};
async function openFile(api) {
  const [f] = await (api.pickFiles ?? pickFiles)('.skt', false) ?? [];
  if (f) api.g.setObjectData('kit', F.readKit(new Uint8Array(await f.arrayBuffer()), f.name));
}
const saveFile = (api) => (api.download ?? downloadBlob)(F.writeKit(api.data), `${F.kitName(api.data) || 'Kit'}.skt`);
async function saveCard(api) {
  if (!C.cardOf(api.g)) { await C.chooseCard(api.g); if (!C.cardOf(api.g)) return; }
  const k = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm });
  if (k) api.toast(`${k.name} is on the card in Kits/${k.folder}, read back the same.`, 'good', 4000);
}
const cell = new Map(F.PAD_LIST.map(([, , n], p) => [n, p]));
const kitGrid = {
  label: 'Pads', section: 'pads', keepOrder: true, octave: -2,
  maps: () => [{ key: 'pads', label: '24 pads', title: 'The trigger zones of the unit', kit: { label: '', notes: F.PAD_LIST.map(([, label, note]) => ({ note, label })) } }],
  columns: [
    ['ainst', 'Instrument A', 'The first layer'], ['alevel', 'Level A', '0 is OFF', true], ['apan', 'Pan A', 'L50 to R50'], ['asemi', 'Semi A', '-12 to 12'],
    ['binst', 'Instrument B', 'The second layer, played together with the first'], ['blevel', 'Level B', '0 is OFF'], ['rev', 'Reverb', 'Reverb send'], ['fx1', 'FX1', 'Send to effect 1'], ['fx2', 'FX2', 'Send to effect 2'], ['mute', 'Mute group', 'Pads of one group cut each other off'],
  ].map(([key, label, help, dims]) => ({ key, label, help, ...(dims ? { dims: true } : {}) })),
  param: (_k, col, note) => KITS.get(`p${cell.get(note)}.${col}`) ?? null,
  channel: () => DRUMS,
  playTitle: 'Play a pad on the Strike when its name is clicked, with the kit the Strike plays now',
  note: 'Everything else of a pad is on the Pad tab.',
};

// ---------------------------------------------------------------- the trigger setup: live
const TRIGGER_PARAMS = P.triggerParams((_v, ctx, d) => (ctx?.loaded?.has('triggers') ? F.setupMessage(d) : null)); // never the start values over the unit's own
let waiting = null;
function fetchTriggers(api) {
  const tr = api.g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  waiting?.();
  api.toast(`Now ${SEND_STEPS}.`, 'info', 15000);
  return new Promise((resolve, reject) => {
    let off = null; const end = (f, v) => { clearTimeout(timer); off?.(); waiting = null; f(v); };
    const timer = setTimeout(() => end(reject, new Error(`Nothing arrived. To send its trigger setup, ${SEND_STEPS}.`)), api.wait ?? 60000);
    waiting = () => end(reject, new Error('Asked again.'));
    off = tr.on('sysex', (raw) => { if (F.isSetup(raw)) end(resolve, F.setupOf(raw)); });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 300)); // demo mode: SEND SYX pressed
  });
}

async function sendTriggers(api) {
  if (!api.g.loadedKeys?.has('triggers') && !(await api.confirm('Send triggers', 'These are start values, not read from the Strike. Replace its trigger setup with them?', 'Send'))) return;
  api.send(F.setupMessage(api.data)); api.g.loadedKeys?.add('triggers'); api.toast('Sent.', 'good', 2000);
}

// ---------------------------------------------------------------- demo mode
function simulate() {
  const st = { triggers: P.startTriggers(), kit: 0, notes: [] };
  return {
    state: st, panel: () => [F.setupMessage(st.triggers)],
    handle(b) {
      const s = b[0] & 0xf0;
      if (s === 0xb0 && (b[1] === 118 || b[1] === 119)) st.kit += b[1] === 118 ? 1 : -1;
      if (s === 0x90 && b[2]) st.notes.push(b[1]);
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e && b[3] === 0x06 && b[4] === 0x01) return [Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x02, 0x00, 0x00, 0x0e, 0x00, 0x00, 0x48, 0x00, 0x31, 0x2e, 0x35, 0x30, 0xf7])];
      if (F.isSetup(b)) st.triggers = F.setupOf(b);
      return [];
    },
  };
}
const DEMO_FX = [{ 'rev.type': 3, 'fx0.type': 1, 'comp.type': 2 }, { 'rev.type': 8, 'fx0.type': 9, 'fx1.type': 5, 'eq.on': 0 }, { 'rev.type': 14, 'fx0.type': 14, 'fx1.type': 16, 'comp.type': 6, 'eq.on': 0 }];
const demoKit = (name, k) => { const d = newKit(name, k); for (const [key, v] of Object.entries(DEMO_FX[k])) writeParam(d, KITS.get(key), v); return F.writeKit(d); };
const demoCard = () => C.memoryCard({ 'USER/Demo kit 1': demoKit('Demo kit 1', 0), 'USER/Demo kit 2': demoKit('Demo kit 2', 1), 'ACOUSTIC/Demo kit 3': demoKit('Demo kit 3', 2) });

const describe = (raw) => (!F.isUnit(raw) ? null : F.isSetup(raw) ? 'Strike trigger setup' : `Strike message ${raw[5].toString(16).padStart(2, '0')}`);
const KIT_KIND = 'strike-kit';
const cardPage = { key: 'strike-card', label: 'Card', icon: '▤', view: (root, g) => { if (g.demo && !C.cardOf(g)) C.setCard(g, demoCard()); return C.cardPage(root, g, def); } };

const def = {
  coverage: 'Kits: edits the kit files on the Strike\'s SD card (24 pads with two layers from its 1902 instruments and your own, sends, reverb, two effects, compressor, equalizer and what each pad sends over MIDI). The Strike sends and takes no kits over MIDI. Trigger setup: live, all 22 inputs and the hi-hat pedal. Checked with routines of its own OS 1.50 in an emulator, not yet on a real Strike.',
  sysex: { manufacturer: [0x00, 0x00, 0x0e], model: 0x48 },
  deviceId: false,
  identity: (raw) => raw[5] === 0x00 && raw[6] === 0x00 && raw[7] === 0x0e && raw[8] === 0x00 && raw[9] === 0x00 && raw[10] === 0x48,
  unitSetup: [
    { name: 'DRUM CHAN', value: 'OMNI, or 10', where: 'Utility > MIDI', need: 'playing pads and changing kits from the editor.' },
    { name: 'SEND SYX', value: 'press it', where: 'Utility > SYSEX', need: 'reading the trigger setup.', more: 'The Strike cannot be asked for it. It takes a trigger setup from the editor at any time.' },
  ],
  describe,
  recognise: F.isSetup,
  isOwn: F.isUnit,
  isRequest: () => false,
  simulate,
  libraryItems: (msgs) => msgs.flatMap((raw, i) => (F.isSetup(raw) ? [{ key: `t${i}`, label: 'Trigger setup', name: '', object: 'triggers', data: F.setupOf(raw), msgs: [raw] }] : [])),
  pages: [cardPage],
  panelDump: { text: SEND_STEPS, quiet: 3000, expect: 1 },
  files: [{
    kind: KIT_KIND, label: 'Strike kit', accept: '.skt', ext: '.skt',
    identify: (bytes, fileName) => (F.isKitFile(bytes) ? { name: F.kitName(F.readKit(bytes, fileName)), notes: 'A kit file of the Strike\'s card' } : null),
    patches: (bytes, name) => { const d = F.readKit(bytes, name || 'Kit'); return [{ object: 'kit', name: F.kitName(d), data: d }]; },
    actions: [{ label: 'Open', title: 'On the Kit page', run: async (api, e) => { api.g.setObjectData('kit', F.readKit(Uint8Array.from(e.bytes), e.name)); api.toast('The kit is on the Kit page.', 'good', 2500); } }],
  }],
  objects: [
    {
      key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => newKit(), notLive: true,
      params: KIT_PARAMS, cols: 3,
      sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }, { key: 'fx', label: 'Effects' }],
      layout: ['Pads', 'Pad', 'Layer A', 'Layer B', 'Sends', 'Playing', 'MIDI', 'Reverb', 'Effect 1', 'Effect 2', 'Compressor', 'Equalizer'].map((group) => ({ group })),
      kit: kitGrid,
      multi: {
        page: 'MIDI channels', label: 'Pads', count: F.PADS, section: (i) => `pad${i}`, partLabel: (i) => F.PAD_LIST[i][1],
        channels: Array.from({ length: 16 }, (_, i) => [i, P.pp2(i + 1)]),
        note: 'The channel and note each pad sends when it is hit. Incoming notes play the pads on the drum channel (Utility > MIDI on the Strike).',
        columns: [{ label: 'Instrument', params: ['Instrument A'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Note', params: ['Note'] }, { label: 'Level', params: ['Level A'], role: 'level' }, { label: 'Pan', params: ['Pan A'], role: 'pan' }],
      },
      name: F.kitName, setName: F.setKitName,
      nameField: { ...C.NAME_FIELD, get: F.kitName, set: F.setKitName },
      category: () => 'drums', patchKinds: ['rhythm'],
      toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
      note: 'A kit is a file on the Strike\'s SD card: changes are heard after it is saved to the card and the kit is chosen again on the Strike.',
      actions: [
        { label: 'Save to card', title: 'Into a folder of the card, read back to check', run: saveCard },
        { label: 'Open kit file', title: 'A single .skt file', run: openFile },
        { label: 'Save as file', title: 'A .skt file to copy into a folder under Kits on the card', run: saveFile },
      ],
    },
    {
      key: 'triggers', page: 'Triggers', icon: '⚙', label: 'Trigger setup', size: F.TRIGGERS, init: P.startTriggers, mainlib: false,
      fetch: fetchTriggers, fetchOnOpen: false,
      receive: (raw, _d, ctx) => { if (!F.isSetup(raw)) return null; ctx.loaded?.add('triggers'); return F.setupOf(raw); },
      params: TRIGGER_PARAMS, cols: 3,
      layout: [{ group: 'Trigger inputs', wide: true, rows: INPUTS.map((label, t) => ({ label, keys: P.TRIGGER_ROWS.map(([k]) => `t${t}.${k}`) })) }, { group: 'All pads' }, { group: 'Hi-hat' }],
      name: () => '',
      note: 'Every change sends the whole setup.',
      warning: (ctx) => (ctx?.loaded?.has('triggers') ? null : 'until the setup is read, changes stay here: they would replace all of it.'),
      actions: [{ label: 'Send triggers', title: 'This whole trigger setup to the Strike', run: sendTriggers }],
      toSyx: (d) => Array.from(F.setupMessage(d)),
      fromSyx: (msgs) => { const m = msgs.find(F.isSetup); return m ? F.setupOf(m) : null; },
    },
  ],
  midiNotes: ['Card as a USB drive: SysEx 0E, repeated every 3 s while it is on (untested on a real Strike).', 'Trigger setup: SysEx both ways, sent by the Strike only from its SYSEX page.', 'Kits: files on the SD card. Program changes choose a kit of the folder shown on the Strike; CC 118 and 119 step to the next and previous one.'],
};
export default def;
export const _test = { KIT_PARAMS, TRIGGER_PARAMS, newKit, demoCard, saveCard, saveFile, openFile, fetchTriggers, sendTriggers };
