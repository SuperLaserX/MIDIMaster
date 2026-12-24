// Akai MPC3000 (1994): sampling drum machine and sequencer, 32 voices, V53. Read from its own OS 3.08, 3.11 and 3.12 and checked
// by running them (tools/akai/mpc3000_machine.mjs, check_mpc3000.mjs; docs/devices/akai-mpc3000.md).
//
//   F0 47 ch 44 45 tt pp vv F7     mixer: tt 1 stereo volume, 2 pan, 3 volume of the individual output / effect, of pad pp
//                                  (0-63: A01-D16; the note that pad plays is what changes), 0-100
//     It hears any ch and stores the value in the program in use ("Mixer source select": or in the sequence, or its master
//     mixer). It never sends its mixer, but a sequence with recorded mix changes sends them while it plays (ch: the track's).
//   Sample Dump Standard           sounds, OS 3.11 and later, while its dump page is open
//   notes 35-98, controller 7, program changes 1-24
//
// What its code does and the editor allows for:
//   - values above 100 are kept as they come: the editor stops at 100
//   - on the dump page it hears no mixer messages
//   - each part of a dump is answered with WAIT, then ACK, or NAK when its sum is wrong; a part sent before that is spoilt
//   - it keeps 14 of the 16 bits, plays all at 44.1 kHz whatever the header says, and keeps no loop
//   - after a sound it shows "Sound is received" and answers nothing until <Done> is pressed
//   - it says 12 bits and 40 kHz of the sounds it sends; they are 14 bits at 44.1 kHz
//   - it counts its sounds from 0 in the order of their names; for a number it does not have it sends an empty header
//   - of a stereo sound one side goes out: the one its page shows (L/R)
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, parseAiff, writeWav, resampleLinear } from '../../core/wav.js';
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { openImage, findFiles, IMAGE_FILE } from '../../core/disk/image.js';
import { hashBytes, clamp, tidy } from './translate-helpers.js';
import { sleep, waveCard, wireMs } from './akai-sampler-common.js';
import { HEADER, DATA, ASK, WAIT, CANCEL, NAK, ACK, kindOf, goodPacket, askMsg, answerMsg, headerOf, packsOf } from './akai-mpc2k-common.js';
import { isSnd as isSnd2k, sndInfo as info2k, sndWords as words2k } from './akai-mpc2k-files.js';
import * as F from './akai-mpc3000-files.js';
import * as P from './akai-mpc3000-params.js';

const ID = 'akai-mpc3000', MODEL = 'MPC3000', PADS = 64, PERIOD = 22676, OUT_PERIOD = 25000, PACK = 60, ANY = 0x7f;
const DUMP_PAGE = 'PROGRAM/SOUNDS, then 9', FILTER_PAGE = 'MIDI, then 3 (MIDI input filter)', MIX_PAGE = 'MIXER/EFFECTS, then 4';
const three = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], periodOf = (b) => b[7] | (b[8] << 7) | (b[9] << 14);
const xor = (b) => { let x = 0; for (let i = 1; i < 125; i++) x ^= b[i]; return x & 127; };
const cur = { note: 2, n: 0, names: [''], sounds: new Map(), d: null, sending: false, ended: false, others: 0 };

// ------------------------------------------------------------------ the mixer
const VOL = 0, PAN = PADS, IVOL = 2 * PADS, VOLUME = 3 * PADS, PROG = VOLUME + 1, MIXER = PROG + 1, top = (v) => clamp(v, 0, 100);
const initMixer = () => { const d = new Uint8Array(MIXER); d.fill(100, VOL, PAN).fill(50, PAN, IVOL); d[VOLUME] = 127; return d; };
export const isMix = (b) => b?.length === 9 && b[0] === 0xf0 && b[1] === 0x47 && b[3] === 0x44 && (b[4] === 0x45 || b[4] === 0x46) && b[5] >= 1 && b[5] <= 3 && b[6] < PADS && b[8] === 0xf7;
export const mixMsg = (type, pad, v) => Uint8Array.of(0xf0, 0x47, 0, 0x44, 0x45, type, pad, top(v), 0xf7);
const mixerMsgs = (d) => Array.from({ length: VOLUME }, (_, i) => mixMsg(Math.floor(i / PADS) + 1, i % PADS, d[i]));
export function mixerOf(msgs, from = null) { const l = msgs.filter(isMix); if (!l.length) return null; const d = Uint8Array.from(from ?? initMixer()); for (const b of l) d[(b[5] - 1) * PADS + b[6]] = top(b[7]); return d; }
const KINDS = [['vol', VOL, 'Volume', 'Volume in the stereo mix', {}], ['pan', PAN, 'Pan', 'Place in the stereo mix', P.pan], ['ivol', IVOL, 'Indiv volume', 'Volume at its individual output, or into the delays', {}]];
const mixParams = KINDS.flatMap(([key, at, label, help, o]) => P.PAD_NAMES.map((n, i) => ({ section: 'mix', group: label, key: `${key}${i}`, label: n, offset: at + i, size: 1, min: 0, max: 100, help: `${n}: ${help}`, ...o })));
const mixKeys = new Map(mixParams.map((p) => [p.key, p]));

// ------------------------------------------------------------------ sample dump
/** One side of a sound as messages: 14 bits, all that the unit keeps. */
export function dumpMsgs(d, { side = 0, n = 0 } = {}) {
  const w = F.sndWords(d)[side] ?? F.sndWords(d)[0], out = [Uint8Array.from([0xf0, 0x7e, ANY, HEADER, n & 127, (n >> 7) & 127, 14, ...three(PERIOD), ...three(w.length), ...three(0), ...three(Math.max(0, w.length - 1)), 0x7f, 0xf7])];
  for (let o = 0, k = 0; o < w.length; o += PACK, k++) {
    const m = new Uint8Array(127); m.set([0xf0, 0x7e, ANY, DATA, k & 127]); m[126] = 0xf7;
    for (let j = 0; j < PACK; j++) { const v = ((w[o + j] ?? 0) >> 2) + 8192; m[5 + 2 * j] = v >> 7; m[6 + 2 * j] = v & 127; }
    m[125] = xor(m); out.push(m);
  }
  return out;
}
/** Header and packets -> a sound, or null when a part is missing. */
export function soundOf(h, packets, name) {
  const per = Math.ceil(h.bits / 7), each = Math.floor(120 / per), w = new Int16Array(h.length); if (!h.length || packets.length < packsOf(h)) return null;
  for (let p = 0, at = 0; at < h.length; p++) { const b = packets[p]; if (kindOf(b) !== DATA || b[4] !== (p & 127)) return null; for (let i = 0; i < each && at < h.length; i++) { let v = 0; for (let k = 0; k < 3; k++) v = v * 128 + (k < per ? b[5 + per * i + k] : 0); w[at++] = (v >> 5) - 32768; } }
  return F.makeSnd(name, [w]);
}
const nameOf = (n) => `SOUND ${String(n).padStart(3, '0')}`;
/** Every whole sound in a list of messages: [{ h, msgs, data }]. */
export function soundsIn(msgs) {
  const out = [];
  for (let i = 0; i < msgs.length; i++) {
    const h = headerOf(msgs[i]); if (!h?.length) continue; const own = [msgs[i]], need = packsOf(h); let j = i + 1;
    while (j < msgs.length && own.length <= need && !headerOf(msgs[j])) { if (kindOf(msgs[j]) === DATA && msgs[j][4] === ((own.length - 1) & 127)) own.push(msgs[j]); j++; }
    const data = soundOf(h, own.slice(1), nameOf(h.n)); i = j - 1; if (data) out.push({ h, msgs: own, data });
  }
  return out;
}
/** A header of this unit (12 bits, 40 kHz) or of this editor (14 bits, 44.1 kHz). The MPC60 writes the first one too. */
const isOurs = (b) => kindOf(b) === HEADER && ((b[6] === 12 && periodOf(b) === OUT_PERIOD) || (b[6] === 14 && periodOf(b) === PERIOD));
const isAnswer = (b) => [WAIT, CANCEL, NAK, ACK].includes(kindOf(b));
const NO_ANSWER = `The MPC3000 does not answer. Press ${DUMP_PAGE} on it and leave that page open (OS 3.11 or later). After a sound it got it waits for <Done>.`;
const busy = async (api, f) => { try { return await f(); } finally { api.g.setBusy?.(0); cur.sending = false; } };
const keep = (d) => { const n = F.sndInfo(d).name; if (n) { P.see(cur, n); cur.sounds.set(n.toLowerCase(), Uint8Array.from(d)); } return d; };
/** Its parts are answered at once, whoever asked for them; an empty header too, or it waits two seconds and hears nothing. */
function answer(raw) { const k = kindOf(raw); if (cur.sending) return null; if (k === HEADER) return answerMsg(ACK, 0, raw[2]); return k === DATA ? answerMsg(goodPacket(raw) ? ACK : NAK, raw[4], raw[2]) : null; }
/** Sound n of the unit; null when it has none there. */
async function readSound(api, n) {
  const g = api.g, tr = g.transport; if (!tr?.on) throw new Error('No MIDI input is open.'); let h = null, off = null, timer = null; const got = [];
  const r = await new Promise((resolve, reject) => {
    const arm = (ms) => { clearTimeout(timer); timer = setTimeout(() => resolve(null), ms); };
    off = tr.on('sysex', (raw) => {
      const k = kindOf(raw);
      if (k === HEADER && !h) { h = headerOf(raw); if (!h.length) return resolve('empty'); arm(4000); } else if (k === DATA && h && goodPacket(raw) && raw[4] === (got.length & 127)) { got.push(Uint8Array.from(raw)); if (got.length === packsOf(h)) return resolve('whole'); if (!(got.length % 16)) g.setBusy?.(1, `Reading the sound: ${Math.floor((100 * got.length) / packsOf(h))}%`); arm(4000); } else if (k === CANCEL) resolve('stopped');
    });
    arm(3000); Promise.resolve(g.client.send(askMsg(n))).catch(reject);
  }).finally(() => { clearTimeout(timer); off?.(); });
  if (r === 'whole') return soundOf(h, got, nameOf(n)); if (r === 'empty') return null; throw new Error(h ? 'The MPC3000 did not send the whole sound. Read it again.' : NO_ANSWER);
}
/** Send a message and wait for ACK, NAK or CANCEL; a WAIT gives it more time. */
function word(api, bytes, ms) {
  const tr = api.g.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  return new Promise((resolve, reject) => {
    let timer = null; const arm = (t) => { clearTimeout(timer); timer = setTimeout(() => end(resolve, null), t); };
    const off = tr.on('sysex', (raw) => { if (!isAnswer(raw)) return; if (kindOf(raw) === WAIT) arm(20000); else end(resolve, kindOf(raw)); }), end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
    arm(wireMs(bytes.length) + ms); Promise.resolve(api.g.client.send(bytes)).catch((e) => end(reject, e));
  });
}
async function sendSide(api, d, side, title) {
  const msgs = dumpMsgs(d, { side }), g = api.g; cur.sending = true;
  for (let i = 0; i < msgs.length; i++) {
    let k = null; for (let go = 0; go < 4; go++) { k = await word(api, msgs[i], 4000); if (k !== NAK) break; }
    if (k === CANCEL) throw new Error(i ? 'The MPC3000 stopped the transfer.' : 'The MPC3000 has no room for this sound.');
    if (k !== ACK) { await g.client.send(answerMsg(CANCEL)); throw new Error(i ? 'The MPC3000 stopped answering. Send the sound again.' : NO_ANSWER); }
    if (!(i % 16)) g.setBusy?.(1, `${title}: ${Math.floor((100 * i) / msgs.length)}%`);
  }
  cur.sending = false; await sleep(400);
}

// ------------------------------------------------------------------ sounds
const I = (d) => F.sndInfo(d), secs = (n) => `${(n / F.RATE).toFixed(2)} s`, plus = (v) => (v > 0 ? `+${v}` : String(v)), num = { input: 'number', generator: false };
const takes = (words) => { const s = Math.ceil((words / PACK) * 0.104); return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`; };
const initSound = () => F.makeSnd('NEW SOUND', [new Int16Array(F.MIN_WORDS)]), LONGEST = 0x1fffff;
const fact = (key, label, get, help) => ({ key, label, help, group: 'Sound', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, get(d)]] }), generator: false });
const point = (key, label, at, other, help) => ({ key, label, group: 'Points', offset: at, size: 4, min: 0, max: LONGEST, ...num, relayout: true, help, get: (d) => I(d)[key], set: (d, v) => { const x = clamp(v, 0, I(d).length); F.put32(d, at, x); if (key === 'start' ? I(d).end < x : I(d).start > x) F.put32(d, other, x); }, dynamic: (d) => ({ max: I(d).length }) });
const soundParams = [
  fact('len', 'Length', (d) => `${secs(I(d).length)} (${P.placeText(I(d).length)})`, 'Seconds, milliseconds and samples, as the unit writes it'), fact('kind', 'Channels', (d) => (I(d).stereo ? 'Stereo' : 'Mono'), 'Over MIDI a stereo sound goes as two mono sounds'), fact('time', 'Send time', (d) => takes(I(d).length * (I(d).stereo ? 2 : 1)), 'Over MIDI, either way'),
  { key: 'level', label: 'Vol%', group: 'Play', offset: F.S.level, size: 1, min: 0, max: 200, help: 'Its volume, 100 as recorded. Kept in a .SND file only' }, { key: 'tune', label: 'Tune', group: 'Play', offset: F.S.tune, size: 1, min: -120, max: 120, bipolar: true, format: plus, get: (d) => I(d).tune, set: (d, v) => { d[F.S.tune] = v & 255; }, help: 'Tenths of a semitone. Kept in a .SND file only' },
  point('start', 'Soft st', F.S.start, F.S.end, 'First sample played. Kept in a .SND file only'), point('end', 'Soft end', F.S.end, F.S.start, 'Last sample played. Kept in a .SND file only'), { ...fact('range', 'On the unit', (d) => `${P.placeText(I(d).start)} to ${P.placeText(I(d).end)}`, 'Start and end as its Edit Sound page shows them'), group: 'Points' },
];
const wave = (d) => { const i = I(d), w = F.sndWords(d)[0], o = new Uint8Array(2 * w.length); w.forEach((v, k) => { const x = (v >> 4) + 2048; o[2 * k] = (x & 31) << 2; o[2 * k + 1] = x >> 5; }); return waveCard(o, w.length, [[i.start, 'Start'], [i.end, 'End']]); };
const to16 = (c, rate) => Int16Array.from(rate === F.RATE ? c : resampleLinear(c, rate, F.RATE), (x) => clamp(Math.round(x * 32768), -32768, 32767));
/** A .SND of this unit, or one of the MPC2000 / MPC2000XL at 44.1 kHz and without its loop; else null. */
export function readSnd(b) {
  if (F.isSnd(b)) return b.slice(0); if (!isSnd2k(b)) return null; const i = info2k(b), k = F.RATE / i.rate; if (!i.length || !i.rate) return null;
  return F.makeSnd(i.name, words2k(b).map((w) => (i.rate === F.RATE ? w : to16(Float32Array.from(w, (x) => x / 32768), i.rate))), { level: i.level, tune: i.tune, start: Math.round(i.start * k), end: Math.max(0, Math.round(i.end * k) - 1) });
}
async function wavIn(api) {
  const [file] = await pickFiles('.wav,.aif,.aiff,.snd,audio/wav'); if (!file) return; const buf = await file.arrayBuffer(); let d, note = '';
  if (/\.snd$/i.test(file.name)) { d = readSnd(new Uint8Array(buf)); if (!d) throw new Error(`${file.name} is not a sound of an MPC3000 or MPC2000.`); } else {
    const w = /\.aiff?$/i.test(file.name) ? parseAiff(buf) : parseWav(buf), sides = w.channels.slice(0, 2).map((c) => to16(c, w.sampleRate)); if (!sides[0]?.length) throw new Error('The file is empty.');
    d = F.makeSnd(file.name.replace(/\.[^.]*$/, '').slice(0, F.NAME), sides); if (w.sampleRate !== F.RATE) note = ' at 44.1 kHz'; if (w.loop) note += ', without its loop: the MPC3000 has none';
  }
  api.setData(keep(d)); api.refresh?.(); api.toast(`Opened${note}. Send sound puts it into the MPC3000.`, 'good', 5000);
}
const wavOut = (api) => { const d = Uint8Array.from(api.data); downloadBlob(writeWav(F.sndWords(d), F.RATE), `${safeFileName(I(d).name || 'sound')}.wav`, 'audio/wav'); };
const sndOut = (api) => { const d = keep(Uint8Array.from(api.data)); F.putText(d, F.S.name, F.unitName(I(d).name)); downloadBlob(d, `${safeFileName(F.diskName(I(d).name))}.SND`, 'application/octet-stream'); };
async function sendSound(api) {
  const d = Uint8Array.from(api.data), i = I(d); if (i.length > LONGEST) throw new Error('This sound is too long for MIDI. Use a .SND file.');
  let side = 0; if (i.stereo) { const r = await api.form('Send sound', [{ key: 's', label: 'Side', type: 'select', value: '0', options: [{ value: '0', label: 'Left' }, { value: '1', label: 'Right' }] }], 'Send', `Adds one side as a new sound, about ${takes(i.length)}. The MPC3000 has to show its dump page (${DUMP_PAGE}).`); if (!r) return; side = Number(r.s); } else if (!(await api.confirm('Send sound', `Adds it as a new sound, about ${takes(i.length)}. The MPC3000 has to show its dump page (${DUMP_PAGE}).`, 'Send'))) return;
  await busy(api, () => sendSide(api, d, side, 'Sending the sound')); api.toast('Sent. On the MPC3000: type a name if you like, then press <Done>. It takes the next sound after that.', 'good', 9000);
}
const sound = {
  key: 'sound', page: 'Sounds', icon: '∿', label: 'Sound', init: initSound, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 4, params: soundParams, name: (d) => I(d).name,
  nameField: { length: F.NAME, help: 'Up to 16 characters. In files "_" stands for a space. The MPC3000 names the sounds it gets over MIDI itself (sound000)', get: (d) => I(d).name, set: (d, t) => F.putText(Uint8Array.from(d), F.S.name, t) },
  target: { label: 'Number', title: 'The MPC3000 counts its sounds from 0, in the order of their names', options: () => Array.from({ length: F.SOUNDS }, (_, n) => [n, `Sound ${n}`]), value: () => cur.n, set: (v) => { cur.n = Number(v); } },
  fetch: (api) => busy(api, async () => { const d = await readSound(api, cur.n); if (!d) throw new Error(`The MPC3000 has no sound ${cur.n}.`); return keep(d); }),
  groupInfo: { Sound: { wide: true, envelope: false, draw: ({ data }) => wave(data) } },
  note: `Over MIDI only while the MPC3000 shows its dump page: ${DUMP_PAGE}. That page came with OS 3.11; before it, use .SND files.`,
  actions: [{ label: 'Send sound', title: 'Add this sound to the MPC3000', run: sendSound }, { label: 'Open file', title: 'A WAV or AIFF file, or a .SND file of an MPC3000 or MPC2000', run: wavIn }, { label: 'Save as WAV', title: 'As a WAV file', run: wavOut }, { label: 'Save as .SND', title: 'For a disk of the unit, with volume, tune, start and end', run: sndOut }],
  toSyx: (d) => dumpMsgs(d), fromSyx: (l) => soundsIn(l)[0]?.data ?? null,
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: I(d).name, extra: { family: `${ID}-sound`, model: ID, sound: toBase64(d), match: hashBytes(d.subarray(F.SND)) } }),
  fromCommon: (c, from) => {
    const r = emptyReport(), x = c?.extra; if (x?.family === `${ID}-sound` && x.sound) { r.mapped.push('the whole sound'); return { data: fromBase64(x.sound), report: r }; }
    const d = x?.family === 'akai-mpc2k-sound' && x.sound ? readSnd(fromBase64(x.sound)) : null; if (d) { r.mapped.push('the sound, its volume, tuning, start and end'); r.dropped.push('its loop: the MPC3000 has none'); return { data: d, report: r }; }
    r.dropped.push('samples of another model (they do not translate): use a WAV file'); return { data: Uint8Array.from(from?.length > F.SND ? from : initSound()), report: r };
  },
};

// ------------------------------------------------------------------ programs
const initProgram = () => P.newProgram(), params = P.programParams(cur), byKey = new Map(params.map((p) => [p.key, p])), seen = (d) => { cur.d = d; return d; }, pgmName = (d) => F.textAt(d, 0) || 'PROGRAM', PGM_FILE = /\.(pgm|aps|snd)$/i;
/** What is in the files chosen: { programs: [data], sounds: how many, wrong: [names] }. */
async function readFiles(files) {
  const programs = [], wrong = []; let sounds = 0;
  const take = (name, b) => { if (/\.snd$/i.test(name)) { const d = readSnd(b); if (d) { keep(d); sounds++; } else wrong.push(name); return; } const l = /\.aps$/i.test(name) ? F.readAps(b) : F.isPgm(b) ? [F.readPgm(b)] : null; if (l?.length) programs.push(...l); else wrong.push(name); };
  for (const f of files) { if (IMAGE_FILE.test(f.name)) { const { volume } = await openImage(f, { name: f.name }); for (const x of await findFiles(volume, PGM_FILE)) { const src = volume.fileSource(x.entry); take(x.entry.name, new Uint8Array(await src.read(0, src.size))); } } else take(f.name, new Uint8Array(await f.arrayBuffer())); }
  return { programs, sounds, wrong };
}
async function openFiles(api) {
  const files = await pickFiles('.pgm,.aps,.snd,.img,.ima,.hda,.iso', true); if (!files?.length) return; const { programs, sounds, wrong } = await readFiles(files); let at = 0;
  if (programs.length > 1) { const r = await api.form('Open program', [{ key: 'p', label: 'Program', type: 'select', value: '0', options: programs.map((d, i) => ({ value: String(i), label: `${i + 1} ${pgmName(d)}` })) }], 'Open', `${programs.length} programs found.`); if (!r) return; at = Number(r.p); }
  if (programs[at]) { for (const d of programs) P.listed3(cur, d); api.setData(programs[at]); } api.refresh?.();
  if (!programs.length && !sounds) throw new Error(wrong.length ? `Not a file of an MPC3000: ${wrong.slice(0, 3).join(', ')}` : 'No .PGM, .APS or .SND files there.');
  api.toast(`${programs.length ? `${pgmName(programs[at])} opened` : 'No program'}, ${sounds} sound${sounds === 1 ? '' : 's'} at hand${wrong.length ? `; not read: ${wrong.length}` : ''}.`, wrong.length ? 'warn' : 'good', 6000);
}
const held = (n) => cur.sounds.get(n.toLowerCase()), pgmFile = (d) => F.writePgm(d, (n) => { const s = held(n); return s ? I(s).length : 0; });
const pgmOut = (api) => { const d = Uint8Array.from(api.data), n = F.diskName(pgmName(d)); downloadBlob(pgmFile(d), `${safeFileName(n)}.PGM`, 'application/octet-stream'); if (n.length > 8) api.toast('Names over 8 characters are safest in a floppy image: a PC shortens them on a disk.', 'info', 7000); };
/** The disk's files: the program, then each of its sounds that is at hand. */
function diskOf(d) {
  const l = F.soundsOf(d), files = [{ name: pgmName(d), ext: 'PGM', bytes: pgmFile(d) }]; for (const n of l) { const b = held(n); if (b) files.push({ name: n, ext: 'SND', bytes: F.putText(Uint8Array.from(b), F.S.name, F.unitName(n)) }); }
  return { files, missing: l.filter((n) => !held(n)) };
}
async function diskOut(api) {
  const d = Uint8Array.from(api.data), { files, missing } = diskOf(d); let img; try { img = F.floppy(files); } catch { throw new Error('The program and its sounds do not fit on one 1.44 MB floppy. Save them as single files.'); }
  if (missing.length && !(await api.confirm('Save floppy image', `Not at hand here: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ` and ${missing.length - 6} more` : ''}. The MPC3000 asks for them when it loads the program.`, 'Save'))) return;
  downloadBlob(img, `${safeFileName(pgmName(d))}.img`, 'application/octet-stream'); api.toast(`${files.length} file${files.length === 1 ? '' : 's'} on the image, for a floppy or a floppy emulator.`, 'good', 5000);
}
async function addName(api) { const r = await api.form('Add sound name', [{ key: 'n', label: 'Name', type: 'text', value: '' }], 'Add', 'A sound in the memory of the MPC3000 or on its disk, by its name there (up to 16 characters).'); const n = String(r?.n ?? '').replace(/[^ -~]/g, '').slice(0, F.NAME).trim(); if (!n) return; const d = Uint8Array.from(api.data); P.see(cur, n); F.putText(d, F.soundAt(cur.note), n); api.setData(d); api.refresh?.(); }
const put = (api, b) => { const c = api.g.client; return c.sendNow ? c.sendNow(Uint8Array.from(b)) : c.send(Uint8Array.from(b)); };
const hit = (api, n) => { if (!api.g.connected) return; put(api, [0x90, n, 110]); setTimeout(() => put(api, [0x80, n, 0]), 400); };
/** The notes, first those of the pads in their order. */
const order = () => { const d = cur.d ?? initProgram(), done = new Set(), l = []; for (let i = 0; i < PADS; i++) { const n = d[F.PADS_AT + i] - F.FIRST; if (n >= 0 && n < 64 && !done.has(n)) { done.add(n); l.push(n); } } for (let n = 0; n < 64; n++) if (!done.has(n)) l.push(n); return l; };
/** The mix of this program, pad by pad, to the program in use. */
async function sendMix(api) {
  const d = Uint8Array.from(api.data), msgs = []; if (!api.g.connected) throw new Error('Choose the MIDI output on the Connect page first.');
  if (!(await api.confirm('Send mix', 'Sets volume, pan and indiv volume of the 64 pads in the program the MPC3000 has in use.', 'Send'))) return;
  for (let i = 0; i < PADS; i++) { const n = d[F.PADS_AT + i] - F.FIRST; if (n >= 0 && n < 64) for (let t = 0; t < 3; t++) msgs.push(mixMsg(t + 1, i, d[F.MIX_AT + 4 * n + t])); }
  for (const m of msgs) await api.g.client.send(m); api.toast('Mix sent.', 'good', 3000);
}
const kitSounds = Array.from({ length: 64 }, (_, i) => ({ ...byKey.get(`sound_${F.FIRST + i}`), dynamic: (d) => ({ options: P.listed3(cur, d).map((n, k) => [k, n || 'OFF']) }) }));
const program = {
  key: 'program', page: 'Programs', icon: '▦', label: 'Program', size: F.PROGRAM, init: initProgram, notLive: true, generator: false, params, name: pgmName,
  nameField: { length: F.NAME, help: 'Up to 16 characters. The MPC3000 shows the name of the file: capitals, "_" for a space', get: (d) => F.textAt(seen(d), 0), set: (d, t) => F.putText(Uint8Array.from(d), 0, t) },
  target: { label: 'Pad', title: 'The pad edited on the Pad tab', options: () => order().map((n) => [n, `${P.labelOf(cur.d ?? initProgram(), n)} (${F.FIRST + n})`]), value: () => cur.note, set: (v) => { cur.note = Number(v); } },
  sections: [{ key: 'note', label: 'Pad' }, { key: 'mixer', label: 'Mixer' }, { key: 'pads', label: 'Pad notes' }, { key: 'slider', label: 'Slider' }, { key: 'effects', label: 'Effects' }],
  kit: {
    section: 'mixer', label: 'Mixer', keepOrder: true, octave: 0, channel: () => 0, playTitle: 'Click a name to play its note. It sounds with the program the MPC3000 has in use',
    maps: (d) => { const l = (seen(d), order()); return [{ key: 'm', label: 'Pads', kit: { label: pgmName(d), notes: l.map((n) => ({ note: F.FIRST + n, label: P.labelOf(d, n) })) } }]; },
    columns: [['sound', 'Sound'], ['vol', 'Volume'], ['pan', 'Pan'], ['ivol', 'Indiv volume'], ['out', 'Output select'], ['follow', 'Follow ster vol']].map(([key, label]) => ({ key, label })),
    param: (_m, key, note) => (key === 'sound' ? kitSounds[note - F.FIRST] : byKey.get(`${key}_${note}`)) ?? null,
  },
  groupInfo: { Envelope: { envelope: false }, 'Filter envelope': { envelope: false }, ...Object.fromEntries('ABCD'.split('').map((b) => [`Bank ${b}`, { envelope: false }])) },
  note: 'Programs go by disk: open a .PGM, .APS or floppy image, save it again when done. Only the mix also goes over MIDI: Send mix.',
  actions: [{ label: 'Open file', title: '.PGM, .APS and .SND files, or a disk image; several at once', run: openFiles }, { label: 'Save .PGM', title: 'The program alone', run: pgmOut }, { label: 'Save floppy image', title: 'The program and its sounds, 1.44 MB', run: diskOut }, { label: 'Send mix', title: 'Volume, pan and indiv volume of all pads, to the program in use', run: sendMix }, { label: 'Add sound name', title: 'Give this pad a sound that is not opened here', run: addName }, { label: 'Play', title: 'Play this pad\'s note on the MPC3000, with the program in use there', run: (api) => hit(api, F.FIRST + cur.note) }],
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'rhythm', name: pgmName(d), notes: Array.from({ length: 64 }, (_, i) => i).filter((i) => F.soundName(d, i)).map((i) => { const m = F.MIX_AT + 4 * i, a = F.NOTE_AT + 24 * i + 9, t = ((d[a] | (d[a + 1] << 8)) << 16) >> 16; return { note: F.FIRST + i, label: F.soundName(d, i), name: F.soundName(d, i), level: d[m] / 100, pan: clamp(d[m + 1] - 50, -50, 50) / 50, coarse: Math.trunc(t / 10), fine: (t % 10) * 10 }; }), extra: { family: `${ID}-program`, model: ID, program: toBase64(d), match: hashBytes(d) } }),
  fromCommon,
};
function fromCommon(c, from) {
  const r = emptyReport(); if (c?.extra?.family === `${ID}-program` && c.extra.program) { r.mapped.push('the whole program'); return { data: fromBase64(c.extra.program), report: r }; }
  const d = from?.length === F.PROGRAM ? Uint8Array.from(from) : initProgram(); if (c?.name) F.putText(d, 0, String(c.name).replace(/[^ -~]/g, ' ').slice(0, F.NAME)); let n = 0, lost = 0;
  for (const x of c?.notes ?? []) { const i = x?.note - F.FIRST; if (!(i >= 0 && i < 64)) { lost++; continue; } n++; const m = F.MIX_AT + 4 * i, a = F.NOTE_AT + 24 * i + 9; const nm = String(x.name ?? x.label ?? '').replace(/[^ -~]/g, ' ').slice(0, F.NAME).trim(); if (nm) F.putText(d, F.soundAt(i), nm); if (Number.isFinite(x.level)) d[m] = top(x.level * 100); if (Number.isFinite(x.pan)) d[m + 1] = top(50 + x.pan * 50); const t = clamp(10 * (x.coarse || 0) + (x.fine || 0) / 10, -240, 240); d[a] = t & 255; d[a + 1] = (t >> 8) & 255; }
  if (n) r.mapped.push(`sound names, volume, pan and tuning of ${n} notes`); if (lost) r.dropped.push(`${lost} notes outside 35-98`); r.dropped.push('the sounds themselves: load them from a disk under these names'); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the live page
const BANKS = 'ABCD'.split('').map((b, k) => ({ key: b, label: `Bank ${b}`, from: 16 * k }));
const mixer = {
  key: 'mixer', page: 'Mixer', icon: '▥', label: 'Live mixer', size: MIXER, init: initMixer, mainlib: false, generator: false, fetchOnOpen: false, name: () => 'MPC3000 mixer',
  params: [...mixParams, { section: 'main', group: 'Program in use', key: 'volume', label: 'MIDI volume', offset: VOLUME, size: 1, min: 0, max: 127, control: 'fader', help: 'Volume of all its sounds, controller 7' }, { section: 'main', group: 'Program in use', key: 'pc', label: 'Program', offset: PROG, size: 1, min: 0, max: 23, control: 'list', options: Array.from({ length: 24 }, (_, i) => [i, `Program ${i + 1}`]), help: 'The program in use, by its number' }],
  sections: [{ key: 'mix', label: 'Pads' }, { key: 'main', label: 'Volume, program' }],
  kit: {
    section: 'mix', label: 'Pads', keepOrder: true, octave: 0, channel: () => 0, playTitle: 'Click a name to play the note this pad has as the MPC3000 comes',
    maps: () => BANKS.map((b) => ({ key: b.key, label: b.label, kit: { label: b.label, notes: Array.from({ length: 16 }, (_, i) => ({ note: P.PADS0[b.from + i], label: P.PAD_NAMES[b.from + i] })) } })),
    columns: KINDS.map(([key, , label]) => ({ key, label })), param: (_m, key, note) => mixKeys.get(`${key}${P.PADS0.indexOf(note)}`) ?? null,
  },
  note: 'Changes are heard at once and stay in the program the MPC3000 has in use; the rest of a program travels in a file only (Programs). It cannot send its mix, so this page starts with the values of a new program. Pads count, not notes: a pad moves the note it plays. A sequence with recorded mix changes sends them while it plays, and this page follows. The dump page of the unit does not hear the mixer.',
  receive: (raw, d) => (isMix(raw) ? mixerOf([raw], d) : null),
  sendParam: (p, v, d) => [p.offset === VOLUME ? Uint8Array.of(0xb0, 7, d[VOLUME]) : p.offset === PROG ? Uint8Array.of(0xc0, d[PROG]) : mixMsg(Math.floor(p.offset / PADS) + 1, p.offset % PADS, d[p.offset])],
  sendAll: { label: 'Send', title: 'Volume, pan and indiv volume of all 64 pads, to the program in use', build: mixerMsgs },
  toSyx: mixerMsgs, fromSyx: (l) => mixerOf(l),
};

// ------------------------------------------------------------------ demo mode: answers as its OS does
function demoSounds() {
  const make = (name, n, fn) => F.makeSnd(name, [Int16Array.from({ length: n }, (_, i) => Math.round(32000 * fn(i / F.RATE, i)) & ~3)]), noise = (i) => (Math.sin(i * 12.9898) * 43758.5453) % 1;
  return [make('HAT', 3000, (t, i) => (noise(i) - noise(i - 1)) * Math.exp(-t * 80) * 0.5), make('KICK', 9000, (t) => Math.sin(2 * Math.PI * (50 * t + 1.2 * (1 - Math.exp(-t * 40)))) * Math.exp(-t * 14)), make('TONE', 4000, (t) => 0.7 * Math.sin(2 * Math.PI * 220 * t) * Math.exp(-t * 20))];
}
function simulator() {
  const st = { sounds: demoSounds(), mix: initMixer(), out: null, last: null, taking: null, done: false, notes: [], volume: 127, program: 0, room: 1000000, page: 'dump' };
  const say = (k, n = 0) => answerMsg(k, n, 0), next = () => { st.last = st.out?.shift() ?? null; if (!st.out?.length) st.out = null; return st.last ? [st.last] : []; };
  return { state: st, press() { st.done = false; }, handle(b) {
    if ((b[0] & 0xf0) === 0x90 && b[2]) { st.notes.push(b[1]); return []; } if ((b[0] & 0xf0) === 0xb0 && b[1] === 7) st.volume = b[2]; if ((b[0] & 0xf0) === 0xc0 && b[1] < 24) st.program = b[1]; if (isMix(b)) { st.mix[(b[5] - 1) * PADS + b[6]] = b[7]; return []; }
    const k = kindOf(b); if (!k || st.done) return [];
    if (k === ASK) { const n = b[4] | (b[5] << 7), s = st.sounds[n], m = s ? dumpMsgs(s, { n }) : [dumpMsgs(initSound(), { n })[0]], h = Uint8Array.from(m[0]); h[2] = 0; h.set([12, ...three(OUT_PERIOD), ...(s ? three(I(s).length) : [0, 0, 0]), 0, 0, 0, 0, 0, 0, 0], 6); st.out = s ? m.slice(1) : null; return [h]; }
    if (k === CANCEL) { st.out = st.taking = null; return []; } if (k === ACK) return st.out ? next() : []; if (k === NAK) return st.last ? [st.last] : [];
    if (k === HEADER) { const h = headerOf(b); if (h.length > st.room) return [say(WAIT), say(CANCEL)]; st.taking = { h, got: [] }; return [say(WAIT), say(ACK)]; }
    if (k === DATA && st.taking) { const t = st.taking; if (!goodPacket(b)) return [say(WAIT, b[4]), say(NAK, b[4])]; t.got.push(Uint8Array.from(b)); if (t.got.length === packsOf(t.h)) { const s = soundOf(t.h, t.got, `sound${String(st.sounds.length).padStart(3, '0')}`); if (s) { st.sounds.push(s); st.sounds.sort((x, y) => (I(x).name.toLowerCase() < I(y).name.toLowerCase() ? -1 : 1)); st.done = true; } st.taking = null; } return [say(WAIT, b[4]), say(ACK, b[4])]; }
    return [];
  } };
}

const soundStep = (n) => ({
  label: `Sound ${n}`, entry: 'Sounds', group: 'Sounds', index: n, separate: true, seconds: n ? 0.1 : 20, retry: 0, silentOk: true,
  bytes: () => { if (!n) cur.ended = false; cur.sending = false; return cur.ended ? [] : askMsg(n); }, get timeout() { return cur.ended ? 1 : 3000; },
  accept: (b) => { const h = headerOf(b); if (h && !h.length) { cur.ended = true; return false; } return h !== null || kindOf(b) === DATA; }, expect: (got) => { const h = headerOf(got[0]); return !!h && got.length > packsOf(h); },
});
export default {
  coverage: 'Live mixer of the 64 pads (volume, pan, individual / effect volume), MIDI volume and program choice; reads and sends its sounds (OS 3.11 or later), WAV files too; edits its programs (pads, mixer, delays) in .PGM and .APS files and floppy images. Sequences, songs and settings go by its disk only. Checked against its own OS 3.08, 3.11 and 3.12 running in an emulator, not yet on a real MPC3000.',
  sysex: { manufacturer: [0x47] }, deviceId: false, identity: false, sds: false, // it hears any channel byte, answers no identity request; the Sounds page has the sample dump
  minGap: 2, unitSetup: [
    { name: 'SYSTEM EXCLUSIVE', value: 'Pass event: YES', where: FILTER_PAGE, need: 'the live mixer.', more: 'Turn Event to SYSTEM EXCLUSIVE. It comes up as YES.' },
    { name: 'MIDI volume, Prog change', value: 'RECEIVE', where: FILTER_PAGE, need: 'MIDI volume and program choice. They come up like that.' },
    { name: 'Stereo mix, Indiv out / effect mix', value: 'PROGRAM', where: MIX_PAGE, need: 'the live mixer.', more: 'It comes up like that. With SEQUENCE or MASTER the values go to the mix of the sequence or to the master mix instead.' },
    { name: 'MIDI sample dump', value: 'open', where: DUMP_PAGE, need: 'sounds.', more: 'From OS 3.11 on. MIDI input and MIDI output there have to be the sockets in use; they come up as 2 and B. Leave the page open while sounds are read or sent.' },
  ],
  recognise: (b) => isOurs(b) || isMix(b), prefer: (l) => (l.some((b) => (isMix(b) && b[6] > 31) || (kindOf(b) === HEADER && isOurs(b) && (b[6] === 14 || b[4] > 0))) ? 2 : 1), // the MPC60 has 32 drums and calls every sound 0
  isOwn: (b) => isMix(b) || kindOf(b) !== null, isRequest: (b) => kindOf(b) === ASK, answer,
  describe: (b) => { const h = headerOf(b); return isMix(b) ? `MPC3000 mixer: ${P.PAD_NAMES[b[6]]} ${['', 'volume', 'pan', 'indiv volume'][b[5]]} ${b[5] === 2 ? P.panText(b[7]) : b[7]}` : h ? `MPC3000 sound, ${h.length.toLocaleString('en')} words` : kindOf(b) === ASK ? `MPC3000: ask for sound ${b[4] | (b[5] << 7)}` : null; },
  simulate: simulator,
  libraryItems: (msgs) => { const out = [], mix = msgs.filter(isMix); if (mix.length) out.push({ key: 'mixer', label: 'Mixer', name: mix.length < VOLUME ? `${mix.length} values` : '', object: 'mixer', data: mixerOf(mix), msgs: mix }); soundsIn(msgs).forEach((s, i) => out.push({ key: `s${i}`, label: 'Sound', name: I(s.data).name, object: 'sound', data: s.data, msgs: s.msgs })); return out; },
  /** One sound at a time: it wants <Done> after each. */
  tidySend: (l) => { const s = l.map((b, i) => (kindOf(b) === HEADER ? i : -1)).filter((i) => i >= 0); cur.others = Math.max(0, s.length - 1); return cur.others ? l.slice(0, s[1]) : l; },
  awaitOnSend(b) { const k = kindOf(b); cur.sending = k === HEADER || k === DATA; if (!cur.sending) return null; return { answer: (r) => isAnswer(r) && kindOf(r) !== WAIT, ok: (r) => { cur.sending = false; return kindOf(r) === ACK; }, timeout: 20000 }; },
  sendQuestion: (l) => { const h = l.map(headerOf).filter(Boolean); return h.length ? { title: 'Send sound', text: `Adds a sound to the MPC3000, about ${takes(h[0].length)}. Open its dump page first (${DUMP_PAGE}).${cur.others ? ` Only the first of ${cur.others + 1} sounds goes: the unit waits for <Done> after each.` : ''}` } : null; },
  completeDumpTitle: 'Reads every sound in the memory of the MPC3000, with its dump page open. Its mix cannot be read; programs and sequences go by disk',
  fullDump: Array.from({ length: F.SOUNDS }, (_, n) => soundStep(n)),
  objects: [mixer, program, sound],
  midiNotes: ['Notes 35-98 play the program in use, on any channel. Controller 7 sets its volume, program changes 1-24 choose it.', 'Programs, sequences, songs and settings are not sent over MIDI: save them to a disk.'],
  _test: { cur, readSound, sendSide, simulator, readFiles, diskOf, keep, byKey, initMixer, mixerMsgs },
};
