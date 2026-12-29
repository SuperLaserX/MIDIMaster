// Zoom RFX-2000: its 48 effects and what the four EDIT controls do in each (manual p. 14-22).
// An EDIT control: 'name lowest highest'. The first one always has the settings 1 to 11.
export const BANKS = ['REVERB', 'DELAY', 'EFFECTS', 'SFX', 'RE-MIX', 'MIXDOWN'];
const REV = ['Character', 'Reverb time 1 30', 'EQ low -12 +12', 'EQ high -12 +12'], MASTER = ['Reverb character', 'Reverb time 1 30', 'Reverb mix 0 99', 'Intensity 0 15'], FILTER = ['Resonance', 'Frequency 1 30', 'LFO rate* 1 50', 'LFO depth 0 30'];
const DLYREV = ['Reverb mix', 'Reverb time 1 30', 'Delay time x10 ms 1 75', 'Delay feedback 0 30'], FLGREV = ['Reverb mix', 'Reverb time 1 30', 'Flanger rate* 1 50', 'Flanger feedback 0 30'], GATE = ['Threshold', ...REV.slice(1)];
/** [name, kind in the shared model, the four EDIT controls]; * marks what the TAP key sets. */
export const EFFECTS = [
  ...['Hall', 'Room', 'Plate', 'Vocal', 'Ambience', 'Percussion', 'Ensemble', 'Power'].map((n) => [n, 'reverb', REV]),
  ['Stereo delay', 'delay', ['High damp', 'Time x100 ms* 0 14', 'Time x1 ms* 0 99', 'Feedback -15 +15']], ['Mono delay', 'delay', ['High damp', 'Time x100 ms* 0 29', 'Time x1 ms* 0 99', 'Feedback 0 30']], ['Auto panning delay', 'delay', ['Depth', 'Rate* 1 50', 'Time x10 ms 1 99', 'Feedback 0 30']],
  ['Rhythmic delay', 'delay', ['Beat', 'BPM x10* 4 25', 'BPM x1* 0 9', 'Feedback 0 30']], ['Chorus + delay', 'delay', ['Chorus mix', 'Chorus depth 1 30', 'Delay time x10 ms 1 75', 'Delay feedback 0 30']], ['Delay + flanger', 'delay', ['Flanger feedback', 'Flanger rate* 1 50', 'Delay time x10 ms 1 75', 'Delay feedback 0 30']],
  ['Delay + reverb', 'delay', DLYREV], ['Delay / reverb', 'delay', DLYREV],
  ['Pitch shifter', 'pitch', ['Tone', 'Pitch 0 24', 'Fine -10 +10', 'Shift down up']], ['Chorus', 'modulation', ['Tone', 'Depth 1 30', 'Rate 1 50', 'Pre delay 1 30']], ['Flanger', 'modulation', ['Feedback', 'Depth 0 30', 'Rate* 1 50', 'Manual 1 30']], ['Phaser', 'modulation', ['Stage', 'Depth 1 30', 'Rate* 1 50', 'Feedback 0 30']],
  ['Tremolo - pan', 'modulation', ['Width', 'Depth 1 10', 'Rate* 1 50', 'Clip 0 10']], ['Chorus + reverb', 'modulation', ['Reverb mix', 'Reverb time 1 30', 'Chorus depth 1 30', 'Chorus mix 0 99']], ['Flanger + reverb', 'modulation', FLGREV], ['Flanger / reverb', 'modulation', FLGREV],
  ['Vocoder', 'special', ['Band / attack', 'Chorus mix 0 10', 'Distortion 0 10', 'Sensitivity 1 30']], ['Ring modulator', 'special', ['Delay mode', 'Frequency 1 50', 'EQ low -12 +12', 'EQ high -12 +12']], ['Time trip', 'special', ['Depth', 'Sensitivity 1 50', 'Feedback 0 30', 'Feedback polarity -1 1']],
  ['Pitch delay', 'pitch', ['Feedback', 'Delay time x10 ms 1 75', 'Pitch 0 30', 'Pitch goal -12 +12']], ['Rotary', 'modulation', ['Drive', 'Speed 1 1 50', 'Speed 2* 1 50', 'Speed select S1 S2']], ['Dimension reverb', 'reverb', REV], ['Gate reverb', 'reverb', GATE], ['Reverse reverb', 'reverb', GATE],
  ['Lo-Fi', 'special', ['Character', 'Color 1 10', 'Distortion 1 10', 'Tone 1 20']], ['Isolator', 'filter', ['Character', 'Low mix 0 99', 'Mid mix 0 99', 'High mix 0 99']], ['Comb filter', 'filter', ['Response', 'Range 1 40', 'Frequency 1 30', 'Feedback 0 30']], ['Step cry', 'filter', ['Wave balance', 'Depth 1 30', 'Step rate* 1 50', 'Resonance 1 10']],
  ['Resonance', 'filter', ['Resonance', 'Sensitivity 1 30', 'LFO rate* 1 50', 'LFO depth 0 30']], ['Low pass filter', 'filter', FILTER], ['Band pass filter', 'filter', FILTER], ['High pass filter', 'filter', FILTER],
  ['Final master', 'compressor', ['Character', 'Low mix 0 50', 'Mid mix 0 50', 'High mix 0 50']], ['Power boost', 'compressor', MASTER], ['Wide image', 'compressor', MASTER], ['Boost EQ', 'compressor', MASTER], ['Vocal presence', 'compressor', MASTER],
  ['Compressor / limiter', 'compressor', ['Character', 'Threshold 1 16', 'EQ low -12 +12', 'EQ high -12 +12']], ['Mic simulator', 'compressor', ['Character', 'Threshold 1 16', 'EQ low -12 +12', 'EQ high -12 +12']], ['Cabinet simulator', 'compressor', ['Character', 'Presence 1 16', 'EQ low -12 +12', 'EQ high -12 +12']],
];
const t = (s) => s.split('|');
/** What the 11 settings of EDIT 1 are, where the manual names them: effect number -> 11 names. */
export const CHARACTERS = {
  0: t('Large Hall|Bright Hall|Recital Hall|Municipal|Wood Hall|Cathedral|Medconcert|Strings Hall|Castle Hall|Small Hall|Gymnasium'), 1: t('Tile Chamber|Warm Room|Big Wooden|Meeting Room|Large Club|GtrSpace|Strings Room|Small Chamber|Glass Room|Rehearsal Space|Garage'),
  2: t('Large Plate|Bright Plate|Dark Plate|Clear Plate|Short Plate|Slap Plate|Lo-Pass Plate|Hi-Pass Plate|Rich Plate|Endless Plate|Tunnel'), 3: t('Female Rock|Male Ballad|Chorus|Female Folk|Hi Male Rock|Narration|Chanting|Slapback|Enhancer|LushVerb|EchoVerb'),
  4: t('Rock Mix|Jazz Band|Reggae Mix|Keyboard|Hip Hop|Film Score|Electronic Mix|New Age|Strings Quartet|Choral Mix|Percussion Mix'), 5: t('Rock Kit/1|LatinPerc|Jazz Drums|Tom|Shaker|Reggae Drums|Rock Kit/2|MalletPerc|Slap|Afro Drums|Bells'),
  6: t('Strings|Brass|Piano|Winds|Synth/1|Solo Strings|Jazz Organ|Chorus|Solo Winds|Church Organ|Synth/2'), 7: t('Kick/1|Kick/2|Snare/1|Snare/2|Toms/1|Toms/2|Hand Perc|DistGtr/1|DistGtr/2|Vocal/1|Vocal/2'),
  11: t('1/32|1/16 triplet|1/16|1/8 triplet|Dotted 1/16|1/8|1/4 triplet|Dotted 1/8|1/4|Dotted 1/4|1/2'), 19: t('Normal phase 1|Normal phase 2|Normal phase 3|Normal phase 4|Normal phase 5|4 stages, reversed|6 stages, reversed|8 stages, reversed|10 stages, reversed|12 stages, reversed|16 stages, reversed'),
  29: t('Super Wide|StereoMono|LeftRight|RightLeft|Big Delay|MonoStereo|StereoMids|Huge Bass|Ping-Pong|Bass/Treble|Millennium'),
  45: t('Compressor 1|Compressor 2|Compressor 3|Compressor 4|Compressor 5|Compressor 6|Limiter 7|Limiter 8|Limiter 9|Limiter 10|Limiter 11'), 46: t('Vocal 1|Vocal 2|Vocal 3|Vocal 4|Vocal 5|Vocal 6|Instrument 7|Instrument 8|Instrument 9|Instrument 10|Instrument 11'), 47: t('Combo 1|Combo 2|Combo 3|Combo 4|Combo 5|Combo 6|Stack 7|Stack 8|Stack 9|Stack 10|Stack 11'),
};
