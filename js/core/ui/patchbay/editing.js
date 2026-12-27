// Editing on the patchbay canvas that every device with patch cables shares: clipboard, menus, keys, the list of modules, and
// the wiring of a module as lists. The device gives what it alone knows.
//
//   editing({ kit, area(key), change(merge, fn), limit, nameLength, newModule(type, index, x, y, name), mayAdd(key, type) -> '' or
//     the reason, sweep(), clips: { now }, colors: [[number, name], ...] a user may give, valueMenu(area, m, param) -> [{ label, run }],
//     moduleMenu(area, m) -> the same, undo(back), home: the area a paste goes to at first })
//   .attach(canvas)   once the canvas is there; then .menu, .keys, .add, .remove ... are ready for its host
import { h, clear, contextMenu, formDialog, toast } from '../dom.js';
import * as G from './graph.js';

export function editing(o) {
  const { kit, area, change } = o; let canvas = null; const label = (m) => m.name || kit.typeName(m.type);
  const chosen = () => [canvas.sel.area, canvas.sel.modules], cap = (t) => t.slice(0, 1).toUpperCase() + t.slice(1);
  const T = {
    attach(c) { canvas = c; return T; }, chosen, label,
    rename: (a, m) => formDialog('Name of the module', [{ key: 'n', label: 'Name', value: m.name, maxlength: o.nameLength }], 'Rename').then((r) => { if (r) change(null, () => { G.moduleAt(area(a), m.index).name = String(r.n).slice(0, o.nameLength); }); }),
    add(key, type, x, y) {
      const no = o.mayAdd?.(key, type); if (no) { toast(no, 'warn'); return; }
      const i = G.freeIndex(area(key), kit); if (i == null) { toast(`This area is full (${o.limit} modules).`, 'warn'); return; }
      const base = kit.typeName(type), used = new Set(area(key).modules.map((m) => m.name)), called = (n) => `${base.slice(0, o.nameLength - String(n).length)}${n}`; let n = 1; while (used.has(called(n))) n++;
      change(null, () => G.add(area(key), o.newModule(type, i, x, y, called(n)), kit)); canvas.setSelection(key, [i]);
    },
    remove() { const [a, s] = chosen(); if (a == null || !s.size) return; change(null, () => { G.remove(area(a), s, kit); o.sweep?.(); }); canvas.setSelection(a, []); },
    copy() { const [a, s] = chosen(); if (a != null && s.size) { o.clips.now = G.copy(area(a), s); toast(`${s.size} module${s.size > 1 ? 's' : ''} copied.`, 'good', 1500); } },
    paste(a = canvas.sel.area ?? o.home, x = 0, y = null, from = o.clips.now) {
      if (!from) { toast('Nothing copied yet.', 'info'); return; } let map = null; const low = Math.max(0, ...area(a).modules.map((m) => m.y + kit.rows(m.type)));
      const no = from.modules.map((m) => o.mayAdd?.(a, m.type)).find(Boolean); if (no) { toast(no, 'warn'); return; }
      change(null, () => { map = G.paste(area(a), from, x, y ?? low, kit); }); if (!map) toast('There is no room for that many modules.', 'warn'); else { canvas.setSelection(a, map.values()); canvas.reveal(a, [...map.values()][0]); }
    },
    duplicate() { const [a, s] = chosen(); if (a == null || !s.size) return; const c = G.copy(area(a), s); T.paste(a, Math.min(...c.modules.map((m) => m.x)), Math.max(...c.modules.map((m) => m.y + kit.rows(m.type))), c); },
    menu(ev, w) {
      if (w.rename) { T.rename(w.area, w.m); return; }
      const A = area(w.area);
      if (w.pin) {
        const near = G.cablesAt(A, w.pin), chain = G.chainOf(A, w.pin); if (!near.length) { toast('Drag from here to another connector to add a cable.', 'info'); return; }
        const to = (c) => { const e = G.endsOf(c).find((x) => G.pinKey(x) !== G.pinKey(w.pin)), m = G.moduleAt(A, e.module); return `${label(m)} ${kit.pins(m.type)[e.out ? 'outs' : 'ins'][e.pin].name}`; };
        contextMenu(ev, [...near.slice(0, 8).map((c) => ({ label: `Remove the cable to ${to(c)}`, run: () => change(null, () => G.disconnect(area(w.area), [c], kit)) })), ...(near.length > 1 ? [{ label: `Remove all ${near.length} cables here`, run: () => change(null, () => G.disconnect(area(w.area), near, kit)) }] : []),
          { label: 'Colour by signal', run: () => change(null, () => { for (const c of chain.cables) c.color = kit.colorOf(null); G.recolor(area(w.area), w.pin, kit); }) }, ...o.colors.map(([c, name]) => ({ label: `Colour ${name.toLowerCase()}`, run: () => change(null, () => { for (const x of chain.cables) x.color = c; }) }))]); return;
      }
      if (w.param != null) { contextMenu(ev, o.valueMenu(w.area, w.m, w.param)); return; }
      if (w.m) { contextMenu(ev, [{ label: 'Rename…', run: () => T.rename(w.area, w.m) }, ...(o.moduleMenu?.(w.area, w.m) || []), { label: 'Copy', run: T.copy }, { label: 'Duplicate', run: T.duplicate }, { label: 'Delete', run: T.remove }]); return; }
      contextMenu(ev, [{ label: 'Paste here', run: () => T.paste(w.area, w.x, w.y) }, { label: 'Select all', run: () => canvas.setSelection(w.area, A.modules.map((m) => m.index)) }]);
    },
    keys(ev, a) {
      const c = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase(); if (!c && (k === 'delete' || k === 'backspace')) { T.remove(); return true; } if (k === 'escape') { canvas.setSelection(null, []); return true; } if (!c) return false;
      const f = { z: () => o.undo(!ev.shiftKey), y: () => o.undo(false), c: T.copy, x: () => { T.copy(); T.remove(); }, v: () => T.paste(a), d: T.duplicate, a: () => canvas.setSelection(a, area(a).modules.map((m) => m.index)) }[k]; if (!f) return false; f(); return true;
    },
    /** The list of modules beside the canvas: a search field and the groups. `tip(type)`: what the pointer shows. */
    palette(groups, tip) {
      const list = h('div'), find = h('input', { type: 'search', placeholder: 'Find a module', 'aria-label': 'Find a module', oninput: draw });
      function draw() {
        const q = find.value.trim().toLowerCase(); clear(list).append(...groups.map(([group, types], gi) => {
          const hit = types.filter((t) => !q || kit.typeName(t).toLowerCase().includes(q) || kit.longName?.(t).toLowerCase().includes(q) || group.toLowerCase().includes(q)); if (!hit.length) return '';
          return h('details', { open: !!q || gi < 2 }, h('summary', group), hit.map((t) => h('button.pb-item', { type: 'button', title: `${tip(t)} Drag it onto the patch, or click.`, onpointerdown: (ev) => { if (!ev.button) { ev.preventDefault(); canvas.place(ev, t); } }, onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); canvas.addHere(t); } } }, kit.typeName(t))));
        }));
      }
      draw(); return h('div.pb-side', find, list);
    },
    /** The source of every input of a module as a list: wiring without a pointer. */
    wires(a, m) {
      const outs = area(a).modules.flatMap((x) => kit.pins(x.type).outs.map((p, i) => [`${x.index}:${i}`, `${label(x)} ${p.name}`]));
      return kit.pins(m.type).ins.map((c, pin) => {
        const at = { module: m.index, out: 0, pin }, src = G.chainOf(area(a), at).source;
        const sel = h('select', { 'aria-label': `${cap(c.name)}: source`, onchange: () => change(null, () => { const A = area(a); G.disconnect(A, G.cablesAt(A, at), kit); if (sel.value) { const [mi, i] = sel.value.split(':').map(Number); try { G.connect(A, { module: mi, out: 1, pin: i }, at, kit); } catch (e) { toast(e.message, 'warn'); } } }) }, h('option', { value: '' }, 'Nothing'), outs.map(([v, l]) => h('option', { value: v }, l)));
        sel.value = src ? `${src.module}:${src.pin}` : ''; return h('div.pfield', h('span.p-label', c.name), sel);
      });
    },
  };
  return T;
}
