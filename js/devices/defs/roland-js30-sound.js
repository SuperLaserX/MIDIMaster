// The sounds of the JS-30 as WAV files and back, by the MIDI Sample Dump Standard (16 bits, 40 words in a packet). From its manual alone: which number a
// sound gets that is sent to it is not written there, so the editor sends only to an empty one, and looks afterwards where the sound is.
// The object: how it loops (0 on, 1 both ways, 2 off), rate, loop start, loop end (3 bytes each, 7 bits, low ones first), then the words, low byte first.
import { wavOf, openOne, askNew, checkOf, toB64, fromB64, wordsText, PICK } from '../../core/sample/keep.js';
import { SampleDump, sdsTransferSeconds, SDS_MAX_SAMPLES } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { RATES, SAMPLE, EACH, COUNT, isEmpty, inRam, segments, sampleNo, sampleOf, rateOf, pointAt } from './roland-js30-model.js';

export const HEAD = 10, FORMAT = 'roland-js30-sample', FAMILY = 'roland-js30-sound', MOST = SDS_MAX_SAMPLES;
const MID = 0x8000, N = 'JS-30', u21 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], at21 = (b, o) => b[o] | (b[o + 1] << 7) | (b[o + 2] << 14);
export const lengthOf = (d) => (d.length - HEAD) >> 1;
export const wordAt = (d, i) => d[HEAD + 2 * i] | (d[HEAD + 2 * i + 1] << 8);
export function soundFrom({ type = 2, rate = 44100, start = 0, end = 0 }, words) {
  const d = new Uint8Array(HEAD + 2 * words.length), last = Math.max(0, words.length - 1), e = Math.min(end || last, last);
  d.set([type, ...u21(rate), ...u21(Math.min(start, e)), ...u21(e)]); words.forEach((w, i) => { d[HEAD + 2 * i] = w & 255; d[HEAD + 2 * i + 1] = w >> 8; }); return d;
}
export const headOf = (d) => ({ type: d[0], rate: at21(d, 1), start: at21(d, 4), end: at21(d, 7) });
export const wordsOf = (d) => Uint16Array.from({ length: lengthOf(d) }, (_, i) => wordAt(d, i));
export const firstSound = () => soundFrom({}, new Uint16Array(400).fill(MID));
const peakOf = (d) => { let p = 0; for (let i = 0, n = lengthOf(d); i < n; i++) p = Math.max(p, Math.abs(wordAt(d, i) - MID)); return Math.round((p * 100) / MID); };
const seconds = (d) => (lengthOf(d) / headOf(d).rate).toFixed(2);
export const titleOf = (d) => `${seconds(d)} s, peak ${peakOf(d)}%`;
const time = (words) => { const t = sdsTransferSeconds(words) * 1.2; return t < 1.5 ? 'about 1 second' : t < 90 ? `about ${Math.round(t)} seconds` : `about ${Math.round(t / 60)} minutes`; };

/** The WAV file and its JSON file. settings: the 56 bytes of the sample on the unit, or null. */
export function soundFiles(d, name, settings = null) {
  const h = headOf(d), v = wordsOf(d), side = { format: FORMAT, version: 1, about: `A sample of a Roland ${N}. Keep this file with the WAV file: with it the WAV file makes the same sample again.`, family: FAMILY, model: N, file: `${name}.wav`, rate: h.rate, bits: 16, words: v.length, check: checkOf(v), head: toB64(d.subarray(0, HEAD)), ...(settings ? { settings: toB64(settings) } : {}) };
  return [{ name: side.file, bytes: wavOf(v, h.rate, h.type < 2 && h.end > h.start ? { start: h.start, end: h.end, alternate: h.type === 1 } : null, 16) }, { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
function readSide(bytes) {
  let s; try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } if (s?.format !== FORMAT) return null;
  const bad = new Error('The settings file is from a newer version of the app, or is damaged.'); if (s.version !== 1 || !(s.words > 0) || !(s.rate > 0) || !s.head) throw bad;
  const head = fromB64(s.head), settings = s.settings ? fromB64(s.settings) : null; if (head.length !== HEAD || head.some((v) => v > 127) || (settings && (settings.length !== SAMPLE || settings.some((v) => v > 15)))) throw bad;
  return { ...s, head, settings };
}

function drawSound(d) {
  const NS = 'http://www.w3.org/2000/svg', el = (tag, o) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(o)) e.setAttribute(k, v); return e; };
  const W = 512, H = 96, n = lengthOf(d), step = n / W, h = headOf(d), box = document.createElement('div'); let path = '';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `The sample, ${titleOf(d)}` }); svg.style.cssText = 'display:block;width:100%;height:96px';
  for (let x = 0; x < W; x++) {
    let lo = MID, hi = MID; const a = Math.floor(x * step), e = Math.max(a + 1, Math.floor((x + 1) * step)), jump = Math.max(1, (e - a) >> 8);
    for (let i = a; i < e && i < n; i += jump) { const v = wordAt(d, i); if (v < lo) lo = v; if (v > hi) hi = v; }
    path += `M${x + 0.5} ${(H - (hi * H) / 65536 - 0.4).toFixed(1)}V${(H - (lo * H) / 65536 + 0.4).toFixed(1)}`;
  }
  svg.append(el('path', { d: path, stroke: 'currentColor', fill: 'none' }));
  if (h.type < 2) for (const v of [h.start, h.end]) svg.append(el('path', { d: `M${(v / step).toFixed(1)} 0V${H}`, stroke: 'var(--accent, #3b82f6)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', fill: 'none' }));
  box.append(svg); return box;
}

// ------------------------------------------------------------------ the page
/** U: the editor kit (roland-td-early.js); dev(ctx): the device ID. */
export function soundObject({ U, dev }) {
  const cur = { n: EACH }, held = new WeakMap(), kept = (g) => { const at = g.loadedKeys ?? g; if (!held.has(at)) held.set(at, {}); return held.get(at); };
  const SILENT = `The ${N} did not answer. Connect its MIDI IN and MIDI OUT, and check the Basic MIDI channel (Connect page).`;
  async function transfer(api, title, direction, fn) {
    let out = null;
    const r = await startTransfer(api.g, { title, direction, stopped: 'Stopped.', done: () => null, run: async (io) => {
      const sds = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else api.g.transport.send(Uint8Array.from(b)); }, on: (e, f) => api.g.transport.on(e, f) }, dev(api.g.ctx));
      io.signal.addEventListener?.('abort', () => sds.cancel(), { once: true });
      out = await fn(sds, (f, words) => io.progress(Math.round(f * words), words, `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`)); return true;
    } });
    return r && out;
  }
  const settingsOf = (api, n) => U.readObject(api.g, 'sample', n);

  async function read(api) {
    const n = cur.n, d = await settingsOf(api, n); if (isEmpty(d)) throw new Error(`Sample ${sampleNo(n)} is empty.`);
    const got = await transfer(api, `Reading sample ${sampleNo(n)}`, 'read', async (sds, progress) => {
      let r, words = 0; try { r = await sds.receive(n, (f) => progress(f, words || (words = pointAt(d, 0x24) + 1))); } catch (e) { throw /No dump header/.test(e.message) ? new Error(SILENT) : e; }
      if (r.missing) throw new Error('The sample is not complete. Read it again.');
      return soundFrom({ type: r.loop ? 0 : 2, rate: RATES.reduce((a, b) => (Math.abs(b - r.sampleRate) < Math.abs(a - r.sampleRate) ? b : a)), start: r.loopStart, end: r.loopEnd }, Uint16Array.from(r.samples, (v) => v + MID));
    });
    if (!got) throw new Error('Stopped. Nothing was changed.');
    Object.assign(kept(api.g), { settings: d, n, own: { check: checkOf(wordsOf(got)), settings: d } }); return got;
  }
  /** The samples of the memory, read one by one. */
  async function lookAt(api) { const l = []; try { for (let i = EACH; i < COUNT; i++) { api.g.setBusy?.(1, `Reading the sample list: ${i - EACH + 1} of ${EACH}`); l[i] = await settingsOf(api, i); } } finally { api.g.setBusy?.(0); } return l; }

  async function send(api) {
    const d = Uint8Array.from(api.data), h = headOf(d), words = lengthOf(d), before = await lookAt(api), n = before.findIndex((x) => x && isEmpty(x));
    if (n < 0) throw new Error(`All ${EACH} samples of the ${N} are in use. Delete one there first (2ND FUNCTION and RECOVER).`);
    if (!await api.confirm('Send sample', `This becomes a new sample of the ${N} and replaces nothing. ${wordsText(words)} words take ${time(words)}. The ${N} loses its samples when it is switched off.`, 'Send')) return false;
    const pcm = Int16Array.from(wordsOf(d), (v) => v - MID);
    const ok = await transfer(api, 'Sending the sample', 'send', async (sds, progress) => {
      try { await sds.send(pcm, { number: n, sampleRate: h.rate, loop: h.type < 2, alternate: h.type === 1, loopStart: h.start, loopEnd: h.end, onProgress: (f) => progress(f, words), strict: SILENT }); } catch (e) { throw /rejected/.test(e.message) ? new Error(`The ${N} did not take the sample. Its memory can be full: REMAIN TIME shows what is free.`) : e; }
      return true;
    }); if (!ok) return false;
    const after = await lookAt(api), at = after.findIndex((x, i) => x && isEmpty(before[i]) && !isEmpty(x));
    if (at < 0) throw new Error(`The sample was sent, but the ${N} shows no new one. Look for it there with PLAY and the pads.`);
    const own = kept(api.g).own; // the same sample as one that was saved: its key and its tempo go with it
    if (own?.settings && own.check === checkOf(wordsOf(d))) { const to = after[at].slice(); for (const [i, k] of [[0x22, 2], [0x2c, 4]]) to.set(own.settings.subarray(i, i + k), i); const M = U.M; for (const m of M.changes('sample', at, after[at], to, dev(api.g.ctx))) await api.g.client.send(m); }
    cur.n = at; api.refresh?.(); api.toast(`It is sample ${sampleNo(at)} now. Select it in a zone to play it. Save it to a disk on the unit to keep it.`, 'good', 9000); return true;
  }
  function save(api) {
    const k = kept(api.g), name = safeFileName(`${N} ${sampleNo(cur.n)}`), settings = k.n === cur.n ? k.settings : null;
    (api.save ?? downloadBlob)(zipBytes(soundFiles(api.data, name, settings)), `${name}.zip`, 'application/zip');
    api.toast(`Saved the sample as WAV in a ZIP file. Keep ${name}.json with the WAV file: it makes the same sample again.`, 'good', 8000);
  }
  async function load(api) {
    const files = await (api.pick ?? pickFiles)(PICK, true); if (!files.length) return;
    const picked = []; for (const f of files) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    const r = await openOne(picked, { readSide, mine: (x) => x.family === FAMILY, words: MOST, bits: 16 }), not = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : ''; let d, text;
    if (r.values) { const h = headOf(r.side.head); d = soundFrom(h, r.values); d.set(r.side.head); text = r.changed ? 'The changed sample, with the settings it was saved with.' : 'The same sample as the one that was saved.'; } else {
      const x = await askNew(api, r, { model: N, words: MOST, rates: [...RATES].sort((a, b) => b - a).map((hz) => ({ hz, text: time })), bits: 16 }); if (!x) return;
      const l = x.loop && x.loop.end > x.loop.start ? x.loop : null; d = soundFrom({ type: l ? (l.alternate ? 1 : 0) : 2, rate: x.rate.hz, start: l?.start ?? 0, end: l?.end ?? 0 }, x.values); text = x.text;
    }
    Object.assign(kept(api.g), { own: r.values ? { check: checkOf(r.values), settings: r.side.settings } : null, settings: null, n: -1 });
    api.setData(d); api.refresh?.(); api.toast(`Imported "${r.name}". ${text}${not} Send sample puts it into the ${N}.`, 'good', 12000);
  }

  const noSound = (g) => (g.loadedKeys?.has('sound') ? null : 'Read or import a sample first');
  const fact = (key, label, value, help) => ({ key, label, help, group: 'Sound', readOnly: true, generator: false, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(value(d))]] }) });
  return {
    cur,
    object: {
      key: 'sound', page: 'Sounds', icon: '∿', label: 'Sound', autoLoad: false, fetchOnOpen: false, notLive: true, generator: false, init: firstSound, cols: 4, name: () => '',
      target: { label: 'Sample', title: `The sample of the ${N} that Read takes`, options: () => Array.from({ length: COUNT }, (_, i) => [i, sampleNo(i)]), value: () => cur.n, set: (v) => { cur.n = Number(v); } },
      fetch: read,
      params: [
        fact('length', 'Length', (d) => `${wordsText(lengthOf(d))} words, 16 bit`), fact('time', 'Lasts', (d) => `${seconds(d)} s at ${headOf(d).rate / 1000} kHz`), fact('peak', 'Peak', (d) => `${peakOf(d)}%`, 'The loudest point; 100% is as loud as it stores'),
        fact('loop', 'Loop', (d) => { const h = headOf(d); return h.type === 2 ? 'OFF' : `${wordsText(h.start)} to ${wordsText(h.end)}${h.type === 1 ? ', both ways' : ''}`; }), fact('dump', 'Reading or sending', (d) => time(lengthOf(d)), 'Each way, over a MIDI cable'),
      ],
      groupInfo: { Sound: { wide: true, envelope: false, draw: ({ data }) => drawSound(data) } },
      note: `One second of sound at 44.1 kHz takes about 50 seconds each way. The ${N} loses its samples when it is switched off: save them as WAV or on its disk.`,
      actions: [
        { label: 'Send sample', title: 'Send this sound as a new sample. It replaces nothing', sends: true, disabled: noSound, run: send },
        { label: 'Import WAV', title: 'Load a WAV or AIFF file, or a ZIP file of Save as WAV, into this page', run: load },
        { label: 'Save as WAV', title: 'Save this sound as a WAV file with its loop, and its settings beside it', disabled: noSound, run: save },
      ],
      toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: titleOf(d), extra: { family: FAMILY, sample: toBase64(d), match: hashBytes(d) } }),
      fromCommon(c, base) {
        const r = emptyReport(); if (c?.extra?.family === FAMILY && c.extra.sample) { r.mapped.push('the whole sample'); return { data: fromBase64(c.extra.sample), report: r }; }
        r.dropped.push('samples of another model (they do not translate)'); return { data: Uint8Array.from(base?.length ? base : firstSound()), report: r };
      },
    },
  };
}

// ------------------------------------------------------------------ the unit's side, for demo mode: a new sample goes into the first empty number
/** records: the 72 blocks of settings; first: { number: { words, rate } }. */
export function simulateDumps(records, first, dev) {
  const sound = new Map(Object.entries(first).map(([n, x]) => [Number(n), x])), reply = (op, ...l) => Uint8Array.from([0xf0, 0x7e, dev, op, ...l, 0xf7]); let out = null, into = null;
  const packet = () => { if (out.at >= out.words.length) { out = null; return []; } const b = [0x7e, dev, 2, out.k++ & 127]; for (let i = 0; i < 40; i++) { const v = out.words[out.at + i] ?? MID; b.push(v >> 9, (v >> 2) & 127, (v & 3) << 5); } out.at += 40; return [Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0) & 127, 0xf7])]; };
  return { sound, handle(b) {
    if (b[2] !== dev) return [];
    if (b[3] === 3) { const n = b[4] | (b[5] << 7), d = records[n], x = sound.get(n); if (!x || isEmpty(d)) return []; out = { words: x.words, at: 0, k: 0 }; return [reply(1, b[4], b[5], 16, ...u21(Math.round(1e9 / rateOf(d))), ...u21(x.words.length), ...u21(pointAt(d, 8)), ...u21(pointAt(d, 16)), x.loop ? 0 : 0x7f)]; }
    if (b[3] === 1) { const n = records.findIndex((d, i) => i >= EACH && isEmpty(d)), words = at21(b, 10), used = records.reduce((a, d) => a + (inRam(d) ? segments(d) : 0), 0), segs = Math.ceil(words / 9216); if (n < 0 || used + segs > 113 || at21(b, 16) >= words) return [reply(0x7d, 0)]; into = { n, segs, seg: used, words: new Uint16Array(words), at: 0, rate: 1e9 / at21(b, 7), start: at21(b, 13), loop: b[19] !== 0x7f }; return [reply(0x7f, 0)]; }
    if (b[3] === 2 && into) {
      for (let i = 0; i < 40 && into.at < into.words.length; i++) into.words[into.at++] = (b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5);
      if (into.at >= into.words.length) { const rate = RATES.reduce((a, r) => (Math.abs(r - into.rate) < Math.abs(a - into.rate) ? r : a)); records[into.n].set(sampleOf({ words: into.words.length, seg: into.seg, segs: into.segs, rate, loop: into.loop ? into.start : 0 })); sound.set(into.n, { words: into.words, loop: into.loop }); into = null; }
      return [reply(0x7f, b[4])];
    }
    if (b[3] === 0x7f && out) return packet(); if (b[3] === 0x7e && out) { out.at = Math.max(0, out.at - 40); out.k--; return packet(); } if (b[3] === 0x7d) out = into = null; return [];
  } };
}
