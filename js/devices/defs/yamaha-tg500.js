// Yamaha TG500 (OS 1.20): voices, drum sets, performances of four voices, multis and the system settings, live over MIDI (docs/devices/yamaha-tg500.md).
import * as F from './yamaha-tg500-format.js';
import * as D from './yamaha-tg500-data.js';
import * as TR from './yamaha-tg500-translate.js';
import { tg500Simulator } from './yamaha-tg500-sim.js';
import { samplesPage } from './yamaha-tg500-samples.js';
import { loadObject } from '../generic/objects.js';

const TIMEOUT = 2500;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const LABEL = { voice: 'Voice', drum: 'Drum set', performance: 'Performance', multi: 'Multi', system: 'System' };
const banksOf = (kind) => (kind === 'performance' ? F.PERFORMANCE_BANKS : F.BANKS);

// ------------------------------------------------------------------ what plays on the unit
// A setting reaches only what plays: the editor remembers what that is, and brings a page's whole contents when another plays.
// A multi has no edit buffer: its settings and dumps go straight into its memory.
const PLAYS = new WeakMap(), MULTI = new WeakMap(); // objectData (ctx.data) -> what plays; the number of the multi on the page
const playsNow = (ctx) => (ctx?.data ? PLAYS.get(ctx.data) : undefined);
const nowPlays = (ctx, kind) => { if (ctx?.data) PLAYS.set(ctx.data, kind); };
const multiNo = (ctx) => (ctx?.data ? MULTI.get(ctx.data) : 0) ?? 0;
/** A sound by bank and number: bank select and program change, understood as "direct". */
function choose(kind, bank, no, ctx) {
  const rx = ctx.data?.system?.[F.RX_AT], ch = rx === undefined || rx > 15 ? ctx.channel ?? 0 : rx;
  nowPlays(ctx, kind);
  if (kind === 'multi' && ctx.data) MULTI.set(ctx.data, no);
  return [F.change(ctx, 4, 0, F.PROGRAM_AT, 2), [0xb0 | ch, 0, 0], [0xb0 | ch, 32, kind === 'multi' ? F.MULTI_BANK : banksOf(kind)[bank][1]], [0xc0 | ch, kind === 'drum' ? F.DRUM_NO : no]];
}
/** The unit into the mode of a page: the first sound of its kind, which the page's own dump then replaces in the edit buffer. */
const modeOf = (kind, ctx) => choose(kind, 0, kind === 'multi' ? multiNo(ctx) : 0, ctx);
const whole = (kind) => (d, ctx) => [F.protectOff(ctx), ...(playsNow(ctx) === kind ? [] : modeOf(kind, ctx)), F.dumpMsg(ctx, kind, kind === 'multi' ? 0 : F.EDIT, kind === 'multi' ? multiNo(ctx) : 0, d), ...F.afterDump(ctx, kind, d)];
const live = (kind) => (p, _v, d, ctx) => {
  if (playsNow(ctx) === kind) return F.sendParam(kind, p, d, ctx);
  if (kind !== 'multi') return whole(kind)(d, ctx);
  const out = F.sendParam(kind, p, d, ctx);
  return [...modeOf(kind, ctx), ...(Array.isArray(out[0]) ? out : [out])];
};

// ------------------------------------------------------------------ reading
async function read(api, kind, from = 0, no = 0) {
  const match = (_m, raw) => { const x = F.parseDump(raw); return !!x && x.kind === kind && x.from === from && (kind === 'system' || kind === 'drum' || from === F.EDIT || x.no === no); };
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, kind, from, no)), { match, timeout: TIMEOUT });
  return F.parseDump(r.raw ?? r).data;
}
/** The unit's edit buffer; a drum set's is empty until one was chosen: then the first one from the memory. */
async function readPlaying(api, kind) {
  const d = await read(api, kind, F.EDIT);
  return d.some((b) => b) ? d : read(api, kind, F.BANKS[0][3]);
}
async function fetchSlot(api, kind, bank, i) {
  if (kind === 'multi') return read(api, kind, 0, i);
  const type = banksOf(kind)[bank][3];
  if (type !== null) return read(api, kind, type, i);
  api.send(choose(kind, bank, i, api.ctx)); // a preset: the unit gives it only when it plays
  return read(api, kind, F.EDIT);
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
  }, 900);
}
/** What the TG500 sends when a setting is moved on its panel, or a dump of what plays. */
const receive = (kind) => (raw, d, ctx) => {
  const x = F.parseDump(raw);
  if (x) return x.kind === kind && (kind === 'system' || x.from === F.EDIT) ? Uint8Array.from(x.data) : null;
  const m = F.parseChange(raw);
  if (!m) return null;
  const out = Uint8Array.from(d);
  if (m.tune !== undefined) { if (kind !== 'system') return null; out[1] = m.tune; return out; }
  const to = F.placeOf(m);
  if (!to || to.kind !== kind) return null;
  if (kind !== 'system') nowPlays(ctx, kind); // it sends only what its own mode edits
  if (to.at === undefined) F.writeSetting(out, to.fx, to.setting, m.value); else out[to.at] = m.value & 255;
  return out;
};
const fileOf = (kind) => ({
  toSyx: (d, ctx) => F.dumpMsg(ctx, kind, kind === 'system' || kind === 'multi' ? 0 : F.EDIT, 0, d),
  fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === kind); return x ? Uint8Array.from(x.data) : null; },
});
const CHARS = Array.from({ length: 94 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => c !== '\\').join('');
const nameField = (kind) => ({
  length: F.NAME_LEN, label: `${LABEL[kind]} name`, chars: CHARS, get: F.nameOf, set: F.setName, help: '8 characters: letters, digits, signs and spaces. The unit\'s own sounds start with two letters for their kind.',
  send: (d, ctx, before) => (playsNow(ctx) === kind || kind === 'multi' ? [...(playsNow(ctx) === kind ? [] : modeOf(kind, ctx)), ...F.nameChanges(ctx, kind, d, before)] : whole(kind)(d, ctx)),
});
const PRESETS = { voice: D.PRESET_VOICES, drum: D.PRESET_DRUMS.map((n) => [n]), performance: D.PRESET_PERFORMANCES };
const slotText = { voice: (i) => F.bankText(i), performance: (i) => F.bankText(i), multi: (i) => F.bankText(i), drum: () => 'Drum' };
const slots = (kind, count, page) => {
  const banks = kind === 'multi' ? [['Internal', F.MULTI_BANK, 0, 0]] : banksOf(kind), own = banks.filter((b) => b[3] !== null).length;
  return {
    label: LABEL[kind], banks: banks.map((b, i) => [i, b[0]]), count, slotLabel: (_b, i) => slotText[kind](i), name: F.nameOf, writable: (bank) => bank < own, names: (bank) => (bank < own ? null : PRESETS[kind][bank - own]),
    fetch: (api, bank, i) => { if (kind === 'multi' && api.ctx.data) MULTI.set(api.ctx.data, i); return fetchSlot(api, kind, bank, i); },
    recall: (bank, i, ctx) => { readAgain(ctx, page()); return choose(kind, bank, i, ctx); },
    store: (bank, i, ctx, d) => [F.protectOff(ctx), F.dumpMsg(ctx, kind, banks[bank][3], i, d)],
    stored: async (api, bank, i, d) => same(await read(api, kind, banks[bank][3], i), F.asDumped(kind, d)),
    note: () => `Edit reads a memory into this page${own < banks.length ? '; a preset is selected on the unit first' : ''}. Play selects it on the unit and reads it from there. Store switches the unit's Bulk Protect off.`,
  };
};

// ------------------------------------------------------------------ pictures of the envelopes
const envelope = (rates, levels, more) => (ps) => { const k = (n) => ps.find((p) => p.label === n)?.key; return [...rates, ...levels].every(k) ? { rates: rates.map(k), levels: levels.map(k), ...more(k) } : false; };
const filterEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Rate 4', 'Release Rate 1', 'Release Rate 2'], ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Release Level 1', 'Release Level 2'], (k) => ({ start: k('Level 0'), sustain: 3, bipolar: true }));
const pitchEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Release Rate'], ['Level 1', 'Level 2', 'Level 3', 'Release Level'], (k) => ({ start: k('Level 0'), sustain: 2, bipolar: true }));
const ampEg = (ps, d) => ({ rates: ['ar1', 'ar2', 'ar3', 'ar4', 'arr'], levels: [1, 'al2', 'al3', 0, 0], start: d[0x72] & 64 ? 1 : 0, sustain: 3 });
const FX_INFO = { 'Effect 1': { note: 'A new type starts with its own settings.' }, 'Effect mix': { note: 'serial: effect 1 goes through effect 2. parallel: side by side.' }, 'Effect control': { note: 'Two controllers move effect settings while you play.' } };

const sendAll = (kind) => ({ label: 'Send to TG500', title: 'Send this page to what plays now on the TG500; no memory is changed', build: whole(kind) });
const VOICE = {
  key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.SIZE.voice, autoLoad: true, cols: 3,
  init: F.voiceInit, fetch: (api) => { opened(api); return readPlaying(api, 'voice'); }, params: F.VOICE_PARAMS, sendParam: live('voice'), sections: F.VOICE_SECTIONS, sectionLabel: 'Page',
  layout: [...['Voice', 'Wave', 'LFO', 'Amplitude EG', 'Level scaling', 'Pitch EG', 'Filter', 'Filter EG', 'Filter scaling', 'Controllers', 'Free controllers'].map((group) => ({ group })), ...F.EFFECT_LAYOUT],
  groupInfo: {
    ...FX_INFO, 'Amplitude EG': { envelope: ampEg }, 'Pitch EG': { envelope: pitchEg }, 'Filter EG': { envelope: filterEg }, 'Level scaling': { note: 'Volume over the keyboard: an offset at each of four notes, a line between them.' }, 'Filter scaling': { note: 'Cutoff over the keyboard.' },
    Controllers: { note: 'MC1 and MC2 are two MIDI controllers, selected on the System page (at first modulation wheel and foot controller).' }, 'Free controllers': { note: 'MC3 and MC4 move any one setting of the voice, between a minimum and a maximum.' },
  },
  name: F.nameOf, setName: F.setName, nameField: nameField('voice'), note: 'Live over MIDI: a change here brings the unit into its Voice mode. Store keeps the voice.', sendAll: sendAll('voice'), ...fileOf('voice'), receive: receive('voice'),
  slots: slots('voice', 63, () => VOICE), toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
};
const DRUM = {
  key: 'drum', page: 'Drum set', icon: '◎', label: 'Drum set', size: F.SIZE.drum, init: F.drumInit, fetch: (api) => { opened(api); return readPlaying(api, 'drum'); },
  params: F.DRUM_PARAMS, sendParam: live('drum'), sections: F.DRUM_SECTIONS, sectionLabel: 'Page', groupInfo: FX_INFO, kit: F.DRUM_KIT,
  name: F.nameOf, setName: F.setName, nameField: nameField('drum'), note: 'Live over MIDI. Each voice bank has one drum set, its voice 63.', sendAll: sendAll('drum'), ...fileOf('drum'), receive: receive('drum'),
  slots: slots('drum', 1, () => DRUM), toCommon: TR.drumToCommon, fromCommon: TR.drumFromCommon,
};
const PERFORMANCE = {
  key: 'performance', page: 'Performance', icon: '≣', label: 'Performance', size: F.SIZE.performance, init: F.performanceInit, fetch: (api) => { opened(api); return readPlaying(api, 'performance'); },
  params: F.PERFORMANCE_PARAMS, sendParam: live('performance'), sections: F.PERFORMANCE_SECTIONS, sectionLabel: 'Page', namesFrom: ['voice'],
  layout: [...['Performance', 'Voice', 'Limits', 'Changes to the voice', 'Controllers', 'Effect sends'].map((group) => ({ group })), ...F.EFFECT_LAYOUT], groupInfo: { ...FX_INFO, 'Changes to the voice': { envelope: () => false, note: 'Added to the voice\'s own settings; the voice stays as it is.' } },
  name: F.nameOf, setName: F.setName, nameField: nameField('performance'), note: 'Live over MIDI: up to four voices on one channel. Store keeps the performance.', sendAll: sendAll('performance'), ...fileOf('performance'), receive: receive('performance'),
  slots: slots('performance', 64, () => PERFORMANCE), toCommon: TR.performanceToCommon, fromCommon: TR.performanceFromCommon,
};
const columns = [['Plays', 'on'], ['Bank'], ['Sound', 'patch'], ['Volume'], ['Pan'], ['Note Shift'], ['Tune'], ['Effect Send'], ['Single Output']].map(([label, role]) => ({ label, params: [label], ...(role ? { role } : {}) }));
const MULTI_OBJ = {
  key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: F.SIZE.multi, init: F.multiInit, fetch: (api) => { opened(api); return read(api, 'multi', 0, multiNo(api.ctx)); },
  params: F.MULTI_PARAMS, sendParam: live('multi'), sections: F.MULTI_SECTIONS, sectionLabel: 'Page', namesFrom: ['voice', 'drum', 'performance'],
  layout: [...F.EFFECT_LAYOUT, ...Array.from({ length: 16 }, (_, n) => ({ group: `Channel ${n + 1}` }))], groupInfo: FX_INFO, name: F.nameOf, setName: F.setName, nameField: nameField('multi'),
  note: 'A change here is kept in the multi at once: the unit has no edit buffer for multis.', receive: receive('multi'), ...fileOf('multi'),
  sendAll: { label: 'Send to TG500', title: 'Replaces the multi in the unit with this page', build: whole('multi'), question: (_d, ctx) => `This replaces multi ${F.bankText(multiNo(ctx))} in the TG500's memory. Go on?` },
  multi: { label: 'Channels', count: 16, section: (i) => `p${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns, note: 'Part 1 plays MIDI channel 1, part 2 channel 2, and so on.' },
  slots: slots('multi', 16, () => MULTI_OBJ), toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
};
const SYSTEM = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SIZE.system, autoLoad: true, mainlib: false, init: F.systemInit, fetch: (api) => read(api, 'system'),
  params: F.SYSTEM_PARAMS, sendParam: (p, _v, d, ctx) => F.sendParam('system', p, d, ctx), sections: F.SYSTEM_SECTIONS, sectionLabel: 'Page', namesFrom: ['voice', 'performance', 'multi'],
  layout: [{ group: 'Unit' }, { group: 'MIDI' }, { group: 'Controllers' }, ...Array.from({ length: 8 }, (_, i) => ({ group: `Programs ${16 * i} - ${16 * i + 15}` }))], note: 'Live over MIDI.', ...fileOf('system'), receive: receive('system'),
  sendAll: { label: 'Send to TG500', title: 'Send all system settings; the device number stays as it is', build: (d, ctx) => [F.protectOff(ctx), F.dumpMsg(ctx, 'system', 0, 0, F.systemToSend(d, ctx))] },
};

// ------------------------------------------------------------------ dumps and files
const step = (label, group, kind, from, no, seconds) => ({
  label, group, entry: group, seconds, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.askDump(ctx, kind, from, no),
  accept: (raw) => { const x = F.parseDump(raw); return !!x && x.kind === kind && x.from === from && (kind === 'system' || kind === 'drum' || x.no === no); },
});
const MESSAGE = { wave: 'User wave', sample: 'Sample header' };
function libraryItems(msgs) {
  return msgs.map((m, i) => {
    const x = F.parseDump(m), object = x?.kind;
    if (object === 'system') return { key: 'system', label: 'System', name: '', object, msgs: [m] };
    if (LABEL[object]) {
      const edit = x.from === F.EDIT, bank = object === 'multi' ? 0 : banksOf(object).findIndex((b) => b[3] === x.from), slot = object === 'drum' ? 0 : x.no, at = bank === 1 ? `Internal 2 ${slotText[object](slot)}` : slotText[object](slot);
      return { key: `${object}-${edit || bank < 0 ? `edit${i}` : `${bank}-${slot}`}`, label: edit || bank < 0 ? `Current ${LABEL[object].toLowerCase()}` : object === 'drum' ? `Drum set of ${F.BANKS[bank][0]}` : `${LABEL[object]} ${at}`, name: F.nameOf(x.data), object, msgs: [m], ...(edit || bank < 0 ? {} : { bank, slot }) };
    }
    return { key: `other-${i}`, label: MESSAGE[object] ?? 'Other message', name: '', object: null, msgs: [m] };
  });
}
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && (!!F.parseDump(raw) || F.parseChange(raw)?.group !== undefined);
const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));

export default {
  coverage: 'Edits the TG500 live: voices, drum sets, performances of four voices, multis, all effects and the system settings; the internal memories, and the presets by selecting them. Saves its samples as WAV files and adds new ones. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: false, minGap: 4, gapAfter: F.gapAfter,
  unitSetup: [{ name: 'Device Number', value: 'this editor\'s device number, or all', where: 'UTILITY, 3:MIDI, 3-1:Parameter, DevNo', need: 'everything this editor does.', required: true, more: 'off: the TG500 neither answers nor takes a change.' }],
  recognise: isOwn, isOwn,
  isRequest: (raw) => raw?.length === 31 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a && /^LM {2}(0065(VC|DR|PF|MU)|0066SY)$/.test(String.fromCharCode(...raw.slice(4, 14))),
  simulate: () => tg500Simulator(),
  requests: [
    { label: 'System', bytes: (ctx) => F.askDump(ctx, 'system') }, { label: 'Voice 00', bytes: (ctx) => F.askDump(ctx, 'voice') }, { label: 'Drum set of Internal 1', bytes: (ctx) => F.askDump(ctx, 'drum') },
    { label: 'Performance 00', bytes: (ctx) => F.askDump(ctx, 'performance') }, { label: 'Multi 00', bytes: (ctx) => F.askDump(ctx, 'multi') }, { label: 'Current voice', bytes: (ctx) => F.askDump(ctx, 'voice', F.EDIT) },
  ],
  fullDump: [
    step('System', 'System', 'system', 0, 0, 0.15),
    ...[0, 1].flatMap((b) => each(63, (i) => step(`Voice ${F.BANKS[b][0]} ${F.bankText(i)}`, `Voices ${F.BANKS[b][0]}`, 'voice', F.BANKS[b][3], i, 0.13))), ...[0, 1].map((b) => step(`Drum set of ${F.BANKS[b][0]}`, 'Drum sets', 'drum', F.BANKS[b][3], 0, 0.3)),
    ...each(64, (i) => step(`Performance ${F.bankText(i)}`, 'Performances', 'performance', 0, i, 0.15)), ...each(16, (i) => step(`Multi ${F.bankText(i)}`, 'Multis', 'multi', 0, i, 0.15)),
  ],
  libraryItems, objects: [VOICE, DRUM, PERFORMANCE, MULTI_OBJ, SYSTEM], pages: [samplesPage],
};
