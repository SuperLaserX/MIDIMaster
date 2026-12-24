// The editor of the Roland D-70 (OS 1.12 to 1.19). From its own operating system, run in an emulator (tools/roland/la/d70.mjs,
// tests/roland-d70-emu.test.js); docs/devices/roland-d70.md.
//
// - Reads go by handshake (RQD): the unit sends messages of 256 values and waits for an ACK after each one (def.answer). A plain
//   request (RQ1) leaves it deaf for a second after every message it sends.
// - What is played: a performance, the patches of its five parts and the four tones of each patch, each a copy of a place in
//   the memory. Every setting is changed by its own message, a whole object by one to five messages.
// - A performance holds only the numbers of its patches, a patch those of its tones. The unit loads the sounds behind the
//   numbers when a performance or patch is chosen on its panel, from the memory the performance lies in; a number that
//   comes by MIDI loads nothing. So the editor reads them from that memory and sends them after the number.
// - The rhythm setup has no copy: its page changes the internal memory, so Memory Protect must be off. The same for the
//   setup and the channel names: the OS refuses every message into its battery RAM while the switch is on.
// - The memory: any place is read or written alone. With Memory Protect on, or without a RAM card, the unit shows a message
//   and answers nothing until EXIT is pressed (then it answers what it was asked meanwhile); a store is read back.
// - Never sent: Unit Number and Exclusive Rx (00 00 02, 00 00 03: the unit would stop listening), anything from 04 55 59 on
//   (the display's text, the commands that write what is played into the memory), ACK, EOD or DAT outside a transfer of the
//   unit ("Exclusive Communication Error!"), other commands ("Exclusive Data Error!").
import * as U from './roland-d70-data.js';
import * as TR from './roland-d70-translate.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { programChoices } from '../generic/program-list.js';

const NAME = 'D-70', { PARTS, SLOTS, SIZE, G } = U;
const devOf = (ctx) => (ctx?.deviceId ?? 16) & 31;
const has = (ctx, key) => !!(ctx?.data?.[key] && ctx.loaded?.has(key)), stale = (ctx, key) => ctx?.loaded?.delete?.(key);
const BANKS = [[0, 'Internal'], [1, 'RAM card']];
const SETUP_MENU = 'EDIT > F5 System';
const SILENT = `The ${NAME} does not answer. Press EXIT if it shows a message. Exclusive Rx must be On (${SETUP_MENU}).`;
const NO_CARD = `The RAM card does not answer. Put a ${NAME} RAM card in, its Protect switch off, and press EXIT if the ${NAME} shows a message.`;
const REFUSED = `The ${NAME} refused the request. Press EXIT if it shows a message.`;

// What the editor knows about one connection (a context is new at every use; its `loaded` set stays): the page's own
// reader, the memory the numbers load from, the loads still to do.
const STATES = new WeakMap(), NONE = {};
const stateOf = (ctx) => { const k = ctx?.loaded ?? NONE; let s = STATES.get(k); if (!s) STATES.set(k, s = { api: null, bank: 0, wanted: new Map(), busy: null }); return s; };
let part = 0, tone = 0; // the part whose patch the Patch page shows; the tone (part x 4 + place) of the Tone page
let shown = null; // the context the Performance page was last drawn with: its choice of memory belongs to that connection

// ------------------------------------------------------------------ settings
// the lists of patches and tones show the names of the memory the numbers load from
const numbered = (p) => (p.fmt === 129 ? { ...p, dynamic: (_d, ctx) => ({ options: programChoices(ctx, { object: 'patch', count: 128, label: U.patchLabel, bank: stateOf(ctx).bank }) }) }
  : p.fmt === 130 ? { ...p, dynamic: (_d, ctx) => ({ options: programChoices(ctx, { object: 'tone', count: 128, label: U.toneLabel, bank: stateOf(ctx).bank }) }) } : p);
const PARAMS = Object.fromEntries(Object.entries(U.PARAMS).map(([key, list]) => [key, list.map(numbered)]));
const BY = Object.fromEntries(Object.entries(PARAMS).map(([key, list]) => [key, new Map(list.map((p) => [p.key, p]))]));
const byKey = (key, k) => BY[key].get(k);
const FIXED = [2, 3]; // Unit Number, Exclusive Rx: the panel's

// ------------------------------------------------------------------ messages
/** The setup and the channel names without Unit Number and Exclusive Rx. */
const setupMsgs = (dev, d) => [...U.write(dev, 0, d.slice(0, FIXED[0])), ...U.write(dev, FIXED[1] + 1, d.slice(FIXED[1] + 1, SIZE.system))];
const liveAt = (key, n = 0) => (key === 'rhythm' ? U.MEMORY.rhythm : U.liveAddr(key, n));
const liveMsgs = (dev, key, d, n = 0) => (key === 'system' ? setupMsgs(dev, d) : U.write(dev, liveAt(key, n), U.clean(key, d)));
const nOf = (key) => (key === 'patch' ? part : key === 'tone' ? tone : 0);
// The unit's four Tone Palette sliders stand for one setting of four things: on the play screens a setting of the four tones
// of a patch (Level, or what PAN, TUNING, CUTOFF, RESONANCE, ATTACK or RELEASE chose), on the MIDI OUT screen the Volume or
// Transpose of the four zones, on the Reverb and Chorus screens four of their settings; on the Edit pages nothing. A slider
// that is not at its value waits until it passes it, and the OS (f:4d40 in 1.19) takes a value that a message moved past
// the slider's position for that: 9 ms later it writes the slider's position there. From then on the slider is caught and the
// value keeps what messages give it. So what the sliders reach is sent twice, the second copy 15 ms or more behind the first
// (SLID_PAUSE); a file keeps one copy.
const SLID = { performance: /^(z\d_(vol|xpose)|rv(Type|Time|Level|Fb)|ch(Level|Rate|Depth|Fb))$/, patch: /^t\d_(level|pan|kshift|ftune|cutoff|reso|attack|release)$/ };
const SLID_AT = Object.fromEntries(Object.entries(SLID).map(([key, re]) => [key, new Set(PARAMS[key].filter((p) => re.test(p.key)).map((p) => p.offset))]));
const REACH = { performance: [[173, 184], [213, 241]], patch: [[35, 87]] }, SLID_PAUSE = 40; // ms
/** What of a data message the sliders reach: [{ key, n, from, data }]. */
function reached(x) {
  const out = [];
  for (const pc of U.pieces(x.addr, x.data)) {
    if (!pc.live || !REACH[pc.key]) continue;
    for (const [a, b] of REACH[pc.key]) { const from = Math.max(a, pc.at), to = Math.min(b, pc.at + pc.data.length); if (from < to && Array.from({ length: to - from }, (_, i) => from + i).some((o) => SLID_AT[pc.key].has(o))) out.push({ key: pc.key, n: pc.n, from, data: pc.data.slice(from - pc.at, to - pc.at) }); }
  }
  return out;
}
/** Data messages with the second copies of what the sliders reach behind them. */
const twice = (dev, msgs) => [...msgs, ...msgs.flatMap((m) => { const x = U.parse(m); return x ? reached(x).flatMap((r) => U.write(dev, U.liveAddr(r.key, r.n) + r.from, r.data)) : []; })];
const sendMsgs = (dev, key, d, n = 0) => twice(dev, liveMsgs(dev, key, d, n));
/** Data messages that may go to the unit: inside the map, and not the two settings of its panel alone. */
function sendable(raw) {
  const x = U.parse(raw);
  if (!x) return null;
  return x.addr >= FIXED[0] && x.addr + x.data.length <= FIXED[1] + 1 ? null : x;
}
/** The same data as DT1 for this unit, around Unit Number and Exclusive Rx. */
function rewritten(x, dev) {
  if (x.addr > FIXED[1] || x.addr + x.data.length <= FIXED[0]) return U.write(dev, x.addr, x.data);
  const before = FIXED[0] - x.addr, after = FIXED[1] + 1 - x.addr;
  return [...(before > 0 ? U.write(dev, x.addr, x.data.slice(0, before)) : []), ...(after < x.data.length ? U.write(dev, FIXED[1] + 1, x.data.slice(after)) : [])];
}

// ------------------------------------------------------------------ reading
// When a transfer of its own ends, the unit sets up again the tones that came by messages: up to 212 ms (OS 1.19, its
// demo sounds) in which it reads nothing, and a data message of 256 values is longer than its input buffer. So data waits
// REST ms after a read; a request needs no rest (the unit answers when it is ready) and takes the wait back.
const REST = 320, RESTS = new WeakMap(); // client -> { at: the read ended, to: what the queue was told }
const rest = (c) => { const at = globalThis.performance.now(); if (!(c.lastSend > at + REST)) { RESTS.set(c, { at, to: at + REST }); c.lastSend = at + REST; } };
const unrest = (c) => { const r = RESTS.get(c); if (r && c.lastSend === r.to && !c.pending) c.lastSend = r.at; };
/** `size` values from `addr`, by handshake: the unit's DAT messages are answered in def.answer, EOD ends them. */
async function ask(api, addr, size, { timeout = 1500, dev = devOf(api.g.ctx), card = addr >= U.MEMORY.rhythm + U.CARD } = {}) {
  const out = new Uint8Array(size), seen = new Uint8Array(size), c = api.g.client;
  let r;
  try {
    unrest(c);
    r = await c.request(U.ask(dev, addr, size), {
      collect: (_m, raw) => {
        const x = raw[2] === dev && raw[4] === 0x42 ? U.parse(raw) : null;
        if (!x) return false;
        for (let i = 0; i < x.data.length; i++) { const k = x.addr - addr + i; if (k >= 0 && k < size) { out[k] = x.data[i]; seen[k] = 1; } }
        return true;
      },
      // an end before any of our data closes an older transfer: the unit answers what it was asked only after EXIT, when a message was on its display
      match: (_m, raw) => { const end = U.isOwn(raw) && raw[2] === dev && (raw[4] === 0x45 ? seen.some(Boolean) : raw[4] === 0x4e || raw[4] === 0x4f); if (end && raw[4] === 0x45) rest(c); return end; },
      timeout, quiet: 2500,
    });
  } catch (err) { if (!/no reply/i.test(err?.message ?? '')) throw err; throw Object.assign(new Error(card ? NO_CARD : SILENT), { silent: true }); }
  if (r.end?.raw?.[4] !== 0x45) throw new Error(card ? NO_CARD : REFUSED);
  if (!seen.every(Boolean)) throw new Error(`Incomplete answer from the ${NAME}.`);
  return out;
}
/** The setup; it also finds the unit's Unit Number (its SysEx device ID). */
async function readSetup(api) {
  const { g } = api, first = devOf(g.ctx);
  stateOf(g.ctx).api = api;
  for (const dev of [first, ...Array.from({ length: 32 }, (_, i) => (i + 16) & 31).filter((d) => d !== first)]) {
    let d;
    try { d = await ask(api, 0, SIZE.system, { dev, timeout: dev === first ? 900 : 300 }); } catch (err) { if (err.silent) continue; throw err; }
    if (dev !== first) { g.deviceId = dev; api.toast?.(`The ${NAME} has Unit Number ${dev + 1}: set here.`, 'good', 5000); }
    return U.clean('system', d);
  }
  throw new Error(SILENT);
}
async function readLive(api, key, n = nOf(key)) {
  stateOf(api.g.ctx).api = api;
  if (!has(api.g.ctx, 'system')) api.g.setObjectData?.('system', await readSetup(api)); // the first read of a connection: its Unit Number
  return U.clean(key, await ask(api, liveAt(key, n), SIZE[key]));
}
const readPlace = (api, key, bank, i, bytes = SIZE[key]) => ask(api, U.placeAddr(key, bank, i), bytes);

// ------------------------------------------------------------------ what is played
const patchOf = (d, p) => d[byKey('performance', `p${p}_patch`).offset], toneOf = (d, s) => d[byKey('patch', `t${s}_tone`).offset];
/** A patch of memory `bank` with its four tones, as messages for part p. */
async function patchMsgs(api, bank, p, pd, cache = new Map()) {
  const dev = devOf(api.g.ctx), tones = new Uint8Array(4 * SIZE.tone);
  for (let s = 0; s < 4; s++) { const n = toneOf(pd, s); if (!cache.has(n)) cache.set(n, U.clean('tone', await readPlace(api, 'tone', bank, n))); tones.set(cache.get(n), s * SIZE.tone); }
  return twice(dev, [...U.write(dev, U.liveAddr('patch', p), pd), ...U.write(dev, U.liveAddr('tone', 4 * p), tones)]);
}
/** Plays a stored performance, patch or tone as the panel does: with the patches and tones behind its numbers, from the same memory. */
async function play(api, key, bank, i) {
  const ctx = api.g.ctx, dev = devOf(ctx), d = U.clean(key, await readPlace(api, key, bank, i)), s = stateOf(ctx);
  if (key === 'performance') {
    const all = new Uint8Array(SIZE.performance + 5 * SIZE.patch + 20 * SIZE.tone), patches = new Map(), tones = new Map();
    all.set(d);
    for (const p of PARTS) {
      const n = patchOf(d, p);
      if (!patches.has(n)) patches.set(n, U.clean('patch', await readPlace(api, 'patch', bank, n)));
      const pd = patches.get(n); all.set(pd, SIZE.performance + p * SIZE.patch);
      for (let k = 0; k < 4; k++) { const t = toneOf(pd, k); if (!tones.has(t)) tones.set(t, U.clean('tone', await readPlace(api, 'tone', bank, t))); all.set(tones.get(t), SIZE.performance + 5 * SIZE.patch + (4 * p + k) * SIZE.tone); }
    }
    api.send(twice(dev, U.write(dev, U.liveAddr('performance'), all))); // the three areas lie one behind the other
    s.bank = bank; stale(ctx, 'patch'); stale(ctx, 'tone');
  } else if (key === 'patch') { api.send(await patchMsgs(api, bank, part, d)); s.bank = bank; stale(ctx, 'tone'); } else api.send(twice(dev, U.write(dev, liveAt(key, nOf(key)), d)));
  api.g.setObjectData?.(key, d);
}
/** After a number was sent: the patch (with its tones) or the tone behind it, read from the memory and sent, the last wish of each place only. */
function loadBehind(ctx, kind, at, n) {
  const s = stateOf(ctx);
  if (!s.api) return;
  s.wanted.set(`${kind}${at}`, [kind, at, n]);
  s.busy ??= (async () => {
    try {
      await null; // the number itself goes first
      while (s.wanted.size) {
        const [k, [what, where, number]] = s.wanted.entries().next().value; s.wanted.delete(k);
        const api = s.api, c = api.g.ctx, bank = s.bank;
        if (what === 'patch') { api.send(await patchMsgs(api, bank, where, U.clean('patch', await readPlace(api, 'patch', bank, number)))); if (where === part) { stale(c, 'patch'); } if (tone >> 2 === where) stale(c, 'tone'); } else { api.send(U.write(devOf(c), U.liveAddr('tone', where), U.clean('tone', await readPlace(api, 'tone', bank, number)))); if (where === tone) stale(c, 'tone'); }
      }
    } catch (err) { s.wanted.clear(); s.api?.toast?.(`${err.message} The number was set, its sound was not loaded.`, 'warn', 8000); } finally { s.busy = null; }
  })();
}
function sendParam(key) {
  return (p, _v, d, ctx) => {
    if (p.readOnly) return null;
    const out = twice(devOf(ctx), U.write(devOf(ctx), liveAt(key, nOf(key)) + p.offset, [d[p.offset]]));
    if (key === 'performance' && p.fmt === 129) loadBehind(ctx, 'patch', p.part, d[p.offset]);
    if (key === 'patch' && p.fmt === 130) loadBehind(ctx, 'tone', 4 * part + p.slot, d[p.offset]);
    return out;
  };
}

// ------------------------------------------------------------------ the pages
const NAME_HELP = 'Up to 10 letters, digits, spaces and punctuation';
const PLACE = { performance: (b, i) => U.perfLabel(64 * b + i), patch: (_b, i) => U.patchLabel(i), tone: (_b, i) => U.toneLabel(i), userset: (b, i) => `${b ? 'C' : 'I'}-${i + 1}`, rhythm: () => 'Rhythm setup' };
const WORD = { performance: 'performance', patch: 'patch', tone: 'tone', userset: 'user set', rhythm: 'rhythm setup' };
const many = (key) => (key === 'patch' ? 'patches' : `${WORD[key]}s`);
const PROTECT = 'Memory Protect must be off';
function slots(key, label, more) {
  return {
    label, banks: BANKS, count: U.COUNT[key], slotLabel: PLACE[key], needs: 'reply', storeNeeds: 'sysex', namesOnOpen: (b) => !b && key !== 'userset' && key !== 'rhythm',
    ...(key === 'userset' || key === 'rhythm' ? {} : { name: U.getName, fetchName: async (api, b, i) => U.getName(await readPlace(api, key, b, i, U.NAME)) }),
    fetch: async (api, b, i) => U.clean(key, await readPlace(api, key, b, i)),
    store: (b, i, ctx, d) => U.write(devOf(ctx), U.placeAddr(key, b, i), U.clean(key, d)),
    storeQuestion: (b, i, ctx) => { const n = ctx?.names?.[key]?.get?.(`${b}:${i}`); return `Replace ${key === 'rhythm' ? 'the rhythm setup' : `${WORD[key]} ${PLACE[key](b, i)}${n ? ` ${n}` : ''}`}${b ? ' on the RAM card' : ''}? ${b ? 'The card must be in and not protected' : PROTECT}.`; },
    stored: async (api, b, i, d) => { const want = U.clean(key, d), got = await readPlace(api, key, b, i); return got.every((v, k) => v === want[k]); },
    ...more,
  };
}
function object(key, page, more) {
  const named = ['performance', 'patch', 'tone'].includes(key);
  return {
    key, page, label: page, size: SIZE[key], init: () => U.init(key, named ? 'INIT' : ''), params: PARAMS[key], cols: 2,
    fetch: (api) => readLive(api, key), sendParam: sendParam(key),
    sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it`, memory: false, build: (d, ctx) => sendMsgs(devOf(ctx), key, d, nOf(key)) },
    receive: (raw, d) => { const x = U.parse(raw); if (!x) return null; let next = null; for (const pc of U.pieces(x.addr, x.data)) if (pc.key === key && (key === 'rhythm' ? !pc.live && !pc.bank : pc.live && pc.n === nOf(key))) { next ??= Uint8Array.from(d); next.set(pc.data, pc.at); } return next; },
    toSyx: (d, ctx) => liveMsgs(devOf(ctx), key, d, nOf(key)),
    fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === key)?.data ?? null,
    ...(named ? { name: U.getName, nameField: { length: U.NAME, chars: U.NAME_CHARS, help: NAME_HELP, get: (d) => U.getName(d), set: (d, t) => U.withName(d, t), send: (d, ctx) => U.write(devOf(ctx), liveAt(key, nOf(key)), d.slice(0, U.NAME)) } } : {}),
    ...more,
  };
}
const FROM = 'the memory the numbers load from';
/** The graph of a filter or amplifier envelope: three times and levels, then the release. */
const envGraph = (tag) => (ps) => { const k = (x) => ps.find((p) => p.key.endsWith(`${tag}${x}`))?.key; return k('T1') ? { times: ['T1', 'T2', 'T3', 'T4'].map(k), levels: [k('L1'), k('L2'), k('L3'), 0], sustain: 2 } : false; };
const ENVELOPES = { [G.fenv]: { envelope: envGraph('f') }, [G.aenv]: { envelope: envGraph('a') }, [G.penv]: { envelope: false }, [G.pitch]: { envelope: false }, [G.tvf]: { envelope: false }, [G.tva]: { envelope: false } };
const performance = object('performance', 'Performance', {
  icon: '\u25a6', autoLoad: true, namesFrom: ['patch'], groupInfo: { [G.chorus]: { envelope: false }, [G.reverb]: { envelope: false } },
  sections: [{ key: 'common', label: 'Common' }, ...PARTS.map((p) => ({ key: `part${p}`, label: `Part ${p + 1}` })), { key: 'rhythm', label: 'Rhythm part' }, { key: 'ctrl', label: 'Controllers' }, { key: 'fx', label: 'Effects' }, ...SLOTS.map((s, z) => ({ key: `zone${z}`, label: `MIDI OUT ${s}` }))], sectionLabel: 'Section',
  target: { label: 'Patches from', title: `The memory the ${NAME} chose this performance from: a part's patch and its tones are loaded from there`, value: () => String(stateOf(shown).bank), options: (ctx) => { shown = ctx; return BANKS.map(([v, l]) => [String(v), l]); }, set: (v) => { stateOf(shown).bank = Number(v) ? 1 : 0; } },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 6, section: (i) => (i < 5 ? `part${i}` : 'rhythm'), partLabel: (i) => (i < 5 ? `Part ${i + 1}` : 'Rhythm'),
    columns: [{ label: 'Channel', params: ['RX Channel'], role: 'channel' }, { label: 'Plays', params: ['Patch'], role: 'patch' }, { label: 'Level', params: ['Output Level'] }, { label: 'Keys', params: ['Zone Low', 'Zone High'] }, { label: 'Effect', params: ['Effect'] }, { label: 'Priority', params: ['Priority'] }],
    on: (i, d) => readParam(d, byKey('performance', i < 5 ? `p${i}_ch` : 'r_ch')) < 16,
    note: 'Parts on the same channel play together. The rhythm part plays the rhythm setup.',
  },
  linkedParts: { object: 'patch', target: (role) => { const n = Number(/\d/.exec(String(role))?.[0]) - 1; return PARTS.includes(n) ? String(n) : null; } },
  note: `Five patches by their numbers, and the rhythm part. Changes are heard at once and stay out of the memory until you store them. A part's new patch is read from ${FROM} and sent.`,
  slots: slots('performance', 'Performances', { play: (api, b, i) => play(api, 'performance', b, i) }),
  toCommon: TR.performanceToCommon, fromCommon: TR.performanceFromCommon,
});
const patch = object('patch', 'Patch', {
  icon: '\u25c6', namesFrom: ['tone'],
  sections: [{ key: 'common', label: 'Common' }, { key: 'lower', label: 'Lower' }, { key: 'upper', label: 'Upper' }, ...SLOTS.map((s, i) => ({ key: `tone${i}`, label: `Tone ${s}` }))], sectionLabel: 'Section',
  target: { label: 'Edit', title: 'The part whose patch this page shows and changes', value: () => String(part), options: () => PARTS.map((p) => [String(p), `Patch of part ${p + 1}`]), set: (v) => { part = Number(v) || 0; } },
  note: `Four tones by their numbers, two for each side of the keyboard. Store it to keep it: a performance holds only the numbers of its patches. A new tone is read from ${FROM} (Performance page) and sent.`,
  slots: slots('patch', 'Patches', { play: (api, b, i) => play(api, 'patch', b, i) }),
  toCommon: TR.patchToCommon, fromCommon: TR.patchFromCommon,
});
const TONES = PARTS.flatMap((p) => SLOTS.map((s, i) => [String(4 * p + i), `Part ${p + 1} tone ${s}`]));
const oneTone = object('tone', 'Tone', {
  icon: '\u223f', groupInfo: ENVELOPES, layout: [G.wave, G.dlm, G.pitch, G.penv, G.tvf, G.fenv, G.tva, G.aenv, G.lfo].map((group) => ({ group })),
  target: { label: 'Edit', title: 'The tone this page shows and changes: one of the four of a part\'s patch', value: () => String(tone), options: () => TONES, set: (v) => { tone = Number(v) || 0; } },
  note: 'An original tone with its filter, amplifier and LFO. Store it to keep it: a patch holds only the numbers of its tones.',
  slots: slots('tone', 'Tones', { play: (api, b, i) => play(api, 'tone', b, i) }),
  toCommon: TR.toneToCommon, fromCommon: TR.toneFromCommon,
});
const rhythm = object('rhythm', 'Rhythm setup', {
  icon: '\u25cf', groupInfo: ENVELOPES, sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: U.KEYS }, (_, k) => ({ key: `k${k}`, label: `${U.keyName(U.FIRST_KEY + k)} (${U.FIRST_KEY + k})` }))], sectionLabel: 'Key',
  note: `A sound for each key from E1 to G7. The ${NAME} keeps one rhythm setup, in its internal memory: every change here is written there at once. ${PROTECT}.`,
  sendAll: { label: 'Write', title: `Replace the rhythm setup in the internal memory of the ${NAME}. ${PROTECT}`, memory: true, build: (d, ctx) => liveMsgs(devOf(ctx), 'rhythm', d) },
  slots: { ...slots('rhythm', 'Copy on the RAM card', {}), banks: [BANKS[1]] },
  toCommon: TR.rhythmToCommon, fromCommon: TR.rhythmFromCommon,
});
const userset = object('userset', 'User set', {
  icon: '\u2605', mainlib: false, namesFrom: ['performance'],
  note: 'The five performances on F1 to F5 of the play screen. Ten sets are kept in the internal memory, ten on the RAM card.',
  slots: slots('userset', 'User sets', { play: (api, b, i) => play(api, 'userset', b, i) }),
});
const system = object('system', 'Setup', {
  icon: '\u2699', autoLoad: true, fetch: readSetup, mainlib: false,
  sections: [{ key: 'setup', label: 'Setup' }, { key: 'names', label: 'Channel names' }], sectionLabel: 'Section',
  nameField: Array.from({ length: 16 }, (_, ch) => ({
    label: `Channel ${ch + 1}`, section: 'names', card: 'Names of the MIDI OUT channels', length: U.NAME, chars: U.NAME_CHARS, help: NAME_HELP,
    get: (d) => U.getName(d, U.CH_NAME(ch)), set: (d, t) => U.withName(d, t, U.CH_NAME(ch)), send: (d, ctx) => U.write(devOf(ctx), U.CH_NAME(ch), d.slice(U.CH_NAME(ch), U.CH_NAME(ch) + U.NAME)),
  })),
  note: `The ${NAME} keeps every change here at once. ${PROTECT}. Unit Number and Exclusive Rx are set on its panel only.`,
  sendAll: { label: 'Send', title: `Replace the setup and the channel names of the ${NAME}. ${PROTECT}`, memory: true, build: (d, ctx) => setupMsgs(devOf(ctx), U.clean('system', d)) },
});

// ------------------------------------------------------------------ files, dumps, monitor text
const LIVE_LABEL = { system: () => 'Setup', userset: () => 'User set in use', performance: () => 'Performance being played', patch: (n) => `Patch of part ${n + 1}`, tone: (n) => `Tone ${SLOTS[n & 3]} of part ${(n >> 2) + 1}` };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const placeText = (w) => (w.key === 'rhythm' ? `Rhythm setup${w.bank ? ', RAM card' : ''}` : `${cap(WORD[w.key])} ${PLACE[w.key](w.bank, w.n)}${w.bank && w.key !== 'performance' && w.key !== 'userset' ? ', RAM card' : ''}`);
const idOf = (w) => (w.live ? `${w.key}-${w.n}` : `${w.key}-${w.bank}-${w.n}`);
const addrOf = (w) => (w.live ? U.liveAddr(w.key, w.n) : U.placeAddr(w.key, w.bank, w.n));
function libraryItems(msgs) {
  const xs = msgs.map((m) => U.parse(m)), all = new Map();
  xs.forEach((x, k) => {
    if (!x) return;
    for (const pc of U.pieces(x.addr, x.data)) {
      const id = idOf(pc); let e = all.get(id);
      if (!e) all.set(id, e = { w: pc, data: new Uint8Array(SIZE[pc.key]), seen: new Uint8Array(SIZE[pc.key]), from: new Set(), dev: x.dev });
      if (!e.from.size && pc.key === 'system') for (const k of FIXED) { e.data[k] = U.init('system')[k]; e.seen[k] = 1; } // a setup of ours goes without the two
      e.data.set(pc.data, pc.at); e.seen.fill(1, pc.at, pc.at + pc.data.length); e.from.add(k);
    }
  });
  const out = [], whole = new Set(), partial = new Set();
  for (const [id, e] of all) {
    if (!e.seen.every(Boolean)) { for (const k of e.from) partial.add(k); continue; }
    const d = U.clean(e.w.key, e.data), named = ['performance', 'patch', 'tone'].includes(e.w.key);
    for (const k of e.from) whole.add(k);
    out.push({ key: id, label: e.w.live ? LIVE_LABEL[e.w.key](e.w.n) : placeText(e.w), object: e.w.key, name: named ? U.getName(d) : '', data: d, msgs: (e.w.key === 'system' ? setupMsgs(e.dev, d) : U.write(e.dev, addrOf(e.w), d)).map((m) => Uint8Array.from(m)) });
  }
  // a message is accounted for when every object it touches is there whole
  const rest = msgs.filter((_, k) => !whole.has(k) || partial.has(k));
  if (rest.length) out.push({ key: 'other', label: 'Other messages', object: null, name: '', msgs: rest });
  return out;
}
const areaText = (w) => (w.live ? LIVE_LABEL[w.key](w.n) : placeText(w)).replace(/^./, (c) => c.toLowerCase());
const COMMANDS = { 0x40: 'wants to send', 0x41: 'request', 0x43: 'acknowledge', 0x45: 'end of data', 0x4e: 'communication error', 0x4f: 'rejection' };
function describe(raw) {
  if (!U.isOwn(raw)) return null;
  const dev = ` (unit number ${raw[2] + 1})`, cmd = raw[4];
  if (cmd === 0x11 || cmd === 0x41 || cmd === 0x40) { const w = U.where(U.N3(raw.slice(5, 8))); return `${NAME} ${cmd === 0x40 ? COMMANDS[cmd] : 'request'}: ${w ? areaText(w) : 'outside its memory'}${dev}`; }
  if (COMMANDS[cmd]) return `${NAME} ${COMMANDS[cmd]}${dev}`;
  const x = U.parse(raw);
  if (!x) return `${NAME} message${dev}`;
  const w = U.where(x.addr);
  if (x.data.length === 1) {
    const p = PARAMS[w.key].find((q) => q.offset === w.at), sec = p?.part !== undefined ? ` part ${p.part + 1}` : p?.rkey !== undefined ? ` ${U.keyName(U.FIRST_KEY + p.rkey)}` : '';
    return `${NAME} ${areaText(w)}${sec}: ${p ? `${p.label} ${U.textOf(p, x.data[0])}` : 'a character of the name'}${dev}`;
  }
  return `${NAME} ${areaText(w)}${x.data.length > SIZE[w.key] - w.at ? ' and on' : ''}${dev}`;
}
const usable = (raw) => !!sendable(raw);

// What a complete dump asks for, bank by bank; the RAM card only when the user wants it (without a card the unit shows a message).
const AREAS = [
  { label: 'Setup and channel names', addr: 0, bytes: SIZE.system },
  { label: 'Being played', addr: U.LIVE.userset, bytes: U.MEMORY.rhythm - U.LIVE.userset, entry: 'Being played' },
  ...[0, 1].flatMap((bank) => ['rhythm', 'userset', 'performance', 'patch', 'tone'].map((key) => ({ label: `${key === 'rhythm' ? 'Rhythm setup' : cap(many(key))}, ${bank ? 'RAM card' : 'internal'}`, addr: U.placeAddr(key, bank, 0), bytes: SIZE[key] * U.COUNT[key], bank }))),
];
const ended = (raw) => U.isOwn(raw) && [0x45, 0x4e, 0x4f].includes(raw[4]);
const requests = [], fullDump = [];
for (const a of AREAS) {
  const n = Math.ceil(a.bytes / U.PACKET); let over = false; // the unit's EOD ends a step: the next request waits for it
  requests.push({ label: a.label, bytes: (ctx) => { over = false; return U.ask(devOf(ctx), a.addr, a.bytes); } });
  fullDump.push({
    request: a.label, expect: (got) => over && got.length >= n, timeout: 2500, quiet: 3000, seconds: Math.max(1, Math.round(n * 0.3)),
    accept: (raw) => { const x = raw[4] === 0x42 ? U.parse(raw) : null; return !!x && x.addr >= a.addr && x.addr < a.addr + a.bytes; },
    end: (raw) => { if (!ended(raw)) return false; over = true; return true; },
    ...(a.entry ? { entry: a.entry } : {}), ...(a.bank ? { group: 'RAM card', optional: true, silentOk: true } : {}),
  });
}

// ------------------------------------------------------------------ demo unit: does what the OS does with these messages
function simulate() {
  const mem = new Uint8Array(U.END), st = { mem, noCard: false, protect: false, read: null };
  const put = (key, bank, i, d) => mem.set(d, U.placeAddr(key, bank, i)), get = (key, bank, i) => mem.slice(U.placeAddr(key, bank, i), U.placeAddr(key, bank, i) + SIZE[key]);
  const setIn = (key, d, k, v) => writeParam(d, byKey(key, k), v);
  for (const bank of [0, 1]) {
    for (let i = 0; i < 128; i++) { const n = (i + 40 * bank) % U.ORIGINALS.length, g = n >= U.GROUP_START[2] ? 2 : n >= U.GROUP_START[1] ? 1 : 0, d = U.init('tone', U.ORIGINALS[n].slice(0, U.NAME)); d[byKey('tone', 'media').offset] = 64 + g; d[byKey('tone', 'number').offset] = n - U.GROUP_START[g]; setIn('tone', d, 'level', 100); setIn('tone', d, 'cutoff', 127); put('tone', bank, i, d); }
    for (let i = 0; i < 128; i++) { const d = U.init('patch', `Demo ${bank ? 'C' : 'I'}${i + 1}`); for (let s = 0; s < 4; s++) { d[byKey('patch', `t${s}_tone`).offset] = (i + s) % 128; setIn('patch', d, `t${s}_level`, 100); setIn('patch', d, `t${s}_sw`, s < 2 ? 1 : 0); } setIn('patch', d, 'level', 100); put('patch', bank, i, d); }
    for (let i = 0; i < 64; i++) { const d = U.init('performance', `Demo ${i + 1 + 64 * bank}`); for (const p of PARTS) { setIn('performance', d, `p${p}_ch`, p); d[byKey('performance', `p${p}_patch`).offset] = (i * 5 + p) % 128; setIn('performance', d, `p${p}_level`, 100); } setIn('performance', d, 'r_ch', 9); setIn('performance', d, 'r_level', 100); setIn('performance', d, 'rvType', i % 8); setIn('performance', d, 'chType', i % 5); put('performance', bank, i, d); }
    for (let i = 0; i < 10; i++) put('userset', bank, i, Uint8Array.from([0, 1, 2, 3, 4], (x) => (5 * i + x + 64 * bank) % 128));
    const r = U.init('rhythm'); for (let k = 0; k < U.KEYS; k++) { r[byKey('rhythm', `k${k}_media`).offset] = 66; r[byKey('rhythm', `k${k}_number`).offset] = k % 28; setIn('rhythm', r, `k${k}_level`, 100); } put('rhythm', bank, 0, r);
  }
  mem.set(U.init('system'), 0);
  for (let ch = 0; ch < 16; ch++) U.withName(mem, `Channel ${ch + 1}`, U.CH_NAME(ch));
  let from = 0; // the memory the performance being played was chosen from
  const loadPatch = (p, n) => { const pd = get('patch', from, n); mem.set(pd, U.liveAddr('patch', p)); for (let s = 0; s < 4; s++) mem.set(get('tone', from, toneOf(pd, s)), U.liveAddr('tone', 4 * p + s)); };
  /** A performance chosen on the panel. */
  const choose = (bank, i) => { from = bank; const d = get('performance', bank, i); mem.set(d, U.liveAddr('performance')); for (const p of PARTS) loadPatch(p, patchOf(d, p)); };
  mem.set(get('userset', 0, 0), U.liveAddr('userset')); choose(0, 0);
  const dat = (dev, cmd, addr, n) => Uint8Array.from([0xf0, 0x41, dev, U.MODEL[0], cmd, ...U.write(dev, addr, mem.slice(addr, addr + n))[0].slice(5)]);
  const word = (dev, cmd) => Uint8Array.from([0xf0, 0x41, dev, U.MODEL[0], cmd, 0xf7]);
  const next = (dev) => { const r = st.read; if (!r.left) { st.read = r.eod ? null : { ...r, eod: true }; return r.eod ? [] : [word(dev, 0x45)]; } const n = Math.min(U.PACKET, r.left), m = dat(dev, 0x42, r.addr, n); r.addr += n; r.left -= n; return [m]; };
  return {
    state: { ...st, get, put, choose, loadPatch },
    handle(b) {
      if (b[0] !== 0xf0) return null;
      const dev = mem[2] & 31, s = this.state;
      if (!U.isOwn(b) || b[2] !== dev || !mem[3]) return [];
      const cmd = b[4], addr = U.N3(b.slice(5, 8));
      if (cmd === 0x43) return st.read ? next(dev) : [];
      if (cmd === 0x41 || cmd === 0x11) {
        const size = U.N3(b.slice(8, 11));
        if (!size || addr + size > U.END || !U.where(addr)) return cmd === 0x41 ? [word(dev, 0x4f)] : [];
        if (addr >= U.MEMORY.rhythm + U.CARD && s.noCard) return cmd === 0x41 ? [word(dev, 0x4f)] : [];
        if (cmd === 0x11) { const out = []; for (let i = 0; i < size; i += U.PACKET) out.push(dat(dev, 0x12, addr + i, Math.min(U.PACKET, size - i))); return out; }
        st.read = { addr, left: size, eod: false };
        return next(dev);
      }
      const x = cmd === 0x12 ? U.parse(b) : null;
      if (!x) return [];
      for (const pc of U.pieces(x.addr, x.data)) {
        if (!pc.live && (pc.bank ? s.noCard : s.protect)) continue; // the unit shows a message and keeps what it has
        const { min, max } = U.limits(pc.key), base = pc.live ? U.liveAddr(pc.key, pc.n) : U.placeAddr(pc.key, pc.bank, pc.n);
        pc.data.forEach((v, i) => { const k = pc.at + i; mem[base + k] = Math.max(min[k], Math.min(max[k], v)); });
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ pauses
// The time the OS is busy after a data message, for each value it holds (measured with the OS in the emulator, real sounds
// in the unit: a request right behind the message is answered that much later). A second message of 256 values in that
// time overruns its MIDI buffer of 256 bytes ("MIDI Buffer Full!", "Exclusive Data Error!"). The rhythm setup is slower the
// further into it a message lies. A played tone that gets another original tone (Original Media, Original Tone) is set up
// again: 205 to 305 ms for one tone, up to 365 ms for a message of five.
const BUSY = { system: 0.5, userset: 0.1, performance: 0.85, patch: 0.56, tone: 0.7 };
const SETUP_AGAIN = 280, ORIGINAL = [10, 11]; // ms; where a tone's Original Media and Original Tone lie
const busyMs = (x) => { const ps = U.pieces(x.addr, x.data); return ps.reduce((ms, pc) => ms + pc.data.length * (pc.key === 'rhythm' ? 1.1 + 0.00046 * (pc.at + pc.data.length) : BUSY[pc.key]), ps.some((pc) => pc.live && pc.key === 'tone' && pc.at <= ORIGINAL[1] && pc.at + pc.data.length > ORIGINAL[0]) ? SETUP_AGAIN : 0); };

export default {
  simulate,
  coverage: `Edits everything a ${NAME} performance, the patches of its five parts, their tones, the rhythm setup, the user sets and the setup hold, live. Reads and stores the memory, internal and on a RAM card. Names of the 119 original tones. Checked with its own OS (1.19, 1.16, 1.14 and 1.12) in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x41], model: U.MODEL, deviceIdDefault: 16 },
  identity: false,
  unitSetup: [
    { name: 'Exclusive Rx', value: 'On', where: SETUP_MENU, required: true, need: 'everything this editor does.', more: 'The Unit Number on the same page is the SysEx device ID. The editor finds it by itself.' },
    { name: 'Memory Protect', value: 'Off', where: 'the Memory Protect switch', need: 'storing, the Rhythm setup page and the Setup page.', more: `On, the ${NAME} shows "Internal Memory Protect On!" and waits for EXIT.` },
    { name: 'Protect switch of the RAM card', value: 'Off', where: 'on the card', need: 'storing on the card.' },
  ],
  /** The unit's own transfers wait for a word after every message: a read of ours, or a bulk dump started on its panel. */
  answer: (raw) => (U.isOwn(raw) && [0x40, 0x42, 0x45].includes(raw[4]) ? U.ACK(raw[2]) : null),
  gapAfter: (b) => { const x = U.isOwn(b) && b[4] === 0x12 ? U.parse(b) : null; return x ? Math.max(Math.ceil(15 + 1.5 * busyMs(x)), reached(x).length ? SLID_PAUSE : 0) : 0; },
  isOwn: U.isOwn, recognise: usable, describe, libraryItems, requests, fullDump,
  isRequest: (raw) => U.isOwn(raw) && (raw[4] === 0x11 || raw[4] === 0x41),
  skipOnSend: (raw) => {
    if (!U.isOwn(raw) || sendable(raw)) return null;
    if (raw[4] === 0x11 || raw[4] === 0x41) return 'request';
    if (raw[4] !== 0x12 && raw[4] !== 0x42) return 'word of a transfer';
    return U.parse(raw) ? `Unit Number or Exclusive Rx (set on the ${NAME})` : `not a ${NAME} setting`;
  },
  /** As a plain data message for this unit's Unit Number (a dump holds the handshake's messages); its Unit Number and Exclusive Rx stay. */
  rewriteOnSend: (raw, ctx) => { const x = sendable(raw); return x ? twice(devOf(ctx), rewritten(x, devOf(ctx))) : null; },
  sendQuestion: (msgs) => {
    const n = {};
    for (const x of msgs.map((m) => U.parse(m))) if (x) for (const pc of U.pieces(x.addr, x.data)) if (!pc.live) (n[pc.key] ??= new Set()).add(`${pc.bank}:${pc.n}`);
    const all = Object.entries(n);
    return all.reduce((c, [, s]) => c + s.size, 0) > 1 ? `This replaces ${all.map(([k, s]) => (k === 'rhythm' ? 'the rhythm setup' : `${s.size} ${s.size > 1 ? many(k) : WORD[k]}`)).join(', ')} in the memory of the ${NAME}. ${PROTECT}.` : null;
  },
  objects: [performance, patch, oneTone, rhythm, userset, system],
  midiNotes: [
    'A part plays the notes of its RX Channel, the rhythm part those of its own.',
    'Program changes on the Control Channel (Setup page) choose performances: 1-64 internal, 65-128 RAM card. Only on a play screen, and not while a part of the performance receives on that channel.',
    'Program changes on a part\'s RX Channel choose its patch when its Program Change Rx is On.',
    'Controllers and aftertouch do what the Controllers section of the performance gives them.',
  ],
  _test: { ask, readSetup, readPlace, stateOf, setupMsgs, liveMsgs, busyMs, reached, twice, setPart: (n) => { part = n; }, setTone: (n) => { tone = n; } },
};
