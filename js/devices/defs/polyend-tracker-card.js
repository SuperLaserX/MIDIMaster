// The card of a Polyend Tracker, Tracker Mini or Tracker+: its projects (Projects/<name>: project.mt, patterns/pattern_<nn>.mtp with the names in
// patterns/patternsMetadata, instruments/<n> <name>.pti). Writing, reading back and Put back: polyend-play-card.js. Nothing is deleted. The unit
// copies the patterns that project.mt marks as used, so a new pattern is marked there too. docs/devices/polyend-tracker.md.
import { h, clear, toast, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import * as F from './polyend-play-card.js';
import * as X from './polyend-tracker-protocol.js';

export const { cardOf, setCard, projectOf, putBack } = F, EVENT = 'polyend-play-card', INSTRUMENTS = 48;
const low = (t) => t.toLowerCase(), two = (n) => String(n).padStart(2, '0'), byName = (a, b) => a.localeCompare(b, undefined, { numeric: true }), upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);
const SETTINGS = 'project.mt', NAMES = 'patterns/patternsMetadata';
export const patternPath = (p, n) => `${p.name}/${p.patterns.get(n) ?? `patterns/pattern_${two(n)}.mtp`}`, settingsPath = (p) => `${p.name}/${p.settings ?? SETTINGS}`, namesPath = (p) => `${p.name}/${p.names ?? NAMES}`;
/** What an instrument file can be called on the card: its name without the signs that no file name has. */
export const fileName = (t) => String(t).replace(/["*/:<>?\\|]/g, '').trim().replace(/[. ]+$/, '');

/** What is in the Projects folder. paths: every file in it. */
export function sorted(paths) {
  const at = new Map(), get = (n) => at.get(n) ?? at.set(n, { name: n, patterns: new Map(), instruments: new Map(), old: 0, settings: null, names: null }).get(n);
  for (const p of paths) {
    const [name, ...rest] = p.split('/'), file = rest.join('/'); if (!rest.length || name.startsWith('.')) continue; let m;
    if (low(file) === SETTINGS) get(name).settings = file; else if (low(file) === low(NAMES)) get(name).names = file;
    else if ((m = /^patterns\/pattern_(\d+)\.mtp$/i.exec(file)) && m[1] > 0 && m[1] <= X.PATTERNS) get(name).patterns.set(Number(m[1]), file);
    else if ((m = /^instruments\/(\d+) (.*)\.pti$/i.exec(file)) && m[1] > 0 && m[1] <= INSTRUMENTS) get(name).instruments.set(Number(m[1]), { name: m[2], file });
    else if (/^instruments\/instrument_\d+\.mti$/i.test(file)) get(name).old++;
  }
  return { projects: [...at.values()].filter((p) => p.settings).sort((a, b) => byName(a.name, b.name)) };
}
export const memoryCard = (all, label) => F.memoryCard(all, label, sorted);
export const chooseCard = (g, id, also, outside) => F.chooseCard(g, id, also, sorted, outside);

const readNames = async (c, p) => { if (!p.names) return null; const b = await c.read(`${p.name}/${p.names}`); return X.isNames(b) ? Uint8Array.from(b) : null; };
/** The names of the patterns of a project: number -> name. */
export async function patternNames(c, p) { const b = await readNames(c, p); return new Map(b ? [...p.patterns.keys()].map((n) => [n, X.nameIn(b, n)]).filter(([, t]) => t) : []); }

// ------------------------------------------------------------------ opening
const refuse = () => { throw new Error('The unit would not load this file.'); }, put = (g, key, d, mark) => { const c = cardOf(g); c.open = { ...c.open, ...mark }; g.setObjectData(key, d); g.emit?.(EVENT); return d; };
export async function openPattern(g, p, n, tracks) {
  const c = cardOf(g), d = X.readPattern(await c.read(patternPath(p, n)), tracks) ?? refuse(), b = await readNames(c, p); if (b) X.setPatternName(d, X.nameIn(b, n)); return put(g, 'pattern', d, { project: p.name, pattern: n });
}
export async function openInstrument(g, p, n) { const c = cardOf(g); return put(g, 'instrument', X.readInstrument(await c.read(`${p.name}/${p.instruments.get(n).file}`)) ?? refuse(), { instrumentOf: p.name, instrument: n }); }
export async function openProject(g, p) { return put(g, 'project', X.readProject(await cardOf(g).read(settingsPath(p))) ?? refuse(), { settings: p.name }); }

// ------------------------------------------------------------------ saving
const withProjects = (g) => { const c = cardOf(g); if (!c.projects.length) throw new Error('No project on this card: make one on the unit first.'); return c; };
const projects = (c, now) => ({ key: 'project', label: 'Project', type: 'select', value: now ?? c.project, options: c.projects.map((p) => ({ value: p.name, label: p.name })) });
/** Asks for the project and the number, and writes the pattern, its name and, when it is new, its mark in the project. */
export async function savePattern(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
  const c = withProjects(g), r = await form('Save the pattern', [projects(c, c.open?.project), { key: 'pattern', label: 'Pattern', type: 'select', value: String(c.open?.pattern ?? 1), options: upTo(X.PATTERNS).map((n) => ({ value: String(n), label: `Pattern ${n}` })) }], 'Save');
  const p = r && projectOf(c, r.project), n = Number(r?.pattern); if (!p || !(n >= 1 && n <= X.PATTERNS)) return null;
  const files = [[patternPath(p, n), X.writePattern(d)]], settings = X.readProject(await c.read(settingsPath(p))) ?? refuse(), name = X.patternName(d); let names = await readNames(c, p); const fresh = !settings[X.usedAt(n)];
  if (fresh) { settings[X.usedAt(n)] = 1; files.push([settingsPath(p), X.writeProject(settings)]); }
  if (names ? X.nameIn(names, n) !== name : name && !p.names) { names ??= X.initNames(); X.setNameIn(names, n, name); files.push([namesPath(p), names]); }
  const what = `Pattern ${n} of ${p.name}`; if (!p.patterns.has(n)) { /* a new file: only project.mt and the names change, which nobody has to be asked about */ if (!(await F.storeAll(g, files, what, { confirm: async () => true }))) return null; } else if (!(await F.storeAll(g, files, what, { confirm }))) return null;
  p.patterns.set(n, patternPath(p, n).slice(p.name.length + 1)); if (names) p.names ??= NAMES;
  if (fresh && c.open?.settings === p.name && g.objectData?.project) { const o = Uint8Array.from(g.objectData.project); o[X.usedAt(n)] = 1; g.setObjectData('project', o); }
  c.project = p.name; c.open = { ...c.open, project: p.name, pattern: n }; g.emit?.(EVENT); return what;
}
/** Asks for the project and the number. An instrument that is replaced keeps the name of its file: the unit goes by the number in it. */
export async function saveInstrument(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
  const bytes = X.writeInstrument(d); if (!bytes) throw new Error(NO_SAMPLE); const c = withProjects(g), at = projectOf(c, c.open?.instrumentOf ?? c.project) ?? c.projects[0], free = upTo(INSTRUMENTS).find((n) => !at.instruments.has(n));
  const r = await form('Save the instrument', [projects(c, at.name), { key: 'number', label: 'Instrument', type: 'select', value: String(c.open?.instrument ?? free ?? 1), options: upTo(INSTRUMENTS).map((n) => ({ value: String(n), label: `${two(n)}${at.instruments.has(n) ? ` ${at.instruments.get(n).name}` : ''}` })) }], 'Save', c.projects.length > 1 ? `The names in the list are those of ${at.name}.` : undefined);
  const p = r && projectOf(c, r.project), n = Number(r?.number); if (!p || !(n >= 1 && n <= INSTRUMENTS)) return null;
  const old = p.instruments.get(n), name = old?.name ?? (fileName(X.instrumentName(d)) || 'Instrument'), file = old?.file ?? `instruments/${n} ${name}.pti`, what = `Instrument ${n} of ${p.name}`;
  if (!(await F.storeAll(g, [[`${p.name}/${file}`, bytes]], old ? `${what} (${old.name})` : what, { confirm }))) return null;
  p.instruments.set(n, { name, file }); c.project = p.name; c.open = { ...c.open, instrumentOf: p.name, instrument: n }; g.emit?.(EVENT); return what;
}
export const NO_SAMPLE = 'The sample of this instrument is not here: it was saved without it. Load WAV gives it one, or open the .pti file again.';
/** Back into the project that the settings came from. Every pattern on the card stays marked as used. */
export async function saveProject(g, d, { confirm = confirmDialog } = {}) {
  const c = cardOf(g), p = c?.open?.settings && projectOf(c, c.open.settings); if (!p) throw new Error('Open the settings of a project on the Card page first.');
  const o = Uint8Array.from(d); for (const n of p.patterns.keys()) o[X.usedAt(n)] = 1; const what = `The settings of ${p.name}`; return (await F.storeAll(g, [[settingsPath(p), X.writeProject(o)]], what, { confirm })) ? what : null;
}

// ------------------------------------------------------------------ the page
/** opts: { unit, id, note, tracks, choose(): opens a card, config: { path, read }, rows(card, project) -> its synth patches: [{ name, more, path, read, key, page }] }. */
export function cardPage(root, g, opts) {
  const top = h('div.obj-top.groove-top'), body = h('div'), guard = (label, fn) => async () => { try { await fn(); } catch (err) { g.error(err, label); } }; let turn = 0;
  root.append(top, body); const openTo = (fn, page, text) => guard('Open', async () => { await fn(); toast(`${text} is on the ${page} page.`, 'good', 2500); });
  async function render() {
    const c = cardOf(g), now = ++turn, p = projectOf(c); let names = new Map(); try { if (p) names = await patternNames(c, p); } catch { /* the list goes without them */ } if (now !== turn) return; clear(top); clear(body);
    top.append(h('h1', 'Card'), h('button.btn.small.primary', { title: `The drive the ${opts.unit} shows over USB, its card in a card reader, or a copy of it`, onclick: guard('Open the card', () => opts.choose()) }, c ? 'Open another card' : 'Open the card'),
      h('button.btn.small', { disabled: !c?.before, title: 'What the last save replaced', onclick: guard('Put back', async () => { const b = await putBack(g); if (b) toast(`${b.what} is as it was before.`, 'good', 3000); }) }, 'Put back'), shortNote(opts.note));
    if (!c) { body.append(h('div.card.wide', h('div.empty', 'No card open. Single files: Open file on the other pages.'))); return; }
    const o = c.open ?? {}, row = (name, more, onclick, isOpen) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { onclick }, isOpen ? 'Open again' : 'Open')), h('td', name), h('td.muted', more)), list = (title, rows, empty) => h('div.table-wrap.kit-wrap', h('table.list', h('thead', h('tr', h('th', ''), h('th', title), h('th', ''))), h('tbody', rows.length ? rows : h('tr', h('td', ''), h('td.muted', empty), h('td', '')))));
    const keys = (m) => [...m.keys()].sort((a, b) => a - b);
    body.append(h('div.card.wide', h('div.row', h('b', c.label), h('span.muted', `${c.projects.length} project${c.projects.length === 1 ? '' : 's'}`),
      p && h('label.row', 'Project', h('select', { onchange: (e) => { c.project = e.target.value; g.emit?.(EVENT); } }, c.projects.map((x) => h('option', { value: x.name, selected: x === p }, x.name))))),
    p && list('Project', [row('Project settings', 'Song, mixer, effects, MIDI instruments, Performance', openTo(() => openProject(g, p), 'Project', `${p.name}: its settings`), o.settings === p.name)]),
    p && list('Instruments', keys(p.instruments).map((n) => row(`${two(n)} ${p.instruments.get(n).name}`, '', openTo(() => openInstrument(g, p, n), 'Instrument', `Instrument ${n}`), o.instrumentOf === p.name && o.instrument === n)), p.old ? `${p.old} instruments from an early version. Open and save the project once on the ${opts.unit}.` : 'None'),
    opts.config && c.has(opts.config.path) && list('Unit', [row('Global settings', 'MIDI, metronome, display, buttons', openTo(() => F.open(g, opts.config.path, opts.config.read, 'global', { ...o, global: true }), 'Global', 'The unit\'s settings'), !!o.global)]),
    p && opts.rows && list('Synths', opts.rows(c, p).map((r) => row(r.name, r.more ?? '', openTo(() => F.open(g, r.path, r.read, r.key, { ...o, file: r.path }), r.page, r.name), o.file === r.path)), 'None'),
    p && list('Patterns', keys(p.patterns).map((n) => row(`Pattern ${n}`, names.get(n) ?? '', openTo(() => openPattern(g, p, n, opts.tracks), 'Pattern', `Pattern ${n}`), o.project === p.name && o.pattern === n)), 'None')));
  }
  const off = g.on(EVENT, render); render();
  return { destroy() { turn++; off?.(); } };
}
