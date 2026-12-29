// Korg NTS-1 digital kit (1.20): one voice, three effects, arpeggiator, and slots for own oscillators and effects.
// It keeps no sounds and sends no settings; what MIDI reaches is every knob and type as a control change, and the user units.
// Everything is from its own program, run in an emulator (docs/devices/korg-nts1.md, tests/korg-nts1*.test.js).
import * as D from './korg-nts1-data.js';
import * as U from './korg-nts1-units.js';
import { unitsEntry } from './korg-logue-units.js';
import { unitDump } from './korg-logue-dump.js';
import { korgRefusal } from './korg-refusal.js';
import * as T from './korg-nts1-translate.js';
import { simulate } from './korg-nts1-sim.js';
import { formatParam } from '../../core/model/memmap.js';

const { NAME, PRODUCT, PARAMS } = D, ch = (ctx) => (ctx?.channel ?? 0) & 15, READ = ['sysex', 'reply'], CAN = ['sysex', 'cc', 'notes', 'reply'];
const USB = /nts-?1/i, link = ({ output = '', input = '' } = {}) => (USB.test(output) || USB.test(input)
  ? { key: 'usb', label: `USB (${output || input})`, short: 'USB', can: CAN, note: 'Everything works over USB.' }
  : { key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN.filter((x) => x !== 'reply'), note: `The ${NAME} answers over USB only. Connect it by USB to read its user units.` });
const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === 0 && b[4] === 1 && b[5] === PRODUCT;
const cc = (p, d, ctx) => { const v = D.toCC(p, d[p.offset], ctx); return v === null ? null : [0xb0 | ch(ctx), p.cc, v]; };
/** All settings, the types first: an effect takes its knobs only while it is on. */
const all = (d, ctx) => [...PARAMS.filter((p) => p.options), ...PARAMS.filter((p) => !p.options)].map((p) => cc(p, d, ctx)).filter(Boolean);
const names = async (api) => { try { await U.readNames(api.g, ch(api.ctx)); } catch (err) { api.g.error?.(err, 'Read user units'); } api.refresh?.(); };

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: D.SIZE, cols: 3, init: D.initSound, params: PARAMS, name: () => '', needs: 'cc',
  layout: ['Oscillator', 'Filter', 'EG', 'Mod Effect', 'Delay', 'Reverb', 'Arpeggiator'].map((group) => ({ group })),
  note: `Every setting of the ${NAME} that MIDI reaches, heard at once. It cannot send its own, so this shows what the editor sent last. Read user units first: with them loaded, the types have other values.`,
  // with a new effect type its knobs go too: the unit takes them only while the effect is on
  sendParam: (p, _v, d, ctx) => [p, ...(p.kind && p.key !== 'osc' && d[p.offset] ? PARAMS.filter((x) => x.group === p.group && x !== p) : [])].map((x) => cc(x, d, ctx)).filter(Boolean),
  sendAll: { label: 'Send the sound', title: 'All settings; the unit does not store them', memory: false, build: all },
  actions: [
    { label: 'Init', title: 'A simple sound to start from', run: (api) => api.setData(D.initSound()) },
    { label: 'Read user units', needs: READ, title: 'The lists then show your own oscillators and effects. It changes nothing.', run: names },
  ],
  toCommon: T.toCommon, fromCommon: T.fromCommon,
};

function describe(b) {
  if (!b?.length) return null; if ((b[0] & 0xf0) === 0xb0) { const p = D.BY_CC.get(b[1]); return p ? `${NAME} ${p.group} ${p.label}: ${p.options ? b[2] : formatParam(p, b[2])}` : null; }
  if (!isOwn(b)) return null; const slot = U.kindOf(b[7]) ? U.slotLabel(b[7], b[8]) : '';
  return `${NAME} ${{ 0x17: 'version request', 0x47: 'version', 0x18: 'room request', 0x48: 'room for user units', 0x19: `${slot}: request`, 0x49: `${slot}: ${b.length > 12 ? 'name' : 'empty'}`, 0x1a: `${slot}: request`, 0x4a: `${slot}: user unit`, 0x23: 'done', 0x24: 'busy', 0x26: 'not taken' }[b[6]] ?? `message ${b[6].toString(16).toUpperCase()}h`}`;
}
const ASKED = new Set([0x17, 0x18, 0x19, 0x1a]), dump = unitDump({ U: U.UNITS, product: PRODUCT });
export default {
  simulate, deviceId: false, deviceIds: ['korg-nts-1'],
  unitSetup: [
    { name: 'MIDI channel (CHn)', value: 'the channel selected here', need: 'everything this editor sends and reads.', required: true },
    { name: 'Short messages (sHr)', value: 'On', need: 'the settings of the sound.', required: true },
  ],
  coverage: `Edits every setting of the ${NAME} that MIDI reaches live, with your own oscillators and effects by name, loads and saves those. A complete dump reads all user units; the ${NAME} keeps no sounds and does not send its settings.`,
  link, linkNeeds: { reply: 'the USB connection' }, ports: { output: USB, input: USB },
  isOwn, recognise: (raw) => isOwn(raw), describe,
  identity: (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0x42 && b[6] === PRODUCT && b[7] === 1,
  describeIdentity: (b) => (b[6] === PRODUCT ? `Korg ${NAME} (${b[10]}.${String(b[12]).padStart(2, '0')})` : null), minGap: 4,
  // requests only: 4A loads code that the unit runs (Load on the page User units asks and checks first), 1B, 1D and 1E delete or swap units, the rest is not known
  skipOnSend: (b) => {
    if (b[0] !== 0xf0 || (b[1] === 0x7e && b[3] === 6)) return null; if (!isOwn(b)) return `not a message of the ${NAME}`;
    return ASKED.has(b[6]) ? null : b[6] === U.LOAD ? 'user units are loaded on the page User units' : 'only requests go to the unit';
  },
  // the places of the lists depend on what is loaded, so the names are read before the first change
  connectTasks: [{ label: 'Reading the user units', needs: READ, enabled: (ctx) => !ctx.settings?.logueUnits, run: names }],
  // it has no other data to ask for: a complete dump is every slot for own oscillators and effects
  requestNeeds: READ, dumpKeeps: 'the user units', isRequest: (b) => isOwn(b) && ASKED.has(b[6]), refusal: korgRefusal((b) => (isOwn(b) ? b[6] : undefined), { 0x24: 'it is busy', 0x22: null }), fullDump: dump.steps,
  libraryItems: (l) => dump.items(l, (x) => x.map((m, i) => ({ key: String(i), label: describe(m) ?? `Message ${i + 1}`, name: '', msgs: [m] }))),
  objects: [sound],
  pages: [unitsEntry(U.UNITS, 'then take its power off and on, it starts with its own sound.')],
};
export const _test = { sound, all, cc, isOwn, link };
