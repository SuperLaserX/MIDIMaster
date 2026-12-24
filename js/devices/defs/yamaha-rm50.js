// Yamaha RM50 (EPROM 1.06): voices of two waves, drum kits, what each MIDI channel plays, system settings and the program change table.
// Made from its EPROM; the program inside its CPU is missing (docs/devices/yamaha-rm50.md).
import * as F from './yamaha-rm50-format.js';
import * as TR from './yamaha-rm50-translate.js';
import { rm50Simulator } from './yamaha-rm50-sim.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const GROUP = { multi: 1, kit: 2, voice: 3, system: 4, programs: 5 }, TIMEOUT = { voices: 20000, waves: 16000, kits: 30000, presets: 8000 };

// ------------------------------------------------------------------ the memory a page stands for
// The RM50 has no edit buffer: a setting goes straight into a memory. A voice or kit page stands for one memory, and the editor remembers what
// that holds: a setting is sent only while the rest of the page is the same as there. Otherwise nothing goes out until the page is stored.
const LIVE = new WeakMap(); // objectData (ctx.data) -> { voice: { bank, no, held }, kit }
const START = { voice: [F.INTERNAL, 0], kit: [1, 0] };
const SHOWN = {}; // the memory of each page shown, for the list on it (obj.target has no context of its own)
function memory(ctx, kind) {
  if (!ctx?.data) return { bank: START[kind][0], no: START[kind][1], held: null };
  let all = LIVE.get(ctx.data);
  if (!all) LIVE.set(ctx.data, all = Object.fromEntries(Object.entries(START).map(([k, [bank, no]]) => [k, { bank, no, held: null }])));
  return all[kind];
}
const holds = (ctx, kind, bank, no, d) => Object.assign(memory(ctx, kind), { bank, no, held: d ? Uint8Array.from(d) : null });
const slotName = (kind, bank, no) => (kind === 'kit' ? `${F.KIT_BANKS[bank][1]} ${no + 1}` : `${F.BANKS[bank]} ${no + 1}`);
/** True when the page is what its memory holds, but for the bytes just changed. */
const fits = (m, d, bytes = []) => !!m.held && d.every((b, i) => b === m.held[i] || bytes.includes(i));
const canHold = (kind, bank, d) => (kind === 'kit' ? bank === 1 : bank === F.INTERNAL || (F.isWhole(bank) && F.wavesFit(d)));
const NO_WAVE = 'Its wave is not a preset wave from 1 to 133: choose it there on the RM50.'; // W-S1 to W-S3 take a voice setting by setting
const waveless = (d) => { const x = Uint8Array.from(d); for (const n of [0, 1]) { x[F.waveAt(n)] = 0; x[F.waveAt(n) + 1] &= 63; } return x; };
/** A whole voice or kit into a memory: a dump where there is one for it, else setting by setting. */
const wholeOf = (ctx, kind, bank, no, d) => (kind === 'kit' || bank === F.INTERNAL ? [F.dumpMsg(ctx, kind, no, d)] : F.isPresetCopy(bank) ? F.VOICE_PARAMS.filter((p) => p.group === 'Settings').flatMap((p) => F.settingMsgs(ctx, p, d, 3, bank, no)) : F.voiceAsSettings(ctx, bank, no, d));
const live = (kind) => (p, _v, d, ctx) => {
  const m = memory(ctx, kind), bytes = F.coversOf(p);
  if (!fits(m, d, bytes) || (kind === 'voice' && F.isPresetCopy(m.bank) && p.group !== 'Settings')) return null;
  if (p.whole?.(d) && m.bank !== F.INTERNAL) return null;
  const out = p.whole?.(d) ? wholeOf(ctx, kind, m.bank, m.no, d) : F.settingMsgs(ctx, p, d, GROUP[kind], m.bank, m.no);
  m.held = Uint8Array.from(d);
  return out;
};
const warning = (kind) => (ctx) => {
  const m = memory(ctx, kind), d = ctx?.data?.[kind];
  if (m.held && (!d || fits(m, d))) return null;
  const where = slotName(kind, m.bank, m.no);
  return m.held ? `This page is not what ${where} holds, so changes are not sent. ${canHold(kind, m.bank, d) ? `Send to RM50 puts it into ${where}, Store into another memory.` : 'Store it into a memory.'}` : `Changes are sent once ${where} has been read, or the page stored.`;
};

// ------------------------------------------------------------------ reading
async function read(api, kind, bank = 0, no = 0) {
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, kind, bank, no)), { match: (_m, raw) => { const x = F.parseDump(raw); return x?.kind === kind && (x.no === undefined || x.no === no); }, timeout: TIMEOUT[kind] ?? 4000 });
  return F.parseDump(r.raw ?? r).data;
}
const fetchMemory = (kind) => async (api) => { const m = memory(api.ctx, kind), { bank, no } = m; const d = await read(api, kind, bank, no); holds(api.ctx, kind, bank, no, d); return d; };
const writable = (kind) => (kind === 'kit' ? (bank) => bank === 1 : (bank) => F.isWhole(bank));
const target = (kind) => ({
  label: 'Memory', title: 'The memory this page reads and changes', options: (ctx) => {
    const m = memory(ctx, kind), names = ctx?.names?.[kind], [bank] = START[kind], text = (b, i) => `${slotName(kind, b, i)} ${String(names?.get?.(`${b}:${i}`) ?? (kind === 'voice' ? F.presetNames(b)?.[i] : null) ?? '')}`.trim();
    SHOWN[kind] = m;
    return [...(m.bank === bank ? [] : [[`${m.bank}:${m.no}`, text(m.bank, m.no)]]), ...each(kind === 'kit' ? F.KITS : F.COUNTS[bank], (i) => [`${bank}:${i}`, text(bank, i)])];
  },
  value: () => { const m = SHOWN[kind]; return m ? `${m.bank}:${m.no}` : START[kind].join(':'); },
  set: (v) => { const [bank, no] = String(v).split(':').map(Number); if (SHOWN[kind]) Object.assign(SHOWN[kind], { bank, no, held: null }); },
});
const slots = (kind, banks, count, more) => ({
  banks, count, slotLabel: (bank, i) => slotName(kind, bank, i), name: F.nameOf(kind), writable: writable(kind),
  fetch: async (api, bank, i) => { const d = await read(api, kind, bank, i); if (writable(kind)(bank) || (kind === 'voice' && F.isPresetCopy(bank))) holds(api.ctx, kind, bank, i, d); return d; },
  store: (bank, i, ctx, d) => {
    const m = memory(ctx, kind), held = canHold(kind, bank, d) ? d : null;
    if (ctx?.data?.[kind] && same(ctx.data[kind], d)) holds(ctx, kind, bank, i, held); else if (m.bank === bank && m.no === i) m.held = held && Uint8Array.from(held);
    return wholeOf(ctx, kind, bank, i, d);
  },
  ...(kind === 'voice' ? { storeQuestion: (bank, i, _ctx, d) => `Store the editor contents into ${slotName(kind, bank, i)}? This replaces what is there.${canHold(kind, bank, d) ? '' : ` ${NO_WAVE}`}` } : {}),
  stored: async (api, bank, i, d) => { const got = await read(api, kind, bank, i); return canHold(kind, bank, d) ? same(got, d) : same(waveless(got), waveless(d)); }, ...more,
});
/** All names of a bank from one dump. */
const scan = (kindOf) => async (api, bank, onName) => {
  const x = { kind: kindOf(bank) }; x.data = await read(api, x.kind);
  for (const it of F.itemsOf(x)) onName(it, F.nameOf(x.kind === 'kits' ? 'kit' : 'voice')(it.data));
};
const fileOf = (kind) => ({
  toSyx: (d, ctx) => F.dumpMsg(ctx, kind, F.SIZE[kind] && START[kind] ? (memory(ctx, kind).bank === START[kind][0] ? memory(ctx, kind).no : 0) : 0, d),
  fromSyx: (msgs) => { for (const x of msgs.map(F.parseDump)) { if (x?.kind === kind) return Uint8Array.from(x.data); if (x && ((kind === 'voice' && (x.kind === 'voices' || x.kind === 'waves')) || (kind === 'kit' && x.kind === 'kits'))) return Uint8Array.from(F.itemsOf(x)[0].data); } return null; },
});
const receive = (kind) => (raw) => { const x = F.parseDump(raw); return x?.kind === kind ? Uint8Array.from(x.data) : null; };
const CHARS = each(94, (i) => String.fromCharCode(32 + i)).filter((c) => c !== '\\').join('');
const nameField = (kind, length) => ({
  length, label: `${kind === 'kit' ? 'Kit' : 'Voice'} name`, chars: CHARS, get: F.nameOf(kind), set: F.setName(kind), help: `${length} characters: letters, digits, signs and spaces.`,
  send: (d, ctx, before) => {
    const m = memory(ctx, kind), at = kind === 'kit' ? 0 : 9;
    if (!fits(m, d, each(length, (i) => at + i)) || !writable(kind)(m.bank)) return null;
    m.held = Uint8Array.from(d);
    return F.nameChanges(ctx, kind, m.bank, m.no, d, before);
  },
});
const sendAll = (kind) => ({
  label: 'Send to RM50', title: 'Put this page into the memory chosen on it', question: (d, ctx) => { const m = memory(ctx, kind); return `Put this page into ${slotName(kind, m.bank, m.no)}? ${kind === 'voice' && F.isPresetCopy(m.bank) ? 'Only its six settings can be changed there.' : `This replaces what is there.${canHold(kind, m.bank, d) ? '' : ` ${NO_WAVE}`}`}`; },
  build: (d, ctx) => {
    const m = memory(ctx, kind), part = kind === 'voice' && F.isPresetCopy(m.bank);
    if (!part) m.held = canHold(kind, m.bank, d) ? Uint8Array.from(d) : null; else if (m.held) m.held.set(d.subarray(0, 6));
    return wholeOf(ctx, kind, m.bank, m.no, d);
  },
});

// ------------------------------------------------------------------ pages
const fixed = (ctx) => !!ctx?.data && F.isPresetCopy(memory(ctx, 'voice').bank);
/** Of I-BD to I-SE only the six settings can be changed. */
const VOICE_PARAMS = F.VOICE_PARAMS.map((p) => (p.group === 'Settings' ? p : { ...p, dynamic: (d, ctx) => ({ ...(p.dynamic?.(d, ctx) ?? {}), ...(fixed(ctx) ? { readOnly: true } : {}) }) }));
const VOICE_LIST = F.BANKS.map((n, i) => [i, n]).filter(([i]) => i < 13 || (i >= F.WAVE_BANK && i < F.OFF));
const VOICE = {
  key: 'voice', page: 'Voices', icon: '♪', label: 'Voice', size: F.SIZE.voice, autoLoad: true, cols: 3, init: F.INIT.voice, fetch: fetchMemory('voice'), target: target('voice'), warning: warning('voice'),
  params: VOICE_PARAMS, sendParam: live('voice'), sections: F.VOICE_SECTIONS, sectionLabel: 'Page', name: F.nameOf('voice'), setName: F.setName('voice'), nameField: nameField('voice', 8),
  groupInfo: { Settings: { envelope: false, note: 'Added to both waves.' }, Pitch: { envelope: false, note: 'The EG moves from its level to the pitch.' }, Envelope: { envelope: false }, Filter: { envelope: false }, Velocity: { note: 'How far the velocity moves each.' }, Delay: { envelope: false, note: 'Repeats of the wave after the note.' } },
  note: 'A change goes straight into the memory chosen: the RM50 has no edit buffer. I-BD to I-SE are the presets with six settings of your own; I-MX and W-S1 to W-S3 hold whole voices.', sendAll: sendAll('voice'), ...fileOf('voice'),
  slots: slots('voice', VOICE_LIST, (bank) => F.COUNTS[bank], {
    label: 'Voice', names: F.presetNames, namesOnOpen: (bank) => bank === F.INTERNAL || bank >= F.WAVE_BANK,
    scanBank: async (api, bank, onName) => scan((b) => (b === F.INTERNAL ? 'voices' : 'waves'))(api, bank, (it, name) => { if (it.bank === bank) onName(it.no, name); }),
    note: (bank) => (F.isPresetCopy(bank) ? 'The preset voices with settings of your own: volume, pan, pitch, decay, filter, balance.' : bank < 6 ? 'Presets: Edit reads one into this page, Store keeps it in I-MX.' : 'Edit reads a memory into this page; its changes then go there.'),
  }),
  toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
};
const KIT = {
  key: 'kit', page: 'Kits', icon: '◎', label: 'Kit', size: F.SIZE.kit, init: F.INIT.kit, fetch: fetchMemory('kit'), target: target('kit'), warning: warning('kit'), namesFrom: ['voice'],
  params: F.KIT_PARAMS, sendParam: live('kit'), sections: F.KIT_SECTIONS, sectionLabel: 'Page', kit: F.DRUM_KIT, name: F.nameOf('kit'), setName: F.setName('kit'), nameField: nameField('kit', 10),
  groupInfo: { 'Trigger notes': { note: 'The key each trigger input plays with this kit.' } }, note: 'A change goes straight into the memory chosen: the RM50 has no edit buffer.', sendAll: sendAll('kit'), ...fileOf('kit'),
  slots: slots('kit', F.KIT_BANKS.slice(0, 2), F.KITS, {
    label: 'Kit', names: (bank) => (bank === 0 ? F.kitChoices(null, 0).map(([, t]) => t.replace(/^\d+ /, '')) : null), scanBank: (api, bank, onName) => scan(() => 'kits')(api, bank, (it, name) => onName(it.no, name)),
    note: (bank) => (bank ? 'Edit reads a kit into this page; its changes then go there.' : 'Presets: Edit reads one into this page, Store keeps it in Internal.'),
  }),
  toCommon: TR.kitToCommon, fromCommon: TR.kitFromCommon,
};
const direct = (kind) => (p, _v, d, ctx) => (p.readOnly ? null : F.settingMsgs(ctx, p, d, GROUP[kind]));
const columns = [['Plays'], ['Bank'], ['Sound', 'patch'], ['Attenuation'], ['Bend Range']].map(([label, role]) => ({ label, params: [label], ...(role ? { role } : {}) }));
const MULTI = {
  key: 'multi', page: 'Channel setup', icon: '≡', label: 'Channel setup', size: F.SIZE.multi, autoLoad: true, init: F.INIT.multi, fetch: (api) => read(api, 'multi'), namesFrom: ['voice', 'kit'],
  params: F.MULTI_PARAMS, sendParam: direct('multi'), sections: F.MULTI_SECTIONS, sectionLabel: 'Channel', receive: receive('multi'), ...fileOf('multi'), note: 'Live over MIDI. A channel plays a kit, or one voice over the whole keyboard.',
  sendAll: { label: 'Send to RM50', title: 'Send all 16 channels', build: (d, ctx) => [F.dumpMsg(ctx, 'multi', 0, d)] },
  multi: { label: 'Channels', count: F.CHANNELS, on: (i, d) => F.modeOf(d, i) !== 2, section: (i) => `c${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns, note: 'Row 1 plays MIDI channel 1, row 2 channel 2, and so on.' },
  toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
};
const SYSTEM_READ = new WeakMap(); // objectData -> the device number the unit has
const readSystem = async (api) => { const d = await read(api, 'system'); if (api.ctx?.data) SYSTEM_READ.set(api.ctx.data, d[F.SYS.device]); return d; };
const SYSTEM = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SIZE.system, mainlib: false, init: F.INIT.system, fetch: readSystem, params: F.SYSTEM_PARAMS, sendParam: direct('system'), sections: F.SYSTEM_SECTIONS, sectionLabel: 'Page',
  groupInfo: { 'Program changes': { note: 'table: the Programs page says what each program chooses.' }, Controllers: { note: 'The controller that moves each.' }, 'Remote switches': { note: 'Notes that press the keys of the RM50.' } }, note: 'Live over MIDI. The macros of the RM50\'s MACRO key are kept, not shown.', receive: receive('system'), ...fileOf('system'),
  sendAll: { label: 'Send to RM50', title: 'Send all system settings; the device number stays as it is', build: (d, ctx) => { const own = Uint8Array.from(d); own[F.SYS.device] = SYSTEM_READ.get(ctx?.data) ?? (ctx?.deviceId ?? 0) + 1; return [F.dumpMsg(ctx, 'system', 0, own)]; } },
};
const PROGRAMS = {
  key: 'programs', page: 'Programs', icon: '⇄', label: 'Program change table', size: F.SIZE.programs, mainlib: false, init: F.INIT.programs, fetch: (api) => read(api, 'programs'), namesFrom: ['voice', 'kit'], params: F.PROGRAM_PARAMS, sendParam: direct('programs'),
  sections: F.PROGRAM_SECTIONS, sectionLabel: 'Programs', note: 'What a program change chooses on a channel whose Program changes are set to table (System page).', receive: receive('programs'), ...fileOf('programs'),
  sendAll: { label: 'Send to RM50', title: 'Send the whole table', build: (d, ctx) => [F.dumpMsg(ctx, 'programs', 0, d)] },
};

// ------------------------------------------------------------------ dumps and files
const step = (label, kind, seconds) => ({ label, group: label, entry: label, seconds, expect: 1, retry: 1, timeout: TIMEOUT[kind] ?? 4000, bytes: (ctx) => F.askDump(ctx, kind), accept: (raw) => F.parseDump(raw)?.kind === kind });
const LABEL = { voice: 'Voice', kit: 'Kit', multi: 'MIDI channels', system: 'System', programs: 'Program change table', presets: 'Settings of I-BD to I-SE' };
function libraryItems(msgs, ctx) {
  return msgs.flatMap((m, i) => {
    const x = F.parseDump(m);
    if (!x) return [{ key: `other-${i}`, label: 'Other message', name: '', object: null, msgs: [m] }];
    if (x.kind === 'voices' || x.kind === 'waves' || x.kind === 'kits') {
      const object = x.kind === 'kits' ? 'kit' : 'voice';
      return F.itemsOf(x).map((it) => ({ key: `${object}-${it.bank}-${it.no}`, label: `${LABEL[object]} ${slotName(object, it.bank, it.no)}`, name: F.nameOf(object)(it.data), object, msgs: [Uint8Array.from(F.dumpMsg(ctx ?? { deviceId: m[2] & 15 }, object, it.no, it.data))], bank: it.bank, slot: it.no }));
    }
    if (x.kind === 'voice' || x.kind === 'kit') { const bank = START[x.kind][0]; return [{ key: `${x.kind}-${bank}-${x.no}`, label: `${LABEL[x.kind]} ${slotName(x.kind, bank, x.no)}`, name: F.nameOf(x.kind)(x.data), object: x.kind, msgs: [m], bank, slot: x.no }]; }
    return [{ key: x.kind, label: LABEL[x.kind], name: '', object: x.kind === 'presets' ? null : x.kind, msgs: [m] }];
  });
}
const isOwn = (raw) => !!F.parseDump(raw);

export default {
  coverage: 'Edits the RM50 live: the voices of I-MX and W-S1 to W-S3 with both waves, the six settings of the preset copies I-BD to I-SE, all 64 kits with two voices a key, what each MIDI channel plays, triggers, click, controllers and the program change table. Not its macros or samples. Checked with its own EPROM program; how it sounds, its program changes and its pauses could not be.',
  sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: false, minGap: 6, gapAfter: F.gapAfter,
  speedTest: { only: true }, // a setting changes a memory, not an edit buffer
  unitSetup: [{ name: 'Device Number', value: 'this editor\'s device number, or all', where: 'UTILITY, UTL/MIDI, Device number', need: 'everything this editor does.', required: true, more: 'Number 1 is SysEx device ID 0 here. off (as after a factory set): the RM50 neither answers nor takes a change.' }],
  recognise: isOwn, isOwn, isRequest: (raw) => !!F.parseAsk(raw), simulate: () => rm50Simulator(),
  requests: [
    { label: 'System', bytes: (ctx) => F.askDump(ctx, 'system') }, { label: 'MIDI channels', bytes: (ctx) => F.askDump(ctx, 'multi') }, { label: 'Program change table', bytes: (ctx) => F.askDump(ctx, 'programs') },
    { label: 'Voice I-MX 1', bytes: (ctx) => F.askDump(ctx, 'voice', F.INTERNAL, 0) }, { label: 'Kit Internal 1', bytes: (ctx) => F.askDump(ctx, 'kit', 1, 0) },
  ],
  fullDump: [step('System', 'system', 0.7), step('Program change table', 'programs', 0.4), step('MIDI channels', 'multi', 0.3), step('Kits', 'kits', 9.5), step('Voices I-MX', 'voices', 6.5), step('Voices W-S1 - W-S3', 'waves', 5), step('Settings of I-BD to I-SE', 'presets', 2.2)],
  libraryItems, objects: [VOICE, KIT, MULTI, SYSTEM, PROGRAMS],
};
