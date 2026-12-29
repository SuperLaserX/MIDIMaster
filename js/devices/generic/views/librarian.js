// Branch Library: record SysEx dumps from the device, keep them in the browser, send them
// back, and import or export .syx files. Works with any instrument that dumps SysEx.
//
// def.files: [{kind, label, accept ('.dat'), ext, identify(bytes, fileName) -> {name, notes} | null,
//              actions: [{label, title, needs, available(g), run(api, entry)}], rename(bytes, name) -> {bytes, name}}]
// keeps files that are not SysEx (e.g. SYSTEM-8 PLUG-OUT containers) as entries of their own kind,
// with the definition's actions on them (install into a slot...); rename (opt-in): a name kept inside the bytes
// follows Rename (e.g. a named drum kit's SysEx, groove/kits.js); patches(bytes) -> [{object, name, data, tags}]
// (opt-in): the entry's sounds as editor objects, so it can be ticked for the bulk Add to Head Library.

import { h, clear, toast, formDialog, confirmDialog, dialog, downloadBlob, pickFiles, safeFileName, badge, keepScroll } from '../../../core/ui/dom.js';
import { niceName } from '../../../core/mainlib/format.js';
import { emptyState } from '../../../core/ui/states.js';
import { splitSysex, manufacturerName, manufacturerId, describeMessage } from '../../../core/midi/describe.js';
import { hex } from '../../../core/bits.js';
import { isDamagedRoland, DAMAGED } from '../../../core/midi/roland.js';
import { waitUntil } from '../../../core/midi/schedule.js';
import { fullDumpSteps, noDumpText, optionalGroups, estimateSeconds, durationText } from '../fulldump.js';
import { startCapture, startCompleteDump, startMissingParts, forgetMissing, missingText, joinMsgs } from '../dumpjob.js';
import { dumpFamily, missingOf } from '../dumpparts.js';
import { watchAnswer } from '../answers.js';
import { sysexMessages, isSmf } from '../../../core/midi/smf.js';
import { mainLibraryPanel } from './mainlib-panel.js';
import { importFromMainLibrary } from './mainlib-pick.js';
import { objectApi } from '../objects.js';
import { beforeWrite } from '../beforewrite.js';
import { sendPaceBps } from '../speedtest.js';

const QUIET_MS = 2500;
const PATIENCE_MS = 180000; // a dump started on the panel: when nothing at all came by then, the recording ends and says so

export function librarianView(root, g, params = {}) {
  const lib = g.host.library;
  const device = g.entry.id;
  const st = { items: [], sending: false, asking: false, open: null, checked: new Set() }; // checked: entry ids (bulk Add to Head Library); asking: def.sendQuestion open
  let dumpBtn = null;
  let reqBtn = null;
  const list = h('div.lib-part');
  const captureBox = h('div.lib-part');
  const openBox = h('div.lib-part');
  const ml = mainLibraryPanel(g, { sendMessages });

  async function refresh() {
    // newest first; the entries of one dump (one created time) in the order they were saved
    st.items = (await lib.list(device)).sort((a, b) => b.created - a.created || a.id - b.id);
    for (const id of st.checked) if (!st.items.some((e) => e.id === id)) st.checked.delete(id);
    // the open entry got its missing parts: shown as it is now
    const was = st.open?.entry, now = was?.dump && st.items.find((e) => e.id === was.id);
    if (now && JSON.stringify(now.dump) !== JSON.stringify(was.dump)) { const items = itemsOf(now.bytes); st.open = { entry: now, items, selected: new Set(items.map((_, i) => i)) }; keepScroll(openBox, renderOpen); }
    renderList();
  }

  // ------------------------------------------------------------ dumps (background jobs, ../dumpjob.js)
  // A recording or a complete dump belongs to the device, not to this page: it goes on while other
  // pages are shown, this page shows it again when opened, and it saves itself when it is done.
  const jobEls = { job: null };
  function renderJob(job) {
    if (!job) { jobEls.job = null; clear(captureBox); return; }
    if (jobEls.job !== job) {
      jobEls.job = job;
      jobEls.title = h('b.grow', '');
      jobEls.info = h('div.small.mono', '');
      jobEls.bar = h('div');
      jobEls.time = h('span.small.muted', '');
      clear(captureBox).append(h('div.card.col.capture',
        h('div.row', h('span.spinner'), jobEls.title, jobEls.time,
          job.kind === 'transfer' ? null : h('button.btn.small.primary', { title: 'Stop now and save what has arrived', onclick: () => job.stop(true) }, 'Stop and save'),
          job.kind === 'transfer'
            ? h('button.btn.small.danger', { title: 'Stop the transfer', onclick: async () => { if (await confirmDialog('Stop', job.direction === 'read' ? `Stop ${job.title}? ${job.stopped ?? 'What was read so far is not kept.'}` : `Stop ${job.title}? What was sent so far stays incomplete on the ${g.entry.model}.`, 'Stop', true)) job.stop(); } }, 'Stop')
            : h('button.btn.small', { title: 'Stop and discard what has arrived', onclick: async () => { if (job.count < 50 || await confirmDialog('Cancel', `Discard the ${job.count} messages received so far?`, 'Discard', true)) job.stop(false); } }, 'Cancel')),
        job.text ? h('div.small.muted', job.text) : null,
        job.kind === 'dump' || job.kind === 'transfer' ? h('div.progress', jobEls.bar) : null,
        jobEls.info,
        h('div.small.muted', 'You can use other pages meanwhile. A message tells you when it is saved.')));
    }
    jobEls.title.textContent = job.kind === 'dump'
      ? `${job.title} ${job.step.i + 1}/${job.step.n}: ${job.step.label}${job.left != null ? ` (${durationText(job.left)} left)` : ''}`
      : job.kind === 'transfer' ? `${job.title}: ${job.percent ?? 0} %${job.step.label ? `, ${job.step.label}` : ''}` : job.title;
    jobEls.bar.style.width = `${job.percent ?? 0}%`;
    jobEls.time.textContent = `started ${new Date(job.started).toLocaleTimeString()}`;
    jobEls.info.textContent = `${job.count} message(s), ${job.bytes} bytes ${job.kind === 'transfer' && job.direction !== 'read' ? 'sent' : 'received'}${job.kind === 'capture' ? `. Last: ${job.last}` : ''}`;
  }

  function record(requestBytes = null, opts = {}) {
    if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running. Wait for it, or stop it first.`, 'warn'); return; }
    try {
      startCapture(g, {
        requestBytes, splitSysex, quiet: QUIET_MS, ...opts,
        text: opts.text || (requestBytes ? 'Request sent, waiting for the reply.' : `Start the dump on the ${g.entry.model} now (usually under MIDI, Utility or System). Recording stops ${QUIET_MS / 1000} s after the last message.${requestBytes ? '' : ` If nothing arrives in ${PATIENCE_MS / 60000} minutes, it ends.`}`),
        ...(requestBytes ? {} : { patience: PATIENCE_MS }),
      });
    } catch (err) { g.error(err, 'Record'); }
  }

  // ------------------------------------------------------------ complete dump
  // The definition's fullDump requests in turn (see ../fulldump.js); devices without mapped
  // requests record a front-panel "dump all" instead.
  const fullSteps = () => fullDumpSteps(g.def);
  const noDump = noDumpText(g.def, g.entry.model); // nothing to dump: the button is off and says why

  // requests and complete dumps need SysEx (def.requestNeeds overrides) where the connection matters (def.link)
  const reqNeeds = () => g.def?.requestNeeds ?? 'sysex';
  const blocked = () => (g.cannot ? g.cannot(reqNeeds()) : null);

  // def.completeDump(g, {standard}): a device whose complete dump is not (only) SysEx requests (a
  // network link, samples) runs its own; standard() is the usual flow below, for one that adds to it.
  // def.completeDumpTitle: the button's tooltip for it.
  async function completeDump() {
    if (noDump) { toast(noDump, 'warn', 6000); return; }
    if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running. Wait for it, or stop it first.`, 'warn'); return; }
    if (typeof g.def?.completeDump === 'function') {
      try { await g.def.completeDump(g, { standard: standardDump }); } catch (err) { g.error(err, 'Complete dump'); }
      return;
    }
    await standardDump();
  }

  async function standardDump() {
    if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running. Wait for it, or stop it first.`, 'warn'); return; }
    if (fullSteps() && blocked()) { toast(blocked(), 'warn', 6000); return; }
    if (st.sending) return;
    let steps = fullSteps();
    if (!steps) {
      // def.panelDump: a device without dump requests says how its complete dump is started on the
      // unit: 'text' or {text, quiet (ms between messages it may take), expect (messages in it)}
      const pd = typeof g.def?.panelDump === 'string' ? { text: g.def.panelDump } : g.def?.panelDump;
      const quiet = pd?.quiet ?? QUIET_MS;
      record(null, {
        name: 'Complete dump', notes: 'complete dump started on the device',
        quiet, expect: pd?.expect ?? null,
        text: pd ? `Start the complete dump on the ${g.entry.model} now: ${pd.text}. Recording stops ${pd.expect ? 'when it is complete, or ' : ''}${quiet / 1000} s after the last message. If nothing arrives in ${PATIENCE_MS / 60000} minutes, it ends.`
          : `Start a complete dump on the ${g.entry.model} now: the option that sends everything (All, All Data, Bulk Dump All...) under MIDI, Utility or System. Recording stops ${QUIET_MS / 1000} s after the last message. If nothing arrives in ${PATIENCE_MS / 60000} minutes, it ends.`,
      });
      return;
    }
    if (!g.connected) { toast('First select the MIDI ports on the Connect page.', 'warn'); return; }
    // optional groups (e.g. ROM banks) are chosen here, all ticked: a complete dump holds everything
    const groups = optionalGroups(steps);
    const boxes = groups.map(() => h('input', { type: 'checkbox', checked: true }));
    const timed = steps.some((s) => s.seconds);
    const estimate = h('div.small');
    const chosen = () => steps.filter((s) => !s.optional || boxes[groups.findIndex((x) => x.steps.includes(s))].checked);
    const showEstimate = () => { estimate.textContent = `${timed ? `Takes ${durationText(estimateSeconds(chosen()))}` : 'Can take a few minutes'}. It runs in the background and saves itself.`; };
    boxes.forEach((b) => b.addEventListener('change', showEstimate));
    showEstimate();
    const sp = g.measuredSpeed?.();
    const pace = `Pace: requests go out ${g.client.s.minGap} ms apart (${sp ? `measured on the Connect page, ${new Date(sp.measured).toLocaleDateString()}` : 'the DIN-MIDI default. To find the pace of this connection, click Measure speed on the Connect page'}).${g.def?.fullDumpPace ? ` ${g.def.fullDumpPace}` : ''}`;
    const mandatory = [...new Set(steps.filter((s) => !s.optional).map((s) => s.group || s.label))];
    // "Also add the sounds to the Head Library": ticked when a library folder is selected (else the sounds would stay
    // in this browser: the person ticks it knowingly). The add uses the defaults: each bank its own sub-library.
    let headLib = null;
    // (a Head Library that does not open within 2 s: no tick; the saved dump's message still offers the add)
    try { headLib = await Promise.race([g.host.shell?.mainLibrary?.(), new Promise((r) => setTimeout(() => r(null), 2000))]); } catch { headLib = null; }
    const headBox = headLib ? h('input', { type: 'checkbox', checked: headLib.state === 'connected' }) : null;
    const ok = await dialog('Complete dump', h('div.col',
      h('p.small', `Reads everything from the ${g.entry.model} into the Branch Library, ${g.def?.dumpKeeps ? 'in one entry' : 'one entry per bank of sounds'}. Nothing on the ${g.entry.model} changes.`),
      h('details.small', h('summary', `What is read (${mandatory.length} part${mandatory.length === 1 ? '' : 's'})`), h('div.small.muted', `${mandatory.join('; ')}.`)),
      g.def?.fullDumpNote ? h('p.small', g.def.fullDumpNote) : null,
      groups.length ? h('div.col', groups.map((x, i) => h('label.row', boxes[i], `${x.group} (${x.steps.length} request${x.steps.length === 1 ? '' : 's'}${x.seconds ? `, ${durationText(x.seconds)}` : ''})`))) : null,
      headBox ? h('label.row.check', { title: `Each bank becomes its own sub-library, named after the ${g.entry.model}.${headLib.state === 'connected' ? '' : ' No library folder is selected: the Head Library keeps them in this browser.'}` }, headBox, h('span', g.def?.dumpKeeps ? `Also add ${g.def.dumpKeeps} to the Head Library` : 'Also add the sounds to the Head Library')) : null,
      h('div.small.muted', { title: pace }, `Pace: ${g.client.s.minGap} ms between requests${sp ? ' (measured)' : ''}.`),
      estimate), [{ label: 'Cancel', value: false }, { label: 'Start', value: true, primary: true }]);
    if (!ok) return;
    steps = chosen();
    try { startCompleteDump(g, steps, { headLibrary: !!headBox?.checked }); } catch (err) { g.error(err, 'Complete dump'); }
  }

  // ------------------------------------------------------------ requests
  const reqSel = h('select');
  const reqHex = h('input', { type: 'text', class: 'mono', placeholder: 'F0 ... F7 (dump request, use the device ID and channel the unit expects)', style: { minWidth: 'min(360px, 100%)' } });
  const requests = g.def?.requests || [];
  clear(reqSel).append(h('option', { value: '' }, requests.length ? 'Select a dump request...' : 'Custom request (type it)'),
    ...requests.map((r, i) => h('option', { value: String(i) }, r.label)));
  function requestBytes() {
    if (reqSel.value !== '') {
      const r = requests[Number(reqSel.value)];
      return Uint8Array.from(r.bytes(g.ctx));
    }
    const b = reqHex.value.trim().split(/[\s,]+/).filter(Boolean).map((x) => parseInt(x, 16));
    if (!b.length || b.some((x) => Number.isNaN(x) || x < 0 || x > 255) || b[0] !== 0xf0 || b[b.length - 1] !== 0xf7) throw new Error('Enter a SysEx message as hex bytes, from F0 to F7.');
    return Uint8Array.from(b);
  }

  // ------------------------------------------------------------ send / files
  // A Roland or Boss message with a wrong checksum is never sent (isDamagedRoland), whatever the definition.
  // Before sending a dump back, a definition may change its messages:
  //   def.rewriteOnSend(bytes, ctx) -> [msgs] | null   messages sent instead of this one (an EX5 voice bulk into
  //                                                    a memory slot becomes its panel STORE sequence: a bulk store
  //                                                    keeps the slot's old size); paced by def.gapAfter
  //   def.skipOnSend(bytes, ctx) -> reason | null      a message that must not be sent back as it is; left out,
  //                                                    and the toast says so
  //   def.sendItems: true                              a whole entry goes out as its items' messages, not its
  //                                                    stored bytes (items that send a message twice: renderOpen)
  // and while sending:
  //   def.awaitOnSend(bytes, ctx) -> {answer(raw) -> bool, ok(raw) -> bool, timeout} | null
  //                                                    wait for the unit's answer to this message before the next
  //                                                    one (an MS2000 program write keeps it busy about a second and
  //                                                    answers 21 / 22); answers that are not ok count as refused,
  //                                                    no answer within timeout (ms, default 5000) as unanswered
  // and before anything goes:
  //   def.sendQuestion(msgs, ctx) -> text | {title, text, more, ok} | null   (opt-in) asked with Cancel (msgs: what
  //                                                    would go, after the hooks above): a unit that must be put into
  //                                                    a receive mode first (the TherapSID's "rE"); more: the details
  //                                                    behind "More"; dumpFirst: a button "Complete dump first" (it
  //                                                    dumps, then asks again). opts.asked: the caller already asked its own
  //                                                    question for this send (the Head Library's sendAll.question)
  //   def.beforeWrite(api, msgs, {dumpAsked}) -> Promise<bool>   (opt-in) reads and keeps what they replace: beforewrite.js
  async function sendMessages(title, given, { asked = false } = {}) {
    if (st.sending || st.asking) return;
    if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return; }
    const all = [];
    const skipped = new Map(); // reason -> count
    for (const m of given) {
      if (isDamagedRoland(m)) { skipped.set(DAMAGED, (skipped.get(DAMAGED) || 0) + 1); continue; }
      let instead = null;
      try { instead = g.def?.rewriteOnSend?.(m, g.ctx) || null; } catch { instead = null; }
      if (instead?.length) all.push(...instead.map((x) => Uint8Array.from(x)));
      else all.push(m);
    }
    let msgs = all.filter((m) => {
      let why = null;
      try { why = g.def?.skipOnSend?.(m, g.ctx) || null; } catch { why = null; }
      if (why) skipped.set(why, (skipped.get(why) || 0) + 1);
      return !why;
    });
    if (skipped.size) toast(`Left out: ${[...skipped].map(([why, n]) => `${n} ${why}`).join('; ')}.`, 'info', 6000);
    // def.tidySend(messages, ctx): the whole list once more before it goes (one store after many writes, not one each)
    if (msgs.length && g.def?.tidySend) msgs = g.def.tidySend(msgs, g.ctx);
    if (!msgs.length) { toast(given.length ? 'Nothing left to send.' : 'Nothing is selected.', 'warn'); return; }
    if (msgs.some((m) => m[0] === 0xf0) && g.cannot?.('sysex')) { toast(g.cannot('sysex'), 'warn', 6000); return; }
    let dumpAsked = false;
    if (!asked && g.def?.sendQuestion) {
      let q = null;
      try { q = g.def.sendQuestion(msgs, g.ctx) || null; } catch { q = null; }
      if (q) {
        st.asking = true;
        let go = false;
        try { go = await askBeforeSend(q); } finally { st.asking = false; }
        if (!go) return;
        dumpAsked = !!q.dumpFirst;
      }
    }
    if (g.def?.beforeWrite) { // before anything goes: only reads
      st.asking = true;
      try { if (!(await beforeWrite(g, g.def.objects?.[0], msgs, { dumpAsked }))) return; } finally { st.asking = false; }
    }
    st.sending = true;
    const bar = h('div');
    const box = h('div.card.col', h('div.small', `Sending ${title} (${msgs.length} message(s))`), h('div.progress', bar));
    captureBox.prepend(box);
    try {
      let last = null;
      let refused = 0;
      let reason = ''; // the unit's own word for the first refusal (def.refusal)
      // a unit whose answers are not waited for (no def.awaitOnSend): its refusals are heard all the same
      const heard = g.def?.awaitOnSend ? null : watchAnswer(g, [], { ms: 1000 });
      let unanswered = 0;
      const pace = sendPaceBps(g);
      for (let i = 0; i < msgs.length; i++) {
        // a long message needs time to go out before the next: the device's measured pace (Connect
        // page) or the DIN-MIDI default; the long-message pace a speed test measured when that is faster than the
        // reply speed (speedtest.js sendPaceBps); scheduled by the client, so a background tab is not slowed
        const gapAfter = (msgs[i].length / pace) * 1000;
        let wait = null;
        try { wait = g.def?.awaitOnSend?.(msgs[i], g.ctx) || null; } catch { wait = null; }
        if (wait) {
          // the next message waits for the unit's answer to this one
          let answer = null;
          try {
            await g.client.request(msgs[i], {
              gapAfter,
              timeout: wait.timeout ?? 5000,
              match: (_m, raw) => { if (raw && wait.answer(raw)) { answer = raw; return true; } return false; },
            });
            if (wait.ok && !wait.ok(answer)) { refused++; try { reason ||= g.def.refusal?.(answer, g.ctx) || ''; } catch { /* no reason */ } }
          } catch (err) { if (err?.cancelled) throw err; unanswered++; }
          last = null;
        } else {
          const r = await g.client.send(msgs[i], { gapAfter });
          last = r?.at ?? last;
        }
        bar.style.width = `${Math.round(((i + 1) / msgs.length) * 100)}%`;
      }
      if (last) await waitUntil(last);
      if (heard && g.def?.refusal) { heard.sent(); reason = (await heard.done) || ''; }
      // def.afterSend(api, messages) -> {lost, unread} (labels): a unit that can lose what it is sent has it read back
      const back = g.def?.afterSend ? await g.def.afterSend(objectApi(g, g.def.objects[0]), msgs) : null;
      const faults = [refused || reason ? `${refused ? `${refused} ` : ''}refused by the ${g.entry.model}${reason ? ` (${reason})` : ''}` : '', unanswered ? `${unanswered} not answered` : '',
        back?.lost?.length ? `not kept: ${back.lost.join(', ')}` : '', back?.unread?.length ? `could not be read back: ${back.unread.join(', ')}` : ''].filter(Boolean);
      if (faults.length) toast(`Sent ${title}, but ${faults.join('; ')}.`, 'warn', 10000);
      else toast(`Sent ${title}`, 'good');
    } catch (err) { g.error(err, 'Send'); } finally { st.sending = false; box.remove(); }
  }

  /** def.sendQuestion's answer: true to send. */
  async function askBeforeSend(q) {
    const { title = 'Send', text = '', more = '', ok = 'Send', dumpFirst = false } = typeof q === 'string' ? { text: q } : q;
    const steps = dumpFirst ? fullDumpSteps(g.def) : null;
    for (;;) {
      const said = await dialog(title, h('div.col', h('p', text), more ? h('details.note-more.small.muted', h('summary', ''), h('div', more)) : null),
        [{ label: 'Cancel', value: false }, ...(dumpFirst && steps?.length ? [{ label: 'Complete dump first', value: 'dump', primary: true }] : []), { label: ok, value: true, danger: true }]);
      if (said !== 'dump') return !!said;
      try { await startCompleteDump(g, steps); } catch (err) { g.error(err, 'Complete dump'); }
      if (g.destroyed) return false;
    }
  }

  // ------------------------------------------------------------ contents of an entry
  // A dump split into items: the definition's libraryItems(msgs) groups messages into the
  // objects they hold (patches, performances...); otherwise each message is one item.
  // Item: {key, label, name, object, msgs, data?}; an item with data and empty msgs opens in the editor with its data.
  const decode = () => g.def?.describe || g.host.shell?.device?.instance?.decode;
  function itemsOf(bytes) {
    const msgs = sysexMessages(bytes); // older entries may hold a whole MIDI file
    const bad = msgs.filter(isDamagedRoland); // shown and kept, never read or sent
    const grouped = g.def?.libraryItems?.(bad.length ? msgs.filter((m) => !bad.includes(m)) : msgs, g.ctx);
    if (grouped?.length) return [...grouped, ...bad.map((m, i) => ({ key: `damaged:${i}`, label: 'Damaged message (wrong checksum)', name: '', msgs: [m] }))];
    return msgs.map((m, i) => ({ key: String(i), label: describeMessage(m, decode()), name: '', msgs: [m] }));
  }

  /** Show what an entry (or an unsaved file: entry without id) holds; all items selected. */
  function openEntry(e) {
    const items = itemsOf(e.bytes);
    st.open = { entry: e, items, selected: new Set(items.map((_, i) => i)) };
    renderOpen();
    renderList();
    openBox.scrollIntoView?.({ block: 'nearest' });
  }

  /** What the complete dump of this entry did not bring, with the way to read it (dumpparts.js). */
  function missingLine(entry) {
    const gaps = missingOf(dumpFamily(st.items, entry));
    if (!entry.id || !gaps.length) return null;
    const no = gaps.find((x) => x.why);
    return h('div.row.lib-missing',
      h('span.small', { title: missingText(gaps) }, `${gaps.length} part${gaps.length === 1 ? '' : 's'} of this complete dump ${gaps.length === 1 ? 'is' : 'are'} missing: ${gaps.slice(0, 2).map((x) => x.label).join(', ')}${gaps.length > 2 ? '...' : ''}${no ? ` (${no.why})` : ''}`),
      h('button.btn.small', { disabled: !!g.job || !!blocked(), title: blocked() || `Ask the ${g.entry.model} for these parts only and add them to the entries of this dump. They come as the unit holds them now.`, onclick: () => startMissingParts(g, entry).catch((err) => g.error(err, 'Read the missing parts')) }, 'Read the missing parts'),
      h('button.btn.small', { title: `Do not show this again for this dump. Memories that are empty on the ${g.entry.model} give no answer.`, onclick: () => forgetMissing(g, entry).then(refresh).catch((err) => g.error(err, 'Dismiss')) }, 'Dismiss'));
  }

  function renderOpen() {
    const o = st.open;
    if (!o) { clear(openBox); return; }
    const { entry, items, selected } = o;
    const chosen = () => items.filter((_, i) => selected.has(i));
    // Everything selected: the dump exactly as stored. A selection: the items' messages, which a
    // definition may rebuild (e.g. single-program writes taken out of an all-programs dump).
    // def.sendItems: the items' messages even when everything is selected (a unit that must get a message twice:
    // the Sequential Pro 3 / Take 5 / Prophet-5 Rev4 tunings), then any stored message no item holds.
    const chosenMsgs = () => {
      if (selected.size !== items.length) return chosen().flatMap((it) => it.msgs);
      const stored = sysexMessages(entry.bytes);
      if (!g.def?.sendItems) return stored;
      const out = items.flatMap((it) => it.msgs);
      const held = new Set(out.map((m) => Array.from(m).join(',')));
      return [...out, ...stored.filter((m) => !held.has(Array.from(m).join(',')))];
    };
    const all = selected.size === items.length;
    const count = h('span.small.muted', `${selected.size} of ${items.length} selected, ${chosenMsgs().reduce((a, m) => a + m.length, 0)} bytes`);
    const objects = new Map((g.def?.objects || []).map((x) => [x.key, x]));
    const rows = items.map((it, i) => {
      const box = h('input', { type: 'checkbox', checked: selected.has(i), onclick: (ev) => ev.stopPropagation(), onchange: () => { if (box.checked) selected.add(i); else selected.delete(i); keepScroll(openBox, renderOpen); } });
      const obj = it.object ? objects.get(it.object) : null;
      return h('tr' + (selected.has(i) ? '.sel' : ''), { onclick: () => { box.checked = !box.checked; box.dispatchEvent(new Event('change')); } },
        h('td', box),
        h('td.mono.muted', String(i + 1)),
        h('td', it.label),
        h('td', it.name || ''),
        h('td.mono.roomy', String(it.msgs.length)),
        h('td.mono.roomy', String(it.msgs.reduce((a, m) => a + m.length, 0))),
        h('td.row', obj && (obj.fromSyx || heldOnly(it)) ? h('button.btn.small', { title: `Load into the ${obj.page || obj.label} page (nothing is sent)`, onclick: (ev) => { ev.stopPropagation(); openInEditor(obj, it); } }, 'Open in editor') : null));
    });
    clear(openBox).append(h('div.card.col.lib-open',
      h('div.card-head', h('h2.grow', entry.name, entry.id ? null : h('span.small.muted', '  (file, not in the library)')),
        h('button.btn.small', { onclick: () => { st.open = null; renderOpen(); renderList(); } }, 'Close')),
      missingLine(entry),
      h('div.row',
        h('button.btn.small', { onclick: () => { if (all) selected.clear(); else items.forEach((_, i) => selected.add(i)); keepScroll(openBox, renderOpen); } }, all ? 'Select none' : 'Select all'),
        count,
        h('span.grow'),
        h('button.btn.primary', { disabled: !selected.size || st.sending, onclick: () => {
          const msgs = chosenMsgs();
          // items with data but no messages of their own (heldOnly): nothing of theirs can go alone
          if (!msgs.length && chosen().some(heldOnly)) { toast('These items have no message of their own: open one in the editor and send it from there.', 'info', 6000); return; }
          sendMessages(selected.size === items.length ? `"${entry.name}"` : `${selected.size} of ${items.length} items from "${entry.name}"`, msgs);
        } }, `Send selected (${selected.size})`),
        h('button.btn', { disabled: !selected.size, onclick: () => downloadBlob(joinMsgs(chosenMsgs()), `${safeFileName(all ? entry.name : `${entry.name} (${selected.size} items)`)}.syx`, 'application/octet-stream') }, 'Export selected'),
        h('button.btn', { disabled: !selected.size, onclick: saveSelection }, entry.id ? 'Save selected as new entry' : 'Save to library'),
        h('button.btn', { disabled: !selected.size, title: 'Turn the selected items into Head Library patches (readable JSON with every setting)', onclick: () => ml.addMessages(all ? entry.name : `${entry.name} (${selected.size} items)`, chosenMsgs()) }, 'Add to Head Library')),
      h('div.small.muted', 'Click rows to select what to send.'),
      h('div.table-wrap.lib-items', h('table.list',
        h('thead', h('tr', h('th', ''), h('th', '#'), h('th', 'Item'), h('th', 'Name'), h('th.roomy', 'Messages'), h('th.roomy', 'Bytes'), h('th', ''))),
        h('tbody', rows)))));

    async function saveSelection() {
      const name = all ? entry.name : `${entry.name} (${selected.size} items)`;
      const r = await formDialog('Save to library', [{ key: 'name', label: 'Name', value: name }], 'Save');
      if (!r) return;
      const id = await lib.put({ device, name: r.name || name, bytes: joinMsgs(chosenMsgs()), kind: 'sysex', notes: entry.id ? `Selected from "${entry.name}"` : entry.notes || '' });
      toast('Saved in the library', 'good');
      await refresh();
      const saved = st.items.find((x) => x.id === id);
      if (saved) openEntry(saved);
    }
  }

  // An item with data and no messages of its own (a TherapSID preset: the unit has no message for one, its data is
  // cut from the whole memory's dump) opens with its data; any other through the object's fromSyx.
  function heldOnly(it) { return !!it.data && !it.msgs?.length; }
  function openInEditor(obj, it) {
    const d = heldOnly(it) ? Uint8Array.from(it.data) : obj.fromSyx(it.msgs);
    if (!d) { toast(`No ${obj.label.toLowerCase()} found in "${it.label}".`, 'warn'); return; }
    g.setObjectData(obj.key, d);
    toast(`${it.label} is in the ${obj.page || obj.label} page. Nothing was sent: use its send or store buttons to put it on the ${g.entry.model}.`, 'info', 6000);
    g.nav(obj.key);
  }

  // ------------------------------------------------------------ files that are not SysEx (def.files)
  const fileKinds = g.def?.files || [];
  const fileKind = (e) => (e.kind && e.kind !== 'sysex' ? fileKinds.find((k) => k.kind === e.kind) || { kind: e.kind, label: e.kind, actions: [] } : null);
  async function importBinary(kind) {
    const files = await pickFiles(kind.accept || '', true);
    if (!files?.length) return;
    let n = 0;
    for (const f of files) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let id = null;
      try { id = kind.identify ? kind.identify(bytes, f.name) : { name: f.name }; } catch (err) { toast(`${f.name}: ${err.message}`, 'warn', 6000); continue; }
      if (!id) { toast(`${f.name} is not a ${kind.label} file.`, 'warn', 6000); continue; }
      await lib.put({ device, name: id.name || f.name, bytes, kind: kind.kind, notes: id.notes || `Imported from ${f.name}` });
      n++;
    }
    if (n) { toast(`${n} ${kind.label} file${n === 1 ? '' : 's'} added`, 'good'); await refresh(); }
  }
  function runFileAction(a, e) {
    const why = a.needs && g.cannot?.(a.needs);
    if (why) { toast(why, 'warn', 6000); return; }
    const api = objectApi(g, (g.def?.objects || [])[0] || { key: 'file', label: 'File', params: [] }, { refresh: () => refresh() });
    Promise.resolve(a.run(api, e)).then(() => refresh()).catch((err) => g.error(err, a.label));
  }

  async function importFiles(files) {
    const ids = [];
    for (const f of files) {
      const raw = new Uint8Array(await f.arrayBuffer());
      const msgs = sysexMessages(raw); // a MIDI file is stored as the SysEx it holds
      if (!msgs.length) { toast(`${f.name}: no SysEx messages found`, 'warn'); continue; }
      ids.push(await lib.put({ device, name: niceName(f.name.replace(/\.(syx|mid|midi|bin)$/i, '')), bytes: joinMsgs(msgs), kind: 'sysex', notes: `Imported from ${f.name}${isSmf(raw) ? ' (the SysEx of a MIDI file)' : ''}` }));
    }
    if (!ids.length) return;
    toast(`${ids.length} file(s) imported`, 'good');
    await refresh();
    const one = ids.length === 1 && st.items.find((x) => x.id === ids[0]);
    if (one) openEntry(one);
  }

  /** Look inside a .syx file without adding it to the library. */
  async function openFile() {
    const files = await pickFiles('.syx,.mid,.midi,.bin', false);
    if (!files?.length) return;
    const f = files[0];
    const msgs = sysexMessages(new Uint8Array(await f.arrayBuffer()));
    if (!msgs.length) { toast(`${f.name}: no SysEx messages found`, 'warn'); return; }
    openEntry({ name: niceName(f.name.replace(/\.(syx|mid|midi|bin)$/i, '')), bytes: joinMsgs(msgs), notes: `Imported from ${f.name}` });
  }

  /** Delete the ticked entries at once (the user, 2026-12-02: select several and remove them in bulk). */
  async function deleteEntries(entries) {
    const n = entries.length;
    const names = entries.slice(0, 5).map((e) => `"${e.name}"`).join(', ') + (n > 5 ? ` and ${n - 5} more` : '');
    if (!(await confirmDialog(`Delete ${n} entr${n === 1 ? 'y' : 'ies'}`, `Delete ${names} from the ${g.entry.model} Branch Library? This cannot be undone (what was added to the Head Library stays there).`, 'Delete', true))) return;
    g.setBusy(1, `Deleting ${n} entries`);
    try { for (const e of entries) await lib.remove(e.id); } finally { g.setBusy(0); }
    for (const e of entries) st.checked.delete(e.id);
    if (st.open && entries.some((e) => e.id === st.open.entry.id)) { st.open = null; renderOpen(); }
    await refresh();
    toast(`${n} entr${n === 1 ? 'y' : 'ies'} deleted.`, 'good');
  }

  function renderList() {
    if (!st.items.length) { clear(list).append(emptyState({ icon: 'book', title: 'The library is empty', text: g.def?.sendOnly || noDump ? 'Import .syx files.' : fullDumpSteps(g.def) ? 'Make a complete dump, record a dump from the unit, or import .syx files.' : 'Record a dump from the unit or import .syx files.' })); return; }
    // SysEx dumps, and entries of a file kind whose def.files entry gives Head Library patches (patches(bytes))
    const sysexItems = st.items.filter((e) => !fileKind(e) || fileKind(e).patches);
    const checked = sysexItems.filter((e) => st.checked.has(e.id));
    const all = h('input', {
      type: 'checkbox', title: 'Select every dump', checked: !!sysexItems.length && checked.length === sysexItems.length,
      onchange: () => { for (const e of sysexItems) { if (all.checked) st.checked.add(e.id); else st.checked.delete(e.id); } keepScroll(list, renderList); },
    });
    const pick = (e) => {
      const box = h('input', { type: 'checkbox', checked: st.checked.has(e.id), title: 'Select for Add to Head Library', onchange: () => { if (box.checked) st.checked.add(e.id); else st.checked.delete(e.id); keepScroll(list, renderList); } });
      return h('td', box);
    };
    // the device of every entry here: a tag, so a name can be just the bank ("ROM M")
    const tag = () => badge(g.entry.model, '', { title: `From the ${g.entry.title}` });
    const bulk = checked.length ? h('div.row.ml-bulk',
      h('b', `${checked.length} selected`),
      h('button.btn.small.primary', { title: 'Turn the selected dumps into Head Library patches: each its own sub-library, or all in one', onclick: () => ml.addEntries(checked) }, 'Add to Head Library...'),
      h('button.btn.small', { onclick: () => { st.checked.clear(); keepScroll(list, renderList); } }, 'Clear selection'),
      h('button.btn.small.danger', { title: 'Delete the selected dumps from this Branch Library', onclick: () => deleteEntries(checked).catch((err) => g.error(err, 'Delete')) }, `Delete ${checked.length}...`)) : null;
    // Rename in place: F2 in the row, the Rename button, or a click on the name of the open entry puts a text box
    // where the name is. Enter keeps the name, Esc leaves it as it was.
    const startRename = (e) => { st.renaming = e.id; keepScroll(list, renderList); };
    const f2 = (e) => (ev) => { if (ev.key === 'F2' && st.renaming !== e.id) { ev.preventDefault(); startRename(e); } };
    const renameTo = async (e, typed) => {
      const name = String(typed).trim();
      st.renaming = null;
      st.focusName = e.id; // the keys go on in the row
      if (!name || name === e.name) { keepScroll(list, renderList); return; }
      const out = fileKind(e)?.rename?.(e.bytes, name); // a name kept inside the bytes follows
      await lib.update(e.id, out ? { name: out.name ?? name, bytes: out.bytes } : { name });
      if (st.open?.entry.id === e.id) { st.open.entry.name = out?.name ?? name; renderOpen(); }
      await refresh();
    };
    const nameBox = (e) => {
      const inp = h('input.rename-box', { type: 'text', value: e.name, 'aria-label': `Name of ${e.name}`, title: 'Enter keeps the name. Esc leaves it as it was.', onclick: (ev) => ev.stopPropagation() });
      let done = false;
      const end = (keep) => { if (done) return; done = true; renameTo(e, keep ? inp.value : e.name).catch((err) => g.error(err, 'Rename')); };
      inp.addEventListener('keydown', (ev) => {
        ev.stopPropagation?.(); // the keys are the text box's own
        if (ev.key === 'Enter') { ev.preventDefault(); end(true); } else if (ev.key === 'Escape') { ev.preventDefault(); end(false); }
      });
      inp.addEventListener('blur', () => end(true));
      st.renameBox = inp;
      return inp;
    };
    const renameBtn = (e) => h('button.btn.small', { title: 'Change the name here (F2)', dataset: { rename: String(e.id) }, onclick: () => startRename(e) }, 'Rename');
    clear(list).append(bulk, h('div.table-wrap', h('table.list',
      h('thead', h('tr', h('th', sysexItems.length ? all : ''), h('th', 'Name'), h('th.roomy', 'Items'), h('th.roomy', 'Messages'), h('th.roomy', 'Size'), h('th.roomy', 'From'), h('th.roomy', 'Saved'), h('th', ''))),
      h('tbody', st.items.map((e) => {
        const fk = fileKind(e);
        if (fk) {
          return h('tr', { onkeydown: f2(e) },
            fk.patches ? pick(e) : h('td', ''),
            h('td', st.renaming === e.id ? nameBox(e) : h('span.rename-target', { title: 'Rename (F2)', onclick: () => startRename(e) }, e.name), e.notes ? h('div.small.muted', e.notes) : null, h('div.brief.small.muted', `${fk.label} file, ${e.bytes.length} bytes, ${new Date(e.created).toLocaleString()}`)),
            h('td.roomy', fk.label), h('td.mono.roomy', '-'), h('td.mono.roomy', `${e.bytes.length}`), h('td.small.roomy', `${fk.label} file`),
            h('td.small.roomy', new Date(e.created).toLocaleString()),
            h('td.row',
              ...(fk.actions || []).filter((a) => !a.available || a.available(g)).map((a) => h('button.btn.small.primary', { title: a.needs && g.cannot?.(a.needs) ? g.cannot(a.needs) : a.title || '', disabled: !!(a.needs && g.cannot?.(a.needs)), onclick: () => runFileAction(a, e) }, a.label)),
              h('button.btn.small', { onclick: () => downloadBlob(e.bytes, `${safeFileName(e.name)}${fk.ext || ''}`, 'application/octet-stream') }, 'Export'),
              renameBtn(e),
              h('button.btn.small.danger', { onclick: async () => { if (await confirmDialog('Delete', `Delete "${e.name}" from the library?`, 'Delete', true)) { await lib.remove(e.id); refresh(); } } }, 'Delete')));
        }
        const msgs = sysexMessages(e.bytes);
        const maker = msgs.length ? manufacturerName(manufacturerId(msgs[0])) : '';
        const isOpen = st.open?.entry.id === e.id, itemCount = itemsOf(e.bytes).length;
        return h('tr' + (isOpen ? '.sel' : ''), { onkeydown: f2(e) },
          pick(e),
          h('td', st.renaming === e.id ? nameBox(e)
            : h('a.link', { href: '#', title: isOpen ? 'Rename (F2)' : 'Show what this dump holds', dataset: { name: String(e.id) }, onclick: (ev) => { ev.preventDefault(); if (isOpen) startRename(e); else openEntry(e); } }, e.name),
          ' ', tag(), e.dump?.gaps?.length ? [' ', badge(`${e.dump.gaps.length} missing`, 'warn', { title: missingText(e.dump.gaps) })] : null, e.notes ? h('div.small.muted', e.notes) : null,
            h('div.brief.small.muted', [maker, `${itemCount} item${itemCount === 1 ? '' : 's'}`, `${e.bytes.length} bytes`, new Date(e.created).toLocaleString()].filter(Boolean).join(', '))),
          h('td.mono.roomy', String(itemCount)),
          h('td.mono.roomy', String(msgs.length)),
          h('td.mono.roomy', `${e.bytes.length}`),
          h('td.small.roomy', maker, msgs.length ? h('div.small.mono.muted', { title: hex(msgs[0].slice(0, 32)) }, hex(msgs[0].slice(0, 8))) : null),
          h('td.small.roomy', new Date(e.created).toLocaleString()),
          h('td.row',
            h('button.btn.small.primary', { title: 'Show the contents and select what to send', onclick: () => openEntry(e) }, 'Open'),
            h('button.btn.small', { onclick: () => downloadBlob(joinMsgs(sysexMessages(e.bytes)), `${safeFileName(e.name)}.syx`, 'application/octet-stream') }, 'Export'),
            renameBtn(e),
            h('button.btn.small.danger', {
              onclick: async () => {
                if (!(await confirmDialog('Delete', `Delete "${e.name}" from the library?`, 'Delete', true))) return;
                await lib.remove(e.id);
                if (st.open?.entry.id === e.id) { st.open = null; renderOpen(); }
                refresh();
              },
            }, 'Delete')));
      })))));
    // the text box takes the keys; after it, the entry's name (or its Rename button) has the focus again
    const box = st.renaming != null ? st.renameBox : null;
    st.renameBox = null;
    const back = st.focusName;
    st.focusName = null;
    if (box) setTimeout(() => { box.focus(); box.select?.(); }, 0);
    else if (back != null) setTimeout(() => (list.querySelector?.(`[data-name="${back}"]`) || list.querySelector?.(`[data-rename="${back}"]`))?.focus?.(), 0);
  }

  root.append(
    h('h1', 'Branch Library'),
    h('div.sub', `${g.entry.model} dumps, kept exactly as received. Open one to see what it holds and send all or part of it back.`),
    h('div.card.col',
      h('div.row',
        dumpBtn = g.def?.sendOnly ? null : h('button.btn.primary', { onclick: completeDump, title: g.def?.completeDumpTitle ? g.def.completeDumpTitle : fullSteps() ? `Request every kind of ${g.entry.model} data in turn and save it in the Branch Library (each bank of sounds as an entry)` : `Record a complete dump started on the ${g.entry.model}` }, 'Complete dump'),
        g.def?.sendOnly ? null : h('button.btn', { onclick: () => record() }, 'Record a dump'),
        h('button.btn', {
          onclick: async () => {
            const files = await pickFiles('.syx,.mid,.midi,.bin', true);
            if (files?.length) importFiles([...files]);
          },
        }, 'Import .syx'),
        ...fileKinds.map((k) => h('button.btn', { title: `Add ${k.label} files (${k.accept || 'any'}) to the library`, onclick: () => importBinary(k).catch((err) => g.error(err, `Import ${k.label}`)) }, `Import ${k.label}...`)),
        h('button.btn', { title: 'Look inside a .syx file and send parts of it, without adding it to the library', onclick: openFile }, 'Open .syx file'),
        (g.def?.objects || []).some((o) => o.init && o.params?.length && o.mainlib !== false) ? h('button.btn', { title: `Load Head Library patches (another model's through its translator) into the editor, the edit buffer or ${g.entry.model} memory slots`, onclick: () => importFromMainLibrary(g).catch((err) => g.error(err, 'Import from Head Library')) }, 'Import from Head Library...') : null,
        h('button.btn', {
          onclick: () => {
            if (!st.items.length) return;
            downloadBlob(joinMsgs(st.items.filter((e) => !fileKind(e)).flatMap((e) => sysexMessages(e.bytes))), `${safeFileName(g.entry.model)}-library.syx`, 'application/octet-stream');
          },
        }, 'Export all')),
      g.def?.sendOnly ? null : h('div.row',
        reqSel, reqHex,
        reqBtn = h('button.btn', {
          onclick: () => { if (blocked()) { toast(blocked(), 'warn', 6000); return; } try { record(requestBytes()); } catch (err) { g.error(err, 'Request'); } },
        }, 'Send request and record')),
      requests.length || g.def?.completeDump || g.def?.fullDump || g.def?.sendOnly ? null : noDump ? h('div.small.muted', noDump) : h('div.small.muted', 'No dump requests are mapped for this device. Start the dump on the panel of the unit, then click Record a dump.')),
    captureBox,
    openBox,
    list,
    ml.el);

  root.addEventListener('dragover', (e) => e.preventDefault());
  root.addEventListener('drop', (e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files || [])]; if (f.length) importFiles(f); });
  // what the connection cannot carry (def.link): the dump and request buttons say why
  const gates = () => {
    const why = blocked();
    if (noDump && dumpBtn) { dumpBtn.disabled = true; dumpBtn.title = noDump; }
    for (const [b, title] of [[dumpBtn, dumpBtn?.dataset.title], [reqBtn, '']]) {
      if (!b) continue;
      if (b === dumpBtn && (!fullSteps() || g.def?.completeDump)) continue; // a panel dump is started on the unit; def.completeDump checks its own needs
      b.disabled = !!why;
      b.title = why || title || '';
    }
  };
  if (dumpBtn) dumpBtn.dataset.title = dumpBtn.title;
  gates();
  // params.open: the entry a saved dump's message names ("Open"); params.dump: the Connect page's "Back up..." line
  // (the Complete dump dialog opens; nothing is sent before Start)
  refresh().then(() => { const e = params?.open ? st.items.find((x) => x.id === params.open) : null; if (e && !fileKind(e)) openEntry(e); });
  renderJob(g.job);
  if (params?.dump && dumpBtn && !dumpBtn.disabled && !g.job) completeDump();
  const offs = [
    g.on('job', renderJob),
    g.on('refresh', gates),
    // a dump saved itself: show it (the newest entry)
    g.on('library', async () => { await refresh(); if (st.items[0] && !st.open && !fileKind(st.items[0])) openEntry(st.items[0]); }),   // a file kind is not SysEx to show
  ];
  // leaving the page does not stop a dump (it belongs to the device)
  return { destroy() { offs.forEach((off) => off?.()); ml.destroy(); } };
}
