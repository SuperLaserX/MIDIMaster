// E-mu Proteus MPS: its effects as the owner's manual lists them (numbers and settings p. 140-141, ranges p. 108-124) and the names of
// its ROM presets (p. 128-129; it does not name 049 and 074) for the demo unit. An effect's settings are in the order of their controller numbers (70 on, 110 on).
const wide = [0, 255], signed = [-128, 127];
const TIMES = [['L Delay Time', wide], ['L Tap Level', wide], ['R Delay Time', wide], ['R Tap Level', wide], ['Feedback', wide]], CROSS = [2, 3, 0, 1, 4].map((i) => TIMES[i]);
const SWEEP = [['LFO Rate', wide], ['LFO Depth', wide], ['Min Delay', wide], ['Feedback', signed]], CHORUS = [...SWEEP, ['Mix', wide]];
const reverb = (lo, hi) => [['Decay Time', [lo, hi]]];
const EQ = (a, b) => [a, b].flatMap((x) => [[`Frequency ${x}`, [0, 127]], [`Bandwidth ${x}`, [0, 127]], [`Boost/Cut ${x}`, signed]]);
const FILTERS = [['Input Filter', wide], ['Output Filter', wide], ['Output Level', wide]];
/** [number, name, [[setting, [from, to]]]] */
export const EFFECTS_A = [
  [0, 'Off', []], [1, 'Room', reverb(100, 255)], [2, 'Warm Room', reverb(100, 255)], [3, 'Plate 1', reverb(100, 255)], [4, 'Plate 2', reverb(0, 127)], [5, 'Chamber 1', reverb(100, 255)], [6, 'Chamber 2', reverb(100, 255)],
  [7, 'Hall 1', reverb(100, 255)], [8, 'Hall 2', reverb(100, 255)], [18, 'Hall 3', reverb(100, 255)], [16, 'Small Room 1', reverb(100, 255)], [17, 'Small Room 2', reverb(100, 255)],
  [19, 'Early Refl 1', reverb(0, 255)], [20, 'Early Refl 2', reverb(0, 255)], [21, 'Early Refl 3', reverb(0, 255)], [22, 'Early Refl 4', reverb(0, 255)], [23, 'Rain', reverb(0, 255)],
  [9, 'Delay', TIMES], [10, 'Cross Delay', CROSS], [14, 'Echo', TIMES], [11, 'Phaser', SWEEP], [12, 'Stereo Flange', SWEEP], [13, 'Stereo Chorus', CHORUS], [15, 'Stereo EQ A', EQ('1', '2')],
];
export const EFFECTS_B = [
  [0, 'Off', []], [1, 'Stereo Flange', SWEEP], [2, 'Stereo Chorus', CHORUS], [3, 'Phaser', SWEEP], [4, 'Fuzz 1', FILTERS], [9, 'Fuzz Lite', FILTERS], [5, 'Ring Modulator', []],
  [6, 'Delay', TIMES], [7, 'Cross Delay', CROSS], [8, 'Stereo EQ B', EQ('L', 'R')],
];
export const ROM_PRESETS = [
  'Dark Grand|Shimmer Waves|Orchestral!|Metallivox|Brass Section|Chorus Choir|Major Solo|Sweet\'n\' Saxy|Heavens Sake|Pop Percussion',
  'Miracle Bass|Metal Cables|Inxs Strings|Acoustic Gtr|New Age Solo|Vibe n Me|Herb Essence|Chiff Whiff|Bad Bass|Kalimba Synth',
  'Prok\'l Harem|Waterfone|Orchestra Hit|Soft Electric Piano|Solo Trumpet|Sezdin Nites|Agent Cooper|Latin Drums|Latin Percussion|Cosmo Low Man',
  'Ice Forest|Synthyricon|Strings/Horns|Concert Keys|Mellow Piano|Dirty Pad|Funk Guitar|Wayoo|Big City Brass|Yin Yang Percussion',
  'French Horn Section|Phantazia|Planet X|Omnimax|Solo Trombone|Spun Glass|Power Chords|Exhibition|Island Fun|ROM 049',
  'Chorused Clav|Sforz Strings|Synth Pad|Underground|Wynwood Solo|Master Choir|Modern Harp|Bari/Alto Sax|Concert Percussion|Analog Bass',
  'Church|Stagger Waves|Balinesia|Synth Quartet|Lost Souls|Rock Drums|Fat Bass|Swirl\'n Git|Big Band Sax|Airimba',
  'Thunder Bass|Pianoharp|Rock Solo|UK Pad|ROM 074|Cosmo Bells|Ring MoD|Rock 5ths|Wide Marimba|Slap/Pop Bass',
  'Waves|Rock Piano|New Orchestra|12 String|Rez Flange Kit|Fat Boy Bass|Med Electric Piano|Voiceofmind|Ham\'nd Cheese|Verb Flute',
  'Harmonic Syn|Tusk Toms|Slave Percussion|Last Bass|Electric 12|Waterways|Harpsikord|Waves 2|Machine Snare|Default Patch',
].flatMap((l) => l.split('|')).map((n) => n.slice(0, 12));
