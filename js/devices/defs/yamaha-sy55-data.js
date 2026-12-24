// Yamaha SY55 / TG55 (OS 1.06): the names and value texts the units show (docs/devices/yamaha-sy55.md). Made by re/yamaha/sy/gen55.py.
export const WAVES = [
  "Piano", "E.Piano1", "E.Piano2", "E.Piano3", "E.Piano4", "E.Piano5", "E.Piano6", "E.Piano7", "Harpsi", "Organ 1", "Organ 2", "Pipe",
  "Trumpet", "Mute Tp", "Trombone", "Flugel", "Sax", "Flute", "Brass", "SynBrass", "GtrSteel", "Gtr Gut", "12string", "E.Guitar",
  "E.Bass", "Popping", "WoodBass", "Syn Bass", "Violin", "Strings", "Chorus", "Itopia", "Vibe", "Marimba", "Glocken", "Shamisen",
  "Harp", "Mtl Reed", "Saw", "Digital1", "Digital2", "Digital3", "Pulse 10", "Pulse 25", "Pulse 50", "Tri", "Voice", "Piano Np",
  "EPianoNp", "Vibe Np", "Bottle", "Tube", "Vocal Ga", "Bamboo", "Noise", "Styroll", "Bulb", "Bell Mix", "BD 1", "BD 2",
  "BD 3", "SD 1", "SD 2", "SD 3", "Rim", "Tom 1", "Tom 2", "HHclosed", "HH open", "Crash", "Ride", "Claps",
  "Cowbell", "Shaker",
];
/** What the units call some controller numbers; 121 is aftertouch. */
export const CONTROLLERS = {"1": "MOD", "2": "BC", "4": "FC", "5": "POT", "6": "DE", "7": "VOL", "8": "BAL", "10": "PAN", "11": "EXP", "64": "HD1", "65": "POS", "66": "SST", "67": "SFT", "69": "HD2", "91": "EFF", "92": "TRE", "93": "CHO", "94": "CEL", "95": "PHA", "96": "INC", "97": "DEC", "98": "NRP", "99": "NRP", "100": "RPN", "101": "RPN"};
const count = (from, to, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => String(from + step * i));
/** What an effect setting shows: [unit, a text per value]. */
export const KINDS = {
  sec: ['sec', '0.3 0.4 0.5 0.6 0.7 0.8 0.9 1.0 1.1 1.2 1.3 1.4 1.5 1.6 1.7 1.8 1.9 2.0 2.2 2.4 2.6 2.8 3.0 3.2 3.4 3.6 3.8 4.0 4.5 5.0 5.5 6.0 6.5 7.0 8.0 9.0 10.0'.split(' ')],
  lpf: ['KHz', '1.25 1.6 2.0 2.5 3.15 4.0 5.0 6.0 7.0 8.0 9.0 10.0 11.0 12.0 thru'.split(' ')],
  ms50: ['ms', ['0.1', ...count(1, 50)]],
  ms300: ['ms', ['0.1', ...count(4, 300, 4)]],
  pct99: ['%', count(0, 99)],
  ms152: ['ms', ['0.1', ...count(4, 152, 4)]],
  half: ['ms', ['0.1', ...count(1, 100).map((v) => (v / 2).toFixed(1))]],
  hpf: ['Hz', 'thru 160 250 315 400 500 630 800 1000'.split(' ')],
  size: ['', count(5, 32).map((v) => (v / 10).toFixed(1))],
  dir: ['', ['L → R', 'R → L']],
  db: ['dB', '-12 -10 -8 -6 -4 -2 0 +2 +4 +6 +8 +10 +12'.split(' ')],
  bright: ['', count(0, 12)],
  pct100: ['%', count(0, 100)],
};
/** The effect types, from 1: name, its three settings [label, what it shows]. */
export const EFFECTS = [
  ["Rev.Hall", [["Time", "sec"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["Rev.Room", [["Time", "sec"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["RevPlate", [["Time", "sec"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["RevChrch", [["Time", "sec"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["Rev.Club", [["Time", "sec"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["RevStage", [["Time", "sec"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["BathRoom", [["Time", "sec"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["RevMetal", [["Time", "sec"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["Delay", [["Time", "ms300"], ["FB Delay", "ms300"], ["FB Gain", "pct99"]]],
  ["DelayL/R", [["Lch Delay", "ms300"], ["Rch Delay", "ms300"], ["FB Gain", "pct99"]]],
  ["St.Echo", [["Lch Delay", "ms152"], ["Rch Delay", "ms152"], ["FB Gain", "pct99"]]],
  ["Doubler1", [["Delay", "half"], ["HPF", "hpf"], ["LPF", "lpf"]]],
  ["Doubler2", [["Lch Delay", "half"], ["Rch Delay", "half"], ["LPF", "lpf"]]],
  ["PingPong", [["Time", "ms152"], ["Pre-Delay", "ms152"], ["FB Gain", "pct99"]]],
  ["Pan Ref.", [["Room Size", "size"], ["FB Gain", "pct99"], ["Direction", "dir"]]],
  ["EarlyRef", [["Room Size", "size"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["Gate Rev", [["Room Size", "size"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["Rvs Gate", [["Room Size", "size"], ["LPF", "lpf"], ["Delay", "ms50"]]],
  ["FB E/R", [["Room Size", "size"], ["LPF", "lpf"], ["FB Gain", "pct99"]]],
  ["FB Gate", [["Room Size", "size"], ["LPF", "lpf"], ["FB Gain", "pct99"]]],
  ["FB Rvs", [["Room Size", "size"], ["LPF", "lpf"], ["FB Gain", "pct99"]]],
  ["Dly1&Rev", [["Time", "sec"], ["Delay", "ms152"], ["FB Gain", "pct99"]]],
  ["Dly2&Rev", [["Time", "sec"], ["Lch Delay", "ms152"], ["Rch Delay", "ms152"]]],
  ["Tunnel", [["Time", "sec"], ["Delay", "ms152"], ["FB Gain", "pct99"]]],
  ["Tone 1", [["Low", "db"], ["Mid", "db"], ["High", "db"]]],
  ["Dly1&T1", [["Brilliance", "bright"], ["Delay", "ms300"], ["FB Gain", "pct99"]]],
  ["Dly2&T1", [["Brilliance", "bright"], ["Delay", "ms300"], ["FB Gain", "pct99"]]],
  ["Tone 2", [["HPF", "hpf"], ["Mid", "db"], ["LPF", "lpf"]]],
  ["Dly1&T2", [["Brilliance", "bright"], ["Delay", "ms300"], ["FB Gain", "pct99"]]],
  ["Dly2&T2", [["Brilliance", "bright"], ["Delay", "ms300"], ["FB Gain", "pct99"]]],
  ["Dist&Rev", [["Time", "sec"], ["Depth", "pct100"], ["Balance", "pct100"]]],
  ["Dst&Dly1", [["Time", "ms300"], ["FB Gain", "pct99"], ["Depth", "pct100"]]],
  ["Dst&Dly2", [["Time", "ms300"], ["FB Gain", "pct99"], ["Depth", "pct100"]]],
  ["Dist.", [["Level", "pct100"], ["HPF", "hpf"], ["LPF", "lpf"]]],
];
/** The names of the preset voices (63 and 64 are the drum sets) and multis. */
export const PRESET_VOICES = [
  "Piano", "Voyager", "Pro55Brass", "Elektrodes", "Zaratustra", "DawnChorus", "GX Dream", "GrooveKing",
  "DistGuitar", "ZenAirBell", "FullString", "Jazz Man", "ClassPiano", "Rock Piano", "DX E.Piano", "Hard EP",
  "Cry Clav", "Funky Clav", "Deep Organ", "Warm Organ", "Trumpet", "Stab Brass", "Big Band", "Orch Brass",
  "SynthBrass", "Flute", "Saxophone", "FolkGuitar", "12 String", "MuteGuitar", "SingleCoil", "Pick Bass",
  "Thumb Bass", "SynBadBass", "VCO Bass", "Violin", "ChamberStr", "VCF String", "Nova Quire", "Vibraphone",
  "Takerimba", "Glocken", "DigiBell", "Oriental", "VCO Lead", "Spirit VCF", "OZ Lead", "Get Lucky",
  "Gamma Band", "Metal Reed", "Modomatic", "DataStream", "Mystichoir", "St.Michael", "Scatter", "Triton",
  "Amazon", "SatinGlass", "BrassChime", "Piano Mist", "Xanadu", "WdBass Duo", "Drum Set 1", "Drum Set 2",
];
export const PRESET_MULTIS = [
  "POP", "ROCK 1", "JAZZ 1", "JAZZ 2", "CHAMBER", "ROCK 2", "FOLK", "JAZZ 3",
  "CHOIRS", "FUNK", "FLEXIBLE", "NOSTALGIA", "Pf&STRINGS", "MoonRock", "MinuteRice", "Theater",
];
