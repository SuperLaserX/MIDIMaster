// Novation Circuit and Circuit Tracks: one editor, from the maker's reference guides. Their programs were not opened: fromDocs.
//
// F0 00 20 29 01 <60 Circuit, 64 Circuit Tracks> <command> ... F7
//   00 <0 or 1: synth> 00 <340 bytes>      the patch a synth plays      40 <0 or 1>   ask for it (the answer comes on USB only)
//   01 <0-63> 00 <340 bytes>               a patch straight into memory
// A stored patch is read by selecting it (Program Change on the synth's channel) and asking for the patch that plays.
// Every other setting is a CC or NRPN: synths on channels 1 and 2, drums on 10, effects and mixer on 16.

import { startTransfer } from '../generic/dumpjob.js';
import { liveTable, listener, messages, lowest, highest } from './cc-live.js';
import { ROWS, RESERVED, PSIZE, NAME, range, drumRows, projectRows } from './novation-circuit-data.js';
import { circuitTranslator } from './novation-circuit-translate.js';

const SLOTS = 64, WHOLE = 350, wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const patchName = (d) => String.fromCharCode(...d.subarray(0, NAME)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const putText = (d, t) => { const o = Uint8Array.from(d); for (let i = 0; i < NAME; i++) { const c = String(t).charCodeAt(i); o[i] = c >= 32 && c < 127 ? c : 32; } return o; };

export const PARAMS = ROWS.map(([offset, section, group, label, x]) => {
  const { cc, nrpn, flag, fade, def, min, max, ...rest } = x;
  const p = { key: `p${offset}${x.shift !== undefined ? `.${x.shift}` : ''}`, offset, section, group, label, ...rest, ...(x.options ? {} : { min: lowest(x), max: highest(x) }), where: x };
  return p;
});
/** The patch of the guide's table, named Init. */
export function initPatch() {
  const d = new Uint8Array(PSIZE);
  for (const [b, , , , x] of ROWS) if (x.shift === undefined) d[b] = x.def ?? 0;
  return putText(d, 'Init');
}
const LIVE = PARAMS.filter((p) => p.where.cc !== undefined || p.where.nrpn).map((p) => ({ ...p.where, key: p.key, at: p.offset }));
const FLAGS = PARAMS.filter((p) => p.where.flag !== undefined), FADES = PARAMS.filter((p) => p.where.fade !== undefined);
const FLAG_ROW = { key: 'flags', nrpn: [0, 122] }, FADE_ROW = { key: 'fades', nrpn: [0, 123] };
/** The messages that set one value of a synth on its channel; none for what only a whole patch carries. */
function valueMessages(p, v, ch) {
  const w = p.where;
  if (w.flag !== undefined) return messages(FLAG_ROW, w.flag + v, ch);
  if (w.fade !== undefined) return messages(FADE_ROW, w.fade + v, ch);
  return w.cc !== undefined || w.nrpn ? messages(w, v, ch) : null;
}
/** A value the unit or a controller sent, put into the patch d (changed in place). */
export function applyValue(d, { row, v }) {
  if (row === FLAG_ROW) { const p = FLAGS.find((x) => v === x.where.flag || v === x.where.flag + 1); if (!p) return false; const bit = 1 << p.shift; d[p.offset] = v === p.where.flag ? d[p.offset] & ~bit : d[p.offset] | bit; return true; }
  if (row === FADE_ROW) { const p = FADES.find((x) => v >= x.where.fade && v < x.where.fade + 4); if (!p) return false; d[p.offset] = (d[p.offset] & 0xcf) | ((v - p.where.fade) << 4); return true; }
  d[row.at] = Math.max(lowest(row), Math.min(highest(row), v));
  return true;
}
const SYNTH_ROWS = [...LIVE, FLAG_ROW, FADE_ROW];

/** model: { id, name, product, tracks (Circuit Tracks), unitSetup } */
export function circuit({ id, name, product, tracks = false, unitSetup }) {
  const HEAD = [0xf0, 0x00, 0x20, 0x29, 0x01, product], starts = (raw) => !!raw && raw.length > 7 && HEAD.every((b, i) => raw[i] === b);
  /** The command of a whole message of the unit, or null. */
  const kindOf = (raw) => {
    if (!starts(raw) || raw.at(-1) !== 0xf7) return null;
    const k = raw[6], n = raw.length;
    if (k === 0) return n === WHOLE && raw[7] < 2 ? 0 : null;
    if (k === 1) return n === WHOLE && raw[7] < SLOTS ? 1 : null;
    return k === 0x40 && n === 9 && raw[7] < 2 ? k : null;
  };
  const M = {
    patch: (part, d) => [...HEAD, 0, part, 0, ...Array.from(d.subarray(0, PSIZE), (b) => b & 127), 0xf7],
    store: (i, d) => [...HEAD, 1, i, 0, ...Array.from(d.subarray(0, PSIZE), (b) => b & 127), 0xf7],
    ask: (part) => [...HEAD, 0x40, part, 0xf7],
  };
  const patchOf = (raw) => Uint8Array.from(raw.slice(9, 9 + PSIZE));
  // ---------------------------------------------------------------- channels: fixed on the Circuit, set in Setup View on the Circuit Tracks
  const CH = { synth1: 0, synth2: 1, drums: 9 };
  const channels = (ctx) => (tracks ? { ...CH, ...(ctx?.settings?.circuit || {}) } : CH);
  const synthCh = (part) => (ctx) => channels(ctx)[part ? 'synth2' : 'synth1'] & 15;
  const channelAction = {
    label: 'MIDI channels', title: 'Tell the editor which channels the unit uses, when they are not 1, 2 and 10',
    run: async (api) => {
      const now = channels(api.ctx), options = range(15).map((i) => ({ value: String(i), label: String(i + 1) }));
      const f = await api.form('MIDI channels', [['synth1', 'Synth 1'], ['synth2', 'Synth 2'], ['drums', 'Drums']].map(([key, label]) => ({ key, label, type: 'select', value: String(now[key]), options })), 'Use', 'Give the channels that Setup View shows on the unit.');
      if (!f) return;
      const pick = (k) => Math.max(0, Math.min(14, Number(f[k]) || 0));
      api.g.host.device.update({ circuit: { synth1: pick('synth1'), synth2: pick('synth2'), drums: pick('drums') } });
    },
  };
  const more = tracks ? [channelAction] : [];

  // ---------------------------------------------------------------- the memory: select, wait, ask; what a store replaces is kept first
  const PAUSE = 30; // the guides: 10 ms for the patch to load, 20 ms between messages
  const select = (part, i, ctx) => [0xc0 | synthCh(part)(ctx), i];
  const readStored = async (api, part, i) => { await api.g.client.send(select(part, i, api.ctx)); await wait(PAUSE); return api.request(M.ask(part), (raw) => kindOf(raw) === 0 && raw[7] === part, patchOf); };
  const kept = { saved: new Set(), last: null };
  /** def.beforeWrite: the patches that these messages replace go into the Branch Library first; the synth gets its sound back after. */
  async function beforeWrite(api, msgs, { dumpAsked } = {}) {
    const at = [...new Set(msgs.filter((m) => kindOf(m) === 1).map((m) => m[7]))];
    if (!at.length) return true;
    const old = [];
    try {
      const playing = await api.request(M.ask(0), (raw) => kindOf(raw) === 0 && raw[7] === 0, patchOf);
      const got = at.length < 4 ? true : null;
      if (got) for (const i of at) old.push({ i, m: M.store(i, await readStored(api, 0, i)) });
      else if (!(await startTransfer(api.g, { title: `Copying ${at.length} patches first`, direction: 'read', done: () => null, stopped: 'Stopped. Nothing was stored.', run: async (io) => {
        for (const [k, i] of at.entries()) {
          if (io.signal?.aborted) return false;
          io.progress(k, at.length, `Patch ${i + 1}`);
          let raw = null;
          for (let t = 0; t < 3 && !raw; t++) { io.send(select(0, i, api.ctx)); await wait(PAUSE); const w = io.waitFor((r) => kindOf(r) === 0 && r[7] === 0, 2000); io.send(M.ask(0)); raw = await w; }
          if (!raw) throw new Error(`No answer for patch ${i + 1}.`);
          old.push({ i, m: M.store(i, patchOf(raw)) });
        }
        return true;
      } }))) { await api.g.client.send(M.patch(0, playing)); return false; }
      await api.g.client.send(M.patch(0, playing));
    } catch (err) {
      if (err?.cancelled) throw err;
      if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
    }
    kept.last = old.length ? old.map((x) => x.m) : null;
    const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.i));
    if (fresh.length && api.g?.host?.library?.put) {
      try {
        await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${fresh.length > 1 ? `${fresh.length} patches` : `patch ${fresh[0].i + 1}`} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => x.m)), kind: 'sysex', notes: `${name}, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
        for (const x of fresh) kept.saved.add(x.i);
        api.g.emit?.('library');
      } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
    }
    return true;
  }
  const putBack = {
    label: 'Put back', title: 'Stores again what the last store replaced', available: () => !!kept.last,
    run: async (api) => {
      const back = kept.last;
      if (!back || !(await api.confirm('Put back', `Store again what the last store replaced (${back.length === 1 ? 'one patch' : `${back.length} patches`})?`, 'Put back'))) return false;
      for (const m of back) await api.g.client.send(m);
      kept.last = null;
      api.toast('What was there before the last store is back.', 'good');
      api.g.emit?.('refresh');
      return false;
    },
  };

  // ---------------------------------------------------------------- the two synths
  const TR = circuitTranslator({ id, initPatch, patchName, putText, params: PARAMS });
  const matrixRows = (group, n) => ({ group, wide: true, rows: range(n).map((i) => { const row = group === 'Mod matrix' ? String(i + 1) : 'ABCD'[i]; return { label: row, keys: PARAMS.filter((p) => p.group === group && p.row === row).map((p) => p.key) }; }) });
  const groups = [...new Set(PARAMS.map((p) => p.group))];
  const isPatch = (raw) => [0, 1].includes(kindOf(raw));
  const synth = (part) => {
    const ch = synthCh(part), take = listener(SYNTH_ROWS, (_r, ctx) => ch(ctx)), label = `Synth ${part + 1}`;
    return {
      key: `synth${part + 1}`, page: label, icon: part ? '◇' : '◆', label: `${label} patch`, size: PSIZE, autoLoad: true, init: initPatch, cols: 3, name: patchName,
      params: [...PARAMS.map(({ where, ...p }) => ({ ...p, send: (v, ctx, d) => valueMessages({ ...p, where }, v, ch(ctx)) ?? M.patch(part, d) })),
        ...RESERVED.map((b) => ({ key: `r${b}`, offset: b, section: 'voice', group: 'Reserved', label: `Byte ${b}`, min: 0, max: 127, readOnly: true, hidden: true, generator: false, send: () => null }))],
      nameField: { length: NAME, get: patchName, set: putText, help: 'Kept in the patch. The unit does not show it' },
      sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'mix', label: 'Mixer and filter' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs' }, { key: 'mod', label: 'Mod matrix' }, { key: 'fx', label: 'Effects' }, { key: 'macro', label: 'Macros' }, { key: 'voice', label: 'Voice' }],
      layout: [...groups.map((group) => (group === 'Mod matrix' ? matrixRows(group, 20) : /^Macro/.test(group) ? { ...matrixRows(group, 4) } : { group })), { group: 'Reserved' }],
      groupInfo: { 'Mod matrix': { note: 'Source 1 times source 2 times Depth goes to the destination.' }, 'Macro 1': { note: 'Each macro knob moves up to four settings, between its start and end positions.' } },
      note: `Changes are heard at once and are not stored: use Store on a patch to keep them. The ${name} answers on USB only.`,
      request: () => M.ask(part), match: (raw) => kindOf(raw) === 0 && raw[7] === part, decode: patchOf,
      sendAll: { label: `Send to ${label}`, title: 'Send the whole patch to this synth (heard at once, not stored)', memory: false, build: (d) => M.patch(part, d) },
      toSyx: (d) => M.patch(0, d), // the guide's form for a file of one patch: synth 1
      fromSyx: (msgs) => { const m = msgs.find(isPatch); return m ? patchOf(m) : null; },
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === 0) return raw[7] === part ? patchOf(raw) : null;
        const got = take(raw, ctx);
        if (!got.length) return null;
        const o = Uint8Array.from(d);
        return got.map((x) => applyValue(o, x)).some(Boolean) ? o : null;
      },
      actions: [{ label: 'Init', title: 'Start from a plain sawtooth (not sent until you change something or press Send)', run: (api) => api.setData(initPatch()) }, putBack, ...more],
      slots: {
        label: 'Patches', banks: [[0, 'Patches']], count: () => SLOTS, slotLabel: (_b, i) => String(i + 1), name: patchName,
        recall: (_bank, i, ctx) => [select(part, i, ctx)],
        fetch: (api, _bank, i) => readStored(api, part, i), namesSwitch: true, // (it sends only the patch that a part plays)
        store: (_bank, i, _ctx, d) => M.store(i, d),
      },
      generator: true, toCommon: TR.toCommon, fromCommon: TR.fromCommon,
    };
  };

  // ---------------------------------------------------------------- drums, effects and mixer: MIDI sets them, nothing reads them
  const drums = liveTable(drumRows((ctx) => channels(ctx).drums)), project = liveTable(projectRows(tracks)), P = tracks ? 'project' : 'session';
  for (const p of project.params) if (p.also) { const own = p.send, also = p.also; delete p.also; p.send = (v, ctx) => [...own(v, ctx), ...messages({ nrpn: also }, v, 15)]; p.help = `The guides print NRPN ${also.join(':')} here, out of the order of the others: 2:69 is sent too`; }
  const page = (key, icon, label, T, note, extra = {}) => ({
    key, mainlib: false, page: label, icon, label, size: T.size, init: T.init, params: T.params, cols: 3, fetchOnOpen: false,
    layout: T.groups.map((group) => ({ group })), note,
    sendAll: { label: 'Send all', title: `Send every value of this page (heard at once, kept only when you save the ${P} on the unit)`, memory: false, build: (d, ctx) => T.params.flatMap((p) => p.send((d[p.offset] << 8) | d[p.offset + 1], ctx)) },
    receive: T.receiver(), ...extra,
  });
  const NOT_READ = `MIDI cannot read these values: the page starts from usual ones, and a change sends that value alone. Save the ${P} on the unit to keep them.`;
  const DRUM_NOTES = [60, 62, 64, 65];
  const objects = [
    synth(0), synth(1),
    page('drums', '◉', 'Drums', drums, NOT_READ, { sectionless: undefined, actions: [...DRUM_NOTES.map((n, i) => ({ label: `Play drum ${i + 1}`, title: `Note ${n} on the drum channel`, run: (api) => { const c = channels(api.ctx).drums; api.send([0x90 | c, n, 100]); setTimeout(() => api.send([0x80 | c, n, 0]), 120); } })), ...more] }),
    page('project', '≋', 'Effects and mixer', project, NOT_READ),
  ].map((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)));

  // ---------------------------------------------------------------- demo mode: a unit in memory
  function simulate() {
    const words = ['Round bass', 'Square lead', 'Slow sweep', 'Deep sub', 'Noise drop', 'Ring bell', 'Acid line', 'Fifth stack'];
    const make = (i) => {
      const d = initPatch();
      d[36] = i % 14; d[45] = (i * 3) % 14; d[55] = (i * 37) % 128; d[64] = 40 + ((i * 29) % 88); d[66] = (i * 17) % 100; d[68] = 64 + ((i * 13) % 60); d[70] = (i * 11) % 60; d[73] = 20 + ((i * 7) % 90); d[102] = (i * 23) % 90;
      return putText(d, `${words[i % 8]} ${i + 1}`);
    };
    const st = { mem: range(SLOTS).map(make), edit: [make(0), make(1)], drums: drums.init(), project: project.init(), channels: { ...CH } };
    const takes = [0, 1].map((p) => listener(SYNTH_ROWS, () => st.channels[p ? 'synth2' : 'synth1'])), D = listener(drums.rows, () => st.channels.drums), S = listener(project.rows, () => 15);
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0, ch = m[0] & 15;
        if (s === 0xc0) { for (const p of [0, 1]) if (ch === st.channels[p ? 'synth2' : 'synth1'] && m[1] < SLOTS) st.edit[p] = Uint8Array.from(st.mem[m[1]]); return []; }
        if (s === 0xb0) {
          for (const p of [0, 1]) for (const x of takes[p](m)) applyValue(st.edit[p], x);
          for (const x of D(m)) drums.set(st.drums, x.row.key, x.v);
          for (const x of S(m)) project.set(st.project, x.row.key, x.v);
          return [];
        }
        const k = kindOf(m);
        if (k === 0x40) return [M.patch(m[7], st.edit[m[7]])];
        if (k === 0) st.edit[m[7]] = patchOf(m);
        if (k === 1) st.mem[m[7]] = patchOf(m);
        return m[0] === 0xf0 && !starts(m) && m[1] !== 0x7e && m[1] !== 0x7f ? null : [];
      },
    };
  }

  const labelOf = (raw) => ({ 0: () => `Synth ${raw[7] + 1} patch`, 1: () => `Patch ${raw[7] + 1}` }[kindOf(raw)]?.() ?? null);
  let playing = null; // what synth 1 plays, read as the first step of a complete dump, which selects every patch on it
  return {
    coverage: `Edits every value of the synth patches, the drums, the effects and the mixer, and reads and stores the 64 patches. Built from the maker's reference guides, not checked with the unit's own program or on hardware. The guides give no names for the macro destinations, the sync rates, the categories and the genres: numbers here. Patterns, samples and ${P}s have no published format and are not edited.`,
    fromDocs: true, deviceId: false, identity: false,
    sysex: { manufacturer: [0x00, 0x20, 0x29], model: product },
    unitSetup, minGap: 2,
    gapAfter: (m) => (kindOf(m) === 1 ? 60 : kindOf(m) !== null ? 20 : (m[0] & 0xf0) === 0xc0 ? PAUSE : 0),
    recognise: (raw) => kindOf(raw) !== null, isOwn: starts, isRequest: (raw) => kindOf(raw) === 0x40,
    describe: (raw) => (kindOf(raw) === 0x40 ? `${name} request: synth ${raw[7] + 1} patch` : labelOf(raw) ? `${name} ${labelOf(raw)}` : null),
    skipOnSend: (raw) => (starts(raw) && kindOf(raw) === null ? 'it is no message of the guide' : null),
    simulate, beforeWrite,
    libraryItems: (msgs) => msgs.map((m, i) => (isPatch(m) ? { key: String(i), label: labelOf(m), msgs: [m], name: patchName(patchOf(m)), object: 'synth1', data: patchOf(m) } : null)).filter(Boolean),
    objects,
    requests: [{ label: 'Synth 1 patch', bytes: () => M.ask(0) }, { label: 'Synth 2 patch', bytes: () => M.ask(1) }],
    fullDump: [
      { label: 'Synth 1 patch', request: undefined, bytes: () => M.ask(0), expect: 1, accept: (raw) => kindOf(raw) === 0 && raw[7] === 0 },
      ...range(SLOTS).map((i) => ({ label: `Patch ${i + 1}`, entry: 'Patches', group: 'Patches', bytes: (ctx) => [select(0, i, ctx), M.ask(0)], expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => kindOf(raw) === 0 && raw[7] === 0 })),
    ].map(({ request, ...s }) => s),
    // the answers are all "patch that plays": saved as patches of the memory; synth 1 then gets back what it played
    afterFullDump: async ({ results, send }) => {
      playing = null;
      for (const r of results) {
        const n = /^Patch (\d+)$/.exec(r.label);
        if (!n) { if (r.label === 'Synth 1 patch' && r.messages?.length) playing = r.messages[0]; continue; }
        r.messages = (r.messages || []).map((m) => (kindOf(m) === 0 ? Uint8Array.from(M.store(Number(n[1]) - 1, patchOf(m))) : m));
      }
      if (playing) await send(Array.from(playing));
    },
    midiNotes: [tracks ? 'Synth 1 receives on channel 1, synth 2 on 2, the drums on 10 (Setup View); effects and mixer on 16.' : 'Synth 1 receives on channel 1, synth 2 on 2, the drums on 10, effects and mixer on 16.', `A program change 0-63 selects a synth patch; on channel 16 it selects a ${P}, 64 and up at the end of the pattern.`],
    _test: { M, kindOf, drums, project, channels },
  };
}
