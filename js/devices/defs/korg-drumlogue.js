// Korg drumlogue (1.3): eleven parts, delay, reverb and master effect as control changes, 128 programs by program change, and the user units
// and samples on its USB drive. Its system program is encrypted, so this is from the published documents (docs/devices/korg-drumlogue.md).
// The chart lists SysEx without saying what it does: none is sent but the question who is there.
import * as D from './korg-drumlogue-data.js';
import { toCommon, fromCommon } from './korg-drumlogue-translate.js';
import { formatParam } from '../../core/model/memmap.js';
import { padsPage } from './korg-drumlogue-pads.js';

const { NAME, PARTS, AT } = D, CAN = ['cc', 'pc', 'notes', 'sysex'], ch = (ctx) => (ctx?.channel ?? 0) & 15, usb = /drumlogue/i;

/** Demo mode: a unit on `channel`, with one channel or with one for each part. */
export function simulate({ channel = 0, mode = D.ONE } = {}) {
  const st = { channel, sound: D.initSound(), program: 0, notes: [], playing: false }; st.sound[AT.mode] = mode;
  const one = (b) => {
    const s = b[0]; if (s === 0xfa || s === 0xfb) st.playing = true; if (s === 0xfc) st.playing = false; if (s >= 0xf0) return;
    const on = s & 15, kind = s & 0xf0, base = on === st.channel;
    if (kind === 0xb0) { const p = D.find(st.sound, st.channel, on, b[1]); if (p) st.sound[p.offset] = D.fromCC(p, b[2]); }
    if (kind === 0xc0 && base) st.program = b[1]; if (kind === 0x90 && b[2]) { const part = st.sound[AT.mode] === D.EACH ? (on - st.channel) & 15 : base ? PARTS.findIndex((p) => p.note === b[1]) : -1; if (part >= 0 && part < PARTS.length) st.notes.push([part, b[1], b[2]]); }
  };
  return { state: st, handle(b) { if (b[0] >= 0xf0) { one(b); return null; } for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; one(b.slice(i, i + n)); i += n; } return null; } };
}

const link = ({ output = '', input = '' } = {}) => ({
  key: usb.test(output) || usb.test(input) ? 'usb' : 'din', label: usb.test(output) || usb.test(input) ? `USB (${output || input})` : `MIDI IN ("${output}")`, short: usb.test(output) || usb.test(input) ? 'USB' : 'MIDI', can: CAN,
  note: `The ${NAME} takes the same over USB and MIDI. It cannot send its sounds, only the knobs that are turned.`,
});
const group = (label) => ({ group: label }), PLAY = [
  { label: 'Play', title: 'Start its sequencer (MIDI Start)', run: (api) => api.send([0xfa]) },
  { label: 'Stop', title: 'Stop its sequencer (MIDI Stop)', run: (api) => api.send([0xfc]) },
];
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: D.SIZE, cols: 3, patchKinds: ['rhythm'], needs: 'cc', init: D.initSound, params: D.PARAMS, name: () => '',
  sections: [...PARTS.map((p) => ({ key: p.key, label: p.label })), { key: 'master', label: 'Master and Effects' }],
  layout: [group('MIDI'), ...PARTS.map((p) => group(p.label)), ...['VPM', 'Noise', 'User Synth', 'Master', 'Delay', 'Reverb', 'Master Effect'].map(group)],
  note: `Every setting of the ${NAME} that MIDI reaches, heard at once. It cannot send its own, so this shows what the editor sent last and the knobs that you turn. To store, save the program on the unit.`,
  sendParam: (p, _v, d, ctx) => D.messagesFor(p, d, ch(ctx)),
  receive: (raw, d, ctx) => {
    if ((raw[0] & 0xf0) !== 0xb0) return null; const p = D.find(d, ch(ctx), raw[0] & 15, raw[1]); if (!p || D.fromCC(p, raw[2]) === d[p.offset]) return null;
    const x = Uint8Array.from(d); x[p.offset] = D.fromCC(p, raw[2]); return x;
  },
  sendAll: { label: 'Send the sound', title: 'All settings to the program being played. The unit does not store them by itself', memory: false, build: (d, ctx) => D.allMessages(d, ch(ctx)) },
  slots: {
    label: 'Programs', banks: D.upTo(8).map((b) => [b, `Bank ${'ABCDEFGH'[b]}`]), count: 16, slotLabel: (b, i) => D.programLabel(16 * b + i), recallNeeds: 'pc', recall: (b, i, ctx) => [[0xc0 | ch(ctx), 16 * b + i]],
    note: () => 'Select a program on the unit. Its settings cannot be read, so the page Sound stays as it is.',
  },
  multi: { page: false, label: 'Parts', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label },
  actions: [...PLAY, { label: 'Init', title: 'Middle settings to start from. Nothing is sent', run: (api) => { const d = D.initSound(); for (const p of D.PARAMS) if (p.local) d[p.offset] = api.data[p.offset]; api.setData(d); } }],
  toCommon, fromCommon,
};
function describe(b, ctx) {
  if (!b?.length) return null; const s = b[0]; if ((s & 0xf0) === 0xc0) return `${NAME} program ${D.programLabel(b[1])}`; if ((s & 0xf0) !== 0xb0) return null;
  const d = ctx?.sound ?? D.initSound(), p = D.find(d, ch(ctx), s & 15, b[1]); return p ? `${NAME} ${p.group} ${p.label}: ${formatParam(p, D.fromCC(p, b[2]))}` : null;
}
export default {
  simulate, deviceId: false, deviceIds: ['korg-drumlogue'], unitName: NAME,
  unitSetup: [
    { name: 'MIDI ROUTING: CH', value: 'the channel selected here', where: 'GLOBAL, key 7', need: 'everything this editor sends.', required: true, more: 'With 1-12 the first channel counts, and each part has its own. Then set Channels to One for each part on the page Sound.' },
    { name: 'MIDI RX: CC', value: 'On', where: 'GLOBAL, key 8', need: 'the settings of the sound.', required: true },
    { name: 'MIDI RX: PRG CHG', value: 'On', where: 'GLOBAL, key 8', need: 'the selection of programs.' },
    { name: 'MIDI TX: CC', value: 'On', where: 'GLOBAL, key 9', need: 'knobs that move here when you turn them.' },
  ],
  coverage: `Sets every setting of the ${NAME} that MIDI reaches, selects its 128 programs, and manages the user units and samples on its USB drive. It has no way to read programs or kits. From Korg's documents, not checked on hardware.`,
  link, linkNeeds: { reply: `an answer, which the ${NAME} does not give` }, ports: { output: usb, input: usb }, minGap: 2,
  recognise: () => false, isOwn: () => false, describe,
  skipOnSend: (b) => (b[0] !== 0xf0 || (b[1] === 0x7e && b[3] === 6 && b[4] === 1) ? null : `Korg does not say what SysEx does in the ${NAME}`),
  libraryItems: (l) => l.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })),
  objects: [sound],
  noDump: `The ${NAME} does not send its data. Save its files on the page Drive.`,
  pages: [
    { key: 'pads', label: 'Pads', icon: '▣', view: (root, g) => padsPage(root, g, sound) },
    { key: 'drive', label: 'Drive', icon: '▦', view: (root, g) => { let v = null, gone = false; import('./korg-drumlogue-page.js').then((m) => { if (!gone) v = m.drivePage(root, g); }).catch((err) => g.error?.(err, 'Drive')); return { destroy: () => { gone = true; v?.destroy?.(); } }; } },
  ],
};
export const _test = { sound, link };
