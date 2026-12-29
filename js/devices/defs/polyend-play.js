// Polyend Play (2022): a groovebox with 8 sample tracks and 8 MIDI tracks. Its MIDI input takes notes and clock only, so this editor works
// with the files on its card: patterns, the settings of a project, the settings of the unit. Everything here comes from its own program
// (1.6.0, a plain Cortex-M7 program), run in tools/polyend/play_emu.py. polyend-play-plus.js is the Play+. docs/devices/polyend-play.md.
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import * as X from './polyend-play-protocol.js';
import * as S from './polyend-play-pattern.js';
import * as F from './polyend-play-project.js';
import * as C from './polyend-play-card.js';

const bytesOf = async (f) => new Uint8Array(await f.arrayBuffer());
/** A pattern of our own for the demo: kick, snare, hat, and a bass line on a MIDI track. */
function demoPattern(plus) {
  const d = X.initPattern(plus), hit = (t, steps, sample, more = {}) => steps.forEach((s) => { X.turnOn(d, t, s); X.setValue(d, t, s, 9, sample); for (const [i, v] of Object.entries(more)) X.setValue(d, t, s, Number(i), v); });
  hit(0, [0, 4, 8, 12], 0); hit(1, [4, 12], 1, { 8: 2500 }); hit(2, [0, 2, 4, 6, 8, 10, 12, 14], 2, { 0: 5600, 1: 2000 }); X.setValue(d, 2, 14, 16, 1); X.setValue(d, 1, 12, 18, 11);
  [[0, 36], [3, 36], [6, 39], [10, 34]].forEach(([s, n]) => { X.turnOn(d, 8, s); X.setValue(d, 8, s, 6, n); X.setValue(d, 8, s, 9, 0); X.setValue(d, 8, s, 2, 40 + 6 * s); });
  X.setHead(d, 2, 'swing', 58); X.setTempo(d, 124); return d;
}
const demoCard = (plus, others = {}) => {
  const p = X.initProject(plus); X.setTextAt(p, X.P.name, 32, 'Demo song'); X.setFloat(p, X.P.tempo, 124);
  const none = new Uint8Array(0);
  return C.memoryCard({ 'Demo song/settings': X.writeProject(p), 'Demo song/patterns/0.pattern': X.writePattern(demoPattern(plus)), 'Demo song/patterns/1.pattern': X.writePattern(X.initPattern(plus)), 'Demo song/samples/000 Kick.wav': none, 'Demo song/samples/001 Snare.wav': none, 'Demo song/samples/002 Hat.wav': none, ...Object.fromEntries(Object.entries(others).map(([n, b]) => [`Demo song/${n}`, b])), globalSettings: X.writeGlobal(X.initGlobal()) });
};

/** more: what only the Play+ has (polyend-play-patches.js): { objects(tools), pages(tools), files, readFile, demo(g), projectFiles, also, rows, coverage }. */
export function playDefinition({ plus, unit, more = {} }) {
  const id = plus ? 'polyend-play-plus' : 'polyend-play', choose = (g) => C.chooseCard(g, id, more.also && ((root) => more.also(g, root))), needCard = async (api) => { ready(api.g); return C.cardOf(api.g) ?? choose(api.g); };
  const read = { pattern: (b) => X.readPattern(b, plus), project: (b) => X.readProject(b, plus), global: (b) => (b.length ? X.readGlobal(b) : null) };
  /** The samples of the open project, for the lists; the demo has a card of its own. */
  function ready(g) {
    if (g.demo && !C.cardOf(g)) { C.setCard(g, demoCard(plus, more.projectFiles?.() ?? {})); more.demo?.(g); }
    const sync = () => { const c = C.cardOf(g); S.setSamples(C.projectOf(c, c?.open?.project)?.samples); }; g.polyendSamples ??= g.on?.('polyend-play-card', sync) ?? true; sync();
  }
  const refuse = (what) => { throw new Error(`This is no ${what} that the ${unit} would load.`); };
  const openFile = (ext, key, what) => async (api) => { const [f] = await (api.pickFiles ?? pickFiles)(ext, false) ?? []; if (!f) return; const d = read[key](await bytesOf(f)) ?? refuse(what); api.g.setObjectData(key, d); api.toast(`${f.name} is open.`, 'good', 2500); };
  const down = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name);
  const pattern = {
    key: 'pattern', page: 'Pattern', icon: '▦', label: 'Pattern', mainlib: false, generator: false, notLive: true, size: X.PATTERN_SIZE, init: () => X.initPattern(plus), name: () => '',
    params: S.PARAMS, layout: S.LAYOUT, groupInfo: S.INFO, cols: 4,
    note: `Open a pattern on the Card page, and save it there. The ${unit} shows the change when it opens the project again. Tracks 1 to 8 play samples, 9 to 16 MIDI. The active variation of each track is in the pattern; the others have files of their own.`,
    actions: [
      { label: 'Save to card', title: 'Into a project on the card, read back to check', run: async (api) => { if (!await needCard(api)) return; const t = await C.savePattern(api.g, X.writePattern(api.data), api.dialogs); if (t) api.toast(`${t} is on the card.`, 'good', 3000); } },
      { label: 'Open file', title: 'A single .pattern file', run: openFile('.pattern', 'pattern', 'pattern') },
      { label: 'Save as file', title: 'A .pattern file on this computer', run: (api) => down(api, X.writePattern(api.data), `${C.cardOf(api.g)?.open?.pattern ?? 0}.pattern`) },
      { label: 'Open track file', title: 'A variation (.track) in place of the steps of the track shown', run: async (api) => {
        const [f] = await (api.pickFiles ?? pickFiles)('.track', false) ?? []; if (!f) return; const d = Uint8Array.from(api.data), t = X.shownTrack(d); if (!X.putTrack(d, t, await bytesOf(f))) refuse('track'); api.g.setObjectData('pattern', d); api.toast(`${f.name} is track ${t + 1} now.`, 'good', 2500);
      } },
      { label: 'Save track file', title: 'The track shown, as a .track file: pattern, track, variation', run: (api) => { const t = X.shownTrack(api.data); down(api, X.writeTrack(api.data, t), `${C.cardOf(api.g)?.open?.pattern ?? 0}-${t}-${X.head(api.data, t, 'variation')}.track`); } },
    ],
  };
  const saveAt = (path, write, what) => async (api) => { if (!await needCard(api)) return; const c = C.cardOf(api.g), p = path(c); if (!p) throw new Error('Open the settings of a project on the Card page first.'); if (await C.store(api.g, p, write(api.data), what(c), api.dialogs)) api.toast(`${what(c)}: on the card.`, 'good', 3000); };
  const project = {
    key: 'project', page: 'Project', icon: '◫', label: 'Project', mainlib: false, generator: false, notLive: true, size: X.PROJECT_SIZE, init: () => X.initProject(plus), name: F.projectName, params: F.PROJECT_PARAMS, sections: F.PROJECT_SECTIONS, layout: F.PROJECT_LAYOUT, groupInfo: F.PROJECT_INFO, cols: 3,
    note: `The settings of a project. Open them on the Card page. The ${unit} uses them when it opens the project again.`,
    actions: [
      { label: 'Save to card', title: 'The settings of the project they came from, read back to check', run: saveAt((c) => c.open?.settings && C.settingsPath(c.open.settings), X.writeProject, (c) => `The settings of ${c.open.settings}`) },
      { label: 'Open file', title: 'A single settings file of a project', run: openFile('', 'project', 'project file') },
      { label: 'Save as file', title: 'A settings file on this computer', run: (api) => down(api, X.writeProject(api.data), safeFileName(`${F.projectName(api.data) || 'project'} settings`)) },
    ],
  };
  const global = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', mainlib: false, generator: false, notLive: true, size: X.GLOBAL_SIZE, init: X.initGlobal, name: () => '', params: F.GLOBAL_PARAMS, layout: F.GLOBAL_LAYOUT, cols: 3,
    note: `For all projects. Open them on the Card page. The ${unit} reads them when it starts.`,
    actions: [{ label: 'Save to card', title: 'Read back to check', run: saveAt(() => C.GLOBAL, X.writeGlobal, () => 'The global settings') }],
  };
  const tools = { ready, needCard, choose }, cardOpts = { unit, id, read, also: more.also, rows: more.rows, note: `On the ${unit}: Settings, Enter USB Storage Mode. It then shows as a drive. Its card in a card reader works as well. Eject the drive before you leave the mode, then open the project again on the ${unit}: the project it has open is a copy, and Save Project there writes over yours.` };
  const file = (kind, ext, key, page, name) => ({
    kind: `${id}-${key}`, label: `${unit} ${kind}`, accept: ext || undefined, ext, identify: (b, n) => ((ext ? String(n ?? '').toLowerCase().endsWith(ext) : /settings$/i.test(String(n ?? '')) && key === 'project') && read[key](b) ? { name: String(n).replace(/^.*[\\/]/, ''), notes: kind } : null),
    actions: [{ label: 'Open', title: `On the ${page} page`, run: async (api, e) => { api.g.setObjectData(key, read[key](e.bytes)); api.toast(`${name} is on the ${page} page.`, 'good', 2500); } }],
  });
  return {
    simulate: () => ({ state: {}, handle: () => null }), deviceId: false, sds: false, identity: false, minGap: 1, speedTest: false,
    ports: plus ? { input: /polyend.*play\s*(\+|plus)/i, output: /polyend.*play\s*(\+|plus)/i } : { input: /polyend.*play(?!\s*(\+|plus))/i, output: /polyend.*play(?!\s*(\+|plus))/i },
    unitSetup: [{ name: 'USB Storage Mode', value: 'On, while files are changed', where: 'Settings, Enter USB Storage Mode', need: 'the Card page. A card reader works too.', required: true }],
    coverage: `Edits the files on the ${unit}'s card: patterns with every value of every step, project settings${more.coverage ?? ''} and the unit's own settings. The ${unit} has no MIDI messages for them, so nothing is live.`,
    recognise: () => false, isOwn: () => false, describe: () => null, libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })),
    files: [file('pattern', '.pattern', 'pattern', 'Pattern', 'The pattern'), file('project settings', '', 'project', 'Project', 'The project'), ...(more.files ?? [])], ...(more.readFile ? { readFile: more.readFile } : {}),
    status: (g) => { ready(g); return []; },
    pages: [{ key: 'card', label: 'Card', icon: '▤', view: (root, g) => { ready(g); return C.cardPage(root, g, cardOpts); } }, ...(more.pages?.(tools) ?? [])],
    objects: [pattern, ...(more.objects?.(tools) ?? []), project, global], _parts: { read, demoCard: () => demoCard(plus, more.projectFiles?.() ?? {}), demoPattern: () => demoPattern(plus) },
  };
}
export default playDefinition({ plus: false, unit: 'Play' });
