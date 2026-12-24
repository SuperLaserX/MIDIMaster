// Korg P3 (1988): a piano module. 16 voices play two built-in sounds and the sounds of a card. In MULTI mode eight timbres each
// have a sound, a MIDI channel, a key window, an octave, a level, a detune and an output. This editor reaches that MULTI setup.
//
// What shapes it (its own program in an emulator, docs/devices/korg-p3.md):
//   one message carries the whole setup, and the unit writes it into its memory as it arrives: there is no edit buffer and no
//   message for one value, so every change sends the 79 bytes and nothing goes before the setup was read;
//   it stops at the first value outside a range (E.3 on its display) and keeps what came before: everything goes through tidy;
//   it answers a setup with nothing;
//   its answer to a request has one byte twice now and then (its active sensing byte goes into the send queue the wrong way): such an
//   answer has the wrong length and is asked for again; far more rarely the same fault shifts the queue for good, and every message
//   lacks its start until power-off: the Notes page says so;
//   it sends the setup from its panel too (display "dF"): the editor takes it;
//   the settings of its function list (MIDI channel, omni, program change, tune ...) are not in any message;
//   a setup made with a card shows E.2 in MULTI mode when another card is in the slot.
import * as P from './korg-p3-params.js';
import { toCommon, fromCommon } from './korg-p3-translate.js';
import { p3Sim } from './korg-p3-sim.js';

const { PARAMS, SECTIONS, SIZE, TIMBRES, M, isOurs, fnOf, isDump, setupOf, at } = P;
const name = 'P3';

// what is known of the unit, by the device's data: the app makes ctx anew each time
const states = new WeakMap(), nowhere = {};
/** read: the unit's setup was read, or a whole setup was sent: the editor and the unit hold the same. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { read: false }); return states.get(k); };
const REPLACES = `This replaces the MULTI setup of the ${name}. Go on?`;
/** A setup message of the unit, damaged or not. */
const isAnswer = (raw) => isOurs(raw) && raw[4] === 0x49;
/** Read the setup. A damaged answer (the unit's fault, about 1 in 250) is asked for again. */
async function read(api) {
  for (let n = 0; n < 3; n++) { const raw = await api.request(M.request(api.ctx), isAnswer, (r) => r); if (isDump(raw)) return setupOf(raw); }
  throw new Error(`The ${name} sent a damaged setup. Click Get from device again.`);
}

const multi = {
  key: 'multi', page: 'Multi', icon: '▦', label: 'Multi setup', size: SIZE, init: P.initSetup, params: PARAMS, sections: SECTIONS, cols: 3, name: () => '',
  layout: [{ group: 'Setup' }, { group: 'Timbre' }],
  // nothing is written into the unit before its setup was read: the page's start values are not the unit's setup
  warning: (ctx) => (stateOf(ctx).read ? null : 'Click Get from device first. Until then, changes are not sent.'),
  note: `The ${name} has one MULTI setup. Each change replaces it in the unit at once. The unit keeps it at power-off.`,
  emptySection: () => 'No timbre plays a card sound.',
  needs: ['sysex', 'reply'],
  fetch: async (api) => { const d = await read(api); stateOf(api.ctx).read = true; return d; },
  // the setup sent from the unit's panel
  receive: (raw, _d, ctx) => { if (!isDump(raw)) return null; stateOf(ctx).read = true; return setupOf(raw); },
  sendParam: (_p, _v, d, ctx) => (stateOf(ctx).read ? Object.assign([M.dump(ctx, d)], { sendKey: 'multi:all' }) : null), // no message sets one value
  // the send writes the unit's memory: it always asks (and the Head Library does not audition with it)
  sendAll: { label: `Send to the ${name}`, title: 'Send the whole setup. The unit keeps it.', question: () => REPLACES, build: (d, ctx) => { stateOf(ctx).read = true; return [M.dump(ctx, d)]; } },
  toSyx: (d, ctx) => M.dump(ctx, d),
  fromSyx: (msgs) => { const m = msgs.find(isDump); return m ? setupOf(m) : null; },
  actions: [{ label: 'Init', title: `The setup of a ${name} that has lost its memory. It is not sent until you click Send.`, run: (api) => { stateOf(api.ctx).read = false; api.setData(P.initSetup()); } }],
  multi: {
    label: 'Timbres', count: TIMBRES, section: (i) => `t${i}`, partLabel: (i) => `Timbre ${i + 1}`, on: (i, d) => !!d[at(i)],
    columns: [{ label: 'MIDI Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Keys', params: ['Key Window Bottom', 'Key Window Top'] }, { label: 'Octave', params: ['Octave'] }],
    note: `The ${name} plays the timbres in MULTI mode only. The 16 voices are shared.`,
  },
  toCommon, fromCommon,
};

const describe = (raw) => {
  if (P.isIdentity(raw)) return `${name} is there`;
  if (!isOurs(raw)) return null;
  return { 0x19: 'request the MULTI setup', 0x49: isDump(raw) ? `MULTI setup (${P.summary(setupOf(raw))})` : 'MULTI setup, damaged' }[raw[4]] ?? `${name} message`;
};
const libraryItems = (msgs) => msgs.flatMap((raw, m) => {
  if (!isDump(raw)) return [];
  const data = setupOf(raw);
  return [{ key: `m${m}`, label: 'Multi setup', name: P.summary(data), object: 'multi', data, msgs: [M.dump({ channel: raw[2] & 15 }, data)] }];
});
/** A factory message of the unit's program (tuning tables, test mode): never passed on. */
const isFactory = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && ((raw[2] === 0x22 && raw[3] === P.MODEL) || (raw[2] === 0x4a && raw[3] === 0x49 && raw[4] === 0x47));

export default {
  simulate: () => p3Sim(),
  deviceIds: ['korg-p3'],
  coverage: `Edits the MULTI setup: on, sound, MIDI channel, key window, octave, level, detune and output of the eight timbres. Reads it and sends it. The settings of the function list are not reachable by MIDI. Checked against the unit's own program in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x42], model: P.MODEL },
  deviceId: false, // the messages carry the MIDI channel
  identity: P.isIdentity,
  recognise: (raw) => fnOf(raw) !== null,
  isOwn: isOurs, isRequest: (raw) => fnOf(raw) === 0x19,
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel selected here', where: 'Function 1', required: true, need: 'every message.' },
    { name: 'MULTI mode', value: 'On', where: 'MULTI', need: 'the timbres to play.', more: `The ${name} takes and sends its setup in every mode. It plays the eight timbres in MULTI mode only.` },
  ],
  // the unit works through a message more slowly than it arrives (its queue of 64 bytes fills to 25 with one setup) and is ready
  // 10 ms after the end (emulated unit); a second message right behind is lost in part
  gapAfter: (raw) => (fnOf(raw) === 0x49 ? 30 : 0),
  skipOnSend: (raw) => (isFactory(raw) ? 'factory message' : !isOurs(raw) ? null : fnOf(raw) === null ? 'damaged message' : null),
  // a file's message is on the channel it was read on, and may hold values the unit stops at
  rewriteOnSend: (raw, ctx) => (isDump(raw) ? [M.dump(ctx, setupOf(raw))] : null),
  sendQuestion: (msgs) => (msgs.some(isDump) ? REPLACES : null),
  describe, libraryItems,
  objects: [multi],
  requests: [{ label: 'Multi setup', bytes: (ctx) => M.request(ctx) }],
  fullDump: [{ label: 'Multi setup', entry: 'Multi setup', expect: 1, accept: isDump, timeout: 1000, retry: 2, seconds: 0.2, bytes: (ctx) => M.request(ctx) }],
  midiNotes: [
    'Notes with velocity, volume, modulation, after touch, and the damper, sostenuto and soft pedals. No pitch bend. Program changes select the sound when function 3 is on.',
    `One message carries the whole MULTI setup. The ${name} keeps it as it arrives and answers nothing.`,
    `Do not play notes while a setup is sent. The ${name} can lose bytes then and shows E.3.`,
    `E.3 on the display: a value was outside its range, or bytes were lost. Send the setup again.`,
    `E.2 on the display in MULTI mode: the setup was made with another card. Set Card to Any, or put that card in.`,
    `The function list of the ${name} is set on the unit only: MIDI channel, omni, program change, after touch, modulation, octave, transpose, tune and output mode.`,
    `The ${name} sends nothing after a change on its panel. Click Get from device to read the setup.`,
    `To send the setup from the panel, hold the velocity curve button and the function button. The display shows dF. Press the parameter button.`,
    `An answer of the ${name} can have one byte twice (about 1 in 250, emulated unit). The editor then asks again.`,
    `If the ${name} does not answer any more, switch it off and on. After many reads its answers can lose their start (a fault of the unit, emulated).`,
  ],
  _test: { multi, stateOf, isAnswer },
};
