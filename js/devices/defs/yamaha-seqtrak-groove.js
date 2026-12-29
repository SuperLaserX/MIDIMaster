// Yamaha SEQTRAK (2.00.2): the Pattern and Song pages (def.groove), and the jobs that move whole projects. The patterns
// and the song are those of the eight stored projects: the unit sends and takes a project as a whole.
// docs/devices/yamaha-seqtrak.md, "Patterns and song".

import { startTransfer } from '../generic/dumpjob.js';
import * as C from './yamaha-seqtrak-common.js';
import * as K from './yamaha-seqtrak-contents.js';
import * as G from './yamaha-seqtrak-tracks.js';
import * as S from './yamaha-seqtrak-sound.js';
import * as J from './yamaha-seqtrak-project.js';

const UNIT = 'SEQTRAK', range = (n) => Array.from({ length: n }, (_, i) => i);
// what was read from the open unit: { projects: Map(slot -> project), settings: Map(slot -> data) }
const states = new WeakMap();
export const stateOf = (g) => { if (!states.has(g)) states.set(g, { projects: new Map(), settings: new Map() }); return states.get(g); };
/** An answer "no" or a job that was stopped: no error for the user (its own message came already). */
export const cancelled = (text) => Object.assign(new Error(text), { cancelled: true, quiet: true });
/** Runs run(io) in the contents mode as a job of the device. */
export async function job(g, title, run, { direction = 'read', done = () => '' } = {}) {
  if (g.job) throw new Error(`${g.job.title} is still running.`);
  const last = (b) => g.transport.send(Uint8Array.from(b));
  const r = await startTransfer(g, { title, direction, tag: 'seqtrak-contents', done, stopped: `${UNIT}: ${title} stopped.`, run: async (io) => ({ value: await K.inContents({ ...io, last }, g.ctx, () => run(io)) }) });
  if (!r) throw cancelled('Stopped.');
  return r.value;
}
const slotName = (slot) => `project ${slot + 1}`;
const readProject = async (io, slot, ctx) => { const parts = await K.readObject(io, K.PROJECT, slot, ctx, `Project ${slot + 1}`), data = K.projectPart(parts); return data && G.openProject(data); };

/** A stored project from the unit, with the settings that give its tracks their names of settings. */
async function fetchProject(api, slot) {
  const st = stateOf(api.g);
  let settings = null;
  try { settings = J.projectOf(await C.readGroup(api, [1, slot], 15)); } catch (err) { if (err?.cancelled) throw err; } // (the words for locked settings only)
  const p = await job(api.g, `Read ${slotName(slot)}`, (io) => readProject(io, slot, api.g.ctx));
  if (!p) throw new Error(`Project ${slot + 1} is empty.`);
  st.projects.set(slot, p); st.settings.set(slot, settings);
  return p;
}
const nameIn = (st, slot) => { const d = st.settings.get(slot); return d ? C.nameOf(d, 0, C.PROJECT_NAME.length) : ''; };
const TEMPO = J.PARAMS.find((p) => p.label === 'Tempo');
const tempoOf = (d) => { if (!d || !TEMPO) return 120; let v = 0; for (let i = 0; i < (TEMPO.bytes ?? 1); i++) v = v * 128 + d[TEMPO.offset + i]; const t = parseFloat(TEMPO.format?.(v) ?? v); return t >= 5 && t <= 300 ? t : 120; };
const modelOf = (g, slot, n) => { const st = stateOf(g), p = st.projects.get(slot); return p ? { ...G.toModel(p, n, { name: `${nameIn(st, slot) || `Project ${slot + 1}`}, pattern ${n + 1}`, tempo: tempoOf(st.settings.get(slot)) }), slot } : null; };

/** Keeps a stored project without its samples in the Branch Library ("Put back a copy" on the Recordings page). */
export async function keepCopy(g, slot, data, why) {
  await g.host.library.put({ device: g.entry.id, name: `Project ${slot + 1} before a change`, bytes: K.toFile(K.aloneParts(slot, data), g.ctx), kind: K.FILE_KIND, notes: `The patterns, song and settings of project ${slot + 1} before ${why}.` });
  g.emit?.('library');
}
/** Changes a stored project: change(project) -> { project, report }. Asks, reads, keeps a copy, writes, reads back. */
export async function writeProject(api, slot, what, change) {
  const { g } = api, st = stateOf(g);
  if (!(await api.confirm(`Write ${what}`, `Write ${what} into the memory of the ${UNIT}? The rest of the project stays. The editor first saves a copy in the Branch Library. Stop the unit first. Then open the project on the unit again: if you save the open one there instead, the change is lost.`, 'Write'))) throw cancelled('Not written.');
  const said = await job(g, `Write ${what}`, async (io) => {
    const now = await readProject(io, slot, g.ctx);
    if (!now) throw new Error(`Project ${slot + 1} is empty. Save a project there on the unit first.`);
    const data = G.closeProject(now), { project, report } = change(now), next = G.closeProject(project);
    await keepCopy(g, slot, data, `"${what}" was written`);
    await writeChecked(io, g, slot, next);
    st.projects.set(slot, project);
    return report;
  }, { direction: 'send' });
  return said;
}
/** Writes the data of a project alone, reads it back and lets the unit keep it. */
export async function writeChecked(io, g, slot, data) {
  await K.sendObject(io, K.aloneParts(slot, data), g.ctx, `Project ${slot + 1}`);
  const back = await readProject(io, slot, g.ctx), want = G.openProject(data);
  if (!back || !G.sameContents(back, want) || !back.main.every((v, i) => v === want.main[i])) throw new Error('The project read back is not the one that was sent. Your copy is in the Branch Library.');
  await K.keepNow(io, g.ctx);
}

// ------------------------------------------------------------------ the settings a step can lock, in words
const kindOf = (t) => (t === C.DX ? 'dx' : t === C.SAMPLER ? 'sampler' : 'awm');
const NO_NAME = 'FX setting', params = new Map(), lanes = new Map();
const paramsOf = (kind) => { if (!params.has(kind)) params.set(kind, S.page(kind).params); return params.get(kind); };
function soundOf(settings, t) {
  const kind = kindOf(t), d = new Uint8Array(C.sizeOf(kind));
  for (const x of C.LAYOUT[kind]) { const b = C.LAYOUT.project.find((y) => y.hi === x.hi && y.mid === (x.mid | t)); if (b) d.set(settings.subarray(b.at, b.at + b.size), x.at); }
  return d;
}
export function lockLane(t, lock, settings) {
  const kind = kindOf(t), key = G.ctlOf(t, lock.id), range14 = { min: 0, max: lock.long ? 16383 : 127 };
  if (lock.hi === 0x30) return { key, label: 'Pan', min: 1, max: 127, format: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`) };
  let p = null;
  if (C.LAYOUT[kind].some((b) => b.hi === lock.hi && b.mid === lock.mid)) {
    const o = C.at(kind, lock.hi, lock.mid) + lock.lo, sound = settings ? soundOf(settings, t) : S.init(kind, '');
    p = paramsOf(kind).find((x) => x.offset === o);
    if (p?.dynamic) p = { ...p, ...p.dynamic(sound, {}) };
    if (p?.hidden) p = null;
  }
  if (!p) return { key, label: lock.long ? `${NO_NAME} ${lock.id - 20}` : `Setting ${lock.id + 1}`, ...range14 };
  const words = p.options ? { min: p.options[0][0], max: p.options.at(-1)[0], format: (v) => String(p.options.find(([o]) => o === v)?.[1] ?? v) } : { min: p.min ?? 0, max: p.max ?? range14.max, format: p.format };
  const group = p.group.replace(/^(Sound|Pitch)$/, '').replace('Level EG', 'EG').replace(/^Sound LFO.*/, 'LFO').replace(/^EQ .*/, 'EQ').replace(/^Insertion effect.*/, 'FX').replace(/^LP \/ HP filter.*/, 'LP / HP');
  return { key, label: `${group} ${p.label.replace(/^EQ /, '')}`.trim(), ...words };
}
const DRUM_LOCKS = [2, 3, 4, 13, 0, 1, 9, 8, 7, 11, 10, 45, 46, ...range(24).map((i) => 21 + i)].map((id) => G.LOCKS.find((x) => x.id === id));
let shownSlot = null, songSlot = null; // { g, slot }: the projects on the Pattern page and on the Song page
function controls(pattern, part) {
  const t = Number(String(part?.key ?? 't0').slice(1)), used = new Set((pattern?.events ?? []).filter((e) => e.part === part?.key && e.ctl !== undefined).map((e) => e.ctl));
  if (t >= G.DRUMS) return [...used].map((c) => (c === 'bend' ? { key: c, label: 'Pitch bend', min: 0, max: 16383 } : /^cc/.test(c) ? { key: c, label: `CC ${c.slice(2)}`, min: 0, max: 127, cc: Number(c.slice(2)) } : null)).filter(Boolean);
  const settings = shownSlot ? stateOf(shownSlot.g).settings.get(pattern?.slot ?? shownSlot.slot) ?? null : null;
  const lane = (l) => { const at = `${pattern?.slot}:${t}:${l.id}`, was = lanes.get(at); if (was?.settings === settings) return was.lane; const x = lockLane(t, l, settings); lanes.set(at, { settings, lane: x }); return x; };
  // (the settings that the effect of the track does not have are left out, unless the pattern has them)
  return DRUM_LOCKS.map((l) => [l, lane(l)]).filter(([l, x]) => !x.label.startsWith(NO_NAME) || used.has(x.key) || (!settings && l.id < 25)).map(([, x]) => x);
}

const PROJECTS = range(C.PROJECTS).map((i) => [i, `Project ${i + 1}`]);
const noteFields = [
  { key: 'repeats', label: 'Repeats', min: 0, max: 4, default: 0, options: [[0, '1 hit'], [1, '2 hits'], [2, '3 hits'], [3, '4 hits'], [4, '3 in 2 steps']], help: 'Drum tracks: hits in this step' },
  { key: 'chance', label: 'Probability', min: 0, max: 7, default: 0, options: G.CHANCES.map((v, i) => [i, `${v} %`]), help: 'Drum tracks: how often the hit plays' },
];
const readAny = async (api, slot, n) => { shownSlot = { g: api.g, slot }; await fetchProject(api, slot); return modelOf(api.g, slot, n); };
const sceneOf = (step, p) => { const project = songSlot && stateOf(songSlot.g).projects.get(songSlot.slot); return project && p ? { ...G.scenePattern(project, step), name: p.name, tempo: p.tempo } : p; };
export const groove = {
  pages: ['pattern', 'song'], ppq: G.PPQ, noteOctave: -2, kitsLocal: true, kits: (key) => G.kitOf(key),
  parts: G.emptyPattern().parts,
  patterns: {
    label: 'Pattern', banks: PROJECTS, count: G.PATTERNS, slotLabel: (b, i) => `P${b + 1}-${i + 1}`,
    read: (api, b, i) => readAny(api, b, i),
    open: (api, b, i) => { shownSlot = { g: api.g, slot: b }; return modelOf(api.g, b, i); },
    empty: (b) => ({ ...G.emptyPattern(), slot: b }), writable: () => true,
    write: async (api, b, i, p) => writeProject(api, b, `pattern ${i + 1} of project ${b + 1}`, (now) => G.putModel(now, i, p)),
    grids: [[120, '1/16'], [60, '1/32'], [240, '1/8'], [160, '1/8 triplet'], [80, '1/16 triplet'], [30, '1/64']],
    lengthTicks: true, lengths: range(G.STEPS).map((i) => [(i + 1) * G.STEP, `${i + 1} steps`]),
    limits: { grid: 1, length: G.STEPS * G.STEP, velocity: [1, 127], maxGate: 65535 }, noteFields,
    getTitle: () => 'Read this project from the unit. A project with many recordings takes about a minute.',
    note: () => `The patterns of the projects stored in the ${UNIT}: save the open project on the unit first to see its patterns. A drum track plays one hit for each step, up to half a step early or late. Each track repeats at its own length; a track of full length follows the length of the pattern. Repeats and probability: Events view.`,
  },
  motion: { controls, perStep: true },
  songs: {
    label: 'Song', count: C.PROJECTS, slotLabel: (i) => `Project ${i + 1}`,
    read: async (api, i) => { songSlot = { g: api.g, slot: i }; return G.songModel(await fetchProject(api, i)); },
    open: (api, i) => { songSlot = { g: api.g, slot: i }; const p = stateOf(api.g).projects.get(i); return p ? G.songModel(p) : null; },
    pattern: (api, n) => (songSlot ? modelOf(songSlot.g, songSlot.slot, n) : null), stepPattern: (step, p) => sceneOf(step, p),
    write: async (api, i, song) => (await writeProject(api, i, `the song of project ${i + 1}`, (now) => ({ project: G.putSong(now, song), report: [] }))),
    patternChoices: () => range(G.PATTERNS).map((i) => [i, `Pattern ${i + 1}`]), maxSteps: G.SCENES, columns: G.SONG_COLUMNS,
    loop: { options: [[0, 'Off'], [1, 'On']], label: 'Loop song' },
    note: 'A song has up to 16 scenes. A scene plays a pattern on every track; a track can play another pattern or be silent. Steps "Longest" lasts as long as the longest track.',
  },
  transport: {
    clock: 'none', start: (ctx) => [C.change([1, 0x10, 0x20], [1], ctx)], stop: (ctx) => [C.change([1, 0x10, 0x20], [0], ctx)],
    note: `Unit plays: the pattern of the project that is open on the ${UNIT}. Editor plays: this pattern with the sounds of that project, without locked settings, repeats and probability.`,
  },
  preview: { unitLabel: 'Unit plays', channel: (part) => part.channel ?? null, knob: () => [] },
};
