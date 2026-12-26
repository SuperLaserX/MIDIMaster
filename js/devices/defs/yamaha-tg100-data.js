// Yamaha TG100 (VER=1.10): names and lists, as the unit's display shows them or its sound memory gives them (no voice values).
// docs/devices/yamaha-tg100.md.

/** The 192 preset voices in the order of the unit's memory; 1-128 are the General MIDI voices. */
export const PRESETS = [
  'GrandPno/BritePno/El.Grand/HnkyTonk/ElPiano1/ElPiano2/Harpsich/Clavinet/Celesta/Glocken/MusicBox/Vibes/Marimba/Xylophon/TubulBel/Dulcimer',
  'DrawOrgn/PercOrgn/RockOrgn/ChrcOrgn/ReedOrgn/Acordion/Harmnica/TangoAcd/NylonGtr/SteelGtr/Jazz Gtr/CleanGtr/Mute Gtr/Ovrdrive/Distortd/Harmnics',
  'WoodBass/FngrBass/PickBass/Fretless/SlapBas1/SlapBas2/SynBass1/SynBass2/Violin/Viola/Cello/Contra/TremStrg/Pizzicto/Harp/Timpani',
  'Ensmble1/Ensmble2/SynStrg1/SynStrg2/AahChoir/OohChoir/SynChoir/Orch Hit/Trumpet/Trombone/Tuba/MuteTrum/FrenchHr/BrasSect/SynBras1/SynBras2',
  'SprnoSax/Alto Sax/TenorSax/Bari Sax/Oboe/EnglHorn/Bassoon/Clarinet/Piccolo/Flute/Recorder/PanFlute/Bottle/Shakhchi/Whistle/Ocarina',
  'SquareLd/Saw   Ld/CaliopLd/Chiff Ld/CharanLd/Voice Ld/Fifth Ld/Bass &Ld/NewAgePd/Warm  Pd/PolySyPd/Choir Pd/Bowed Pd/Metal Pd/Halo  Pd/Sweep Pd',
  'Rain/SoundTrk/Crystal/Atmosphr/Bright/Goblin/Echoes/SciFi/Sitar/Banjo/Shamisen/Koto/Kalimba/Bagpipe/Fiddle/Shanai',
  'TnklBell/Agogo/Stl Drum/WoodBlok/TaikoDrm/MelodTom/SynthTom/RevCymbl/FretNoiz/BrthNoiz/Seashore/Tweet/Telphone/Helicptr/Applause/Gunshot',
  'SynHarmo/SynWarm/SynFunny/SynEcho1/SynOboe/SynEcho2/SynSolo/SynRdOrg/SynBell/MalletSy/MaletWin/Sho/Breathy/DeepSnar/Syn Tom2/TaikoRim',
  'Cymbal/Castanet/Triangle/Bird/Jam/EfctWatr/EfctJngl/SteelGt2/Mute Gt2/Mute Gt3/SlapBas3/SlapBas4/SlapBas5/SlapBas6/SlapBas7/SlapBas8',
  'SlapBas9/FngrBas2/PickBas2/AahChor2/AahChor3/AahChor4/Ensmble3/PrcOrgn2/BrasSec2/ElPno DX/SynPiano/Celesta2/Clavnova/JazzOrgn/CombOrgn/PipeOrgn',
  'SlpBas10/BrasSec3/PopBrass/SynBras3/Sax 1/Sax 2/SynCrstl/Syn Wood/Ensmble4/SynStrg3/SynChor2/Flute 2/GrndPno2/BritePn2/Timpani2/Hvy Bass',
].join('/').split('/');

/** The voices of the bank Disk Orchestra by program (index into PRESETS; empty: no voice there). */
export const DO_VOICES = '61,56,60,180,71,68,73,21,184,40,175,173,188,169,6,171,11,12,7,9,179,,182,190,24,26,27,104,32,33,176,39,,,,,,,,,59,22,52,174,183,185,186,189,188,3,4,2,170,25,27,105,45,46,114,,61,73,48,52,175,173,179,180,172,27,28,32,26,178,49,40,19,181,191,187,70,,173'.split(',').map((x) => (x === '' ? null : Number(x)));
/** The voices of the bank C/M by program. */
export const CM_VOICES = '0,1,5,2,2,5,4,3,16,17,17,18,19,20,19,21,6,6,6,7,7,7,8,8,62,63,62,63,38,39,38,39,88,128,91,92,97,99,129,130,131,96,132,133,134,135,136,80,48,49,50,45,40,41,42,42,43,46,46,24,25,26,27,104,32,32,33,34,36,37,35,35,73,73,72,72,74,75,64,65,66,67,71,71,68,69,70,22,56,56,57,57,60,60,58,61,61,11,11,137,138,9,14,13,12,107,139,77,78,78,76,140,47,117,141,118,142,116,143,144,145,146,55,124,147,148,149,150'.split(',').map(Number);

/** Waves by the preset voice that plays them: alone, or '+' as one of its two elements (the unit has no names for waves). */
export const WAVES = [
  '/GrandPno/BritePno/+HnkyTonk/ElPno DX/+El.Grand/Harpsich/Clavinet/Celesta/Glocken/Vibes/Marimba/Xylophon/TubulBel/+Dulcimer/+Dulcimer',
  'DrawOrgn/PercOrgn/RockOrgn/ChrcOrgn/ReedOrgn/+Acordion/Harmnica/NylonGtr/SteelGtr/Jazz Gtr/CleanGtr/Mute Gtr/Ovrdrive/Distortd/Harmnics/WoodBass',
  'FngrBass/PickBass/Fretless/SlapBas1/SlapBas2/SynBass1/SynBass2/Violin/Viola/Cello/Contra/Pizzicto/Harp/Timpani/TremStrg/+SynStrg1',
  '+SynStrg2/AahChoir/OohChoir/SynChoir/Orch Hit/Trumpet/Trombone/Tuba/MuteTrum/FrenchHr/BrasSect/+SynBras1/+SynBras1/+SynBras2/SprnoSax/Alto Sax',
  'TenorSax/Bari Sax/Oboe/EnglHorn/Bassoon/Clarinet/Piccolo/Flute/Recorder/PanFlute/BrthNoiz/+Shakhchi/Whistle/+Shakhchi/+SquareLd/+Saw   Ld',
  '+Chiff Ld/+SynEcho2/+SynHarmo/+SynStrg1/+NewAgePd/+Voice Ld/Ensmble1/+NewAgePd/+Warm  Pd//+Warm  Pd//+Metal Pd/+SciFi/+Rain/+EfctJngl',
  '+EfctWatr///Mute Gt3/+Chiff Ld/Sitar/Banjo/Shamisen/Koto/Kalimba/+Bagpipe/+Bagpipe/Shanai/Agogo/WoodBlok/TaikoDrm',
  'MelodTom/SynthTom/RevCymbl/FretNoiz/+Seashore/+Seashore/+Goblin/Telphone/+Helicptr/+Helicptr/+Applause/Gunshot/PopBrass//+SynHarmo/',
  'MalletSy/Sho/DeepSnar/Cymbal/+Jam/+EfctJngl/Syn Tom2/+EfctWatr/Castanet/Triangle/Bird/TaikoRim',
].join('/').split('/');

/** Which notes have an instrument, by the kit's program. */
export const KIT_NOTES = { 0: '29-82 85-87', 48: '27-82 85-87', 125: '30 32 34-73 75-82', 126: '27-70 73-75 78 84-98', 127: '35-51 54 56 60-73 75' };
