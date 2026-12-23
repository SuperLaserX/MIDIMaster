// Akai MPC60 / MPC60 II (1988): 12-bit sampling drum machine and sequencer, 16 voices, 80186. Read from its own code (OS
// 2.12 and 2.14) and checked by running it (tools/akai/mpc60_machine.mjs, check_mpc60.mjs); docs/devices/akai-mpc60.md.
//
// Over MIDI it has the mixer of the sequence in use, its sounds (akai-mpc60-sound.js), and the settings it keeps for an
// ME-35T trigger interface (akai-mpc60-me35t.js). Sequences, songs and the other settings go to its disk only.
//
//   F0 47 ch 44 45 tt dd v F7        tt 1 volume, 2 pan, 3 echo volume of drum dd (0-31), 0-127
//   F0 47 ch 44 45 04 dd lo hi F7    tuning: 8192 + 20 for each step of its Tune Drums page (-120 to 60)
//     both ways; it hears any ch, and sends 15. It sends all 128 when a sequence is taken up: SONG, then MAIN SCREEN.
//
// What its code does and the editor allows for:
//   - there is no message that asks for the mixer
//   - it drops a value nearer than "Minimum change" (5) to the last one it got of that type, whatever drum that was for; of
//     a tuning it compares the low byte only. So a value goes out behind one further away (`mixOut`)
//   - on its Midi sample dump page it hears no mixer messages, and dumps on that page only
//   - a sequence still "(unused)" has no mixer to send: opening SOUNDS, 3: Tune drums makes one, and sends it
//   - it asks for a damaged part of a sound again, but counts it as well and stops one part early: the sound starts again
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { hashBytes, clamp, tidy } from './translate-helpers.js';
import { ask, sleep, wireMs, peakOf, waveCard } from './akai-sampler-common.js';
import * as S from './akai-mpc60-sound.js';
import * as M from './akai-mpc60-me35t.js';

const { DRUM_NAMES, SOUND_NAMES, NOTES, RATE, SOUNDS, HEADER, DATA, ASK, CANCEL, NAK, ACK } = S;
const ID = 'akai-mpc60', DRUMS = 32, LOW = 120, HIGH = 60; // tunings are kept as 0-180
const VOL = 0, PAN = 32, ECHO = 64, TUNE = 96;
const DUMP_PAGE = 'SOUNDS, 6: Midi sample dump';
export const MIX_STEPS = 'press SONG, then MAIN SCREEN';

// ------------------------------------------------------------------ the mixer
/** As it comes up. */
export function initMixer() {
  const d = new Uint8Array(128).fill(102, 0, 32).fill(64, 32, 64).fill(77, 64, 96).fill(LOW, 96);
  d.set([127, 115, 115, 127, 90, 90, 90, 90, 76, 76, 90, 90, 90, 90, 90, 90], VOL); d.set([37, 64, 64, 64, 0, 37, 91, 127, 0, 37, 91, 127, 0, 37, 91, 127], PAN); d.set([38, 127, 127, 38, 102, 102, 102, 102, 51, 51, 38, 38, 51, 51, 51, 51], ECHO);
  return d;
}
export const isMix = (b) => b?.[0] === 0xf0 && b[1] === 0x47 && b[3] === 0x44 && (b[4] === 0x45 || b[4] === 0x46) && b[b.length - 1] === 0xf7 && (b[5] === 4 ? b.length === 10 : b[5] >= 1 && b[5] <= 3 && b.length === 9);
/** Type 1-4, drum, value (as kept here). */
export const mixMsg = (type, drum, v) => { const w = 8192 + 20 * (v - LOW); return Uint8Array.from([0xf0, 0x47, 15, 0x44, 0x45, type, drum, ...(type === 4 ? [w & 127, w >> 7] : [v]), 0xf7]); };
/** A mixer message -> [its byte, its value]. */
export const mixAt = (b) => (b[5] === 4 ? [TUNE + (b[6] & 31), clamp(Math.trunc(((b[7] | (b[8] << 7)) - 8192) / 20), -LOW, HIGH) + LOW] : [(b[5] - 1) * 32 + (b[6] & 31), b[7]]);
/** The messages that bring one value over: a value further away first, which it cannot take for the last one again. */
export function mixOut(at, v) { const type = (at >> 5) + 1, drum = at & 31, by = type === 4 ? 1 : 10; return [mixMsg(type, drum, v >= by ? v - by : v + by), mixMsg(type, drum, v)]; }
export const mixerMsgs = (d) => Array.from({ length: 128 }, (_, i) => mixMsg((i >> 5) + 1, i & 31, d[i]));
export function mixerOf(msgs, from = null) { const l = msgs.filter(isMix); if (!l.length) return null; const d = Uint8Array.from(from ?? initMixer()); for (const b of l) { const [at, v] = mixAt(b); d[at] = v; } return d; }

const panText = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`), plus = (v) => (v > 0 ? `+${v}` : String(v));
const KINDS = [
  { key: 'vol', at: VOL, label: 'Volume', group: 'Volume', section: 'mix', control: 'fader', max: 127, help: 'Volume in the stereo mix' },
  { key: 'pan', at: PAN, label: 'Pan', group: 'Pan', section: 'mix', min: -64, max: 63, bias: 64, format: (v) => panText(v + 64), parse: (t) => { const m = /^\s*([lrc])\s*(\d*)/i.exec(t); return m ? (m[1].toLowerCase() === 'c' ? 0 : clamp((m[1].toLowerCase() === 'l' ? -1 : 1) * Number(m[2] || 0), -64, 63)) : null; }, bipolar: true, help: 'Place in the stereo mix' },
  { key: 'echo', at: ECHO, label: 'Echo volume', group: 'Echo volume', section: 'echo', control: 'fader', max: 127, help: 'How much goes to the echo output' },
  { key: 'tune', at: TUNE, label: 'Tuning', group: 'Tuning', section: 'tune', min: -LOW, max: HIGH, bias: LOW, format: plus, parse: (t) => (Number.isFinite(parseFloat(t)) ? clamp(Math.round(parseFloat(t)), -LOW, HIGH) : null), bipolar: true, help: 'As on its Tune Drums page: -120 to 60, 0 as recorded' },
];
const mixParams = KINDS.flatMap(({ key, at, ...o }) => DRUM_NAMES.map((n, i) => ({ min: 0, ...o, key: `${key}${i}`, label: n, offset: at + i, size: 1, help: `${n}: ${o.help}` })));
const banks = [['HIHT to PRC4', 0], ['DR01 to DR16', 16]], rowsOf = (key) => banks.flatMap(([, from]) => [0, 8].map((k) => ({ label: `${DRUM_NAMES[from + k]} to ${DRUM_NAMES[from + k + 7]}`, keys: Array.from({ length: 8 }, (_, i) => `${key}${from + k + i}`) })));

// ------------------------------------------------------------------ talking to it
/** What the pages share: the sound shown, the unit's open state, a sound replaced from here. */
const cur = { sound: 3, g: null, picking: false, sending: false, strict: false, wait: 0, left: 0, words: 0, last: 0, before: null };
const isAnswer = (b) => [CANCEL, NAK, ACK].includes(S.kindOf(b));
const packsOf = (words) => Math.ceil(words / S.PACK);
const settleMs = (words) => 800 + words * 0.4; // "Converting to special data format..."
/** Its answers to a dump go out at once, whoever asked for it (def.answer). While a sound is only picked: no, thanks. */
function answer(raw) {
  if (M.isAsk(raw)) return M.answer(raw);
  const k = S.kindOf(raw); if (cur.sending || (k !== HEADER && k !== DATA)) return null;
  if (k === HEADER) { cur.wait = S.headerOf(raw).length; return S.answerMsg(cur.picking ? CANCEL : ACK, 0, raw[2]); }
  return cur.picking ? null : S.answerMsg(S.goodPacket(raw) ? ACK : cur.strict ? CANCEL : NAK, raw[4], raw[2]);
}
const NO_ANSWER = `The MPC60 does not answer. Open ${DUMP_PAGE} on it, set Midi input and Midi output there to the sockets in use, and leave it on that page.`;
const busy = async (api, f) => { try { return await f(); } finally { api.g.setBusy?.(0); cur.picking = cur.sending = cur.strict = false; } };
/** Pick sound n on its page; what it holds there now, in words. */
async function pick(api, n, tries = 3) {
  for (let i = 0; i < tries; i++) {
    cur.picking = true; let h = null;
    try { h = await ask(api, S.askMsg(n), (b) => S.kindOf(b) === HEADER, 1500); } finally { cur.picking = false; }
    await sleep(300); if (h) return S.headerOf(h).length;
  }
  throw new Error(NO_ANSWER);
}
/** Read sound n: { data, mended }, or null when it holds none. */
async function readSound(api, n, title = `Reading ${SOUND_NAMES[n]}`) {
  const g = api.g, tr = g.transport; if (!tr?.on) throw new Error('No MIDI input is open.');
  for (let go = 0; go < 3; go++) {
    let h = null, off = null, timer = null; const got = []; cur.strict = true; // a part sent again comes with its start bent: from the start then
    const r = await new Promise((resolve, reject) => {
      const arm = (ms) => { clearTimeout(timer); timer = setTimeout(() => resolve(null), ms); };
      off = tr.on('sysex', (raw) => {
        const k = S.kindOf(raw);
        if (k === HEADER && !h) { h = S.headerOf(raw); if (!h.length) return resolve('empty'); g.setBusy?.(1, `${title}: getting ready`); arm(4000 + h.length * 1.5); }
        else if (k === DATA && h && !S.goodPacket(raw)) resolve('damaged');
        else if (k === DATA && h && raw[4] === (got.length & 127)) { got.push(Uint8Array.from(raw)); if (got.length === packsOf(h.length)) return resolve('whole'); if (!(got.length % 8)) g.setBusy?.(1, `${title}: ${Math.floor((100 * got.length) / packsOf(h.length))}%`); arm(4000); }
        else if (k === CANCEL) resolve('stopped');
      });
      arm(1500); Promise.resolve(g.client.send(S.askMsg(n))).catch(reject);
    }).finally(() => { clearTimeout(timer); off?.(); cur.strict = false; });
    await sleep(r === 'damaged' ? 1000 : 300); if (r === 'damaged') { if (go < 2) continue; throw new Error('Parts of the sound keep arriving damaged. Check the cables and read it again.'); }
    if (r === 'empty') return null;
    if (r === 'whole') { const m = S.mend(S.wordsOfDump(h, got)); return { data: S.fromFloats(S.levelOut(m.f), SOUND_NAMES[n]), mended: m.mended }; }
    if (h) throw new Error('The MPC60 did not send the whole sound. Read it again.');
  }
  throw new Error(NO_ANSWER);
}
/** Put a sound (floats) into place n. */
async function sendSound(api, n, f, title = `Sending to ${SOUND_NAMES[n]}`) {
  const msgs = S.dumpMsgs(S.roomFor(f), n), g = api.g; if (!f.length) throw new Error('There is no sound here to send.');
  for (let go = 0, i = 0; i < msgs.length; go++) {
    if (go > 2) throw new Error('Parts of the sound keep arriving damaged. Check the cables and send it again.');
    await pick(api, n); cur.sending = true;
    for (i = 0; i < msgs.length; i++) {
      const r = await ask(api, msgs[i], isAnswer, i ? 4000 : 15000), k = r && S.kindOf(r);
      if (k === CANCEL) throw new Error(i ? 'The MPC60 stopped the transfer.' : `The MPC60 has no room for ${(f.length / RATE).toFixed(1)} s. What ${SOUND_NAMES[n]} held may be gone.`);
      if (k === NAK) { await g.client.send(S.answerMsg(CANCEL)); await sleep(1000); cur.sending = false; break; } // it counts the damaged part too and would miss the last one: from the start
      if (!k) throw new Error('The MPC60 stopped answering. Send the sound again.');
      if (!(i % 8)) g.setBusy?.(1, `${title}: ${Math.floor((100 * i) / msgs.length)}%`);
    }
  }
  g.setBusy?.(1, `${title}: the MPC60 converts it`); await sleep(settleMs(f.length)); cur.sending = false;
  const held = await pick(api, n, 8); if (held !== f.length) throw new Error(`The MPC60 holds ${held.toLocaleString('en')} words there, not ${f.length.toLocaleString('en')}. Send the sound again.`);
}
/** The mixer, sent by the unit when its buttons are pressed. */
function readMixer(api, first = 180000) {
  const tr = api.g.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast?.(`Now on the MPC60: ${MIX_STEPS}.`, 'info', 15000);
  return new Promise((resolve, reject) => {
    const got = new Map(); let quiet = null, off = null;
    const end = (f, v) => { clearTimeout(timer); clearTimeout(quiet); off?.(); f(v); };
    const timer = setTimeout(() => end(reject, new Error(`No mixer arrived. On the MPC60 ${MIX_STEPS}; with an unused sequence open SOUNDS, 3 instead. "Midi drum data sent out" has to be NOTES/MIX/TUNE.`)), first);
    off = tr.on('sysex', (raw) => {
      if (!isMix(raw)) return; const [at, v] = mixAt(raw); got.set(at, v); clearTimeout(quiet);
      if (got.size === 128) end(resolve, Uint8Array.from({ length: 128 }, (_, i) => got.get(i)));
      else quiet = setTimeout(() => { if (got.size > 64) end(reject, new Error(`Only ${got.size} of 128 values arrived. Read again.`)); else got.clear(); }, 2000); // (a fader moved)
    });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 300)); // demo mode: as if the buttons were pressed
  });
}
async function checkMixer(api) {
  const want = Uint8Array.from(api.data), back = await readMixer(api), off = [...want.keys()].filter((i) => want[i] !== back[i]);
  if (!off.length) { api.toast('The MPC60 has the same mixer.', 'good', 4000); return; }
  if (!(await api.confirm('Check', `${off.length} of 128 values are different on the MPC60. Send them again?`, 'Send'))) return;
  await busy(api, async () => { for (const i of off) for (const m of mixOut(i, want[i])) await api.g.client.send(m); });
  api.toast(off.length > 64 ? 'Sent. When most values stay different, the MPC60 does not listen: see "Set on the unit first" on the Connect page.' : `Sent ${off.length} again.`, 'info', 8000);
}

// ------------------------------------------------------------------ Head Library
const GM = { 35: 3, 36: 3, 37: 12, 38: 1, 39: 13, 40: 2, 41: 7, 42: 0, 43: 7, 44: 0, 45: 6, 46: 0, 47: 5, 48: 4, 49: 10, 50: 4, 51: 8, 52: 11, 53: 9, 54: 14, 56: 15, 57: 11, 59: 9 };
function mixerFromCommon(c, from) {
  const r = emptyReport(), d = Uint8Array.from(from?.length === 128 ? from : initMixer());
  if (c?.extra?.family === ID && c.extra.mixer) { r.mapped.push('the whole mixer'); return { data: fromBase64(c.extra.mixer), report: r }; }
  const notes = (c?.notes ?? []).filter((x) => Number.isInteger(x?.note)), used = new Set(); let lost = 0;
  for (const x of notes) {
    const i = GM[x.note] ?? (x.note >= 60 && x.note < 76 ? x.note - 44 : null); if (i === null || used.has(i)) { lost++; continue; } used.add(i);
    if (Number.isFinite(x.level)) d[VOL + i] = clamp(Math.round(x.level * 127), 0, 127); if (Number.isFinite(x.pan)) d[PAN + i] = clamp(Math.round(64 + x.pan * 63.5), 0, 127);
    const t = 10 * ((x.coarse || 0) + (x.fine || 0) / 100); d[TUNE + i] = clamp(Math.round(t), -LOW, HIGH) + LOW; if (t < -LOW || t > HIGH) r.approximated.push('tunings beyond its range');
  }
  if (used.size) r.mapped.push(`volume, pan and tuning of ${used.size} drums, by their General MIDI notes`); if (lost) r.dropped.push(`${lost} more notes`);
  r.dropped.push('the sounds themselves: it plays those in its memory'); return { data: d, report: tidy(r) };
}
const mixerToCommon = (d) => ({
  model: COMMON_MODEL, kind: 'rhythm', name: 'MPC60 mixer',
  notes: DRUM_NAMES.map((n, i) => ({ note: NOTES[i], label: n, name: n, level: d[VOL + i] / 127, pan: clamp((d[PAN + i] - 64) / 63.5, -1, 1), coarse: Math.trunc((d[TUNE + i] - LOW) / 10), fine: ((d[TUNE + i] - LOW) % 10) * 10 })),
  extra: { family: ID, model: ID, mixer: toBase64(d), match: hashBytes(d) },
});
const soundToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: S.nameAt(d), extra: { family: `${ID}-sound`, model: ID, sound: toBase64(d), match: hashBytes(S.wavePart(d)) } });
function soundFromCommon(c, from) {
  const r = emptyReport(); if (c?.extra?.family === `${ID}-sound` && c.extra.sound) { r.mapped.push('the whole sound'); return { data: fromBase64(c.extra.sound), report: r }; }
  r.dropped.push('samples of another model (they do not translate): use a WAV file'); return { data: Uint8Array.from(from?.length > S.HEAD ? from : initSound()), report: r };
}

// ------------------------------------------------------------------ the pages
const initSound = () => S.fromFloats(new Float32Array(400), 'EMPTY');
const secs = (n) => `${(n / RATE).toFixed(2)} s`, takes = (n) => { const s = Math.ceil((n * 2.1) / 1000); return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`; };
const fact = (key, label, get, help) => ({ key, label, help, group: 'Sound', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, get(d)]] }) });
const soundTarget = { label: 'Drum', title: 'The sound of the MPC60 read here, and where a sound is sent', options: () => SOUND_NAMES.map((n, i) => [i, n]), value: () => cur.sound, set: (v) => { cur.sound = Number(v); } };
async function importWav(api) {
  const [file] = await pickFiles('.wav,.aif,.aiff,audio/wav'); if (!file) return;
  const buf = await file.arrayBuffer(), w = /\.aiff?$/i.test(file.name) ? parseAiff(buf) : parseWav(buf), f = resampleLinear(mixToMono(w.channels), w.sampleRate, RATE);
  if (f.length > S.MAX_WORDS) throw new Error(`${secs(f.length)} is too long: the MPC60 holds 13.1 s in all, 26.2 s with its memory extended.`);
  api.setData?.(S.fromFloats(f, file.name.replace(/\.[^.]*$/, '') || 'SOUND')); api.refresh?.(); api.toast(`Imported${w.channels.length > 1 ? ', mixed to mono' : ''}. Send sound puts it into the MPC60 (about ${takes(f.length)}).`, 'good', 6000);
}
const exportWav = (api) => downloadBlob(writeWav([S.toInt16(Uint8Array.from(api.data))], RATE), `${safeFileName(S.nameAt(api.data) || 'sound')}.wav`, 'audio/wav');
async function sendAction(api) {
  const d = Uint8Array.from(api.data), n = S.wordCount(d);
  const r = await api.form('Send sound', [
    { key: 'to', label: 'To', type: 'select', value: String(cur.sound), options: SOUND_NAMES.map((x, i) => ({ value: String(i), label: x })) },
    { key: 'copy', label: 'The sound it replaces', type: 'select', value: 'yes', options: [{ value: 'yes', label: 'Read it first, for Put back' }, { value: 'no', label: 'Do not keep it' }] },
  ], 'Send', `Takes about ${takes(n)}. The MPC60 stays on ${DUMP_PAGE}.`); if (!r) return;
  await busy(api, async () => {
    const to = Number(r.to); let old = null; if (r.copy !== 'no') { old = await readSound(api, to, `Reading ${SOUND_NAMES[to]} first`); }
    cur.before = r.copy === 'no' ? null : { n: to, data: old?.data ?? null }; await sendSound(api, to, S.toFloats(d)); cur.sound = to; api.refresh?.();
    api.toast(`${SOUND_NAMES[to]} has the sound.`, 'good', 5000);
  });
}
async function putBack(api) {
  const b = cur.before; if (!b) { api.toast('No sound of the MPC60 was replaced from here.', 'info', 4000); return; }
  if (!b.data) { api.toast(`${SOUND_NAMES[b.n]} was empty before. The MPC60 can only erase a sound itself.`, 'info', 6000); return; }
  if (!(await api.confirm('Put sound back', `Sends the sound ${SOUND_NAMES[b.n]} had before (about ${takes(S.wordCount(b.data))}).`, 'Put back'))) return;
  await busy(api, async () => { await sendSound(api, b.n, S.toFloats(b.data)); api.toast(`${SOUND_NAMES[b.n]} has its old sound.`, 'good', 5000); });
}
const play = (api) => { const note = S.noteOfSound(cur.sound), g = api.g; if (!g.connected) return; const c = g.client, put = (b) => (c.sendNow ? c.sendNow(b) : c.send(b)); put(Uint8Array.from([0x9f, note, 110])); setTimeout(() => put(Uint8Array.from([0x8f, note, 0])), 300); };

const mixer = {
  key: 'mixer', page: 'Mixer', icon: '▥', label: 'Mixer', size: 128, init: initMixer, params: mixParams, cols: 1, name: () => 'MPC60 mixer',
  sections: [{ key: 'mix', label: 'Drum mix' }, { key: 'echo', label: 'Echo mixer' }, { key: 'tune', label: 'Tune drums' }, { key: 'all', label: 'All' }],
  layout: [{ group: 'Volume', wide: true, rows: rowsOf('vol') }, { group: 'Pan', wide: true, rows: rowsOf('pan') }, { group: 'Echo volume', wide: true, rows: rowsOf('echo') }, { group: 'Tuning', wide: true, rows: rowsOf('tune') }],
  kit: {
    section: 'all', label: 'All values', keepOrder: true, octave: -2, channel: () => 15, playTitle: 'Click a name to hear it. The MPC60 needs "Incoming notes play drums" ON',
    maps: () => [{ key: 'm', label: 'Drums', kit: { label: 'Drums', notes: DRUM_NAMES.map((label, i) => ({ note: NOTES[i], label })) } }],
    columns: [{ key: 'vol', label: 'Volume' }, { key: 'pan', label: 'Pan' }, { key: 'echo', label: 'Echo' }, { key: 'tune', label: 'Tuning' }],
    param: (_m, key, note) => mixParams.find((p) => p.key === `${key}${NOTES.indexOf(note)}`) ?? null,
  },
  fetch: (api) => { cur.g = api.g; return readMixer(api); }, fetchOnOpen: false, readNeedsButton: 'SONG, then MAIN SCREEN',
  note: (ctx) => `${ctx?.loaded?.has?.('mixer') ? '' : `Get from device, then ${MIX_STEPS} on the MPC60. `}The mixer of the sequence in use; it is saved to disk with the sequence. Changes are heard outside its Midi sample dump page.`,
  receive: (raw, d) => (isMix(raw) ? mixerOf([raw], d) : null),
  sendParam: (p, v, d) => mixOut(p.offset, d[p.offset]),
  sendAll: { label: 'Send', title: 'Send the whole mixer to the sequence in use', build: (d) => Array.from(d).flatMap((v, i) => mixOut(i, v)) },
  actions: [{ label: 'Check', title: `Compare with the MPC60: ${MIX_STEPS} on it. What did not arrive is sent again`, run: checkMixer }],
  toSyx: (d) => mixerMsgs(d), fromSyx: (l) => mixerOf(l), toCommon: mixerToCommon, fromCommon: mixerFromCommon,
};
const sound = {
  key: 'sound', page: 'Sounds', icon: '∿', label: 'Sound', autoLoad: false, fetchOnOpen: false, init: initSound, notLive: true, target: soundTarget, cols: 4, name: (d) => S.nameAt(d),
  nameField: { length: S.HEAD, help: 'Up to 16 characters, for the library and WAV files. The MPC60 names the sounds it gets itself (sound000)', get: (d) => S.nameAt(d), set: (d, t) => S.putName(Uint8Array.from(d), t) },
  fetch: (api) => busy(api, async () => {
    cur.g = api.g; const r = await readSound(api, cur.sound); if (!r) throw new Error(`${SOUND_NAMES[cur.sound]} holds no sound.`);
    if (r.mended) api.toast?.(`The MPC60 garbles peaks when it sends a loud sound. ${r.mended.toLocaleString('en')} words were drawn again.`, 'info', 7000); return r.data;
  }),
  params: [fact('length', 'Length', (d) => secs(S.wordCount(d)), 'At 40 kHz, the only rate of the MPC60'), fact('words', 'Words', (d) => S.wordCount(d).toLocaleString('en'), 'It holds 524,288, or 1,048,576 with its memory extended'), fact('peak', 'Peak', (d) => `${peakOf(S.wavePart(d))}%`, 'The MPC60 makes every sound it gets as loud as it can: set the level in the mixer'), fact('time', 'Send time', (d) => takes(S.wordCount(d)), 'About 1.5 minutes for each second of sound, either way')],
  groupInfo: { Sound: { wide: true, envelope: false, draw: ({ data }) => waveCard(S.wavePart(data), S.wordCount(data)) } },
  note: `The MPC60 has to show ${DUMP_PAGE}. It makes every sound it gets as loud as it can.`,
  actions: [
    { label: 'Send sound', title: 'Send this sound to a drum of the MPC60', run: sendAction }, { label: 'Put back', title: 'Send the sound that was there before the last send from here', run: putBack },
    { label: 'Import WAV', title: 'Load a WAV or AIFF file into this page', run: importWav }, { label: 'Save as WAV', title: 'Save this sound as a WAV file', run: exportWav },
    { label: 'Play', title: 'Play this drum on the MPC60, with the sound it has there. Needs "Incoming notes play drums" ON', run: play },
  ],
  toSyx: (d) => S.dumpMsgs(S.roomFor(S.toFloats(d)), cur.sound), fromSyx: (l) => S.soundsIn(l)[0]?.data ?? null, toCommon: soundToCommon, fromCommon: soundFromCommon,
};

// ------------------------------------------------------------------ demo mode: answers as its OS does
function demoSounds() {
  const make = (n, fn) => Float32Array.from({ length: n }, (_, i) => fn(i / RATE, i)), noise = (i) => ((Math.sin(i * 12.9898) * 43758.5453) % 1), l = Array(SOUNDS).fill(null);
  l[0] = make(2400, (t, i) => (noise(i) - noise(i - 1)) * Math.exp(-t * 90) * 0.5); l[2] = make(9000, (t, i) => (noise(i) - noise(i - 1)) * Math.exp(-t * 16) * 0.5); l[3] = make(6000, (t, i) => (0.5 * Math.sin(1200 * t) + 0.6 * noise(i)) * Math.exp(-t * 25)); l[5] = make(9000, (t) => Math.sin(2 * Math.PI * (50 * t + 1.2 * (1 - Math.exp(-t * 40)))) * Math.exp(-t * 14));
  return l;
}
/** What its division gives: past full scale the low half of the number divided. */
const divided = (q) => { const n = Math.round(q * 256) * 128, v = q > 32767 || q < -32768 ? (n & 0xffff) << 16 >> 16 : Math.trunc(q); return v; };
function simulator() {
  const st = { mixer: initMixer(), last: [0, 0, 0, 0], sounds: demoSounds(), free: 524288, pick: 0, out: null, taking: null, ch: 0, notes: [], refused: 0, me: M.simulator() };
  /** Raised highs as loud as fits; the way out takes them down again. */
  const sent = (f) => { let p = 1e-9; for (let i = 0; i < f.length; i++) p = Math.max(p, Math.abs(f[i] - 0.6 * (f[i - 1] ?? 0))); return S.dumpMsgs(Int16Array.from(f, (x) => Math.trunc(divided((x / p) * 32767) / 16)), 0, 12, st.ch); };
  const go = () => { const m = st.out.shift(); if (!st.out.length) st.out = null; return m ? [m] : []; };
  return {
    state: st,
    panel: () => mixerMsgs(st.mixer), me35t: st.me.press,
    handle(b) {
      if ((b[0] & 0xf0) === 0x90 && b[2]) { st.notes.push(b[1]); return []; }
      if (isMix(b)) { const t = b[5] - 1, [at, v] = mixAt(b); if (Math.abs(b[7] - st.last[t]) < 5) { st.refused++; return []; } st.last[t] = b[7]; st.mixer[at] = v; return []; }
      if (M.isSet(b)) { st.me.take(b); return []; }
      const k = S.kindOf(b); if (!k) return [];
      if (k === ASK) { st.pick = Math.min(SOUNDS - 1, b[4]); st.ch = b[2]; const f = st.sounds[st.pick], m = f ? sent(f) : S.dumpMsgs([], 0, 12, st.ch); st.out = f ? m.slice(1) : null; st.packs = m; return [m[0]]; }
      if (k === CANCEL) { st.out = st.taking = null; return []; }
      if (k === ACK) return st.out ? go() : [];
      if (k === NAK) { const p = st.packs?.find((m, i) => i && m[4] === b[4]); return p ? [p] : []; }
      const yes = (n, c = ACK) => [S.answerMsg(S.WAIT, n, b[2]), S.answerMsg(c, n, b[2])];
      if (k === HEADER) {
        const h = S.headerOf(b); st.sounds[st.pick] = null; if (h.length > st.free - st.sounds.reduce((a, f) => a + (f?.length ?? 0), 0)) { st.taking = null; return yes(0, CANCEL); }
        st.taking = { h, got: [] }; return yes(0);
      }
      if (k === DATA && st.taking) {
        const t = st.taking; if (!S.goodPacket(b)) return yes(b[4], NAK); t.got.push(Uint8Array.from(b));
        const w = S.wordsOfDump(t.h, t.got); if (w) { st.sounds[st.pick] = Float32Array.from(w, (x) => x / 32768); st.taking = null; } return yes(b[4]);
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ monitor text, library, complete dump
const KIND = ['', 'volume', 'pan', 'echo volume', 'tuning'];
function describe(b) {
  const me = M.describe(b); if (me) return me;
  if (isMix(b)) { const [at, v] = mixAt(b); return `MPC60 mixer: ${DRUM_NAMES[at & 31]} ${KIND[b[5]]} ${at < PAN || (at >= ECHO && at < TUNE) ? v : at < ECHO ? panText(v) : plus(v - LOW)}`; }
  const h = S.headerOf(b); return h ? `MPC60 sound, ${h.length.toLocaleString('en')} words` : S.kindOf(b) === ASK ? `MPC60: ask for ${SOUND_NAMES[Math.min(b[4], SOUNDS - 1)]}` : null;
}
const isOurs = (h) => h && h.period === S.PERIOD && (h.bits === 12 || h.bits === 14) && h.n < SOUNDS;
function libraryItems(msgs) {
  const out = [], mix = msgs.filter(isMix); if (mix.length) out.push({ key: 'mixer', label: 'Mixer', name: mix.length < 128 ? `${mix.length} values` : '', object: 'mixer', data: mixerOf(mix), msgs: mix });
  S.soundsIn(msgs, (h) => SOUND_NAMES[Math.min(h.n, SOUNDS - 1)]).forEach((s, i) => out.push({ key: `s${i}`, label: 'Sound', name: S.nameAt(s.data), object: 'sound', data: s.data, msgs: s.msgs }));
  M.setsIn(msgs).forEach((s, i) => out.push({ key: `me${i}`, label: 'ME-35T settings', name: s.seen.size < M.INPUTS ? `${s.seen.size} inputs` : '', object: `me35t${i % 2 + 1}`, data: s.data, msgs: s.msgs }));
  return out;
}
const soundStep = (n) => ({
  label: SOUND_NAMES[n], entry: 'Sounds', group: 'Sounds', index: n, separate: true, seconds: 12, gap: 300, retry: 2, silentOk: true,
  bytes: () => { cur.picking = cur.sending = cur.strict = false; cur.wait = 0; return S.askMsg(n); }, get timeout() { return 4000 + cur.wait * 1.5; },
  accept: (b) => S.kindOf(b) === HEADER || (S.goodPacket(b) && cur.wait > 0), end: (b) => S.kindOf(b) === HEADER && !S.headerOf(b).length, expect: (got) => { const h = S.headerOf(got[0]); return !!h && got.length > packsOf(h.length); },
});

const outPage = 'MIDI, 2: External drum triggering, drums chan', mixPage = 'SOUNDS, 8: Mixer/hihat/other';
export default {
  coverage: 'Edits volume, pan, echo volume and tuning of the 32 drums; reads and sends the 34 sounds, WAV files too; reads and sends the settings it keeps for ME-35T triggers. Sequences, songs and other settings go to its disk only. Checked against its own OS 2.12 and 2.14 running in an emulator, not yet on a real MPC60.',
  sysex: { manufacturer: [0x47] },
  deviceId: false, identity: false, // it hears any channel byte and does not answer an identity request
  sds: false, // the Sounds page has it
  minGap: 5,
  gapAfter(b) { // until it is ready for more
    const k = S.kindOf(b); if (k === ASK) return 450; if (k === DATA && cur.last) { const w = cur.last; cur.last = 0; return settleMs(w); } return isMix(b) ? 8 : 0;
  },
  unitSetup: [
    { name: 'Midi input, Midi output', value: 'the sockets in use', where: DUMP_PAGE, need: 'sounds.', more: 'It comes up with 2 and 2. With 1 and 1 one pair of cables does everything. Leave the MPC60 on that page while sounds are read or sent.' },
    { name: 'Incoming notes play drums', value: 'ON', where: outPage, need: 'changing the mixer and playing drums.' },
    { name: 'Midi drum data sent out', value: 'NOTES/MIX/TUNE', where: outPage, need: 'reading the mixer.', more: 'It leaves by MIDI OUT 1.' },
    { name: 'Stereo Mix, Echo Mix', value: 'SEQUENCE', where: mixPage, need: 'changing volume, pan and echo volume.' },
    { name: 'Minimum change', value: '5 or less', where: 'MIDI, 1: Midi input filter, for MIXER VOLUME, MIXER PAN, ECHO VOLUME', need: 'changing the mixer. It comes up as 5.' },
    { name: 'Midi in, Out', value: 'the sockets in use', where: M.PAGE, need: 'the ME-35T settings.', more: 'They come up as 2 and 2.' },
  ],
  recognise: (b) => isMix(b) || M.isSet(b) || isOurs(S.headerOf(b)),
  isOwn: (b) => isMix(b) || M.isSet(b) || M.isAsk(b) || S.kindOf(b) !== null, isRequest: (b) => S.kindOf(b) === ASK,
  answer, describe, simulate: simulator, libraryItems,
  // a stored sound goes to its drum: the drum is picked first; every part waits for the unit's word
  rewriteOnSend: (b) => { const h = S.headerOf(b); return h && isOurs(h) ? [S.askMsg(h.n), b] : isMix(b) ? mixOut(...mixAt(b)) : null; },
  awaitOnSend(b) {
    M.cur.offer = null; if (M.isSet(b)) return M.awaitSet(b);
    const k = S.kindOf(b); cur.last = 0;
    if (k === ASK) { cur.picking = true; cur.sending = false; return { answer: (r) => S.kindOf(r) === HEADER, ok: () => true, timeout: 5000 }; }
    if (k === HEADER) { cur.words = S.headerOf(b).length; cur.left = packsOf(cur.words); }
    if (k === DATA && --cur.left === 0) cur.last = cur.words;
    if (k !== HEADER && k !== DATA) { cur.picking = false; return null; }
    cur.picking = false; return { answer: isAnswer, ok: (r) => S.kindOf(r) === ACK, timeout: k === HEADER ? 15000 : 4000 };
  },
  sendQuestion(l) {
    const n = l.map(S.headerOf).filter(Boolean), me = l.filter(M.isSet).length, text = [];
    if (n.length) text.push(`Replaces ${n.length === 1 ? SOUND_NAMES[n[0].n] : `${n.length} sounds`} in the MPC60, about ${takes(n.reduce((a, h) => a + h.length, 0))}. Open ${DUMP_PAGE} on it first.`);
    if (me) text.push(M.question(me)); return text.length ? { title: n.length ? 'Send sounds' : 'Send ME-35T settings', text: text.join(' ') } : null;
  },
  completeDumpTitle: `Reads all 34 sounds with the MPC60 on ${DUMP_PAGE}, about 1.5 minutes for each second of sound, then the mixer: ${MIX_STEPS} when that step comes; last the ME-35T settings, if wanted`,
  fullDump: [...SOUND_NAMES.map((_, n) => soundStep(n)),
    { label: `Mixer: ${MIX_STEPS} on the MPC60 now`, entry: 'Mixer', separate: true, bytes: () => [], accept: isMix, expect: 128, timeout: 120000, seconds: 10, silentOk: true }, ...M.dumpSteps],
  /** Its headers all say sound 0, and peaks are torn: keep each sound as it can go back. */
  afterFullDump: ({ results }) => { for (const r of results) if (r.step?.index !== undefined && r.messages?.length) { const s = S.soundsIn(r.messages)[0]; if (s) { r.messages = S.dumpMsgs(S.roomFor(S.toFloats(s.data)), r.step.index); r.count = r.messages.length; } } },
  panelDump: { text: `${MIX_STEPS} (the mixer)`, quiet: 2000, expect: 128 },
  objects: [mixer, sound, ...M.objects],
  midiNotes: ['Notes play the drums (as it comes: 36 BASS, 38 SNR1, 42 HIHT, 60-75 DR01-DR16), on any channel. Controller 20 sets the hi-hat decay.', 'Sequences and songs are not sent over MIDI: save them to its disk.'],
  _test: { cur, readSound, sendSound, readMixer, simulator },
};
