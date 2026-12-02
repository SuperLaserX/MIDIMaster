// The 4-operator DX family (yamaha-dx4.js) against each model's own OS run in the HD6303 emulator (dx_emu.mjs):
// the shared plan dx4Family (the voice with its operator switches and additional data, memory protect, the 32
// internal voices stored, read and played) and each model's own part. Called from check_editor.mjs, which passes
// its helpers (H: ask, voiceSuite, emuApi, diffs, view, nextValue, readParam, writeParam).
//
// Models done: tx81z (v1.6, two ROM halves), dx11 (two ROM halves; 65 checks), dx21 (v1.5; 23 checks), dx100 (v1.1).

import { pathToFileURL, fileURLToPath } from 'node:url';
import { bulk, parseBulk, paramChange, dumpRequest, dumpRequestHeader } from '../../js/devices/defs/yamaha-dx-sysex.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const load = (f) => import(pathToFileURL(`${ROOT}js/devices/defs/${f}`).href);
const ae = 'LM  8976AE';

/**
 * The checks every 4-operator model shares. M: name, aced, opsw(u) (the operator switches in RAM as parameter 93's
 * value), opRe (the screen showing them), notKept (offsets the model does not keep), protectAt, protect(u), modes
 * (panel actions that put the unit in each mode before a Play), voiceRam (u, i) (the packed voice in RAM, or null),
 * derived (offsets the model makes from other bytes: not compared byte for byte), free(t) (what lets the unit answer a
 * request again: the DX100 answers none after a change until a button is pressed on it).
 */
export async function dx4Family(t, H, M) {
  const { u, ok, exchange, obj, ctx } = t;
  const D4 = await load('yamaha-dx4.js');
  const voice = obj('voice');
  const api0 = oneByOne(t, H);
  const api = { ...api0, request: async (...a) => { M.free?.(t); return api0.request(...a); } };
  const P = (k) => voice.params.find((p) => p.key === k);
  const skip = (i) => i in (M.notKept || {}) || !!M.derived?.includes(i);
  const count = voice.slots.count;

  // the switches as the editor left them: the DX11 answers a voice request from PLAY SINGLE, which turns all four on
  const readVoice = () => {
    const sw = M.opsw(u); // as the editor left them (the DX100's PLAY button, free(), turns all four on)
    M.free?.(t);
    const at = M.at ? H.ask(t, dumpRequestHeader(0, D4.AT_HDR), (m) => parseBulk(m)?.header === D4.AT_HDR) : null;
    const a = M.aced ? H.ask(t, dumpRequestHeader(0, ae), (m) => parseBulk(m)?.header === ae) : null;
    const v = H.ask(t, dumpRequest(0, 3), (m) => parseBulk(m)?.format === 3);
    if (!v || (M.aced && !a) || (M.at && !at)) return new Uint8Array(0);
    const d = voice.init();
    d.set(parseBulk(v).data, 0); d[D4.OPON4] = sw;
    if (a) d.set(parseBulk(a).body, D4.ACED_AT);
    if (at) d.set(parseBulk(at).body.subarray(0, D4.AT4), D4.AT_AT);
    return d;
  };
  const readBank = () => { M.free?.(t); const r = H.ask(t, dumpRequest(0, 4), (m) => parseBulk(m)?.format === 4); return r ? parseBulk(r).data : new Uint8Array(0); };

  // memory protect: on after every power-on; a 32-voice bulk refused
  const bank0 = Uint8Array.from(readBank());
  {
    const b = Uint8Array.from(bank0); b[57] = 0x5a;
    exchange(bulk(0, 4, b), { quiet: 400_000 });
    ok(`memory protect on after power-on (${M.protectAt} = ${M.protect(u)}): a 32-voice bulk refused ("${(u.screen().split('\n')[1] ?? u.screen()).trim()}")`, H.diffs(bank0, readBank()));
  }

  // the voice: sent whole, every parameter as a live edit, renamed, both range ends
  const what = `the answers to ${M.at ? '"LM  8023AE", ' : ''}${M.aced ? '"LM  8976AE" and ' : ''}format 3 and the operator switches in RAM`;
  H.voiceSuite(t, voice, readVoice, what, { skip, name: [77, 87, (i, v) => paramChange(0, 4, 0x100 + i, v), 'parameter changes 77-86'], allOn: [D4.OPON4, 15] });

  // the operator switches (parameter 93): every combination, after a whole voice, and a voice selected
  {
    const bad = [];
    const x = readVoice();
    for (let v = 0; v < 16; v++) {
      x[D4.OPON4] = v;
      exchange(voice.sendParam(P('op1_on'), v >> 3, x, ctx), { quiet: 30_000 });
      const shown = M.opRe ? (u.screen().match(M.opRe)?.[1] ?? '') : null;
      const want = [3, 2, 1, 0].map((b) => (v >> b) & 1).join('');
      if (M.opsw(u) !== v || (shown !== null && shown !== want)) bad.push(`${want}: RAM ${M.opsw(u).toString(2)} screen ${shown}`);
    }
    ok(`operator switches: all 16 combinations of OP1-OP4 as the editor sends them (parameter 93) land in RAM${M.opRe ? ' and on the EDIT screen' : ''} (OP1 = bit 3)`, bad);
    const y = readVoice(); y[D4.OPON4] = 0b1011;
    exchange(voice.sendAll.build(y, ctx));
    const after = M.opsw(u);
    exchange(voice.slots.recall(0, 2, ctx), { quiet: 100_000 }); // a bare program change: only in play
    await M.toPlay?.(t);
    exchange(voice.slots.recall(0, 2, ctx), { quiet: 100_000 });
    ok(`operator switches: OP2 off sent with a whole voice (parameter 93 after the bulk): ${after.toString(2).padStart(4, '0')}; a voice selected turns all on again (${M.opsw(u).toString(2)})`, (after === 0b1011 ? [] : ['after the bulk']).concat(M.opsw(u) === 15 ? [] : ['after a voice']));
  }

  // bytes the model does not keep: sent in a whole voice, answered as the fixed values
  if (M.notKept) {
    const x = readVoice();
    for (const o of Object.keys(M.notKept)) x[o] = 1 + (Number(o) % 7);
    exchange(voice.sendAll.build(x, ctx));
    const got = readVoice();
    const bad = Object.entries(M.notKept).filter(([o, v]) => got[o] !== v).map(([o]) => `${o}:${got[o]}`);
    const ro = Object.keys(M.notKept).filter((o) => !voice.params.filter((p) => p.offset === Number(o)).every((p) => p.readOnly));
    ok(`voice bytes ${Object.keys(M.notKept).join(', ')} (${M.notKeptWhat}): sent as other values, the ${M.name} answers ${Object.values(M.notKept).join(' ')} (read only in the editor)`, bad.concat(ro.map((o) => `${o} editable`)));
  }

  // the 32 internal voices: Store (memory protect turned off first), Get, every voice played and read back
  {
    const B = D4.BANK4_KEY;
    ctx.data[B] = Uint8Array.from(bank0); ctx.loaded.add(B);
    const mine = voice.init(); voice.setName(mine, 'STORE I05');
    for (const p of voice.params) if (!p.readOnly && !p.hidden && p.offset < voice.size && p.offset !== D4.OPON4) { const v = H.nextValue(p, mine, 3); if (v !== null) H.writeParam(mine, p, v); }
    each(t, voice.slots.store(0, 4, ctx, mine));
    const got = readBank();
    ok(`internal voices: Store into I05 (Mem Protect off, then the 32-voice bulk): ${M.protectAt} = ${M.protect(u)}, the answer to format 4 equals the editor's copy`, H.diffs(ctx.data[B], got, M.vmemSkip));
    delete ctx.data[B]; ctx.loaded.delete(B);
    const names = [];
    await voice.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
    ok(`internal voices: Get (Read names: "${names[0]}" .. "${names[4]}" .. "${names[count - 1]}", ${names.length} slots) equals the answer`, H.diffs(got, ctx.data[B] || []));
    const bad = [];
    for (let i = 0; i < count; i++) {
      await M.modes[i % M.modes.length](t);
      await voice.slots.play(api, 0, i);
      exchange([], { quiet: 100_000 });
      const want = await voice.slots.fetch({ ...api, g: { ...api.g, connected: false } }, 0, i);
      const have = readVoice();
      const d = H.diffs(want, have, skip);
      if (d.length) bad.push(`I${String(i + 1).padStart(2, '0')}: ${d.slice(0, 4).join(' ')}`);
    }
    ok(`internal voices: all ${count} played by the editor (${M.playHow}; from ${M.modeNames.join(', ')} in turn), each read back equal to the editor's Edit of the slot`, bad);
  }
  return { readVoice, readBank, api };
}

/**
 * The editor's api with each message settled before the next (the editor leaves 60 ms between messages; a parameter change
 * that moves the unit to another screen is done before the bulk after it arrives).
 */
export function oneByOne(t, H) {
  const api = H.emuApi(t);
  return { ...api, send: (m) => { for (const x of (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m])) t.exchange(x, { quiet: 150_000 }); } };
}
const each = (t, msgs, quiet = 400_000) => { for (const m of (Array.isArray(msgs[0]) || msgs[0] instanceof Uint8Array ? msgs : [msgs])) t.exchange(m, { quiet }); };

// ---------------------------------------------------------------- TX81Z v1.6
// RAM (6000-7FFF, battery backed): 6001 + 78 x n the 32 voices (packed), 6DD7 the performance, 6E45 the 24 performance
// memories (76 bytes each), 7565-756F the system setup (756Dh Mem Protect, 756Ch Exclusive, 7566h Basic Rcv.Ch), 7571
// the program change table (one byte per PGM), 75F1 the effects, 7740 the power-on message, 776E-7771 the operator
// switches (OP1-OP4), 7772 the mode (0 UTILITY, 1 EDIT, 2 PLAY SINGLE, 4 performance UTILITY, 5 PERFORMANCE EDIT,
// 6 performance play), 776D the master volume attenuation, 7779 the performance memory selected, 7790 the CURSOR flag.
export async function tx81z(t, H) {
  const { u, ok, exchange, obj, ctx } = t;
  const TX = await load('yamaha-tx81z.js');
  // a press and its release (49h / 4Ah repeat until released); key(code, true | false) sends only one of them
  const key = (code, on) => exchange(on === undefined ? [TX.panelSwitch(0, code, true), TX.panelSwitch(0, code, false)] : TX.panelSwitch(0, code, on), { quiet: 150_000 });
  const mode = () => u.mem[0x7772] & 7;
  const screen = () => u.screen().replace(/\s+/g, ' ').trim();
  // the battery-backed RAM as the TX81Z's own initialisation leaves it (lower half 9539: mode, operator switches, master
  // tune; 9998: the 32 voices, the 24 performance memories, effects, program change table, message; 96C4: the system
  // setup), run as subroutines in the lower half, then a power-on
  u.boot({ cycles: 3_000_000 });
  const lower = (fn) => { const p = u.cpu.reg[0x17]; u.cpu.reg[0x17] = p & ~8; try { fn(); } finally { u.cpu.reg[0x17] = p; } };
  u.setRam(0x7772, [0]); u.setRam(0x776c, [0]); u.setRam(0x776e, [1, 1, 1, 1]); u.setRam(0x7565, [0x40]);
  lower(() => u.cpu.call(0x9998));
  lower(() => u.cpu.call(0x96c4));
  u.boot({ cycles: 30_000_000 });
  ok(`TX81Z v1.6 boots after its own initialisation ("${screen()}")`, /MODE|PLAY/.test(u.screen()) ? [] : ['no screen']);

  const P = TX.PANEL;
  const M = {
    name: 'TX81Z', aced: true, protectAt: '756Dh', protect: (u2) => u2.mem[0x756d],
    opsw: (u2) => ((u2.mem[0x776e] & 1) << 3) | ((u2.mem[0x776f] & 1) << 2) | ((u2.mem[0x7770] & 1) << 1) | (u2.mem[0x7771] & 1),
    opRe: /^[eEc]([01]{4})/,
    notKept: { 70: 0, 87: 99, 88: 99, 89: 99, 90: 50, 91: 50, 92: 50, 113: 0 }, notKeptWhat: 'chorus, the pitch EG and the EG shift of OP1',
    toPlay: () => key(P.PLAY),
    modes: [() => key(P.EDIT), () => key(P.UTILITY), () => {}, () => { key(P.PLAY); if (mode() !== 6) key(P.PLAY); }],
    modeNames: ['EDIT', 'UTILITY', 'play', 'performance play'],
    playHow: 'PLAY/PERFORM, then the program change the table gives',
  };
  const { readVoice } = await dx4Family(t, H, M);
  const api = oneByOne(t, H);

  // FIN while CRS is 0-3: the TX81Z refuses FIN above 7 there; the editor offers 0-7 and a CRS change brings FIN back to 7
  {
    const voice = obj('voice');
    const x = readVoice();
    const crs = voice.params.find((q) => q.key === 'op2_crs'), fin = voice.params.find((q) => q.key === 'op2_fin');
    H.writeParam(x, crs, 12); exchange(voice.sendParam(crs, 12, x, ctx), { quiet: 30_000 });
    H.writeParam(x, fin, 13); exchange(voice.sendParam(fin, 13, x, ctx), { quiet: 30_000 });
    H.writeParam(x, crs, 2); const msgs = voice.sendParam(crs, 2, x, ctx);
    exchange(msgs, { quiet: 30_000 });
    const after = readVoice();
    const offered = H.view(fin, x, ctx).options.length;
    exchange(paramChange(0, 4, 0x180 + (fin.offset - 94), 12), { quiet: 30_000 });
    const bare = readVoice();
    ok(`FIN at CRS 0-3: the editor's CRS 2 (with FIN 12) sends CRS and FIN 7, the TX81Z holds both (${after[crs.offset]} / ${after[fin.offset]}), the editor offers ${offered} FIN values; a bare FIN 12 there is refused (${bare[fin.offset]})`, H.diffs(x, after).concat(offered === 8 ? [] : ['offered']).concat(bare[fin.offset] === 7 ? [] : ['taken']));
  }
  const run = async (o, label, extra = {}) => o.actions.find((a) => a.label === label).run({ ...api, data: extra.data, setData: (d) => { extra.got = d; }, form: async () => extra.form });

  // Compare (EDIT/COMPARE through the panel switch): the TX81Z answers the stored voice, then the edited one again
  {
    const voice = obj('voice');
    await voice.slots.play(api, 0, 6);
    exchange([], { quiet: 100_000 });
    const stored = readVoice();
    const x = Uint8Array.from(stored);
    const p = voice.params.find((q) => q.key === 'op4_ar');
    H.writeParam(x, p, 7); exchange(voice.sendParam(p, 7, x, ctx), { quiet: 30_000 });
    await run(voice, 'Compare', { data: x });
    const cmp = readVoice();
    const shown = u.screen()[0];
    await run(voice, 'Compare', { data: x });
    ok(`Compare (parameter 93, then EDIT/COMPARE 43h) after an edit of I07: the TX81Z plays and answers the stored voice ("${shown}" on its screen); again: the edited one`, H.diffs(stored, cmp).concat(H.diffs(x, readVoice())));
  }

  // the panel switch codes (DF29 -> S8A08): what each does from play, seen in RAM and on the screen
  {
    const seen = [];
    const bad = [];
    key(P.PLAY); if (mode() !== 2) key(P.PLAY);
    exchange([0xc0, 0], { quiet: 100_000 });
    const step = (code, label, test) => { const before = { m: mode(), s: screen(), v: u.mem[0x776d], c: u.mem[0x7790] }; key(code); const r = test(before); seen.push(`${code.toString(16)} ${label}`); if (!r) bad.push(`${code.toString(16)}: ${screen()}`); };
    step(P.UTILITY, 'UTILITY', () => mode() === 0);
    step(P.PLAY, 'PLAY/PERFORM', () => mode() === 2);
    step(P.EDIT, 'EDIT/COMPARE', () => mode() === 1);
    step(P.PLAY, 'PLAY/PERFORM', () => mode() === 2);
    step(P.PLAY, 'PLAY/PERFORM again', () => mode() === 6);
    step(P.PLAY, 'PLAY/PERFORM again', () => mode() === 2);
    step(P.NO, '-1/NO', () => /I32/.test(screen()));
    step(P.YES, '+1/YES', () => /I01/.test(screen()));
    step(P.PARAM_DOWN, 'bank down', () => /D01/.test(screen()));
    step(P.PARAM_UP, 'bank up', () => /I01/.test(screen()));
    step(P.LEFT, 'volume down (776Dh + 2)', (b) => u.mem[0x776d] === b.v + 2);
    step(P.RIGHT, 'volume up (776Dh - 2)', (b) => u.mem[0x776d] === b.v - 2);
    step(P.CURSOR, 'CURSOR (7790h)', (b) => u.mem[0x7790] !== b.c);
    key(P.CURSOR);
    key(P.STORE, true); const st = screen(); key(P.STORE, false);
    if (!/Mem Str|Protected/.test(st)) bad.push(`41: ${st}`);
    seen.push(`41 STORE ("${st.slice(-18)}" while held)`);
    ok(`panel switches 13h 41h-4Bh: ${seen.join(', ')}`, bad);
  }

  // the performance: sent whole, every byte as a live edit, the five Init templates
  const perf = obj('performance');
  const readPerf = () => { const r = H.ask(t, perf.request(ctx), perf.match); return r ? perf.decode(r) : new Uint8Array(0); };
  {
    exchange(perf.sendAll.build(perf.init(), ctx), { quiet: 400_000 });
    ok('performance: the SINGLE template sent whole ("LM  8976PE"), the answer equal', H.diffs(perf.init(), readPerf()));
    for (const step of [1, 2]) {
      const x = readPerf();
      let n = 0;
      for (const p of perf.params) {
        const q = H.view(p, x, ctx);
        if (q.hidden || q.readOnly) continue;
        const v = H.nextValue(q, x, step);
        if (v === null) continue;
        H.writeParam(x, p, v);
        exchange(perf.sendParam(p, v, x, ctx), { quiet: 60_000 });
        n++;
      }
      ok(`performance: every parameter changed as a live edit (${n} parameter changes, step ${step}), the answer equal`, H.diffs(x, readPerf()));
    }
    const bad = [];
    for (const tp of TX.PERF_TEMPLATES) {
      const ex = { form: { t: tp.key } };
      await run(perf, 'Init', ex);
      perf.setName(ex.got, `EMU ${tp.key}`);
      exchange(perf.sendAll.build(ex.got, ctx), { quiet: 400_000 });
      const d = H.diffs(ex.got, readPerf());
      if (d.length) bad.push(`${tp.key}: ${d.slice(0, 4).join(' ')}`);
    }
    ok(`performance: the five Init templates (${TX.PERF_TEMPLATES.map((x) => x.key).join(', ')}), named and sent whole, each answer equal`, bad);
    // MAX NOTES above 8 in all: the TX81Z turns off the last instruments that have notes, as the editor's fitNotes does
    const y = perf.init();
    [5, 4, 0, 0, 1, 2, 0, 3].forEach((v, i) => { y[i * 12] = v; });
    exchange(perf.sendAll.build(y, ctx), { quiet: 400_000 });
    const fit = TX.fitNotes(Uint8Array.from(y));
    const got = readPerf();
    ok(`performance: MAX NOTES 5 4 0 0 1 2 0 3 sent whole: the TX81Z keeps ${Array.from({ length: 8 }, (_, i) => got[i * 12]).join(' ')}, as the editor's rule`, H.diffs(fit, got));
    // the PCED sender shifts the voice's high byte in its RAM at every send: bank D voices answer 1, then 3
    const z = perf.init(); z[1] = 1; z[2] = 25; z[13] = 1; z[14] = 3;
    exchange(perf.sendAll.build(z, ctx), { quiet: 400_000 });
    const r1 = H.ask(t, perf.request(ctx), perf.match), r2 = H.ask(t, perf.request(ctx), perf.match);
    const b1 = parseBulk(r1).body, b2 = parseBulk(r2).body;
    ok(`performance: voices D26 / D04 sent, asked twice: byte 1 answered ${b1[1]} then ${b2[1]} (the sender's shift in RAM); the editor reads both as D26 / D04`, H.diffs(perf.decode(r1), z).concat(H.diffs(perf.decode(r2), z)).concat(b2[1] === b1[1] ? ['no shift seen'] : []));
  }

  // the 24 performance memories: Get, Store, Edit, Play through the program change table, the Branch Library
  {
    const S = perf.slots;
    const names = [];
    await S.scanBank(api, 0, (i, n) => { names[i] = n; });
    const bank = ctx.data[TX.PBANK_KEY] || new Uint8Array(0);
    ok(`performance memories: Get ("LM  8976PM": "${names[0]}" .. "${names[23]}") equals RAM 6E45h (24 x 76)`, H.diffs(u.ram(0x6e45, 24 * 76), bank.subarray(0, 24 * 76)));
    const mine = perf.init(); perf.setName(mine, 'STORED P12'); mine[3] = 5; mine[8] = 77; mine[12 + 2] = 40;
    each(t, S.store(0, 11, ctx, mine), 600_000);
    ok('performance memories: Store into PF12 (Mem Protect off, then the 32 records): RAM memory 12 equals the editor\'s packing', H.diffs(TX.packPerf(mine), u.ram(0x6e45 + 11 * 76, 76)));
    const ed = await S.fetch(api, 0, 6);
    ok('performance memories: Edit of PF07 equals the TX81Z\'s record unpacked', H.diffs(TX.unpackPerf(u.ram(0x6e45 + 6 * 76, 76)), ed));
    const bad = [];
    const msgs = [];
    const api2 = { ...api, send: (m) => { msgs.push(...(Array.isArray(m[0]) ? m : [m])); api.send(m); } };
    const modes = [() => key(0x43), () => {}, () => key(0x42), () => { key(0x44); if (mode() !== 6) key(0x44); }];
    let k = 0;
    for (const i of [0, 5, 11, 23]) {
      await modes[k++ % modes.length]();
      msgs.length = 0;
      await S.play(api2, 0, i);
      exchange([], { quiet: 300_000 });
      const got = readPerf();
      const d = H.diffs(TX.unpackPerf(u.ram(0x6e45 + i * 76, 76)), got);
      if (u.mem[0x7779] !== i || mode() !== 6 || d.length || u.mem[0x7571 + 127] !== 127) bad.push(`PF${i + 1}: 7779h ${u.mem[0x7779]} mode ${mode()} PGM128 ${u.mem[0x7571 + 127]} ${d.slice(0, 3).join(' ')}`);
    }
    ok('performance memories: Play of PF01, PF06, PF12, PF24 from EDIT, play, UTILITY and performance play (PGM 128 pointed at the memory, PLAY, program change, PGM 128 set back, PLAY, PLAY): the memory selected, the edit buffer equal to it, the table as before', bad);
    // a PGM that already selects the memory: used as it is, the table not touched
    const pc = obj('pctable');
    const tab = Uint8Array.from(ctx.data.pctable);
    const p9 = pc.params[8];
    H.writeParam(tab, p9, 0xa2);
    exchange(pc.sendParam(p9, 0xa2, tab, ctx), { quiet: 100_000 });
    ctx.data.pctable = tab;
    msgs.length = 0;
    await S.play(api2, 0, 2);
    exchange([], { quiet: 300_000 });
    const sent = msgs.map((m) => Array.from(m, (x) => x.toString(16)).join(' '));
    ok(`performance memories: Play of PF03 with PGM 9 = PF03 in the table: PLAY and program change 8 only (${sent.join(' | ')}), PF03 selected`, (u.mem[0x7779] === 2 && sent.length === 2 && sent[1] === 'c0 8' ? [] : [`7779h ${u.mem[0x7779]}, ${sent.length} messages`]));
    const raw = exchange(dumpRequestHeader(0, 'LM  8976PM'), { quiet: 400_000 }).find((m) => parseBulk(m)?.header === 'LM  8976PM');
    const lib = raw ? t.def.libraryItems([Uint8Array.from(raw)]) : [];
    ok(`performance memories: the Branch Library splits the TX81Z's answer into ${lib.length} performances ("${lib[11]?.name}")`, lib.length === 24 && lib[11].name.trim() === 'STORED P12' ? [] : [`${lib.length} items`]);
  }

  // the system setup: every setting the editor sends (10 7Bh pp vv), the message, Init
  const sys = obj('system');
  const readSys = () => { const r = H.ask(t, sys.request(ctx), sys.match); return r ? sys.decode(r) : null; };
  {
    const s0 = readSys();
    ok(`system: the answer to "LM  8976S0" equals RAM 7565h-756Fh and 7740h (Mem Protect ${s0?.[8] ? 'on' : 'off, turned off by the stores above'}, Combine ${s0?.[9] ? 'on' : 'off'})`, s0 ? H.diffs(s0, [...u.ram(0x7565, 11), ...u.ram(0x7740, 16)]) : ['no answer']);
    const bad = [];
    let d = Uint8Array.from(s0);
    let n = 0;
    for (const p of sys.params) {
      if (p.hidden) continue;
      // the receive channel and Exclusive: only values that keep the TX81Z listening to the editor (channel 1)
      const vals = p.offset === 1 ? [0, 16] : p.offset === 7 ? [1] : p.options ? [p.options.at(-1)[0], p.options[0][0], H.readParam(s0, p)] : [p.max, p.min ?? 0, H.readParam(s0, p)];
      for (const v of vals) {
        H.writeParam(d, p, v);
        exchange(sys.sendParam(p, v, d, ctx), { quiet: 100_000 });
        n++;
        const got = readSys();
        const dd = got ? H.diffs(d, got) : ['no answer'];
        if (dd.length) { bad.push(`${p.label}=${v}: ${dd.slice(0, 3).join(' ')}`); d = got ? Uint8Array.from(got) : d; }
      }
    }
    ok(`system: every setting sent as the editor sends it (${n} changes, 10h 7Bh pp vv), the answer equal`, bad);
    const ex = { data: readSys() };
    ex.got = sys.nameField.set(Uint8Array.from(ex.data), 'EMULATOR CHECK!!');
    await api.send(sys.nameField.send(ex.got, ctx, ex.data));
    ok(`system: the Message box ("${String.fromCharCode(...u.ram(0x7740, 16))}" at 7740h), the answer equal`, H.diffs(ex.got || [], readSys()));
    exchange(sys.sendAll.build(sys.init(), ctx), { quiet: 400_000 });
    ok('system: the editor\'s Init (Mem Protect off) sent whole, the answer equal', H.diffs(sys.init(), readSys()));
  }

  // the program change table, the effects and both micro tuning tables: every value as a live edit, whole
  for (const [key0, at, ramLen, ramOf] of [
    ['pctable', 0x7571, 128, (d) => Uint8Array.from({ length: 128 }, (_, n) => ((d[2 * n] & 1) << 7) | d[2 * n + 1])],
    ['effects', 0x75f1, 55, (d) => d],
    ['microtune-oct', null], ['microtune-full', null],
  ]) {
    const o = obj(key0);
    const read = () => { const r = H.ask(t, o.request(ctx), o.match); return r ? o.decode(r) : new Uint8Array(0); };
    for (const step of [1, 2]) {
      const x = read();
      let n = 0;
      for (const p of o.params) {
        const v = H.nextValue(p, x, step * (key0 === 'pctable' ? 37 : 5));
        if (v === null) continue;
        H.writeParam(x, p, v);
        exchange(o.sendParam(p, v, x, ctx), { quiet: 40_000 });
        n++;
      }
      const got = read();
      ok(`${o.label}: every value changed as a live edit (${n} changes, step ${step}), the answer equal${at ? ` and RAM ${at.toString(16).toUpperCase()}h` : ''}`, H.diffs(x, got).concat(at ? H.diffs(ramOf(x), u.ram(at, ramLen)) : []));
    }
    const i0 = o.init();
    exchange(o.sendAll.build(i0, ctx), { quiet: 600_000 });
    ok(`${o.label}: the editor's Init sent whole, the answer equal`, H.diffs(i0, read()));
  }

  // Exclusive off: no answer, no change; another receive channel: SysEx on channel 1 ignored
  {
    const v = obj('voice');
    const before = readVoice();
    u.mem[0x756c] = 0;
    const none = exchange(dumpRequest(0, 3), { quiet: 400_000 });
    exchange(paramChange(0, 4, 0x100, (before[0] + 1) % 32), { quiet: 100_000 });
    u.mem[0x756c] = 1;
    ok('Exclusive off (756Ch = 0): a request is not answered and a voice change is ignored', (none.length ? ['answered'] : []).concat(H.diffs(before, readVoice())));
    u.mem[0x7566] = 1;
    const no1 = exchange(dumpRequest(0, 3), { quiet: 400_000 });
    const yes2 = exchange(dumpRequest(1, 3), { quiet: 400_000 });
    u.mem[0x7566] = 16;
    ok(`Basic Rcv.Ch 2 (7566h = 1): a request on channel 1 ignored, on channel 2 answered (${v.label})`, (no1.length ? ['channel 1 answered'] : []).concat(yes2.some((m) => parseBulk(m)?.format === 3) ? [] : ['channel 2 not answered']));
  }
}

// ---------------------------------------------------------------- DX11 (64 KB, two ROM halves)
// RAM (2000-5FFF, battery backed): 2001 + 88 x n the 32 voices, 2BB5 the voice edit buffer (then the ACED at 2C12 and the
// after touch at 2C29), 2F75 the performance, 2FE3 the 32 performance memories (76 bytes each), 3963 + 55 x n the four
// effect sets, 3AE3-3AED the system (3AE4 Basic Rcv.Ch, 3AEA Exclusive, 3AEB memory protect INT), 3AEE the message,
// 3AFE-3B06 the setup ("LM  8023S0"), 3B0D the program change table, 3BC4 / 3BDC the micro tunings, 3D01-3D04 the
// operator switches (OP1-OP4), 3D05 the mode (0 UTILITY, 1 EDIT, 2 PLAY SINGLE, 3 its memory protect page, 4 performance
// UTILITY, 5 PERFORMANCE EDIT, 6 performance play), 3D0C the performance memory selected, 438E the battery as the
// keyboard CPU reported it.
export async function dx11(t, H) {
  const { u, ok, exchange, obj, ctx } = t;
  const TX = await load('yamaha-tx81z.js');
  const DX = await load('yamaha-dx11.js');
  const D4 = await load('yamaha-dx4.js');
  const P = DX.PANEL;
  const key = (code, on) => exchange(on === undefined ? [TX.panelSwitch(0, code, true), TX.panelSwitch(0, code, false)] : TX.panelSwitch(0, code, on), { quiet: 150_000 });
  const mode = () => u.mem[0x3d05] & 7;
  const screen = () => u.screen().replace(/\s+/g, ' ').trim();
  // the battery-backed RAM as the DX11's own initialisation leaves it: A8FF (mode, master tune, operator switches, the
  // system setup), BF16 (MIDI on, the message); the voices, memories and tables as a DX11 holds them (the 32 voices from
  // its presets, lower D3E0; the memories from the SINGLE template, lower 9282; PGM n = voice n and equal micro tunings,
  // as UTILITY "Init P.Cng Tbl?" / "Init Octave ?" / "Init Full Kbd ?" set them); the battery as the keyboard CPU reports
  // it (message 80h, upper 92BB: 438Eh, 70h-CBh is good, 820D); then a power-on
  const lowerRom = (a, n) => u.banks[0].subarray(a - 0x8000, a - 0x8000 + n);
  u.mem[0x438e] = 0x90;
  u.mem[0x3d0c] = 0; u.setRam(0x3d01, [1, 1, 1, 1]);
  u.setRam(0x3ae3, [0x40, 0x10, 0, 1, 1, 1, 0, 1, 0, 1, 0]);
  u.setRam(0x3afe, [1, 1, 1, 7, 0, 1, 0, 0, 2]);
  u.setRam(0x3aee, [...'< How are you? >'].map((c) => c.charCodeAt(0)));
  for (let i = 0; i < 32; i++) u.setRam(0x2001 + 88 * i, lowerRom(0xd3e0 + 88 * i, 88));
  for (let i = 0; i < 32; i++) u.setRam(0x2fe3 + 76 * i, lowerRom(0x9282, 76));
  for (let n = 0; n < 128; n++) u.mem[0x3b0d + n] = n;
  for (let k = 0; k < 12; k++) u.setRam(0x3bc4 + 2 * k, [60 + k, 0]);
  for (let k = 0; k < 128; k++) u.setRam(0x3bdc + 2 * k, [Math.max(13, Math.min(108, k)), 0]);
  for (let s = 0; s < 4; s++) u.setRam(0x3963 + 55 * s, TX._test.FX_INIT);
  u.boot({ cycles: 30_000_000 });
  ok(`DX11 boots after its own initialisation ("${screen()}")`, /UTILITY|PLAY/.test(u.screen()) ? [] : ['no screen']);

  const M = {
    name: 'DX11', aced: true, at: true, protectAt: '3AEBh', protect: (u2) => u2.mem[0x3aeb],
    opsw: (u2) => ((u2.mem[0x3d01] & 1) << 3) | ((u2.mem[0x3d02] & 1) << 2) | ((u2.mem[0x3d03] & 1) << 1) | (u2.mem[0x3d04] & 1),
    opRe: /^[eEc]([01]{4})/,
    notKept: { 70: 0, 113: 0 }, notKeptWhat: 'chorus and the EG shift of OP1',
    toPlay: () => key(P.PLAY),
    modes: [() => key(P.EDIT), () => key(P.UTILITY), () => {}, () => key(P.PERFORM)],
    modeNames: ['EDIT', 'UTILITY', 'play', 'performance play'],
    playHow: 'PLAY SINGLE, I and the number key',
  };
  const { readVoice } = await dx4Family(t, H, M);
  const api = oneByOne(t, H);
  const voice = obj('voice');
  const run = async (o, label, extra = {}) => o.actions.find((a) => a.label === label).run({ ...api, data: extra.data, setData: (d) => { extra.got = d; }, form: async () => extra.form });

  // a voice request (format 3, "LM  8976AE", "LM  8023AE") is answered from PLAY SINGLE: the DX11 leaves EDIT and turns
  // every operator on (the editor's Get shows them on)
  {
    const bad = [];
    for (const [label, req] of [['format 3', dumpRequest(0, 3)], ['LM  8976AE', dumpRequestHeader(0, 'LM  8976AE')], ['LM  8023AE', dumpRequestHeader(0, 'LM  8023AE')]]) {
      key(P.EDIT); if (mode() !== 1) key(P.EDIT);
      exchange(paramChange(0, 4, 0x100 + 93, 5), { quiet: 60_000 });
      const before = `${mode()} ${M.opsw(u)}`;
      exchange(req, { quiet: 400_000 });
      if (mode() !== 2 || M.opsw(u) !== 15) bad.push(`${label}: ${before} -> ${mode()} ${M.opsw(u)}`);
    }
    const got = await voice.fetch(api);
    ok(`a voice request in EDIT with OP2 and OP4 off: the DX11 answers from PLAY SINGLE with all four on (format 3, "LM  8976AE", "LM  8023AE"); the editor's Get shows ${got[93].toString(2)}`, bad.concat(got[93] === 15 ? [] : ['get']));
  }

  // the after touch: its four changes (13h 17h-1Ah) on its FUNCTION page, and in the 32-voice bulk (bytes 84-87)
  {
    const x = readVoice();
    const shown = [];
    for (const [k, v] of [['atp', 12], ['ata', 34], ['atpb', 99], ['ateb', 56]]) {
      const p = voice.params.find((q) => q.key === k);
      H.writeParam(x, p, v); exchange(voice.sendParam(p, v, x, ctx), { quiet: 30_000 });
      shown.push(u.screen().split('\n')[1].trim());
    }
    ok(`after touch: AT Pitch 12, AT Amplitude 34, AT P. Bias +49, AT EG Bias 56 as parameter changes 13h 17h-1Ah ("${shown.join('", "')}"), the answer to "LM  8023AE" and RAM 2C29h equal`,
      H.diffs(x, readVoice()).concat(H.diffs(x.subarray(D4.AT_AT, D4.AT_AT + 4), u.ram(0x2c29, 4))));
    const bank = H.ask(t, dumpRequest(0, 4), (m) => parseBulk(m)?.format === 4);
    const bad = [];
    for (let i = 0; i < 32; i++) {
      const rec = u.ram(0x2001 + 88 * i, 88);
      const un = D4.unpackVoice4(parseBulk(bank).data.subarray(i * 128, i * 128 + 128)).at;
      if (un[0] !== rec[84] || un[1] !== rec[85] || un[2] !== rec[86] || un[3] !== rec[87]) bad.push(`I${i + 1}: ${Array.from(un)} / ${Array.from(rec.subarray(84, 88))}`);
    }
    ok('after touch in the 32-voice bulk: bytes 84-87 of each voice (AT P. Bias 0..50 = 0..+50, 51..100 = -50..-1, lower AC96) read by the editor equal the 88-byte voices in RAM 2001h', bad);
  }

  // FIN while CRS is 0-3
  {
    const x = readVoice();
    const crs = voice.params.find((q) => q.key === 'op2_crs'), fin = voice.params.find((q) => q.key === 'op2_fin');
    H.writeParam(x, crs, 12); exchange(voice.sendParam(crs, 12, x, ctx), { quiet: 30_000 });
    H.writeParam(x, fin, 13); exchange(voice.sendParam(fin, 13, x, ctx), { quiet: 30_000 });
    H.writeParam(x, crs, 2); exchange(voice.sendParam(crs, 2, x, ctx), { quiet: 30_000 });
    const after = readVoice();
    exchange(paramChange(0, 4, 0x180 + (fin.offset - 94), 12), { quiet: 30_000 });
    const bare = readVoice();
    ok(`FIN at CRS 0-3: the editor's CRS 2 (with FIN 12) sends CRS and FIN 7, the DX11 holds both (${after[crs.offset]} / ${after[fin.offset]}); a bare FIN 12 there is refused (${bare[fin.offset]})`, H.diffs(x, after).concat(bare[fin.offset] === 7 ? [] : ['taken']));
  }

  // Compare (EDIT/COMPARE in EDIT): the stored voice, then the edited one again
  {
    await voice.slots.play(api, 0, 6);
    exchange([], { quiet: 100_000 });
    const stored = readVoice();
    key(P.EDIT);
    const x = Uint8Array.from(stored);
    const p = voice.params.find((q) => q.key === 'op4_ar');
    H.writeParam(x, p, 7); exchange(voice.sendParam(p, 7, x, ctx), { quiet: 30_000 });
    await run(voice, 'Compare', { data: x });
    const cmp = readVoice();
    const shown = u.screen()[0];
    await run(voice, 'Compare', { data: x });
    ok(`Compare (EDIT/COMPARE 75h) after an edit of I07: the DX11 answers the stored voice ("${shown}" on its screen); again: the edited one`, H.diffs(stored, cmp).concat(H.diffs(x, readVoice())));
  }

  // the panel switch codes from play
  {
    const seen = [], bad = [];
    key(P.PLAY);
    const step = (code, label, test) => { key(code); seen.push(`${code.toString(16)} ${label}`); if (!test()) bad.push(`${code.toString(16)}: m${mode()} ${screen()}`); };
    step(P.UTILITY, 'UTILITY', () => mode() === 0);
    step(P.EDIT, 'EDIT/COMPARE', () => mode() === 1);
    step(P.PLAY, 'PLAY SINGLE', () => mode() === 2);
    step(P.BANK_A + 1, 'bank B', () => /B\d\d/.test(screen()));
    step(P.NUMBER + 4, 'number 5', () => /B05/.test(screen()));
    step(P.BANK_I, 'bank I', () => /I05/.test(screen()));
    step(P.PERFORM, 'PERFORM', () => mode() === 6);
    step(P.NUMBER + 2, 'number 3', () => u.mem[0x3d0c] === 2 && /PF03/.test(screen()));
    step(P.UTILITY, 'performance UTILITY', () => mode() === 4);
    step(P.EDIT, 'PERFORMANCE EDIT', () => mode() === 5);
    step(P.PROTECT, 'MEMORY PROTECT page', () => /MEMORY PROTECT/.test(screen()));
    step(P.PLAY, 'PLAY SINGLE', () => mode() === 2);
    key(P.STORE, true); const st = screen(); key(P.STORE, false);
    if (!/Str|Protected/.test(st)) bad.push(`72: ${st}`);
    seen.push(`72 STORE ("${st.slice(-18)}" while held)`);
    ok(`panel switches 13h 4Ch-7Bh: ${seen.join(', ')}`, bad);
  }

  // the performance
  const perf = obj('performance');
  const readPerf = () => { const r = H.ask(t, perf.request(ctx), perf.match); return r ? perf.decode(r) : new Uint8Array(0); };
  {
    exchange(perf.sendAll.build(perf.init(), ctx), { quiet: 400_000 });
    ok('performance: the SINGLE template sent whole ("LM  8976PE"), the answer equal', H.diffs(perf.init(), readPerf()));
    for (const stp of [1, 2]) {
      const x = readPerf();
      let n = 0;
      for (const p of perf.params) {
        const q = H.view(p, x, ctx);
        if (q.hidden || q.readOnly) continue;
        const v = H.nextValue(q, x, stp);
        if (v === null) continue;
        H.writeParam(x, p, v);
        exchange(perf.sendParam(p, v, x, ctx), { quiet: 60_000 });
        n++;
      }
      ok(`performance: every parameter changed as a live edit (${n} parameter changes, step ${stp}), the answer equal`, H.diffs(x, readPerf()));
    }
    const shown = [], badT = [];
    const x = readPerf();
    for (const [o, v] of [[98, 12], [98, 5], [96, 0], [96, 4]]) {
      const p = perf.params.find((q) => q.offset === o);
      H.writeParam(x, p, v); exchange(perf.sendParam(p, v, x, ctx), { quiet: 60_000 });
      const txt = p.options.find(([w]) => w === v)[1];
      shown.push(`${txt}: "${screen()}"`);
      if (!u.screen().includes(txt)) badT.push(txt);
    }
    ok(`performance: Effect and MICTUN texts as the DX11 shows them (${shown.join('; ')})`, badT);
    const bad = [];
    for (const tp of DX._test.TEMPLATES) {
      const ex = { form: { t: tp.key } };
      await run(perf, 'Init', ex);
      perf.setName(ex.got, `EMU ${tp.key}`);
      exchange(perf.sendAll.build(ex.got, ctx), { quiet: 400_000 });
      const d = H.diffs(ex.got, readPerf());
      if (d.length) bad.push(`${tp.key}: ${d.slice(0, 4).join(' ')}`);
    }
    const rom = DX._test.TEMPLATES.flatMap((tp, i) => H.diffs(tp.record, lowerRom(0x9282 + 76 * i, 76)).map((d) => `${tp.key} ${d}`));
    ok('performance: the five Init templates (equal to the DX11\'s own at lower 9282; its SPLIT differs from the TX81Z\'s), named and sent whole, each answer equal', bad.concat(rom));
    const y = perf.init();
    [5, 4, 0, 0, 1, 2, 0, 3].forEach((v, i) => { y[i * 12] = v; });
    exchange(perf.sendAll.build(y, ctx), { quiet: 400_000 });
    const got = readPerf();
    ok(`performance: MAX NOTES 5 4 0 0 1 2 0 3 sent whole: the DX11 keeps ${Array.from({ length: 8 }, (_, i) => got[i * 12]).join(' ')}, as the editor's rule`, H.diffs(TX.fitNotes(Uint8Array.from(y)), got));
    const z = perf.init(); z[1] = 1; z[2] = 25; z[13] = 1; z[14] = 3;
    exchange(perf.sendAll.build(z, ctx), { quiet: 400_000 });
    const r1 = H.ask(t, perf.request(ctx), perf.match), r2 = H.ask(t, perf.request(ctx), perf.match);
    ok(`performance: voices D26 / D04 sent, asked twice: byte 1 answered ${parseBulk(r1).body[1]} then ${parseBulk(r2).body[1]} (the sender EFDF shifts it in RAM as the TX81Z's does); the editor reads both as D26 / D04`, H.diffs(perf.decode(r1), z).concat(H.diffs(perf.decode(r2), z)));
  }

  // the 32 performance memories
  {
    const S = perf.slots;
    const names = [];
    await S.scanBank(api, 0, (i, n) => { names[i] = n; });
    const bank = ctx.data[TX.PBANK_KEY] || new Uint8Array(0);
    ok(`performance memories: Get ("LM  8976PM": ${S.count} slots, "${names[0]}" .. "${names[31]}") equals RAM 2FE3h (32 x 76)`, H.diffs(u.ram(0x2fe3, 32 * 76), bank).concat(S.count === 32 ? [] : ['count']));
    const mine = perf.init(); perf.setName(mine, 'STORED P29'); mine[3] = 5; mine[8] = 77; mine[12 + 2] = 40;
    each(t, S.store(0, 28, ctx, mine), 600_000);
    ok('performance memories: Store into PF29 (memory protect off, then the 32 records): RAM memory 29 equals the editor\'s packing', H.diffs(TX.packPerf(mine), u.ram(0x2fe3 + 28 * 76, 76)));
    const ed = await S.fetch(api, 0, 6);
    ok('performance memories: Edit of PF07 equals the DX11\'s record unpacked', H.diffs(TX.unpackPerf(u.ram(0x2fe3 + 6 * 76, 76)), ed));
    const bad = [];
    const modes = [() => key(P.EDIT), () => {}, () => key(P.UTILITY), () => key(P.PERFORM)];
    let k = 0;
    for (const i of [0, 5, 28, 31]) {
      await modes[k++ % modes.length]();
      await S.play(api, 0, i);
      exchange([], { quiet: 300_000 });
      const d = H.diffs(TX.unpackPerf(u.ram(0x2fe3 + i * 76, 76)), readPerf());
      if (u.mem[0x3d0c] !== i || mode() !== 6 || d.length) bad.push(`PF${i + 1}: 3D0Ch ${u.mem[0x3d0c]} mode ${mode()} ${d.slice(0, 3).join(' ')}`);
    }
    ok('performance memories: Play of PF01, PF06, PF29, PF32 from EDIT, play, UTILITY and performance play (PERFORM, I, the number key): the memory selected, the edit buffer equal to it', bad);
    const raw = exchange(dumpRequestHeader(0, 'LM  8976PM'), { quiet: 400_000 }).find((m) => parseBulk(m)?.header === 'LM  8976PM');
    const lib = raw ? t.def.libraryItems([Uint8Array.from(raw)]) : [];
    ok(`performance memories: the Branch Library splits the DX11's answer into ${lib.length} performances ("${lib[28]?.name}")`, lib.length === 32 && lib[28].name.trim() === 'STORED P29' ? [] : [`${lib.length} items`]);
  }

  // the system and the setup: every setting at both ends, the answers and RAM; Init whole
  const ends = (p, d0) => (p.options ? [p.options.at(-1)[0], p.options[0][0], H.readParam(d0, p)] : [p.max, p.min ?? 0, H.readParam(d0, p)]);
  const check = (o, ram, where, values) => {
    const read = () => { const r = H.ask(t, o.request(ctx), o.match); return r ? o.decode(r) : null; };
    const d0 = read();
    ok(`${o.label}: the answer equals ${where}`, d0 ? H.diffs(d0, ram()) : ['no answer']);
    const bad = [];
    const d = Uint8Array.from(d0);
    let n = 0;
    for (const p of o.params) {
      if (p.hidden || p.readOnly) continue;
      for (const v of values(p, d0)) {
        H.writeParam(d, p, v);
        exchange(o.sendParam(p, v, d, ctx), { quiet: 100_000 });
        n++;
        const got = read();
        const dd = got ? H.diffs(d, got).concat(H.diffs(d, ram())) : ['no answer'];
        if (dd.length) bad.push(`${p.label}=${v}: ${dd.slice(0, 3).join(' ')}`);
      }
    }
    ok(`${o.label}: every setting sent as the editor sends it (${n} changes, 10h 7Bh pp vv), the answer and RAM equal after each`, bad);
    return read;
  };
  {
    const sys = obj('system');
    const read = check(sys, () => [...u.ram(0x3ae3, 11), ...u.ram(0x3aee, 16)], 'RAM 3AE3h-3AEDh and 3AEEh', (p, d0) => (p.offset === 1 ? [0, 16] : p.offset === 7 ? [1] : ends(p, d0)));
    const ex = { data: read() };
    ex.got = sys.nameField.set(Uint8Array.from(ex.data), 'EMULATOR CHECK!!');
    await api.send(sys.nameField.send(ex.got, ctx, ex.data));
    ok(`system: the Message box ("${String.fromCharCode(...u.ram(0x3aee, 16))}" at 3AEEh), the answer equal`, H.diffs(ex.got || [], read()));
    exchange(TX._test.longChange(0, 0x7b, 10, 1), { quiet: 100_000 });
    ok(`system: byte 10 (the TX81Z's A.Touch -> BC) not used: its change ignored (3AEDh = ${u.mem[0x3aed]}), hidden in the editor`, u.mem[0x3aed] === 0 && sys.params.find((p) => p.offset === 10).hidden ? [] : ['taken']);
    exchange(sys.sendAll.build(sys.init(), ctx), { quiet: 400_000 });
    ok('system: the editor\'s Init (memory protect off, "< How are you? >") sent whole, the answer equal', H.diffs(sys.init(), read()));
    const setup = obj('setup');
    const readS = check(setup, () => [...u.ram(0x3afe, 9), 0, 0, 0, 0, 0, 0, 0], 'RAM 3AFEh-3B06h', (p, d0) => (p.offset === 0 ? [1] : ends(p, d0)));
    const bad = [], shown = [];
    let d = readS();
    for (const p of setup.params.filter((q) => !q.hidden)) {
      for (const [v, txt] of p.offset === 0 ? [p.options[1]] : [p.options[0], p.options.at(-1)]) {
        H.writeParam(d, p, v);
        exchange(setup.sendParam(p, v, d, ctx), { quiet: 100_000 });
        const scr = u.screen().replace(/\s+/g, '');
        if (!scr.includes(String(txt).replace(/\s+/g, ''))) bad.push(`${p.label}=${txt}: "${screen()}"`);
      }
      shown.push(`${p.label} ${p.options[0][1]}..${p.options.at(-1)[1]}`);
    }
    ok(`setup: each value's text as the DX11's screen shows it (${shown.join(', ')})`, bad);
    exchange(setup.sendAll.build(setup.init(), ctx), { quiet: 400_000 });
    d = readS();
    ok('setup: the editor\'s Init (A8FF, BF16) sent whole, the answer equal', H.diffs(setup.init(), d || []));
  }

  // the program change table, the four effect sets and both micro tuning tables
  for (const [key0, at, len, ramOf] of [
    ['pctable', 0x3b0d, 128, (d) => Uint8Array.from({ length: 128 }, (_, n) => ((d[2 * n] & 1) << 7) | d[2 * n + 1])],
    ['effects', 0x3963, 55, (d) => d], ['effects2', 0x3963 + 55, 55, (d) => d], ['effects3', 0x3963 + 110, 55, (d) => d], ['effects4', 0x3963 + 165, 55, (d) => d],
    ['microtune-oct', 0x3bc4, 24, (d) => d], ['microtune-full', 0x3bdc, 256, (d) => d],
  ]) {
    const o = obj(key0);
    const read = () => { const r = H.ask(t, o.request(ctx), o.match); return r ? o.decode(r) : new Uint8Array(0); };
    for (const stp of [1, 2]) {
      const x = read();
      let n = 0;
      for (const p of o.params) {
        const v = H.nextValue(p, x, stp * (key0 === 'pctable' ? 37 : 5));
        if (v === null) continue;
        H.writeParam(x, p, v);
        exchange(o.sendParam(p, v, x, ctx), { quiet: 40_000 });
        n++;
      }
      ok(`${o.label}: every value changed as a live edit (${n} changes, step ${stp}), the answer equal and RAM ${at.toString(16).toUpperCase()}h`, H.diffs(x, read()).concat(H.diffs(ramOf(x), u.ram(at, len))));
    }
    const i0 = o.init();
    exchange(o.sendAll.build(i0, ctx), { quiet: 600_000 });
    ok(`${o.label}: the editor's Init sent whole, the answer equal`, H.diffs(i0, read()));
  }
  {
    const pc = obj('pctable');
    const opts = pc.params[0].options;
    ok(`program change table: the editor offers ${opts.length} values, ${opts[0][1]} .. ${opts[159][1]}, ${opts[160][1]} .. ${opts.at(-1)[1]} (the DX11 shows "?01" from 192 on)`, opts.length === 192 && opts.at(-1)[1] === 'PF32' ? [] : ['options']);
  }

  // Exclusive off; another receive channel
  {
    const before = readVoice();
    u.mem[0x3aea] = 0;
    const none = exchange(dumpRequest(0, 3), { quiet: 400_000 });
    exchange(paramChange(0, 4, 0x100, (before[0] + 1) % 32), { quiet: 100_000 });
    u.mem[0x3aea] = 1;
    ok('Exclusive off (3AEAh = 0): a request is not answered and a voice change is ignored', (none.length ? ['answered'] : []).concat(H.diffs(before, readVoice())));
    u.mem[0x3ae4] = 1;
    const no1 = exchange(dumpRequest(0, 3), { quiet: 400_000 });
    const yes2 = exchange(dumpRequest(1, 3), { quiet: 400_000 });
    u.mem[0x3ae4] = 16;
    ok('Basic Rcv.Ch 2 (3AE4h = 1): a request on channel 1 ignored, on channel 2 answered', (no1.length ? ['channel 1 answered'] : []).concat(yes2.some((m) => parseBulk(m)?.format === 3) ? [] : ['channel 2 not answered']));
  }
}

// ---------------------------------------------------------------- DX21 v1.5 (32 KB)
// RAM: 1000 + 73 x n the 32 voices (VMEM bytes 0-72), 1920 the voice edit buffer (VCED), 1C65 the display mode (0 DUAL,
// 1 SPLIT, 2 EDIT, 3 SINGLE, 4 FUNCTION, 5 performance memory), 1C69 the operator switches, 1C6A the edited / compare
// flag, 2758 master tune, 2759 dual detune, 275A key shift, 275B Midi Switch, 275C Ch Info, 275D Sy Info, 26BF receive
// channel (0 omni), 26C0 transmit channel, 1EEC bend mode, 1EDB split point; on chip 53h Mem Protect (bit 0), 57h the
// Key Shift switch, 80h the Bend Mode switch.
export async function dx21(t, H) {
  const { u, ok, exchange, obj, ctx } = t;
  const D21 = await load('yamaha-dx21.js');
  const SW = D21.SW;
  const sw = (...codes) => exchange(D21.press(0, ...codes), { quiet: 150_000 });
  const mode = () => u.mem[0x1c65];
  const screen = () => u.screen().replace(/\s+/g, ' ').trim();
  // the RAM as the DX21's own initialisation leaves it: A5BA (Midi Switch, Ch Info, Sy Info on, omni, transmit channel
  // 1), the master tune of its cold start (A492); the 32 voices from its presets (ROM 8000, 128 voices of 73 bytes: the
  // first four groups, as "Group to Bank ?" copies them); then a power-on (Mem Protect on, A998)
  u.boot({ cycles: 3_000_000 });
  u.cpu.call(0xa5ba);
  u.mem[0x2758] = 0x40;
  for (let i = 0; i < 32; i++) u.setRam(0x1000 + 73 * i, u.mem.subarray(0x8000 + 73 * i, 0x8000 + 73 * (i + 1)));
  u.boot({ cycles: 20_000_000 });
  ok(`DX21 v1.5 boots after its own initialisation ("${screen()}")`, /FUNCTION|PLAY/.test(u.screen()) ? [] : ['no screen']);

  const M = {
    name: 'DX21', aced: false, protectAt: '53h', protect: (u2) => u2.cpu.read(0x53) & 1,
    opsw: (u2) => u2.mem[0x1c69] & 15,
    opRe: /ALG \d ([01]{4})/,
    toPlay: () => sw(SW.SINGLE),
    modes: [() => sw(SW.SINGLE, SW.EDIT), () => sw(SW.SINGLE, SW.FUNCTION), () => sw(SW.SINGLE), () => sw(SW.DUAL)],
    modeNames: ['EDIT', 'FUNCTION', 'SINGLE', 'DUAL'],
    playHow: 'SINGLE and the voice key',
  };
  const { readVoice } = await dx4Family(t, H, M);
  const api = oneByOne(t, H);
  const voice = obj('voice');
  const run = async (o, label, extra = {}) => o.actions.find((a) => a.label === label).run({ ...api, data: extra.data, setData: (d) => { extra.got = d; }, form: async () => extra.form });

  // EDIT first: a bare change in play is ignored; the editor presses SINGLE and EDIT before its first change after a Play
  {
    await voice.slots.play(api, 0, 3);
    const before = readVoice();
    exchange(paramChange(0, 4, 0x100 + 0, (before[0] + 3) % 32), { quiet: 60_000 });
    const bare = readVoice();
    const x = Uint8Array.from(before);
    const p = voice.params.find((q) => q.key === 'op4_ar');
    H.writeParam(x, p, (before[0] + 5) % 32);
    const msgs = voice.sendParam(p, x[0], x, ctx);
    exchange(msgs, { quiet: 60_000 });
    const m1 = mode();
    const p2 = voice.params.find((q) => q.key === 'op4_d1r');
    H.writeParam(x, p2, (x[1] + 1) % 32);
    const msgs2 = voice.sendParam(p2, x[1], x, ctx);
    exchange(msgs2, { quiet: 60_000 });
    ok(`EDIT first: in SINGLE a bare AR change is ignored (${bare[0]}); after Play the editor sends SINGLE, EDIT and the change (${msgs.length} messages, the DX21 in mode ${m1}), the next change alone (${msgs2.length}); both taken`,
      H.diffs(before, bare).concat(H.diffs(x, readVoice())).concat(msgs.length === 5 && msgs2.length === 1 && m1 === 2 ? [] : ['messages']));
    sw(SW.DUAL);
    await run(voice, 'Edit mode', { data: x });
    ok(`Edit mode (after the DX21 was set to DUAL on its panel): SINGLE and EDIT pressed, the DX21 in EDIT ("${screen()}")`, mode() === 2 ? [] : [`mode ${mode()}`]);
  }

  // the function settings: no message reads them (the parser takes formats 3 and 4 only); every value as the editor
  // sends it, from DUAL and SINGLE, read in RAM and on the screen
  const fn = obj('system');
  {
    const none = [];
    for (const [label, req] of [['LM  8976S0', dumpRequestHeader(0, 'LM  8976S0')], ['format 0', dumpRequest(0, 0)], ['format 9', dumpRequest(0, 9)], ['format 7Dh', dumpRequest(0, 0x7d)]]) {
      if (exchange(req, { quiet: 400_000 }).length) none.push(label);
    }
    ok('function settings: the DX21 answers no request but formats 3 and 4 (a header request, formats 0, 9, 7Dh: no answer): the page cannot be read back (a device limit)', none);
    const RAM = { 0: 0x2758, 1: 0x2759, 2: 0x275b, 3: 0x26bf, 4: 0x26c0, 5: 0x275c, 6: 0x275d, 7: 0x53, 8: 0x275a, 9: 0x1eec, 10: 0x57, 11: 0x80, 12: 0x1edb };
    const ramOf = (o) => (RAM[o] < 0x100 ? u.cpu.read(RAM[o]) : u.mem[RAM[o]]);
    const bad = [], texts = [];
    const d = fn.init();
    let n = 0;
    for (const p of fn.params) {
      // only values that keep the DX21 listening: Midi Switch and Sy Info on, omni or channel 1
      const vals = p.key === 'midi' || p.key === 'sysinfo' ? [1] : p.key === 'rch' ? [1, 0] : p.options ? [p.options.at(-1)[0], p.options[0][0], d[p.offset]] : [p.max, 0, d[p.offset]];
      for (const [k, v] of vals.entries()) {
        sw([SW.DUAL, SW.SINGLE][n % 2]); // the DX21 left in a play mode from its panel; the editor's next change finds its way
        await run(voice, 'Edit mode', { data: voice.init() });
        d[p.offset] = v;
        exchange(fn.sendParam(p, v, d, ctx), { quiet: 100_000 });
        n++;
        const got = ramOf(p.offset);
        const want = p.key === 'protect' ? v : v;
        if ((p.key === 'protect' ? got & 1 : got) !== want) bad.push(`${p.label}=${v}: RAM ${got}`);
        if (k === 0 && !['split', 'kson', 'bmon'].includes(p.key)) {
          sw(SW.FUNCTION); // the change sets the FUNCTION page (1C6Ch); FUNCTION shows it
          const txt = p.options ? p.options.find(([w]) => w === v)[1] : p.format ? p.format(v) : String(v);
          const s = u.screen().replace(/\s+/g, '');
          texts.push(`${p.label} ${txt}`);
          if (!s.includes(String(txt).replace(/\s+/g, '').replace(/^Omni:ON$/, 'Omni:ON'))) bad.push(`${p.label} "${txt}" not on "${screen()}"`);
        }
      }
    }
    ok(`function settings: every value as the editor sends it (${n} changes, each after the DX21 was left in DUAL or SINGLE), in RAM; the screen shows ${texts.join(', ')}`, bad);
    exchange(fn.sendParam(fn.params.find((p) => p.key === 'protect'), 0, Uint8Array.from({ length: 13 }, (_, i) => (i === 7 ? 0 : d[i])), ctx), { quiet: 100_000 });
  }

  // the actions: Midi Transmit, Init. Voice, Compare, Recall Edit
  {
    const tx = await (async () => { let got = null; const a2 = { ...api, send: (m) => { got = exchange(Array.isArray(m[0]) ? m : [m], { quiet: 2_000_000 }); } }; await fn.actions.find((a) => a.label === 'Midi Transmit').run({ ...a2, data: fn.init() }); return got; })();
    const bank = tx?.find((m) => parseBulk(m)?.format === 4);
    ok(`Midi Transmit: the DX21 sends its 32 voices (${bank ? parseBulk(bank).data.length : 0} bytes), equal to RAM 1000h (73 bytes a voice, padded)`, bank ? H.diffs(Array.from({ length: 32 }, (_, i) => [...u.ram(0x1000 + 73 * i, 73), ...new Array(55).fill(0)]).flat(), parseBulk(bank).data) : ['no answer']);
    await run(fn, 'Init. Voice', { data: fn.init() });
    ok(`Init. Voice: the edit buffer equals the editor's INIT VOICE ("${voice.name(readVoice())}")`, H.diffs(voice.init(), readVoice(), (i) => i === 93));
    await voice.slots.play(api, 0, 9);
    const stored = readVoice();
    const x = Uint8Array.from(stored);
    const p = voice.params.find((q) => q.key === 'op1_out');
    H.writeParam(x, p, (x[p.offset] + 11) % 100);
    exchange(voice.sendParam(p, x[p.offset], x, ctx), { quiet: 60_000 });
    await run(fn, 'Compare on', { data: fn.init() });
    const cmp = readVoice(); const cs = u.screen()[0];
    await run(fn, 'Compare off', { data: fn.init() });
    const back = readVoice();
    ok(`Compare on / off after an edit of A10: the stored voice ("${cs}" on the screen), then the edited one`, H.diffs(stored, cmp).concat(H.diffs(x, back)));
    await voice.slots.play(api, 0, 12);
    await run(fn, 'Recall Edit', { data: fn.init() });
    ok('Recall Edit after another voice was played: the edited voice back in the edit buffer', H.diffs(x, readVoice(), (i) => i === 93));
  }

  // Sy Info off; another receive channel
  {
    const before = readVoice();
    u.mem[0x275d] = 0;
    const none = exchange(dumpRequest(0, 3), { quiet: 400_000 });
    sw(SW.SINGLE, SW.EDIT);
    exchange(paramChange(0, 4, 0x100, (before[0] + 1) % 32), { quiet: 100_000 });
    u.mem[0x275d] = 1;
    ok('Midi Sy Info off (275Dh = 0): a request is not answered and a voice change is ignored', (none.length ? ['answered'] : []).concat(H.diffs(before, readVoice())));
    u.mem[0x26bf] = 2;
    const no1 = exchange(dumpRequest(0, 3), { quiet: 400_000 });
    const yes2 = exchange(dumpRequest(1, 3), { quiet: 400_000 });
    u.mem[0x26bf] = 0;
    ok('Midi Recv Ch 2 (26BFh = 2): a request on channel 1 ignored, on channel 2 answered', (no1.length ? ['channel 1 answered'] : []).concat(yes2.some((m) => parseBulk(m)?.format === 3) ? [] : ['channel 2 not answered']));
  }
}

// ---------------------------------------------------------------- DX100 v1.1 (32 KB; the DX27's OS too)
// RAM: 0800 + 67 x n the 24 internal voices (bytes 0-66 of the 32-voice bulk), 0E94 the voice before the last voice change
// (Recall Edit), 0ED7 the voice edit buffer (VCED 0-86), 0F2E-0F38 the function settings (0F2E M. Tune, 0F2F Midi, 0F30
// Ch.Info, 0F31 Omni, 0F32 Midi R Ch, 0F33 Midi T Ch, 0F34 Sys.Info, 0F35 M.Protect, 0F36 the YES / NO pages, 0F37 Key
// Shift, 0F38 Bend Mode), 0F39-0F98 the banks A-D (96 voice numbers), 0F99 the power-on message, 0FA9-0FAC the operator
// switches (OP1-OP4), 0FAD the mode (0 FUNCTION, 1 EDIT, 2 PLAY), 0FAE the voice played (0-23 internal, 24-119 the bank
// slots, 120-215 the ROM voices), 0FC0 COMPARE; on chip 55h the Bend Mode switch, 59h the Key Shift switch, CAh set by
// every parameter change and panel switch received (no dump answered while set; cleared by a button press, S8683).
export async function dx100(t, H) {
  const { u, ok, exchange, obj, ctx } = t;
  const DX = await load('yamaha-dx100.js');
  const D4 = await load('yamaha-dx4.js');
  const SW = DX.SW;
  const sw = (...codes) => exchange(DX.press(0, ...codes), { quiet: 150_000 });
  const mode = () => u.mem[0x0fad];
  const screen = () => u.screen().replace(/\s+/g, ' ').trim();
  const flat = (s) => String(s).replace(/\s+/g, '');
  // the RAM as the DX100's own factory initialisation (test mode C41F) leaves it: CA81 (the 24 voices from its ROM
  // voices, table CAC6; the banks A-D = ROM voices 1-96; the message), M. Tune 40h, operator switches on, PLAY, C533
  // (Midi, Ch.Info, Omni, Sys.Info on, channels 1), Key Shift 24, Bend Mode low; then a power-on (M.Protect on, A38B)
  u.boot({ cycles: 3_000_000 });
  u.cpu.call(0xca81);
  u.setRam(0x0f2e, [0x40, 1, 1, 1, 0, 0, 1, 1, 1, 24, 0]);
  u.setRam(0x0fa9, [1, 1, 1, 1]); u.mem[0x0fad] = 2;
  u.boot({ cycles: 20_000_000 });
  ok(`DX100 v1.1 boots after its own initialisation ("${screen()}", banks A1-D24 = ROM voices 1-96)`, /^P/.test(u.screen()) && u.ram(0x0f39, 96).every((v, i) => v === 24 + i) ? [] : ['no play screen']);

  // after a parameter change or panel switch the DX100 answers no request until a button is pressed on it
  const busy = () => u.cpu.read(0xca);
  const asked = () => exchange(dumpRequest(0, 3), { quiet: 400_000 }).some((m) => parseBulk(m)?.format === 3);
  const free = () => { if (busy()) u.press(7); }; // PLAY, as the editor asks the user to press
  {
    const a0 = asked();
    exchange(paramChange(0, 4, 0x100 + 40, 3), { quiet: 100_000 });
    const a1 = asked();
    const voice = obj('voice');
    let msg = '';
    try { await voice.fetch(H.emuApi(t)); } catch (e) { msg = e.message; }
    u.press(7);
    const a2 = asked();
    ok(`requests: answered after the power-on (${a0}), not after a parameter change (${a1}: 00CAh set; the editor's Get says "${msg.slice(0, 60)}..."), again after the PLAY button (${a2})`, a0 && !a1 && a2 && /PLAY/.test(msg) ? [] : ['answers']);
  }

  const M = {
    name: 'DX100', aced: false, protectAt: '0F35h', protect: (u2) => u2.mem[0x0f35],
    opsw: (u2) => ((u2.mem[0x0fa9] & 1) << 3) | ((u2.mem[0x0faa] & 1) << 2) | ((u2.mem[0x0fab] & 1) << 1) | (u2.mem[0x0fac] & 1),
    opRe: /^[eEC]([01]{4})/,
    notKept: { 67: 99, 70: 0, 87: 99, 88: 99, 89: 99, 90: 50, 91: 50, 92: 50 }, notKeptWhat: 'FC Volume, chorus and the pitch EG',
    derived: [69], free,
    toPlay: () => sw(SW.PLAY),
    modes: [() => sw(SW.EDIT), () => sw(SW.FUNCTION), () => sw(SW.PLAY)],
    modeNames: ['EDIT', 'FUNCTION', 'PLAY'],
    playHow: 'PLAY and the program change',
  };
  const { readVoice, readBank, api } = await dx4Family(t, H, M);
  const voice = obj('voice');
  const run = async (o, label, extra = {}) => o.actions.find((a) => a.label === label).run({ ...api, data: extra.data, setData: (d) => { extra.got = d; }, form: async () => extra.form, toast: (m) => { extra.toast = m; } });

  // the 24 internal voices: RAM 0800h, the answer's voices 25-32 are the INIT VOICE, a bulk's voices 25-32 not kept
  {
    const b = readBank();
    const bad = [];
    for (let i = 0; i < 24; i++) bad.push(...H.diffs(u.ram(0x0800 + 67 * i, 67), b.subarray(i * 128, i * 128 + 67)).filter((d) => !/^(48|50):/.test(d)).map((d) => `I${i + 1} ${d}`));
    const pad = D4.packVoice4(voice.init().subarray(0, 93));
    for (let i = 24; i < 32; i++) bad.push(...H.diffs(pad, b.subarray(i * 128, i * 128 + 128)).map((d) => `${i + 1} ${d}`));
    const x = Uint8Array.from(b);
    for (let i = 24; i < 32; i++) x.set([...'NOT KEPT ' + (i - 23)].map((c) => c.charCodeAt(0)), i * 128 + 57);
    exchange(DX.protectOff100(0), { quiet: 100_000 });
    exchange(bulk(0, 4, x), { quiet: 400_000 });
    const after = readBank();
    const lib = t.def.libraryItems([Uint8Array.from(bulk(0, 4, after))]);
    ok(`internal voices: the answer to format 4 holds RAM 0800h (24 x 67 bytes) and the INIT VOICE in 25-32 (BB8D); a bulk's voices 25-32 are not kept (B6A0); the editor lists ${voice.slots.count} slots and the Branch Library splits the answer into ${lib.length} voices`,
      bad.concat(H.diffs(b, after)).concat(voice.slots.count === 24 && lib.length === 24 ? [] : ['count']));
  }

  // PO: the DX100 keeps it as the opposite of SU (Foot Sw); its change ignored
  {
    const x = readVoice();
    const su = voice.params.find((p) => p.key === 'su');
    const seen = [];
    const bad = [];
    for (const v of [0, 1, 0]) {
      H.writeParam(x, su, v);
      exchange(voice.sendParam(su, v, x, ctx), { quiet: 60_000 });
      seen.push(screen());
      const got = readVoice();
      if (got[68] !== v || got[69] !== (v ? 0 : 1) || x[69] !== got[69]) bad.push(`SU ${v}: ${got[68]} ${got[69]} / editor ${x[69]}`);
    }
    exchange(paramChange(0, 4, 0x100 + 69, 0), { quiet: 60_000 });
    const bare = readVoice();
    ok(`Foot Sw: Por / Sus / Por sent as SU (44h; "${seen.join('", "')}"), the answer has PO = not SU as the editor shows it; a bare PO change (45h) ignored (${bare[69]})`, bad.concat(bare[69] === 1 ? [] : ['PO taken']));
  }

  // program changes only in PLAY
  {
    const bad = [];
    for (const [name, code] of [['EDIT', SW.EDIT], ['FUNCTION', SW.FUNCTION], ['PLAY', SW.PLAY]]) {
      sw(SW.PLAY); exchange([0xc0, 1], { quiet: 100_000 });
      sw(code);
      exchange([0xc0, 6], { quiet: 100_000 });
      const taken = u.mem[0x0fae] === 6;
      if (taken !== (name === 'PLAY')) bad.push(`${name}: ${taken ? 'taken' : 'ignored'}`);
    }
    ok('program changes: ignored in EDIT and FUNCTION, taken in PLAY (so Play presses PLAY first)', bad);
  }

  // the function settings: no message reads them (formats 3 and 4 only); every value as the editor sends it, from PLAY,
  // EDIT and FUNCTION, in RAM and on its FUNCTION page
  const fn = obj('system');
  {
    const none = [];
    for (const [label, req] of [['LM  8976S0', dumpRequestHeader(0, 'LM  8976S0')], ['format 0', dumpRequest(0, 0)], ['format 9', dumpRequest(0, 9)], ['format 7Dh', dumpRequest(0, 0x7d)]]) {
      free();
      if (exchange(req, { quiet: 400_000 }).length) none.push(label);
    }
    ok('function settings: the DX100 answers no request but formats 3 and 4 (a header request, formats 0, 9, 7Dh: no answer): the page cannot be read back (a device limit)', none);
    const RAM = { 0: 0x0f2e, 1: 0x0f2f, 2: 0x0f30, 3: 0x0f31, 4: 0x0f32, 5: 0x0f33, 6: 0x0f34, 7: 0x0f35, 8: 0x0f37, 9: 0x0f38, 10: 0x59, 11: 0x55 };
    const ramOf = (o) => { const v = RAM[o] < 0x100 ? u.cpu.read(RAM[o]) : u.mem[RAM[o]]; return RAM[o] < 0x100 ? (v ? 1 : 0) : v; };
    const bad = [], texts = [];
    const d = fn.init();
    let n = 0;
    for (const p of fn.params) {
      // only values that keep the DX100 listening: Midi and Sys.Info on; Omni off while Midi R Ch is 1
      const vals = p.key === 'midi' || p.key === 'sysinfo' ? [1] : p.key === 'omni' ? [0, 1] : p.options ? [p.options.at(-1)[0], p.options[0][0], d[p.offset]] : [p.max, 0, d[p.offset]];
      for (const [k, v] of vals.entries()) {
        sw([SW.PLAY, SW.EDIT, SW.FUNCTION][n % 3]);
        d[p.offset] = v;
        exchange(fn.sendParam(p, v, d, ctx), { quiet: 100_000 });
        n++;
        if (ramOf(p.offset) !== v) bad.push(`${p.label}=${v}: RAM ${ramOf(p.offset)}`);
        const txt = p.options ? p.options.find(([w]) => w === v)[1] : p.format ? p.format(v) : String(v);
        if (p.key === 'kson') { if ((u.screen()[0] === 'K') !== !!v) bad.push(`K ${screen()}`); continue; }
        if (p.key === 'bmon') continue;
        const s = flat(u.screen());
        if (!s.includes(flat(p.label)) || !s.includes(flat(txt))) bad.push(`${p.label} "${txt}" not on "${screen()}"`);
        else if (k === 0) texts.push(screen().replace(/^[fFC] /, ''));
      }
    }
    ok(`function settings: every value as the editor sends it (${n} changes, each after PLAY, EDIT or FUNCTION), in RAM; the screen shows ${texts.join(', ')}; Key Shift on/off as "K" first on the PLAY screen`, bad);
  }

  // the actions: Init Voice, Recall Edit, Compare, the ROM voices
  {
    await run(fn, 'Init Voice', { data: fn.init() });
    ok(`Init Voice (70h 1, "${screen()}"): the edit buffer equals the editor's INIT VOICE`, H.diffs(voice.init(), readVoice(), (i) => i === 93));
    await voice.slots.play(api, 0, 9);
    exchange([], { quiet: 100_000 });
    const stored = readVoice();
    const x = Uint8Array.from(stored);
    const p = voice.params.find((q) => q.key === 'op1_out');
    H.writeParam(x, p, (x[p.offset] + 11) % 100);
    exchange(voice.sendParam(p, x[p.offset], x, ctx), { quiet: 60_000 });
    await run(fn, 'Compare on', { data: fn.init() });
    const cs = u.screen()[0];
    const cmp = readVoice();
    await run(fn, 'Compare off', { data: fn.init() });
    const back = readVoice();
    ok(`Compare on / off (7Bh) after an edit of voice 10: the stored voice ("${cs}" first on the screen), then the edited one`, H.diffs(stored, cmp).concat(H.diffs(x, back)));
    await voice.slots.play(api, 0, 12);
    await run(fn, 'Recall Edit', { data: fn.init() });
    ok(`Recall Edit (6Fh 1) after another voice was played: the edited voice back in the edit buffer ("${screen()}")`, H.diffs(x, readVoice(), (i) => i === 93));
    const bad = [], seen = [];
    for (const n of [0, 30, 95]) {
      const ex = { form: { n: String(n) } };
      await run(voice, 'ROM voice', ex);
      const s = screen();
      const name = voice.name(readVoice()).trim();
      seen.push(`${DX.presetNumber(n)} "${s}"`);
      if (name !== DX.PRESET_NAMES[n] || !s.includes(`${DX.presetNumber(n)} ${DX.PRESET_NAMES[n]}`.slice(0, 11))) bad.push(`${n}: ${name} / ${s}`);
    }
    ok(`ROM voice (7Dh n): ${seen.join(', ')}; the edit buffer holds the voice the editor names (ROM CDA0h + 67 x n)`, bad);
    // the second ROM set: PLAY held and +1 on the panel (94FE: 0FDAh = E6C0h); -1 back. No MIDI message switches it.
    const bad2 = [], seen2 = [];
    u.press(1, 7);
    const set2 = (u.mem[0x0fda] << 8) | u.mem[0x0fdb];
    for (const n of [0, 61, 95]) {
      await run(voice, 'ROM voice', { form: { n: String(n) } });
      const name = voice.name(readVoice()).trimEnd();
      seen2.push(`${DX.presetNumber(n)} "${name}"`);
      if (name !== DX.PRESET_NAMES_2[n]) bad2.push(`${n}: ${name}`);
    }
    u.press(2, 7);
    const set1 = (u.mem[0x0fda] << 8) | u.mem[0x0fdb];
    ok(`ROM voice, second set (PLAY held and +1 on the DX100: 0FDAh = ${set2.toString(16).toUpperCase()}h): ${seen2.join(', ')}, the second names the editor shows; PLAY held and -1 back (${set1.toString(16).toUpperCase()}h)`, bad2.concat(set2 === 0xe6c0 && set1 === 0xcda0 ? [] : ['set']));
  }

  // the banks A-D: every slot as the editor sends it (7Eh slot, 7Fh voice), in RAM 0F39h; the screen names the voice; a
  // program change 24 + slot plays it
  const banks = obj('setup');
  {
    const d = banks.init();
    const bad = [];
    let shown = '';
    for (const p of banks.params) {
      const v = (p.offset * 37 + 11) % 120;
      d[p.offset] = v;
      sw([SW.PLAY, SW.EDIT, SW.FUNCTION][p.offset % 3]);
      exchange(banks.sendParam(p, v, d, ctx), { quiet: 60_000 });
      const name = (v < 24 ? String.fromCharCode(...u.ram(0x0800 + 67 * v + 57, 10)) : DX.PRESET_NAMES[v - 24]).trim();
      const want = `F${p.label[0]}${String(p.label.slice(1)).padStart(2, ' ')} ${name}`;
      if (!p.offset) shown = screen();
      if (u.mem[0x0f39 + p.offset] !== v || flat(u.screen()).slice(1) !== flat(want).slice(1)) bad.push(`${p.label}=${v}: RAM ${u.mem[0x0f39 + p.offset]} "${screen()}"`);
    }
    const opts = banks.params[0].dynamic(d, ctx).options;
    ok(`banks A-D: all 96 slots set by the editor (7Eh slot, 7Fh voice: ${opts.length} choices, "${opts[0][1]}" .. "${opts.at(-1)[1]}"), RAM 0F39h equal, each shown with its voice's name ("${shown}")`, bad);
    const bad2 = [];
    for (const i of [0, 30, 95]) {
      sw(SW.PLAY);
      exchange([0xc0, 24 + i], { quiet: 100_000 });
      const v = d[i];
      const got = voice.name(readVoice()).trim();
      const name = v < 24 ? String.fromCharCode(...u.ram(0x0800 + 67 * v + 57, 10)).trim() : DX.PRESET_NAMES[v - 24];
      if (got !== name || u.mem[0x0fae] !== 24 + i) bad2.push(`${banks.params[i].label}: ${got} / ${name}`);
    }
    ok('banks A-D: program changes 24, 54, 119 in PLAY play the voices of A1, B7, D24', bad2);
    exchange(DX.press(0, SW.PLAY), { quiet: 100_000 });
    for (let i = 0; i < 96; i++) exchange(banks.sendParam(banks.params[i], 24 + i, banks.init(), ctx), { quiet: 40_000 });
  }

  // the panel switch codes (08h) from PLAY
  {
    const seen = [], bad = [];
    sw(SW.PLAY); exchange([0xc0, 0], { quiet: 100_000 });
    const step = (code, label, test) => { sw(code); seen.push(`${code.toString(16)} ${label}`); if (!test()) bad.push(`${code.toString(16)}: m${mode()} ${screen()}`); };
    step(SW.FUNCTION, 'FUNCTION', () => mode() === 0);
    step(SW.EDIT, 'EDIT', () => mode() === 1);
    step(SW.PLAY, 'PLAY', () => mode() === 2);
    step(4, 'voice key 5', () => /^P 5/.test(screen()));
    step(SW.BANK_A + 1, 'bank B (its last slot)', () => /^PB/.test(screen()));
    step(9, 'voice key 10', () => /^PB10/.test(screen()) && u.mem[0x0fae] === 24 + 24 + 9);
    step(SW.KEY_SHIFT, 'Key Shift', () => u.cpu.read(0x59) === 0xff && /^K/.test(screen()));
    step(SW.KEY_SHIFT, 'Key Shift', () => u.cpu.read(0x59) === 0);
    step(SW.BEND_MODE, 'Bend Mode', () => u.cpu.read(0x55) === 0xff);
    step(SW.BEND_MODE, 'Bend Mode', () => u.cpu.read(0x55) === 0);
    step(SW.FUNCTION, 'FUNCTION', () => mode() === 0);
    step(SW.KEY_SHIFT, 'the Key Shift page', () => /Key Shift/.test(screen()));
    step(SW.BEND_MODE, 'the Bend Mode page', () => /Bend Mode/.test(screen()));
    step(SW.PLUS, '+1', () => /Bend Mode=high/.test(screen()));
    step(SW.MINUS, '-1', () => /Bend Mode=low/.test(screen()));
    sw(SW.PLAY);
    ok(`panel switches 08h: ${seen.join(', ')}`, bad);
  }

  // Sys.Info off; Omni off with another receive channel
  {
    const before = readVoice();
    u.mem[0x0f34] = 0;
    const none = exchange(dumpRequest(0, 3), { quiet: 400_000 });
    exchange(paramChange(0, 4, 0x100, (before[0] + 1) % 32), { quiet: 100_000 });
    u.mem[0x0f34] = 1;
    ok('Sys.Info off (0F34h = 0): a request is not answered and a voice change is ignored', (none.length ? ['answered'] : []).concat(H.diffs(before, readVoice())));
    u.mem[0x0f31] = 0; u.mem[0x0f32] = 1;
    const no1 = exchange(dumpRequest(0, 3), { quiet: 400_000 });
    const yes2 = exchange(dumpRequest(1, 3), { quiet: 400_000 });
    u.mem[0x0f31] = 1; u.mem[0x0f32] = 0;
    ok('Omni off, Midi R Ch 2 (0F31h = 0, 0F32h = 1): a request on channel 1 ignored, on channel 2 answered', (no1.length ? ['channel 1 answered'] : []).concat(yes2.some((m) => parseBulk(m)?.format === 3) ? [] : ['channel 2 not answered']));
  }
  void readBank;
}
