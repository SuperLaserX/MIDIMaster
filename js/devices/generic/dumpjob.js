// Background dumps: a complete dump (the definition's requests in turn, fulldump.js) or a recording
// of a dump started on the device. The job belongs to the device (GenericContext.job), not to the
// Branch Library page: it goes on while other pages of the device are shown, the page shows it again
// when it is opened, and the result is saved in the Branch Library by itself with a message when it is
// done. One job at a time. Leaving the device (another device, the home page) asks first (shell/app.js).
//
// g.job: {kind: 'dump' | 'capture' | 'transfer', title, text, started, step: {i, n, label}, count, bytes, last,
//         percent (null when unknown), left (seconds, or null), stop(save), finished (a Promise, settled once the
//         job is over), tag (what started it: a page may wait for its own kind of job), leave (optional: the text of
//         the shell's leave-the-device question, shell/app.js)}; g emits 'job' on every change (with null once it is
//         over) and 'library' after it saved something.
//
// A short transfer can also be a put-back (startTransfer with exclusive: false): the device set back as the editor
// holds it after the editor changed it for a while (the MC-303 after the editor played a pattern through its sound
// module: views/groove-common.js grooveJob). Live edits still go out meanwhile; requests wait for the end (client.hold);
// a new Play on a groove page waits for it.

import { toast } from '../../core/ui/dom.js';
import { describeMessage } from '../../core/midi/describe.js';
import { runFullDump, fullDumpSteps, estimateSeconds, durationText, dumpEntries } from './fulldump.js';
import { UNSURE, stepKeys, gapsOf, dumpMeta, dumpFamily, missingOf, missingSteps, addMissing } from './dumpparts.js';

export const joinMsgs = (msgs) => {
  const out = new Uint8Array(msgs.reduce((a, m) => a + m.length, 0));
  let o = 0;
  for (const m of msgs) { out.set(m, o); o += m.length; }
  return out;
};

/** (messages) -> true when they hold sounds (patches, performances...): items of an object with a translator. */
export function soundTester(g) {
  const keys = new Set((g.def?.objects || []).filter((o) => o.toCommon).map((o) => o.key));
  return (msgs) => {
    if (!g.def?.libraryItems || !keys.size) return false;
    try { return g.def.libraryItems(msgs, g.ctx).some((it) => keys.has(it.object)); } catch { return false; }
  };
}

const isHandshake = (d) => d[1] === 0x7e && (d[3] === 0x06 || d[3] >= 0x7c); // identity and ACK/NAK/WAIT
export const elapsedText = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim(); };

function begin(g, job) {
  if (g.job) throw new Error(`A ${g.job.title.toLowerCase()} is still running.`);
  g.job = job;
  // a request from another page would cut a dump short (the Virus TI keeps only the latest request;
  // many devices drop a dump to answer): requests wait for the end, live edits still go out
  if (job.kind === 'dump' && g.client) g.client.hold = `A complete dump of the ${g.entry.model} is running: reading from it now would interrupt the dump. Wait until it is saved, or stop it on the Branch Library page.`;
  g.emit('job', job);
  return job;
}

function end(g, job) {
  if (g.job === job) g.job = null;
  if (g.client && job.kind === 'dump') g.client.hold = null;
  g.setBusy(0);
  g.emit('job', null);
}

function update(g, job, patch) {
  Object.assign(job, patch);
  if (!g.destroyed) g.setBusy(1, job.busy?.() || job.title);
  g.emit('job', job);
}

// a bank's request label without the kind of sound it holds, when what is left names the bank ("ROM M singles"
// -> "ROM M", "RAM 1+2 singles" -> "RAM 1+2"; "All user patches" and "RAM multis" stay as they are)
const KIND_WORDS = /^(singles|multis|patches|programs|voices|performances|presets|tones|sounds|combinations|kits|sets|samples)$/i;
/** The name of a complete dump's entry: the bank only. The device is the entry's own; the date is in its
 *  created time and notes. */
export function entryName(label) {
  const w = String(label || '').trim().split(/\s+/);
  if (w.length >= 3 && KIND_WORDS.test(w[w.length - 1]) && /^([A-Za-z]|[A-Za-z]?\d[\d+]*)$/.test(w[w.length - 2])) return w.slice(0, -1).join(' ');
  return w.join(' ');
}

/** Save a finished dump in the Branch Library: each bank of sounds as an entry of its own, named after the
 *  bank ("ROM M"), the rest together ("Settings and other data"; dumpEntries); returns the saved entries.
 *  steps, gaps: what was asked for and what did not come (dumpparts.js): each entry keeps its parts and its gaps. */
async function saveDump(g, results, { base, notes, when, steps, gaps }) {
  const lib = g.host.library;
  const device = g.entry.id;
  const entries = dumpEntries(results, soundTester(g));
  const put = async (e) => ({ ...e, id: await lib.put(e) });
  const one = entries.length < 2;
  // (def.completeDump: its requests hold for one dump only, unless def.beforeMissing(g) makes them again)
  const metas = typeof g.def?.completeDump === 'function' && !g.def.beforeMissing ? [] : dumpMeta(one ? [{ bank: null, results }] : entries, gaps, stepKeys(steps), `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  const dump = (i) => (metas[i] ? { dump: metas[i] } : {});
  if (one) {
    const msgs = results.flatMap((r) => r.messages);
    return [await put({ device, name: entries[0]?.kind ? entryName(entries[0].label) : base, bytes: joinMsgs(msgs), kind: entries[0]?.kind ?? 'sysex', notes, ...dump(0) })];
  }
  const created = Date.now(); // one time for the whole dump: the Branch Library lists its entries together, in order
  const saved = [];
  for (const [i, e] of entries.entries()) {
    // a bank fetched one sound per request (step.entry) lists its first and last request, not all 128
    const what = e.merged.length > 3 ? `${e.merged[0]} to ${e.merged[e.merged.length - 1]} (${e.merged.length} requests)` : e.merged.join('; ');
    saved.push(await put({ device, created, name: e.label ? entryName(e.label) : base, bytes: joinMsgs(e.messages), kind: e.kind ?? 'sysex', notes: `${g.entry.model} ${base.toLowerCase()}, ${when}: ${what}`, ...dump(i) }));
  }
  return saved;
}

// ------------------------------------------------------------ a saved dump: its message and the Head Library
// The message of a saved dump has buttons: "Open" (the entry on the Branch Library page) and "Add to Head Library"
// (the defaults, no dialog: each bank its own sub-library, named after the device; mainlib-panel.js addEntriesQuiet).
// A complete dump started with "Also add the sounds to the Head Library" ticked does the add by itself. The buttons
// act only while this device is the open one.
const stillOpen = (g) => { const open = g.host.shell?.device; return open ? open.entry?.id === g.entry.id : !g.destroyed; };

/** Add saved Branch Library entries to the Head Library with the defaults. Returns the sentence that says where. */
export async function addToHeadLibrary(g, saved) {
  const lib = await g.host.shell?.mainLibrary?.();
  if (!lib) throw new Error('The Head Library could not be opened.');
  const { addEntriesQuiet } = await import('./views/mainlib-panel.js');
  const r = await addEntriesQuiet(g, lib, saved);
  // user units are kept once (core/mainlib/logue-units.js)
  const n = (x) => `${x} user unit${x === 1 ? '' : 's'}`, units = r.units || r.known ? `${r.units ? `${n(r.units)} added` : 'no new user units'}${r.known ? ` (${r.known} there already)` : ''}` : '';
  if (!r.patches && !units) return 'Head Library: nothing in the dump to add.';
  const where = lib.state === 'connected' ? `in the folder "${lib.folderName}"`
    : lib.state === 'disconnected' ? `in this browser until the folder "${lib.folderName}" has permission again`
      : 'in this browser (no library folder is selected)';
  const sounds = r.patches ? `${r.patches} patch${r.patches === 1 ? '' : 'es'} added as ${r.subs === 1 ? 'one sub-library' : `${r.subs} sub-libraries`}` : '';
  return `Head Library: ${[sounds, units].filter(Boolean).join('; ')}, kept ${where}.`;
}

/** The buttons of a saved dump's message. added: the Head Library has it already. */
export function savedActions(g, saved, added = false) {
  if (!saved.length || !stillOpen(g)) return [];
  const gaps = missingOf(saved);
  const read = gaps.length ? [{ label: 'Read the missing parts', title: missingText(gaps), run: () => { if (stillOpen(g)) startMissingParts(g, saved[0]).catch((err) => g.error(err, 'Read the missing parts')); } }] : [];
  const open = { label: 'Open', title: 'Show it on the Branch Library page', run: () => { if (stillOpen(g)) g.nav('librarian', { open: saved[0].id }); } };
  if (added || !g.host.shell?.mainLibrary) return [...read, open];
  return [...read, open, {
    label: 'Add to Head Library', title: `Each bank becomes its own sub-library, named after the ${g.entry.model}`,
    run: () => addToHeadLibrary(g, saved).then((said) => toast(said, 'good', 8000), (err) => g.error(err, 'Add to Head Library')),
  }];
}

/** The requests `steps` in turn, as the device's job (g.job). Returns {job, over: a Promise of {run, gaps, cancel, keep, took}}. */
function dumpJob(g, steps, title) {
  const timed = steps.some((s) => s.seconds);
  const total = estimateSeconds(steps);
  let cancel = false;
  let keep = false;
  const abort = new AbortController();
  const job = begin(g, {
    kind: 'dump', title, started: Date.now(), count: 0, bytes: 0, last: '',
    step: { i: 0, n: steps.length, label: steps[0]?.label || '' }, percent: 0, left: timed ? total : null,
    text: '',
    busy: () => `${title} ${job.step.i + 1}/${job.step.n}${job.left != null ? `, ${durationText(job.left)} left` : ''}`,
    stop: (save = false) => { keep = save; cancel = true; abort.abort(); },
  });
  const t0 = performance.now();
  const offClose = g.on('destroyed', () => abort.abort()); // leaving the device ends it at once
  const over = (async () => {
    let run = { messages: [], results: [] };
    let gaps = [];
    try {
      // a read still in progress (the names read at connect: the TG33's 64 voices take 15 s) would take the
      // device's attention: its requests would be dropped while it sends; new reads wait (client.hold)
      if (g.client?.pending && g.client.drain) {
        update(g, job, { last: 'Waiting for a read in progress' });
        await Promise.race([g.client.drain(), new Promise((r) => abort.signal.addEventListener('abort', r))]);
      }
      run = await runFullDump({ transport: g.transport, client: g.client, ctx: g.ctx, refusal: g.def?.refusal, demo: !!g.demo }, steps, {
        cancelled: () => cancel || g.destroyed,
        signal: abort.signal,
        onStep: (i, s) => {
          const doneSec = estimateSeconds(steps.slice(0, i));
          const spent = (performance.now() - t0) / 1000;
          // the definition's estimate, scaled by how fast the steps so far really went
          const left = timed ? (i && doneSec ? Math.max(0, spent * (total / doneSec) - spent) : total) : null;
          update(g, job, { step: { i, n: steps.length, label: s.label }, percent: Math.round((timed ? doneSec / total : i / steps.length) * 100), left });
        },
        onAgain: (i, s, n) => update(g, job, { step: { i, n: steps.length, label: `${s.label}, ${n === 2 ? 'second' : 'third'} reading` } }),
        onProgress: (n, bytes) => update(g, job, { count: n, bytes }),
      });
      gaps = gapsOf(steps, run.results); // (before the definition works on the results)
      // def.afterFullDump (opt-in): the device's own clean-up once the dump is over (see fulldump.js)
      if (g.def?.afterFullDump && !g.destroyed && run.results.some((r) => r.count)) {
        update(g, job, { last: 'Putting the unit settings back' });
        await g.def.afterFullDump({ g, ctx: g.ctx, client: g.client, results: run.results, messages: run.messages, send: (m) => g.client.send(Uint8Array.from(m))?.catch?.((err) => g.error(err, 'Complete dump')) });
      }
    } catch (err) { g.error(err, 'Complete dump'); } finally { offClose?.(); end(g, job); }
    const took = elapsedText(performance.now() - t0);
    // leaving the device stops the dump; what arrived is kept (the shell asked first)
    if (g.destroyed) { cancel = true; keep = true; }
    return { run, gaps, cancel, keep, took };
  })();
  return { job, over };
}

/**
 * Start a complete dump of `steps` (fullDumpSteps, the ones the user chose) in the background.
 * Resolves when it is over (saved, cancelled or nothing received). opts.headLibrary: also add what was saved to
 * the Head Library (the tick in the Complete dump dialog); else the message offers it as a button.
 */
export function startCompleteDump(g, steps, { headLibrary = false } = {}) {
  const model = g.entry.model;
  const { job, over } = dumpJob(g, steps, 'Complete dump');
  return (job.finished = (async () => {
    const { run, gaps, cancel, keep, took } = await over;
    if (cancel && !keep) { toast(`${model}: complete dump cancelled.`, 'warn'); return; }
    const results = run.results.filter((r) => r.count);
    // requests that the unit answered with a refusal (def.refusal): not saved, and named as that
    const refused = run.results.filter((r) => !r.count && r.refused);
    const refusedText = refused.length ? `the ${model} refused ${refused.length === 1 ? `the request "${refused[0].label}"` : `${refused.length} requests`} (${refused[0].refused})` : '';
    const unsure = run.results.filter((r) => r.unsure).map((r) => r.label), unsureText = unsure.length ? `not saved, because ${UNSURE}: ${unsure.slice(0, 6).join(', ')}${unsure.length > 6 ? ` and ${unsure.length - 6} more` : ''}` : '';
    if (!results.length) {
      toast(unsure.length ? `${model}: ${unsureText}. Check the cable and the USB connection, then try again.` : refused.length ? `${model}: nothing to save: ${refusedText}. Check the mode of the unit and its MIDI settings.`
        : `${model}: the complete dump got no reply. Check the MIDI ports and the device ID on the Connect page.`, 'bad', 8000);
      return;
    }
    // step.silentOk: answered in some modes only (the TG33's multi edit buffer): its silence is not a gap
    const empty = run.results.filter((r) => !r.count && !r.refused && !r.unsure && !r.step?.silentOk).map((r) => r.label);
    const when = new Date().toLocaleString();
    const base = cancel ? 'Partial dump' : 'Complete dump';
    try {
      const saved = await saveDump(g, run.results, { base, when, steps, gaps, notes: `${model} ${base.toLowerCase()}, ${when}${cancel ? ' (stopped early)' : ''}: ${run.results.map((r) => `${r.label} ${r.count ? `${r.count} msg` : r.refused ? `refused (${r.refused})` : r.unsure ? UNSURE : 'no reply'}`).join('; ')}` });
      const n = saved.length;
      const said = `${model} ${cancel ? 'dump stopped' : 'complete dump finished'} (${took}): saved in the Branch Library as ${n === 1 ? 'one entry' : `${n} entries`}${empty.length ? `; no reply for ${empty.length} request${empty.length === 1 ? '' : 's'}` : ''}${refusedText ? `; ${refusedText}` : ''}${unsureText ? `; ${unsureText}` : ''}.`;
      g.emit('library');
      if (!cancel && !g.demo) g.host.device?.update?.({ backupOffer: 'done' }); // the Connect page's "Back up" line is answered
      let added = null;
      if (headLibrary && !cancel) {
        try { added = await addToHeadLibrary(g, saved); } catch (err) { g.error(err, 'Add to Head Library'); }
      }
      toast(added ? `${said} ${added}` : said, unsure.length ? 'warn' : 'good', 12000, { actions: savedActions(g, saved, !!added) });
    } catch (err) { g.error(err, 'Saving the complete dump'); }
  })());
}

/** The names of missing parts, for a tooltip: the first ones, with the unit's reason. */
export const missingText = (gaps) => `${gaps.slice(0, 12).map((x) => `${x.label}${x.why ? ` (${x.why})` : ''}`).join('; ')}${gaps.length > 12 ? `; and ${gaps.length - 12} more` : ''}`;
const partsText = (n) => `${n} part${n === 1 ? '' : 's'}`;

/**
 * Read what is missing of the complete dump that `entry` is from, and add it to the same entries (dumpparts.js). In the
 * background, like the dump. Resolves when it is over. Nothing already saved is lost: a part that does not come stays missing.
 */
export async function startMissingParts(g, entry) {
  const lib = g.host.library, model = g.entry.model;
  if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running. Wait for it, or stop it first.`, 'warn'); return; }
  if (!g.connected) { toast('First select the MIDI ports on the Connect page.', 'warn'); return; }
  const why = g.cannot?.(g.def?.requestNeeds ?? 'sysex');
  if (why) { toast(why, 'warn', 6000); return; }
  if (g.def?.missingParts) { await g.def.missingParts(g, entry); return; } // (partsdump.js)
  // def.beforeMissing(g) (opt-in, with a completeDump of its own): makes its requests again (the names of the unit first);
  // each result then stands for itself in its afterFullDump, nothing else is read along
  try { await g.def?.beforeMissing?.(g); } catch (err) { g.error(err, 'Read the missing parts'); return; }
  const all = fullDumpSteps(g.def) || [];
  const family = async () => dumpFamily(await lib.list(g.entry.id), entry);
  const before = await family();
  const steps = missingSteps(all, before, !!g.def?.afterFullDump && !g.def.beforeMissing);
  const want = new Set(missingOf(before).map((x) => x.key));
  const keys = stepKeys(all);
  if (!steps.some((s) => want.has(keys.get(s)))) { toast(want.size ? 'These parts cannot be read one by one any more. Make a new complete dump.' : 'Nothing is missing.', 'info', 6000); return; }
  const { job, over } = dumpJob(g, steps, 'Read of the missing parts');
  await (job.finished = (async () => {
    const { run, gaps, cancel, keep, took } = await over;
    if (cancel && !keep) { toast(`${model}: read of the missing parts cancelled.`, 'warn'); return; }
    try {
      const still = gapsOf(steps, run.results, keys);
      for (const x of still) x.why = gaps.find((y) => y.label === x.label)?.why || x.why;
      await keepMissing(g, { family, steps: all, results: run.results, still: still.filter((x) => want.has(x.key)), took });
    } catch (err) { g.error(err, 'Saving the missing parts'); }
  })());
}

/** The parts that came, into their entries, with the message about it. family(): the entries of the dump as they are now (one
 *  may have been renamed or deleted meanwhile); still: what did not come this time (gapsOf). */
export async function keepMissing(g, { family, steps, results, still, took }) {
  const lib = g.host.library, model = g.entry.model, now = await family();
  if (!now.length) { toast('The entries of this dump are no longer in the Branch Library.', 'warn'); return; }
  const { entries, added } = addMissing(now, steps, results, still, soundTester(g));
  const when = new Date().toLocaleString();
  const saved = [];
  for (const e of entries) {
    const old = now.find((x) => x.id === e.id);
    if (old && old.bytes.length === e.bytes.length && JSON.stringify(old.dump) === JSON.stringify(e.dump)) { saved.push(e); continue; }
    if (e.id === undefined) { // a bank that had nothing yet
      e.name = e.dump.entry ? entryName(e.dump.entry) : 'Settings and other data';
      e.notes = `${model} complete dump, missing parts read ${when}`;
      e.id = await lib.put(e);
    } else await lib.update(e.id, { bytes: e.bytes, dump: e.dump, ...(old.bytes.length !== e.bytes.length ? { notes: `${old.notes || ''}${/missing parts read/.test(old.notes || '') ? '' : `; missing parts read ${when}`}` } : {}) });
    saved.push(e);
  }
  g.emit('library');
  const left = missingOf(saved), no = left.find((x) => x.why);
  const rest = left.length ? ` ${partsText(left.length)} still missing${!no ? '' : no.why === UNSURE ? `: ${no.label} (${UNSURE})` : `: the ${model} refused "${no.label}" (${no.why})`}.` : '';
  if (added.length) toast(`${model}: ${partsText(added.length)} read and added to the dump (${took}).${rest}`, left.length ? 'warn' : 'good', 12000, { actions: savedActions(g, saved, true) });
  else toast(`${model}: nothing was added.${rest}`, 'warn', 8000);
}

/** The parts are not wanted (memories that are empty on the unit): the entries of the dump no longer name them. */
export async function forgetMissing(g, entry) {
  const lib = g.host.library;
  for (const e of dumpFamily(await lib.list(g.entry.id), entry)) if (e.dump.gaps?.length) await lib.update(e.id, { dump: { ...e.dump, gaps: [] } });
}

/** Short messages a recording keeps for def.rebuildDump (the newest; a TherapSID dump that lost its F0 is 4096). */
const SHORT_LIMIT = 65536;

/**
 * Record SysEx in the background until `quiet` ms pass after the last message, `expect` messages are
 * in (count or (list) => bool), or the user stops it; then save it as one Branch Library entry.
 * requestBytes: messages sent first (a dump request), or null for a dump started on the device.
 * patience: ms without any message after which it ends and says that nothing came (a unit that has no such dump); null: it waits.
 *
 * def.rebuildDump(shortMsgs, ctx) -> sysex[] | {msgs: sysex[], note} | null (opt-in): a dump that may arrive as short
 * messages: its F0 lost on the way, its data bytes then come under the running status of the last channel message
 * (the TherapSID's power-on dump over USB, docs/devices/twisted-electrons-therapsid.md). The recording then also keeps
 * the short messages (Web MIDI's, each with its status byte) and, each time they pause for `quiet` ms and once more
 * when it ends, gives the definition all of them since the last rebuild; the SysEx it returns is recorded as if it
 * had arrived (counts for `expect`), and `note` (e.g. a byte that had to be guessed) goes into the entry's notes and
 * the saved message. Without the hook nothing but SysEx is listened to.
 */
export function startCapture(g, { requestBytes = null, name = null, notes = '', text = '', quiet = 2500, expect = null, splitSysex = null, patience = null }) {
  const model = g.entry.model;
  const complete = typeof expect === 'function' ? expect : expect ? (list) => list.length >= expect : null;
  const messages = [];
  let timer = null;
  let finished = false;
  let closed = false; // nothing more is recorded (the entry is being saved)
  const job = begin(g, {
    kind: 'capture', title: name ? 'Complete dump' : 'Recording SysEx', started: Date.now(), count: 0, bytes: 0, last: 'Waiting...',
    step: null, percent: null, left: null, text,
    busy: () => `Recording SysEx: ${job.count} message(s)`,
    stop: (save = true) => finish(save),
  });
  let waiting = null, late = false; // (patience: nothing at all came)
  const wait = () => { clearTimeout(waiting); if (patience && !finished) { waiting = setTimeout(() => { late = true; finish(true); }, patience); waiting.unref?.(); } };
  let refusedBy = null; // the text of a refusal that came (def.refusal): not recorded
  function take(d) {
    if (closed) return;
    let no = null;
    try { no = g.def?.refusal?.(d, g.ctx) || null; } catch { no = null; }
    if (no) {
      refusedBy = String(no);
      update(g, job, { last: `Refused: ${refusedBy}` });
      if (requestBytes && !messages.length) finish(true); // the answer to the request: nothing more comes
      return;
    }
    messages.push(Uint8Array.from(d));
    clearTimeout(waiting);
    update(g, job, { count: messages.length, bytes: job.bytes + d.length, last: describeMessage(d, g.def?.describe || g.host.shell?.device?.instance?.decode) });
    clearTimeout(timer);
    if (complete?.(messages)) { finish(true); return; }
    timer = setTimeout(() => finish(true), quiet);
  }
  const off = g.transport.on('sysex', (d) => { if (!isHandshake(d)) take(d); });
  // def.rebuildDump: short messages kept, rebuilt into SysEx when they pause (see above)
  const rebuild = typeof g.def?.rebuildDump === 'function' ? g.def.rebuildDump : null;
  const shorts = [];
  const rebuiltNotes = [];
  let shortTimer = null;
  let shown = 0;
  function tryRebuild() {
    clearTimeout(shortTimer);
    shortTimer = null;
    if (!shorts.length) return;
    let r = null;
    try { r = rebuild(shorts.slice(), g.ctx); } catch { r = null; }
    const msgs = Array.isArray(r) ? r : r?.msgs;
    if (!msgs?.length) return;
    shorts.length = 0;
    if (!Array.isArray(r) && r.note) rebuiltNotes.push(String(r.note));
    for (const m of msgs) take(m);
  }
  const offShort = rebuild ? g.transport.on('midi', (d) => {
    shorts.push(Uint8Array.from(d));
    if (!messages.length) wait();
    if (shorts.length > SHORT_LIMIT) shorts.splice(0, shorts.length - SHORT_LIMIT);
    clearTimeout(shortTimer);
    shortTimer = setTimeout(() => { if (!finished) tryRebuild(); }, quiet);
    const now = performance.now();
    if (now - shown > 250) { shown = now; update(g, job, { last: `${shorts.length} short message${shorts.length === 1 ? '' : 's'} (taken as a dump if they hold one)` }); }
  }) : null;
  // the device goes away (another device opened): stop listening and keep what arrived
  const offClose = g.on('destroyed', () => finish(true));
  let over = null;
  job.finished = new Promise((resolve) => { over = resolve; });
  async function finish(save) {
    if (finished) return;
    finished = true;
    try { await wrapUp(save); } finally { over(); }
  }
  async function wrapUp(save) {
    if (save && rebuild) tryRebuild(); // what is still pending (Stop and save, or the SysEx went quiet first)
    closed = true;
    clearTimeout(timer);
    clearTimeout(waiting);
    clearTimeout(shortTimer);
    off();
    offShort?.();
    offClose();
    end(g, job);
    if (!save) { if (!g.destroyed) toast('Recording cancelled.', 'warn'); return; }
    if (!messages.length) { toast(refusedBy ? `${model}: nothing to save: the ${model} refused the request (${refusedBy}).` : late ? `${model}: the recording ended: nothing arrived in ${Math.round(patience / 60000)} minutes. Start the dump on the panel of the unit. If its menus have none, it cannot send its data.` : `${model}: nothing was received.`, 'warn', refusedBy || late ? 10000 : undefined); return; }
    const label = name || 'Recorded dump';
    const when = `${model}, ${new Date().toLocaleString()}`;
    const said = [notes, ...rebuiltNotes].filter(Boolean).join(' ');
    try {
      const entry = { device: g.entry.id, name: label, bytes: joinMsgs(messages), kind: 'sysex', notes: said ? `${when}: ${said}` : when };
      const id = await g.host.library.put(entry);
      // a complete dump started on the unit (name): the same buttons as one made of requests
      if (name && !g.demo) g.host.device?.update?.({ backupOffer: 'done' });
      toast(`${model}: "${label}" saved in the Branch Library (${messages.length} message${messages.length === 1 ? '' : 's'}, ${job.bytes} bytes).${rebuiltNotes.length ? ` ${rebuiltNotes.join(' ')}` : ''}`, rebuiltNotes.length ? 'warn' : 'good', rebuiltNotes.length || name ? 12000 : 8000,
        { actions: name ? savedActions(g, [{ ...entry, id }]) : [] });
      g.emit('library', label);
    } catch (err) { g.error(err, 'Saving the dump'); }
  }
  wait();
  if (requestBytes) for (const m of splitSysex ? splitSysex(requestBytes) : [requestBytes]) g.client.send(m).catch((err) => g.error(err, 'Dump request'));
  return job;
}

/**
 * A long transfer to the device (e.g. a SYSTEM-8 PLUG-OUT install: 4096 SysEx records with flow control),
 * run by the definition's own `run(io)` as a background job with exclusive use of the port: while it
 * runs, requests are refused (client.hold) and sendOut sends nothing else (job.exclusive).
 *   io.send(bytes, at)             sends at once (no queue), or at `at` (a performance.now() time: Web MIDI's
 *                                  timestamp, not slowed in a background tab); Web MIDI keeps the order
 *   io.wait(ms), io.until(at)      wait (rejected with "Stopped." when the job is stopped)
 *   io.waitFor(match, ms)          the next incoming SysEx that match(raw) takes, or null after ms
 *   io.progress(done, total, text) progress (bytes or records)
 *   io.tally(bytes)                counts one item that went or came another way (a network link), for the card
 *   io.signal                      aborted when the user stops it or leaves the device
 * opts: {title, text, warning (shown on the Branch Library page while it runs), exclusive (default true; false: live
 * edits still go out, e.g. a short put-back), hold (the text requests are refused with; false: none), tag (job.tag),
 * leave (job.leave: the leave-the-device question), done(elapsed, ms) -> the toast when it is over (null: none), stopped
 * (the toast when it was stopped; '': none), direction ('send', or 'read': a job that reads from the unit; the card then says
 * "received" and its Stop question says `stopped`, or that nothing is kept)}. Resolves with run()'s result (job.finished is the same
 * promise); a thrown error is shown (with run's own words: e.g. "power-cycle the unit") and never retried.
 */
export function startTransfer(g, { title, text = '', warning = '', run, exclusive = true, hold = null, tag = null, leave = null, done = null, stopped = null, direction = 'send' }) {
  const abort = new AbortController();
  const t0 = performance.now();
  const job = begin(g, {
    kind: 'transfer', direction: direction === 'read' ? 'read' : 'send', stopped, title, text: [text, warning].filter(Boolean).join(' '), started: Date.now(), count: 0, bytes: 0, last: '',
    step: { i: 0, n: 1, label: '' }, percent: 0, left: null, exclusive, tag, ...(leave ? { leave } : {}),
    busy: () => `${title}: ${job.percent ?? 0} %`,
    stop: () => abort.abort(),
  });
  if (hold !== false) g.client.hold = hold || `${title} is running: nothing else can be sent to the ${g.entry.model} until it ends.`;
  update(g, job, {}); // the status line shows it from the start
  const offClose = g.on('destroyed', () => abort.abort());
  const stoppedErr = () => new Error('Stopped.');
  const wait = (ms) => new Promise((resolve, reject) => {
    if (abort.signal.aborted) { reject(stoppedErr()); return; }
    const onAbort = () => { clearTimeout(timer); reject(stoppedErr()); };
    const timer = setTimeout(() => { abort.signal.removeEventListener('abort', onAbort); resolve(); }, Math.max(0, ms));
    abort.signal.addEventListener('abort', onAbort, { once: true });
  });
  const io = {
    signal: abort.signal,
    send: (bytes, at = null) => {
      if (abort.signal.aborted) throw stoppedErr();
      const b = Uint8Array.from(bytes);
      if (at != null && at > performance.now() + 1) g.transport.send(b, at); else g.transport.send(b);
      job.count++; job.bytes += bytes.length;
    },
    tally: (n) => { job.count++; job.bytes += Number(n) || 0; },
    wait,
    until: (at) => wait(at - performance.now()),
    waitFor: (match, ms) => new Promise((resolve, reject) => {
      let timer = null;
      const done = (v) => { clearTimeout(timer); off(); abort.signal.removeEventListener('abort', onAbort); resolve(v); };
      const onAbort = () => { clearTimeout(timer); off(); reject(new Error('Stopped.')); };
      const off = g.transport.on('sysex', (d) => { try { if (match(d)) done(Uint8Array.from(d)); } catch { /* not this one */ } });
      timer = setTimeout(() => done(null), ms);
      abort.signal.addEventListener('abort', onAbort);
    }),
    progress: (doneN, total, label = '') => {
      const spent = (performance.now() - t0) / 1000;
      update(g, job, { step: { i: Math.min(doneN, total - 1), n: total, label }, percent: Math.round((doneN / Math.max(1, total)) * 100), left: doneN ? Math.max(0, (spent / doneN) * (total - doneN)) : null });
    },
  };
  job.finished = (async () => {
    try {
      const r = await run(io);
      const ms = performance.now() - t0;
      const said = done ? done(elapsedText(ms), ms) : `${g.entry.model}: ${title} done (${elapsedText(ms)}).`;
      if (said) toast(said, 'good', done ? 5000 : 10000);
      return r;
    } catch (err) {
      if (abort.signal.aborted) { if (stopped !== '') toast(stopped || `${g.entry.model}: ${title} stopped.`, 'warn', 8000); }
      else g.error(err, title);
      return null;
    } finally {
      offClose?.();
      if (hold !== false) g.client.hold = null;
      end(g, job);
    }
  })();
  return job.finished;
}
