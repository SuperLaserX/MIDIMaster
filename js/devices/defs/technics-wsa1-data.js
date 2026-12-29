// Technics SX-WSA1 / WSA1R: the names and values of its display (docs/devices/technics-wsa1.md).

/** Effect types: name, then the settings in order from byte 1. "*": the dynamic controller can move it. After the colon the kind of value
 *  (see KIND in technics-wsa1-params.js); "q" is a band of the parametric equalizer, which counts as three settings (frequency, Q, gain). */
export const FX = {
  1: ['Chorus', '*Wet:n ; *Depth:n ; *LFO speed:s ; LFO waveform:w ; *Volume:n'],
  2: ['Modulated Chorus', '*Wet:n ; *Depth:n ; *Slow LFO speed:s ; *Fast LFO speed:s ; *Fast LFO balance:n ; LFO waveform:w ; *Volume:n'],
  3: ['Enhancer', '*Wet:n ; *Manual:n ; *Low mix:n ; *High mix:n ; *Delay time L:d350 ; *Delay time R:d350 ; *Volume:n'],
  4: ['Flanger', '*Wet:n ; *Depth:n ; *LFO speed:s ; *Resonance:r ; Manual:n ; Phase:p ; LFO waveform:w ; *Volume:n'],
  5: ['Phaser', '*Wet:n ; *Depth:n ; *LFO speed:s ; *Resonance:r ; *Manual:n ; Phase:p ; LFO waveform:w ; *Volume:n'],
  6: ['Ensemble', '*Wet:n ; Depth:n ; *LFO speed:s ; LFO waveform:w ; *Volume:n'],
  8: ['Gated Reverb', '*Wet:n ; *Gate time:g ; High damp gain:h ; *Threshold:n ; *Mask time:g ; *Volume:n'],
  9: ['Single Delay', '*Wet:n ; Delay L:d350 ; Delay R:d350 ; *Feedback L:r ; *Feedback R:r ; High damp gain:h ; *Volume:n'],
  10: ['Multi Tap Delay', '*Wet:n ; Delay 1:d700 ; Delay 2:d700 ; Delay 3:d700 ; Delay 4:d700 ; *Pan 1:n ; *Pan 2:n ; *Pan 3:n ; *Pan 4:n ; *Feedback:r ; High damp gain:h ; *Volume:n'],
  11: ['Manual Delay', '*Wet:n ; *Modulation depth:n ; Delay L:d350 ; Delay R:d350 ; *Feedback L:r ; *Feedback R:r ; High damp gain:h ; *Volume:n'],
  20: ['Concert Reverb 1', '*Reverb time:t ; Pre delay:m ; High damp gain:h ; Early reflection level:n ; *Volume:n'],
  21: ['Concert Reverb 2', '*Reverb time:t ; Pre delay:m ; High damp gain:h ; Early reflection level:n ; *Volume:n'],
  22: ['Dark Reverb 1', '*Reverb time:t ; Pre delay:m ; High damp gain:h ; Early reflection level:n ; *Volume:n'],
  23: ['Dark Reverb 2', '*Reverb time:t ; Pre delay:m ; High damp gain:h ; Early reflection level:n ; *Volume:n'],
  24: ['Bright Reverb 1', '*Reverb time:t ; Pre delay:m ; High damp gain:h ; Early reflection level:n ; *Volume:n'],
  25: ['Bright Reverb 2', '*Reverb time:t ; Pre delay:m ; High damp gain:h ; Early reflection level:n ; *Volume:n'],
  26: ['Wave Reverb 1', '*Reverb time:t ; Pre delay:m ; High damp gain:h ; Early reflection level:n ; *Volume:n'],
  27: ['Wave Reverb 2', '*Reverb time:t ; Pre delay:m ; High damp gain:h ; Early reflection level:n ; *Volume:n'],
  32: ['Distortion', '*Wet:n ; *Drive:n ; *Adjust:n ; *Volume:n'],
  33: ['Overdrive', '*Wet:n ; *Drive:n ; *Adjust:n ; *Volume:n'],
  34: ['Fuzz', '*Wet:n ; *Drive:n ; *Adjust:n ; *Volume:n'],
  35: ['Exciter', '*Wet:n ; *Drive:n ; *Adjust:n ; Emphasis Fc:e ; *Emphasis gain:n ; *Volume:n'],
  36: ['Compressor', '*Wet:n ; Threshold:n ; Ratio:n ; *Attack sensitivity:c ; *Release sensitivity:c ; *Volume:n'],
  37: ['Slow Attacker', '*Wet:n ; *Threshold:n ; *Attack rate:a2 ; *Release rate:a1 ; *Volume:n'],
  38: ['Noise Generator', '*Volume:n'],
  39: ['Parametric Eq', '1:q ; 2:q ; 3:q ; 4:q ; 5:q ; 6:q ; *Volume:n'],
  48: ['Auto Pan', '*Wet:n ; *Depth:n ; *LFO speed:s ; Phase:p ; LFO waveform:w ; *Volume:n'],
  49: ['Pitch Shifter', '*Wet:n ; *Pitch L:i ; *Pitch R:i ; Pre delay:m ; *Feedback:r ; *Volume:n'],
  50: ['Vibrato', '*Wet:n ; *Depth:n ; *LFO speed:s ; Phase:p ; LFO waveform:w ; *Volume:n'],
  51: ['Pedal Wah', '*Wet:n ; Resonance:o ; Manual:n ; Sweep range:n ; *Wah center Fc:n ; *Volume:n'],
  52: ['Auto Wah', '*Wet:n ; Resonance:o ; Manual:n ; Sweep range:n ; *Volume:n'],
  53: ['Rotary Speaker', '*Wet:n ; *Drive:n ; *Volume adjust:n ; *Treble depth:n ; Treble fast:v ; Treble slow:v ; Treble wind up:u ; Treble wind down:u ; *Bass depth:n ; Bass fast:v ; Bass slow:v ; Bass wind up:u ; Bass wind down:u ; *Volume:n ; *Slow/fast:x'],
  54: ['Ring Modulator', '*Wet:n ; *Osc speed:z ; Phase:p ; Osc waveform:w ; *Volume:n'],
  55: ['Haas Effect', '*Wet:n ; *Delay time L:d350 ; *Delay time R:d350 ; *Balance L:n ; *Balance R:n ; *Volume:n'],
  56: ['Mix Up', '*Wet:n ; *Depth:n ; *Slow LFO speed:s ; *Fast LFO speed L:s ; *Fast LFO speed R:s ; Phase:p ; LFO waveform:w ; *Volume:n'],
  64: ['S.Delay+CHORUS', '*Delay wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Chorus dry/wet:n ; *Depth:n ; *LFO speed:s ; LFO waveform:w ; *Volume:n'],
  65: ['S.Delay+S.Delay', '*Delay1 wet:n ; Delay L:d180 ; Delay R:d180 ; *Feedback L:r ; *Feedback R:r ; *Delay2 dry/wet:n ; Delay L:d180 ; Delay R:d180 ; *Feedback L:r ; *Feedback R:r ; *Volume:n'],
  66: ['S.Delay+FLANGER', '*Delay wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Flanger dry/wet:n ; *Depth:n ; *LFO speed:s ; *Resonance:r ; Manual:n ; Phase:p ; LFO waveform:w ; *Volume:n'],
  67: ['S.Delay+VIBRATO', '*Delay wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Vibrato dry/wet:n ; *Depth:n ; *LFO speed:s ; Phase:p ; LFO waveform:w ; *Volume:n'],
  68: ['S.Delay+PHASER', '*Delay wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Phaser dry/wet:n ; *Depth:n ; *LFO speed:s ; *Resonance:r ; *Manual:n ; Phase:p ; LFO waveform:w ; *Volume:n'],
  69: ['Pedal Wah+Delay', '*Wah wet:n ; Resonance:o ; Manual:n ; Sweep range:n ; *Wah center Fc:n ; *Delay dry/wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Volume:n'],
  70: ['Auto WAH+S.Delay', '*Wah wet:n ; Resonance:o ; Manual:n ; Sweep range:n ; *Delay dry/wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Volume:n'],
  71: ['PEQ+Chorus', '1:q ; 2:q ; *Chorus dry/wet:n ; *Depth:n ; *LFO speed:s ; LFO waveform:w ; *Volume:n'],
  72: ['PEQ+S.Delay', '1:q ; 2:q ; *Delay dry/wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Volume:n'],
  73: ['PEQ+Flanger', '1:q ; 2:q ; *Flanger dry/wet:n ; *Depth:n ; *LFO speed:s ; *Resonance:r ; Manual:n ; Phase:p ; LFO waveform:w ; *Volume:n'],
  74: ['PEQ+Vibrato', '1:q ; 2:q ; *Vibrato dry/wet:n ; *Depth:n ; *LFO speed:s ; Phase:p ; LFO waveform:w ; *Volume:n'],
  75: ['PEQ+Compressor', '1:q ; 2:q ; Threshold:n ; Ratio:n ; *Attack sensitivity:c ; *Release sensitivity:c ; *Volume:n'],
  96: ['PEQ+Compr+Dist', '1:q ; 2:q ; Threshold:n ; Ratio:n ; *Attack sensitivity:c ; *Release sensitivity:c ; *Drive:n ; *Adjust:n ; *Volume:n'],
  97: ['PEQ+Compr+Overdr', '1:q ; Threshold:n ; Ratio:n ; *Attack sensitivity:c ; *Release sensitivity:c ; *Drive:n ; *Adjust:n ; *Volume:n'],
  98: ['PEQ+Dist+Delay', '1:q ; 2:q ; *Drive:n ; *Adjust:n ; *Delay dry/wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Volume:n'],
  99: ['PEQ+Overdr+Delay', '1:q ; 2:q ; *Drive:n ; *Adjust:n ; *Delay dry/wet:n ; Delay L:d300 ; Delay R:d300 ; *Feedback L:r ; *Feedback R:r ; *Volume:n'],
};
const words = (s) => s.split(' ');
export const TEXT = {
  s: words('0.0Hz 0.1Hz 0.2Hz 0.3Hz 0.4Hz 0.5Hz 0.6Hz 0.7Hz 0.8Hz 0.9Hz 1.0Hz 1.1Hz 1.2Hz 1.3Hz 1.4Hz 1.5Hz 1.6Hz 1.7Hz 1.8Hz 1.9Hz 2.0Hz 2.1Hz 2.2Hz 2.3Hz 2.4Hz 2.5Hz 2.6Hz 2.7Hz '
  + '2.8Hz 2.9Hz 3.0Hz 3.1Hz 3.2Hz 3.3Hz 3.4Hz 3.5Hz 3.6Hz 3.7Hz 3.8Hz 3.9Hz 4.0Hz 4.1Hz 4.2Hz 4.3Hz 4.4Hz 4.5Hz 4.6Hz 4.7Hz 4.8Hz 4.9Hz 5.0Hz 5.2Hz 5.4Hz 5.6Hz 5.8Hz 6.0Hz '
  + '6.2Hz 6.4Hz 6.6Hz 6.8Hz 7.0Hz 7.2Hz 7.4Hz 7.6Hz 7.8Hz 8.0Hz 8.2Hz 8.4Hz 8.6Hz 8.8Hz 9.0Hz 9.2Hz 9.4Hz 9.6Hz 9.8Hz 10.0Hz 10.8Hz 11.6Hz 12.4Hz 13.2Hz 14.0Hz 14.8Hz 15.6Hz '
  + '16.4Hz 17.2Hz 18.0Hz 18.8Hz 19.6Hz 20.4Hz 22.2Hz 24.0Hz 25.8Hz 27.6Hz 29.4Hz 31.2Hz 33.0Hz 34.8Hz 36.6Hz 38.4Hz 40.2Hz'), // LFO speed
  g: words('10ms 12ms 14ms 16ms 18ms 20ms 22ms 24ms 26ms 28ms 30ms 32ms 34ms 36ms 38ms 40ms 42ms 44ms 46ms 48ms 50ms 55ms 60ms 65ms 70ms 75ms 80ms 85ms 90ms 95ms 100ms 110ms 120ms '
  + '130ms 140ms 150ms 160ms 170ms 180ms 190ms 200ms 210ms 220ms 230ms 240ms 250ms 260ms 270ms 280ms 290ms 300ms 310ms 320ms 330ms 340ms 350ms 360ms 370ms 380ms 390ms 400ms '
  + '410ms 420ms 430ms 440ms 450ms 460ms 470ms 480ms 490ms 500ms 550ms 600ms 650ms 700ms 750ms 800ms 850ms 900ms 950ms 1000ms 1100ms 1200ms 1300ms 1400ms 1500ms 1600ms 1700ms '
  + '1800ms 1900ms 2000ms 2100ms 2200ms 2300ms 2400ms 2500ms 2600ms 2700ms 2800ms 2900ms'), // gate and mask time
  c: words('0.001s 0.002s 0.003s 0.004s 0.005s 0.006s 0.007s 0.008s 0.009s 0.010s 0.011s 0.012s 0.013s 0.014s 0.015s 0.016s 0.017s 0.018s 0.019s 0.020s 0.021s 0.022s 0.023s 0.024s '
  + '0.025s 0.026s 0.027s 0.028s 0.029s 0.030s 0.031s 0.032s 0.033s 0.034s 0.035s 0.036s 0.037s 0.038s 0.039s 0.040s 0.041s 0.042s 0.043s 0.044s 0.045s 0.046s 0.047s 0.048s '
  + '0.049s 0.050s 0.051s 0.052s 0.053s 0.054s 0.055s 0.056s 0.057s 0.058s 0.059s 0.060s 0.061s 0.062s 0.063s 0.064s 0.065s 0.066s 0.067s 0.068s 0.069s 0.070s 0.071s 0.072s '
  + '0.073s 0.074s 0.075s 0.076s 0.077s 0.078s 0.079s 0.080s 0.081s 0.082s 0.083s 0.084s 0.085s 0.086s 0.087s 0.088s 0.089s 0.090s 0.100s 0.200s 0.300s 0.400s 0.500s'), // attack and release sensitivity
  v: words('0.0Hz 0.1Hz 0.2Hz 0.3Hz 0.4Hz 0.5Hz 0.6Hz 0.7Hz 0.8Hz 0.9Hz 1.0Hz 1.1Hz 1.2Hz 1.3Hz 1.4Hz 1.5Hz 1.6Hz 1.7Hz 1.8Hz 1.9Hz 2.0Hz 2.2Hz 2.4Hz 2.6Hz 2.8Hz 3.0Hz 3.2Hz 3.4Hz '
  + '3.6Hz 3.8Hz 4.0Hz 4.2Hz 4.4Hz 4.6Hz 4.8Hz 5.0Hz 5.2Hz 5.4Hz 5.6Hz 5.8Hz 6.0Hz 6.2Hz 6.4Hz 6.6Hz 6.8Hz 7.0Hz 7.2Hz 7.4Hz 7.6Hz 7.8Hz 8.0Hz 8.55Hz 9.10Hz 9.65Hz 10.20Hz '
  + '10.75Hz 11.30Hz 11.85Hz 12.40Hz 12.95Hz 13.50Hz 14.05Hz 14.60Hz 15.15Hz 15.70Hz 16.25Hz 16.80Hz 17.35Hz 17.90Hz 18.45Hz 19.00Hz 19.55Hz 20.10Hz 20.65Hz 21.20Hz 21.75Hz '
  + '22.30Hz 22.85Hz 23.40Hz 23.95Hz 24.50Hz 25.05Hz 25.60Hz 26.15Hz 26.70Hz 27.25Hz 27.80Hz 28.35Hz 28.90Hz 29.45Hz 30.00Hz 30.55Hz 31.10Hz 31.65Hz 32.20Hz 32.75Hz 33.30Hz '
  + '33.85Hz 34.40Hz 34.95Hz'), // rotary speed
  u: words('1.0s 1.4s 1.8s 2.2s 2.6s 3.0s 3.4s 3.8s 4.2s 4.6s 5.0s 5.4s 5.8s 6.2s 6.6s 7.0s 7.4s 7.8s 8.2s 8.6s 9.0s 9.4s 9.8s 10.2s 10.6s 11.0s 11.4s 11.8s 12.2s 12.6s 13.0s 13.4s '
  + '13.8s 14.2s 14.6s 15.0s 15.4s 15.8s 16.2s 16.6s 17.0s 17.4s 17.8s 18.2s 18.6s 19.0s 19.4s 19.8s 20.2s 20.6s 21.0s 21.4s 21.8s 22.2s 22.6s 23.0s 23.4s 23.8s 24.2s 24.6s '
  + '25.0s 25.4s 25.8s 26.2s 26.6s 27.0s 27.4s 27.8s 28.2s 28.6s 29.0s 29.4s 29.8s 30.2s 30.6s 31.0s 32.25s 33.50s 34.75s 36.00s 37.25s 38.50s 39.75s 41.00s 42.25s 43.50s '
  + '44.75s 46.00s 47.25s 48.50s 49.75s 51.00s 52.25s 53.50s 54.75s 56.00s 57.25s 58.50s 59.75s 61.00s'), // rotary wind up and down
  z: words('0Hz 1Hz 2Hz 3Hz 4Hz 5Hz 6Hz 7Hz 8Hz 9Hz 10Hz 20Hz 30Hz 40Hz 50Hz 60Hz 70Hz 80Hz 90Hz 100Hz 120Hz 140Hz 160Hz 180Hz 200Hz 220Hz 240Hz 260Hz 280Hz 300Hz 320Hz 340Hz 360Hz '
  + '380Hz 400Hz 420Hz 440Hz 460Hz 480Hz 500Hz 520Hz 540Hz 560Hz 580Hz 600Hz 620Hz 640Hz 660Hz 680Hz 700Hz 720Hz 740Hz 760Hz 780Hz 800Hz 820Hz 840Hz 860Hz 880Hz 900Hz 920Hz '
  + '940Hz 960Hz 980Hz 1000Hz 1.2kHz 1.6kHz 2.0kHz 2.4kHz 2.8kHz 3.2kHz 3.6kHz 4.0kHz 4.4kHz 4.8kHz 5.2kHz 5.6kHz 6.0kHz 6.4kHz 6.8kHz 7.2kHz 7.6kHz 8.0kHz 8.4kHz 8.8kHz '
  + '9.2kHz 9.6kHz 10.0kHz 10.8kHz 11.6kHz 12.4kHz 13.2kHz 14.0kHz 14.8kHz 15.6kHz 16.4kHz 17.2kHz 18.0kHz 18.8kHz 19.6kHz'), // ring modulator speed
  t: words('0.40s 0.45s 0.50s 0.55s 0.60s 0.65s 0.70s 0.75s 0.80s 0.90s 1.00s 1.10s 1.20s 1.30s 1.40s 1.50s 1.60s 1.70s 1.80s 1.90s 2.00s 2.10s 2.20s 2.30s 2.40s 2.50s 2.60s 2.70s '
  + '2.80s 2.90s 3.00s 3.10s 3.20s 3.30s 3.40s 3.50s 3.60s 3.70s 3.80s 3.90s 4.00s 4.20s 4.40s 4.60s 4.80s 5.00s 5.20s 5.40s 5.60s 5.80s 6.00s 6.20s 6.40s 6.60s 6.80s 7.00s '
  + '7.20s 7.40s 7.60s 7.80s 8.00s 9.00s 10.00s 11.00s 12.00s 13.00s 14.00s 15.00s 16.00s 17.00s 18.00s 19.00s 20.00s 21.00s 22.00s 23.00s 24.00s 25.00s 26.00s 27.00s 28.00s '
  + '29.00s 30.00s'), // reverb time
  f: words('40Hz 50Hz 63Hz 80Hz 100Hz 125Hz 160Hz 200Hz 250Hz 315Hz 400Hz 500Hz 630Hz 800Hz 1kHz 1.25kHz 1.6kHz 2kHz 2.5kHz 3.15kHz 4kHz 5kHz 6.3kHz 8kHz 10kHz 12.5kHz 16kHz'),
  q: words('0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 1.0 1.5 2.0 2.5 3.0 3.5 4.0 5.0 6.0 7.0 8.0 9.0 10.0 11.0 12.0 13.0 14.0 15.0 16.0 17.0 18.0 19.0 20.0'),
};
/** Cutoff and equalizer frequencies of the filter. */
export const CUTOFF = words('65.4 69.3 73.4 77.8 82.4 87.3 92.5 98.0 103.8 110.0 116.5 123.5 130.8 138.6 146.8 155.6 164.8 174.6 185.0 196.0 207.6 220.0 233.1 246.9 261.6 277.2 293.6 311.1 329.6 '
  + '349.2 370.0 392.0 415.3 440.0 466.1 493.8 523.2 554.3 587.3 622.2 659.2 698.4 739.9 783.9 830.5 879.9 932.2 987.7 1.05K 1.11K 1.17K 1.24K 1.32K 1.40K 1.48K 1.57K 1.66K '
  + '1.76K 1.86K 1.98K 2.09K 2.22K 2.35K 2.49K 2.64K 2.79K 2.96K 3.14K 3.32K 3.52K 3.73K 3.95K 4.19K 4.43K 4.70K 4.98K 5.27K 5.59K 5.92K 6.27K 6.64K 7.04K 7.46K 7.90K 8.37K '
  + '8.87K 9.40K 9.96K 10.5K 11.2K 11.8K 12.5K 13.3K 14.1K 14.9K 15.8K 16.7K 17.7K 18.8K 19.9K 22K 23K 24K 25K 26K 27K 28K 29K 30K 31K 32K 33K 34K 35K 36K 37K 38K 39K 40K 41K '
  + '42K 43K 44K 45K 46K 47K 48K 48K');

/** What a controller moves: number (128 and up) and name. */
export const FUNCTIONS = ('PITCH BEND|SUSTAIN LEVEL|FILTER CUTOFF|PTCH LFO1 DEP|PTCH LFO2 DEP|PTCH LFO3 DEP|PTCH LFO4 DEP|AMP LFO1 DEP|AMP LFO2 DEP|AMP LFO3 DEP|AMP LFO4 DEP|FLTR LFO1 DEP|'
  + 'FLTR LFO2 DEP|FLTR LFO3 DEP|FLTR LFO4 DEP|PTCH LFO1 SPD|PTCH LFO2 SPD|PTCH LFO3 SPD|PTCH LFO4 SPD|AMP LFO1 SPD|AMP LFO2 SPD|AMP LFO3 SPD|AMP LFO4 SPD|FLTR LFO1 SPD|'
  + 'FLTR LFO2 SPD|FLTR LFO3 SPD|FLTR LFO4 SPD|FITTING|POSITION|POS.DEPTH|POS.COLOR|POS.MOV.WIDTH|POS.MOV.SPEED|INTERACTION|MUTING|RESO.KEYSHIFT|SUB GAIN|DELAY|PANNING|'
  + 'EFF1 SEND|REV SEND|LEVEL|ATTACK TIME|DECAY TIME|RELEASE TIME|FILTER RESO.|EFF1 DYNAMIC|EFF2 DYNAMIC|REV DYNAMIC')
  .split('|').map((t, i) => [129 + i, t]).filter(([, t]) => t);
const pairs = (s) => s.split('|').map((t) => { const i = t.indexOf('='); return [Number(t.slice(0, i)), t.slice(i + 1)]; });
/** Driver waveforms: code and name; the letter is the group. */
export const WAVES = pairs('0=A:Mono Piano|1=A:Piano L|5=A:Piano R|64=A:Silent|65=A:Square Wave|128=L:White Noise|256=A:BrightPiano R|257=A:BrightPiano L|320=B:Rock Bass Drm|576=B:Room Bass Drm|'
  + '640=L:HiPass Noise|768=A:E.Grand|1024=A:SuitcaseEP:p|1028=A:SuitcaseEP:f|1088=B:Trad Bass Drm|1280=A:E.Piano 1 :mf|1281=A:E.Piano 2 :f|1282=A:E.Piano 1 :p|'
  + '1283=A:E.Piano 2 :p|1284=A:E.Piano 1 :mp|1286=A:E.Piano 1 :f|1344=B:LtRockBassDrm|1408=L:Flute Breath1|1412=L:Flute Breath2|1536=A:ModernEP1 :mf|1537=A:Modern E.P.2|'
  + '1538=A:Bell Piano|1540=A:ModernEP1 :p|1541=A:ModernEP1 :mp|1542=A:ModernEP1 :f|1543=A:ModernEP1 :ff|1600=B:PowerBassDrmL|1601=B:PowerBassDrmR|1664=L:Pan Breath 1|'
  + '1665=L:Pan Breath 2|1792=D:Music Box|1856=B:House BassDrm|1920=L:Sax Breath 1|1921=L:Sax Breath 2|1922=L:Sax Breath 3|2048=B:Vibraphone|2112=B:Soul Bass Drm|'
  + '2304=B:Glockenspiel|2368=B:Dance BassDrm|2560=B:Marimba|2624=B:Elect.BassDrm|2688=L:ElectroUnison|2692=L:Electro Shot1|2693=L:Electro Shot2|2816=B:Xylophone|'
  + '2880=B:Funk Bass Drm|3072=B:Celesta|3136=B:Orch.Bass Drm|3200=L:Hammer|3201=L:AmbientHammer|3328=B:BottleMarimba|3584=B:Tubular Bells|3585=B:Solid Bars|3840=B:Steel Drum|'
  + '3968=L:Pick Noise 1|4096=B:Harpsichord 1|4098=B:Harpsichord 2|4160=C:Trad Snare|4224=L:Pick Noise 2|4225=L:PickNoise2Acc|4352=B:Clavi|4416=C:LtRockSnare|'
  + '4480=L:Pick Noise 3|4672=C:Power Snare L|4673=C:Power Snare R|4736=L:GtrResonance1|4737=L:GtrResonance3|4928=C:House Snare|4992=L:GtrResonance2|4993=L:GtrResonance4|'
  + '5120=C:Classical Gtr|5121=C:SpanishGtr:mf|5122=C:SpanishGtr:mp|5184=C:Soul Snare|5376=C:Jazz Ac.Gtr.|5440=C:Dance Snare|5504=L:Fret Noise|5632=C:Folk Guitar|'
  + '5696=C:Elect.Snare|5760=M:Voice Ah|5761=M:Voice Yeh|5762=M:Voice Uh|5952=C:Funk Snare|6016=M:Scratch 1|6017=M:Scratch 2|6020=M:Zap 1|6021=M:Zap 2|6208=C:Analog Snare|'
  + '6272=L:Organ Click|6400=C:Jazz Guitar|6401=C:ElectroAc.Gtr|6464=C:Piccolo Snare|6528=L:Slap Shot|6656=C:Bright Solid|6657=C:Clean Solid|6658=C:Fusion Solid|'
  + '6720=C:Orch.Snare|6913=C:RockHarmonics|6914=C:OverdriveGtr.|6915=C:Gtr.Harmonics|6976=C:Reverse Snare|7168=C:Mellow Solid|7232=C:Syn.Rev.Snare|7424=C:Mute Guitar|'
  + '7426=C:Funk Mute Gtr|7488=C:Brush Long|7489=C:Brush Hit|7680=C:DistortionGtr|7682=C:Hard Dist.Gtr|7744=C:Brush Short|7936=C:HawaiianGtr.2|7937=C:Country Gtr.|'
  + '7938=C:HawaiianGtr.1|8000=C:Rock Rim|8064=L:Harpsi.KeyOff|8068=L:Clavi KeyOff|8192=D:Harp|8256=C:Soul Rim|8320=N:Rock Bass Dr.|8321=N:Elect.BassDr.|8448=D:Banjo|'
  + '8512=C:Dance Rim|8577=N:Orch.Bass Dr.|8580=O:Surdo Open|8768=D:Rock Tom|8772=D:Jazz Tom|8833=N:Dance BassDr.|8834=N:Soul Bass Dr.|8960=D:Mandolin|9024=D:Rock Bass Tom|'
  + '9028=D:Jazz Bass Tom|9088=N:House BassDr.|9216=D:Shamisen|9280=D:Power Tom L|9281=D:Power Tom R|9472=D:Koto|9536=D:Power BassTom|9600=N:Rock Snare|9728=D:Sitar|'
  + '9729=D:Dulcimer|9792=D:Electric Tom|9857=N:Orch.Snare|9984=D:Kalimba|10048=D:Elect.BassTom|10112=N:Soul Snare|10114=N:House Snare|10240=J:Electric Bass|'
  + '10241=J:Bright E.Bass|10242=J:FretlessBass1|10243=J:Funky E.Bass|10244=J:Fusion E.Bass|10245=J:FretlessBass2|10304=D:Soul Tom|10368=N:Analog Snare|10369=N:Piccolo Snare|'
  + '10496=J:Slap Bass 1|10497=J:Slap Bass 2|10500=J:Pull Bass 1|10501=J:Pull Bass 2|10502=J:Slap Bass 3|10503=J:Pull Bass 3|10560=D:Soul Bass Tom|10624=N:Reverse Snare|'
  + '10752=J:Picked E.Bass|10816=D:Dance Tom|10880=N:Melodic Tom|11008=J:Acoustic Bass|11009=J:MellowAc.Bass|11072=E:HiHatClosed:p|11266=J:Click Bass|11328=E:DanceHHClosed|'
  + '11392=N:Electric Tom|11393=N:ElectBassTom|11520=J:Synth Chopper|11584=E:Syn.HH.Closed|11648=N:Analog Tom|11777=J:Analog Bass|11778=J:Plastic Bass|11840=E:HiHat Open|'
  + '11904=N:Jazz Tom|12032=J:Mute Bass|12034=J:House Bass|12035=J:Dance Bass|12036=J:Soul Bass|12037=J:Metallic Bass|12096=E:Dance HH.Open|12160=N:Brush Short|'
  + '12288=G:Trumpet 1|12289=G:Orch.Trumpet|12290=G:Trumpet 2|12352=E:Synth HH.Open|12416=N:Brush Long|12544=G:Cornet|12608=E:HiHat Pedal|12800=G:Mute Trumpet1|'
  + '12801=G:Mute Trumpet2|12864=E:HiHat Accent|12928=O:Berimbau 1|12929=O:Berimbau 2|13056=G:Flugel Horn|13120=F:CrashCymbal 1|13124=F:CrashCymbal 2|13184=N:Rim 1|'
  + '13312=G:Brt.Trombone|13315=G:Mute Trombone|13376=F:Splash Cymbal|13440=N:Rim 2|13568=G:Mel.Trombone|13632=F:China Cymbal|13696=N:Rim 3|13824=G:ClosedFr.Horn|'
  + '13825=G:Open Fr.Horn|13888=F:Orch.Cymbal|13889=F:SynOrchCymbal|13953=N:HiHatClosed 2|14080=G:Tuba|14144=F:Ride Cymbal 1|14208=N:HiHatClosed 1|14336=G:Brass 1|'
  + '14337=G:Brass 2|14400=F:Ride Cymbal 2|14465=N:HiHat Open 2|14656=F:Ride Bell|14720=N:HiHat Open 1|14912=F:ReverseCymbal|14976=N:Crash Cymbal1|14977=N:Crash Cymbal2|'
  + '14980=N:Splash Cymbal|14981=N:China Cymbal|15168=G:Agogo|15232=N:Orch.Cymbal|15361=G:Analog Brass|15424=G:Sleigh Bell|15488=N:Ride Cymbal 1|15619=G:Saw Brass|'
  + '15680=G:Cowbell|15744=N:Ride Cymbal 2|15936=G:Wind Chime|16000=N:Ride Bell|16192=G:Triangle Open|16193=G:Triangle Mute|16256=N:ReverseCymbl1|16257=N:ReverseCymbl2|'
  + '16384=I:Piccolo|16385=I:Alto Flute|16448=G:Small Bell|16449=G:Gamelan|16512=O:Conga 1|16640=I:Jazz Flute|16641=I:Classic Flute|16704=G:Tublar Bell|16768=O:Conga 2|'
  + '16896=H:Oboe|16960=H:Bongo Mute 1|16961=H:Bongo Mute 2|16962=H:Bongo Mute 3|16963=H:Bongo High|16964=H:Bongo Low|17152=H:English Horn|17216=H:Conga Mute On|'
  + '17217=H:Conga MuteOff|17218=H:CongaMutCrash|17219=H:Conga High|17220=H:Conga Low|17221=H:Conga Crash|17280=O:Bongo|17408=H:JazzClarinet1|17409=H:Mel.Clarinet|'
  + '17410=H:JazzClarinet2|17472=H:Timbales Open|17473=H:TimblsOpenRim|17536=O:Talking Drum1|17537=O:Talking Drum2|17664=H:Clas.Clarinet|17665=H:Bass Clarinet|'
  + '17728=H:SynthTimbales|17792=O:Timbales 1|17920=H:Bassoon|17984=H:Timpani|18048=O:Timbales 2|18240=I:Cuica High|18241=I:Cuica Low|18304=O:BataDrum Open|'
  + '18305=O:BataDrum Slap|18432=I:Pan Flute|18496=I:Guiro Long|18497=I:Guiro Short|18560=O:Samba Drum|18564=O:Darbuka|18688=H:Bagpipe|18690=I:Ney|18752=I:Hand Claps|'
  + '18816=O:SambaDrumMute|18944=I:Recorder|18945=I:Ocarina|19008=I:Shaker|19072=O:Tabla Hit|19200=I:Shakuhachi|19264=I:Cabasa|19328=O:Wood Block|19456=H:SopranoSax:f|'
  + '19457=H:Mel.Alto Sax|19460=H:SopranoSax:mp|19520=I:Maracas|19584=O:Claves|19712=H:Alto Sax|19776=I:Samba Whistle|19777=I:SynSmbWhistle|19840=O:Castanets|'
  + '19968=H:Tenor Sax 2|19969=H:Tenor Sax 1|19970=H:Tenor Sax 3|20032=I:Samba Drum On|20033=I:SambaDrum Off|20096=O:Slap|20224=H:RockTenorSax|20225=H:Baritone Sax|'
  + '20288=I:TambourineAcc|20289=I:Tambourine Bt|20352=O:Hand Claps|20480=F:Brt.Accordion|20544=I:OrchTambourin|20608=O:Maracas|20612=O:Caxixi|20736=F:Mel.Accordion|'
  + '20800=I:Vibraslap|20864=O:Cabasa|20992=F:Musette|21056=I:Wood Block|21120=O:Shaker|21124=O:Shekele|21248=H:Harmonica|21249=H:Blues Harm.|21312=I:Castanets|'
  + '21376=O:Sleigh Bell|21504=F:Pipe Organ 1|21568=I:Claves|21632=O:Guiro Short|21760=F:Pipe Organ 2|21824=J:Slap|21888=O:Guiro long|22080=J:Scratch 1|22081=J:Scratch 2|'
  + '22144=O:Cuica 1|22145=O:Cuica 2|22336=J:AmbientHammer|22400=O:Triangle Mute|22528=F:Jazz Organ|22592=J:Wave 1|22593=J:Wave 2|22656=O:Triangle Open|22784=F:Full Drawbars|'
  + '22848=J:Applause|22912=O:Agogo|22916=O:FingerCymbal1|22917=O:FingerCymbal2|23104=J:Voice Ah|23105=J:Voice Yeh|23106=J:Voice Uh|23168=O:Cowbell|23296=F:16\' & 1\'|'
  + '23297=F:16\' & 8\'|23298=F:16\'|23360=J:Helicopter|23424=O:Tambourine 1|23425=O:Orch.Tamb.|23426=O:Tambourine 2|23616=J:Telephone|23680=O:Crickets|23682=O:Nutshell Tree|'
  + '23808=F:Jazz Drawbars|23872=J:Gun Shot|23936=O:Vibraslap|24065=K:Sine Wave|24068=K:Click Sine|24128=J:Orchestra.Hit|24192=O:Samba Whistle|24384=J:Wind|'
  + '24448=O:Wind Chime 1|24449=O:Wind Chime 2|24576=E:Violin|24577=E:Jazz Violin|24640=J:Bird 1|24641=J:Bird 2|24832=E:Cello|24833=E:Viola|24896=K:Sax Breath|'
  + '24897=K:Flute Breath|24960=M:Bird 1|25088=E:Bowed Bass|25153=K:Pick Noise 4|25154=K:Pick Noise 2|25155=K:Pick Noise 1|25156=K:Pick Noise 3|25216=M:Bird 2|'
  + '25344=E:Pizzicato|25408=K:Fret Noise|25600=E:Clas.Strings1|25602=E:Clas.Strings2|25604=E:Marcato Str.1|25605=E:Marcato Str.2|25664=K:Slap Shot|25920=H:BataDrum Slap|'
  + '25921=H:BataDrum Open|26176=I:Darbuka Slap|26177=I:Darbuka Open|26240=M:Gun Shot|26432=I:Caxixi On|26433=I:Caxixi Off|26625=E:Vocal Ooh 1|26626=E:Vocal Ah 2|'
  + '26628=E:Vocal Ah 1|26688=I:Shekele On|26689=I:Shekele Off|26880=E:Vocal Ooh 2|26944=H:Surdo Open|26945=H:Surdo Mute|26946=H:SurdoLeftHand|27200=G:Finger Cymbal|'
  + '27393=K:Mellow Ens.|27394=K:Fog Vox|27456=I:Nutshell Tree|27712=I:Rain Stick|27904=E:Vocal Doo|27905=E:Vocal Daa|27968=J:Zap 1|27969=J:ElectroUnizon|'
  + '27970=J:Electro Shot1|27971=J:Electro Shot2|27972=J:Zap 2|28160=E:Vocal Mmm|28224=I:Crickets|28416=I:Whistle|28672=D:Gamelan 1|28673=D:Gamelan 2|28674=D:Gamelan 3|'
  + '28675=K:Crystal Wave|28800=M:Helicopter|28928=B:AfricanMallet|29312=M:Telephone|29440=B:Synth Clavi|29696=K:Bell Pad|29824=M:Applause|30208=K:Pulse Mod.1|'
  + '30212=K:Pulse Mod.2|30336=M:Seashore|30720=K:Sawtooth Wave|30721=K:Triangle Wave|30722=K:Digi Lead|30723=K:Digi Wire|30724=K:Digi Wave 1|30725=K:Digi Wave 2|'
  + '30726=K:Digi Wave 3|30977=K:Square Wave|31104=O:Rain Stick|31488=K:Organ Bell|31489=K:Bright Bell|31490=K:Digi Bell|32256=D:Timpani|32512=K:Silent|32513=D:Orchestra Hit');
/** Drum sounds of the ROM: bank x 256 + number, and name. */
export const DRUMS = pairs('20480=Silent|20483=Zap 1|20484=ElectroUnizon|20485=Electro Shot1|20486=Electro Shot2|20487=Zap 2|20488=Voice Uh|20489=Voice Ah|20490=Voice Yeh|20491=AmbientHammer|'
  + '20492=Brush Long|20493=Brush Short|20494=HiHatAccent 1|20495=HiHat HfOpen1|20496=HiHatClosed 7|20497=ReverseCymbl1|20501=ReverseSnare1|20502=Rock Snare 2|20508=Slap 1|'
  + '20509=Scratch 3|20510=Scratch 1|20512=Square Click|20513=MetronomeClik|20514=MetronomeBell|20515=Trad BassDrm2|20516=Rock Bass Drm|20517=Rock Rim|20518=Rock Snare 1|'
  + '20519=Hand Claps|20520=Piccolo Snare|20521=RockBassTomLo|20522=HiHatClosed 1|20523=RockBassTomHi|20524=HiHat Pedal 1|20525=Rock Tom 3|20526=HiHat Open 1|20527=Rock Tom 2|'
  + '20528=Rock Tom 1|20529=CrashCymbal 1|20530=Rock Tom High|20531=Ride Cymbal 1|20532=ChinaCymbal 1|20533=Ride Bell 1|20534=TambourinAcc1|20535=SplashCymbal2|'
  + '20536=Cowbell 2|20537=CrashCymbal 6|20538=Vibraslap|20539=Ride Cymbal 8|20540=Bongo High|20541=Bongo Low|20542=CongaMutCrash|20543=Conga High|20544=Conga Low|'
  + '20545=TimblsOpenRim|20546=TimbalesOpenL|20547=Agogo High|20548=Agogo Low|20549=Cabasa 1|20550=Maracas On|20551=SambaWhiShort|20552=SambaWhi Long|20553=Guiro Short 1|'
  + '20554=Guiro Long 1|20555=Claves|20556=WoodBlockHigh|20557=WoodBlock Low|20558=Cuica High|20559=Cuica Low|20560=Triangle Mute|20561=Triangle Open|20562=Shaker On|'
  + '20563=Sleigh Bell|20564=Wind Chime|20565=Castanets|20566=Surdo Mute|20567=Surdo Open|20568=Orch.BassDrm1|20569=Orch.Snare 1|20570=Orch.Cymbal 1|20571=Nutshell Tree|'
  + '20572=Rain Stick|20573=Shekele On|20574=BataDrum Slap|20575=BataDrum Open|20576=Caxixi On|20577=Caxixi Off|20578=Darbuka Slap|20579=Darbuka Open|20580=Finger Cymbal|'
  + '20581=Samba Drum On|20582=SambaDrum Off|20583=SambaWhistleH|20584=SambaWhistleL|20585=SmallConga Hi|20586=SmallConga Lo|20589=Cowbell 1|20590=Cowbell 3|20591=Cowbell 4|'
  + '20592=TimbalesOpenH|20593=TimbalesPaila|20594=TambourineBt1|20595=Shaker Off|20596=Maracas Off|20597=SurdoLeftHand|20598=Shekele Off|20600=Conga Mute On|'
  + '20601=Conga MuteOff|20602=Conga Crash|20603=Bongo Mute 3|20604=Bongo Mute 2|20605=Bongo Mute 1|20606=OrchTambourin|20607=WoodBlock Hi2|20750=HiHatAccent 5|'
  + '20751=HiHat HfOpen5|20752=HiHatClosed11|20758=Room Snare 2|20771=PowerBassDrm2|20772=Room BassDrm1|20774=Room Snare 1|20777=RoomBassTomLo|20778=HiHatClosed 5|'
  + '20779=RoomBassTomHi|20781=Room Tom 3|20782=HiHat Open 5|20783=Room Tom 2|20784=Room Tom 1|20786=Room Tom High|21006=HiHatAccent 3|21007=HiHat HfOpen3|21008=HiHatClosed 8|'
  + '21009=ReverseCymbl2|21010=ElectricTom 6|21011=ElectricTom 5|21012=ElectricTom 4|21013=ReverseSnare2|21014=LtRockSnare 2|21027=Room BassDrm2|21028=LtRockBassDrm|'
  + '21030=LtRockSnare 1|21032=Funk Snare 2|21034=HiHatClosed 2|21036=HiHat Pedal 3|21038=HiHat Open 2|21041=CrashCymbal 3|21043=Ride Cymbal12|21044=ChinaCymbal 4|'
  + '21045=Ride Bell 5|21047=SplashCymbal4|21049=CrashCymbal 9|21051=Ride Cymbal 5|21284=Funk Bass Drm|21286=Funk Snare 1|21518=HiHatAccent 6|21519=HiHat HfOpen6|'
  + '21520=HiHatClosed12|21521=ReverseCymbl3|21525=ReverseSnare3|21526=Power Snare 2|21539=ElectBassDrm2|21540=PowerBassDrm1|21542=Power Snare 1|21545=PowerBassTomL|'
  + '21546=HiHatClosed 6|21547=PowerBassTomH|21548=HiHat Pedal 2|21549=Power Tom 3|21550=HiHat Open 6|21551=Power Tom 2|21552=Power Tom 1|21554=PowerTom High|'
  + '21555=Ride Cymbal11|21556=ChinaCymbal 3|21557=Ride Bell 4|21559=SplashCymbal1|21561=CrashCymbal 8|21563=Ride Cymbal 4|21778=Power Tom 6|21779=Power Tom 5|'
  + '21780=Power Tom 4|21782=Elect.Snare 2|21796=ElectBassDrm1|21798=Elect.Snare 1|21801=ElectBassTomL|21803=ElectBassTomH|21805=ElectricTom 3|21807=ElectricTom 2|'
  + '21808=ElectricTom 1|21810=ElectTom High|22038=Soul Snare 2|22051=Soul BassDrm2|22052=Soul BassDrm1|22053=Soul Rim|22054=Analog Snare|22056=Soul Snare 1|'
  + '22057=SoulBassTom L|22059=SoulBassTom H|22061=Soul Tom 3|22063=Soul Tom 2|22064=Soul Tom 1|22066=Soul Tom High|22288=DanceHHClose2|22289=ReverseCymbl4|'
  + '22294=Dance Snare 2|22308=Dance BassDrm|22309=Dance Rim|22310=Dance Snare 1|22313=DanceBassTomL|22314=DanceHHClose1|22315=DanceBassTomH|22317=Dance Tom 3|'
  + '22318=Dance HH.Open|22319=Dance Tom 2|22320=Dance Tom 1|22321=CrashCymbal 4|22322=DanceTom High|22323=Ride Cymbal13|22324=ChinaCymbal 5|22325=Ride Bell 6|'
  + '22327=SplashCymbal5|22329=CrashCymbal 5|22331=Ride Cymbal 6|22542=HiHatAccent 4|22543=HiHat HfOpen4|22544=HiHatClosed 9|22550=House Snare 2|22564=House BassDrm|'
  + '22566=House Snare 1|22569=HouseBassTomL|22570=HiHatClosed 3|22571=HouseBassTomH|22572=HiHat Pedal 4|22573=House Tom 3|22574=HiHat Open 3|22575=House Tom 2|'
  + '22576=House Tom 1|22578=HouseTom High|22798=Syn.HH.Accent|22799=Syn.HH.HfOpen|22800=Syn.HH.Close2|22801=ReverseCymbl5|22805=Syn.Rev.Snare|22806=Synth Snare 2|'
  + '22807=Synth Snare 3|22812=Slap 2|22813=Scratch 4|22814=Scratch 2|22819=SynthBassDrm2|22820=SynthBassDrm1|22821=Synth Rim|22822=Synth Snare 1|22825=SynthBassTomL|'
  + '22826=Syn.HH.Close1|22827=SynthBassTomH|22828=Syn.HH.Pedal|22829=Synth Tom 3|22830=Synth HH.Open|22831=Synth Tom 2|22832=Synth Tom 1|22833=CrashCymbal11|'
  + '22834=SynthTom High|22835=Ride Cymbal14|22836=Syn.ChinaCym.|22837=Ride Bell 7|22838=TambourinAcc2|22840=SynthCowbell2|22841=CrashCymbal10|22842=Syn.Vibraslap|'
  + '22843=Ride Cymbal 7|22846=Syn.CongaCrsh|22847=SynthConga Lo|22848=SynthConga Hi|22849=SynTimbOpenRm|22850=SynTimbOpenLo|22851=SynthAgogo Hi|22852=SynthAgogo Lo|'
  + '22853=Cabasa 2|22854=Syn.MaracasOn|22855=SynSmbWhShort|22856=SynSmbWh Long|22857=Guiro Short 2|22858=Guiro Long 2|22859=Synth Claves|22864=SynTriangle M|'
  + '22865=SynTriangle O|22866=Syn.Shaker On|22868=Syn.WindChime|22872=SynthBassDrm3|22873=SynOrchSnare|22874=SynOrchCymbal|22887=SynSambaWhi H|22888=SynSambaWhi L|'
  + '22889=SynSmalCongaH|22890=SynSmalCongaL|22893=SynthCowbell1|22894=SynthCowbell3|22895=SynthCowbell4|22896=SynTimbOpenHi|22897=Syn.TimbPaila|22898=TambourineBt2|'
  + '22899=Syn.ShakerOff|22900=SynMaracasOff|22903=Syn.HandClaps|23058=Jazz Tom 6|23059=Jazz Tom 5|23060=Jazz Tom 4|23076=Jazz BassDrm1|23078=Jazz Snare|23081=JazzBassTomLo|'
  + '23083=JazzBassTomHi|23085=Jazz Tom 3|23087=Jazz Tom 2|23088=Jazz Tom 1|23090=Jazz Tom High|23091=Ride Cymbal 2|23093=Ride Bell 2|23099=Ride Cymbal 9|23332=Trad BassDrm1|'
  + '23334=Trad Snare|23566=HiHatAccent 2|23567=HiHat HfOpen2|23568=HiHatClosed10|23570=Brush Tom 6|23571=Brush Tom 5|23572=Brush Tom 4|23591=Brush Hit|23593=BrushBassTomL|'
  + '23594=HiHatClosed 4|23595=BrushBassTomH|23597=Brush Tom 3|23598=HiHat Open 4|23599=Brush Tom 2|23600=Brush Tom 1|23601=CrashCymbal 2|23602=BrushTom High|'
  + '23603=Ride Cymbal 3|23604=ChinaCymbal 2|23605=Ride Bell 3|23607=SplashCymbal3|23609=CrashCymbal 7|23611=Ride Cymbal10|23820=Timpani C|23821=Timpani C#|23822=Timpani D|'
  + '23842=Orch.Snare 3|23843=Orch.BassDrm3|23844=Orch.BassDrm2|23848=Orch.Snare 2|23851=Orch.Cymbal 2|23853=CymSoftMallet|23854=Rattle|23859=Timpani D#|23860=Timpani E|'
  + '23861=Timpani F|23862=Timpani F#|23863=Timpani G|23864=Timpani G#|23865=Timpani A|23866=Timpani A#|23867=Timpani B|23868=Timpani c|23869=Timpani c#|23870=Timpani d|'
  + '23871=Timpani d#|23872=Timpani e|23873=Timpani f|23874=Timpani f#|23875=Timpani g|23876=Timpani g#|23877=Timpani a|23878=Timpani a#|23879=Timpani b|23880=TublarBell C|'
  + '23881=TublarBell C#|23882=TublarBell D|23883=TublarBell D#|23884=TublarBell E|23885=TublarBell F|23886=TublarBell F#|23887=TublarBell G|23888=TublarBell G#|'
  + '23889=TublarBell A|23890=TublarBell A#|23891=TublarBell B|23892=TublarBell c|23893=TublarBell c#|23894=TublarBell d|23895=TublarBell d#|23896=TublarBell e|'
  + '23897=TublarBell f|23898=TublarBell f#|23899=TublarBell g|23900=TublarBell g#|23901=TublarBell a|23902=TublarBell a#|23903=TublarBell b|23904=Tam-Tam|24089=Slap 3|'
  + '24100=Fret Noise|24101=Pick Noise 1|24102=Pick Noise 2|24103=Pick Noise 3|24104=Pick Noise 4|24105=Sax Breath|24106=Flute Breath|24107=Slap Shot|24120=Orch.Hit High|'
  + '24121=Orch.Hit Low|24122=Metal Hit Hi|24123=Metal Hit Low|24124=Crikets|24127=Temple Block|24128=Small Bell|24129=Finger Cym.H|24130=Finger Cym.L|24137=Heart Beat|'
  + '24139=Applause 1|24140=Applause 2|24141=Gun Shot|24142=Explosion|24143=Helicopter|24144=Train|24145=Steam Whistle|24146=Telephone|24147=Wave 1|24148=Wave 2|24149=Wind|'
  + '24150=Bird 1|24151=Bird 2|24152=Bullfrog|24153=Little Dog|24189=Click 1|24190=Click 2|24334=ModelHHAccent|24335=ModelHH.HfOpn|24336=ModelHHClose2|24342=Model.Snare 2|'
  + '24343=Model.Snare 3|24355=ModelBassDrm2|24356=ModelBassDrm1|24357=Modeling Rim|24358=Model.Snare 1|24359=Mdl.HandClaps|24360=Model.Snare 4|24361=ModelBassTomL|'
  + '24362=ModelHHClose1|24363=ModelBassTomH|24364=ModelHH.Pedal|24365=Modeling Tom3|24366=Model.HH.Open|24367=Modeling Tom2|24368=Modeling Tom1|24369=Mdl.CrashCym1|'
  + '24370=ModelingTomHi|24371=ModelRideCym1|24372=ModelChinaCym|24373=ModelRideBell|24374=MdlTamburnAcc|24375=Mdl.SplashCym|24376=ModelCowbell2|24377=Mdl.CrashCym2|'
  + '24378=Mdl.Vibraslap|24379=ModelRideCym2|24380=ModelBongo H|24381=ModelBongo L|24382=MdlCngMtCrash|24383=ModelConga Hi|24384=ModelConga Lo|24385=MdlTimbOpenRm|'
  + '24386=ModelTimbOpnL|24387=ModelAgogo Hi|24388=ModelAgogo Lo|24389=Model.Cabasa|24390=Mdl.MaracasOn|24391=MdlSmbWhShort|24392=MdlSmbWh Long|24393=MdlGuiroShort|'
  + '24394=Mdl.GuiroLong|24395=Model.Claves|24396=MdlWdblock Hi|24397=MdlWdBlockLow|24398=Mdl.Cuica Hi|24399=Mdl.Cuica Low|24400=MdlTriangle M|24401=MdlTriangle O|'
  + '24402=Mdl.Shaker On|24403=Mdl.SleighBel|24404=Mdl.WindChime|24405=ModelCastanet|24423=MdlSambaWhi H|24424=MdlSambaWhi L|24425=MdlsmallCngHi|24426=MdlsmallCngLo|'
  + '24429=ModelCowbell1|24430=ModelCowbell3|24431=ModelCowbell4|24432=ModelTimbOpnH|24434=Mdl.TamburnBt|24435=Mdl.ShakerOff|24436=MdlMaracasOff|24447=MdlWdBlockHi2');
/** Drum tone templates: bank x 256 + number, and the waveform. */
export const TEMPLATES = pairs('20480=A:Silent|20481=B:Rock Bass Drm|20482=B:Room Bass Drm|20484=B:Trad Bass Drm|20485=B:LtRockBassDrm|20486=B:PowerBassDrmL|20487=B:House BassDrm|20488=B:Soul Bass Drm|'
  + '20489=B:Dance BassDrm|20490=B:Elect.BassDrm|20491=B:Funk Bass Drm|20492=B:Orch.Bass Drm|20496=C:Trad Snare|20497=C:LtRockSnare|20498=C:Power Snare L|20499=C:House Snare|'
  + '20500=C:Soul Snare|20501=C:Dance Snare|20502=C:Elect.Snare|20503=C:Funk Snare|20504=C:Analog Snare|20505=C:Piccolo Snare|20506=C:Orch.Snare|20507=C:Reverse Snare|'
  + '20508=C:Syn.Rev.Snare|20509=C:Brush Long|20510=C:Brush Short|20511=C:Rock Rim|20512=C:Soul Rim|20513=C:Dance Rim|20514=D:Rock Tom|20515=D:Rock Bass Tom|'
  + '20516=D:Power Tom L|20517=D:Power BassTom|20518=D:Electric Tom|20519=D:Elect.BassTom|20520=D:Soul Tom|20521=D:Soul Bass Tom|20522=D:Dance Tom|20524=E:DanceHHClosed|'
  + '20525=E:Syn.HH.Closed|20526=E:HiHat Open|20527=E:Dance HH.Open|20528=E:Synth HH.Open|20529=E:HiHat Pedal|20530=E:HiHat Accent|20531=F:CrashCymbal 1|20532=F:Splash Cymbal|'
  + '20533=F:China Cymbal|20534=F:Orch.Cymbal|20535=F:Ride Cymbal 1|20536=F:Ride Cymbal 2|20537=F:Ride Bell|20538=F:ReverseCymbal|20539=G:Agogo|20540=G:Sleigh Bell|'
  + '20541=G:Cowbell|20542=G:Wind Chime|20543=G:Triangle Open|20544=G:Small Bell|20545=G:Tublar Bell|20546=H:Bongo Mute 1|20547=H:Conga Mute On|20548=H:Timbales Open|'
  + '20549=H:SynthTimbales|20550=H:Timpani|20551=I:Cuica High|20552=I:Guiro Long|20553=I:Hand Claps|20554=I:Shaker|20555=I:Cabasa|20556=I:Maracas|20557=I:Samba Whistle|'
  + '20558=I:Samba Drum On|20559=I:TambourineAcc|20560=I:OrchTambourin|20561=I:Vibraslap|20562=I:Wood Block|20563=I:Castanets|20564=I:Claves|20565=J:Slap|20566=J:Scratch 1|'
  + '20567=J:AmbientHammer|20568=J:Wave 1|20569=J:Applause|20570=J:Voice Ah|20571=J:Helicopter|20572=J:Telephone|20573=J:Gun Shot|20574=J:Orchestra.Hit|20575=J:Wind|'
  + '20576=J:Bird 1|20577=K:Sax Breath|20579=K:Fret Noise|20580=K:Slap Shot|20581=H:BataDrum Slap|20582=I:Darbuka Slap|20583=I:Caxixi On|20584=I:Shekele On|20585=H:Surdo Open|'
  + '20586=G:Finger Cymbal|20587=I:Nutshell Tree|20588=I:Rain Stick|20589=J:Zap 1|20590=I:Crickets|20736=A:Square Wave|20742=B:PowerBassDrmR|20754=C:Power Snare R|'
  + '20765=C:Brush Hit|20772=D:Power Tom R|20790=F:SynOrchCymbal|20799=G:Triangle Mute|20800=G:Gamelan|20802=H:Bongo Mute 2|20803=H:Conga MuteOff|20804=H:TimblsOpenRim|'
  + '20807=I:Cuica Low|20808=I:Guiro Short|20813=I:SynSmbWhistle|20814=I:SambaDrum Off|20815=I:Tambourine Bt|20822=J:Scratch 2|20824=J:Wave 2|20826=J:Voice Yeh|20832=J:Bird 2|'
  + '20833=K:Flute Breath|20834=K:Pick Noise 4|20837=H:BataDrum Open|20838=I:Darbuka Open|20839=I:Caxixi Off|20840=I:Shekele Off|20841=H:Surdo Mute|20845=J:ElectroUnizon|'
  + '21043=F:CrashCymbal 1|21058=H:Bongo Mute 3|21059=H:CongaMutCrash|21082=J:Voice Uh|21090=K:Pick Noise 2|21097=H:SurdoLeftHand|21101=J:Electro Shot1|21314=H:Bongo High|'
  + '21315=H:Conga High|21346=K:Pick Noise 1|21357=J:Electro Shot2|21510=B:PowerBassDrmL|21514=B:Elect.BassDrm|21522=C:Power Snare L|21526=C:Elect.Snare|21535=C:Rock Rim|'
  + '21538=D:Jazz Tom|21539=D:Jazz Bass Tom|21540=D:Power Tom L|21541=D:Power BassTom|21547=E:HiHatClosed:p|21550=E:HiHat Open|21553=E:HiHat Pedal|21554=E:HiHat Accent|'
  + '21555=F:CrashCymbal 2|21556=F:Splash Cymbal|21557=F:China Cymbal|21559=F:Ride Cymbal 1|21560=F:Ride Cymbal 2|21561=F:Ride Bell|21563=G:Agogo|21564=G:Sleigh Bell|'
  + '21565=G:Cowbell|21566=G:Wind Chime|21567=G:Triangle Open|21570=H:Bongo Low|21571=H:Conga Low|21572=H:Timbales Open|21575=I:Cuica High|21576=I:Guiro Long|'
  + '21577=I:Hand Claps|21578=I:Shaker|21579=I:Cabasa|21580=I:Maracas|21581=I:Samba Whistle|21583=I:TambourineAcc|21585=I:Vibraslap|21586=I:Wood Block|21587=I:Castanets|'
  + '21588=I:Claves|21602=K:Pick Noise 3|21613=J:Zap 2|21766=B:PowerBassDrmR|21778=C:Power Snare R|21796=D:Power Tom R|21811=F:CrashCymbal 2|21812=F:Splash Cymbal|'
  + '21813=F:China Cymbal|21823=G:Triangle Mute|21826=H:Bongo High|21827=H:Conga Crash|21828=H:TimblsOpenRim|21831=I:Cuica Low|21832=I:Guiro Short|21839=I:Tambourine Bt|'
  + '22067=F:CrashCymbal 2|22082=H:Bongo High|22083=H:CongaMutCrash|22339=H:Conga Low');
/** Key scaling (sound byte 19, and the total key scaling of the system). */
export const SCALES = [[0, 'Off'], [1, 'Norm 1/2'], [3, 'Phythago'], [4, 'Werckmei'], [5, 'Kirnberg'], [16, 'Arabic1'], [17, 'Arabic2'], [18, 'Arabic3'], [19, 'Arabic4'], [20, 'Arabic5'], [21, 'Slendro'], [22, 'Pelog'], [64, 'Random'], [65, 'Piano'], [66, 'Orchestr']];

// ------------------------------------------------------------------ the messages
// F0 50 command 04 device 11 address(3) size(3) data(high nibble first) more checksum F7; 7E continues a message.
export const SIZE = 713, KIT = 408, NOTE = 150, NOTES = 128, DUMP = 2432, COMBI = 704, COMBIS = 128;
/** An address: three groups of 7 bits. */
export const A = (h, m, l) => (h << 14) | (m << 7) | l;
export const AT = { sound: A(0x10, 0, 0), kit: A(0x18, 0, 0), users: A(0x20, 0, 0), system: A(0x40, 0, 0), combis: A(0x50, 0, 0), sequencer: A(0x60, 0, 0) };
export const CMD = { hello: 0x21, ready: 0x22, faster: 0x23, no: 0x29, ask: 0x2b, write: 0x2c, bulk: 0x2d, more: 0x7e, end: 0x27, done: 0x28 };
const split7 = (n) => [(n >> 14) & 127, (n >> 7) & 127, n & 127];
const nibbles = (b) => Array.from(b).flatMap((v) => [v >> 4, v & 15]);
export const sum7 = (m) => -m.reduce((s, v) => s + v, 0) & 127;
const close = (m) => Uint8Array.from([0xf0, ...m, sum7(m), 0xf7]);
const message = (cmd, addr, size, data = [], more = 0) => close([0x50, cmd, 4, 0, 0x11, ...split7(addr), ...split7(size), ...nibbles(data), more]);
export const ask = (addr, size) => message(CMD.ask, addr, size);
export const write = (addr, data) => message(CMD.write, addr, data.length, data);
export const isOwn = (b) => b[0] === 0xf0 && b[1] === 0x50 && [0x21, 0x22, 0x23, 0x27, 0x28, 0x29, 0x2b, 0x2c, 0x2d, 0x7e].includes(b[2]) && (b.length === 5 ? b[3] === 0x7e : b[2] === 0x7e ? b.length > 5 : b[3] === 4 && b[4] < 2 && b[5] === 0x11);
let mine = false;
/** For files with dumps of several models: a part of a dump and an end mark have no model, so they go with the message before them. */
export const follows = (b) => { if (b[0] !== 0xf0 || b[1] !== 0x50) return false; const mark = b.length === 5 || b[2] === CMD.more; if (!mark) mine = isOwn(b); return mine && isOwn(b); };
export const isEnd = (b) => b[1] === 0x50 && b[2] === CMD.done && b.length === 5;
export const isNo = (b) => b[0] === 0xf0 && b[1] === 0x50 && b[2] === CMD.no && b.length === 5;
const bytesOf = (n) => { const o = new Uint8Array(n.length >> 1); for (let i = 0; i < o.length; i++) o[i] = (n[2 * i] << 4) | (n[2 * i + 1] & 15); return o; };
/** The system dump comes as two blocks (32 and 2400 bytes): both as one, or null. */
export function systemOf(blocks) {
  const d = new Uint8Array(DUMP); let n = 0; for (const b of blocks ?? []) if (b.addr >= AT.system && b.addr - AT.system + b.size <= DUMP) { d.set(b.data, b.addr - AT.system); n += b.size; }
  return n === DUMP ? d : null;
}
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
    if (m.cmd === CMD.bulk) { now = { addr: m.addr, size: m.size, data: new Uint8Array(m.size), at: 0 }; out.push(now); } else if (m.cmd !== CMD.more || !now) continue;
    if (now.at + m.data.length <= now.size) { now.data.set(m.data, now.at); now.at += m.data.length; } else now.at = Infinity;
    if (!m.more) now = null;
  }
  return out.filter((b) => b.at === b.size).map(({ addr, size, data }) => ({ addr, size, data }));
}
const HELLO = Uint8Array.of(0xf0, 0x50, CMD.hello, 4, 1, 0x11, 0xf7), BUFFER = 5632;
/** Blocks as the unit sends them: its buffer of 5632 bytes, 120 bytes in the first message of a block and up to 125 in the next ones. */
export function bulkMessages(blocks) {
  const out = [HELLO];
  for (const { addr, data } of blocks) {
    for (let i = 0; i < data.length;) {
      const n = Math.min(i ? 125 : 120, BUFFER - (i % BUFFER), data.length - i), part = data.subarray(i, i + n), more = i + n < data.length ? 1 : 0;
      out.push(i ? close([0x50, CMD.more, ...nibbles(part), more]) : message(CMD.bulk, addr, data.length, part, more)); i += n;
    }
  }
  return [...out, Uint8Array.of(0xf0, 0x50, CMD.end, 0x7e, 0xf7), Uint8Array.of(0xf0, 0x50, CMD.done, 0x7e, 0xf7)];
}

// ------------------------------------------------------------------ sounds by number: [program, bank, variation]
const places = (s) => s.split(' ').map((t) => (t === '-' ? null : [Number(t.split('.')[0]), 0, 16 * Number(t.split('.')[1] ?? 0)]));
const run = (n, b, v) => Array.from({ length: n }, (_, i) => [i, b, v]);
const R1 = '0 2.4 3.2 1.1 3 0.2 0.4 1.3 5 5.2 4.2 4.4 6 4 6.3 116.1 16 17 115 9 8 10 11 12 15 15.1 14 14.2 13 113 11.1 9.2 33 35 32 127.1 127.2 126 7 7.2 20 20.1 21 27.4 22 23 25.2 26.7 25 24 26 28 26.1 28.2 29 29.3 30 30.4 27.2 27.1 26.2 31.1 31.3 31 '
  + '100.3 100 100.4 101 102 98.1 100.2 99 103 103.1 96 96.1 96.2 97.2 97 98 104.3 104 104.4 104.2 105 109 109.2 110 93.7 93.6 88 89 93 91 90 92.2 84 85 87.2 86.2 80 81 82 80.1 43 43.1 40 40.1 40.4 40.3 40.2 40.6 42 47 41 41.1 41.2 46.1 42.1 45 46 46.4 40.7 47.3 47.2 42.3 46.5 46.6';
const R2 = '56 56.3 56.1 56.2 60 63.3 62.4 63.4 48 48.4 48.1 48.2 50 50.1 51 49.1 52 53 52.3 54 54.1 54.4 55 55.1 76 77 77.1 78.3 78.1 79 79.1 78.2 68 68.2 69 66 67 70 83 83.1 64 65 65.1 64.1 75.5 72 72.3 74 74.1 72.2 111 75 75.1 73.2 73.1 73 37 36 39 39.1 38 14.3 14.7 38.1 117 118.1 94 106.1 117.2 '
  + '27.3 115.6 117.5 116.6 121.5 106.5 60.4 118.2 119 46.2 61.4 60.5 32.4 11.5 14.6 117.6 117.7 118.3 118.4 107.1 62.5 107 107.2 106.2 120.1 120 21.3 116.3 116.2 108.2 108.3 62.2 107.3 106.3 107.5 102.2 61.6 61.7 106.4 121.3 119.1 106 106.6 122 122.1 123.3 122.2 124 122.3 123.4 39.4 124.1 124.2 124.3 125.2 123 123.1 125.3 123.2';
/** Banks as the unit names them. E1 and M1 to M3 are on a card or board that the unit may not have. */
export const BANKS = [
  ['U1', 'U1: user sounds', run(128, 0, 0x80)], ['U2', 'U2: user sounds', run(128, 0, 0x90)], ['R1', 'R1: ROM sounds', places(R1)], ['R2', 'R2: ROM sounds', places(R2)],
  ['E1', 'E1: expansion', run(128, 1, 0)], ['M1', 'M1: expansion', run(128, 1, 0x80)], ['M2', 'M2: expansion', run(128, 1, 0x90)], ['M3', 'M3: expansion', run(128, 1, 0xa0)],
];
export const KITS = [...[32, 40, 33, 0, 8, 9, 16, 10, 26, 27, 25, 24, 29, 30, 112, 120].map((n, i) => [`RD1-${String(i + 1).padStart(3, '0')}`, [n, 2, 0]]), ['UD1', [0, 2, 0x80]], ['UD2', [0, 2, 0x90]], ['ED1', [0, 3, 0]]];
export const placeText = (b, i) => `${b}-${String(i + 1).padStart(3, '0')}`;
/** Every sound and kit as a choice of a part: code (program + 256 x bank and variation) and its place. */
export const codeOf = ([p, b, v]) => p | (((b << 4) | (v >> 4)) << 8);
export const placeOf = (code) => [code & 255, code >> 12, (code >> 4) & 0xf0];
export const PLACES = [...BANKS.flatMap(([b, , list]) => list.flatMap((x, i) => (x ? [[codeOf(x), placeText(b, i)]] : []))), ...KITS.map(([n, x]) => [codeOf(x), n])];
/** The user memory: four blocks of 64 KB, each with 64 sounds and one drum kit. */
export const USER = { size: 262144, sector: 65536, first: 0x90, each: 64, kit: 0xb2d0, kitSize: KIT + NOTES * NOTE };
export const userSoundAt = (n) => (n >> 6) * USER.sector + USER.first + (n & 63) * SIZE;
export const combiAt = (n) => n * COMBI;
export const nameOf = (d, at = 0, n = 16) => Array.from(d.subarray(at, at + n), (c) => (c > 31 && c < 128 ? String.fromCharCode(c) : ' ')).join('').trim();
export const putName = (d, text, at = 0, n = 16) => { for (let i = 0; i < n; i++) d[at + i] = text.charCodeAt(i) || 32; return d; };
