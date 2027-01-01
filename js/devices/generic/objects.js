// Device objects (patches, performances, settings) shared by the object editor and the
// connect-time loader: reading an object, sending messages, and slot (memory) names.
//
// Slot definitions may add, besides fetch/recall/store (see views/editor.js):
//   names(bank) -> [name...] | null      names known without asking the device (e.g. presets)
//   fetchName(api, bank, i) -> name      a quick name-only read. Required where fetch also plays what it reads (sends it to
//                                        the edit buffer): without it a name read replaces the sound being played
//   scanBank(api, bank, onName)          reads a whole bank's names itself (for banks that
//                                        can only be read by selecting each slot)
//   scanNote: text | (bank) -> text      asked before the names are read: a long read, steps on the unit, or a read that
//                                        switches its sound. Such a bank is never read without the person's wish
//   namesSwitch: true | (bank, ctx) -> bool
//                                        the unit gives these names only for a sound that it plays, so reading them switches
//                                        its sound and unsaved edits are lost, and scanNote does not say so. The page shows
//                                        that in one line and asks first. tests/names-pure.test.js finds a missing one
//   autoNames: [bank...]                 banks whose names are read when the device connects
//   namesOnOpen, bySlot(ctx)             a bank's names read in the background when it is shown (namesjob.js)

import { formDialog, confirmDialog, toast } from '../../core/ui/dom.js';

export const asList = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/**
 * Send one message or a list. SysEx goes through the throttled queue; channel messages go
 * out at once unless SysEx is queued ahead of them, in which case they queue behind it so
 * the order holds (e.g. "switch to patch mode" before "select patch").
 */
/** The capability a message needs over a connection (GenericContext.link). */
export function capabilityOf(b) {
  const s = b[0] & 0xf0;
  if (b[0] === 0xf0) return 'sysex';
  if (s === 0xb0) return [98, 99, 6, 38].includes(b[1]) ? 'nrpn' : 'cc';
  if (s === 0xc0) return 'pc';
  if (s === 0x80 || s === 0x90) return 'notes';
  if (s === 0xa0) return 'poly';
  if (s === 0xd0) return 'pressure';
  if (s === 0xe0) return 'bend';
  return null;
}

/** May the connection carry message b? Poly / channel pressure and pitch bend travel wherever notes do,
 *  unless the link names them itself. */
function linkAllows(g, b) {
  const cap = capabilityOf(b);
  if (!cap) return true;
  const l = g.link;
  if (['poly', 'pressure', 'bend'].includes(cap) && l?.can && !l.can.includes(cap)) return g.can('notes');
  return g.can(cap);
}

export function sendOut(g, out, key) {
  g.recentSent ??= new Map();
  const now = performance.now();
  let list = asList(out).map((bytes) => Uint8Array.from(bytes));
  // a transfer with exclusive use of the port (dumpjob.js startTransfer, e.g. a PLUG-OUT install)
  if (g.job?.exclusive && list.length) {
    if (!g._jobToast || now - g._jobToast > 8000) { g._jobToast = now; toast(`Not sent: ${g.job.title} is running.`, 'warn', 5000); }
    return;
  }
  // messages the connection cannot carry (def.link: e.g. SysEx over DIN) are not sent; say so once a while
  if (g.link) {
    const dropped = list.filter((b) => !linkAllows(g, b));
    if (dropped.length) {
      list = list.filter((b) => linkAllows(g, b));
      if (!g._linkToast || now - g._linkToast > 8000) { g._linkToast = now; toast(`Not sent: ${g.cannot(capabilityOf(dropped[0]))}`, 'warn', 6000); }
    }
  }
  // several messages make one ordered group when they hold SysEx, or when the queue is busy (else a keyed NRPN's CCs
  // would replace each other in the queue and only its last CC would go)
  // ... or when the unit needs a pause after one of them (def.gapAfter: some units hold one controller at a time)
  const pauseOf = (b) => { try { return Number(g.client.ownPause?.(b)) || 0; } catch { return 0; } };
  const ordered = list.length > 1 && (!!g.client.pending || list.some((b) => b[0] === 0xf0 || pauseOf(b) > 0));
  // a keyed change of one message replaces its older queued one (opts.key); a keyed change of several messages is one
  // group whose older messages still queued go when the new first one arrives (opts.group), so a knob turned fast is
  // sent at its latest value and in order, never as every step (device-client.js)
  for (const [i, b] of list.entries()) {
    if (b[0] === 0xf0) g.recentSent.set(hex(b), now);
    if (b[0] === 0xf0 || ordered || g.client.pending) {
      const opts = !key ? {} : ordered ? { group: key, first: i === 0 } : { key };
      // a failed send is flagged, and the next good one is told ('send-ok'): a page that shows the failure takes it away
      g.client.send(b, opts).then((r) => { if (g.sendFailed && r?.sent) { g.sendFailed = false; g.emit?.('send-ok'); } },
        (err) => { if (!err?.cancelled) g.sendFailed = true; g.error(err, 'Send'); });
    } else g.client.sendNow(b);
  }
  if (g.recentSent.size > 200) for (const [k, t] of g.recentSent) if (now - t > 3000) g.recentSent.delete(k);
}

/** True when `raw` is an echo of something sent in the last few seconds (MIDI thru, merge). */
export function isEcho(g, raw) {
  const t = g.recentSent?.get(hex(raw));
  return t !== undefined && performance.now() - t < 3000;
}

export async function requestObject(g, bytes, match, decode) {
  const reply = await g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout: g.client.s.timeout + 1500 });
  return decode(reply.raw ?? reply, g.ctx);
}

/** The `api` handed to definition callbacks. */
/**
 * True when the device can be talked to. When it cannot, the person is told once ("Select the MIDI ports on the
 * Connect page first.": the shell adds the button "Open Connect" to such a message) and the answer is false:
 *   if (!needsConnection(g)) return;
 * both: the action needs replies, so both ports. what: what was tried ("Samples"), put before the sentence.
 * A demo device counts as connected. Definitions use this in place of a message of their own.
 */
export function needsConnection(g, { both = false, what = '' } = {}) {
  const demo = !!g?.demo;
  if ((demo || !!g?.connected) && (!both || demo || (!!g?.transport?.input && !!g?.transport?.output))) return true;
  const say = `Select ${both ? 'both MIDI ports' : 'the MIDI ports'} on the Connect page first.`;
  toast(what ? `${what}: ${say[0].toLowerCase()}${say.slice(1)}` : say, 'warn');
  return false;
}

export function objectApi(g, obj, extra = {}) {
  return {
    g, obj,
    needsConnection: (opts) => needsConnection(g, opts),
    get ctx() { return g.ctx; },
    get data() { return g.objectData[obj.key] || obj.init(); },
    send: (out, key) => sendOut(g, out, key),
    request: (bytes, match, decode) => requestObject(g, bytes, match, decode),
    setData: (data) => g.setObjectData(obj.key, data),
    form: formDialog,
    confirm: confirmDialog,
    toast,
    refresh: () => {},
    ...extra,
  };
}

export const canFetch = (obj) => !!(obj.fetch || obj.request);

/** Read an object from the device and store it in g.objectData. */
export async function loadObject(g, obj, api = objectApi(g, obj)) {
  if (g.cannot && !g.can(obj.needs)) throw new Error(g.cannot(obj.needs));
  const data = obj.fetch ? await obj.fetch(api) : await requestObject(g, obj.request(g.ctx), obj.match, obj.decode);
  g.setObjectData(obj.key, data, { fromUnit: true });
  return data;
}

/**
 * A read that the person asked for (Get from device, Try again, Edit on a slot): run() is awaited. While one waits or
 * runs, a read in the background (slot names: readBankNames) sends no further request, so the person's read is the
 * next message to go out. A request of the background read that is already out is not cut short: its reply could
 * come late and be taken for the reply to the person's read.
 */
export async function askedRead(g, run) {
  g.askedReads = (g.askedReads || 0) + 1;
  try { return await run(); } finally {
    g.askedReads--;
    if (!g.askedReads && g.askedWaiters) { const list = g.askedWaiters; g.askedWaiters = null; for (const f of list) f(); }
  }
}
/** Resolves once no read that the person asked for waits or runs. */
export const askedReadsOver = (g) => (g.askedReads ? new Promise((r) => { (g.askedWaiters ??= []).push(r); }) : Promise.resolve());

/** Names known for a bank: static names from the definition, else names read so far. */
export function bankNames(g, obj, bank) {
  const fixed = obj.slots?.names?.(bank, g.ctx);
  if (fixed) return { get: (i) => fixed[i] ?? null, fixed: true };
  const m = g.slotNames[obj.key];
  return { get: (i) => m?.get(`${bank}:${i}`) ?? null, fixed: false };
}

/** True when the names of a bank can be read: its dump, one name at a time, or a slot whose data holds a name (slots.name). */
export const canScan = (obj, bank, ctx) => {
  const s = obj.slots;
  if (!s || s.names?.(bank, ctx)) return false;
  if (s.scannable && !s.scannable(bank, ctx)) return false;
  return !!(s.scanBank || s.fetchName || (s.fetch && s.name));
};

/** True when reading the names of a bank switches the sound of the unit (slots.namesSwitch). */
export const namesSwitch = (obj, bank, ctx) => { const x = obj?.slots?.namesSwitch; return !!(typeof x === 'function' ? x(bank, ctx) : x); };
export const NAMES_SWITCH = 'Read names switches the sound of the unit. Unsaved edits there are lost.';
/** The question before the names of a bank are read, or null: such a bank is read only when the person asks for it. */
export const namesQuestion = (obj, bank, ctx) => { const x = obj?.slots?.scanNote; return (typeof x === 'function' ? x(bank, ctx) : x) || (namesSwitch(obj, bank, ctx) ? NAMES_SWITCH : null); };

/**
 * Read every name in a bank: the bank's dump (slots.scanBank), else one slot at a time, so other messages can go in
 * between. bySlot: one slot at a time with fetchName even when the bank has a dump (namesjob.js: a slow link);
 * skip(i): a slot not to read again; onName(i, name) after each name.
 */
export async function readBankNames(g, obj, bank, { onProgress, shouldStop: should, bySlot = false, skip = null, onName = null } = {}) {
  const s = obj.slots;
  if (g.cannot && !g.can(s.needs ?? obj.needs)) throw new Error(g.cannot(s.needs ?? obj.needs));
  // Panic (shell/app.js -> GenericContext.stopOperations) stops a name read too
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const shouldStop = () => !!should?.() || !!g.stoppedSince?.(t0);
  const api = objectApi(g, obj);
  const count = typeof s.count === 'function' ? s.count(bank, g.ctx) : s.count;
  // a read that the person asked for goes first (askedRead): no request of this read is sent while one waits or runs
  const giveWay = async () => { while (g.askedReads) await askedReadsOver(g); };
  if (s.scanBank && !(bySlot && s.fetchName)) {
    if (g.askedReads) { await giveWay(); if (shouldStop()) return; }
    await s.scanBank(api, bank, (i, name) => { g.setSlotName(obj.key, bank, i, name); onName?.(i, name); onProgress?.(i + 1, count); }, shouldStop);
    return;
  }
  for (let i = 0; i < count; i++) {
    if (shouldStop?.()) break;
    if (skip?.(i)) continue;
    if (g.askedReads) { await giveWay(); if (shouldStop()) break; }
    const name = s.fetchName ? await s.fetchName(api, bank, i) : s.name?.(await s.fetch(api, bank, i)) ?? '';
    g.setSlotName(obj.key, bank, i, name);
    onName?.(i, name);
    onProgress?.(i + 1, count);
  }
}
