// Nonlinear Labs C15 (system 26.34): two sine oscillators that modulate, shape and feed each other, comb and state variable filter, five effects; Single, Split
// and Layer sounds. It is edited over its own Wi-Fi network (web socket, port 8080), not over MIDI. The link: nonlinear-c15-link.js; files and sound:
// -sound.js; pages: -pages.js. Checked with its own program in our emulator. docs/devices/nonlinear-labs-c15.md.
import { downloadBlob, safeFileName } from '../../core/ui/dom.js';
import * as S from './nonlinear-c15-sound.js';
import * as P from './nonlinear-c15-params.js';
import * as N from './nonlinear-c15-settings.js';
import { Unit, unitFor } from './nonlinear-c15-unit.js';
import { C15Sim } from './nonlinear-c15-sim.js';
import { linkOf } from './nonlinear-c15-link.js';
import { connectionPage, banksPage, macrosPage, routesPage } from './nonlinear-c15-pages.js';
import { FILES, readFile, completeDump } from './nonlinear-c15-files.js';
import { toCommon, fromCommon } from './nonlinear-c15-translate.js';

const state = {}, open = (g) => { if (g.demo && !g.c15Sim) { g.c15Sim = new C15Sim(); linkOf(g, g.c15Sim.options); Unit.of(g).connect().catch(() => {}); } state.unit = Unit.of(g); return state.unit; }, live = () => !!state.unit?.live;
const liveLink = (key) => (g) => { const u = Unit.of(g); return u.live && (key === 'settings' || u.follow) ? { step: (_from, to) => { if (key === 'sound') u.fromPage(to); else u.saveSettings(to); return 'params'; } } : null; };
const view = (fn) => (root, g) => { open(g); return fn(root, g); };
const convert = (type) => ({ label: S.TYPES[type], title: ['One part with all voices', 'Two parts, side by side on the keys', 'Two parts on the same keys'][type], run: async (api) => {
  const u = open(api.g), was = S.typeOf(api.data); if (was === type) { api.toast(`This is a ${S.TYPES[type]} sound already.`, 'info', 2000); return; } let keep = 'I';
  if (!type) { const f = await api.form('Convert to Single', [{ key: 'part', label: 'Keep', type: 'select', value: 'I', options: [{ value: 'I', label: 'Part I' }, { value: 'II', label: 'Part II' }] }], 'Convert', 'The other part is lost in this sound.'); if (!f) return; keep = f.part; }
  await u.convert(type, keep);
} });
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', init: () => S.init(), params: P.PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, cols: 4,
  groupInfo: { 'Macro Control': { note: 'Names, targets and amounts: Macros page.' }, Split: { note: 'The highest key of part I, the lowest key of part II.' }, ...Object.fromEntries(['Envelope A', 'Envelope B', 'Envelope C'].map((k) => [k, { envelope: false }])) },
  name: S.nameOf, nameField: { length: 60, get: S.nameOf, set: (d, t) => S.withName(d, S.clean(t)), help: 'Up to 60 characters', send: () => null },
  get notLive() { return !live(); }, liveLink: liveLink('sound'), fetchOnOpen: false, autoLoad: false, decode: (d) => d,
  fetch: async ({ g }) => open(g).readSound(), sendParam: (_p, _v, d, ctx) => { unitFor(ctx)?.fromPage(d); return null; },
  sendAll: { label: 'Send', title: 'Into the C15, to play. Its memory stays as it is', memory: false, needs: 'link', build: (d, ctx) => { const u = unitFor(ctx); setTimeout(() => { u?.send(d).catch((e) => u.report(e, 'Send')); }, 0); return []; } },
  note: 'Values are those of the C15\'s own display. A Single sound has two chains of effects too: the second one is under Part II. While the C15 is connected (C15 page), each change goes both ways at once.',
  actions: [convert(0), convert(1), convert(2),
    { label: 'Save as file', title: 'A .xml preset, as the C15 writes it', run: (api) => (api.download ?? downloadBlob)(S.writePreset(api.data, S.wordsOf(api.data).uuid || S.newUuid()), `${safeFileName(S.nameOf(api.data))}.xml`, 'text/xml') }],
  toCommon, fromCommon, generator: { exclude: ['Sound', 'Scale', 'Master', 'Macro Control', 'Pedal 1', 'Pedal 2', 'Pedal 3', 'Pedal 4', 'Bender', 'Aftertouch', 'Poly AT', 'Ribbon 1', 'Ribbon 2', 'Ribbon 3', 'Ribbon 4', 'Split'] },
};
const settings = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: N.SIZE, cols: 3, mainlib: false, needs: 'link', init: N.initSettings, params: N.PARAMS, layout: N.LAYOUT, get notLive() { return !live(); }, liveLink: liveLink('settings'), fetchOnOpen: false, decode: (d) => d,
  fetch: async ({ g }) => { const u = open(g); if (!u.live) throw new Error('Connect the C15 first (C15 page).'); return N.settingsFrom(u.L.settings); }, sendParam: (_p, _v, d, ctx) => { unitFor(ctx)?.saveSettings(d); return null; },
  note: 'The C15 keeps each change at once. Its network, device name and resets are only on the C15 itself.',
};

export default {
  coverage: 'Edits the C15 live over its own Wi-Fi network: every parameter of Single, Split and Layer sounds, macro controls with targets and amounts, names, settings and MIDI routing. Loads, stores, edits and copies presets, moves them inside a bank, makes and edits banks, saves and sends whole banks, complete dump. Opens and writes .xml files and opens .nlbackup. Checked with its own program (26.34) in our emulator, not on hardware. It deletes nothing on the C15.',
  noSysex: true, deviceId: false, identity: false, speedTest: false, ports: { input: /NLL-MIDI-Bridge/i, output: /NLL-MIDI-Bridge/i },
  link: () => ({ key: 'wifi', label: 'Wi-Fi', can: ['cc', 'pc', 'notes', 'bend', 'aftertouch', 'link'], note: 'Editing goes over the Wi-Fi network of the C15 (C15 page). MIDI carries notes and controllers only.' }), linkNeeds: { link: 'the Wi-Fi connection: see the C15 page' },
  unitSetup: [
    { name: 'Wi-Fi', value: 'on', where: 'Setup, System Info shows its name and passphrase', need: 'all but files. Join its Wi-Fi with this computer; its own web page is cut off.', required: true, more: 'Then connect on the C15 page. The C15 talks to one page at a time. MIDI is not needed; to a computer it goes through Nonlinear Labs\' MIDI Bridge or a MIDI interface.' },
  ],
  status: (g) => { open(g); return []; }, recognise: () => false, isOwn: () => false, requests: [], simulate: () => ({ state: {}, handle: () => null }),
  files: FILES, readFile, completeDump, completeDumpTitle: 'Every bank, one entry each, and the settings, over Wi-Fi',
  pages: [{ key: 'link', first: true, label: 'C15', icon: '⇄', view: view(connectionPage) }, { key: 'banks', first: true, label: 'Banks', icon: '▤', view: view(banksPage) }, { key: 'macros', label: 'Macros', icon: '◉', view: view(macrosPage) }, { key: 'routes', label: 'MIDI routing', icon: '⇆', view: view(routesPage) }],
  objects: [sound, settings],
  midiNotes: ['The C15 takes and sends notes, controllers for its pedals and ribbons, pitch bend, aftertouch and Program Change. The numbers are on the Settings page.'], _test: { state },
};
