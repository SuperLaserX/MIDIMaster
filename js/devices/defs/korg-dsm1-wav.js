// The samples of the Korg DSM-1's multisounds as WAV files and back over MIDI, by the unit's own wave memory messages (14, 43 and 1E).
// They are in no manual at hand: read from its own program 1.3 and proven with it in the emulator (docs/devices/korg-dsm1.md).
//
//   four banks of 262144 words of 12 bits. In a bank the multisounds stand one behind the other, in the order of the bank's list
//   (45: name, length, start); in a multisound its sounds, each with a size. What is behind the last one is free. The unit works
//   the starts out again from the lengths when it loads a multisound from disk, so there are no gaps: a multisound is replaced by
//   one of the same length, the last one of a bank by one that fits, and a sound by one that is not longer than its size;
//   the unit checks no address and writes each word as it comes: the builders in korg-dsm1-params.js throw outside a bank;
//   first the list (45), then the settings (44): only then do the voices get the right place in the memory.
//
// "Save as WAV": a ZIP file with a WAV file for each sound and a JSON file with the settings:
// { format, version, about, name, settings, files: [{ sound, file, words, rate, check }], tail? }. All 12 bits are in the WAV files.
//
// What a write replaces is read first and kept for "Put back". "Stop" acts between the messages, never inside one.
import { exactValues, openFiles, readSound, askNew, checkOf, toB64, fromB64, wordsText, PICK } from '../../core/sample/keep.js';
import { loopInfo } from '../../core/sample/loops.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { soundsIn, soundWav, setSound } from './korg-dsm1-disk.js';
import * as P from './korg-dsm1-params.js';

export const FORMAT = 'korg-dsm1-multisound', BITS = 12, SILENCE = 0x800;
const { M, WORDS, BANKS, PER_BANK, SOUND_AT, SOUND_SIZE, MS_SIZE, RATES, BLOCK, fnOf, soundsOf } = P;
const CHUNK = 2048, INTO = 512, SHORTEST = 16, NAME = 'DSM-1'; // words a message: 1.3 seconds out of the unit, 0.3 seconds into it
const upTo = (n) => Array.from({ length: n }, (_, i) => i), at = (i, o) => SOUND_AT + i * SOUND_SIZE + o;
const w3 = (d, p) => d[p] | (d[p + 1] << 8) | (d[p + 2] << 16), put3 = (d, p, v) => { d[p] = v; d[p + 1] = v >> 8; d[p + 2] = v >> 16; };
const wordsOf = (d) => w3(d, 8), used = (d) => d.slice(0, SOUND_AT + soundsOf(d) * SOUND_SIZE);
function sounds(d) {
  const list = soundsIn(d, wordsOf(d));
  if (!list) throw new Error('The settings of this multisound do not agree with its length. Its samples are not transferred.');
  return list;
}

// ------------------------------------------------------------------ files
const bytesOf = (values) => { const b = new Uint8Array(2 * values.length); values.forEach((v, i) => { b[2 * i] = v & 255; b[2 * i + 1] = v >> 8; }); return b; };
/** d: the settings; values: all words of the multisound. */
export function multisoundFiles(d, values, name) {
  const list = sounds(d).filter((s) => s.size), end = list.reduce((n, s) => Math.max(n, s.from + s.size), 0);
  const files = list.map((s) => { const file = `${name}-${String(s.i + 1).padStart(2, '0')}.wav`; return { name: file, bytes: soundWav(values, s), side: { sound: s.i + 1, file, words: s.size, rate: s.rate, check: checkOf(values.subarray(s.from, s.from + s.size)) } }; });
  const side = { format: FORMAT, version: 1, about: 'A multisound of a Korg DSM-1. Keep this file with the WAV files: with it they make the same multisound again.', name: P.msName(d), settings: toB64(used(d)), files: files.map((f) => f.side) };
  if (end < values.length) side.tail = toB64(bytesOf(values.subarray(end)));
  return [...files.map(({ name: n, bytes }) => ({ name: n, bytes })), { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
export function readSide(bytes) {
  let s; try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (s?.format !== FORMAT) return null;
  const bad = () => new Error('The settings file is from a newer version of the app, or is damaged.'), got = s.version <= 1 && Array.isArray(s.files) ? fromB64(s.settings) : [];
  const count = got[11] & 0x1f, d = new Uint8Array(MS_SIZE);
  if (!(count >= 1 && count <= P.SOUNDS) || got.length !== SOUND_AT + count * SOUND_SIZE) throw bad();
  d.set(got);
  const list = sounds(d).filter((x) => x.size), end = list.reduce((n, x) => n + x.size, 0), tail = fromB64(s.tail || '');
  if (wordsOf(d) > WORDS || end + tail.length / 2 !== wordsOf(d) || list.length !== s.files.length || !list.every((x, k) => s.files[k].sound === x.i + 1 && s.files[k].words === x.size && s.files[k].rate === x.rate)) throw bad();
  return { ...s, d, list, tail: Uint16Array.from({ length: tail.length / 2 }, (_, i) => (tail[2 * i] | (tail[2 * i + 1] << 8)) & 0xfff) };
}
/** Picked files -> { d, values, name, text } (a saved multisound) or { sound, name, note, apart, not } (any other sound). */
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
  const [f] = audio, note = loopInfo(f.bytes)?.note;
  return { name: f.name.replace(/\.[^.]*$/, ''), sound: await readSound(f.bytes), note: note >= 24 && note <= 108 ? note : null, apart: Boolean(side), not };
}
/** The settings of a sound for other samples in its place: size (its room) stays, the sound ends behind its own words. */
function resized(d, s, words, rate, loop) {
  const size = w3(d, at(s.i, 5)); setSound(d, s.i, s.from, words, loop); put3(d, at(s.i, 5), size);
  d[at(s.i, 17)] = (d[at(s.i, 17)] & 0x40) | rate; d[12] = P.highestShift(d); return d;
}
/** A multisound with one sound over all keys. rate: its place in RATES. */
export function newMultisound(name, words, rate, loop, note = null) {
  const d = P.withMsName(P.initMultisound(), String(name).trim().slice(0, P.NAME_LEN).trim() || 'SAMPLE');
  put3(d, 8, words); put3(d, at(0, 5), words); if (note !== null) d[at(0, 1)] = note;
  return resized(d, { i: 0, from: 0 }, words, rate, loop);
}
/** The settings behind a reversed sound: the part that was heard, backwards, once (a loop would hold it at its beginning). */
export function reversedSettings(data, s) {
  const d = Uint8Array.from(data), end = Math.min(s.size, Math.max(1, w3(d, at(s.i, 11)) + w3(d, at(s.i, 14)) - s.from)), start = Math.min(end - 1, Math.max(0, w3(d, at(s.i, 8)) - s.from));
  put3(d, at(s.i, 8), s.from + s.size - end); put3(d, at(s.i, 11), s.from + s.size - start - 1); put3(d, at(s.i, 14), 1); return d;
}

// ------------------------------------------------------------------ the unit (io: startTransfer's)
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const is = (...fns) => (b) => fns.includes(fnOf(b)), REFUSED = is(0x24);
const sameList = (a, b) => a.length === b.length && a.every((e, i) => e.name === b[i].name && e.words === b[i].words && e.start === b[i].start);
const endOf = (list) => list.reduce((n, e) => Math.max(n, e.start + e.words), 0), place = (bank, i) => P.msLabel(P.codeOf(bank, i));
async function ask(io, bytes, match, extra = 3000) {
  const answer = io.waitFor((b) => match(b) || REFUSED(b), extra + bytes.length * 0.4); io.send(bytes);
  const r = await answer; if (!r) throw new Error(`The ${NAME} did not answer. Make sure that both MIDI cables are connected and that the channel is correct.`);
  if (REFUSED(r) && !match(r)) throw new Error(`The ${NAME} refused the message. Put it in Play mode.`);
  return r;
}
async function done(io, bytes, what, rest = 40, fn = 0x23, extra = 3000) { if (fnOf(await ask(io, bytes, is(fn, 0x24), extra)) !== fn) throw new Error(`The ${NAME} refused ${what}.`); if (rest) await io.wait(rest); }
async function play(io, ctx) {
  for (let i = 0; i < 3; i++) { if ((await ask(io, M.mode(ctx), is(0x42)))[5] === 0) return; await done(io, M.play(ctx), 'Play mode'); }
  throw new Error(`The ${NAME} did not go to Play mode. Put it in Play mode on its panel.`);
}
const listIn = async (io, ctx, bank) => P.listOf(await ask(io, M.list(ctx, bank), (b) => fnOf(b) === 0x45 && b[5] === bank)).entries;
const settingsIn = async (io, ctx, code) => P.msOf(await ask(io, M.multisound(ctx, code), (b) => fnOf(b) === 0x44 && b[5] === code)).data;
/** The lists of all banks. */
async function look(io, ctx) { await play(io, ctx); const lists = []; for (const b of upTo(BANKS)) lists.push(await listIn(io, ctx, b)); return lists; }
/** A bank whose multisounds stand one behind the other, as the unit lays them out. */
function tidyBank(list, bank) { let n = 0; for (const e of list) { if (e.start !== n) n = Infinity; n += e.words; } if (n > WORDS) throw new Error(`The multisounds of bank ${bank + 1} do not stand one behind the other in the memory. Nothing was sent.`); }
async function readWords(io, ctx, bank, from, n, progress = () => {}) {
  const out = new Uint16Array(n);
  for (let k = 0; k < n; k += CHUNK) {
    const c = Math.min(CHUNK, n - k), q = M.pcm(ctx, bank, from + k, from + k + c), b = await ask(io, q, (x) => fnOf(x) === 0x43 && same(x.slice(5, 12), Uint8Array.from(q.slice(5, 12))), 3000 + c);
    out.set(P.wordsIn(b), k); progress(c);
  }
  return out;
}
async function writeWords(io, ctx, bank, from, values, progress = () => {}) {
  for (let k = 0; k < values.length; k += INTO) { const v = values.subarray(k, k + INTO); await done(io, M.wave(ctx, bank, from + k, v), 'the samples', 0); progress(v.length); }
}
/** The list first: with the settings behind it the voices get the right place (the unit works it out when the settings come). */
async function putEntry(io, ctx, bank, slot, list, was, d) {
  if (!sameList(list, was)) await done(io, M.setList(ctx, bank, list), 'the list of multisounds');
  if (d) await done(io, M.msDump(ctx, P.codeOf(bank, slot), d), 'the settings');
}
const time = (words) => { const s = words * 0.7e-3; return s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`; };
const LOSES = `The ${NAME} loses it at power-off. Save it to disk on the unit.`;

/** The actions of the Multisound page. stateOf(ctx): the editor's state of the unit; inTurn(run): one exchange after the other. */
export function sampleWav({ stateOf, inTurn }) {
  /** run(io, step): step(label)(words) moves the status line. -> what run gives; null: stopped or failed, and told. */
  async function transfer(api, title, direction, total, stopped, run) {
    let r = null;
    await inTurn(async () => {
      await api.g.client?.drain?.();
      await startTransfer(api.g, { title, direction, stopped, done: () => null, run: async (io) => { let n = 0; const step = (label) => (c) => { n += c; io.progress(n, total(), `${label}: ${wordsText(n)} of ${wordsText(total())} words`); }; r = await run(io, step); return true; } });
    });
    return r;
  }
  /** The page and the lists show what the unit holds now; code null: the page's multisound is no more. */
  const show = (api, bank, list, code, d) => {
    const s = stateOf(api.ctx); s.counts[bank] = list.length; s.api = api; list.forEach((e, i) => api.g.setSlotName?.('multisound', bank, i, e.name));
    if (code !== undefined) { s.ms = code ?? undefined; if (d) api.setData(d); } api.refresh?.();
  };
  const opened = (api) => { const n = stateOf(api.ctx).ms; if (n === undefined) throw new Error('First open a multisound from the list.'); return [n, ...P.slotOf(n)]; };
  /** The open multisound as the unit has it. */
  async function current(io, api) {
    const [n, bank, slot] = opened(api), lists = await look(io, api.ctx), e = lists[bank][slot]; if (!e) throw new Error(`The ${NAME} has no multisound ${P.msLabel(n)} now. Read the list again.`);
    const d = await settingsIn(io, api.ctx, n); if (wordsOf(d) !== e.words || e.start + e.words > WORDS) throw new Error('The settings of this multisound do not agree with the list of its bank. Its samples are not transferred.');
    sounds(d); return { n, bank, slot, lists, e, d };
  }
  async function unchanged(io, api, now) { const lists = await look(io, api.ctx); if (!lists.every((l, b) => sameList(l, now.lists[b]))) throw new Error(`The multisounds of the ${NAME} have changed in the meantime. Nothing was sent.`); }

  async function save(api) {
    const [n] = opened(api), words = wordsOf(api.data); let total = words;
    if (!await api.confirm('Save as WAV', `Reads multisound ${P.msLabel(n)}, "${P.msName(api.data)}", from the ${NAME}. ${wordsText(words)} words take ${time(words)}.`, 'Read')) return;
    const r = await transfer(api, `Reading "${P.msName(api.data)}"`, 'read', () => total, 'Stopped. Nothing was saved.', async (io, step) => {
      const c = await current(io, api); total = c.e.words; return { ...c, values: await readWords(io, api.ctx, c.bank, c.e.start, c.e.words, step('Reading')) };
    });
    if (!r) return;
    const name = safeFileName(P.msName(r.d).trim() || `multisound ${P.msLabel(n)}`), files = multisoundFiles(r.d, r.values, name);
    (api.save ?? downloadBlob)(zipBytes(files), `${name}.zip`, 'application/zip');
    show(api, r.bank, r.lists[r.bank], r.n, r.d);
    api.toast(`Saved ${files.length - 1} WAV file${files.length > 2 ? 's' : ''} in a ZIP file. Import WAV makes the same multisound from it.`, 'good', 10000);
  }

  /** job: { bank, slot, from, values, d, list (the bank's, behind it), fresh (free memory: nothing to keep) }. */
  async function write(api, job, now, title) {
    const { bank, slot, from, values, d, list, fresh } = job, was = now.lists[bank], total = (fresh ? 2 : 3) * values.length, code = P.codeOf(bank, slot);
    return transfer(api, title, 'send', () => total, 'Stopped. If the samples were already on their way, Put back restores the memory.', async (io, step) => {
      await unchanged(io, api, now); // (nothing may have moved while the dialogs were open)
      const kept = { bank, slot, from, list: was, after: list, d: slot < was.length ? await settingsIn(io, api.ctx, code) : null, values: null };
      if (!fresh) kept.values = await readWords(io, api.ctx, bank, from, values.length, step('Keeping a copy'));
      stateOf(api.ctx).kept = kept;
      await writeWords(io, api.ctx, bank, from, values, step('Sending'));
      const back = await readWords(io, api.ctx, bank, from, values.length, step('Checking')), wrong = back.reduce((k, v, i) => k + (v !== values[i] ? 1 : 0), 0);
      if (wrong) throw new Error(`${wordsText(wrong)} ${wrong > 1 ? 'words were' : 'word was'} read back different. The settings were not sent. Select Put back, then try again.`);
      return finish(io, api, bank, slot, list, was, d);
    });
  }
  async function finish(io, api, bank, slot, list, was, d) {
    await play(io, api.ctx); await putEntry(io, api.ctx, bank, slot, list, was, d);
    if (!sameList(await listIn(io, api.ctx, bank), list) || !P.sameMultisound(await settingsIn(io, api.ctx, P.codeOf(bank, slot)), d)) throw new Error('The settings were read back different. Select Put back.');
    return true;
  }
  /** The places for a new multisound: one for each bank with room. */
  const newPlaces = (lists, words) => upTo(BANKS).filter((b) => lists[b].length < PER_BANK && endOf(lists[b]) + words <= WORDS).map((b) => ({ bank: b, slot: lists[b].length, from: endOf(lists[b]), fresh: true, label: `New multisound ${place(b, lists[b].length)} (${wordsText(WORDS - endOf(lists[b]))} words free)` }));
  const withEntry = (list, p, name, words) => { const next = list.map((e) => ({ ...e })); next[p.slot] = { name, words, start: p.from }; return next; };
  const options = (places) => places.map((p, i) => ({ value: String(i), label: p.label }));

  async function load(api) {
    const picked = [];
    for (const f of await (api.pick ?? pickFiles)(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    if (!picked.length) return false;
    const r = await openPicked(picked), open = stateOf(api.ctx).ms; // the page's multisound: its sounds can be replaced
    const now = await transfer(api, 'Reading the multisounds', 'read', () => 1, 'Stopped. Nothing was sent.', async (io) => { const lists = await look(io, api.ctx), o = open === undefined ? null : P.slotOf(open); return { lists, open: o && lists[o[0]][o[1]] ? { bank: o[0], slot: o[1], d: await settingsIn(io, api.ctx, open) } : null }; });
    if (!now) return false;
    const { lists } = now; lists.forEach(tidyBank); let places, words, name = r.name, text, make;
    if (r.values) {
      words = r.values.length; text = r.text; places = newPlaces(lists, words);
      lists.forEach((l, bank) => l.forEach((e, slot) => { if (e.words === words || (slot === l.length - 1 && e.start + words <= WORDS)) places.push({ bank, slot, from: e.start, label: `Replace ${place(bank, slot)} ${e.name}` }); }));
      if (!places.length) throw new Error(`The multisound has ${wordsText(words)} words. No bank of the ${NAME} has room for it, and no multisound of this length to replace. Nothing was sent.`);
      make = () => ({ values: r.values, d: r.d });
    } else {
      const o = now.open, inside = o ? sounds(o.d).filter((s) => s.size >= SHORTEST) : [], most = Math.max(0, ...lists.filter((l) => l.length < PER_BANK).map((l) => WORDS - endOf(l)), ...inside.map((s) => s.size));
      if (most < SHORTEST) throw new Error(`The banks of the ${NAME} are full. Open a multisound first to replace one of its sounds.`);
      const x = await askNew(api, r, { model: NAME, words: most, bits: BITS, rates: RATES.map((k, v) => ({ hz: k * 1000, v })) }); if (!x) return false;
      let v = x.values; const loop = x.loop && x.loop.end > x.loop.start && !x.loop.alternate ? x.loop : null;
      if (v.length < SHORTEST) { const w = new Uint16Array(SHORTEST).fill(SILENCE); w.set(v); v = w; }
      words = v.length; text = `${x.text}${x.loop && !loop ? ' The loop of the file goes back and forth: it is left out.' : ''}${r.not}`; places = newPlaces(lists, words);
      for (const s of inside) if (s.size >= words) places.push({ bank: o.bank, slot: o.slot, s, from: lists[o.bank][o.slot].start + s.from, label: `Replace sound ${s.i + 1} of ${place(o.bank, o.slot)} ${lists[o.bank][o.slot].name}` });
      make = (p) => {
        if (!p.s) return { values: v, d: newMultisound(name, words, x.rate.v, loop, r.note) };
        const all = new Uint16Array(p.s.size).fill(SILENCE); all.set(v); return { values: all, d: resized(Uint8Array.from(o.d), p.s, words, x.rate.v, loop) };
      };
    }
    const biggest = Math.max(words, ...places.map((p) => p.s?.size ?? 0));
    const go = await api.form(`Send ${name}`, [{ key: 'place', label: 'Place', type: 'select', value: '0', options: options(places) }], 'Send',
      `The ${NAME} gets ${wordsText(words)} words. What they replace is read first, for Put back. The samples are read again after sending: ${time(3 * biggest)}. Do not play the ${NAME} until it is done.`);
    if (!go) return false;
    const p = places[Number(go.place) || 0], w = make(p), list = p.s ? lists[p.bank] : withEntry(lists[p.bank], p, P.msName(w.d), wordsOf(w.d));
    if (!await write(api, { ...p, ...w, list }, now, `Sending "${name}"`)) return false;
    show(api, p.bank, list, P.codeOf(p.bank, p.slot), w.d);
    api.toast(`"${P.msName(w.d)}" is in multisound ${place(p.bank, p.slot)}. ${text} ${LOSES}`, 'good', 14000); return true;
  }

  async function putBack(api) {
    const s = stateOf(api.ctx), k = s.kept;
    if (!k) { api.toast(`No samples were changed in the ${NAME} since it was connected.`, 'info', 4000); return false; }
    if (!await api.confirm('Put back', `Restores the samples and settings that were in the memory of the ${NAME} before the last change${k.values ? `: ${time(k.values.length)}` : ''}.`, 'Put back')) return false;
    const n = k.values?.length ?? 1;
    const r = await transfer(api, 'Putting back', 'send', () => n, 'Stopped. Select Put back again.', async (io, step) => {
      const list = (await look(io, api.ctx))[k.bank];
      if (!sameList(list, k.list) && !sameList(list, k.after)) throw new Error(`The multisounds of the ${NAME} have changed since then. Nothing was put back.`);
      if (k.values) await writeWords(io, api.ctx, k.bank, k.from, k.values, step('Sending'));
      if (k.values && !same(await readWords(io, api.ctx, k.bank, k.from, n), k.values)) throw new Error('The samples were read back different. Select Put back again.');
      await play(io, api.ctx); await putEntry(io, api.ctx, k.bank, k.slot, k.list, list, k.d); return true;
    });
    if (!r) return false;
    s.kept = null; const code = P.codeOf(k.bank, k.slot); show(api, k.bank, k.list, s.ms === code || k.d ? (k.d ? code : null) : undefined, k.d);
    api.toast(`Put back. The ${NAME} holds what it had before.`, 'good', 6000); return true;
  }

  /** A copy behind the last multisound of a bank, made by the unit itself. */
  async function copy(api) {
    opened(api);
    const now = await transfer(api, 'Reading the multisounds', 'read', () => 1, 'Stopped. Nothing was sent.', (io) => current(io, api)); if (!now) return false;
    now.lists.forEach(tidyBank); const words = now.e.words, places = newPlaces(now.lists, words);
    if (!places.length) throw new Error(`No bank of the ${NAME} has room for ${wordsText(words)} words more.`);
    const go = await api.form(`Copy "${now.e.name}"`, [{ key: 'place', label: 'Place', type: 'select', value: '0', options: options(places) }], 'Copy', `The ${NAME} copies the multisound in its memory. Nothing is replaced. This function is not in the manual. Do not play the ${NAME} until it is done.`); if (!go) return false;
    const p = places[Number(go.place) || 0], list = withEntry(now.lists[p.bank], p, now.e.name, words), rest = words % BLOCK, edge = Math.min(words, BLOCK);
    const r = await transfer(api, `Copying "${now.e.name}"`, 'send', () => 1, 'Stopped. Put back takes the copy off the list.', async (io) => {
      await unchanged(io, api, now); stateOf(api.ctx).kept = { bank: p.bank, slot: p.slot, from: p.from, list: now.lists[p.bank], after: list, d: null, values: null };
      // the unit copies in blocks and, to a place that is not lower, from the end: a first block that would begin before the bank goes over MIDI
      const first = p.from >= now.e.start && rest && now.e.start + rest < BLOCK ? rest : 0;
      if (first) await writeWords(io, api.ctx, p.bank, p.from, await readWords(io, api.ctx, now.bank, now.e.start, first));
      if (words > first) await done(io, M.copyWave(api.ctx, { bank: now.bank, start: now.e.start + first }, { bank: p.bank, start: p.from + first }, words - first), 'to copy', 0, 0x25, 20000);
      for (const o of new Set([0, words - edge])) if (!same(await readWords(io, api.ctx, now.bank, now.e.start + o, edge), await readWords(io, api.ctx, p.bank, p.from + o, edge))) throw new Error('The copy was read back different. It is not on the list of the unit.');
      return finish(io, api, p.bank, p.slot, list, now.lists[p.bank], now.d);
    });
    if (!r) return false;
    show(api, p.bank, list, P.codeOf(p.bank, p.slot), now.d); api.toast(`The copy is in multisound ${place(p.bank, p.slot)}. ${LOSES}`, 'good', 8000); return true;
  }

  /** One sound backwards, turned round by the unit itself. */
  async function reverse(api) {
    const [n] = opened(api), list = sounds(api.data).filter((s) => s.size > 1);
    const go = await api.form('Reverse a sound', [{ key: 'sound', label: 'Sound', type: 'select', value: '0', options: list.map((s, i) => ({ value: String(i), label: `Sound ${s.i + 1}: ${wordsText(s.size)} words` })) }], 'Reverse',
      `The ${NAME} turns the sound round in its memory. It then plays once, without a loop. Put back restores it. This function is not in the manual.`); if (!go) return false;
    const s = list[Number(go.sound) || 0]; let d, bank, now;
    const r = await transfer(api, `Reversing sound ${s.i + 1}`, 'send', () => 2 * s.size, 'Stopped. If the sound was already reversed, Put back restores it.', async (io, step) => {
      now = await current(io, api); if (!same(used(now.d), used(api.data))) throw new Error('The page does not show what the unit holds. Click Edit on the multisound again.');
      ({ bank } = now); d = reversedSettings(now.d, s); const from = now.e.start + s.from, was = await readWords(io, api.ctx, bank, from, s.size, step('Keeping a copy'));
      stateOf(api.ctx).kept = { bank, slot: now.slot, from, list: now.lists[bank], after: now.lists[bank], d: now.d, values: was };
      await done(io, M.reverseWave(api.ctx, bank, from, s.size), 'to reverse', 0, 0x25, 30000);
      const back = await readWords(io, api.ctx, bank, from, s.size, step('Checking')); if (!back.every((v, i) => v === was[s.size - 1 - i])) throw new Error('The sound was read back different. Select Put back.');
      return finish(io, api, bank, now.slot, now.lists[bank], now.lists[bank], d);
    });
    if (!r) return false;
    show(api, bank, now.lists[bank], n, d); api.toast(`Sound ${s.i + 1} plays backwards. ${LOSES}`, 'good', 8000); return true;
  }
  const needs = ['sysex', 'reply'], disabled = (g) => (stateOf(g.ctx).ms === undefined ? 'First open a multisound from the list' : null);
  return [
    { label: 'Save as WAV…', title: 'The samples of this multisound as WAV files, with a file of its settings', needs, disabled, run: save },
    { label: 'Import WAV…', title: 'A WAV or AIFF file, or the ZIP file of Save as WAV, goes into the wave memory', needs, run: load },
    { label: 'Copy to…', title: 'The unit copies this multisound into the free memory of a bank', needs, disabled, run: copy },
    { label: 'Reverse sound…', title: 'The unit turns one sound of this multisound round', needs, disabled, run: reverse },
    { label: 'Put back', title: 'Restore what the last import, copy or reverse changed', needs, run: putBack },
  ];
}
