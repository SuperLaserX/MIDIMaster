// Yamaha VL70-m: the names of its voices as its operating system (V1.11) shows them. Generated (re/yamaha/vl/gen70.mjs); the names
// only, no voice data. Do not edit by hand.

/** The banks Pr1 and Pr2: programs 1-128. */
export const PRESETS = [
  "Mad Tube|VintgLd|SpaceZoo|GuitHero|StoneHng|Whizzer|SimpleBa|ClavBass|SuperBas|New Slap|RockPigs|Igneous|50 / 50|Cybastrg|Wynth|BuzzSaw|ZubZub|Blue|OsciLead|SqrLead|Bigger|AnaSquid|SharpSyn|AnaWave|AnaWurl|Babalog|FngrBass|Upright|Fnground|Birdland|FlageoBs|DampBass|Fretles!|Frtles!2|ThumBass|RockBass|SmooBass|WarmBass|YamaBass|Box Bass|BassCab|FruitBas|AcidBas!|SqrBass!|PulsClav|MogueBas|BoppaBas|BuzzrBas|MuteHrBs|TekBass|TranzBas|Chamlion|ParaSynB|SteamBas|BooBass|WhelkBas|AtackSyn|Q.Klav|Sitar!|India|YamSteel|StungSt|Mu|Waterphn|DinoPerc|Formula|Jurassic|Devil|SpcHorse|Jason|Suedhead|Spanish|JazzGtr!|JazzyGtr|L7 Pluck|WetPluck|Comp Gtr|FunkyGtr|Thin Gtr|Carlos|Destiny|Gonzo|Grunge|Ossyncro|Talk Box|SyncLead|Old Mini|Fat Mini|Parlapho|SimpleSy|Choronic|SlitMinu|SynHarmo|Flaggoot|SynSkex|ResoSqr|WurliLd|FlatLead|PhilTur|ChalPuls|Pluck Ld|Brassyn|AcoSynLd|Moby|Digitrn|LyricOff|Rezzawi|Macro|Claribo|Binaphon|MokoPipe|AliBaba|Persinet|PicoPipe|Gertrude|Xynth|Duality|AltKwek|Softblow|AlbaPipe|Electrum|Edgeopho|BassCla!|WX Clari|WX Oboe|WX J Gtr|Shakuha!|LipClari",
  "Vento|Floboe|Sintax|Eastern|Trumpet!|SoprSax!|LiteAlto|Trmbone!|BtlFlute|Air Sax|TenrSax!|Coca|JetLpBow|Viol Inn|MuteCone|BrethBow|Trumpt!2|FluglHr!|Cornet|JzTrump|JzTrump2|Flumpet|WXTrumpt|MuteTp!|MuteTp!2|Melwbone|NerzoBr|Horn!|Horn!2|NuHorne|WX Horn|Tuba!|NuViolin|C Violin|BrtVioln|MuteViol|BrtViola|ViolOutt|Cello!|Eleanor|Nu Cello|Contrair|DoublBow|Piccolo!|Piccol!2|BowPicol|C Flute|C Flute2|JazFlute|OakFlute|BtlFlut2|RzdeFlt|Flutuen|Nz Flute|WX Shaku|Pan Pipe|PanPicol|Bamboo|Andean|Flurinet|SoftReed|Flurmod|Jhopali|Baroquen|SquealAT|NuSopSax|CvSopSx|SoprPipe|LiteSopr|AnaSoprn|NuAltSax|SweetAlt|AltoSax!|HarpAlto|HarpAlt2|GlassAlt|AcidSax|WackSax|NuTenrSx|MildTenr|Jazz Sax|TenorSub|BellMike|GlasTenr|FnkyTenr|OldTenor|BrtTenor|BariSax!|VoxoSaxo|Oboe!|Oboe!2|Noboe|OboeWhi|DblReedy|TripleRd|EngHorn!|Loboe|Bassoon!|Clarint!|LitePipe|HyperCla|Clarint2|IslePipe|Chanter|ThaiReed|Recordr!|Claricrd|SoftPipe|BowedSaw|Ocarina!|Lonely|Ophelia|Maysbe?|MizuHorn|PicoStrg|Sylophon|BowLead|Squeeze|MouthKey|AmpdHarp|CromHarp|WahUpHp|YamaBotl|Blowsoo|Brappo|Crumbon|Klarina|ReedWin",
].map((s) => s.split('|'));

/** Sound module VL-XG, bank 81/112: program:name (the others are silent). */
const VL112 = "21:Squeeze|22:MouthKey|24:Spanish|26:JazzGtr!|27:L7 Pluck|32:Upright|33:Fnground|34:FlageoBs|35:Fretles!|36:New Slap|38:AcidBas!|39:PulsClav|40:NuViolin|41:BrtViola|42:Cello!|43:Contrair|56:Trumpet!|57:Trmbone!|58:Tuba!|59:MuteTp!|60:Horn!|64:SoprSax!|65:AltoSax!|66:TenrSax!|67:BariSax!|68:Oboe!|69:EngHorn!|70:Bassoon!|71:Clarint!|72:Piccolo!|73:C Flute|74:Recordr!|75:Pan Pipe|76:YamaBotl|77:Shakuha!|78:BowedSaw|79:Ocarina!|80:50 / 50|81:Brassyn|82:Maysbe?|83:Grunge|84:MizuHorn|85:SoftReed|87:Chamlion|96:Mad Tube|97:StoneHng|98:Mu|99:Moby|100:Igneous|101:SquealAT|104:Sitar!|109:Chanter|110:JetLpBow|114:YamSteel|120:Jurassic|121:Formula|122:Waterphn|123:Devil|124:SpcHorse|125:DinoPerc|126:SpaceZoo|127:Jason";
/** Banks 81/113-119: the programs with a voice of their own; the others play the voice of bank 112. */
const VL_MORE = {
  113: "22:AmpdHarp|26:Carlos|27:WetPluck|33:Birdland|34:DampBass|35:Frtles!2|36:ThumBass|38:SqrBass!|39:MogueBas|40:Viol Inn|41:ViolOutt|42:Eleanor|43:DoublBow|56:Trumpt!2|57:Melwbone|59:MuteTp!2|60:Horn!2|64:CvSopSx|65:SweetAlt|66:MildTenr|67:VoxoSaxo|68:Oboe!2|69:Loboe|70:Flurinet|71:LitePipe|72:Piccol!2|73:C Flute2|74:Claricrd|75:PanPicol|76:Bamboo|80:ChalPuls|81:AcoSynLd|82:Air Sax|83:Ossyncro|84:Floboe|85:BrethBow|87:Old Mini|104:India|109:ThaiReed",
  114: "22:CromHarp|26:Destiny|40:C Violin|42:Nu Cello|56:FluglHr!|64:SoprPipe|65:LiteAlto|66:Jazz Sax|68:DblReedy|71:HyperCla|72:BowPicol|73:JazFlute|74:SoftPipe|76:Andean|80:Pluck Ld|81:VintgLd|82:Baroquen|83:Talk Box",
  115: "40:BrtVioln|56:Cornet|64:LiteSopr|65:HarpAlto|66:TenorSub|68:TripleRd|71:BassCla!|73:OakFlute|76:BtlFlute|82:LipClari",
  116: "40:MuteViol|65:HarpAlt2|66:BellMike|76:BtlFlut2",
  117: "65:GlassAlt|66:GlasTenr",
  118: "66:FnkyTenr",
  119: "66:OldTenor",
};
const pairs = (s) => new Map(s.split('|').map((x) => { const i = x.indexOf(':'); return [Number(x.slice(0, i)), x.slice(i + 1)]; }));
const base = pairs(VL112);
/** The voice names of a bank 81/lsb (112-119): 128, 'Silence' where it has none. */
export const XG_BANKS = new Map([112, ...Object.keys(VL_MORE).map(Number)].map((b) => { const own = b === 112 ? base : pairs(VL_MORE[b]); return [b, Array.from({ length: 128 }, (_, p) => own.get(p) ?? base.get(p) ?? 'Silence')]; }));
