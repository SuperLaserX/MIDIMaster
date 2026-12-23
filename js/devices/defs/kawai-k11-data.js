// Kawai K11 and GMega: names, and where the singles lie, as their OS 1.0 holds them (docs/devices/kawai-k11.md).

/** The 128 sounds of bank GM; bank USER starts with the same names. */
export const GM_NAMES = [
  'GrPiano', 'BrPiano', 'ElGrand', 'HnkyTonk', 'ElPiano1', 'ElPiano2', 'Hrpschrd', 'Clavi', 'Celesta', 'Glocken', 'MusicBox', 'Vibes', 'Marimba',
  'Xylophon', 'TubulBel', 'Dulcimer', 'DrawOrgn', 'PercOrgn', 'RockOrgn', 'ChrcOrgn', 'ReedOrgn', 'Acordion', 'Harmnica', 'TangoAcd', 'NylonGtr',
  'SteelGtr', 'JazzGtr', 'CleanGtr', 'MuteGtr', 'Ovrdrive', 'Distortd', 'Harmnics', 'WoodBass', 'FngrBass', 'PickBass', 'Fretless', 'SlapBas1',
  'SlapBas2', 'SynBass1', 'SynBass2', 'Violin', 'Viola', 'Cello', 'Contra', 'TremStrg', 'Pizzicto', 'Harp', 'Timpani', 'StrgEns1', 'StrgEns2',
  'SynStrg1', 'SynStrg2', 'AahChoir', 'OohChoir', 'SynChoir', 'OrchHit', 'Trumpet', 'Trombone', 'Tuba', 'MuteTrmp', 'FrenchHr', 'BrasSect',
  'SynBras1', 'SynBras2', 'SprnoSax', 'AltoSax', 'TenorSax', 'BariSax', 'Oboe', 'EnglHorn', 'Bassoon', 'Clarinet', 'Piccolo', 'Flute', 'Recorder',
  'PanFlute', 'Bottle', 'Shakhach', 'Whistle', 'Ocarina', 'SquareLd', 'SawLd', 'CaliopLd', 'ChiffLd', 'CharanLd', 'VoiceLd', 'FifthLd', 'Bass&Ld',
  'NewAgePd', 'WarmPd', 'PolySyPd', 'ChoirPd', 'BowedPd', 'MetalPd', 'HaloPd', 'SweepPd', 'Rain', 'SoundTrk', 'Crystal', 'Atmosphr', 'Bright',
  'Goblin', 'Echoes', 'SciFi', 'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bagpipe', 'Fiddle', 'Shanai', 'TnklBell', 'Agogo', 'StlDrum',
  'WoodBlok', 'TaikoDrm', 'MelodTom', 'SynthTom', 'RevCymbl', 'FretNoiz', 'BrthNoiz', 'Seashore', 'BrdTweet', 'Telphone', 'Helicptr', 'Applause',
  'Gunshot',
];

/** The 128 sounds of bank SP. */
export const SP_NAMES = [
  'GrandPf1', 'BrightPf', 'GrandPf2', 'E.Pf1', 'E.Gr Pf1', 'E.Pf2', 'E.Gr Pf2', 'HnkyTonk', 'RockOrgn', 'DrawOrgn', 'PercOrgn', 'ElecOrgn',
  'PipOrgn1', 'PipOrgn2', 'PipOrgn3', 'Acordion', 'Harpsi 1', 'Harpsi 2', 'Harpsi 3', 'Clavi 1', 'Clavi 2', 'Clavi 3', 'Celesta1', 'Celesta2',
  'SynBras1', 'SynBras2', 'OvdrveGt', 'Dist Gt', 'SynBs1', 'SynBs2', 'SynBs3', 'SynBs4', 'NewAgePd', 'Warm Pd', 'Choir Pd', 'Bowed Pd', 'SoundTrk',
  'Atmosphr', 'SynWarm', 'SynVoice', 'EchoBell', 'Rain', 'SynWind', 'Echoes', 'SynSolo', 'ReedOrgn', 'SynBell', 'Square', 'Strings1', 'Strings2',
  'SynStrgs', 'Pizzicto', 'Violin', 'Viola', 'Cello 1', 'Cello 2', 'Con Bass', 'Harp 1', 'Harp 2', 'NylonGtr', 'SteelGtr', 'E.Gt 1', 'E.Gt 2',
  'Sitar', 'Wood Bs1', 'Wood Bs2', 'PickedBs', 'FingerBs', 'SlapBs 1', 'SlapBs 2', 'Fretles1', 'Fretles2', 'Flute 1', 'Flute 2', 'Piccolo1',
  'Piccolo2', 'Recorder', 'PanFlute', 'S.Sax', 'A.Sax', 'T.Sax', 'B.Sax', 'Cl 1', 'Cl 2', 'Oboe', 'SawBrass', 'Bassoon', 'Harmnica', 'Trumpet1',
  'Trumpet2', 'Tb 1', 'Tb 2', 'FreHorn1', 'FreHorn2', 'Tuba', 'BrsEns 1', 'BrsEns 2', 'Vibe 1', 'Vibe 2', 'Mallet', 'WindBell', 'Glocken', 'TubulBel',
  'Xylophon', 'Marimba', 'Koto', 'Shamisen', 'Shaku8', 'Whistle1', 'Whistle2', 'Bottle', 'Chiff', 'Timpani', 'Melo Tom', 'DeepSnar', 'SynDrum1',
  'SynDrum2', 'Taiko', 'TaikoRim', 'Cymbal', 'Castanet', 'Triangle', 'Orch Hit', 'NewSyn1', 'NewSyn2', 'NewSyn3', 'NewSyn4', 'NewSyn5',
];

/** The seven drum kits, DR1 to DR7. */
export const KIT_NAMES = ['STANDARD', 'ROOM', 'POWER', 'ELECTRO', 'BOB', 'JAZZ', 'ORCHSTR'];

/** The 128 drum sounds (PC) of the factory setting. */
export const PC_NAMES = [
  'BOBBD', 'BOBRim', 'BOBSD', 'BOBLTom2', 'BOBCHH', 'BOBLTom1', 'BOBMTom2', 'BOBOHH', 'BOBMTom1', 'BOBHTom2', 'BOBCym', 'BOBHTom1', 'BOBCowbl',
  'BOBHCnga', 'BOBMCnga', 'BOBLCnga', 'BOBMarac', 'BOBClabs', 'MONDKick', 'GatedSD', 'PwrLTom2', 'PwrLTom1', 'PwrMTom2', 'PwrMTom1', 'PwrHTom2',
  'PwrHTom1', '**MUTE**', 'HighQ', 'Slap', 'ScrchPsh', 'ScrchPll', 'Sticks', 'SqurClik', 'MetroClk', 'MetroBel', 'AcBD2', 'AcBD1', 'SidStick',
  'AcSD1', 'HandClap', 'AcSD2', 'LowFTom', 'ClosedHH', 'HiFTom', 'PedalHH', 'LowTom', 'OpenHH', 'LowMTom', 'HiMTom', 'TopCym1', 'HighTom', 'SidCym1',
  'ChinaCym', 'SidC Bel', 'Tmbourin', 'SplshCym', 'Cowbell', 'TopCym2', 'VibrSlap', 'SidCym2', 'HiBongo', 'LowBongo', 'MutHCnga', 'OpnHCnga',
  'LowCnga', 'HiTimbl', 'LowTimbl', 'HiAgogo', 'LowAgogo', 'Cabasa', 'Maracas', 'ShWhistl', 'LgWhistl', 'ShGuiro', 'LgGuiro', 'Claves', 'HWodBloc',
  'LWodBloc', 'MutCuica', 'OpnCuica', 'MuTringl', 'OpTringl', 'Shaker', 'Jinglbel', 'Belltree', 'Castanet', 'MutSurdo', 'OpnSurdo', 'ElBD', 'ElSD',
  'ElLwTom2', 'ElLwTom1', 'ElMdTom2', 'ElMdTom1', 'ElHiTom2', 'ElHiTom1', 'RevrsCym', 'BrshTap', 'BrshSlap', 'BrshSwir', 'JazzBD', 'OrchBD2',
  'OrchBD1', 'OrchSD', 'TmpaniF', 'TmpaniF#', 'TmpaniG', 'TmpaniG#', 'TmpaniA', 'TmpaniA#', 'TmpaniB', 'TmpaniC', 'TmpaniC#', 'TmpaniD', 'TmpaniD#',
  'TmpaniE', 'TmpaniF2', 'OrchCym2', 'OrchCym1', 'Applause', 'RmLwTom2', 'RmLwTom1', 'RmMdTom2', 'RmMdTom1', 'RmHiTom2', 'RmHiTom1', 'EfctClap',
  'EchoGras',
];

// Where each single lies: 0-63 a place with two sources, 64-127 one with a single source
export const FACTORY_PLACES = [
  64, 65, 0, 1, 2, 3, 4, 66, 5, 6, 7, 67, 68, 69, 70, 8, 9, 10, 11, 12, 13, 14, 71, 15, 72, 73, 16, 74, 75, 17, 76, 77, 78, 79, 80, 81, 82, 83, 18,
  84, 85, 86, 87, 88, 19, 20, 89, 90, 91, 92, 93, 21, 94, 95, 22, 96, 97, 98, 23, 99, 100, 101, 24, 25, 102, 103, 104, 105, 106, 26, 27, 107, 108,
  109, 28, 110, 111, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 112, 54, 113, 114, 115, 116,
  55, 56, 57, 58, 59, 117, 118, 119, 120, 121, 60, 122, 123, 124, 61, 62, 125, 126, 63, 127,
];
