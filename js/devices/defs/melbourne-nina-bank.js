// The banks of the Nina: NINA_BANK_<NAME>.zip with up to 127 presets (NNN_NAME.json) and the wavetables of your own that they use (NAME.wav). The unit
// reads them from a USB stick. Its scripts put the names of the files into commands without quotes: only letters, digits, _ and - are written.
import { h, clear, toast, shortNote, confirmDialog, downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { readZip, isZip } from '../../core/disk/zip.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { BytesSource } from '../../core/disk/source.js';
import { FACTORY_WAVES } from './melbourne-nina-data.js';
import * as X from './melbourne-nina-protocol.js';
import { setWaves } from './melbourne-nina-sound.js';

export const PRESETS = 127, NAME_LENGTH = 20, WAVES = 127, NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
const EVENT = 'nina-bank', banks = new WeakMap(), three = (n) => String(n).padStart(3, '0');
export const cleanName = (t, room = NAME_LENGTH) => [...String(t ?? '').toUpperCase().replace(/ /g, '_')].filter((c) => NAME_CHARS.includes(c)).join('').slice(0, room);
export const cleanWave = (t) => String(t ?? '').replace(/ /g, '_').replace(/[^\w-]/g, '').slice(0, 40);
export const newBank = (name = 'BANK') => ({ name, items: new Map(), waves: new Map(), before: null, open: null, dirty: false });
export const bankOf = (g) => banks.get(g) ?? null;
const changed = (g) => { const b = bankOf(g); setWaves(b ? [...b.waves.keys()] : []); g.emit?.(EVENT); };
export const setBank = (g, b) => { banks.set(g, b); changed(g); };

/** A bank -> { bank, left: names of files that are no part of it }; null when it is none. */
export async function readBank(bytes, file = '', read = X.readPatch) {
  if (!isZip(bytes)) return null;
  const zip = await readZip(new BytesSource(bytes, file)), bank = newBank(/^(?:nina_(?:pattern_)?bank_)?(.*?)(?: ?\(\d+\))?\.zip$/i.exec(String(file).replace(/^.*[\\/]/, ''))?.[1] || 'BANK'), left = [];
  for (const e of zip.entries) {
    if (e.dir || /(^|\/)(__MACOSX\/|\.)/.test(e.name)) continue;
    const name = e.name.replace(/^.*\//, ''), m = /^(\d{3})_(.+)\.json$/i.exec(name), n = Number(m?.[1]);
    if (m && n >= 1 && n <= PRESETS && !bank.items.has(n) && e.size < 4e6) { const b = await zip.read(e); if (read(b)) { bank.items.set(n, { name: m[2], bytes: b }); continue; } } else if (/\.wav$/i.test(name) && e.size < 4e6) { bank.waves.set(name.slice(0, -4), await zip.read(e)); continue; }
    left.push(name);
  }
  return bank.items.size || bank.waves.size ? { bank, left } : null;
}
const waveFiles = (b) => [...b.waves].map(([n, bytes]) => ({ name: `${n}.wav`, bytes }));
export const bankFile = (b, kind = 'NINA_BANK') => `${kind}_${cleanName(b.name) || 'BANK'}.zip`;
export const writeBank = (b) => zipBytes([...[...b.items].sort((x, y) => x[0] - y[0]).map(([n, k]) => ({ name: `${three(n)}_${cleanName(k.name, 60) || 'UNNAMED'}.json`, bytes: k.bytes })), ...waveFiles(b)]);
export const WAVES_FILE = 'nina_wavetables.zip', writeWaves = (b) => zipBytes(waveFiles(b));
/** Wavetables that the presets name and that are neither the unit's own nor in the bank. */
export function missingWaves(b) { const all = new Set(); for (const k of b.items.values()) { const d = X.readPatch(k.bytes); for (const l of [X.STATE_A, X.STATE_B]) { const n = d && X.waveOf(d, l); if (n && !FACTORY_WAVES.includes(n) && !b.waves.has(n)) all.add(n); } } return [...all].sort(); }

export function openPreset(g, n) { const b = bankOf(g), k = b?.items.get(n), d = k && X.readPatch(k.bytes, k.name); if (!d) throw new Error('This place is empty.'); b.open = n; g.setObjectData('patch', d, { unsent: true }); g.emit?.(EVENT); return d; }
/** The Patch page into a place of the bank. What was there is kept for Put back. */
export async function savePreset(g, d, n, { confirm = confirmDialog } = {}) {
  let b = bankOf(g); if (!b) setBank(g, b = newBank()); if (!Number.isInteger(n) || n < 1 || n > PRESETS) return null;
  const name = cleanName(X.nameOf(d), 60), old = b.items.get(n); if (!name) throw new Error('The preset needs a name.'); if (/^(BLANK|BASIC)$/.test(name)) throw new Error(`The Nina takes a preset with the name ${name} as an empty place. Choose another name.`);
  if (old && !(await confirm('Replace the preset', `${three(n)} is ${old.name}. Replace it in the bank?`, 'Replace', true))) return null;
  b.dirty = true; b.before = { n, item: old ?? null }; b.items.set(n, { name, bytes: X.writePatch(d) }); b.open = n; changed(g); return `${three(n)} ${name}`;
}
export function clearPreset(g, n) { const b = bankOf(g), item = b?.items.get(n); if (!item) return; b.dirty = true; b.before = { n, item }; b.items.delete(n); if (b.open === n) b.open = null; changed(g); }
export function putBack(g) { const b = bankOf(g), was = b?.before; if (!was) return null; if (was.item) b.items.set(was.n, was.item); else b.items.delete(was.n); b.before = null; changed(g); return three(was.n); }
export function putWave(g, name, bytes) {
  let b = bankOf(g); if (!b) setBank(g, b = newBank()); const n = cleanWave(name); if (!n) throw new Error('The wavetable needs a name.'); if (FACTORY_WAVES.includes(n)) throw new Error(`${n} is a wavetable of the Nina itself. Choose another name.`);
  if (!b.waves.has(n) && b.waves.size + FACTORY_WAVES.length >= WAVES) throw new Error(`The Nina holds ${WAVES} wavetables, its own ${FACTORY_WAVES.length} included.`); b.dirty = true; b.waves.set(n, bytes); changed(g); return n;
}
export async function openBank(g, files) {
  const f = files?.[0]; if (!f) return null; const r = await readBank(new Uint8Array(await f.arrayBuffer()), f.name); if (!r) throw new Error('This is no bank of Nina presets. Pattern banks open on the Patterns page.');
  setBank(g, r.bank); toast(`${r.bank.items.size} presets, ${r.bank.waves.size} wavetables${r.left.length ? `. Left out: ${r.left.slice(0, 3).join(', ')}${r.left.length > 3 ? ` and ${r.left.length - 3} more` : ''}` : ''}.`, r.left.length ? 'warn' : 'good', 4000); return r.bank;
}

/** The Bank page. */
export function bankPage(root, g) {
  const top = h('div.obj-top.groove-top'), body = h('div'), guard = (label, fn) => async () => { try { await fn(); } catch (err) { g.error(err, label); } }; let scroll = 0; root.append(top, body);
  const drop = async () => !bankOf(g)?.dirty || confirmDialog('Open another bank', 'Changes in this bank that you have not saved as a file are lost.', 'Open', true);
  function render() {
    const b = bankOf(g); clear(top); clear(body);
    top.append(h('h1', 'Bank'), h('button.btn.small.primary', { onclick: guard('Open the bank', async () => { const f = await pickFiles('.zip', false); if (f?.length && await drop()) await openBank(g, f); }) }, 'Open a bank'), h('button.btn.small', { onclick: guard('New bank', async () => { if (await drop()) setBank(g, newBank()); }) }, 'New bank'),
      h('button.btn.small', { disabled: !b?.items.size, title: 'A .zip file with the presets and the wavetables of your own', onclick: guard('Save the bank', () => { downloadBlob(writeBank(b), bankFile(b), 'application/zip'); b.dirty = false; }) }, 'Save the bank'),
      h('button.btn.small', { disabled: !b?.waves.size, title: `${WAVES_FILE}: only the wavetables, for Import Wavetables on the Nina`, onclick: guard('Save the wavetables', () => downloadBlob(writeWaves(b), WAVES_FILE, 'application/zip')) }, 'Save the wavetables'),
      h('button.btn.small', { disabled: !b?.before, title: 'The place that changed last', onclick: guard('Put back', () => { const n = putBack(g); if (n) toast(`${n} is as it was before.`, 'good', 2500); }) }, 'Put back'),
      shortNote('Copy the file to a USB stick (FAT32), outside of any folder. On the Nina: SYSTEM, BANK/PRESET MANAGEMENT, Import Bank. OVERWRITE replaces the presets with the same numbers and renames the bank. MERGE fills empty places and leaves out names that the bank has. Export Bank writes a bank to the stick. Make a backup on the Nina first.'));
    if (!b) { body.append(h('div.card.wide', h('div.empty', 'No bank open. Open a NINA_BANK file, or make a new bank.'))); return; }
    const name = h('input', { type: 'text', value: cleanName(b.name), maxLength: NAME_LENGTH, title: `Up to ${NAME_LENGTH} characters: A to Z, 0 to 9, _ and -`, oninput: (e) => { e.target.value = b.name = cleanName(e.target.value); } }), gone = missingWaves(b);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { scroll = wrap.scrollTop; } }, h('table.list', h('thead', h('tr', h('th', 'No.'), h('th', 'Preset'), h('th', ''))), h('tbody', Array.from({ length: PRESETS }, (_, i) => i + 1).map((n) => {
      const k = b.items.get(n), btn = (label, title, fn, disabled) => h('button.btn.small', { title, disabled, onclick: guard(label, fn) }, label);
      return h('tr', h('td', three(n)), h('td', k ? h(n === b.open ? 'b' : 'span', k.name) : h('span.muted', 'empty')), h('td', h('div.row', btn('Open', 'On the Patch page', () => { openPreset(g, n); toast(`${k.name} is on the Patch page.`, 'good', 2500); }, !k), btn('Save here', 'The sound of the Patch page into this place', async () => { const d = g.objectData?.patch; if (!d) throw new Error('No sound on the Patch page yet.'); const t = await savePreset(g, d, n); if (t) toast(`${t} is in the bank. Save the bank as a file.`, 'good', 3000); }), btn('Remove', 'Out of this bank file. Put back undoes it', () => clearPreset(g, n), !k))));
    }))));
    body.append(h('div.card.wide', h('div.row', h('label.row', 'Name of the bank', name), h('span.muted', `${b.items.size} presets, ${b.waves.size} wavetables of your own`)), gone.length ? h('div.small.muted', `Wavetables that are not in this file: ${gone.join(', ')}. The Nina must have them.`) : null, wrap));
    setTimeout(() => { if (scroll) wrap.scrollTop = scroll; }, 0);
  }
  const off = g.on?.(EVENT, render); render(); return { destroy() { off?.(); } };
}
