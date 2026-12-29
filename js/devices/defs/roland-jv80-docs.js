// What the JV-80, JV-90 and JV-1000 have beside the JV-880, from their owner's manuals (docs/devices/roland-jv80.md).
// Their programs were not read. Ranges and defaults of the settings all four have are the JV-880's (roland-jv880-fw.js).

import { JV880_BLOCKS as FW, JV880_WAVES, JV880_PATCHES, JV880_PERFORMANCES } from './roland-jv880-fw.js';

/** Internal waves of the JV-90 and JV-1000: the JV-880's 129, then 23 more. */
export const JV90_WAVES = [...JV880_WAVES,
  'REV Brush 1', 'REV Brush 2', 'REV Brush 3', 'REV Tom Hi', 'REV Tom Lo', 'REV Ride', 'REV Ped Hat', 'Brush Slap', 'Brush Swish', 'Brush Roll', 'Tom Hi', 'Tom Lo',
  'Ride 2', 'Pedal HAT 1', 'Open Triangl', 'Ac Piano2 pA', 'Ac Piano2 pB', 'Ac Piano2 pC', 'Ac Piano2 fA', 'Ac Piano2 fB', 'Ac Piano2 fC', 'AcP 2 Thump', 'AcP 2 Up TH'];

const list = (s) => s.split('|').map((x) => x.trim());
/** Presets A to D of the JV-90 and JV-1000, as their lists print them. */
export const JV90_PATCHES = {
  A: list('A.Piano 1|A.Piano 2|A.Piano 3|A.Piano 4|A.Piano 1Tx4|Rock Grand|MIDIed Grand|Pop Piano 1|Country Bar|Stack Major|Pop Piano 2|RD Rhodes 1|Dig Rhodes 1|Dig Rhodes 2|Stiky Rhodes|Guitr Rhodes|Pop Piano 3|FM.Piano|Hi-Cut Ep|MIDI EPiano|Clav 1|Pulse Klav|Wire Klav|Flange Clav|Warm Vibe|Vibe|Marimba|Lumber Jacow|Toy Box|Steel Drum|Islands|AfricaMetals|Tria Bells|Wave Bells|Vibrobell|Chime Inn|E.Organ|Jazz Organ 1|Jazz Organ 2|Rock Organe|Jazz Rattler|Fine Organ|Metal Organ|Organarimba|Pipe Organ 1|Pipe Organ 2|Church Organ|Weddin Time|Nylon Gtr 1|Nylon Gtr 2|Flanged Nyln|SteelGuitar1|SteelGuitar2|Velo Harmnix|12 strings|Fake12string|JC Strat|Clean Strat|Strata|Stratus|SwitchOnMute|Syn Strat|Syn Guitar|Overdrive'),
  B: list('Woody Bass 1|Woody Bass 2|Hip Bass|Rock Bass|Pick Bass|Thumpin Bass|Fretless 1|Fretless 2|Analog Bs|House Bass|Wonder Bass|Yowza Bass|Rubber Bs 1|Rubber Bs 2|Asid Base|Doom Bass|St Strings|Warm Strings|Slow Strings|SoarinString|Marcato|Big Stringer|Score String|TremoloStrng|JP Strings 1|JP Strings 2|Synstringer|String Synth|Pizzicato|Real Pizz|Pick It|Harp|Brass Sect 1|Brass Sect 2|Brass Combo|Fake Brass|Stab Brass|Brass Swell|Sax Section|Horn Brass|Trumpet 1|Trumpet 2|Trombone|Harmon Mute1|Harmon Mute2|French Horn|Alto Sax 1|Alto Sax 2|Tenor Sax 1|Tenor Sax 2|Flute mod|Piccolo|Air Lead|Pan Pipe 1|Pan Pipe 2|OverblownPan|Ocarina|Blow Square|Saku Pipe|Whistle 1|Whistle 2|Orch Stab 1|Brite Stab|Orch Stab 2'),
  C: list('Saw Lead|Syn SAX Lead|Soft Lead  1|Soft Lead  2|Harmo Lead|Reso Lead|Pulse Lead|MMM Lead|Clav Lead|Square|OB Lead|High Lyle|VOX Lead 1|VOX Lead 2|WhistlinAtom|Russiastan|Touch Lead|Digirez Lead|Another Lead|A.T DCO Lead|Feed Leed|Real Pulse|Box Lead|Chu Ning !|Lorise|Old man|Duo Saw|Wa-saw Phaze|Big Saw|Old Saw|Pollyanna|Poly Portame|Poly MG|Dist Line|Julia Pad|Analog Horn|Warm Brass|Brass Pad|SoulfulBrass|Ana Brass|Pizeza Hutt|JV Pizzottle|Blo East|Spook Metal|Journey East|Lite Delay|Velocifex|Rezitan|Like Dee|Huff N Stuff|Bit World|Meta Compa|Stratosphere|Les Rhythmo|Heavens Door|World Peace|Lovley World|Williamsong|Son Of Atmos|Autumn Breez|On The Wire|Easternal|Snake Up|Brassy VOX'),
  D: list('Beauty Vox|New Age Vox|Vento Voxx|Pvox Oooze|Vocal Oohz 2|JV Vox|Arasian Morn|Love Trans|Cosmo Vox 2|Aurora|Press-Cooker|YASURAGI|Space Ahh|Pick-a-Doodl|DooWah Diddy|Pop Voice|Analog Pad 1|JP-8 Pad|Analog Pad 2|Analog Str|Analog Orch|SpaciosSweep|Story Pad|The Pad|Wire Strings|Rimms|Slo Ep|Glasswaves 1|Glasswaves 2|Glass 1T|Glass Pad|Hardy Winery|Ebb tide Pad|Tangerine|MillenniumJV|Fantacy Vox|Wisp Rush|Neurise|Mouse Pad|Nature Pad|Slo Slagg|Starsearch|Atlantis|Vortex CAfe|4thDimension|Hy Entropy|Mellowtron|Power Saw|Big n Beefy|Canal Zone|Hie Cue|Talking Pad|MMM Pad|Low Wind|SuspendTrump|Andromida|The Scope|Hammer Bell|Flue Taloo|BeezleBreath|DistanceCall|Analog Seq|Reverse Mad|RevCymBend'),
};
export const JV90_PERFORMANCES = {
  A: JV880_PERFORMANCES.A, B: JV880_PERFORMANCES.B,
  C: list('Pik-A-Dee|ProgresSplit|Space Travel|Mondo Mono!!|Stringers|Wash Comp|Tinkle Wish|World 7|Dune|Braz Bande|Ethnotick|Lite JV|Rim Cue|Blo Hiss|Organic|So Lo'),
  D: list('Space Vox|Ethnic Bomb|Fanta Brass|Retro Str|LittleWorld|SFX|Wistle Lead|Oriental Brs|Wire Keys|Cosmic Pad|Maturation|Poly Synth|Hyper Sonic|Stack Strngs|BellAtlantis|Reverse Fx'),
};

const LFO_PITCH = [0x2a, 0x35]; // offsets in a tone
/** The JV-80 has no output selects, no scale tune, and a LFO pitch depth of -600 to +600 cents in steps of 10. */
export const JV80_BLOCKS = {
  system: FW.system.slice(0, 0x21), perfCommon: FW.perfCommon, part: FW.part.slice(0, 0x22), patchCommon: FW.patchCommon,
  tone: FW.tone.slice(0, 0x73).map((x, i) => (LFO_PITCH.includes(i) ? [64, 4, 124] : x)), note: FW.note.slice(0, 0x33),
};
/** The JV-1000 adds patch group and sequencer switch to a part, and the redamper switch to a tone. */
export const JV1000_BLOCKS = { ...FW, part: [...FW.part, [0, 0, 3], [0, 0, 1]], tone: [...FW.tone, [0, 0, 1]] };
/** The JV-90 as the JV-1000, with a master volume at the end of the system settings. */
export const JV90_BLOCKS = { ...JV1000_BLOCKS, system: [...FW.system, [0, 0, 127], [127, 0, 127]] };

const user = (rhythm = true) => [
  { letter: 'I', label: 'Internal', msb: 80, from: 0, media: 0, first: 0, mem: 0, rhythm: rhythm && 'INT' },
  { letter: 'C', label: 'Data card', msb: 80, from: 64, media: 0, first: 64, mem: 1, rhythm: rhythm && 'CARD' },
];
const old = (k, i) => ({ letter: k, label: `Preset ${k}`, msb: 81, from: i * 64, media: 0, first: 128 + i * 64, patches: JV880_PATCHES[k], performances: JV880_PERFORMANCES[k], rhythm: `PRESET ${k}` });
/** Memories of the JV-880 and JV-80: bank select 80 = I and C, 81 = A and B; C and B from program 65 on. */
export const JV80_BANKS = [...user(), old('A', 0), old('B', 1)];
/** Memories of the JV-90 and JV-1000; last: name of the last JV-80 compatible preset (the two manuals differ). */
export const jv90Banks = (last) => [
  ...user().map((b) => ({ ...b, lsb: 0, letter: b.letter === 'C' ? 'Card ' : 'I' })),
  ...['A', 'B'].map((k, i) => ({ ...old(k, i), lsb: 0, letter: `JV-80 ${k.toLowerCase()}`, label: `JV-80 preset ${k.toLowerCase()}`, rhythm: `JV-80 ${k.toLowerCase()}`, ...(last && i ? { patches: [...JV880_PATCHES.B.slice(0, 63), last] } : {}) })),
  ...['A', 'B', 'C', 'D'].map((k, i) => ({ letter: k, label: `Preset ${k}`, msb: 81, lsb: 1 + (i >> 1), from: (i & 1) * 64, media: 1, first: i * 64, patches: JV90_PATCHES[k], performances: JV90_PERFORMANCES[k], rhythm: `PRESET ${k}` })),
  ...['EA', 'EB', 'EC', 'ED'].map((k, i) => ({ letter: k, label: `Expansion board ${k}`, msb: 84, lsb: i >> 1, from: (i & 1) * 64, media: 2, first: i * 64, exp: true, performances: false })),
  ...['PA', 'PB'].map((k, i) => ({ letter: k, label: `PCM card ${k}`, msb: 83, lsb: 0, from: i * 64, media: 3, first: i * 64, performances: false })),
];
