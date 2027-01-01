// The messages of Korg's pad units (Kaossilator Pro, Pro+, Kaoss Pad KP3+, KP3), and what an editor of one of them needs around them: reading, files,
// the complete dump, what is sent and what is not. All of them speak the same: F0 42 3g 00 01 pp ff ... F7, data 7 bytes in 8; the KP3 has its older ID, one byte 78, in place of 00 01 pp.
//   51, 4C and 4F are kept or heard at once: there is no edit buffer. The unit answers 21 (done) or 22 (refused).
import { pack, unpack } from './korg-ms2000.js';
import { korgRefusal } from './korg-refusal.js';
import { TURN, DONE, NO, LETTERS, HEAD } from './korg-kaoss-banks.js';

export const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;
const MEMORIES = 8, BANKS = 4, READ = ['sysex', 'reply'], REQUESTS = new Set([0x0e, 0x1c, 0x1e, 0x27]), ch = channelOf, upTo = (n) => Array.from({ length: n }, (_, i) => i);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]), firstOf = (take) => (msgs) => { for (const r of msgs) { const d = take(r); if (d) return d; } return null; };

/**
 * U: { name, product (its byte in every message), programs, short: the ID is the product byte alone }. size: of a program memory; isMemory(d), isGlobal(d): the data is whole and of this unit;
 * noun: what a bank holds ('loop'); B: banks({ ... }) of korg-kaoss-banks.js; text(head): what a bank holds, in words
 */
export function messages({ name, product, programs, short = false }, { size, isMemory, isGlobal, noun, B, text }) {
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  const ID = short ? [product] : [0, 1, product], F = 3 + ID.length, X = F + 1; // the places of the function and of what follows it
  const make = (channel, fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, ...ID, fn, ...x, 0xf7]);
  const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && ID.every((v, i) => b[3 + i] === v) && b[b.length - 1] === 0xf7, own = (b) => (isOwn(b) ? b[F] : null);
  const talk = (channel) => ({ make: (fn, ...x) => make(channel, fn, ...x), own: (b) => (isOwn(b) && (b[2] & 15) === channel ? b[F] : null) });
  const globalOf = (b) => { if (own(b) !== 0x51) return null; const d = unpack(b.subarray(X, -1)); return isGlobal(d) ? d : null; };
  const storedOf = (b) => { if (own(b) !== 0x4c || b[X] >= MEMORIES) return null; const d = unpack(b.subarray(X + 1, -1)).slice(0, size); return isMemory(d) ? { n: b[X], d } : null; };
  const M = { global: (c, d) => make(c, 0x51, ...pack(d)), memory: (c, n, d) => make(c, 0x4c, n, ...pack(d)), globalReq: (c) => make(c, 0x0e), memoryReq: (c, n) => make(c, 0x1c, n) };
  const select = (n, c) => [...(programs.length > 128 ? [[0xb0 | c, 0, 0], [0xb0 | c, 32, n >> 7]] : []), [0xc0 | c, n & 127]].map((x) => Uint8Array.from(x));
  const read = async (api, bytes, take) => { let d = null; await api.g.client.request(bytes, { timeout: 2500, match: (_m, raw) => !!(d = take(Uint8Array.from(raw))) }); return d; };
  const readMemory = (api, n) => read(api, M.memoryReq(ch(api.ctx), n), (raw) => { const x = storedOf(raw); return x?.n === n ? x.d : null; }), readGlobal = (api) => read(api, M.globalReq(ch(api.ctx)), globalOf);
  const memoryName = (d) => programs[d[0]]?.name ?? '';
  const at = new WeakMap(), open = (g, n) => { if (g && typeof g === 'object') at.set(g, n); }; // the memory read or stored last

  // ---------------------------------------------------------------- the objects: what all units have
  const bank = new WeakMap(), none = {};
  /** The program that a program change from the unit names, put into the data; null for none or the same. */
  const programHeard = (raw, d, ctx) => {
    if ((raw[0] & 15) !== ch(ctx)) return null; const k = raw[0] & 0xf0, key = ctx?.data ?? none; if (k === 0xb0 && raw[1] === 32) { bank.set(key, raw[2]); return null; } if (k !== 0xc0) return null;
    const n = (bank.get(key) ?? 0) * 128 + raw[1]; if (n >= programs.length || n === d[0]) return null; const y = Uint8Array.from(d); y[0] = n; return y;
  };
  const memoryObject = {
    autoLoad: true, needs: READ, name: memoryName, receive: programHeard,
    fetch: (api) => readMemory(api, at.get(api.g) ?? 0),
    sendAll: { label: 'Play', needs: 'pc', title: 'Select the program on the unit. Nothing is stored; Store keeps the other settings too', build: (d, ctx) => select(d[0], ch(ctx)), memory: false },
    toSyx: (d, ctx) => M.memory(ch(ctx), 0, d), fromSyx: firstOf((b) => storedOf(b)?.d ?? null),
    slots: {
      label: 'Program memories', banks: [[0, 'Buttons 1-8']], count: MEMORIES, slotLabel: (_b, i) => String(i + 1), name: memoryName, writable: () => true, needs: READ, storeNeeds: 'sysex', autoNames: [0],
      scanBank: async (api, _b, onName) => { for (const i of upTo(MEMORIES)) onName(i, memoryName(await readMemory(api, i))); },
      fetch: async (api, _b, i) => { const d = await readMemory(api, i); open(api.g, i); api.send(select(d[0], ch(api.ctx))); return d; },
      store: (_b, i, ctx, d) => [M.memory(ch(ctx), i, d)], stored: async (api, _b, i, d) => { open(api.g, i); return same(await readMemory(api, i), d); },
    },
  };
  const globalObject = {
    autoLoad: true, mainlib: false, notLive: true, generator: false, needs: READ, name: () => '', note: 'Changes stay here until Send writes them into the unit.',
    fetch: readGlobal, receive: (raw) => globalOf(raw), toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf(globalOf),
    sendAll: { label: 'Send', needs: 'sysex', title: 'Write the global settings into the unit', build: (d, ctx) => [M.global(ch(ctx), d)], question: () => 'Write the global settings into the unit? They are stored at once.' },
  };

  // ---------------------------------------------------------------- texts, files, complete dump
  const WORDS = { 0x0e: 'request global settings', 0x51: 'global settings', 0x27: 'go on', 0x21: 'done', 0x22: 'refused', 0x28: 'busy', 0x29: 'busy' };
  function describe(b) {
    if (!isOwn(b)) return null; const f = b[F], n = b[X], s = storedOf(b); if (s) return `${name} program memory ${n + 1}: ${memoryName(s.d)}`; if (f === 0x1c) return `${name} request program memory ${n + 1}`; if (f === 0x1e) return `${name} request ${noun} ${LETTERS[n] ?? n}`;
    if (f === 0x4e) return `${name} ${noun} ${LETTERS[n] ?? n}: ${text(unpack(b.subarray(X + 1, -1)).slice(0, HEAD))}`; if (f === 0x4f) return `${name} sound of a ${noun}`; return `${name} ${WORDS[f] ?? `message ${f.toString(16).toUpperCase()}h`}`;
  }
  const libraryItems = (msgs) => {
    const items = []; for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i], l = B.pairAt(msgs, i, own), s = storedOf(m), g = globalOf(m);
      if (l) { items.push({ key: String(i), label: `${Noun} ${LETTERS[l.bank]}`, name: text(l.head), object: null, msgs: [m, msgs[++i]] }); continue; }
      const d = s?.d ?? g; items.push({ key: String(i), label: s ? `Program memory ${s.n + 1}` : g ? 'Global settings' : describe(m) ?? `Message ${i + 1}`, name: s ? memoryName(s.d) : '', ...(d ? { object: g ? 'global' : 'program', data: d } : {}), msgs: [m] });
    } return items;
  };
  const step = (entry, label, bytes, take) => ({ entry, label, group: entry, bytes, accept: (raw) => !!take(raw), expect: 1, retry: 1, timeout: 2500, seconds: 0.2 });
  const bankStep = (i) => ({ entry: `${Noun}s`, label: `${Noun} ${LETTERS[i]}`, group: `${Noun}s`, optional: true, seconds: 20, run: async (io) => (await B.readBank(io, talk(ch(io.ctx)), i))?.msgs ?? [] });
  const REPLIES = [DONE, ...NO], known = (b) => storedOf(b) || globalOf(b);
  /** The parts of the definition that are the same on every unit. */
  const def = {
    unitName: name, deviceId: false, // the channel in a message (3g) is the MIDI channel
    unitSetup: [
      { name: 'GL.Ch', value: 'the channel selected here', where: 'SHIFT + PROGRAM MEMORY 4 (MIDI), MSSG, GL.Ch, then WRITE', need: 'everything this editor sends and reads.', required: true },
      { name: 'SYSE', value: 'EnA', where: 'SHIFT + PROGRAM MEMORY 4 (MIDI), FiLt, SYSE, then WRITE', need: 'everything this editor reads and stores.', required: true },
      { name: 'Prog, CC, notE', value: 'EnA', where: 'SHIFT + PROGRAM MEMORY 4 (MIDI), FiLt, then WRITE', need: 'the page Play and selecting programs.' },
    ],
    keyboard: false, controllers: false, sds: false, minGap: 2, gapAfter: (b) => (isOwn(b) && [0x4c, 0x51].includes(b[F]) ? 60 : (b[0] & 0xf0) === 0xc0 ? 60 : 0),
    isOwn, recognise: isOwn, isRequest: (b) => REQUESTS.has(own(b)), describe,
    identity: (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0x42 && b[6] === product && b[7] === (short ? 0 : 1), describeIdentity: (b) => (b[5] === 0x42 && b[6] === product && b[7] === (short ? 0 : 1) ? `Korg ${name}` : null),
    refusal: korgRefusal((raw) => (own(raw) ?? undefined), { 0x22: 'it refused the data', 0x24: null, 0x26: null, 0x28: 'it is busy', 0x29: 'it is busy' }),
    awaitOnSend: (b) => {
      const f = own(b); if (![0x4c, 0x4e, 0x4f, 0x51].includes(f)) return null; const good = f === 0x4e ? TURN : DONE;
      return { answer: (raw) => own(raw) === good || REPLIES.includes(own(raw)), ok: (raw) => own(raw) === good, timeout: f === 0x4f ? 15000 + b.length * 0.35 : 4000 };
    },
    rewriteOnSend: (b, ctx) => { if (!isOwn(b) || (b[2] & 15) === ch(ctx)) return null; const y = Uint8Array.from(b); y[2] = 0x30 | ch(ctx); return [y]; },
    neverSend: (b) => (b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x20 ? 'a service message of Korg: it could write into the program of the unit' : null),
    skipOnSend: (b) => (b[0] !== 0xf0 || (b[1] === 0x7e && b[3] === 6) ? null : !isOwn(b) ? `not a message of the ${name}` : REQUESTS.has(b[F]) ? `requests (they ask the ${name} for data)` : known(b) || b[F] === 0x4e || b[F] === 0x4f ? null : `only program memories, global settings and ${noun}s are sent`),
    /** A bank goes out whole or not at all: its sound alone would be refused, its head alone would leave the unit waiting. */
    tidySend: (msgs) => msgs.filter((m, i) => (own(m) === 0x4e ? !!B.pairAt(msgs, i, own) : own(m) === 0x4f ? i > 0 && !!B.pairAt(msgs, i - 1, own) : true)),
    sendQuestion: (msgs) => {
      const few = (l) => l.join(', '), m = msgs.map(storedOf).filter(Boolean).map((x) => x.n + 1), l = msgs.map((b, i) => B.pairAt(msgs, i, own)).filter(Boolean).map((x) => LETTERS[x.bank]);
      const what = [msgs.some(globalOf) ? 'the global settings' : '', m.length ? `program memor${m.length > 1 ? 'ies' : 'y'} ${few(m)}` : '', l.length ? `${noun} bank${l.length > 1 ? 's' : ''} ${few(l)}` : ''].filter(Boolean);
      return what.length ? `This replaces ${what.join(', ')} of the ${name}. Go on?` : null;
    },
    libraryItems,
    requests: [{ label: 'Global settings', bytes: (ctx) => M.globalReq(ch(ctx)), needs: READ }, ...upTo(MEMORIES).map((n) => ({ label: `Program memory ${n + 1}`, bytes: (ctx) => M.memoryReq(ch(ctx), n), needs: READ }))],
    fullDump: [step('Global settings', 'Global settings', (ctx) => M.globalReq(ch(ctx)), globalOf), ...upTo(MEMORIES).map((n) => step('Program memories', `Program memory ${n + 1}`, (ctx) => M.memoryReq(ch(ctx), n), (raw) => storedOf(raw)?.n === n)), ...upTo(BANKS).map(bankStep)],
  };
  return { def, memoryObject, globalObject, programHeard, parts: { M, globalOf, storedOf, talk, select, own } };
}
