// Roland Juno-106: the sound being played. From the unit's own operating system (assigner board V5, voice board V2), run in an
// emulator; docs/devices/roland-juno106.md. The sound itself is in roland-juno106-tone.js.
//
// - The unit takes and sends single settings and whole sounds. It answers no request: a patch chosen on its panel is sent, with
//   its number, and that is how its memory is read. Nothing stores a patch over MIDI: that is WRITE on the panel.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import * as T from './roland-juno106-tone.js';

const { upTo, parse, wholeMsg, oneMsg, tidy106 } = T, NAME = 'Juno-106', PER = 64;
const PARAMS = T.PARAMS_106, BANKS = [[0, 'Group A'], [1, 'Group B']], chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const place = (n) => `${n > 63 ? 'B' : 'A'}${(n >> 3 & 7) + 1}${(n & 7) + 1}`;

// ------------------------------------------------------------------ reading: a patch chosen on the panel is sent
const states = new WeakMap();
/** copies: the patches the unit sent, by number, with holes. */
const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, { copies: new Array(2 * PER).fill(null), waiting: null }); return states.get(key); };
const SILENT = `Nothing arrived. The MIDI FUNCTION switch on the back of the ${NAME} must be at III.`;
/** One listener at a time: take(x) says null (not this), false (more to come) or true (done). */
function hear(api, { say, demo, first, next, take }) {
  const tr = api.g?.transport, s = stateOf(api.g);
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  if (s.waiting) return Promise.reject(new Error(`Already listening to the ${NAME}. ${s.waiting}`));
  s.waiting = say; api.toast?.(say, 'info', 20000);
  return new Promise((resolve, reject) => {
    let off = null, timer = null, some = false;
    const end = (f, v) => { clearTimeout(timer); off?.(); s.waiting = null; f(v); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => (some ? end(resolve) : end(reject, new Error(SILENT))), ms); timer.unref?.(); };
    wait(first);
    off = tr.on('sysex', (raw) => { const x = parse(raw); if (x?.op !== 'whole') return; if (x.place !== null) s.copies[x.place & 127] = tidy106(x.data); const done = take(x); if (done === null) return; some = true; if (done) end(resolve); else wait(next); });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(...demo).forEach((m) => tr._reply(m, 40)); // demo mode: as if the buttons were pressed
  });
}
const readSteps = (b) => `choose GROUP ${'AB'[b]}, then every patch: each BANK button and PATCH NUMBER 1 to 8 after it`;
const slotName = () => '';
async function scan(api, b, onName) {
  const got = new Set();
  await hear(api, { say: `On the ${NAME}: ${readSteps(b)}.`, demo: [b], first: 120000, next: 20000, take: (x) => { if (x.place === null || x.place >> 6 !== b) return null; got.add(x.place & 63); onName?.(x.place & 63, slotName()); return got.size === PER; } });
  if (got.size < PER) api.toast?.(`${got.size} of ${PER} patches arrived. The others were not pressed.`, 'warn', 8000);
}
async function fetchPatch(api, b, i) {
  const n = PER * b + i, s = stateOf(api.g);
  if (!s.copies[n]) await hear(api, { say: `On the ${NAME}: choose GROUP ${'AB'[b]}, BANK ${(i >> 3) + 1}, PATCH NUMBER ${(i & 7) + 1}.`, demo: [b, i], first: 60000, next: 60000, take: (x) => (x.place === n ? true : null) });
  return Uint8Array.from(s.copies[n]);
}
async function fetchPlaying(api) {
  let out = null;
  await hear(api, { say: `Press a PATCH NUMBER button on the ${NAME}, or MANUAL for the sound of its sliders: it sends it.`, demo: ['now'], first: 60000, next: 60000, take: (x) => { out = tidy106(x.data); return true; } });
  return out;
}

// ------------------------------------------------------------------ the page
const whole = (d, ctx) => wholeMsg(chOf(ctx), d);
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: T.SIZE, init: () => T.make106(), name: () => '', params: PARAMS, cols: 3, layout: T.LAYOUT_106, groupInfo: T.GROUP_INFO, autoLoad: false, fetchOnOpen: false, generator: true,
  note: `Every change is heard at once. To keep the sound: hold WRITE on the ${NAME}, press a BANK button, then a PATCH NUMBER button. It cannot be stored from here.`,
  fetch: fetchPlaying,
  sendParam: (p, _v, d, ctx) => oneMsg(chOf(ctx), p.offset, d[p.offset]),
  sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it`, build: whole },
  receive: T.receive(tidy106), toSyx: whole,
  fromSyx: (msgs) => { for (const m of msgs) { const x = parse(m); if (x?.op === 'whole') return tidy106(x.data); } return null; },
  slots: {
    label: 'Patches', count: PER, banks: BANKS, slotLabel: (b, i) => place(PER * b + i), name: slotName, namesOnOpen: false, needs: 'reply', recallNeeds: 'channel', writable: () => false,
    names: () => null, scanBank: scan, scanNote: (b) => `After this, on the ${NAME}: ${readSteps(b)}.`,
    fetch: fetchPatch,
    recall: (b, i, ctx) => [0xc0 | chOf(ctx), PER * b + i],
    note: () => `Patches have no names. ${NAME} patches are read as you choose them on its panel, and each is kept here.`,
  },
  ...T.translator('roland-juno106'),
};

// ------------------------------------------------------------------ the unit's side of the messages, for demo mode
function simulate() {
  const vary = (i) => T.make106({ range: [1, 2, 4][i % 3], saw: i % 4 ? 1 : 0, pulse: i % 4 === 0 || i & 2 ? 1 : 0, pw: (i * 13) % 100, pwmBy: i & 1, sub: (i * 29) % 128, noise: i % 9 ? 0 : 40, hpf: i % 4, cutoff: 30 + (i * 11) % 90, reso: (i * 9) % 80, vcfEnv: (i * 17) % 100, attack: (i % 5) * 14, decay: 30 + i % 60, sustain: (i * 23) % 128, release: 10 + (i * 5) % 70, chorus: i % 3 });
  const st = { ch: 0, patches: upTo(2 * PER).map(vary), sound: vary(0), at: 0 };
  const pick = (n) => { st.at = n; st.sound = st.patches[n].slice(); return Uint8Array.from(wholeMsg(st.ch, st.sound, n)); };
  return {
    state: st,
    /** ('now'): the sound of the sliders; (group, number): a patch chosen; (group): all of a group. */
    panel: (b, i) => (b === 'now' ? [Uint8Array.from(wholeMsg(st.ch, st.sound, null))] : i === undefined ? upTo(PER).map((n) => pick(PER * b + n)) : [pick(PER * b + i)]),
    /** WRITE, BANK, PATCH NUMBER. */
    write: (n) => { st.patches[n] = st.sound.slice(); },
    handle(b) {
      if (b[0] === (0xc0 | st.ch)) { pick(b[1] & 127); return null; }
      if (parse(b) && b[3] === st.ch) st.sound = T.receive(tidy106)(b, st.sound);
      return null;
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
function describe(raw) {
  const x = parse(raw);
  if (!x) return null;
  const ch = ` (channel ${raw[3] + 1})`;
  return x.op === 'whole' ? `${NAME} ${x.place === null ? 'sound of the sliders' : `patch ${place(x.place)}`}${ch}` : `${NAME} ${x.changes.map(([n, v]) => { const p = PARAMS.find((q) => q.offset === n); return n < 16 ? `${p.group} ${p.label} ${v}` : `switches ${n === 16 ? 1 : 2}: ${v}`; }).join(', ')}${ch}`;
}
/** The patches of a recording; one chosen twice counts once, as it came last. */
function libraryItems(msgs) {
  const out = [], where = new Map();
  msgs.forEach((raw, k) => {
    const x = parse(raw);
    if (x?.op !== 'whole') return;
    const item = { key: String(k), label: x.place === null ? 'Sliders' : `Patch ${place(x.place)}`, name: '', object: 'patch', data: tidy106(x.data), msgs: [raw] };
    if (x.place !== null && where.has(x.place)) out[where.get(x.place)] = item; else { if (x.place !== null) where.set(x.place, out.length); out.push(item); }
  });
  return out;
}

export default {
  simulate,
  coverage: `Edits every slider and switch of the sound, live, and sends whole sounds. The ${NAME} answers no requests: it sends a patch when you choose it on the panel, and the editor listens. Patches are stored with its WRITE button only. From its own operating system; checked against that running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x41] },
  deviceId: false, identity: false, // the messages carry the MIDI channel; no answer to an identity request or a data request
  deviceIds: compatibleIds('roland-juno106'),
  gapAfter: (b) => (b[0] === 0xf0 ? (b.length > 12 ? 30 : 5) : (b[0] & 0xf0) === 0xc0 ? 20 : 0),
  unitSetup: [
    { name: 'MIDI FUNCTION', value: 'III', where: 'The switch on the back', required: true, need: 'everything this editor does.' },
    { name: 'MIDI channel', value: 'the channel chosen here', where: 'Hold MIDI CH, press BANK 1-8 (channel 1-8) or PATCH NUMBER 1-8 (channel 9-16)', required: true, need: 'everything this editor does.', more: `It is channel 1 again each time the ${NAME} is switched on.` },
    { name: 'MEMORY PROTECT', value: 'OFF', where: 'The switch on the back', need: 'storing patches with WRITE.' },
  ],
  recognise: (raw) => !!parse(raw), isOwn: T.isOwn, isRequest: () => false,
  panelDump: { text: `${readSteps(0)}; then GROUP B and all its patches`, quiet: 20000 },
  sendItems: true, describe, libraryItems,
  rewriteOnSend: (raw, ctx) => (parse(raw) ? [Uint8Array.from(raw, (v, i) => (i === 3 ? chOf(ctx) : v))] : null),
  sendQuestion: (msgs) => { const n = msgs.filter((m) => parse(m)?.op === 'whole').length; return n > 1 ? `The ${NAME} stores nothing over MIDI: of these ${n} sounds it plays only the last. To store one, send it alone, then use WRITE on the ${NAME}. Go on?` : null; },
  objects: [patch],
  midiNotes: [
    'Program change 1-64 chooses patches A11-A88, 65-128 B11-B88 (MIDI FUNCTION II and III).',
    'Controllers 1 modulation (II and III), 64 hold; pitch bend (II and III); 123 all notes off.',
    'After switching on it plays the notes of every channel, until a channel is set on its panel.',
    'It has no velocity and no aftertouch.',
  ],
  _test: { stateOf },
};
