// Where each setting of a Roland VG-99 / VB-99 patch stands in the editor. The numbers are the OS's own parameter numbers (first column of
// roland-vg99-fw.js / roland-vb99-fw.js). Which settings belong to which type is read from the OS's display pages and its choice of
// pages by type. docs/devices/roland-vg99.md

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** One row: parameters from..to stand on card `card` of section `section`; when: [[parameter, values], ...], all must hold. */
const row = (from, to, section, card, when = [], names = {}) => ({ from, to, section, card, when, names });

/** The rows of side A and the same for side B: the second side's parameters come `by` numbers later. */
const sides = (by, list) => list.flatMap((r) => ['a', 'b'].map((side, n) => {
  const move = (i) => i + n * by;
  return { ...r, from: move(r.from), to: move(r.to), section: r.section.replace('*', side), when: r.when.map(([i, v]) => [move(i), v]), names: Object.fromEntries(Object.entries(r.names).map(([i, t]) => [move(Number(i)), t])) };
}));

const NOT_SHOWN = 'Not on the display';
const EGTR = 0, ACOUSTIC = 1, BASS = 2, SYNTH = 3;

/** MOD 1 / MOD 2: the bytes of each effect type inside a MOD block (first, last, type number), the same in both units. */
export const MOD_BLOCKS = [0x2a00, 0x2c00, 0x3200, 0x3400]; // MOD 1 A, MOD 2 A, MOD 1 B, MOD 2 B
const MOD_BOTH = [[0x02, 0x06, 0], [0x07, 0x0c, 1], [0x0d, 0x13, 2], [0x14, 0x1a, 3], [0x1b, 0x1d, 6], [0x1e, 0x25, 7], [0x26, 0x2d, 8], [0x2e, 0x30, 9], [0x31, 0x34, 10], [0x35, 0x37, 11], [0x38, 0x3b, 12], [0x3c, 0x3d, 13],
  [0x45, 0x4a, 17], [0x4b, 0x52, 18], [0x53, 0x55, 19], [0x56, 0x60, 21], [0x61, 0x6b, 22], [0x6c, 0x7a, 23], [0x7b, 0x7f, 24], [0x80, 0x82, 25], [0x83, 0x88, 26], [0x89, 0x91, 27], [0x92, 0x95, 32], [0x9d, 0xb4, 22]];
/** Inside a type, settings that count with some of its choices only: [first, last, byte of the choice, its values]. */
export const MOD_WHEN = [
  [0x4c, 0x4d, 0x4b, [0, 1]], [0x4e, 0x4e, 0x4b, [0]], [0x51, 0x51, 0x4b, [1]], // Humanizer: vowels not at RANDOM, sensitivity at PICK, manual at AUTO
  [0x66, 0x69, 0x61, [1, 2]], [0x9d, 0xa8, 0x62, [29]], [0xa9, 0xb4, 0x66, [29]], [0xa9, 0xb4, 0x61, [1, 2]], // Harmonist: a second voice, the scale of a USER harmony
  [0x73, 0x78, 0x6c, [1, 2]], // Pitch shift: a second voice
];

const PEDAL = { PITCH: [1], FILTER: [2] };
/** D beam and ribbon: `at` is the function's number, t and f those of the T-arm and the filter; the D beam has a freeze as well. */
const beam = (at, card, t, f, freeze = false) => {
  const pitch = freeze ? [[at, PEDAL.PITCH], [t - 2, [0]]] : [[at, PEDAL.PITCH]];
  return [
    row(at, at, 'beam', card, [], { [at]: 'Function' }),
    ...(freeze ? [row(t - 2, t - 2, 'beam', card, [[at, PEDAL.PITCH]])] : []),
    row(t, t + 1, 'beam', card, pitch, { [t]: 'T-Arm Channel', [t + 1]: 'T-Arm Type' }), row(t + 2, t + 3, 'beam', card, [...pitch, [t + 1, [0, 1, 2]]], { [t + 2]: 'Down Min', [t + 3]: 'Down Max' }), row(t + 4, t + 5, 'beam', card, [...pitch, [t + 1, [3]]], { [t + 4]: 'Transpose Min', [t + 5]: 'Transpose Max' }),
    ...(freeze ? [row(t + 8, t + 8, 'beam', card, [[at, PEDAL.PITCH], [t - 2, [1]]]), ...['A', 'B'].map((s, n) => row(t + 9 + 4 * n, t + 12 + 4 * n, 'beam', card, [[at, PEDAL.PITCH], [t - 2, [1]], [t + 8, [n, 2]]], Object.fromEntries(['Attack', 'Release', 'Level', 'Direct'].map((x, k) => [t + 9 + 4 * n + k, `${s} ${x}`]))))] : []),
    row(f, f + 5, 'beam', card, [[at, PEDAL.FILTER]], { [f + 1]: 'Filter Type', [f + 2]: 'Freq Min', [f + 3]: 'Freq Max' }),
  ];
};

const CONTROLLERS = ['GK volume', 'GK S1, S2', 'CTL 1', 'CTL 2', 'EXP pedal', 'CTL 3', 'CTL 4', 'D Beam V', 'D Beam H', 'Ribbon on/off', 'Ribbon position', 'FC-300 EXP 1', 'FC-300 EXP SW 1', 'FC-300 EXP 2', 'FC-300 EXP SW 2', 'FC-300 CTL 1', 'FC-300 CTL 2', 'FC-300 EXP 3 / CTL 3', 'FC-300 CTL 4', 'FC-300 EXP 4 / CTL 5', 'FC-300 CTL 6', 'FC-300 EXP 5 / CTL 7', 'FC-300 CTL 8'];
const ASSIGN = ['Target', 'Min', 'Max', 'Switch Mode', 'Range Low', 'Range High'];
/** Two targets of a controller or an assign: the switches at `sw`, the settings at `at` and 8 numbers later. */
const targets = (sw, at, section, card) => [0, 1].flatMap((n) => [
  row(sw + n, sw + n, section, card, [], { [sw + n]: `Switch ${n + 1}` }),
  row(at + 8 * n, at + 8 * n + 5, section, card, [], Object.fromEntries(ASSIGN.map((t, k) => [at + 8 * n + k, `${t} ${n + 1}`]))),
]);
const controllers = (first) => CONTROLLERS.flatMap((card, n) => targets(first + 18 * n, first + 18 * n + 3, n < 11 ? 'ctl' : 'fc', card));
const assigns = (first, step) => range(0, 15).flatMap((n) => {
  const i = first + step * n, card = `Assign ${n + 1}`, s = n < 8 ? 'as1' : 'as2', pedal = step === 24 ? 0 : 1; // the VB-99 leaves two numbers free
  return [row(i, i, s, card), row(i + 1, i + 2, s, card, [[i, 'WAVE PEDAL']], { [i + 1]: 'Wave Rate', [i + 2]: 'Wave Form' }), row(i + 3, i + 5, s, card, [[i, 'INTRNL PEDAL']], { [i + 3]: 'Pedal Trigger', [i + 4]: 'Pedal Time', [i + 5]: 'Pedal Curve' }), ...targets(i + 6 + pedal, i + 9 + pedal, s, card)];
});
const vlink = (at) => [
  row(at, at + 3, 'link', 'V-LINK', [], { [at]: 'A: Palette', [at + 1]: 'A: Clip', [at + 2]: 'B: Palette', [at + 3]: 'B: Clip' }),
  ...[0, 1].flatMap((n) => { const i = at + 4 + 9 * n, card = `V-LINK assign ${n + 1}`; return [row(i, i + 3, 'link', card), row(i + 4, i + 5, 'link', card, [[i, 'WAVE PEDAL']], { [i + 4]: 'Wave Rate', [i + 5]: 'Wave Form' }), row(i + 6, i + 8, 'link', card, [[i, 'INTRNL PEDAL']], { [i + 6]: 'Pedal Trigger', [i + 7]: 'Pedal Time', [i + 8]: 'Pedal Curve' })]; }),
  row(at + 22, at + 27, 'link', 'String channels'),
];
const programs = (main, more) => [
  row(main, main + 2, 'send', 'Program change sent', [], { [main]: 'Bank MSB', [main + 1]: 'Bank LSB', [main + 2]: 'Program' }),
  ...range(0, 5).map((n) => row(more + 3 * n, more + 3 * n + 2, 'send', `Program change ${n + 2}`, [], { [more + 3 * n]: 'Bank MSB', [more + 3 * n + 1]: 'Bank LSB', [more + 3 * n + 2]: 'Program' })),
];
const toMidi = (at, card) => [row(at, at + 7, 'send', card, [], { [at + 4]: 'CC 1 Source', [at + 5]: 'CC 1 Number', [at + 6]: 'CC 2 Source', [at + 7]: 'CC 2 Number' })];
/** Mixer, dynamic, reverb, delay and total EQ: the same 62 numbers in both units, from the patch level on. */
const mixer = (at) => [
  row(at, at + 6, 'mix', 'Levels and outputs'),
  row(at + 7, at + 12, 'mix', 'Dynamic', [], { [at + 7]: 'Switch', [at + 9]: 'Type' }), row(at + 13, at + 14, 'mix', 'Dynamic', [[at + 9, [0]]]), row(at + 15, at + 16, 'mix', 'Dynamic', [[at + 9, [1]]]), row(at + 17, at + 18, 'mix', 'Dynamic', [[at + 9, [2]]]), row(at + 19, at + 19, 'more', NOT_SHOWN, [], { [at + 19]: 'Dynamic, Param 7' }),
  row(at + 21, at + 21, 'mix', 'Mix A', [], { [at + 21]: 'A/B Balance' }), row(at + 22, at + 27, 'mix', 'Mix A', [], { [at + 25]: 'Reverb Send', [at + 26]: 'Delay Send' }), row(at + 28, at + 33, 'mix', 'Mix B', [], { [at + 31]: 'Reverb Send', [at + 32]: 'Delay Send' }),
  row(at + 34, at + 42, 'mix', 'Mixer reverb'), row(at + 44, at + 50, 'mix', 'Mixer delay'), row(at + 52, at + 61, 'mix', 'Mixer EQ'),
];

/** The rows both effect sides share, as [first number of each effect]; the two units keep the same order inside an effect. */
const delay = (type) => sides(25, [
  row(type - 2, type - 2, 'fx*', 'Delay'), row(type, type, 'fx*', 'Delay'), ...[[1, 1], [3, 4], [19, 19]].map(([a, b]) => row(type + a, type + b, 'fx*', 'Delay', [[type, [0, 1, 2, 6, 7, 8, 9, 10, 11]]])), row(type + 2, type + 2, 'fx*', 'Delay', [[type, [1]]]),
  row(type + 5, type + 8, 'fx*', 'Delay', [[type, [3, 4, 5]]], Object.fromEntries(['Time', 'Feedback', 'High Cut', 'Level'].map((t, k) => [type + 5 + k, `Delay 1 ${t}`]))),
  row(type + 9, type + 12, 'fx*', 'Delay', [[type, [3, 4, 5]]], Object.fromEntries(['Time', 'Feedback', 'High Cut', 'Level'].map((t, k) => [type + 9 + k, `Delay 2 ${t}`]))),
  row(type + 13, type + 16, 'fx*', 'Delay', [[type, [9]]]), row(type + 17, type + 18, 'fx*', 'Delay', [[type, [10]]]), row(type + 20, type + 20, 'fx*', 'Delay'),
]);
const poly = (type, list) => list.flatMap(([v, a, b, when = [], names = {}]) => row(a, b, 'poly', 'Poly FX', [[type, [v]], ...when], names));

// ------------------------------------------------------------------ VG-99
const VG = [
  row(16, 17, 'patch', 'Patch', [], { 17: 'GK Set' }), row(21, 22, 'patch', 'Patch'), row(1150, 1150, 'patch', 'Patch'), row(1152, 1152, 'patch', 'Patch'),
  row(23, 28, 'patch', 'Panel knobs', [], Object.fromEntries(range(23, 28).map((i) => [i, `Knob ${i - 22}`]))), row(29, 30, 'patch', 'FC-300 amp control'),
  ...programs(18, 31), ...toMidi(49, 'Guitar to MIDI'), ...beam(57, 'D Beam', 60, 79, true), ...beam(86, 'Ribbon', 88, 96),
  ...controllers(103), ...assigns(517, 24), ...vlink(901), ...mixer(1826),
  // alternate tuning
  ...sides(84, [
    row(1156, 1156, 'tune*', 'Tuning'), row(1157, 1157, 'tune*', 'Tuning'), row(1168, 1173, 'tune*', 'Tuning', [[1157, [12]]]), row(1160, 1160, 'tune*', 'Detune'), row(1176, 1181, 'tune*', 'Detune'),
    row(1161, 1161, 'tune*', '12 strings'), row(1182, 1187, 'tune*', '12 strings'), row(1188, 1193, 'tune*', '12 strings: fine'), row(1194, 1199, 'tune*', '12 strings: level'), row(1200, 1205, 'tune*', '12 strings: delay'),
    row(1162, 1163, 'tune*', 'Harmony'), row(1206, 1217, 'tune*', 'Harmony', [[1163, [29]]]), row(1166, 1166, 'tune*', 'Bend'), row(1220, 1225, 'tune*', 'Bend'),
  ]),
  // COSM guitar
  ...sides(4, [row(1323, 1324, 'cos*', 'COSM guitar', [], { 1323: 'Switch' })]),
  ...[[0, 1324], [44, 1328]].flatMap(([by, kind], n) => { // E.GTR
    const s = `cos${'ab'[n]}`, on = [kind, [EGTR]], T = 1331 + by, g = (a, b, when = [], names = {}) => row(a + by, b + by, s, 'E.GTR', [on, ...when], Object.fromEntries(Object.entries(names).map(([i, t]) => [Number(i) + by, t])));
    const own = [T, [9]], card = (a, b, c, when = []) => row(a + by, b + by, s, c, [on, own, ...when]);
    return [g(1331, 1331), g(1332, 1332, [[T, [2, 3, 4, 5, 6, 7]]]), g(1333, 1333, [[T, [0, 1]]]), g(1334, 1334, [[T, [8]]]), g(1335, 1335), g(1338, 1338), g(1348, 1348, [own], { 1348: 'Body Type' }), g(1349, 1353, [own]), g(1354, 1354, [own, [1353 + by, [0]]]), g(1355, 1355, [own, [1353 + by, [1]]]), g(1356, 1357, [own]),
      card(1358, 1360, 'Rear pickup'), card(1362, 1362, 'Rear pickup'), card(1363, 1365, 'Center pickup', [[1353 + by, [1]]]), card(1367, 1367, 'Center pickup', [[1353 + by, [1]]]), card(1368, 1370, 'Front pickup'), card(1372, 1372, 'Front pickup')];
  }),
  ...[[0, 1324], [38, 1328]].flatMap(([by, kind], n) => [[1419, 1419], [1420, 1423, 0], [1424, 1427, 1], [1428, 1436, 2], [1437, 1440, 3], [1441, 1444, 4], [1445, 1454, 5]].map(([a, b, v]) => row(a + by, b + by, `cos${'ab'[n]}`, 'Acoustic', [[kind, [ACOUSTIC]], ...(v === undefined ? [] : [[1419 + by, [v]]])]))),
  ...[[0, 1324], [13, 1328]].flatMap(([by, kind], n) => [[1495, 1495], [1496, 1496], [1497, 1498, 0], [1499, 1499]].map(([a, b, v]) => row(a + by, b + by, `cos${'ab'[n]}`, 'Bass', [[kind, [BASS]], ...(v === undefined ? [] : [[1495 + by, [v]]])]))),
  ...[[0, 1324], [89, 1328]].flatMap(([by, kind], n) => [[1585, 1585], [1586, 1586, 0], [1588, 1612, 0], [1613, 1618, 1], [1619, 1624, 2], [1625, 1629, 3], [1630, 1635, 4], [1636, 1640, 5], [1641, 1646, 6], [1647, 1652, 7], [1653, 1656, 8], [1657, 1660, 9], [1661, 1671, 10]]
    .map(([a, b, v]) => row(a + by, b + by, `cos${'ab'[n]}`, 'Synth', [[kind, [SYNTH]], ...(v === undefined ? [] : [[1585 + by, [v]]])]))),
  ...sides(32, [row(1521, 1530, 'cos*', 'COSM EQ'), row(1531, 1536, 'cos*', 'String pans'), row(1537, 1542, 'cos*', 'String levels'), row(1543, 1545, 'cos*', 'Pickup mix'), row(1548, 1550, 'cos*', 'COSM noise suppressor')]),
  // poly FX
  row(1763, 1765, 'poly', 'Poly FX', [], { 1763: 'Channel', 1764: 'Switch' }),
  ...poly(1765, [[0, 1768, 1768], [0, 1769, 1770, [[1768, [0]]]], [0, 1771, 1772, [[1768, [1]]]], [0, 1773, 1775], [1, 1778, 1783], [3, 1818, 1819]]),
  ...['-1 octave', '-2 octaves', 'Direct'].map((c, n) => row(1798 + 6 * n, 1803 + 6 * n, 'poly', `Poly octave: ${c}`, [[1765, [2]]])),
  // effects
  ...sides(49, [
    row(1918, 1918, 'fx*', 'COSM amp'), row(1920, 1920, 'fx*', 'COSM amp'), ...[[1921, 1926], [1928, 1931], [1936, 1936]].map(([a, b]) => row(a, b, 'fx*', 'COSM amp', [[1920, range(0, 46)]], { 1929: 'Solo', 1930: 'Solo Level' })),
    row(1932, 1935, 'fx*', 'COSM amp', [[1920, range(0, 46)]]), row(1937, 1943, 'fx*', 'Custom amp', [[1920, [46]]]), row(1944, 1948, 'fx*', 'Custom speaker', [[1920, range(0, 46)], [1931, [9]]]),
    row(1949, 1955, 'fx*', 'COSM amp', [[1920, [47, 48]]]), row(1958, 1958, 'fx*', 'COSM amp', [[1920, [47]]]), row(1961, 1961, 'fx*', 'COSM amp', [[1920, [48]]]), row(1962, 1965, 'fx*', 'COSM amp', [[1920, [47, 48]]]),
  ]),
  ...sides(49, [row(1927, 1927, 'fx*', 'COSM amp', [[1920, [0, 1, 2, 5, 6, 7, 8, 9, 10, 12, 19, 20, 21, 46]]])]),
  ...sides(11, [row(2017, 2017, 'fx*', 'Compressor'), row(2019, 2019, 'fx*', 'Compressor'), row(2020, 2021, 'fx*', 'Compressor', [[2019, [0]]]), row(2022, 2023, 'fx*', 'Compressor', [[2019, [1]]]), row(2024, 2025, 'fx*', 'Compressor')]),
  ...sides(15, [row(2039, 2039, 'fx*', 'OD/DS'), row(2041, 2046, 'fx*', 'OD/DS'), row(2047, 2051, 'fx*', 'OD/DS', [[2041, [30]]], { 2047: 'Custom Type', 2048: 'Custom Bottom', 2049: 'Custom Top', 2050: 'Custom Low', 2051: 'Custom High' })]),
  ...sides(12, [row(2069, 2069, 'fx*', 'Wah'), row(2071, 2073, 'fx*', 'Wah'), row(2074, 2078, 'fx*', 'Wah', [[2071, [6]]], { 2074: 'Custom Type' })]),
  ...sides(15, [row(2093, 2093, 'fx*', 'EQ'), row(2095, 2105, 'fx*', 'EQ')]),
  ...delay(2125),
  ...sides(11, [row(2173, 2173, 'fx*', 'Chorus'), row(2175, 2181, 'fx*', 'Chorus')]),
  ...sides(12, [row(2195, 2195, 'fx*', 'Reverb'), row(2197, 2204, 'fx*', 'Reverb')]),
  ...sides(7, [row(3135, 3135, 'fx*', 'Noise suppressor'), row(3137, 3139, 'fx*', 'Noise suppressor')]), ...sides(4, [row(3149, 3150, 'fx*', 'Foot volume')]),
  ...sides(10, [row(2219, 2219, 'mod*', 'MOD 1'), row(2221, 2221, 'mod*', 'MOD 1'), row(2223, 2223, 'mod*', 'MOD 2'), row(2225, 2225, 'mod*', 'MOD 2')]),
  // what the OS keeps but shows on no page
  ...[[1167, 1167, 'Tuning A'], [1226, 1235, 'Tuning A'], [1251, 1251, 'Tuning B'], [1310, 1319, 'Tuning B'], [1336, 1337, 'E.GTR A'], [1339, 1347, 'E.GTR A'], [1361, 1361, 'E.GTR A, rear'], [1366, 1366, 'E.GTR A, center'], [1371, 1371, 'E.GTR A, front'], [1380, 1381, 'E.GTR B'], [1383, 1391, 'E.GTR B'], [1405, 1405, 'E.GTR B, rear'], [1410, 1410, 'E.GTR B, center'], [1415, 1415, 'E.GTR B, front'],
    [1500, 1505, 'Bass A'], [1513, 1518, 'Bass B'], [1587, 1587, 'Synth A'], [1676, 1676, 'Synth B'], [1822, 1824, 'Freeze'], [1956, 1957, 'Bass amp A'], [1959, 1960, 'Bass amp A'], [2005, 2006, 'Bass amp B'], [2008, 2009, 'Bass amp B']].map(([a, b, what]) => ({ ...row(a, b, 'more', NOT_SHOWN), what })),
  { ...row(1784, 1795, 'more', NOT_SHOWN, [], Object.fromEntries(range(1784, 1795).map((i) => [i, `${i - 1783}`]))), what: 'Poly distortion, value' },
];

// ------------------------------------------------------------------ VB-99
const per6 = (type, v, at, cards) => cards.map((c, n) => row(at + 6 * n, at + 6 * n + 5, 'poly', c, [[type, [v]]]));
const VB = [
  row(16, 17, 'patch', 'Patch', [], { 17: 'GK Set' }), row(21, 22, 'patch', 'Patch'), row(1127, 1127, 'patch', 'Patch'), row(1126, 1126, 'patch', 'Patch'),
  row(23, 28, 'patch', 'Panel knobs', [], Object.fromEntries(range(23, 28).map((i) => [i, `Knob ${i - 22}`]))), row(29, 30, 'patch', 'FC-300 amp control'),
  ...programs(18, 32), row(31, 31, 'send', 'Bass to MIDI', [], { 31: 'Switch' }), ...toMidi(50, 'Bass to MIDI'), ...beam(58, 'D Beam', 62, 82, true), ...beam(89, 'Ribbon', 91, 99),
  ...controllers(106), ...assigns(521, 26), ...vlink(936), ...mixer(1986),
  // pitch shift and harmony of the strings
  ...sides(53, [
    row(1129, 1130, 'tune*', 'Pitch shift'), row(1132, 1137, 'tune*', 'Pitch shift', [[1130, [0]]]), row(1138, 1143, 'tune*', 'Fine', [[1130, [0]]]), row(1131, 1131, 'tune*', 'Pitch shift', [[1130, [1]]]), row(1156, 1167, 'tune*', 'Harmony scale', [[1130, [1]], [1131, [29]]]),
    row(1168, 1173, 'tune*', 'Bend'), row(1144, 1149, 'tune*', 'Level'), row(1174, 1179, 'tune*', 'Direct'), row(1150, 1155, 'tune*', 'Delay time'),
  ]),
  // COSM bass
  ...sides(5, [row(1259, 1260, 'cos*', 'COSM bass', [], { 1259: 'COSM Bass' }), row(1261, 1261, 'cos*', 'COSM bass', [[1259, [2]]])]),
  ...[1260, 1265].flatMap((kind, n) => {
    const s = `cos${'ab'[n]}`, part = (by, card, v, list) => list.map(([a, b, when = [], c = card]) => row(a + n * by, b + n * by, s, c, [[kind, [v]], ...when.map(([i, x]) => [i + n * by, x])]));
    const T = 1427, C = 1444, vari = (c) => [[T, [9]], [C, c]];
    return [
      ...part(28, 'E.GTR', 0, [[1269, 1269], [1270, 1270, [[1269, [1]]]], [1271, 1271, [[1269, [0]]]], [1273, 1274]]),
      ...part(51, 'Acoustic', 1, [[1361, 1373]]),
      ...part(43, 'E.Bass', 2, [[1427, 1428], [1429, 1430, [[T, [0, 1, 5, 6, 7, 8]]]], [1432, 1432, [[T, [0, 1, 2, 3, 6]]]], [1433, 1435, [[T, [5]]]], [1436, 1437, [[T, [7]]]], [1438, 1438, [[T, [4]]]], [1440, 1440, [[T, [4]]]], [1441, 1443, [[T, [8]]]], [C, C, [[T, [9]]]]]),
      ...part(43, 'E.Bass', 2, [[1429, 1430, vari([0, 1])], [1431, 1431, vari([2, 3])], [1445, 1445, vari([1, 2])], [1446, 1447, vari([0])], [1438, 1438, vari([3])], [1440, 1440, vari([3])]]),
      ...part(43, 'Rear pickup', 2, [[1450, 1458, [[T, [9]]]]]), ...part(43, 'Front pickup', 2, [[1459, 1467, [[T, [9]]]]]),
      ...part(106, 'Synth', 3, [[1577, 1578], ...[[1579, 1605], [1606, 1611], [1612, 1617], [1618, 1622], [1623, 1628], [1629, 1633], [1634, 1639], [1640, 1645], [1646, 1649], [1650, 1653], [1654, 1664], [1665, 1680]].map(([a, b], v) => [a, b, [[1577, [v]]]])]),
    ];
  }),
  ...sides(32, [row(1513, 1522, 'cos*', 'COSM EQ'), row(1523, 1528, 'cos*', 'String pans'), row(1529, 1534, 'cos*', 'String levels'), row(1535, 1537, 'cos*', 'Pickup mix'), row(1540, 1542, 'cos*', 'COSM noise suppressor')]),
  // poly FX
  row(1789, 1791, 'poly', 'Poly FX', [], { 1789: 'Channel', 1790: 'Switch' }),
  ...per6(1791, 0, 1794, ['Sustain', 'Attack', 'Tone', 'Level']), ...per6(1791, 3, 1874, ['Low gain', 'Low mid frequency', 'Low mid Q', 'Low mid gain', 'High mid frequency', 'High mid Q', 'High mid gain', 'High gain', 'Total gain']),
  ...per6(1791, 4, 1820, ['Attack', 'Threshold', 'Ratio', 'Release', 'Tone', 'Level']), ...per6(1791, 5, 1930, ['-1 octave', '-2 octaves', 'Direct']), ...per6(1791, 6, 1955, ['Effect', 'Direct']), ...per6(1791, 8, 1973, ['String type', 'Level']),
  ...poly(1791, [[1, 1858, 1861], [2, 1865, 1871, [], { 1865: 'Drive type' }], [6, 1950, 1954], [7, 1969, 1970]]),
  // effects
  ...sides(40, [
    row(2078, 2078, 'fx*', 'COSM amp'), row(2080, 2080, 'fx*', 'COSM amp'), ...[[2081, 2086, 8, 11], [2087, 2087, 8, 9], [2088, 2097, 8, 11], [2098, 2102, 0, 7], [2106, 2107, 3, 3], [2108, 2108, 1, 1], [2109, 2109, 2, 2], [2110, 2110, 5, 5], [2111, 2111, 6, 6], [2112, 2116, 0, 7]]
      .map(([a, b, lo, hi]) => row(a, b, 'fx*', 'COSM amp', [[2080, range(lo, hi)]], { 2095: 'Mic level', 2114: 'Mic level' })),
    row(2103, 2103, 'fx*', 'COSM amp', [[2080, [1, 3, 4]]]), row(2104, 2104, 'fx*', 'COSM amp', [[2080, [1, 2, 3, 5, 6]]]), row(2105, 2105, 'fx*', 'COSM amp', [[2080, [0, 7]]]),
  ]),
  ...sides(21, [row(2159, 2159, 'fx*', 'Compressor'), row(2161, 2163, 'fx*', 'Compressor'), row(2164, 2165, 'fx*', 'Compressor', [[2161, [0, 1]]]), row(2166, 2169, 'fx*', 'Compressor', [[2161, [2, 3, 4]]]), row(2170, 2176, 'fx*', 'Compressor', [[2161, [5]]]), row(2177, 2177, 'fx*', 'Compressor', [[2161, [6]]])]),
  ...sides(16, [row(2201, 2201, 'fx*', 'OD/DS'), row(2203, 2208, 'fx*', 'OD/DS')]), ...sides(15, [row(2233, 2233, 'fx*', 'EQ'), row(2235, 2245, 'fx*', 'EQ')]), ...delay(2265), ...sides(11, [row(2313, 2313, 'fx*', 'Chorus'), row(2315, 2321, 'fx*', 'Chorus')]),
  ...sides(7, [row(3391, 3391, 'fx*', 'Noise suppressor'), row(3393, 3395, 'fx*', 'Noise suppressor')]), ...sides(4, [row(3405, 3406, 'fx*', 'Foot volume')]),
  ...sides(10, [row(2335, 2335, 'mod*', 'MOD 1'), row(2337, 2337, 'mod*', 'MOD 1'), row(2339, 2339, 'mod*', 'MOD 2'), row(2341, 2341, 'mod*', 'MOD 2')]),
  ...[[1439, 1439, 'E.Bass A'], [1482, 1482, 'E.Bass B'], [1862, 1862, 'Poly defret, second']].map(([a, b, what]) => ({ ...row(a, b, 'more', NOT_SHOWN), what })),
  ...[[1448, 'E.Bass A, value 1'], [1449, 'E.Bass A, value 2'], [1491, 'E.Bass B, value 1'], [1492, 'E.Bass B, value 2']].map(([i, t]) => row(i, i, 'more', NOT_SHOWN, [], { [i]: t })),
];

/** One unit: rows by parameter number, the effect chain of both sides, and the MOD types with the bytes they use. */
export const LAYOUT = {
  vg99: { rows: VG, chains: [1889, 1904], links: 13, mods: [...MOD_BOTH, [0x3e, 0x44, 16], [0x96, 0x9c, 14]],
    // the order of the unit's own MOD list (0A84514); the other numbers of the value list have no settings
    offer: [7, 8, 6, 9, 2, 3, 25, 23, 22, 24, 27, 26, 11, 10, 19, 18, 13, 14, 16, 12, 17, 0, 1, 21, 32],
    chain: ['COSM GUITAR', 'MOD1', 'COMP', 'WAH', 'OD/DS', 'AMP', 'EQ', 'MOD2', 'DELAY', 'CHORUS', 'REVERB', 'NS', 'FOOT VOLUME'], user: [1157, 12] },
  vb99: { rows: VB, chains: [2049, 2064], links: 12, mods: [...MOD_BOTH, [0x3e, 0x44, 33], [0x96, 0x9c, 34], [0xb5, 0xb9, 35], [0xba, 0xc1, 36]],
    offer: [7, 8, 6, 9, 33, 2, 3, 34, 25, 23, 22, 24, 27, 26, 11, 10, 19, 18, 13, 12, 17, 0, 1, 35, 21, 36, 32],
    // other lists whose order on the unit is not the order of their values: an assign's Min and Max count in the unit's order
    order: { 0x1801: [2, 1, 3, 0], 0x1c01: [2, 1, 3, 0], 0x1a00: [0, 10, 11, 3, 1, 4, 7, 8, 9], 0x1e00: [0, 10, 11, 3, 1, 4, 7, 8, 9], 0x2002: [0, 4, 1, 2, 3, 5, 6, 7, 8] },
    chain: ['COSM BASS', 'NORMAL PU', 'MOD1', 'COMP', 'OD/DS', 'AMP', 'EQ', 'NS', 'FOOT VOLUME', 'MOD2', 'DELAY', 'CHORUS'] },
};
export const NOT_ON_DISPLAY = NOT_SHOWN;
