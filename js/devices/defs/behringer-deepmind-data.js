// Behringer DeepMind 12 (6, 12D): the effects' parameters and the value lists. Facts, not code: the names from the
// DeepMind 12 User Manual (chapter 9); the order, ranges, steps, units, start values and list texts from the parameter
// tables of the maker's own DeepMind application 1.0.7, read as data (file offsets in tests/behringer-deepmind12-app.test.js,
// which holds this file to them). A parameter's byte is its step: 0 is the minimum, steps - 1 the maximum; a negative
// step count divides the range by equal ratios instead of equal amounts. docs/devices/behringer-deepmind12.md.

const OFF_ON = ['Off', 'On'];
const FACTOR = ['1/4', '3/8', '1/2', '2/3', '1', '4/3', '3/2', '2', '3'];
const MOOD_TYPE = ['Low pass (LP)', 'High pass (HP)', 'Band pass (BP)', 'Notch (NO)'];
const MOOD_WAVE = ['Triangle (TRI)', 'Sine (SIN)', 'Saw up (SAW)', 'Saw down (SAW-)', 'Ramp (RMP)', 'Square (SQU)', 'Random (RND)'];
const POLES = ['2 poles', '4 poles'];
const MOD_FACTOR = ['1', '1/2', '2/3', '3/2'];
const MOD_MODE = ['Parallel (PAR)', 'Serial (SER)'];
const MOD_ROOM = ['Ambience', 'Club', 'Hall'];
const DELAY_MODE = ['Stereo (ST)', 'Cross (X)', 'Mono (M)', 'Ping-pong (PP)'];
const MOTOR = ['Stop', 'Run'];
const ROTOR = ['Slow', 'Fast'];
const MONO_ST = ['Mono', 'Stereo'];
const ST_MS = ['Stereo (ST)', 'Mid/Side (M/S)'];
const TC_PRESET = ['Ambience', 'Church', 'Gate', 'Hall', 'Lo Fi', 'Modulated', 'Plate', 'Room', 'Spring', 'Tile', 'Default'];
const PATTERN = ['1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1', '1/4x', '1/3x', '3/8x', '1/2x', '2/3x', '3/4x', '1x'];
const EQ_IN = ['In', 'Out']; // as the manual prints them (first, last)
const COMP_MODE = ['Off', 'Stereo (ST)', 'Dual (DUA)', 'Mid/Side (M/S)'];
const DIST = ['Valve', 'Saturation', 'Tube', 'Valve, post filter', 'Saturation, post filter', 'Tube, post filter'];
const CABINET = ['Off', 'VTw', 'VBs', 'A10', 'Mid', 'BFC', 'B60', 'V30', 'S78', 'Oax', 'A12', 'Rck'];
const GATE_MODE = ['Gate', 'Transient gate', 'Ducker'];
const GATE_ON = ['On', 'Off']; // as the manual prints them (first, last)
const DECIM_TYPE = ['Low pass (LP)', 'Band pass (BP)', 'High pass (HP)', 'Notch'];
const DECIM_AT = ['Before the effect (PRE)', 'On the delay only (POST)'];

// name, mix: which parameter is the wet / dry mix (-1 none), params: [name, minimum, maximum, steps, decimals, unit, start
// value, modulation destination, list]
export const FX = [
  { name: 'None', mix: -1, params: [] },
  { name: 'HallRev', mix: 5, params: [
    ['PreDelay', 0, 200, 101, 0, 'ms', 10, 0], ['Decay', 0.2, 5, -51, 2, 's', 25, 1], ['Size', 2, 100, 50, 0, '', 30, 0],
    ['Damping', 1000, 20000, -25, 1, 'Hz', 10, 1], ['Diffusion', 0, 100, 30, 0, '%', 25, 0], ['Mix', 0, 100, 101, 0, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 10, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 35, 1], ['BassMult', 0.5, 2, -51, 2, '', 25, 1],
    ['Spread', 0, 50, 51, 0, '', 25, 0], ['Shape', 0, 250, 51, 0, '', 25, 1], ['ModSpeed', 0, 100, 21, 0, '', 10, 0]] },
  { name: 'PlateRev', mix: 5, params: [
    ['PreDelay', 0, 200, 101, 0, 'ms', 32, 0], ['Decay', 0.5, 10, -51, 2, 's', 29, 1], ['Size', 2, 100, 50, 0, '', 50, 0],
    ['Damping', 1000, 20000, -25, 1, 'Hz', 23, 1], ['Diffusion', 0, 100, 30, 0, '%', 25, 0], ['Mix', 0, 100, 101, 1, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 13, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 48, 1], ['BassMult', 0.5, 2, -51, 2, '', 30, 1],
    ['Xover', 10, 500, -51, 0, 'Hz', 30, 1], ['ModDepth', 1, 50, 50, 0, '', 20, 0], ['ModSpeed', 0, 100, 21, 0, '', 3, 0]] },
  { name: 'RichPltRev', mix: 5, params: [
    ['PreDelay', 0, 200, 101, 0, 'ms', 5, 0], ['Decay', 0.3, 29, -51, 2, 's', 25, 1], ['Size', 4, 39, 36, 0, 'm', 27, 0],
    ['Damping', 1000, 20000, -25, 1, 'Hz', 15, 1], ['Diffusion', 0, 100, 26, 0, '%', 25, 0], ['Mix', 0, 100, 101, 1, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 20, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 30, 1], ['BassMult', 0.25, 4, -53, 2, '', 20, 1],
    ['Spread', 0, 50, 51, 0, '', 9, 0], ['Attack', 0, 100, 51, 0, '', 13, 1], ['Spin', 0, 100, 21, 0, '%', 10, 1]] },
  { name: 'AmbVerb', mix: 5, params: [
    ['PreDelay', 0, 200, 101, 0, 'ms', 8, 0], ['Decay', 0.2, 7.3, -51, 2, 's', 10, 1], ['Size', 2, 100, 50, 0, '', 28, 0],
    ['Damping', 1000, 20000, -25, 1, 'Hz', 10, 1], ['Diffusion', 0, 100, 30, 0, '%', 25, 0], ['Mix', 0, 100, 101, 0, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 10, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 30, 1], ['Mod', 0, 100, 51, 0, '%', 10, 0],
    ['TailGain', 0, 100, 51, 0, '%', 25, 1]] },
  { name: 'GatedRev', mix: 5, params: [
    ['PreDelay', 0, 200, 101, 0, 'ms', 4, 0], ['Decay', 140, 1000, 51, 0, 'ms', 15, 0], ['Attack', 0, 30, 31, 0, '', 6, 1],
    ['Density', 1, 50, 50, 0, '', 22, 1], ['Spread', 0, 100, 51, 0, '', 30, 0], ['Mix', 0, 100, 101, 1, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 15, 1], ['HiSvFreq', 200, 20000, -51, 0, 'Hz', 30, 1], ['HiSvGain', -30, 0, 61, 1, 'dB', 24, 1],
    ['Diffusion', 0, 100, 30, 0, '%', 25, 0]] },
  { name: 'Reverse', mix: 5, params: [
    ['PreDelay', 0, 200, 101, 0, 'ms', 15, 0], ['Decay', 140, 1000, -51, 0, 'ms', 40, 0], ['Rise', 0, 50, 51, 0, '', 14, 1],
    ['Diffusion', 0, 100, 30, 0, '%', 25, 0], ['Spread', 0, 100, 51, 0, '', 34, 0], ['Mix', 0, 100, 101, 1, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 15, 1], ['HiSvFreq', 200, 20000, -51, 0, 'Hz', 15, 1], ['HiSvGain', -30, 0, 61, 1, 'dB', 36, 1]] },
  { name: 'RackAmp', mix: -1, params: [
    ['PreAmp', 0, 10, 41, 1, '', 20, 1], ['Buzz', 0, 10, 41, 1, '', 20, 1], ['Punch', 0, 10, 41, 1, '', 20, 1],
    ['Crunch', 0, 10, 41, 1, '', 20, 1], ['Drive', 0, 10, 41, 1, '', 20, 1], ['Level', 0, 10, 41, 1, '', 20, 1],
    ['Low', 0, 10, 41, 1, '', 20, 1], ['High', 0, 10, 41, 1, '', 20, 1], ['Cabinet', 0, 1, 2, 0, '', 1, 0, OFF_ON]] },
  { name: 'MoodFilter', mix: 5, params: [
    ['Speed', 0.05, 20, -101, 2, 'Hz', 55, 0], ['Depth', 0, 100, 51, 0, '%', 21, 1], ['Reso', 0, 100, 21, 0, '%', 10, 1],
    ['Base Freq', 20, 15000, -101, 1, 'Hz', 40, 1], ['Type', 0, 3, 4, 0, '', 2, 0, MOOD_TYPE], ['Mix', 0, 100, 101, 0, '%', 100, 1],
    ['Wave', 0, 6, 7, 0, '', 1, 0, MOOD_WAVE], ['EnvMod', -100, 100, 101, 0, '%', 45, 1], ['Attack', 10, 250, -51, 0, 'ms', 2, 1],
    ['Release', 10, 500, -51, 0, 'ms', 20, 1], ['Drive', 0, 100, 51, 0, '%', 38, 1], ['Poles', 0, 1, 2, 0, '', 1, 0, POLES]] },
  { name: 'Phaser', mix: 5, params: [
    ['Speed', 0.05, 5, -101, 2, 'Hz', 50, 1], ['Depth', 0, 100, 51, 0, '%', 26, 1], ['Reso', 0, 80, 41, 0, '%', 22, 1],
    ['Base', 0, 50, 26, 0, '', 14, 1], ['Stages', 2, 12, 11, 0, '', 2, 0], ['Mix', 0, 100, 101, 0, '%', 50, 1],
    ['Wave', -50, 50, 21, 0, '', 5, 0], ['Phase', 0, 180, 37, 0, '', 0, 0], ['EnvMod', -100, 100, 41, 0, '%', 20, 1],
    ['Attack', 10, 1000, -51, 0, 'ms', 10, 1], ['Hold', 1, 2000, -51, 0, 'ms', 15, 1], ['Release', 10, 1000, -51, 0, 'ms', 15, 1]] },
  { name: 'Chorus', mix: 5, params: [
    ['Speed', 0.05, 5, -101, 2, 'Hz', 50, 1], ['WidthL', 0, 100, 21, 0, '%', 12, 1], ['WidthR', 0, 100, 21, 0, '%', 12, 1],
    ['DelayL', 0.5, 50, -51, 1, 'ms', 30, 0], ['DelayR', 0.5, 50, -51, 1, 'ms', 28, 0], ['Mix', 0, 100, 101, 0, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 15, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 30, 1], ['Phase', 0, 180, 37, 0, '', 20, 0],
    ['Wave', 0, 100, 21, 0, '%', 20, 0], ['Spread', 0, 100, 21, 0, '%', 20, 1]] },
  { name: 'Flanger', mix: 5, params: [
    ['Speed', 0.05, 5, -101, 2, 'Hz', 60, 1], ['WidthL', 0, 100, 21, 0, '%', 15, 1], ['WidthR', 0, 100, 21, 0, '%', 15, 1],
    ['DelayL', 0.5, 20, -51, 1, 'ms', 11, 0], ['DelayR', 0.5, 20, -51, 1, 'ms', 11, 0], ['Mix', 0, 100, 101, 0, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 20, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 40, 1], ['Phase', 0, 180, 37, 0, '', 36, 0],
    ['FeedLC', 10, 500, -51, 0, 'Hz', 15, 1], ['FeedHC', 200, 20000, -51, 0, 'Hz', 40, 1], ['Feed', -90, 90, 37, 0, '%', 29, 1]] },
  { name: 'ModDlyRev', mix: 11, params: [
    ['Time', 1, 1500, 255, 0, 'ms', 80, 0], ['Factor', 0, 3, 4, 0, '', 0, 0, MOD_FACTOR], ['Feedback', 0, 100, 51, 1, '%', 25, 1],
    ['FeedHC', 200, 20000, -51, 0, 'Hz', 35, 1], ['Depth', 0, 100, 21, 0, '%', 5, 1], ['Speed', 0.05, 10, -101, 2, 'Hz', 82, 1],
    ['Mode', 0, 1, 2, 0, '', 1, 0, MOD_MODE], ['Rtype', 0, 2, 3, 0, '', 1, 0, MOD_ROOM], ['Decay', 1, 10, 19, 1, '', 10, 1],
    ['Damp', 1000, 20000, -51, 0, 'Hz', 30, 1], ['Balance', -100, 100, 41, 0, '', 20, 1], ['Mix', 0, 100, 101, 0, '%', 50, 1]] },
  { name: 'Delay', mix: 0, params: [
    ['Mix', 0, 100, 101, 0, '%', 50, 1], ['Time', 1, 1500, 255, 0, 'ms', 80, 0], ['Mode', 0, 3, 4, 0, '', 1, 0, DELAY_MODE],
    ['FactorL', 0, 8, 9, 0, '', 4, 0, FACTOR], ['FactorR', 0, 8, 9, 0, '', 4, 0, FACTOR], ['Offset', -100, 100, 201, 0, 'ms', 100, 0],
    ['LoCut', 10, 500, -51, 0, 'Hz', 0, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 50, 1], ['FeedLC', 10, 500, -51, 0, 'Hz', 10, 1],
    ['FeedL', 0, 100, 51, 0, '%', 15, 1], ['FeedR', 0, 100, 51, 0, '%', 15, 1], ['FeedHC', 200, 20000, -51, 0, 'Hz', 50, 1]] },
  { name: '3TapDelay', mix: 11, params: [
    ['Time', 1, 1500, 255, 0, 'ms', 13, 0], ['GainT', 0, 100, 51, 0, '%', 38, 1], ['PanT', -100, 100, 41, 0, '%', 20, 1],
    ['Feedback', 0, 100, 51, 1, '%', 0, 1], ['FactorA', 0, 8, 9, 0, '', 7, 0, FACTOR], ['GainA', 0, 100, 51, 0, '%', 35, 1],
    ['PanA', -100, 100, 41, 0, '%', 39, 1], ['FactorB', 0, 8, 9, 0, '', 8, 0, FACTOR], ['GainB', 0, 100, 51, 0, '%', 32, 1],
    ['PanB', -100, 100, 41, 0, '%', 2, 1], ['X-Feed', 0, 1, 2, 0, '', 0, 0, OFF_ON], ['Mix', 0, 100, 101, 0, '%', 50, 1]] },
  { name: '4TapDelay', mix: 11, params: [
    ['Time', 1, 1500, 255, 0, 'ms', 90, 0], ['Gain', 0, 100, 51, 0, '%', 50, 1], ['Feedback', 0, 100, 51, 1, '%', 15, 1],
    ['Spread', 0, 6, 7, 0, '', 5, 0], ['FactorA', 0, 8, 9, 0, '', 4, 0, FACTOR], ['GainA', 0, 100, 51, 0, '%', 25, 1],
    ['FactorB', 0, 8, 9, 0, '', 7, 0, FACTOR], ['GainB', 0, 100, 51, 0, '%', 25, 1], ['FactorC', 0, 8, 9, 0, '', 8, 0, FACTOR],
    ['GainC', 0, 100, 51, 0, '%', 25, 1], ['X-Feed', 0, 1, 2, 0, '', 0, 0, OFF_ON], ['Mix', 0, 100, 101, 0, '%', 50, 1]] },
  { name: 'RotarySpkr', mix: 5, params: [
    ['LoSpeed', 0.1, 4, -101, 2, 'Hz', 30, 1], ['HiSpeed', 2, 10, -101, 2, 'Hz', 60, 1], ['Accel', 0, 100, 51, 0, '%', 17, 1],
    ['Distance', 0, 100, 51, 0, '%', 0, 1], ['Balance', -100, 100, 41, 0, '%', 12, 1], ['Mix', 0, 100, 101, 0, '%', 50, 1],
    ['Motor', 0, 1, 2, 0, '', 0, 1, MOTOR], ['Speed', 0, 1, 2, 0, '', 0, 1, ROTOR]] },
  { name: 'Chorus-D', mix: 2, params: [
    ['Power', 0, 1, 2, 0, '', 1, 0, OFF_ON], ['Mode', 0, 1, 2, 0, '', 1, 0, MONO_ST], ['Mix', 0, 100, 101, 0, '%', 50, 1],
    ['Sw1', 0, 1, 2, 0, '', 1, 0, OFF_ON], ['Sw2', 0, 1, 2, 0, '', 0, 0, OFF_ON], ['Sw3', 0, 1, 2, 0, '', 1, 0, OFF_ON],
    ['Sw4', 0, 1, 2, 0, '', 0, 0, OFF_ON]] },
  { name: 'Enhancer', mix: -1, params: [
    ['OutGain', -12, 12, 49, 1, 'dB', 24, 1], ['Spread', 0, 100, 51, 0, '%', 11, 1], ['BassGain', 0, 100, 51, 0, '%', 8, 1],
    ['BassFreq', 1, 50, 50, 0, '', 11, 1], ['MidGain', 0, 100, 51, 0, '%', 8, 1], ['MidQ', 1, 50, 50, 1, '', 25, 1],
    ['HiGain', 0, 100, 51, 0, '%', 6, 1], ['HiFreq', 1, 50, 50, 0, '', 40, 1], ['Solo', 0, 1, 2, 0, '', 0, 0, OFF_ON]] },
  { name: 'EdisonEX1', mix: -1, params: [
    ['On', 0, 1, 2, 0, '', 1, 0, OFF_ON], ['InMode', 0, 1, 2, 0, '', 0, 0, ST_MS], ['OutMode', 0, 1, 2, 0, '', 0, 0, ST_MS],
    ['StSpread', -50, 50, 51, 0, '', 25, 1], ['LMFSpread', -50, 50, 51, 0, '', 25, 1], ['Balance', -50, 50, 51, 0, '', 25, 1],
    ['CntrDist', -50, 50, 51, 0, '', 25, 1], ['Gain', -12, 12, 49, 1, 'dB', 24, 1]] },
  { name: 'Auto Pan', mix: -1, params: [
    ['Speed', 0.05, 5, -101, 2, 'Hz', 40, 1], ['Phase', 0, 180, 37, 0, '', 36, 1], ['Wave', -50, 50, 21, 0, '', 10, 1],
    ['Depth', 0, 100, 21, 0, '%', 10, 1], ['EnvSpd', 0, 100, 21, 0, '%', 0, 1], ['EnvDepth', 0, 100, 21, 0, '%', 0, 1],
    ['Attack', 10, 1000, -51, 0, 'ms', 10, 1], ['Hold', 1, 2000, -51, 0, 'ms', 10, 1], ['Release', 10, 1000, -51, 0, 'ms', 40, 1]] },
  { name: 'T-RayDelay', mix: 0, params: [
    ['Mix', 0, 100, 101, 0, '%', 50, 1], ['Delay', 0, 100, 101, 0, '%', 36, 1], ['Sustain', 0, 100, 101, 0, '%', 50, 1],
    ['Wobble', 0, 100, 51, 0, '%', 10, 1], ['Tone', 0, 100, 51, 0, '%', 25, 1]] },
  { name: 'TC-DeepVRB', mix: 4, params: [
    ['Preset', 0, 10, 11, 0, '', 1, 0, TC_PRESET], ['Decay', 0.1, 100, 101, 0, '%', 30, 1], ['Tone', -50, 50, 101, 0, '%', 50, 1],
    ['PreDelay', 0, 200, 201, 0, 'ms', 25, 0], ['Mix', 0, 100, 101, 0, '%', 50, 1]] },
  { name: 'FlangVerb', mix: 11, params: [
    ['Speed', 0.05, 4, -101, 2, 'Hz', 50, 1], ['Depth', 0, 100, 21, 0, '%', 15, 1], ['Delay', 0.5, 20, -51, 1, 'ms', 25, 0],
    ['Phase', 0, 180, 37, 0, '', 25, 1], ['Feedback', -90, 90, 37, 0, '%', 32, 1], ['Balance', -100, 100, 41, 0, '', 18, 1],
    ['PreDelay', 0, 200, 101, 0, 'ms', 14, 0], ['Decay', 0.1, 5, -51, 2, 's', 35, 1], ['Size', 2, 100, 74, 1, '', 24, 0],
    ['Damp', 1000, 20000, -51, 0, 'Hz', 40, 1], ['LoCut', 10, 500, -51, 0, 'Hz', 15, 1], ['Mix', 0, 100, 101, 0, '%', 50, 1]] },
  { name: 'ChorusVerb', mix: 11, params: [
    ['Speed', 0.05, 4, -101, 2, 'Hz', 40, 1], ['Depth', 0, 100, 21, 0, '%', 15, 1], ['Delay', 0.5, 50, -51, 1, 'ms', 30, 0],
    ['Phase', 0, 180, 37, 0, '', 36, 1], ['Wave', 0, 100, 21, 0, '%', 20, 0], ['Balance', -100, 100, 41, 0, '', 25, 1],
    ['PreDelay', 0, 200, 101, 0, 'ms', 10, 0], ['Decay', 0.1, 5, -51, 2, 's', 35, 1], ['Size', 2, 100, 50, 0, '', 40, 0],
    ['Damp', 1000, 20000, -51, 0, 'Hz', 40, 1], ['LoCut', 10, 500, -51, 0, 'Hz', 20, 1], ['Mix', 0, 100, 101, 0, '%', 50, 1]] },
  { name: 'DelayVerb', mix: 11, params: [
    ['Time', 1, 1500, 255, 0, 'ms', 80, 0], ['Pattern', 0, 13, 14, 0, '', 5, 0, PATTERN], ['FeedHC', 1000, 20000, -51, 0, 'Hz', 30, 1],
    ['Feedback', 0, 100, 51, 1, '%', 20, 1], ['X-Feed', 0, 100, 51, 0, '%', 20, 1], ['Balance', -100, 100, 41, 0, '', 20, 1],
    ['PreDelay', 0, 200, 101, 0, 'ms', 50, 0], ['Decay', 0.1, 5, -51, 2, 's', 20, 1], ['Size', 2, 100, 50, 0, '', 26, 0],
    ['Damp', 1000, 20000, -51, 0, 'Hz', 40, 1], ['LoCut', 10, 500, -51, 0, 'Hz', 20, 1], ['Mix', 0, 100, 101, 0, '%', 100, 1]] },
  { name: 'ChamberRev', mix: 5, params: [
    ['PreDelay', 0, 200, 255, 0, 'ms', 28, 0], ['Decay', 0.3, 29, -51, 2, 's', 25, 1], ['Size', 4, 76, 37, 0, 'm', 30, 0],
    ['Damping', 1000, 20000, -25, 1, 'Hz', 10, 1], ['Diffusion', 0, 100, 26, 0, '%', 25, 0], ['Mix', 0, 100, 101, 1, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 15, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 25, 1], ['BassMult', 0.25, 4, -53, 2, '', 26, 1],
    ['Spread', 0, 50, 51, 0, '', 33, 0], ['Shape', 0, 250, 51, 0, '', 20, 1], ['Spin', 0, 100, 21, 0, '%', 10, 0]] },
  { name: 'RoomRev', mix: 5, params: [
    ['PreDelay', 0, 200, 255, 0, 'ms', 0, 0], ['Decay', 0.3, 29, -51, 2, 's', 25, 1], ['Size', 4, 76, 37, 0, 'm', 36, 0],
    ['Damping', 1000, 20000, -25, 1, 'Hz', 10, 1], ['Diffusion', 0, 100, 26, 0, '%', 25, 0], ['Mix', 0, 100, 101, 1, '%', 50, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 15, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 25, 1], ['BassMult', 0.25, 4, -53, 2, '', 26, 1],
    ['Spread', 0, 50, 51, 0, '', 33, 0], ['Shape', 0, 250, 51, 0, '', 20, 1], ['Spin', 0, 100, 21, 0, '%', 10, 0]] },
  { name: 'VintageRev', mix: 10, params: [
    ['PreDelay', 0, 200, 101, 0, 'ms', 5, 0], ['Size', 1, 100, 101, 0, '%', 50, 0], ['Decay', 0, 1, 101, 1, '%', 20, 1],
    ['Lo Mult', 0.1, 10, -101, 2, '', 50, 1], ['Hi Mult', 0.1, 10, -101, 2, '', 50, 1], ['Density', 0, 100, 51, 0, '%', 20, 1],
    ['LoCut', 10, 500, -51, 0, 'Hz', 20, 1], ['HiCut', 200, 20000, -51, 0, 'Hz', 50, 1], ['ER Level', 0, 100, 51, 0, '%', 20, 1],
    ['ER Delay', 0, 200, 101, 0, 'ms', 50, 0], ['Mix', 0, 100, 101, 0, '%', 100, 1], ['Freeze', 0, 1, 2, 0, '', 0, 1, OFF_ON]] },
  { name: 'DualPitch', mix: 5, params: [
    ['Semi1', -12, 12, 25, 0, '', 19, 1], ['Cent1', -50, 50, 101, 0, '', 50, 1], ['Delay1', 1, 500, -101, 1, 'ms', 25, 0],
    ['Gain1', 0, 100, 51, 0, '%', 50, 1], ['Pan1', -100, 100, 41, 0, '%', 10, 1], ['Mix', 0, 100, 101, 0, '%', 100, 1],
    ['Semi2', -12, 12, 25, 0, '', 0, 1], ['Cent2', -50, 50, 101, 0, '', 50, 1], ['Delay2', 1, 500, -101, 1, 'ms', 25, 0],
    ['Gain2', 0, 100, 51, 0, '%', 100, 1], ['Pan2', -100, 100, 41, 0, '%', 30, 1], ['HiCut', 2000, 20000, -51, 0, 'Hz', 40, 1]] },
  { name: 'MidasEQ', mix: -1, params: [
    ['LoShelfGain', -16, 16, 65, 1, 'dB', 32, 1], ['LoShelfFreq', 16, 400, -101, 0, 'Hz', 51, 1], ['LoMidGain', -16, 16, 65, 1, 'dB', 32, 1],
    ['LoMidFreq', 80, 2000, -101, 0, 'Hz', 51, 1], ['LoMidQ', 0.3, 5, 101, 1, '', 25, 1], ['HiMidGain', -16, 16, 65, 1, 'dB', 32, 1],
    ['HiMidFreq', 320, 8000, -101, 0, 'Hz', 51, 1], ['HiMidQ', 0.3, 5, 101, 1, '', 25, 1], ['HiShelfGain', -16, 16, 65, 1, 'dB', 32, 1],
    ['HiShelfFreq', 1000, 20000, -101, 0, 'Hz', 51, 1], ['EQ', 0, 1, 2, 0, '', 1, 1, EQ_IN]] },
  { name: 'FairComp', mix: -1, params: [
    ['Mode', 0, 3, 4, 0, '', 1, 0, COMP_MODE], ['InGainL/M', -20, 10, 61, 1, '', 24, 1], ['ThreshL/M', 0, 10, 101, 1, '', 50, 1],
    ['TimeL/M', 1, 6, 6, 0, '', 2, 0], ['DCBiasL/M', 0, 100, 51, 0, '%', 25, 1], ['OutGainL/M', -18, 6, 49, 1, 'dB', 20, 1],
    ['Bias Bal', -100, 100, 41, 0, '%', 30, 1], ['InGainR/S', -20, 10, 61, 1, '', 24, 1], ['ThreshR/S', 0, 10, 101, 1, '', 50, 1],
    ['TimeR/S', 1, 6, 6, 0, '', 2, 0], ['DCBiasR/S', 0, 100, 51, 0, '%', 25, 1], ['OutGainR/S', -18, 6, 49, 1, 'dB', 20, 1]] },
  { name: 'MulBndDist', mix: -1, params: [
    ['InGain', -24, 24, 101, 1, 'dB', 50, 1], ['Dist Type', 0, 5, 6, 0, '', 1, 0, DIST], ['LowBand Lev', -12, 12, 51, 1, 'dB', 25, 1],
    ['Low Drive', 0, 100, 51, 0, '%', 17, 1], ['Xover 1', 30, 9000, -51, 0, 'Hz', 29, 1], ['MidBand Lev', -12, 12, 51, 1, 'dB', 22, 1],
    ['Mid Drive', 0, 100, 51, 0, '%', 25, 1], ['Xover 2', 30, 9000, -51, 0, 'Hz', 38, 1], ['HiBand Lev', -12, 12, 51, 1, 'dB', 30, 1],
    ['Hi Drive', 0, 100, 51, 0, '%', 12, 1], ['Cabinet', 0, 11, 12, 0, '', 3, 0, CABINET], ['OutGain', -12, 12, 51, 1, 'dB', 25, 1]] },
  { name: 'NoiseGate', mix: -1, params: [
    ['Threshold', -50, 0, 101, 1, 'dB', 0, 1], ['Range', -100, 0, 101, 1, 'dB', 0, 1], ['Attack', 0.02, 20, 51, 1, 'ms', 25, 1],
    ['Release', 2, 2000, -51, 0, 'ms', 37, 1], ['Hold', 2, 2000, -51, 0, 'ms', 10, 1], ['Punch', -6, 6, 13, 0, '', 6, 1],
    ['Mode', 0, 2, 3, 0, '', 0, 0, GATE_MODE], ['Power', 0, 1, 2, 0, '', 0, 0, GATE_ON]] },
  { name: 'DecimDelay', mix: 0, params: [
    ['Mix', 0, 100, 101, 0, '%', 50, 1], ['Time', 1, 1500, 255, 0, 'ms', 80, 0], ['DownSample', 0, 100, 201, 0, '%', 34, 1],
    ['FactorL', 0, 8, 9, 0, '', 4, 0, FACTOR], ['FactorR', 0, 8, 9, 0, '', 4, 0, FACTOR], ['Bit-Reduce', 24, 1, 96, 2, '', 0, 1],
    ['Cutoff', 30, 20000, -101, 0, 'Hz', 100, 1], ['Resonance', 0, 100, 101, 0, '%', 30, 1], ['Type', 0, 3, 4, 0, '', 0, 0, DECIM_TYPE],
    ['FeedL', 0, 100, 51, 0, '%', 15, 1], ['FeedR', 0, 100, 51, 0, '%', 15, 1], ['Decimate', 0, 1, 2, 0, '%', 1, 0, DECIM_AT]] },
  { name: 'VintgPitch', mix: 5, params: [
    ['Semi1', -12, 12, 25, 0, '', 19, 1], ['Cent1', -50, 50, 101, 0, '', 50, 1], ['Delay1', 1, 500, -101, 1, 'ms', 25, 0],
    ['Feedback1', 0, 100, 101, 0, '%', 0, 1], ['Pan1', -100, 100, 41, 0, '%', 10, 1], ['Mix', 0, 100, 101, 0, '%', 100, 1],
    ['Semi2', -12, 12, 25, 0, '', 0, 1], ['Cent2', -50, 50, 101, 0, '', 50, 1], ['Delay2', 1, 500, -101, 1, 'ms', 25, 0],
    ['Feedback2', 0, 100, 101, 0, '%', 0, 1], ['Pan2', -100, 100, 41, 0, '%', 30, 1], ['HiCut', 2000, 20000, -51, 0, 'Hz', 40, 1]] },
];

/** An effect parameter's value for its byte. */
export function fxValue([, min, max, steps], v) {
  const n = Math.abs(steps) - 1;
  const t = Math.max(0, Math.min(1, v / n));
  return steps < 0 ? min * (max / min) ** t : min + (max - min) * t;
}
export function fxText(p, v) {
  if (p[8]) return p[8][v] ?? String(v);
  if (v > Math.abs(p[3]) - 1) return `${v} (out of range)`;
  const x = fxValue(p, v);
  const [dec, unit] = [p[4], p[5]];
  if (unit === 'Hz' && x >= 1000) return `${(x / 1000).toFixed(2)} kHz`;
  return `${x.toFixed(dec)}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`;
}

const DIV_ARP = ['1/2', '3/8', '1/3', '1/4', '3/16', '1/6', '1/8', '3/32', '1/12', '1/16', '1/24', '1/32', '1/48'];
export const L = {
  offOn: OFF_ON,
  lfoShape: ['Sine', 'Triangle', 'Square', 'Ramp up', 'Ramp down', 'Sample & hold', 'Sample & glide'],
  range: ["16'", "8'", "4'"],
  pwmSource: ['Manual', 'LFO 1', 'LFO 2', 'VCA envelope', 'VCF envelope', 'Mod envelope'],
  pitchSource: ['LFO 1', 'LFO 2', 'VCA envelope', 'VCF envelope', 'Mod envelope', 'LFO 1 (unipolar)', 'LFO 2 (unipolar)'],
  porta: ['Normal', 'Fingered', 'Fixed rate', 'Fixed rate, fingered', 'Exponential', 'Exponential, fingered', 'Fixed +2', 'Fixed -2', 'Fixed +5', 'Fixed -5', 'Fixed +12', 'Fixed -12', 'Fixed +24', 'Fixed -24'],
  pitchTo: ['Oscillators 1 + 2', 'Oscillator 1 only'],
  lfo: ['LFO 1', 'LFO 2'],
  polarity: ['Negative', 'Positive'],
  poles: ['4 pole', '2 pole'],
  envTrigger: ['Key', 'LFO 1', 'LFO 2', 'Loop', 'Control sequencer'],
  priority: ['Lowest', 'Highest', 'Last'],
  polyphony: ['Poly', 'Unison 2', 'Unison 3', 'Unison 4', 'Unison 6', 'Unison 12', 'Mono', 'Mono 2', 'Mono 3', 'Mono 4', 'Mono 6', 'Poly 6', 'Poly 8'],
  trigger: ['Mono', 'Retrigger', 'Legato', 'One-shot'],
  seqClock: ['4 notes', '3 notes', '2 notes', '1 note', '1/2', '3/8', '1/3', '1/4', '3/16', '1/6', '1/8', '3/32', '1/12', '1/16', '3/64', '1/24', '1/32', '3/128', '1/48', '1/64'],
  seqLoop: ['Loop', 'Key sync', 'Key sync & loop'],
  arpMode: ['Up', 'Down', 'Up & down', 'Up inverted', 'Down inverted', 'Up & down inverted', 'Up alternate', 'Down alternate', 'Random', 'As played', 'Chord'],
  arpClock: DIV_ARP,
  routing: ['M-1: serial 1-2-3-4', 'M-2: parallel 1/2, serial 3-4', 'M-3: parallel 1/2, parallel 3/4', 'M-4: parallel 1/2/3/4', 'M-5: parallel 1/2/3, serial 4', 'M-6: serial 1-2, parallel 3/4',
    'M-7: serial 1, parallel 2/3/4', 'M-8: parallel (serial 1-2-3)/4', 'M-9: serial 3-4, feedback (1-2)', 'M-10: serial 4, feedback (1-2-3)'],
  fxMode: ['Insert', 'Send', 'Bypass'],
  category: ['None', 'Bass', 'Pad', 'Lead', 'Mono', 'Poly', 'Stab', 'SFX', 'Arp', 'Seq', 'Perc', 'Ambient', 'Modular', 'User 1', 'User 2', 'User 3', 'User 4'],
  modSource: ['None', 'Pitch bend', 'Mod wheel', 'Foot control', 'Breath control', 'Pressure', 'LFO 1', 'LFO 2', 'VCA envelope', 'VCF envelope', 'Mod envelope', 'Note number', 'Note velocity', 'Control sequencer',
    'LFO 1 (unipolar)', 'LFO 2 (unipolar)', 'LFO 1 (fade)', 'LFO 2 (fade)', 'Note off velocity', 'Voice number', 'CC X (115)', 'CC Y (116)', 'CC Z (117)', 'Unison voice', 'Expression'],
  modDest: ['None', 'LFO 1 rate', 'LFO 1 delay', 'LFO 1 slew', 'LFO 1 shape', 'LFO 2 rate', 'LFO 2 delay', 'LFO 2 slew', 'LFO 2 shape', 'Osc 1+2 pitch', 'Osc 1 pitch', 'Osc 2 pitch', 'Osc 1 pitch mod depth', 'PWM depth',
    'Tone mod depth', 'Osc 2 pitch mod depth', 'Portamento time', 'VCF frequency', 'VCF resonance', 'VCF envelope depth', 'VCF LFO depth', 'All envelope rates', 'All attacks', 'All decays', 'All sustains', 'All releases',
    ...['VCA env', 'VCF env', 'Mod env'].map((e) => `${e} rates`), ...['VCA env', 'VCF env', 'Mod env'].map((e) => `${e} curves`),
    ...['VCA env', 'VCF env', 'Mod env'].flatMap((e) => ['attack', 'decay', 'sustain', 'release', 'attack curve', 'decay curve', 'sustain curve', 'release curve'].map((s) => `${e} ${s}`)),
    'VCA, all voices', 'VCA, active voices', 'VCA envelope depth', 'Pan spread', 'VCA pan', 'Osc 2 level', 'Noise level', 'High-pass frequency', 'Unison detune', 'Osc drift', 'Parameter drift', 'Drift rate', 'Arp gate', 'Sequencer slew',
    ...Array.from({ length: 8 }, (_, i) => `Mod ${i + 1} depth`),
    ...Array.from({ length: 48 }, (_, i) => `Effect ${Math.floor(i / 12) + 1} parameter ${(i % 12) + 1}`),
    ...Array.from({ length: 4 }, (_, i) => `Effect ${i + 1} level`), 'Osc 1+2 fine', 'Osc 1 fine', 'Osc 2 fine'],
};

/** The application's default program (its 242 parameters), the start value of a new program. */
export const DEFAULT_PROGRAM = [
  0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 5, 2, 2, 0, 255, 0, 0, 0, 128, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 128, 255, 128, 0, 128, 0,
  128, 0, 0, 128, 128, 128, 0, 128, 0, 128, 0, 0, 128, 128, 128, 0, 128, 0, 128, 0, 255, 255, 128, 128, 2, 0, 0, 0, 0, 0,
  0, 128, 0, 0, 0, 128, 0, 0, 128, 0, 0, 128, 0, 0, 128, 0, 0, 128, 0, 0, 128, 0, 0, 128, 0, 0, 128, 0, 9, 14,
  0, 2, 0, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
  128, 128, 128, 128, 128, 0, 0, 120, 9, 1, 128, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 100, 100, 1, 68, 101, 102, 97, 117, 108, 116, 32, 80, 114, 111, 103, 114, 97, 109, 0, 0,
  0, 128,
];

/** The application's largest value per numbered global setting (its number is 300 + index), and its start values. */
export const GLOBAL_MAX = [2, 1, 15, 0, 16, 16, 3, 2, 1, 1, 1, 0, 16, 16, 3, 2, 1, 1, 0, 16, 16, 3, 2, 1, 1, 5, 1, 127, 128, 2, 2, 255, 6, 9, 1, 1, 9, 10, 1, 1, 1, 1, 1, 255, 255, 1, 1, 1, 1, 1, 1, 127, 127, 97, 1];
export const GLOBAL_INIT = [1, 0, 0, 0, 1, 1, 2, 1, 0, 0, 0, 0, 1, 1, 2, 1, 0, 0, 0, 1, 1, 2, 1, 0, 0, 2, 1, 0, 0, 0, 0, 128, 0, 0, 1, 1, 9, 9, 0, 2, 1, 1, 1, 64, 0, 1, 0, 0, 0, 0, 0, 0, 127, 48, 0];
