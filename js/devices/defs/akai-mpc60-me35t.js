// The MPC60's page MIDI, 3: Akai ME-35T audio/midi interface. The MPC60 keeps these settings itself (battery memory, two
// units of eight inputs) and exchanges them one input at a time, when a key of that page is pressed:
//
//   <Send to>    F0 47 ch 03 49 in  mc nn ss tt vv cc rr lo hi F7
//   <Read from>  F0 47 ch 06 49 in F7, and it takes the same 03 message as the answer, within a second
//
//   ch unit channel, in input (0-7), mc MIDI channel (0-15), nn note, ss sensitivity (0-99), tt trigger (0-99), vv velocity
//   curve (0-7), cc 4 x capture time (0-20), rr 4 x recovery time (0-20), lo hi 40 x 'on' time (0-99). The values shown are
//   those divided. The page takes the channel of the answer as its unit channel. Nothing tells unit 1 from unit 2.
//
// So the editor reads what <Send to> sends, and answers <Read from> as an ME-35T would.
import { clamp } from './translate-helpers.js';

export const INPUTS = 8, FIELDS = 8, SIZE = INPUTS * FIELDS + 1, CH = SIZE - 1; // an input: MIDI channel, note, sensitivity, trigger, curve, capture, recovery, on time
const MAX = [15, 127, 99, 99, 7, 20, 20, 99];
export const PAGE = 'MIDI, 3: Akai ME-35T audio/midi interface';
export const isAsk = (b) => b?.length === 7 && b[0] === 0xf0 && b[1] === 0x47 && b[2] < 16 && b[3] === 6 && b[4] === 0x49 && b[5] < INPUTS;
export const isSet = (b) => b?.length === 16 && b[0] === 0xf0 && b[1] === 0x47 && b[2] < 16 && b[3] === 3 && b[4] === 0x49 && b[5] < INPUTS && b[15] === 0xf7;
export const init = () => { const d = new Uint8Array(SIZE); for (let i = 0; i < INPUTS; i++) d.set([15, 42, 50, 0, 3, 16, 20, 1], i * FIELDS); return d; };
export function setMsg(d, i) { const v = d.subarray(i * FIELDS, (i + 1) * FIELDS), t = 40 * v[7]; return Uint8Array.from([0xf0, 0x47, d[CH] & 15, 3, 0x49, i, ...v.subarray(0, 5), 4 * v[5], 4 * v[6], t & 127, t >> 7, 0xf7]); }
export const setMsgs = (d) => Array.from({ length: INPUTS }, (_, i) => setMsg(d, i));
/** One input's message into the settings d (changed in place). */
export function put(d, b) { const v = [b[6], b[7], b[8], b[9], b[10], b[11] >> 2, b[12] >> 2, Math.floor((b[13] | (b[14] << 7)) / 40)]; d.set(v.map((x, k) => clamp(x, 0, MAX[k])), b[5] * FIELDS); d[CH] = b[2]; return d; }
/** The sets of a list of messages: a new one starts when an input comes again. */
export function setsIn(msgs) {
  const out = []; let s = null;
  for (const b of msgs.filter(isSet)) { if (!s || s.seen.has(b[5])) out.push(s = { data: init(), msgs: [], seen: new Set() }); s.seen.add(b[5]); s.msgs.push(b); put(s.data, b); }
  return out;
}

/** The names its Note line shows beside the number. */
const NAMES = { 36: 'BASS', 37: 'SNR2', 38: 'SNR1', 39: 'SNR2', 40: 'SNR1', 41: 'TOM4', 42: 'HIHT', 43: 'TOM4', 44: 'HIHT', 45: 'TOM3', 46: 'HIHT-OPEN', 47: 'TOM2', 48: 'TOM1', 49: 'CRS1', 50: 'TOM1', 51: 'CRS2', 52: 'PRC1', 53: 'PRC2', 54: 'RID1', 55: 'PRC3', 56: 'RID2', 57: 'PRC4' };
export const noteText = (n) => `${n} (${NAMES[n] ?? (n >= 60 && n < 76 ? `DR${String(n - 59).padStart(2, '0')}` : 'NONE')})`;
const upTo = (n) => Array.from({ length: n }, (_, i) => [i, String(i + 1)]), notes = Array.from({ length: 128 }, (_, n) => [n, noteText(n)]);
const VALUES = [
  { key: 'mc', label: 'Midi channel', options: upTo(16), help: 'The channel a hit is sent on' },
  { key: 'note', label: 'Note', options: notes, help: 'The note a hit plays. The names are those of the drums the MPC60 plays with it as it comes' },
  { key: 'sens', label: 'Sensitivity' }, { key: 'trig', label: 'Trigger', help: 'The level a hit has to pass' }, { key: 'curve', label: 'Velocity curve', options: upTo(8) },
  { key: 'capt', label: 'Capture time', help: 'How long a hit is measured' }, { key: 'recov', label: 'Recovery time', help: 'How soon the next hit counts' }, { key: 'on', label: "'On' time", help: 'How long the note is held' },
];
const ORDER = ['note', 'sens', 'trig', 'capt', 'recov', 'on', 'curve', 'mc']; // as on its page
const params = [
  { key: 'unitch', label: 'Unit ch', group: 'ME-35T', offset: CH, size: 1, options: upTo(16), help: 'The channel the ME-35T itself is set to' },
  ...Array.from({ length: INPUTS }, (_, i) => VALUES.map((v, k) => ({ ...v, key: v.key + i, group: 'Settings for Input', offset: i * FIELDS + k, size: 1, ...(v.options ? { control: 'list' } : { min: 0, max: MAX[k], control: 'number' }) }))).flat(),
];

/** cur.offer(input): the message that answers <Read from>, or null. */
export const cur = { offer: null };
export const answer = (raw) => (isAsk(raw) ? cur.offer?.(raw[5]) ?? null : null);
const steps = (unit, key) => `On the MPC60 open ${PAGE}, choose Unit ${unit}, and press ${key} for each Input, 1 to 8`;
/** Follows the unit while its user goes through the inputs: take(raw) gives the input a message was for, or null. */
function follow(api, text, take, first = 180000, next = 30000) {
  const tr = api.g.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast?.(`${text}.`, 'info', 20000); api.g.setBusy?.(1, 'Waiting for the MPC60: Input 1');
  return new Promise((resolve) => {
    const done = new Set(); let timer = null, off = null; const end = () => { clearTimeout(timer); off?.(); api.g.setBusy?.(0); resolve(done); };
    timer = setTimeout(end, first);
    off = tr.on('sysex', (raw) => {
      const i = take(raw); if (i === null) return; done.add(i); clearTimeout(timer); if (done.size === INPUTS) { end(); return; }
      timer = setTimeout(end, next); api.g.setBusy?.(1, `${done.size} of 8 inputs done. Next: ${Array.from({ length: INPUTS }, (_, k) => k).filter((k) => !done.has(k)).map((k) => k + 1).join(', ')}`);
    });
  });
}
const NOTHING = 'Midi in and Out on that page have to be the sockets in use.';
const demo = (api, unit, what) => { const tr = api.g.transport; if (tr.sim?.me35t && typeof tr._reply === 'function') tr.sim.me35t(unit, what).forEach((m) => tr._reply(m, 200)); }; // demo mode: as if the keys were pressed
async function read(api, unit) {
  const d = Uint8Array.from(api.g.loadedKeys?.has(`me35t${unit}`) ? api.data : init()), w = follow(api, steps(unit, '<Send to>'), (b) => (isSet(b) ? (put(d, b), b[5]) : null)); demo(api, unit, 'send');
  const done = await w; if (!done.size) throw new Error(`Nothing arrived. ${steps(unit, '<Send to>')}. ${NOTHING}`);
  if (done.size < INPUTS) api.toast?.(`${done.size} of 8 inputs were read; the others are as before.`, 'info', 7000); return d;
}
async function send(api, unit) {
  const d = Uint8Array.from(api.data); cur.offer = (i) => setMsg(d, i);
  try {
    const w = follow(api, steps(unit, '<Read from>'), (b) => (isAsk(b) ? b[5] : null)); demo(api, unit, 'read'); const done = await w;
    if (!done.size) throw new Error(`The MPC60 did not ask. ${steps(unit, '<Read from>')}. ${NOTHING}`);
    api.toast(done.size === INPUTS ? 'The MPC60 fetched all 8 inputs. Check compares them.' : `Only ${done.size} of 8 inputs were fetched by the MPC60.`, done.size === INPUTS ? 'good' : 'warn', 6000);
  } finally { cur.offer = null; }
}
/** Reads the inputs back and names those that differ from the page: a message cut short on the way is taken all the same. */
async function check(api, unit) {
  const want = Uint8Array.from(api.data), back = Uint8Array.from(want), w = follow(api, steps(unit, '<Send to>'), (b) => (isSet(b) ? (put(back, b), b[5]) : null)); demo(api, unit, 'send');
  const done = await w; if (!done.size) throw new Error(`Nothing arrived. ${steps(unit, '<Send to>')}. ${NOTHING}`);
  const off = [...done].filter((i) => want.subarray(i * FIELDS, (i + 1) * FIELDS).some((v, k) => v !== back[i * FIELDS + k])).sort().map((i) => i + 1);
  if (off.length) api.toast(`Different on the MPC60: Input ${off.join(', ')}. Send again; pressing <Read from> for ${off.length > 1 ? 'these inputs' : 'this input'} is enough.`, 'warn', 9000);
  else api.toast(back[CH] === want[CH] ? `The MPC60 has the same values${done.size < INPUTS ? ` in the ${done.size} inputs it sent` : ''}.` : `The inputs are the same; Unit ch is ${back[CH] + 1} on the MPC60.`, 'good', 5000);
}
export const objects = [1, 2].map((unit) => ({
  key: `me35t${unit}`, page: `ME-35T unit ${unit}`, icon: '◉', label: `Trigger settings, unit ${unit}`, size: SIZE, init, params, cols: 1, name: () => '', mainlib: false, notLive: true, fetchOnOpen: false, readNeedsButton: '<Send to> for each Input',
  layout: [{ group: 'ME-35T' }, { group: 'Settings for Input', wide: true, rows: Array.from({ length: INPUTS }, (_, i) => ({ label: `Input ${i + 1}`, keys: ORDER.map((k) => k + i) })) }],
  note: `The MPC60's settings for an ME-35T audio trigger. ${unit === 1 ? '' : 'This is its second set. '}They pass one input at a time, with ${PAGE} open.`,
  fetch: (api) => read(api, unit),
  actions: [{ label: 'Send', title: `${steps(unit, '<Read from>')}: it fetches the values of this page`, run: (api) => send(api, unit) }, { label: 'Check', title: `Compare with the MPC60. ${steps(unit, '<Send to>')}`, run: (api) => check(api, unit) }],
  toSyx: setMsgs, fromSyx: (l) => setsIn(l)[0]?.data ?? null,
}));

// ------------------------------------------------------------------ complete dump, sending it back, monitor, demo
export const dumpSteps = [1, 2].map((unit) => ({
  label: `ME-35T unit ${unit}: ${steps(unit, '<Send to>')}, now`, entry: 'ME-35T settings', group: 'ME-35T settings (keys pressed on the MPC60)', optional: true, separate: true, bytes: () => [], accept: isSet,
  expect: (got) => new Set(got.map((b) => b[5])).size === INPUTS, timeout: 60000, seconds: 40, silentOk: true,
}));
/** A stored input waits until the MPC60 asks for it (sent unasked it does nothing). */
export function awaitSet(b) { cur.offer = (i) => { if (i !== b[5]) return null; cur.offer = null; return b; }; return { answer: (r) => isAsk(r) && r[5] === b[5], ok: () => true, timeout: 120000 }; }
export const question = (n) => `The ME-35T settings go when the MPC60 asks: open ${PAGE} and press <Read from> for each Input, 1 to 8${n > INPUTS ? ', with Unit 1 and then Unit 2' : ''}.`;
export const describe = (b) => (isAsk(b) ? `MPC60: ask an ME-35T for input ${b[5] + 1}` : isSet(b) ? `ME-35T settings, input ${b[5] + 1}` : null);
export function simulator() {
  const units = [init(), init()]; for (const [k, n] of [42, 38, 37, 36, 48, 47, 45, 41].entries()) units[0][k * FIELDS + 1] = n; let asked = null;
  return { units, press(unit, what) { const u = units[unit - 1]; if (what === 'send') return setMsgs(u); asked = u; return Array.from({ length: INPUTS }, (_, i) => Uint8Array.from([0xf0, 0x47, u[CH], 6, 0x49, i, 0xf7])); }, take(b) { if (asked) put(asked, b); } };
}
