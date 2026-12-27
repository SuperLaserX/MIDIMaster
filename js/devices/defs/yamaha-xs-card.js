// Yamaha MOX and the units after it: their card files, which are the Motif ES's (yamaha-motif-card.js) with other record sizes, names of 20 letters, six
// scenes, other arpeggios (yamaha-xs-arps.js) and the blocks of a sound in another order than over MIDI.

import { motifCard } from './yamaha-motif-card.js';
import { SONG_SETUP, STYLE_SETUP } from './yamaha-motif-files.js';
import { ARPEGGIOS, xsArps } from './yamaha-xs-arps.js';

const KEYS = 73, own = (first, part, link, parts, audio) => [`${first}0000`, `${first}3000`, ...['0100', '0200', '0300', '0400', '1000', '1100'].map((b) => first + b), [parts, [part, link]], audio];
/** The blocks of each record as they lie in a file: a block, or [how many, blocks]. */
export const FILE_ORDER = {
  voice: ['400000', '403000', '400100', '400200', '400300', '400400', '400500', '400600', [8, ['410000', '420000']]],
  drum: ['460000', '463000', '460100', '460200', '460300', '460400', '460500', '460800', [KEYS, ['470000']]],
  performance: own('30', '310000', '340000', 4, '354000'), mixing: own('36', '370000', '380000', 16, '394000'),
  master: ['330000', [4, ['320000']]], remote: ['010000', [12, ['011000']]],
  system: ['000000', '000300', '000400', '000500', '000600', '002000', '002100', '004000', [6, ['005000']], [6, ['006000']], [6, ['007000']], '003000'],
};
/** The records of a unit's files as fileForm (yamaha-motif-family.js) wants them. */
function fileLayout(def, order) {
  const KIND = {};
  for (const [key, list] of Object.entries(order)) {
    const blocks = [], K = def.format.KIND[key];
    let at = 0;
    for (const b of list) for (let i = 0; i < (typeof b === 'string' ? 1 : b[0]); i++) for (const base of typeof b === 'string' ? [b] : b[1]) { const x = K.blocks.find((q) => q.base === base && q.i === i); blocks.push({ ...x, at }); at += x.len; }
    if (at !== K.size) throw new Error(`file order of ${key}`);
    KIND[key] = { blocks, size: at };
  }
  const live = def.objects.find((o) => o.key === 'mixing');
  if (!live) return { format: { KIND }, objects: [] };
  const place = (o) => { const b = def.format.KIND.mixing.blocks.find((x) => o >= x.at && o < x.at + x.len); return KIND.mixing.blocks.find((x) => x.base === b.base && x.i === b.i).at + o - b.at; };
  return { format: { KIND }, objects: [{ key: 'mixing', size: live.size, init: () => new Uint8Array(live.size), params: live.params.map((p) => ({ ...p, offset: place(p.offset) })) }] };
}
/** The operating system writes only the first byte of a scene's levels (the volume of part 1) into a file and zeros after it. Such a scene gets the levels of the song. */
function repair(file, { S, mixing }) {
  for (const x of file.songs) for (const s of x.scenes) if (s?.mix && !s.mix.subarray(1).some(Boolean)) { const first = s.mix[0]; s.mix = S.makeLevels(mixing(x)); s.mix[0] = first; }
}
/** A new song or pattern as the operating system starts one. */
function emptyItem(x, S) {
  const { MIXING, FORM, STYLE_FIELDS: Y } = S, m = MIXING.init(), p = (group, label) => MIXING.params.find((q) => q.group === group && q.label === label), style = !!x.phrases, end = style ? STYLE_SETUP : SONG_SETUP;
  x.setup.fill(0xfe, end - 2, end); // no sixth scene
  p('Master effect', 'Master effect type').set(m, 0x820); m[p('Chorus', 'Parameter 10').offset + 1] = 52;
  S.mixingOf(x.setup, style).set(FORM.toFile('mixing', m, new Uint8Array(m.length)));
  if (style) for (let t = 0; t < 16; t++) S.setField(x.setup, Y.ownVoice, t, 1);
}
/** unit: as motifCard takes it; what is the same on all of these units is given here. */
export const xsCard = (unit) => motifCard({
  layout: fileLayout(unit.def, unit.order ?? FILE_ORDER), names: 32, voiceName: 20, categoryAt: 24, scenes: 6, sceneLevels: 5, levels: { bytes: 128, parts: 16 }, mixer: 0xa80, arpeggios: ARPEGGIOS, arpeggioForm: xsArps, firstCategory: () => 0xff, repair,
  settingsAt: 0, waveforms: false, plugins: false, second: false, patternScenes: false, sceneNote: 'The unit saves the levels of a scene wrongly into its files: only the volume of part 1. When you open such a file, the scene gets the levels of the song.', emptyItem, ...unit,
});
