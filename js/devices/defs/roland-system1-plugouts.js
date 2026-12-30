// Which PLUG-OUT a SYSTEM-1 or SYSTEM-1m holds. docs/devices/roland-system1.md, "PLUG-OUTs"; the words of their patches are in
// roland-system1-views.js.
//
// Address 70 is the area of updates. Two messages of it only ask: the operating system 1.30, run in our emulator, answers them and
// changes nothing. They are whole, fixed messages and nothing else of address 70 is ever sent.
import { engineFor } from '../engines.js';

/** The PLUG-OUTs whose values have names here: key in js/devices/engines.js -> name. */
export const VIEWS = { sh101: 'SH-101', sh2: 'SH-2', system100: 'SYSTEM-100', promars: 'PROMARS', system8: 'SYSTEM-8' };
const HEAD = [0xf0, 0x41, 0x10, 0x00, 0x00, 0x7e, 0x12];
export const ASK_TYPE = Uint8Array.from([...HEAD, 0x70, 0x00, 0x02, 0x00, 0x00, 0x0e, 0xf7]);
export const ASK_PLUGOUT = Uint8Array.from([...HEAD, 0x70, 0x00, 0x01, 0x00, 0x00, 0x0f, 0xf7]);
/** Is this one of the two questions: every byte of it. */
export const isQuestion = (raw) => [ASK_TYPE, ASK_PLUGOUT].some((q) => raw?.length === q.length && q.every((b, i) => raw[i] === b));

/** The data of the answer to a question: address 71 in place of 70, a right checksum and the right length; else null. */
export function answerTo(question, raw, size) {
  if (!raw || raw.length !== size + 13 || raw.at(-1) !== 0xf7) return null;
  if (HEAD.some((b, i) => raw[i] !== b) || raw[7] !== 0x71 || [8, 9, 10].some((i) => raw[i] !== question[i])) return null;
  if (Array.from(raw.slice(7, -1)).reduce((s, b) => s + b, 0) & 127) return null;
  return Array.from(raw.slice(11, 11 + size));
}
async function ask(g, question, size) {
  if (!isQuestion(question)) throw new Error('not one of the two questions'); // the last look before it goes
  const r = await g.client.request(question, { collect: (_m, raw) => !!answerTo(question, raw, size), complete: (got) => got.length > 0, timeout: 1500 });
  const m = r?.messages?.[0], data = m && answerTo(question, m.raw ?? m, size);
  if (!data) throw new Error('no answer');
  return data;
}
const word = (d, i) => (d[i] << 12) | (d[i + 1] << 8) | (d[i + 2] << 4) | d[i + 3];
/** The record of the PLUG-OUT: 48 nibbles; null when it is not one. */
export function readRecord(d) {
  if (d?.length !== 48 || d.some((v) => v > 15)) return null;
  const model = word(d, 8), empty = model === 0xffff;
  let name = '';
  for (let i = 16; i < 48; i += 2) { const c = (d[i] << 4) | d[i + 1]; if (!c) break; name += c >= 32 && c < 127 ? String.fromCharCode(c) : '?'; }
  return empty ? { model, name: '', version: 0, empty } : { model, name: name.trim(), version: word(d, 12), empty };
}
export const findPlugout = (host, UNIT) => ({
  note: 'Checked with the operating system and the PLUG-OUTs of Roland in an emulator, not on a unit.',
  find: async (g) => {
    const [type] = await ask(g, ASK_TYPE, 1);
    if (type > 1) return null; // not a SYSTEM-1 or SYSTEM-1m
    const rec = readRecord(await ask(g, ASK_PLUGOUT, 48));
    if (!rec) return null;
    return { places: [{ place: 'PLUG-OUT', bank: 8, ...rec }], text: rec.empty ? `No PLUG-OUT in the ${UNIT}. Its PLUG-OUT patches are on the Patch page.` : engineFor(host, rec) ? '' : `This editor has no words for the PLUG-OUT "${rec.name}".` };
  },
});
