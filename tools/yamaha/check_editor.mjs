// The DX family editors' own messages against each model's own receiver and transmitter: the model's
// OS runs in the HD6303 (DX5: 6809) emulator (dx_emu.mjs) and every round trip is compared byte for byte. This is
// the check that stands in for a hardware check (no DX family unit is available).
//
//   node tools/yamaha/check_editor.mjs [model ...]      (default: every model with a plan)
// Firmware: re/dx/fw/<model>/ (not in git; docs/devices/yamaha-<model>.md, "Sources").
//
// Models done: dx7 (v1.8), tx7 (v1.4), dx9 (YA3128), dx5 (v6, a 6809), tf1 (the TX816 module), dx7ii (v1.9, HD6303Y),
// dx7s (v1.3), tx802 (v1.5 with its data ROM XB536), tx81z (v1.6), dx11, dx21 (v1.5), dx100 (v1.1) (the 4-operator plans are in
// check_dx4.mjs).
// The plan of each model says what it checks. After its voice checks, every plan runs the generator steps (genSuite,
// queue row 59): voices made by the Generator page sent whole and as changes, and parameters changed one at a time.

import { pathToFileURL, fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { DXUnit } from './dx_emu.mjs';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { vmemToVced, VCED_SIZE, VOICE_SIZE, OPON, VMEM_SIZE, voiceName } from '../../js/devices/defs/yamaha-dx-voice.js';
import { parseBulk, bulk, paramChange, dumpRequest, dumpRequestHeader } from '../../js/devices/defs/yamaha-dx-sysex.js';
import { BANK_KEY, AMEM_KEY } from '../../js/devices/defs/yamaha-dx.js';
import { unpackFn94, FN_SIZE } from '../../js/devices/defs/yamaha-dx-fn94.js';
import { tx81z as tx81zPlan, dx11 as dx11Plan, dx21 as dx21Plan, dx100 as dx100Plan } from './check_dx4.mjs';
import * as GEN from '../../js/devices/generic/generator.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const asList = (out) => (out == null ? [] : Array.isArray(out) && typeof out[0] === 'number' ? [out] : Array.from(out, (x) => Array.from(x)));
const diffs = (a, b, skip = () => false) => { const d = []; for (let i = 0; i < Math.max(a.length, b.length); i++) if (!skip(i) && a[i] !== b[i]) d.push(`${i}:${a[i]}->${b[i]}`); return d; };
const diffsAll = diffs;

/** A parameter as the editor shows it for data d (its dynamic part applied). */
const view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);

/** Another valid value for a parameter (the next option, or the next number in its range). */
function nextValue(p, d, step = 1) {
  const cur = readParam(d, p);
  if (p.options?.length > 1) { const i = p.options.findIndex(([x]) => x === cur); return p.options[(Math.max(i, 0) + step + p.options.length) % p.options.length][0]; }
  if (p.max !== undefined) { const lo = p.min ?? 0; const n = p.max - lo + 1; return lo + ((((cur - lo + step) % n) + n) % n); }
  return null;
}

function harness(model, def, log) {
  const u = DXUnit.create(model);
  const report = [];
  const ok = (label, d = []) => { const line = `${d.length ? 'FAIL' : 'ok  '} ${label}${d.length ? ': ' + d.slice(0, 12).join(' ') + (d.length > 12 ? ` ... (${d.length})` : '') : ''}`; report.push(line); log(line); };
  /** MIDI in at the DIN rate, run until the OS is quiet; the messages it sent meanwhile. */
  const exchange = (out, opts) => { const n = u.cpu.tx.length; for (const m of asList(out)) u.midi(m); u.settle(opts); return u.messages(n).filter((m) => m[0] !== 0xfe); };
  const obj = (key) => def.objects.find((o) => o.key === key);
  return { u, def, ok, report, exchange, obj, ctx: { channel: 0, deviceId: 0, data: {}, loaded: new Set() } };
}

/** The reply to a request: the first message `match` accepts. */
function ask(t, bytes, match, opts = { quiet: 400_000 }) {
  const got = t.exchange(bytes, opts).find((m) => match(Uint8Array.from(m)));
  return got ? Uint8Array.from(got) : null;
}

/**
 * The voice through the editor's own messages: sent whole, every parameter as a live edit (twice, with
 * other values), renamed, every parameter at both ends of its range sent whole. read() is the unit's edit
 * buffer as the editor gets it (RAM, or the unit's own answer to a request). The 4-operator voices pass their
 * name bytes and rename messages (name) and their operator switch byte (allOn).
 */
function voiceSuite(t, voice, read, what, { skip = () => false, name, allOn = [OPON, 0x3f] } = {}) {
  const { ok, exchange, ctx } = t;
  const [n0, n1, nameMsg] = name || [145, 155, (i, v) => paramChange(ctx.channel, 0, i, v), 'parameter changes 145-154'];
  const diffs = (a, b) => diffsAll(a, b, skip);
  const start = voice.init();
  exchange(voice.sendAll.build(start, ctx));
  ok(`voice: INIT VOICE sent whole (format 0 and the operator switches), ${what} equal`, diffs(start, read()));
  for (const step of [1, 2]) {
    const x = read();
    let n = 0;
    for (const p of voice.params) {
      const q = view(p, x, ctx);
      if (q.readOnly || q.hidden) continue; // what the editor does not offer at the time (the DX7II's fractional mode)
      const v = nextValue(q, x, step);
      if (v === null) continue;
      writeParam(x, p, v);
      exchange(voice.sendParam(p, v, x, ctx), { quiet: 30_000 });
      n++;
    }
    ok(`voice: every parameter changed as a live edit (${n} parameter changes, step ${step}), ${what} equal`, diffs(x, read()));
  }
  {
    // the name box (nameField) where it sends: the changed characters as the model takes them; else each character
    const x0 = read();
    const x = Uint8Array.from(x0);
    voice.setName(x, 'EMU CHECK!');
    if (voice.nameField?.send) exchange(voice.nameField.send(x, ctx, x0), { quiet: 30_000 });
    else for (let i = n0; i < n1; i++) exchange(nameMsg(i, x[i]), { quiet: 30_000 });
    ok(`voice: renamed "${voice.name(read())}" by ${voice.nameField?.send ? 'the name box: ' : ''}${name ? name[3] : 'parameter changes 145-154'}`, diffs(x, read()));
  }
  for (const end of ['max', 'min']) {
    const x = voice.init();
    for (const p of voice.params) {
      if (p.offset >= n0 && p.offset < n1) continue;
      const v = p.options?.length ? p.options[end === 'max' ? p.options.length - 1 : 0][0] : end === 'max' ? p.max : (p.min ?? 0);
      if (v !== undefined) writeParam(x, p, v);
    }
    x[allOn[0]] = allOn[1];
    exchange(voice.sendAll.build(x, ctx));
    ok(`voice: every parameter at its ${end}imum, sent whole, ${what} equal`, diffs(x, read()));
  }
  genSuite(t, voice, read, what, { skip });
}

/**
 * Generated voices (queue row 59): the voice's Generator page (generic/generator.js) makes random children, a mix, a
 * mix with Keep operator roles off, a mutation, a patch made of alternate parts and four morph steps between two
 * random voices; each is sent whole (Play, Store, the morpher's first move), then each as the changes from the one
 * before (the morpher's later moves; the page sends those when they are quicker than the voice at 60 ms a SysEx
 * message: counted), and the unit's edit buffer must equal the editor's voice after every one.
 */
function genSuite(t, voice, read, what, { skip = () => false } = {}) {
  if (!GEN.generatorOf(voice)) return;
  const { ok, exchange, ctx } = t;
  const a = voice.init();
  const r1 = GEN.child(voice, a, a, 'random', { random: GEN.rng(101), ctx });
  const r2 = GEN.child(voice, a, a, 'random', { random: GEN.rng(202), ctx });
  const { parts } = GEN.genesOf(voice);
  const voices = [
    ['random 1', r1], ['random 2', r2],
    ['mix', GEN.child(voice, r1, r2, 'mix', { random: GEN.rng(3), ctx })],
    ['mix, roles off', GEN.child(voice, r1, r2, 'mix', { random: GEN.rng(4), ctx, options: { roles: false } })],
    ['mutate', GEN.child(voice, r1, r2, 'mutate', { random: GEN.rng(5), spread: 0.1, ctx })],
    ['patch maker', GEN.patchMaker(voice, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })],
    ...[0.1, 0.45, 0.55, 0.9].map((x) => [`morph ${x}`, GEN.child(voice, r1, r2, 'morph', { t: x, keep: ['name'], ctx })]),
  ];
  // the morpher's pad moving one setting of the last voice: one change
  const pad = GEN.padParams(voice).find((p) => /_(tl|out)$/.test(p.key)) || GEN.padParams(voice)[0];
  voices.push(['pad', GEN.withPad(voice, voices.at(-1)[1], [[pad.key, readParam(voices.at(-1)[1], pad) > 50 ? 0.2 : 0.8]], { ctx })]);
  const bad = [];
  for (const [label, d] of voices) {
    exchange(voice.sendAll.build(d, ctx), { quiet: 200_000 });
    const df = diffsAll(d, read(), skip);
    if (df.length) bad.push(`${label}: ${df.slice(0, 4).join(' ')}`);
  }
  ok(`generator: ${voices.length} generated voices (random, mix, mix with operator roles off, mutate, patch maker, morph, a pad move) sent whole, ${what} equal`, bad);
  const cost = (msgs) => msgs.reduce((n, m) => n + (m.length * 1000) / 3125 + (m[0] === 0xf0 ? 60 : 0), 0);
  const steps = [];
  let whole = 0, quicker = 0;
  for (let i = 1; i < voices.length; i++) {
    const [label, d] = voices[i];
    const from = voices[i - 1][1];
    exchange(voice.sendAll.build(from, ctx), { quiet: 200_000 }); // each step from the voice before it, as sent
    const list = GEN.changeMessages(voice, from, d, ctx);
    if (!list) { whole++; exchange(voice.sendAll.build(d, ctx), { quiet: 200_000 }); } else {
      const msgs = list.flatMap((c) => asList(c.out));
      if (GEN.sendMode(voice) === 'auto' && cost(msgs) <= cost(asList(voice.sendAll.build(d, ctx)))) quicker++;
      for (const c of list) exchange(c.out, { quiet: 30_000 });
    }
    const df = diffsAll(d, read(), skip);
    if (df.length) steps.push(`${label}: ${df.slice(0, 4).join(' ')}`);
  }
  ok(`generator: the same voices as the changes from the one before (${voices.length - 1 - whole} as parameter changes, ${whole} whole: a change the unit takes no message of in the voice before, or none exists; ${quicker} quicker than the voice), ${what} equal`, steps);

  // every parameter that differs between the two random voices, changed alone as the voice page sends it (the unit's
  // edit buffer read back after each, against the editor's voice with the parameter's after(): what the editor makes of
  // the unit's own follow-ups, e.g. the TX802's linked Ams); a parameter the unit takes no change of now is skipped
  {
    exchange(voice.sendAll.build(r1, ctx), { quiet: 200_000 });
    const x = Uint8Array.from(r1);
    const one = [];
    let n = 0;
    for (const p of voice.params) {
      const vx = view(p, x, ctx);
      if (p.hidden || vx.readOnly || vx.hidden) continue;
      const v = readParam(r2, view(p, r2, ctx));
      if (v === readParam(x, vx) || !writeParam(x, p, v)) continue;
      const out = voice.sendParam(p, readParam(x, p), x, ctx);
      if (!out) continue;
      exchange(out, { quiet: 30_000 });
      p.after?.(x, readParam(x, p), ctx);
      n++;
      const df = diffsAll(x, read(), skip);
      if (df.length) { one.push(`${p.key}: ${df.slice(0, 4).join(' ')}`); x.set(read().subarray(0, x.length)); }
    }
    ok(`generator: ${n} parameters changed one at a time from one random voice to another, ${what} equal after each`, one);
  }
}

/** The factory bank ROM1 A (test data), or null. */
function factoryBank() {
  const f = `${ROOT}re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-a.bin`;
  return existsSync(f) ? new Uint8Array(readFileSync(f)) : null;
}

// ---------------------------------------------------------------- DX7 (mark I) v1.8
// RAM: edit buffer 2000h (155 bytes + operator on/off at 209Bh), internal voices 1000h (32 x 128),
// function values at the addresses of table F028, SYS INFO AVAIL 00F8, MEMORY PROTECT INTERNAL bit 6
// of 0088h. Panel buttons over MIDI (group 2, 0-41: 39 FUNCTION, 7 button 8, 41 YES) drive MIDI TRANSMIT.
async function dx7(t) {
  const { u, ok, exchange, obj, ctx } = t;
  const voice = obj('voice'), fn = obj('system');
  u.boot({ cycles: 8_000_000 });
  ok(`DX7 v1.8 boots: "${u.lcd.line(0, 16).trim()}"`, /VOICE/.test(u.lcd.line(0, 16)) ? [] : ['no voice screen']);
  const edit = () => u.ram(0x2000, 156);
  const sysInfo = (on) => { u.cpu.ram[0xf8] = on ? 1 : 0; };
  const protect = (on) => { if (on) u.cpu.ram[0x88] |= 0x40; else u.cpu.ram[0x88] &= ~0x40; };

  // SYS INFO AVAIL off: the DX7 takes no parameter change and no bulk
  sysInfo(false); protect(false);
  {
    const before = edit();
    const p = voice.params.find((q) => q.offset === 134);
    exchange(paramChange(0, 0, 134, (before[134] + 3) % 32));
    exchange(voice.sendAll.build(voice.init(), ctx));
    ok('SYS INFO AVAIL off: a parameter change and a voice bulk are ignored', diffs(before, edit()));
    void p;
  }
  sysInfo(true);
  // memory protect on: the voice bulk refused (MEMORY PROTECTED)
  protect(true);
  {
    const before = edit();
    exchange(voice.sendAll.build(voice.init(), ctx));
    ok(`MEMORY PROTECT INTERNAL on: the voice bulk is refused ("${u.lcd.line(1, 16).trim()}")`, diffs(before, edit()));
  }
  protect(false);

  // 1. whole voice: Send to edit buffer (format 0 and the operator switches)
  const start = voice.init();
  exchange(voice.sendAll.build(start, ctx));
  ok('voice: INIT VOICE sent whole (format 0), edit buffer 2000h equal (operator switches 209Bh)', diffs(start, edit()));

  // 2. every voice parameter as a live edit (two passes: next value, then two on)
  for (const step of [1, 2]) {
    const x = edit();
    let n = 0;
    for (const p of voice.params) {
      const v = nextValue(p, x, step);
      if (v === null) continue;
      writeParam(x, p, v);
      exchange(voice.sendParam(p, v, x, ctx), { quiet: 30_000 });
      n++;
    }
    ok(`voice: every parameter changed as a live edit (${n} parameter changes, step ${step}), edit buffer equal`, diffs(x, edit()));
  }
  // the name as the editor renames it
  {
    const x = edit();
    voice.setName(x, 'EMU CHECK!');
    for (let i = 145; i < 155; i++) exchange(paramChange(0, 0, i, x[i]), { quiet: 30_000 });
    ok(`voice: renamed "${voiceName(edit())}" by parameter changes 145-154`, diffs(x, edit()));
  }
  // ends of every range, sent whole
  for (const end of ['max', 'min']) {
    const x = voice.init();
    for (const p of voice.params) {
      if (p.offset >= 145 && p.offset < 155) continue;
      const v = p.options?.length ? p.options[end === 'max' ? p.options.length - 1 : 0][0] : end === 'max' ? p.max : (p.min ?? 0);
      if (v !== undefined) writeParam(x, p, v);
    }
    x[OPON] = 0x3f;
    exchange(voice.sendAll.build(x, ctx));
    ok(`voice: every parameter at its ${end}imum, sent whole, edit buffer equal`, diffs(x, edit()));
  }
  genSuite(t, voice, edit, 'edit buffer 2000h');

  // 3. the 32 voices: the editor's copy (factory ROM1 A), a Store into slot 5, the DX7's unpacking
  const romPath = `${ROOT}re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-a.bin`;
  const bank = existsSync(romPath) ? new Uint8Array(readFileSync(romPath)) : null;
  if (bank) {
    ctx.data[BANK_KEY] = Uint8Array.from(bank);
    ctx.loaded.add(BANK_KEY);
    const mine = voice.init(); mine[134] = 20; voice.setName(mine, 'STORE TEST');
    const msgs = voice.slots.store(0, 4, ctx, mine);
    exchange(msgs, { quiet: 400_000 });
    ok('internal voices: Store into 05 sends the 32 voices (format 9), memory 1000h equal to the editor copy', diffs(ctx.data[BANK_KEY], u.ram(0x1000, 4096)));
    // each voice selected by program change: the DX7 unpacks it into its edit buffer and sends it
    const bad = [], badTx = [];
    for (let i = 0; i < 32; i++) {
      const got = exchange(voice.slots.recall(0, i, ctx));
      const want = vmemToVced(ctx.data[BANK_KEY].subarray(i * VMEM_SIZE, (i + 1) * VMEM_SIZE)).subarray(0, VCED_SIZE);
      const d = diffs(want, edit().subarray(0, VCED_SIZE));
      if (d.length) bad.push(`voice ${i + 1}: ${d.slice(0, 4).join(' ')}`);
      const sent = got.find((m) => m[0] === 0xf0);
      const r = sent && voice.receive(Uint8Array.from(sent), voice.init(), ctx);
      if (!r || diffs(want, r.subarray(0, VCED_SIZE)).length) badTx.push(`voice ${i + 1}${sent ? '' : ' (nothing sent)'}`);
    }
    ok('internal voices: all 32 selected by program change, the DX7 edit buffer equals the editor\'s unpacking (vmemToVced)', bad);
    ok('internal voices: the voice the DX7 sends on each program change (SYS INFO AVAIL) reads back equal in the editor', badTx);
    // MIDI TRANSMIT from the panel (buttons over MIDI): FUNCTION, button 8 until MIDI TRANSMIT ?, YES
    const press = (b) => exchange([paramChange(0, 2, b, 127), paramChange(0, 2, b, 0)], { quiet: 100_000 });
    press(39);
    let got = [];
    for (let k = 0; k < 4 && !/TRANSMIT/.test(u.lcd.text()); k++) press(7);
    const screen = u.lcd.text().replace(/\s+/g, ' ').trim();
    const n0 = u.cpu.tx.length;
    exchange([paramChange(0, 2, 41, 127), paramChange(0, 2, 41, 0)], { quiet: 1_000_000 });
    got = u.messages(n0).filter((m) => m[0] === 0xf0);
    const b = got.map((m) => parseBulk(m)).find((x) => x?.format === 9);
    const before = ctx.data[BANK_KEY];
    delete ctx.data[BANK_KEY];
    if (b) voice.receive(Uint8Array.from(got.find((m) => parseBulk(m)?.format === 9)), voice.init(), ctx);
    ok(`MIDI TRANSMIT ("${screen}", YES): the 32 voices sent, received by the editor equal to its copy`, b && ctx.data[BANK_KEY] ? diffs(before, ctx.data[BANK_KEY]) : ['no 32-voice bulk']);
    press(36); // EDIT
    // an edit on the panel (YES on the selected parameter): the DX7 sends a parameter change, the editor
    // takes it, and its voice equals the DX7 edit buffer
    {
      const d = Uint8Array.from(edit());
      const n1 = u.cpu.tx.length;
      press(41);
      const pcs = u.messages(n1).filter((m) => m[0] === 0xf0);
      let x = d;
      for (const m of pcs) x = voice.receive(Uint8Array.from(m), x, ctx) ?? x;
      ok(`panel edit (YES): the DX7 sends ${pcs.map((m) => hex(m)).join(', ') || 'nothing'}, the editor's voice equals the edit buffer`, pcs.length ? diffs(x, edit()) : ['nothing sent']);
    }
  } else ok('internal voices: factory bank re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-a.bin not found', ['skipped']);

  // 4. function parameters (group 2, 64-77) into the RAM table F028
  {
    const f = fn.init();
    const addr = (num) => u.cpu.rw(0xf028 + (num - 64) * 2);
    const bad = [];
    for (const step of [1, 2]) {
      const seen = new Set();
      for (const p of fn.params) {
        const v = nextValue(p, f, step);
        if (v === null) continue;
        writeParam(f, p, v);
        exchange(fn.sendParam(p, v, f, ctx), { quiet: 30_000 });
        seen.add(p.num);
      }
      for (const num of seen) { const want = f[num - 64], got = u.mem[addr(num)] ?? u.cpu.read(addr(num)); if (want !== got) bad.push(`${num}@${addr(num).toString(16)}:${want}->${got}`); }
    }
    ok('function: every parameter (64-77) as a parameter change, each in its RAM place (table F028)', bad);
  }
  // 5. a bulk with a wrong checksum: the DX7 v1.8 stores each byte as it arrives (EEFD voice, EF64 bank)
  // and only shows CHECK SUM ERROR! at the end (EF3E), so the edit buffer / internal memory hold the
  // damaged data anyway (a device behaviour: docs/devices/yamaha-dx7.md)
  {
    const x = voice.init(); x[134] = 7;
    const m = bulk(0, 0, x.subarray(0, VCED_SIZE));
    m[m.length - 2] ^= 1;
    exchange(m);
    const screen = u.lcd.text().replace(/\s+/g, ' ').trim();
    ok(`a voice bulk with a wrong checksum: "${screen}", the bytes are in the edit buffer all the same`, /CHECK SUM ERROR/.test(screen) ? diffs(x.subarray(0, VCED_SIZE), edit().subarray(0, VCED_SIZE)) : ['no CHECK SUM ERROR!']);
    if (bank) {
      const b = Uint8Array.from(bank); b[0] ^= 1;
      const mb = bulk(0, 9, b);
      mb[mb.length - 2] ^= 1;
      exchange(mb, { quiet: 400_000 });
      const s2 = u.lcd.text().replace(/\s+/g, ' ').trim();
      ok(`a 32-voice bulk with a wrong checksum: "${s2}", the bytes are in the internal memory all the same`, /CHECK SUM ERROR/.test(s2) ? diffs(b, u.ram(0x1000, 4096)) : ['no CHECK SUM ERROR!']);
    }
  }
  // 6. other channels are ignored
  {
    const before = edit();
    exchange(paramChange(3, 0, 134, (before[134] + 1) % 32));
    ok('a parameter change on another channel is ignored', diffs(before, edit()));
  }
}

// ---------------------------------------------------------------- TX7 v1.4
// RAM: edit buffer 701Eh (155 bytes, operator switches 70B9h), voices 601Eh (32 x 128), function memories
// 70CAh / 72CAh (16 bytes per voice, INT / EXT), system 7B68h-7B6Eh, 7B7Ch channel, 7B7Fh master tune,
// 74D8h / 74D9h key limits, 7B37h LOAD FUNC. It answers requests for formats 0, 1, 2, 9 and 7Dh, so every
// round trip goes through its own transmitter.
async function tx7(t) {
  const { u, ok, exchange, obj, ctx } = t;
  const voice = obj('voice'), perf = obj('performance'), sys = obj('system');
  u.boot({ cycles: 8_000_000 });
  ok(`TX7 v1.4 boots (voice memory empty, as after a battery change)`, []);
  const sysP = (off) => sys.params.find((p) => p.offset === off);
  const sendSys = (off, v) => { const d = sys.init(); d[off] = v; exchange(sys.sendParam(sysP(off), v, d, ctx), { quiet: 100_000 }); };
  sendSys(1, 0); // MEM. PROTECT off (on after every power-on)
  ok('MEM. PROTECT turned off by the editor (group 4, 87h)', u.mem[0x7b69] ? ['still on'] : []);
  const readVoice = () => { const r = ask(t, voice.request(ctx), voice.match); if (!r) return new Uint8Array(0); const d = voice.decode(r); d[OPON] = u.mem[0x70b9]; return d; };
  // the voice through its transmitter (format 0 request); the operator switches are in no dump (RAM 70B9h)
  voiceSuite(t, voice, readVoice, 'the TX7\'s answer to a voice request (switches: RAM 70B9h)');
  ok('voice: the edit buffer 701Eh equals the TX7\'s answer', diffs(readVoice().subarray(0, VCED_SIZE), u.ram(0x701e, VCED_SIZE)));

  // internal voices: Store sends the bank; the TX7's answer to a 32-voice request equals the editor copy;
  // each voice selected by program change, read with a voice request
  const bank = factoryBank();
  if (bank) {
    ctx.data[BANK_KEY] = Uint8Array.from(bank);
    ctx.loaded.add(BANK_KEY);
    const mine = voice.init(); mine[134] = 20; voice.setName(mine, 'STORE TEST');
    exchange(voice.slots.store(0, 4, ctx, mine), { quiet: 400_000 });
    ok('internal voices: Store into 05 sends the 32 voices, memory 601Eh equal to the editor copy', diffs(ctx.data[BANK_KEY], u.ram(0x601e, 4096)));
    const got = ask(t, [0xf0, 0x43, 0x20, 0x09, 0xf7], (m) => parseBulk(m)?.format === 9);
    const before = ctx.data[BANK_KEY];
    delete ctx.data[BANK_KEY];
    if (got) voice.receive(got, voice.init(), ctx);
    ok('internal voices: the TX7\'s answer to a 32-voice request, taken by the editor, equals its copy', got && ctx.data[BANK_KEY] ? diffs(before, ctx.data[BANK_KEY]) : ['no answer']);
    const bad = [];
    for (let i = 0; i < 32; i++) {
      exchange(voice.slots.recall(0, i, ctx));
      const want = vmemToVced(before.subarray(i * VMEM_SIZE, (i + 1) * VMEM_SIZE)).subarray(0, VCED_SIZE);
      const d = diffs(want, readVoice().subarray(0, VCED_SIZE));
      if (d.length) bad.push(`voice ${i + 1}: ${d.slice(0, 4).join(' ')}`);
    }
    ok('internal voices: all 32 selected by program change, each read back equal to the editor\'s unpacking', bad);
  } else ok('internal voices: factory bank re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-a.bin not found', ['skipped']);

  // function data (format 1): every parameter the TX7 keeps as the editor sends it, read back by request
  const readPerf = () => { const r = ask(t, perf.request(ctx), perf.match); return r ? perf.decode(r) : new Uint8Array(0); };
  const fnName = (d) => String.fromCharCode(...d.subarray(64, 94));
  const halfB = (i) => i >= 30 && i < 60; // the editor shows channel B read only, as the copy the TX7 sends
  {
    exchange(voice.slots.recall(0, 0, ctx));
    const first = readPerf();
    ok(`function data: the TX7's answer for voice 1 decodes in range (name "${fnName(first)}")`, perf.params.filter((p) => readParam(first, p) > p.max || readParam(first, p) < (p.min ?? 0)).map((p) => p.label));
    for (const step of [1, 2]) {
      const x = readPerf();
      let n = 0;
      for (const p of perf.params) {
        if (p.readOnly || p.offset === 0) continue; // byte 0 selects the voice: below
        const v = nextValue(p, x, step);
        if (v === null) continue;
        writeParam(x, p, v);
        exchange(perf.sendParam(p, v, x, ctx), { quiet: 100_000 });
        n++;
      }
      ok(`function data: every parameter the TX7 keeps changed (${n} messages, step ${step}), its answer equal (channel B: below)`, diffs(x, readPerf(), halfB));
    }
    const x = readPerf();
    for (const p of perf.params) if (!p.readOnly && p.offset !== 0) { const v = nextValue(p, x, 3); if (v !== null) writeParam(x, p, v); }
    x[0] = 7;
    exchange(perf.sendAll.build(x, ctx), { quiet: 400_000 });
    const back = readPerf();
    ok('function data: sent whole (format 1, voice 8 in byte 0, after the voice page), its answer equal (channel B: below)', diffs(x, back, halfB));
    const want = Uint8Array.from(back.subarray(0, 30)); want[0] += 32;
    ok('function data: the TX7 sends channel B (30-59) as a copy of channel A, its voice + 32 (E29D)', diffs(want, back.subarray(30, 60)));
  }

  // function memories (format 2): Store packs the edited data into memory 3 and sends all 64 records
  {
    const k = 'fmem-bank';
    const all = ask(t, [0xf0, 0x43, 0x20, 0x02, 0xf7], (m) => parseBulk(m)?.format === 2);
    ok('function memories: the TX7 answers a format 2 request', all ? [] : ['no answer']);
    ctx.data[k] = Uint8Array.from(parseBulk(all).data);
    ctx.loaded.add(k);
    const x = await perf.slots.fetch({ ctx, g: { objectData: ctx.data } }, 0, 2);
    for (const p of perf.params) if (!p.readOnly && p.offset !== 0) { const v = nextValue(p, x, 1); if (v !== null) writeParam(x, p, v); }
    x[2] = 1; x[7] = 1; // MONO, FULL TIME PORTA
    exchange(perf.slots.store(0, 2, ctx, x), { quiet: 400_000 });
    exchange(perf.slots.recall(0, 2, ctx));
    const kept = new Set(perf.params.filter((p) => !p.readOnly && p.offset !== 0 && p.offset < 30).map((p) => p.offset));
    ok('function memories: Store into 03, voice 3 selected (voice page, program change): its function data, as the editor reads it, equals the stored one', diffs(x, readPerf(), (i) => !kept.has(i)));
    ok(`function memories: the TX7 keeps a received MONO as 40h and PORTA mode as 2 (E065) and sends them so (bytes 2, 7 of its function data: ${u.mem[0x74ca]}, ${u.mem[0x74cf]}); the editor reads them as 1`, u.mem[0x74ca] === 0x40 && u.mem[0x74cf] === 2 ? [] : ['not seen']);
    const again = ask(t, [0xf0, 0x43, 0x20, 0x02, 0xf7], (m) => parseBulk(m)?.format === 2);
    const rec = unpackFn94(parseBulk(again).data.subarray(2 * 64, 3 * 64), { split: true });
    ok('function memories: read back, record 3 holds the stored values except PORTA mode, which the TX7 loses (its packer E3D4 shifts the 2 onto the Por P&K bit)', diffs(x, rec, (i) => !kept.has(i) || i === 7).concat(rec[7] === 0 ? [] : ['PORTA mode kept']));
  }

  // system: each setting as the editor sends it; the 7Dh answer read back where it carries it, RAM where not
  {
    const RAM = { 10: 0x7b7f, 13: 0x7b37, 11: 0x74d8, 12: 0x74d9 };
    const readSys = () => { const r = ask(t, sys.request(ctx), sys.match); return r ? sys.decode(r) : null; };
    const s0 = readSys();
    ok(`system: the 7Dh answer read (channel ${s0?.[7] + 1}, battery ${s0?.[8]})`, s0 ? [] : ['no answer']);
    const bad = [];
    for (const p of sys.params) {
      if (p.readOnly) continue;
      for (const v of p.options ? [p.options.at(-1)[0], p.options[0][0]] : [p.max, 0, 64]) {
        if (p.offset === 7 && v !== 0) continue; // the channel stays 1 (the editor would follow it)
        sendSys(p.offset, v);
        const got = RAM[p.offset] ? u.mem[RAM[p.offset]] : readSys()?.[p.offset];
        if (got !== v) bad.push(`${p.label}=${v}: ${got}`);
      }
    }
    ok('system: every setting sent (parameter changes, omni by control change), read back from the 7Dh answer or RAM', bad);
    sendSys(0, 1); sendSys(4, 1);
    const s = readSys();
    ok('system: D.ENTRY VOL on turns D.ENTRY RCV. off (DF94 / DF9D)', s && s[0] === 0 && s[4] === 1 ? [] : [`rcv ${s?.[0]} vol ${s?.[4]}`]);
    sendSys(4, 0);
  }
  {
    const before = readVoice();
    exchange(paramChange(3, 0, 134, (before[134] + 1) % 32));
    ok('a parameter change on another channel is ignored', diffs(before, readVoice()));
  }
}

// ---------------------------------------------------------------- DX9 (YA3128)
// RAM: edit buffer 1500h and voices 1000h + 64 x n in the DX9's own packing; function settings 15CAh-15D6h,
// MIDI CH 15D7h, SYS INFO AVAIL 15D8h, MEM. PROTECT 15DAh. It answers no requests: what it sends is read
// from its own transmitters, F188 (the edit buffer as a DX7 voice, called directly), F172 (the voice it
// selects) and MIDI TRANSMIT (the 32-voice bulk). Only the DX7 parameters the DX9 has (DX9_PARAMS) compare.
async function dx9(t) {
  const { u, ok, exchange, obj, ctx } = t;
  const voice = obj('voice'), fn = obj('system');
  const { DX9_PARAMS, DX9_ALGS } = await import(pathToFileURL(`${ROOT}js/devices/defs/yamaha-dx9.js`).href);
  u.boot({ cycles: 8_000_000 });
  ok(`DX9 boots ("${u.screen().replace(/\s+/g, ' ').trim()}")`, /FUNCTION CONTROL|MEMORY SELECT/.test(u.screen()) ? [] : ['no screen']);
  u.mem[0x15d8] = 1; u.mem[0x15da] = 0; // SYS INFO AVAIL on, MEM. PROTECT off: the settings on its panel
  const press = (b, v = 0x7f) => exchange([0xf0, 0x43, 0x10, 0x0c, b, v, 0xf7], { quiet: 60_000 });
  const screen = () => u.screen().replace(/\s+/g, ' ').trim();
  const used = (i) => DX9_PARAMS.has(i);
  const vparams = voice.params.filter((p) => used(p.offset));
  const toEditor = (m) => (m ? voice.receive(Uint8Array.from(m), voice.init(), ctx) : null);
  // the working edit (1583h, the DX9's edit layout) packed by its own DC68 into 1500h, sent by F188
  const readVoice = () => {
    u.cpu.ww(0xce, 0x1583);
    u.cpu.call(0xdc68, { x: 0x1500 });
    const n = u.cpu.tx.length;
    u.cpu.call(0xf188);
    u.settle({ quiet: 100_000 });
    const m = u.messages(n, { open: true }).find((x) => x[0] === 0xf0 && x[3] === 0 && x.length >= 162);
    return toEditor(m) || new Uint8Array(0);
  };
  const legal = (p, v) => (p.offset === 134 ? DX9_ALGS[v % 8] : v);

  // the edit buffer: whole voice, every DX9 parameter as a live edit, both ends of every range
  {
    const x = voice.init(); x[134] = DX9_ALGS[4];
    exchange(voice.sendAll.build(x, ctx), { quiet: 200_000 });
    const back = readVoice();
    ok(`voice: sent whole (format 0; "${screen()}"), the DX9's own edit-buffer dump (F188, no F7) read back equal in the ${vparams.length} DX9 parameters`, back.length ? diffs(x, back, (i) => !used(i)) : ['no dump']);
    const raw = (() => { const n = u.cpu.tx.length; u.cpu.call(0xf188); u.settle({ quiet: 100_000 }); return u.cpu.sent(n); })();
    ok(`the DX9 ends its voice dump with the checksum, no F7 (F231: ${raw.length} bytes, last ${raw.filter((b) => b !== 0xfe).slice(-1)[0]?.toString(16)})`, raw.includes(0xf7) ? ['F7 sent'] : []);
    for (const step of [1, 2]) {
      const y = readVoice();
      let n = 0;
      for (const p of vparams) {
        let v = p.offset === 134 ? DX9_ALGS[(DX9_ALGS.indexOf(y[134]) + step) % 8] : nextValue(p, y, step);
        if (v === null) continue;
        writeParam(y, p, v);
        exchange(voice.sendParam(p, v, y, ctx), { quiet: 30_000 });
        n++;
      }
      ok(`voice: every DX9 parameter changed as a live edit (${n} parameter changes, step ${step}), its edit-buffer dump equal`, diffs(y, readVoice(), (i) => !used(i)));
    }
    for (const end of ['max', 'min']) {
      const y = voice.init();
      for (const p of vparams) {
        const v = p.offset === 134 ? DX9_ALGS[end === 'max' ? 7 : 0] : p.options?.length ? p.options[end === 'max' ? p.options.length - 1 : 0][0] : end === 'max' ? p.max : (p.min ?? 0);
        writeParam(y, p, legal(p, v));
      }
      exchange(voice.sendAll.build(y, ctx), { quiet: 200_000 });
      ok(`voice: every DX9 parameter at its ${end}imum, sent whole, its edit-buffer dump equal`, diffs(y, readVoice(), (i) => !used(i)));
    }
    genSuite(t, voice, readVoice, 'its edit-buffer dump (the DX9 parameters)', { skip: (i) => !used(i) });
  }

  // the voice memory: the editor's bank (factory ROM1 A on the DX9's algorithms), Play of voices 1-20
  const bank = factoryBank();
  if (bank) {
    const b = Uint8Array.from(bank);
    for (let i = 0; i < 32; i++) b[i * 128 + 110] = DX9_ALGS[i % 8]; // packed ALG byte
    ctx.data[BANK_KEY] = b;
    ctx.loaded.add(BANK_KEY);
    exchange(voice.sendAll.build(voice.init(), ctx), { quiet: 200_000 });
    const msgs = voice.slots.store(0, 0, ctx, vmemToVced(b.subarray(0, 128)));
    exchange(msgs, { quiet: 400_000 });
    const bad = [], badSent = [], faulty = [];
    for (let i = 0; i < 20; i++) {
      const n0 = u.cpu.tx.length;
      exchange(voice.slots.recall(0, i, ctx), { quiet: 200_000 });
      const got = u.messages(n0, { open: true });
      const want = vmemToVced(b.subarray(i * VMEM_SIZE, (i + 1) * VMEM_SIZE));
      const m = got.find((x) => x[0] === 0xf0 && x[3] === 0);
      const r = toEditor(m);
      if (!r) badSent.push(`voice ${i + 1}`);
      else {
        // the DX9 fault (F72C-F730): a voice with MIDDLE C C4 or higher gets LFO WAVE 0 and P MOD SENS. 3
        if (want[144] >= 36) { faulty.push(i + 1); if (r[142] !== 0 || r[143] !== 3) bad.push(`voice ${i + 1}: MIDDLE C ${want[144]} kept its LFO`); want[142] = 0; want[143] = 3; }
        const d = diffs(want, r, (k) => !used(k)); if (d.length) bad.push(`voice ${i + 1}: ${d.slice(0, 4).join(' ')}`);
      }
    }
    ok('voice memory: the 32 voices stored (format 9); Play (MEMORY SELECT + program change) of voices 1-20: the DX9 sends each (F172), equal in the DX9 parameters (but the fault below)', badSent.concat(bad));
    ok(`voice memory: the voices with MIDDLE C C4 or higher (${faulty.join(', ') || 'none'}) arrive with LFO WAVE TRIANGLE and P MOD SENS. 3 (the DX9's receiver F72C loads the wrong register)`, faulty.length ? [] : ['no such voice in the test bank']);
    // MIDI TRANSMIT: FUNCTION, number button 6 until MIDI TRANSMIT ?, YES
    press(5);
    for (let k = 0; k < 4 && !/TRANSMIT/.test(u.screen()); k++) press(8 + 5);
    const shown = screen();
    const n = u.cpu.tx.length;
    press(1);
    u.settle({ quiet: 2_000_000 });
    const m = u.messages(n, { open: true }).find((x) => x[0] === 0xf0 && x[3] === 9);
    const before = ctx.data[BANK_KEY];
    delete ctx.data[BANK_KEY];
    if (m) toEditor(m);
    const got = ctx.data[BANK_KEY];
    const d = [];
    if (got) {
      for (let i = 0; i < 20; i++) {
        const want = vmemToVced(before.subarray(i * 128, i * 128 + 128));
        if (want[144] >= 36) { want[142] = 0; want[143] = 3; }
        const x = diffs(want, vmemToVced(got.subarray(i * 128, i * 128 + 128)), (k) => !used(k));
        if (x.length) d.push(`voice ${i + 1}: ${x.slice(0, 3).join(' ')}`);
      }
    }
    ok(`MIDI TRANSMIT ("${shown}", YES): the 32-voice bulk (no F7) taken by the editor, voices 1-20 equal in the DX9 parameters`, m && got ? d : ['no bulk']);
    ctx.data[BANK_KEY] = before;
  } else ok('voice memory: factory bank not found', ['skipped']);

  // function settings: group 3, 41h-4Dh into 15CAh-15D6h
  {
    const f = fn.init();
    const bad = [];
    for (const step of [1, 2]) {
      for (const p of fn.params) {
        const v = nextValue(p, f, step);
        writeParam(f, p, v);
        exchange(fn.sendParam(p, v, f, ctx), { quiet: 30_000 });
      }
      for (const p of fn.params) { const got = u.mem[0x15ca + p.num - 0x41]; if (got !== f[p.offset]) bad.push(`${p.label}=${f[p.offset]}: ${got}`); }
    }
    ok(`function: every setting (${fn.params.length}, group 3) sent twice, each in its RAM place (15CAh + number - 41h)`, bad);
    // the DX9 reports a setting when its page is selected (E0D2-E10C: F040 sends the page's value as a group 3
    // parameter change, no F7); its +1 / -1 and slider go out as control changes 60h / 61h / 6
    press(5);
    u.mem[0x15cc] = 9;
    const n = u.cpu.tx.length;
    press(8 + 2);
    const sent = u.messages(n, { open: true }).filter((x) => x[0] === 0xf0 && x[3] === 0x0c);
    let g = f;
    for (const x of sent) g = fn.receive(Uint8Array.from(x), g, ctx) ?? g;
    ok(`function: the P BEND RANGE page selected on the DX9 ("${screen()}") sends ${sent.map(hex).join(', ') || 'nothing'}, taken by the editor`, sent.length && g[0x43 - 64] === 9 ? [] : [`editor ${g[0x43 - 64]}, DX9 ${u.mem[0x15cc]}`]);
  }
  {
    const before = readVoice();
    exchange(paramChange(3, 0, 134, DX9_ALGS[(DX9_ALGS.indexOf(before[134]) + 1) % 8]));
    ok('a parameter change on another channel is ignored', diffs(before, readVoice()));
  }
}

// ---------------------------------------------------------------- DX5 v6 (6809)
// RAM: voice edit buffers 7000h (channel A) / 709Bh (B), the current one's address at 76C7h; operator switches
// 76E2h (inverted); performance 73A2h (94 bytes; 73DFh = byte 61, the current channel); system 7400h-740Bh;
// voices 4000h (1-32) / 5000h (33-64); performance memories 6000h. It answers requests for formats 0, 1, 2, 9
// and 7Dh, so the round trips go through its own transmitter. SysEx and program changes are taken on the
// Source channel of the current channel (performance byte 1 / 31) unless OMNI is on.
async function dx5(t) {
  const { u, ok, exchange, obj, ctx } = t;
  const voice = obj('voice'), perf = obj('performance'), sys = obj('system');
  const { dx5FreqText } = await import(pathToFileURL(`${ROOT}js/devices/defs/yamaha-dx5.js`).href);
  u.boot({ cycles: 8_000_000 });
  const screen = () => u.screen().replace(/\s+/g, ' ').trim();
  ok(`DX5 v6 boots ("${screen().slice(0, 40)}")`, /PERFORMANCE MEMORY/.test(u.screen()) ? [] : ['no screen']);
  // the settings the user keeps on the panel (the DX5 takes none of them over MIDI): MIDI switch on, SUBJOB4
  // System exclu. communication on, channel A's and B's Source 1 (after a battery change all are 0)
  u.mem[0x7402] = 1; u.mem[0x7405] = 1; u.mem[0x73a3] = 1; u.mem[0x73c1] = 1;

  // M prot is on after every power-on (919E): a 32-voice bulk is refused
  const bank = factoryBank();
  if (bank) {
    const before = u.ram(0x4000, 4096);
    exchange(bulk(0, 9, bank), { quiet: 400_000 });
    ok(`M prot on (as after power-on): a 32-voice bulk is refused ("${screen().slice(0, 60)}")`, diffs(before, u.ram(0x4000, 4096)));
  }
  u.mem[0x7401] = 0; // M prot off (the user's setting)

  // system: the 7Dh answer, as the editor reads it, against the DX5's RAM, for a few panel settings
  {
    const bad = [];
    // 7403 SUBJOB1, 7404 SUBJOB2, 7406 / 7407 OMNI A / B, 7408 PC mode, 7409 SUBJOB3, 740A transmit channel,
    // 740B Y/N switch assign (7402 MIDI and 7405 SUBJOB4 stay on: the DX5 answers nothing without them)
    const settings = [
      { s1: 1, s2: 1, oa: 1, ob: 0, pc: 0, s3: 0, tx: 0, yn: 0 },
      { s1: 0, s2: 1, oa: 1, ob: 1, pc: 0, s3: 1, tx: 9, yn: 32 },
      { s1: 1, s2: 0, oa: 0, ob: 1, pc: 1, s3: 1, tx: 15, yn: 1 },
    ];
    for (const s of settings) {
      u.setRam(0x7402, [1, s.s1, s.s2, 1, s.oa, s.ob, s.pc, s.s3, s.tx, s.yn]);
      const r = ask(t, sys.request(ctx), sys.match);
      if (!r) { bad.push('no answer'); continue; }
      const d = sys.decode(r);
      const want = {
        'MIDI switch': 1, 'SUBJOB1: Basic event data output': s.s1, 'SUBJOB2: Other event data output': s.s2, 'SUBJOB3: After touch data output': s.s3,
        'SUBJOB4: System exclu. communication': 1, 'SUBJOB5: OMNI mode A': s.oa, 'SUBJOB5: OMNI mode B': s.ob, 'SUBJOB6: Transmit channel': s.tx,
        'SUBJOB7: Prog. change mode': s.pc, 'SUBJOB8: Y/N switch assign': s.yn ? s.yn + 0x3f : 0, 'M prot': 0, Version: 6,
      };
      const seen = sys.params.filter((p) => p.label in want);
      if (seen.length !== Object.keys(want).length) bad.push(`labels: ${Object.keys(want).filter((l) => !seen.some((p) => p.label === l)).join(', ')}`);
      for (const p of seen) if (readParam(d, p) !== want[p.label]) bad.push(`${p.label}: ${readParam(d, p)} (RAM ${want[p.label]})`);
      // the DX5 sends with its transmit channel (740A) as n
      if ((r[2] & 15) !== s.tx) bad.push(`answer on channel ${(r[2] & 15) + 1}`);
    }
    u.setRam(0x7402, [1, 1, 1, 1, 0, 0, 0]); u.mem[0x7409] = 0; u.mem[0x740a] = 0; u.mem[0x740b] = 0;
    ok(`system: the 7Dh answer (EFA7) for ${settings.length} panel settings, every value the editor shows equals the DX5's RAM (7401h-740Bh)`, bad);
  }

  // the voice of channel A through its transmitter (format 0 request); the operator switches are in no dump
  const readVoice = () => { const r = ask(t, voice.request(ctx), voice.match); if (!r) return new Uint8Array(0); const d = voice.decode(r); d[OPON] = u.mem[0x76e2] ^ 0x3f; return d; };
  voiceSuite(t, voice, readVoice, 'the DX5\'s answer to a voice request (switches: RAM 76E2h)');
  ok(`voice: the edit buffer of channel A (${u.cpu.rw(0x76c7).toString(16)}h) equals the DX5's answer`, diffs(readVoice().subarray(0, VCED_SIZE), u.ram(0x7000, VCED_SIZE)));

  // the frequency display (B9E3) against the editor's texts, every mode / coarse / fine
  {
    const bad = [];
    const p = voice.params.find((q) => q.offset === 18); // OP6 F COARSE: the oscillator of the first operator in the buffer
    const shown = (mode, coarse, fine) => {
      u.mem[0x76e1] = 0; u.mem[0x73df] = 0;
      u.setRam(0x7000 + 17, [mode, coarse, fine]);
      u.lcd.ddram.fill(0x20); u.lcd.addr = 0; u.lcd.inc = 1;
      u.cpu.call(0xb9e3);
      return u.lcd.line(0, 12).trim();
    };
    const x = voice.init();
    for (let mode = 0; mode < 2; mode++) for (let coarse = 0; coarse < 32; coarse++) for (let fine = 0; fine < 100; fine++) {
      x[17] = mode; x[19] = fine;
      const opt = p.dynamic(x).options.find(([v]) => v === coarse)?.[1];
      const want = shown(mode, coarse, fine);
      const mine = opt?.replace(/ Hz$/, '');
      if (mine !== want) bad.push(`${mode ? 'fixed' : 'ratio'} ${coarse}/${fine}: "${want}" editor "${opt}"`);
      if (dx5FreqText(mode, coarse, fine) !== opt) bad.push(`dx5FreqText ${coarse}/${fine}`);
    }
    ok('voice: the frequency the editor shows equals the DX5\'s own display (B9E3) for both modes, every coarse and fine (6400 values)', bad);
    exchange(voice.sendAll.build(voice.init(), ctx));
  }

  // the performance (format 1): every parameter as the editor sends it, each checked in the edit buffer (73A2h)
  // right after its message (a later whole performance would hide a change the DX5 ignored), then read back
  const readPerf = () => { const r = ask(t, perf.request(ctx), perf.match); return r ? perf.decode(r) : new Uint8Array(0); };
  const SOURCE = new Set([1, 31]);
  const sendEach = (x, step, skip) => {
    const bad = [];
    let n = 0;
    for (const p of perf.params) {
      if (p.readOnly || SOURCE.has(p.offset) || p.offset === 61 || skip?.(p)) continue; // the Source and the current channel: below
      const v = nextValue(p, x, step);
      if (v === null) continue;
      writeParam(x, p, v);
      exchange(perf.sendParam(p, v, x, ctx), { quiet: 60_000 });
      const got = u.ram(0x73a2, FN_SIZE);
      if (readParam(got, p) !== v) bad.push(`${p.label}=${v}: ${readParam(got, p)}`);
      n++;
    }
    return { n, bad };
  };
  {
    const first = readPerf();
    ok(`performance: the DX5's answer decodes in range ("${String.fromCharCode(...first.subarray(64, 94)).trim()}")`, perf.params.filter((p) => readParam(first, p) > p.max || readParam(first, p) < (p.min ?? 0)).map((p) => `${p.label} ${readParam(first, p)}`));
    for (const step of [1, 2]) {
      const x = readPerf();
      const m0 = u.mem[0x7400];
      const { n, bad } = sendEach(x, step);
      ok(`performance: every parameter changed as the editor sends it (${n} changes, step ${step}; channel A by parameter changes, B whole), each in the edit buffer at once, the answer equal, M tune untouched`, bad.concat(diffs(x, readPerf()), u.mem[0x7400] === m0 ? [] : [`M tune ${m0} -> ${u.mem[0x7400]}`]));
    }
    // channel B current (Single channel B): its parameters go as parameter changes, A's whole
    {
      const x = readPerf();
      x[61] = 1;
      exchange(perf.sendParam(perf.params.find((p) => p.offset === 61), 1, x, ctx), { quiet: 60_000 });
      const { n, bad } = sendEach(x, 1, (p) => p.offset >= 60);
      ok(`performance: with channel B current, both channels' parameters (${n}) as the editor sends them, each at once, the answer equal (voice edit buffer ${u.cpu.rw(0x76c7).toString(16)}h)`, bad.concat(diffs(x, readPerf())));
      x[61] = 0;
      exchange(perf.sendParam(perf.params.find((p) => p.offset === 61), 0, x, ctx), { quiet: 60_000 });
    }
    // the Source of the current channel: the DX5 then listens on that channel only (the editor follows)
    {
      const x = readPerf();
      x[1] = 3;
      exchange(perf.sendParam(perf.params.find((p) => p.offset === 1), 3, x, ctx), { quiet: 60_000 });
      const on1 = ask(t, perf.request(ctx), perf.match);
      const on3 = ask(t, perf.request({ ...ctx, channel: 2 }), perf.match);
      x[1] = 1;
      exchange(perf.sendParam(perf.params.find((p) => p.offset === 1), 1, x, { ...ctx, channel: 2 }), { quiet: 60_000 });
      const back = ask(t, perf.request(ctx), perf.match);
      ok('performance: Source of channel A set to 3: the DX5 ignores channel 1 and answers on channel 3; set back to 1 from channel 3', !on1 && on3 && back ? [] : [`channel 1 ${on1 ? 'answered' : 'ignored'}, channel 3 ${on3 ? 'answered' : 'ignored'}, back ${back ? 'yes' : 'no'}`]);
    }
    const x = readPerf();
    for (const p of perf.params) if (!p.readOnly && !SOURCE.has(p.offset) && p.offset !== 61) { const v = nextValue(p, x, 3); if (v !== null) writeParam(x, p, v); }
    perf.setName(x, 'EMULATOR CHECK OF THE DX5');
    exchange(perf.sendAll.build(x, ctx), { quiet: 400_000 });
    ok('performance: sent whole (format 1), its answer equal', diffs(x, readPerf()));
  }

  // the performance memories (format 2): Store packs into memory 3 and sends all 64; read back; recalled on the
  // DX5 (program change in PERFORMANCE mode, which it takes only with OMNI A and B on: A471) and its unpacking
  // (F999) into the edit buffer equal to the editor's
  {
    const k = 'fmem-bank';
    const all = ask(t, [0xf0, 0x43, 0x20, 0x02, 0xf7], (m) => parseBulk(m)?.format === 2);
    ok('performance memories: the DX5 answers a format 2 request (6000h)', all && diffs(parseBulk(all).data, u.ram(0x6000, 4096)).length === 0 ? [] : ['no answer or not 6000h']);
    ctx.data[k] = Uint8Array.from(parseBulk(all).data);
    ctx.loaded.add(k);
    const api = { ctx, g: { objectData: ctx.data } };
    const x = readPerf();
    for (const p of perf.params) if (!p.readOnly && !SOURCE.has(p.offset) && p.offset !== 61) { const v = nextValue(p, x, 1); if (v !== null) writeParam(x, p, v); }
    perf.setName(x, 'STORED IN MEMORY 3');
    const msgs = perf.slots.store(0, 2, ctx, x);
    exchange(msgs, { quiet: 400_000 });
    ok('performance memories: Store into 03 sends the 64 memories, 6000h equal to the editor copy', diffs(ctx.data[k], u.ram(0x6000, 4096)));
    const again = ask(t, [0xf0, 0x43, 0x20, 0x02, 0xf7], (m) => parseBulk(m)?.format === 2);
    const rec = unpackFn94(parseBulk(again).data.subarray(2 * 64, 3 * 64));
    const fetched = await perf.slots.fetch(api, 0, 2);
    ok('performance memories: read back, memory 3 unpacked by the editor equals the stored performance', diffs(x, rec).concat(diffs(x, fetched)));
    // the DX5's unpacking (F999) leaves the DX1 bytes 17-25 / 47-55 as they were in the edit buffer
    const dx1 = (i) => (i % 30) >= 17 && (i % 30) <= 25 && i < 60;
    u.mem[0x7406] = 1; u.mem[0x7407] = 1; u.mem[0x7408] = 1; // OMNI A and B, PC mode PERFORMANCE
    const select = (n) => exchange([paramChange(0, 0, 0x9d, 0), paramChange(0, 0, 0x9e, 0), [0xc0, n]]);
    const bareBefore = u.ram(0x73a2, FN_SIZE);
    exchange([0xc0, 2]);
    ok(`performance memories: in FUNCTION mode on the name page ("${screen().slice(0, 40)}") a bare program change is ignored`, diffs(bareBefore, u.ram(0x73a2, FN_SIZE)));
    select(2);
    const got = readPerf();
    ok(`performance memories: memory 3 selected on the DX5 (EDIT and FUNCTION off, program change in PERFORMANCE mode): its edit buffer equals the editor's unpacking but the DX1 bytes ("${screen().slice(0, 40)}")`, diffs(x, got, dx1));
    const want9 = unpackFn94(ctx.data[k].subarray(9 * 64, 10 * 64));
    const keep = u.ram(0x73a2, FN_SIZE);
    select(9);
    const got9 = readPerf();
    ok('performance memories: memory 10 (as read from the DX5) selected the same way, equal to the editor\'s unpacking but the DX1 bytes, which keep the edit buffer\'s', diffs(want9, got9, dx1).concat(diffs(keep, got9, (i) => !dx1(i))));
    // a program change in PERFORMANCE mode is ignored unless OMNI A and B are both on (A471)
    u.mem[0x7407] = 0;
    select(2);
    ok('performance memories: with OMNI B off, a program change in PERFORMANCE mode is ignored', diffs(got9, readPerf()));
    exchange(perf.sendAll.build(x, ctx), { quiet: 400_000 }); // memory 10 had Source 0: back to x (Source 1) while OMNI A is on
    u.mem[0x7406] = 0; u.mem[0x7407] = 0; u.mem[0x7408] = 0;
  }

  // the 32 voices of channel A (format 9 into 4000h): Store, the DX5's answer, each voice by program change
  if (bank) {
    ctx.data[BANK_KEY] = Uint8Array.from(bank);
    ctx.loaded.add(BANK_KEY);
    const mine = voice.init(); mine[134] = 20; voice.setName(mine, 'STORE TEST');
    exchange(voice.slots.store(0, 4, ctx, mine), { quiet: 400_000 });
    ok('voices: Store into 05 sends the 32 voices (channel A current), memory 4000h equal to the editor copy', diffs(ctx.data[BANK_KEY], u.ram(0x4000, 4096)));
    const got = ask(t, [0xf0, 0x43, 0x20, 0x09, 0xf7], (m) => parseBulk(m)?.format === 9);
    const before = ctx.data[BANK_KEY];
    delete ctx.data[BANK_KEY];
    if (got) voice.receive(got, voice.init(), ctx);
    ok('voices: the DX5\'s answer to a 32-voice request, taken by the editor, equals its copy', got && ctx.data[BANK_KEY] ? diffs(before, ctx.data[BANK_KEY]) : ['no answer']);
    ctx.data[BANK_KEY] = before;
    const bad = [];
    for (let i = 0; i < 32; i++) {
      exchange(voice.slots.recall(0, i, ctx));
      const want = vmemToVced(before.subarray(i * VMEM_SIZE, (i + 1) * VMEM_SIZE)).subarray(0, VCED_SIZE);
      const d = diffs(want, readVoice().subarray(0, VCED_SIZE));
      if (d.length) bad.push(`voice ${i + 1}: ${d.slice(0, 4).join(' ')}`);
      if (u.mem[0x73a2] !== i) bad.push(`voice ${i + 1}: performance byte 0 = ${u.mem[0x73a2]}`);
    }
    ok('voices: all 32 selected by Play (EDIT and FUNCTION off, program change in VOICE mode): channel A\'s voice number and its voice, read back, equal to the editor\'s unpacking', bad);
    // channel B current: the 32 voices go to 5000h (33-64) and Play sends 32 + n (A491: 73C0h)
    {
      const p61 = perf.params.find((p) => p.offset === 61);
      const pd = readPerf(); pd[61] = 1;
      exchange(perf.sendParam(p61, 1, pd, ctx), { quiet: 60_000 });
      ctx.data.performance = pd;
      const b2 = new Uint8Array(4096);
      for (let i = 0; i < 32; i++) b2.set(before.subarray((31 - i) * VMEM_SIZE, (32 - i) * VMEM_SIZE), i * VMEM_SIZE);
      ctx.data[BANK_KEY] = b2;
      exchange(voice.slots.store(0, 0, ctx, vmemToVced(b2.subarray(0, VMEM_SIZE))), { quiet: 400_000 });
      const bad2 = diffs(b2, u.ram(0x5000, 4096)).slice(0, 4);
      if (diffs(before, u.ram(0x4000, 4096)).length) bad2.push('voices 1-32 changed');
      for (const i of [0, 5, 31]) {
        exchange(voice.slots.recall(0, i, ctx));
        if (u.mem[0x73c0] !== 32 + i) bad2.push(`Play ${i + 1}: channel B voice ${u.mem[0x73c0] + 1}`);
        const d = diffs(vmemToVced(b2.subarray(i * VMEM_SIZE, (i + 1) * VMEM_SIZE)).subarray(0, VCED_SIZE), readVoice().subarray(0, VCED_SIZE));
        if (d.length) bad2.push(`voice ${33 + i}: ${d.slice(0, 3).join(' ')}`);
      }
      ok(`voices with channel B current (${voice.slots.note(0, ctx).match(/Play[^.]*\./)?.[0]}): Store sends them to 5000h (33-64), Play selects 33, 38, 64 for channel B, each read back equal`, bad2);
      pd[61] = 0;
      exchange(perf.sendParam(p61, 0, pd, ctx), { quiet: 60_000 });
      delete ctx.data.performance;
      ctx.data[BANK_KEY] = before;
    }
    // Play after a voice edit: the DX5 is in EDIT (76EA bit 3) and ignores a bare program change; the editor's
    // Play turns EDIT and FUNCTION off first (9Dh / 9Eh 0), which also turns every operator on (BDE3)
    {
      const d = readVoice(); d[134] = 5;
      exchange(voice.sendParam(voice.params.find((p) => p.offset === 134), 5, d, ctx));
      exchange(paramChange(0, 0, 155, 0x15));
      const edit = u.mem[0x76ea] & 8;
      exchange([0xc0, 6]);
      const bare = u.mem[0x73a2];
      exchange(voice.slots.recall(0, 6, ctx));
      const want = vmemToVced(before.subarray(6 * VMEM_SIZE, 7 * VMEM_SIZE));
      ok(`Play after a voice edit (EDIT ${edit ? 'on' : 'off'}): a bare program change is ignored (voice ${bare + 1} stays); the editor's Play selects voice 7, every operator on`, (edit && bare !== 6 ? [] : ['bare program change taken']).concat(diffs(want, readVoice())));
      // a voice renamed by the editor: it leaves the name page (A461), so Play works after a rename too
      const e = readVoice();
      const e0 = Uint8Array.from(e);
      voice.setName(e, 'NAME PAGE');
      exchange(voice.sendAll.build(e0, ctx).slice(0, 1));
      exchange(voice.nameField.send(e, ctx, e0), { quiet: 30_000 }); // the name box: the characters, then the algorithm once
      const page = u.mem[0x76f5];
      exchange(voice.slots.recall(0, 8, ctx));
      ok(`Play after the editor renamed the voice ("${voiceName(e)}", DX5 page ${page.toString(16)}h): voice 9 selected`, u.mem[0x73a2] === 8 ? [] : [`voice ${u.mem[0x73a2] + 1}, page ${u.mem[0x76f5].toString(16)}`]);
    }
  } else ok('voices: factory bank re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-a.bin not found', ['skipped']);

  // M tune: the System page sends it as group 1 number 40h (0-126 shown -63..+63); the DX5 cannot report it
  {
    const bad = [];
    const p = sys.params.find((q) => q.offset === 6);
    for (const v of [0, 63, 100, 126]) {
      const d = sys.init(); d[6] = v;
      exchange(sys.sendParam(p, v, d, ctx), { quiet: 60_000 });
      if (u.mem[0x7400] !== v) bad.push(`${v}: ${u.mem[0x7400]}`);
      if (!u.screen().includes('M tune') || !u.screen().replace(/([+-]) /g, '$1').includes(p.format(v))) bad.push(`${v}: screen "${screen()}"`);
    }
    ok(`system: M tune sent by the editor (group 1 40h) is in the DX5's 7400h, shown as the editor shows it ("${screen().slice(0, 60)}"; the DX5 pads one digit: + 0)`, bad);
    const r = ask(t, sys.request(ctx), sys.match);
    const kept = r && sys.decode(r, { data: { system: Uint8Array.from([6, 0, 0, 9, 0, 0, 126]) } });
    ok('system: Get from device keeps the M tune the editor sent (the 7Dh answer has none)', kept?.[6] === 126 ? [] : [`M tune ${kept?.[6]}`]);
    exchange(sys.sendParam(p, 63, Uint8Array.from([6, 0, 0, 9, 0, 0, 63]), ctx), { quiet: 60_000 });
  }

  {
    const before = readVoice();
    exchange(paramChange(3, 0, 134, (before[134] + 1) % 32));
    ok('a parameter change on another channel is ignored', diffs(before, readVoice()));
  }
}

// ---------------------------------------------------------------- TF1 (one TX816 module)
// RAM: voice edit buffer 52F3h (155) and operator switches 538Eh, function data 538Fh (94), voices 4000h, function
// memories 5080h, 5400h channel, 5401h omni (panel only), 5402h voice, 53F9h / 53FAh key limits, 53FBh master
// tune, 53FFh memory protect, 5407h battery (status byte 14). It answers requests for 0, 1, 2, 9 and 7Dh.
async function tf1(t) {
  const { u, ok, exchange, obj, ctx } = t;
  const voice = obj('voice'), perf = obj('performance'), mods = obj('modules');
  const { parseStatus, _test: T } = await import(pathToFileURL(`${ROOT}js/devices/defs/yamaha-tx816.js`).href);
  u.boot({ cycles: 8_000_000 });
  const status = (c = 0) => { const r = ask(t, [0xf0, 0x43, 0x20 | c, 0x7d, 0xf7], (m) => !!parseStatus(m)); return r ? parseStatus(r) : null; };
  const modParam = (o) => mods.params.find((p) => p.offset === o);
  const sendMod = (o, v) => { const d = mods.init(); writeParam(d, modParam(o), v); exchange(asList(modParam(o).send(v, ctx, d)), { quiet: 100_000 }); return d; };
  {
    const s = status();
    const d = mods.init();
    const r = mods.receive(ask(t, [0xf0, 0x43, 0x20, 0x7d, 0xf7], (m) => !!parseStatus(m)), d);
    ok(`TF1 boots; its 7Dh answer: channel ${s?.channel + 1}, memory protect ${s?.protect ? 'on' : 'off'} (on after power-on, C3FE), omni ${s?.omni ? 'on' : 'off'}, byte 14 = ${s?.raw[4]} (the battery, 5407h); the Modules page shows them`,
      s && s.channel === 0 && s.protect && s.raw[4] === u.mem[0x5407] && r && readParam(r, modParam(9)) === u.mem[0x5407] && readParam(r, modParam(6)) === 1 ? [] : ['status']);
  }
  sendMod(6, 0);
  ok('memory protect turned off from the Modules page (group 4, 135 = 0)', !u.mem[0x53ff] && !status()?.protect ? [] : ['still on']);
  // the battery: CCEE steps the DAC on port 6 until the comparator on port 5 bit 0 drops; byte 14 = steps x 5Ch / 256
  {
    const bad = [];
    for (const steps of [50, 84, 120]) {
      u.battery = steps;
      u.cpu.call(0xccee);
      const s = status();
      const d = mods.receive(ask(t, [0xf0, 0x43, 0x20, 0x7d, 0xf7], (m) => !!parseStatus(m)), mods.init());
      const want = (steps * 0x5c) >> 8;
      if (s?.raw[4] !== want || readParam(d, modParam(9)) !== want) bad.push(`${steps}: ${s?.raw[4]} / ${readParam(d, modParam(9))}`);
    }
    u.battery = 84; u.cpu.call(0xccee);
    ok(`status byte 14 is the battery (5407h, tenths of a volt: 30 shown as ${modParam(9).format(30)}), measured at three levels and shown by the Modules page`, bad);
  }

  const readVoice = () => { const r = ask(t, voice.request(ctx), voice.match); if (!r) return new Uint8Array(0); const d = voice.decode(r); d[OPON] = u.mem[0x538e]; return d; };
  voiceSuite(t, voice, readVoice, 'the TF1\'s answer to a voice request (switches: RAM 538Eh)');
  ok('voice: the edit buffer 52F3h equals the TF1\'s answer', diffs(readVoice().subarray(0, VCED_SIZE), u.ram(0x52f3, VCED_SIZE)));

  const bank = factoryBank();
  if (bank) {
    ctx.data[BANK_KEY] = Uint8Array.from(bank);
    ctx.loaded.add(BANK_KEY);
    const mine = voice.init(); mine[134] = 20; voice.setName(mine, 'STORE TEST');
    exchange(voice.slots.store(0, 4, ctx, mine), { quiet: 400_000 });
    ok('voices: Store into 05 sends the 32 voices, memory 4000h equal to the editor copy', diffs(ctx.data[BANK_KEY], u.ram(0x4000, 4096)));
    const got = ask(t, [0xf0, 0x43, 0x20, 0x09, 0xf7], (m) => parseBulk(m)?.format === 9);
    const before = ctx.data[BANK_KEY];
    delete ctx.data[BANK_KEY];
    if (got) voice.receive(got, voice.init(), ctx);
    ok('voices: the TF1\'s answer to a 32-voice request, taken by the editor, equals its copy', got && ctx.data[BANK_KEY] ? diffs(before, ctx.data[BANK_KEY]) : ['no answer']);
    ctx.data[BANK_KEY] = before;
    const bad = [];
    for (let i = 0; i < 32; i++) {
      exchange(voice.slots.recall(0, i, ctx));
      const want = vmemToVced(before.subarray(i * VMEM_SIZE, (i + 1) * VMEM_SIZE)).subarray(0, VCED_SIZE);
      const d = diffs(want, readVoice().subarray(0, VCED_SIZE));
      if (d.length) bad.push(`voice ${i + 1}: ${d.slice(0, 4).join(' ')}`);
      if (u.mem[0x5402] !== i) bad.push(`voice ${i + 1}: 5402h = ${u.mem[0x5402]}`);
    }
    ok('voices: all 32 played (program change), each read back equal to the editor\'s unpacking', bad);
  } else ok('voices: factory bank re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-a.bin not found', ['skipped']);

  // function data: what the TF1 reads (group 1 2-16 and 26 at once into 538Fh + n, the rest whole), read back
  const readPerf = () => { const r = ask(t, perf.request(ctx), perf.match); return r ? perf.decode(r) : new Uint8Array(0); };
  const used = (p) => !p.readOnly && p.offset < 64;
  {
    const first = readPerf();
    ok(`function data: the TF1's answer decodes in range (name "${String.fromCharCode(...first.subarray(64, 94))}")`, perf.params.filter((p) => !p.get && (readParam(first, p) > p.max || readParam(first, p) < (p.min ?? 0))).map((p) => p.label));
    for (const step of [1, 2]) {
      const x = readPerf();
      const bad = [];
      let n = 0;
      for (const p of perf.params) {
        if (!used(p) || p.offset === 0 || p.offset === 30 || p.offset === 61) continue;
        const v = nextValue(p, x, step);
        if (v === null) continue;
        writeParam(x, p, v);
        exchange(asList(perf.sendParam(p, v, x, ctx)), { quiet: 60_000 });
        if (p.offset < 30 && readParam(u.ram(0x538f, FN_SIZE), p) !== v) bad.push(`${p.label}=${v}: ${readParam(u.ram(0x538f, FN_SIZE), p)}`);
        n++;
      }
      const back = readPerf();
      ok(`function data: every value the TF1 reads changed as the editor sends it (${n} messages, step ${step}), channel A at once in 538Fh, its answer equal in what it reads`, bad.concat(diffs(x, back, (i) => !(i < 30 && perf.params.some((p) => used(p) && p.offset === i)))));
    }
    // channel B: read when Single channel is B (D1A8): sent whole
    {
      const x = readPerf();
      for (const p of perf.params) if (used(p) && p.offset >= 30 && p.offset < 60 && p.offset !== 30) { const v = nextValue(p, x, 1); if (v !== null) writeParam(x, p, v); }
      x[61] = 1;
      exchange(perf.sendAll.build(x, ctx), { quiet: 200_000 });
      const back = readPerf();
      const want = Uint8Array.from(x.subarray(30, 60));
      ok('function data: sent whole with Single channel B: the TF1 takes channel B (D1A8) and sends it back as channel A', diffs(want, back.subarray(0, 30), (i) => !perf.params.some((p) => used(p) && p.offset === i)));
    }
    // key limits: the editor sends group 4 133 / 134 and keeps them in the name text, as the TF1 does
    {
      const x = readPerf();
      const lo = perf.params.find((p) => p.key === 'lo'), hi = perf.params.find((p) => p.key === 'hi');
      const bad = [];
      for (const [a, b] of [[36, 96], [0, 127], [60, 61]]) {
        writeParam(x, lo, a); exchange(asList(lo.send(a, ctx, x)), { quiet: 60_000 });
        writeParam(x, hi, b); exchange(asList(hi.send(b, ctx, x)), { quiet: 60_000 });
        const back = readPerf();
        if (u.mem[0x53f9] !== a || u.mem[0x53fa] !== b) bad.push(`${a}-${b}: RAM ${u.mem[0x53f9]}-${u.mem[0x53fa]}`);
        if (readParam(back, lo) !== a || readParam(back, hi) !== b) bad.push(`${a}-${b}: answer "${String.fromCharCode(...back.subarray(64, 94))}"`);
      }
      ok(`function data: key limits sent by the editor are in 53F9h / 53FAh and in the name of the TF1's answer ("${String.fromCharCode(...readPerf().subarray(64, 94))}")`, bad);
    }
  }

  // function memories (format 2): Store packs the edited data into memory 3 (both copies), Play recalls it
  {
    const k = 'fmem-bank-ch1';
    const all = ask(t, [0xf0, 0x43, 0x20, 0x02, 0xf7], (m) => parseBulk(m)?.format === 2);
    ok('function memories: the TF1 answers a format 2 request', all ? [] : ['no answer']);
    ctx.data[k] = Uint8Array.from(parseBulk(all).data);
    ctx.loaded.add(k);
    const api = { ctx, g: { objectData: ctx.data } };
    const x = await perf.slots.fetch(api, 0, 2);
    for (const p of perf.params) if (used(p) && p.offset < 30 && p.offset !== 0) { const v = nextValue(p, x, 1); if (v !== null) writeParam(x, p, v); }
    exchange(perf.slots.store(0, 2, ctx, x), { quiet: 400_000 });
    const again = ask(t, [0xf0, 0x43, 0x20, 0x02, 0xf7], (m) => parseBulk(m)?.format === 2);
    const rec = unpackFn94(parseBulk(again).data.subarray(2 * 64, 3 * 64), { split: true });
    const kept = (i) => !(i < 30 && i !== 0 && perf.params.some((p) => used(p) && p.offset === i));
    ok('function memories: Store into 03, read back: memory 3 holds the stored values', diffs(x, rec, kept));
    exchange(perf.slots.recall(0, 2, ctx));
    ok('function memories: Play 03 (program change): the TF1 recalls voice 3 with its function memory, its function data equal', diffs(x, readPerf(), kept).concat(u.mem[0x5402] === 2 ? [] : [`voice ${u.mem[0x5402] + 1}`]));
  }

  // the Modules page: channel, master tune, attenuation; omni (panel only) in the status
  {
    const bad = [];
    for (const v of [0, 64, 100, 127]) { sendMod(4, v); if (u.mem[0x53fb] !== v) bad.push(`master tune ${v}: ${u.mem[0x53fb]}`); }
    sendMod(4, 64);
    for (const v of [7, 0, 3]) { sendMod(5, v); if (u.mem[0x53a9] !== v) bad.push(`attenuation ${v}: ${u.mem[0x53a9]}`); }
    ok('Modules page: master tune (group 1 64) into 53FBh, attenuation (group 1 26) into 53A9h', bad);
    // the module's channel: sent on its old channel (group 1 number 1); it then answers on the new one only
    const d = mods.init();
    writeParam(d, modParam(0), 4);
    exchange(asList(modParam(0).send(4, ctx, d)), { quiet: 100_000 });
    const on1 = status(0), on5 = status(4);
    writeParam(d, modParam(0), 0);
    exchange(asList(modParam(0).send(0, ctx, d)), { quiet: 100_000 });
    ok('Modules page: channel 5 sent on channel 1: the TF1 answers on channel 5 only (5400h), then back to 1 from channel 5', !on1 && on5?.channel === 4 && u.mem[0x5400] === 0 && status(0) ? [] : [`channel 1 ${on1 ? 'answered' : 'ignored'}, channel 5 ${on5 ? on5.channel + 1 : 'ignored'}, now ${u.mem[0x5400] + 1}`]);
    // omni: set on the panel (page 0Xh, 5401h); the status reports it, the editor shows it, any channel is taken
    u.mem[0x5401] = 1;
    const s = status(9);
    const r = mods.receive(ask(t, [0xf0, 0x43, 0x29, 0x7d, 0xf7], (m) => !!parseStatus(m)), mods.init());
    ok('omni on (panel only, 5401h): the TF1 answers on any channel, its status says omni, the Modules page shows it', s?.omni && r && readParam(r, modParam(8)) === 1 ? [] : ['omni not seen']);
    u.mem[0x5401] = 0;
  }
  {
    const before = readVoice();
    exchange(paramChange(3, 0, 134, (before[134] + 1) % 32));
    ok('a parameter change on another channel is ignored', diffs(before, readVoice()));
  }
}

/** The editor's api over the emulator: request / send go through the unit's serial port. */
function emuApi(t, extra = {}) {
  const { exchange, ctx } = t;
  return {
    ctx,
    g: { objectData: ctx.data, loadedKeys: ctx.loaded, connected: true, setObjectData: (k, d) => { ctx.data[k] = Uint8Array.from(d); ctx.loaded.add(k); } },
    send: (m) => { exchange(m, { quiet: 100_000 }); },
    request: async (bytes, match, transform) => {
      const got = exchange(bytes, { quiet: 400_000 }).find((m) => match(Uint8Array.from(m)));
      if (!got) throw new Error(`no answer to ${hex(bytes)}`);
      return transform(Uint8Array.from(got));
    },
    toast: () => {}, confirm: async () => true,
    ...extra,
  };
}

// ---------------------------------------------------------------- DX7II family: DX7II-D v1.9 and DX7s v1.3
// The same formats and the same editor (buildDX7II), each model's RAM and quirks in M (dx7ii / dx7s below). Each
// answers requests for formats 0, 5, 6, 9 and the 7Eh headers with the device number (DX7s: Exclusive) on.
async function dx7iiFamily(t, M) {
  const { u, ok, exchange, obj, ctx } = t;
  const voice = obj('voice'), perf = obj('performance'), sys = obj('system'), mt = obj('microtuning'), fks = obj('fractional');
  const D2 = await import(pathToFileURL(`${ROOT}js/devices/defs/yamaha-dx7ii-data.js`).href);
  const amemKey = (b) => (b ? `${AMEM_KEY}-${b + 1}` : AMEM_KEY);
  const bankKey = (b) => (b ? `${BANK_KEY}-${b + 1}` : BANK_KEY);
  const h4 = (a) => `${a.toString(16).toUpperCase()}h`;
  // the initial system setup (the System page's Init) in the battery-backed RAM, as after INIT
  M.wr(u, M.sys, sys.init());
  // who reads system byte 19: every reader's address, for the System page's note
  const byte19 = new Map();
  { const r0 = u.read.bind(u); u.read = (a) => { if (a === M.sys + 19 && M.isWork(u)) { const k = `${M.bankName(u)}${u.cpu.lastPc.toString(16).toUpperCase()}`; byte19.set(k, (byte19.get(k) || 0) + 1); } return r0(a); }; }
  u.boot({ cycles: 8_000_000 });
  const screen = () => u.screen().replace(/\s+/g, ' ').trim();
  ok(`${M.name} boots ("${screen()}")`, M.bootRe.test(u.screen()) ? [] : ['no voice screen']);
  const api = emuApi(t);
  const run = async (o, label, extra = {}) => o.actions.find((a) => a.label === label).run({ ...api, data: extra.data, setData: (d) => { extra.got = d; }, form: async () => extra.form });

  // memory protect: INT and CRT on after every power-on: a 32-voice bulk refused; the editor's action turns it off
  const bank = factoryBank();
  {
    const before = M.voices(u, 0);
    exchange(bulk(0, 9, bank || new Uint8Array(4096)), { quiet: 400_000 });
    const s1 = screen();
    ok(`memory protect on after power-on (${M.protectAt}: ${M.protect(u)}): a 32-voice bulk refused ("${s1}")`, diffs(before, M.voices(u, 0)).length ? ['taken'] : M.protectRe.test(s1) ? [] : ['no message']);
    await run(sys, 'Memory protect off');
    ok(`the editor's Memory protect off (19h 53h 0): ${M.protectAt} = 0`, M.protect(u) ? [`${M.protect(u)}`] : []);
  }

  // the voice: the answers to requests 5 (ACED) and 0 (VCED); the operator switches are in no dump
  const readVoice = () => {
    const ac = ask(t, dumpRequest(0, 5), (m) => parseBulk(m)?.format === 5);
    const vc = ask(t, dumpRequest(0, 0), (m) => parseBulk(m)?.format === 0);
    if (!ac || !vc) return new Uint8Array(0);
    const d = voice.init();
    d.set(parseBulk(vc).data, 0); d[OPON] = M.opSwitch(u) & 0x3f; d.set(parseBulk(ac).data, VOICE_SIZE);
    return d;
  };
  voiceSuite(t, voice, readVoice, `the answers to requests 5 and 0 (switches: RAM ${M.opSwitchAt})`);
  // an operator in fractional scaling mode, and a pitch bend step: the DX7II ignores changes of the operator's level
  // and keyboard level scaling, and of the range (the editor shows them read only); the DX7s takes them
  {
    const x = readVoice();
    const scm = voice.params.find((q) => q.key === 'op3_scm');
    writeParam(x, scm, 1); exchange(voice.sendParam(scm, 1, x, ctx), { quiet: 30_000 });
    const ro = voice.params.filter((q) => q.key.startsWith('op3_') && view(q, x, ctx).readOnly).map((q) => q.key.slice(4)).sort();
    const before = readVoice();
    const keys = ['bp', 'ld', 'rd', 'lc', 'rc', 'tl', 'r1'];
    for (const q of voice.params.filter((r) => r.key.startsWith('op3_') && keys.includes(r.key.slice(4)))) {
      const y = readVoice(); const v = nextValue(q, y, 1); writeParam(y, q, v);
      exchange(voice.sendParam(q, v, y, ctx), { quiet: 30_000 });
    }
    const after = readVoice();
    const changed = voice.params.filter((q) => q.key.startsWith('op3_') && readParam(before, q) !== readParam(after, q)).map((q) => q.key.slice(4));
    const want = M.editLocks ? ['r1', 'bp,lc,ld,rc,rd,tl'] : ['bp,lc,ld,r1,rc,rd,tl', ''];
    ok(`OP3 in fractional mode: of its ${keys.join(' ')} the unit takes ${changed.join(' ')}; the editor shows ${ro.join(' ') || 'none'} read only`, (changed.sort().join() === want[0] ? [] : ['taken: ' + changed.join(' ')]).concat(ro.join() === want[1] ? [] : ['read only: ' + ro.join(' ')]));
    writeParam(after, scm, 0); exchange(voice.sendParam(scm, 0, after, ctx), { quiet: 30_000 });
    const pbr = voice.params.find((q) => q.key === 'pbr'), pbs = voice.params.find((q) => q.key === 'pbs');
    const y = readVoice(); writeParam(y, pbr, 5); writeParam(y, pbs, 0);
    exchange([voice.sendParam(pbs, 0, y, ctx), voice.sendParam(pbr, 5, y, ctx)], { quiet: 30_000 });
    writeParam(y, pbs, 3); exchange(voice.sendParam(pbs, 3, y, ctx), { quiet: 30_000 });
    const shown = screen();
    exchange(paramChange(0, 6, 16, 9), { quiet: 30_000 });
    const z = readVoice();
    const v2 = view(pbr, z, ctx);
    if (M.editLocks) ok(`pitch bend Step 3: "${shown}", a range change ignored (${readParam(z, pbr)}); the editor shows ${v2.format?.(readParam(z, pbr))} read only`, (readParam(z, pbr) === 5 && v2.readOnly && v2.format?.(5) === '12' && /12/.test(shown)) ? [] : ['differs']);
    else ok(`pitch bend Step 3: a range change taken (${readParam(z, pbr)}), the editor offers it`, readParam(z, pbr) === 9 && !v2.readOnly ? [] : ['differs']);
    writeParam(z, pbs, 0); exchange(voice.sendParam(pbs, 0, z, ctx), { quiet: 30_000 });
  }
  {
    const x = readVoice();
    const got = await voice.fetch(api);
    got[OPON] = x[OPON];
    ok(`voice: the editor's Get (requests 5 and 0) equals the edit buffer at ${h4(M.edit(u))}`, diffs(x, got).concat(diffs(x.subarray(0, VCED_SIZE), M.rd(u, M.edit(u), VCED_SIZE))));
  }

  // the system setup: every setting the editor sends, read back from the answer and RAM
  const readSys = () => { const r = ask(t, sys.request(ctx), sys.match); return r ? sys.decode(r) : null; };
  {
    const s0 = readSys();
    ok('system: the answer to "LM  8973S " is the initial setup', s0 ? diffs(sys.init(), s0) : ['no answer']);
    const bad = [];
    let d = Uint8Array.from(s0);
    for (const p of sys.params) {
      if ([2, 14, 15].includes(p.offset) || p.readOnly) continue; // the receive channel and device number: below
      const vals = p.options ? [p.options.at(-1)[0], p.options[0][0]] : [p.max, p.min ?? 0, readParam(s0, p)];
      for (const v of vals) {
        writeParam(d, p, v);
        exchange(sys.sendParam(p, v, d, ctx), { quiet: 100_000 });
        const got = readSys();
        const dd = got ? diffs(d, got) : ['no answer'];
        if (dd.length) { bad.push(`${p.label}=${v}: ${dd.slice(0, 3).join(' ')}`); d = got ? Uint8Array.from(got) : d; }
      }
    }
    ok(`system: every setting sent as the editor sends it (19h 40h-52h${M.masterTune ? ', master tuning 04h 40h' : ''}, the rest whole), the answer equal`, bad);
    ok(`system: the answer equals RAM ${h4(M.sys)}`, diffs(readSys(), M.rd(u, M.sys, 85)));
    exchange(sys.sendAll.build(sys.init(), ctx), { quiet: 400_000 });
    ok('system: the initial setup sent whole, the answer equal', diffs(sys.init(), readSys()));
  }

  // the 64 internal voices: Store into each bank (the receive block switched for I33-I64 and back), Get 64 voices
  // (the MIDI out voice bank switched for I33-I64 and back), every voice selected by the editor's Play
  if (bank) {
    const f2 = `${ROOT}re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-b.bin`;
    const banks = [Uint8Array.from(bank), existsSync(f2) ? new Uint8Array(readFileSync(f2)) : Uint8Array.from(bank)];
    ctx.data.system = readSys(); ctx.loaded.add('system');
    const stored = [];
    const sysB = (o) => M.rd(u, M.sys + o, 1)[0];
    for (const b of [0, 1]) {
      ctx.data[bankKey(b)] = Uint8Array.from(banks[b]); ctx.loaded.add(bankKey(b));
      delete ctx.data[amemKey(b)];
      const mine = voice.init(); mine[134] = 4 + b; voice.setName(mine, `STORE I${b ? 39 : '05'}`);
      for (const p of voice.params) if (p.aced !== undefined) { const v = nextValue(p, mine, 1 + b * 4); if (v !== null) writeParam(mine, p, v); }
      exchange(voice.slots.store(b, b ? 6 : 4, ctx, mine), { quiet: 400_000 });
      stored.push({ vmem: Uint8Array.from(ctx.data[bankKey(b)]), amem: Uint8Array.from(ctx.data[amemKey(b)]) });
      ok(`internal voices: Store into ${b ? 'I39' : 'I05'} sends AMEM and VMEM${b ? ' with the receive block switched to 33-64 and back' : ''}: ${M.voicesAt[b]} equal to the editor copy (receive block ${sysB(13) ? '33-64' : '1-32'} after)`, diffs(stored[b].vmem, M.voices(u, b)).concat(sysB(13) ? ['receive block left at 33-64'] : []));
    }
    for (const b of [0, 1]) {
      delete ctx.data[bankKey(b)]; ctx.loaded.delete(bankKey(b)); delete ctx.data[amemKey(b)];
      const names = [];
      await voice.slots.scanBank(api, b, (i, n) => { names[i] = n; });
      ok(`internal voices: Get ${b ? 'I33-I64 (MIDI out voice bank switched to 33-64 and back)' : 'I01-I32'}: VMEM and AMEM equal to what was stored ("${names[b ? 6 : 4]}"; out bank ${sysB(12) ? '33-64' : '1-32'} after)`, diffs(stored[b].vmem, ctx.data[bankKey(b)] || []).concat(diffs(stored[b].amem, ctx.data[amemKey(b)] || []), sysB(12) ? ['out bank left at 33-64'] : []));
    }
    const bad = [];
    for (const b of [0, 1]) {
      for (let i = 0; i < 32; i++) {
        await voice.slots.play(api, b, i);
        exchange([], { quiet: 100_000 });
        const want = await voice.slots.fetch({ ...api, g: { ...api.g, connected: false } }, b, i); // the editor's Edit, offline
        const got = readVoice();
        want[OPON] = got[OPON];
        const d = diffs(want, got, M.playSkip);
        if (d.length) bad.push(`I${String(32 * b + i + 1).padStart(2, '0')}: ${d.slice(0, 4).join(' ')}`);
      }
    }
    ok(`internal voices: all 64 selected by the editor's Play (${M.playHow}, then program change 0-63), each read back equal to the editor's Edit of the slot (VMEM + AMEM, the DX7 Ams made from the AMEM: ${M.amsAt}${M.playSkipWhy || ''})`, bad);
    // in EDIT a bare program change is ignored, Play selects the voice
    {
      const x = readVoice();
      await M.toEdit(t, voice, x);
      const inEdit = M.inEdit(u);
      exchange(voice.slots.recall(0, 9, ctx));
      const bare = readVoice();
      await voice.slots.play(api, 0, 9);
      exchange([], { quiet: 100_000 });
      const played = readVoice();
      const want = vmemToVced(stored[0].vmem.subarray(9 * VMEM_SIZE, 10 * VMEM_SIZE)).subarray(0, VCED_SIZE);
      ok(`in EDIT (${M.editHow}) a bare program change is ignored; Play (${M.playHow} first) selects I10 ("${voiceName(played)}")`, (inEdit ? [] : ["not in EDIT"]).concat(diffs(x.subarray(0, VCED_SIZE), bare.subarray(0, VCED_SIZE), (k) => k === 134), diffs(want, played.subarray(0, VCED_SIZE), (k) => k % 21 === 14 && k < 126)));
    }
    {
      const before = readVoice();
      await voice.slots.play(api, 2, 0);
      exchange([], { quiet: 100_000 });
      ok(`cartridge voice C01 with no cartridge in ("${screen().slice(0, 60)}"): the voice stays, as the editor's note says`, diffs(before, readVoice()));
    }
  } else ok('internal voices: factory bank re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-a.bin not found', ['skipped']);

  // the performance: every byte as a live edit (19h 00h-32h), sent whole, renamed
  const readPerf = () => { const r = ask(t, perf.request(ctx), perf.match); return r ? perf.decode(r) : new Uint8Array(0); };
  {
    exchange(perf.sendAll.build(perf.init(), ctx), { quiet: 400_000 });
    ok('performance: INIT PERF sent whole ("LM  8973PE"), the answer equal', diffs(perf.init(), readPerf()));
    for (const step of [1, 2]) {
      const x = readPerf();
      let n = 0;
      for (const p of perf.params) {
        const q = view(p, x, ctx);
        if (q.hidden || q.readOnly) continue; // not shown at the time: the DX7II ignores a change (U E6AF)
        let v = nextValue(q, x, step);
        if (v === null) continue;
        if (p.offset === 3) v %= 13; // the cartridge's micro tuning tables need a cartridge
        writeParam(x, p, v);
        exchange(perf.sendParam(p, v, x, ctx), { quiet: 60_000 });
        n++;
      }
      ok(`performance: every shown byte changed as a live edit (${n} parameter changes, step ${step}, voice mode ${x[0]}), the answer equal`, diffs(x, readPerf()));
    }
    const x = readPerf();
    perf.setName(x, `EMULATOR CHECK ${M.short}`);
    exchange(perf.sendAll.build(x, ctx), { quiet: 400_000 });
    ok(`performance: renamed "${perf.name(readPerf())}" and sent whole, the answer equal`, diffs(x, readPerf()));
    {
      // the name box: the changed characters as parameter changes 1Fh-32h
      const before = readPerf();
      const named = perf.nameField.set(Uint8Array.from(before), `NAME BOX ${M.short}`);
      exchange(perf.nameField.send(named, ctx, before), { quiet: 100_000 });
      ok(`performance: the name box "${perf.name(readPerf())}" (parameter changes of the changed characters), the answer equal`, diffs(named, readPerf()));
    }
    ok(`performance: the answer equals RAM ${h4(M.perf)}`, diffs(readPerf(), M.rd(u, M.perf, 51)));
  }

  // micro tuning: every preset table and key; the edit buffer key by key (18h 7Eh), whole; the two user tables
  const readMt = () => { const r = ask(t, mt.request(ctx), mt.match); return r ? mt.decode(r) : new Uint8Array(0); };
  {
    const bad = [];
    const P = perf.params.find((p) => p.offset === 3), K = perf.params.find((p) => p.offset === 4);
    const pd = readPerf();
    let n2 = 0;
    for (let n = 0; n < 11; n++) {
      for (let k = 0; k < (n >= 1 && n <= 4 ? 12 : 1); k++) {
        writeParam(pd, K, k); writeParam(pd, P, n);
        exchange([perf.sendParam(K, k, pd, ctx), perf.sendParam(P, n, pd, ctx)], { quiet: 60_000 });
        const d = diffs(D2.mtPreset(n, k), readMt());
        if (d.length) bad.push(`${n + 1}/${k}: ${d.slice(0, 4).join(' ')}`);
        n2++;
      }
    }
    ok(`micro tuning: every preset table, at every key for tables 2-5 (${n2}), selected by the performance: the edit buffer the unit answers equals the editor's Preset`, bad);
    const ex = { form: { table: '3', key: '5' } };
    await run(mt, 'Preset', ex);
    ok('micro tuning: the editor\'s Preset action (Mean tone, key F) gives that table', diffs(D2.mtPreset(3, 5), ex.got || []));
    const x = readMt();
    for (let k = 0; k < 128; k++) {
      const p = mt.params[k];
      const v = (readParam(x, p) + 37 * (k + 1)) % (D2.MT_MAX + 1);
      writeParam(x, p, v);
      exchange(mt.sendParam(p, v, x, ctx), { quiet: 30_000 });
    }
    ok(`micro tuning: every key changed as a live edit (18h 7Eh kk hh ll), the answer equal (edit buffer ${h4(M.mt[0])})`, diffs(x, readMt()).concat(diffs(x, M.rd(u, M.mt[0], 256))));
    const w = D2.mtPreset(6, 0);
    exchange(mt.sendAll.build(w, ctx), { quiet: 400_000 });
    ok('micro tuning: sent whole ("LM  MCRYE "), the answer equal', diffs(w, readMt()));
    for (const tb of [0, 1]) {
      const d = D2.mtPreset(1 + tb, 3 + tb);
      await run(mt, `Send as user table ${tb + 1}`, { data: d });
      const ex2 = {};
      await run(mt, `Get user table ${tb + 1}`, ex2);
      ok(`micro tuning: Send as user table ${tb + 1} ("LM  MCRYM" ${tb}) into ${h4(M.mt[1 + tb])}, Get user table ${tb + 1} equal`, diffs(d, M.rd(u, M.mt[1 + tb], 256)).concat(diffs(d, ex2.got || [])));
    }
  }

  // fractional scaling: every operator in fractional mode, every value as a live edit (18h 7Fh), sent whole
  const readFks = () => { const r = ask(t, fks.request(ctx), fks.match); return r ? fks.decode(r) : new Uint8Array(0); };
  {
    const v = readVoice();
    for (let op = 1; op <= 6; op++) { const p = voice.params.find((q) => q.key === `op${op}_scm`); writeParam(v, p, 1); exchange(voice.sendParam(p, 1, v, ctx), { quiet: 30_000 }); }
    for (const step of [1, 2]) {
      const x = readFks();
      for (const p of fks.params) {
        const val = nextValue(p, x, step * 37);
        writeParam(x, p, val);
        exchange(fks.sendParam(p, val, x, ctx), { quiet: 30_000 });
      }
      ok(`fractional scaling: every value changed as a live edit (${fks.params.length} changes${M.fksSelect ? ', each after the operator select' : ''}, step ${step}), the answer ("LM  FKSYE ") equal`, diffs(x, readFks()));
    }
    const x = fks.init();
    fks.params.forEach((p, i) => writeParam(x, p, p.min < 0 ? (i % 2 ? -50 : 99) : (i * 7) % 256));
    exchange(fks.sendAll.build(x, ctx), { quiet: 400_000 });
    ok('fractional scaling: sent whole, the answer equal', diffs(x, readFks()));
  }

  await M.extra?.(t, { run, api, voice, sys, screen });

  if (process.env.DXDBG) console.log('byte 19 read at', [...byte19]);
  // device number off: no request answered, no parameter change taken; another channel ignored
  {
    const before = readVoice();
    M.wr(u, M.sys + 15, [0]);
    const none = exchange(dumpRequest(0, 0), { quiet: 400_000 });
    exchange(paramChange(0, 6, 15, (before[VOICE_SIZE + 15] + 1) % 4));
    M.wr(u, M.sys + 15, [1]);
    ok(`${M.devOff} off (${h4(M.sys + 15)} = 0): a request is not answered and an ACED change is ignored, as the System page note says`, (none.length ? ['answered'] : []).concat(diffs(before, readVoice())));
    exchange(paramChange(3, 0, 134, (before[134] + 1) % 32));
    ok('a parameter change on another channel is ignored', diffs(before, readVoice()));
  }
}

// DX7II-D v1.9: RAM (u.mem) 5000h the system setup (500Ch MIDI out voice bank, 500Dh receive block, 500Fh device
// number on), 5055h the performance, 50BBh voice A's edit buffer (the current voice's address at 0085h), operator
// switches 006Bh, voices 2000h / 3000h, memory protect 5494h (set at every power-on: U 8201), micro tuning 58D5h
// (edit buffer) and 56D5h / 57D5h (user tables), EDIT = 536Dh bit 7, the PAN button 536Eh bit 6.
const dx7ii = (t) => dx7iiFamily(t, {
  name: 'DX7II v1.9', short: 'DX7II', bootRe: /^Voice +Internal/,
  rd: (u, a, n) => u.ram(a, n), wr: (u, a, b) => u.setRam(a, b), isWork: () => true, bankName: (u) => `${'LU'[u.cfg.bank(u)]} `,
  sys: 0x5000, perf: 0x5055, mt: [0x58d5, 0x56d5, 0x57d5], edit: (u) => u.cpu.rw(0x85),
  voices: (u, b) => u.ram(b ? 0x3000 : 0x2000, 4096), voicesAt: ['2000h', '3000h'],
  protect: (u) => u.mem[0x5494], protectAt: '5494h', protectRe: /rejected by memory protect/,
  opSwitch: (u) => u.cpu.ram[0x6b], opSwitchAt: '006Bh',
  editLocks: true, masterTune: false, fksSelect: true, amsAt: 'U E01A', devOff: 'device number',
  playHow: 'the voice mode button', editHow: 'a live edit leaves it there, 536Dh bit 7',
  toEdit: async (t, voice, x) => { const p = voice.params.find((q) => q.offset === 134); const y = Uint8Array.from(x); writeParam(y, p, (y[134] + 1) % 32); t.exchange(voice.sendParam(p, y[134], y, t.ctx), { quiet: 60_000 }); },
  inEdit: (u) => (u.mem[0x536d] & 0x80) !== 0,
  // the PAN button (19h 54h, RAM 536Eh bit 6): the editor's actions, and the DX7II sends it when pressed
  extra: async (t, { run, api, voice, sys }) => {
    const { u, ok, exchange } = t;
    const bad = [];
    await run(sys, 'PAN on'); if (!(u.mem[0x536e] & 0x40)) bad.push('PAN on not set');
    await run(sys, 'PAN off'); if (u.mem[0x536e] & 0x40) bad.push('PAN off not cleared');
    await voice.slots.play(api, 0, 0); // voice play: in EDIT the button selects a page
    exchange([], { quiet: 1_000_000 });
    const sent = exchange([[0xf0, 0x43, 0x10, 0x1b, 0x2b, 0x7f, 0xf7], [0xf0, 0x43, 0x10, 0x1b, 0x2b, 0, 0xf7]], { quiet: 100_000 });
    if (!(u.mem[0x536e] & 0x40) || !sent.some((m) => hex(m) === 'f0 43 10 19 54 01 f7')) bad.push(`panel PAN sent ${sent.map(hex).join(', ') || 'nothing'}`);
    await run(sys, 'PAN off');
    ok('the PAN button: the editor\'s PAN on / PAN off set and clear it (536Eh bit 6); pressed on the panel (1Bh 2Bh), the DX7II sends 19h 54h 01h', bad);
  },
});

// DX7s v1.3: RAM 2000h-3FFFh in two banks (port 5 bit 6): bank 0 3058h the system setup (3064h / 3065h the MIDI out /
// receive blocks, 3067h Exclusive), 2FF2h the performance, 28C6h the voice edit buffer, 318Ch the operator switches,
// 30BEh / 30BFh memory protect INT / CRT (set at every power-on: 8066), 3B73h the micro tuning edit buffer, 3973h /
// 3A73h the user tables, 3192h the play mode (0 voice, 1 performance, 2 EDIT); bank 1 2000h / 3000h the 64 voices.
const dx7s = (t) => dx7iiFamily(t, {
  name: 'DX7s v1.3', short: 'DX7s', bootRe: /^Voice/,
  rd: (u, a, n) => u.banks2[0].slice(a - 0x2000, a - 0x2000 + n), wr: (u, a, b) => u.banks2[0].set(b, a - 0x2000),
  isWork: (u) => u.cfg.ramBank(u) === 0, bankName: () => '',
  sys: 0x3058, perf: 0x2ff2, mt: [0x3b73, 0x3973, 0x3a73], edit: () => 0x28c6,
  voices: (u, b) => u.banks2[1].slice(b * 0x1000, b * 0x1000 + 4096), voicesAt: ['bank 1 2000h', 'bank 1 3000h'],
  protect: (u) => u.banks2[0][0x30be - 0x2000] | u.banks2[0][0x30bf - 0x2000], protectAt: '30BEh / 30BFh', protectRe: /protect/i,
  opSwitch: (u) => u.banks2[0][0x318c - 0x2000], opSwitchAt: '318Ch',
  editLocks: false, masterTune: true, fksSelect: false, amsAt: 'B005', devOff: 'Exclusive',
  // with no fractional scaling cartridge in, a voice from memory plays with every scaling mode normal (8B1E -> A66F)
  playSkip: (k) => k >= VOICE_SIZE && k < VOICE_SIZE + 6, playSkipWhy: '; the scaling modes, which the DX7s sets to normal with no fractional scaling cartridge in: 8B1E',
  playHow: 'VOICE', editHow: 'EDIT pressed, 3192h = 2',
  toEdit: async (t) => { t.exchange([[0xf0, 0x43, 0x10, 0x1b, 0x23, 0x7f, 0xf7], [0xf0, 0x43, 0x10, 0x1b, 0x23, 0, 0xf7]], { quiet: 100_000 }); },
  inEdit: (u) => u.banks2[0][0x3192 - 0x2000] === 2,
});

// ---------------------------------------------------------------- TX802 v1.5 (XB224, data ROM XB536)
// RAM (u.mem): 2000h + TG x 200h the eight voice edit buffers (operator switches at +9Bh, fractional scaling from
// +FEh), 3000h + TG x 100h the micro tuning tables (four times the 1/1024-octave value), 3800h the performance, 4066h
// the 64 performance memories (84 packed bytes), 565Ch internal memory protect (set at every power-on: 8B68), 565Dh the
// system setup (565Eh device number), 5764h / 5864h the internal micro tuning tables, 5964h the mode (0 performance
// play), 596Bh the TG being edited, 597Dh the performance memory selected; u.voiceRam the 64 voices (6000h / 7000h
// with the latch 1200h at 0).
async function tx802(t) {
  const { u, ok, exchange, obj, ctx } = t;
  const voice = obj('voice'), perf = obj('performance'), sys = obj('system'), mt = obj('microtuning'), fks = obj('fractional');
  const TX = await import(pathToFileURL(`${ROOT}js/devices/defs/yamaha-tx802.js`).href);
  const D2 = await import(pathToFileURL(`${ROOT}js/devices/defs/yamaha-dx7ii-data.js`).href);
  const amemKey = (b) => (b ? `${AMEM_KEY}-${b + 1}` : AMEM_KEY);
  const bankKey = (b) => (b ? `${BANK_KEY}-${b + 1}` : BANK_KEY);
  // the battery-backed RAM as the TX802's own initialisation leaves it: test mode's Init system (DBD0, DBAD) and its
  // first step (the performance DB6C, the voices of the eight TGs DB8D), then a power-on
  u.boot({ cycles: 6_000_000 });
  for (const a of [0xdbd0, 0xdbad, 0xdb6c, 0xdb8d]) u.cpu.call(a);
  u.boot({ cycles: 8_000_000 });
  const screen = () => u.screen().replace(/\s+/g, ' ').replace(/\?+/g, ' ').trim();
  ok(`TX802 v1.5 boots ("${screen()}")`, /PERFORMANCE/.test(u.screen()) ? [] : ['no performance screen']);
  const api = emuApi(t);
  const run = async (o, label, extra = {}) => o.actions.find((a) => a.label === label).run({ ...api, data: extra.data, setData: (d) => { extra.got = d; }, form: async () => extra.form });
  const tgNow = () => u.mem[0x596b];
  const bank = factoryBank();

  // memory protect: on after every power-on; the editor's Memory protect off (panel switches) clears it
  {
    const before = u.voiceRam.slice(0, 4096);
    exchange(bulk(0, 9, bank || new Uint8Array(4096)), { quiet: 400_000 });
    ok(`memory protect on after power-on (565Ch = ${u.mem[0x565c]}, 8B68): a 32-voice bulk refused`, diffs(before, u.voiceRam.slice(0, 4096)).length ? ['taken'] : []);
    await run(sys, 'Memory protect off');
    ok(`the editor's Memory protect off (SYSTEM SETUP, SYSTEM8, off, PLAY as panel switches 1Bh 53h / 60h / 4Eh / 51h): 565Ch = 0, back in performance play ("${screen().slice(0, 30)}")`, (u.mem[0x565c] ? ['still on'] : []).concat(u.mem[0x5964] ? [`mode ${u.mem[0x5964]}`] : []));
  }

  // the voice of the TG being edited: requests 5 and 0 (A93C / A915 via D614)
  // ACED 39-48: sent as 0, not kept (A915 / A12E); 18 (pitch bend mode): held to its maximum 0 (data ROM 0D34)
  const unusedAced = (i) => i >= VOICE_SIZE + 39 || i === VOICE_SIZE + 18;
  const readVoice = () => {
    const ac = ask(t, dumpRequest(0, 5), (m) => parseBulk(m)?.format === 5);
    const vc = ask(t, dumpRequest(0, 0), (m) => parseBulk(m)?.format === 0);
    if (!ac || !vc) return new Uint8Array(0);
    const d = voice.init();
    d.set(parseBulk(vc).data, 0); d[OPON] = u.mem[0x2000 + tgNow() * 0x200 + 0x9b] & 0x3f; d.set(parseBulk(ac).data, VOICE_SIZE);
    return d;
  };
  voiceSuite(t, voice, readVoice, 'the answers to requests 5 and 0 (ACED 39-48 not kept)', { skip: unusedAced });
  {
    const x = readVoice();
    const got = await voice.fetch(api);
    got[OPON] = x[OPON];
    ok(`voice: the editor's Get equals the edit buffer of TG${tgNow() + 1} at ${(0x2000 + tgNow() * 0x200).toString(16).toUpperCase()}h`, diffs(x, got).concat(diffs(x.subarray(0, VCED_SIZE), u.ram(0x2000 + tgNow() * 0x200, VCED_SIZE))));
    const acedIn = voice.init(); acedIn.set(x); for (let i = 39; i < 49; i++) acedIn[VOICE_SIZE + i] = 50;
    acedIn[VOICE_SIZE + 18] = 2;
    exchange(voice.sendAll.build(acedIn, ctx));
    const back = readVoice();
    ok('voice: ACED bytes 39-48 sent as 50 and the pitch bend mode as 2: the TX802 keeps 0 (read only in the editor)', back.subarray(VOICE_SIZE + 39).every((b) => b === 0) && back[VOICE_SIZE + 18] === 0 ? [] : ['kept']);
  }
  // an operator in fractional scaling mode: the TX802 ignores changes of its level and keyboard level scaling, as the
  // DX7II does (the editor shows them read only); a pitch bend Step does not fix the range (the DX7II's does)
  {
    const x = readVoice();
    const scm = voice.params.find((q) => q.key === 'op3_scm');
    writeParam(x, scm, 1); exchange(voice.sendParam(scm, 1, x, ctx), { quiet: 30_000 });
    const ro = voice.params.filter((q) => q.key.startsWith('op3_') && view(q, x, ctx).readOnly).map((q) => q.key.slice(4)).sort();
    const before = readVoice();
    const keys = ['bp', 'ld', 'rd', 'lc', 'rc', 'tl', 'r1'];
    for (const q of voice.params.filter((r) => r.key.startsWith('op3_') && keys.includes(r.key.slice(4)))) {
      const y = readVoice(); const v = nextValue(q, y, 1); writeParam(y, q, v);
      exchange(voice.sendParam(q, v, y, ctx), { quiet: 30_000 });
    }
    const after = readVoice();
    const changed = voice.params.filter((q) => q.key.startsWith('op3_') && readParam(before, q) !== readParam(after, q)).map((q) => q.key.slice(4)).sort();
    ok(`OP3 in fractional mode: of its ${keys.join(' ')} the TX802 takes ${changed.join(' ')}; the editor shows ${ro.join(' ') || 'none'} read only`, (changed.join() === 'r1' ? [] : ['taken: ' + changed.join(' ')]).concat(ro.join() === 'bp,lc,ld,rc,rd,tl' ? [] : ['read only: ' + ro.join(' ')]));
    writeParam(after, scm, 0); exchange(voice.sendParam(scm, 0, after, ctx), { quiet: 30_000 });
    const pbr = voice.params.find((q) => q.key === 'pbr'), pbs = voice.params.find((q) => q.key === 'pbs');
    const y = readVoice(); writeParam(y, pbr, 5); writeParam(y, pbs, 3);
    exchange([voice.sendParam(pbr, 5, y, ctx), voice.sendParam(pbs, 3, y, ctx)], { quiet: 30_000 });
    writeParam(y, pbr, 9); exchange(voice.sendParam(pbr, 9, y, ctx), { quiet: 30_000 });
    const z = readVoice();
    ok(`pitch bend Step 3: a range change taken (${readParam(z, pbr)}), the editor offers it`, readParam(z, pbr) === 9 && !view(pbr, z, ctx).readOnly ? [] : ['differs']);
    writeParam(z, pbs, 0); exchange(voice.sendParam(pbs, 0, z, ctx), { quiet: 30_000 });
  }

  // the system setup: every setting as the editor sends it (receive block 19h 4Dh, master tuning 04h 40h, the rest whole)
  const readSys = () => { const r = ask(t, sys.request(ctx), sys.match); return r ? sys.decode(r) : null; };
  {
    const s0 = readSys();
    ok('system: the answer to "LM  8952S " is the editor\'s Init (the TX802\'s Init system DBAD with UTIL6 tables)', s0 ? diffs(sys.init(), s0) : ['no answer']);
    const bad = [];
    let d = Uint8Array.from(s0);
    let n = 0;
    for (const p of sys.params) {
      if (p.offset === 1) continue; // the device number: below
      const tables = p.offset >= 13;
      if (tables && ![13, 14, 76, 134, 135, 200, 262].includes(p.offset)) continue; // the tables go whole below
      const vals = p.options ? [p.options.at(-1)[0], p.options[0][0]] : [p.max, p.min ?? 0, readParam(s0, p)];
      for (const v of vals) {
        writeParam(d, p, v);
        exchange(sys.sendParam(p, v, d, ctx), { quiet: 100_000 });
        n++;
        const got = readSys();
        const dd = got ? diffs(d, got) : ['no answer'];
        if (dd.length) { bad.push(`${p.label}=${v}: ${dd.slice(0, 3).join(' ')}`); d = got ? Uint8Array.from(got) : d; }
      }
    }
    ok(`system: every setting sent as the editor sends it (${n} changes: 19h 4Dh, 04h 40h, the rest whole), the answer equal`, bad);
    const x = sys.init();
    for (const p of sys.params) if (p.offset >= 13) writeParam(x, p, p.options[(p.offset * 7) % p.options.length][0]);
    exchange(sys.sendAll.build(x, ctx), { quiet: 400_000 });
    ok('system: both tables (control numbers, performance select numbers) changed and sent whole, the answer equal', diffs(x, readSys()));
    ok('system: the answer equals RAM 565Dh', diffs(readSys(), u.ram(0x565d, 263)));
    exchange(sys.sendAll.build(sys.init(), ctx), { quiet: 400_000 });
    ok('system: the initial setup sent whole, the answer equal', diffs(sys.init(), readSys()));
  }

  // the 64 internal voices: Store into each block (the receive block switched for I33-I64 and back), Get both, every
  // voice played (through the performance) and read back against the editor's Edit of the slot
  if (bank) {
    const f2 = `${ROOT}re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-b.bin`;
    const banks = [Uint8Array.from(bank), existsSync(f2) ? new Uint8Array(readFileSync(f2)) : Uint8Array.from(bank)];
    ctx.data.system = readSys(); ctx.loaded.add('system');
    const stored = [];
    for (const b of [0, 1]) {
      ctx.data[bankKey(b)] = Uint8Array.from(banks[b]); ctx.loaded.add(bankKey(b));
      delete ctx.data[amemKey(b)];
      const mine = voice.init(); mine[134] = 4 + b; voice.setName(mine, `STORE I${b ? 39 : '05'}`);
      for (const p of voice.params) if (p.aced !== undefined && !p.readOnly) { const v = nextValue(p, mine, 1 + b * 4); if (v !== null) writeParam(mine, p, v); }
      exchange(voice.slots.store(b, b ? 6 : 4, ctx, mine), { quiet: 400_000 });
      stored.push({ vmem: Uint8Array.from(ctx.data[bankKey(b)]), amem: Uint8Array.from(ctx.data[amemKey(b)]) });
      ok(`internal voices: Store into ${b ? 'I39' : 'I05'} sends AMEM and VMEM${b ? ' with the receive block switched to 33-64 and back' : ''}: ${b ? '7000h' : '6000h'} equal to the editor copy (receive block ${u.mem[0x565f] ? '33-64' : '1-32'} after)`, diffs(stored[b].vmem, u.voiceRam.slice(b * 4096, b * 4096 + 4096)).concat(u.mem[0x565f] ? ['receive block left at 33-64'] : []));
    }
    for (const b of [0, 1]) {
      delete ctx.data[bankKey(b)]; ctx.loaded.delete(bankKey(b)); delete ctx.data[amemKey(b)];
      const names = [];
      await voice.slots.scanBank(api, b, (i, n) => { names[i] = n; });
      // the AMEM the TX802 sends: each voice's 26 bytes and nine zeros (A974)
      const mask = (a) => Uint8Array.from(a, (v, i) => (i % 35 < 26 ? v : 0));
      ok(`internal voices: Get ${b ? 'I33-I64 (receive block switched to 33-64 and back)' : 'I01-I32'}: VMEM equal, AMEM equal in the 26 bytes the TX802 keeps ("${names[b ? 6 : 4]}"; receive block ${u.mem[0x565f] ? '33-64' : '1-32'} after)`, diffs(stored[b].vmem, ctx.data[bankKey(b)] || []).concat(diffs(mask(stored[b].amem), ctx.data[amemKey(b)] || []), u.mem[0x565f] ? ['receive block left at 33-64'] : []));
    }
    const bad = [];
    for (const b of [0, 1]) {
      for (let i = 0; i < 32; i++) {
        await voice.slots.play(api, b, i);
        exchange([], { quiet: 100_000 });
        const want = await voice.slots.fetch({ ...api, g: { ...api.g, connected: false } }, b, i); // the editor's Edit, offline
        const got = readVoice();
        want[OPON] = got[OPON];
        const d = diffs(want, got, unusedAced);
        if (d.length) bad.push(`I${String(32 * b + i + 1).padStart(2, '0')}: ${d.slice(0, 4).join(' ')}`);
      }
    }
    ok(`internal voices: all 64 played by the editor (the voice of the group on its channel through the performance, 1Ah 10h), each read back equal to the editor's Edit of the slot (VMEM + AMEM; the DX7 Ams stays the VMEM's, I05 / I39 stored with another Ams in the AMEM)`, bad);
    // the preset banks (data ROM pages 12h / 13h) and the cartridge: Edit puts the voice into a TG and reads it
    const rom = readFileSync(`${ROOT}re/dx/fw/tx802/XB536.bin`);
    const badP = [];
    for (const [b, i] of [[3, 0], [3, 37], [4, 0], [4, 63]]) {
      const got = await voice.slots.fetch(api, b, i);
      const want = vmemToVced(rom.subarray(0x4000 + (b - 3) * 0x2000 + i * 128, 0x4000 + (b - 3) * 0x2000 + i * 128 + 128));
      const d = diffs(want.subarray(0, VCED_SIZE), got.subarray(0, VCED_SIZE));
      if (d.length) badP.push(`${'AB'[b - 3]}${i + 1}: ${d.slice(0, 4).join(' ')}`);
    }
    ok('preset voices A01, A38, B01, B64: Edit (the voice into the TG, then requests 5 and 0) equals the data ROM\'s voice (4000h / 6000h)', badP);
  } else ok('internal voices: factory bank re/dx/fw/dx7carts/yamaha_dx7_voicerom1_bank-a.bin not found', ['skipped']);

  // the performance: sent whole, every byte as a live edit (1Ah pp; links toggle a group start), renamed
  const readPerf = () => { const r = ask(t, perf.request(ctx), perf.match); return r ? perf.decode(r) : new Uint8Array(0); };
  {
    exchange(perf.sendAll.build(perf.init(), ctx), { quiet: 400_000 });
    ok('performance: Init perf sent whole ("LM  8952PE"), the answer equal', diffs(perf.init(), readPerf()));
    for (const step of [1, 2]) {
      const x = readPerf();
      let n = 0;
      for (const p of perf.params) {
        const q = view(p, x, ctx);
        if (q.hidden || q.readOnly) continue;
        const v = nextValue(q, x, step);
        if (v === null) continue;
        writeParam(x, p, v);
        exchange(perf.sendParam(p, v, x, ctx), { quiet: 60_000 });
        n++;
      }
      ok(`performance: every byte changed as a live edit (${n} parameter changes, step ${step}; links as the TX802 groups them), the answer equal`, diffs(x, readPerf()));
    }
    const x = readPerf();
    const named = perf.nameField.set(Uint8Array.from(x), 'EMULATOR CHECK 802');
    await api.send(perf.nameField.send(named, ctx, x));
    ok(`performance: the name box "${perf.name(readPerf())}" (parameter changes 60h-73h of the changed characters), the answer equal`, diffs(named, readPerf()));
    ok('performance: the answer equals RAM 3800h', diffs(readPerf(), u.ram(0x3800, 116)));
    // alternate assign (8B39): kept only for a TG that starts a group on the channel of the group before it
    const a = perf.init(); a.set([0, 1, 2, 3, 4, 5, 6, 7], 0); a.fill(1, 80, 88);
    exchange(perf.sendAll.build(a, ctx), { quiet: 400_000 });
    const a1 = readPerf();
    const ch3 = perf.params.find((q) => q.key === 't2_1');
    const want = Uint8Array.from(a1); writeParam(want, ch3, 5);
    exchange(perf.sendParam(ch3, 5, want, ctx), { quiet: 60_000 });
    const lk = perf.params.find((q) => q.key === 't5_0');
    writeParam(want, lk, 4);
    exchange(perf.sendParam(lk, 4, want, ctx), { quiet: 60_000 });
    const roAlt = perf.params.filter((q) => q.key.endsWith('_10') && view(q, want, ctx).readOnly).map((q) => q.group).join(' ');
    ok(`performance: alternate assign on for every TG, sent whole: the TX802 keeps TG2-8 (${Array.from(a1.subarray(80, 88)).join('')}); TG3 to channel 6 and TG6 joining TG5 clear TG3, TG4, TG6, TG7 as the editor does (read only there: ${roAlt})`, diffs(Uint8Array.from([0, 1, 1, 1, 1, 1, 1, 1]), a1.subarray(80, 88)).concat(diffs(want, readPerf())));
  }


  // the 64 performance memories: read in one message, Play / Edit / Store through the panel switches
  {
    const S = perf.slots;
    for (let m = 0; m < 64; m++) { const d = perf.init(); perf.setName(d, `MEMORY ${m + 1}`); d[32] = m; u.setRam(0x4066 + m * 84, TX.packPerf(d)); }
    const names = [];
    await S.scanBank(api, 0, (i, n) => { names[i] = n; });
    ok(`performance memories: Read names (one "LM  8952PM" message of 64 blocks): all 64 equal to RAM 4066h ("${names[0]}" .. "${names[63]}")`, diffs(u.ram(0x4066, 64 * 84), ctx.data[TX.PMEM_KEY] || []));
    const raw = exchange(dumpRequestHeader(0, TX._test.PM), { quiet: 400_000 }).find((m) => TX.parseTx802Pm(m));
    const lib = raw ? t.def.libraryItems([Uint8Array.from(raw)]) : [];
    ok(`performance memories: the Branch Library splits the TX802's answer into ${lib.length} performances`, lib.length === 64 && lib[9].name.trim() === 'MEMORY 10' ? [] : [`${lib.length} items`]);
    const badPlay = [];
    for (const i of [0, 4, 31, 63]) {
      exchange(S.recall(0, i, ctx), { quiet: 100_000 });
      const got = readPerf();
      if (u.mem[0x597d] !== i || diffs(TX.unpackPerf(u.ram(0x4066 + i * 84, 84)), got).length) badPlay.push(`INT${i + 1}: 597Dh ${u.mem[0x597d]}`);
    }
    ok('performance memories: Play of INT01, INT05, INT32, INT64 (PLAY, INT, two digits, ENTER as panel switches) selects the memory, the edit buffer equal to it', badPlay);
    const ed = await S.fetch(api, 0, 6);
    const off = await S.fetch({ ...api, g: { ...api.g, connected: false } }, 0, 6);
    ok('performance memories: Edit of INT07 (selected on the TX802 and read) and Edit without the TX802 (the 64 read) equal RAM', diffs(TX.unpackPerf(u.ram(0x4066 + 6 * 84, 84)), ed).concat(diffs(ed, off)));
    const mine = perf.init(); perf.setName(mine, 'STORED BY EDITOR'); mine[33] = 77; mine[8 + 2] = 5;
    exchange(S.store(0, 11, ctx, mine), { quiet: 400_000 });
    ok(`performance memories: Store into INT12 (the performance sent, then PLAY, STORE, INT, 1, 2, ENTER, YES, YES): RAM memory 12 equal ("${screen().slice(-24)}")`, diffs(TX.packPerf(mine), u.ram(0x4066 + 11 * 84, 84)).concat(diffs(TX.packPerf(mine), (ctx.data[TX.PMEM_KEY] || []).subarray(11 * 84, 12 * 84))));
    // internal memory protect does not stop a performance store from the panel: STORE shows "Memory protected!", but
    // YES, YES store it (BCA0 and C822 check only the cartridge's protect)
    exchange([TX.KEY.SYSTEM, TX.KEY.MENU8, TX.KEY.YES, TX.KEY.PLAY].map((k) => TX.panelKey(0, k)), { quiet: 100_000 });
    const mine2 = Uint8Array.from(mine); perf.setName(mine2, 'STORED WITH PROTECT');
    exchange(S.store(0, 12, ctx, mine2), { quiet: 400_000 });
    ok(`performance memories: with memory protect on (565Ch = ${u.mem[0x565c]}), Store into INT13 still stores ("${screen().slice(-18)}" is shown first)`, diffs(TX.packPerf(mine2), u.ram(0x4066 + 12 * 84, 84)));
    await run(sys, 'Memory protect off');
    exchange(TX.selectPerfKeys(0, 0, 0), { quiet: 100_000 });
  }

  // micro tuning (the TG being edited): every preset table and key the performance selects; key changes; whole; the two
  // internal tables
  const readMt = () => { const r = ask(t, mt.request(ctx), mt.match); return r ? mt.decode(r) : new Uint8Array(0); };
  {
    ctx.data.performance = readPerf(); ctx.loaded.add('performance');
    mt.target.set(0);
    const P = perf.params.find((p) => p.key === 't0_11');
    const pd = readPerf();
    const bad = [];
    let n2 = 0;
    for (let n = 0; n < 11; n++) {
      for (let k = 0; k < (n >= 1 && n <= 4 ? 12 : 1); k++) {
        const v = n * 16 + k;
        writeParam(pd, P, v);
        exchange(perf.sendParam(P, v, pd, ctx), { quiet: 60_000 });
        const ex = { form: { table: String(n), key: String(k) } };
        await run(mt, 'Preset', ex);
        const d = diffs(ex.got || [], readMt());
        if (d.length) bad.push(`${n + 1}/${k}: ${d.slice(0, 4).join(' ')}`);
        n2++;
      }
    }
    ok(`micro tuning: every preset table, at every key for tables 2-5 (${n2}), selected by the performance: the table the TX802 answers equals the editor's Preset (the TX802's own tables, data ROM 2000h / 2200h)`, bad);
    const x = readMt();
    for (let k = 0; k < 128; k++) {
      const p = mt.params[k];
      const v = (readParam(x, p) + 37 * (k + 1)) % (D2.MT_MAX + 1);
      writeParam(x, p, v);
      exchange(mt.sendParam(p, v, x, ctx), { quiet: 30_000 });
    }
    const ram4 = (a) => Uint8Array.from({ length: 256 }, (_, i) => { const s = u.cpu.rw(a + 2 * (i >> 1)); return i & 1 ? (s >> 2) & 0x7f : (s >> 9) & 0x7f; });
    ok('micro tuning: every key changed as a live edit (the TG selected first, then 18h 7Eh kk hh ll), the answer equal (TG1 table 3000h, kept x 4)', diffs(x, readMt()).concat(diffs(x, ram4(0x3000))));
    const w = TX.tx802MtPreset(6, 0);
    exchange(mt.sendAll.build(w, ctx), { quiet: 400_000 });
    ok('micro tuning: sent whole ("LM  MCRYE "), the answer equal', diffs(w, readMt()));
    for (const tb of [0, 1]) {
      const d = TX.tx802MtPreset(1 + tb, 3 + tb);
      await run(mt, `Send as internal table ${tb + 1}`, { data: d });
      const ex2 = {};
      await run(mt, `Get internal table ${tb + 1}`, ex2);
      ok(`micro tuning: Send as internal table ${tb + 1} ("LM  MCRYM" ${tb}) into ${(0x5764 + tb * 0x100).toString(16).toUpperCase()}h (as received), Get internal table ${tb + 1} equal`, diffs(d, u.ram(0x5764 + tb * 0x100, 256)).concat(diffs(d, ex2.got || [])));
    }
    // another TG: the page selects it by re-sending its receive channel (1Ah 08h + TG), then edits that TG's table
    const own = readPerf(); own.set([0, 1, 2, 3, 4, 5, 6, 7], 0);
    exchange(perf.sendAll.build(own, ctx), { quiet: 400_000 });
    ctx.data.performance = readPerf();
    const heads = mt.target.options(ctx).map(([, l]) => l).join(' ');
    mt.target.set(5);
    const y = await mt.fetch(api);
    const p = mt.params[60];
    writeParam(y, p, 0x1234);
    exchange(mt.sendParam(p, 0x1234, y, ctx), { quiet: 30_000 });
    ok(`micro tuning: the TG choice (TG6, every TG its own group: ${heads}): the change goes into TG6's table (3500h), TG being edited ${tgNow() + 1}`, diffs(y, ram4(0x3500)).concat(tgNow() === 5 ? [] : [`TG ${tgNow() + 1}`]));
    own.set([0, 1, 2, 3, 3, 3, 6, 7], 0);
    exchange(perf.sendAll.build(own, ctx), { quiet: 400_000 });
    ctx.data.performance = readPerf();
    const heads2 = mt.target.options(ctx).map(([, l]) => l).join(' ');
    const z = await mt.fetch(api);
    writeParam(z, p, 0x0bcd);
    exchange(mt.sendParam(p, 0x0bcd, z, ctx), { quiet: 30_000 });
    ok(`micro tuning: TG6 in TG4's group (the choice offers ${heads2}): the TX802 edits TG4's table (3300h), as the editor addresses it`, diffs(z, ram4(0x3300)).concat(tgNow() === 3 ? [] : [`TG ${tgNow() + 1}`]));

    mt.target.set(0);
  }

  // fractional scaling (the voice of the TG being edited): every value as a live edit (18h 7Fh), sent whole
  const readFks = () => { const r = ask(t, fks.request(ctx), fks.match); return r ? fks.decode(r) : new Uint8Array(0); };
  {
    fks.target.set(0);
    await fks.fetch(api); // selects TG1
    const v = readVoice();
    for (let op = 1; op <= 6; op++) { const p = voice.params.find((q) => q.key === `op${op}_scm`); writeParam(v, p, 1); exchange(voice.sendParam(p, 1, v, ctx), { quiet: 30_000 }); }
    for (const step of [1, 2]) {
      const x = readFks();
      for (const p of fks.params) {
        const val = nextValue(p, x, step * 37);
        writeParam(x, p, val);
        exchange(fks.sendParam(p, val, x, ctx), { quiet: 30_000 });
      }
      ok(`fractional scaling: every value changed as a live edit (${fks.params.length} changes, no operator select needed, step ${step}), the answer ("LM  FKSYE ") equal`, diffs(x, readFks()));
    }
    const x = fks.init();
    fks.params.forEach((p, i) => writeParam(x, p, p.min < 0 ? (i % 2 ? -50 : 99) : (i * 7) % 256));
    exchange(fks.sendAll.build(x, ctx), { quiet: 400_000 });
    ok(`fractional scaling: sent whole, the answer equal (TG${tgNow() + 1}'s voice at 20FEh)`, diffs(x, readFks()));
  }

  // device number off: no answer, no change; another channel ignored
  {
    const before = readVoice();
    u.mem[0x565e] = 0;
    const none = exchange(dumpRequest(0, 0), { quiet: 400_000 });
    exchange(paramChange(0, 6, 15, (before[VOICE_SIZE + 15] + 1) % 2));
    u.mem[0x565e] = 17;
    ok('device number off (565Eh = 0): a request is not answered and an ACED change is ignored', (none.length ? ['answered'] : []).concat(diffs(before, readVoice())));
    u.mem[0x565e] = 1;
    exchange(paramChange(3, 0, 134, (before[134] + 1) % 32));
    ok('device number 1 (565Eh): a parameter change on channel 4 is ignored', diffs(before, readVoice()));
    u.mem[0x565e] = 17;
  }
}


// the 4-operator models (check_dx4.mjs) take these helpers
const H = { ask, voiceSuite, emuApi, diffs, view, nextValue, readParam, writeParam };
const tx81z = (t) => tx81zPlan(t, H);
const dx11 = (t) => dx11Plan(t, H);
const dx21 = (t) => dx21Plan(t, H);
const dx100 = (t) => dx100Plan(t, H);

const PLANS = { dx7: ['yamaha-dx7', dx7], tx7: ['yamaha-tx7', tx7], dx9: ['yamaha-dx9', dx9], dx5: ['yamaha-dx5', dx5], tf1: ['yamaha-tx816', tf1], dx7ii: ['yamaha-dx7ii', dx7ii], dx7s: ['yamaha-dx7s', dx7s], tx802: ['yamaha-tx802', tx802], tx81z: ['yamaha-tx81z', tx81z], dx11: ['yamaha-dx11', dx11], dx21: ['yamaha-dx21', dx21], dx100: ['yamaha-dx100', dx100] };

export async function check(model, { log = () => {} } = {}) {
  const [id, plan] = PLANS[model];
  const def = (await import(pathToFileURL(`${ROOT}js/devices/defs/${id}.js`).href)).default;
  const t = harness(model, def, log);
  await plan(t);
  return t.report;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const models = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PLANS);
  let fails = 0;
  for (const m of models) {
    console.log(`== ${m}`);
    const r = await check(m, { log: (l) => console.log(l) });
    fails += r.filter((l) => l.startsWith('FAIL')).length;
  }
  console.log(fails ? `${fails} checks failed` : 'all checks passed');
  process.exit(fails ? 1 : 0);
}
