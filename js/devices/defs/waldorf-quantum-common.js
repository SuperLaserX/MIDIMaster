// Waldorf Quantum, Quantum MK2, Iridium, Iridium Keyboard and Iridium Core (OS 4.0.6): one patch editor for all, with what each model has
// and has not. Patches are .qpat files on an SD card or USB stick: no MIDI message carries one. What MIDI does reach: -live.js.
// File: -file.js; settings: -data.js, -texts.js, -params.js; docs/devices/waldorf-quantum.md.

import { toast, pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { categoryOfAttributes } from '../../core/mainlib/packs/waldorf-quantum.js';
import * as F from './waldorf-quantum-file.js';
import { makeParams, layoutOf, groupInfoOf, SECTIONS, sectionKey } from './waldorf-quantum-params.js';
import { quantumWavetables, readWavetable, writeWavetable } from './waldorf-quantum-wavetable.js';
import { toCommon, fromCommonFor } from './waldorf-quantum-translate.js';
import { createLive } from './waldorf-quantum-live.js';
import { samplesPage, livePage } from './waldorf-quantum-pages.js';
import { simulate } from './waldorf-quantum-sim.js';

/** Every model takes the patches of the others: the same file, read by the names in it. */
export const DEVICE_IDS = ['waldorf-quantum', 'waldorf-quantum-mk2', 'waldorf-iridium', 'waldorf-iridium-keyboard', 'waldorf-iridium-core'];
const CHARS = charRange(32, 126);
const ROOM = 31;
const headField = (at, label, more = {}) => ({ label, length: ROOM, chars: CHARS, get: (d) => F.headText(d, at), set: (d, s) => { F.setHeadText(d, at, s); return d; }, help: `${ROOM} characters: letters, digits and signs`, ...more });
const MACROS = ['Top-L', 'Top-R', 'Center', 'Bottom-L', 'Bottom-R'];
const keyText = (key, layer, label, card) => ({ label, card, section: 'names', length: ROOM, chars: CHARS, get: (d) => F.getText(d, layer, key), set: (d, s) => { F.setText(d, layer, key, s); return d; }, help: `${ROOM} characters` });
const namesCard = (layer, o) => `OSC ${o}${layer ? ' (layer 2)' : ''}`;
const nameFields = [
  headField(F.NAME, 'Name'), headField(F.AUTHOR, 'Author', { section: 'patch', card: 'Author, bank and attributes' }),
  ...[0, 1, 2, 3, 4].map((k) => headField(F.ATTRIBUTE(k), k ? `Attribute ${k + 1}` : 'Bank', { section: 'patch', card: 'Author, bank and attributes' })),
  ...[0, 1].flatMap((layer) => [1, 2, 3].flatMap((o) => [keyText(`V4Osc${o}TemplateName`, layer, 'Template', namesCard(layer, o)), ...MACROS.map((m, i) => keyText(`V4Osc${o}Macro${i + 1}Name`, layer, `Macro ${i + 1} (${m})`, namesCard(layer, o)))])),
];
const nameOf = (d) => F.headText(d, F.NAME).trim();
const plainName = (name) => String(name || '').replace(/\.[^.]+$/, '').replace(/^\d{3,5}-/, '');

export function quantum({ model, name }) {
  const params = makeParams(model);
  const live = createLive(model);
  const read = (b) => F.open(b instanceof Uint8Array ? b : new Uint8Array(b), model);
  const fileName = (d) => `${safeFileName(nameOf(d) || 'patch')}.qpat`;

  async function openFile(api) {
    const files = await pickFiles('.qpat', false);
    if (!files?.length) return;
    let d;
    try { d = read(new Uint8Array(await files[0].arrayBuffer())); } catch (err) { api.toast(err.message, 'warn', 6000); return; }
    api.setData(d);
    api.toast(`${nameOf(d) || files[0].name} is open. The unit gets it as a file.`, 'good', 4000);
  }
  function copyLayer(api) {
    const d = Uint8Array.from(api.data);
    d.copyWithin(F.HEAD + F.LAYER, F.HEAD, F.HEAD + F.LAYER);
    let out = d;
    for (const kind of ['wavetable', 'map']) for (let o = 0; o < 3; o++) { const b = F.getResource(d, 0, kind, o); out = F.withResource(out, 1, kind, o, b ? Uint8Array.from(b) : null); }
    api.setData(out);
    api.toast(F.twoLayers(d) ? 'Layer 2 is now the same as layer 1.' : 'Copied. Layer 2 plays once Timbre Mode (Patch) is Split or Layered.', 'good');
  }

  const patch = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', init: () => F.initPatch(model), anyLength: true, libraryParams: 'shown',
    params, sections: SECTIONS, sectionLabel: 'Pages', layout: layoutOf(params), groupInfo: groupInfoOf(), cols: 2, namesFrom: [],
    note: (_ctx, g) => { const s = g ? live.stateOf(g.ctx.data) : null; return `Edits a .qpat file: save it to an SD card or USB stick for the unit. ${s?.session || s?.mapping ? 'Settings with a controller go live, for layer 1; the rest only in the file.' : 'The Live page opens the settings MIDI reaches.'}`; },
    badge: (g) => { const s = live.stateOf(g.ctx.data); return s.session || s.mapping ? { text: 'Live', kind: 'live', title: `Go live: ${[s.session ? 'the 40 controls of the MIDI-CI session' : '', s.mapping ? `the ${s.mapping.size} settings of ${s.mappingName}` : ''].filter(Boolean).join(', ')}` } : null; },
    multi: {
      tab: 'parts', label: 'Layers', count: (d) => (F.twoLayers(d) ? 2 : 1), section: (i) => sectionKey('layer', i), partLabel: (i) => `Layer ${i + 1}`, on: (i, d) => !F.twoLayers(d) || F.getL(d, i, 'LayerActive') > 0,
      columns: [{ label: 'On', params: ['Active'], role: 'on' }, { label: 'Voices', params: ['Voices'] }, { label: 'Split keys', params: ['Min Key', 'Max Key'] }, { label: 'Notes', params: ['Min Note', 'Max Note'] }],
      note: 'The MIDI channel of each layer is a setting of the unit (GLOBAL > MIDI), not of the patch. Patch > Timbre Mode turns the second layer on.',
    },
    name: nameOf, setName: (d, s) => { F.setHeadText(d, F.NAME, s); return d; }, nameField: nameFields,
    category: (d) => categoryOfAttributes([1, 2, 3, 4].map((k) => F.headText(d, F.ATTRIBUTE(k)).trim()).filter(Boolean)),
    sendParam: live.sendParam,
    actions: [
      { label: 'Open .qpat...', title: 'A patch file of any Quantum or Iridium, from OS 1 on', run: openFile },
      { label: 'Save .qpat', title: 'Without a change it is the very file that was opened; with one, as OS 4.0.6 writes it', run: (api) => downloadBlob(F.save(api.data, model), fileName(api.data)) },
      { label: 'Init', title: 'The unit\'s own starting values', run: (api) => api.setData(F.initPatch(model)) },
      { label: 'Copy layer 1 to 2', title: 'Every setting, wavetable and sample map', run: copyLayer },
    ],
    toCommon, fromCommon: fromCommonFor(model),
    generator: { send: 'none', exclude: ['Not used', 'Layer mode', 'Layer', 'Outputs and input', 'Pads held', (p) => /\(layer 2\)$/.test(p.group)], note: 'Results stay in the editor: Keep opens one in the Patch page.' },
  };

  // ---------------------------------------------------------------- files
  const looksOwn = (b, file) => F.isPatchFile(b) && !/\.qpre$/i.test(String(file ?? '')); // a .qpre holds the settings of one module
  function identify(bytes, file = '') {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!looksOwn(b, file)) return null;
    let parts;
    try { parts = F.partsOf(b); } catch { return null; }
    return { name: F.latin(b, F.NAME.at, 32).trim() || plainName(file), notes: parts.length > 1 ? 'two layers' : 'one layer' };
  }
  const files = [{
    kind: 'qpat', label: 'Quantum / Iridium patch', accept: '.qpat', ext: '.qpat', identify,
    patches: (bytes) => { const data = F.decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), model); return [{ object: 'patch', name: nameOf(data), data, tags: [] }]; },
    actions: [{ label: 'Open in the Patch page', title: 'Nothing is sent', run: (api, e) => { const d = read(e.bytes); api.g.setObjectData('patch', d); toast(`${nameOf(d) || e.name} is in the Patch page.`, 'good'); api.g.nav?.('patch'); } }],
  }];
  function readFile(file, bytes) {
    const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    if (!looksOwn(b, file?.name ?? file)) return null;
    const data = F.decode(b, model);
    return [{ object: 'patch', data, label: 'Patch', name: nameOf(data) }];
  }

  // ---------------------------------------------------------------- wavetables of the patch on the page
  const slot = (id) => { const [layer, osc] = String(id).split('.').map(Number); return { layer, osc }; };
  const patchData = (g) => (g.objectData.patch ||= F.initPatch(model));
  const wavetables = quantumWavetables({
    slots: (g) => { const d = g?.objectData?.patch; const two = d && F.twoLayers(d); return (two ? [0, 1] : [0]).flatMap((l) => [0, 1, 2].map((o) => ({ id: `${l}.${o}`, label: `${two ? `Layer ${l + 1}, oscillator` : 'Oscillator'} ${o + 1} of the patch` }))); },
    read: async (g, s) => { const { layer, osc } = slot(s?.id ?? s); const b = F.getResource(patchData(g), layer, 'wavetable', osc); if (!b) throw new Error('The patch holds no wavetable for this oscillator. The tables of the unit itself are not in the file.'); return readWavetable(b); },
    send: async (g, table, s) => {
      const { layer, osc } = slot(s?.id ?? s);
      const d = F.withResource(patchData(g), layer, 'wavetable', osc, writeWavetable(table));
      const key = `Osc${osc + 1}WavetableTable`;
      F.setName(d, layer, `Osc${osc + 1}Type`, 'Wavetable'); F.setF(d, layer, key, F.byKey.get(key).list.length - 1);
      g.setObjectData('patch', d);
    },
  });

  const link = ({ output = '', input = '' } = {}) => {
    const can = ['cc', 'pc', 'notes', 'sysex', 'reply'];
    return /quantum|iridium/i.test(`${output} ${input}`) ? { key: 'usb', label: 'USB', short: 'USB', can, gap: 2, note: 'USB: controllers both ways and MIDI-CI. Patches go as files.' }
      : { key: 'din', label: 'MIDI', short: 'DIN', can, gap: 4, note: 'MIDI: controllers both ways and MIDI-CI. Patches go as files.' };
  };
  const ownSysex = (b) => b[0] === 0xf0 && b[1] === 0x3e;
  return {
    coverage: `Edits every setting of a ${name} patch file (.qpat): both layers, oscillators, filters, modulation, effects, arpeggiator, sequencers, pads, wavetables and sample maps. Over MIDI: the 40 controls of its MIDI-CI session, and what a mapping file gives a controller. Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x3e] }, identity: false, deviceId: false,
    deviceIds: DEVICE_IDS,
    link, simulate: () => simulate(model),
    unitSetup: [
      { name: 'CI Support', value: 'on', where: 'GLOBAL > MIDI', need: 'reading the patch in use and changing its main settings.' },
      { name: 'Send CC', value: 'on', where: 'GLOBAL > MIDI', need: 'recording the unit\'s knobs elsewhere: they send the controllers of its mapping.' },
    ],
    describe: (b) => (ownSysex(b) ? `${name} update message` : null),
    recognise: () => false, isOwn: () => false, // (its SysEx holds no sounds; 3E alone is any Waldorf unit's)
    neverSend: (b) => (ownSysex(b) ? 'its own SysEx is for updates of its software' : null),
    skipOnSend: (b) => (ownSysex(b) ? 'update message' : null),
    files, readFile, wavetables,
    objects: [patch],
    pages: [{ key: 'maps', label: 'Sample maps', icon: '∿', view: samplesPage }, { key: 'live', label: 'Live', icon: '⇄', view: livePage(live, model) }],
    _: { live, model },
  };
}
