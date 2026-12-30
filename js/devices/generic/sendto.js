// Send Head Library patches to the open device: one patch into the editor or the edit buffer, or
// any number (a selection, a whole sub-library, search results) into consecutive memory slots.
// Patches of another model go through its translator (the shared synth model). Used by the Main
// Library page and by a device Branch Library's Head Library panel. A translated patch's open choices
// are asked in the dialog (views/choices.js); a performance carrying its own patches (links) puts them
// into its parts too (obj.linkedParts, below).

import { beforeWrite } from './beforewrite.js';
import { h, clear, toast, dialog, confirmDialog } from '../../core/ui/dom.js';
import { objectFromPatch, kindsOf, ownKind, sharedKindOf } from '../patches.js';
import { rowKind, sharedKind, fromBase64 } from '../../core/mainlib/format.js';
import { asList, objectApi } from './objects.js';
import { checkStored, notStored } from './storecheck.js';
import { sendStore, tellRefusedSend } from './answers.js';
import { translationView } from '../../core/ui/mainlib.js';
import { waitUntil } from '../../core/midi/schedule.js';
import { choicesForm, settleChoices, rememberOpen } from './views/choices.js';
import { mapDialog, mapLabel } from './views/mapping.js';
import { savedMapping } from '../../core/mainlib/mappings.js';
import { withArticle } from '../../core/article.js';


/** The def.files entry of `kind` that has actions for a Head Library row (action.headLibrary), or null. */
const fileKind = (def, kind) => (def?.files || []).find((k) => k.kind === kind && (k.actions || []).some((a) => a.headLibrary)) || null;
/** The actions that take a Head Library row which is a file of the device (fitFor mode 'file'). */
export const fileActions = (m) => (m?.mode === 'file' ? m.file.actions.filter((a) => a.headLibrary) : []);

/**
 * Run a file kind's action on Head Library row `r`: the action gets the entry a Branch Library file gives it
 * ({name, notes, bytes, kind}). ui: dialog functions in place of the page's (form, confirm, toast); opts: passed on.
 */
export async function runFileAction(g, lib, r, action, ui = {}, opts = undefined) {
  const say = ui.toast || toast;
  const why = action.needs && g.cannot?.(action.needs);
  if (why) { say(why, 'warn', 6000); return null; }
  const patch = await lib.getPatch(r.sub, r.id);
  if (!patch?.native?.bytes) { say('That file is not reachable. Reconnect the library folder.', 'warn', 6000); return null; }
  const api = objectApi(g, (g.def?.objects || [])[0] || { key: 'file', label: 'File', params: [] }, ui);
  return action.run(api, { name: patch.name, notes: patch.notes || '', bytes: fromBase64(patch.native.bytes), kind: r.kind }, opts);
}

/**
 * How Head Library row `r` fits device module `g`: {obj, mode: 'native'|'translate'} | {mode: 'data'} |
 * {mode: 'file', file} | null.
 * Kind 'data', and the kinds a definition lists in `def.dataKinds` (stored SysEx it sends as it is, e.g. the
 * MC-303's 'drum-kit'), are sent as stored to their own device. A file of the device that is no object data
 * (`def.files` with actions marked headLibrary: the SYSTEM-8's PLUG-OUT files) is taken by those actions
 * (fileActions, runFileAction), not by an editor object.
 */
export function fitFor(g, r) {
  if (r.kind === 'logue-unit') return null; // code for an oscillator or effect slot, no sound: only the page of its instrument loads it
  const def = g.def;
  const same = (id) => id === g.entry.id || (def?.deviceIds || []).includes(id);
  if (r.kind === 'data' || (def?.dataKinds || []).includes(r.kind)) return same(r.device) ? { mode: 'data' } : null;
  const file = same(r.device) && r.native !== false ? fileKind(def, r.kind) : null;
  if (file) return { mode: 'file', file };
  // a sound this editor saved goes back to the page it came from
  const home = same(r.device) && (def?.objects || []).find((o) => o.key === r.kind);
  if (home && (r.native !== false || home.fromNative)) return { obj: home, mode: 'native' };
  for (const obj of def?.objects || []) {
    if (!kindsOf(obj).includes(r.kind)) continue;
    if (same(r.device) && (r.native !== false || obj.fromNative)) return { obj, mode: 'native' };
    if (r.hasCommon && obj.fromCommon) return { obj, mode: 'translate' };
  }
  // no object uses that word: one that holds the same thing (a "sound" or a "preset" is a "patch")
  const as = r.device === g.entry.id ? null : rowKind(r), obj = as && (def?.objects || []).find((o) => sharedKindOf(o) === as);
  return obj ? { obj, mode: 'translate' } : null;
}

/** How row `r` loads into object `obj` of the open device ({obj, mode}), or null: fitFor() names the first object
 *  that takes the kind, this one asks for a given page (a sound pasted into it). */
export function fitObject(g, r, obj) {
  if (!obj) return null;
  const same = r.device === g.entry.id || (g.def?.deviceIds || []).includes(r.device);
  if (same && ownKind(obj, r.kind, (g.def?.objects || []).map((o) => o.key)) && (r.native !== false || obj.fromNative)) return { obj, mode: 'native' };
  return kindsOf(obj).includes(r.kind) && r.hasCommon && obj.fromCommon ? { obj, mode: 'translate' } : null;
}

/** The writable (bank, slot) positions of an object's memory, in order. */
export function slotList(g, obj) {
  const s = obj.slots;
  if (!s?.store) return [];
  const banks = (typeof s.banks === 'function' ? s.banks(g.ctx) : s.banks).filter(([b]) => s.writable?.(b, g.ctx) !== false);
  const out = [];
  for (const [bank, label] of banks) {
    const count = typeof s.count === 'function' ? s.count(bank, g.ctx) : s.count;
    for (let i = 0; i < count; i++) out.push({ bank, slot: i, bankLabel: label, label: s.slotLabel ? s.slotLabel(bank, i) : `${label} ${i + 1}` });
  }
  return out;
}

/** Paced sending (MIDI speed), with progress. The client schedules each message with a Web MIDI
 *  timestamp (core/midi/schedule.js), leaving the time a message takes to go out before the next. */
async function sendPaced(g, msgs, onProgress) {
  let last = null;
  for (let i = 0; i < msgs.length; i++) {
    // the client's throughput: the global setting, or the device's measured speed (speedtest.js)
    const bps = g.client.s?.bytesPerSecond || g.host.settings.value.midi.bytesPerSecond;
    const r = await g.client.send(Uint8Array.from(msgs[i]), { gapAfter: (msgs[i].length / bps) * 1000 });
    last = r?.at ?? last;
    onProgress?.(i + 1, msgs.length);
  }
  if (last) await waitUntil(last); // the last message has gone out
}

/**
 * The send dialog and the job. g: the open device module; lib: the Head Library; rows: Head Library
 * rows ({sub, id, name, kind, device, model, hasCommon, native}). opts.obj: the page the rows are meant for (taken
 * where it can load them); opts.noStore: no memory slot is offered (a pasted sound: the page or the edit buffer only).
 */
export async function sendToDevice(g, lib, rows, opts = {}) {
  const items = rows.map((r) => ({ r, m: fitObject(g, r, opts.obj) || fitFor(g, r) }));
  // files of the device (PLUG-OUT files): the definition's own action, one file at a time
  const files = items.filter((x) => x.m?.mode === 'file');
  if (files.length && files.length === items.length) {
    if (files.length > 1) { toast(`Select one ${files[0].m.file.label} at a time.`, 'warn', 6000); return; }
    await runFileAction(g, lib, files[0].r, fileActions(files[0].m)[0]);
    return;
  }
  const loadable = items.filter((x) => x.m?.obj);
  const skipped = items.filter((x) => !x.m?.obj);
  if (!loadable.length) {
    toast(`The ${g.entry.model} cannot load ${rows.length === 1 ? `"${rows[0].name}"` : 'any of these'}: no editor object takes this kind, and no translator reads it.`, 'warn', 6000);
    return;
  }
  // one object kind at a time (the first one's): a patch selection goes to patch memory
  const obj = loadable[0].m.obj;
  const jobs = loadable.filter((x) => x.m.obj === obj);
  const otherKind = loadable.length - jobs.length;
  const translated = jobs.filter((x) => x.m.mode === 'translate').length;
  const slots = slotList(g, obj);
  const one = jobs.length === 1;

  const modes = [];
  if (one) modes.push(['editor', `Load into the ${obj.page || obj.label} page (nothing is sent)`]);
  // a whole send that writes what the unit keeps (sendKeeps) is not named an edit buffer send, and asks first
  if (one && obj.sendAll) modes.push(['buffer', sendKeeps(obj) ? `Load and send to the ${g.entry.model} (replaces data in its memory)` : `Load and send to the ${g.entry.model}'s edit buffer (heard at once)`]);
  if (slots.length && !opts.noStore) modes.push(['slots', one ? 'Store into a memory slot' : `Store into ${jobs.length} memory slots, one after another`]);
  if (!modes.length) { toast(`The ${g.entry.model}'s ${obj.label} has no memory to store into.`, 'warn'); return; }

  // one patch: to the edit buffer when the device has one; several: into memory slots
  const preferred = one ? (modes.find(([v]) => v === 'buffer') || modes[0])[0] : 'slots';
  const modeSel = h('select', modes.map(([v, l]) => h('option', { value: v, selected: v === preferred }, l)));
  const names = g.slotNames?.[obj.key];
  const startSel = h('select', slots.map((p, k) => {
    const n = names?.get(`${p.bank}:${p.slot}`);
    return h('option', { value: k }, `${p.label}${n ? `  ${n}` : ''}`);
  }));
  const preview = h('div.small');
  const slotRow = h('label.field', one ? 'Slot' : 'First slot', startSel);
  const update = () => {
    const slotsMode = modeSel.value === 'slots';
    slotRow.hidden = !slotsMode;
    clear(preview);
    if (!slotsMode) return;
    const k = Number(startSel.value);
    const fit = Math.min(jobs.length, slots.length - k);
    const first = slots[k], last = slots[k + fit - 1];
    const over = [];
    for (let j = 0; j < fit; j++) { const p = slots[k + j]; const n = names?.get(`${p.bank}:${p.slot}`); if (n && n.trim()) over.push(`${p.label} ${n}`); }
    preview.append(
      h('div', `${fit} patch(es) into ${first.label}${fit > 1 ? ` - ${last.label}` : ''}.${fit < jobs.length ? ` ${jobs.length - fit} do not fit after that slot and are left out.` : ''}`),
      h('div.c-warn', `This replaces what is in ${fit > 1 ? 'those slots' : 'that slot'} on the ${g.entry.model}.`),
      over.length ? h('div.muted', `Replaced: ${over.slice(0, 8).join(', ')}${over.length > 8 ? `, and ${over.length - 8} more` : ''}`) : null);
  };
  modeSel.addEventListener('change', update);
  startSel.addEventListener('change', update);
  update();

  // a single translated patch: show what the translation keeps and loses, and its open choices
  let report = null;
  let first = null; // that patch converted, with the choices answered in the dialog
  let form = null;
  let mapRow = null; // "Map settings...": where each setting goes (views/mapping.js), saved per device pair
  if (one && translated) {
    first = await convert(lib, g, jobs[0]);
    if (!first) return;
    report = h('div', translationView(first.report, first.mode));
    form = choicesForm(first.choices);
    const formBox = h('div', form.el);
    const from = first.patch.device;
    const savedNote = h('span.small.muted');
    const showSaved = () => { savedNote.textContent = savedMapping(from.id, g.entry.id, obj.key) ? `Your saved map for the ${from.model} applies.` : ''; };
    showSaved();
    const mapBtn = h('button.btn.small', {
      title: `Select where each setting of the ${from.model} sound goes on the ${g.entry.model}`,
      onclick: async () => {
        const res = await mapDialog({ obj, patch: first.patch, fromModel: from.model, toModel: g.entry.model, mapping: first.mapping, saved: !!savedMapping(from.id, g.entry.id, obj.key) });
        if (!res) return;
        if (res.forget) await lib.setMapping(from.id, g.entry.id, obj.key, null);
        else if (res.save) await lib.setMapping(from.id, g.entry.id, obj.key, res.mapping);
        const again = objectFromPatch(g.entry, g.def, obj, first.patch, { mapping: res.mapping });
        if (!again) return;
        first = { patch: first.patch, ...again };
        clear(report).append(translationView(first.report, first.mode));
        form = choicesForm(first.choices);
        clear(formBox).append(form.el || '');
        mapBtn.textContent = mapLabel(first.mapping);
        showSaved();
        if (res.save || res.forget) toast(res.forget ? 'Saved map forgotten.' : `Saved: later imports from the ${from.model} use this map.`, 'good', 3000);
      },
    }, mapLabel(first.mapping));
    mapRow = h('div.col', h('div.row', mapBtn, savedNote), formBox);
  }

  // a performance carrying its own patches (links: a JP performance's upper and lower patch) loads them into its parts
  const withLinks = jobs.some((x) => x.r.links);
  const parts = one && withLinks ? await linkedParts(g, lib, jobs[0].r, obj) : [];
  const targeted = parts.filter((p) => p.target !== null);
  const partsBox = h('input', { type: 'checkbox', checked: true });
  const partSel = targeted.length > 1 ? h('select', targeted.map((p) => h('option', { value: p.role, selected: p.target === p.obj.target?.value?.() }, `${p.role}: ${p.patch.name}`))) : null;
  const partRow = partSel ? h('label.field', { title: `The editor holds one ${parts[0].obj.label.toLowerCase()}: the one of this part. Send to the edit buffer loads every part.` }, `${parts[0].obj.page || parts[0].obj.label} page`, partSel) : null;
  const storeNote = h('div.small.muted', `Store keeps only the ${obj.label.toLowerCase()}: the ${g.entry.model} editor cannot store its patches with it yet.`);
  const partsView = (one ? parts.length : withLinks) ? h('div.col',
    h('label.row', { title: 'Its own patches, kept as linked patches in the Head Library, go into the parts they belong to' }, partsBox,
      one ? `With its patches: ${parts.map((p) => `${p.role} "${p.patch.name}"`).join(', ')}` : 'With their patches'),
    partRow, obj.linkedParts?.store ? null : storeNote) : null;
  const update2 = () => {
    if (partRow) partRow.hidden = modeSel.value !== 'editor' || !partsBox.checked;
    storeNote.hidden = modeSel.value !== 'slots' || !partsBox.checked;
  };
  modeSel.addEventListener('change', update2);
  partsBox.addEventListener('change', update2);
  update2();

  const ok = await dialog(one ? `Send "${jobs[0].r.name}" to the ${g.entry.model}` : `Send ${jobs.length} patches to the ${g.entry.model}`, h('div.col',
    h('div.small.muted', [
      `${jobs.length} ${obj.label.toLowerCase()}(s)`,
      translated ? `${translated} translated from another model through the shared synth model` : 'all native',
      skipped.length ? `${skipped.length} left out (the ${g.entry.model} cannot load them)` : '',
      otherKind ? `${otherKind} of another kind left out (send them separately)` : '',
    ].filter(Boolean).join('; ') + '.'),
    h('label.field', 'What to do', modeSel),
    slotRow, preview, partsView, report, mapRow), [
    { label: 'Cancel', value: false }, { label: 'Send', value: true, primary: true }]);
  if (!ok) return;
  const mode = modeSel.value;
  const andParts = !!partsView && partsBox.checked;
  if (first?.choices.length) {
    first.choices = form.read();
    first.pending = await settleChoices({ lib, sub: jobs[0].r.sub, patch: first.patch, deviceId: g.entry.id, obj, data: first.data, answered: first.choices, from: first.patch.device.model, to: g.entry.model });
  }

  if (mode === 'editor' || mode === 'buffer') {
    const c = first || await convert(lib, g, jobs[0]);
    if (!c) return;
    if (mode === 'buffer' && !g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return; }
    // a whole send that writes what the unit keeps asks first (sendAsks), and so does each part's
    if (mode === 'buffer') {
      const asked = new Set();
      for (const x of [{ obj, data: c.data }, ...(andParts ? parts : [])]) {
        if (!x.obj.sendAll) continue;
        const q = sendAsks(g, x.obj, x.data);
        if (!q || asked.has(q)) continue;
        if (!(await confirmDialog(x.obj.sendAll.label || 'Send', q, x.obj.sendAll.label || 'Send', true))) return;
        asked.add(q);
        if (g.def?.beforeWrite && !(await beforeWrite(g, x.obj, asList(x.obj.sendAll.build(x.data, g.ctx))))) return;
      }
    }
    const { shown, sent } = await putOne(g, obj, jobs[0].r, c, mode, andParts ? parts : [], partSel?.value);
    const partText = shown ? (mode === 'buffer'
      ? ` with its patches (${sent.join(', ') || 'none could be sent'})`
      : `; its ${shown.role.toLowerCase()} patch "${shown.patch.name}" is in the ${shown.obj.page || shown.obj.label} page${parts.length > 1 ? ' (Send to the edit buffer loads every part)' : ''}`) : '';
    if (mode === 'buffer') toast(`"${c.patch.name}" sent to the ${g.entry.model}${c.mode === 'translate' ? ` (translated from the ${c.patch.device.model})` : ''}${partText}.${openNote(c)}`, 'good', 5000);
    else toast(`"${c.patch.name}" is in the ${obj.page || obj.label} page${partText}. Nothing was sent.${openNote(c)}`, 'info', 6000);
    return;
  }

  if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return; }
  const k0 = Number(startSel.value);
  const n = Math.min(jobs.length, slots.length - k0);
  const done = [];
  const failed = [];
  const lost = []; // stored, but not there when read back
  let partsStored = 0;
  const agreed = new Set();
  let stopped = false;
  const storePart = andParts && obj.linkedParts?.store;
  const namesLater = []; // the list shows them once the stores went
  const held = g.def?.tidySend ? [] : null; // these go together at the end, tidied (one store for all)
  try {
    for (let j = 0; j < n; j++) {
      const p = slots[k0 + j];
      g.setBusy(1, `Storing ${j + 1}/${n}: "${jobs[j].r.name}" into ${p.label}`);
      const c = j === 0 && first ? first : await convert(lib, g, jobs[j]);
      if (!c) { failed.push(jobs[j].r.name); continue; }
      const out = asList(obj.slots.store(p.bank, p.slot, g.ctx, c.data));
      // what the definition asks about before such messages go (def.sendQuestion, as the Branch Library does); once per question
      let ask = null;
      try { ask = g.def?.sendQuestion?.(out, g.ctx) || null; } catch { ask = null; }
      const { title = 'Store', text = '', ok: yes = 'Store' } = typeof ask === 'string' ? { text: ask } : ask || {};
      if (text && !agreed.has(text)) {
        if (!(await confirmDialog(title, `${p.label}: ${text}`, yes, true))) { stopped = true; break; }
        agreed.add(text);
      }
      if (held) held.push(...out); // (def.beforeWrite once for all of them, below)
      else if (g.def?.beforeWrite && !(await beforeWrite(g, obj, out))) { stopped = true; break; }
      else {
        // the unit says no: its reason is told, and the rest would fare the same
        if (!(await sendStore(g, out, () => sendPaced(g, out), p.label))) { stopped = true; break; }
        const kept = await checkStored(g, obj, p.bank, p.slot, c.data, () => sendPaced(g, out)); // slots.stored: a unit that may lose a store
        if (!kept) { lost.push(p.label); toast(notStored(g.entry.model, p.label, kept), 'warn', 8000); continue; }
      }
      const named = () => { if (obj.slots.name) g.setSlotName(obj.key, p.bank, p.slot, obj.slots.name(c.data) ?? ''); };
      if (held) namesLater.push(named); else named();
      // its patches, into the stored performance (obj.linkedParts.store)
      if (storePart && jobs[j].r.links) {
        for (const part of j === 0 && one ? parts : await linkedParts(g, lib, jobs[j].r, obj)) {
          const msgs = storePart(p.bank, p.slot, part.role, g.ctx, part.data);
          if (msgs?.length && (!g.def?.beforeWrite || await beforeWrite(g, obj, asList(msgs)))) { await sendPaced(g, asList(msgs)); partsStored++; }
        }
      }
      done.push(p.label);
    }
    if (held?.length) {
      const tidied = g.def.tidySend(held, g.ctx);
      if (g.def.beforeWrite && !(await beforeWrite(g, obj, tidied))) { toast('Nothing was stored.', 'info'); return; }
      const taken = await sendStore(g, tidied, () => sendPaced(g, tidied, (i, all) => g.setBusy(1, `Storing: message ${i}/${all}`)), done.length > 1 ? `${done[0]} - ${done[done.length - 1]}` : done[0]);
      if (!taken) return;
      for (const f of namesLater) f();
      // def.afterSend, as in the Branch Library: a unit that can lose what it is sent has it read back
      if (g.def.afterSend) {
        g.setBusy(1, 'Checking what was stored');
        const back = await g.def.afterSend(objectApi(g, obj), tidied);
        lost.push(...(back?.lost || []), ...(back?.unread || []));
      }
    }
  } finally { g.setBusy(0); }
  toast(`Stored ${done.length} ${obj.label.toLowerCase()}(s)${done.length ? ` into ${done[0]}${done.length > 1 ? ` - ${done[done.length - 1]}` : ''}` : ''}${partsStored ? ` with ${partsStored} of their patches` : ''}.${failed.length ? ` ${failed.length} could not be read.` : ''}${lost.length ? ` Not kept or not checked: ${lost.join(', ')}.` : ''}${stopped ? ' Stopped. The rest was not sent.' : ''}`, failed.length || lost.length || stopped ? 'warn' : 'good', 6000);
}

// ------------------------------------------------------------ whole sends that write what the unit keeps
//
// obj.sendAll goes to the unit's edit buffer on most devices: heard, not stored. Where it writes what the unit keeps
// (its one multi, a kit, a tuning; a unit with no edit buffer), the definition says so in one of two ways:
//   sendAll.question(data, ctx) -> text   the page's Send asks this first (views/editor.js); null: this send stores nothing
//   sendAll.memory: true                  always; the page's Send does not ask (its label and title say what it writes)
// sendAll.auditionWhy(ctx) -> text or null   a reason of the unit's own not to audition now (the M13 with Auto Save on), shown as it is
// sendAll.memory: false states the opposite: edit buffer only. tests/audition-audit.test.js wants one of the three from
// every sound object, so a new editor cannot leave it open.
// Audition never makes such a send (auditionRefusal). The Send dialog and the Branch Library's "Send to device" ask first.

/** True when an object's whole send writes, or may write, what the unit keeps. */
export const sendKeeps = (obj) => !!obj?.sendAll && (obj.sendAll.memory === true || typeof obj.sendAll.question === 'function');

/** What to ask before the whole send of `data`: the object's own question, else a general one (sendAll.memory: true);
 *  null when the send stores nothing. */
export function sendAsks(g, obj, data) {
  const s = obj.sendAll;
  const q = s.question?.(data, g.ctx);
  if (q) return q;
  return s.memory === true ? `This is not an edit buffer send: the ${g.entry.model} keeps what it writes. The ${obj.label.toLowerCase()} in the unit is replaced.` : null;
}

/**
 * Why Audition does not make the whole send of `obj` ({code, why}), or null. Without `data` only what the definition
 * states (no translator, no whole send, sendAll.memory); with it also what the object's question and the definition's
 * (def.sendQuestion) say about this send: one that says something, or fails, is a no. The same rule for a part's patch.
 */
export function auditionRefusal(g, obj, data = null) {
  const model = g.entry.model;
  const use = `Use "Send to the ${model}..." for this one.`;
  // sounds only (they have a translator): settings, maps and the like are written for good on many units
  if (!obj.toCommon) return { code: 'memory', why: `Audition takes sounds only. ${use}` };
  if (!obj.sendAll?.build) return { code: 'buffer', why: `The ${model} has no edit buffer for ${withArticle(obj.label.toLowerCase())}. Use "Send to the ${model}..." to store it.` };
  const writes = { code: 'memory', why: `Audition is not possible: this send writes into the ${model}'s memory. Use "Send to the ${model}...".` };
  const own = obj.sendAll.auditionWhy?.(g.ctx);
  if (own) return { code: 'memory', why: own };
  if (obj.sendAll.memory === true) return writes;
  if (!data) return null;
  let q = null;
  try { q = obj.sendAll.question?.(data, g.ctx); } catch (err) { q = err.message || 'unknown'; }
  if (q) return writes;
  let asks = null;
  if (g.def?.sendQuestion) { try { asks = g.def.sendQuestion(asList(obj.sendAll.build(data, g.ctx)), g.ctx); } catch (err) { asks = err.message || 'unknown'; } }
  return asks ? { code: 'memory', why: `Audition is not possible: the ${model} asks before this send. Use "Send to the ${model}...".` } : null;
}

// ------------------------------------------------------------ what a page held before Audition
//
// Audition replaces the data of an editor page (and of a part's page) with no dialog. What the page held is kept on the
// device module (g.audition.kept, newest first) and the Head Library offers it back (auditionKept, auditionPutBack).
// Not kept: what Audition itself put there and nobody changed, and a new object nobody touched.

const KEPT = 6;
const sameBytes = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
const auditionState = (g) => (g.audition ??= { kept: [], last: {} });

function keepBefore(g, obj) {
  const cur = g.objectData?.[obj.key];
  if (!cur) return;
  const a = auditionState(g);
  if (sameBytes(cur, a.last[obj.key])) return;
  let fresh = false;
  try { fresh = !(g.loadedKeys || g.ctx?.loaded)?.has(obj.key) && sameBytes(cur, obj.init()); } catch { fresh = false; }
  if (fresh) return;
  const data = Uint8Array.from(cur);
  let name = '';
  try { name = String(obj.slots?.name?.(data) ?? obj.name?.(data) ?? [].concat(obj.nameField || [])[0]?.get?.(data) ?? '').trim(); } catch { name = ''; }
  const item = { key: obj.key, page: obj.page || obj.label, name, data, at: Date.now() };
  if (obj.target?.value) item.target = obj.target.value(); // the part the page edited
  a.kept = [item, ...a.kept.filter((k) => !(k.key === obj.key && sameBytes(k.data, data)))].slice(0, KEPT);
}
const noteAuditioned = (g, obj) => { auditionState(g).last[obj.key] = Uint8Array.from(g.objectData[obj.key]); };

/** What the editor pages held before Audition replaced it, newest first: [{key, page, name, data, target?, at}]. */
export const auditionKept = (g) => g?.audition?.kept || [];

/**
 * Put a kept copy back into its page (what the page holds now is kept in its place when it was changed), and into the
 * unit's edit buffer when that is possible: connected, and a send Audition may make. Returns {page, name, sent} or null.
 */
export async function auditionPutBack(g, item) {
  const obj = (g.def?.objects || []).find((o) => o.key === item.key);
  const a = g.audition;
  if (!obj || !a?.kept.includes(item)) return null;
  a.kept = a.kept.filter((k) => k !== item);
  keepBefore(g, obj);
  delete a.last[obj.key];
  if (item.target !== undefined) obj.target?.set?.(item.target);
  g.setObjectData(obj.key, item.data);
  let sent = false;
  if (g.connected && obj.sendAll && !g.cannot?.(obj.sendAll.needs ?? obj.needs) && !auditionRefusal(g, obj, item.data)) {
    await sendPaced(g, asList(obj.sendAll.build(item.data, g.ctx)));
    sent = true;
  }
  return { page: item.page, name: item.name, sent };
}

// ------------------------------------------------------------ a performance's own patches
//
// A Head Library performance may carry its patches as linked patches (patch.links: [{role, id, name, sub?}],
// the JP's Upper and Lower patch). Sending it also puts them into its parts, through the performance
// object's hook (all optional):
//   obj.linkedParts = {
//     object: 'patch',                         the object a part's patch loads into (default: the one taking its kind)
//     target(role, ctx) -> value | null        that object's `target` value editing the part (default: the
//                                              target option whose value or label starts with the role:
//                                              'Upper' -> the JP's 'upper', "Upper part patch (01 00 40 00)")
//     store(bank, slot, role, ctx, data) -> messages   write a part's patch into the performance stored at
//                                              (bank, slot); without it Store keeps only the performance
//   }
// Edit buffer: the performance's sendAll, then each part's: target.set(value) and the object's sendAll.
// Editor: the performance, and one part's patch in its page (the part the page edits, or the one chosen).

/** The value of `obj.target` (a part selector) for a role, or null. */
export function partTarget(g, perfObj, obj, role) {
  if (perfObj.linkedParts?.target) return perfObj.linkedParts.target(role, g.ctx) ?? null;
  const t = obj.target;
  if (!t?.options) return null;
  const want = String(role).toLowerCase();
  const hit = t.options(g.ctx).find(([v, l]) => String(v).toLowerCase() === want || String(l).toLowerCase().startsWith(want));
  return hit ? hit[0] : null;
}

/** A performance row's linked patches the device can load: [{role, patch, sub, obj, target, data, mode, report, choices}]. */
export async function linkedParts(g, lib, r, perfObj) {
  const perf = await lib.getPatch(r.sub, r.id);
  const out = [];
  for (const l of perf?.links || []) {
    const sub = l.sub || r.sub;
    const patch = await lib.getPatch(sub, l.id);
    if (!patch) continue;
    const named = perfObj.linkedParts?.object;
    const obj = named ? g.def.objects.find((o) => o.key === named)
      : fitFor(g, { kind: patch.kind, device: patch.device.id, native: !!patch.native?.bytes, hasCommon: !!patch.common, as: sharedKind(patch.common) })?.obj;
    if (!obj) continue;
    const res = objectFromPatch(g.entry, g.def, obj, patch);
    if (!res) continue;
    out.push({ role: l.role, patch, sub, obj, target: partTarget(g, perfObj, obj, l.role), ...res });
  }
  return out;
}

/** Send each part's patch to the part it belongs to (its object's edit buffer, its target set first); the
 *  caller then sets the target of the part the page shows. Returns the roles sent. */
async function sendParts(g, parts) {
  const sent = [];
  const several = new Set(parts.map((p) => p.obj)).size < parts.length; // parts sharing an object need a target each
  for (const part of parts) {
    if (!part.obj.sendAll || (several && part.target === null)) continue;
    const t = part.obj.target;
    if (part.target !== null) t?.set?.(part.target);
    await sendPaced(g, asList(part.obj.sendAll.build(part.data, g.ctx)));
    sent.push(part.role);
  }
  return sent;
}

/**
 * One converted patch `c` into the editor (mode 'editor'), and to the edit buffer as well (mode 'buffer'). Its patches
 * (`parts`, linkedParts): every part's is sent with it; the editor shows the part named `role`, else the part its page
 * edits. keep (Audition): what the pages held is kept first (keepBefore). Returns {shown: that part | null, sent: the
 * roles sent}.
 */
async function putOne(g, obj, r, c, mode, parts = [], role = null, keep = false) {
  if (keep) keepBefore(g, obj);
  g.setObjectData(obj.key, c.data);
  if (keep) noteAuditioned(g, obj);
  rememberOpen(g, obj, { sub: r.sub, id: r.id, name: c.patch.name, from: c.patch.device.model, choices: c.choices });
  if (mode === 'buffer') { const out = asList(obj.sendAll.build(c.data, g.ctx)), answer = tellRefusedSend(g, out); try { await sendPaced(g, out); } finally { answer.sent(); } }
  let shown = null;
  let sent = [];
  if (parts.length) {
    const targeted = parts.filter((p) => p.target !== null);
    const pick = role ? targeted.find((p) => p.role === role) : null;
    shown = pick || targeted.find((p) => p.target === p.obj.target?.value?.()) || targeted[0] || parts[0];
    if (keep) keepBefore(g, shown.obj); // before a part's target moves
    if (mode === 'buffer') sent = await sendParts(g, parts);
    if (shown.target !== null) shown.obj.target?.set?.(shown.target);
    g.setObjectData(shown.obj.key, shown.data);
    if (keep) noteAuditioned(g, shown.obj);
    rememberOpen(g, shown.obj, { sub: shown.sub, id: shown.patch.id, name: shown.patch.name, from: shown.patch.device.model, choices: shown.choices });
  }
  return { shown, sent };
}

/**
 * Audition (the Head Library's switch): row `r` into the open device's editor and its edit buffer at once, with no
 * dialog. A patch of another model is converted by the translator with its own choices (the saved map of the device
 * pair applies; open choices stay open, the page shows them). Nothing is stored on the unit and nothing is written
 * to the library. What the app cannot decide alone is not sent: the Send dialog is the way then.
 * What the editor pages held before is kept and offered back (auditionKept, auditionPutBack).
 * Returns {ok: true, obj, name, from, translated, report, open, parts, left} (parts: the roles sent; left: [{role, why}]
 * the parts not sent) or {ok: false, code, why}:
 *   code 'kind' (no object or translator takes it), 'file' (a file of the device, stored SysEx: they have their own
 *   actions), 'buffer' (the object has no edit buffer), 'memory' (its send writes into the unit's memory and asks
 *   first), 'port', 'link' (the connection cannot carry it), 'gone' (the patch file is not reachable).
 * A send that fails throws.
 */
export async function auditionPatch(g, lib, r) {
  const model = g.entry.model;
  const m = fitFor(g, r);
  if (m && !m.obj) return { ok: false, code: 'file', why: `Audition takes sounds only. Use "Send to the ${model}..." for this one.` };
  const none = { ok: false, code: 'kind', why: `The ${model} cannot load this kind: no editor object takes it, and no translator reads it.` };
  if (!m) return none;
  const { obj } = m;
  // what the definition states: no sound, no whole send, or a send that writes what the unit keeps (auditionRefusal)
  const no = auditionRefusal(g, obj);
  if (no) return { ok: false, ...no };
  if (!g.connected) return { ok: false, code: 'port', why: 'First select the MIDI output on the Connect page.' };
  const cannot = g.cannot?.(obj.sendAll.needs ?? obj.needs);
  if (cannot) return { ok: false, code: 'link', why: cannot };
  const patch = await lib.getPatch(r.sub, r.id);
  if (!patch) return { ok: false, code: 'gone', why: 'That patch file is not reachable. Reconnect the library folder.' };
  const res = objectFromPatch(g.entry, g.def, obj, patch);
  if (!res) return none;
  const c = { patch, ...res };
  // what this send asks (sendAll.question, def.sendQuestion): never without the person
  const asks = auditionRefusal(g, obj, c.data);
  if (asks) return { ok: false, ...asks };
  // its patches go with it under the same rule: a part whose send writes memory, or that the connection cannot carry, is left out
  const parts = [];
  const left = [];
  for (const part of r.links ? await linkedParts(g, lib, r, obj) : []) {
    // asked with the part's target set, as its messages go out (sendParts), and the target put back
    const t = part.target !== null ? part.obj.target : null;
    const was = t?.value?.();
    t?.set?.(part.target);
    const why = auditionRefusal(g, part.obj, part.data)?.why || g.cannot?.(part.obj.sendAll.needs ?? part.obj.needs) || null;
    if (was !== undefined) t?.set?.(was);
    if (why) left.push({ role: part.role, why }); else parts.push(part);
  }
  g.setBusy?.(1, `Sending "${c.patch.name}"`);
  let sent = [];
  try { ({ sent } = await putOne(g, obj, r, c, 'buffer', parts, null, true)); } finally { g.setBusy?.(0); }
  return { ok: true, obj, name: c.patch.name, from: c.patch.device.model, translated: c.mode === 'translate', report: c.report, open: c.choices.filter((x) => x.value === null).length, parts: sent, left };
}

const openNote = (c) => (c.pending?.length ? ` ${c.pending.length} choice(s) left open: the page shows them.` : '');

async function convert(lib, g, { r, m }) {
  const patch = await lib.getPatch(r.sub, r.id);
  if (!patch) return null;
  const res = objectFromPatch(g.entry, g.def, m.obj, patch);
  return res ? { patch, ...res } : null;
}
