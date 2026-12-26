// The R-8M editor against the unit's own operating system (OS 1.04) run in tools/roland/r8/machine.mjs: the editor's
// reads and messages go to the unit at MIDI speed with the editor's own pauses, the unit's display is read on its own
// pages, NOTE#/JUMP gives the address the unit itself uses for the value shown, and what the unit holds is read back.
// Skipped without the image in re/roland/r8 or without the board in tools/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as D from '../js/devices/defs/roland-r8m-data.js';
import def from '../js/devices/defs/roland-r8m.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

const BOARD = new URL('../tools/roland/r8/machine.mjs', import.meta.url), IMAGE = new URL('../re/roland/r8/r8m.bin', import.meta.url);
const SKIP = { skip: !(existsSync(BOARD) && existsSync(IMAGE)) && 're/roland/r8 or tools/roland/r8 is missing' };
const { upTo } = D;
// the panel (key matrix rows and bits, from the key scan of the operating system): CURSOR, VALUE (△ is ENTER), EDIT/EXIT, NOTE#/JUMP
const KEY = { R: [0, 3], L: [0, 4], JUMP: [0, 5], INC: [1, 3], DEC: [1, 4], EXIT: [1, 5] };
const list = (out) => (!out || !out.length ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const squash = (t) => String(t).replace(/\s/g, '');
const hx = (a) => Array.from(a, (v) => v.toString(16).padStart(2, '0')).join(' ');
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const same = (a, b, msg) => { const bad = []; for (let i = 0; i < Math.max(a.length, b.length) && bad.length < 8; i++) if (a[i] !== b[i]) bad.push(`[${i}] ${a[i]} / ${b[i]}`); assert.ok(a.length === b.length && !bad.length, `${msg}: ${a.length} / ${b.length} values; ${bad.join(', ')}`); };
const obj = (k) => def.objects.find((o) => o.key === k);
const byKey = (o, k) => o.params.find((p) => p.key === k);
const view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };

let snap = null;
/** A unit after a cold start, on its PLAY page, with the editor connected to it through a queue in real time. */
async function bench({ deviceId = 15 } = {}) {
  seed = 7; // every test has the same values, alone or in the whole file
  const { R8 } = await import(BOARD.href);
  if (!snap) { const u = new R8('r8m'); u.boot(1000); u.run(3000); for (let i = 0; i < 6 && !/PLAY/.test(u.screen()[0]); i++) u.press(1, 3, 60, 1500); snap = { u, S: u.save() }; }
  const { u } = snap;
  u.load(snap.S);
  const objectData = {}, loadedKeys = new Set(), toasts = [];
  let at = u.out.length;
  const heard = () => { const out = []; let c = null, end = at; for (let i = at; i < u.out.length; i++) { const v = u.out[i]; if (v >= 0xf8) { if (!c) end = i + 1; continue; } if (v === 0xf0) c = []; c?.push(v); if (v === 0xf7 && c) { out.push(Uint8Array.from(c)); c = null; end = i + 1; } } at = end; return out; };
  const b = {
    u, toasts, objectData, full: false,
    key(...names) { for (const k of names) u.press(...KEY[k], 60, 300); return b; },
    /** The display with everything a blinking item shows: "line 1|line 2". */
    scr(n = 8) {
      const tok = (s) => s.match(/\{[0-9a-f]+\}|./g) ?? [], T = [];
      for (let i = 0; i < n; i++) { u.run(45); T.push(tok(u.screen().join('|'))); }
      let full = '';
      for (let i = 0; i < Math.max(...T.map((t) => t.length)); i++) full += T.map((t) => t[i] ?? ' ').find((c) => c !== ' ') ?? ' ';
      return full;
    },
    line: () => b.scr().split('|')[1].trim(),
    /** The EDIT menu, from anywhere. */
    home() { for (let i = 0; i < 8 && !/^PLAY /.test(b.scr()); i++) b.key('EXIT'); assert.match(b.scr(), /^PLAY /); b.key('EXIT'); return b; },
    /** Menu items by number from the EDIT menu (menus remember their place: the cursor goes left first). */
    goto(...path) { b.home(); for (const n of path) { b.key('L', 'L', 'L', 'L'); for (let i = 0; i < n; i++) b.key('R'); b.key('INC'); } return b.scr(); },
    /** A page of the Feel patch in the temporary area (FEEL asks which to edit: the one that plays is not loaded again). */
    feelPage(n) { b.goto(2); if (/Select for EDIT/.test(b.scr())) { if (/Feel:OFF/.test(b.scr())) b.key('R'); b.key('INC'); } b.key('L', 'L', 'L', 'L'); for (let i = 0; i < n; i++) b.key('R'); b.key('INC'); return b.scr(); },
    /** NOTE#/JUMP twice: the unit sends the value its display shows (the note mode is as before). { addr, data } */
    jump() { heard(); b.key('JUMP', 'JUMP'); const x = heard().map((q) => D.parse(q)).find(Boolean); return x ? { addr: x.addr, data: x.data } : null; },
    /** On the page shown: CURSOR until the unit's own message for the item has this address. */
    seek(addr) {
      for (let i = 0; i < 24; i++) b.key('L');
      for (let i = 0; i < 40; i++) { const x = b.jump(); if (x && hx(x.addr) === hx(addr)) return x; b.key('R'); }
      assert.fail(`no item with address ${hx(addr)} on the page: ${b.scr()}`);
      return null;
    },
    /** NOTE# mode: CURSOR steps the note, the section, the controller, the set or the program: n steps from the first. */
    part(n) { b.key('JUMP'); let s = ''; for (let i = 0; i < 130; i++) { const t = b.scr(4); if (t === s) break; s = t; b.key('L'); } for (let i = 0; i < n; i++) b.key('R'); b.key('JUMP'); heard(); return b.scr(); },
    /** Sends messages as the app does: at MIDI speed, each followed by the pause the definition asks for. */
    send(out) { for (const q of list(out)) { const bytes = Array.from(q); u.send(bytes); while (u.rx.length) { u.run(1); b.look(); } for (let t = def.gapAfter(bytes, g.ctx) || 0; t > 0; t--) { u.run(1); b.look(); } } heard(); },
    look() { if (/Buffer/i.test(u.screen().join('|'))) b.full = true; },
    /** The test's own request: the answers as { addr, lin, data }. */
    ask(bytes) { heard(); const got = u.midi(Array.from(bytes), 150).map((q) => D.parse(Uint8Array.from(q))).filter(Boolean); at = u.out.length; return got; },
    /** What the unit holds at the individual addresses of an object. */
    held(k) {
      const blocks = D.blocksOf(k), first = blocks[0], last = blocks.at(-1), from = D.linear([first.a[0], first.a[1], 0]), d = new Uint8Array(D.SIZE[k]);
      for (const x of b.ask(D.rq1(g.deviceId, [first.a[0], first.a[1], 0], D.linear([last.a[0], last.a[1], 0]) + last.size - from))) {
        // the unit joins the two program tables of the Setup in one message
        let lin = x.lin, data = x.data;
        while (data.length) { const pl = D.placeOf(D.size3(lin)); assert.ok(pl?.key === k, `an answer at ${hx(D.size3(lin))}`); d.set(data.slice(0, pl.left), pl.at); lin += 128 - (lin & 127); data = data.slice(pl.left); }
      }
      return d;
    },
    /** The nibbles of a bulk area in the unit. */
    area: (kind, n = 0) => Uint8Array.from(b.ask(D.bulkRequest(g.deviceId, kind, n)).flatMap((x) => x.data)),
    protect(on) { b.goto(0, 0); if (/= ON/.test(b.scr()) !== on) b.key(on ? 'INC' : 'DEC'); assert.match(b.scr(), on ? /Mem Protect = ON/ : /Mem Protect =OFF/); b.home().key('EXIT'); },
  };
  const g = b.g = {
    objectData, loadedKeys, deviceId,
    get ctx() { return { deviceId: this.deviceId, channel: 0, data: objectData, loaded: loadedKeys }; },
    setObjectData(k, d) { objectData[k] = Uint8Array.from(d); loadedKeys.add(k); }, emit() {}, setBusy() {},
    client: {
      async request(bytes, o) {
        heard();
        u.send(Array.from(bytes));
        const got = [];
        let idle = 0;
        while (idle < (got.length ? o.quiet ?? o.timeout : o.timeout)) {
          u.run(5); idle += 5;
          for (const raw of heard()) { if (!o.collect({ raw }, raw)) continue; got.push({ raw }); idle = 0; if (o.complete?.(got)) return { messages: got, complete: true }; }
        }
        if (!got.length) throw new Error(`No reply from the R-8M within ${o.timeout} ms`);
        return { messages: got, partial: true };
      },
    },
  };
  b.api = { g, get ctx() { return g.ctx; }, send: (out) => b.send(out), toast: (t) => toasts.push(t) };
  b.ctx = () => g.ctx;
  return b;
}
/** The page and the place of a parameter on the unit: the display then shows it. Returns the unit's own message for it. */
function show(b, k, p) {
  const [a0, a1, a2] = D.addressOf(k, p.offset);
  if (a0 === 1 && a1 === 0) b.goto(1, 1, 0);
  else if (a0 === 1 && a1 <= D.CTRLS) { b.goto(1, 1, 3); b.part(a1 - 1); } else if (a0 === 1) { b.goto(1, 1, 1); b.part(a1 - D.FIRST_NOTE); } else if (a0 === 2) { b.goto(1, 2, a2 < 6 ? 0 : a2 < 12 ? 1 : 2); b.part(a1); } else if (a0 === 3) { b.feelPage(a2 < 3 ? 0 : a2 < 0x29 ? 1 : 2); b.part(a1); } else if (a0 === 4 && a1 < 2) { b.goto(0, 2); b.part(a2); return b.seek([4, a1, a2]); } else b.goto(0, a2 < 6 ? 1 : 3);
  return b.seek([a0, a1, a2]);
}
/** What the display says for a parameter, in the editor's words (compared without spaces). */
function shown(b, p) {
  const s = b.scr(), [head, text] = s.split('|'), val = text.includes('=') ? text.slice(text.indexOf('=') + 1) : text, key = p.key.split('.').pop();
  if (key === 'media') return text.split('-')[0];
  if (key === 'inst') return text.slice(text.indexOf('-') + 1);
  if (key === 'decay1') return val.split(':')[0];
  if (key === 'decay2') return val.split(':')[1];
  if (key === 'patch') return /P:(\S+)/.exec(text)[1];
  if (key === 'feel') return /F:(\S+)/.exec(text)[1];
  if (p.key === 'stack') return val.trim().split(/\s+/)[0];
  if (p.key === 'units') return /(\d):\d/.exec(val)[1];
  if (p.key === 'unit') return /\d:(\d)/.exec(val)[1];
  if (/^ofs/.test(key)) return /Ofs=\s*(-?\s*\d+)/.exec(head)[1];
  return val;
}
/** Writes v as the page does, sends it as the page does, and returns the editor's text for it. */
function change(b, o, d, p, v) {
  writeShown(d, p, v, b.ctx());
  assert.equal(readParam(d, p), v, `${p.key} takes ${v}`);
  b.send(o.sendParam(p, v, d, b.ctx()));
  return formatParam(view(p, d, b.ctx()), v);
}
const agrees = (b, p, text, what) => { const a = squash(shown(b, p)), e = squash(text).replace(/\(.*\)$/, ''); assert.ok(p.key.endsWith('.inst') ? a.startsWith(e) || e.startsWith(a.replace(/:\?+$/, '')) : a === e, `${what}: the display shows "${a}", the editor "${e}" (${b.scr()})`); };
/** Some values of a parameter: both ends and two others. */
const some = (p, d, ctx) => { const v = values(view(p, d, ctx)); return [...new Set([v[0], v.at(-1), v[rnd(v.length)], v[rnd(v.length)]])]; };
/** For each parameter: the editor's message changes the value the unit shows, and the unit's own message for it has the editor's address and bytes. */
function proveParams(b, o, d, keys) {
  let count = 0;
  for (const k of keys) {
    const p = byKey(o, k);
    assert.ok(p, `a parameter ${k}`);
    if (view(p, d, b.ctx()).hidden) continue;
    show(b, o.key, p);
    for (const v of some(p, d, b.ctx())) {
      const text = change(b, o, d, p, v);
      b.u.run(350); // "Receiving SysEx." leaves the display
      agrees(b, p, text, `${o.key} ${p.group} ${p.label} = ${v}`);
      const x = b.jump();
      assert.equal(hx(x.addr), hx(D.addressOf(o.key, p.offset)), `${p.key}: the unit's own address`);
      same(x.data.slice(0, p.len), Array.from(d.subarray(p.offset, p.offset + p.len)), `${p.key} = ${v}: the unit's own bytes`);
      count++;
    }
  }
  return count;
}

test('R-8M: it answers with SysEx at ON, on its Control Ch, and the editor finds the device ID', SKIP, async () => {
  const b = await bench({ deviceId: 9 });
  await def._test.find(b.api);
  assert.equal(b.g.deviceId, 15, 'Control Ch 16: device ID 15');
  assert.match(b.toasts[0], /Control Ch 16/);
  // Control Ch 15 on the panel, as the Connect page says where
  b.goto(0, 1); b.key('DEC'); assert.match(b.scr(), /Control Ch {2}= 15/); b.home().key('EXIT');
  def._test.stateOf(b.g).found = false;
  await def._test.find(b.api);
  assert.equal(b.g.deviceId, 14);
  const setup = await obj('setup').fetch(b.api);
  assert.equal(formatParam(byKey(obj('setup'), 'controlCh'), readParam(setup, byKey(obj('setup'), 'controlCh'))), '15', 'the Setup page shows the Control Ch');
  // SysEx at OFF: nothing
  b.goto(0, 1); b.key('R', 'R'); assert.match(b.scr(), /SysEx {7}= ON/); b.key('DEC'); assert.match(b.scr(), /SysEx {7}=OFF/); b.home().key('EXIT');
  def._test.stateOf(b.g).found = false;
  await assert.rejects(def._test.find(b.api), /does not answer. Set SysEx to ON/);
});

test('R-8M patch: every kind of value shows on the unit as in the editor, at the unit\'s own address', { ...SKIP, timeout: 600000 }, async () => {
  const b = await bench(), o = obj('patch'), d = await o.fetch(b.api);
  same(d, b.held('patch'), 'the patch read by the bulk area is the patch at the individual addresses');
  // the unit hides the second decay and Nuance for an instrument without NUANCE, and for a ROM card that is not there:
  // after Media and Inst are proven, the note and PFM1 get an internal instrument that has both
  const sound = D.SOUND_KEYS.slice(2), note = `n${D.FIRST_NOTE + 1}`;
  const internal = (pre, i) => { change(b, o, d, byKey(o, `${pre}.media`), 1); change(b, o, d, byKey(o, `${pre}.inst`), i); };
  let n = proveParams(b, o, d, ['rx', 'volume', 'bend', 'layer', 'c0.media', 'c0.inst', 'c0.prm', 'c4.prm', 'c5.prm', 'c8.media', 'c8.inst', 'c8.prm', `${note}.media`, `${note}.inst`]);
  internal(note, 13);
  change(b, o, d, byKey(o, 'layer'), 0);
  n += proveParams(b, o, d, [...sound.map((k) => `${note}.${k}`), `n${D.FIRST_NOTE + 14}.media`, `n${D.FIRST_NOTE + 14}.level`, 'p0.rx', 'p0.volume', 'p0.low', 'p0.high', 'p0.bend', 'p0.mod', 'p0.refer', 'p0.kfPitch', 'p0.kfDecay', 'p0.kfNuance', 'p0.kfPan', 'p0.media', 'p0.inst']);
  internal('p0', 0);
  n += proveParams(b, o, d, [...sound.filter((k) => k !== 'level').map((k) => `p0.${k}`), 'p3.rx', 'p3.kfDecay', 'p3.media', 'p3.out']);
  assert.ok(n > 150, `${n} values compared`);
  same(b.held('patch'), d, 'after all changes the unit holds the editor\'s patch');
  same(b.area('patchTemp'), D.packPatch(d), 'and its bulk area is the editor\'s packing of it');
  assert.equal(b.full, false, 'no "MIDI Buffer Full"');
});

test('R-8M patch: the last note, a ROM card instrument, and the items the unit hides', { ...SKIP, timeout: 300000 }, async () => {
  const b = await bench(), o = obj('patch'), d = await o.fetch(b.api), last = D.FIRST_NOTE + D.NOTES - 1;
  const n = proveParams(b, o, d, [`n${last}.media`, `n${last}.inst`, `n${last}.pitch`, `n${last}.noteOff`]);
  assert.ok(n >= 10);
  // an instrument without NUANCE: the unit shows one Decay and no Nuance, and so does the editor
  change(b, o, d, byKey(o, 'p0.media'), 1); change(b, o, d, byKey(o, 'p0.inst'), 49);
  b.goto(1, 2, 2); b.u.run(300); b.key(...Array(12).fill('L'));
  const items = []; for (let i = 0; i < 9; i++) { items.push(b.line()); b.key('R'); }
  assert.match(items.join(' / '), /^I-50:COWBEL1 \/ I-50:COWBEL1 \/ Pitch[^/]+\/ Decay[^/]+:--- \/ Out Asgn[^/]+\/ Asgn Type[^/]+\/ Velo Curve[^/]+\/ Note Off Rx/, 'one Decay, no Nuance');
  for (const k of ['p0.decay2', 'p0.nuance']) assert.equal(view(byKey(o, k), d, b.ctx()).hidden, true, `${k} is hidden`);
  for (const i of upTo(D.INSTS.length)) { d[D.pfmAt(0) + 13] = i; assert.equal(!view(byKey(o, 'p0.nuance'), d).hidden, D.NUANCE.has(i)); }
  // Media at **: the unit shows one item for Media and Inst, one Decay and no Nuance, and so does the editor
  change(b, o, d, byKey(o, 'p0.media'), 0);
  b.goto(1, 2, 2); b.u.run(300); b.key(...Array(12).fill('L'));
  const none = []; for (let i = 0; i < 4; i++) { none.push(b.line()); b.key('R'); }
  assert.match(none.join(' / '), /^\*\*-\*\*:\*{7} \/ Pitch[^/]+\/ Decay[^/]+:--- \/ Out Asgn/, 'Media **: no Inst item');
  for (const k of ['p0.inst', 'p0.decay2', 'p0.nuance']) assert.equal(view(byKey(o, k), d, b.ctx()).hidden, true, `${k} is hidden with Media at **`);
  change(b, o, d, byKey(o, 'c0.media'), 0); assert.equal(view(byKey(o, 'c0.inst'), d, b.ctx()).hidden, true);
  b.goto(1, 1, 3); b.u.run(300); b.key(...Array(6).fill('L'));
  assert.equal(b.line(), '**-**:*******'); b.key('R'); assert.match(b.line(), /^Ctrl Prm/, 'a controller with Media at ** has no Inst item');
  change(b, o, d, byKey(o, 'p0.media'), 1); b.goto(1, 2, 2); b.u.run(300);
  // every internal instrument: the unit's name for it, and whether it has a second decay
  b.seek([2, 0, 0x0d]);
  for (const i of upTo(D.INSTS.length)) {
    change(b, o, d, byKey(o, 'p0.inst'), i); b.u.run(250);
    assert.equal(squash(b.line()), squash(`I-${D.instText(1, i)}`), `instrument ${i}`);
  }
  // Layer at ON: the unit shows notes 77 to 108 as the second layer of notes 29 to 60, and so does the editor
  change(b, o, d, byKey(o, 'layer'), 1); change(b, o, d, byKey(o, 'n29.media'), 1); change(b, o, d, byKey(o, 'n77.media'), 1);
  b.goto(1, 1, 1); b.part(8);
  const title = (n) => o.kit.maps(d)[0].kit.notes.find((x) => x.note === n);
  assert.equal(b.scr().split('|')[0].trim(), title(29).title); assert.equal(hx(b.jump().addr.slice(0, 2)), '01 1d');
  b.part(9);
  assert.equal(b.scr().split('|')[0].trim(), title(77).title, 'LAYER29-2 is note 77'); assert.equal(hx(b.jump().addr.slice(0, 2)), '01 4d');
  assert.match(title(77).label, /^LAYER29-2 I-01/); assert.equal(title(77).title, 'LAYER29(F 1)-2');
  change(b, o, d, byKey(o, 'layer'), 0);
  show(b, 'patch', byKey(o, 'p0.inst'));
  for (const i of [0, 21, 35, 38, 66, 67]) { change(b, o, d, byKey(o, 'p0.inst'), i); b.u.run(250); b.key('R', 'R'); assert.equal(/:---$/.test(b.line()), !D.NUANCE.has(i), `NUANCE of instrument ${i}: ${b.line()}`); b.key('L', 'L'); }
});

test('R-8M: the name goes by the bulk area, because the individual address refuses $ % L N P (OS 1.04)', { ...SKIP, timeout: 120000 }, async () => {
  const b = await bench(), o = obj('patch'), f = o.nameField;
  let d = await o.fetch(b.api);
  assert.equal(f.get(d), 'Standard');
  assert.match(b.scr(), /^PLAY <Standard>/);
  // the unit's fault, with the test's own message
  b.send(D.dt1(15, [0, 0, 0], Array.from('PLAN L$%', (c) => c.charCodeAt(0)))); b.u.run(300);
  assert.equal(D.getName(b.held('patch')), 'StAn ard', 'the individual address keeps the old character for P L N $ %');
  // every character of the editor's name box, 8 at a time
  for (let i = 0; i < D.NAME_CHARS.length; i += 8) {
    const name = D.NAME_CHARS.slice(i, i + 8).padEnd(8, 'N');
    d = f.set(d, name);
    b.send(f.send(d, b.ctx())); b.u.run(300);
    assert.equal(f.get(d), name.replace(/\s+$/, ''));
    assert.equal(/^PLAY <(.{8})>/.exec(b.u.screen()[0] + '|')?.[1] ?? b.u.screen()[0], name, 'the PLAY page shows the name');
    assert.equal(D.getName(b.held('patch')), name.replace(/\s+$/, ''));
  }
  // the characters of the unit's NAME page are the editor's
  b.send(f.send(f.set(d, ' AAAAAAA'), b.ctx())); b.goto(1, 0);
  let chars = ''; for (let i = 0; i < 100; i++) { const c = /<(.)/.exec(b.scr(4))[1]; if (chars.endsWith(c)) break; chars += c; b.key('INC'); }
  assert.equal(chars, D.NAME_CHARS, 'the VALUE buttons give these characters');
});

test('R-8M Feel patch: every value shows on the unit as in the editor; the offsets go by the bulk area', { ...SKIP, timeout: 600000 }, async () => {
  const b = await bench(), o = obj('feel');
  b.feelPage(0); // FEEL, Feel I-01: it is in the temporary area now
  const d = await o.fetch(b.api);
  same(d, b.held('feel'), 'the Feel patch read by the bulk area is the one at the individual addresses');
  same(b.area('feel', 0), D.packFeel(d), 'it is Feel patch I-01 of the memory');
  let n = proveParams(b, o, d, ['f0.media', 'f0.inst', 'f0.prm', 'f0.regular', 'f0.rDepth', 'f7.media', 'f7.inst', 'f7.prm', 'f7.rDepth']);
  change(b, o, d, byKey(o, 'f0.regular'), 2);
  n += proveParams(b, o, d, ['f0.refer', 'f0.sens']);
  change(b, o, d, byKey(o, 'f0.regular'), 1);
  n += proveParams(b, o, d, ['f0.type', 'f0.step', 'f0.gDepth']);
  // the offsets: one item of 16 steps; CURSOR moves along the steps
  change(b, o, d, byKey(o, 'f0.type'), 16);
  show(b, 'feel', byKey(o, 'f0.ofs0'));
  const want = [-1, -28, -29, -99, 99, 0, 1, -5, 50, -50, 28, -27, 7, -7, 98, -98];
  want.forEach((v, k) => change(b, o, d, byKey(o, `f0.ofs${k}`), v));
  b.u.run(350);
  want.forEach((v, k) => { agrees(b, byKey(o, `f0.ofs${k}`), String(v), `offset of step ${k + 1}`); b.key('R'); });
  const x = b.jump();
  assert.equal(hx(x.addr), '03 00 07');
  same(x.data, Array.from(d.subarray(7, 39)), 'the unit\'s own bytes of the 16 offsets are the editor\'s');
  // the unit's fault, with the test's own messages: its own bytes for -5 are refused at the individual address
  b.send(D.dt1(15, [3, 0, 7], [0x7b, 0x7f])); b.u.run(300);
  assert.equal(b.held('feel')[7], 0x7f, 'an offset of -5 at the individual address changes nothing (the -1 stays)');
  b.send(D.dt1(15, [3, 0, 7], [0x63, 0x7f])); b.u.run(300);
  assert.equal(b.held('feel')[7], 0x63, '-29 is taken');
  d[7] = 0x63;
  assert.ok(n > 50, `${n} values compared`);
  same(b.held('feel'), d, 'after all changes the unit holds the editor\'s Feel patch');
  same(b.area('feelTemp'), D.packFeel(d), 'and its bulk area is the editor\'s packing of it');
});

test('R-8M Setup: switches, stack and program table show on the unit as in the editor', { ...SKIP, timeout: 600000 }, async () => {
  const b = await bench(), o = obj('setup'), d = await o.fetch(b.api);
  same(d.subarray(0, D.SU.info), b.held('setup').subarray(0, D.SU.info), 'the Setup read by the bulk area is the one at the individual addresses');
  assert.deepEqual(Array.from(d.subarray(D.SU.info)), [15, 1, 1], 'Control Ch 16, SysEx ON, Mem Protect ON after a cold start');
  change(b, o, d, byKey(o, 'stack'), 1);
  const n = proveParams(b, o, d, ['sw0', 'sw1', 'sw2', 'sw3', 'sw4', 'sw5', 'stack', 'units', 'pgm0.patch', 'pgm0.feel', 'pgm5.patch', 'pgm127.patch', 'pgm127.feel']);
  change(b, o, d, byKey(o, 'units'), 8);
  proveParams(b, o, d, ['unit']);
  assert.ok(n > 30, `${n} values compared`);
  same(b.held('setup').subarray(0, D.SU.info), d.subarray(0, D.SU.info), 'after all changes the unit holds the editor\'s Setup');
  // Mem Protect, set on the panel, shows on the Setup page; the values the unit only reports send nothing
  b.protect(false);
  const d2 = await o.fetch(b.api);
  assert.equal(d2[D.SU.info + 2], 0, 'Mem Protect OFF is read');
  for (const k of ['controlCh', 'sysex', 'protect']) { assert.equal(byKey(o, k).readOnly, true); assert.deepEqual(list(o.sendParam(byKey(o, k), 0, d2, b.ctx())), []); }
  // the whole Setup: three messages at the individual addresses
  const mine = D.init('setup'); upTo(128).forEach((i) => { mine[i] = rnd(65); mine[128 + i] = rnd(34); }); mine.set([0, 1, 0, 1, 0, 1, 1, 4, 2], D.SU.sw);
  const msgs = list(o.sendAll.build(mine, b.ctx()));
  assert.equal(msgs.length, 3);
  b.send(msgs);
  same(b.held('setup').subarray(0, D.SU.info), mine.subarray(0, D.SU.info), 'the whole Setup is taken');
  const back = await o.fetch(b.api);
  same(back.subarray(0, D.SU.info), mine.subarray(0, D.SU.info), 'and read back');
  same(D.packSetup(back), b.area('setup'), 'the Setup packs as the unit packs it');
});

/** A patch of the editor with values at random in every range. */
function randomData(o, k, ctx) {
  const d = D.init(k);
  for (const p of o.params) { if (p.readOnly) continue; const v = values(view(p, d, ctx)); writeShown(d, p, v[rnd(v.length)], ctx); }
  return D.clean(k, d);
}

test('R-8M: the 32 patches and 16 Feel patches of the memory read as the unit holds them; Play copies one to the temporary area', { ...SKIP, timeout: 600000 }, async () => {
  const b = await bench(), o = obj('patch'), fo = obj('feel');
  const names = [];
  for (const i of upTo(D.PATCHES)) {
    const d = await o.slots.fetch(b.api, 'I', i);
    same(D.packPatch(d), b.area('patch', i), `patch ${o.slots.slotLabel('I', i)} packs as the unit holds it`);
    same(D.clean('patch', d), d, 'its values are in the editor\'s ranges');
    assert.equal(await o.slots.fetchName(b.api, 'I', i), o.slots.name(d));
    names.push(o.slots.name(d));
    if (i % 8 === 3) {
      await o.slots.play(b.api, 'I', i); b.u.run(300);
      same(b.held('patch'), d, `Play: ${o.slots.slotLabel('I', i)} is in the temporary area`);
      assert.ok(b.u.screen()[0].includes(`<${names[i].padEnd(8)}>`), `the PLAY page shows its name: ${b.u.screen()[0]}`);
    }
  }
  assert.ok(new Set(names).size > 24 && names.every((t) => t.length > 0), 'the patches have names');
  for (const i of upTo(D.FEELS)) {
    const d = await fo.slots.fetch(b.api, 'I', i);
    same(D.packFeel(d), b.area('feel', i), `Feel patch ${fo.slots.slotLabel('I', i)}`);
    same(D.clean('feel', d), d, 'its values are in the editor\'s ranges');
  }
  await fo.slots.play(b.api, 'I', 5); b.u.run(300);
  same(b.held('feel'), await fo.slots.fetch(b.api, 'I', 5), 'Play: Feel patch I-06 is in the temporary area');
});

test('R-8M: Send and Store; with Mem Protect at ON the unit stores nothing, and the editor sees it', { ...SKIP, timeout: 600000 }, async () => {
  const b = await bench();
  for (const k of ['patch', 'feel']) {
    const o = obj(k), mine = randomData(o, k, b.ctx()), old = b.area(k, 2);
    assert.equal(o.sendAll.memory, false);
    b.send(o.sendAll.build(mine, b.ctx())); b.u.run(300);
    same(b.held(k), mine, `Send: the unit plays the editor's ${k}`);
    same(await o.fetch(b.api), mine, 'and it reads back');
    same(b.area(k, 2), old, 'the memory is as before');
    // Store with Mem Protect at ON (as after a cold start)
    assert.match(o.slots.storeQuestion('I', 2, b.ctx()), /Mem Protect must be OFF/);
    b.send(o.slots.store('I', 2, b.ctx(), mine)); b.u.run(300);
    same(b.area(k, 2), old, 'Mem Protect ON: nothing is stored');
    assert.equal(await o.slots.stored(b.api, 'I', 2, mine), false, 'the editor sees that it was not stored');
  }
  b.protect(false);
  await obj('setup').fetch(b.api);
  assert.doesNotMatch(obj('patch').slots.storeQuestion('I', 2, b.ctx()), /Mem Protect/, 'with the Setup read, the question knows that Mem Protect is OFF');
  for (const k of ['patch', 'feel']) {
    const o = obj(k), mine = randomData(o, k, b.ctx()), next = b.area(k, 3);
    b.send(o.slots.store('I', 2, b.ctx(), mine)); b.u.run(300);
    assert.equal(await o.slots.stored(b.api, 'I', 2, mine), true, `${k}: stored`);
    same(await o.slots.fetch(b.api, 'I', 2), mine, 'and read back from the memory');
    same(b.area(k, 3), next, 'the next place is as before');
  }
  assert.equal(b.full, false, 'no "MIDI Buffer Full"');
});

test('R-8M: complete dump, bank by bank; sent back it restores the memory, and the editor reads it back', { ...SKIP, timeout: 900000 }, async () => {
  const b = await bench(), got = [];
  for (const step of def.fullDump) {
    const mine = [];
    await b.g.client.request(step.bytes(b.ctx()), { collect: (_m, raw) => { if (!step.accept(raw)) return false; mine.push(raw); return true; }, complete: () => step.expect(mine), timeout: step.timeout, quiet: step.quiet });
    assert.ok(step.expect(mine), `${step.label} arrived whole (${mine.length} messages)`);
    assert.ok(step.entry, 'the step names its library entry');
    b.u.run(step.gap);
    got.push(...mine);
  }
  assert.equal(got.length, 6 + 2 + 6 * 32 + 2 * 16 + 3);
  const items = def.libraryItems(got);
  assert.deepEqual(items.map((x) => x.object), ['patch', 'feel', ...Array(32).fill('patch'), ...Array(16).fill('feel'), 'setup']);
  assert.equal(items[2].label, 'Patch I-01 Standard');
  for (const q of got) { assert.equal(def.recognise(q), true); assert.equal(def.skipOnSend(q, b.ctx()), null); }
  assert.match(def.describe(got[8]), /^R-8M Patch I-01, 256 values \(device 15\)/);
  // the unit changes: other patches, other Feel patches, another Setup
  b.protect(false);
  const before = { p: upTo(D.PATCHES).map((i) => b.area('patch', i)), f: upTo(D.FEELS).map((i) => b.area('feel', i)), s: b.area('setup') };
  for (const i of [0, 9, 31]) b.send(obj('patch').slots.store('I', i, b.ctx(), randomData(obj('patch'), 'patch', b.ctx())));
  for (const i of [0, 15]) b.send(obj('feel').slots.store('I', i, b.ctx(), randomData(obj('feel'), 'feel', b.ctx())));
  b.send(obj('setup').sendAll.build(D.init('setup'), b.ctx())); b.u.run(300);
  assert.notDeepEqual(b.area('patch', 31), before.p[31]);
  // the list goes back as the Branch Library sends it
  assert.match(def.sendQuestion(got), /This replaces 32 patches, 16 Feel patches, the Setup in the memory of the R-8M\. Mem Protect must be OFF/);
  b.g.deviceId = 15;
  b.send(got.flatMap((q) => def.rewriteOnSend(q, b.ctx())));
  b.u.run(300);
  upTo(D.PATCHES).forEach((i) => same(b.area('patch', i), before.p[i], `patch ${i + 1} is back`));
  upTo(D.FEELS).forEach((i) => same(b.area('feel', i), before.f[i], `Feel patch ${i + 1} is back`));
  // Mem Protect is OFF now: the Setup bulk area reports it, and takes no change of it
  assert.equal(before.s[0x207] & 2, 0); same(b.area('setup'), before.s, 'the Setup is back');
  assert.deepEqual(await def.afterSend(b.api, got), { checked: 48, lost: [], unread: [] });
  assert.equal(b.full, false, 'no "MIDI Buffer Full" at the editor\'s pauses');
  // with Mem Protect at ON the same list stores nothing: the editor says which were not stored
  b.send(obj('patch').slots.store('I', 4, b.ctx(), randomData(obj('patch'), 'patch', b.ctx())));
  b.protect(true);
  b.send(got.flatMap((q) => def.rewriteOnSend(q, b.ctx())));
  const res = await def.afterSend(b.api, got);
  assert.deepEqual(res.lost, ['Patch I-05']);
});

test('R-8M: the pause of the memory: 60 ms is safe, none is not', { ...SKIP, timeout: 300000 }, async () => {
  const b = await bench();
  b.protect(false);
  const o = obj('patch'), sets = upTo(4).map(() => randomData(o, 'patch', b.ctx()));
  const gaps = sets.flatMap((d, i) => list(o.slots.store('I', i, b.ctx(), d))).map((q) => def.gapAfter(q, b.ctx()));
  assert.deepEqual([...new Set(gaps)], [60]);
  assert.equal(def.gapAfter(D.dt1(15, [0x10, 0, 0], [1]), b.ctx()), 20);
  assert.equal(def.gapAfter(D.dt1(15, [1, 0, 0], [1]), b.ctx()), 10);
  assert.equal(def.gapAfter(D.rq1(15, [1, 0, 0], 4), b.ctx()), 0);
  // without a pause: "MIDI Buffer Full"
  for (const [i, d] of sets.entries()) for (const q of list(o.slots.store('I', i, b.ctx(), d))) { b.u.send(Array.from(q)); while (b.u.rx.length) { b.u.run(1); b.look(); } }
  b.u.run(1500); b.look();
  assert.equal(b.full, true, 'four patches into the memory without a pause: MIDI Buffer Full');
  b.full = false; b.u.run(1000);
  sets.forEach((d, i) => b.send(o.slots.store('I', i, b.ctx(), d)));
  b.u.run(300);
  for (const [i, d] of sets.entries()) same(b.area('patch', i), D.packPatch(d), `patch ${i + 1} stored at the editor's pause`);
  assert.equal(b.full, false);
  // single values need none: every note's level and pitch in one burst
  const cur = await o.fetch(b.api);
  for (const i of upTo(D.NOTES)) for (const [k, v] of [['level', i & 15], ['pitch', (i % 97) - 48]]) { const p = byKey(o, `n${D.FIRST_NOTE + i}.${k}`); writeShown(cur, p, v, b.ctx()); const q = Array.from(list(o.sendParam(p, v, cur, b.ctx()))[0]); b.u.send(q); }
  while (b.u.rx.length) b.u.run(1);
  b.u.run(500);
  same(b.held('patch'), cur, '176 single values back to back are all taken');
});

test('R-8M: what the unit sends on its own (JUMP, UTIL BULK) goes into the editor', { ...SKIP, timeout: 300000 }, async () => {
  const b = await bench(), o = obj('patch');
  let d = await o.fetch(b.api);
  // a change on the panel, then NOTE#/JUMP: the unit sends the value
  b.goto(1, 1, 0); b.key('R', 'DEC', 'DEC'); // Volume 125
  b.u.out.length = b.u.out.length; const x = b.jump();
  const raw = D.dt1(15, x.addr, x.data);
  assert.match(def.describe(raw), /^R-8M INST BASIC Volume/);
  d = o.receive(raw, d);
  assert.equal(readParam(d, byKey(o, 'volume')), 125);
  same(d, b.held('patch'), 'the page follows the panel');
  // UTIL, BULK, PATCH: the temporary area
  const dumpOf = (n) => { b.goto(3, 2); b.key('L', 'L', 'L', 'L'); for (let i = 0; i < n; i++) b.key('R'); b.key('INC', 'INC'); b.u.press(...KEY.INC, 60, 0); const got = []; for (let idle = 0, at = b.u.out.length; idle < 1500;) { b.u.run(20); if (b.u.out.length !== at) { at = b.u.out.length; idle = 0; } else idle += 20; } return got; };
  const before = b.u.out.length;
  dumpOf(1);
  const msgs = []; { let c = null; for (const v of b.u.out.slice(before)) { if (v >= 0xf8) continue; if (v === 0xf0) c = []; c?.push(v); if (v === 0xf7 && c) { msgs.push(Uint8Array.from(c)); c = null; } } }
  assert.equal(msgs.length, 6, 'UTIL, BULK, PATCH sends 6 messages');
  const items = def.libraryItems(msgs);
  assert.equal(items.length, 1); assert.equal(items[0].object, 'patch');
  same(items[0].data, d, 'the unit\'s own dump is the patch the editor holds');
  let mine = D.init('patch');
  for (const q of msgs) mine = o.receive(q, mine);
  same(mine, d, 'received message by message into an open page');
  const ctx = b.ctx(); ctx.data.patch = D.init('patch'); ctx.loaded.add('patch');
  for (const q of msgs) def.answer(q, ctx);
  same(ctx.data.patch, d, 'and into a page that is not open');
});

test('R-8M: the demo unit does what the operating system does', { ...SKIP, timeout: 300000 }, async () => {
  const b = await bench(), sim = def.simulate(), st = sim.state;
  b.protect(false);
  // the same content in both
  st.temp.patch = b.held('patch'); st.temp.feel = b.held('feel'); st.setup.set(b.held('setup').subarray(0, D.SU.info));
  upTo(D.PATCHES).forEach((i) => { st.patch[i] = D.unpackPatch(b.area('patch', i)); }); upTo(D.FEELS).forEach((i) => { st.feel[i] = D.unpackFeel(b.area('feel', i)); });
  const po = obj('patch'), fo = obj('feel'), so = obj('setup'), ctx = b.ctx();
  const rp = randomData(po, 'patch', ctx), rf = randomData(fo, 'feel', ctx);
  const writes = [
    ...list(po.sendAll.build(rp, ctx)), ...list(fo.sendAll.build(rf, ctx)),
    D.dt1(15, [0, 0, 0], Array.from('PLAN L$%', (c) => c.charCodeAt(0))), D.dt1(15, [3, 1, 7], [0x7b, 0x7f, 0x63, 0x7f, 5, 0]), D.dt1(15, [1, 0x20, 0], [1, 5, 3, 0, 40, 41, 9, 4, 11, 8, 2, 1]),
    D.dt1(15, [2, 1, 0], [3, 100, 10, 90, 5, 1, 60, 5, 0, 3, 6, 4, 1, 7, 2, 0, 30, 31, 5, 2, 0, 8, 3, 1]), D.dt1(15, [4, 2, 0], [0, 0, 0, 1, 0, 0, 1, 3, 2]), D.dt1(15, [4, 0, 0x7e], [5, 6]),
    ...list(po.slots.store('I', 7, ctx, rp)), ...list(fo.slots.store('I', 3, ctx, rf)), ...list(so.sendAll.build(D.init('setup'), ctx)),
  ];
  for (const q of writes) { b.send(q); assert.deepEqual(sim.handle(Uint8Array.from(q)), []); }
  b.u.run(300);
  const asks = [D.rq1(15, [0, 0, 0], D.linear([2, 3, 0x18])), D.rq1(15, [3, 0, 0], D.linear([0, 7, 0x2a])), D.rq1(15, [1, 0x20, 4], 3), D.bulkRequest(15, 'patchTemp'), D.bulkRequest(15, 'feelTemp'), D.bulkRequest(15, 'patch', 7), D.bulkRequest(15, 'patch', 6, 3), D.bulkRequest(15, 'feel', 3), D.bulkRequest(15, 'feel', 0, 16), D.bulkRequest(15, 'setup'), D.rq1(15, D.areaAddr('patch', 7), 16), D.rq1(15, [4, 2, 0], 9)];
  for (const q of asks) {
    const unit = b.ask(q).map((x) => `${hx(x.addr)}: ${hx(x.data)}`), demo = sim.handle(Uint8Array.from(q)).map((m) => D.parse(m)).map((x) => `${hx(x.addr)}: ${hx(x.data)}`);
    assert.ok(unit.length, `the unit answers ${hx(q.slice(5, 11))}`);
    const bad = unit.map((t, i) => (t === demo[i] ? null : `unit ${t} | demo ${demo[i]}`)).filter(Boolean);
    assert.ok(unit.length === demo.length && !bad.length, `the same answer to ${hx(q.slice(5, 11))}: ${unit.length} / ${demo.length} messages; ${bad.slice(0, 3).join(' ; ')}`);
  }
  // a Feel offset at its individual address, byte by byte (the fault of OS 1.04): the demo unit takes it as the unit does
  for (const [old, at, bytes] of [[-79, 7, [5, 0]], [49, 7, [0x7b, 0]], [-79, 7, [0x7b, 0]], [49, 7, [0x10, 0x7f]], [49, 7, [0x7b, 0x7f]], [0, 7, [0x7b, 0x7f]], [-20, 7, [5]], [-20, 8, [0]], [20, 8, [0x7f]], [-20, 7, [0x6c]], [50, 7, [0x63, 0x7f]], [-99, 7, [0x63, 0]], [-1, 7, [0x1d, 0x7f]], [30, 7, [0x7f, 0x7f, 0x7f, 0x7f]]]) {
    const set = [D.dt1(15, D.size3(D.linear(D.areaAddr('feelTemp')) + 2 * 44 + 8), [old & 15, (old >> 4) & 15]), D.dt1(15, [3, 2, at], bytes)];
    for (const q of set) { b.send(q); sim.handle(Uint8Array.from(q)); }
    b.u.run(200);
    const q = D.rq1(15, [3, 2, 7], 4);
    assert.deepEqual(sim.handle(q).map((m) => hx(D.parse(m).data)), b.ask(q).map((x) => hx(x.data)), `offset ${old}, then ${hx(bytes)} at 03 02 ${at}`);
  }
  // Mem Protect and SysEx
  st.protect = true; b.protect(true);
  for (const q of list(po.slots.store('I', 9, ctx, D.init('patch')))) { b.send(q); sim.handle(Uint8Array.from(q)); }
  assert.deepEqual(sim.handle(D.bulkRequest(15, 'patch', 9)).map((m) => hx(D.parse(m).data)), b.ask(D.bulkRequest(15, 'patch', 9)).map((x) => hx(x.data)), 'Mem Protect ON: both keep the patch');
  assert.deepEqual(sim.handle(D.rq1(14, [0, 0, 0], 8)), [], 'another device ID: no answer');
  assert.equal(b.ask(D.rq1(14, [0, 0, 0], 8)).length, 0);
});

test('whole messages with a wrong header: no answer, nothing changed', SKIP, async () => {
  const b = await bench(), dev = b.g.deviceId, o = obj('patch'), p = byKey(o, 'volume'), d = o.init(); writeShown(d, p, 7, b.ctx()); const write = list(o.sendParam(p, 7, d, b.ctx())), addr = D.parse(Uint8Array.from(write[0])).addr;
  const ask = D.rq1(dev, addr, 1), now = () => b.ask(ask).flatMap((x) => Array.from(x.data)), was = now(); assert.equal(write.length, 1); assert.equal(was.length, 1);
  for (const [what, x] of wrongHeaders(ask, def.sysex.model, 1)) assert.deepEqual(b.ask(x), [], `a request with ${what}`);
  for (const [what, x] of wrongHeaders(write[0], def.sysex.model, 1)) { b.send(x); if (what !== 'a wrong checksum') assert.deepEqual(now(), was, `a write with ${what}`); }
  assert.deepEqual(now(), [7], 'its OS takes a write without a look at the sum'); // (requests need a right one)
  b.send(b.g && Array.from(D.dt1 ? D.dt1(dev, addr, [9]) : write[0])); assert.notDeepEqual(now(), was);
});
