// Roland E-30 Intelligent Synthesizer (1989), from its owner's manual only (docs/devices/roland-e30.md): the 48 User Programs, read and stored one by one.
// Its songs and the four banks of a style card go into dumps as they come: the manual does not say what is inside.
import * as E from './roland-e30-data.js';
import * as T from './roland-e30-translate.js';

const u8 = (d) => Uint8Array.from(d), upTo = (n) => Array.from({ length: n }, (_, i) => i), USER_CHANNEL = 11; // from the factory; the channel selected in the app is the one of the Upper part, which its keyboard plays
const label = (n) => `#${E.place(n)}`, title = (n) => `User Program ${label(n)}`;

async function readProgram(api, n) {
  const got = []; let d = null;
  try { await api.request(E.askProgram(n), (raw) => { if (E.parse(raw)?.area !== 'user') return false; got.push(raw); d = E.gather(got).user.get(n); return !!d; }, () => true); } catch (e) { throw new Error(`The E-30 did not send ${title(n)}. ${e?.message ?? ''}`.trim()); }
  return d;
}
const onStyle = (d) => (d?.[0x4a] ?? 0x89) & 15;
const action = (text, tip, msgs) => ({ label: text, title: tip, run: async (api) => { for (const m of msgs(api.data)) api.send(m); } });
const change = (text, n) => action(text, 'Style program change', (d) => [[0xc0 | onStyle(d), n]]);

const program = {
  key: 'program', page: 'User Program', icon: '♪', label: 'User Program', size: E.SIZE, init: E.initProgram, params: E.PARAMS, cols: 3, name: E.nameOf, notLive: true,
  sections: [{ key: 'parts', label: 'All parts' }, { key: 'main', label: 'Style and settings' }, ...E.PARTS.map((p) => ({ key: p.key, label: p.name }))], sectionLabel: 'Part',
    multi: {
    tab: 'parts', label: 'Parts', count: E.PARTS.length, section: (i) => E.PARTS[i].key, partLabel: (i) => E.PARTS[i].name, channels: E.CHANNELS,
    columns: [{ label: 'On', params: ['On'] }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'MIDI', params: ['MIDI'], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Keys', params: ['Lowest key', 'Highest key'] }, { label: 'Note shift', params: ['Note shift'], role: 'keyShift' }],
    on: (i, d) => !!(d[E.PARTS[i].midi] & 128), note: 'Keys and Note shift count for notes over MIDI. The arranger parts and RX Only take their tones from the style or by program change.',
  },
  groupInfo: { 'Balance buttons': { note: 'On: the volume buttons of the panel change this part.' }, Play: { note: 'The order of the foot switch functions is that of the manual; the manual does not state their numbers.' } },
  note: 'Changes stay here until you store them. Listen sends the tones, volumes and style only.',
  sendAll: { label: 'Listen', memory: false, title: 'Tones, volumes and style of this program, on its own MIDI channels. Nothing is stored', build: (d) => E.listen(d) },
  actions: [action('Start', 'Start the style', () => [[0xfa]]), action('Stop', 'Stop the style', () => [[0xfc]]), change('Intro', 82), change('Fill to variation', 80), change('Fill to original', 81), change('Break mute', 84), change('Ending', 83)],
  toSyx: (d) => E.buildProgram(0, d), fromSyx: (msgs) => [...E.gather(msgs).user.values()][0] ?? null,
  slots: {
    label: 'User Programs', banks: [[0, 'All']], count: E.COUNT, slotLabel: (_b, i) => label(i), name: E.nameOf, writable: () => true,
    recall: (_b, i) => [0xc0 | USER_CHANNEL, i], fetch: (api, _b, i) => readProgram(api, i), store: (_b, i, _ctx, d) => E.buildProgram(i, d),
    note: 'Set Internal Memory Protection to Off on the unit before you store.',
  },
  toCommon: T.programToCommon, fromCommon: T.programFromCommon,
};

// ------------------------------------------------------------------ dumps
const step = (b) => ({ label: E.BLOCK_NAMES[b], group: b < 3 ? 'Songs' : 'Style card', entry: b < 3 ? 'Songs' : 'Style card', seconds: 6, timeout: 3000, quiet: 1500, silentOk: true, bytes: () => E.askBlock(b), accept: (raw) => E.parse(raw)?.area === b, expect: (got) => (E.gather(got).blocks.get(b)?.got ?? 0) >= E.BLOCK });
const fullDump = [
  ...upTo(E.COUNT).map((n) => ({ label: title(n), group: 'User Programs', entry: 'User Programs', seconds: 0.1, timeout: 2000, expect: (got) => E.gather(got).user.has(n), bytes: () => E.askProgram(n), accept: (raw) => { const m = E.parse(raw); return m?.area === 'user' && Math.floor(m.at / E.SIZE) === n; } })),
  ...upTo(7).map(step),
];
function libraryItems(msgs) {
  const { user, blocks } = E.gather(msgs);
  return [...[...user].map(([n, data]) => ({ key: `u${n}`, label: title(n), name: E.nameOf(data), object: 'program', data, msgs: [u8(E.buildProgram(n, data))] })),
    ...[...blocks].map(([b, x]) => ({ key: `b${b}`, label: E.BLOCK_NAMES[b], name: '', object: null, msgs: x.msgs }))];
}
function describe(raw) {
  if (!E.isOwn(raw)) return null;
  if (E.isRequest(raw)) return 'Request';
  const m = E.parse(raw); if (!m) return 'Not a whole message';
  return m.area !== 'user' ? E.BLOCK_NAMES[m.area] : m.data.length === E.SIZE && m.at % E.SIZE === 0 ? `${title(m.at / E.SIZE)}: ${E.nameOf(m.data)}` : 'User Programs';
}
function sendQuestion(msgs) {
  const { user, blocks } = E.gather(msgs), l = [user.size ? (user.size === 1 ? title([...user.keys()][0]) : `${user.size} User Programs`) : null, ...[...blocks.keys()].map((b) => E.BLOCK_NAMES[b])].filter(Boolean);
  return l.length ? `This replaces ${l.join(', ')} on the E-30.` : null;
}

function simulate() {
  const mem = { user: upTo(E.COUNT).map((n) => { const d = E.initProgram(); d[9] = (n * 5) % 128; d[0x0a] = (n * 5 + 56) % 128; d[0x0c] = E.STYLES[n % 32][0]; d[0x1b] = 90 + n; return d; }), blocks: upTo(7).map((b) => Uint8Array.from({ length: E.BLOCK }, (_, i) => (i * 7 + b) & 255)) };
  return {
    mem, handle(raw) {
      if (E.isRequest(raw)) { const same = (m) => m.every((v, i) => v === raw[i]), n = upTo(E.COUNT).find((i) => same(E.askProgram(i))), b = upTo(7).find((i) => same(E.askBlock(i))); return n !== undefined ? [E.buildProgram(n, mem.user[n])] : b !== undefined && b < 3 ? E.buildBlock(b, mem.blocks[b]) : []; }
      if (raw[0] !== 0xf0) return []; const m = E.parse(raw); if (!m) return null;
      if (m.area === 'user') m.data.forEach((v, i) => { mem.user[Math.floor((m.at + i) / E.SIZE)][(m.at + i) % E.SIZE] = v; }); else mem.blocks[m.area].set(m.data, m.at);
      return [];
    },
  };
}

export default {
  fromDocs: true,
  coverage: 'Reads, edits and stores the 48 User Programs: tones, volumes, style, tempo, reverb, effect pads, and all MIDI settings of the parts. Songs and style cards go into dumps and back, not edited. Made from the manual, not checked on a unit.',
  sysex: { manufacturer: [0x41], deviceIdDefault: E.DEV }, deviceId: false, identity: false, defaultChannel: 3,
  minGap: 25, // the manual: more than 20 ms between two data messages
  unitSetup: [
    { name: 'Internal Memory Protection', value: 'Off', where: '[PARAMETER], turn the TEMPO/DATA dial, then [CURSOR] and the dial', need: 'storing programs and songs.', required: true, more: 'It is On again each time the unit is switched on.' },
    { name: 'BASIC USER PRG C', value: '12, On', where: '[MIDI], then the TEMPO/DATA dial', need: 'the choice of programs from here.', more: 'It is so from the factory.' },
  ],
  isOwn: E.isOwn, isRequest: E.isRequest, recognise: (raw) => !!E.parse(raw), describe, libraryItems, fullDump, sendQuestion,
  skipOnSend: (raw) => (!E.isOwn(raw) ? null : E.isRequest(raw) ? 'a request' : E.parse(raw) ? null : 'a damaged or unknown message'),
  requests: [{ label: 'User Program #11', bytes: () => E.askProgram(0), needs: 'reply' }],
  panelDump: { text: '[MIDI], turn the TEMPO/DATA dial to "DATA DUMP = ALL", then [WRITE]', quiet: 3000 },
  midiNotes: ['Channels from the factory: 4 Upper, 3 Lower, 2 Manual Bass, 10 Drums, 11 Sound Effects, 9 RX Only, 1 Note to Arranger.', 'Program changes 0 to 47 on channel 12 choose a program; 48 is the setting at power on.', 'Program changes on the Style channel choose styles: 0 to 71, their variations 8 higher, the easy styles from 96.', 'Start (FA) and Stop (FC) run the style while Clock, start and stop is On.'],
  simulate, objects: [program],
};
