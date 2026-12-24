// Korg 01/W: the names the unit shows and what it loads with an effect type, read from its own display and answers (its program run
// in our emulator; the same in OS 35, 39, 58 and 62 but for the last sounds of the 01/W Pro).

/** Multisounds 000-254; the Pro and the ProX have 255 too. */
export const MULTISOUNDS = [
  'A.Piano', 'E.Piano 1', 'E.Piano1LP', 'E.Piano 2', 'E.Piano2LP', 'Hard EP', 'Hard EP LP', 'Soft EP', 'Soft EP LP', 'PianoPad 1', 'P.Pad 1 LP',
  'PianoPad 2', 'P.Pad 2 LP', 'Clav', 'Clav LP', 'Harpsicord', 'HarpsicdLP', 'PercOrgan1', 'PercOrg1LP', 'PercOrgan2', 'PercOrg2LP', 'Organ 1',
  'Organ 1 LP', 'Organ 2', 'Organ 2 LP', 'Organ 3', 'Organ 3 LP', 'Rotary', 'PipeOrgan1', 'PipeOrg1LP', 'PipeOrgan2', 'Accordion', 'AcordionLP',
  'G.Guitar', 'G.GuitarLP', 'F.Guitar', 'F.GuitarLP', 'A.Gtr Harm', 'Hard Pick', 'E.Guitar', 'MuteGuitar', 'Gtr Harm 1', 'Gtr Harm 2', 'DistGuitar',
  'Dist GtrLP', 'Banjo', 'Harp', 'A.Bass 1', 'A.Bass 2', 'A.Bass2 LP', 'A.Bass 3', 'A.Bass3 LP', 'Fretless', 'FretlessLP', 'E.Bass 1', 'E.Bass 2',
  'E.Bass 3', 'E.Bass3 LP', 'Slap Bass1', 'SlpBass1LP', 'Slap Bass2', 'SynthBass1', 'SynthBass2', 'Tech Bass', 'TechBassLP', 'Kalimba', 'Music Box',
  'Wood Box', 'Log Drum', 'Marimba', 'Vibe', 'Digi.Bell', 'BrightBell', 'B.Bell LP', 'Metal Bell', 'M.Bell LP', 'Tiny Bell', 'Gamelan', 'Pole',
  'Pole LP', 'Tubular', 'Gong 1', 'Gong 1 LP', 'Gong 2', 'Gong 2 LP', 'Split Bell', 'Tuned bell', 'Harmonica', 'HardFlute1', 'HardFlute2',
  'Tin Flute', 'TinFluteLP', 'Pan Flute', 'PanFluteLP', 'Bottle', 'Bassoon', 'Oboe', 'EnglishHrn', 'Eng.HornLP', 'BassonOboe', 'BsonOboeLP',
  'Clarinet', 'ClarinetLP', 'Bari.Sax', 'Bari.SaxLP', 'Tenor Sax', 'T.Sax LP', 'Alto Sax', 'A.Sax LP', 'SopranoSax', 'S.Sax LP', 'Tuba/FrH',
  'Tuba/FrHLP', 'Trombone 1', 'Trombone 2', 'Mute Tromb', 'Trumpet', 'Trumpet LP', 'Mute TP', 'Mute TP LP', 'BrightHorn', 'Brass 1', 'Brass 2',
  'StringEns.', 'StrEns.LP1', 'StrEns.LP2', 'StrEns.LP3', 'AnaStrings', 'Analog', 'PWM', 'Violin', 'Cello', 'Pizzicato', 'Voice', 'Choir',
  'Soft Choir', 'Ahhs', 'Air Vox', 'Chorello', 'Yo Vox', 'Syn Vox', 'Syn Vox LP', 'Lub Wave', 'Ether Bell', 'Ghostly', 'Alia Bass', 'Sync.Wave',
  'Spectrum 1', 'Spectrum 2', 'Spectrum 3', 'Stadium', 'Stadium NT', 'Thing', 'Thing NT', 'Belltree', 'BelltreeNT', 'Wind Bell', 'WindBellNT',
  'Tri Roll', 'TriRoll NT', 'Clicker', 'Lore', 'Lore NT', 'Crickets 1', 'Crickts1NT', 'Crickets 2', 'Crickts2NT', 'MagicBell', 'Tron Up',
  'TronUp LP', 'TronUp NT', 'Tooter', 'Tooter LP', 'Flute FX', 'FluteFX LP', 'Flutter', 'Flutter LP', 'Tap 1', 'Tap 2', 'Tap 3', 'Tap 4', 'Tap 5',
  'Tap 6', 'Orch Hit', 'Snare Cast', 'Syn Snare', 'Rev Snare', 'Fist', 'CrshCymbal', 'Orch Crash', 'OrchCrshLP', 'OrchCrshNT', 'Orch Perc', 'Hi Hat',
  'Hi Hat NT', 'Bell Ride', 'Ping Ride', 'ProccesTom', 'Timpani', 'Timpani LP', 'Cabasa', 'Cabasa NT', 'Agogo', 'Cowbell', 'Low Bongo', 'Claves',
  'Timbales', 'WoodBlock1', 'WoodBlock2', 'Vibe Hit', 'Syn Claves', 'Syn Tom 1', 'Syn Tom 2', 'Zap 1', 'Zap 2', 'Industry 1', 'Industr1NT',
  'Industry 2', 'Industr2NT', 'Rev Thing', 'Digital 1', 'Digital 2', 'Mini 1a', 'VS 102', 'VS 38', 'VS 39', 'VS 48', 'VS 52', 'VS 57', 'VS 58',
  'VS 71', 'VS 72', 'VS 88', 'VS 89', '13-35', 'DWGS Clav', 'DWGSOrgan1', 'DWGSOrgan2', 'DWGS E.P.1', 'DWGS E.P.2', 'Saw', 'Ramp', 'Square',
  'Pulse 25%', 'Pulse 16%', 'Pulse 8%', 'Pulse 4%', 'Syn Sine 1', 'Syn Sine 2', 'Syn Sine 3', 'Syn Sine 4', 'Syn Sine 5', 'Syn Sine 6', 'Syn Sine 7',
  'Sine', 'A.Piano2',
];
/** Drum sounds 000-118; the ten of the Pro and the ProX have the numbers 240-249 of a kit. */
export const DRUM_SOUNDS = [
  'Fat Kick', 'Rock Kick', 'Ambi.Kick', 'Crisp Kick', 'Punch Kick', 'Real Kick', 'Dance Kick', 'Gated Kick', 'ProcesKick', 'Metal Kick',
  'Syn Kick 1', 'Syn Kick 2', 'Snare 1', 'Snare 2', 'PicloSnare', 'Soft Snare', 'TightSnare', 'Ambi.Snare', 'Rev Snare', 'RollSnare1', 'RollSnare2',
  'Rock Snare', 'GatedSnare', 'HouseSnare', 'Syn Snare1', 'Syn Snare2', 'Fist', 'Side Stick', 'Syn Rim', 'CrshCymbal', 'Tite HH', 'Close HH',
  'Open HH', 'Pedal HH', 'CloseSynHH', 'Open SynHH', 'Ride Edge', 'Ride Cup', 'Tom', 'ProcessTom', 'Syn Tom 1', 'Syn Tom 2', 'Agogo', 'Lo Bongo',
  'Hi Bongo', 'Slap Bongo', 'Claves', 'Syn Claves', 'Open Conga', 'Slap Conga', 'Palm Conga', 'Mute Conga', 'Maracas', 'L-Shaker', 'S-Shaker',
  'Cabasa', 'MuteTriang', 'OpenTriang', 'Tambourine', 'Cowbell', 'R-Timbal', 'Hi Timbal', 'Lo Timbal', 'WoodBlockH', 'WoodBlockM', 'WoodBlockL',
  'Hand Claps', 'Zap 1', 'Zap 2', 'Stick Hit', 'Scratch Hi', 'Scratch Lo', 'ScratchDbl', 'Castanet', 'FingerSnap', 'Industry', 'Rev Thing',
  'Kalimba', 'Marimba 1', 'Marimba 2', 'Marimba 3', 'Log Drum 1', 'Log Drum 2', 'Digi.Bell', 'BrightBell', 'MetalBell1', 'MetalBell2', 'Gamelan 1',
  'Gamelan 2', 'Pole', 'TubulBel 1', 'TubulBel 2', 'Gong', 'Wind Gong', 'Alia Bass', 'Spectrum 1', 'Spectrum2a', 'Spectrum2b', 'Noise', 'Stadium',
  'Thing', 'Belltree', 'Tri Roll', 'Yo vox', 'Flutter', 'Timpani', 'Orch Crash', 'Music Box1', 'Music Box2', 'Tron Up', 'Clicker 1', 'Clicker 2',
  'Clicker 3', 'Crickets', 'Crash 2', 'Orch Hit', 'Wind bell', 'Metronome1', 'Metronome2',
];
export const PRO_DRUMS = [
  'NewTom 1', 'NewTom 2', 'NewTom 3', 'NewTom 4', 'BrsSnrOtap', 'BrsSnr Tap', 'BrsSnrSwsh', 'Guiro S', 'Guiro L', 'Quica',
];
/** Wave shapes 00-59. */
export const SHAPES = [
  'Sine', '2 Cycle', 'Frequency3', 'Frequency7', '10 Cycle', 'Cacoon', 'DoubleSine', 'Phase', '20 Cycle', 'Attack Up', 'Symmetry', 'Frequency8',
  'Resonant 1', 'Resonant 2', 'Zinger', 'GeoGraphic', 'Reptile', 'SyncSter', 'Profile', 'Star', 'Take 1', 'Vitalsings', 'Forest', 'Zigzag',
  'High Pass', 'LineSine 1', 'WS Bass', 'Soft Curve', 'Smoothy', 'LogSine 1', 'Take 2', 'Take 3', 'Take 4', 'Take 5', 'Experiment', 'Real Steep',
  'Pulse 5', 'BowwBass', 'Pulse Oct.', 'Inverter 1', 'Integers', 'Super Sqr', 'LineSine 2', 'Comb', 'Snake', 'Rezzo', 'Super Res.', 'Acordion',
  'Triangles', 'Inverter 2', '7th Res.', 'Waves', 'Take 6', 'Exciter', 'Booster', 'Claver', 'Soft Road', 'Rubber', 'Parabola', 'Wurly',
];
export const EFFECTS = [
  'No Effect', 'Hall', 'Ensemble Hall', 'Concert Hall', 'Room', 'Large Room', 'Live Stage', 'Wet Plate', 'Dry Plate', 'Spring', 'Early Ref 1',
  'Early Ref 2', 'Early Ref 3', 'Stereo Delay', 'Cross Delay', 'Dual Delay', 'Multitap Dly1', 'Multitap Dly2', 'Multitap Dly3', 'Chorus 1',
  'Chorus 2', 'Quad. Chorus', 'XOver Chorus', 'Harmonic Cho', 'Symphonic Ens', 'Flanger 1', 'Flanger 2', 'XOver Flanger', 'Exciter', 'Enhancer',
  'Distortion', 'Over Drive', 'Phaser 1', 'Phaser 2', 'Rotary Speakr', 'Auto Pan', 'Tremolo', 'Parametric EQ', 'Chorus-Delay', 'Flanger-Delay',
  'Delay/Hall', 'Delay/Room', 'Delay/Chorus', 'Delay/Flanger', 'Delay/Dist', 'Delay/OverDrv', 'Delay/Phaser', 'Delay/R.SP',
];
/** What the unit loads with an effect type: the two balance bytes and the eight parameter bytes. */
export const FX_DEFAULTS = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [25, 25, 30, 0, 30, 60, 62, 0, 0, 252], [30, 30, 26, 0, 32, 40, 46, 0, 254, 255],
  [25, 25, 36, 0, 40, 120, 46, 0, 254, 0], [32, 32, 9, 0, 20, 10, 75, 0, 254, 3], [25, 25, 21, 0, 25, 45, 60, 0, 4, 2],
  [40, 40, 18, 0, 20, 20, 60, 0, 0, 3], [30, 30, 50, 0, 1, 60, 30, 0, 255, 255], [20, 20, 60, 0, 10, 40, 20, 0, 2, 6],
  [20, 20, 0, 0, 5, 50, 30, 0, 3, 4], [33, 33, 12, 15, 0, 0, 0, 0, 251, 3], [40, 40, 10, 20, 0, 0, 0, 0, 0, 0], [40, 40, 9, 10, 0, 0, 0, 0, 0, 0],
  [25, 25, 250, 0, 216, 30, 4, 1, 0, 0], [30, 30, 180, 0, 80, 10, 104, 1, 0, 0], [30, 30, 250, 0, 50, 10, 4, 1, 50, 10],
  [50, 50, 44, 1, 144, 1, 50, 0, 0, 0], [50, 50, 11, 1, 144, 1, 50, 0, 0, 0], [50, 50, 44, 1, 144, 1, 50, 0, 0, 0],
  [40, 40, 60, 9, 3, 0, 10, 0, 0, 0], [40, 40, 40, 36, 0, 0, 5, 0, 0, 0], [50, 50, 11, 23, 33, 50, 245, 0, 0, 0],
  [50, 50, 11, 23, 33, 50, 245, 0, 0, 0], [100, 100, 22, 0, 46, 0, 35, 99, 1, 0], [50, 50, 80, 0, 0, 0, 0, 0, 0, 0],
  [80, 80, 5, 99, 20, 171, 0, 0, 0, 0], [50, 50, 10, 99, 20, 85, 0, 0, 0, 0], [50, 50, 50, 99, 50, 85, 0, 0, 3, 3],
  [100, 100, 50, 5, 0, 0, 0, 0, 0, 4], [100, 100, 80, 1, 50, 25, 0, 0, 1, 1], [50, 50, 111, 5, 80, 10, 0, 0, 2, 244],
  [50, 50, 50, 45, 0, 20, 0, 0, 3, 253], [75, 75, 60, 22, 2, 181, 99, 0, 0, 0], [40, 40, 69, 18, 1, 87, 99, 0, 0, 0],
  [100, 100, 9, 4, 25, 70, 0, 0, 0, 0], [100, 100, 80, 52, 2, 99, 0, 0, 0, 0], [100, 100, 63, 109, 1, 0, 0, 0, 0, 0],
  [100, 100, 12, 12, 8, 12, 50, 20, 12, 0], [30, 30, 11, 30, 50, 10, 55, 246, 0, 0], [50, 50, 0, 10, 50, 166, 200, 60, 0, 0],
  [30, 40, 250, 0, 50, 10, 33, 0, 40, 55], [30, 40, 250, 0, 50, 10, 13, 0, 30, 30], [30, 40, 250, 0, 50, 10, 60, 9, 1, 0],
  [30, 60, 250, 0, 50, 10, 70, 5, 4, 181], [40, 100, 250, 0, 40, 111, 50, 75, 5, 0], [40, 100, 250, 0, 40, 50, 90, 0, 15, 0],
  [30, 75, 250, 0, 50, 10, 60, 22, 181, 0], [40, 70, 250, 0, 40, 4, 25, 70, 0, 0],
];
/** Places on the display of an effect's values, in the order of korg-ai2-fx.js ROWS: a change names them. */
export const FX_PLACES = [
  '', '012356', '012356', '012356', '012356', '012356', '012356', '012356', '012356', '012356', '0256', '0256', '0256', '012356', '012356', '012456',
  '02356', '02356', '02356', '012356', '012356', '0123456', '0123456', '01345', '056', '012456', '012456', '012456', '0256', '012356', '012345',
  '012345', '01234', '01234', '0246', '012356', '012356', '0123456', '012345', '012345', '012456', '012456', '012456', '012456', '014567', '014567',
  '012456', '01456',
];
