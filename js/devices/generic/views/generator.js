// Generator page of an object that opts in (obj.generator, views/editor.js): Genetics (children of two sounds: mix,
// morph, mutate, random, with parts kept from the mother), the Morpher (a slider from A to B, a pad over two parameters
// or four sounds, played as it moves) and the Patch Maker (each part from another sound). The logic is
// ../generator.js; this page picks the sounds (the object's page, a file, a memory slot, a child) and sends results the
// way the object is sent (sendMode: the whole object, then only what changed; a change of several messages goes one
// message at a time, each keyed, so a queue never drops part of an NRPN; generator.shorter: the whole object instead
// when it is fewer bytes than the changes). generator.progress (a slow object: a program with thousands of parameters)
// makes the brood child by child with "Making child n of N" shown, and works the morpher's result out when the slider
// pauses instead of at every move. generator.options: a row of switches above the tools, their state given to every
// child, morph and patch made (the definition's allow() reads it); the patch maker says which parts allow() kept as
// the first part's sound. generator.shorter 'time': the whole object when it takes less time to send than the changes
// (the client's bytes per second, its pause before each SysEx message and the definition's gapAfter after a message).
// generator.pause(m) -> ms: the page waits that long after such a message before the next (a unit that switches a
// mode a moment after its message, while the next messages depend on it); every send of the page then goes in order
// through one chain. generator.note: a short line above the tools (shortNote: the first sentence, the rest under More).
// generator.playInto (sendMode 'into'; ../generator.js header): a unit without an edit buffer. Play, the morpher and the
// Patch Maker write results into one memory slot (playInto.slot: e.g. the user program chosen on the object's page);
// before the first write the page reads the slot and keeps it (g.playInto[obj.key], the device's state: it outlives a
// redraw of the page) and saves it as a Branch Library entry "Backup of <slot> before the Generator", marked
// (generatorBackup: {object, slot, label, name, data, settled}) until it is settled, so the page finds it again after a
// reload. Leaving the page while a result is in the slot asks (once the next page is shown, the device still open):
// keep the result, or put the backup back (written, read back and compared); leaving the device asks before it closes
// (g.leaveGuards, module.js beforeLeave: the shell's route()), with Stay. A Store into that slot settles it too; Store
// asks slots.storeQuestion first when the definition gives one.

import { beforeWrite } from '../beforewrite.js';
import { h, clear, toast, formDialog, confirmDialog, dialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../../core/ui/dom.js';
import { sysexMessages } from '../../../core/midi/smf.js';
import { isDamagedRoland } from '../../../core/midi/roland.js';
import { sendOut, objectApi, asList } from '../objects.js';
import { sendStore } from '../answers.js';
import { generatorOf, genesOf, rng, brood, child, morph4, morphName, withName, patchMaker, padParams, withPad, sendMode, changeMessages, optionsOf } from '../generator.js';

// ------------------------------------------------------------ playInto: results into a memory slot, backed up first
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const objName = (obj, d) => (d ? String(obj.slots?.name?.(d) ?? obj.name?.(d) ?? [].concat(obj.nameField || [])[0]?.get(d) ?? '').trim() : '');
const joined = (msgs) => Uint8Array.from(asList(msgs).flatMap((m) => Array.from(m)));
const banksOfObj = (g, obj) => (typeof obj.slots?.banks === 'function' ? obj.slots.banks(g.ctx) : obj.slots?.banks) || [];

/** The device's playInto state of an object: {views, pending, reading, asking, checked}. pending: {slot, label, bank,
 *  backup, name, entryId, entryName, notes, played} while a result may be in the slot. */
export function intoState(g, obj) {
  const all = (g.playInto ??= {});
  return (all[obj.key] ??= { views: 0, pending: null, reading: null, asking: null, checked: false });
}
const intoCfg = (obj) => generatorOf(obj)?.playInto || null;
const intoBank = (g, obj) => intoCfg(obj)?.bank ?? banksOfObj(g, obj)[0]?.[0] ?? 0;
/** How the page names slot `slot` ("user program 12"). */
export function intoLabel(g, obj, slot) {
  const P = intoCfg(obj);
  return P?.label?.(slot, g.ctx) ?? `slot ${obj.slots?.slotLabel?.(intoBank(g, obj), slot) ?? slot + 1}`;
}
/** The slot results go into now, or null. */
export function intoSlot(g, obj) {
  try { const s = intoCfg(obj)?.slot(g.ctx); return s == null ? null : s; } catch { return null; }
}
/** The name of what the slot holds now, when the editor knows it (playInto.held, else the slot names read). */
const heldName = (g, obj, slot) => { try { return intoCfg(obj)?.held?.(slot, g.ctx) ?? g.slotNames?.[obj.key]?.get(`${intoBank(g, obj)}:${slot}`) ?? null; } catch { return null; } };
const said = (n) => (n ? `"${n}"` : 'its program');
const emitInto = (g, obj) => g.emit?.('playinto', obj.key);
const guardKey = (obj) => `generator:${obj.key}`;
function guard(g, obj) {
  g.leaveGuards?.set(guardKey(obj), { asks: () => !!intoState(g, obj).pending, ask: () => askInto(g, obj, 'device') });
}

/** The slot read and kept before the first write into it (the device's state and a Branch Library entry). */
async function backupInto(g, obj, slot) {
  const st = intoState(g, obj);
  if (st.pending?.slot === slot) return st.pending;
  if (st.reading) { await st.reading.catch(() => null); return backupInto(g, obj, slot); }
  if (st.pending) throw new Error(`${cap(st.pending.label)} still holds the Generator's result: keep it or put it back first.`);
  const P = intoCfg(obj);
  const label = intoLabel(g, obj, slot);
  const bank = intoBank(g, obj);
  st.reading = (async () => {
    g.setBusy?.(1, `Reading ${label} (kept before Play)`);
    let data;
    try { data = Uint8Array.from(await P.read(objectApi(g, obj), slot)); } catch (err) {
      throw new Error(`No backup of ${label}: ${err?.message || err}. Nothing was written.`);
    } finally { g.setBusy?.(0); }
    const name = objName(obj, data);
    const model = g.entry?.model || 'unit';
    const when = new Date().toLocaleString();
    const p = {
      slot, label, bank, backup: data, name, entryId: null, entryName: `Backup of ${label} before the Generator`,
      notes: `${model}: ${label} held ${said(name)} when the Generator first played into it (${when}).`, played: null,
    };
    st.pending = p;
    g.setSlotName?.(obj.key, bank, slot, name);
    guard(g, obj);
    if (g.host?.library) {
      try {
        const bytes = joined(P.syx ? P.syx(data, slot, g.ctx) : obj.toSyx?.(data, g.ctx));
        p.entryId = await g.host.library.put({ device: g.entry.id, name: p.entryName, bytes, kind: 'sysex', notes: p.notes,
          generatorBackup: { object: obj.key, slot, label, bank, name, data: Array.from(data), settled: null } });
        g.emit?.('library', p.entryName);
      } catch (err) { g.error?.(err, 'Keeping the backup in the Branch Library'); }
    }
    emitInto(g, obj);
    return p;
  })();
  try { return await st.reading; } finally { st.reading = null; }
}

/** d written into the slot. A write that needs the editor's copy of the unit's memory (gone after a reload: the
 *  DigiTech units write a program with the memory before it) gives nothing until the slot is read again. */
async function writeInto(g, obj, d, slot) {
  const P = intoCfg(obj);
  const msgs = () => asList(P.write(d, slot, g.ctx)).filter((m) => m?.length);
  let out = msgs();
  if (!out.length) { await P.read(objectApi(g, obj), slot); out = msgs(); }
  if (!out.length) throw new Error(`Nothing could be written into ${intoLabel(g, obj, slot)}.`);
  sendOut(g, out, `${obj.key}:into`);
}

/** d into the slot results go to (backed up first). True when it was sent. */
export async function playInto(g, obj, d) {
  const P = intoCfg(obj);
  const st = intoState(g, obj);
  const slot = intoSlot(g, obj);
  if (slot == null) { toast(P.none?.(g.ctx) || 'First select the slot to play into.', 'warn'); return false; }
  const label = intoLabel(g, obj, slot);
  if (!g.connected) { toast(`First select the MIDI ports on the Connect page: Play writes into ${label}.`, 'warn'); return false; }
  if (st.asking) return false; // a question is open
  // Play now goes to another slot: the one holding a result is settled first
  if (st.pending && st.pending.slot !== slot && !(await askInto(g, obj, 'slot', label))) return false;
  const p = await backupInto(g, obj, slot);
  await writeInto(g, obj, d, slot);
  p.played = Uint8Array.from(d);
  g.setSlotName?.(obj.key, p.bank, slot, objName(obj, d));
  emitInto(g, obj);
  return true;
}

/** Mark the backup settled ('kept', 'back', 'stored'): the state cleared, the Branch Library entry's note. */
async function settleInto(g, obj, how) {
  const st = intoState(g, obj);
  const p = st.pending;
  if (!p) return;
  st.pending = null;
  emitInto(g, obj);
  const words = { kept: 'The result was kept', back: 'Put back and read back equal', stored: 'A Store replaced the result' }[how] || how;
  if (p.entryId != null && g.host?.library) {
    try {
      await g.host.library.update(p.entryId, { notes: `${p.notes} ${words} (${new Date().toLocaleString()}).`,
        generatorBackup: { object: obj.key, slot: p.slot, label: p.label, bank: p.bank, name: p.name, data: Array.from(p.backup), settled: how } });
      g.emit?.('library');
    } catch { /* the note only */ }
  }
  if (how === 'kept') toast(`${cap(p.label)} keeps the Generator's result. The backup stays in the Branch Library ("${p.entryName}").`, 'info', 6000);
}

/** The backup written into its slot again, read back and compared: the differing bytes, or null when it failed. */
export async function putBack(g, obj) {
  const st = intoState(g, obj);
  const p = st.pending;
  if (!p) return [];
  const P = intoCfg(obj);
  g.setBusy?.(1, `Putting ${said(p.name)} back into ${p.label}`);
  try {
    await writeInto(g, obj, p.backup, p.slot);
    const back = Uint8Array.from(await P.read(objectApi(g, obj), p.slot));
    const diff = [];
    for (let i = 0; i < Math.max(back.length, p.backup.length); i++) if (back[i] !== p.backup[i]) diff.push(`byte ${i}: ${p.backup[i]} -> ${back[i]}`);
    g.setSlotName?.(obj.key, p.bank, p.slot, objName(obj, back));
    // equal: settled; different: still open (the page offers Put back and Keep again; the entry stays unsettled)
    if (!diff.length) {
      // the object's page showing the result it took away (its slot read while the result was there) shows the
      // program put back: its next edit is written into that slot
      const shown = g.objectData?.[obj.key];
      if (p.played && shown && intoSlot(g, obj) === p.slot && shown.length === p.played.length && shown.every((v, i) => v === p.played[i])) g.setObjectData?.(obj.key, back);
      await settleInto(g, obj, 'back');
      toast(`${cap(p.label)}: ${said(p.name)} put back and read back equal.`, 'good', 5000);
    } else {
      p.played = null;
      emitInto(g, obj);
      toast(`${cap(p.label)}: ${said(p.name)} written back, but it reads back different in ${diff.length} byte(s) (${diff.slice(0, 3).join(', ')}). The backup stays in the Branch Library ("${p.entryName}"); the Generator page offers it again.`, 'warn', 12000);
    }
    return diff;
  } catch (err) { g.error?.(err, `Putting ${p.label} back`); return null; } finally { g.setBusy?.(0); }
}

/**
 * The question while a result is in the slot: keep it, or put the backup back. how: 'page' (the Generator page was
 * left), 'device' (the device closes: Stay too), 'slot' (Play goes to another slot now, `next`: Cancel too). True: go
 * on; false: stay or cancel (on 'page' nothing is settled and the page asks again next time).
 */
export async function askInto(g, obj, how = 'page', next = '') {
  const st = intoState(g, obj);
  if (!st.pending) return true;
  if (st.asking) return st.asking;
  st.asking = (async () => {
    const p = st.pending;
    const model = g.entry?.model || 'unit';
    const can = !!g.connected && !g.destroyed;
    const body = h('div.col',
      h('p', `${how === 'slot' ? `Play now writes into ${next}. ` : ''}${cap(p.label)} holds ${p.played ? 'a result the Generator played into it' : 'what the Generator played into it last time'}. Before that it held ${said(p.name)}, kept in the Branch Library as "${p.entryName}".`),
      can ? null : h('p.small.c-warn', `The ${model} is not connected: the backup can be put back later (Generator page, or the Branch Library).`));
    const buttons = [
      ...(how === 'page' ? [] : [{ label: how === 'device' ? 'Stay' : 'Cancel', value: 'stay' }]),
      { label: 'Keep the result', value: 'keep' },
      ...(can ? [{ label: `Put ${said(p.name)} back`, value: 'back', primary: true }] : []),
    ];
    const r = await dialog(how === 'device' ? `Leave the ${model}?` : `${cap(p.label)}: keep the Generator's result?`, body, buttons);
    if (r === 'keep') { await settleInto(g, obj, 'kept'); return true; }
    if (r === 'back') return (await putBack(g, obj)) !== null || how === 'page';
    return how === 'page';
  })();
  try { return await st.asking; } finally { st.asking = null; }
}

/** A backup an earlier session left unsettled (the newest Branch Library entry of this object). */
async function findBackup(g, obj) {
  const st = intoState(g, obj);
  if (st.checked || st.pending || g.demo || !g.host?.library || !g.entry?.id) return;
  st.checked = true;
  try {
    const all = await g.host.library.list(g.entry.id);
    const e = all.filter((x) => x.generatorBackup?.object === obj.key).sort((a, b) => (b.created || 0) - (a.created || 0))[0];
    const b = e?.generatorBackup;
    if (!b || b.settled || st.pending) return;
    st.pending = { slot: b.slot, label: b.label, bank: b.bank ?? intoBank(g, obj), backup: Uint8Array.from(b.data), name: b.name, entryId: e.id, entryName: e.name, notes: e.notes || '', played: null };
    guard(g, obj);
    emitInto(g, obj);
  } catch { /* no library */ }
}

const HOWS = [['mix', 'Mix'], ['morph', 'Morph'], ['mutate', 'Mutate'], ['random', 'Random']];
const HOW_HELP = 'Mix: each setting from the mother or the father. Morph: in steps from A to B (the first child is A, the last B). Mutate: values between the parents, plus the spread. Random: anything in range (no parents needed).';

export function generatorView(root, g, params, obj) {
  const cfg = generatorOf(obj) || {};
  const { parts } = genesOf(obj);
  const mode = sendMode(obj);
  const page = obj.page || obj.label;
  const what = obj.label.toLowerCase();
  const st = {
    a: null, b: null, c: null, d: null, how: 'mix', n: 16, spread: 0, keep: new Set(), kids: [], sent: null, pick: {},
    t: 0.5, pad: 'params', x: null, y: null, xy: [0.5, 0.5], choice: Object.fromEntries(parts.map((p) => [p.key, 'a'])),
    options: optionsOf(obj),
  };
  const body = h('div.col.gen');
  root.append(h('div.row.obj-head', h('h1', cfg.page || 'Generator', h('span.obj-name', `  ${obj.label}`))), body);
  let timer = null;
  const offs = [];
  // generator.playInto: the slot results go into, what it held (kept first) and, while a result is there, the choice
  const into = mode === 'into' ? intoState(g, obj) : null;
  const intoEl = h('div.gen-into');
  function renderInto() {
    if (!into) return;
    const p = into.pending;
    clear(intoEl);
    if (p) {
      intoEl.append(h('div.notice.warn',
        h('div', `${cap(p.label)} holds ${p.played ? 'the Generator\'s result' : 'what the Generator played into it last time'}. Its program before: ${said(p.name)} (Branch Library: "${p.entryName}").`),
        h('div.row',
          h('button.btn.small', { title: 'Write the backup into the slot again, then read it back and compare', disabled: !g.connected, onclick: () => putBack(g, obj) }, `Put ${said(p.name)} back`),
          h('button.btn.small', { title: 'Leave the result in the slot (the backup stays in the Branch Library)', onclick: () => askKeep() }, 'Keep the result'))));
      return;
    }
    const slot = intoSlot(g, obj);
    const held = slot == null ? null : heldName(g, obj, slot);
    intoEl.append(h('p.small', { title: 'Before the first Play, MIDIMaster reads the slot and keeps a backup, here and in the Branch Library. When you leave this page, it asks whether to keep the result or put the program back.' },
      slot == null ? (cfg.playInto.none?.(g.ctx) || 'Select the slot on the page of the object.')
        : `Play writes into ${intoLabel(g, obj, slot)}${held ? ` (now ${said(held)})` : ''}, selected on the ${page} page. Its program is kept first.`));
  }
  const askKeep = async () => { if (await confirmDialog('Keep the result', `${cap(into.pending.label)} keeps the Generator's result. The backup stays in the Branch Library ("${into.pending.entryName}").`, 'Keep it')) await settleInto(g, obj, 'kept'); };
  if (into) {
    into.views++;
    offs.push(g.on?.('playinto', (key) => { if (key === obj.key) renderInto(); }), g.on?.('names', (key) => { if (key === obj.key) renderInto(); }));
    findBackup(g, obj).catch(() => {});
  }
  const intoPlay = (d) => playInto(g, obj, d).then((ok) => { if (ok) st.sent = Uint8Array.from(d); }).catch((err) => g.error(err, 'Play'));

  const current = () => g.objectData[obj.key] || obj.init();
  const nameOf = (d) => (d ? (obj.name?.(d) ?? [].concat(obj.nameField || [])[0]?.get(d) ?? '') : '');
  const shown = (d) => nameOf(d).trim() || `(${what})`;
  const can = (needs) => !g.cannot || g.can(needs);

  // ------------------------------------------------------------ sending
  // a change of several messages (an NRPN: four controllers) goes one message at a time, each with its own key: queued
  // behind a whole object, one key for all of them would keep only the last (a newer change of the same parameter still
  // replaces its older queued messages, in place and in order)
  // generator.pause: sends go in order through one chain, waiting after the messages it names
  let chain = Promise.resolve();
  const inOrder = (fn) => { if (!cfg.pause) { fn(); return; } chain = chain.then(fn).catch((err) => { try { g.error(err, 'Send'); } catch { /* the next send still goes */ } }); };
  const pauseAfter = (m) => { try { return Number(cfg.pause?.(m)) || 0; } catch { return 0; } };
  const sendChange = (c) => {
    const one = (m, i) => sendOut(g, [m], c.out.length > 1 ? `${obj.key}:${c.key}:${i}` : `${obj.key}:${c.key}`);
    if (!cfg.pause) { c.out.forEach(one); return; }
    inOrder(async () => {
      for (const [i, m] of c.out.entries()) {
        one(m, i);
        const ms = pauseAfter(m);
        if (ms) await new Promise((r) => setTimeout(r, ms));
      }
    });
  };
  function sendWhole(d) {
    if (!obj.sendAll) { for (const c of changeMessages(obj, st.sent || current(), d, g.ctx, { partial: true })) sendChange(c); return true; }
    const needs = obj.sendAll.needs ?? obj.needs;
    if (!can(needs)) { toast(g.cannot(needs), 'warn'); return false; }
    const whole = obj.sendAll.build(d, g.ctx);
    inOrder(() => sendOut(g, whole, `${obj.key}:generator`));
    return true;
  }
  const msgsOf = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
  const bytes = (out) => msgsOf(out).reduce((n, m) => n + m.length, 0);
  // shorter 'time': ms to send, at the client's pace (each SysEx message waits its pause, and the device's own pause
  // after a message, def.gapAfter: e.g. the time a unit takes to load a whole program; device-client.js)
  const after = (m) => { try { return Number(g.def?.gapAfter?.(m)) || 0; } catch { return 0; } };
  const ms = (out) => {
    const gap = g.client?.s?.minGap ?? g.def?.minGap ?? 0, bps = g.client?.s?.bytesPerSecond || 3125;
    return msgsOf(out).reduce((t, m) => t + (m.length * 1000) / bps + (m[0] === 0xf0 ? gap : 0) + after(m), 0);
  };
  const cost = cfg.shorter === 'time' ? ms : bytes;
  function sendChanges(from, d) {
    const list = changeMessages(obj, from, d, g.ctx, { partial: mode === 'params' });
    if (!list) return sendWhole(d);
    // generator.shorter: the whole object when it is shorter than the changes (a morph between two sequences changes
    // hundreds of steps: thousands of NRPN bytes against one edit buffer); 'time': when it is quicker to send
    if (cfg.shorter && mode === 'auto' && obj.sendAll && list.reduce((n, c) => n + cost(c.out), 0) > cost(obj.sendAll.build(d, g.ctx))) return sendWhole(d);
    for (const c of list) sendChange(c);
    return true;
  }
  // generator.play(g, data) (sendMode 'custom'): the definition sends the result its own way (a network link), one at
  // a time; while one is on its way only the newest result waits
  let playing = null;
  let nextPlay = null;
  function customPlay(d) {
    nextPlay = Uint8Array.from(d);
    if (playing) return;
    playing = (async () => {
      while (nextPlay) {
        const x = nextPlay;
        nextPlay = null;
        try { await cfg.play(g, x); st.sent = x; } catch (err) { nextPlay = null; g.error(err, 'Play'); }
      }
      playing = null;
    })();
  }
  /** d to the unit: the whole object (or, without one, the changed parameters). */
  function play(d) {
    if (mode === 'none') { toast(`This ${what} goes to the unit from its own page.`, 'info'); return; }
    if (mode === 'into') { intoPlay(d); return; }
    if (mode === 'custom') { customPlay(d); return; }
    if (mode === 'params' ? sendChanges(st.sent || current(), d) : sendWhole(d)) st.sent = Uint8Array.from(d);
  }
  /** d to the unit as the morpher moves: the whole object once, then only what changed ('all': the whole each time).
   *  d may be a function giving it (worked out when the pause comes, for a slow object: generator.progress). */
  function stream(d) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (mode === 'none') return;
      if (typeof d === 'function') d = d();
      if (!d) return;
      if (mode === 'into') { intoPlay(d); return; }
      if (mode === 'custom') { customPlay(d); return; }
      const ok = mode === 'all' || (mode === 'auto' && !st.sent) ? sendWhole(d) : sendChanges(st.sent || current(), d);
      if (ok) st.sent = Uint8Array.from(d);
    }, 120);
  }
  const toEditor = (d) => { g.setObjectData(obj.key, d); toast(`${shown(d)}: on the ${page} page`, 'good', 1800); };

  // ------------------------------------------------------------ files and memory
  const slots = obj.slots;
  const banksOf = () => (typeof slots.banks === 'function' ? slots.banks(g.ctx) : slots.banks) || [];
  // slots.readable: false for a bank the unit never sends (its ROM)
  const readBanks = () => banksOf().filter(([b]) => slots.readable?.(b, g.ctx) !== false);
  const countOf = (bank) => (typeof slots.count === 'function' ? slots.count(bank, g.ctx) : slots.count);
  const slotText = (bank, i) => `${slots.slotLabel ? slots.slotLabel(bank, i) : i + 1} ${g.slotNames?.[obj.key]?.get(`${bank}:${i}`) ?? ''}`.trim();

  async function readItems(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (cfg.file?.read) return cfg.file.read(bytes, file.name);
    const msgs = sysexMessages(bytes).filter((m) => !isDamagedRoland(m));
    const items = (g.def?.libraryItems?.(msgs) || []).filter((it) => it.object === obj.key && it.data)
      .map((it) => ({ data: Uint8Array.from(it.data), name: it.name ?? nameOf(it.data), label: it.label }));
    if (items.length) return items;
    const one = obj.fromSyx?.(msgs, g.ctx);
    if (!one) throw new Error(`No ${what} in ${file.name}.`);
    return [{ data: Uint8Array.from(one), name: nameOf(one) }];
  }
  async function fromFile(title) {
    const [file] = await pickFiles(cfg.file?.accept || '.syx,.mid');
    if (!file) return null;
    const items = await readItems(file);
    if (items.length === 1) return items[0].data;
    const r = await formDialog(`${title} from ${file.name}`, [{ key: 'i', label: obj.label, type: 'select', value: '0',
      options: items.map((it, i) => ({ value: String(i), label: `${it.label || i + 1}  ${it.name ?? ''}`.trim() })) }], 'Load');
    return r ? items[Number(r.i)].data : null;
  }
  async function fromSlot(bank, i) {
    const d = await slots.fetch(objectApi(g, obj), bank, i);
    g.setSlotName?.(obj.key, bank, i, slots.name?.(d) ?? nameOf(d));
    return d;
  }
  async function store(d) {
    const banks = banksOf().filter(([b]) => slots.writable?.(b, g.ctx) !== false);
    if (!banks.length) return;
    let bank = banks[0][0];
    if (banks.length > 1) {
      const r = await formDialog(`Store ${shown(d)}`, [{ key: 'bank', label: 'Bank', type: 'select', value: String(bank), options: banks.map(([v, l]) => ({ value: String(v), label: l })) }], 'Next');
      if (!r) return;
      bank = banks.find(([v]) => String(v) === r.bank)[0];
    }
    const r = await formDialog(`Store ${shown(d)}`, [{ key: 'i', label: 'Slot', type: 'select', value: '0',
      options: Array.from({ length: countOf(bank) }, (_, i) => ({ value: String(i), label: slotText(bank, i) })) }], 'Store', `Replaces the ${what} in that slot.`);
    if (!r) return;
    const i = Number(r.i);
    // slots.storeQuestion: the definition names the slot and what it holds, with Cancel
    const q = slots.storeQuestion?.(bank, i, g.ctx, d);
    if (q && !(await confirmDialog('Store', q, 'Store', true))) return;
    if (g.def?.beforeWrite && !(await beforeWrite(g, obj, asList(slots.store(bank, i, g.ctx, d))))) return;
    const out = asList(slots.store(bank, i, g.ctx, d));
    if (!(await sendStore(g, out, () => sendOut(g, out, `${obj.key}:store`), slotText(bank, i)))) return;
    g.setSlotName?.(obj.key, bank, i, slots.name?.(d) ?? nameOf(d));
    toast(`Stored in ${slotText(bank, i)}`, 'good');
    // a Store into the slot the Generator played into settles it: what was stored stays there
    if (into?.pending && bank === into.pending.bank && i === into.pending.slot) await settleInto(g, obj, 'stored');
  }
  async function save(d) {
    if (cfg.file?.save) { const f = await cfg.file.save(d); downloadBlob(f.bytes, f.name); return; }
    const bytes = obj.toSyx(d, g.ctx);
    downloadBlob(Uint8Array.from(Array.isArray(bytes?.[0]) ? bytes.flat() : bytes), `${safeFileName(`${g.entry?.model || ''} ${nameOf(d) || obj.label}`)}.syx`);
  }

  /** Buttons that choose a sound: the object's page, a file, a memory slot (the bank and slot shown stay across redraws). */
  function picker(key, title, onPick) {
    const out = [h('button.btn.small', { title: `The ${what} on the ${page} page`, onclick: () => onPick(Uint8Array.from(current())) }, `${page} page`)];
    out.push(h('button.btn.small', { title: cfg.file?.label || 'A .syx file', onclick: async () => {
      try { const d = await fromFile(title); if (d) onPick(d); } catch (err) { toast(err.message, 'warn'); }
    } }, 'File…'));
    if (slots?.fetch && readBanks().length) {
      const was = (st.pick[key] ??= { bank: String(readBanks()[0][0]), slot: '0' });
      const bankSel = h('select', { 'aria-label': 'Bank' }, readBanks().map(([v, l]) => h('option', { value: String(v), selected: String(v) === was.bank }, l)));
      const slotSel = h('select', { 'aria-label': 'Slot', onchange: () => { was.slot = slotSel.value; } });
      const fill = () => { clear(slotSel).append(...Array.from({ length: countOf(bankOf()) }, (_, i) => (slots.cannotRead?.(bankOf(), i, g.ctx) ? null : h('option', { value: String(i), selected: String(i) === was.slot }, slotText(bankOf(), i)))).filter(Boolean)); };
      const bankOf = () => readBanks().find(([v]) => String(v) === bankSel.value)?.[0] ?? readBanks()[0][0];
      bankSel.addEventListener('change', () => { was.bank = bankSel.value; was.slot = '0'; fill(); });
      fill();
      const needs = slots.needs ?? obj.needs;
      const read = async () => {
        try { g.setBusy?.(1, `Reading ${slotText(bankOf(), Number(slotSel.value))}`); onPick(await fromSlot(bankOf(), Number(slotSel.value))); } catch (err) { g.error(err, `Read the ${what}`); } finally { g.setBusy?.(0); }
      };
      out.push(bankSel, slotSel, h('button.btn.small', can(needs) ? { title: `Read this ${what} from the unit`, onclick: read } : { disabled: true, title: g.cannot(needs) }, 'Read'));
    }
    return h('div.row.gen-picker', out);
  }
  const parent = (key, label) => h('div.col.gen-parent', h('b', `${label}: ${st[key] ? shown(st[key]) : 'none'}`),
    picker(key, label, (d) => { st[key] = d; st.sent = null; render(); }));

  function rowButtons(d) {
    const writable = slots?.store && banksOf().some(([b]) => slots.writable?.(b, g.ctx) !== false);
    const intoAt = into ? intoSlot(g, obj) : null;
    return [
      mode !== 'none' ? h('button.btn.small', { title: into ? (intoAt == null ? 'First select the slot to play into' : `Write it into ${intoLabel(g, obj, intoAt)} and load it (what that slot holds is kept first)`) : 'Send to the unit to hear it (nothing is stored)', onclick: () => play(d) }, 'Play') : null,
      h('button.btn.small', { title: `Open it on the ${page} page`, onclick: () => toEditor(d) }, 'Edit'),
      writable ? h('button.btn.small', { title: 'Write it into a memory slot of the unit', onclick: () => store(d).catch((err) => g.error(err, 'Store')) }, 'Store…') : null,
      cfg.file?.save || obj.toSyx ? h('button.btn.small', { title: cfg.file?.saveLabel || 'Save as a .syx file', onclick: () => save(d).catch((err) => g.error(err, 'Save')) }, 'Save') : null,
    ];
  }

  // ------------------------------------------------------------ the morpher
  const pads = padParams(obj);
  // a knob's text on the pad lists: its card and label, or its part's label where that repeats (two timbres' Cutoff)
  const padText = (() => {
    const plain = (p) => `${p.group}: ${p.label}`;
    const n = new Map();
    for (const p of pads) n.set(plain(p), (n.get(plain(p)) || 0) + 1);
    const { partOf } = genesOf(obj);
    return (p) => (n.get(plain(p)) > 1 ? `${parts.find((x) => x.key === partOf.get(p.key))?.label ?? p.group}: ${p.label}` : plain(p));
  })();
  const morphed = () => {
    if (st.pad === 'four') return st.a && st.b ? morph4(obj, [st.a, st.b, st.c, st.d], st.xy[0], st.xy[1], { ctx: g.ctx, options: st.options }) : null;
    return st.a && st.b ? child(obj, st.a, st.b, 'morph', { t: st.t, keep: ['name'], ctx: g.ctx, options: st.options }) : null;
  };
  const result = () => {
    const m = morphed();
    if (st.pad === 'four') return m;
    return st.x || st.y ? withPad(obj, m || current(), [[st.x, st.xy[0]], [st.y, st.xy[1]]], { ctx: g.ctx }) : m;
  };
  function moved() {
    // the pad alone moves the page's own sound: the unit holds it already
    const padOnly = () => { if (!st.sent && mode === 'auto' && st.pad !== 'four' && !(st.a && st.b) && (st.x || st.y)) st.sent = Uint8Array.from(current()); };
    if (cfg.progress) { padOnly(); stream(result); return; } // a slow object: worked out once the slider pauses
    const d = result();
    if (!d) return;
    if (!st.sent && !morphed() && mode === 'auto') st.sent = Uint8Array.from(current());
    stream(d);
  }

  // ------------------------------------------------------------ the page
  function genetics() {
    const howSel = h('select', { 'aria-label': 'How', title: HOW_HELP, onchange: () => { st.how = howSel.value; } },
      HOWS.map(([v, t]) => h('option', { value: v, selected: v === st.how }, t)));
    const nSel = h('select', { 'aria-label': 'Children', onchange: () => { st.n = Number(nSel.value); } },
      [8, 16, 32].map((n) => h('option', { value: String(n), selected: n === st.n }, `${n} children`)));
    const spreadSel = h('select', { 'aria-label': 'Spread', title: 'Mutate only: how far values may go beyond the parents (a share of each range)', onchange: () => { st.spread = Number(spreadSel.value); } },
      [0, 0.05, 0.1, 0.25].map((s) => h('option', { value: String(s), selected: s === st.spread }, `Spread ${Math.round(s * 100)} %`)));
    const keepBoxes = parts.map((p) => h('label.small.gen-keep', h('input', { type: 'checkbox', checked: st.keep.has(p.key), onchange: (e) => { if (e.target.checked) st.keep.add(p.key); else st.keep.delete(p.key); } }), ` ${p.label}`));
    const generate = async () => {
      if (st.how !== 'random' && (!st.a || !st.b)) { toast('First select both parents (A and B).', 'warn'); return; }
      const a = st.a || current();
      const opts = { random: rng(Date.now()), keep: [...st.keep], spread: st.spread, ctx: g.ctx, options: st.options };
      if (!cfg.progress) { st.kids = brood(obj, a, st.b || a, st.how, st.n, opts); render(); return; }
      // a slow object: child by child, the page showing how far it is (the same children brood() makes)
      if (st.making) return;
      st.making = true;
      const kids = [];
      try {
        for (let i = 0; i < st.n; i++) {
          g.setBusy?.(1, `Making child ${i + 1} of ${st.n}`);
          await new Promise((r) => setTimeout(r, 0));
          kids.push(child(obj, a, st.b || a, st.how, { ...opts, t: st.n > 1 ? i / (st.n - 1) : 0.5 }));
        }
        st.kids = kids;
        render();
      } catch (err) { g.error(err, 'Generate'); } finally { st.making = false; g.setBusy?.(0); }
    };
    return h('div.card', h('div.card-head', h('h2', `${obj.label} Genetics`)),
      h('p.muted.small', { title: `${HOW_HELP} Ticked parts keep the mother's settings. Names are bred too.` }, 'Two parents make a brood of children. Play them, keep the good ones.'),
      parent('a', 'Mother (A)'), parent('b', 'Father (B)'),
      h('div.row', howSel, nSel, spreadSel, h('button.btn.primary', { onclick: generate }, 'Generate'),
        h('button.btn.small', { title: 'Swap mother and father', onclick: () => { [st.a, st.b] = [st.b, st.a]; st.sent = null; render(); } }, 'Swap A / B')),
      h('div.small.gen-keeps', h('span.muted', 'Keep the mother\'s: '), keepBoxes),
      st.kids.length ? h('div.table-wrap', h('table.list.gen-kids', h('tbody', st.kids.map((d, i) => h('tr',
        h('td.mono.muted', String(i + 1)), h('td', shown(d)),
        h('td.row.slot-btns', ...rowButtons(d),
          h('button.btn.small', { title: 'Make this child the mother', onclick: () => { st.a = d; st.sent = null; render(); } }, 'As A'),
          h('button.btn.small', { title: 'Make this child the father', onclick: () => { st.b = d; st.sent = null; render(); } }, 'As B'))))))) : null);
  }

  function morpher() {
    const tLabel = h('span.small.mono', `${Math.round(st.t * 100)} % B`);
    const slider = h('input.grow', { type: 'range', min: 0, max: 100, value: Math.round(st.t * 100), 'aria-label': 'From A to B',
      oninput: () => { st.t = Number(slider.value) / 100; tLabel.textContent = `${Math.round(st.t * 100)} % B`; moved(); } });
    const padSel = h('select', { 'aria-label': 'Pad', onchange: () => { st.pad = padSel.value; st.sent = null; render(); } },
      [['params', 'Pad: two settings'], ['four', 'Pad: four sounds (A, B, C, D)']].map(([v, t]) => h('option', { value: v, selected: v === st.pad }, t)));
    const opt = (sel) => [h('option', { value: '' }, '(none)'), ...pads.map((p) => h('option', { value: p.key, selected: p.key === sel }, padText(p)))];
    const xSel = h('select', { onchange: () => { st.x = xSel.value || null; } }, opt(st.x));
    const ySel = h('select', { onchange: () => { st.y = ySel.value || null; } }, opt(st.y));
    const dot = h('div.gen-dot');
    const place = () => { dot.style.left = `calc(${st.xy[0] * 100}% - 6px)`; dot.style.top = `calc(${(1 - st.xy[1]) * 100}% - 6px)`; };
    place();
    const corners = st.pad === 'four' ? [['bl', 'A'], ['br', 'B'], ['tl', 'C'], ['tr', 'D']].map(([at, t]) => h(`span.gen-corner.${at}`, t)) : null;
    const pad = h('div.gen-pad', { tabindex: 0, role: 'slider', 'aria-label': 'Morph pad (arrow keys move it)',
      title: st.pad === 'four' ? 'A bottom left, B bottom right, C top left, D top right' : 'Across and up set the two selected settings' }, corners, dot);
    const setXY = (x, y) => { st.xy = [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]; place(); moved(); };
    const fromEvent = (e) => { const r = pad.getBoundingClientRect(); setXY((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height); };
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture?.(e.pointerId); fromEvent(e); });
    pad.addEventListener('pointermove', (e) => { if (e.buttons) fromEvent(e); });
    pad.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.1 : 0.02;
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (move) { e.preventDefault(); setXY(st.xy[0] + move[0], st.xy[1] + move[1]); }
    });
    const keep = () => {
      const d = result();
      if (!d) { toast('Select A and B first.', 'warn'); return; }
      toEditor(st.a && st.b ? withName(obj, d, morphName(obj, st.a, st.b)) : d);
    };
    return h('div.card', h('div.card-head', h('h2', `${obj.label} Morpher`)),
      h('p.muted.small', { title: `Every amount moves from A to B in a straight line; lists and switches change half way. ${mode === 'auto' ? `The first move sends the whole ${what}, then only what changed.` : ''} The pad sets two settings on top, or blends four sounds.` },
        mode === 'none' ? 'Slide from A to B. Keep opens the result.' : mode === 'into' ? 'Slide from A to B. The result goes into the slot above and plays as you move.' : 'Slide from A to B. The result plays on the unit as you move.'),
      st.pad === 'four' ? null : h('div.row', h('span', 'A'), slider, h('span', 'B'), tLabel),
      h('div.row.gen-morph', pad,
        h('div.col', padSel,
          st.pad === 'four' ? [parent('c', 'C (top left)'), parent('d', 'D (top right)')]
            : [h('label.field', 'Pad across', xSel), h('label.field', 'Pad up', ySel)],
          h('button.btn.small', { title: `Open the result as it sounds now on the ${page} page`, onclick: keep }, `Keep on the ${page} page`))));
  }

  function maker() {
    const sources = () => ({ a: st.a, b: st.b, p: current(), ...Object.fromEntries(st.kids.slice(0, 8).map((d, i) => [`k${i}`, d])) });
    const choices = [['a', 'A'], ['b', 'B'], ['p', `${page} page`], ...st.kids.slice(0, 8).map((_, i) => [`k${i}`, `Child ${i + 1}`])];
    const sel = (key) => h('select', { 'aria-label': key, onchange: (e) => { st.choice[key] = e.target.value; } },
      choices.map(([v, t]) => h('option', { value: v, selected: st.choice[key] === v }, t)));
    const build = () => {
      const src = sources();
      const base = src[st.choice[parts[0]?.key]] || current();
      const skipped = new Set();
      const d = patchMaker(obj, base, src, st.choice, { ctx: g.ctx, options: st.options, skipped });
      if (mode !== 'none') play(d);
      toEditor(d);
      // parts the definition's rule kept as the first part's sound (e.g. an operator with another role there)
      if (skipped.size) {
        const why = (cfg.options || []).filter((o) => st.options[o.key]).map((o) => o.label).join(', ');
        toast(`${parts.filter((p) => skipped.has(p.key)).map((p) => p.label).join(', ')}: kept as in ${choices.find(([v]) => v === st.choice[parts[0].key])?.[1] ?? 'the first part'}${why ? ` (${why})` : ''}`, 'info', 5000);
      }
    };
    return h('div.card', h('div.card-head', h('h2', 'Patch Maker')),
      h('p.muted.small', { title: `A new ${what} put together part by part from others. A part with no sound selected yet keeps the sound of the first part.` }, 'Take each part from another sound.'),
      h('div.table-wrap', h('table.list.gen-parts', h('tbody', parts.map((p) => h('tr', h('td', p.label), h('td', sel(p.key))))))),
      h('div.row', h('button.btn', { onclick: build }, mode === 'none' ? `Build and open` : 'Build, play and open')));
  }

  /** The definition's switches (generator.options), for every tool on the page. */
  function optionRow() {
    if (!cfg.options?.length) return null;
    return h('div.row.small.gen-options', cfg.options.map((o) => h('label.gen-option', { title: o.help || '' },
      h('input', { type: 'checkbox', checked: !!st.options[o.key], onchange: (e) => { st.options[o.key] = e.target.checked; } }), ` ${o.label}`)));
  }

  function render() {
    renderInto();
    clear(body).append(cfg.note ? shortNote(cfg.note) : null, into ? intoEl : null, optionRow(), genetics(), cfg.morph === false ? null : morpher(), maker());
  }
  render();
  return {
    destroy: () => {
      clearTimeout(timer);
      for (const off of offs) off?.();
      if (!into) return;
      into.views--;
      if (!into.pending && !into.reading) return;
      // left while a result is in the slot (or the backup read before one is on its way): asked once the next page is
      // shown (not when this page is only drawn again); the device closing asks before it closes (g.leaveGuards, the
      // shell), so here it is already settled
      setTimeout(async () => {
        if (into.reading) { await into.reading.catch(() => null); await new Promise((r) => setTimeout(r, 0)); }
        if (into.views > 0 || !into.pending || into.asking) return;
        if (g.destroyed) { toast(`${cap(into.pending.label)} keeps the Generator's result. Its backup is in the Branch Library ("${into.pending.entryName}"): the Generator page offers to put it back next time.`, 'warn', 10000); return; }
        askInto(g, obj, 'page').catch((err) => g.error?.(err, 'Generator'));
      }, 0);
    },
  };
}
