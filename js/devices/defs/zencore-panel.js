// The ZEN-Core tone page (obj.panel of the generic editor): the four partials at a glance, one of them as a signal path
// (wave, pitch, filter, amp) with its LFOs, matrix and EQ; the wave browser; undo, compare with the tone as read, neutral
// starting points, storing. Every setting stays a control of the editor; the ones used less are behind "More".
//
//   withPanel(obj, { Z, base(ctx), audition?(ctx), store? })   the tone object with this page
//     base       address of the tone being edited (as V.tone's)
//     audition   { channel, program?, title? } for the notes that let an edit be heard (program: sent first), or { why }
//     store      { bank, label, read(api, bank, i) }: the slot list's bank that Store writes, and how to read it back

import { h, clear, toast, dialog, contextMenu, keepScroll } from '../../core/ui/dom.js';
import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';
import { history } from '../generic/history.js';
import { asList } from '../generic/objects.js';
import { nameOf, setName, waveName, NAME_LENGTH } from './zencore-layout.js';
import { needsOf } from './zencore-record.js';
import { waveList, findWaves, WAVE_CATEGORIES } from './zencore-wavelist.js';

const P4 = [1, 2, 3, 4];
const TABS = [['partials', 'Partials'], ['waves', 'Waves'], ['tone', 'Tone'], ['mfx', 'MFX'], ['memory', 'Memory']];
const SUBS = [['lfo1', 'LFO 1'], ['lfo2', 'LFO 2'], ['matrix', 'Matrix'], ['eq', 'EQ'], ['zone', 'Zone']];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** The settings each card shows at once (without their partial); the section's others are behind More. */
const CARDS = [
  { key: 'osc', title: 'Wave', main: ['osc_type', 'va_waveform', 'wave_group_type', 'wave_group_id', 'wave_l', 'wave_r', 'gain', 'pulse_width', 'pwm_depth', 'supersaw_detune', 'pcm_sync_wave_number', 'fat'] },
  { key: 'pitch', title: 'Pitch', main: ['coarse_tune', 'fine_tune', 'pitch_env_depth'], env: 'pitch', word: 'Pitch', levels: range(0, 4) },
  { key: 'filter', title: 'Filter', main: ['filter_type', 'tvf_filter_type', 'vcf_type', 'filter_slope', 'tvf_cutoff_frequency', 'tvf_resonance', 'tvf_env_depth', 'hpf_cutoff'], env: 'tvf', word: 'TVF', levels: range(0, 4) },
  { key: 'amp', title: 'Amp', main: ['level', 'pan'], env: 'tva', word: 'TVA', levels: range(1, 3) },
];

/** Neutral starting points of our own: settings on top of the initial tone, by key. */
const VA = (n, wave, more = {}) => ({ [`p${n}_partial_switch`]: 1, [`p${n}_osc_type`]: 1, [`p${n}_va_waveform`]: wave, ...more });
const ampEnv = (n, a, d, s, r) => ({ [`p${n}_tva_env_time_1`]: a, [`p${n}_tva_env_time_2`]: d, [`p${n}_tva_env_time_3`]: 0, [`p${n}_tva_env_level_2`]: s, [`p${n}_tva_env_level_3`]: s, [`p${n}_tva_env_time_4`]: r });
const cut = (n, cutoff, depth = 0, decay = 0, reso = 0) => ({ [`p${n}_filter_slope`]: 2, [`p${n}_tvf_cutoff_frequency`]: cutoff, [`p${n}_tvf_resonance`]: reso, [`p${n}_tvf_env_depth`]: depth, [`p${n}_tvf_env_time_2`]: decay, [`p${n}_tvf_env_time_3`]: 0, [`p${n}_tvf_env_level_2`]: 0, [`p${n}_tvf_env_level_3`]: 0 });
export const STARTS = [
  { label: 'Init tone', name: 'INIT TONE', set: {} },
  { label: 'One saw', name: 'One Saw', set: VA(1, 0) },
  { label: 'Mono bass', name: 'Mono Bass', set: { ...VA(1, 1, { p1_coarse_tune: -12 }), ...cut(1, 380, 25, 420), ...ampEnv(1, 0, 500, 700, 120), c_mono_poly: 0 } },
  { label: 'Two-saw lead', name: 'Two-Saw Lead', set: { ...VA(1, 0, { p1_fine_tune: -6 }), ...VA(2, 0, { p2_fine_tune: 6 }), c_mono_poly: 0, c_legato_switch: 1, c_portamento_switch: 1, c_portamento_time: 250 } },
  { label: 'Pluck', name: 'Pluck', set: { ...VA(1, 0), ...cut(1, 300, 40, 380, 150), ...ampEnv(1, 0, 550, 0, 350) } },
  { label: 'Soft pad', name: 'Soft Pad', set: { ...VA(1, 0, { p1_fine_tune: -8, p1_pan: -30 }), ...VA(2, 0, { p2_fine_tune: 8, p2_pan: 30 }), ...cut(1, 560), ...cut(2, 560), ...ampEnv(1, 650, 0, 1023, 700), ...ampEnv(2, 650, 0, 1023, 700) } },
  { label: 'SuperSAW', name: 'SuperSAW', set: { p1_osc_type: 3, p1_supersaw_detune: 64, ...ampEnv(1, 0, 0, 1023, 380) } },
];
export function startTone(Z, start) {
  const d = Z.tone.init();
  for (const [k, v] of Object.entries(start.set)) writeParam(d, Z.tone.byKey.get(k), v);
  return setName(d, start.name);
}

const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
/** The messages that turn tone a into tone b on the unit: the blocks that differ. */
export function toneChanges(Z, dev, base, a, b) {
  const L = Z.tone;
  const blocks = L.blocks.filter((x) => { for (let i = x.off; i < x.off + x.size; i++) if (a[i] !== b[i]) return true; return false; });
  return blocks.length ? Z.write(dev, { ...L, blocks }, base, b) : [];
}
/** Copy partial `from` of tone `src` over partial `to` of tone d, with all of its settings. */
export function copyPartial(Z, d, src, from, to) {
  const L = Z.tone;
  for (const a of L.blocks) if (a.part === from - 1) { const b = L.blocks.find((x) => x.key === a.key && x.part === to - 1); d.set(src.subarray(a.off, a.off + a.size), b.off); }
  for (const p of L.params) if (p.key.startsWith(`p${from}_`)) writeParam(d, L.byKey.get(p.key.replace(/^p\d/, `p${to}`)), readParam(src, p)); // the ones kept in the common blocks
  return d;
}
/** What a partial plays, in words. */
export function sourceText(Z, d, n) {
  const g = (k) => readParam(d, Z.tone.byKey.get(`p${n}_${k}`));
  const word = (k) => formatParam(Z.tone.byKey.get(`p${n}_${k}`), g(k));
  if (g('osc_type') === 1) return `VA ${word('va_waveform')}`;
  if (g('osc_type')) return word('osc_type');
  const l = g('wave_l');
  return l ? waveName(g('wave_group_type'), g('wave_group_id'), l) ?? `Wave ${l}` : 'No wave';
}

export function withPanel(obj, o) {
  const states = new WeakMap(); // device -> what the page keeps between visits
  const stateOf = (g) => {
    if (!states.has(g)) {
      states.set(g, { part: 1, tab: 'partials', sub: 'lfo1', linked: new Set(), more: new Set(), hist: history(), last: null, unit: null, fresh: false, got: false, unsent: false, target: null, solo: 0, edited: null,
        wave: { q: '', category: '', pairs: true, play: true, note: 60 } });
    }
    return states.get(g);
  };
  const seen = (fn) => fn && (async (api, ...a) => { const d = await fn(api, ...a); if (api.g) { const s = stateOf(api.g); s.unit = Uint8Array.from(d); s.fresh = true; } return d; });
  return {
    ...obj, fetch: seen(obj.fetch), slots: obj.slots && { ...obj.slots, fetch: seen(obj.slots.fetch) },
    panel: (e) => tonePanel(e, o, stateOf(e.g)),
  };
}

function tonePanel(e, { Z, base, audition, store }, s) {
  const { g, obj, data, view, params } = e;
  const T = Z.tone;
  const P = (n, k) => params.get(`p${n}_${k}`);
  const val = (n, k) => readParam(data(), P(n, k));
  const target = () => String(obj.target?.value?.() ?? '');
  const copy = (d) => Uint8Array.from(d);
  let ours = false; // our own setObjectData: the redraw it brings is not somebody else's change
  let holding = false; // a level slider is being moved: its strip stays as it is
  let tools = null; let strips = null; let waves = null; let playing = null;

  // ------------------------------------------------------------ the unit's copy, undo, compare, solo
  const messages = (from, to) => toneChanges(Z, g.ctx.deviceId, base(g.ctx), from, to);
  /** At every redraw: what changed behind the page (read, another target, a sound loaded into the editor). */
  function sync() {
    if (ours) return;
    const d = data();
    const t = target();
    const restart = (unsent) => { s.hist.reset(d); s.unsent = unsent; s.edited = null; s.solo = 0; };
    if (s.fresh && same(d, s.unit)) { s.fresh = false; restart(false); } // just read
    else if (s.target !== null && t !== s.target) { s.unit = null; restart(false); } else if (s.got) { if (s.last) s.hist.mark(s.last); s.unit = copy(d); } // turned on the unit
    else if (!s.last) restart(!!s.unit && !same(d, s.unit));
    else if (!same(d, s.last)) { s.hist.mark(s.last); s.edited = null; s.unsent = !!s.unit && !same(d, s.unit); } // loaded into the editor: not on the unit yet
    s.got = false;
    s.target = t;
    s.last = copy(d);
  }
  /** Another whole tone in the editor, and on the unit the blocks that differ. */
  function put(next, { mark = null, redraw = true } = {}) {
    const cur = copy(data());
    if (same(cur, next)) return;
    if (mark !== null) s.hist.mark(cur, mark || null, performance.now());
    if (!s.unsent) { const m = messages(cur, next); if (m.length) e.send(m); s.unit = copy(next); if (s.solo) soloSend(s.solo); }
    ours = true;
    try { if (redraw) g.setObjectData(obj.key, next); else data().set(next); } finally { ours = false; }
    s.last = copy(next);
    refresh();
  }
  const linkedTo = (p) => {
    const m = /^p(\d)_(.*)$/.exec(p.key);
    return m && Number(m[1]) === s.part && s.linked.has(s.part) ? [...s.linked].filter((n) => n !== s.part).map((n) => P(n, m[2])) : [];
  };
  function change(p, v, ctl) {
    const before = copy(data());
    const list = [p, ...linkedTo(p)];
    if (!list.map((x) => e.write(x, v, s.unsent)).some(Boolean)) return;
    s.edited = null; // an edit of the tone as read goes on from there
    s.hist.mark(before, p.key, performance.now());
    s.last = copy(data());
    if (!s.unsent) s.unit = copy(data());
    if (s.solo && /_partial_switch$/.test(p.key)) soloSend(s.solo);
    e.shown(p, ctl);
    refresh();
  }
  /** The partial switches on the unit: only partial n on, or (0) as they are set. The editor keeps the real ones. */
  function soloSend(n) {
    if (s.unsent) return;
    const d = copy(data());
    if (n) for (const k of P4) writeParam(d, P(k, 'partial_switch'), k === n ? 1 : 0);
    e.send(P4.flatMap((k) => asList(Z.change(g.ctx.deviceId, T, base(g.ctx), P(k, 'partial_switch'), d))));
  }
  function solo(n) { s.solo = s.solo === n ? 0 : n; soloSend(s.solo); refresh(); }
  function compare() {
    if (s.edited) { const x = s.edited; s.edited = null; put(x); return; }
    const first = s.hist.original();
    if (!first || same(first, data())) return;
    s.edited = copy(data());
    put(first);
  }
  /** Before the page goes away or the whole tone is read, sent or stored: the edited version and the real switches again. */
  function settle() {
    if (s.edited) { const x = s.edited; s.edited = null; put(x, { redraw: false }); }
    if (s.solo) { s.solo = 0; soloSend(0); }
    stopNote();
  }
  const undo = () => { if (s.edited) { compare(); return; } const x = s.hist.undo(data()); if (x) put(x); };
  const redo = () => { if (s.edited) return; const x = s.hist.redo(data()); if (x) put(x); };

  // ------------------------------------------------------------ hearing it
  const listen = () => audition?.(g.ctx) ?? null;
  function stopNote() { if (!playing) return; clearTimeout(playing.timer); e.send([0x80 | playing.channel, playing.note, 0]); playing = null; }
  /** sure: also when the clip was selected before (the unit may have moved on since). */
  function play(sure = false) {
    const a = listen();
    if (!a || a.why || !g.connected) return;
    stopNote();
    const clip = `${a.channel}:${a.program}`;
    if (a.program !== undefined && (sure || s.clip !== clip)) { e.send([0xc0 | a.channel, a.program]); s.clip = clip; }
    e.send([0x90 | a.channel, s.wave.note, 100]);
    playing = { channel: a.channel, note: s.wave.note, timer: setTimeout(stopNote, 700) };
  }
  function playButton() {
    const a = listen();
    if (!a) return null;
    const note = h('select', { title: 'The note that is played', 'aria-label': 'Note', onchange: () => { s.wave.note = Number(note.value); } }, range(2, 7).map((x) => h('option', { value: x * 12, selected: x * 12 === s.wave.note }, noteName(x * 12))));
    return h('span.row', h('button.btn.small', { disabled: !!a.why || !g.connected, title: a.why || a.title || 'Plays a short note', onclick: () => play(true) }, '▶ Play'), note);
  }

  // ------------------------------------------------------------ toolbar
  const startMenu = (ev) => contextMenu(ev, STARTS.map((x) => ({ label: x.label, run: () => { settle(); put(startTone(Z, x), { mark: '' }); toast(`${x.label}. Undo brings the other tone back.`, 'info', 2500); } })));
  async function storeTone() {
    settle();
    const { bank } = store;
    const sl = obj.slots;
    const nameAt = (i) => String(g.slotNames?.[obj.key]?.get(`${bank}:${i}`) ?? '').trim();
    const count = typeof sl.count === 'function' ? sl.count(bank, g.ctx) : sl.count;
    const at = h('select', range(0, count - 1).map((i) => h('option', { value: i, selected: i === (s.storeAt ?? 0) }, `${sl.slotLabel(bank, i)} ${nameAt(i)}`.trim())));
    const name = h('input', { type: 'text', maxlength: NAME_LENGTH, value: nameOf(data()) });
    const warn = h('div.small.c-warn');
    const say = () => { const n = nameAt(at.value); warn.textContent = n ? `Replaces "${n}".` : 'Replaces what is there.'; };
    at.addEventListener('change', say); say();
    const ok = await dialog(store.label, h('div.col', h('label.field', 'Name', name), h('label.field', 'Place', at), warn), [{ label: 'Cancel', value: false }, { label: 'Store', value: true, primary: true }]);
    if (!ok) return;
    const i = Number(at.value);
    const d = setName(copy(data()), name.value);
    g.setBusy(1, `Storing ${sl.slotLabel(bank, i)}`);
    try {
      for (const m of asList(sl.store(bank, i, g.ctx, d))) await g.client.send(Uint8Array.from(m));
      if (!same(await store.read(e.api, bank, i), d)) throw new Error(`${sl.slotLabel(bank, i)} does not hold what was sent.`);
      s.storeAt = i;
      g.setSlotName?.(obj.key, bank, i, nameOf(d));
      toast(`"${nameOf(d)}" stored as ${sl.slotLabel(bank, i)} and read back.`, 'good');
    } catch (err) { g.error(err, 'Store'); } finally { g.setBusy(0); }
  }
  function drawTools() {
    const needs = needsOf(Z, data());
    const first = s.hist.original();
    const b = (label, on, title, run) => h('button.btn.small', { disabled: !on, title, onclick: run }, label);
    clear(tools).append(...[
      h('div.row.zen-tools',
        b('Undo', s.hist.canUndo || !!s.edited, 'Ctrl+Z', undo), b('Redo', s.hist.canRedo && !s.edited, 'Ctrl+Y', redo),
        h(`button.btn.small.toggle${s.edited ? '.on' : ''}`, { disabled: !s.edited && (!first || same(first, data())), 'aria-pressed': String(!!s.edited), title: 'Switch between your version and the tone as it was read', onclick: compare }, 'Compare'),
        h('button.btn.small', { title: 'Init, or a plain sound to build on', onclick: startMenu }, 'Start from...'),
        store && obj.slots?.store ? h('button.btn.small', { disabled: !g.connected, title: "Keep this tone in the unit's own memory", onclick: storeTone }, `${store.label}...`) : null,
        h('span.grow'), playButton()),
      s.unsent ? h('div.notice.warn.row', h('span.grow', 'This tone is only in the editor. Changes stay here until it is sent.'), h('button.btn.small.primary', { disabled: !g.connected, onclick: () => e.sendWhole() }, obj.sendAll?.label ?? 'Send')) : null,
      s.edited ? h('div.notice', 'This is the tone as it was read. Compare again brings your version back.') : null,
      needs.length ? h('div.notice.warn', `This tone needs ${needs.map((x) => x.text).join(', ')}. Without it the sound is incomplete.`) : null].filter(Boolean));
  }

  // ------------------------------------------------------------ the four partials
  function select(n) { if (n === s.part) return; s.part = n; e.render(); }
  function move(from, to, swap) {
    const cur = copy(data());
    const d = copyPartial(Z, copy(cur), cur, from, to);
    if (swap) copyPartial(Z, d, cur, to, from);
    put(d, { mark: '' });
    toast(swap ? `Partials ${from} and ${to} swapped.` : `Partial ${from} copied to ${to}.`, 'info', 1800);
  }
  function drawStrips() {
    clear(strips).append(...[h('div.zen-strips', P4.map((n) => {
      const on = val(n, 'partial_switch') === 1;
      const source = sourceText(Z, data(), n);
      const out = h('span.mono.small', String(val(n, 'level')));
      const alone = (k, v) => { const l = s.linked; s.linked = new Set(); try { change(P(n, k), v); } finally { s.linked = l; } };
      const slider = h('input', { type: 'range', min: 0, max: 127, value: val(n, 'level'), 'aria-label': `Level of partial ${n}`,
        oninput: () => { out.textContent = slider.value; holding = true; alone('level', Number(slider.value)); }, onchange: () => { holding = false; refresh(); if (n === s.part) e.render(); } });
      const small = (label, active, title, run) => h(`button.btn.small.toggle${active ? '.on' : ''}`, { title, 'aria-pressed': String(active), onclick: run }, label);
      const pick = () => select(n);
      return h(`div.zen-strip${n === s.part ? '.sel' : ''}${on ? '' : '.off'}`,
        h('div.row', h('button.zen-pick', { 'aria-pressed': String(n === s.part), title: `Edit partial ${n}: ${source}`, onclick: pick }, h('b', String(n)), h('span', source)),
          small(on ? 'On' : 'Off', on, `Partial ${n} on or off`, () => { alone('partial_switch', on ? 0 : 1); e.render(); })),
        h('label.row.small', 'Level', slider, out),
        h('div.row', small('Solo', s.solo === n, 'Hear only this partial. The tone itself is not changed.', () => solo(n)),
          small('Link', s.linked.has(n), 'A change to a linked partial goes to all linked ones', () => { if (!s.linked.delete(n)) s.linked.add(n); refresh(); }),
          h('button.btn.small', { title: 'Copy it over another partial, or swap the two', onclick: (ev) => contextMenu(ev, P4.filter((x) => x !== n).flatMap((x) => [{ label: `Copy to ${x}`, run: () => move(n, x) }, { label: `Swap with ${x}`, run: () => move(n, x, true) }])) }, 'Copy...')));
    })),
    s.linked.has(s.part) && s.linked.size > 1 ? h('div.small.c-info', `Linked: a change here also goes to partial ${[...s.linked].filter((n) => n !== s.part).sort().join(' and ')}.`) : null].filter(Boolean));
  }
  function refresh() { if (tools) drawTools(); if (strips && !holding) drawStrips(); waves?.mark(); }

  // ------------------------------------------------------------ one partial
  const visible = (p) => p && !p.hidden && !view(p).hidden;
  const init = T.init();
  function card({ key, title, main, env, word, levels }) {
    const n = s.part;
    const group = `Partial ${n}`;
    const shown = main.map((k) => P(n, k)).filter(Boolean);
    const times = env ? P4.map((i) => P(n, `${env}_env_time_${i}`)) : [];
    const levs = env ? levels.map((i) => P(n, `${env}_env_level_${i}`)) : [];
    const used = new Set([...shown, ...times, ...levs]);
    const rest = obj.params.filter((p) => p.section === key && p.key.startsWith(`p${n}_`) && !used.has(p) && visible(p));
    const moved = rest.filter((p) => readParam(data(), p) !== readParam(init, p)).length;
    const more = h('div.params');
    const fill = () => { if (!more.childElementCount) more.append(...rest.map((p) => e.control(p, group))); };
    const box = h('details.zen-more', { open: s.more.has(key), ontoggle: () => { if (box.open) { s.more.add(key); fill(); } else s.more.delete(key); } },
      h('summary', `More (${rest.length}${moved ? `, ${moved} changed` : ''})`), more);
    if (s.more.has(key)) fill();
    const row = (label, ps) => h('div.row.param-row', h('div.row-label', label), h('div.params', ps.map((p) => e.control(p, group, `${word} env ${label.toLowerCase()}`))));
    return h('div.card', h('div.card-head.row', h('h2.grow', title), key === 'osc' ? h('button.btn.small', { title: 'Search the sampled waves and hear them', onclick: () => { s.tab = 'waves'; e.render(); } }, 'Browse waves...') : null),
      env ? e.graph(`zen-${key}`, { envelope: obj.groupInfo[`${group} envelope`].envelope([{ section: key }]) }) : null,
      h('div.params', shown.filter(visible).map((p) => e.control(p, group))),
      env ? h('div.col.rows.word-labels', row('Time', times), row('Level', levs)) : null,
      rest.length ? box : null);
  }
  /** Cards of the editor's own groups, for what is not on the signal path. */
  function cards(names, take = () => true) {
    return names.map((name) => { const l = obj.layout.find((x) => x.group === name) || {}; const ps = obj.params.filter((p) => p.group === name && take(p) && visible(p)); return ps.length ? e.groupCard(name, ps, l.rows, l.wide) : null; }).filter(Boolean);
  }
  const groupsOf = (take) => [...new Set(obj.params.filter(take).map((p) => p.group))];
  const isPart = (p) => p.key.startsWith(`p${s.part}_`);
  const SUB_SECTIONS = { lfo1: ['lfo1', 'step1'], lfo2: ['lfo2', 'step2'], matrix: ['matrix'], eq: ['eq'], zone: ['mix'] };
  const below = () => { const take = (p) => isPart(p) && SUB_SECTIONS[s.sub].includes(p.section); return cards(groupsOf(take), take); };
  const isTone = (p) => !/^p\d_/.test(p.key) && p.section !== 'mfx';
  function tabs(list, active, pick, label) {
    const el = h('wa-tab-group.section-tabs', { active, 'aria-label': label }, list.map(([k, l]) => h('wa-tab', { panel: k }, l)));
    el.addEventListener('wa-tab-show', (ev) => { if (ev.target === el && ev.detail?.name && ev.detail.name !== active) pick(ev.detail.name); });
    return el;
  }

  // ------------------------------------------------------------ the wave browser
  function waveBrowser() {
    const w = s.wave;
    const n = s.part;
    const key = (x) => `${x.id}:${x.n}`;
    const current = () => (val(n, 'osc_type') === 0 && val(n, 'wave_group_type') === 0 ? `${val(n, 'wave_group_id')}:${val(n, 'wave_l')}` : '');
    let found = [];
    let rows = new Map();
    const count = h('span.small.muted');
    const list = h('div.zen-waves.table-wrap', { tabindex: 0, role: 'listbox', 'aria-label': 'Waves' });
    const search = h('input', { type: 'search', placeholder: 'Search waves', 'aria-label': 'Search waves', value: w.q, oninput: () => { w.q = search.value; fill(); } });
    const cat = h('select', { 'aria-label': 'Category', onchange: () => { w.category = cat.value; fill(); } }, h('option', { value: '' }, 'All categories'), WAVE_CATEGORIES.map((c) => h('option', { value: c, selected: c === w.category }, c)));
    const pairs = h('input', { type: 'checkbox', checked: w.pairs, onchange: () => { w.pairs = pairs.checked; fill(); } });
    const plays = h('input', { type: 'checkbox', checked: w.play, onchange: () => { w.play = plays.checked; } });
    function mark() {
      const now = current();
      for (const [k, el] of rows) { el.classList.toggle('sel', k === now); el.setAttribute('aria-selected', String(k === now)); }
    }
    function fill() {
      found = findWaves(w);
      rows = new Map(found.map((x) => [key(x), h('div.zen-wave', { role: 'option', title: x.category, onclick: () => pick(x) }, h('span.mono.muted.small', String(x.n)), h('span', w.pairs && x.right ? `${x.name.replace(/\s*L$/, '')} (stereo)` : x.name))]));
      clear(list).append(...rows.values());
      count.textContent = `${found.length} waves`;
      mark();
    }
    function pick(x) {
      const d = copy(data());
      for (const k of [n, ...(s.linked.has(n) ? [...s.linked].filter((q) => q !== n) : [])]) {
        for (const [name, v] of Object.entries({ osc_type: 0, wave_group_type: 0, wave_group_id: x.id, wave_l: x.n, wave_r: w.pairs && x.right ? x.right : 0 })) writeParam(d, P(k, name), v);
      }
      put(d, { mark: `p${n}_wave`, redraw: false });
      rows.get(key(x))?.scrollIntoView?.({ block: 'nearest' });
      if (w.play) play();
    }
    const step = (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); play(true); return; }
      const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12, Home: -1e9, End: 1e9 }[ev.key];
      if (!by || !found.length || (ev.target === search && /Home|End/.test(ev.key))) return;
      ev.preventDefault();
      const at = found.findIndex((x) => key(x) === current());
      pick(found[at < 0 ? 0 : Math.max(0, Math.min(found.length - 1, at + by))]);
    };
    list.addEventListener('keydown', step);
    search.addEventListener('keydown', step);
    const a = listen();
    const el = h('div.card.wide', h('div.card-head.row', h('h2.grow', `Wave of partial ${n}`), count),
      h('div.row.zen-wavebar', search, cat, h('label.row.small', { title: 'A stereo wave sets left and right together. Off: every wave by itself, right one off.' }, pairs, 'Stereo pairs'), a ? h('label.row.small', plays, 'Play each') : null,
        h('span.small.muted', a?.why || 'Arrow keys step, Enter plays again.')),
      list);
    waves = { mark, show: () => rows.get(current())?.scrollIntoView?.({ block: 'nearest' }) };
    fill();
    return el;
  }

  // ------------------------------------------------------------ the page
  function render(body, bar) {
    waves = null; strips = null; holding = false;
    clear(bar).append(tabs(TABS.filter(([k]) => k !== 'memory' || obj.slots), s.tab, (k) => { s.tab = k; e.render(); }, 'Tone'));
    tools = h('div.col');
    const page = h('div.col.zen-page', tools);
    page.addEventListener('keydown', (ev) => {
      if (!(ev.ctrlKey || ev.metaKey) || (/^(input|textarea)$/i.test(ev.target.tagName) && !/^(range|checkbox)$/.test(ev.target.type))) return;
      const k = ev.key.toLowerCase();
      if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); undo(); } else if (k === 'y' || k === 'z') { ev.preventDefault(); redo(); }
    });
    if (s.tab === 'partials' || s.tab === 'waves') { strips = h('div.col'); page.append(strips); }
    if (s.tab === 'partials') page.append(h('div.zen-path', CARDS.map(card)), tabs(SUBS, s.sub, (k) => { s.sub = k; e.render(); }, `Partial ${s.part}`), h('div.grid.cols-3', below()));
    else if (s.tab === 'waves') page.append(waveBrowser());
    else if (s.tab === 'tone') page.append(h('div.grid.cols-3', cards(groupsOf(isTone), isTone)));
    else if (s.tab === 'mfx') page.append(h('div.grid.cols-3', cards(groupsOf((p) => p.section === 'mfx'))));
    else page.append(e.slots());
    body.append(page);
    drawTools();
    if (strips) drawStrips();
    waves?.show();
  }
  const shows = (p) => (s.tab === 'partials' ? isPart(p) : s.tab === 'tone' ? isTone(p) : s.tab === 'mfx' && p.section === 'mfx');
  return { render: (body, bar) => keepScroll(body, () => render(body, bar)), shows, change, settle, sync, received: () => { s.got = true; }, sent: () => { s.unsent = false; s.unit = copy(data()); drawTools(); } };
}
