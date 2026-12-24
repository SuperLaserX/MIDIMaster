// 1010music nanobox Tangerine: its controls (1010music-box-params.js) and its rhythm translator (1010music-box-translate.js), with the pages
// of its own OS 1.2.28: 1010music-tangerine-data.js.
import { TEXTS, PAGES, DESTS } from './1010music-tangerine-data.js';
import { show } from './1010music-nano-params.js';
import { FORMAT } from './1010music-tangerine-files.js';
import { boxParams } from './1010music-box-params.js';
import { boxTranslate } from './1010music-box-translate.js';

const SENDS = ['mute', 'fx1send', 'fx2send'], list = (n, name) => ({ control: 'list', min: undefined, max: undefined, options: Array.from({ length: n }, (_, i) => [i, `${name} ${i + 1}`]) });
export const PARAMS = boxParams(FORMAT, {
  TEXTS, PAGES, DESTS, show,
  modes: [[0, 'Sample'], [1, 'Clip'], [2, 'Slicer']],
  always: SENDS, hideFull: true,
  // kept in the file, on no page of the unit
  hidden: ['cellmode', 'multisammode', 'slicemode', 'legatomode', 'deftemplate', 'grainsizeperc', 'grainscat', 'grainpanrnd', 'graindensity', 'gainssrcwin', 'grainreadspeed',
    'recpresetlen', 'recquant', 'recinput', 'recusethres', 'recthresh', 'recmonoutbus'],
  groups: [
    ['Sound', ['gaindb', 'pitch', 'panpos', 'dualfilcutoff', 'res']],
    ['Envelope', ['envattack', 'envdecay', 'envsus', 'envrel', 'velamount']],
    ['Playback', ['samstart', 'samlen', 'loopmode', 'loopmodes', 'loopstart', 'loopend', 'loopfadeamt', 'reverse', 'beatcount', 'quantsize', 'synctype', 'playthru', 'slicerquantsize', 'slicersync', 'actslice', 'slicestepmode', 'interpqual']],
    ['LFO', ['lfowave', 'lforate', 'lforatebeatsync', 'lfoamount', 'lfobeatsync', 'lfokeytrig']],
    ['Playing', ['samtrigtype', 'polymode', 'polymodeslice', 'okegrp', 'midimode', 'rootnote']],
    ['Mixer', SENDS],
  ],
  columns: ['gaindb', 'panpos', 'pitch', 'mute', 'fx1send', 'fx2send', 'okegrp', 'midimode'],
  labels: { velamount: 'Velocity' },
  help: {
    velamount: 'How much velocity changes the level', mute: 'The pad stays silent', midimode: 'Notes on this MIDI channel play this pad at their pitch', slicersync: 'The unit uses this, but writes Off when it saves the preset itself',
    midiglobchan: 'The channel the unit listens to', midiglobpads: 'Notes 36 to 43 on the MIDI GlobIn channel play pads 1 to 8', midiccin: 'Fixed controllers for every pad on this channel: see the Live page', midircvprogchng: 'Lets program changes choose presets',
    midinanoclockrcv: 'Follow MIDI clock', enablelowpowermode: 'The unit sleeps when it is not used', selseq: 'The sequence shown when the preset is loaded', selpad: 'The pad shown when the preset is loaded',
  },
  /** Loading a file into an empty pad starts it as a Sample pad; the Tangerine adds no modulations. */
  loaded: (d, p, F) => { for (const n of ['cellmode', 'samtrigtype', 'loopmodes']) F.put(d, 'pad', p, n, 0); },
  songOrder: ['globtempo', 'swing', 'keymode', 'keyroot', 'selseq', 'selpad'],
  song: { selseq: list(16, 'Sequence'), selpad: { ...list(8, 'Pad'), label: 'Selected Pad' } },
  fxDests: (d, kind, F) => (kind === 'delay' ? [F.get(d, 'delay', 0, 'dealybeatsync') ? 'delaymustime' : 'delay', 'feedback', 'cutoff'] : ['decay', 'predelay', 'damping']),
  settings: [
    ['Main', ['headphvol', 'scrbrightness', 'globcomp', 'enablelowpowermode', 'sdsafemode']],
    ['MIDI', ['midiglobchan', 'midiglobpads', 'midiccin', 'midircvprogchng', 'midithru', 'miditypeoutput']],
    ['Clock', ['midinanoclockrcv', 'clockinppq']],
    ['Metronome', ['metroopts', 'metgain']],
    ['Recording', ['recinput', 'ingain', 'recpresetlen', 'recautoplay', 'recquant', 'recusethres', 'recthresh', 'recmonmode', 'reccountdown']],
    ['Multisample recording', ['mrstartnote', 'mrendnote', 'mrstride', 'mrvellayers', 'mrmaxvel', 'mrnotelen', 'mrrellen', 'mrecmidich']],
  ],
});
/** Settings of the file no page of the unit shows; MIDI ClkRcv sets the first two. */
export const SETTINGS_HIDDEN = ['midiclkrcv', 'midiclksnd', 'recmonoutbus'];
export const TRANSLATE = boxTranslate(FORMAT, PARAMS, '1010music-tangerine');
