// 1010music blackbox and nanobox Tangerine: the Sequences page (shown in the shared pattern views) and the Live page (playing pads, the
// controllers the open preset assigns). What each unit has of its own: 1010music-blackbox-seq.js, 1010music-tangerine-seq.js.
import { h, clear, toast, shortNote } from '../../core/ui/dom.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';
import { sendOut } from '../generic/objects.js';

/** Ticks of a quarter note at each step length, when a step is 960 ticks. */
export const QUARTERS = [30, 60, 120, 240, 480, 720, 960, 1440, 1920, 2880, 3840, 5760, 7680, 11520, 15360];

/** F: boxFormat, P: boxParams, T: boxTranslate. Q: { toPattern(d, q, name, channel), fromPattern(d, q, pattern), others(d, q): events not
 *  shown, whole and layer: settings of a sequence and of a layer, names, help, shows(d, seq, name), clockNote, warning(d, seq),
 *  live({ d, g, hit, send, grid, values, ch, render }): its cards; stepTicks(d, q), wholeSteps(d, q), about(d, q): a line of text;
 *  switched(d, seq, name, v): the image when a setting moves the notes too, else null }. */
export function boxSeq(F, P, { padNote, waveName }, Q) {
  const KEY = 'preset', T = F.TICKS, { toPattern, fromPattern, others, whole: WHOLE, layer: LAYER, shows } = Q, { unit } = F.M;
  const image = (g) => { if (!g.objectData[KEY]) g.setObjectData(KEY, F.newPreset()); return g.objectData[KEY]; };
  // ---------------------------------------------------------------- settings of a sequence
  function control(d, q, name, change) {
    const s = P.shape('noteseq', name), v = F.get(d, 'seq', q, name), opts = name === 'seqpadmapdest' ? Array.from({ length: F.PADS }, (_, i) => [i, `Pad ${i + 1}`]) : s.options, label = Q.names[name], help = Q.help[name] ?? '';
    let el;
    if (s.control === 'switch') el = h('input', { type: 'checkbox', checked: v !== 0, 'aria-label': label, onchange: (e) => change(name, e.target.checked ? 1 : 0) });
    else if (opts) el = h('select', { 'aria-label': label, onchange: (e) => change(name, Number(e.target.value)) }, ...(opts.some(([x]) => x === v) ? opts : [[v, String(v)], ...opts]).map(([x, t]) => h('option', { value: String(x), selected: x === v }, t)));
    else { el = h('input', { type: 'text', size: 7, value: s.format ? s.format(v) : v, 'aria-label': label, onchange: (e) => { const x = s.parse ? s.parse(e.target.value) : Number(e.target.value); if (Number.isFinite(x)) change(name, Math.max(s.min, Math.min(s.max, Math.round(x)))); else e.target.value = s.format ? s.format(v) : v; } }); }
    return h('label.small', { title: help, style: 'margin-right: 1em; display: inline-flex; gap: 0.4em; align-items: center' }, h('span.muted', label), el);
  }

  /** def.groove of the layer shown (the page's own: nothing is sent, the preset holds it). */
  function grooveOf(g, q) {
    const s = Math.floor(q / F.LAYERS), channel = () => g.channel ?? 0, step = Q.stepTicks?.(image(g), q) ?? T;
    return { groove: {
      ppq: 3840, noteOctave: -1,
      patterns: {
        label: 'Notes', banks: [['x', 'Layer']], count: 1, slotLabel: () => '', embedded: true, open: () => toPattern(image(g), q, `Seq ${s + 1}`, channel()), writable: () => true,
        keep: (_api, _bank, _i, p) => { try { g.setObjectData(KEY, fromPattern(image(g), q, p)); } catch (err) { g.error?.(err, 'Sequence'); } },
        lengthTicks: true, lengths: () => Array.from({ length: 256 }, (_, i) => [(i + 1) * step, `${i + 1} step${i ? 's' : ''}`]), grids: Q.wholeSteps?.(image(g), q) ? [[step, '1 step']] : [[step, '1 step'], [step / 2, '1/2 step'], [step / 3, '1/3 step'], [step / 4, '1/4 step']],
        limits: { length: 256 * step, maxEvents: F.EVENTS, maxGate: 256 * step },
        noteFields: [{ key: 'cond', label: 'Chance', min: 0, max: 99, default: 0, options: Array.from({ length: 100 }, (_, v) => [v, v ? `${v}%` : 'ALWAYS']), help: 'How often the note plays' }],
      },
      kits: () => ({ key: 'pads', label: 'Pads', map: Array.from({ length: F.PADS }, (_, p) => ({ note: 36 + p, label: `Pad ${p + 1} ${waveName(F.fileOf(image(g), p))}`.trim(), sound: '' })) }),
      transport: { tempo: { min: 40, max: 250 }, clock: 'send', clockNote: Q.clockNote, unitNote: `Start and Stop play the preset loaded on the ${unit}, not the edits here.` },
      preview: { label: 'Editor plays', note: `Plays this ${F.LAYERS > 1 ? 'layer' : 'sequence'} with the pads loaded on the ${unit}`, channel: (part) => part.channel ?? null, warning: () => Q.warning(image(g), s) },
      record: { live: true, trRec: true, tracker: true },
    } };
  }

  function sequencesView(root, g) {
    const st = (g.boxSeq ??= { seq: 0, layer: 0, views: new Map() }), top = h('div.obj-top.groove-top'), set = h('div.card.wide'), pane = h('div'), before = g.grooveState;
    root.append(top, set, pane);
    let view = null, mine = false, known = null, gone = false;
    const q = () => st.seq * F.LAYERS + st.layer;
    const store = (d) => { mine = true; try { g.setObjectData(KEY, d); } finally { mine = false; } };
    function change(name, v) {
      const d = Uint8Array.from(image(g)), at = LAYER.includes(name) ? q() : st.seq * F.LAYERS, moved = Q.switched?.(d, st.seq, name, v);
      if (moved) { store(moved); render(); return; }
      F.put(d, 'seq', at, name, v); store(d); render();
    }
    function mount() {
      view?.destroy?.(); clear(pane);
      const key = `${q()}`, own = st.views.get(key) ?? {}; st.views.set(key, own);
      if (own.pattern) { own.pattern.pattern = null; own.pattern.kits = {}; }
      const gr = grooveOf(g, q()), keep = gr.groove.patterns.keep;
      gr.groove.patterns.keep = (...a) => { mine = true; try { keep(...a); } finally { mine = false; } known = g.objectData[KEY]; head(); };
      g.grooveState = own; view = grooveView(pane, g, gr);
    }
    function head() {
      const d = image(g), s = st.seq * F.LAYERS, left = others(d, q()), used = (i) => Array.from({ length: F.LAYERS }, (_, l) => F.events(d, i * F.LAYERS + l).length).reduce((a, b) => a + b, 0);
      clear(top); clear(set);
      top.append(h('h1', 'Sequences'),
        h('select', { 'aria-label': 'Sequence', onchange: (e) => { st.seq = Number(e.target.value); render(); } }, ...Array.from({ length: F.SEQS }, (_, i) => h('option', { value: String(i), selected: i === st.seq }, `Sequence ${i + 1}${used(i) ? ` (${used(i)} notes)` : ''}`))),
        ...(F.LAYERS < 2 ? [] : Array.from({ length: F.LAYERS }, (_, l) => h(`button.btn.small${l === st.layer ? '.primary' : ''}`, { onclick: () => { st.layer = l; render(); } }, `Layer ${'ABCD'[l]}`))),
        ...(F.LAYERS < 2 ? [] : [h('label.small', { title: 'The layer the sequence plays when the preset is loaded' }, 'Plays ', h('select', { onchange: (e) => change('activeseqlayer', Number(e.target.value)) }, ...'ABCD'.split('').map((t, l) => h('option', { value: String(l), selected: l === F.get(d, 'seq', s, 'activeseqlayer') }, `Layer ${t}`))))]),
        shortNote('Sequences are part of the preset: Save to card on the Preset page writes them.'));
      set.append(h('div.row', { style: 'flex-wrap: wrap' }, ...WHOLE.filter((n) => shows(d, st.seq, n)).map((n) => control(d, s, n, change)), ...LAYER.map((n) => control(d, q(), n, change))),
        Q.about?.(d, q()) ? h('div.small.muted', Q.about(d, q())) : null,
        left ? h('div.small.muted', `${left} more event${left > 1 ? 's' : ''} in this ${F.LAYERS > 1 ? 'layer (automation, or notes of another mode)' : 'sequence (automation)'}: kept as they are.`) : null);
    }
    function render() { if (gone) return; head(); mount(); known = g.objectData[KEY]; }
    const off = g.on('object', (key) => { if (key === KEY && !mine && g.objectData[KEY] !== known) render(); });
    render();
    return { destroy() { gone = true; off?.(); view?.destroy?.(); g.grooveState = before; } };
  }

  // ---------------------------------------------------------------- Live
  const FXNAMES = { pad: (i) => `Pad ${i + 1}`, delay: () => 'FX1 Delay', reverb: () => 'FX2 Reverb' };
  /** The controllers a preset assigns: [{ chan, cc, does: [text] }]. */
  function assigned(d) {
    const by = new Map();
    for (const [kind, n] of [['pad', F.PADS], ['delay', 1], ['reverb', 1]]) for (let i = 0; i < n; i++) for (const m of F.mods(d, kind, i)) if (m.src === 'midicc') {
      const k = m.chan * 128 + m.cc; if (!by.has(k)) by.set(k, { chan: m.chan, cc: m.cc, does: [] });
      by.get(k).does.push(`${FXNAMES[kind](i)}: ${P.destLabel(m.dest)} ${P.show(9, m.amount)}`);
    }
    return [...by.entries()].sort(([a], [b]) => a - b).map(([, x]) => x);
  }
  function liveView(root, g) {
    const body = h('div'), values = (g.boxCc ??= {}); root.append(h('div.obj-top', h('h1', 'Live'), shortNote(`Plays the preset loaded on the ${unit}. The names are those of the preset open here: load the same one on the ${unit}.`)), body);
    const ch = () => g.channel ?? 0, send = (b) => { if (!g.connected) return toast(`Connect the ${unit} first.`, 'warn'); sendOut(g, Uint8Array.from(b)); };
    const hit = (n) => { send([0x90 | ch(), n, 100]); setTimeout(() => { if (g.connected) sendOut(g, Uint8Array.from([0x80 | ch(), n, 0])); }, 150); };
    const grid = (list) => h('div', { style: 'display: grid; grid-template-columns: repeat(4, minmax(6em, 1fr)); gap: 0.4em; max-width: 44em' }, list.map(([t, n, title]) => h('button.btn.small', { title, onclick: () => hit(n) }, t)));
    function render() {
      clear(body); const d = image(g), cc = assigned(d);
      body.append(
        h('div.card.wide', h('h3', 'Pads'), grid(Array.from({ length: F.PADS }, (_, p) => [`${p + 1} ${waveName(F.fileOf(d, p))}`, padNote(d, p), `Note ${padNote(d, p)}`]))),
        ...Q.live({ d, g, hit, send, grid, values, ch, render }),
        h('div.card.wide', h('h3', 'Controllers the preset uses'), cc.length ? h('table.list', h('tbody', cc.map((x) => { const k = `${x.chan}/${x.cc}`, out = h('span.mono', String(values[k] ?? 0));
          return h('tr', h('td', `CC ${x.cc}, Ch ${x.chan + 1}`), h('td', h('input', { type: 'range', min: 0, max: 127, value: values[k] ?? 0, 'aria-label': `CC ${x.cc}`, oninput: (e) => { values[k] = Number(e.target.value); out.textContent = e.target.value; send([0xb0 | x.chan, x.cc, values[k]]); } }), ' ', out), h('td.small', x.does.join(', '))); })))
          : h('div.empty', 'None. Add a modulation with source CC on the Preset page (Modulations, Effects).')));
    }
    const off = g.on('object', (key) => { if (key === KEY) render(); });
    render(); return { destroy() { off?.(); } };
  }
  return { grooveOf, sequencesView, assigned, liveView, toPattern, fromPattern, others };
}
