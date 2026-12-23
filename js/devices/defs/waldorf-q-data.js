// Waldorf Q and Q+: the texts their OS (3.02, 3.54) shows for values where they differ from the Micro Q's (waldorf-microq-data.js), taken
// from the OS (leading zeros left out). Used by waldorf-q-params.js.

/** Sources of the standard modulations, the modifiers and Ctr.Delay. */
export const SOURCES = [
  'off', 'LFO1', 'LFO1*MW', 'LFO2', 'LFO2*Prs.', 'LFO3', 'FilterEnv', 'AmpEnv', 'Env3', 'Env4', 'Keytrack', 'Velocity', 'Rel. Velo', 'Pressure', 'Poly Prs.', 'Pitchbend', 'Modwheel',
  'Sust. Ctr', 'Foot Ctr', 'BreathCtr', 'Control W', 'Control X', 'Control Y', 'Control Z', 'Ctr Delay', 'Modif. #1', 'Modif. #2', 'Modif. #3', 'Modif. #4', 'minimum', 'MAXIMUM', 'Button 1',
  'Button 2', 'LastBtn', 'PrevBtn', 'S. Cutoff', 'Seq. CV1', 'S.CV1 run', 'Seq. CV2', 'S.CV2 run', 'Seq. Step', 'S.Steplen', 'S.Notelen', 'Voice Num', 'Voice %16', 'Voice %8', 'Voice %4',
  'Voice %2', 'Unisono V',
];
/** Destinations of the standard modulations; the fast ones have the first 32. */
export const DESTINATIONS = [
  'Pitch', 'O1 Pitch', 'O1 FM', 'O1 PW', 'O2 Pitch', 'O2 FM', 'O2 PW', 'O3 Pitch', 'O3 FM', 'O3 PW', 'O1 Level', 'O1 Bal.', 'O2 Level', 'O2 Bal.', 'O3 Level', 'O3 Bal.', 'RingLevel',
  'Ring Bal.', 'N/E Level', 'N/E Bal.', 'Routing', 'F1 Cutoff', 'F1 Reson.', 'F1 FM', 'F1 Drive', 'F1 Pan', 'F2 Cutoff', 'F2 Reson.', 'F2 FM', 'F2 Drive', 'F2 Pan', 'Volume', 'LFO1Speed',
  'LFO2Speed', 'LFO3Speed', 'FE Attack', 'FE Decay', 'FE Sust.', 'FE Rel.', 'AE Attack', 'AE Decay', 'AE Sust.', 'AE Rel.', 'E3 Attack', 'E3 Decay', 'E3 Sust.', 'E3 Rel.', 'E4 Attack',
  'E4 Decay', 'E4 Sust.', 'E4 Rel.', 'M1F Amnt', 'M2F Amnt', 'M1S Amnt', 'M2S Amnt', 'O1SubDiv', 'O1SubVol', 'O2SubDiv', 'O2SubVol',
];
/** Sources of frequency modulation. */
export const FM_SOURCES = [
  'off', 'Osc1', 'Osc2', 'Osc3', 'Noise', 'ExtLeft', 'ExtRight', 'ExtL+R', 'LFO1', 'LFO2', 'LFO3', 'FilterEnv', 'AmpEnv', 'Env3', 'Env4',
];
/** Filter types. */
export const FILTERS = [
  'Bypass', '24dB LP', '12dB LP', '24dB BP', '12dB BP', '24dB HP', '12dB HP', '24dB Notch', '12dB Notch', 'Comb+', 'Comb-', 'PPG LP',
];
/** Reverb size. */
export const ROOMS = [
  '3.0 m', '3.2 m', '3.4 m', '3.6 m', '3.8 m', '4.0 m', '4.2 m', '4.4 m', '4.7 m', '4.9 m', '5.1 m', '5.3 m', '5.5 m', '5.7 m', '5.9 m', '6.1 m', '6.4 m', '6.6 m', '6.8 m', '7.0 m', '7.2 m',
  '7.4 m', '7.6 m', '7.8 m', '8.1 m', '8.3 m', '8.5 m', '8.7 m', '8.9 m', '9.1 m', '9.3 m', '9.5 m', '9.8 m', '10.0 m', '10.2 m', '10.4 m', '10.6 m', '10.8 m', '11.0 m', '11.2 m', '11.5 m',
  '11.7 m', '11.9 m', '12.1 m', '12.3 m', '12.5 m', '12.7 m', '12.9 m', '13.2 m', '13.4 m', '13.6 m', '13.8 m', '14.0 m', '14.2 m', '14.4 m', '14.6 m', '14.9 m', '15.1 m', '15.3 m', '15.5 m',
  '15.7 m', '15.9 m', '16.1 m', '16.3 m', '16.6 m', '16.8 m', '17.0 m', '17.2 m', '17.4 m', '17.6 m', '17.8 m', '18.0 m', '18.3 m', '18.5 m', '18.7 m', '18.9 m', '19.1 m', '19.3 m', '19.5 m',
  '19.7 m', '20.0 m', '20.2 m', '20.4 m', '20.6 m', '20.8 m', '21.0 m', '21.2 m', '21.4 m', '21.7 m', '21.9 m', '22.1 m', '22.3 m', '22.5 m', '22.7 m', '22.9 m', '23.1 m', '23.4 m', '23.6 m',
  '23.8 m', '24.0 m', '24.2 m', '24.4 m', '24.6 m', '24.9 m', '25.1 m', '25.3 m', '25.5 m', '25.7 m', '25.9 m', '26.1 m', '26.3 m', '26.6 m', '26.8 m', '27.0 m', '27.2 m', '27.4 m', '27.6 m',
  '27.8 m', '28.0 m', '28.3 m', '28.5 m', '28.7 m', '28.9 m', '29.1 m', '29.3 m', '29.5 m', '29.7 m', '30.0 m',
];
