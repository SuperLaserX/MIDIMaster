// The Pattern page of the MC-909 (roland-mc909-common.js): a 16-part pattern written, played and recorded here. The unit has no messages for
// its patterns: they go to it as a Standard MIDI File over its USB drive (Import SMF), and come back the same way (Save As SMF). The file starts
// with the sound, level, pan, key shift and reverb send of each part, as the unit writes them itself.

import { h, clear, toast, shortNote, confirmDialog } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';
import { saveFile, openFile, showReport } from '../generic/views/groove-common.js';
import { emptyPattern, smfToPattern, readSmfTicks, barTicks, partEvents, isNote, isCtl } from '../generic/groove/model.js';
import { writeSmf } from '../../core/midi/smf.js';

const PPQ = 480; // the unit's own resolution
const MAX_BARS = 998;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** The controllers the unit's knobs send and its sequencer records (Transmit Patch Edit Type TYPE-CC). */
export const CONTROLS = [
  [1, 'Modulation'], [7, 'Part level'], [10, 'Part pan', 'pan'], [11, 'Expression'], [64, 'Hold'], [74, 'Cutoff'], [71, 'Resonance'], [34, 'Filter type', 'n', 0, 6], [81, 'Filter envelope depth', '+', 1, 127], [82, 'Filter attack'], [83, 'Filter decay'], [28, 'Filter sustain'], [29, 'Filter release'],
  [73, 'Amp attack'], [75, 'Amp decay'], [31, 'Amp sustain'], [72, 'Amp release'], [21, 'Coarse tune', '+', 16, 112], [77, 'Fine tune', '+', 14, 114], [25, 'Pitch envelope depth', '+', 52, 76], [26, 'Pitch attack'], [27, 'Pitch decay'], [39, 'Pitch sustain', '+', 1, 127], [40, 'Pitch release'],
  [15, 'LFO1 waveform'], [16, 'LFO1 rate'], [18, 'LFO1 pitch depth', '+', 1, 127], [19, 'LFO1 filter depth', '+', 1, 127], [80, 'LFO1 amp depth', '+', 1, 127], [9, 'LFO1 pan depth', '+', 1, 127],
  [36, 'Sound level'], [35, 'Tone pan', 'pan'], [37, 'Random pan depth', 'n', 0, 63], [65, 'Portamento', 'on'], [5, 'Portamento time'], [89, 'Unison', 'on'], [90, 'Unison fat level'],
  [85, 'Key shift', '+', 16, 112], [91, 'Reverb send'], [86, 'Output', 'n', 0, 6], [87, 'Auto sync', 'on'], [88, 'Part mute', 'mute'],
].map(([cc, label, look = 'n', min = 0, max = 127]) => ({
  key: cc, cc, label, min, max,
  format: look === '+' ? (v) => (v > 64 ? `+${v - 64}` : String(v - 64)) : look === 'pan' ? (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `${v - 64}R`) : look === 'on' ? (v) => (v > 63 ? 'ON' : 'OFF') : look === 'mute' ? (v) => (v > 63 ? 'PLAY' : 'MUTE') : String,
}));

/** The messages that give a part its sound at the start of the file. */
export function setupBytes(parts, at, ch) { // at: where the part's block lies in the parts data
  const d = parts.slice(at, at + 12);
  return [[0xb0 | ch, 0, d[1]], [0xb0 | ch, 32, d[2]], [0xc0 | ch, d[3]], [0xb0 | ch, 7, d[4]], [0xb0 | ch, 10, d[5]], [0xb0 | ch, 85, d[6]], [0xb0 | ch, 91, d[9]]];
}
/** A pattern as the file the unit imports: { bytes, report }. setup(part) -> the messages before its first note. */
export function patternFile(p, setup) {
  const tracks = [], report = [];
  for (const part of p.parts) {
    const evs = partEvents(p, part.key), ch = part.channel;
    if (!evs.some(isNote) && !evs.some(isCtl)) continue;
    const events = setup(part).map((bytes) => ({ tick: 0, bytes }));
    const rest = evs.flatMap((e) => (isNote(e) ? [{ tick: e.tick, bytes: [0x90 | ch, e.note, Math.max(1, Math.min(127, Math.round(e.vel ?? 100)))] }, { tick: e.tick + Math.max(1, e.gate ?? 1), off: true, bytes: [0x80 | ch, e.note, e.offVel ?? 64] }] : [{ tick: e.tick, bytes: [0xb0 | ch, e.ctl, Math.max(0, Math.min(127, Math.round(e.value)))] }]));
    rest.sort((a, b) => a.tick - b.tick || (b.off ? 1 : 0) - (a.off ? 1 : 0) || (a.bytes[0] & 0x10 ? 1 : 0) - (b.bytes[0] & 0x10 ? 1 : 0));
    tracks.push({ name: part.label, events: [...events, ...rest.map(({ tick, bytes }) => ({ tick, bytes }))], end: p.length });
  }
  if (!tracks.length) return { bytes: null, report: ['The pattern is empty.'] };
  const sig = p.timeSig ?? [4, 4];
  const head = { name: p.name || 'Pattern', events: [{ tick: 0, bytes: [0xff, 0x58, 0x04, sig[0], Math.round(Math.log2(sig[1])), 24, 8] }], end: p.length };
  const start = Math.min(...p.events.filter(isNote).map((e) => e.tick));
  if (Number.isFinite(start) && start > 0) report.push('No note on the first beat: the unit moves the first note there when it imports the file. Shift Clock on the unit moves the notes back.');
  return { bytes: writeSmf({ ppq: p.ppq, tempo: Math.round(6e7 / (p.tempo || 120)), tracks: [head, ...tracks] }), report };
}
/** The sounds, levels and pans a file sets before its first note: Map(channel -> {bank, program, 7, 10, 85, 91}). */
export function fileSetup(bytes) {
  const out = new Map(), b = bytes;
  const at = (ch) => { if (!out.has(ch)) out.set(ch, {}); return out.get(ch); };
  const first = new Map(readSmfTicks(b)?.tracks.flatMap((t) => t.events.filter((e) => e.note !== undefined)).map((e) => [e.channel, e.tick]).sort((x, y) => y[1] - x[1]) ?? []);
  for (const t of readSmfTicks(b)?.tracks ?? []) for (const e of t.events) if (e.cc !== undefined && [0, 32, 7, 10, 85, 91].includes(e.cc) && e.tick <= (first.get(e.channel) ?? Infinity) && at(e.channel)[e.cc] === undefined) at(e.channel)[e.cc] = e.value;
  // program changes: the shared reader leaves them out
  let p = 8 + ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]);
  while (p + 8 <= b.length) {
    const len = (b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7], end = Math.min(b.length, p + 8 + len);
    let q = p + 8, status = 0;
    const vl = () => { let v = 0, c; do { c = b[q++]; v = (v << 7) | (c & 127); } while (c & 128 && q < end); return v; };
    while (q < end) {
      vl();
      const s = b[q] & 128 ? b[q++] : status;
      if (s === 0xf0 || s === 0xf7) { const n = vl(); q += n; continue; }
      if (s === 0xff) { q++; const n = vl(); q += n; continue; }
      status = s;
      if ((s & 0xf0) === 0xc0) at(s & 15).program ??= b[q];
      q += (s & 0xf0) === 0xc0 || (s & 0xf0) === 0xd0 ? 1 : 2;
    }
    p = end;
  }
  return out;
}
/** The parts data with a file's setup in it. */
export function withSetup(d, parts, setup) {
  const out = Uint8Array.from(d);
  for (const [ch, s] of setup) {
    const o = parts[ch]?.offset;
    if (o === undefined) continue;
    if (s[0] !== undefined && s[32] !== undefined && s.program !== undefined) out.set([s[0], s[32], s.program], o + 1);
    for (const [cc, k, lo, hi] of [[7, 4, 0, 127], [10, 5, 0, 127], [85, 6, 16, 112], [91, 9, 0, 127]]) if (s[cc] >= lo && s[cc] <= hi) out[o + k] = s[cc];
  }
  return out;
}

/** U: { N, PARTS, PART (the part blocks of the parts object), kindOfBank, partsInit, padMap, padNames(api, part), soundLabel(d, n), muteMsg, cfg } */
export function patternPage(U) {
  const { N, PARTS, PART } = U;
  const partsData = (g) => g.objectData.parts ?? U.partsInit();
  /** The 16 parts as the parts object has them: a rhythm set makes a drum grid. */
  const partList = (g) => { const d = partsData(g); return range(PARTS, (n) => { const o = PART[n].offset, drum = U.kindOfBank(d[o + 1], d[o + 2]) === 'rhythm'; return { key: `p${n}`, label: `Part ${n + 1}`, kind: drum ? 'drum' : 'melodic', channel: n, sound: U.soundLabel(d, n), ...(drum ? { kit: `${n}:${d[o + 1]}:${d[o + 2]}:${d[o + 3]}` } : {}) }; }); };
  const fresh = (g, bars = 1) => ({ ...emptyPattern({ name: 'Pattern', ppq: PPQ, bars, parts: partList(g) }) });
  /** The pattern with the parts as they are now (their sounds may have changed on the Parts page); mutes stay. */
  const current = (g, p) => { const now = partList(g); return { ...p, parts: now.map((x) => ({ ...x, mute: p.parts.find((y) => y.key === x.key)?.mute })) }; };

  function grooveOf(g, st) {
    return { groove: {
      ppq: PPQ, noteOctave: -1,
      patterns: {
        label: 'Pattern', banks: [['e', 'Editor']], count: 1, slotLabel: () => '', embedded: true, window: { bars: 4 },
        open: () => st.pattern, writable: () => true, keep: (_api, _bank, _i, p) => { st.pattern = p; st.dirty = true; },
        lengths: (p) => { const now = Math.round(p.length / barTicks(p)); return [...new Set([...range(32, (i) => i + 1), 48, 64, 96, 128, now])].sort((a, b) => a - b).map((n) => [n, `${n} bar${n > 1 ? 's' : ''}`]); },
        limits: { length: MAX_BARS * PPQ * 4 },
      },
      kits: async (kit, api) => {
        const n = Number(String(kit).split(':')[0]);
        if (!api?.g?.connected) return U.padMap(null);
        try { return U.padMap(await U.padNames(api, n)); } catch { return U.padMap(null); }
      },
      motion: { controls: CONTROLS },
      transport: {
        tempo: { min: 20, max: 300, step: 0.1 }, start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]], clock: 'send',
        clockNote: `The ${N} follows this clock when its Sync Mode is SLAVE.`,
        unitNote: `Plays the pattern chosen on the ${N}, not the one here. ${U.cfg.sync}`,
      },
      preview: { label: 'Editor plays', note: `Plays this pattern on the sounds of the 16 parts. ${U.cfg.keyboard}`, channel: (part) => part.channel },
      record: { live: true, trRec: true, tracker: true },
    } };
  }

  function view(root, g) {
    const st = (g.mcPattern ??= { pattern: fresh(g), dirty: false, page: {} });
    st.pattern = current(g, st.pattern);
    const top = h('div.obj-top.groove-top'), mutes = h('div.row'), pane = h('div'), before = g.grooveState;
    root.append(top, pane, mutes);
    let inner = null;
    function mount() {
      inner?.destroy?.(); clear(pane);
      if (st.page.pattern) { st.page.pattern.pattern = null; st.page.pattern.kits = {}; }
      g.grooveState = st.page; inner = grooveView(pane, g, grooveOf(g, st));
    }
    async function start(p) { if (st.dirty && !(await confirmDialog('Replace the pattern', 'The pattern here is not saved as a MIDI file. Replace it?', 'Replace'))) return; st.pattern = p(); st.dirty = false; mount(); }
    function save() {
      const d = partsData(g);
      const { bytes, report } = patternFile(current(g, st.pattern), (part) => (g.loadedKeys?.has('parts') ? setupBytes(d, PART[part.channel].offset, part.channel) : []));
      if (!bytes) { toast(report[0], 'warn'); return; }
      saveFile(bytes, `${N} pattern.mid`);
      st.dirty = false;
      if (!g.loadedKeys?.has('parts')) report.push('The parts were not read from the unit: the file has the notes, not the sounds.');
      if (report.length) showReport('MIDI file saved', report);
    }
    async function open() {
      const f = await openFile('.mid,.midi,.smf');
      if (!f) return;
      const smf = readSmfTicks(f.bytes);
      if (!smf) { toast(`${f.name} is not a MIDI file.`, 'warn'); return; }
      const setup = fileSetup(f.bytes), sounds = [...setup].filter(([, s]) => s.program !== undefined && s[0] !== undefined).length;
      await start(() => {
        if (sounds) g.setObjectData('parts', withSetup(partsData(g), PART, setup), { edit: true });
        const ends = smf.tracks.flatMap((t) => t.events.map((e) => (e.tick + (e.gate ?? 0)) / smf.ppq)), sig = smf.timeSig;
        const base = { ...fresh(g), name: f.name.replace(/\.[^.]+$/, ''), timeSig: sig };
        const bar = barTicks(base);
        base.length = bar * Math.max(1, Math.min(MAX_BARS, Math.ceil((Math.max(0, ...ends) * PPQ - 1) / bar)));
        const { pattern, report } = smfToPattern(f.bytes, base, { limits: { length: base.length }, ctlOf: (_part, cc) => (CONTROLS.some((c) => c.cc === cc) ? cc : null) });
        // the setup at the start is on the Parts page
        const kept = { ...pattern, events: pattern.events.filter((e) => !(sounds && isCtl(e) && e.tick === 0 && [7, 10, 85, 91].includes(e.ctl))) };
        if (sounds) report.unshift(`${sounds} part(s) got the sound the file names: press Send on the Parts page to hear them.`);
        showReport(`${f.name} opened`, report.length ? report : ['Every note fitted.']);
        return kept;
      });
    }
    top.append(h('h1', 'Pattern'),
      h('button.btn.small.ghost', { title: 'Start again from an empty pattern', onclick: () => start(() => fresh(g)) }, 'New'),
      h('button.btn.small', { title: U.cfg.pattern.save, onclick: save }, icon('file-export'), 'Save MIDI file'),
      h('button.btn.small', { title: 'Open a MIDI file: channel 1 goes to part 1, channel 2 to part 2, and so on', onclick: open }, icon('file-import'), 'Open MIDI file'),
      shortNote(U.cfg.pattern.note));
    mutes.append(h('span.small.muted', { title: `Mutes the parts of the pattern the ${N} plays. It does not tell the editor which parts are muted.` }, `Parts on the ${N}:`), ...range(PARTS, (n) => {
      const b = h('button.btn.small.toggle.switch.on', { title: `Part ${n + 1}: PLAY or MUTE`, onclick: () => { if (!g.connected) { toast(`Connect the ${N} first.`, 'warn'); return; } const on = !b.classList.contains('on'); b.classList.toggle('on', on); g.client.sendNow(Uint8Array.from(U.muteMsg(g.ctx, n, on))); } }, String(n + 1));
      return b;
    }));
    const off = g.on('object', (key) => { if (key === 'parts') { const next = current(g, st.pattern); if (JSON.stringify(next.parts) !== JSON.stringify(st.pattern.parts)) { st.pattern = next; mount(); } } });
    mount();
    return { destroy() { off?.(); inner?.destroy?.(); g.grooveState = before; } };
  }
  return { key: 'pattern', label: 'Pattern', icon: '▦', first: true, view, _test: { partList, fresh, grooveOf } };
}
