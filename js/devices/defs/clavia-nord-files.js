// Opening and saving the program files of the later Nords (clavia-nord-cbin.js): used by the Electro 6 and 7, the Piano 4 and the Grand.
import { soundsOf } from './clavia-nord-cbin.js';
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';

/**
 * P: the kind of a program file; live: the ending of a Live program, which is a program with another kind;
 * nameOf(d), fromFile(bytes, name): of the editor; label(d): the place for the Head Library; opened, saved: what the messages say next.
 */
export function programFiles({ P, NAME, live, nameOf, fromFile, label, opened = 'Send puts the settings that have a control change into the unit; for all of it, save the file and load it with the sound manager.', saved = 'Saved. Load it into the unit with the sound manager.' }) {
  const ends = [P.ending, live.replace(/\0/g, '')], at4 = (b, k) => [...k].every((c, i) => b[8 + i] === c.charCodeAt(0));
  /** Only the kind of a Live program is another one; it has no place among the programs. */
  const asProgram = (b) => { if (!at4(b, live) || b.length !== P.size) return b; const o = Uint8Array.from(b); [...P.kind].forEach((c, i) => { o[8 + i] = c.charCodeAt(0); }); o[12] = 255; return o; };
  /** Only the sound counts for the sound manager: the place is left as it is. */
  const file = (d) => P.file(d);
  async function open(api) {
    const [f] = await (api.pickFiles ?? pickFiles)([...ends.map((e) => `.${e}`), `.${P.ending}b`, `.${P.ending.slice(0, -1)}b`, '.zip'].join(','), false) ?? []; if (!f) return;
    let found; try { found = await soundsOf(f, ends); } catch (err) { api.toast(`${f.name}: ${err.message}`, 'warn'); return; }
    if (!found.length) { api.toast(`${f.name} has no programs of the ${NAME}.`, 'warn'); return; }
    let at = 0; if (found.length > 1) { const x = await api.form(`${found.length} programs in ${f.name}`, [{ key: 'n', label: 'Open', type: 'select', value: '0', options: found.map((e, i) => ({ value: String(i), label: e.path.replace(/^[^/]*\//, '').replace(/\.[^.]*$/, '') })) }], 'Open'); if (!x) return; at = Number(x.n); }
    const b = asProgram(Uint8Array.from(await found[at].bytes())), no = P.refuse(b); if (no) { api.toast(`${found[at].name}: ${no}`, 'warn', 10000); return; }
    api.setData(fromFile(b, found[at].name)); api.toast(`${found[at].name} is in the editor. ${opened}`, 'info', 10000);
  }
  function save(api) { const n = nameOf(api.data).trim() || 'Program'; (api.save ?? downloadBlob)(file(api.data), `${n.replace(/[\\/:*?"<>|]/g, '-')}.${P.ending}`); api.toast(saved, 'good'); }
  /** For the Head Library. */
  const readFile = (name, bytes) => { const b = asProgram(bytes); if (P.refuse(b)) return null; const d = fromFile(b, name); return [{ object: 'program', name: nameOf(d), label: label(d), data: d, msgs: [] }]; };
  return {
    file, readFile, actions: [
      { label: 'Open file', title: `A program (.${P.ending}), or one out of a backup or a bundle of the sound manager`, run: open },
      { label: 'Save file', title: `The whole program as a file for the sound manager (.${P.ending})`, run: save },
    ],
  };
}
