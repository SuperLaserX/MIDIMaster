// UI stage 5, the shell (intdocs/polish/UI_PROPOSALS.md entries 7 and 9): the slim keyboard dock, the front page, the
// kit's instrument column and the page head of the Samples, Generator and Wavetable pages.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { installFakeDom, change, settle } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { mountKeyboard, keyWindow } from '../js/core/ui/keyboard.js';
import { homeView, loadPlanned } from '../js/shell/home.js';
import { deviceCounts, listedDevices } from '../js/shell/planned.js';

await loadPlanned(); // (the front page draws the planned devices after its first paint)
import { SETTING_DEFAULTS } from '../js/core/settings.js';

const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const had = Object.fromEntries(['localStorage', 'addEventListener', 'matchMedia', 'ResizeObserver', 'window'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const put = (k, value) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
const kept = new Map();
let restore;
before(() => {
  restore = installFakeDom();
  put('localStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) });
});
after(() => { restore(); for (const [k, d] of Object.entries(had)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } });

// ------------------------------------------------------------ the keyboard dock
/** The dock on a page: its keys, what it sent and the window's key handlers. */
function dock({ collapsed = null, low = false } = {}) {
  const sent = [], onKey = {}, media = { matches: low, addEventListener: (t, f) => { media.on = f; } };
  put('matchMedia', () => media);
  if (!globalThis.window) put('window', { addEventListener() {} });
  const win = globalThis.window;
  const was = win.addEventListener;
  win.addEventListener = (t, f) => { (onKey[t] ??= []).push(f); };
  const app = { collapsed, connected: true, transport: { output: {} }, client: { noteOn: (c, n, v) => sent.push(['on', c, n, v]), noteOff: (c, n) => sent.push(['off', c, n]), sendNow() {}, sendAt() {} }, error(e) { throw e; } };
  const root = document.createElement('div');
  let kb;
  try { kb = mountKeyboard(root, app, {}); } finally { win.addEventListener = was; }
  const one = (c) => cls(root, c)[0];
  const press = (type, key) => { for (const f of onKey[type] || []) f({ key, target: { closest: () => null } }); };
  return { root, app, kb, sent, media, one, press, notes: () => one('kbd').childNodes.map((k) => Number(k.dataset.note)), folded: () => root.classList.contains('collapsed') };
}

test('keyWindow: 18 to 28 px a white key, more in a wide dock, fewer in a narrow one around the octave played', () => {
  const count = ([a, z]) => z - a + 1;
  assert.deepEqual(keyWindow(0), [14, 63], 'no layout: C1 to C8');
  assert.deepEqual(keyWindow(1200), [14, 63]);
  for (const w of [372, 700, 900, 1200, 1650, 1900]) {
    const px = w / count(keyWindow(w));
    assert.ok(px >= 18 && px <= 28.01, `${w} px: ${px}`);
  }
  assert.deepEqual(keyWindow(4000), [0, 74], 'all of MIDI at most');
  // the two octaves of the computer keys are always in view (as far as MIDI has them)
  for (const w of [300, 500, 1200, 1700]) for (let o = 0; o <= 7; o++) {
    const [a, z] = keyWindow(w, o);
    const c = (o + 1) * 7;
    assert.ok(a <= c && z >= Math.min(74, c + 13), `${w} px, octave ${o}: ${a}..${z} holds ${c}`);
    assert.ok(a >= 0 && z <= 74);
  }
});

test('dock: one line of controls with names; the keys follow the octave and keep the sounding note', () => {
  const d = dock();
  const bar = d.one('kbd-bar');
  for (const c of bar.findAll((e) => ['BUTTON', 'SELECT', 'INPUT'].includes(e.tagName))) {
    const name = c.getAttribute('aria-label') || c.getAttribute('title') || c.textContent;
    assert.ok(name && name.trim(), `a control without a name: ${c.tagName} ${c.getAttribute('class')}`);
  }
  assert.ok(!/Z-M/.test(bar.textContent), 'the computer keys are a tooltip');
  assert.match(d.one('kbd-hint').getAttribute('title'), /Computer keys: Z to M/);
  assert.equal(d.notes()[0], 24);
  assert.equal(d.notes().at(-1), 108);
  assert.equal(d.one('kbd').childNodes[0].dataset.c, 'C1', 'each C has its name');
  d.press('keydown', 'z');
  assert.deepEqual(d.sent, [['on', 0, 48, 100]]);
  const [down, up] = cls(d.root, 'kbd-step');
  up.click(); up.click(); up.click(); up.click();
  assert.equal(d.one('kbd-oct').textContent, 'C7');
  assert.equal(d.notes().at(-1), 119, 'the highest computer key is in view');
  const held = () => d.one('kbd').childNodes.filter((k) => k.classList.contains('on')).map((k) => Number(k.dataset.note));
  assert.deepEqual(held(), [48], 'a held key stays lit when the keys are drawn again');
  d.kb.allOff();
  assert.deepEqual(held(), []);
  assert.deepEqual(d.sent.at(-1), ['off', 0, 48]);
  down.click();
  assert.equal(d.one('kbd-oct').textContent, 'C6');
});

test('dock: the pattern panel opens over its arrow, says its choices beside it, and closes with Escape', () => {
  const d = dock();
  const pop = d.one('kbd-pop'), more = d.one('kbd-more');
  assert.equal(pop.hidden, true);
  more.click();
  assert.equal(pop.hidden, false);
  assert.equal(more.getAttribute('aria-expanded'), 'true');
  const labels = pop.childNodes.filter((x) => !x.hidden).map((x) => x.childNodes[0].textContent);
  assert.deepEqual(labels, ['Pattern', 'Key', 'Scale', 'Chord progression', 'Tempo (BPM)']);
  const sel = pop.findAll((e) => e.tagName === 'SELECT');
  change(sel[1], '2');
  assert.match(d.one('kbd-now').textContent, /D Major, 120 BPM$/);
  change(sel[0], 'drums');
  assert.deepEqual(pop.childNodes.filter((x) => !x.hidden).map((x) => x.childNodes[0].textContent), ['Pattern', 'Drum channel', 'Tempo (BPM)']);
  assert.ok(!/Major/.test(d.one('kbd-now').textContent), 'drums have no key');
  more.click();
  assert.equal(pop.hidden, true);
  assert.equal(more.getAttribute('aria-expanded'), 'false');
});

test('dock: the keys fold away; a low window does it by itself until the person chooses', () => {
  let d = dock();
  const btn = d.one('kbd-fold');
  assert.equal(d.folded(), false);
  assert.equal(btn.getAttribute('title'), 'Hide the keys');
  btn.click();
  assert.equal(d.folded(), true);
  assert.equal(d.app.collapsed, true);
  assert.equal(btn.getAttribute('aria-expanded'), 'false');
  assert.equal(btn.getAttribute('aria-label'), 'Show the keys');
  d.press('keydown', 'z');
  assert.equal(d.sent.length, 1, 'the computer keys go on playing');
  btn.click();
  assert.equal(d.folded(), false);
  assert.equal(d.app.collapsed, null, 'back to what the window gives');
  d.media.matches = true; d.media.on();
  assert.equal(d.folded(), true, 'the window became low');
  btn.click();
  assert.equal(d.app.collapsed, false, 'shown on purpose in a low window');
  assert.equal(d.folded(), false);
  d = dock({ collapsed: true });
  assert.equal(d.folded(), true, 'kept between sessions');
  assert.equal(SETTING_DEFAULTS.keyboard.collapsed, null);
  assert.match(readFileSync(new URL('../js/shell/app.js', import.meta.url), 'utf8'), /set collapsed\(v\) \{ shell\.settings\.update\(\{ keyboard: \{ collapsed: v \} \}\); \}/);
});

// ------------------------------------------------------------ the front page
const shellOf = (more = {}) => ({ on: () => () => {}, go() {}, renderNav() {}, clearRecent() {}, clearConnected() {}, openConnected() {}, scanConnected: async () => {}, ux: {}, ...more });

test('front page: a card says what its group does not; the maker order drops the maker', () => {
  kept.clear();
  const root = document.createElement('div');
  const v = homeView(root, shellOf());
  const groups = () => cls(root, 'dev-family').map((f) => ({ label: cls(f, 'dev-family-head')[0]?.textContent.replace(/\d+$/, ''), cards: cls(f, 'dev-card') }));
  const fm = groups().find((g) => g.label === 'FM synthesizers');
  assert.ok(fm.cards.every((c) => cls(c, 'dev-maker').length === 1), 'by type: the maker is on each card');
  assert.ok(fm.cards.filter((c) => cls(c, 'dev-type').length === 0).length > fm.cards.length / 2, 'the usual type is said by the heading');
  for (const g of groups()) assert.ok(new Set(g.cards.flatMap((c) => cls(c, 'dev-type').map((x) => x.textContent))).size <= 8);
  const sort = root.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('Sort by type'))[0];
  change(sort, 'maker');
  const korg = groups().find((g) => g.label === 'Korg');
  assert.ok(korg.cards.every((c) => !cls(c, 'dev-maker').length && cls(c, 'dev-type').length === 1));
  change(sort, 'name');
  assert.ok(groups()[0].cards.every((c) => cls(c, 'dev-maker').length === 1 && cls(c, 'dev-type').length === 1));
  assert.ok(!cls(root, 'stat').length, 'the counts are said once, in the sentence');
  assert.match(cls(root, 'hero')[0].textContent, /^Devices\d+ devices with an editor\. \d+ devices planned\.$/);
  v.destroy();
});

test('front page: the list holds every device the sentence counts; the filter line gives the same number', () => {
  kept.clear();
  const c = deviceCounts();
  const { listed, others } = listedDevices();
  assert.equal(listed.length, c.editors + c.planned, 'editors and planned devices, one row each');
  assert.equal(listed.filter((d) => d.planned).length, c.planned);
  assert.equal(listed.filter((d) => d.planned && !d.openable).length + listed.filter((d) => d.openable).length, listed.length, 'no editor is lost');
  assert.ok(listed.every((d) => d.maker && d.model && d.type), 'each has a maker, a model and a type');
  assert.ok(!others.some((d) => listed.includes(d) || d.hasDef));
  const root = document.createElement('div');
  const v = homeView(root, shellOf());
  const line = () => cls(root, 'dev-filters')[0].findAll((e) => e.tagName === 'SPAN' && / of \d+ devices/.test(e.textContent) && !e.childNodes.some((x) => x.tagName))[0].textContent;
  const total = c.editors + c.planned;
  assert.equal(line(), `${total} of ${total} devices`);
  const drawn = () => cls(root, 'dev-sections')[0].childNodes.map((x) => [cls(x, 'dev-section-head')[0].textContent, x.findAll((e) => e.classList.contains('dev-card') || e.classList.contains('dev-row')).length]);
  assert.deepEqual(drawn(), [[`Available editors${c.editors}`, c.editors], [`Planned${c.planned}`, c.planned], [`No editor planned${others.length}`, others.length]]);
  // a device known by name only is a line, not a button; the status filter lists the planned ones alone
  const plain = cls(root, 'plain');
  assert.ok(plain.length > 100 && plain.every((e) => e.tagName === 'DIV'));
  const status = root.findAll((e) => e.tagName === 'SELECT').find((x) => x.textContent.includes('Planned devices'));
  change(status, 'planned');
  assert.equal(line(), `${c.planned} of ${total} devices`);
  change(status, 'midi');
  const search = root.findAll((e) => e.tagName === 'INPUT')[0];
  search.value = others[0].title;
  search.dispatchEvent(new Event('input'));
  assert.match(line(), new RegExp(`^\\d+ of ${total} devices, \\d+ with no editor planned$`));
  v.destroy();
  kept.clear();
});

test('front page: "Connected" is one line until a scan was made', () => {
  kept.clear();
  kept.set('midimaster.recent', JSON.stringify(['korg-m1']));
  const line = (shell) => { const root = document.createElement('div'); homeView(root, shell); return { root, el: cls(root, 'conn-line')[0] }; };
  const { root, el } = line(shellOf({ real: { access: null } }));
  if (!cls(root, 'dev-family').length || !el) assert.fail('no line');
  assert.match(el.textContent, /^ConnectedMIDI offFind my units$/);
  assert.ok(!el.findAll((e) => e.tagName === 'BUTTON')[0].classList.contains('primary'), 'a neutral button');
  assert.match(line(shellOf({ real: { access: {} } })).el.textContent, /Not looked for yet/);
  assert.match(line(shellOf({ demo: true, real: { access: null } })).el.textContent, /Not looked for yet/);
  kept.clear();
});

// ------------------------------------------------------------ the kit, the page heads
test('kit: the note and the instrument columns are marked to stay in view', async () => {
  const { kitView } = await import('../js/devices/generic/views/kit.js');
  const obj = { key: 'kit', params: [], kit: { maps: () => [{ key: 'a', label: 'Map A', kit: { label: 'Kit', notes: [{ note: 36, label: 'Kick' }] } }], columns: [{ key: 'l', label: 'Level' }], param: () => null } };
  const draw = (more = {}) => kitView({ g: { ctx: {} }, obj: { ...obj, kit: { ...obj.kit, ...more } }, st: {}, data: () => new Uint8Array(4), change() {} });
  const el = draw();
  const rows = el.findAll((e) => e.tagName === 'TR');
  assert.ok(rows.length === 2 && rows.every((r) => r.childNodes[0].classList.contains('kit-note') && r.childNodes[1].classList.contains('kit-inst')));
  assert.ok(draw({ places: true }).findAll((e) => e.tagName === 'TR').every((r) => r.childNodes[0].classList.contains('kit-inst')));
  const first = (more) => draw(more).findAll((e) => e.tagName === 'TH')[0].textContent;
  assert.deepEqual([first({ places: true }), first({ places: 'Voice' }), first()], ['Pad', 'Voice', 'Note'], 'a text names the column of the places');
  const none = { maps: () => [{ key: 'a', label: 'Map A', kit: { label: 'Kit', notes: [] } }] }, words = (more) => draw({ ...none, ...more }).findAll((e) => e.tagName === 'TD').map((e) => e.textContent);
  assert.deepEqual([words(), words({ places: true })], [['No instruments. Tick Show all notes.'], ['No instruments.']], 'an empty table says so');
  assert.match(css, /\n\.kit-table \.kit-inst \{ position: sticky; left: var\(--note-w\);/);
});

test('Samples page: title, sample number and the two transfers in the page head', async () => {
  const { samplesView } = await import('../js/devices/generic/views/samples.js');
  const g = Object.assign(new Emitter(), { def: { sdsFirst: 1 }, entry: { model: 'Test' } });
  const root = document.createElement('div');
  samplesView(root, g).destroy();
  const head = cls(root, 'obj-head')[0];
  assert.deepEqual(head.childNodes.map((e) => e.tagName), ['H1', 'DIV']);
  const acts = head.childNodes[1];
  assert.ok(acts.classList.contains('obj-actions'));
  assert.deepEqual(acts.findAll((e) => e.tagName === 'BUTTON').map((b) => [b.textContent.trim(), b.findAll((e) => e.tagName === 'WA-ICON')[0].getAttribute('name')]), [['Receive as WAV', 'download'], ['Send a WAV file', 'paper-plane']]);
  assert.equal(acts.findAll((e) => e.tagName === 'INPUT')[0].value, 1);
  await settle(1);
});

test('the style sheet: the dock is one line over 48 px keys, the group headings stay under the filters', () => {
  assert.match(css, /\n\.kbd-bar \{ display: flex; align-items: center; gap: 8px; height: 36px;/);
  assert.match(css, /\n\.kbd \{ position: relative; height: 48px;/);
  assert.match(css, /\n\.dev-family > \.dev-family-head \{ position: sticky; top: calc\(var\(--dev-filters-h, 58px\) \+ var\(--dev-goto-h, 0px\) - var\(--main-pt, 24px\)\);/);
  assert.match(css, /\n\.collapsed > \.kbd \{ display: none; \}/);
});
