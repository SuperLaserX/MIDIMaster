// DigiTech RP500: numbers, names and ranges of its settings. Facts from the notes and tables of the gdigi project and from the owner's manual; no code of it is used here.
// See docs/devices/digitech-rp500.md. A kind: [number, name, its settings]; a setting: [number, label, range (RANGES in digitech-rp500-preset.js)].

export const wah = [
  [132, 'Cry Wah', [[133, 'Level', 'wah']]],
  [133, 'Full Range', [[133, 'Level', 'wah']]],
  [134, 'Clyde Wah', [[133, 'Level', 'wah']]],
];
export const comp = [
  [195, 'DigiTech compressor', [[208, 'Sustain', 'n'], [209, 'Tone', 'n'], [211, 'Attack', 'n'], [210, 'Level', 'n']]],
  [196, 'CS Comp', [[208, 'Sustain', 'n'], [211, 'Attack', 'n'], [210, 'Level', 'n']]],
  [197, 'Dynocomp', [[213, 'Sensitivity', 'n'], [212, 'Output', 'n']]],
];
export const dist = [
  [1280, 'Screamer', [[2434, 'Drive', 'n'], [2435, 'Tone', 'n'], [2436, 'Level', 'n']]],
  [1292, '808', [[2473, 'Overdrive', 'n'], [2474, 'Tone', 'n'], [2475, 'Level', 'n']]],
  [1286, 'Sparkdrive', [[2450, 'Gain', 'n'], [2451, 'Tone', 'n'], [2452, 'Clean', 'n'], [2453, 'Volume', 'n']]],
  [1285, 'Guy Overdrive', [[2448, 'Drive', 'n'], [2449, 'Level', 'n']]],
  [1283, 'DOD 250', [[2443, 'Gain', 'n'], [2444, 'Level', 'n']]],
  [1297, 'Redline', [[2488, 'Gain', 'n'], [2489, 'Low', 'n'], [2490, 'High', 'n'], [2491, 'Level', 'n']]],
  [1281, 'Rodent', [[2437, 'Distortion', 'n'], [2438, 'Filter', 'n'], [2439, 'Level', 'n']]],
  [1291, 'MX Dist', [[2468, 'Distortion', 'n'], [2469, 'Output', 'n']]],
  [1282, 'DS Dist', [[2440, 'Gain', 'n'], [2441, 'Tone', 'n'], [2442, 'Level', 'n']]],
  [1287, 'Grunge', [[2454, 'Grunge', 'n'], [2456, 'Face', 'n'], [2457, 'Loud', 'n'], [2455, 'Butt', 'n']]],
  [1289, 'Zone', [[2460, 'Gain', 'n'], [2463, 'Low', 'n'], [2462, 'Mid level', 'n'], [2461, 'Mid frequency', 'n'], [2464, 'High', 'n'], [2465, 'Level', 'n']]],
  [1294, 'Death', [[2477, 'Low', 'n'], [2476, 'Mid', 'n'], [2479, 'High', 'n'], [2478, 'Level', 'n']]],
  [1293, 'Gonkulator', [[2480, 'Gunk', 'n'], [2471, 'Smear', 'n'], [2470, 'Suck', 'n'], [2472, 'Heave', 'n']]],
  [1290, '8tavia', [[2466, 'Drive', 'n'], [2467, 'Volume', 'n']]],
  [1295, 'Fuzzlator', [[2481, 'Fuzz', 'n'], [2482, 'Tone', 'n'], [2483, 'Loose / tight', 'loose'], [2484, 'Volume', 'n']]],
  [1296, 'Classic Fuzz', [[2485, 'Fuzz', 'n'], [2486, 'Tone', 'n'], [2487, 'Volume', 'n']]],
  [1288, 'Fuzzyface', [[2458, 'Fuzz', 'n'], [2459, 'Volume', 'n']]],
  [1284, 'Big Pi', [[2445, 'Sustain', 'n'], [2446, 'Tone', 'n'], [2447, 'Volume', 'n']]],
];
const AMP = [[2497, 'Gain', 'n'], [2498, 'Level', 'n'], [2507, 'Bass', 'tone'], [2508, 'Mid', 'tone'], [2509, 'Treble', 'tone']], ACOUSTIC = AMP.slice(1), DIRECT = [AMP[1]];
export const amp = [[307, '57 Champ', AMP], [308, '57 Deluxe', AMP], [309, '59 Bassman', AMP], [310, '62 Bassman', AMP], [311, '65 Twin', AMP], [312, '65 Deluxe Reverb', AMP], [313, '45 JTM', AMP], [314, '68 Plexi', AMP], [315, 'Jump Panel', AMP], [316, 'Master Volume', AMP], [317, '800 JCM', AMP], [318, '900 JCM', AMP], [319, '2000 JCM', AMP], [322, 'AC15', AMP], [323, 'AC30 TB', AMP], [324, 'Hiwattage', AMP], [320, 'Mark IIC', AMP], [371, 'Mark IV', AMP], [321, 'Dual Rectifier', AMP], [370, 'Triple Rectifier', AMP], [327, '99 Legacy', AMP], [326, 'Match C30', AMP], [325, 'Soldano 100', AMP], [381, 'Supergroup', AMP], [380, 'GA-40', AMP], [372, 'OR-120', AMP], [373, 'PV 5150', AMP], [374, 'RG100', AMP], [375, 'Jazz 120', AMP], [376, 'Solar 100', AMP], [331, 'Digi Solo', AMP], [332, 'Digi Metal', AMP], [333, 'Digi Bright', AMP], [334, 'Digi Chunk', AMP], [335, 'Digi Clean', AMP], [337, 'Digi Gain', AMP], [338, 'Digi Blues', AMP], [339, 'Digi Fuzz', AMP], [330, 'Digi Spank', AMP], [328, '2101 Clean', AMP], [329, '2101 Saturated', AMP], [336, 'Digi Crunch', AMP], [377, 'Digi Monster', AMP], [378, 'Digi Tweed', AMP], [379, 'Digi Black', AMP], [368, 'Digi Stoner', AMP], [369, 'Digi Dark Metal', AMP], [382, 'Digi Transistor', AMP], [383, 'Digi Brown', AMP], [384, 'Digi Mosh', AMP], [341, 'Dread Acoustic', ACOUSTIC], [340, 'Jumbo Acoustic', ACOUSTIC], [306, 'Direct', DIRECT]];
export const cab = [[570, 'Direct, no cabinet', []], [571, 'Champ 1x8', []], [572, 'Deluxe 1x12', []], [573, 'Deluxe Reverb 1x12', []], [623, 'British 1x12', []], [624, 'Gibson 1x12', []], [577, 'Blonde Bassman 2x12', []], [576, 'Twin 2x12', []], [613, 'British 2x12', []], [626, 'Jazz 2x12', []], [579, 'Bassman 4x10', []], [614, 'Classic 4x12', []], [616, 'Greenback 4x12', []], [584, 'Fane 4x12', []], [583, 'Boutique 4x12', []], [622, 'Vintage 4x12', []], [625, 'Rectifier 4x12', []], [609, 'Digi Solo 4x12', []], [611, 'Digi Bright 2x12', []], [618, 'Digi Metal 4x12', []], [619, 'Digi Rock 4x12', []], [620, 'Digi Alt Rock 4x12', []], [621, 'Digi Vintage 4x12', []], [612, 'Digi Chunk 4x12', []], [608, 'Digi Spank', []], [585, 'Speaker compensation', []]];
export const eq = [[3203, 'Low level', 'eq'], [3204, 'Mid level', 'eq'], [3205, 'High level', 'eq'], [3213, 'Low frequency', 'lowHz'], [3214, 'Mid frequency', 'midHz'], [3215, 'High frequency', 'highHz'], [3216, 'Low bandwidth', 'width'], [3217, 'Mid bandwidth', 'width'], [3218, 'High bandwidth', 'width']];
export const gate = [
  [768, 'Gate', [[710, 'Threshold', 'n'], [712, 'Attack', 'n'], [713, 'Release', 'n'], [714, 'Attenuation', 'n']]],
  [769, 'Swell', [[711, 'Sensitivity', 'n'], [712, 'Attack', 'n'], [713, 'Release', 'n'], [714, 'Attenuation', 'n']]],
];
export const fx = [
  [891, 'CE Chorus', [[837, 'Speed', 'n'], [838, 'Depth', 'n']]],
  [892, 'TC Chorus', [[837, 'Speed', 'n'], [848, 'Width', 'n'], [849, 'Intensity', 'n']]],
  [889, 'Chorus', [[837, 'Speed', 'n'], [838, 'Depth', 'n'], [836, 'Level', 'n'], [840, 'Waveform', 'wave']]],
  [914, 'Glistening Chorus', [[837, 'Speed', 'n'], [838, 'Depth', 'n'], [836, 'Level', 'n']]],
  [890, 'Multi Chorus', [[837, 'Speed', 'n'], [838, 'Depth', 'n'], [836, 'Level', 'n'], [840, 'Waveform', 'wave']]],
  [893, 'Flanger', [[902, 'Speed', 'n'], [903, 'Depth', 'n'], [904, 'Regeneration', 'n'], [901, 'Level', 'n'], [905, 'Waveform', 'wave']]],
  [894, 'Triggered Flanger', [[1030, 'Speed', 'n'], [1031, 'Sensitivity', 'n'], [1028, 'LFO start', 'n'], [1032, 'Level', 'n']]],
  [895, 'MX Flanger', [[902, 'Speed', 'n'], [914, 'Width', 'n'], [904, 'Regeneration', 'n'], [917, 'Manual', 'n']]],
  [896, 'EH Flanger', [[918, 'Rate', 'n'], [919, 'Range', 'n'], [916, 'Color', 'n']]],
  [915, 'AD Flanger', [[902, 'Speed', 'n'], [920, 'Enhance', 'n'], [919, 'Range', 'n'], [921, 'Harmonics', 'odd'], [917, 'Manual', 'n']]],
  [897, 'Phaser', [[962, 'Speed', 'n'], [963, 'Depth', 'n'], [966, 'Regeneration', 'n'], [965, 'Level', 'n'], [967, 'Waveform', 'wave']]],
  [898, 'Triggered Phaser', [[1094, 'Speed', 'n'], [1095, 'Sensitivity', 'n'], [1092, 'LFO start', 'n'], [1096, 'Level', 'n']]],
  [899, 'MX Phaser', [[962, 'Speed', 'n'], [976, 'Intensity', 'n4']]],
  [900, 'EH Phaser', [[979, 'Rate', 'n'], [977, 'Color', 'on']]],
  [864, 'Vibrato', [[1284, 'Speed', 'n'], [1285, 'Depth', 'n']]],
  [865, 'Rotary', [[1346, 'Speed', 'n'], [1348, 'Intensity', 'n'], [1350, 'Doppler', 'n'], [1351, 'Crossover', 'n']]],
  [911, 'VibroPan', [[1314, 'Speed', 'n'], [1315, 'Depth', 'n'], [1316, 'Vibrato / pan', 'n'], [1317, 'Waveform', 'wave']]],
  [912, 'Unovibe', [[2884, 'Speed', 'n'], [2883, 'Intensity', 'n'], [2882, 'Chorus / vibrato', 'vibe'], [2885, 'Volume', 'n']]],
  [862, 'Tremolo', [[1156, 'Speed', 'n'], [1155, 'Depth', 'n'], [1157, 'Waveform', 'wave']]],
  [916, 'Scatter Tremolo', [[1156, 'Speed', 'n'], [1155, 'Depth', 'n']]],
  [904, 'Opto Tremolo', [[1156, 'Speed', 'n'], [1155, 'Depth', 'n']]],
  [905, 'Bias Tremolo', [[1156, 'Speed', 'n'], [1155, 'Depth', 'n']]],
  [863, 'Panner', [[1220, 'Speed', 'n'], [1219, 'Depth', 'n'], [1221, 'Waveform', 'wave']]],
  [906, 'Envelope Filter', [[1606, 'Sensitivity', 'n'], [1605, 'Range', 'n']]],
  [910, 'FX25 Envelope', [[1606, 'Sensitivity', 'n'], [1605, 'Range', 'n'], [1608, 'Blend', 'n']]],
  [907, 'AutoYa', [[1478, 'Speed', 'n'], [1482, 'Intensity', 'n'], [1483, 'Range', 'n49']]],
  [908, 'YaYa', [[1410, 'Pedal position', 'n'], [1417, 'Intensity', 'n'], [1418, 'Range', 'n49']]],
  [913, 'SynthTalk', [[1542, 'Attack', 'n'], [1547, 'Release', 'inf'], [1544, 'Sensitivity', 'n'], [1540, 'Vox', 'n'], [1545, 'Balance', 'bal']]],
  [909, 'Step Filter', [[3010, 'Speed', 'n'], [3011, 'Intensity', 'n']]],
  [917, 'Sample Hold', [[3012, 'Speed', 'n'], [3013, 'Intensity', 'n']]],
  [1344, 'Whammy', [[1795, 'Pedal position', 'n'], [1796, 'Mix', 'n'], [1797, 'Shift amount', 'whammy']]],
  [1347, 'Pitch Shift', [[1730, 'Shift amount', 'semi'], [1745, 'Mix', 'n']]],
  [1346, 'Detune', [[1668, 'Shift amount', 'cents'], [1667, 'Level', 'n']]],
  [1345, 'Harmony', [[2754, 'Shift amount', 'shift'], [2756, 'Key', 'key'], [2755, 'Scale', 'scale'], [2757, 'Level', 'n']]],
  [901, 'Octaver', [[1746, '1 octave down', 'n'], [1747, '2 octaves down', 'n'], [1748, 'Dry level', 'n']]],
];
export const delay = [
  [1052, 'Digital', [[1868, 'Time', 't5000'], [1863, 'Repeats', 'rep'], [1889, 'Ducker threshold', 'n'], [1890, 'Ducker level', 'n'], [1860, 'Level', 'n']]],
  [1053, 'Analog', [[1868, 'Time', 't5000'], [1863, 'Repeats', 'rep'], [1860, 'Level', 'n']]],
  [1058, 'DM Delay', [[1898, 'Repeat rate', 'dm'], [1895, 'Echo', 'n'], [1896, 'Intensity', 'n']]],
  [1057, 'Echoplex', [[1899, 'Time', 'echo'], [1893, 'Volume', 'n'], [1874, 'Repeats', 'n']]],
  [1054, 'Modulated', [[1900, 'Time', 't4990'], [1863, 'Repeats', 'rep'], [1860, 'Level', 'n'], [1873, 'Depth', 'n']]],
  [1055, 'Ping-pong', [[1868, 'Time', 't5000'], [1863, 'Repeats', 'rep'], [1889, 'Ducker threshold', 'n'], [1890, 'Ducker level', 'n'], [1860, 'Level', 'n']]],
  [1064, 'Reverse', [[1901, 'Time', 't4650'], [1863, 'Repeats', 'rep'], [1902, 'Mix', 'n']]],
  [1056, 'Tape', [[1900, 'Time', 't4990'], [1863, 'Repeats', 'rep'], [1860, 'Level', 'n'], [1891, 'Wow', 'n'], [1892, 'Flutter', 'n']]],
];
export const reverb = [
  [1146, 'Twin Spring', [[1925, 'Level', 'n']]],
  [1150, 'Lexicon Ambience', [[1922, 'Pre-delay', 'n15'], [1927, 'Decay', 'n'], [1933, 'Liveliness', 'n'], [1925, 'Level', 'n']]],
  [1149, 'Lexicon Studio', [[1922, 'Pre-delay', 'n15'], [1927, 'Decay', 'n'], [1933, 'Liveliness', 'n'], [1925, 'Level', 'n']]],
  [1148, 'Lexicon Room', [[1922, 'Pre-delay', 'n15'], [1927, 'Decay', 'n'], [1933, 'Liveliness', 'n'], [1925, 'Level', 'n']]],
  [1147, 'Lexicon Hall', [[1922, 'Pre-delay', 'n15'], [1927, 'Decay', 'n'], [1933, 'Liveliness', 'n'], [1925, 'Level', 'n']]],
  [1151, 'EMT Plate', [[1922, 'Pre-delay', 'n15'], [1927, 'Decay', 'n'], [1933, 'Liveliness', 'n'], [1925, 'Level', 'n']]],
];
