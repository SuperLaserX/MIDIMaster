// Waldorf Quantum and Iridium: every parameter of the units' own table (OS 4.0.6), in the order patch files have them. Generated from the
// OS; docs/devices/waldorf-quantum.md. A row: key | label | kind and scope | text | default | list | older versions | models | text default.
//   kind f a number 0..1, l a place in a list, t text; scope 1 a layer, 2 a layer of a two-layer patch, 3 the patch, 4 the screen, 5 the unit
//   text: the name of its text in waldorf-quantum-texts.js ('' plain, b plain with a sign); older versions: how files of those are read
//   models: 1 not in the Quantum, 2 only in the Iridium Core. [n, rows, other]: the rows n times, # (then @, $) standing for 1..n, but `other` at those places; \x02 is a real #.

const N = ['C', 'C#/Db', 'D', 'D#/Eb', 'E', 'F', 'F#/Gb', 'G', 'G#/Ab', 'A', 'A#/Bb', 'B'];
const NOTES = Array.from({ length: 128 }, (_, i) => `${N[i % 12]}${Math.floor(i / 12) - 2}`);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));

export const LISTS = [
  ["Wavetable", "Waveform", "Particle", "Resonator", "Kernels", "Off"], // 0
  ["-24 semi", "-23 semi", "-22 semi", "-21 semi", "-20 semi", "-19 semi", "-18 semi", "-17 semi", "-16 semi", "-15 semi", "-14 semi", "-13 semi", "-12 semi", "-11 semi", "-10 semi", "-9 semi", "-8 semi", "-7 semi", "-6 semi", "-5 semi", "-4 semi", "-3 semi", "-2 semi", "-1 semi", "+0 semi", "+1 semi", "+2 semi", "+3 semi", "+4 semi", "+5 semi", "+6 semi", "+7 semi", "+8 semi", "+9 semi", "+10 semi", "+11 semi", "+12 semi", "+13 semi", "+14 semi", "+15 semi", "+16 semi", "+17 semi", "+18 semi", "+19 semi", "+20 semi", "+21 semi", "+22 semi", "+23 semi", "+24 semi"], // 1
  ["-24", "-23", "-22", "-21", "-20", "-19", "-18", "-17", "-16", "-15", "-14", "-13", "-12", "-11", "-10", "-9", "-8", "-7", "-6", "-5", "-4", "-3", "-2", "-1", "+0", "+1", "+2", "+3", "+4", "+5", "+6", "+7", "+8", "+9", "+10", "+11", "+12", "+13", "+14", "+15", "+16", "+17", "+18", "+19", "+20", "+21", "+22", "+23", "+24"], // 2
  ["No", "Yes"], // 3
  NOTES, // 4
  ["Cycle", "Global Cyc.", "Sync", "One Shot", "Ping Pong", "Global P.P."], // 5
  ["-1/32 trip", "-1/64 dotted", "-1/32", "-1/16 trip", "-1/32 dotted", "-1/16", "-1/8 trip", "-1/16 dotted", "-1/8", "-1/4 trip", "-1/8 dotted", "-1/4", "-1/4 dotted", "-1/2", "-1/2 dotted", "-1/1 = 4 beats", "-6 beats", "-8 beats", "-12 beats", "-16 beats", "-24 beats", "-32 beats", "-48 beats", "-64 beats", "-96 beats", "-128 beats", "-192 beats", "-256 beats", "-384 beats", "-512 beats", "-768 beats", "-1024 beats", "0", "1024 beats", "768 beats", "512 beats", "384 beats", "256 beats", "192 beats", "128 beats", "96 beats", "64 beats", "48 beats", "32 beats", "24 beats", "16 beats", "12 beats", "8 beats", "6 beats", "1/1 = 4 beats", "1/2 dotted", "1/2", "1/4 dotted", "1/4", "1/8 dotted", "1/4 trip", "1/8", "1/16 dotted", "1/8 trip", "1/16", "1/32 dotted", "1/16 trip", "1/32", "1/64 dotted", "1/32 trip"], // 6
  ["Resonant ", "Resonant 2", "Mallet Syn", "Square-Sweep", "Bellish", "Pulse-Sweep", "Saw-Sweep", "Mellow Saw", "Feedback", "Add Harm", "Reso 3 HP", "Wind Syn", "High Harm", "Clipper", "Organ Syn", "SquareSaw", "Formant 1", "Polated", "Transient", "Electric P", "Robotic", "Strong Harm", "Perc Organ", "ClipSweep", "Reso Harms", "2 Echoes", "Formant 2", "Formant Vocal", "Micro Sync", "Micro PWM", "Glassy", "Square HP", "Saw Sync 1", "Saw Sync 2", "Saw Sync 3", "Pulse Sync 1", "Pulse Sync 2", "Pulse Sync 3", "Sine Sync 1", "Sine Sync 2", "Sine Sync 3", "PWM Pulse", "PWM Saw", "Fuzz Wave", "Distorted", "Heavy Fuzz", "Fuzz Sync", "K+Strong 1", "K+Strong 2", "K+Strong 3", "1-2-3-4-5", "19/twenty", "Wavetrip 1", "Wavetrip 2", "Wavetrip 3", "Wavetrip 4", "Male Voice", "Low Piano", "Reso Sweep", "Xmas Bell", "FM Piano", "Fat Organ", "Vibes", "Chorus 2", "True PWM", "Upper Waves", "Alt 1", "Alt 2", "Spectrum #1", "Spectrum #2", "Spectrum #3", "Spectrum #4", "Drumloop", "Buzz", "Guiro", "Crackle", "Wire", "Metal", "Wood", "Glass", "Nave Chant", "I am Nave", "Almost anything", "Quantum", "User Osc 1"], // 7
  ["Off", "Reduce", "Truncate", "Drive", "Gain"], // 8
  ["Normal", "Legacy", "Harsh", "Dirty"], // 9
  ["Wrap", "Limit"], // 10
  ["Smooth", "Stepped", "2 Steps", "4 Steps", "8 Steps"], // 11
  ["Sawtooth", "Sine", "Triangle", "Square", "Pink Noise", "White Noise", "Pings", "Geiger"], // 12
  ["-12", "-11", "-10", "-9", "-8", "-7", "-6", "-5", "-4", "-3", "-2", "-1", "+0", "+1", "+2", "+3", "+4", "+5", "+6", "+7", "+8", "+9", "+10", "+11", "+12"], // 13
  ["Running", "Reset"], // 14
  ["Random", "Cluster", "Spread", "Mapped", "Mapped Random"], // 15
  range(0, 24), // 16
  ["Continuous", "Ping-Pong", "One Shot", "Global"], // 17
  ["1", "2", "3", "4", "5", "6", "7", "8"], // 18
  ["Granular", "Live Granular", "Normal"], // 19
  ["Round Robin", "Reverse Robin", "Ping Pong", "Random Robin", "Random"], // 20
  ["Peak Mod", "Sin Mod", "Saw-Square", "Sin-Saw", "Modulo"], // 21
  ["Stretch", "Stiffness"], // 22
  range(1, 16), // 23
  ["Off", "K1 Level", "K1 OutPan", "K1 Pitch", "K1 Freq Offset", "K1 Feedback", "K1 WTB Pos", "K1 Wavetable", "K1 Attack", "K1 Decay", "K1 Sustain", "K2 Level", "K2 OutPan", "K2 Pitch", "K2 Freq Offset", "K2 Feedback", "K2 WTB Pos", "K2 Wavetable", "K2 Attack", "K2 Decay", "K2 Sustain", "K3 Level", "K3 OutPan", "K3 Pitch", "K3 Freq Offset", "K3 Feedback", "K3 WTB Pos", "K3 Wavetable", "K3 Attack", "K3 Decay", "K3 Sustain", "K4 Level", "K4 OutPan", "K4 Pitch", "K4 Freq Offset", "K4 Feedback", "K4 WTB Pos", "K4 Wavetable", "K4 Attack", "K4 Decay", "K4 Sustain", "K5 Level", "K5 OutPan", "K5 Pitch", "K5 Freq Offset", "K5 Feedback", "K5 WTB Pos", "K5 Wavetable", "K5 Attack", "K5 Decay", "K5 Sustain", "K6 Level", "K6 OutPan", "K6 Pitch", "K6 Freq Offset", "K6 Feedback", "K6 WTB Pos", "K6 Wavetable", "K6 Attack", "K6 Decay", "K6 Sustain"], // 24
  ["Off", "On"], // 25
  ["Sine", "Wavetable", "Saw", "Saw Up", "Square", "Triangle", "Reso", "White Noise", "Pink Noise"], // 26
  ["Linear", "Quad", "dB"], // 27
  ["Ratio", "Sub-Ratio", "Ratio + Offset", "Semitones", "Fixed", "LFO"], // 28
  ["-", "K2", "K3", "K4", "K5", "K6"], // 29
  ["Phase FM", "True FM", "Ring", "AM", "WT Pos"], // 30
  ["[Out]", "Out"], // 31
  ["[Solo]", "Solo"], // 32
  ["Resonant ", "Resonant 2", "Mallet Syn", "Square-Sweep", "Bellish", "Pulse-Sweep", "Saw-Sweep", "Mellow Saw", "Feedback", "Add Harm", "Reso 3 HP", "Wind Syn", "High Harm", "Clipper", "Organ Syn", "SquareSaw", "Formant 1", "Polated", "Transient", "Electric P", "Robotic", "Strong Harm", "Perc Organ", "ClipSweep", "Reso Harms", "2 Echoes", "Formant 2", "Formant Vocal", "Micro Sync", "Micro PWM", "Glassy", "Square HP", "Saw Sync 1", "Saw Sync 2", "Saw Sync 3", "Pulse Sync 1", "Pulse Sync 2", "Pulse Sync 3", "Sine Sync 1", "Sine Sync 2", "Sine Sync 3", "PWM Pulse", "PWM Saw", "Fuzz Wave", "Distorted", "Heavy Fuzz", "Fuzz Sync", "K+Strong 1", "K+Strong 2", "K+Strong 3", "1-2-3-4-5", "19/twenty", "Wavetrip 1", "Wavetrip 2", "Wavetrip 3", "Wavetrip 4", "Male Voice", "Low Piano", "Reso Sweep", "Xmas Bell", "FM Piano", "Fat Organ", "Vibes", "Chorus 2", "True PWM", "Upper Waves", "Alt 1", "Alt 2", "Spectrum #1", "Spectrum #2", "Spectrum #3", "Spectrum #4", "Drumloop", "Buzz", "Guiro", "Crackle", "Wire", "Metal", "Wood", "Glass", "Nave Chant", "I am Nave", "Almost anything", "Quantum"], // 33
  ["-", "K1", "K3", "K4", "K5", "K6"], // 34
  ["-", "K1", "K2", "K4", "K5", "K6"], // 35
  ["-", "K1", "K2", "K3", "K5", "K6"], // 36
  ["-", "K1", "K2", "K3", "K4", "K6"], // 37
  ["-", "K1", "K2", "K3", "K4", "K5"], // 38
  ["Resonant ", "Resonant 2", "Mallet Syn", "Square-Sweep", "Bellish", "Pulse-Sweep", "Saw-Sweep", "Mellow Saw", "Feedback", "Add Harm", "Reso 3 HP", "Wind Syn", "High Harm", "Clipper", "Organ Syn", "SquareSaw", "Formant 1", "Polated", "Transient", "Electric P", "Robotic", "Strong Harm", "Perc Organ", "ClipSweep", "Reso Harms", "2 Echoes", "Formant 2", "Formant Vocal", "Micro Sync", "Micro PWM", "Glassy", "Square HP", "Saw Sync 1", "Saw Sync 2", "Saw Sync 3", "Pulse Sync 1", "Pulse Sync 2", "Pulse Sync 3", "Sine Sync 1", "Sine Sync 2", "Sine Sync 3", "PWM Pulse", "PWM Saw", "Fuzz Wave", "Distorted", "Heavy Fuzz", "Fuzz Sync", "K+Strong 1", "K+Strong 2", "K+Strong 3", "1-2-3-4-5", "19/twenty", "Wavetrip 1", "Wavetrip 2", "Wavetrip 3", "Wavetrip 4", "Male Voice", "Low Piano", "Reso Sweep", "Xmas Bell", "FM Piano", "Fat Organ", "Vibes", "Chorus 2", "True PWM", "Upper Waves", "Alt 1", "Alt 2", "Spectrum #1", "Spectrum #2", "Spectrum #3", "Spectrum #4", "Drumloop", "Buzz", "Guiro", "Crackle", "Wire", "Metal", "Wood", "Glass", "Nave Chant", "I am Nave", "Almost anything", "Quantum", "User Osc 2"], // 39
  ["Resonant ", "Resonant 2", "Mallet Syn", "Square-Sweep", "Bellish", "Pulse-Sweep", "Saw-Sweep", "Mellow Saw", "Feedback", "Add Harm", "Reso 3 HP", "Wind Syn", "High Harm", "Clipper", "Organ Syn", "SquareSaw", "Formant 1", "Polated", "Transient", "Electric P", "Robotic", "Strong Harm", "Perc Organ", "ClipSweep", "Reso Harms", "2 Echoes", "Formant 2", "Formant Vocal", "Micro Sync", "Micro PWM", "Glassy", "Square HP", "Saw Sync 1", "Saw Sync 2", "Saw Sync 3", "Pulse Sync 1", "Pulse Sync 2", "Pulse Sync 3", "Sine Sync 1", "Sine Sync 2", "Sine Sync 3", "PWM Pulse", "PWM Saw", "Fuzz Wave", "Distorted", "Heavy Fuzz", "Fuzz Sync", "K+Strong 1", "K+Strong 2", "K+Strong 3", "1-2-3-4-5", "19/twenty", "Wavetrip 1", "Wavetrip 2", "Wavetrip 3", "Wavetrip 4", "Male Voice", "Low Piano", "Reso Sweep", "Xmas Bell", "FM Piano", "Fat Organ", "Vibes", "Chorus 2", "True PWM", "Upper Waves", "Alt 1", "Alt 2", "Spectrum #1", "Spectrum #2", "Spectrum #3", "Spectrum #4", "Drumloop", "Buzz", "Guiro", "Crackle", "Wire", "Metal", "Wood", "Glass", "Nave Chant", "I am Nave", "Almost anything", "Quantum", "User Osc 3"], // 40
  ["Top-L", "Top-R", "Center", "Bottom-L", "Bottom-R"], // 41
  ["1", "2", "3", "4", "5", "6"], // 42
  range(1, 12), // 43
  ["Bypass", "Drive", "Gain", "Comb+", "Comb-", "Bit Crusher", "Ring Mod", "Nave LP24", "PPG LP24", "Largo LP24", "SVF LP24", "Nave LP12", "PPG LP12", "Largo LP12", "SVF LP12", "Nave HP24", "Largo HP24", "SVF HP24", "Nave HP12", "Largo HP12", "SVF HP12", "Nave BP24", "Largo BP24", "SVF BP24", "Nave BP12", "Largo BP12", "SVF BP12", "Nave Notch24", "Largo Notch24", "Nave Notch12", "Largo Notch12", "Formant 1", "Formant 2", "Formant 3"], // 44
  ["Svf", "Raiser", "Largo", "Nave", "PPG", "Quantum"], // 45
  ["12dB LP", "12dB sat. LP", "12dB dirty LP", "24dB LP", "24dB sat. LP", "24dB dirty LP", "12dB HP", "12dB sat. HP", "12dB dirty HP", "24dB HP", "24dB sat. HP", "24dB dirty HP", "12dB BP", "12dB sat. BP", "12dB dirty BP", "24dB BP", "24dB sat. BP", "24dB dirty BP"], // 46
  ["Active", "Bypass", "Off"], // 47
  ["Single", "Boost", "Twin Peaks", "Escaping", "Opposition", "Endless", "Independent", "Linked"], // 48
  ["Neutral", "Medium", "Strong"], // 49
  ["Analog", "Digital"], // 50
  ["Former > Filter", "Filter > Former", "Parallel"], // 51
  ["Main", "VCA", "DF 0 Fil 100", "DF 5 Fil 95", "DF 10 Fil 90", "DF 15 Fil 85", "DF 20 Fil 80", "DF 25 Fil 75", "DF 30 Fil 70", "DF 35 Fil 65", "DF 40 Fil 60", "DF 45 Fil 55", "DF 50 Fil 50", "DF 55 Fil 45", "DF 60 Fil 40", "DF 65 Fil 35", "DF 70 Fil 30", "DF 75 Fil 25", "DF 80 Fil 20", "DF 85 Fil 15", "DF 90 Fil 10", "DF 95 Fil 5", "DF 100 Fil 0"], // 52
  ["Exp", "RC", "Lin"], // 53
  ["Exp", "Exp alt", "Lin"], // 54
  ["-", "AD Loop", "ADSR Loop"], // 55
  ["1024 beats", "768 beats", "512 beats", "384 beats", "256 beats", "192 beats", "128 beats", "96 beats", "64 beats", "48 beats", "32 beats", "24 beats", "16 beats", "12 beats", "8 beats", "6 beats", "1/1 = 4 beats", "1/2 dotted", "1/2", "1/4 dotted", "1/4", "1/8 dotted", "1/4 trip", "1/8", "1/16 dotted", "1/8 trip", "1/16", "1/32 dotted", "1/16 trip", "1/32", "1/64 dotted", "1/32 trip"], // 56
  ["Poly", "Global", "Single Trig"], // 57
  ["Sine", "Triangle", "Square", "Saw (down)", "Saw (up)", "S&H"], // 58
  ["Bipolar", "Unipolar"], // 59
  ["Poly", "Global", "Envelope"], // 60
  ["Lin", "Step", "Cos", "Saw", "Curve"], // 61
  range(2, 32), // 62
  range(1, 32), // 63
  ["Off", "Amp Env", "Filter1 Env", "Filter2 Env", "Free Env1", "Free Env2", "Free Env3", "LFO 1", "LFO 2", "LFO 3", "LFO 4", "LFO 5", "LFO 6", "Komplex", "Wheel", "Pitch Bend", "Per-Note Pitch Bend", "After Touch", "MPE Y Axis", "Pedal", "Expression", "Breath Control", "CC 22", "CC 23", "CC 24", "CC 25", "CC 26", "CC 27", "CC 28", "CC 29", "CC 30", "CC 31", "Keytrack", "Velocity", "Release Velocity", "Voice Number", "Unisono Idx", "Poly Idx", "Rand Trig", "Rand Trig Bipol", "Constant", "Mod Pad X", "Mod Pad Y", "SeqParam 1", "SeqParam 2", "SeqParam 3", "SeqParam 4", "SeqParam 5", "SeqParam 6", "SeqParam 7", "SeqParam 8", "CV 1", "CV 2", "CV 3", "CV 4", "CV Start", "CV Gate", "Pot 1", "Pot 2", "Pot 3", "Pot 4"], // 64
  ["Off", "Pitch", "Osc1 Pitch", "Osc2 Pitch", "Osc3 Pitch", "Osc1 Mix", "Osc2 Mix", "Osc3 Mix", "Osc1 Pan", "Osc2 Pan", "Osc3 Pan", "WT1 Position", "WT1 Travel", "WT1 Spectrum", "WT1 Noisy", "WT1 Brilliance", "WT1 FX", "WT1 Table", "WF1 Warp", "WF1 Sync", "WF1 Detune", "PT1 Length", "PT1 Gate", "PT1 Jitter", "PT1 Attack", "PT1 Decay", "PT1 Pos", "PT1 Travel", "PT1 PSpread", "Osc1 Samp Start", "RS1 Timbre", "RS1 Exciter", "RS1 Spread", "RS1 Q", "KN1 Top-Left", "KN1 Top-Right", "KN1 Center", "KN1 Bottom-Left", "KN1 Bottom-Right", "WT2 Position", "WT2 Travel", "WT2 Spectrum", "WT2 Noisy", "WT2 Brilliance", "WT2 FX", "WT2 Table", "WF2 Warp", "WF2 Sync", "WF2 Detune", "PT2 Length", "PT2 Gate", "PT2 Jitter", "PT2 Attack", "PT2 Decay", "PT2 Pos", "PT2 Travel", "PT2 PSpread", "Osc2 Samp Start", "RS2 Timbre", "RS2 Exciter", "RS2 Spread", "RS2 Q", "KN2 Top-Left", "KN2 Top-Right", "KN2 Center", "KN2 Bottom-Left", "KN2 Bottom-Right", "WT3 Position", "WT3 Travel", "WT3 Spectrum", "WT3 Noisy", "WT3 Brilliance", "WT3 FX", "WT3 Table", "WF3 Warp", "WF3 Sync", "WF3 Detune", "PT3 Length", "PT3 Gate", "PT3 Jitter", "PT3 Attack", "PT3 Decay", "PT3 Pos", "PT3 Travel", "PT3 PSpread", "Osc3 Samp Start", "RS3 Timbre", "RS3 Exciter", "RS3 Spread", "RS3 Q", "KN3 Top-Left", "KN3 Top-Right", "KN3 Center", "KN3 Bottom-Left", "KN3 Bottom-Right", "DF Amount", "DF Color", "DF Tilt", "DF Pan", "DF Level", "Filter1 Cutoff", "Filter1 Reso", "Filter1 Pan", "Filter1 Level", "Filter2 Cutoff", "Filter2 Reso", "Filter2 Pan", "Filter2 Level", "VCA", "AmpEnv Attack", "AmpEnv Decay", "AmpEnv Sustain", "AmpEnv Release", "Filt1Env Attack", "Filt1Env Decay", "Filt1Env Sustain", "Filt1Env Release", "Filt2Env Attack", "Filt2Env Decay", "Filt2Env Sustain", "Filt2Env Release", "Free1Env Attack", "Free1Env Decay", "Free1Env Sustain", "Free1Env Release", "Free2Env Attack", "Free2Env Decay", "Free2Env Sustain", "Free2Env Release", "Free3Env Attack", "Free3Env Decay", "Free3Env Sustain", "Free3Env Release", "FX1 DryWet", "FX1 Control", "FX2 DryWet", "FX2 Control", "FX3 DryWet", "FX3 Control", "FX4 DryWet", "FX4 Control", "FX5 DryWet", "FX5 Control", "Volume", "Pan", "LFO1 Speed", "LFO2 Speed", "LFO3 Speed", "LFO4 Speed", "LFO5 Speed", "LFO6 Speed", "LFO1 Gain", "LFO2 Gain", "LFO3 Gain", "LFO4 Gain", "LFO5 Gain", "LFO6 Gain", "Komplex Speed", "Komplex Blend", "Komplex Entropy", "Komplex Warp", "Komplex Gain", "Glide Rate", "Tremolo Depth", "Tremolo Speed", "Chorus DryWet", "Chorus Depth", "Chorus Speed", "Chorus Feedback", "Phaser DryWet", "Phaser Depth", "Phaser Speed", "Phaser Feedback", "Phaser Spread", "Flanger DryWet", "Flanger Depth", "Flanger Speed", "Flanger Feedback", "Reverb Gain", "Reverb Time", "Reverb Color", "Delay DryWet", "Delay Feedback", "Delay Time L", "Delay Time R", "EQ DryWet", "EQ FreqShift", "Drive DryWet", "Drive Amount", "Drive Gain", "Compress Ratio", "Compress Thresh", "FX Lane 1 Level", "FX Lane 2 Level", "FX Lane 3 Level", "Arp/Seq RelGate", "Arp/Seq Swing", "Seq Length"], // 65
  ["Disabled", "Active"], // 66
  range(1, 40), // 67
  ["Off", "12", "24", "48", "96", "external"], // 68
  ["5 serial", "2 + 3", "1 + 4", "1 + 2 + 2", "1 + 1 + 3", "1 > 2 + 2", "3 > 1 + 1"], // 69
  ["Off", "Tremolo", "Phaser", "Chorus", "Flanger", "Delay", "Reverb", "EQ", "Drive", "Compressor"], // 70
  ["Active", "Bypass"], // 71
  ["Sine", "Triangle", "Square"], // 72
  ["2", "4", "6", "8"], // 73
  ["Triangle", "Sine"], // 74
  ["2", "4", "8", "12", "16"], // 75
  ["Nave", "PPG"], // 76
  ["1/32", "1/16 triplet", "1/32 dotted", "1/16", "1/8 triplet", "1/16 dotted", "1/8", "1/4 triplet", "1/8 dotted", "1/4", "1/4 + 1/16", "1/2 triplet", "1/4 dotted", "1/4 + 1/4 triplet", "1/4 double-dot.", "1/2"], // 77
  ["PNP", "Tube", "PickUp", "Diode", "Crunch", "Cuff"], // 78
  ["Off", "CC 0", "CC 1", "CC 2", "CC 3", "CC 4", "CC 5", "CC 6", "CC 7", "CC 8", "CC 9", "CC 10", "CC 11", "CC 12", "CC 13", "CC 14", "CC 15", "CC 16", "CC 17", "CC 18", "CC 19", "CC 20", "CC 21", "CC 22", "CC 23", "CC 24", "CC 25", "CC 26", "CC 27", "CC 28", "CC 29", "CC 30", "CC 31", "CC 32", "CC 33", "CC 34", "CC 35", "CC 36", "CC 37", "CC 38", "CC 39", "CC 40", "CC 41", "CC 42", "CC 43", "CC 44", "CC 45", "CC 46", "CC 47", "CC 48", "CC 49", "CC 50", "CC 51", "CC 52", "CC 53", "CC 54", "CC 55", "CC 56", "CC 57", "CC 58", "CC 59", "CC 60", "CC 61", "CC 62", "CC 63", "CC 64", "CC 65", "CC 66", "CC 67", "CC 68", "CC 69", "CC 70", "CC 71", "CC 72", "CC 73", "CC 74", "CC 75", "CC 76", "CC 77", "CC 78", "CC 79", "CC 80", "CC 81", "CC 82", "CC 83", "CC 84", "CC 85", "CC 86", "CC 87", "CC 88", "CC 89", "CC 90", "CC 91", "CC 92", "CC 93", "CC 94", "CC 95", "CC 96", "CC 97", "CC 98", "CC 99", "CC 100", "CC 101", "CC 102", "CC 103", "CC 104", "CC 105", "CC 106", "CC 107", "CC 108", "CC 109", "CC 110", "CC 111", "CC 112", "CC 113", "CC 114", "CC 115", "CC 116", "CC 117", "CC 118", "CC 119"], // 79
  ["Onset", "Legato"], // 80
  ["Poly", "Mono"], // 81
  ["Mono AT", "Poly AT"], // 82
  ["Internal", "External", "MIDI Clock", "CV Clock"], // 83
  ["Off", "Active"], // 84
  ["Off", "Arp", "Sequencer", "Param Seq", "Pad Trigger"], // 85
  ["Off", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16"], // 86
  ["1/1", "1/2 dotted", "1/2", "1/4 dotted", "1/4", "1/8 dotted", "1/4 trip", "1/8", "1/16 dotted", "1/8 trip", "1/16", "1/32 dotted", "1/16 trip", "1/32", "1/64 dotted", "1/32 trip", "1/64"], // 87
  range(1, 31), // 88
  ["Up", "Down", "Up ^ Down", "Up - Down", "Down v Up", "Down - Up", "Random"], // 89
  ["1 oct", "2 oct", "3 oct", "4 oct"], // 90
  ["As Played", "Reverse", "Key Lo>Hi", "Key Hi>Lo", "Velo Lo>Hi", "Velo Hi>Lo", "Chord"], // 91
  ["Each Note", "First Note", "Last Note"], // 92
  ["Mono", "Poly Follow", "Poly Skip", "Poly Trans", "Poly Trans Skip", "Poly Trans Skip Below", "Poly Lag"], // 93
  ["1 Voices", "2 Voices", "3 Voices", "4 Voices"], // 94
  ["Follow 0", "Follow 1", "Follow 2", "Follow 3", "Follow 4"], // 95
  ["Skip 0", "Skip 1", "Skip 2", "Skip 3"], // 96
  ["Transpose 0", "Transpose 1", "Transpose 2", "Transpose 3", "Transpose 4", "Transpose 5", "Transpose 6", "Transpose 7", "Transpose 8", "Transpose 9", "Transpose 10", "Transpose 11", "Transpose 12"], // 97
  ["Forward", "Backward", "Ping-Pong", "Forw-Back", "One-Shot"], // 98
  range(1, 64), // 99
  ["Chromatic", "Whole Tone", "Diminished", "Maj Penta", "Min Penta", "Major", "Minor", "Dorian", "Phrygian", "Lydian", "Mixolydian", "Locrian", "Melo Min Asc", "Harmonic Min", "Lydian Aug", "Lydian Dom", "Mixolyd 6b", "Half-Dim", "Altered", "Blues Minor", "Blues Major", "Octatonic", "Min 3 + Min 2", "4th + Min 2"], // 100
  ["Transpose", "C", "C#/Db", "D", "D#/Eb", "E", "F", "F#/Gb", "G", "G#/Ab", "A", "A#/Bb", "B"], // 101
  ["First Step", "No Reset", "Random"], // 102
  ["Notes", "Scale", "Chord"], // 103
  ["Oct -2", "Oct -1", "Oct 0", "Oct 1", "Oct 2", "Oct 3", "Oct 4", "Oct 5", "Oct 6", "Oct 7", "Oct 8"], // 104
  ["Latch Off", "Latch On"], // 105
  ["Multi", "Single"], // 106
  ["C", "C#/Db", "D", "D#/Eb", "E", "F", "F#/Gb", "G", "G#/Ab", "A", "A#/Bb", "B"], // 107
  ["Free", "In Scale"], // 108
  ["Row 1 Col 1", "Row 1 Col 2", "Row 1 Col 3", "Row 1 Col 4", "Row 2 Col 1", "Row 2 Col 2", "Row 2 Col 3", "Row 2 Col 4", "Row 3 Col 1", "Row 3 Col 2", "Row 3 Col 3", "Row 3 Col 4", "Row 4 Col 1", "Row 4 Col 2", "Row 4 Col 3", "Row 4 Col 4"], // 109
  ["(Note 1)", "Note 1"], // 110
  ["(Note 2)", "Note 2"], // 111
  ["(Note 3)", "Note 3"], // 112
  ["(Note 4)", "Note 4"], // 113
  ["Major", "Minor", "Sus 4", "Dimin", "Aug", "Fourth", "Maj 7", "Min 7", "Dom 7", "Sus 4/7", "Maj 6", "Half-Dim", "Dim 7", "Aug b7", "Aug maj7", "Dom b5/7", "Min +7"], // 114
  ["Root", "1. Inversion", "2. Inversion", "3. Inversion", "Split 2", "Split 3", "Split 2 4 6 8", "Split 1 3 5 7"], // 115
  ["LR Up", "LR Down", "RL Up", "RL Down", "Up LR", "Down LR", "Up RL", "Down RL", "Random Walk", "Random Step", "Random Jump"], // 116
  ["-2", "-1", "0", "+1", "+2", "-3", "+3"], // 117
  ["Off", "2", "3", "4", "5", "6", "7", "8"], // 118
  ["Patch", "Global"], // 119
  ["16 Voices: Analog Preferred", "16 Voices: Round Robin", "16 Voices: Alternating", "8 Voices: Analog Only", "16 Voices: Digital Only"], // 120
  ["Off", "Main Output", "Aux Output", "FX Layer 1", "Filter L1", "Former L1", "FX Layer 2", "Filter L2", "Former L2"], // 121
  ["Single", "Split", "Layered"], // 122
  ["Layered", "Round Robin", "Random Robin"], // 123
  ["Both", "Layer 1", "Layer 2", "Selected"], // 124
  ["Individual Layer", "Global by Layer 1", "Global by Layer 2"], // 125
  range(1, 16), // 126
  NOTES.slice(36, 97), // 127
  range(1, 300), // 128
  ["1", "2", "3"], // 129
  ["No", "Yes", "Mods Only"], // 130
  range(0, 127), // 131
  ["Off", "On", "PingPong"], // 132
  ["Forward", "Backward"], // 133
  range(1, 17), // 134
  ["Wave", "Spectrum", "Process"], // 135
  ["Linear", "Cosine", "Sine", "None"], // 136
  ["Sine", "Triangle", "Square", "Saw Down", "Saw Up"], // 137
  ["Hard Sync", "FM"], // 138
  ["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""], // 139
  ["All", "Arp", "Sequenced", "Param Sequence", "Pad Trigger", "Mono", "Single Layer", "Split Layer", "Layered"], // 140
  ["Interval", "Step", "Ratio", "Skip"], // 141
  ["Repeat", "RepeatRatio"], // 142
  range(0, 119), // 143
  ["LFOs", "Wavetable Osc", "Waveform Osc", "Particle Osc", "Resonator Osc", "Filter 1", "Filter 2", "Digital Former", "Komplex", "Envelopes", "Effects", "Glide", "Mod Targets", "Active Target", "Mod Sources", "Positive Mod", "Negative Mod", "Zero Mod", "Load", "Save", "Mod Assign", "Perform", "Layer", "Global", "Layer 1", "Layer 2", "Kernels Osc", "Master", "Pads", "Macros", "Pots", "Sample Core", "Pattern Seq", "Control"], // 144
  ["Red", "Green", "Blue", "Yellow", "Magenta", "Cyan"], // 145
  ["1/1", "1/2", "1/4", "1/6", "1/8", "1/12", "1/16", "1/24", "1/32", "1/48"], // 146
  ["Main", "Aux", "Input"], // 147
  ["Manual", "Note", "Signal"], // 148
  range(0, 34), // 149
  range(0, 20), // 150
  ["LFO 1", "LFO 2", "LFO 3", "LFO 4", "LFO 5", "LFO 6"], // 151
  ["Filt 1", "Filt 2", "Free 2", "Amp", "Free 1", "Free 3"], // 152
];

// what a model has of a list, where it is not the whole: list -> model -> places in its order
export const LIST_OF = {64: {quantum: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50], iridium: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56], keyboard: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56], core: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 57, 58, 59, 60, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52]}, 83: {quantum: [0, 1], iridium: [0, 2, 3], keyboard: [0, 2, 3], core: [0, 2, 3]}, 109: {core: [0, 1, 4, 5, 8, 9, 12, 13]}, 117: {quantum: [0, 1, 2, 3, 4], iridium: [0, 1, 2, 3, 4], keyboard: [5, 0, 1, 2, 3, 4, 6], core: [0, 1, 2, 3, 4]}, 121: {iridium: [0, 1, 3, 4, 5, 6, 7, 8], keyboard: [0, 1, 3, 4, 5, 6, 7, 8], core: [0, 1, 3, 4, 5, 6, 7, 8]}, 126: {core: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]}, 127: {keyboard: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48]}, 144: {quantum: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26], iridium: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28], keyboard: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 29]}, 147: {iridium: [0, 2], keyboard: [0, 2], core: [0, 2]}, 149: {iridium: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], keyboard: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25], core: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]}};

// defaults (d) and labels (l) that are not the Quantum's
export const DIFF = {"iridium": {"FilterLevel": {l: "Filter1 Level"}, "FilterLink": {d: 6}, "FilterDomain": {d: 1}, "PlayerMode": {d: 0}}, "keyboard": {"FilterLevel": {l: "Filter1 Level"}, "FilterLink": {d: 6}, "FilterDomain": {d: 1}, "LayerSplitMaxKey": {d: 48}}, "core": {"FilterLevel": {l: "Filter1 Level"}, "FilterLink": {d: 6}, "FilterDomain": {d: 1}, "PlayerMode": {d: 0}, "IRPadSelectedNote1": {l: "Note 1"}, "LayerVoices": {d: 5}}};

const ROWS = [
  [3, [
    "Osc#Type|Type|l1||5|0", "Osc#CoarsePitch|Semitones|l1||24|1", "Osc#FinePitch|Fine Pitch|f1|cents|0.5", "Osc#PitchBendRange|PB Range #|l1||36|2",
    "Osc#Keytrack|Pitch Keytrack|f1|keytrack|0.75", "Osc#Vol|Osc# Vol|f1|vol|0", "Osc#Pan|Osc# Pan|f1|pan|0.5", "Osc#ForceRetrigger|Mono Retrig|l1||0|3",
    "Osc#MinNote|Min Note|l1||0|4", "Osc#MaxNote|Max Note|l1||127|4", "Osc#WavetablePosition|Position|f1|wtpos|0", "Osc#WavetablePhase|Phase|f1|phase|0",
    "Osc#WavetableSpectrum|Spectrum|f1|spectrum|0.5", "Osc#WavetableNoisy|Noisy|f1|pct|0", "Osc#WavetableBrilliance|Brilliance|f1|pct|0",
    "Osc#WavetableKeytrack|Keytrack|f1|pct|1", "Osc#WavetableTravel|Travel|f1|travel|0.5", "Osc#WavetableTravelMode|Travel Mode|l1||4|5",
    "Osc#WavetableTravelSyncRatio|Travel Sync|l1||42|6", "Osc#WavetableTable|Wavetable|l1||0|7", "Osc#WavetableTableChanged|Wavetable Changed|f4||0",
    "Osc#WavetableDrive|FX|f1|wtdrive|0", "Osc#WavetableFXType|FX Type|l1||2|8", "Osc#WavetableMode|Mode|l1||0|9", "Osc#WavetableLimited|Limit|l1||1|10",
    "Osc#WavetableStepped|Stepped|l1||0|11", "Osc#WaveformShape|Shape|l1||0|12", "Osc#WaveformDesity|Count|f1|density|0", "Osc#WaveformSpread|Detune|f1|spread|0.25",
    "Osc#WaveformPW|Warp|f1|pct|0.5",
    [4, [
      "Osc#WaveformSemitone@|Semitone @|l1||12|13",
    ]],
    "Osc#WaveformStereoWidth|Stereo|f1|stereo|0.5", "Osc#WaveformSync|Sync|f1|sync|0", "Osc#WaveformResetPhase|Phase|l1||0|14", "Osc#ParticlePitchSpread|Pitch Spread|f1||0.1",
    "Osc#ParticlePitchMode|Pitch Mode|l1||1|15",
    [6, [
      "Osc#ParticlePitchMapVal@|Semitone @|l1||0|16",
    ]],
    "Osc#ParticlePitchJitter|Pitch Jitter|f1|jitter|0", "Osc#ParticlePos|Position|f1||0.1", "Osc#ParticlePosSpread|Pos Jitter|f1||0.3", "Osc#ParticleTravel|Travel|f1|bi|0.5",
    "Osc#ParticleTravelMode|Travel Mode|l1||0|17", "Osc#ParticleLength|Length|f1|plength|0.125||plen", "Osc#ParticleGate|Gate Length|f1|pgate|1",
    "Osc#ParticleJitter|Grain Jitter|f1|pct|0", "Osc#ParticleAttack|Attack|f1||0.25", "Osc#ParticleDecay|Decay|f1||0.25", "Osc#ParticleCount|Grain Poly|l1||3|18",
    "Osc#ParticleStereoWidth|Stereo Width|f1|stereo|0.5", "Osc#ParticleSampleMode|Mode|l1||2|19", "Osc#ParticleGain|Overall Gain|f1|pgain|0.1",
    "Osc#ParticleSelectionRule|Rule|l1||0|20", "Osc#ResonatorColor|Timbre|f1||0.5", "Osc#ResonatorColorMode|Timbre Mode|l1||0|21",
    "Osc#ResonatorColorSkew|Spectrum Skew|f1||0.25", "Osc#ResonatorDensity|Q|f1||0.68", "Osc#ResonatorTimbre|Q Curve|f1||0.32", "Osc#ResonatorSpread|Spread|f1|bi|0.5",
    "Osc#ResonatorSpreadMode|Spread Mode|l1||0|22", "Osc#ResonatorNoisy|Exciter|f1||0", "Osc#ResonatorModes|Modes|f1|pct|1", "Osc#ResonatorEnvAttack|Attack|f1||0",
    "Osc#ResonatorEnvDecay|Decay|f1||0.1", "Osc#ResonatorHiCut|HiCut|f1||0.1", "Osc#ResonatorStereoWidth|Stereo|f1|stereo|0.25", "Osc#ResonatorF0Boost|F0 Boost|f1||0.15",
    "Osc#ResonatorRepeats|Repeats|l1||0|23", "Osc#ResonatorRepeatAccel|Acceleration|f1|bi|0.5",
    [5, [
      "V4Osc#Macro@|Top-L|f1|pct|0", "V4Osc#Macro@Name|Name|t1||0||||546f702d4c",
      [6, [
        "V4Osc#Macro@Dest$|Macro@ Dest$|l1||0|24", "V4Osc#Macro@Amount$|Macro@ Amnt$|f1|bi|0.5",
      ]],
    ], {
      14: "V4Osc#Macro2|Top-R|f1|pct|0",
      15: "V4Osc#Macro2Name|Name|t1||0||||546f702d52",
      28: "V4Osc#Macro3|Center|f1|pct|0",
      29: "V4Osc#Macro3Name|Name|t1||0||||43656e746572",
      42: "V4Osc#Macro4|Bottom-L|f1|pct|0",
      43: "V4Osc#Macro4Name|Name|t1||0||||426f74746f6d2d4c",
      56: "V4Osc#Macro5|Bottom-R|f1|pct|0",
      57: "V4Osc#Macro5Name|Name|t1||0||||426f74746f6d2d52",
    }],
    "V4Osc#TemplateName|Name|t1||0||||437573746f6d",
    [6, [
      "V4Osc#Kernel@Active|K@ Active|l1||1|25", "V4Osc#Kernel@Type|K@ Type|l1||0|26", "V4Osc#Kernel@Level|K@ Level|f1|pct2|0.5",
      "V4Osc#Kernel@LevelScale|K@ LevelScale|l1||1|27", "V4Osc#Kernel@VeloDepth|K@ VeloDepth|f1|pct|0", "V4Osc#Kernel@Ratio|K@ Ratio|f1|ratio|0",
      "V4Osc#Kernel@Detune|K@ Detune|f1|detune|0.5", "V4Osc#Kernel@PitchMode|K@ PitchMode|l1||0|28", "V4Osc#Kernel@ModSrc|K@ ModSrc 1|l1||0|29",
      "V4Osc#Kernel@ModSrc2|K@ ModSrc 2|l1||0|29", "V4Osc#Kernel@ModSrc3|K@ ModSrc 3|l1||0|29", "V4Osc#Kernel@ModType|K@ ModType|l1||0|30",
      "V4Osc#Kernel@Feedback|K@ Feedback|f1|pct|0", "V4Osc#Kernel@Attack|K@ Attack|f1|katt|0", "V4Osc#Kernel@Decay|K@ Decay|f1|kdec|0.1",
      "V4Osc#Kernel@Level1|K@ Level1|f1|pct|1", "V4Osc#Kernel@Decay2|K@ Decay2|f1|kdec|0.1", "V4Osc#Kernel@Sustain|K@ Sustain|f1|pct|1",
      "V4Osc#Kernel@Release|K@ Release|f1|krel|0.5", "V4Osc#Kernel@OutDest|K@ OutDest|l1||0|31", "V4Osc#Kernel@OutPan|K@ OutPan|f1|pan|0.5",
      "V4Osc#Kernel@Solo|K@ Solo|l4||0|32", "V4Osc#Kernel@Phase|K@ Phase|f1|phase|0", "V4Osc#Kernel@LowBias|K@ LowBias|f1|bi|0.5", "V4Osc#Kernel@LowSplit|K@ LowSplit|l1||48|4",
      "V4Osc#Kernel@HighBias|K@ HighBias|f1|bi|0.5", "V4Osc#Kernel@HighSplit|K@ HighSplit|l1||72|4", "V4Osc#Kernel@Wavetable|K@ Wavetable|l1||0|33",
      "V4Osc#Kernel@WtbPos|K@ WTB Pos|f1|wtposk|0",
    ], {
      2: "V4Osc#Kernel1Level|K1 Level|f1|pct2|0.25",
      37: "V4Osc#Kernel2ModSrc|K2 ModSrc 1|l1||1|34",
      38: "V4Osc#Kernel2ModSrc2|K2 ModSrc 2|l1||0|34",
      39: "V4Osc#Kernel2ModSrc3|K2 ModSrc 3|l1||0|34",
      48: "V4Osc#Kernel2OutDest|K2 OutDest|l1||1|31",
      58: "V4Osc#Kernel3Active|K3 Active|l1||0|25",
      66: "V4Osc#Kernel3ModSrc|K3 ModSrc 1|l1||0|35",
      67: "V4Osc#Kernel3ModSrc2|K3 ModSrc 2|l1||0|35",
      68: "V4Osc#Kernel3ModSrc3|K3 ModSrc 3|l1||0|35",
      87: "V4Osc#Kernel4Active|K4 Active|l1||0|25",
      95: "V4Osc#Kernel4ModSrc|K4 ModSrc 1|l1||0|36",
      96: "V4Osc#Kernel4ModSrc2|K4 ModSrc 2|l1||0|36",
      97: "V4Osc#Kernel4ModSrc3|K4 ModSrc 3|l1||0|36",
      116: "V4Osc#Kernel5Active|K5 Active|l1||0|25",
      124: "V4Osc#Kernel5ModSrc|K5 ModSrc 1|l1||0|37",
      125: "V4Osc#Kernel5ModSrc2|K5 ModSrc 2|l1||0|37",
      126: "V4Osc#Kernel5ModSrc3|K5 ModSrc 3|l1||0|37",
      145: "V4Osc#Kernel6Active|K6 Active|l1||0|25",
      153: "V4Osc#Kernel6ModSrc|K6 ModSrc 1|l1||0|38",
      154: "V4Osc#Kernel6ModSrc2|K6 ModSrc 2|l1||0|38",
      155: "V4Osc#Kernel6ModSrc3|K6 ModSrc 3|l1||0|38",
    }],
  ], {
    0: "Osc1Type|Type|l1||0|0",
    5: "Osc1Vol|Osc1 Vol|f1|vol|1",
    340: "Osc2WavetableTable|Wavetable|l1||0|39",
    661: "Osc3WavetableTable|Wavetable|l1||0|40",
  }],
  "RingModOsc1ToOsc2|RingMod 1>2|f1||0", "RingModOsc1ToOsc3|RingMod 1>3|f1||0", "V4MacroSelection|Macro|l4||0|41", "V4MacroDestSelection|Slot|l4||0|42",
  "CoreSelectedVariation|Variation|l4||0|43", "DigiFormerType|Type|l1||0|44", "DigiFormerAmount|Amount|f1|dfamt|0", "DigiFormerColor|Color|f1|dfcol|0",
  "DigiFormerPan|Pan|f1|pan|0.5", "DigiFormerLevel|Level|f1|dflevel|0.5", "DigiFormerTilt|LR Tilt|f1|bi|0.5", "DigiFormerKeytrack|Keytrack|f1|keytrack|0.5",
  "Filter1Model|Filter Model|l1||0|45|model", "Filter12Type|Type|l1||0|46", "Filter1CutOff|Cutoff 1|f1|cutoff|1", "Filter1Reso|Resonance 1|f1|pct|0",
  "Filter1Keytrack|Keytrack 1|f1|keytrack|0.5", "Filter1EnvAmount|Filter1 Env Amt.|f1|bi|0.5", "Filter1VeloAmount|Filter1 Velo Amt.|f1|bi|0.5",
  "FilterPan|Filter Pan|f1|pan|0.5", "FilterLevel|Filter Level|f1|vol|1", "FilterState|State|l1||0|47", "Filter2Model|Filter Model|l1||0|45|model",
  "Filter2Type|Type|l1||0|46", "Filter2CutOff|Cutoff 2|f1|cutoff|0", "Filter2Reso|Resonance 2|f1|pct|0", "Filter2Keytrack|Keytrack 2|f1|keytrack|0.5",
  "Filter2EnvAmount|Filter2 Env Amt.|f1|bi|0.5", "Filter2VeloAmount|Filter2 Velo Amt.|f1|bi|0.5", "Filter2Pan|Filter2 Pan|f1|pan|0.5", "Filter2Level|Filter2 Level|f1|vol|1",
  "Filter2State|State|l1||0|47", "FilterLink|Link Mode|l1||0|48", "FilterStereoMode|StereoMode|l1||0|49", "FilterDomain|Filter Domain|l1||0|50",
  "FilterFormerRouting|Filter Routing|l1||1|51",
  [3, [
    "Osc#Destination|Osc# Dest|l1||0|52",
  ]],
  "AmpVeloAmount|Amp VeloAmt|f1|bi|0.5", "VcaPan|Pan|f1|pan|0.5", "AmpEnvAttack|Attack|f1|env|0.01||env", "AmpEnvDecay|Decay|f1|env|0.7||env",
  "AmpEnvSustain|Sustain|f1|pct|1", "AmpEnvRelease|Release|f1|env|0.1||env", "AmpEnvSingleTrig|Single Trig|l1||0|25", "AmpEnvAttackCurve|Attack Curve|l1||1|53",
  "AmpEnvDecayCurve|Decay Curve|l1||0|54", "AmpEnvReleaseCurve|Release Curve|l1||0|54", "AmpEnvLoopMode|Loop Mode|l1||0|55", "AmpEnvDelay|Delay|f1|sq2|0",
  [2, [
    "Filter#EnvAttack|Attack|f1|env|0.01||env", "Filter#EnvDecay|Decay|f1|env|0.7||env", "Filter#EnvSustain|Sustain|f1|pct|0.1", "Filter#EnvRelease|Release|f1|env|0.5||env",
    "Filter#EnvSingleTrig|Single Trig|l1||0|25", "Filter#AttackCurve|Attack Curve|l1||1|53", "Filter#DecayCurve|Decay Curve|l1||0|54",
    "Filter#ReleaseCurve|Release Curve|l1||0|54", "Filter#LoopMode|Loop Mode|l1||0|55", "Filter#EnvDelay|Delay|f1|sq2|0",
  ]],
  [3, [
    "FreeEnv#Attack|Attack|f1|env|0.01||env", "FreeEnv#Decay|Decay|f1|env|0.7||env", "FreeEnv#Sustain|Sustain|f1|pct|0", "FreeEnv#Release|Release|f1|env|0.5||env",
    "FreeEnv#SingleTrig|Single Trig|l1||0|25", "FreeEnv#AttackCurve|Attack Curve|l1||1|53", "FreeEnv#DecayCurve|Decay Curve|l1||0|54",
    "FreeEnv#ReleaseCurve|Release Curve|l1||0|54", "FreeEnv#LoopMode|Loop Mode|l1||0|55", "FreeEnv#Delay|Delay|f1|sq2|0",
  ]],
  [3, [
    "FreeEnv#Amount|Free# Env Amt.|f1|bi|0.5", "FreeEnv#VeloAmount|Free# Velo Amt.|f1|bi|0.5",
  ]],
  [6, [
    "Lfo#Speed|Speed|f1|lfo|0.5", "Lfo#Sync|Sync|l1||0|25", "Lfo#SyncRatio|Speed Ratio|l1||23|56", "Lfo#Global|Mode|l1||0|57", "Lfo#Shape|Shape|l1||0|58",
    "Lfo#Slew|Slew|f1|pct|0.4", "Lfo#Warp|Warp|f1|bi|0.5", "Lfo#Amount|All Amounts|f4|bi|0.5", "Lfo#Phase|Phase|f1|phase|0", "Lfo#Delay|Delay|f1|sq20|0",
    "Lfo#Attack|Attack|f1|sq10|0", "Lfo#Decay|Decay|f1|sq10off|1", "Lfo#Polarity|Polarity|l1||0|59",
  ]],
  "KomplexSpeed|Speed|f1|lfo|0.5", "KomplexSync|Sync|l1||0|25", "KomplexSyncRatio|Speed Ratio|l1||23|56", "KomplexGlobal|Mode|l1||0|60", "KomplexShape|Blend|f1|kshape|0",
  "KomplexSlew|Slew|f1||0.4", "KomplexWarp|Warp|f1|b|0.5", "KomplexAmount|All Amounts|f4|b|0.5", "KomplexPhase|Phase|f1|phase|0", "KomplexEnvelope|Envelope|f1||0",
  "KomplexEntropy|Entropy|f1||0", "KomplexDelay|Delay|f1|sq20|0", "KomplexStep1ALevel|Level A|f1|bi|0", "KomplexStep1ACurveType|Curve Type A|l1||0|61",
  "KomplexStep1ACurveVal|Curve Val A|f1||0.5", "KomplexStep1BLevel|Level B|f1|bi|0", "KomplexStep1BCurveType|Curve Type B|l1||0|61",
  "KomplexStep1BCurveVal|Curve Val B|f1||0.5", "KomplexStep2ALevel|Level A|f1|bi|0.1428571", "KomplexStep2ACurveType|Curve Type A|l1||0|61",
  "KomplexStep2ACurveVal|Curve Val A|f1||0.5", "KomplexStep2BLevel|Level B|f1|bi|0.1428571", "KomplexStep2BCurveType|Curve Type B|l1||0|61",
  "KomplexStep2BCurveVal|Curve Val B|f1||0.5", "KomplexStep3ALevel|Level A|f1|bi|0.2857143", "KomplexStep3ACurveType|Curve Type A|l1||0|61",
  "KomplexStep3ACurveVal|Curve Val A|f1||0.5", "KomplexStep3BLevel|Level B|f1|bi|0.2857143", "KomplexStep3BCurveType|Curve Type B|l1||0|61",
  "KomplexStep3BCurveVal|Curve Val B|f1||0.5", "KomplexStep4ALevel|Level A|f1|bi|0.4285715", "KomplexStep4ACurveType|Curve Type A|l1||0|61",
  "KomplexStep4ACurveVal|Curve Val A|f1||0.5", "KomplexStep4BLevel|Level B|f1|bi|0.4285715", "KomplexStep4BCurveType|Curve Type B|l1||0|61",
  "KomplexStep4BCurveVal|Curve Val B|f1||0.5", "KomplexStep5ALevel|Level A|f1|bi|0.5714286", "KomplexStep5ACurveType|Curve Type A|l1||0|61",
  "KomplexStep5ACurveVal|Curve Val A|f1||0.5", "KomplexStep5BLevel|Level B|f1|bi|0.5714286", "KomplexStep5BCurveType|Curve Type B|l1||0|61",
  "KomplexStep5BCurveVal|Curve Val B|f1||0.5", "KomplexStep6ALevel|Level A|f1|bi|0.7142857", "KomplexStep6ACurveType|Curve Type A|l1||0|61",
  "KomplexStep6ACurveVal|Curve Val A|f1||0.5", "KomplexStep6BLevel|Level B|f1|bi|0.7142857", "KomplexStep6BCurveType|Curve Type B|l1||0|61",
  "KomplexStep6BCurveVal|Curve Val B|f1||0.5", "KomplexStep7ALevel|Level A|f1|bi|0.8571429", "KomplexStep7ACurveType|Curve Type A|l1||0|61",
  "KomplexStep7ACurveVal|Curve Val A|f1||0.5", "KomplexStep7BLevel|Level B|f1|bi|0.8571429", "KomplexStep7BCurveType|Curve Type B|l1||0|61",
  "KomplexStep7BCurveVal|Curve Val B|f1||0.5", "KomplexStep8ALevel|Level A|f1|bi|1", "KomplexStep8ACurveType|Curve Type A|l1||0|61",
  "KomplexStep8ACurveVal|Curve Val A|f1||0.5", "KomplexStep8BLevel|Level B|f1|bi|1", "KomplexStep8BCurveType|Curve Type B|l1||0|61",
  "KomplexStep8BCurveVal|Curve Val B|f1||0.5", "KomplexStep9ALevel|Level A|f1|bi|0.5", "KomplexStep9ACurveType|Curve Type A|l1||0|61",
  "KomplexStep9ACurveVal|Curve Val A|f1||0.5", "KomplexStep9BLevel|Level B|f1|bi|0.5", "KomplexStep9BCurveType|Curve Type B|l1||0|61",
  "KomplexStep9BCurveVal|Curve Val B|f1||0.5", "KomplexStep10ALevel|Level A|f1|bi|0.5", "KomplexStep10ACurveType|Curve Type A|l1||0|61",
  "KomplexStep10ACurveVal|Curve Val A|f1||0.5", "KomplexStep10BLevel|Level B|f1|bi|0.5", "KomplexStep10BCurveType|Curve Type B|l1||0|61",
  "KomplexStep10BCurveVal|Curve Val B|f1||0.5", "KomplexStep11ALevel|Level A|f1|bi|0.5", "KomplexStep11ACurveType|Curve Type A|l1||0|61",
  "KomplexStep11ACurveVal|Curve Val A|f1||0.5", "KomplexStep11BLevel|Level B|f1|bi|0.5", "KomplexStep11BCurveType|Curve Type B|l1||0|61",
  "KomplexStep11BCurveVal|Curve Val B|f1||0.5", "KomplexStep12ALevel|Level A|f1|bi|0.5", "KomplexStep12ACurveType|Curve Type A|l1||0|61",
  "KomplexStep12ACurveVal|Curve Val A|f1||0.5", "KomplexStep12BLevel|Level B|f1|bi|0.5", "KomplexStep12BCurveType|Curve Type B|l1||0|61",
  "KomplexStep12BCurveVal|Curve Val B|f1||0.5", "KomplexStep13ALevel|Level A|f1|bi|0.5", "KomplexStep13ACurveType|Curve Type A|l1||0|61",
  "KomplexStep13ACurveVal|Curve Val A|f1||0.5", "KomplexStep13BLevel|Level B|f1|bi|0.5", "KomplexStep13BCurveType|Curve Type B|l1||0|61",
  "KomplexStep13BCurveVal|Curve Val B|f1||0.5", "KomplexStep14ALevel|Level A|f1|bi|0.5", "KomplexStep14ACurveType|Curve Type A|l1||0|61",
  "KomplexStep14ACurveVal|Curve Val A|f1||0.5", "KomplexStep14BLevel|Level B|f1|bi|0.5", "KomplexStep14BCurveType|Curve Type B|l1||0|61",
  "KomplexStep14BCurveVal|Curve Val B|f1||0.5", "KomplexStep15ALevel|Level A|f1|bi|0.5", "KomplexStep15ACurveType|Curve Type A|l1||0|61",
  "KomplexStep15ACurveVal|Curve Val A|f1||0.5", "KomplexStep15BLevel|Level B|f1|bi|0.5", "KomplexStep15BCurveType|Curve Type B|l1||0|61",
  "KomplexStep15BCurveVal|Curve Val B|f1||0.5", "KomplexStep16ALevel|Level A|f1|bi|0.5", "KomplexStep16ACurveType|Curve Type A|l1||0|61",
  "KomplexStep16ACurveVal|Curve Val A|f1||0.5", "KomplexStep16BLevel|Level B|f1|bi|0.5", "KomplexStep16BCurveType|Curve Type B|l1||0|61",
  "KomplexStep16BCurveVal|Curve Val B|f1||0.5", "KomplexStep17ALevel|Level A|f1|bi|0.5", "KomplexStep17ACurveType|Curve Type A|l1||0|61",
  "KomplexStep17ACurveVal|Curve Val A|f1||0.5", "KomplexStep17BLevel|Level B|f1|bi|0.5", "KomplexStep17BCurveType|Curve Type B|l1||0|61",
  "KomplexStep17BCurveVal|Curve Val B|f1||0.5", "KomplexStep18ALevel|Level A|f1|bi|0.5", "KomplexStep18ACurveType|Curve Type A|l1||0|61",
  "KomplexStep18ACurveVal|Curve Val A|f1||0.5", "KomplexStep18BLevel|Level B|f1|bi|0.5", "KomplexStep18BCurveType|Curve Type B|l1||0|61",
  "KomplexStep18BCurveVal|Curve Val B|f1||0.5", "KomplexStep19ALevel|Level A|f1|bi|0.5", "KomplexStep19ACurveType|Curve Type A|l1||0|61",
  "KomplexStep19ACurveVal|Curve Val A|f1||0.5", "KomplexStep19BLevel|Level B|f1|bi|0.5", "KomplexStep19BCurveType|Curve Type B|l1||0|61",
  "KomplexStep19BCurveVal|Curve Val B|f1||0.5", "KomplexStep20ALevel|Level A|f1|bi|0.5", "KomplexStep20ACurveType|Curve Type A|l1||0|61",
  "KomplexStep20ACurveVal|Curve Val A|f1||0.5", "KomplexStep20BLevel|Level B|f1|bi|0.5", "KomplexStep20BCurveType|Curve Type B|l1||0|61",
  "KomplexStep20BCurveVal|Curve Val B|f1||0.5", "KomplexStep21ALevel|Level A|f1|bi|0.5", "KomplexStep21ACurveType|Curve Type A|l1||0|61",
  "KomplexStep21ACurveVal|Curve Val A|f1||0.5", "KomplexStep21BLevel|Level B|f1|bi|0.5", "KomplexStep21BCurveType|Curve Type B|l1||0|61",
  "KomplexStep21BCurveVal|Curve Val B|f1||0.5", "KomplexStep22ALevel|Level A|f1|bi|0.5", "KomplexStep22ACurveType|Curve Type A|l1||0|61",
  "KomplexStep22ACurveVal|Curve Val A|f1||0.5", "KomplexStep22BLevel|Level B|f1|bi|0.5", "KomplexStep22BCurveType|Curve Type B|l1||0|61",
  "KomplexStep22BCurveVal|Curve Val B|f1||0.5", "KomplexStep23ALevel|Level A|f1|bi|0.5", "KomplexStep23ACurveType|Curve Type A|l1||0|61",
  "KomplexStep23ACurveVal|Curve Val A|f1||0.5", "KomplexStep23BLevel|Level B|f1|bi|0.5", "KomplexStep23BCurveType|Curve Type B|l1||0|61",
  "KomplexStep23BCurveVal|Curve Val B|f1||0.5", "KomplexStep24ALevel|Level A|f1|bi|0.5", "KomplexStep24ACurveType|Curve Type A|l1||0|61",
  "KomplexStep24ACurveVal|Curve Val A|f1||0.5", "KomplexStep24BLevel|Level B|f1|bi|0.5", "KomplexStep24BCurveType|Curve Type B|l1||0|61",
  "KomplexStep24BCurveVal|Curve Val B|f1||0.5", "KomplexStep25ALevel|Level A|f1|bi|0.5", "KomplexStep25ACurveType|Curve Type A|l1||0|61",
  "KomplexStep25ACurveVal|Curve Val A|f1||0.5", "KomplexStep25BLevel|Level B|f1|bi|0.5", "KomplexStep25BCurveType|Curve Type B|l1||0|61",
  "KomplexStep25BCurveVal|Curve Val B|f1||0.5", "KomplexStep26ALevel|Level A|f1|bi|0.5", "KomplexStep26ACurveType|Curve Type A|l1||0|61",
  "KomplexStep26ACurveVal|Curve Val A|f1||0.5", "KomplexStep26BLevel|Level B|f1|bi|0.5", "KomplexStep26BCurveType|Curve Type B|l1||0|61",
  "KomplexStep26BCurveVal|Curve Val B|f1||0.5", "KomplexStep27ALevel|Level A|f1|bi|0.5", "KomplexStep27ACurveType|Curve Type A|l1||0|61",
  "KomplexStep27ACurveVal|Curve Val A|f1||0.5", "KomplexStep27BLevel|Level B|f1|bi|0.5", "KomplexStep27BCurveType|Curve Type B|l1||0|61",
  "KomplexStep27BCurveVal|Curve Val B|f1||0.5", "KomplexStep28ALevel|Level A|f1|bi|0.5", "KomplexStep28ACurveType|Curve Type A|l1||0|61",
  "KomplexStep28ACurveVal|Curve Val A|f1||0.5", "KomplexStep28BLevel|Level B|f1|bi|0.5", "KomplexStep28BCurveType|Curve Type B|l1||0|61",
  "KomplexStep28BCurveVal|Curve Val B|f1||0.5", "KomplexStep29ALevel|Level A|f1|bi|0.5", "KomplexStep29ACurveType|Curve Type A|l1||0|61",
  "KomplexStep29ACurveVal|Curve Val A|f1||0.5", "KomplexStep29BLevel|Level B|f1|bi|0.5", "KomplexStep29BCurveType|Curve Type B|l1||0|61",
  "KomplexStep29BCurveVal|Curve Val B|f1||0.5", "KomplexStep30ALevel|Level A|f1|bi|0.5", "KomplexStep30ACurveType|Curve Type A|l1||0|61",
  "KomplexStep30ACurveVal|Curve Val A|f1||0.5", "KomplexStep30BLevel|Level B|f1|bi|0.5", "KomplexStep30BCurveType|Curve Type B|l1||0|61",
  "KomplexStep30BCurveVal|Curve Val B|f1||0.5", "KomplexStep31ALevel|Level A|f1|bi|0.5", "KomplexStep31ACurveType|Curve Type A|l1||0|61",
  "KomplexStep31ACurveVal|Curve Val A|f1||0.5", "KomplexStep31BLevel|Level B|f1|bi|0.5", "KomplexStep31BCurveType|Curve Type B|l1||0|61",
  "KomplexStep31BCurveVal|Curve Val B|f1||0.5", "KomplexStep32ALevel|Level A|f1|bi|0.5", "KomplexStep32ACurveType|Curve Type A|l1||0|61",
  "KomplexStep32ACurveVal|Curve Val A|f1||0.5", "KomplexStep32BLevel|Level B|f1|bi|0.5", "KomplexStep32BCurveType|Curve Type B|l1||0|61",
  "KomplexStep32BCurveVal|Curve Val B|f1||0.5", "KomplexNumStepsA|Num Steps A|l1||6|62", "KomplexNumStepsB|Num Steps B|l1||6|62", "KomplexStepASelection|Step A|l4||0|63",
  "KomplexStepBSelection|Step B|l4||0|63",
  [40, [
    "MatrixSrc#|Source|l1||0|64", "MatrixControl#|Controller|l1||0|64", "MatrixDst#|Destination|l1||0|65", "MatrixAmount#|Amount|f1|bi|0.5",
    "MatrixControlAmount#|Control Amount|f1|bi|0.5", "MatrixOnOff#|Active|l1||1|66",
  ]],
  "PitchBendAmount|PitchBend|f4|bi|0.5", "WheelAmount|Wheel|f4|bi|0.5", "PedalAmount|Pedal|f4|bi|0.5", "KeytrackAmount|Keytrack|f4|bi|0.5",
  "VelocityAmount|Velocity|f4|bi|0.5", "AfterTouchAmount|AfterTouch|f4|bi|0.5", "MatrixSlotSelection|Slot|l4||0|67", "GlideRate|Glide Rate|f1|glide|0.15",
  "GlideOnOff|Glide Active|l1||0|25", "PitchVariation|PitchVar|f1||0.17", "EnvelopeVariation|EnvelopeVar|f1||0.35", "UnisonoDetune|Uni Detune|f1||0.2",
  "UnisonoDelay|Uni Delay|f1||0.25", "UnisonoPan|Uni Pan|f1|stereo|0.5", "PerNotePitchBend|Per-Note PB|l1||2|68", "LayerVolume|Layer Volume|f1|vol|1",
  "LayerPan|Pan|f1|pan|0.5", "LayerGain|Gain|f1|gain24|0", "FXRouting|FX Routing|l1||0|69", "FXTotalDryWet|FX Amount|f1|pct|1",
  [3, [
    "FXLanel#Level|Lane # Level|f1|vol|1", "FXLanel#Pan|Lane # Pan|f1|pan|0.5",
  ]],
  [5, [
    "FX#Type|Type|l1||0|70", "FX#Bypass|Bypass|l1||0|71",
  ]],
  "FXOffDryWet|[Off]|f1||0", "FXOffControl|[Off]|f1||0", "TremoloDepth|Depth|f1|pct|0.75", "TremoloSpeed|Speed|f1|tremspeed|0.4",
  "TremoloPhaseDiff|LR Phase Diff|f1|deg360|0.5", "TremoloSync|Sync|l1||0|25", "TremoloSyncRatio|Sync Ratio|l1||23|56", "TremoloSyncPhase|Sync Phase|f1|deg360|0",
  "TremoloShape|Shape|l1||0|72", "TremoloSmooth|Smooth|f1|pct|0.5", "ReverbGain|Gain|f1|pct|0.3", "ReverbColor|Color|f1|b|0.5", "ReverbPredelay|Predelay|f1||0.2",
  "ReverbTime|Time|f1||0.5", "ReverbModRate|Mod Rate|f1|cub20|0.2933647", "ReverbModDepth|Mod Depth|f1|pct|0.2", "ReverbXFade|LR Xfade|f1|xfade|0.5",
  "ChorusDryWet|Dry/Wet|f1|pct|0.75", "ChorusDepth|Depth|f1|pct|0.4", "ChorusSpeed|Speed|f1|chspeed|0.2", "ChorusPhase|Spread|f1|deg180|0.75",
  "ChorusDelay|Delay|f1|chdelay|0.06", "ChorusFeedback|Feedback|f1|bi|0.5", "ChorusStages|Stages|l1||1|73", "ChorusShape|Shape|l1||1|74", "ChorusHighCut|HighCut|f1|pct|0",
  "ChorusLowCut|LowCut|f1|pct|0", "PhaserDryWet|Dry/Wet|f1|pct|0.5", "PhaserDepth|Depth|f1||0.3", "PhaserSpeed|Speed|f1|phspeed|0.5", "PhaserFeedback|Feedback|f1|bi|0.6",
  "PhaserFreq|Center|f1|pct|0.5", "PhaserQ|Spread|f1|pct|0.7", "PhaserPhase|Phase Diff|f1|deg360|0.5", "PhaserShape|Shape|l1||0|74", "PhaserStages|Stages|l1||2|75",
  "PhaserModel|Model|l1||0|76", "FlangerDryWet|Dry/Wet|f1|pct|0.5", "FlangerDepth|Depth|f1|pct|0.65", "FlangerSpeed|Speed|f1|flspeed|0.3",
  "FlangerFeedback|Feedback|f1|bi|0.6", "FlangerCenter|Delay|f1|flcenter|0", "FlangerPhase|Phase Diff|f1|deg360|0.5", "FlangerShape|Shape|l1||0|74",
  "DelayDryWet|Dry/Wet|f1|pct|0.5", "DelayDelayL|Delay-L|f1|delay|0.3", "DelayDelayR|Delay-R|f1|delay|0.35", "DelayFeed|Feedback|f1|pct|0.75",
  "DelayXPan|PingPong Pan|f1||0.7", "DelayHiCut|HighCut|f1|pct|0", "DelayLowCut|LowCut|f1|pct|0", "DelaySync|Sync|l1||1|25", "DelayLeftSync|LeftSynced|l1||6|77",
  "DelayRightSync|RightSynced|l1||6|77", "DelayDecouple|Decouple|f1||0", "DelayLink|LR Linked|l1||1|25", "EqMasterGain|Eq Dry/Wet|f1|pct|1",
  "EqFreqShift|Freq Shift|f1|bi|0.5", "EqOverallGain|Master Gain|f1|eqgain|0.5", "EqLowOnOff|Low On|l1||1|25", "EqLowFreq|Low Freq|f1|eqlow|0.1",
  "EqLowGain|Low Gain|f1|eqgain|0.5", "EqMidOnOff|Mid On|l1||1|25", "EqMidFreq|Mid Freq|f1|eqmid|0.3", "EqMidGain|Mid Gain|f1|eqgain|0.5", "EqMidQ|Mid Q|f1||0.7",
  "EqMid2OnOff|Mid2 On|l1||1|25", "EqMid2Freq|Mid2 Freq|f1|eqmid|0.6", "EqMid2Gain|Mid2 Gain|f1|eqgain|0.5", "EqMid2Q|Mid2 Q|f1||0.7", "EqHighOnOff|High On|l1||1|25",
  "EqHighFreq|High Freq|f1|eqhigh|0.9", "EqHighGain|High Gain|f1|eqgain|0.5", "DriveType|Type|l1||0|78", "DriveAmount|Amount|f1|pct|0.3", "DriveDryWet|Dry/Wet|f1|pct|0.5",
  "DriveGain|Gain|f1|gain20|0.5", "CompressorThreshold|Threshold|f1|cthr|0.5", "CompressorRatio|Ratio|f1|cratio|0.35", "CompressorInputGain|Input Gain|f1|gain30|0.5",
  "CompressorOutputGain|Output Gain|f1|gain30|0.5", "CompressorAttack|Attack|f1|ms200|0", "CompressorRelease|Release|f1|ms2000|0.2", "CompressorAutoGain|Auto Gain|l1||1|25",
  "CompressorLookAhead|Look Ahead|f1|look|0.5", "Pad1X|Pad1 X|f4|bi|0.5", "Pad1Y|Pad1 Y|f4|bi|0.5", "Pad1XPolarity|X Polarity|l1||0|59", "Pad1YPolarity|Y Polarity|l1||0|59",
  "Pad1Springback|Spring Back X|l1||0|25", "Pad1SpringbackY|Spring Back Y|l1||0|25", "Pad1CcNumX|CC X|l4||0|79", "Pad1CcNumY|CC Y|l4||0|79",
  [4, [
    "Pot#ModSrc|Pot # Mod|f1|pct|0",
  ]],
  [4, [
    "Pot#Polarity|Polarity|l1||1|59",
  ]],
  [4, [
    "Pot#Param|Pot # Param|t1||0",
  ]],
  "GlideType|Glide Type|l1||0|80", "PolyMonoMode|Mode|l1||0|81", "Latch|Latch|l4||0|25", "ChordLatch|Chord Latch|l4||0|25", "ChordMode|Chord|l4||0|25",
  "AfterTouchAttack|AT Attack|f1||0.1", "AfterTouchRelease|AT Release|f1||0.01", "AfterTouchDoPoly|After Touch|l1||1|82", "TimeBpm|Bpm|f1|bpm|0.2631579",
  "TimeSync|Sync|l5||0|83", "ArpSeqToMidiOut|Arp/Seq to MIDI Out|l5||1|25", "ArpOn|Status|l1||0|84", "PlayerMode|Mode|l1||1|85", "ArpReset|Reset|l1||0|86",
  "ArpStepLength|Step Length|l1||10|87", "ArpGate|RelGate|f1||0.8", "ArpSwing|Swing|f1|swing|0.5", "ArpPattern|Rhythm Pattern|l1||0|88",
  "RhythmSyncDownbeat|Sync Downbeat|l5||1|25", "ArpAlgo|Algorithm|l1||0|89", "ArpOct|Octaves|l1||2|90", "ArpSortOrder|SortOrder|l1||2|91", "ArpVeloMode|Velocity|l1||0|92",
  "PolyArpMode|Mode|l1||0|93", "PolyArpLines|Poly|l1||1|94", "PolyArpFollow|Follow|l1||1|95", "PolyArpSkip|Skip|l1||1|96", "PolyArpTranspose|Transpose|l1||12|97",
  "SeqDirection|Direction|l1||0|98", "SeqLength|Seq Length|l1||15|99", "SeqScale|Scale|l1||0|100", "SeqScaleRoot|Scale Root|l1||0|101", "SeqResetMode|Reset|l1||0|102",
  [64, [
    "SeqStep#Type|Trig Type|f1||0", "SeqStep#Pitch|Pitch|l1||24|2", "SeqStep#Velo|Velocity|f1||0.8", "SeqStep#Gate|Gate|f1||1",
    [8, [
      "SeqStep#Param@|Param @|f1|bi|0.5",
    ]],
  ]],
  "SeqSelStep|Edit Step|l4||0|99", "IRPadMode|Pad Mode|l1||0|103", "IRPadOct|Octave|l1||5|104", "IRPadVelo|Velocity|f1|pct|0.8", "IRPadLatch|Latch|l1||0|105",
  "IRPadLatchMap|Latch Map|t1||0", "IRPadLatchMode|Mode|l1||0|106", "IRPadNotesMap|Note Map|t1||0||||000102030405060708090a0b0c0d0e0f",
  "IRPadNotesMap2|Note Map|t1||0|||2|0708090a0b0c0d0e0f1011121314151601010101010101010101010101010101",
  "IRPadNotesMap3|Note Map|t1||0|||2|0e0f101112131415161718191a1b1c1d01010101010101010101010101010101",
  "IRPadNotesMap4|Note Map|t1||0|||2|15161718191a1b1c1d1e1f202122232401010101010101010101010101010101", "IRPadScale|Scale|l1||5|100", "IRPadScaleRoot|Scale Root|l1||0|107",
  "IRPadChordsMap|Chord Map|t1||0||||00000000000000000000000000000000000102030405060708090a0b0c0d0e0f", "IRPadChordsMap2|Chord Map 2|t1||0",
  "IRPadChordsMode|Mode|l1||0|108", "IRPadChange|Pad Change|f4||0", "IRPadSelected|Selected Pad|l4||0|109", "IRPadSelectedNote1|Note|l4||0|4",
  "IRPadSelectedNote2|Note 2|l4||0|4||2", "IRPadSelectedNote3|Note 3|l4||0|4||2", "IRPadSelectedNote4|Note 4|l4||0|4||2", "IRPadSelectedNoteActive1|Active|l4||1|110",
  "IRPadSelectedNoteActive2|Active|l4||0|111||2", "IRPadSelectedNoteActive3|Active|l4||0|112||2", "IRPadSelectedNoteActive4|Active|l4||0|113||2",
  "IRPadSelChordType|Chord|l4||0|114", "IRPadSelChordVoicing|Voicing|l4||0|115", "IRPadTriggerAlgo|Algorithm|l1||0|116", "KeyboardOctOffset|Octave|l1||2|117",
  "UnisonoCount|Unisono|l1||0|118", "SendsMain|Send Main|l1||1|25", "SendsAux|Send Aux|l1||0|25", "GlobalOutRoutingOverride|Output Routing|l5||0|119",
  "GlobalSendsMain|Global Send Main|l5||1|25", "GlobalSendsAux|Global Send Aux|l5||0|25", "FinalColor|Bass Boost|l5||1|25",
  "VoiceAllocationMode|Voice Allocation Mode|l5||0|120", "MainVolume|Master Vol|f5|vol|0.8", "MainCompression|Compression|f5|pct|0", "InputVolume|Input Volume|f1|invol|0",
  "InputRouting|Input Routing|l1||1|121", "CodecRecLevel|Rec. Level|f1|reclevel|0.8431373", "TimbreMode|Timbre Mode|l3||0|122", "MultiAllocMode|Multi Mode|l3||0|123",
  "LocalControllerMode|Controller|l3||0|124", "MultiArpMode|Arp/Seq Mode|l3||0|125", "LayerActive|Active|l2||1|84", "LayerVoices|Voices|l2||7|126",
  "LayerMinNote|Min Note|l2||0|4", "LayerMaxNote|Max Note|l2||127|4", "LayerSplitMinKey|Min Key|l2||0|127", "LayerSplitMaxKey|Max Key|l2||60|127",
  "SelectedSample|Selected Sample|l4||0|128", "SelectedSampleOsc|Selected Osc|l4||0|129", "SelectedSampleGain|Sample Gain|f4||0.1",
  "SelectedSampleFromNote|From Note|l4||0|4", "SelectedSampleToNote|To Note|l4||127|4", "SelectedSampleF0|Pitch|f4||0.472441",
  "SelectedSampleTrackPitch|Track Pitch|l4||1|130", "SelectedSampleFromVelo|From Velo|l4||0|131", "SelectedSampleToVelo|To Velo|l4||127|131",
  "SelectedSamplePan|Pan|f4|pan|0", "SelectedSampleStartPos|Sample Start|f4||0", "SelectedSampleEndPos|Sample End|f4||1", "SelectedSampleLoopStartPos|Loop Start|f4||0",
  "SelectedSampleLoopEndPos|Loop End|f4||1", "SelectedSampleLoopMode|Loop Mode|l4||0|132", "SelectedSampleDirection|Direction|l4||0|133",
  "SelectedSampleXFade|X-Fade|f4|pct|0.1",
  [3, [
    "SelectedWavetableOsc#Pos|Edit Pos|f4||0",
  ]],
  "SelectedWaveKF|Keyframe|l4||0|134", "SelectedWaveKFType|Type|l4||0|135", "SelectedWaveKFInterpol|Interpolation|l4||0|136", "SelectedWaveKFWaveType|Wave Type|l4||0|137",
  "SelectedWaveKFSpecBin|Partial|f4||0", "SelectedWaveKFSpecAmp|Amplitude|f4||0", "SelectedWaveKFProcType|Process|l4||0|138", "SelectedWaveKFProcParam1|Param 1|f4||0",
  "SelectedWaveKFProcParam2|Param 2|f4||0", "LoadBankFilter|Bank|l4||0|139", "LoadAuthorFilter|Author|l4||0|139", "LoadAttributeFilter|Attribute|l4||0|139",
  "LoadFeatureFilter|Feature|l4||0|140", "ChangeTimbre|ChangeTimbre|f4||0", "ChangeProgram|ChangeProgram|f4||0", "KeymapNote|MIDI Note|l4||60|4",
  "TuningStep|Step|l4||0|131", "TuningRootKey|Root Note|l4||60|4", "TuningIntFromRoot|From Root|f4||0", "TuningIntFromPrev|From Previous|f4||0",
  "TuningMidiPitch|MIDI Pitch|f4||0", "TuningDenom|Denominator|f4||0", "TuningNum|Numerator|f4||0", "TuningStepType|Step Type|l4||0|141",
  "TuningRepeatType|Repeat Type|l4||0|142", "SelectedMidiRow|MIDI CC|l4||0|143", "CCGotMapped|MIDI CC|l4||0|143", "SelectedColorItem|Item|l4||0|144",
  "SelectedColorVal|Color|l4||0|145", "MutatorOscAmount|Osc Amount|f4|pct|0.5", "MutatorPitchAmount|Pitch Amount|f4|pct|0.5", "MutatorFilterAmount|Filter Amount|f4|pct|0.5",
  "MutatorEnvelopesAmount|Env Amount|f4|pct|0.5", "MutatorModulationAmount|Mod Amount|f4|pct|0.5", "MutatorEffectsAmount|Effects Amount|f4|pct|0.5",
  "MutatorAllAmount|All Amount|f4|pct|0.7", "LastNotePlayed|LastNotePlayed|f4||60", "LastNoteReleased|LastNoteReleased|f4||60", "LastPressedKey|LastPressedKey|f5||0",
  "AfterTouchValue|AfterTouchValue|f5||0", "AfterTouchKey|AfterTouchKey|f5||0",
  [4, [
    "CV#Range|CV# Scale|f5||1|||1",
  ]],
  "CVClockDivider|CV Clock Divider|l5||7|146||1", "PlaybackVolume|Playback Vol|f5|vol|1", "RecordingSource|Rec. Source|l4||0|147", "RecordingTrigger|Trigger|l4||0|148",
  "SelectedTest|Test|l4||0|149", "CalibDisplayHorizotal|Horizontal|l4||0|150", "CalibDisplayVertical|Vertical|l4||0|150", "CalibTouchVertical|Vertical Offset|f4|bi|0.5",
  "LFOSelect|LFO|l4||0|151", "EnvGroupSelect|EnvGroup|l4||0|152", "ButtonPress|ButtonPress|f4||0",
  [6, [
    "Macro#|Macro#|l4||0|25",
  ]],
  [6, [
    "Development#|Dev #|f4||0",
  ]],
];

const MARKS = ['#', '@', '$'];
const expand = (rows, depth = 0) => rows.flatMap((x) => {
  if (typeof x === 'string') return [x];
  const sub = expand(x[1], depth + 1);
  const out = Array.from({ length: x[0] }, (_, i) => sub.map((r) => r.replaceAll(MARKS[depth], String(i + 1)))).flat();
  for (const [k, r] of Object.entries(x[2] || {})) out[k] = r;
  return out;
});
const TEXT = (hex) => Uint8Array.from(hex.match(/../g) || [], (b) => parseInt(b, 16));

/** Every parameter: {key, label, kind, scope, text, def, list, old, only, bytes}. */
export const TABLE = expand(ROWS).map((r) => {
  const [key, label, ks, text = '', def = '0', list = '', old = '', only = '', hex = ''] = r.replaceAll('\x02', '#').split('|');
  return { key, label, kind: ks[0], scope: Number(ks[1]), text, def: Number(def), list: list === '' ? null : LISTS[Number(list)], listId: list === '' ? -1 : Number(list), old, only: Number(only || 0), bytes: ks[0] === 't' ? TEXT(hex) : null };
});
