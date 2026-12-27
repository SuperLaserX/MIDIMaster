// The setup and level menus of the Eventide H7600 and H8000 (one list) and the Orville, with the values of a unit whose memory was cleared,
// and the names of their program banks. Written by tools/eventide/h7600/gen_setup.mjs from what the units answer; a unit that is read shows its own.
const LISTS = [
 "'Int 44.1 kHz' 'Int 48.0 kHz' 'Int 88.2 kHz' 'Int 96.0 kHz' 'AES/EBU 1/2' 'S/P DIF 1/2' WORDCLK 'USER XTL'",
 "'AES 1/2' SPDIF1/2 'ADAT 1/2' 'ADAT 3/4' 'ADAT 5/6' 'ADAT 7/8'",
 "'analog in 1' 'analog in 2' 'analog in 3' 'analog in 4' 'AES/EBU in 1' 'AES/EBU in 2' 'AES/EBU in 3' 'AES/EBU in 4' 'dsp A out 1' 'dsp A out 2' 'dsp A out 3' 'dsp A out 4' 'dsp B out 1' 'dsp B out 2' 'dsp B out 3' 'dsp B out 4' ----------",
 "Off Internal 'Tip 1' 'Tip 2' Midiclock ext1 ext2 ext3 ext4 ext5 ext6 ext7 ext8",
 "'soft key' 'tip 1' 'tip 2' ext1 ext2 ext3 ext4 ext5 ext6 ext7 ext8",
 "2400 4800 9600 19200 38400 57600 76800 115200 153600 auto",
 "off on",
 "'analog in' 'digital in' 'machine in' 'machine out' 'analog out' 'digital out'",
 "'USER XTL' 'Int 44.1 kHz' 'Int 48.0 kHz' 'Int 88.2 kHz' 'Int 96.0 kHz' 'AES/EBU 1/2' 'S/P DIF 1/2' ADAT WORDCLK",
 "AES/EBU 'S/P DIF' 'ADAT 1/2' 'ADAT 3/4' 'ADAT 5/6' 'ADAT 7/8'",
 "'Analog in 1' 'Analog in 2' 'Analog in 3' 'Analog in 4' 'AES/EBU in 1' 'AES/EBU in 2' 'AES/EBU in 3' 'AES/EBU in 4' 'dsp A out 1' 'dsp A out 2' 'dsp A out 3' 'dsp A out 4' 'dsp B out 1' 'dsp B out 2' 'dsp B out 3' 'dsp B out 4' ----------"
];
const text = (t) => t.trim().split('\n').map((l) => l.replace(/^(\S+ \S+ (\S+)) = /, '$1 $2 ').replace(/@(\d+)$/, (_, i) => LISTS[i])).join('\r\n');
export const SETUP_H = text(`COL 0 10010000 = 'setup functions' setup 10
COL 0 10010050 10010000 'Sample Rates' audio 8
SET 2 10010052 10010050 'Source: %s' samprate 1 'Int 48.0 kHz' 8 @0
SET 2 1001005d 10010050 'DIN 1/2:   %s' digmode 0 'AES 1/2' 6 @1
SET 2 100100b7 10010050 'DOUT 1/2: %s' digmode 0 'AES 1/2' 2 'AES 1/2' SPDIF1/2
COL 0 10010818 10010000 'Input/Output Options' inputs 1
COL 0 10010822 10010818 'Input/Output Options' inputs 1
SET 2 1001005d 10010822 'DIN 1/2:   %s' digmode 0 'AES 1/2' 6 @1
COL 0 100100d0 10010000 '' '' 2
COL 0 1001008f 100100d0 'Dsp A i/p routing' 'dsp A' 2
COL 13 1001008c 1001008f 'Source 1-4' '' 2
COL 13 1001008d 1001008c 'Source 1/2' '' 2
SET 2 10010081 1001008d '%-12s -> IN1' Source 0 'analog in 1' 11 @2
SET 2 10010082 1001008d '%-12s -> IN2' Source 1 'analog in 2' 11 @2
COL 13 1001008e 1001008c 'Source 3/4' '' 2
SET 2 10010083 1001008e '%-12s -> IN3' Source 2 'analog in 3' 11 @2
SET 2 10010084 1001008e '%-12s -> IN4' Source 3 'analog in 4' 11 @2
COL c 1001008b 1001008f 'In 1-4' '' 2
COL c 10010089 1001008b 'In 1/2' '' 2
NUM 0 10010085 10010089 'A IN1 Gain: %2.1f dB' inlevel 0 -100 0 0.1
NUM 0 10010086 10010089 'A IN2 Gain: %2.1f dB' inlevel 0 -100 0 0.1
COL c 1001008a 1001008b 'In 3/4' '' 2
NUM 0 10010087 1001008a 'A IN3 Gain: %2.1f dB' inlevel 0 -100 0 0.1
NUM 0 10010088 1001008a 'A IN4 Gain: %2.1f dB' inlevel 0 -100 0 0.1
COL 0 100100df 100100d0 'Dsp B i/p routing' 'dsp B' 2
COL 13 100100dc 100100df 'Source 1-4' '' 2
COL 13 100100dd 100100dc 'Source 1/2' '' 2
SET 2 100100d1 100100dd '%-12s -> IN1' Source 0 'analog in 1' 11 @2
SET 2 100100d2 100100dd '%-12s -> IN2' Source 1 'analog in 2' 11 @2
COL 13 100100de 100100dc 'Source 3/4' '' 2
SET 2 100100d3 100100de '%-12s -> IN3' Source 2 'analog in 3' 11 @2
SET 2 100100d4 100100de '%-12s -> IN4' Source 3 'analog in 4' 11 @2
COL c 100100db 100100df 'In 1-4' '' 2
COL c 100100d9 100100db 'In 1/2' '' 2
NUM 0 100100d5 100100d9 'B IN1 Gain: %2.1f dB' inlevel 0 -100 0 0.1
NUM 0 100100d6 100100d9 'B IN2 Gain: %2.1f dB' inlevel 0 -100 0 0.1
COL c 100100da 100100db 'In 3/4' '' 2
NUM 0 100100d7 100100da 'B IN3 Gain: %2.1f dB' inlevel 0 -100 0 0.1
NUM 0 100100d8 100100da 'B IN4 Gain: %2.1f dB' inlevel 0 -100 0 0.1
COL 0 10010816 10010000 'Output Routing' outputs 2
COL 0 10010090 10010816 'MAIN Outputs (Analog)' analog 2
COL 13 100100b0 10010090 'OutSource 1-4' '' 2
COL 13 100100b1 100100b0 'OutSource 1/2' '' 2
SET 2 10010091 100100b1 ' %12s  (+)' '' 8 'dsp A out 1' 11 @2
SET 2 10010093 100100b1 ' %12s  (+)' '' 9 'dsp A out 2' 11 @2
COL 13 100100b2 100100b0 'OutSource 3/4' '' 2
SET 2 10010095 100100b2 ' %12s  (+)' '' a 'dsp A out 3' 11 @2
SET 2 10010097 100100b2 ' %12s  (+)' '' b 'dsp A out 4' 11 @2
COL 13 100100b3 10010090 'OutSource 1-4' '' 2
COL 13 100100b4 100100b3 'OutSource 1/2' '' 2
SET 2 10010092 100100b4 '%-12s-> ANA1' '' 10 ---------- 11 @2
SET 2 10010094 100100b4 '%-12s-> ANA2' '' 10 ---------- 11 @2
COL 13 100100b5 100100b3 'OutSource 3/4' '' 2
SET 2 10010096 100100b5 '%-12s-> ANA3' '' 10 ---------- 11 @2
SET 2 10010098 100100b5 '%-12s-> ANA4' '' 10 ---------- 11 @2
COL 0 100100c0 10010816 'MAIN Outputs (Digital)' digital 2
COL 13 100100c9 100100c0 'OutSource 1-4' '' 2
COL 13 100100ca 100100c9 'OutSource 1/2' '' 2
SET 2 100100c1 100100ca ' %12s  (+)' '' 8 'dsp A out 1' 11 @2
SET 2 100100c3 100100ca ' %12s  (+)' '' 9 'dsp A out 2' 11 @2
COL 13 100100cb 100100c9 'OutSource 3/4' '' 2
SET 2 100100c5 100100cb ' %12s  (+)' '' a 'dsp A out 3' 11 @2
SET 2 100100c7 100100cb ' %12s  (+)' '' b 'dsp A out 4' 11 @2
COL 13 100100cd 100100c0 'OutSource 1-4' '' 2
COL 13 100100ce 100100cd 'OutSource 1/2' '' 2
SET 2 100100c2 100100ce '%-12s-> DIG1' '' 10 ---------- 11 @2
SET 2 100100c4 100100ce '%-12s-> DIG2' '' 10 ---------- 11 @2
COL 13 100100cf 100100cd 'OutSource 3/4' '' 2
SET 2 100100c6 100100cf '%-12s-> DIG3' '' 10 ---------- 11 @2
SET 2 100100c8 100100cf '%-12s-> DIG4' '' 10 ---------- 11 @2
COL 0 10010817 10010000 'Digital Format' format 2
COL 0 10010044 10010817 'Dig I/O Format 1' digital 8
SET 2 1001004e 10010044 '1/2 ]  out: %-8s' outbits 2 24 3 16 20 24
SET 2 1001004f 10010044 '3/4 ]  out: %-8s' outbits 2 24 3 16 20 24
SET 2 100100fb 10010044 '1/2 ]  out: %-8s' 'SCMS out' 0 'copy OK' 3 'copy OK' '1 more' 'no copy'
SET 2 1001004a 10010044 '1/2 ]  out: %-8s' deemphas 0 off 2 off on
COL 0 100100f8 10010817 'Dig I/O Format 2' digital 1
SET 2 100100b7 100100f8 'DOUT 1/2: %s' digmode 0 'AES 1/2' 2 'AES 1/2' SPDIF1/2
COL 0 40090000 10010000 Tempo tempo 4
NUM 0 40090002 40090000 'Tempo:%4.0f BPM' Tempo 120 30 300 1
SET 2 40090001 40090000 'Source: %-9s' 'Tap SRC' 0 Off d @3
NUM 0 40090003 40090000 'Average:%2.0f Taps' Average 2 2 12 1
COL 0 40090100 10010000 'Delay Timer' timer 3
NUM 0 40090101 40090100 'Time:   %4.2f sec' Time 0 0 200 0.01
SET 2 40090103 40090100 'Source: %-9s' 'Time SRC' 0 'soft key' b @4
SET 2 40090102 40090100 'Mode:   %s' 'Time SRC' 0 restart 2 restart continue
COL 0 10030300 10010000 'pedal setup' pedals 2
COL 0 10030301 10030300 'Pedal 1 setup' pedals 4
NUM 0 10030308 10030301 'heel:  %2.1f %%' pedal_cal 0 0 100 0.1
NUM 0 10030309 10030301 'toe:   %2.1f %%' pedal_cal 100 0 100 0.1
TRG 0 10030303 10030301 '    Calibrate' cal
COL 0 10030302 10030300 'Pedal 2 setup' pedals 4
NUM 0 1003030c 10030302 'heel:  %2.1f %%' pedal_cal 0 0 100 0.1
NUM 0 1003030d 10030302 'toe:   %2.1f %%' pedal_cal 100 0 100 0.1
TRG 0 10030304 10030302 '    Calibrate' cal
COL 0 10010010 10010000 'MIDI configuration' 'midi  ' 4
COL 0 1001001c 10010010 'global configure' 'midi  ' 6
SET 2 10010014 1001001c 'MIDI:     %s' enable 0 enabled 2 enabled disabled
SET 2 10010075 1001001c 'serial:   %s' serial 0 enabled 2 enabled disabled
SET 0 10010015 1001001c 'MIDI map: %s' MIDImap 1 Factory 2 none Factory
SET 2 10010016 1001001c 'sequence out: %s' 'seq out' 0 off 3 off old new
SET 2 10010017 1001001c 'system exclusive:%3s' 'sys exc' 1 on 2 off on
NUM 0 10010018 1001001c 'device ID:  %1.0f' deviceID 1 1 99 1
COL 0 1001001b 10010010 'MIDI setup' 'midi  ' 8
SET 2 10010014 1001001b 'MIDI:     %s' enable 0 enabled 2 enabled disabled
NUM 0 10010011 1001001b 'base channel: %2.0f' channel 1 1 16 1
SET 2 10010012 1001001b 'omni mode: %3s' omni 1 on 2 off on
SET 2 10010013 1001001b 'note mode: %4s' poly 1 poly 2 mono poly
SET 2 10010019 1001001b 'pressure: %s' pres 0 channel 2 channel key
NUM 0 1001001a 1001001b 'pitch bend: %2.0f' Pbend 0 0 24 1
NUM 0 1001001d 1001001b 'sysex speed: %2.0f' sysxspd 10 1 10 1
SET 2 1001001f 1001001b 'midiclk out: %3s' midiclk 0 off 2 off on
COL 0 10010070 10010010 'serial setup' 'serial ' 5
SET 2 10010075 10010070 'serial:   %s' serial 0 enabled 2 enabled disabled
SET 2 10010071 10010070 'baud rate: %-6s' baud 7 115200 a @5
SET 2 10010072 10010070 'data bits: %-1s' 'data bits' 1 8 2 7 8
SET 2 10010073 10010070 'stop bits: %-3s' 'stop bits' 1 2 2 1 2
SET 2 10010074 10010070 'parity: %-4s' parity 0 none 3 none even odd
COL 0 10010076 10010010 'MIDI group setup' 'MIDI gro' 8
SET 0 10010077 10010076 'mode: %-15s' mode 0 off 34 @6
SET 0 10010078 10010076 '                    ' ----- 0 '' 0
SET 8 10010079 10010076 '                    ' ----- 0 '' 0
TRG 0 1001007b 10010076 'Capture Midi' Capture
SET 2 1001007f 10010076 'operation:  %-8s' mode 0 normal 3 normal sticky 2-way
NUM 0 1001007d 10010076 'group size: %1.0f' groupsize 8 1 8 1
NUM 0 1001007e 10010076 'active con: %1.0f' active 0 0 0 0
COL 0 10010100 10010000 'ext controllers' external b
COL 0 10010110 10010100 'assign 1 setup' 'assign 1' 5
SET 0 10010111 10010110 'mode: %-15s' mode 3 high 34 @6
SET 0 10010112 10010110 '                    ' ----- 0 '' 0
SET 8 10010113 10010110 '                    ' ----- 0 '' 0
TRG 0 10010115 10010110 'Capture Midi' Capture
COL 0 10010120 10010100 'assign 2 setup' 'assign 2' 5
SET 0 10010121 10010120 'mode: %-15s' mode 3 high 34 @6
SET 0 10010122 10010120 '                    ' ----- 0 '' 0
SET 8 10010123 10010120 '                    ' ----- 0 '' 0
TRG 0 10010125 10010120 'Capture Midi' Capture
COL 0 10010130 10010100 'assign 3 setup' 'assign 3' 5
SET 0 10010131 10010130 'mode: %-15s' mode 3 high 34 @6
SET 0 10010132 10010130 '                    ' ----- 0 '' 0
SET 8 10010133 10010130 '                    ' ----- 0 '' 0
TRG 0 10010135 10010130 'Capture Midi' Capture
COL 0 10010140 10010100 'assign 4 setup' 'assign 4' 5
SET 0 10010141 10010140 'mode: %-15s' mode 3 high 34 @6
SET 0 10010142 10010140 '                    ' ----- 0 '' 0
SET 8 10010143 10010140 '                    ' ----- 0 '' 0
TRG 0 10010145 10010140 'Capture Midi' Capture
COL 0 10010170 10010100 'assign 5 setup' 'assign 5' 5
SET 0 10010171 10010170 'mode: %-15s' mode 3 high 34 @6
SET 0 10010172 10010170 '                    ' ----- 0 '' 0
SET 8 10010173 10010170 '                    ' ----- 0 '' 0
TRG 0 10010175 10010170 'Capture Midi' Capture
COL 0 10010180 10010100 'assign 6 setup' 'assign 6' 5
SET 0 10010181 10010180 'mode: %-15s' mode 3 high 34 @6
SET 0 10010182 10010180 '                    ' ----- 0 '' 0
SET 8 10010183 10010180 '                    ' ----- 0 '' 0
TRG 0 10010185 10010180 'Capture Midi' Capture
COL 0 10010190 10010100 'assign 7 setup' 'assign 7' 5
SET 0 10010191 10010190 'mode: %-15s' mode 3 high 34 @6
SET 0 10010192 10010190 '                    ' ----- 0 '' 0
SET 8 10010193 10010190 '                    ' ----- 0 '' 0
TRG 0 10010195 10010190 'Capture Midi' Capture
COL 0 100101a0 10010100 'assign 8 setup' 'assign 8' 5
SET 0 100101a1 100101a0 'mode: %-15s' mode 3 high 34 @6
SET 0 100101a2 100101a0 '                    ' ----- 0 '' 0
SET 8 100101a3 100101a0 '                    ' ----- 0 '' 0
TRG 0 100101a5 100101a0 'Capture Midi' Capture
COL 0 10010150 10010100 'trig 1 setup' 'trig 1' 5
SET 0 10010151 10010150 'mode: %-15s' mode 0 off 34 @6
SET 0 10010152 10010150 '                    ' ----- 0 '' 0
SET 8 10010153 10010150 '                    ' ----- 0 '' 0
TRG 0 10010155 10010150 'Capture Midi' Capture
COL 0 10010160 10010100 'trig 2 setup' 'trig 2' 5
SET 0 10010161 10010160 'mode: %-15s' mode 0 off 34 @6
SET 0 10010162 10010160 '                    ' ----- 0 '' 0
SET 8 10010163 10010160 '                    ' ----- 0 '' 0
TRG 0 10010165 10010160 'Capture Midi' Capture
COL 0 100101b0 10010100 'bypass setup' bypass 5
SET 0 100101b1 100101b0 'mode: %-15s' mode 0 off 34 @6
SET 0 100101b2 100101b0 '                    ' ----- 0 '' 0
SET 8 100101b3 100101b0 '                    ' ----- 0 '' 0
TRG 0 100101b5 100101b0 'Capture Midi' Capture
COL 0 10010300 10010000 'load next/prev' nextprog 2
COL 0 10010310 10010300 'next prog setup' 'next pro' 5
SET 0 10010311 10010310 'mode: %-15s' mode 0 off 34 @6
SET 0 10010312 10010310 '                    ' ----- 0 '' 0
SET 8 10010313 10010310 '                    ' ----- 0 '' 0
TRG 0 10010315 10010310 'Capture Midi' Capture
COL 0 10010320 10010300 'prev prog setup' 'prev pro' 5
SET 0 10010321 10010320 'mode: %-15s' mode 0 off 34 @6
SET 0 10010322 10010320 '                    ' ----- 0 '' 0
SET 8 10010323 10010320 '                    ' ----- 0 '' 0
TRG 0 10010325 10010320 'Capture Midi' Capture
COL 0 10010040 10010000 'display adjustments' display 2
NUM 9 10010041 10010040 'contrast:%3.0f %%' cont 30 0 100 1
NUM 9 10010042 10010040 'brightness: %3.0f %%' bright 60 0 100 1
COL 0 100100f0 10010000 'misc setup' misc 5
NUM 1 100100f1 100100f0 'key hold:    %2.1f sec' 'key hold' 1 0.1 10 0.2
NUM 0 100100f3 100100f0 'expert mode: %1.0f' expert 0 0 9 1
SET 2 100100f4 100100f0 'extra sync:  %s' extsync 0 no 2 no yes
NUM 0 100100fe 100100f0 'wheel speed: %3.0f%%' wheelspd 100 50 1000 10
COL 0 10030000 = 'level functions' level 5
COL 0 100100b8 10030000 '' '' 2
COL 0 100100af 100100b8 'Machine A Levels' 'dsp A' 2
COL c 100100ae 100100af 'Mix 1-4' '' 2
COL c 100100ac 100100ae 'Mix 1/2' '' 2
NUM 0 100100a8 100100ac 'A OUT1 Wet/Dry %3.0f%%' wetdry 100 0 100 1
NUM 0 100100a9 100100ac 'A OUT2 Wet/Dry %3.0f%%' wetdry 100 0 100 1
COL c 100100ad 100100ae 'Mix 3/4' '' 2
NUM 0 100100aa 100100ad 'A OUT3 Wet/Dry %3.0f%%' wetdry 100 0 100 1
NUM 0 100100ab 100100ad 'A OUT4 Wet/Dry %3.0f%%' wetdry 100 0 100 1
COL c 100100a6 100100af 'Out 1-4' '' 2
COL c 100100a4 100100a6 'Out 1/2' '' 2
NUM 0 100100a0 100100a4 'A OUT1 Level %2.1fdB' outlevel 0 -100 0 0.1
NUM 0 100100a1 100100a4 'A OUT2 Level %2.1fdB' outlevel 0 -100 0 0.1
COL c 100100a5 100100a6 'Out 3/4' '' 2
NUM 0 100100a2 100100a5 'A OUT3 Level %2.1fdB' outlevel 0 -100 0 0.1
NUM 0 100100a3 100100a5 'A OUT4 Level %2.1fdB' outlevel 0 -100 0 0.1
COL 0 100100ef 100100b8 'Machine B Levels' 'dsp B' 2
COL c 100100ee 100100ef 'Mix 1-4' '' 2
COL c 100100ec 100100ee 'Mix 1/2' '' 2
NUM 0 100100e8 100100ec 'B OUT1 Wet/Dry %3.0f%%' wetdry 100 0 100 1
NUM 0 100100e9 100100ec 'B OUT2 Wet/Dry %3.0f%%' wetdry 100 0 100 1
COL c 100100ed 100100ee 'Mix 3/4' '' 2
NUM 0 100100ea 100100ed 'B OUT3 Wet/Dry %3.0f%%' wetdry 100 0 100 1
NUM 0 100100eb 100100ed 'B OUT4 Wet/Dry %3.0f%%' wetdry 100 0 100 1
COL c 100100e6 100100ef 'Out 1-4' '' 2
COL c 100100e4 100100e6 'Out 1/2' '' 2
NUM 0 100100e0 100100e4 'B OUT1 Level %2.1fdB' outlevel 0 -100 0 0.1
NUM 0 100100e1 100100e4 'B OUT2 Level %2.1fdB' outlevel 0 -100 0 0.1
COL c 100100e5 100100e6 'Out 3/4' '' 2
NUM 0 100100e2 100100e5 'B OUT3 Level %2.1fdB' outlevel 0 -100 0 0.1
NUM 0 100100e3 100100e5 'B OUT4 Level %2.1fdB' outlevel 0 -100 0 0.1
COL 0 10030045 10030000 'meter setup' 'meter  ' 3
SET 2 10030059 10030045 'Source: %s' Source 0 'analog in' 6 @7
NUM 0 10030046 10030045 'decay time:%2.2f sec' decay 0.3 0.1 10 0.01
NUM 0 10030047 10030045 'peak hold: %2.1f sec' hold 1 0.1 20 0.1
COL 0 10030010 10030000 'Pre A/D Gain' inputs 2
COL 0 10030037 10030010 'Input Levels' inputs 2
COL c 10030017 10030037 '' '' 2
COL c 10030018 10030017 '' '' 2
NUM 0 1003001a 10030018 'analog in 1  % 2.1fdB' '' 0 -100 0 0.1
NUM 0 1003001b 10030018 'analog in 2  % 2.1fdB' '' 0 -100 0 0.1
COL c 10030019 10030017 '' '' 2
NUM 0 1003001c 10030019 'analog in 3  % 2.1fdB' '' 0 -100 0 0.1
NUM 0 1003001d 10030019 'analog in 4  % 2.1fdB' '' 0 -100 0 0.1
COL c 10030030 10030037 '' '' 2
COL c 10030031 10030030 '' '' 2
NUM 0 10030033 10030031 'AES/EBU in 1 % 2.1fdB' '' 0 -100 0 0.1
NUM 0 10030034 10030031 'AES/EBU in 2 % 2.1fdB' '' 0 -100 0 0.1
COL c 10030032 10030030 '' '' 2
NUM 0 10030035 10030032 'AES/EBU in 3 % 2.1fdB' '' 0 -100 0 0.1
NUM 0 10030036 10030032 'AES/EBU in 4 % 2.1fdB' '' 0 -100 0 0.1
COL c 10030038 10030010 'Pre A/D Gain' inputs 2
COL c 10030011 10030038 'Pre A/D Gain' '' 2
NUM 0 10030013 10030011 'analog  1: %2.1f dB' '' 0 -30 10 0.1
NUM 0 10030014 10030011 'analog  2: %2.1f dB' '' 0 -30 10 0.1
COL c 10030012 10030038 'Pre A/D Gain' '' 2
NUM 0 10030015 10030012 'analog  3: %2.1f dB' '' 0 -30 10 0.1
NUM 0 10030016 10030012 'analog  4: %2.1f dB' '' 0 -30 10 0.1
COL 0 10030600 10030000 'Post D/A Gain' outputs 2
COL 0 10030040 10030600 'Output Levels' outputs 2
COL c 10030602 10030040 'Dout 1/2' '' 2
COL c 1003006d 10030602 'Dout 1/2' '' 2
NUM 0 10030067 1003006d 'analog  1: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 10030068 1003006d 'analog  2: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 1003006e 10030602 'Dout 3/4' '' 2
NUM 0 10030069 1003006e 'analog  3: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 1003006a 1003006e 'analog  4: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 10030041 10030040 'Dout 1/2' '' 2
COL c 10030039 10030041 'Dout 1/2' '' 2
NUM 0 1003003b 10030039 'digital 1: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 1003003c 10030039 'digital 2: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 1003003a 10030041 'Dout 3/4' '' 2
NUM 0 1003003d 1003003a 'digital 3: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 1003003e 1003003a 'digital 4: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 10030601 10030600 'Post D/A Gain' '' 2
COL c 1003006b 10030601 'Post D/A Gain' '' 2
NUM 0 10030063 1003006b 'analog  1: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 10030064 1003006b 'analog  2: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 1003006c 10030601 'Post D/A Gain' '' 2
NUM 0 10030065 1003006c 'analog  3: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 10030066 1003006c 'analog  4: %2.1f dB' main_levelBH 0 -100 0 0.1
COL 0 10030504 10030000 'bypass options' bypass 6
TRG 0 10030502 10030504 'bypass A' 'bypass A'
TRG 0 10030503 10030504 'bypass B' 'bypass B'
TRG 0 10030501 10030504 system system
SET 2 10030505 10030504 'system:  %s' kill 0 'rly bypass' 3 'rly bypass' 'dsp bypass' mute
SET 2 10030506 10030504 'machine: %s' kill 0 'dsp bypass' 2 'dsp bypass' mute`);
export const SETUP_ORVILLE = text(`COL 0 10010000 = 'setup functions' setup 10
COL 0 10010050 10010000 'Sample Rates' audio 8
SET 2 10010052 10010050 'Source: %s' samprate 2 'Int 48.0 kHz' 9 @8
SET 2 1001005d 10010050 'DIN 1/2: %s' digmode 0 AES/EBU 6 @9
SET 2 100100b7 10010050 'DOUT 1/2: %s' digmode 0 AES/EBU 2 AES/EBU 'S/P DIF'
COL 0 10010818 10010000 'Select Inputs' inputs 1
COL 0 10010822 10010818 'Select Inputs' inputs 2
SET 2 1001005d 10010822 'DIN 1/2: %s' digmode 0 AES/EBU 6 @9
COL 0 100100d0 10010000 '' '' 2
COL 0 1001008f 100100d0 'Dsp A i/p routing' 'dsp A' 2
COL 13 1001008c 1001008f 'Source 1-4' '' 2
COL 13 1001008d 1001008c 'Source 1/2' '' 2
SET 2 10010081 1001008d '%-12s -> IN1' Source 0 'Analog in 1' 11 @10
SET 2 10010082 1001008d '%-12s -> IN2' Source 1 'Analog in 2' 11 @10
COL 13 1001008e 1001008c 'Source 3/4' '' 2
SET 2 10010083 1001008e '%-12s -> IN3' Source 2 'Analog in 3' 11 @10
SET 2 10010084 1001008e '%-12s -> IN4' Source 3 'Analog in 4' 11 @10
COL c 1001008b 1001008f 'In 1-4' '' 2
COL c 10010089 1001008b 'In 1/2' '' 2
NUM 0 10010085 10010089 'A IN1 Gain: %2.1f dB' inlevel 0 -100 0 0.1
NUM 0 10010086 10010089 'A IN2 Gain: %2.1f dB' inlevel 0 -100 0 0.1
COL c 1001008a 1001008b 'In 3/4' '' 2
NUM 0 10010087 1001008a 'A IN3 Gain: %2.1f dB' inlevel 0 -100 0 0.1
NUM 0 10010088 1001008a 'A IN4 Gain: %2.1f dB' inlevel 0 -100 0 0.1
COL 0 100100df 100100d0 'Dsp B i/p routing' 'dsp B' 2
COL 13 100100dc 100100df 'Source 1-4' '' 2
COL 13 100100dd 100100dc 'Source 1/2' '' 2
SET 2 100100d1 100100dd '%-12s -> IN1' Source 0 'Analog in 1' 11 @10
SET 2 100100d2 100100dd '%-12s -> IN2' Source 1 'Analog in 2' 11 @10
COL 13 100100de 100100dc 'Source 3/4' '' 2
SET 2 100100d3 100100de '%-12s -> IN3' Source 2 'Analog in 3' 11 @10
SET 2 100100d4 100100de '%-12s -> IN4' Source 3 'Analog in 4' 11 @10
COL c 100100db 100100df 'In 1-4' '' 2
COL c 100100d9 100100db 'In 1/2' '' 2
NUM 0 100100d5 100100d9 'B IN1 Gain: %2.1f dB' inlevel 0 -100 0 0.1
NUM 0 100100d6 100100d9 'B IN2 Gain: %2.1f dB' inlevel 0 -100 0 0.1
COL c 100100da 100100db 'In 3/4' '' 2
NUM 0 100100d7 100100da 'B IN3 Gain: %2.1f dB' inlevel 0 -100 0 0.1
NUM 0 100100d8 100100da 'B IN4 Gain: %2.1f dB' inlevel 0 -100 0 0.1
COL 0 10010816 10010000 'Output Routing' outputs 2
COL 0 10010090 10010816 'Output Routing' analog 2
COL 13 100100b0 10010090 'OutSource 1-4' '' 2
COL 13 100100b1 100100b0 'OutSource 1/2' '' 2
SET 2 10010091 100100b1 ' %12s  (+)' '' 8 'dsp A out 1' 11 @10
SET 2 10010093 100100b1 ' %12s  (+)' '' 9 'dsp A out 2' 11 @10
COL 13 100100b2 100100b0 'OutSource 3/4' '' 2
SET 2 10010095 100100b2 ' %12s  (+)' '' a 'dsp A out 3' 11 @10
SET 2 10010097 100100b2 ' %12s  (+)' '' b 'dsp A out 4' 11 @10
COL 13 100100b3 10010090 'OutSource 1-4' '' 2
COL 13 100100b4 100100b3 'OutSource 1/2' '' 2
SET 2 10010092 100100b4 '%-12s-> ANA1' '' 10 ---------- 11 @10
SET 2 10010094 100100b4 '%-12s-> ANA2' '' 10 ---------- 11 @10
COL 13 100100b5 100100b3 'OutSource 3/4' '' 2
SET 2 10010096 100100b5 '%-12s-> ANA3' '' 10 ---------- 11 @10
SET 2 10010098 100100b5 '%-12s-> ANA4' '' 10 ---------- 11 @10
COL 0 100100c0 10010816 'Output Routing' digital 2
COL 13 100100c9 100100c0 'OutSource 1-4' '' 2
COL 13 100100ca 100100c9 'OutSource 1/2' '' 2
SET 2 100100c1 100100ca ' %12s  (+)' '' 8 'dsp A out 1' 11 @10
SET 2 100100c3 100100ca ' %12s  (+)' '' 9 'dsp A out 2' 11 @10
COL 13 100100cb 100100c9 'OutSource 3/4' '' 2
SET 2 100100c5 100100cb ' %12s  (+)' '' a 'dsp A out 3' 11 @10
SET 2 100100c7 100100cb ' %12s  (+)' '' b 'dsp A out 4' 11 @10
COL 13 100100cd 100100c0 'OutSource 1-4' '' 2
COL 13 100100ce 100100cd 'OutSource 1/2' '' 2
SET 2 100100c2 100100ce '%-12s-> DIG1' '' 10 ---------- 11 @10
SET 2 100100c4 100100ce '%-12s-> DIG2' '' 10 ---------- 11 @10
COL 13 100100cf 100100cd 'OutSource 3/4' '' 2
SET 2 100100c6 100100cf '%-12s-> DIG3' '' 10 ---------- 11 @10
SET 2 100100c8 100100cf '%-12s-> DIG4' '' 10 ---------- 11 @10
COL 0 10010817 10010000 'Digital Format' format 2
COL 0 10010044 10010817 'Dig I/O Format 1' digital 8
SET 2 1001004e 10010044 '1/2 ]  out: %-8s' outbits 2 24 3 16 20 24
SET 2 1001004f 10010044 '3/4 ]  out: %-8s' outbits 2 24 3 16 20 24
SET 2 100100fb 10010044 '1/2 ]  out: %-8s' 'SCMS out' 0 'copy OK' 3 'copy OK' '1 more' 'no copy'
SET 2 1001004a 10010044 '1/2 ]  out: %-8s' deemphas 0 off 2 off on
COL 0 100100f8 10010817 'Dig I/O Format 2' digital 1
SET 2 100100b7 100100f8 'DOUT 1/2: %s' digmode 0 AES/EBU 2 AES/EBU 'S/P DIF'
COL 0 40090000 10010000 Tempo tempo 4
NUM 0 40090002 40090000 'Tempo:%4.0f BPM' Tempo 120 30 300 1
SET 2 40090001 40090000 'Source: %-9s' 'Tap SRC' 0 Off d @3
NUM 0 40090003 40090000 'Average:%2.0f Taps' Average 2 2 12 1
COL 0 40090100 10010000 'Delay Timer' timer 3
NUM 0 40090101 40090100 'Time:   %4.2f sec' Time 0 0 200 0.01
SET 2 40090103 40090100 'Source: %-9s' 'Time SRC' 0 'soft key' b @4
SET 2 40090102 40090100 'Mode:   %s' 'Time SRC' 0 restart 2 restart continue
COL 0 10030300 10010000 'pedal setup' pedals 2
COL 0 10030301 10030300 'Pedal 1 setup' pedals 4
NUM 0 10030308 10030301 'heel:  %2.1f %%' pedal_cal 0 0 100 0.1
NUM 0 10030309 10030301 'toe:   %2.1f %%' pedal_cal 100 0 100 0.1
TRG 0 10030303 10030301 '    Calibrate' cal
COL 0 10030302 10030300 'Pedal 2 setup' pedals 4
NUM 0 1003030c 10030302 'heel:  %2.1f %%' pedal_cal 0 0 100 0.1
NUM 0 1003030d 10030302 'toe:   %2.1f %%' pedal_cal 100 0 100 0.1
TRG 0 10030304 10030302 '    Calibrate' cal
COL 0 10010010 10010000 'MIDI configuration' 'midi  ' 4
COL 0 1001001c 10010010 'global configure' 'midi  ' 6
SET 2 10010014 1001001c 'MIDI: %8s' enable 0 enabled 2 enabled disabled
SET 2 10010075 1001001c 'serial: %-8s' serial 0 enabled 2 enabled disabled
SET 2 10010015 1001001c 'program load:%3s' program 1 on 2 off on
SET 2 10010016 1001001c 'sequence out: %4s' 'seq out' 0 off 3 off old new
SET 2 10010017 1001001c 'system exclusive:%3s' 'sys exc' 1 on 2 off on
NUM 0 10010018 1001001c 'device ID:  %1.0f' deviceID 1 1 99 1
COL 0 1001001b 10010010 'MIDI setup' 'midi  ' 7
SET 2 10010014 1001001b 'MIDI: %8s' enable 0 enabled 2 enabled disabled
NUM 0 10010011 1001001b 'base channel: %2.0f' channel 1 1 16 1
SET 2 10010012 1001001b 'omni mode: %3s' omni 1 on 2 off on
SET 2 10010013 1001001b 'note mode: %4s' poly 1 poly 2 mono poly
SET 2 10010019 1001001b 'pressure: %s' pres 0 channel 2 channel key
NUM 0 1001001a 1001001b 'pitch bend: %2.0f' Pbend 0 0 24 1
NUM 0 1001001d 1001001b 'sysex speed: %2.0f' sysxspd 10 1 10 1
COL 0 10010070 10010010 'serial setup' 'serial ' 5
SET 2 10010075 10010070 'serial: %-8s' serial 0 enabled 2 enabled disabled
SET 2 10010071 10010070 'baud rate: %-6s' baud 4 38400 a @5
SET 2 10010072 10010070 'data bits: %-1s' 'data bits' 1 8 2 7 8
SET 2 10010073 10010070 'stop bits: %-3s' 'stop bits' 1 2 2 1 2
SET 2 10010074 10010070 'parity: %-4s' parity 0 none 3 none even odd
COL 0 10010076 10010010 'MIDI group setup' 'MIDI gro' 8
SET 0 10010077 10010076 'mode: %-15s' mode 0 off 34 @6
SET 0 10010078 10010076 '                    ' ----- 0 '' 0
SET 8 10010079 10010076 '                    ' ----- 0 '' 0
TRG 0 1001007b 10010076 'Capture Midi' Capture
SET 2 1001007f 10010076 'operation:  %-8s' mode 0 normal 3 normal sticky 2-way
NUM 0 1001007d 10010076 'group size: %1.0f' groupsize 8 1 8 1
NUM 0 1001007e 10010076 'active con: %1.0f' active 0 0 0 0
COL 0 10010100 10010000 'ext controllers' external b
COL 0 10010110 10010100 'assign 1 setup' 'assign 1' 5
SET 0 10010111 10010110 'mode: %-15s' mode 3 high 34 @6
SET 0 10010112 10010110 '                    ' ----- 0 '' 0
SET 8 10010113 10010110 '                    ' ----- 0 '' 0
TRG 0 10010115 10010110 'Capture Midi' Capture
COL 0 10010120 10010100 'assign 2 setup' 'assign 2' 5
SET 0 10010121 10010120 'mode: %-15s' mode 3 high 34 @6
SET 0 10010122 10010120 '                    ' ----- 0 '' 0
SET 8 10010123 10010120 '                    ' ----- 0 '' 0
TRG 0 10010125 10010120 'Capture Midi' Capture
COL 0 10010130 10010100 'assign 3 setup' 'assign 3' 5
SET 0 10010131 10010130 'mode: %-15s' mode 3 high 34 @6
SET 0 10010132 10010130 '                    ' ----- 0 '' 0
SET 8 10010133 10010130 '                    ' ----- 0 '' 0
TRG 0 10010135 10010130 'Capture Midi' Capture
COL 0 10010140 10010100 'assign 4 setup' 'assign 4' 5
SET 0 10010141 10010140 'mode: %-15s' mode 3 high 34 @6
SET 0 10010142 10010140 '                    ' ----- 0 '' 0
SET 8 10010143 10010140 '                    ' ----- 0 '' 0
TRG 0 10010145 10010140 'Capture Midi' Capture
COL 0 10010170 10010100 'assign 5 setup' 'assign 5' 5
SET 0 10010171 10010170 'mode: %-15s' mode 3 high 34 @6
SET 0 10010172 10010170 '                    ' ----- 0 '' 0
SET 8 10010173 10010170 '                    ' ----- 0 '' 0
TRG 0 10010175 10010170 'Capture Midi' Capture
COL 0 10010180 10010100 'assign 6 setup' 'assign 6' 5
SET 0 10010181 10010180 'mode: %-15s' mode 3 high 34 @6
SET 0 10010182 10010180 '                    ' ----- 0 '' 0
SET 8 10010183 10010180 '                    ' ----- 0 '' 0
TRG 0 10010185 10010180 'Capture Midi' Capture
COL 0 10010190 10010100 'assign 7 setup' 'assign 7' 5
SET 0 10010191 10010190 'mode: %-15s' mode 3 high 34 @6
SET 0 10010192 10010190 '                    ' ----- 0 '' 0
SET 8 10010193 10010190 '                    ' ----- 0 '' 0
TRG 0 10010195 10010190 'Capture Midi' Capture
COL 0 100101a0 10010100 'assign 8 setup' 'assign 8' 5
SET 0 100101a1 100101a0 'mode: %-15s' mode 3 high 34 @6
SET 0 100101a2 100101a0 '                    ' ----- 0 '' 0
SET 8 100101a3 100101a0 '                    ' ----- 0 '' 0
TRG 0 100101a5 100101a0 'Capture Midi' Capture
COL 0 10010150 10010100 'trig 1 setup' 'trig 1' 5
SET 0 10010151 10010150 'mode: %-15s' mode 0 off 34 @6
SET 0 10010152 10010150 '                    ' ----- 0 '' 0
SET 8 10010153 10010150 '                    ' ----- 0 '' 0
TRG 0 10010155 10010150 'Capture Midi' Capture
COL 0 10010160 10010100 'trig 2 setup' 'trig 2' 5
SET 0 10010161 10010160 'mode: %-15s' mode 0 off 34 @6
SET 0 10010162 10010160 '                    ' ----- 0 '' 0
SET 8 10010163 10010160 '                    ' ----- 0 '' 0
TRG 0 10010165 10010160 'Capture Midi' Capture
COL 0 10010300 10010000 'load next/prev' nextprog 2
COL 0 10010310 10010300 'next prog setup' 'next pro' 5
SET 0 10010311 10010310 'mode: %-15s' mode 0 off 34 @6
SET 0 10010312 10010310 '                    ' ----- 0 '' 0
SET 8 10010313 10010310 '                    ' ----- 0 '' 0
TRG 0 10010315 10010310 'Capture Midi' Capture
COL 0 10010320 10010300 'prev prog setup' 'prev pro' 5
SET 0 10010321 10010320 'mode: %-15s' mode 0 off 34 @6
SET 0 10010322 10010320 '                    ' ----- 0 '' 0
SET 8 10010323 10010320 '                    ' ----- 0 '' 0
TRG 0 10010325 10010320 'Capture Midi' Capture
COL 0 10010040 10010000 'display adjustments' display 2
NUM 9 10010041 10010040 'contrast:%3.0f %%' cont 40 0 100 1
NUM 9 10010042 10010040 'brightness: %3.0f %%' bright 100 0 100 1
COL 0 100100f0 10010000 'misc setup' misc 7
NUM 1 100100f1 100100f0 'key hold:    %2.1f sec' 'key hold' 1 0.1 10 0.2
NUM 0 100100f3 100100f0 'expert mode: %1.0f' expert 0 0 9 1
SET 2 100100f4 100100f0 'extra sync:  %s' extsync 0 no 2 no yes
NUM 0 100100f5 100100f0 '# favorites: %1.0f' favorits 8 0 16 1
NUM 0 100100fe 100100f0 'wheel speed: %1.0f' wheelspd 20 1 20 1
COL 0 10030000 = 'level functions' level 4
COL 0 100100b8 10030000 '' '' 2
COL 0 100100af 100100b8 'Machine A Levels' 'dsp A' 2
COL c 100100ae 100100af 'Mix 1-4' '' 2
COL c 100100ac 100100ae 'Mix 1/2' '' 2
NUM 0 100100a8 100100ac 'A OUT1 Wet/Dry %3.0f%%' wetdry 100 0 100 1
NUM 0 100100a9 100100ac 'A OUT2 Wet/Dry %3.0f%%' wetdry 100 0 100 1
COL c 100100ad 100100ae 'Mix 3/4' '' 2
NUM 0 100100aa 100100ad 'A OUT3 Wet/Dry %3.0f%%' wetdry 100 0 100 1
NUM 0 100100ab 100100ad 'A OUT4 Wet/Dry %3.0f%%' wetdry 100 0 100 1
COL c 100100a6 100100af 'Out 1-4' '' 2
COL c 100100a4 100100a6 'Out 1/2' '' 2
NUM 0 100100a0 100100a4 'A OUT1 Level %2.1fdB' outlevel 0 -100 0 0.1
NUM 0 100100a1 100100a4 'A OUT2 Level %2.1fdB' outlevel 0 -100 0 0.1
COL c 100100a5 100100a6 'Out 3/4' '' 2
NUM 0 100100a2 100100a5 'A OUT3 Level %2.1fdB' outlevel 0 -100 0 0.1
NUM 0 100100a3 100100a5 'A OUT4 Level %2.1fdB' outlevel 0 -100 0 0.1
COL 0 100100ef 100100b8 'Machine B Levels' 'dsp B' 2
COL c 100100ee 100100ef 'Mix 1-4' '' 2
COL c 100100ec 100100ee 'Mix 1/2' '' 2
NUM 0 100100e8 100100ec 'B OUT1 Wet/Dry %3.0f%%' wetdry 100 0 100 1
NUM 0 100100e9 100100ec 'B OUT2 Wet/Dry %3.0f%%' wetdry 100 0 100 1
COL c 100100ed 100100ee 'Mix 3/4' '' 2
NUM 0 100100ea 100100ed 'B OUT3 Wet/Dry %3.0f%%' wetdry 100 0 100 1
NUM 0 100100eb 100100ed 'B OUT4 Wet/Dry %3.0f%%' wetdry 100 0 100 1
COL c 100100e6 100100ef 'Out 1-4' '' 2
COL c 100100e4 100100e6 'Out 1/2' '' 2
NUM 0 100100e0 100100e4 'B OUT1 Level %2.1fdB' outlevel 0 -100 0 0.1
NUM 0 100100e1 100100e4 'B OUT2 Level %2.1fdB' outlevel 0 -100 0 0.1
COL c 100100e5 100100e6 'Out 3/4' '' 2
NUM 0 100100e2 100100e5 'B OUT3 Level %2.1fdB' outlevel 0 -100 0 0.1
NUM 0 100100e3 100100e5 'B OUT4 Level %2.1fdB' outlevel 0 -100 0 0.1
COL 0 10030045 10030000 'meter setup' 'meter  ' 3
SET 2 10030059 10030045 'Source: %10s' Source 0 'analog in' 6 @7
NUM 0 10030046 10030045 'decay time:%2.2f sec' decay 0.3 0.1 10 0.01
NUM 0 10030047 10030045 'peak hold: %2.1f sec' hold 1 0.1 20 0.1
COL 0 10030010 10030000 'Pre A/D Gain' inputs 2
COL 0 10030037 10030010 'Input Levels' inputs 2
COL c 10030017 10030037 '' '' 2
COL c 10030018 10030017 '' '' 2
NUM 0 1003001a 10030018 'analog  1: %2.1f dB' '' 0 -100 0 0.1
NUM 0 1003001b 10030018 'analog  2: %2.1f dB' '' 0 -100 0 0.1
COL c 10030019 10030017 '' '' 2
NUM 0 1003001c 10030019 'analog  3: %2.1f dB' '' 0 -100 0 0.1
NUM 0 1003001d 10030019 'analog  4: %2.1f dB' '' 0 -100 0 0.1
COL c 10030030 10030037 '' '' 2
COL c 10030031 10030030 '' '' 2
NUM 0 10030033 10030031 'digital 1: %2.1f dB' '' 0 -100 0 0.1
NUM 0 10030034 10030031 'digital 2: %2.1f dB' '' 0 -100 0 0.1
COL c 10030032 10030030 '' '' 2
NUM 0 10030035 10030032 'digital 3: %2.1f dB' '' 0 -100 0 0.1
NUM 0 10030036 10030032 'digital 4: %2.1f dB' '' 0 -100 0 0.1
COL c 10030038 10030010 'Pre A/D Gain' inputs 2
COL c 10030011 10030038 'Pre A/D Gain' '' 2
NUM 0 10030013 10030011 'analog  1: %2.1f dB' '' 0 -30 10 0.1
NUM 0 10030014 10030011 'analog  2: %2.1f dB' '' 0 -30 10 0.1
COL c 10030012 10030038 'Pre A/D Gain' '' 2
NUM 0 10030015 10030012 'analog  3: %2.1f dB' '' 0 -30 10 0.1
NUM 0 10030016 10030012 'analog  4: %2.1f dB' '' 0 -30 10 0.1
COL 0 10030600 10030000 'Post D/A Gain' outputs 2
COL 0 10030040 10030600 'Output Levels' outputs 2
COL c 10030602 10030040 'Dout 1/2' '' 2
COL c 1003006d 10030602 'Dout 1/2' '' 2
NUM 0 10030067 1003006d 'analog  1: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 10030068 1003006d 'analog  2: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 1003006e 10030602 'Dout 3/4' '' 2
NUM 0 10030069 1003006e 'analog  3: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 1003006a 1003006e 'analog  4: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 10030041 10030040 'Dout 1/2' '' 2
COL c 10030039 10030041 'Dout 1/2' '' 2
NUM 0 1003003b 10030039 'digital 1: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 1003003c 10030039 'digital 2: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 1003003a 10030041 'Dout 3/4' '' 2
NUM 0 1003003d 1003003a 'digital 3: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 1003003e 1003003a 'digital 4: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 10030601 10030600 'Post D/A Gain' '' 2
COL c 1003006b 10030601 'Post D/A Gain' '' 2
NUM 0 10030063 1003006b 'analog  1: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 10030064 1003006b 'analog  2: %2.1f dB' main_levelBH 0 -100 0 0.1
COL c 1003006c 10030601 'Post D/A Gain' '' 2
NUM 0 10030065 1003006c 'analog  3: %2.1f dB' main_levelBH 0 -100 0 0.1
NUM 0 10030066 1003006c 'analog  4: %2.1f dB' main_levelBH 0 -100 0 0.1`);
export const BANKS = {"h7600":{"0":"Simple","2":"Artist Bank","3":"Basics","4":"Beatcounter","5":"Delays","6":"Delays - Effected","7":"Delays - Loops","8":"Delays - Modulated","9":"Distortion Tools","10":"Dual Machines","11":"Dynamics","12":"Equalizers","13":"Film - Atmospheres","14":"Filters","15":"Fix Tools","16":"Front Of House","17":"Inst - Clean","18":"Inst - Distortion","19":"Inst - Fuzz","20":"Inst - Polyfuzz","21":"Inst - Textures","22":"Manglers","23":"Mastering Suite","24":"MIDI Keyboard","26":"Mix Tools","30":"Multi Effects","33":"Panners","34":"Percussion","35":"Phasers","36":"Pitchtime","38":"Post Suite","39":"Re-mix Tools","42":"Reverbs - H8000","43":"Reverbs - Chambers","44":"Reverbs - Halls","45":"Reverbs - Plates","46":"Reverbs - Preverb","47":"Reverbs - Rooms","48":"Reverbs - Small","49":"Reverbs - 7500","50":"Reverbs - Unusual","51":"Ring-mods","52":"Sampler - Large","53":"Sampler - Small","54":"Shifters","55":"Shifters - Diatonic","56":"Shifters - Ultra","57":"Shifters - Unusual","58":"Sound Effects","59":"Spatialization","61":"Synthesis","62":"Test Tools","63":"Textures","64":"Utilities","65":"Vintage  Gear","66":"Virtual Racks","67":"Vocals","68":"Vocoders","69":"Eventide Users","70":"Programming","71":"Px - Commerce","72":"Px - Communication","73":"Px - Delays","74":"Px - Echoes","75":"Px - Entertainment","76":"Px - Fantasy","77":"Px - Gimmix","78":"Px - Mix Tools","79":"Px - Science Fictio","80":"Px - Vox","81":"Px - Characters","82":"Px - Places","83":"Px - Production Too","84":"Px - Things","85":"Px - Environments","90":"TimeFactor","91":"ModFactor"},"h8000":{"0":"Simple","2":"Artist Bank","3":"Basics","4":"Beatcounter","5":"Delays","6":"Delays - Effected","7":"Delays - Loops","8":"Delays - Modulated","9":"Distortion Tools","10":"Dual Machines","11":"Dynamics","12":"Equalizers","13":"Film - Atmospheres","14":"Filters","15":"Fix Tools","16":"Front Of House","17":"Inst - Clean","18":"Inst - Distortion","19":"Inst - Fuzz","20":"Inst - Polyfuzz","21":"Inst - Surround","22":"Manglers","23":"Mastering Suite","24":"MIDI Keyboard","26":"Mix Tools","30":"Multi Effects","32":"Multiple Machines","33":"Panners","34":"Percussion","35":"Phasers","36":"Pitchtime","38":"Post Suite","39":"Re-mix Tools","40":"Reverbs 2-5.1 ER","41":"Reverbs 5.1","42":"Reverbs - H8000","43":"Reverbs - Chambers","44":"Reverbs - Halls","45":"Reverbs - Plates","46":"Reverbs - Preverb","47":"Reverbs - Rooms","48":"Reverbs - Small","49":"Reverbs - Surround","50":"Reverbs - Unusual","51":"Ring-mods","52":"Sampler - Large","53":"Sampler - Small","54":"Shifters","55":"Shifters - Diatonic","56":"Shifters - Ultra","57":"Shifters - Unusual","58":"Sound Effects","59":"Spatialization","61":"Synthesis","62":"Test Tools","63":"Textures","64":"Utilities","65":"Vintage  Gear","66":"Virtual Racks","67":"Vocals","68":"Vocoders","69":"Eventide Users","70":"Programming","71":"Px - Commerce","72":"Px - Communication","73":"Px - Delays","74":"Px - Echoes","75":"Px - Entertainment","76":"Px - Fantasy","77":"Px - Gimmix","78":"Px - Mix Tools","79":"Px - Science Fictio","80":"Px - Vox","81":"Px - Characters","82":"Px - Places","83":"Px - Production Too","84":"Px - Things","85":"Px - Environments","90":"TimeFactor","91":"ModFactor"},"orville":{"0":"Favorites","1":"A Taste","2":"Artist Bank","3":"Basics","4":"Beatcounter","5":"Delays","6":"Delays - Effected","7":"Delays - Loops","8":"Delays - Modulated","9":"Distortion Tools","10":"Dual Effects","11":"Dynamics","12":"Equalizers","13":"Film - Atmospheres","14":"Filters","15":"Fix Tools","16":"Front Of House","17":"Inst - Clean","18":"Inst - Distortion","19":"Inst - Fuzz","20":"Inst - Polyfuzz","21":"Inst - Surround","22":"Manglers","23":"Mastering Suite","24":"MIDI Keyboard","26":"Mix Tools","27":"Multi Effects","28":"Panners","29":"Percussion","30":"Phasers","31":"Pitchtime","32":"Post Suite","42":"Re-mix Tools","43":"Reverbs - Chambers","44":"Reverbs - Halls","45":"Reverbs - Plates","46":"Reverbs - Preverb","47":"Reverbs - Rooms","48":"Reverbs - Small","49":"Reverbs - Surround","50":"Reverbs - Unusual","51":"Ring-mods","52":"Sampler - Large","53":"Sampler - Small","54":"Shifters","55":"Shifters - Diatonic","56":"Shifters - Ultra","57":"Shifters - Unusual","58":"Sound Effects","59":"Spatialization","61":"Synthesis","62":"Test Tools","63":"Textures","64":"Utilities","65":"Vintage  Gear","66":"Virtual Racks","67":"Vocals","68":"Vocoders","69":"Eventide Users","70":"Programming","71":"Px - Commerce","72":"Px - Communication","73":"Px - Delays","74":"Px - Echoes","75":"Px - Entertainment","76":"Px - Fantasy","77":"Px - Gimmix","78":"Px - Mix Tools","79":"Px - Science Fictio","80":"Px - Vox"}};
