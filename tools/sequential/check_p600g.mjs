// The GliGli Prophet-600 editor (js/devices/defs/sequential-prophet-600-gligli.js) against the unit's own firmware 2.0:
// the hex of `Sequential Circuits_Prophet_600 (gligli V 2.0).zip` run on the AVR core (tools/sequential/avr_core.mjs)
// in the board model tools/sequential/p600g_board.mjs (the Z80 bus, the 6850, the panel, the pots and the
// sample-and-holds as the Prophet-600 has them; flash written by SPM).
// usage: node tools/sequential/check_p600g.mjs [HEX] [OUT.json]
//   HEX  the firmware (default re/sequential/prophet-600/gligli-fw/x/p600firmware_stable_2_0.hex)
// The checks (each { ok, ... }):
//   boot       the hex runs from reset: the welcome text "GliGli's P600 upgrade Ver 2.00" (the display's RAM text and
//              the segments), the screen texts of the editor's keypad table in the hex, the edit buffer found in RAM
//   store      presets sent by the editor (the basic patch, the factory set converted, random ones, raw bytes) land in
//              their flash pages byte for byte, the rest of the page zero
//   load       a program change unpacks each into the edit buffer as the editor's fields (stepped, continuous, chord)
//   dump       From Tape + 6 sends every stored preset (and only those): each one decodes to the stored page;
//              "presets dumped"
//   cc         every parameter's controllers from the editor set exactly that field (continuous: the value with bits
//              0-1 cleared); nothing in manual mode
//   send       the editor's Send (CC 0 = 1, then every controller) leaves the edit buffer equal to the preset but for
//              the chord and the continuous parameters' bits 0-1
//   originals  the 100 SCI factory programs sent as original program messages: each page = the editor's unitImport()
//              of the program over the sound playing; the editor's own conversion differs only in the documented fields
//   pacing     messages back to back: the next one after a store is lost; the editor's pacing (gapAfter, minGap) lands
//              every preset; the smallest gap after an F7; a controller sent at once after a program change is lost
//   texts      every keypad parameter (0-9, first and second press) and every value the unit shows text for: the
//              display's "<name> = <value>" = the editor's KEYPAD table; knob values: the digits and dot of value >> 8
//   modes      CC 0 = 1 / 0: preset / manual mode (the Preset light, the settings saved); program change only in preset
//              mode, not for the preset playing, not to an empty slot
//   versions   a version 1 page loads with the fields it lacks kept from the sound playing; page numbers over 99 in a
//              preset message are written as they are (the manual preset's page 219 included)
//   quirks     keyboard tracking with both switches on; LFO shapes 6 / 7; texts for values without one
//   play       a note in plays a voice (the amplifier CV rises); a key on the panel goes out as a MIDI note (+24)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { P600G, splitMidi, STORAGE, PAGE, MANUAL_PAGE, SETTINGS_PAGE, CV, POTS, MS } from './p600g_board.mjs';
import def, { PARAMS, BY_KEY, KEYPAD, STEP_BITS, PRESET_SIZE, presetFrame, decodePreset, isPreset, initPreset, blankPreset, unitImport, convertOriginal, factoryPrograms, allCCs, contCCs, stepCC, _test } from '../../js/devices/defs/sequential-prophet-600-gligli.js';
import { programFrame as originalFrame } from '../../js/devices/defs/sequential-prophet-600.js';
import { writeParam, readParam } from '../../js/core/model/memmap.js';

const [hexPath = 're/sequential/prophet-600/gligli-fw/x/p600firmware_stable_2_0.hex', outPath = 're/sequential/prophet-600/gligli-check.json'] = process.argv.slice(2);
if (!existsSync(hexPath)) { console.error(`No firmware at ${hexPath}`); process.exit(1); }
const HEX = readFileSync(hexPath, 'utf8');
const { CP_AT, SP_AT } = _test;
const eq = (a, b) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const hex = (a) => Array.from(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');
const obj = def.objects[0];
const P = (k) => BY_KEY.get(k);
let seed = 12345;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const res = {};
const t0 = Date.now();

// ------------------------------------------------------------------ the unit
function boot({ settings = {}, pages = {}, ms = 1500 } = {}) {
  const b = new P600G(HEX, { settings: { presetMode: 1, ...settings }, pages });
  b.boot(ms);
  b.takeSent();
  return b;
}
let PRESET_RAM = -1, TEXT_RAM = -1;
const ramPreset = (b) => b.cpu.data.slice(PRESET_RAM, PRESET_RAM + 91);
/** The edit buffer as the 2.0 code keeps it (struct preset_s): stepped[25], continuous[30] (LE), chord[6]. */
function ramImage(d) {
  const out = [];
  for (let sp = 0; sp < 25; sp++) out.push(d[SP_AT(sp)]);
  for (let cp = 0; cp < 30; cp++) out.push(d[CP_AT(cp)], d[CP_AT(cp) + 1]);
  out.push(...d.slice(90, 96));
  return out;
}
const text = (b) => { const d = b.cpu.data; let s = ''; for (let a = TEXT_RAM; d[a] && s.length < 49; a++) s += String.fromCharCode(d[a]); return s.trim(); };
/**
 * Send messages as the editor's client does (generic/objects.js sendOut): a list holding SysEx goes through the queue,
 * each message minGap + gapAfter(previous) ms after the one before; a list of channel messages goes out back to back.
 * `fast` sends everything back to back.
 */
function sendPaced(b, msgs, { fast = false } = {}) {
  const queued = !fast && msgs.some((m) => m[0] === 0xf0);
  let next = b.now;
  for (const m of msgs) {
    if (queued && b.now < next) b.run((next - b.now) / MS);
    b.send(m);
    next = b.now + (def.gapAfter(m) + def.minGap) * MS;
  }
  b.settle(queued ? 60 : 250); // the unit works through a burst of controllers for a while after the last byte
}
/** Run until the unit has sent nothing for `quiet` ms. */
function untilQuiet(b, quiet = 400, max = 20000) {
  let n = b.acia.sent.length, still = 0;
  for (let t = 0; t < max && still < quiet; t += 50) { b.run(50); if (b.acia.sent.length === n) still += 50; else { still = 0; n = b.acia.sent.length; } }
}
function randomPreset(valid = true) {
  const d = blankPreset();
  if (!valid) { for (let i = 5; i < PRESET_SIZE; i++) d[i] = rnd(256); return d; }
  for (let cp = 0; cp < 30; cp++) { const v = rnd(65536); d[CP_AT(cp)] = v & 0xff; d[CP_AT(cp) + 1] = v >> 8; }
  STEP_BITS.forEach((bits, sp) => { d[SP_AT(sp)] = rnd(1 << bits); });
  const n = rnd(7);
  for (let i = 0; i < 6; i++) d[90 + i] = i < n ? (i ? rnd(24) : 0) : 0xff;
  return d;
}

// ------------------------------------------------------------------ boot
{
  const b = boot({ ms: 2500 });
  const d = b.cpu.data;
  const want = ramImage(initPreset());
  for (let a = 0x100; a < 0x2100 - 91 && PRESET_RAM < 0; a++) if (want.every((v, i) => d[a + i] === v)) PRESET_RAM = a;
  const welcome = ' GliGli\'s P600 upgrade Ver 2.00 ';
  for (let a = 0x100; a < 0x2100 - welcome.length && TEXT_RAM < 0; a++) if ([...welcome].every((c, i) => d[a + i] === c.charCodeAt(0))) TEXT_RAM = a;
  // the screen texts of the editor's keypad table, in the hex (ui.c's strings, 0xD891-0xDA6D)
  const img = b.image;
  const strings = new Set();
  let cur = '';
  for (let a = 0xd800; a < 0xdb00; a++) { if (img[a]) cur += String.fromCharCode(img[a]); else { if (cur) strings.add(cur); cur = ''; } }
  const has = (t) => [...strings].some((x) => x.endsWith(t));
  const texts = KEYPAD.flatMap(([name, , values]) => [name, ...Object.values(values || {})]);
  const missing = texts.filter((t) => !has(t));
  // the segments the display shows while the welcome text scrolls (the left digit's run)
  b.displayLog = [];
  b.run(1500);
  const seg = b.displayLog.filter((e) => e.col === 1).map((e) => e.v & 0x7f).filter((v, i, a) => !i || v !== a[i - 1]);
  res.boot = { ok: PRESET_RAM > 0 && TEXT_RAM > 0 && !missing.length, presetRam: PRESET_RAM.toString(16), textRam: TEXT_RAM.toString(16), welcome: welcome.trim(), missingTexts: missing, segments: hex(seg.slice(0, 12)), flashWrites: b.flashWrites.map((w) => w.page) };
  console.log('boot', res.boot.ok, `edit buffer at ${res.boot.presetRam}, display text at ${res.boot.textRam}`);
}
if (PRESET_RAM < 0) { writeFileSync(outPath, JSON.stringify(res, null, 1)); process.exit(1); }

// ------------------------------------------------------------------ store, load, dump
const factory = factoryPrograms();
const sets = [
  ['basic patch', 0, initPreset()],
  ...[0, 7, 23, 51, 99].map((pp) => [`factory ${pp} converted`, pp === 0 ? 1 : pp, convertOriginal(factory[pp])]),
  ...Array.from({ length: 10 }, (_, i) => [`random ${i}`, 30 + i, randomPreset(true)]),
  ...Array.from({ length: 4 }, (_, i) => [`raw bytes ${i}`, 60 + i, randomPreset(false)]),
];
{
  const b = boot();
  sendPaced(b, sets.map(([, n, d]) => presetFrame(n, d)));
  const stores = sets.map(([label, n, d]) => {
    const page = b.page(n);
    return { label, n, ok: eq(page.subarray(0, PRESET_SIZE), d) && page.subarray(PRESET_SIZE).every((x) => x === 0), page: eq(page.subarray(0, PRESET_SIZE), d) ? undefined : hex(page.subarray(0, PRESET_SIZE)) };
  });
  res.store = { ok: stores.every((x) => x.ok), count: stores.length, failed: stores.filter((x) => !x.ok) };
  console.log('store', res.store.ok, stores.length);
  // load: a program change to each (another first, as the unit ignores the preset playing)
  const loads = sets.map(([label, n, d]) => {
    b.send([0xc0, n === 0 ? 1 : 0]); b.run(60);
    b.send([0xc0, n]); b.run(60);
    const ram = ramPreset(b);
    return { label, n, ok: eq(ram, ramImage(d)), ram: eq(ram, ramImage(d)) ? undefined : hex(ram) };
  });
  res.load = { ok: loads.every((x) => x.ok), count: loads.length, failed: loads.filter((x) => !x.ok) };
  console.log('load', res.load.ok);
  // dump: From Tape + 6
  b.takeSent();
  b.hold('fromTape', true); b.run(60);
  b.press('6', { after: 100 });
  b.hold('fromTape', false);
  untilQuiet(b);
  const got = splitMidi(b.takeSent()).filter((m) => m[0] === 0xf0);
  const shown = text(b);
  const stored = [...new Set(sets.map(([, n]) => n))].sort((x, y) => x - y);
  const decoded = got.map((m) => ({ m, ...decodePreset(m) }));
  const each = decoded.map(({ n, data, page, m }) => ({ n, ok: isPreset(m) && eq(data, b.page(n).subarray(0, PRESET_SIZE)), extra: page.length > PRESET_SIZE ? hex(page.subarray(PRESET_SIZE)) : '', length: m.length, editorFrameEqual: eq(m, presetFrame(n, data)) }));
  res.dump = {
    ok: eq(decoded.map((x) => x.n), stored) && each.every((x) => x.ok) && shown === 'presets dumped',
    count: got.length, numbers: decoded.map((x) => x.n).join(','), shown,
    staleTail: each.filter((x) => x.extra).length, editorFrameEqual: each.filter((x) => x.editorFrameEqual).length, failed: each.filter((x) => !x.ok),
    note: 'the unit packs whole chunks of 4: the last one carries 0-3 stale bytes of its buffer after the preset (never read)',
  };
  console.log('dump', res.dump.ok, got.length, `"${shown}"`);
}

// ------------------------------------------------------------------ controllers
{
  const b = boot();
  const base = randomPreset(true);
  sendPaced(b, [presetFrame(5, base), [0xc0, 5]]);
  b.run(100);
  const d = Uint8Array.from(base);
  const fails = [];
  let n = 0;
  const checkNow = (label) => {
    const ram = ramPreset(b), want = ramImage(d);
    // continuous: bits 0-1 cleared by the controllers
    for (let cp = 0; cp < 30; cp++) { want[25 + 2 * cp] &= 0xfc; ram[25 + 2 * cp] &= 0xfc; }
    n++;
    if (!eq(ram, want)) fails.push({ label, ram: hex(ram), want: hex(want) });
  };
  // clear bits 0-1 everywhere first (a full Send), then every parameter's values
  sendPaced(b, allCCs(d));
  checkNow('send');
  for (const p of PARAMS) {
    if (!p.send) continue;
    const vals = p.size === 2 ? [0, 4, 0x1234, 0x8000, 0xfffc, rnd(65536)] : Array.from({ length: (p.options ? p.options.length : (p.max ?? 1) + 1) }, (_, i) => (p.options ? p.options[i][0] : i));
    for (const v of vals) {
      writeParam(d, p, v);
      sendPaced(b, p.send(readParam(d, p), { channel: 0 }, d));
      checkNow(`${p.key} = ${v}`);
    }
  }
  // manual mode: controllers do nothing
  sendPaced(b, [[0xb0, 0, 0]]);
  const before = ramPreset(b);
  sendPaced(b, contCCs(7, 0x4444).concat([stepCC(17, 1)]));
  const manualIgnored = eq(ramPreset(b), before);
  res.cc = { ok: !fails.length && manualIgnored, checks: n, failed: fails.slice(0, 5), manualIgnored };
  console.log('cc', res.cc.ok, n);
}

// ------------------------------------------------------------------ Send
{
  const b = boot();
  const sends = [];
  for (let i = 0; i < 6; i++) {
    const d = randomPreset(true);
    const was = ramPreset(b);
    sendPaced(b, obj.sendAll.build(d, { channel: 0 }));
    const ram = ramPreset(b), want = ramImage(d);
    for (let cp = 0; cp < 30; cp++) want[25 + 2 * cp] &= 0xfc;
    for (let k = 0; k < 6; k++) want[85 + k] = was[85 + k]; // the chord: stored only
    for (let cp = 0; cp < 30; cp++) ram[25 + 2 * cp] &= 0xfc;
    sends.push({ i, ok: eq(ram, want), preset: eq(ram, want) ? undefined : hex(d), ram: eq(ram, want) ? undefined : hex(ram), want: eq(ram, want) ? undefined : hex(want) });
  }
  res.send = { ok: sends.every((x) => x.ok), count: sends.length, messages: obj.sendAll.build(initPreset(), {}).length, failed: sends.filter((x) => !x.ok) };
  console.log('send', res.send.ok);
}

// ------------------------------------------------------------------ original programs
{
  const b = boot();
  // a sound playing with its own version 2 fields (the importer keeps them)
  const playing = randomPreset(true);
  sendPaced(b, [presetFrame(98, playing), [0xc0, 98]]);
  b.run(100);
  const before = ramPreset(b);
  sendPaced(b, factory.map((prog, pp) => originalFrame(prog, pp)));
  const rows = factory.map((prog, pp) => {
    const page = b.page(pp).subarray(0, PRESET_SIZE);
    const want = unitImport(prog, playing);
    return { pp, ok: eq(page, want), page: eq(page, want) ? undefined : hex(page), want: eq(page, want) ? undefined : hex(want) };
  });
  // the editor's own conversion: differs from the unit's import in the LFO destinations and amount only (and the
  // fields the original lacks, taken from the base instead of the sound playing)
  const diffs = new Set();
  factory.forEach((prog) => {
    const a = unitImport(prog, initPreset()), c = convertOriginal(prog, initPreset());
    for (let i = 0; i < PRESET_SIZE; i++) if (a[i] !== c[i]) diffs.add(i === SP_AT(11) ? 'LFO destinations' : PARAMS.find((p) => p.offset === i || (p.size === 2 && p.offset + 1 === i))?.key ?? i);
  });
  res.originals = { ok: rows.every((x) => x.ok) && eq(ramPreset(b), before), count: rows.length, playingKept: eq(ramPreset(b), before), editorConversionDiffers: [...diffs], failed: rows.filter((x) => !x.ok).slice(0, 3) };
  console.log('originals', res.originals.ok, [...diffs].join(','));
}

// ------------------------------------------------------------------ pacing
{
  const presets = Array.from({ length: 20 }, () => randomPreset(true));
  const frames = presets.map((d, i) => presetFrame(i, d));
  const landed = (b) => presets.filter((d, i) => eq(b.page(i).subarray(0, PRESET_SIZE), d)).length;
  let b = boot();
  sendPaced(b, frames, { fast: true });
  const fast = landed(b);
  b = boot();
  sendPaced(b, frames);
  const paced = landed(b);
  // the smallest gap after each F7 that lands all
  let smallest = null;
  for (const gap of [6, 8, 10, 11, 12, 13, 14]) {
    b = boot();
    for (const f of frames) { b.send(f); while (b.acia.rx.length) b.run(0.05); b.run(gap); }
    b.settle(60);
    if (landed(b) === frames.length) { smallest = gap; break; }
  }
  // controllers back to back after a program change (the unit saves its settings with interrupts off): some are lost;
  // a Send (controllers only) on its own lands whole
  b = boot();
  sendPaced(b, [presetFrame(3, presets[3]), presetFrame(4, presets[4])]);
  sendPaced(b, [[0xc0, 3]]);
  const target = presets[9];
  const wantSend = ramImage(target);
  for (let cp = 0; cp < 30; cp++) wantSend[25 + 2 * cp] &= 0xfc;
  const sendEq = () => { const r = ramPreset(b); for (let cp = 0; cp < 30; cp++) r[25 + 2 * cp] &= 0xfc; for (let k = 0; k < 6; k++) r[85 + k] = wantSend[85 + k]; return eq(r, wantSend); };
  sendPaced(b, [[0xc0, 4], ...allCCs(target)], { fast: true });
  const lostAfterPc = !sendEq();
  sendPaced(b, allCCs(target), { fast: true });
  const sendAlone = sendEq();
  res.pacing = { ok: fast < frames.length && paced === frames.length && smallest !== null && smallest + def.minGap <= 40 && lostAfterPc && sendAlone, sendBackToBack: sendAlone, fastLanded: fast, pacedLanded: paced, of: frames.length, smallestGapMs: smallest, gapAfter: def.gapAfter(frames[0]), ccLostRightAfterProgramChange: lostAfterPc };
  console.log('pacing', res.pacing.ok, `fast ${fast}/${frames.length}, paced ${paced}, smallest gap ${smallest} ms`);
}

// ------------------------------------------------------------------ screen texts
{
  const b = boot();
  const d = initPreset();
  sendPaced(b, [presetFrame(10, d), [0xc0, 10]]);
  b.press('toTape'); // preset mode: the additional parameters page (To Tape lit)
  const rows = [];
  const show = (i) => { const digit = i % 10; b.press(String((digit + 1) % 10)); b.press(String(digit)); if (i >= 10) b.press(String(digit)); return text(b); };
  const digits = () => {
    // after the scroll: the two digits and the dot over a second (the dot blinks for 200-255)
    b.run(6000);
    let dot = 0, dark = 0;
    const segs = [b.display[1] & 0x7f, b.display[2] & 0x7f];
    for (let k = 0; k < 40; k++) { b.run(30); if (b.display[1] & 0x80) dot++; else dark++; }
    return { segs, dot: dot && dark ? 'blink' : dot ? 'on' : 'off' };
  };
  const SEG = { 0: 0x3f, 1: 0x06, 2: 0x5b, 3: 0x4f, 4: 0x66, 5: 0x6d, 6: 0x7d, 7: 0x07, 8: 0x7f, 9: 0x6f };
  KEYPAD.forEach(([name, key, values], i) => {
    const p = P(key);
    if (values) {
      for (const [v, t] of Object.entries(values)) {
        writeParam(d, p, +v);
        sendPaced(b, p.send(readParam(d, p), { channel: 0 }, d));
        const shown = show(i);
        rows.push({ i, name, v: +v, want: `${name} = ${t}`, shown, ok: shown === `${name} = ${t}` });
      }
    } else {
      for (const v of [0x0000, 0x2a00, 0x9c40, 0xd1fc]) {
        writeParam(d, p, v);
        sendPaced(b, p.send(v, { channel: 0 }));
        const shown = show(i);
        const dg = digits();
        const n = v >> 8;
        const ok = shown === `${name} =` && dg.segs[0] === SEG[Math.floor((n % 100) / 10)] && dg.segs[1] === SEG[n % 10] && dg.dot === (n > 199 ? 'blink' : n > 99 ? 'on' : 'off');
        rows.push({ i, name, v, want: `${name} = then ${String(n % 100).padStart(2, '0')} dot ${n > 199 ? 'blink' : n > 99 ? 'on' : 'off'}`, shown, digits: dg, editorShows: p.format(v), ok });
      }
    }
  });
  res.texts = { ok: rows.every((x) => x.ok), count: rows.length, failed: rows.filter((x) => !x.ok) };
  console.log('texts', res.texts.ok, rows.length);
}

// ------------------------------------------------------------------ modes, program change
{
  const b = boot({ settings: { presetMode: 0 } });
  const led = () => (b.display[0] >> 4) & 1; // plPreset = LED 4
  const a = { manualLed: led() };
  sendPaced(b, [presetFrame(20, randomPreset(true)), presetFrame(21, randomPreset(true))]);
  b.flashWrites = [];
  sendPaced(b, [[0xb0, 0, 1]]); b.run(200);
  a.presetLed = led(); a.settingsSaved = b.flashWrites.map((w) => w.page).join(',');
  const settings = () => Uint8Array.from([...b.page(SETTINGS_PAGE), ...b.page(SETTINGS_PAGE + 1)]); // the record spans two pages
  a.settingsMode = settings()[5 + 288 + 4];
  sendPaced(b, [[0xc0, 20]]); b.run(100);
  const at20 = ramPreset(b);
  a.pcLoads = eq(at20, ramImage(b.page(20)));
  a.numberSaved = settings()[5 + 288] === 20;
  // the preset playing: a program change to it is ignored (the stored page changed meanwhile)
  sendPaced(b, [presetFrame(20, initPreset()), [0xc0, 20]]); b.run(100);
  a.samePcIgnored = eq(ramPreset(b), at20);
  sendPaced(b, [[0xc0, 77]]); b.run(100);
  a.emptyIgnored = eq(ramPreset(b), at20);
  sendPaced(b, [[0xb0, 0, 0]]); b.run(200);
  a.manualAgain = led() === 0;
  sendPaced(b, [[0xc0, 21]]); b.run(100);
  a.pcIgnoredInManual = !eq(ramPreset(b), ramImage(b.page(21)));
  res.modes = { ok: a.manualLed === 0 && a.presetLed === 1 && a.settingsSaved === '220,221' && a.settingsMode === 1 && a.pcLoads && a.numberSaved && a.samePcIgnored && a.emptyIgnored && a.manualAgain && a.pcIgnoredInManual, ...a };
  console.log('modes', res.modes.ok);
}

// ------------------------------------------------------------------ older pages, page numbers
{
  const b = boot();
  const playing = randomPreset(true);
  sendPaced(b, [presetFrame(40, playing), [0xc0, 40]]);
  // a version 1 page: the mark, version 1, the 25 continuous, the 23 stepped (as beta 1.0 wrote them)
  const v1 = randomPreset(true);
  v1[4] = 1;
  const page = v1.slice(0, 78);
  sendPaced(b, [presetFrame(41, page), [0xc0, 41]]);
  const ram = ramPreset(b);
  const want = ramImage(v1);
  const wantV1 = want.slice();
  // the fields version 1 lacks keep the sound playing's (but the priority and chord, set to their defaults)
  const pl = ramImage(playing);
  for (const sp of [23, 24]) wantV1[sp] = pl[sp];
  for (let cp = 25; cp < 30; cp++) { wantV1[25 + 2 * cp] = pl[25 + 2 * cp]; wantV1[26 + 2 * cp] = pl[26 + 2 * cp]; }
  wantV1[18] = 0; // spAssignerPriority = apLast
  for (let k = 0; k < 6; k++) wantV1[85 + k] = k ? 0xff : 0;
  const v1ok = eq(ram, wantV1);
  // page numbers over 99: written as they are
  sendPaced(b, [presetFrame(150, initPreset()), presetFrame(MANUAL_PAGE, initPreset())]);
  const highOk = eq(b.page(150).subarray(0, PRESET_SIZE), initPreset()) && eq(b.page(MANUAL_PAGE).subarray(0, PRESET_SIZE), initPreset());
  res.versions = { ok: v1ok && highOk, version1: v1ok, version1Ram: v1ok ? undefined : hex(ram), pagesOver99Written: highOk };
  console.log('versions', res.versions.ok);
}

// ------------------------------------------------------------------ quirks: tracking with both switches, LFO 6 / 7, values without text
{
  const b = boot();
  const d = initPreset();
  const fil = (track, note) => {
    writeParam(d, P('trackHalf'), track & 1); writeParam(d, P('trackFull'), track >> 1);
    sendPaced(b, [presetFrame(50, d), [0xc0, 49], [0xc0, 50]]);
    b.send([0x90, note, 100]); b.run(120);
    const cv = b.cvs[CV.fil1];
    b.send([0x80, note, 0]); b.run(400);
    return cv;
  };
  sendPaced(b, [presetFrame(49, initPreset())]);
  const tracking = [0, 1, 2, 3].map((t) => ({ track: t, low: fil(t, 36), high: fil(t, 84) }));
  tracking.forEach((x) => { x.follows = x.high - x.low; });
  // texts the unit has none for: lfo range 2, prio 3 (the code appends the string at address 0)
  sendPaced(b, [[0xc0, 49]]);
  b.press('toTape');
  const noText = {};
  for (const [key, v, digit, twice] of [['lfoShift', 2, 2, true], ['priority', 3, 7, true], ['bendRange', 7, 6, true], ['modRange', 2, 3, true], ['lfoShape', 6, 1, false]]) {
    const dd = initPreset();
    writeParam(dd, P(key), v);
    sendPaced(b, P(key).send(v, { channel: 0 }, dd));
    b.press(String((digit + 1) % 10)); b.press(String(digit)); if (twice) b.press(String(digit));
    noText[`${key}=${v}`] = text(b);
  }
  // the dump of a preset ending in zeros (plain unison: the chord all 0) carries the previous one's bytes after it:
  // a preset with the wheel on "Vib" and the vibrato target 3, then a unison one with both 0
  const before = initPreset(); writeParam(before, P('modTarget'), 1); writeParam(before, P('vibTarget'), 3);
  const uni = initPreset(); writeParam(uni, P('unison'), 1); uni.fill(0, 90, 96);
  sendPaced(b, [presetFrame(70, before), presetFrame(71, uni)]);
  b.takeSent();
  b.hold('fromTape', true); b.run(60); b.press('6', { after: 100 }); b.hold('fromTape', false);
  untilQuiet(b);
  const dumped = splitMidi(b.takeSent()).filter(isPreset).map(decodePreset);
  const u = dumped.find((x) => x.n === 71);
  const stale = u ? { modTarget: readParam(u.data, P('modTarget')), vibTarget: readParam(u.data, P('vibTarget')), chord: Array.from(u.data.subarray(90, 96)) } : null;
  const staleSeen = !!stale && stale.modTarget === 1 && stale.vibTarget === 3 && eq(b.page(71).subarray(0, PRESET_SIZE), uni);
  res.quirks = { ok: tracking[0].follows === 0 && tracking[1].follows > 0 && tracking[2].follows > tracking[1].follows && tracking[3].follows === tracking[2].follows && staleSeen, tracking, bothSwitches: tracking[3].follows === tracking[2].follows ? 'as Keyboard Full' : tracking[3].follows, noText, unisonDumpCarriesPrevious: stale };
  console.log('quirks', res.quirks.ok, JSON.stringify(tracking.map((x) => x.follows)), JSON.stringify(noText), JSON.stringify(stale));
}

// ------------------------------------------------------------------ playing
{
  const b = boot();
  sendPaced(b, [presetFrame(0, initPreset()), [0xc0, 1], [0xc0, 0]]);
  const quiet = Math.max(...Array.from({ length: 6 }, (_, v) => b.cvs[CV.amp1 + v]));
  b.send([0x90, 60, 100]); b.run(300);
  const loud = Math.max(...Array.from({ length: 6 }, (_, v) => b.cvs[CV.amp1 + v]));
  b.send([0x80, 60, 0]); b.run(100);
  b.takeSent();
  b.key(36, true); b.run(80); b.key(36, false); b.run(80);
  const out = splitMidi(b.takeSent());
  res.play = { ok: loud > quiet + 10000 && out.length >= 2 && out[0][0] === 0x90 && out[0][1] === 36 + 24, ampCv: [quiet, loud], keyOut: out.map(hex) };
  console.log('play', res.play.ok);
}

res.seconds = Math.round((Date.now() - t0) / 1000);
res.all = Object.values(res).every((x) => typeof x !== 'object' || x.ok);
writeFileSync(outPath, JSON.stringify(res, null, 1));
console.log(res.all ? 'all as the OS' : 'NOT all as the OS', `(${res.seconds} s)`);
process.exitCode = res.all ? 0 : 1;
