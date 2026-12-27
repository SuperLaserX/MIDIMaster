// Moog Muse, patches of system 1.4: every setting of a patch file in the order of the file, with its range, its knob curve, its
// CC number and its text. From the system itself, checked with its program in an emulator. Notes: docs/devices/moog-muse.md.
//
// A row: '[*]key | kind | group | label | help'. *: each timbre has its own value. Kinds are explained at KINDS below.

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);

// ------------------------------------------------------------------ lists: [text in the file, text shown]
const L = (s) => s.split('|').map((x) => { const [file, label] = x.split('='); return { file, label: label ?? file }; });
const SOURCES = 'none=None|lfo1Uni=LFO 1 (uni)|lfo1Bi=LFO 1 (bi)|lfo2Uni=LFO 2 (uni)|lfo2Bi=LFO 2 (bi)|pitchLfoUni=Pitch LFO (uni)|pitchLfoBi=Pitch LFO (bi)|randomTrigUni=Random at key (uni)|randomTrigBi=Random at key (bi)|filterEnv=Filter envelope|vcaEnv=VCA envelope|kb=Keyboard|gate=Gate|trig=Trigger|velocity=Velocity|afterPressure=Aftertouch|macroUni=Macro (uni)|macroBi=Macro (bi)|modWheelUni=Mod wheel (uni)|modWheelBi=Mod wheel (bi)|gLfo1Uni=Global LFO 1 (uni)|gLfo1Bi=Global LFO 1 (bi)|gLfo2Uni=Global LFO 2 (uni)|gLfo2Bi=Global LFO 2 (bi)|gEg1=Global envelope 1|gEg2=Global envelope 2|gRTrig1Uni=Global random 1 (uni)|gRTrig1Bi=Global random 1 (bi)|gRTrig2Uni=Global random 2 (uni)|gRTrig2Bi=Global random 2 (bi)|expPedal=Expression pedal|susPedal=Sustain pedal|cvIn1=CV in 1|cvIn2=CV in 2|offset=Offset';
export const LISTS = {
  sync: L('combined=All|straight=Straight|triplet=Triplet|dotted=Dotted'),
  arpDiv: L('combined=All|straight=Straight|triplet=Triplet|dotted=Dotted'),
  lfo: L('triangle=Triangle|ramp=Sawtooth|square=Square|random=Random|user=User wave'),
  user: L('chebySine=Cheby|waveChhirp=Chirp|fauxDelay=Faux delay|foldFlat=Fold flat|foldTooth=Fold tooth|halfSteppedSine=Half stepped|seasick=Seasick|steppedStretch=Step stretch|tiltAWhirl=Tilt a whirl|wobbler=Wobble|sine=Sine'),
  modOsc: L('sine=Sine|ramp=Ramp|saw=Sawtooth|square=Square|random=Noise'),
  octave: L("16'|8'|4'|2'"),
  order: L('serial=Serial|stereo=Stereo|par=Parallel'),
  track: L('off=Off|half=1:2|full=1:1'),
  link: L('off=Cutoff|half=Inverse cutoff|full=All knobs'),
  glide: L('lcr=Constant rate|lct=Constant time|exp=Exponential'),
  bend: L(range(13).map((i) => `${i}=${i} semitone${i === 1 ? '' : 's'}`).join('|')),
  velocity: L('soft=Soft|med=Medium|hard=Hard'),
  drive: L('low=Low|high=High'),
  source: L(SOURCES),
  fn: L('none=None|slew=Slew|cubic=Cubic|exp=Exponential|log=Logarithmic|comp=Comparator|maxClip=Max clip|minClip=Min clip|symClip=Symmetric clip|scale=Scale|fadeA=Fade in|fadeD=Fade out from key on|fadeR=Fade out from key off|fadeAR=Fade in and out|max=Higher of both|min=Lower of both|sum=Sum|diff=Difference|multiply=Product'),
  fnDest: L('none=None|source=Source|controller=Controller|both=Both|dest=Destination'),
  dest: L("none=None|lfo1Rate=LFO 1 rate|lfo1Amp=LFO 1 amplitude|lfo2Rate=LFO 2 rate|lfo2Amp=LFO 2 amplitude|pitchLfoRate=Pitch LFO rate|pitchLfoShape=Pitch LFO shape|pitchLfoAmount=Pitch LFO amount|kb=Keyboard|osc1Freq=Osc 1 frequency|osc1TriSaw=Osc 1 triangle/saw|osc1Pw=Osc 1 pulse width|osc1WaveMix=Osc 1 wave mix|osc2Freq=Osc 2 frequency|osc2TriSaw=Osc 2 triangle/saw|osc2Pw=Osc 2 pulse width|osc2WaveMix=Osc 2 wave mix|oscFmAmount=Osc FM amount|modOscFreq=Mod osc frequency|modOscPitchAmount=Mod osc pitch amount|modOscPwmAmount=Mod osc PWM amount|modOscFilterAmount=Mod osc filter amount|modOscVcaAmount=Mod osc VCA amount|detune=Detune|glide=Glide|mixOsc1=Mixer osc 1|mixOsc2=Mixer osc 2|mixModOsc=Mixer mod osc|mixRingMod=Mixer ring mod|mixNoise=Mixer noise|mixClipping=Mixer overload|filter1Cutoff=Filter 1 cutoff|filter1Res=Filter 1 resonance|filter1EnvAmount=Filter 1 envelope amount|filter2Cutoff=Filter 2 cutoff|filter2Res=Filter 2 resonance|filter2EnvAmount=Filter 2 envelope amount|filterLinkedCutoff=Both cutoffs|filterEnvAttack=Filter envelope attack|filterEnvDecay=Filter envelope decay|filterEnvSustain=Filter envelope sustain|filterEnvRelease=Filter envelope release|vcaEnvAttack=VCA envelope attack|vcaEnvDecay=VCA envelope decay|vcaEnvSustain=VCA envelope sustain|vcaEnvRelease=VCA envelope release|timbreVol=Timbre volume|vcaPan=Pan|vcaPanSpread=Pan spread|cvOut1=CV out 1|cvOut2=CV out 2|gLfo1Rate=Global LFO 1 rate|gLfo1Amp=Global LFO 1 amplitude|gLfo2Rate=Global LFO 2 rate|gLfo2Amp=Global LFO 2 amplitude|gEnv1Attack=Global envelope 1 attack|gEnv1Decay=Global envelope 1 decay|gEnv1Sustain=Global envelope 1 sustain|gEnv1Release=Global envelope 1 release|gEnv2Attack=Global envelope 2 attack|gEnv2Decay=Global envelope 2 decay|gEnv2Sustain=Global envelope 2 sustain|gEnv2Release=Global envelope 2 release|delayTimeL=Delay time left|delayTimeR=Delay time right|delayTimeLinked=Delay time both|delayFeedback=Delay feedback|delayDiffAmnt=Delay diffusion|delayDiffModAmnt=Delay chorused diffusion|delayDiffTime=Delay diffusion time|delayCutoff=Delay filter|delayMultitap=Delay multi-tap|delayMix=Delay mix|delaySend=Delay send"),
  three: L('off=Off|on=On|invert=Inverted'),
  delayFilter: L('dj=DJ (low pass / high pass)|tilt=Tilt|bpf=Band pass|notch=Notch'),
  bits: L('12bit=12 bit|16bit=16 bit'),
  arpOrder: L('ord=As played|pat=Pattern|rnd=Random'),
  arpRange: L('1=1 octave|2=2 octaves|3=3 octaves|4=4 octaves'),
  alternate: L('off=Off|outer=Outer first|inner=Inner first'),
  octaves: L('pattern=After the pattern|note=After each note|random=Random'),
};

// ------------------------------------------------------------------ knobs: [lowest, highest, curve, steps of the control]
// Curves: x 0..1 (what the knob and the CC give) -> 0..1 of the range, or for the signed ones -> the value
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const signed = (f) => (x, lo, hi) => { const v = lo + (hi - lo) * x; return clamp(v > 0 ? Math.max(0, f(v)) : -Math.max(0, f(-v)), lo, hi); };
const spread = (f) => (x, lo, hi) => lo + (hi - lo) * clamp(f(x), 0, 1);
export const CURVES = {
  linear: (x, lo, hi) => lo + (hi - lo) * x,
  attack: spread((x) => 0.003 * Math.exp(5.2 * x + 0.66) - 0.006),
  fall: spread((x) => Math.exp(1.8 * x - 1.6) - 0.205),
  amount: signed((v) => Math.exp(1.8 * v - 1.6) - 0.202),
  filter: signed((v) => (Math.log(v + 0.202) + 1.6) * 0.56179774),
  modOsc: signed((v) => (Math.log(2.3 * v + 0.1) + 2.3) * 0.31496063),
};
export const KNOBS = {
  pct: [0, 1, 'linear', 1000], bi: [-1, 1, 'linear', 200], pan: [0, 1, 'linear', 200], curve: [-1, 1, 'linear', 200], attack: [0.001, 10, 'attack', 1000], fall: [0.001, 10, 'fall', 1000],
  amount: [0, 1, 'amount', 1000], biAmount: [-1, 1, 'amount', 1000], filterAmount: [-1, 1, 'filter', 1000], modAmount: [0, 1, 'modOsc', 1000], pitch: [-7, 7, 'linear', 1400], cutoff: [0, 1, 'linear', 1000],
  rate: [0, 1, 'linear', 1000], hz: [0, 1000, 'linear', 1000], feedback: [0, 4 / 3, 'amount', 1000], hpf: [20, 500, 'linear', 480], lpf: [2000, 11750, 'linear', 975], diffusion: [0, 12000, 'linear', 1200], lowCut: [0.4, 1, 'linear', 1000],
  delay: [0, 2, 'linear', 2000], divide: [0, 1, 'linear', 1000], swing: [0.25, 0.75, 'linear', 500], gate: [0.01, 0.99, 'linear', 980],
};
/** The value of a knob at x (0..1), and the x of a value: the curves only rise, so it is found by halving. */
export const knobValue = (kind, x) => { const [lo, hi, c] = KNOBS[kind]; return CURVES[c](clamp(x, 0, 1), lo, hi); };
export function knobPlace(kind, v) {
  const [lo, hi, c] = KNOBS[kind];
  if (c === 'linear') return clamp((v - lo) / (hi - lo), 0, 1);
  let a = 0, b = 1;
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (knobValue(kind, m) < v) a = m; else b = m; }
  return (a + b) / 2;
}
/** The curves stand still at their ends: the part of a knob's way that changes something, [from, to]. */
const SPANS = Object.fromEntries(Object.entries(KNOBS).map(([k, [lo, hi, c]]) => {
  if (c === 'linear') return [k, [0, 1]];
  const edge = (test) => { let a = 0, b = 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (test(knobValue(k, m))) b = m; else a = m; } return b; };
  return [k, [edge((v) => v > lo), edge((v) => v >= hi)]];
}));
/** The same for the controls of the editor: s 0..1 goes over the part that changes something. */
export const controlValue = (kind, s) => { const [lo, hi] = KNOBS[kind], [a, b] = SPANS[kind] ?? [0, 1]; return s <= 0 ? lo : s >= 1 ? hi : knobValue(kind, a + (b - a) * s); };
export const controlPlace = (kind, v) => { const [lo, hi] = KNOBS[kind], [a, b] = SPANS[kind] ?? [0, 1]; return v <= lo ? 0 : v >= hi ? 1 : clamp((knobPlace(kind, v) - a) / (b - a), 0, 1); };

// ------------------------------------------------------------------ the rows
// KINDS: b[:off text~on text] a switch, l:list, i:lowest:highest, steps (64 bits), or a name of KNOBS
const DEST_NOTE = 'The global LFOs and envelopes, the delay and the CV outs are there once for all voices: they take no source that each voice has for itself (LFO 1 and 2, pitch LFO, random at key, filter and VCA envelope)';
const AMOUNT_NOTE = 'Controller amount and depth together stay within -100 to 100';
const POLARITY = 'Used by the Assign button of the unit';
const limits = (p, g) => `${p}RateLowLimit|hz|${g}|Lowest rate\n${p}RateHighLimit|hz|${g}|Highest rate`;
const envelopeCurves = (p, g) => `${p}AttackCurve|curve|${g}|Attack curve\n${p}DecayCurve|curve|${g}|Decay curve\n${p}ReleaseCurve|curve|${g}|Release curve`;
const STEAL = 'b:From zero~From release', GRESET = 'Restart with the sequence';
const V1 = 'Filter envelope', V2 = 'VCA envelope', G1 = 'Global envelope 1', G2 = 'Global envelope 2', GL = ['Global LFO 1', 'Global LFO 2'];
const gEg = (n, g) => `gEg${n}Attack|attack|${g}|Attack\ngEg${n}Decay|fall|${g}|Decay\ngEg${n}Sustatin|pct|${g}|Sustain\ngEg${n}Release|fall|${g}|Release\n${envelopeCurves(`gEg${n}`, g)}\ngEg${n}Loop|b|${g}|Loop\ngEg${n}VoiceStealingMode|${STEAL}|${g}|Taken voice\ngEg${n}Multitrig|b|${g}|Multi trigger\ngEg${n}Velocity|b|${g}|Velocity\ngEg${n}VelocityAmount|pct|${g}|Velocity amount\ngEg${n}VelocityCurve|l:velocity|${g}|Velocity curve`;
const lfo = (n) => { const g = `LFO ${n}`, p = `*lfo${n}`; return `${p}Rate|rate|${g}|Rate\n${p}Waveshape|l:lfo|${g}|Wave\n${p}Amount|amount|${g}|Amplitude\n${p}KbReset|b|${g}|Restart at key\n${p}UserWaveform|l:user|${g}|User wave\n${limits(p, g)}\n${p}GlobalPerVoice|b:Global~Per voice|${g}|Type\n${p}DefaultAssignPolarity|b:Uni~Bi|${g}|Assign polarity|${POLARITY}\n${p}Invert|b|${g}|Inverted|Not in the menus of the unit\n${p}RandomRateKnobBehavior|b:Stops at zero~Never stops|${g}|Rate knob, Random wave\n${p}Sync|b|${g}|Tempo sync\n${p}SyncType|l:sync|${g}|Note values`; };
const oscillator = (n) => { const g = `Oscillator ${n}`, p = `*oscillator${n}`; return `${p}Pitch|pitch|${g}|Frequency\n${p}PulseWidth|pct|${g}|Pulse width\n${p}TriRampAngle|pct|${g}|Triangle / saw\n${p}WaveshapeMix|pct|${g}|Wave mix|0%: triangle and saw, 100%: pulse\n${p}Octave|l:octave|${g}|Octave\n${p}Fm|b|${g}|${n === 1 ? 'FM from osc 2' : 'FM from osc 1'}\n${p}Glide|b|${g}|Glide`; };
const envelope = (p, g) => `*${p}Attack|attack|${g}|Attack\n*${p}Decay|fall|${g}|Decay\n*${p}Sustain|pct|${g}|Sustain\n*${p}Release|fall|${g}|Release\n*${p}Loop|b|${g}|Loop\n*${p}Velocity|b|${g}|Velocity\n${envelopeCurves(`*${p}`, g)}\n*${p}VoiceStealingMode|${STEAL}|${g}|Taken voice\n*${p}MultiTrig|b|${g}|Multi trigger|In mono and unison: each new key starts the envelope again`;
const slots = (key, kind, label, help = '') => range(16, 1).map((i) => `*modMap${key}${String(i).padStart(2, '0')}|${kind}|Mod map|${label}|${help}|${i}`).join('\n');
const MO = 'Modulation oscillator', PL = 'Pitch LFO', DL = 'Delay', DC = 'Delay character', DO = 'Delay filters and outputs', AR = 'Arpeggiator', AP = 'Arpeggio directions', TB = 'Timbres', VO = 'Voices', CO = 'Controllers', FI = 'Both filters', OX = 'Sync and FM';

const TEXT = `delayPingPongMode|b|${DL}|Ping pong
delayTimeMode|b:Crossfade~Pitch shift|${DL}|When the time changes
delayResolution|l:bits|${DL}|Resolution
delayCharacterFilter|l:three|${DC}|Filter by character
delayCharacterFilterType|l:delayFilter|${DC}|Filter type
delayCharacterMultiTap|l:three|${DC}|Multi-tap by character
delayCharacterDiffusion|l:three|${DC}|Diffusion by character
delayCharacterDiffusionTime|diffusion|${DC}|Diffusion time
delayHpf|hpf|${DO}|High pass
delayLpf|lpf|${DO}|Low pass
delayMainOutMix|b|${DO}|Delay on the main output
delayHeadphoneOutMix|b|${DO}|Delay on the headphones
voiceControlDynamicVoiceAllocation|b|${TB}|Timbres take voices from each other
*vcaEnvelopeVelocityAmount|pct|${V2}|Velocity amount
*vcaEnvelopeVelocityCurve|l:velocity|${V2}|Velocity curve
*filterEnvelopeVelocityAmount|pct|${V1}|Velocity amount
*filterEnvelopeVelocityCurve|l:velocity|${V1}|Velocity curve
*sustainOn|b|${CO}|Sustain pedal
*pitchWheelRange|l:bend|${CO}|Pitch wheel range
*pitchLfoResetOnStart|b|${PL}|${GRESET}
*lfo1ResetOnStart|b|LFO 1|${GRESET}
*lfo2ResetOnStart|b|LFO 2|${GRESET}
*filterLinkMode|l:link|${FI}|Link mode|What filter 2 moves on filter 1 while Link is on
gLfo1Rate|rate|${GL[0]}|Rate
gLfo2Rate|rate|${GL[1]}|Rate
${limits('gLfo1', GL[0])}
${limits('gLfo2', GL[1])}
gLfo1Amp|amount|${GL[0]}|Amplitude
gLfo2Amp|amount|${GL[1]}|Amplitude
gLfo1Sync|b|${GL[0]}|Tempo sync
gLfo2Sync|b|${GL[1]}|Tempo sync
gLfo1DefaultAssignPolarity|b:Uni~Bi|${GL[0]}|Assign polarity|${POLARITY}
gLfo2DefaultAssignPolarity|b:Uni~Bi|${GL[1]}|Assign polarity|${POLARITY}
gLfo1SyncType|l:sync|${GL[0]}|Note values
gLfo2SyncType|l:sync|${GL[1]}|Note values
gLfo1KbReset|b|${GL[0]}|Restart at key
gLfo2KbReset|b|${GL[1]}|Restart at key
gLfo1ResetOnStart|b|${GL[0]}|${GRESET}
gLfo2ResetOnStart|b|${GL[1]}|${GRESET}
gLfo1Waveform|l:lfo|${GL[0]}|Wave
gLfo2Waveform|l:lfo|${GL[1]}|Wave
gLfo1UserWaveform|l:user|${GL[0]}|User wave
gLfo2UserWaveform|l:user|${GL[1]}|User wave
${gEg(1, G1)}
${gEg(2, G2)}
gRt1Source|b:Timbre A~Timbre B|Global random|Random 1 trigger
gRt2Source|b:Timbre A~Timbre B|Global random|Random 2 trigger
delaySend|pct|${DO}|Send
*mixerClippingRange|l:drive|Mixer|Overload range
*lfo1Env|b|LFO 1|Envelope mode|The wave runs once after each start
*lfo2Env|b|LFO 2|Envelope mode|The wave runs once after each start
gLfo1Env|b|${GL[0]}|Envelope mode|The wave runs once after each start
gLfo2Env|b|${GL[1]}|Envelope mode|The wave runs once after each start
gEg1Source|b:Timbre A~Timbre B|${G1}|Trigger
gEg2Source|b:Timbre A~Timbre B|${G2}|Trigger
savedDisplayTimbre|b:Timbre A~Timbre B|${TB}|Shown after loading
savedLinkedEdit|b|${TB}|Edit both together
*pitchLfoRate|rate|${PL}|Rate
*pitchLfoWaveshape|bipct|${PL}|Shape|From sawtooth through triangle to ramp
*pitchLfoAmount|biAmount|${PL}|Amount
*pitchLfoEnvelope|b|${PL}|Envelope mode|The wave runs once at each key, always positive
*pitchLfoKbReset|b|${PL}|Restart at key
*pitchLfoOsc1|b|${PL}|To osc 1
*pitchLfoOsc2|b|${PL}|To osc 2
*pitchLfoModulationOsc|b|${PL}|To mod osc
*pitchLfoDetune|b|${PL}|To detune
*pitchLfoDefaultAssignPolarity|b:Uni~Bi|${PL}|Assign polarity|${POLARITY}
*pitchLfoGlobalPerVoice|b:Global~Per voice|${PL}|Type
*pitchLfoSync|b|${PL}|Tempo sync
*pitchLfoSyncType|l:sync|${PL}|Note values
${limits('*pitchLfo', PL)}
${lfo(1)}
${lfo(2)}
*modulationOscillatorPitch|pct|${MO}|Frequency|Audio off: below hearing to about 1 kHz. Audio on: about 20 Hz to 3 kHz
*modulationOscillatorWaveshape|l:modOsc|${MO}|Wave
*modulationOscillatorAudio|b|${MO}|Audio range
*modulationOscillatorKbTrack|b|${MO}|Key tracking
*modulationOscillatorKbReset|b|${MO}|Restart at key
*modulationOscillatorUnipolar|b|${MO}|Unipolar
*modulationOscillatorGlide|b|${MO}|Glide
*modulationOscillatorPitchAmount|pct|${MO}|Pitch amount
*modulationOscillatorPitchOsc1|b|${MO}|Pitch of osc 1
*modulationOscillatorPitchOsc2|b|${MO}|Pitch of osc 2
*modulationOscillatorPwmAmount|modAmount|${MO}|PWM amount
*modulationOscillatorPwmOsc1|b|${MO}|PWM of osc 1
*modulationOscillatorPwmOsc2|b|${MO}|PWM of osc 2
*modulationOscillatorFilterAmount|modAmount|${MO}|Filter amount
*modulationOscillatorFilter1|b|${MO}|Cutoff of filter 1
*modulationOscillatorFilter2|b|${MO}|Cutoff of filter 2
*modulationOscillatorVcaAmount|pct|${MO}|VCA amount
*modulationOscillatorVcaPan|b|${MO}|Pan
*oscillatorsFmAmount|pct|${OX}|FM amount
*oscillator1FmMinAmount|pct|${OX}|2 to 1 FM, lowest|The FM amount of osc 1 at the left end of the knob
*oscillator1FmMaxAmount|pct|${OX}|2 to 1 FM, highest|The FM amount of osc 1 at the right end of the knob
*oscillator2FmMinAmount|pct|${OX}|1 to 2 FM, lowest|The FM amount of osc 2 at the left end of the knob
*oscillator2FmMaxAmount|pct|${OX}|1 to 2 FM, highest|The FM amount of osc 2 at the right end of the knob
*oscillatorsSync|b|${OX}|Sync 2 to 1|Osc 2 starts with osc 1. Its frequency knob then covers 13 semitones each way
${oscillator(1)}
${oscillator(2)}
*mixerOsc1|pct|Mixer|Osc 1
*mixerRingMod|pct|Mixer|Ring mod
*mixerOsc2|pct|Mixer|Osc 2
*mixerModOsc|pct|Mixer|Mod osc
*mixerNoise|pct|Mixer|Noise
*mixerClipping|pct|Mixer|Overload
*filtersOrder|l:order|${FI}|Order
*filtersLinkCutoffs|b|${FI}|Link
*filter1Cutoff|cutoff|Filter 1|Cutoff
*filter1Resonance|pct|Filter 1|Resonance
*filter1EnvelopeAmount|filterAmount|Filter 1|Envelope amount
*filter1HighPass|b|Filter 1|High pass
*filter1KbTrack|l:track|Filter 1|Key tracking
*filter2Cutoff|cutoff|Filter 2|Cutoff
*filter2Resonance|pct|Filter 2|Resonance
*filter2EnvelopeAmount|filterAmount|Filter 2|Envelope amount
*filter2KbTrack|l:track|Filter 2|Key tracking
*timbreVolume|pct|VCA|Level
*vcaPan|pan|VCA|Pan
*vcaPanSpread|pct|VCA|Pan spread
*vcaEnvelopeAmount|pct|VCA|Envelope amount|Together with Offset always 100 %
*vcaOffset|pct|VCA|Offset|Opens the VCA without a key: the voices sound all the time. Together with Envelope amount always 100 %
*vcaPanSpreadRandomize|b|VCA|Random pan spread
*vcaPanSpreadFixedVoice|b:Left / right~Even|VCA|Pan spread mode
*vcaLfoPhaseSpread|b|VCA|LFO phase spread
${envelope('filterEnvelope', V1)}
${envelope('vcaEnvelope', V2)}
delayTimeLeft|delay|${DL}|Time left
delayTimeRight|delay|${DL}|Time right
delayFeedback|feedback|${DL}|Feedback
delayColor|bipct|${DC}|Character
delayMix|pct|${DL}|Mix
delaySync|b|${DL}|Tempo sync
delayLink|b|${DL}|Link the times
delayTimbreAlpha|b|${DL}|Timbre A
delayTimbreBeta|b|${DL}|Timbre B
delaySyncType|l:sync|${DL}|Note values
outputLowCut|lowCut|Output|Low cut
*macro|pct|${CO}|Macro knob
*macroDefaultAssignPolarity|b:Uni~Bi|${CO}|Macro assign polarity|${POLARITY}
*modWheelDefaultAssignPolarity|b:Uni~Bi|${CO}|Mod wheel assign polarity|${POLARITY}
arpClockDiv|divide|${AR}|Note value
*arpOn|b|${AR}|On
arpFwBw|b|${AR}|Forward / backward
arpOrder|l:arpOrder|${AR}|Direction
arpRange|l:arpRange|${AR}|Octave range
arpRestStyle|b:Shift~Skip|${AR}|Note on a rest|Shift: it plays on the next step. Skip: it is left out
arpProbRestStyle|b:Shift~Skip|${AR}|Note on a random rest|Shift: it plays on the next step. Skip: it is left out
arpPatternDirection|b:Up~Down|${AP}|Pattern: way
arpPatternAlternate|l:alternate|${AP}|Pattern: alternate
arpPatternLeapfrogFw|i:1:8|${AP}|Pattern: steps forward
arpPatternLeapfrogBw|i:0:7|${AP}|Pattern: steps back|Always less than the steps forward
arpRandomAllowRepeats|b|${AP}|Random: notes may repeat|Off: every note plays once before one plays again
arpSwing|swing|${AR}|Swing
arpGateLen|gate|${AR}|Gate length
arpRestStepLength|i:1:64|${AR}|Steps in the rhythm
arpRestSteps|steps|Rhythm|Steps
arpGateProb|pct|${AR}|Gate probability|Below 100% steps become rests at random
arpClockDivType|l:arpDiv|${AR}|Note values
arpOctaveMovement|l:octaves|${AR}|Octave change
arpFwBwPivot|b|${AP}|Forward / backward: repeat the end notes
arpFwBwRandomLength|i:2:64|${AP}|Forward / backward: random steps
arpLockLength|i:2:64|${AR}|Lock loop|Length of the loop that the Lock button repeats
*voiceControlDetune|pct|${VO}|Detune
*voiceControlUnison|b|${VO}|Unison
*voiceControlMono|b|${VO}|Mono
timbreSplit|b|${TB}|Split
timbreStack|b|${TB}|Stack
timbreEditAlpha|b|${TB}|Edit button A
timbreEditBeta|b|${TB}|Edit button B
voiceControlSplitPoint|i:12:96|${TB}|Split point
voiceControlTimbreACount|i:0:8|${TB}|Voices of timbre A|Together with timbre B always 8
voiceControlTimbreBCount|i:0:8|${TB}|Voices of timbre B|Together with timbre A always 8
*glide|pct|${VO}|Glide
*glideType|l:glide|${VO}|Glide type
${slots('Source', 'l:source', 'Source')}
${slots('Controller', 'l:source', 'Controller')}
${slots('ControllerAmount', 'bi', 'Controller amount', AMOUNT_NOTE)}
${slots('Function', 'l:fn', 'Function')}
${slots('FunctionParameter', 'pct', 'Function amount')}
${slots('FunctionDest', 'l:fnDest', 'Function on', 'Destination: only and always with the functions that join source and controller (Higher of both to Product)')}
${slots('Dest', 'l:dest', 'Destination', DEST_NOTE)}
${slots('FunctionDepth', 'bi', 'Depth', AMOUNT_NOTE)}
${slots('Solo', 'b', 'Solo')}
${slots('Mute', 'b', 'Mute')}`;

// a two-way percentage is shown as -100..100
KNOBS.bipct = [0, 1, 'linear', 200];

/** The CC that each setting takes and sends; the others are only in the patch file. */
const CC = { 5: 'glide', 7: 'timbreVolume', 8: 'outputLowCut', 9: 'vcaPanSpread', 10: 'vcaPan', 12: 'lfo1Rate', 13: 'lfo1Amount', 14: 'lfo1Waveshape', 15: 'lfo2Rate', 16: 'lfo2Amount', 17: 'lfo2Waveshape', 18: 'pitchLfoRate', 19: 'pitchLfoWaveshape', 20: 'pitchLfoAmount', 21: 'pitchLfoOsc1', 22: 'pitchLfoOsc2', 23: 'pitchLfoModulationOsc', 24: 'pitchLfoDetune', 25: 'modulationOscillatorPitch', 26: 'modulationOscillatorAudio', 27: 'modulationOscillatorKbTrack', 28: 'modulationOscillatorWaveshape', 29: 'modulationOscillatorKbReset', 30: 'modulationOscillatorUnipolar', 31: 'modulationOscillatorPitchAmount', 33: 'modulationOscillatorPitchOsc1', 34: 'modulationOscillatorPitchOsc2', 35: 'modulationOscillatorPwmAmount', 36: 'modulationOscillatorPwmOsc1', 37: 'modulationOscillatorPwmOsc2', 39: 'modulationOscillatorFilterAmount', 40: 'modulationOscillatorFilter1', 41: 'modulationOscillatorFilter2', 42: 'modulationOscillatorVcaAmount', 43: 'modulationOscillatorVcaPan', 44: 'oscillator1Octave', 45: 'oscillator1Pitch', 46: 'oscillator1TriRampAngle', 47: 'oscillator1PulseWidth', 48: 'oscillator1WaveshapeMix', 49: 'oscillator2Octave', 50: 'oscillator2Pitch', 51: 'oscillator2TriRampAngle', 52: 'oscillator2PulseWidth', 53: 'oscillator2WaveshapeMix', 54: 'oscillatorsSync', 55: 'oscillator1Fm', 56: 'oscillator2Fm', 57: 'oscillatorsFmAmount', 58: 'mixerOsc1', 59: 'mixerOsc2', 60: 'mixerRingMod', 61: 'mixerModOsc', 62: 'mixerNoise', 65: 'mixerClipping', 66: 'filter1HighPass', 67: 'filter1Cutoff', 68: 'filter1Resonance', 69: 'filter1EnvelopeAmount', 70: 'filter1KbTrack', 72: 'filter2Cutoff', 73: 'filter2Resonance', 75: 'filter2EnvelopeAmount', 76: 'filter2KbTrack', 77: 'filtersLinkCutoffs', 78: 'filtersOrder', 79: 'filterEnvelopeAttack', 80: 'filterEnvelopeDecay', 81: 'filterEnvelopeSustain', 82: 'filterEnvelopeRelease', 83: 'filterEnvelopeLoop', 85: 'filterEnvelopeVelocity', 86: 'vcaEnvelopeAttack', 87: 'vcaEnvelopeDecay', 88: 'vcaEnvelopeSustain', 89: 'vcaEnvelopeRelease', 90: 'vcaEnvelopeLoop', 91: 'vcaEnvelopeVelocity', 92: 'voiceControlDetune', 93: 'delayTimeLeft', 94: 'delayTimeRight', 95: 'delayLink', 102: 'delaySync', 103: 'delayFeedback', 104: 'delayColor', 105: 'delayMix', 106: 'delayTimbreAlpha', 107: 'delayTimbreBeta', 108: 'voiceControlUnison', 109: 'voiceControlMono', 111: 'arpClockDiv', 112: 'arpOn', 113: 'arpFwBw', 114: 'arpOrder', 115: 'arpRange' };
/** These go to the timbre that the panel of the unit shows, whatever the channel (or to the global LFOs and envelopes in G MOD EDIT). */
export const PANEL_CC = new Set([12, 13, 15, 16, 79, 80, 81, 82, 86, 87, 88, 89]);

const SIZE = { b: 1, l: 1, i: 1, steps: 8 };
const byKey = Object.fromEntries(Object.entries(CC).map(([n, k]) => [k, Number(n)]));
/** Every key of the file, in its order: {key, both (a value per timbre), kind, arg, group, label, help, slot, cc, size, at}. */
export const ROWS = TEXT.split('\n').map((line) => {
  const [k, type, group, label, help, slot] = line.split('|'), key = k.replace('*', ''), [kind, ...arg] = type.split(':');
  return { key, both: k[0] === '*', kind, arg, group, label, help: help || '', slot: slot ? Number(slot) : 0, cc: byKey[key] ?? null, size: SIZE[kind] ?? 4, at: 0 };
});
// the data of a patch: the values of timbre A, of timbre B, the shared ones, the name of the file
export const TIMBRE = ROWS.filter((r) => r.both).reduce((n, r) => { r.at = n; return n + r.size; }, 0);
export const NAME_AT = ROWS.filter((r) => !r.both).reduce((n, r) => { r.at = n; return n + r.size; }, 2 * TIMBRE);
export const NAME = 16, SIZE_ALL = NAME_AT + NAME;
export const ROW = Object.fromEntries(ROWS.map((r) => [r.key, r]));

/** The settings of a patch that is not loaded: what the file must hold when nothing else is known. Values as in the file. */
export const DEFAULTS = {
  delayCharacterFilter: 'on', delayCharacterDiffusionTime: 6000, delayHpf: 20, delayLpf: 11750, delayMainOutMix: 1, delayHeadphoneOutMix: 1, voiceControlDynamicVoiceAllocation: 1,
  sustainOn: 1, pitchWheelRange: '7', delaySend: 1, gRt2Source: 1, gEg2Source: 1, outputLowCut: 0.4, delayColor: 0.5, delayTimeLeft: 0.5, delayTimeRight: 0.5, delayFeedback: 0.25, delayMix: 0.25,
  arpClockDiv: 0.7, arpClockDivType: 'straight', arpPatternLeapfrogFw: 1, arpRandomAllowRepeats: 1, arpSwing: 0.5, arpGateLen: 0.5, arpRestStepLength: 16, arpRestSteps: -1n, arpGateProb: 1, arpFwBwRandomLength: 2, arpLockLength: 16,
  timbreEditAlpha: 1, voiceControlSplitPoint: 48, voiceControlTimbreACount: 8, pitchLfoWaveshape: 0.5, modulationOscillatorPitch: 0.35, modulationOscillatorGlide: 1, oscillator1FmMaxAmount: 1, oscillator2FmMaxAmount: 1,
  mixerOsc1: 0.9, filter1HighPass: 1, filter2Cutoff: 1, timbreVolume: 1, vcaPan: 0.5, vcaEnvelopeAmount: 1,
  ...Object.fromEntries(['pitchLfo', 'lfo1', 'lfo2', 'gLfo1', 'gLfo2'].flatMap((p) => [[`${p}Rate`, 0.1], [`${p}RateLowLimit`, 0.01], [`${p}RateHighLimit`, 40], [`${p}DefaultAssignPolarity`, 1]])),
  lfo1Amount: 1, lfo2Amount: 1, gLfo1Amp: 1, gLfo2Amp: 1,
  ...Object.fromEntries([1, 2].flatMap((n) => [[`oscillator${n}PulseWidth`, 0.5], [`oscillator${n}TriRampAngle`, 1], [`oscillator${n}Octave`, "8'"], [`oscillator${n}Glide`, 1]])),
  ...Object.fromEntries(['filterEnvelope', 'vcaEnvelope', 'gEg1', 'gEg2'].flatMap((p) => [[`${p}Attack`, 0.001], [`${p}Decay`, 1], [`${p}Release`, 0.5], [`${p}AttackCurve`, -0.25], [`${p}DecayCurve`, 0.62], [`${p}ReleaseCurve`, 0.62], [`${p}VelocityAmount`, 1], [`${p}VelocityCurve`, 'med']])),
  vcaEnvelopeSustain: 0.85, gEg1Sustatin: 0.9, gEg2Sustatin: 0.9, gEg1Multitrig: 1, gEg2Multitrig: 1, filterEnvelopeVoiceStealingMode: 1, vcaEnvelopeVoiceStealingMode: 1, filterEnvelopeMultiTrig: 1, vcaEnvelopeMultiTrig: 1,
  ...Object.fromEntries(range(16, 1).map((i) => [`modMapFunctionDest${String(i).padStart(2, '0')}`, 'source'])),
};

// ------------------------------------------------------------------ texts of values
const D = (list, s) => list.map((x) => `${x}${s}`), WHOLE = ['64', '32', '16', '8', '4', '2', '1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64'];
const mix = (list, from, first) => { const out = [...first]; for (const [i, x] of list.entries()) { out.push(x, ...(list[i + 1] ? [`${list[i + 1]} D`] : []), `${x} T`); } return out.slice(from); };
/** Note values of a synced knob, by the list "Note values": for the LFOs, and (shorter) for the delay times and the arpeggiator. */
export const DIVISIONS = {
  lfo: { combined: mix(WHOLE, 0, ['64 D']), straight: WHOLE, triplet: D(WHOLE, ' T'), dotted: D(WHOLE, ' D') },
  arp: { combined: ['1 D', '2 T', ...mix(WHOLE.slice(6), 0, [])], straight: WHOLE.slice(6), triplet: D(WHOLE.slice(5), ' T'), dotted: D(WHOLE.slice(6), ' D') },
};
/** The sequencer and the arpeggiator: 8 note values. "All" goes through them, their dotted and their triplet values by length. */
const CLOCK = ['2', '1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64'];
DIVISIONS.clock = { combined: [...CLOCK.flatMap((x, i) => [`${x} D`, ...(i ? [`${CLOCK[i - 1]} T`] : []), x]), '1/64 T'], straight: CLOCK, triplet: D(CLOCK, ' T'), dotted: D(CLOCK, ' D') };
/** The note value at place x of the knob: 24 places, three for each of the 8 values. */
export const clockText = (type, x) => { const i = Math.floor(clamp(x, 0, 1) * 23 + 1e-4), kind = LISTS.sync[type]?.file; return kind in DIVISIONS.clock && kind !== 'combined' ? DIVISIONS.clock[kind][Math.floor(i / 3)] : DIVISIONS.clock.combined[i]; };
export const divisionText = (table, type, x) => { const list = DIVISIONS[table][LISTS.sync[type]?.file] ?? DIVISIONS[table].combined; return list[Math.floor(clamp(x, 0, 1) * (list.length - 1) + 1e-6)]; };
const hzAt = (n) => (n <= 194 ? n * n * 0.00053209 : 1000 * 2 ** (7 * (n / 1000 - 1)));
/** Hz of an LFO between its limits: both limits are places 0-1000 of one table, the knob goes from one to the other. */
export const lfoHz = (x, low, high) => { const p = x * hzPlace(high) + (1 - x) * hzPlace(low), i = Math.min(999, Math.floor(p)); return hzAt(i) + (hzAt(i + 1) - hzAt(i)) * (p - i); };
export const hzPlace = (hz) => { let a = 0, b = 1000; for (let i = 0; i < 40; i++) { const m = (a + b) / 2, k = Math.min(999, Math.floor(m)); if (hzAt(k) + (hzAt(k + 1) - hzAt(k)) * (m - k) < hz) a = m; else b = m; } return (a + b) / 2; };
/** The highest place of a lowest rate under this highest rate: the unit keeps 5 places between them. */
export const lowUnder = (high) => { const p = Math.max(0, hzPlace(high) - 5), i = Math.min(999, Math.floor(p)); return hzAt(i) + (hzAt(i + 1) - hzAt(i)) * (p - i); };
export const placeHz = (p) => hzAt(Math.round(p));
/** The least highest rate: with 0.013302, the same place of the knob, the unit refuses the whole file. */
export const HIGH_MIN = 0.013304;
export const hzText = (v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${v.toFixed(2)} Hz`);
