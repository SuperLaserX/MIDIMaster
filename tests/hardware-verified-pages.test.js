// "Hardware verified" on the pages (queue row 63): the front page's cards and rows and its filter, and the Connect
// page's status beside the editor level, each with the check as its tooltip; devices not on the list show nothing.
// levels.js is loaded here with a fixed HARDWARE_VERIFIED (whatever the real list holds), so the pages are checked
// with and without the tag on known devices.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { installFakeDom, settle } from './helpers/fakedom.js';

const FIXTURE = `
export const HARDWARE_VERIFIED = {
  'roland-system8': { by: 'author', date: '2026-11-30', unit: 'SYSTEM-8 (OS 1.32)', how: 'live edits, stores and the complete dump read back' },
  'korg-m1r': { by: 'user report', date: '2027-01-05', unit: 'M1R', how: 'device tests passed', who: 'Sam', report: 'r.json' },
};
`;
// no app module may load before this: every one is imported below, after the hook
registerHooks({
  load(url, context, nextLoad) {
    const r = nextLoad(url, context);
    if (!/\/js\/devices\/levels\.js$/i.test(url)) return r;
    const own = String(r.source).replace(/export const HARDWARE_VERIFIED\b/, 'const HARDWARE_VERIFIED_OWN');
    return { ...r, source: own + FIXTURE };
  },
});

// on the front page a check after the name, with its words for a screen reader and in the tooltip; a badge elsewhere
const markOf = (root) => root.findAll((e) => e.classList.contains('dev-verified'));
const tagOf = (root) => root.findAll((e) => e.tagName === 'WA-BADGE' && e.textContent === 'Hardware verified');

test('front page: the tag on verified cards with who / when / how, none on others; the "Hardware verified" filter', async () => {
  const restore = installFakeDom();
  try {
    const { homeView, loadPlanned } = await import('../js/shell/home.js');
    const { deviceCounts } = await loadPlanned();
    const root = document.createElement('div');
    const shell = { on: () => () => {}, go() {}, clearRecent() {}, clearConnected() {}, openConnected() {}, scanConnected: async () => {} };
    const view = homeView(root, shell);
    const cards = root.findAll((e) => e.tagName === 'BUTTON' && e.classList.contains('dev-card'));
    const card = (model) => cards.find((c) => c.findAll((e) => e.classList.contains('dev-model'))[0]?.textContent === model);
    const s8 = card('SYSTEM-8');
    assert.ok(s8, 'the SYSTEM-8 card');
    assert.equal(markOf(s8).length, 1);
    assert.equal(markOf(s8)[0].childNodes[0].getAttribute('label'), 'Hardware verified');
    assert.equal(markOf(s8)[0].getAttribute('title'), "Hardware verified. Checked on the author's SYSTEM-8 (OS 1.32), 2026-11-30: live edits, stores and the complete dump read back.");
    const m1r = markOf(card('M1R'))[0];
    assert.match(m1r.getAttribute('title'), /^Hardware verified\. Checked on Sam's M1R \(device tests\), 2027-01-05/);
    for (const model of ['M1', 'JV-2080', 'Virus TI2']) assert.equal(markOf(card(model)).length, 0, `${model}: not on this list`);
    // a full editor has no tag on a card (marks are for exceptions)
    assert.equal(s8.findAll((e) => e.classList.contains('dev-badges')).length, 0);
    assert.equal(markOf(root).length, 2, 'only the two listed devices');
    // the filter: only the verified devices
    const status = root.findAll((e) => e.tagName === 'SELECT').find((s) => s.findAll((o) => o.tagName === 'OPTION' && o.value === 'verified').length);
    assert.ok(status, 'the status filter offers "Hardware verified"');
    status.value = 'verified';
    status.dispatchEvent(new Event('change'));
    const shown = root.findAll((e) => e.tagName === 'BUTTON' && e.classList.contains('dev-card')).map((c) => c.findAll((e) => e.classList.contains('dev-model'))[0].textContent);
    assert.deepEqual(shown.sort(), ['M1R', 'SYSTEM-8']);
    assert.ok(root.textContent.includes('2 of '), 'the count line counts them');
    assert.equal(deviceCounts().verified, 2);
    view.destroy();
    await settle(2);
  } finally { restore(); }
});

async function context(id) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { getDevice, loadDef } = await import('../js/devices/registry.js');
  const entry = getDevice(id);
  const def = await loadDef(id);
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 150, replyTimeout: 1500, bytesPerSecond: 2900 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
    rememberPorts() {}, ensureMidi: async () => {},
  };
  const g = new GenericContext(host, entry, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  return g;
}

test('Connect page: the tag beside the editor status with its tooltip; none without a check', async () => {
  const restore = installFakeDom();
  try {
    const { introView } = await import('../js/devices/generic/views/intro.js');
    for (const [id, verified] of [['roland-system8', true], ['roland-jv2080', false], ['access-virus-ti-desktop', false]]) {
      const g = await context(id);
      const root = document.createElement('div');
      const v = introView(root, g);
      const status = root.findAll((e) => e.classList.contains('intro-status'))[0];
      assert.ok(status, `${id}: the status area`);
      const tags = tagOf(status);
      assert.equal(tags.length, verified ? 1 : 0, id);
      if (verified) {
        assert.match(tags[0].getAttribute('title'), /^Checked on the author's SYSTEM-8 \(OS 1\.32\), 2026-11-30: /);
        const row = tags[0].parentNode;
        assert.ok(row.classList.contains('row'), 'beside the level badge');
        assert.deepEqual(row.childNodes.map((b) => b.textContent), ['Full editor', 'Hardware verified']);
      } else {
        assert.equal(status.childNodes[0].tagName, 'WA-BADGE', `${id}: the level badge as before`);
      }
      v.destroy();
      g.destroy();
    }
  } finally { restore(); }
});
