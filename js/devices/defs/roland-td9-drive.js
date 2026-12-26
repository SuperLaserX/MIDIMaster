// Roland TD-9: its USB memory (roland-td-drive.js) with the recordings of Quick Rec. Each recording is a file of its own; changes wait in the editor until they are saved.
import { toast, confirmDialog, downloadBlob } from '../../core/ui/dom.js';
import { tdDrive } from './roland-td-drive.js';
import * as F from './roland-td9-files.js';
import * as P from './roland-td9-params.js';

const { N, M, upTo } = F, own = (x) => x?.loadedKeys ?? x?.loaded ?? x, equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const C = tdDrive(F, {
  openLabel: 'Open',
  openPattern: (g, n) => { openRec(g, n); toast(`${codeOf(g, n)} is on the Pattern page.`, 'good', 2500); },
  mayLeave: async (g) => { const n = driveOf(g) ? editsOf(g).size : 0; return !n || confirmDialog('Open another USB memory', `${n} recording change${n === 1 ? ' is' : 's are'} not saved and will be lost. Go on?`, 'Go on'); },
  onDrive: (g, before, now) => { const loose = !before && now && waiting.get(own(g)); if (loose?.size) { waiting.set(now, new Map(loose)); loose.clear(); }
    const first = now && ![...editsOf(g).keys()].length && !asRead(g, placeOf(g)) ? [...now.patterns.keys()][0] : placeOf(g); if (first !== undefined && isOpen(g, first)) showRec(g, first);
    g.emit?.('groove-batch', { reload: true }); },
});
export const { driveOf, setDrive, openFolder, chooseDrive, placeText, readKit, openKit, places, saveKit, putBack, drivePage, goodBackups } = C;
const waiting = new WeakMap(), places0 = new WeakMap(); // changes by drive (or by app while none is open); the recording on the settings page
function editsOf(g) { const key = driveOf(g) ?? own(g); if (!waiting.has(key)) waiting.set(key, new Map()); return waiting.get(key); }

/** The backup last shown or opened, for the names the other pages show. */
export const memoryOf = (g) => { const dr = driveOf(g); return dr ? dr.backups.get(dr.use) ?? dr.backups.get(goodBackups(dr)[0]) ?? null : null; };
let named = null; P.kitNames.of = () => (named ? upTo(M.kits).map((k) => F.kitName(F.kitIn(named, k))) : null);
export function openSetup(g, n) { named = driveOf(g)?.backups.get(n) ?? null; return C.openSetup(g, n); }
export const saveSetup = C.saveSetup;

// ---------------------------------------------------------------- recordings
const asRead = (g, i) => driveOf(g)?.patterns.get(i) ?? null, blank = (i) => ({ head: N.makeRec(`REC ${F.noText('pattern', i)}`), file: new Uint8Array(0) });
export const slotOf = (g, i) => editsOf(g).get(i) ?? asRead(g, i) ?? blank(i);
export const isOpen = (g, i) => editsOf(g).has(i) || !!asRead(g, i);
export const codeOf = (g, i) => `${F.noText('pattern', i)} ${isOpen(g, i) ? F.nameOf(slotOf(g, i).head) : ''}`.trim();
export const placeOf = (g) => places0.get(own(g)) ?? 0;
/** Recording i on both of its pages. */
export function openRec(g, i) {
  const ps = ((g.grooveState ??= {}).pattern ??= { bank: 0, index: i, pattern: null, dirty: false, part: null, views: {}, audition: true, gm: false, all: false, kits: {} }); ps.index = i;
  showRec(g, i); g.emit?.('groove-batch', { reload: true });
}
export function showRec(g, i) { places0.set(own(g), i); g.setObjectData?.('rec', Uint8Array.from(slotOf(g, i).head)); }
/** The same music, whatever way its events stand in the file. */
const same = (a, b) => equal(a.head, b.head) && (equal(a.file, b.file) || equal(N.fit(a.head, a.file).file, b.file));
export function keepRec(g, i, x) { const was = asRead(g, i); if (was && same(was, x)) editsOf(g).delete(i); else editsOf(g).set(i, x); if (placeOf(g) === i) g.setObjectData?.('rec', Uint8Array.from(x.head)); }
/** The settings on the page as a change of their recording. */
export function keepSettings(g, d) { const i = placeOf(g), now = slotOf(g, i); if (!equal(now.head, d)) keepRec(g, i, N.fit(Uint8Array.from(d), now.file)); g.emit?.('groove-batch', { reload: true }); return i; }
export const pendingRecs = (g) => [...editsOf(g)].sort((a, b) => a[0] - b[0]).map(([i, x]) => ({ key: `pattern:${i}`, label: `${F.noText('pattern', i)} ${F.nameOf(x.head)}`, detail: equal(x.file, asRead(g, i)?.file ?? []) ? 'settings' : 'notes', undo: () => { editsOf(g).delete(i); if (placeOf(g) === i) showRec(g, i); } }));
/** Everything that waits, each into its file. -> its text, null when nothing was written. */
export async function saveRecs(g, { confirm = confirmDialog } = {}) {
  const list = pendingRecs(g), empty = [...editsOf(g)].find(([, x]) => !x.file.length); if (!list.length) { toast('No changes to save.', 'info', 2500); return null; }
  if (empty) throw new Error(`Recording ${codeOf(g, empty[0])} is empty: the TD-9 plays no empty one. Add a note or undo the change.`);
  const old = [...editsOf(g).keys()].filter((i) => asRead(g, i)), names = `${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
  if (old.length && !(await confirm('Save recordings', `Write ${names}? ${old.length === 1 ? 'One file is' : `${old.length} files are`} replaced.`, 'Save'))) return null;
  for (const [i, x] of [...editsOf(g)]) { await C.replace(g, 'pattern', i, x, `Recording ${F.noText('pattern', i)}`); editsOf(g).delete(i); }
  showRec(g, placeOf(g)); return names;
}
export async function readAgain(g) { if (!driveOf(g)) { await chooseDrive(g, M); return; } for (const i of [...driveOf(g).patterns.keys()]) await C.reread(g, 'pattern', i); }
/** A recording file into the first free place, or over the one on the page. */
export function takeRec(g, data) { let i = 0; while (i < F.RECORDINGS - 1 && isOpen(g, i)) i++; if (isOpen(g, i)) throw new Error('All 100 recordings are in use.'); keepRec(g, i, data); openRec(g, i); return i; }
export function saveRecFile(api) { const i = keepSettings(api.g, api.data), x = slotOf(api.g, i); if (!x.file.length) throw new Error('This recording has no notes.'); (api.download ?? downloadBlob)(F.writeFile(M, 'pattern', x), F.patternFile(i)); }
