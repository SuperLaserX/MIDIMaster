// The samples of the Korg DSS-1's multisounds as WAV files and back, by the unit's own wave memory messages (14 and 43).
// How the memory is laid out (the unit's own system program 3.6 in the emulator, docs/devices/korg-dss1.md):
//
//   the multisounds stand one behind the other: a multisound begins where the lengths of those before it add up to;
//   in it stand its sounds, one behind the other, each with a size; start and loop start count from the multisound's first word;
//   what is behind the last multisound is free. Nothing may move, so a multisound is replaced by one of the same length,
//   the last one by one that fits the memory, and a sound by one that is not longer than its size.
//
// "Save as WAV": a ZIP file with a WAV file for each sound (all words of its size, its rate, its loop) and a JSON file with
// the settings. A word travels in 14 bits; the unit keeps 12 of them. The WAV file holds all 14, in the upper bits of 16,
// so the same bytes go back. { format, version, about, name, settings, files: [{ sound, file, words, rate, check }], tail? }
//
// A write overwrites: the words there and the settings are read first and kept for "Put back". The unit's queue takes a
// message of any length as long as it works on it (Play mode only), but waits for the end of one that is cut off: "Stop"
// acts between the messages, never inside one.
import { wavOf, exactValues, openFiles, readSound, askNew, checkOf, toB64, fromB64, wordsText, PICK } from '../../core/sample/keep.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as P from './korg-dss1-params.js';

export const FORMAT = 'korg-dss1-multisound', BITS = 14, SILENCE = 0x2000;
const { M, WORDS, MULTISOUNDS, SOUND_AT, SOUND_SIZE, MS_SIZE, RATES, fnOf, soundsOf, word24, putWord24 } = P;
// words a message: 1.3 seconds out of the unit; into it so few that the whole message (211 bytes) fits its queue of 256 bytes,
// which nothing guards: safe at any speed of the unit, and an answer comes only once the queue is empty
const CHUNK = 2048, INTO = 96, SHORTEST = 16, NAME = 'DSS-1';
const hz = (d, i) => RATES[d[SOUND_AT + i * SOUND_SIZE + 20] & 3] * 1000, at = (i, o) => SOUND_AT + i * SOUND_SIZE + o;
const wordsOf = (d) => word24(d, 8), sizeOf = (d, i) => word24(d, at(i, 5)), loopOn = (d) => !!(d[11] & 0x40);
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** The sounds of a multisound: { i, from: its first word in the multisound, size }. Throws when they do not fit in it. */
export function soundsIn(d) {
  let from = 0;
  const list = upTo(soundsOf(d)).map((i) => { const s = { i, from, size: sizeOf(d, i) }; from += s.size; return s; });
  if (!list.length || from > wordsOf(d)) throw new Error('The settings of this multisound do not agree with its length. Its samples are not transferred.');
  return list;
}
/** The loop of a sound, from its first word, or null. */
function loopOf(d, { i, from, size }) {
  const start = word24(d, at(i, 14)) - from, len = word24(d, at(i, 17));
  return loopOn(d) && start >= 0 && len > 1 && start + len <= size ? { start, end: start + len - 1 } : null;
}

// ------------------------------------------------------------------ files
const bytesOf = (values) => { const b = new Uint8Array(2 * values.length); values.forEach((v, i) => { b[2 * i] = v & 255; b[2 * i + 1] = v >> 8; }); return b; };
/** d: the settings; values: all words of the multisound (14 bits each). */
export function multisoundFiles(d, values, name) {
  const list = soundsIn(d).filter((s) => s.size), used = list.reduce((n, s) => Math.max(n, s.from + s.size), 0);
  const files = list.map((s) => { const v = values.subarray(s.from, s.from + s.size), file = `${name}-${String(s.i + 1).padStart(2, '0')}.wav`; return { file, bytes: wavOf(v, hz(d, s.i), loopOf(d, s), BITS), side: { sound: s.i + 1, file, words: s.size, rate: hz(d, s.i), check: checkOf(v) } }; });
  const side = { format: FORMAT, version: 1, about: 'A multisound of a Korg DSS-1. Keep this file with the WAV files: with it they make the same multisound again.', name: P.msName(d), settings: toB64(d.subarray(0, SOUND_AT + soundsOf(d) * SOUND_SIZE)), files: files.map((f) => f.side) };
  if (used < values.length) side.tail = toB64(bytesOf(values.subarray(used)));
  return [...files.map((f) => ({ name: f.file, bytes: f.bytes })), { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
export function readSide(bytes) {
  let s;
  try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (s?.format !== FORMAT) return null;
  const bad = () => new Error('The settings file is from a newer version of the app, or is damaged.'), got = s.version <= 1 && Array.isArray(s.files) ? fromB64(s.settings) : [];
  const count = got[11] & 0x1f, d = new Uint8Array(MS_SIZE);
  if (!(count >= 1 && count <= P.SOUNDS) || got.length !== SOUND_AT + count * SOUND_SIZE) throw bad();
  d.set(got);
  const list = soundsIn(d).filter((x) => x.size), used = list.reduce((n, x) => n + x.size, 0), tail = fromB64(s.tail || '');
  if (wordsOf(d) > WORDS || used + tail.length / 2 !== wordsOf(d) || list.length !== s.files.length || !list.every((x, k) => s.files[k].sound === x.i + 1 && s.files[k].words === x.size && s.files[k].rate === hz(d, x.i))) throw bad();
  return { ...s, d, list, tail: Uint16Array.from({ length: tail.length / 2 }, (_, i) => (tail[2 * i] | (tail[2 * i + 1] << 8)) & 0x3fff) };
}
/** Picked files -> { d, values, name, text } (a saved multisound) or { sound, name, apart, not } (any other sound). */
export async function openPicked(picked) {
  const { audio, sides, ignored } = await openFiles(picked, readSide), side = sides[0], not = ignored.length ? ` Not used: ${ignored.join(', ')}.` : '';
  if (!audio.length) throw new Error('No WAV or AIFF file was selected.');
  if (side) {
    const values = new Uint16Array(wordsOf(side.d)), missing = [], other = []; let changed = 0;
    side.list.forEach((s, k) => {
      const want = side.files[k], f = audio.find((a) => a.name.toLowerCase() === String(want.file).toLowerCase());
      const v = f && exactValues(f.bytes, want.rate, BITS);
      if (!f) missing.push(want.file); else if (v?.length !== want.words) other.push(want.file); else { values.set(v, s.from); if (checkOf(v) !== want.check) changed++; }
    });
    if (!missing.length && !other.length) { values.set(side.tail, values.length - side.tail.length); return { d: side.d, values, name: P.msName(side.d), text: `${changed ? `${changed} of its ${side.list.length} sounds changed since saving.` : 'The same samples as those that were saved.'}${not}` }; }
    if (audio.length > 1 || !missing.length) throw new Error(`${missing.length ? `Not in the selection: ${missing.join(', ')}. ` : ''}${other.length ? `Another length or format: ${other.join(', ')}. ` : ''}Select all files of the multisound, or one sound without its JSON file.`);
  }
  if (audio.length > 1) throw new Error(`Select one sound, or the ZIP file of Save as WAV. ${audio.length} sounds were selected.`);
  return { name: audio[0].name.replace(/\.[^.]*$/, ''), sound: await readSound(audio[0].bytes), apart: Boolean(side), not };
}
/** A multisound with one sound over all keys. rate: its place in RATES. */
export function newMultisound(name, words, rate, loop) {
  const d = P.withMsName(P.initMultisound(), P.plainName(name) || 'SAMPLE');
  putWord24(d, 8, words); putWord24(d, at(0, 5), words); if (loop) d[11] |= 0x40;
  return setSound(d, { i: 0, from: 0 }, words, rate, loop);
}
/** The points and the rate of a sound for other samples in its place. */
function setSound(d, { i, from }, words, rate, loop) {
  putWord24(d, at(i, 8), from); putWord24(d, at(i, 11), words);
  putWord24(d, at(i, 14), from + (loop ? loop.start : 0)); putWord24(d, at(i, 17), loop ? loop.end - loop.start + 1 : words);
  d[at(i, 20)] = (d[at(i, 20)] & 0x40) | rate; d[12] = P.highestShift(d);
  return d;
}

// ------------------------------------------------------------------ the unit (io: startTransfer's)
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const is = (...fns) => (b) => fns.includes(fnOf(b));
async function ask(io, bytes, match, extra = 3000) {
  const answer = io.waitFor(match, extra + bytes.length * 0.4); io.send(bytes);
  const r = await answer; if (!r) throw new Error(`The ${NAME} did not answer. Make sure that it is in Play mode and that both MIDI cables are connected.`);
  return r;
}
async function done(io, bytes, what, rest = 60) { if (fnOf(await ask(io, bytes, is(0x23, 0x24))) !== 0x23) throw new Error(`The ${NAME} refused ${what}.`); if (rest) await io.wait(rest); }
async function play(io, ctx) {
  for (let i = 0; i < 12; i++) { if ((await ask(io, M.mode(ctx), is(0x42)))[5] === 0) return; if (!i) io.send(M.play(ctx)); await io.wait(60); }
  throw new Error(`The ${NAME} did not go to Play mode. Put it in Play mode on its panel.`);
}
/** Its multisounds: { list: names and lengths as its own list has them, table: [{ d, from, words }], free }. */
async function look(io, ctx) {
  await play(io, ctx);
  const list = P.listOf(await ask(io, M.list(ctx), is(0x45))), table = []; let from = 0;
  for (const i of upTo(list.length)) { const { data: d } = P.msOf(await ask(io, M.multisound(ctx, i), (b) => fnOf(b) === 0x44 && b[5] === i)); table.push({ d, from, words: wordsOf(d) }); from += wordsOf(d); }
  if (from > WORDS) throw new Error(`The multisounds of the ${NAME} are longer than its memory. Nothing was sent.`);
  return { list, table, from, free: WORDS - from };
}
async function readWords(io, ctx, from, n, progress) {
  const out = new Uint16Array(n);
  for (let k = 0; k < n; k += CHUNK) {
    const c = Math.min(CHUNK, n - k), q = M.pcm(ctx, from + k, from + k + c), b = await ask(io, q, (x) => fnOf(x) === 0x43 && same(x.slice(5, 17), Uint8Array.from(q.slice(5, 17))), 3000 + c * 1.5);
    const v = P.wordsIn(b); if (v.length !== c) throw new Error(`The ${NAME} sent another number of words. Try again.`);
    out.set(v, k); progress(c);
  }
  return out;
}
async function writeWords(io, ctx, from, values, progress) {
  for (let k = 0; k < values.length; k += INTO) { const v = values.subarray(k, k + INTO); await done(io, M.wave(ctx, from + k, v), 'the samples', 0); progress(v.length); }
}
const time = (words) => { const s = words * 0.8e-3; return s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`; };

/** The actions of the Multisound page. stateOf(ctx): the editor's state of the unit; inTurn(run): one exchange after the other. */
export function sampleWav({ stateOf, inTurn }) {
  /** run(io, step): step(words, label) moves the status line. -> what run gives; null: stopped or failed, and told. */
  async function transfer(api, title, direction, total, stopped, run) {
    let r = null;
    await inTurn(async () => {
      await api.g.client?.drain?.();
      await startTransfer(api.g, { title, direction, stopped, done: () => null, run: async (io) => { let n = 0; const step = (label) => (c) => { n += c; io.progress(n, total(), `${label}: ${wordsText(n)} of ${wordsText(total())} words`); }; r = await run(io, step); return true; } });
    });
    return r;
  }
  const show = (api, n, list) => { const s = stateOf(api.ctx); s.count = list.length; list.forEach((e, i) => api.g.setSlotName?.('multisound', 0, i, e.name)); if (n !== null) s.ms = n; s.api = api; };
  /** The page shows settings the unit is known to hold: the editor's copy for a change it does not take. */
  const settle = (api, n, d) => { stateOf(api.ctx).good = { n, d: Uint8Array.from(d) }; api.setData(d); };

  async function save(api) {
    const n = stateOf(api.ctx).ms; let total = 1;
    if (n === undefined) throw new Error('First open a multisound from the list.');
    const words = wordsOf(api.data);
    if (!await api.confirm('Save as WAV', `Reads multisound ${P.msLabel(n)}, "${P.msName(api.data)}", from the ${NAME}. ${wordsText(words)} words take ${time(words)}.`, 'Read')) return;
    const r = await transfer(api, `Reading "${P.msName(api.data)}"`, 'read', () => total, 'Stopped. Nothing was saved.', async (io, step) => {
      const { table } = await look(io, api.ctx), t = table[n]; if (!t) throw new Error(`The ${NAME} has no multisound ${P.msLabel(n)} now. Read the list again.`);
      soundsIn(t.d); total = t.words; return { d: t.d, values: await readWords(io, api.ctx, t.from, t.words, step('Reading')) };
    });
    if (!r) return;
    const name = safeFileName(P.msName(r.d).trim() || `multisound ${P.msLabel(n)}`), files = multisoundFiles(r.d, r.values, name);
    (api.save ?? downloadBlob)(zipBytes(files), `${name}.zip`, 'application/zip');
    settle(api, n, r.d); api.refresh?.();
    api.toast(`Saved ${files.length - 1} WAV file${files.length > 2 ? 's' : ''} in a ZIP file. Import WAV makes the same multisound from it.`, 'good', 10000);
  }

  /** Keeps what is there, writes values from word `from`, reads them back; then the settings d of multisound n and the list. */
  async function write(api, { n, from, values, d, list, now, title }) {
    const kept = { n, from, list: now.list, d: now.table[n]?.d ?? null, after: null, values: null, wrote: false }, total = 3 * values.length;
    const r = await transfer(api, title, 'send', () => total, 'Stopped. If the samples were already on their way, Put back restores the memory.', async (io, step) => {
      const fresh = await look(io, api.ctx); // (nothing may have moved while the dialogs were open)
      if (!sameList(fresh.list, now.list) || fresh.table.some((t, i) => t.words !== now.table[i].words)) throw new Error(`The multisounds of the ${NAME} have changed in the meantime. Nothing was sent.`);
      kept.values = await readWords(io, api.ctx, from, values.length, step('Keeping a copy'));
      stateOf(api.ctx).kept = kept; kept.wrote = true;
      await writeWords(io, api.ctx, from, values, step('Sending'));
      const back = await readWords(io, api.ctx, from, values.length, step('Checking')), wrong = back.reduce((k, v, i) => k + ((v ^ values[i]) > 3 ? 1 : 0), 0); // (the unit keeps 12 of the 14 bits)
      if (wrong) throw new Error(`${wordsText(wrong)} ${wrong > 1 ? 'words were' : 'word was'} read back different. The settings were not sent. Select Put back, then try again.`);
      await play(io, api.ctx); kept.after = list; await done(io, M.msDump(api.ctx, n, d), 'the multisound');
      if (!sameList(list, now.list)) await done(io, M.setList(api.ctx, list), 'the list of multisounds');
      const end = await look(io, api.ctx);
      if (!P.sameMultisound(end.table[n]?.d, d) || !sameList(end.list, list)) throw new Error('The settings were read back different. Select Put back.');
      return { list: end.list };
    });
    return r;
  }

  async function load(api) {
    const picked = [];
    for (const f of await (api.pick ?? pickFiles)(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    if (!picked.length) return;
    const r = await openPicked(picked), open = stateOf(api.ctx).ms; // the page's multisound: its sounds can be replaced
    const now = await transfer(api, 'Reading the multisounds', 'read', () => 1, 'Stopped. Nothing was sent.', (io) => look(io, api.ctx)); if (!now) return;
    const { list, table, free } = now, room = table.length < MULTISOUNDS ? free : 0, last = table.length - 1, places = [];
    let make, words, name = r.name, text;
    if (r.values) {
      words = r.values.length; text = r.text;
      if (words <= room) places.push({ n: table.length, label: `New multisound ${P.msLabel(table.length)}` });
      table.forEach((t, n) => { if (t.words === words || (n === last && t.from + words <= WORDS)) places.push({ n, label: `Replace ${P.msLabel(n)} ${list[n].name}` }); });
      if (!places.length) throw new Error(`The multisound has ${wordsText(words)} words. ${table.length < MULTISOUNDS ? `The ${NAME} has ${wordsText(free)} free` : `The ${NAME} holds ${MULTISOUNDS} multisounds already`}, and no multisound of this length to replace. Nothing was sent.`);
      make = (p) => ({ n: p.n, from: table[p.n]?.from ?? now.from, values: r.values, d: r.d });
    } else {
      const inside = open !== undefined && table[open] ? soundsIn(table[open].d).filter((s) => s.size >= SHORTEST) : [], most = Math.max(room, ...inside.map((s) => s.size));
      if (most < SHORTEST) throw new Error(`The wave memory of the ${NAME} is full, or it holds ${MULTISOUNDS} multisounds. Open a multisound first to replace one of its sounds.`);
      const x = await askNew(api, r, { model: NAME, words: most, bits: 12, rates: RATES.map((k, v) => ({ hz: k * 1000, v })) }); if (!x) return;
      let v = Uint16Array.from(x.values, (y) => y << 2), loop = x.loop && x.loop.end - x.loop.start >= 1 && !x.loop.alternate ? x.loop : null;
      if (v.length < SHORTEST) { const w = new Uint16Array(SHORTEST).fill(SILENCE); w.set(v); v = w; }
      words = v.length; text = `${x.text}${x.loop && !loop ? ' The loop of the file goes back and forth: it is left out.' : ''}${r.not}`;
      if (words <= room) places.push({ n: table.length, label: `New multisound ${P.msLabel(table.length)}` });
      for (const s of inside) if (s.size >= words) places.push({ n: open, s, label: `Replace sound ${s.i + 1} of ${P.msLabel(open)} ${list[open].name}` });
      make = (p) => {
        if (!p.s) return { n: p.n, from: now.from, values: v, d: newMultisound(name, words, x.rate.v, loop) };
        const all = new Uint16Array(p.s.size).fill(SILENCE), d = Uint8Array.from(table[open].d); all.set(v);
        if (loopOn(d) !== !!loop) text += loop ? ' Loop is off for this multisound: turn it on to hear the loop of the file.' : ' Loop is on for this multisound: the whole sound repeats.';
        return { n: open, from: table[open].from + p.s.from, values: all, d: setSound(d, p.s, words, x.rate.v, loop) };
      };
    }
    const biggest = Math.max(words, ...places.map((p) => p.s?.size ?? 0));
    const go = await api.form(`Send ${name}`, [{ key: 'place', label: 'Place', type: 'select', value: '0', options: places.map((p, i) => ({ value: String(i), label: p.label })) }], 'Send',
      `The ${NAME} gets ${wordsText(words)} words. The memory they go to is read first, for Put back, and read again after sending: ${time(3 * biggest)}. ${wordsText(free)} words are free.`);
    if (!go) return;
    const w = make(places[Number(go.place) || 0]), entry = { name: P.msName(w.d), words: wordsOf(w.d) };
    const next = list.map((e) => ({ ...e })); next[w.n] = entry;
    if (!await write(api, { ...w, list: next, now, title: `Sending "${name}"` })) return;
    show(api, w.n, next); settle(api, w.n, w.d); api.refresh?.();
    api.toast(`"${entry.name}" is in multisound ${P.msLabel(w.n)}. ${text} The ${NAME} loses it at power-off: keep it on disk with DISK UTILITY.`, 'good', 14000);
  }

  async function putBack(api) {
    const s = stateOf(api.ctx), k = s.kept;
    if (!k?.wrote) { api.toast(`No samples were sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
    if (!await api.confirm('Put back', `Restores the samples and settings that were in the memory of the ${NAME} before the last import: ${time(k.values.length)}.`, 'Put back')) return;
    const r = await transfer(api, 'Putting back', 'send', () => k.values.length, 'Stopped. Select Put back again.', async (io, step) => {
      const { list } = await look(io, api.ctx);
      if (!sameList(list, k.list) && !(k.after && sameList(list, k.after))) throw new Error(`The multisounds of the ${NAME} have changed since the import. Nothing was put back.`);
      await writeWords(io, api.ctx, k.from, k.values, step('Sending'));
      await play(io, api.ctx); if (k.d) await done(io, M.msDump(api.ctx, k.n, k.d), 'the multisound');
      if (!sameList(list, k.list)) await done(io, M.setList(api.ctx, k.list), 'the list of multisounds');
      return true;
    });
    if (!r) return;
    s.kept = null; show(api, k.d ? k.n : null, k.list);
    if (k.d) settle(api, k.n, k.d); else if (s.ms === k.n) s.ms = undefined; // the page's multisound is no more
    api.refresh?.(); api.toast(`Put back. The ${NAME} holds what it had before the import.`, 'good', 6000);
  }
  return [
    { label: 'Save as WAV…', title: 'The samples of this multisound as WAV files, with a file of its settings', needs: ['sysex', 'reply'], disabled: (g) => (stateOf(g.ctx).ms === undefined ? 'First open a multisound from the list' : null), run: save },
    { label: 'Import WAV…', title: 'A WAV or AIFF file, or the ZIP file of Save as WAV, goes into the wave memory', needs: ['sysex', 'reply'], run: load },
    { label: 'Put back', title: 'Restore what the last import replaced', needs: ['sysex', 'reply'], run: putBack },
  ];
}
const sameList = (a, b) => a.length === b.length && a.every((e, i) => e.name === b[i].name && e.words === b[i].words);
