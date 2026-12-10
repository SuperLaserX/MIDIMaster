// The Drumtraks editor (js/devices/defs/seq-drumtraks*.js) against the unit's own OS v0.5 in the board model
// (tools/sequential/drumtraks_board.mjs: its Z80 code, RAM, ACIA, panel matrix and tempo clock).
// usage: node tools/sequential/check_drumtraks.mjs ROM [OUT.json]
//   cleared   a cold start clears the memory to exactly the editor's empty memory (and the mix to 12 / 8, channel 15)
//   request   F0 01 00 F7 is answered with the editor's dump frame of that memory, byte for byte
//   load      editor-built memories (patterns with fillers, three-byte notes, appended loops; songs with every step
//             kind) sent as F0 01 06: the OS restarts and keeps them byte for byte, its free count is the editor's,
//             a request answers them back
//   refused   a memory failing the OS's own check (1113) is cleared by it: the editor marks it invalid and refuses it
//   record    a pattern set and recorded on the panel as a user does (time signature, measures, swing, error correct,
//             MIDI notes and panel keys with ACCENT): its settings and notes read by the editor's codec, its bytes
//             rebuilt by the editor's encoder exactly as the OS laid them (fillers included)
//   build     a song built on the panel in BUILD MODE (patterns, an empty step, a volume and a tempo change, the
//             initial tempo): the editor's codec reads each step, its encoder rebuilds the bytes
//   unit fns  ERASE PATTERN / SONG, COPY and APPEND as the OS does them, against the Patterns / Songs pages' rules
//   play      an editor-built song played by the OS from MIDI (Song Select, Start, Clock) with Pads Out on: every
//             hit it sends (key, volume x 8, tune key) at the tick the editor's song plan gives, a Pattern Marker
//             after each pattern
//   mix       the Instruments page's messages (CC 1 / pitch bend and the drum's key) set exactly that drum's volume /
//             tuning in the OS's mix (2100 / 210D), nothing else
//   keys      every key of Table 1 triggers its drum (the voice port F0) and keys 65-80 set the tuning of the next hit
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Drumtraks, KEYS } from './drumtraks_board.mjs';
import * as D from '../../js/devices/defs/seq-drumtraks-data.js';
import def, { demoMemory, volumeMessages, tuningMessages, initMix } from '../../js/devices/defs/seq-drumtraks.js';
import { songPlan } from '../../js/devices/defs/seq-drumtraks-songs.js';

const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const hex = (a) => Array.from(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');
const key = (b, k, n = 1, t) => { for (let i = 0; i < n; i++) b.tap(...k, t); };
const digits = (b, s) => { for (const c of s) b.tap(...KEYS.digit(+c)); };
const word = (b, a) => b.mem[a] | (b.mem[a + 1] << 8);
function load(b, mem) { b.send(D.dumpFrame(mem)); b.settle({ quiet: 2_000_000 }); b.run(4_000_000); b.takeSent(); }

/** Every check against the OS image `rom` (a Buffer / Uint8Array): { name: { ok, ... } }. */
export function check(rom) {
const res = {};
const boot = () => new Drumtraks(rom).boot();
// ------------------------------------------------------------------ cleared, request
let b = boot();
res.cleared = { ok: eq(b.memory(), D.emptyMemory()) && eq(b.mem.slice(0x2100, 0x211a), initMix()) && b.mem[0x21fd] === 14 };
b.send(D.REQUEST); b.settle({ quiet: 2_000_000 });
{ const s = b.takeSent(); res.request = { ok: eq(s, D.dumpFrame(D.emptyMemory())) && def.fullDump[0].accept(s), bytes: s.length }; }

// ------------------------------------------------------------------ load
function richMemory() {
  const pats = [], songs = [];
  // 00: four measures of 4/4 with a gap of more than 252 ticks (fillers), accents, own volume / tuning
  pats[0] = D.encodePattern({ beats: 4, beatNote: 1, errorCorrect: 5, swing: 0, measures: 4, events: [
    { tick: 0, drum: 0, accent: true }, { tick: 0, drum: 7, accent: false }, { tick: 24, drum: 1, accent: false, volume: 15, pitch: 3 },
    { tick: 300, drum: 5, accent: false }, { tick: 330, drum: 12, accent: true, volume: 4, pitch: 15 }, { tick: 383, drum: 9, accent: false }] });
  // 01: 7/8, two measures; every drum once
  pats[1] = D.encodePattern({ beats: 7, beatNote: 3, errorCorrect: 9, swing: 0, measures: 2, events: D.DRUMS.map((_, d) => ({ tick: d * 12, drum: d, accent: d % 3 === 0 })) });
  // 02: an appended loop (END past the time signature's length), 05: 3/6 swing kept as written
  pats[2] = D.encodePattern({ beats: 4, beatNote: 1, errorCorrect: 5, swing: 2, measures: 1, length: 192, events: [{ tick: 0, drum: 3, accent: false }, { tick: 96, drum: 4, accent: false }] });
  pats[5] = D.encodePattern({ beats: 3, beatNote: 2, errorCorrect: 2, swing: 5, measures: 3, events: [{ tick: 16, drum: 6, accent: false }] });
  // 98: long (99 measures of 1/32: 297 ticks) with nothing but fillers
  pats[98] = D.encodePattern({ beats: 1, beatNote: 7, errorCorrect: 7, swing: 0, measures: 99, events: [{ tick: 296, drum: 2, accent: false }] });
  songs[0] = D.encodeSong({ tempo: 20, steps: [{ kind: 'pattern', pattern: 1 }, { kind: 'volume', amount: 3 }, { kind: 'pattern', pattern: 0 }, { kind: 'tempo', amount: -7 }, { kind: 'empty' }, { kind: 'pattern', pattern: 2 }] });
  songs[7] = D.encodeSong({ tempo: null, steps: Array.from({ length: 100 }, (_, i) => (i % 2 ? { kind: 'volume', amount: -(i % 16) } : { kind: 'pattern', pattern: i % 99 })) });
  songs[98] = D.encodeSong({ tempo: 127, steps: [{ kind: 'tempo', amount: 15 }, { kind: 'tempo', amount: -15 }, { kind: 'pattern', pattern: 98 }] });
  return D.buildMemory(songs, pats);
}
res.load = [];
for (const [label, mem] of [['demo', demoMemory()], ['rich', richMemory()]]) {
  b = boot(); load(b, mem);
  const kept = eq(b.memory(), mem);
  const free = word(b, 0x2043) === D.parseMemory(mem).free;
  b.send(D.REQUEST); b.settle({ quiet: 2_000_000 });
  const back = eq(b.takeSent(), D.dumpFrame(mem));
  res.load.push({ label, ok: kept && free && back && D.parseMemory(mem).valid, kept, free, back });
}

// ------------------------------------------------------------------ refused
{
  const bad = Uint8Array.from(demoMemory());
  bad[0] = 0x93; // song 00 must start at 2392
  const bad2 = Uint8Array.from(demoMemory());
  const p1 = bad2[0xca] | (bad2[0xcb] << 8);
  bad2[p1 - 1 - D.BASE] = 0x00; // the byte before pattern 01 (pattern 00's END code) without bit 7
  const r = [];
  // a clear (1130) rewrites the pointers, songs and patterns; the free bytes between keep what they held
  const cleared = (mem) => { const e = D.emptyMemory(), p = D.parseMemory(mem); return eq(mem.subarray(0, 0x192), e.subarray(0, 0x192)) && p.songs.every((x) => eq(x.bytes, D.EMPTY_SONG)) && p.patterns.every((x) => eq(x.bytes, D.EMPTY_PATTERN)); };
  for (const m of [bad, bad2]) { b = boot(); load(b, m); r.push({ editorValid: D.parseMemory(m).valid, osCleared: cleared(b.memory()) }); }
  res.refused = { ok: r.every((x) => !x.editorValid && x.osCleared), cases: r };
  let threw = false;
  try { def.objects[0].sendAll.build(bad); } catch { threw = true; }
  res.refused.ok &&= threw;
}

// ------------------------------------------------------------------ record (panel)
{
  b = boot();
  digits(b, '05');
  key(b, KEYS.pattern, 3); digits(b, '03'); // TIME SIGNATURE 3/4
  key(b, KEYS.pattern); digits(b, '06'); // # OF MEASURES 6 (432 ticks)
  key(b, KEYS.pattern, 3); // back to PATTERN #
  key(b, KEYS.pattern, 2); key(b, KEYS.inc, 3); key(b, KEYS.pattern, 5); // SWING 62 %
  key(b, KEYS.pattern); key(b, KEYS.run, 1, 20000); // RECORD MODE, RUN
  key(b, KEYS.pattern, 2); key(b, KEYS.dec, 2); // ERROR CORRECT (while recording): 1/16 -> 1/8
  key(b, KEYS.run, 1, 20000); b.run(2e6); // STOP: nothing recorded yet
  key(b, KEYS.pattern); key(b, KEYS.run, 1, 20000); // RECORD MODE, RUN
  const t0 = b.cpu.cycles, Q = 2.4e6; // 100 BPM
  const at = (q) => { const t = t0 + q * Q - b.cpu.cycles; if (t > 0) b.run(t); };
  at(0.1); b.send([0x90, 36, 64]); // MIDI: bass (velocity 64: the instrument's volume, 12)
  at(1.02); b.send([0x90, 46, 64]); // open hat at 1 quarter (24)
  at(1.95); b.send([0x90, 39, 100]); // claps at 2 quarters (48), velocity 100: volume 12
  at(16.0); b.held = [KEYS.accent]; b.tap(...KEYS.drum(4), 300000); b.held = []; // the panel: ACCENT held, TOM 2 at 16 quarters (384), 336 ticks later
  at(16.97); b.send([0x90, 58, 40]); // cabasa at 17 quarters (408); velocity 40: volume 5
  at(17.6); key(b, KEYS.run, 1, 20000); b.run(4e6); // STOP before the loop ends (18 quarters)
  const p = D.parseMemory(b.memory()).patterns[5];
  const evs = p.events.map((e) => [e.tick, e.drum, e.accent ? 1 : 0, e.volume ?? -1]);
  const want = [[0, 0, 0, 12], [24, 8, 0, 12], [48, 9, 0, 12], [384, 4, 1, -1], [408, 12, 0, 5]];
  res.record = {
    ok: p.beats === 3 && p.beatNote === 1 && p.measures === 6 && p.swing === 3 && p.errorCorrect === 3 && p.length === 432 && JSON.stringify(evs) === JSON.stringify(want) && eq(D.encodePattern(p), p.bytes),
    settings: { beats: p.beats, beatNote: D.BEAT_NOTES[p.beatNote], measures: p.measures, swing: D.SWING[p.swing], errorCorrect: D.ERROR_CORRECT[p.errorCorrect], length: p.length },
    events: evs, bytes: hex(p.bytes), reEncoded: eq(D.encodePattern(p), p.bytes),
  };
}

// ------------------------------------------------------------------ build (panel)
{
  b = boot();
  key(b, KEYS.song); digits(b, '03'); key(b, KEYS.song, 3); key(b, KEYS.enter); // SONG # 03, BUILD MODE
  digits(b, '05'); key(b, KEYS.enter); // step 00: pattern 05
  digits(b, '05'); key(b, KEYS.enter); // step 01: pattern 05
  key(b, KEYS.song); key(b, KEYS.dec, 2); key(b, KEYS.enter); // step 02: VOL CHANGE -2
  key(b, KEYS.song, 2); key(b, KEYS.inc, 4); key(b, KEYS.enter); // step 03: TEMPO CHANGE +4
  digits(b, '07'); key(b, KEYS.enter); // step 04: pattern 07
  key(b, KEYS.dec, 5); // back to step 00
  key(b, KEYS.song, 2); key(b, KEYS.faster, 1, 3e6); key(b, KEYS.enter); // TEMPO CHANGE on step 00: the initial tempo
  key(b, KEYS.inc, 2); key(b, KEYS.song, 3); key(b, KEYS.enter); // step 02: INSERT (an empty step)
  key(b, KEYS.enter); key(b, KEYS.enter); // leave BUILD MODE
  const s = D.parseMemory(b.memory()).songs[3];
  const steps = s.steps.map((x) => (x.kind === 'pattern' ? `P${x.pattern}` : x.kind === 'empty' ? 'E' : `${x.kind[0].toUpperCase()}${x.amount}`));
  res.build = { ok: s.tempo != null && s.tempo === b.mem[0x2020] && JSON.stringify(steps) === JSON.stringify(['P5', 'P5', 'E', 'V-2', 'T4', 'P7']) && s.ended && eq(D.encodeSong(s), s.bytes),
    tempo: s.tempo, bpm: D.TEMPO_BPM[s.tempo], steps, bytes: hex(s.bytes) };
}

// ------------------------------------------------------------------ unit functions: erase, copy, append
{
  b = boot(); load(b, richMemory());
  const before = D.parseMemory(b.memory());
  digits(b, '02'); key(b, KEYS.pattern, 6); digits(b, '50'); b.run(2e6); // COPY 02 -> 50 (empty)
  digits(b, '01'); key(b, KEYS.pattern, 6); digits(b, '00'); b.run(2e6); // APPEND 01 to 00
  key(b, KEYS.pattern, 5); digits(b, '05'); b.run(2e6); // ERASE PATTERN 05
  key(b, KEYS.song); key(b, KEYS.song); digits(b, '98'); b.run(2e6); // ERASE SONG 98
  const after = D.parseMemory(b.memory());
  // what the Patterns / Songs pages do for the same
  const a = before.patterns[0], s = before.patterns[1];
  const appended = D.encodePattern({ beats: a.beats, beatNote: a.beatNote, errorCorrect: a.errorCorrect, swing: a.swing, measures: a.measures, length: a.length + s.length,
    events: [...a.events, ...s.events.map((e) => ({ ...e, tick: e.tick + a.length }))] });
  const playsAs = (p) => JSON.stringify([p.length, p.events.map((e) => [e.tick, e.drum, e.accent, e.volume, e.pitch])]);
  res.unitFunctions = {
    copy: eq(after.patterns[50].bytes, before.patterns[2].bytes),
    append: playsAs(after.patterns[0]) === playsAs(D.decodePattern(appended)) && eq(after.patterns[0].bytes.subarray(0, 3), a.bytes.subarray(0, 3)),
    appendBytes: eq(after.patterns[0].bytes, appended),
    erasePattern: eq(after.patterns[5].bytes, D.EMPTY_PATTERN),
    eraseSong: eq(after.songs[98].bytes, D.EMPTY_SONG),
    valid: after.valid,
  };
  res.unitFunctions.ok = ['copy', 'append', 'erasePattern', 'eraseSong', 'valid'].every((k) => res.unitFunctions[k]);
}

// ------------------------------------------------------------------ play: an editor-built song from MIDI clock
function playSong(mem, n, clocks) {
  b = boot(); load(b, mem);
  b.held = [KEYS.enter]; b.tap(...KEYS.digit(4)); b.held = []; b.run(400000); // ENTER + 4: Pads Out MIDI on
  b.held = [KEYS.faster, KEYS.slower]; b.tap(...KEYS.enter); key(b, KEYS.dec, 3); b.held = []; b.run(400000); // MIDI clock
  b.send([0xf3, n]); b.settle(); // Song Select: SONG #, the song
  key(b, KEYS.run, 1, 20000); // RUN: it waits for the clock
  b.send([0xfa]); b.settle(); b.takeSent(); // Start: from the song's start
  const stream = [];
  for (let c = 0; c < clocks; c++) { b.send([0xf8]); b.run(25000); stream.push(...b.takeSent()); }
  b.run(200000); stream.push(...b.takeSent());
  // each clock is echoed (F8) before what it plays: a hit is 9n T 40, K V, K 00, T 00 (running status); the
  // Pattern Marker F0 01 7F F7
  const hits = [], markers = [];
  let clock = -1, status = 0, data = [], tune = null, sx = null;
  for (const x of stream) {
    if (x === 0xf8) { clock++; continue; }
    if (sx) { sx.push(x); if (x === 0xf7) { if (sx[1] === 0x01 && sx[2] === 0x7f) markers.push(clock); sx = null; } continue; }
    if (x === 0xf0) { sx = [x]; continue; }
    if (x & 0x80) { status = x; data = []; continue; }
    data.push(x);
    if (data.length < 2 || (status & 0xf0) !== 0x90) continue;
    const [k, v] = data; data = [];
    if (k >= D.TUNE_KEY) { if (v) tune = D.tuningOfKey(k); continue; }
    if (v) hits.push({ clock, key: k, vel: v, tune });
  }
  return { hits, markers };
}
{
  const mem = richMemory(), parsed = D.parseMemory(mem), song = parsed.songs[0];
  const plan = songPlan(song, parsed.patterns);
  const want = [];
  for (const step of plan) {
    if (step.kind !== 'pattern') continue;
    for (const e of parsed.patterns[step.pattern].events) want.push({ clock: step.tick + e.tick, key: D.DRUMS[e.drum].send, vel: Math.max(1, (e.volume ?? 12) * 8), tune: e.pitch ?? 8 });
  }
  const total = plan.reduce((n, s) => (s.kind === 'pattern' ? s.tick + parsed.patterns[s.pattern].length : n), 0);
  const { hits, markers } = playSong(mem, 0, total + 2);
  const key2 = (x) => `${x.clock}:${x.key}:${x.vel}:${x.tune}`;
  const got = hits.filter((x) => x.clock < total).map(key2).sort(), exp = want.map(key2).sort();
  const ends = plan.filter((s) => s.kind === 'pattern').map((s) => s.tick + parsed.patterns[s.pattern].length);
  // the song loops: its first pattern's hits again at its end, after a Pattern Marker there too
  const again = hits.filter((x) => x.clock >= total).map((x) => ({ ...x, clock: x.clock - total })).map(key2);
  res.play = { ok: JSON.stringify(got) === JSON.stringify(exp), hits: got.length, want: exp.length, firstDiff: got.find((x, i) => x !== exp[i]) ?? null,
    markers, patternEnds: ends, total, loops: again.every((x) => exp.includes(x)) && again.length > 0 };
  res.play.ok &&= JSON.stringify(markers.slice(0, ends.length)) === JSON.stringify(ends) && res.play.loops;
}

// ------------------------------------------------------------------ mix
{
  b = boot();
  const sets = [[1, 'vol', 3], [1, 'tune', 13], [8, 'vol', 15], [12, 'tune', 0], [0, 'vol', 0], [5, 'tune', 7]];
  const want = Array.from(initMix());
  for (const [d, what, v] of sets) {
    const msgs = what === 'vol' ? volumeMessages(d, v, 14) : tuningMessages(d, v, 14);
    for (const m of msgs) b.send(m);
    b.settle();
    want[what === 'vol' ? d : 13 + d] = v;
  }
  const got = Array.from(b.mem.slice(0x2100, 0x211a));
  res.mix = { ok: JSON.stringify(got) === JSON.stringify(want), got, want };
  // the editor's "Set all 13 instruments"
  b = boot();
  const mix = Uint8Array.from({ length: 26 }, (_, i) => (i < 13 ? (i * 5) % 16 : (i * 7) % 16));
  for (const m of def.objects[1].sendAll.build(mix, { channel: 14 })) b.send(m);
  b.settle();
  res.mix.all = eq(b.mem.slice(0x2100, 0x211a), mix);
  res.mix.ok &&= res.mix.all;
}

// ------------------------------------------------------------------ keys
{
  b = boot();
  // a drum's hardware: its channel's trigger bit on port F0 and its sample select on port EC (the OS's table 1EB7:
  // channel, mask, bits, trigger); the channel is the one the manual's specifications give
  const HW = D.DRUMS.map((_, d) => Array.from(rom.subarray(0x1eb7 + 4 * d, 0x1eb7 + 4 * d + 4)));
  const channels = HW.every(([c], d) => c + 1 === D.DRUMS[d].ch);
  // Tom 1 and Tom 2 share their channel's sample: the sample rate the OS writes (port E8, from 1D30 by the drum and its
  // tuning) tells them apart
  const rate = (d) => rom[0x1d30 + 16 * d + b.mem[0x210d + d]];
  const fired = [];
  const outp = b.output.bind(b);
  b.output = (p, v) => { if (p === 0xf0 && v) fired.push([v, b.outs.get(0xec) ?? 0, b.outs.get(0xe8) ?? 0]); outp(p, v); };
  const drumOf = ([trig, ec, r]) => HW.findIndex(([, mask, bits, t], d) => t === trig && (ec & ~mask & 0xff) === bits && rate(d) === r);
  const bad = [];
  for (let k = 30; k <= 62; k++) {
    fired.length = 0;
    b.send([0x90, k, 64]); b.settle(); b.send([0x80, k, 0]); b.settle();
    const d = D.drumOfKey(k);
    if (d == null ? fired.length : fired.length !== 1 || drumOf(fired[0]) !== d) bad.push({ key: k, want: d, fired: fired.map(drumOf) });
  }
  // a held tune key sets the next hit's tuning: the tune key 70 (tuning 10) then the snare
  b.send([0x90, D.tuneKey(10), 64]); b.send([0x90, 38, 64]); b.send([0x80, 38, 0]); b.send([0x80, D.tuneKey(10), 0]); b.settle();
  res.keys = { ok: channels && !bad.length && b.mem[0x210d + 1] === 10, channels, bad, snareTuning: b.mem[0x210d + 1] };
}

return res;
}

export const allOk = (res) => Object.values(res).flatMap((r) => (Array.isArray(r) ? r : [r])).every((r) => r.ok);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [romPath, out] = process.argv.slice(2);
  const res = check(readFileSync(romPath));
  const all = allOk(res);
  console.log(JSON.stringify(res, null, 1));
  console.log(all ? 'all as the OS' : 'DIFFERENCES');
  if (out) writeFileSync(out, JSON.stringify(res, null, 1));
  process.exitCode = all ? 0 : 1;
}
