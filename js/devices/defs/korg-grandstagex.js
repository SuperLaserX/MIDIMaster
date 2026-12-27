// Korg Grandstage X (OS 1.5.0): the Favorite page (a whole panel setup), the Program page (a part's sound of up to
// eight patches on eight engines) and the MIDI page. Sounds travel in the .FAV file the unit saves and loads itself.
// Built from its program; no unit was asked. Device notes: docs/devices/korg-grandstagex.md.

import { soundObject, openFavorite, nameOf } from './korg-grandstagex-perf.js';
import { TRACKS } from './korg-grandstagex-model.js';
import * as F from './korg-grandstagex-files.js';

// ------------------------------------------------------------------ MIDI
const FAMILY = Object.freeze([0x6c, 0x01]);
const MODELS = Object.freeze({ 0x07: 'Grandstage X', 0x0f: 'Grandstage X (speaker model)' });
const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const cc = (key, label, group, offset, num, def, help, more = {}) => ({ key, label, group, offset, min: 0, max: 127, default: def, help, ...more, send: (v, ctx) => [0xb0 | chan(ctx), num, v] });
const OFFON = { options: [[0, 'Off'], [127, 'On']] };
const MIDI_PAGE = {
  key: 'setup', page: 'MIDI', label: 'MIDI', icon: '♪', size: 9, cols: 3,
  init: () => Uint8Array.of(0, 100, 127, 0, 0, 0, 0, 0, 0), sendAll: { memory: false },
  params: [
    cc('volume', 'Volume', 'Playing', 1, 7, 100, 'CC 7.'), cc('expression', 'Expression', 'Playing', 2, 11, 127, 'CC 11.'), cc('mod', 'Mod Wheel', 'Playing', 0, 1, 0, 'CC 1.'),
    cc('damper', 'Damper', 'Pedals and switches', 3, 64, 0, 'CC 64. The unit takes positions between Off and On (half damper).'),
    cc('soft', 'Soft Pedal', 'Pedals and switches', 4, 67, 0, 'CC 67.', OFFON),
    cc('sw1', 'SW1', 'Pedals and switches', 5, 80, 0, 'CC 80.', OFFON), cc('sw2', 'SW2', 'Pedals and switches', 6, 81, 0, 'CC 81.', OFFON),
    { key: 'pc', label: 'Program Change', group: 'Favorites', offset: 7, options: Array.from({ length: 100 }, (_, i) => [i, `Favorite ${F.slotText(i)}`]), send: (v, ctx) => [0xc0 | chan(ctx), v],
      help: 'Program change 0-99. That each number calls the favorite in that place is assumed; not checked on a unit.' },
  ],
  name: () => 'MIDI', generator: false, mainlib: false,
  note: 'Sent live. The unit does not report these values.',
};
const parseIdentity = (raw) => (raw?.length >= 14 && raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === FAMILY[0] && raw[7] === FAMILY[1] ? { model: raw[8], os: `${raw[10]}.${raw[11]}.${raw[12]}` } : null);
const PORT = /grandstage\s*x/i;

// ------------------------------------------------------------------ the objects
const PERF = soundObject('perf');
const PROG = soundObject('prog');
// the MIDI channels page: the five parts
const byKey = new Map(PERF.params.map((p) => [p.key, p]));
const CHANNELS = [[-2, 'Global'], [-1, 'None'], ...Array.from({ length: 16 }, (_, k) => [k, String(k + 1)])];
PERF.params.push(...TRACKS.flatMap((t, i) => {
  const base = { section: `ch${i + 1}`, group: t, hidden: true, generator: false };
  const of = (k) => byKey.get(`t${i + 1}.${k}`);
  const copy = (short, q) => ({ ...q, ...base, key: `ch${i + 1}.${short}`, meta: { alias: [q] } });
  const g = of('common.use_global_midi_channel'); const ch = of('common.midi_input_channel');
  return [
    copy('on', of('common.enable_track')), copy('program', of('program')),
    { ...base, key: `ch${i + 1}.channel`, label: 'MIDI Channel', options: CHANNELS, min: -2, max: 15, meta: { alias: [g, ch] }, get: (d) => (g.get(d) ? -2 : ch.get(d)),
      set: (d, v) => { if (v === -2) return g.get(d) ? d : g.set(d, 1); if (g.get(d)) g.set(d, 0); return ch.get(d) === v ? d : ch.set(d, v); }, help: `The MIDI channel the ${t} part takes notes on. Global: the unit's Global Channel.` },
    copy('bottom', of('common.key_zone.range.min')), copy('top', of('common.key_zone.range.max')), copy('damper', of('common.enable_midi_damper')), copy('other', of('common.enable_midi_other_controllers')),
  ];
}));
PERF.multi = {
  page: 'MIDI channels', label: 'Parts', count: TRACKS.length, section: (i) => `ch${i + 1}`, partLabel: (i) => TRACKS[i],
  columns: [{ label: 'On', params: ['Enable'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Keys', params: ['Bottom Key', 'Top Key'] }, { label: 'Damper', params: ['Damper'] }, { label: 'Other controllers', params: ['Other Controllers'] }],
  note: 'Global: the part takes the Grandstage X\'s Global Channel.',
};

// ------------------------------------------------------------------ files
const bytesOf = (b) => (b instanceof Uint8Array ? b : Uint8Array.from(b));
const favs = (bytes) => { try { return F.favoritesOf(bytesOf(bytes)); } catch { return []; } };
const readFile = (name, bytes) => { const l = favs(bytes); return l.length ? l.map((x) => ({ object: 'perf', data: x.data, label: 'Favorite', name: x.name })) : null; };
const FILES = [{
  kind: 'gsxfav', label: 'Grandstage X favorites', accept: '.fav,.FAV', ext: '.FAV',
  identify: (bytes, fileName = '') => { const n = favs(bytes).length; return n ? { name: String(fileName).replace(/\.fav$/i, '') || 'Favorites', notes: `${n} favorites` } : null; },
  actions: [{ label: 'Open a favorite...', title: 'One of its favorites into the Favorite page', run: (api, e) => openFavorite(api.g, bytesOf(e.bytes), e.name) }],
  patches: (bytes) => favs(bytes).map((x) => ({ object: 'perf', name: x.name, data: x.data, slot: F.slotText(x.slot), tags: [] })),
}];

/** A demo unit: its identity. */
function simulate() {
  return { receive: (raw) => { const b = [...raw]; return b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x42, ...FAMILY, 0x07, 0, 1, 5, 0, 0, 0xf7])] : []; } };
}

export default {
  simulate,
  unitSetup: [
    { name: 'USB drive', value: 'the unit\'s own SAVE Favorites', where: 'SYSTEM page', need: 'a .FAV file to edit.', more: 'The unit writes GSXnnnn.FAV into KORG/GrandstageX. LOAD Favorites there takes the edited file back; it replaces the favorites on the unit, so keep the first file.' },
  ],
  coverage: 'Favorites and their programs, from and to the .FAV file of the unit. Over MIDI: volume, expression, pedals, SW1, SW2, program change. Not on hardware.',
  sysex: { manufacturer: [0x42], deviceIdDefault: 0 },
  identity: Object.freeze({ family: FAMILY }),
  describeIdentity: (raw) => { const i = parseIdentity(raw); return i ? `${MODELS[i.model] || 'Grandstage X'} (OS ${i.os})` : null; },
  ports: Object.freeze({ input: PORT, output: PORT }),
  minGap: 2,
  describe: (raw) => { const i = parseIdentity(raw); return i ? `Identity reply: ${MODELS[i.model] || 'Grandstage X'}, OS ${i.os}` : raw?.[0] === 0xf0 && raw[1] === 0x42 && raw[2] === 0x22 ? 'Korg factory test SysEx (never sent by the editor)' : null; },
  isOwn: (raw) => !!parseIdentity(raw),
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x01,
  deviceIds: ['korg-grandstagex'],
  recognise: () => false, // no SysEx holds its sounds; the Head Library takes them from .FAV files (readFile)
  readFile,
  files: FILES,
  objects: [PERF, PROG, MIDI_PAGE],
};
export const _test = { readFile, parseIdentity, nameOf, FILES };
