// The Rocktron Intellifex LTD editor (js/devices/defs/rocktron-intellifex.js) against the unit's own v1.0 firmware run in
// the 8031 emulator (tools/alesis/emu, board intellifex_emu.mjs): the check that stands in for a hardware check (no
// unit is connected). The unit answers no request: every dump is started on its emulated front panel (MIDI DUMP/LOAD,
// the preset knob, ENTER) the way a user starts it, and its own sender (04F6 / 0520) makes the messages the editor's
// listeners receive. Every message the editor makes goes into the unit's serial port while the unit shows PRESET LOAD
// or LOAD USER DATA, through its own receiver (1A3A) and store (0796 / 07DE, EEPROM writes 0C9B); read-backs are
// compared byte for byte with the EEPROM and with a second dump. Each preset the unit takes is recalled by it (0D6A)
// and every page of its configuration is shown on the emulated display and compared with the editor's label and text.
//
// Used by tools/alesis/emu/check_editor.mjs (PLANS); run with  node tools/alesis/emu/check_editor.mjs [--quick] intellifex
import { exchange, messages } from '../alesis/emu/board.mjs';
import { unit } from '../alesis/emu/emu.mjs';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { edit, ends, view, diffs } from '../alesis/emu/check_editor.mjs';
import { idle, turn, press, menu, presetKnob, recall, factoryRestore, powerCycle, displayText } from './intellifex_emu.mjs';

const DEF = '../../js/devices/defs/rocktron-intellifex.js';
const TICK = 1200;
const norm = (s) => String(s).split(/\s+/).filter(Boolean).join(' ');

export async function intellifexPlan(b, def, ok, { quick }) {
  const X = await import(DEF);
  const c = b.cpu, i = c.iram;
  const ctx = { channel: 0 };
  const eff = def.objects.find((o) => o.key === 'effect'), sys = def.objects.find((o) => o.key === 'system');
  const sl = eff.slots;
  const text = () => norm(displayText(b.image, i.subarray(0x70, 0x80)));

  // ---- the editor's MIDI side: a transport whose SysEx listeners hear the unit, and paced sends into the unit
  const listeners = new Set();
  const transport = { on: (type, cb) => { if (type !== 'sysex') return () => {}; listeners.add(cb); return () => listeners.delete(cb); } };
  const emit = (ms) => { for (const m of ms) if (m[0] === 0xf0) for (const cb of [...listeners]) cb(Uint8Array.from(m)); };
  const list = (out) => (Array.isArray(out) && typeof out[0] === 'number' ? [out] : out).map((m) => Array.from(m));
  const send = (out, gap = def.minGap) => { for (const m of list(out)) exchange(b, m, { quiet: gap * 1000, paced: true }); idle(b); };
  const api = {
    ctx, g: { transport }, data: null,
    send: (out) => send(out),
    setData: (d) => { api.data = Uint8Array.from(d); },
    form: async () => null, confirm: async () => true, toast: () => {}, refresh: () => {},
  };

  // ---- the unit's memory (EEPROM, doc "Memory and presets")
  const ee = b.ee.mem;
  const eePreset = (n) => {
    const d = new Uint8Array(X.P_SIZE);
    d.set(ee.subarray(0x0a81 + 55 * n, 0x0a81 + 55 * n + 55), 0);
    d.set(ee.subarray(0x1bef + 13 * n, 0x1bef + 13 * n + 13), X.TITLE_AT);
    d.set(ee.subarray(0x0081 + 32 * n, 0x0081 + 32 * n + 32), X.CTRL_AT);
    return d;
  };
  const eeUser = () => {
    const s = new Uint8Array(X.SYS_SIZE);
    s.set(ee.subarray(0x1be9, 0x1bef), 0);
    s.set(ee.subarray(0x0001, 0x0081), X.MAP_AT);
    for (let n = 0; n < X.USER_COUNT; n++) s.set(eePreset(n), X.PRESETS_AT + n * X.P_SIZE);
    return s;
  };
  const lost = () => b.ee.lost + (c.rxLost ? c.rxLost.ren + c.rxLost.overrun : 0);

  // ---- the unit's dumps, started on its panel (MIDI DUMP/LOAD > PRESET DUMP / DUMP USER DATA, ENTER)
  /** Press ENTER on a dump page and run until the sender is done (2A.4 clear); messages with the cycle each ended. */
  const dumpFromPanel = () => {
    c.tx = [];
    const ends = [];
    let started = false, seen = 0;
    b.panel |= 0x20;
    b.run(40 * TICK);
    b.panel &= ~0x20;
    b.run(400e6, () => {
      if (i[0x2a] & 0x10) started = true;
      if (c.tx.length !== seen) { seen = c.tx.length; if (c.tx[seen - 1] === 0xf7) ends.push(c.cycles); }
      return started && !(i[0x2a] & 0x10) && c.pc === 0x0140;
    });
    idle(b);
    const ms = messages(c.tx);
    return { ms, ends };
  };
  // MIDI DUMP/LOAD is only in the menus of user presets (368F rows 0-6; the factory presets' rows 8-14 lack it): a
  // user recalls one first. The preset knob chooses the preset on the dump / load page itself (0282 -> 02AB: a block
  // change sets it back to the current preset, 02F5).
  const dumpMenu = (page) => { if (i[0x30] >= 8) recall(b, 0); menu(b, 0x89, page); };
  const presetDump = (n) => { dumpMenu(0x28); presetKnob(b, n); const r = dumpFromPanel(); emit(r.ms); return r.ms; };
  const userDump = () => { dumpMenu(0x2a); const r = dumpFromPanel(); emit(r.ms); return r; };
  /** PRESET LOAD: the page shown, the preset knob on n, the editor's message sent; the unit stores and recalls it. */
  const presetLoad = (n, msg) => { dumpMenu(0x29); presetKnob(b, n); send([msg]); return text(); };
  const userLoad = (msgs) => { dumpMenu(0x2b); send(msgs); return text(); };

  /** Every page of preset d's configuration as the unit shows it (it has recalled d) against the editor's texts. */
  const pagesShown = (d, all = false) => {
    const bad = [];
    const cfg = X.configOf(d);
    let n = 0;
    for (const blk of X.CONFIGS[cfg].blocks) {
      for (const p of blk.pages) {
        menu(b, blk.block, p);
        const want = (v) => norm(`${X.PAGES[p].label} ${X.formatValue(p, v, d)}`);
        const v0 = X.valueOf(d, p);
        n++;
        if (text() !== want(v0)) bad.push(`${blk.title} ${X.PAGES[p].label}=${v0}: "${text()}" != "${want(v0)}"`);
        if (!all) continue;
        // every value through the unit's value encoder (its working copy only: nothing is stored)
        turn(b, 'value', -v0);
        for (let v = 0; v < X.PAGES[p].count; v++) {
          if (v) turn(b, 'value', 1);
          n++;
          if (i[0x80 + p] !== v) { bad.push(`${X.PAGES[p].label}: value ${v} not reached (${i[0x80 + p]})`); break; }
          if (text() !== want(v)) bad.push(`${X.PAGES[p].label}=${v}: "${text()}" != "${want(v)}"`);
        }
        turn(b, 'value', v0 - i[0x80 + p]); // back (REVERB LVL is the same byte in MIXER and REVERB)
      }
    }
    return { bad, n };
  };
  const fresh = (n) => { const d = X.factoryPreset(n); X.fitPreset(d); return d; };
  const firstOf = (cfg) => X.ROM_PRESETS.findIndex((h) => (parseInt(h.slice(0, 2), 16) & 7) === cfg);

  // ======================================================================== factory restore (the setup ran code 249)
  {
    const want = X.restoredUserData(249);
    ok('FACTORY RESTORE, ENTER CODE 249 on the unit (its own 108A from the panel, blank EEPROM): globals, program map and all 80 user presets (parameters, titles, controller assignments) equal the editor\'s restoredUserData(249) / factoryPreset', diffs(eeUser(), want).slice(0, 20));
    const items = await Promise.all(Array.from({ length: X.USER_COUNT }, (_, n) => sl.fetch(api, 1, n)));
    ok('factory bank (81-160): the editor\'s copies equal what FACTORY RESTORE wrote into presets 1-80', items.flatMap((d, n) => diffs(d, eePreset(n)).map((x) => `${81 + n}:${x}`)).slice(0, 20));
  }

  // ======================================================================== PRESET DUMP (the editor listens)
  {
    const nums = quick ? [0, 4, 79] : Array.from({ length: X.USER_COUNT }, (_, n) => n);
    const bad = [];
    for (const n of nums) {
      const p = sl.fetch(api, 0, n);
      const ms = presetDump(n);
      const got = await p;
      if (ms.length !== 1) bad.push(`${n + 1}: ${ms.length} messages`);
      bad.push(...diffs(got, eePreset(n)).map((x) => `${n + 1}:${x}`));
      if (!/DUMPED/.test(text())) bad.push(`${n + 1}: "${text()}"`);
      const rx = eff.receive(ms[0]);
      if (!rx || diffs(rx, got).length) bad.push(`${n + 1}: receive() differs`);
    }
    ok(`PRESET DUMP from the unit's panel (${nums.length} presets, preset knob + ENTER): one 28h message each, read by the editor's Read (slot fetch) and receive(), equal to the EEPROM`, bad);
  }

  // ======================================================================== PRESET LOAD: every configuration, every page
  {
    const bad = [], shown = [];
    let pages = 0;
    const slot = 9;
    for (let cfg = 0; cfg < X.CONFIGS.length; cfg++) {
      const base = fresh(firstOf(cfg));
      const seeds = quick ? [1, 'max'] : [1, 2, 'min', 'max'];
      for (const seed of seeds) {
        let d;
        if (typeof seed === 'number') d = edit(eff, base, ctx, seed, (p) => p.key === 'config');
        else {
          d = Uint8Array.from(base);
          for (const p0 of eff.params) {
            const p = view(p0, d, ctx);
            if (p.hidden || p.readOnly || p.key === 'config') continue;
            writeParam(d, p, ends(p)[seed === 'max' ? 1 : 0]);
          }
        }
        X.setName(d, `CFG ${cfg} ${seed}`.toUpperCase());
        const msg = sl.store(0, slot, ctx, d);
        const sent = X.unpack(msg).data;
        const t = presetLoad(slot, msg);
        if (!/LOADED/.test(t) && !/^10 /.test(t)) bad.push(`cfg ${cfg} ${seed}: "${t}"`);
        bad.push(...diffs(eePreset(slot), sent).map((x) => `cfg ${cfg} ${seed} EEPROM ${x}`));
        if (i[0x3f] !== slot) bad.push(`cfg ${cfg} ${seed}: preset ${slot + 1} not current (${i[0x3f] + 1})`);
        if (i[0x30] !== cfg) bad.push(`cfg ${cfg} ${seed}: configuration ${i[0x30]}`);
        const r = pagesShown(sent, !quick && seed === 1);
        pages += r.n;
        shown.push(...r.bad.map((x) => `cfg ${cfg} ${seed}: ${x}`));
        // read back with PRESET DUMP
        const back = sl.fetch(api, 0, slot);
        presetDump(slot);
        bad.push(...diffs(await back, sent).map((x) => `cfg ${cfg} ${seed} dump ${x}`));
      }
    }
    ok(`PRESET LOAD (Write / Send): every configuration with every page changed (seeds${quick ? ' 1, max' : ' 1, 2, min, max'}) stored by the unit into preset 10, equal in the EEPROM, recalled by the unit, read back with PRESET DUMP equal`, bad);
    ok(`the unit's display after each load: ${pages} page views${quick ? '' : ' (every value of every page through the unit\'s value encoder for seed 1)'} equal the editor's label and value text`, shown);
  }

  // ======================================================================== what the unit does with a preset itself
  {
    const bad = [];
    const slot = 11;
    // a raw preset with every byte out of range: what the editor's fitPreset expects the unit to play
    const raw = fresh(firstOf(1));
    raw[0] = 7;
    for (let k = 1; k < 55; k++) raw[k] = 0xfe;
    for (let k = 0; k < X.TITLE_LEN; k++) raw[X.TITLE_AT + k] = k & 1 ? 0x7a : 0x10;
    for (let n = 0; n < 8; n++) { raw[X.CTRL_AT + 4 * n] = 0x7f; raw[X.CTRL_AT + 4 * n + 1] = 0x3f; raw[X.CTRL_AT + 4 * n + 2] = 0xff; raw[X.CTRL_AT + 4 * n + 3] = 0xff; }
    presetLoad(slot, X.message(X.OP.preset, raw));
    const kept = diffs(eePreset(slot), raw);
    const fit = Uint8Array.from(raw);
    X.fitPreset(fit);
    // the recall (0D6A / 0DED) loads the working copy: configuration and page values as fitPreset makes them
    const cfg = X.configOf(fit);
    if (i[0x30] !== cfg) bad.push(`configuration ${i[0x30]} (editor ${cfg})`);
    X.CONFIGS[cfg].params.forEach((p, k) => { if (i[0x80 + p] !== fit[1 + k]) bad.push(`page ${p.toString(16)}: unit ${i[0x80 + p]}, editor ${fit[1 + k]}`); });
    ok(`a preset with every byte out of range (configuration 7, values FEh, title 10h / 7Ah, controllers 7Fh / 3Fh / FFh) sent raw: the EEPROM keeps it as sent${kept.length ? ' NOT' : ''}; the unit plays it as the editor's fitPreset makes it (configuration ${cfg}, values 0)`, [...kept.map((x) => `EEPROM ${x}`), ...bad]);
    // what the editor sends instead: the fitted preset, which the unit plays the same
    presetLoad(slot, X.presetMessage(raw));
    ok('the editor sends that preset fitted (presetMessage): stored as sent, played the same', diffs(eePreset(slot), fit));
    // no write-back: recalling presets, showing pages and leaving them never changes the EEPROM
    const before = ee.slice();
    for (const n of [slot, 0, 1, 2, 3, 4, 5]) { recall(b, n); for (const blk of X.CONFIGS[i[0x30]].blocks) menu(b, blk.block, blk.pages.at(-1)); }
    ok('recalling user presets and showing every block writes nothing into the EEPROM (no rewrite on recall)', diffs(ee, before).slice(0, 10));
  }

  // ======================================================================== controller assignments, title, on the unit
  {
    const bad = [];
    const slot = 12;
    const d = fresh(firstOf(0));
    for (let n = 0; n < 8; n++) { d[X.CTRL_AT + 4 * n] = [0, 7, 64, 120, 121, 1, 11, 100][n]; d[X.CTRL_AT + 4 * n + 1] = [0, 5, 10, 20, 30, 40, 39, 1][n]; }
    X.fitPreset(d);
    for (let n = 0; n < 8; n++) { const top = X.PAGES[X.paraPage(d, n)].count - 1; d[X.CTRL_AT + 4 * n + 2] = top; d[X.CTRL_AT + 4 * n + 3] = Math.min(top, n); }
    X.setName(d, 'TITLE ZZ 09+-');
    presetLoad(slot, X.presetMessage(d));
    const sent = eePreset(slot);
    // the CONTROLLER ASSIG pages (utility 2-21h, display 0AF8) against the editor's option texts
    const opt = (p, v) => (view(p, sent, ctx).options || []).find(([x]) => x === v)?.[1];
    for (let n = 0; n < 8; n++) {
      for (let k = 0; k < 4; k++) {
        const p = eff.params.find((q) => q.key === `ctrl${n}${'npul'[k]}`);
        menu(b, 0x82, 2 + 4 * n + k);
        let want = opt(p, readParam(sent, p));
        if (k === 1) want = want.replace(/ \(.*\)$/, '');
        if (text() !== norm(`${p.label} ${want}`)) bad.push(`${p.label}: "${text()}" != "${norm(`${p.label} ${want}`)}"`);
      }
    }
    // TITLE EDIT pages 63h-6Fh and the top level show the title
    menu(b, 0x80, 0x63);
    menu(b, 1, 1);
    const wantTop = norm(`${String(slot + 1).padStart(3, ' ')}${X.titleOf(sent)}`);
    if (text() !== wantTop) bad.push(`top level "${text()}" != "${wantTop}"`);
    ok('controller assignments (8 x NUMB / PARA / ULIM / LLIM) and the title as the unit shows them on CONTROLLER ASSIG and the top level equal the editor\'s option texts', bad);
    // choosing PARA on the unit (ENTER on PARA, 0438) sets ULIM to the top value and LLIM to 0: the editor's after()
    const res = [];
    for (const [n, para] of [[0, 3], [5, 33], [7, 0]]) {
      menu(b, 0x82, 3 + 4 * n);
      turn(b, 'value', para - i[0x80]);
      press(b, 'enter');
      const want = Uint8Array.from(eePreset(slot));
      const ed = Uint8Array.from(sent);
      const p = eff.params.find((q) => q.key === `ctrl${n}p`);
      writeParam(ed, view(p, ed, ctx), para);
      p.after(ed);
      res.push(...diffs(want, ed).map((x) => `PARA${n + 1}=${para}: ${x}`));
      sent.set(want);
    }
    ok('PARA chosen on the unit (value encoder + ENTER): the unit\'s ULIM / LLIM change equals the editor\'s after() on PARA', res);
  }

  // ======================================================================== DUMP USER DATA / LOAD USER DATA
  {
    const p = sys.fetch(api);
    const names = [];
    const r1 = userDump();
    const got = await p;
    const gaps = r1.ends.slice(1).map((t, k) => t - r1.ends[k]);
    const maxGap = Math.max(...gaps) / 1000;
    ok(`DUMP USER DATA from the panel: ${r1.ms.length} messages (2Ah + 81 x 2Bh), ${Math.min(...gaps) / 1000 | 0}-${maxGap | 0} ms apart; read by the User data page (fetch) equal to the EEPROM (globals, map, 80 presets)`, [
      ...(r1.ms.length === 82 ? [] : [`${r1.ms.length} messages`]), ...diffs(got, eeUser()).slice(0, 10),
      ...(maxGap < def.panelDump.quiet ? [] : [`gap ${maxGap} ms >= panelDump quiet ${def.panelDump.quiet}`])]);
    // Read names (scanBank) hears the same dump
    const scan = sl.scanBank(api, 0, (n, s) => { names[n] = s; });
    emit(r1.ms);
    await scan;
    ok('Read names (scanBank of the user bank) from that dump: the 80 titles equal the EEPROM', names.flatMap((s, n) => (s === X.nameOf(eePreset(n)) ? [] : [`${n + 1}: ${s}`])));

    // every global and map entry at both ends, and the presets changed, sent with Send to LOAD USER DATA (2 s pace)
    const res = [];
    for (const end of quick ? [1] : [0, 1]) {
      const s = Uint8Array.from(got);
      for (const q of sys.params) { const v = view(q, s, ctx); writeParam(s, v, ends(v)[end]); }
      s[X.G.marker] = end ? 0x0a : 0x17;
      for (let n = 0; n < X.USER_COUNT; n++) {
        const d = edit(eff, X.userPreset(s, n), ctx, 1 + n % 3, (q) => q.key === 'config');
        X.setName(d, `U${n + 1} E${end}`);
        s.set(d, X.PRESETS_AT + n * X.P_SIZE);
      }
      api.data = s;
      const l0 = lost();
      dumpMenu(0x2b);
      await sys.actions.find((a) => a.label === 'Send to LOAD USER DATA').run(api);
      const t = text();
      const want = Uint8Array.from(s);
      for (let n = 0; n < X.USER_COUNT; n++) { const d = X.userPreset(s, n); X.fitPreset(d); want.set(d, X.PRESETS_AT + n * X.P_SIZE); }
      res.push(...diffs(eeUser(), want).slice(0, 10).map((x) => `${end ? 'max' : 'min'}: ${x}`));
      if (lost() !== l0) res.push(`${lost() - l0} bytes / writes lost`);
      if (!/USER DATA LOADED/.test(text())) res.push(`"${text()}" after the load (${t})`);
      // dumped again: the same 82 messages as the editor sent
      const r2 = userDump();
      const sentMsgs = X.userDataMessages(s);
      r2.ms.forEach((m, k) => { if (diffs(m, sentMsgs[k]).length) res.push(`message ${k}: ${diffs(m, sentMsgs[k]).slice(0, 3).join(' ')}`); });
    }
    ok(`Send to LOAD USER DATA (82 messages, ${def.minGap} ms apart, not waiting for the unit): every global and all 128 map entries at ${quick ? 'their top' : 'both ends'}, every preset changed: the EEPROM equals the editor's data, a second DUMP USER DATA equals the 82 messages sent`, res);
  }

  // ======================================================================== globals at work: channel, mapping, power-on
  {
    const res = [];
    const s = eeUser();
    const pc = (ch, p) => { exchange(b, [0xc0 | ch, p], { quiet: 300000 }); idle(b); return i[0x3f]; };
    const loadGlobals = (f) => { const x = Uint8Array.from(eeUser()); f(x); api.data = x; userLoad(X.userDataMessages(x)); return x; };
    menu(b, 1, 1);
    // OMNI, mapping OFF: Play (program change preset - 1) from the editor's slots
    const x0 = loadGlobals((x) => { x[X.G.channel] = 16; x[X.G.mapping] = 0; x[X.G.marker] = 0x17; });
    for (const [bank, n] of [[0, 0], [0, 41], [0, 79], [1, 0], [1, 47]]) {
      for (const m of sl.recall(bank, n, { channel: 5 })) exchange(b, m, { quiet: 300000 });
      idle(b);
      if (i[0x3f] !== (bank ? 80 + n : n)) res.push(`Play ${bank ? 81 + n : n + 1}: preset ${i[0x3f] + 1}`);
    }
    if (sl.recall(1, 60, ctx).length) res.push('Play 141 sends a program change (beyond 128)');
    // channel 3: other channels ignored; OFF: none taken
    loadGlobals((x) => { x[X.G.channel] = 2; });
    if (i[0x3f] !== x0[X.G.powerOn]) res.push(`LOAD USER DATA: preset ${i[0x3f] + 1} current, not PWR ON PR`);
    if (pc(2, 7) !== 7) res.push('channel 3: PC on 3 not taken');
    if (pc(0, 9) !== 7) res.push('channel 3: PC on 1 taken');
    loadGlobals((x) => { x[X.G.channel] = 17; });
    const cur = i[0x3f]; // (LOAD USER DATA recalls PWR ON PR, 080F)
    if (pc(2, 3) !== cur || pc(0, 4) !== cur) res.push('OFF: PC taken');
    // mapping ON with the map: entries 0-159 recall, 160 (OFF) is ignored
    loadGlobals((x) => { x[X.G.channel] = 16; x[X.G.mapping] = 1; x[X.MAP_AT + 5] = 120; x[X.MAP_AT + 6] = 160; x[X.MAP_AT + 7] = 2; });
    if (pc(0, 5) !== 120) res.push(`map: PC 6 -> ${i[0x3f] + 1}, not 121`);
    if (pc(0, 6) !== 120) res.push('map: OFF entry taken');
    if (pc(0, 7) !== 2) res.push('map: PC 8 not 3');
    // PWR ON PR and the memory check byte at power-on
    loadGlobals((x) => { x[X.G.mapping] = 0; x[X.G.powerOn] = 33; x[X.G.marker] = 0x0a; });
    powerCycle(b);
    if (i[0x3f] !== 33) res.push(`power-on preset ${i[0x3f] + 1}, not 34`);
    if (/MEMORY/.test(text())) res.push(`marker 0Ah: "${text()}"`);
    // PWR ON PR stored from the panel (ENTER on the top level, 03BB) is the editor's powerOn value
    recall(b, 77);
    press(b, 'enter');
    if (ee[0x1bed] !== 77 || readParam(eeUser(), sys.params.find((q) => q.key === 'powerOn')) !== 77) res.push(`PWR ON PR stored ${ee[0x1bed]}`);
    ok('globals at work: Play (program change = preset - 1, OMNI), MIDI CHANNL 3 / OFF, PROG MAPPING ON with map entries and OFF, PWR ON PR at power-on (and stored from the panel), memory check byte 0Ah', res);
  }

  // ======================================================================== complete dump and send-back
  {
    const res = [];
    recall(b, 0);
    dumpMenu(0x2a);
    const r = dumpFromPanel();
    const items = def.libraryItems(r.ms, ctx);
    const sysItem = items.find((it) => it.object === 'system');
    const presets = items.filter((it) => it.object === 'effect');
    if (r.ms.length !== def.panelDump.expect) res.push(`${r.ms.length} messages, expect ${def.panelDump.expect}`);
    if (presets.length !== 80 || !sysItem) res.push(`${presets.length} preset items, system ${!!sysItem}`);
    presets.forEach((it, n) => { if (diffs(eff.fromSyx(it.msgs), eePreset(n)).length) res.push(`item ${n + 1} differs`); });
    if (sysItem && diffs(sys.fromSyx(sysItem.msgs), eeUser()).length) res.push('system item differs');
    const before = eeUser();
    // change the unit, then send the system item back (LOAD USER DATA) and one preset item (PRESET LOAD)
    presetLoad(3, X.presetMessage(X.factoryPreset(60)));
    userLoad(sysItem.msgs);
    res.push(...diffs(eeUser(), before).slice(0, 10).map((x) => `after send-back ${x}`));
    presetLoad(20, presets[3].msgs[0]);
    res.push(...diffs(eePreset(20), eePreset(3)).map((x) => `item 4 into 21: ${x}`));
    ok(`complete dump (panelDump: DUMP USER DATA): ${r.ms.length} messages -> ${items.length} library items (80 presets + user data), each parsed by its object; the user data item sent back on LOAD USER DATA restores the unit, a preset item goes through PRESET LOAD`, res);
  }

  // ======================================================================== refusals: wrong page, bad checksum, 2Bh first
  {
    const res = [];
    const before = ee.slice();
    const d = X.factoryPreset(30);
    menu(b, 1, 1);
    send([X.presetMessage(d)]);
    const bad = X.presetMessage(d);
    bad[bad.length - 2] ^= 1;
    presetLoad(4, bad);
    if (!/ERROR/.test(text())) res.push(`bad checksum: "${text()}"`);
    dumpMenu(0x2b);
    send([X.message(X.OP.userNext, d)]);
    res.push(...diffs(ee, before).slice(0, 10));
    ok('refused as the editor\'s notes say: a preset sent while the unit is not on PRESET LOAD, a bad checksum (RECEIVE ERROR), a 2Bh message without the 2Ah first: the EEPROM unchanged', res);
  }

  // ======================================================================== ENTER CODE 10
  {
    const b2 = unit(b.key);
    factoryRestore(b2, 10);
    const m = b2.ee.mem;
    const s = new Uint8Array(X.SYS_SIZE);
    s.set(m.subarray(0x1be9, 0x1bef), 0);
    s.set(m.subarray(0x0001, 0x0081), X.MAP_AT);
    for (let n = 0; n < X.USER_COUNT; n++) {
      s.set(m.subarray(0x0a81 + 55 * n, 0x0a81 + 55 * n + 55), X.PRESETS_AT + n * X.P_SIZE);
      s.set(m.subarray(0x1bef + 13 * n, 0x1bef + 13 * n + 13), X.PRESETS_AT + n * X.P_SIZE + X.TITLE_AT);
      s.set(m.subarray(0x0081 + 32 * n, 0x0081 + 32 * n + 32), X.PRESETS_AT + n * X.P_SIZE + X.CTRL_AT);
    }
    ok('FACTORY RESTORE, ENTER CODE 10 on the unit: equal to the editor\'s "Factory contents (code 10)" (restoredUserData(10))', diffs(s, X.restoredUserData(10)).slice(0, 10));
  }
  ok(`EEPROM write cycles (10 ms each, the 28C64 at its slowest) never overlapped (${b.ee.lost} lost) and no MIDI byte was lost in the receiver (${c.rxLost ? c.rxLost.overrun : 0} overruns)`, b.ee.lost || c.rxLost?.overrun ? ['lost'] : []);
}
