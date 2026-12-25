// Yamaha SY99 (OS 1.57): voices of one, two or four AFM (six-operator FM) and AWM (sampled) elements, drum sets, multis, pan tables, micro
// tunings and the system settings, live over MIDI (docs/devices/yamaha-sy99.md).
import * as F from './yamaha-sy99-format.js';
import * as D from './yamaha-sy99-data.js';
import * as TR from './yamaha-sy99-translate.js';
import { sy99Simulator } from './yamaha-sy99-sim.js';
import { samplesPage } from './yamaha-sy99-samples.js';
import { loadObject } from '../generic/objects.js';
import { algorithmSvg, algorithmTile } from './yamaha-dx-draw.js';

const TIMEOUT = 2500, NAMES = { voice: 'Voice', drum: 'Drum set', multi: 'Multi', pan: 'Pan table', tuning: 'Micro tuning', system: 'System' };
const same = (a, b) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);
const TWO = (kind) => kind === 'voice' || kind === 'drum' || kind === 'multi';

// ------------------------------------------------------------------ what plays on the unit: a voice, a drum set or a multi
// Its messages for a setting reach only what plays, and it never sends what plays: the editor remembers what it chose or sent, and sends a
// page's whole contents first when that is not what plays.
const STATE = new WeakMap(); // objectData (ctx.data) -> { plays, half, tables }
const state = (ctx) => { const k = ctx?.data ?? ctx ?? {}; if (!STATE.has(k)) STATE.set(k, { plays: null, at: {}, tables: {} }); return STATE.get(k); };
/** A page's whole contents to what plays: the unit goes to its voice or multi mode first. */
const whole = (kind) => (d, ctx) => { const s = state(ctx), go = s.plays === kind ? [] : F.go(ctx, kind); s.plays = kind; return [...go, ...F.dumpMsgs(ctx, kind, F.EDIT, 0, d)]; };
const live = (kind, send) => (p, v, d, ctx) => (state(ctx).plays === kind && p.key !== 'mode' ? send(p, v, d, ctx) : whole(kind)(d, ctx));

// ------------------------------------------------------------------ reading
async function read(api, kind, from = F.INTERNAL, no = 0) {
  const id = { voice: 'VC', drum: 'VC', multi: 'MU', pan: 'PN', tuning: 'MT', system: 'SY' }[kind], n = TWO(kind) ? 2 : 1;
  const mine = (_m, raw) => { const x = F.parseMsg(raw); return !!x && x.id === id && (kind === 'system' || (x.from === from && x.no === no)); };
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, kind, from, no)), { collect: mine, match: () => false, complete: (l) => l.length >= n, quiet: 1500, resolveOnQuiet: true, timeout: TIMEOUT });
  const x = F.things(r.messages.map((m) => m.raw ?? m))[0];
  if (!x?.kind) throw new Error(`The ${NAMES[kind].toLowerCase()} came in a form this editor does not know`);
  return x;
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
const FROM = [F.INTERNAL, F.PRESET1, F.PRESET2], BANK_KEYS = [F.KEY.internal, F.KEY.preset1, F.KEY.preset2];
/** A voice or a multi by the unit's own buttons (its program changes only reach the bank in use). */
function choose(kind, bank, no, ctx) {
  const multi = kind === 'multi', s = state(ctx);
  s.plays = kind;
  s.at[kind] = [bank, no];
  return [...F.go(ctx, kind), ...[BANK_KEYS[bank], ...(multi ? [] : [F.KEY.bank + (no >> 4)]), F.KEY.number + (no & 15)].flatMap((k) => F.key(ctx, k))];
}
/** The memory chosen last here (the first one at the start): the unit doesn't send the sound that plays. */
const fetchChosen = (kind, first) => async (api) => {
  opened(api);
  const s = state(api.ctx), [bank, no] = s.at[kind] ?? [0, first], x = await read(api, kind, FROM[bank], no);
  if (x.kind === kind) return x.data;
  api.toast?.(`${F.voiceNumber(bank, no)} holds a ${NAMES[x.kind].toLowerCase()}: see its page.`, 'info', 5000);
  return Uint8Array.from(api.data);
};
/** What the unit sends when a setting is moved on its panel, or a dump of what plays. */
const receive = (kind) => (raw, d, ctx) => {
  const s = state(ctx), m = F.parseMsg(raw);
  if (m) {
    if (!TWO(kind) || m.from !== F.EDIT) return null;
    if (!m.add) { s.half ??= {}; s.half[kind] = raw; return null; }
    const x = s.half?.[kind] ? F.things([s.half[kind], raw])[0] : null;
    if (x?.kind !== kind || x.older) return null;
    s.plays = kind;
    return Uint8Array.from(x.data);
  }
  const c = F.parseChange(raw);
  if (!c || c.group === undefined || s.plays !== kind) return null;
  const at = F.AT[kind](c, d);
  if (at < 0) return null;
  const out = Uint8Array.from(d);
  F.putByte(kind, out, at, c.value);
  return out;
};
const fileOf = (kind) => ({
  toSyx: (d, ctx) => F.dumpMsgs(ctx, kind, F.INTERNAL, TWO(kind) && kind !== 'multi' && !F.fits(d, 0) ? F.LARGE_FROM : 0, d),
  fromSyx: (msgs) => { const x = F.things(msgs).find((m) => m.kind === kind); return x ? Uint8Array.from(x.data) : null; },
});
const nameChars = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const nameField = (label, at, length, send) => ({ length, label, chars: nameChars, get: (d) => F.nameOf(d, at, length), set: (d, s) => F.setName(d, s, at, length), help: `${length} characters: letters, digits, signs and spaces.`, ...(send ? { send } : {}) });
const nameLive = (kind, at, n) => (d, ctx, before) => (state(ctx).plays === kind ? F.changedAt(d, before, at, n).map((i) => F.byteMsg(ctx, kind, d, i)) : whole(kind)(d, ctx));

const label2 = (i) => String(i + 1).padStart(2, '0');
/** The memories of an object: internal ones (written) and presets. */
const slots = (kind, { banks, count, first = () => 0, names, slotLabel, nameAt = 1, nameLen = F.NAME_LEN, page, play = false, note }) => ({
  label: NAMES[kind], banks, count, slotLabel, name: (d) => F.nameOf(d, nameAt, nameLen), writable: (bank) => bank === 0, names: (bank) => names?.[bank] ?? null,
  fetch: async (api, bank, i) => {
    const x = await read(api, kind, FROM[bank], first(bank) + i);
    if (x.kind !== kind) throw new Error(`${slotLabel(bank, i)} holds a ${NAMES[x.kind].toLowerCase()}`);
    track(api.ctx, kind, bank ? null : i, x.data);
    return x.data;
  },
  ...(play ? { recall: (bank, i, ctx) => { readAgain(ctx, page()); return choose(kind, bank, first(bank) + i, ctx); } } : {}),
  ...(kind === 'voice' ? { storeQuestion: (_bank, i, _ctx, d) => (F.fits(d, i) ? null : `${slotLabel(0, i)} cannot hold a voice with four elements: only ID01 to ID16 do. Nothing will be stored.`) } : {}),
  store: (_bank, i, ctx, d) => { if (kind === 'voice' && !F.fits(d, i)) return []; track(ctx, kind, i, d); return [F.protectOff(ctx), ...F.dumpMsgs(ctx, kind, F.INTERNAL, first(0) + i, d)]; },
  stored: async (api, _bank, i, d) => { const x = await read(api, kind, F.INTERNAL, first(0) + i); const held = (b) => F.dumpMsgs(null, kind, 0, 0, b).flat(); return x.kind === kind && same(held(x.data), held(d)); },
  note: () => note ?? 'Edit reads a memory into this page. Play selects it on the unit and reads it from there. Store switches the unit\'s Bulk Protect off.',
});
// ---- pan tables and micro tunings: a change goes straight into the unit's table while the page shows what that table holds
const track = (ctx, kind, no, d) => { if (!TWO(kind)) state(ctx).tables[kind] = no === null ? null : { no, d: Uint8Array.from(d) }; };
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
const bipolar = envelope(...SIX, (k) => ({ start: k('Level 0'), sustain: 3, bipolar: true }));
const operatorEg = envelope(...SIX, (k) => ({ start: k('Level 0'), sustain: 3 }));
const pitchEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Release Rate'], ['Level 1', 'Level 2', 'Level 3', 'Release Level'], (k) => ({ start: k('Level 0'), sustain: 2, bipolar: true }));
function ampEg(ps, d) {
  const six = operatorEg(ps);
  if (six) return six;
  const at = ps[0].offset - 0x4f, k = (n) => ps.find((p) => p.label === n)?.key, r1 = ps.find((p) => p.offset === at + 0x50)?.key;
  return r1 && k('Rate 2') ? { rates: [r1, k('Rate 2'), k('Rate 3'), k('Rate 4'), k('Release Rate')], levels: [1, k('Level 2'), k('Level 3'), 0, 0], start: d[at + 0x4f] === 1 ? 1 : 0, sustain: 3 } : false;
}
const opLevel = (e) => (d, op) => d[F.opAt(e, op) + 0x1b] / 127;
const ALG_NOTE = 'Boxes at the bottom sound, the others modulate the operator below them. Shading: the operators\' levels.';
const gallery = (e) => ({
  key: `algorithm${e + 1}`, page: `Element ${e + 1} Algorithm`, icon: '⋔', param: `a${e + 1}_alg`, note: ALG_NOTE, after: `el${e + 1}`, shown: (d) => F.kinds(d)[e] === 'F',
  label: (v) => `Algorithm ${v + 1}`, draw: ({ value, data }) => algorithmTile(F.ALGORITHMS[value], { level: (op) => opLevel(e)(data, op) }),
});
const FX_NOTE = 'A new type starts with settings of its own.', SCALE_NOTE = 'An offset at each of four notes, a line between them.';
const GROUPS = ['Voice', 'Drum set', 'Controllers', 'Effect mode', 'Effect 1', 'Effect 2', 'Effect control', ...[1, 2, 3, 4].map((n) => `Element ${n} algorithm`), 'Wave', 'Oscillator', 'Output', 'Modulation inputs', 'Mix', 'Effect sends', 'Limits', 'Amplitude EG', 'LFO', 'Sub LFO', 'Sensitivity', 'Pitch EG', 'Level scaling', 'Filter 1', 'Filter 1 EG', 'Filter 2', 'Filter 2 EG', 'Both filters', 'Filter 1 level scaling', 'Filter 2 level scaling'];

export function sy99Unit(U) {
  const model = U.model, send = (kind) => ({ label: `Send to ${model}`, title: `Send this page to what plays now on the ${model}; no memory is changed`, build: whole(kind) });
  const groupInfo = {
    'Effect 1': { note: FX_NOTE }, 'Effect 2': { note: FX_NOTE }, 'Amplitude EG': { envelope: ampEg }, 'Pitch EG': { envelope: pitchEg }, 'Filter 1 EG': { envelope: bipolar }, 'Filter 2 EG': { envelope: bipolar },
    'Level scaling': { note: SCALE_NOTE }, 'Filter 1 level scaling': { note: SCALE_NOTE }, 'Filter 2 level scaling': { note: SCALE_NOTE }, Controllers: { note: 'Which controller does what, and how far it goes.' },
    ...Object.fromEntries([0, 1, 2, 3].map((e) => [`Element ${e + 1} algorithm`, { draw: ({ data }) => { const n = data[F.afmAt(e) + F.COMMON5]; return algorithmSvg(F.ALGORITHMS[n], { number: n + 1, level: (op) => opLevel(e)(data, op) }); } }])),
  };
  const VOICE = {
    key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.VOICE_SIZE, autoLoad: true, cols: 3, init: F.voiceInit, fetch: fetchChosen('voice', 0),
    params: F.VOICE_PARAMS, sendParam: live('voice', F.sendVoiceParam), sections: F.VOICE_SECTIONS, sectionLabel: 'Page', galleries: [0, 1, 2, 3].map(gallery),
    layout: GROUPS.map((group) => (group === 'Controllers' ? { group, wide: true, rows: F.CONTROL_ROWS.map(([label, at]) => ({ label, keys: [`c${at}`, `c${at}r`] })) } : { group })), groupInfo,
    name: F.nameOf, setName: F.setName, nameField: nameField('Voice name', 1, 10, nameLive('voice', 1, 10)),
    note: `Live over MIDI. The ${model} does not send the sound that plays: Get reads the memory selected last on this page. Four-element voices are stored only in ID01 to ID16.`, sendAll: send('voice'), ...fileOf('voice'), receive: receive('voice'),
    slots: slots('voice', { banks: F.BANKS, count: 64, names: [null, ...D.PRESET_VOICES], slotLabel: F.voiceNumber, page: () => VOICE, play: true }),
    toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
  };
  // the unit keeps drum sets in internal D01-D16; its own are P1-D14 to P1-D16
  const drumFirst = (bank) => (bank ? 61 : 48);
  const DRUM = {
    key: 'drum', page: 'Drum set', icon: '◎', label: 'Drum set', size: F.DRUM_SIZE, init: F.drumInit, fetch: fetchChosen('drum', 61),
    params: F.DRUM_PARAMS, sendParam: live('drum', F.sendDrumParam), sections: F.DRUM_SECTIONS, sectionLabel: 'Page', groupInfo: { 'Effect 1': { note: FX_NOTE }, 'Effect 2': { note: FX_NOTE } }, kit: F.drumKit(),
    name: F.nameOf, setName: F.setName, nameField: nameField('Drum set name', 1, 10, nameLive('drum', 1, 10)),
    note: 'Live over MIDI. The unit takes drum sets only in the internal voices D01-D16.', sendAll: send('drum'), ...fileOf('drum'), receive: receive('drum'),
    slots: slots('drum', { banks: F.BANKS.slice(0, 2), count: (bank) => (bank ? 3 : 16), first: drumFirst, names: [null, D.PRESET_VOICES[0].slice(61)], slotLabel: (b, i) => F.voiceNumber(b, drumFirst(b) + i), page: () => DRUM, play: true }),
    toCommon: TR.drumToCommon, fromCommon: TR.drumFromCommon,
  };
  const columns = [['On', 'on'], ['Bank'], ['Voice', 'patch'], ['Volume'], ['Tune'], ['Note Shift'], ['Pan'], ['Output'], ['Sends from'], ['Send 1'], ['Send 2'], ['Send 3'], ['Send 4'], ['Send Level']].map(([label, role]) => ({ label, params: [label], ...(role ? { role } : {}) }));
  const MULTI = {
    key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: F.MULTI_SIZE, init: F.multiInit, fetch: fetchChosen('multi', 0),
    params: F.MULTI_PARAMS, sendParam: live('multi', F.sendMultiParam), sections: F.MULTI_SECTIONS, sectionLabel: 'Page', namesFrom: ['voice', 'drum'], groupInfo: { 'Effect 1': { note: FX_NOTE }, 'Effect 2': { note: FX_NOTE } },
    name: (d) => F.nameOf(d, 0, F.MULTI_NAME), setName: (d, s) => F.setName(d, s, 0, F.MULTI_NAME), nameField: nameField('Multi name', 0, F.MULTI_NAME, nameLive('multi', 0, F.MULTI_NAME)),
    note: 'Live over MIDI: a change here switches the unit to its Multi mode. Store keeps the multi.', sendAll: send('multi'), ...fileOf('multi'), receive: receive('multi'),
    multi: { label: 'Channels', count: 16, section: (i) => `p${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns, note: 'Part 1 plays MIDI channel 1, part 2 channel 2, and so on.' },
    slots: slots('multi', { banks: F.BANKS.slice(0, 2), count: 16, names: [null, D.PRESET_MULTIS], slotLabel: (b, i) => `${b ? 'P' : 'I'}${label2(i)}`, nameAt: 0, nameLen: F.MULTI_NAME, page: () => MULTI, play: true }),
    toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
  };
  const table = (kind, { params, msg, init, size, nameAt, count, presets, more }) => {
    const T = {
      key: kind, page: `${NAMES[kind]}s`, label: NAMES[kind], size, init, params, mainlib: false,
      fetch: async (api) => { const no = state(api.ctx).tables[kind]?.no ?? 0, x = await read(api, kind, F.INTERNAL, no); track(api.ctx, kind, no, x.data); return x.data; },
      sendParam: (p, _v, d, ctx) => tableChange(kind, msg, d, ctx, kind === 'tuning' ? [p.offset, p.offset + 1] : [p.offset]),
      name: (d) => F.nameOf(d, nameAt), setName: (d, s) => F.setName(d, s, nameAt), nameField: nameField(`${NAMES[kind]} name`, nameAt, 10, (d, ctx, before) => tableChange(kind, msg, d, ctx, F.changedAt(d, before, nameAt, 10))),
      note: TABLE_NOTE, warning: (ctx) => (state(ctx).tables[kind] ? null : 'No internal table of the unit is on this page: changes stay here until you store them.'), ...fileOf(kind),
      receive: (raw, d, ctx) => {
        const c = F.parseChange(raw), t = state(ctx).tables[kind];
        if (!c || !t || c.group !== (kind === 'pan' ? 0x0a : 0x0b) || c.sub !== t.no || c.param >= size) return null;
        const out = Uint8Array.from(d);
        if (kind === 'tuning' && c.param < F.TUNING_NAME) { out[c.param & ~1] = c.value >> 7; out[c.param | 1] = c.value & 127; } else out[c.param] = c.value;
        t.d = Uint8Array.from(out);
        return out;
      },
      slots: slots(kind, { banks: presets ? F.BANKS.slice(0, 2) : F.BANKS.slice(0, 1), count: (bank) => (bank ? 64 : count), names: [null, presets], slotLabel: (b, i) => (presets ? `${b ? 'P' : 'I'}${label2(i)}` : `User ${i + 1}`), nameAt, page: () => T, note: TABLE_NOTE }),
      ...more,
    };
    return T;
  };
  const PAN = table('pan', { params: F.PAN_PARAMS, msg: F.panMsg, init: F.panInit, size: F.PAN_SIZE, nameAt: F.PAN_NAME, count: 32, presets: D.PANS, more: { icon: '↔', groupInfo: { 'Pan EG': { envelope: bipolar } } } });
  const TUNING = table('tuning', { params: F.TUNING_PARAMS, msg: F.tuningMsg, init: F.tuningInit, size: F.TUNING_SIZE, nameAt: F.TUNING_NAME, count: 2, presets: null, more: { icon: '♯', sections: F.TUNING_SECTIONS, sectionLabel: 'Keys' } });
  const SYSTEM = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SYSTEM_SIZE, autoLoad: true, mainlib: false,
    init: F.systemInit, fetch: async (api) => (await read(api, 'system')).data, params: F.systemParams(false), sendParam: F.sendSystemParam,
    nameField: [0, 20].map((at) => nameField(`Greeting line ${at ? 2 : 1}`, at, 20, (d, ctx, before) => F.changedAt(d, before, at, 20).map((i) => F.change(ctx, 0x0f, 0, i, d[i])))),
    layout: [{ group: 'Unit' }, { group: 'MIDI' }], note: 'Live over MIDI.', toSyx: (d, ctx) => F.dumpMsgs(ctx, 'system', F.INTERNAL, 0, d), fromSyx: fileOf('system').fromSyx,
    sendAll: { label: `Send to ${model}`, title: 'Send all system settings; the device number stays as it is', build: (d, ctx) => [F.protectOff(ctx), ...F.dumpMsgs(ctx, 'system', F.INTERNAL, 0, F.systemToSend(d, ctx))] },
    receive: (raw, d) => {
      const c = F.parseChange(raw);
      if (!c || (c.tune === undefined && (c.group !== 0x0f || c.param >= F.SYSTEM_SIZE))) return null;
      const out = Uint8Array.from(d);
      if (c.tune !== undefined) out[0x29] = c.tune; else out[c.param] = c.value;
      return out;
    },
  };

  // ---------------------------------------------------------------- dumps and files
  const step = (label, group, kind, no, seconds) => {
    const n = TWO(kind) ? 2 : 1, id = { voice: 'VC', multi: 'MU', pan: 'PN', tuning: 'MT', system: 'SY' }[kind];
    return { label, group, entry: group, seconds, expect: n, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.askDump(ctx, kind, F.INTERNAL, no), accept: (raw) => { const x = F.parseMsg(raw); return !!x && x.id === id && (kind === 'system' || (x.from === F.INTERNAL && x.no === no)); } };
  };
  const steps = (group, kind, n, name, seconds) => Array.from({ length: n }, (_, i) => step(name(i), group, kind, i, seconds));
  function libraryItems(msgs) {
    return F.things(msgs).map((x, i) => {
      const object = x.kind, edit = x.from === F.EDIT, bank = Math.max(0, FROM.indexOf(x.from));
      if (TWO(object)) {
        const at = edit ? 'now' : object === 'multi' ? `${bank ? 'P' : 'I'}${label2(x.no)}` : F.voiceNumber(bank, x.no);
        return { key: `${object}-${edit ? `edit${i}` : at}`, label: edit ? `Current ${NAMES[object].toLowerCase()}` : `${NAMES[object]} ${at}`, name: object === 'multi' ? F.nameOf(x.data, 0, F.MULTI_NAME) : F.nameOf(x.data), object, msgs: x.msgs, ...(edit ? {} : { bank, slot: object === 'drum' ? x.no - drumFirst(bank) : x.no }) };
      }
      if (object === 'pan' || object === 'tuning') return { key: `${object}-${bank}-${x.no}`, label: `${NAMES[object]} ${x.no + 1}`, name: F.nameOf(x.data, object === 'pan' ? F.PAN_NAME : F.TUNING_NAME), object, msgs: x.msgs, bank, slot: x.no };
      if (object === 'system') return { key: 'system', label: 'System', name: '', object, msgs: x.msgs };
      return { key: `other-${i}`, label: { MS: 'Master control', SS: 'Sequencer setup', WV: 'Sample wave', SA: 'Sample' }[x.id] ?? 'Other message', name: '', object: null, msgs: x.msgs };
    });
  }
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && (!!F.parseMsg(raw) || F.parseChange(raw)?.group !== undefined);

  return {
    coverage: `Edits the ${model} live: AFM and AWM voices, drum sets, multis, pan tables, micro tunings, system settings; the 64 voice and 16 multi memories. Saves its samples as WAV files and adds new ones. Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: false, minGap: 5, gapAfter: F.gapAfter,
    unitSetup: [{ name: 'Device Number', value: 'this editor\'s device number, or all', where: 'UTILITY, MIDI (F2), 01 Setting, Dev', need: 'everything this editor does.', required: true, more: `off: the ${model} neither answers nor takes a change.` }],
    recognise: isOwn, isOwn,
    isRequest: (raw) => raw?.length === 31 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a && /^LM {2}(8101|0040)/.test(String.fromCharCode(...raw.slice(4, 12))),
    simulate: () => sy99Simulator(),
    requests: [{ label: 'System', bytes: (ctx) => F.askDump(ctx, 'system') }, { label: 'Voice IA01', bytes: (ctx) => F.askDump(ctx, 'voice') }, { label: 'Multi I01', bytes: (ctx) => F.askDump(ctx, 'multi') }],
    fullDump: [
      step('System', 'System', 'system', 0, 0.1), ...steps('Voices', 'voice', 64, (i) => `Voice ${F.voiceNumber(0, i)}`, 0.8), ...steps('Multis', 'multi', 16, (i) => `Multi I${label2(i)}`, 0.3),
      ...steps('Pan tables', 'pan', 32, (i) => `Pan table I${label2(i)}`, 0.1), ...steps('Micro tunings', 'tuning', 2, (i) => `Micro tuning ${i + 1}`, 0.2),
    ],
    sendQuestion: (msgs) => {
      const l = msgs.map((m) => F.parseMsg(m)).filter((m) => m?.id === 'VC' && !m.add && m.from === F.INTERNAL && !F.fits(m.body, m.no)).map((m) => F.voiceNumber(0, m.no));
      return l.length ? { title: 'Too large for this memory', text: `${l.join(', ')}: a voice with four elements or a drum set fits only ID01 to ID16. Sending it here also damages the voice after it.`, ok: 'Send anyway' } : null;
    },
    libraryItems, objects: [VOICE, DRUM, MULTI, PAN, TUNING, SYSTEM], pages: [samplesPage],
  };
}
export default sy99Unit({ model: 'SY99' });
