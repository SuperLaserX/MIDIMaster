// The Pattern page (def.groove) of the MFB Tanzmaus and Tanzbär Lite: one drum grid over the patterns of the editor's copy. The unit sends a bank of 16
// patterns only from its panel and takes single ones, so the edits wait here until Send stores them (mfb-tanz-def.js).
import * as D from './mfb-tanz-data.js';

const byte = (v, dflt, max) => (Number.isFinite(v) ? D.clamp(v, 0, max) : dflt);
const word = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
/** notes: the note of each track. */
export function toModel(M, d, notes, { channel = 9, tempo = 120 } = {}) {
  const T = d[M.scale] || 6, events = [];
  for (const t of M.tracks) for (const s of D.upTo(D.lengthOf(M, d))) { const vel = D.levelOf(t, d, s); if (vel) events.push({ part: 'D', tick: s * T, note: notes[t.index], vel, gate: Math.max(1, T >> 1), flam: d[D.flamAt(M, t, s)] & 15 }); }
  return { name: '', ppq: 24, length: D.lengthOf(M, d) * T, timeSig: [4, 4], tempo, swing: 0.5, scale: d[M.scale], parts: [{ key: 'D', label: 'Drums', kind: 'drum', channel, kit: 'tracks', vel: 100 }], events: events.sort((a, b) => a.tick - b.tick || a.note - b.note) };
}
/** The page's pattern into the bytes; sounds, LFOs, mutes and last steps stay. -> { bytes, dropped } */
export function fromModel(M, d, m, notes) {
  const out = Uint8Array.from(d), T = out[M.scale] || 6, steps = m.length > 16 * T ? 32 : 16, set = new Map(); let dropped = 0;
  out[M.both] = steps === 32 ? 1 : 0;
  for (const e of m.events) {
    if (e.note === undefined || e.ctl !== undefined) continue;
    const t = M.tracks[notes.indexOf(e.note)], s = Math.round(e.tick / T); if (!t || s < 0 || s >= steps) { dropped += 1; continue; }
    const k = `${t.index}:${s}`; if (set.has(k)) { dropped += 1; if (set.get(k).vel >= (e.vel ?? 100)) continue; } set.set(k, { t, s, vel: e.vel ?? 100, flam: byte(e.flam, 0, 15) });
  }
  for (const t of M.tracks) for (const s of D.upTo(steps)) {
    const e = set.get(`${t.index}:${s}`), v = e ? Math.max(1, Math.min(127, Math.round(e.vel))) : 0;
    if (D.levelOf(t, out, s) !== v) D.setLevel(t, out, s, v);
    if (e) out[D.flamAt(M, t, s)] = e.flam;
  }
  if (M.model === 5) for (const s of D.upTo(steps)) { const [oh, hh] = M.tracks.slice(9); if (D.levelOf(oh, out, s) && D.levelOf(hh, out, s)) { D.setLevel(hh, out, s, 0); dropped += 1; } } // the unit's panel allows one of the two
  return { bytes: D.sealed(M, out, d[0]), dropped };
}

/** U: { stateOf(g), patternAt(st, n), readBank(api, b), sendAll(api), notes(ctx) -> of the tracks, chans(ctx) -> their channels } */
export function groove(M, U) {
  let shown = null; // the pickers get no api: the state of the device whose pages are open
  const open = (api) => { shown = U.stateOf(api.g); return shown; }, place = (b, i) => Number(b) * D.SLOTS + i;
  const model = (api, st, n) => { st.place = n; return toModel(M, U.patternAt(st, n), U.notes(api.g.ctx), { channel: U.chans(api.g.ctx)[0], tempo: st.tempo }); };
  const known = (st, n) => st?.copy.has(n) || st?.edits.has(n);
  const reload = (g) => g.emit?.('groove-batch', { reload: true });
  return {
    pages: ['pattern'], ppq: 24, noteOctave: -1, kitsLocal: true, parts: [{ key: 'D', label: 'Drums', kind: 'drum' }],
    kits: (_k, api) => { const notes = U.notes(api?.g?.ctx); return { key: 'tracks', label: 'Tracks', map: M.tracks.map((t) => ({ note: notes[t.index], pad: t.key, label: t.name, sound: '' })) }; },
    patterns: {
      label: 'Pattern', banks: D.upTo(D.BANKS).map((b) => [b, `Bank ${b + 1}`]), count: D.SLOTS, writable: () => true,
      slotLabel: (b, i) => { const n = place(b, i); return known(shown, n) ? `${i + 1}: ${D.patternWord(M, U.patternAt(shown, n))}` : String(i + 1); },
      empty: () => toModel(M, D.initPattern(M), U.notes(null)),
      open: (api, b, i) => model(api, open(api), place(b, i)),
      read: async (api, b, i) => { const st = open(api); await U.readBank(api, Number(b)); st.edits.delete(place(b, i)); reload(api.g); return model(api, st, place(b, i)); },
      keep: (api, b, i, p) => {
        const st = open(api), n = place(b, i), was = U.patternAt(st, n), r = fromModel(M, was, p, U.notes(api.g.ctx)); if (p.tempo) st.tempo = p.tempo;
        if (r.bytes.some((x, k) => x !== was[k])) { st.edits.set(n, r.bytes); api.g.emit?.('groove-batch'); }
        const said = r.dropped ? `${n}:${r.dropped}` : ''; if (said && said !== st.said) api.toast?.(`Not kept: ${word(r.dropped, 'hit')} outside the steps, or twice on one.`, 'warn', 5000); st.said = said;
      },
      itemKey: (b, i) => `p${place(b, i)}`,
      write: async (api, b, i, p) => { api.g.def?.groove?.patterns.keep(api, b, i, p); return (await U.sendAll(api)) ?? []; },
      grids: D.SCALES.map(([v, x]) => [v, x]), lengthTicks: true, lengths: (p) => { const T = p.scale || 6; return [[16 * T, '16 steps (A)'], [32 * T, '32 steps (A and B)']]; },
      limits: { grid: 1, length: 32 * 12, velocity: [1, 127], maxGate: 12 },
      noteFields: [{ key: 'flam', label: 'Flam', options: D.FLAMS.map((x, i) => [i, x]), default: 0, help: 'More hits after the first, each softer' }],
      getTitle: () => 'Read the bank from the unit; this pattern as it is there',
      note: `A hit goes to the nearest step. Loudness: accents 1 to 4 are ${D.levelsText(M)}. Scale, last steps, mutes and the sounds of each step are on the Pattern steps page.`,
    },
    batch: {
      refreshLabel: 'Read a bank', refreshTitle: 'Read the bank of the pattern shown', sendLabel: 'Send', note: 'Stores each changed pattern in the unit. Stop it first: it takes no pattern while it plays',
      pending: (api) => { const st = U.stateOf(api.g); return [...st.edits.keys()].sort((a, b) => a - b).map((n) => ({ key: `p${n}`, label: U.slotText(n), detail: D.patternWord(M, st.edits.get(n)), undo: () => { st.edits.delete(n); reload(api.g); } })); },
      send: (api) => U.sendAll(api), refresh: async (api) => { const st = open(api); await U.readBank(api, (st.place ?? 0) >> 4); },
      age: (api) => { const st = U.stateOf(api.g), banks = [...st.at.entries()].sort((a, b) => a[0] - b[0]); return banks.length ? { text: `Read: ${banks.map(([b]) => `bank ${b + 1}`).join(', ')}`, title: 'Changes made on the unit since then are not here' } : null; },
      empty: (api) => (U.stateOf(api.g).copy.size ? null : 'No bank read yet. Read a bank, or draw a new pattern.'),
    },
    transport: {
      tempo: { min: 30, max: 300, step: 1 }, clock: 'always', stop: () => [[0xfc]], cont: () => [[0xfb]],
      start: (ctx) => { const n = shown?.place; return [...(n >= 0 ? [U.select(ctx, n)] : []), [0xfa]]; },
      unitNote: `The ${M.name} plays the pattern as it is stored, not the changes here. MIDI clock receive must be on (Setup, Step 6).`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${M.name} plays`, channel: () => U.chans(shown?.g?.ctx)[0],
      note: `Plays the sounds of the ${M.name} over MIDI, with the notes on the MIDI setup page. The sounds of each step, flams, LFOs, mutes and last steps are not heard.`,
      prepare: async (api) => { const c = U.chans(api.g.ctx), off = M.tracks.filter((t) => c[t.index] !== c[0]); if (off.length) api.toast(`Not heard: ${off.map((t) => t.name).join(', ')}. They are on another MIDI channel than the ${M.tracks[0].name}.`, 'warn', 6000); return false; },
    },
    record: { live: true, trRec: true },
  };
}
