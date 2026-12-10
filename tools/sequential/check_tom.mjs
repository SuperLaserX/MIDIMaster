// The TOM editor (js/devices/defs/seq-tom*.js) against the unit's own OS v1.6 in the board model
// (tools/sequential/tom_board.mjs: its Z80 code, RAM, ACIA, panel matrix, LED buffer and the wonder chip's sound
// memory reads).
// usage: node tools/sequential/check_tom.mjs [ROM] [SOUNDS] [OUT.json]
//   ROM     the OS image (default re/sequential/tom/work/tom16.bin, from Sequential Circuits TOM v1.6.zip)
//   SOUNDS  the internal sound ROMs as one 64 KB file (default re/sequential/tom/fw/x/TOMinbth.bin, Tauntek's image)
// The checks (each { ok, ... }):
//   cleared   a cold start: the dump area is the editor's empty memory, the settings and instrument table the factory's,
//             8 KB of RAM, the 8 internal sounds read from the sound ROM headers
//   request   F0 01 00 F7 is answered with the editor's dump frame, byte for byte
//   load      editor-built memories sent as F0 01 0E: kept byte for byte after the restart, answered back, the "% free"
//             of Memory Status = the editor's; a memory larger than 8 KB kept by a 16 KB board
//   refused   memories the OS's restart check rejects (song 00 elsewhere, a last byte not 0, too big for the RAM): the OS
//             clears itself, the editor marks them and refuses to send them
//   record    a pattern set and recorded on the panel (time signature, measures, improv record and %, stack, the
//             instrument settings of Control 1-3, REVERSE, the Trigger Out) and from MIDI (velocity, pitch bend): its
//             settings and notes read by the codec, its bytes rebuilt by the encoder exactly
//   build     a song built on the panel (every step kind, initial tempo, human factor, Delete): read and rebuilt
//   unit fns  Copy/Append to and Erase for patterns and songs as the OS does them = the codec's appendPattern /
//             appendSong / empty
//   play      an editor-built song (repeats, a sub song with its own tempo, tempo and volume changes) played by the OS
//             from MIDI Start / Clock: every note it sends at the tick, key, velocity and tune key of the editor's
//             plan, its DAC volume as the plan's level gives, a Pattern Marker after each pattern, the loop
//   mix       the Instruments page's messages set exactly that sound's tuning / volume / pan in the OS's table; volume
//             00 with Option 2 off
//   keys      every key 30-100 plays the editor's sound (or none); a held tune key sets the tuning
//   power on  the instrument table back to C0 85 at power-on, kept with FUNCTION up + down held; the memory kept
//   texts     the display of every song step code, time signature, initial tempo and human factor = the editor's texts
//   cartridge a cartridge image's sounds after the internal 8 (the headers), played by keys 48-59
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Tom, KEYS, SEG_TABLE } from './tom_board.mjs';
import * as D from '../../js/devices/defs/seq-tom-data.js';
import def, { demoMemory, soundMessages, initMix, mixOf, sendProblem } from '../../js/devices/defs/seq-tom.js';

const eq = (a, b) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const hex = (a) => Array.from(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');
const ev = (tick, sound, x = {}) => ({ tick, sound, pan: 3, tuning: 16, volume: 5, improv: false, reverse: false, ...x });

/** The sounds a ROM pair's headers give (nibbles from word 1 on, the odd byte's low nibble: 08C9). */
export function soundHeaders(img, bank) {
  const nib = (k) => img[((k + 1) << 1) + 1] & 15;
  if (nib(0) !== 5 || nib(1) !== 10) return [];
  const n = nib(2), out = [];
  for (let s = 0, k = 3; s < n; s++) {
    const b = [];
    for (let j = 0; j < 4; j++) { b.push(nib(k) | (nib(k + 1) << 4)); k += 2; }
    out.push({ start: (b[0] | (b[1] << 8)) | (bank << 8), len: b[2] | (b[3] << 8), filter: nib(k) });
    k++;
  }
  return out;
}

/** Every check against the OS image `rom` with the sound ROMs `internal` (and a cartridge image, optional). */
export function check(rom, internal, cart = null) {
  const res = {};
  const boot = (opts = {}) => new Tom(rom, { internal, ...opts }).boot(800);
  let b;
  const word = (a) => b.mem[a] | (b.mem[a + 1] << 8);
  const item = (k) => { const a = word(0x82dc + 2 * k), z = k < 199 ? word(0x82dc + 2 * k + 2) : word(0x846c); return b.mem.slice(a, z); };
  const key = (k, n = 1) => { for (let i = 0; i < n; i++) b.tap(k); };
  const digits = (s) => { for (const c of s) b.tap(KEYS.digit(+c)); };
  // a function of a group: the group's key from another group lands on its function 1 (CONTROL twice on Control 1
  // goes to Tauntek's bank functions: avoided by PATTERN first)
  const fn = (group, n) => { b.tap(KEYS.pattern); if (group !== KEYS.pattern) b.tap(group); key(KEYS.fnDown, n - 1); };
  const load = (mem) => { b.send(D.dumpFrame(mem)); b.settle({ quiet: 2_000_000 }); b.run(4_000_000); b.takeSent(); };
  const text = () => b.displaySeen().text;

  // ------------------------------------------------------------------ cleared, request
  b = boot();
  const hdr = [...soundHeaders(internal.subarray(0, 0x8000), 0xc0), ...soundHeaders(internal.subarray(0x8000), 0x80)];
  const table = Array.from({ length: hdr.length }, (_, s) => ({ start: word(0x8080 + 4 * s), len: word(0x8082 + 4 * s), filter: b.mem[0x82c4 + s] }));
  res.cleared = {
    ok: eq(b.dumpArea(), D.emptyMemory()) && eq(b.mem.slice(0x82d4, 0x82dc), [9, 0x24, 0x20, 0, 0, 0, 0, 0xb6]) && eq(b.mem.slice(0x82a4, 0x82c4), initMix())
      && b.mem[0x8204] === 1 && word(0x8205) === D.RAM[8] && b.mem[0x80fd] === 8 && hdr.length === 8 && JSON.stringify(table) === JSON.stringify(hdr) && text() === '  00',
    bytes: b.dumpArea().length, sounds: hdr.map((x) => `${x.start.toString(16)}+${x.len.toString(16)} f${x.filter}`),
  };
  b.send(D.REQUEST); b.settle({ quiet: 2_000_000 });
  { const s = b.takeSent(); res.request = { ok: eq(s, D.dumpFrame(D.emptyMemory())) && def.fullDump[0].accept(s), bytes: s.length }; }

  // ------------------------------------------------------------------ load
  function richMemory() {
    const pats = [], songs = [];
    pats[0] = D.encodePattern({ beats: 4, beatNote: 1, measures: 2, improv: 40, events: [ev(0, 0, { volume: 7 }), ev(0, 5), ev(24, 1, { tuning: 31, pan: 1 }), ev(48, 4, { reverse: true, pan: 2 }), ev(72, 6, { improv: true, tuning: 0, volume: 1 }), ev(96, 15), ev(180, 7, { volume: 0 })] });
    pats[1] = D.encodePattern({ beats: 7, beatNote: 3, measures: 3, improv: 0, stack: true, events: Array.from({ length: 15 }, (_, s) => ev(s * 5, s, { tuning: s * 2, volume: s % 8, pan: 1 + (s % 3) })) });
    pats[2] = D.encodePattern({ beats: 63, beatNote: 0, measures: 9, improv: 99, events: [ev(1000, 2), ev(20000, 3)] }); // two-byte times and a filler of 3FFF
    pats[3] = D.encodePattern({ beats: 1, beatNote: 7, measures: 99, events: [ev(296, 8)] });
    pats[99] = D.encodePattern({ beats: 2, beatNote: 2, measures: 1, events: [ev(16, 1)] }); // the last item: ends with 00 too
    songs[0] = D.encodeSong({ tempo: 240, tempoOn: true, human: 99, steps: [{ kind: 'pattern', n: 1 }, { kind: 'repeat' }, { kind: 'pattern', n: 0 }, { kind: 'endRepeat', n: 9 }, { kind: 'tempo', n: 9, slower: true }, { kind: 'volume', n: 6 }, { kind: 'subsong', n: 7 }, { kind: 'pattern', n: 99 }] });
    songs[7] = D.encodeSong({ tempo: 40, tempoOn: false, human: 0, steps: Array.from({ length: 120 }, (_, i) => (i % 2 ? { kind: 'volume', n: 1 + (i % 6), softer: true } : { kind: 'pattern', n: i % 4 })) });
    songs[99] = D.encodeSong({ tempo: 100, tempoOn: true, steps: [] });
    return D.buildMemory(songs, pats);
  }
  const percentShown = () => { fn(KEYS.control, 5); const t = text(); b.tap(KEYS.pattern); return t; };
  res.load = [];
  for (const [label, mem] of [['demo', demoMemory()], ['rich', richMemory()]]) {
    b = boot(); load(mem);
    const kept = eq(b.dumpArea(), mem);
    const shown = percentShown();
    b.send(D.REQUEST); b.settle({ quiet: 2_000_000 });
    const back = eq(b.takeSent(), D.dumpFrame(mem));
    res.load.push({ label, ok: kept && back && shown === `1 ${D.pp2(D.percentFree(mem))}` && D.parseMemory(mem).valid && !sendProblem(mem), kept, back, shown, bytes: mem.length });
  }
  // larger than 8 KB: kept by a 16 KB board (the editor allows it at 16 KB only); an 8 KB board clears itself
  {
    const many = Array.from({ length: 60 }, (_, k) => D.encodePattern({ beats: 4, beatNote: 1, measures: 4, events: Array.from({ length: 40 }, (_, i) => ev(i * 9, i % 8, { tuning: k % 32 })) }));
    const big = D.buildMemory([], many);
    b = boot({ ramKB: 16 }); load(big);
    const kept16 = eq(b.dumpArea(), big) && b.mem[0x8204] === 2 && word(0x8205) === D.RAM[16];
    const shown16 = percentShown();
    b = boot(); load(big);
    const cleared8 = eq(b.dumpArea(), D.emptyMemory());
    res.load.push({ label: '16 KB', ok: kept16 && cleared8 && shown16 === `1 ${D.pp2(D.percentFree(big, 16))}` && !D.fits(big, 8) && D.fits(big, 16) && !!sendProblem(big, 8) && !sendProblem(big, 16), bytes: big.length, kept16, cleared8, shown16 });
  }

  // ------------------------------------------------------------------ refused
  {
    const bad = Uint8Array.from(demoMemory()); bad[0] = 0x70; // song 00 must start at 846E
    const songs = [], pats = [];
    pats[99] = Uint8Array.of(0x04, 0x32, 0x81, 0x60, 0xde, 0x01); // a trigger at the end: the last byte is not 0
    const bad2 = D.buildMemory(songs, pats);
    const r = [];
    for (const m of [bad, bad2]) { b = boot(); load(m); r.push({ editorValid: D.parseMemory(m).valid, osCleared: eq(b.dumpArea(), D.emptyMemory()), refused: !!sendProblem(m) }); }
    res.refused = { ok: r.every((x) => !x.editorValid && x.osCleared && x.refused), cases: r };
    let threw = false;
    try { def.objects[0].sendAll.build(bad, {}); } catch { threw = true; }
    res.refused.ok &&= threw;
  }

  // ------------------------------------------------------------------ record (panel and MIDI)
  {
    b = boot();
    fn(KEYS.control, 1); b.tap(KEYS.pad(1)); key(KEYS.right, 4); // Snare tuning 16 -> 20
    fn(KEYS.control, 2); key(KEYS.right, 2); // its volume 5 -> 7
    fn(KEYS.control, 3); key(KEYS.left); // its pan L
    fn(KEYS.control, 1); b.tap(KEYS.pad(4)); key(KEYS.left, 6); // Open Hi Hat tuning 10
    fn(KEYS.control, 3); key(KEYS.right); // its pan R
    const tableAfter = b.mem.slice(0x82a4, 0x82c4);
    b.tap(KEYS.pattern); digits('12');
    fn(KEYS.pattern, 10); digits('03'); // # OF MEASURES 3
    fn(KEYS.pattern, 11); digits('06'); key(KEYS.right, 2); // TIME SIGNATURE 06 / 08
    const tsShown = text();
    fn(KEYS.pattern, 5); digits('30'); key(KEYS.left); // IMPROV 30 %, improv recording on
    const impShown = text();
    fn(KEYS.pattern, 6); key(KEYS.digit(0)); // STACK on
    const stackShown = text();
    fn(KEYS.pattern, 5); key(KEYS.left); // improv recording off again
    fn(KEYS.pattern, 2);
    const t0 = b.cpu.cycles, T = D.tickPeriod(120) * 4e6; // the pattern starts as START is pressed; a tick in T-states at the power-on tempo
    b.tap(KEYS.startStop);
    const at = (tk) => { const t = t0 + tk * T - b.cpu.cycles; if (t > 0) b.run(t); };
    at(12 + 2); b.tap(KEYS.pad(1), 20000); // Snare at 12 (1/16 grid: 6 ticks)
    at(24 + 2); b.tap(KEYS.pad(4), 20000); // Open Hi Hat at 24
    at(36 + 1); b.tap(KEYS.reverse, 8000); b.tap(KEYS.pad(0), 8000); b.tap(KEYS.reverse, 8000); // Bass reversed at 36
    at(48 + 2); b.tap(KEYS.cartridge, 8000); b.tap(KEYS.pad(7), 8000); b.tap(KEYS.cartridge, 8000); // Trigger Out at 48
    at(72 + 1); b.send([0xe0, 0, 4 * 25 + 2, 0x90, 51, 40]); // MIDI: bend (tuning 25) and Crash at velocity 40 (volume 3)
    at(78); b.send([0x80, 51, 0]);
    at(216 + 30); b.tap(KEYS.startStop); b.run(2e6); // after the first pass (a new pattern stopped in it keeps 3FFF-tick fillers)
    const p = D.decodePattern(item(112));
    const evs = p.events.map((e) => [e.tick, e.sound, e.pan, e.tuning, e.volume, e.reverse ? 1 : 0, e.improv ? 1 : 0]);
    const want = [[12, 1, 1, 20, 7, 0, 0], [24, 4, 2, 10, 5, 0, 0], [36, 0, 3, 16, 5, 1, 0], [48, 15, 3, 16, 5, 0, 0], [72, 6, 3, 25, 3, 0, 0]];
    const mixWant = initMix(); mixWant[3] = 0xa7; mixWant[2] = 0x40; mixWant[9] = 0x55; mixWant[8] = 0x80; mixWant[13] = 0xcb; // Crash: tuning 25, volume 3 (the MIDI note keeps them)
    res.record = {
      ok: p.beats === 6 && p.beatNote === 3 && p.measures === 3 && p.improv === 30 && p.stack && p.loop === 216 && p.length === 216 && JSON.stringify(evs) === JSON.stringify(want)
        && eq(D.encodePattern(p), item(112)) && eq(tableAfter, (() => { const m = initMix(); m[3] = 0xa7; m[2] = 0x40; m[9] = 0x55; m[8] = 0x80; return m; })()) && eq(b.mem.slice(0x82a4, 0x82c4), mixWant)
        && tsShown === '0608' && impShown === 'on30' && stackShown === '5Ton',
      settings: { beats: p.beats, beatNote: D.BEAT_NOTES[p.beatNote], measures: p.measures, improv: p.improv, stack: p.stack, loop: p.loop }, events: evs, bytes: hex(item(112)),
      reEncoded: eq(D.encodePattern(p), item(112)), shown: [tsShown, impShown, stackShown],
    };
    // an improv-flagged recording
    fn(KEYS.pattern, 5); key(KEYS.left); fn(KEYS.pattern, 2); b.tap(KEYS.startStop);
    const t1 = b.cpu.cycles - 400000;
    b.run(t1 + 8 * T - b.cpu.cycles); b.tap(KEYS.pad(2), 20000);
    b.run(t1 + 220 * T - b.cpu.cycles); b.tap(KEYS.startStop); b.run(2e6);
    const p2 = D.decodePattern(item(112));
    res.record.improv = p2.events.filter((e) => e.improv).map((e) => [e.tick, e.sound]);
    res.record.ok &&= res.record.improv.length === 1 && res.record.improv[0][1] === 2 && eq(D.encodePattern(p2), item(112));
  }

  // ------------------------------------------------------------------ build (panel)
  {
    b = boot(); load(demoMemory());
    b.tap(KEYS.song); digits('03');
    fn(KEYS.song, 2); digits('00'); key(KEYS.right); digits('01'); key(KEYS.right); // patterns 00, 01
    fn(KEYS.song, 4); key(KEYS.digit(0)); key(KEYS.right); // Start Repeat
    fn(KEYS.song, 2); digits('02'); key(KEYS.right);
    fn(KEYS.song, 5); key(KEYS.digit(0)); key(KEYS.digit(4)); key(KEYS.right); // End Repeat 4
    fn(KEYS.song, 6); key(KEYS.digit(9)); key(KEYS.right); // Tempo Change 9 (faster)
    fn(KEYS.song, 6); key(KEYS.digit(5)); key(KEYS.digit(0)); key(KEYS.right); // Tempo Change 5, slower (0)
    fn(KEYS.song, 7); key(KEYS.digit(6)); key(KEYS.right); // Volume Change 6
    fn(KEYS.song, 7); key(KEYS.digit(1)); key(KEYS.digit(0)); key(KEYS.right); // Volume Change 1, softer
    fn(KEYS.song, 3); digits('00'); key(KEYS.right); // Sub Song 00
    fn(KEYS.song, 10); key(KEYS.digit(0)); key(KEYS.left, 3); // Initial Tempo on, 100 -> 97
    const tempoShown = text();
    fn(KEYS.song, 11); digits('42'); // Human Factor 42
    fn(KEYS.song, 8); digits('01'); fn(KEYS.song, 9); key(KEYS.digit(0)); // Step Number 01, Delete
    const s = D.parseMemory(b.dumpArea()).songs[3];
    const steps = s.steps.map((x) => (x.kind === 'pattern' ? `P${x.n}` : x.kind === 'subsong' ? `S${x.n}` : x.kind === 'repeat' ? '[' : x.kind === 'endRepeat' ? `]${x.n}` : `${x.kind[0].toUpperCase()}${(x.slower || x.softer) ? '-' : '+'}${x.n}`));
    const want = ['P0', '[', 'P2', ']4', 'T+9', 'T-5', 'V+6', 'V-1', 'S0'];
    res.build = { ok: s.tempoOn && s.tempo === 97 && s.human === 42 && JSON.stringify(steps) === JSON.stringify(want) && s.ended && eq(D.encodeSong(s), s.bytes) && tempoShown === D.initialTempoText(s), tempo: s.tempo, human: s.human, steps, bytes: hex(s.bytes), tempoShown };
  }

  // ------------------------------------------------------------------ unit functions: Copy/Append to, Erase
  {
    const pats = [], songs = [];
    pats[0] = D.encodePattern({ beats: 4, beatNote: 1, measures: 1, events: [ev(0, 0), ev(48, 1)] });
    pats[1] = D.encodePattern({ beats: 4, beatNote: 1, measures: 2, improv: 10, events: [ev(12, 5), ev(100, 6)] });
    pats[2] = D.encodePattern({ beats: 3, beatNote: 1, measures: 1, events: [ev(0, 2)] });
    songs[0] = D.encodeSong({ tempo: 90, tempoOn: true, human: 3, steps: [{ kind: 'pattern', n: 0 }] });
    songs[1] = D.encodeSong({ tempo: 130, human: 8, steps: [{ kind: 'tempo', n: 2 }, { kind: 'pattern', n: 1 }] });
    const mem = D.buildMemory(songs, pats);
    b = boot(); load(mem);
    const copyTo = (group, from, to, f) => { b.tap(group); digits(from); fn(group, f); digits(to); b.run(1e6); };
    copyTo(KEYS.pattern, '01', '40', 12); // onto an empty pattern: copy
    copyTo(KEYS.pattern, '01', '00', 12); // onto 00 (same time signature): append
    copyTo(KEYS.pattern, '02', '00', 12); // another time signature: refused
    b.tap(KEYS.pattern); fn(KEYS.pattern, 13); digits('02'); b.run(1e6); // ERASE PATTERN 02
    copyTo(KEYS.song, '01', '50', 12); // song copy
    copyTo(KEYS.song, '01', '00', 12); // song append
    b.tap(KEYS.song); fn(KEYS.song, 13); digits('50'); b.run(1e6); // ERASE SONG 50
    const after = D.parseMemory(b.dumpArea());
    const appended = D.appendPattern(pats[0], pats[1]);
    res.unitFunctions = {
      copy: eq(after.patterns[40].bytes, pats[1]),
      append: eq(after.patterns[0].bytes, appended) && D.decodePattern(appended).loop === 288,
      refusedAppend: D.appendPattern(appended, pats[2]) === null,
      erasePattern: eq(after.patterns[2].bytes, [0]),
      songAppend: eq(after.songs[0].bytes, D.appendSong(songs[0], songs[1])),
      songCopyErased: eq(after.songs[50].bytes, [0]),
      valid: after.valid,
    };
    // Reframe: 0 pressed in Pattern 7 while the pattern plays (its second pass, about tick 30): the notes as the
    // editor's Reframe gives them for the point the OS took
    const r = D.encodePattern({ beats: 4, beatNote: 1, measures: 1, events: [ev(0, 0), ev(24, 1, { tuning: 9 }), ev(48, 2), ev(72, 3, { volume: 2 })] });
    b = boot(); load(D.buildMemory([], [r]));
    b.tap(KEYS.pattern); digits('00'); fn(KEYS.pattern, 7);
    const T = D.tickPeriod(120) * 4e6, t0 = b.cpu.cycles;
    b.tap(KEYS.startStop);
    b.run(t0 + (96 + 28) * T - b.cpu.cycles); b.tap(KEYS.digit(0)); // (the panel is read every 32 passes of the main loop: a key held 50 ms)
    b.run(t0 + 400 * T - b.cpu.cycles); b.tap(KEYS.startStop); b.run(1e6);
    const os = D.parseMemory(b.dumpArea()).patterns[0];
    const at = (96 - os.events.find((e) => e.sound === 0).tick) % 96;
    const mine = D.reframeEvents(D.decodePattern(r).events, at, 96);
    const sig = (evs) => JSON.stringify(evs.map((e) => [e.tick, e.sound, e.pan, e.tuning, e.volume]));
    res.unitFunctions.reframe = at > 0 && sig(os.events) === sig(mine) && os.length === 96 && os.loop === 96;
    res.unitFunctions.reframeAt = at;
    res.unitFunctions.ok = Object.entries(res.unitFunctions).every(([k, v]) => k === 'reframeAt' || Boolean(v));
  }

  // ------------------------------------------------------------------ play: an editor-built song from MIDI clock
  {
    const pats = [], songs = [];
    pats[0] = D.encodePattern({ beats: 4, beatNote: 1, measures: 1, events: [ev(0, 0, { volume: 7 }), ev(24, 1, { tuning: 20 }), ev(48, 5, { volume: 2 }), ev(72, 1, { pan: 1, reverse: true })] });
    pats[1] = D.encodePattern({ beats: 3, beatNote: 1, measures: 2, events: [ev(0, 6, { tuning: 31 }), ev(66, 7, { volume: 4 }), ev(140, 2, { tuning: 3 })] });
    pats[2] = D.encodePattern({ beats: 2, beatNote: 3, measures: 1, events: [ev(6, 4, { volume: 6 }), ev(6, 3), ev(18, 15)] });
    songs[0] = D.encodeSong({ tempo: 150, tempoOn: true, human: 0, steps: [{ kind: 'repeat' }, { kind: 'pattern', n: 0 }, { kind: 'endRepeat', n: 1 }, { kind: 'volume', n: 3, softer: true }, { kind: 'subsong', n: 4 }, { kind: 'tempo', n: 4 }, { kind: 'pattern', n: 2 }] });
    songs[4] = D.encodeSong({ tempo: 90, tempoOn: true, steps: [{ kind: 'pattern', n: 1 }, { kind: 'volume', n: 6 }, { kind: 'pattern', n: 2 }] });
    const mem = D.buildMemory(songs, pats), parsed = D.parseMemory(mem);
    b = boot(); load(mem);
    fn(KEYS.control, 8); key(KEYS.right); // External Clock In: MIDI
    b.send([0xf3, 0]); b.settle(); b.tap(KEYS.song); // Song Select 00, SONG
    b.send([0xfa]); b.settle(); b.takeSent(); b.voices.length = 0;
    const plan = D.songPlan(parsed.songs, parsed.patterns, 0);
    const want = [];
    for (const st of plan.steps) for (const e of parsed.patterns[st.n].events) {
      want.push({ tick: st.tick + e.tick, key: D.SOUNDS[e.sound].key, vel: 16 * e.volume + 8, tune: D.TUNE_KEY + e.tuning, rev: e.reverse, dac: D.volumeDac(e.volume, st.level) });
    }
    const total = plan.ticks;
    const stream = [], voicesAt = [];
    for (let c = 0; c < total + 8; c++) {
      b.send([0xf8]); b.run(30000);
      stream.push(...b.takeSent());
      for (const v of b.voices.splice(0)) if (!(v.start === 0x8078 && v.len === 3)) voicesAt.push({ ...v, clock: c });
    }
    // the TOM's own clock out (F8) counts the ticks; a hit is 9n [3D 3D 3D 00 when its reverse changes] T T K V K 00
    // T 00 (running status): key 61 toggles reverse, 65-96 the tuning, then the sound's key at its volume x 16 + 8;
    // the marker F0 01 7F F7
    const hits = [], markers = [];
    let tick = 0, i = 0, status = 0, data = [], tune = null, rev = false;
    while (i < stream.length) {
      const x = stream[i++];
      if (x === 0xf8) { tick++; continue; }
      if (x === 0xf0) { const z = stream.indexOf(0xf7, i); if (stream[i] === 1 && stream[i + 1] === 0x7f) markers.push(tick); i = z + 1; continue; }
      if (x & 0x80) { status = x; data = []; continue; }
      data.push(x);
      if (data.length < 2 || (status & 0xf0) !== 0x90) continue;
      const [k, v] = data; data = [];
      if (!v) continue;
      if (k === D.REVERSE_KEY) rev = !rev;
      else if (k >= D.TUNE_KEY) tune = k;
      else hits.push({ tick, key: k, vel: v, tune, rev });
    }
    const k2 = (x) => `${x.tick}:${x.key}:${x.vel}:${x.tune}${x.rev ? 'R' : ''}`;
    const got = hits.filter((x) => x.tick < total).map(k2).sort(), exp = want.map(k2).sort();
    // the DAC volume of each voice the OS started (the clock it came at = the hit's tick, 0 at the first)
    const dacs = voicesAt.filter((v) => v.clock < total).map((v) => `${v.clock}:${v.r0 & 15}`).sort();
    const dacWant = want.filter((x) => x.key !== D.SOUNDS[D.TRIGGER].key).map((x) => `${x.tick}:${x.dac}`).sort(); // the Trigger Out starts no voice
    const ends = plan.steps.map((s) => s.tick + parsed.patterns[s.n].loop);
    const again = hits.filter((x) => x.tick >= total && x.tick < total + 2).map((x) => ({ ...x, tick: x.tick - total })).map(k2);
    res.play = {
      ok: JSON.stringify(got) === JSON.stringify(exp) && JSON.stringify(dacs) === JSON.stringify(dacWant) && JSON.stringify(markers.slice(0, ends.length)) === JSON.stringify(ends) && again.length > 0 && again.every((x) => exp.includes(x)),
      hits: got.length, want: exp.length, firstDiff: got.find((x, j) => x !== exp[j]) ?? null, dacDiff: dacs.find((x, j) => x !== dacWant[j]) ?? null,
      plan: plan.steps.map((s) => `${s.n}@${s.tick} L${s.level} ${s.tempo}`), markers, total,
    };
    // the tempo in force after the steps (the OS's 8191): the plan's last tempo
    res.play.tempo = b.mem[0x8191];
  }

  // ------------------------------------------------------------------ mix
  {
    b = boot();
    const sets = [[1, { pan: 1, tuning: 31, volume: 7 }], [6, { pan: 2, tuning: 0, volume: 1 }], [7, { pan: 3, tuning: 9, volume: 4 }], [0, { pan: 2, tuning: 16, volume: 3 }], [4, { pan: 1, tuning: 22, volume: 0 }]];
    const want = initMix();
    for (const [s, m] of sets) {
      for (const msg of soundMessages(s, m, 0)) b.send(msg);
      b.settle();
      want[2 * s] = m.pan << 6; want[2 * s + 1] = (m.tuning << 3) | Math.max(1, m.volume); // Option 2 on: a velocity gives 1-7
    }
    const got = b.mem.slice(0x82a4, 0x82c4);
    res.mix = { ok: eq(got, want), got: hex(got), want: hex(want) };
    // Option 2 off (Control 13, > to option 2, key 0): volume 00 from CC 1
    fn(KEYS.control, 13); key(KEYS.right); key(KEYS.digit(0));
    const opt1 = b.mem[0x82db];
    for (const msg of soundMessages(4, { pan: 1, tuning: 22, volume: 0 }, 0)) b.send(msg);
    b.settle();
    res.mix.volume0 = (b.mem[0x82a5 + 8] & 7) === 0 && !(opt1 & 2);
    // "Set all 15 instruments"
    b = boot();
    const mix = Uint8Array.from({ length: 32 }, (_, i) => (i & 1 ? (((i * 7) % 32) << 3) | (1 + (i % 7)) : (1 + (i % 3)) << 6));
    mix[30] = 0xc0; mix[31] = 0x85;
    for (const m of def.objects[1].sendAll.build(mix, { channel: 0 })) b.send(m);
    b.settle();
    res.mix.all = eq(b.mem.slice(0x82a4, 0x82c4), mix);
    res.mix.ok &&= res.mix.volume0 && res.mix.all;
  }

  // ------------------------------------------------------------------ keys
  {
    b = boot();
    const starts = Array.from({ length: 16 }, (_, s) => word(0x8080 + 4 * s));
    const bad = [];
    for (let k = 30; k <= 100; k++) {
      b.voices.length = 0;
      b.send([0x90, k, 72]); b.settle(); b.send([0x80, k, 0]); b.settle();
      const played = b.voices.filter((v) => !(v.start === 0x8078 && v.len === 3)).map((v) => starts.findIndex((a, s) => s < b.mem[0x80fd] && (v.start === a || v.start === a + b.mem[0x8082 + 4 * s] + (b.mem[0x8083 + 4 * s] << 8))));
      const s = D.soundOfKey(k);
      const exp = s == null || s >= 8 ? [] : [s]; // no cartridge: 8-14 silent; 15 (key 60) pulses the Trigger Out
      if (JSON.stringify(played) !== JSON.stringify(exp)) bad.push({ key: k, want: exp, played });
    }
    // a held tune key (70: tuning 5) and the Snare: the voice's rate is the tuning table's (3400) for 5
    b.voices.length = 0;
    b.send([0x90, D.TUNE_KEY + 5, 64, 0x90, 38, 64]); b.settle(); b.send([0x80, 38, 0, 0x80, D.TUNE_KEY + 5, 0]); b.settle();
    const snareLen = word(0x8082 + 4);
    const rate = b.voices.find((v) => v.start === starts[1] || v.start === starts[1] + snareLen)?.rate; // forwards or reversed (key 61 above toggled it)
    res.keys = { ok: !bad.length && rate === rom[0x3400 + 5 + 1] && (b.mem[0x82a7] >> 3) === 5, bad, rate };
  }

  // ------------------------------------------------------------------ power on
  {
    b = boot(); load(demoMemory());
    for (const msg of soundMessages(2, { pan: 1, tuning: 3, volume: 2 }, 0)) b.send(msg);
    b.settle();
    const ram = b.mem.slice(0x8000, 0xa000);
    const again = (held) => { const n = new Tom(rom, { internal }); n.mem.set(ram, 0x8000); if (held) n.held = [KEYS.fnUp, KEYS.fnDown]; n.boot(800); n.held = []; return n; };
    const cold = again(false), kept = again(true);
    res.powerOn = {
      ok: eq(cold.mem.slice(0x82a4, 0x82c4), initMix()) && kept.mem[0x82a8] === 0x40 && kept.mem[0x82a9] === 0x1a && eq(cold.dumpArea(), demoMemory()) && eq(kept.dumpArea(), demoMemory()),
      reset: hex(cold.mem.slice(0x82a8, 0x82aa)), keptWithKeys: hex(kept.mem.slice(0x82a8, 0x82aa)),
    };
  }

  // ------------------------------------------------------------------ texts: the display against the editor's
  {
    // every song step code in one song, walked in Build Song with '>'
    const codes = [...Array.from({ length: 0xf0 }, (_, c) => c)];
    const songs = [D.encodeSong({ tempo: 100, steps: codes.map(D.stepOf) })];
    b = boot(); load(D.buildMemory(songs, []));
    b.tap(KEYS.song); digits('00'); fn(KEYS.song, 2);
    const segs = (t) => Array.from(t).map((c) => SEGMENTS[c] ?? -1);
    const bad = [];
    for (let i = 0; i < codes.length; i++) {
      const d = b.displaySeen(), want = D.stepText(D.stepOf(codes[i]));
      if (!eq(d.raw.slice(2), segs(want.text)) || d.dp !== want.dp) bad.push({ code: codes[i].toString(16), shown: d.text, dp: d.dp, want: want.text, wantDp: want.dp });
      b.tap(KEYS.right);
    }
    const endShown = b.displaySeen();
    if (!eq(endShown.raw.slice(2), segs(' E'))) bad.push({ code: 'ff', shown: endShown.text });
    // time signatures (Pattern 11), the improv % and stack (5, 6), initial tempo and human factor (Song 10, 11)
    const pats = Array.from({ length: 8 }, (_, n) => D.encodePattern({ beats: 1 + n * 9, beatNote: n, measures: 1 + n, improv: n * 14, stack: n % 2 === 1, events: [] }));
    const songs2 = [D.encodeSong({ tempo: 40, tempoOn: true, human: 0 }), D.encodeSong({ tempo: 240, tempoOn: true, human: 99 }), D.encodeSong({ tempo: 133, tempoOn: false, human: 7 })];
    b = boot(); load(D.buildMemory(songs2, pats));
    for (let n = 0; n < 8; n++) {
      b.tap(KEYS.pattern); digits(D.pp2(n));
      const p = D.decodePattern(pats[n]);
      fn(KEYS.pattern, 11); const ts = text();
      fn(KEYS.pattern, 10); const ms = text();
      fn(KEYS.pattern, 5); const im = text();
      fn(KEYS.pattern, 6); const sk = text();
      const w = [D.pp2(p.beats) + D.BEAT_NOTES[n], `  ${D.pp2(p.measures)}`, `0F${D.pp2(p.improv)}`, `5T${p.stack ? 'on' : '0F'}`];
      if (JSON.stringify([ts, ms, im, sk]) !== JSON.stringify(w)) bad.push({ pattern: n, shown: [ts, ms, im, sk], want: w });
    }
    for (let n = 0; n < 3; n++) {
      b.tap(KEYS.song); digits(D.pp2(n));
      const s = D.decodeSong(songs2[n]);
      fn(KEYS.song, 10); const tp = text();
      fn(KEYS.song, 11); const hf = text();
      const w = [D.initialTempoText(s), `HF${D.pp2(s.human)}`];
      if (JSON.stringify([tp, hf]) !== JSON.stringify(w)) bad.push({ song: n, shown: [tp, hf], want: w });
    }
    // the factory MIDI settings (not in the dump): channel 01, mode 1, Options 1-8 (Control 10, 11, 13), clock out 24
    b = boot();
    fn(KEYS.control, 10); const ch = text();
    fn(KEYS.control, 11); const mode = text();
    fn(KEYS.control, 9); const co = text();
    fn(KEYS.control, 13);
    const opts = [];
    for (let k = 0; k < 8; k++) { opts.push(text()); b.tap(KEYS.right); }
    const factory = ['CH01', '  01', 'Co24', ' 1 1', ' 2on', ' 3on', ' 40F', ' 5on', ' 6on', ' 70F', ' 8on'];
    if (JSON.stringify([ch, mode, co, ...opts]) !== JSON.stringify(factory)) bad.push({ factory: [ch, mode, co, ...opts] });
    res.texts = { ok: !bad.length, steps: codes.length + 1, factory: [ch, mode, co, ...opts], bad: bad.slice(0, 12) };
  }

  // ------------------------------------------------------------------ cartridge
  if (cart) {
    b = boot({ cart });
    const ch = [...soundHeaders(cart.subarray(0, 0x8000), 0x40), ...soundHeaders(cart.subarray(0x8000), 0x00)];
    const n = Math.min(15, 8 + ch.length);
    const got = Array.from({ length: n - 8 }, (_, i) => word(0x8080 + 4 * (8 + i)));
    const played = [];
    for (let s = 8; s < n; s++) {
      b.voices.length = 0; b.send([0x90, D.SOUNDS[s].key, 72]); b.settle(); b.send([0x80, D.SOUNDS[s].key, 0]); b.settle();
      played.push(b.voices.filter((v) => !(v.start === 0x8078 && v.len === 3)).map((v) => v.start)[0] === got[s - 8]);
    }
    res.cartridge = { ok: b.mem[0x80fd] === n && eq(got, ch.slice(0, n - 8).map((x) => x.start)) && played.every(Boolean), sounds: b.mem[0x80fd], cart: ch.length };
  }
  return res;
}

/** Segment codes of the display characters the editor's texts use (the OS's table at 3320). */
const SEGMENTS = { 0: 0x3f, 1: 0x06, 2: 0x5b, 3: 0x4f, 4: 0x66, 5: 0x6d, 6: 0x7d, 7: 0x07, 8: 0x7f, 9: 0x6f, ' ': 0, '[': 0x39, ']': 0x0f, T: 0x31, U: 0x3e, E: 0x79, C: 0x39, L: 0x38, r: 0x50, F: 0x71, n: 0x54, o: 0x5c };
void SEG_TABLE;

export const allOk = (res) => Object.values(res).flatMap((r) => (Array.isArray(r) ? r : [r])).every((r) => r.ok);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [romPath = 're/sequential/tom/work/tom16.bin', soundPath = 're/sequential/tom/fw/x/TOMinbth.bin', out] = process.argv.slice(2);
  const cartPath = 're/sequential/tom/fw/x/bas8bth.bin';
  const res = check(readFileSync(romPath), readFileSync(soundPath), existsSync(cartPath) ? readFileSync(cartPath) : null);
  const all = allOk(res);
  console.log(JSON.stringify(res, null, 1));
  console.log(all ? 'all as the OS' : 'DIFFERENCES');
  if (out) writeFileSync(out, JSON.stringify(res, null, 1));
  process.exitCode = all ? 0 : 1;
}
