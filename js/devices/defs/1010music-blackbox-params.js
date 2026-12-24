// 1010music blackbox: its controls (1010music-box-params.js), with the pages of its own OS 3.1.9: 1010music-blackbox-data.js; how it writes
// numbers: its routine 080B0528.
import { TEXTS, PAGES, DESTS } from './1010music-blackbox-data.js';
import * as V from './1010music-values.js';
import { FORMAT } from './1010music-blackbox-files.js';
import { boxParams } from './1010music-box-params.js';

const RECORD = ['recpresetlen', 'recquant', 'recinput', 'recusethres', 'recthresh', 'recmonoutbus'], SENDS = ['fx1send', 'fx2send'];
/** What the unit gives a sample it has just loaded: velocity moves the level, MIDI volume and pan theirs. */
export function newSample(d, p, F = FORMAT) {
  if (F.mods(d, 'pad', p).length) return;
  F.writeMod(d, 'pad', p, 0, { dest: 'gaindb', src: 'velocity', slot: 0, chan: 0, cc: 0, amount: F.get(d, 'pad', p, 'cellmode') === 1 ? 0 : 400 });
  F.writeMod(d, 'pad', p, 1, { dest: 'gaindb', src: 'midivol', slot: 2, chan: 0, cc: 0, amount: 1000 });
  F.writeMod(d, 'pad', p, 2, { dest: 'panpos', src: 'midipan', slot: 2, chan: 0, cc: 0, amount: 1000 });
}

export const PARAMS = boxParams(FORMAT, {
  TEXTS, PAGES, DESTS, show: V.show,
  modes: [[0, 'Sample'], [1, 'Clip'], [2, 'Slicer'], [3, 'Granular']],
  always: [...RECORD, ...SENDS],
  // kept in the file, on no page
  hidden: ['cellmode', 'multisammode', 'slicemode', 'legatomode', 'deftemplate'],
  groups: [
    ['Sound', ['gaindb', 'pitch', 'panpos', 'dualfilcutoff', 'res', 'overdrive']],
    ['Envelope', ['envattack', 'envdecay', 'envsus', 'envrel']],
    ['Playback', ['samstart', 'samlen', 'loopmode', 'loopmodes', 'loopstart', 'loopend', 'loopfadeamt', 'reverse', 'beatcount', 'quantsize', 'synctype', 'playthru', 'slicerquantsize', 'slicersync', 'actslice', 'slicestepmode', 'interpqual']],
    ['Grains', ['grainsizeperc', 'graindensity', 'grainscat', 'grainreadspeed', 'gainssrcwin', 'grainpanrnd']],
    ['LFO', ['lfowave', 'lforate', 'lforatebeatsync', 'lfoamount', 'lfobeatsync', 'lfokeytrig']],
    ['Playing', ['samtrigtype', 'polymode', 'polymodeslice', 'chokegrp', 'midimode', 'rootnote', 'padnote']],
    ['Output', ['outputbus', ...SENDS]],
    ['Recording', RECORD],
  ],
  columns: ['gaindb', 'panpos', 'pitch', 'outputbus', 'fx1send', 'fx2send', 'chokegrp', 'midimode', 'padnote'],
  loaded: newSample,
  songOrder: ['globtempo', 'swing', 'keymode', 'keyroot', 'songmode', 'sectcount', 'sectloop'],
  fxDests: (d, kind, F) => (kind === 'delay' ? [F.get(d, 'delay', 0, 'dealybeatsync') ? 'delaymustime' : 'delay', 'feedback'] : ['decay', 'damping']),
  settings: [['Main', PAGES.settings[0]], ['Rec', PAGES.settings[1]], ['MIDI', PAGES.settings[2]], ['Clock', PAGES.settings[3]], ['Recording', ['recinput', 'ingain', 'recpresetlen', 'recquant', 'recmonmode', 'recmonoutbus', 'recusethres', 'recthresh']], ['Multisample recording', ['mrstartnote', 'mrendnote', 'mrstride', 'mrvellayers', 'mrmaxvel', 'mrnotelen', 'mrrellen', 'mrecmidich']]],
});
export const { hertz, quality } = V;
export const {
  HIDDEN, show, choose,
  shape, padOf, pick, setWaves, waveList, isMulti, modeOf, padShows, FX_SRC, destLabel, destsFor, modParams, modLayout, zonesOf, zoneNow,
  addZone, removeZone, presetParams, presetLayout, SETTINGS_SHOWN, settingParams, settingLayout, sectionOf, zoneOf,
} = PARAMS;
