// Storing into the user memories of a Roland unit whose OS writes its whole user memory for it: the question that names the risk, a copy first, one
// stream while the port is held, a notice that stays for the longest time the flash can need, the read-back, "Put back".
// Used by roland-jdxi-store.js, roland-jupiter80-store.js and roland-gaia.js, which hold what their OS does, the times and the texts.

import { dt1, rq1, parseDt1, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { h, dialog } from '../../core/ui/dom.js';
import { startTransfer, startCompleteDump } from '../generic/dumpjob.js';
import { fullDumpSteps } from '../generic/fulldump.js';

/** The dialog that a body was put into. */
const boxOf = (el) => { let e = el; while (e && !/^wa-dialog$/i.test(e.tagName ?? '')) e = e.parentNode; return e; };
const within = (el, test) => { for (const c of el?.childNodes ?? []) { const f = test(c) ? c : within(c, test); if (f) return f; } return null; };

export const PIECE = 100; // data bytes in a message at most: 36 ms on a MIDI cable, well inside the 98 ms
const REST_MS = 10; // between two messages
const PAUSE_MS = 40; // a message later than this after its time: the unit may have started its rewrite before the end
const GIVE_UP_S = 240; // no steady answer after so long
const STEADY = 8; // answers in a row that mean "the unit is back"
// The unit answers nothing while it writes. So answers count before the longest time is over only after a silence was seen: this many requests without
// an answer, one after the other. An answer from before the start of the rewrite can never count.
const SILENT = 3;
const AHEAD_MS = 120000; // messages are given to the port with their times: a page in the background is slow
const BYTES_S = 3125;
const NO_POWER = 'Keep the power on.';
const clock = (ms) => { const s = Math.ceil(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`; };

/** io: { N, MODEL, isUser(address), place(address) -> {object, base, key, label, user}, blocks(kind) -> [{at, size, starts: offsets where a value starts}],
 *   nameOf(kind, bytes), nameLength(kind),
 *   writeS: the longest time the unit can need, calmS: for a unit whose rewrite can be too short to be noticed: answers for so long without a gap mean that it is over, startMs: after so long the rewrite has started, more, risk, safe, backup: texts of the question, isBackup(step of the full dump),
 *   note(memories): one more line of the question, programs(ctx), now(api, i): for "Store all that plays now",
 *   mode: { save, open, close }: messages (ctx) for a unit that keeps stored sounds only after save; open, close: when it takes them only in between } */
export function userStore(io, times = {}) {
  const { N, MODEL, mode } = io;
  const T = { write: io.writeS * 1000, open: 500, step: 250, giveUp: GIVE_UP_S * 1000, start: io.startMs, ask: 1000, earliest: 10000, calm: (io.calmS ?? Infinity) * 1000, drain: 600, now: () => performance.now(), sleep: (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms))), ...times };
  const raw8 = (m) => Uint8Array.from(m);
  const userPart = (m) => { const p = m[0] === 0xf0 && m[1] === 0x41 && m[3 + MODEL.length] === 0x12 ? parseDt1(raw8(m), MODEL) : null; return p?.ok && io.isUser(addrToInt(p.addr)) ? { a: addrToInt(p.addr), data: Array.from(p.data) } : null; };
  /** Does a write lie inside one block of one memory? */
  const fits = (a, n) => { const w = io.place(a); return !!w?.user && io.blocks(w.object).some((b) => a - w.base >= b.at && a - w.base + n <= b.at + b.size); };
  /** Writes in pieces: never a value cut in two. */
  function pieces(writes) {
    const out = [];
    for (const { a, data } of writes) {
      const w = io.place(a), b = io.blocks(w.object).find((x) => a - w.base >= x.at && a - w.base < x.at + x.size), from = a - w.base - b.at;
      for (let i = 0; i < data.length;) {
        let n = Math.min(PIECE, data.length - i);
        if (i + n < data.length) while (n > 1 && !b.starts.has(from + i + n)) n--;
        out.push({ a: a + i, data: data.slice(i, i + n), w });
        i += n;
      }
    }
    return out;
  }
  const message = (ctx, p) => dt1(MODEL, ctx.deviceId, intToAddr(p.a), p.data);
  /** A whole memory as writes, block by block. */
  const writesOf = (w, d) => io.blocks(w.object).map((b) => ({ a: w.base + b.at, data: Array.from(d.slice(b.from, b.from + b.size)) }));
  const memories = (writes) => [...new Map(writes.map((x) => { const w = io.place(x.a); return [w.key, w]; })).values()];
  const listed = (ws) => (ws.length < 4 ? ws.map((w) => w.label).join(', ') : `${ws.length} memories (${ws[0].label} to ${ws.at(-1).label})`);

  // ------------------------------------------------------------------ the question
  const { more: MORE, risk: RISK, safe: SAFE } = io;
  /** The person accepts the risk each time: "Store" works only with the tick. -> 'store' | 'dump' | null */
  async function ask(api, { title, what, note = '' }) {
    if (api.askRisk) return api.askRisk({ title, what, note, risk: RISK });
    const tick = h('input', { type: 'checkbox' });
    const body = h('div.col', h('p', what), note ? h('p', note) : null, h('p', h('strong', RISK)), h('p', SAFE),
      h('p.small.muted', `The editor first keeps a copy of what it replaces. ${io.backup}`),
      h('details.note-more.small.muted', h('summary', ''), h('div', MORE)), h('label.row', tick, 'I accept the risk'));
    const said = dialog(title, body, [{ label: 'Cancel', value: null, focus: true }, { label: 'Back up all', value: 'dump' }, { label: 'Store', value: () => (tick.checked ? 'store' : null), danger: true }]);
    const store = within(boxOf(body), (e) => e.classList?.contains('danger'));
    if (store) { store.disabled = true; tick.addEventListener('change', () => { store.disabled = !tick.checked; }); }
    return said;
  }
  async function agreed(api, q) {
    for (;;) {
      const said = await ask(api, q);
      if (said !== 'dump') return said === 'store';
      try { await startCompleteDump(api.g, fullDumpSteps(api.g.def).filter((s) => io.isBackup(s))); } catch (err) { api.g.error(err, 'Backup'); }
      if (api.g.destroyed) return false;
    }
  }

  // ------------------------------------------------------------------ requests of its own while the port is held
  const answerTo = (a, size) => (raw) => { const p = parseDt1(raw8(raw), MODEL); return !!p?.ok && addrToInt(p.addr) === a && p.data.length >= size; };
  async function get(io2, api, a, size, ms = 1500, tries = 3) {
    for (let i = 0; i < tries; i++) {
      const got = io2.waitFor(answerTo(a, size), ms);
      io2.send(rq1(MODEL, api.ctx.deviceId, intToAddr(a), size));
      const raw = await got;
      const d = raw && parseDt1(raw, MODEL).data;
      if (d?.length >= size) return Array.from(d.slice(0, size));
    }
    return null;
  }
  async function readMemory(io2, api, w) {
    const out = [];
    for (const b of io.blocks(w.object)) {
      const d = await get(io2, api, w.base + b.at, b.size);
      if (!d) throw new Error(`no answer for ${w.label}.`);
      for (let i = 0; i < b.size; i++) out[b.from + i] = d[i];
    }
    return Uint8Array.from(out);
  }

  // ------------------------------------------------------------------ a copy of what is replaced
  const copies = new WeakMap(); // g -> { list: the replaced memories, newest last, saved: keys with an entry in the Branch Library }
  const copiesOf = (g) => { if (!copies.has(g)) copies.set(g, { list: [], saved: new Set() }); return copies.get(g); };
  const shown = ({ w, d }) => { const n = io.nameOf(w.object, d).trim(); return n ? `${w.label} "${n}"` : w.label; };
  /** -> the copies; [] when the person stores without one; null: nothing is stored */
  async function copyFirst(api, all) {
    const kept = [];
    for (;;) {
      const r = await startTransfer(api.g, {
        title: `Copying ${all.length === 1 ? all[0].label : `${all.length} memories`} first`, direction: 'read', done: () => null, stopped: `${N}: stopped. Nothing was stored.`,
        run: async (io2) => {
          while (kept.length < all.length) {
            io2.progress(kept.length, all.length, all[kept.length].label);
            try { kept.push({ w: all[kept.length], d: await readMemory(io2, api, all[kept.length]) }); } catch (err) { if (io2.signal.aborted || err?.cancelled) throw err; return { failed: err?.message || String(err) }; }
          }
          return { failed: '' };
        },
      });
      if (!r) return null;
      if (!r.failed) return kept;
      if (await api.confirm('No copy yet', `The editor could not read what it replaces: ${r.failed} Nothing was stored.`, 'Read again')) continue;
      const left = all.length - kept.length;
      return (await api.confirm('Store without a copy?', `The editor has no copy of ${left === 1 ? all[kept.length].label : `${left} memories`}. What is there will be lost.`, 'Store without a copy', true)) ? kept : null;
    }
  }
  async function keep(api, kept) {
    if (!kept.length) return;
    const { g } = api, mine = copiesOf(g), fresh = kept.filter((k) => !mine.saved.has(k.w.key));
    mine.list.push(kept);
    if (mine.list.length > 20) mine.list.shift();
    if (!fresh.length) return;
    const name = fresh.length === 1 ? `Backup of ${shown(fresh[0])} before a store` : `Backup of ${fresh.length} memories before a store`;
    try {
      const bytes = Uint8Array.from(fresh.flatMap((k) => writesOf(k.w, k.d)).flatMap((x) => Array.from(message(api.ctx, x))));
      await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${N}, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
      for (const k of fresh) mine.saved.add(k.w.key);
      g.emit('library');
    } catch (err) { g.error(err, 'Keeping a copy in the Branch Library'); }
  }

  // ------------------------------------------------------------------ the notice: open until the rewrite is over
  let small = null; // the notice of the last store, after the unit answered again
  function notice() {
    small?.();
    if (typeof document === 'undefined') return { say: () => {}, close: () => {} };
    const text = h('p'), bar = h('div');
    const body = h('div.col', h('p', h('strong', `${NO_POWER} Do not disconnect the ${N}. This window closes by itself.`)), text, h('div.progress', bar));
    dialog(`${N}: storing`, body, [], { cls: 'confirm' });
    const box = boxOf(body);
    let over = false;
    box?.addEventListener('wa-hide', (ev) => { if (!over && ev.target === box) ev.preventDefault(); });
    box?.updateComplete?.then?.(() => { const x = box.shadowRoot?.querySelector('[part~="close-button"]'); if (x) x.style.display = 'none'; }); // it cannot be closed, so no X
    return { say: (t, part) => { text.textContent = t; bar.style.width = `${Math.round(part * 100)}%`; }, close: () => { over = true; if (box) box.open = false; } };
  }
  /** After the answers the person can go on: a small notice until the longest time is over. */
  function goOn(endsAt) {
    if (typeof document === 'undefined' || !document.body) return;
    const left = h('strong'), close = () => { clearInterval(timer); el.remove(); if (small === close) small = null; };
    const el = h('div.toast.warn', { role: 'status', style: { position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: 'calc(var(--dock-h, 0px) + 16px)', width: 'min(440px, calc(100vw - 32px))', zIndex: 50 } },
      h('div', `The ${N} answers again, so the memory is most likely written. To be safe, leave the power on until the time ends.`),
      h('div.toast-actions', left, h('button.btn.small', { type: 'button', onclick: () => close() }, 'Close')));
    const tick = () => { const ms = endsAt - T.now(); if (ms <= 0) close(); else left.textContent = `${clock(ms)} left`; };
    const timer = setInterval(tick, 500);
    timer.unref?.();
    small = close;
    document.body.append(el);
    tick();
  }

  // ------------------------------------------------------------------ the store
  /** Sends the writes as one stream, waits until the unit is done and reads them back. -> labels that differ, or null: it did not go */
  async function write(api, writes, kept = []) {
    const { g } = api, list = pieces(writes), show = notice();
    const demo = !!g.demo, writeMs = demo ? Math.min(T.write, 20000) : T.write;
    let endsAt = 0;
    const job = startTransfer(g, {
      title: `Storing in the ${N}. ${NO_POWER}`, hold: `The ${N} writes its user memory. ${NO_POWER} Wait until it is over.`, done: () => null,
      leave: `The ${N} still writes its user memory. ${NO_POWER} Leave this device?`,
      run: async (io2) => {
        const put = (bytes, at) => g.transport.send(raw8(bytes), at); // (not the job's own send: a stream that stops half-way is worse than one that ends)
        /** One stream; true when it had no pause in which the unit can have started. */
        const stream = async (msgs, from) => {
          let at = T.now() + 20, sent = null, even = true;
          for (const [i, m] of msgs.entries()) {
            const now = T.now();
            if (now > at) { if (sent !== null && now - at > PAUSE_MS) even = false; at = now; }
            put(m, at);
            sent = at;
            at += (m.length / BYTES_S) * 1000 + (demo ? 0 : REST_MS);
            if (at - T.now() > AHEAD_MS) await T.sleep(at - T.now() - AHEAD_MS / 2);
            if (i % 200 === 199) await T.sleep(0);
          }
          for (let left = at - T.now(); left > 0; left = at - T.now()) { show.say(`${from}: ${clock(left)} left, then up to ${clock(writeMs)} for the memory.`, 1 - left / (left + writeMs)); await T.sleep(Math.min(500, left)); }
          return even;
        };
        /** Waits until the unit answers steadily after its silence, or for the longest time and then for steady answers. */
        const quiet = async () => {
          const t0 = T.now(), a = list[0].w.base, size = io.nameLength(list[0].w.object);
          let silence = demo && !T.strict, none = 0, ok = 0, since = null; // (a simulated unit is never silent)
          endsAt = t0 + writeMs;
          const say = () => { const left = endsAt - T.now(); if (left > 0) show.say(`The ${N} writes its user memory. Up to ${clock(left)} left.`, 1 - left / writeMs); else show.say(`Almost done: the editor waits for the ${N}.`, 1); };
          const pause = async (ms) => { for (const end = T.now() + ms; T.now() < end;) { say(); await T.sleep(Math.min(500, end - T.now())); } };
          await pause(Math.min(T.start, writeMs));
          while (ok < STEADY) {
            if (T.now() > endsAt + T.giveUp) return false;
            const asked = T.now(), answer = await get(io2, api, a, size, 400, 1), late = asked >= endsAt;
            if (answer) { none = 0; since ??= asked; ok = late || (asked - t0 >= T.earliest && (silence || asked - since >= T.calm)) ? ok + 1 : 0; } else { ok = 0; since = null; if (++none >= SILENT) silence = true; }
            await pause(ok || late ? (demo ? 0 : T.step) : T.ask);
          }
          await T.sleep(demo ? 0 : T.drain); // the unit kept some of the requests and answers them all now: those answers are not for the check
          return true;
        };
        const msgs = list.map((p) => message(api.ctx, p));
        // what was sent before is out of the way first
        for (const t0 = T.now(); g.client.pending && T.now() - t0 < 8000;) await T.sleep(20);
        /** -> labels of the memories that do not hold what was sent */
        const check = async () => {
          const differ = new Set(), full = list.length <= 2500, seen = new Set();
          for (const [i, p] of list.entries()) {
            if (!full && seen.has(p.w.key)) continue;
            seen.add(p.w.key);
            show.say(`Checking ${p.w.label}.`, (i + 1) / list.length);
            const got = await get(io2, api, p.a, p.data.length);
            if (!got || got.some((v, k) => v !== p.data[k])) differ.add(p.w.label);
          }
          return [...differ];
        };
        if (mode) { // the unit keeps nothing before the save: what did not arrive is found while its flash still holds the old sounds
          if (mode.open) { put(raw8(mode.open(api.ctx)), T.now()); await T.sleep(demo ? 0 : T.open); }
          await stream(msgs, `Sending ${listed(memories(writes))}`);
          const bad = await check();
          if (bad.length) {
            await stream(pieces(kept.flatMap((k) => writesOf(k.w, k.d))).map((p) => message(api.ctx, p)), 'Putting back');
            if (mode.close) put(raw8(mode.close(api.ctx)), T.now());
            return { unsaved: true, silent: false, differ: bad };
          }
          put(raw8(mode.save(api.ctx)), T.now());
          const back = await quiet();
          return { silent: !back, differ: back ? await check() : [] };
        }
        let even = await stream(msgs, `Sending ${listed(memories(writes))}`), answers = await quiet();
        // a pause: the rewrite may have started too early. The unit's RAM has everything now, so one message more writes it all
        if (!even && answers) { even = await stream(msgs.slice(0, 1), 'Once more, because the computer paused'); answers = await quiet(); }
        if (!answers) return { silent: true, differ: [] };
        return { silent: false, differ: await check() };
      },
    });
    if (g.job) g.job.stop = () => api.toast(`This cannot be stopped. ${NO_POWER}`, 'warn', 6000);
    let r;
    try { r = await job; } finally { show.close(); }
    if (!r) return null;
    const early = !r.unsaved && !r.silent && endsAt - T.now() > 1000;
    if (early) goOn(endsAt);
    return { ...r, early };
  }

  /** The question, the copy, the store and the check. -> {done, differ} */
  async function store(api, writes, q) {
    if (!(await agreed(api, q))) return { done: false };
    const all = memories(writes), kept = await copyFirst(api, all);
    if (!kept) return { done: false };
    await keep(api, kept);
    const r = await write(api, writes, kept);
    const actions = kept.length ? { actions: [{ ...PUT_BACK, run: () => putBack(api) }] } : {};
    if (!r) return { done: false };
    if (r.unsaved) { api.toast(`Nothing was stored: ${r.differ.join(', ')} did not arrive. The memory of the ${N} still holds the old sounds. Switch the ${N} off and on before you try again.`, 'bad', 0); return { done: false }; }
    if (r.silent) { api.toast(`The ${N} does not answer. ${NO_POWER} Wait until it plays again, then read the sounds.`, 'bad', 0); return { done: true, differ: all.map((w) => w.label) }; }
    if (r.differ.length) api.toast(`Read back and not the same: ${r.differ.join(', ')}. Store again, or put back what was there.`, 'bad', 15000, actions);
    else api.toast(`Stored: ${listed(all).replace(/^Stored /, '')}. The working memory of the ${N} holds it. Only a restart proves that it is kept: ${r.early ? `you can restart the ${N} when the time ends` : `you can switch the ${N} off now`}.`, 'good', 15000, actions);
    return { done: true, differ: r.differ };
  }

  const PUT_BACK = { label: 'Put back', title: 'Stores again what the last store replaced' };
  async function putBack(api) {
    const mine = copiesOf(api.g), last = mine.list.at(-1);
    if (!last) { api.toast('Nothing was replaced from here since you opened this page.', 'info'); return false; }
    const what = last.length === 1 ? shown(last[0]) : listed(last.map((k) => k.w));
    const r = await store(api, last.flatMap((k) => writesOf(k.w, k.d)), { title: 'Put back', what: `Stores what was there before the last store: ${what}.` });
    if (!r.done || r.differ.length) return false;
    mine.list.splice(mine.list.indexOf(last), 1);
    return true;
  }

  // ------------------------------------------------------------------ the editor's own ways to store (slots, Head Library, Branch Library)
  const made = new WeakSet(); // lists that slots.store built: the editor builds them again after beforeWrite
  let gone = ''; // such a list that beforeWrite has stored already
  let last = []; // what differed in the last store
  const idOf = (msgs) => msgs.map((m) => Array.from(m).join()).join(';');
  /** For slots.store: the messages, or null when beforeWrite has just stored the same. */
  function slotMsgs(msgs) {
    if (gone && gone === idOf(msgs)) { gone = ''; return null; }
    gone = '';
    made.add(msgs);
    return msgs;
  }
  /** def.beforeWrite: writes to the user memories are stored here, not by the page. The rest of a file stays for the page. */
  async function beforeWrite(api, msgs) {
    const writes = [], rest = [];
    for (const m of msgs) { const p = userPart(m); if (p) writes.push(p); else rest.push(m); }
    last = [];
    if (!writes.length) return true;
    const all = memories(writes), note = io.note?.(all) ?? '';
    const r = await store(api, writes, {
      title: `Store in the ${N}`, what: `This replaces ${listed(all)}.`, note,
    });
    if (!r.done) return false;
    if (made.has(msgs)) { if (r.differ.length) return false; gone = idOf(msgs); return true; }
    msgs.splice(0, msgs.length, ...rest);
    last = r.differ;
    return true;
  }
  const afterSend = async () => { const lost = last; last = []; return { lost, unread: [] }; };

  /** Everything that plays now as one user program. */
  const storeNow = {
    label: 'Store all that plays now', title: `Program, both digital tones, analog tone and drum kit into one user program. The safe way is the WRITE button of the ${N}`, needs: 'reply',
    run: async (api) => {
      const f = await api.form('Store all that plays now', [{ key: 'to', label: 'User program', type: 'select', value: '0', options: io.programs(api.ctx).map((label, i) => ({ value: String(i), label })) }], 'Continue', 'The program with its two digital tones, its analog tone and its drum kit. Nothing is stored yet.');
      if (!f) return;
      api.g.setBusy?.(1, 'Reading what plays now');
      let now;
      try { now = await io.now(api, Number(f.to)); } finally { api.g.setBusy?.(0); }
      const name = io.nameOf('program', now[0].d).trim();
      const r = await store(api, now.flatMap(({ w, d }) => writesOf(w, d)), { title: `Store in the ${N}`, what: `This replaces ${now[0].w.label} and its tones and drum kit with "${name}".` });
      if (r.done && !r.differ.length) io.stored?.(api, Number(f.to), now[0].d);
    },
  };
  return { times: T, piece: PIECE, fits, pieces, beforeWrite, afterSend, slotMsgs, storeNow, store, putBack: { ...PUT_BACK, needs: 'reply', run: async (api) => { await putBack(api); } }, writesOf, copiesOf };
}
