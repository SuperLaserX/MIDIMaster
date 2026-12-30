// Lists of the Studiologic Numa X Piano. Effect, delay and reverb names, their controls and the codes of the effect types: from the
// display texts and tables of its panel program 3.0.3. Sound names: from the maker's "Sounds MIDI map" of June 2023.
export const BANKS = ['A.Piano', 'E.Piano', 'Keys', 'Bass/Guitar', 'Organ', 'Synth', 'Orchestra', 'Other'];
const w = (t) => t.split(','), family = (n, l) => l.map((x) => `${n}${x}`);
/** The sounds of each bank; the place in the list is the program change number. */
export const SOUNDS = [
  w('GerGrand,JpnGrand,UsaGrand,ItaGrand,VintGrand,AusGrand,BluGrand,PopGrand,RockGrand,Upright,HonkyTack,Saloon,E-Grand1,E-Grand2,E-Grand3,A.Forster 1914,B-211 TapeRec,C-188 Japan,TheFeltPiano,Stage D'),
  w('EP-MarkI,EP-MarkII,EP-Suitcase,EP-70ties,EP-Drive,Wurly255,Wurly200,Wurly 120,Wurly 110,E-Pianet1,E-Pianet2,HybridFM1,HybridFM2,HybridFM3,HybridFM4,HybridFM5,HybridFM6,HybridFM7,HybridFM8,HybridFM9'),
  w('ClavinexA,ClavinexB,ClavinexC,ClaviMuted,DX-Clavi1,DX-Clavi2,DX-Clavi3,DX-Piano,Harpsi1,Harpsi2,Vibes1,Vibes2,Marimba,Xilophone,Celesta,Bells,Clocken,ToyPiano,MellBrass,MellCho,MellFlute,MellStrngs,SolinaStr,InstaStr,LoganStr'),
  w('AcBass1,AcBass2,E-Bass1,E-Bass2,E-Bass3,E-Bass4,Fretless1,Fretless2,PickBass1,PickBass2,SlapBass,Bass&Ride1,Bass&Ride2,ClassicGtr,AcousticGtr,12 Strings,JazzGuitar,Les-Guitar,El-Guitar1,El-Guitar2,El-Guitar3,BrightGtr,CleanGtr,AcGtrMute,ElGtrMute'),
  w('Pure888,Scan888,JazzOrg1,JazzOrg2,JazzOrg3,RockOrg1,RockOrg2,MidDrawb,PopOrgan,SilkSetting,FullDrawb,MildVibSet,FullVibSet,OrgWave1,OrgWave2,OrgWave3,OrgWave4,OrgWave5,VintPerc1,VintPerc2,F-Organ,V-Organ,Diapason,FullSwell,FullOrgan'),
  [...w('SynthPad1,SynthPad2,SynthPad3,VocalPad,ChoirPad,WowPad,SyntHouse,PwmSolo,PwmFunk,SynthBass1,SynthBass2,JumpSaw,SawBrass,BigDance,Monster,Enharmonic,Chillar,SyntHow1,SyntHow2,SyntHow3'),
    ...family('Saw', w('Wave,thDual,thQuint,thOcta,Clust1,Clust2')), ...family('Square', w('Wave,Dual,Quint,Oct,Clust1,Clust2')), ...family('Pulse12-', w('Wav,Dual,Quint,Oct,Clust1,Clust2')),
    ...family('Pulse25-', w('Wave,Dual,Quint,Oct,Clust1,Clust2')), ...family('Triangle-', w('Wave,Dual,Quint,Oct,Clust1,Clust2'))],
  w('StringsEns,StringsExpr,StrBasses,StrCellos,StrViolas,StrViolins,StrStaccato,StrPizzicato,StrTrem1,StrTrem2,StrSection,StrSympho,Cinema1,Cinema2,Cinema3,TenorSax,Oboe,EngHorn,JazzFlute,AltoFlute,PanFlute,FrencHorn,HornSection,EnglisHorn,Tuba,Trombone1,Trombone2,Trombone3,Bassoon,BassonSection,SopranoSax,GerTrompete,OrchTrumpet,JazzTrumpet,Brass,BigBand,BrassFall,SaxSection,Baroque,Timpani,ClarinetBass,ClarinetEb,ClarinetBb,ClariComping,ClariEnsemble,MovieStrings 1,MovieStrings 2,MovieStrings 3,MovieBrass1,MovieBrass2,MovieBrass3,MovieBrass4'),
  w('Cassotto,Accordion1,Accordion2,FisaMaster,Musette,Harmonica,Harmonium,ChoirAh,ChoirOh,ChoirUh,ChoirSy,Bouzouki,Kanoun,Oud,Cawala,Mizmar,Nay,SteelDrum,DrumKit1,DrumKit2,Banjo,Mandolin,Plectra,Harp 1,Harp 2'),
];
const WAH = ['Offset', 'Range', 'Resonance'], PEDAL = ['Pedal', 'Range', 'Resonance'], LFO = ['Speed', 'Range', 'Offset'], PAN = ['Speed', 'Depth', 'Pan'], EQ = ['Low', 'Mid', 'High'], COMP = ['Threshold', 'Ratio', 'Envelope'], DRIVE = ['Gain', 'Low-pass', 'High-pass'], AMP = ['Drive', 'Bass', 'Treble'];
const WIDE = ['Speed', 'Depth', 'Width'], FBK = ['Speed', 'Depth', 'Feedback'], COLOR = ['Speed', 'Depth', 'Color'], VIB = ['Speed', 'Depth', 'Filter'];
/** Effect types in the order of a program: [name, controller value, names of the three controls]. */
export const FX_A = [['Off', 0, []], ['Distortion', 48, DRIVE], ['Overdrive', 49, DRIVE], ['Auto wah', 56, WAH], ['Pedal wah', 57, PEDAL], ['LFO wah', 58, LFO], ['Auto pan', 33, PAN], ['Tremolo', 32, PAN], ['Vibrato', 80, VIB], ['Equalizer', 64, EQ], ['Compressor', 88, COMP], ['Warm drive', 50, DRIVE], ['Amp JCM', 96, AMP], ['Amp Twin', 97, AMP], ['Amp Combo', 98, AMP]];
export const FX_B = [['Off', 0, []], ['Chorus 1', 8, WIDE], ['Chorus 2', 9, WIDE], ['Flanger 1', 16, WIDE], ['Flanger 2', 17, WIDE], ['Phaser 100', 24, FBK], ['Phaser 90', 25, FBK], ['Phaser HMX', 26, FBK], ['Phaser Pad', 27, FBK], ['Rotary', 40, ['Speed', 'AM / Feedback', 'Pan']], ['Auto wah', 56, WAH], ['Pedal wah', 57, PEDAL], ['LFO wah', 58, LFO], ['Auto pan', 33, PAN], ['Tremolo', 32, PAN], ['Vibrato', 80, VIB], ['Equalizer', 64, EQ], ['Compressor', 88, COMP], ['Chorale', 104, COLOR], ['Symphonic', 105, COLOR], ['Amp JCM', 96, AMP], ['Amp Twin', 97, AMP], ['Amp Combo', 98, AMP]];
export const DELAYS = ['Off', 'Delay 1', 'Ping pong'], REVERBS = ['Off', 'Room 1', 'Room 2', 'Hall 1', 'Hall 2', 'Cathedral 1', 'Cathedral 2', 'Plate 1', 'Plate 2', 'Spring 1', 'Spring 2'];
/** Controllers that a pedal, a stick, aftertouch or a knob can send, in the order of the unit. */
const run = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const CCS = [...run(1, 5), ...run(8, 63), 65, ...run(68, 95), ...run(102, 119)];
const CC_NAMES = { 1: 'Modulation', 2: 'Breath', 4: 'Foot', 5: 'Portamento time', 8: 'Balance', 10: 'Pan', 11: 'Expression', 65: 'Portamento', 68: 'Legato', 69: 'Hold 2', 71: 'Resonance', 72: 'Release', 73: 'Attack', 74: 'Cutoff', 75: 'Decay', 76: 'Vibrato rate', 77: 'Vibrato depth', 78: 'Vibrato delay', 84: 'Portamento control', 91: 'Reverb', 92: 'Tremolo', 93: 'Chorus', 94: 'Detune', 95: 'Phaser' };
const CC_LIST = CCS.map((c) => (CC_NAMES[c] ? `CC ${c} ${CC_NAMES[c]}` : `CC ${c}`)), FX_TO = ['FX A amount', 'FX A control 1', 'FX A control 2', 'FX A control 3', 'FX B amount', 'FX B control 1', 'FX B control 2', 'FX B control 3'];
export const KNOB = ['Off', ...CC_LIST], STICK1 = ['As global', 'Off', 'Pitch bend', 'Modulation'], STICK2 = ['As global', 'Off', 'Modulation', ...FX_TO, ...CC_LIST];
export const TOUCH = ['As global', 'Off', 'On', 'Modulation', 'Pitch up', 'Pitch down', ...FX_TO, ...CC_LIST], PEDALS = ['As global', 'Off', 'Sostenuto', 'Soft', 'Damper', 'Expression', 'Volume', ...FX_TO, ...CC_LIST];
/** Delay time: a tempo and a note value. */
const step = (a, b, s) => Array.from({ length: (b - a) / s + 1 }, (_, i) => a + i * s);
export const TIMES = [
  ...[...step(45, 50, 1), ...step(52, 90, 2), ...step(91, 130, 1), ...step(132, 160, 2)].map((b) => `${b} BPM 1/4`),
  ...[82, 83, 85, 86, 88, 89, 90, 93, 95, 97, 99, 100, 103, 105, 107, 109, 110, 113, 115, 117, 119, 120, 140, 160].map((b) => `${b} BPM 1/8`),
  ...[90, 100, 109, 119, 130, 138, 148, 158, 168, 177, 187, 197, 207, 216, 226, 236, 246, 255, 265, 275, 285, 292, 300].map((b) => `${b} BPM 1/16`),
];
