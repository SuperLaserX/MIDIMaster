// "Run tests" on the Connect page of an editor not checked on the hardware (generic/selftest.js): a card with the
// button, the start dialog (which tests; write tests off unless ticked), a progress dialog, and the report to save
// or copy for the author. Nothing is sent over the network.
// The report is also a hardware confirmation (devices/verified.js withConfirmation): it names the device, the
// firmware its identity reply gives, the editor version and commit, the date and the result; a passed report lets
// the author add the editor to levels.js HARDWARE_VERIFIED (intdocs/HARDWARE_VERIFIED.md).

import { h, clear, toast, dialog, confirmDialog, downloadBlob } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { needsTests, planTests, runSelfTests, reportText } from '../selftest.js';
import { withConfirmation, confirmationText, VERIFIED_TAG } from '../../verified.js';
import { withArticle } from '../../../core/article.js';

let progressLoaded = null;
/** Web Awesome's progress bar, loaded when first needed (the app's wa.js does not load it). */
function loadProgressBar() {
  if (typeof customElements === 'undefined') return Promise.resolve();
  progressLoaded ??= import('../../../../vendor/webawesome/components/progress-bar/progress-bar.js').catch(() => {});
  return progressLoaded;
}

let appVersion = null;
async function version() {
  if (appVersion) return appVersion;
  try { appVersion = (await (await fetch(new URL('../../../../package.json', import.meta.url))).json()).version || 'unknown'; } catch { appVersion = 'unknown'; }
  return appVersion;
}

let appCommit;
/** The commit of a git checkout served as it is (node serve.js), else null (the desktop app has no .git). */
async function commit() {
  if (appCommit !== undefined) return appCommit;
  appCommit = null;
  try {
    const git = new URL('../../../../.git/', import.meta.url);
    const read = async (p) => { const r = await fetch(new URL(p, git)); return r.ok ? (await r.text()).trim() : ''; };
    const head = await read('HEAD');
    const ref = head.match(/^ref:\s*(\S+)$/)?.[1];
    const id = ref ? (await read(ref)) || (await read('packed-refs')).split('\n').find((l) => l.endsWith(` ${ref}`))?.slice(0, 40) : head;
    if (/^[0-9a-f]{40}$/.test(id || '')) appCommit = id.slice(0, 12);
  } catch { /* not a checkout */ }
  return appCommit;
}

const MARK = { pass: ['Pass', 'success'], warn: ['Check', 'warning'], fail: ['Fail', 'danger'], none: ['No reply', 'neutral'], skip: ['Skipped', 'neutral'] };

/** The Connect page's card, or null when the editor has been checked on the hardware (or there is no editor). */
export function selfTestCard(g) {
  if (!needsTests(g.entry, g.def)) return null;
  const btn = h('button.btn', { onclick: () => start(g) }, 'Run tests');
  const warn = h('div.small.c-warn');
  const sync = () => {
    // an output alone is "connected" (sending works), but the tests read the replies (a Matrix-1000 report, 2026-12-03)
    const noInput = g.connected && !g.transport.input;
    const why = !g.connected ? 'First select the MIDI ports.' : noInput ? `Select a MIDI input: the tests read the replies of the ${g.entry.model}.` : g.job ? `${g.job.title} is running.` : '';
    btn.disabled = !!why;
    btn.title = why || `Reads the data of the ${g.entry.model} and checks it. Changes nothing unless you allow it.`;
    warn.hidden = !noInput;
    warn.textContent = noInput ? `First select a MIDI input: the port that the MIDI OUT of the ${g.entry.model} goes to.` : '';
  };
  sync();
  const offs = [g.transport.on?.('connection', sync), g.on('refresh', sync)];
  const card = h('div.card.col',
    h('div.card-title', icon('flask'), h('h2', 'Device tests')),
    h('div.small', { title: `The report lists what was read and how long it took. A passed report (write tests included) lets the author mark this editor "${VERIFIED_TAG}". MIDIMaster sends nothing over the internet: you save the report and send it yourself.` }, `This editor has not been checked on ${withArticle(g.entry.model)} yet. Run the tests and send the report to the author.`),
    warn,
    h('div.row', btn));
  card.destroy = () => offs.forEach((off) => off?.());
  return card;
}

async function start(g) {
  const plan = planTests(g);
  const writes = plan.some((t) => t.writes);
  const sw = writes ? h('wa-switch', { 'aria-label': 'Also run the write tests' }) : null;
  const go = await dialog('Device tests', h('div.col',
    h('ul.small', plan.map((t) => h('li', t.label, t.writes ? h('span.muted', ' (writes)') : null,
      t.button ? h('span.muted', { title: `Needs ${t.button}: the tests do not wait for it.` }, ' (skipped: needs a button on the unit)') : null))),
    writes ? h('label.setting-row', { title: 'The tests change only the edit buffer, one setting at a time, and put it back, unless the question of a test says otherwise. MIDIMaster asks before each one. The tests never store into memory slots.' },
      h('div.grow', h('div', 'Also run the write tests'), h('div.small.muted', 'Asked before each one. Needed to confirm the editor on hardware.')), sw) : null,
    h('div.small.muted', 'Do not play or edit on the unit while the tests run, unless a test asks for it.')),
  [{ label: 'Cancel', value: false }, { label: 'Run tests', value: true, primary: true }]);
  if (!go) return;
  await run(g, { writes: !!sw?.checked, writesOffered: writes });
}

// the result line of the finished dialog: whether the report confirms the editor on hardware (devices/verified.js)
const CONFIRM = {
  pass: () => `Passed: with this report the author can mark the editor "${VERIFIED_TAG}".`,
  check: (why) => `Passed with notes (${why}): the author decides.`,
  fail: (why) => `Not a hardware confirmation: ${why}.`,
};

async function run(g, { writes, writesOffered = false }) {
  await loadProgressBar();
  let stop = false;
  let running = true;
  let report = null;
  const bar = h('wa-progress-bar', { value: 0, label: 'Progress' });
  const now = h('div.small');
  const list = h('div.col.selftest-results');
  const summary = h('div');
  const footer = h('div.actions', { slot: 'footer' });
  const dlg = h('wa-dialog.mm-dialog.wide', { label: `Device tests: ${g.entry.model}` }, h('div.col', bar, now, list, summary), footer);
  const rows = new Map();
  const close = () => { dlg.open = false; };
  dlg.addEventListener('wa-hide', (ev) => { if (ev.target === dlg && running) { stop = true; ev.preventDefault?.(); } }); // Escape while running: stop first
  dlg.addEventListener('wa-after-hide', (ev) => { if (ev.target === dlg) dlg.remove(); });
  const stopBtn = h('button.btn', { onclick: () => { stop = true; stopBtn.disabled = true; now.textContent = 'Stopping after this test...'; } }, 'Stop');
  footer.append(stopBtn);
  document.body.append(dlg);
  dlg.open = true;
  g.setBusy(1, 'Running device tests');
  try {
    report = await runSelfTests(g, {
      writes,
      app: { name: 'MIDIMaster', version: await version() },
      shouldStop: () => stop,
      confirm: (t) => confirmDialog('Write test', `${t.label}? ${t.effect || 'Only the edit buffer changes, and the test puts it back.'} Nothing is stored into memory slots.`, 'Run it'),
      onStep: (s) => {
        bar.value = Math.round(((s.index + (s.result ? 1 : 0)) / s.count) * 100);
        if (!s.result) {
          now.textContent = `${s.label}${s.progress ? ` ${s.progress}` : ''}...`;
          return;
        }
        const [label, variant] = MARK[s.result.status] || [s.result.status, 'neutral'];
        const row = h('div.row.selftest-row', h('wa-badge', { variant, appearance: 'filled-outlined', pill: true }, label), h('span', h('b', s.label), h('span.small.muted', ` ${s.result.detail}`)));
        rows.set(s.key, row);
        list.append(row);
      },
    });
  } catch (err) {
    g.error(err, 'Device tests');
  } finally {
    running = false;
    g.setBusy(0);
  }
  bar.value = 100;
  now.textContent = '';
  clear(footer);
  if (!report) { footer.append(h('button.btn.primary', { onclick: close }, 'Close')); return; }
  const t = report.totals;
  const stamp = report.created.slice(0, 19).replace(/[:T]/g, '-');
  const base = `${g.entry.id}-tests-${stamp}`;
  withConfirmation(report, { model: g.entry.model, sysex: g.entry.sysex || '', commit: await commit(), writesOffered, file: `${base}.json` });
  const text = `${confirmationText(report)}\n\n${reportText(report)}`;
  const c = report.confirmation;
  clear(summary).append(
    h('div', `${t.pass} passed, ${t.warn} to check, ${t.fail} failed${t.none ? `, ${t.none} without reply` : ''}${t.skip ? `, ${t.skip} skipped` : ''}. ${(t.ms / 1000).toFixed(1)} s, ${t.bytesIn} bytes received.${report.stopped ? ' Stopped.' : ''}`),
    h(`div.small${c.result === 'pass' ? '' : '.muted'}`, { title: 'The report names the device, the firmware its identity reply gives, the MIDIMaster version, the date and the result.' }, CONFIRM[c.result](c.reasons.join('; '))),
    h('div.small.muted', { title: 'MIDIMaster sends nothing itself: save the report (or copy it) and send it to the author.' }, 'Save the report and send the file to the author.'));
  footer.append(
    h('button.btn', { title: 'Copy the report as text', onclick: async () => { try { await navigator.clipboard.writeText(text); toast('Report copied', 'good'); } catch { toast('Copying is not allowed here: save the report instead.', 'warn'); } } }, 'Copy'),
    h('button.btn', { title: 'The report as readable text', onclick: () => downloadBlob(text, `${base}.txt`, 'text/plain') }, 'Save text'),
    h('button.btn.primary', { title: 'The full report with the bytes read (for the author)', onclick: () => downloadBlob(JSON.stringify(report, null, 2), `${base}.json`, 'application/json') }, 'Save report'),
    h('button.btn', { onclick: close }, 'Close'));
}
