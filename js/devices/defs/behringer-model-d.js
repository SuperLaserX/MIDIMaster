// Behringer Model D (2017): analog synthesizer module. Its knobs are analog and it stores no sounds; on MIDI are its settings. The
// messages, limits and what each setting does are from its own program 1.0.5 (Cortex-M0), run in an emulator
// (tools/behringer/modeld_emu.py). The three settings of later programs are from Behringer's quick start guide.
// docs/devices/behringer-model-d.md.
//
// It takes one setting at a time and stores it by itself. It never tells them: the page shows what the editor last sent.
// Never sent: restore defaults (0B), calibration (0E, 0F, 70 01 to 70 05), the updater (10, 7E), the chain set-up between units (72, 73).
import { noteName } from '../../core/ui/stepgrid.js';

const NAME = 'Model D', USB = /model d\b/i;
const HEAD = [0xf0, 0x00, 0x20, 0x32, 0x00, 0x7f];
const CMD = { SET: 0x0a, ASK: 0x70, ANSWER: 0x71 };
const isOwn = (b) => HEAD.every((v, i) => b[i] === v);
const parse = (b) => (isOwn(b) && b.length > 8 && b[b.length - 1] === 0xf7 ? { cmd: b[6], sub: b[7], data: Array.from(b).slice(8, -1) } : null);
const message = (cmd, sub, v = 0) => [...HEAD, cmd, sub, v >> 7, v & 127, 0xf7];
const ASK_VERSION = message(CMD.ASK, 0);
/** "BEHRINGER,MODEL D,P0CQJ,1.0.5,1.0.0" comes in nibbles, two more hold a sum: the program is the fourth. */
function versionIn(raw) {
  const m = parse(raw);
  if (m?.cmd !== CMD.ANSWER || m.sub !== 0) return null;
  const t = [];
  for (let i = 0; i + 3 < m.data.length; i += 2) t.push(m.data[i] << 4 | m.data[i + 1]);
  return String.fromCharCode(...t).split(',')[3] ?? null;
}

// ------------------------------------------------------------------ the settings
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const list = (texts) => texts.map((t, i) => [i, t]);
const NEW = 'Program 1.0.6 or later';
const rows = [];
const add = (group, key, label, sub, start, options, help, more = {}) => rows.push({ key, label, group, sub, start, options, help, control: 'list', offset: rows.length, ...more });
const sw = (group, key, label, sub, help) => add(group, key, label, sub, 0, list(['off', 'on']), help, { control: 'switch' });
add('MIDI', 'channel', 'Channel', 0x00, 0, list(upTo(16).map((i) => String(i + 1))), 'The channel it plays on, until a channel switch is moved');
add('MIDI', 'switches', 'Channel switches', 0x0a, 0, list(['in use', 'ignored']), 'In use: moving one of the four channel switches changes the channel');
add('Notes', 'priority', 'Note priority', 0x01, 0, list(['low', 'high', 'last']), 'Which note plays when several are held. In a poly chain it is low');
sw('Notes', 'multi', 'Multi trigger', 0x02, 'A new note starts the contours again while another is still held');
add('Notes', 'transpose', 'Transpose', 0x06, 12, upTo(25).map((i) => [i, i === 12 ? 'off' : `${i > 12 ? '+' : ''}${i - 12} semitones`]), 'Moves the notes that come in over MIDI');
add('Notes', 'zero', 'Note at 0 volts', 0x07, 36, upTo(128).map((i) => [i, noteName(i)]), 'The note that gives 0 V. A lower one makes every note sound higher');
add('Notes', 'curve', 'Modulation wheel', 0x0b, 0, list(['soft', 'medium', 'hard']), 'Soft: little at first, more at the end. Medium: even. Hard: most of it at the start');
sw('Poly chain', 'chain', 'Poly chain', 0x08, 'Several units share the notes of a chord. All of them need the same channel');
add('Poly chain', 'place', 'Place in the chain', 0x09, 0, list(upTo(16).map((i) => String(i + 1))), 'The first unit plays the lowest note, the second the next one');
sw(NEW, 'bendOwn', 'Set the bend range', 0x0c, 'Off: the pitch bend range is fixed');
add(NEW, 'bend', 'Pitch bend range', 0x03, 12, upTo(13).map((i) => [i, i === 1 ? '1 semitone' : `${i} semitones`]), 'Used with Set the bend range on', { dynamic: (d) => ({ readOnly: !d[9] }) });
add(NEW, 'style', 'Poly chain style', 0x0d, 0, list(['new', 'as program 1.0.5']), 'How the units in a chain share the notes');
const SIZE = rows.length, init = () => Uint8Array.from(rows, (p) => p.start);
const bySub = new Map(rows.map((p) => [p.sub, p]));

/** The setting a message carries: [its row, the value], or null. */
function settingIn(raw) {
  const m = parse(raw), p = m?.cmd === CMD.SET && (m.data.length === 2 || m.data.length === 4) ? bySub.get(m.sub) : null;
  const v = p ? m.data[0] << 7 | m.data[1] : -1;
  return p?.options.some(([o]) => o === v) ? [p, v] : null;
}
const setAll = (d) => rows.map((p) => message(CMD.SET, p.sub, d[p.offset]));
function fromMessages(msgs) {
  const found = msgs.map(settingIn).filter(Boolean);
  if (!found.length) return null;
  const d = init();
  for (const [p, v] of found) d[p.offset] = v;
  return d;
}

const settings = {
  key: 'system', page: 'Settings', icon: '\u2699', label: 'Settings', size: SIZE, init, needs: 'sysex', cols: 3,
  params: rows, layout: ['MIDI', 'Notes', 'Poly chain', NEW].map((group) => ({ group })), name: () => '',
  groupInfo: { [NEW]: { note: 'Program 1.0.5 does not have them and ignores them.' } },
  note: `The ${NAME} cannot tell its settings: this shows what the editor last sent, at first those of a new unit. Each change goes to it at once and stays there.`,
  sendParam: (p, v) => message(CMD.SET, p.sub, v),
  receive: (raw, data) => { const s = settingIn(raw); if (!s || data[s[0].offset] === s[1]) return null; const d = Uint8Array.from(data); d[s[0].offset] = s[1]; return d; },
  sendAll: { label: 'Send settings', title: 'Every setting on this page', memory: true, build: setAll, question: () => `Replaces every setting of the ${NAME}. They cannot be read first.` },
  actions: [{ label: 'Init', title: 'The settings of a new Model D, here only', run: (api) => { api.setData(init()); api.refresh?.(); } }],
  toSyx: (d) => setAll(d),
  fromSyx: fromMessages,
};

const BLOCKED = { 0x0b: 'message that restores the default settings', 0x0e: 'calibration message', 0x0f: 'message that erases the calibration', 0x10: 'message that starts the updater', 0x72: 'poly chain set-up message between units', 0x73: 'poly chain set-up message between units', 0x7e: 'updater message' };
const blocked = (raw) => {
  if (!isOwn(raw)) return null;
  return raw[6] === CMD.ASK && raw[7] !== 0 ? 'calibration message' : BLOCKED[raw[6]] ?? null;
};
function describe(raw) {
  if (!isOwn(raw)) return null;
  const s = settingIn(raw), v = versionIn(raw);
  if (s) return `${NAME} ${s[0].label.toLowerCase()}: ${s[0].options.find(([o]) => o === s[1])[1]}`;
  if (v) return `${NAME} program ${v}`;
  return `${NAME} ${parse(raw)?.cmd === CMD.ASK && raw[7] === 0 ? 'request version' : blocked(raw) ?? 'message'}`;
}

/** The demo unit takes and answers as program 1.0.5 does. */
function simulate() {
  const st = { d: init() };
  return {
    state: st,
    handle(raw) {
      if (Array.from(raw).join() === ASK_VERSION.join()) {
        const out = [...HEAD, CMD.ANSWER, 0], text = [...'BEHRINGER,MODEL D,P0CQJ,1.0.5,1.0.0'].flatMap((c) => [c.charCodeAt(0) >> 4, c.charCodeAt(0) & 15]);
        const sum = [...out.slice(1), ...text].reduce((a, b) => a + b, 0) & 255;
        return [[...out, ...text, sum >> 4, sum & 15, 0xf7]];
      }
      const s = settingIn(raw);
      if (s && s[0].group !== NEW) st.d[s[0].offset] = s[1];
      return [];
    },
  };
}

export default {
  simulate,
  coverage: `Edits every setting of a ${NAME}: channel, notes, transpose, poly chain. Not covered: its sound (analog knobs, not on MIDI; it stores no sounds). Checked with its own program 1.0.5 in an emulator, not on hardware. The three settings of later programs come from Behringer's guide.`,
  sysex: { manufacturer: [0x00, 0x20, 0x32] },
  deviceId: false,
  identity: false,
  ports: { input: USB, output: USB },
  link: ({ input, output }) => (USB.test(output) && USB.test(input)
    ? { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'notes', 'reply'], gap: 5, note: 'Settings can be sent, not read. Only the version comes back.' }
    : { key: 'din', label: 'MIDI IN', can: ['sysex', 'cc', 'notes'], note: `Settings can be sent, not read. The ${NAME} tells its version over USB only.` }),
  linkNeeds: { reply: `the ${NAME}'s own USB port in both directions` },
  unitSetup: [
    { name: 'Connection', value: 'USB or MIDI IN', need: 'every setting.', more: 'USB also tells the version of its program.' },
    { name: 'Program', value: '1.0.5 or later', need: 'these settings.', more: 'The page marks the three that need a later one.' },
  ],
  connectTasks: [{ label: 'Reading the version', needs: 'reply', run: async (api) => {
    const r = await api.g.client.request(Uint8Array.from(ASK_VERSION), { match: (_m, raw) => !!versionIn(raw), timeout: 1000 }).catch(() => null), v = r && versionIn(Uint8Array.from(r.raw ?? r));
    if (v) api.toast(v === '1.0.5' ? `${NAME}, program ${v}. It ignores the settings marked "${NEW}".` : `${NAME}, program ${v}. The editor was made from 1.0.5.`, 'good', 6000);
  } }],
  describe, isOwn, isRequest: (raw) => parse(raw)?.cmd === CMD.ASK,
  recognise: (raw) => !!settingIn(raw),
  libraryItems: (msgs) => { const own = msgs.filter(settingIn), d = fromMessages(own); return d ? [{ key: 'settings', label: 'Settings', name: '', object: 'system', data: d, msgs: own }] : []; },
  skipOnSend: blocked,
  sendQuestion: (msgs) => (msgs.some(settingIn) ? { title: `Send to the ${NAME}`, text: `Changes settings of the ${NAME}. They cannot be read first.`, ok: 'Send' } : null),
  objects: [settings],
  requests: [{ label: 'Version', bytes: ASK_VERSION, needs: 'reply' }],
  midiNotes: [
    'Notes, pitch bend and the modulation wheel (controller 1) are taken on the channel in use. Controller 123 stops the notes. It takes no other controller and no program change; velocity and aftertouch do nothing.',
    'It stores its settings about half a second after a change.',
  ],
};
export const _test = { rows, init, setAll, versionIn, settingIn, message, HEAD, CMD, ASK_VERSION, NEW };
