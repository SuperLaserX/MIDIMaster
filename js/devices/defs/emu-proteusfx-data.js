// E-mu Proteus FX: its two effects as the owner's manual lists them (numbers p. 115, settings p. 34-47), and the preset names of its
// lists (p. 88-91) for the demo unit.
//
// The order of an effect's settings is the one of the Proteus MPS manual (p. 140-141), a sister with the same effects: the FX manual
// says only that it is the order on the display. The Echo has other settings there, so its settings keep numbers here.
const signed = [-127, 127], wide = [0, 255];
const TIMES = ['L DelayTime', 'L Tap Level', 'R DelayTime', 'R Tap Level', 'Feedback'].map((n) => [n, wide]), CROSS = [2, 3, 0, 1, 4].map((i) => TIMES[i]);
const SWEEP = [['LFO Rate', wide], ['LFO Depth', wide], ['Min Delay', wide], ['Feedback', signed]], PHASE = SWEEP.map((x, i) => (i === 2 ? ['Min Freq', wide] : x));
const reverb = (lo, hi) => [['Decay Time', [lo, hi]]], AMBIENCE = [['Ambience', [0, 100]]];
const ECHO = Array.from({ length: 6 }, (_, i) => [`Setting ${i + 1}`, wide, 'L and R DelayTime, L and R Tap Level, Feedback, HF Damping: the manual does not give their order']);
/** [number, name, [[setting, [from, to], help]]] */
export const EFFECTS_A = [
  [0, 'No effect', []], [1, 'Room', reverb(50, 250)], [2, 'Warm Room', reverb(50, 250)], [3, 'Plate 1', reverb(80, 200)], [4, 'Plate 2', reverb(80, 250)], [5, 'Chamber 1', reverb(50, 200)], [6, 'Chamber 2', reverb(50, 200)],
  [7, 'Hall 1', reverb(100, 255)], [8, 'Hall 2', reverb(100, 255)], [18, 'Hall 3', reverb(100, 255)], [16, 'Small Room 1', reverb(10, 128)], [17, 'Small Room 2', reverb(10, 128)],
  [19, 'Early Refl 1', AMBIENCE], [20, 'Early Refl 2', AMBIENCE], [21, 'Early Refl 3', AMBIENCE], [22, 'Early Refl 4', AMBIENCE], [23, 'Rain', AMBIENCE], [24, 'Reverse ER', AMBIENCE], [25, 'Shimmer', AMBIENCE],
  [9, 'Delay', TIMES], [10, 'Cross Delay', CROSS], [11, 'Stereo Flange', SWEEP], [12, 'Stereo Chorus', SWEEP], [13, 'Phaser', PHASE], [15, 'Echo', ECHO],
];
const FILTERS = [['Input Filter', wide], ['Output Filter', wide]];
export const EFFECTS_B = [
  [128, 'No effect', []], [130, 'Stereo Flange', SWEEP], [131, 'Stereo Chorus', SWEEP], [133, 'Phaser', PHASE], [134, 'Delay', TIMES], [135, 'Cross Delay', CROSS],
  [132, 'Fuzz', [...FILTERS, ['Output Volume', wide]]], [138, 'Fuzz Lite', FILTERS], [129, 'Ring Modulate', []],
];
export const PRESETS = [
  'kbd:GrandPno|kbd:Heaven|kbd:TinePno|kbd:7ftGrand|kbd:ElGrand1|kbd:Roadz 1|kbd:Tine EP|kbd:Claved',
  'prc:Marimba|prc:Vibe>Mod|prc:TimbaMal|prc:Javanese|prc:Celeste|prc:Trinidad|prc:Carillon|prc:Glock',
  'org:VintgeB3|org:That B3|org:Be Vocal|org:Rock #2|org:3rd Perc|org:PureTone|org:Synthgan|org:Tarkus',
  'gtr:EcoStrat|gtr:ClenStrt|gtr:Acoustic|gtr:12String|gtr:CombPad|gtr:Funky|gtr:Mutes|gtr:Lazy G',
  'bas:Miracle|bas:& Harms|bas:Jazzer|bas:TurboSyn|bas:FlintRok|bas:FunkyPop|bas:Chorused|bas:Noser',
  'str:Viol Duo|str:BigViola|str:BigCello|str:Soloists|str:PizzViol|str:PizzCeli|str:8va Pizz|str:Quartet',
  'ens:Xpresive|ens:Orchstra|ens:Moody|ens:Symphony|ens:VoxHuman|ens:Str&Vox|ens:Choir|ens:OBString',
  'brs:HdTrumpt|brs:MutedTpt|brs:Trombone|brs:Fr Horns|brs:Section|brs:Full On|brs:VelFalls|brs:Layers',
  'red:SteroSax|red:G Sax|red:Bari Sax|red:Soprano|red:TwinMood|red:Eng Horn|red:DblSectn|red:Oboe',
  'pip:VerbFlut|pip:Whistle|pip:ButtrFlu|pip:Calliope|pip:Herble|pip:SynthVox|pip:Pizzillo|pip:Sakura',
  'led:BrasSolo|led:MeinSolo|led:SoloMini|led:Hollow|led:Venus NV|led:PortaMod|led:BuzzSolo|led:FuseHorn',
  'pad:Dark Syn|pad:Spiritu|pad:RoxyMuse|pad:Kryonite|pad:DeString|pad:CosmoMan|pad:Guidance|pad:Dynalog',
  'syn:Krystala|syn:Iron Man|syn:Flashbak|syn:Phantazi|syn:RingHard|syn:Zoundz|syn:Watering|syn:Glisando',
  'eth:JamSteel|eth:Kyoto|eth:Metalia|eth:KingCong|eth:Dulcimer|eth:Balinese|eth:Far East|eth:Sitari',
  'drm:RockKit1|drm:Wacky|drm:SteroKit|drm:SynthKit|drm:Snares|drm:Kicks|drm:Cymbals|drm:Tamborin',
  'sfx:Group #1|sfx:WildBoy|sfx:Infinite|sfx:LostSoul|sfx:Cyclotrn|sfx:Insects|sfx:Control|sfx:Fluterby',
  'kbd:BritePno|kbd:Dark Pno|kbd:PnoSyn|kbd:ElGrand2|kbd:Dramatic|kbd:MedElPno|kbd:Harpsicd|kbd:Pizziano',
  'prc:Islander|prc:OddVibes|prc:Tamblock|prc:Airimba|prc:Xylofony|prc:Submerge|prc:Maletoid|prc:CosmoBel',
  'org:DrawBarz|org:Mod>Lesl|org:Clickety|org:Chorus|org:TheOther|org:Smoothy|org:Reedy5th|org:Church',
  'gtr:El 12Str|gtr:& Winds|gtr:El Jazz|gtr:Baroque|gtr:Baritone|gtr:Pianotar|gtr:Harmonic|gtr:Feedback',
  'bas:Thunder|bas:El Viva|bas:Fretles1|bas:Slap #1|bas:BigBotm|bas:DarkRock|bas:Mystery|bas:Bad Boy',
  'str:Conductr|str:Diverti|str:Octaves|str:XpresPiz|str:PizzBass|str:PizVioln|str:Fr Cello|str:Vienna',
  'ens:Melotron|ens:The Hall|ens:Montovan|ens:Concerto|ens:Envious|ens:Crystal|ens:SloStrng|ens:Vostring',
  'brs:Sax/Tpt|brs:Big City|brs:Fox Hunt|brs:T.O.P.|brs:FullFall|brs:ThePops|brs:Crispy|brs:Syntho',
  'red:Alto Sax|red:5th Ave|red:NoVibObo|red:BariAlto|red:BasnEHrn|red:SecWinds|red:CombViol|red:ClarOboe',
  'pip:Piccolo|pip:Chiffer|pip:BrethFlt|pip:Ocarina|pip:Insprate|pip:PanFlut|pip:EcoFlut|pip:Duces Hi',
  'led:WynWoods|led:SoftSolo|led:Big Muff|led:Chiff|led:Mjr Solo|led:Buzzard|led:FrogFret|led:Reedy',
  'pad:Voices|pad:NewerAge|pad:Sweeper|pad:Warm Up|pad:Empyrean|pad:PolySyn|pad:Britenes|pad:Essence',
  'syn:echoist|syn:Mem Moog|syn:Blue Ice|syn:Atmos|syn:Mod Harp|syn:CyberGuy|syn:Intervl5|syn:Spheric',
  'syn:Preset|eth:Amnesia|eth:Shanai|eth:TikiRoom|eth:Lute|eth:AsiaReed|eth:JunglDrm|eth:Noh Way',
  'drm:EchoBeat|drm:Hip Kit|drm:Zip kit|drm:Da Beat|drm:909 Kit|drm:Syn Kit|drm:Latino|drm:WinChime',
  'sfx:Sub Rosa|sfx:Too Wyrd|sfx:Rockets|sfx:ByTheSea|sfx:Spacely|sfx:Forestry|sfx:Sputnik|sfx:Whales',
  'kbd:VryGrand|kbd:RoadHaus|kbd:DigPiano|kbd:Grandios|kbd:RoadzStr|kbd:Roadz 2|kbd:NoseClav|kbd:Clavinet',
  'prc:Mod Vibe|prc:Marimba2|prc:MusicBox|prc:Vibrafon|prc:Bellafon|prc:Blok Hed|prc:TubeBels|prc:Cylybels',
  'org:Cathedra|org:AnotherB|org:B Again|org:WarmTone|org:Notre|org:Accordia|org:MouthHrp|org:Obordian',
  'gtr:Guitaras|gtr:The Hero|gtr:AcStereo|gtr:Buckeroo|gtr:PalmMute|gtr:Swirly|gtr:Syn Mute|gtr:8va Pick',
  'bas:StonSlap|bas:Fretles2|bas:Syntheti|bas:Fretles3|bas:Super JX|bas:Slapper|bas:LosAngel|bas:Jupiter',
  'str:SoloViin|str:SoloViol|str:SoloCelo|str:CntraBas|str:Tremolo|str:PizzCmbo|str:OrchHarp|str:TimpCelo',
  'ens:Strings|ens:Quartet2|ens:SynStrng|ens:XtraSlow|ens:VoxSpred|ens:StrayVox|ens:Ominous|ens:OrchHit',
  'brs:Trumpet|brs:Big Band|brs:Tuba|brs:And Wind|brs:FrHorns2|brs:Tijuana|brs:Gilespie|brs:Layered',
  'red:Sax&Mute|red:DblReedz|red:TenorSax|red:PowerSax|red:SynthSax|red:Layered|red:Bassoon|red:BasClrnt',
  'pip:SynFlute|pip:Flauta|pip:8vaFlute|pip:BrethEco|pip:Bottle|pip:Flut/Vox|pip:Xpresivo|pip:Picolode',
  'led:Wissler|led:MoogSol1|led:New Ager|led:Medium|led:& Bass|led:Hornz|led:Xpresso|led:MoogSol2',
  'pad:AirStrng|pad:UpRite|pad:Vektor 4|pad:Cortext|pad:0 Gravty|pad:Coolness|pad:Grunge|pad:Mythical',
  'syn:Rain|syn:Cubic Z|syn:Phairest|syn:PiPaBend|syn:Nova|syn:Burma|syn:Wrinkles|syn:MoonWalk',
  'eth:Fiddle|eth:Kotoid|eth:EastPluk|eth:Sitarica|eth:Shamisen|eth:Koto|eth:SteelDrm|eth:Latimba',
  'drm:GM Drum|drm:LatinDrm|drm:RokKit2|drm:Rap Kit|drm:Taiko|drm:Tam Tam|drm:AstroTmp|drm:RevCymbl',
  'sfx:MetlVapr|sfx:WaleTale|sfx:RubSlap|sfx:YourHead|sfx:telefone|sfx:Spiritz|sfx:En Furno|sfx:Oh Heli',
  'kbd:IceHeven|kbd:PnoWinds|kbd:PnoForte|kbd:Pad/Pno|kbd:Big Comp|kbd:Pianorg|kbd:Wurli EP|kbd:Mute Pno',
  'prc:Equinox|prc:Waterway|prc:Disonant|prc:Of China|prc:Omens|prc:VibroPad|prc:Shining|prc:BelleAir',
  'org:ToTheBar|org:Tocatta7|org:5ths Bar|org:Kalimgan|org:Reedz|org:Doner|org:Fisamon|org:& Bass',
  'gtr:PlukFair|gtr:Warped|gtr:LapSteel|gtr:Combo12|gtr:Fingerz|gtr:Calm B4|gtr:AgntCoop|gtr:Xtopia',
  'bas:FatSynth|bas:Rouge|bas:Sick One|bas:RoundSyn|bas:Slapper2|bas:Mondoid|bas:Kisser|bas:Pulsar',
  'str:PizzSter|str:PizCntrl|str:Swell|str:DevDance|str:PwrCello|str:AhVienna|str:Fairlite|str:Thematic',
  'ens:Mixture1|ens:Legatto|ens:Mixture2|ens:PeaceOrc|ens:Chromax|ens:VoxWarpr|ens:StrGlide|ens:StrFalls',
  'brs:Sesh Tpt|brs:X-hibit|brs:Chi-Town|brs:Waterboy|brs:Bones|brs:Popster|brs:DXster|brs:& Voices',
  'red:Fusion|red:MythMakr|red:SaxonSun|red:Dead Sea|red:Spring|red:OBX Clar|red:Claraboe|red:Chamber',
  'pip:MuteFlut|pip:Magical|pip:CryOnMe|pip:VerblAtk|pip:Flutachi|pip:The Flew|pip:Bellwiss|pip:FluteVox',
  'led:Echo Tpt|led:Miles D|led:IsleyRok|led:5thsLead|led:Synister|led:SynSushi|led:OvrDrive|led:PipeSolo',
  'syn:LunaWind|syn:BrassVox|syn:DarkAges|syn:Mtalovox|syn:IceForst|syn:Mortale|syn:Terminus|lnk:#002&258',
  'lnk:#028|lnk:#060|lnk:#061|lnk:#111|lnk:#121&243|lnk:#130&387|lnk:#149|lnk:#164',
  'lnk:#181|lnk:#187|lnk:#189|lnk:#205|lnk:#206|lnk:#224|lnk:#239|lnk:#241',
  'lnk:#245|lnk:#295|lnk:#311|lnk:#319|lnk:#340|lnk:#367|lnk:#368|lnk:#368',
  'lnk:#368|lnk:#388|lnk:#403|lnk:#407|lnk:#421|lnk:#434&325|lnk:#470|lnk:#471',
].flatMap((l) => l.split('|'));
