// The R-8 and R-8 MkII editors against the units' own operating systems (R-8 2.02, MkII 1.0.3) run in
// tools/roland/r8/machine.mjs: the editor's reads and messages go to the unit at MIDI speed with the editor's own pauses,
// the unit's display is read on its own pages, and what the unit holds is read back. Skipped without the images in
// re/roland/r8 or without the board in tools/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as D from '../js/devices/defs/roland-r8-data.js';
import * as S from '../js/devices/defs/roland-r8-seq.js';
import r8 from '../js/devices/defs/roland-r8.js';
import mk2 from '../js/devices/defs/roland-r8mk2.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

const BOARD = new URL('../tools/roland/r8/machine.mjs', import.meta.url), IMAGES = new URL('../re/roland/r8/', import.meta.url);
const skipOf = (id) => ({ skip: !(existsSync(BOARD) && existsSync(new URL(`${id}.bin`, IMAGES))) && 're/roland/r8 or tools/roland/r8 is missing' });
const { upTo } = D;

// the panel: key matrix rows and bits (from the key scan of both operating systems), and the board's pad inputs
const KEY = {
  UTIL: [0, 4], START: [0, 5], SHIFT: [0, 3], ROLL: [0, 6], FLAM: [0, 7], LVL: [1, 3], SND: [1, 4], PFM: [1, 5], FEEL: [1, 6], TMP: [1, 7],
  CARD: [2, 3], SONG: [2, 4], PTN: [2, 5], MIDI: [2, 6], ASGN: [2, 7], N9: [3, 3], N5: [3, 4], N6: [3, 5], N7: [3, 6], N8: [3, 7], N4: [4, 3], N0: [4, 4], N1: [4, 5], N2: [4, 6], N3: [4, 7],
  'CUR>': [5, 3], BANK: [5, 4], MLT: [5, 5], PAGE: [5, 7], MAC: [6, 3], DEF: [6, 5], CAN: [6, 6], FUNC: [6, 7], 'PAR>': [7, 3], EXIT: [7, 4], ENTR: [7, 5], 'PAR<': [7, 6], SEL: [7, 7],
};
// PAD BANK: one key on the R-8. The MkII has a key for the next pad bank, and its key at the R-8's place is the pattern bank.
const keyOf = (m, k) => (k === 'PBANK' ? [5, 4] : k === 'BANK' && m.key === 'mk2' ? [6, 6] : KEY[k] ?? KEY[`N${k}`]);
const PAD_INPUT = [4, 15, 14, 13, 8, 11, 10, 9, 12, 7, 6, 5, 16, 3, 2, 1]; // the pad number each input of the board is
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = (out) => (!out || !out.length ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const squash = (t) => String(t).replace(/[\s*]/g, '');
let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** Two byte lists are equal; the message names the first places that differ. */
const same = (a, b, msg) => { const bad = []; for (let i = 0; i < Math.max(a.length, b.length) && bad.length < 8; i++) if (a[i] !== b[i]) bad.push(`[${i}] ${a[i]} / ${b[i]}`); assert.ok(a.length === b.length && !bad.length, `${msg}: ${a.length} / ${b.length} bytes, ${bad.join(', ')}`); };

const snaps = new Map();
/** A unit after a cold start (it initialises itself), with the editor connected to it through a queue in real time. */
async function bench(def, { excl = true, deviceId = 9 } = {}) {
  const { R8 } = await import(BOARD.href), { m } = def._test, id = m.key;
  if (!snaps.has(id)) { const u = new R8(id); u.boot(1000); u.run(20000); snaps.set(id, { u, S: u.save() }); }
  const { u, S: snap } = snaps.get(id);
  u.load(snap);
  const objectData = {}, loadedKeys = new Set(), toasts = [];
  let at = 0, last = Date.now(); // u.out read so far; when the editor last heard the unit
  const heard = () => { const out = []; let c = null, end = at; for (let i = at; i < u.out.length; i++) { const v = u.out[i]; if (v >= 0xf8) { if (!c) end = i + 1; continue; } if (v === 0xf0) c = []; c?.push(v); if (v === 0xf7 && c) { out.push(Uint8Array.from(c)); c = null; end = i + 1; } else if (!c) end = i + 1; } at = end; return out; };
  /** The time the editor let pass since the unit's last message passes in the unit too. */
  const catchUp = () => { const now = Date.now(); u.run(Math.min(2000, now - last)); last = now; };
  const b = {
    def, m, u, toasts, objectData, sent: [],
    key(...names) { for (const k of names) { const [r, bit] = keyOf(m, k); u.press(r, bit, 40, 60); } return b; },
    pad(n) { const i = PAD_INPUT.indexOf(n); u.pads[i] = 0x20; u.run(12); u.pads[i] = 0xff; u.run(60); return b; },
    /** SHIFT held, a pad hit: the functions printed under the pads. */
    shiftPad(n) { u.keys[0] |= 8; u.run(60); b.pad(n); u.keys[0] &= ~8; u.run(80); return b; },
    /** The display, with a blinking value seen. */
    scr: () => u.settled(6).join('|'),
    /**
     * The display of a page, from wherever the unit is: PTN gives the pattern mode's menu, the mode key gives that
     * mode's menu or the page it showed last (EXIT then gives the menu), the number opens the page. More keys follow.
     */
    page(mode, digit, ...more) {
      let s = '';
      for (let i = 0; i < 5 && !/PLAY +\{b2\}STEP/.test(s); i++) { if (i) u.run(400); b.key(i % 2 ? 'EXIT' : 'PTN'); s = b.scr(); }
      assert.match(s, /PLAY +\{b2\}STEP/, 'the pattern mode menu');
      if (mode !== 'PTN') { b.key(mode); if (digit !== undefined && !b.scr().startsWith('{b1}')) b.key('EXIT'); }
      if (digit !== undefined) b.key(digit);
      b.key(...more);
      return b.scr();
    },
    /** Presses a key until the display shows `re`: the display, or '' when it never does. */
    find(re, key = 'SEL', most = 12) { let s = b.scr(); for (let i = 0; i < most && !re.test(s); i++) { b.key(key); s = b.scr(); } return re.test(s) ? s : ''; },
    seek(re, key = 'SEL', most = 12) { const s = b.find(re, key, most); assert.ok(s, `the display shows ${re} after ${key}: ${b.scr()}`); return s; },
    /** A page, then SELECT until the display shows `re` (the unit remembers the item it showed last on a page). */
    item(names, re, key = 'SEL') { b.page(...names); return b.seek(re, key, 20); },
    /** PAD BANK and MULTI until the pages show this bank ('M': the MULTI pads). */
    bank(letter) { const multi = () => /<M(-\d\d|LT)>/.test(b.scr()); if (multi() !== (letter === 'M')) b.key('MLT'); if (letter !== 'M') b.seek(new RegExp(`<${letter}-`), 'BANK', 6); },
    /**
     * Sends messages as the app does: at MIDI speed, each followed by the pause the definition asks for. A change on a
     * page comes from a person: at least 150 ms after a read. (The units take nothing for some 80 ms after an answer.)
     * `own`: the definition sends by itself, and the time is the time it waited.
     */
    send(out, own = false) { catchUp(); if (b.read && !own) u.run(150); b.read = false; for (const q of list(out)) { const bytes = Array.from(q); b.sent.push(bytes); u.send(bytes); u.run(bytes.length * 0.32 + (def.gapAfter(bytes, g.ctx) || 0)); } last = Date.now(); heard(); },
    /** Runs the unit until it has sent nothing for `quiet` ms: its messages. */
    listen(quiet = 1000, most = 120000) { const out = []; for (let idle = 0, t = 0; idle < quiet && t < most; t += 20) { u.run(20); const got = heard(); if (got.length) { out.push(...got); idle = 0; } else idle += 20; } last = Date.now(); return out; },
    /** What the unit holds at a region's addresses, read with a request of the test's own. */
    region(r, off = 0, size = m.sizes[r] - off) { u.run(200); const got = u.midi(D.request(m, g.deviceId, D.regionAddr(r, off), size), 80).map((q) => D.parse(m, q)).filter((x) => x?.region === r); const d = new Uint8Array(size); for (const x of got) d.set(x.data.slice(0, size - (x.off - off)), x.off - off); at = u.out.length; last = Date.now(); return d; },
    /** The object's data as the unit holds it now. */
    held(key) { const l = D.LAYOUT(m)[key], d = new Uint8Array(l.size); for (const s of l.segs) d.set(b.region(s.region, s.off, s.size), s.at); return d; },
  };
  const g = b.g = {
    objectData, loadedKeys, deviceId, grooveState: {},
    get ctx() { return { deviceId: this.deviceId, channel: 0, data: objectData, loaded: loadedKeys }; },
    setObjectData(k, d) { objectData[k] = Uint8Array.from(d); loadedKeys.add(k); }, emit() {}, setBusy() {},
    client: {
      // the app's queue: the request goes out, answers are collected until they are complete, or nothing came for
      // `timeout` ms, or nothing more for `quiet` ms
      async request(bytes, o) {
        catchUp(); heard();
        b.read = true;
        u.send(Array.from(bytes));
        const got = [];
        let idle = 0;
        while (idle < (got.length ? o.quiet ?? o.timeout : o.timeout)) {
          u.run(5); idle += 5;
          for (const raw of heard()) { if (!o.collect({ raw }, raw)) continue; got.push({ raw }); idle = 0; if (o.complete?.(got)) { last = Date.now(); return { messages: got, complete: true }; } }
        }
        last = Date.now();
        if (!got.length) throw new Error(`No reply from the ${m.name} within ${o.timeout} ms`);
        return { messages: got, partial: true };
      },
    },
  };
  b.api = { g, get ctx() { return g.ctx; }, send: (out) => b.send(out, true), toast: (t) => toasts.push(t), get data() { return objectData.songs; } };
  b.ctx = () => g.ctx;
  // EXCLSV RX is set on the panel, as the Connect page says: MIDI, 4, SELECT until EXCLSV RX shows, +1/ON
  if (excl) { b.item(['MIDI', 4], /EXCLSV RX/); b.key('PAR>'); assert.match(b.scr(), /EXCLSV RX ?=\*ON\*/); }
  return b;
}
/** A complete dump, as the app records it: step by step, each until it is whole. */
async function dump(b) {
  const got = [];
  b.u.run(300); // a person starts it: the unit takes nothing for some 80 ms after its last answer
  for (const step of b.def.fullDump) {
    const mine = [];
    await b.g.client.request(step.bytes(b.ctx()), { collect: (_m, raw) => { if (step.accept && !step.accept(raw)) return false; mine.push(raw); return true; }, complete: () => step.expect(mine), timeout: step.timeout, quiet: step.quiet }).catch((err) => { throw new Error(`${step.label}: ${err.message} (display: ${b.scr()})`); });
    assert.ok(step.expect(mine), `${step.label} arrived whole (${mine.length} messages)`);
    b.u.run(step.gap);
    got.push(...mine);
  }
  return got;
}
/** A list of messages sent back as the Branch Library does: the definition's hooks in the page's order. */
async function sendBack(b, msgs) {
  const { def } = b, ctx = b.ctx(), left = [], go = [];
  const re = msgs.flatMap((raw) => { const r = def.rewriteOnSend(raw, ctx); return r ? list(r).map((q) => Uint8Array.from(q)) : [raw]; });
  for (const raw of re) { const why = def.skipOnSend(raw, ctx); if (why) left.push(why); else go.push(raw); }
  const out = def.tidySend(go, ctx), question = def.sendQuestion(out, ctx);
  b.send(out, true);
  return { left, question, sent: out.length, report: await def.afterSend(b.api, out) };
}
/** The data of a list of messages by address: regions, the song block, each pattern. */
function contents(m, msgs) {
  const regions = m.sizes.map((n) => new Uint8Array(n)), songs = S.songReader(), pats = S.patternReader(m);
  for (const q of msgs) { const x = D.parse(m, q); if (!x) continue; if (x.region < 9) regions[x.region].set(x.data.slice(0, m.sizes[x.region] - x.off), x.off); else if (x.region === 9) songs.add(x); else pats.add(x); }
  return { regions, songs: songs.whole() ? S.parseSongs(songs.bytes()) : null, patterns: pats.all() };
}
const objOf = (def, key) => def.objects.find((o) => o.key === key);
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
/** Another allowed value for a setting, as the page offers them for the data now. */
function other(p, d, ctx) { const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p; if (q.hidden || q.readOnly) return null; const v = values(q), cur = readParam(d, q), rest = v.filter((x) => x !== cur); return rest.length ? rest[rnd(rest.length)] : null; }
/** Changes a setting as the page does and sends what the editor sends for it. */
function change(b, o, d, p, v) { writeShown(d, p, v, b.ctx()); assert.equal(readParam(d, p), v, `${p.key} takes ${v}`); b.send(o.sendParam(p, readParam(d, p), d, b.ctx())); return formatParam(p.dynamic ? { ...p, ...p.dynamic(d, b.ctx()) } : p, readParam(d, p)); }
const byKey = (o, k) => { const p = o.params.find((x) => x.key === k); assert.ok(p, `setting ${k}`); return p; };
/** A number the display writes equals the editor's text for it (leading zeros and signs of zero aside). */
const sameValue = (shown, text) => (/^[+-]?\d+$/.test(squash(shown)) && /^[+-]?\d+$/.test(squash(text)) ? Number(squash(shown)) === Number(squash(text)) : squash(shown) === squash(text));
const field = (s, re, what) => { const x = s.match(re); assert.ok(x, `${what}: the display shows ${s}`); return x[1]; };
/** The editor's text for a setting now; null when the page hides it. */
const textOf = (b, o, d, k) => { const p = byKey(o, k), q = p.dynamic ? { ...p, ...p.dynamic(d, b.ctx()) } : p; return q.hidden ? null : formatParam(q, readParam(d, p)); };
/** Changes every setting the filter takes to another value; how many. */
function changeAll(b, o, d, take) { let n = 0; for (const p of o.params.filter(take)) { const v = other(p, d, b.ctx()); if (v !== null) { change(b, o, d, p, v); n++; } } return n; }
/** A display text without the display's own symbols. */
const plain = (s) => s.replace(/\{[0-9a-f]{1,2}\}/g, '');
const pad2 = (n) => String(n).padStart(2, '0');

for (const def of [r8, mk2]) {
  const { m } = def._test, NAME = m.name, skip = skipOf(m.key);
  const sounds = objOf(def, 'sounds'), pads = objOf(def, 'pads'), feel = objOf(def, 'feel'), midi = objOf(def, 'midi'), system = objOf(def, 'system'), patterns = objOf(def, 'patterns'), songs = objOf(def, 'songs');
  const fetch = async (b, o) => { const d = await o.fetch(b.api); b.g.setObjectData(o.key, d); return Uint8Array.from(d); };

  test(`${NAME}: what must be set on the unit, and the device ID search`, skip, async () => {
    const b = await bench(def, { excl: false });
    // EXCLSV RX at OFF: the unit answers nothing, and the editor says what to set
    b.item(['MIDI', 4], /EXCLSV RX/); b.key('PAR<');
    assert.match(b.scr(), /EXCLSV RX ?=\*OFF\*/);
    await assert.rejects(() => system.fetch(b.api), /does not answer\. Set EXCLSV RX to ON \(MIDI, 4 FUNCTION\) and stop the sequencer/);
    // the keys of the Connect page's line
    assert.equal(def.unitSetup[0].where, 'MIDI, 4, SELECT until EXCLSV RX shows, +1/ON');
    b.item(['MIDI', 4], /EXCLSV RX/); b.key('PAR>');
    assert.match(b.scr(), /EXCLSV RX ?=\*ON\*/);
    same(await fetch(b, system), b.held('system'), 'the System page is what the unit holds');
    assert.equal(b.g.deviceId, 9, 'after its own initialise the unit receives on channel 10: device ID 9');
    // the INST SECTION channel is the device ID: channel 7 on the panel, and the editor finds 6
    b.item(['MIDI', 2], /INST SECTION/); b.key('PAR<', 'PAR<', 'PAR<');
    assert.match(b.scr(), /INST SECTION = +0?7/);
    def._test.stateOf(b.g).found = false;
    await fetch(b, system);
    assert.equal(b.g.deviceId, 6);
    assert.match(b.toasts.at(-1), /receives on channel 7 \(INST SECTION\): device ID 6 set/);
    // while a pattern plays the unit takes no SysEx
    const playing = () => /\{7e\}\{7e\}PTN/.test(b.scr()); // the name of the next pattern shows while a pattern plays
    b.page('PTN', 1, 'START');
    assert.ok(playing());
    def._test.stateOf(b.g).found = false;
    await assert.rejects(() => system.fetch(b.api), /does not answer/);
    // the R-8 can show "Check sum error" for a request that came while it played, as the Connect page says: EXIT clears it
    if (/Check sum error/.test(b.scr())) { assert.match(def.unitSetup[1].more, /"Check sum error", press EXIT/); b.key('EXIT'); }
    if (playing()) b.key('START');
    b.page('PTN', 1);
    if (playing()) b.key('START');
    assert.ok(!playing());
    await fetch(b, system);
  });

  test(`${NAME}: every instrument setting, on the unit's SOUND EDIT, LEVEL and MIDI pages`, skip, async () => {
    const b = await bench(def), d = await fetch(b, sounds), pd = await fetch(b, pads);
    same(d, D.clean(m, 'sounds', b.held('sounds')), 'the page shows what the unit holds');
    const padInst = byKey(pads, 'instA0');
    // the first and last instrument of each group, with and without NUANCE; a copy and a card instrument
    const picks = [...new Set([0, 1, m.internal - 1, m.nuance.indexOf(true), m.nuance.indexOf(false), m.copyAt, m.copyAt + 25, m.cardAt, m.insts - 1, ...upTo(6).map(() => rnd(m.internal))])].filter((n) => n >= 0);
    let checked = 0;
    for (const n of picks) {
      // pad A-01 gets the instrument (the editor's Pads page), and a hit on it selects the instrument on the unit's pages
      change(b, pads, pd, padInst, n);
      const texts = {};
      for (const p of sounds.params.filter((x) => x.inst === n)) { const v = other(p, d, b.ctx()); if (v !== null) texts[p.label] = change(b, sounds, d, p, v); }
      b.page('SND', 1); b.pad(1);
      const page = (name) => b.item(['SND', 1], new RegExp(`\\$${name} *=`)), who = D.instLabel(m, n);
      assert.ok(sameValue(field(page('PITCH'), /PITCH ?=([+-]? ?\d+)/, 'PITCH'), texts.PITCH), `PITCH of ${who}: ${texts.PITCH}`);
      const dec = page('DECAY').match(/DECAY ?= ?(\d+):([\d-]+)/);
      assert.ok(dec && sameValue(dec[1], texts.DECAY), `DECAY of ${who} ${texts.DECAY}: ${page('DECAY')}`);
      // DECAY 2 and NUANCE: only on instruments with NUANCE; the unit writes dashes for the others
      const plain = /^-+$/.test(dec[2]);
      if (m.key === 'r8' && n < m.internal) assert.equal(plain, !m.nuance[n], `${who} ${m.nuance[n] ? 'has' : 'has no'} NUANCE: ${page('DECAY')}`);
      if (!plain && texts['DECAY 2']) { assert.ok(sameValue(dec[2], texts['DECAY 2']), `DECAY 2 of ${who} ${texts['DECAY 2']}: ${page('DECAY')}`); assert.ok(sameValue(field(page('NUANCE'), /NUANCE= ?([\d-]+)/, 'NUANCE'), texts.NUANCE), `NUANCE of ${who} ${texts.NUANCE}`); }
      assert.ok(sameValue(field(page('OUTPUT'), /OUTPUT=\*?([A-Z0-9 ]+?)\*?\s*$/, 'OUTPUT'), texts.OUTPUT), `OUTPUT of ${who} ${texts.OUTPUT}`);
      assert.ok(sameValue(field(page('ASSIGN'), /ASSIGN=\*?([A-Z0-9 ]+?)\*?\s*$/, 'ASSIGN'), texts.ASSIGN), `ASSIGN of ${who} ${texts.ASSIGN}`);
      assert.ok(sameValue(field(page('CURVE'), /CURVE ?= ?(\d+)/, 'CURVE'), texts.CURVE), `CURVE of ${who} ${texts.CURVE}`);
      assert.ok(sameValue(field(b.page('LVL'), /= ?(\d+)\s*$/, 'LEVEL'), texts.LEVEL), `LEVEL ${texts.LEVEL}`);
      assert.ok(sameValue(field(b.page('MIDI', 1), /= ?(\d+)\s*$/, 'TRANSMIT CHANNEL'), texts['TRANSMIT CHANNEL']), `TRANSMIT CHANNEL ${texts['TRANSMIT CHANNEL']}`);
      // the unit writes the note name in 3 characters: "C#3", "B 1", and "A#-" for octave -1
      const note = field(b.page('MIDI', 3), /= ?(OFF|\*OFF\*|\d+\([A-G][# ][\d-])/, 'NOTE NUMBER'), ours = squash(texts['NOTE NUMBER']);
      assert.equal(squash(note), /^\d/.test(ours) ? ours.replace(/^(\d+\([A-G]#?[\d-]).*$/, '$1') : ours, `NOTE NUMBER ${texts['NOTE NUMBER']}`);
      checked += Object.keys(texts).length;
    }
    // every value of OUTPUT, ASSIGN and CURVE, on the first instrument
    change(b, pads, pd, padInst, 0); b.page('SND', 1); b.pad(1);
    for (const [label, re] of [['OUTPUT', /OUTPUT=\*?([A-Z0-9 ]+?)\*?\s*$/], ['ASSIGN', /ASSIGN=\*?([A-Z0-9 ]+?)\*?\s*$/], ['CURVE', /CURVE ?= ?(\d+)/]]) {
      const p = sounds.params.find((x) => x.inst === 0 && x.label === label);
      for (const v of values(p)) { const text = change(b, sounds, d, p, v), s = b.item(['SND', 1], new RegExp(`\\$${label} *=`)); assert.ok(sameValue(field(s, re, label), text), `${label} ${text}: ${s}`); checked++; }
    }
    same(b.held('sounds'), d, 'after all changes the unit holds what the page shows');
    assert.ok(checked >= picks.length * 8 + 30, `${checked} settings`);
  });

  // an instrument as the editor's lists write it ("I40 CRSH_C1") against the unit's "40:CRSH_C1" or "(CRSH_C1)"; the
  // MkII in the emulator has no wave ROM and shows no names: its numbers are compared
  const sameInst = (shown, text, what) => {
    const x = plain(shown).match(/(\d\d):(.{7})/);
    if (x) assert.equal(x[1], text.slice(1, 3), `${what}: ${shown} / ${text}`);
    if (m.key === 'r8') assert.equal(squash(x ? x[2] : plain(shown)), squash(text.slice(4)), `${what}: ${shown} / ${text}`);
  };

  test(`${NAME}: every pad setting, on the unit's PERFORM EDIT, INST ASSIGN and DISPLAY ASSIGN pages`, skip, async () => {
    const b = await bench(def);
    await fetch(b, sounds);
    const d = await fetch(b, pads), T = (k) => textOf(b, pads, d, k);
    same(d, D.clean(m, 'pads', b.held('pads')), 'the page shows what the unit holds');
    let checked = 0;
    for (const [bank, pad] of [['A', 0], ['A', 15], ...[...'BCDE'].map((x) => [x, rnd(16)]), ['M', 0], ['M', 1 + rnd(15)]]) {
      const sfx = `${bank}${pad}`, who = `${bank}-${pad2(pad + 1)}`;
      checked += changeAll(b, pads, d, (p) => p.section === bank && p.pad === pad);
      b.page('PFM', 1); b.bank(bank); b.pad(pad + 1);
      assert.match(b.scr(), new RegExp(`PERFORM EDIT <${who}>`));
      assert.ok(sameValue(field(b.seek(/\$PITCH/), /PITCH ?=([+-]? ?\d+)/, 'PITCH'), T(`pitch${sfx}`)), `PITCH of ${who}: ${T(`pitch${sfx}`)} / ${b.scr()}`);
      assert.ok(sameValue(field(b.seek(/\$DECAY/), /DECAY ?=([+-]? ?\d+)/, 'DECAY'), T(`decay${sfx}`)), `DECAY of ${who}: ${T(`decay${sfx}`)} / ${b.scr()}`);
      assert.ok(sameValue(field(b.seek(/\$NUANCE/), /NUANCE ?=([+-]? ?\d+)/, 'NUANCE'), T(`nuance${sfx}`)), `NUANCE of ${who}: ${T(`nuance${sfx}`)} / ${b.scr()}`);
      assert.ok(sameValue(field(b.seek(/\$PAN/), /PAN +=\*?([A-Z0-9 ]+?)\*?\s*$/, 'PAN'), T(`pan${sfx}`)), `PAN of ${who}: ${T(`pan${sfx}`)} / ${b.scr()}`);
      if (bank === 'M') continue;
      b.page('ASGN', 1); b.bank(bank); b.pad(pad + 1);
      sameInst(field(b.scr(), new RegExp(`<${who}>=\\*?(.+?)\\*?\\s*$`), 'INST ASSIGN'), T(`inst${sfx}`), `INST of ${who}`);
    }
    // every value of PAN, on pad A-01
    for (const v of values(byKey(pads, 'panA0'))) {
      const text = change(b, pads, d, byKey(pads, 'panA0'), v);
      b.page('PFM', 1); b.bank('A'); b.pad(1);
      assert.ok(sameValue(field(b.seek(/\$PAN/), /PAN +=\*?([A-Z0-9 ]+?)\*?\s*$/, 'PAN'), text), `PAN ${text}: ${b.scr()}`);
      checked++;
    }
    // the MULTI instrument and the three more instruments of the display
    checked += changeAll(b, pads, d, (p) => p.key === 'multi' || p.key.startsWith('disp'));
    b.page('ASGN', 1); b.bank('M');
    sameInst(field(b.scr(), /<MLT> ?=\*?(.+?)\*?\s*$/, 'MULTI'), T('multi'), 'INST of MULTI');
    b.bank('A');
    for (const k of [2, 3, 4]) sameInst(field(b.item(['ASGN', 2], new RegExp(`\\$INST${k}=`)), /=\((.+?)\)/, `INST${k}`), T(`disp${k}`), `DISPLAY ASSIGN INST${k}`);
    same(b.held('pads'), d, 'after all changes the unit holds what the page shows');
    assert.ok(checked >= 8 * 4 + 6 + 4, `${checked} settings`);
  });

  test(`${NAME}: every Feel patch setting, on the unit's FEEL pages`, skip, async () => {
    const b = await bench(def);
    await fetch(b, sounds);
    const d = await fetch(b, feel);
    same(d, D.clean(m, 'feel', b.held('feel')), 'the page shows what the unit holds');
    const KINDS = [['VELO', 2, 'VELOCITY FEEL'], ['PITCH', 3, 'PITCH FEEL'], ['DECAY', 4, 'DECAY FEEL'], ['NUANCE', 5, 'NUANCE FEEL']];
    let checked = 0;
    for (const f of [0, 7, 1 + rnd(6)]) {
      const T = (k) => textOf(b, feel, d, `${k}_${f}`), tag = `<#${f}>`;
      checked += changeAll(b, feel, d, (p) => p.key.endsWith(`_${f}`));
      // FEEL 1: the patch, its groove and its 8 instruments
      assert.match(b.page('FEEL', 1, f), new RegExp(`PATCH= #${f}`));
      let s = b.seek(/GROOVE SELECT/, 'PAGE');
      assert.ok(s.includes(tag), s);
      const type = Number(T('type'));
      assert.equal(Number(field(s, /TYPE= ?(\d+)/, 'TYPE')), type, s);
      assert.equal(squash(field(s, /STEP=(1\/ ?\d+)/, 'STEP')), squash(T('step')), s);
      b.seek(/FEEL INST SELECT/, 'PAGE');
      for (const k of upTo(8)) sameInst(field(b.seek(new RegExp(`\\$INST${k + 1}=`)), /=\((.+?)\)/, `INST${k + 1}`), T(`inst${k}`), `Feel ${f} INST${k + 1}`);
      // FEEL 2 to 5: velocity, pitch, decay, nuance
      for (const [kind, digit, title] of KINDS) {
        s = b.page('FEEL', digit);
        assert.ok(s.startsWith(title) && s.includes(tag), s);
        assert.equal(field(s, /GRV=\*(ON|OFF)\*/, 'GRV'), T(`grv${kind}`), `${title} ${s}`);
        assert.equal(field(s, /RND=\*(ON|OFF)\*/, 'RND'), T(`rnd${kind}`), `${title} ${s}`);
        // the groove: 4 steps on the display, the cursor brings the next 4
        s = b.seek(/GROOVE\(/, 'PAGE');
        assert.equal(Number(field(s, /GROOVE\((\d)\)/, 'GROOVE')), type, s);
        const steps = [];
        for (let page = 0; page * 4 < type; page++) {
          if (page) { b.key('CUR>', 'CUR>', 'CUR>', 'CUR>'); s = b.seek(/\{b5\}/, 'CUR>', 4); }
          for (const x of s.matchAll(/\{b(\d)\}\s*([+-]?\s?\d+)/g)) steps[Number(x[1]) - 1] = x[2];
        }
        for (const k of upTo(type)) assert.ok(sameValue(steps[k] ?? '?', T(`g${kind}${k}`)), `${title} groove step ${k + 1}: ${steps[k]} / ${T(`g${kind}${k}`)}`);
        s = b.seek(/RANDOM </, 'PAGE');
        assert.equal(field(s, /PROB= ?(\d+)/, 'PROB'), T(`prob${kind}`), s);
        assert.equal(field(s, /DEPTH= ?(\d+)/, 'DEPTH'), T(`depth${kind}`), s);
        b.seek(/INST SWITCH/, 'PAGE');
        for (const k of upTo(8)) assert.equal(field(b.seek(new RegExp(`\\$${k + 1}:`)), /=\*(ON|OFF)\*/, 'INST SWITCH'), T(`sw${kind}${k}`), `${title} INST SWITCH ${k + 1}`);
      }
    }
    // every TYPE and STEP, on Feel patch 0
    for (const [k, re] of [['type_0', /TYPE= ?(\d+)/], ['step_0', /STEP=(1\/ ?\d+)/]]) for (const v of values(byKey(feel, k))) {
      const text = change(b, feel, d, byKey(feel, k), v);
      b.page('FEEL', 1, 0);
      assert.ok(sameValue(field(b.seek(/GROOVE SELECT/, 'PAGE'), re, k), text), `${k} ${text}: ${b.scr()}`);
      checked++;
    }
    same(b.held('feel'), d, 'after all changes the unit holds what the page shows');
    assert.ok(checked >= 3 * 60 + 15, `${checked} settings`);
  });

  test(`${NAME}: every MIDI setting, on the unit's MIDI pages`, skip, async () => {
    const b = await bench(def);
    await fetch(b, sounds);
    const d = await fetch(b, midi), T = (k) => textOf(b, midi, d, k);
    same(d, D.clean(m, 'midi', b.held('midi')), 'the page shows what the unit holds');
    const checked = changeAll(b, midi, d, () => true);
    for (const s of upTo(4)) assert.equal(squash(field(b.item(['MIDI', 2], new RegExp(`PFM SECTION ${s + 1}=`)), /= ?(OFF|\d+)\s*$/, 'RECEIVE CHANNEL')).replace(/^0/, ''), T(`rx${s}`), `PFM SECTION ${s + 1} RECEIVE CHANNEL`);
    ['CH MESSAGE', 'NOTE OFF', 'PANPOT', 'PGM CHANGE'].forEach((name, i) => assert.equal(field(b.item(['MIDI', 4], new RegExp(`\\$${name} *=`)), /=\*(ON|OFF)\*/, name), T(`fn${i}`), name));
    // EXCLSV RX is in the same byte and not in the message: the editor's write leaves it on
    assert.match(b.item(['MIDI', 4], /EXCLSV RX/), /=\*ON\*/);
    ['MODUL', 'CTRL-1', 'CTRL-2', 'CTRL-3', 'CTRL-4', 'CTRL-5', 'CTRL-6', 'CTRL-7', 'CTRL-8'].forEach((name, c) => {
      const s = b.item(['MIDI', 5], new RegExp(`\\$${name} `)), x = s.match(/\((.+?)\) *\*(\w+)\*/);
      assert.ok(x, s);
      assert.equal(x[2], T(`cParam${c}`), `CTRL CHANGE ${name}: ${s}`);
      sameInst(x[1], T(`cInst${c}`), `CTRL CHANGE ${name}`);
    });
    for (const s of upTo(4)) {
      b.page('MIDI', 6); b.seek(/<NOTE>/, 'PAGE'); b.seek(/\$INST/); b.key(s + 1);
      const title = new RegExp(`PFM SECT(ION)? ${s + 1}`), at = (re, key) => { const t = b.seek(re, key); assert.match(t, title); return t; };
      sameInst(field(at(/\$INST/), /=\((.+?)\)/, 'INST'), T(`pInst${s}`), `PFM SECTION ${s + 1} INST`);
      assert.equal(field(at(/\$PARAM/), /=\*(\w+)\*/, 'PARAM'), T(`pParam${s}`), `PFM SECTION ${s + 1} PARAM`);
      assert.equal(Number(field(at(/\$CENTER/), /= ?(\d+)\(/, 'CENTER')), Number(T(`pCenter${s}`).slice(0, 3)), `PFM SECTION ${s + 1} CENTER`);
      assert.ok(sameValue(field(at(/\$KYBD FL/), /= ?(\d+)/, 'KYBD FL'), T(`pKybd${s}`)), `PFM SECTION ${s + 1} KYBD FL ${T(`pKybd${s}`)}: ${b.scr()}`);
      at(/CTRL CHG/, 'PAGE');
      assert.equal(field(at(/\$CONTROL/), /=\*([\w-]+)\*/, 'CONTROL'), T(`pControl${s}`), `PFM SECTION ${s + 1} CONTROL`);
      assert.equal(field(at(/\$PARAM/), /=\*(\w+)\*/, 'CONTROL PARAM'), T(`pCParam${s}`), `PFM SECTION ${s + 1} CONTROL PARAM`);
    }
    // every value of the lists: the parameter of a controller (CTRL-5 to CTRL-8 have no PITCH), and PFM SECTION 1
    let values1 = 0;
    for (const [k, name] of [['cParam0', 'MODUL'], ['cParam5', 'CTRL-5']]) for (const v of values(byKey(midi, k))) {
      const text = change(b, midi, d, byKey(midi, k), v), s = b.item(['MIDI', 5], new RegExp(`\\$${name} `));
      assert.equal(field(s, /\) *\*(\w+)\*/, k), text, s);
      values1++;
    }
    for (const [k, page, item, re] of [['pParam0', /<NOTE>/, /\$PARAM/, /=\*(\w+)\*/], ['pControl0', /CTRL CHG/, /\$CONTROL/, /=\*([\w-]+)\*/], ['pCParam0', /CTRL CHG/, /\$PARAM/, /=\*(\w+)\*/]]) for (const v of values(byKey(midi, k))) {
      const text = change(b, midi, d, byKey(midi, k), v);
      b.page('MIDI', 6); b.seek(/<NOTE>/, 'PAGE'); b.seek(/\$INST/); b.key(1); b.seek(page, 'PAGE');
      assert.equal(field(b.seek(item), re, k), text, b.scr());
      values1++;
    }
    // a new PARAM sets KYBD FL as the panel does: 100 for PITCH, 1 for the others
    for (const [v, kybd] of [[1, '1'], [0, '100'], [3, '1']]) {
      change(b, midi, d, byKey(midi, 'pParam0'), v);
      assert.equal(T('pKybd0'), kybd);
      b.page('MIDI', 6); b.seek(/<NOTE>/, 'PAGE'); b.seek(/\$INST/); b.key(1);
      assert.equal(field(b.seek(/\$KYBD FL/), /= ?(\d+)/, 'KYBD FL'), kybd, b.scr());
    }
    same(b.held('midi'), d, 'after all changes the unit holds what the page shows');
    assert.ok(checked >= 45 && values1 >= 25, `${checked} settings, ${values1} values`);
  });

  test(`${NAME}: the system settings, on the unit's ROLL SET, METRONOME SET and SYNC MODE SELECT pages`, skip, async () => {
    const b = await bench(def), d = await fetch(b, system), T = (k) => textOf(b, system, d, k);
    same(d, D.clean(m, 'system', b.held('system')), 'the page shows what the unit holds');
    // SHIFT and a pad in pattern play: the functions printed under the pads. Every value of every setting.
    const pages = {
      roll: [8, null, /RESOLUTION= ?(\S.*?)\s*$/], mInt: [5, /\$INTVL/, /= ?(\S.*?)\s*$/], mMode: [5, /\$MODE/, /=\*(.+?)\*/], mLevel: [5, /\$LEVEL/, /= ?(\d+)/],
      mOut: [5, /\$OUTPUT/, /=\*(.+?)\*/], sync: [16, null, /SYNC MODE SELECT *\|\*(.+?)\*/],
    };
    let checked = 0;
    for (const [k, [pad, item, re]] of Object.entries(pages)) {
      const p = byKey(system, k), all = values(p);
      for (const v of [...all.slice(1), all[0]]) {
        const text = change(b, system, d, p, v);
        b.page('PTN', 1); b.shiftPad(pad);
        const s = item ? b.seek(item) : b.scr();
        assert.ok(sameValue(field(s, re, p.label), text), `${p.label} ${text}: ${s}`);
        checked++;
      }
    }
    same(b.held('system'), d, 'after all changes the unit holds what the page shows');
    assert.ok(checked >= 40, `${checked} values`);
  });

  // a pattern as the unit holds it, without the place of its first block (the unit's own)
  const rawOf = (raw) => ({ hdr: Array.from(raw.hdr).map((v, i) => (i === 8 ? 0 : v)), ev: Array.from(raw.ev) });
  /** The play page of a pattern: number, bars, name, time and Feel patch. */
  const playPage = (b, n) => {
    let s = b.page('PTN', 1);
    if (m.wide && /PTN\{c2\}/.test(s) !== n >= 100) b.key('PBANK');
    b.key(Math.floor((n % 100) / 10), n % 10);
    s = b.scr();
    const x = s.match(/^PTN(?:\{c([12])\})? ?(\d\d)-(\d\d)(?:\{[0-9a-f]+\}|.)<(.{8})>\|PLY T=(\d\d)\/ ?(\d+) FEEL=(\*|\d)/);
    assert.ok(x, `the play page of pattern ${n}: ${s}`);
    assert.equal(Number(x[2]) + (x[1] === '2' ? 100 : 0), n, s);
    return { bars: Number(x[3]), name: x[4].trimEnd(), beats: Number(x[5]), denom: Number(x[6]), feel: x[7] };
  };
  /** A pattern of `count` notes on the Pattern page: every field of a note in use. */
  const notesModel = (count, bars = 99) => {
    const P = def.groove.patterns, model = P.empty(), parts = model.parts;
    model.length = 384 * bars;
    model.events = upTo(count).map((i) => {
      const part = parts[i % parts.length], full = S.partsOf(m).find((x) => x.key === part.key);
      return { part: part.key, tick: Math.floor(i * (384 * bars - 4) / count), note: (7 * i) % full.count, vel: 1 + (i * 37) % 127, gate: 6, pitch: 10 * ((i * 53) % 961 - 480), decay: (i * 11) % 127 - 63, nuance: (i * 3) % 15 - 7, pan: i % 8, flam: i % 3 === 0 ? 1 : 0 };
    });
    return model;
  };

  test(`${NAME}: patterns through the Pattern page and Pattern settings, on the unit's PTN pages`, skip, async () => {
    const b = await bench(def), P = def.groove.patterns, st = def._test.stateOf(b.g), bank = P.banks[0][0];
    const forget = () => { st.patterns.clear(); st.whole = false; };
    const model = notesModel(40, 2), want = S.patternOf(m, model);
    assert.deepEqual(want.report, []);
    // the R-8 does not check its memory: the editor sends a pattern only when it knows what the unit holds
    if (!m.onePattern) {
      await assert.rejects(() => P.write(b.api, bank, 5, model), /Press Get first/);
      // and its answer to a request for one pattern is pattern 0: the editor never asks so
      b.u.run(200);
      const got = b.u.midi(S.patternRequest(m, 9, 5), 300).map((q) => D.parse(m, q)).filter(Boolean);
      assert.ok(got.length && got.every((x) => x.region === 10 && x.off < S.patternSpan(m)), `a request for pattern 5 gives pattern 0: ${got.length} messages, ${got.map((x) => `${x.region}:${x.off}`).join(' ')}`);
      b.listen(300);
    }
    const demo = await P.read(b.api, bank, 33);
    assert.equal(playPage(b, 33).name, demo.name);
    assert.ok(demo.events.length > 8, `${demo.events.length} notes in the unit's pattern 33`);
    assert.deepEqual(await P.write(b.api, bank, 5, model), []);
    // the unit holds the notes: read again from the start
    const kept = rawOf(st.patterns.get(5));
    forget();
    assert.deepEqual(rawOf(S.patternOf(m, await P.read(b.api, bank, 5)).raw), rawOf(want.raw), 'the pattern comes back as it went');
    assert.deepEqual(rawOf(st.patterns.get(5)), kept);
    assert.equal(playPage(b, 5).bars, 2);

    // Pattern settings: the name and every setting, on the play page and under the pads
    const d = await fetch(b, patterns), T = (k) => textOf(b, patterns, d, `${k}_5`), nf = patterns.nameField[5];
    assert.equal(nf.get(d), '--------');
    const named = nf.set(d, 'My Ptn 5');
    b.send(nf.send(named, b.ctx()));
    d.set(named);
    for (const k of ['denom', 'beats', 'bars', 'point', 'delay', 'intvl', 'ratio', 'feel']) { const p = byKey(patterns, `${k}_5`), v = other(p, d, b.ctx()); assert.notEqual(v, null, k); change(b, patterns, d, p, v); }
    const page = playPage(b, 5);
    assert.deepEqual([page.name, page.bars, page.beats, `/${page.denom}`, page.feel], [nf.get(d), Number(T('bars')), Number(T('beats')), T('denom'), T('feel')]);
    b.shiftPad(6);
    assert.match(b.scr(), /SWING SET <PTN(\{c1\}| )05>/);
    assert.ok(sameValue(field(b.seek(/\$DELAY/), /DELAY= ?(\d+)/, 'DELAY'), T('delay')), `DELAY ${T('delay')}: ${b.scr()}`);
    assert.equal(squash(field(b.seek(/\$POINT/), /POINT= ?(\S.*?)\s*$/, 'POINT')), squash(T('point')));
    playPage(b, 5); b.shiftPad(7);
    assert.match(b.scr(), /FLAM SET <PTN(\{c1\}| )05>/);
    assert.ok(sameValue(field(b.seek(/\$INTVL/), /INTVL= ?(\d+)/, 'INTVL'), T('intvl')), `INTVL ${T('intvl')}: ${b.scr()}`);
    assert.equal(squash(field(b.seek(/\$RATIO/), /RATIO=\*(.+?)\*/, 'RATIO')), squash(T('ratio')));
    // the notes that are inside the new length stayed, and the unit holds what the editor holds
    const mine = rawOf(st.patterns.get(5));
    assert.ok(mine.ev.length > 0 && mine.ev.length <= want.raw.ev.length);
    forget();
    await P.read(b.api, bank, 5);
    assert.deepEqual(rawOf(st.patterns.get(5)), mine, 'after the settings the unit holds the editor\'s pattern');
    assert.deepEqual(rawOf(S.patternOf(m, await P.read(b.api, bank, 33)).raw), rawOf(S.patternOf(m, demo).raw), 'the other patterns are as they were');
  });

  test(`${NAME}: the pattern memory: what fits is sent, what does not fit is not`, skip, async () => {
    const b = await bench(def), P = def.groove.patterns, st = def._test.stateOf(b.g), last = P.banks.at(-1)[0], base = (P.banks.length - 1) * 100;
    await fetch(b, patterns);
    assert.ok(st.whole);
    const max = S.maxEvents(m);
    let slot = 60, free = S.freeBlocks(m, st.patterns, base + slot);
    assert.ok(free > 20, `${free} of 160 blocks are free`);
    const sent = new Map(), put = async (events) => {
      const model = notesModel(events);
      await P.write(b.api, last, slot, model); sent.set(base + slot, rawOf(S.patternOf(m, model).raw)); slot++;
    };
    if (!m.onePattern) {
      // R-8: a pattern takes its bytes in blocks of 128, and the editor wants one block more than the full ones free.
      // The memory is filled to the last block.
      while (free > 63) { await put(max); free = S.freeBlocks(m, st.patterns, base + slot); }
      assert.ok(free > 0);
      // on its AVAILABLE MEMORY page the unit itself refuses a pattern that fills the last block to its end
      const left = b.page('UTIL', 3).match(/PTN= *(\d+)%/)[1];
      assert.equal(Number(left), Math.round(free * 100 / 160));
      b.send(S.patternMessages(m, 9, base + slot, S.patternOf(m, notesModel(free * 16)).raw));
      assert.match(b.page('UTIL', 3), new RegExp(`PTN= *${left}%`), 'the unit took nothing');
      // the editor never sends such a pattern: it wants one block more than the full ones
      await assert.rejects(() => P.write(b.api, last, slot, notesModel(free * 16)), new RegExp(`The pattern has ${free * 16} notes\\. The pattern memory has room for ${free * 16 - 1}\\.`));
      await put(free * 16 - 1);
      assert.equal(S.freeBlocks(m, st.patterns, base + slot), 0);
      await assert.rejects(() => P.write(b.api, last, slot, notesModel(1)), /The pattern has 1 notes\. The pattern memory has room for 0\./);
      assert.match(b.page('UTIL', 3), /PTN= +0%/);
    } else {
      // MkII: it wants one block more than the bytes fill, refuses a pattern that does not fit and keeps the old one
      while (free > 100) { await put(max); free = S.freeBlocks(m, st.patterns, base + slot); }
      await put((free - 5) * 16 + 1);
      free = S.freeBlocks(m, st.patterns, base + slot);
      assert.equal(free, 4);
      await put(8);
      slot--;
      const old = rawOf(st.patterns.get(base + slot));
      await assert.rejects(() => P.write(b.api, last, slot, notesModel(64)), /did not take the pattern: pattern memory B is full/);
      assert.deepEqual(rawOf(st.patterns.get(base + slot)), old, 'the editor keeps the pattern the unit kept');
      await put(63);
    }
    // the unit holds every pattern as sent, and the others as before
    const before = new Map([...st.patterns].map(([n, raw]) => [n, rawOf(raw)]));
    st.patterns.clear(); st.whole = false;
    await def._test.readAllPatterns(b.api);
    for (const [n, raw] of sent) assert.deepEqual(rawOf(st.patterns.get(n)), raw, `pattern ${S.patternCode(m, n)}`);
    for (const [n, raw] of before) assert.deepEqual(rawOf(st.patterns.get(n)), raw, `pattern ${S.patternCode(m, n)}`);
    assert.ok(sent.size >= 2);
  });

  test(`${NAME}: songs through the Song page and Song settings, on the unit's SONG pages`, skip, async () => {
    const b = await bench(def), G = def.groove.songs;
    /** The parts of a song as the SONG WRITE page lists them, the cursor key from part to part. */
    const partLines = (i, count) => {
      b.page('SONG', 1, i, 'EXIT', 2);
      const out = [];
      for (let k = 0; k < count; k++) { const s = b.scr(); assert.match(s, new RegExp(`^SONG ${i} .*\\|PART ${String(k + 1).padStart(3, '0')} `), s); out.push(s.split('|')[1].slice(9).trim()); b.key('CUR>'); }
      return out;
    };
    const lineOf = (k) => ({
      ptn: () => new RegExp(`^PTN${m.wide ? `\\{c${k.v < 100 ? 1 : 2}\\}` : ' '}${pad2(k.v % 100)}-\\d\\d$`), from: () => /^REP \{aa\}$/, rep: () => new RegExp(`^REP \\{ab\\} x${pad2(k.v)}$`),
      tempo: () => new RegExp(`^TEMPO ${k.v < 0 ? '-' : k.v > 0 ? '\\+' : ' '}${pad2(Math.abs(k.v))}$`), level: () => new RegExp(`^LEVEL ${k.v < 0 ? '-' : k.v > 0 ? '\\+' : ' '}${pad2(Math.abs(k.v))}$`), label: () => new RegExp(`^"${k.v.padEnd(8)}"$`),
    })[k.t]();
    const check = (i, song) => { const tokens = S.tokensOf(m, S.songParts(m, song)), lines = partLines(i, tokens.length); tokens.forEach((k, n) => assert.match(lines[n], lineOf(k), `SONG ${i} part ${n + 1}: ${JSON.stringify(k)}`)); return tokens.length; };
    // the unit's own first song, as the Song page reads it
    const first = await G.read(b.api, 0);
    assert.ok(first.steps.length > 3);
    let lines = check(0, first);
    // a song of the editor's: a repeat, TEMPO and LEVEL changes, a label, SONG CHAIN
    const song = { steps: [{ pattern: 5, repeats: 1, tempo: 0, level: 0 }, { pattern: 32, repeats: 4, tempo: 5, level: -3 }, { pattern: 7, repeats: 1, tempo: -12, level: 0, label: 'BRIDGE' }, { pattern: m.wide ? 133 : 99, repeats: 2, tempo: 0, level: 8 }], loop: 4 };
    await G.write(b.api, 3, song);
    lines += check(3, song);
    b.page('SONG', 1, 3); b.shiftPad(1);
    assert.match(b.scr(), /SONG CHAIN *\|SONG 3 .* (SONG )?4/);
    const back = await G.read(b.api, 3);
    assert.deepEqual([back.steps, back.loop], [song.steps, 4]);
    assert.deepEqual((await G.read(b.api, 0)).steps, first.steps, 'the other songs are as they were');
    // Song settings: name, TEMPO, tempo and LEVEL go with Store; the parts stay
    const d = await fetch(b, songs);
    const named = songs.nameField[3].set(d, 'My Song');
    for (const [k, v] of [['tempoOn_3', 1], ['tempo_3', 137], ['level_3', 20]]) writeShown(named, byKey(songs, k), v, b.ctx());
    b.g.setObjectData('songs', named);
    await songs.actions[0].run(b.api);
    b.page('SONG', 1, 3); b.shiftPad(15);
    assert.match(b.scr(), /SONG NAME *\|SONG 3:<My Song >/);
    b.page('SONG', 1, 3); b.shiftPad(2);
    assert.match(b.seek(/\$TEMPO/), /TEMPO=\*ON\* .*= ?137/);
    assert.match(b.seek(/\$LEVEL/), /LEVEL= ?20/);
    check(3, song);
    assert.ok(lines >= 12, `${lines} part lines`);
  });

  test(`${NAME}: a complete dump goes back whole into another unit, with the editor's own pauses`, skip, async () => {
    const a = await bench(def), P = def.groove.patterns, bank = P.banks[0][0];
    // a unit that is not as it starts: settings, a pattern and a song of the editor's
    for (const o of [sounds, pads, feel, midi, system]) { const d = await fetch(a, o); changeAll(a, o, d, (p) => /^(pitch_3|level_7|note_9|instA4|pitchB2|type_2|gVELO1_2|fn2|pInst1|roll|mLevel)$/.test(p.key)); }
    await P.read(a.api, bank, 32);
    await P.write(a.api, bank, 5, notesModel(120, 3));
    await def.groove.songs.write(a.api, 3, { steps: [{ pattern: 5, repeats: 3, tempo: 4, level: 0, label: 'OURS' }, { pattern: 32, repeats: 1, tempo: 0, level: -2 }], loop: 0 });
    const one = await dump(a), c1 = contents(m, one);
    // the editor knows every message
    const items = def.libraryItems(one), names = items.map((x) => x.label ?? x.name);
    assert.ok(!names.some((t) => /Other messages/.test(t)), names.join(', '));
    assert.equal(c1.patterns.size, m.patterns);
    assert.ok(c1.songs);
    // the unit's own BULK DUMP <ALL> holds the same data at the same addresses
    a.page('MIDI', 8, 1, 'ENTR', 'ENTR');
    const own = a.listen(1500), c0 = contents(m, own);
    assert.ok(own.length > 100, `${own.length} messages from the unit's BULK DUMP`);
    c0.regions.forEach((r, i) => same(r, c1.regions[i], `region ${i} of the unit's own dump`));
    assert.deepEqual(c0.songs, c1.songs);
    assert.deepEqual([...c0.patterns].map(([n, raw]) => [n, rawOf(raw)]), [...c1.patterns].map(([n, raw]) => [n, rawOf(raw)]));
    assert.ok(!def.libraryItems(own).some((x) => /Other messages/.test(x.label ?? x.name)));

    // into a unit as it starts, which knows nothing of the editor
    const c = await bench(def), back = await sendBack(c, one);
    assert.deepEqual(back.left, []);
    assert.match(back.question, new RegExp(`This replaces all ${m.patterns} patterns and all 10 songs in the ${NAME}`));
    assert.deepEqual(back.report, { checked: m.patterns, lost: [], unread: [] });
    const two = await dump(c), c2 = contents(m, two);
    c2.regions.forEach((r, i) => { if (i !== 2) same(r, c1.regions[i], `region ${i} after the send`); });
    assert.deepEqual(c2.songs, c1.songs);
    for (const [n, raw] of c1.patterns) assert.deepEqual(rawOf(c2.patterns.get(n)), rawOf(raw), `pattern ${S.patternCode(m, n)}`);
    // the changes of the first unit are on the second unit's pages
    assert.equal(playPage(c, 5).bars, 3);
  });

  if (!m.wide) test(`${NAME}: users functions and macro notes, on the unit's DEFINE pages`, skip, async () => {
    const b = await bench(def), d = await fetch(b, system), T = (k) => textOf(b, system, d, k);
    // every key a function can hold, 16 a function: the unit's CHECK page names each line
    const codes = values(byKey(system, 'f0_0'));
    let checked = 0;
    for (const f of upTo(Math.ceil(codes.length / 16))) {
      for (const k of upTo(16)) change(b, system, d, byKey(system, `f${f}_${k}`), codes[Math.min(codes.length - 1, 16 * f + k)]);
      b.page('PTN', 1, 'DEF', 'FUNC', f);
      assert.match(b.scr(), new RegExp(`DEFINE FUNCTION \\(${f}\\)`));
      b.key(1);
      for (const k of upTo(16)) {
        const text = T(`f${f}_${k}`), s = b.scr();
        if (text === '(end)') { assert.ok(!new RegExp(`LINE ${pad2(k + 1)}:"[A-Z]`).test(s), `the function ends at line ${k + 1}: ${s}`); break; }
        assert.equal(squash(field(s, new RegExp(`LINE ${pad2(k + 1)}:"(.{1,5})"`), `function ${f} line ${k + 1}`)), text, s);
        checked++;
        b.key('PAR>');
      }
    }
    assert.equal(checked, codes.length - 1, 'every key code');
    // a function runs: MIDI, 4 opens the FUNCTION SWITCH page
    const code = (t) => byKey(system, 'f9_0').options.find(([, x]) => x === t)[0];
    ['MIDI', 'N4', '(end)'].forEach((t, k) => change(b, system, d, byKey(system, `f9_${k}`), code(t)));
    assert.match(b.page('PTN', 1, 'FUNC', 9), /FUNCTION SWITCH/);
    // macro notes: the row of steps, the number of steps and the velocity of each step
    for (const n of [0, 9, 1 + rnd(8)]) {
      checked += changeAll(b, system, d, (p) => p.group === `MACRO ${n}`);
      const steps = Number(T(`mSteps${n}`));
      let s = b.page('PTN', 1, 'DEF', 'MAC', n);
      const x = s.match(/DEFINE MACRO \((\d)\)-(\d+) *\|\[(.+)\]/);
      assert.ok(x && Number(x[1]) === n && Number(x[2]) === steps, `macro ${n} with ${steps} steps: ${s}`);
      const row = [...x[3].matchAll(/\{a6\}|\{a0\}|F|-/g)].map(([t]) => ({ '{a6}': 'ON', F: 'FLAM', '-': 'OFF', '{a0}': '' })[t]);
      for (const k of upTo(16)) assert.equal(row[k], k < steps ? T(`mNote${n}_${k}`) : '', `macro ${n} step ${k + 1}: ${s}`);
      b.key('PAGE');
      for (let k = 1; k < steps; k++) {
        s = b.scr();
        const shown = field(s, /RVL= ?(\*\*|[+-]? ?\d+)/, 'RVL'), text = T(`mVel${n}_${k}`);
        if (text === null) assert.equal(shown, '**', `macro ${n} step ${k + 1} is OFF: ${s}`); else assert.ok(sameValue(shown, text), `macro ${n} RVL of step ${k + 1}: ${text} / ${s}`);
        b.key('CUR>');
      }
    }
    same(b.held('system'), d, 'after all changes the unit holds what the page shows');
  });
}

for (const def of [r8, mk2]) test(`${def._test.m.name}: whole messages with a wrong header: no answer, nothing changed`, skipOf(def._test.m.key), async () => {
  const b = await bench(def), { m, u } = b, dev = b.g.deviceId, p = def.objects.find((o) => o.key === 'sounds').params.find((x) => x.max >= 20 && x.len === 1), at = D.addressOf(m, 'sounds', p.offset);
  const ask = D.request(m, dev, 0, m.sizes[0]), now = () => { u.run(400); const x = u.midi(ask, 1000).map((q) => D.parse(m, q)).filter(Boolean); assert.ok(x.length, 'an answer'); return x.find((y) => at >= y.off && at < y.off + y.data.length).data[at - x[0].off]; };
  const was = now(), next = was === 5 ? 6 : 5, write = list(D.write(m, dev, at, [next])); assert.equal(write.length, 1);
  // after a wrong sum the display says so, and the unit takes nothing until a key is pressed
  const seen = (what) => { assert.equal(/Check ?sum error/.test(u.screen().join('|')), what === 'a wrong checksum', what); if (what === 'a wrong checksum') b.key('EXIT'); };
  for (const [what, x] of wrongHeaders(ask, [m.model], 1)) { u.run(400); assert.deepEqual(u.midi(Array.from(x), 1000), [], `a request with ${what}`); seen(what); }
  for (const [what, x] of wrongHeaders(write[0], [m.model], 1)) { u.run(400); u.midi(Array.from(x), 1000); seen(what); assert.equal(now(), what === 'a wrong checksum' ? next : was, `a write with ${what}`); } // it shows the error, but the data are in
  const back = D.write(m, dev, at, [was])[0]; u.run(400); u.midi(back, 1000); assert.equal(now(), was);
});
