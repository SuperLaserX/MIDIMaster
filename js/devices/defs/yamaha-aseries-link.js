// Yamaha A3000, A4000, A5000: what the pages of one unit share about the unit on the cable: the names in it and how it is asked. No DOM.
import { make as wire } from './yamaha-aseries-wire.js';
import { each } from './yamaha-aseries-models.js';

export const make = each((M) => {
const W = wire(M);
const NAME = M.name, LISTS = { sample: 'samples', bank: 'banks' }, BYTES_MS = 3.125;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15, three = (n) => String(n).padStart(3, '0'), wait = (ms) => new Promise((k) => { setTimeout(k, ms); });
/** What is known of the unit. cat: the names in it; names: the program names read so far; asked: a sample that is read again after a change. */
const cur = { g: null, cat: null, program: 0, sample: 0, bank: 0, names: Array(W.PROGRAMS).fill(''), asked: null };
const silent = () => new Error(`The ${NAME} does not answer. Connect its MIDI IN and MIDI OUT and check the device number.`);
/** Bulk Protect is on after each start; it takes this message all the same. */
const open = (ctx) => W.protect(false, dev(ctx));
/** It looks the names of what came up when no message came for about 1.5 s. */
const SETTLE = { ms: 2600 };
/** A request for a program, bank or sample that has just come in, before the unit has put it together, stops its MIDI until it is switched off
 *  (seen in its OS). So the time of the last one is kept, and whoever asks waits. */
const last = { end: -1e6 };
function noteBulk(bytes, now = performance.now()) { last.end = Math.max(last.end, now) + bytes / BYTES_MS; }
const stillBusy = (now = performance.now()) => Math.max(0, last.end + SETTLE.ms - now);
const free = async (g, pause) => { if (g.demo) return; for (let t; (t = stillBusy()) > 0;) await pause(Math.min(t, 400)); };
async function busy(api, f) { try { return await f(); } finally { api.g.setBusy?.(0); } }
const fits = (raw, tag, name, join) => { if (raw[3] !== 0x7a) return null; const x = W.parse(raw), p = join ? join(x) : x; return p?.tag === tag && (tag === 'OL' || tag === 'SY' || p.name === W.clean(name).slice(0, 16).trimEnd()) ? p : null; };
/** One object of the unit, or null: it has none of that name. The list of objects comes with 34 bytes for each. */
async function ask(g, tag, name = '', timeout = 4000) {
  await free(g, wait); let got = null; try { await g.client.request(W.ask(tag, name, dev(g.ctx)), { match: (_m, raw) => !!(got = fits(raw, tag, name)), timeout }); } catch (err) { if (err.cancelled) throw err; return null; } seen = performance.now(); return got;
}
let seen = -1e6;
/** A program: one of 999 samples is 36 s on the cable. So it is looked first whether the unit is there. */
const PROGRAM_MS = 45000;
async function askProgram(g, name) { if (performance.now() - seen > 15000 && !await ask(g, 'SY', '', 2500) && !await ask(g, 'SY', '', 2500)) throw silent(); return ask(g, 'PG', name, PROGRAM_MS); }
/** The same inside a transfer; words: how long the wave is at most. */
async function askIn(io, g, tag, name, words = 0) {
  await free(g, (ms) => io.wait(ms)); let got = null; const join = W.joiner(), p = io.waitFor((raw) => !!(got = fits(raw, tag, name, join)), 5000 + (4 * words) / BYTES_MS * 1.2); io.send(W.ask(tag, name, dev(g.ctx))); await p; return got?.data ?? null;
}
function setCatalog(list) {
  const was = cur.cat, of = (t) => list.filter((x) => x.type === t).map((x) => x.name); cur.cat = { samples: of(W.SP), banks: of(W.SB), waves: of(W.WD), sequences: of(W.SQ) };
  for (const [k, l] of Object.entries(LISTS)) { const i = cur.cat[l].indexOf(was?.[l][cur[k]]); cur[k] = i >= 0 ? i : Math.max(0, Math.min(cur.cat[l].length - 1, cur[k])); } return cur.cat;
}
/** The names of everything in the unit. */
async function catalog(api) {
  cur.g = api.g; if (!await ask(api.g, 'SY', '', 2500) && !await ask(api.g, 'SY', '', 2500)) throw silent(); const l = await ask(api.g, 'OL', '', 60000); if (!l) throw silent(); return setCatalog(l.list);
}
/** Sends messages in a transfer and waits as long as they are on the cable. */
async function sendIn(io, g, msgs, label = '') {
  const total = msgs.reduce((a, m) => a + m.length, 0); let done = 0;
  for (const m of msgs) { io.send(m); if (m[3] === 0x7a && !g.demo) noteBulk(m.length); const ms = g.demo ? 5 : m.length / BYTES_MS + 5, t0 = performance.now(); for (;;) { const left = ms - (performance.now() - t0); if (left <= 0) break; io.progress(Math.round(done + m.length * (1 - left / ms)), total, label); await io.wait(Math.min(400, left)); } done += m.length; io.progress(done, total, label); }
}

return { BYTES_MS, LISTS, NAME, PROGRAM_MS, SETTLE, ask, askIn, askProgram, busy, catalog, cur, dev, noteBulk, open, sendIn, setCatalog, silent, stillBusy, three, wait };
});
