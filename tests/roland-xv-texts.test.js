// Every text list the XV-3080, XV-88 and XV-5080 editors show, against what the unit's own display routines write for the same value
// (tools/roland/xv: the firmware images are not part of the project, so this is skipped without them). Where a text is the XV-5050's
// too, this is what proves it. What counts as the same: tools/roland/xv/words.mjs. What no page of the unit writes is listed here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeParam } from '../js/core/model/memmap.js';
import { FX } from '../js/devices/defs/roland-xv-map.js';

const root = new URL('../', import.meta.url);
const have = ['3080', '88', '5080ram', '5080'].every((f) => existsSync(new URL(`re/roland/xv/${f}.bin`, root))) && existsSync(new URL('tools/roland/xv/words.mjs', root));
const EDITORS = { 3080: await import('../js/devices/defs/roland-xv-3080.js'), 88: await import('../js/devices/defs/roland-xv-88.js'), 5080: await import('../js/devices/defs/roland-xv-5080.js') };

// Lists that no page item writes and that are not a table of words in the image either.
const NOTES = 'note names, written by the unit\'s one routine for them';
const EQ = 'no EQ page on this unit';
const GROUP = 'the unit writes type, board and wave as one text';
const KEYS = 'the keyboard is the XV-88\'s, no page here';
const NOT_READ = {
  3080: {
    'system Sound mode': 'chosen by buttons', 'eq EQ Switch': EQ, 'eq Low Frequency': EQ, 'eq High Frequency': EQ, 'patch Tone type': 'only the XV-5080 has multi-partial patches',
    'tmt Booster 3 & 4': 'one page with Booster 1 & 2, which is read', 'tone Wave Group type': GROUP, 'key Group type': GROUP, 'part Output MFX select': 'chosen by a picture',
    'keyboard Keyboard Sens': KEYS, 'keyboard Patch Transmit Channel': KEYS, 'keyboard Arpeggio Style': KEYS, 'keyboard Arpeggio Beat Pattern': KEYS, 'keyboard Arpeggio Motif': KEYS,
    'pKeyboard Keyboard Mode': KEYS, 'pKeyboard Arpeggio Zone Number': KEYS, 'pKeyboard Arpeggio Style': KEYS, 'pKeyboard Arpeggio Beat Pattern': KEYS, 'pKeyboard Arpeggio Motif': KEYS,
    'zone Keyboard Range Lower': NOTES, 'zone Keyboard Range Upper': NOTES,
  },
  88: {
    'system Sound mode': 'chosen by buttons', 'eq EQ Switch': EQ, 'eq Low Frequency': EQ, 'eq High Frequency': EQ, 'patch Tone type': 'only the XV-5080 has multi-partial patches',
    'tmt Booster 3 & 4': 'one page with Booster 1 & 2, which is read', 'tone Wave Group type': GROUP, 'key Group type': GROUP, 'part Output MFX select': 'chosen by a picture', 'pKeyboard Arpeggio Zone Number': 'ZONE and a number',
  },
  5080: {
    'system Sound mode': 'chosen by buttons', 'system MFX switch': 'drawn as a box', 'eq EQ Switch': 'drawn as a box', 'tone Wave Group type': GROUP, 'key Group type': GROUP,
    'keyboard Patch Transmit Channel': KEYS, 'pKeyboard Arpeggio Zone Number': KEYS, 'zone Keyboard Range Lower': NOTES, 'zone Keyboard Range Upper': NOTES,
  },
};
/** The effect settings no page item writes. */
const NO_PAGE = {
  3080: () => false,
  88: (which, type) => which === 'mfx' && type > 63, // the XV-88 names these types and takes them over MIDI, its pages stop at 63: texts of the XV-3080
  5080: (which, type, name) => which === 'mfx' && type === 75 && /^(Sequence|(Distortion|Phaser|Spectrum|Enhancer) Sw(itch)?)$/.test(name), // four boxes
};

const shownText = (q, v) => (q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v));

for (const [m, { default: def }] of have ? Object.entries(EDITORS) : []) {
  test(`XV-${m}: every value shows the unit's own text`, async () => {
    const { Pages } = await import('../tools/roland/xv/effects.mjs');
    const { same, own } = await import('../tools/roland/xv/words.mjs');
    const P = new Pages(m);
    const wrong = [], missing = new Map();
    let lists = 0, values = 0;
    const seen = new Set();
    for (const o of def.objects) {
      const d = o.init();
      const c = { deviceId: 16, channel: 0, data: { [o.key]: d }, loaded: new Set(), names: {}, settings: {} };
      for (const p of o.params) {
        if (p.block === undefined || p.fxSlot !== undefined || p.fx || p.hidden) continue;
        const at = p.offset - p.typeOffset, id = `${p.block} ${at}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const q = { ...p, ...(p.dynamic?.(d, c) || {}) };
        if (q.max - q.min > 2100 || p.label === 'Patch Number') continue; // a number in a bank: names, not a list of the unit
        const n = q.options ? q.options.length : q.max - q.min + 1;
        const l = Array.from({ length: n }, (_, k) => shownText(q, q.min + k));
        const ways = P.blockWays(p.block, at, p.nibbles || 1);
        let best = null;
        for (const w of ways) {
          const t = P.blockTexts(w, p.block, at, p.nibbles || 1, n);
          const bad = t && t.map((x, k) => (l[k] !== undefined && same(m, x, l[k], k) ? -1 : k)).filter((k) => k >= 0);
          if (t && (!best || bad.length < best.bad.length)) best = { bad, t };
        }
        lists++; values += n;
        if (!best) { const k = `${p.block}: ${q.options || q.format ? l.slice(0, 4).join('|') : 'number'}`; missing.set(k, [...(missing.get(k) ?? []), { label: p.label, l }]); } else if (best.bad.length) wrong.push(`${p.block} ${p.label}: ${best.bad.length} of ${n}, ${best.bad.slice(0, 3).map((k) => `"${own(m, best.t[k])}" shown as "${l[k]}"`).join(', ')}`);
      }
    }
    assert.deepEqual(wrong, []);
    const notRead = [...missing].filter(([, x]) => !P.inImage(x[0].l).table).flatMap(([k, x]) => x.map((y) => `${k.split(':')[0]} ${y.label.replace(/^Wave \d (?=Group)/, '')}`));
    assert.deepEqual([...new Set(notRead)].sort(), Object.keys(NOT_READ[m]).sort());
    assert.ok(lists >= 590 && values > 43000, `${lists} parameters, ${values} values`);

    // effect types: names, control destinations and every parameter's range, first value and texts
    const patch = def.objects.find((o) => o.key === 'patch');
    const d = patch.init();
    let params = 0;
    for (const which of ['mfx', 'chorus', 'reverb']) {
      const type = patch.params.find((p) => p.fx === which);
      P.effects(which).forEach((e, t) => {
        assert.equal(type.options[t][1].replace(/^\d+ /, ''), e.name);
        d[type.offset] = t;
        type.after(d, t);
        for (const p of patch.params.filter((x) => x.fxSlot !== undefined && x.typeOffset === type.offset)) {
          const place = FX[which].place + p.fxSlot * 4;
          const own = e.p.find((x) => x.place === place && (which !== 'mfx' || place > 3));
          const q = { ...p, ...p.dynamic(d, {}) };
          const at = `${which} ${t} ${q.label}`;
          if (q.hidden) { assert.ok(!own || own.max === own.min, `${at}: a parameter at ${place}`); continue; }
          assert.deepEqual([q.min, q.max, p.read(d)], [own.min, own.max, own.def], at);
          params++;
          if (NO_PAGE[m](which, t, q.label)) continue;
          assert.ok(own.texts, `${at}: no page`);
          own.texts.forEach((x, k) => {
            // the unit asks for the amp type too, and the stand-in answers with the same value: so it does here
            const amp = q.label === 'Amp Presence' && patch.params.find((y) => y.typeOffset === type.offset && y.fxSlot === 1);
            const now = amp ? shownText({ ...p, ...p.dynamic((writeParam(d, amp, k), d), {}) }, k) : shownText(q, own.min + k);
            assert.ok(same(m, x, now, k), `${at} ${k}: "${x}" shown as "${now}"`);
          });
        }
        if (which !== 'mfx' || (m === '88' && t > 63)) return;
        const dest = patch.params.find((p) => p.section === 'mfx' && p.label === 'MFX Control 1 destination');
        const shown = dest.dynamic(d, {}).options.map(([, x]) => x);
        const own = m === '5080' ? (t ? P.dest5080(t, e.p.find((p) => p.place === 0).max + 1) : ['OFF']) : e.p.filter((p) => p.place === 0)[0]?.texts ?? ['OFF'];
        assert.deepEqual(shown, own, `${which} ${t} destinations`);
        const max = e.p.find((p) => p.place === 0)?.max ?? 0;
        assert.equal(shown.length, max + 1, `${which} ${t} number of destinations`);
      });
    }
    assert.ok(params > 700, `${params} effect parameters`);
    if (m === '5080') {
      const short = { Dist: 'DS', Phaser: 'PH', Spectrum: 'SP', Enhancer: 'EN' };
      d[patch.params.find((p) => p.fx === 'mfx').offset] = 75;
      const q = patch.params.find((p) => p.section === 'mfx' && p.fxSlot === 0 && p.label.startsWith('MFX')).dynamic(d, {});
      assert.deepEqual(q.options.map(([, x]) => x), P.sequence().map((x) => x.map((y) => short[y]).join('-')));
    }
  });
}
