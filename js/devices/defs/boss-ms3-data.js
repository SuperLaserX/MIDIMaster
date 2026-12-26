// Boss MS-3 (OS 1.21): parameters, value texts and control targets, read from the unit's own tables.
// Written by tools/boss/gt100/gen_ms3.py: do not edit.
// The form is explained in boss-gtx-params.js; the texts in boss-gt100-data.js.

export const LISTS = [
  "0|2|4|6|8|10|12|14|16|18|20|22|24|26|28|30|32|34|36|38|40|42|44|46|48|50|52|54|56|58|60|62|64|66|68|70|72|74|76|78|80|82|84|86|88|90|92|94|96|98|100|102|104|106|108|110|112|114|116|118|120|122|124|126|128|130|132|134|136|138|140|142|144|146|148|150|152|154|156|158|160|162|164|166|168|170|172|174|176|178|180|182|184|186|188|190|192|194|196|198|200",
  "{+-20~20}dB",
  "20.0Hz|25.0Hz|31.5Hz|40.0Hz|50.0Hz|63.0Hz|80.0Hz|100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz|5.00kHz|6.30kHz|8.00kHz|10.0kHz",
  "0.5|1|2|4|8|16",
  "C (Am)|Db (Bbm)|D (Bm)|Eb (Cm)|E (C#m)|F (Dm)|F# (D#m)|G (Em)|Ab (Fm)|A (F#m)|Bb (Gm)|B (G#m)",
  "OFF|ON",
  "L|R|L+R|STEREO",
  "OFF|BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16|{40~250} BPM",
  "COMPRESSOR|LIMITER|T.WAH|BASS T.WAH|AUTO WAH|WAH|BASS WAH|OD/DS|BASS OD/DS|GRAPHIC EQ|PARAMETRIC EQ|AC. GUITAR SIM|DEFRETTER|SITAR SIM|SLOW GEAR|BASS SLOW GEAR|OCTAVE|BASS OCTAVE|PITCH SHIFTER|BASS PITCH SHIFTER|HARMONIST|BASS HARMONIST|OVERTONE|PEDAL BEND|BASS PEDAL BEND|SOUND HOLD|S-BEND|BASS S-BEND|WARP|FEEDBACKER|SUB DELAY",
  "CHORUS|2X2 CHORUS|PHASER|FLANGER|BASS FLANGER|TREMOLO|PAN|ROTARY|UNI-V|SLICER|VIBRATO|RING MOD",
  "BOSS|HI-BAND|LIGHT|D-COMP|ORANGE|FAT|MILD|STEREO",
  "{+-50~50}",
  "BOSS|RACK 160D|VTG RACK U",
  "1:1|1.2:1|1.4:1|1.6:1|1.8:1|2:1|2.3:1|2.6:1|3:1|3.5:1|4:1|5:1|6:1|8:1|10:1|12:1|20:1|INF:1",
  "LPF|BPF",
  "DOWN|UP",
  "{0~100}|BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16",
  "CRY WAH|VO WAH|FAT WAH|LIGHT WAH|7STRING WAH|RESO WAH",
  "CRY WAH|VO WAH|FAT WAH|LIGHT WAH|BASS WAH|RESO WAH",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|CRUNCH|NATURAL OD|WARM OD|FAT DS|LEAD DS|METAL DS|OCTAVE FUZZ|BLUES OD|OD-1|T-SCREAM|TURBO OD|DIST|RAT|GUV DS|DST+|METAL ZONE|'60S FUZZ|MUFF FUZZ",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|BASS OD|BASS DST|BASS MUFF",
  "FLAT|20.0Hz|25.0Hz|31.5Hz|40.0Hz|50.0Hz|63.0Hz|80.0Hz|100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz",
  "630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz|5.00kHz|6.30kHz|8.00kHz|10.0kHz|12.5kHz|FLAT",
  "1VOICE|2MONO|2STEREO",
  "FAST|MEDIUM|SLOW|MONO",
  "{+-24~24}",
  "{0~300}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "-2oct|{+-14~-9}th|-1oct|{+-7~-4}th|-3rd|-2nd|UNISON|+2nd|+3rd|{+4~7}th|+1oct|{+9~14}th|+2oct",
  "-3oct|-2oct|-1oct|{+1~4}oct",
  "MONO|PAN",
  "{1~1000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "{0~100}%",
  "MONO|STEREO1|STEREO2",
  "0.0ms|0.5ms|1.0ms|1.5ms|2.0ms|2.5ms|3.0ms|3.5ms|4.0ms|4.5ms|5.0ms|5.5ms|6.0ms|6.5ms|7.0ms|7.5ms|8.0ms|8.5ms|9.0ms|9.5ms|10.0ms|10.5ms|11.0ms|11.5ms|12.0ms|12.5ms|13.0ms|13.5ms|14.0ms|14.5ms|15.0ms|15.5ms|16.0ms|16.5ms|17.0ms|17.5ms|18.0ms|18.5ms|19.0ms|19.5ms|20.0ms|20.5ms|21.0ms|21.5ms|22.0ms|22.5ms|23.0ms|23.5ms|24.0ms|24.5ms|25.0ms|25.5ms|26.0ms|26.5ms|27.0ms|27.5ms|28.0ms|28.5ms|29.0ms|29.5ms|30.0ms|30.5ms|31.0ms|31.5ms|32.0ms|32.5ms|33.0ms|33.5ms|34.0ms|34.5ms|35.0ms|35.5ms|36.0ms|36.5ms|37.0ms|37.5ms|38.0ms|38.5ms|39.0ms|39.5ms|40.0ms",
  "100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz",
  "4STAGE|8STAGE|12STAGE|BiPHASE",
  "OFF|{0~100}|BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16",
  "FLAT|55Hz|110Hz|165Hz|200Hz|280Hz|340Hz|400Hz|500Hz|630Hz|800Hz",
  "AUTO|MANUAL",
  "L100|L98|L96|L94|L92|L90|L88|L86|L84|L82|L80|L78|L76|L74|L72|L70|L68|L66|L64|L62|L60|L58|L56|L54|L52|L50|L48|L46|L44|L42|L40|L38|L36|L34|L32|L30|L28|L26|L24|L22|L20|L18|L16|L14|L12|L10|L8|L6|L4|LOOP2|CENTER|R2|R4|R6|R8|R10|R12|R14|R16|R18|R20|R22|R24|R26|R28|R30|R32|R34|R36|R38|R40|R42|R44|R46|R48|R50|R52|R54|R56|R58|R60|R62|R64|R66|R68|R70|R72|R74|R76|R78|R80|R82|R84|R86|R88|R90|R92|R94|R96|R98|R100",
  "100:0|100:2|100:4|100:6|100:8|100:10|100:12|100:14|100:16|100:18|100:20|100:22|100:24|100:26|100:28|100:30|100:32|100:34|100:36|100:38|100:40|100:42|100:44|100:46|100:48|100:50|100:52|100:54|100:56|100:58|100:60|100:62|100:64|100:66|100:68|100:70|100:72|100:74|100:76|100:78|100:80|100:82|100:84|100:86|100:88|100:90|100:92|100:94|100:96|100:98|100:100|98:100|96:100|94:100|92:100|90:100|88:100|86:100|84:100|82:100|80:100|78:100|76:100|74:100|72:100|70:100|68:100|66:100|64:100|62:100|60:100|58:100|56:100|54:100|52:100|50:100|48:100|46:100|44:100|42:100|40:100|38:100|36:100|34:100|32:100|30:100|28:100|26:100|24:100|22:100|20:100|18:100|16:100|14:100|12:100|10:100|8:100|6:100|4:100|2:100|0:100",
  "SLOW|FAST",
  "P1|P2|P3|P4|P5|P6|P7|P8|P9|P10|P11|P12|P13|P14|P15|P16|P17|P18|P19|P20",
  "NORMAL|INTELLIGENT",
  "SINGLE|PAN|STEREO|DUAL-S|DUAL-P|DUAL-L/R|REVERSE|ANALOG|TAPE|MOD|TERA ECHO",
  "{1~2000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.|BPM 1/1",
  "{1~1000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.|BPM 1/1",
  "AMBIENCE|ROOM|HALL1|HALL2|PLATE|SPRING|MOD|DELAY",
  "0.1s|0.2s|0.3s|0.4s|0.5s|0.6s|0.7s|0.8s|0.9s|1.0s|1.1s|1.2s|1.3s|1.4s|1.5s|1.6s|1.7s|1.8s|1.9s|2.0s|2.1s|2.2s|2.3s|2.4s|2.5s|2.6s|2.7s|2.8s|2.9s|3.0s|3.1s|3.2s|3.3s|3.4s|3.5s|3.6s|3.7s|3.8s|3.9s|4.0s|4.1s|4.2s|4.3s|4.4s|4.5s|4.6s|4.7s|4.8s|4.9s|5.0s|5.1s|5.2s|5.3s|5.4s|5.5s|5.6s|5.7s|5.8s|5.9s|6.0s|6.1s|6.2s|6.3s|6.4s|6.5s|6.6s|6.7s|6.8s|6.9s|7.0s|7.1s|7.2s|7.3s|7.4s|7.5s|7.6s|7.7s|7.8s|7.9s|8.0s|8.1s|8.2s|8.3s|8.4s|8.5s|8.6s|8.7s|8.8s|8.9s|9.0s|9.1s|9.2s|9.3s|9.4s|9.5s|9.6s|9.7s|9.8s|9.9s|10.0s",
  "{0~500}ms",
  "{1~650}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "SLOW1|SLOW2|NORMAL|FAST",
  "INPUT|NS INPUT|FV OUT",
  "OFF|FX1|FX2|MOD1|MOD2|LOOP1|LOOP2|LOOP3|DELAY|REVERB|BPM TAP|DELAY TAP|FX1 SOLO/TRIGGER|FX2 SOLO/TRIGGER|MASTER SOLO|CTL OUT1|CTL OUT2|TUNER|LED",
  "ON->OFF|OFF->ON",
  "MOMENT|TOGGLE",
  "OFF|FX1|FX2|MOD1|MOD2|LOOP1|LOOP2|LOOP3|DELAY|REVERB|BPM TAP|DELAY TAP|FX1 SOLO/TRIGGER|FX2 SOLO/TRIGGER|MASTER SOLO|CTL OUT1|CTL OUT2|TUNER|M/M|M/M + TUNER|TUNER + M/M",
  "OFF|FX1|FX2|MOD1|MOD2|LOOP1|LOOP2|LOOP3|DELAY|REVERB|BPM TAP|DELAY TAP|FX1 SOLO/TRIGGER|FX2 SOLO/TRIGGER|MASTER SOLO|CTL OUT1|CTL OUT2|TUNER",
  "OFF|FX1|FX2|MOD1|MOD2|LOOP1|LOOP2|LOOP3|DELAY|REVERB|BPM TAP|DELAY TAP|FX1 SOLO/TRIGGER|FX2 SOLO/TRIGGER|MASTER SOLO|CTL OUT1|CTL OUT2|TUNER|M/M|M/M + TUNER|TUNER + M/M|BANK+|BANK-|PATCH+|PATCH-",
  "OFF|FOOT VOLUME|FX1 WAH/PEDAL BEND|FX2 WAH/PEDAL BEND|FX1 WAH/PEDAL BEND + FOOT VOLUME|FX2 WAH/PEDAL BEND + FOOT VOLUME",
  "OFF|{1~16}",
  "OFF|{0~127}",
  "OFF|{1~128}",
  "ON/OFF|TYPE|TYPE|SUSTAIN|LEVEL|ATTACK|TONE|TYPE|THRESHOLD|LEVEL|RATIO|ATTACK|RELEASE|SENS|PEAK|E.LEVEL|MODE|POLARITY|FREQ|D.LEVEL|SENS|PEAK|E.LEVEL|MODE|POLARITY|FREQ|D.LEVEL|MODE|PEAK|E.LEVEL|RATE|DEPTH|FREQ|D.LEVEL|TYPE|D.LEVEL|E.LEVEL|PD.POS|PD.MIN|PD.MAX|TYPE|D.LEVEL|E.LEVEL|PD.POS|PD.MIN|PD.MAX|TYPE|DRIVE|E.LEVEL|TONE|BOTTOM|D.LEVEL|SOLO SW|SOLO LVL|TYPE|DRIVE|E.LEVEL|TONE|BOTTOM|D.LEVEL|SOLO SW|SOLO LVL|31Hz|62Hz|125Hz|250Hz|500Hz|1kHz|2kHz|4kHz|8kHz|16kHz|LEVEL|LOW GAIN|LM FREQ|LM Q|LM GAIN|HM FREQ|HM Q|HM GAIN|HIGH GAIN|LOW CUT|HIGH CUT|LEVEL|BODY|LOW|HIGH|LEVEL|SENS|DEPTH|E.LEVEL|TONE|ATTACK|RESONANCE|D.LEVEL|SENS|DEPTH|E.LEVEL|TONE|RESONANCE|BUZZ|D.LEVEL|SENS|RISE TIME|LEVEL|SENS|RISE TIME|LEVEL|-2 OCT|-1 OCT|D.LEVEL|-2 OCT|-1 OCT|D.LEVEL|VOICE|1:MODE|1:PITCH|1:FINE|1:P-DLY|1:F-BAK|1:E.LEVEL|2:MODE|2:PITCH|2:FINE|2:P-DLY|2:E.LEVEL|D.LEVEL|VOICE|1:MODE|1:PITCH|1:FINE|1:P-DLY|1:F-BAK|1:E.LEVEL|2:MODE|2:PITCH|2:FINE|2:P-DLY|2:E.LEVEL|D.LEVEL|VOICE|1:HARM|1:P-DLY|1:F-BAK|1:E.LEVEL|2:HARM|2:P-DLY|2:E.LEVEL|D.LEVEL|VOICE|1:HARM|1:P-DLY|1:F-BAK|1:E.LEVEL|2:HARM|2:P-DLY|2:E.LEVEL|D.LEVEL|LOWER|UPPER|D.LEVEL|DETUNE|TONE|PITCH|E.LEVEL|PD.POS|D.LEVEL|PITCH|E.LEVEL|PD.POS|D.LEVEL|TRIGGER|RISE TIME|E.LEVEL|TRIGGER|PITCH|RISE TIME|FALL TIME|TRIGGER|PITCH|RISE TIME|FALL TIME|TRIGGER|LEVEL|RISE TIME|FALL TIME|TRIGGER|DEPTH|TYPE|TIME|FEEDBACK|HIGH CUT|E.LEVEL|D.LEVEL|TAP TIME|ON/OFF|TYPE|TYPE|SUSTAIN|LEVEL|ATTACK|TONE|TYPE|THRESHOLD|LEVEL|RATIO|ATTACK|RELEASE|SENS|PEAK|E.LEVEL|MODE|POLARITY|FREQ|D.LEVEL|SENS|PEAK|E.LEVEL|MODE|POLARITY|FREQ|D.LEVEL|MODE|PEAK|E.LEVEL|RATE|DEPTH|FREQ|D.LEVEL|TYPE|D.LEVEL|E.LEVEL|PD.POS|PD.MIN|PD.MAX|TYPE|D.LEVEL|E.LEVEL|PD.POS|PD.MIN|PD.MAX|TYPE|DRIVE|E.LEVEL|TONE|BOTTOM|D.LEVEL|SOLO SW|SOLO LVL|TYPE|DRIVE|E.LEVEL|TONE|BOTTOM|D.LEVEL|SOLO SW|SOLO LVL|31Hz|62Hz|125Hz|250Hz|500Hz|1kHz|2kHz|4kHz|8kHz|16kHz|LEVEL|LOW GAIN|LM FREQ|LM Q|LM GAIN|HM FREQ|HM Q|HM GAIN|LOW CUT|HIGH CUT|HIGH GAIN|LEVEL|BODY|LOW|HIGH|LEVEL|SENS|DEPTH|E.LEVEL|TONE|ATTACK|RESONANCE|D.LEVEL|SENS|DEPTH|E.LEVEL|TONE|RESONANCE|BUZZ|D.LEVEL|SENS|RISE TIME|LEVEL|SENS|RISE TIME|LEVEL|-2 OCT|-1 OCT|D.LEVEL|-2 OCT|-1 OCT|D.LEVEL|VOICE|1:MODE|1:PITCH|1:FINE|1:P-DLY|1:E.LEVEL|2:MODE|2:PITCH|2:FINE|2:P-DLY|2:E.LEVEL|1:F-BAK|D.LEVEL|VOICE|1:MODE|1:PITCH|1:FINE|1:P-DLY|1:E.LEVEL|2:MODE|2:PITCH|2:FINE|2:P-DLY|2:E.LEVEL|1:F-BAK|D.LEVEL|VOICE|1:HARM|1:P-DLY|1:F-BAK|1:E.LEVEL|2:HARM|2:P-DLY|2:E.LEVEL|D.LEVEL|VOICE|1:HARM|1:P-DLY|1:F-BAK|1:E.LEVEL|2:HARM|2:P-DLY|2:E.LEVEL|D.LEVEL|LOWER|UPPER|D.LEVEL|DETUNE|TONE|PITCH|E.LEVEL|PD.POS|D.LEVEL|PITCH|E.LEVEL|PD.POS|D.LEVEL|TRIGGER|RISE TIME|E.LEVEL|TRIGGER|PITCH|RISE TIME|FALL TIME|TRIGGER|PITCH|RISE TIME|FALL TIME|TRIGGER|LEVEL|RISE TIME|FALL TIME|TRIGGER|DEPTH|TYPE|TIME|FEEDBACK|HIGH CUT|E.LEVEL|D.LEVEL|TAP TIME|ON/OFF|TYPE|MODE|RATE|DEPTH|E.LEVEL|PRE.DLY|LOW CUT|HIGH CUT|D.LEVEL|LOW RATE|LOW DPT.|LOW P-DLY|HIGH RATE|HIGH DPT.|HIGH P-DLY|LOW LEVEL|HIGH LEVEL|XOVER|D.LEVEL|TYPE|RATE|DEPTH|RESONANCE|MANUAL|STEP RATE|E.LEVEL|D.LEVEL|RATE|DEPTH|RESONANCE|MANUAL|SEPARAT|LOW CUT|E.LEVEL|D.LEVEL|RATE|DEPTH|RESONANCE|MANUAL|SEPARAT|LOW CUT|E.LEVEL|D.LEVEL|RATE|DEPTH|LEVEL|WAVE|TYPE|RATE|DEPTH|WAVE|POS|LEVEL|SPEED|RATE SLOW|RATE FAST|DEPTH|RISE TIME|FALL TIME|B/H BAL|E.LEVEL|D.LEVEL|RATE|DEPTH|LEVEL|PATTERN|RATE|E.LEVEL|TRG.SNS|D.LEVEL|RATE|DEPTH|LEVEL|TRIGGER|RISE TIME|MODE|FREQ|E.LEVEL|D.LEVEL|ON/OFF|TYPE|MODE|RATE|DEPTH|E.LEVEL|PRE.DLY|LOW CUT|HIGH CUT|D.LEVEL|LOW RATE|LOW DPT.|LOW P-DLY|HIGH RATE|HIGH DPT.|HIGH P-DLY|LOW LEVEL|HIGH LEVEL|XOVER|D.LEVEL|TYPE|RATE|DEPTH|RESONANCE|MANUAL|STEP RATE|E.LEVEL|D.LEVEL|RATE|DEPTH|RESONANCE|MANUAL|SEPARAT|LOW CUT|E.LEVEL|D.LEVEL|RATE|DEPTH|RESONANCE|MANUAL|SEPARAT|LOW CUT|E.LEVEL|D.LEVEL|RATE|DEPTH|LEVEL|WAVE|TYPE|RATE|DEPTH|WAVE|POS|LEVEL|SPEED|RATE SLOW|RATE FAST|DEPTH|RISE TIME|FALL TIME|B/H BAL|E.LEVEL|D.LEVEL|RATE|DEPTH|LEVEL|PATTERN|RATE|E.LEVEL|TRG.SNS|D.LEVEL|RATE|DEPTH|LEVEL|TRIGGER|RISE TIME|MODE|FREQ|E.LEVEL|D.LEVEL|ON/OFF|ON/OFF|ON/OFF|ON/OFF|TYPE|TIME|FEEDBACK|HIGH CUT|E.LEVEL|D.LEVEL|TAP TIME|1:TIME|1:F-BAK|1:HiCUT|1:E.LEVEL|2:TIME|2:F-BAK|2:HiCUT|2:E.LEVEL|MOD RATE|MOD DEPTH|MODE|TIME|FEEDBACK|E.LEVEL|TONE|D.LEVEL|HOLD|ON/OFF|TYPE|TIME|PRE.DLY|LOW CUT|HIGH CUT|DENSITY|E.LEVEL|D.LEVEL|SPRING|DLY TIME|DLY FB|DLY HI CUT|DLY E.LEVEL|DLY D.LEVEL|CURVE|MIN|MAX|LEVEL|ON/OFF|THRESHOLD|RELEASE|DETECT|LOW GAIN|MID GAIN|HIGH GAIN|MID FREQ|MID Q|SOLO SW|SOLO LVL|PATCH LEVEL|BPM|KEY|OUTPUT SELECT|CTL OUT1|CTL OUT2|ON/OFF|BPM TAP|DELAY TAP|MIDI TRG",
  "NUM1|NUM2|NUM3|NUM4|M/M|CURNUM|EXP1|EXP2|CTL IN1|CTL IN2|CTL IN3|CTL IN4|INTERNAL PEDAL|WAVE PEDAL",
  "PATCH CHANGE|NUM1|NUM2|NUM3|NUM4|M/M|CURNUM|EXP1|EXP2|CTL IN1|CTL IN2|CTL IN3|CTL IN4",
  "LINEAR|SLOW|FAST",
  "SAW|TRI|SINE",
  "{1~16}",
  "PUSH|RELEASE",
  "WAIT|IMMEDIATE",
  "01|02|03|04|05|06|07|08|09|{10~50}",
  "OFF|BANK DOWN",
  "OFF|TUNER",
  "OFF|BANK UP",
  "PATCH|SYSTEM",
  "OFF|PATCH|BPM|KEY|PATCH LEVEL|MASTER EQ low gain|MASTER EQ mid gain|MASTER EQ mid freq|MASTER EQ mid Q|MASTER EQ high gain|MASTER SOLO|MASTER SOLO level|OUTPUT SELECT|CTL OUT1|CTL OUT2|GLOBAL EQ low gain|GLOBAL EQ mid gain|GLOBAL EQ mid freq|GLOBAL EQ mid Q|GLOBAL EQ high gain|GLOBAL EQ level|FOOT VOLUME level|BEAT LED|M/M",
  "{435~445}Hz",
  "MUTE|BYPASS|THRU",
  "LATCH|PULSE|INVERT|TAP2|TAP3|TAP4",
  "OFF|CC#1|CC#2|CC#3|CC#4|CC#5|CC#6|CC#7|CC#8|CC#9|CC#10|CC#11|CC#12|CC#13|CC#14|CC#15|CC#16|CC#17|CC#18|CC#19|CC#20|CC#21|CC#22|CC#23|CC#24|CC#25|CC#26|CC#27|CC#28|CC#29|CC#30|CC#31|CC#64|CC#65|CC#66|CC#67|CC#68|CC#69|CC#70|CC#71|CC#72|CC#73|CC#74|CC#75|CC#76|CC#77|CC#78|CC#79|CC#80|CC#81|CC#82|CC#83|CC#84|CC#85|CC#86|CC#87|CC#88|CC#89|CC#90|CC#91|CC#92|CC#93|CC#94|CC#95",
  "FIX|PROG",
];

// The patch: [key, section, group, when, parameters]
export const PATCH = [
  ["mst", "main", "Master", null, [
    [864,1,0,100,50,"Patch level",0], [865,1,0,40,20,"Low gain",1], [866,1,0,27,16,"Mid freq",2], [867,1,0,5,1,"Mid Q",3], [868,1,0,40,20,"Mid gain",1],
    [869,1,0,40,20,"High gain",1], [870,2,40,250,120,"BPM",null], [872,1,0,11,0,"Key",4], [1412,1,0,1,0,"Tempo hold",5],
  ]],
  ["solo", "main", "Master solo", null, [
    [1410,1,0,1,0,"On",5], [1411,1,0,100,50,"Solo level",0],
  ]],
  ["loop", "main", "Loops", null, [
    [32,1,0,1,0,"Loop 1",5], [33,1,0,1,0,"Loop 2",5], [34,1,0,1,0,"Loop 3",5],
  ]],
  ["out", "main", "Output", null, [
    [16,1,0,3,3,"Output select",6], [1413,1,0,1,0,"CTL OUT1",5], [1414,1,0,1,0,"CTL OUT2",5],
  ]],
  ["out", "main", "CTL OUT tap tempo", null, [
    [1447,2,0,224,0,"CTL OUT1 tempo",7], [1449,2,0,224,0,"CTL OUT2 tempo",7],
  ]],
  ["fx1", "fx1", "FX1", null, [
    [48,1,0,1,0,"On",5], [49,1,0,30,0,"Type",8],
  ]],
  ["fx2", "fx2", "FX2", null, [
    [297,1,0,1,0,"On",5], [298,1,0,30,30,"Type",8],
  ]],
  ["mod1", "mod1", "MOD1", null, [
    [560,1,0,1,0,"On",5], [561,1,0,11,2,"Type",9],
  ]],
  ["mod2", "mod2", "MOD2", null, [
    [670,1,0,1,0,"On",5], [671,1,0,11,0,"Type",9],
  ]],
  ["mod1_2x2_chorus", "mod1", "2X2 CHORUS", [[561,[1]]], [
    [1451,1,0,100,100,"Direct level",null],
  ]],
  ["mod2_2x2_chorus", "mod2", "2X2 CHORUS", [[671,[1]]], [
    [1452,1,0,100,100,"Direct level",null],
  ]],
  ["dly", "space", "Delay", null, [
    [784,1,0,1,0,"On",5], [785,1,0,10,0,"Type",44],
  ]],
  ["dly", "space", "Delay", [[785,[0,1,2,6,7,8,9]]], [
    [786,2,1,2013,400,"Delay time",45], [788,1,0,100,20,"Feedback",null], [789,1,0,14,14,"High cut",22], [790,1,0,120,50,"Effect level",null],
    [792,1,0,100,50,"Tap time",31,{"w":[[785,[1]]]}],
  ]],
  ["dly", "space", "Delay", [[785,[3,4,5]]], [
    [793,2,1,1013,100,"D1 time",46], [795,1,0,100,20,"D1 feedback",null], [796,1,0,14,14,"D1 high cut",22], [797,1,0,120,50,"D1 level",null],
    [798,2,1,1013,400,"D2 time",46], [800,1,0,100,20,"D2 feedback",null], [801,1,0,14,14,"D2 high cut",22], [802,1,0,120,50,"D2 level",null],
  ]],
  ["dly", "space", "Delay", [[785,[9]]], [
    [803,1,0,100,40,"Mod rate",null], [804,1,0,100,50,"Mod depth",null],
  ]],
  ["dly", "space", "Delay", [[785,[0,1,2,3,4,5,6,7,8,9]]], [
    [791,1,0,100,100,"Direct level",null],
  ]],
  ["te", "space", "Delay", [[785,[10]]], [
    [805,1,0,2,1,"Mode",32], [806,1,0,100,50,"Spread time",null], [807,1,0,100,50,"Feedback",null], [808,1,0,100,50,"Tone",11], [809,1,0,100,50,"Effect level",null],
    [810,1,0,100,100,"Direct level",null], [811,1,0,1,0,"Hold",5],
  ]],
  ["rev", "space", "Reverb", null, [
    [816,1,0,1,0,"On",5], [817,1,0,7,4,"Type",47],
  ]],
  ["rev", "space", "Reverb", [[817,[0,1,2,3,4,5,6]]], [
    [818,1,0,99,24,"Reverb time",48], [819,2,0,500,0,"Pre delay",49], [821,1,0,17,10,"Low cut",21], [822,1,0,14,8,"High cut",22], [823,1,0,10,8,"Density",null],
    [824,1,0,100,35,"Effect level",null], [825,1,0,100,100,"Direct level",null], [826,1,0,100,50,"Spring sens",null,{"w":[[817,[5]]]}],
  ]],
  ["rdl", "space", "Reverb", [[817,[7]]], [
    [827,2,1,657,400,"Delay time",50], [829,1,0,100,20,"Feedback",null], [830,1,0,14,14,"High cut",22], [831,1,0,120,50,"Effect level",null],
    [832,1,0,100,100,"Direct level",null],
  ]],
  ["fv", "space", "Foot volume", null, [
    [848,1,0,3,2,"Curve",51], [849,1,0,100,0,"Volume min",null], [850,1,0,100,100,"Volume max",null], [851,1,0,100,100,"Level",null],
  ]],
  ["ns1", "space", "Noise suppressor", null, [
    [854,1,0,1,0,"On",5], [855,1,0,100,30,"Threshold",null], [856,1,0,100,30,"Release",null], [857,1,0,2,0,"Detect",52],
  ]],
  ["num1", "switches", "Switch 1", null, [
    [928,1,0,18,1,"Function",53], [930,1,0,1,1,"Action",54,{"opposite":929}], [931,1,0,1,1,"Mode",55],
  ]],
  ["num2", "switches", "Switch 2", null, [
    [944,1,0,18,2,"Function",53], [946,1,0,1,1,"Action",54,{"opposite":945}], [947,1,0,1,1,"Mode",55],
  ]],
  ["num3", "switches", "Switch 3", null, [
    [960,1,0,18,4,"Function",53], [962,1,0,1,1,"Action",54,{"opposite":961}], [963,1,0,1,1,"Mode",55],
  ]],
  ["num4", "switches", "Switch 4", null, [
    [976,1,0,18,8,"Function",53], [978,1,0,1,1,"Action",54,{"opposite":977}], [979,1,0,1,1,"Mode",55],
  ]],
  ["mm", "switches", "M/M switch", null, [
    [912,1,0,20,19,"Function",56], [914,1,0,1,1,"Action",54,{"opposite":913}], [915,1,0,1,1,"Mode",55],
  ]],
  ["cur", "switches", "Switch of the current number", null, [
    [896,1,0,17,0,"Function",57], [898,1,0,1,1,"Action",54,{"opposite":897}], [899,1,0,1,1,"Mode",55],
  ]],
  ["cin1", "switches", "CTL IN1", null, [
    [992,1,0,24,0,"Function",58], [994,1,0,1,1,"Action",54,{"opposite":993}], [995,1,0,1,1,"Mode",55],
  ]],
  ["cin2", "switches", "CTL IN2", null, [
    [1008,1,0,24,0,"Function",58], [1010,1,0,1,1,"Action",54,{"opposite":1009}], [1011,1,0,1,1,"Mode",55],
  ]],
  ["cin3", "switches", "CTL IN3", null, [
    [1024,1,0,24,0,"Function",58], [1026,1,0,1,1,"Action",54,{"opposite":1025}], [1027,1,0,1,1,"Mode",55],
  ]],
  ["cin4", "switches", "CTL IN4", null, [
    [1040,1,0,24,0,"Function",58], [1042,1,0,1,1,"Action",54,{"opposite":1041}], [1043,1,0,1,1,"Mode",55],
  ]],
  ["exp1", "switches", "EXP1 pedal", null, [
    [1056,1,0,5,1,"Function",59],
  ]],
  ["exp2", "switches", "EXP2 pedal", null, [
    [1072,1,0,5,1,"Function",59],
  ]],
  ["led", "switches", "Switches with the function LED: lit", null, [
    [1153,1,0,1,0,"Switch 1",5], [1154,1,0,1,0,"Switch 2",5], [1155,1,0,1,0,"Switch 3",5], [1156,1,0,1,0,"Switch 4",5], [1152,1,0,1,0,"M/M",5],
  ]],
  ["msg1", "midi", "Message 1, sent with the patch", null, [
    [1088,1,0,16,0,"Channel",60], [1089,2,0,128,0,"Bank LSB",61], [1091,2,0,128,0,"Bank MSB",61], [1093,2,0,128,0,"Program change",62], [1095,2,0,128,0,"CC 1 number",61],
    [1097,1,0,127,50,"CC 1 value",null], [1098,2,0,128,0,"CC 2 number",61], [1100,1,0,127,50,"CC 2 value",null],
  ]],
  ["msg2", "midi", "Message 2, sent with the patch", null, [
    [1104,1,0,16,0,"Channel",60], [1105,2,0,128,0,"Bank LSB",61], [1107,2,0,128,0,"Bank MSB",61], [1109,2,0,128,0,"Program change",62], [1111,2,0,128,0,"CC 1 number",61],
    [1113,1,0,127,50,"CC 1 value",null], [1114,2,0,128,0,"CC 2 number",61], [1116,1,0,127,50,"CC 2 value",null],
  ]],
  ["msg3", "midi", "Message 3, sent with the patch", null, [
    [1120,1,0,16,0,"Channel",60], [1121,2,0,128,0,"Bank LSB",61], [1123,2,0,128,0,"Bank MSB",61], [1125,2,0,128,0,"Program change",62], [1127,2,0,128,0,"CC 1 number",61],
    [1129,1,0,127,50,"CC 1 value",null], [1130,2,0,128,0,"CC 2 number",61], [1132,1,0,127,50,"CC 2 value",null],
  ]],
  ["msg4", "midi", "Message 4, sent with the patch", null, [
    [1136,1,0,16,0,"Channel",60], [1137,2,0,128,0,"Bank LSB",61], [1139,2,0,128,0,"Bank MSB",61], [1141,2,0,128,0,"Program change",62], [1143,2,0,128,0,"CC 1 number",61],
    [1145,1,0,127,50,"CC 1 value",null], [1146,2,0,128,0,"CC 2 number",61], [1148,1,0,127,50,"CC 2 value",null],
  ]],
  ["as1_midi", "assign1", "Assign 1", [[1169,[4]],[1170,[105]]], [
    [1415,1,0,15,0,"MIDI channel",68], [1416,1,0,127,1,"MIDI CC",null], [1417,1,0,127,0,"MIDI value min",null], [1418,1,0,127,127,"MIDI value max",null],
  ]],
  ["as2_midi", "assign1", "Assign 2", [[1201,[4]],[1202,[105]]], [
    [1419,1,0,15,0,"MIDI channel",68], [1420,1,0,127,1,"MIDI CC",null], [1421,1,0,127,0,"MIDI value min",null], [1422,1,0,127,127,"MIDI value max",null],
  ]],
  ["as3_midi", "assign1", "Assign 3", [[1233,[4]],[1234,[105]]], [
    [1423,1,0,15,0,"MIDI channel",68], [1424,1,0,127,1,"MIDI CC",null], [1425,1,0,127,0,"MIDI value min",null], [1426,1,0,127,127,"MIDI value max",null],
  ]],
  ["as4_midi", "assign1", "Assign 4", [[1265,[4]],[1266,[105]]], [
    [1427,1,0,15,0,"MIDI channel",68], [1428,1,0,127,1,"MIDI CC",null], [1429,1,0,127,0,"MIDI value min",null], [1430,1,0,127,127,"MIDI value max",null],
  ]],
  ["as5_midi", "assign2", "Assign 5", [[1297,[4]],[1298,[105]]], [
    [1431,1,0,15,0,"MIDI channel",68], [1432,1,0,127,1,"MIDI CC",null], [1433,1,0,127,0,"MIDI value min",null], [1434,1,0,127,127,"MIDI value max",null],
  ]],
  ["as6_midi", "assign2", "Assign 6", [[1329,[4]],[1330,[105]]], [
    [1435,1,0,15,0,"MIDI channel",68], [1436,1,0,127,1,"MIDI CC",null], [1437,1,0,127,0,"MIDI value min",null], [1438,1,0,127,127,"MIDI value max",null],
  ]],
  ["as7_midi", "assign2", "Assign 7", [[1361,[4]],[1362,[105]]], [
    [1439,1,0,15,0,"MIDI channel",68], [1440,1,0,127,1,"MIDI CC",null], [1441,1,0,127,0,"MIDI value min",null], [1442,1,0,127,127,"MIDI value max",null],
  ]],
  ["as8_midi", "assign2", "Assign 8", [[1393,[4]],[1394,[105]]], [
    [1443,1,0,15,0,"MIDI channel",68], [1444,1,0,127,1,"MIDI CC",null], [1445,1,0,127,0,"MIDI value min",null], [1446,1,0,127,127,"MIDI value max",null],
  ]],
];

// The effects with a type: [key, label, section, offset of On, offset of Type, kinds]
export const SLOTS = [["fx1", "FX1", "fx1",48,49,"fx"],["fx2", "FX2", "fx2",297,298,"fx"],["mod1", "MOD1", "mod1",560,561,"mod"],["mod2", "MOD2", "mod2",670,671,"mod"]];

// The types in their order: [name, offset in each slot (null: not there), parameters]
export const KINDS = {
  fx: [
    ["COMPRESSOR", [96,345], [
      [0,1,0,7,0,"Type",10], [1,1,0,100,50,"Sustain",null], [2,1,0,100,50,"Attack",null], [3,1,0,100,50,"Tone",11], [4,1,0,100,50,"Level",null],
    ]],
    ["LIMITER", [102,351], [
      [0,1,0,2,0,"Type",12], [1,1,0,100,0,"Attack",null], [2,1,0,100,60,"Threshold",null], [3,1,0,17,11,"Ratio",13], [4,1,0,100,20,"Release",null],
      [5,1,0,100,25,"Level",null],
    ]],
    ["T.WAH", [50,299], [
      [0,1,0,1,1,"Mode",14], [1,1,0,1,1,"Polarity",15], [2,1,0,100,50,"Sens",null], [3,1,0,100,30,"Freq",null], [4,1,0,100,50,"Peak",null],
      [5,1,0,100,0,"Direct level",null], [6,1,0,100,50,"Effect level",null],
    ]],
    ["BASS T.WAH", [58,307], [
      [0,1,0,1,1,"Mode",14], [1,1,0,1,1,"Polarity",15], [2,1,0,100,50,"Sens",null], [3,1,0,100,30,"Freq",null], [4,1,0,100,50,"Peak",null],
      [5,1,0,100,0,"Direct level",null], [6,1,0,100,50,"Effect level",null],
    ]],
    ["AUTO WAH", [66,315], [
      [0,1,0,1,1,"Mode",14], [1,1,0,100,30,"Freq",null], [2,1,0,100,50,"Peak",null], [3,1,0,113,50,"Rate",16], [4,1,0,100,50,"Depth",null],
      [5,1,0,100,0,"Direct level",null], [6,1,0,100,50,"Effect level",null],
    ]],
    ["WAH", [82,331], [
      [0,1,0,5,0,"Type",17], [1,1,0,100,100,"Pedal position",null], [2,1,0,100,0,"Pedal min",null], [3,1,0,100,100,"Pedal max",null], [4,1,0,100,100,"Effect level",null],
      [5,1,0,100,0,"Direct level",null],
    ]],
    ["BASS WAH", [89,338], [
      [0,1,0,5,0,"Type",18], [1,1,0,100,100,"Pedal position",null], [2,1,0,100,0,"Pedal min",null], [3,1,0,100,100,"Pedal max",null], [4,1,0,100,100,"Effect level",null],
      [5,1,0,100,0,"Direct level",null],
    ]],
    ["OD/DS", [109,358], [
      [0,1,0,20,1,"Type",19], [1,1,0,120,50,"Drive",null], [2,1,0,100,50,"Bottom",11], [3,1,0,100,50,"Tone",11], [4,1,0,1,0,"Solo switch",5],
      [5,1,0,100,50,"Solo level",null], [6,1,0,100,50,"Effect level",null], [7,1,0,120,0,"Direct level",null],
    ]],
    ["BASS OD/DS", [119,368], [
      [0,1,0,5,1,"Type",20], [1,1,0,120,50,"Drive",null], [2,1,0,100,50,"Bottom",11], [3,1,0,100,50,"Tone",11], [4,1,0,1,0,"Solo switch",5],
      [5,1,0,100,50,"Solo level",null], [6,1,0,100,50,"Effect level",null], [7,1,0,120,0,"Direct level",null],
    ]],
    ["GRAPHIC EQ", [129,379], [
      [0,1,0,40,20,"31 Hz",1], [1,1,0,40,20,"62 Hz",1], [2,1,0,40,20,"125 Hz",1], [3,1,0,40,20,"250 Hz",1], [4,1,0,40,20,"500 Hz",1], [5,1,0,40,20,"1 kHz",1],
      [6,1,0,40,20,"2 kHz",1], [7,1,0,40,20,"4 kHz",1], [8,1,0,40,20,"8 kHz",1], [9,1,0,40,20,"16 kHz",1], [10,1,0,40,20,"Level",1],
    ]],
    ["PARAMETRIC EQ", [141,391], [
      [0,1,0,17,0,"Low cut",21], [1,1,0,40,20,"Low gain",1], [2,1,0,27,14,"Low-mid freq",2], [3,1,0,5,1,"Low-mid Q",3], [4,1,0,40,20,"Low-mid gain",1],
      [5,1,0,27,23,"High-mid freq",2], [6,1,0,5,1,"High-mid Q",3], [7,1,0,40,20,"High-mid gain",1], [8,1,0,40,20,"High gain",1], [9,1,0,14,14,"High cut",22],
      [10,1,0,40,20,"Level",1],
    ]],
    ["AC. GUITAR SIM", [153,403], [
      [0,1,0,100,50,"High",11], [1,1,0,100,50,"Body",null], [2,1,0,100,50,"Low",11], [4,1,0,100,50,"Level",null],
    ]],
    ["DEFRETTER", [159,409], [
      [0,1,0,100,50,"Tone",11], [1,1,0,100,50,"Sens",null], [2,1,0,100,70,"Attack",null], [3,1,0,100,0,"Depth",null], [4,1,0,100,50,"Resonance",null],
      [5,1,0,100,100,"Effect level",null], [6,1,0,100,0,"Direct level",null],
    ]],
    ["SITAR SIM", [167,417], [
      [0,1,0,100,50,"Tone",11], [1,1,0,100,50,"Sens",null], [2,1,0,100,50,"Depth",null], [3,1,0,100,32,"Resonance",null], [4,1,0,100,40,"Buzz",null],
      [5,1,0,100,100,"Effect level",null], [6,1,0,100,0,"Direct level",null],
    ]],
    ["SLOW GEAR", [175,425], [
      [0,1,0,100,40,"Sens",null], [1,1,0,100,50,"Rise time",null], [2,1,0,100,50,"Level",null],
    ]],
    ["BASS SLOW GEAR", [179,429], [
      [0,1,0,100,40,"Sens",null], [1,1,0,100,50,"Rise time",null], [2,1,0,100,50,"Level",null],
    ]],
    ["OCTAVE", [183,433], [
      [0,1,0,100,40,"-1 octave",null], [1,1,0,100,60,"-2 octaves",null], [2,1,0,120,100,"Direct level",null],
    ]],
    ["BASS OCTAVE", [187,437], [
      [0,1,0,100,40,"-1 octave",null], [1,1,0,100,0,"-2 octaves",null], [2,1,0,120,100,"Direct level",null],
    ]],
    ["PITCH SHIFTER", [191,441], [
      [0,1,0,2,0,"Voice",23], [1,1,0,3,1,"PS1 mode",24], [2,1,0,48,24,"PS1 pitch",25], [3,1,0,100,60,"PS1 fine",11], [4,2,0,307,0,"PS1 pre delay",26],
      [6,1,0,100,100,"PS1 level",null], [7,1,0,3,1,"PS2 mode",24,{"w":[[0,[1,2]]]}], [8,1,0,48,24,"PS2 pitch",25,{"w":[[0,[1,2]]]}],
      [9,1,0,100,40,"PS2 fine",11,{"w":[[0,[1,2]]]}], [10,2,0,307,0,"PS2 pre delay",26,{"w":[[0,[1,2]]]}], [12,1,0,100,100,"PS2 level",null,{"w":[[0,[1,2]]]}],
      [13,1,0,100,0,"PS1 feedback",null], [14,1,0,100,100,"Direct level",null],
    ]],
    ["BASS PITCH SHIFTER", [207,457], [
      [0,1,0,2,0,"Voice",23], [1,1,0,3,1,"PS1 mode",24], [2,1,0,48,24,"PS1 pitch",25], [3,1,0,100,60,"PS1 fine",11], [4,2,0,307,0,"PS1 pre delay",26],
      [6,1,0,100,100,"PS1 level",null], [7,1,0,3,1,"PS2 mode",24,{"w":[[0,[1,2]]]}], [8,1,0,48,24,"PS2 pitch",25,{"w":[[0,[1,2]]]}],
      [9,1,0,100,40,"PS2 fine",11,{"w":[[0,[1,2]]]}], [10,2,0,307,0,"PS2 pre delay",26,{"w":[[0,[1,2]]]}], [12,1,0,100,100,"PS2 level",null,{"w":[[0,[1,2]]]}],
      [13,1,0,100,0,"PS1 feedback",null], [14,1,0,100,100,"Direct level",null],
    ]],
    ["HARMONIST", [223,473], [
      [0,1,0,2,0,"Voice",23], [1,1,0,28,12,"HR1 harmony",27], [2,2,0,307,0,"HR1 pre delay",26], [4,1,0,100,100,"HR1 level",null],
      [5,1,0,28,12,"HR2 harmony",27,{"w":[[0,[1,2]]]}], [6,2,0,307,0,"HR2 pre delay",26,{"w":[[0,[1,2]]]}], [8,1,0,100,100,"HR2 level",null,{"w":[[0,[1,2]]]}],
      [9,1,0,100,0,"HR1 feedback",null], [10,1,0,100,100,"Direct level",null],
    ]],
    ["BASS HARMONIST", [235,485], [
      [0,1,0,2,0,"Voice",23], [1,1,0,28,12,"HR1 harmony",27], [2,2,0,307,0,"HR1 pre delay",26], [4,1,0,100,100,"HR1 level",null],
      [5,1,0,28,12,"HR2 harmony",27,{"w":[[0,[1,2]]]}], [6,2,0,307,0,"HR2 pre delay",26,{"w":[[0,[1,2]]]}], [8,1,0,100,100,"HR2 level",null,{"w":[[0,[1,2]]]}],
      [9,1,0,100,0,"HR1 feedback",null], [10,1,0,100,100,"Direct level",null],
    ]],
    ["OVERTONE", [247,497], [
      [0,1,0,100,50,"Detune",null], [1,1,0,100,50,"Tone",11], [2,1,0,100,60,"Upper level",null], [3,1,0,100,60,"Lower level",null], [4,1,0,100,60,"Direct level",null],
    ]],
    ["PEDAL BEND", [254,504], [
      [0,1,0,48,36,"Pitch",25], [1,1,0,100,0,"Pedal position",null], [2,1,0,100,100,"Effect level",null], [3,1,0,100,0,"Direct level",null],
    ]],
    ["BASS PEDAL BEND", [259,509], [
      [0,1,0,48,36,"Pitch",25], [1,1,0,100,0,"Pedal position",null], [2,1,0,100,100,"Effect level",null], [3,1,0,100,0,"Direct level",null],
    ]],
    ["SOUND HOLD", [272,522], [
      [0,1,0,1,0,"Trigger",5], [1,1,0,100,50,"Rise time",null], [2,1,0,120,50,"Level",null],
    ]],
    ["S-BEND", [276,526], [
      [0,1,0,6,4,"Pitch",28], [1,1,0,100,50,"Rise time",null], [2,1,0,100,5,"Fall time",null], [3,1,0,1,0,"Trigger",5],
    ]],
    ["BASS S-BEND", [280,530], [
      [0,1,0,6,4,"Pitch",28], [1,1,0,100,50,"Rise time",null], [2,1,0,100,5,"Fall time",null], [3,1,0,1,0,"Trigger",5],
    ]],
    ["WARP", [284,534], [
      [0,1,0,100,100,"Level",null], [1,1,0,100,50,"Rise time",null], [2,1,0,100,5,"Fall time",null], [3,1,0,1,0,"Trigger",5],
    ]],
    ["FEEDBACKER", [289,539], [
      [0,1,0,100,50,"Depth",null], [7,1,0,1,0,"Trigger",5],
    ]],
    ["SUB DELAY", [263,513], [
      [0,1,0,1,0,"Type",29], [1,2,1,1007,400,"Delay time",30], [3,1,0,100,20,"Feedback",null], [4,1,0,14,14,"High cut",22], [5,1,0,120,50,"Effect level",null],
      [6,1,0,100,100,"Direct level",null], [7,1,0,100,50,"Tap time",31,{"w":[[0,[1]]]}],
    ]],
  ],
  mod: [
    ["CHORUS", [622,732], [
      [0,1,0,2,1,"Mode",32], [1,1,0,113,40,"Rate",16], [2,1,0,100,50,"Depth",null], [3,1,0,80,8,"Pre delay",33], [4,1,0,17,0,"Low cut",21], [5,1,0,14,14,"High cut",22],
      [6,1,0,100,100,"Effect level",null], [7,1,0,100,100,"Direct level",null],
    ]],
    ["2X2 CHORUS", [640,750], [
      [0,1,0,16,9,"Crossover freq",34], [1,1,0,113,30,"Low rate",16], [2,1,0,100,40,"Low depth",null], [3,1,0,80,16,"Low pre delay",33], [4,1,0,100,50,"Low level",null],
      [5,1,0,113,40,"High rate",16], [6,1,0,100,50,"High depth",null], [7,1,0,80,8,"High pre delay",33], [8,1,0,100,100,"High level",null],
    ]],
    ["PHASER", [562,672], [
      [0,1,0,3,0,"Type",35], [1,1,0,113,40,"Rate",16], [2,1,0,100,50,"Depth",null], [3,1,0,100,55,"Manual",null], [4,1,0,100,0,"Resonance",null],
      [5,1,0,114,0,"Step rate",36], [6,1,0,100,100,"Effect level",null], [7,1,0,100,0,"Direct level",null],
    ]],
    ["FLANGER", [571,681], [
      [0,1,0,113,25,"Rate",16], [1,1,0,100,50,"Depth",null], [2,1,0,100,75,"Manual",null], [3,1,0,100,80,"Resonance",null], [4,1,0,100,0,"Separation",null],
      [5,1,0,10,0,"Low cut",37], [6,1,0,100,100,"Effect level",null], [7,1,0,100,0,"Direct level",null],
    ]],
    ["BASS FLANGER", [580,690], [
      [0,1,0,113,25,"Rate",16], [1,1,0,100,50,"Depth",null], [2,1,0,100,75,"Manual",null], [3,1,0,100,80,"Resonance",null], [4,1,0,100,0,"Separation",null],
      [5,1,0,10,0,"Low cut",37], [6,1,0,100,100,"Effect level",null], [7,1,0,100,0,"Direct level",null],
    ]],
    ["TREMOLO", [589,699], [
      [0,1,0,100,100,"Wave shape",null], [1,1,0,113,85,"Rate",16], [2,1,0,100,50,"Depth",null], [3,1,0,100,50,"Level",null],
    ]],
    ["PAN", [594,704], [
      [0,1,0,1,0,"Type",38], [1,1,0,100,50,"Position",39], [2,1,0,100,0,"Wave shape",null], [3,1,0,113,40,"Rate",16], [4,1,0,100,100,"Depth",null],
      [5,1,0,100,50,"Level",null],
    ]],
    ["ROTARY", [660,770], [
      [0,1,0,100,50,"Rotor/horn balance",40], [1,1,0,1,1,"Speed select",41], [2,1,0,113,30,"Rate slow",16], [3,1,0,113,85,"Rate fast",16], [4,1,0,100,50,"Rise time",null],
      [5,1,0,100,50,"Fall time",null], [6,1,0,100,50,"Depth",null], [7,1,0,100,80,"Effect level",null], [8,1,0,100,40,"Direct level",null],
    ]],
    ["UNI-V", [601,711], [
      [0,1,0,113,70,"Rate",16], [1,1,0,100,50,"Depth",null], [2,1,0,100,100,"Level",null],
    ]],
    ["SLICER", [605,715], [
      [0,1,0,19,0,"Pattern",42], [1,1,0,113,50,"Rate",16], [2,1,0,100,50,"Trigger sens",null], [3,1,0,100,50,"Effect level",null], [4,1,0,120,0,"Direct level",null],
    ]],
    ["VIBRATO", [611,721], [
      [0,1,0,113,80,"Rate",16], [1,1,0,100,45,"Depth",null], [2,1,0,1,1,"Trigger",5], [3,1,0,100,80,"Rise time",null], [4,1,0,100,50,"Level",null],
    ]],
    ["RING MOD", [617,727], [
      [0,1,0,1,0,"Mode",43], [1,1,0,100,50,"Freq",null], [2,1,0,100,100,"Effect level",null], [3,1,0,100,100,"Direct level",null],
    ]],
  ],
};

// The elements of the chain by number; the default order
export const CHAIN = ["FX1", "FX2", "MOD1", "MOD2", "DELAY", "REVERB", "FOOT VOLUME", "NS", "LOOP 1-3"];
export const CHAIN_ORDER = [0,2,8,7,6,1,3,4,5];

// One control assignment; what differs in the others: null = one value, not shown
export const ASSIGN = [
  [0,1,0,1,0,"On",5], [1,2,0,617,0,"Target",null], [3,2,0,16383,0,"Target min",null], [5,2,0,16383,1,"Target max",null], [7,1,0,13,8,"Source",64],
  [8,1,0,1,1,"Switch action",55], [9,1,0,126,0,"Active from",null], [10,1,1,127,127,"Active to",null], [11,1,0,12,9,"Internal pedal trigger",65],
  [12,1,0,100,30,"Internal pedal time",null], [13,1,0,2,0,"Internal pedal curve",66], [14,1,0,113,20,"Wave pedal rate",16], [15,1,0,2,1,"Wave pedal form",67],
];
export const ASSIGN_OWN = {};

// Target numbers that the unit replaces by another one
export const REFUSED = [];

// What a control can change, by number: [category, targets]; a target = the offset of a patch parameter, { o: offset, l: label } or [label, values]
export const TARGETS = [
  ["FX1", [48,49]],
  ["FX1: COMPRESSOR", [96,97,100,98,99]],
  ["FX1: LIMITER", [102,104,107,105,103,106]],
  ["FX1: T.WAH", [52,54,56,50,51,53,55]],
  ["FX1: BASS T.WAH", [60,62,64,58,59,61,63]],
  ["FX1: AUTO WAH", [66,68,72,69,70,67,71]],
  ["FX1: WAH", [82,87,86,83,84,85]],
  ["FX1: BASS WAH", [89,94,93,90,91,92]],
  ["FX1: OD/DS", [109,110,115,112,111,116,113,114]],
  ["FX1: BASS OD/DS", [119,120,125,122,121,126,123,124]],
  ["FX1: GRAPHIC EQ", [129,130,131,132,133,134,135,136,137,138,139]],
  ["FX1: PARAMETRIC EQ", [142,143,144,145,146,147,148,149,141,150,151]],
  ["FX1: AC. GUITAR SIM", [154,155,153,157]],
  ["FX1: DEFRETTER", [160,162,164,159,161,163,165]],
  ["FX1: SITAR SIM", [168,169,172,167,170,171,173]],
  ["FX1: SLOW GEAR", [175,176,177]],
  ["FX1: BASS SLOW GEAR", [179,180,181]],
  ["FX1: OCTAVE", [184,183,185]],
  ["FX1: BASS OCTAVE", [188,187,189]],
  ["FX1: PITCH SHIFTER", [191,192,193,194,195,204,197,198,199,200,201,203,205]],
  ["FX1: BASS PITCH SHIFTER", [207,208,209,210,211,220,213,214,215,216,217,219,221]],
  ["FX1: HARMONIST", [223,224,225,232,227,228,229,231,233]],
  ["FX1: BASS HARMONIST", [235,236,237,244,239,240,241,243,245]],
  ["FX1: OVERTONE", [250,249,251,247,248]],
  ["FX1: PEDAL BEND", [254,256,255,257]],
  ["FX1: BASS PEDAL BEND", [259,261,260,262]],
  ["FX1: SOUND HOLD", [272,273,274]],
  ["FX1: S-BEND", [279,276,277,278]],
  ["FX1: BASS S-BEND", [283,280,281,282]],
  ["FX1: WARP", [287,284,285,286]],
  ["FX1: FEEDBACKER", [296,289]],
  ["FX1: SUB DELAY", [263,264,266,267,268,269,270]],
  ["FX2", [297,298]],
  ["FX2: COMPRESSOR", [345,346,349,347,348]],
  ["FX2: LIMITER", [351,353,356,354,352,355]],
  ["FX2: T.WAH", [301,303,305,299,300,302,304]],
  ["FX2: BASS T.WAH", [309,311,313,307,308,310,312]],
  ["FX2: AUTO WAH", [315,317,321,318,319,316,320]],
  ["FX2: WAH", [331,336,335,332,333,334]],
  ["FX2: BASS WAH", [338,343,342,339,340,341]],
  ["FX2: OD/DS", [358,359,364,361,360,365,362,363]],
  ["FX2: BASS OD/DS", [368,369,374,371,370,375,372,373]],
  ["FX2: GRAPHIC EQ", [379,380,381,382,383,384,385,386,387,388,389]],
  ["FX2: PARAMETRIC EQ", [392,393,394,395,396,397,398,391,400,399,401]],
  ["FX2: AC. GUITAR SIM", [404,405,403,407]],
  ["FX2: DEFRETTER", [410,412,414,409,411,413,415]],
  ["FX2: SITAR SIM", [418,419,422,417,420,421,423]],
  ["FX2: SLOW GEAR", [425,426,427]],
  ["FX2: BASS SLOW GEAR", [429,430,431]],
  ["FX2: OCTAVE", [434,433,435]],
  ["FX2: BASS OCTAVE", [438,437,439]],
  ["FX2: PITCH SHIFTER", [441,442,443,444,445,447,448,449,450,451,453,454,455]],
  ["FX2: BASS PITCH SHIFTER", [457,458,459,460,461,463,464,465,466,467,469,470,471]],
  ["FX2: HARMONIST", [473,474,475,482,477,478,479,481,483]],
  ["FX2: BASS HARMONIST", [485,486,487,494,489,490,491,493,495]],
  ["FX2: OVERTONE", [500,499,501,497,498]],
  ["FX2: PEDAL BEND", [504,506,505,507]],
  ["FX2: BASS PEDAL BEND", [509,511,510,512]],
  ["FX2: SOUND HOLD", [522,523,524]],
  ["FX2: S-BEND", [529,526,527,528]],
  ["FX2: BASS S-BEND", [533,530,531,532]],
  ["FX2: WARP", [537,534,535,536]],
  ["FX2: FEEDBACKER", [546,539]],
  ["FX2: SUB DELAY", [513,514,516,517,518,519,520]],
  ["MOD1", [560,561]],
  ["MOD1: CHORUS", [622,623,624,628,625,626,627,629]],
  ["MOD1: 2X2 CHORUS", [641,642,643,645,646,647,644,648,640,1451]],
  ["MOD1: PHASER", [562,563,564,566,565,567,568,569]],
  ["MOD1: FLANGER", [571,572,574,573,575,576,577,578]],
  ["MOD1: BASS FLANGER", [580,581,583,582,584,585,586,587]],
  ["MOD1: TREMOLO", [590,591,592,589]],
  ["MOD1: PAN", [594,597,598,596,595,599]],
  ["MOD1: ROTARY", [661,662,663,666,664,665,660,667,668]],
  ["MOD1: UNI-V", [601,602,603]],
  ["MOD1: SLICER", [605,606,608,607,609]],
  ["MOD1: VIBRATO", [611,612,615,613,614]],
  ["MOD1: RING MOD", [617,618,619,620]],
  ["MOD2", [670,671]],
  ["MOD2: CHORUS", [732,733,734,738,735,736,737,739]],
  ["MOD2: 2X2 CHORUS", [751,752,753,755,756,757,754,758,750,1452]],
  ["MOD2: PHASER", [672,673,674,676,675,677,678,679]],
  ["MOD2: FLANGER", [681,682,684,683,685,686,687,688]],
  ["MOD2: BASS FLANGER", [690,691,693,692,694,695,696,697]],
  ["MOD2: TREMOLO", [700,701,702,699]],
  ["MOD2: PAN", [704,707,708,706,705,709]],
  ["MOD2: ROTARY", [771,772,773,776,774,775,770,777,778]],
  ["MOD2: UNI-V", [711,712,713]],
  ["MOD2: SLICER", [715,716,718,717,719]],
  ["MOD2: VIBRATO", [721,722,725,723,724]],
  ["MOD2: RING MOD", [727,728,729,730]],
  ["LOOP1", [{"o":32,"l":"On"}]],
  ["LOOP2", [{"o":33,"l":"On"}]],
  ["LOOP3", [{"o":34,"l":"On"}]],
  ["DELAY", [784,785,786,788,789,790,791,792]],
  ["DELAY D1", [793,795,796,797]],
  ["DELAY D2", [798,800,801,802]],
  ["DELAY MOD", [803,804]],
  ["DELAY: TERA ECHO", [805,806,807,809,808,810,811]],
  ["REVERB", [816,817,818,819,821,822,823,824,825,826,{"o":827,"l":"Delay time"},{"o":829,"l":"Delay feedback"},{"o":830,"l":"Delay high cut"},{"o":831,"l":"Delay effect level"},{"o":832,"l":"Delay direct level"}]],
  ["FOOT VOLUME", [848,849,850,851]],
  ["NS", [854,855,856,857]],
  ["MASTER", [865,868,869,866,867,{"o":1410,"l":"Solo on"},1411,864]],
  ["BPM/KEY", [870,872]],
  ["OUTPUT", [16,1413,1414]],
  ["TUNER", [["On",5]]],
  ["TAP", [["BPM tap",5],["Delay tap",5]]],
  ["MIDI MESSAGE", [["Control change",5]]],
];

// System settings
export const SYSTEM = [
  ["play", "play", "Play", null, [
    [16,1,0,1,1,"EXP1 hold",5], [17,1,0,1,1,"EXP2 hold",5], [18,1,0,1,0,"Knob lock",5], [19,1,0,1,0,"Switches act on",69], [20,1,0,1,0,"Beat LED",5],
    [21,1,0,1,0,"Bank change",70],
  ]],
  ["bank", "play", "Bank range", null, [
    [22,2,0,49,0,"From",71], [24,2,0,49,49,"To",71],
  ]],
  ["pair", "play", "Two switches together", null, [
    [26,1,0,1,1,"1 + 2",72], [27,1,0,1,0,"2 + 3",73], [28,1,0,1,1,"3 + 4",74],
  ]],
  ["tempo", "play", "Tempo", null, [
    [193,1,0,1,0,"Tempo from",75], [194,2,40,250,120,"System BPM",null],
  ]],
  ["knob", "play", "Knobs", null, [
    [112,2,0,23,1,"Knob 1",76], [114,2,0,23,2,"Knob 2",76], [116,2,0,23,4,"Knob 3",76],
  ]],
  ["tun", "play", "Tuner", null, [
    [32,1,0,10,5,"Pitch",77], [33,1,0,2,0,"Output",78], [192,1,0,1,1,"Indicator",5],
  ]],
  ["io", "out", "Output", null, [
    [34,1,0,3,3,"Output select",6], [64,1,0,5,0,"CTL OUT1 mode",79], [65,1,0,5,0,"CTL OUT2 mode",79],
  ]],
  ["eq", "out", "Global EQ", null, [
    [97,1,0,40,20,"Low gain",1], [98,1,0,40,20,"Mid gain",1], [99,1,0,27,16,"Mid freq",2], [100,1,0,5,1,"Mid Q",3], [101,1,0,40,20,"High gain",1],
    [102,1,0,40,20,"Level",1],
  ]],
  ["unit", "out", "Unit", null, [
    [66,1,0,1,0,"USB vendor driver",5], [80,1,0,1,1,"Auto off",5],
  ]],
  ["pref", "switches", "Settings come from", null, [
    [48,1,0,1,0,"Current number",75], [49,1,0,1,1,"M/M",75], [50,1,0,1,0,"Switch 1",75], [51,1,0,1,0,"Switch 2",75], [52,1,0,1,0,"Switch 3",75],
    [53,1,0,1,0,"Switch 4",75], [54,1,0,1,0,"CTL IN1",75], [55,1,0,1,0,"CTL IN2",75], [56,1,0,1,0,"CTL IN3",75], [57,1,0,1,0,"CTL IN4",75], [58,1,0,1,0,"EXP1",75],
    [59,1,0,1,0,"EXP2",75], [60,1,0,1,0,"Output select",75],
  ]],
  ["num1", "switches", "Switch 1", null, [
    [136,1,0,18,1,"Function",53], [138,1,0,1,1,"Action",54,{"opposite":137}], [139,1,0,1,1,"Mode",55],
  ]],
  ["num2", "switches", "Switch 2", null, [
    [140,1,0,18,2,"Function",53], [142,1,0,1,1,"Action",54,{"opposite":141}], [143,1,0,1,1,"Mode",55],
  ]],
  ["num3", "switches", "Switch 3", null, [
    [144,1,0,18,4,"Function",53], [146,1,0,1,1,"Action",54,{"opposite":145}], [147,1,0,1,1,"Mode",55],
  ]],
  ["num4", "switches", "Switch 4", null, [
    [148,1,0,18,8,"Function",53], [150,1,0,1,1,"Action",54,{"opposite":149}], [151,1,0,1,1,"Mode",55],
  ]],
  ["mm", "switches", "M/M switch", null, [
    [132,1,0,20,19,"Function",56], [134,1,0,1,1,"Action",54,{"opposite":133}], [135,1,0,1,1,"Mode",55],
  ]],
  ["cur", "switches", "Switch of the current number", null, [
    [128,1,0,17,0,"Function",57], [130,1,0,1,1,"Action",54,{"opposite":129}], [131,1,0,1,1,"Mode",55],
  ]],
  ["cin1", "switches", "CTL IN1", null, [
    [152,1,0,24,0,"Function",58], [154,1,0,1,1,"Action",54,{"opposite":153}], [155,1,0,1,1,"Mode",55],
  ]],
  ["cin2", "switches", "CTL IN2", null, [
    [156,1,0,24,0,"Function",58], [158,1,0,1,1,"Action",54,{"opposite":157}], [159,1,0,1,1,"Mode",55],
  ]],
  ["cin3", "switches", "CTL IN3", null, [
    [160,1,0,24,0,"Function",58], [162,1,0,1,1,"Action",54,{"opposite":161}], [163,1,0,1,1,"Mode",55],
  ]],
  ["cin4", "switches", "CTL IN4", null, [
    [164,1,0,24,0,"Function",58], [166,1,0,1,1,"Action",54,{"opposite":165}], [167,1,0,1,1,"Mode",55],
  ]],
  ["exp1", "switches", "EXP1 pedal", null, [
    [168,1,0,5,1,"Function",59],
  ]],
  ["exp2", "switches", "EXP2 pedal", null, [
    [171,1,0,5,1,"Function",59],
  ]],
  ["midi", "midi", "MIDI", null, [
    [35,1,0,1,1,"Clock out",5],
  ]],
];

// MIDI settings
export const MIDI = [
  ["send", "midi", "Sent for pedals", null, [
    [13,1,0,63,0,"CTL IN1",80], [14,1,0,63,0,"CTL IN2",80], [15,1,0,63,0,"EXP1 pedal",80], [16,1,0,63,0,"CTL IN3",80], [17,1,0,63,0,"CTL IN4",80],
    [18,1,0,63,0,"EXP2 pedal",80],
  ]],
  ["midi", "midi", "MIDI", null, [
    [19,1,0,1,1,"Send clock",5], [20,1,0,1,0,"Program changes choose",81,{"h":"FIX: patches in their order. PROG: the program map"}],
  ]],
];

// Settings the unit stores but shows nowhere: [offset, count, min, max, default, bytes]
export const SPARE = [
  [74,1,0,1,1], [75,1,0,100,30], [76,1,0,100,50], [77,1,0,113,50], [78,1,0,100,50], [79,1,0,100,0], [80,1,0,100,50], [156,1,50,50,50], [253,1,24,24,24], [258,1,24,24,24],
  [288,1,0,0,0], [290,1,70,70,70], [291,1,85,85,85], [292,1,50,50,50], [293,1,30,30,30], [294,1,85,85,85], [295,1,8,8,8], [323,1,0,1,1], [324,1,0,100,30],
  [325,1,0,100,50], [326,1,0,113,50], [327,1,0,100,50], [328,1,0,100,0], [329,1,0,100,50], [378,1,0,0,0], [406,1,50,50,50], [503,1,24,24,24], [508,1,24,24,24],
  [538,1,0,0,0], [540,1,70,70,70], [541,1,85,85,85], [542,1,50,50,50], [543,1,30,30,30], [544,1,85,85,85], [545,1,8,8,8], [631,1,0,2,1], [632,1,0,113,40],
  [633,1,0,100,50], [634,1,0,80,8], [635,1,0,17,0], [636,1,0,14,14], [637,2,0,100,100], [650,1,0,16,9], [651,1,0,113,30], [652,1,0,100,40], [653,1,0,80,16],
  [654,1,0,100,50], [655,1,0,113,40], [656,1,0,100,50], [657,1,0,80,8], [658,1,0,100,100], [741,1,0,2,1], [742,1,0,113,40], [743,1,0,100,50], [744,1,0,80,8],
  [745,1,0,17,0], [746,1,0,14,14], [747,2,0,100,100], [760,1,0,16,9], [761,1,0,113,30], [762,1,0,100,40], [763,1,0,80,16], [764,1,0,100,50], [765,1,0,113,40],
  [766,1,0,100,50], [767,1,0,80,8], [768,1,0,100,100], [873,1,19,19,19], [1057,1,0,0,0], [1058,1,100,100,100], [1073,1,0,0,0], [1074,1,100,100,100],
];
export const SYSTEM_SPARE = [
  [96,1,0,0,0], [169,1,0,0,0], [170,1,100,100,100], [172,1,0,0,0], [173,1,100,100,100], [176,1,0,0,0,2], [178,1,199,199,199,2],
];
export const MIDI_SPARE = [
  [0,1,0,0,0], [1,1,1,1,1], [2,1,16,16,16], [3,3,0,0,0], [6,1,0,63,48], [7,1,0,63,49], [8,1,0,63,7], [9,1,0,63,50], [10,3,0,63,0],
];
