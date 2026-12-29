// The Audition switch and the patch list with keys, for every list of Head Library patches: the Head Library page
// (shell/mainlibrary.js) and the Head Library panel of a Branch Library (views/mainlib-panel.js).
//
// Audition on: a patch the person selects goes to the open unit's edit buffer at once (sendto.js auditionPatch), a patch
// of another model converted by its translator. Never stored; off at first and not kept: each list starts with it off.
// When the person moves fast only the last selection is sent.

import { h, clear, toast } from '../../core/ui/dom.js';
import { translationView } from '../../core/ui/mainlib.js';
import { auditionPatch, auditionKept, auditionPutBack } from './sendto.js';

/**
 * device(): the open device's module or null; lib(): the Head Library; redraw(): draws the list again (with button());
 * gone(): the page was left; error(err, context).
 * Returns { on, button(), line, kept, show(), want(row, pause), stop() }: line and kept are the two lines under the list head.
 */
export function auditionSwitch({ device, lib, redraw, gone, error }) {
  const au = { on: false, want: null, timer: null, running: false };
  const line = h('div.small.ml-audition', { 'aria-live': 'polite', hidden: true });
  const kept = h('div.small.row.ml-kept', { hidden: true });
  const guard = (fn, context) => async (...a) => { try { await fn(...a); } catch (err) { error(err, context); } };
  const drop = () => { au.want = null; clearTimeout(au.timer); };

  /** The line under the list head: what was sent, or why not (more: details behind "More"). */
  function say(text, kind = 'muted', more = null) {
    clear(line);
    line.hidden = !text;
    if (!text) return;
    const cls = kind === 'muted' ? 'muted' : `c-${kind}`;
    line.append(more ? h(`details.note-more.${cls}`, h('summary', text), h('div', more)) : h(`span.${cls}`, text));
  }
  /** What the device's editor pages held before Audition replaced it (sendto.js keeps it on the device module): offered
   *  back under the Audition line, the newest first, also after Audition is off or the page was left. */
  function show() {
    const dev = device();
    const list = dev ? auditionKept(dev) : [];
    clear(kept);
    kept.hidden = !list.length;
    if (!list.length) return;
    const text = (k) => `Before Audition, the ${k.page} page held ${k.name ? `"${k.name}"` : 'other data'}.`;
    const put = (k) => h('button.btn.small', { title: `Put it into the ${k.page} page again${dev.connected ? `, and into the ${dev.entry.model}'s edit buffer` : ''}.`, onclick: guard(() => putBack(dev, k), 'Put back') }, 'Put back');
    kept.append(h('span.muted', text(list[0])), put(list[0]),
      list.length > 1 ? h('details.note-more', h('summary', `Earlier: ${list.length - 1}`), h('div.col', list.slice(1).map((k) => h('div.row', h('span.muted', text(k)), put(k))))) : null);
  }
  async function putBack(dev, k) {
    drop();
    while (au.running) await new Promise((r) => setTimeout(r, 30)); // a send that is going out ends first
    const res = await auditionPutBack(dev, k);
    if (res && !gone()) say(`${res.name ? `"${res.name}"` : 'What it held'} is in the ${res.page} page again${res.sent ? ` and in the ${dev.entry.model}'s edit buffer` : '. Nothing was sent'}.`, 'good');
    show();
  }
  /** Off, saying why once: nothing more is sent until the person switches it on again. */
  function off(why) {
    au.on = false;
    drop();
    say(why, 'warn');
    if (!gone()) redraw();
  }
  async function pump() {
    if (au.running) return;
    au.running = true;
    try {
      while (au.want && !gone()) {
        const row = au.want;
        au.want = null;
        const dev = device();
        if (!dev) { off('Audition is off: no device is open.'); break; }
        let res = null;
        try { res = await auditionPatch(dev, lib(), row); } catch (err) {
          // a send that failed: said once, and nothing more is sent
          off(`Audition is off. The send failed: ${err?.message || err}`);
          toast(`Audition stopped: "${row.name}" was not sent to the ${dev.entry.model}.`, 'warn', 6000);
          break;
        }
        if (gone()) break;
        const model = dev.entry.model;
        if (res.ok) {
          const open = res.open ? ` ${res.open} choice${res.open === 1 ? '' : 's'} left open: the ${res.obj.page || res.obj.label} page shows ${res.open === 1 ? 'it' : 'them'}.` : '';
          const parts = (res.parts.length ? ` With its patches: ${res.parts.join(', ')}.` : '')
            + (res.left?.length ? ` Not sent: its ${res.left.map((x) => x.role).join(', ')} patch${res.left.length === 1 ? '' : 'es'} (a send that writes into the ${model}'s memory, or that this connection cannot carry).` : '');
          show();
          if (res.translated) {
            const lost = { mapped: [], same: [], approximated: res.report.approximated || [], dropped: res.report.dropped || [] };
            const none = !lost.approximated.length && !lost.dropped.length;
            say(`Sent to the ${model}: "${res.name}", converted from the ${res.from}.${open}${parts}`, 'good',
              none ? h('div.small.muted', 'Every setting has a place on this model.') : translationView(lost, 'translate'));
          } else say(`Sent to the ${model}: "${res.name}".${parts}`, 'good');
        } else if (res.code === 'port' || res.code === 'link') off(`Audition is off. ${res.why}`); // the unit is not reachable
        else say(`Not sent. ${res.why}`, 'warn'); // this patch only: the line says why, the next selection goes on
      }
    } finally { au.running = false; }
  }

  return {
    get on() { return au.on; },
    line, kept, show,
    /** The switch, for the list head: null while no device is open. */
    button() {
      const dev = device();
      if (au.on && !dev?.connected) { au.on = false; drop(); }
      return dev ? h('button.btn.toggle.switch.ml-audition-btn' + (au.on ? '.on' : ''), {
        type: 'button', 'aria-pressed': au.on ? 'true' : 'false', disabled: !dev.connected,
        title: dev.connected
          ? `On: a patch you select is sent to the ${dev.entry.model}'s edit buffer at once. A patch of another model is converted first. Nothing is stored.`
          : 'First select the MIDI output on the Connect page',
        onclick: () => { au.on = !au.on; drop(); say(''); redraw(); },
      }, h('span.lamp'), h('span', 'Audition')) : null;
    },
    /** Send `row` after a short pause; a later call replaces it (only the last selection is sent). */
    want(row, pause = 250) {
      if (row?.kind === 'logue-unit') return; // code, no sound: only the page of its instrument loads it
      au.want = row;
      clearTimeout(au.timer);
      au.timer = setTimeout(() => pump().catch((err) => error(err, 'Audition')), pause);
    },
    stop: drop,
  };
}

/**
 * The table of a patch list: one tab stop with keys. Up, Down, Home, End and the Page keys move, Enter opens the row,
 * Space sends it once to the open unit.
 * head: the <th> cells; cells(row): the <td> cells; cur(): the key of the current row, setCur(key); moved(row): the keys
 * went to it; click(row), open(row), once(row).
 * Returns { el, mark(row): makes it the current row in place, focus() }.
 */
export function patchRows({ rows, keyOf, id = 'ml-row', head, cells, cur, setCur, moved, click, open, once }) {
  const els = new Map();
  let el = null;
  function mark(r) {
    const was = cur(), k = keyOf(r);
    setCur(k);
    if (was !== k) { const a = els.get(was); a?.classList.remove('sel'); a?.setAttribute('aria-selected', 'false'); }
    const b = els.get(k);
    b?.classList.add('sel');
    b?.setAttribute('aria-selected', 'true');
    if (b) el.setAttribute('aria-activedescendant', b.getAttribute('id'));
    return b;
  }
  const key = (ev) => {
    if (ev.target !== el || !rows.length || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const at = rows.findIndex((r) => keyOf(r) === cur());
    const go = (k) => { ev.preventDefault(); const r = rows[Math.max(0, Math.min(rows.length - 1, k))]; mark(r)?.scrollIntoView?.({ block: 'nearest' }); moved(r); };
    if (ev.key === 'ArrowDown') go(at + 1);
    else if (ev.key === 'ArrowUp') go(at < 0 ? rows.length - 1 : at - 1);
    else if (ev.key === 'Home') go(0);
    else if (ev.key === 'End') go(rows.length - 1);
    else if (ev.key === 'PageDown') go(at + 10);
    else if (ev.key === 'PageUp') go(at < 0 ? 0 : at - 10);
    else if (ev.key === 'Enter' && at >= 0) { ev.preventDefault(); open(rows[at]); }
    else if (ev.key === ' ' && at >= 0) { ev.preventDefault(); once(rows[at]); }
  };
  el = h('table.list.ml-rows', { role: 'grid', tabindex: 0, 'aria-label': 'Patches', onkeydown: key },
    h('thead', h('tr', head)),
    h('tbody', rows.map((r, k) => {
      const on = cur() === keyOf(r);
      const tr = h('tr' + (on ? '.sel' : ''), { id: `${id}-${k}`, 'aria-selected': on ? 'true' : 'false', onclick: () => click(r) }, cells(r));
      els.set(keyOf(r), tr);
      return tr;
    })));
  if (els.has(cur())) el.setAttribute('aria-activedescendant', els.get(cur()).getAttribute('id'));
  return { el, mark, focus: () => el.focus({ preventScroll: true }) };
}
