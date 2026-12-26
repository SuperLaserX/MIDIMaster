// Yamaha S90 ES: the chain of its Sequence Play, from files its operating system 1.03 saved in the project's SH-3 emulator. No DOM.
// data (6757 bytes): the folder of the MIDI files (257 bytes, as the unit writes it, ended by 0), then 100 steps of 65 bytes: +00 what it does,
// +01 file name (16), then for each of the 16 MIDI channels: output port (0 off), internal switch, external switch.

const PATH = 257, STEP = 65, NAME = 16;
export const PLAY_STEPS = 100, FOLDER = PATH - 1, FILE_NAME = NAME - 1, PORTS = [[0, 'Off'], [1, '1'], [2, '2'], [3, '3']];
export const DOES = [[3, 'Play a MIDI file'], [0, 'Skip'], [1, 'Stop'], [2, 'End']];
const string = (b) => { const n = b.indexOf(0); return String.fromCharCode(...(n < 0 ? b : b.subarray(0, n))); };
const at = (i) => PATH + i * STEP;
export const folderOf = (d) => string(d.subarray(0, PATH));
/** { does, name, tracks: [{ port, internal, external }] } */
export function readStep(d, i) { const o = at(i); return { does: d[o], name: string(d.subarray(o + 1, o + 1 + NAME)), tracks: Array.from({ length: 16 }, (_, t) => { const p = o + 1 + NAME + t * 3; return { port: d[p], internal: !!d[p + 1], external: !!d[p + 2] }; }) }; }
export function writeStep(d, i, { does, name, tracks }) {
  const o = at(i);
  d[o] = does; d.fill(0, o + 1, o + 1 + NAME);
  if (does === 3) d.set(Array.from(name.slice(0, NAME - 1), (c) => c.charCodeAt(0)), o + 1);
  tracks.forEach((t, k) => d.set([t.port, Number(t.internal), Number(t.external)], o + 1 + NAME + k * 3));
}
export const setFolder = (d, text) => { d.fill(0, 0, PATH); d.set(Array.from(text.slice(0, PATH - 1), (c) => c.charCodeAt(0)), 0); };
export const NEW_TRACKS = () => Array.from({ length: 16 }, () => ({ port: 0, internal: true, external: true }));
/** The record of an empty chain. */
export function newChain() {
  const data = new Uint8Array(PATH + PLAY_STEPS * STEP);
  for (let i = 0; i < PLAY_STEPS; i++) writeStep(data, i, { does: 0, name: '', tracks: NEW_TRACKS() });
  return { kind: 'SQC', name: 'seq chain', label: Uint8Array.from('seq chain       ', (c) => c.charCodeAt(0)), no: 0, links: [], data };
}
