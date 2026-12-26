// The classic Korg TRITON design: the Branch Library side (dumps split into items, sending dumps back, the complete dump
// bank by bank) and the unit's own files: PCG (korg-triton-pcg.js) and .SNG (korg-triton-seq.js). docs/devices/
// korg-triton-rack.md, korg-triton.md, korg-triton-studio.md, korg-triton-extreme.md.

import { banksFor, perModel, TRITON_RACK, BANK_F, pad, withValveDefaults, withoutValve } from './korg-triton-model.js';
import { midiFor } from './korg-triton-midi.js';
import { commandsFor } from './korg-triton-commands.js';
import * as SQ from './korg-triton-seq.js';
import { nameOf } from './korg-microx-objects.js';
import { pcgFor } from './korg-triton-pcg.js';
import { isKarmaKge, readKge, writeKge } from './korg-karma-files.js';
import { geNumber, userGes } from './korg-karma-params.js';
import { songSmf } from './korg-karma-smf.js';

/** The Branch Library side and the files of a model. */
export const libraryFor = perModel((MODEL) => {
  const { ALL_BANKS, PROGRAM_BANKS, COMBI_BANKS, programBankName, combiBankName, programLabel, combiLabel, kitLabel, arpLabel } = banksFor(MODEL);
  const { msg, fn, isMsg, isDump, isSongMark, isValveMark, marked, dumpData, dumpWhere, seqSizeOf, seqComplete, NAMES, KIND, unit, parseIdentity, ask, serial, wireOf, replyTimeout, enterMode, REQUESTS } = midiFor(MODEL);
  /** The KARMA's user GEs, records and numbers; a TRITON has none of them. */
  const K = MODEL.karma;
  const ARPS = MODEL.arpUsers > 0;
  const { readSeqNow, seqMessages, programObject } = commandsFor(MODEL);
  const S = { ...SQ, ...SQ.seqFor(MODEL) };
  const { readPcg, writePcg } = pcgFor(MODEL);
  const W = MODEL.words;
  
  const SIZE = MODEL.size;
  const WHO = MODEL.name;
  const split = (d, size) => { const out = []; for (let at = 0; at + size <= d.length; at += size) out.push(d.slice(at, at + size)); return out; };
  const list = (n, first = 0) => Array.from({ length: n }, (_, i) => first + i);
  const isProg = (o) => o === 'program' || o === 'mossprogram';
  const WORDS = { program: 'program', mossprogram: 'EXB-MOSS program', combination: 'combination', multi: W.one, drumkit: 'drum kit', arppattern: 'arpeggio pattern', userge: 'user GE' };
  const MEMORY = W.memory[0].toUpperCase() + W.memory.slice(1);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // ------------------------------------------------------------------ items
  function itemLabel(o, bank, n) {
    if (isProg(o)) return `Program ${programLabel(bank, n)}`;
    if (o === 'combination') return `Combination ${combiLabel(bank, n)}`;
    if (o === 'drumkit') return `Drum kit ${kitLabel(n)}`;
    if (o === 'arppattern') return `Arpeggio pattern ${arpLabel(n + 5)}`;
    if (o === 'userge') return `GE ${geNumber(K.GE.first + K.GE.bank * bank + n)}`;
    return o === 'multi' ? `${W.One} ${W.slot}${pad(n)}` : o;
  }
  /** The message that puts one stored item into the unit's memory (null: a multi goes with the multi memory). */
  function itemMessage(ctx, o, bank, n, d) {
    if (isProg(o)) return msg.programs(ctx, d, KIND.one, bank, n);
    if (o === 'combination') return msg.combis(ctx, d, KIND.one, bank, n);
    if (o === 'drumkit') return msg.kit(ctx, d, n);
    if (o === 'arppattern') return msg.arp(ctx, d, n);
    if (o === 'userge') return msg.ge(ctx, d, K.GE.bank * bank + n);
    if (o === 'global') return msg.global(ctx, d);
    return null;
  }
  /** The same as the unit takes it whole: on the TRITON Extreme a sound goes behind the mark for its Valve Force settings. */
  const itemMessages = (ctx, o, bank, n, d) => { const m = itemMessage(ctx, o, bank, n, d); return isProg(o) || o === 'combination' ? marked(ctx, m) : [m]; };
  /** Whether message i came behind the Extreme's Valve Force mark (a song dump: with the song mark between). */
  const hasValve = (msgs, i) => i > 0 && (isValveMark(msgs[i - 1]) || (i > 1 && isSongMark(msgs[i - 1]) && isValveMark(msgs[i - 2])));
  /** A sound of message i as this model has it after taking the dump: without the mark an Extreme puts its Valve Force
   *  defaults in; a model without a tube leaves the settings out. */
  function tidy(msgs, i, object, d) {
    const with_ = hasValve(msgs, i);
    return MODEL.valve === with_ ? d : MODEL.valve ? withValveDefaults(object, d) : withoutValve(object, d);
  }
  const tidySeq = (msgs, i, image) => (MODEL.valve === hasValve(msgs, i) ? image : S.mapSongs(image, (d) => tidy(msgs, i, 'multi', d)));
  /** What an all data dump (50) holds after the global settings, by its kind: 1 the STUDIO's own layout, 0 the TRITON's
   *  (its first 64 kits and 232 patterns, combination banks A-D). Its fifth byte says whether bank F is in it. */
  const layoutOf = (m) => (K ? { global: SIZE.global, kits: 64, patterns: 0, combis: COMBI_BANKS, programs: [...list(5), ...(m[5] & 1 ? [BANK_F] : [])] } : m[6] === 1
    ? { global: 870, kits: 144, patterns: 507, combis: list(12), programs: [...list(5), ...(m[5] & 1 ? [BANK_F] : []), ...list(7, 6)] }
    : { global: 850, kits: 64, patterns: 232, combis: list(4), programs: [...list(5), ...(m[5] & 1 ? [BANK_F] : [])] });
  const layoutSize = (l) => l.global + l.kits * SIZE.drumkit + l.patterns * SIZE.arppattern + l.combis.length * 128 * SIZE.combination + l.programs.reduce((a, b) => a + 128 * SIZE[programObject(b)], 0);
  /** The global settings at this model's length (a TRITON's dump leaves the STUDIO's last ones out). */
  function globalOf(d) {
    const out = d.slice(0, SIZE.global);
    if (out.length === SIZE.global || out.length < 850 || K) return out;
    const whole = new Uint8Array(SIZE.global);
    whole.set(out);
    whole.set(MODEL.globalMore, 850);
    return whole;
  }
  const kept = (it) => (it.object === 'drumkit' ? it.n < MODEL.kits : it.object === 'arppattern' ? it.n < MODEL.arpUsers : it.object === 'combination' ? COMBI_BANKS.includes(it.bank) : ALL_BANKS.includes(it.bank));
  /** The parts of an all data dump, in the OS's order: { global, items: [{object, bank, n, data}], seq (the memory of the
   *  multis; extra: a STUDIO's 6F behind it) }, without those the model has no place for. */
  function allParts(raw, extra = null) {
    const d = dumpData(raw);
    const l = layoutOf(raw);
    const items = [];
    let at = l.global;
    const take = (object, bank, count) => { for (let n = 0; n < count && at + SIZE[object] <= d.length; n++, at += SIZE[object]) items.push({ object, bank, n, data: d.slice(at, at + SIZE[object]) }); };
    take('drumkit', 0, l.kits);
    take('arppattern', 0, l.patterns);
    for (const b of l.combis) take('combination', b, 128);
    for (const b of l.programs) take(programObject(b), b, 128);
    return { global: d.length >= l.global ? globalOf(d.slice(0, l.global)) : null, items: items.filter(kept), seq: d.length >= at + S.HEAD ? S.joinSeq(d.slice(at), extra && dumpData(extra)) : null };
  }
  /** The banks of a "whole kind" dump of `length` bytes: programs with bank F (604 bytes each) when its size says so. */
  function wholeBanks(object, length, small) {
    if (small && object === 'combination') return list(4); // the TRITON's layout, sent to a STUDIO
    if (small) return length >= 128 * (5 * SIZE.program + SIZE.mossprogram) ? [...list(5), BANK_F] : list(5);
    if (object === 'combination') return COMBI_BANKS;
    return length >= 128 * (PROGRAM_BANKS.length * SIZE.program + SIZE.mossprogram) ? ALL_BANKS : PROGRAM_BANKS;
  }
  /** A stored-items dump as [{object, bank, n, data}]. */
  function dumpItems(raw) {
    const w = dumpWhere(raw);
    if (!w) return [];
    const d = w.object === 'userge' ? K.geDataOf(dumpData(raw), raw[5]) : dumpData(raw);
    if (!d) return []; // a user GE dump with a wrong checksum: the unit refuses it
    if (w.all === 2 && (w.object === 'program' || w.object === 'combination')) {
      let at = 0;
      return wholeBanks(w.object, d.length, w.small).flatMap((b) => { const object = w.object === 'program' ? programObject(b) : 'combination'; const size = SIZE[object]; const list = split(d.slice(at, at + 128 * size), size).map((data, n) => ({ object, bank: b, n, data })); at += 128 * size; return list; });
    }
    return split(d, SIZE[w.object]).map((data, i) => ({ object: w.object, bank: w.bank, n: w.n + i, data }));
  }
  /** ms: the messages it came in (null: made from the image). */
  function seqItems(items, ctx, image, ms, prefix) {
    const multis = S.multiNames(image);
    items.push({ key: `${prefix}seq`, label: `${MEMORY} (${plural(multis.length, W.one)})`, name: '', object: null, msgs: (ms || seqMessages(ctx, image)).map((x) => Uint8Array.from(x)) });
    for (const [n, name] of multis) {
      const rec = S.multiRecord(image, n);
      if (rec) items.push({ key: `${prefix}multi:${n}`, label: `${W.One} ${W.slot}${pad(n)} (opens in the editor; it goes back with the ${W.memory})`, name, object: 'multi', single: rec, data: rec, msgs: [] });
    }
  }
  /** Branch Library: a dump as items (each stored item alone, with the single dump that puts it back). */
  function libraryItems(msgs, ctx) {
    const items = [];
    const edits = [];
    const add = (list, prefix, i) => { for (const { object, bank, n, data: raw } of list) { const data = tidy(msgs, i, object, raw); items.push({ key: `${prefix}${object}:${bank}:${n}`, label: itemLabel(object, bank, n), name: nameOf(data), object, single: data, msgs: itemMessages(ctx, object, bank, n, data).map((x) => Uint8Array.from(x)) }); } };
    /** The 6F behind a 48 or 50 that came with a 6E before it (a TRITON STUDIO's). */
    const behind = (i) => (i > 0 && isSongMark(msgs[i - 1]) && msgs[i + 1] && fn(msgs[i + 1]) === 0x6f ? msgs[i + 1] : null);
    for (const [i, m] of msgs.entries()) {
      const f = fn(m);
      if ((f === 0x6e && msgs[i + 1] && behind(i + 1)) || (f === 0x6f && i > 1 && behind(i - 1))) continue; // with the 48 or 50
      const mark = MODEL.valve && hasValve(msgs, i) ? [msgs[i - (isSongMark(msgs[i - 1]) ? 2 : 1)]] : [];
      if (isValveMark(m) && msgs[i + 1] && (isDump(msgs[i + 1]) || isSongMark(msgs[i + 1]))) continue; // with the dump behind it
      if (dumpWhere(m)) add(dumpItems(m), '', i);
      else if (f === 0x48 && dumpData(m).length >= S.HEAD) seqItems(items, ctx, tidySeq(msgs, i, S.joinSeq(dumpData(m), behind(i) && dumpData(behind(i)))), behind(i) && MODEL.songExtra ? [...mark, msgs[i - 1], m, behind(i)] : [...mark, m], '');
      else if (f === 0x50) {
        const parts = allParts(m, behind(i));
        if (parts.global) items.push({ key: 'a:global', label: 'Global (from all data)', name: '', object: 'global', single: parts.global, msgs: [Uint8Array.from(msg.global(ctx, parts.global))] });
        add(parts.items, 'a:', i);
        if (parts.seq) seqItems(items, ctx, tidySeq(msgs, i, parts.seq), null, 'a:');
      } else if (f === 0x40 || f === 0x49) {
        const object = f === 0x49 ? 'combination' : m[5] ? 'mossprogram' : 'program';
        const d = tidy(msgs, i, object, dumpData(m).slice(0, SIZE[object]));
        edits.push({ key: `e${edits.length}`, label: `${object === 'combination' ? 'Combination' : 'Program'} (edit buffer)`, name: nameOf(d), object, single: d, msgs: [...mark, m] });
      } else if (f === 0x51) items.push({ key: `g${items.length}`, label: 'Global', name: '', object: 'global', single: globalOf(dumpData(m)), msgs: [m] });
      else items.push({ key: `x${items.length}`, label: isMsg(m) ? `${WHO} ${NAMES[f] || 'message'}` : parseIdentity(m) ? 'Identity reply' : 'Other message', name: '', object: null, msgs: [m] });
    }
    return [...items, ...edits]; // the edit buffers last: a selection sent back ends with them
  }

  // ------------------------------------------------------------------ sending back
  /** The data bytes a whole dump has. */
  function expected(m) {
    const f = fn(m);
    if (f === 0x40) return SIZE[m[5] ? 'mossprogram' : 'program'];
    if (f === 0x49) return SIZE.combination;
    if (f === 0x51) return K ? SIZE.global : m[5] === 1 ? 870 : 850;
    if (f === 0x48) return S.HEAD + seqSizeOf(m);
    if (f === 0x50) return layoutSize(layoutOf(m)) + S.HEAD + seqSizeOf(m);
    if (f === 0x6e) return 0;
    if (f === 0x6f) return seqSizeOf(m);
    if (K && f === K.FN.geDump) return (m[5] === 2 ? K.GE.templates : m[5] ? K.GE.size : K.GE.size * K.GE.bank) + 4;
    const w = dumpWhere(m);
    if (w.all === 0) return SIZE[w.object];
    if (w.all === 1) return 128 * SIZE[w.object];
    if (w.object === 'drumkit') return (m[5] === 0 || K ? 64 : 144) * SIZE.drumkit;
    if (w.object === 'arppattern') return ({ 0: 232, 0x20: 328 }[m[5]] ?? 507) * SIZE.arppattern;
    return (w.small ? (w.object === 'combination' ? 4 : 5) : (w.object === 'combination' ? COMBI_BANKS : PROGRAM_BANKS).length) * 128 * SIZE[w.object];
  }
  const complete = (m) => m[m.length - 1] === 0xf7 && dumpData(m).length >= expected(m);
  const channelled = (m, ctx) => { const x = Uint8Array.from(m); x[2] = 0x30 | ((ctx?.deviceId ?? 0) & 15); return x; };
  /** An all data dump as the dumps of its parts, for a model that takes no such dump (the Rack's parser refuses a 50: 24
   *  40h): the global settings, the kits and patterns, each bank, the memory of the multis. */
  function splitAll(m, ctx, extra = null) {
    const parts = allParts(m, extra);
    const banks = new Map();
    const alone = [];
    for (const it of parts.items) {
      if (it.object === 'drumkit' || it.object === 'arppattern') { alone.push(itemMessage(ctx, it.object, it.bank, it.n, it.data)); continue; }
      const k = `${it.object}:${it.bank}`;
      if (!banks.has(k)) banks.set(k, []);
      banks.get(k).push(it);
    }
    const whole = [...banks.values()].map((list) => {
      const d = new Uint8Array(list.length * SIZE[list[0].object]);
      list.forEach((it, i) => d.set(it.data, i * SIZE[it.object]));
      return (list[0].object === 'combination' ? msg.combis : msg.programs)(ctx, d, KIND.bank, list[0].bank);
    });
    return [msg.global(ctx, parts.global), ...alone, ...whole, ...(parts.seq ? [msg.mode(ctx, 4), ...seqMessages(ctx, parts.seq)] : [])];
  }
  /** Whether the last message seen was a song mark (6E), a Valve Force mark (the Extreme's 6E). */
  let follows = false;
  let valve = false;
  /** def.rewriteOnSend: SysEx on the global channel; an edit buffer dump and a parameter change in their mode; an all data
   *  dump in parts where the unit takes no whole one. */
  function rewriteOnSend(m, ctx) {
    if (!isMsg(m)) return null;
    const f = fn(m);
    const mine = channelled(m, ctx);
    // a STUDIO takes nothing between a 6E and the 48 or 50: the mode goes before the 6E. The Extreme takes nothing between its
    // Valve Force mark and the dump: the mode, then the mark again
    const after = MODEL.songExtra && follows;
    const again = MODEL.valve && valve ? [msg.valveFollows(ctx)] : [];
    follows = isSongMark(m);
    valve = isValveMark(m);
    if (valve) return mine[2] === m[2] ? null : [mine];
    if (after && (f === 0x48 || f === 0x50)) return mine[2] === m[2] ? null : [mine];
    if (follows && MODEL.songExtra) { unit.mode = null; return [msg.mode(ctx, 4), ...again, msg.songsFollow(ctx)]; }
    if (f === 0x50 && (!MODEL.takesAll || (m[6] === 1 && !MODEL.songExtra)) && complete(m)) { unit.mode = null; return splitAll(m, ctx); }
    if (f === 0x51 && m[5] === 1 && !MODEL.songExtra) return [msg.global(ctx, globalOf(dumpData(m)))];
    const mode = f === 0x40 ? 2 : f === 0x49 ? 0 : f === 0x48 || f === 0x6e ? 4 : f === 0x41 ? m[5] : null;
    if (mode != null || f === 0x4e) unit.mode = null;
    if (mode != null) return [msg.mode(ctx, mode), ...again, mine];
    return mine[2] === m[2] ? null : [mine];
  }
  const ANSWERS = [0x21, 0x22, 0x23, 0x24, 0x26, 0x42, ...(K ? [K.FN.names, K.FN.smf] : [])];
  /** def.skipOnSend: answers, requests and incomplete dumps stay out. */
  function skipOnSend(m) {
    if (!isMsg(m)) return parseIdentity(m) ? 'identity replies' : (m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x01) ? 'identity requests' : null;
    const f = fn(m);
    if (ANSWERS.includes(f)) return `answers of the ${WHO} (not data it takes)`;
    if (REQUESTS.includes(f)) return `requests (they ask the ${WHO} for data)`;
    if (!MODEL.valve && isValveMark(m)) return 'Valve Force marks of a TRITON Extreme';
    if (!MODEL.songExtra && (f === 0x6e || f === 0x6f)) return 'song extensions of a TRITON STUDIO';
    return isDump(m) && !complete(m) ? 'incomplete dumps' : null;
  }
  const wire = (m) => Math.round((m.length * 10 * 1000) / 31250);
  /** def.awaitOnSend: a write waits for 21 / 22, a dump, mode change or parameter change for 23 / 24 / 26. */
  function awaitOnSend(m) {
    if (!isMsg(m)) return null;
    const f = fn(m);
    const is = (...list) => (raw) => list.includes(fn(raw));
    if (f === 0x11 || f === 0x1a) return { answer: is(0x21, 0x22, 0x24, 0x26), ok: is(0x21), timeout: 8000 };
    if (isDump(m)) return { answer: is(0x23, 0x24, 0x26), ok: is(0x23), timeout: 8000 + wire(m) + (m.length > 20000 ? 20000 : 0) };
    if ([0x4e, 0x41, 0x53, 0x6d].includes(f)) return { answer: is(0x23, 0x24, 0x26), ok: is(0x23), timeout: 3000 };
    return null;
  }
  /** Send messages one at a time, each waiting for its answer; returns how many were refused or not answered. */
  async function sendInTurn(api, list, progress) {
    let refused = 0;
    const one = async (m, i) => {
      const wait = awaitOnSend(m);
      const bytes = Uint8Array.from(m);
      if (!wait) { await api.g.client.send(bytes); return; }
      try {
        const r = await api.g.client.request(bytes, { match: (_x, raw) => wait.answer(raw), timeout: wait.timeout });
        if (!wait.ok(r.raw ?? r)) refused++;
      } catch (err) { if (err?.cancelled) throw err; refused++; }
      progress?.(i + 1, list.length);
    };
    for (let i = 0; i < list.length;) {
      // 6E marks with their dump (and its 6F) into the client's queue at once: nothing of the page's may come between
      let n = 1;
      while (fn(list[i + n - 1]) === 0x6e) n++;
      if (list.slice(i, i + n).some(isSongMark)) n++;
      await Promise.all(list.slice(i, i + n).map((m, k) => one(m, i + k)));
      i += n;
    }
    return refused;
  }

  // ------------------------------------------------------------------ the complete dump and the requests
  const din = (bytes) => (bytes * 10 * 1000) / 31250;
  /** Labels: "A programs" ... so that a dump's Branch Library entry is named after its bank. */
  const progBank = (b) => `Bank ${programBankName(b)} programs`;
  const combiBank = (b) => `Bank ${combiBankName(b)} combinations`;
  const SEQ_LABEL = MODEL.cues ? 'Sequencer memory (every song and cue list)' : 'Multi memory (every multi)';
  const GE_BANKS = K ? list(K.GE.banks) : [];
  const geBankLabel = (b) => `Bank U-${'ABCDEFGHIJ'[b]} user GEs`;
  const REQUEST_LIST = [
    { label: 'Mode data', bytes: (ctx) => msg.modeRequest(ctx) },
    { label: 'Current program', bytes: (ctx) => msg.programRequest(ctx) },
    { label: 'Current combination', bytes: (ctx) => msg.combiRequest(ctx) },
    { label: 'Global', bytes: (ctx) => msg.globalRequest(ctx) },
    { label: SEQ_LABEL, bytes: (ctx) => msg.seqRequest(ctx) },
    ...ALL_BANKS.map((b) => ({ label: progBank(b), bytes: (ctx) => msg.programsRequest(ctx, KIND.bank, b) })),
    ...COMBI_BANKS.map((b) => ({ label: combiBank(b), bytes: (ctx) => msg.combisRequest(ctx, KIND.bank, b) })),
    { label: 'All drum kits', bytes: (ctx) => msg.kitsRequest(ctx) },
    ...(ARPS ? [{ label: 'All arpeggio patterns', bytes: (ctx) => msg.arpsRequest(ctx) }] : []),
    ...(K ? [...GE_BANKS.map((b) => ({ label: geBankLabel(b), bytes: (ctx) => msg.geBankRequest(ctx, b) })), { label: 'User GE templates', bytes: (ctx) => msg.geTemplatesRequest(ctx) }] : []),
    { label: `All data (${MODEL.exb ? 'internal banks' : 'everything'} and ${W.many} in one dump)`, bytes: (ctx) => msg.allDataRequest(ctx) },
  ];
  const step = (request, want, size, extra = {}) => {
    const t = din(wireOf(size));
    return { request, gap: 100, timeout: 8000 + Math.round(t * 1.3), expect: 1, seconds: Math.max(1, Math.round(t / 1000)), accept: (raw) => fn(raw) === want, end: (raw) => [0x24, 0x26].includes(fn(raw)), ...(MODEL.valve && [0x40, 0x49, 0x4c, 0x4d].includes(want) ? { accept: (raw) => fn(raw) === want || isValveMark(raw), expect: (got) => got.some((r) => fn(r) === want) } : {}), ...extra };
  };
  /** Whether the further banks are the EXB ones (the Extreme's H-N are its own). */
  const EXB_NAMED = MODEL.extGroup === 'EXB';
  const INNER = !MODEL.exb ? 'banks' : EXB_NAMED ? 'internal banks' : 'banks A-F and A-E';
  const FULL_DUMP = [
    step('Mode data', 0x42, 8),
    step('Global', 0x51, SIZE.global),
    step('All drum kits', 0x52, MODEL.kits * SIZE.drumkit),
    ...(ARPS ? [step('All arpeggio patterns', 0x69, MODEL.arpUsers * SIZE.arppattern)] : []),
    // bank F is there only with an EXB-MOSS board: without it the unit answers 24, which ends the step
    ...ALL_BANKS.map((b) => step(progBank(b), 0x4c, 128 * SIZE[programObject(b)], b === BANK_F ? { silentOk: true } : b > BANK_F && EXB_NAMED ? { group: 'EXB program banks', optional: true } : {})),
    ...COMBI_BANKS.map((b) => step(combiBank(b), 0x4d, 128 * SIZE.combination, b > 4 && EXB_NAMED && MODEL.exb ? { group: 'EXB combination banks', optional: true } : {})),
    ...(K ? [...GE_BANKS.map((b) => step(geBankLabel(b), K.FN.geDump, K.GE.size * K.GE.bank, { group: 'User GEs', optional: true })), step('User GE templates', K.FN.geDump, K.GE.templates, { group: 'User GEs', optional: true })] : []),
    // as long as the multis' (songs') data is; the timeout allows the whole memory
    step(SEQ_LABEL, 0x48, S.SEQ_MAX, { seconds: 30, ...(MODEL.songExtra ? { accept: (raw) => [0x6e, 0x48, 0x6f].includes(fn(raw)), expect: seqComplete } : {}) }),
    step('Current program', 0x40, SIZE.mossprogram),
    step('Current combination', 0x49, SIZE.combination),
  ];

  // ------------------------------------------------------------------ files
  /** Set by the definition: the sequencer (multi) memory the unit now holds (null: read it again). */
  const hooks = { seqSent: null };
  const LISTS = MODEL.cues ? 'songs and cue lists' : W.many;
  const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
  const baseName = (name) => String(name || '').replace(/\.[^.]*$/, '');
  const fileName = (e) => e?.name || `${WHO} file`;
  const SOUNDS = new Set(['program', 'mossprogram', 'combination', 'drumkit', 'arppattern']);
  const slotOf = (it) => itemLabel(it.object, it.bank, it.index);
  function contents(res) {
    const n = new Map();
    for (const it of res.items) n.set(it.object, (n.get(it.object) || 0) + 1);
    return [...n].map(([o, c]) => (o === 'global' ? 'global settings' : plural(c, WORDS[o]))).join(', ') || 'empty';
  }
  /** The messages that put a PCG's items into the memory: whole banks as bank dumps, the rest one by one; the global last. */
  function pcgMessages(ctx, items) {
    const out = [];
    const banks = new Map();
    for (const it of items) { const k = `${it.object}:${it.bank}`; if (!banks.has(k)) banks.set(k, []); banks.get(k).push(it); }
    for (const list of banks.values()) {
      const { object, bank } = list[0];
      if (object === 'global') continue;
      if ((isProg(object) || object === 'combination') && list.length === 128 && list.every((it, i) => it.index === i)) {
        const d = new Uint8Array(128 * SIZE[object]);
        list.forEach((it, i) => d.set(it.data, i * SIZE[object]));
        out.push(...marked(ctx, (object === 'combination' ? msg.combis : msg.programs)(ctx, d, KIND.bank, bank)));
      } else for (const it of list) out.push(...itemMessages(ctx, object, bank, it.index, it.data));
    }
    const g = items.find((it) => it.object === 'global');
    if (g) out.push(msg.global(ctx, g.data));
    return out;
  }
  async function sendPcg(api, e) {
    const res = readPcg(e.bytes);
    if (!res) { api.toast(`Not a ${WHO} PCG.`, 'warn'); return; }
    const moss = res.items.some((it) => it.object === 'mossprogram');
    const items = unit.moss === false ? res.items.filter((it) => it.object !== 'mossprogram') : res.items;
    if (!(await api.confirm(`Send ${fileName(e)}`, `Send ${contents({ items })} to the ${WHO}? Stored items in the same places are replaced (Memory Protect must be off).${moss && unit.moss === false ? ' Its bank F programs stay out: the unit has no EXB-MOSS board.' : ''}`, 'Send'))) return;
    const list = pcgMessages(api.ctx, items);
    api.g.setBusy?.(1, `Sending to the ${WHO}`);
    try {
      const refused = await sendInTurn(api, list, (n, t) => api.g.setBusy?.(1, `Sending to the ${WHO} ${n}/${t}`));
      api.toast(refused ? `${refused} of ${list.length} messages were refused or not answered.` : `Sent ${contents({ items })}.`, refused ? 'warn' : 'good', 6000);
    } finally { api.g.setBusy?.(0); }
  }
  const soundsOf = (bytes) => (readPcg(bytesOf(bytes))?.items || []).filter((x) => SOUNDS.has(x.object));
  const PCG_FILE = {
    kind: 'korg-pcg', label: `${WHO} PCG`, accept: '.pcg,.PCG', ext: '.pcg',
    identify: (bytes, name) => { const res = readPcg(bytesOf(bytes)); return res ? { name: baseName(name) || 'PCG', notes: `${res.from} PCG: ${contents(res)}${res.dropped.length ? ` (${plural(res.dropped.length, 'part')} the ${WHO} has no place for left out)` : ''}` } : null; },
    actions: [
      {
        label: 'Open...', title: `One of its programs, combinations${ARPS ? ', drum kits or patterns' : ' or drum kits'} into its page`,
        run: async (api, e) => {
          const list = soundsOf(e.bytes);
          if (!list.length) { api.toast('The file has no sounds to open.', 'warn'); return; }
          const f = await api.form(`Open from ${fileName(e)}`, [{ key: 'i', label: 'Item', type: 'select', value: '0', options: list.map((s, i) => ({ value: String(i), label: `${slotOf(s)} ${s.name}`.trim() })) }], 'Open');
          if (!f) return;
          const it = list[Number(f.i)];
          api.g.setObjectData(it.object, Uint8Array.from(it.data));
          api.toast(`${slotOf(it)} ${it.name} is in the editor. Nothing was sent: use the page's send or store buttons.`, 'info', 6000);
          api.g.nav?.(it.object);
        },
      },
      { label: `Send to the ${WHO}...`, title: `Everything in it into the ${WHO}'s memory`, needs: 'reply', run: sendPcg },
    ],
    patches: (bytes) => soundsOf(bytes).map((x) => ({ object: x.object, name: x.name, data: x.data, tags: [] })),
  };
  /** A .SNG in place of the unit's multis, in turn with the Multi page's writes (serial). */
  const sendSng = serial(async (api, res) => {
    api.g.setBusy?.(1, `Sending to the ${WHO}`);
    try {
      const refused = await sendInTurn(api, [...enterMode(api.ctx, 4), ...seqMessages(api.ctx, res.image)]);
      if (refused) unit.mode = null;
      hooks.seqSent?.(refused ? null : res.image);
      api.toast(refused ? `The ${WHO} refused the ${W.memory} or did not answer.` : `Sent ${plural(res.multis.length, W.one)}.`, refused ? 'warn' : 'good', 6000);
    } finally { api.g.setBusy?.(0); }
  });
  const SNG_FILE = {
    kind: 'korg-sng', label: `${WHO} SNG`, accept: '.sng,.SNG', ext: '.sng',
    identify: (bytes, name) => {
      const res = S.readSng(bytesOf(bytes));
      if (!res) return null;
      const list = res.multis.slice(0, 4).map(([n, s]) => `${pad(n)} ${s}`.trim()).join(', ');
      return { name: baseName(name) || 'SNG', notes: `${WHO} SNG: ${plural(res.multis.length, W.one)}${list ? ` (${list}${res.multis.length > 4 ? ', ...' : ''})` : ''}` };
    },
    actions: [
      {
        label: 'Open...', title: `One of its ${W.many} into the ${W.One} page (its setup; the pattern data stays in the file)`,
        run: async (api, e) => {
          const res = S.readSng(e.bytes);
          if (!res?.multis.length) { api.toast(res ? `The file has no ${W.many}.` : `Not a ${WHO} SNG.`, 'warn'); return; }
          const f = await api.form(`Open from ${fileName(e)}`, [{ key: 'n', label: W.One, type: 'select', value: String(res.multis[0][0]), options: res.multis.map(([n, name]) => ({ value: String(n), label: `${pad(n)} ${name}`.trim() })) }], 'Open');
          if (!f) return;
          api.g.setObjectData('multi', S.multiRecord(res.image, Number(f.n)));
          api.toast(`${W.One} ${W.slot}${pad(Number(f.n))} is in the editor (the pattern data stays in the file). Nothing was sent: Send puts it over the ${WHO}'s current ${W.one}.`, 'info', 6000);
          api.g.nav?.('multi');
        },
      },
      ...(K ? [{
        label: 'Save as MIDI file...', title: `One of its ${W.many} as a MIDI file`,
        run: async (api, e) => {
          const res = S.readSng(e.bytes);
          if (!res) { api.toast(`Not a ${WHO} SNG.`, 'warn'); return; }
          await saveSmf(api, res.image, res.multis);
        },
      }] : []),
      {
        label: `Send to the ${WHO}...`, title: `Its ${LISTS} in place of the ${WHO}'s (the whole ${W.memory})`, needs: 'reply',
        run: async (api, e) => {
          const res = S.readSng(e.bytes);
          if (!res) { api.toast(`Not a ${WHO} SNG.`, 'warn'); return; }
          if (!(await api.confirm(`Send ${fileName(e)}`, `This replaces the ${WHO}'s whole ${W.memory} with this file's ${plural(res.multis.length, W.one)}${MODEL.cues ? ' and its cue lists' : ''}: every ${W.one} on the ${WHO} now is lost, including any made or changed there since the file was saved. Memory Protect ${W.One} must be off.`, 'Replace'))) return;
          await sendSng(api, res);
        },
      },
    ],
    patches: (bytes) => { const res = S.readSng(bytesOf(bytes)); return res ? res.multis.map(([n, name]) => ({ object: 'multi', name, data: S.multiRecord(res.image, n), tags: [] })) : []; },
  };
  /** The KARMA's user GE file (.KGE): banks of 32 GEs and the templates. */
  const kgeText = (res) => [plural(res.banks.length, 'bank'), ...(res.templates ? ['the templates'] : [])].join(' and ');
  const KGE_FILE = {
    kind: 'korg-kge', label: `${WHO} KGE`, accept: '.kge,.KGE', ext: '.kge',
    identify: (bytes, name) => { const res = isKarmaKge(bytesOf(bytes)) ? readKge(bytesOf(bytes)) : null; return res ? { name: baseName(name) || 'KGE', notes: `${WHO} user GEs: ${kgeText(res)}` } : null; },
    actions: [
      {
        label: 'Open...', title: 'One of its GEs into the User GEs page',
        run: async (api, e) => {
          const ges = (readKge(bytesOf(e.bytes))?.banks || []).flatMap(({ bank, data }) => split(data, SIZE.userge).map((d, n) => ({ bank, n, d })));
          if (!ges.length) { api.toast('The file has no GEs to open.', 'warn'); return; }
          const f = await api.form(`Open from ${fileName(e)}`, [{ key: 'i', label: 'GE', type: 'select', value: '0', options: ges.map((g, i) => ({ value: String(i), label: `${itemLabel('userge', g.bank, g.n)} ${geText(g.d)}`.trim() })) }], 'Open');
          if (!f) return;
          api.g.setObjectData('userge', ges[Number(f.i)].d);
          api.toast(`${geText(ges[Number(f.i)].d)} is in the editor. Nothing was sent.`, 'info', 6000);
          api.g.nav?.('userge');
        },
      },
      {
        label: `Send to the ${WHO}...`, title: 'Its GEs over the same banks of user GEs', needs: 'reply',
        run: async (api, e) => {
          const res = readKge(bytesOf(e.bytes));
          if (!res) { api.toast(`Not a ${WHO} KGE, or it is damaged.`, 'warn'); return; }
          if (!(await api.confirm(`Send ${fileName(e)}`, `Send ${kgeText(res)}? This replaces the user GEs in ${res.banks.map(({ bank }) => `U-${'ABCDEFGHIJ'[bank]}`).join(', ') || 'no bank'}${res.templates ? ' and the user templates' : ''} on the ${WHO}.`, 'Send'))) return;
          api.g.setBusy?.(1, `Sending to the ${WHO}`);
          try {
            const refused = await sendInTurn(api, [...res.banks.map(({ bank, data }) => msg.geBank(api.ctx, data, bank)), ...(res.templates ? [msg.geTemplates(api.ctx, res.templates)] : [])], (n, t) => api.g.setBusy?.(1, `Sending to the ${WHO} ${n}/${t}`));
            userGes.clear();
            api.toast(refused ? `${plural(refused, 'message')} refused or not answered.` : `Sent ${kgeText(res)}.`, refused ? 'warn' : 'good', 6000);
          } finally { api.g.setBusy?.(0); }
        },
      },
    ],
  };
  const geText = (d) => { const end = d.subarray(0, 32).indexOf(0); return String.fromCharCode(...d.subarray(0, end < 0 ? 32 : end)).replace(/[^\x20-\x7e]/g, ' ').trim(); };
  /** User GEs page: "Save .KGE...": the banks chosen, read now. */
  const SAVE_KGE_ACTION = {
    label: 'Save .KGE...', title: `Read user GEs from the ${WHO} and save them as its .KGE file`, needs: 'reply',
    run: async (api) => {
      const f = await api.form('Save KGE', [{ key: 'what', label: 'What', type: 'select', value: 'all', options: [{ value: 'all', label: 'All banks and the templates' }, ...GE_BANKS.map((b) => ({ value: String(b), label: geBankLabel(b) }))] }], 'Read and save', 'A bank takes about 25 seconds.');
      if (!f) return;
      const res = await serial(async () => {
        const banks = [];
        try {
          for (const b of f.what === 'all' ? GE_BANKS : [Number(f.what)]) {
            api.g.setBusy?.(1, `Reading ${geBankLabel(b)}`);
            const data = K.geDataOf(dumpData(await ask(api, msg.geBankRequest(api.ctx, b), K.FN.geDump, K.GE.size * K.GE.bank)), 0);
            if (!data) throw new Error('A dump arrived damaged (its checksum is wrong).');
            banks.push({ bank: b, data });
          }
          let templates = null;
          if (f.what === 'all') {
            api.g.setBusy?.(1, 'Reading the templates');
            templates = K.geDataOf(dumpData(await ask(api, msg.geTemplatesRequest(api.ctx), K.FN.geDump, K.GE.templates)), 2);
            if (!templates) throw new Error('A dump arrived damaged (its checksum is wrong).');
          }
          return { banks, templates };
        } finally { api.g.setBusy?.(0); }
      })();
      download(writeKge(res), `${WHO}.KGE`);
    },
  };
  const FILES = [PCG_FILE, SNG_FILE, ...(K ? [KGE_FILE] : [])];
  /** def.readFile (Head Library import): the sounds of a PCG or .SNG. */
  function readFile(_file, bytes) {
    const pcg = soundsOf(bytes);
    if (pcg.length) return pcg.map((x) => ({ object: x.object, data: x.data, name: x.name, label: slotOf(x) }));
    const sng = S.readSng(bytesOf(bytes));
    return sng?.multis.length ? sng.multis.map(([n, name]) => ({ object: 'multi', data: S.multiRecord(sng.image, n), name, label: itemLabel('multi', 0, n) })) : null;
  }

  // ------------------------------------------------------------------ saving files
  function download(bytes, name) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  /** Multi page: "Save .SNG...": the multi memory read now, saved as the unit saves it. */
  const SAVE_SNG_ACTION = {
    label: 'Save .SNG...', title: `Read the ${WHO}'s ${LISTS} and save them as its .SNG file`, needs: 'reply',
    run: async (api) => {
      const image = await serial(async () => { api.g.setBusy?.(1, `Reading the ${WHO}'s ${W.many}`); try { return await readSeqNow(api); } finally { api.g.setBusy?.(0); } })();
      hooks.seqSent?.(image);
      download(S.writeSng(image), `${WHO}.SNG`);
    },
  };
  /** One of an image's songs as a MIDI file (the KARMA: korg-karma-smf.js). */
  async function saveSmf(api, image, multis) {
    if (!multis.length) { api.toast(`There are no ${W.many}.`, 'warn'); return; }
    const cur = S.currentSong(image);
    const f = await api.form(`Save a ${W.one} as a MIDI file`, [{ key: 'n', label: W.One, type: 'select', value: String((multis.find(([n]) => n === cur) || multis[0])[0]), options: multis.map(([n, name]) => ({ value: String(n), label: `${pad(n)} ${name}`.trim() })) }], 'Save',
      'The notes the KARMA function played into a track are in it as notes. Parts that play a pattern, and program changes, are left out.');
    if (!f) return;
    const [n, name] = multis.find(([k]) => k === Number(f.n));
    const res = songSmf(image, n, name);
    if (!res?.notes) { api.toast(`${W.One} ${pad(n)} has no recorded notes${res?.patterns ? ' (only patterns)' : ''}.`, 'warn'); return; }
    download(res.bytes, `${name.replace(/[\\/:*?"<>|]/g, '_') || `${WHO} ${W.one} ${pad(n)}`}.mid`);
    api.toast(`${W.One} ${pad(n)} saved: ${plural(res.notes, 'note')} in ${plural(res.tracks, 'track')}${res.patterns ? `. Left out: ${plural(res.patterns, 'pattern part')}` : ''}.`, 'good', 6000);
  }
  /** Song page: "Save as MIDI file...": the song memory read now, one of its songs as a MIDI file. */
  const SAVE_SMF_ACTION = {
    label: 'Save as MIDI file...', title: `Read the ${WHO}'s ${LISTS} and save one ${W.one}'s tracks as a MIDI file`, needs: 'reply',
    run: async (api) => {
      const image = await serial(async () => { api.g.setBusy?.(1, `Reading the ${WHO}'s ${W.many}`); try { return await readSeqNow(api); } finally { api.g.setBusy?.(0); } })();
      hooks.seqSent?.(image);
      await saveSmf(api, image, S.multiNames(image));
    },
  };
  const PCG_CHOICES = [
    { value: 'int', label: `${!MODEL.exb ? 'All banks' : EXB_NAMED ? 'Internal banks' : 'Banks A-F'}, drum kits${ARPS ? ', patterns' : ''}, global` }, ...(MODEL.exb ? [{ value: 'all', label: EXB_NAMED ? 'The same with the EXB banks' : 'Everything (with banks H-N)' }] : []),
    ...ALL_BANKS.map((b) => ({ value: `p${b}`, label: progBank(b) })), ...COMBI_BANKS.map((b) => ({ value: `c${b}`, label: combiBank(b) })),
  ];
  /** The items of a PCG choice, read from the unit bank by bank. */
  const readForPcg = serial(async (api, what) => {
    const progs = what === 'int' ? [0, 1, 2, 3, 4, BANK_F] : what === 'all' ? ALL_BANKS : what[0] === 'p' ? [Number(what.slice(1))] : [];
    const combis = what === 'int' ? COMBI_BANKS.slice(0, MODEL.combiBanks) : what === 'all' ? COMBI_BANKS : what[0] === 'c' ? [Number(what.slice(1))] : [];
    const whole = what === 'int' || what === 'all';
    const jobs = [
      ...progs.filter((b) => b !== BANK_F || unit.moss !== false).map((b) => [progBank(b), msg.programsRequest(api.ctx, KIND.bank, b), 0x4c, 128 * SIZE[programObject(b)]]),
      ...combis.map((b) => [combiBank(b), msg.combisRequest(api.ctx, KIND.bank, b), 0x4d, 128 * SIZE.combination]),
      ...(whole ? [['Drum kits', msg.kitsRequest(api.ctx), 0x52, MODEL.kits * SIZE.drumkit], ...(ARPS ? [['Arpeggio patterns', msg.arpsRequest(api.ctx), 0x69, MODEL.arpUsers * SIZE.arppattern]] : [])] : []),
    ];
    const items = [];
    try {
      for (const [i, [label, bytes, want, size]] of jobs.entries()) {
        api.g.setBusy?.(1, `Reading ${label} (${i + 1}/${jobs.length})`);
        items.push(...dumpItems(await ask(api, bytes, want, size)).map((x) => ({ object: x.object, bank: x.bank, index: x.n, data: x.data })));
      }
      if (whole) items.push({ object: 'global', bank: 0, index: 0, data: dumpData(await ask(api, msg.globalRequest(api.ctx), 0x51, SIZE.global)).slice(0, SIZE.global) });
    } finally { api.g.setBusy?.(0); }
    if (what !== 'int' || !MODEL.exb) return items;
    return items.filter((it) => (it.object === 'drumkit' ? it.index < 16 : it.object === 'arppattern' ? it.index < 200 : true));
  });
  /** Global page: "Save PCG...": read from the unit, saved as its own PCG. */
  const SAVE_PCG_ACTION = {
    label: 'Save PCG...', title: `Read the ${WHO} and save its programs, combinations, drum kits${ARPS ? ', arpeggio patterns' : ''} and global settings as its PCG file`, needs: 'reply',
    run: async (api) => {
      const f = await api.form('Save PCG', [{ key: 'what', label: 'What', type: 'select', options: PCG_CHOICES, value: 'int' }], 'Read and save', `A bank takes about 25 seconds; ${MODEL.exb ? `the ${INNER} with kits and patterns about ${MODEL.times.internal} minutes, everything about ${MODEL.times.exb}` : `everything about ${MODEL.times.internal} minutes`}.`);
      if (f) download(writePcg(await readForPcg(api, f.what)), `${WHO}.PCG`);
    },
  };
  const _test = { PCG_FILE, SNG_FILE, KGE_FILE, expected, replyTimeout, sendSng };
  return {
    itemLabel, itemMessage, tidy, tidySeq, allParts, dumpItems, libraryItems, complete, splitAll, rewriteOnSend, skipOnSend, awaitOnSend,
    sendInTurn, REQUEST_LIST, FULL_DUMP, hooks, pcgMessages, FILES, readFile, SAVE_SNG_ACTION, SAVE_SMF_ACTION, readForPcg, SAVE_PCG_ACTION, SAVE_KGE_ACTION,
    _test,
  };
});
export const {
  itemLabel, itemMessage, allParts, dumpItems, libraryItems, complete, splitAll, rewriteOnSend, skipOnSend, awaitOnSend,
  sendInTurn, REQUEST_LIST, FULL_DUMP, hooks, pcgMessages, FILES, readFile, SAVE_SNG_ACTION, readForPcg, SAVE_PCG_ACTION,
  _test,
} = libraryFor(TRITON_RACK);
