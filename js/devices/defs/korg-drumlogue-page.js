// The page Drive of the drumlogue: the user units and samples on its USB drive (korg-drumlogue-drive.js).
import { h, clear, badge, toast, shortNote, confirmDialog, downloadBlob, pickFiles, formDialog } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import * as F from './korg-drumlogue-drive.js';
import { NAME, SAMPLES, upTo } from './korg-drumlogue-data.js';
import { demoFiles } from './korg-drumlogue-demo.js';

const drives = new WeakMap(); // the drive of each open device: { drive, seen }
export const driveOf = (g) => drives.get(g) ?? null;
/** Reads what is on the drive, and gives the names of the units to the page Sound. */
export async function useDrive(g, drive) {
  const seen = await F.scan(drive); drives.set(g, { drive, seen }); g.host?.device?.update?.({ drumlogueUnits: F.namesOf(seen) }); return seen;
}
const kb = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function drivePage(root, g) {
  const head = h('div.obj-top'), body = h('div.col'); root.append(head, body); let gone = false, working = false;
  const busy = (t) => g.setBusy?.(t ? 1 : 0, t), keep = async (name, bytes) => downloadBlob(bytes, name);
  const guard = (what, run) => async () => { if (working) return; working = true; try { await run(); } catch (err) { g.error?.(err, what); } finally { working = false; busy(''); if (!gone) render(); } };
  const again = async () => { const s = driveOf(g); busy('Reading the drive'); await useDrive(g, s.drive); }, done = async (text) => { await again(); toast(`${text} Eject the drive, then press the play button of the ${NAME}.`, 'good', 6000); };
  const open = guard('Open the drive', async () => {
    if (g.demo) { busy('Reading the drive'); await useDrive(g, F.memoryDrive(demoFiles())); return; }
    if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app.');
    let dir; try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'drumlogue' }); } catch (err) { if (err?.name === 'AbortError') return; throw err; }
    busy('Reading the drive'); await useDrive(g, await F.openFolder(dir));
  });
  const ask = (title, ok, warn = '') => (text) => confirmDialog(title, `${text}${warn}`, ok, true), FAULT = ` A faulty unit can stop the ${NAME}: then connect the drive again (switch on with REC held) and use Put back.`;
  const pick = async (accept) => { const [f] = await pickFiles(accept); return f ? { name: f.name.replace(/\.[^.]*$/, ''), bytes: new Uint8Array(await f.arrayBuffer()) } : null; };
  const load = (kind, old) => guard('Load a user unit', async () => { const f = await pick(F.P.file); if (f && await F.addUnit(driveOf(g).drive, kind, f.bytes, old, { keep, ask: ask(old ? 'Replace a user unit' : 'Add a user unit', old ? 'Replace' : 'Add', FAULT) })) await done('The unit is on the drive.'); });
  const drop = (kind, old) => guard('Remove a user unit', async () => { if (await F.removeUnit(driveOf(g).drive, kind, old, { keep, ask: ask('Remove a user unit', 'Remove') })) await done('The unit is removed.'); });
  const save = (path, name) => guard('Save a copy', async () => keep(name, await driveOf(g).drive.read(path)));
  const sample = (n) => guard('Load a sample', async () => {
    const f = await pick('.wav,.aif,.aiff'); if (!f) return; const dr = driveOf(g).drive, free = driveOf(g).seen.samples, first = n ?? upTo(SAMPLES).map((i) => i + 1).find((i) => !free.some((s) => s.n === i)) ?? 1;
    const r = await formDialog('Load a sample', [{ key: 'n', label: 'Number (1-128)', type: 'number', min: 1, max: SAMPLES, value: first }, { key: 'name', label: 'Name', type: 'text', value: f.name.replace(/^\d{3}_/, ''), maxlength: 40 }], 'Load'); if (!r) return;
    const file = await F.addSample(dr, Math.round(r.n), r.name, f.bytes, { keep, ask: ask('Replace a sample', 'Replace') }); if (file) await done(`${file} is on the drive.`);
  });
  const all = guard('Save the whole drive', async () => {
    const dr = driveOf(g).drive, l = await dr.all(), files = []; for (const [i, p] of l.entries()) { busy(`Reading the drive: ${i + 1} of ${l.length}`); files.push({ name: p, bytes: await dr.read(p) }); if (gone) return; }
    downloadBlob(zipBytes(files), `${NAME} drive.zip`, 'application/zip'); toast(`${files.length} files saved.`, 'good');
  });
  const back = guard('Put back', async () => { if (await F.putBack(driveOf(g).drive)) await done('The drive is as it was before.'); });
  const button = (label, title, onclick, more = {}) => h('button.btn.small.ghost', { title, onclick, ...more }, label);
  const table = (heads, rows) => h('div.table-wrap', h('table.list', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', rows)));
  const unitRow = (kind, u, i) => h('tr', h('td', String(i + 1)), h('td', u.name, u.why ? badge(u.why, 'warn') : null), h('td', u.version), h('td', u.params.map((p) => p.name).filter(Boolean).join(', ')),
    h('td.row', button('Save', 'Save this unit as a file', save(`${F.FOLDERS[kind][0]}/${u.file}`, u.file)), button('Replace', 'Load another unit into this place', load(kind, u)), button('Remove', 'Remove this unit from the drive', drop(kind, u))));
  function render() {
    clear(head); clear(body); const s = driveOf(g); head.append(h('h1', 'Drive'));
    body.append(shortNote(`Your user units and samples. Switch the ${NAME} on with REC held: it is then a USB drive.`),
      h('div.row', h('button.btn.small', { onclick: open, title: 'The drive of the unit, or a copy of it on this computer' }, s ? 'Open another drive...' : 'Open the drive...'), s ? button('Save the whole drive', 'All its files, with programs and kits, in one ZIP file', all) : null, s ? button('Put back', 'Undo the last change of the drive', back, { disabled: !s.drive.before }) : null, s ? h('span.muted', s.drive.label) : null));
    if (!s) return;
    for (const [kind, [, , title]] of Object.entries(F.FOLDERS)) body.append(h('div.row', h('h3', title), button('Add', 'Load a unit from a file', load(kind, null))), s.seen.units[kind].length ? table(['Place', 'Name', 'Version', 'Settings', ''], s.seen.units[kind].map((u, i) => unitRow(kind, u, i))) : h('p.muted', 'None.'));
    body.append(h('div.row', h('h3', 'Samples'), button('Add', 'Load a WAV or AIFF file', sample(null))), s.seen.samples.length ? table(['Number', 'Name', 'Size', ''], s.seen.samples.map((x) => h('tr', h('td', x.n ? String(x.n) : ''), h('td', x.name, x.why ? badge(x.why, 'warn') : null), h('td', kb(x.size)), h('td.row', button('Save', 'Save this sample as a WAV file', save(`${F.SAMPLE_DIR}/${x.file}`, x.file)), x.n ? button('Replace', 'Load another sample with this number', sample(x.n)) : null)))) : h('p.muted', 'None.'));
  }
  render(); return { destroy() { gone = true; } };
}
