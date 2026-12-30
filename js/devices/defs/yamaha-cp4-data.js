// Yamaha CP4 STAGE and CP40 STAGE: start values and voice names, read from their own program 1.01 in the emulator (generated: re/tmp/fromdocs/cp4/gen.py; docs/devices/yamaha-cp4-stage.md).
/** What a new effect type puts into its settings, from the first on (zeros at the end left out). */
export const STARTS = {
  '1.0': '18 10 8 13 49 0 0 0 0 40 0 4 50 8 64', '1.1': '25 10 6 8 49 0 0 0 0 40 2 3 64 5 64', '1.2': '5 10 16 4 49 0 0 0 0 40 5 3 64 8 64',
  '1.3': '7 8 0 0 52 23 8 9 47 40', '1.4': '12 10 5 4 38 0 0 0 0 40 0 4 50 8 64', '1.5': '9 10 47 5 36 0 0 0 0 40 0 4 60 8 64',
  '1.6': '19 10 16 7 54 0 0 0 0 40 0 3 64 6 64', '1.7': '11 10 16 7 51 0 0 0 0 40 2 2 64 6 64', '1.8': '16 0 14 50 0 8 0 0 0 127 0 0 7 64 58 66',
  '1.9': '17 0 4 50 0 6 0 0 0 127 0 0 6 65 59 66', '1.10': '19 0 50 51 0 8 0 0 0 127 0 0 12 64 45 65', '0.0': '', '2.0': '3800 3800 98 0 10 0 0 0 0 32 0 0 22 64 46 64',
  '2.16': '11 11 80 0 5 64 0 0 0 48 0 0 22 64 46 64', '2.32': '11 80 10 72 64 0 0 0 0 48 0 0 22 64 46 64', '2.40': '11 80 10 64 64 0 0 0 0 48 0 0 22 64 46 64',
  '2.64': '3456 3750 3750 3750 87 10 0 0 0 40 0 0 22 64 46 64', '2.80': '3333 1667 5000 5000 74 100 10 0 0 32 0 0 22 64 46 64',
  '16.0': '25 25 10 6 100 0 0 0 0 0 0 0 0 0 64', '16.1': '25 25 10 10 100 0 0 0 0 0 0 0 0 0 64', '16.2': '25 25 6 15 100 0 0 0 0 0 0 0 0 0 64',
  '17.0': '25 25 20 20 100 0 0 0 0 0 0 0 0 0 64', '18.0': '7 43 36 0 100 0 0 0 0 0 0 0 0 0 56', '19.0': '25 25 25 25 100 0 0 0 0 0 0 0 0 0 64',
  '19.1': '25 0 25 25 100 0 0 0 0 0 0 0 0 0 64', '20.0': '25 25 25 1 100 0 0 0 0 0 0 0 0 0 64', '20.1': '25 25 25 1 100 0 0 0 0 0 0 0 0 0 64',
  '21.5': '12 48 64 12 98 64 100 0 0 0 0 0 0 0 58 1', '21.6': '19 48 67 12 76 60 100 0 0 0 0 0 0 0 60 1', '21.7': '19 48 64 19 98 64 100 0 0 0 0 0 0 0 58 1',
  '21.8': '36 64 15 67 64 111 64 100 0 0 0 0 0 0 58 1', '21.9': '42 67 17 49 61 102 68 100 0 0 0 0 0 0 60 1', '22.0': '64 64 64 64 100 0 0 0 0 0 0 0 0 0 64 1',
  '32.0': '70 0 8 0 0 0 0 0 0 0 0 0 0 0 55', '33.0': '64 0 3 0 0 0 0 0 0 0 0 0 0 0 64', '34.0': '64 0 0 0 0 0 0 0 0 0 0 0 0 0 55',
  '35.0': '86 65 74 50 1 90 64 0 0 0 0 0 0 0 64', '36.0': '60 0 127 66 0 2 0 64 0 0 64 0 0 0 64', '37.0': '0 0 127 64 0 2 42 57 0 0 0 0 0 0 64',
  '38.0': '144 0 24 0 0 0 64 0 0 0 0 0 0 0 54', '39.0': '3 0 0 0 0 0 0 0 0 0 0 0 0 0 64', '41.0': '12 24 16 0 0 28 64 46 64 38 46 64 10',
  '21.10': '36 64 15 67 64 111 64 100 0 0 0 0 0 0 58 1', '2.72': '4000 4000 4000 4000 82 3 0 0 0 42 0 0 22 64 46 64', '3.0': '5 0 54 73 99 22 64 46 66 52 34 64 6 0 1',
  '3.16': '9 0 30 64 101 28 66 46 65 52 33 65 10 0 1', '3.32': '12 23 64 1 0 22 64 48 64 127 38 64 7 0 1', '3.64': '74 0 0 32 0 0 0 0 0 64 28 64 46 64',
  '4.16': '26 34 0 24 151 22 64 48 64 59 38 64 7 16 9', '4.32': '29 77 115 47 0 22 64 48 64 96 38 64 7 107', '5.32': '21 111 74 97 0 22 64 48 64 64 6 1',
  '6.0': '52 122 87 5 20 22 64 48 64 0 38 64 7', '6.16': '83 75 0 0 0 22 64 48 64 0 38 64 7 64 1', '6.32': '21 31 89 92 40 13 52 31 74 0 34 64 34 64 50',
  '7.0': '53 1 1 14 24 0 0 0 0 127', '7.16': '69 1 43 52 0 0 0 0 0 127', '7.32': '52 18 68 50 82 0 40 64 7 127 58 7 8 93 3',
  '7.48': '60 2 1 20 17 3073 2717 3066 95 127 13 8 121', '8.0': '20 100 1 101 96 1', '8.16': '7 8 97 3 101', '8.32': '16 96 3 40 15 90 3 39 4 90 3 39 52 96 6',
  '11.16': '1 127 1 127 32 19 30 60 10 55 46 64 10', '11.32': '1 4 2 15 72 4 52 15 20 0 127 49', '12.0': '98 0 0 0 66 0 60 0 0 127 0 0 22 64 46 64',
  '12.48': '95 3 108 64 9 38 1800 10 64 0 114 64 24 3 127', '12.64': '1 64 106 64 1 0 1', '12.96': '8 79 64 69 10 42 34 10 0 127 116 66 10 10',
  '13.48': '0 45 20 64 7 1 0 0 0 26', '13.49': '32 45 20 64 7 1 0 0 0 26', '13.0': '28 180 6 51 180 6 72 180 6 92 180 108 180 180', '13.16': '44 30 48',
  '13.32': '0 34 11 64', '13.64': '64 60 0 64 64 68 1 64 0 77 25 127 103 127', '13.80': '0 19 6 16 64 0 52 0 0 33 6 3 10',
};
/** The chorus starts these otherwise than an insertion does. */
export const CHORUS_STARTS = {
  '3.0': '5 0 54 73 99 22 64 46 66 0 0 0 0 0 1', '3.16': '9 0 30 64 101 28 66 46 65 0 0 0 0 0 1', '3.32': '12 23 64 1 0 22 64 48 64 0 0 0 0 0 1',
  '4.32': '29 77 115 47 0 22 64 48 64 96 0 0 0 107', '5.32': '21 111 74 97 0 22 64 48 64 0 6 1',
};
/** The voices: [bank LSB, what it holds, the names from program 1 on]. The bank MSB is 63. */
export const VOICES_CP4 = [
  [0, 'CFX grand', 'CFX St|CFX St+|CFX St-|CFX Mn|CFX Mn+|CFX Mn-|CFX Rock|CFX Dark|CFX Comp|CFX StFl|CFX StFl+|CFX StFl-|CFX MnFl|CFX MnFl+|CFX MnFl-'],
  [1, 'CF grand', 'CF St|CF St+|CF St-|CF Mn|CF Mn+|CF Mn-|CF Rock|CF Dark|CF Comp|CF StFl|CF StFl+|CF StFl-|CF MnFl|CF MnFl+|CF MnFl-'],
  [2, 'S6 grand', 'S6 St|S6 St+|S6 St-|S6 Mn|S6 Mn+|S6 Mn-|S6 Ragtime|S6 Warm|S6 Ambient|S6 StFl|S6 StFl+|S6 StFl-|S6 MnFl|S6 MnFl+|S6 MnFl-'],
  [3, 'Electric piano Rd', '71Rd I|73Rd I|75Rd I|78Rd II|Dyno|71Rd Trem|71Rd Drive|73Rd Trem|73Rd Phase|75Rd Trem|75Rd Phase|78Rd Trem|78Rd Chrus|DynoChrus1|DynoChrus2'],
  [4, 'Electric piano Wr', '69Wr|77Wr|69Wr Trem|69Wr Drive|77Wr Trem|77Wr Drive'],
  [5, 'CP and DX', 'CP80|CP88|CP80 Fl|CP88 Fl|CP80HiBrit|CP80Detune|CP80Chorus|CP88 Trem|DX Legend1|DX Woody 1|DX FTine 1|DX 7II 1|DX Mellow1|DX Crisp 1|DX Legend2|DX Legend3|DX Woody 2|DX Woody 3|DX FTine 2|DX FTine 3|DX 7II 2|DX 7II 3|DX Mellow2|DX Mellow3|DX Crisp 2|DX Crisp 3'],
  [6, 'Clavi and harpsichord', 'Clavi 1|Clavi St|Clavi Mt 1|Clavi Wah|Clavi 2|ClaviChrus|Clavi TMod|ClaviMtWah|Clavi Mt 2|ClaviPhase|Clavi PWah|Harpsi 1|Harpsi 2|Harpsi1 Dt|Harpsi 1-2|Harpsi2 Dt|Harpsi 2-2'],
  [7, 'Organ', 'DrawOrg2Rt|Perc.OrgRt|EvenBarRt|SoftOrgnRt|Petit Rt|70sPrcOrRt|FullCV Fst|DrawOrgFst|LightOrFst|RockRotar2|Full CV|Rotary Vel|Progressiv|RockOrgan1|DrawOrg 2|60sOrgan 3|LightOrgan|RockOrgan2|60sOrgan 4|RotaryOrg|FastRotarC|RockRotar1|DetPercOrg|DrawOrg 1|Perc.Organ|Vintage C|Rock Perc|EvenBarOrg|Soft Organ|JazzOrgan|Petit|70sPercOrg|60sOrgan 1|60sOrgan 2|1967 Keys|Compact|Panther|Saw Combo|PipeOrganT|ChurchOrg2|PipeOrgan4|Bandoneon|ChurchOrg1|PipeOrgan1|PipeOrgan2|PipeOrgan3|Puff Organ|Trem.Organ|Musette|Tango'],
  [8, 'Chromatic percussion', 'DigiBell 3|Bell Harp|TubularBel|SftCrystal|RoundGlock|Marimba 2|Vib St|Dulcimer|SteelDrums|Agogo|Glocken|AirBells|DigiBell 1|Star Dust|DigiBell 2|Carillon|Vibraphone|HardVibes|Marimba 1|Balimba|MusicBox|Xylophone|Kalimba'],
  [9, 'Strings', 'Velo Str|SectionSt4|Warm Str|Flute+Str|TremOrchst|Trem+Horn|70\'s Str 2|SectionSt1|SectionSt2|Orchestra1|SectionSt3|ArcoString|Strings 1|Strings 2|Orchestra2|Strings 3|Orchestra3|Slow Str 1|Legato Str|Slow Str 2|Slow Str 3|60\'s Str|70\'s Str 1|SlwAtTrem|Trem Str|Pizzicato|Quartet|Sweet Vn|Harp'],
  [10, 'Choir', 'Choir 1|Air Choir|Choir Aah|Choir 2|VoiceOohs1|Itopia|Choir 3|Slow Vox|Slow Choir|VoiceOohs2|Twist'],
  [11, 'Pad', 'NeoCrystal|Bell Pad 2|SharpTeeth|Ring Pad|Analog Pad|LFO Pad|Chill Scap|Str Pad|Back Pad|Planet|Atmosphere|Click Pad|Harp Vox|Pad 80|Poly Pad|Glass Harp|Bell Pad 1|Digi Stuff|NewAgePad|Darklight|Vapor|Soft Pad 1|VP Soft|GlassPad|Soft Pad 2|SinePad|Echoes|Amb Pad|Pan Pad|Sci-Fi|Big Pan|Goblins|SweepPad 1|GoblinsSyn|Celestial|Converge|Creation|SweepPad 2|Da Pad|Ancestral|Soundtrack|Echo Pad|Rain|Dark Star|Mind Bell|ZEN'],
  [12, 'Synth', 'Light Pad|Syn Str 1|Analog Str|Syn Str 2|Syn Str 3|Tron Str|DancyHook|FaaatDance|TechnoBrss|After 1984|AnalogLd 3|Saw Lead 3|Wire Lead|Big Lead 2|AnalogLd 4|Early Lead|Trojan|Punch Lead|Soft RnB|Popcorn|Impact|Synth Tp|AnalogLd 1|Big Lead 1|DynmicMini|Crying|Saw Lead 1|Digital Ld|Mini Three|Sky Walk|AnalogLd 2|Saw Lead 2|Mini Soft|Inda Night|Orbit Sine|Tiny Lead|Syn Whistl|Raplead|FunkLead 1|RezzPunch|FunkLead 2|SquareLd 1|SquareLd 2|Voice Lead|Wind Lead|CalliopeLd'],
  [13, 'Brass and winds', 'BrassSect4|SaxSection|High Brass|5th Horns|Horn+Str 2|Sweet Tp|Tp&TbSect|Sfz Brass|BrassSect1|BrassSect2|BrassSect3|MellowBr 1|MellowBr 2|Soft Brass|FrenchHorn|Horn+Str 1|Brass+Str|Trumpet|Tb Section|SoftSynBr1|SoftSynBr2|SynthBrass|Big Squish|AnalogBrss|OberBrass1|OberBrass2|OberBrass3|Funky Poly|ChoirBrass|Jump Brass|Sweet Alto|Flute 2|Bottle|Alto Sax|Tenor Sax|Flute 1|Recorder|Clarinet|Oboe|Bassoon|Harmonica|Ocarina|PanFlute'],
  [14, 'Guitar and bass', 'Nylon Gt 1|Nylon+Harm|Steel Gt 1|12StrGt 1|12StrGt 2|Clean Gt 1|60\'s Clean|FunkGuitar|Clean Gt 3|12StrClean|Dist Gt 1|OverTheTop|Crunch Gt|Crunch Oct|Mute Dist|JazzGuitar|Nylon Gt 2|Steel Gt 2|Clean Gt 2|Dist Gt 2|HawaiianGt|Banjo|Mandolin|AcousticBa|FingerBa 2|FingerBa 1|FlangeBa 1|FlangeBa 2|PickBa OM|PickBa M|PickBa O|Slap Bass|Fretless 1|Fretless 2|SynthBass5|Big Bass|101 Bass|Competitor|PercPunch|SynthBass6|TranceBass|Dark Bass|ClickSynBa|SynthBass1|SynthBass2|SynthBass3|AcidBass|SynthBass4|SquareBass|Long Spit|Fundamentl|One Voice|Fat Sine|FatSineRes|BobbyBass|A.Ba + Cym|E.Ba + Cym'],
  [15, 'Other', 'Kanoon|Shamisen|Sitar|Shakuhachi|Bagpipe'],
  [32, 'Drums', 'Standard 1|Standard 2|Brush|Classic|Hip Hop|Break|AnalogT9|Hit|Room|Rock|Electronic|Analog|Dance|Jazz'],
];
export const VOICES_CP40 = [
  [0, 'CF grand', 'CF St|CF St+|CF St-|CF Mn|CF Mn+|CF Mn-|CF Rock|CF Dark|CF Comp|CF StFl|CF StFl+|CF StFl-|CF MnFl|CF MnFl+|CF MnFl-'],
  [3, 'Electric piano', '75Rd I|75Rd Trem|75Rd Phase|69Wr|77Wr|69Wr Trem|69Wr Drive|77Wr Trem|77Wr Drive|CP80|CP88|CP80 Fl|CP88 Fl|CP80HiBrit|CP80Detune|CP80Chorus|CP88Trem|DX Legend1|DX Woody 1|DX FTine 1|DX 7II 1|DX Mellow1|DX Crisp 1|DX Legend2|DX Legend3|DX Woody 2|DX Woody 3|DX FTine 2|DX FTine 3|DX 7II 2|DX 7II 3|DX Mellow2|DX Mellow3|DX Crisp 2|DX Crisp 3'],
  [6, 'Clavi and harpsichord', 'Clavi 1|Clavi St|Clavi Mt 1|Clavi Wah|Clavi 2|ClaviChrus|Clavi TMod|ClaviMtWah|Clavi Mt 2|ClaviPhase|Clavi PWah|Harpsi 1|Harpsi 2|Harpsi1 Dt|Harpsi 1-2|Harpsi2 Dt|Harpsi 2-2'],
  [7, 'Organ', 'Perc.OrgRt|EvenBarRt|SoftOrgnRt|Petit Rt|70sPrcOrRt|RotaryOrg|FastRotarC|Rock Rotar|DetPercOrg|Draw Org|Perc Organ|Vintage C|Rock Perc|EvenBarOrg|Soft Organ|JazzOrgan|Petit|70sPercOrg|60sOrgan 1|60sOrgan 2|1967 Keys|Compact|Panther|Saw Combo|Church Org|PipeOrgan1|PipeOrgan2|PipeOrgan3|Puff Organ|Trem Organ|Musette|Tango'],
  [8, 'Chromatic percussion', 'Glocken|AirBells|DigiBell 1|Star Dust|DigiBell 2|Carillon|Vibraphone|HardVibes|Marimba|Balimba|MusicBox|Xylophone|Kalimba'],
  [9, 'Strings', 'SectionSt1|SectionSt2|Orchestra1|SectionSt3|ArcoString|Strings 1|Strings 2|Orchestra2|Strings 3|Orchestra3|Slow Str 1|Legato Str|Slow Str 2|60\'s Str|70\'s Str|SlwAtTrem|Trem Str|Pizzicato|Quartet|Sweet Vn|Harp'],
  [10, 'Choir', 'Choir 1|Air Choir|Choir Aah|Choir 2|Voice Oohs|Itopia|Twist'],
  [11, 'Pad', 'Str Pad|Back Pad|Planet|Atmosphere|Click Pad|Harp Vox|Pad 80|Poly Pad|Glass Harp|Bell Pad|Digi Stuff|NewAgePad|Darklight|Vapor|Soft Pad 1|VP Soft|GlassPad|Soft Pad 2|SinePad|Echoes|Amb Pad|Pan Pad|Sci-Fi|Big Pan|Goblins|SweepPad 1|GoblinsSyn|Celestial|Converge|Creation|SweepPad 2|Da Pad|Ancestral|Soundtrack|Echo Pad|Rain|Dark Star|Mind Bell|ZEN'],
  [12, 'Synth', 'Syn Str 1|Analog Str|Syn Str 2|Syn Str 3|Tron Str|DancyHook|FaaatDance|TechnoBrss|After 1984|Synth Tp|AnalogLd|Big Lead|DynmicMini|Crying|Saw Lead 1|Digital Ld|Mini Three|Sky Walk|AnalogLd 2|Saw Lead 2|Mini Soft|Inda Night|Orbit Sine|Tiny Lead|Syn Whistl|Raplead|FunkLead 1|RezzPunch|FunkLead 2|SquareLd 1|SquareLd 2|Voice Lead|Wind Lead|CalliopeLd'],
  [13, 'Brass and winds', 'Sfz Brass|BrassSect1|BrassSect2|BrassSect3|MellowBr 1|MellowBr 2|Soft Brass|FrenchHorn|Horn+Str|Brass+Str|Trumpet|Tb Section|SynthBrass|Big Squish|AnalogBrss|OberBrass1|OberBrass2|OberBrass3|Funky Poly|ChoirBrass|Jump Brass|Alto Sax|Tenor Sax|Flute|Recorder|Clarinet|Oboe|Bassoon|Harmonica|Ocarina|PanFlute'],
  [14, 'Guitar and bass', 'Nylon Gt 1|Steel Gt 1|Clean Gt 1|60\'s Clean|Dist Gt 1|Nylon Gt 2|Steel Gt 2|Clean Gt 2|Dist Gt 2|AcousticBa|Finger Ba|FlangeBa 1|FlangeBa 2|PickBa OM|PickBa M|PickBa O|Slap Bass|Fretless 1|Fretless 2|ClickSynBa|SynthBass1|SynthBass2|SynthBass3|AcidBass|SynthBass4|SquareBass|Long Spit|Fundamentl|One Voice|Fat Sine|FatSineRes|BobbyBass|A.Ba + Cym|E.Ba + Cym'],
  [15, 'Other', 'Kanoon|Shamisen|Sitar|Shakuhachi|Bagpipe'],
  [32, 'Drums', 'Standard 1|Standard 2|Brush|Classic|Hip Hop|Break|AnalogT9|Hit|Room|Rock|Electronic|Analog|Dance|Jazz'],
];
/** The speeds of the small phaser in Hz. */
export const PHASER_RATES = '0.063 0.064 0.065 0.067 0.069 0.071 0.073 0.075 0.077 0.079 0.082 0.085 0.087 0.090 0.093 0.096 0.100 0.103 0.107 0.110 0.114 0.118 0.123 0.127 0.132 0.137 0.142 0.147 0.153 0.158 0.164 0.171 0.177 0.184 0.191 0.199 0.206 0.215 0.223 0.232 0.241 0.251 0.261 0.271 0.282 0.294 0.306 0.319 0.332 0.345 0.360 0.375 0.390 0.407 0.424 0.442 0.460 0.480 0.500 0.522 0.544 0.567 0.592 0.617 0.644 0.672 0.701 0.732 0.764 0.797 0.832 0.869 0.907 0.947 0.989 1.033 1.079 1.127 1.177 1.230 1.285 1.343 1.404 1.467 1.534 1.603 1.676 1.752 1.832 1.916 2.004 2.096 2.192 2.293 2.399 2.510 2.626 2.748 2.876 3.010 3.150 3.297 3.451 3.613 3.782 3.960 4.147 4.342 4.547 4.763 4.988 5.225 5.473 5.734 6.007 6.294 6.595 6.911 7.242 7.590 7.954 8.337 8.739 9.161 9.604 10.07 10.56 11.07'.split(' ');
