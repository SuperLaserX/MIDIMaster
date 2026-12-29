// Polish, UI stage 4 (intdocs/polish/PROGRESS.md), step c: the connection chip of the top bar (UI report entry 18),
// dialogs and messages in the corner (entry 19).
//  - The chip shows the state by shape as well as colour, and two port names as "input, arrow, output".
//  - A question is a narrow dialog; one that removes or replaces data opens with the focus on Cancel.
//  - A form dialog has two columns: a number or a list takes one, a text both.
//  - A message stays by its kind: done and notes 4 s, a warning at least 8 s, an error until it is closed. At most
//    three show at a time.
// No MIDI port is used.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { installFakeDom, settle, openDialog, answer } from './helpers/fakedom.js';

let restore;
let toasts;
const hadCE = Object.getOwnPropertyDescriptor(globalThis, 'customElements');
before(() => {
  restore = installFakeDom();
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
  Element.prototype.focus = function focus() { document.activeElement = this; };
});
// A dialog sets its focus a moment after it opens: let that timer end before the page goes.
after(async () => { await new Promise((r) => setTimeout(r, 150)); restore(); if (hadCE) Object.defineProperty(globalThis, 'customElements', hadCE); else delete globalThis.customElements; });

const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const css = async () => (await readFile(new URL('../css/app.css', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// ------------------------------------------------------------ the connection chip
function shellWith() {
  const el = () => document.createElement('div');
  return import('../js/shell/app.js').then(({ Shell }) => {
    const shell = Object.create(Shell.prototype);
    shell.el = { view: el(), nav: el(), conn: el(), crumb: el(), app: el() };
    shell.device = { entry: { id: 'test-dev', model: 'Test', title: 'Maker Test' } };
    shell.real = { access: {} };
    shell.transport = shell.real;
    return shell;
  });
}
const dot = (shell) => [...cls(shell.el.conn, 'dot')[0].classList.set].filter((c) => c !== 'dot').join(' ');

test('connection chip: the state has a shape of its own', async () => {
  const shell = await shellWith();
  const t = shell.real;
  t.input = { name: 'Protein' }; t.output = { name: 'Protein' };
  shell.online = true;
  shell.renderTop();
  assert.equal(dot(shell), 'on', 'the unit answers: a full dot');
  shell.online = false;
  shell.renderTop();
  assert.equal(dot(shell), 'half', 'ports selected, no answer yet: a half dot');
  t.link = 'lost';
  shell.renderTop();
  assert.equal(dot(shell), 'wait', 'reconnecting: a ring that turns');
  assert.equal(shell.el.conn.textContent, 'Protein (reconnecting)');
  assert.match(shell.el.conn.title, /^Input: Protein\. Output: Protein\. Reconnecting\. Open the Connect page of the Test\.$/);
  t.link = 'missing';
  shell.renderTop();
  assert.equal(dot(shell), 'none', 'not connected: a hollow dot');
  assert.equal(shell.el.conn.textContent, 'Protein (not connected)');
  t.link = undefined; t.output = null;
  shell.renderTop();
  assert.equal(dot(shell), 'none', 'an input only: nothing can be sent');
  t.input = null;
  shell.renderTop();
  assert.equal(dot(shell), 'none');
  assert.equal(shell.el.conn.textContent, 'No ports');
  t.access = null;
  shell.renderTop();
  assert.equal(dot(shell), 'off', 'MIDI off: a hollow dot with a slash');
  const sheet = await css();
  for (const c of ['half', 'none', 'off', 'wait']) assert.match(sheet, new RegExp(`\\.conn \\.dot\\.${c} \\{`), c);
  assert.match(sheet, /\.conn \.dot\.wait \{[^}]*animation: spin/);
  assert.match(sheet, /\.conn \.dot\.none \{ background: transparent; border: 1\.5px solid var\(--bad\); \}/);
});

test('connection chip: two port names are input, arrow, output; at most 320 px', async () => {
  const shell = await shellWith();
  const t = shell.real;
  t.input = { name: 'Hub In' }; t.output = { name: 'Protein' };
  shell.renderTop();
  const ports = cls(shell.el.conn, 'conn-ports')[0];
  assert.deepEqual(ports.childNodes.map((e) => (e.tagName === 'WA-ICON' ? `<${e.getAttribute('name')}: ${e.getAttribute('label')}>` : e.textContent)), ['Hub In', '<arrow-right: to>', 'Protein']);
  assert.match(shell.el.conn.title, /^Input: Hub In\. Output: Protein\. Open the Connect page/);
  t.input = { name: 'Protein' };
  shell.renderTop();
  assert.deepEqual(cls(shell.el.conn, 'conn-ports')[0].childNodes.map((e) => e.textContent), ['Protein'], 'one name when both are the same');
  const sheet = await css();
  assert.match(sheet, /\.conn \{ max-width: 320px; \}/);
  assert.match(sheet, /\.conn-ports > span \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; \}/);
});

test('top bar: Ko-fi is an icon without its word under 1400 px; Panic keeps its word down to 900 px', async () => {
  const sheet = await css();
  const wide = sheet.slice(sheet.indexOf('@media (max-width: 1399px) {'));
  assert.ok(wide.length > 10, 'the rule is there');
  const block = wide.slice(0, wide.indexOf('\n}\n'));
  assert.match(block, /#link-kofi > span \{ position: absolute; width: 1px; height: 1px;/);
  assert.doesNotMatch(block, /btn-panic/);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="link-kofi"[^>]*title="Support MIDIMaster on Ko-fi"/, 'the word is in the tooltip');
  assert.match(html, /id="btn-panic"[^>]*>.*<span>Panic<\/span>/);
});

// ------------------------------------------------------------ dialogs
test('dialogs: a question is the narrow one; one that removes data opens with the focus on Cancel', async () => {
  const { confirmDialog, dialog, h } = await import('../js/core/ui/dom.js');
  const calm = confirmDialog('Send', 'Send the patch?', 'Send');
  await settle(2);
  let dlg = openDialog();
  assert.ok(dlg.classList.contains('confirm'));
  const cancel = () => openDialog().findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Cancel')[0];
  assert.equal(cancel().getAttribute('autofocus'), null, 'a harmless question: the dialog decides');
  await answer('Send');
  assert.equal(await calm, true);
  dlg.open = false;

  const red = confirmDialog('Delete', 'Delete 12 patches?', 'Delete', true);
  await settle(2);
  dlg = openDialog();
  assert.equal(cancel().getAttribute('autofocus'), '', 'Cancel has the focus');
  const del = dlg.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Delete')[0];
  assert.ok(del.classList.contains('danger'));
  assert.equal(del.getAttribute('autofocus'), null);
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(document.activeElement, cancel());
  await answer('Cancel');
  assert.equal(await red, false);
  dlg.open = false;

  // another dialog is not narrow, and takes a class of its caller
  const other = dialog('Pick', h('div', 'x'), [{ label: 'OK', value: 1 }], { cls: 'mine' });
  await settle(2);
  dlg = openDialog();
  assert.equal(dlg.classList.contains('confirm'), false);
  assert.ok(dlg.classList.contains('mine'));
  await answer('OK');
  assert.equal(await other, 1);
  dlg.open = false;

  const sheet = await css();
  assert.match(sheet, /wa-dialog\.mm-dialog \{ --width: 560px;/);
  assert.match(sheet, /wa-dialog\.mm-dialog\.confirm \{ --width: 420px; \}/);
  assert.match(sheet, /wa-dialog\.mm-dialog\.wide \{ --width: min\(880px, 94vw\); \}/);
});

test('form dialog: two columns; a number or a list takes one, a text both', async () => {
  const { formDialog } = await import('../js/core/ui/dom.js');
  const done = formDialog('Copy', [
    { key: 'name', label: 'Name', value: 'Pad' },
    { key: 'from', label: 'From', type: 'number', value: 1, min: 1, max: 8 },
    { key: 'to', label: 'To', type: 'select', value: 'b', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
  ], 'Copy');
  await settle(2);
  const dlg = openDialog();
  const grid = cls(dlg, 'form-grid')[0];
  assert.deepEqual(grid.childNodes.map((e) => [e.childNodes[0].textContent, e.classList.contains('both')]), [['Name', true], ['From', false], ['To', false]]);
  await answer('Copy');
  assert.deepEqual(await done, { name: 'Pad', from: 1, to: 'b' });
  dlg.open = false;
  // one field alone takes the width
  const one = formDialog('Channel', [{ key: 'ch', label: 'Channel', type: 'number', value: 3 }]);
  await settle(2);
  assert.equal(cls(openDialog(), 'form-grid')[0].childNodes[0].classList.contains('both'), true);
  await answer('OK');
  assert.deepEqual(await one, { ch: 3 });
  const sheet = await css();
  assert.match(sheet, /\.form-grid \{ display: grid; grid-template-columns: 1fr 1fr; gap: 12px; \}/);
  assert.match(sheet, /\.form-grid > \.both \{ grid-column: 1 \/ -1; \}/);
});

// ------------------------------------------------------------ messages in the corner
/** The corner as the application has it: a <wa-toast> whose items are elements of their own. */
function realCorner() {
  toasts = document.createElement('wa-toast');
  Object.defineProperty(toasts, 'children', { configurable: true, get() { return this.childNodes; } });
  Object.defineProperty(globalThis, 'customElements', { configurable: true, value: { get: (name) => (name === 'wa-toast-item' ? class {} : undefined) } });
}
const shown = () => toasts.childNodes.map((e) => `${e.getAttribute('variant')}:${e.getAttribute('duration')}:${e.textContent}`);

test('messages: the time goes by the kind', async () => {
  const { toast } = await import('../js/core/ui/dom.js');
  realCorner();
  toast('Saved.', 'good');
  toast('A note.');
  toast('Check the cable.', 'warn');
  assert.deepEqual(shown(), ['success:4000:Saved.', 'neutral:4000:A note.', 'warning:8000:Check the cable.']);
  realCorner();
  toast('Short warning.', 'warn', 3000);
  toast('Long warning.', 'warn', 12000);
  toast('Long note.', 'info', 6000);
  assert.deepEqual(shown(), ['warning:8000:Short warning.', 'warning:12000:Long warning.', 'neutral:6000:Long note.'], 'a warning stays at least 8 s; a longer time is kept');
  // an error stays until it is closed (duration 0), unless the caller says that it goes by itself
  realCorner();
  toast('No reply.', 'bad');
  toast('Not this file.', 'bad', 5000, { sticky: false });
  assert.deepEqual(shown(), ['danger:0:No reply.', 'danger:5000:Not this file.']);
  assert.equal(toasts.childNodes[0].dataset.sticky, 'No reply.');
});

test('messages: at most three at a time; one that goes by itself gives way before an error', async () => {
  const { toast } = await import('../js/core/ui/dom.js');
  realCorner();
  toast('No reply.', 'bad');
  toast('One.');
  toast('Two.');
  toast('Three.');
  assert.deepEqual(toasts.childNodes.map((e) => e.textContent), ['No reply.', 'Two.', 'Three.'], 'the oldest note went, the error stays');
  toast('Four.', 'good');
  assert.deepEqual(toasts.childNodes.map((e) => e.textContent), ['No reply.', 'Three.', 'Four.']);
  // three errors: a fourth message takes the place of the oldest
  realCorner();
  toast('A failed.', 'bad'); toast('B failed.', 'bad'); toast('C failed.', 'bad');
  toast('Done.', 'good');
  assert.deepEqual(toasts.childNodes.map((e) => e.textContent), ['B failed.', 'C failed.', 'Done.']);
});
