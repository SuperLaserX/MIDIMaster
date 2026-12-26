// Yamaha RY30, the texts of its display: waves, voices, preset patterns, filter frequencies. Read from its OS 1.10 in an emulator
// (tools/yamaha/ry30_emu.mjs; docs/devices/yamaha-ry30.md).

/** Waves 0-89; 90-173 are the first 84 again, reversed (the unit writes an R after the name). */
const FORWARD = [
  'BDAnlg', 'BDDryH', 'BDDryT1', 'BDDryT2', 'BDGate1', 'BDGate2', 'BDProc1', 'BDProc2', 'BDProc3', 'BDRoom', 'BDSFX', 'BDTekno',
  'SDAnlg1', 'SDAnlg2', 'SDDryH', 'SDDryT1', 'SDDryT2', 'SDDryT3', 'SDGate1', 'SDGate2', 'SDGate3', 'SDProcs', 'SDRevrb', 'SDRim',
  'SDRoom1', 'SDRoom2', 'SDRoom3', 'SDRoom4', 'SDRoom5', 'SDSide', 'SDTekno', 'HHAnlg', 'HHCls1a', 'HHCls1b', 'HHCls2', 'HHOpn1',
  'HHOpn2', 'HHPedal', 'HHQtr', 'CYChina', 'CYCrash', 'CYCup', 'CYRide1', 'CYRide2', 'TMDry1', 'TMDry2', 'TMPwr1', 'TMPwr2',
  'TMPwr3', 'TMRoom1', 'TMRoom2', 'TMTekno', 'Agogo', 'AnlgClp', 'AnlgCow', 'Bongo', 'Cabasa', 'Claves', 'CongaHi', 'CongaLo',
  'CongaMu', 'CongaSl', 'CongaHl', 'Cowbell', 'Guiro', 'Shaker', 'Tambrin', 'TimbalH', 'TimbalL', 'Triangl', 'Whistle', 'WoodBlk',
  'Ambient', 'BDAttak', 'BDBody', 'Bottle', 'FingSnp', 'Noise', 'RimTrn1', 'RimTrn2', 'Scratch', 'Tube', 'Stick', 'Typist',
  'DigWave', 'P10Wave', 'P25Wave', 'P50Wave', 'SawWave', 'TriWave',
];
export const WAVES = [...FORWARD, ...FORWARD.slice(0, 84).map((n) => `${n} R`)];
/** The preset voices I00-I95 (the unit loads them with UTL, System, Load Preset Voice). */
export const VOICE_NAMES = [
  'Kik Dry1', 'Kik Dry2', 'Kik Dry3', 'Kik Gat1', 'Kik Gat2', 'Kik Pro1', 'Kik Pro2', 'Kik Rev1', 'Kik Rom1', 'Kik Rom2', 'Kik Rom3', 'Kik Tek1',
  'Kik Tek2', 'Kik Ana1', 'Kik Ana2', 'Snr Dry1', 'Snr Dry2', 'Snr Dry3', 'Snr Dry4', 'Snr Gat1', 'Snr Pro1', 'Snr Rev1', 'Snr Rev2', 'Snr Rom1',
  'Snr Rom2', 'Snr Rom3', 'Snr Rom4', 'Snr Rom5', 'Snr Rim1', 'Snr Rim2', 'Snr Side', 'Snr Tek1', 'Snr Ana1', 'Snr Ana2', 'Tom Dry1', 'Tom Dry2',
  'Tom Dry3', 'Tom Dry4', 'Tom Pow1', 'Tom Pow2', 'Tom Pow3', 'Tom Pow4', 'Tom Rom1', 'Tom Rom2', 'Tom Rom3', 'Tom Rom4', 'Tom TekA', 'Tom TekB',
  'Tom TekC', 'Tom TekD', 'Hat Cls1', 'Hat Qtr1', 'Hat Hlf1', 'Hat Opn1', 'Hat Ped1', 'Hat Cls2', 'Hat Opn2', 'Hat Cls3', 'Hat Opn3', 'China',
  'Crash', 'Edge~Cup', 'Ride', 'Ride Cup', 'Cym Rev', 'Agogo Hi', 'Agogo Lo', 'Clap', 'Bongo Hi', 'Bongo Lo', 'Cabasa', 'Clave',
  'Conga Hi', 'Conga Lo', 'Cga Mute', 'Cga Slap', 'Cga Heel', 'Cowbel 1', 'Cowbel 2', 'Guiro', 'Shaker', 'Tambrine', 'Timbl Hi', 'Timbl Lo',
  'Triangle', 'Whistle', 'Sfx Metl', 'Sfx Afro', 'Sfx Log', 'Sfx Bass', 'Sfx Pip', 'Sfx Rezz', 'Sfx Wet', 'Sfx Blow', 'Scratch', 'Sfx Rev',
];
/** What the filter page shows for cutoff 0-127, in Hz. */
export const CUTOFF = ('0.00 1.00 1.76 3.08 5.42 9.51 16.7 29.3 51.4 54.1 57.0 59.9 63.1 66.4 69.9 73.6 77.4 81.4 85.8 90.3 95.0 100 105 111 117 123 129 136 143 151 159 167 175 185 195 205 215 227 239 251 264 278 293 308 324 341 359 378 398 419 441 464 489 514 541 569 600 631 664 699 735 774 815 858 903 950 1.00k 1.05k 1.11k 1.17k 1.23k 1.29k 1.36k 1.43k 1.51k 1.59k 1.67k 1.76k 1.85k 1.94k 2.05k 2.15k 2.27k 2.39k 2.51k 2.64k 2.79k 2.93k 3.08k 3.24k 3.42k 3.60k 3.79k 3.98k 4.19k 4.41k 4.65k 4.89k 5.14k 5.41k 5.69k 6.00k 6.31k 6.65k 6.98k 7.36k 7.73k 8.16k 8.58k 9.02k 9.51k 10.0k 10.5k 11.1k 11.6k 12.3k 12.9k 13.6k 14.3k 15.0k 15.9k 16.7k 17.6k 18.4k 19.5k 20.6k 21.5k 22.4k').split(' ');
/** Preset patterns 100-199: name, meter x bars, tempo. */
export const PRESET_PATTERNS = ('Funk1V|x2|95;Funk1F|x2|95;Funk1C|x2|95;Funk2V|x2|120;Funk2F|x2|120;Funk2C|x2|120;Tek1 V|x2|120;Tek1 F|x2|120;Tek1 C|x2|120;Tek2 V|x2|120;Tek2 F|x2|120;Tek2 C|x2|120;Euro1V|x1|115;Euro1F|x1|115;Euro1C|x1|115;Euro2V|x1|115;Euro2F|x1|115;Euro2C|x1|115;Hous1V|x2|123;Hous1F|x2|123;Hous1C|x2|123;Hous2V|x2|120;Hous2F|x2|120;Hous2C|x2|120;Hous3V|x1|93;Hous3F|x1|93;Hous3C|x1|93;DanceV|x2|113;Rock1V|x2|160;Rock1F|x2|160;Rock1C|x2|160;Rock2V|x1|120;Rock2F|x1|120;Rock2C|x1|120;MetalV|x2|164;MetalF|x2|164;MetalC|x2|164;ZydecV|x2|184;ZydecF|x2|184;ZydecC|x2|184;R&B1 V|x2|98;R&B1 F|x2|98;R&B1 C|x2|98;R&B2 V|x2|92;R&B2 F|x2|92;R&B2 C|x2|92;Shuf1V|x2|136;Shuf1F|x2|136;Shuf1C|x2|136;Shuf2V|x2|80;Shuf2F|x2|80;Shuf2C|x2|80;Shuf3V|x2|114;Shuf3F|x2|114;Shuf3C|x2|114;FusioV|7/8x2|114;FusioF|7/8x2|114;FusioC|7/8x2|114;Hip1 V|x2|98;Hip2 V|x2|98;Rap1 V|x2|108;Rap2 V|x2|104;Rap3 V|x2|120;NuAgeV|x1|94;NuAgeF|x1|94;NuAgeC|x1|94;Blld1V|6/4x2|120;Blld1F|6/4x2|120;Blld1C|6/4x2|120;Blld2V|x2|120;Blld2F|x2|120;Blld2C|x2|120;AfricV|x2|120;AfricF|x2|120;AfricC|x2|120;Jazz1V|x2|196;Jazz1F|x2|196;Jazz1C|x2|196;Jazz2V|6/4x2|120;Jazz2F|6/4x2|120;Jazz2C|6/4x2|120;Regg1V|x2|124;Regg1F|x2|124;Regg1C|x2|124;Regg2V|x2|120;Regg2F|x2|120;Regg2C|x2|120;Latn1V|x2|118;Latn1F|x2|118;Latn1C|x2|118;Latn2V|x1|120;Latn2F|x1|120;Latn2C|x1|120;SambaV|x1|114;SambaF|x1|114;SambaC|x1|114;BossaV|x2|130;SongoV|x2|108;SongoF|x2|108;SongoC|x2|108').split(';').map((x) => {
  const [name, meter, tempo] = x.split('|'), [sig, bars] = meter.split('x');
  return { name, beats: sig ? Number(sig.split('/')[0]) : 4, unit: sig ? Number(sig.split('/')[1]) : 4, bars: Number(bars), tempo: Number(tempo) };
});
export const DEMO_SONGS = ['Demo 1', 'Demo 2'];
/** The keys a key macro presses, by code. */
export const MACRO_KEYS = ['6', '5', '4', 'VOICE EDIT', 'PAD BANK', 'TEMPO', 'STOP/CONT', '9', '8', '7', 'UTILITY', 'SONG', 'PTN', 'SENS', '-', '0', 'PAGE', 'ENTER', 'EXIT', 'MACRO', 'START', '3', '2', '1', 'PAGE +', 'PAGE -', 'MACRO REC', 'CLEAR', 'RECORD', 'INC', 'Right', 'Left', 'DEC'];
