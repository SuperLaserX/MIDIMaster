// Boss GT-100 (OS 2.12): parameters, value texts and control targets, read from the unit's own tables.
// Written by tools/boss/gt100/gen.py: do not edit.
// A parameter: [offset, bytes, min, max, default, label, values]; two bytes hold 7 bits each, high first.
//   values: a number = LISTS index (from the lowest value up), 's<n>' = steps of a harmony for note n, null = the number itself

// Value texts, | between them; {1~100}ms = 1ms, 2ms ... 100ms; {+-50~50} = with a plus sign
export const LISTS = [
  "LPF|BPF",
  "DOWN|UP",
  "{0~100}|BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16",
  "CRY WAH|VO WAH|FAT WAH|LIGHT WAH|7STRING WAH|RESO WAH",
  "BOSS COMP|HI-BAND|LIGHT|D-COMP|ORANGE|FAT|MILD|STEREO COMP",
  "{+-50~50}",
  "BOSS LIMITER|RACK 160D|VTG RACK U",
  "1:1|1.2:1|1.4:1|1.6:1|1.8:1|2:1|2.3:1|2.6:1|3:1|3.5:1|4:1|5:1|6:1|8:1|10:1|12:1|20:1|INF:1",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|CRUNCH|NATURAL OD|WARM OD|FAT DS|LEAD DS|METAL DS|OCTAVE FUZZ|BLUES OD|OD-1|T-SCREAM|TURBO OD|DIST|RAT|GUV DS|DST+|METAL ZONE|'60S FUZZ|MUFF FUZZ",
  "OFF|ON",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|CRUNCH|NATURAL OD|WARM OD|FAT DS|LEAD DS|METAL DS|OCTAVE FUZZ|BLUES OD|OD-1|T-SCREAM|TURBO OD|DIST|RAT|GUV DS|DST+|METAL ZONE|'60S FUZZ|MUFF FUZZ|A-DIST",
  "{+-20~20}dB",
  "FLAT|20.0Hz|25.0Hz|31.5Hz|40.0Hz|50.0Hz|63.0Hz|80.0Hz|100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz",
  "20.0Hz|25.0Hz|31.5Hz|40.0Hz|50.0Hz|63.0Hz|80.0Hz|100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz|5.00kHz|6.30kHz|8.00kHz|10.0kHz",
  "0.5|1|2|4|8|16",
  "630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz|5.00kHz|6.30kHz|8.00kHz|10.0kHz|12.5kHz|FLAT",
  "FAT|PRESENCE|MILD|TIGHT|ENHANCE|RESO1|RESO2|RESO3",
  "S→H|H→S|H→HF|S→HLW|H→HLW|S→AC|H→AC|P→AC",
  "SAW|SQUARE",
  "RANGE1|RANGE2|RANGE3|RANGE4",
  "1VOICE|2MONO|2STEREO",
  "FAST|MEDIUM|SLOW|MONO",
  "{+-24~24}",
  "{0~300}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "-2oct|{+-14~-9}th|-1oct|{+-7~-4}th|-3rd|-2nd|UNISON|+2nd|+3rd|{+4~7}th|+1oct|{+9~14}th|+2oct|USER",
  "SMALL|MEDIUM|BRIGHT|POWER",
  "4STAGE|8STAGE|12STAGE|BiPHASE",
  "OFF|{0~100}|BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16",
  "FLAT|55Hz|110Hz|165Hz|200Hz|280Hz|340Hz|400Hz|500Hz|630Hz|800Hz",
  "SLOW|FAST",
  "AUTO|MANUAL",
  "L100|L98|L96|L94|L92|L90|L88|L86|L84|L82|L80|L78|L76|L74|L72|L70|L68|L66|L64|L62|L60|L58|L56|L54|L52|L50|L48|L46|L44|L42|L40|L38|L36|L34|L32|L30|L28|L26|L24|L22|L20|L18|L16|L14|L12|L10|L8|L6|L4|L2|CENTER|R2|R4|R6|R8|R10|R12|R14|R16|R18|R20|R22|R24|R26|R28|R30|R32|R34|R36|R38|R40|R42|R44|R46|R48|R50|R52|R54|R56|R58|R60|R62|R64|R66|R68|R70|R72|R74|R76|R78|R80|R82|R84|R86|R88|R90|R92|R94|R96|R98|R100",
  "P1|P2|P3|P4|P5|P6|P7|P8|P9|P10|P11|P12|P13|P14|P15|P16|P17|P18|P19|P20",
  "NORMAL|INTELLIGENT",
  "PICKING|AUTO",
  "a|e|i|o|u",
  "100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz",
  "0.0ms|0.5ms|1.0ms|1.5ms|2.0ms|2.5ms|3.0ms|3.5ms|4.0ms|4.5ms|5.0ms|5.5ms|6.0ms|6.5ms|7.0ms|7.5ms|8.0ms|8.5ms|9.0ms|9.5ms|10.0ms|10.5ms|11.0ms|11.5ms|12.0ms|12.5ms|13.0ms|13.5ms|14.0ms|14.5ms|15.0ms|15.5ms|16.0ms|16.5ms|17.0ms|17.5ms|18.0ms|18.5ms|19.0ms|19.5ms|20.0ms|20.5ms|21.0ms|21.5ms|22.0ms|22.5ms|23.0ms|23.5ms|24.0ms|24.5ms|25.0ms|25.5ms|26.0ms|26.5ms|27.0ms|27.5ms|28.0ms|28.5ms|29.0ms|29.5ms|30.0ms|30.5ms|31.0ms|31.5ms|32.0ms|32.5ms|33.0ms|33.5ms|34.0ms|34.5ms|35.0ms|35.5ms|36.0ms|36.5ms|37.0ms|37.5ms|38.0ms|38.5ms|39.0ms|39.5ms|40.0ms",
  "MONO|PAN",
  "{1~1000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "{0~100}%",
  "100:0|100:2|100:4|100:6|100:8|100:10|100:12|100:14|100:16|100:18|100:20|100:22|100:24|100:26|100:28|100:30|100:32|100:34|100:36|100:38|100:40|100:42|100:44|100:46|100:48|100:50|100:52|100:54|100:56|100:58|100:60|100:62|100:64|100:66|100:68|100:70|100:72|100:74|100:76|100:78|100:80|100:82|100:84|100:86|100:88|100:90|100:92|100:94|100:96|100:98|100:100|98:100|96:100|94:100|92:100|90:100|88:100|86:100|84:100|82:100|80:100|78:100|76:100|74:100|72:100|70:100|68:100|66:100|64:100|62:100|60:100|58:100|56:100|54:100|52:100|50:100|48:100|46:100|44:100|42:100|40:100|38:100|36:100|34:100|32:100|30:100|28:100|26:100|24:100|22:100|20:100|18:100|16:100|14:100|12:100|10:100|8:100|6:100|4:100|2:100|0:100",
  "MONO|STEREO1|STEREO2",
  "NATURAL CLEAN|FULL RANGE|COMBO CRUNCH|STACK CRUNCH|HiGAIN STACK|POWER DRIVE|EXTREME LEAD|CORE METAL|JC-120|CLEAN TWIN|PRO CRUNCH|TWEED|DELUXE CRUNCH|VO DRIVE|VO LEAD|MATCH DRIVE|BG LEAD|BG DRIVE|MS1959 I|MS1959 I+II|R-FIER VINTAGE|R-FIER MODERN|T-AMP LEAD|SLDN|5150 DRIVE|CUSTOM|BGNR UB|ORNG RV",
  "{+-10~10}",
  "LOW|MIDDLE|HIGH",
  "OFF|ORIGIN|1x8\"|1x10\"|1x12\"|2x12\"|4x10\"|4x12\"|8x12\"|CUSTOM",
  "DYN57|DYN421|CND451|CND87|FLAT",
  "OFF MIC|ON MIC",
  "CENTER|{1~10}cm",
  "JC CLEAN|TW CLEAN|CRUNCH|COMBO DRIVE|COMBO LEAD|MS HiGAIN|MODERN STACK",
  "-50|-40|-30|-20|-10|0|+10|+20|+30|+40|+50",
  "{5~15}\"",
  "x1|x2|x4|x8",
  "OPEN|CLOSED",
  "EXP PEDAL|EXP PEDAL SW|PHRASE LOOP PEDAL|ACCEL/CTL PEDAL|SUB EXP PEDAL|SUB CTL1 PEDAL|SUB CTL2 PEDAL|INTERNAL PEDAL|WAVE PEDAL|INPUT LEVEL|CC#1|CC#2|CC#3|CC#4|CC#5|CC#6|CC#7|CC#8|CC#9|CC#10|CC#11|CC#12|CC#13|CC#14|CC#15|CC#16|CC#17|CC#18|CC#19|CC#20|CC#21|CC#22|CC#23|CC#24|CC#25|CC#26|CC#27|CC#28|CC#29|CC#30|CC#31|CC#64|CC#65|CC#66|CC#67|CC#68|CC#69|CC#70|CC#71|CC#72|CC#73|CC#74|CC#75|CC#76|CC#77|CC#78|CC#79|CC#80|CC#81|CC#82|CC#83|CC#84|CC#85|CC#86|CC#87|CC#88|CC#89|CC#90|CC#91|CC#92|CC#93|CC#94|CC#95|NUM PEDAL",
  "MOMENT|TOGGLE",
  "PATCH CHANGE|EXP PEDAL LOW|EXP PEDAL MID|EXP PEDAL HIGH|EXP PEDAL SW|PHRASE LOOP PEDAL|ACCEL/CTL PEDAL|SUB EXP PEDAL|SUB CTL1 PEDAL|SUB CTL2 PEDAL|CC#1|CC#2|CC#3|CC#4|CC#5|CC#6|CC#7|CC#8|CC#9|CC#10|CC#11|CC#12|CC#13|CC#14|CC#15|CC#16|CC#17|CC#18|CC#19|CC#20|CC#21|CC#22|CC#23|CC#24|CC#25|CC#26|CC#27|CC#28|CC#29|CC#30|CC#31|CC#64|CC#65|CC#66|CC#67|CC#68|CC#69|CC#70|CC#71|CC#72|CC#73|CC#74|CC#75|CC#76|CC#77|CC#78|CC#79|CC#80|CC#81|CC#82|CC#83|CC#84|CC#85|CC#86|CC#87|CC#88|CC#89|CC#90|CC#91|CC#92|CC#93|CC#94|CC#95",
  "LINEAR|SLOW RISE|FAST RISE",
  "SAW|TRI|SINE",
  "ON/OFF|TYPE|SUSTAIN|ATTACK|TONE|LEVEL|ON/OFF|TYPE|DRIVE|BOTTOM|TONE|SOLO SW|SOLO LEVEL|EFFECT LEVEL|DIRECT MIX|CUSTOM TYPE|CUSTOM BOTTOM|CUSTOM TOP|CUSTOM LOW|CUSTOM HIGH|CUSTOM CHAR|ON/OFF|TYPE|GAIN|T-COMP|BASS|MIDDLE|TREBLE|PRESENCE|LEVEL|BRIGHT|GAIN SW|SOLO SW|SOLO LEVEL|SP TYPE|MIC TYPE|MIC DIST|MIC POS|MIC LEVEL|DIRECT MIX|CUSTOM TYPE|CUSTOM BOTTOM|CUSTOM EDGE|CUSTOM EDGE|CUSTOM LOW|CUSTOM LOW|CUSTOM HIGH|CUSTOM CHAR|SPCSTM SIZE|SPCSTM COLOR L|SPCSTM COLOR H|SPCSTM SP NUM|SPCSTM CABINET|TYPE|GAIN|T-COMP|BASS|MIDDLE|TREBLE|PRESENCE|LEVEL|BRIGHT|GAIN SW|SOLO SW|SOLO LEVEL|SP TYPE|MIC TYPE|MIC DIST|MIC POS|MIC LEVEL|DIRECT MIX|CUSTOM TYPE|CUSTOM BOTTOM|CUSTOM EDGE|CUSTOM EDGE|CUSTOM LOW|CUSTOM LOW|CUSTOM HIGH|CUSTOM CHAR|SPCSTM SIZE|SPCSTM COLOR L|SPCSTM COLOR H|SPCSTM SP NUM|SPCSTM CABINET|ON/OFF|LOW CUT|LOW GAIN|LOW-MID FREQ|LOW-MID Q|LOW-MID GAIN|HI-MID FREQ|HI-MID Q|HI-MID GAIN|HIGH GAIN|HIGH CUT|LEVEL|ON/OFF|TYPE|MODE|POLAR- ITY|SENS|FREQ|PEAK|EFFECT LEVEL|DIRECT MIX|MODE|FREQ|PEAK|RATE|DEPTH|EFFECT LEVEL|DIRECT MIX|TYPE|PDL POS|PEDAL MIN|PEDAL MAX|EFFECT LEVEL|DIRECT MIX|TYPE|SUSTAIN|ATTACK|TONE|LEVEL|TYPE|ATTACK|THRES|RATIO|RELEASE|LEVEL|TYPE|DRIVE|BOTTOM|TONE|SOLO SW|SOLO LEVEL|EFFECT LEVEL|DIRECT MIX|31Hz|62Hz|125Hz|250Hz|500Hz|1kHz|2kHz|4kHz|8kHz|16kHz|LEVEL|LOW CUT|LOW GAIN|LOW-MID FREQ|LOW-MID Q|LOW-MID GAIN|HI-MID FREQ|HI-MID Q|HI-MID GAIN|HIGH CUT|HIGH GAIN|LEVEL|TYPE|RESO|LOW|HIGH|LEVEL|TYPE|LOW|HIGH|BODY|LEVEL|SENS|RISE TIME|LEVEL|TONE|SENS|ATTACK|DEPTH|RESO|EFFECT LEVEL|DIRECT MIX|WAVE|CUTOFF|RESO|FILTER SENS|FILTER DECAY|FILTER DEPTH|SYNTH LEVEL|DIRECT MIX|TONE|SENS|DEPTH|RESO|BUZZ|EFFECT LEVEL|DIRECT MIX|RANGE|OCTAVE LEVEL|DIRECT MIX|VOICE|PS1 MODE|PS1 PITCH|PS1 FINE|PS1 PRE DLY|PS1 LEVEL|PS2 MODE|PS2 PITCH|PS2 FINE|PS2 PRE DLY|PS2 LEVEL|PS1 F.BACK|DIRECT MIX|VOICE|HR1 HARMONY|HR1 PRE DLY|HR1 LEVEL|HR2 HARMONY|HR2 PRE DLY|HR2 LEVEL|HR1 F.BACK|DIRECT MIX|HOLD|RISE TIME|EFFECT LEVEL|TYPE|BASS|MIDDLE|MIDDLE FREQ|TREBLE|PRESENCE|LEVEL|TYPE|RATE|DEPTH|MANUAL|RESO|STEP RATE|EFFECT LEVEL|DIRECT MIX|RATE|DEPTH|MANUAL|RESO|SEPA- RATION|LOW CUT|EFFECT LEVEL|DIRECT MIX|WAVE SHAPE|RATE|DEPTH|LEVEL|SPEED SELECT|RATE SLOW|RATE FAST|RISE TIME|FALL TIME|DEPTH|LEVEL|RATE|DEPTH|LEVEL|TYPE|WAVE SHAPE|RATE|DEPTH|POS|LEVEL|PATTERN|RATE|TRIGGER SENS|EFFECT LEVEL|DIRECT MIX|RATE|DEPTH|TRIGGER|RISE TIME|LEVEL|MODE|FREQ|EFFECT LEVEL|DIRECT MIX|MODE|VOWEL1|VOWEL2|SENS|RATE|DEPTH|MANUAL|LEVEL|XOVER FREQ|LOW RATE|LOW DEPTH|LOW PRE DLY|LOW LEVEL|HIGH RATE|HIGH DEPTH|HIGH PRE DLY|HIGH LEVEL|TYPE|DELAY TIME|F.BACK|HIGH CUT|EFFECT LEVEL|DIRECT MIX|TAP TIME|ON/OFF|TYPE|MODE|POLAR- ITY|SENS|FREQ|PEAK|EFFECT LEVEL|DIRECT MIX|MODE|FREQ|PEAK|RATE|DEPTH|EFFECT LEVEL|DIRECT MIX|TYPE|PDL POS|PEDAL MIN|PEDAL MAX|EFFECT LEVEL|DIRECT MIX|TYPE|SUSTAIN|ATTACK|TONE|LEVEL|TYPE|ATTACK|THRES|RATIO|RELEASE|LEVEL|TYPE|DRIVE|BOTTOM|TONE|SOLO SW|SOLO LEVEL|EFFECT LEVEL|DIRECT MIX|31Hz|62Hz|125Hz|250Hz|500Hz|1kHz|2kHz|4kHz|8kHz|16kHz|LEVEL|LOW CUT|LOW GAIN|LOW-MID FREQ|LOW-MID Q|LOW-MID GAIN|HI-MID FREQ|HI-MID Q|HI-MID GAIN|HIGH CUT|HIGH GAIN|LEVEL|TYPE|RESO|LOW|HIGH|LEVEL|TYPE|LOW|HIGH|BODY|LEVEL|SENS|RISE TIME|LEVEL|TONE|SENS|ATTACK|DEPTH|RESO|EFFECT LEVEL|DIRECT MIX|WAVE|CUTOFF|RESO|FILTER SENS|FILTER DECAY|FILTER DEPTH|SYNTH LEVEL|DIRECT MIX|TONE|SENS|DEPTH|RESO|BUZZ|EFFECT LEVEL|DIRECT MIX|RANGE|OCTAVE LEVEL|DIRECT MIX|VOICE|PS1 MODE|PS1 PITCH|PS1 FINE|PS1 PRE DLY|PS1 LEVEL|PS2 MODE|PS2 PITCH|PS2 FINE|PS2 PRE DLY|PS2 LEVEL|PS1 F.BACK|DIRECT MIX|VOICE|HR1 HARMONY|HR1 PRE DLY|HR1 LEVEL|HR2 HARMONY|HR2 PRE DLY|HR2 LEVEL|HR1 F.BACK|DIRECT MIX|HOLD|RISE TIME|EFFECT LEVEL|TYPE|BASS|MIDDLE|MIDDLE FREQ|TREBLE|PRESENCE|LEVEL|TYPE|RATE|DEPTH|MANUAL|RESO|STEP RATE|EFFECT LEVEL|DIRECT MIX|RATE|DEPTH|MANUAL|RESO|SEPA- RATION|LOW CUT|EFFECT LEVEL|DIRECT MIX|WAVE SHAPE|RATE|DEPTH|LEVEL|SPEED SELECT|RATE SLOW|RATE FAST|RISE TIME|FALL TIME|DEPTH|LEVEL|RATE|DEPTH|LEVEL|TYPE|WAVE SHAPE|RATE|DEPTH|POS|LEVEL|PATTERN|RATE|TRIGGER SENS|EFFECT LEVEL|DIRECT MIX|RATE|DEPTH|TRIGGER|RISE TIME|LEVEL|MODE|FREQ|EFFECT LEVEL|DIRECT MIX|MODE|VOWEL1|VOWEL2|SENS|RATE|DEPTH|MANUAL|LEVEL|XOVER FREQ|LOW RATE|LOW DEPTH|LOW PRE DLY|LOW LEVEL|HIGH RATE|HIGH DEPTH|HIGH PRE DLY|HIGH LEVEL|TYPE|DELAY TIME|F.BACK|HIGH CUT|EFFECT LEVEL|DIRECT MIX|TAP TIME|ON/OFF|TYPE|DELAY TIME|F.BACK|HIGH CUT|EFFECT LEVEL|DIRECT MIX|PAN TAP TIME|TIME|F.BACK|HIGH CUT|LEVEL|TIME|F.BACK|HIGH CUT|LEVEL|MOD RATE|MOD DEPTH|ON/OFF|MODE|RATE|DEPTH|PRE DELAY|LOW CUT|HIGH CUT|EFFECT LEVEL|ON/OFF|TYPE|REVERB TIME|PRE DELAY|LOW CUT|HIGH CUT|DENSITY|EFFECT LEVEL|DIRECT MIX|SPRING SENS|ON/OFF|PITCH|PDL POS|EFFECT LEVEL|DIRECT MIX|TYPE|PDL POS|PEDAL MIN|PEDAL MAX|EFFECT LEVEL|DIRECT MIX|VOLUME CURVE|VOLUME MIN|VOLUME MAX|LEVEL|MODE|CHANNEL SELECT|ChA DYNAMIC|ChA DYN SENS|ChA FILTER|ChA CUTOFF|ChB DYNAMIC|ChB DYN SENS|ChB FILTER|ChB CUTOFF|MODE|ChA/B BALANCE|SPREAD|ON/OFF|MODE|SEND LEVEL|RETURN LEVEL|AMP CTL SW|ON/OFF|THRES|RELEASE|DETECT|ON/OFF|THRES|RELEASE|DETECT|ON/OFF|TYPE|PITCH|RISE TIME|FALL TIME|RATE|DEPTH|RISE TIME|FALL TIME|FREQ|RISE TIME|FALL TIME|RING LEVEL|OCTAVE LEVEL|DIRECT MIX|LEVEL|RISE TIME|FALL TIME|LEVEL|RISE TIME|FALL TIME|MODE|DEPTH|RISE TIME|OCTAVE R.TIME|FB LEVEL|OCTAVE FB LEV|VIB RATE|VIB DEPTH|PATCH LEVEL|MASTER LOW|MASTER MID F|MASTER MID Q|MASTER MID G|MASTER HIGH|MASTER BPM|MASTER KEY|TUNER SW|MANUAL MODE SW|ON/OFF|REC/ PLAY|STOP/ PLAY|CLEAR|BPM TAP|DELAY TAP|START/ STOP|MMC PLY /STOP|LEVEL +10|LEVEL +20|LEVEL -10|LEVEL -20|NUMBER INC|NUMBER DEC|BANK INC|BANK DEC|FAV INC|FAV DEC|BODY|LOW|HIGH|LEVEL|SPEED SELECT|RATE SLOW|RATE FAST|DEPTH|RISE TIME|FALL TIME|B/H BALANC|LEVEL|DIRECT MIX|BODY|LOW|HIGH|LEVEL|SPEED SELECT|RATE SLOW|RATE FAST|DEPTH|RISE TIME|FALL TIME|B/H BALANC|LEVEL|DIRECT MIX|MODE|S-TIME|F.BACK|EFFECT LEVEL|TONE|DIRECT MIX|HOLD|UPPER LEVEL|LOWER LEVEL|DIRECT MIX|DETUNE|TONE|DIRECT MIX|DIRECT MIX|DIRECT MIX",
  "OFF|ACCEL|PHRASE LOOP ON/OFF|PHRASE LOOP REC/PLAY|PHRASE LOOP STOP/PLAY|PHRASE LOOP CLEAR|DIVIDER CH SELECT|OD/DS SOLO|A/B SOLO|A&B SOLO|COMP|OD/DS|PREAMP|EQ|FX1|FX2|DELAY|CHORUS|REVERB|PEDAL FX|SEND/RETURN|AMP CONTROL|TUNER|MANUAL MODE|BPM TAP|DELAY TAP|MIDI START|MMC PLAY|LEVEL +10|LEVEL +20|LEVEL -10|LEVEL -20|NUMBER INC|NUMBER DEC|BANK INC|BANK DEC",
  "OFF|ACCEL|PHRASE LOOP ON/OFF|PHRASE LOOP REC/PLAY|PHRASE LOOP STOP/PLAY|PHRASE LOOP CLEAR|DIVIDER CH SELECT|OD/DS SOLO|A/B SOLO|A&B SOLO|COMP|OD/DS|PREAMP|EQ|FX1|FX2|DELAY|CHORUS|REVERB|PEDAL FX|SEND/RETURN|AMP CONTROL|TUNER|MANUAL MODE|BPM TAP|DELAY TAP|MIDI START|MMC PLAY|LEVEL +10|LEVEL +20|LEVEL -10|LEVEL -20|NUMBER INC|NUMBER DEC|BANK INC|BANK DEC|CTL ASSIGN",
  "JC-120|SMALL AMP|COMBO AMP|STACK AMP|JC-120 RETURN|COMBO RETURN|STACK RETURN|LINE/PHONES",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|CRUNCH|NATURAL OD|WARM OD|FAT DS|LEAD DS|METAL DS|OCTAVE FUZZ|BLUES OD|OD-1|T-SCREAM|TURBO OD|DIST|RAT|GUV DS|DST+|METAL ZONE|'60S FUZZ|MUFF FUZZ|CUSTOM|A-DIST",
  "OD-1|OD-2|CRUNCH|DS-1|DS-2|METAL1|METAL2|FUZZ",
  "SINGLE|PAN|STEREO|DUAL-S|DUAL-P|DUAL-L/R|REVERSE|ANALOG|TAPE|MOD",
  "{1~2000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.|BPM 1/1",
  "{1~1000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.|BPM 1/1",
  "AMBIENCE|ROOM|HALL1|HALL2|PLATE|SPRING|MOD",
  "0.1s|0.2s|0.3s|0.4s|0.5s|0.6s|0.7s|0.8s|0.9s|1.0s|1.1s|1.2s|1.3s|1.4s|1.5s|1.6s|1.7s|1.8s|1.9s|2.0s|2.1s|2.2s|2.3s|2.4s|2.5s|2.6s|2.7s|2.8s|2.9s|3.0s|3.1s|3.2s|3.3s|3.4s|3.5s|3.6s|3.7s|3.8s|3.9s|4.0s|4.1s|4.2s|4.3s|4.4s|4.5s|4.6s|4.7s|4.8s|4.9s|5.0s|5.1s|5.2s|5.3s|5.4s|5.5s|5.6s|5.7s|5.8s|5.9s|6.0s|6.1s|6.2s|6.3s|6.4s|6.5s|6.6s|6.7s|6.8s|6.9s|7.0s|7.1s|7.2s|7.3s|7.4s|7.5s|7.6s|7.7s|7.8s|7.9s|8.0s|8.1s|8.2s|8.3s|8.4s|8.5s|8.6s|8.7s|8.8s|8.9s|9.0s|9.1s|9.2s|9.3s|9.4s|9.5s|9.6s|9.7s|9.8s|9.9s|10.0s",
  "{0~500}ms",
  "SLOW1|SLOW2|NORMAL|FAST",
  "SINGLE|DUAL",
  "Ch.A|Ch.B",
  "OFF|POLARITY +|POLARITY -",
  "OFF|LPF|HPF",
  "STEREO|PAN L/R",
  "NORMAL|DIRECT MIX|BRANCH OUT",
  "0|2|4|6|8|10|12|14|16|18|20|22|24|26|28|30|32|34|36|38|40|42|44|46|48|50|52|54|56|58|60|62|64|66|68|70|72|74|76|78|80|82|84|86|88|90|92|94|96|98|100|102|104|106|108|110|112|114|116|118|120|122|124|126|128|130|132|134|136|138|140|142|144|146|148|150|152|154|156|158|160|162|164|166|168|170|172|174|176|178|180|182|184|186|188|190|192|194|196|198|200",
  "INPUT|NS INPUT|FV OUT",
  "S-BEND|LASER BEAM|RING MOD|TWIST|WARP|FEEDBACKER",
  "-3oct|-2oct|-1oct|{+1~4}oct",
  "NORMAL|OSC",
  "JAZZ|BLUES|COUNTRY|SURF ROCK|SOUL FUNK|WEST COAST|ROCK|PUNK ROCK|HARD ROCK|STUDIO|METAL|ACOUSTIC|VOCAL|USER1|USER2|USER3",
  "C (Am)|Db (Bbm)|D (Bm)|Eb (Cm)|E (C#m)|F (Dm)|F# (D#m)|G (Em)|Ab (Fm)|A (F#m)|Bb (Gm)|B (G#m)",
  "1/1|2/1|3/1|4/1|5/1|6/1|7/1|8/1|1/2|2/2|3/2|4/2|5/2|6/2|7/2|8/2|1/4|2/4|3/4|4/4|5/4|6/4|7/4|8/4|1/8|2/8|3/8|4/8|5/8|6/8|7/8|8/8",
  "OFF|ACCEL|PHRASE LOOP ON/OFF|PHRASE LOOP REC/PLAY|PHRASE LOOP STOP/PLAY|PHRASE LOOP CLEAR|DIVIDER CH SELECT|OD/DS SOLO|A/B SOLO|A&B SOLO|COMP|OD/DS|PREAMP|EQ|FX1|FX2|DELAY|CHORUS|REVERB|PEDAL FX|SEND/RETURN|AMP CONTROL|TUNER|MANUAL MODE|BPM TAP|DELAY TAP|MIDI START|MMC PLAY|LEVEL +10|LEVEL +20|LEVEL -10|LEVEL -20|NUMBER INC|NUMBER DEC|BANK INC|BANK DEC|LED ON/OFF",
  "OFF|FOOT VOLUME|PEDAL BEND|WAH|PB/FV|WAH/FV",
  "OFF|FOOT VOLUME",
  "MUTE|{+-19~20}dB",
  "0%|2%|4%|6%|8%|10%|12%|14%|16%|18%|20%|22%|24%|26%|28%|30%|32%|34%|36%|38%|40%|42%|44%|46%|48%|50%|52%|54%|56%|58%|60%|62%|64%|66%|68%|70%|72%|74%|76%|78%|80%|82%|84%|86%|88%|90%|92%|94%|96%|98%|100%|102%|104%|106%|108%|110%|112%|114%|116%|118%|120%|122%|124%|126%|128%|130%|132%|134%|136%|138%|140%|142%|144%|146%|148%|150%|152%|154%|156%|158%|160%|162%|164%|166%|168%|170%|172%|174%|176%|178%|180%|182%|184%|186%|188%|190%|192%|194%|196%|198%|200%",
  "-10dB|+4dB",
  "{1~16}",
  "WAIT|IMMEDIATE",
  "OFF|TUNER|Ch.A/B|OD SOLO|A/B SOLO|A&B SOLO",
  "U01|U02|U03|U04|U05|U06|U07|U08|U09|U10|U11|U12|U13|U14|U15|U16|U17|U18|U19|U20|U21|U22|U23|U24|U25|U26|U27|U28|U29|U30|U31|U32|U33|U34|U35|U36|U37|U38|U39|U40|U41|U42|U43|U44|U45|U46|U47|U48|U49|U50|P01|P02|P03|P04|P05|P06|P07|P08|P09|P10|P11|P12|P13|P14|P15|P16|P17|P18|P19|P20|P21|P22|P23|P24|P25|P26|P27|P28|P29|P30|P31|P32|P33|P34|P35|P36|P37|P38|P39|P40|P41|P42|P43|P44|P45|P46|P47|P48|P49|P50",
  "OFF|TUNER",
  "{435~445}Hz",
  "MUTE|BYPASS|THRU",
  "MONO|POLY",
  "REGULAR|DROP D",
  "{+-5~5}",
  "PATCH|SYSTEM",
  "PATCH|SYSTEM1|SYSTEM2|SYSTEM3",
  "NORMAL|DRY OUT|REAMP",
  "DISABLE|ENABLE",
  "PERFORM|PATCH EDIT",
  "OFF|PHRASE LOOP",
  "MONO|STEREO",
  "REC→PLAY|REC→DUB",
  "OFF|PATCH|COMP sustain|COMP attack|COMP level|OD/DS drive|OD/DS tone|OD/DS effect level|OD/DS solo level|PREAMP A type|PREAMP A gain|PREAMP A level|PREAMP A bass|PREAMP A mid|PREAMP A treble|PREAMP A presence|PREAMP A solo level|PREAMP A mic level|PREAMP B type|PREAMP B gain|PREAMP B level|PREAMP B bass|PREAMP B mid|PREAMP B treble|PREAMP B presence|PREAMP B solo level|PREAMP B mic level|EQ low cut|EQ low|EQ lo-mid|EQ hi-mid|EQ high|EQ high cut|DELAY time|DELAY feedback|DELAY high cut|DELAY effect level|DELAY D1 time|DELAY D1 feedback|DELAY D1 high cut|DELAY D1 level|DELAY D2 time|DELAY D2 feedback|DELAY D2 high cut|DELAY D2 level|CHORUS rate|CHORUS depth|CHORUS pre delay|CHORUS effect level|REVERB time|REVERB high cut|REVERB effect level|MASTER low|MASTER mid|MASTER high|PATCH level|PEDAL wah level|PEDAL bend level|DIVIDER channel|SEND/RETURN send level|SEND/RETURN return level|NS1 thresh|NS1 release|NS2 thresh|NS2 release|GLOBAL EQ low|GLOBAL EQ mid|GLOBAL EQ high|USB mix level|ACCEL|OD/DS solo sw|PREAMP A/B solo sw|PREAMP A&B solo sw|COMP|OD/DS|PREAMP|EQ|FX1|FX2|REVERB|PEDAL FX|CHORUS|DELAY",
  "OFF|FOOT VOLUME|PEDAL BEND|WAH|PB/FV|WAH/FV|PATCH LEVEL",
  "MULTI|SINGLE",
  "FEEL1|FEEL2|FEEL3|FEEL4|NO DYNAMICS|STRUM",
  "OFF|TYPE1|TYPE2|TYPE3",
  "Ch.1|Ch.2|Ch.3|Ch.4|Ch.5|Ch.6|Ch.7|Ch.8|Ch.9|Ch.10|Ch.11|Ch.12|Ch.13|Ch.14|Ch.15|Ch.16",
  "Ch.1|Ch.2|Ch.3|Ch.4|Ch.5|Ch.6|Ch.7|Ch.8|Ch.9|Ch.10|Ch.11|Ch.12|Ch.13|Ch.14|Ch.15|Ch.16|RX",
  "AUTO|INTERNAL",
  "USB (AUTO)|MIDI",
  "USB/MIDI|USB",
  "FIX|PROG",
  "OFF|CC#1|CC#2|CC#3|CC#4|CC#5|CC#6|CC#7|CC#8|CC#9|CC#10|CC#11|CC#12|CC#13|CC#14|CC#15|CC#16|CC#17|CC#18|CC#19|CC#20|CC#21|CC#22|CC#23|CC#24|CC#25|CC#26|CC#27|CC#28|CC#29|CC#30|CC#31|CC#64|CC#65|CC#66|CC#67|CC#68|CC#69|CC#70|CC#71|CC#72|CC#73|CC#74|CC#75|CC#76|CC#77|CC#78|CC#79|CC#80|CC#81|CC#82|CC#83|CC#84|CC#85|CC#86|CC#87|CC#88|CC#89|CC#90|CC#91|CC#92|CC#93|CC#94|CC#95",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|CRUNCH|NATURAL OD|WARM OD|FAT DS|LEAD DS|METAL DS|OCTAVE FUZZ|A-DIST|BLUES OD|OD-1|T-SCREAM|TURBO OD|DIST|RAT|GUV DS|DST+|METAL ZONE|'60S FUZZ|MUFF FUZZ|CUSTOM",
  "NATURAL CLEAN|FULL RANGE|COMBO CRUNCH|STACK CRUNCH|HiGAIN STACK|POWER DRIVE|EXTREME LEAD|CORE METAL|JC-120|CLEAN TWIN|PRO CRUNCH|TWEED|DELUXE CRUNCH|VO DRIVE|VO LEAD|MATCH DRIVE|BG LEAD|BG DRIVE|MS1959 I|MS1959 I+II|R-FIER VINTAGE|R-FIER MODERN|T-AMP LEAD|SLDN|5150 DRIVE|BGNR UB|ORNG RV|CUSTOM",
  "T.WAH|AUTO WAH|SUB WAH|ADV. COMP|LIMITER|SUB OD/DS|GRAPHIC EQ|PARAMETRIC EQ|TONE MODIFY|GUITAR SIM|AC. GUITAR SIM|SLOW GEAR|DEFRETTER|WAVE SYNTH|SITAR SIM|OCTAVE|PITCH SHIFTER|HARMONIST|SOUND HOLD|AC. PROCESSOR|PHASER|FLANGER|TREMOLO|ROTARY 1|ROTARY 2|UNI-V|PAN|SLICER|VIBRATO|RING MOD|HUMANIZER|2X2 CHORUS|SUB DELAY",
  "T.WAH|AUTO WAH|SUB WAH|ADV. COMP|LIMITER|SUB OD/DS|GRAPHIC EQ|PARAMETRIC EQ|TONE MODIFY|GUITAR SIM|AC. GUITAR SIM|SLOW GEAR|DEFRETTER|WAVE SYNTH|SITAR SIM|OCTAVE|PITCH SHIFTER|HARMONIST|OVERTONE|SOUND HOLD|AC. PROCESSOR|PHASER|FLANGER|TREMOLO|ROTARY 1|ROTARY 2|UNI-V|PAN|SLICER|VIBRATO|RING MOD|HUMANIZER|2X2 CHORUS|SUB DELAY|TERA ECHO",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|CRUNCH|NATURAL OD|WARM OD|FAT DS|LEAD DS|METAL DS|OCTAVE FUZZ|A-DIST|BLUES OD|OD-1|T-SCREAM|TURBO OD|DIST|RAT|GUV DS|DST+|METAL ZONE|'60S FUZZ|MUFF FUZZ",
];

// The patch: [key, title, parameters]; offsets from the start of the patch
export const BLOCKS = [
  ["out", "Output", [
    [16,1,0,7,0,"Output select",63],
  ]],
  ["comp", "Compressor", [
    [32,1,0,1,0,"On",9], [33,1,0,7,0,"Type",4], [34,1,0,100,50,"Sustain",null], [35,1,0,100,50,"Attack",null], [36,1,0,100,50,"Tone",5], [37,1,0,100,50,"Level",null],
  ]],
  ["od", "OD/DS", [
    [48,1,0,1,0,"On",9], [49,1,0,22,11,"Type",64], [50,1,0,120,50,"Drive",null], [51,1,0,100,50,"Bottom",5], [52,1,0,100,50,"Tone",5], [53,1,0,1,0,"Solo switch",9],
    [54,1,0,100,50,"Solo level",null], [55,1,0,100,50,"Effect level",null], [56,1,0,100,0,"Direct mix",null], [57,1,0,7,0,"Custom type",65],
    [58,1,0,100,50,"Custom bottom",5], [59,1,0,100,50,"Custom top",5], [60,1,0,100,50,"Custom low",5], [61,1,0,100,50,"Custom high",5],
    [62,1,0,100,50,"Custom character",5],
  ]],
  ["eq", "Equalizer", [
    [176,1,0,1,0,"On",9], [177,1,0,17,0,"Low cut",12], [178,1,0,40,20,"Low gain",11], [179,1,0,27,14,"Low-mid freq",13], [180,1,0,5,1,"Low-mid Q",14],
    [181,1,0,40,20,"Low-mid gain",11], [182,1,0,27,23,"High-mid freq",13], [183,1,0,5,1,"High-mid Q",14], [184,1,0,40,20,"High-mid gain",11],
    [185,1,0,40,20,"High gain",11], [186,1,0,14,14,"High cut",15], [187,1,0,40,20,"Level",11],
  ]],
  ["dly", "Delay", [
    [736,1,0,1,0,"On",9], [737,1,0,9,0,"Type",66], [738,2,1,2013,400,"Delay time",67], [740,1,0,100,20,"Feedback",null], [741,1,0,14,14,"High cut",15],
    [742,1,0,120,50,"Effect level",null], [743,1,0,100,100,"Direct mix",null], [744,1,0,100,50,"Tap time",40], [745,2,1,1013,100,"D1 time",68],
    [747,1,0,100,20,"D1 feedback",null], [748,1,0,14,14,"D1 high cut",15], [749,1,0,120,50,"D1 level",null], [750,2,1,1013,400,"D2 time",68],
    [752,1,0,100,20,"D2 feedback",null], [753,1,0,14,14,"D2 high cut",15], [754,1,0,120,50,"D2 level",null], [755,1,0,100,40,"Mod rate",null],
    [756,1,0,100,50,"Mod depth",null],
  ]],
  ["cho", "Chorus", [
    [768,1,0,1,0,"On",9], [769,1,0,2,0,"Mode",42], [770,1,0,113,40,"Rate",2], [771,1,0,100,50,"Depth",null], [772,1,0,80,8,"Pre delay",37], [773,1,0,17,0,"Low cut",12],
    [774,1,0,14,14,"High cut",15], [775,1,0,100,100,"Effect level",null], [776,1,0,100,100,"Direct mix",null],
  ]],
  ["rev", "Reverb", [
    [784,1,0,1,0,"On",9], [785,1,0,6,4,"Type",69], [786,1,0,99,24,"Reverb time",70], [787,2,0,500,0,"Pre delay",71], [789,1,0,17,10,"Low cut",12],
    [790,1,0,14,8,"High cut",15], [791,1,0,10,8,"Density",null], [792,1,0,100,35,"Effect level",null], [793,1,0,100,100,"Direct mix",null],
    [794,1,0,100,50,"Spring sens",null],
  ]],
  ["pfx", "Pedal FX", [
    [800,1,0,1,0,"On",9],
  ]],
  ["pb", "Pedal bend", [
    [802,1,0,48,36,"Pitch",22], [803,1,0,100,0,"Pedal position",null], [804,1,0,100,100,"Effect level",null], [805,1,0,100,0,"Direct mix",null],
  ]],
  ["wah", "Wah", [
    [806,1,0,5,0,"Type",3], [807,1,0,100,100,"Pedal position",null], [808,1,0,100,0,"Pedal min",null], [809,1,0,100,100,"Pedal max",null],
    [810,1,0,100,100,"Effect level",null], [811,1,0,100,0,"Direct mix",null],
  ]],
  ["fv", "Foot volume", [
    [816,1,0,3,2,"Volume curve",72], [817,1,0,100,0,"Volume min",null], [818,1,0,100,100,"Volume max",null], [819,1,0,100,100,"Level",null],
  ]],
  ["div", "Divider", [
    [832,1,0,1,0,"Mode",73], [833,1,0,1,0,"CH select",74], [834,1,0,2,0,"Ch.A dynamic",75], [835,1,0,100,50,"Ch.A dynamic sens",null], [836,1,0,2,0,"Ch.A filter",76],
    [837,1,0,16,9,"Ch.A cutoff freq",36], [838,1,0,2,0,"Ch.B dynamic",75], [839,1,0,100,50,"Ch.B dynamic sens",null], [840,1,0,2,0,"Ch.B filter",76],
    [841,1,0,16,9,"Ch.B cutoff freq",36],
  ]],
  ["mix", "Mixer", [
    [848,1,0,1,0,"Mode",77], [849,1,0,100,50,"Ch.A/B balance",41], [850,1,0,100,0,"Spread",null],
  ]],
  ["sr", "Send/return", [
    [853,1,0,1,0,"On",9], [854,1,0,2,0,"Mode",78], [855,1,0,100,50,"Send level",79], [856,1,0,100,50,"Return level",79], [857,1,0,100,0,"Adjust",null],
  ]],
  ["amp", "Amp control", [
    [864,1,0,1,0,"Amp control",9],
  ]],
  ["ns1", "Noise suppressor 1", [
    [867,1,0,1,1,"On",9], [868,1,0,100,30,"Threshold",null], [869,1,0,100,30,"Release",null], [870,1,0,2,0,"Detect",80],
  ]],
  ["ns2", "Noise suppressor 2", [
    [872,1,0,1,1,"On",9], [873,1,0,100,30,"Threshold",null], [874,1,0,100,30,"Release",null], [875,1,0,2,0,"Detect",80],
  ]],
  ["acc", "ACCEL", [
    [880,1,0,5,2,"Type",81],
  ]],
  ["sb", "S-BEND", [
    [881,1,0,6,4,"Pitch",82], [882,1,0,100,50,"Rise time",null], [883,1,0,100,5,"Fall time",null],
  ]],
  ["lb", "LASER BEAM", [
    [884,1,0,100,50,"Rate",null], [885,1,0,100,50,"Depth",null], [886,1,0,100,50,"Rise time",null], [887,1,0,100,5,"Fall time",null],
  ]],
  ["rm", "RING MOD", [
    [888,1,0,100,70,"Freq",null], [889,1,0,100,50,"Rise time",null], [890,1,0,100,5,"Fall time",null], [891,1,0,100,100,"Ring level",null],
    [892,1,0,100,50,"Octave level",null], [893,1,0,100,50,"Direct mix",null],
  ]],
  ["tw", "TWIST", [
    [894,1,0,100,100,"Level",null], [895,1,0,100,50,"Rise time",null], [896,1,0,100,5,"Fall time",null],
  ]],
  ["wp", "WARP", [
    [897,1,0,100,100,"Level",null], [898,1,0,100,50,"Rise time",null], [899,1,0,100,5,"Fall time",null],
  ]],
  ["fb", "FEEDBACKER", [
    [900,1,0,1,0,"Mode",83], [901,1,0,100,50,"Depth",null], [902,1,0,100,70,"Rise time",null], [903,1,0,100,85,"Octave rise time",null],
    [904,1,0,100,50,"Feedback level",null], [905,1,0,100,30,"Octave feedback level",null], [906,1,0,100,85,"Vibrato rate",null], [907,1,0,100,8,"Vibrato depth",null],
  ]],
  ["mst", "Master", [
    [911,1,0,15,13,"Category",84], [912,1,0,100,50,"Patch level",79], [913,1,0,40,20,"Low gain",11], [914,1,0,27,16,"Mid freq",13], [915,1,0,5,1,"Mid Q",14],
    [916,1,0,40,20,"Mid gain",11], [917,1,0,40,20,"High gain",11], [918,2,40,250,120,"BPM",null], [920,1,0,11,0,"Key",85], [921,1,0,31,19,"Beat",86],
    [922,1,0,1,0,"Pitch detection",9],
  ]],
  ["man", "Manual mode", [
    [960,1,0,35,14,"Bank down",61], [961,1,0,35,15,"Bank up",61], [962,1,0,35,10,"Number pedal 1",61], [963,1,0,35,11,"Number pedal 2",61],
    [964,1,0,35,16,"Number pedal 3",61], [965,1,0,35,17,"Number pedal 4",61], [966,1,0,36,0,"Phrase loop",62], [967,1,0,36,1,"ACCEL ctrl",62],
  ]],
  ["ctl", "ACCEL/CTL pedal", [
    [976,1,0,36,1,"Function",87], [977,1,0,1,0,"Min",9], [978,1,0,1,1,"Max",9], [979,1,0,1,0,"Switch action",56],
  ]],
  ["esw", "EXP pedal switch", [
    [992,1,0,35,19,"Function",61], [993,1,0,1,0,"Min",9], [994,1,0,1,1,"Max",9], [995,1,0,1,1,"Switch action",56],
  ]],
  ["sc1", "SUB CTL1", [
    [1008,1,0,35,0,"Function",61], [1009,1,0,1,0,"Min",9], [1010,1,0,1,1,"Max",9], [1011,1,0,1,1,"Switch action",56],
  ]],
  ["sc2", "SUB CTL2", [
    [1024,1,0,35,0,"Function",61], [1025,1,0,1,0,"Min",9], [1026,1,0,1,1,"Max",9], [1027,1,0,1,1,"Switch action",56],
  ]],
  ["exp", "EXP pedal", [
    [1040,1,0,5,5,"Function",88], [1041,1,0,100,0,"Patch level min",79], [1042,1,0,100,50,"Patch level max",79],
  ]],
  ["sex", "SUB EXP pedal", [
    [1056,1,0,1,0,"Function",89], [1057,1,0,100,0,"Patch level min",79], [1058,1,0,100,50,"Patch level max",79],
  ]],
  ["asc", "Assigns", [
    [1328,1,0,100,50,"Input sensitivity",null], [1329,1,0,1,0,"Phrase loop pedal LED",9], [1330,1,0,1,0,"ACCEL/CTL pedal LED",9],
  ]],
];

// A preamp (A at 50h, B at 80h, and the six of the system settings)
export const PREAMP = [
  [0,1,0,1,1,"On",9], [1,1,0,27,0,"Type",43], [2,1,0,120,50,"Gain",null], [3,1,0,20,10,"T-Comp",44], [4,1,0,100,50,"Bass",null], [5,1,0,100,50,"Middle",null],
  [6,1,0,100,50,"Treble",null], [7,1,0,100,0,"Presence",null], [8,1,0,100,50,"Level",null], [9,1,0,1,0,"Bright",9], [10,1,0,2,1,"Gain switch",45],
  [11,1,0,1,0,"Solo switch",9], [12,1,0,100,50,"Solo level",null], [13,1,0,9,1,"Speaker type",46], [14,1,0,4,1,"Mic type",47], [15,1,0,1,1,"Mic distance",48],
  [16,1,0,10,5,"Mic position",49], [17,1,0,100,100,"Mic level",null], [18,1,0,100,0,"Direct mix",null], [19,1,0,6,0,"Custom type",50], [20,1,0,100,50,"Custom bottom",5],
  [21,1,0,100,50,"Custom edge",5], [22,1,0,10,5,"Custom bass freq",51], [23,1,0,10,5,"Custom treble freq",51], [24,1,0,100,50,"Custom preamp low",5],
  [25,1,0,100,50,"Custom preamp high",5], [26,1,0,100,50,"Custom character",5], [27,1,0,10,7,"Speaker size",52], [28,1,0,20,10,"Speaker colour low",44],
  [29,1,0,20,10,"Speaker colour high",44], [30,1,0,3,2,"Speakers",53], [31,1,0,1,0,"Cabinet",54],
];
export const SYSTEM_PREAMPS = [144,176,208,240,272,304];

// The effects of FX1 and FX2 by type: [name, offset in FX1 (null: not there), offset in FX2, parameters]
export const FX_KINDS = [
  ["T.WAH", 204, 472, [
    [0,1,0,1,1,"Mode",0], [1,1,0,1,1,"Polarity",1], [2,1,0,100,50,"Sens",null], [3,1,0,100,30,"Freq",null], [4,1,0,100,50,"Peak",null], [5,1,0,100,0,"Direct mix",null],
    [6,1,0,100,50,"Effect level",null],
  ]],
  ["AUTO WAH", 212, 480, [
    [0,1,0,1,1,"Mode",0], [1,1,0,100,30,"Freq",null], [2,1,0,100,50,"Peak",null], [3,1,0,113,50,"Rate",2], [4,1,0,100,50,"Depth",null], [5,1,0,100,0,"Direct mix",null],
    [6,1,0,100,50,"Effect level",null],
  ]],
  ["SUB WAH", 220, 488, [
    [0,1,0,5,0,"Type",3], [1,1,0,100,100,"Pedal position",null], [2,1,0,100,0,"Pedal min",null], [3,1,0,100,100,"Pedal max",null], [4,1,0,100,100,"Effect level",null],
    [5,1,0,100,0,"Direct mix",null],
  ]],
  ["ADV. COMP", 227, 495, [
    [0,1,0,7,0,"Type",4], [1,1,0,100,50,"Sustain",null], [2,1,0,100,50,"Attack",null], [3,1,0,100,50,"Tone",5], [4,1,0,100,50,"Level",null],
  ]],
  ["LIMITER", 233, 501, [
    [0,1,0,2,0,"Type",6], [1,1,0,100,0,"Attack",null], [2,1,0,100,60,"Threshold",null], [3,1,0,17,11,"Ratio",7], [4,1,0,100,20,"Release",null],
    [5,1,0,100,25,"Level",null],
  ]],
  ["SUB OD/DS", 194, 462, [
    [0,1,0,null,11,"Type",[8,10]], [1,1,0,120,50,"Drive",null], [2,1,0,100,50,"Bottom",5], [3,1,0,100,50,"Tone",5], [4,1,0,1,0,"Solo switch",9],
    [5,1,0,100,50,"Solo level",null], [6,1,0,100,50,"Effect level",null], [7,1,0,100,0,"Direct mix",null],
  ]],
  ["GRAPHIC EQ", 240, 508, [
    [0,1,0,40,20,"31 Hz",11], [1,1,0,40,20,"62 Hz",11], [2,1,0,40,20,"125 Hz",11], [3,1,0,40,20,"250 Hz",11], [4,1,0,40,20,"500 Hz",11], [5,1,0,40,20,"1 kHz",11],
    [6,1,0,40,20,"2 kHz",11], [7,1,0,40,20,"4 kHz",11], [8,1,0,40,20,"8 kHz",11], [9,1,0,40,20,"16 kHz",11], [10,1,0,40,20,"Level",11],
  ]],
  ["PARAMETRIC EQ", 252, 520, [
    [0,1,0,17,0,"Low cut",12], [1,1,0,40,20,"Low gain",11], [2,1,0,27,14,"Low-mid freq",13], [3,1,0,5,1,"Low-mid Q",14], [4,1,0,40,20,"Low-mid gain",11],
    [5,1,0,27,23,"High-mid freq",13], [6,1,0,5,1,"High-mid Q",14], [7,1,0,40,20,"High-mid gain",11], [8,1,0,40,20,"High gain",11], [9,1,0,14,14,"High cut",15],
    [10,1,0,40,20,"Level",11],
  ]],
  ["TONE MODIFY", 264, 532, [
    [0,1,0,7,0,"Type",16], [1,1,0,100,50,"Resonance",null], [2,1,0,100,50,"Low",5], [3,1,0,100,50,"High",5], [4,1,0,100,50,"Level",null],
  ]],
  ["GUITAR SIM", 270, 538, [
    [0,1,0,7,0,"Type",17], [1,1,0,100,50,"Low",5], [2,1,0,100,50,"High",5], [3,1,0,100,50,"Level",null], [4,1,0,100,50,"Body",null],
  ]],
  ["SLOW GEAR", 276, 544, [
    [0,1,0,100,40,"Sens",null], [1,1,0,100,50,"Rise time",null], [2,1,0,100,50,"Level",null],
  ]],
  ["DEFRETTER", 280, 548, [
    [0,1,0,100,50,"Tone",5], [1,1,0,100,50,"Sens",null], [2,1,0,100,70,"Attack",null], [3,1,0,100,0,"Depth",null], [4,1,0,100,50,"Resonance",null],
    [5,1,0,100,100,"Effect level",null], [6,1,0,100,0,"Direct mix",null],
  ]],
  ["WAVE SYNTH", 288, 556, [
    [0,1,0,1,0,"Wave",18], [1,1,0,100,40,"Cutoff",null], [2,1,0,100,30,"Resonance",null], [3,1,0,100,40,"Filter sens",null], [4,1,0,100,50,"Filter decay",null],
    [5,1,0,100,50,"Filter depth",null], [6,1,0,100,25,"Synth level",null], [7,1,0,100,0,"Direct mix",null],
  ]],
  ["SITAR SIM", 297, 565, [
    [0,1,0,100,50,"Tone",5], [1,1,0,100,50,"Sens",null], [2,1,0,100,50,"Depth",null], [3,1,0,100,32,"Resonance",null], [4,1,0,100,40,"Buzz",null],
    [5,1,0,100,100,"Effect level",null], [6,1,0,100,0,"Direct mix",null],
  ]],
  ["OCTAVE", 305, 573, [
    [0,1,0,3,0,"Range",19], [1,1,0,100,100,"Octave level",null], [2,1,0,100,100,"Direct mix",null],
  ]],
  ["PITCH SHIFTER", 309, 577, [
    [0,1,0,2,0,"Voice",20], [1,1,0,3,1,"PS1 mode",21], [2,1,0,48,24,"PS1 pitch",22], [3,1,0,100,60,"PS1 fine",5], [4,2,0,307,0,"PS1 pre delay",23],
    [6,1,0,100,100,"PS1 level",null], [7,1,0,3,1,"PS2 mode",21], [8,1,0,48,24,"PS2 pitch",22], [9,1,0,100,40,"PS2 fine",5], [10,2,0,307,0,"PS2 pre delay",23],
    [12,1,0,100,100,"PS2 level",null], [13,1,0,100,0,"PS1 feedback",null], [14,1,0,100,100,"Direct mix",null],
  ]],
  ["HARMONIST", 325, 593, [
    [0,1,0,2,0,"Voice",20], [1,1,0,29,12,"HR1 harmony",24], [2,2,0,307,0,"HR1 pre delay",23], [4,1,0,100,100,"HR1 level",null], [5,1,0,29,21,"HR2 harmony",24],
    [6,2,0,307,0,"HR2 pre delay",23], [8,1,0,100,100,"HR2 level",null], [9,1,0,100,0,"HR1 feedback",null], [10,1,0,100,100,"Direct mix",null],
    [11,1,0,48,24,"HR1 C", "s0"], [12,1,0,48,24,"HR1 Db", "s1"], [13,1,0,48,24,"HR1 D", "s2"], [14,1,0,48,24,"HR1 Eb", "s3"], [15,1,0,48,24,"HR1 E", "s4"],
    [16,1,0,48,24,"HR1 F", "s5"], [17,1,0,48,24,"HR1 F#", "s6"], [18,1,0,48,24,"HR1 G", "s7"], [19,1,0,48,24,"HR1 Ab", "s8"], [20,1,0,48,24,"HR1 A", "s9"],
    [21,1,0,48,24,"HR1 Bb", "s10"], [22,1,0,48,24,"HR1 B", "s11"], [23,1,0,48,24,"HR2 C", "s0"], [24,1,0,48,24,"HR2 Db", "s1"], [25,1,0,48,24,"HR2 D", "s2"],
    [26,1,0,48,24,"HR2 Eb", "s3"], [27,1,0,48,24,"HR2 E", "s4"], [28,1,0,48,24,"HR2 F", "s5"], [29,1,0,48,24,"HR2 F#", "s6"], [30,1,0,48,24,"HR2 G", "s7"],
    [31,1,0,48,24,"HR2 Ab", "s8"], [32,1,0,48,24,"HR2 A", "s9"], [33,1,0,48,24,"HR2 Bb", "s10"], [34,1,0,48,24,"HR2 B", "s11"],
  ]],
  ["SOUND HOLD", 361, 629, [
    [0,1,0,1,0,"Hold",9], [1,1,0,100,50,"Rise time",null], [2,1,0,120,50,"Effect level",null],
  ]],
  ["AC. PROCESSOR", 365, 633, [
    [0,1,0,3,1,"Type",25], [1,1,0,100,50,"Bass",5], [2,1,0,100,50,"Middle",5], [3,1,0,27,16,"Middle freq",13], [4,1,0,100,50,"Treble",5], [5,1,0,100,50,"Presence",5],
    [6,1,0,100,50,"Level",null],
  ]],
  ["PHASER", 373, 641, [
    [0,1,0,3,0,"Type",26], [1,1,0,113,70,"Rate",2], [2,1,0,100,50,"Depth",null], [3,1,0,100,55,"Manual",null], [4,1,0,100,0,"Resonance",null],
    [5,1,0,114,0,"Step rate",27], [6,1,0,100,100,"Effect level",null], [7,1,0,100,0,"Direct mix",null],
  ]],
  ["FLANGER", 382, 650, [
    [0,1,0,113,25,"Rate",2], [1,1,0,100,50,"Depth",null], [2,1,0,100,75,"Manual",null], [3,1,0,100,80,"Resonance",null], [4,1,0,100,0,"Separation",null],
    [5,1,0,10,0,"Low cut",28], [6,1,0,100,100,"Effect level",null], [7,1,0,100,0,"Direct mix",null],
  ]],
  ["TREMOLO", 391, 659, [
    [0,1,0,100,100,"Wave shape",null], [1,1,0,113,85,"Rate",2], [2,1,0,100,50,"Depth",null], [3,1,0,100,50,"Level",null],
  ]],
  ["ROTARY 1", 396, 664, [
    [0,1,0,1,1,"Speed select",29], [1,1,0,113,30,"Rate slow",2], [2,1,0,113,85,"Rate fast",2], [3,1,0,100,50,"Rise time",null], [4,1,0,100,50,"Fall time",null],
    [5,1,0,100,50,"Depth",null], [6,1,0,100,50,"Level",null],
  ]],
  ["UNI-V", 404, 672, [
    [0,1,0,113,70,"Rate",2], [1,1,0,100,50,"Depth",null], [2,1,0,100,100,"Level",null],
  ]],
  ["PAN", 408, 676, [
    [0,1,0,1,0,"Type",30], [1,1,0,100,50,"Position",31], [2,1,0,100,0,"Wave shape",null], [3,1,0,113,40,"Rate",2], [4,1,0,100,100,"Depth",null],
    [5,1,0,100,50,"Level",null],
  ]],
  ["SLICER", 415, 683, [
    [0,1,0,19,0,"Pattern",32], [1,1,0,113,50,"Rate",2], [2,1,0,100,50,"Trigger sens",null], [3,1,0,100,50,"Effect level",null], [4,1,0,100,0,"Direct mix",null],
  ]],
  ["VIBRATO", 421, 689, [
    [0,1,0,113,80,"Rate",2], [1,1,0,100,45,"Depth",null], [2,1,0,1,1,"Trigger",9], [3,1,0,100,80,"Rise time",null], [4,1,0,100,50,"Level",null],
  ]],
  ["RING MOD", 427, 695, [
    [0,1,0,1,0,"Mode",33], [1,1,0,100,50,"Freq",null], [2,1,0,100,100,"Effect level",null], [3,1,0,100,100,"Direct mix",null],
  ]],
  ["HUMANIZER", 432, 700, [
    [0,1,0,1,1,"Mode",34], [1,1,0,4,0,"Vowel 1",35], [2,1,0,4,2,"Vowel 2",35], [3,1,0,100,50,"Sens",null], [4,1,0,113,50,"Rate",2], [5,1,0,100,100,"Depth",null],
    [6,1,0,100,50,"Manual",null], [7,1,0,100,100,"Level",null],
  ]],
  ["2X2 CHORUS", 441, 709, [
    [0,1,0,16,9,"Crossover freq",36], [1,1,0,113,30,"Low rate",2], [2,1,0,100,40,"Low depth",null], [3,1,0,80,16,"Low pre delay",37], [4,1,0,100,50,"Low level",null],
    [5,1,0,113,40,"High rate",2], [6,1,0,100,50,"High depth",null], [7,1,0,80,8,"High pre delay",37], [8,1,0,100,100,"High level",null], [9,1,0,100,100,"Direct mix",null],
  ]],
  ["SUB DELAY", 451, 719, [
    [0,1,0,1,0,"Type",38], [1,2,1,1007,400,"Delay time",39], [3,1,0,100,20,"Feedback",null], [4,1,0,14,14,"High cut",15], [5,1,0,120,50,"Effect level",null],
    [6,1,0,100,100,"Direct mix",null], [7,1,0,100,50,"Tap time",40],
  ]],
  ["AC. GUITAR SIM", 2064, 2079, [
    [0,1,0,100,50,"High",5], [1,1,0,100,50,"Body",null], [2,1,0,100,50,"Low",5], [4,1,0,100,50,"Level",null],
  ]],
  ["ROTARY 2", 2070, 2085, [
    [0,1,0,100,50,"Rotor/horn balance",41], [1,1,0,1,1,"Speed select",29], [2,1,0,113,50,"Rate slow",2], [3,1,0,113,50,"Rate fast",2], [4,1,0,100,50,"Rise time",null],
    [5,1,0,100,50,"Fall time",null], [6,1,0,100,50,"Depth",null], [7,1,0,100,50,"Level",null], [8,1,0,100,0,"Direct mix",null],
  ]],
  ["TERA ECHO", null, 2095, [
    [0,1,0,2,1,"Mode",42], [1,1,0,100,50,"Spread time",null], [2,1,0,100,50,"Feedback",null], [3,1,0,100,50,"Tone",5], [4,1,0,100,50,"Effect level",null],
    [5,1,0,100,100,"Direct mix",null], [6,1,0,1,0,"Hold",9],
  ]],
  ["OVERTONE", null, 2103, [
    [0,1,0,100,50,"Detune",null], [1,1,0,100,50,"Tone",5], [2,1,0,100,100,"Upper level",null], [3,1,0,100,100,"Lower level",null], [4,1,0,100,100,"Direct mix",null],
  ]],
];

// One control assignment (eight, 32 bytes apart from 430h)
export const ASSIGN = [
  [0,1,0,1,0,"On",9], [1,2,0,684,6,"Target",null], [3,2,0,16383,0,"Target min",null], [5,2,0,16383,1,"Target max",null], [7,1,0,73,3,"Source",55],
  [8,1,0,1,1,"Switch action",56], [9,1,0,126,0,"Active from",null], [10,1,1,127,127,"Active to",null], [11,1,0,72,6,"Internal pedal trigger",57],
  [12,1,0,100,30,"Internal pedal time",null], [13,1,0,2,0,"Internal pedal curve",58], [14,1,0,113,20,"Wave pedal rate",2], [15,1,0,2,1,"Wave shape",59],
];

// The elements of the chain by number; the default order
export const CHAIN = ["COMP", "SEND/RETURN", "PREAMP A", "PREAMP B", "EQ", "FX1", "FX2", "DELAY", "CHORUS", "REVERB", "ACCEL", "PEDAL FX", "FOOT VOLUME", "NS1", "NS2", "OD/DS", "USB", "DIVIDER", "CHANNEL B", "MIXER"];
export const CHAIN_ORDER = [5,0,11,15,1,17,2,13,18,3,14,19,4,12,6,7,8,10,9,16];

// Names of the settings in use, twelve characters each, from 540h
export const SETTING_NAMES = [
  "Compressor", "OD/DS", "Preamp", "Equalizer", "FX: SUB OD/DS", "FX: T.WAH", "FX: AUTO WAH", "FX: SUB WAH", "FX: ADV. COMP", "FX: LIMITER", "FX: GRAPHIC EQ",
  "FX: PARAMETRIC EQ", "FX: TONE MODIFY", "FX: GUITAR SIM", "FX: SLOW GEAR", "FX: DEFRETTER", "FX: WAVE SYNTH", "FX: SITAR SIM", "FX: OCTAVE", "FX: PITCH SHIFTER",
  "FX: HARMONIST", "FX: SOUND HOLD", "FX: AC. PROCESSOR", "FX: PHASER", "FX: FLANGER", "FX: TREMOLO", "FX: ROTARY 1", "FX: UNI-V", "FX: PAN", "FX: SLICER", "FX: VIBRATO",
  "FX: RING MOD", "FX: HUMANIZER", "FX: 2X2 CHORUS", "FX: SUB DELAY", "Delay", "Chorus", "Reverb", "Pedal bend", "Pedal wah", "Divider", "Mixer", "Send/return",
  "ACCEL: S-BEND", "ACCEL: LASER BEAM", "ACCEL: RING MOD", "ACCEL: TWIST", "ACCEL: WARP", "ACCEL: FEEDBACKER", "Assigns", "FX: AC. GUITAR SIM", "FX: ROTARY 2",
  "FX: TERA ECHO", "FX: OVERTONE",
];

// The order in which the unit lists the types
export const ORDERS = {
  od: [0,1,2,3,4,5,6,7,8,9,22,10,11,12,13,14,15,16,17,18,19,20,21],
  od2: [0,1,2,3,4,5,6,7,8,9,21,10,11,12,13,14,15,16,17,18,19,20],
  amp: [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,26,27,25],
  fx1: [0,1,2,3,4,5,6,7,8,9,31,10,11,12,13,14,15,16,17,18,19,20,21,22,32,23,24,25,26,27,28,29,30],
  fx2: [0,1,2,3,4,5,6,7,8,9,31,10,11,12,13,14,15,16,34,17,18,19,20,21,22,32,23,24,25,26,27,28,29,30,33],
};

// Target numbers that the unit replaces by another one (tried in the emulator, all of them)
export const REFUSED = [43,44,74,75,642,643];

// What a control can change, by number: [category, targets]; a target = the offset of a patch parameter, or [label, values]
export const TARGETS = [
  ["COMP", [32,33,34,35,36,37]],
  ["OD/DS", [48,["Type",123],50,51,52,53,54,55,56,57,58,59,60,61,62]],
  ["PREAMP", [["On",9]]],
  ["PREAMP A", [["Type",124],82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,101,104,104,105,106,107,108,109,110,111]],
  ["PREAMP B", [["Type",124],130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,149,152,152,153,154,155,156,157,158,159]],
  ["EQ", [176,177,178,179,180,181,182,183,184,185,186,187]],
  ["FX1", [192,["Type",125]]],
  ["FX1: T.WAH", [204,205,206,207,208,210,209]],
  ["FX1: AUTO WAH", [212,213,214,215,216,218,217]],
  ["FX1: SUB WAH", [220,221,222,223,224,225]],
  ["FX1: ADV. COMP", [227,228,229,230,231]],
  ["FX1: LIMITER", [233,234,235,236,237,238]],
  ["FX1: SUB OD/DS", [194,195,196,197,198,199,200,201]],
  ["FX1: GRAPHIC EQ", [240,241,242,243,244,245,246,247,248,249,250]],
  ["FX1: PARAMETRIC EQ", [252,253,254,255,256,257,258,259,261,260,262]],
  ["FX1: TONE MODIFY", [264,265,266,267,268]],
  ["FX1: GUITAR SIM", [270,271,272,274,273]],
  ["FX1: SLOW GEAR", [276,277,278]],
  ["FX1: DEFRETTER", [280,281,282,283,284,285,286]],
  ["FX1: WAVE SYNTH", [288,289,290,291,292,293,294,295]],
  ["FX1: SITAR SIM", [297,298,299,300,301,302,303]],
  ["FX1: OCTAVE", [305,306,307]],
  ["FX1: PITCH SHIFTER", [309,310,311,312,313,315,316,317,318,319,321,322,323]],
  ["FX1: HARMONIST", [325,326,327,329,330,331,333,334,335]],
  ["FX1: SOUND HOLD", [361,362,363]],
  ["FX1: AC. PROCESSOR", [365,366,367,368,369,370,371]],
  ["FX1: PHASER", [373,374,375,376,377,378,379,380]],
  ["FX1: FLANGER", [382,383,384,385,386,387,388,389]],
  ["FX1: TREMOLO", [391,392,393,394]],
  ["FX1: ROTARY 1", [396,397,398,399,400,401,402]],
  ["FX1: UNI-V", [404,405,406]],
  ["FX1: PAN", [408,410,411,412,409,413]],
  ["FX1: SLICER", [415,416,417,418,419]],
  ["FX1: VIBRATO", [421,422,423,424,425]],
  ["FX1: RING MOD", [427,428,429,430]],
  ["FX1: HUMANIZER", [432,433,434,435,436,437,438,439]],
  ["FX1: 2X2 CHORUS", [441,442,443,444,445,446,447,448,449]],
  ["FX1: SUB DELAY", [451,452,454,455,456,457,458]],
  ["FX2", [460,["Type",126]]],
  ["FX2: T.WAH", [472,473,474,475,476,478,477]],
  ["FX2: AUTO WAH", [480,481,482,483,484,486,485]],
  ["FX2: SUB WAH", [488,489,490,491,492,493]],
  ["FX2: ADV. COMP", [495,496,497,498,499]],
  ["FX2: LIMITER", [501,502,503,504,505,506]],
  ["FX2: SUB OD/DS", [["Type",127],463,464,465,466,467,468,469]],
  ["FX2: GRAPHIC EQ", [508,509,510,511,512,513,514,515,516,517,518]],
  ["FX2: PARAMETRIC EQ", [520,521,522,523,524,525,526,527,529,528,530]],
  ["FX2: TONE MODIFY", [532,533,534,535,536]],
  ["FX2: GUITAR SIM", [538,539,540,542,541]],
  ["FX2: SLOW GEAR", [544,545,546]],
  ["FX2: DEFRETTER", [548,549,550,551,552,553,554]],
  ["FX2: WAVE SYNTH", [556,557,558,559,560,561,562,563]],
  ["FX2: SITAR SIM", [565,566,567,568,569,570,571]],
  ["FX2: OCTAVE", [573,574,575]],
  ["FX2: PITCH SHIFTER", [577,578,579,580,581,583,584,585,586,587,589,590,591]],
  ["FX2: HARMONIST", [593,594,595,597,598,599,601,602,603]],
  ["FX2: SOUND HOLD", [629,630,631]],
  ["FX2: AC. PROCESSOR", [633,634,635,636,637,638,639]],
  ["FX2: PHASER", [641,642,643,644,645,646,647,648]],
  ["FX2: FLANGER", [650,651,652,653,654,655,656,657]],
  ["FX2: TREMOLO", [659,660,661,662]],
  ["FX2: ROTARY 1", [664,665,666,667,668,669,670]],
  ["FX2: UNI-V", [672,673,674]],
  ["FX2: PAN", [676,678,679,680,677,681]],
  ["FX2: SLICER", [683,684,685,686,687]],
  ["FX2: VIBRATO", [689,690,691,692,693]],
  ["FX2: RING MOD", [695,696,697,698]],
  ["FX2: HUMANIZER", [700,701,702,703,704,705,706,707]],
  ["FX2: 2X2 CHORUS", [709,710,711,712,713,714,715,716,717]],
  ["FX2: SUB DELAY", [719,720,722,723,724,725,726]],
  ["DELAY", [736,737,738,740,741,742,743,744]],
  ["DELAY D1", [745,747,748,749]],
  ["DELAY D2", [750,752,753,754]],
  ["DELAY MOD", [755,756]],
  ["CHORUS", [768,769,770,771,772,773,774,775]],
  ["REVERB", [784,785,786,787,789,790,791,792,793,794]],
  ["PEDAL FX", [800]],
  ["PEDAL BEND", [802,803,804,805]],
  ["PEDAL WAH", [806,807,808,809,810,811]],
  ["FOOT VOLUME", [816,817,818,819]],
  ["DIVIDER", [832,833,834,835,836,837,838,839,840,841]],
  ["MIXER", [848,849,850]],
  ["SEND/RETURN", [853,854,855,856]],
  ["AMP CONTROL", [864]],
  ["NS1", [867,868,869,870]],
  ["NS2", [872,873,874,875]],
  ["ACCEL", [["On",9],880]],
  ["ACCEL: S-BEND", [881,882,883]],
  ["ACCEL: LASER BEAM", [884,885,886,887]],
  ["ACCEL: RING MOD", [888,889,890,891,892,893]],
  ["ACCEL: TWIST", [894,895,896]],
  ["ACCEL: WARP", [897,898,899]],
  ["ACCEL: FEEDBACKER", [900,901,902,903,904,905,906,907]],
  ["MASTER", [912,913,914,915,916,917]],
  ["BPM/KEY", [918,920]],
  ["TUNER", [["On",9]]],
  ["MANUAL MODE", [["On",9]]],
  ["PHRASE LOOP", [["On",9],["Rec/play",9],["Stop/play",9],["Clear",9]]],
  ["TAP TEMPO", [["BPM tap",9],["Delay tap",9]]],
  ["MIDI", [["Start/stop",9],["MMC play/stop",9]]],
  ["PATCH", [["Level +10",9],["Level +20",9],["Level -10",9],["Level -20",9],["Next number",9],["Previous number",9],["Next bank",9],["Previous bank",9],["Next favorite",9],["Previous favorite",9]]],
  ["FX1: AC. GUITAR SIM", [2065,2066,2064,2068]],
  ["FX1: ROTARY 2", [2071,2072,2073,2076,2074,2075,2070,2077,2078]],
  ["FX2: AC. GUITAR SIM", [2080,2081,2079,2083]],
  ["FX2: ROTARY 2", [2086,2087,2088,2091,2089,2090,2085,2092,2093]],
  ["FX2: TERA ECHO", [2095,2096,2097,2099,2098,2100,2101]],
  ["FX2: OVERTONE", [2105,2106,2107,2103,2104]],
  ["CHORUS", [776]],
  ["FX1: 2X2 CHORUS", [450]],
  ["FX2: 2X2 CHORUS", [718]],
];

// System settings: [key, title, parameters]
export const SYSTEM = [
  ["lcd", "Display", [
    [0,1,0,15,8,"Contrast, left",93], [1,1,0,15,8,"Contrast, right",93],
  ]],
  ["play", "Play", [
    [16,1,0,1,0,"Bank change",94], [17,1,0,1,1,"EXP pedal hold",9], [18,1,0,1,0,"Knob lock",9], [19,1,0,5,0,"Current number pedal",95], [20,2,0,99,0,"Bank range from",96],
    [22,2,0,99,99,"Bank range to",96], [24,1,0,1,0,"Pedal indicator",9], [420,1,0,1,1,"Number pedals 1 + 2",97],
  ]],
  ["range", "Patch range", [
    [416,2,0,399,0,"Patch range from",null], [418,2,0,399,399,"Patch range to",null],
  ]],
  ["tun", "Tuner", [
    [32,1,0,10,5,"Pitch",98], [33,1,0,2,2,"Output",99], [421,1,0,1,0,"Mode",100], [422,1,0,1,0,"Poly tuning",101], [423,1,0,10,5,"Poly offset",102],
  ]],
  ["met", "Metronome", [
    [48,1,0,1,0,"On",9], [49,2,40,250,120,"Tempo",null], [51,1,0,31,19,"Beat",86], [52,1,0,100,50,"Level",null],
  ]],
  ["pref", "Settings come from", [
    [64,1,0,1,1,"Output select",103], [65,1,0,3,0,"Preamp",104], [66,1,0,1,0,"ACCEL/CTL",103], [67,1,0,1,0,"EXP",103], [68,1,0,1,0,"EXP switch",103],
    [69,1,0,1,0,"SUB CTL1",103], [70,1,0,1,0,"SUB CTL2",103], [71,1,0,1,0,"SUB EXP",103],
  ]],
  ["usb", "USB audio", [
    [80,1,0,2,0,"Mode",105], [81,1,0,40,20,"To effect level",11], [82,1,0,100,50,"Effect out level",91], [83,1,0,100,25,"Mix level",91], [84,1,0,1,1,"Direct monitor",9],
    [85,1,0,1,1,"Direct monitor command",106], [86,1,0,1,0,"Loop back",9], [87,1,0,100,50,"Dry output level",91],
  ]],
  ["off", "Power", [
    [96,1,0,1,1,"Auto off",9],
  ]],
  ["io", "Output", [
    [112,1,0,7,0,"Output select",63], [113,1,0,40,20,"Input level",90], [114,1,0,40,20,"Low gain",11], [115,1,0,40,20,"Mid gain",11], [116,1,0,27,16,"Mid freq",13],
    [117,1,0,5,1,"Mid Q",14], [118,1,0,40,20,"High gain",11], [119,1,0,40,20,"NS threshold",11], [120,1,0,100,50,"Reverb level",91], [121,1,0,1,0,"Main output level",92],
  ]],
  ["loop", "Phrase loop", [
    [128,1,0,1,0,"Mode",107], [129,1,0,1,1,"Pedal",108], [130,1,0,1,0,"Rec mode",109], [131,1,0,1,0,"Rec action",110], [132,1,0,120,100,"Play level",null],
  ]],
  ["knob", "Knobs", [
    [336,2,0,82,1,"Knob 1",111], [338,2,0,82,58,"Knob 2",111], [340,2,0,82,10,"Knob 3",111], [342,2,0,82,19,"Knob 4",111], [344,2,0,82,52,"Knob 5",111],
    [346,2,0,82,53,"Knob 6",111], [348,2,0,82,54,"Knob 7",111], [350,2,0,82,55,"Knob 8",111],
  ]],
  ["ctl", "ACCEL/CTL pedal", [
    [352,1,0,35,1,"Function",61], [353,1,0,1,0,"Min",9], [354,1,0,1,1,"Max",9], [355,1,0,1,0,"Switch action",56],
  ]],
  ["esw", "EXP pedal switch", [
    [356,1,0,35,19,"Function",61], [357,1,0,1,0,"Min",9], [358,1,0,1,1,"Max",9], [359,1,0,1,1,"Switch action",56],
  ]],
  ["sc1", "SUB CTL1", [
    [360,1,0,35,0,"Function",61], [361,1,0,1,0,"Min",9], [362,1,0,1,1,"Max",9], [363,1,0,1,1,"Switch action",56],
  ]],
  ["sc2", "SUB CTL2", [
    [364,1,0,35,0,"Function",61], [365,1,0,1,0,"Min",9], [366,1,0,1,1,"Max",9], [367,1,0,1,1,"Switch action",56],
  ]],
  ["exp", "EXP pedal", [
    [368,1,0,6,5,"Function",112], [369,1,0,100,0,"Patch level min",79], [370,1,0,100,50,"Patch level max",79],
  ]],
  ["sex", "SUB EXP pedal", [
    [371,1,0,1,0,"Function",89], [372,1,0,100,0,"Patch level min",79], [373,1,0,100,50,"Patch level max",79],
  ]],
  ["g2m", "Guitar to MIDI", [
    [384,1,0,1,1,"On",9], [385,1,0,1,1,"Mode",113], [386,1,1,24,12,"Bend range",null], [387,1,0,1,1,"Bend thin",9], [388,1,0,5,0,"Play feel",114],
    [389,1,0,3,0,"Chromatic",115],
  ]],
  ["fav", "Favorite patches", [
    [400,2,0,429,0,"Favorite 1",null], [402,2,0,429,1,"Favorite 2",null], [404,2,0,429,2,"Favorite 3",null], [406,2,0,429,3,"Favorite 4",null],
  ]],
];

// MIDI settings
export const MIDI = [
  ["midi", "MIDI", [
    [0,1,0,15,0,"Receive channel",116], [1,1,0,1,1,"Omni mode",9], [2,1,0,16,16,"Transmit channel",117], [3,1,0,1,0,"Sync clock",118], [4,1,0,1,0,"MIDI IN from",119],
    [14,1,0,1,0,"MIDI OUT to",120], [5,1,0,1,1,"Program change out",9], [13,1,0,1,0,"Program changes choose",121],
  ]],
  ["send", "Sent for pedals", [
    [6,1,0,63,48,"Phrase loop pedal",122], [7,1,0,63,49,"ACCEL/CTL pedal",122], [8,1,0,63,7,"EXP pedal",122], [9,1,0,63,50,"EXP pedal switch",122],
    [10,1,0,63,0,"SUB CTL1",122], [11,1,0,63,0,"SUB CTL2",122], [12,1,0,63,0,"SUB EXP",122],
  ]],
];
