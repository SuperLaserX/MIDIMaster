// The card of a Polyend Play or Play+: its projects (Projects/<name>: settings, patterns/<n>.pattern, samples/<nnn> <name>.wav) and the
// unit's own settings (Projects/globalSettings), in a folder that the user opens. Nothing is deleted; a file that is replaced is asked about,
// read back, and kept for Put back.
import { h, clear, toast, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';

const EVENT = 'polyend-play-card', cards = new WeakMap(), HIDDEN = /^(workspace|\..*)$/i;
export const cardOf = (g) => cards.get(g) ?? null;
export const setCard = (g, card) => { card.project ??= card.projects[0]?.name ?? null; cards.set(g, card); g.emit?.(EVENT); };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), low = (t) => t.toLowerCase();
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true });
export const PATTERNS = 128, patternPath = (project, n) => `${project}/patterns/${n}.pattern`, settingsPath = (project) => `${project}/settings`, GLOBAL = 'globalSettings';

/** What is in the Projects folder. paths: every file in it. */
export function sorted(paths) {
  const at = new Map(), get = (n) => at.get(n) ?? at.set(n, { name: n, patterns: [], variations: new Map(), samples: new Map(), settings: false }).get(n);
  let global = false;
  for (const p of paths) {
    if (low(p) === low(GLOBAL)) { global = true; continue; }
    const [name, ...rest] = p.split('/'), file = rest.join('/'); if (!rest.length || HIDDEN.test(name)) continue; let m;
    if (low(file) === 'settings') get(name).settings = true;
    else if ((m = /^patterns\/(\d+)\.pattern$/i.exec(file)) && Number(m[1]) < PATTERNS) get(name).patterns.push(Number(m[1]));
    else if ((m = /^patterns\/(\d+)-\d+-\d+\.track$/i.exec(file))) get(name).variations.set(Number(m[1]), (get(name).variations.get(Number(m[1])) ?? 0) + 1);
    else if ((m = /^samples\/(\d+) (.*)\.wav$/i.exec(file))) get(name).samples.set(Number(m[1]), m[2]);
  }
  for (const p of at.values()) p.patterns.sort((a, b) => a - b);
  return { projects: [...at.values()].filter((p) => p.settings || p.patterns.length).sort((a, b) => byName(a.name, b.name)), global };
}
const child = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && low(n) === low(name)) return x; return null; };
/** sort: how the paths make the card's lists (the Tracker has another layout); outside: files beside the Projects folder, here ../<name>. */
export async function openFolder(root, sort = sorted, outside = []) {
  const dir = (await child(root, 'Projects')) ?? (low(root.name ?? '') === 'projects' ? root : null); if (!dir) throw new Error('No Projects folder in there. Select the card itself, or a copy of it.');
  const files = new Map();
  const walk = async (d, path, depth) => { for await (const [n, x] of d.entries()) { const p = path ? `${path}/${n}` : n; if (x.kind !== 'directory') files.set(p, x); else if (depth < 2 && !HIDDEN.test(n)) await walk(x, p, depth + 1); } };
  await walk(dir, '', 0); if (dir !== root) for await (const [n, x] of root.entries()) for (const name of outside) if (x.kind !== 'directory' && low(n) === low(name)) files.set(`../${name}`, x);
  return {
    label: root.name, ...sort(files.keys()), has: (p) => files.has(p),
    read: async (p) => new Uint8Array(await (await files.get(p).getFile()).arrayBuffer()),
    async write(p, bytes) {
      if (!files.has(p)) { const parts = p.split('/'), file = parts.pop(); let to = dir; for (const f of parts) to = (await child(to, f)) ?? (await to.getDirectoryHandle(f, { create: true })); files.set(p, await to.getFileHandle(file, { create: true })); }
      const w = await files.get(p).createWritable(); await w.write(bytes); await w.close();
    },
  };
}
/** A card in memory (demo, tests). all: { path in Projects: bytes }. */
export const memoryCard = (all, label = 'Demo card', sort = sorted) => ({ label, files: all, ...sort(Object.keys(all)), has: (p) => p in all, read: async (p) => all[p], write: async (p, b) => { all[p] = Uint8Array.from(b); } });
/** also(root): more to read from the same folder. */
export async function chooseCard(g, id, also, sort, outside) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single files.');
  let root;
  try { root = await window.showDirectoryPicker({ mode: 'readwrite', id }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the card');
  try { const card = await openFolder(root, sort, outside); await also?.(root); setCard(g, card); return card; } finally { g.setBusy?.(0); }
}
export const projectOf = (card, name = card?.project) => card?.projects.find((p) => p.name === name) ?? null;

/** Write files, with a question when one is there already, and read them back. files: [[path, bytes]]. */
export async function storeAll(g, files, what, { confirm = confirmDialog } = {}) {
  const c = cardOf(g), old = files.some(([p]) => c.has(p));
  if (old && !(await confirm('Replace the file', `${what} is already on the card. Replace it?`, 'Replace', true))) return false;
  const before = []; for (const [p] of files) if (c.has(p)) before.push([p, Uint8Array.from(await c.read(p))]);
  if (before.length) c.before = { files: before, what };
  for (const [p, bytes] of files) { await c.write(p, bytes); if (!same(await c.read(p), bytes)) throw new Error('The file read back is not the one written. Save it again before you disconnect the unit or take the card out.'); }
  g.emit?.(EVENT); return true;
}
export const store = (g, path, bytes, what, dialogs) => storeAll(g, [[path, bytes]], what, dialogs);
export async function putBack(g) {
  const c = cardOf(g), b = c?.before; if (!b) return null;
  for (const [p, bytes] of b.files) { await c.write(p, bytes); if (!same(await c.read(p), bytes)) throw new Error('The file read back is not the one put back. Try again.'); }
  c.before = null; g.emit?.(EVENT); return b;
}
/** Asks where a pattern goes and writes it. */
export async function savePattern(g, bytes, { form = formDialog, confirm = confirmDialog } = {}) {
  const c = cardOf(g); if (!c.projects.length) throw new Error('No project on this card: make one on the unit first.');
  const r = await form('Save the pattern', [
    { key: 'project', label: 'Project', type: 'select', value: c.open?.project ?? c.project, options: c.projects.map((p) => ({ value: p.name, label: p.name })) },
    { key: 'pattern', label: 'Pattern', type: 'select', value: String(c.open?.pattern ?? 0), options: Array.from({ length: PATTERNS }, (_, n) => ({ value: String(n), label: `Pattern ${n + 1}` })) }], 'Save');
  if (!r) return null;
  const n = Number(r.pattern), p = projectOf(c, r.project); if (!p || !(n >= 0 && n < PATTERNS)) return null;
  if (!(await store(g, patternPath(p.name, n), bytes, `Pattern ${n + 1} of ${p.name}`, { confirm }))) return null;
  if (!p.patterns.includes(n)) { p.patterns.push(n); p.patterns.sort((a, b) => a - b); }
  c.project = p.name; c.open = { ...c.open, project: p.name, pattern: n }; g.emit?.(EVENT); return `Pattern ${n + 1} of ${p.name}`;
}
export async function open(g, path, read, key, mark) {
  const c = cardOf(g), d = read(await c.read(path)); if (!d) throw new Error('The unit would not load this file.');
  if (mark) c.open = mark; g.setObjectData(key, d); g.emit?.(EVENT); return d;
}

/** The Card page. opts: { unit, id, note, read: { pattern, project, global }, also(g, root), rows(card, project) -> more files of a project: [{ name, path, read, key, page }] }. */
export function cardPage(root, g, opts) {
  const top = h('div.obj-top.groove-top'), body = h('div'), guard = (label, fn) => async () => { try { await fn(); } catch (err) { g.error(err, label); } };
  root.append(top, body);
  const openTo = (path, read, key, page, text, mark) => guard('Open', async () => { await open(g, path, read, key, mark); toast(`${text} is on the ${page} page.`, 'good', 2500); });
  function render() {
    const c = cardOf(g); clear(top); clear(body);
    top.append(h('h1', 'Card'),
      h('button.btn.small.primary', { title: `The drive the ${opts.unit} shows over USB, its card in a card reader, or a copy of it`, onclick: guard('Open the card', () => chooseCard(g, opts.id, opts.also && ((r) => opts.also(g, r)))) }, c ? 'Open another card' : 'Open the card'),
      h('button.btn.small', { disabled: !c?.before, title: 'What the last save replaced', onclick: guard('Put back', async () => { const b = await putBack(g); if (b) toast(`${b.what} is as it was before.`, 'good', 3000); }) }, 'Put back'),
      shortNote(opts.note));
    if (!c) { body.append(h('div.card.wide', h('div.empty', 'No card open. Single files: Open file on the Pattern page.'))); return; }
    const p = projectOf(c), row = (name, more, onclick, isOpen) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { onclick }, isOpen ? 'Open again' : 'Open')), h('td', name), h('td.muted', more));
    body.append(h('div.card.wide', h('div.row', h('b', c.label), h('span.muted', `${c.projects.length} project${c.projects.length === 1 ? '' : 's'}`),
      p && h('label.row', 'Project', h('select', { onchange: (e) => { c.project = e.target.value; g.emit?.(EVENT); } }, c.projects.map((x) => h('option', { value: x.name, selected: x === p }, x.name)))), p && h('span.muted', `${p.samples.size} samples`)),
    h('div.table-wrap.kit-wrap', h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Name'), h('th', ''))), h('tbody',
      p?.settings && row('Project settings', 'Tempo, scale, effects, MIDI', openTo(settingsPath(p.name), opts.read.project, 'project', 'Project', `${p.name}: its settings`, { ...c.open, settings: p.name }), c.open?.settings === p.name),
      p?.patterns.map((n) => row(`Pattern ${n + 1}`, p.variations.get(n) ? `${p.variations.get(n)} variation file${p.variations.get(n) > 1 ? 's' : ''}` : '', openTo(patternPath(p.name, n), opts.read.pattern, 'pattern', 'Pattern', `Pattern ${n + 1}`, { ...c.open, project: p.name, pattern: n }), c.open?.project === p.name && c.open?.pattern === n)),
      p && opts.rows?.(c, p).map((r) => row(r.name, r.more ?? '', openTo(r.path, r.read, r.key, r.page, r.name, { ...c.open, file: r.path }), c.open?.file === r.path)),
      c.global && row('Global settings', 'For all projects', openTo(GLOBAL, opts.read.global, 'global', 'Global', 'The unit\'s settings', { ...c.open, global: true }), !!c.open?.global))))));
  }
  const off = g.on(EVENT, render); render();
  return { destroy() { off?.(); } };
}
