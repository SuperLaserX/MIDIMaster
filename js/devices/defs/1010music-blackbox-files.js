// 1010music blackbox: its presets as the editor holds them (1010music-box-files.js), with the places and rules of its own OS 3.1.9.
// docs/devices/1010music-blackbox.md.
import { boxFormat } from './1010music-box-files.js';
import { CELLS } from './1010music-blackbox-data.js';

const SECTS = 32, SUBS = 4, ASSETS = 576, FX = ['delay', 'reverb', 'eq'];
export const MODEL = {
  unit: 'Blackbox', CELLS, PADS: 16, SEQS: 16, LAYERS: SUBS, SECTIONS: SECTS,
  SOURCES: ['env1', 'env2', 'env3', 'lfo1', 'lfo2', 'lfo3', 'lfo4', 'seq', 'seq1', 'seq2', 'seq3', 'seq4', 'velocity', 'key', 'mod1', 'mod2', 'mod3', 'mod4', 'mod5', 'mod6', 'mod7', 'mod8', 'mod9', 'mod10', 'pitchbend', 'modwheel', 'keytrig', 'midivol', 'midipan', 'macrox', 'macroy', 'midicc'],
  placeOf(c, attr) {
    const type = c.attrs.get('type'), layer = c.attrs.get('layer'), row = attr(c, 'row'), col = attr(c, 'column'), sub = attr(c, 'seqsublayer');
    if (type === 'song') return ['song', 0];
    if (type === 'asset') return row >= 0 && row < ASSETS ? ['zone', row] : null;
    const grid = row >= 0 && row < 4 && col >= 0 && col < 4;
    if (layer === '0' && (type === 'sample' || type === 'samtempl')) return grid ? ['pad', row * 4 + col] : null;
    if (layer === '1' && type === 'noteseq') return grid && sub >= 0 && sub < SUBS ? ['seq', (row * 4 + col) * SUBS + sub] : null;
    if (layer === '2' && type === 'section') return row >= 0 && row < SECTS ? ['section', row] : null;
    if (layer === '3') { const r = FX.indexOf(type); if (r >= 0 && row === r) return [type, 0]; }
    return null;
  },
  /** Cells outside the unit's grid: its loader writes them past the end of its memory, so such a file is refused. */
  check(c, attr) {
    const row = attr(c, 'row'), col = attr(c, 'column'), sub = attr(c, 'seqsublayer'), layer = c.attrs.get('layer'), most = { 0: 4, 1: 4, 2: SECTS, 3: 5 }[layer] ?? (c.attrs.get('type') === 'asset' ? ASSETS : 1);
    if (row < 0 || row >= most || col < 0 || col > 4 || sub < 0 || sub >= SUBS) throw new Error('This preset file is damaged: it has cells the Blackbox does not have.');
  },
  /** Column by column, layer by layer. The fifth column is on no page. */
  write({ pad, seq, section, effect, unshown, node }) {
    for (let col = 0; col < 5; col++) for (let row = 0; row < 4; row++) {
      if (col < 4) pad(row * 4 + col, { row, column: col, layer: 0 }); else unshown({ row, column: col, layer: 0, filename: '' }, 'samtempl', [node('slices')]);
    }
    for (let col = 0; col < 5; col++) for (let row = 0; row < 4; row++) for (let sub = 0; sub < SUBS; sub++) {
      const at = { row, column: col, layer: 1, seqsublayer: sub }; if (col < 4) seq((row * 4 + col) * SUBS + sub, at); else unshown(at, 'noteseq', [node('sequence')]);
    }
    for (let s = 0; s < SECTS; s++) section(s);
    FX.forEach(effect);
    for (const row of [3, 4]) unshown({ row, layer: 3 }, 'null');
  },
};
export const FORMAT = boxFormat(MODEL);
export const {
  PADS, SEQS, LAYERS, SECTIONS, ZONES, MODS, SLICES, EVENTS, ALL_EVENTS, TICKS, SOURCES, ROWS, FIXED, has, place, offsetOf, get, put, fileOf,
  zoneFile, setZoneFile, sectionName, setSectionName, zoneOn, setZoneOn, isSample, setFile, presetName, setPresetName, readMod, writeMod, mods,
  findMod, slices, setSlices, item, setItem, tail, events, withEvents, eventCount, newPreset, isImage, isPresetFile, readPreset, writePreset,
  settingAt, newSettings, getSetting, isSettingsFile, readSettings, writeSettings, putSetting,
} = FORMAT;
