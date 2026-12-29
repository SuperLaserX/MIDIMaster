// User units between a logue instrument's page and the Head Library: the list to choose from before a load, and the units that are
// saved there. What a unit is in the library: core/mainlib/logue-units.js.
import { h, clear, dialog, shortNote, toast } from '../../core/ui/dom.js';
import { UNIT_KINDS, keepUnit, madeFor, madeOf, modelOf, readUnitFile, registerUnits, unitPatch, unitsFor, wholeUnit, LOGUE_KIND } from '../../core/mainlib/logue-units.js';

/** The Head Library, or null: the page then works with files only. */
export async function libraryOf(g) { try { return (await g.host?.shell?.mainLibrary?.()) ?? null; } catch { return null; } }

const FILE = 'file';
/**
 * The first question of Load: a unit of the library that fits the slot, or a file. platform: the instrument's (PLACES); kind: the slot's.
 * -> { patch } | { file: true } | null (cancelled).
 */
export async function chooseUnit(lib, { platform, kind, place }) {
  const word = (UNIT_KINDS[kind] ?? 'unit').toLowerCase(), model = modelOf(platform), all = (await lib.allRows()).filter((r) => r.kind === LOGUE_KIND && r.unit?.kind === kind), rows = unitsFor(all, { kind, platform }), others = all.length - rows.length;
  const rest = others ? `${others} ${word}${others === 1 ? '' : 's'} for other instruments ${others === 1 ? 'is' : 'are'} not shown. ` : '', title = `Load into ${place}`;
  if (!rows.length) {
    const r = await dialog(title, h('div.col', h('p', `The library has no ${word} for the ${model}.`), shortNote(`${rest}Save to library on this page keeps the units of the ${model} there. The Head Library page imports unit files, folders and ZIP archives.`)), [{ label: 'Cancel', value: null }, { label: 'From a file...', value: FILE, primary: true }]);
    return r === FILE ? { file: true } : null;
  }
  // units of another instrument that this one takes too: the list says which
  const mixed = rows.some((r) => madeOf(r.unit) !== platform); let picked = rows[0]; const list = h('div'), find = h('input', { type: 'search', placeholder: 'Search names', 'aria-label': 'Search the units by name', oninput: () => draw() });
  function draw() {
    const words = find.value?.toLowerCase().split(/\s+/).filter(Boolean) ?? [], shown = rows.filter((r) => words.every((w) => `${r.name} ${r.unit.params.join(' ')}`.toLowerCase().includes(w)));
    if (!shown.includes(picked)) picked = shown[0] ?? null;
    const boxes = shown.map((r) => h('input', { type: 'radio', name: 'logue-unit', checked: r === picked, 'aria-label': `${r.name} ${r.unit.version}`, onchange: () => { picked = r; mark(); } })), trs = shown.map((r, i) => h('tr', { onclick: () => { picked = r; mark(); } }, h('td', boxes[i]), h('td', r.name), h('td', r.unit.version), mixed ? h('td.small', modelOf(madeOf(r.unit))) : null, h('td.small', r.unit.params.join(', ')), h('td.small', `${r.unit.size} bytes`), h('td.small.muted', r.subName)));
    const mark = () => shown.forEach((r, i) => { boxes[i].checked = r === picked; trs[i].classList.toggle('sel', r === picked); }); mark();
    clear(list).append(shown.length ? h('div.table-wrap.ml-table', h('table.list', h('thead', h('tr', ['', 'Name', 'Version', ...(mixed ? ['Made for'] : []), 'Settings', 'Size', 'Sub-library'].map((t) => h('th', t)))), h('tbody', trs))) : h('div.empty', 'Nothing matches.'));
  }
  draw();
  const r = await dialog(title, h('div.col.ml-pick', shortNote(`Each ${word} in the library that the ${model} takes. ${rest}`), rows.length > 8 ? find : null, list), [{ label: 'Cancel', value: null }, { label: 'From a file...', value: FILE }, { label: 'Load', value: () => picked ?? null, primary: true }]);
  if (r === FILE) return { file: true }; if (!r) return null;
  const patch = await lib.getPatch(r.sub, r.id); if (!patch?.native?.unit) throw new Error('This unit is not reachable. Reconnect the library folder.');
  return { patch };
}
export { wholeUnit };

const from = (g, slot) => ({ file: g.entry?.model ?? '', slot });
/** Units that were read, into the library, each once. units: [{ unit, slot (its name) }] -> { added, known, sub }. */
export async function saveUnits(g, lib, platform, units) { const l = []; for (const x of units) l.push(await unitPatch(platform, x.unit, { source: from(g, x.slot) })); return registerUnits(lib, l); }
/** The file that a unit was loaded from, into the library, as an import of it. */
export async function saveFile(lib, file) { return registerUnits(lib, [await readUnitFile(file.name, file.bytes)]); }
/** For the question before a load: which instrument a unit was made for, when it is not this one. */
export const madeText = (platform, u, name) => { const p = madeFor(platform, u); return p === platform ? '' : ` ${name} is made for the ${modelOf(p)}. The ${modelOf(platform)} takes it too.`; };
/**
 * Keeps the old unit of a slot before a load: in the library ('library'); where there is none, or in demo mode, or when it fails, as a file.
 * download(): saves the file.
 */
export async function keepOld(g, platform, unit, slot, download) {
  const lib = g.demo ? null : await libraryOf(g);
  if (lib) try { await keepUnit(lib, await unitPatch(platform, unit, { source: from(g, slot) })); return 'library'; } catch (err) { toast(`The library did not take the old unit (${err.message}). It is saved as a file.`, 'warn', 6000); }
  download(); return FILE;
}
/** What a save did, as a sentence. */
export function savedText({ added, known, sub }) {
  const n = (x) => `${x} unit${x === 1 ? '' : 's'}`;
  if (!added) return known === 1 ? 'The library has this unit already.' : `The library has all ${n(known)} already.`;
  return `${n(added)} added to "${sub}" in the Head Library.${known ? ` ${known} ${known === 1 ? 'was' : 'were'} there already.` : ''}`;
}
