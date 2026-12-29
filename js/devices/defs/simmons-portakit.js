// Simmons Portakit (percussion pads with a MIDI sequencer, program 1.6): kits, songs, sequences and trigger inputs. From its own program, run in an
// emulator (tools/simmons/portakit_board.mjs); docs/devices/simmons-portakit.md.
//
// It answers requests on every page, but takes data only while it shows SysEx (SPECIAL menu). A kit or song that comes in replaces a stored one: there
// is no other way in. The unit makes no sound: its pads play other units.
import * as F from './simmons-portakit-format.js';
import * as P from './simmons-portakit-params.js';
import * as Q from './simmons-portakit-sequences.js';
import { kitToCommon, kitFromCommon } from './simmons-portakit-translate.js';
import { simulate } from './simmons-portakit-sim.js';
import { pickFiles } from '../../core/ui/dom.js';
import { splitSysex } from '../../core/midi/describe.js';

const { T } = F, NAME = 'Portakit', upTo = (n) => Array.from({ length: n }, (_x, i) => i), tabs = (...l) => l.map(([key, label]) => ({ key, label }));
const PAGE = 'The unit must show its SysEx page (SPECIAL, then the down key until it shows SysEx).';

// ------------------------------------------------------------------ kits, songs, trigger inputs
const KIND = {
  kit: { type: T.kit, count: F.KITS, size: F.KIT, map: 'kits', one: 'Kit', many: 'Kits', tidy: F.tidyKit, message: F.kitMessage },
  song: { type: T.song, count: F.SONGS, size: F.SONG, map: 'songs', one: 'Song', many: 'Songs', tidy: F.tidySong, message: F.songMessage },
};
const lastOf = new WeakMap(); // ctx.data -> { kit, song }: the place shown last
const places = (ctx) => { const k = ctx?.data ?? KIND; if (!lastOf.has(k)) lastOf.set(k, { kit: 0, song: 0 }); return lastOf.get(k); };
async function read(api, key, n) {
  const k = KIND[key], r = await api.g.client.request(Uint8Array.from(F.ask(k.type, n)), { match: (_m, raw) => { const x = F.parse(raw); return x?.type === k.type && x.n === n; }, timeout: 2000 });
  return F.collect([r.raw ?? r])[k.map].get(n);
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i] || (i === a.length - 1 && (v === F.UNKNOWN || b[i] === F.UNKNOWN)));
function object(key, o) {
  const k = KIND[key], label = (i) => P.kitLabel(i);
  return {
    key, label: k.one, size: k.size, cols: 3, notLive: true, generator: false, name: F.nameOf, setName: F.setName,
    nameField: { length: 8, label: `${k.one} name`, get: F.nameOf, set: F.setName, help: 'Up to 8 letters, digits and signs.' },
    sendParam: () => null, fetch: (api) => read(api, key, places(api.ctx)[key]),
    slots: {
      label: k.many, banks: [[0, k.many]], count: k.count, slotLabel: (_b, i) => label(i), name: F.nameOf, writable: () => true,
      fetch: async (api, _b, i) => { const d = await read(api, key, i); places(api.ctx)[key] = i; return d; },
      store: (_b, i, _ctx, d) => k.message(i, d), storeQuestion: (_b, i) => `Replace ${key} ${label(i)} on the unit? ${PAGE}`,
      stored: async (api, _b, i, d) => same(await read(api, key, i), k.tidy(d)),
      note: () => 'After a store, choose the kit again on the unit to play it.', ...o.slots,
    },
    toSyx: (d) => k.message(0, d), fromSyx: (msgs) => [...F.collect(msgs)[k.map].values()][0] ?? null, ...o.more,
  };
}
const kit = object('kit', {
  slots: { recall: (_b, i, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), i], note: () => 'Play selects a kit with a program change: leave the SysEx page for it. After a store, select the kit again to play it.' },
  more: {
    page: 'Kit', icon: '◍', init: F.initKit, params: P.KIT_PARAMS, sectionLabel: 'Page',
    sections: tabs(['notes', 'Pads'], ['touch', 'Touch'], ['time', 'Timing'], ['kit', 'Effect and tempo'], ['hidden', P.HIDDEN]),
    note: 'What each pad sends over MIDI. The unit makes no sound of its own.', category: () => 'drums', patchKinds: ['rhythm'], toCommon: kitToCommon, fromCommon: kitFromCommon,
  },
});
const rows = (o, key, match, title, head, note) => { o.sections.find((s) => s.key === key).rows = { match: { test: (g) => match.includes(g) }, title, head, ...(note ? { note } : {}) }; };
rows(kit, 'notes', P.PAD_NAMES, 'What the pads play', 'Pad'); rows(kit, 'touch', P.PAD_NAMES, 'How the pads react', 'Pad'); rows(kit, 'time', P.PAD_NAMES, 'Lengths and repeats', 'Pad');
rows(kit, 'hidden', P.PAD_NAMES, P.HIDDEN, 'Pad', 'One more value for each pad. The unit keeps and copies it, but its program uses it nowhere.');

const song = object('song', {
  slots: { note: () => 'Songs are selected on the unit.' },
  more: { page: 'Song', icon: '☰', init: F.initSong, params: P.SONG_PARAMS, sections: tabs(['song', 'Song']), mainlib: false, note: 'A list of up to 20 events. Each can change the kit and send Start, Stop, Continue or a song number.' },
});
rows(song, 'song', upTo(F.EVENTS).map((e) => `Event ${e + 1}`), 'Events', 'Event');

const settings = {
  key: 'system', page: 'Trigger inputs', icon: '⇥', label: 'Trigger inputs', size: F.SETTINGS, init: F.initSettings, params: P.SETTING_PARAMS, cols: 3, notLive: true, generator: false, mainlib: false,
  sections: tabs(['triggers', 'Inputs'], ['learned', 'Learned values']), note: 'Six pads can use an external trigger. The other settings of the unit are not reachable over MIDI.',
  fetch: async (api) => { const r = await api.g.client.request(Uint8Array.from(F.ask(T.settings)), { match: (_m, raw) => F.parse(raw)?.type === T.settings, timeout: 2000 }); return F.collect([r.raw ?? r]).settings; },
  sendParam: () => null, sendAll: { label: 'Store', title: 'Replace the trigger settings of the unit', memory: true, build: (d) => [F.settingsMessage(d)], question: () => `Replace the trigger settings of the unit? ${PAGE}` },
  toSyx: (d) => F.settingsMessage(d), fromSyx: (msgs) => F.collect(msgs).settings,
};
rows(settings, 'triggers', P.TRIGGER_NAMES, 'External triggers', 'Pad');
rows(settings, 'learned', P.TRIGGER_NAMES, 'Found by LEARN', 'Pad', 'The unit sets these itself while it learns a trigger (LEARN on its EXT page) and does not show them. They are used only with a gain of 1 to 8.');

/** The sequences of a .syx file, each for its own place. */
async function openDump(api) {
  const [f] = await pickFiles('.syx'); if (!f) return;
  const found = F.collect(splitSysex(await f.arrayBuffer())).seqs; if (!found.size) throw new Error('No Portakit sequences in this file.');
  for (const [i, d] of found) Q.groove.patterns.put(api.g, i, d);
  api.toast?.(`${found.size} sequence${found.size > 1 ? 's' : ''} opened. They wait on the Sequence page.`, 'good');
}
const sequence = { ...Q.sequence, actions: [...Q.sequence.actions, { label: 'Open dump', title: 'The sequences of a .syx file, each in its own place. They wait on the Sequence page', run: openDump }] };

// ------------------------------------------------------------------ dumps, files, monitor text
const step = (group, label, bytes, type, n, more) => ({ group, entry: group, label, bytes, retry: 1, timeout: 2500, seconds: 0.15, expect: 1, accept: (raw) => { const x = F.parse(raw); return x?.type === type && x.n === n; }, ...more });
const fullDump = [
  ...['kit', 'song'].flatMap((key) => upTo(KIND[key].count).map((i) => step(KIND[key].many, `${KIND[key].one} ${P.kitLabel(i)}`, F.ask(KIND[key].type, i), KIND[key].type, i))),
  ...upTo(F.SEQS).map((i) => step('Sequences', `Sequence ${P.kitLabel(i)}`, F.ask(T.data, i), T.data, i, { seconds: 0.5, quiet: 2500, accept: (raw) => { const x = F.parse(raw); return !!x && x.n === i && (x.type === T.head || x.type === T.data); }, expect: (got) => F.collect(Array.from(got ?? [], (m) => m.raw ?? m)).seqs.has(i) })),
  step('Trigger inputs', 'Trigger inputs', F.ask(T.settings), T.settings, 0),
];
function libraryItems(msgs) {
  const c = F.collect(msgs), of = (type, n) => msgs.filter((m) => { const x = F.parse(m); return x && x.n === n && (Array.isArray(type) ? type.includes(x.type) : x.type === type); });
  return [
    ...['kit', 'song'].flatMap((key) => [...c[KIND[key].map]].map(([i, data]) => ({ key: `${key}${i}`, object: key, label: `${KIND[key].one} ${P.kitLabel(i)}`, name: F.nameOf(data), data, bank: 0, slot: i, msgs: of(KIND[key].type, i) }))),
    ...[...c.seqs].map(([i, data]) => ({ key: `seq${i}`, object: 'sequence', label: `Sequence ${P.kitLabel(i)}`, name: F.nameOf(data), data, bank: 0, slot: i, msgs: of([T.head, T.data], i) })),
    ...(c.settings ? [{ key: 'system', object: 'system', label: 'Trigger inputs', name: '', data: c.settings, msgs: of(T.settings, 0) }] : []),
  ];
}
const WORDS = { [T.all]: 'everything', [T.kit]: 'kit', [T.song]: 'song', [T.settings]: 'trigger inputs', [T.data]: 'notes of sequence', [T.head]: 'sequence' };
function describe(raw) {
  if (!F.isOwn(raw)) return null; const what = `${WORDS[raw[5]] ?? 'unknown data'}${[T.all, T.settings].includes(raw[5]) ? '' : ` ${P.kitLabel(raw[6])}`}`;
  if (F.isRequest(raw)) return `${NAME}: request for ${what}`; const x = F.parse(raw); if (!x) return `${NAME}: damaged message`;
  return `${NAME}: ${what}${x.type !== T.data && x.type !== T.settings ? ` ${F.nameOf(x.data)}` : ''}`.trimEnd();
}
const sendQuestion = (msgs) => {
  const c = F.collect(msgs), n = [[c.kits.size, 'kit'], [c.songs.size, 'song']].filter(([k]) => k).map(([k, w]) => `${k} ${w}${k > 1 ? 's' : ''}`); if (c.settings) n.push('the trigger settings');
  return n.length ? { title: `Store on the ${NAME}`, text: `Replaces ${n.join(' and ')} on the unit. ${PAGE}`, ok: 'Store' } : null;
};

const def = {
  coverage: 'Edits kits, songs, sequences (also as MIDI files) and trigger inputs, reads them from the unit and stores them there. The other settings of the unit are not on MIDI. Checked with its own program 1.6 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x38] }, deviceId: false, keyboard: false, controllers: false, identity: { family: [0, 1], member: [0, 1] }, minGap: 5,
  gapAfter: (b) => (F.isOwn(b) && !F.isRequest(b) ? 20 : 0),
  unitSetup: [
    { name: 'SysEx page', value: 'Shown', where: 'SPECIAL, then the down key until the display shows SysEx', need: 'each store.', required: true, more: 'Reading works on every page. While this page is shown the unit does not follow program changes.' },
    { name: 'RX CHANNEL', value: 'The MIDI channel selected here, or Omni', where: 'SPECIAL, then the down key', need: 'kit selection.' },
  ],
  // it checks neither the place nor the size of what it gets; a sequence replaced on its own damages the others
  skipOnSend: (raw) => { if (!F.isOwn(raw) || F.isRequest(raw)) return null; const x = F.parse(raw); return !x ? 'not a whole message of this unit' : x.type === T.head || x.type === T.data ? 'sequences are stored from the Sequence page (Open dump on Sequence settings)' : null; },
  describe, isOwn: F.isOwn, isRequest: F.isRequest, recognise: (raw) => !!F.parse(raw), libraryItems, sendItems: true, sendQuestion, simulate, fullDump, format: F,
  requests: [{ label: 'Trigger inputs', bytes: F.ask(T.settings) }, { label: 'Kit 01', bytes: F.ask(T.kit, 0) }, { label: 'Song 01', bytes: F.ask(T.song, 0) }],
  groove: Q.groove, objects: [kit, song, sequence, settings],
  midiNotes: ['Program change 1 to 50 selects a kit, but not while the SysEx page is shown.', 'The unit answers requests on every MIDI channel.', 'Notes that come in are passed on with Merge on. They play nothing in the unit.'],
};
export default def;
export const _test = { read, openDump, same };
