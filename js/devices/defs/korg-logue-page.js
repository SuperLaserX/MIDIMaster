// The page User units: what is in the slots for own oscillators and effects (korg-logue-units.js), saved to the Head Library or as files, and
// loaded from the library first, or from a file (korg-logue-library.js).
import { h, clear, shortNote, toast, downloadBlob, pickFiles, confirmDialog } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { KINDS as FIRST, headOf as firstHead, slotLabel as firstLabel, unitsOf } from './korg-logue-units.js';
import { fileEndings } from '../../core/mainlib/logue-units.js';
import { chooseUnit, keepOld, libraryOf, madeText, saveFile, savedText, saveUnits, wholeUnit } from './korg-logue-library.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), TITLES = { osc: 'Oscillators', mod: 'Mod effects', delay: 'Delays', reverb: 'Reverbs', fx: 'Effects' };
/** U: the functions of logueUnits, or of logueUnits2 (korg-logue-load2.js), which gives headOf, accept, mime, clearUnit and its kinds of slots too. wayOut: what to do when a faulty unit stops this one, for the question. */
export function unitsPage(root, g, U, wayOut) {
  const { name: NAME, file: FILE, fileOf, loadUnit, readNames, readUnit, unitOf, clearUnit, headOf = firstHead, accept, mime = 'application/zip', KINDS = FIRST, slotLabel = firstLabel, what = 'oscillators and effects', title = 'User units', platform } = U;
  const head = h('div.obj-top'), body = h('div.col'); root.append(head, body); let gone = false, working = false;
  const ch = () => (g.channel ?? 0) & 15, seen = () => unitsOf(g.ctx), busy = (t) => g.setBusy?.(t ? 1 : 0, t);
  const guard = (what, run) => async () => { if (working) return; working = true; try { await run(); } catch (err) { g.error?.(err, what); } finally { working = false; busy(''); if (!gone) render(); } };
  const save = (f) => downloadBlob(f.bytes, f.name, mime), all = () => Object.entries(KINDS).flatMap(([kind, k]) => upTo(k.slots).filter((s) => seen()?.[kind]?.[s]).map((s) => [k.module, s]));
  const read = guard('Read user units', async () => { await readNames(g, ch()); });
  const saveOne = (module, slot) => guard('Save a user unit', async () => { busy(`Reading ${slotLabel(module, slot)}`); const u = await readUnit(g, ch(), module, slot); if (!u) { toast('This slot is empty now. Read the units again.', 'warn', 4000); return; } save(fileOf(u)); });
  const keep = (module, slot) => (old) => keepOld(g, platform, old, slotLabel(module, slot), () => save(fileOf(old)));
  const library = async () => { const lib = await libraryOf(g); if (!lib) throw new Error('The Head Library could not be opened.'); return lib; };
  const toLibrary = (slots) => guard('Save to library', async () => {
    const lib = await library(), units = []; for (const [m, s] of slots()) { busy(`Reading ${slotLabel(m, s)}`); const u = await readUnit(g, ch(), m, s); if (gone) return; if (u) units.push({ unit: u, slot: slotLabel(m, s) }); }
    if (!units.length) { toast('This slot is empty now. Read the units again.', 'warn', 4000); return; } busy('Saving to the library'); toast(savedText(await saveUnits(g, lib, platform, units)), 'good', 5000);
  });
  const saveAll = guard('Save all user units', async () => {
    const files = []; for (const [m, s] of all()) { busy(`Reading ${slotLabel(m, s)}`); const u = await readUnit(g, ch(), m, s); if (gone) return; if (u) { const f = fileOf(u); files.push({ name: `${slotLabel(m, s)} ${f.name}`, bytes: f.bytes }); } }
    downloadBlob(zipBytes(files), `${NAME} user units.zip`, 'application/zip'); toast(`${files.length} user units saved.`, 'good');
  });
  const load = (module, slot, kind) => guard('Load a user unit', async () => {
    const lib = await libraryOf(g), from = lib ? await chooseUnit(lib, { platform, kind, place: slotLabel(module, slot) }) : { file: true }; if (!from) return;
    let file = null, u; if (from.patch) u = await wholeUnit(from.patch); else { const [f] = await pickFiles(accept ?? [...fileEndings(platform), '.zip'].join(',')); if (!f) return; file = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }; u = await unitOf(file.bytes); }
    const r = await loadUnit(g, ch(), module, slot, u, { keep: keep(module, slot), ask: (text) => confirmDialog('Load a user unit', `${text}${madeText(platform, u, headOf(u).name)} A faulty unit can stop the ${NAME}: ${wayOut}`, 'Load') });
    if (r.loaded) { toast(`${headOf(u).name} is loaded.`, 'good'); if (file && lib && !g.demo) await saveFile(lib, file); await readNames(g, ch()); }
  });
  const remove = (module, slot) => guard('Remove a user unit', async () => {
    const r = await clearUnit(g, ch(), module, slot, { keep: keep(module, slot), ask: (text) => confirmDialog('Remove a user unit', text, 'Remove') });
    if (r.cleared) { toast('The slot is empty.', 'good'); await readNames(g, ch()); }
  });
  function row(kind, module, slot) {
    const u = seen()[kind]?.[slot];
    return h('tr', h('td', String(slot + 1)), h('td', u ? u.name : h('span.muted', 'empty')), h('td', u?.version ?? ''), h('td', (u?.params ?? []).map((p) => p.name).join(', ')),
      h('td.row', h('button.btn.small.ghost', { title: 'Load a unit from the library, or from a file, into this slot', onclick: load(module, slot, kind) }, 'Load...'), u ? h('button.btn.small.ghost', { title: 'Keep this unit in the Head Library. A unit that is there already is not added again', onclick: toLibrary(() => [[module, slot]]) }, 'Save to library') : null,
        u ? h('button.btn.small.ghost', { title: 'Save this unit as a file', onclick: saveOne(module, slot) }, 'Save file') : null, u && clearUnit ? h('button.btn.small.ghost', { title: 'Empty this slot. The unit is kept in the library first', onclick: remove(module, slot) }, 'Remove') : null));
  }
  function render() {
    clear(head); clear(body); const found = seen(), some = found && all().length > 0; head.append(h('h1', title));
    body.append(shortNote(`Your own ${what} in the ${NAME}. Load takes them from the Head Library, or from a file. The library keeps each unit once. The unit in a slot is kept there before another one goes in.`),
      h('div.row', h('button.btn.small', { onclick: read, title: 'Read what is in every slot. It changes nothing' }, found ? 'Read again' : 'Read'), some ? h('button.btn.small', { onclick: toLibrary(all), title: 'Keep every unit in the Head Library, each once' }, 'Save all to library') : null, some ? h('button.btn.small.ghost', { onclick: saveAll, title: 'All units as files in one ZIP file' }, 'Save all files') : null));
    if (!found) return;
    for (const [kind, k] of Object.entries(KINDS)) body.append(h('h3', TITLES[kind]), h('div.table-wrap', h('table.list', h('thead', h('tr', ['Slot', 'Name', 'Version', 'Settings', ''].map((t) => h('th', t)))), h('tbody', upTo(k.slots).map((s) => row(kind, k.module, s))))));
  }
  render(); if (!seen()) setTimeout(() => { if (!gone) read(); }, 0);
  return { destroy() { gone = true; } };
}
