// Patterns with notes in the backups of a Roland drum module on a USB memory (roland-td-drive.js; TD-30: user patterns, SPD-30: phrases). A pattern lives in a backup: its
// settings (head) and its notes (file). Changes wait in the editor and go into the backup in use together (the backup last shown or opened on the page USB memory).
//   patternDrive(F) -> everything of tdDrive and the functions at its end
//   F.patternIn(memory, i), withPatterns(memory, [[i, { head, file }]]), patternOf(data), patternBytes(x), makePattern(name)
//   F.PTN  { count, code(i): its number on the unit, name(i): of an empty one, number(head, i): the head with its number in it, fit(head, file), one, many, own: words for the texts, accept, file: of a saved file }
import { downloadBlob, pickFiles, toast, formDialog, confirmDialog } from '../../core/ui/dom.js';
import { tdDrive } from './roland-td-drive.js';

export function patternDrive(F) {
  const { upTo, M, PTN } = F, no = (n) => (F.noText ?? ((_k, x) => String(x + 1).padStart(3, '0')))('backup', n), { count, code, one, many } = PTN;
  const C = tdDrive(F, {
    openPart: (g, key, n, i) => (key === 'pattern' ? showPattern(g, i, n) : null),
    openPattern: (g, n) => fromFile(g, need(g).patterns.get(n), { why: `${one} file ${F.noText('pattern', n)}` }),
    mayLeave: async (g) => { const dr = driveOf(g), k = dr ? pendingIn(dr) : 0; return !k || confirmDialog('Open another USB memory', `${k} ${one} change${k === 1 ? ' is' : 's are'} not saved and will be lost. Go on?`, 'Go on'); },
    onDrive: (g, before, now) => { const own = g?.loadedKeys ?? g?.loaded ?? g, loose = !before && now && waiting.get(own)?.get('none'); if (loose?.size && backupOf(g) !== null) { for (const [i, e] of loose) editsOf(g).set(i, e); loose.clear(); } },
  });
  const { driveOf, chooseDrive, goodBackups } = C;
  const need = (g) => { const dr = driveOf(g); if (!dr) throw new Error('Open the USB memory first (USB memory page).'); return dr; };

  /** The backup in use, null when there is none. */
  function backupOf(x) { const dr = driveOf(x); if (!dr) return null; if (dr.backups.get(dr.use)) return dr.use; return goodBackups(dr)[0] ?? null; }
  const memoryOf = (x) => { const n = backupOf(x); return n === null ? null : driveOf(x).backups.get(n); };
  // what waits: per drive and backup, or for the editor alone while no backup is open
  const waiting = new WeakMap(), keyOf = (x) => driveOf(x) ?? x?.loadedKeys ?? x?.loaded ?? x;
  function editsOf(x) { const key = keyOf(x), n = backupOf(x) ?? 'none'; if (!waiting.has(key)) waiting.set(key, new Map()); const all = waiting.get(key); if (!all.has(n)) all.set(n, new Map()); return all.get(n); }
  const pendingIn = (dr) => [...(waiting.get(dr)?.values() ?? [])].reduce((a, m) => a + m.size, 0);
  const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const asRead = (x, i) => { const memory = memoryOf(x); return memory ? F.patternIn(memory, i) : null; };
  const blank = (i) => ({ head: PTN.number(F.makePattern(PTN.name(i)), i), file: new Uint8Array(0) });
  /** Pattern i as it is here: { head, file }. */
  const slotOf = (x, i) => editsOf(x).get(i) ?? asRead(x, i) ?? blank(i);
  const isOpen = (x, i) => !!memoryOf(x) || editsOf(x).has(i);

  const places0 = new WeakMap(); // the user pattern on the page Pattern settings
  const placeOf = (g) => places0.get(g) ?? null;
  function showPattern(g, i, n) { const dr = driveOf(g); if (dr && n !== undefined) dr.use = n; places0.set(g, i); if (dr) dr.at.pattern = { n: backupOf(g), i }; const d = Uint8Array.from(slotOf(g, i).head); g.setObjectData('pattern', d); C.tell(g); return d; }
  function keepPattern(g, i, { head, file }) {
    const next = PTN.number(Uint8Array.from(head), i), was = asRead(g, i); if (was) PTN.number(was.head, i);
    if (was && equal(was.head, next) && equal(was.file, file)) editsOf(g).delete(i); else editsOf(g).set(i, { head: next, file });
    if (placeOf(g) === i) g.setObjectData?.('pattern', Uint8Array.from(next));
  }
  /** The settings on the page as a change of their pattern; the notes are cut or filled to the length. */
  function keepSettings(g, d) { let i = placeOf(g); if (i === null) { places0.set(g, 0); i = 0; } const now = slotOf(g, i); if (!equal(now.head, d)) keepPattern(g, i, PTN.fit(Uint8Array.from(d), now.file)); return i; }
  const pendingPatterns = (g) => [...editsOf(g)].sort((a, b) => a[0] - b[0]).map(([i, e]) => ({ key: `pattern:${i}`, label: `${code(i)} ${F.nameOf(e.head)}`, detail: equal(e.file, asRead(g, i)?.file ?? []) ? 'settings' : 'notes', undo: () => { editsOf(g).delete(i); if (placeOf(g) === i) showPattern(g, i); } }));
  /** Everything that waits, into the backup in use. -> its text, null when nothing was written. */
  async function savePatterns(g, { confirm = confirmDialog } = {}) {
    const list = pendingPatterns(g);
    if (!list.length) { toast('No changes to save.', 'info', 2500); return null; }
    const dr = need(g), n = backupOf(g); if (n === null) throw new Error(`They are part of a backup, and there is none here. Save a backup on the ${M.name} first (${F.SAVE}).`);
    const names = `${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
    if (!(await confirm(`Save ${many}`, `Replace ${names} in backup ${no(n)}?`, 'Save'))) return null;
    const what = `The ${many} in backup ${no(n)}`; await C.replace(g, 'backup', n, F.withPatterns(dr.backups.get(n), [...editsOf(g)]), what);
    editsOf(g).clear(); const i = placeOf(g); if (i !== null) showPattern(g, i); else C.tell(g); return what;
  }
  /** The backup in use from the USB memory again: the changes that wait stay. */
  async function readAgain(g) { const n = backupOf(g); if (n === null) { if (!driveOf(g)) await chooseDrive(g, M); return; } await C.reread(g, 'backup', n); }

  /** The content of a pattern file into a user pattern of the backup in use. */
  async function fromFile(g, data, { form = formDialog, why = 'the file' } = {}) {
    if (!data) throw new Error(`This ${one} file is damaged.`);
    const x = F.patternOf(data), r = await form(`Open the ${one}`, [{ key: 'i', label: 'Replace', type: 'select', value: String(placeOf(g) ?? 0), options: upTo(count).map((i) => ({ value: String(i), label: `${code(i)} ${isOpen(g, i) ? F.nameOf(slotOf(g, i).head) : ''}`.trimEnd() })) }]);
    if (!r) return null;
    const i = Number(r.i); keepPattern(g, i, x); showPattern(g, i); g.emit?.('groove-batch', { reload: true });
    toast(`${F.nameOf(x.head)} of ${why} is ${PTN.own} ${code(i)} here. Save it to the USB memory to keep it.`, 'good', 5000); return i;
  }
  async function openPatternFile(api) {
    const [f] = await (api.pickFiles ?? pickFiles)(PTN.accept, false) ?? []; if (!f) return null;
    const x = F.ownFile(new Uint8Array(await f.arrayBuffer())); if (x.kind !== 'pattern') throw new Error(`This is a ${x.kind} file, not a ${one}.`);
    return fromFile(api.g, x.data, { form: api.form, why: f.name || 'the file' });
  }
  function savePatternFile(api) {
    const i = keepSettings(api.g, api.data), x = slotOf(api.g, i); if (!x.file.length) throw new Error(`This ${one} has no notes: the ${M.name} saves no empty ${one} either.`);
    (api.download ?? downloadBlob)(F.writeFile(M, 'pattern', F.patternBytes(x)), PTN.file);
  }

  return { ...C, backupOf, memoryOf, pendingIn, slotOf, isOpen, placeOf, showPattern, keepPattern, keepSettings, pendingPatterns, savePatterns, readAgain, fromFile, openPatternFile, savePatternFile, editsOf };
}
