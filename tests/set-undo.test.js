// Undo on the pages Samples that hold a set until it is saved as a file (groove/undo.js setUndo): ES-1, ESX-1, electribe sampler, volca sample.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { setUndo } = await import('../js/devices/generic/groove/undo.js');
const { default: es1 } = await import('../js/devices/defs/korg-es1.js');
const E1 = await import('../js/devices/defs/korg-es1-pages.js'), C1 = await import('../js/devices/defs/korg-es1-card.js');
const V = await import('../js/devices/defs/korg-volca-sample-page.js'), { names } = await import('../js/devices/defs/korg-volca-sample-data.js');
const E2 = await import('../js/devices/defs/korg-e2-pages.js'), C2 = await import('../js/devices/defs/korg-e2-card.js');
const div = () => document.createElement('div'), press = (r, t) => byText(r, 'button', t).click();
const host = () => { const sent = [], errors = []; return { sent, errors, setBusy() {}, emit() {}, error: (e) => errors.push(e), send: (b) => sent.push(b), grooveState: {} }; };
const all = (el, tag) => [...el.childNodes].flatMap((c) => [...(String(c.tagName).toLowerCase() === tag ? [c] : []), ...(c.childNodes ? all(c, tag) : [])]);
const typed = (el, v) => { el.value = String(v); el.dispatchEvent(new Event('change')); };
const pcm = (n, v = 100) => Int16Array.from({ length: n }, (_, i) => Math.round(v * Math.sin(i / 5)));

test('setUndo: "not saved" follows the steps, another set starts new', () => {
  const S = { samples: [1], bytes: null, changed: false }; let shown = 0;
  const U = setUndo(S, { keys: ['samples', 'bytes'], bytes: () => 8, busy: () => S.busy, show: () => { shown++; U.changed(); } });
  const first = S.samples; U.changed(); assert.ok(!U.used, 'nothing changed');
  document.dispatchEvent?.(new Event('pointerdown')); S.samples = [1, 2]; S.changed = true; U.changed(); assert.ok(U.used);
  S.busy = true; U.undo(); assert.equal(S.samples.length, 2, 'not while files are read'); S.busy = false;
  U.undo(); assert.equal(S.samples, first); assert.equal(S.changed, false, 'as saved again'); assert.equal(shown, 1);
  U.redo(); assert.equal(S.samples.length, 2); assert.ok(S.changed);
  U.saved(); assert.ok(!S.changed); U.undo(); assert.ok(S.changed, 'the file has the later set'); U.redo(); assert.ok(!S.changed);
  S.samples = [9]; U.fresh(true); assert.ok(!U.used); assert.ok(!S.changed); U.undo(); assert.deepEqual(S.samples, [9]); U.destroy();
});

test('ES-1: a sample that was removed comes back, also after the page was left', async () => {
  const g = host(), s = { ...await C1.sampleFrom([pcm(640)]), n: 2 };
  const D = await import('../js/devices/defs/korg-es1-data.js'), bytes = C1.newCard({ global: D.initGlobal(), patterns: new Uint8Array(D.PATTERN * D.PATTERNS), songs: D.joinSongs(D.upTo(D.SONGS).map(() => D.initSong())) });
  const S = g.grooveState.es1Card = { bytes, samples: [s], name: '1.ES1', changed: false };
  let r = div(), v = E1.samplesPage(r, g, es1); assert.equal(byText(r, 'button', 'Undo').disabled, true);
  press(r, 'Remove'); assert.match(r.textContent, /No samples/); assert.match(r.textContent, /not saved/);
  v.destroy(); r = div(); v = E1.samplesPage(r, g, es1); press(r, 'Undo');
  assert.equal(S.samples[0], s, 'the same sample, not a copy'); assert.match(r.textContent, /1 samples/); assert.ok(!/not saved/.test(r.textContent));
  press(r, 'Redo'); assert.match(r.textContent, /No samples/); v.destroy(); assert.deepEqual(g.sent, []); assert.deepEqual(g.errors, []);
});

test('electribe sampler: a name goes back, in the lists of the patterns too', () => {
  const g = host(), D = { names: { list: null } }, s = { ...C2.sampleFrom([pcm(400)], 44100, { name: 'Snare' }), n: 501 };
  const S = g.grooveState.e2Card = { samples: [s], name: 'e2sSample.all', changed: false }, r = div(), v = E2.samplesPage(r, g, { e2: { D } });
  typed(all(r, 'input').find((i) => i.value === 'Snare'), 'Kick'); assert.equal(D.names.list.get(501), 'Kick');
  press(r, 'Undo'); assert.equal(D.names.list.get(501), 'Snare'); assert.equal(S.changed, false);
  press(r, 'Remove'); assert.equal(S.samples.length, 0); press(r, 'Undo'); assert.equal(S.samples[0], s, 'the button stays when the list is empty'); v.destroy();
});

test('volca sample: name, number and Remove; the samples are never changed in place', () => {
  const g = host(), a = Object.freeze({ n: 3, name: 'Tom', rate: 31250, pcm: pcm(300) }), S = g.grooveState.volcaSamples = { list: [a], bits: 16 };
  const r = div(), v = V.samplesPage(r, g), name = all(r, 'input').find((i) => i.value === 'Tom');
  typed(name, 'Low tom'); assert.equal(names.list.get(3), 'Low tom'); document.dispatchEvent?.(new Event('pointerdown'));
  typed(name, 'High tom'); assert.equal(S.list[0].name, 'High tom', 'the box goes on with the sample as it is now');
  press(r, 'Undo'); press(r, 'Undo'); assert.equal(S.list[0], a); assert.equal(names.list.get(3), 'Tom');
  press(r, 'Remove'); assert.equal(names.list, null); press(r, 'Undo'); assert.equal(S.list[0], a); v.destroy(); names.list = null; assert.deepEqual(g.errors, []);
});

test('ESX-1: a name, a number and Remove; the sample lists of the patterns follow, nothing is sent', async () => {
  const { DEFS } = await import('./helpers/korg-esx-bench.js');
  const X = await import('../js/devices/defs/korg-esx-pages.js'), C = await import('../js/devices/defs/korg-esx-card.js'), def = DEFS.esx1, D = def.esx.D;
  const g = host(), s = { ...C.sampleFrom([pcm(640)], 44100, { name: 'Snare' }), n: 2 }, S = g.grooveState.esxCard = { bytes: new Uint8Array(0x250000), samples: [s], name: 'A.ESX', changed: false };
  const r = div(), v = X.samplesPage(r, g, def), box = () => all(r, 'input').find((i) => /^(Snare|Kick)$/.test(i.value));
  typed(box(), 'Kick'); assert.equal(D.names.list.get(2), 'Kick'); assert.match(r.textContent, /not saved/);
  press(r, 'Undo'); assert.equal(D.names.list.get(2), 'Snare'); assert.equal(S.samples[0], s); assert.ok(!/not saved/.test(r.textContent));
  press(r, 'Redo'); assert.equal(box().value, 'Kick'); press(r, 'Undo');
  press(r, 'Remove'); assert.equal(D.names.list.size, 0); press(r, 'Undo'); assert.equal(D.names.list.get(2), 'Snare');
  v.destroy(); D.names.list = null; assert.deepEqual(g.sent, []); assert.deepEqual(g.errors, []);
});
