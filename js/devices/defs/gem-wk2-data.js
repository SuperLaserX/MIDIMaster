// Generalmusic WK2 HD / WK2000 HD / WK1: names and tables (docs/devices/gem-wk2.md). Effect names and tables are from the operating system. The sound
// names are from the sound list of the WK2 manual: the ROM that holds them is in no file.
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const words = (s) => s.split(',');

const PAIRS = 'Piano1/PianoMk1,Piano2/PianoW2,Piano3/E.G.Piano1,HonkyTonk/DetPiano,E.Piano1/ThinRhodx,E.Piano2/E.Piano3,Harpsichor/Harpsich2,Clavinet/SynClav,Celesta/CelestaPlk,Glockenspl/GlockVibes,MusicBox/WineGls1,Vibraphone/Vibes2,Marimba/Marimba2,Xylophone/Xylophone2,TubularBel/SoftBell,Santur/BarChimes,'
  + "Organ1/16'1'Draw,Organ2/16'8'5'Drw,Organ3/SwOrgan,ChurchOrg1/Church2,ReedOrgan/PipeOrgan,Musette/Accord1,Harmonica/Blusette,Bandoneon/Cassotto,NylonGtr/SoloGtr,SteelGtr/12StrGtr,JazzGtr1/OctJzGtr,CleanGtr/ElGuitar1,MutedGtr/Muted2,Overdrive/WhaGtr1,DistGtr/FuzzGtr,HarmonxGtr/SlowHarmx,"
  + 'AcoustcBs1/AcoustcBs2,FingeredBs/Dyn.Fingrd,PickBass/Dyn.Bass2,Fretless/AcidBass1,SlapBass1/Dyn.Bass3,SlapBass2/WXBass,SynBass1/SynBass3,SynBass2/SynBass4,Violin/SlowViolin,Viola/BowedViola,Cello/SlowCello,Contrabass/BowedBass,TremoloStr/OctTremolo,Pizzicato/OctPizz,Harp/HarpDelay,Timpani/TimpaniEFX,'
  + 'Strings/StereoStrg,SlwStrings/StrgOrch,SynStrg1/SynStrg3,SynStrg2/SynStrg4,Choir/VoiceUuh,VoxOoh/VoiceAah,SynVox/SkatVoices,OrchHits/Rave,Trumpet/FlugelAttk,Trombone/Trombone3,Tuba/ShortTuba,MutedTrp1/MutedTrp2,FrenchHorn/Dyn.FrHorn,Brass/Brass2,SynBrass1/SynBras2,SynBrass2/SlowHorn,'
  + 'Soprano/Soprano2,SoftSax/SaxNoise,TenorSax/OctaveSax,BaritonSax/BaritDet,Oboe/OboeChiff,EnglisHorn/EngHorn2,Bassoon/Bassoon2,Clarinet/ClarSolo,Piccolo/HardFlute1,Flute/Dyn.Flute1,Recorder/HardFlute2,PanFlute/PanFlute2,BottleBlow/BottleNois,Shakuhachi/Shakupad,Whistle/Whistle1WX,Ocarina/OcarinaPan,'
  + 'SquareWave/Pulse1,SawWave/ObxFilter,SynCalliop/Azimut,ChiffLead/Chopper,Charang/Jump,SoloVox/FiltRes1,5thSawWave/Decay1,BassLead/Obx2,Fantasia/NewAge,WarmPad/Obx1,Polysynth/Fantasy2,SpaceVoice/VocBells,BowedGlass/Prophet1,MetalPad/Bright2,HaloPad/Slave,SweepPad/Machiner,'
  + 'IceRain/Noiseres,Soundtrack/MoonWind,Crystal/Wind,Atmosphere/Arp26000,Brightness/WithGas,Goblin/Resonance,EchoDrops/Synthex1,StarTheme/StarTheme2,Sitar/SitarDet,Banjo/BanjoOct,Shamisen/ShamSitar,Koto/Kanoun,Kalimba/ShrtKalimb,Bagpipe/BagpipeEns,Fiddle/Hukin,Shanai/BacktoWS,'
  + 'TinkleBell/Dk_Stand.1,Agogo/Dk_Room,SteelDrums/Dk_Power,Woodblock/Dk_Elect.,Taiko/Dk_House,Melo.Tom1/Dk_Jazz1,SynthDrum/Dk_Brush,ReverseCym/Dk_Orch,GtFretNois/Gtr.WhaWha,BreathNois/Zapp,Seashore/TickTack,Bird/Scratch1,Telephone1/Telephone2,Helicopter/SynPerc3,Applause/HeartBeat,GunShot/Explosion';
const THIRD = 'PickPiano,Pianoctave,E.G.Piano2,Western,E.Piano4,E.Piano5,Harpsich3,WowClav,ToyPiano,GlockChoir,MusicBell,SynVibes,Mallet,XyloTribal,Oohlalaa,Climbing,Organ1WX,JazzOrgan3,SynOrg1,Organ3WX,Organ4,Accord2,WestHarmon,OrganLfo,VocalGtr,SteelGtr1,Hawaiian,ChorusGtr,Dyn.Muted,5thOverdr,HeavyGt,HarmGtr3,'
  + 'AcousticBs3,Dyn.Bass1,PckBass2,Flanged,SlapSynBs,StopBass,TecknoBass,RaveBass2,ViolinOrch,ViolaPad,CelloEns,Staccato,Plectra,EchoPizz,Spacehar,Dyn.OrchHit,StrgGlock,St.SlwStrg,SynStrg5,Strings3,SlowUuh,SlowAah,Vocoder,Dyn.St.Hit,FlugelHorn,WowTromb2,WowTuba,Dyn.MtTrp,TotoHorns,BrassRips,SyntHorn,AttkHorn,'
  + 'SoprFilter,SoftFilt,TenFilter,BariFilter,OboeFilter,HornFilter,BassoonFlt,ClarFilter,HardFlt2,DynHiFlute,Bubbler,Dyn.Pan,Tube,ShakuVoice,Whistle3WX,OcarinaSyn,Pulse2,Lyle,SynLead1,Digital,SoundTrk,FiltRes2,Decay2,Obx3,PPG,AnlgPad,Fantasy3,Angels,Prophet2,Analogic,Atmosphere,Decay3,'
  + 'BigRoom,Slope,SynLead2,GlockAthm,PopUp,NoGravity,Synthex2,PowerBad,SynSitar,EthnicGtr,SynSham,TrpClarin,SaxTrumpt,BrassEns,FiddleBell,VoiceSpect,Dk_Stand.2,Dk_WS,Dk_Std.1WX,Dk_Dance,Dk_Techno,Dk_Jazz2,Dk_M1,Dk_SY77,GtrNoise,KeyClick,Drop,Water,Door,Clackson,PickScrape,Bomb';
const SIXTH = 'DetuneEP1,DetuneEP2,CpHarpsy,ChurcBel,DetnOrg1,DetnOrg2,ChurOrg2,ItAccord,Ukulele,12StGuit,Mandolin,HawGuitr,ChoGuitr,FnkGuitr,FbkGuitr,GuitarFb,S.Bass3,S.Bass4,Orchestr,S.Strng3,BrassTr2,S.Brass3,S.Brass4,TaisKoto,Castanet,ConcerBd,MeloTom2,808_Tom,GtCutNse,StrnSlap,Rain,Thunder,Wind,Stream,'
  + 'Bubble,Dog,Horse,Telephon,DoorCrak,Door,Scratch,WdChimes,CarEngin,Car Stop,Car Pass,CarCrash,Siren,Train,Jetplane,Starship,BurstNse,Laughing,Screamin,Punch,Heart Bt,FootStep,MachiGun,LaserGun,Explosin';
const pairs = PAIRS.split(',').map((p) => p.split('/'));
const drums = (list) => list.map((name, n) => [n, name]);

/** Bank number of the MIDI messages: [label, Map(program 0-127 -> name)]. */
export const BANKS = new Map([
  [0, { label: 'Bank 1', names: new Map(drums(pairs.map((p) => p[0]))) }],
  [1, { label: 'Bank 2', names: new Map(drums(pairs.map((p) => p[1]))) }],
  [2, { label: 'Bank 3', names: new Map(drums(words(THIRD))) }],
  [6, { label: 'Bank 4', names: new Map([...drums(words(SIXTH)), [112, 'DrumSFX']]) }],
]);
export const soundName = (bank, program) => BANKS.get(bank)?.names.get(program) ?? null;
export const isKit = (bank, program) => (bank === 6 ? program === 112 : bank > 0 && program >= 112 && program < 120);
/** Drum kits as bank * 128 + program: those the Drum track takes by MIDI. */
export const KITS = [1, 2, 6].flatMap((b) => [...BANKS.get(b).names].filter(([p]) => isKit(b, p) && !(b === 2 && p === 119)).map(([p, name]) => [b * 128 + p, name]));

/** The programs that put a kit on the Drum track, with bank number 0. The kits not in it: bank number 2 and their program (`shift` higher on the WK1 and the WK2000). */
const GS_KITS = { 240: 0, 241: 8, 242: 16, 243: 24, 244: 25, 245: 32, 246: 40, 247: 48, 368: 1, 371: 26, 880: 56 };
export const kitSelect = (kit, shift) => (GS_KITS[kit] !== undefined ? [0, GS_KITS[kit]] : kit >> 7 === 2 && (kit & 127) > 112 && (kit & 127) < 119 ? [2, (kit & 127) + shift] : null);

export const PARTS = ['Drum', 'Bass', 'Acc 1', 'Acc 2', 'Acc 3', 'Lower', 'Upper 2', 'Upper 1', 'Pads', ...upTo(7).map((i) => `Track ${i + 10}`)];

// ------------------------------------------------------------------ effects
/** Reverb types: name, controller value, the time a type starts with. */
export const REVERBS = words('Hall 1:0:10,Hall 2:1:14,Hall 3:2:13,Warm Hall:8:16,Long Hall:9:22,Concert:10:18,Chamber:16:17,Studio Room 1:32:4,Studio Room 2:40:4,Studio Room 3:41:7,Club Room 1:48:4,Club Room 2:56:6,Club Room 3:57:8,Vocal:64:10,Metal Vocal:65:8,Plate 1:72:9,Plate 2:73:8,Church:80:17,Mountains:88:22,Falling:89:23,Early 1:104:26,Early 2:105:8')
  .map((x) => { const [name, cc, time] = x.split(':'); return { name, cc: Number(cc), time: Number(time) }; });
/** Reverb time for step 0-15 (7: the type's own). */
export const reverbTime = (type, step) => Math.max(0, Math.min(type === 20 ? 127 : 31, (REVERBS[type]?.time ?? 0) + 2 * (step - 7 + (step > 9 ? 1 : 0))));

/**
 * Effect types: name, controller value, the first two settings: their names, what the type starts with, and where the 16 steps of a message lead: `at` step 8,
 * 4 (first) and 8 (second) a step, up to `top`. Past 127 the unit takes 0, so those steps are not offered.
 */
const FX = `Mono Delay 1:0:50:2:54:127:17:127,Mono Delay 2:1:90:8:94:127:15:127,Stereo Delay 1:8:100:32:104:127:17:127,Stereo Delay 2:9:125:20:129:127:18:127,Multitap Delay 1:16:40:35:44:127:16:127,Multitap Delay 2:17:125:50:129:127:14:127,Ping-pong:24:125:39:129:127:12:127,Panmix:25:30:16:34:30:45:127,
Chorus 1:32:2:100:6:30:16:127,Chorus 2:33:3:47:7:30:11:127,Ensemble 1:40:2:51:6:30:11:127,Ensemble 2:41:4:41:8:30:17:127,Phaser 1:48:2:82:6:30:96:99,Phaser 2:49:9:70:13:30:50:99,Flanger 1:56:3:72:7:30:62:99,Flanger 2:57:11:54:15:30:37:127,
Chorus Delay 1:36:5:93:9:30:37:127,Chorus Delay 2:37:18:120:22:30:26:127,Flanger Delay 1:60:3:29:7:30:78:125,Flanger Delay 2:61:3:75:7:30:78:125,Dubbing:28:124:24:128:127:16:127,Rotary:96:1:0:0:0:0:0`;
export const EFFECTS = words(FX.replace(/\n/g, '')).map((x) => { const [name, ...n] = x.split(':'), [cc, a, b, atA, topA, atB, topB] = n.map(Number); return { name, cc, start: [a, b], at: [atA, atB], top: [topA, topB] }; });
export const ROTARY = 21;
const LABELS = (type) => (type < 7 || type === 20 ? ['Delay', 'Feedback'] : type === 7 ? ['Mod. speed', 'Delay'] : type < 12 ? ['Mod. speed', 'Depth'] : type < 16 ? ['Mod. speed', 'Feedback'] : ['Mod. speed', 'Delay']);
export const effectLabel = (type, which) => LABELS(type)[which];
/** The value step 0-15 gives for the first (0) or second (1) setting; null: the unit would take 0 for it. */
export function effectValue(type, which, step) { const e = EFFECTS[type], raw = e.at[which] + (step - 8) * (which ? 8 : 4); return raw > 127 ? null : Math.max(0, Math.min(e.top[which], raw)); }
/** The steps worth offering: one for each value, none for what the unit takes as 0. */
const distinct = (valueOf) => { const seen = new Map(); for (const s of [8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15, 0]) { const v = valueOf(s); if (v !== null && !seen.has(v)) seen.set(v, s); } return [...seen].map(([value, step]) => ({ value, step })).sort((x, y) => x.value - y.value); };
/** The value the type starts with is one of them; when no step leads to it, its step is null: only choosing the type brings it. */
export const effectSteps = (type, which) => { const l = distinct((s) => effectValue(type, which, s)), value = EFFECTS[type].start[which]; return l.some((x) => x.value === value) ? l : [...l, { value, step: null }].sort((x, y) => x.value - y.value); };
export const reverbSteps = (type) => distinct((s) => reverbTime(type, s));
/** Place of the step nearest to a value. */
export const nearest = (steps, v) => steps.reduce((best, s, i) => (Math.abs(s.value - v) < Math.abs(steps[best].value - v) ? i : best), 0);

export const STYLE_GROUPS = words('8 Beat,16 Beat,Rock,Funk,Dance 1,Dance 2,Jazz,U.S. Trad,Trad 1,Trad 2,Latin 1,Latin 2');
export const STYLES = upTo(96).map((n) => `${STYLE_GROUPS[n >> 3]}, ${(n & 7) + 1}`);
