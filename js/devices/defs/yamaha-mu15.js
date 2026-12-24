// Yamaha MU15 Tone Generator (V1.01). Live over MIDI: system, the three effects, the 16 parts with their MIDI channels page and
// mixer, the two drum setups, in the sound module modes XG and TG300B. The unit keeps nothing of it at power off and has no
// memories. docs/devices/yamaha-mu15.md.

import * as X from './yamaha-mu15-xg.js';
import { xgEditor } from './yamaha-xg-editor.js';
import { xgTranslator } from './yamaha-xg-translate.js';
import { boardSimulator } from './yamaha-xg-boards-sim.js';

const { MODE } = X;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const KEYS = ['effects', 'parts', 'drums'];
const LABELS = { system: 'System', effects: 'Effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2' };
const { readObject, follow, KIT, files, libraryItems, fullDump, request } = xgEditor({
  X, name: 'MU15', labels: LABELS, kitOf: X.kitOf, kitTexts: { playTitle: 'Play an instrument on the MU15 when its name is clicked.' },
});
const TR = xgTranslator({ X, family: 'yamaha-mu15', name: 'MU15', relatives: ['yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'] });

// ------------------------------------------------------------------ the sound module
/** The MU15 has no message that tells its mode: notes that are silent in every TG300B kit do (yamaha-mu15-xg.js MODE_BLOCKS). */
async function readModule(api) {
  for (const addr of X.MODE_BLOCKS) {
    const own = (raw) => { const m = X.parseXg(raw); return !!m?.bulk && m.addr.every((v, i) => v === addr[i]); };
    if (X.modeOfNote(await api.request(X.xgRequest(api.ctx, addr), own, (raw) => X.parseXg(raw).data)) === MODE.TG300B) return MODE.TG300B;
  }
  return MODE.XG;
}
async function readSystem(api) {
  const d = await readObject(api, 'system');
  d[7] = await readModule(api);
  return d;
}
async function changeModule(api) {
  const { g } = api;
  const r = await api.form('Sound module', [{ key: 'mode', label: 'Mode', type: 'select', value: String(api.data[7]), options: X.MODES.map(([v, l]) => ({ value: String(v), label: l })) }], 'Change',
    'The MU15 sets everything back to the start values of the mode: save what you want to keep first.');
  if (!r) return;
  const mode = Number(r.mode);
  for (const m of X.moduleMessages(mode, api.ctx)) { await g.client.send(Uint8Array.from(m)); await (g.demo ? null : pause(500)); }
  for (const k of KEYS) { g.loadedKeys?.delete(k); delete g.objectData[k]; }
  const d = await readSystem(api);
  api.setData(d);
  for (const k of KEYS) g.emit('object', k);
  if (d[7] !== mode) api.toast(`The MU15 did not change to ${X.MODES[mode][1]}.`, 'warn', 6000);
}

const neverSend = (raw) => {
  if (X.isXg(raw) && (raw[2] & 0xf0) === 0x10 && !raw[4] && !raw[5] && raw[6] === 0x7f) return 'the message All Parameter Reset (use Sound module on the System page)';
  return X.isTestStart(raw) ? 'the message that starts the MU15\'s test program' : null;
};

// ------------------------------------------------------------------ pages
const LIVE = 'Live over MIDI, lost at power off. The MU15 sends no panel changes: Get from device shows them.';
const TG_NOTE = 'In TG300B the panel key Play/Edit takes the MU15 back to XG.';
const note = (text = '') => (ctx) => [LIVE, text, X.modeOf(ctx) === MODE.TG300B ? TG_NOTE : ''].filter(Boolean).join(' ');

export default {
  coverage: 'Edits the MU15 live: system, the three effects with every type\'s parameters, the 16 parts (MIDI channels page and mixer) and the two drum setups, with every voice and kit by name in the sound module modes XG and TG300B. The unit has no memories.',
  // no def.sysex: it takes every device number and always answers with 1, so there is none to show
  deviceId: false,
  gapAfter: (b) => (X.isModuleChange(b) ? 500 : 0), // it sets up everything again before it takes the next message
  unitSetup: [
    { name: 'Host select switch', value: 'MIDI', when: 'on the MIDI sockets', need: 'everything this editor does.', required: true, more: 'Its other positions are for the computer connection (TO HOST).' },
  ],
  recognise: (raw) => { const m = X.parseXg(raw); return !!m && !!X.placeOf(m.addr); },
  isOwn: X.isXg,
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === X.XG,
  simulate: () => boardSimulator({ X, name: 'MU15', startOf: X.startOf, loadKit: X.loadKitIn, docMode: false, pushLimits: false, identity: [0x51, 0x03, 0, 0, 0, 0x01] }),
  neverSend,
  skipOnSend: (raw) => neverSend(raw) ?? (X.isXg(raw) && X.parseXg(raw)?.addr[0] === 1 ? 'the unit\'s XG name (read only)' : null),
  requests: [request('System', [0, 0, 0]), request('XG name', [1, 0, 0]), request('Reverb', [2, 1, 0]), request('Chorus', [2, 1, 0x20]), request('Variation', [2, 1, 0x40]), request('Part 1', [8, 0, 0])],
  fullDump,
  libraryItems,
  connectTasks: [{ label: 'Following the MU15', run: follow }],
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE, autoLoad: true,
      init: X.systemInit, fetch: readSystem, params: X.PARAMS.system, sendParam: X.sendParam, note: note(),
      sendAll: { label: 'Send to MU15', build: (d, ctx) => X.objectMessages('system', d, ctx) },
      toSyx: (d, ctx) => X.objectMessages('system', d, ctx).flat(),
      fromSyx: (msgs) => { const r = X.applyMessages('system', msgs, X.systemInit()); return r.count ? r.data : null; },
      actions: [{ label: 'Sound module…', title: 'Change the sound module mode: XG or TG300B. The same mode again: its start values', run: changeModule }],
    },
    {
      key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: X.EFFECTS_SIZE, autoLoad: true,
      init: X.effectsInit, fetch: (api) => readObject(api, 'effects'), params: X.PARAMS.effects, sendParam: X.sendParam, cols: 3,
      sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }], sectionLabel: 'Effect',
      toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon,
      note: note(),
      groupInfo: { Parameters: { note: 'The MU15 has no page for these: names and values as on the MU50 (PitchCng: MU100R).' } },
      ...files('effects'),
    },
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: X.PARTS * X.PART_SIZE, autoLoad: true,
      init: X.partsInit, fetch: async (api) => X.asShown(await readObject(api, 'parts'), X.modeOf(api.ctx)), params: X.PARAMS.parts, sendParam: X.sendParam, cols: 3,
      sections: Array.from({ length: X.PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part',
      toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: X.PARTS, section: (i) => `p${i}`, partLabel: X.partLabel,
        columns: [
          { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Voice', params: ['Voice'], role: 'patch' },
          { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
          { label: 'Reverb', params: ['Reverb Send'], role: 'send' }, { label: 'Chorus', params: ['Chorus Send'], role: 'send' }, { label: 'Variation', params: ['Variation Send'], role: 'send' },
          { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
        ],
        on: (i, d) => d[i * X.PART_SIZE + 4] < 16,
      },
      note: note(),
      ...files('parts'),
      // the parts make the MU15 load the kits' own settings into the drum setups: that page reads them again
      sendAll: { label: 'Send to MU15', build: (d, ctx) => { ctx.loaded?.delete('drums'); return X.objectMessages('parts', d, ctx); } },
    },
    {
      key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setups', size: 2 * X.DRUM_SIZE,
      init: X.drumsInit, fetch: (api) => readObject(api, 'drums'), params: X.PARAMS.drums, sendParam: X.sendParam, cols: 4,
      kit: KIT,
      toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
      note: note('The kits of the parts set to drumS1 and drumS2, one row per instrument.'),
      ...files('drums'),
    },
  ],
};

export const _test = { X, readSystem, readModule, changeModule, neverSend };
