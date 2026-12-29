// The Pads page of the Roland TR-1000 editor: a hit of every instrument, and Play / Stop / Continue with the clock. The notes come from
// roland-tr1000.js (hit), which follows Roland's MIDI chart.
import { h, clear } from '../../core/ui/dom.js';
import { transportBar } from '../../core/ui/transport.js';

const HOLD = 120;
const pick = (label, value, options, set, title) => h('label.field', h('span', label), h('select', { 'aria-label': label, title, onchange: (e) => set(Number(e.target.value)) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));

/** unit: { INSTS, SOUNDS, hit(settings, instrument, how) -> [channel, note] | null, heard(settings, raw) -> instrument key | null, eachTrack(settings) } */
export function padsPage(unit) {
  const { INSTS, SOUNDS, hit, heard, eachTrack, settings } = unit, kept = new WeakMap();
  function view(root, g) {
    const st = kept.get(g) ?? { sound: 0, slice: 0, coarse: 0, velocity: 100 }; kept.set(g, st);
    const pads = new Map(), timers = new Set(), choices = h('div.row'), grid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px' } });
    const later = (f, ms) => { const t = setTimeout(() => { timers.delete(t); f(); }, ms); timers.add(t); };
    const light = (key) => { const el = pads.get(key); if (!el) return; el.classList.add('sel'); later(() => el.classList.remove('sel'), HOLD); };
    const send = (b) => g.client.sendNow(Uint8Array.from(b));
    function play(key) {
      const x = hit(settings(g), key, st, g.ctx); if (!x || !g.connected) return;
      send([0x90 | x[0], x[1], st.velocity]); light(key); setTimeout(() => { if (g.connected) send([0x80 | x[0], x[1], 0]); }, HOLD);
    }
    function draw() {
      const each = eachTrack(settings(g)), set = (k) => (v) => { st[k] = v; draw(); };
      if (!each) { st.slice = 0; st.coarse = 0; }
      clear(choices).append(
        pick('Sound', st.sound, SOUNDS.map((t, i) => [i, t]), set('sound'), 'Layers are on BD, SD, LT and HT. RS to RC have an alternate sound'),
        ...(each ? [
          pick('Slice', st.slice, [[0, 'Off'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])], set('slice'), 'Plays one slice of the sample'),
          ...(st.slice ? [] : [pick('Coarse', st.coarse, Array.from({ length: 49 }, (_, i) => [24 - i, i < 24 ? `+${24 - i}` : String(24 - i)]), set('coarse'), 'Semitones up or down for this hit')]),
        ] : []),
        h('label.field', h('span', 'Velocity'), h('input', { type: 'number', min: 1, max: 127, value: st.velocity, 'aria-label': 'Velocity', onchange: (e) => { st.velocity = Math.max(1, Math.min(127, Math.round(Number(e.target.value)) || 100)); e.target.value = st.velocity; } })));
      clear(grid); pads.clear();
      for (const [key, name] of INSTS) {
        const x = hit(settings(g), key, st, g.ctx), el = h('button.pad', { type: 'button', style: { height: 'auto' }, disabled: !x, title: x ? `${name}: note ${x[1]}, channel ${x[0] + 1}` : `${name}: no note for this choice`, onpointerdown: (e) => { if (e.button === 0) play(key); }, onclick: (e) => { if (e.detail === 0) play(key); } },
          h('div.pad-label', key), h('div.pad-num', name), h('div.pad-num', x ? `Note ${x[1]}, Ch ${x[0] + 1}` : '-'));
        pads.set(key, el); grid.append(el);
      }
    }
    const bar = transportBar({
      tempo: g.tr1000Tempo ?? 120, min: 40, max: 300, step: 1, clock: 'send', clockOn: true, clockNote: 'The tempo of this page goes to the unit. Its Sync must not be INT.',
      onTempo: (v) => { g.tr1000Tempo = v; }, start: () => { if (g.connected) send([0xfa]); }, stop: () => { if (g.connected) send([0xfc]); }, cont: () => { if (g.connected) send([0xfb]); },
      send: (b) => { if (g.connected) send(b); }, disabled: g.connected ? null : 'Connect the unit first',
    });
    const offMidi = g.transport?.on?.('midi', (b) => { const k = heard(settings(g), b, g.ctx); if (k) light(k); }), offConn = g.transport?.on?.('connection', () => bar.setDisabled?.(g.connected ? null : 'Connect the unit first'));
    root.append(h('div.card.col', h('div.card-title', h('h2', 'Pattern')), bar), h('div.card.col', h('div.card-title', h('h2', 'Pads')), choices, grid, h('div.small.muted', 'Set the notes and the MIDI Mode of the unit on the Notes page.')));
    draw();
    return { destroy() { offMidi?.(); offConn?.(); bar.destroy(); for (const t of timers) clearTimeout(t); } };
  }
  return { key: 'pads', label: 'Pads', icon: '▦', view };
}
