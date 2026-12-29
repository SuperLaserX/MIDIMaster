// Peavey DPM V3 and DPM 4: one definition for both (peavey-dpm3.js, peavey-dpm4.js). Bytes and messages: peavey-dpm-data.js; controls:
// -params.js; samples: -samples.js; docs/devices/peavey-dpm.md. What the units do was seen in their own programs, run in an emulator.
import { ask, inTurn } from './black-corporation-kx.js';
import * as D from './peavey-dpm-data.js';
import * as C from './peavey-dpm-params.js';
import { translator } from './peavey-dpm-translate.js';
import { samplesPage } from './peavey-dpm-samples.js';
import { simulate } from './peavey-dpm-sim.js';

const ch = (ctx) => ctx?.channel ?? 0, PER_BANK = 100, OUT_MODE = 174; // (after a change of the output mode the V3 loses what comes within about 40 ms)

export function definition(M, about) {
  const P = D.protocol(M), NAME = M.name, params = C.programParams(M), { toCommon, fromCommon } = translator(M, params);
  const shown = (n) => (M.v3 ? `P${String(n).padStart(3, '0')}` : String(n).padStart(2, '0'));
  const NO_ANSWER = `The ${NAME} did not answer. Check the cables in both directions, its MIDI channel, and that it receives SysEx (${M.v3 ? 'SYSTEMX' : 'SysX'}: RECV).`;
  const get = async (g, msg, take, timeout = 2500) => { try { return await ask(g, msg, (raw) => { const m = P.parse(raw); return m && take(m) ? m : null; }, timeout); } catch (err) { if (err?.cancelled) throw err; throw new Error(NO_ANSWER); } };

  // ------------------------------------------------------------------ reading
  /**
   * The program playing (V3). A request brings the edit buffer, which keeps the last program edited until a change is made: a value that the
   * unit works out itself (117) is that change. CC 64 = 0 goes next: without it the answer can carry a byte that MIDI does not allow.
   */
  const readPlaying = async (g) => { const c = ch(g.ctx); await inTurn(g, [P.value(c, 117, 0), [0xb0 | c, 64, 0]]); return (await get(g, P.askProgram(c, D.PLAYING), (m) => m.kind === 'program')).data; };
  /**
   * V3: requests and stores of one program count within the bank selected. It takes a bank (CC 32) only with these settings, and nothing
   * says which bank is selected: so they are read first, else a program could go to the wrong bank.
   */
  async function banksOpen(g, c = ch(g.ctx)) {
    if (!M.v3) return; const d = await readGlobal(g, c), no = [d[3] & 8 ? '' : 'PROGRAMS is IGNOR', d[297] ? 'the program map is on' : '', d[0] > 1 ? `the mode is MULTI${d[0] - 1}` : ''].filter(Boolean);
    if (no.length) throw new Error(`The ${NAME} selects no bank now: ${no.join(', ')}. Set PROGRAMS to RECEV, the program map to Off and the mode to POLY or OMNI (page Settings). Then try again.`);
  }
  const bankOf = (c, n) => [0xb0 | c, 32, Math.floor(n / PER_BANK)];
  const readProgram = async (g, n, c = ch(g.ctx)) => { if (M.v3) await inTurn(g, [bankOf(c, n)]); return (await get(g, P.askProgram(c, n % PER_BANK), (m) => m.kind === 'program' && m.n === n % PER_BANK)).data; };
  const readKits = async (g, c = ch(g.ctx)) => (await get(g, P.askKits(c), (m) => m.kind === 'kits', 6000)).data;
  const readGlobal = async (g, c = ch(g.ctx)) => (await get(g, P.askGlobal(c), (m) => m.kind === 'global')).data;
  /** Same as far as the unit's receiver keeps it. */
  const same = (kind, a, b) => a?.length === b?.length && a.every((v, i) => v === b[i] || i >= M.taken[kind] || M.spare[kind].includes(i));

  // ------------------------------------------------------------------ writing: what goes, as the unit stores it
  const storeOf = (c, n, d) => (M.v3 ? [bankOf(c, n), P.program(c, 0, d), P.save(c, n % PER_BANK)] : [P.program(c, n, d)]);
  const partOf = (all, n) => all.slice(n * M.size.program, (n + 1) * M.size.program);
  const readAll = async (g) => (await get(g, P.askProgram(ch(g.ctx), D.ALL), (m) => m.kind === 'programs', 60000)).data;
  /** What these messages replace in the unit's memory: key -> {label, data}. */
  function storesOf(msgs) {
    const out = new Map(); let bank = 0, edit = null; const program = (n, data) => out.set(`p${n}`, { kind: 'program', n, label: `program ${shown(n)}`, data });
    for (const raw of msgs) {
      if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 32) bank = raw[2]; const m = P.parse(raw); if (!m) continue;
      if (m.kind === 'program' && M.v3) edit = m.data; else if (m.kind === 'program' && m.n < M.programs) program(m.n, m.data); else if (m.kind === 'save' && edit) program(bank * PER_BANK + m.n, edit);
      else if (m.kind === 'programs' || m.kind === 'bank') for (let n = 0; n < m.data.length / M.size.program; n++) program(n + (m.kind === 'bank' ? m.n * PER_BANK : 0), partOf(m.data, n));
      else if (m.kind === 'kits' || m.kind === 'global') out.set(m.kind, { kind: m.kind, label: m.kind === 'kits' ? 'the drum kits' : 'the settings', data: m.data });
    }
    return out;
  }
  const read = (g, x, c) => (x.kind === 'program' ? readProgram(g, x.n, c) : x.kind === 'kits' ? readKits(g, c) : readGlobal(g, c));
  const write = (c, x) => (x.kind === 'program' ? storeOf(c, x.n, x.data) : [x.kind === 'kits' ? P.kits(c, x.data) : P.global(c, x.data)]);

  const kept = new WeakMap(), keptOf = (ctx) => { const k = ctx.data; if (!kept.has(k)) kept.set(k, { saved: false, undo: [] }); return kept.get(k); };
  async function saveAll(g) {
    const c = ch(g.ctx), out = [], named = (n, d) => g.setSlotName?.('program', Math.floor(n / PER_BANK), n % PER_BANK, D.nameOf(M, d) || '(no name)');
    if (M.v3) { const all = await readAll(g); out.push(P.programs(c, all)); for (let n = 0; n < M.programs; n++) named(n, partOf(all, n)); } else for (let n = 0; n < M.programs; n++) { const d = await readProgram(g, n); out.push(P.program(c, n, d)); named(n, d); }
    out.push(P.kits(c, await readKits(g)), P.global(c, await readGlobal(g)));
    if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name: 'Backup of everything before a store', bytes: D.joined(out), kind: 'sysex', notes: `${NAME}, ${new Date().toLocaleString()}. Send it to put everything back.` }); g.emit?.('library'); }
  }
  async function beforeWrite(api, msgs) {
    const w = storesOf(msgs), { g } = api, k = keptOf(api.ctx); if (!w.size) return true;
    if (msgs.some((raw) => P.parse(raw)?.kind === 'save')) await banksOpen(g);
    if (!k.saved) { api.toast?.(`Saving the ${M.programs} programs, the kits and the settings first. It takes about ${M.v3 ? 40 : 20} seconds.`, 'info', M.v3 ? 40000 : 20000); await saveAll(g); k.saved = true; }
    const was = [], all = M.v3 && w.size > 20 ? await readAll(g) : null; for (const x of w.values()) was.push({ ...x, data: all && x.kind === 'program' ? partOf(all, x.n) : await read(g, x) });
    k.undo.push(was); if (k.undo.length > 20) k.undo.shift(); return true;
  }
  /** The last byte that the DPM 4 does not take from a program: the name of the setting when it matters. */
  function lostValue(x, back) {
    const at = M.size[x.kind] - 1; if (M.v3 && x.kind !== 'kits') return null; if (x.kind === 'global' || x.data[at] === back[at]) return null;
    if (x.kind === 'kits') return `KIT9, piece 32, ${M.v3 ? 'Out' : 'FX2'}`;
    const p = params.find((q) => q.offset === at && !q.dynamic(x.data).hidden); return p ? `${p.group}, ${p.label}` : null;
  }
  /** Reads back what was stored. */
  async function afterSend(api, msgs) {
    const lost = [], unread = [], values = [], w = storesOf(msgs); let all = null; if (M.v3 && w.size > 20) try { all = await readAll(api.g); } catch (err) { if (err?.cancelled) throw err; }
    for (const x of w.values()) {
      try { const d = all && x.kind === 'program' ? partOf(all, x.n) : await read(api.g, x, x.kind === 'global' ? x.data[1] & 15 : undefined); if (!same(x.kind, d, x.data)) lost.push(x.label); else { const v = lostValue(x, d); if (v) values.push(v); } } catch (err) { if (err?.cancelled) throw err; unread.push(x.label); }
    }
    if (values.length) api.toast?.(`The ${NAME} does not take the last value of a dump. Set it on the unit: ${values.slice(0, 3).join('; ')}${values.length > 3 ? ` and ${values.length - 3} more` : ''}.`, 'warn', 12000);
    return { lost, unread };
  }
  /** The messages that write these again. Many programs of the V3 go as its one message with all of them. */
  async function backTo(g, last) {
    const c = ch(g.ctx), some = last.filter((x) => x.kind === 'program'), many = M.v3 && some.length > 20; if (some.length && !many) await banksOpen(g);
    if (!many) return last.flatMap((x) => write(c, x));
    const all = await readAll(g); for (const x of some) all.set(x.data, x.n * M.size.program);
    return [P.programs(c, all), ...last.filter((x) => x.kind !== 'program').flatMap((x) => write(c, x))];
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', needs: 'reply', sends: false, available: (g) => !!g.ctx?.data && keptOf(g.ctx).undo.length > 0,
    run: async (api) => {
      const { undo } = keptOf(api.ctx), last = undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
      const out = await backTo(api.g, last); await inTurn(api.g, out);
      const back = await afterSend(api, out), bad = [...back.lost, ...back.unread]; if (bad.length) {  api.toast(`Not put back: ${bad.join(', ')}. Try again.`, 'bad', 10000); return true; }
      undo.splice(undo.indexOf(last), 1); api.toast(`The last store is undone.${last.some((x) => x.kind === 'program') ? ' Select the program again to hear it.' : ''}`, 'good', 6000); api.g.emit?.('refresh'); return true;
    },
  };

  // ------------------------------------------------------------------ program
  const nameValues = (d, ctx) => Array.from({ length: M.nameLength }, (_, i) => P.value(ch(ctx), i, d[i]));
  const recall = (b, i, ctx) => [...(M.v3 ? [[0xb0 | ch(ctx), 32, b]] : []), [0xc0 | ch(ctx), i]];
  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: M.size.program, init: () => D.initProgram(M), params, sections: C.SECTIONS, groupInfo: C.programInfo(M), layout: C.layoutOf(params), cols: 3, needs: 'sysex', namesFrom: ['program'], notLive: !M.v3,
    name: (d) => D.nameOf(M, d), nameField: { length: M.nameLength, help: `Up to ${M.nameLength} letters, digits, spaces and signs. ${M.v3 ? 'The unit shows it at once; it is stored with the program.' : 'It goes to the unit when you store the program.'}`, get: (d) => D.nameOf(M, d), set: (d, t) => D.setName(M, d, t), ...(M.v3 ? { send: (d, ctx) => nameValues(d, ctx) } : {}) },
    note: M.v3 ? 'Changes play at once and are not stored. Selecting another program loses them.' : 'The DPM 4 has no way to change its sound without storing. Store the program to hear your changes.',
    ...(M.v3 ? {
      fetch: ({ g }) => readPlaying(g),
      sendParam: (p, _v, d, ctx) => Array.from({ length: p.size || 1 }, (_, i) => P.value(ch(ctx), p.offset + i, d[p.offset + i])),
      sendAll: { label: 'Send to the edit buffer', title: 'The whole program; nothing is stored', memory: false, build: (d, ctx) => P.program(ch(ctx), 0, d) },
    } : {
      fetchOnOpen: false,
    }),
    toSyx: (d, ctx) => P.program(ch(ctx), 0, d), fromSyx: (msgs) => itemsOf(msgs).find((x) => x.object === 'program')?.data ?? null,
    actions: [{ label: 'Init', title: `One sawtooth, no effects${M.v3 ? ', into the edit buffer' : '; nothing is sent'}`, ...(M.v3 ? {} : { sends: false }), run: (api) => { const d = D.initProgram(M); api.setData(d); if (M.v3) api.send(P.program(ch(api.ctx), 0, d)); } }, putBack],
    slots: {
      label: 'Programs', banks: M.v3 ? [[0, 'Bank 0 (P000 to P099)'], [1, 'Bank 1 (P100 to P199)']] : [[0, 'Programs']], count: PER_BANK, slotLabel: (b, i) => shown(b * PER_BANK + i), needs: 'reply', recallNeeds: 'pc', storeNeeds: 'reply', writable: () => true, recall,
      fetch: async ({ g, ctx }, b, i) => { await banksOpen(g); const d = await readProgram(g, b * PER_BANK + i); await inTurn(g, recall(b, i, ctx)); return d; },
      ...(M.v3 ? { scanBank: async ({ g }, b, onName) => { const m = await get(g, P.askNames(ch(g.ctx)), (x) => x.kind === 'names', 5000); for (let i = 0; i < PER_BANK; i++) onName(i, D.nameOf(M, m.data, (b * PER_BANK + i) * M.nameLength) || '(no name)'); } } : {}),
      fetchName: async ({ g }, b, i) => D.nameOf(M, await readProgram(g, b * PER_BANK + i)) || '(no name)',
      store: (b, i, ctx, d) => storeOf(ch(ctx), b * PER_BANK + i, d), stored: async ({ g }, b, i, d) => (await banksOpen(g), same('program', await readProgram(g, b * PER_BANK + i), Uint8Array.from(d))),
    },
    generator: { exclude: (p) => p.section === 'combi', ...(M.v3 ? {} : { send: 'none' }) },
    toCommon, fromCommon,
  };

  // ------------------------------------------------------------------ kits and settings: each one message, stored at once
  const writeAction = (kind, what, title, prepare = (d) => d) => ({
    label: `Write to the ${NAME}`, title, needs: 'reply', sends: true,
    run: async (api) => {
      const { g } = api, d = prepare(Uint8Array.from(api.data)), out = write(ch(api.ctx), { kind, data: d });
      if (!(await api.confirm(`Write to the ${NAME}`, `This replaces ${what} in the unit. What is there now is saved first.${kind === 'global' && !M.v3 ? ' The unit sets its MIDI filters to BOTH with it.' : ''}`, 'Write'))) return false;
      if (!(await beforeWrite(api, out))) return false;
      await inTurn(g, out); const back = await afterSend(api, out);
      if (back.lost.length) throw new Error(`The ${NAME} holds other values than were sent. Try again.`); if (back.unread.length) throw new Error(`Sent, but not read back. ${NO_ANSWER}`);
      api.toast(kind === 'global' && d[1] !== ch(api.ctx) ? `Written and read back. Select MIDI channel ${d[1] + 1} in the editor now.` : 'Written and read back.', 'good', 7000); return true;
    },
  });
  const kitParams = C.kitParams(M), kits = {
    key: 'kits', page: 'Drum kits', icon: '▦', label: 'Drum kits', size: M.size.kits, init: () => new Uint8Array(M.size.kits), params: kitParams, sections: C.KIT_SECTIONS, layout: C.layoutOf(kitParams), cols: 3, name: () => '', needs: 'sysex', mainlib: false, notLive: true,
    note: 'Each piece sounds from the key above the piece before it up to its top key. A program plays a kit when its wave is KIT0 to KIT9.',
    fetch: ({ g }) => readKits(g), toSyx: (d, ctx) => P.kits(ch(ctx), d), fromSyx: (msgs) => msgs.map((r) => P.parse(r)).find((m) => m?.kind === 'kits')?.data ?? null,
    actions: [writeAction('kits', 'the 10 drum kits', 'Store the 10 kits in the unit, and read them back'), putBack],
  };
  /** The unit must go on taking SysEx, else the editor has no way back. */
  const open = (d) => { if (M.v3) d[3] |= 1; else d[4] = 1; return d; };
  const globalParams = C.globalParams(M), settings = {
    key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: M.size.global, init: () => { const d = open(new Uint8Array(M.size.global)); if (M.v3) d[12] = 2; else { d[0x2ad] = 1; d.fill(255, 0x1c, 0x1c + 320); for (let s = 0; s < 10; s++) d.fill(127, 0x2c + 32 * s, 0x3c + 32 * s); } return d; },
    params: globalParams, sections: C.globalSections(M), layout: C.layoutOf(globalParams), cols: 3, name: () => '', needs: 'sysex', mainlib: false, notLive: true, namesFrom: ['program'],
    fetch: ({ g }) => readGlobal(g), toSyx: (d, ctx) => P.global(ch(ctx), d), fromSyx: (msgs) => msgs.map((r) => P.parse(r)).find((m) => m?.kind === 'global')?.data ?? null,
    actions: [writeAction('global', 'the settings', 'Store the settings in the unit, and read them back', open), putBack],
  };

  // ------------------------------------------------------------------ files and dumps
  function itemsOf(msgs) {
    return msgs.flatMap((raw, k) => {
      const m = P.parse(raw);
      const one = (key, label, data, msg) => ({ key, label, name: D.nameOf(M, data), object: 'program', data, msgs: [msg] });
      if (m?.kind === 'program') { return [one(`p${k}`, M.v3 ? 'Program' : `Program ${shown(m.n)}`, m.data, raw)]; }
      if (m?.kind === 'programs' || m?.kind === 'bank') return Array.from({ length: m.data.length / M.size.program }, (_, n) => { const d = partOf(m.data, n); return one(`p${k}n${n}`, `Program ${shown(n + (m.kind === 'bank' ? m.n * PER_BANK : 0))}`, d, P.program(m.ch, 0, d)); });
      if (m?.kind === 'kits' || m?.kind === 'global') return [{ key: `${m.kind}${k}`, label: m.kind === 'kits' ? 'Drum kits' : 'Settings', name: '', object: m.kind, data: m.data, msgs: [raw] }];
      return [];
    });
  }
  const step = (label, group, bytes, take, more = {}) => ({ entry: group, group, label, bytes, expect: 1, timeout: 2500, quiet: 200, retry: 1, accept: (raw) => { const m = P.parse(raw); return !!m && take(m); }, ...more });
  const fullDump = [
    ...(M.v3 ? [step('200 programs', 'Programs', (ctx) => P.askProgram(ch(ctx), D.ALL), (m) => m.kind === 'programs', { seconds: 31, timeout: 60000 })] // (one message, and the unit takes it back)
      : Array.from({ length: M.programs }, (_, n) => step(`Program ${shown(n)}`, 'Programs', (ctx) => P.askProgram(ch(ctx), n), (m) => m.kind === 'program' && m.n === n, { seconds: 0.18 }))),
    step('Drum kits', 'Drum kits', (ctx) => P.askKits(ch(ctx)), (m) => m.kind === 'kits', { seconds: M.v3 ? 1.7 : 2.1, timeout: 6000 }),
    step('Settings', 'Settings', (ctx) => P.askGlobal(ch(ctx)), (m) => m.kind === 'global', { seconds: 0.5 }),
  ];

  const TEXT = {
    program: (m) => (M.v3 ? 'a program (for the edit buffer)' : `program ${shown(m.n)}`), programs: () => 'all programs', kits: () => 'drum kits', global: () => 'settings', samples: () => 'the list of samples', names: () => 'the names of all programs', save: (m) => `store the edit buffer as program ${m.n} of the bank`, bank: (m) => `the programs of bank ${m.n}`,
    value: (m) => `value ${m.n} = ${m.data}`, ask: (m) => `request for ${{ programs: 'all programs', playing: 'the edit buffer', program: `program ${m.n}`, global: 'the settings', kits: 'the drum kits', samples: 'the list of samples', names: 'the names' }[m.what]}`,
  };
  const DATA = ['program', 'programs', 'bank', 'kits', 'global'], mine = (raw) => P.parse(raw), sds = (raw) => raw[0] === 0xf0 && raw[1] === 0x7e && [1, 2, 3, 0x7c, 0x7d, 0x7e, 0x7f].includes(raw[3]);
  const def = {
    simulate: () => simulate(M), coverage: about.coverage, sysex: { manufacturer: [0, 0, 0x1b], deviceIdDefault: 0 }, deviceId: false,
    gapAfter: (b) => { const m = P.parse(b); return !m ? ((b[0] & 0xf0) === 0xc0 ? 60 : 0) : m.kind === 'program' ? 150 : m.kind === 'save' ? 60 : DATA.includes(m.kind) ? 400 : m.kind === 'value' ? (m.n === OUT_MODE ? 80 : 2) : 0; },
    link: () => ({ key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'Everything works here. Reading needs a cable from its MIDI OUT.' }),
    unitSetup: about.unitSetup, midiNotes: about.midiNotes,
    isOwn: P.isOwn, describe: (raw) => { const m = mine(raw); return m ? `${NAME} ${TEXT[m.kind](m)}` : P.isOwn(raw) ? `${NAME} message` : null; },
    recognise: (raw) => DATA.includes(mine(raw)?.kind), isRequest: (raw) => mine(raw)?.kind === 'ask' || (sds(raw) && raw[3] === 3),
    skipOnSend: (raw) => { const m = mine(raw); return m ? (m.kind === 'samples' || m.kind === 'names' ? 'the unit makes this list itself' : null) : P.isOwn(raw) ? `not a message that the ${NAME} knows` : raw[0] === 0xf0 && !sds(raw) ? `not a message of the ${NAME}` : null; },
    prefer: (msgs) => (msgs.some((m) => P.isOwn(m)) ? 2 : 0.5), deviceIds: [M.id], libraryItems: itemsOf, sendItems: true, beforeWrite, afterSend, objects: [program, kits, settings], pages: [samplesPage(M)], fullDump,
    requests: [...(M.v3 ? [{ label: 'The edit buffer', bytes: (ctx) => [P.value(ch(ctx), 117, 0), [0xb0 | ch(ctx), 64, 0], P.askProgram(ch(ctx), D.PLAYING)], needs: 'reply' }] : []), { label: 'Settings', bytes: (ctx) => P.askGlobal(ch(ctx)), needs: 'reply' }, { label: 'Drum kits', bytes: (ctx) => P.askKits(ch(ctx)), needs: 'reply' }],
  };
  return { def, test: { M, P, same, storesOf, storeOf, beforeWrite, afterSend, putBack, saveAll, readProgram, readKits, readGlobal, itemsOf, lostValue } };
}
