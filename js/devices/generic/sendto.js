// Send Head Library patches to the open device: one patch into the editor or the edit buffer, or
// any number (a selection, a whole sub-library, search results) into consecutive memory slots.
// Patches of another model go through its translator (the shared synth model). Used by the Main
// Library page and by a device Branch Library's Head Library panel. A translated patch's open choices
// are asked in the dialog (views/choices.js); a performance carrying its own patches (links) puts them
// into its parts too (obj.linkedParts, below).

import { h, clear, toast, dialog, confirmDialog } from '../../core/ui/dom.js';
import { objectFromPatch, kindsOf, sharedKindOf } from '../patches.js';
import { rowKind, sharedKind } from '../../core/mainlib/format.js';
import { asList } from './objects.js';
import { checkStored, notStored } from './storecheck.js';
import { translationView } from '../../core/ui/mainlib.js';
import { waitUntil } from '../../core/midi/schedule.js';
import { choicesForm, settleChoices, rememberOpen } from './views/choices.js';
import { mapDialog, mapLabel } from './views/mapping.js';
import { savedMapping } from '../../core/mainlib/mappings.js';


/**
 * How Head Library row `r` fits device module `g`: {obj, mode: 'native'|'translate'} | {mode: 'data'} | null.
 * Kind 'data', and the kinds a definition lists in `def.dataKinds` (stored SysEx it sends as it is, e.g. the
 * MC-303's 'drum-kit'), are sent as stored to their own device.
 */
export function fitFor(g, r) {
  const def = g.def;
  const same = (id) => id === g.entry.id || (def?.deviceIds || []).includes(id);
  if (r.kind === 'data' || (def?.dataKinds || []).includes(r.kind)) return same(r.device) ? { mode: 'data' } : null;
  for (const obj of def?.objects || []) {
    if (!kindsOf(obj).includes(r.kind)) continue;
    if (same(r.device) && r.native !== false) return { obj, mode: 'native' };
    if (r.hasCommon && obj.fromCommon) return { obj, mode: 'translate' };
  }
  // no object uses that word: one that holds the same thing (a "sound" or a "preset" is a "patch")
  const as = r.device === g.entry.id ? null : rowKind(r), obj = as && (def?.objects || []).find((o) => sharedKindOf(o) === as);
  return obj ? { obj, mode: 'translate' } : null;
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
 * rows ({sub, id, name, kind, device, model, hasCommon, native}).
 */
export async function sendToDevice(g, lib, rows) {
  const items = rows.map((r) => ({ r, m: fitFor(g, r) }));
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
  if (one && obj.sendAll) modes.push(['buffer', `Load and send to the ${g.entry.model}'s edit buffer (heard at once)`]);
  if (slots.length) modes.push(['slots', one ? 'Store into a memory slot' : `Store into ${jobs.length} memory slots, one after another`]);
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
    // a unit whose "edit buffer" send writes into its memory asks first (sendAll.question, views/editor.js)
    const q = mode === 'buffer' && obj.sendAll.question?.(c.data, g.ctx);
    if (q && !(await confirmDialog(obj.sendAll.label || 'Send', q, obj.sendAll.label || 'Send', true))) return;
    g.setObjectData(obj.key, c.data);
    rememberOpen(g, obj, { sub: jobs[0].r.sub, id: jobs[0].r.id, name: c.patch.name, from: c.patch.device.model, choices: c.choices });
    if (mode === 'buffer') await sendPaced(g, asList(obj.sendAll.build(c.data, g.ctx)));
    // its patches: every part's sent (edit buffer); the editor shows the chosen part's
    let shown = null;
    let sent = [];
    if (andParts && parts.length) {
      const pick = partSel ? targeted.find((p) => p.role === partSel.value) : null;
      shown = pick || targeted.find((p) => p.target === p.obj.target?.value?.()) || targeted[0] || parts[0];
      if (mode === 'buffer') sent = await sendParts(g, parts);
      if (shown.target !== null) shown.obj.target?.set?.(shown.target);
      g.setObjectData(shown.obj.key, shown.data);
      rememberOpen(g, shown.obj, { sub: shown.sub, id: shown.patch.id, name: shown.patch.name, from: shown.patch.device.model, choices: shown.choices });
    }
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
      if (held) held.push(...out);
      else {
        await sendPaced(g, out);
        const kept = await checkStored(g, obj, p.bank, p.slot, c.data, () => sendPaced(g, out)); // slots.stored: a unit that may lose a store
        if (!kept) { lost.push(p.label); toast(notStored(g.entry.model, p.label, kept), 'warn', 8000); continue; }
      }
      if (obj.slots.name) g.setSlotName(obj.key, p.bank, p.slot, obj.slots.name(c.data) ?? '');
      // its patches, into the stored performance (obj.linkedParts.store)
      if (storePart && jobs[j].r.links) {
        for (const part of j === 0 && one ? parts : await linkedParts(g, lib, jobs[j].r, obj)) {
          const msgs = storePart(p.bank, p.slot, part.role, g.ctx, part.data);
          if (msgs?.length) { await sendPaced(g, asList(msgs)); partsStored++; }
        }
      }
      done.push(p.label);
    }
    if (held?.length) await sendPaced(g, g.def.tidySend(held, g.ctx), (i, all) => g.setBusy(1, `Storing: message ${i}/${all}`));
  } finally { g.setBusy(0); }
  toast(`Stored ${done.length} ${obj.label.toLowerCase()}(s)${done.length ? ` into ${done[0]}${done.length > 1 ? ` - ${done[done.length - 1]}` : ''}` : ''}${partsStored ? ` with ${partsStored} of their patches` : ''}.${failed.length ? ` ${failed.length} could not be read.` : ''}${lost.length ? ` Not kept or not checked: ${lost.join(', ')}.` : ''}${stopped ? ' Stopped. The rest was not sent.' : ''}`, failed.length || lost.length || stopped ? 'warn' : 'good', 6000);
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

const openNote = (c) => (c.pending?.length ? ` ${c.pending.length} choice(s) left open: the page shows them.` : '');

async function convert(lib, g, { r, m }) {
  const patch = await lib.getPatch(r.sub, r.id);
  if (!patch) return null;
  const res = objectFromPatch(g.entry, g.def, m.obj, patch);
  return res ? { patch, ...res } : null;
}
