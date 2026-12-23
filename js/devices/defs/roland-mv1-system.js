// Roland MV-1: the MIDI settings of the SYSTEM screen and the 60 bytes of a track. How each byte was found, and the
// bytes that are not named (left out here): docs/devices/roland-mv1.md 4.5. Used by roland-mv1.js.

const list = (names, first = 0) => names.map((n, i) => [i + first, n]);
const OFF_ON = list(['OFF', 'ON']);
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);

const sys = (key, label, offset, group, more) => ({ key, label, group, offset, size: 1, options: OFF_ON, control: 'switch', default: 1, ...more });
const params = [
  sys('sync_src', 'Sync Src', 0x04, 'Sync', { options: list(['AUTO', 'INT', 'MIDI', 'USB']), control: 'list', default: 0, help: 'AUTO follows MIDI clock when it comes in' }),
  sys('sync_out', 'Sync Out', 0x05, 'Sync', { help: 'Clock, start and stop to the MIDI OUT socket' }),
  sys('sync_out_usb', 'SyncOut USB', 0x07, 'Sync', { help: 'Clock, start and stop to USB' }),
  sys('rx_start', 'RX Start Stop', 0x08, 'Sync', { help: 'Start and stop taken from the MIDI IN socket' }),
  sys('rx_start_usb', 'RX Start USB', 0x09, 'Sync', { help: 'Start and stop taken from USB' }),
  sys('auto_ch', 'Auto Ch', 0x3e, 'MIDI', { options: [[0, 'OFF'], ...Array.from({ length: 16 }, (_, i) => [i + 1, `CH${i + 1}`])], control: 'list', default: 0, help: 'Messages on this channel go to the track selected on the MV-1' }),
  sys('soft_thru', 'Soft Thru', 0x2b, 'MIDI', { default: 0, help: 'MIDI IN is sent on to MIDI OUT' }),
  sys('usb_thru', 'USB Thru', 0x2d, 'MIDI', { help: 'USB is sent on to MIDI OUT, and MIDI IN to USB' }),
  sys('edit_note', 'Edit Note', 0x2f, 'MIDI', { help: 'Notes from MIDI change the step being edited' }),
];
/** The system area as an MV-1 with its settings untouched holds it (OS 1.82). */
export const SYSTEM_START = [0, 2, 0, 0, 0, 1, 1, 1, 1, 1, 16, 0, 1, 2, 3, 4, 5, 6, 7, 12, 8, 100, 0, 0, 0, 0, 0, 1, 96, 2, 4, 5, 5, 8, 3, 0, 5, 0, 64, 0, 1, 0, 17, 0, 0, 1, 1, 1, 1, 1, 1, 0, 100, 0, 0, 1, 3, 60, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 30];
export const SYSTEM = { kind: 'system', size: 70, span: 70, request: 70, requests: [[0, 70]], blocks: [{ key: 'system', part: null, addr: 0, off: 0, size: 70 }], params, init: () => Uint8Array.from(SYSTEM_START) };

/** A track's block. init(track): as in a new project. Bytes 00 and 01 (87, 64) look like a level and a pan but change nothing. */
export const TRACK = {
  size: 60,
  init(t) {
    const d = new Uint8Array(60);
    d.set([87, 64, 0, t === 3 || t === 7 ? 1 : 0, t === 7 ? 0 : 1, 1]);
    d.fill(1, 0x0d, 0x19); d[0x19] = 12 + t; d.fill(1, 0x1a, 0x1e); d[0x1e] = 6; d[0x1f] = 4; d[0x32] = 2; d[0x35] = 100;
    return d;
  },
};
// Receive switches. Proven on the unit: P.Bend, ChPress, ModWheel, Volume, Pan; the others follow from the published order.
const RX = [['rx_pc', 'Rx PC', 0x0e], ['rx_bank', 'Rx Bank', 0x0f], ['rx_bend', 'Rx P.Bend', 0x10], ['rx_poly', 'Rx PolyPres', 0x11], ['rx_press', 'Rx ChPress', 0x12], ['rx_mod', 'Rx ModWheel', 0x13],
  ['rx_volume', 'Rx Volume', 0x14, 'CC 7 sets the clip\'s level'], ['rx_pan', 'Rx Pan', 0x15, 'CC 10 sets the clip\'s pan'], ['rx_exp', 'Rx Exp', 0x16], ['rx_hold', 'Rx Hold-1', 0x17]];
/** The drum notes of the 16 pads, in the order of their mute bytes. */
export const PADS = [36, 38, 42, 46, 37, 39, 54, 56, 41, 45, 48, 64, 49, 51, 62, 63];
/** The parameters of one track on the Tracks page. */
export function trackParams({ section, group, prefix, channelAt, blockAt, channel }) {
  const p = (key, label, offset, more) => ({ key: `${prefix}${key}`, label, section, group, offset, size: 1, ...more });
  const sw = (key, label, at, def, help) => p(key, label, blockAt + at, { options: OFF_ON, control: 'switch', default: def, help });
  // signed 8 bits over two nibbles: these take negative values over MIDI
  const offset = (key, label, at, format = (v) => (v > 0 ? `+${v}` : String(v))) => ({ ...p(key, label, blockAt + at, { signed: true, min: -128, max: 127, default: 0, format }), size: undefined, nibbles: 2 });
  return [
    p('channel', 'Channel', channelAt, { options: CHANNELS, default: channel }),
    p('level', 'Track Level', blockAt + 0x35, { min: 0, max: 127, default: 100 }),
    offset('pan', 'Pan', 0x36, (v) => (v < 0 ? `L${-v}` : v ? `${v}R` : '0')),
    offset('reverb', 'Reverb Offset', 0x38),
    offset('delay', 'Delay Offset', 0x3a),
    { ...sw('mute', 'Mute', 0x0d, 1, 'The track stops sounding, sending and receiving'), options: [[1, 'OFF'], [0, 'MUTE']] },
    { ...sw('bpm_sync', 'BPM Sync', 0x1d, 1, 'Looper track: ON plays its samples at the project\'s tempo, OFF at their own speed'), dynamic: (d) => ({ hidden: d[blockAt + 3] !== 2 }) },
    sw('tx_usb', 'TxUSB MIDI', 0x08, 0, 'The track\'s notes also go out over USB'),
    { ...sw('tx_note', 'Tx Note', 0x32, 2, 'Notes sent out'), options: [[1, 'OFF'], [2, 'ON']] },
    sw('tx_cc', 'Tx CC', 0x33, 0, 'Knobs, motion and pitch bend sent out as controllers'),
    ...RX.map(([k, label, o, help]) => sw(k, label, o, 1, help)),
    // the drum mutes of a track that plays a kit (type 1): the pads in their order
    ...PADS.map((note, i) => ({ ...sw(`pad${i + 1}`, `Pad ${i + 1} (${note})`, 0x21 + i, 0, `Drum mute of note ${note}`), options: [[0, 'ON'], [1, 'MUTE']], dynamic: (d) => ({ hidden: d[blockAt + 3] !== 1 }) })),
  ];
}
