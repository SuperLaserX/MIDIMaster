// The pages row 78 changed on the microX family (buildKorgX: microX, X50): the Multi / Combination pages open on their
// parts (no separate MIDI channels page), the Global page's Category tab, the arpeggio Tones explained, drawn in the
// fake DOM (tests/helpers/fakedom.js, installed by the caller).
import assert from 'node:assert/strict';

export async function row78Pages(d, model = 'microX') {
  const { editorView } = await import('../../js/devices/generic/views/editor.js');
  const { Emitter } = await import('../../js/core/emitter.js');
  const { settle } = await import('./fakedom.js');
  const open = async (key) => {
    const o = d.objects.find((x) => x.key === key);
    const g = new Emitter();
    Object.assign(g, {
      def: d, entry: { model }, ctx: { deviceId: 0, channel: 0, data: {}, names: {} }, objectData: { [o.key]: o.init() }, slotNames: {},
      loadedKeys: new Set([o.key]), loading: new Set(), setBusy() {}, error: (e) => { throw e; }, connected: false, can: () => true,
      client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
      setObjectData(k, data) { this.objectData[k] = Uint8Array.from(data); this.loadedKeys.add(k); this.emit('object', k); },
      setSlotName(k, bank, slot, name) { (this.slotNames[k] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', k); },
    });
    const root = document.createElement('div');
    const v = editorView(root, g, { autoFetch: false }, o);
    await settle(3);
    return { root, v, o };
  };
  const tabs = (root) => root.findAll((e) => e.tagName === 'WA-TAB').map((t) => t.textContent);
  const list = (root) => root.findAll((e) => e.tagName === 'SELECT' && e.parentNode?.classList?.contains('section-bar'))[0];
  const sections = (root) => (tabs(root).length ? tabs(root) : list(root).findAll((e) => e.tagName === 'OPTION').map((x) => x.textContent));
  const pick = async (root, key) => {
    const group = root.findAll((e) => e.tagName === 'WA-TAB-GROUP')[0];
    if (group) { const ev = new Event('wa-tab-show'); ev.detail = { name: key }; group.dispatchEvent(ev); } else { const s = list(root); s.value = key; s.dispatchEvent(new Event('change')); }
    await settle(3);
  };
  const h2 = (root) => root.findAll((e) => e.tagName === 'H2').map((x) => x.textContent);
  const out = {};
  // no separate channels page: the parts are the object's first tab
  out.channelsPages = d.objects.filter((o) => o.multi && o.multi.page !== false && !o.multi.tab).map((o) => o.key);
  for (const [key, tab, part] of [['multi', 'Tracks', 'Track'], ['combination', 'Timbres', 'Timbre']]) {
    const { root, v } = await open(key);
    const shown = sections(root);
    const parts = root.findAll((e) => e.classList?.contains('part-open'));
    out[key] = { first: shown[0], tabs: shown, cards: h2(root).slice(0, 2), parts: parts.length, partLabel: parts[0]?.textContent, names: root.findAll((e) => e.tagName === 'TD' && e.findAll((x) => x.classList?.contains('name-input')).length).length };
    parts[1].click(); // a part's label opens its own tab
    await settle(3);
    out[key].opened = h2(root)[0];
    out[key].tab = tab; out[key].part = part;
    v?.destroy?.();
  }
  {
    const { root, v } = await open('global');
    out.globalTabs = sections(root);
    await pick(root, 'Category');
    out.categoryCards = root.findAll((e) => e.classList?.contains('name-card')).map((c) => `${c.findAll((x) => x.tagName === 'H2')[0].textContent}:${c.findAll((x) => x.tagName === 'TR').length}`);
    v?.destroy?.();
  }
  if (d.objects.some((x) => x.key === 'arppattern')) { // the KARMA has none
    const { root, v } = await open('arppattern');
    out.arpNotes = root.findAll((e) => e.tagName === 'SUMMARY').map((x) => x.textContent);
    out.toneTitle = root.findAll((e) => e.classList?.contains('pg-label') && e.textContent === 'Tone 11')[0]?.getAttribute('title');
    out.toggleRows = root.findAll((e) => e.classList?.contains('lane-toggle')).length;
    v?.destroy?.();
  }
  return out;
}
export function checkRow78(r, tracks, timbres = 8) {
  assert.deepEqual(r.channelsPages, [], 'no MIDI channels page of its own');
  assert.equal(r.multi.first, 'Tracks');
  assert.equal(r.multi.parts, tracks);
  assert.equal(r.multi.partLabel, 'Track 1');
  assert.equal(r.multi.names, tracks, 'each track\'s name box in its row');
  assert.equal(r.multi.opened, 'Program', 'a track label opens the track\'s tab');
  assert.ok(r.multi.tabs.includes('Track 16'));
  assert.equal(r.combination.first, 'Timbres');
  assert.equal(r.combination.parts, timbres);
  assert.ok(r.combination.tabs.includes('Timbre 8'));
  assert.deepEqual(r.globalTabs.slice(r.globalTabs.indexOf('User Scale'), r.globalTabs.indexOf('User Scale') + 2), ['User Scale', 'Category']);
  assert.deepEqual(r.categoryCards, ['Program categories:16', 'Combination categories:16']);
  if (!r.arpNotes) return;
  assert.ok(r.arpNotes.some((t) => /^Tones 0-11 are the keys you hold \(up to 12\)/.test(t)), 'the Tones explained on the page');
  assert.ok(r.arpNotes.some((t) => /^With Fixed Note on/.test(t)), 'the Fixed Note card says what the Tone notes do');
  assert.match(r.toneTitle, /^Tone 11: the 12th of up to 12 keys held/);
  assert.equal(r.toggleRows, 12, 'Tones 0-11 switch on a click');
}
