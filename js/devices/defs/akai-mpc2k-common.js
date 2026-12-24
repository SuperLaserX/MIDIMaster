// What the editors of the Akai MPC2000XL (akai-mpc2000xl.js) and MPC2000 (akai-mpc2000.js) share. Read from their own OS
// 1.20 and 1.72 and checked by running them (tools/akai/mpc2000_machine.mjs, check_mpc2000.mjs; docs/devices/akai-mpc2000xl.md).
//
// Over MIDI they take and send sounds (Sample Dump Standard, 16 bits, on their DUMP page only), and take notes, controller 7,
// program changes and MIDI Machine Control. Programs, sequences and settings have no messages: programs go by disk, as .PGM.
//
// What their code does and the editor allows for:
//   - the XL answers a dump header with WAIT and, a quarter of a second later, ACK. A part sent before that is lost
//   - the MPC2000 can lose the first part when it follows the ACK of the header at once
//   - they do not check a part's sum: a damaged part is taken as it is
//   - the loop end of a header becomes the end of the sound, loop or not: 0 there makes a sound that is not heard
//   - the MPC2000 moves the end of a looped sound to its last word: the words behind the loop are left out before sending
//   - the XL counts its sounds from 0, new ones last. The MPC2000 sends the sound chosen on its page, whatever number is asked for
//   - of a stereo sound one side goes out: the one its page shows (L, R)
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, parseAiff, writeWav, resampleLinear } from '../../core/wav.js';
import { rateFromPeriod } from '../../core/midi/sds.js';
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { openImage, findFiles, IMAGE_FILE } from '../../core/disk/image.js';
import { hashBytes, clamp, tidy } from './translate-helpers.js';
import { sleep, waveCard, wireMs } from './akai-sampler-common.js';
import * as F from './akai-mpc2k-files.js';
import * as P from './akai-mpc2k-params.js';

// ------------------------------------------------------------------ sample dump messages
export const HEADER = 1, DATA = 2, ASK = 3, WAIT = 0x7c, CANCEL = 0x7d, NAK = 0x7e, ACK = 0x7f, PACK = 40;
const READY = 30; // ms from the word on a header to the first part
const ANY = 0x7f, three = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], at21 = (b, o) => b[o] | (b[o + 1] << 7) | (b[o + 2] << 14);
export const kindOf = (b) => (b?.[0] === 0xf0 && b[1] === 0x7e && b[b.length - 1] === 0xf7 && ({ [HEADER]: 21, [DATA]: 127, [ASK]: 7, [WAIT]: 6, [CANCEL]: 6, [NAK]: 6, [ACK]: 6 }[b[3]] === b.length) ? b[3] : null);
const xor = (b) => { let x = 0; for (let i = 1; i < 125; i++) x ^= b[i]; return x & 127; };
export const goodPacket = (b) => kindOf(b) === DATA && xor(b) === b[125];
export const askMsg = (n) => Uint8Array.from([0xf0, 0x7e, ANY, ASK, n & 127, (n >> 7) & 127, 0xf7]);
export const answerMsg = (kind, n = 0, ch = ANY) => Uint8Array.from([0xf0, 0x7e, ch, kind, n & 127, 0xf7]);
export const headerOf = (b) => (kindOf(b) === HEADER ? { n: b[4] | (b[5] << 7), bits: b[6], rate: rateFromPeriod(at21(b, 7)), length: at21(b, 10), start: at21(b, 13), end: at21(b, 16), loop: b[19] !== 0x7f } : null);
export const packsOf = (h) => Math.ceil(h.length / Math.floor(120 / Math.ceil(h.bits / 7)));
/** One side of a sound as messages. cut: leave out what stands behind the end of a loop (MPC2000). */
export function dumpMsgs(snd, { side = 0, n = 0, cut = false } = {}) {
  const i = F.sndInfo(snd), all = F.sndWords(snd)[side] ?? F.sndWords(snd)[0], w = cut && i.loop ? all.subarray(0, i.end) : all;
  const out = [Uint8Array.from([0xf0, 0x7e, ANY, HEADER, n & 127, (n >> 7) & 127, 16, ...three(Math.round(1e9 / i.rate)), ...three(w.length), ...three(i.loop ? i.end - i.loopLength : 0), ...three(i.end), i.loop ? 0 : 0x7f, 0xf7])];
  for (let o = 0, k = 0; o < w.length; o += PACK, k++) {
    const m = new Uint8Array(127); m.set([0xf0, 0x7e, ANY, DATA, k & 127]); m[126] = 0xf7;
    for (let j = 0; j < PACK; j++) { const v = (w[o + j] ?? 0) + 32768; m[5 + 3 * j] = v >> 9; m[6 + 3 * j] = (v >> 2) & 127; m[7 + 3 * j] = (v & 3) << 5; }
    m[125] = xor(m); out.push(m);
  }
  return out;
}
/** Header and packets -> a sound, or null when a part is missing. */
export function soundOf(h, packets, name) {
  const per = Math.ceil(h.bits / 7), each = Math.floor(120 / per), w = new Int16Array(h.length); if (!h.length || packets.length < packsOf(h)) return null;
  for (let p = 0, at = 0; at < h.length; p++) { const b = packets[p]; if (kindOf(b) !== DATA || b[4] !== (p & 127)) return null; for (let i = 0; i < each && at < h.length; i++) { let v = 0; for (let k = 0; k < 3; k++) v = v * 128 + (k < per ? b[5 + per * i + k] : 0); w[at++] = (v >> 5) - 32768; } }
  const end = h.end > 0 && h.end <= h.length ? h.end : h.length, start = Math.min(h.start, end);
  const d = F.makeSnd(name, [w], h.rate, { loop: h.loop && end > start ? { start, end } : null, end }); if (!h.loop) F.setPoint(d, F.S.loop, end - start); return d;
}
/** Every whole sound in a list of messages: [{ h, msgs, data }]. */
export function soundsIn(msgs, nameOf = (h) => `SOUND ${String(h.n).padStart(3, '0')}`) {
  const out = [];
  for (let i = 0; i < msgs.length; i++) {
    const h = headerOf(msgs[i]); if (!h) continue; const own = [msgs[i]], need = packsOf(h); let j = i + 1;
    while (j < msgs.length && own.length <= need && !headerOf(msgs[j])) { if (kindOf(msgs[j]) === DATA && msgs[j][4] === ((own.length - 1) & 127)) own.push(msgs[j]); j++; }
    const data = soundOf(h, own.slice(1), nameOf(h, out.length)); i = j - 1; if (data) out.push({ h, msgs: own, data });
  }
  return out;
}

// ------------------------------------------------------------------ MIDI Machine Control: it hears "all devices" only
const mmc = (...b) => Uint8Array.from([0xf0, 0x7f, 0x7f, 6, ...b, 0xf7]);
const isMmc = (b) => b?.[0] === 0xf0 && b[1] === 0x7f && b[3] === 6;

const PGM_FILE = /\.(pgm|aps|snd)$/i, num = { input: 'number', generator: false }, plus = (v) => (v > 0 ? `+${v}` : String(v));
const secs = (n, rate) => `${(n / rate).toFixed(2)} s`, takes = (words) => { const s = Math.ceil((words / PACK) * 0.05); return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`; };
const isAnswer = (b) => [WAIT, CANCEL, NAK, ACK].includes(kindOf(b));

/** The editor of one model. M: { id, model, decay, numbered, end, os, dumpPage, idName, setup, sizes } */
export function makeEditor(M) {
  const { id, model } = M, cur = { note: 2, names: [''], sounds: new Map(), n: 0, g: null, d: null, sending: false, left: 0, ended: false, heard: 0, wait: 0 };
  const NO_ANSWER = `The ${model} does not answer. Open its DUMP page (${M.dumpPage}) and leave it there${M.numbered ? '' : ', with a sound chosen at "Snd"'}.`;
  const nameOf = (n) => (M.numbered ? `SOUND ${String(n).padStart(3, '0')}` : 'SOUND');
  const busy = async (api, f) => { try { return await f(); } finally { api.g.setBusy?.(0); cur.sending = false; } };
  const keep = (d) => { const n = F.sndInfo(d).name; if (n) { P.see(cur, n); cur.sounds.set(n.toLowerCase(), Uint8Array.from(d)); } return d; };

  /** Its parts are answered at once, whoever asked for them. The MPC2000 waits for the word on the header. */
  function answer(raw) { const k = kindOf(raw); if (cur.sending) return null; if (k === HEADER) { cur.wait = headerOf(raw).length; return answerMsg(ACK, 0, raw[2]); } return k === DATA ? answerMsg(goodPacket(raw) ? ACK : NAK, raw[4], raw[2]) : null; }
  /** One sound of the unit, or null when it sends none. */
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
    if (r === 'whole') return soundOf(h, got, nameOf(n)); if (h && r !== 'empty') throw new Error(`The ${model} did not send the whole sound. Read it again.`); return null;
  }
  /** Send a message and wait for ACK, NAK or CANCEL; a WAIT gives it more time. */
  function word(api, bytes, ms) {
    const tr = api.g.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    return new Promise((resolve, reject) => {
      let timer = null; const arm = (t) => { clearTimeout(timer); timer = setTimeout(() => end(resolve, null), t); };
      const off = tr.on('sysex', (raw) => { if (!isAnswer(raw)) return; if (kindOf(raw) === WAIT) arm(20000); else end(resolve, Uint8Array.from(raw)); }), end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
      arm(wireMs(bytes.length) + ms); Promise.resolve(api.g.client.send(bytes)).catch((e) => end(reject, e));
    });
  }
  /** One side of a sound, part by part. */
  async function sendSide(api, d, side, title) {
    const msgs = dumpMsgs(d, { side, cut: M.end }), g = api.g; cur.sending = true;
    for (let i = 0; i < msgs.length; i++) {
      const r = await word(api, msgs[i], i ? 5000 : 4000), k = r && kindOf(r); if (k === CANCEL) throw new Error(i ? `The ${model} stopped the transfer.` : `The ${model} has no room for ${(msgs.length - 1) * PACK} words.`);
      if (k !== ACK) { await g.client.send(answerMsg(CANCEL)); throw new Error(i ? `The ${model} stopped answering. Send the sound again.` : NO_ANSWER); }
      if (!i) await sleep(READY); if (!(i % 16)) g.setBusy?.(1, `${title}: ${Math.floor((100 * i) / msgs.length)}%`);
    }
    cur.sending = false; await sleep(400);
  }

  // ---------------------------------------------------------------- sounds
  const initSound = () => F.makeSnd('NEW SOUND', [new Int16Array(400)], 44100);
  const I = (d) => F.sndInfo(d), fact = (key, label, get, help) => ({ key, label, help, group: 'Sound', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, get(d)]] }), generator: false });
  /** Start < end <= length, and a loop inside. */
  function points(d, p) { const i = { ...I(d), ...p }, end = clamp(i.end, 1, i.length), start = clamp(i.start, 0, end - 1); F.setPoint(d, F.S.start, start); F.setPoint(d, F.S.end, end); F.setPoint(d, F.S.loop, clamp(i.loopLength, 0, end)); }
  const point = (key, label, at, get, set, help, dyn) => ({ key, label, group: 'Points', offset: at, size: 4, min: 0, max: 0x1fffff, ...num, get, set, help, dynamic: dyn, relayout: true });
  const soundParams = [
    fact('len', 'Length', (d) => secs(I(d).length, I(d).rate), 'Its length'), fact('rate', 'Rate', (d) => `${I(d).rate.toLocaleString('en')} Hz`, 'Its sample rate'), fact('kind', 'Channels', (d) => (I(d).stereo ? 'Stereo' : 'Mono'), 'A stereo sound is sent as two mono sounds'), fact('time', 'Send time', (d) => takes(I(d).length * (I(d).stereo ? 2 : 1)), 'Over MIDI, either way'),
    { key: 'level', label: 'Level', group: 'Play', offset: F.S.level, size: 1, min: 0, max: 200, help: 'Its level, 100 as recorded. Kept in a .SND file only' }, { key: 'tune', label: 'Tune', group: 'Play', offset: F.S.tune, size: 1, min: -120, max: 120, bipolar: true, format: plus, get: (d) => I(d).tune, set: (d, v) => { d[F.S.tune] = v & 255; }, help: 'Tenths of a semitone. Kept in a .SND file only' },
    { key: 'beats', label: 'Beat', group: 'Play', offset: F.S.beats, size: 1, min: 1, max: 32, ...num, help: 'Beats in the loop, for its tempo functions. Kept in a .SND file only' },
    point('start', 'Start', F.S.start, (d) => I(d).start, (d, v) => points(d, { start: v }), 'First word played. Kept in a .SND file only', (d) => ({ max: I(d).end - 1 })), point('end', 'End', F.S.end, (d) => I(d).end, (d, v) => { const l = I(d); points(d, { end: v, loopLength: Math.max(0, v - (l.end - l.loopLength)) }); }, 'Where it ends, loop or not', (d) => ({ min: 1, max: I(d).length })),
    { key: 'loop', label: 'Loop', group: 'Points', offset: F.S.loopOn, size: 1, min: 0, max: 1, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', generator: false, help: 'Repeats from the loop start to the end' },
    point('to', 'Loop start', F.S.loop, (d) => I(d).end - I(d).loopLength, (d, v) => points(d, { loopLength: I(d).end - v }), 'Where the loop goes back to', (d) => ({ hidden: !I(d).loop, max: I(d).end - 1 })),
  ];
  /** The wave as the card draws it: 12 bits a word. */
  const wave = (d) => { const i = I(d), w = F.sndWords(d)[0], o = new Uint8Array(2 * w.length); w.forEach((v, k) => { const x = (v >> 4) + 2048; o[2 * k] = (x & 31) << 2; o[2 * k + 1] = x >> 5; }); return waveCard(o, w.length, [[i.start, 'Start'], ...(i.loop ? [[i.end - i.loopLength, 'Loop']] : []), [i.end, 'End']]); };
  async function wavIn(api) {
    const [file] = await pickFiles('.wav,.aif,.aiff,.snd,audio/wav'); if (!file) return; const buf = await file.arrayBuffer(), raw = new Uint8Array(buf); if (/\.snd$/i.test(file.name)) { if (!F.isSnd(raw)) throw new Error(`${file.name} is not a sound of an MPC2000 or MPC2000XL.`); api.setData(keep(raw.slice(0))); api.refresh?.(); return; }
    const w = /\.aiff?$/i.test(file.name) ? parseAiff(buf) : parseWav(buf), sides = w.channels.slice(0, 2).map((c) => Int16Array.from(c, (x) => clamp(x * 32768, -32768, 32767))), n = sides[0].length; if (!n) throw new Error('The file is empty.');
    let rate = w.sampleRate, s = sides; if (rate > 48000) { s = w.channels.slice(0, 2).map((c) => Int16Array.from(resampleLinear(c, rate, 44100), (x) => clamp(x * 32768, -32768, 32767))); }
    const k = rate > 48000 ? 44100 / rate : 1; rate = Math.round(rate * k); const len = s[0].length, loop = w.loop ? { start: clamp(w.loop.start * k, 0, len - 1), end: clamp((w.loop.end + 1) * k, 1, len) } : null;
    api.setData(keep(F.makeSnd(file.name.replace(/\.[^.]*$/, '').slice(0, F.NAME), s, rate, { loop: loop && loop.end > loop.start ? loop : null }))); api.refresh?.(); api.toast(`Imported${rate !== w.sampleRate ? ` at ${rate} Hz` : ''}. Send sound puts it into the ${model}.`, 'good', 5000);
  }
  const wavOut = (api) => { const d = Uint8Array.from(api.data), i = I(d); downloadBlob(writeWav(F.sndWords(d), i.rate, i.loop ? { start: i.end - i.loopLength, end: i.end - 1 } : null), `${safeFileName(i.name || 'sound')}.wav`, 'audio/wav'); };
  const sndOut = (api) => { const d = keep(Uint8Array.from(api.data)); downloadBlob(d, `${safeFileName(F.diskName(I(d).name))}.SND`, 'application/octet-stream'); };
  async function send(api) {
    const d = Uint8Array.from(api.data), i = I(d); if (i.length > 0x1fffff) throw new Error('This sound is too long for MIDI. Use a .SND file.');
    if (!(await api.confirm('Send sound', `Adds ${i.stereo ? 'its two sides as two sounds' : 'it as a new sound'}, about ${takes(i.length * (i.stereo ? 2 : 1))}. The ${model} names it itself (${M.names}). It has to show its DUMP page.`, 'Send'))) return;
    await busy(api, async () => { for (let s = 0; s <= Number(i.stereo); s++) await sendSide(api, d, s, i.stereo ? `Sending the ${s ? 'right' : 'left'} side` : 'Sending the sound'); }); api.toast(`Sent. Give it its name on the ${model}, then assign it to a pad.`, 'good', 7000);
  }
  const sound = {
    key: 'sound', page: 'Sounds', icon: '∿', label: 'Sound', init: initSound, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 4, params: soundParams, name: (d) => I(d).name,
    nameField: { length: F.NAME, help: `Up to 16 characters. It stays in files: the ${model} names the sounds it gets over MIDI itself`, get: (d) => I(d).name, set: (d, t) => F.putText(Uint8Array.from(d), F.S.name, t) },
    ...(M.numbered ? { target: { label: 'Number', title: `The ${model} counts its sounds from 0: "Request No." on its DUMP page`, options: () => Array.from({ length: 256 }, (_, n) => [n, String(n)]), value: () => cur.n, set: (v) => { cur.n = Number(v); } } } : {}),
    fetch: (api) => busy(api, async () => { cur.g = api.g; const d = await readSound(api, cur.n); if (!d) throw new Error(M.numbered ? `${NO_ANSWER} Or it has no sound ${cur.n}.` : NO_ANSWER); return keep(d); }),
    groupInfo: { Sound: { wide: true, envelope: false, draw: ({ data }) => wave(data) } },
    note: M.numbered ? `For MIDI the ${model} has to show its DUMP page: ${M.dumpPage}. Of a stereo sound it sends the side shown there.` : `Get reads the sound selected at "Snd" on its DUMP page: ${M.dumpPage}. Of a stereo sound it sends the side shown there.`,
    actions: [{ label: 'Send sound', title: `Add this sound to the ${model}`, run: send }, { label: 'Open file', title: 'A WAV or AIFF file, or a .SND file of the unit', run: wavIn }, { label: 'Save as WAV', title: 'With its loop', run: wavOut }, { label: 'Save as .SND', title: 'For a disk of the unit, with level, tune and all points', run: sndOut }],
    toSyx: (d) => (I(d).stereo ? [0, 1] : [0]).flatMap((side) => dumpMsgs(d, { side, cut: M.end })), fromSyx: (l) => soundsIn(l)[0]?.data ?? null,
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: I(d).name, extra: { family: 'akai-mpc2k-sound', model: id, sound: toBase64(d), match: hashBytes(d.subarray(F.SND)) } }),
    fromCommon: (c, from) => { const r = emptyReport(); if (c?.extra?.family === 'akai-mpc2k-sound' && c.extra.sound) { r.mapped.push('the whole sound'); return { data: fromBase64(c.extra.sound), report: r }; } r.dropped.push('samples of another model (they do not translate): use a WAV file'); return { data: Uint8Array.from(from?.length > F.SND ? from : initSound()), report: r }; },
  };

  // ---------------------------------------------------------------- programs
  const initProgram = () => P.newProgram(M.newName, M.decay), params = P.programParams(cur), seenProgram = (d) => { cur.d = d; return d; };
  /** What is in the files chosen: { programs: [data], sounds: how many }. */
  async function readFiles(files) {
    const programs = []; let sounds = 0; const wrong = [];
    const take = (name, b) => { if (/\.snd$/i.test(name)) { if (F.isSnd(b)) { keep(b.slice(0)); sounds++; } else wrong.push(name); return; } const l = /\.aps$/i.test(name) ? F.readAps(b)?.map((x) => x.data) : F.isPgm(b) ? [F.readPgm(b)] : null; if (l?.length) programs.push(...l); else wrong.push(name); };
    for (const f of files) { if (IMAGE_FILE.test(f.name)) { const { volume } = await openImage(f, { name: f.name }); for (const x of await findFiles(volume, PGM_FILE)) { const src = volume.fileSource(x.entry); take(x.entry.name, new Uint8Array(await src.read(0, src.size))); } } else take(f.name, new Uint8Array(await f.arrayBuffer())); }
    return { programs, sounds, wrong };
  }
  async function openFiles(api) {
    const files = await pickFiles('.pgm,.aps,.snd,.img,.ima,.hda,.iso', true); if (!files?.length) return; const { programs, sounds, wrong } = await readFiles(files); let at = 0;
    if (programs.length > 1) { const r = await api.form('Open program', [{ key: 'p', label: 'Program', type: 'select', value: '0', options: programs.map((d, i) => ({ value: String(i), label: `${i + 1} ${F.textAt(d, 2)}` })) }], 'Open', `${programs.length} programs found.`); if (!r) return; at = Number(r.p); }
    if (programs[at]) { for (const d of programs) P.listed(cur, d); api.setData(programs[at]); } api.refresh?.();
    if (!programs.length && !sounds) throw new Error(wrong.length ? `Not a file of an MPC2000 or MPC2000XL: ${wrong.slice(0, 3).join(', ')}` : 'No .PGM, .APS or .SND files there.');
    api.toast(`${programs.length ? `${F.textAt(programs[at], 2)} opened` : 'No program'}, ${sounds} sound${sounds === 1 ? '' : 's'} at hand${wrong.length ? `; not read: ${wrong.length}` : ''}.`, wrong.length ? 'warn' : 'good', 6000);
  }
  const pgmName = (d) => F.textAt(d, 2) || 'PROGRAM', soundsFor = (d) => F.soundsOf(d).map((n) => [n, cur.sounds.get(n.toLowerCase())]);
  const pgmOut = (api) => { const d = Uint8Array.from(api.data), n = F.diskName(pgmName(d)); downloadBlob(F.writePgm(d), `${safeFileName(n)}.PGM`, 'application/octet-stream'); if (n.length > 8) api.toast('Names over 8 characters are safest in a floppy image: a PC shortens them on a disk.', 'info', 7000); };
  /** The disk's files: the program, then each of its sounds that is at hand. */
  function diskOf(d) {
    const l = soundsFor(d), files = [{ name: pgmName(d), ext: 'PGM', bytes: F.writePgm(d) }]; for (const [n, b] of l) if (b) { const s = Uint8Array.from(b); files.push({ name: n, ext: 'SND', bytes: F.putText(s, F.S.name, n) }); }
    return { files, missing: l.filter(([, b]) => !b).map(([n]) => n) };
  }
  async function diskOut(api) {
    const d = Uint8Array.from(api.data), { files, missing } = diskOf(d); let img; try { img = F.floppy(files); } catch { throw new Error('The program and its sounds do not fit on one 1.44 MB floppy. Save them as single files.'); }
    if (missing.length && !(await api.confirm('Save floppy image', `Not at hand here: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ` and ${missing.length - 6} more` : ''}. The ${model} asks for them when it loads the program.`, 'Save'))) return;
    downloadBlob(img, `${safeFileName(pgmName(d))}.img`, 'application/octet-stream'); api.toast(`${files.length} files on the image, for a floppy or a floppy emulator.`, 'good', 5000);
  }
  async function addName(api) { const r = await api.form('Add sound name', [{ key: 'n', label: 'Name', type: 'text', value: '' }], 'Add', `A sound in the memory of the ${model} or on its disk, by its name there (up to 16 characters).`); const n = String(r?.n ?? '').replace(/[^ -~]/g, '').slice(0, F.NAME).trim(); if (!n) return; const d = Uint8Array.from(api.data); P.see(cur, n); F.putText(d, F.soundAt(cur.note), n); api.setData(d); api.refresh?.(); }
  const put = (api, b) => { const c = api.g.client; return c.sendNow ? c.sendNow(Uint8Array.from(b)) : c.send(Uint8Array.from(b)); };
  const play = (api) => { if (!api.g.connected) return; const n = F.FIRST + cur.note; put(api, [0x90, n, 110]); setTimeout(() => put(api, [0x80, n, 0]), 400); };
  const order = () => { const d = cur.d ?? initProgram(), seen = new Set(), l = []; for (let i = 0; i < 64; i++) { const n = d[F.PADS_AT + i] - F.FIRST; if (n >= 0 && n < 64 && !seen.has(n)) { seen.add(n); l.push(n); } } for (let n = 0; n < 64; n++) if (!seen.has(n)) l.push(n); return l; };
  const fxInfo = (n) => { const k = (x) => `fx${n}_${x}`; return { hz: (v) => P.hzOf(v), db: (v) => Math.max(-24, v), range: 24, bands: [{ type: 'lowshelf', freq: k('lowF'), gain: k('lowG') }, { type: 'peak', freq: k('mid1F'), gain: k('mid1G'), q: k('mid1Q') }, { type: 'peak', freq: k('mid2F'), gain: k('mid2G'), q: k('mid2Q') }, { type: 'highshelf', freq: k('highF'), gain: k('highG') }], qv: (v) => 0.5 + v / 14 }; };
  const program = {
    key: 'program', page: 'Programs', icon: '▦', label: 'Program', size: F.PROGRAM, init: initProgram, notLive: true, generator: false, params, name: pgmName,
    nameField: { length: F.NAME, help: M.nameHelp, get: (d) => F.textAt(seenProgram(d), 2), set: (d, t) => F.putText(Uint8Array.from(d), 2, t) },
    target: { label: 'Pad', title: 'The pad edited on the Pad tab', options: () => order().map((n) => [n, `${P.labelOf(cur.d ?? initProgram(), n)} (${F.FIRST + n})`]), value: () => cur.note, set: (v) => { cur.note = Number(v); } },
    sections: [{ key: 'note', label: 'Pad' }, { key: 'mixer', label: 'Mixer' }, { key: 'pads', label: 'Pad notes' }, { key: 'slider', label: 'Slider, MIDI' }, { key: 'fx1', label: 'M1' }, { key: 'fx2', label: 'M2' }, { key: 'reverb', label: 'R1, R2' }],
    kit: {
      section: 'mixer', label: 'Mixer', keepOrder: true, octave: 0, channel: () => 0, playTitle: `Click a name to play its note. It sounds with the program the ${model} has in use`,
      maps: (d) => { const l = (seenProgram(d), order()); return [{ key: 'm', label: 'Pads', kit: { label: pgmName(d), notes: l.map((n) => ({ note: F.FIRST + n, label: P.labelOf(d, n) })) } }]; },
      columns: [['sound', 'Sound'], ['vol', 'Volume'], ['pan', 'Pan'], ['ivol', 'Indiv volume'], ['out', 'Indiv out'], ['follow', 'Follow stereo'], ['path', 'FX path'], ['send', 'FX send']].map(([key, label]) => ({ key, label })),
      param: (_m, key, note) => (key === 'sound' ? kitSounds[note - F.FIRST] : byKey.get(`${key}_${note}`)) ?? null,
    },
    groupInfo: { Envelope: { envelope: false }, Filter: { envelope: false }, 'M1 EQ': { eq: fxInfo(1) }, 'M2 EQ': { eq: fxInfo(2) }, ...Object.fromEntries('ABCD'.split('').map((b) => [`Bank ${b}`, { envelope: false }])) },
    note: `Programs go by disk only: open a .PGM, .APS or floppy image of the ${model}, save it again when done.`,
    actions: [{ label: 'Open file', title: '.PGM, .APS and .SND files, or a disk image; several at once', run: openFiles }, { label: 'Save .PGM', title: 'The program alone', run: pgmOut }, { label: 'Save floppy image', title: 'The program and its sounds, 1.44 MB', run: diskOut }, { label: 'Add sound name', title: 'Give this pad a sound that is not opened here', run: addName }, { label: 'Play', title: `Play this pad's note on the ${model}, with the program in use there`, run: play }],
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'rhythm', name: pgmName(d), notes: Array.from({ length: 64 }, (_, i) => i).filter((i) => F.soundName(d, i)).map((i) => { const m = F.MIX_AT + 6 * i, a = F.NOTE_AT + 25 * i + 9, t = ((d[a] | (d[a + 1] << 8)) << 16) >> 16; return { note: F.FIRST + i, label: F.soundName(d, i), name: F.soundName(d, i), level: d[m] / 100, pan: clamp(d[m + 1] - 50, -50, 50) / 50, coarse: Math.trunc(t / 10), fine: (t % 10) * 10 }; }), extra: { family: 'akai-mpc2k-program', model: id, program: toBase64(d), match: hashBytes(d) } }),
    fromCommon,
  };
  const byKey = new Map(params.map((p) => [p.key, p])), kitSounds = Array.from({ length: 64 }, (_, i) => { const p = byKey.get(`sound_${F.FIRST + i}`); return { ...p, dynamic: (d) => ({ options: P.listed(cur, d).map((n, k) => [k, n || 'OFF']) }) }; });
  function fromCommon(c, from) {
    const r = emptyReport(); if (c?.extra?.family === 'akai-mpc2k-program' && c.extra.program) { r.mapped.push('the whole program'); return { data: fromBase64(c.extra.program), report: r }; }
    const d = from?.length === F.PROGRAM ? Uint8Array.from(from) : initProgram(); if (c?.name) F.putText(d, 2, String(c.name).replace(/[^ -~]/g, ' ').slice(0, F.NAME)); let n = 0, lost = 0;
    for (const x of c?.notes ?? []) { const i = x?.note - F.FIRST; if (!(i >= 0 && i < 64)) { lost++; continue; } n++; const m = F.MIX_AT + 6 * i, a = F.NOTE_AT + 25 * i + 9; const nm = String(x.name ?? x.label ?? '').replace(/[^ -~]/g, ' ').slice(0, F.NAME).trim(); if (nm) F.putText(d, F.soundAt(i), nm); if (Number.isFinite(x.level)) d[m] = clamp(x.level * 100, 0, 100); if (Number.isFinite(x.pan)) d[m + 1] = clamp(50 + x.pan * 50, 0, 100); const t = clamp(10 * (x.coarse || 0) + (x.fine || 0) / 10, -240, 240); d[a] = t & 255; d[a + 1] = (t >> 8) & 255; }
    if (n) r.mapped.push(`sound names, volume, pan and tuning of ${n} notes`); if (lost) r.dropped.push(`${lost} notes outside 35-98`); r.dropped.push('the sounds themselves: load them from a disk under these names'); return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- what else it hears
  const live = {
    key: 'live', page: 'MIDI', icon: '▷', label: 'MIDI control', size: 2, init: () => Uint8Array.of(127, 0), mainlib: false, generator: false,
    params: [{ key: 'volume', label: 'MIDI volume', group: 'Program in use', offset: 0, size: 1, min: 0, max: 127, control: 'fader', help: 'Controller 7', send: (v) => Uint8Array.of(0xb0, 7, v) }, { key: 'pc', label: 'Program', group: 'Program in use', offset: 1, size: 1, min: 0, max: 127, control: 'list', options: Array.from({ length: 128 }, (_, i) => [i, `MIDI program ${i + 1}`]), help: 'Picks the program with this MIDI program number', send: (v) => Uint8Array.of(0xc0, v) }],
    note: `The ${model} takes these on any channel. The buttons need "Receive MMC" ON.`,
    actions: [['Play', 'Start the sequence', [2]], ['Stop', 'Stop the sequence', [1]], ['To start', 'Go to the start', [0x44, 6, 1, 0x20, 0, 0, 0, 0]]].map(([label, title, b]) => ({ label, title, run: (api) => put(api, mmc(...b)) })),
  };

  // ---------------------------------------------------------------- demo mode: answers as its OS does
  function demoSounds() { const make = (name, n, fn, loop = null) => F.makeSnd(name, [Int16Array.from({ length: n }, (_, i) => Math.round(32000 * fn(i / 44100, i)))], 44100, { loop }), noise = (i) => (Math.sin(i * 12.9898) * 43758.5453) % 1; return [make('BASS TONE', 2000, (t) => 0.7 * Math.sin(2 * Math.PI * 110.25 * t), { start: 800, end: 2000 }), make('HAT', 3000, (t, i) => (noise(i) - noise(i - 1)) * Math.exp(-t * 80) * 0.5), make('KICK', 9000, (t) => Math.sin(2 * Math.PI * (50 * t + 1.2 * (1 - Math.exp(-t * 40)))) * Math.exp(-t * 14))]; }
  function simulator() {
    const st = { sounds: demoSounds(), pick: 0, out: null, taking: null, notes: [], volume: 127, program: 0, playing: false, room: 1000000 };
    const say = (k, n = 0) => answerMsg(k, n, 0), next = () => { const m = st.out?.shift(); if (!st.out?.length) st.out = null; return m ? [m] : []; };
    return { state: st, handle(b) {
      if ((b[0] & 0xf0) === 0x90 && b[2]) { st.notes.push(b[1]); return []; } if ((b[0] & 0xf0) === 0xb0 && b[1] === 7) st.volume = b[2]; if ((b[0] & 0xf0) === 0xc0) st.program = b[1]; if (isMmc(b) && b[2] === 0x7f) { if (b[4] === 1) st.playing = false; if (b[4] === 2 || b[4] === 3) st.playing = true; return []; }
      const k = kindOf(b); if (!k || (b[2] !== 0 && b[2] !== ANY)) return [];
      if (k === ASK) { const n = M.numbered ? b[4] | (b[5] << 7) : st.pick, s = st.sounds[n]; if (!s) return []; const m = dumpMsgs(s, { n: M.numbered ? n : 0 }); for (const x of m) { x[2] = 0; if (x[3] === DATA) x[125] = xor(x); } st.out = m.slice(1); return [m[0]]; }
      if (k === CANCEL) { st.out = st.taking = null; return []; } if (k === ACK) return st.out ? next() : [];
      if (k === HEADER) { const h = headerOf(b), wait = M.numbered ? [say(WAIT)] : []; if (h.bits < 8 || h.bits > 21) return []; if (h.length > st.room) return [...wait, say(CANCEL)]; st.taking = { h, got: [] }; return [...wait, say(ACK)]; }
      if (k === DATA && st.taking) { const t = st.taking; t.got.push(Uint8Array.from(b)); if (t.got.length === packsOf(t.h)) { const s = soundOf(t.h, t.got, M.numbered ? `MIDI_${st.sounds.length + 1}` : `sound${String(st.sounds.length).padStart(3, '0')}`); if (s) { st.sounds.push(s); } st.taking = null; } return [say(ACK, b[4])]; }
      return [];
    } };
  }

  const soundStep = (n) => ({
    label: M.numbered ? `Sound ${n}` : 'The sound chosen on its DUMP page', entry: 'Sounds', group: 'Sounds', index: n, separate: true, seconds: n ? 0.1 : 20, retry: 0, silentOk: true,
    bytes: () => { if (!n) { cur.ended = false; cur.heard = 0; } if (cur.heard < n) cur.ended = true; cur.sending = false; cur.wait = 0; return cur.ended ? [] : askMsg(n); }, get timeout() { return cur.ended ? 1 : 3000; },
    accept: (b) => { const k = kindOf(b); if (k === HEADER) cur.heard = n + 1; return k === HEADER || k === DATA; }, end: (b) => kindOf(b) === HEADER && !headerOf(b).length, expect: (got) => { const h = headerOf(got[0]); return !!h && got.length > packsOf(h); },
  });
  return {
    coverage: M.coverage,
    sysex: { manufacturer: [0x47] }, deviceId: false, identity: false, sds: false, // it answers no identity request; the Sounds page has the sample dump
    minGap: 2, gapAfter: (b) => (kindOf(b) === HEADER ? READY : 0), unitSetup: [
      { name: 'DUMP page', value: 'open', where: M.dumpPage, need: 'sounds.', more: `Leave the ${model} on it while sounds are read or sent; "In" and "Out" there select its sockets.${M.numbered ? '' : ' Choose the sound to read at "Snd".'}` },
      { name: 'Receive MMC', value: 'ON', where: 'SHIFT + 9, then SYNC', need: 'Play and Stop on the MIDI page.' },
      { name: 'Program Change, MIDI volume', value: 'RECEIVE', where: M.midiPage, need: 'the MIDI page. It comes up like that.' },
    ],
    recognise: (b) => { const h = headerOf(b); return !!h && h.bits === 16; }, isOwn: (b) => kindOf(b) !== null, isRequest: (b) => kindOf(b) === ASK, answer,
    describe: (b) => { const h = headerOf(b); return h ? `${model} sound, ${h.length.toLocaleString('en')} words` : kindOf(b) === ASK ? `${model}: ask for ${M.numbered ? `sound ${b[4] | (b[5] << 7)}` : 'its sound'}` : isMmc(b) ? `Machine control ${({ 1: 'stop', 2: 'play', 3: 'play', 0x44: 'locate' })[b[4]] ?? b[4]}` : null; },
    simulate: simulator, libraryItems: (msgs) => soundsIn(msgs).map((s, i) => ({ key: `s${i}`, label: 'Sound', name: I(s.data).name, object: 'sound', data: s.data, msgs: s.msgs })),
    awaitOnSend(b) { const k = kindOf(b); if (k === HEADER) cur.sending = true; if (k !== HEADER && k !== DATA) return null; return { answer: (r) => isAnswer(r) && kindOf(r) !== WAIT, ok: (r) => kindOf(r) === ACK, timeout: k === HEADER ? 20000 : 5000 }; },
    sendQuestion: (l) => { const h = l.map(headerOf).filter(Boolean); return h.length ? { title: 'Send sounds', text: `Adds ${h.length === 1 ? 'a sound' : `${h.length} sounds`} to the ${model}, about ${takes(h.reduce((a, x) => a + x.length, 0))}. Open its DUMP page first (${M.dumpPage}).` } : null; },
    completeDumpTitle: M.numbered ? `Reads every sound in the memory of the ${model}, with its DUMP page open. Programs and sequences go by disk` : `Reads the sound selected on the DUMP page of the ${model}. Its other sounds, programs and sequences go by disk`,
    fullDump: Array.from({ length: M.numbered ? 256 : 1 }, (_, n) => soundStep(n)),
    objects: [program, sound, live],
    midiNotes: ['Notes 35-98 play the program in use, on any channel. Controller 7 sets its volume.', 'Programs, sequences, songs and settings are not sent over MIDI: save them to a disk.'],
    _test: { cur, readSound, sendSide, simulator, readFiles, diskOf, keep, byKey },
  };
}
