// ASM Leviasynth: the lists of its owner's manual (1.2.1), the structure of a patch and a Multi (ASM's SysEx Specification 1.2.0,
// chapter 4) and the 144 algorithms (ASM's algorithm chart). What is proven and what is not: docs/devices/asm-leviasynth.md.

// ------------------------------------------------------------------ the structures: names in order, 2 bytes each unless noted
const words = (t) => t.trim().split(/\s+/);
const OP = words(`Mode Waveform WaveformInvert Ratio Semi Freq FreqFine Feedback Level initLvl PolyAtAmt Pitch DirectOut Phase Fine Cent Keytrack Solo Mute
  EnvAttack EnvDecay EnvSustain EnvRelease EnvDelay EnvHold EnvSpdMode EnvBpm EnvAttack_B EnvDecay_B EnvRelease_B EnvDelay_B EnvHold_B EnvLevel EnvAtCrv EnvDcCrv EnvQuan EnvRlCrv
  Legato Reset Freerun EnvLoop EnvSrc Pan VeloCurve VeloAmt StageLoop Trigger1 Trigger2 Trigger3 Trigger4 TapTrigger Breakpoint LowerScale LowerCurve UpperCurve UpperScale`);
const ENV = words(`EnvAttack EnvDecay EnvSustain EnvRelease EnvBpmSync EnvDelay EnvHold EnvSpdmode EnvLevel EnvAttack_B EnvDecay_B EnvRelease_B EnvDelay_B EnvHold_B EnvAttCrv EnvDecayCrv
  EnvQuantize EnvRlsCrv EnvLegato EnvReset EnvFreeRun EnvRepeat EnvVeloCurve EnvVeloAmt EnvStageloop EnvTrigSrc1 EnvTrigSrc2 EnvTrigSrc3 EnvTrigSrc4`);
const LFO = words(`LfoWave LfoRate LfoBPMSync LfoTrigSync LfoSpdmode LfoDelay LfoFadeIn LfoQuan LfoPhase LfoPhaseStagger LfoLevel LfoRate_B LfoDelay_B LfoFadeIn_B LfoSteps LfoSmooth LfoOneShot
  LfoSemiLock LfoStep:64`);
const HEAD = [['SysVer', 2], ['PatchIDForSearch', 2], ['Name', 20], ['Author', 20], ['Category', 20], ['isFavor', 1], ['Color', 1], ['PatchType', 2]];
const VOICE = [words(`Tempo Polymode VoiceLimit Density Detune StMode StWidth Pitchbend VintageMode OscStereo OscStereoType LRDetune VibAmt VibRate VibRate_B VibBpm VibWave Glide GlideTime GlideCurv
  GlideLegato BitDepth Snap AnalogFeel PannerMode RandomPhase ScaleLock Scale SusPedal ScaleKey ScaleEditNote2 ScaleEditNote3 ScaleEditNote4 ScaleEditNote5 ScaleEditNote6 ScaleEditNote7
  ScaleEditNote8 VoiceMod:16`), ['Op', 8, OP], words(`AlgoMode AlgoSelect AlgoMorph AlgoListAlgo1 AlgoListAlgo2 AlgoListAlgo3 AlgoListAlgo4 AlgoListAlgo5 AlgoListAlgo6 AlgoListAlgo7
  AlgoListAlgo8 AlgoUserData:64 Flt1Type Flt1Morph Flt1Cutoff Flt1Res Flt1Env1Amt Flt1Velocity Flt1LFO1Amt Flt1KeyTrk Flt1Drive Flt1DrivePos Flt1VowelOrder Flt1PolyAt Flt1OutputLvl Flt2Drive
  Flt2Cutoff Flt2Res Flt2Env2Amt Flt2Velocity Flt2LFO2Amt Flt2KeyTrk Flt2PolyAt VCA_OscLevel VCA_Velocity VCA_PolyAt VCA_Lfo3Amt VCA_Level VCA_InitLevel VCA_PatchLevel PrFx1Typ PrFx1PrFx
  PrFx1Param1 PrFx1Param2 PrFx1Param3 PrFx1Param4 PrFx1Param5 PrFxSideChain PrFx1DW DlyType DlyBPMSync DlyTime DlyFeedBack DlyHiDmp DlyLoDmp DlyTime_B DlyDW RvbType RvbTime RvbTone RvbHiDmp
  RvbLoDmp RvbPreDly RvbDW PostFxTyp PostFxPostFx PostFxParam1 PostFxParam2 PostFxParam3 PostFxParam4 PostFxParam5 PostFxSideChain PostFxDw MacroRename:8 Ribbon_Mode Ribbon_Keyscan
  Ribbon_Octave Ribbon_Hold Ribbon_Quantize Ribbon_Glide Ribbon_WheelVol Ribbon_Keylock Ribbon_Scale Ribbon_Note2 Ribbon_Note3 Ribbon_Note4 Ribbon_Note5 Ribbon_Note6 Ribbon_Note7 Ribbon_Note8`),
['Env', 5, ENV], ['Lfo', 5, LFO], words(`ArpTempo ArpRate ArpSwing ArpGate ArpOctMode ArpRange ArpMode ArpLength ArpTapTrig ArpPhrase ArpRatchet ArpChance ArpStpOffst ArpEntropy ArpToggle
  ArpLatchToggle ArpClkLock Reserved PadPlayMode PadKey PadScale PadOffset ChordRandomVelo ChordFlam ChordToggle ChordDataCnt ChordData:16 Mod_Depth:32 Mod_Source_Num:32 Mod_Target_Num:32
  Macro_Depth:64 Macro_Target_Num:64 Macro_Direct_Value:64 HomeValue:8 MacroBtnState:8`), [['macro_rename_patch_buffer', 80]], words('Octave BiasEnvLevel BiasAttack BiasDecay BiasRelease')];
const MULTI = [words('MultiEdit1:10 MultiEdit2:8 MultiMacro:8 MultiEdit3:2')];

/** Name -> offset. Lists count from 0: Op[2].Semi, Lfo[0].LfoStep[63]. */
function lay(parts) {
  const at = {}; let o = 0;
  const put = (pre, l) => l.forEach((x) => {
    const [n, bytes] = Array.isArray(x) ? x : [x, 2]; const [name, count] = n.split(':');
    if (count) for (let i = 0; i < Number(count); i++) { at[`${pre}${name}[${i}]`] = o; o += 2; } else { at[pre + name] = o; o += bytes; }
  });
  put('', HEAD);
  for (const p of parts) if (Array.isArray(p[2])) for (let i = 0; i < p[1]; i++) put(`${p[0]}[${i}].`, p[2]); else put('', p);
  return { at, end: o };
}
const patch = lay(VOICE); const multi = lay(MULTI);
export const AT = patch.at; export const PATCH_USED = patch.end; // the rest of the 5120 bytes is reserved
export const MULTI_AT = multi.at; export const MULTI_USED = multi.end;

// ------------------------------------------------------------------ lists
const numbered = (t) => t.split(' ').flatMap((x) => { const [n, c] = x.split(':'); return Array.from({ length: Number(c) }, (_, i) => `${n.replace('_', ' ')} ${i + 1}`); });
/** In the order of the manual's list (p. 51); the manual says "323 options". */
export const WAVES = ['Sine', 'Triangle', 'TriSaw', 'Saw', 'Square', ...numbered('Faebear:4 RanN:11 Salex:7 Hunter:3 Calishuri:6 Squad:5 Spotgwen:5 PepnoSee:4 Artrex:6 Olliecut:3 Rampadam:7 Rodimi:8 JenRamp:4 Hollow:3 Switch:11 ModernPW:21 Kinetic:19 Pulse:6 Horizon:8 SyncLav:5 Esquire:4 ChriMey:6 Spect_A:7 Spect_X:7 Klangor:5 Induct:3 Scorpio:9 Belview:5 Chendom:8 Glefan:7 Sqarbel:2 Obob:3 Ingvay:3 Particl:3 Vokz:6 Flux:5 Alweg:8 Tronic:6 Duotone:6 Bobanab:4 Melotic:7 Cluster:8 Micoten:5 Orland:8 Neuton:7 Xfer:7 Resyn:4 Sano:4 SquRoo:15')];
export const OSC_MODES = ['Phase mod', 'Freq mod', 'PW mod', 'HTE sync', 'PD square', 'PD saw', 'PD saw pulse'];
export const PITCH_MODES = ['Semitone', 'Ratio', 'Frequency'];
export const TRIGGERS = ['Off', 'Note on', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'LFO 5', 'Ribbon on', 'Ribbon release', 'Sustain pedal on', 'Mod in 1', 'Mod in 2'];
export const STAGE_LOOPS = ['Delay to attack', 'Delay to hold', 'Delay to decay']; // from 1
export const LFO_WAVES = ['Sine', 'Triangle', 'Saw up', 'Saw down', 'Square', 'Pulse 27%', 'Pulse 13%', 'S&H', 'Noise', 'Random', 'Step'];
export const POLY_MODES = ['Poly rotate', 'Poly reassign', 'Mono', 'Mono low', 'Mono high', 'Unison', 'Unison low', 'Unison high', 'Unison poly'];
export const PANNERS = ['Alternate loop', 'Alternate loop mirrored', 'Alternate', 'Alternate mirrored', 'Alternate reversed', 'Alternate reversed mirrored', 'Rotate loop', 'Rotate loop mirrored', 'Rotate', 'Rotate mirrored', 'Sides', 'Sides mirrored', 'Sides reversed', 'Sides reversed mirrored', 'Random', 'Mod only'];
export const VIBRATO_WAVES = ['Sine', 'Triangle', 'Square', 'S&H', 'Noise'];
export const FILTERS = ['SEM LP-BP-HP', 'SEM LP-Notch-HP', 'HP MS20', 'HP 3-Ler', 'HP Steiner 12', 'BP 3-Ler', 'BP Steiner 12', 'LP Ladder 12', 'LP Ladder 24', 'LP Fat 12', 'LP Fat 24', 'LP Gate', 'LP MS20', 'LP 3-Ler', 'LP Steiner 12', 'LP 1 pole', 'LP 8 pole', 'Vowel'];
export const VOWELS = ['AEIOU', 'AIUEO', 'AUIOE', 'AOUIE', 'IOUAE', 'UEOAI', 'IOEAU', 'UIEAO'];
export const FX_TYPES = ['Bypass', 'Chorus', 'Flanger', 'Rotary', 'Phaser', 'Lo-Fi', 'Tremolo', 'EQ', 'Compressor', 'Distortion'];
export const SIDECHAINS = ['Off', 'BPM duck', 'Tap', 'Mod in 1', 'Mod in 2'];
export const DELAYS = ['Basic mono', 'Basic stereo', 'Pan', 'LRC', 'Reverse'];
export const REVERBS = ['Hall', 'Room', 'Plate', 'Cloud'];
export const ARP_MODES = ['Up', 'Down', 'Up/Down', 'Up & Down', 'Order', 'Random once', 'Random', 'Chord', 'Phrase'];
export const ARP_OCTAVES = ['Up', 'Down', 'Up/Down', 'Alternate', 'Alternate 2', 'Random'];
export const DIVISIONS = ["64'", "32'", "24'", "16'", "12'", "8'", '1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/1T', '1/2T', '1/4T', '1/8T', '1/16T', '1/32T'];
export const PAD_MODES = ['Chromatic piano', 'Chromatic scale', 'Scale only'];
export const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// ------------------------------------------------------------------ sources and targets of the matrix
/** Anchored by samples: envelope 5, LFO 1-5, LFO 5 +; the others follow the manual's list (p. 127). */
export const SOURCES = ['Off', ...[1, 2, 3, 4, 5].map((n) => `ENV ${n}`), ...[1, 2, 3, 4, 5].map((n) => `LFO ${n}`), ...[1, 2, 3, 4, 5].map((n) => `LFO ${n} +`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `OSC ${n} envelope`),
  'Keytrack', 'Poly aftertouch', 'Aftertouch', 'Velocity', 'Release velocity', 'Voice modulation', 'Voice modulation +', 'Mod wheel', 'Pitch bend', 'Ribbon absolute', 'Ribbon absolute +', 'Ribbon relative',
  'MPE-X', 'MPE-Y relative', 'MPE-Y absolute', 'Expression pedal', 'Sustain pedal', 'Mod in 1', 'Mod in 2'];
const OP_T = ['initial level', 'envelope level', 'pitch', 'ratio', 'fine', 'feedback', 'phase', 'pan', 'wave', 'attack', 'hold', 'decay', 'sustain', 'release'];
const ops = (name) => OP_T.map((t) => `${name}: ${t}`);
export const TARGETS = ['Off', ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => ops(`OSC ${n}`)), ...ops('All OSC'), 'Carriers: initial level', 'Carriers: envelope level', 'Modulators: initial level', 'Modulators: envelope level',
  ...['cutoff', 'resonance', 'morph', 'drive', 'ENV 1 amount', 'LFO 1 amount', 'level'].map((t) => `Digital filter: ${t}`), ...['cutoff', 'resonance', 'pre-drive', 'ENV 2 amount', 'LFO 2 amount'].map((t) => `Analog filter: ${t}`),
  'VCA: level', 'VCA: LFO 3 amount', null, 'Pre-FX: parameter 1', 'Pre-FX: parameter 2', 'Pre-FX: dry/wet', ...['time', 'feedback', 'wet tone', 'feedback tone', 'dry/wet'].map((t) => `Delay: ${t}`),
  ...['time', 'tone', 'high damp', 'low damp', 'dry/wet'].map((t) => `Reverb: ${t}`), 'Post-FX: parameter 1', 'Post-FX: parameter 2', 'Post-FX: dry/wet',
  ...[1, 2, 3, 4, 5].flatMap((n) => ['attack', 'hold', 'decay', 'sustain', 'release', 'level', 'attack curve', 'decay curve', 'release curve'].map((t) => `ENV ${n}: ${t}`)),
  ...[1, 2, 3, 4, 5].flatMap((n) => ['rate', 'level', 'smooth', 'steps'].map((t) => `LFO ${n}: ${t}`)),
  ...['unison detune', 'pan', 'analog feel', 'pitch bend', 'vibrato amount', 'vibrato rate', 'glide on/off', 'glide time', 'glide curve', 'panner width'].map((t) => `Voice: ${t}`),
  ...Array.from({ length: 32 }, (_, i) => `Matrix: depth ${i + 1}`), ...Array.from({ length: 8 }, (_, i) => `Macro ${i + 1}`), 'Algorithm: algorithm', 'Algorithm: morph',
  ...['mode', 'division', 'swing', 'gate', 'octave', 'octave mode', 'length', 'phrase', 'entropy', 'ratchet', 'chance'].map((t) => `Arp: ${t}`)];

// ------------------------------------------------------------------ algorithms: the carriers, then the connections (81 = OSC 8 modulates OSC 1)
const CHART = [
  '12345678 ', '1345678 21', '1245678 31 32', '1235678 41 42 43', '1234678 51 52 53 54', '1234578 61 62 63 64 65',
  '1234568 71 72 73 74 75 76', '1234567 81 82 83 84 85 86 87', '124578 31 32 64 65', '123568 41 42 43 75 76', '123567 41 42 43 85 86 87', '123467 51 52 53 54 86 87',
  '123457 61 62 63 64 65 87', '145678 21 32', '125678 31 32 43', '123478 51 52 63 64 65', '123456 71 72 73 84 85 86 87', '123478 51 52 53 54 65',
  '123467 51 52 53 54 85 86 87', '123456 71 72 73 74 75 86 87', '123456 71 72 73 74 75 76 87', '12345 61 72 83', '12345 61 62 72 73 83 84', '12345 61 62 72 73 83 84 85',
  '12345 61 62 73 74 85', '12345 61 72 83 84', '12345 61 62 71 72 83 84 85', '12345 61 76 82', '12345 61 62 73 76 84 87', '12345 61 62 73 76 84 85 87',
  '12345 61 62 63 76 87', '12345 61 62 63 74 76 85 87', '12345 61 62 63 64 75 76 87', '12345 61 62 63 64 76 85 87', '12345 61 62 63 64 65 76 87', '1234 51 62 73 84',
  '1234 51 52 62 63 73 74 81 84', '1234 51 52 61 62 73 74 83 84', '1234 51 52 61 62 63 72 73 74 83 84', '1234 51 62 63 72 73 84', '1234 51 61 62 73 74 84', '1234 51 62 73 85',
  '1234 51 62 73 85 86', '1234 51 62 73 74 85 86', '1234 51 65 72 87', '1234 51 65 72 73 84', '1234 51 52 65 73 74 87', '1234 51 62 65 73 84 87',
  '1234 51 52 63 64 75 76 85 86', '1256 31 32 43 75 76 84 87', '1578 21 32 42 65', '1478 21 32 54 62 65', '1456 21 32 74 75 82 86 87', '1234 51 65 72 73 84 87',
  '1246 31 52 54 73 85 86', '157 21 32 43 65 87', '123 41 52 63 74 75 86 87', '123 41 42 52 63 74 75 86 87', '123 41 42 52 53 63 74 87', '123 41 42 52 53 63 74 75 87',
  '123 41 42 52 53 63 74 75 86 87', '123 41 52 63 74 85', '123 41 52 63 74 75 85 86', '123 41 42 52 53 63 74 85', '123 41 52 63 74 75 84 85', '123 41 52 53 62 63 74 75 84 85',
  '123 41 42 51 52 53 62 63 74 75 84 85 86', '146 21 32 54 76 85 87', '135 21 43 65 72 74 84 86', '123 41 42 52 53 63 74 75 85 86', '123 41 52 63 72 74 83 85', '156 21 32 43 75 76 87',
  '156 21 32 43 75 86 87', '145 21 32 64 65 76 83 87', '123 41 42 52 64 65 75 86 87', '123 41 52 53 64 75 82 86', '123 41 42 52 53 64 65 75 86 87', '123 41 42 52 53 64 65 74 75 86 87',
  '123 41 42 52 64 65 73 75 86 87', '157 21 32 42 65 87', '127 31 42 53 63 64 87', '123 41 42 51 52 53 62 63 74 75 84 85', '123 41 51 52 63 74 85 86', '123 41 42 51 52 53 62 63 74 75 85 86',
  '12 31 41 51 62 72 82', '12 31 41 51 52 61 62 72 82', '15 21 31 42 43 65 75 86 87', '15 21 31 41 42 43 65 75 85 86 87', '15 21 32 42 65 76 86', '12 31 32 41 42 53 63 74 84',
  '15 21 32 43 65 76 87', '12 31 32 41 42 53 64 75 86', '12 31 42 53 64 75 76 85 86', '12 31 42 53 54 63 64 75 86', '12 31 42 53 54 63 64 75 76 85 86', '12 31 32 41 42 53 54 63 64 75 76 85 86',
  '15 21 32 42 65 76 87', '15 21 32 42 65 76 83 84 87', '12 31 42 53 63 64 74 85 86 87', '12 31 41 42 53 63 64 74 85 86 87', '1 21 32 43 51 65 71 81', '1 21 32 43 51 61 75 76 81',
  '1 21 31 41 52 53 63 64 75 81', '1 21 31 41 52 53 63 64 75 76 81', '1 21 31 41 51 62 63 73 74 75 86 87', '1 21 31 42 43 51 61 73 75 76 84 87', '1 21 31 41 51 62 63 73 74 85 86 87', '1 21 32 41 54 61 76 83 85 87',
  '1 21 31 42 43 53 61 73 76 84 85 87', '1 21 32 41 51 62 64 65 75 83 86 87', '1 21 32 34 41 51 62 64 65 74 75 83 86 87', '1 21 32 43 51 65 71 87', '1 21 32 43 51 65 76 84 87', '1 21 31 42 43 53 64 65 75 86 87',
  '1 21 32 43 51 62 65 73 76 84 87', '1 21 32 43 51 65 76 81', '1 21 31 42 43 52 53 64 65 74 75 86 87', '1 21 32 43 54 61 76 87', '1 21 32 43 54 65 71 87', '1 21 32 41 54 63 65 76 87',
  '1 21 31 42 53 64 75 76 87', '1 21 32 43 54 61 76 85 87', '1 21 32 43 52 54 61 76 85 87', '1 21 31 32 43 53 54 65 75 76 87', '1 21 32 42 43 54 64 65 76 86 87', '1 21 31 32 42 43 53 54 64 65 75 76 86 87',
  '1 21 32 43 54 65 76 87', '1 21 31 41 51 61 71 81', '1 21 31 41 51 61 71 82', '1 21 31 41 51 61 71 82 83', '1 21 31 41 51 61 71 82 83 84', '1 21 31 41 51 61 71 82 83 84 85',
  '1 21 31 41 51 61 71 82 83 84 85 86', '1 21 31 41 51 61 71 82 83 84 85 86 87', '1 21 31 41 51 61 71 81 82 83 84 85 86 87', '1 21 31 41 51 61 72 83', '1 21 31 41 51 61 72 83 84', '1 21 31 41 51 61 72 83 84 85',
  '1 21 31 41 51 61 72 73 83 84 85', '1 21 31 41 51 61 72 73 74 84 85 86', '1 21 32 41 54 61 76 81', '1 21 32 41 54 61 71 86 87', '1 21 32 41 51 64 65 71 85 87', '1 21 31 41 51 62 63 73 74 84 85',
];
export const ALGORITHMS = CHART.map((t) => { const [c, ...m] = t.split(' '); return { ops: 8, fb: null, carriers: [...c].map(Number), mods: m.filter(Boolean).map((x) => [Number(x[0]), Number(x[1])]) }; });
