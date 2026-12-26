// The TherapSID's ASID page: SID tunes the user loads, played by our own player (sid-player.js) on the unit's chips
// over MIDI (twisted-electrons-therapsid-asid.js), with the remix the firmware allows: its knobs over CC, and its
// panel's remix buttons done in the page. The playback belongs to the device, not the page: it goes on while other
// pages are open and stops when the device closes or on panic.
import { h, clear, toast, pickFiles, shortNote } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { knob } from '../../core/ui/controls.js';
import { parseSid, createPlayer, isNtsc } from './sid-player.js';
import * as A from './twisted-electrons-therapsid-asid.js';

const hidden = () => typeof document !== 'undefined' && document.hidden === true;
const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/**
 * A steady tick for the scheduler: a worker's timer (a hidden page's own timers slow to once a second or a
 * minute), else the page's.
 */
function ticker(fn, ms) {
  if (typeof Worker === 'function' && typeof URL?.createObjectURL === 'function') {
    try {
      const url = URL.createObjectURL(new Blob(['let t;onmessage=(e)=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),e.data)}'], { type: 'text/javascript' }));
      const w = new Worker(url);
      let revoked = false;
      w.onmessage = () => { if (!revoked) { revoked = true; URL.revokeObjectURL(url); } fn(); };
      w.postMessage(ms);
      return () => { w.terminate(); if (!revoked) URL.revokeObjectURL(url); };
    } catch { /* the page's timer */ }
  }
  const id = setInterval(fn, ms);
  return () => clearInterval(id);
}

/** The device's ASID state (kept while the device is open). */
function sessionOf(g) {
  if (g.asidSession) return g.asidSession;
  const s = {
    // the "Plays on" choice by the tunes' number of SIDs (kept for each: a one-SID tune's stays as the user set it)
    tunes: [], index: -1, song: 1, routes: { 1: 'both', 2: '0+1', 3: '0+1' }, remix: A.newRemix(), chip: 0,
    knobs: A.centreKnobs(), widths: new Set(), cutoffMode: 'FO',
    stream: null, player: null, error: '', views: new Set(), stopTick: null,
  };
  s.changed = (what) => s.views.forEach((f) => f(what));
  const offs = [
    g.on('destroyed', () => { stop(g, s); offs.forEach((f) => f()); }),
    g.on('stopped', () => stop(g, s)),
  ];
  g.asidSession = s;
  return s;
}

function stop(g, s) {
  s.stopTick?.(); s.stopTick = null;
  const st = s.stream;
  if (!st) return;
  s.stream = null;
  try { if (st.running) st.stop(); } catch { /* the port closed */ }
  s.changed();
}

/** When a knob's CC may go: now, but never before the first frame (before it the unit is not in ASID mode). */
const knobAt = (st) => Math.max(performance.now(), (st.firstAt ?? st.line) + 1);

function play(g, s) {
  stop(g, s);
  const item = s.tunes[s.index];
  if (!item) return;
  if (!g.connected) { toast('Connect the TherapSID first.', 'warn'); return; }
  if (g.job) { toast('A dump is running: play when it is done.', 'warn'); return; }
  let player;
  try { player = createPlayer(item.tune, { song: s.song }); } catch (err) { s.error = err.message; s.changed(); return; }
  s.player = player;
  s.error = '';
  const st = new A.AsidStream({
    player, route: s.routes[A.chipsOf(item.tune)], remix: s.remix, chips: A.chipsOf(item.tune),
    pitchScale: isNtsc(item.tune) ? A.NTSC_SCALE : 1,
    send: (bytes, at) => g.client.sendAt(bytes, at),
    lookahead: () => (hidden() ? 1500 : 200),
    onError: (err) => { s.error = `${err.message} Playback stopped.`; stop(g, s); },
  });
  s.stream = st;
  try { st.start(); } catch (err) { s.stream = null; s.error = err.message; s.changed(); return; }
  // entering ASID mode puts the unit's remix at its centre: the knobs as the page has them, after the first frame
  const at = knobAt(st);
  for (const k of A.VOICE_KNOBS) {
    k.cc.forEach((cc, i) => {
      const v = s.knobs[`${k.key}${i}`];
      if (k.hold ? s.widths.has(`${k.key}${i}`) : v !== k.centre) g.client.sendAt(A.knobCC(g.channel, cc, v), at);
    });
  }
  for (const k of A.CHIP_KNOBS) if (s.knobs[k.key] !== k.centre) g.client.sendAt(A.knobCC(g.channel, k.cc, s.knobs[k.key]), at);
  s.stopTick = ticker(() => { if (s.stream === st) { st.pump(); if (!st.running) stop(g, s); } }, 25);
  s.changed();
}

async function loadFiles(s) {
  const files = await pickFiles('.sid', true);
  let first = -1;
  for (const f of files) {
    try {
      const tune = parseSid(new Uint8Array(await f.arrayBuffer()));
      s.tunes.push({ file: f.name, tune });
      if (first < 0) first = s.tunes.length - 1;
    } catch (err) { toast(`${f.name}: ${err.message}`, 'warn', 6000); }
  }
  if (first >= 0) { s.index = first; s.song = s.tunes[first].tune.start; s.error = ''; s.changed(); }
}

/** A labelled select of [value, label] pairs (string values). */
function choice(label, options, value, onChange, title = '') {
  const sel = h('select', { title, onchange: () => onChange(sel.value) }, options.map(([v, l]) => h('option', { value: String(v) }, l)));
  sel.value = String(value);
  return h('div.pfield', h('span.p-label', label), sel);
}

/** A select of [value, label] pairs without a label (a table cell). */
function pick(options, value, onChange, title = '') {
  const sel = h('select', { title, onchange: () => onChange(sel.value) }, options.map(([v, l]) => h('option', { value: String(v) }, l)));
  sel.value = String(value);
  return sel;
}
/** An On / Off button (lit when on). */
function onOff(value, onChange, title = '') {
  const b = h('button.btn.small.toggle' + (value ? '.on' : ''), { title, onclick: () => { value = !value; b.classList.toggle('on', value); b.textContent = value ? 'On' : 'Off'; onChange(value); } }, value ? 'On' : 'Off');
  return b;
}

// the speed it plays at (a tune that names no clock, or both, plays as PAL), the chips it was made for
const hex = (a) => a.toString(16).toUpperCase();
/** "1 SID" / "2 SIDs (D400, D420)": the chips a tune writes to. */
export const sidCount = (t) => {
  const n = A.chipsOf(t);
  return n === 1 ? '1 SID' : `${n} SIDs (${[0xd400, t.sid2, t.sid3].slice(0, n).map(hex).join(', ')})`;
};
const tuneInfo = (t) => [
  `${t.type} v${t.version}`, isNtsc(t) ? 'NTSC' : 'PAL', sidCount(t),
  t.models.filter((m, i) => m !== 'unknown' && (i === 0 || (i === 1 && t.sid2) || (i === 2 && t.sid3))).join(' / '),
  t.released,
].filter(Boolean).join(' · ');

export function asidView(root, g) {
  const s = sessionOf(g);
  let timeEl = null, rateEl = null;

  function head() {
    const item = s.tunes[s.index];
    const st = s.stream;
    const tuneSel = h('select', { title: 'The tunes loaded (kept while the device is open)', onchange: () => { s.index = Number(tuneSel.value); s.song = s.tunes[s.index].tune.start; if (s.stream) play(g, s); else s.changed(); } },
      s.tunes.map((x, i) => h('option', { value: i }, `${x.tune.name || x.file}${x.tune.author ? ` (${x.tune.author})` : ''}`)));
    tuneSel.value = String(s.index);
    const songs = item ? item.tune.songs : 0;
    const songSel = h('select', { title: 'The tune\'s song (subtune)', disabled: !item, onchange: () => { s.song = Number(songSel.value); if (s.stream) play(g, s); else s.changed(); } },
      Array.from({ length: songs }, (_, i) => h('option', { value: i + 1 }, `Song ${i + 1} of ${songs}${i + 1 === item.tune.start ? ' (start)' : ''}`)));
    if (item) songSel.value = String(s.song);
    // which of the unit's two SIDs play what: by the tune's number of SIDs
    const chips = item ? A.chipsOf(item.tune) : 1;
    const routes = A.routesFor(chips);
    const routeSel = h('select', { title: routes.map(([, l, t]) => `${l}: ${t}`).join('\n'), onchange: () => { s.routes[chips] = routeSel.value; s.stream?.setRoute(routeSel.value); } },
      routes.map(([v, l]) => h('option', { value: v }, l)));
    routeSel.value = s.routes[chips];
    timeEl = h('span.tr-pos.mono', st ? mmss(st.position()) : '–');
    rateEl = h('span.small.muted', { title: 'Bytes a second sent (MIDI carries 3125): frames are merged when the line is full' }, '');
    const why = !g.connected ? 'Connect the TherapSID first' : !item ? 'Load a tune first' : '';
    return h('div.card.wide',
      h('div.card-head', h('h2', 'Player')),
      h('div.row',
        h('button.btn.small', { onclick: () => loadFiles(s), title: 'Load .sid files (PSID / RSID) from this computer' }, 'Load .sid…'),
        s.tunes.length ? tuneSel : h('span.small.muted', 'No tune loaded'),
        item ? songSel : null),
      item ? h('div.small.muted', tuneInfo(item.tune)) : null,
      chips > 2 ? h('div.small.muted', 'Made for 3 SIDs: the unit has 2, so one is left out (Plays on picks which).') : null,
      h('div.transport.row',
        h('button.btn.small' + (st ? '.on' : ''), { disabled: !!why, title: why || 'Play the song from its start', onclick: () => play(g, s) }, icon('play'), 'Play'),
        h('button.btn.small', { disabled: !st, title: 'Stop (the unit silences its voices and stays in ASID mode)', onclick: () => stop(g, s) }, icon('stop'), 'Stop'),
        h('span.small.muted', 'Plays on'), routeSel,
        timeEl, rateEl,
        st && s.player ? h('span.small.muted', `${s.player.mode}, ${s.player.rate.toFixed(1)} Hz`) : null),
      s.error ? h('div.notice.warn.small', s.error) : null);
  }

  function remixCard() {
    const item = s.tunes[s.index];
    const chips = item ? A.chipsOf(item.tune) : 1;
    if (s.chip >= chips) s.chip = 0;
    const c = s.remix.chips[s.chip];
    const rows = c.voices.map((v, i) => h('tr',
      h('td', String(i + 1)),
      h('td', onOff(v.mute, (x) => { v.mute = x; }, 'As the NOISE button: the voice silent')),
      h('td', h('button.btn.small.ghost', { title: 'Mute the other two voices', onclick: () => { c.voices.forEach((o, j) => { o.mute = j !== i; }); s.changed('remix'); } }, 'Solo')),
      h('td', pick(A.WAVES, v.wave, (x) => { v.wave = x; }, 'As the waveform buttons: replaces pulse, triangle and saw while the tune plays one; noise always passes')),
      h('td', pick(A.OVERRIDES, v.sync, (x) => { v.sync = x; })),
      h('td', pick(A.OVERRIDES, v.ring, (x) => { v.ring = x; })),
      h('td', pick(A.OVERRIDES, v.filter, (x) => { v.filter = x; }, 'As LFO LINK: the voice through the filter or not'))));
    return h('div.card.wide',
      h('div.card-head', h('h2', 'Remix'),
        chips > 1 ? h('select', { title: 'Which of the tune\'s SIDs the rows below remix', onchange: (e) => { s.chip = Number(e.target.value); s.changed('remix'); } },
          Array.from({ length: chips }, (_, i) => h('option', { value: i, selected: s.chip === i }, `The tune's SID ${i + 1}`))) : null),
      shortNote('The panel\'s remix buttons, done in the page (the unit takes them from its panel only): the next frames carry them. Sync, ring and filter choices step As the tune, On, Off as the buttons do.'),
      h('table.list.small', h('thead', h('tr', ['Voice', 'Mute', '', 'Waveform', 'Sync', 'Ring', 'Filter'].map((t) => h('th', t)))), h('tbody', rows)),
      h('div.row',
        choice('Filter type', A.FILTER_CHOICES, c.filterMode, (x) => { c.filterMode = x === 'tune' ? 'tune' : Number(x); }, 'As FILTER MODE: replaces the tune\'s filter type'),
        h('div.pfield', h('span.p-label', 'Clean'), onOff(s.remix.clean, (x) => { s.remix.clean = x; }, 'As LFO SQUARE (AC): the tune as it is, the remix kept for later')),
        h('button.btn.small', { title: 'Everything as the tune again (as a short press of RESET)', onclick: () => { s.remix.chips[s.chip] = A.chipRemix(); s.remix.clean = false; s.changed('remix'); } }, 'Restore')));
  }

  function knobsCard() {
    const st = s.stream;
    const off = !st;
    const send = (cc, v) => { if (s.stream && g.connected) g.client.sendAt(A.knobCC(g.channel, cc, v), knobAt(s.stream)); };
    const mk = (k, key, cc) => knob({
      label: k.label, value: s.knobs[key], min: 0, max: 127, readOnly: off, title: `${k.title} (CC ${cc})`,
      format: (v) => k.format(v, s.cutoffMode),
      onChange: (v) => { s.knobs[key] = v; if (k.hold) s.widths.add(key); send(cc, v); },
    });
    const label = (t) => h('div.row-label', { style: { width: '52px', flex: '0 0 52px', textAlign: 'left' } }, t);
    const rows = [0, 1, 2].map((i) => h('div.row.param-row', label(`Voice ${i + 1}`),
      h('div.params', A.VOICE_KNOBS.map((k) => mk(k, `${k.key}${i}`, k.cc[i])))));
    // one line a voice, then the filter's (not the wide card's two-column rows)
    return h('div.card.wide',
      h('div.card-head', h('h2', 'Unit knobs'), off ? h('span.small.muted', 'while playing') : null),
      shortNote(`The unit's own ASID remix, by its knobs' CCs on the editor's channel (${g.channel + 1}, the TherapSID's master channel). They act on both chips unless PRESET DOWN / UP picked one (A1 / A2), and stay until a short press of RESET; Width replaces the tune's pulse width until then. Tune, fine and the envelope apply as the tune next writes them.`),
      h('div.col', rows,
      h('div.row.param-row', label('Filter'), h('div.params',
        A.CHIP_KNOBS.map((k) => mk(k, k.key, k.cc)),
        choice('Cutoff reads', [['FO', 'Offset (FO)'], ['FS', 'Scaling (FS)']], s.cutoffMode, (x) => { s.cutoffMode = x; s.changed('knobs'); }, 'How the unit applies the cutoff knob: ARP MODE switches it (the display shows FO or FS); it starts as FO')))),
      h('div.row', h('button.btn.small', {
        disabled: off, title: 'Every knob but Width back to its centre',
        onclick: () => {
          for (const k of A.VOICE_KNOBS) if (!k.hold) k.cc.forEach((cc, i) => { s.knobs[`${k.key}${i}`] = k.centre; send(cc, k.centre); });
          for (const k of A.CHIP_KNOBS) { s.knobs[k.key] = k.centre; send(k.cc, k.centre); }
          s.changed('knobs');
        },
      }, 'Knobs to centre')));
  }

  function notes() {
    return h('div.card.wide', h('div.card-head', h('h2', 'On the unit')),
      h('table.list.small', h('tbody', A.DISPLAY_TEXTS.map(([t, d]) => h('tr', h('td.mono', t), h('td', d))))),
      shortNote('Hold RESET to leave ASID mode (the preset comes back). While the display shows AS, the unit only plays what comes by ASID: its knobs and buttons, and the knob CCs of the editor\'s other pages, remix the tune.'));
  }

  let uiTimer = null;
  function render() {
    clear(root);
    root.append(
      h('div.row.obj-head', h('h1.grow', 'ASID player')),
      shortNote('Plays SID tunes (.sid files, PSID or RSID) on the TherapSID\'s chips over MIDI. No tunes come with the editor: load your own. The first frame puts the unit in ASID mode (the display shows AS). MIDI carries about 3125 bytes a second: a tune at 50 Hz fits, faster tunes and two-SID tunes have frames merged when the line is full. Samples played through the volume register (digis) do not come through.'),
      h('div.grid', head(), remixCard(), knobsCard(), notes()));
  }
  function tick() {
    const st = s.stream;
    if (timeEl) timeEl.textContent = st ? mmss(st.position()) : '–';
    if (rateEl) rateEl.textContent = st ? `${(st.rate() / 1000).toFixed(2)} kB/s` : '';
  }
  const view = (what) => { if (what !== 'tick') render(); };
  s.views.add(view);
  const offConn = g.transport?.on?.('connection', () => render());
  render();
  uiTimer = setInterval(tick, 250);
  return {
    destroy() { s.views.delete(view); offConn?.(); clearInterval(uiTimer); },
  };
}
