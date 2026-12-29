// Drum kit: a drum map (the instruments of the kit loaded now and their settings) as one table, for an object page
// (views/editor.js shows it instead of the object's cards and section tabs when the object has `kit`). A row per
// instrument of the kit, named as the unit names it; a column per setting (pitch, level, pan, sends, choke group, Rx
// switches...), each cell its parameter's control (a list for a selection, a lamp switch for two choices, a typed value
// with its shown text otherwise); the notes the kit leaves empty hidden behind "Show all notes"; a switch between the
// unit's drum maps when more than one is in use; a toolbar for the definition's actions (reload the kit's own values;
// Save kit / Apply kit for named kits: groove/kits.js kitActions, row 56e); a row's name, clicked, plays its note
// ("Play notes", as on the groove pages). The first user is the Roland MC-303's Drum setup (queue rows 56d, 56e).
//
// Definition (obj.kit):
//   label: 'Drum kit'                    the card's title (default 'Drum kit')
//   maps(data, ctx, g) -> [{ key, label, title, kit, warning }]
//                                        the drum maps the page can show (more than one: a switch between them);
//                                        kit: { label, title, notes: [{ note, label, title }] } the instruments loaded
//                                        in that map (null: not known, every note shown unnamed); warning: a line
//                                        shown above the table (e.g. the kit is a guess)
//   columns: [{ key, label, help, dims }]   the settings, in order; dims: a row whose value here is 0 is dimmed (e.g. Rx
//                                        note on OFF: the instrument does not play)
//   param(mapKey, columnKey, note) -> param   the parameter of a cell (one of obj.params)
//   channel(mapKey, g) -> 0-15 | null    the MIDI channel a row's name plays its note on (null: names do not play)
//   playButton: true                     (opt-in) a row's name is a play button: the note sounds until it is clicked again (10 s at most),
//                                        for pads with long samples; no "Play notes" switch
//   playTitle                            the "Play notes" switch's tooltip (what the unit needs to sound them)
//   actions: [{ label, title, run(api, mapKey) }]   the kit's toolbar (e.g. Kit defaults; Save kit / Apply kit); api is
//                                        the page's objectApi (objects.js), its refresh() redraws the page
//   note: text | (mapKey, ctx, g) -> text   a notice above the table (e.g. that the kit is temporary)
//   status(mapKey, g) -> { text, title } | null   a line in the card's head: which named kit the map holds (row 56e)
//   keepOrder: true                      (opt-in) the rows in the map's order (the unit's panel order: BD, SD, LT ...)
//                                        instead of by note
//   places: true                         (opt-in) the rows are the unit's pads by place, not MIDI notes: no Note column (TD-20);
//                                        a text is the title of their column ('Voice') instead of Pad
//   octave: -2                           (opt-in) the number of note 0's octave, for a unit that calls it C-2 (default -1)
//   section: key                         (opt-in) the table is the tab of that section of the object (obj.sections);
//                                        the other sections show their cards as usual (the TR-8S: Instruments, Kit,
//                                        Effects, BD ... RC)
// The page's state (the map shown, Show all notes, Play notes, the table's scroll) is kept across redraws in `st`.

import { h } from '../../../core/ui/dom.js';
import { plainIcons } from '../../../core/ui/inline-icons.js';
import { readParam, paramRange, formatParam } from '../../../core/model/memmap.js';
import { noteName } from '../../../core/music.js';
import { icon } from '../../../core/ui/icons.js';
import { sendOut } from '../objects.js';
import { lazySelect } from './lazyselect.js';

/**
 * The kit table. ctx: { g, obj, st (kept between redraws), data() -> Uint8Array, view(p) -> p (its dynamic part
 * applied), change(p, v) (write, send, follow: the editor's), api (objectApi) }. Returns the element.
 */
export function kitView({ g, obj, st, data, view = (p) => p, change, api }) {
  const k = obj.kit;
  const nameOf = (n) => noteName(n + 12 * ((k.octave ?? -1) + 1));
  const s = (st.kit ??= { map: null, all: false, play: true, scroll: 0 });
  let maps = [];
  try { maps = k.maps(data(), g.ctx, g) || []; } catch (err) { g.error?.(err, 'Drum kit'); }
  if (!maps.length) return h('div.notice', 'No drum map in use.');
  const cur = maps.find((m) => m.key === s.map) ?? maps[0];
  s.map = cur.key;
  const columns = k.columns || [];
  const paramOf = (col, note) => { try { return k.param(cur.key, col.key, note) || null; } catch { return null; } };

  // the rows: the kit's instruments, or every note (Show all notes, or a kit not known)
  const named = new Map((cur.kit?.notes || []).map((x) => [x.note, x]));
  const notes = s.all || !cur.kit ? Array.from({ length: 128 }, (_, n) => n) : k.keepOrder ? [...named.keys()] : [...named.keys()].sort((a, b) => a - b);

  let ch = null;
  try { ch = k.channel?.(cur.key, g) ?? null; } catch { ch = null; }
  function play(note) {
    if (!s.play || ch == null || !g.connected) return;
    sendOut(g, [0x90 | (ch & 15), note & 127, 100]);
    setTimeout(() => sendOut(g, [0x80 | (ch & 15), note & 127, 0]), 250);
  }

  /** kit.playButton: the note is held until the next click. */
  function hold(note, btn) {
    const on = s.held; s.held?.end();
    if (on?.note === note || ch == null || !g.connected) return;
    const mine = s.held = { note, end() { clearTimeout(timer); if (s.held === mine) s.held = null; sendOut(g, [0x80 | (ch & 15), note & 127, 0]); btn.classList.remove('on'); } };
    const timer = setTimeout(() => mine.end(), 10000);
    btn.classList.add('on');
    sendOut(g, [0x90 | (ch & 15), note & 127, 100]);
  }

  /** A compact control for a cell: a list, a lamp switch (two choices shown as a switch), or a typed value. */
  function cell(p0, tr, col) {
    const p = view(p0);
    const value = readParam(data(), p);
    const dim = (v) => { if (col.dims) tr.classList.toggle('off', v === 0); };
    dim(value);
    if (p.options && p.control === 'switch' && p.options.length === 2) {
      const [[v0, l0], [v1, l1]] = p.options;
      let v = value;
      const caption = h('span', v === v1 ? l1 : l0);
      const btn = h(`button.btn.small.toggle.switch${v === v1 ? '.on' : ''}`, {
        title: plainIcons(p.help) || p.label, disabled: !!p.readOnly,
        onclick: () => { v = v === v1 ? v0 : v1; btn.classList.toggle('on', v === v1); caption.textContent = v === v1 ? l1 : l0; change(p0, v); dim(v); },
      }, h('span.lamp'), caption);
      return btn;
    }
    if (p.options) {
      // a long list (a key's drumsamples) holds its choice only until it is used: the table is drawn at once (row 78)
      const sel = lazySelect(p.options, () => readParam(data(), view(p0)), { title: plainIcons(p.help) || p.label, disabled: !!p.readOnly, onchange: () => { const v = Number(sel.value); change(p0, v); dim(v); } });
      return sel;
    }
    const { min, max } = paramRange(p);
    const shown = h('span.small.muted.kit-shown');
    // the shown text beside the typed value, when it says more than the number ("C4", "L20", "OFF")
    const show = (v) => { const t = p.format ? formatParam(p, v) : ''; shown.textContent = t === String(v) ? '' : t; };
    show(value);
    const inp = h('input', {
      type: 'number', min, max, value, disabled: !!p.readOnly, title: `${plainIcons(p.help) || p.label} (${min}-${max})`,
      onchange: () => {
        const v = Math.max(min, Math.min(max, Math.round(Number(inp.value) || 0)));
        inp.value = v;
        show(v);
        change(p0, v);
        dim(v);
      },
    });
    return h('span.row.kit-num', inp, shown);
  }

  const rows = notes.map((note) => {
    const x = named.get(note);
    const tr = h(`tr${x ? '' : '.empty-note'}`);
    const name = x?.label ?? '';
    const title = k.places ? `${name}${x?.title ? `: ${x.title}` : ''}` : `Note ${note} (${nameOf(note)})${name ? `: ${name}` : ': no instrument in this kit'}${x?.title ? `. ${x.title}` : ''}`;
    const nameEl = ch != null && k.playButton ? h('button.btn.small', { type: 'button', title: `${title}. Click to hear it, and again to stop`, disabled: !g.connected, onclick: (e) => hold(note, e.currentTarget) }, icon('play'), name)
      : ch != null
      ? h('button.kit-name', { type: 'button', title: `${title}. Click to play it (Play notes on).`, onclick: () => play(note) }, name || '—')
      : h('span.kit-name', { title }, name || '—');
    tr.append(...(k.places ? [] : [h('td.mono.kit-note', { title }, String(note), h('span.muted', ` ${nameOf(note)}`))]), h('td.kit-inst', nameEl),
      ...columns.map((col) => { const p = paramOf(col, note); return h(`td${col.dims ? '.kit-dims' : ''}`, p ? cell(p, tr, col) : ''); }));
    return tr;
  });

  // (the note and the instrument stay in view while the settings scroll sideways: css .kit-inst)
  const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { s.scroll = wrap.scrollTop; } },
    h('table.list.kit-table',
      h('thead', h('tr', k.places ? null : h('th.kit-note', 'Note'), h('th.kit-inst', typeof k.places === 'string' ? k.places : k.places ? 'Pad' : 'Instrument'), columns.map((c) => h('th', { title: plainIcons(c.help) || c.label }, c.label)))),
      h('tbody', rows.length ? rows : h('tr', h('td.muted', { colspan: columns.length + (k.places ? 1 : 2) }, k.places ? 'No instruments.' : 'No instruments. Tick Show all notes.')))));
  setTimeout(() => { if (s.scroll) wrap.scrollTop = s.scroll; }, 0);

  const redraw = () => api?.refresh?.();
  const note = typeof k.note === 'function' ? k.note(cur.key, g.ctx, g) : k.note;
  const playTitle = k.playTitle || 'Click the name of an instrument to play its note on the unit';
  const bar = h('div.row.kit-bar',
    maps.length > 1 ? h('div.tabs.kit-maps', maps.map((m) => h(`button${m.key === cur.key ? '.active' : ''}`, { type: 'button', title: m.title || m.label, onclick: () => { if (s.map === m.key) return; s.map = m.key; s.scroll = 0; redraw(); } }, m.label))) : null,
    ...(k.actions || []).map((a) => h('button.btn.small', { title: a.title || '', onclick: () => Promise.resolve(a.run(api, cur.key)).catch((err) => g.error?.(err, a.label)) }, a.label)),
    ch != null && !k.playButton ? h('label.small', { title: playTitle }, h('input', { type: 'checkbox', checked: s.play, onchange: (e) => { s.play = !!e.target.checked; } }), ' Play notes') : null,
    k.places ? null : h('label.small', { title: 'Show the notes this kit leaves empty too (every note 0-127)' }, h('input', { type: 'checkbox', checked: s.all, onchange: (e) => { s.all = !!e.target.checked; s.scroll = 0; redraw(); } }), ' Show all notes'));
  let status = null;
  try { status = k.status?.(cur.key, g) ?? null; } catch { status = null; }
  const head = h('div.card-head', h('h2', k.label || 'Drum kit', cur.kit && cur.kit.label !== k.label ? h('span.muted', { title: cur.kit.title || '' }, `  ${cur.kit.label}`) : null),
    status ? h('span.badge.kit-status', { title: status.title || '' }, status.text) : null,
    cur.label === k.label ? null : h('span.small.muted', { title: cur.title || '' }, cur.label));
  return h('div.card.wide.kit-card', head,
    note ? h('div.notice.kit-note', note) : null,
    cur.warning ? h('div.notice.warn', cur.warning) : null,
    bar, wrap);
}
