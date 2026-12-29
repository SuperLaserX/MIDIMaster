// E-mu UltraProteus: the texts of its owner's manual (lists of the MIDI reference section, instruments, filters, presets).
// The numbers of the instruments, filters and effects are not in the manual: the unit gives them in its own lists, and the
// editor takes them from there. The names below serve the demo unit only.

export const SOURCES_ON = ['Key', 'Velocity', 'Pitchwheel', 'Control A', 'Control B', 'Control C', 'Control D', 'Mono Pressure', 'Free-run Function Generator'];
export const SOURCES_RT = ['Pitchwheel', 'Control A', 'Control B', 'Control C', 'Control D', 'Mono Pressure', 'Poly Pressure', 'LFO 1', 'LFO 2', 'Auxiliary Envelope', 'Function Generator 1', 'Function Generator 2', 'Free-run Function Generator'];
export const DESTS = ['Off', 'Pitch', 'PitchP', 'PitchS', 'Volume', 'VolumeP', 'VolumeS', 'Attack', 'AttackP', 'AttackS', 'Decay', 'DecayP', 'DecayS', 'Release', 'RelP', 'RelS', 'XFade', 'Lfo1Amt', 'Lfo1Rt', 'Lfo2Amt', 'Lfo2Rt', 'AuxAmt', 'AuxAtt', 'AuxDec', 'AuxRel', 'Start', 'StartP', 'StartS', 'Pan', 'PanP', 'PanS', 'Tone', 'ToneP', 'ToneS', 'Morph', 'MorphP', 'MorphS', 'Trans2', 'Trans2P', 'Trans2S', 'PortRt', 'PortRtP', 'PortRtS', 'FG1Amt', 'FG2Amt', 'FltLev', 'FltLevP', 'FltLevS', 'FreqTrk', 'FreqTrkP', 'FreqTrkS'];
/** Destinations that only a note-on cord takes. */
export const NOTE_ON_ONLY = [25, 26, 27, 31, 32, 33, 37, 38, 39, 45, 46, 47, 48, 49, 50];
export const FOOT = ['Off', 'Sustain', 'SustainP', 'SustainS', 'AltEnv', 'AltEnvP', 'AltEnvS', 'AltRel', 'AltRelP', 'AltRelS', 'Xswitch', 'Portamento', 'PortamentoP', 'PortamentoS'];
export const SHAPES = ['Linear', 'Expo+1', 'Expo+2', 'Expo+3', 'Expo+4', 'Expo+5', 'Expo+6', 'Expo+7', 'Circ1.4', 'Circ1.6', 'Circ1.8', 'Cir1.16', 'Squeeze', 'FastLn1', 'FastLn2', 'FastLn3', 'MedLn1', 'MedLn2', 'SlwRmp1', 'SlwRmp2', 'Bloom', 'Bloom2', 'Cr1.16R', 'Cir1.8R', 'Cir1.6R', 'Cir1.4R', 'SlwCrv1', 'SlwCrv2', 'DelayDC', 'DCdelay', 'Curve2X', 'Curv2XB', 'Curv2XC', 'ZizZag1', 'ZizZag2', 'ZizZag3', 'Chaos03', 'Chaos06', 'Chaos12', 'Chaos16', 'Chaos25', 'Chaos33', 'Chaos37', 'Chaos50', 'Chaos66', 'Chaos75', 'Chaos95', 'Chaos99', 'LinShfl', 'LnShfl2', ...[...'ABCDEFGHIJKLZ'].map((c) => `Random${c}`)];
export const CONDITIONS = ['Never', 'Always End', 'Note On End', 'Note On Immed.', 'Note Off End', 'Note Off Immed.', 'LFO 1 End', 'LFO 2 End', 'Footsw. 1 End', 'Footsw. 1 Immed.', 'Footsw. 2 End', 'Footsw. 2 Immed.', 'Footsw. 3 End', 'Footsw. 3 Immed.', 'Velocity End', 'Key End'];
/** Conditions a hyperpreset's generator has not. */
export const PRESET_ONLY = [6, 7, 14, 15];
export const LEVEL_TYPES = ['Absolute', 'Delta', 'Random', 'Random Delta'];
export const LFO_SHAPES = ['Random', 'Triangle', 'Sine', 'Sawtooth', 'Square'];
export const TUNINGS = ['Equal', 'Just C', 'Vallotti', '19-Tone', 'Gamelan', 'User'];
export const MIX = ['Main', 'Sub1', 'FXA', 'FXB'], OUTS = ['Main', 'Sub1', 'Sub2'];
export const PORT_MODES = ['Mono', 'Poly 1 key', 'Poly 2 keys', 'Poly 3 keys', 'Poly 4 keys', 'Poly 5 keys'];
export const PORT_SHAPES = ['Linear', ...Array.from({ length: 8 }, (_, i) => `Expo${i + 1}`)];
export const BANKS = ['0 RAM presets', '1 ROM presets', '2 RAM hyperpresets', '3 Card presets', '4 Card hyperpresets'];

// ------------------------------------------------------------------ the demo unit
export const INSTRUMENTS = ('Stereo Grand|Stereo Slack|Stereo Tight|Mono Grand|Mono Slack|Mono Tight|Piano Pad|Perc. Organ|Tine Strike|P1 AcGuitar|P3 AcGuitar|Rock Bass 1|'
  + 'Rock Bass 2|Rock Bass 3|Alt Bass 1|Alt Bass 2|Alt Bass 3|Alt Bass 4|Alt Bass 5|Alt Bass 6|Alt Bass 7|Bass Syn 1|Bass Syn 2|Funk Slap|Funk Pop|'
  + 'Harmonics|Bass/Harms1|Bass/Harms2|Bass/Organ|Guitar Mute|El. Guitar|E. Guit A|E. Guit B|E. Guit C|E. Guit D|E. Guit E|Solo Cello|Solo Viola|'
  + 'Solo Violin|Pizz Basses|Pizz Celli|Pizz Violas|Pizz Violns|Pizz Combos|Single Pizz|P1 Strings|Long Strings|Slow Strings|P2 Strings 1|P2 Strings 2|'
  + 'P2 Strings 3|Quartet 1|Quartet 2|Quartet 3|Quartet 4|Gambambo|Arco Basses|Arco Celli|Arco Violas|ArcoViolins|Dark Basses|Dark Celli|Dark Violas|'
  + 'Dark Violins|Tremolande|Trem Bass|Trem Violin|Troubador|Troubador A|Troubador B|Troubador C|Troubador D|Irish Harp|Irish Harp A|Irish Harp B|'
  + 'Irish Harp C|Dulcimer|Dulc A|Dulc B|Dulc C|Koto|Koto A|Koto B|Koto C|Banjo|Banjo A|Banjo B|Banjo C|Hi Tar|Sitar|Tambura|Tamb/Sitar|Renaissance|'
  + 'Psaltry|Waterphone 1|Waterphone 2|Bari Sax|Tenor Sax|Alto Sax|Dark Sax|Tuba|Trumpet 1 mf|Trumpet 1 ff|Trumpet 2 mf|Trumpet 2 ff|Trumpet 3|MuteTrumpet|'
  + 'Horn Falls|Dark Trumpet mf|Dark Trumpet ff|Trombone 1|Hi Trombone|Lo Trombone|Dark T-bone|French Horn mf|French Horn ff|Bone/Tpt|Bone/Sax|Brass mf|'
  + 'Brass ff|Flute Attack|Soft Flute|Flute Vib|Flute NoVib|P2 AltFlute|Piccolo|DarkPiccolo|B. Clarinet|Clarinet|B.Clar/Clar|Cntrabssoon|Bassoon|'
  + 'EnglishHorn|Oboe|Long Oboe|Alt. Oboe|WoodWinds|Accordion|Harmonica|Vb Harmonica|Folk America|Bagpipe Drone|Chanter A|Chanter B|Dron/Chant A|'
  + 'Dron/Chant B|Mizmars|Shenai|PenWhistle|Ocarina|Siku|Siku A|Siku B|Siku C|Shakuhachi|Ney Flute|Shofars|Shofar A|Shofar B|Roar/Catch|Bull Roarer|'
  + 'Spirit Catcher|Didgeridoo|Didgeridoo A|Didgeridoo B|Didgeridoo C|Jews Harp|Jews Harp A|Jews Harp B|Jews Harp C|Jews Harp D|Down Under|Airy Voices|'
  + 'Dark Voices|Voice A|Voice B|Voice C|Voice D|Voice E|Voice F|Voice G|Voice H|Rock Perc 1|Rock Perc 2|Standard 1|Standard 2|Standard 3|All 808|'
  + 'Use Fists|Rock Perc FX 1|Rock Perc FX 2|Metal Perc|G. MIDI 1|G. MIDI 2|Kicks|Kick A|Kick B|Kick C|Snares|Stereo Snare|Snare B|Snare C|Snare D|'
  + 'Click Snare|Toms|Tom A|Tom B|Cymbals|Hat A|Hat B|Hat C|Ride Cymbal|Crash Cymbal|BD/Tom 808|Snare 808|Cowbell 808|Click 808|Claps 808|Cymbals 808|'
  + 'Orch Perc 1|Orch Perc 2|Low Perc 2|High Perc 2|Orch Perc 3|AllPercWKey|Special FX 1|Special FX 2|Special FX 3|Timpani|Bass Drum|Snare|Piatti|'
  + 'Tamborine|Temple Block|Tam Tam|Castanet|Marimba|Vibraphone|Xylophone|Celesta|Triangle|Glocknspiel|TubularBell|Tmp/Tubular|Latin Drums|Latin Perc|'
  + 'Maracas|The Tabla|Bata Drums|Udu Drum|Surdo Drum|Wood Drum|Log Drum|Plexitones|Steel Drum|Gamelan|Seribu Pulau|World Perc 1|World Perc 2|'
  + 'World Perc LR|M.EastCombi|East Indian|Agogo|P1 Wood Block|P3 Wood Block|Conga|Hi Tumba Tone|HTmbaOpSlap|Open Hand Tone|Timbale|Timbale Rim|Fingers|'
  + 'Cabasa|Guiro Down|Guiro Up|Maraca A|Maraca B|Maraca C|Maraca D|Bata Ipu Tone|Bata Ipu Slap|Bata Enu Tone|Bata Hi Tone|Bata Hi Mute|Bata HiSlap|'
  + 'Tabla Tone|Tabla Mute A|Tabla Mute B|Tabla Mute C|Tabla Open|Udu Tone|Udu Release|Udu Finger|Udu Slap|Surdo Open|Surdo Mute|Deff Slap|Deff Mute|'
  + 'Crickets|Bayan Tone|Bayan Slap|Bayan Hit|Clapper Stick|Rosewood Bass|Rosewood Tick|Rosewood Harm|Rosewood Finger|Tanz Shaker|Hula Stick|Buzz Likembe|'
  + 'Likembe|Likembe Buzz|Bendir|Req Open|Req Slap|Plexi-Tone|Plexi-Slap A|Plexi-Slap B|Plexi-Slap C|Bonang|Kenong|Saron|Rubbed Bonang|Rubbed Kenong|'
  + 'Rubbed Saron|Bonang Kenong|Kenong Bonang|China Gong|Rubbed Gong|Nepal Cymbal|Tibetan Bowl|Rubbed Bowl|Crotales|Rubbed Crotales|Suwuk Gong|'
  + 'Rubbed Suwuk|Synth Pad|Med. Pad|Long Pad|Dark Pad|Kaleidoscope|Multi-Form|Prophet Tone|Noise Non-X|Oct 1 Sine|Oct 2 All|Oct 3 All|Oct 4 All|Oct 5 All|'
  + 'Oct 6 All|Oct 7 All|Oct 2 Odd|Oct 3 Odd|Oct 4 Odd|Oct 5 Odd|Oct 6 Odd|Oct 7 Odd|Oct 2 Even|Oct 3 Even|Oct 4 Even|Oct 5 Even|Oct 6 Even|Oct 7 Even|'
  + 'Low Odds|Low Evens|FourOctaves|Square|SquareChrs1|SquareChrs2|Sawtooth|Filter Saw|Sawstack|Dark Stack|Triangle|Ramp|Evens Only|Odds Gone|Fund Gone 1|'
  + 'Fund Gone 2|Moog Saw 1|Moog Saw 2|Moog Saw 3|Moog Saw 4|Moog Sqr 1|Moog Sqr 2|Moog Sqr 3|Moog Sqr 4|Moog Sqr 5|Moog Sqr 6|Moog Rect 1|Moog Rect 2|'
  + 'Moog Rect 3|Moog Rect 4|Moog Rect 5|Moog Pulse1|Moog Pulse2|Moog Pulse3|Moog Pulse4|Moog Pulse5|Ob Wave 1|Ob Wave 2|Ob Wave 3|Ob Wave 4|Ob Wave 5|'
  + 'ARP 2600 1|ARP 2600 2|ARP 2600 3|B3 Wave 1|B3 Chrs 1|B3 Wave 2|B3 Chrs 2|B3 Wave 3|B3 Wave 4|B3 Wave 5|B3 Wave 6|ARPClarinet|ARP Bassoon|Synth Cyc 1|'
  + 'Synth Cyc 2|Synth Cyc 3|Synth Cyc 4|Bite Cyc|Buzzy Cyc|Metlphone 1|Metlphone 2|Metlphone 3|Metlphone 4|Duck Cyc 1|Duck Cyc 2|Duck Cyc 3|Wind Cyc 1|'
  + 'Wind Cyc 2|Wind Cyc 3|Wind Cyc 4|Organ Cyc 1|Organ Cyc 2|Vio Essence|Buzzoon|Brassy Wave|Reedy Buzz|Growl Wave|HarpsiWave|Fuzzy Gruzz|Power 5ths|'
  + 'Ice Bell|IceBellChrs|Bronze Age|Iron Plate|Aluminum|Lead Beam|SteelXtract|WinterGlass|Town Bell|Orch Bells|Tubular SE|Soft Bell|Swirly|Tack Attack|'
  + 'ShimmerWave|Mild Tone|Ah Wave|Vocal Wave|Fuzzy Clav|Electrhode|Whine|Glass Chrs1|Glass Chrs2|Bell Chorus|FM ToneChrs|Oooohgan').split('|');
export const FILTERS = ('Null Filter|Low Pass Flange .4|Low Pass Flange Bk .4|Flange 2 .4|CubeFlanger|Flange3.4|Flange 4.4|Flange 5|Flange 6.4|Flange 6R.4|Flanger 7.4|'
  + 'BriteFlnge.4|Flng>Flng1|0>Flng2|Flng>Flng3b|Flng>Flng4|Flng>Flng5|Flng>Flng6|Flng>FlngT|Flng>FlngC|CO>FlngT|AEParLPVow|AEParaVowel|AOLpParaVow|'
  + 'AOParaVowel|AUParaVow.4|UOParaVow.4|SftEOVowel4|SoftEOAE|Vocal Cube|C1-6 Harms4|Voce.4|ChoralComb4|Bassutoi.4|Be Ye.4|Ee-Yi.4|Ii-Yi.4|Uhrrrah.4|'
  + 'YeahYeah.4|Vow>Vow1|Vow>Vow2|YahYahs.4|YoYo.4|VowelSpace|BrickWaLP.4|BrickWaLP2|MdQ 2PoleLP|HiQ 2PoleLP|MdQ 4PoleLP|HiQ 4PoleLP|2poleLoQLP4|'
  + '4 PoleLoQ.4|4PoleMidQ.4|2p>4p 0|LowPassPlus|Low Past.4|APass.4|HPSweep.4|HiSwept1.4|HghsSwpt2.4|HighAccent.4|HiPassSweep.4|Deep Combs|One Peak|'
  + 'More Peaks|Rev Peaks|Notcher 2.4|Ntches2Oct4|Odd>+|VarSlope.4|BassEQ 1.4|B BOOST.4|BssBOOST2.4|BassDrumEQ|Snare LPEQ2|HiHatLPEQ|HP LP PZ|PZ Notch|'
  + 'Band-aid|LowQHiQ|Wah4Vib.4|WaWa|BrassRez.4|Clr>Oboe|0>Muter|PZ Syn Horn|HP Brass|BrassyBlast|BrassSwell|BrsSwell2.4|LoVelTrum|Chiffin.4|ShakuFilter|'
  + 'Cym|VelMarim|EZ Vibez.4|Piano 01|PianoFltr4|EZ Rhodez4|MoogVocodr4|MoogVocSwp|StrngThing4|StrSweep.4|BassXpress|Qbase.4|AcGtrRs.4|Tube Sust.4|GtrSkwk|'
  + 'GuitXpress|FG MajTrans4|Tam|HOTwell.4|Bell.Waha|Belwahb|0>Bell-|0>Bell+|Bel>Crs>Bel|Chrs>Flng1|Chrs>Flng2|Ev/OdNtch.4|Odd/EvnNtch|NotchPkSwp4|'
  + '1.5/3KNBPR4|Swingshift|500up.4|C1Harmonic5oct.8R|Odd>Even|0>Shp1|0>Shp2|0>Shp3|Shp>Shp1|Lpeq Vel|CleanSweep4|PowerSweeps|TSweep.4|SweepHiQ1.4|'
  + 'V>FcQuad.4|Nexus.4|Krators.4|Harmonix.4|GreenWorld4|Comb/Swap.4|Comb/HP.4|Swirly|Cavatate.4|GentleRZ4|Bendup/Swap|Bendup|SKWEEZIT|Lo/High4|'
  + 'SbtleMvmnt4|Buzzy Pad.4|Bw5kHz+6.4|Bw65Hz/2k.4|Bb80Hzbw1.4|HighsTwist4|Cubix|Intervallc4|EvenCuts4|OddCuts.4|PWMtrans.4|HiEndQ.4|BroadRes.4|'
  + 'RubberHose4|HeeghCube|NoizCube|VelctyTilt|SynthWow4|CntrySweep4|Diffuser4|MdlySweep4|StrongShimr|Acc.Vel-1|Acc.Vel-2|Vel2-Wind|Harmo|Start>EndA|'
  + 'Start>EndB|MovingPick1|MovingPick2|Mph+Trns1|0>Odds|Comb Voices|Odd-Ev Hrm|OddHrm+rez|EvnHrm+rez|MellowPeaks|AHmBnd.4|Vintage|MildQPole|Bonk>CO|'
  + 'Speaker|Expander|Separator|MildPolSwap|PoleCross.4|ApDistB6.4|TubeJam.4|Poles 1-7|2 Poles|4 Poles A|4 Poles B|4 Poles C|6 Poles|Multipole|Tracker|'
  + 'Tracker 2|Tracker 3|Tracker5ths|InFifths.4|HarmTracker|1BndPrmtrcA|1BndPrmtrcB|1BndPrmtrcC|1BndPrmtrcD|MultiMetricA|MultiMetricB|MultiMetricC|'
  + 'Omni Metric|HrmncPeaks|HrmncPeaks2|InHarMetric|HarmShifter|HarmShiftr2|HarmShiftr3|Phaser|HrmncPhaser|HrmncPhsr2|Wide Bands|New Boost|Vowel Space2|'
  + 'Vowel Space3|Oh Shaper|Ah Shaper|Oo Shaper|FrmntShaper|Piano LP.4|PianoSndBrd|Strike Cube|Clav Curves|Symphony|String Cube|Swell Cube|Quartet.4|'
  + 'Mellotron.4|Cello|Key Squeak|Pluck.4|Pick It|El Pick It|ElGuit Cube|ElGuit Pick|Breather 1|Breather 2|WindNoise 1|WindNoise 2|Blow Cube|Overblow|'
  + 'Wind Filter|FlutBreth.4|VClarinet.4|New Mute.4|Trempeto.4|SfBrzando.4|UduFilter.4|Hip Kick|Cymbal Cube|ChimeFlange|CableRing.4|TensionWire|Auto Clang|'
  + 'Dragon Claw|Spectra|RippleSheet|Clear Water|Invisible|Wine Glass|SnakeCros.4|Analog.4|Skrtch Cube|KitchenSink|Head Pan 1|Head Pan 2|Arpeggio|'
  + 'HeavyFilt.4|Noiz Cube 2|Feedback|AllPoleDist|AllPoleDst2').split('|');
export const PRESETS_RAM = ('Stereo Piano|Bowed Viola|Voices|BrassSection|Saxophone|ChorusGuitar|GuitarGrunge|Funk Bass|Warm Bass|Wurli Grand|Sunset Synth|Poly Synth|Etherium|'
  + 'Vibra Chimes|Pop Drums|Sample&Hold|Saloon Piano|MelloStrings|BreathyVoice|ImperialHrns|Flute & Oboe|XprsivEl.Gtr|GuiTar Pad|Roto Bass|Bass & Lead|'
  + 'Electric Pno|Epic Strings|SpectreSweep|KotoWhereRU|BriteMarimba|Drum Dance|Ghost Breeze|Warm Grand|Synth String|Soft Choir|Brass Stabz|Sax Duet|'
  + 'Nylon Guitar|Guitar Synth|Upright&Vibe|Comp Bass|Digi Clav|Flute Trails|Sweepstakes|ChambrMaidns|Deff Drum|Dance Beat|ReverseDrums|Wood Piano|'
  + 'String River|Miz Marthas|Soft Horns|Oral Sax|12 StrGuitar|Power Drive|Rock Bass|Synth Bass|Rock Organ|SikuSymphony|Trek String|Arpeggiate|Techno Clav|'
  + 'Human Drums|Alien Hit|Cello(s)|Viola(s)|Violin(s)|Arco Tremolo|P2 Strings|Combo String|Orch Strings|Dark Strings|Man & Woman|Stringphaze|Heavens Rise|'
  + 'Pan String|Guitar&Strgs|Flt&Symphony|Cello&Shofar|Pitz & Grand|Solo Trumpet|Trumpets|Solo Trmbone|Trombones|TrumpetBone|FanfareHorns|Fr. Horn Section|'
  + 'Woodwinds|EngHrn/Oboe|Wind & Flute|WindEnsemble|Trumpet&Oboe|Bassoon&Oboe|Horn&String|Harpsichord|Tube Attack|Latin Drums|Long Sarong|Victory|'
  + 'Plexi Mute|Banjo|Likembe|Kaleidoscpe|Jaw Harp|Sitar|Shakuhachi|Xylophone|Bottle Blow|Surdo|Big Country|Rubber World|Glass Church|Peaya Naow|Power Org|'
  + 'Yowza|Pop Sync|Kinky Sax|Bass Board|Bass Change|Mod Ular|Nose Slot|Rock Bottom|Q-Whips|Tune Me In|THX Five|Off Limits|Shimmer Top|-defPreset-').split('|');
export const PRESETS_ROM = ('Stereo Grand|HallStrings|Mixed Choir|Pop Brass|Tenor Sax|Acoustic Gtr|Electric Gtr|Funk Pops|Plexi Bass|Dirty Organ|Phantazia II|Saturn Pad|'
  + 'Vibraphone|Steel Drum|Standard Kit|Vertigo|Heaven|UltraStrings|Full Choir|Brass Falls|Flute|Stereo Mutes|Purple Tube|Jazz String|Street Moog|'
  + 'Electratyne|Power Sweep|Raw Solo|Tabla Tone|Tunable Ride|Dance Drums|AstralChimes|Pianova|Lush Strings|Vocator|L.A. Brass|Alto Sax|U-Guitar|'
  + 'Distortion|No Frets|Saw Bass|FM Piano|Sound Scape|Analog. Pad|Glock Bell|Marimba|Latin Percs|Blaster|Piano Warp|Vowel Mvment|Rolls Voyce|Funk Brass|'
  + 'Mute. Duet|Harmonix|TremGuitar|Bottom Bass|Home Bass|Synergy|El Swirlo|Hachusaki|Xylonia|Tambora|Conga Rub|Trans4mation|Solo Cello|Solo. Viola|'
  + 'Solo Violin|Quartet|Chamber|Arco Basses|Arco Celli|Arco Violas|Arco Violins|Marcato 1|Marcato 2|Legato Str|Concerto|Pizz. Basses|Pizz Celli|'
  + 'Pizz Violas|Pizz Violins|Pizzicato 1|Pizzicato 2|Trem Strings|Tremulus|Clarinova|Voyestra|Strgs/Flute|Viola/FHorn|Piccolo|Oboe|English Horn|Clarinet|'
  + 'BassClarinet|Bassoon|Cntrabssoon|Chamber Wind|SectionWinds|Orch Perc|Wood N Brass|FrenchHorn 1|FrenchHorn 2|Ensemble|Trumpet 1|Trumpet 2|Trumpet Duo|'
  + 'Harmon Mute|Trombone 1|Trombone 2|Tuba|Brass Band|Pedal Kettle|East Indian|Accordion|Harp|Siku Pad|SpiritCatchr|Sitar|Koto|Shaku Chant|NuWorldPerc|'
  + 'Waterphone|PhlooNey|Shofars|Bata Drum|Bagpipe|Didgeridoo|-defPreset-').split('|');

const D = () => [['L DelayTime', 0, 255, 60], ['R DelayTime', 0, 255, 120], ['L Tap Level', 0, 127, 100], ['R Tap Level', 0, 127, 100], ['Feedback', 0, 255, 60]];
const SWEEP = [['Min Delay', 0, 255, 36], ['LFO Rate', 0, 255, 50], ['LFO Depth', 0, 255, 50], ['Feedback', -127, 127, 40]], PHASE = [['LFO Rate', 0, 255, 60], ['LFO Depth', 0, 255, 100], ['Min Freq', 0, 255, 15], ['Feedback', -127, 127, 64]];
const verbs = ['Room', 'Warm Room', 'Small Room 1', 'Small Room 2', 'Hall 1', 'Hall 2', 'Hall 3', 'Chamber 1', 'Chamber 2', 'Plate 1', 'Plate 2'].map((n) => [n, [['Decay Time', 10, 255, 120]]]);
const early = ['Early Refl 1', 'Early Refl 2', 'Early Refl 3', 'Early Refl 4', 'Reverse ER', 'Rain', 'Shimmer'].map((n) => [n, [['Ambience', 0, 100, 50]]]);
export const EFFECTS_A = [...verbs, ...early, ['StereoFlange', SWEEP], ['Phaser', PHASE], ['StereoChorus', SWEEP], ['Delay', D()], ['Cross Delay', D()], ['Echo', D()]];
export const EFFECTS_B = [['Fuzz', [['Input Filter', 0, 255, 128], ['OutputFilter', 0, 255, 128], ['OutputVolume', 0, 127, 100]]], ['Fuzz Lite', [['Input Filter', 0, 255, 128], ['OutputFilter', 0, 255, 128]]], ['StereoFlange', SWEEP], ['Phaser', PHASE], ['StereoChorus', SWEEP], ['Delay', D()], ['Cross Delay', D()], ['RingModulate', []]];
export const HYPERS = ['Split & Layer', 'Wide Stack', 'Two Hands'], MAPS = ['Sixteen', 'Both Hands', 'Live'];
