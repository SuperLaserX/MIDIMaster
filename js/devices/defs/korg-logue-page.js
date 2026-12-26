// The page User units: what is in the slots for own oscillators and effects, saved as files and loaded from files (korg-logue-units.js).
import { h, clear, shortNote, toast, downloadBlob, pickFiles, confirmDialog } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { KINDS as FIRST, headOf as firstHead, slotLabel as firstLabel, unitsOf } from './korg-logue-units.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), TITLES = { osc: 'Oscillators', mod: 'Mod effects', delay: 'Delays', reverb: 'Reverbs', fx: 'Effects' };
/** U: the functions of logueUnits, or of logueUnits2 (korg-logue-load2.js), which gives headOf, accept, mime, clearUnit and its kinds of slots too. wayOut: what to do when a faulty unit stops this one, for the question. */
export function unitsPage(root, g, U, wayOut) {
  const { name: NAME, file: FILE, fileOf, loadUnit, readNames, readUnit, unitOf, clearUnit, headOf = firstHead, accept = `${FILE},.zip`, mime = 'application/zip', KINDS = FIRST, slotLabel = firstLabel, what = 'oscillators and effects', title = 'User units' } = U;
  const head = h('div.obj-top'), body = h('div.col'); root.append(head, body); let gone = false, working = false;
  const ch = () => (g.channel ?? 0) & 15, seen = () => unitsOf(g.ctx), busy = (t) => g.setBusy?.(t ? 1 : 0, t);
  const guard = (what, run) => async () => { if (working) return; working = true; try { await run(); } catch (err) { g.error?.(err, what); } finally { working = false; busy(''); if (!gone) render(); } };
  const save = (f) => downloadBlob(f.bytes, f.name, mime), all = () => Object.entries(KINDS).flatMap(([kind, k]) => upTo(k.slots).filter((s) => seen()?.[kind]?.[s]).map((s) => [k.module, s]));
  const read = guard('Read user units', async () => { await readNames(g, ch()); });
  const saveOne = (module, slot) => guard('Save a user unit', async () => { busy(`Reading ${slotLabel(module, slot)}`); const u = await readUnit(g, ch(), module, slot); if (!u) { toast('This slot is empty now. Read the units again.', 'warn', 4000); return; } save(fileOf(u)); });
  const saveAll = guard('Save all user units', async () => {
    const files = []; for (const [m, s] of all()) { busy(`Reading ${slotLabel(m, s)}`); const u = await readUnit(g, ch(), m, s); if (gone) return; if (u) { const f = fileOf(u); files.push({ name: `${slotLabel(m, s)} ${f.name}`, bytes: f.bytes }); } }
    downloadBlob(zipBytes(files), `${NAME} user units.zip`, 'application/zip'); toast(`${files.length} user units saved.`, 'good');
  });
  const load = (module, slot) => guard('Load a user unit', async () => {
    const f = await pickFiles(accept); if (!f.length) return; const u = await unitOf(new Uint8Array(await f[0].arrayBuffer()));
    const r = await loadUnit(g, ch(), module, slot, u, { keep: (old) => save(fileOf(old)), ask: (text) => confirmDialog('Load a user unit', `${text} A faulty unit can stop the ${NAME}: ${wayOut}`, 'Load') });
    if (r.loaded) { toast(`${headOf(u).name} is loaded.`, 'good'); await readNames(g, ch()); }
  });
  const remove = (module, slot) => guard('Remove a user unit', async () => {
    const r = await clearUnit(g, ch(), module, slot, { keep: (old) => save(fileOf(old)), ask: (text) => confirmDialog('Remove a user unit', text, 'Remove') });
    if (r.cleared) { toast('The slot is empty.', 'good'); await readNames(g, ch()); }
  });
  function row(kind, module, slot) {
    const u = seen()[kind]?.[slot];
    return h('tr', h('td', String(slot + 1)), h('td', u ? u.name : h('span.muted', 'empty')), h('td', u?.version ?? ''), h('td', (u?.params ?? []).map((p) => p.name).join(', ')),
      h('td.row', u ? h('button.btn.small.ghost', { title: 'Save this unit as a file', onclick: saveOne(module, slot) }, 'Save') : null, h('button.btn.small.ghost', { title: 'Load a unit from a file into this slot', onclick: load(module, slot) }, 'Load'), u && clearUnit ? h('button.btn.small.ghost', { title: 'Empty this slot. The unit is saved as a file first', onclick: remove(module, slot) }, 'Remove') : null));
  }
  function render() {
    clear(head); clear(body); const found = seen(), some = found && all().length > 0; head.append(h('h1', title));
    body.append(shortNote(`Your own ${what} in the ${NAME}. They can be read, saved and loaded here.`),
      h('div.row', h('button.btn.small', { onclick: read, title: 'Read what is in every slot. It changes nothing' }, found ? 'Read again' : 'Read'), some ? h('button.btn.small.ghost', { onclick: saveAll, title: 'All units as files in one ZIP file' }, 'Save all') : null));
    if (!found) return;
    for (const [kind, k] of Object.entries(KINDS)) body.append(h('h3', TITLES[kind]), h('div.table-wrap', h('table.list', h('thead', h('tr', ['Slot', 'Name', 'Version', 'Settings', ''].map((t) => h('th', t)))), h('tbody', upTo(k.slots).map((s) => row(kind, k.module, s))))));
  }
  render(); if (!seen()) setTimeout(() => { if (!gone) read(); }, 0);
  return { destroy() { gone = true; } };
}
