// Files of the minilogue xd's Sound Librarian: .mnlgxdprog (one program) and .mnlgxdlib (up to 500). A ZIP archive with
// FileInformation.xml, and for each program Prog_nnn.prog_bin (its 1024 bytes) and Prog_nnn.prog_info (who made it, a comment).

import { zipBytes } from '../../core/disk/zipwrite.js';
import { readZip, isZip } from '../../core/disk/zip.js';
import { BytesSource } from '../../core/disk/source.js';
import { isProgram, modern, nameAt, progLabel } from './korg-minilogue-xd-params.js';

const NAME = 'minilogue xd', PROGRAM = /(?:^|\/)Prog_(\d+)\.prog_bin$/i, ending = (t) => String(t || '').replace(/\.[^.]*$/, '');
const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));

/** The programs of a file: [{ n, data }] in their order; an error for a file that is not one or is damaged. */
export async function programsOf(raw) {
  const b = bytesOf(raw); if (!isZip(b)) throw new Error(`Not a ${NAME} program file.`);
  const zip = await readZip(new BytesSource(b)), found = zip.entries.map((e) => ({ e, m: PROGRAM.exec(e.name) })).filter((x) => x.m); if (!found.length) throw new Error(`Not a ${NAME} program file.`);
  const out = [];
  for (const { e, m } of found) { const d = e.size === 1024 ? await zip.read(e) : new Uint8Array(0); if (!isProgram(d)) throw new Error(`Its programs are not of the ${NAME}, or the file is damaged.`); out.push({ n: Number(m[1]), data: modern(Uint8Array.from(d)) }); }
  return out.sort((x, y) => x.n - y.n);
}
/** A .mnlgxdprog file of a program. */
export function programFile(d) {
  const text = (t) => new TextEncoder().encode(t);
  return zipBytes([
    { name: 'Prog_000.prog_bin', bytes: Uint8Array.from(d) },
    { name: 'Prog_000.prog_info', bytes: text('<?xml version="1.0" encoding="UTF-8"?>\n\n<xd_ProgramInformation>\n  <Programmer></Programmer>\n  <Comment></Comment>\n</xd_ProgramInformation>\n') },
    { name: 'FileInformation.xml', bytes: text(`<?xml version="1.0" encoding="UTF-8"?>\n\n<KorgMSLibrarian_Data>\n  <Product>${NAME}</Product>\n  <Contents NumFavoriteData="0" NumProgramData="1" NumPresetInformation="0"\n            NumTuneScaleData="0" NumTuneOctData="0">\n    <ProgramData>\n      <Information>Prog_000.prog_info</Information>\n      <ProgramBinary>Prog_000.prog_bin</ProgramBinary>\n    </ProgramData>\n  </Contents>\n</KorgMSLibrarian_Data>\n`) },
  ]);
}

/** One program of a file into the Program page: asks which when there are more. Nothing is sent. */
async function show(api, title, bytes) {
  let all; try { all = await programsOf(bytes); } catch (err) { api.toast(err.message, 'warn', 6000); return; }
  const f = all.length === 1 ? { i: '0' } : await api.form(`Open from ${title}`, [{ key: 'i', label: 'Program', type: 'select', value: '0', options: all.map((p, i) => ({ value: String(i), label: `${progLabel(p.n)} ${nameAt(p.data)}` })) }], 'Open'); if (!f) return;
  const d = all[Number(f.i)].data; api.g.setObjectData('program', d); api.toast(`${nameAt(d)} is in the editor. Nothing was sent.`, 'info', 6000); api.g.nav?.('program');
}

/** A program file as the Branch Library keeps it. */
export const fileKind = {
  kind: 'korg-minilogue-xd-file', label: `${NAME} program file`, accept: '.mnlgxdprog,.mnlgxdlib', ext: '.mnlgxdlib',
  identify: (raw, name) => { const b = bytesOf(raw); if (!isZip(b) || !/Prog_\d+\.prog_bin/.test(new TextDecoder('latin1').decode(b))) return null; return { name: ending(name) || 'Programs', notes: `${NAME} programs, from ${name || 'a file'}` }; },
  actions: [{ label: 'Open...', title: 'One of its programs into the Program page', run: (api, e) => show(api, e.name, e.bytes) }],
  patches: async (b) => (await programsOf(b)).map((p) => ({ object: 'program', name: nameAt(p.data), data: p.data, slot: progLabel(p.n), tags: [] })),
};
export const fileActions = [
  { label: 'Open file', title: 'A .mnlgxdprog or .mnlgxdlib file of Korg\'s Sound Librarian. Nothing is sent', run: async (api) => { const { pickFiles } = await import('../../core/ui/dom.js'), [f] = (await pickFiles(fileKind.accept, false)) || []; if (f) await show(api, f.name, new Uint8Array(await f.arrayBuffer())); } },
  { label: 'Save file', title: 'This program as a .mnlgxdprog file, for Korg\'s Sound Librarian', run: async (api) => { const { downloadBlob, safeFileName } = await import('../../core/ui/dom.js'); downloadBlob(programFile(api.data), `${safeFileName(nameAt(api.data) || 'Program')}.mnlgxdprog`, 'application/zip'); } },
];
/** For the Head Library: every program of a file, or null when it is another file. */
export async function readFile(_name, bytes) { let all; try { all = await programsOf(bytes); } catch { return null; } return all.map((p) => ({ object: 'program', data: p.data, name: nameAt(p.data), label: progLabel(p.n) })); }
