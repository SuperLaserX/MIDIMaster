// Yamaha SY55 and TG55 (one OS, 1.06): voices of one, two or four elements, drum sets, multis and the system settings, live over MIDI
// (docs/devices/yamaha-sy55.md). yamaha-tg55.js is this with the TG55's name, its two single outputs and no keyboard.
import * as F from './yamaha-sy55-format.js';
import * as D from './yamaha-sy55-data.js';
import * as TR from './yamaha-sy55-translate.js';
import { sy55Simulator } from './yamaha-sy55-sim.js';
import { loadObject } from '../generic/objects.js';

const TIMEOUT = 2500;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ------------------------------------------------------------------ what plays on the unit: a voice, a drum set or a multi
// Its messages for a setting reach only what plays: the editor remembers what that is, and sends a page's whole contents when another plays.
const PLAYS = new WeakMap(); // objectData (ctx.data) -> 'voice' | 'drum' | 'multi'
const playsNow = (ctx) => (ctx?.data ? PLAYS.get(ctx.data) : undefined);
const nowPlays = (ctx, kind) => { if (ctx?.data) PLAYS.set(ctx.data, kind); };
function whole(kind) { return (d, ctx) => { nowPlays(ctx, kind); return [...(kind === 'multi' ? F.toMulti(ctx) : F.toVoice(ctx)), F.dumpMsg(ctx, kind, F.EDIT, 0, d)]; }; }
const live = (kind, send) => (p, v, d, ctx) => (playsNow(ctx) === kind ? send(p, v, d, ctx) : whole(kind)(d, ctx));

// ------------------------------------------------------------------ reading
async function read(api, kind, from = F.INTERNAL, no = 0) {
  const want = kind === 'drum' ? 'voice' : kind;
  const match = (_m, raw) => { const x = F.parseDump(raw); return !!x && (x.kind === 'drum' ? 'voice' : x.kind) === want && x.from === from && (kind === 'system' || from === F.EDIT || x.no === no); };
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, kind, from, no)), { match, timeout: TIMEOUT });
  return F.parseDump(r.raw ?? r);
}
/** What plays, with the changes not stored yet: the unit has it ready while its edit page is open. */
async function readPlaying(api, kind) {
  api.send(kind === 'multi' ? F.toMulti(api.ctx) : [...F.toVoice(api.ctx), ...F.key(api.ctx, 'edit')]);
  const x = await read(api, kind, F.EDIT);
  nowPlays(api.ctx, x.kind);
  if (x.kind === kind) return x.data;
  // a drum set where a voice was asked, or the other way: it goes to its own page, and this one shows its first memory
  api.g.setObjectData?.(x.kind, x.data);
  const drum = x.kind === 'drum', first = await read(api, kind, F.INTERNAL, drum ? 0 : 62);
  api.toast?.(drum ? 'A drum set plays now (Drum set page). This is voice I01 from the memory.' : 'A voice plays now (Voice page). This is drum set I63 from the memory.', 'info', 6000);
  return first.kind === kind ? first.data : Uint8Array.from(api.data);
}
const OPEN = new WeakMap(); // objectData -> { g, timer }
const opened = (api) => { if (api.g.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timer: 0 }); };
function readAgain(ctx, obj) {
  const o = OPEN.get(ctx?.data);
  if (!o) return;
  clearTimeout(o.timer);
  o.timer = setTimeout(() => {
    o.g.setBusy?.(1, `Reading the ${obj.label}`);
    loadObject(o.g, obj).catch((err) => o.g.error?.(err, `Read the ${obj.label}`)).finally(() => o.g.setBusy?.(0));
  }, 900);
}
/** Bank and number by program change, understood as "direct". */
function choose(kind, bank, no, ctx) {
  const rx = ctx.data?.system?.[4], ch = rx === undefined || rx > 15 ? ctx.channel : rx, multi = kind === 'multi';
  nowPlays(ctx, kind);
  return [F.change(ctx, 0x0f, 0, F.PROGRAM_AT, 2), ...(multi ? F.toMulti(ctx) : F.toVoice(ctx)), [0xc0 | ch, (multi ? 0x7d : 0x7a) + 2 * bank], [0xc0 | ch, multi ? 0x40 + no : no]];
}
/** What the SY55 sends when a setting is moved on its panel, or a dump of what plays. */
const receive = (kind, address) => (raw, d, ctx) => {
  const x = F.parseDump(raw);
  if (x) { if (x.kind !== kind || x.from !== F.EDIT) return null; nowPlays(ctx, kind); return Uint8Array.from(x.data); }
  const m = F.parseChange(raw), now = playsNow(ctx);
  if (!m || m.group === undefined || (now && now !== kind) || (kind === 'drum' && !now)) return null;
  const at = address(m);
  if (at < 0) return null;
  const out = Uint8Array.from(d);
  out[at] = m.value;
  return out;
};
const fileOf = (kind) => ({
  toSyx: (d, ctx) => F.dumpMsg(ctx, kind, kind === 'system' ? F.INTERNAL : F.EDIT, 0, d),
  fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === kind); return x ? Uint8Array.from(x.data) : null; },
});
const NAME_HELP = '10 characters: letters, digits, signs and spaces.';
const nameChars = Array.from({ length: 94 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => c !== '\\').join('');
const nameField = (label, at) => ({ length: F.NAME_LEN, label, chars: nameChars, get: (d) => F.nameOf(d, at), set: (d, s) => F.setName(d, s, at), help: NAME_HELP });

/** The two memories of an object: internal (written) and preset. */
const slots = (kind, { label, count, first = 0, names, slotLabel, nameAt = 1, page }) => ({
  label, banks: [[0, 'Internal'], [1, 'Preset']], count, slotLabel, name: (d) => F.nameOf(d, nameAt), writable: (bank) => bank === 0,
  names: (bank) => (bank === 1 ? names : null),
  fetch: async (api, bank, i) => { const x = await read(api, kind, bank ? F.PRESET : F.INTERNAL, first + i); if (x.kind !== kind) throw new Error(`${slotLabel(bank, i)} holds no ${label.toLowerCase()}`); return x.data; },
  recall: (bank, i, ctx) => { readAgain(ctx, page()); return choose(kind, bank, first + i, ctx); },
  store: (_bank, i, ctx, d) => [F.protectOff(ctx), F.dumpMsg(ctx, kind, F.INTERNAL, first + i, d)],
  stored: async (api, _bank, i, d) => same((await read(api, kind, F.INTERNAL, first + i)).data, d),
  note: () => 'Edit reads a memory into this page. Play selects it on the unit and reads it from there. Store switches the unit\'s Bulk Protect off.',
});

const envelope = (rates, levels, more) => (ps) => { const k = (n) => ps.find((p) => p.label === n)?.key, all = [...rates, ...levels.filter((l) => typeof l === 'string')]; return all.every(k) ? { rates: rates.map(k), levels: levels.map((l) => (typeof l === 'string' ? k(l) : l)), ...more(k) } : false; };
const cutoffEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Rate 4', 'Release Rate 1', 'Release Rate 2'], ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Release Level 1', 'Release Level 2'], (k) => ({ start: k('Level 0'), sustain: 3, bipolar: true }));
const pitchEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Release Rate'], ['Level 1', 'Level 2', 'Level 3', 'Release Level'], (k) => ({ start: k('Level 0'), sustain: 2, bipolar: true }));
function ampEg(ps, d) {
  const e = Number(ps[0].section.slice(2)) - 1, hold = d[F.elAt(e) + 0x4f] === 1, k = (n) => ps.find((p) => p.label === n)?.key, r1 = ps.find((p) => p.offset === F.elAt(e) + 0x50).key;
  return { rates: [r1, k('Rate 2'), k('Rate 3'), k('Rate 4'), k('Release Rate')], levels: [1, k('Level 2'), k('Level 3'), 0, 0], start: hold ? 1 : 0, sustain: 3 };
}
const FX_NOTE = 'A new type starts with its own three settings.';

export function sy55Unit(tg) {
  const model = tg ? 'TG55' : 'SY55';
  const DRUM_PARAMS = F.drumParams(tg), send = (kind) => ({ label: `Send to ${model}`, title: `Send this page to what plays now on the ${model}; no memory is changed`, build: whole(kind) });
  const VOICE = {
    key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.VOICE_SIZE, autoLoad: true, cols: 3,
    init: F.voiceInit, fetch: (api) => { opened(api); return readPlaying(api, 'voice'); },
    params: F.VOICE_PARAMS, sendParam: live('voice', F.sendVoiceParam), sections: F.VOICE_SECTIONS, sectionLabel: 'Page',
    layout: [
      { group: 'Voice' }, { group: 'Effect' }, { group: 'Controllers', wide: true, rows: ['Pitch Mod', 'Amplitude Mod', 'Cutoff Mod', 'Cutoff', 'EG Bias', 'Volume'].map((label, i) => ({ label, keys: [`c${i}`, `c${i}r`] })) },
      ...['Wave', 'Mix', 'Limits', 'Amplitude EG', 'LFO', 'Sensitivity', 'Pitch EG', 'Level scaling', 'Filter 1', 'Filter 1 EG', 'Filter 2', 'Filter 2 EG', 'Both filters', 'Filter 1 level scaling', 'Filter 2 level scaling'].map((group) => ({ group })),
    ],
    groupInfo: {
      Effect: { note: FX_NOTE }, 'Amplitude EG': { envelope: ampEg }, 'Pitch EG': { envelope: pitchEg }, 'Filter 1 EG': { envelope: cutoffEg }, 'Filter 2 EG': { envelope: cutoffEg },
      'Level scaling': { note: 'Volume over the keyboard: an offset at each of four notes, a line between them.' }, 'Filter 1 level scaling': { note: 'Cutoff over the keyboard.' }, 'Filter 2 level scaling': { note: 'Cutoff over the keyboard.' },
      Controllers: { note: 'Which controller does what, and how far it goes.' },
    },
    name: F.nameOf, setName: F.setName, nameField: { ...nameField('Voice name', 1), send: (d, ctx, before) => (playsNow(ctx) === 'voice' ? F.nameChanges(ctx, d, before) : whole('voice')(d, ctx)) },
    note: 'Live over MIDI. Store keeps the voice.', sendAll: send('voice'), ...fileOf('voice'), receive: receive('voice', F.voiceAt),
    slots: slots('voice', { label: 'Voice', count: 62, names: D.PRESET_VOICES.slice(0, 62), slotLabel: (b, i) => F.voiceNumber(b, i), page: () => VOICE }),
    toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
  };
  const DRUM = {
    key: 'drum', page: 'Drum set', icon: '◎', label: 'Drum set', size: F.DRUM_SIZE,
    init: F.drumInit, fetch: (api) => { opened(api); return readPlaying(api, 'drum'); },
    params: DRUM_PARAMS, sendParam: live('drum', F.sendDrumParam), sections: F.DRUM_SECTIONS, sectionLabel: 'Page', groupInfo: { Effect: { note: FX_NOTE } },
    kit: F.drumKit(DRUM_PARAMS, tg),
    name: F.nameOf, setName: F.setName, nameField: { ...nameField('Drum set name', 1), send: (d, ctx, before) => (playsNow(ctx) === 'drum' ? F.nameChanges(ctx, d, before) : whole('drum')(d, ctx)) },
    note: 'Live over MIDI. The unit keeps two drum sets, in voices 63 and 64.', sendAll: send('drum'), ...fileOf('drum'), receive: receive('drum', F.drumAt),
    slots: slots('drum', { label: 'Drum set', count: 2, first: 62, names: D.PRESET_VOICES.slice(62), slotLabel: (b, i) => F.voiceNumber(b, 62 + i), page: () => DRUM }),
    toCommon: TR.drumToCommon, fromCommon: TR.drumFromCommon,
  };
  const columns = [['On', 'on'], ['Bank'], ['Voice', 'patch'], ['Volume'], ['Tune'], ['Note Shift'], ['Pan'], ['Effect Level'], ['Reserved Notes'], ...(tg ? [['Output']] : [])].map(([label, role]) => ({ label, params: [label], ...(role ? { role } : {}) }));
  const MULTI = {
    key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: F.MULTI_SIZE,
    init: F.multiInit, fetch: (api) => { opened(api); return readPlaying(api, 'multi'); },
    params: F.multiParams(tg), sendParam: live('multi', F.sendMultiParam), sections: F.MULTI_SECTIONS, sectionLabel: 'Page', namesFrom: ['voice', 'drum'],
    layout: [{ group: 'Multi' }, { group: 'Effect' }, ...Array.from({ length: 16 }, (_, n) => ({ group: `Channel ${n + 1}` }))], groupInfo: { Effect: { note: FX_NOTE } },
    name: (d) => F.nameOf(d, 0), setName: (d, s) => F.setName(d, s, 0), nameField: { ...nameField('Multi name', 0), send: (d, ctx, before) => (playsNow(ctx) === 'multi' ? F.nameChanges(ctx, d, before, 0) : whole('multi')(d, ctx)) },
    note: 'Live over MIDI: a change here switches the unit to its Multi mode. Store keeps the multi.', sendAll: send('multi'), ...fileOf('multi'), receive: receive('multi', F.multiAt),
    multi: { label: 'Channels', count: 16, section: (i) => `p${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns, note: 'Part 1 plays MIDI channel 1, part 2 channel 2, and so on.' },
    slots: slots('multi', { label: 'Multi', count: 16, names: D.PRESET_MULTIS, slotLabel: (b, i) => F.voiceNumber(b, i), nameAt: 0, page: () => MULTI }),
    toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
  };
  const SYSTEM = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SYSTEM_SIZE, autoLoad: true, mainlib: false,
    init: F.systemInit, fetch: async (api) => (await read(api, 'system')).data, params: F.systemParams(tg), sendParam: F.sendSystemParam,
    layout: [{ group: 'Unit' }, { group: 'MIDI' }], note: 'Live over MIDI.', ...fileOf('system'),
    sendAll: { label: `Send to ${model}`, title: 'Send all system settings; the device number stays as it is', build: (d, ctx) => [F.protectOff(ctx), F.dumpMsg(ctx, 'system', F.INTERNAL, 0, F.systemToSend(d, ctx))] },
    receive: (raw, d) => {
      const x = F.parseDump(raw), m = x ? null : F.parseChange(raw);
      if (x) return x.kind === 'system' ? Uint8Array.from(x.data) : null;
      if (!m || (m.tune === undefined && (m.group !== 0x0f || m.param >= F.SYSTEM_SIZE))) return null;
      const out = Uint8Array.from(d);
      if (m.tune !== undefined) out[1] = m.tune; else out[m.param] = m.value;
      return out;
    },
  };

  // ---------------------------------------------------------------- dumps and files
  const step = (label, group, kind, no, seconds) => ({
    label, group, entry: group, seconds, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.askDump(ctx, kind, F.INTERNAL, no),
    accept: (raw) => { const x = F.parseDump(raw); return !!x && x.from === F.INTERNAL && (kind === 'system' ? x.kind === 'system' : x.no === no && (kind === 'multi' ? x.kind === 'multi' : x.kind === 'voice' || x.kind === 'drum')); },
  });
  function libraryItems(msgs) {
    return msgs.map((m, i) => {
      const x = F.parseDump(m), object = x?.kind, edit = x?.from === F.EDIT, bank = x?.from === F.PRESET ? 1 : 0;
      if (object === 'voice' || object === 'drum' || object === 'multi') {
        const what = { voice: 'Voice', drum: 'Drum set', multi: 'Multi' }[object], at = edit ? 'now' : F.voiceNumber(bank, x.no);
        return { key: `${object}-${edit ? `edit${i}` : at}`, label: edit ? `Current ${what.toLowerCase()}` : `${what} ${at}`, name: F.nameOf(x.data, object === 'multi' ? 0 : 1), object, msgs: [m], ...(edit ? {} : { bank, slot: object === 'drum' ? x.no - 62 : x.no }) };
      }
      if (object === 'system') return { key: 'system', label: 'System', name: '', object: 'system', msgs: [m] };
      return { key: `other-${i}`, label: object === 'song' ? 'Song' : 'Other message', name: '', object: null, msgs: [m] };
    });
  }
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && (!!F.parseDump(raw) || F.parseChange(raw)?.group !== undefined);

  return {
    coverage: `Edits the ${model} live: voices of one, two or four elements, drum sets, multis, the 34 effects and the system settings; the 64 voice and 16 multi memories. Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: false,
    minGap: 5, gapAfter: F.gapAfter,
    unitSetup: [{ name: 'Device Number', value: 'this editor\'s device number, or all', where: tg ? 'UTILITY, MIDI, Device#' : 'UTILITY, job 09, MIDI Device#', need: 'everything this editor does.', required: true, more: `off: the ${model} neither answers nor takes a change.` }],
    recognise: isOwn, isOwn,
    isRequest: (raw) => raw?.length === 31 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a && String.fromCharCode(...raw.slice(4, 12)) === 'LM  8103',
    simulate: () => sy55Simulator(tg),
    requests: [
      { label: 'System', bytes: (ctx) => F.askDump(ctx, 'system') }, { label: 'Voice I01', bytes: (ctx) => F.askDump(ctx, 'voice') }, { label: 'Multi I01', bytes: (ctx) => F.askDump(ctx, 'multi') },
      { label: 'What plays', bytes: (ctx) => F.askDump(ctx, 'voice', F.EDIT) },
    ],
    fullDump: [
      step('System', 'System', 'system', 0, 0.1), ...Array.from({ length: 64 }, (_, i) => step(`${i < 62 ? 'Voice' : 'Drum set'} ${F.voiceNumber(0, i)}`, i < 62 ? 'Voices' : 'Drum sets', 'voice', i, 0.3)),
      ...Array.from({ length: 16 }, (_, i) => step(`Multi ${F.voiceNumber(0, i)}`, 'Multis', 'multi', i, 0.12)),
    ],
    libraryItems, objects: [VOICE, DRUM, MULTI, SYSTEM],
  };
}
export default sy55Unit(false);
