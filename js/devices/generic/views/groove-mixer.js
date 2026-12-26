// Mixer: a channel strip per part over an object's MIDI channels settings (obj.multi), with the unit-like controls:
// the sound and channel as lists, send and pan knobs, a level fader, mute / solo as lit panel buttons
// (intdocs/GROOVEBOX_CONTROLS.md 4.6). The same data as the object's own page and its MIDI channels page, each change
// sent the same way. Solo is the editor's: it mutes the other parts through their 'mute' column.
//
// def.groove.mixer: object key | { object, parts: [part index], label(i) }. The object's obj.multi.columns place by
// role: 'patch', 'channel', 'level', 'pan', 'send', 'keyShift', 'mute', 'on' (others show as knobs or lists).

import { h, clear, toast } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { knob, fader, selectField, switchField, numberField } from '../../../core/ui/controls.js';
import { readParam, writeShown, paramRange, formatParam, controlKind, listOptions, zeroValue } from '../../../core/model/memmap.js';
import { sendOut, loadObject, canFetch } from '../objects.js';

/** The strips of a mixer: [{ index, label, cells: [{ role, label, params }] }] (pure, for tests). */
export function mixerStrips(def, data, ctx) {
  const spec = typeof def.groove.mixer === 'string' ? { object: def.groove.mixer } : def.groove.mixer;
  const obj = def.objects.find((o) => o.key === spec.object);
  const m = obj?.multi;
  if (!m) return { obj: null, strips: [] };
  const count = typeof m.count === 'function' ? m.count(data, ctx) : m.count;
  const parts = spec.parts ?? Array.from({ length: count }, (_, i) => i);
  const find = (section, label) => obj.params.find((p) => p.section === section && p.label === label) || null;
  const strips = parts.map((i) => ({
    index: i,
    label: spec.label?.(i) ?? m.partLabel?.(i) ?? `Part ${i + 1}`,
    cells: m.columns.map((c) => ({ role: c.role || null, label: c.label, params: c.params.map((l) => find(m.section(i), l)).filter(Boolean) })).filter((c) => c.params.length),
  }));
  return { obj, strips, spec };
}

export function view(root, g, def) {
  const st = (g.grooveState ??= {});
  st.solo ??= null;
  const body = h('div.groove-mixer');
  const head = h('div.groove-head');
  root.append(head, body);
  const spec = typeof def.groove.mixer === 'string' ? { object: def.groove.mixer } : def.groove.mixer;
  const obj = def.objects.find((o) => o.key === spec.object);
  const data = () => g.objectData[obj.key] || (g.objectData[obj.key] = obj.init());
  const offs = [g.on('object', (k) => { if (k === obj.key) render(); }), g.on('refresh', () => render())];

  function change(p, v) {
    const d = data();
    if (!writeShown(d, p, v, g.ctx)) return;
    const value = readParam(d, p);
    const out = p.send ? p.send(value, g.ctx, d) : obj.sendParam?.(p, value, d, g.ctx);
    if (out) sendOut(g, out, `${obj.key}:${p.sendKey || p.key}`);
  }
  const shown = (p) => (p.dynamic ? { ...p, ...p.dynamic(data(), g.ctx) } : p);
  function control(p, role, label) {
    const v = shown(p);
    const value = readParam(data(), p);
    const { min, max } = paramRange(v);
    const kind = controlKind(v);
    if (role === 'level') return fader({ label, value, min, max, format: (x) => formatParam(v, x), onChange: (x) => change(p, x) });
    if (kind === 'number') return numberField({ label, value, min, max, format: (x) => formatParam(v, x), onChange: (x) => change(p, x) });
    if (kind === 'select' || kind === 'cc' || role === 'patch' || role === 'channel') {
      // the list fills its strip (css: a sound's long name is cut); its whole text is the list's tooltip, or the
      // parameter's own optionTitle(value) (opt-in: the TR-8S lists names only and gives the number there)
      const options = listOptions(v).map(([value, label]) => ({ value, label }));
      const el = selectField({ label, value, options, onChange: (x) => { change(p, x); titled(); } });
      const sel = el.querySelector?.('select');
      const titled = () => { if (sel) sel.title = (v.optionTitle ? v.optionTitle(Number(sel.value)) : null) ?? options.find((o) => String(o.value) === sel.value)?.label ?? ''; };
      titled();
      return el;
    }
    const fmt = (x) => String(formatParam(v, x));
    return knob({ label, value, min, max, size: 's', zero: zeroValue(v, min, max, fmt), format: (x) => shortValue(fmt(x)), onChange: (x) => change(p, x) });
  }
  function muteOf(strip) { return strip.cells.find((c) => c.role === 'mute')?.params[0] || null; }

  function render() {
    clear(head); clear(body);
    const { strips } = mixerStrips(def, data(), g.ctx);
    head.append(h('h1', obj.multi.mixerLabel || 'Mixer'),
      obj.multi.mixerNote ? h('span.small.muted', obj.multi.mixerNote) : null,
      canFetch(obj) ? h('button.btn.primary.groove-get', { title: `Read the ${obj.label.toLowerCase()} from the ${g.entry.model}`, onclick: async () => { try { g.setBusy(1, `Reading ${obj.label}`); await loadObject(g, obj); } catch (err) { g.error(err, `Read ${obj.label}`); } finally { g.setBusy(0); } } }, icon('download'), 'Get from device') : null);
    const solo = (strip) => {
      const all = strips.filter((s) => muteOf(s));
      st.solo = st.solo === strip.index ? null : strip.index;
      for (const s of all) {
        const mp = muteOf(s);
        const opts = listOptions(shown(mp));
        const [off, on] = [opts[0][0], opts[opts.length - 1][0]];
        change(mp, st.solo == null || s.index === st.solo ? off : on);
      }
      render();
    };
    body.append(...strips.map((s) => {
      const order = ['patch', 'channel', null, 'keyShift', 'send', 'pan', 'level', 'on', 'mute'];
      const cells = [...s.cells].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
      const mp = muteOf(s);
      // top to bottom: the name, the lists, the dials two by two, then the fader and Mute / Solo, which stay in view:
      // where the page is too low for a strip, the part above the fader scrolls
      const made = cells.filter((c) => c.role !== 'mute').flatMap((c) => c.params.map((p) => ({ fader: c.role === 'level', el: control(p, c.role, cellLabel(c, p)) })));
      const isKnob = (x) => x.el.classList.contains('knob');
      const upper = made.filter((x) => !x.fader);
      return h(`div.strip${st.solo === s.index ? '.solo' : ''}`, { role: 'group', 'aria-label': s.label },
        h('div.strip-top',
          h('div.strip-name', { title: s.label }, s.label),
          ...upper.filter((x) => !isKnob(x)).map((x) => x.el),
          h('div.strip-knobs', upper.filter(isKnob).map((x) => x.el))),
        ...made.filter((x) => x.fader).map((x) => x.el),
        mp ? h('div.row.strip-buttons',
          named(`Mute ${s.label}`, switchField({ label: '', value: readParam(data(), mp), options: [[listOptions(shown(mp))[0][0], 'M'], [listOptions(shown(mp)).at(-1)[0], 'M']], title: `Mute ${s.label}`, onChange: (x) => { change(mp, x); } })),
          h(`button.btn.small.toggle.switch${st.solo === s.index ? '.on' : ''}`, { type: 'button', title: 'Solo: mute every other part', 'aria-label': `Solo ${s.label}`, 'aria-pressed': String(st.solo === s.index), onclick: () => solo(s) }, h('span.lamp'), 'S')) : null);
    }));
    if (!strips.length) body.append(h('p.muted', 'No parts.'));
  }
  render();
  return { destroy() { for (const off of offs) off?.(); } };
}

/** A switch with only a letter on it: its button gets the full name for a screen reader. */
function named(text, el) { [...el.childNodes].find((c) => c.tagName === 'BUTTON')?.setAttribute('aria-label', text); return el; }

/** The label of a control: the column's, or in a cell of several settings each setting's own. */
function cellLabel(cell, p) { return cell.params.length > 1 ? p.label : cell.label; }

/** A dial's value as the narrow strip shows it: without a remark in brackets, semitones as st. */
function shortValue(text) { return text.replace(/\s*\([^)]*\)$/, '').replace(/ semitones?$/, ' st'); }

export const _test = { mixerStrips, cellLabel, shortValue };
void toast;
