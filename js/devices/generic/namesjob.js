// Slot names read in the background (row 78, the user 2026-12-22: "on microX and other devices like it (that have
// patches with names), I'd like to auto-query their names on the Programs screen"). One bank at a time. The read
// belongs to the device (GenericContext.namesJob), not to the page: it goes on while other pages are shown, the slot
// list shows its progress with a Stop button, and each name is kept as it arrives (the name cache), so a bank shown
// again is not read again. The page never waits for it: over a slow link a bank is read slot by slot (slots.fetchName,
// when slots.bySlot(ctx) says so), so the page's own reads go in between.
//
// Slot definitions (besides those in objects.js and views/editor.js):
//   namesOnOpen: true | false       a bank's names are read the first time it is shown. Default: on when its names come
//                                   from a dump of the bank (scanBank) or a name-only read (fetchName) that asks no
//                                   question first (no scanNote); a per-slot `fetch` alone (it may select the sound on
//                                   the device) only when the definition says true. (bank) -> bool: per bank. Never for
//                                   a bank whose read switches the sound of the unit (slots.namesSwitch, objects.js)
//   bySlot(ctx) -> bool             the read goes slot by slot with fetchName instead of the bank's dump (e.g. DIN MIDI:
//                                   one bank dump would hold the request queue for tens of seconds)
//
// g.namesJob while one runs: { key, bank, label, n, total, auto, stopped, finished (Promise), stop() }; g emits
// 'names-job' on every change, with null once it is over. g.namesRead: Map('key:bank' -> Set(slot)) of the slots read
// in this session (a stopped slot-by-slot read goes on from there).

import { toast } from '../../core/ui/dom.js';
import { readBankNames, canScan, namesSwitch } from './objects.js';

/** True when a bank's names are read the first time it is shown (slots.namesOnOpen, or its default). */
export function autoNamesOn(slots, bank, ctx) {
  if (!slots || namesSwitch({ slots }, bank, ctx)) return false;
  if (typeof slots.namesOnOpen === 'function') return !!slots.namesOnOpen(bank);
  if (slots.namesOnOpen !== undefined) return !!slots.namesOnOpen;
  return !!(slots.scanBank || slots.fetchName) && !slots.scanNote;
}

const bankLabel = (g, obj, bank) => {
  const s = obj.slots;
  let banks = [];
  try { banks = (typeof s.banks === 'function' ? s.banks(g.ctx) : s.banks) || []; } catch { banks = []; }
  const b = banks.find(([v]) => v === bank)?.[1];
  const what = s.label || obj.label;
  return b && b !== what ? `${what} ${b}` : what;
};

/** The slots of a bank read in this session. */
export function readThisSession(g, key, bank) {
  const m = (g.namesRead ??= new Map());
  const k = `${key}:${bank}`;
  if (!m.has(k)) m.set(k, new Set());
  return m.get(k);
}

/**
 * Read a bank's names in the background. auto: started by showing the bank (errors are a short warning, not an
 * error). bySlot: overrides slots.bySlot. Returns the job (one at a time: while another runs, null).
 */
export function startNamesJob(g, obj, bank, { auto = false, bySlot } = {}) {
  if (g.namesJob || !obj?.slots || !canScan(obj, bank, g.ctx)) return null;
  const s = obj.slots;
  const count = typeof s.count === 'function' ? s.count(bank, g.ctx) : s.count;
  const slow = bySlot ?? !!(s.fetchName && s.bySlot?.(g.ctx));
  const read = readThisSession(g, obj.key, bank);
  const job = { key: obj.key, bank, label: bankLabel(g, obj, bank), n: slow ? read.size : 0, total: count, auto, bySlot: slow, stopped: false };
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  job.stop = () => { job.stopped = true; g.emit('names-job', job); };
  // its own line (background): the line of a read that the person asked for stays in front of it and after it
  const busy = () => g.setBusy?.(1, `Reading ${job.label} names ${job.n}/${job.total}`, true);
  g.namesJob = job;
  g.emit('names-job', job);
  busy();
  job.finished = (async () => {
    try {
      await readBankNames(g, obj, bank, {
        bySlot: slow,
        skip: slow ? (i) => read.has(i) : null,
        shouldStop: () => job.stopped || !g.connected || !!g.job || !!g.destroyed || !!g.stoppedSince?.(t0),
        onName: (i) => read.add(i),
        onProgress: () => { job.n = slow ? read.size : job.n + 1; busy(); g.emit('names-job', job); },
      });
      if (!slow && !job.stopped) for (let i = 0; i < count; i++) read.add(i);
      g.reportNameChanges?.();
      return true;
    } catch (err) {
      if (err?.cancelled) return false;
      if (auto) toast(`${job.label}: names not read (${err.message})`, 'warn', 6000);
      else g.error?.(err, 'Read names');
      return false;
    } finally {
      if (g.namesJob === job) g.namesJob = null;
      g.setBusy?.(0, undefined, true);
      g.emit('names-job', null);
    }
  })();
  return job;
}
