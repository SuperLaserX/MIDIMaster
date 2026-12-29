// Technics SX-KN5000: messages, places and lists (docs/devices/technics-kn5000.md). The names are those of its display.

/** Value texts of the effect settings. */
const LISTS = {
  L0: '0.0 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 1.0 1.1 1.2 1.3 1.4 1.5 1.6 1.7 1.8 1.9 2.0 2.1 2.2 2.3 2.4 2.5 2.6 2.7 2.8 2.9 3.0 3.1 3.2 3.3 3.4 3.5 3.6 3.7 3.8 3.9 4.0 4.1 4.2 4.3 4.4 4.5 4.6 4.7 4.8 4.9 5.0 5.2 5.4 5.6 5.8 6.0 6.2 6.4 6.6 6.8 7.0 7.2 7.4 7.6 7.8 8.0 8.2 8.4 8.6 8.8 9.0 9.2 9.4 9.6 9.8 10.0 10.8 11.6 12.4 13.2 14.0 14.8 15.6 16.4 17.2 18.0 18.8 19.6 20.4 22.2 24.0 25.8 27.6 29.4 31.2 33.0 34.8 36.6 38.4 40.2',
  L1: 'Slow Fast',
  L2: '0.0 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 1.0 1.1 1.2 1.3 1.4 1.5 1.6 1.7 1.8 1.9 2.0 2.2 2.4 2.6 2.8 3.0 3.2 3.4 3.6 3.8 4.0 4.2 4.4 4.6 4.8 5.0 5.2 5.4 5.6 5.8 6.0 6.2 6.4 6.6 6.8 7.0 7.2 7.4 7.6 7.8 8.0 8.55 9.10 9.65 10.20 10.75 11.30 11.85 12.40 12.95 13.50 14.05 14.60 15.15 15.70 16.25 16.80 17.35 17.90 18.45 19.00 19.55 20.10 20.65 21.20 21.75 22.30 22.85 23.40 23.95 24.50 25.05 25.60 26.15 26.70 27.25 27.80 28.35 28.90 29.45 30.00 30.55 31.10 31.65 32.20 32.75 33.30 33.85 34.40 34.95',
  L3: '1.0 1.4 1.8 2.2 2.6 3.0 3.4 3.8 4.2 4.6 5.0 5.4 5.8 6.2 6.6 7.0 7.4 7.8 8.2 8.6 9.0 9.4 9.8 10.2 10.6 11.0 11.4 11.8 12.2 12.6 13.0 13.4 13.8 14.2 14.6 15.0 15.4 15.8 16.2 16.6 17.0 17.4 17.8 18.2 18.6 19.0 19.4 19.8 20.2 20.6 21.0 21.4 21.8 22.2 22.6 23.0 23.4 23.8 24.2 24.6 25.0 25.4 25.8 26.2 26.6 27.0 27.4 27.8 28.2 28.6 29.0 29.4 29.8 30.2 30.6 31.0 32.25 33.50 34.75 36.00 37.25 38.50 39.75 41.00 42.25 43.50 44.75 46.00 47.25 48.50 49.75 51.00 52.25 53.50 54.75 56.00 57.25 58.50 59.75 61.00',
  L4: '0 1 2 3 4 5 6 7 8 9 10 20 30 40 50 60 70 80 90 100 120 140 160 180 200 220 240 260 280 300 320 340 360 380 400 420 440 460 480 500 520 540 560 580 600 620 640 660 680 700 720 740 760 780 800 820 840 860 880 900 920 940 960 980 1.0k 1.2k 1.6k 2.0k 2.4k 2.8k 3.2k 3.6k 4.0k 4.4k 4.8k 5.2k 5.6k 6.0k 6.4k 6.8k 7.2k 7.6k 8.0k 8.4k 8.8k 9.2k 9.6k 10.0k 10.8k 11.6k 12.4k 13.2k 14.0k 14.8k 15.6k 16.4k 17.2k 18.0k 18.8k 19.6k',
  L5: '40 50 63 80 100 125 160 200 250 315 400 500 630 800 1k 1.25k 1.6k 2k 2.5k 3.15k 4k 5k 6.3k',
  L6: '-12.0 -11.5 -11.0 -10.5 -10.0 -9.5 -9.0 -8.5 -8.0 -7.5 -7.0 -6.5 -6.0 -5.5 -5.0 -4.5 -4.0 -3.5 -3.0 -2.5 -2.0 -1.5 -1.0 -0.5 0.0 +0.5 +1.0 +1.5 +2.0 +2.5 +3.0 +3.5 +4.0 +4.5 +5.0 +5.5 +6.0 +6.5 +7.0 +7.5 +8.0 +8.5 +9.0 +9.5 +10.0 +10.5 +11.0 +11.5 +12.0',
  L7: '40 50 63 80 100 125 160 200 250 315 400 500 630 800 1k 1.25k 1.6k 2k 2.5k 3.15k 4k 5k 6.3k 8k 10k 12.5k 16k',
  L8: '0.10 0.12 0.14 0.16 0.18 0.20 0.22 0.24 0.26 0.28 0.30 0.32 0.34 0.36 0.38 0.40 0.45 0.50 0.55 0.60 0.65 0.70 0.75 0.80 0.90 1.00 1.10 1.20 1.30 1.40 1.50 1.60 1.70 1.80 1.90 2.00 2.10 2.20 2.30 2.40 2.50 2.60 2.70 2.80 2.90 3.00 3.10 3.20 3.30 3.40 3.50 3.60 3.70 3.80 3.90 4.00 4.20 4.40 4.60 4.80 5.00 5.20 5.40 5.60 5.80 6.00 6.20 6.40 6.60 6.80 7.00 7.20 7.40 7.60 7.80 8.00 9.00 10.00 11.00 12.00 13.00 14.00 15.00 16.00 17.00 18.00 19.00 20.00 21.00 22.00 23.00 24.00 25.00 26.00 27.00 28.00 29.00 30.00',
  L9: '-24.0 -23.0 -22.0 -21.0 -20.0 -19.0 -18.0 -17.0 -16.0 -15.0 -14.0 -13.0 -12.0 -11.0 -10.0 -9.0 -8.0 -7.0 -6.0 -5.0 -4.0 -3.0 -2.0 -1.0 0.0',
  L10: '0.001 0.002 0.003 0.004 0.005 0.006 0.007 0.008 0.009 0.010 0.011 0.012 0.013 0.014 0.015 0.016 0.017 0.018 0.019 0.020 0.021 0.022 0.023 0.024 0.025 0.026 0.027 0.028 0.029 0.030 0.031 0.032 0.033 0.034 0.035 0.036 0.037 0.038 0.039 0.040 0.041 0.042 0.043 0.044 0.045 0.046 0.047 0.048 0.049 0.050 0.051 0.052 0.053 0.054 0.055 0.056 0.057 0.058 0.059 0.060 0.061 0.062 0.063 0.064 0.065 0.066 0.067 0.068 0.069 0.070 0.071 0.072 0.073 0.074 0.075 0.076 0.077 0.078 0.079 0.080 0.081 0.082 0.083 0.084 0.085 0.086 0.087 0.088 0.089 0.090 0.091',
  L11: '0.2 0.4 0.6 0.8 1.0 1.2 1.4 1.6 1.8 2.0 2.2 2.4 2.6 2.8 3.0 3.2 3.4 3.6 3.8 4.0 4.2 4.4 4.6 4.8 5.0 5.2 5.4 5.6 5.8 6.0 6.2 6.4 6.6 6.8 7.0 7.2 7.4 7.6 7.8 8.0 8.2 8.4 8.6 8.8 9.0 9.2 9.4 9.6 9.8 10.0 10.2 10.4 10.6 10.8 11.0 11.2 11.4 11.6 11.8 12.0 12.2 12.4 12.6 12.8 13.0 13.2 13.4 13.6 13.8 14.0 14.2 14.4 14.6 14.8 15.0 15.2 15.4 15.6 15.8 16.0 16.2 16.4 16.6 16.8 17.0 17.2 17.4 17.6 17.8 18.0 18.2 18.4 18.6 18.8 19.0 19.2 19.4 19.6 19.8 20.0',
  L12: '0.01 0.02 0.03 0.04 0.05 0.06 0.07 0.08 0.09 0.10 0.11 0.12 0.13 0.14 0.15 0.16 0.17 0.18 0.19 0.20 0.21 0.22 0.23 0.24 0.25 0.26 0.27 0.28 0.29 0.30 0.31 0.32 0.33 0.34 0.35 0.36 0.37 0.38 0.39 0.40 0.41 0.42 0.43 0.44 0.45 0.46 0.47 0.48 0.49 0.50 0.51 0.52 0.53 0.54 0.55 0.56 0.57 0.58 0.59 0.60 0.61 0.62 0.63 0.64 0.65 0.66 0.67 0.68 0.69 0.70 0.71 0.72 0.73 0.74 0.75 0.76 0.77 0.78 0.79 0.80 0.81 0.82 0.83 0.84 0.85 0.86 0.87 0.88 0.89 0.90 0.91 0.92 0.93 0.94 0.95 0.96 0.97 0.98 0.99 1.00',
  L13: '10 12 14 16 18 20 22 24 26 28 30 32 34 36 38 40 42 44 46 48 50 55 60 65 70 75 80 85 90 95 100 110 120 130 140 150 160 170 180 190 200 210 220 230 240 250 260 270 280 290 300 310 320 330 340 350 360 370 380 390 400 410 420 430 440 450 460 470 480 490 500 550 600 650 700 750 800 850 900 950 1000 1100 1200 1300 1400 1500 1600 1700 1800 1900 2000 2100 2200 2300 2400 2500 2600 2700 2800 2900',
  L14: 'Sine Triangle Square',
  L15: '0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 1.0 1.5 2.0 2.5 3.0 3.5 4.0 5.0 6.0 7.0 8.0 9.0 10.0 11.0 12.0 13.0 14.0 15.0 16.0 17.0 18.0 19.0 20.0',
};
/** Settings of the effects by the number that the unit gives them: name, lowest, highest, unit, list or '+' for a sign. */
const SETTINGS = {
  1: ['Volume', 0, 99, '', ''],
  2: ['Volume', 0, 127, '', ''],
  3: ['Reverb send', 0, 99, '', ''],
  4: ['Drive', 0, 99, '', ''],
  5: ['Adjust', 0, 99, '', ''],
  6: ['Emphasis gain', 12, 36, '', ''],
  7: ['Depth', 0, 99, '', ''],
  8: ['LFO speed', 0, 99, 'Hz', 'L0'],
  9: ['Slow LFO speed', 0, 99, 'Hz', 'L0'],
  10: ['Fast LFO balance', 0, 99, '', ''],
  11: ['Resonance', -99, 99, '', '+'],
  12: ['Manual', 0, 99, '', ''],
  13: ['Slow / fast', 0, 1, '', 'L1'],
  15: ['Slow', 0, 99, 'Hz', 'L2'],
  16: ['Wind up', 0, 99, 's', 'L3'],
  17: ['Wind down', 0, 99, 's', 'L3'],
  18: ['Fast', 0, 99, 'Hz', 'L2'],
  19: ['Slow', 0, 99, 'Hz', 'L2'],
  20: ['Volume adjust', 0, 99, '', ''],
  21: ['Osc speed', 0, 99, 'Hz', 'L4'],
  22: ['Delay L', 0, 300, 'ms', ''],
  23: ['Delay R', 0, 300, 'ms', ''],
  24: ['Feedback L', -99, 99, '', '+'],
  25: ['Feedback R', -99, 99, '', '+'],
  26: ['Delay dry / wet', 0, 99, '', ''],
  27: ['Chorus dry / wet', 0, 99, '', ''],
  28: ['Flanger dry / wet', 0, 99, '', ''],
  29: ['Phaser dry / wet', 0, 99, '', ''],
  30: ['Low emphasis frequency', 0, 22, 'Hz', 'L5'],
  31: ['Low emphasis gain', 0, 48, 'dB', 'L6'],
  32: ['High emphasis frequency', 4, 23, 'Hz', 'L7'],
  33: ['High emphasis gain', 0, 48, 'dB', 'L6'],
  34: ['Reverb time', 15, 97, 's', 'L8'],
  35: ['Pre delay', 0, 200, 'ms', ''],
  36: ['High damp gain', 0, 24, '', 'L9'],
  37: ['Early reflection level', 0, 99, '', ''],
  40: ['Threshold', 0, 99, '', ''],
  41: ['Ratio', 0, 99, '', ''],
  42: ['Attack sensitivity', 0, 90, 's', 'L10'],
  43: ['Release sensitivity', 0, 90, 's', 'L10'],
  44: ['Attack rate', 0, 99, 's', 'L11'],
  45: ['Release rate', 0, 99, 's', 'L12'],
  46: ['Gate time', 0, 99, 'ms', 'L13'],
  47: ['Mask time', 0, 99, 'ms', 'L13'],
  49: ['LFO waveform', 0, 2, '', 'L14'],
  51: ['Band emphasis frequency', 1, 26, 'Hz', 'L7'],
  52: ['Band emphasis Q', 0, 31, '', 'L15'],
  53: ['Band emphasis gain', 0, 48, 'dB', 'L6'],
  54: ['Low mix', 0, 99, '', ''],
  55: ['High mix', 0, 99, '', ''],
  56: ['Phase', 0, 180, '', ''],
  57: ['Feedback', -99, 99, '', '+'],
  58: ['Sweep range', 0, 99, '', ''],
  64: ['Fast LFO speed L', 0, 99, 'Hz', 'L0'],
  65: ['Fast LFO speed R', 0, 99, 'Hz', 'L0'],
  67: ['Delay1 dry / wet', 0, 99, '', ''],
  68: ['Delay2 dry / wet', 0, 99, '', ''],
  71: ['Fast LFO speed', 0, 99, 'Hz', 'L0'],
  72: ['Treble depth', 0, 99, '', ''],
  73: ['Fast', 0, 99, 'Hz', 'L2'],
  74: ['Bass depth', 0, 99, '', ''],
  75: ['Delay 1', 0, 700, 'ms', ''],
  76: ['Delay 2', 0, 700, 'ms', ''],
  77: ['Delay 3', 0, 700, 'ms', ''],
  78: ['Delay 4', 0, 700, 'ms', ''],
  79: ['Pan 1', 0, 99, '', ''],
  80: ['Pan 2', 0, 99, '', ''],
  81: ['Pan 3', 0, 99, '', ''],
  82: ['Pan 4', 0, 99, '', ''],
  83: ['Intensity', 1, 99, '', ''],
};
/** Types: name, then the settings as number.byte; w6, w11, w0: a bit field of a two-byte value; lowest~highest where they differ. */
const TYPES = {
  1: ['Chorus', '7.1 8.2 49.3 1.4 3.5'],
  2: ['Modulated Chorus', '7.1 9.2 71.3 10.4 49.5 1.6 3.7'],
  3: ['Enhancer', '12.1 54.2 55.3 22.4W:0~350 23.6W:0~350 1.8 3.9'],
  4: ['Flanger', '7.1 8.2 11.3 12.4 56.5 49.6 1.7 3.8'],
  5: ['Phaser', '7.1 8.2 11.3 12.4 56.5 49.6 1.7 3.8'],
  6: ['Ensemble', '7.1 8.2 49.3 1.4 3.5'],
  8: ['Gated Reverb', '46.1 36.2 40.3 47.4 1.5 3.6'],
  9: ['Single Delay', '22.1W:0~350 23.3W:0~350 24.5 25.6 36.7 1.8 3.9'],
  10: ['Multi Tap Delay', '75.1W 76.3W 77.5W 78.7W 79.9 80.10 81.11 82.12 57.13 36.14 1.15 3.16'],
  15: ['Rock Rotary', '4.1 20.2 72.3 73.4 15.5 16.6 17.7 74.8 18.9 19.10 16.11 17.12 1.13 13.14 3.15'],
  16: ['Room Reverb 1', '34.1:0~77 35.2W 36.4 37.5 2.6'],
  17: ['Room Reverb 2', '34.1:0~77 35.2W 36.4 37.5 2.6'],
  18: ['Plate Reverb 1', '34.1:0~77 35.2W 36.4 37.5 2.6'],
  19: ['Plate Reverb 2', '34.1:0~77 35.2W 36.4 37.5 2.6'],
  20: ['Concert Reverb 1', '34.1 35.2W 36.4 37.5 2.6'],
  21: ['Concert Reverb 2', '34.1 35.2W 36.4 37.5 2.6'],
  22: ['Dark Reverb 1', '34.1 35.2W 36.4 37.5 2.6'],
  23: ['Dark Reverb 2', '34.1 35.2W 36.4 37.5 2.6'],
  24: ['Bright Reverb 1', '34.1 35.2W 36.4 37.5 2.6'],
  25: ['Bright Reverb 2', '34.1 35.2W 36.4 37.5 2.6'],
  26: ['Wave Reverb 1', '34.1 35.2W 36.4 37.5 2.6'],
  27: ['Wave Reverb 2', '34.1 35.2W 36.4 37.5 2.6'],
  32: ['Distortion', '4.1 5.2 1.3 3.4'],
  33: ['Overdrive', '4.1 5.2 1.3 3.4'],
  34: ['Fuzz', '4.1 5.2 1.3 3.4'],
  35: ['Exciter', '4.1 5.2 32.3w6:1~26 6.5:0~99 1.6 3.7'],
  36: ['Compressor', '40.1 41.2 42.3 43.4 1.5 3.6'],
  37: ['Slow Attacker', '40.1 44.2 45.3 1.4 3.5'],
  39: ['Parametric EQ', '51.1w6 52.1w11 53.1w0 51.3w6 52.3w11 53.3w0 51.5w6 52.5w11 53.5w0 51.7w6 52.7w11 53.7w0 51.9w6 52.9w11 53.9w0 1.11 3.12'],
  48: ['Auto Pan', '7.1 8.2 56.3 49.4 1.5 3.6'],
  50: ['Vibrato', '7.1 8.2 56.3 49.4 1.5 3.6'],
  52: ['Auto Wah', '11.1:0~2 12.2 58.3 1.4 3.5'],
  53: ['Rotary Speaker', '4.1 20.2 72.3 73.4 15.5 16.6 17.7 74.8 18.9 19.10 16.11 17.12 1.13 13.14 3.15'],
  54: ['Ring Modulator', '21.1 56.2 49.3 1.4 3.5'],
  56: ['Mix Up', '7.1 9.2 64.3 65.4 56.5 49.6 1.7 3.8'],
  57: ['Standard', '83.1'],
  58: ['Percussive', '83.1'],
  59: ['Symphonic', '83.1'],
  60: ['Deep Space', '83.1'],
  64: ['S.Delay+Chorus', '26.1 22.2W 23.4W 24.6 25.7 27.8 7.9 8.10 49.11 1.12 3.13'],
  65: ['S.Delay+S.Delay', '67.1 22.2W:0~180 23.4W:0~180 24.6 25.7 68.8 22.9W:0~180 23.11W:0~180 24.13 25.14 1.15 3.16'],
  66: ['S.Delay+Flanger', '26.1 22.2W 23.4W 24.6 25.7 28.8 7.9 8.10 11.11 12.12 56.13 49.14 1.15 3.16'],
  67: ['S.Delay+Vibrato', '26.1 22.2W 23.4W 24.6 25.7 7.8 8.9 56.10 49.11 1.12 3.13'],
  68: ['S.Delay+Phaser', '26.1 22.2W 23.4W 24.6 25.7 29.8 7.9 8.10 11.11 12.12 56.13 49.14 1.15 3.16'],
  70: ['Auto Wah+S.Delay', '11.1:0~2 12.2 58.3 26.4 22.5W 23.7W 24.9 25.10 1.11 3.12'],
  71: ['PEQ+Chorus', '51.1w6 52.1w11 53.1w0 27.3 7.4 8.5 49.6 1.7 3.8'],
  72: ['PEQ+S.Delay', '51.1w6 52.1w11 53.1w0 26.3 22.4W 23.6W 24.8 25.9 1.10 3.11'],
  73: ['PEQ+Flanger', '51.1w6 52.1w11 53.1w0 28.3 7.4 8.5 11.6 12.7 56.8 49.9 1.10 3.11'],
  74: ['PEQ+Vibrato', '51.1w6 52.1w11 53.1w0 7.3 8.4 56.5 49.6 1.7 3.8'],
  75: ['PEQ+Compressor', '51.1w6 52.1w11 53.1w0 40.3 41.4 42.5 43.6 1.7 3.8'],
  79: ['GEQ', '30.1w6 31.1w0 51.3w6:4~26 53.3w0 51.5w6:4~26 53.5w0 32.7w6:8~26 33.7w0'],
  88: ['Room', '34.1 32.2w6 6.2w0 2.4'],
  89: ['Karaoke', '34.1 32.2w6 6.2w0 2.4'],
  90: ['Bath Room', '34.1 32.2w6 6.2w0 2.4'],
  91: ['Stage', '34.1 32.2w6 6.2w0 2.4'],
  96: ['PEQ+Compr+Dist', '51.1w6 52.1w11 53.1w0 40.3 41.4 42.5 43.6 4.7 5.8 1.9 3.10'],
  97: ['PEQ+Compr+Overdr', '51.1w6 52.1w11 53.1w0 40.3 41.4 42.5 43.6 4.7 5.8 1.9 3.10'],
  98: ['PEQ+Dist+Delay', '51.1w6 52.1w11 53.1w0 4.3 5.4 26.5 22.6W 23.8W 24.10 25.11 1.12 3.13'],
  99: ['PEQ+Overdr+Delay', '51.1w6 52.1w11 53.1w0 4.3 5.4 26.5 22.6W 23.8W 24.10 25.11 1.12 3.13'],
};
export const FX_LISTS = { dsp: [1, 2, 3, 4, 5, 6, 8, 9, 10, 32, 33, 34, 35, 36, 37, 39, 48, 50, 52, 53, 15, 54, 56, 64, 65, 66, 67, 68, 70, 71, 72, 73, 74, 75, 96, 97, 98, 99], reverb: [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 9, 10] };
/** Rhythms: a group in each line, then name.first number.second number (the numbers of the unit). */
const RHYTHM_TEXT = {
  "STANDARD ROCK": "8Bt Standard;90;0|Simple 8 Beat;90;3|8 Beat Rock 1;90;4|8 Beat Rock 2;90;2|8 Beat Rock 3;90;7|16 Beat 1;96;6|16 Beat 2;96;4|Simple 16Beat;96;7|16 Beat Slow;102;6|Hard Rock;92;4|8 Beat Slow;88;5|70's Rock;90;1|70'sPianoRock;84;6|ShuffleH.Rock;79;3|Swing Rock 1;72;5|Swing Rock 2;72;4",
  "R&ROLL & BLUES": "Rock 'n' Roll;80;5|Piano R&Roll;80;6|60's R&Roll;18;2|Modern R&Roll;80;0|Blues R&Roll;76;4|ShuffleR&Roll;76;1|70's Shuffle;79;2|Oldies;80;7|Rhythm&Blues;123;5|ShuffleBoogie;76;0|Twist;76;3|Boogie Woogie;31;0|60s HitParade;86;4",
  "POP & BALLAD": "8 Beat Pop;84;4|80's Pop;97;3|Orch. Ballad;74;1|E.P. Ballad;99;0|8BtPopBallad;91;4|8Bt Ballad;91;5|Rock Ballad;74;5|German Ballad;74;0|R&B Ballad;75;1|SlowSwingRock;64;1|ShuffleBallad;78;2|60's Pop;86;3|Piano Pop;99;2|H.Rock Ballad;100;2|16Bt Ballad 1;99;1|16Bt Ballad 2;99;7|16BtPopBallad;107;5",
  "FUNK & FUSION": "Funk;110;3|Swingy Funk 1;65;4|Swingy Funk 2;65;2|Slow Funk;65;3|Jazz Rock;113;6|Jazz Pop;110;4|Pop Groove;114;3|CaribbeanRock;118;3|Samba Rock 1;116;3|Samba Rock 2;117;1",
  "SOUL&MOD. DANCE": "Soul;81;2|Soul Shuffle;77;5|8Bt Soul;87;3|Soul Ballad;75;0|Caribarena;127;3|Dance 1;126;4|Dance Reggae;71;4|Swingy Disco;120;6|Disco Samba;120;4|Techno;126;5|Soul Rock;102;4|16Bt Soul;103;2|Rap;127;1|House;125;2|Hip Hop;127;5|Dance 2;124;6|Euro Disco;124;7|Disco 1;124;5|Disco 2;123;4",
  "BIG BAND & SWING": "Big Band Fast;36;4|Big Band Mid;38;0|BigBand Slow1;38;2|BigBand Slow2;38;7|Show Band;34;1|Swing Combo;25;2|Orch. Swing 1;37;3|Orch. Swing 2;37;4|RomanticSwing;29;5|Jazz Waltz 1;46;6|Dance Band;39;3|Jazz Waltz 2;46;4|Simple Swing;34;7|SimpleJazz3/4;46;5",
  "JAZZ COMBO": "Jazz Combo;34;5|Club Combo;35;2|Organ Combo;81;3|AccordionJazz;34;2|Gypsy Jazz;32;6|Jazz Quartet;34;0|Jazz Trio;32;5|Lounge Piano;44;2|Modern Jazz;40;6|Jazz Ballad 1;45;1|Euro Combo;34;4|Jazz Quintet;34;6|Jazz Ballad 2;44;1",
  "U.S.TRAD": "Dixie Band;24;6|Dixie Pianist;24;0|Fast Ragtime;27;0|Slow Ragtime;27;1|Hawaiian;22;1|GospelRevival;77;7|Chapel Gospel;75;5|Gospel 4/4;77;6|Gospel 3/4;19;1|HawaiiShuffle;22;2|Organ Blues;38;6|Slow Blues;75;2|Roaring 20's;24;7|GospelShuffle;77;4|Gospel Ballad;75;7",
  "COUNTRY": "Country Blues;17;6|Country 2Step;17;7|Country Pop;85;3|Country Rock1;85;4|Saloon Bar;21;1|Bluegrass;20;3|Mod.Bluegrass;20;4|CountryBallad;18;3|Folk Rock;85;5|Country Waltz;19;0|Country Rock2;85;2|Country Rock3;18;1|Country Piano;75;3",
  "LATIN": "Rhumba;58;4|Beguine;59;2|Cumbia;67;3|Cha Cha;57;3|Mambo;56;4|Bossanova 1;48;0|Piano Bossa;48;1|Samba;51;6|Salsa;68;4|Tango Europe;53;4|RhumbaPianist;58;5|Modern Mambo;56;2|Carib;118;4|Tango Piano;53;5|Bolero;58;6|Bossanova 2;48;7|Modern Samba;51;5|Merengue;67;1|Pasodoble;69;2",
  "MARCH & WALTZ": "USA March 2/4;0;5|USA March 6/8;2;1|German March;1;4|Polka 2/4;4;0|BavarianPolka;4;1|Waltz;8;7|Simple Waltz;13;2|Vienna Dance;9;3|BavarianWaltz;10;5|Musette Waltz;11;3|ClassicVienna;9;2|German Waltz;8;0",
  "PARTY TIME": "Hokie Dance;26;0|Party Pop;4;6|Bird Dance;26;2|German Pop;120;5|Pop March 1;4;5|70's Party;4;7|Line Dance;26;3|Square Dance;24;1|TechnoCountry;126;6|BigBand Train;38;1|Pop March 2;4;4|Christmastime;26;1",
  "SHOWTIME & TRAD": "Broadway Show;15;2|Vegas Pianist;74;7|Piano Showman;28;2|Show Stride;30;2|Hollywood;30;1|Ballroom Fox;29;1|Quick Foxtrot;29;3|Quickstep;28;1|Paris Ballad;74;6|Cabaret;15;3|Soft Shoe;24;5|Euro Foxtrot;29;2|Jive;29;0",
  "WORLD": "Sirtaki;60;3|Russian Dance;69;3|Mariachi;67;2|Gypsy Dance;61;1|Mazurka;10;4|Irish Jig;5;4|Scottish Reel;26;4|Tarantella;5;3|Keroncong;60;5|Dangdut;60;4|Swingy Reggae;71;2|Modern Reggae;71;3|Talempong;60;2|Calypso;118;5",
};
/** Sounds by group in the order of the display: number/bank (bank 0 is left out). The unit keeps their names in a chip whose data is not in its updates. */
const SOUND_TEXT = {
  'Piano': '0 1 0/1 3/2 3 5 4/2 6 16 17 2 2/1 1/1 0/2 5/2 4/4 4/5 4 18 115',
  'Guitar': '20 20/1 22 25 31/1 26 26/1 29 30 27/2 21 20/4 27/4 23 25/2 24 28 28/2 29/3 31/3',
  'Strings and vocal': '100/3 102/4 102/5 102/6 102/7 101/4 99 104/3 104/4 104/2 100 96 97/2 97 98 100/4 96/1 96/2 109 109/2 101 102 98/1 103 103/1 100/2 104 105 107 106/1',
  'Brass': '56 57/4 56/3 60 48 50 51 52 54 54/1 56/1 59 58/4 63/3 48/4 48/2 50/1 53 52/3 55/1',
  'Flute': '64 65 65/1 64/1 72 74 74/1 111 75 72/4 65/4 75/5 64/3 72/1 72/3 72/2 75/1 73/2 111/2 112/2',
  'Sax and reed': '76 77 77/1 78/3 78/1 79/1 68 66 83 83/1 78/4 79 78/2 79/2 68/2 68/1 69 69/1 67 70',
  'Mallet and orch. perc.': '9 8 10 11 12 14 126/1 32 126 127/1 8/4 13 113 11/1 7 14/4 14/1 125 127/4 127/5',
  'World perc.': '31 31/4 33 35/4 15 39 13/4 13/5 13/6 13/7 35 37 36 38 38/1 38/2 38/3 34 39/1 123/4',
  'Organ and accordion': '88 89 85 84 86/4 93 91 80 82 82/4 91/2 90 89/2 92/2 94/1 87/2 87/3 87/5 81 80/1',
  'Orchestral pad': '102/3 100/6 0/5 99/4 101/5 107/6 18/4 100/5 68/6 105/4 99/3 101/6 100/7 103/4 103/7 62/7 108/4 86/5 54/5 54/6',
  'Synth': '117 118/1 94 117/2 60/7 107/1 107/2 116/3 62/6 116/2 27/3 115/6 117/5 116/6 62/4 62/5 120/1 120 108/2 108/3 46/2 106/5 60/4 118/2 121/5 62/2 107/3 21/3 102/2 106 60/5 32/4 11/5 14/6 9/2 119 106/2 106/3 121/3 119/1',
  'Bass': '43 43/1 40 40/1 40/3 40/2 42 41 46/1 46 40/4 47 41/1 42/1 47/3 47/2 46/5 45/4 47/5 47/4',
  'Drawbar': '128/7 129/7',
  'Accordion register': '82/1 82/2 82/3 82/5 82/6 82/7 83/6 83/7 81/6 81/7 80/2 80/3 80/4 80/5 80/6 80/7 83/4 83/5 81/4 81/5',
  'GM special': '14/2 27/1 55 73 73/1 86/2 122 122/1 123/3 122/3 122/2 124 124/1 124/2 124/3 125/2 123 123/1 125/3 123/2',
  'Drums': '241 245 246 240 243 254 247 248 249 242 250 251 244 252 253 240/6',
  'Memory': '128 129 130 131 132 133 134 135 136 137 138 139 140 141 142 143 144 145 146 147 148 149 150 151 152 153 154 155 156 157 158 159 160 161 162 163 164 165 166 167',
};
const TUNE_TEXT = '-64 -63 -61 -60 -58 -56 -54 -53 -51 -49 -48 -46 -44 -42 -41 -39 -37 -36 -34 -32 -30 -29 -27 -25 -24 -22 -20 -19 -17 -15 -13 -12 -10 -8 -7 -5 -3 -2 0 2 3 5 7 8 10 12 13 15 17 18 20 22 23 25 27 28 30 32 33 35 37 38 40 42 43 45 47 48 50 51 53 55 56 58 60 61 62 63';

// ------------------------------------------------------------------ lists
const words = (s) => s.split(' ');
export const TUNES = words(TUNE_TEXT).map((v, i) => [Number(v), `${427 + Math.floor((i + 1) / 3)}.${[0, 3, 6][(i + 1) % 3]} Hz`]);
/** Every sound as [number x 256 + bank, text]. */
export const SOUNDS = Object.entries(SOUND_TEXT).flatMap(([g, s]) => words(s).map((t, i) => { const [n, b = 0] = t.split('/').map(Number); return [n * 256 + b, `${g === 'Memory' ? `Memory ${i < 20 ? 'A' : 'B'}` : g} ${g === 'Memory' ? (i % 20) + 1 : i + 1} (${n}/${b})`]; }));
export const soundText = new Map(SOUNDS);
export const RHYTHMS = [...Object.entries(RHYTHM_TEXT).flatMap(([g, s]) => s.split('|').map((t) => { const [n, a, b] = t.split(';'); return [Number(a) * 256 + Number(b), `${g}: ${n}`]; })),
  ...Array.from({ length: 80 }, (_, i) => [(0x80 + (i % 12)) * 256 + 1 + Math.floor(i / 12), `Custom ${i + 1}`]), ...Array.from({ length: 12 }, (_, i) => [(0x80 + i) * 256, `Composer ${i + 1}`])];
/** An effect type: { name, settings: [{ label, at, len, shift, bits, min, max, signed, options, unit }] }; at: the byte after the type byte. */
export const FX = Object.fromEntries(Object.entries(TYPES).map(([t, [name, text]]) => {
  const rotary = /Rotary/.test(name), seen = {}; let bass = false;
  const settings = words(text).map((tok) => {
    const [, id, at, w, lo, hi] = /^(\d+)\.(\d+)(W|w\d+)?(?::(-?\d+)~(-?\d+))?$/.exec(tok), [label, min, max, unit, how] = SETTINGS[id], list = LISTS[id === '6' && w ? SETTINGS[31][4] : how]?.split(' '), dB = id === '6' && w ? 'dB' : unit;
    if (id === '74') bass = true;
    const s = { label: rotary && [15, 16, 17, 18, 19, 73].includes(Number(id)) ? `${bass ? 'Bass' : 'Treble'} ${label.toLowerCase()}` : label, at: Number(at), len: w ? 2 : 1, min: lo === undefined ? min : Number(lo), max: hi === undefined ? max : Number(hi) };
    if (w && w !== 'W') { s.shift = Number(w.slice(1)); s.bits = s.shift ? 5 : 6; } else if (id === '36') { s.shift = 0; s.bits = 6; }
    if (how === '+') s.signed = true; else if (list) s.options = list.map((x, i) => [i, `${x.replace(/k$/, '')}${dB && ' '}${x.endsWith('k') ? 'k' : ''}${dB}`]).slice(s.min, s.max + 1); else if (unit) s.format = (v) => `${v} ${unit}`;
    seen[s.label] = (seen[s.label] ?? 0) + 1; s.no = seen[s.label]; return s;
  });
  for (const s of settings) if (seen[s.label] > 1) s.label += ` ${s.no}`;
  return [t, { name, settings }];
}));

// ------------------------------------------------------------------ messages
/** An address: three groups of 7 bits. */
export const A = (h, m, l) => (h << 14) | (m << 7) | l;
export const AT = { panel: A(0x20, 0, 0), memories: A(0x24, 0, 0), sounds: A(0x38, 0, 0), msp: A(0x48, 0, 0), composer: A(0x50, 0, 0), sequencer: A(0x60, 0, 0) };
/** Two parts have a fixed size in their message that is not the number of their bytes: [bytes, size in the message]. */
const ODD = { [A(0x38, 0, 0x10)]: [29338, A(0, 0x5a, 0x50)], [A(0x48, 0, 0x20)]: [736, A(0, 1, 0x60)] };
export const CMD = { hello: 0x21, ready: 0x22, faster: 0x23, news: 0x25, end: 0x27, done: 0x28, no: 0x29, stop: 0x2a, ask: 0x2b, write: 0x2c, bulk: 0x2d, more: 0x7e };
const split7 = (n) => [(n >> 14) & 127, (n >> 7) & 127, n & 127], nibbles = (b) => Array.from(b).flatMap((v) => [v >> 4, v & 15]);
export const sum7 = (m) => -m.reduce((s, v) => s + v, 0) & 127;
const close = (m) => Uint8Array.from([0xf0, ...m, sum7(m), 0xf7]);
const message = (cmd, addr, size, data = [], more = 0) => close([0x50, cmd, 1, 0x28, 0x12, ...split7(addr), ...split7(size), ...nibbles(data), more]);
export const ask = (addr, size) => message(CMD.ask, addr, size);
export const write = (addr, data) => message(CMD.write, addr, data.length, data);
const short = (cmd) => Uint8Array.of(0xf0, 0x50, cmd, 0x7e, 0xf7);
export const HELLO = Uint8Array.of(0xf0, 0x50, CMD.hello, 1, 0x28, 0x12, 0xf7), READY = Uint8Array.of(0xf0, 0x50, CMD.ready, 1, 0x28, 0x12, 0xf7), GO_ON = short(CMD.faster);
/** With the model number of this unit in it. The parts of a dump (7E) and the end marks have none: other models of the maker send the same. */
export const isMine = (b) => b[0] === 0xf0 && b[1] === 0x50 && ((b[3] === 1 && b[4] === 0x28 && b[5] === 0x12 && [0x21, 0x22, 0x2b, 0x2c, 0x2d].includes(b[2])) || (b.length === 6 && b[2] === CMD.news && b[3] === 8 && b[4] === 7));
export const isOwn = (b) => isMine(b) || (b[0] === 0xf0 && b[1] === 0x50 && (b.length === 5 ? [0x23, 0x27, 0x28, 0x29, 0x2a].includes(b[2]) && b[3] === 0x7e : b[2] === CMD.more && b.length > 5));
let mine = false;
/** For files with dumps of several models: a part of a dump and an end mark have no model, so they go with the message before them. */
export const follows = (b) => { if (b[0] !== 0xf0 || b[1] !== 0x50) return false; const mark = b.length === 5 || b[2] === CMD.more; if (!mark) mine = isOwn(b); return mine && isOwn(b); };
export const isEnd = (b) => b[1] === 0x50 && b[2] === CMD.done && b.length === 5;
const bytesOf = (n) => { const o = new Uint8Array(n.length >> 1); for (let i = 0; i < o.length; i++) o[i] = (n[2 * i] << 4) | (n[2 * i + 1] & 15); return o; };
/** A message with data: { cmd, addr, size, data, more }, or null (also when its checksum is wrong). */
export function parse(b) {
  if (!isOwn(b) || b.length < 8 || sum7(Array.from(b.slice(1, -2))) !== b.at(-2)) return null;
  if (b[2] === CMD.more) return { cmd: CMD.more, data: bytesOf(b.slice(3, -3)), more: b.at(-3) };
  if (b.length < 15) return null;
  return { cmd: b[2], addr: A(b[6], b[7], b[8]), size: A(b[9], b[10], b[11]), data: bytesOf(b.slice(12, -3)), more: b.at(-3) };
}
/** The blocks of a bulk dump: [{ addr, size, data }]; only whole blocks. */
export function blocksOf(msgs) {
  const out = []; let now = null;
  for (const b of msgs) {
    const m = parse(b); if (!m) continue;
    if (m.cmd === CMD.bulk) { const size = ODD[m.addr]?.[0] ?? m.size; now = { addr: m.addr, size, data: new Uint8Array(size), at: 0 }; out.push(now); } else if (m.cmd !== CMD.more || !now) continue;
    if (now.at + m.data.length <= now.size) { now.data.set(m.data, now.at); now.at += m.data.length; } else now.at = Infinity;
    if (!m.more) now = null;
  }
  return out.filter((b) => b.at === b.size).map(({ addr, size, data }) => ({ addr, size, data }));
}
/** A dump as the unit sends it: 120 bytes in the first message of a block, up to 125 in the next ones. */
export function bulkMessages(blocks) {
  const out = [HELLO];
  for (const { addr, data } of blocks) for (let i = 0; i < data.length;) {
    const n = Math.min(i ? 125 : 120, data.length - i), part = data.subarray(i, i + n), more = i + n < data.length ? 1 : 0;
    out.push(i ? close([0x50, CMD.more, ...nibbles(part), more]) : message(CMD.bulk, addr, ODD[addr]?.[1] ?? data.length, part, more)); i += n;
  }
  return [...out, short(CMD.end), short(CMD.done)];
}

// ------------------------------------------------------------------ places in the panel and in a panel memory
export const PANEL = 1600, MEMORY = 960, MEMORIES = 80, HEAD = 176, STORE = HEAD + MEMORIES * MEMORY;
/** Where the bytes of a section start in the panel. Those up to 80 are also in a panel memory, 32 bytes lower. */
export const SECTIONS = (() => {
  const list = [[0x78, 18], ...Array.from({ length: 0x17 }, (_, i) => [i, 24]), [0x19, 24], [0x44, 10], [0x45, 10], [0x46, 10], [0x47, 8], [0x43, 4], [0x48, 10], [0x90, 6], [0x60, 4], [0x61, 24], [0x63, 24], [0x64, 24], [0x65, 24], [0x66, 24], [0x68, 10],
    [0x70, 8], [0x72, 14], [0x92, 14], [0x71, 2], [0x99, 30], [0x80, 14], null, [0x17, 24], [0x18, 24], [0x98, 18], [0x91, 10], [0x93, 34], ...Array.from({ length: 21 }, (_, i) => [0xc0 + i, 18]), [0xd7, 18], [0x49, 16], [0x9a, 26], null], out = {};
  let at = 32; for (const x of list) { if (!x) { at += 2; continue; } out[x[0]] = { at: at + 2, size: x[1] }; at += 2 + x[1]; }
  return out;
})();
export const place = (section, byte = 0) => SECTIONS[section].at + byte;
export const NAME_AT = place(0x78), memoryAt = (n) => HEAD + n * MEMORY, bankNameAt = (b) => 16 + 16 * b;
export const memoryText = (n) => `${(n >> 3) + 1}-${(n & 7) + 1}`;
export const PARTS = [['right1', 'Right 1'], ['right2', 'Right 2'], ['left', 'Left'], ...Array.from({ length: 13 }, (_, i) => [`part${i + 4}`, `Part ${i + 4}`]), ['accomp1', 'Accomp 1'], ['accomp2', 'Accomp 2'], ['accomp3', 'Accomp 3'], ['bass', 'Bass'], ['drums', 'Drums'], ['chord', 'Chord'], ['rbass', 'R. bass'], null, null, ['control', 'Control']]
  .flatMap((x, i) => (x ? [{ id: i, key: x[0], label: x[1] }] : []));
export const nameOf = (d, at, n = 16) => Array.from(d.subarray(at, at + n), (c) => (c > 31 && c < 128 ? String.fromCharCode(c) : ' ')).join('').trim();
export const putName = (d, text, at, n = 16) => { for (let i = 0; i < n; i++) d[at + i] = text.charCodeAt(i) || 32; return d; };
/** Has a stored memory been written by the unit or by this editor: its first section is there. */
export const isMemory = (d, at = 0) => d[at] === 0x78 && d[at + 1] === 18;
/** The panel as a panel memory, and back into a panel (the rest of the panel stays). */
export const panelToMemory = (p) => p.slice(32, 32 + MEMORY);
export const memoryToPanel = (m, panel) => { const p = Uint8Array.from(panel); p.set(m.subarray(0, MEMORY), 32); return p; };
