// The K2000 Program Editor's pages as a model: which firmware pages the program editor shows, the names
// it gives the fields the firmware leaves unnamed, and every setting of a program by those pages (the
// Head Library's "settings": group -> label -> the text the K2000 displays).

import { Program } from './kurzweil-k2000-program.js';
import { ProgramMap, pageEntries, formatParam, ALGORITHMS, romName } from './kurzweil-k2000-fwmodel.js';
import { completeProgram } from './kurzweil-k2000-krz.js';
import { romKeymapName } from './kurzweil-k2000-romkeymaps.js';
import { T } from './kurzweil-k2000-types.js';

// Firmware page ids (title objects) of the K2000 Program Editor.
export const PG = {
  COMMON: 0x51, LAYER: 0x52, KEYMAP: 0x53, OUTPUT: 0x54, PITCH: 0x55, AMPENV: 0x56, ENV2: 0x57,
  ENV3: 0x58, ENVCTL: 0x59, LFO: 0x5a, ASR: 0x5b, VTRIG: 0x5c, FUN: 0x5d, EFFECT: 0x5e,
};

// LAYER page row "S" holds the enable control's sense and its low/high window.
export const LAYER_NAMES = { '9:2': 'Enable sense', '1:0': 'Enable low', '11:0': 'Enable high' };

// The OUTPUT page overlays layouts for one- and two-output algorithms; name its fields by block.
export const OUTPUT_NAMES = {
  '286:14:3:2': 'Pair', '286:15:4:4': 'Pan', '286:15:2:2': 'Mode', '286:14:0:3': 'Gain', '286:3:4:4': 'Pan 2',
  '285:14:3:2': 'Upper Pair', '285:15:4:4': 'Upper Pan', '285:15:2:2': 'Upper Mode', '285:14:0:3': 'Upper Gain', '285:3:4:4': 'Upper Pan 2',
};

export const layerName = (e) => LAYER_NAMES[`${e.p.off}:${e.p.sh}`];
export const outputName = (e) => OUTPUT_NAMES[`${e.p.loc}:${e.p.off}:${e.p.sh}:${e.p.w}`];

/** Names on the EFFECT page: the program header's Wet/Dry and FX mod rows. */
export function effectName(e) {
  const { loc, off } = e.p;
  if (loc === 0x113 && off === 2) return 'Effect';
  if (loc === 0x113 && off === 3) return 'Wet/Dry';
  // Page rows: Wet/Dry (value, Source, Depth), then two FX mods (target, Adjust, Source, Depth).
  const mods = {
    6: 'Wet/Dry Source', 7: 'Wet/Dry Depth',
    11: 'Mod 1 Target', 8: 'Mod 1 Adjust', 9: 'Mod 1 Source', 10: 'Mod 1 Depth',
    15: 'Mod 2 Target', 12: 'Mod 2 Adjust', 13: 'Mod 2 Source', 14: 'Mod 2 Depth',
  };
  return loc === 0x107 ? mods[off] : null;
}

/** Names on the envelope pages. */
export function envName(e) {
  if (e.p.off === 1 && e.p.sh === 3) return 'Loop count';
  if (e.p.loc === 0x112 && e.p.off === 2) return 'Mode';
  return null;
}

export const blockName = (block) => ['F1', 'F2', 'F3', 'F4 AMP'][block - 1] || `F${block}`;

// The editor's layer cards in its order: [page, title, rename]
const LAYER_PAGES = [
  [PG.LAYER, 'Layer', layerName], [PG.KEYMAP, 'Keymap'], [PG.PITCH, 'Pitch'], [PG.OUTPUT, 'Output', outputName],
  [PG.VTRIG, 'Velocity triggers'],
];
const MOD_PAGES = [
  [PG.AMPENV, 'AMPENV', envName], [PG.ENV2, 'ENV2', envName], [PG.ENV3, 'ENV3', envName], [PG.ENVCTL, 'Envelope control', envName],
  [PG.LFO, 'LFOs'], [PG.ASR, 'ASRs'], [PG.FUN, 'FUNs'],
];

/** The cards of the Program Editor (views/program.js) with settings of firmware pages: of the program (layer null) or of
 *  one layer: [{title, entries, block, rename}]. A setting stands in its card where map.read gives a value. */
export function programCards(map, layer) {
  const card = ([page, title, rename], block = null, group = null) => ({ title, entries: pageEntries(page, group), block, rename });
  if (layer === null) return [card([PG.COMMON, 'Common']), card([PG.EFFECT, 'Effect', effectName])];
  return [
    ...LAYER_PAGES.map((x) => card(x)),
    ...map.dspBlocks(layer).filter((b) => b.page).map((b) => card([b.page, `${blockName(b.block)} ${b.label}`], b.block, b.group)),
    ...MOD_PAGES.map(([page, title, rename]) => card([page, title, page === PG.ENVCTL ? undefined : rename])),
  ];
}

const shown = (s) => String(s).replace(/\s+/g, ' ').trim();

/**
 * Every setting of a program as the K2000's Program Editor shows it: {group: {label: text}}. Groups:
 * "Program", "Effect", then per layer "Layer n / <page>" (Layer, Keymap, Pitch, Output, Velocity triggers,
 * Algorithm, one per DSP block, the envelopes, LFOs, ASRs, FUNs). A program from a file is completed with
 * the segments the K2000 adds (their default values). names(type, id) -> name for RAM objects (keymaps).
 */
export function programSettings(data, names = () => null) {
  let prog;
  try { prog = new Program(completeProgram(data).data); } catch { prog = new Program(data); }
  const map = new ProgramMap(prog);
  const nameOf = (type, id) => names(type, id) ?? (type === T.KEYMAP ? romKeymapName(id) : romName(type, id)) ?? null;
  const out = {};
  const add = (group, entries, layer, { block = null, rename = null } = {}) => {
    const g = {};
    for (const e of entries) {
      const v = map.read(e.p, layer, block);
      if (v === null || v === undefined) continue;
      let label = rename?.(e) ?? e.name;
      for (let n = 2; label in g; n++) label = `${rename?.(e) ?? e.name} (${n})`;
      g[label] = shown(formatParam(e.p, v, nameOf));
    }
    if (Object.keys(g).length) out[group] = g;
  };
  add('Program', pageEntries(PG.COMMON), null);
  add('Effect', pageEntries(PG.EFFECT), null, { rename: effectName });
  prog.layers.forEach((_, L) => {
    const pre = `Layer ${L + 1} / `;
    for (const [page, title, rename] of LAYER_PAGES) add(pre + title, pageEntries(page), L, { rename });
    const alg = map.algorithm(L);
    const starts = map.dspBlocks(L).filter((b) => b.block === b.start);
    out[`${pre}Algorithm`] = {
      Algorithm: ALGORITHMS[alg] ? `${alg} ${ALGORITHMS[alg]}` : String(alg),
      ...Object.fromEntries(starts.map((b) => [blockName(b.block), shown(b.name)])),
    };
    for (const b of map.dspBlocks(L)) {
      if (!b.page) continue;
      const span = b.width > 1 ? ` (${b.block - b.start + 1}/${b.width})` : '';
      add(`${pre}${blockName(b.block)} ${shown(b.label)}${span}`, pageEntries(b.page, b.group), L, { block: b.block });
    }
    for (const [page, title, rename] of MOD_PAGES) add(pre + title, pageEntries(page), L, { rename });
  });
  return out;
}
