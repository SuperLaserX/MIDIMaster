// Korg modwave: the category names of each kind of stored sound, as the unit gives them (SoundLibraryService
// GetCategoryNames, OS 2.2.1 and later; read on the user's modwave 2026-12-16, re/korg/modwave/live71/cats.mjs), and
// the performances' and programs' categories as Head Library categories.
//   categoryNames(type)              the names of a data type: the ones read over the USB link (setCategoryNames) or
//                                    else the unit's 2.2.1 lists below
//   setCategoryNames(type, names)    the names read over the link (the link page reads them when it lists a kind)
//   headCategoryId(name)             the Head Library category of a performance / program category, or null
//   modwaveCategory(headId, type)    the nearest performance / program category of a Head Library category
// Every stored sound's category (ObjectInfo.instrument_main_category[0]) is one of its type's names; effect presets
// also carry a sub category (the effect type), and some keep no category ('').

/** GetCategoryNames per data type on OS 2.2.1 (the unit's order: by name). 2: multisamples; 13 (master lanes): none. */
export const CATEGORY_NAMES = Object.freeze({
  2: ['Ac Bass', 'Ac Guitar', 'Ac Piano', 'Attack', 'Bass', 'Bass FX', 'Bell', 'Bell/Mallet', 'Brass', 'Brass Ens', 'Brass Solo', 'Chromatic Percussion', 'Cymbal', 'Drum', 'E Bass', 'E Guitar', 'E Piano', 'Effects', 'FX', 'Guitar', 'Guitar FX', 'Hits', 'Keyboard', 'Keys', 'Kick', 'Lead', 'Loops', 'Organ', 'Pad', 'Perc', 'Percussion', 'Piano', 'Pipe', 'Pluck', 'Plucked', 'SFX/Hits', 'Seq/Attack', 'Snare', 'String Ens', 'String Solo', 'Strings', 'Synth', 'Unknown', 'User', 'Vocal', 'Waveform', 'Winds', 'Woodwind'],
  4: ['Arpeggio', 'Bass', 'Bell/Mallet', 'Brass', 'Drums', 'Fast Synth', 'Gtr/Plucked', 'Just 4 Fun', 'Lead', 'None', 'Pad', 'Percussion', 'Piano/Keys', 'Rhythm Hard', 'Rhythm Soft', 'SFX', 'Seq', 'Soundscape', 'Strings', 'Synth', 'User', 'Vocal/Airy', 'Woodwind'],
  5: ['Arpeggio', 'Bass', 'Bell/Mallet', 'Brass', 'Drums', 'Fast Synth', 'Gtr/Plucked', 'Just 4 Fun', 'Lead', 'None', 'Orchestral', 'Pad', 'Percussion', 'Piano/Keys', 'Rhythm Hard', 'Rhythm Soft', 'SFX', 'Seq', 'Soundscape', 'Strings', 'Synth', 'User', 'Vocal/Airy', 'Woodwind'],
  8: ['Eastern', 'Modern', 'None', 'User', 'Western'],
  12: ['Ambience', 'Amp', 'Black Chorus', 'Black Phase', 'Chorus', 'Compressor', 'Decimator', 'Delay', 'EP Chorus', 'EQ', 'Early Reflections', 'Flanger', 'Graphic EQ', 'Guitar Amp', 'Hall Reverb', 'Harmonic Chorus', 'L/C/R Delay', 'Multiband Delay', 'None', 'Orange Phase', 'Orange Phase V2', 'Overb', 'Parametric EQ', 'Phaser', 'Polysix Ensemble', 'Red Compressor', 'Reverb', 'Reverse Delay', 'Ring Modulator', 'Room Reverb', 'Small Phase', 'Stereo Chorus', 'Stereo Compressor', 'Stereo Phaser', 'Stereo/Cross Delay', 'Talking Modulator', 'Tape Echo', 'Tremolo', 'Vibrato', 'Vibrato/Chorus', 'Vintage Chorus', 'Vintage Flanger', 'Vintage/Custom Wah', 'Vox Wah', 'Wah', 'Waveshaper'],
  13: [],
  14: ['None', 'Tempo', 'Time'],
  15: ['Detuned', 'Melodic', 'None', 'Octaves', 'Simple'],
  16: ['None', 'User'],
  17: ['None', 'Tempo', 'Time'],
  18: ['Auto-Launch', 'Centering', 'Complex', 'None', 'Simple'],
  19: ['', 'Analog', 'Bell/Glassy', 'Bright', 'Buzzy', 'Chaos', 'Complex', 'Dark', 'Digital', 'Growl', 'Low Freq', 'Motion', 'None', 'Organ', 'Rich', 'Sweep', 'Sweep, Buzzy', 'Thick', 'User', 'Vocal'],
});

const fromLink = new Map();
/** The category names of a data type (4 program, 5 performance, 19 wavetable ...): read over the link, else 2.2.1's. */
export const categoryNames = (type) => fromLink.get(Number(type)) || CATEGORY_NAMES[Number(type)] || [];
/** Keep the names the unit gave over the link (a newer OS may add some). */
export function setCategoryNames(type, names) {
  if (Array.isArray(names) && names.length) fromLink.set(Number(type), names.map(String));
}

// performances and programs ('Orchestral': performances only); "None", "User" and "Just 4 Fun": the name decides
const HEAD = {
  Arpeggio: 'pulsating', Bass: 'synth-bass', 'Bell/Mallet': 'bell', Brass: 'synth-brass', Drums: 'drums', 'Fast Synth': 'other-synth',
  'Gtr/Plucked': 'plucked', Lead: 'hard-lead', Orchestral: 'orchestra', Pad: 'soft-pad', Percussion: 'percussion', 'Piano/Keys': 'keyboards',
  'Rhythm Hard': 'beat-groove', 'Rhythm Soft': 'beat-groove', SFX: 'synth-fx', Seq: 'pulsating', Soundscape: 'soft-pad', Strings: 'strings',
  Synth: 'other-synth', 'Vocal/Airy': 'vox', Woodwind: 'wind',
};
/** The Head Library category of a performance / program category, or null (the patch name decides). */
export const headCategoryId = (name) => HEAD[String(name ?? '').trim()] ?? null;

const BACK = {
  'ac-piano': 'Piano/Keys', 'el-piano': 'Piano/Keys', keyboards: 'Piano/Keys', organ: 'Piano/Keys', accordion: 'Piano/Keys', harmonica: 'Woodwind',
  bell: 'Bell/Mallet', mallet: 'Bell/Mallet', 'ac-guitar': 'Gtr/Plucked', 'el-guitar': 'Gtr/Plucked', 'dist-guitar': 'Gtr/Plucked',
  plucked: 'Gtr/Plucked', fretted: 'Gtr/Plucked', bass: 'Bass', 'synth-bass': 'Bass', strings: 'Strings', orchestra: 'Orchestral',
  'hit-stab': 'SFX', wind: 'Woodwind', flute: 'Woodwind', sax: 'Woodwind', 'ac-brass': 'Brass', 'synth-brass': 'Brass',
  'hard-lead': 'Lead', 'soft-lead': 'Lead', 'techno-synth': 'Synth', 'other-synth': 'Synth', pulsating: 'Seq', 'synth-fx': 'SFX',
  'sound-fx': 'SFX', 'bright-pad': 'Pad', 'soft-pad': 'Pad', vox: 'Vocal/Airy', ethnic: 'None', percussion: 'Percussion',
  'beat-groove': 'Rhythm Soft', drums: 'Drums', combination: 'None', none: 'None',
};
/** The nearest category of a Head Library category for a performance (5) or program (4). */
export function modwaveCategory(headId, type = 5) {
  const c = BACK[headId] || 'None';
  return categoryNames(type).includes(c) ? c : (c === 'Orchestral' ? 'Strings' : 'None');
}
