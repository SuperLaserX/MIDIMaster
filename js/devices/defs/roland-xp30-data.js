// Roland XP-30 and XP-60 / XP-80: what their manuals add to the JV-1010's data (docs/devices/roland-xp30.md, roland-xp60.md).

import { JV1010_BLOCKS } from './roland-jv1010-fw.js';

// Arpeggiator texts (XP-30 owner's manual p. 202). The XP-60 / XP-80 have the first 33, 34 and 61 of them.
export const ARP_STYLES = [
  '1/4', '1/6', '1/8', '1/12', '1/16', '1/32', 'GLISSANDO', 'SEQUENCE A', 'SEQUENCE B', 'SEQUENCE C', 'ECHO', 'SYNTH BASS', 'SLAP BASS A',
  'SLAP BASS B', 'WALK BASS', 'RHYTHM GTR A', 'RHYTHM GTR B', 'RHYTHM GTR C', 'RHYTHM GTR D', 'RHYTHM GTR E', '3 FINGER GTR', 'STRUMMING GTR',
  'KBD COMPING A', 'KBD COMPING B', 'KBD COMPING C', 'KBD COMPING D', 'KBD COMPING E', 'PERCUSSION', 'HARP', 'SHAMISEN', 'BOUND BALL', 'RANDOM',
  'LIMITLESS', 'PORTAMENTO A', 'PORTAMENTO B', 'SEQUENCE D', 'BOSSA NOVA', 'SALSA', 'MAMBO', 'LATIN PERCUSSION', 'SAMBA', 'TANGO', 'HOUSE',
];
export const ARP_MOTIFS = [
  'SINGLE UP', 'SINGLE DOWN', 'SINGLE UP&DOWN', 'SINGLE RANDOM', 'DUAL UP', 'DUAL DOWN', 'DUAL UP&DOWN', 'DUAL RANDOM', 'NOTE ORDER', 'GLISSANDO',
  'CHORD', 'BASS+CHORD 1', 'BASS+CHORD 2', 'BASS+CHORD 3', 'BASS+CHORD 4', 'BASS+CHORD 5', 'BASS+UP 1', 'BASS+UP 2', 'BASS+UP 3', 'BASS+UP 4',
  'BASS+UP 5', 'BASS+UP 6', 'BASS+UP 7', 'BASS+UP 8', 'BASS+RANDOM 1', 'BASS+RANDOM 2', 'BASS+RANDOM 3', 'TOP+UP 1', 'TOP+UP 2', 'TOP+UP 3',
  'TOP+UP 4', 'TOP+UP 5', 'TOP+UP 6', 'BASS+UP+TOP', 'TRIPLE UP', 'TRIPLE DOWN', 'TRIPLE UP&DOWN', 'TRIPLE RANDOM',
];
export const ARP_BEATS = [
  '1/4', '1/6', '1/8', '1/12', '1/16 1', '1/16 2', '1/16 3', '1/32 1', '1/32 2', '1/32 3', 'SEQ-A 1', 'SEQ-A 2', 'SEQ-A 3', 'SEQ-A 4', 'SEQ-A 5',
  'SEQ-A 6', 'SEQ-A 7', 'SEQ-B 1', 'SEQ-B 2', 'SEQ-B 3', 'SEQ-B 4', 'SEQ-C 1', 'SEQ-C 2', 'ECHO 1', 'ECHO 2', 'ECHO 3', 'MUTE 01', 'MUTE 02',
  'MUTE 03', 'MUTE 04', 'MUTE 05', 'MUTE 06', 'MUTE 07', 'MUTE 08', 'MUTE 09', 'MUTE 10', 'MUTE 11', 'MUTE 12', 'MUTE 13', 'MUTE 14', 'MUTE 15',
  'MUTE 16', 'STRUM 1', 'STRUM 2', 'STRUM 3', 'STRUM 4', 'STRUM 5', 'STRUM 6', 'STRUM 7', 'STRUM 8', 'REGGAE1', 'REFRAIN1', 'REFRAIN2', 'PERC1',
  'PERC2', 'PERC3', 'PERC4', 'WALKBS', 'HARP', 'BOUND', 'RANDOM', 'PORTA-A 01', 'PORTA-A 02', 'PORTA-A 03', 'PORTA-A 04', 'PORTA-A 05', 'PORTA-A 06',
  'PORTA-A 07', 'PORTA-A 08', 'PORTA-A 09', 'PORTA-A 10', 'PORTA-A 11', 'PORTA-B 01', 'PORTA-B 02', 'PORTA-B 03', 'PORTA-B 04', 'PORTA-B 05',
  'PORTA-B 06', 'PORTA-B 07', 'PORTA-B 08', 'PORTA-B 09', 'PORTA-B 10', 'PORTA-B 11', 'PORTA-B 12', 'PORTA-B 13', 'PORTA-B 14', 'PORTA-B 15',
  'SEQ-B 5', 'SEQ-D 1', 'SEQ-D 2', 'SEQ-D 3', 'SEQ-D 4', 'SEQ-D 5', 'SEQ-D 6', 'SEQ-D 7', 'SEQ-D 8', 'REGGAE2', 'BOSSA NOVA', 'SALSA 1', 'SALSA 2',
  'SALSA 3', 'SALSA 4', 'MAMBO 1', 'MAMBO 2', 'CLAVE', 'REV CLA', 'GUIRO', 'AGOGO', 'SAMBA', 'TANGO 1', 'TANGO 2', 'TANGO 3', 'TANGO 4', 'HOUSE 1',
  'HOUSE 2',
];

/** Patches of the XP-30's built-in bank XP-C, the Techno Collection (patch list in its owner's manual). */
export const TECHNO_PATCHES = [
  'Teknoperator', 'Transmission', 'X-Tronic Jam', 'Dirt Jungle', 'DJ Spinnin', 'Zipper Beat', 'Tribal House', 'Obsession', 'Sonic Empire',
  'Double Dutch', 'E-tronicBoom', 'Chillout =->', 'MecaTrip-Hop', 'Hero Beat', 'Hit House', 'Voco Groove', 'Hell Fire', 'Lo:BD Hi:HH',
  'Detroit+Perc', 'Crossfader', 'Soft & Hard', 'Space Shake', 'Under Ether', 'Confusion', 'Amsterdamer', 'House that?', 'Phrase Menu',
  'Cyber-Trance', 'Creator', 'Etherality', 'Unplugged', 'Acid Melt', 'Brain Waves', '1Shot Groove', 'FirstContact', 'Ambient S/H', 'Deep Machine',
  'Big Blue', 'TeeBee V/Sw', '303 Agressor', 'TB or not TB', 'HiLo303ModSw', '2Square Bass', '303 HollowBS', '303 Bass', 'TB Saw Bass',
  '303 Ow Bass', 'TB Square 1', 'TB Square 2', 'TB Square 3', 'Solid Bass 1', 'Solid Bass 2', 'FM Tube Bass', 'Drum\'n\'Bass', 'Sub Bass',
  'Dirty Bass', 'Gate Me Buzz', 'Comprex Bass', 'Bass Invader', 'Ovdrive Bass', 'Housy Bella', 'Bassic Needs', 'Raver Bass 1', 'Raver Bass 2',
  'Jericho Bass', 'Slippy Bass', 'Rise Bass', 'Cyber Bass', 'SH-2000 Bass', 'FM Bass', 'Razor Bass', 'SquelchyBass', 'RaversBass', 'Compu Bass',
  'Jump Bass', 'VocoBass', 'Vocoder Menu', '1.2.3.4. BPM', 'TeknoMusic', 'Retrocoder', 'u/i/e/o V/Sw', 'Talk Box 1', 'Talk Box 2', 'VT Vox',
  'Artificial', 'BariVoise', 'After D !', 'ARPsychea', 'Vintage Call', 'HarmoChimer', 'Ring Bell', '260 & JUNO', '260 MIDI', 'SquareKeys 2',
  'Pure Sine', 'Ambient ORG', 'JX Planet', 'Clavi-Club', 'Sweep Clav 2', 'SquareTek', 'Retro Party', 'Rave Nature', 'Alias Square', 'Dirty Stack',
  'Phenomena', 'Music Hi', 'Euro-Dance 1', 'Euro-Dance 2', 'Dance Stack', 'Raver Blade', 'White Gloves', 'Touchdown', 'Rave Station', 'Time Warp',
  'Thin Rave', 'Igor Circus', 'Alpha Zone', 'Stars March', 'JP Velo-Saw', 'Rich Teeth', 'After Saw', 'Saw Cocktail', 'Poly Message', 'Xpressive',
  'Earblower', 'Cutting Edge', 'Stalactica', 'LA Heaven', 'Euforia', 'Labo-Feedbak', 'Banded Jupe', 'Killer Pad', 'Mystic Pad', 'D-Mention',
  'X-hale', 'Sirena', 'After\'s Pad', 'Warmer Pad', 'Phatt Pad', 'OB Sweep Pad', 'Murk Pad', 'Dense Floor', 'SecretMelody', 'Vaporish',
  'Vintage Revo', 'Liquid Sky', 'Exploration', 'Drama Pad', 'Vapor Style', 'JP-6 Stack', 'Obilator', 'Glamour', 'Medium Solo', 'Singing\'Mini',
  'Analog Flute', 'SH-5 Bs/Lead', 'Classy Pulse', 'Jupiter-6 Ld', 'Just Lovely', 'DJ Devil', 'Simply June', 'Mr.Raw SAW', 'Crispy Lead',
  'Dirty Lead 2', 'Disto Stack', 'Velo Cheese', 'Noiz Mania', 'Power Mutes', 'V-Beep', 'Freaky Fry', 'SQ Formule', 'DirtyOrgan 2', 'Oldies Organ',
  'Edgy Organ', 'Juno Organ', 'Space Org X', 'Cabin Organ', 'Dream Organ', 'Club Organ', 'Perc. Organ', 'Organ Stabs', 'Techno Pizz', 'Captain Pizz',
  'Pizzatek', 'Sleepless', 'Mega 5th 2', 'Chord maj7th', 'Chord min7th', '5thDimension', 'StateXLChord', 'Sixth Sense', 'Garage Chord',
  'Chordmaj7/5-', 'Planet EKNO', 'Optimum Rave', 'Arpege Me', 'VTransformer', 'Analog Attax', 'Maxi Fuzzy !', 'Only by FXM', 'Hit & Run',
  'Photon Attak', 'Predator', 'Village Hit', 'Hardcore Hit', 'Short Chord', 'ShortCircuit', 'SonofaPitch', 'Flutish SQUR', 'FazzyCow 808', 'Blurpy',
  'Static Hit', 'Hi Attack', 'TonalTension', 'Jungle Stabs', 'Buzz Machine', 'Zapper', 'Blip', 'Iron Hit', 'Headz Direct', 'Scratchy Hit',
  'Hit&IndsMenu', 'GTR FX Menu', 'GTR Power 1', 'GTR Power 2', 'Snr Menu 1', 'Snr Menu 2', 'Kick Menu', 'Hi Hat Menu', 'Perc Menu', 'Tom&Cym Menu',
  'Metal Dream', 'System D', 'Mayday Ring', 'Industrial', 'Tranceporter', 'Acid Copter', 'Roll Over', 'Gimme aBreak', 'RadicalAbuse', 'Echodrome',
  'Trance Chime', 'Altamira', 'Locko Motif', 'SpaceFactory', 'Get Busy', 'Ayers Rock', 'Altern Saw', 'JP-6 Sync', 'Cold JX', 'Fancy Pad',
  'Tune Breath', 'OrchestraGTR', 'Gtr Sweep', 'Trilly', 'Good Bye Spk',
];

// The XP-60 / XP-80's blocks: the JV-1010's without the system tempo and the C3 / C4 sliders and without a patch's Category, and with
// fewer preview modes and arpeggios. Every other size and range in its address map is the same.
const upTo = (ranges, max) => ranges.map(([def, min, m], i) => [Math.min(def, max[i] ?? m), min, max[i] ?? m]);
export const XP60_BLOCKS = {
  ...JV1010_BLOCKS,
  system: { size: 0x60, ranges: upTo(JV1010_BLOCKS.system.ranges.slice(0, 0x60), { 0x1f: 1, 0x58: 32, 0x59: 33, 0x5a: 60 }) },
  patchCommon: { size: 0x49, ranges: JV1010_BLOCKS.patchCommon.ranges.slice(0, 0x49) },
};
