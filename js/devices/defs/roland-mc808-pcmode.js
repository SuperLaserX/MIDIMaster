// Storing into the MC-808's user memories over MIDI. No manual names it: it was found in the unit's own OS 1.03 (docs/devices/roland-mc808.md).
//   DT1 0F 00 7F 00 = 1   the unit goes to its page "<< PC Mode >>": the sequencer stops, user memories take writes. It answers 0F 00 7F 01 = 1
//   DT1 to 30 / 40 / 60 / 70   writes to user patches, rhythm sets, arpeggios and chords count at once
//   DT1 0F 00 10 01 = 1   the unit saves all user memories and its system settings; it answers nothing until that is done
//   DT1 0F 00 7F 00 = 0   back to the page before; writes are refused again. It answers 0F 00 7F 01 = 0
// While the page is open the unit's buttons do nothing, except [EXIT]. So it is always closed again: after every send, and by a watch
// when a send breaks off or the connection comes back.

import { dt1, rq1, parseDt1, addrToInt } from '../../core/midi/roland.js';
import { startTransfer } from '../generic/dumpjob.js';

export const SAVE = [0x0f, 0x00, 0x10, 0x01], PC_MODE = [0x0f, 0x00, 0x7f, 0x00], PC_ANSWER = [0x0f, 0x00, 0x7f, 0x01];
const SAVE_MS = 60000; // the longest a save may take (its time on a unit is not known)
const IDLE_MS = 20000; // the page is open and nothing was sent for so long: a send broke off
const PLURAL = { patch: 'patches', rhythm: 'rhythm sets', arp: 'arpeggios', chord: 'chords' };
const LEAVE = 'If it still shows "PC Mode", press [EXIT] on it, then [ENTER].';

/** io: { N: name, MODEL, read(api, address, size, opts), fetchMemory(api, kind, i), memoryAt(address) -> {object, base} | null, usedBytes(kind) -> offsets that
 *   mean something, parts(kind), isUser(raw), LABEL,
 *   fetchAt(api, where), writeAt(ctx, where, data) -> messages, nameOf(where, data) } (where: memoryAt's answer, with key and label) */
export function pcMode(io) {
  const { N, MODEL } = io;
  const same = (a, b) => a.every((x, i) => x === b[i]);
  const command = (raw) => { const p = parseDt1(Uint8Array.from(raw), MODEL); return p?.ok && p.addr[0] === 0x0f ? p : null; };
  const answers = (raw) => { const p = command(raw); return p && same(PC_ANSWER, p.addr) ? p.data[0] : null; };
  const save = (ctx) => dt1(MODEL, ctx.deviceId, SAVE, [1]);
  const page = (ctx, on) => dt1(MODEL, ctx.deviceId, PC_MODE, [on ? 1 : 0]);
  const keep = (ctx, msgs) => [page(ctx, true), ...msgs, save(ctx), page(ctx, false)];

  // ------------------------------------------------------------------ the page never stays open
  const watch = { g: null, open: false, timer: null };
  function arm() {
    clearTimeout(watch.timer);
    watch.timer = null;
    if (!watch.open || !watch.g) return;
    watch.timer = setTimeout(() => {
      const g = watch.g;
      if (!watch.open || !g || g.destroyed) return;
      if (!g.connected || g.client.pending) { arm(); return; }
      g.client.send(Uint8Array.from(page(g.ctx, false))).catch(() => arm());
    }, watch.idle ?? IDLE_MS);
    watch.timer?.unref?.();
  }
  /** Every message on its way out (def.gapAfter): the pause after it; the page's state is followed here. */
  function gapAfter(raw) {
    const p = command(raw);
    if (p && same(PC_MODE, p.addr)) watch.open = p.data[0] > 0;
    if (watch.open || watch.timer) arm();
    if (!p) return 0;
    return same(PC_MODE, p.addr) ? 1000 : same(SAVE, p.addr) ? 1500 : 0; // the page is taken by the unit's screen loop (about 50 ms)
  }
  /** On connecting: a page left open by a send that lost its connection is closed. */
  async function closeLeft(api) {
    watch.g = api.g;
    const v = await io.read(api, addrToInt(PC_MODE), 1, { timeout: 1200, retries: 0 }).catch(() => null);
    if (!v?.[0]) return false;
    api.send([page(api.ctx, false)]);
    return true;
  }

  /** The names of a bank (RQ1 0F 00 03 02 patches, 0F 00 04 02 rhythm sets; size: 00, bank, first, how many), 64 at a time; an empty record ends each answer. */
  async function bankNames(api, kind, b) {
    const at = [0x0f, 0, kind === 'patch' ? 3 : 4, 2], names = [];
    const row = (raw) => { const p = command(raw); return p && same(at, p.addr) && p.data.length === 17 ? p.data : null; };
    for (let from = 0; from < b.count; from += 64) {
      const n = Math.min(64, b.count - from);
      const r = await api.g.client.request(Uint8Array.from(rq1(MODEL, api.ctx.deviceId, at, addrToInt([0, b.lsb, from, n]))), {
        collect: (_m, raw) => { const d = row(raw); if (!d?.[0]) return false; names[d[2]] = String.fromCharCode(...d.slice(5)); return true; },
        match: (_m, raw) => row(raw)?.[0] === 0, timeout: 4000, quiet: 1500, resolveOnQuiet: true,
      });
      if (!r?.messages?.length) break;
    }
    return names;
  }

  // ------------------------------------------------------------------ a copy of what a write replaces (def.beforeWrite, generic/beforewrite.js)
  const MANY = 256; // memories: above that a complete dump is the copy (sendQuestion's dumpFirst)
  const copies = new WeakMap(); // g -> { list: the replaced memories, newest last, saved: keys that have an entry in the Branch Library }
  const copiesOf = (g) => { if (!copies.has(g)) copies.set(g, { list: [], saved: new Set() }); return copies.get(g); };
  /** The user memories that these messages write into. */
  function replaced(msgs) {
    const all = new Map();
    for (const m of msgs) if (io.isUser(m)) { const w = io.memoryAt(addrToInt(parseDt1(Uint8Array.from(m), MODEL).addr)); if (w) all.set(w.key, w); }
    return [...all.values()];
  }
  const shown = ({ w, d }) => { const n = io.nameOf(w, d); return n ? `${w.label} "${n}"` : w.label; };
  async function beforeWrite(api, msgs, { dumpAsked = false } = {}) {
    const { g } = api, all = replaced(msgs);
    if (!all.length || (dumpAsked && all.length > MANY)) return true;
    const kept = [];
    let ok = null;
    while (ok === null) {
      // in the status line, with its Stop; only reads: stopped or failed, the unit is as it was
      const r = await startTransfer(g, {
        title: `Copying ${all.length === 1 ? all[0].label : `${all.length} memories`} first`, direction: 'read', exclusive: false, hold: false, done: () => null, stopped: `${N}: stopped. Nothing was written.`,
        run: async (io2) => {
          while (kept.length < all.length) {
            if (io2.signal.aborted) throw new Error('Stopped.');
            io2.progress(kept.length, all.length, all[kept.length].label);
            try { kept.push({ w: all[kept.length], d: await io.fetchAt(api, all[kept.length]) }); } catch (err) { if (err?.cancelled) throw err; return { failed: err?.message || String(err) }; }
          }
          if (io2.signal.aborted) throw new Error('Stopped.');
          return { failed: '' };
        },
      });
      if (!r) return false; // stopped
      if (!r.failed) ok = true;
      else if (!(await api.confirm('No copy yet', `${all[kept.length].label} could not be read: ${r.failed} Nothing was written.`, 'Read again'))) {
        const left = all.length - kept.length;
        ok = !!(await api.confirm('Store without a copy?', `The editor has no copy of ${left === 1 ? all[kept.length].label : `${left} memories`}. What is there will be lost.`, 'Store without a copy'));
      }
    }
    if (ok && kept.length) await keepCopy(api, kept);
    return ok;
  }
  /** The first copy of a memory in a session goes to the Branch Library; every copy is there for "Put back". */
  async function keepCopy(api, kept) {
    const { g } = api, mine = copiesOf(g), fresh = kept.filter((k) => !mine.saved.has(k.w.key));
    mine.list.push(kept);
    if (mine.list.length > 20) mine.list.shift();
    if (!fresh.length) return;
    const name = fresh.length === 1 ? `Backup of ${shown(fresh[0])} before a store` : `Backup of ${fresh.length} memories before a store`;
    try {
      await g.host.library.put({ device: g.entry.id, name, bytes: Uint8Array.from(fresh.flatMap((k) => io.writeAt(api.ctx, k.w, k.d)).flatMap((m) => Array.from(m))), kind: 'sysex',
        notes: `${N}, ${new Date().toLocaleString()}: what the unit held before it was replaced. Send it to put it back.` });
      for (const k of fresh) mine.saved.add(k.w.key);
      g.emit('library');
    } catch (err) { g.error(err, 'Keeping a copy in the Branch Library'); }
  }
  /** Sends the copy of the last write back; what is there now is copied first, so Put back again undoes it. */
  async function putBack(api) {
    const mine = copiesOf(api.g), last = mine.list.at(-1);
    if (!last) { api.toast('Nothing was replaced from here since you opened this page.', 'info'); return false; }
    const what = last.length === 1 ? shown(last[0]) : `${last.length} memories`;
    if (!(await api.confirm('Put back', `Stores ${what} again, as before the last store. ${WHAT}`, 'Put back'))) return false;
    const msgs = keep(api.ctx, last.flatMap((k) => io.writeAt(api.ctx, k.w, k.d)));
    if (!(await beforeWrite(api, msgs))) return false;
    for (const m of msgs) await api.g.client.send(Uint8Array.from(m), { gapAfter: (m.length / 3125) * 1000 });
    const back = await afterSend(api, msgs, false);
    if (back.lost.length || back.unread.length) { api.toast(`Not sure that ${what} is back: ${[...back.lost, ...back.unread].join(', ')} did not read back the same.`, 'warn', 10000); return false; }
    mine.list.splice(mine.list.indexOf(last), 1);
    api.toast(`${what} is back.`, 'good');
    return true;
  }
  const PUT_BACK = { label: 'Put back', title: 'Stores again what the last store or send replaced' };
  const offer = (api) => { if (copiesOf(api.g).list.length) api.toast('The editor has a copy of what this replaced.', 'info', 10000, { actions: [{ ...PUT_BACK, run: () => putBack(api) }] }); };

  // ------------------------------------------------------------------ was it kept?
  // A write the unit refuses gets no answer: the memory is read back, as soon as the unit answers again.
  const finished = (api) => io.read(api, addrToInt(PC_MODE), 1, { timeout: SAVE_MS, retries: 0 });
  let told = 0;
  const tell = (api) => { if (Date.now() - told > 5000) { told = Date.now(); api.toast?.(`The ${N} did not take it. ${LEAVE} Then try again.`, 'warn', 12000); } return false; };
  async function stored(api, kind, i, data) {
    await finished(api);
    const got = await io.fetchMemory(api, kind, i);
    if (!io.usedBytes(kind).every((k) => got[k] === data[k])) return tell(api);
    offer(api);
    return true;
  }
  /** After many stores or a dump: the first and the last write of each kind, read back. */
  async function afterSend(api, msgs, offered = true) {
    const writes = msgs.filter((m) => io.isUser(m)).map((m) => parseDt1(Uint8Array.from(m), MODEL)), lost = [], unread = [];
    if (!writes.length) return { lost, unread };
    try { await finished(api); } catch { return { lost, unread: ['the user memories'] }; }
    const byKind = new Map();
    for (const p of writes) { const w = io.memoryAt(addrToInt(p.addr)); if (w) byKind.set(w.object, [...(byKind.get(w.object) ?? []), { p, w }]); }
    for (const [kind, list] of byKind) {
      const used = new Set(io.usedBytes(kind)), what = `user ${PLURAL[kind]}`, parts = io.parts(kind);
      for (const { p, w } of new Set([list[0], list.at(-1)])) {
        const a = addrToInt(p.addr), got = await io.read(api, a, p.data.length).catch(() => null);
        if (!got) { if (!unread.includes(what)) unread.push(what); continue; }
        const at = (i) => { const k = a + i - w.base; const q = parts.find((x) => k >= x.address - parts[0].address && k < x.address - parts[0].address + x.size); return q ? q.offset + k - (q.address - parts[0].address) : -1; };
        if (Array.from(p.data).some((v, i) => used.has(at(i)) && got[i] !== v) && !lost.includes(what)) lost.push(what);
      }
    }
    if (lost.length) tell(api); else if (offered) offer(api);
    return { lost, unread };
  }

  /** The Branch Library waits for the unit's own answers: the page is open, the save is done and the page is closed. */
  function awaitOnSend(raw) {
    const p = command(raw);
    if (!p || !same(PC_MODE, p.addr)) return null;
    const on = p.data[0] ? 1 : 0;
    return { answer: (r) => answers(r) !== null, ok: (r) => answers(r) === on, timeout: on ? 5000 : SAVE_MS };
  }

  // ------------------------------------------------------------------ questions
  const WHAT = `The ${N} stops playing and switches Soft Through and Remote Kbd Switch off while it stores; both come back. It also saves its System settings, so Remote Kbd Switch is OFF after the next power on. Patch Protect does not stop this.`;
  const MORE = `This function is not in the manual. It was read from the unit's own OS 1.03 and checked in an emulator, not on a real ${N}. Remote Kbd Switch cannot be set over MIDI: set it again on the unit if you use it. Do not switch the unit off while it stores. ${LEAVE}`;
  const storeQuestion = (label) => `Store into ${label}? The editor first keeps a copy of what is there. ${WHAT} The manual does not name this function and it was not checked on a real ${N}.`;
  function sendQuestion(msgs) {
    const n = replaced(msgs).length;
    if (!n) return null;
    const copy = n > MANY ? `Make a complete dump first: the editor makes no copy of ${n} memories by itself.` : 'The editor first keeps a copy of what is there.';
    return { title: 'Write user memories', text: `This replaces ${n === 1 ? 'a user memory' : `${n} user memories`} of the ${N}. ${copy} ${WHAT}`, more: MORE, ok: n > MANY ? 'Write without a dump' : 'Write', dumpFirst: n > 1 };
  }

  // ------------------------------------------------------------------ actions of the System page
  const asks = (api, msg, on, timeout) => api.g.client.request(Uint8Array.from(msg), { match: (_m, raw) => !!raw && answers(raw) === on, timeout });
  async function saveAll(api) {
    if (!(await api.confirm('Save on the unit', `${WHAT} The user memories are saved as they are. ${MORE}`, 'Save'))) return false;
    try { await asks(api, page(api.ctx, true), 1, 5000); } catch { api.send([page(api.ctx, false)]); return tell(api); }
    api.send([save(api.ctx)]);
    try { await asks(api, page(api.ctx, false), 0, SAVE_MS); } catch { api.toast(`The ${N} did not say that it is ready. ${LEAVE}`, 'warn', 12000); return false; }
    api.toast(`The ${N} saved its settings and memories.`, 'good');
    return true;
  }
  async function leave(api) {
    const closed = await closeLeft(api);
    api.toast(closed ? `PC Mode is closed. ${LEAVE}` : `The ${N} is not in PC Mode.`, 'info', 8000);
    return closed;
  }
  const actions = [
    { ...PUT_BACK, run: putBack },
    { label: 'Save on the unit', title: 'Keeps the system settings and all user memories after power off', run: saveAll },
    { label: 'Close PC Mode', title: 'If the unit still shows "PC Mode" after a store', run: leave },
  ];

  return { keep, bankNames, beforeWrite, putBack, copiesOf, gapAfter, stored, afterSend, awaitOnSend, storeQuestion, sendQuestion, actions, connectTask: { label: 'Checking PC Mode', run: closeLeft }, watch, answers };
}
