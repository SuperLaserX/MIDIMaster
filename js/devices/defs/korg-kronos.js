// Korg KRONOS (KRONOS, KRONOS X, KRONOS 2; 61, 73, 88 keys): HD-1 and EXi programs, combinations, set lists, global settings. From Korg's MIDI
// implementation and Parameter Guide: its system is encrypted, so nothing here was compared with the unit's own program or with a unit.
// docs/devices/korg-kronos.md.
//
// The unit takes a change (43, 6D, 6E) only in the mode that edits it. A change therefore puts the unit into that mode and sends the
// object whole; later ones go alone, as long as the unit has the rest as the page has it (`have`).
import { korgRefusal } from './korg-refusal.js';
import { toast, h } from '../../core/ui/dom.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { EQ_INFO, envelopeOf } from './korg-m50-pictures.js';
import { blockChain } from './fx-blocks.js';
import * as P from './korg-kronos-params.js';
import { M, FN, MODE, REFUSED, OBJECT, BLOCKS_OF, NAMES_OF, talkTo, pack, itemLabel, rightSize, bankList, nameList, packedSize } from './korg-kronos-midi.js';
import { setListObject, SET_LISTS } from './korg-kronos-setlist.js';
import { kronosTranslator } from './korg-kronos-translate.js';
import { simulateKronos } from './korg-kronos-sim.js';

const { list, pad, SIZE, BANKS, learned } = P;
const NAME = 'KRONOS', same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const params = { program: P.programParams(), exi: P.exiParams(), combi: P.combiParams(), global: P.globalParams() };
const plain = {};
const init = Object.fromEntries(['program', 'exi', 'combi', 'global'].map((k) => [k, () => Uint8Array.from(plain[k] ??= P.plainObject(k, params[k]))]));
const talk = talkTo(), { unit, readEdit, readItem } = talk;
unit.setlist = 0;
/** The unit's kind of object: both kinds of program are object 0. */
const objectOf = (kind) => (kind === 'exi' ? 'program' : kind);
const EDIT_MODE = { program: MODE.program, exi: MODE.program, combi: MODE.combi, global: MODE.global, setlist: MODE.setlist };
const TR = kronosTranslator(params, init);
const bankMap = params.global.find((p) => p.label === 'Bank Map'), channelParam = params.global.find((p) => p.channel);
const gmMap = (ctx) => { const g = ctx?.data?.global; return !!(g?.length === SIZE.global && readParam(g, bankMap)); };

// ------------------------------------------------------------------ what the unit has
const have = {};
const keep = (kind, d) => { have[kind] = d ? Uint8Array.from(d) : null; if (kind === 'program' && d) have.exi = null; if (kind === 'exi' && d) have.program = null; };
const span = (p) => (p.fx ? P.FX_DATA : p.two ? 2 : p.size || 1);
function inStep(kind, p, d) {
  const s = have[kind]; if (!s || s.length !== d.length) return false;
  const lo = p.offset, hi = lo + span(p);
  for (let i = 0; i < d.length; i++) if ((i < lo || i >= hi) && s[i] !== d[i]) return false;
  return true;
}
const enter = (kind, ctx) => { const m = EDIT_MODE[kind]; if (unit.mode === m) return []; unit.mode = m; return [M.setMode(ctx, m)]; };
const whole = (kind) => (d, ctx) => {
  if (kind === 'global') follow(d, ctx);
  keep(kind, d);
  if (kind === 'global') return [M.data(ctx, 'global', 0, 0, d), M.keep(ctx, 'global', 0, 0)];
  return [...enter(kind, ctx), M.edit(ctx, objectOf(kind), d)];
};
/** The unit hears its new MIDI channel only: the messages after this one go there. */
const follow = (d, ctx) => { const c = readParam(d, channelParam) & 15, g = unit.api?.g; if (g && c !== (ctx?.deviceId ?? 0)) setTimeout(() => { g.deviceId = c; }, 0); };
/** The change messages of one parameter, or null: it goes with the whole object. */
function change(p, d, ctx) {
  const v = readParam(d, p), ids = p.idsOf ? p.idsOf(d) : p.ids, fn = p.fn ?? FN.param;
  if (p.whole || p.view) return null;
  if (p.two) { const parts = p.split(v); return p.two.every(Boolean) ? p.two.map((x, i) => M.param(ctx, fn, x, parts[i])) : null; }
  if (!ids) return null;
  if (p.uuid) return [M.binary(ctx, ids, P.uuidBytes(v))];
  if (p.tone) return [M.param(ctx, fn, [ids[0], ids[1], (v >> 7) & 1, ids[3], ids[4]], v & 127)]; // bit 7 tells the oscillator
  return [M.param(ctx, fn, ids, p.invert ? 1 - v : v)];
}
const all = (msgs) => Object.assign(msgs, { sendKey: null });
let told = -1e9;
const sendParam = (kind) => (p, _v, d, ctx) => {
  if (p.view) return [];
  const alone = change(p, d, ctx);
  if (ctx?.data?.[kind] !== d) return kind === 'global' ? null : alone && unit.mode === EDIT_MODE[kind] ? alone : [M.setMode(ctx, EDIT_MODE[kind]), M.edit(ctx, objectOf(kind), d)];
  if (kind === 'global') {
    if (!alone) { if (Date.now() - told > 20000) { told = Date.now(); toast('Send stores this with all global settings.', 'info', 5000); } return []; }
    const first = enter(kind, ctx); if (p === channelParam) follow(d, ctx);
    return first.length ? all([...first, ...alone]) : alone;
  }
  const step = inStep(kind, p, d);
  keep(kind, d);
  if (p.ge) reread(unit.api, kind, readParam(d, p));
  return !alone || !step || unit.mode !== EDIT_MODE[kind] ? all(whole(kind)(d, ctx)) : alone.length > 1 ? all(alone) : alone;
};
/** After a new GE the unit has set its parameters: they come from there. */
const waiting = new Map();
function reread(api, kind, n) {
  if (!api) return;
  clearTimeout(waiting.get(kind));
  waiting.set(kind, setTimeout(async () => {
    try {
      const got = await readEdit(api, objectOf(kind)), now = api.g.objectData?.[kind];
      if (!now || got.length !== now.length || !P.usedGes(kind, got).includes(n) || P.usedGes(kind, now).join() !== P.usedGes(kind, got).join()) return;
      await readGes(api, kind, got);
      const d = Uint8Array.from(now); d.set(got.subarray(1304, 2558), 1304); keep(kind, d); api.g.setObjectData(kind, d);
    } catch (err) { api.toast?.(`The GE's parameters were not read: ${err.message}`, 'warn', 6000); }
  }, 400));
}

// ------------------------------------------------------------------ reading
const OTHER = { program: 'an EXi program: open the EXi program page', exi: 'an HD-1 program: open the HD-1 program page' };
/** Two numbers whose range is known tell that the data stand as in Korg's documents. */
function checked(kind, d) {
  const tempo = P.u16(d, 1304), wrong = kind === 'global' ? d[24576] > 15 : tempo < 4000 || tempo > 30000;
  if (wrong) throw new Error('The data do not have the form of Korg\'s documents. Nothing was changed. Please report your system version.');
  return d;
}
const fits = (kind, d) => (kind === 'program' || kind === 'exi' ? d.length === SIZE[kind] : true);
async function readGes(api, kind, d) { for (const n of P.usedGes(kind, d)) if (!learned.ges.has(n)) { try { const b = await readItem(api, 'ge', 0, n); if (b.length >= P.GE_INFO) learned.ges.set(n, P.readGeInfo(b)); } catch { /* the names of the preset ones are known */ } } }
async function afterRead(api, kind, d) {
  if (kind === 'program' || kind === 'exi' || kind === 'combi') { if (!learned.types.size) await talk.readTypes(api).catch(() => null); await readGes(api, kind, d); }
}
async function readNow(api, kind) {
  const d = await readEdit(api, objectOf(kind)); if (!fits(kind, d)) throw new Error(`The ${NAME} edits ${OTHER[kind]}.`);
  checked(kind, d); keep(kind, d); await afterRead(api, kind, d); return d;
}
/** The names of the sample banks and of the multisamples in the banks that the program plays. */
async function sampleNames(api, kind) {
  const d = api.g.objectData?.[kind], bytes = (s) => s.match(/../g).map((x) => parseInt(x, 16));
  for (const b of bankList(await talk.readSamples(api, 0))) { P.uuidIndex(b.id); P.uuidIndex(b.id.slice(0, 31) + (parseInt(b.id[31], 16) | 1).toString(16)); const was = learned.samples.get(b.id); learned.samples.set(b.id, { ...was, name: b.name || b.long }); }
  let n = 0;
  for (const s of d ? P.usedSampleBanks(d, params[kind]) : []) {
    const lists = {}; api.g.setBusy?.(1, 'Reading sample names');
    for (const [k, info] of [['mono', 1], ['stereo', 2]]) { try { lists[k] = nameList(await talk.readSamples(api, info, bytes(s))); n += lists[k].size; } catch { lists[k] = null; } }
    learned.samples.set(s, { ...learned.samples.get(s), lists });
  }
  api.g.setBusy?.(0); if (d) api.g.setObjectData(kind, Uint8Array.from(d)); api.toast?.(`${n} sample names read.`, 'ok');
}
function receive(kind) {
  return (raw, d) => {
    const m = M.parse(raw); if (!m) return null;
    talk.note(m); let out = null;
    if (m.fn === FN.edit && m.kind === objectOf(kind) && m.data.length === d.length) out = m.data;
    else if (m.ids && d.length === SIZE[kind]) out = applyChange(kind, d, m);
    if (out) keep(kind, out);
    return out;
  };
}
const maps = {};
/** A change message of the unit in the bytes of the object. */
export function applyChange(kind, d, m) {
  const k = kind, key = (fn, ids) => `${fn === FN.binary ? 'b' : fn}:${ids.join('.')}`;
  const map = maps[k] ??= (() => { const x = new Map(); for (const p of params[k]) { if (p.fx || p.view) continue; if (p.two) p.two.forEach((ids, i) => { if (ids) x.set(key(p.fn ?? FN.param, ids), [p, i]); }); else if (p.ids) x.set(key(p.uuid ? FN.binary : p.fn ?? FN.param, p.ids), [p]); } return x; })();
  if (EDIT_MODE[kind] !== undefined && unit.mode !== null && EDIT_MODE[kind] !== unit.mode) return null;
  const engine = (p) => !p.dynamic?.(d, {})?.hidden; let hit = map.get(key(m.fn, m.ids));
  // settings of an instrument (EXi) share their numbers with the other instruments: the one that is chosen counts
  if (kind === 'exi' && (m.ids[0] === 11 || m.ids[0] === 12)) { const p = params.exi.find((q) => q.ids && (m.fn === FN.binary) === !!q.uuid && q.ids.every((x, i) => x === m.ids[i]) && engine(q)); hit = p ? [p] : null; }
  if (!hit && m.fn === FN.param && m.ids[2] === 1) { const t = map.get(key(m.fn, [m.ids[0], m.ids[1], 0, m.ids[3], m.ids[4]])); if (t?.[0].tone) hit = t; }
  const out = Uint8Array.from(d);
  if (!hit) { const p = params[k].find((q) => q.fx && q.idsOf(d)?.every((x, i) => x === m.ids[i])); if (!p) return null; p.set(out, m.value); return out; }
  const [p, part] = hit;
  if (p.uuid) { p.set(out, P.uuidIndex(Array.from(m.bytes.slice(0, 16)).map((x) => x.toString(16).padStart(2, '0')).join(''))); return out; }
  if (p.two) { const v = p.split(readParam(d, p)); v[part] = m.value; p.set(out, (v[0] << 7) | (v[1] & 127)); return out; }
  writeParam(out, { ...p, options: null, dynamic: null }, p.invert ? 1 - m.value : p.tone ? m.value | (m.ids[2] << 7) : m.value);
  return out;
}
const fromSyx = (kind) => (msgs) => { for (const r of msgs) { const m = M.parse(r); if ((m?.fn === FN.edit || m?.fn === FN.data) && m.kind === objectOf(kind) && m.data.length === (SIZE[kind] ?? OBJECT[kind].size)) return m.data; } return null; };

// ------------------------------------------------------------------ memories
const PROTECT = { program: ['protect', 1], combi: ['protect', 2], kit: ['protect', 8], wave: ['protect', 16], setlist: ['protect2', 1] };
const locked = (kind) => { const x = PROTECT[objectOf(kind)]; return !!(x && (unit[x[0]] ?? 0) & x[1]); };
const KEEPS = (kind, b) => (kind === 'setlist' ? 'all set lists' : `all ${kind === 'combi' ? 'combinations' : 'programs'} of bank ${P.bankOf(kind, b)?.label}`);
function slots(kind, label, own) {
  const k = objectOf(kind), names = NAMES_OF[k];
  return {
    label, count: 128, slotLabel: (b, i) => itemLabel(k, b, i), name: (d) => P.text(d), needs: 'reply', namesFrom: k, bySlot: (ctx) => ctx?.link?.key === 'din',
    writable: (b) => k === 'setlist' || !P.bankOf(k, b)?.rom, banks: k === 'setlist' ? [[0, 'Set lists']] : BANKS[k].map((b) => [b.id, `Bank ${b.label}`]),
    fetchName: async (api, b, i) => P.text(await readItem(api, names, b, i)), scanBank: async (api, b, onName) => { await talk.readBank(api, names, k === 'setlist' ? 0 : P.bankOf(k, b).code, 128, (m) => onName(m.n, P.text(m.data))); },
    store: (b, i, ctx, d) => [M.data(ctx, k, b, i, d), M.keep(ctx, k, b, i)],
    stored: async (api, b, i, d) => { if (same(await readItem(api, k, b, i), d)) return true; await talk.readMode(api).catch(() => null); if (locked(kind)) api.toast?.(`Not stored: Memory Protect is on in the ${NAME} (Global, Basic Setup).`, 'warn', 8000); return false; },
    storeQuestion: (b, i, ctx, d) => { const was = String(ctx?.names?.[k]?.get?.(`${b}:${i}`) ?? '').trim(); return `Store "${P.text(d)}" as ${M.word(k)} ${itemLabel(k, b, i)}? It replaces ${was ? `"${was}"` : 'what is there'}. The ${NAME} then keeps ${KEEPS(k, b)} as they are in it now.`; },
    ...own,
  };
}
const soundSlots = (kind, label) => slots(kind, label, {
  recall: (b, i, ctx) => { unit.mode = EDIT_MODE[kind]; keep(kind, null); return [M.setMode(ctx, EDIT_MODE[kind]), ...M.select(ctx, objectOf(kind), b, i, gmMap(ctx))]; },
  fetch: async (api, b, i) => {
    const k = objectOf(kind), d = await readItem(api, k, b, i); if (!fits(kind, d)) throw new Error(`${itemLabel(k, b, i)} is ${OTHER[kind]}.`);
    checked(kind, d); unit.mode = EDIT_MODE[kind]; api.send([M.setMode(api.ctx, EDIT_MODE[kind]), ...M.select(api.ctx, k, b, i, gmMap(api.ctx))]); api.send(whole(kind)(d, api.ctx)); await afterRead(api, kind, d); return d;
  },
});
/** A copy of what a store replaces, and no program for a bank of the other kind. */
const saved = new Set();
async function beforeWrite(api, msgs, { dumpAsked = false } = {}) {
  const places = new Map();
  for (const raw of msgs) { const m = M.parse(raw); if (m?.fn === FN.data && m.kind && OBJECT[m.kind].obj < 0x10) places.set(`${m.kind}:${m.bank}:${m.n}`, m); }
  const programs = [...places.values()].filter((m) => m.kind === 'program');
  if (programs.length) {
    if (!learned.types.size) await talk.readTypes(api).catch(() => null);
    const bad = programs.find((m) => learned.types.has(m.bank) && learned.types.get(m.bank) !== (P.isExi(m.data) ? 1 : 0));
    if (bad) { await api.confirm?.('Not stored', `Bank ${P.bankOf('program', bad.bank).label} holds ${P.isExi(bad.data) ? 'HD-1' : 'EXi'} programs only. Choose another bank.`, 'OK'); return false; }
  }
  const todo = [...places].filter(([k]) => !saved.has(k)); if (!todo.length || (dumpAsked && todo.length > 64)) return true;
  const got = [];
  try {
    for (const [k, m] of todo) { api.g.setBusy?.(1, `Copying what is there first: ${got.length + 1} of ${todo.length}`); got.push([k, m, await readItem(api, m.kind, m.bank, m.n)]); }
  } catch (err) {
    api.g.setBusy?.(0); if (err?.cancelled) throw err;
    if (!(await api.confirm('Store without a copy?', `${err.message} What is in the memory will be lost.`, 'Store without a copy'))) return false;
  } finally { api.g.setBusy?.(0); }
  if (!got.length || !api.g.host?.library?.put) return true;
  const label = got.length === 1 ? `${M.word(got[0][1].kind)} ${itemLabel(got[0][1].kind, got[0][1].bank, got[0][1].n)}`.trim() : `${got.length} memories`;
  await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${label} before a store`, kind: 'sysex', bytes: Uint8Array.from(got.flatMap(([, m, d]) => M.data(api.ctx, m.kind, m.bank, m.n, d))), notes: `${NAME}, ${new Date().toLocaleString()}: what the store replaced. Send it to put it back, then store it.` });
  got.forEach(([k]) => saved.add(k)); api.g.emit?.('library'); return true;
}

// ------------------------------------------------------------------ pictures
const onOf = Object.fromEntries(['program', 'exi', 'combi'].map((k) => [k, new Map(params[k].filter((p) => p.label === 'On' && /^[IMT]FX\d+$/.test(p.group)).map((p) => [p.group, p]))]));
const chain = (kind, keys) => ({ data }) => h('div.fx-chain', blockChain(P.BLOCKS.filter((b) => keys.test(b.key)).map((b) => ({ label: b.key, sub: data[b.type] ? `${String(P.EFFECT_LIST[data[b.type]]?.[1] ?? '').slice(4, 19)}${readParam(data, onOf[kind].get(b.key)) ? '' : ' off'}` : '---' })), { perRow: 2, w: 88 }));
const NOTES = list(128, (n) => [n, P.noteName(n)]);
const noteMap = (ps) => ({ wide: true, note: 'What each note becomes with Note Map Table 00 Custom.', pattern: () => ({ length: 128, column: 'note', stepLabel: (n) => P.noteName(n).replace(/-?\d+$/, ' $&'), lanes: [{ label: 'Plays', kind: 'bar', min: 0, max: 127, zero: 0, steps: ps.filter((p) => p.group === 'Custom Note Map'), names: Object.fromEntries(NOTES), hint: 'A note number, 0 to 127.' }] }) });
/** The 32 steps of the common step sequencer. */
const stepGrid = (ps) => { const of = (t) => ps.filter((p) => p.group === 'Common Step Sequence' && new RegExp(`^${t}\\d+$`).test(p.label)); return { wide: true, note: P.STEP_NOTE, pattern: () => ({ length: 32, lanes: [{ label: 'Value', kind: 'bar', min: -100, max: 103, zero: 0, steps: of('Step Value'), names: P.STEP_WAYS }, { label: 'Note', steps: of('Step Duration'), kind: 'bar', min: 0, max: 9 }, { label: 'Times', steps: of('Step Times'), kind: 'bar', min: 1, max: 32 }] }) }; };
/** Envelopes: the cards "OSC1 Filter EG", "AL-1: EG1 (Filter)". */
function envelopes(ps) {
  const cards = new Map(); for (const p of ps) if (/EG(\d?| \(.*\)|\d \(.*\))$/.test(p.group)) { if (!cards.has(p.group)) cards.set(p.group, {}); cards.get(p.group)[p.label] ??= p.key; }
  return Object.fromEntries([...cards].filter(([, k]) => ['Attack Time', 'Decay Time', 'Slope Time', 'Release Time', 'Attack Level', 'Break Level', 'Start Level'].every((l) => k[l])).map(([g, k]) => [g, { envelope: { times: [k['Attack Time'], k['Decay Time'], k['Slope Time'], k['Release Time']], levels: [k['Attack Level'], k['Break Level'], k['Sustain Level'] ?? 0, k['Release Level'] ?? 0], start: k['Start Level'], sustain: 2, ...(/Amp/.test(g) ? {} : { bipolar: true }) } }]));
}
const infoOf = (kind) => ({ ...EQ_INFO, ...envelopeOf(params[kind]), ...envelopes(params[kind]), IFX1: { draw: chain(kind, /^IFX/) }, MFX1: { draw: chain(kind, /^[MT]FX/) }, 'Custom Note Map': noteMap(params[kind]), ...(kind === 'exi' ? { 'Common Step Sequence': stepGrid(params.exi), 'AL-1: Step Sequence': { note: P.STEP_NOTE }, 'MOD-7: Step Sequence': { note: P.STEP_NOTE } } : {}) });

// ------------------------------------------------------------------ pages
const live = (kind, o) => ({
  key: kind, size: SIZE[kind], cols: 3, params: params[kind], init: init[kind], name: (d) => P.text(d), setName: (d, n) => P.putText(d, 0, n), sendParam: sendParam(kind), receive: receive(kind), fromSyx: fromSyx(kind),
  sections: P.SECTIONS[kind], groupInfo: infoOf(kind), fetch: (api) => readNow(api, kind), nameField: P.nameBox(0, 'Name', whole(kind)), note: 'Changes play at once. Store keeps them.',
  sendAll: { memory: false, label: 'Send', title: 'All settings into the edit buffer. Nothing is stored', build: whole(kind) }, toSyx: (d, ctx) => M.edit(ctx, objectOf(kind), d), toCommon: TR[kind]?.toCommon, fromCommon: TR[kind]?.fromCommon, ...o,
});
const samplesAction = (kind) => ({ label: 'Read sample names', title: 'The names of the sample banks, and of the multisamples in the banks that this program plays', needs: 'reply', run: (api) => sampleNames(api, kind) });
const initAction = (kind, word) => ({ label: 'Init', title: `A plain ${word}, made here. Nothing is stored`, run: (api) => { const d = init[kind](); api.setData(d); api.send(whole(kind)(d, api.ctx)); } });
const program = live('program', { page: 'HD-1 program', icon: '◆', label: 'HD-1 program', maxTabs: 14, namesFrom: ['kit', 'wave', 'program'], emptySection: (s) => (/2$/.test(s) ? 'Oscillator 2 plays in the Double modes (Basic).' : null), actions: [samplesAction('program'), initAction('program', 'HD-1 program')], slots: soundSlots('program', 'Programs') });
const exi = live('exi', { page: 'EXi program', icon: '◇', label: 'EXi program', maxTabs: 14, namesFrom: ['program'], emptySection: (s) => (/^EXi\d /.test(s) ? 'This instrument has no settings here.' : null), actions: [samplesAction('exi'), initAction('exi', 'EXi program with the AL-1')], slots: soundSlots('exi', 'Programs') });
const combi = live('combi', {
  page: 'Combination', icon: '▤', label: 'Combination', maxTabs: 12, namesFrom: ['program', 'combi'], actions: [initAction('combi', 'combination')], slots: soundSlots('combi', 'Combinations'),
  multi: {
    tab: 'parts', label: 'Timbres', count: P.TIMBRES, section: (i) => `t${i}`, partLabel: (i) => `Timbre ${i + 1}`, on: (i, d) => { const s = readParam(d, params.combi.find((p) => p.part === i && p.label === 'Status')); return s === 1 || s === 2; },
    columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Status', params: ['Status'] }, { label: 'MIDI Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Transpose', params: ['Transpose'] }, { label: 'Key zone', params: ['Key Window Bottom', 'Key Window Top'] }],
    note: 'Status INT plays the timbre in the unit; EXT and EX2 send it to MIDI OUT. Global: the global channel.',
  },
});
const setlist = setListObject({ slots: slots('setlist', 'Set lists', {
  recall: (_b, i, ctx) => { unit.mode = MODE.setlist; unit.setlist = i; return [M.setMode(ctx, MODE.setlist), [0xb0 | (ctx?.deviceId ?? 0), 0, 0], [0xb0 | (ctx?.deviceId ?? 0), 32, i], [0xc0 | (ctx?.deviceId ?? 0), 0]]; }, fetch: async (api, _b, i) => { api.send(setlist.slots.recall(0, i, api.ctx)); const d = await readItem(api, 'setlist', 0, i); keep('setlist', d); return d; },
}), whole: whole('setlist'), fetch: async (api) => { const d = await readEdit(api, 'setlist'); keep('setlist', d); return d; }, fromSyx: fromSyx('setlist'), toSyx: (d, ctx) => M.edit(ctx, 'setlist', d), send: (p, d, ctx) => {
  const step = inStep('setlist', p, d) || (p.near && have.setlist?.length === d.length); keep('setlist', d);
  return p.packed && step && unit.mode === MODE.setlist ? [M.param(ctx, FN.param, p.ids, p.packed(d))] : all(whole('setlist')(d, ctx));
} });
const global = live('global', {
  page: 'Global', icon: '⚙', label: 'Global', autoLoad: true, nameField: P.globalNames(), name: () => 'Global settings', setName: undefined, noName: true, groupInfo: EQ_INFO, toCommon: undefined, fromCommon: undefined, namesFrom: [],
  fetch: async (api) => { const d = checked('global', await readItem(api, 'global', 0, 0)); keep('global', d); return d; }, note: 'Changes with a message of their own play at once. Send stores all global settings.',
  sendAll: { memory: true, label: 'Send', title: 'Store all global settings in the unit', question: () => `Store all global settings? They replace the global settings that the ${NAME} keeps now, with its category names.`, build: whole('global') }, toSyx: (d, ctx) => M.data(ctx, 'global', 0, 0, d),
});

// ------------------------------------------------------------------ the library, dumps
const WORD = { program: 'Program', combi: 'Combination', global: 'Global settings', kit: 'Drum kit', wave: 'Wave sequence', setlist: 'Set list' };
const pageOf = (kind, d) => (kind === 'program' ? (P.isExi(d) ? 'exi' : 'program') : ['combi', 'global', 'setlist'].includes(kind) ? kind : null);
const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
  const m = M.parse(raw); if (m?.fn === FN.keep) return [];
  if (!m?.data || !WORD[m.kind] || !rightSize(m.kind, m.data.length)) return [{ key: `${k}`, label: m ? M.describe(raw).replace(/^KRONOS /, '') : `Message ${k + 1}`, name: '', msgs: [raw] }];
  const o = pageOf(m.kind, m.data), edit = m.fn === FN.edit;
  return [{ key: edit ? `${k}` : `${k}:${m.kind}:${m.bank}:${m.n}`, label: `${WORD[m.kind]} ${edit ? '(edit buffer)' : itemLabel(m.kind, m.bank, m.n)}`.trim(), name: m.kind === 'global' ? '' : P.text(m.data), ...(o ? { object: o } : {}), data: m.data, msgs: [raw] }];
});
const step = (entry, kind, code, count, size, more) => ({ request: entry, entry, label: entry, group: entry, bytes: (ctx) => (kind === 'global' ? M.request(ctx, 'global', 0, 0) : M.bankRequest(ctx, kind, code)), accept: (raw) => { const m = M.parse(raw); return m?.fn === FN.data && m.kind === kind && (kind === 'global' || m.code === code); }, expect: count, seconds: (count * packedSize(size)) / 3125, timeout: 8000 + packedSize(size) / 2.5, ...more });
const fullDump = [
  step('Global settings', 'global', 0, 1, SIZE.global), ...BANKS.program.filter((b) => !b.rom).map((b) => step(`Programs ${b.label}`, 'program', b.code, 128, SIZE.exi)), ...BANKS.combi.map((b) => step(`Combinations ${b.label}`, 'combi', b.code, 128, SIZE.combi)),
  ...['kit', 'wave'].flatMap((k) => BLOCKS_OF[k].filter((b) => !b.rom).map((b) => step(`${WORD[k]}s ${b.label}`, k, b.code, b.count, OBJECT[k].size))), step('Set lists', 'setlist', 0, SET_LISTS, OBJECT.setlist.size),
];
const ALL = fullDump.reduce((n, s) => n + s.seconds, 0);
const WRITES = new Set([FN.data, FN.edit, FN.keep]), REQUESTS = new Set([FN.modeRequest, FN.request, FN.editRequest, FN.bank, FN.sampleRequest, FN.typesRequest]);
const usb = /kronos/i, usbPort = (n) => usb.test(n || ''), isMsg = (raw) => !!M.parse(raw);
const link = ({ output = '', input = '' } = {}) => (usbPort(output || input)
  ? { key: 'usb', label: `USB (${NAME})`, short: 'USB', can: ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock'], note: 'USB: all messages, both ways.' }
  : { key: 'din', label: `MIDI ("${output || input}")`, short: 'DIN', can: ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock'], note: `MIDI IN and OUT: all messages, both ways. All data takes about ${Math.round(ALL / 3600)} hours: use USB for that.` });

const def = {
  unitSetup: [
    { name: 'Enable Exclusive', value: 'checked', where: 'Global, P1: MIDI: MIDI Filter', need: 'everything this editor reads and sends.', required: true },
    { name: 'Memory Protect', value: 'unchecked', where: 'Global, P0: Basic Setup, System Preferences', need: 'Store: one setting for each kind of data.' },
    { name: 'Enable Program, Bank and Combi Change', value: 'checked', where: 'Global, P1: MIDI: MIDI Filter', need: 'selecting programs and combinations from here.' },
    { name: 'Bank Map', value: 'KORG', where: 'Global, P0: Basic Setup', need: 'the right bank, until the Global page was read.' },
  ],
  coverage: 'Edits HD-1 programs, EXi programs (all nine instruments), combinations, set lists and global settings over USB or MIDI. Reads and stores all banks; saves drum kits and wave sequences with a complete dump. From Korg\'s own documents: its system is encrypted, so this was checked with neither the unit nor its program.',
  unitName: NAME, deviceIds: ['korg-kronos'], ports: { input: usb, output: usb }, link, linkNeeds: { reply: 'a two-way connection (USB, or MIDI IN and OUT)' },
  gapAfter: (b) => { if ((b[0] & 0xf0) === 0xc0) return 250; const m = M.parse(b); return !m ? 0 : m.fn === FN.setMode ? 250 : m.fn === FN.keep ? 1500 : WRITES.has(m.fn) ? 150 : 0; },
  sysex: { manufacturer: [0x42], model: [0x68], deviceIdDefault: 0 }, describe: M.describe, neverSend: M.never, skipOnSend: M.never, recognise: isMsg, isOwn: (raw) => isMsg(raw) || !!M.identity(raw), isRequest: (raw) => REQUESTS.has(M.parse(raw)?.fn), identity: (raw) => !!M.identity(raw),
  describeIdentity: (raw) => { const i = M.identity(raw); return i ? `Korg ${NAME} (global channel ${i.channel + 1})` : null; }, refusal: korgRefusal((raw) => M.parse(raw)?.fn, { [FN.answer]: (raw) => { const c = M.parse(raw).code; return c ? REFUSED[c] ?? `error ${c}` : null; }, 0x22: null, 0x26: null }),
  /** The unit answers every write and mode change: 24 with 0, or why not. */
  awaitOnSend: (b) => { const m = M.parse(b); return m && (WRITES.has(m.fn) || m.fn === FN.setMode) ? { timeout: m.fn === FN.keep ? 30000 : 10000, answer: (raw) => M.parse(raw)?.fn === FN.answer, ok: (raw) => M.parse(raw)?.code === 0 } : null; },
  beforeWrite, libraryItems, fullDump, simulate: () => simulateKronos(init, setlist.init), objects: [program, exi, combi, setlist, global],
  requests: [{ label: 'Current program', bytes: (ctx) => M.editRequest(ctx, 'program') }, { label: 'Current combination', bytes: (ctx) => M.editRequest(ctx, 'combi') }, { label: 'Current set list', bytes: (ctx) => M.editRequest(ctx, 'setlist') }, { label: 'Mode', bytes: (ctx) => M.modeRequest(ctx) }, { label: 'Program bank types', bytes: (ctx) => M.typesRequest(ctx) }, ...fullDump.map((s) => ({ label: s.label, bytes: s.bytes }))],
};
export default def;
export const _test = { M, P, talk, unit, params, init, have, TR, applyChange, change, pack };
