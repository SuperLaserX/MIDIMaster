// ART SGE (1989), the guitar effects processor before the SGE Mach II: what its owner's manual prints (docs/devices/art-sge.md): the MIDI program
// table, BYPASS, and one dump of all presets. The bytes of a preset are not printed: the dump is kept as it is.
const N_PRESETS = 200, AT = { bypass: 128, program: 129 }, SIZE = 130;
const TITLES = `ROCK CONCERT GTR|DYNA COMP WHA|CONCERT GTR WHA|MONSTER GTR|BRITISH STACK|BRITISH THUNDER|METAL CONCERT|TURBO FLANGE|SHIMMERING CHO|GLISTENNING CHO|MELLOW 12 STRING|BRITE 12 STRING|VARIPITCH CHORUS|ROTATING LESLIE|CONCERT LESLIE|TURBO LESLIE|GTR JAZZ HALL|GTR BLUES HALL|CONCERT RHYTHM|OVERDRIVE 12 STR|BASS SYNTHESIZER|CHICKEN PLUCK|SUPERDRIVE BASS|CONCERT LEAD GTR|ENGLISH TUBES|ELECTRO FUZZTONE|SHARP GLASS LEAD|HOT FULL STACK|BIG-N-BOLD|NIGHT DEMON GTR|ROCK SYNTH FIFTH|ARPEGGIATOR UP|DOWNWARD SPIRAL|REVERB #1 HALL|REVERB #2 ROOM|REVERB #3 VOCAL|REVERB #4 PLATE|EARLY REFLECTION|CATHEDRAL REVERB|STUDIO PLATE REV|CHOIR LOFT REV|CHURCH HALL REV|INFINITE PLATE|AMBIENT PERCUSS.|DANCE DRUMS REV|GATED VERB #1|GATED VERB #2|GATED REV+REVERB|REVERSE REVERB|STUDIO PLATE GAT|THUNDER SNARE|WAREHOUSE SNARE|BALLAD SNARE|VOICE ENHANCER|VOCAL CHORUS|VOCAL RVRS+SLAP|VOCAL BALLAD|CONCERT VOCALS|BOX OF BOOMS|EQUALIZER|COMPRESSOR|HARMONIC EXCITER|PITCH TRANS +5TH|WET SWEET CHORUS|STEREO DLY+CHOR|DREAM FLANGE|STEREO DLY+FLANGE|SWEET CLEAN JAZZ|WARM SWEET JAZZ|GATED FLANGE|FLAN-FUNK RHYTHM|DARK GTR FLANGE|PANNING REVERB|REV + M-TAP PAN|SPACE DELAY|JET LAG SLAP|SWEPT SHIFT DLY|BARBER POLE FLAN|SPACE SHIFTER|PING PONG DELAY|MR. WALSH|WARM TUBE BLUES|OVERDRIVE TUBES|WARM OVERDRIVE|SMOOTH DRIVE|ROCK-N-ROLL OVRD|ROCK IN THE HALL|TURBO CHORUS|TUBE SHORT STACK|TUBE FULL STACK|GLASS SHATTER|HEAVY METAL SOLO|FAT AND WET|FAT AND DRY|PAN AM JAM|SUPER FEEDBACK|HOLLOW GTR LEAD|WAREHOUSE STACK|WALL-O-SOUND DST|(MIDI BYPASS)`.split('|');

const channel = (ctx) => (ctx?.channel ?? 0) & 15;
const msg = (ctx, ...b) => [0xf0, 0x1a, channel(ctx), 0x08, ...b, 0xf7];
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x1a && raw[2] < 16 && raw[3] === 0x08 && raw.length > 5 && raw[raw.length - 1] === 0xf7;
const isMap = (raw) => isOwn(raw) && raw[4] === 0x0c && raw.length === 6 + 256;
const isPresets = (raw) => isOwn(raw) && raw[4] === 0x0b && raw.length > 6;
const isBypass = (raw) => isOwn(raw) && raw[4] === 3 && raw[5] === 0 && raw.length === 8;
const isRequest = (raw) => isOwn(raw) && raw[4] >= 0x40;
const mapMessage = (d, ctx) => msg(ctx, 0x0c, ...Array.from(d.subarray(0, 128)).flatMap((n) => [n & 127, n >> 7]));
/** The table out of its message; null for a preset number above 200. */
function mapFrom(raw) {
  const t = Uint8Array.from({ length: 128 }, (_, i) => (raw[5 + 2 * i] & 127) | ((raw[6 + 2 * i] & 1) << 7));
  return t.every((n) => n < N_PRESETS) ? t : null;
}
const init = () => Uint8Array.from({ length: SIZE }, (_, i) => (i < 128 ? i : 0));
const apply = (raw, data) => {
  const d = Uint8Array.from(data);
  if (isMap(raw)) { const t = mapFrom(raw); if (!t) return null; d.set(t); return d; }
  if (isBypass(raw)) { d[AT.bypass] = raw[6] & 1; return d; }
  if (raw?.length === 2 && raw[0] >> 4 === 0xc) { d[AT.program] = raw[1] & 127; return d; }
  return null;
};
const presetText = (n) => `${n + 1}${TITLES[n] ? ` ${TITLES[n]}` : ''}`;
const PRESETS = Array.from({ length: N_PRESETS }, (_, n) => [n, presetText(n)]);

const params = [
  { key: 'program', group: 'Play', label: 'Program change', offset: AT.program, options: Array.from({ length: 128 }, (_, n) => [n, `MIDI PROG ${n}`]), send: (v, ctx) => [0xc0 | channel(ctx), v], help: 'Recalls the preset that the table gives for this number.' },
  { key: 'bypass', group: 'Play', label: 'BYPASS', offset: AT.bypass, options: [[0, 'Active'], [1, 'Bypass']], send: (v, ctx) => msg(ctx, 3, 0, v), help: 'The BYPASS key: only the dry signal.' },
  ...Array.from({ length: 128 }, (_, n) => ({ key: `map${n}`, group: 'MIDI PROGRAM TABLE', label: `MIDI PROG ${n}`, offset: n, options: PRESETS, send: (_v, ctx, d) => mapMessage(d, ctx), sendKey: 'map', help: `The preset that program change ${n} recalls. Titles 1 to 100 are those from the factory.` })),
];

function simulate() {
  const st = { map: init().slice(0, 128), bypass: 0, program: 0, presets: Uint8Array.from({ length: 600 }, (_, i) => i & 127) };
  return { st, handle(raw) {
    if (raw[0] >> 4 === 0xc) { st.program = raw[1]; return null; }
    if (!isOwn(raw)) return null;
    if (raw[4] === 0x4c) return [mapMessage(st.map, { channel: raw[2] })];
    if (raw[4] === 0x4b) return [msg({ channel: raw[2] }, 0x0b, ...st.presets)];
    if (isMap(raw)) st.map = mapFrom(raw) ?? st.map; else if (isPresets(raw)) st.presets = Uint8Array.from(raw).slice(5, -1); else if (isBypass(raw)) st.bypass = raw[6];
    return null;
  } };
}
const name = (raw) => (isMap(raw) ? 'MIDI program table' : isPresets(raw) ? 'All presets' : isBypass(raw) ? `BYPASS ${raw[6] ? 'on' : 'off'}` : isRequest(raw) ? 'Request' : `Message ${raw[4].toString(16)}`);

export default {
  fromDocs: true,
  coverage: 'Edits the MIDI program table and BYPASS, and keeps a backup of all presets in one message. Made from the owner\'s manual, not checked on a unit. The settings of a preset cannot be edited: the manual does not print their bytes.',
  sysex: { manufacturer: [0x1a], model: 0x08 }, identity: false, minGap: 120, simulate,
  gapAfter: (raw) => (isPresets(raw) ? 1500 : 0), // no times in the manual
  unitSetup: [
    { name: 'MIDI CHANNEL', value: 'The channel set here, not OFF', where: 'EDIT, MIDI/UTILITY, page MIDI CHANNEL', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI ENABLE PROG', value: 'ON', where: 'EDIT, MIDI/UTILITY, page MIDI ENABLE', need: 'recalling presets with program changes.' },
    { name: 'PRESET 1-100', value: 'UNLOCKED', where: 'EDIT, MIDI/UTILITY, page PRESET 1-100', need: 'sending back a backup that has your presets there.', more: 'The manual says this for storing at the unit; whether it holds for a backup too is not known.' },
  ],
  recognise: (raw) => isMap(raw) || isPresets(raw), isOwn, isRequest,
  describe: (raw) => (isOwn(raw) ? `SGE ${name(raw)}` : null),
  skipOnSend: (raw) => (isRequest(raw) ? 'a request' : null),
  sendQuestion: (msgs) => (msgs.some(isPresets) ? { title: 'Replace all presets', ok: 'Replace', text: 'This replaces all 200 presets of the SGE.' } : null),
  libraryItems: (msgs) => msgs.map((m, i) => { const d = isMap(m) ? apply(m, init()) : null; return { key: String(i), label: isOwn(m) ? name(m) : 'Other message', name: '', object: d ? 'table' : null, ...(d ? { data: d } : {}), msgs: [m] }; }),
  requests: [{ label: 'All presets', bytes: (ctx) => msg(ctx, 0x4b), timeout: 5000 }, { label: 'MIDI program table', bytes: (ctx) => msg(ctx, 0x4c), timeout: 3000 }],
  fullDump: [{ request: 'All presets', timeout: 5000, expect: 1, seconds: 8, accept: isPresets }, { request: 'MIDI program table', expect: 1, seconds: 1, accept: isMap }],
  midiNotes: ['SysEx F0 1A <channel - 1> 08 <message> ... F7. OMNI does not count for these messages.', 'Performance MIDI: controllers move parameters that a preset assigns to them. The assignments are made on the unit.', 'Preset 100 has no effects: recall it to bypass the unit with a program change.'],
  objects: [{
    key: 'table', page: 'Program table', icon: '☰', label: 'MIDI program table', size: SIZE, init, params, cols: 3, mainlib: false, generator: false, autoLoad: true, name: () => '',
    layout: [{ group: 'Play' }, { group: 'MIDI PROGRAM TABLE', wide: true }],
    request: (ctx) => msg(ctx, 0x4c), match: isMap, decode: (raw) => apply(raw, init()), receive: apply,
    note: 'The unit keeps the table as soon as you change it. Use a complete dump to back up the presets.',
    sendAll: { label: 'Send the table', title: 'Send all 128 entries. The unit keeps them.', memory: true, build: (d, ctx) => mapMessage(d, ctx) },
    toSyx: (d, ctx) => mapMessage(d, ctx), fromSyx: (msgs) => { const m = msgs.find(isMap); return m ? apply(m, init()) : null; },
  }],
};
