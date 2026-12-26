// Korg microX: the Branch Library side (dumps split into items, sending dumps back, the complete dump) and the files
// of Korg's microX Editor (.Xall ... .X1extc, Total Recall chunks) and TRITON / KARMA PCG files (import and export, as
// Korg's editor does: korg-microx-files.js, korg-microx-pcg.js). See docs/devices/korg-microx.md. The TRITON Le
// (model.song): its all data ends with the sequencer memory (korg-tritonle-seq.js), its songs come in one sequence
// data dump (48), and its files are its own PCG (korg-tritonle-pcg.js).

import { SIZE, sizeOf as modelSize, programLabel, arpLabel } from './korg-microx-params.js';
import {
  msgFor, fn, isMxOf, isDump, dumpData, dumpWhere, NAMES, unit, selectMessages, parseIdentity, ask, seqSizeOf, serial,
} from './korg-microx-midi.js';
import { MICROX, MODELS, countsOf, kitLabel, kitCount } from './korg-microx-model.js';
import * as S from './korg-tritonle-seq.js';
import { readLePcg, writeLePcg } from './korg-tritonle-pcg.js';
import { nameOf } from './korg-microx-objects.js';
import { identifyKorgFile, readKorgFile, writeKorgFile, FILE_TYPES } from './korg-microx-files.js';
import { identifyPcg, readPcg, writePcg, PCG_KINDS } from './korg-microx-pcg.js';

const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
const PB = ['A', 'B', 'C', 'D', 'E'];
/** The files' 'extcontrol' is the definition's 'setup' (an external control set: settings, not a sound). */
export const keyOf = (o) => (o === 'extcontrol' ? 'setup' : o);
export const fileKeyOf = (o) => (o === 'setup' ? 'extcontrol' : o);
const sizeOf = (o) => SIZE[fileKeyOf(o)];
// All data (50): global, 40 drum kits, 251 arpeggio patterns, 384 combinations, 640 programs (the X50: 512), 128
// multis, 64 external control sets (the microX only) (checked against the microX's own 50 and the single-kind dumps;
// the X50's from the OS image, and its message length 0xE9D42 as Korg's editor expects it).
// The TRITON Le's: global, 24 drum kits, 216 arpeggio patterns, 384 combinations, 512 programs, then the sequencer memory
// (CSeqdataMgr, cue lists, the event memory of the header's size).
const orderOf = (model) => [['global', 1], ['drumkit', kitCount(model)], ['arppattern', model.arpUsers], ['combination', 384], ['program', model.programs], ...(model.song ? [] : [['multi', 128]]), ...(model.ext ? [['setup', 64]] : [])];
const sizeOfAll = (model) => orderOf(model).reduce((n, [o, c]) => n + modelSize(model)[fileKeyOf(o)] * c, 0);
/** The model whose all data image is this long (the 7-bit packing may leave up to 7 bytes over), or null. */
const modelOfAll = (d) => MODELS.find((x) => d.length >= sizeOfAll(x) && d.length < sizeOfAll(x) + 8) || null;

/** Everything here for a model (MICROX or X50, korg-microx-model.js); the module's own exports are the microX's. */
export function libraryFor(model = MICROX) {
const msg = msgFor(model);
const COUNT = countsOf(model);
const who = model.name;
const LE = !!model.song;
const SZM = modelSize(model);
// eslint-disable-next-line no-shadow
const sizeOf = (o) => SZM[fileKeyOf(o)];
const isMx = isMxOf(model); // this model's family (7A: the microX and X50; 63: the TRITON Le)
const pad = (n, w = 3) => String(n).padStart(w, '0');
// ------------------------------------------------------------------ items
const ALL_ORDER = orderOf(model);
const ALL_SIZE = sizeOfAll(model);
/** The parts of an all data image: {global, drumkit: [...], ...}, in the layout of the model it is as long as (the
 *  other model's image read as that model's, so nothing lands in the wrong place). */
function allParts(d) {
  const out = {};
  let at = 0;
  const layout = LE ? model : (modelOfAll(d) || model);
  for (const [o, c] of orderOf(layout)) {
    const size = modelSize(layout)[fileKeyOf(o)];
    const list = [];
    for (let i = 0; i < c && at + size <= d.length; i++, at += size) list.push(d.slice(at, at + size));
    out[o] = o === 'global' ? list[0] || null : list;
  }
  if (LE) out.seq = at + S.HEAD <= d.length ? d.slice(at) : null;
  return out;
}
function allImage(parts) {
  if (LE) {
    const seq = parts.seq || S.buildSeq([], { start: model.eventStart });
    const out = new Uint8Array(ALL_SIZE + seq.length);
    out.set(fixedImage(parts));
    out.set(seq, ALL_SIZE);
    return out;
  }
  return fixedImage(parts);
}
function fixedImage(parts) {
  const out = new Uint8Array(ALL_SIZE);
  let at = 0;
  for (const [o, c] of ALL_ORDER) {
    const size = sizeOf(o);
    const list = o === 'global' ? [parts.global] : parts[o] || [];
    for (let i = 0; i < c; i++, at += size) if (list[i]) out.set(list[i].subarray(0, size), at);
  }
  return out;
}

const itemLabel = (o, pos) => {
  if (o === 'program') return `Program ${programLabel(pos, false, model)}`;
  if (o === 'combination') return `Combination ${PB[pos >> 7]}${String(pos & 127).padStart(3, '0')}`;
  if (o === 'multi') return LE ? `Song S${pad(pos)}` : `Multi ${String(pos).padStart(3, '0')}`;
  if (o === 'seq') return 'Sequencer memory (songs, cue lists)';
  if (o === 'drumkit') return `Drum kit ${kitLabel(model, pos)}`;
  if (o === 'arppattern') return `Arpeggio pattern ${arpLabel(pos + 5, model)}`;
  if (o === 'setup') return `External control set ${String(pos).padStart(2, '0')}`;
  return o;
};
/** The message that puts one stored item into the unit's memory (a single-item dump). */
function itemMessage(ctx, o, pos, d) {
  if (o === 'program') return msg.programs(ctx, d, 2, pos >> 7, pos & 127);
  if (o === 'combination') return msg.combis(ctx, d, 2, pos >> 7, pos & 127);
  if (o === 'multi') return LE ? null : msg.multis(ctx, d, 1, pos); // a TRITON Le song goes with its sequencer memory
  if (o === 'seq') return msg.seq(ctx, d, S.seqSize(d));
  if (o === 'drumkit') return msg.kits(ctx, d, 1, pos);
  if (o === 'arppattern') return msg.arps(ctx, d, 1, pos);
  if (o === 'setup') return msg.exts(ctx, d, 1, pos);
  if (o === 'global') return msg.global(ctx, d);
  return null;
}
/** A whole kind as one dump (t = 0), as Korg's Transmit commands send it. */
function kindMessage(ctx, o, list) {
  const d = new Uint8Array(list.length * sizeOf(o));
  list.forEach((x, i) => d.set(x.subarray(0, sizeOf(o)), i * sizeOf(o)));
  if (o === 'program') return msg.programs(ctx, d, 0, 0, 0);
  if (o === 'combination') return msg.combis(ctx, d, 0, 0, 0);
  if (o === 'multi') return LE ? null : msg.multis(ctx, d, 0, 0);
  if (o === 'drumkit') return msg.kits(ctx, d, 0, 0);
  if (o === 'arppattern') return msg.arps(ctx, d, 0, 0);
  if (o === 'setup') return msg.exts(ctx, d, 0, 0);
  return null;
}

const STORED = LE ? { 0x4c: 'program', 0x4d: 'combination', 0x52: 'drumkit', 0x69: 'arppattern' } : { 0x4c: 'program', 0x4d: 'combination', 0x48: 'multi', 0x52: 'drumkit', 0x69: 'arppattern', 0x6e: 'setup' };
/** The TRITON Le's sequencer memory as items: the whole memory (what goes back to the unit), and each song to open. */
function seqItems(items, ctx, image, m, prefix) {
  const songs = S.songNames(image);
  items.push({ key: `${prefix}seq`, label: `Sequencer memory (${songs.length} song${songs.length === 1 ? '' : 's'}, cue lists)`, name: '', object: null, msgs: [m ? Uint8Array.from(m) : Uint8Array.from(msg.seq(ctx, image, S.seqSize(image)))] });
  for (const [n, name] of songs) {
    const rec = S.songRecord(image, n);
    if (rec) items.push({ key: `${prefix}multi:${n}`, label: `Song S${pad(n)} (opens in the editor; it goes back with the sequencer memory)`, name, object: 'multi', single: rec, data: rec, msgs: [] });
  }
}
const BANKED = { program: true, combination: true };
function slotItems(items, ctx, o, list, from, prefix) {
  list.forEach((one, i) => {
    const pos = from + i;
    items.push({
      key: `${prefix}${o}:${pos}`, label: itemLabel(o, pos), name: nameOf(one), object: o, single: one,
      msgs: [Uint8Array.from(itemMessage(ctx, o, pos, one))],
    });
  });
}
const split = (d, size) => { const out = []; for (let at = 0; at + size <= d.length; at += size) out.push(d.slice(at, at + size)); return out; };

/** Branch Library: a dump as items (each stored item alone, with the single dump that puts it back). */
function libraryItems(msgs, ctx) {
  const items = [];
  const edits = [];
  for (const m of msgs) {
    const f = isMx(m) ? fn(m) : -1; // another family's dump (a microX's in the TRITON Le's library, or back) is not this model's
    const o = STORED[f];
    if (o && m.length > 9) {
      const w = dumpWhere(m);
      const list = split(dumpData(m), sizeOf(o));
      const from = w.t === 0 ? 0 : BANKED[o] ? w.bank * 128 + (w.t === 2 ? w.n : 0) : w.n;
      slotItems(items, ctx, o, list, from, '');
    } else if (LE && f === 0x48 && m.length > 10) {
      const image = dumpData(m);
      if (image.length >= S.HEAD) seqItems(items, ctx, image, m, '');
      else items.push({ key: `x${items.length}`, label: `${who} sequence data dump (short)`, name: '', object: null, msgs: [m] });
    } else if (f === 0x50 && m.length > 10) {
      const other = LE ? null : modelOfAll(dumpData(m));
      if (other && other !== model) {
        // the other model's all data: its programs, samples and sets are not this model's (Korg's editors convert a
        // file of the other model; a dump goes to its own model's Branch Library)
        items.push({ key: `x${items.length}`, label: `${other.name} all data (not the ${who}'s)`, name: '', object: null, msgs: [m] });
        continue;
      }
      const parts = allParts(dumpData(m));
      if (parts.global) items.push({ key: 'a:global', label: 'Global (from all data)', name: '', object: 'global', single: parts.global, msgs: [Uint8Array.from(msg.global(ctx, parts.global))] });
      for (const [k] of ALL_ORDER.slice(1)) slotItems(items, ctx, k, parts[k], 0, 'a:');
      if (LE && parts.seq) seqItems(items, ctx, parts.seq, null, 'a:');
    } else if (f === 0x40 || f === 0x49 || (f === 0x4a && !LE)) {
      const o2 = { 0x40: 'program', 0x49: 'combination', 0x4a: 'multi' }[f];
      const d = dumpData(m).slice(0, sizeOf(o2));
      edits.push({ key: `e${edits.length}`, label: `${o2 === 'program' ? 'Program' : o2 === 'combination' ? 'Combination' : 'Multi'} (edit buffer)`, name: nameOf(d), object: o2, single: d, msgs: [m] });
    } else if (f === 0x51) {
      const d = dumpData(m).slice(0, sizeOf('global'));
      items.push({ key: `g${items.length}`, label: 'Global', name: '', object: 'global', single: d, msgs: [m] });
    } else {
      items.push({ key: `x${items.length}`, label: isMx(m) ? `${who} ${NAMES[f] || 'message'}` : parseIdentity(m) ? 'Identity reply' : 'Other message', name: '', object: null, msgs: [m] });
    }
  }
  // the edit buffers last: a selection sent back ends with them, as Korg's Transmit All does
  return [...items, ...edits];
}

// ------------------------------------------------------------------ sending back
const EXPECT = (m) => {
  const f = fn(m);
  if (f === 0x40) return sizeOf('program');
  if (f === 0x49) return sizeOf('combination');
  if (f === 0x4a) return sizeOf('multi');
  if (f === 0x51) return sizeOf('global');
  if (LE && f === 0x48) return S.HEAD + (seqSizeOf(m) ?? 0);
  if (f === 0x50) return LE ? ALL_SIZE + S.HEAD + (seqSizeOf(m) ?? 0) : ALL_SIZE;
  const o = STORED[f];
  if (!o) return null;
  const w = dumpWhere(m);
  const count = { program: [COUNT.program, 128, 1], combination: [384, 128, 1] }[o]?.[w.t] ?? (w.t === 0 ? { multi: 128, drumkit: COUNT.drumkit, arppattern: COUNT.arppattern, setup: COUNT.extcontrol }[o] : 1);
  return count * sizeOf(o);
};
const complete = (m) => m[m.length - 1] === 0xf7 && dumpData(m).length >= EXPECT(m);
const channelled = (m, ctx) => { const x = Uint8Array.from(m); x[2] = 0x30 | ch(ctx); return x; };
// the mode data (42) of a complete dump, kept while its messages are rewritten (one synchronous pass): the edit buffers
// go back with the selection they had, and the unit ends in the mode it was in (Korg's Transmit All)
const sendBack = { mode: null, armed: false };
const arm = () => { if (!sendBack.armed) { sendBack.armed = true; queueMicrotask(() => Object.assign(sendBack, { mode: null, armed: false })); } };

/** def.rewriteOnSend: SysEx on the global channel; each edit buffer dump in its mode (with the selection of the
 *  dump's mode data); a parameter change in its mode. */
function rewriteOnSend(m, ctx) {
  if (!isMx(m)) return null;
  arm();
  const f = fn(m);
  const mine = (m[2] & 15) === ch(ctx) ? m : channelled(m, ctx);
  const s = sendBack.mode;
  if (f === 0x42 && m.length >= 22) { sendBack.mode = { mode: m[5], program: [m[11], m[12]], combination: [m[15], m[16]], multi: m[20] }; return null; }
  if (f === 0x40 || f === 0x49 || f === 0x4a) {
    unit.mode = null;
    const o = { 0x40: 'program', 0x49: 'combination', 0x4a: 'multi' }[f];
    const mm = { program: 2, combination: 0, multi: 4 }[o];
    const sel = s ? (o === 'multi' ? selectMessages(ctx, 'multi', 0, s.multi) : selectMessages(ctx, o, ...s[o])) : [];
    const end = f === 0x4a && s && s.mode !== 4 ? [msg.mode(ctx, s.mode)] : [];
    return [msg.mode(ctx, mm), ...sel, mine, ...end];
  }
  if (f === 0x41) { unit.mode = null; return [msg.mode(ctx, m[5]), mine]; }
  if (f === 0x4e) unit.mode = null;
  return mine === m ? null : [mine];
}
const ANSWERS = [0x21, 0x22, 0x23, 0x24, 0x42];
const REQUESTS = [0x12, 0x10, 0x19, 0x16, 0x0e, 0x0f, 0x1c, 0x1d, 0x18, 0x0d, 0x34, 0x1e];
/** def.skipOnSend: answers, requests and incomplete dumps stay out. */
function skipOnSend(m) {
  if (!isMx(m)) return parseIdentity(m) ? 'identity replies' : (m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x01) ? 'identity requests' : null;
  const f = fn(m);
  if (ANSWERS.includes(f)) return `answers of the ${who} (not data it takes)`;
  if (REQUESTS.includes(f)) return `requests (they ask the ${who} for data)`;
  if (!model.ext && (f === 0x6e || f === 0x6f)) return `external control sets (a microX's; the ${who} has none)`;
  if (LE && [0x16, 0x17, 0x1e, 0x4a].includes(f)) return `multi messages (a microX's; the ${who} has songs)`;
  if (isDump(m) && !complete(m)) return 'incomplete dumps';
  return null;
}
const wire = (m) => Math.round((m.length * 10 * 1000) / 31250);
/** def.awaitOnSend: a write waits for 21 / 22, a dump, mode change or parameter change for 23 / 24. */
function awaitOnSend(m) {
  if (!isMx(m)) return null;
  const f = fn(m);
  const is = (...list) => (raw) => list.includes(fn(raw));
  if (f === 0x11 || f === 0x1a || f === 0x17) return { answer: is(0x21, 0x22, 0x24), ok: is(0x21), timeout: 8000 };
  if (isDump(m)) return { answer: is(0x23, 0x24), ok: is(0x23), timeout: 8000 + wire(m) + (m.length > 20000 ? 20000 : 0) };
  if ([0x4e, 0x41, 0x53, 0x6d, 0x6f].includes(f)) return { answer: is(0x23, 0x24), ok: is(0x23), timeout: 3000 };
  return null;
}

/** Send messages one at a time, each waiting for its answer (awaitOnSend); progress(n, total). */
async function sendInTurn(api, list, progress) {
  const c = api.g.client;
  let refused = 0;
  for (const [i, m] of list.entries()) {
    const wait = awaitOnSend(m);
    const bytes = Uint8Array.from(m);
    if (!wait) { await c.send(bytes); continue; }
    try {
      const r = await c.request(bytes, { match: (_x, raw) => wait.answer(raw), timeout: wait.timeout });
      if (!wait.ok(r.raw ?? r)) refused++;
    } catch (err) { if (err?.cancelled) throw err; refused++; }
    progress?.(i + 1, list.length);
  }
  return refused;
}

// ------------------------------------------------------------------ the complete dump and the requests
const din = (bytes) => Math.round((bytes * 10 * 1000) / 31250);
// gap: the microX drops a request that comes the moment it has sent a long dump (checked over USB: a request right
// after all drum kits got no answer; 50 ms later it did)
const step = (request, want, bytes) => ({ request, gap: 100, timeout: 8000 + Math.round(din(bytes) * 1.3), expect: 1, seconds: Math.max(1, Math.round(din(bytes) / 1000)), accept: (raw) => fn(raw) === want });
const wireOf = (size) => Math.ceil((size * 8) / 7) + 16;
const FULL_DUMP_LE = [
  { request: 'Mode data (mode and selections)', expect: 1, accept: (raw) => fn(raw) === 0x42 },
  step('Global', 0x51, wireOf(850)),
  step('All drum kits', 0x52, wireOf(24 * 4112)),
  step('All arpeggio patterns', 0x69, wireOf(216 * 320)),
  step('All combinations', 0x4d, wireOf(384 * 352)),
  step('All programs', 0x4c, wireOf(512 * 444)),
  // the sequencer memory's size is the songs': the timeout allows the whole event memory (7 1/2 minutes over MIDI)
  { ...step('Sequencer memory (songs, cue lists)', 0x48, S.SEQ_WIRE_MAX), seconds: 30 },
  step('Current program', 0x40, 520),
  step('Current combination', 0x49, 420),
];
const FULL_DUMP = LE ? FULL_DUMP_LE : [
  { request: 'Mode data (mode and selections)', expect: 1, accept: (raw) => fn(raw) === 0x42 },
  step('Global', 0x51, 980),
  step('All drum kits', 0x52, 187990),
  step('All arpeggio patterns', 0x69, 91810),
  ...(model.ext ? [step('All external control sets', 0x6e, 2940)] : []),
  step('All combinations', 0x4d, 248700),
  step('All programs', 0x4c, model.programs === 640 ? 324770 : 259813), // the X50's: Korg's editor (0x3F6E5)
  step('All multis', 0x48, 178480),
  step('Current program', 0x40, 520),
  step('Current combination', 0x49, 640),
  step('Current multi', 0x4a, 1410),
];
const REQUEST_LIST = [
  { label: 'Mode data (mode and selections)', bytes: (ctx) => msg.modeRequest(ctx) },
  { label: 'Current program', bytes: (ctx) => msg.programRequest(ctx) },
  { label: 'Current combination', bytes: (ctx) => msg.combiRequest(ctx) },
  ...(LE ? [{ label: 'Sequencer memory (songs, cue lists)', bytes: (ctx) => msg.seqRequest(ctx) }] : [{ label: 'Current multi', bytes: (ctx) => msg.multiRequest(ctx) }]),
  { label: 'Global', bytes: (ctx) => msg.globalRequest(ctx) },
  { label: 'All data (everything in one dump)', bytes: (ctx) => msg.allDataRequest(ctx) },
  { label: 'All programs', bytes: (ctx) => msg.programsRequest(ctx, 0, 0, 0) },
  ...PB.slice(0, model.programBanks).map((b, i) => ({ label: `Program bank ${b}`, bytes: (ctx) => msg.programsRequest(ctx, 1, i, 0) })),
  { label: 'All combinations', bytes: (ctx) => msg.combisRequest(ctx, 0, 0, 0) },
  ...PB.slice(0, 3).map((b, i) => ({ label: `Combination bank ${b}`, bytes: (ctx) => msg.combisRequest(ctx, 1, i, 0) })),
  ...(LE ? [] : [{ label: 'All multis', bytes: (ctx) => msg.multisRequest(ctx, 0, 0) }]),
  { label: 'All drum kits', bytes: (ctx) => msg.kitsRequest(ctx, 0, 0) },
  { label: 'All arpeggio patterns', bytes: (ctx) => msg.arpsRequest(ctx, 0, 0) },
  ...(model.ext ? [{ label: 'All external control sets', bytes: (ctx) => msg.extRequest(ctx, 0, 0) }] : []),
];

// ------------------------------------------------------------------ Korg's files
const EDITOR_EXTS = Object.values(FILE_TYPES).map((t) => t.ext).filter(Boolean);
const ACCEPT = [...EDITOR_EXTS, '.fxp', '.fxb'].join(',');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const WORDS = { program: 'program', combination: 'combination', multi: 'multi', drumkit: 'drum kit', arppattern: 'arpeggio pattern', extcontrol: 'external control set', setup: 'external control set' };
function contents(res) {
  const n = new Map();
  for (const it of res.items) n.set(it.object, (n.get(it.object) || 0) + 1);
  const parts = [...n].map(([o, c]) => plural(c, WORDS[o]));
  if (res.global) parts.push('global settings');
  return parts.join(', ');
}
function readEditorFile(bytes, name) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return identifyKorgFile(b, name) ? readKorgFile(b, name, { model: model.key }) : null; } catch { return null; }
}
const SOUNDS = new Set(['program', 'combination', 'multi', 'drumkit', 'arppattern']);
/** A Korg file's sounds as editor objects (current items count as their kind). */
function fileSounds(res) {
  const out = res.items.filter((it) => SOUNDS.has(it.object)).map((it) => ({ object: it.object, data: it.data, name: it.name, bank: it.bank, index: it.index }));
  for (const [o, d] of Object.entries(res.current || {})) if (res.type === 'Xall' || res.type === 'trx') out.push({ object: o, data: d, name: nameOf(d), current: true });
  return out;
}
const slotOf = (it) => (it.index == null ? '' : it.object === 'program' || it.object === 'combination' ? (it.bank == null ? String(it.index).padStart(3, '0') : itemLabel(it.object, (it.bank << 7) | it.index).replace(/^\S+ /, '')) : String(it.index).padStart(3, '0'));

/** The messages Korg's editor sends for a file: a whole .Xall (or a trx with everything) as Transmit All does (all data,
 *  then each edit buffer with its selection, then the mode); other files item by item into the microX's memory, whole
 *  kinds as one dump; the single-item files (.X1prog / .X1combi / .X1multi) into the edit buffer. at: {bank, index}
 *  for files that store no position. */
function fileMessages(ctx, res, at = {}) {
  const out = [];
  if (res.type === 'Xall') {
    const parts = { global: res.global };
    for (const [o] of ALL_ORDER.slice(1)) parts[o] = [];
    for (const it of res.items) {
      const o = keyOf(it.object);
      const pos = BANKED[o] ? (it.bank << 7) | it.index : it.index;
      if (parts[o]) parts[o][pos] = it.data; // an X50 takes no bank E and no external control sets
    }
    out.push(msg.allData(ctx, allImage(parts)));
  } else {
    const by = new Map();
    for (const it of res.items) { const o = keyOf(it.object); if (!by.has(o)) by.set(o, []); by.get(o).push(it); }
    for (const [o, all] of by) {
      const list = all.filter((it) => (o === 'setup' ? model.ext : o !== 'program' || (it.bank ?? at.bank ?? 0) < model.programBanks));
      if (!list.length) continue;
      const single = FILE_TYPES[res.type]?.single;
      if (single && ['program', 'combination', 'multi'].includes(o)) continue; // the edit buffer, below
      const whole = list.length === { program: COUNT.program, combination: 384, multi: COUNT.multi, drumkit: COUNT.drumkit, arppattern: COUNT.arppattern, setup: COUNT.extcontrol }[o] && list.every((it, i) => (BANKED[o] ? (it.bank << 7) | it.index : it.index) === i);
      if (whole) { out.push(kindMessage(ctx, o, list.map((it) => it.data))); continue; }
      for (const it of list) {
        const bank = it.bank ?? at.bank ?? 0;
        const index = it.index ?? at.index ?? 0;
        out.push(itemMessage(ctx, o, BANKED[o] ? (bank << 7) | index : index, it.data));
      }
    }
    if (res.global) out.push(msg.global(ctx, res.global));
  }
  // the edit buffers (with their selections) and the mode
  const cur = res.current || {};
  const st = res.state || {};
  const MODE = { program: 2, combination: 0, multi: 4 };
  for (const o of ['program', 'combination', 'multi']) {
    if (!cur[o]) continue;
    const sel = st[o] ? (o === 'multi' ? selectMessages(ctx, 'multi', 0, st[o][1]) : selectMessages(ctx, o, st[o][0], st[o][1])) : [];
    out.push(msg.mode(ctx, MODE[o]), ...sel, o === 'program' ? msg.program(ctx, cur[o]) : o === 'combination' ? msg.combi(ctx, cur[o]) : msg.multi(ctx, cur[o]));
  }
  if (res.mode != null && Object.keys(cur).length > 1) out.push(msg.mode(ctx, res.mode));
  unit.mode = null;
  return out;
}

async function chooseItem(api, sounds, title) {
  if (sounds.length === 1) return sounds[0];
  const f = await api.form(title, [{
    key: 'i', label: 'Item', type: 'select', value: '0',
    options: sounds.map((s, i) => ({ value: String(i), label: `${s.current ? 'Edit buffer: ' : ''}${WORDS[s.object]} ${slotOf(s)} ${s.name}`.replace(/\s+/g, ' ').trim() })),
  }], 'Open');
  return f ? sounds[Number(f.i)] : null;
}
function openInto(api, it) {
  const o = keyOf(it.object);
  api.g.setObjectData(o, Uint8Array.from(it.data));
  api.toast(`${WORDS[o]} ${it.name} is in the editor. Nothing was sent: use the page's send or store buttons.`, 'info', 6000);
  api.g.nav?.(o);
}
async function sendFile(api, res, label) {
  const single = FILE_TYPES[res.type]?.single;
  const noPos = res.items.some((it) => it.index == null);
  let at = {};
  if (noPos && !single) {
    const banked = res.items.some((it) => BANKED[it.object]);
    const f = await api.form(`Send ${label}`, banked
      ? [{ key: 'bank', label: 'Into bank', type: 'select', value: '0', options: PB.slice(0, res.items[0].object === 'combination' ? 3 : model.programBanks).map((b, i) => ({ value: String(i), label: b })) }]
      : [{ key: 'index', label: 'Into number', type: 'number', value: 0, min: 0, max: Math.max(COUNT.arppattern, COUNT.drumkit) - 1 }], 'Send');
    if (!f) return;
    at = { bank: Number(f.bank ?? 0), index: Number(f.index ?? 0) };
  }
  const list = fileMessages(api.ctx, res, at);
  const what = contents(res) || 'its contents';
  if (!(await api.confirm(`Send ${label}`, `Send ${what} to the ${who}? Stored items are replaced (Memory Protect must be off).`, 'Send'))) return;
  api.g.setBusy?.(1, `Sending to the ${who}`);
  try {
    const refused = await sendInTurn(api, list, (n, t) => api.g.setBusy?.(1, `Sending to the ${who} ${n}/${t}`));
    api.toast(refused ? `${refused} of ${list.length} messages were refused or not answered.` : `Sent ${what}.`, refused ? 'warn' : 'good', 6000);
  } finally { api.g.setBusy?.(0); }
}
const fileName = (e) => e?.name || `${who} file`;
const EDITOR_FILE = {
  kind: 'microx-file', label: 'microX / X50 Editor file', accept: ACCEPT, ext: '.Xall',
  identify: (bytes, name) => {
    const res = readEditorFile(bytes, name);
    if (!res) return null;
    const conv = res.converted ? ` (an ${res.fileModel} file: its multisamples and drum samples mapped as Korg's editor maps them)` : '';
    return { name: res.name || String(name || '').replace(/\.[^.]*$/, '') || `${who} file`, notes: `${res.label}: ${contents(res) || 'empty'}${conv}` };
  },
  actions: [
    { label: 'Open...', title: 'One of its programs, combinations, multis, drum kits or patterns into its page', run: async (api, e) => { const res = readEditorFile(e.bytes, e.name); const it = res && (await chooseItem(api, [...res.items, ...fileSounds(res).filter((x) => x.current)], `Open from ${fileName(e)}`)); if (it) openInto(api, it); } },
    { label: `Send to the ${who}...`, title: `Its contents onto the ${who} as Korg's editor sends them (a whole .Xall as Transmit All)`, needs: 'reply', run: async (api, e) => { const res = readEditorFile(e.bytes, e.name); if (res) await sendFile(api, res, fileName(e)); } },
  ],
  patches: (bytes) => {
    const res = readEditorFile(bytes);
    return res ? fileSounds(res).map((s) => ({ object: s.object, name: s.name, data: s.data, tags: [] })) : [];
  },
};
const PCG_FILE = {
  kind: 'korg-pcg', label: 'TRITON / KARMA PCG', accept: '.pcg,.PCG', ext: '.pcg',
  identify: (bytes, name) => {
    const kind = identifyPcg(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    return kind ? { name: String(name || '').replace(/\.[^.]*$/, '') || 'PCG', notes: `${kind} PCG (imported as Korg's ${model.editor} imports it)` } : null;
  },
  actions: [
    { label: 'Open...', title: `One of its programs, combinations, drum kits or patterns (as the ${who} takes it) into its page`, run: async (api, e) => { const res = await readPcg(e.bytes, { model: model.key }); if (!res) { api.toast('Korg\'s editor would not import this PCG.', 'warn'); return; } const it = await chooseItem(api, res.items.filter((x) => SOUNDS.has(x.object)), `Open from ${fileName(e)}`); if (it) openInto(api, it); } },
    { label: `Send to the ${who}...`, title: `Its programs, combinations, drum kits, patterns and global settings onto the ${who} (Korg's Import, then Transmit)`, needs: 'reply', run: async (api, e) => { const res = await readPcg(e.bytes, { model: model.key }); if (res) await sendFile(api, { type: 'pcg', items: res.items.filter((x) => x.object !== 'global'), global: res.items.find((x) => x.object === 'global')?.data || null }, fileName(e)); } },
  ],
  patches: async (bytes) => { const res = await readPcg(bytes, { model: model.key }); return res ? res.items.filter((x) => SOUNDS.has(x.object)).map((x) => ({ object: x.object, name: x.name, data: x.data, tags: [] })) : []; },
};
/** The TRITON Le's own PCG (product 'c'): its programs, combinations, drum kits, arpeggio patterns and global as they
 *  are (korg-tritonle-pcg.js). */
const LE_PCG_FILE = {
  kind: 'korg-pcg', label: `${who} PCG`, accept: '.pcg,.PCG', ext: '.pcg',
  identify: (bytes, name) => {
    const res = readLePcg(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    return res ? { name: String(name || '').replace(/\.[^.]*$/, '') || 'PCG', notes: `${res.kind} PCG: ${contents({ items: res.items.filter((x) => x.object !== 'global'), global: res.items.some((x) => x.object === 'global') }) || 'empty'}` } : null;
  },
  actions: [
    { label: 'Open...', title: 'One of its programs, combinations, drum kits or patterns into its page', run: async (api, e) => { const res = readLePcg(e.bytes); if (!res) { api.toast(`Not a ${who} PCG.`, 'warn'); return; } const it = await chooseItem(api, res.items.filter((x) => SOUNDS.has(x.object)), `Open from ${fileName(e)}`); if (it) openInto(api, it); } },
    { label: `Send to the ${who}...`, title: `Its programs, combinations, drum kits, patterns and global settings onto the ${who}`, needs: 'reply', run: async (api, e) => { const res = readLePcg(e.bytes); if (res) await sendFile(api, { type: 'pcg', items: res.items.filter((x) => x.object !== 'global'), global: res.items.find((x) => x.object === 'global')?.data || null }, fileName(e)); } },
  ],
  patches: (bytes) => { const res = readLePcg(bytes); return res ? res.items.filter((x) => SOUNDS.has(x.object)).map((x) => ({ object: x.object, name: x.name, data: x.data, tags: [] })) : []; },
};
/** Set by the definition: the sequencer memory the unit now holds (the Song and Cue list pages' copy), null when unknown. */
const hooks = { seqSent: null };
/** The TRITON Le's own .SNG (Save All / Save SEQ): its songs and cue lists, the whole sequencer memory
 *  (korg-tritonle-seq.js readLeSng / writeLeSng). */
const songChoices = (res) => res.songs.map(([n, name]) => ({ value: String(n), label: `S${pad(n)} ${name}`.trim() }));
const LE_SNG_FILE = {
  kind: 'korg-sng', label: `${who} SNG`, accept: '.sng,.SNG', ext: '.sng',
  identify: (bytes, name) => {
    const res = S.readLeSng(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    if (!res) return null;
    const list = res.songs.slice(0, 4).map(([n, s]) => `S${pad(n)} ${s}`.trim()).join(', ');
    return { name: String(name || '').replace(/\.[^.]*$/, '') || 'SNG', notes: `${who} SNG: ${plural(res.songs.length, 'song')}${list ? ` (${list}${res.songs.length > 4 ? ', ...' : ''})` : ''} and 20 cue lists` };
  },
  actions: [
    {
      label: 'Open...', title: 'One of its songs into the Song page (its setup: tracks, effects, song values; the events stay in the file)',
      run: async (api, e) => {
        const res = S.readLeSng(e.bytes);
        if (!res?.songs.length) { api.toast(res ? 'The file has no songs.' : `Not a ${who} SNG.`, 'warn'); return; }
        const f = res.songs.length === 1 ? { n: String(res.songs[0][0]) } : await api.form(`Open from ${fileName(e)}`, [{ key: 'n', label: 'Song', type: 'select', value: String(res.songs[0][0]), options: songChoices(res) }], 'Open');
        if (!f) return;
        const n = Number(f.n);
        api.g.setObjectData('multi', S.songRecord(res.image, n));
        api.toast(`Song S${pad(n)} is in the editor (its setup; the events stay in the file). Nothing was sent: Send puts it over the ${who}'s current song.`, 'info', 6000);
        api.g.nav?.('multi');
      },
    },
    {
      label: `Send to the ${who}...`, title: `Its songs and cue lists in place of the ${who}'s (the whole sequencer memory, as Load SEQ with Clear)`, needs: 'reply',
      run: async (api, e) => {
        const res = S.readLeSng(e.bytes);
        if (!res) { api.toast(`Not a ${who} SNG.`, 'warn'); return; }
        if (!(await api.confirm(`Send ${fileName(e)}`, `This replaces the ${who}'s whole sequencer memory with this file's ${plural(res.songs.length, 'song')} and 20 cue lists: every song and cue list on the ${who} now is lost, including any made or changed there since the file was saved. Memory Protect Song must be off.`, 'Replace'))) return;
        await sendSng(api, res);
      },
    },
  ],
  patches: () => [],
};
// in turn with the Song and Cue list pages' writes (serial: a page's write reads the memory and writes it back as one)
const sendSng = serial(async (api, res) => {
  const pre = unit.mode === 4 ? [] : [msg.mode(api.ctx, 4)];
  unit.mode = 4;
  api.g.setBusy?.(1, `Sending to the ${who}`);
  try {
    const refused = await sendInTurn(api, [...pre, msg.seq(api.ctx, res.image, S.seqSize(res.image))]);
    hooks.seqSent?.(refused ? null : res.image);
    api.toast(refused ? `The ${who} refused the sequencer memory or did not answer.` : `Sent ${plural(res.songs.length, 'song')} and the cue lists.`, refused ? 'warn' : 'good', 6000);
  } finally { api.g.setBusy?.(0); }
});
const readSeqImage = serial(async (api) => {
  api.g.setBusy?.(1, `Reading the ${who}'s sequencer memory`);
  try { return dumpData(await ask(api, msg.seqRequest(api.ctx), 0x48, S.SEQ_WIRE_MAX)); } finally { api.g.setBusy?.(0); }
});
/** The TRITON Le's Song page: "Save .SNG...": its sequencer memory read now and saved as the Le saves it. */
const SAVE_SNG_ACTION = {
  label: 'Save .SNG...', title: `Read the ${who}'s songs and cue lists and save them as a ${who} .SNG (its Save SEQ)`, needs: 'reply',
  run: async (api) => {
    const image = await readSeqImage(api);
    hooks.seqSent?.(image);
    download(S.writeLeSng(image), `${who}.SNG`);
  },
};
const FILES = LE ? [LE_PCG_FILE, LE_SNG_FILE] : [EDITOR_FILE, PCG_FILE];

/** def.readFile (Head Library import): the sounds of a microX / X50 Editor file (the other model's converted). */
function readFile(file, bytes) {
  const name = String(file?.name ?? file ?? '');
  if (LE) {
    const res = readLePcg(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const list = res ? res.items.filter((x) => SOUNDS.has(x.object)) : [];
    return list.length ? list.map((x) => ({ object: x.object, data: x.data, name: x.name, label: `${WORDS[x.object]} ${slotOf(x)}`.trim() })) : null;
  }
  const res = readEditorFile(bytes, name);
  if (!res) return null;
  const list = fileSounds(res);
  if (!list.length) return null;
  return list.map((s) => ({ object: s.object, data: s.data, name: s.name, label: `${WORDS[s.object]}${s.current ? ' (edit buffer)' : ` ${slotOf(s)}`}`.trim() }));
}

// ------------------------------------------------------------------ saving Korg's files
function download(bytes, name) {
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const safe = (s) => String(s || who).replace(/[\\/:*?"<>|]+/g, '_').trim() || who;
/** "Save as .X1prog" (and the other single-item files): the item in the editor as Korg's editor saves it. */
function saveOneAction(object, ext, positionOf) {
  return {
    label: `Save ${ext}`, title: `This ${WORDS[object]} as ${model.editor === 'X50 Editor' ? 'an' : 'a'} ${model.editor} ${ext} file`,
    run: (api) => {
      const d = api.data;
      const fo = fileKeyOf(object);
      const pos = positionOf?.() ?? null;
      const opts = ['program', 'combination', 'multi'].includes(object)
        ? { current: { [object]: d }, state: { [object]: pos || [0, 0] } }
        : { items: [{ object: fo, data: d, index: pos ?? 0 }] };
      download(writeKorgFile(ext, { ...opts, model: model.key }), `${safe(nameOf(d))}${ext}`);
    },
  };
}
/** Read everything (all data and the edit buffers) for a whole-unit file. */
async function readEverything(api) {
  const ctx = api.ctx;
  api.g.setBusy?.(1, `Reading all data from the ${who}`);
  try {
    const all = allParts(dumpData(await ask(api, msg.allDataRequest(ctx), 0x50, LE ? Math.ceil((ALL_SIZE * 8) / 7) + S.SEQ_WIRE_MAX : undefined)));
    const modeRaw = await ask(api, msg.modeRequest(ctx), 0x42).catch(() => null);
    const cur = {};
    for (const [o, req, want] of [['program', msg.programRequest, 0x40], ['combination', msg.combiRequest, 0x49], ...(LE ? [] : [['multi', msg.multiRequest, 0x4a]])]) {
      cur[o] = dumpData(await ask(api, req(ctx), want)).slice(0, sizeOf(o));
    }
    return { all, cur, modeRaw };
  } finally { api.g.setBusy?.(0); }
}
const KINDS_TO_SAVE = [
  { value: 'Xall', label: 'All data (.Xall)' }, { value: 'Xallprog', label: 'All programs (.Xallprog)' }, { value: 'Xallcombi', label: 'All combinations (.Xallcombi)' },
  { value: 'Xallmulti', label: 'All multis (.Xallmulti)' }, ...PB.slice(0, model.programBanks).map((b, i) => ({ value: `Xbankprog:${i}`, label: `Program bank ${b} (.Xbankprog)` })),
  ...PB.slice(0, 3).map((b, i) => ({ value: `Xbankcombi:${i}`, label: `Combination bank ${b} (.Xbankcombi)` })),
  { value: 'Xalldkit', label: 'All drum kits (.Xalldkit)' }, { value: 'Xallapat', label: 'All arpeggio patterns (.Xallapat)' },
  ...(model.ext ? [{ value: 'Xallextc', label: 'All external control sets (.Xallextc)' }] : []),
];
const itemsOf = (all, o) => (all[o] || []).map((data, pos) => ({ object: fileKeyOf(o), data, bank: BANKED[o] ? pos >> 7 : 0, index: BANKED[o] ? pos & 127 : pos }));
/** Global page: "Save microX Editor file...": read from the unit, saved as Korg's editor saves it. */
const SAVE_FILE_ACTION = {
  label: `Save ${model.editor} file...`, title: `Read the ${who} and save it as ${model.editor === 'X50 Editor' ? 'an' : 'a'} ${model.editor} file (.Xall, a kind or a bank)`, needs: 'reply',
  run: async (api) => {
    const f = await api.form(`Save ${model.editor} file`, [{ key: 'kind', label: 'What', type: 'select', options: KINDS_TO_SAVE, value: 'Xall' }], 'Read and save',
      `Over MIDI (DIN) all data takes ${model.ext ? 'about 5 1/2 minutes' : 'about 5 minutes'}; over USB about ${model.ext ? 16 : 15} seconds.`);
    if (!f) return;
    const [type, bankText] = f.kind.split(':');
    const { all, cur, modeRaw } = await readEverything(api);
    const state = modeRaw ? { program: [modeRaw[11], modeRaw[12]], combination: [modeRaw[15], modeRaw[16]], multi: [0, modeRaw[20]] } : undefined;
    let items = [];
    let opts = {};
    if (type === 'Xall') items = ['program', 'combination', 'multi', 'drumkit', 'arppattern', ...(model.ext ? ['setup'] : [])].flatMap((o) => itemsOf(all, o));
    else if (type === 'Xbankprog' || type === 'Xbankcombi') {
      const o = type === 'Xbankprog' ? 'program' : 'combination';
      const bank = Number(bankText);
      items = itemsOf(all, o).filter((it) => it.bank === bank).map((it) => ({ ...it, bank: null }));
      opts = { bank };
    } else items = itemsOf(all, keyOf(FILE_TYPES[type].object));
    const bytes = writeKorgFile(type, { items, global: all.global, current: cur, state, mode: modeRaw?.[5] ?? 2, ...opts, model: model.key });
    download(bytes, `${who}${FILE_TYPES[type].ext}`);
  },
};
/** The TRITON Le: "Save PCG...": the unit read and saved as its own PCG (programs, combinations, drum kits, arpeggio
 *  patterns, global). */
const SAVE_LE_PCG_ACTION = {
  label: 'Save PCG...', title: `Read the ${who} and save its programs, combinations, drum kits, arpeggio patterns and global settings as a ${who} PCG`, needs: 'reply',
  run: async (api) => {
    if (!(await api.confirm('Save PCG', `Read all data from the ${who} (over MIDI a few minutes, with its songs) and save a PCG?`, 'Read and save'))) return;
    const { all } = await readEverything(api);
    const items = ['program', 'combination', 'drumkit', 'arppattern'].flatMap((o) => itemsOf(all, o));
    items.push({ object: 'global', data: all.global });
    download(writeLePcg(items), `${who}.PCG`);
  },
};
/** Global page: "Export PCG...": Korg's Export, for a TRITON-family unit. */
const EXPORT_PCG_ACTION = {
  label: 'Export PCG...', title: `Read the ${who} and save a TRITON / KARMA PCG as Korg's editor exports it`, needs: 'reply',
  run: async (api) => {
    const f = await api.form('Export PCG', [{ key: 't', label: 'For', type: 'select', options: Object.entries(PCG_KINDS).map(([k, v]) => ({ value: k, label: v })), value: '2' }], 'Read and export',
      'Programs, combinations, drum kits, arpeggio patterns (not for a KARMA) and the global settings, as Korg\'s editor exports them.');
    if (!f) return;
    const { all } = await readEverything(api);
    const items = ['program', 'combination', 'drumkit', 'arppattern'].flatMap((o) => itemsOf(all, o));
    items.push({ object: 'global', data: all.global });
    const bytes = await writePcg(items, { target: Number(f.t), model: model.key });
    download(bytes, `${who} ${PCG_KINDS[f.t]}.pcg`);
  },
};

/** The page's "Save .X1prog" (and the other single-item files) as a list: none for a model without Korg's editor. */
const saveOne = (object, ext, positionOf) => (model.editor ? [saveOneAction(object, ext, positionOf)] : []);
return {
  ALL_ORDER, ALL_SIZE, allParts, allImage, itemLabel, itemMessage, kindMessage, libraryItems, rewriteOnSend, skipOnSend,
  awaitOnSend, sendInTurn, FULL_DUMP, REQUEST_LIST, fileMessages, FILES, readFile, saveOneAction, saveOne,
  SAVE_FILE_ACTION: model.editor ? SAVE_FILE_ACTION : SAVE_LE_PCG_ACTION, EXPORT_PCG_ACTION: model.editor ? EXPORT_PCG_ACTION : null,
  SAVE_SNG_ACTION: LE ? SAVE_SNG_ACTION : null, hooks,
  _test: { EXPECT, complete, sendBack, fileSounds, readEditorFile },
};
}

const MX = libraryFor(MICROX);
export const {
  ALL_ORDER, ALL_SIZE, allParts, allImage, itemLabel, itemMessage, kindMessage, libraryItems, rewriteOnSend, skipOnSend,
  awaitOnSend, sendInTurn, FULL_DUMP, REQUEST_LIST, fileMessages, FILES, readFile, saveOneAction, SAVE_FILE_ACTION,
  EXPORT_PCG_ACTION,
} = MX;
export const _test = MX._test;
