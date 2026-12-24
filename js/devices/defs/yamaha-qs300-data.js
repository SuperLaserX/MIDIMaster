// Yamaha QS300: names, value texts and kit tables. Generated from its operating system 01.05 in the project's H8/300H emulator:
// its voice, kit and effect pages and its answers (re/yamaha/qy/qsemu/gendata.mjs). Do not edit by hand.
// The effect types with their parameters, the value lists, the voices of bank 0, the SFX voices and the instrument names of most
// kits are the QY700's (compared one by one).
import * as Q from './yamaha-qy700-data.js';

export { TEXTS, EFFECTS, LIST, VOICES, SFX_VOICES, DRUM_NOTES } from './yamaha-qy700-data.js';

/** Voices of the other banks (bank LSB: "program:name"); a program that is not listed plays the voice of bank 0. */
export const BANKS = {
  1: "0:GrndPnoK|1:BritPnoK|2:ElGrPnoK|3:HnkyTnkK|4:El.Pno1K|5:El.Pno2K|6:Harpsi.K|7:Clavi. K|11:VibesK|12:MarimbaK",
  3: "48:S.Strngs|49:S.SlwStr|52:S.Choir",
  6: "39:MelloSB1|60:FrHrSolo|80:Square 2|81:Saw 2",
  8: "40:SlowVln|44:SlwTrStr|48:SlowStr|49:LegatoSt|80:LMSquare|81:ThickSaw|102:EchoPad2",
  12: "39:Seq Bass|62:QuackBr|98:SynDrCmp",
  14: "98:Popcorn|102:Echo Pan",
  16: "24:NylonGt2|25:SteelGt2|52:Ch.Aahs2|56:Trumpet2|58:Tuba 2|87:Big&Low|89:ThickPad",
  17: "56:BriteTrp|89:Soft Pad",
  18: "0:MelloGrP|4:MelloEP1|26:MelloGtr|33:FingrDrk|38:SynBa1Dk|39:ClkSynBa|57:Trmbone2|63:Soft Brs|80:Hollow|81:DynaSaw|89:SinePad|98:TinyBell|99:WarmAtms",
  19: "39:SynBa2Dk|80:Shmoog|81:DigiSaw|99:HollwRls",
  20: "38:FastResB|62:RezSynBr|81:Big Lead|95:Shwimmer",
  24: "17:70sPcOr1|38:AcidBass|48:ArcoStr|62:PolyBrss|81:HeavySyn|85:SynthAah",
  25: "6:Harpsi.2|24:NylonGt3|81:WaspySyn",
  27: "7:ClaviWah|33:FlangeBa|36:ResoSlap|50:ResoStr|62:SynBras3|95:Converge|97:Prologue",
  28: "34:MutePkBa|105:MuteBnjo",
  32: "2:Det.CP80|4:Chor.EP1|5:Chor.EP2|16:DetDrwOr|17:DetPrcOr|19:ChurOrg3|21:AccordIt|22:Harmo 2|26:JazzAmp|27:ChorusGt|35:Fretles2|36:PunchThm|39:SmthBa 2|52:MelChoir|56:WarmTrp|60:FrHorn2|62:JumpBrss|104:DetSitar",
  33: "5:DX Hard|16:60sDrOr1|17:LiteOrg|35:Fretles3",
  34: "5:DXLegend|16:60sDrOr2|35:Fretles4",
  35: "6:Harpsi.3|15:Dulcimr2|16:70sDrOr1|19:ChurOrg2|25:12StrGtr|38:Clv Bass|48:60sStrng|55:OrchHit2|61:Tp&TbSec|86:Big Five|98:RndGlock|104:Sitar 2",
  36: "16:DrawOrg2",
  37: "16:60sDrOr3|17:PercOrg2|60:HornOrch",
  38: "16:EvenBar",
  39: "",
  40: "0:PianoStr|2:ElGrPno1|4:HardEl.P|5:DX Phase|16:16+2\"2/3|19:NotreDam|20:Puff Org|25:Nyln&Stl|28:FunkGtr1|30:FeedbkGt|32:JazzRthm|33:Ba&DstEG|38:TeknoBa|39:ModulrBa|44:Susp Str|46:YangChin|48:Orchestr|49:Warm Str|52:ChoirStr|54:SynVox2|61:BrssSec2|63:SynBras4|65:Sax Sect|66:BrthTnSx|81:PulseSaw|98:GlockChi|99:NylonEP",
  41: "0:Dream|2:ElGrPno2|5:DX+Analg|25:Stl&Body|28:MuteStlG|30:FeedbGt2|39:DX Bass|48:Orchstr2|49:Kingdom|54:Choral|61:HiBrass|63:ChorBrss|66:SoftTenr|81:Dr. Lead|98:ClearBel",
  42: "5:DXKotoEP|48:TremOrch|61:MelloBrs|98:ChorBell",
  43: "24:VelGtHrm|28:FunkGtr2|29:Gt.Pinch|33:FngrSlap|37:VeloSlap|65:HyprAlto",
  45: "4:VX El.P1|5:VX El.P2|11:HardVibe|28:Jazz Man|32:VXUprght|33:FngBass2|48:VeloStr|62:AnaVelBr|63:VelBras2|81:VeloLead|96:ClaviPad",
  64: "4:60sEl.P|7:PulseClv|10:Orgel|12:SineMrmb|16:Organ Ba|18:RotaryOr|19:OrgFlute|23:TngoAcd2|38:Oscar|39:X WireBa|49:70s Str|50:SynStr4|54:AnaVoice|55:Impact|62:AnaBrss1|63:AnaBrss2|66:TnrSax 2|80:Mellow|83:Rubby|84:DistLead|85:VoxLead|87:Fat&Prky|88:Fantasy2|89:Horn Pad|90:PolyPd80|91:Heaven2|92:Glacier|93:Tine Pad|95:PolarPad|96:HrmoRain|97:Ancestrl|98:SynMalet|99:NylnHarp|100:FantaBel|101:GobSyn|102:EchoBell|103:Starz|111:Shanai2|117:Mel Tom2|118:Ana Tom",
  65: "7:PierceCl|16:70sDrOr2|18:SloRotar|19:TrmOrgFl|31:GtFeedbk|33:ModAlem|38:SqrBass|49:Str Ens3|50:SS Str|80:SoloSine|82:Pure Pad|84:WireLead|87:SoftWurl|89:RotarStr|90:ClickPad|92:GlassPad|93:Pan Pad|96:AfrcnWnd|98:SftCryst|99:Harp Vox|101:50sSciFi|102:Big Pan|117:Real Tom|118:ElecPerc",
  66: "16:CheezOrg|18:FstRotar|31:GtrHrmo2|38:RubberBa|80:SineLead|90:Ana Pad|91:Itopia|95:Celstial|96:Caribean|98:LoudGlok|99:AtmosPad|101:Ring Pad|102:SynPiano|117:Rock Tom",
  67: "16:DrawOrg3|90:SquarPad|91:CC Pad|98:XmasBell|99:Planet|101:Ritual|102:Creation",
  68: "98:VibeBell|101:ToHeaven|102:Stardust",
  69: "98:DigiBell|102:Reso Pan",
  70: "98:AirBells|101:Night",
  71: "98:BellHarp|101:Glisten",
  72: "98:Gamelmba",
  96: "14:ChrchBel|15:Cimbalom|24:Ukulele|25:Mandolin|35:SynFretl|38:Hammer|81:Seq Ana|100:Smokey|101:BelChoir|104:Tambra|105:Rabab|107:T. Koto|111:Pungi|112:Bonang|115:Castanet|116:Gr.Cassa",
  97: "12:Balafon2|14:Carillon|15:Santur|35:Smooth|104:Tamboura|105:Gopichnt|107:Kanoon|111:Hichriki|112:Gender|114:GlasPerc",
  98: "12:Log Drum|105:Oud|112:Gamelan|114:ThaiBell",
  99: "112:S.Gamlan",
  100: "112:Rama Cym",
  101: "112:AsianBel",
};
export const DRUM_KITS = { 0: 'Standard', 1: 'Standrd2', 8: 'Room', 16: 'Rock', 24: 'Elctrnic', 25: 'Analog', 32: 'Jazz', 40: 'Brush', 48: 'Classic' };
export const SFX_KITS = { 0: 'SFX 1', 1: 'SFX 2' };
/** Instrument names of a kit where the QS300 has its own. */
export const KIT_NOTES = { ...Q.KIT_NOTES,
  '127/1': "29:Snare Roll 2|31:Snare L2|34:Open RimSht2|35:Bass Drum M2|36:Bass Drum H2|38:Snare M2|40:Snare H2",
  '127/8': "38:Snare Room L|40:Snare Room H|41:Room Tom 1|43:Room Tom 2|45:Room Tom 3|47:Room Tom 4|48:Room Tom 5|50:Room Tom 6",
  '127/16': "31:SD Rock L|33:Bass Drum M|35:Bass Drum H3|36:BD Rock|38:SD Rock|40:SD Rock Rim|41:Rock Tom 1|43:Rock Tom 2|45:Rock Tom 3|47:Rock Tom 4|48:Rock Tom 5|50:Rock Tom 6",
  '127/40': "31:Brush Slap L|36:BD Soft|38:Brush Slap|40:Brush Tap|41:Brush Tom 1|43:Brush Tom 2|45:Brush Tom 3|47:Brush Tom 4|48:Brush Tom 5|50:Brush Tom 6",
  '126/1': "36:Dial Tone|37:DoorCreaking|38:Door Slam|39:Scratch|40:Scratch 2|41:Windchime|42:TelphonRing2|52:Engine Start|53:Tire Screech|54:Car Passing|55:Crash|56:Siren|57:Train|58:Jetplane|59:Starship|60:Burst Noise|61:Coaster|62:SbMarine|68:Laughing|69:Screaming|70:Punch|71:Heartbeat|72:Footsteps|84:Machine Gun|85:Laser Gun|86:Explosion|87:FireWork",
};
export const KIT_ROWS = [...Q.KIT_ROWS, "40407f00404000000001014040404040"];
export const KIT_SETUPS = { ...Q.KIT_SETUPS,
  '127/1': "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 7 19 7 20 21 22 7 23 24 25 26 27 28 29 30 10 31 32 33 34 35 36 37 7 38 3 39 40 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  '127/48': "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 7 19 7 21 21 22 118 23 118 107 26 108 28 109 30 7 110 24 33 119 35 36 37 7 38 3 39 120 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  '126/0': "122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 121 121 122 121 122 122 122 122 122 122 122 122 122 122 122 122 121 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 121 121 121 121 121 121 122 122 122 122 122 122 122 122 122 122 121 121 121 122 122 122 121 121",
  '126/1': "122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 122 121 121 121 121 121 121 121 122 122 122 122 122 122 122 122 122 121 121 121 121 121 121 121 121 121 121 121 122 122 122 122 122 121 121 121 121 121 121 122 122 122 122 122 122 122 122 122 122 121 121 121 121 122 122 122 122",
};
/** The preset voices 1-128 (bank 63/0), with the two letters of their category. */
export const PRESETS = "Pd CrystaLake|Pd Floyd|Pd CosmicRays|Pd SoliPhase|Pd BigBellPad|Pd SpaceGlass|Pd Blue Water|Ba CS 01|Ba Punch Bass|Ba Solid|Ba Black|Ba Black2|Ba Super Bass|Ba Brut Bass|Ba Sub Bass|Ba FormantBas|Ba Sine|Ba Mogue|Ba Kick Bass|Ba Fng&Slap|Ba MellowWood|Fx AutumnWind|Fx MotherErth|Fx Moonraker|Fx Mariana|Fx Jewel Box|Fx SprinMorni|Fx FeatherVce|Fx Mont Blanc|Fx Reso Drone|Fx Coral|Fx JungleRoad|Dr 909 Kit|Pc SubTformer|Br PowerSyn|Br Matrix|Br Hit It|Br Tekk Brass|Br P5Brass-AT|Br Majesty|Br Sir|Br 40th Brass|Br Brass Fall|Br Four|Br Orch ff|Br StabSectAT|Se House Hit1|Se House Hit2|Se Major Hit|Se Tekk Hit|Se Rez Set1|Se Rez Set2|Se Rez Set3|Se Das Boot|Se BeadsChoir|Se Choir Wind|Se Tape Spin|Se Horror|Se Harbour|Se Factory|Se Nightmare|Se Harp Minor|Or DanceOrgan|Or Beat Org|Or Glassy|Or Purple|Or Fest Hall|Or Steyrisch|Ld Acid Saw|Ld Dirty|Ld Chrystal|Ld Bottlead|Ld MgSolo-AT|Ld Feed Lead|Ld Delylah|Ld Mr. Duke|Ld Rave Hook|Ld Mega Hook|Ld Fluty|Ld Sync It!|Ld Tekk Line|Sc Reso Comp|Sc Power Comp|Sc SeqQoir-MW|Sc Noise Vox|Sc Tekk Chord|Sc Pulse Stab|Sc Acid Pulse|Sc Saw Stab1|Sc Saw Stab2|En Vel Choir|En Cathedral|En Gregorian|Pf Dance Pno1|Pf Jazzy Pno|Pf Romantic|Pf DXorigin|Pf IceDX|Pf Suitcase|Pf Condenser|Pf Celesta EP|Pf Wah Clavi|Gt Vai|Gt Steve|Gt Grunge|Gt Feedback|Gt Dimension|Gt Velo Strat|Gt 12Martin|St Legato|St Arco|St BackStrngs|St Quartet|St Marcato|Cp Wedding|Et Afro Drum|Co Emperor|Co Kama Sutra|Co Bahama|Co Foster|Co AnalgSplit|Co Jazzy Club|Co SectnSplit|Co Wood Sect|Co Rock Set|Co Big Band|Co Symphony|Co CandleLite".split('|');
/** Waves by group: [group, "value:name|..."]. */
export const WAVES = [
  ["Aco.Piano", "37:Grand|38:Brite|39:Honky"],
  ["Ele.Piano", "56:Roads|172:CP80|55:DX7"],
  ["Misc.Kbd", "79:Accordion|241:Bandoneon|80:Celesta|81:Clavi.|82:Harpsichrd"],
  ["ChromPerc", "105:Glocken|106:Marimba|107:SteelDrum|108:Timpani|109:TinkleBell|110:TublarBell|111:Vibes|112:Xylophone"],
  ["Aco.Organ", "86:Pipe|87:Reed"],
  ["Ele.Organ", "83:Drawbar 1|240:Drawbar 2|84:Percussive|85:Rock 1|237:Rock 2"],
  ["Aco.Guitar", "71:Nylon|72:Steel|190:12GtrUpper"],
  ["Ele.Guitar", "73:Jazz Gtr|74:Clean|75:Muted|76:Overdrive|183:OvrdriveLp|77:Distortion|78:Harmonics1|242:Harmonics2"],
  ["Aco.Bass", "46:Upright"],
  ["Ele.Bass", "40:Finger|41:Fretless|42:Picked|43:Slap 1|44:Slap 2|45:Thump"],
  ["Misc.Bass", "97:Bass 1|98:Bass 2"],
  ["BowedStrgs", "88:Violin|89:Viola|90:Cello|91:ContraBass"],
  ["OrchEnsmbl", "92:SectionEns|93:Pizzicato|180:StrngEnsLp|231:Ensemble"],
  ["Choir", "53:Aah|54:Ooh"],
  ["Aco.Brass", "47:Trumpet|48:MutedTrp|49:Trombone|50:Tuba|51:FrenchHorn|52:TrumpetEns"],
  ["Syn.Brass", "99:Brass"],
  ["Reed", "113:Bassoon|114:Clarinet|115:EnglshHorn|117:Oboe|120:SopranoSax|176:SprSaxAtk|121:AltoSax|177:AltoSaxAtk|184:TenorSax|123:BaritonSax|179:BariSaxAtk|182:BariSaxLp"],
  ["Pipe", "116:Flute|118:Piccolo|119:SprRecordr"],
  ["Ethnic", "57:Banjo|58:BagPipe|59:Dulcimer|60:Harmonica|61:Harp|62:Kalimba|63:Koto|64:Ocarina|66:Shakuhachi|67:Shamisen|69:Sho|70:Sitar|188:Shanai|243:PanFlute"],
  ["Percussive", "4:SideStick|5:Snare 1|6:Snare 2|7:Snare 3|8:Snare 4|9:Snare 5|10:Snare 6|11:SnareBrush|12:Tom 1|13:Tom 2|14:Tom 3|15:Tom 4|16:Tom 5|17:Tom 6|18:Kick 1|19:Kick 2|20:Kick 3|21:Kick 4|22:GranCassa|23:Stick|24:Cymbal 1|25:Cymbal 2|26:Cymbal 3|27:Cymbal 4|29:LoopCymbal|32:Agogo|33:Castanet|34:WoodBlock|35:Taiko|36:Triangle"],
  ["MusicalSE", "128:BassSlap|138:GtrStroke|139:GtrFretNz|143:KeyPad|146:Metronome|148:OrchHit|163:WindChime|189:TublrBelLp|191:XylophonLp|245:Scratch"],
  ["NaturalSE", "124:Applause|125:Bird 1|126:Bird 2|127:Breath|129:Bubble|130:CarPass|131:CarCrash|132:CarStart|133:Dog|134:DoorSlam|135:DoorSqueak|136:FootStep|137:Gallop|140:Gun|141:Helicopter|142:HeartBeat|144:Laughing|145:MachineGun|149:Punch|150:Rain|151:Scream|152:Stream|153:Surf|154:TelDial|155:TelRing 1|162:TelRing 2|156:Thunder|157:TireSkid|158:Train|159:Wind"],
  ["OneCycleWv", "94:Square|95:Saw|195:Sine|196:Digi 1|197:Digi 2|198:Digi 3|199:Digi 4|200:Digi 5|201:Digi 6|202:Digi 7|203:Digi 8|204:Digi 9|205:Digi 10|206:Digi 11|207:Digi 12|208:Digi 13|209:Digi 14|210:Digi 15|211:Digi 16|212:Digi 17|213:Digi 19|214:Digi 20|215:Digi 21|216:Digi 22|217:Digi 23|218:Digi 24|219:Digi 25|220:Digi 26|221:Digi 27|222:Digi 28|223:Digi 29|224:Digi 30|225:Digi 31|226:Digi 32|228:Pulse 10|229:Pulse 25"],
  ["LongLoopWv", "102:Pad 1|227:Pad 2|230:Pad 3|236:Itopia"],
  ["Misc.Wave", "104:Mallet|147:Noise"],
  ["DrumSet", "1:Stndrd Kit"],
];
/** Texts of the effects' initial delay and of the KARAOKE delay time, values 0-127. */
export const INIT_DELAY = "0.1ms|1.7ms|3.2ms|4.8ms|6.4ms|8.0ms|9.5ms|11.1ms|12.7ms|14.3ms|15.8ms|17.4ms|19.0ms|20.6ms|22.1ms|23.7ms|25.3ms|26.9ms|28.4ms|30.0ms|31.6ms|33.2ms|34.7ms|36.3ms|37.9ms|39.5ms|41.0ms|42.6ms|44.2ms|45.7ms|47.3ms|48.9ms|50.5ms|52.0ms|53.6ms|55.2ms|56.8ms|58.3ms|59.9ms|61.5ms|63.1ms|64.6ms|66.2ms|67.8ms|69.4ms|70.9ms|72.5ms|74.1ms|75.7ms|77.2ms|78.8ms|80.4ms|81.9ms|83.5ms|85.1ms|86.7ms|88.2ms|89.8ms|91.4ms|93.0ms|94.5ms|96.1ms|97.7ms|99.3ms|100.8ms|102.4ms|104.0ms|105.6ms|107.1ms|108.7ms|110.3ms|111.9ms|113.4ms|115.0ms|116.6ms|118.2ms|119.7ms|121.3ms|122.9ms|124.4ms|126.0ms|127.6ms|129.2ms|130.7ms|132.3ms|133.9ms|135.5ms|137.0ms|138.6ms|140.2ms|141.8ms|143.3ms|144.9ms|146.5ms|148.1ms|149.6ms|151.2ms|152.8ms|154.4ms|155.9ms|157.5ms|159.1ms|160.6ms|162.2ms|163.8ms|165.4ms|166.9ms|168.5ms|170.1ms|171.7ms|173.2ms|174.8ms|176.4ms|178.0ms|179.5ms|181.1ms|182.7ms|184.3ms|185.8ms|187.4ms|189.0ms|190.6ms|192.1ms|193.7ms|195.3ms|196.9ms|198.4ms|200.0ms".split('|');
export const LONG_DELAY = "0.1ms|3.2ms|6.4ms|9.5ms|12.7ms|15.8ms|19.0ms|22.1ms|25.3ms|28.4ms|31.6ms|34.7ms|37.9ms|41.0ms|44.2ms|47.3ms|50.5ms|53.6ms|56.8ms|59.9ms|63.1ms|66.2ms|69.4ms|72.5ms|75.7ms|78.8ms|82.0ms|85.1ms|88.3ms|91.4ms|94.6ms|97.7ms|100.9ms|104.0ms|107.2ms|110.3ms|113.5ms|116.6ms|119.8ms|122.9ms|126.1ms|129.2ms|132.4ms|135.5ms|138.6ms|141.8ms|144.9ms|148.1ms|151.2ms|154.4ms|157.5ms|160.7ms|163.8ms|167.0ms|170.1ms|173.3ms|176.4ms|179.6ms|182.7ms|185.9ms|189.0ms|192.2ms|195.3ms|198.5ms|201.6ms|204.8ms|207.9ms|211.1ms|214.2ms|217.4ms|220.5ms|223.7ms|226.8ms|230.0ms|233.1ms|236.3ms|239.4ms|242.6ms|245.7ms|248.9ms|252.0ms|255.2ms|258.3ms|261.5ms|264.6ms|267.7ms|270.9ms|274.0ms|277.2ms|280.3ms|283.5ms|286.6ms|289.8ms|292.9ms|296.1ms|299.2ms|302.4ms|305.5ms|308.7ms|311.8ms|315.0ms|318.1ms|321.3ms|324.4ms|327.6ms|330.7ms|333.9ms|337.0ms|340.2ms|343.3ms|346.5ms|349.6ms|352.8ms|355.9ms|359.1ms|362.2ms|365.4ms|368.5ms|371.7ms|374.8ms|378.0ms|381.1ms|384.3ms|387.4ms|390.6ms|393.7ms|396.9ms|400.0ms".split('|');
