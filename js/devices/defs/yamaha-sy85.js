// Yamaha SY85 (OS 1.10S): voices, drum sets, performances of four voices, the songs' multis, system settings and sequencer setup, live over MIDI.
// Made from its main EPROM and the TG500; the program inside its CPU is missing (docs/devices/yamaha-sy85.md).
import * as F from './yamaha-sy85-format.js';
import * as TR from './yamaha-sy85-translate.js';
import { sy85Simulator } from './yamaha-sy85-sim.js';
import { loadObject } from '../generic/objects.js';

const TIMEOUT = 3000;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const LABEL = { voice: 'Voice', drum: 'Drum set', performance: 'Performance', multi: 'Multi', system: 'System', sequencer: 'Sequencer' };
const MULTI_BANKS = [['Internal', null, 0, 0]], banksOf = (kind) => (kind === 'performance' ? F.PERFORMANCE_BANKS : kind === 'multi' ? MULTI_BANKS : F.BANKS);
const alone = (kind) => kind === 'system' || kind === 'sequencer';

// ------------------------------------------------------------------ what plays on the unit
// A setting reaches only what plays: the editor remembers what that is, and brings a page's whole contents when another plays.
// No message brings the unit into its Song mode, where a multi plays: that is done at the unit.
const PLAYS = new WeakMap(); // objectData (ctx.data) -> what plays
const playsNow = (ctx) => (ctx?.data ? PLAYS.get(ctx.data) : undefined), nowPlays = (ctx, kind) => { if (ctx?.data) PLAYS.set(ctx.data, kind); };
/** A sound by bank and number: bank select and program change, understood as "direct". */
function choose(kind, bank, no, ctx) {
  const rx = ctx.data?.system?.[F.RX_AT], ch = rx === undefined || rx > 15 ? ctx.channel ?? 0 : rx;
  nowPlays(ctx, kind);
  return [F.change(ctx, 4, 0, F.PROGRAM_AT, 2), [0xb0 | ch, 0, 0], [0xb0 | ch, 32, banksOf(kind)[bank][1]], [0xc0 | ch, kind === 'drum' ? F.DRUM_NO : no]];
}
const whole = (kind) => (d, ctx) => {
  const first = playsNow(ctx) === kind ? [] : kind === 'multi' ? (nowPlays(ctx, kind), []) : choose(kind, 0, 0, ctx);
  return [F.protectOff(ctx), ...first, F.dumpMsg(ctx, kind, F.EDIT, 0, d), ...F.afterDump(ctx, kind, d)];
};
const live = (kind) => (p, _v, d, ctx) => (playsNow(ctx) === kind ? F.sendParam(kind, p, d, ctx) : whole(kind)(d, ctx));

// ------------------------------------------------------------------ reading
const answers = (x, kind, from, no) => !!x && x.kind === kind && (alone(kind) || (x.from === from && (kind === 'drum' || from === F.EDIT || x.no === no)));
async function read(api, kind, from = 0, no = 0) {
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, kind, from, no)), { match: (_m, raw) => answers(F.parseDump(raw), kind, from, no), timeout: TIMEOUT });
  return F.parseDump(r.raw ?? r).data;
}
/** The unit's edit buffer; one that was never filled is all zeros: then the first sound from the memory. */
async function readPlaying(api, kind) {
  const d = await read(api, kind, F.EDIT);
  return d.some((b) => b && b !== 128) ? d : read(api, kind, 0);
}
const OPEN = new WeakMap(); // objectData -> { g, timer }
const opened = (api) => { if (api.g.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timer: 0 }); };
function readAgain(ctx, obj) {
  const o = OPEN.get(ctx?.data);
  if (!o) return;
  clearTimeout(o.timer);
  o.timer = setTimeout(() => {
    o.g.setBusy?.(1, `Reading the ${obj.label.toLowerCase()}`);
    loadObject(o.g, obj).catch((err) => o.g.error?.(err, `Read the ${obj.label.toLowerCase()}`)).finally(() => o.g.setBusy?.(0));
  }, 1200);
}
/** What the SY85 sends when a setting is moved on its panel, or a dump of what plays. */
const receive = (kind) => (raw, d, ctx) => {
  const x = F.parseDump(raw);
  if (x) return x.kind === kind && (alone(kind) || x.from === F.EDIT) ? Uint8Array.from(x.data) : null;
  const m = F.parseChange(raw);
  if (!m) return null;
  const out = Uint8Array.from(d);
  if (m.tune !== undefined) { if (kind !== 'system') return null; out[1] = m.tune; return out; }
  const to = F.placeOf(m);
  if (!to || to.kind !== kind) return null;
  if (!alone(kind)) nowPlays(ctx, kind); // it sends only what its own mode edits
  if (to.at === undefined) F.writeSetting(out, to.fx, to.setting, m.value); else out[to.at] = m.value & 255;
  return out;
};
const fileOf = (kind) => ({
  toSyx: (d, ctx) => F.dumpMsg(ctx, kind, alone(kind) ? 0 : F.EDIT, 0, d),
  fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === kind); return x ? Uint8Array.from(x.data) : null; },
});
const CHARS = Array.from({ length: 94 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => c !== '\\').join('');
const nameField = (kind) => ({
  length: F.NAME_LEN, label: `${LABEL[kind]} name`, chars: CHARS, get: F.nameOf, set: F.setName, help: '8 characters: letters, digits, signs and spaces.',
  send: (d, ctx, before) => (playsNow(ctx) === kind ? F.nameChanges(ctx, kind, d, before) : whole(kind)(d, ctx)),
});
const slotText = (kind, i) => (kind === 'drum' ? 'Drum' : kind === 'multi' ? `Song ${i}` : F.bankText(i));
const slots = (kind, count, page) => {
  const banks = banksOf(kind);
  return {
    label: LABEL[kind], banks: banks.map((b, i) => [i, b[0]]), count, slotLabel: (_b, i) => slotText(kind, i), name: F.nameOf, writable: () => true,
    fetch: (api, bank, i) => read(api, kind, banks[bank][3], i), ...(kind === 'multi' ? {} : { recall: (bank, i, ctx) => { readAgain(ctx, page()); return choose(kind, bank, i, ctx); } }),
    store: (bank, i, ctx, d) => [F.protectOff(ctx), F.dumpMsg(ctx, kind, banks[bank][3], i, d)],
    stored: async (api, bank, i, d) => same(await read(api, kind, banks[bank][3], i), F.asDumped(kind, d)),
    note: () => `Edit reads a memory into this page.${kind === 'multi' ? ' To hear a multi, select its song on the unit.' : ' Play selects it on the unit and reads it from there.'} Store switches the unit's Bulk Protect off.`,
  };
};

// ------------------------------------------------------------------ pictures of the envelopes
const envelope = (rates, levels, more) => (ps) => { const k = (n) => ps.find((p) => p.label === n)?.key; return [...rates, ...levels].every(k) ? { rates: rates.map(k), levels: levels.map(k), ...more(k) } : false; };
const filterEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Rate 4', 'Release Rate 1', 'Release Rate 2'], ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Release Level 1', 'Release Level 2'], (k) => ({ start: k('Level 0'), sustain: 3, bipolar: true }));
const pitchEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Release Rate'], ['Level 1', 'Level 2', 'Level 3', 'Release Level'], (k) => ({ start: k('Level 0'), sustain: 2, bipolar: true }));
const ampEg = (ps, d) => ({ rates: ['ar1', 'ar2', 'ar3', 'ar4', 'arr'], levels: [1, 'al2', 'al3', 0, 0], start: d[0x72] & 64 ? 1 : 0, sustain: 3 });
const FX_INFO = { 'Effect 1': { note: 'A new type starts with its own settings.' }, 'Effect mix': { note: 'serial: effect 1 goes through effect 2. parallel: side by side.' }, 'Effect control': { note: 'Two controllers move effect settings while you play.' } };
const sendAll = (kind) => ({ label: 'Send to SY85', title: 'Send this page to what plays now on the SY85; no memory is changed', build: whole(kind) });

const VOICE = {
  key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.SIZE.voice, autoLoad: true, cols: 3,
  init: F.INIT.voice, fetch: (api) => { opened(api); return readPlaying(api, 'voice'); }, params: F.VOICE_PARAMS, sendParam: live('voice'), sections: F.VOICE_SECTIONS, sectionLabel: 'Page',
  layout: [...['Voice', 'Wave', 'LFO', 'Amplitude EG', 'Level scaling', 'Pitch EG', 'Filter', 'Filter EG', 'Filter scaling', 'Controllers', 'Free controllers'].map((group) => ({ group })), ...F.EFFECT_LAYOUT],
  groupInfo: {
    ...FX_INFO, 'Amplitude EG': { envelope: ampEg }, 'Pitch EG': { envelope: pitchEg }, 'Filter EG': { envelope: filterEg }, 'Level scaling': { note: 'Volume over the keyboard: an offset at each of four notes, a line between them.' }, 'Filter scaling': { note: 'Cutoff over the keyboard.' },
    'Free controllers': { note: 'The sliders CS3 and CS4 (over MIDI CC 18 and 19) move any one setting of the voice, between a minimum and a maximum.' },
  },
  name: F.nameOf, setName: F.setName, nameField: nameField('voice'), note: 'Live over MIDI: a change here brings the unit into its Voice mode. Store keeps the voice.', sendAll: sendAll('voice'), ...fileOf('voice'), receive: receive('voice'),
  slots: slots('voice', 63, () => VOICE), toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
};
const DRUM = {
  key: 'drum', page: 'Drum set', icon: '◎', label: 'Drum set', size: F.SIZE.drum, init: F.INIT.drum, fetch: (api) => { opened(api); return readPlaying(api, 'drum'); },
  params: F.DRUM_PARAMS, sendParam: live('drum'), sections: F.DRUM_SECTIONS, sectionLabel: 'Page', groupInfo: FX_INFO, kit: F.DRUM_KIT,
  name: F.nameOf, setName: F.setName, nameField: nameField('drum'), note: 'Live over MIDI. Each voice bank has one drum set, its voice H8.', sendAll: sendAll('drum'), ...fileOf('drum'), receive: receive('drum'),
  slots: slots('drum', 1, () => DRUM), toCommon: TR.drumToCommon, fromCommon: TR.drumFromCommon,
};
const PERFORMANCE = {
  key: 'performance', page: 'Performance', icon: '≣', label: 'Performance', size: F.SIZE.performance, init: F.INIT.performance, fetch: (api) => { opened(api); return readPlaying(api, 'performance'); },
  params: F.PERFORMANCE_PARAMS, sendParam: live('performance'), sections: F.PERFORMANCE_SECTIONS, sectionLabel: 'Page', namesFrom: ['voice'],
  layout: [...['Performance', 'Voice', 'Limits', 'Changes to the voice', 'Controllers', 'Effect sends'].map((group) => ({ group })), ...F.EFFECT_LAYOUT], groupInfo: { ...FX_INFO, 'Changes to the voice': { envelope: () => false, note: 'Added to the voice\'s own settings; the voice stays as it is.' } },
  name: F.nameOf, setName: F.setName, nameField: nameField('performance'), note: 'Live over MIDI: up to four voices on one channel. Store keeps the performance.', sendAll: sendAll('performance'), ...fileOf('performance'), receive: receive('performance'),
  slots: slots('performance', 64, () => PERFORMANCE), toCommon: TR.performanceToCommon, fromCommon: TR.performanceFromCommon,
};
const columns = [['Plays', 'on'], ['Bank'], ['Sound', 'patch'], ['Volume'], ['Pan'], ['Note Shift'], ['Tune'], ['Sends From'], ['Effect Send']].map(([label, role]) => ({ label, params: [label], ...(role ? { role } : {}) }));
const MULTI_OBJ = {
  key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: F.SIZE.multi, init: F.multiInit, fetch: (api) => { opened(api); return readPlaying(api, 'multi'); },
  params: F.MULTI_PARAMS, sendParam: live('multi'), sections: F.MULTI_SECTIONS, sectionLabel: 'Page', namesFrom: ['voice', 'drum', 'performance'],
  layout: [...F.EFFECT_LAYOUT, ...Array.from({ length: 16 }, (_, n) => ({ group: `Channel ${n + 1}` }))], groupInfo: FX_INFO, name: F.nameOf, setName: F.setName, nameField: nameField('multi'),
  note: 'The sounds of a song. Select Song mode on the SY85 first: only there does it take these changes, and MIDI cannot switch it.', receive: receive('multi'), ...fileOf('multi'),
  sendAll: { ...sendAll('multi'), title: 'Send this page to the song that plays now on the SY85' },
  multi: { label: 'Channels', count: 16, section: (i) => `p${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns, note: 'Part 1 plays MIDI channel 1, part 2 channel 2, and so on. The SY85 must be in Song mode.' },
  slots: slots('multi', F.MULTIS, () => MULTI_OBJ), toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
};
const SYSTEM = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SIZE.system, autoLoad: true, mainlib: false, init: F.systemInit, fetch: (api) => read(api, 'system'),
  params: F.SYSTEM_PARAMS, sendParam: (p, _v, d, ctx) => F.sendParam('system', p, d, ctx), sections: F.SYSTEM_SECTIONS, sectionLabel: 'Page',
  layout: [{ group: 'Unit' }, { group: 'MIDI' }, ...Array.from({ length: 8 }, (_, i) => ({ group: `Sounds ${'ABCDEFGH'[i]}1 - ${'ABCDEFGH'[i]}8` }))], groupInfo: { 'Sounds A1 - A8': { note: 'What the SY85 sends when a sound is selected on it, with Program Change on table.' } }, note: 'Live over MIDI.', ...fileOf('system'), receive: receive('system'),
  sendAll: { label: 'Send to SY85', title: 'Send all system settings; the device number stays as it is', build: (d, ctx) => [F.protectOff(ctx), F.dumpMsg(ctx, 'system', 0, 0, F.systemToSend(d, ctx))] },
};
const SEQUENCER = {
  key: 'sequencer', page: 'Sequencer', icon: '▶', label: 'Sequencer', size: F.SIZE.sequencer, mainlib: false, init: F.sequencerInit, fetch: (api) => read(api, 'sequencer'),
  params: F.SEQUENCER_PARAMS, sendParam: (p, _v, d, ctx) => F.sendParam('sequencer', p, d, ctx), sections: [{ key: 'setup', label: 'Setup' }], layout: [{ group: 'Playing' }, { group: 'Recording' }],
  note: 'Settings of the sequencer. Songs and patterns stay in the SY85: this editor neither reads nor changes them.', ...fileOf('sequencer'), receive: receive('sequencer'),
};

// ------------------------------------------------------------------ dumps and files
const step = (label, group, kind, from, no, seconds) => ({ label, group, entry: group, seconds, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.askDump(ctx, kind, from, no), accept: (raw) => answers(F.parseDump(raw), kind, from, no) });
const MESSAGE = { wave: 'User wave', sample: 'Sample header', song: 'Song', rhythm: 'Rhythm pattern' };
function libraryItems(msgs) {
  return msgs.map((m, i) => {
    const x = F.parseDump(m), object = x?.kind;
    if (alone(object)) return { key: object, label: LABEL[object], name: '', object, msgs: [m] };
    if (LABEL[object]) {
      const bank = x.from === F.EDIT ? -1 : banksOf(object).findIndex((b) => b[3] === x.from), slot = object === 'drum' ? 0 : x.no;
      return { key: `${object}-${bank < 0 ? `edit${i}` : `${bank}-${slot}`}`, label: bank < 0 ? `Current ${LABEL[object].toLowerCase()}` : object === 'drum' ? `Drum set of ${F.BANKS[bank][0]}` : object === 'multi' ? `Multi of song ${slot}` : `${LABEL[object]} ${banksOf(object)[bank][0]} ${F.bankText(slot)}`, name: F.nameOf(x.data), object, msgs: [m], ...(bank < 0 ? {} : { bank, slot }) };
    }
    return { key: `other-${i}`, label: MESSAGE[object] ?? 'Other message', name: '', object: null, msgs: [m] };
  });
}
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && (!!F.parseDump(raw) || F.parseChange(raw)?.group !== undefined);
// Drum sets, performances and multis may also be a TG500's. Only the SY85 has the voice banks 3 and 4, a second performance bank, and its own voice
// dump, system and songs; only the TG500's performances play voices of banks 5 and up.
const OWN_KINDS = new Set(['voice', 'system', 'sequencer', 'song', 'rhythm']);
function prefer(msgs) {
  const all = msgs.map(F.parseDump).filter(Boolean);
  if (all.some((x) => OWN_KINDS.has(x.kind) || x.from === 6 || x.from === 9 || (x.kind === 'performance' && x.from === 3))) return 2;
  return all.some((x) => x.kind === 'performance' && [0, 1, 2, 3].some((n) => (x.data[F.layerAt(n) + 1] & 128) && (x.data[F.layerAt(n)] & 15) > 3)) ? 0 : 1;
}
const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));

export default {
  coverage: 'Edits the SY85 live: voices, drum sets, performances of four voices, the multis of its songs, both effects (all 90 types), system settings, sequencer setup; all internal memories. Not covered: songs, patterns, samples. Built from its main EPROM and the TG500: the ROM inside its CPU is missing. Not checked on hardware.',
  sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: false, minGap: 6, gapAfter: F.gapAfter,
  unitSetup: [
    { name: 'Device Number', value: 'this editor\'s device number, or all', where: 'UTILITY, SYNTH MIDI 1, DevNo', need: 'everything this editor does.', required: true, more: 'off: the SY85 neither answers nor takes a change.' },
    { name: 'Song mode', value: 'selected on the unit', where: 'the SONG mode button', need: 'live changes on the Multi page.', when: 'editing a multi' },
  ],
  recognise: isOwn, isOwn, prefer,
  isRequest: (raw) => raw?.length === 31 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a && /^LM {2}0065(VC|DR|PF|MU|SY|SS)$/.test(String.fromCharCode(...raw.slice(4, 14))),
  simulate: () => sy85Simulator(),
  requests: [
    { label: 'System', bytes: (ctx) => F.askDump(ctx, 'system') }, { label: 'Voice A1 of Internal 1', bytes: (ctx) => F.askDump(ctx, 'voice') }, { label: 'Drum set of Internal 1', bytes: (ctx) => F.askDump(ctx, 'drum') },
    { label: 'Performance A1 of Internal 1', bytes: (ctx) => F.askDump(ctx, 'performance') }, { label: 'Multi of song 0', bytes: (ctx) => F.askDump(ctx, 'multi') }, { label: 'Current voice', bytes: (ctx) => F.askDump(ctx, 'voice', F.EDIT) }, { label: 'Sequencer setup', bytes: (ctx) => F.askDump(ctx, 'sequencer') },
  ],
  fullDump: [
    step('System', 'System', 'system', 0, 0, 0.3), step('Sequencer setup', 'Sequencer setup', 'sequencer', 0, 0, 0.3),
    ...F.BANKS.flatMap(([name, , , type]) => each(63, (i) => step(`Voice ${name} ${F.bankText(i)}`, `Voices ${name}`, 'voice', type, i, 0.25))), ...F.BANKS.map(([name, , , type]) => step(`Drum set of ${name}`, 'Drum sets', 'drum', type, 0, 0.5)),
    ...F.PERFORMANCE_BANKS.flatMap(([name, , , type]) => each(64, (i) => step(`Performance ${name} ${F.bankText(i)}`, `Performances ${name}`, 'performance', type, i, 0.25))), ...each(F.MULTIS, (i) => step(`Multi of song ${i}`, 'Multis', 'multi', 0, i, 0.25)),
  ],
  libraryItems, objects: [VOICE, DRUM, PERFORMANCE, MULTI_OBJ, SYSTEM, SEQUENCER],
};
