// Polyend Synth: the scenes on its card, and the settings of the unit. A scene is a folder in Scenes; opening one puts its files on the pages
// Scene, Sequences, Chords and Effects; saving writes the files that differ, reads them back, and keeps the ones they replace for Put back.
// Nothing is deleted. A file that no page shows (pads.grid) stays as it is.
import { h, clear, toast, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import * as X from './polyend-synth-protocol.js';
import * as Q from './polyend-synth-scene-protocol.js';
import * as D from './polyend-synth-scene.js';
import * as C from './polyend-card.js';

const EVENT = 'polyend-card', DIR = 'Scenes', PACKS = 'ChordPacks', GLOBAL = 'globalSettings', UNIT = 'Synth', three = [0, 1, 2], open = new WeakMap(), found = new WeakMap();
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
const refuse = (what) => { throw new Error(`The Synth would not load ${what}.`); };
/** The scenes of a card: { name, path }. */
export async function scan(card) {
  const o = [], walk = async (path, depth) => { const l = await card.tree.list(path); if (depth && l.some((x) => !x.dir && x.name.toLowerCase() === 'settings')) { o.push({ name: path.split('/').pop(), path }); return; } if (depth < 3) for (const x of l) if (x.dir) await walk(`${path}/${x.name}`, depth + 1); };
  await walk(DIR, 0); const packs = (await card.tree.list(PACKS)).filter((x) => !x.dir && /\.palette$/i.test(x.name)).map((x) => ({ name: x.name.replace(/\.palette$/i, ''), path: `${PACKS}/${x.name}` }));
  const r = { scenes: o.sort(byName), packs: packs.sort(byName), global: (await card.tree.list('')).some((x) => !x.dir && x.name.toLowerCase() === GLOBAL.toLowerCase()) }; found.set(card, r); D.setScenes(sceneNames(card)); return r;
}
export const sceneNames = (card) => (found.get(card)?.scenes ?? []).map((x) => x.name);
/** The scene the pages show: { name, path or null, was: Map(file -> bytes as the unit would write them), sounds: [bytes] of the three patches }. */
export function sceneOf(g) {
  if (!open.has(g)) open.set(g, { name: null, path: null, was: new Map(), sounds: three.map(() => X.writePatch(X.initPatch(4))) });
  return open.get(g);
}
const READ = {
  settings: (b) => { const d = Q.readSettings(b); return d && [d, Q.SETTINGS.write(d)]; }, palette: (b) => { const d = Q.PACK.read(b); return d && [d, Q.writePack(d)]; },
  seq: (b) => { const d = Q.readSeq(b); return d && [d, Q.writeSeq(d)]; }, patch: (b) => { const d = X.readPatch(b); return d && [d, X.writePatch(d)]; },
};
export async function openScene(g, at) {
  const c = C.cardOf(g), was = new Map(), part = async (file, kind) => { const b = await c.tree.read(`${at.path}/${file}`) ?? refuse(`${at.name}: it has no file ${file}`), r = READ[kind](b) ?? refuse(`the file ${file} of ${at.name}`); was.set(file, r[1]); return r[0]; };
  const settings = await part('settings', 'settings'), seq = D.initSequences(), sounds = [], fx = D.initEffects(), pack = D.initChords();
  for (const k of three) { seq.set(await part(`${k}.seq`, 'seq'), k * Q.SEQ.size); sounds.push(X.writePatch(await part(`${k}.patch`, 'patch'))); }
  for (const k of three) { const e = await part(`${k + 3}.patch`, 'patch'); if (X.engineOf(e).id !== Q.EFFECT_IDS[k]) refuse(`the file ${k + 3}.patch of ${at.name}`); fx.set(e, k * X.PATCH_BYTES); }
  pack.set(await part('chordpack.palette', 'palette'));
  open.set(g, { name: at.name, path: at.path, was, sounds, pack: D.packName(pack) });
  for (const [k, d] of [['scene', settings], ['seq', seq], ['chords', pack], ['effects', fx]]) g.setObjectData(k, d);
  g.emit?.(EVENT);
}
const data = (g, key, init) => g.objectData?.[key] ?? init();
/** Every file of the scene as the pages show it now: Map(file -> bytes). */
export function sceneFiles(g, name = null) {
  const s = Uint8Array.from(data(g, 'scene', Q.initSettings)), seq = Uint8Array.from(data(g, 'seq', D.initSequences)), pack = data(g, 'chords', D.initChords), fx = data(g, 'effects', D.initEffects), at = Q.SETTINGS.at, o = new Map();
  const bad = Q.packProblem(D.packPart(pack)); if (bad) throw new Error(`Chords page: ${bad}`);
  if (three.reduce((n, k) => n + Q.valueAt(s, at('slot', k, 'voices')), 0) > 8) throw new Error('Scene page: the three synths can have 8 voices together.');
  if (name) Q.setAt(s, at('name'), name); if (D.packName(pack) !== sceneOf(g).pack) Q.setAt(s, at('pack'), D.packName(pack).slice(0, 31));
  o.set('settings', Q.SETTINGS.write(s));
  for (const k of three) { const own = Q.valueAt(s, at('ownSwing', k)), part = D.seqPart(seq, k); Q.setAt(part, Q.SEQ.at('head', 'swing'), own === Q.SWING_GLOBAL ? Q.valueAt(s, at('swing')) : own); o.set(`${k}.seq`, Q.writeSeq(part)); o.set(`${k}.patch`, sceneOf(g).sounds[k]); }
  for (const k of three) o.set(`${k + 3}.patch`, X.writePatch(D.effectPart(fx, k))); o.set('chordpack.palette', Q.writePack(D.packPart(pack)));
  return o;
}
export const changedFiles = (g) => { const { was } = sceneOf(g); return [...sceneFiles(g)].filter(([f, b]) => !was.has(f) || !same(was.get(f), b)); };
/** Save the open scene over its files. */
export async function saveScene(g, { confirm = confirmDialog } = {}) {
  const s = sceneOf(g); if (!s.path) return null; const files = changedFiles(g); if (!files.length) return { ...s, count: 0 };
  if (!(await confirm('Replace the scene', `${s.name} is already on the card. Replace ${files.length === 1 ? 'the file' : `the ${files.length} files`} that you changed?`, 'Replace', true))) return null;
  await C.writeAll(g, files.map(([f, b]) => [`${s.path}/${f}`, b]), s.name, UNIT); for (const [f, b] of files) s.was.set(f, b);
  return { ...s, count: files.length };
}
/** Save it under a new name: a new folder, with the files that no page shows as well. */
export async function saveNew(g, { form = formDialog } = {}) {
  const c = C.cardOf(g), s = sceneOf(g), r = await form('Save as a new scene', [{ key: 'name', label: 'Name', type: 'text', value: s.name ? `${s.name} 2`.slice(0, 31) : '' }], 'Save'); if (!r) return null;
  const name = C.cleanName(r.name).slice(0, 31).trim(); if (!name) throw new Error('A scene needs a name.');
  const { scenes } = await scan(c), parent = s.path ? s.path.slice(0, s.path.lastIndexOf('/')) : DIR, path = `${parent}/${name}`; if (scenes.some((x) => x.path.toLowerCase() === path.toLowerCase()) || (await c.tree.list(path)).length) throw new Error(`${name} is already on the card. Choose another name.`);
  const files = sceneFiles(g, name); if (s.path) for (const x of await c.tree.list(s.path)) if (!x.dir && !files.has(x.name.toLowerCase())) { const b = await c.tree.read(`${s.path}/${x.name}`); if (b) files.set(x.name, b); }
  await C.writeAll(g, [...files].map(([f, b]) => [`${path}/${f}`, b]), name, UNIT);
  open.set(g, { name, path, was: files, sounds: s.sounds, pack: D.packName(data(g, 'chords', D.initChords)) }); const d = Uint8Array.from(data(g, 'scene', Q.initSettings)); Q.setAt(d, Q.SETTINGS.at('name'), name); g.setObjectData('scene', d); await scan(c); g.emit?.(EVENT); return { name };
}
/** The patch of the Patch page into the open scene: for one of the three synths. */
export async function useInScene(g, d, { form = formDialog } = {}) {
  const s = sceneOf(g), r = await form(`Use in the scene${s.name ? ` ${s.name}` : ''}`, [{ key: 'synth', label: 'Synth', type: 'select', value: '0', options: three.map((k) => ({ value: String(k), label: `Synth ${k + 1}` })) }], 'Use'); if (!r) return null;
  const k = Number(r.synth), o = Uint8Array.from(data(g, 'scene', Q.initSettings)), at = Q.SETTINGS.at; if (!three.includes(k)) return null;
  s.sounds = s.sounds.map((b, j) => (j === k ? X.writePatch(d) : b)); Q.setAt(o, at('slot', k, 'name'), X.nameOf(d).slice(0, 31)); Q.setAt(o, at('slot', k, 'engine'), X.engineOf(d).id);
  Q.setAt(o, at('slot', k, 'voices'), Math.min(Q.valueAt(o, at('slot', k, 'voices')), D.mostVoices(o, k))); g.setObjectData('scene', o); g.emit?.(EVENT); return k;
}
export function openSound(g, k) { const n = Q.valueAt(data(g, 'scene', Q.initSettings), Q.SETTINGS.at('slot', k, 'name')), d = X.readPatch(sceneOf(g).sounds[k], C.cleanName(n)); g.setObjectData('patch', d); return X.nameOf(d); }
export async function openPack(g, at) { const d = Q.readPack(await C.cardOf(g).tree.read(at.path) ?? new Uint8Array(0)) ?? refuse(at.name), o = D.initChords(); o.set(d); g.setObjectData('chords', o); }
export async function savePack(g, d, { confirm = confirmDialog } = {}) {
  const part = D.packPart(d), bad = Q.packProblem(part), name = C.cleanName(D.packName(d)); if (bad) throw new Error(bad); if (!name) throw new Error('A chord pack needs a name.');
  const c = C.cardOf(g), path = `${PACKS}/${name}.palette`; if (await c.tree.read(path) && !(await confirm('Replace the chord pack', `${name} is already on the card. Replace it?`, 'Replace', true))) return null;
  await C.writeAll(g, [[path, Q.writePack(part)]], name, UNIT); await scan(c); g.emit?.(EVENT); return name;
}
export async function openGlobals(g) { const c = C.cardOf(g); if (!found.has(c)) await scan(c); const d = Q.readGlobals(await C.cardOf(g).tree.read(GLOBAL) ?? refuse('its settings: they are not on this card')) ?? refuse('its settings'); g.setObjectData('unit', d); }
export async function saveGlobals(g, d, { confirm = confirmDialog } = {}) {
  const c = C.cardOf(g); if (await c.tree.read(GLOBAL) && !(await confirm('Replace the settings', 'The settings of the unit are already on the card. Replace them?', 'Replace', true))) return false;
  await C.writeAll(g, [[GLOBAL, Q.GLOBALS.write(d)]], 'The settings of the unit', UNIT); return true;
}

const NOTE = 'Open the card first (Card page). Load the scene again on the Synth after you save it: the one in use there is a copy, and stays as it is until then.';
export function scenesPage(root, g, chooseCard) {
  const top = h('div.obj-top.groove-top'), body = h('div'), guard = (label, fn) => async () => { try { await fn(); } catch (err) { g.error(err, label); } }; root.append(top, body); let gone = false;
  const row = (name, more, isOpen, label, fn) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { onclick: guard(label, fn) }, isOpen ? 'Open again' : 'Open')), h('td', name), h('td.muted', more));
  const table = (...rows) => h('div.table-wrap.kit-wrap', h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Name'), h('th', ''))), h('tbody', rows)));
  async function render() {
    const c = C.cardOf(g), l = c && (found.get(c) ?? await scan(c)); if (gone) return; const s = sceneOf(g); clear(top); clear(body);
    top.append(h('h1', 'Scenes'), ...(c ? [
      h('button.btn.small.primary', { disabled: !s.path, title: 'Writes the files that you changed, and reads them back', onclick: guard('Save the scene', async () => { const r = await saveScene(g); if (r) toast(r.count ? `${r.name} is on the card.` : 'Nothing has changed.', 'good', 3000); }) }, 'Save scene'),
      h('button.btn.small', { title: 'Into a new folder on the card', onclick: guard('Save the scene', async () => { const r = await saveNew(g); if (r) toast(`${r.name} is on the card.`, 'good', 3000); }) }, 'Save as new'),
      h('button.btn.small', { disabled: !c.before, title: 'The files that the last save replaced', onclick: guard('Put back', async () => { const k = await C.putBack(g); if (k) toast(`${k.name} is on the card as before. Open it again to see it.`, 'good', 3500); }) }, 'Put back'),
    ] : [h('button.btn.small.primary', { onclick: guard('Open the card', chooseCard) }, 'Open the card')]), shortNote(NOTE));
    if (!c) { body.append(h('div.card.wide', h('div.empty', 'No card open.'))); return; }
    const settings = data(g, 'scene', Q.initSettings), at = Q.SETTINGS.at;
    body.append(h('div.card.wide', h('div.row', h('b', 'On the card'), h('span.muted', `${l.scenes.length} scene${l.scenes.length === 1 ? '' : 's'}`)), table(...l.scenes.map((x) => row(x.name, '', x.path === s.path, 'Open the scene', async () => { await openScene(g, x); toast(`${x.name} is open: pages Scene, Sequences, Chords and Effects.`, 'good', 3500); })))),
      h('div.card.wide', h('div.row', h('b', `Patches of ${s.name ?? 'the new scene'}`)), table(...three.map((k) => row(`Synth ${k + 1}: ${Q.valueAt(settings, at('slot', k, 'name')) || 'Unnamed'}`, Q.engineName(Q.valueAt(settings, at('slot', k, 'engine'))), false, 'Open the patch', async () => { toast(`${openSound(g, k)} is on the Patch page. Use in the scene puts it back.`, 'good', 3500); })))),
      h('div.card.wide', h('div.row', h('b', 'Chord packs and settings')), table(...l.packs.map((x) => row(x.name, 'Chord pack', false, 'Open the chord pack', async () => { await openPack(g, x); toast(`${x.name} is on the Chords page.`, 'good', 2500); })), l.global && row('Settings of the unit', 'MIDI, pads, colours', false, 'Open the settings', async () => { await openGlobals(g); toast('The settings are on the Unit page.', 'good', 2500); }))));
  }
  const go = () => render().catch((err) => g.error(err, 'Scenes')), off = g.on(EVENT, go); go();
  return { destroy() { gone = true; off?.(); } };
}
