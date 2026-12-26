// The classic Korg TRITON design (korg-triton-model.js: the TRITON-Rack, OS 1.5.2; the TRITON, OS 2.5.3;
// the TRITON STUDIO, OS 2.0.2): the definition,
// built for a model: programs, EXB-MOSS programs (bank F, with the EXB-MOSS board), combinations, multis (the TRITON's
// songs, with its cue lists), global settings, drum kits and arpeggio patterns, every value as the unit's own pages show it
// (read from the OS image), the UTILITY commands, its PCG and .SNG files, and the realtime controls. MIDI IN / OUT only.
// docs/devices/korg-triton-rack.md, korg-triton.md, korg-triton-studio.md.
//
// Modules: -model (the models, banks, names), -midi (messages, mode, asking, connection), -data / -classic-data / -studio-data (tables from
// the OS images), -objects (the parameters of each object and how a change is sent), -commands (the UTILITY menus),
// -library (Branch Library, files), -seq (the sequencer memory, .SNG), -pcg (PCG), -sim (the simulator), -translate (the
// Head Library's shared model). Each builds its part for the model.

import { korgRefusal } from './korg-refusal.js';
import { midiFor } from './korg-triton-midi.js';
import { objectsFor } from './korg-triton-objects.js';
import { commandsFor } from './korg-triton-commands.js';
import { libraryFor } from './korg-triton-library.js';
import * as SEQ from './korg-triton-seq.js';
import { simFor } from './korg-triton-sim.js';
import { banksFor, BANK_F, BANK_G, BANK_GD, pad } from './korg-triton-model.js';
import { translateFor } from './korg-triton-translate.js';
import { cueListToCommon, cueListFromCommon } from './korg-microx-translate.js';
import { blockChain } from './fx-blocks.js';
import { h, toast } from '../../core/ui/dom.js';
import { objectApi } from '../generic/objects.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { userGes, geCards, geNumber, geOf, geParams, isUserGe, loadGe, modulesOf, KARMA_SG } from './korg-karma-params.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** The definition of a model and what the tests look at: { def, test }. setup: its def.unitSetup; coverage: its text. */
export function buildKorgTriton(model, { setup, coverage }) {
  const M = midiFor(model);
  const O = objectsFor(model);
  const C = commandsFor(model);
  const L = libraryFor(model);
  const S = { ...SEQ, ...SEQ.seqFor(model) };
  const SIM = simFor(model);
  const { COMBI_BANKS, PLAY_BANKS, programBankName, combiBankName, programLabel, combiLabel, kitLabel, kitOptions, arpLabel, arpOptions, gmProgramName } = banksFor(model);
  const { unit, msg } = M;
  const W = model.words;
  const songs = model.cues; // the multis are songs, and there are cue lists
  const LISTS = songs ? 'songs and cue lists' : W.many;
  const who = model.name;
  const SZ = model.size;
  const T = model.data;
  const PROGRAM = O.programParams(model);
  const MOSS = O.mossParams(model);
  const COMBI = O.soundParams('combination', model);
  const MULTI = O.soundParams('multi', model);
  const GLOBAL = O.globalParams(model);
  const KIT = O.kitParams(model);
  const K = model.karma;
  const ARPS = model.arpUsers > 0;
  const ARP = ARPS ? O.arpParams(model) : [];
  const PARAMS = { program: PROGRAM, mossprogram: MOSS, combination: COMBI, multi: MULTI, global: GLOBAL, drumkit: KIT, arppattern: ARP };
  const P = { program: PROGRAM, mossprogram: MOSS, combination: COMBI, multi: MULTI, drumkit: KIT };
  const TR = translateFor(model).tritonTranslator(P);
  const isProg = (o) => o === 'program' || o === 'mossprogram';

  // ------------------------------------------------------------------ keeping the unit's edit buffers in step
  // What the unit holds for each object, as far as the editor knows (read from it or sent whole). A change sends a
  // parameter change only when everything else is the same as the unit's copy; otherwise the whole object goes first.
  const synced = {};
  /** The one program edit buffer holds a PCM or an EXB-MOSS program: keeping one lets the other go. */
  const keep = (object, d) => { synced[object] = d ? Uint8Array.from(d) : null; if (d && isProg(object)) synced[object === 'program' ? 'mossprogram' : 'program'] = null; };
  const isSynced = (object, data) => { const s = synced[object]; return !!s && s.length === data.length && s.every((x, i) => x === data[i]); };
  function inStep(object, p, data) {
    const s = synced[object];
    if (!s || s.length !== data.length || p.offset == null) return false;
    // what the change itself moves: its bytes, an effect block, an oscillator model's set (p.owns: a new model's)
    const own = [[p.offset, p.fx ? 0x12 : p.size || 1], ...(p.owns ? [p.owns] : [])];
    for (let i = 0; i < data.length; i++) if (s[i] !== data[i] && !own.some(([at, n]) => i >= at && i < at + n)) return false;
    return true;
  }
  const whole = (object, ctx, d) => [...M.enterMode(ctx, O.MODE_OF[object]), ...O.dumpOf[object](ctx, d)];
  /** Send, Init, a name, a command's result: the object whole in its mode. */
  const wholeIn = (object) => (data, ctx) => { keep(object, data); return object === 'multi' ? multiWhole(data, ctx) : whole(object, ctx, data); };
  function liveSend(object) {
    const mm = O.MODE_OF[object];
    return (p, _v, data, ctx) => {
      const change = () => (O.hasChange(p, data, ctx) ? O.changesOf(object, p, data, ctx) : null);
      // a copy, not the page's own data (the Generator, the speed test, a probe): the change alone, nothing remembered,
      // and a probe with the page's values leaves the mode as known
      const page = ctx?.data?.[object];
      if (!page || data !== page) {
        const was = unit.mode;
        const c = change();
        const out = c ? [...M.enterMode(ctx, mm), ...c] : null;
        if (!page || (page.length === data.length && page.every((x, i) => x === data[i]))) unit.mode = was;
        return out;
      }
      const unchanged = isSynced(object, data);
      const was = unit.mode;
      const c = inStep(object, p, data) && unit.mode === mm ? change() : null;
      keep(object, data);
      const out = c ? (p.readBack ? [...c, msg.programRequest(ctx)] : c) : object === 'multi' ? multiLive(ctx, data) : whole(object, ctx, data);
      O.noteSent(object, () => (object === 'multi' ? multiWhole(data, ctx) : whole(object, ctx, data)));
      if (unchanged) unit.mode = was;
      if (p.geSelect !== undefined) geChosen(object, p);
      return out;
    };
  }

  // ------------------------------------------------------------------ the KARMA's user GEs: what their parameters are
  /** Ask for the parameters of the user GEs an object plays (inside a serial job); an unanswered one stays numbered. */
  async function learnGes(api, object, d) {
    if (!K || !modulesOf(object)) return;
    for (const n of new Set(list(modulesOf(object), (m) => geOf(object, d, m)))) {
      if (!isUserGe(n) || geParams(n)) continue;
      try { await learnGe(api, n); } catch { return; }
    }
  }
  async function learnGe(api, n) {
    const g = M.geNamesOf(await M.ask(api, msg.geNamesRequest(api.ctx, n), K.FN.names, 705));
    if (g) userGes.set(n, { name: g.name, params: g.params });
    return g;
  }
  /** A user GE chosen before its parameters were known: they are asked for, then its first values go into the page and out. */
  function geChosen(object, p) {
    const api = unit.api;
    const m = p.geSelect;
    const page = () => api?.g?.objectData?.[object];
    if (!page()) return;
    const n = geOf(object, page(), m);
    if (!isUserGe(n) || geParams(n)) return;
    M.serial(async () => {
      await learnGe(api, n);
      const now = page();
      if (!geParams(n) || !now || geOf(object, now, m) !== n) return;
      const next = Uint8Array.from(now);
      loadGe(object, next, m, n);
      api.g.setObjectData(object, next);
      keep(object, next);
      api.send(object === 'multi' ? O.changesOf(object, p, next, api.ctx) : whole(object, api.ctx, next));
    })().catch(() => {});
  }
  // a drum kit or pattern: a change goes to the item in the unit's memory (53 / 6D); the whole item (52 / 69) when the
  // editor's copy is not the unit's
  const ITEM = {
    drumkit: { whole: O.kitWhole, at: (ctx, d, n) => msg.kit(ctx, d, n), send: O.kitSend },
    arppattern: { whole: (d, ctx) => [msg.arp(ctx, d, O.arpState.pattern)], at: (ctx, d, n) => msg.arp(ctx, d, n), send: O.arpSend },
  };
  const itemWhole = (object) => (d, ctx) => { keep(object, d); return ITEM[object].whole(d, ctx); };
  function itemSend(object) {
    return (p, _v, data, ctx) => {
      if (p.test !== undefined) return O.arpSend(p, data, ctx);
      const unchanged = isSynced(object, data);
      const was = [unit.mode, O.kitState.shift];
      const same = inStep(object, p, data) && !p.spare && p.si != null;
      keep(object, data);
      const out = (same ? ITEM[object].send(p, data, ctx) : null) ?? ITEM[object].whole(data, ctx);
      O.noteSent(object, () => ITEM[object].whole(data, ctx));
      if (unchanged) [unit.mode, O.kitState.shift] = was;
      return out;
    };
  }

  // ------------------------------------------------------------------ reading
  const pageOf = (object) => (object === 'mossprogram' ? 'MOSS Program' : 'Program');
  /** The current program; one of the other kind goes to its own page, and this page says so. */
  const currentProgram = (object) => M.serial(async (api) => {
    await M.modeNow(api);
    const raw = await M.ask(api, msg.programRequest(api.ctx), 0x40, SZ.mossprogram);
    const got = raw[5] ? 'mossprogram' : 'program';
    const d = M.dumpData(raw).slice(0, SZ[got]);
    keep(got, d);
    await learnGes(api, got, d);
    if (got !== object) {
      api.g?.setObjectData?.(got, Uint8Array.from(d));
      throw new Error(got === 'mossprogram' ? `The ${who}'s current program is an EXB-MOSS program: it is on the ${pageOf(got)} page.` : `The ${who}'s current program is not an EXB-MOSS program: it is on the ${pageOf(got)} page.`);
    }
    return d;
  });
  /** Said on the page whose kind of program is not the current one. */
  const otherKind = (object) => {
    if (object === 'program' && synced.mossprogram) return `The ${who} has an EXB-MOSS program now (MOSS Program page). A change here replaces it in the edit buffer.`;
    if (object === 'mossprogram' && synced.program) return `The ${who} has no EXB-MOSS program now: select one of bank F. A change here replaces its program in the edit buffer.`;
    return null;
  };
  const currentCombi = M.serial(async (api) => {
    await M.modeNow(api);
    const d = M.dumpData(await M.ask(api, msg.combiRequest(api.ctx), 0x49, SZ.combination)).slice(0, SZ.combination);
    keep('combination', d);
    await learnGes(api, 'combination', d);
    return d;
  });
  const stored = (object, n) => M.serial(async (api) => { const d = await C.readStoredNow(api, object, 0, n()); keep(object, d); return d; });
  /** Names of a whole bank from one dump. */
  const scan = (size, request, want, count) => M.serial(async (api, bank, onName) => {
    const d = M.dumpData(await M.ask(api, request(api.ctx, bank), want, count * size));
    for (let i = 0; (i + 1) * size <= d.length; i++) onName(i, O.nameOf(d.subarray(i * size, (i + 1) * size)));
  });
  /** One stored item's name: over MIDI the names read in the background go item by item (a bank is 25 s on the wire, one
   *  program 0.2 s), so a page opened meanwhile is read at once. */
  const nameOne = (object) => M.serial(async (api, bank, i) => O.nameOf(await C.readStoredNow(api, object, bank, i)));
  const bySlot = () => true;
  function fromSyx(object, single) {
    return (msgs) => {
      for (const [i, r] of msgs.entries()) {
        const f = M.fn(r);
        const own = (d) => L.tidy(msgs, i, object, d);
        if (f === single && (!isProg(object) || !!r[5] === (object === 'mossprogram'))) { const d = M.dumpData(r).slice(0, SZ[object]); if (d.length === SZ[object]) return own(d); }
        const w = M.dumpWhere(r);
        const items = w ? L.dumpItems(r) : f === 0x50 ? L.allParts(r).items : [];
        const it = items.find((x) => x.object === object);
        if (it) return own(it.data);
        if (object === 'global' && f === 0x50) return L.allParts(r).global;
      }
      return null;
    };
  }

  // ------------------------------------------------------------------ what the unit sends
  // A change made on the unit (41 / 53 / 6D) or a dump it sends moves the page.
  const ADDRESS = {};
  function addressOf(object) {
    if (ADDRESS[object]) return ADDRESS[object];
    const m = new Map();
    for (const p of PARAMS[object]) {
      if (p.spare || p.test !== undefined || p.perf !== undefined || p.osc !== undefined) continue;
      const k = object === 'drumkit' ? `${p.note}:${p.si}` : object === 'arppattern' ? `${p.step ?? 0}:${p.tone ?? 0}:${p.si}` : p.sg >= 0 ? `${p.sg}:${p.si}` : null;
      if (k != null && p.si != null && !m.has(k)) m.set(k, p);
    }
    return (ADDRESS[object] = m);
  }
  const MOSS_OSC = MOSS.filter((p) => p.osc !== undefined);
  // A play mode's 41 (the panel in PROG / COMBI PLAY) names the edit mode's parameter through the OS's tables
  // (re/korg/triton/work/rack_notes.txt): a PCM program's arpeggiator 1 / 2 = 1C / 1D and group 5 = group 0 index 14, 15,
  // 22, 25; an EXB-MOSS program's 3 / 4 = 4B / 4C and 6 = group 28 index 15, 16, 23, 26; a combination's group g < 0B =
  // g + 1 and 0B = group 0 index 6, 7, 14, 16.
  /** The edit mode's [group, index] of a 41 from the unit, or null when it is not about this object. */
  function editKey(object, mm, sg, si) {
    if (mm === O.MODE_OF[object]) return [sg, si];
    if (object === 'program' && mm === 2) return sg === 1 || sg === 2 ? [sg + 0x1b, si] : sg === 5 && si < 4 ? [0, [14, 15, 22, 25][si]] : null;
    if (object === 'mossprogram' && mm === 2) return sg === 3 || sg === 4 ? [sg + 0x48, si] : sg === 6 && si < 4 ? [28, [15, 16, 23, 26][si]] : null;
    if (object === 'combination' && mm === 0 && K) return sg < 0x0d ? [sg + 1, si] : sg === 0x0d && si < 4 ? [0, [6, 7, 14, 16][si]] : null;
    if (object === 'combination' && mm === 0) return sg < 0x0b ? [sg + 1, si] : sg === 0x0b && si < 4 ? [0, [6, 7, 14, 16][si]] : null;
    return null;
  }
  /** The page's data after what the unit sent, or null when it is not about this page. */
  function incoming(object, raw, data) {
    const f = M.fn(raw);
    const put = (p, v) => { if (!p || !data) return null; const d = Uint8Array.from(data); writeParam(d, p, v); keep(object, d); return d; };
    if (f === 0x41 && raw.length >= 13) {
      const [mm, sg, si, v] = [raw[5], raw[7], raw[9], M.s14(raw[10], raw[11])];
      if (isProg(object) && !synced[object]) return null; // the other kind's page has the current program
      if (isProg(object) && mm === 2 && sg === 0 && si < 8 && data) { O.perf.values[si] = v; return Uint8Array.from(data); }
      const at = editKey(object, mm, sg, si);
      if (!at) return null;
      const osc = object === 'mossprogram' && data ? MOSS_OSC.find((p) => { const a = p.address(data); return a && a[0] === at[0] && a[1] === at[1]; }) : null;
      return put(osc || addressOf(object).get(at.join(':')), v);
    }
    if (object === 'drumkit') {
      if (f === 0x40 && unit.mode === M.GLOBAL_MODE) { O.kitState.shift = O.shiftOf(M.dumpData(raw).slice(0, raw[5] ? SZ.mossprogram : SZ.program)); return null; }
      if (f === 0x53 && raw.length >= 12 && (raw[5] | (raw[7] << 7)) === O.kitState.kit && O.kitState.shift != null) return put(addressOf(object).get(`${Math.max(0, Math.min(127, raw[6] + O.kitState.shift))}:${raw[8]}`), M.s14(raw[9], raw[10]));
    }
    if (f === 0x6d && object === 'arppattern' && raw.length >= 15 && ((raw[6] << 7) | raw[7]) === O.arpState.pattern) {
      const m = addressOf(object);
      return put(m.get(`${raw[8]}:${raw[9]}:${raw[11]}`), M.s14(raw[12], raw[13]));
    }
    if ([0x6e, 0x48, 0x6f].includes(f) && (object === 'multi' || object === 'cuelist')) return seqIncoming(object, raw);
    if ((f === 0x40 && isProg(object) && !!raw[5] === (object === 'mossprogram')) || (f === 0x49 && object === 'combination')) {
      const d = M.dumpData(raw).slice(0, SZ[object]);
      if (d.length < SZ[object]) return null;
      keep(object, d);
      return d;
    }
    return null;
  }
  const receive = (object) => (raw, data) => {
    // a mode button on the unit: another sound may be in the edit buffers now, so the next change sends the page's whole
    if (M.fn(raw) === 0x4e && raw[5] !== unit.mode) {
      for (const o of ['program', 'mossprogram', 'combination', 'multi']) keep(o, null);
      O.kitState.shift = null;
      M.noteUnit(raw);
      unit.api?.g?.renderStatus?.();
      return null;
    }
    M.noteUnit(raw);
    O.afterRefusal(object, raw);
    return incoming(object, raw, data);
  };

  // ------------------------------------------------------------------ pictures
  const fxName = (d, b) => `${(T.EFFECT_TYPES[d[b.type]] ?? '---').slice(0, 14)}${d[b.type + 1] & 0x40 ? '' : ' off'}`;
  const IFX = O.BLOCKS.slice(0, 5);
  /** The insert effects, the two master effects (sends) and the master EQ, as on the routing pages. */
  function fxChain({ data }) {
    return h('div.fx-chain', blockChain([
      ...IFX.map((b, n) => ({ label: b.key, sub: O.ifxTaken(data, n) ? `(${IFX[n - 1].key})` : fxName(data, b) })),
      { label: 'MFX1 (send 1)', sub: fxName(data, O.BLOCKS[5]) }, { label: 'MFX2 (send 2)', sub: fxName(data, O.BLOCKS[6]) }, { label: 'Master EQ', sub: '3-band' },
    ], { perRow: 4, w: 84 }));
  }
  const FX_INFO = {
    ...(K ? geCards : {}),
    BUS: { draw: fxChain, note: `Each insert effect passes on to the next with Chain on, or to its BUS Select. ${O.DOUBLE_NOTE}` },
    'MFX Setup': { draw: fxChain },
  };

  // ------------------------------------------------------------------ UTILITY commands: the result sent as the unit takes it
  async function done(api, d) {
    const object = api.obj.key;
    api.setData(d);
    if (O.MODE_OF[object]) api.send(wholeIn(object)(d, api.ctx));
    else if (ITEM[object]) api.send(itemWhole(object)(d, api.ctx));
  }
  const commands = (object) => C.commandActions(object, P, done);
  const initAction = (object, make, label) => ({
    label: 'Init', title: `Load ${label} (the ${who}'s own) into the editor and its edit buffer`,
    run: (api) => { const d = make(); api.setData(d); api.send(wholeIn(object)(d, api.ctx)); },
  });

  // ------------------------------------------------------------------ slots
  const bankName = (b) => (b === BANK_G ? 'G (GM)' : b === BANK_GD ? 'g(d) (GM drums)' : b > BANK_G ? `${programBankName(b)} (GM variations)` : programBankName(b));
  const isMemory = (b) => b < BANK_G;
  const playProgram = (bank, i, ctx) => { keep('program', null); keep('mossprogram', null); O.perf.values.fill(0); return [...M.enterMode(ctx, 2), ...M.selectMessages(ctx, 'program', bank, i)]; };
  const channelText = (ctx) => ((ctx?.deviceId ?? 0) & 15) + 1;
  const programSlots = (object, banks) => ({
    label: object === 'program' ? 'Programs' : 'EXB-MOSS programs', banks: banks.map((b) => [b, bankName(b)]), count: 128, name: O.nameOf,
    slotLabel: (bank, i) => programLabel(bank, i),
    names: (bank) => (isMemory(bank) ? null : list(128, (n) => gmProgramName(bank, n))),
    fetch: M.serial(async (api, bank, i) => {
      if (isMemory(bank)) { const d = await C.readStoredNow(api, object, bank, i); await learnGes(api, object, d); return d; }
      // the GM banks are in ROM: selected, then the edit buffer read
      api.send(playProgram(bank, i, api.ctx));
      await wait(200);
      const d = M.dumpData(await M.ask(api, msg.programRequest(api.ctx), 0x40, SZ.program)).slice(0, SZ.program);
      keep('program', d);
      return d;
    }),
    scanBank: scan(SZ[object], (ctx, bank) => msg.programsRequest(ctx, M.KIND.bank, bank), 0x4c, 128),
    fetchName: nameOne(object), bySlot, scannable: isMemory,
    recall: playProgram,
    // in and out of Prog Edit (the Performance Editor's offsets go), the program, the write (11, in Prog Play)
    store: (bank, i, ctx, d) => { keep(object, d); unit.mode = 2; return [msg.mode(ctx, 3), msg.mode(ctx, 2), ...O.dumpOf[object](ctx, d), msg.writeProgram(ctx, bank, i)]; },
    writable: isMemory, needs: 'reply',
    note: (bank, ctx) => (object === 'mossprogram' ? 'Bank F: there with an EXB-MOSS board fitted. Play selects the program; Store writes it (Memory Protect Program off).'
      : isMemory(bank) ? `Play selects the program (bank select and program change on the global channel, ${channelText(ctx)}). Store writes it (Memory Protect Program off).`
        : `The GM programs are in the ${who}'s ROM, so their names are already listed${bank > BANK_G && bank < BANK_GD ? ' (a number without a variation plays the G program)' : ''}: Play and Edit select them; Store into another bank.`),
  });
  const combiSlots = {
    label: 'Combinations', banks: COMBI_BANKS.map((b) => [b, combiBankName(b)]), count: 128, name: O.nameOf,
    slotLabel: (bank, i) => combiLabel(bank, i),
    fetch: M.serial(async (api, bank, i) => { const d = await C.readStoredNow(api, 'combination', bank, i); await learnGes(api, 'combination', d); return d; }),
    scanBank: scan(SZ.combination, (ctx, bank) => msg.combisRequest(ctx, M.KIND.bank, bank), 0x4d, 128),
    fetchName: nameOne('combination'), bySlot,
    recall: (bank, i, ctx) => { keep('combination', null); return [...M.enterMode(ctx, 0), ...M.selectMessages(ctx, 'combination', bank, i)]; },
    store: (bank, i, ctx, d) => { keep('combination', d); unit.mode = 0; return [msg.mode(ctx, 0), ...O.dumpOf.combination(ctx, d), msg.writeCombi(ctx, bank, i)]; },
    writable: () => true, needs: 'reply',
    note: 'Play selects the combination; Store writes it (Memory Protect Combination off).',
  };
  /** A drum kit or pattern: Edit reads it, Store writes the editor's copy over it. */
  function itemSlots(object, label, count, slotLabel, request, want, state, key) {
    return {
      label, banks: [[0, label]], count, slotLabel, name: O.nameOf,
      fetch: M.serial(async (api, _b, i) => { state[key] = i; const d = await C.readStoredNow(api, object, 0, i); keep(object, d); return d; }),
      scanBank: scan(SZ[object], request, want, count),
      fetchName: nameOne(object), bySlot,
      store: (_b, i, ctx, d) => { state[key] = i; keep(object, d); return [ITEM[object].at(ctx, d, i)]; },
      writable: () => true, needs: 'reply',
      note: `Edit reads it into the page (the page then edits it on the ${who}); Store writes the page over it.`,
    };
  }

  // ------------------------------------------------------------------ the multis (the TRITON's songs) and cue lists
  // The multis live in one memory, which one dump carries (18 -> 48; korg-triton-seq.js). The Multi page is the current
  // multi: a change goes as a 41 in Multi mode; the multi whole, a name, a pattern or RPPR setting and Store go as the
  // whole multi memory (a 48 replaces every multi), so each such write reads the memory from the unit first and puts the
  // page's multi into what it read (seqWrite). When the read fails nothing is written. Multis are made on the unit.
  // seq.image: the memory as last read or written (names; the .syx export); seq.n: the page's multi; seq.api: the api of
  // the last read (a write's read and send go through it); seq.part / seq.more: a STUDIO's 48 that waits for its 6F
  const seq = { image: null, n: null, api: null, part: null, more: false };
  L.hooks.seqSent = (image) => { seq.image = image; };
  const seqNeedsRead = `Read the ${who}'s ${W.many} first (their memory goes back as one dump, with every ${W.one} in it).`;
  const readSeqNow = async (api) => {
    seq.api = api;
    await M.modeNow(api); // no unit: this fails at once, not after the long dump's timeout
    seq.image = await C.readSeqNow(api);
    return seq.image;
  };
  const seqMessages = C.seqMessages;
  const num = (n) => `${W.slot}${pad(n)}`;
  /** image -> the image with `rec` as multi n (the page's when n is null, else the current one), multi n current. */
  const multiInto = (rec, n = null) => (image) => {
    const at = n ?? seq.n ?? S.currentSong(image);
    const next = S.withMulti(image, at, S.withRouting(rec)); // the INT / EXT bits follow the tracks' Status, as the OS keeps them
    if (!next) throw new Error(`${W.One} ${num(at)} is not on the ${who} (${W.many} are made on the ${who}).`);
    return S.withCurrent(next, at);
  };
  // The builders the pages call are synchronous: they queue the write (seqJob.pending, by key: the page's multi, a Store;
  // a newer write of the same key replaces the older) and send only the mode change at once. Each write reads again.
  const seqJob = { running: null, pending: new Map(), last: null };
  const ownApi = (a) => !!a?.g?.client && a.g.connected !== false && (a.g.def === def || a.g.def?.identity === def.identity);
  const seqApi = () => [seq.api, unit.api].find(ownApi) || null;
  const say = (api, text, kind) => { try { (api.toast || toast)(text, kind, kind === 'good' ? 5000 : 9000); } catch { /* no page here */ } };
  const writeSeqOnce = M.serial(async (api, job) => {
    let image;
    api.g.setBusy?.(1, `Reading the ${who}'s ${W.many} before writing ${job.what}`);
    try { image = await readSeqNow(api); } catch (err) {
      return { ok: false, unread: true, text: `Nothing was written: the ${who}'s ${W.many} could not be read first (${err?.message || err}).` };
    } finally { api.g.setBusy?.(0); }
    let next;
    try { next = job.make(image); } catch (err) { return { ok: false, text: `Nothing was written: ${err?.message || err}` }; }
    api.g.setBusy?.(1, `Writing ${job.what} into the ${who}'s ${W.memory}`);
    try {
      const refused = await L.sendInTurn(api, [...M.enterMode(api.ctx, 4), ...seqMessages(api.ctx, next)]);
      if (refused) { unit.mode = null; return { ok: false, text: `The ${who} refused the ${W.memory} or did not answer (Memory Protect ${W.One} must be off): ${job.what} was not written.` }; }
      seq.image = next;
      if (job.multi) seq.n = S.currentSong(next);
      return { ok: true, text: `Wrote ${job.what} into the ${who}'s ${W.memory} (read from the ${who} first: its other ${LISTS} stay as they were).` };
    } finally { api.g.setBusy?.(0); }
  });
  async function runSeqJobs(api) {
    while (seqJob.pending.size) {
      const [key, job] = seqJob.pending.entries().next().value;
      seqJob.pending.delete(key);
      const r = await writeSeqOnce(api, job);
      seqJob.last = { key, ...r };
      if (r.unread) seqJob.pending.clear(); // no unit to read from: the writes asked for meanwhile go neither
      if (!r.ok && job.multi) keep('multi', null); // the unit does not hold the page's multi
      if (!r.ok || job.loud) say(api, r.text, r.ok ? 'good' : 'warn');
    }
  }
  /** Queue a write of the memory (make: the image read -> the image to send). Sends nothing at once. */
  function seqWrite(key, job) {
    const api = seqApi();
    if (!api) throw new Error(`Not sent: the ${who} is not connected (its ${W.many} are read from it before each write).`);
    const was = seqJob.pending.get(key);
    seqJob.pending.delete(key); // the newer write goes last
    seqJob.pending.set(key, { ...job, loud: job.loud || !!was?.loud });
    // writeSeqOnce is serial and the first one joins its queue now: a read asked for after this waits for the write
    if (!seqJob.running) seqJob.running = runSeqJobs(api).finally(() => { seqJob.running = null; });
  }
  /** Queue the page's multi (n: Store over that one). */
  const multiWrite = (rec, n = null, loud = false) => seqWrite(n == null ? 'multi' : `store:${n}`, {
    what: n == null ? (seq.n != null ? `the page's ${W.one} (${num(seq.n)})` : `the page's ${W.one}`) : `the page as ${W.one} ${num(n)}`, make: multiInto(rec, n), loud, multi: true,
  });
  /** Queue the page's cue list. */
  const cueInto = (rec) => { const k = O.cueState.list; const copy = Uint8Array.from(rec); return (image) => S.withCue(image, k, copy); };
  const cueWrite = (rec, loud = false) => seqWrite(`cue:${O.cueState.list}`, { what: `cue list C${pad(O.cueState.list, 2)}`, make: cueInto(rec), loud });
  /** A change on the Multi page that needs the multi whole: the page's multi into the memory read first. */
  function multiLive(ctx, rec) {
    if (!seq.image) throw new Error(seqNeedsRead);
    multiWrite(rec);
    const pre = M.enterMode(ctx, 4);
    return pre.length ? pre : null;
  }
  /** Send, Init, a command's result: the mode change now, then the memory read and written with the page's multi. */
  const multiWhole = (d, ctx) => { keep('multi', d); multiWrite(d, null, true); unit.mode = 4; return [msg.mode(ctx, 4)]; };
  // a name change before the memory is read sends nothing (the page's warning says why); Send reads it itself
  const multiName = (d, ctx) => { keep('multi', d); return seq.image ? multiLive(ctx, d) : null; };
  /** A 48 from the unit (a dump started on it, or the reply): the image, and the current multi (or the page's cue list)
   *  from it. A STUDIO's comes in three: the 48 waits for its 6F. */
  function seqIncoming(object, raw) {
    const f = M.fn(raw);
    if (f === 0x6e) { if (M.isSongMark(raw)) seq.more = true; return null; }
    const more = f === 0x6f ? M.dumpData(raw) : null;
    if (f === 0x48) { seq.part = M.dumpData(raw); if (seq.more) return null; }
    seq.more = false;
    if (!seq.part || seq.part.length < S.HEAD) return null;
    const image = S.joinSeq(seq.part, more);
    seq.image = image;
    if (object === 'cuelist') return S.cueList(image, O.cueState.list);
    const rec = S.multiRecord(image, S.currentSong(image));
    if (rec) { keep('multi', rec); seq.n = S.currentSong(image); }
    return rec;
  }
  const multiSlots = {
    label: W.Many, banks: [[0, W.Many]], count: model.multis, name: O.nameOf, slotLabel: (_b, i) => num(i),
    fetch: M.serial(async (api, _b, i) => {
      const rec = S.multiRecord(await readSeqNow(api), i);
      if (!rec) throw new Error(`${W.One} ${num(i)} is empty on the ${who} (${W.many} are made on the ${who}).`);
      seq.n = i;
      return rec;
    }),
    // one dump has every multi's name
    scanBank: M.serial(async (api, _bank, onName) => { for (const [n, name] of S.multiNames(await readSeqNow(api))) onName(n, name); }),
    recall: (_b, i, ctx) => { keep('multi', null); return i < 128 ? [...M.enterMode(ctx, 4), ...M.selectMessages(ctx, 'multi', 0, i)] : null; },
    // the mode change now; the memory is read, the page put over multi i in it and sent back (seqWrite)
    store: (_b, i, ctx, d) => { keep('multi', d); multiWrite(d, i, true); unit.mode = 4; return [msg.mode(ctx, 4)]; },
    storeQuestion: (_b, i) => `Store the page into ${W.one} ${num(i)}? The ${who}'s ${W.memory} is read from it first and goes back with only ${W.one} ${num(i)} changed (it must be a ${W.one} made on the ${who}; Memory Protect ${W.One} off).`,
    writable: () => true, needs: 'reply',
    note: `Play sends Song Select (${W.many} 000-127; the ${who} takes it in ${W.mode} with its MIDI Clock External). Store puts the page over a ${W.one} there is; the others stay (Memory Protect ${W.One} off). New ${W.many} are made on the ${who}.`,
  };

  // ------------------------------------------------------------------ the realtime controls
  // The front panel's knobs (A: Cutoff, Resonance, EG Intensity, Release; B: the sound's assignments), SW1 / SW2, and the
  // controllers a keyboard sends it.
  const chan = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const assignOf = (k) => (ctx) => {
    const object = unit.mode === 0 || unit.mode === 1 ? 'combination' : unit.mode === 4 ? 'multi' : synced.mossprogram ? 'mossprogram' : 'program';
    const p = PARAMS[object].find((x) => x.label === `Knob${k + 1}-B Assign`);
    const d = ctx?.data?.[object];
    if (!p || !d) return null;
    const v = readParam(d, p);
    return { v, text: p.options.find(([x]) => x === v)?.[1] ?? String(v), object };
  };
  const ccOfAssign = (text) => { const m = /CC#(\d+)/.exec(text); return m ? Number(m[1]) : null; };
  const ON = [[0, 'Off'], [1, 'On']];
  const cc = (n) => (v, ctx) => [[0xb0 | chan(ctx), n, v & 0x7f]];
  const sw = (n) => (v, ctx) => [[0xb0 | chan(ctx), n, v ? 127 : 0]];
  const PEDALS = 'Keyboard controllers';
  const RT_PARAMS = [
    ...[['Knob 1-A: LPF Cutoff', 74], ['Knob 2-A: Resonance / HPF', 71], ['Knob 3-A: EG Intensity', 79], ['Knob 4-A: EG Release', 72]].map(([label, n], i) => ({ key: `rt${i}`, label, group: 'Knobs (A)', offset: i, min: 0, max: 127, send: cc(n), help: `Control change ${n} on the global channel` })),
    ...list(4, (k) => {
      const of = assignOf(k);
      return {
        key: `rtb${k}`, label: `Knob ${k + 1}-B`, group: 'Knobs (B)', offset: 4 + k, min: 0, max: 127,
        dynamic: (_d, ctx) => { const a = of(ctx); return a ? { label: `Knob ${k + 1}-B: ${a.text}`, help: `Its assignment in the ${a.object === 'mossprogram' ? 'program' : a.object}` } : { label: `Knob ${k + 1}-B`, help: 'Its assignment is not read yet' }; },
        send: (v, ctx) => { const a = of(ctx); if (!a) return null; if (/^Master Vol/i.test(a.text)) return [msg.masterVolume(ctx, (v & 0x7f) << 7)]; const n = ccOfAssign(a.text); return n == null ? null : cc(n)(v, ctx); },
      };
    }),
    { key: 'rtsw1', label: 'SW1 (CC#80)', group: 'Switches', offset: 8, min: 0, max: 1, options: ON, send: sw(80), help: 'SW1 when its assign is SW1 Mod.(CC#80)' },
    { key: 'rtsw2', label: 'SW2 (CC#81)', group: 'Switches', offset: 9, min: 0, max: 1, options: ON, send: sw(81), help: 'SW2 when its assign is SW2 Mod.(CC#81)' },
    { key: 'rtjy', label: 'Joystick +Y (CC#01)', group: PEDALS, offset: 10, min: 0, max: 127, send: cc(1) },
    { key: 'rtjn', label: 'Joystick -Y (CC#02)', group: PEDALS, offset: 11, min: 0, max: 127, send: cc(2) },
    { key: 'rtpb', label: 'Joystick X (pitch bend)', group: PEDALS, offset: 12, size: 2, signed: true, min: -8192, max: 8191, send: (v, ctx) => { const x = v + 8192; return [[0xe0 | chan(ctx), x & 0x7f, (x >> 7) & 0x7f]]; } },
    K ? { key: 'rtrb', label: 'Value slider (CC#18)', group: PEDALS, offset: 14, min: 0, max: 127, send: cc(18) } : { key: 'rtrb', label: 'Ribbon (CC#16)', group: PEDALS, offset: 14, min: 0, max: 127, send: cc(16) },
    { key: 'rtdp', label: 'Damper (CC#64)', group: PEDALS, offset: 15, min: 0, max: 127, send: cc(64) },
    { key: 'rtfp', label: 'Foot pedal (CC#04)', group: PEDALS, offset: 16, min: 0, max: 127, send: cc(4) },
    { key: 'rtmv', label: 'Master volume', group: 'Master', offset: 17, min: 0, max: 127, send: (v, ctx) => [msg.masterVolume(ctx, (v & 0x7f) << 7)], help: 'Universal master volume (F0 7F 0g 04 01 lsb msb F7)' },
  ];
  // the Extreme's third row: Valve Force by its NRPNs (MSB 00, LSB 10h-14h), its pan by CC#8, on the global channel
  if (model.valve) {
    const VALVE = 'Knobs (C): Valve Force';
    const nrpn = (n) => (v, ctx) => [[0xb0 | chan(ctx), 0x63, 0], [0xb0 | chan(ctx), 0x62, n], [0xb0 | chan(ctx), 0x06, v & 0x7f]];
    RT_PARAMS.push(
      ...[['Knob 1-C: Input Trim', 0x11], ['Knob 2-C: Tube Gain', 0x13], ['Knob 3-C: Ultra Boost', 0x12], ['Knob 4-C: Output Level', 0x14]].map(([label, n], i) => ({ key: `rtc${i}`, label, group: VALVE, offset: 18 + i, min: 0, max: 127, send: nrpn(n), help: `NRPN 00 / ${n} (decimal) on the global channel` })),
      { key: 'rtcon', label: 'Valve Force on / off', group: VALVE, offset: 22, min: 0, max: 1, options: ON, send: (v, ctx) => nrpn(0x10)(v ? 127 : 0, ctx), help: 'NRPN 00 / 16' },
      { key: 'rtcpan', label: 'Pan (CC#08)', group: VALVE, offset: 23, min: 0, max: 127, send: cc(8), help: 'With the placement at Insert' },
    );
  }
  // the KARMA's own controls: each as the control change it has in Global, else as a parameter change of the current sound
  if (K) {
    const CONTROLLERS_AT = 840;
    const GROUPS = { 0: ['combination', 8], 1: ['combination', KARMA_SG.combination], 4: ['multi', KARMA_SG.multi] };
    const where = () => (unit.mode === 2 || unit.mode === 3 ? (synced.mossprogram ? ['mossprogram', unit.mode === 2 ? 3 : KARMA_SG.mossprogram] : ['program', unit.mode === 2 ? 1 : KARMA_SG.program]) : GROUPS[unit.mode]);
    const sendOf = (i, index, isSwitch) => (v, ctx) => {
      const n = ctx?.data?.global?.[CONTROLLERS_AT + i];
      const to = where();
      const d = to && ctx?.data?.[to[0]];
      const p = index && d ? addressOf(to[0]).get(`${KARMA_SG[to[0]]}:${index((d[K.KARMA_AT[to[0]] + 1] >> 5) & 1)}`) : null;
      if (p) { writeParam(d, p, v); keep(to[0], d); } // the page follows the panel
      if (n !== undefined && n < 96) return cc(n)(isSwitch ? (v ? 127 : 0) : v, ctx);
      if (!index || !to) return null;
      return [msg.param(ctx, unit.mode, to[1], index(d ? (d[K.KARMA_AT[to[0]] + 1] >> 5) & 1 : 0), v)];
    };
    const HELP = 'By its controller in Global (KARMA controllers), else as a parameter change';
    const GROUP = 'KARMA realtime controls';
    const add = (i, label, index, isSwitch, options = ON) => RT_PARAMS.push({ key: `rtk${i}`, label, group: i < 13 ? GROUP : 'Chord triggers', offset: 18 + i, min: 0, max: isSwitch ? 1 : 127, ...(isSwitch ? { options } : {}), send: sendOf(i, index, isSwitch), help: index ? HELP : 'Needs its controller in Global (KARMA controllers)' });
    list(8, (k) => add(k, `Knob ${k + 1}`, (scene) => 18 + 8 * scene + k, false));
    list(2, (k) => add(8 + k, `SW ${k + 1}`, (scene) => 1 + 2 * scene + k, true));
    add(10, 'Scene', () => 5, true, [[0, '1'], [1, '2']]);
    add(11, 'KARMA On/Off', () => 7, true);
    add(12, 'Latch', () => 6, true);
    list(4, (k) => add(13 + k, `Chord ${k + 1}`, null, true));
  }
  const RT_SIZE = model.valve ? 24 : K ? 35 : 18;
  function initRealtime() { const d = new Uint8Array(RT_SIZE); d.fill(64, 0, 8); d[14] = 64; d[17] = 127; if (model.valve) d.set([127, 64, 0, 127, 0, 64], 18); if (K) d.fill(64, 18, 26); return d; }

  // ------------------------------------------------------------------ status and connect
  function status() {
    return [
      { label: 'Mode', value: M.MODES[unit.mode] ?? (unit.mode == null ? 'not read' : `mode ${unit.mode}`), title: `The ${who}'s mode (as last read or set)` },
      ...(unit.known ? [{ label: 'EXB-MOSS', value: unit.moss ? 'fitted' : 'none', title: 'The EXB-MOSS board: its programs are bank F (the MOSS Program page)' }] : []),
      { icon: '↻', title: `Read the ${who}'s mode again`, run: (g) => { M.readMode(objectApi(g, g.def.objects[0])).then(() => g.renderStatus()).catch(() => {}); } },
    ];
  }
  // the current program, for its own page (not autoLoad: a program of the other kind is no failed read)
  const readCurrent = async (api) => {
    if (synced.program || synced.mossprogram) return; // an open page read it
    try { api.g.setObjectData('program', await currentProgram('program')(api)); } catch (err) { if (!synced.mossprogram) throw err; }
  };
  const connectTasks = [{ label: `Reading the ${who}'s mode`, run: async (api) => { await M.readMode(api); api.g.renderStatus?.(); } }, { label: 'Reading the current program', run: readCurrent }];

  // ------------------------------------------------------------------ the definition
  const SEND = `Send to ${who}`;
  const NUMBERS_NOTE = `The names of samples in RAM${model.boardFor.length ? ' or on EXB-PCM boards' : ''} stay in the unit: they show as numbers.`;
  const sound = (object, single, title) => ({
    params: PARAMS[object], name: O.nameOf, cols: 3, size: SZ[object], sendParam: liveSend(object), receive: receive(object),
    nameField: O.nameBox(0, 'Name', wholeIn(object)),
    sendAll: { label: SEND, title: `The whole ${title} into the ${who}'s edit buffer`, build: wholeIn(object) },
    toSyx: (d, ctx) => { const list = O.dumpOf[object](ctx, d); return list.length === 1 ? list[0] : list; },
    fromSyx: fromSyx(object, single),
  });
  const perfInfo = { 'Performance Editor': { note: `PROG PLAY's Performance Editor: it moves the program's own values on the ${who} (read back after each change).` } };
  const programObject = {
    ...sound('program', 0x40, 'program'),
    key: 'program', page: 'Program', icon: '◆', label: 'Program',
    get fetchOnOpen() { return !synced.mossprogram; },
    warning: () => otherKind('program'),
    init: () => SIM.initProgram(), fetch: currentProgram('program'), sections: O.PROGRAM_SECTIONS, ...(K ? { maxTabs: 14 } : {}),
    groupInfo: { ...O.egInfo(PROGRAM, ['Pitch EG', 'Filter1 EG', 'Filter2 EG', 'Amp1 EG', 'Amp2 EG']), ...FX_INFO, ...perfInfo, OSC1: { note: NUMBERS_NOTE } },
    note: `Each change goes to the ${who}'s program edit buffer at once (it shows PROG EDIT). Store writes it into a memory.`,
    ...(K ? { namesFrom: ['userge'] } : {}),
    toCommon: (d) => TR.programToCommon(d), fromCommon: (c, base) => TR.programFromCommon(c, base),
    actions: [initAction('program', () => SIM.initProgram(), 'an initial program'), ...commands('program')],
    slots: programSlots('program', PLAY_BANKS),
  };
  const mossObject = {
    ...sound('mossprogram', 0x40, 'program'),
    key: 'mossprogram', page: 'MOSS Program', icon: '◈', label: 'MOSS program',
    get fetchOnOpen() { return !synced.program; },
    init: () => SIM.initMoss(), fetch: currentProgram('mossprogram'), sections: O.MOSS_SECTIONS, maxTabs: 13,
    groupInfo: { ...O.egInfo(MOSS, ['Amp EG', 'EG1', 'EG2', 'EG3', 'EG4']), ...FX_INFO, ...perfInfo },
    warning: () => (unit.known && !unit.moss ? `This ${who} has no EXB-MOSS board: it cannot play these programs.` : otherKind('mossprogram')),
    note: 'The programs of bank F, played by the EXB-MOSS board (13 oscillator models). Each change goes to the program edit buffer at once.',
    ...(K ? { namesFrom: ['userge'] } : {}),
    toCommon: (d) => TR.mossToCommon(d), fromCommon: (c, base) => TR.mossFromCommon(c, base),
    actions: [initAction('mossprogram', () => SIM.initMoss(), 'an initial EXB-MOSS program'), ...commands('mossprogram')],
    slots: programSlots('mossprogram', [BANK_F]),
  };
  const partTabs = (object) => [{ key: O.PARTS_TAB[object], label: O.PARTS_TAB[object] }, ...O.COMMON_SECTIONS];
  const combiObject = {
    ...sound('combination', 0x49, 'combination'),
    key: 'combination', page: 'Combination', icon: '▦', label: 'Combination',
    init: () => SIM.initCombi(), fetch: currentCombi,
    sections: [...partTabs('combination'), ...O.partSections('combination')], maxTabs: 13, groupInfo: FX_INFO,
    multi: O.multiPage('combination', model), namesFrom: ['program', 'mossprogram', K ? 'userge' : 'arppattern'],
    note: `Each change goes to the ${who}'s combination edit buffer at once (COMBI EDIT). Store writes it into a memory.`,
    toCommon: (d) => TR.combiToCommon(d), fromCommon: (c, base) => TR.combiFromCommon(c, base),
    actions: [initAction('combination', () => SIM.initCombi(), 'an initial combination'), ...commands('combination')],
    slots: combiSlots,
  };
  const multiObject = {
    key: 'multi', page: W.One, icon: '▤', label: W.One, size: SZ.multi, params: MULTI, name: O.nameOf, cols: 3,
    init: () => SIM.initMulti(),
    fetch: M.serial(async (api) => {
      const image = await readSeqNow(api);
      const rec = S.multiRecord(image, S.currentSong(image));
      if (!rec) throw new Error(`The ${who} has no ${W.many} yet (make one on the ${who}: ${W.page}).`);
      keep('multi', rec);
      seq.n = S.currentSong(image);
      await learnGes(api, 'multi', rec);
      return rec;
    }),
    sections: [...partTabs('multi').slice(0, 1), ...(songs ? [{ key: 'Song', label: 'Song' }] : []), ...O.COMMON_SECTIONS, ...O.partSections('multi'), ...(model.audioTracks ? [{ key: 'Audio tracks', label: 'Audio tracks' }] : []), { key: 'Patterns', label: 'Patterns', rows: { match: /^Pattern U/, title: 'Patterns', head: 'No.' } }, { key: 'RPPR', label: 'RPPR', rows: { match: /^RPPR /, title: 'Keys', head: 'Key' } }],
    groupInfo: FX_INFO, multi: O.multiPage('multi', model), namesFrom: ['program', 'mossprogram', K ? 'userge' : 'arppattern'],
    sendParam: (() => {
      const live = liveSend('multi');
      return (p, v, data, ctx) => {
        // while the memory is being read and written, a change of the page joins that write (a 41 now could be undone by a
        // write read before it)
        if ((seqJob.running || seqJob.pending.size) && seq.image && ctx?.data?.multi === data) { keep('multi', data); multiWrite(data); return null; }
        // in step with the unit's multi but in another mode: the mode and the change
        if (O.hasChange(p, data, ctx) && ctx?.data?.multi === data && inStep('multi', p, data) && unit.mode !== 4) { keep('multi', data); return [...M.enterMode(ctx, 4), ...O.changesOf('multi', p, data, ctx)]; }
        return live(p, v, data, ctx);
      };
    })(),
    receive: receive('multi'),
    nameField: [
      O.nameBox(0, 'Name', multiName),
      ...list(16, (t) => ({ ...O.nameBox(O.TRACK_NAME_AT(t), `Track ${t + 1}`, multiName), part: t })), // in the Tracks table's Name column
      ...O.PATTERN_NAMES.map((at, k) => ({ ...O.nameBox(at, 'Name', multiName), section: 'Patterns', card: `Pattern U${pad(k, 2)}` })),
    ],
    warning: () => (seq.image ? null : seqNeedsRead),
    note: `The ${who}'s current ${W.one}. Each change is sent at once (${W.mode}). Names, patterns, RPPR and Send write the ${W.memory}; the editor reads it first, so the other ${W.many} stay. Make new ${W.many}${songs ? ', their events' : ''} and pattern data on the ${who}.`,
    sendAll: {
      label: SEND, title: `The ${W.one} into the ${who}'s ${W.memory} (read from the ${who} first: its other ${W.many} stay)`, build: multiWhole,
      question: () => `Write the page into ${seq.n != null ? `${W.one} ${num(seq.n)}` : `the ${who}'s current ${W.one}`}? The ${W.memory} is read from the ${who} first and goes back with only that ${W.one} changed (Memory Protect ${W.One} off).`,
    },
    /** The memory as last read with the page's multi in it (nothing is sent). */
    toSyx: (d, ctx) => { if (!seq.image) throw new Error(seqNeedsRead); return seqMessages(ctx, multiInto(d)(seq.image)); },
    fromSyx: (msgs) => {
      const i = [0x48, 0x50].map((f) => msgs.findIndex((r) => M.fn(r) === f)).find((k) => k >= 0) ?? -1;
      const [m, next] = [msgs[i], msgs[i + 1]];
      const extra = next && M.fn(next) === 0x6f ? next : null;
      const got = !m ? null : M.fn(m) === 0x48 ? S.joinSeq(M.dumpData(m), extra && M.dumpData(extra)) : L.allParts(m, extra).seq;
      const image = got && got.length >= S.HEAD ? L.tidySeq(msgs, i, got) : null;
      return image ? S.multiRecord(image, S.currentSong(image)) : null;
    },
    toCommon: (d) => TR.multiToCommon(d), fromCommon: (c, base) => TR.multiFromCommon(c, base),
    actions: [initAction('multi', () => SIM.initMulti(), `an initial ${W.one}`), ...commands('multi'), L.SAVE_SNG_ACTION, ...(model.karma ? [L.SAVE_SMF_ACTION] : [])],
    slots: multiSlots,
  };
  // the TRITON's cue lists (SEQ P2.1): 20 lists of up to 100 steps (song, repeats, Load FX), in the sequencer memory
  const songNameOf = (n) => (seq.image ? (S.multiNames(seq.image).find(([k]) => k === n)?.[1] ?? '') : '');
  const cueWhole = (d, ctx) => { cueWrite(d, true); unit.mode = 4; return [msg.mode(ctx, 4)]; };
  const cueChange = (d, ctx) => { if (!seq.image) return null; cueWrite(d); const pre = M.enterMode(ctx, 4); return pre.length ? pre : null; };
  const cueObject = songs ? {
    key: 'cuelist', page: 'Cue lists', icon: '☰', label: 'Cue list', size: S.CUE,
    init: () => S.initCue(O.cueState.list),
    target: { label: 'Cue list', options: () => list(S.CUES, (k) => [k, `C${pad(k, 2)}${seq.image ? `: ${O.nameOf(S.cueList(seq.image, k))}` : ''}`]), value: () => O.cueState.list, set: (v) => { O.cueState.list = Number(v); } },
    fetch: M.serial(async (api) => S.cueList(await readSeqNow(api), O.cueState.list)),
    params: O.cueParams(songNameOf), name: O.nameOf, cols: 4,
    sections: [{ key: 'Cue list', label: 'Cue list' }, { key: 'Steps', label: 'Steps', rows: { match: /^Step \d/, title: 'Steps', head: 'Step' } }],
    sendParam: (_p, _v, data, ctx) => cueChange(data, ctx),
    receive: receive('cuelist'),
    nameField: O.nameBox(0, 'Name', cueChange),
    warning: () => (seq.image ? null : seqNeedsRead),
    toCommon: (d) => cueListToCommon(d, model), fromCommon: (c, base) => cueListFromCommon(c, base, model),
    note: `Each change writes the ${who}'s ${W.memory}. The editor reads it first, so the songs and other cue lists stay.`,
    sendAll: {
      label: SEND, title: `The cue list into the ${who}'s ${W.memory} (read from the ${who} first: the rest stays)`, build: cueWhole,
      question: () => `Write the page into cue list C${pad(O.cueState.list, 2)}? The ${who}'s ${W.memory} is read from it first and goes back with only that cue list changed (Memory Protect Song off).`,
    },
    toSyx: (d, ctx) => { if (!seq.image) throw new Error(seqNeedsRead); return seqMessages(ctx, cueInto(d)(seq.image)); },
    fromSyx: (msgs) => { const m = msgs.find((r) => M.fn(r) === 0x48); return m ? S.cueList(M.dumpData(m), O.cueState.list) : null; },
    actions: [L.SAVE_SNG_ACTION],
  } : null;
  const globalObject = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SZ.global, autoLoad: true, notLive: true,
    init: () => SIM.initGlobal(),
    fetch: M.serial(async (api) => { await M.modeNow(api); return M.dumpData(await M.ask(api, msg.globalRequest(api.ctx), 0x51, SZ.global)).slice(0, SZ.global); }),
    params: GLOBAL, cols: 3, sections: O.GLOBAL_SECTIONS,
    nameField: list(32, (i) => ({ ...O.nameBox(0x148 + 16 * i, pad(i & 15, 2), null), section: 'Category', card: `${i < 16 ? 'Program' : 'Combination'} categories` })),
    note: `Changes stay in the editor until Send. To keep them after power off, press ${K ? 'REC/WRITE' : 'WRITE'} in Global mode on the ${who} (Update Global Setting).`,
    sendAll: { label: SEND, title: `The global settings (with the user scales and category names) into the ${who}`, build: (d, ctx) => [msg.global(ctx, d)] },
    toSyx: (d, ctx) => msg.global(ctx, d),
    fromSyx: fromSyx('global', 0x51),
    actions: [...commands('global'), L.SAVE_PCG_ACTION],
  };
  const itemObject = (object, state, key, single) => ({
    size: SZ[object], fetch: stored(object, () => state[key]), params: PARAMS[object], name: O.nameOf,
    sendParam: itemSend(object), receive: receive(object), nameField: O.nameBox(0, 'Name', itemWhole(object)),
    sendAll: { memory: true, label: SEND, title: `Write this ${object === 'drumkit' ? 'kit' : 'pattern'} into the ${who}`, build: itemWhole(object) },
    toSyx: (d, ctx) => ITEM[object].at(ctx, d, state[key]), fromSyx: fromSyx(object, single),
  });
  const kitObject = {
    ...itemObject('drumkit', O.kitState, 'kit', 0x52),
    key: 'drumkit', page: 'Drum kits', icon: '◎', label: 'Drum kit',
    init: () => SIM.initKit(),
    target: { label: 'Kit', options: (ctx) => kitOptions(ctx, model.kits), value: () => O.kitState.kit, set: (v) => { O.kitState.kit = Number(v); } },
    sections: [{ key: 'Keys', label: 'Keys' }], kit: O.kitView(KIT, model),
    note: `GLOBAL > Drum Kit: each change reaches the kit in the ${who}'s memory at once (it goes to Global mode for it; Memory Protect Drum Kit off). The GM kits are in ROM.`,
    toCommon: (d) => TR.kitToCommon(d), fromCommon: (c, base) => TR.kitFromCommon(c, base),
    actions: commands('drumkit'),
    slots: itemSlots('drumkit', 'Drum kits', model.kits, (_b, i) => kitLabel(i), (ctx) => msg.kitsRequest(ctx), 0x52, O.kitState, 'kit'),
  };
  // the KARMA's user GEs: 320 the unit keeps, made on a computer and loaded from .KGE files. The unit shows a GE's name and its
  // 16 realtime parameters; no page of it shows or edits what is inside, which is kept whole.
  const geState = { n: 0 };
  const GE_FIRST = K ? K.GE.first : 0;
  const geNameOf = (d) => { const end = d.subarray(0, 32).indexOf(0); return String.fromCharCode(...d.subarray(0, end < 0 ? 32 : end)).replace(/[^\x20-\x7e]/g, ' ').trimEnd(); };
  const geWrite = (d, ctx, n = geState.n) => { const known = userGes.get(GE_FIRST + n); if (known) userGes.set(GE_FIRST + n, { ...known, name: geNameOf(d) }); return [msg.ge(ctx, d, n)]; };
  const readGe = async (api, n) => {
    const d = K.geDataOf(M.dumpData(await M.ask(api, msg.geRequest(api.ctx, n), K.FN.geDump, SZ.userge + 4)), 1);
    if (!d) throw new Error('The GE arrived damaged (its checksum is wrong).');
    try { await learnGe(api, GE_FIRST + n); } catch { /* the page then says so */ }
    return d;
  };
  const geObject = K ? {
    key: 'userge', page: 'User GEs', icon: '✳', label: 'User GE', size: SZ.userge, cols: 4,
    init: () => SIM.initGe(),
    target: { label: 'GE', options: (ctx) => list(model.userGEs, (n) => [n, `${geNumber(GE_FIRST + n)} ${userGes.get(GE_FIRST + n)?.name ?? ctx?.names?.userge?.get?.(`${n >> 5}:${n & 31}`) ?? ''}`.trimEnd()]), value: () => geState.n, set: (v) => { geState.n = Number(v); } },
    fetch: M.serial((api) => readGe(api, geState.n)),
    params: [
      { key: 'gu', label: 'Parameters', section: 'GE', group: 'Realtime parameters', offset: 32, min: 0, max: 0, readOnly: true, generator: false, get: () => 0, set: () => {}, dynamic: () => (userGes.get(GE_FIRST + geState.n) ? { hidden: true } : { options: [[0, 'Not read yet']] }) },
      ...list(16, (i) => ({
        key: `gu${i}`, label: `${i + 1}`, section: 'GE', group: 'Realtime parameters', offset: 32 + 1972 + 8 * i, size: 1, min: 0, max: 255, readOnly: true, generator: false, get: () => 0, set: () => {},
        dynamic: () => { const x = userGes.get(GE_FIRST + geState.n)?.params?.[i]; return x ? { label: `${i + 1} ${x.name}`, options: [[0, `${x.min} to ${x.max}, first ${x.init}`]] } : { hidden: true }; },
      })),
    ],
    name: geNameOf, sendParam: () => null,
    nameField: {
      length: 32, label: 'Name', get: geNameOf,
      set: (d, text) => { const out = Uint8Array.from(d); for (let i = 0; i < 32; i++) out[i] = i < text.length ? text.charCodeAt(i) : 0; return out; },
      send: (d, ctx) => geWrite(d, ctx), help: 'Up to 32 printable ASCII characters; sent with the whole GE',
    },
    note: `The ${who}'s 320 user GEs, as sounds use them (GE Select 1190-1509). The ${who} has no page that edits one: it is read, named, moved and stored whole.`,
    sendAll: { memory: true, label: SEND, title: `Write this GE into the ${who}`, build: (d, ctx) => geWrite(d, ctx) },
    toSyx: (d, ctx) => msg.ge(ctx, d, geState.n),
    fromSyx: (msgs) => { for (const r of msgs) if (M.dumpWhere(r)?.object === 'userge') { const it = L.dumpItems(r)[0]; if (it) return it.data; } return null; },
    receive: (raw) => { const w = M.dumpWhere(raw); return w?.object === 'userge' && !w.all && w.bank * 32 + w.n === geState.n ? L.dumpItems(raw)[0]?.data ?? null : null; },
    toCommon: (d) => TR.geToCommon(d), fromCommon: (c, base) => TR.geFromCommon(c, base),
    actions: [L.SAVE_KGE_ACTION],
    slots: {
      label: 'User GEs', banks: list(10, (b) => [b, `U-${'ABCDEFGHIJ'[b]}`]), count: 32, name: geNameOf, slotLabel: (b, i) => geNumber(GE_FIRST + 32 * b + i),
      fetch: M.serial(async (api, b, i) => { geState.n = 32 * b + i; return readGe(api, geState.n); }),
      scanBank: M.serial(async (api, b, onName) => {
        const d = K.geDataOf(M.dumpData(await M.ask(api, msg.geBankRequest(api.ctx, b), K.FN.geDump, 32 * SZ.userge)), 0);
        if (!d) throw new Error('The GEs arrived damaged (their checksum is wrong).');
        for (let i = 0; i < 32; i++) onName(i, geNameOf(d.subarray(i * SZ.userge, (i + 1) * SZ.userge)));
      }),
      // the parameters' message is a third of the GE's and has its name
      fetchName: M.serial(async (api, b, i) => (await learnGe(api, GE_FIRST + 32 * b + i))?.name ?? ''), bySlot,
      store: (b, i, ctx, d) => { geState.n = 32 * b + i; userGes.delete(GE_FIRST + geState.n); return geWrite(d, ctx); },
      writable: () => true, needs: 'reply',
      note: 'Edit reads it into the page; Store writes the page over it. Sounds that use its number then play the new one.',
    },
  } : null;
  const arpObject = !ARPS ? null : {
    ...itemObject('arppattern', O.arpState, 'pattern', 0x69),
    key: 'arppattern', page: 'Arpeggio patterns', icon: '⋰', label: 'Arpeggio pattern', cols: 3,
    init: () => SIM.initArp(),
    target: { label: 'Pattern', options: (ctx) => arpOptions(ctx).slice(5).map(([v, l]) => [v - 5, l]), value: () => O.arpState.pattern, set: (v) => { O.arpState.pattern = Number(v); } },
    sections: [{ key: 'Pattern', label: 'Pattern' }, { key: 'Test', label: 'Test' }],
    groupInfo: { Steps: O.arpGrid(ARP), 'Fixed Note': { note: O.FIXED_NOTE_NOTE } },
    note: `GLOBAL > Arpeggio Pattern: each change reaches the user pattern in the ${who}'s memory at once (Memory Protect Arp. UsrPat off). P000-P004 are fixed.`,
    toCommon: (d) => TR.patternToCommon(d), fromCommon: (c, base) => TR.patternFromCommon(c, base),
    actions: commands('arppattern'),
    slots: itemSlots('arppattern', 'Arpeggio patterns', model.arpUsers, (_b, i) => arpLabel(i + 5), (ctx) => msg.arpsRequest(ctx), 0x69, O.arpState, 'pattern'),
  };
  const realtimeObject = {
    key: 'master', page: 'Realtime controls', icon: '◐', label: 'Realtime controls', size: RT_SIZE, init: initRealtime, params: RT_PARAMS, cols: 4,
    note: `The ${who}'s panel controls and a keyboard's controllers as the messages it takes, on the global channel.`,
    actions: [{ label: 'All Sound Off', title: 'All Sound Off and All Notes Off on channels 1-16', run: (api) => api.send(list(16, (c) => [[0xb0 | c, 0x78, 0], [0xb0 | c, 0x7b, 0]]).flat()) }],
  };

  // A Branch Library send that holds the multi memory (48) or, on the TRITON, the all data (50) replaces every multi on
  // the unit on purpose: it asks first and says so. Once the unit has taken it (23), the page's copy is what was sent.
  function sendQuestion(msgs) {
    const fs = msgs.map((m) => M.fn(m));
    const lost = `${songs ? 'Songs and cue lists' : 'Multis'} made or changed on the ${who} since this was read are lost.`;
    if (fs.includes(0x50)) return { title: `Replace the ${who}'s memory`, text: `This replaces everything in the dump on the ${who}: its ${songs ? '' : 'internal '}programs, combinations, drum kits${ARPS ? ', arpeggio patterns' : ''}, the global settings and every ${W.one}. ${lost}`, ok: 'Replace' };
    if (fs.includes(0x48)) return { title: `Replace the ${who}'s ${W.many}`, text: `This replaces the ${who}'s whole ${W.memory} with the one sent: every ${W.one} on it now. ${lost}`, ok: 'Replace' };
    return null;
  }
  function awaitOnSend(m) {
    const w = L.awaitOnSend(m);
    const f = M.fn(m);
    if (!w || ![0x48, 0x50, 0x6f].includes(f)) return w;
    const memory = () => (f === 0x6f ? seq.image && S.joinSeq(S.splitSeq(seq.image).seq, M.dumpData(m)) : f === 0x48 ? S.joinSeq(M.dumpData(m)) : L.allParts(m).seq);
    return { ...w, ok: (raw) => { const good = w.ok(raw); if (good) { seq.image = memory(); keep('multi', null); } return good; } };
  }

  const def = {
    unitSetup: setup,
    coverage,
    sysex: { manufacturer: [0x42], model: model.family, deviceIdDefault: 0 },
    minGap: 2,
    unitName: who,
    describe: M.describeFor(model),
    neverSend: M.never, skipOnSend: M.never,
    refusal: korgRefusal((raw) => M.fn(raw), { 0x22: M.refusalText, 0x24: M.refusalText }),
    identity: M.identityFor(model),
    describeIdentity: M.describeIdentityFor(model),
    ports: { input: model.port, output: model.port },
    link: M.link(model),
    linkNeeds: M.LINK_NEEDS,
    gapAfter: M.gapAfter,
    recognise: M.isMsg,
    isOwn: M.isOwnFor(model),
    isRequest: M.isRequest,
    deviceIds: [model.id],
    simulate: () => SIM.simulate(),
    libraryItems: L.libraryItems,
    rewriteOnSend: L.rewriteOnSend,
    skipOnSend: L.skipOnSend,
    awaitOnSend,
    sendQuestion,
    fullDump: L.FULL_DUMP,
    requests: L.REQUEST_LIST,
    templates: [
      ...Object.entries(M.MODES).map(([m, t]) => ({ label: `Mode: ${t}`, bytes: (ctx) => msg.mode(ctx, Number(m)) })),
      { label: 'Mode request', bytes: (ctx) => msg.modeRequest(ctx) },
    ],
    connectTasks,
    status,
    files: L.FILES,
    readFile: L.readFile,
    objects: [programObject, mossObject, combiObject, multiObject, ...(cueObject ? [cueObject] : []), globalObject, kitObject, ...(arpObject ? [arpObject] : []), ...(geObject ? [geObject] : []), realtimeObject],
  };

  // seqIdle(): resolves when every queued write of the multi memory is done (seqJob.last: the last one)
  const seqIdle = async () => { while (seqJob.running) await seqJob.running; };
  const test = { model, PARAMS, P, TR, RT_PARAMS, synced, keep, inStep, incoming, editKey, seq, seqJob, seqIdle, ccOfAssign, geState, readGe };
  return { def, test };
}
