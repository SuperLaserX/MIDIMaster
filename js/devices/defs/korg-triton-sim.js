// Simulator of the classic Korg TRITON design (demo mode and tests): the memories, the edit buffers and the mode,
// answering as the model's OS does (korg-triton-midi.js; re/korg/triton/work/rack_notes.txt, docs/devices/korg-triton.md, korg-triton-studio.md,
// korg-triton-extreme.md): SysEx on the global channel, a 41 only in its own mode
// (24 02 else), the EXB-MOSS board fitted (bank F), a dump refused by its Memory Protect (24 00), a drum kit key (53) moved
// by the current program's octave and transpose, the multi memory in 18 / 48 and at the end of 50. A parameter's value
// goes to its bytes as the editor writes it, which tests/korg-triton-rack.test.js holds against the OS's own setters.

import { pack, unpack, midiFor } from './korg-triton-midi.js';
import { banksFor, perModel, TRITON_RACK, BANK_F, BANK_G, pad, withValveDefaults } from './korg-triton-model.js';
import { objectsFor } from './korg-triton-objects.js';
import * as SQ from './korg-triton-seq.js';
import { writeParam } from '../../core/model/memmap.js';
import { geParams, geName, KARMA_SG, moduleAt } from './korg-karma-params.js';

/** A model's initial records and its simulator. */
export const simFor = perModel((MODEL) => {
  const { ALL_BANKS, PROGRAM_BANKS, COMBI_BANKS, programLabel, combiLabel, kitLabel, arpLabel, bankSelect, combiBankSelect } = banksFor(MODEL);
  const FAMILY = MODEL.family;
  /** The KARMA's own numbers, records and user GEs. */
  const K = MODEL.karma;
  const { fn, isMsg, isSongMark, isValveMark, KIND, GLOBAL_MODE, s14 } = midiFor(MODEL);
  const THREE = !!MODEL.songExtra;
  const { programParams, mossParams, soundParams, kitParams, arpParams, shiftOf, TRACK_NAME_AT } = objectsFor(MODEL);
  const S = { ...SQ, ...SQ.seqFor(MODEL) };
  
  const SIZE = MODEL.size;
  const T = MODEL.data;
  const rename = (d, name, at = 0) => { for (let i = 0; i < 16; i++) d[at + i] = name.charCodeAt(i) || 32; return d; };
  const from = (bytes, name) => rename(Uint8Array.from(bytes), name);

  /** The OS's own initial records (its image's; a new multi as its routine makes one). */
  const initProgram = (name = 'Init Program') => from(T.INIT_PROGRAM, name);
  const initMoss = (name = 'Init MOSS') => from(T.INIT_MOSS, name);
  const initCombi = (name = 'Init Combi') => from(T.INIT_COMBI, name);
  function initMulti(name = MODEL.cues ? 'NEW SONG' : 'NEW MULTI') {
    const d = from(T.INIT_MULTI, name);
    for (let t = 0; t < 16; t++) if (!d[TRACK_NAME_AT(t)]) rename(d, `TRACK${pad(t + 1, 2)}`, TRACK_NAME_AT(t));
    return d;
  }
  /** A user GE as the KARMA has it before one is loaded. */
  const initGe = (name = 'Init GE') => { const d = new Uint8Array(SIZE.userge); for (let i = 0; i < 32; i++) d[i] = name.charCodeAt(i) || 0; return d; };
  const initKit = (name = 'Init Kit') => rename(new Uint8Array(SIZE.drumkit), name);
  function initArp(name = 'Init Pattern') {
    const d = rename(new Uint8Array(SIZE.arppattern), name);
    d[0x11] = 8;
    for (let s = 0; s < 48; s++) d.set([0, 50, 64, 0, 0, 0], 0x20 + 6 * s);
    return d;
  }
  function initGlobal() {
    const d = new Uint8Array(SIZE.global);
    if (MODEL.globalMore) d.set(MODEL.globalMore, SIZE.global - MODEL.globalMore.length);
    T.DEFAULT_CATEGORIES.forEach((c, i) => rename(d, c, 0x148 + 16 * i));
    return d;
  }

  /** The parameter each 41 / 53 / 6D names. */
  let maps = null;
  function addressMaps() {
    if (maps) return maps;
    const by = (params, key) => { const m = new Map(); for (const p of params) { const k = p.spare || p.perf !== undefined || p.test !== undefined ? null : key(p); if (k != null && !m.has(k)) m.set(k, p); } return m; };
    const sound = (params) => by(params, (p) => (p.sg != null && p.sg >= 0 ? `${p.sg}:${p.si}` : null));
    const mossList = mossParams(MODEL);
    maps = {
      program: sound(programParams(MODEL)), mossprogram: sound(mossList), combination: sound(soundParams('combination', MODEL)), multi: sound(soundParams('multi', MODEL)),
      kit: by(kitParams(MODEL), (p) => `${p.note}:${p.si}`), arp: !MODEL.arpUsers ? new Map() : by(arpParams(MODEL), (p) => `${p.step ?? 0}:${p.tone ?? 0}:${p.si}`), osc: mossList.filter((p) => p.osc !== undefined),
    };
    return maps;
  }
  /** An EXB-MOSS oscillator's parameter (its group is the model's, so it follows the program's oscillator types). */
  const oscParam = (d, sg, si) => addressMaps().osc.find((p) => { const a = p.address(d); return a && a[0] === sg && a[1] === si; });

  /** The unit, with its EXB-MOSS board (moss false: without) and three multis (000, 001, 005). */
  function simulate({ moss = true } = {}) {
    const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
    const programs = Object.fromEntries([...PROGRAM_BANKS, ...(moss ? [BANK_F] : [])].map((b) => [b, list(128, (i) => (b === BANK_F ? initMoss : initProgram)(`Program ${programLabel(b, i)}`))]));
    const combis = Object.fromEntries(COMBI_BANKS.map((b) => [b, list(128, (i) => initCombi(`Combi ${combiLabel(b, i)}`))]));
    const kits = list(MODEL.kits, (i) => initKit(`Kit ${kitLabel(i)}`));
    const arps = list(MODEL.arpUsers, (i) => initArp(`Pat ${arpLabel(i + 5)}`));
    const glob = initGlobal();
    const multi = (n) => ({ n, record: initMulti(`${MODEL.words.One} ${pad(n)}`), events: Uint8Array.from({ length: 64 }, (_, i) => (i * 7 + n) & 255) });
    const s = {
      mode: 2, channel: 0, setup: 0x02, protect: 0, prog: Uint8Array.from(programs[0][0]), combi: Uint8Array.from(combis[0][0]),
      seq: S.buildSeq([multi(0), multi(1), multi(5)]), progAt: [0, 0], combiAt: [0, 0], bank: [0, 0], log: [],
    };
    const reply = (f, extra = [], data = null) => [[0xf0, 0x42, 0x30 | s.channel, FAMILY, K ? K.fnToWire(f) : f, ...extra, ...(data ? pack(K ? K.dumpToWire(f, extra[0], extra[1], data) : data) : []), 0xf7]];
    const ges = K ? list(K.GE.bank * K.GE.banks, (i) => initGe(`Init GE (U-${'ABCDEFGHIJ'[Math.floor(i / 32)]}${pad(i % 32, 2)})`)) : [];
    let templates = K ? new Uint8Array(K.GE.templates) : null;
    const ok = () => reply(0x23);
    const refuse = (code) => reply(0x24, [code]);
    const cat = (items) => { const out = new Uint8Array(items.reduce((a, x) => a + x.length, 0)); let at = 0; for (const x of items) { out.set(x, at); at += x.length; } return out; };
    const put = (items, size, data, at = 0) => { for (let i = 0; at + i < items.length && (i + 1) * size <= data.length; i++) items[at + i] = data.slice(i * size, (i + 1) * size); };
    const size4 = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
    const body = (d, head) => { const x = unpack(d.slice(head, -1)); return K ? K.dumpFromWire(fn(d), d[5], d[6], x) : x; };
    const protectedBy = (bit) => !!(s.protect & (1 << bit));
    const progMode = () => s.mode === 2 || s.mode === 3;
    const combiMode = () => s.mode === 0 || s.mode === 1;
    const isMoss = () => s.prog.length === SIZE.mossprogram;
    const INT = [0, 1, 2, 3, 4, ...(moss ? [BANK_F] : [])];
    /** The parts of an all data dump, in its order (small: in the TRITON's layout). */
    const allParts = (small) => (!small ? [[kits, SIZE.drumkit], [arps, SIZE.arppattern], ...COMBI_BANKS.map((b) => [combis[b], SIZE.combination]), ...ALL_BANKS.filter((b) => programs[b]).map((b) => [programs[b], b === BANK_F ? SIZE.mossprogram : SIZE.program])] : [[kits.slice(0, 64), SIZE.drumkit], [arps.slice(0, 232), SIZE.arppattern], ...(K ? COMBI_BANKS : [0, 1, 2, 3]).map((b) => [combis[b], SIZE.combination]), ...INT.map((b) => [programs[b], b === BANK_F ? SIZE.mossprogram : SIZE.program])]);
    /** The STUDIO's three messages round a 48 or 50. */
    const inThree = (msgs, extra) => (THREE ? [...mark(), ...reply(0x6e, MODEL.valve ? [0, 1] : [0, 1, 0x7f]), ...msgs, ...reply(0x6f, [0, ...size4(extra.length)], extra)] : msgs);
    const takeSeq = (d, extra) => { s.seq = S.relocate(S.joinSeq(d, extra)); };
    /** The Extreme: the mark before a dump with Valve Force settings; a sound that came without one gets the defaults. */
    const mark = () => (MODEL.valve ? reply(0x6e, [0, 2]) : []);
    const taken = (object, d) => (MODEL.valve && !s.valve ? withValveDefaults(object, d) : d);
    const takenSeq = (d) => (MODEL.valve && !s.valve ? S.splitSeq(S.mapSongs(d, (x) => withValveDefaults('multi', x))).seq : d);
    const sameBank = ([m, l]) => m === s.bank[0] && l === s.bank[1];
    function select(n) {
      if (progMode()) {
        const b = Object.keys(programs).map(Number).find((x) => sameBank(bankSelect(x)));
        if (b !== undefined) { s.prog = Uint8Array.from(programs[b][n]); s.progAt = [b, n]; } else if (s.bank[0] >= 0x78) { s.prog = initProgram(T.GM_PROGRAMS[n]); s.progAt = [BANK_G, n]; }
      } else if (combiMode()) {
        const b = COMBI_BANKS.find((x) => sameBank(combiBankSelect(x)));
        if (b !== undefined) { s.combi = Uint8Array.from(combis[b][n]); s.combiAt = [b, n]; }
      }
    }
    /** One stored kind's request or dump: kind byte -> [items, first] or null. */
    const pick = (table, banks, kb, n) => { const kind = kb & 0x70; const bank = kb & 15; if (kind === KIND.all) return [banks.flatMap((b) => table[b] || []), 0]; if (kind === 0) return [(table === combis ? [0, 1, 2, 3] : INT).flatMap((b) => table[b]), 0]; if (!table[bank]) return null; return kind === KIND.bank ? [table[bank], 0] : [[table[bank][n]], n]; };

    function change(d) {
      const [mm, sg, si, v] = [d[5], (d[6] << 7) | d[7], (d[8] << 7) | d[9], s14(d[10], d[11])];
      if (mm !== s.mode) return refuse(2);
      const A = addressMaps();
      // the KARMA's Start Seed: one number in four parts, 112-115
      const kSg = { 3: [KARMA_SG.program, KARMA_SG.mossprogram][isMoss() ? 1 : 0], 1: KARMA_SG.combination, 4: KARMA_SG.multi }[mm];
      if (K && si >= 112 && si < 116 && kSg !== undefined && sg > kSg && sg <= kSg + (mm === 3 ? 1 : 4)) {
        const object = { 1: 'combination', 3: isMoss() ? 'mossprogram' : 'program', 4: 'multi' }[mm];
        const put = (rec) => { rec[moduleAt(object, sg - kSg - 1) + 100 + si - 112] = v & 255; return rec; };
        if (mm === 4) { const n = S.currentSong(s.seq); s.seq = S.withMulti(s.seq, n, put(S.multiRecord(s.seq, n))); } else put(mm === 1 ? s.combi : s.prog);
        return ok();
      }
      // the Performance Editor, the arpeggio pattern's test setup; the KARMA functions of Program Play
      if (mm === 2 && K && PLAY_KARMA[sg]) { const p = (isMoss() ? A.mossprogram : A.program).get(`${PLAY_KARMA[sg]}:${si}`); if (!p) return refuse(1); writeParam(s.prog, p, v); return ok(); }
      if (mm === 2 || mm === GLOBAL_MODE) return ok();
      if (mm === 3) {
        const p = isMoss() ? A.mossprogram.get(`${sg}:${si}`) || oscParam(s.prog, sg, si) : A.program.get(`${sg}:${si}`);
        if (!p) return refuse(1);
        writeParam(s.prog, p, v);
        return ok();
      }
      const at = mm === 0 ? (sg < (K ? 0x0d : 0x0b) ? `${sg + 1}:${si}` : null) : `${sg}:${si}`;
      const p = mm <= 1 ? A.combination.get(at) : mm === 4 ? A.multi.get(at) : null;
      if (!p) return refuse(1);
      if (mm <= 1) { writeParam(s.combi, p, v); return ok(); }
      const n = S.currentSong(s.seq);
      const rec = S.multiRecord(s.seq, n);
      if (!rec) return refuse(1);
      writeParam(rec, p, v);
      s.seq = S.withMulti(s.seq, n, S.withRouting(rec));
      return ok();
    }
    const PLAY_KARMA = { 1: 0x1c, 2: 0x1d, 3: 0x4b, 4: 0x4c };
    const SEQ_BIT = 2;
    const unitOf = {
      state: s, model: MODEL, programs, combis, kits, arps, ges, global: glob,
      handle(d) {
        s.log.push(Array.from(d));
        const st = d[0] & 0xf0;
        const mine = (d[0] & 15) === s.channel;
        if (st === 0xb0 && mine) { if (d[1] === 0) s.bank[0] = d[2]; else if (d[1] === 0x20) s.bank[1] = d[2]; return []; }
        if (st === 0xc0 && mine) { select(d[1]); return []; }
        if (d[0] === 0xf3) { if (s.mode === 4 && S.validMultis(s.seq).includes(d[1])) s.seq = S.withCurrent(s.seq, d[1]); return []; }
        if (d[0] !== 0xf0) return null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, s.channel, 0x06, 0x02, 0x42, FAMILY, 0x00, MODEL.member, ...MODEL.version, 0x00, 0xf7]];
        if (d[1] === 0x7f && d[3] === 0x04 && d[4] === 0x01) { s.volume = d[5] | (d[6] << 7); return []; }
        if (!isMsg(d) || (d[2] & 15) !== s.channel) return null;
        const held = s.held;
        s.held = null;
        // any message but the song dumps' own undoes the mark; the dump it stands before still sees it
        const valve = s.valve;
        const out = take(d, held);
        if (![0x6e, 0x48, 0x50, 0x6f].includes(fn(d)) && valve) s.valve = false;
        return out;
      },
    };
    function take(d, held) {
        switch (fn(d)) {
          case 0x12: return reply(0x42, [s.mode, moss ? 1 : 0, s.setup, s.protect, 0]);
          case 0x4e: if (d[5] > 8) return refuse(1); s.mode = d[5]; return ok();
          case 0x10: return [...mark(), ...reply(0x40, [isMoss() ? 1 : 0], s.prog)];
          case 0x19: return [...mark(), ...reply(0x49, [0], s.combi)];
          case 0x0e: return THREE && d[5] === 0 ? reply(0x51, [0], glob.slice(0, 850)) : reply(0x51, [THREE ? 1 : 0], glob);
          case 0x18: { const { seq, extra } = S.splitSeq(s.seq); return inThree(reply(0x48, [0, ...size4(S.seqSize(seq))], seq), extra); }
          case 0x0f: {
            const { seq, extra } = S.splitSeq(s.seq);
            const small = !(THREE && d[5] === 1);
            return inThree(reply(0x50, [(moss ? 1 : 0) | (THREE ? 2 : 0), small ? 0 : 1, ...size4(S.seqSize(seq))], cat([small && !K ? glob.slice(0, 850) : glob, ...allParts(small).flatMap(([items]) => items), seq])), extra);
          }
          case 0x1c: { const p = pick(programs, ALL_BANKS, d[5], d[6]); return p ? [...mark(), ...reply(0x4c, [(moss ? 1 : 0) | (THREE ? 2 : 0), d[5], d[6]], cat(p[0]))] : refuse(1); }
          case 0x1d: { const p = pick(combis, COMBI_BANKS, d[5], d[6]); return p ? [...mark(), ...reply(0x4d, [0, d[5], d[6]], cat(p[0]))] : refuse(1); }
          case 0x0d: {
            if ((d[5] & 0xef) !== 1) return reply(0x52, [d[5], 0, 0], cat(d[5] === 0 ? kits.slice(0, 64) : kits));
            const n = ((d[5] & 0x10) << 3) | d[6];
            return kits[n] ? reply(0x52, [d[5], d[6], 0], kits[n]) : refuse(1);
          }
          case 0x34: {
            if (d[5] !== 0x40) return reply(0x69, [d[5], 0, 0], cat(d[5] === 0 ? arps.slice(0, 232) : d[5] === 0x20 ? arps.slice(0, 328) : arps));
            const n = (d[6] << 7) | d[7];
            return arps[n] ? reply(0x69, [d[5], d[6], d[7]], arps[n]) : refuse(1);
          }
          case 0x40: { if (d[5] && !moss) return refuse(2); s.prog = taken(d[5] ? 'mossprogram' : 'program', body(d, 6).slice(0, d[5] ? SIZE.mossprogram : SIZE.program)); return ok(); }
          case 0x49: s.combi = taken('combination', body(d, 6).slice(0, SIZE.combination)); return ok();
          case 0x51: glob.set(body(d, 6).slice(0, THREE && d[5] === 0 ? 850 : SIZE.global)); return ok();
          // the STUDIO: a 48 or 50 after a 6E waits for its 6F; any other message drops it
          case 0x6e: if (!THREE) return reply(0x26, [1]); if (MODEL.valve && isValveMark(d)) { s.valve = true; return []; } if (isSongMark(d)) s.held = { seq: null }; return [];
          case 0x6f: if (!THREE) return reply(0x26, [1]); if (!held?.seq) return refuse(1); takeSeq(held.seq, body(d, 10)); return ok();
          case 0x48: { if (protectedBy(SEQ_BIT)) return refuse(0); const got = body(d, 10); if (got.length < S.HEAD) return reply(0x26, [0]); const image = takenSeq(got); if (held) s.held = { seq: image }; else takeSeq(image); return ok(); }
          case 0x50: {
            if (!MODEL.takesAll) return refuse(0x40); // the Rack's parser (0x0059849A)
            const a = body(d, 11);
            const small = !(THREE && d[6] === 1);
            let o = small && !K ? 850 : SIZE.global;
            glob.set(a.slice(0, o));
            const store = (items, size, b, object) => { put(b, size, a.slice(o, o + size * items.length)); if (object) b.forEach((x, i) => { b[i] = taken(object, x); }); o += size * items.length; };
            const [k, r, ...banks] = allParts(small);
            store(k[0], k[1], kits); store(r[0], r[1], arps);
            for (const [items, size] of banks) store(items, size, items, { [SIZE.combination]: 'combination', [SIZE.program]: 'program', [SIZE.mossprogram]: 'mossprogram' }[size]);
            if (held) s.held = { seq: takenSeq(a.slice(o)) }; else takeSeq(takenSeq(a.slice(o)));
            return ok();
          }
          case 0x4c: case 0x4d: {
            const prog = fn(d) === 0x4c;
            if (protectedBy(prog ? 0 : 1)) return refuse(0);
            const table = prog ? programs : combis;
            const kind = d[6] & 0x70;
            const bank = d[6] & 15;
            const data = body(d, 8);
            const size = !prog ? SIZE.combination : bank === BANK_F ? SIZE.mossprogram : SIZE.program;
            const keep = (items, z, bytes, at = 0) => { put(items, z, bytes, at); for (let i = at; i < items.length && (i - at + 1) * z <= bytes.length; i++) items[i] = taken(!prog ? 'combination' : z === SIZE.mossprogram ? 'mossprogram' : 'program', items[i]); };
            if (kind === KIND.all || kind === 0) { let o = 0; for (const b of kind !== KIND.all ? (prog ? (data.length > 640 * SIZE.program ? [0, 1, 2, 3, 4, BANK_F] : [0, 1, 2, 3, 4]) : K ? COMBI_BANKS : [0, 1, 2, 3]) : prog ? (data.length >= PROGRAM_BANKS.length * 128 * SIZE.program + 128 * SIZE.mossprogram ? ALL_BANKS : PROGRAM_BANKS) : COMBI_BANKS) { const z = prog && b === BANK_F ? SIZE.mossprogram : size; keep(table[b] || [], z, data.slice(o, o + 128 * z)); o += 128 * z; } return ok(); }
            if (!table[bank]) return refuse(1);
            keep(table[bank], size, data, kind === KIND.one ? d[7] : 0);
            return ok();
          }
          case 0x52: { if (protectedBy(3)) return refuse(0); const one = (d[5] & 0xef) === 1; put(kits, SIZE.drumkit, body(d, 8), one ? ((d[5] & 0x10) << 3) | d[6] : 0); return ok(); }
          case 0x69: if (protectedBy(4)) return refuse(0); put(arps, SIZE.arppattern, body(d, 8), d[5] === 0x40 ? ((d[6] & 3) << 7) | d[7] : 0); return ok();
          // a write selects the place written and sends it: bank select, program change, the dump, 21
          case 0x11: case 0x1a: {
            const prog = d[4] === 0x11;
            const table = prog ? programs : combis;
            const [bank, n] = [d[5], d[6]];
            if (protectedBy(prog ? 0 : 1)) return reply(0x22, [0]);
            if (!table[bank] || (prog && (bank === BANK_F) !== isMoss())) return reply(0x22, [1]);
            if (!(prog ? progMode() : combiMode())) return reply(0x22, [2]);
            const buf = prog ? s.prog : s.combi;
            table[bank][n] = Uint8Array.from(buf);
            if (prog) s.progAt = [bank, n]; else s.combiAt = [bank, n];
            const [m, l] = prog ? bankSelect(bank) : combiBankSelect(bank);
            return [[0xb0 | s.channel, 0, m], [0xb0 | s.channel, 0x20, l], [0xc0 | s.channel, n], ...mark(), ...reply(prog ? 0x40 : 0x49, [prog && isMoss() ? 1 : 0], buf), ...reply(0x21)];
          }
          case 0x41: return change(d);
          case 0x53: {
            if (s.mode !== GLOBAL_MODE) return refuse(2);
            const slot = Math.max(0, Math.min(127, d[6] + (shiftOf(s.prog) ?? 0)));
            const p = addressMaps().kit.get(`${slot}:${d[8]}`);
            const kit = kits[d[5] | (d[7] << 7)];
            if (!p || !kit) return refuse(1);
            writeParam(kit, p, s14(d[9], d[10]));
            return ok();
          }
          case 0x6d: {
            const pat = arps[(d[6] << 7) | d[7]];
            const p = addressMaps().arp.get(`${d[8]}:${d[9]}:${d[11]}`) || addressMaps().arp.get(`${d[8]}:0:${d[11]}`) || addressMaps().arp.get(`0:0:${d[11]}`);
            if (!p || !pat) return refuse(1);
            writeParam(pat, p, s14(d[12], d[13]));
            return ok();
          }
          // the KARMA: user GEs, and what a GE's parameters are
          case 0x138: {
            if (!K || d[5] > 2) return refuse(1);
            if (d[5] === 2) return reply(0x16e, [2, 0, 0, 0], K.withGeChecksum(templates, true));
            if (d[6] >= K.GE.banks || d[7] >= K.GE.bank) return refuse(1);
            const at = K.GE.bank * d[6];
            return reply(0x16e, [d[5], d[6], d[5] ? d[7] : 0, 0], K.withGeChecksum(d[5] ? ges[at + d[7]] : cat(ges.slice(at, at + K.GE.bank))));
          }
          case 0x16e: {
            if (!K || d[5] > 2) return refuse(1);
            const data = K.geDataOf(body(d, 9), d[5]);
            if (!data) return reply(0x26, [0]);
            if (d[5] === 2) templates = data; else put(ges, K.GE.size, data, K.GE.bank * d[6] + (d[5] ? d[7] : 0));
            return ok();
          }
          case 0x13a: {
            const n = (d[6] << 7) | d[7];
            if (!K || d[5] || n >= K.GE.first + ges.length) return refuse(1);
            const x = new Uint8Array(33 + 16 * 42);
            const text = (t, at, max) => { for (let i = 0; i < max; i++) x[at + i] = t.charCodeAt(i) || 0; };
            const own = n >= K.GE.first ? ges[n - K.GE.first] : null;
            text(own ? String.fromCharCode(...own.subarray(0, 32)).replace(/\0.*/, '') : geName(n), 0, 32);
            (own ? [{ name: 'Rhythm: Swing %', min: 0, max: 100, init: 0 }, { name: 'Velocity: Scale [B]', min: 0, max: 600, init: 100 }] : geParams(n)).forEach((p, i) => { if (!p) return; text(p.name, 33 + 42 * i, 36); [p.min, p.max, p.init].forEach((v, k) => x.set([(v >> 8) & 255, v & 255], 33 + 42 * i + 36 + 2 * k)); });
            return reply(0x171, [0, d[6], d[7], 0], x);
          }
          default: return reply(0x26, [1]);
        }
    }
    return unitOf;
  }
  return {
    initProgram, initMoss, initCombi, initMulti, initKit, initArp, initGe, initGlobal, simulate,
  };
});
export const {
  initProgram, initMoss, initCombi, initMulti, initKit, initArp, initGlobal, simulate,
} = simFor(TRITON_RACK);
