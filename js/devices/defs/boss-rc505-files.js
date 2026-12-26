// Boss RC-505: the two text files of its drive (ROLAND/DATA/MEMORY.RC0 and SYSTEM.RC0) and the measures and tempo of its loops, as its own OS 2.01 reads,
// writes and works them out (tools/boss/rc/files.py runs that code; tests/boss-rc505.vectors.json). A file is changed in place: what is not known here stays.
import * as D from './boss-rc505-data.js';

export const MEMORIES = 99, TRACKS = 5, NAME = 12, RATE = 44100;
export const MEMORY_FILE = 'DATA/MEMORY.RC0', SYSTEM_FILE = 'DATA/SYSTEM.RC0', LIMIT = { [MEMORY_FILE]: 0x1a0000, [SYSTEM_FILE]: 0x8000 };
const latin = new TextDecoder('latin1');
export const decode = (b) => latin.decode(b);
export const encode = (t) => Uint8Array.from(t, (c) => c.charCodeAt(0));

// ---------------------------------------------------------------- values: two bytes each (a loop's length: four), high byte first
function table(groups) {
  const slots = [], by = new Map(); let at = 0;
  groups.forEach(([group, kind]) => D.KINDS[kind].forEach(([tag, lo, hi, first, list]) => { const size = hi > 0xffff ? 4 : 2, s = { group, tag, lo, hi, first, list, at, size, n: slots.length }; at += size; slots.push(s); by.set(`${group}.${tag}`, s); }));
  return { slots, by, size: at, groups: groups.map(([g]) => g) };
}
export const MEM = table(D.MEMORY), SYS = table(D.SYSTEM);
export const slot = (key, t = MEM) => { const s = t.by.get(key); if (!s) throw new Error(`no value ${key}`); return s; };
export const get = (d, key, t = MEM) => { const s = typeof key === 'string' ? slot(key, t) : key; let v = 0; for (let i = 0; i < s.size; i++) v = v * 256 + d[s.at + i]; return v; };
export function put(d, key, v, t = MEM) { const s = typeof key === 'string' ? slot(key, t) : key; v = Math.max(s.lo, Math.min(s.hi, Math.round(v))); for (let i = s.size - 1; i >= 0; i--) { d[s.at + i] = v % 256; v = Math.floor(v / 256); } return d; }
export function make(t = MEM) { const d = new Uint8Array(t.size); t.slots.forEach((s) => put(d, s, s.first)); return d; }
const letters = Array.from({ length: NAME }, (_, i) => `NAME.C${String(i + 1).padStart(2, '0')}`);
export const nameOf = (d) => letters.map((k) => String.fromCharCode(get(d, k))).join('').trimEnd();
export function setName(d, t) { const s = String(t ?? '').padEnd(NAME); letters.forEach((k, i) => { const c = s.charCodeAt(i); put(d, k, c >= 32 && c < 127 ? c : 32); }); return d; }
export function makeMemory(name) { const d = make(); return name == null ? d : setName(d, name); }

// ---------------------------------------------------------------- text
const part = (text, tag) => { const a = text.indexOf(`<${tag}>`); if (a < 0) return null; const from = a + tag.length + 2, to = text.indexOf(`</${tag}>`, from); return to < 0 ? null : { from, to }; };
/** The values of a piece of a file; those missing or out of range get the first value, as the unit does. */
export function readPart(text, t = MEM) {
  const d = make(t);
  for (const g of t.groups) {
    const p = part(text, g); if (!p) continue;
    for (const m of text.slice(p.from, p.to).matchAll(/<(\w+)>\s*([+-]?\d+)\s*<\/\1>/g)) { const s = t.by.get(`${g}.${m[1]}`), v = Number(m[2]); if (s && v >= s.lo && v <= s.hi) put(d, s, v); }
  }
  return d;
}
/** The piece with the values of d in it; values and groups that are missing are added at the end. */
export function patchPart(text, d, t = MEM) {
  for (const g of t.groups) {
    const slots = t.slots.filter((s) => s.group === g), p = part(text, g);
    if (!p) { text += `<${g}>\n${slots.map((s) => `\t<${s.tag}>${get(d, s)}</${s.tag}>\n`).join('')}</${g}>\n`; continue; }
    const seen = new Set(); let body = text.slice(p.from, p.to).replace(/<(\w+)>[^<]*<\/\1>/g, (all, tag) => { const s = t.by.get(`${g}.${tag}`); if (!s) return all; seen.add(tag); return `<${tag}>${get(d, s)}</${tag}>`; });
    slots.forEach((s) => { if (!seen.has(s.tag)) body += `\t<${s.tag}>${get(d, s)}</${s.tag}>\n`; });
    text = text.slice(0, p.from) + body + text.slice(p.to);
  }
  return text;
}
const HEAD = '<?xml version="1.0" encoding="utf-8"?>\n<database name="RC-505" revision="2">\n', END = '</database>\n';
export const isRc505 = (text) => /^\s*<\?xml[^>]*>\s*<database\s+name="RC-505"/.test(text.slice(0, 200));
/** A MEMORY.RC0 of these memories. */
export const memoryText = (list) => HEAD + list.map((d, k) => `<mem id="${k}">\n${patchPart('', d)}</mem>\n`).join('') + END;
export const systemText = (s, now) => `${HEAD}<sys>\n${patchPart('', s, SYS)}${patchPart('', now)}</sys>\n${END}`;
function block(text, k) {
  const m = new RegExp(`<mem id="0*${k}">`).exec(text), to = m ? text.indexOf('</mem>', m.index) : -1; if (to < 0) return null;
  return { from: m.index + m[0].length, to };
}
export const readMemory = (text, k) => { const b = block(text, k); return b ? readPart(text.slice(b.from, b.to)) : null; };
/** The names, tempos and loops of all memories, for a list. */
export function readAll(text) { return Array.from({ length: MEMORIES }, (_, k) => readMemory(text, k)); }
export function writeMemory(text, k, d) {
  const b = block(text, k); if (!b) throw new Error(`Memory ${k + 1} is not in the file: it may be damaged. Nothing was written.`);
  return checked(MEMORY_FILE, text.slice(0, b.from) + patchPart(text.slice(b.from, b.to), d) + text.slice(b.to));
}
const sysBlock = (text) => { const p = part(text, 'sys'); if (!p) throw new Error('SYSTEM.RC0 is not as an RC-505 writes it.'); return p; };
/** SYSTEM.RC0: the setup, and a copy of the memory in use. */
export function readSystem(text) { const p = sysBlock(text), t = text.slice(p.from, p.to); return { setup: readPart(t, SYS), now: readPart(t) }; }
export function writeSystem(text, { setup, now }) {
  const p = sysBlock(text); let t = text.slice(p.from, p.to); if (setup) t = patchPart(t, setup, SYS); if (now) t = patchPart(t, now);
  return checked(SYSTEM_FILE, text.slice(0, p.from) + t + text.slice(p.to));
}
function checked(file, text) { if (text.length > LIMIT[file]) throw new Error(`${file} would be larger than the RC-505 reads. Nothing was written.`); return text; }

// ---------------------------------------------------------------- loops
export const wavFolder = (k, t) => `WAVE/${String(k + 1).padStart(3, '0')}_${t + 1}`;
export const wavName = (k, t) => `${String(k + 1).padStart(3, '0')}_${t + 1}.WAV`;
export const MIN_FRAMES = 0xa56, MAX_FRAMES = 0x20000000;
const MINUTE = 6615000; // a sixteenth at 1.0 BPM has this many samples / 10
/** Sixteenths in a measure of the beat list ("4/4", "7/8"). */
export const sixteenths = (beat) => { const [n, of] = D.LISTS[slot('RHYTHM.Bt').list - 1].split('|')[beat].split('/').map(Number); return of === 4 ? 4 * n : 2 * n; };
export const measureLength = (s16, tempo) => Math.floor((MINUTE * s16) / tempo);
export const tempoOf = (s16, samples) => Math.floor((MINUTE * s16) / samples);
const fits = (tempo) => tempo >= 400 && tempo <= 2500;
/** The measures the unit gives a loop of `frames` samples with no tempo to go by (80 to 160 BPM); 0: shorter than a measure at 160 BPM. */
export function guessMeasures(frames, s16) {
  const long = measureLength(s16, 800); if (frames < measureLength(s16, 1600)) return 0;
  let m = 1; for (let x = frames; x >= long; x >>>= 1) m *= 2;
  return m;
}
/** The same when the memory has a tempo (measure: samples in one). */
export function measuresAt(frames, s16, measure) {
  const halves = Math.floor((2 * frames) / measure), m0 = halves >> 1; if (halves < 1) return guessMeasures(frames, s16);
  for (const m of halves & 1 ? [m0 + 1, m0] : m0 ? [m0, m0 + 1] : []) if (m && fits(tempoOf(s16, Math.floor(frames / m)))) return m;
  return guessMeasures(frames, s16);
}
/** What the file says about a track with a loop of m measures; m = 0: nothing, so the unit works it out itself at its next start. Tempo 0: no such tempo. */
export function loopFacts(frames, s16, m) {
  if (!m) return { WavStat: 0, WavLen: 0, MeasLen: 0, MeasBtLp: 0, RecTmp: 1200 };
  const tempo = tempoOf(s16, Math.floor(frames / m)); return fits(tempo) ? { WavStat: 1, WavLen: frames, MeasLen: m, MeasBtLp: 0, RecTmp: tempo } : null;
}
export const FACTS = ['MeasMod', 'MeasLen', 'MeasBtLp', 'RecTmp', 'WavStat', 'WavLen'];
export const setFacts = (d, t, facts) => { for (const [k, v] of Object.entries(facts)) put(d, `TRACK${t + 1}.${k}`, v); return d; };
export const factsOf = (d, t) => Object.fromEntries(FACTS.map((k) => [k, get(d, `TRACK${t + 1}.${k}`)]));
/** Tracks 1-5 as they are without a loop. */
export function withoutLoop(d, t) { const chosen = get(d, `TRACK${t + 1}.MeasMod`) === 2; return setFacts(d, t, { WavStat: 0, WavLen: 0, RecTmp: 1200, ...(chosen ? {} : { MeasLen: 0, MeasBtLp: 0 }) }); }
/** Is there another loop that runs with the tempo of the memory? */
export const syncedLoop = (d, not = -1) => Array.from({ length: TRACKS }, (_, t) => t).some((t) => t !== not && get(d, `TRACK${t + 1}.WavStat`) === 1 && get(d, `TRACK${t + 1}.LpSync`) && get(d, `TRACK${t + 1}.TmpSync`));
