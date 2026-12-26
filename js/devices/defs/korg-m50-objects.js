// Korg M50 family pages: program, combination, song, drum kits, arpeggio patterns, global settings, realtime controls; and the editor
// definition made of them for a model T (korg-m50-model.js). docs/devices/korg-m50.md.
//
// The unit takes a change (41, 53) only in the mode that edits it and does not say when it takes none. A change therefore puts the unit
// into that mode and sends the object whole; later ones go alone, as long as the unit has the rest as the page has it (`have`). The unit
// tells every change of its mode (4E).

import { korgRefusal } from './korg-refusal.js';
import { toast, h } from '../../core/ui/dom.js';
import { envelopeOf, EQ_INFO } from './korg-m50-pictures.js';
import { blockChain } from './fx-blocks.js';
import { arpGrid, TONES_NOTE, FIXED_NOTE_NOTE } from './korg-microx-objects.js';
import * as P from './korg-m50-params.js';
import { m50Messages, m50Talk, FN, MODE, REFUSED } from './korg-m50-midi.js';
import { layoutOf, banksOf, kitBlocks } from './korg-m50-layout.js';
import { m50Translator } from './korg-m50-translate.js';
import { m50Files, writePcg, pcgKinds } from './korg-m50-files.js';
import { m50Songs } from './korg-m50-songs.js';
import { downloadBlob } from '../../core/ui/dom.js';
import { simulateM50 } from './korg-m50-sim.js';
import { realtime } from './korg-m50-realtime.js';
import { changer, changeKind } from './korg-m50-edit.js';
import { places, SONG_SIZE } from './korg-m50-song.js';
import { m50Drums, readable } from './korg-m50-drums.js';

const { list, pad, readParam } = P;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const EDIT_MODE = { program: MODE.programEdit, combi: MODE.combiEdit, song: MODE.song, global: MODE.global, kit: MODE.global, pattern: MODE.global };

export function m50Def(T, { unitSetup, coverage, usb = /m50/i }) {
  const M = m50Messages(T), talk = m50Talk(T, M);
  const { unit, readEdit, readItem, serial } = talk, L = layoutOf(T);
  const name = T.name, SONG_PART = T.size.combi, SONGS = 128;
  Object.assign(unit, { kit: 0, pattern: 0, song: 0, ge: 0, formant: 0 });
  const params = { program: P.programParams(T), combi: P.combiParams(T), song: P.songParams(T), kit: P.kitParams(T), ...(T.size.pattern ? { pattern: P.patternParams(T) } : {}), global: P.globalParams(T) };
  T.moreParams?.(params);
  const init = Object.fromEntries(Object.entries(T.INIT).map(([k, v]) => [k, () => P.unpackInit(v)]));
  const TR = m50Translator(T, params, init);
  const bankMap = params.global.find((p) => p.label === 'Bank Map');
  const gmMap = (ctx) => { const g = ctx?.data?.global; return !!(g && g.length === T.size.global && bankMap && readParam(g, bankMap)); };

  const drumChannel = params.global.find((p) => p.label === 'Drum Track Prog MIDI Ch');
  const drums = m50Drums(T, M, talk, { channel: (ctx) => { const g = ctx?.data?.global; return (g?.length === T.size.global ? readParam(g, drumChannel) : 9) & 15; } });

  // ---------------------------------------------------------------- what the unit has
  const have = {}; // object -> its bytes in the unit, as far as known
  const keep = (kind, d) => { have[kind] = d ? Uint8Array.from(d) : null; };
  /** Whether only parameter p differs from what the unit has. */
  function inStep(kind, p, d) {
    const s = have[kind];
    if (!s || s.length !== d.length) return false;
    const lo = p.offset, hi = lo + (p.fx ? P.DATA : p.size || 1);
    for (let i = 0; i < d.length; i++) if ((i < lo || i >= hi) && s[i] !== d[i]) return false;
    return true;
  }
  const enter = (kind, ctx) => { const m = EDIT_MODE[kind]; if (unit.mode === m) return []; unit.mode = m; return [M.setMode(ctx, m), ...(kind === 'song' ? [[0xf3, unit.song & 127]] : [])]; };
  const messageValue = (p, d) => { const v = readParam(d, p); return p.wire ? p.wire(v) : v; };

  // ---------------------------------------------------------------- the song: its first part is edited as a combination is, the rest is written at once
  const EVENTS = places(T.size.song - SONG_SIZE).map((at) => at - SONG_PART); // where the notes of the tracks and patterns are
  /** The rest of the song as the unit must have it: with the places of its own notes. */
  function details(d) {
    const own = unit.details?.n === unit.song ? unit.details.data : null;
    if (!own) { toast(`Not sent: read the song from the ${name} first.`, 'warn', 6000); return null; }
    const out = d.slice(SONG_PART);
    for (const at of EVENTS) out.set(own.subarray(at, at + 4), at);
    return out;
  }
  const noteless = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && !EVENTS.some((at) => i >= at && i < at + 4)) return false; return true; };
  function songMessages(d, ctx) {
    const out = [...enter('song', ctx), M.edit(ctx, 'song', d.slice(0, SONG_PART))], own = unit.details?.n === unit.song ? unit.details.data : null;
    if (!own || !noteless(own, d.slice(SONG_PART))) { const rest = details(d); if (rest) { out.push(M.data(ctx, 'control', 0, unit.song, rest)); unit.details = { n: unit.song, data: rest }; } }
    return out;
  }

  // ---------------------------------------------------------------- sending
  // the memories that a page changes where they are: [bank, number] of the one it shows
  const TARGET = { kit: () => [0, unit.kit], pattern: () => [0, unit.pattern], ge: () => [unit.ge >> 7, unit.ge & 127], formant: () => [0, unit.formant] };
  const touched = new Set(), first = new Map(); // those changed in the unit's memory; how they were
  const remember = (kind, d) => { const k = `${kind}:${TARGET[kind]().join(':')}`; if (!touched.has(k)) first.set(k, Uint8Array.from(d)); };
  const touch = (kind) => { if (TARGET[kind]) touched.add(`${kind}:${TARGET[kind]().join(':')}`); };
  const wholeOf = {
    program: (d, ctx) => [...enter('program', ctx), M.edit(ctx, 'program', d)], combi: (d, ctx) => [...enter('combi', ctx), M.edit(ctx, 'combi', d)], song: songMessages,
    kit: (d, ctx) => [M.data(ctx, 'kit', 0, unit.kit, d)], pattern: (d, ctx) => [M.data(ctx, 'pattern', 0, unit.pattern, d)], global: (d, ctx) => [M.data(ctx, 'global', 0, 0, d)],
    ge: (d, ctx) => [M.data(ctx, 'ge', ...TARGET.ge(), d)], formant: (d, ctx) => [M.data(ctx, 'formant', ...TARGET.formant(), d), M.keep(ctx, 'formant', ...TARGET.formant())], // (it takes a motion only with "keep")
  };
  /** The unit hears its new MIDI channel only: the messages after this one go there. */
  const follow = (d, ctx) => { const c = d[T.at.channel] & 15, g = unit.api?.g; if (g && c !== (ctx?.deviceId ?? 0)) setTimeout(() => { g.deviceId = c; }, 0); };
  const whole = (kind) => (d, ctx) => { if (kind === 'global') follow(d, ctx); keep(kind, d); touch(kind); return wholeOf[kind](d, ctx); };
  function change(kind, p, d, ctx) {
    const v = messageValue(p, d), i = p.index ? p.index(d) : p.i;
    if (i === undefined) return null;
    if (kind === 'kit') return M.kitParam(ctx, unit.kit, p.note, i, v);
    if (kind === 'pattern') return M.patternParam(ctx, unit.pattern, p.step ?? 0, p.tone ?? 0, i, v);
    return M.param(ctx, kind, p.g, i, v);
  }
  let told = -1e9, more = null; // more: the pages and hooks of the model's own (T.moreObjects)
  // a list with a mode change or a whole object stays queued: the next change of the same control counts on it
  const all = (msgs) => (msgs ? Object.assign(msgs, { sendKey: null }) : msgs);
  /** For data that is not the page's own (the generator, the checks): complete in itself, and nothing is remembered. */
  function aside(kind, p, d, ctx) {
    const m = p.g !== undefined && !p.whole && !p.dynamic?.(d, ctx)?.whole ? change(kind, p, d, ctx) : null;
    if (!m) return kind === 'global' ? null : kind === 'song' ? (p.offset < SONG_PART ? [M.setMode(ctx, MODE.song), M.edit(ctx, 'song', d.slice(0, SONG_PART))] : null) : [TARGET[kind] ? M.data(ctx, kind, ...TARGET[kind](), d) : M.edit(ctx, kind, d)];
    return unit.mode === EDIT_MODE[kind] ? [m] : [M.setMode(ctx, EDIT_MODE[kind]), m];
  }
  const sendParam = (kind) => (p, _v, d, ctx) => {
    if (ctx?.data?.[kind] !== d) return aside(kind, p, d, ctx);
    const alone = p.g !== undefined && !p.whole && !p.dynamic?.(d, ctx)?.whole;
    if (kind === 'global') {
      if (!alone) { if (talk.now() - told > 20000) { told = talk.now(); toast('Send stores this with all global settings.', 'info', 5000); } return []; }
      const first = enter(kind, ctx), m = change(kind, p, d, ctx);
      if (p.offset === T.at.channel) follow(d, ctx);
      return first.length ? all([...first, m]) : [m];
    }
    const step = inStep(kind, p, d);
    keep(kind, d); touch(kind);
    if (p.reread) more?.reread(unit.api, kind, p);
    if (kind === 'song' && p.offset >= SONG_PART && !alone) {
      const rest = step ? details(d) : null;
      if (!step) return all(songMessages(d, ctx));
      if (!rest) return [];
      unit.details = { n: unit.song, data: rest };
      return all([M.data(ctx, 'control', 0, unit.song, rest)]);
    }
    const m = alone ? change(kind, p, d, ctx) : null;
    // a new GE has to come as a change, or the unit does not set its parameters: the whole object goes with another one
    if (m && p.reread && (!step || unit.mode !== EDIT_MODE[kind])) { const x = Uint8Array.from(d); x[p.geAt] = 0; x[p.geAt + 1] = readParam(d, p) ? 0 : 1; return all([...wholeOf[kind](x, ctx), m]); }
    if (!m || !step) return all(wholeOf[kind](d, ctx));
    // the unit sets the range (user drum patterns, a step after another destination) only while it takes the first number: the second one goes in
    const twice = p.twice || p.label === 'Pattern' && p.group === 'Drum Track' && readParam(d, p) > T.lastDrumPreset;
    if (unit.mode === EDIT_MODE[kind]) return twice ? all([m, m]) : [m];
    // the unit was in another mode in between: what it edits there may not be this object any more
    return all(TARGET[kind] ? [...enter(kind, ctx), m] : wholeOf[kind](d, ctx));
  };

  // ---------------------------------------------------------------- receiving
  const applyChange = changer(T, params);
  function receive(kind) {
    return (raw, d) => {
      const m = M.parse(raw);
      if (!m) return null;
      talk.note(m);
      let out = null;
      if (m.fn === FN.edit && m.kind === kind && m.data.length >= (kind === 'song' ? SONG_PART : T.size[kind])) { out = m.data.slice(0, kind === 'song' ? SONG_PART : T.size[kind]); if (kind === 'song') { const s = Uint8Array.from(d); s.set(out); out = s; } }
      else if (m.fn === FN.param && changeKind(m) === kind) { unit.mode = m.mode === MODE.program || m.mode === MODE.combi ? unit.mode ?? m.mode : m.mode; out = applyChange(kind, d, m); }
      else if (m.fn === FN.kitParam && kind === 'kit' && m.kit === unit.kit) out = applyChange(kind, d, m);
      else if (m.fn === FN.patternParam && kind === 'pattern' && m.n === unit.pattern) out = applyChange(kind, d, m);
      if (out) keep(kind, out);
      return out;
    };
  }
  const fromSyx = (kind) => (msgs) => {
    let part = null, rest = null;
    for (const r of msgs) {
      const m = M.parse(r);
      if (!m) continue;
      if (kind === 'song') { if ((m.fn === FN.edit || m.fn === FN.data) && m.kind === 'song') part ??= m.data; if (m.fn === FN.data && m.kind === 'control') rest ??= m.data; continue; }
      if (m.fn === FN.edit && m.kind === kind && m.data.length >= T.size[kind]) return m.data.slice(0, T.size[kind]);
      const it = M.items(m).find((x) => x.kind === kind);
      if (it) return it.data;
    }
    if (!part || part.length < SONG_PART) return null;
    const d = init.song(); d.set(part.slice(0, SONG_PART)); if (rest && rest.length >= d.length - SONG_PART) d.set(rest.slice(0, d.length - SONG_PART), SONG_PART);
    return d;
  };

  // ---------------------------------------------------------------- memories
  const EXTRA = T.moreKinds ?? {}, extra = (f) => Object.fromEntries(Object.entries(EXTRA).map(([k, x]) => [k, x[f]]));
  const KINDS_ONE = { program: 'Programs', combi: 'Combinations', kit: 'Drum kits', pattern: 'Arpeggio patterns', ...extra('title') }, KITS = kitBlocks(T);
  const BANK_TYPE = { program: 0x0f, combi: 0x11, kit: 0x12, pattern: 0x17 };
  const bankCount = { program: 128, combi: 128, kit: T.kits, pattern: T.patterns, ...extra('count') };
  /** Requests of whole banks. bank: a bank's id; of the drum kits (00-31, then 16 each) the number of the block. */
  const bankCode = (kind, bank) => (kind === 'kit' ? KITS[bank].code : M.codeOf(kind, bank));
  const bankRequest = (kind, bank) => (ctx) => M.frame(ctx, FN.request, T.bankType?.(kind, bank) ?? BANK_TYPE[kind], bankCode(kind, bank), 0, 0);
  const readBank = serial(async (api, kind, bank) => {
    const size = T.size[kind] * (kind === 'kit' ? KITS[bank].count : bankCount[kind]);
    return M.items(await talk.ask(api, bankRequest(kind, bank)(api.ctx), (m) => m.fn === FN.data && m.all && m.kind === kind && m.code === bankCode(kind, bank) && m.data.length >= size, size));
  });
  async function scanBank(api, kind, bank, onName) {
    for (const b of kind === 'kit' ? KITS.keys() : [bank]) for (const it of await readBank(api, kind, b)) onName(it.n, P.text(it.data));
  }
  const KEEPS = { program: (b) => `all programs of bank ${P.bankLabel(T, 'program', b)}`, combi: (b) => `all combinations of bank ${P.bankLabel(T, 'combi', b)}`, kit: () => 'all drum kits', pattern: () => 'all arpeggio patterns', ...extra('keeps') };
  const locked = (kind) => !!(unit.protect & (L.protect[kind] ?? 0));
  const store = (kind) => (b, i, ctx, d) => {
    if (TARGET[kind]) { unit[kind] = 128 * (kind === 'ge' ? b : 0) + i; keep(kind, d); }
    return [M.data(ctx, kind, b, i, d), M.keep(ctx, kind, b, i)];
  };
  /** The memory is read again. (That it stays after power off, the unit's own answer to "keep" says.) */
  const stored = (kind) => async (api, b, i, d) => {
    const got = await readItem(api, kind, b, i);
    if (same(got, T.packed?.(kind, d)?.[1].length === d.length ? T.packed(kind, d)[1] : T.kept?.(kind, d) ?? d)) { touched.delete(`${kind}:${b}:${i}`); first.set(`${kind}:${b}:${i}`, got); return true; }
    await talk.readMode(api).catch(() => null);
    if (locked(kind)) api.toast?.(`Not stored: Memory Protect is on in the ${name} (GLOBAL, Basic).`, 'warn', 8000);
    return false;
  };
  const question = (kind) => (b, i, ctx, d) => {
    const was = String(ctx?.names?.[kind]?.get?.(`${b}:${i}`) ?? '').trim();
    return `Store "${P.text(d)}" as ${M.word(kind)} ${M.slot(kind, b, i)}? It replaces ${was ? `"${was}"` : 'what is there'}. The ${name} then keeps ${KEEPS[kind](b)} as they are in it now.`;
  };
  const readNow = async (api, kind) => { const d = await readEdit(api, kind); keep(kind, d); await more?.afterRead(api, kind, d); return d; };
  const slots = (kind, own) => ({
    label: KINDS_ONE[kind], count: bankCount[kind], slotLabel: (b, i) => M.slot(kind, b, i), name: (d) => P.text(d), writable: () => true, needs: 'reply',
    bySlot: (ctx) => ctx?.link?.key === 'din',
    fetchName: async (api, b, i) => P.text(await readItem(api, kind, b, i)), scanBank: (api, b, onName) => scanBank(api, kind, b, onName),
    store: store(kind), stored: stored(kind), storeQuestion: question(kind), ...own,
  });
  /** A program or combination of the memory: selected on the unit, and sent as the page has it. */
  const soundSlots = (kind, play) => slots(kind, {
    banks: banksOf(T, kind).map((b) => [b.id, `Bank ${b.label.trim()}`]),
    recall: (b, i, ctx) => { unit.mode = play; keep(kind, null); return [M.setMode(ctx, play), ...M.select(ctx, b, i, gmMap(ctx), kind)]; },
    fetch: async (api, b, i) => {
      const d = await readItem(api, kind, b, i);
      unit.mode = play;
      api.send([M.setMode(api.ctx, play), ...M.select(api.ctx, b, i, gmMap(api.ctx), kind)]);
      api.send(whole(kind)(d, api.ctx));
      await more?.afterRead(api, kind, d);
      return d;
    },
  });
  /** A kit or pattern: read, and from then on the one that the page changes. */
  const itemSlots = (kind, label) => slots(kind, {
    banks: [[0, label]], recall: () => null, autoNames: [0],
    fetch: async (api, b, i) => { unit[kind] = 128 * (kind === 'ge' ? b : 0) + i; const d = await readItem(api, kind, ...TARGET[kind]()); remember(kind, d); keep(kind, d); return d; },
  });

  // ---------------------------------------------------------------- a copy of what a store replaces (def.beforeWrite)
  const saved = new Set();
  async function beforeWrite(api, msgs, { dumpAsked = false } = {}) {
    const places = new Map();
    for (const raw of msgs) {
      const m = M.parse(raw);
      if (m?.fn === FN.data) for (const it of M.items(m)) if (!['song', 'control', 'events', 'cue'].includes(it.kind)) places.set(`${it.kind}:${it.bank}:${it.n}`, it);
      if (m?.fn === FN.store && m.kind) places.set(`${m.kind}:${m.bank}:${m.n}`, m);
    }
    const all = [...places].filter(([k]) => !saved.has(k));
    if (!all.length || (dumpAsked && all.length > 64)) return true;
    const got = [];
    try {
      for (const [k, it] of all) {
        api.g.setBusy?.(1, `Copying what is there first: ${got.length + 1} of ${all.length}`);
        const old = touched.has(`${it.kind}:${it.bank}:${it.n}`) ? first.get(`${it.kind}:${it.bank}:${it.n}`) : null;
        got.push([k, it, old ?? await readItem(api, it.kind, it.bank, it.n)]);
      }
    } catch (err) {
      api.g.setBusy?.(0);
      if (err?.cancelled) throw err;
      if (!(await api.confirm('Store without a copy?', `${err.message} What is in the memory will be lost.`, 'Store without a copy'))) return false;
    } finally { api.g.setBusy?.(0); }
    if (!got.length || !api.g.host?.library?.put) return true;
    const label = got.length === 1 ? `${M.word(got[0][1].kind)} ${M.slot(got[0][1].kind, got[0][1].bank, got[0][1].n)}`.trim() : `${got.length} memories`;
    await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${label} before a store`, kind: 'sysex', bytes: Uint8Array.from(got.flatMap(([, it, d]) => M.data(api.ctx, it.kind, it.bank, it.n, d))), notes: `${name}, ${new Date().toLocaleString()}: what the store replaced. Send it to put it back, then store it.` });
    got.forEach(([k]) => saved.add(k));
    api.g.emit?.('library');
    return true;
  }

  // ---------------------------------------------------------------- pictures
  const fxName = (d, b) => `${String(T.EFFECTS[d[b.type]]?.[0] ?? '---').slice(0, 15)}`;
  const onParam = Object.fromEntries(['program', 'combi', 'song'].map((k) => [k, new Map(params[k].filter((p) => p.label === 'On' && /^(IFX\d|MFX\d|TFX)$/.test(p.group)).map((p) => [p.group, p]))]));
  const chain = (kind, keys) => ({ data }) => h('div.fx-chain', blockChain(P.BLOCKS.filter((b) => keys.test(b.key)).map((b) => ({ label: b.key, sub: P.taken(T, data, b) ? 'not used' : data[b.type] === 0 ? '---' : `${fxName(data, b)}${readParam(data, onParam[kind].get(b.key)) ? '' : ' off'}` })), { perRow: 2, w: 88 }));
  const FX_INFO = (kind) => ({ ...T.groupInfo?.(kind, params[kind]), IFX1: { draw: chain(kind, /^IFX/) }, MFX1: { draw: chain(kind, /^(MFX|TFX)/) } });

  // ---------------------------------------------------------------- program, combination, song
  const nameField = (kind, at, label, more) => P.nameBox(at, label, whole(kind), more);
  const initAction = (kind, word) => ({ label: 'Init', title: `A plain ${word}. Nothing is stored`, run: (api) => { const d = init[kind](); api.setData(d); if (kind !== 'song') api.send(whole(kind)(d, api.ctx)); } });
  const live = (kind, o) => ({
    key: kind, size: T.size[kind], cols: 3, params: params[kind], init: init[kind], name: (d) => P.text(d), setName: (d, n) => P.putText(d, 0, n), sendParam: sendParam(kind), receive: receive(kind), fromSyx: fromSyx(kind),
    toCommon: TR[kind]?.toCommon, fromCommon: TR[kind]?.fromCommon, ...o,
  });
  const NAMES = (k) => [...k.filter((x) => x !== 'pattern' || T.size.pattern), ...(T.namesFrom ?? [])], SOUND = T.sections?.sound ?? P.SOUND_SECTIONS;
  const program = live('program', {
    page: 'Program', icon: '◆', label: 'Program', autoLoad: true, sections: T.sections?.program ?? P.PROGRAM_SECTIONS, maxTabs: T.sections?.program.length ?? 15, namesFrom: NAMES(['kit', 'pattern', 'program']),
    fetch: (api) => readNow(api, 'program'),
    nameField: nameField('program', 0, 'Name'), note: 'Changes play at once. Store keeps them.',
    emptySection: (s) => (/2$/.test(s) ? 'Oscillator 2 plays in Double mode (Basic).' : null),
    sendAll: { memory: false, label: 'Send', title: 'The whole program into the edit buffer. Nothing is stored', build: whole('program') }, toSyx: (d, ctx) => M.edit(ctx, 'program', d),
    groupInfo: { ...envelopeOf(params.program), ...EQ_INFO, ...FX_INFO('program') }, actions: [initAction('program', 'program'), ...(init.radias ? [{ label: 'Init RADIAS', title: 'A plain RADIAS program, for a bank of RADIAS programs. Nothing is stored', run: (api) => { const d = init.radias(); api.setData(d); api.send(whole('program')(d, api.ctx)); } }] : [])], slots: soundSlots('program', MODE.program),
  });
  const partTable = (kind, word) => ({
    tab: 'parts', label: `${word}s`, count: P.PARTS, section: (i) => `t${i}`, partLabel: (i) => `${word} ${i + 1}`, on: (i, d) => { const s = d[P.partOffset(T, i) + 2] >> 5; return s === 1 || s === 2; },
    columns: [
      ...(kind === 'song' ? [{ label: 'Name', role: 'name', params: [] }] : []), { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Status', params: ['Status'] }, { label: 'MIDI Channel', params: ['MIDI Channel'], role: 'channel' },
      { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Transpose', params: ['Transpose'] }, { label: 'Key zone', params: ['Bottom Key', 'Top Key'] },
    ],
    note: kind === 'song' ? 'Status INT and BTH play the track in the unit; BTH, EXT and EX2 send it to MIDI OUT.' : 'Status INT plays the timbre in the unit; EXT and EX2 send it to MIDI OUT. Gch: the global channel.',
  });
  const combi = live('combi', {
    page: 'Combination', icon: '▤', label: 'Combination', sections: [{ key: 'parts', label: 'Timbres' }, ...SOUND, ...P.partSections('combi')], maxTabs: T.karma ? 12 : 17 + SOUND.length, namesFrom: NAMES(['program', 'pattern']), multi: partTable('combi', 'Timbre'),
    fetch: (api) => readNow(api, 'combi'),
    nameField: nameField('combi', 0, 'Name'), note: 'Changes play at once. Store keeps them.',
    sendAll: { memory: false, label: 'Send', title: 'The whole combination into the edit buffer. Nothing is stored', build: whole('combi') }, toSyx: (d, ctx) => M.edit(ctx, 'combi', d),
    groupInfo: { ...EQ_INFO, ...FX_INFO('combi') }, actions: [initAction('combi', 'combination')], slots: soundSlots('combi', MODE.combi),
  });
  const S = P.songAt(T);
  // a song sent whole: when it is the page's, the page shows it
  const songs = m50Songs(T, M, talk, { first: SONG_PART, onSent: (api, n, s) => {
    unit.mode = null;
    if (n !== unit.song) return;
    unit.details = { n, data: s.data.slice(SONG_PART) }; keep('song', s.data); api.g.setObjectData('song', Uint8Array.from(s.data));
  } });
  async function readSong(api, n) {
    unit.song = n;
    const d = init.song();
    try { d.set(await readItem(api, 'song', 0, n)); } catch (err) { if (err.code === 3) throw new Error(`Song ${pad(n)} is empty. Make it in the ${name} first.`); throw err; }
    const rest = await readItem(api, 'control', 0, n);
    d.set(rest, SONG_PART);
    unit.details = { n, data: rest };
    keep('song', d); await more?.afterRead(api, 'song', d);
    unit.mode = null; // the next change selects this song in the unit
    return d;
  }
  const song = live('song', {
    page: 'Song', icon: '♫', label: 'Song', sections: [{ key: 'parts', label: 'Tracks' }, { key: 'Song', label: 'Song' }, ...SOUND, { key: 'Patterns', label: 'Patterns', rows: { match: /^Pattern U/, title: 'Patterns', head: 'No.' } }, { key: 'RPPR', label: 'RPPR', rows: { match: /^[A-G]#?\d$/, title: 'Keys', head: 'Key' } }, ...(T.sections?.song ?? []), ...(T.trackView ? [{ key: 'Track View', label: 'Track View', rows: { match: /^Row \d/, title: 'Rows', head: 'Row' } }] : []), ...P.partSections('song')], maxTabs: T.karma ? 12 : 21 + SOUND.length,
    namesFrom: NAMES(['program', 'pattern']), multi: partTable('song', 'Track'),
    target: { label: 'Song', title: 'The song this page edits', options: (ctx) => list(SONGS, (n) => [n, `${pad(n)} ${ctx?.names?.song?.get?.(`0:${n}`) ?? ''}`.trim()]), value: () => unit.song, set: (v) => { unit.song = Number(v); } },
    fetch: (api) => readSong(api, unit.song),
    nameField: [nameField('song', 0, 'Name'), ...list(P.PARTS, (t) => nameField('song', S.tracks + S.trackStep * t, `Track ${t + 1}`, { part: t })), ...list(P.PATTERNS, (k) => nameField('song', S.patterns + S.patternStep * k, 'Name', { section: 'Patterns', card: `Pattern U${pad(k, 2)}` }))],
    note: `The settings of a song. Its notes stay in the unit; Save .SNG and Save as MIDI file read them. Songs are lost at power off: save them on the ${name}'s SD card.`,
    sendAll: { memory: true, label: 'Send', title: 'The settings of this page into the song. The notes stay', build: whole('song') }, toSyx: (d, ctx) => [M.data(ctx, 'song', 0, unit.song, d.slice(0, SONG_PART)), M.data(ctx, 'control', 0, unit.song, d.slice(SONG_PART))],
    groupInfo: { ...EQ_INFO, ...FX_INFO('song') }, actions: songs.actions,
    slots: {
      label: 'Songs', banks: [[0, 'Songs']], count: SONGS, slotLabel: (_b, i) => pad(i), name: (d) => P.text(d), writable: () => false, needs: 'reply', recall: (_b, i, ctx) => { unit.mode = MODE.song; unit.song = i; keep('song', null); return [M.setMode(ctx, MODE.song), [0xf3, i]]; },
      fetchName: async (api, _b, i) => { try { return P.text(await readItem(api, 'song', 0, i)); } catch (err) { if (err.code === 3) return ''; throw err; } }, fetch: (api, _b, i) => readSong(api, i),
    },
  });

  // ---------------------------------------------------------------- drum kits and arpeggio patterns: changed in the unit's memory
  const inMemory = (word) => `Changes go into the unit's memory at once and are lost at power off. Store keeps all ${word}.`;
  const byColumn = new Map(params.kit.map((p) => [`${p.note}:${p.column}`, p]));
  const columns = [...new Map(params.kit.filter((p) => p.note === 60).map((p) => [p.column, { key: p.column, label: p.column }])).values()];
  const drumName = (d, n) => { const at = P.keyOffset(T, n), v = (d[at + 2] << 8) | d[at + 3]; return (d[at] & 1 ? T.drumSamples[d[at + 1]]?.[v] : '') ?? ''; };
  const target = (kind, label, title, n, options) => ({ label, title, options, value: () => unit[kind], set: (v) => { unit[kind] = Math.min(n - 1, Number(v)); } });
  const readTarget = (kind) => async (api) => { const d = await readItem(api, kind, ...TARGET[kind]()); remember(kind, d); keep(kind, d); return d; };
  const kit = live('kit', {
    page: 'Drum kits', icon: '▦', label: 'Drum kit', sections: [{ key: 'Keys', label: 'Keys' }], fetch: readTarget('kit'), target: target('kit', 'Kit', 'The kit this page edits', T.kits, (ctx) => P.kitOptions(T, ctx).slice(0, T.kits)),
    kit: {
      label: 'Keys', section: 'Keys', columns, param: (_m, col, note) => byColumn.get(`${note}:${col}`) ?? null, channel: (_m, g) => (g?.ctx?.deviceId ?? 0) & 15,
      maps: (d) => [{ key: 'kit', label: 'Keys', kit: { label: P.text(d), notes: list(P.KEYS, (n) => ({ note: n, label: `${P.noteName(n)} ${drumName(d, n)}`.trim() })) } }],
    },
    nameField: nameField('kit', 0, 'Name'), note: inMemory('drum kits'), sendAll: { memory: true, label: 'Send', title: 'The whole kit into the unit\'s memory, until power off', build: whole('kit') }, toSyx: (d, ctx) => M.data(ctx, 'kit', 0, unit.kit, d),
    slots: itemSlots('kit', 'User kits'), actions: [initAction('kit', 'drum kit')],
  });
  const pattern = !T.size.pattern ? null : live('pattern', {
    page: 'Arpeggio patterns', icon: '⋰', label: 'Arpeggio pattern', sections: [{ key: 'Pattern', label: 'Pattern' }], fetch: readTarget('pattern'),
    target: target('pattern', 'Pattern', 'The pattern this page edits', T.patterns, (ctx) => list(T.patterns, (n) => [n, `${P.patternLabel(n)} ${ctx?.names?.pattern?.get?.(`0:${n}`) ?? ''}`.trim()])),
    groupInfo: { Steps: patternGrid(params.pattern), 'Fixed Notes': { note: FIXED_NOTE_NOTE } }, nameField: nameField('pattern', 0, 'Name'), note: inMemory('arpeggio patterns'),
    sendAll: { memory: true, label: 'Send', title: 'The whole pattern into the unit\'s memory, until power off', build: whole('pattern') }, toSyx: (d, ctx) => M.data(ctx, 'pattern', 0, unit.pattern, d), slots: itemSlots('pattern', 'User patterns'), actions: [initAction('pattern', 'pattern')],
  });

  more = T.moreObjects?.({ T, M, talk, live, slots, itemSlots, target, readTarget, init, params, nameField, whole, keep }) ?? null;

  // ---------------------------------------------------------------- global
  const global = live('global', {
    page: 'Global', icon: '⚙', label: 'Global', sections: T.sections?.global ?? P.GLOBAL_SECTIONS, autoLoad: true, namesFrom: [], nameField: P.globalNames(T),
    fetch: async (api) => { const d = await readItem(api, 'global', 0, 0); keep('global', d); return d; },
    note: `${T.globalNote ?? 'Changes'} go with Send, which stores all global settings.`,
    sendAll: { memory: true, label: 'Send', title: 'Store all global settings in the unit', build: whole('global') }, toSyx: (d, ctx) => M.data(ctx, 'global', 0, 0, d), toCommon: undefined, fromCommon: undefined,
  });

  // ---------------------------------------------------------------- the library, dumps
  const KIND_OBJECT = { program: 'program', combi: 'combi', cue: 'cue', kit: 'kit', pattern: 'pattern', global: 'global', ...Object.fromEntries((more?.objects ?? []).map((o) => [o.key, o.key])) };
  const Word = { program: 'Program', combi: 'Combination', kit: 'Drum kit', pattern: 'Arpeggio pattern', global: 'Global settings', ...extra('word') };
  function libraryItems(msgs) {
    return msgs.flatMap((raw, k) => {
      const m = M.parse(raw), ctx = { deviceId: m?.ch ?? 0 };
      if (m?.fn === FN.edit && KIND_OBJECT[m.kind] && m.data.length >= T.size[m.kind]) return [{ key: `${k}`, label: `${Word[m.kind]} (edit buffer)`, name: P.text(m.data), object: m.kind, data: m.data.slice(0, T.size[m.kind]), msgs: [raw] }];
      if ((m?.fn === FN.edit || m?.fn === FN.data) && m.kind === 'song') { const d = fromSyx('song')([raw, ...msgs.slice(k + 1, k + 2)]); if (d) return [{ key: `${k}`, label: 'Song settings', name: P.text(d), object: 'song', data: d, msgs: [raw] }]; }
      if (m?.fn === FN.data && m.kind === 'drum') return [{ key: `${k}`, label: `Drum pattern ${M.slot('drum', 0, m.n)}`, name: P.text(m.data), msgs: [raw, ...msgs.slice(k + 1).filter((x) => { const y = M.parse(x); return y?.fn === FN.data && y.kind === 'drumEvents' && y.n === m.n; })] }];
      if (m?.kind === 'drumEvents' || (m?.fn === FN.keep && m.kind === 'drum')) return [];
      const items = M.items(m).filter((it) => KIND_OBJECT[it.kind] || EXTRA[it.kind]);
      if (!items.length) return [{ key: `${k}`, label: m?.kind === 'control' ? 'Song details' : m?.kind === 'events' ? 'Song notes' : `Message ${k + 1}`, name: '', msgs: [raw] }];
      return items.map((it) => ({ key: `${k}:${it.kind}:${it.bank}:${it.n}`, label: `${Word[it.kind]} ${M.slot(it.kind, it.bank, it.n)}`.trim(), name: it.kind === 'global' || it.kind === 'geTemplate' ? '' : P.text(it.data), ...(KIND_OBJECT[it.kind] ? { object: it.kind } : {}), data: it.data, msgs: it.kind === 'formant' ? [raw, M.keep(ctx, 'formant', it.bank, it.n)] : items.length === 1 ? [raw] : [M.data(ctx, it.kind, it.bank, it.n, it.data)] }));
    });
  }
  const step = (entry, bytes, kind, size, all = true) => ({ request: entry, entry, label: entry, group: entry, bytes, accept: (raw) => { const m = M.parse(raw); return m?.fn === FN.data && m.kind === kind && !!m.all === all; }, expect: 1, seconds: (size * 1.15) / 3125, timeout: 5000 + (size * 1.15) / 2.5 });
  const fullDump = [
    step('Global settings', (ctx) => M.request(ctx, 'global', 0, 0), 'global', T.size.global, false),
    ...KITS.map((k, b) => step(`Drum kits ${M.slot('kit', 0, k.from)}-${M.slot('kit', 0, k.from + k.count - 1)}`, bankRequest('kit', b), 'kit', k.count * T.size.kit)), ...(T.size.pattern ? [step('Arpeggio patterns', bankRequest('pattern', 0), 'pattern', T.patterns * T.size.pattern)] : []),
    ...banksOf(T, 'program').map((b) => step(`Programs ${b.label.trim()}`, bankRequest('program', b.id), 'program', 128 * T.size.program)), ...banksOf(T, 'combi').map((b) => step(`Combinations ${b.label.trim()}`, bankRequest('combi', b.id), 'combi', 128 * T.size.combi)),
  ];
  const requests = fullDump.map((s) => ({ label: s.label, bytes: s.bytes }));
  for (const [label, entry, bytes, kind, size, optional] of more?.dump ?? []) fullDump.push({ ...step(label, bytes, kind, size, false), entry, group: optional ?? entry, ...(optional ? { optional } : {}) });
  // ---------------------------------------------------------------- a .PCG of the unit as it is
  const PCG_WORD = { program: 'Programs', combi: 'Combinations', kit: 'Drum kits', pattern: 'Arpeggio patterns', global: 'Global settings', drum: 'Drum patterns', ...extra('title') };
  /** Whole kinds, read bank by bank -> what writePcg takes. */
  async function readForPcg(api, kinds) {
    const jobs = kinds.flatMap((k) => (k === 'global' || k === 'drum' ? [[k, 0]] : (k === 'program' || k === 'combi' ? banksOf(T, k).map((b) => b.id) : k === 'kit' ? [...KITS.keys()] : k === 'formant' ? list(bankCount.formant, (n) => n) : [0]).map((b) => [k, b]))), sets = {};
    try {
      for (const [i, [k, b]] of jobs.entries()) {
        if (k === 'drum') { sets.drum = []; for (let n = 0; n < readable(T); n++) { api.g.setBusy?.(1, `Reading drum patterns: ${n + 1} of ${readable(T)}`); const data = await drums.read(api, n); if (drums.has(data)) sets.drum.push({ n, data }); } continue; }
        api.g.setBusy?.(1, `Reading ${PCG_WORD[k].toLowerCase()}${k === 'program' || k === 'combi' ? `, bank ${P.bankLabel(T, k, b)}` : ''} (${i + 1} of ${jobs.length})`);
        (sets[k] ??= []).push(...(k === 'global' ? [await readItem(api, 'global', 0, 0)] : k === 'formant' ? [await readItem(api, 'formant', 0, b)] : (await readBank(api, k, b)).map((it) => it.data)));
      }
    } finally { api.g.setBusy?.(0); }
    return sets;
  }
  global.actions = [{
    label: 'Save PCG...', title: `Read the ${name}'s memory and save it as its own .PCG file`, needs: 'reply',
    run: async (api) => {
      const f = await api.form('Save PCG', [{ key: 'what', label: 'What', type: 'select', value: 'all', options: [{ value: 'all', label: 'Everything' }, ...pcgKinds(T).map((k) => ({ value: k, label: PCG_WORD[k] }))] }], 'Read and save', api.ctx?.link?.key === 'din' ? `Everything takes about ${Math.round(ALL / 3125 / 60)} minutes over MIDI.` : 'Of the user drum patterns, U000 to U255 are in it: the unit does not send the others on request.');
      if (f) downloadBlob(writePcg(T, await readForPcg(api, f.what === 'all' ? pcgKinds(T) : [f.what])), `${name}.PCG`);
    },
  }];
  const WRITES = new Set([FN.data, FN.edit, FN.keep, FN.store]);
  const isMsg = (raw) => !!M.parse(raw), REQUESTS = new Set([FN.modeRequest, FN.request, FN.editRequest]);
  /** The pause the unit needs after a message, in milliseconds; the time on a cable comes on top (pacing.js). Its own times are not known: guesses. */
  function gapAfter(b) {
    if ((b[0] & 0xf0) === 0xc0) return 250;
    const m = M.parse(b);
    if (!m) return 0;
    if (m.fn === FN.setMode) return 250;
    if (m.fn === FN.keep || m.fn === FN.store) return 1500;
    return WRITES.has(m.fn) ? (m.all ? 1500 : 150) : 0;
  }
  /** The bytes of a complete dump, as they go over a cable (8 for every 7). */
  const ALL = (8 / 7) * (128 * (banksOf(T, 'program').length * T.size.program + banksOf(T, 'combi').length * T.size.combi) + T.kits * T.size.kit + (T.size.pattern ? T.patterns * T.size.pattern : 0) + T.size.global + (more?.dump ?? []).reduce((n, [, , , , size]) => n + size, 0));
  const usbPort = (n) => usb.test(n || '');
  const link = ({ output = '', input = '' } = {}) => (usbPort(output || input)
    ? { key: 'usb', label: `USB (${name})`, short: 'USB', can: ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock'], note: 'USB: all messages, both ways.' }
    : { key: 'din', label: `MIDI ("${output || input}")`, short: 'DIN', can: ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock'], note: `MIDI IN and OUT: all messages, both ways. All data takes about ${Math.round(ALL / 3125 / 60)} minutes.` });
  const filesOf = m50Files(T, M, { items: { ...Word, drum: 'Drum pattern' }, text: P.text, drums });

  const def = {
    unitSetup, coverage, gapAfter, link, ports: { input: usb, output: usb }, beforeWrite, libraryItems, fullDump, unitName: name, deviceIds: [T.id],
    linkNeeds: { reply: 'a two-way connection (USB, or MIDI IN and OUT)' },
    simulate: () => simulateM50(T, params, init), sysex: { manufacturer: [0x42], model: T.head ?? [0, 1, T.product], deviceIdDefault: 0 },
    describe: M.describe, refusal: korgRefusal((raw) => M.parse(raw)?.fn, { [FN.answer]: (raw) => { const c = M.parse(raw).code; return c ? T.refused?.[c] ?? REFUSED[c] ?? `error ${c}` : null; }, 0x22: null, 0x26: null }), neverSend: M.never, skipOnSend: M.never, recognise: isMsg, isOwn: (raw) => isMsg(raw) || !!M.identity(raw), isRequest: (raw) => REQUESTS.has(M.parse(raw)?.fn), identity: (raw) => !!M.identity(raw),
    describeIdentity: (raw) => { const i = M.identity(raw); return i ? `Korg ${name} (global channel ${i.channel + 1})` : null; },
    /** The unit answers every write (the M3: a mode change too): 24 with 0, or why not. */
    awaitOnSend: (b) => { const m = M.parse(b); return m && (WRITES.has(m.fn) || (T.modeAnswers && m.fn === FN.setMode)) ? { timeout: m.all ? 30000 : 10000, answer: (raw) => M.parse(raw)?.fn === FN.answer, ok: (raw) => M.parse(raw)?.code === 0 } : null; },
    files: [...filesOf.files, ...(more ? [more.kge(filesOf.storeSet)] : []), songs.file], readFile: (file, b) => songs.readFile(b) ?? filesOf.readFile(file, b), objects: [program, combi, song, songs.cue, kit, ...(pattern ? [pattern] : []), ...(more?.objects ?? []), global, realtime(T, name)], pages: [drums.page],
    requests: [
      { label: 'Current program', bytes: (ctx) => M.editRequest(ctx, 'program') }, { label: 'Current combination', bytes: (ctx) => M.editRequest(ctx, 'combi') }, { label: 'Current song', bytes: (ctx) => M.editRequest(ctx, 'song') }, { label: 'Mode', bytes: (ctx) => M.modeRequest(ctx) },
      ...requests,
    ],
  };
  return { def, test: { T, M, talk, unit, params, init, TR, have, details, applyChange, libraryItems, files: filesOf, songs, drums, readForPcg, REFUSED, more, readItem } };
}

/** The steps as the Korg arpeggiators' grid; here the length stands at 25. */
function patternGrid(params) {
  const g = arpGrid(params);
  return { ...g, note: TONES_NOTE, pattern: ({ data }) => ({ ...g.pattern({ data }), end: Math.max(1, Math.min(P.STEPS, data[P.ARP_AT.head + 1])) }) };
}
