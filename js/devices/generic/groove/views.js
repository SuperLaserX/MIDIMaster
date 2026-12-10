// The groove pages a definition can ask for (intdocs/GROOVEBOX_CONTROLS.md, "Room to grow"). Each kind of page is
// registered once here, with what it needs from def.groove; a definition lists the pages it wants
// (def.groove.pages: ['pattern', 'song', 'pads', 'mixer']) or gets every page whose needs its groove meets. New kinds
// (clips and scenes, sample slots, per-step locks...) are added with registerGrooveView without changing the others.
//
//   registerGrooveView(key, { label, icon, order, needs(groove) -> bool, load: () => import(...) -> { view(root, g, def, params) } })
//   groovePages(def) -> [{ key, label, icon, view(root, g, params) }]   pages for js/devices/generic/module.js; each loads its
//                                                              code when it is first opened (definitions stay plain data)

const VIEWS = new Map();

export function registerGrooveView(key, spec) {
  if (!key || !spec?.load) throw new Error('a groove view needs a key and load()');
  VIEWS.set(key, { key, label: spec.label ?? key, icon: spec.icon ?? '♫', order: spec.order ?? 100, needs: spec.needs ?? (() => true), load: spec.load });
}

export const grooveViewKeys = () => [...VIEWS.keys()];
export const grooveView = (key) => VIEWS.get(key) ?? null;

/** The pages for a definition: its groove's `pages` in that order (unknown keys skipped), or every page it meets. */
export function groovePages(def) {
  const gr = def?.groove;
  if (!gr) return [];
  const chosen = Array.isArray(gr.pages)
    ? gr.pages.map((k) => VIEWS.get(k)).filter(Boolean)
    : [...VIEWS.values()].filter((v) => v.needs(gr)).sort((a, b) => a.order - b.order);
  return chosen.map((v) => ({
    key: `groove-${v.key}`, label: gr.labels?.[v.key] ?? v.label, icon: v.icon,
    view: (root, g, params = {}) => {
      let inst = null, gone = false;
      v.load().then((m) => { if (!gone) inst = m.view(root, g, def, params); }).catch((err) => g.error?.(err, `${v.label} page`));
      return { destroy: () => { gone = true; inst?.destroy?.(); } };
    },
  }));
}

// The four pages of stage 2 (row 56). Their code is loaded when a page opens.
registerGrooveView('pattern', { label: 'Pattern', icon: '▦', order: 10, needs: (gr) => !!gr.patterns, load: () => import('../views/groove-pattern.js') });
registerGrooveView('song', { label: 'Song', icon: '≣', order: 20, needs: (gr) => !!gr.songs, load: () => import('../views/groove-song.js') });
registerGrooveView('pads', { label: 'Pads', icon: '▣', order: 30, needs: (gr) => !!gr.pads?.length, load: () => import('../views/groove-pads.js') });
registerGrooveView('mixer', { label: 'Mixer', icon: '☰', order: 40, needs: (gr) => !!gr.mixer, load: () => import('../views/groove-mixer.js') });
