// Yamaha TG77: voices of one, two or four AFM (six-operator FM) and AWM (sampled) elements, drum sets, multis, pan tables, micro tunings and
// the system settings. Made from its main EPROM; two ROMs of the unit are missing (docs/devices/yamaha-tg77.md).
import * as F from './yamaha-tg77-format.js';
import * as TR from './yamaha-tg77-translate.js';
import { tg77Simulator } from './yamaha-tg77-sim.js';
import { algorithmSvg, algorithmTile } from './yamaha-dx-draw.js';

const TIMEOUT = 3000, NAMES = { voice: 'Voice', drum: 'Drum set', multi: 'Multi', pan: 'Pan table', tuning: 'Micro tuning', system: 'System' };
const same = (a, b) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);
const PLAYS = new Set(['voice', 'drum', 'multi']), two = (i) => String(i + 1).padStart(2, '0');

// ------------------------------------------------------------------ what plays on the unit
// A setting's message changes only what plays, and nothing here can tell what that is: a page's whole contents go first when something else was
// sent last. The unit must be in the page's mode already: no message for its buttons is known.
const STATE = new WeakMap(); // objectData (ctx.data) -> { plays, at, tables }
const state = (ctx) => { const k = ctx?.data ?? ctx ?? {}; if (!STATE.has(k)) STATE.set(k, { plays: null, at: {}, tables: {} }); return STATE.get(k); };
const whole = (kind) => (d, ctx) => { state(ctx).plays = kind; return [F.dumpMsg(ctx, kind, F.EDIT, 0, d)]; };
const live = (kind) => { const send = F.sendParam(kind); return (p, v, d, ctx) => (state(ctx).plays === kind && p.key !== 'mode' ? send(p, v, d, ctx) : whole(kind)(d, ctx)); };

// ------------------------------------------------------------------ reading
async function read(api, kind, from = F.INTERNAL, no = 0) {
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, kind, from, no)), { match: (_m, raw) => { const x = F.open(raw); return !!x && !x.add && x.id === F.idOf(kind) && (kind === 'system' || (x.from === from && x.no === no)); }, timeout: TIMEOUT });
  const x = F.open(r.raw ?? r);
  if (!x?.kind) throw new Error(`The ${NAMES[kind].toLowerCase()} came in a form this editor doesn't know`);
  return x;
}
const FROM = [F.INTERNAL, F.PRESET1, F.PRESET2];
/** The memory read last on this page (the first one at the start). */
const fetchChosen = (kind, first) => async (api) => {
  const [bank, no] = state(api.ctx).at[kind] ?? [0, first], x = await read(api, kind, FROM[bank], no);
  if (x.kind === kind) return x.data;
  api.toast?.(`${F.voiceNumber(bank, no)} holds a ${NAMES[x.kind].toLowerCase()}: see its page.`, 'info', 5000);
  return Uint8Array.from(api.data);
};
/** A setting moved on its panel, or a dump of what plays. */
const receive = (kind) => (raw, d, ctx) => {
  const s = state(ctx), x = F.open(raw);
  if (x) { if (x.kind !== kind || x.from !== F.EDIT) return null; s.plays = kind; return Uint8Array.from(x.data); }
  const c = F.parseChange(raw);
  if (!c || c.group === undefined || s.plays !== kind) return null;
  const at = F.byteAt(kind, c);
  if (at < 0) return null;
  const out = Uint8Array.from(d);
  out[at] = c.value;
  return out;
};
const fileOf = (kind) => ({
  toSyx: (d, ctx) => [F.dumpMsg(ctx, kind, F.INTERNAL, kind === 'drum' || (kind === 'voice' && !F.fits(d, 0)) ? F.LARGE_FROM : 0, d)],
  fromSyx: (msgs) => { const x = msgs.map(F.open).find((m) => m?.kind === kind); return x ? Uint8Array.from(x.data) : null; },
});
const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const nameField = (label, at, length, send) => ({ length, label, chars: CHARS, get: (d) => F.nameOf(d, at, length), set: (d, s) => F.setName(d, s, at, length), help: `${length} characters: letters, digits, signs and spaces.`, ...(send ? { send } : {}) });
const nameLive = (kind, at, n) => (d, ctx, before) => (state(ctx).plays === kind ? F.changedAt(d, before, at, n).map((i) => F.byteMsg(ctx, kind, d, i)) : whole(kind)(d, ctx));

const MEMORY_NOTE = 'Edit reads a memory into this page. Store switches the unit\'s Bulk Protect off.';
const slots = (kind, { banks, count, first = () => 0, slotLabel, nameAt = 1, nameLen = F.NAME_LEN, note = MEMORY_NOTE }) => ({
  label: NAMES[kind], banks, count, slotLabel, name: (d) => F.nameOf(d, nameAt, nameLen), writable: (bank) => bank === 0,
  fetch: async (api, bank, i) => {
    const no = first(bank) + i, x = await read(api, kind, FROM[bank], no);
    if (x.kind !== kind) throw new Error(`${slotLabel(bank, i)} holds a ${NAMES[x.kind].toLowerCase()}`);
    state(api.ctx).at[kind] = [bank, no];
    track(api.ctx, kind, bank ? null : i, x.data);
    return x.data;
  },
  ...(kind === 'voice' ? { storeQuestion: (_bank, i, _ctx, d) => (F.fits(d, i) ? null : `${slotLabel(0, i)} can't hold a voice with four elements: only ID01 to ID16 do. Nothing will be stored.`) } : {}),
  store: (_bank, i, ctx, d) => { if (kind === 'voice' && !F.fits(d, i)) return []; track(ctx, kind, i, d); return [F.protectOff(ctx), F.dumpMsg(ctx, kind, F.INTERNAL, first(0) + i, d)]; },
  stored: async (api, _bank, i, d) => { const x = await read(api, kind, F.INTERNAL, first(0) + i), held = (b) => F.dumpMsg(null, kind, 0, 0, b); return x.kind === kind && same(held(x.data), held(d)); },
  note: () => note,
});
// ---- pan tables and micro tunings: a change goes straight into the unit's table while the page shows what that table holds
const track = (ctx, kind, no, d) => { if (!PLAYS.has(kind)) state(ctx).tables[kind] = no === null ? null : { no, d: Uint8Array.from(d) }; };
function tableChange(kind, msg, d, ctx, ats) {
  const t = state(ctx).tables[kind];
  if (!t) return null;
  const rest = (x) => { const y = Uint8Array.from(x); for (const at of ats) y[at] = 0; return y; };
  if (!same(rest(t.d), rest(d))) { state(ctx).tables[kind] = null; return null; }
  t.d = Uint8Array.from(d);
  return [...new Set(ats.map((at) => (kind === 'tuning' && at < F.TUNING_NAME ? at & ~1 : at)))].map((at) => msg(ctx, t.no, d, at));
}
const TABLE_NOTE = 'After Edit or Store of an internal table, changes go straight into it in the unit. A preset is kept with Store.';

// ------------------------------------------------------------------ pictures
const envelope = (rates, levels, more) => (ps) => { const k = (n) => ps.find((p) => p.label === n)?.key, all = [...rates, ...levels.filter((l) => typeof l === 'string')]; return all.every(k) ? { rates: rates.map(k), levels: levels.map((l) => (typeof l === 'string' ? k(l) : l)), ...more(k) } : false; };
const SIX = [['Rate 1', 'Rate 2', 'Rate 3', 'Rate 4', 'Release Rate 1', 'Release Rate 2'], ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Release Level 1', 'Release Level 2']];
const bipolar = envelope(...SIX, (k) => ({ start: k('Level 0'), sustain: 3, bipolar: true })), operatorEg = envelope(...SIX, (k) => ({ start: k('Level 0'), sustain: 3 }));
const pitchEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Release Rate'], ['Level 1', 'Level 2', 'Level 3', 'Release Level'], (k) => ({ start: k('Level 0'), sustain: 2, bipolar: true }));
function ampEg(ps, d) {
  const six = operatorEg(ps);
  if (six) return six;
  const at = ps[0].offset - 0x4f, k = (n) => ps.find((p) => p.label === n)?.key, r1 = ps.find((p) => p.offset === at + 0x50)?.key;
  return r1 && k('Rate 2') ? { rates: [r1, k('Rate 2'), k('Rate 3'), k('Rate 4'), k('Release Rate')], levels: [1, k('Level 2'), k('Level 3'), 0, 0], start: d[at + 0x4f] === 1 ? 1 : 0, sustain: 3 } : false;
}
const opLevel = (e) => (d, op) => d[F.opAt(e, op) + 0x1b] / 127;
const gallery = (e) => ({
  key: `algorithm${e + 1}`, page: `Element ${e + 1} Algorithm`, icon: '⋔', param: `a${e + 1}_alg`, after: `el${e + 1}`, shown: (d) => F.kinds(d)[e] === 'F',
  note: 'Boxes at the bottom sound, the others modulate the operator below them. Shading: the operators\' levels.',
  label: (v) => `Algorithm ${v + 1}`, draw: ({ value, data }) => algorithmTile(F.ALGORITHMS[value], { level: (op) => opLevel(e)(data, op) }),
});
const FX_NOTE = 'A new type starts with settings of this editor.', SCALE_NOTE = 'An offset at each of four notes, a line between them.';
const FX_INFO = Object.fromEntries(['Modulation 1', 'Modulation 2', 'Reverb 1', 'Reverb 2'].map((g) => [g, { note: FX_NOTE }])), FX_GROUPS = ['Effect mode', ...Object.keys(FX_INFO)];
const GROUPS = ['Voice', 'Controllers', ...FX_GROUPS, ...[1, 2, 3, 4].map((n) => `Element ${n} algorithm`), 'Wave', 'Oscillator', 'Output', 'Modulation inputs', 'Mix', 'Limits', 'Amplitude EG', 'LFO', 'Sub LFO', 'Sensitivity', 'Pitch EG', 'Level scaling', 'Filter 1', 'Filter 1 EG', 'Filter 2', 'Filter 2 EG', 'Both filters', 'Filter 1 level scaling', 'Filter 2 level scaling'];
const groupInfo = {
  ...FX_INFO, 'Amplitude EG': { envelope: ampEg }, 'Pitch EG': { envelope: pitchEg }, 'Filter 1 EG': { envelope: bipolar }, 'Filter 2 EG': { envelope: bipolar },
  'Level scaling': { note: SCALE_NOTE }, 'Filter 1 level scaling': { note: SCALE_NOTE }, 'Filter 2 level scaling': { note: SCALE_NOTE }, Controllers: { note: 'Which controller does what, and how far it goes.' },
  ...Object.fromEntries([0, 1, 2, 3].map((e) => [`Element ${e + 1} algorithm`, { draw: ({ data }) => { const n = data[F.afmAt(e) + F.COMMON5]; return algorithmSvg(F.ALGORITHMS[n], { number: n + 1, level: (op) => opLevel(e)(data, op) }); } }])),
};

// ------------------------------------------------------------------ pages
const send = (kind) => ({ label: 'Send to TG77', title: 'Send this page to what plays now on the TG77; no memory is changed', build: whole(kind) });
const VOICE = {
  key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.VOICE_SIZE, autoLoad: true, cols: 3, init: F.voiceInit, fetch: fetchChosen('voice', 0),
  params: F.VOICE_PARAMS, sendParam: live('voice'), sections: F.VOICE_SECTIONS, sectionLabel: 'Page', galleries: [0, 1, 2, 3].map(gallery),
  layout: GROUPS.map((group) => (group === 'Controllers' ? { group, wide: true, rows: F.CONTROL_ROWS.map(([label, at]) => ({ label, keys: [`c${at}`, `c${at}r`] })) } : { group })), groupInfo,
  name: F.nameOf, setName: F.setName, nameField: nameField('Voice name', 1, 10, nameLive('voice', 1, 10)),
  note: 'Press VOICE on the TG77 first: changes go to what plays. Get reads the memory chosen last on this page. Four-element voices are stored only in ID01 to ID16.', sendAll: send('voice'), ...fileOf('voice'), receive: receive('voice'),
  slots: slots('voice', { banks: F.BANKS, count: 64, slotLabel: F.voiceNumber }),
  toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
};
const DRUM_FIRST = 48; // drum sets fit only the internal voices D01-D16
const DRUM = {
  key: 'drum', page: 'Drum set', icon: '◎', label: 'Drum set', size: F.DRUM_SIZE, init: F.drumInit, fetch: fetchChosen('drum', 63),
  params: F.DRUM_PARAMS, sendParam: live('drum'), sections: F.DRUM_SECTIONS, sectionLabel: 'Page', groupInfo: FX_INFO, kit: F.drumKit(),
  name: F.nameOf, setName: F.setName, nameField: nameField('Drum set name', 1, 10, nameLive('drum', 1, 10)),
  note: 'Press VOICE on the TG77 first: changes go to what plays. Drum sets are stored only in ID01 to ID16.', sendAll: send('drum'), ...fileOf('drum'), receive: receive('drum'),
  slots: slots('drum', { banks: F.BANKS, count: (bank) => (bank ? 64 : 16), first: (bank) => (bank ? 0 : DRUM_FIRST), slotLabel: (b, i) => F.voiceNumber(b, (b ? 0 : DRUM_FIRST) + i) }),
  toCommon: TR.drumToCommon, fromCommon: TR.drumFromCommon,
};
const columns = [['On', 'on'], ['Bank'], ['Voice', 'patch'], ['Volume'], ['Tune'], ['Note Shift'], ['Pan'], ['Output'], ['Individual Output']].map(([label, role]) => ({ label, params: [label], ...(role ? { role } : {}) }));
const multiLabel = (b, i) => `${b ? 'P' : 'I'}${two(i)}`;
const MULTI = {
  key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: F.MULTI_SIZE, init: F.multiInit, fetch: fetchChosen('multi', 0),
  params: F.MULTI_PARAMS, sendParam: live('multi'), sections: F.MULTI_SECTIONS, sectionLabel: 'Page', namesFrom: ['voice', 'drum'], groupInfo: FX_INFO,
  name: (d) => F.nameOf(d, 0, F.MULTI_NAME), setName: (d, s) => F.setName(d, s, 0, F.MULTI_NAME), nameField: nameField('Multi name', 0, F.MULTI_NAME, nameLive('multi', 0, F.MULTI_NAME)),
  note: 'Press MULTI on the TG77 first: changes go to what plays. The Assign Mode and its reserved notes are set on the unit.', sendAll: send('multi'), ...fileOf('multi'), receive: receive('multi'),
  multi: { label: 'Channels', count: 16, section: (i) => `p${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns, note: 'Part 1 plays MIDI channel 1, part 2 channel 2, and so on.' },
  slots: slots('multi', { banks: F.BANKS.slice(0, 2), count: 16, slotLabel: multiLabel, nameAt: 0, nameLen: F.MULTI_NAME }),
  toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
};
const table = (kind, { params, msg, init, size, nameAt, count, presets, more }) => ({
  key: kind, page: `${NAMES[kind]}s`, label: NAMES[kind], size, init, params, mainlib: false,
  fetch: async (api) => { const no = state(api.ctx).tables[kind]?.no ?? 0, x = await read(api, kind, F.INTERNAL, no); track(api.ctx, kind, no, x.data); return x.data; },
  sendParam: (p, _v, d, ctx) => tableChange(kind, msg, d, ctx, kind === 'tuning' ? [p.offset, p.offset + 1] : [p.offset]),
  name: (d) => F.nameOf(d, nameAt), setName: (d, s) => F.setName(d, s, nameAt), nameField: nameField(`${NAMES[kind]} name`, nameAt, 10, (d, ctx, before) => tableChange(kind, msg, d, ctx, F.changedAt(d, before, nameAt, 10))),
  note: TABLE_NOTE, warning: (ctx) => (state(ctx).tables[kind] ? null : 'No internal table of the unit is on this page: changes stay here until you store them.'), ...fileOf(kind),
  slots: slots(kind, { banks: F.BANKS.slice(0, presets ? 2 : 1), count: (bank) => (bank ? presets : count), slotLabel: (b, i) => (presets ? multiLabel(b, i) : `User ${i + 1}`), nameAt, note: TABLE_NOTE }),
  ...more,
});
const PAN = table('pan', { params: F.PAN_PARAMS, msg: F.panMsg, init: F.panInit, size: F.PAN_SIZE, nameAt: F.PAN_NAME, count: 32, presets: 64, more: { icon: '↔', groupInfo: { 'Pan EG': { envelope: bipolar } } } });
const TUNING = table('tuning', { params: F.TUNING_PARAMS, msg: F.tuningMsg, init: F.tuningInit, size: F.TUNING_SIZE, nameAt: F.TUNING_NAME, count: 2, presets: 0, more: { icon: '♯', sections: F.TUNING_SECTIONS, sectionLabel: 'Keys' } });
const SYSTEM = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SYSTEM_SIZE, autoLoad: true, mainlib: false,
  init: F.systemInit, fetch: async (api) => (await read(api, 'system')).data, params: F.SYSTEM_PARAMS, sendParam: F.sendSystemParam,
  nameField: [0, 20].map((at) => nameField(`Greeting line ${at ? 2 : 1}`, at, 20, (d, ctx, before) => F.changedAt(d, before, at, 20).map((i) => F.change(ctx, 0x0f, 0, i, d[i])))),
  layout: [{ group: 'Unit' }, { group: 'MIDI' }], note: 'Live over MIDI.', ...fileOf('system'),
  sendAll: { label: 'Send to TG77', title: 'Send all system settings; the device number stays as it is', build: (d, ctx) => F.systemMsgs(ctx, d) },
  receive: (raw, d) => {
    const c = F.parseChange(raw);
    if (!c || c.group !== 0x0f || c.sub || c.param >= F.SYSTEM_SIZE) return null;
    const out = Uint8Array.from(d);
    out[c.param] = c.value;
    return out;
  },
};

// ------------------------------------------------------------------ dumps and files
const step = (label, group, kind, no, seconds) => ({
  label, group, entry: group, seconds, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.askDump(ctx, kind, F.INTERNAL, no),
  accept: (raw) => { const x = F.open(raw); return !!x && !x.add && x.id === F.idOf(kind) && (kind === 'system' || (x.from === F.INTERNAL && x.no === no)); },
});
const steps = (group, kind, n, name, seconds) => Array.from({ length: n }, (_, i) => step(name(i), group, kind, i, seconds));
function libraryItems(msgs) {
  return msgs.map((raw, i) => {
    const x = F.open(raw), msg = [raw], object = x?.kind, bank = Math.max(0, FROM.indexOf(x?.from));
    if (PLAYS.has(object)) {
      const edit = x.from === F.EDIT, at = object === 'multi' ? multiLabel(bank, x.no) : F.voiceNumber(bank, x.no);
      return { key: `${object}-${edit ? `edit${i}` : at}`, label: edit ? `Current ${NAMES[object].toLowerCase()}` : `${NAMES[object]} ${at}`, name: object === 'multi' ? F.nameOf(x.data, 0, F.MULTI_NAME) : F.nameOf(x.data), object, msgs: msg, ...(edit ? {} : { bank, slot: object === 'drum' && !bank ? x.no - DRUM_FIRST : x.no }) };
    }
    if (object === 'pan' || object === 'tuning') return { key: `${object}-${bank}-${x.no}`, label: `${NAMES[object]} ${x.no + 1}`, name: F.nameOf(x.data, object === 'pan' ? F.PAN_NAME : F.TUNING_NAME), object, msgs: msg, bank, slot: x.no };
    if (object === 'system') return { key: 'system', label: 'System', name: '', object, msgs: msg };
    return { key: `other-${i}`, label: x?.add ? 'Part for an SY99' : 'Other message', name: '', object: null, msgs: msg };
  });
}
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && ((!!F.open(raw) && !F.open(raw).add) || F.parseChange(raw)?.group !== undefined);

export default {
  coverage: 'Edits the TG77 live: voices of one, two or four AFM and AWM elements, with the six operators, 45 algorithms, filters, envelopes and the four effects; drum sets, multis, pan tables, micro tunings and the system settings; the 64 voice and 16 multi memories. Every setting is checked with its own EPROM program. Its dumps have the form an SY99 takes from the older units; how it sounds and its pauses are not known.',
  sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: false, minGap: 10, gapAfter: F.gapAfter,
  unitSetup: [{ name: 'Device Number', value: 'this editor\'s device number, or all', where: 'UTILITY, MIDI (F2), 01 Channel Set, Dev (F3)', need: 'everything this editor does.', required: true, more: 'Number 1 is SysEx device ID 0 here. off: the TG77 neither answers nor takes a change.' }],
  recognise: isOwn, isOwn,
  isRequest: (raw) => raw?.length === 31 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a && /^LM {2}8101/.test(String.fromCharCode(...raw.slice(4, 12))),
  simulate: () => tg77Simulator(),
  requests: [{ label: 'System', bytes: (ctx) => F.askDump(ctx, 'system') }, { label: 'Voice IA01', bytes: (ctx) => F.askDump(ctx, 'voice') }, { label: 'Multi I01', bytes: (ctx) => F.askDump(ctx, 'multi') }],
  fullDump: [
    step('System', 'System', 'system', 0, 0.1), ...steps('Voices', 'voice', 64, (i) => `Voice ${F.voiceNumber(0, i)}`, 0.6), ...steps('Multis', 'multi', 16, (i) => `Multi I${two(i)}`, 0.2),
    ...steps('Pan tables', 'pan', 32, (i) => `Pan table I${two(i)}`, 0.1), ...steps('Micro tunings', 'tuning', 2, (i) => `Micro tuning ${i + 1}`, 0.2),
  ],
  sendQuestion: (msgs) => {
    const l = msgs.map(F.open).filter((x) => x && (x.kind === 'voice' || x.kind === 'drum') && x.from === F.INTERNAL && !F.fits(x.data, x.no)).map((x) => F.voiceNumber(0, x.no));
    return l.length ? { title: 'Too large for this memory', text: `${l.join(', ')}: a voice with four elements or a drum set fits only ID01 to ID16. Sending it here can damage the voice after it.`, ok: 'Send anyway' } : null;
  },
  libraryItems, objects: [VOICE, DRUM, MULTI, PAN, TUNING, SYSTEM],
};
