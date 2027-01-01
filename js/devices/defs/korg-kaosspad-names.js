// The programs of the Kaoss Pad KP3+: what the display shows (its number within a kind, then the name that runs over the pad). Read from the
// unit's own program, 1.04.
const KP3_PLUS = [
  'FLt1 MorphFilt,FLt2 LPF,FLt3 HPF,FLt4 BPF,FLt5 72dB LPF,FLt6 LPF&Delay,FLt7 HPF&Delay,FLt8 BPF+&Delay,FLt9 LPF&Reverb,FL10 HPF&Reverb,FL11 BPF+&Rvb',
  'FL12 VowelFilt,FL13 PhoneFilt,FL14 RadioFilt,FL15 RadioIso,FL16 Center Cut,FL17 MidCutFilt,FL18 Isolator,FL19 Iso&Dist,FL20 Iso&Delay,Eq1 4bandEQ',
  'Eq2 8bandEQ,Mod1 VinylBreak,Mod2 BreakVerb,Mod3 JET+,Mod4 JET-,Mod5 ManuPhaser,Mod6 TalkFilter,Mod7 DigiTalk,Mod8 Duck Comp,Mod9 Compressor',
  'Md10 LowComp,Md11 Decimator,Md12 Decima&HPF,Md13 FuzzDist,Md14 BrokenMod,Md15 RingMod&HP,Md16 PitchShift,Md17 MidPitch,Md18 Pitch&Dly,LFO1 Jag Filter',
  'LFO2 LFO LPF,LFO3 LFO HPF,LFO4 LFO BPF+,LFO5 LFO HP&Dly,LFO6 InfinitHP+,LFO7 RandomLPF,LFO8 RandomHPF+,LFO9 Yoi Yoi,LF10 Flanger,LF11 DeepFlange',
  'LF12 MidFlanger,LF13 Flange&LPF,LF14 Flange&Dly,LF15 InfiniFlng,LF16 Phaser,LF17 MidPhaser,LF18 Phaser&Dly,LF19 StepPhaser,LF20 AutoPan,LF21 MidAutoPan',
  'LF22 Slicer,LF23 MidSlicer,LF24 Slicer&LPF,LF25 Slicer&HPF,LF26 Gate&LPF,LF27 Gate&HPF,dLY1 Delay,dLY2 Echo Break,dLY3 RvsEchoBrk,dLY4 Lofi Echo',
  'dLY5 One Delay,dLY6 TapeEcho,dLY7 DubEcho,dLY8 FdbckEcho,dLY9 SmoothDly,dL10 LowCutDly,dL11 PingPongDl,dL12 LCR Delay,dL13 3bandDelay,dL14 RvsDlyMix',
  'dL15 3bandRvsDl,dL16 GateRvbDly,dL17 Delay&Rvb,rEV1 PumpReverb,rEV2 FreezeVerb,rEV3 Reverbreak,rEV4 Reverb,rEV5 Reverb2,rEV6 SpringRvb,rEV7 GateReverb',
  'rEV8 ReversGate,Grn1 GrainShift,Grn2 Beat Grain,Grn3 MidGrain,Grn4 MidGrain+,Grn5 Grain&HPF,Grn6 StuttGrain,LoP1 LooperF/R,LoP2 BreakLoop,LoP3 Loop&Rvs',
  'LoP4 FreezeLoop,LoP5 HighLooper,LoP6 ShuttleLop,LoP7 Slice Loop,LoP8 BreakLoop2,LoP9 KP2 Looper,LP10 VinylLoop,LP11 RewindLoop,LP12 Looper&LPF',
  'LP13 Looper&HPF,LP14 Loop&Flang,LP15 Loop&Pitch,LP16 Loop&Decim,LP17 LoopIso&HP,LP18 Loop&Iso+,LP19 Loop&OSC,LP20 Loop&Noise,SMp1 SmplEndPnt',
  'SMp2 SmplRoll,SMp3 SmplFw/Rvs,SMp4 SmpFastF/R,SMp5 SmplF/R&Dl,SMp6 SmplStrtch,SMp7 SmplGrain,CrS1 4smpXFader,CrS2 XFadeStrch,CrS3 XFade&LPF',
  'CrS4 XFade&HPF,drM1 HouseBeat,drM2 BeatBox,drM3 TribalBeat,drM4 ElectrBeat,drM5 PadDrum1,drM6 PadDrum2,Syn1 SawBass,Syn2 SquBass,Syn3 Pump Noize',
  'Syn4 Lofi Talk,Syn5 MetalicSyn,Syn6 Siren,Syn7 LFOSin,Syn8 LFOSqu,Syn9 Resonator,SY10 SynLooper,Voc1 Vocoder,Voc2 Voc Bass,Voc3 Vocoder M7',
  'Voc4 Vocoder m7,Voc5 VocoderMix',
].join(',').split(',');

/** What the effects are, by the number of the first program of each kind. */
const KINDS = [['filter', 0], ['eq', 20], ['modulation', 22], ['lfo', 40], ['delay', 67], ['reverb', 84], ['grain', 92], ['looper', 98], ['sampler', 118], ['crossfade', 125], ['drums', 129], ['synth', 135], ['vocoder', 145]];
const programs = (l, kinds) => l.map((text, i) => ({ text, name: text.slice(text.indexOf(' ') + 1), kind: kinds.findLast(([, from]) => from <= i)[0] }));
export const PLUS = programs(KP3_PLUS, KINDS);

/** The programs of the KP3, from Korg's effect program list (2006). */
const KP3 = [
  'FLt1 LPF,FLt2 HPF,FLt3 BPF+,FLt4 72dB LPF,FLt5 LPF&Delay,FLt6 HPF&Delay,FLt7 BPF+&Delay,FLt8 LPF&Reverb,FLt9 HPF&Reverb,FL10 BPF+&Rvb,FL11 MorphFilt',
  'FL12 RadioFilt,FL13 RadioIso,FL14 Isolator,FL15 Iso&Dist,FL16 Iso&Delay,Eq1 4bandEQ,Eq2 8bandEQ,Mod1 Jet,Mod2 ManuPhaser,Mod3 TalkFilter,Mod4 DigiTalk',
  'Mod5 RingMod&HP,Mod6 PitchShift,Mod7 MidPitch,Mod8 Pitch&Dly,Mod9 BrokenMod,Md10 FuzzDist,Md11 Decimator,Md12 Decima&HPF,CMP1 Compressor,CMP2 LowComp',
  'LFO1 LFO LPF,LFO2 LFO HPF,LFO3 LFO BPF+,LFO4 LFO HP&Dly,LFO5 InfinitHP+,LFO6 RandomLPF,LFO7 RandomHPF+,LFO8 Flanger,LFO9 DeepFlange,LF10 MidFlanger',
  'LF11 Flange&LPF,LF12 Flange&Dly,LF13 InfiniFlng,LF14 Phaser,LF15 MidPhaser,LF16 Phaser&Dly,LF17 StepPhaser,LF18 AutoPan,LF19 MidAutoPan,LF20 Slicer',
  'LF21 MidSlicer,LF22 Slicer&LPF,LF23 Slicer&HPF,LF24 Gate&LPF,LF25 Gate&HPF,dLY1 Delay,dLY2 SmoothDly,dLY3 LowCutDly,dLY4 PingPongDl,dLY5 LCR Delay',
  'dLY6 3bandDelay,dLY7 MultiTapDl,dLY8 BPF Slide,dLY9 ReverseDly,dL10 RvsDlyMix,dL11 3bandRvsDl,dL12 GateRvbDly,dL13 Delay&Rvb,dL14 TapeEcho',
  'dL15 DubEcho,dL16 FdbckEcho,rVb1 Reverb,rVb2 Reverb2,rVb3 SpringRvb,rVb4 GateReverb,rVb5 ReversGate,rVb6 3bandGateR,Grn1 GrainShift,Grn2 MidGrain',
  'Grn3 MidGrain+,Grn4 Grain&HPF,Grn5 Grain&HPF+,LoP1 LooperF/R,LoP2 VinylLoop,LoP3 RewindLoop,LoP4 Looper&LPF,LoP5 Looper&HPF,LoP6 Loop&Flang',
  'LoP7 Loop&Pitch,LoP8 Loop&Decim,LoP9 LoopIso&HP,LP10 Loop&Iso+,LP11 BassLooper,LP12 Loop&OSC,LP13 Loop&Noise,SMP1 SmplEndPnt,SMP2 SmplRoll',
  'SMP3 SmplFw/Rvs,SMP4 SmpFastF/R,SMP5 SmplF/R&Dl,SMP6 SmplStrtch,SMP7 SmplGrain,CrS1 4smpXFader,CrS2 XFadeStrch,CrS3 XFade&LPF,CrS4 XFade&HPF',
  'drM1 HouseBeat,drM2 BeatBox,drM3 TribalBeat,drM4 ElectrBeat,drM5 PadDrum1,drM6 PadDrum2,SYn1 SawBass,SYn2 SquBass,SYn3 SawSynth,SYn4 SquSynth',
  'SYn5 MetalicSyn,SYn6 Siren,SYn7 LFOSin,SYn8 LFOSqu,SYn9 Noise,SY10 SynLooper,Voc1 Vocoder,Voc2 Vocoder M7,Voc3 Vocoder m7,Voc4 VocoderMix',
].join(',').split(',');
const KP3_KINDS = [['filter', 0], ['eq', 16], ['modulation', 18], ['compressor', 30], ['lfo', 32], ['delay', 57], ['reverb', 73], ['grain', 79], ['looper', 84], ['sampler', 97], ['crossfade', 104], ['drums', 108], ['synth', 114], ['vocoder', 124]];
export const FIRST = programs(KP3, KP3_KINDS);
