// Korg microX and X50 (one OS, 1.05) and the TRITON Le (OS 1.5.1, their ancestor): the definition of each model, built
// from what differs between them (korg-microx-model.js): programs, combinations, multis (the TRITON Le: songs and cue
// lists), global settings, drum kits, arpeggio patterns and (the microX only) external control sets, every value as the
// unit's own screens show it (read from the OS images: re/korg/microx/work/fw_params.md, re/korg/triton/work/notes.txt),
// the UTILITY commands, Korg's microX / X50 Editor files and PCG import / export, and the realtime controls. Over USB
// ("<model> 1 KEYBOARD" / "<model> 1 SOUND") or MIDI IN / OUT (the TRITON Le: MIDI only).
// docs/devices/korg-microx.md, docs/devices/korg-x50.md, docs/devices/korg-triton-le.md; the definitions: korg-microx.js,
// korg-x50.js, korg-triton-le.js.
//
// Modules: -midi (messages, mode, asking, connections), -params / -data (the tables from the OS image), -objects (the
// parameters of each object and how a change is sent), -commands (the UTILITY menus), -library (Branch Library, Korg's
// files), -sim (the simulator), -translate (the Head Library's shared model), -files / -pcg (Korg's file formats).
//
// What the modules keep of the unit (its mode, the kit / pattern / set in the editor, the Performance Editor's values)
// is one for both models: one microX or X50 is edited at a time.

import * as X from './korg-microx-data.js';
import { sizeOf, programLabel, gmDrumKit, kitOptions, arpOptions, arpLabel, specText, EFFECT_BLOCKS } from './korg-microx-params.js';
import * as M from './korg-microx-midi.js';
import * as O from './korg-microx-objects.js';
import * as SIM from './korg-microx-sim.js';
import * as C from './korg-microx-commands.js';
import { libraryFor, keyOf } from './korg-microx-library.js';
import { kitLabel, kitCount, gmKitCount } from './korg-microx-model.js';
import * as S from './korg-tritonle-seq.js';
import { microxTranslator, patternToCommon, patternFromCommon, cueListToCommon, cueListFromCommon } from './korg-microx-translate.js';
import { blockChain } from './fx-blocks.js';
import { h, toast } from '../../core/ui/dom.js';
import { readBankNames, objectApi } from '../generic/objects.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { KORG_X_SETUP, KORG_TRITON_LE_SETUP } from './unit-setup-common.js';

const { unit } = M;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n, w = 3) => String(n).padStart(w, '0');
const PB = ['A', 'B', 'C', 'D', 'E'];
const [IFX, MFX1, MFX2] = EFFECT_BLOCKS;

/** The definition of a model (MICROX, X50 or TRITON_LE) and what the tests look at: { def, test }. */
export function buildKorgX(model) {
  const msg = M.msgFor(model);
  const L = libraryFor(model);
  const who = model.name;
  const SZ = sizeOf(model);
  const LE = !!model.song; // the TRITON Le: songs (the sequencer memory) in place of the multis
  const MODES = M.modesOf(model);

  // ------------------------------------------------------------------ parameters
  const PROGRAM = O.programParams(model);
  const COMBI = O.soundParams('combination', model);
  const MULTI = O.soundParams('multi', model);
  const GLOBAL = O.globalParams(model);
  const KIT = O.kitParams(model);
  const ARP = O.arpParams(model);
  const EXT = model.ext ? O.extParams() : []; // the X50 has no external control sets
  const P = { program: PROGRAM, combination: COMBI, multi: MULTI, drumkit: KIT };
  const TR = microxTranslator(P, model);

  // ------------------------------------------------------------------ keeping the unit's edit buffers in step
  // What the unit holds for each object, as far as the editor knows (read from it or sent whole). A change sends a
  // parameter change only when everything else is the same as the unit's copy; otherwise (a sound opened from a slot, a
  // file or the Head Library, a command's result) the whole object goes first.
  const synced = {};
  const keep = (object, d) => { synced[object] = d ? Uint8Array.from(d) : null; };
  function inStep(object, p, data) {
    const s = synced[object];
    if (!s || s.length !== data.length || p.offset == null) return false;
    const lo = p.offset;
    const hi = lo + (p.fx ? 0x12 : (p.size || 1));
    for (let i = 0; i < data.length; i++) if ((i < lo || i >= hi) && s[i] !== data[i]) return false;
    return true;
  }
  const MODE_OF = { program: 3, combination: 1, multi: 4 };
  const isSynced = (object, data) => { const s = synced[object]; return !!s && s.length === data.length && s.every((x, i) => x === data[i]); };
  function liveSend(object) {
    // the TRITON Le's song whole: the sequencer memory read first, then written with the page's song (null: nothing now)
    const base = O.liveSend(object, LE && object === 'multi' ? (ctx, d) => songLive(ctx, d) : null);
    const copy = O.copyChange(object);
    return (p, v, data, ctx) => {
      // a copy, not the page's own data (the Generator's changes from the sound sent before, the speed test's one-change
      // copies, a probe): the change alone, as asked; nothing is remembered, and a probe with the page's values leaves
      // the mode as known
      const page = ctx?.data?.[object];
      const probe = !ctx?.data; // no editor behind the call (the speed card choosing its method)
      if (probe || (page && data !== page)) {
        const was = unit.mode;
        const out = copy(p, v, data, ctx);
        if (probe || (page.length === data.length && page.every((x, i) => x === data[i]))) unit.mode = was;
        return out;
      }
      // nothing changed (a caller trying what a change would send, e.g. the self-tests): the mode stays as known
      const unchanged = isSynced(object, data);
      const was = unit.mode;
      if (!inStep(object, p, data) && [MODE_OF[object], MODE_OF[object] - 1].includes(unit.mode)) unit.mode = null; // send it whole
      keep(object, data);
      const out = base(p, v, data, ctx);
      if (unchanged) unit.mode = was;
      // a refusal soon after (the unit left Sequencer mode on its panel): the song goes again as the memory read first
      if (LE && object === 'multi' && unit.last?.object === 'multi') unit.last.retry = () => songWhole(data, ctx);
      return out;
    };
  }
  // the TRITON Le's song: the mode change now, the sequencer memory read first and written with it (songWhole)
  const wholeIn = (object) => (data, ctx) => { keep(object, data); return LE && object === 'multi' ? songWhole(data, ctx) : O.wholeIn(object)(data, ctx); };
  // a drum kit, pattern or external control set: a change goes to the item in the unit's memory (53 / 6D / 6F); the
  // whole item (52 / 69 / 6E, one item) when the editor's copy is not the unit's
  const ITEM = {
    drumkit: { n: () => O.kitState.kit, whole: (ctx, d, n) => msg.kits(ctx, d, 1, n), send: O.kitSend },
    arppattern: { n: () => O.arpState.pattern, whole: (ctx, d, n) => msg.arps(ctx, d, 1, n), send: O.arpSend },
    setup: { n: () => O.extState.set, whole: (ctx, d, n) => msg.exts(ctx, d, 1, n), send: O.extSend },
  };
  const itemWhole = (object) => (d, ctx) => { keep(object, d); return [ITEM[object].whole(ctx, d, ITEM[object].n())]; };
  function itemSend(object) {
    return (p, v, data, ctx) => {
      if (p.test !== undefined) return p.send(v, ctx);
      const same = inStep(object, p, data);
      const unchanged = isSynced(object, data);
      const was = unit.mode;
      keep(object, data);
      if (!same || p.spare || p.si == null) return itemWhole(object)(data, ctx);
      const out = ITEM[object].send(p, v, data, ctx) ?? itemWhole(object)(data, ctx);
      if (unchanged) unit.mode = was;
      return out;
    };
  }

  // ------------------------------------------------------------------ reading
  const current = (object, request, want) => M.serial(async (api) => {
    await M.modeNow(api);
    const d = M.dumpData(await M.ask(api, request(api.ctx), want)).slice(0, SZ[object]);
    keep(object, d);
    return d;
  });
  const stored = (object, n) => M.serial(async (api) => { const d = await C.readStoredNow(api, object, 0, n()); keep(object, d); return d; });
  /** Names of a whole bank from one dump; `count`: the items in it (a bank of 128 is not every program). */
  const scan = (object, request, want, count = null) => M.serial(async (api, bank, onName) => {
    const size = keyOf(object) === 'setup' ? SZ.extcontrol : SZ[object];
    const d = M.dumpData(await M.ask(api, request(api.ctx, bank), want, count ? Math.ceil((count * size * 8) / 7) + 16 : undefined));
    for (let i = 0; (i + 1) * size <= d.length; i++) onName(i, O.nameOf(d.subarray(i * size, (i + 1) * size)));
  });
  /** One stored item's name (one small dump: over DIN the page's own reads go in between, row 78). */
  const nameOne = (object) => M.serial(async (api, bank, i) => O.nameOf(await C.readStoredNow(api, object, bank, i)));
  /** Over DIN MIDI the names read in the background go item by item (a bank of programs is 21 s on the wire; one
   *  program 0.5 s), so a page opened meanwhile is read at once; over USB a bank is one dump. */
  const bySlot = (ctx) => ctx?.link?.key === 'din';
  function fromSyx(object, single, many) {
    return (msgs) => {
      const m = msgs.find((r) => M.fn(r) === single) || msgs.find((r) => many.includes(M.fn(r)));
      if (!m) return null;
      let d = M.dumpData(m);
      if (M.fn(m) === 0x50) d = L.allParts(d)[object]?.[0] ?? (object === 'global' ? L.allParts(d).global : null);
      const size = object === 'setup' ? SZ.extcontrol : SZ[object];
      return d && d.length >= size ? d.slice(0, size) : null;
    };
  }
  // ------------------------------------------------------------------ what the unit sends
  // Two-way editing, as Korg's editor: a change made on the unit (41 / 53 / 6D / 6F) or a dump it sends (after a write,
  // the stored item) moves the page.
  const s14 = (hi, lo) => { const v = (hi << 7) | lo; return v & 0x2000 ? v - 0x4000 : v; };
  const ADDRESS = {};
  function addressOf(object) {
    if (ADDRESS[object]) return ADDRESS[object];
    const m = new Map();
    const params = { program: PROGRAM, combination: COMBI, multi: MULTI, drumkit: KIT, arppattern: ARP, setup: EXT }[object] || [];
    for (const p of params) {
      if (p.spare || p.si == null || p.test !== undefined || p.perf !== undefined) continue;
      const k = object === 'drumkit' ? `${p.note}:${p.si}` : object === 'arppattern' ? `${p.step ?? 0}:${p.tone ?? 0}:${p.si}` : object === 'setup' ? String(p.si) : p.sg >= 0 ? `${p.sg}:${p.si}` : null;
      if (k != null && !m.has(k)) m.set(k, p);
    }
    ADDRESS[object] = m;
    return m;
  }
  // A play mode's 41 (the panel in PROG PLAY / COMBI PLAY, e.g. ARP ON/OFF: 41 02 00 01 00 01 00 vv) names the edit
  // mode's parameter through the OS's tables (re/korg/microx/work/fw_params.md section 2): Prog Play group 1 / 2 = Prog
  // Edit 1C / 1D (arp common, arpeggiator), group 3 index 0-4 = group 00 index 14, 15, 22, 25, 26 (table 0x0C14853C);
  // Combi Play group g < 0B = Combi Edit g + 1, group 0B index 0-4 = group 00 index 6, 7, 14, 15, 16 (table 0x0C148546).
  // (the TRITON Le: group 3 index 0-3 = 14, 15, 22, 25; group 0B index 0-3 = 6, 7, 14, 15: no Arp.Length Control)
  const PROG_PLAY_3 = model.progPlay3 ?? [14, 15, 22, 25, 26];
  const COMBI_PLAY_0B = model.combiPlay0b ?? [6, 7, 14, 15, 16];
  /** The edit mode's sg:si of a 41 from the unit, or null when it is not about this object. */
  function editKey(object, mm, sg, si) {
    if ((object === 'program' && mm === 3) || (object === 'combination' && mm === 1) || (object === 'multi' && mm === 4)) return `${sg}:${si}`;
    if (object === 'program' && mm === 2) {
      if (sg === 1 || sg === 2) return `${sg + 0x1b}:${si}`;
      if (sg === 3 && si < PROG_PLAY_3.length) return `0:${PROG_PLAY_3[si]}`;
      return null;
    }
    if (object === 'combination' && mm === 0) {
      if (sg < 0x0b) return `${sg + 1}:${si}`;
      if (sg === 0x0b && si < COMBI_PLAY_0B.length) return `0:${COMBI_PLAY_0B[si]}`;
    }
    return null;
  }
  const DUMP_OF = LE ? { program: 0x40, combination: 0x49 } : { program: 0x40, combination: 0x49, multi: 0x4a };
  /** The page's data after what the unit sent, or null when it is not about this page. */
  function incoming(object, raw, data) {
    const f = M.fn(raw);
    const put = (p, v) => {
      if (!p || !data) return null;
      const d = Uint8Array.from(data);
      writeParam(d, p, v);
      keep(object, d);
      return d;
    };
    if (f === 0x41 && raw.length >= 13) {
      const mm = raw[5];
      const sg = raw[7];
      const si = (raw[8] << 7) | raw[9];
      const v = s14(raw[10], raw[11]);
      if (object === 'program' && mm === 2 && sg === 0 && si < 8) { O.perf.values[si] = v; return Uint8Array.from(data); }
      return put(addressOf(object).get(editKey(object, mm, sg, si)), v);
    }
    if (f === 0x53 && object === 'drumkit' && raw.length >= 12 && raw[5] === O.kitState.kit) return put(addressOf(object).get(`${Math.max(0, raw[6] - 12)}:${raw[8]}`), s14(raw[9], raw[10]));
    if (f === 0x6d && object === 'arppattern' && raw.length >= 15 && ((raw[6] << 7) | raw[7]) === O.arpState.pattern) return put(addressOf(object).get(`${raw[8]}:${raw[9]}:${raw[11]}`), s14(raw[12], raw[13]));
    if (f === 0x6f && object === 'setup' && raw.length >= 11 && raw[5] === O.extState.set) return put(addressOf(object).get(String(raw[7])), s14(raw[8], raw[9]));
    if (LE && f === 0x48 && (object === 'multi' || object === 'cuelist')) return seqIncoming(object, raw);
    if (DUMP_OF[object] === f) {
      const d = M.dumpData(raw).slice(0, SZ[object]);
      if (d.length < SZ[object]) return null;
      keep(object, d);
      return d;
    }
    return null;
  }
  const receive = (object) => (raw, data, ctx) => {
    // a mode button on the unit (PROGRAM [A]..[GM] -> 4E 02, COMBINATION [A]..[C] -> 4E 00, checked on the unit): the
    // mode moves, and the program or combination in the edit buffer may be another one now, so the next change sends
    // the page's object whole
    if (M.fn(raw) === 0x4e && raw[5] !== unit.mode) {
      for (const o of ['program', 'combination', 'multi']) keep(o, null);
      M.noteUnit(raw);
      unit.api?.g?.renderStatus?.();
      return null;
    }
    M.noteUnit(raw);
    O.afterRefusal(object, raw, data, ctx);
    return incoming(object, raw, data);
  };

  // ------------------------------------------------------------------ pictures
  const fxName = (d, b) => `${(X.EFFECT_TYPES[d[b.type]] ?? '---').slice(0, 14)}${d[b.type + 1] & 0x40 ? '' : ' off'}`;
  /** The insert effect, the two master effects (sends) and the master EQ, as on the routing pages. */
  function fxChain({ data }) {
    return h('div.fx-chain', blockChain([
      { label: 'IFX', sub: fxName(data, IFX) }, { label: 'MFX1 (send 1)', sub: fxName(data, MFX1) },
      { label: 'MFX2 (send 2)', sub: fxName(data, MFX2) }, { label: 'Master EQ', sub: '3-band' },
    ], { perRow: 2, w: 84 }));
  }
  const FX_INFO = {
    'IFX Setup': { draw: fxChain, note: 'The insert effect, then the sends to the two master effects (in parallel, or chained) and the master EQ.' },
    'MFX Setup': { draw: fxChain },
  };
  const COMMON_SECTIONS = ['Common', 'Arp/Ctrls', 'InsertFX', 'MasterFX'].map((k) => ({ key: k, label: k }));

  // ------------------------------------------------------------------ UTILITY commands: the result sent as the unit takes it
  async function done(api, d) {
    const object = api.obj.key;
    api.setData(d);
    if (object === 'program' || object === 'combination' || object === 'multi') api.send(wholeIn(object)(d, api.ctx));
    else if (ITEM[object]) api.send(itemWhole(object)(d, api.ctx));
  }
  const commands = (object) => C.commandActions(object, P, done, model);
  const initAction = (object, make, label) => ({
    label: 'Init', title: `Load ${label} (the ${who}'s own) into the editor and its edit buffer`,
    run: (api) => { const d = make(); api.setData(d); api.send(wholeIn(object)(d, api.ctx)); },
  });

  // ------------------------------------------------------------------ slots
  const GM = model.gmBank; // the GM bank's number (G), g(d) the next: 5 / 6 on the microX and X50, 4 / 5 on the TRITON Le
  const PROGRAM_SLOT_BANKS = [...PB.slice(0, model.programBanks).map((b, i) => [i, b]), [GM, 'G (GM)'], [GM + 1, 'g(d) (GM drums)']];
  const programSlots = {
    label: 'Programs', banks: PROGRAM_SLOT_BANKS, count: 128, name: O.nameOf,
    slotLabel: (bank, i) => programLabel((bank << 7) | i, false, model),
    names: (bank) => (bank === GM ? X.GM_PROGRAMS.slice(0, 128) : bank === GM + 1 ? Array.from({ length: 128 }, (_, i) => X.GM_DRUM_KITS[gmDrumKit(i)]) : null),
    fetch: M.serial(async (api, bank, i) => {
      if (bank < model.programBanks) return C.readStoredNow(api, 'program', bank, i);
      // the GM banks are not in memory: selected, then the edit buffer read
      api.send([...M.enterMode(api.ctx, 2, null, [2]), ...M.selectMessages(api.ctx, 'program', bank, i, model)]);
      await wait(200);
      const d = M.dumpData(await M.ask(api, msg.programRequest(api.ctx), 0x40)).slice(0, SZ.program);
      keep('program', d);
      return d;
    }),
    scanBank: scan('program', (ctx, bank) => msg.programsRequest(ctx, 1, bank, 0), 0x4c, 128),
    fetchName: nameOne('program'), bySlot,
    scannable: (bank) => bank < model.programBanks,
    recall: (bank, i, ctx) => { keep('program', null); return [...M.enterMode(ctx, 2, null, [2]), ...M.selectMessages(ctx, 'program', bank, i, model)]; },
    // as Korg's Write Program: in and out of PROG EDIT (the Performance Editor's offsets go), the program, the write
    store: (bank, i, ctx, d) => { keep('program', d); unit.mode = 2; return [msg.mode(ctx, 3), msg.mode(ctx, 2), msg.program(ctx, d), msg.writeProgram(ctx, bank, i)]; },
    writable: (bank) => bank < model.programBanks,
    needs: 'reply',
    note: (bank, ctx) => (bank < model.programBanks
      ? `Play selects the program (bank select and program change on the global channel, ${((ctx?.deviceId ?? 0) & 15) + 1}). Store writes it (Memory Protect off).`
      : `${bank === GM + 1 ? 'Nine drum kits, each on several numbers. ' : ''}The GM programs are in the ${who}'s ROM, so their names are already listed: Play and Edit select them; Store into banks A-${PB[model.programBanks - 1]}.`),
  };
  const combiSlots = {
    label: 'Combinations', banks: PB.slice(0, 3).map((b, i) => [i, b]), count: 128, name: O.nameOf,
    slotLabel: (bank, i) => `${PB[bank]}${pad(i)}`,
    fetch: M.serial((api, bank, i) => C.readStoredNow(api, 'combination', bank, i)),
    scanBank: scan('combination', (ctx, bank) => msg.combisRequest(ctx, 1, bank, 0), 0x4d, 128),
    fetchName: nameOne('combination'), bySlot,
    recall: (bank, i, ctx) => { keep('combination', null); return [...M.enterMode(ctx, 0, null, [0]), ...M.selectMessages(ctx, 'combination', bank, i, model)]; },
    store: (bank, i, ctx, d) => { keep('combination', d); unit.mode = 0; return [msg.mode(ctx, 0), msg.combi(ctx, d), msg.writeCombi(ctx, bank, i)]; },
    writable: () => true,
    needs: 'reply',
    note: 'Play selects the combination; Store writes it (Memory Protect off).',
  };
  const multiSlots = {
    label: 'Multis', banks: [[0, 'Multi']], count: 128, name: O.nameOf, slotLabel: (_b, i) => pad(i),
    fetch: M.serial((api, _b, i) => C.readStoredNow(api, 'multi', 0, i)),
    scanBank: scan('multi', (ctx) => msg.multisRequest(ctx, 0, 0), 0x48),
    fetchName: nameOne('multi'), bySlot,
    recall: (_b, i, ctx) => { keep('multi', null); return [...M.enterMode(ctx, 4, null, [4]), ...M.selectMessages(ctx, 'multi', 0, i)]; },
    store: (_b, i, ctx, d) => { keep('multi', d); unit.mode = 4; return [msg.mode(ctx, 4), msg.multi(ctx, d), msg.writeMulti(ctx, i)]; },
    writable: () => true,
    needs: 'reply',
    note: 'Play selects the multi (Song Select); Store writes it (Memory Protect off).',
  };
  /** A drum kit, pattern or external control set: Edit reads it, Store writes the editor's copy over it. */
  function itemSlots(object, label, count, slotLabel, request, want, state, key) {
    return {
      label, banks: [[0, label]], count, slotLabel, name: O.nameOf,
      fetch: M.serial(async (api, _b, i) => { state[key] = i; const d = await C.readStoredNow(api, object, 0, i); keep(object, d); return d; }),
      scanBank: scan(object, request, want),
      fetchName: nameOne(object), bySlot,
      store: (_b, i, ctx, d) => { state[key] = i; keep(object, d); return [ITEM[object].whole(ctx, d, i)]; },
      writable: () => true,
      needs: 'reply',
      note: `Edit reads it into the page (the page then edits it on the ${who}); Store writes the page over it.`,
    };
  }

  // ------------------------------------------------------------------ the TRITON Le's sequencer (songs, cue lists)
  // Its songs and cue lists live in the sequencer memory, which one dump carries (18 -> 48: every song, every cue list;
  // korg-tritonle-seq.js). The Song page is the current song's record: a change goes as a 41 in Sequencer mode (the OS
  // writes it into the song); the song whole, Store and a cue list go as the whole sequencer memory (a 48 replaces every
  // song and cue list), so each such write reads the memory from the unit first and puts the page's song or cue list
  // into what it read (seqWrite). Songs are made, and their events recorded, on the unit; the editor edits the songs
  // there are.
  // seq.image: the memory as last read or written (names on the pages; the .syx export); seq.song: the page's song
  // number (Edit, the song read, Store); seq.api: the api of the last read (a write's read and send go through it)
  const seq = { image: null, song: null, api: null };
  // a .SNG sent or saved from the library: the sequencer memory the unit now holds (null: read it again)
  if (LE) L.hooks.seqSent = (image) => { seq.image = image; };
  const seqNeedsRead = `Read the ${who}'s songs first (the sequencer memory goes back as one dump, with every song in it).`;
  const readSeqNow = async (api) => {
    seq.api = api;
    await M.modeNow(api); // no unit: this fails at once, not after the long dump's timeout
    const raw = await M.ask(api, msg.seqRequest(api.ctx), 0x48, S.SEQ_WIRE_MAX);
    seq.image = M.dumpData(raw);
    return seq.image;
  };
  const seqMessage = (ctx, image) => msg.seq(ctx, image, S.seqSize(image));
  /** image -> the image with `rec` as song n (the page's song when n is null, else the current one), song n current. */
  const songInto = (rec, n = null) => (image) => {
    const at = n ?? seq.song ?? S.currentSong(image);
    const next = S.withSong(image, at, S.withRouting(rec)); // INT / EXT in step with the tracks' Status, as the OS keeps them
    if (!next) throw new Error(`S${pad(at)} is not a song on the ${who} (songs are made on the ${who}).`);
    return S.withCurrent(next, at);
  };
  const cueInto = (rec, k) => (image) => {
    const next = S.withCue(image, k, rec);
    if (!next) throw new Error(`Cue list C${pad(k, 2)} could not be put into the ${who}'s sequencer memory.`);
    return next;
  };

  // Every write of the whole sequencer memory starts from a fresh read: the memory is read from the unit, the page's
  // song or cue list goes into that image, and that image goes back. Songs made or changed on the unit, or sent from the
  // Branch Library or a .SNG since the page read the memory, stay. When the read fails nothing is written. The builders
  // the pages call are synchronous: they queue the write (seqJob.pending, by key: the page's song, a Store, a cue list;
  // a newer write of the same key replaces the older) and send only the mode change at once. Each write reads again.
  const seqJob = { running: null, pending: new Map(), last: null };
  const ownApi = (a) => !!a?.g?.client && a.g.connected !== false && (a.g.def === def || a.g.def?.identity === def.identity);
  const seqApi = () => [seq.api, unit.api].find(ownApi) || null;
  const say = (api, text, kind) => { try { (api.toast || toast)(text, kind, kind === 'good' ? 5000 : 9000); } catch { /* no page here */ } };
  const writeSeqOnce = M.serial(async (api, job) => {
    let image;
    api.g.setBusy?.(1, `Reading the ${who}'s sequencer memory before writing ${job.what}`);
    try { image = await readSeqNow(api); } catch (err) {
      return { ok: false, unread: true, text: `Nothing was written: the ${who}'s sequencer memory could not be read first (${err?.message || err}).` };
    } finally { api.g.setBusy?.(0); }
    let next;
    try { next = job.make(image); } catch (err) { return { ok: false, text: `Nothing was written: ${err?.message || err}` }; }
    api.g.setBusy?.(1, `Writing ${job.what} into the ${who}'s sequencer memory`);
    try {
      const refused = await L.sendInTurn(api, [...M.enterMode(api.ctx, 4, null, [4]), seqMessage(api.ctx, next)]);
      if (refused) { unit.mode = null; return { ok: false, text: `The ${who} refused the sequencer memory or did not answer (Memory Protect Song must be off): ${job.what} was not written.` }; }
      seq.image = next;
      if (job.song) seq.song = S.currentSong(next);
      return { ok: true, text: `Wrote ${job.what} into the ${who}'s sequencer memory (read from the ${who} first: its other songs and cue lists stay as they were).` };
    } finally { api.g.setBusy?.(0); }
  });
  async function runSeqJobs(api) {
    while (seqJob.pending.size) {
      const [key, job] = seqJob.pending.entries().next().value;
      seqJob.pending.delete(key);
      const r = await writeSeqOnce(api, job);
      seqJob.last = { key, ...r };
      if (r.unread) seqJob.pending.clear(); // no unit to read from: the writes asked for meanwhile go neither
      if (!r.ok || job.loud) say(api, r.text, r.ok ? 'good' : 'warn');
    }
  }
  /** Queue a write of the whole sequencer memory (make: the image read -> the image to send). Sends nothing at once. */
  function seqWrite(key, what, make, { loud = false, song = false } = {}) {
    const api = seqApi();
    if (!api) throw new Error(`Not sent: the ${who} is not connected (its sequencer memory is read from it before each write).`);
    const was = seqJob.pending.get(key);
    seqJob.pending.delete(key); // the newer write goes last
    seqJob.pending.set(key, { what, make, loud: loud || !!was?.loud, song });
    // writeSeqOnce is serial and the first one joins its queue now: a read asked for after this waits for the write
    if (!seqJob.running) seqJob.running = runSeqJobs(api).finally(() => { seqJob.running = null; });
  }
  const songWrite = (rec, n = null, loud = false) => seqWrite(n == null ? 'song' : `store:${n}`, n == null ? (seq.song != null ? `the page's song (S${pad(seq.song)})` : `the page's song`) : `the page as S${pad(n)}`, songInto(rec, n), { loud, song: true });
  const cueWrite = (rec, k, loud = false) => seqWrite(`cue:${k}`, `cue list C${pad(k, 2)}`, cueInto(rec, k), { loud });
  /** A change on the Song page that needs the song whole: the page's song into the memory read first. */
  function songLive(ctx, rec) {
    if (!seq.image) throw new Error(seqNeedsRead);
    songWrite(rec);
    return null;
  }
  /** A 48 from the unit (a DATA DUMP on it, or the reply): the image, and the page's song or cue list from it. */
  function seqIncoming(object, raw) {
    const image = M.dumpData(raw);
    if (image.length < S.HEAD) return null;
    seq.image = image;
    if (object === 'cuelist') return S.cueList(image, O.cueState.list);
    const rec = S.songRecord(image, S.currentSong(image));
    if (rec) { keep('multi', rec); seq.song = S.currentSong(image); }
    return rec;
  }
  const songNameOf = (n) => (seq.image ? (S.songNames(seq.image).find(([k]) => k === n)?.[1] ?? '') : '');
  const songSlots = LE ? {
    label: 'Songs', banks: [[0, 'Songs']], count: model.songs, name: O.nameOf, slotLabel: (_b, i) => `S${pad(i)}`,
    fetch: M.serial(async (api, _b, i) => {
      const image = await readSeqNow(api);
      const rec = S.songRecord(image, i);
      if (!rec) throw new Error(`S${pad(i)} is empty on the ${who} (songs are made on the ${who}).`);
      seq.song = i;
      return rec;
    }),
    // one dump has every song's name
    scanBank: M.serial(async (api, _bank, onName) => { const image = await readSeqNow(api); for (const [n, name] of S.songNames(image)) onName(n, name); }),
    recall: (_b, i, ctx) => { keep('multi', null); return [...M.enterMode(ctx, 4, null, [4]), [0xf3, i & 0x7f]]; },
    // the mode change now; the memory is read, the page put over song i in it and sent back (seqWrite)
    store: (_b, i, ctx, d) => { keep('multi', d); songWrite(d, i, true); unit.mode = 4; return [msg.mode(ctx, 4)]; },
    storeQuestion: (_b, i) => `Store the page into S${pad(i)}? The ${who}'s sequencer memory is read from it first and goes back with only S${pad(i)} changed (it must be a song made on the ${who}; Memory Protect Song off).`,
    writable: () => true,
    needs: 'reply',
    note: `Play sends Song Select (F3: S000-S127; the ${who} takes it in Sequencer mode with its MIDI Clock External). Store puts the page's song over a song there is: the sequencer memory is read from the ${who} first, so its other songs stay (Memory Protect Song off). Edit reads the sequencer memory and opens the song.`,
  } : null;

  // ------------------------------------------------------------------ the realtime controls
  // The front panel's knobs (SELECT A: Cutoff, Resonance, EG Intensity, Release; B: the program's or combination's
  // assignments), SW1 / SW2, the joystick (the X50: pitch bend and modulation wheels), damper and foot pedal, and master
  // volume: the messages they send.
  const RT = [
    ['Knob 1-A: Cutoff', 'Knobs (SELECT A)', 74], ['Knob 2-A: Resonance / HPF', 'Knobs (SELECT A)', 71],
    ['Knob 3-A: EG Intensity', 'Knobs (SELECT A)', 79], ['Knob 4-A: EG Release', 'Knobs (SELECT A)', 72],
  ];
  const knobB = (k) => {
    const label = `Knob${k + 1}-B Assign`;
    const of = (object) => P[object]?.find((p) => p.label === label && p.group === 'Controls');
    return (ctx) => {
      const object = unit.mode === 0 || unit.mode === 1 ? 'combination' : unit.mode === 4 ? 'multi' : 'program';
      const p = of(object);
      const d = ctx?.data?.[object];
      if (!p || !d) return { assign: null, object };
      return { assign: readAssign(d, p), object };
    };
  };
  function readAssign(d, p) { return (d[p.offset] >> (p.shift || 0)) & ((1 << (p.bits || 8)) - 1); }
  const assignText = (v) => specText(11, v, 0);
  const ccOfAssign = (v) => { const m = /CC#(\d+)/.exec(assignText(v)); return m ? Number(m[1]) : null; };
  function realtimeParams() {
    // the microX's joystick: X = pitch bend, +Y = CC#01, -Y = CC#02; the X50's wheels: pitch bend and CC#01 (the AMS
    // sources "Pitch Bend" / "Mod.Whl#01" of its pages, "JS X" / "JS+Y #01" / "JS-Y #02" on the microX's)
    const JS = model.joystick;
    const PEDALS = JS ? 'Joystick and pedals' : 'Wheels and pedals';
    const chan = (ctx) => (ctx?.deviceId ?? 0) & 15;
    const cc = (n) => (v, ctx) => [[0xb0 | chan(ctx), n, v & 0x7f]];
    const out = RT.map(([label, group, n], i) => ({ key: `rt${i}`, label, group, offset: i, min: 0, max: 127, send: cc(n), help: `Control change ${n} on the global channel` }));
    for (let k = 0; k < 4; k++) {
      const b = knobB(k);
      out.push({
        key: `rtb${k}`, label: `Knob ${k + 1}-B`, group: 'Knobs (SELECT B)', offset: 4 + k, min: 0, max: 127,
        dynamic: (_d, ctx) => { const { assign, object } = b(ctx); return { label: assign == null ? `Knob ${k + 1}-B` : `Knob ${k + 1}-B: ${assignText(assign)}`, help: assign == null ? `The ${object}'s Knob${k + 1}-B Assign is not read yet` : `The ${object}'s Knob${k + 1}-B Assign` }; },
        send: (v, ctx) => {
          const { assign } = b(ctx);
          if (assign == null || assign === 0) return null;
          if (assign === 5) return [msg.masterVolume(ctx, (v & 0x7f) << 7)];
          const n = ccOfAssign(assign);
          return n == null ? null : [[0xb0 | chan(ctx), n, v & 0x7f]];
        },
      });
    }
    out.push(
      { key: 'rtsw1', label: 'SW1 (CC#80)', group: 'Switches', offset: 8, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], send: (v, ctx) => [[0xb0 | chan(ctx), 80, v ? 127 : 0]], help: 'SW1 when its assign is SW1 Mod. (CC#80)' },
      { key: 'rtsw2', label: 'SW2 (CC#81)', group: 'Switches', offset: 9, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], send: (v, ctx) => [[0xb0 | chan(ctx), 81, v ? 127 : 0]], help: 'SW2 when its assign is SW2 Mod. (CC#81)' },
      { key: 'rtjy', label: JS ? 'Joystick +Y (CC#01)' : 'Modulation wheel (CC#01)', group: PEDALS, offset: 10, min: 0, max: 127, send: cc(1) },
      ...(JS ? [{ key: 'rtjn', label: 'Joystick -Y (CC#02)', group: PEDALS, offset: 11, min: 0, max: 127, send: cc(2) }] : []),
      {
        key: 'rtpb', label: JS ? 'Joystick X (pitch bend)' : 'Pitch bend wheel', group: PEDALS, offset: 12, size: 2, signed: true, min: -8192, max: 8191,
        send: (v, ctx) => { const x = v + 8192; return [[0xe0 | chan(ctx), x & 0x7f, (x >> 7) & 0x7f]]; },
      },
      { key: 'rtdp', label: 'Damper (CC#64)', group: PEDALS, offset: 14, min: 0, max: 127, send: cc(64) },
      { key: 'rtfp', label: 'Foot pedal (CC#04)', group: PEDALS, offset: 15, min: 0, max: 127, send: cc(4), help: 'Sent as a foot pedal on CC#04; what it does follows GLOBAL > Foot Pedal Assign' },
      { key: 'rtfs', label: 'Foot switch (CC#82)', group: PEDALS, offset: 16, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], send: (v, ctx) => [[0xb0 | chan(ctx), 82, v ? 127 : 0]] },
      { key: 'rtmv', label: 'Master volume', group: 'Master', offset: 17, min: 0, max: 127, send: (v, ctx) => [msg.masterVolume(ctx, (v & 0x7f) << 7)], help: 'Universal master volume (F0 7F 0g 04 01 lsb msb F7), as Korg\'s editor sends it' },
    );
    return out;
  }
  const RT_PARAMS = realtimeParams();
  function initRealtime() {
    const d = new Uint8Array(18);
    for (const k of [0, 1, 2, 3, 4, 5, 6, 7]) d[k] = 64;
    d[17] = 127;
    return d;
  }
  const allChannels = (f) => Array.from({ length: 16 }, (_, c) => f(c)).flat();

  // ------------------------------------------------------------------ status and connect
  const MODE_TEXT = (m) => MODES[m] ?? (m == null ? 'not read' : `mode ${m}`);
  function status(g) {
    return [
      { label: 'Mode', value: MODE_TEXT(unit.mode), title: `The ${who}'s mode (as last read or set)` },
      { icon: '↻', title: `Read the ${who}'s mode again`, run: (gg) => { M.readMode(objectApi(gg, gg.def.objects[0])).then(() => gg.renderStatus()).catch(() => {}); } },
    ];
  }
  const NAME_BANKS = [['program', PB.slice(0, model.programBanks).map((_, i) => i)], ['combination', [0, 1, 2]], ['multi', [0]], ['drumkit', [0]], ['arppattern', [0]], ...(model.ext ? [['setup', [0]]] : [])];
  // (the TRITON Le has no USB: its names are read in the background, slot by slot or a dump at a time, when a list opens)
  const connectTasks = [
    { label: `Reading the ${who}'s mode`, run: async (api) => { await M.readMode(api); api.g.renderStatus?.(); } },
    {
      // over USB every name in about 15-20 s (all data reads at about 63 kB/s); over MIDI (about 5 minutes) the slot lists
      // read a bank when asked
      label: `Reading the ${who}'s names`, enabled: (ctx) => ctx?.link?.key === 'usb',
      run: async (api) => {
        for (const [key, banks] of NAME_BANKS) {
          const obj = api.g.def.objects.find((o) => o.key === key);
          for (const b of banks) await readBankNames(api.g, obj, b, { onProgress: (n, t) => api.g.setBusy?.(1, `Reading ${obj.slots.label} names ${n}/${t}`) });
        }
      },
    },
  ];

  // ------------------------------------------------------------------ the definition
  const programObject = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SZ.program, autoLoad: true,
    init: () => SIM.initProgram(undefined, model), fetch: current('program', msg.programRequest, 0x40), params: PROGRAM, name: O.nameOf, cols: 3,
    sections: O.PROGRAM_SECTIONS,
    groupInfo: {
      ...O.egInfo(PROGRAM, ['Pitch EG', 'Filter1 EG', 'Filter2 EG', 'Amp1 EG', 'Amp2 EG']),
      ...FX_INFO,
      'Perform. Edit': { note: `PROG PLAY's Performance Editor: it moves the program's own values on the ${who} (read back after each change).` },
    },
    sendParam: liveSend('program'),
    receive: receive('program'),
    nameField: O.nameBox(0, 'Name', wholeIn('program')),
    note: `Each change goes to the ${who}'s program edit buffer at once (it shows PROG EDIT). Store writes it into a memory.`,
    sendAll: { label: `Send to ${who}`, title: `The whole program into the ${who}'s edit buffer`, build: wholeIn('program') },
    toSyx: (d, ctx) => msg.program(ctx, d),
    fromSyx: fromSyx('program', 0x40, [0x4c, 0x50]),
    toCommon: (d) => TR.programToCommon(d),
    fromCommon: (c, base) => TR.programFromCommon(c, base),
    actions: [initAction('program', () => SIM.initProgram(undefined, model), 'Initial Program'), ...commands('program'), ...L.saveOne('program', '.X1prog', () => unit.program)],
    slots: programSlots,
  };
  const combiObject = {
    key: 'combination', page: 'Combination', icon: '▦', label: 'Combination', size: SZ.combination,
    init: () => SIM.initCombi(undefined, model), fetch: current('combination', msg.combiRequest, 0x49), params: COMBI, name: O.nameOf, cols: 3,
    // the timbres' table first (O.multiPage: no Combi channels page of its own)
    sections: [{ key: O.PARTS_TAB.combination, label: O.PARTS_TAB.combination }, ...COMMON_SECTIONS, ...O.partSections('combination')], maxTabs: 13,
    groupInfo: FX_INFO,
    multi: O.multiPage('combination', model),
    namesFrom: ['program', 'arppattern'],
    sendParam: liveSend('combination'),
    receive: receive('combination'),
    nameField: O.nameBox(0, 'Name', wholeIn('combination')),
    note: `Each change goes to the ${who}'s combination edit buffer at once (COMBI EDIT). Store writes it into a memory.`,
    sendAll: { label: `Send to ${who}`, title: `The whole combination into the ${who}'s edit buffer`, build: wholeIn('combination') },
    toSyx: (d, ctx) => msg.combi(ctx, d),
    fromSyx: fromSyx('combination', 0x49, [0x4d, 0x50]),
    toCommon: (d) => TR.combiToCommon(d),
    fromCommon: (c, base) => TR.combiFromCommon(c, base),
    actions: [initAction('combination', () => SIM.initCombi(undefined, model), 'an initial combination'), ...commands('combination'), ...L.saveOne('combination', '.X1combi', () => unit.combination)],
    slots: combiSlots,
  };
  const multiObject = {
    key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: SZ.multi,
    init: () => SIM.initMulti(), fetch: current('multi', msg.multiRequest, 0x4a), params: MULTI, name: O.nameOf, cols: 3,
    // the tracks' table first (O.multiPage: no Multi channels page of its own)
    sections: [{ key: O.PARTS_TAB.multi, label: O.PARTS_TAB.multi }, ...COMMON_SECTIONS, ...O.partSections('multi')],
    groupInfo: FX_INFO,
    multi: O.multiPage('multi', model),
    namesFrom: ['program', 'arppattern'],
    sendParam: liveSend('multi'),
    receive: receive('multi'),
    // the track names in the Tracks table's Name column
    nameField: [O.nameBox(0, 'Name', wholeIn('multi')), ...Array.from({ length: 16 }, (_, t) => ({ ...O.nameBox(O.TRACK_NAME_AT(t, model), `Track ${t + 1}`, wholeIn('multi')), part: t }))],
    note: `Each change goes to the ${who}'s multi edit buffer at once (MULTI). Store writes it into a memory.`,
    sendAll: { label: `Send to ${who}`, title: `The whole multi into the ${who}'s edit buffer`, build: wholeIn('multi') },
    toSyx: (d, ctx) => msg.multi(ctx, d),
    fromSyx: fromSyx('multi', 0x4a, [0x48, 0x50]),
    toCommon: (d) => TR.multiToCommon(d),
    fromCommon: (c, base) => TR.multiFromCommon(c, base),
    actions: [initAction('multi', () => SIM.initMulti(), 'an initial multi'), ...commands('multi'), ...L.saveOne('multi', '.X1multi', () => [0, unit.multi ?? 0])],
    slots: multiSlots,
  };
  // the TRITON Le's Song page: the multi's pages (tracks, effects, arpeggiators) with the song's own (control, play /
  // mute, INT / EXT, play loops, patterns, RPPR); names: the song, the 16 tracks, the 100 patterns
  // Send, Init, a command's result: the mode change now, then the memory read and written with the page's song
  const songWhole = (d, ctx) => { keep('multi', d); songWrite(d, null, true); unit.mode = 4; return [msg.mode(ctx, 4)]; };
  // a name change before the sequencer memory is read sends nothing (the page's warning says why); Send reads it itself
  const songName = (d, ctx) => { keep('multi', d); if (!seq.image) return null; songWrite(d); const pre = M.enterMode(ctx, 4, null, [4]); return pre.length ? pre : null; }; // null: nothing to send now (asList)
  const seqWarning = () => (seq.image ? null : seqNeedsRead);
  /** The memory as last read with the page's song or cue list in it (the .syx export; nothing is sent). */
  const seqAsRead = (ctx, into) => { if (!seq.image) throw new Error(seqNeedsRead); return seqMessage(ctx, into(seq.image)); };
  const songObject = LE ? {
    ...multiObject,
    page: 'Song', label: 'Song', size: SZ.multi,
    init: () => SIM.initSong(undefined, model),
    fetch: M.serial(async (api) => {
      const image = await readSeqNow(api);
      const rec = S.songRecord(image, S.currentSong(image));
      if (!rec) throw new Error(`The ${who} has no songs yet (make one on the ${who}: SEQUENCER).`);
      keep('multi', rec);
      seq.song = S.currentSong(image);
      return rec;
    }),
    sections: [...multiObject.sections.slice(0, 1), { key: 'Song', label: 'Song' }, ...multiObject.sections.slice(1), { key: 'Patterns', label: 'Patterns' }, { key: 'RPPR', label: 'RPPR' }],
    sendParam: (() => {
      const live = liveSend('multi');
      return (p, v, data, ctx) => {
        // while the sequencer memory is being read and written, a change of the page joins that write (a 41 now could
        // reach the song current on the unit before the write, or be undone by a write read before it)
        if ((seqJob.running || seqJob.pending.size) && seq.image && ctx?.data?.multi === data) { keep('multi', data); songWrite(data); return null; }
        // in step with the unit's song: the mode and the change (the song whole is the whole sequencer memory); a copy
        // or a probe (not the page's own data) goes to liveSend, which leaves the known mode alone
        if (p.sg >= 0 && ctx?.data?.multi === data && inStep('multi', p, data) && unit.mode !== 4) { keep('multi', data); unit.mode = 4; return [msg.mode(ctx, 4), msg.param(ctx, 4, p.sg, p.si, readParam(data, p))]; }
        return live(p, v, data, ctx);
      };
    })(),
    nameField: [
      O.nameBox(0, 'Name', songName),
      ...Array.from({ length: 16 }, (_, t) => ({ ...O.nameBox(O.TRACK_NAME_AT(t, model), `Track ${t + 1}`, songName), part: t })),
      ...O.PATTERN_NAMES.map((at, k) => ({ ...O.nameBox(at, 'Name', songName), section: 'Patterns', card: `Pattern U${pad(k, 2)}` })),
    ],
    note: `The current song of the ${who}'s sequencer: each change goes to it at once (Sequencer mode). Names, patterns, RPPR and Send go in the sequencer memory, which is read from the ${who} just before each write, so its other songs stay as they are. Songs and their events are made on the ${who}.`,
    warning: seqWarning,
    sendAll: {
      label: `Send to ${who}`, title: `The song into the ${who}'s sequencer memory (read from the ${who} first: its other songs stay)`, build: songWhole,
      question: () => `Write the page into ${seq.song != null ? `S${pad(seq.song)}` : `the ${who}'s current song`} in its sequencer memory? The memory is read from the ${who} first and goes back with only that song changed (Memory Protect Song off).`,
    },
    toSyx: (d, ctx) => seqAsRead(ctx, songInto(d)),
    fromSyx: (msgs) => {
      const m = msgs.find((r) => M.fn(r) === 0x48) || msgs.find((r) => M.fn(r) === 0x50);
      if (!m) return null;
      const image = M.fn(m) === 0x48 ? M.dumpData(m) : L.allParts(M.dumpData(m)).seq;
      return image ? S.songRecord(image, S.currentSong(image)) : null;
    },
    actions: [initAction('multi', () => SIM.initSong(undefined, model), 'an initial song'), ...commands('multi'), L.SAVE_SNG_ACTION],
    slots: songSlots,
  } : null;
  // cue lists (SEQ P2.1): 20 lists of up to 100 steps (song, repeats, Load FX), in the sequencer memory
  // Send: the mode change now, then the memory read and written with the page's cue list; a change: the same, once the
  // memory has been read (before, nothing: the page's warning says why)
  const cueWhole = (d, ctx) => { cueWrite(d, O.cueState.list, true); unit.mode = 4; return [msg.mode(ctx, 4)]; };
  const cueChange = (d, ctx) => { if (!seq.image) return null; cueWrite(d, O.cueState.list); const pre = M.enterMode(ctx, 4, null, [4]); return pre.length ? pre : null; };
  const cueObject = LE ? {
    key: 'cuelist', page: 'Cue lists', icon: '☰', label: 'Cue list', size: S.CUE,
    init: () => S.initCue(O.cueState.list),
    target: { label: 'Cue list', options: () => Array.from({ length: S.CUES }, (_, k) => [k, `C${pad(k, 2)}${seq.image ? `: ${O.nameOf(S.cueList(seq.image, k))}` : ''}`]), value: () => O.cueState.list, set: (v) => { O.cueState.list = Number(v); } },
    fetch: M.serial(async (api) => S.cueList(await readSeqNow(api), O.cueState.list)),
    params: O.cueParams(model, songNameOf), name: O.nameOf, cols: 4,
    sections: [{ key: 'Cue list', label: 'Cue list' }, { key: 'Steps', label: 'Steps' }],
    sendParam: (_p, _v, data, ctx) => cueChange(data, ctx),
    receive: receive('cuelist'),
    nameField: O.nameBox(0, 'Name', cueChange),
    warning: seqWarning,
    toCommon: (d) => cueListToCommon(d, model),
    fromCommon: (c, base) => cueListFromCommon(c, base, model),
    note: `Each change goes in the ${who}'s sequencer memory, which is read from the ${who} just before each write, so its songs and other cue lists stay as they are.`,
    sendAll: {
      label: `Send to ${who}`, title: `The cue list into the ${who}'s sequencer memory (read from the ${who} first: the rest stays)`, build: cueWhole,
      question: () => `Write the page into cue list C${pad(O.cueState.list, 2)}? The ${who}'s sequencer memory is read from it first and goes back with only that cue list changed (Memory Protect Song off).`,
    },
    toSyx: (d, ctx) => seqAsRead(ctx, cueInto(d, O.cueState.list)),
    fromSyx: (msgs) => { const m = msgs.find((r) => M.fn(r) === 0x48); return m ? S.cueList(M.dumpData(m), O.cueState.list) : null; },
    actions: [L.SAVE_SNG_ACTION],
  } : null;
  const globalObject = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SZ.global, autoLoad: true, notLive: true,
    init: () => SIM.initGlobal(),
    fetch: M.serial(async (api) => { await M.modeNow(api); return M.dumpData(await M.ask(api, msg.globalRequest(api.ctx), 0x51)).slice(0, SZ.global); }),
    params: GLOBAL, cols: 3, sections: O.GLOBAL_SECTIONS,
    // the category names: a Category tab after User Scale, a card each for programs and combinations (row 78)
    nameField: Array.from({ length: 32 }, (_, i) => ({ ...O.nameBox(0x148 + 16 * i, pad(i & 15, 2), null), section: 'Category', card: `${i < 16 ? 'Program' : 'Combination'} categories` })),
    note: `Changes stay in the editor until Send: the ${who} takes the global settings as one dump, as Korg's editor sends them (Memory Protect off).`,
    sendAll: { label: `Send to ${who}`, title: `The global settings (with the user scales and category names) into the ${who}`, build: (d, ctx) => [msg.global(ctx, d)] },
    toSyx: (d, ctx) => msg.global(ctx, d),
    fromSyx: fromSyx('global', 0x51, [0x50]),
    actions: [...commands('global'), ...[L.SAVE_FILE_ACTION, L.EXPORT_PCG_ACTION].filter(Boolean)],
  };
  const kitObject = {
    key: 'drumkit', page: 'Drum kits', icon: '◎', label: 'Drum kit', size: SZ.drumkit,
    init: () => SIM.initKit(),
    target: { label: 'Kit', options: (ctx) => kitOptions(ctx, model).slice(0, kitCount(model)), value: () => O.kitState.kit, set: (v) => { O.kitState.kit = Number(v); } },
    fetch: stored('drumkit', () => O.kitState.kit), params: KIT, name: O.nameOf,
    sections: [{ key: 'Keys', label: 'Keys' }],
    kit: O.kitView(KIT, model),
    sendParam: itemSend('drumkit'),
    receive: receive('drumkit'),
    nameField: O.nameBox(0, 'Name', itemWhole('drumkit')),
    note: `GLOBAL > Drum Kit: each change reaches the kit at once (the ${who} goes to Global for it). Send to ${who} writes the kit into memory, kept over power off. The GM kits (${kitCount(model)}-${kitCount(model) + gmKitCount(model) - 1}) are in ROM.`,
    sendAll: { label: `Send to ${who}`, title: `Write this kit into the ${who}`, build: itemWhole('drumkit') },
    toSyx: (d, ctx) => msg.kits(ctx, d, 1, O.kitState.kit),
    fromSyx: fromSyx('drumkit', 0x52, [0x50]),
    toCommon: (d) => TR.kitToCommon(d),
    fromCommon: (c, base) => TR.kitFromCommon(c, base),
    actions: [...commands('drumkit'), ...L.saveOne('drumkit', '.X1dkit', () => O.kitState.kit)],
    slots: itemSlots('drumkit', 'Drum kits', kitCount(model), (_b, i) => kitLabel(model, i), (ctx) => msg.kitsRequest(ctx, 0, 0), 0x52, O.kitState, 'kit'),
  };
  const arpObject = {
    key: 'arppattern', page: 'Arpeggio patterns', icon: '⋰', label: 'Arpeggio pattern', size: SZ.arppattern,
    init: () => SIM.initArp(),
    target: { label: 'Pattern', options: (ctx) => arpOptions(ctx, model).slice(5).map(([v, l]) => [v - 5, l]), value: () => O.arpState.pattern, set: (v) => { O.arpState.pattern = Number(v); } },
    fetch: stored('arppattern', () => O.arpState.pattern), params: ARP, name: O.nameOf, cols: 3,
    sections: [{ key: 'Pattern', label: 'Pattern' }, { key: 'Test', label: 'Test' }],
    groupInfo: { Steps: O.arpGrid(ARP), 'Fixed Note': { note: O.FIXED_NOTE_NOTE } },
    sendParam: itemSend('arppattern'),
    receive: receive('arppattern'),
    nameField: O.nameBox(0, 'Name', itemWhole('arppattern')),
    note: `GLOBAL > Arpeggio Pattern: each change reaches the user pattern at once; Send to ${who} writes it into memory, kept over power off (${arpLabel(5, model)}-${arpLabel(4 + model.arpUsers, model)}; ${arpLabel(0, model)}-${arpLabel(4, model)} are fixed).`,
    sendAll: { label: `Send to ${who}`, title: `Write this pattern into the ${who}`, build: itemWhole('arppattern') },
    toSyx: (d, ctx) => msg.arps(ctx, d, 1, O.arpState.pattern),
    fromSyx: fromSyx('arppattern', 0x69, [0x50]),
    toCommon: (d) => patternToCommon(d, model),
    fromCommon: (c, base) => patternFromCommon(c, base),
    actions: [...commands('arppattern'), ...L.saveOne('arppattern', '.X1apat', () => O.arpState.pattern)],
    slots: itemSlots('arppattern', 'Arpeggio patterns', model.arpUsers, (_b, i) => arpLabel(i + 5, model), (ctx) => msg.arpsRequest(ctx, 0, 0), 0x69, O.arpState, 'pattern'),
  };
  const extObject = {
    key: 'setup', page: 'External control', icon: '⎍', label: 'External control set', size: SZ.extcontrol,
    init: () => SIM.initExt(O.extState.set),
    target: { label: 'Set', options: (ctx) => Array.from({ length: 64 }, (_, i) => { const n = String(ctx?.names?.setup?.get?.(`0:${i}`) ?? '').trim(); return [i, `${pad(i, 2)}${n ? ` ${n}` : ''}`]; }), value: () => O.extState.set, set: (v) => { O.extState.set = Number(v); } },
    fetch: stored('setup', () => O.extState.set), params: EXT, name: O.nameOf, cols: 4,
    sections: [{ key: 'Knobs', label: 'Knobs' }],
    sendParam: itemSend('setup'),
    receive: receive('setup'),
    nameField: O.nameBox(0, 'Name', itemWhole('setup')),
    note: `GLOBAL > Ext. Control (knob SELECT C): each change reaches the set at once; Send to ${who} writes it into memory, kept over power off.`,
    sendAll: { label: `Send to ${who}`, title: `Write this set into the ${who}`, build: itemWhole('setup') },
    toSyx: (d, ctx) => msg.exts(ctx, d, 1, O.extState.set),
    fromSyx: fromSyx('setup', 0x6e, [0x50]),
    actions: [...commands('setup'), ...L.saveOne('setup', '.X1extc', () => O.extState.set)],
    slots: itemSlots('setup', 'External control sets', 64, (_b, i) => pad(i, 2), (ctx) => msg.extRequest(ctx, 0, 0), 0x6e, O.extState, 'set'),
  };
  const realtimeObject = {
    key: 'master', page: 'Realtime controls', icon: '◐', label: 'Realtime controls', size: 18,
    init: initRealtime, params: RT_PARAMS, cols: 4,
    note: `The ${who}'s panel controls as the messages they send, on the global channel.`,
    actions: [
      { label: 'All Sound Off', title: 'All Sound Off and All Notes Off on channels 1-16 (as Korg\'s editor)', run: (api) => api.send(allChannels((c) => [[0xb0 | c, 0x78, 0], [0xb0 | c, 0x7b, 0]])) },
      { label: 'Local Off', title: `The ${who}'s keyboard plays only through MIDI (Local Control off)`, run: (api) => api.send([[0xb0 | ((api.ctx.deviceId ?? 0) & 15), 0x7a, 0]]) },
      { label: 'Local On', title: `The ${who}'s keyboard plays its sounds again (Local Control on)`, run: (api) => api.send([[0xb0 | ((api.ctx.deviceId ?? 0) & 15), 0x7a, 0x7f]]) },
    ],
  };

  // The TRITON Le: a Branch Library send that holds the sequencer memory (48) or the all data (50, which ends with it)
  // replaces every song and cue list on the unit on purpose: it asks first and says so (def.sendQuestion). Once the unit
  // has taken it (23), the pages' copy is what was sent (awaitOnSend).
  const isOwnMsg = M.isMxOf(model);
  const seqOf = (m) => (M.fn(m) === 0x48 ? M.dumpData(m) : L.allParts(M.dumpData(m)).seq || null);
  function sendQuestion(msgs) {
    const fs = msgs.filter((m) => isOwnMsg(m)).map((m) => M.fn(m));
    const lost = `Songs and cue lists made or changed on the ${who} since this was read are lost.`;
    if (fs.includes(0x50)) return { title: `Replace the ${who}'s memory`, text: `This replaces everything in the ${who}'s memory with what is sent: programs, combinations, drum kits, arpeggio patterns, the global settings and the whole sequencer memory (every song and cue list). ${lost}`, ok: 'Replace' };
    if (fs.includes(0x48)) return { title: `Replace the ${who}'s sequencer memory`, text: `This replaces the ${who}'s whole sequencer memory with the one sent: every song and cue list on it now. ${lost}`, ok: 'Replace' };
    return null;
  }
  function awaitSeqOnSend(m, ctx) {
    const w = L.awaitOnSend(m, ctx);
    if (!w || !isOwnMsg(m) || ![0x48, 0x50].includes(M.fn(m))) return w;
    return { ...w, ok: (raw) => { const good = w.ok(raw); if (good) seq.image = seqOf(m); return good; } };
  }

  const COVERAGE_LE = `Edits every ${who} object over ${model.usb ? 'USB or MIDI' : 'MIDI'}, every value as the ${who} shows it (read from its OS ${model.os}): programs (oscillators, filters, amps, LFOs, EGs, arpeggiator, insert and master effects with each type's settings, the Performance Editor), combinations (8 timbres, MIDI channels page), songs (16 tracks, effects, arpeggiators, track names, play / mute, play loops, patterns, RPPR) and cue lists, global settings (user scales, category names, audio inputs), drum kits (drum map) and user arpeggio patterns (step grid). Each change is heard at once; Store, Play and Edit for every memory with names; the UTILITY commands (copy, swap, init, GM Initialize, step editing...); the realtime controls; ${who} PCG and .SNG files (songs and cue lists); complete dumps and the Head Library.`;
  const def = {
    unitSetup: model.unitSetup ?? (LE ? KORG_TRITON_LE_SETUP : KORG_X_SETUP),
    coverage: LE ? COVERAGE_LE : `Edits every ${who} object over USB or MIDI, every value as the ${who} shows it (read from its OS 1.05): programs (oscillators, filters, amps, LFOs, EGs, arpeggiator, insert and master effects with each type's settings, the Performance Editor), combinations and multis (8 timbres / 16 tracks with Tone Adjust, MIDI channels page), global settings (user scales, category names), drum kits (drum map)${model.ext ? ', user arpeggio patterns (step grid) and external control sets' : ' and user arpeggio patterns (step grid)'}. Each change is heard at once; Store, Play and Edit for every memory with names; the UTILITY commands (copy, swap, init, GM Initialize, step editing...); the realtime controls; Korg's ${model.editor} files and TRITON / KARMA PCG import and export; complete dumps and the Head Library.`,
    sysex: { manufacturer: [0x42], model: model.family ?? M.MODEL, deviceIdDefault: 0 },
    minGap: 2,
    unitName: who,
    describe: M.describeFor(model),
    identity: M.identityFor(model),
    describeIdentity: M.describeIdentityFor(model),
    prefer: M.preferFor(model),
    ports: M.portsFor(model),
    link: M.linkFor(model),
    linkNeeds: M.LINK_NEEDS,
    gapAfter: M.gapAfter,
    recognise: M.isMxOf(model),
    isOwn: M.isOwnFor(model),
    isRequest: M.isRequest,
    deviceIds: [model.id],
    simulate: () => SIM.simulate(model),
    libraryItems: L.libraryItems,
    rewriteOnSend: L.rewriteOnSend,
    skipOnSend: L.skipOnSend,
    awaitOnSend: LE ? awaitSeqOnSend : L.awaitOnSend,
    ...(LE ? { sendQuestion } : {}),
    fullDump: L.FULL_DUMP,
    requests: L.REQUEST_LIST,
    templates: [
      ...Object.entries(MODES).map(([m, t]) => ({ label: `Mode: ${t}`, bytes: (ctx) => msg.mode(ctx, Number(m)) })),
      { label: 'Mode request', bytes: (ctx) => msg.modeRequest(ctx) },
    ],
    connectTasks,
    status,
    files: L.FILES,
    readFile: L.readFile,
    objects: LE
      ? [programObject, combiObject, songObject, cueObject, globalObject, kitObject, arpObject, realtimeObject]
      : [programObject, combiObject, multiObject, globalObject, kitObject, arpObject, ...(model.ext ? [extObject] : []), realtimeObject],
  };

  // seqIdle(): resolves when every queued write of the TRITON Le's sequencer memory is done (seqJob.last: the last one)
  const seqIdle = async () => { while (seqJob.running) await seqJob.running; };
  const test = { model, PROGRAM, COMBI, MULTI, GLOBAL, KIT, ARP, EXT, RT_PARAMS, P, TR, synced, keep, inStep, liveSend, itemSend, knobB, ccOfAssign, incoming, editKey, seq, seqJob, seqIdle };
  return { def, test };
}
