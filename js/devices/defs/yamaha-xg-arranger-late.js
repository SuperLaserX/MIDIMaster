// Settings of the late arrangers (PSR-S950, CVP-609, CVP-709) for the page Panel that no document has: split points, tap sound, style channels, Multi Pad bank,
// speaker and Master Compressor. Messages, ranges and names are those of the units' own programs (docs/devices/yamaha-psr-s950.md).
const range = (n) => Array.from({ length: n }, (_, i) => i), own = (...b) => [0xf0, 0x43, 0x73, 1, ...b, 0xf7];
const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`, signed = (v) => (v < 64 ? String(v - 64) : `+${v - 64}`);
/** The sounds of the tap function: key 13 and up of the standard kit. */
const TAP = ['Surdo Mute', 'Surdo Open', 'Hi Q', 'Whip Slap', 'Scratch H', 'Scratch L', 'Finger Snap', 'Click Noise', 'Mtrnm Click', 'Mtrnm Bell', 'Seq Click L', 'Seq Click H', 'Brush Tap', 'Brush Swirl', 'Brush Slap', 'Brush TapSwl', 'Snare Roll', 'Castanet', 'Snare Soft', 'Sticks', 'Kick Soft', 'Open RimShot', 'Kick Tight', 'Kick', 'Side Stick', 'Snare', 'Hand Clap', 'Snare Tight', 'Floor Tom L', 'Hi-Hat Close', 'Floor Tom H', 'Hi-Hat Pedal', 'Low Tom', 'Hi-Hat Open', 'Mid Tom L', 'Mid Tom H', 'Crash Cymbl1', 'High Tom', 'Ride Cymbl 1', 'Chinese Cym', 'Ride Cym Cup', 'Tambourine', 'Splash Cym', 'Cowbell', 'Crash Cymbl2', 'Vibraslap', 'Ride Cymbl 2', 'Bongo H', 'Bongo L', 'Conga H Mute', 'Conga H Open', 'Conga L', 'Timbale H', 'Timbale L', 'Agogo H', 'Agogo L', 'Cabasa', 'Maracas', 'Samba Whsl H', 'Samba Whsl L'];
const TAP_CAPS = { 'Brush TapSwl': 'BRSH TP SWRL', 'Open RimShot': 'OPEN RIM SHT' };
const CHANNELS = ['RHY1', 'RHY2', 'BASS', 'CHD1', 'CHD2', 'PAD', 'PHR1', 'PHR2'], PRESETS = ['BASIC', 'MODERATE', 'LIVE', 'DANCE FLOOR', 'PUNCH', 'USER1', 'USER2', 'USER3', 'USER4', 'USER5'], COMP_TYPES = ['NORMAL', 'LOW', 'MID', 'HIGH', 'LOW/HIGH', 'LOW/MID', 'MID/HIGH', 'FULL BIT', 'WILD', 'ATTACKY', 'LOW END', 'HARD', 'BASIC'], COMP_BASIC = 12;
/** Places in the page's data, after the Harmony/Echo settings. */
const AT = { splitStyle: 38, splitLeft: 39, tapSound: 40, tapVelocity: 41, speaker: 42, comp: 43, pad: 53, channels: 54, size: 62 };
/** Master Compressor: [the message's number, label, lowest, highest]. The program has names for the first five values only (as settings of its effect type MULTI BAND COMP). */
const COMP = [[2, 'Threshold Offset', 32, 96], [3, 'Low Gain Offset', 1, 127], [4, 'Mid Gain Offset', 1, 127], [5, 'High Gain Offset', 1, 127], [7, 'Offset 7', 57, 71], [8, 'Offset 8', 44, 84], [9, 'Offset 9', 57, 71]];
const compAt = (n) => AT.comp + n, compPreset = (d, v) => { d[compAt(0)] = v; d[compAt(1)] = v < 5 ? COMP_BASIC : 0; for (const [n] of COMP) d[compAt(n)] = 64; };

/** spec: { split: [lowest, highest key], caps: true for a unit that writes the tap sounds in capitals, cvp: true for the speaker and the Master Compressor, pads: PADS of the unit } */
export function lateSettings(spec) {
  const [low, high] = spec.split, splits = range(high - low + 1).map((i) => [low + i, noteName(low + i)]), onOff = [[0, 'Off'], [127, 'On']];
  const put = (d, k, v) => { d[AT[k]] = v; if (d[AT.splitLeft] < d[AT.splitStyle]) d[k === 'splitStyle' ? AT.splitLeft : AT.splitStyle] = v; }; // the unit keeps Left at or above Style
  const split = (k, label, part, help) => ({ key: k, label, group: 'Split point', offset: AT[k], min: low, max: high, control: 'list', options: splits, get: (d) => d[AT[k]], set: (d, v) => put(d, k, v), help, send: (v) => own(0x51, 0, 0, 0, 3, part, 0, v) });
  const channel = (i) => ({ key: `styleChannel${i}`, label: CHANNELS[i], group: 'Style channels', offset: AT.channels + i, min: 0, max: 127, options: onOff, control: 'switch', send: (_v, _c, d) => own(0x51, 5, 0, 0, 8, ...d.subarray(AT.channels, AT.channels + 8)) });
  const comp = (n, label, extra) => ({ key: `comp${n}`, label, group: 'Master Compressor', offset: compAt(n), min: 0, max: 127, send: (v) => own(0x50, 2, 0, n, v), ...extra });
  const params = [
    split('splitStyle', 'Style', 0x10, 'The highest key of the chord section. It moves Left up with it.'), split('splitLeft', 'Left', 3, 'The highest key of the part Left. It moves Style down with it.'),
    { key: 'tapSound', label: 'Tap Sound', group: 'Tap', offset: AT.tapSound, min: 13, max: 72, control: 'list', options: TAP.map((t, i) => [13 + i, spec.caps ? TAP_CAPS[t] ?? t.toUpperCase() : t]), help: 'The sound of the button TAP TEMPO.', send: (v) => own(0x50, 5, 1, 1, v) },
    { key: 'tapVelocity', label: 'Tap Velocity', group: 'Tap', offset: AT.tapVelocity, min: 0, max: 127, send: (v) => own(0x50, 5, 1, 2, v) },
    ...range(8).map(channel),
    ...(spec.pads ? [{ key: 'padBank', label: 'Multi Pad Bank', group: 'Multi Pad', offset: AT.pad, min: 0, max: spec.pads.length, control: 'list', options: [[0, 'None yet'], ...spec.pads.map(([, , t], i) => [i + 1, `${String(i + 1).padStart(3, '0')} ${t}`])], send: (v) => (v ? own(0x51, 7, 0, 0, 2, spec.pads[v - 1][0], spec.pads[v - 1][1]) : []) }] : []),
    ...(spec.cvp ? [
      { key: 'speaker', label: 'Speaker', group: 'Speaker', offset: AT.speaker, min: 0, max: 2, control: 'list', options: [[0, 'HEADPHONE SW'], [1, 'ON'], [2, 'OFF']], help: 'HEADPHONE SW: the speakers are off while headphones are connected.', send: (v) => own(0x50, 0, 3, 0, v) },
      comp(6, 'Master Compressor', { options: onOff, control: 'switch' }),
      comp(0, 'Preset', { max: 9, control: 'list', options: PRESETS.map((t, i) => [i, t]), get: (d) => d[compAt(0)], set: compPreset, help: 'Sets the type and all offsets below. USER1-USER5 are the unit\'s own memories: the page shows their factory state.' }),
      comp(1, 'Type', { max: 12, control: 'list', options: COMP_TYPES.map((t, i) => [i, t]) }),
      ...COMP.map(([n, label, min, max]) => comp(n, label, { min, max, format: signed, ...(n > 6 ? { help: 'The unit\'s program takes it, but has no name for it. It acts on all three bands.' } : {}) })),
    ] : []),
  ];
  const init = (d) => { d[AT.splitStyle] = d[AT.splitLeft] = 54; d[AT.tapSound] = 42; d[AT.tapVelocity] = 50; d.fill(127, AT.channels, AT.size); compPreset(d, 0); };
  /** What a message (after F0 43 73 01, without F7) says: d with it, or null. */
  const read = (b, d) => {
    const is = (...x) => x.every((v, i) => b[i] === v);
    if (is(0x51, 0, 0, 0, 3) && b.length === 8 && (b[5] === 3 || b[5] === 0x10) && b[7] >= low && b[7] <= high) { put(d, b[5] === 3 ? 'splitLeft' : 'splitStyle', b[7]); return d; }
    if (is(0x51, 5, 0, 0, 8) && b.length === 13) { b.slice(5).forEach((v, i) => { d[AT.channels + i] = v ? 127 : 0; }); return d; }
    if (spec.pads && is(0x51, 7) && b.length === 7 && b[4] === 2) { const i = spec.pads.findIndex(([x, y]) => x === b[5] && y === b[6]); if (i < 0) return null; d[AT.pad] = i + 1; return d; }
    if (b.length !== 5 || b[0] !== 0x50) return null;
    if (is(0x50, 5, 1)) { if (b[3] === 1 && b[4] >= 13 && b[4] <= 72) d[AT.tapSound] = b[4]; else if (b[3] === 2) d[AT.tapVelocity] = b[4]; else return null; return d; }
    if (!spec.cvp) return null;
    if (is(0x50, 0, 3, 0) && b[4] < 3) { d[AT.speaker] = b[4]; return d; }
    if (!is(0x50, 2, 0)) return null;
    const c = COMP.find(([n]) => n === b[3]);
    if (b[3] === 0 && b[4] < 10) compPreset(d, b[4]); else if (b[3] === 1 && b[4] < 13) d[compAt(1)] = b[4]; else if (b[3] === 6) d[compAt(6)] = b[4] ? 127 : 0; else if (c && b[4] >= c[2] && b[4] <= c[3]) d[compAt(b[3])] = b[4]; else return null;
    return d;
  };
  return { params, init, read, size: AT.size };
}
