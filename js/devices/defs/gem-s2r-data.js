// Generalmusic S2 / S3 Turbo and S2R: names and value texts of their display, read from the operating system (docs/devices/gem-s2r.md).
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const words = (s) => s.split(',');

/** The unit's own sounds: a line a program (1 to 128), a name a variation (from 1; empty: none). "*" a kit, "~" the second kind of ROM sound. */
const SOUND_LINES = `
~GrandPiano,~Env_Piano



El_Piano_1,,,,~ElPiano_32,,~Syn_El_P2
,,,,,,~El_P_Glock
,~Harpsich_2,~Harpsich32
,,,,~Clav_Filt,~Clavinet32
Celesta,~CelestePlk,~Kocis
Glockenspl,~Attack,~Glockensp2
Music_Box,~Wine_Gls1,~Wine_Gls2
Vibraphone,Syn_Vibes,Vibes_2,~Vibes_3,~Vibes_4
Marimba,~Marimba_32
Xylophone,~Xylophon32
Tub_Bells,SharpBells,~HappyBells
Dulcimer,Barchimes,~Ooh_Lalaa,~DrunkChime
TheatreOrg,Organ_1,~Organ_2,Organ_3,Organ_4,Organ_5,Organ_6,~TheatOrg32
JazzOrgan1,JazzOrgan2,Syn_Organ,~JazzOrg_32
Rock_Organ,~RockOrg_32
Pipe_Org_1,Pipe_Org_2
Pipe_Org_3
Accordion,~Accord_32
Harmonica,~Toots
~Bandoneon,~Accordion2,~Musette
Nyl_Guitar,Vocal_Gtr,*Dyn_Gtr,Solo_A_Gtr,~EspaNoise,~Nyl_Gtr_32,~Spanish
Steel_Guit,12_St_Gtr,~SteelGtr32
Jazz_Gtr_1,Jazz_Gtr_2,Oct_Jz_Gtr,~Vangel_Gtr,~Syn_Guitar,~Jazz_Gtr_3,~George
Elect_Gtr,Chorus_Gtr,~Hawai_Gtr
Muted_Gtr1,Muted_Gtr2,*Dyn_M_Gtr,*MultiPluck,~FunkGtr_32,~Wha_Gtr1,~Wha_Gtr2
Overdr_Gtr,~Power_Gtr
Dist_Gtr
Harm_Gtr,~NewHarmGtr
Acous_Bass,~AcoBass_32,~NewAcoBass
Elect_Bass,*Dyn_Bass_1,~El_Bass_32
Pick_Bass,*Dyn_Bass_2,~PickBass_Q
Fretless_B,~Syn_Fretls
Slap_Bass1,*Dyn_Slap_B,~Stanley,~SlapB_32_1
Slap_Bass2,~Slap_B_2,~SlapB_32_2
Syn_Bass_1,Syn_Bass_2,Anl_Bass_1,Anl_Bass_2,~Anl_Bass_3,~OldSynBas1,~OldSynBas2,~FilterBass
Mooog_Bass,Syn_Bass_3,Syn_Bass_4,Syn_Bass_5,~FM_Bass_1,~FM_Bass_2,~Syn_Bass_6,~Syn_Bass_7,~Seq_Bass
~Violin
Viola
~Cello
Contrabass
TremoloStr
Pizz_Str
Harp
~Timpani,*Dyn_Orch
Strings_1,Str_Glockn,~Strings_32
Strings_2,Orch_Str
Synth_Str1,Synth_Str2
Synth_Str3,Synth_Str4
Choir,~Choir_32,~ChoirPitch
Voice_Oohs,~Lyricon00
SynthVoice,Anl_Voice,~Vocoder_1,~Vocoder_2
Symphony,Symph_Orch,~Reson_Orch
Trumpet,FlugelHorn,~Trp_Swell,~Trumpet_32,~FlugHorn32
Trombone,~TrombSwel1,~TrombSwel2,~Trombone32
Tuba
Muted_Trp1,Muted_Trp2,*Dyn_M_Trp,~MutedTrp32
FrenchHorn
Brass_1,Brass_Rips,Brass_Trp,Brass_2,Brass_3,Brass_4,~BrassNoise,~Brass_40th,~BrasSwell1,~BrasSwell2,~BrassRip32
Syn_Brass1,Syn_Horns,~New_Horns
~Tot_Horn_1,~Tot_Horn_2,~Slow_Horn,~Deep_Horn
SopranoSax,~SoprSax_32
Soft_Sax,~SoftSax_32
Tenor_Sax,~TenorSax32
Baritone_S,~BaritSax32
Oboe,~Oboe_32
Eng_Horn
Bassoon
Clarinet,~Clarinet32
Piccolo,~Piccolo_32
Flute,*Dyn_Flute,HardFlute1,HardFlute2,~Flute_32
Recorder
Panflute,~NewPanfl,*DynPanfl
~Bottle
Shakuhachi
Whistle_1,Whistle_2
Ocarina,~Ocarina_32
~Pulse_1,~Pulse_2,Pulse_05,Pulse_10,Pulse_15,Pulse_20,Pulse_25,Pulse_35,Pulse_40,Pulse_45,~Pulse_Harp,~Space_Harp,~Celestial,~Pulse_32
O_B_filter,Invasion,TriangleWv,Sinus,~SadJupiter,Anl_Brass1,Anl_Brass2,Anlg_Pan,Anlg_Synth,Synt_Res1,Waveaura,Analog_1,SyntSquare,Mooog_Wv,~Sinus_32,~MooXLoopX
Arp_260000,Azimut,Syn_Lead_1,Snd_Track1,Snd_Track2,~Snd_Track3,~Sawix1_CM,~Old_Lead,~Soft_Sound,~SimpLead,~Sharp_CM,~Sawix2_CM,~Sawix3_CM
Chopper,Frog,Digital_1,Digital_2,~Zerbino,~AnalogiX,~Analog_Y,~Joe,~ChopRes
~Jump_00,~Jump_01,~Break_00,~Cluster,~Reson_Park,~ChopOrg,~Lyle
FilterRes1,FilterRes2,~Filt_LFO,~FallFilter,~HighP_Filt,~FilterSync,~Komityx,~Hi_Pass_X1
~Decay_01,~Decay_02,~Decay_03,~Decay_04,~Decay_05,~Decay_06,~Decay_07
O_B_X_1,O_B_X_2,O_B_X_3,~Sympho_FX,~Old_Synth1,~Old_Synth2,~Pad_Sound
Spectrum,SpectBells,Machinery,~Devil,~Reson_Loop
Wired_Org,CityBreath,Spatial,~Synkilter,~CelesGlide,~Inox_Sound
Fantasy_1,Fantasy_2,Fantasy_3,Fantasy_4,Fantasy_5,~S&H_Wave
VoiceBells,Vocal_Brth,Voice_Glk,Angels,Atmosphere,~AirlinePad,~Atmosph_CM
Alien,~Pitch,~Galaxy
Prophet_1,Prophet_2,~Pops_1,~Quauh_01,~PinUp_Q
Slave,~Muted_City
Waiting,~SpaceWorld,~Power_Bad,~Budweis
Noise_Res,Submarine,ZAP_00,~Big_Room
Lunar_Wind
Wind,~Jets
Breath,,~Shot1
Resonance,WithGas,~On/Off
~NoGravity,~Popup_1,~UnderWater,~PopUp_2
SYNTHEX_1,~SYNTHEX_2,~SYNTHEX_3,~SYNTHEX_4,~SYNTHEX_5
~Helicopter
Syn_Perc_1
Syn_Perc_2
Syn_Perc_3
Syn_Perc_4
Syn_Perc_5
Syn_Perc_6
Syn_Perc_7
Syn_Perc_8,Syn_Perc_9
~Drop,~Water,~Voice_1,~Voice_2,~Voice_3,~Vox_HH_Cl,~Vox_Tap,~Vox_Tip,~Car_Horn,~Door,~Raspy_Ride,~Baby_Vox,~Dolly_Vox,~Kitchen,~Logdrum,~Noise_Perc
~Agogo,~Conga_Acc,~Conga,~Conga_Slap,~Cowbell,~Bongos,~Darbuka_Hi,~DarbukaLow,~Guiro,~Quica_High,~Quica_Low,~Vibraslap,~Castanets,~Tambourine,~Timbales,~Cabasa
~Bdrum_Elet,~Bdrum_Gate,~Bdrum_Hard,~Bdrum_Jazz,~Bass_Drum1,~Bass_Drum2,~Bd_Boost_Q,~El_Bd_Res,~Bd_Filters,~Steeldrum,~BDrumShort,~Bd_Rock_1,~Hard_BDrum,~BD_Equaliz
~Woodblock,~Claves,~FingerSnap,~Stick,~Sd_FiltCut,~Sdrum_Filt,~RimSh_FltQ,~ElectricSd
~Snr_Drum1,~Snr_Drum2,~Sdrum_Rim1,~Sdrum_Rim2,~Concert_Sd,~Rimshot,~Snare_El_1,~Snare_El_2,~Sd_Brush_1,~Sd_Brush_2,~Brush_Long,~Brush,~Roll,SynthSnare,~Sd_HPF_Res,~Sd_Filters
~Tom,~Gated_Tom,~Tom_Room,~Tom_Reson,~CowbellRes,~Sd_Reson,~Tom_Room_2,~Electr_Tom,,,~BrushNoise
~HouseBdrum,~HouseSdrum,~House_Hhat,~House_Ride,~House_Clap,~Hh_Filter1,~HhOpen_Res,~Crash_Res,~TambouRes,~Splash_Res,~Rev_Cymb
~Hh_Closed1,~Hh_Open_1,~Hh_Closed2,~Hh_Open_2,~Hh_Pedal,~Ride,~Ride_Cup,~Crash,~China,~Splash,~Trian_Long,~TrianShort,~Hh_Open_3,~HhClosed_3,~Cup_Reson,~Ride_R
*Drum_Kit1,*Drum_Kit2,*Drum_Kit3,*Drum_Kit4,*Standard
*Drum_Kit5,,,,*Room_Kit
*Drum_Kit6,,,,*Power_Kit
*Drum_Kit7,,,,*Electr_Kit
*Drum_Kit8,,,,*HouseDrums
*Jazz_Kit,,,,*Jazz_Drums
*House_Kit,*Drum_Filt,,,*Brush_Kit
*Drum_WS,,,,*OrchestKit,,,,,,,,,,Empty
`.slice(1, -1).split('\n').map(words);
export const SOUND = { plain: 0, rom: 0xc2, kit: 0xc0, user: 0xc6, userKit: 0xc5, userDrums: 0xc4 };
/** {name, kind} of the unit's own sound at `program` (0-127) and `variation` (0-15), or null. */
export function ownSound(program, variation) {
  const t = SOUND_LINES[program]?.[variation]; if (!t) return null;
  return t[0] === '~' ? { name: t.slice(1), kind: SOUND.rom } : t[0] === '*' ? { name: t.slice(1), kind: SOUND.kit } : { name: t, kind: SOUND.plain };
}
export const FAMILIES = ['Piano', 'Chrom percuss.', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Effects', 'Ethnic', 'Percussive', 'Drum kit'];

/** Waves 1 to 209. */
export const WAVES = words('Piano,HonkyTonk,El_Piano_1,El_Piano_2,El_Piano_3,El_Piano_4,El_Piano_5,El_Piano_6,El_Piano_7,Harpsich_1,Harpsich_2,Clavinet,Vibes_1,Vibes_2,Glockenspl,Marimba,Bell,Dulcimer,Barchimes,Thtr_Org,Organ_1,Organ_2,Organ_3,Organ_4,Organ_5,Organ_6,Jazz_Org,Rock_Org,Syn_Organ,Wired_Org,Digit_1_Wv,Digit_2_Wv,Pipe_Org_1,Pipe_Org_2,Pipe_Org_3,Accordion,Harmonica,Nyl_st_Gtr,Vocal_Gtr,Stl_st_Gtr,12st_Gtr,Jazz_Gtr_1,Jazz_Gtr_2,Oct_Jz_Gtr,Electr_Gtr,Muted_Gtr1,Muted_Gtr2,Dist_Gtr,Acous_Bass,Elect_Bass,Pick_Bass,Fretless_B,Slap_Bass1,Slap_Bass2,Cello_Viol,Strings,Pizz_Str,Harp,Timpani,Str_glockn,Orch_Str,Choir_1,Choir_2,Vocalboy,Symphony,Symph_Orch,Trumpet,Flugelhorn,Trombone,Muted_Trp1,Muted_Trp2,FrenchHorn,Brass_1,Brass_Rips,Brass_Trp,Anlg_Brass,Dual_Brass,Brass_2,Sopran_Sax,Soft_Sax,Tenor_Sax,Oboe,Eng_Horn,Bassoon,Clarinet,Flute,Hardflute_1,Hardflute_2,Panflute,Bottle,Whistle,Sinus_Wv,Trian_Wv,Square_Wv,Pulse_05Wv,Pulse_10Wv,Pulse_15Wv,Pulse_20Wv,Pulse_25Wv,Pulse_30Wv,Pulse_35Wv,Pulse_40Wv,Pulse_45Wv,Saw_Wv,Sup_Saw_Wv,Frog_Wv,Spectrum_1,Spectrum_2,SpectBells,Machinery,CityBreath,Spatial,Fantasy_1,Fantasy_2,Fantasy_3,Fantasy_4,Fantasy_5,VoiceBells,Vocal_Brth,Voice_Glk,Angels,Atmosphere,Noise,Breath,Syn_Perc1,Syn_Perc2,Syn_Perc3,Syn_Perc4,Syn_Perc5,Syn_Perc6,Syn_Perc7,Syn_Perc8,Syn_Perc9,Drop,Water,Voice_1,Voice_2,Voice_3,Vox_HH_Cl,Vox_Tap,Vox_Tip,Car_Horn,Door,Raspy_Ride,Baby_Vox,Dolly_Vox,Kitchen,Logdrum,Noise_perc,Agogo,Conga,Conga_acc,Conga_slap,Cowbell,Bongos,Darbuka_hi,Darbuka_lo,Guiro,Quica_hi,Quica_lo,Vibraslap,Castanets,Tambourine,Timbales,Cabasa,Bdrum_elet,Bdrum_gate,Bdrum_hard,Bdrum_jazz,Bass_drum1,Bass_drum2,Woodblock,Claves,FingerSnap,Side_Stick,Snare_dr_1,Snare_dr_2,Snare_rim1,Snare_rim2,Concert_sd,Rimshot,Snare_El_1,Snare_El_2,Sd_brush_1,Sd_brush_2,Brush_long,Brush,Roll,Tom_normal,Tom_gated,Tom_room,House_bdrm,House_sdrm,House_hhat,House_ride,House_clap,HH_closed1,HH_open_1,HH_closed2,HH_open_2,HH_pedal,Ride_cymb,Ride_cup,Crash,China,Splash,Trian_long,Trian_shrt,Empty');

export const SCALES = ['Equal. temp.', 'Pure major C', 'Pure major A', 'Mean tone C', 'Pythagor. C', 'Werckmeis.', 'Kirnberg', 'Vall. & Young', 'Invers', 'Chord', '1/4 Tone', 'Arabian', 'User 1', 'User 2', 'User 3', 'User 4'];
/** MIDI filters of a track: -5 off, then messages, then controllers 0 to 31 and, from 32 on, 64 to 127. */
export const FILTERS = [[-5, 'Off'], [-4, 'Program change'], [-3, 'Pitch'], [-2, 'Mono touch'], [-1, 'Poly touch'], ...upTo(96).map((v) => [v, `Control ${v < 32 ? v : v + 32}`])];
export const FOOTSWITCH = [[-5, 'Off'], [-2, 'Rotary s/f'], [1, 'Modulat.'], [64, 'Damper'], [65, 'Portamen.'], [66, 'Sosten.'], [67, 'Soft ped.'], [68, 'Control'], [69, 'Hold 2'], ...upTo(10).map((i) => [70 + i, `Control ${70 + i}`])];

// ------------------------------------------------------------------ effects
export const EFFECT_TYPES = ['Hall1', 'Hall2', 'Concert', 'Church', 'Vocal', 'Plate', 'Sroom', 'Mroom', 'Lroom', 'Early1', 'Early2', 'Early3', 'Stereo1', 'Stereo2', 'Stereo3', 'Stereo4',
  'Delay1', 'Delay2', 'Panecho', 'Dubbing', 'Chorus1', 'Chorus2', 'Flanger1', 'Flanger2', 'Phaser1', 'Phaser2', 'Phaser3', 'Ensemble', 'Rotary1', 'Rotary2', 'Fladel', 'Panmix'];
export const EFFECT_NAMES = [words('Hall_1,Hall_2,Hall_3,St_Hall_1,St_Hall_2,St_Hall_3,Concert_1,Concert_2,Church_1,Vocal_1,Plate_1,Plate_2,SmallRoom1,Med_Room1,LargeRoom1,LargeRoom2,LargeRoom3,Early1_1,Early2_1,Early3_1,Stereo1_1,Stereo2_1,Stereo3_1,Stereo4_1'), words('Delay1_1,Delay1_2,Delay2_1,Delay2_2,Panecho_1,Panecho_2,Panecho_3,Dubbing_1,Chorus1_1,Chorus1_2,Chorus2_1,Chorus2_2,Flanger1_1,Flanger2_1,Phaser1_1,Phaser2_1,Phaser3_1,Ensemble_1,Rotary1_1,Rotary2_1,Fladel_1,Panmix_1,Panmix_2,Panmix_3')];
const numbered = (texts, unit) => texts.map((t, i) => `${i}(${t}${/^[A-Z]/.test(t) ? '' : unit})`);
const DB = numbered(words('-63.50,-59.25,-55.0,-52.50,-50.50,-49.0,-47.75,-46.75,-45.50,-44.75,-43.75,-43.0,-42.25,-41.50,-41.0,-40.25,-39.50,-39.0,-38.50,-38.0,-37.25,-36.75,-36.25,-35.75,-35.25,-34.75,-34.25,-33.75,-33.50,-33.0,-32.50,-32.0,-31.50,-31.25,-30.75,-30.25,-30.0,-29.50,-29.25,-28.75,-28.25,-28.0,-27.50,-27.25,-26.75,-26.50,-26.0,-25.75,-25.25,-25.0,-24.50,-24.25,-23.75,-23.50,-23.0,-22.75,-22.50,-22.0,-21.75,-21.25,-21.0,-20.75,-20.25,-20.0,-19.50,-19.25,-19.0,-18.50,-18.25,-18.0,-17.50,-17.25,-17.0,-16.50,-16.25,-16.0,-15.75,-15.25,-15.0,-14.75,-14.25,-14.0,-13.75,-13.25,-13.0,-12.75,-12.50,-12.0,-11.75,-11.50,-11.25,-10.75,-10.50,-10.25,-10.0,-9.50,-9.25,-9.0,-8.75,-8.25,-8.0,-7.75,-7.50,-7.25,-6.75,-6.50,-6.25,-6.0,-5.50,-5.25,-5.0,-4.75,-4.50,-4.0,-3.75,-3.50,-3.25,-3.0,-2.50,-2.25,-2.0,-1.75,-1.50,-1.0,-0.75,-0.50,-0.25,0.0'), 'dB');
const HZ = numbered(words('0.3,0.4,0.5,0.6,0.9,1.0,1.1,1.2,1.3,1.8,2.0,2.1,2.2,2.3,2.4,2.5,2.6,3.5,3.9,4.2,4.4,4.5,4.6,4.7,4.8,4.9,5.0,5.1,6.0'), 'Hz');
const LOW = '0.1,0.2,0.5,1.0,1.6,3.0,4.0,6.0,8.0,10.0,12.0,14.0,16.0';
const ms = (n) => upTo(n + 1).map((v) => `${v}(msec)`);
const VALUES = {
  db: DB, hz: HZ, delay: ms(99), long: ms(510), short: ms(30), size: upTo(65).map(String), diffusion: upTo(61).map(String), pass: ['Low pass', 'High pass'],
  damp: numbered(words('Bypass,1.0,1.6,3.0,4.0,6.0,8.0,10.0,12.0,14.0,16.0'), 'khz'), time: upTo(101).map((v) => `${v}(${(v / 10).toFixed(1)}sec)`), freq: numbered(['Bypass', ...words(LOW)], 'khz'),
  filter: numbered(['Bypass', ...words(LOW).filter((t) => t !== '0.2')], 'khz'), gain: numbered(words('4,12,20,24,32,40,44,52,60,64,72,80,84,92,99'), '%'),
  back: numbered(words('0,4,8,16,20,28,32,40,44,48,56,60,68,72,80,84,88,96'), '%'), speed: upTo(31).map((v) => `${v}(${(0.6 + 0.3 * v).toFixed(1)}sec)`),
};
const L = ['Level', 'db'], F = [['Filter type', 'pass'], ['Filter freq.', 'freq']], MOD = ['Freq. modul.', 'hz'], DEPTH = ['Depth', 'db'], BACK = ['Feedback', 'back'], FILTER = ['Filter', 'filter'];
const KINDS = [
  [9, [L, ['Delay', 'delay'], ['H.F. decay', 'damp'], ['Rev. time', 'time', 1], ...F]], [7, [L, ['Room size', 'size'], ['Attenuat.', 'db'], ['Diffusion', 'diffusion'], ...F]],
  [4, [L, ['Feedback gain', 'gain'], ['Delay', 'long'], FILTER]], [2, [L, MOD, DEPTH, FILTER]], [2, [L, BACK, DEPTH, MOD, ['Init. delay', 'short']]], [4, [L, BACK, DEPTH, MOD]],
  [2, [L, BACK, ['Speed', 'speed'], FILTER]], [2, [L, ['Delay', 'long'], DEPTH, MOD]],
].flatMap(([n, k]) => upTo(n).map(() => k));
/** Setting `i` (0-5) of an effect type: {label, options}, or null when the type has none there. */
export function effectSetting(type, i) {
  const s = KINDS[type]?.[i]; return s ? { label: s[0], options: VALUES[s[1]].map((t, v) => [v, t]).slice(s[2] ?? 0) } : null;
}
/** Types with the same settings share a kind; a type of another kind gets these values after the level, as on the unit. */
const START = [[10, 9, 21, 0, 13], [20, 0, 30, 0, 10], [3, 200, 9], [13, 0, 5], [10, 0, 13, 15], [5, 0, 10], [10, 15, 5], [250, 0, 13]];
const kindOf = (type) => [...new Set(KINDS)].indexOf(KINDS[type]);
export function effectStart(from, to) { return kindOf(from) === kindOf(to) ? null : [...START[kindOf(to)], 0, 0].slice(0, 5); }
